// all-bridges.ts — one view over every bridge this user runs.
//
// The plugin can reach three ports, and two bridges can run at once: two sessions with different FIGMA_BRIDGE_PORT
// values, two that started at the same moment, one from an older version. An open file is connected to one of them —
// whichever its window found first — so a command that asked only its own bridge would miss the others' files, and
// without a target would take the one file it does see for the only one. acrossBridges puts the other bridges' files
// beside this one's: a listing shows them all, a request goes to the bridge its file is on, and one that names no file
// is refused when there are several, wherever they are.
//
// THE RULE: a request goes to the file it was meant for, or it is refused with what to do about it. So the files seen now
// are only half of the answer; the other half is what is known to be missing from them (Doubt):
//   - a bridge that is there but does not answer, or is too old to show that it has the same token (Hidden, from the
//     holder's look at the other ports). One that is known to use another token is named and leaves no doubt: a plugin
//     window can log in only to the bridge with its own token, so no file of this one can be there;
//   - the files of a bridge that has ended, until they are back (bridge-memory.ts).
// While one of those may be the file a request means — any of them, for a request that names none — nothing is sent. A
// connection id or a fileKey that is here names one file whatever else is missing, and is served at once.
//
// What was resolved here is sent to that connection by its id, never by the name again: the bridge would look again, a
// moment later, among other files. What the caller asked for goes with it (UpstreamRequest.asked), because that bridge may
// know of a missing file this process never saw; its own check (guardServed) has the last word.
//
// It is all on the asking side. The other bridges are asked over the daemon socket for what any version answers (their
// status, a request), so an older one needs no change, and nothing is moved or stopped.
//
// The waits follow the rules of server-core's awaitClient, with the settle (another open file may still be on its way)
// taken over every bridge: a window that is redialling can land on any of them.
import { abortReason } from "./abort-reason.ts";
import type { BridgeMemory } from "./bridge-memory.ts";
import { sameFile } from "./bridge-memory.ts";
import { systemClock } from "./clock.ts";
import type { Clock } from "./clock.ts";
import type { Cmd, Commands } from "./commands.ts";
import { BridgeGoneError } from "./daemon.ts";
import { errMsg } from "./errmsg.ts";
import { oldPluginNote, pickClient, sentence } from "./hints.ts";
import { holderVersionProblem } from "./staleness.ts";
import { matchTarget, presence, refusal } from "./presence.ts";
import { isConnId } from "./route.ts";
import type { BridgeView, Listing, Sent, Upstream, UpstreamRequest } from "./route.ts";
import type { ClientRow } from "./server-core.ts";
import { IDENTIFY_GRACE_MS, LOST_FILE_MS, NAMED_CLIENT_WAIT_MS, SETTLE_MS } from "./timeouts.ts";

// While waiting: how often each bridge is looked at.
const LOOK_MS = 100;
// How often a request is resolved again when its file left between the look and the send.
const MAX_MISSES = 3;

/** A bridge on another port whose files are used. */
export interface Beside { port: number; up: Upstream; view: BridgeView }
/** One whose files are not, and why:
 *   silent  it takes a connection and does not answer (stopped, or very busy)
 *   token   it uses another bridge token
 *   older   it cannot show which token it uses
 *   version it is another dtwin version than this one (`version`: what it said; staleness.ts holderVersionProblem)
 *   other   it is fine, but the asker is an older dtwin that only knows the bridge it asks (guardServed)
 *  `rows`: the files it had at the last answer; null when it never gave one. */
export interface Hidden { port: number; pid: number | null; why: "silent" | "token" | "older" | "version" | "other"; rows: readonly ClientRow[] | null; version?: string | null }
export interface Around { beside: Beside[]; hidden: Hidden[] }

/** The bridge the requests start from, on `port`; `around` asked again for every look. */
export interface Bridges { primary: Upstream; port: number; around: () => Promise<Around>; memory: BridgeMemory; clock?: Clock }

interface Seen { up: Upstream; view: BridgeView }
interface Look { seen: Seen[]; rows: ClientRow[]; hidden: Hidden[] }

/** What a hidden bridge is, and what to do about it. `names`: false for a caller that may not hold the token those files
 *  are behind. */
export function hiddenNote(h: Hidden, names: boolean): string {
  const at = `port ${h.port}`, pid = h.pid === null ? "" : ` (pid ${h.pid})`;
  if (h.why === "silent") {
    const files = names ? listed(h.rows) : "";
    return `The dtwin bridge on ${at}${pid} is not answering, so its files${files && ` (last seen there: ${files})`} cannot be reached. It is used again as soon as it answers; if it stays like this, end that process.`;
  }
  if (h.why === "token") {
    return `Another dtwin bridge, on ${at}${pid}, uses a different bridge token, so its files are not used from here. Give both the same token (FIGMA_BRIDGE_TOKEN, a token file or the saved one; \`dtwin token\` shows which is used), or close that session.`;
  }
  if (h.why === "version") {
    const why = holderVersionProblem({ version: h.version, pid: h.pid, port: h.port, own: false }) ?? `the dtwin bridge on ${at}${pid} is another version than this one.`;
    return `${why.charAt(0).toUpperCase()}${why.slice(1)} Until then its files are not used from here.`;
  }
  if (h.why === "older") {
    return `The dtwin bridge on ${at}${pid} is an older version that cannot show it has the same bridge token, so its files are not used from here. Update dtwin there and restart that session, or set FIGMA_BRIDGE_PORT=${h.port} here to use that one.`;
  }
  return `Another Figma file is open on the dtwin bridge on ${at}${pid}, which an older dtwin does not see. Update the dtwin that asks, or set FIGMA_BRIDGE_PORT=${h.port} there.`;
}
const listed = (rows: readonly (ClientRow | null)[] | null): string => (rows ?? []).map((r) => JSON.stringify(r?.file || "(unidentified)")).join(", ");

/** `primary` with the files of the bridges `around` it beside its own. `serving`: for a request that another process sent
 *  through the bridge this one holds (guardServed). */
export function acrossBridges({ primary, port, around, memory, clock = systemClock }: Bridges, serving = false): Upstream {
  // Every bridge as it is now. The first one gone: nothing here can be answered without it.
  async function look(): Promise<Look> {
    const asked = clock.now();
    const [view, { beside, hidden }] = await Promise.all([primary.view(), around()]);
    if (!view) {
      memory.ended(port);
      throw new BridgeGoneError("before", "it no longer answers");
    }
    memory.saw(port, runOf(view), view.pid ?? null, view.clients, asked);
    const seen = [{ up: primary, view }, ...(serving ? [] : beside)];
    // For an older asker, the files next door are there and out of reach.
    const next = serving ? beside.map((b): Hidden => ({ port: b.port, pid: b.view.pid ?? null, why: "other", rows: b.view.clients })) : [];
    return { seen, rows: seen.flatMap((s) => s.view.clients), hidden: [...hidden, ...next] };
  }
  // The files that have not come back, with every file that is known to be open somewhere left out.
  const missingNow = (l: Look) => memory.missing(l.rows, l.hidden.flatMap((h) => h.rows ?? []));
  // Could `row` be the file `target` means? One that has not said its name could be any.
  const couldBe = (row: ClientRow | null, target: string): boolean => target === "" || !row?.file || matchTarget([row], target).length > 0;
  const naming = (rows: ClientRow[]): boolean => rows.some((r) => !r.identified && r.uptimeMs < IDENTIFY_GRACE_MS);
  // How long another open file may still be on its way to one of them.
  function settleLeft(l: Look, target: string): number {
    const now = clock.now();
    const missing = missingNow(l).filter(({ row }) => (isConnId(target) ? !!row && memory.known(target)?.instanceId === row.instanceId : couldBe(row, target)));
    return Math.max(0, ...l.seen.map(({ view }) => Math.max(view.settleLeftMs, l.rows.length && !view.clients.length ? view.backLeftMs ?? 0 : 0)), ...missing.map(({ at }) => at + SETTLE_MS - now));
  }

  // Look until `ready` says so, `signal` aborts, or nothing more is worth waiting for (`deadline`, read each time).
  async function until(ready: (l: Look) => boolean, deadline: (l: Look, now: number) => number, signal?: AbortSignal): Promise<Look> {
    for (;;) {
      const l = await look();
      if (signal?.aborted) throw abortReason(signal, "request aborted before it was sent");
      const now = clock.now();
      if (ready(l) || now >= deadline(l, now)) return l;
      await new Promise<void>((r) => { clock.after(LOOK_MS, r); });
    }
  }

  // The one connected file that `t` names whatever else may be missing: by connection id, or by fileKey.
  const exact = (t: string, rows: ClientRow[]): ClientRow | null => (isConnId(t) ? memory.find(t, rows) : rows.find((r) => t !== "" && r.fileKey === t) ?? null);

  // Wait until `target` can be routed, for at most `waitMs` (server-core awaitClient has the reasons for each rule).
  function awaited(t: string, waitMs: number, signal?: AbortSignal): Promise<Look> {
    const byConnId = isConnId(t);
    const windowMs = waitMs > 0 ? waitMs : 0;
    const start = clock.now();
    let liveAt: number | null = null;
    return until((l) => {
      const { rows } = l;
      if (exact(t, rows)) return true;
      if (!rows.length || naming(rows)) return false;
      const settled = settleLeft(l, t) <= 0;
      if (byConnId) return settled || !memory.known(t);
      if (t === "") return settled || rows.length > 1;
      const p = presence(rows, t);
      return p.kind === "ambiguous" || (p.kind === "one" && settled);
    }, (l, now) => {
      const { rows } = l;
      if (rows.length) liveAt ??= now;
      const named = t !== "" && !byConnId;
      const own = named && liveAt !== null ? liveAt + Math.min(windowMs, NAMED_CLIENT_WAIT_MS) : start + windowMs;
      const cap = (liveAt ?? start) + Math.max(Math.min(windowMs, NAMED_CLIENT_WAIT_MS), SETTLE_MS) + IDENTIFY_GRACE_MS;
      // Never before the settle is over, or while a hello is due; and with something connected, never past the cap.
      const late = now + Math.max(settleLeft(l, t), naming(rows) ? LOOK_MS : 0);
      return rows.length ? Math.min(Math.max(own, late), cap) : Math.max(own, Math.min(late, start + SETTLE_MS));
    }, signal);
  }

  // Everything missing that could be the file `t` means, in words. `t` "" is any file. `all`: with the files behind another
  // token, which are never the one meant but may be the one looked for.
  function doubts(l: Look, t: string, all = false): string[] {
    const here = (row: ClientRow): boolean => l.rows.some((r) => sameFile(r, row));
    const hidden = l.hidden.filter((h) => (all || h.why !== "token") && (h.rows ? h.rows.some((r) => !here(r) && couldBe(r, t)) : true));
    return [...hidden.map((h) => hiddenNote(h, !serving)), ...missingNotes(l, t)];
  }
  function missingNotes(l: Look, t: string): string[] {
    const missing = missingNow(l).filter(({ row }) => couldBe(row, t));
    if (!missing.length) return [];
    const files = missing.map(({ row }) => row).filter((r) => r !== null), all = !serving && files.length === missing.length;
    const twin = files.some((f) => l.rows.some((r) => !!r.file && r.file === f.file));
    return [`${all ? listed(files) : "A Figma file"} was open on a dtwin bridge that has ended (port ${[...new Set(missing.map((m) => m.port))].join(", ")}) and has not connected again. ${twin ? "The one with the same name that is listed may be another file. " : ""}` +
          `A plugin window behind another tab can take up to ${Math.ceil(LOST_FILE_MS / 60_000) - 1} minutes to; bring it to the front, or, if it is closed, wait that long.`];
  }

  // Nothing is connected, and a plugin that is refused for its age is trying to.
  const old = (l: Look): boolean => !l.rows.length && l.seen.some((s) => s.view.oldPlugin);
  const oldNotes = (l: Look): string[] => (old(l) ? [oldPluginNote] : []);

  const withNotes = (e: Error, notes: readonly string[]): Error => (notes.length ? new Error([e.message, ...notes].join("\n")) : e);
  const unsure = (l: Look, t: string, notes: readonly string[]): Error => {
    if (!serving) memory.shown(l.rows);
    const here = l.rows.map((e) => `  ${e.connId}  ${JSON.stringify(e.file || "(unidentified)")}${e.fileKey ? "  fileKey " + e.fileKey : ""}`).join("\n");
    return new Error(`it is not certain which Figma file this is for, so nothing was sent. Connected here:\n${here}\nBut another file may be meant:\n${notes.map((n) => "  " + n).join("\n")}\n` +
      (t === "" ? `To use a file that is listed here, say which one: ${pickClient}. A connId or fileKey is never in doubt.`
        : `The name ${JSON.stringify(t)} may mean either. To use a file that is listed here, give its connId or fileKey: those are never in doubt.`));
  };

  // The one row `t` means, or the refusal.
  function resolve(l: Look, t: string): ClientRow {
    const { rows } = l;
    const row = exact(t, rows);
    if (row) return row;
    if (isConnId(t)) {
      if (rows.filter((r) => r.connId === t).length > 1) throw new Error(`'${t}' names a file on each of two bridges — use the fileKey or part of the file name.\n${refusal(rows, null).message}`);
      const was = memory.known(t);
      if (!serving) memory.shown(rows);
      const now = rows.length ? `Connected now:\n${rows.map((e) => `  ${e.connId}  ${JSON.stringify(e.file || "(unidentified)")}`).join("\n")}\n` : "Nothing is connected now. ";
      throw withNotes(new Error(`no connected Figma file matches '${t}'${was && !serving ? `: that connection, to ${JSON.stringify(was.file || "(unidentified)")}, has ended` : ""}, so nothing was sent. ` +
        `An id lasts as long as its connection. ${now}${sentence("list the files again (`dtwin list clients`, figma_list_clients) and use an id from there, or the file name")}`), [...oldNotes(l), ...doubts(l, "", true)]);
    }
    const p = presence(rows, t);
    if (p.kind === "ambiguous" && !serving) memory.shown(rows);
    const notes = doubts(l, t);
    if (p.kind !== "one") throw withNotes(refusal(rows, t, old(l)), doubts(l, t, true));
    if (notes.length) throw unsure(l, t, notes);
    return p.row;
  }

  // A request whose file was chosen by an asker that looks at every bridge itself. Left to check is only what it cannot
  // know: a file this process saw on a bridge that has ended since.
  async function chosen<C extends Cmd>(cmd: C, args: Commands[C]["args"], o: UpstreamRequest, t: string): Promise<Sent<C>> {
    if (!isConnId(t)) {
      const back = (l: Look): number => Math.max(0, ...missingNow(l).filter(({ row }) => couldBe(row, t)).map(({ at }) => at + SETTLE_MS - clock.now()));
      const l = await until((n) => exact(t, n.rows) !== null || back(n) <= 0, () => Infinity, o.signal);
      const notes = exact(t, l.rows) ? [] : missingNotes(l, t);
      if (notes.length) throw unsure(l, t, notes);
    }
    return primary.request(cmd, args, o);
  }

  async function request<C extends Cmd>(cmd: C, args: Commands[C]["args"], o: UpstreamRequest): Promise<Sent<C>> {
    if (serving && o.asked !== undefined) return chosen(cmd, args, o, o.asked ?? "");
    const t = o.target ?? "";
    const waitMs = o.waitMs ?? 0;
    for (let misses = 0; ;) {
      const l = await awaited(t, misses ? 0 : waitMs, o.signal);
      const row = resolve(l, t);
      const at = l.seen.find((s) => s.view.clients.includes(row)) ?? { up: primary, view: { clients: [], settleLeftMs: 0 } };
      // An older bridge gives its ids out again after a restart, so it gets the target as it was given.
      const pin = at.view.run !== undefined || isConnId(t) ? row.connId : o.target;
      try {
        const sent = await at.up.request(cmd, args, { ...o, target: pin, asked: o.target ?? null, waitMs: 0 });
        if (sent.client && !serving) memory.shown([sent.client]);
        return sent;
      } catch (e) {
        // It left after the look, and nothing was sent: look again, for the file that was asked for.
        if (pin !== row.connId || ++misses > MAX_MISSES || !hasLeft(errMsg(e), row.connId)) throw e;
      }
    }
  }

  async function listing(): Promise<Listing> {
    const cap = clock.now() + SETTLE_MS + IDENTIFY_GRACE_MS;
    const l = await until((n) => settleLeft(n, "") <= 0 && !naming(n.rows), () => cap);
    memory.shown(l.rows);
    const inDoubt = doubts(l, "");
    // Another token or an old version is said even when that bridge has no file: the next one opened may land there.
    const rest = l.hidden.map((h) => hiddenNote(h, true)).filter((n) => !inDoubt.includes(n));
    return { clients: l.rows, notes: [...oldNotes(l), ...inDoubt, ...rest], sure: inDoubt.length === 0 };
  }

  return {
    kind: primary.kind,
    address: primary.address,
    request,
    async awaitClient(target, waitMs) {
      if (primary.kind !== "own") return primary.awaitClient(target, waitMs);
      const l = await awaited(target ?? "", waitMs);
      const own = await primary.awaitClient(target, 0);
      return { everConnected: l.rows.length > 0 || (own?.everConnected ?? false), notes: [...oldNotes(l), ...doubts(l, "", true)] };
    },
    listing,
    listClients: async () => (await listing()).clients,
    async connectionInfo(connId) {
      const { seen, rows } = await look();
      const at = seen.find((s) => s.view.clients.some((r) => r.connId === connId)) ?? seen[0];
      const info = await (at?.up ?? primary).connectionInfo(connId);
      if (seen.length === 1 || !info.connection) return info;
      return { ...info, connection: { ...info.connection, clients: rows, clientsConnected: rows.length } };
    },
    async view() {
      const l = await look();
      return { clients: l.rows, settleLeftMs: settleLeft(l, "") };
    },
  };
}

/** Is `why` a bridge's refusal because that connection is not there (presence.ts refusal)? */
const hasLeft = (why: string, connId: string): boolean => why.startsWith(`no connected Figma file matches '${connId}'`) || why.startsWith("Figma plugin not connected");

/** What tells the bridge of `view` from the next one on its port. */
export const runOf = (view: BridgeView): string => view.run ?? `pid ${view.pid ?? "?"}`;

/** A held bridge's side of a request that another process sent through it: the same rule, with what THIS process knows of
 *  the other bridges. The bridge's own files are all it serves. */
export const guardServed = (b: Bridges): Upstream["request"] => acrossBridges(b, true).request;

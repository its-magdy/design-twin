// all-bridges.ts — one view over every bridge this user runs.
//
// The plugin can reach three ports, and two bridges can run at once: two sessions with different FIGMA_BRIDGE_PORT
// values, two that started at the same moment, one from an older version. An open file is connected to one of them —
// whichever its window found first — so a command that asked only its own bridge would miss the others' files, and
// without a target would take the one file it does see for the only one. acrossBridges puts the other bridges' files
// beside this one's: a listing shows them all, a request goes to the bridge its file is on, and one that names no file
// is refused when there are several, wherever they are.
//
// It is all on the asking side. The other bridges are asked over the daemon socket for what any version answers (their
// status, a request), so an older one needs no change, and nothing is moved or stopped.
//
// The waits follow the rules of server-core's awaitClient, with the settle (another open file may still be on its way)
// taken over every bridge: a window that is redialling can land on any of them.
import { abortReason } from "./abort-reason.ts";
import { systemClock } from "./clock.ts";
import type { Clock } from "./clock.ts";
import { BridgeGoneError } from "./daemon.ts";
import { presence, refusal } from "./presence.ts";
import { isConnId } from "./route.ts";
import type { BridgeView, Upstream } from "./route.ts";
import type { ClientRow } from "./server-core.ts";
import { IDENTIFY_GRACE_MS, NAMED_CLIENT_WAIT_MS, SETTLE_MS } from "./timeouts.ts";

// While waiting: how often each bridge is looked at, and how often new ones are looked for.
const LOOK_MS = 100;
const FIND_MS = 500;

interface Seen { up: Upstream; view: BridgeView }

/** `primary` with the files of `others()` — asked again for every call — beside its own. */
export function acrossBridges(primary: Upstream, others: () => Promise<Upstream[]>, clock: Clock = systemClock): Upstream {
  // Every bridge that answers, `primary` first. One of the others that has just gone is not an error; `primary` is.
  async function look(rest: Upstream[]): Promise<Seen[]> {
    const views = await Promise.all([primary, ...rest].map(async (up): Promise<Seen | null> => {
      const view = await up.view().catch((e: unknown) => { if (up === primary) throw e; return null; });
      return view ? { up, view } : null;
    }));
    if (!views[0]) throw new BridgeGoneError("before", "it no longer answers");
    return views.filter((v) => v !== null);
  }
  const rowsOf = (seen: Seen[]): ClientRow[] => seen.flatMap((s) => s.view.clients);
  const settleOf = (seen: Seen[]): number => Math.max(...seen.map((s) => s.view.settleLeftMs));
  const naming = (rows: ClientRow[]): boolean => rows.some((r) => !r.identified && r.uptimeMs < IDENTIFY_GRACE_MS);

  // Look until `ready` says so, `signal` aborts, or nothing more is worth waiting for (`deadline`, read each time).
  async function until(ready: (seen: Seen[]) => boolean, deadline: (seen: Seen[], now: number) => number, signal?: AbortSignal): Promise<Seen[]> {
    let rest = await others();
    let foundAt = clock.now();
    for (;;) {
      const seen = await look(rest);
      if (signal?.aborted) throw abortReason(signal, "request aborted before it was sent");
      const now = clock.now();
      if (ready(seen) || now >= deadline(seen, now)) return seen;
      await new Promise<void>((r) => { clock.after(LOOK_MS, r); });
      if (clock.now() - foundAt >= FIND_MS) { rest = await others(); foundAt = clock.now(); }
    }
  }

  // Wait until `target` can be routed, for at most `waitMs` (server-core awaitClient has the reasons for each rule).
  function awaited(target: string | null | undefined, waitMs: number, signal?: AbortSignal): Promise<Seen[]> {
    const t = target ?? "";
    const byConnId = t !== "" && isConnId(t);
    const windowMs = waitMs > 0 ? waitMs : 0;
    const start = clock.now();
    let liveAt: number | null = null;
    return until((seen) => {
      const rows = rowsOf(seen);
      if (byConnId && rows.some((r) => r.connId === t)) return true;
      if (!rows.length || naming(rows)) return false;
      const settled = settleOf(seen) <= 0;
      if (t === "" || byConnId) return byConnId || settled || rows.length > 1;
      const p = presence(rows, t);
      return p.kind === "ambiguous" || (p.kind === "one" && (settled || p.row.fileKey === t));
    }, (seen, now) => {
      const rows = rowsOf(seen);
      if (rows.length) liveAt ??= now;
      const named = t !== "" && !byConnId;
      const own = named && liveAt !== null ? liveAt + Math.min(windowMs, NAMED_CLIENT_WAIT_MS) : start + windowMs;
      const cap = (liveAt ?? start) + Math.max(Math.min(windowMs, NAMED_CLIENT_WAIT_MS), SETTLE_MS) + IDENTIFY_GRACE_MS;
      // Never before the settle is over, or while a hello is due; and with something connected, never past the cap.
      const late = now + Math.max(settleOf(seen), naming(rows) ? LOOK_MS : 0);
      return rows.length ? Math.min(Math.max(own, late), cap) : Math.max(own, Math.min(late, start + SETTLE_MS));
    }, signal);
  }

  return {
    kind: primary.kind,
    address: primary.address,
    async request(cmd, args, o) {
      const { target } = o;
      const seen = await awaited(target, o.waitMs ?? 0, o.signal);
      const rows = rowsOf(seen);
      // Two bridges of an older version can each have a c1.
      if (target && isConnId(target) && rows.filter((r) => r.connId === target).length > 1) {
        throw new Error(`'${target}' names a file on each of two bridges — use the fileKey or part of the file name.\n${refusal(rows, null).message}`);
      }
      const p = presence(rows, target);
      if (p.kind === "one") {
        const at = seen.find((s) => s.view.clients.includes(p.row));
        // The target as it was given: that bridge resolves it again, by the same rules, at the moment it sends.
        if (at) return at.up.request(cmd, args, o);
      }
      // One bridge: its own answer, which knows more (a file that has just left). Several: only here are all files known.
      if (seen.length === 1) return primary.request(cmd, args, { ...o, waitMs: 0 });
      throw refusal(rows, target);
    },
    async awaitClient(target, waitMs) {
      if (primary.kind !== "own") return primary.awaitClient(target, waitMs);
      const rows = rowsOf(await awaited(target, waitMs));
      const own = await primary.awaitClient(target, 0);
      return { everConnected: rows.length > 0 || (own?.everConnected ?? false) };
    },
    async listClients() {
      const cap = clock.now() + SETTLE_MS + IDENTIFY_GRACE_MS;
      return rowsOf(await until((seen) => settleOf(seen) <= 0 && !naming(rowsOf(seen)), () => cap));
    },
    async connectionInfo(connId) {
      const seen = await look(await others());
      const at = seen.find((s) => s.view.clients.some((r) => r.connId === connId)) ?? seen[0];
      const info = await (at?.up ?? primary).connectionInfo(connId);
      if (seen.length === 1 || !info.connection) return info;
      const clients = rowsOf(seen);
      return { ...info, connection: { ...info.connection, clients, clientsConnected: clients.length } };
    },
    async view() {
      const seen = await look(await others());
      return { clients: rowsOf(seen), settleLeftMs: settleOf(seen) };
    },
  };
}

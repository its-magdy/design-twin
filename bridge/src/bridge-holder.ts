// bridge-holder.ts — find the bridge's owner, or take the bridge and share it: one module for the three ways a
// process reaches the plugin.
//
// Port 8787 has one owner. Every front-end used to work out for itself whether a daemon already held it, when to
// open a bridge of its own, whether to publish that bridge on the daemon socket, and how to let go — three times,
// with three startup orders and teardowns (the CLI's one-shot session, `dtwin serve`, and the MCP server, whose
// version kept five module globals, an in-flight memo against a double bind, and read the daemon's frame counters
// across the seam to decide whether it could exit). Here it is once. A front-end picks a LIFETIME and supplies its
// events; the holder hides probe-or-bind, publishing on the daemon socket, whether others used it, the idle
// window, and releasing exactly once.
//
//   one-shot  a CLI command: the running daemon when there is one, else a bridge of its own for as long as the command
//             runs, published on the daemon socket meanwhile, so that a second command or session shares it. release()
//             closes it, after a change to a file that somebody else sent through it (served-session.ts retire).
//   serve     `dtwin serve`: must be the owner (a live daemon is refused, naming --stop; a command that holds the bridge
//             is waited for), publishes its bridge on the daemon socket with the settings' idle window, and owns the
//             process's signals (daemon.ts serve).
//   session   the MCP server: lives as long as its MCP client. Re-resolves the owner whenever it does not hold the
//             bridge itself (a daemon it routed through may have gone — that session closed, `dtwin stop`), so it
//             takes the bridge over when the owner goes. Until then it looks at the bridges every TOKEN_RECHECK_MS, so
//             that it knows what was on one that ends (watch, below). Holding it, it publishes it with no idle window; when the
//             client leaves (clientLeft) it releases at once unless OTHER processes have used the socket, and then
//             keeps serving them with the settings' idle window.
//
// For all three:
//   - a port held by a bridge that is not on the socket yet (another process starting at the same moment) is looked at
//     again for SHARE_WAIT_MS. Held by something else, a one-shot or a session uses a bridge of this user's on another
//     port when one is up; else the held port is the caller's error, never an exit.
//   - bridges on several ports are used as one (all-bridges.ts): each open file is reachable whichever it is on. A
//     one-shot or a session joins one on another port that has files, rather than open a second. Only a bridge that has
//     proved it uses the same token (daemon.ts sameToken): with another one, or a version that cannot prove it, its files
//     are not used, and a request that may mean one of them is refused (all-bridges.ts).
//   - a bridge that ends under a request (its command finished, it was stopped or killed) is replaced: what was not sent
//     yet, and any read, is sent again on the next one (steady, below), to the same file or not at all. A change that may
//     have been applied is not.
//
// The saved token can be rotated or forgotten while a holder lives. Every bind, and every daemon lookup of a session,
// reads it again (settings.ts refreshToken); deleted, the bind is refused — never the old token, never a new mint.
// And a session or a `serve` lets its bridge go, with every plugin on it, once the token it admits with is not the
// saved one any more: checked on each session call and every TOKEN_RECHECK_MS, so it does not depend on the
// rotating command having reached the daemon socket.
//
// What the front-ends keep: their own events (the CLI's command finishing, the MCP server's stdin / stdout errors
// / signals) turned into release() or clientLeft(), and what to do once `released` settles (exit).
import { daemonUpstream, ownUpstream, servedBridge, statusView, viewOf } from "./route.ts";
import type { HeldBridge, Upstream } from "./route.ts";
import type { DaemonBridge, DaemonConnection, DaemonStatusView, ServeHandle } from "./daemon.ts";
import * as daemon from "./daemon.ts";
import { acrossBridges, guardServed, hiddenNote, runOf } from "./all-bridges.ts";
import type { Around, Beside, Hidden } from "./all-bridges.ts";
import { bridgeMemory } from "./bridge-memory.ts";
import { systemClock } from "./clock.ts";
import { ipcKey } from "./daemon-auth.ts";
import { holderRunning, recordBridge, recordedAddress, stillRuns } from "./bridge-record.ts";
import { repeatable } from "./commands.ts";
import type { About } from "./served-session.ts";
import { commitToken, daemonAddressOf, humanMs, refreshToken, SavedTokenError, tokenRevoked } from "./settings.ts";
import type { BridgeSettings } from "./settings.ts";
import type { Bridge, BridgeOptions } from "./server-core.ts";
import { errCode, errMsg } from "./errmsg.ts";
import { onceLog } from "./once-log.ts";
import { portHolder } from "./port-probe.ts";
import type { PortHolder } from "./port-probe.ts";
import { ALLOWED_PORTS } from "./ports.ts";
import { SHARE_POLL_MS, SHARE_WAIT_MS, SILENT_ASK_MS, TIMEOUTS, TOKEN_RECHECK_MS } from "./timeouts.ts";
import { refreshInstalledPlugin } from "./plugin-install.ts";
import { holderVersionProblem } from "./staleness.ts";

export type Lifetime = "one-shot" | "serve" | "session";

/** What the holder needs of a bridge it opens: what the route's adapters use (HeldBridge) and when it is bound.
 *  server-core's createBridge result is one; a suite passes a fake. It is given the settings with their token
 *  committed (commitToken): it only admits with it. */
export type OwnBridge = HeldBridge & Pick<Bridge, "listening">;
export type BridgeFactory = (settings: BridgeSettings, opts: BridgeOptions) => OwnBridge;

/** What the holder needs of the daemon socket, bound to one resolved address (daemonSide). */
export interface DaemonSide {
  /** why the socket's location cannot be used (daemon.sockProblem), or null. connect() and status() find no daemon
   *  there and only warn on stderr, so a caller that must say why (doctor) asks first. */
  refused(): string | null;
  /** the live daemon's connection, or null */
  connect(): Promise<DaemonConnection | null>;
  /** `timeoutMs`: how long to wait for its answer (daemon.ts's own budget when absent); `hold`: takes the connection that
   *  had none. Null is no daemon: one that is there and suspended throws (daemon.SilentHolderError), also when it takes no
   *  more connections, if it wrote itself down (bridge-record.ts). */
  status(timeoutMs?: number, hold?: daemon.Hold): Promise<DaemonStatusView | null>;
  /** what a bare connect finds there: asked without counting as use (daemon.ts listening) */
  listening(): Promise<daemon.Listening>;
  /** the same for an older bridge, with a wait for a sign that it was taken (daemon.ts knock) */
  knock(waitMs: number, hold: daemon.Hold): Promise<daemon.Listening>;
  /** does it use this token? null: cannot be told (daemon.ts sameToken) */
  sameToken(token: string): Promise<boolean | null>;
  /** throws when a live daemon (or a foreign holder) already has the socket */
  assertNoDaemon(): Promise<string>;
  serve(bridge: DaemonBridge, o: { idleMs: number; signals: boolean; log: (m: string) => void; about?: About; proofKey?: Buffer; version?: string | null }): Promise<ServeHandle>;
  /** stops the live daemon: what it was and what was cut off; false when none is running (daemon.ts stop) */
  stop(): Promise<daemon.Stopped | false>;
}

/** The daemon module, bound to the address `settings` resolve to (settings.ts daemonAddressOf) — resolved here, once —
 *  and, when nothing is there, to the one a bridge started from another place wrote down (bridge-record.ts). `look`: for
 *  a command that uses another bridge, whose questions must not count as use of this one (served-session.ts). */
export function daemonSide(settings: BridgeSettings, look = false): DaemonSide {
  const at = daemonAddressOf(settings);
  const elsewhere = (): daemon.ReachableAddress | null => {
    const r = recordedAddress(settings);
    return r && !(at.ok && at.sock === r.sock) ? r : null;
  };
  // What `ask` answers here, or there.
  const either = async <T>(ask: (a: daemon.DaemonAddress) => Promise<T>): Promise<T> => {
    const here = await ask(at);
    const other = here ? null : elsewhere();
    return other ? ask(other) : here;
  };
  // Nobody answers. The socket of a crashed process and that of a suspended one whose queue is full look the same; the
  // process that wrote itself down tells.
  const notSuspended = async (outcome?: string): Promise<void> => {
    const h = await holderRunning(settings);
    if (h && await daemon.listening(h.address) !== "no") throw new daemon.SilentHolderError(h.address.sock, { pid: h.pid }, outcome);
  };
  const eitherListening = async (ask: (a: daemon.DaemonAddress) => Promise<daemon.Listening>): Promise<daemon.Listening> => {
    const here = await ask(at);
    const other = here === "yes" ? null : elsewhere();
    const there = other ? await ask(other) : "no";
    return there === "no" ? here : there;
  };
  return {
    refused: () => daemon.sockProblem(at),
    connect: () => either((a) => daemon.connect(a, undefined, look)),
    async status(timeoutMs, hold) {
      const st = await either((a) => daemon.status(a, timeoutMs, look, hold));
      if (!st) await notSuspended();
      return st;
    },
    listening: () => eitherListening(daemon.listening),
    knock: (waitMs, hold) => eitherListening((a) => daemon.knock(a, waitMs, hold)),
    sameToken: (token) => either((a) => daemon.sameToken(a, token)),
    async assertNoDaemon() {
      const sock = await daemon.assertNoDaemon(at);
      const other = elsewhere();
      if (other && await daemon.listening(other) === "yes") await daemon.assertNoDaemon(other);
      await notSuspended("Not starting another one on that socket.");
      return sock;
    },
    async serve(bridge, o) {
      let forget = (): void => { /* nothing written yet */ };
      let closed = false;
      const h = await daemon.serve({ ...bridge, close() { closed = true; forget(); bridge.close(); } }, at, o);
      if (!closed) forget = recordBridge(settings, h.sock);
      return h;
    },
    async stop() {
      const stopped = await either((a) => daemon.stop(a));
      if (!stopped) await notSuspended("Nothing was stopped.");
      return stopped;
    },
  };
}

export interface HolderDeps {
  settings: BridgeSettings;
  createBridge: BridgeFactory;
  /** the daemon side for the settings as they are NOW (daemonSide): a token this process mints and saves keys every
   *  later lookup, so a first-run session still finds the daemon a later `dtwin serve` names from that token */
  daemon: (settings: BridgeSettings, look?: boolean) => DaemonSide;
  /** the front-end's log line (stderr) */
  log: (m: string) => void;
  /** how often a held bridge's token is checked against the saved one, and the other bridges are looked at
   *  (TOKEN_RECHECK_MS); a suite shortens it */
  tokenRecheckMs?: number;
  /** what answers on a held port (port-probe.ts portHolder); a suite passes a fake */
  portHolder?: (port: number, timeoutMs: number) => Promise<PortHolder>;
  /** how long a process looks for the socket of a bridge that holds the port (SHARE_WAIT_MS); a suite shortens it */
  shareWaitMs?: number;
}

/** Where this process is in relation to the bridge, for a status line. */
export type Held =
  | { kind: "none" }
  | { kind: "daemon"; sock: string }
  | { kind: "own"; port: number; sock: string | null };

export interface Holder {
  /** Where requests go now: a daemon's socket, or the bridge this process holds — resolved as the lifetime says.
   *  Concurrent calls share one resolution (two first calls never both bind). */
  upstream(): Promise<Upstream>;
  /** session: the client has gone. Releases now unless other processes have used the shared socket; then serves
   *  them on, and releases after the settings' idle window without one. Once only; a no-op for other lifetimes. */
  clientLeft(how: string): void;
  /** Let go of everything this process holds, exactly once: the served socket (its forwarded requests aborted, its
   *  file unlinked) and the bridge (a cancel frame for every request still in flight). `why` is logged when given. */
  release(why?: string): void;
  /** Settles with the reason once the holder has let go — release(), clientLeft, `dtwin stop`, the idle shutdown. */
  readonly released: Promise<string>;
  /** Settles once nothing is held any more: at release(), or for a one-shot after the changes it waits for. */
  readonly letGo: Promise<void>;
  held(): Held;
}

const RELEASED = "the bridge has been released";

/** The bridge is held by a dtwin of another version than this one (staleness.ts holderVersionProblem, whose text it
 *  carries): nothing was sent through it, and nothing was stopped. */
export class OtherVersionError extends Error {
  constructor(why: string) {
    super(why);
    this.name = "OtherVersionError";
  }
}

/** Open a bridge of this process's own on the settings' port, settled once it holds the port. The one bind there is:
 *  the holder's (bind, below — after committing the token and refreshing the plugin copy) and `dtwin doctor`'s probe
 *  (bridge-observer.ts probePlugin — with neither) both go through it, so the two cannot drift. `survive`: a held port
 *  (or any other bind failure) rejects with server-core's message, the bridge closed — the caller's error; without it
 *  server-core prints that message and exits 1. */
export async function openBridge<B extends OwnBridge>(create: (settings: BridgeSettings, opts: BridgeOptions) => B, settings: BridgeSettings, survive: boolean): Promise<B> {
  let failed: (e: Error) => void = () => {};
  const bindFailed = new Promise<never>((_, reject) => { failed = reject; });
  const b = create(settings, survive ? { onListenError: (e) => failed(e) } : {});
  try {
    await (survive ? Promise.race([b.listening, bindFailed]) : b.listening);
  } catch (e) {
    b.close();
    throw e;
  }
  return b;
}

export function bridgeHolder(lifetime: Lifetime, deps: HolderDeps): Holder {
  const { log } = deps;
  // The settings, with their token committed before our first bind (commitToken): a token minted then is saved from
  // then on, and a rebind must not write it over a file rotated since, nor print it again. Committed once per token,
  // even when that first bind then fails (a held port): a token adopted from the saved file later (adoptSaved) is
  // committed again, which only says which one is in play.
  let settings = deps.settings;
  let committed = false;
  // The daemon side for the settings as they are now: resolved once per settings value — again only after a commit
  // changed the token it is keyed on.
  let sideOf: { settings: BridgeSettings; side: DaemonSide } | null = null;
  const side = (): DaemonSide => {
    if (sideOf?.settings !== settings) sideOf = { settings, side: deps.daemon(settings) };
    return sideOf.side;
  };
  // Take the saved token as it is now; true when that changed the settings (another token, or none to use).
  function adoptSaved(): boolean {
    const now = refreshToken(settings);
    if (now === settings) return false;
    settings = now;
    committed = false;
    return true;
  }
  // The bridge this process holds, its adapter, and the socket it is published on (null until serve() bound it).
  let own: { bridge: OwnBridge; up: Upstream; close: () => void } | null = null;
  let served: ServeHandle | null = null;
  let resolving: Promise<Found> | null = null;
  let viaDaemon: string | null = null;
  let gone = false; // session: the client has left
  const about: About = { holder: lifetime };
  let done = false;
  let settle: (why: string) => void = () => {};
  const released = new Promise<string>((r) => { settle = r; });
  let down: () => void = () => {};
  const letGo = new Promise<void>((r) => { down = r; });
  // What is the case with the port, said once: a session finds its bridge again on every call.
  const said = onceLog(log);
  const portIsOurs = (): void => { for (const topic of ["held", "elsewhere"]) said.over(topic); };
  const finish = (why: string): void => {
    if (done) return;
    done = true;
    clearInterval(looks);
    for (const u of unanswered.values()) u.drop();
    settle(why);
  };

  // Open a bridge of our own (openBridge). A held port is this call's error.
  async function bind(): Promise<OwnBridge> {
    // Right before the commit, with nothing awaited in between: a token saved since the settings were read is used,
    // not written over.
    adoptSaved();
    if (!settings.token.ok) throw settings.token.error;
    if (!committed) {
      committed = true;
      const c = commitToken(settings);
      settings = c.settings;
      for (const line of c.notice) log(line);
    }
    // About to hold the bridge, so no plugin is connected to this process yet: the moment to bring an installed
    // per-user copy of the plugin up to this package's (plugin-install.ts — once per process, never from a checkout).
    refreshInstalledPlugin(log);
    const b = await openBridge(deps.createBridge, settings, true);
    // Released while it was binding (the command finished, a signal, the client left): nobody is left to use it.
    if (done) { b.close(); throw new Error(RELEASED); }
    return b;
  }

  // Hold `b`: its adapter, and a close that forgets it — so a session re-resolves instead of talking to a closed
  // server. Closed from outside (`dtwin stop`, the idle shutdown) after the client has gone, nothing is left to do.
  function hold(b: OwnBridge): NonNullable<typeof own> {
    let closed = false;
    const plain = ownUpstream(b);
    const up: Upstream = {
      ...plain,
      async request(cmd, args, o) {
        // Closed under it by somebody else (`dtwin stop`, a new token): this process goes on with the next bridge.
        try { return await plain.request(cmd, args, o); } catch (e) { throw closed && !done ? new daemon.BridgeGoneError("during", errMsg(e)) : e; }
      },
    };
    const close = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(tick);
      own = null;
      served = null;
      resolving = null;
      // Its files are on their way to the next bridge.
      if (sharing) { const v = viewOf(b); memory.saw(settings.port, runOf(v), process.pid, v.clients); memory.ended(settings.port); }
      b.close();
      if (done) down();
      if (lifetime === "serve") finish("the daemon shut down");
      else if (gone) release("the shared bridge was stopped after the MCP client went away — exiting");
    };
    const mine = { bridge: b, up, close };
    own = mine;
    silent.delete(settings.port);
    portIsOurs();
    const tick = setInterval(() => {
      if (own !== mine) return clearInterval(tick);
      dropIfRevoked();
      watch(b);
    }, every);
    tick.unref();
    return mine;
  }

  // Let the held bridge go when its token is no longer the saved one: its plugins were let in with a token that has
  // been revoked. A session binds again on its next call; `serve` ends, as `dtwin token rotate` ends it. Not a
  // one-shot: it lives for one command.
  function dropIfRevoked(): void {
    if (!own || lifetime === "one-shot" || !tokenRevoked(settings)) return;
    const why = "the saved bridge token was replaced or deleted — closing the bridge that used the old one";
    if (lifetime === "serve") return release(why + ". Start it again with `dtwin serve`.");
    log(why + ".");
    const o = own;
    served?.shutdown(); // closes the bridge too (close, above)
    o.close();
  }

  // Publish the held bridge on the daemon socket. `idleMs` 0 for a session while its client is here, and for a one-shot,
  // which nobody has to be told of either.
  function publish(b: OwnBridge, close: () => void, idleMs: number, signals: boolean): Promise<ServeHandle> {
    const proofKey = settings.token.ok ? { proofKey: ipcKey(settings.token.resolved.token) } : {};
    const shared = servedBridge(b, close);
    const request = sharing ? guardServed({ primary: ownUpstream(b), port: settings.port, around: () => around(settings.port), memory }) : shared.request;
    return side().serve({ ...shared, request }, { idleMs, signals, log: lifetime === "one-shot" ? () => { /* quiet */ } : log, about, ...proofKey });
  }

  // Publish it for as long as this process holds it, without waiting for the socket.
  function share(mine: NonNullable<typeof own>): void {
    publish(mine.bridge, mine.close, 0, false).then(
      (h) => {
        // Gone (or this bridge stopped) while the socket was binding: take it down again at once.
        if (own !== mine || done) { h.shutdown(); return; }
        served = h;
        said.over("share");
        // A rotation while it was binding found no socket to stop this bridge through.
        dropIfRevoked();
      },
      // A one-shot has said already what is wrong with the socket's place, when it looked for a daemon there.
      (e) => { if (lifetime !== "one-shot") said.say("share", "not sharing the bridge with other sessions: " + errMsg(e)); },
    );
  }

  // ---- the bridges on the other ports (settings.peers)

  const sharing = (settings.peers ?? []).length > 0;
  const memory = bridgeMemory(systemClock);
  const peerSide = (port: number): DaemonSide => deps.daemon({ ...settings, port }, true);
  // The ports whose bridge did not answer when it was last asked, and whether its files were never known.
  const silent = new Map<number, boolean>();
  // The one connection to a port that waits for its answer, however long that takes. While there is one, every look at that
  // port waits on it: a suspended process takes no connection off its queue, and with a full queue it looks like none.
  const unanswered = new Map<number, daemon.Unanswered>();
  const holdOn = (port: number) => (u: daemon.Unanswered): void => {
    if (done || unanswered.has(port)) return u.drop();
    unanswered.set(port, u);
    void u.over.then(() => {
      unanswered.delete(port);
      // It answers again, or has ended: seen at once, not only at the next turn.
      if (!done && (own ? port !== settings.port : lifetime === "session") && !looking.has(port)) void watchPort(port);
    });
  };
  // Which bridge has shown that it uses the token of these settings, or that it does not.
  let proofs: { settings: BridgeSettings; of: Map<string, boolean | null> } = { settings, of: new Map() };
  async function sameTokenAt(d: DaemonSide, port: number, run: string | undefined): Promise<boolean | null> {
    if (!settings.token.ok) return null;
    // An older one does not know the question. On Windows it needs none: its pipe answers only who proves the token.
    if (run === undefined && process.platform !== "win32") return null;
    if (proofs.settings !== settings) proofs = { settings, of: new Map() };
    const { of } = proofs, key = `${port} ${run ?? ""}`;
    const known = of.get(key);
    if (known !== undefined) return known;
    const same = await d.sameToken(settings.token.resolved.token);
    if (same !== null) of.set(key, same);
    return same;
  }

  /** The bridge on `port` as it is now: usable, there but not to be used, or none. Asked for `waitMs` at most. */
  async function lookAt(port: number, waitMs?: number): Promise<Beside | Hidden | null> {
    const d = peerSide(port);
    const quiet = (pid: number | null = null): Hidden => {
      const was = memory.lastOf(port);
      if (!silent.has(port)) silent.set(port, !was);
      return { port, pid: was?.pid ?? pid, why: "silent", rows: was?.rows ?? null };
    };
    const waiting = unanswered.get(port);
    if (waiting && !await Promise.race([waiting.over.then(() => true), pause(SILENT_ASK_MS).then(() => false)])) return quiet();
    const asked = systemClock.now();
    const status = await d.status(waitMs ?? (silent.has(port) ? SILENT_ASK_MS : undefined), holdOn(port)).catch((e: unknown) => ({ silent: e instanceof daemon.SilentHolderError ? e.pid : null }));
    if (status && "silent" in status) return quiet(status.silent);
    if (!status) {
      // Refused by a stopped process whose queue is full, as by nobody: the pid it gave tells, where it wrote none down.
      const was = memory.lastOf(port), pid = was?.pid ?? null;
      if (was && pid !== null && await d.listening() !== "no" && await stillRuns(pid, Date.now() - (systemClock.now() - was.asked))) return quiet();
      memory.ended(port, silent.get(port) === true, asked);
      silent.delete(port);
      return null;
    }
    silent.delete(port);
    const view = statusView(status);
    // The settings' own port is shared by everybody who names it, as it always was; the others by the same token only.
    const same = port === settings.port || await sameTokenAt(d, port, view.run);
    // The files behind another token never were within reach, so they are not missed when that bridge ends.
    memory.saw(port, runOf(view), view.pid ?? null, same === false ? [] : view.clients, asked);
    if (same === false) return { port, pid: view.pid ?? null, why: "token", rows: view.clients };
    // Another dtwin version: its files are there, and nothing is sent through it (staleness.ts holderVersionProblem).
    // One from before 0.4.0 says no version, and cannot show its token either: this is what there is to do about it.
    if (holderVersionProblem({ version: status.version, port })) return { port, pid: view.pid ?? null, why: "version", rows: view.clients, version: status.version ?? null };
    if (same !== true) return { port, pid: view.pid ?? null, why: view.run === undefined ? "older" : "silent", rows: view.clients };
    return { port, up: peerUpstream(d, port), view };
  }
  /** The bridges on every port but `port`, in the order of the ports. */
  async function around(port: number): Promise<Around> {
    const found = await Promise.all([settings.port, ...(settings.peers ?? [])].filter((p) => p !== port).map((p) => lookAt(p)));
    const out: Around = { beside: [], hidden: [] };
    for (const f of found) if (f) { if ("up" in f) out.beside.push(f); else out.hidden.push(f); }
    return out;
  }
  // A bridge on another port, connected to only for what is asked of it.
  function peerUpstream(d: DaemonSide, port: number): Upstream {
    const found = async (): Promise<Upstream> => {
      const via = await d.connect();
      if (!via) throw new daemon.BridgeGoneError("before", `nothing answers on port ${port} any more`);
      return daemonUpstream(via, () => d.status());
    };
    return {
      kind: "daemon",
      address: `port ${port}`,
      request: async (cmd, args, o) => (await found()).request(cmd, args, o),
      awaitClient: () => Promise.resolve(null),
      listClients: async () => (await d.status())?.clients ?? [],
      connectionInfo: async (connId) => (await found()).connectionInfo(connId),
      view: async () => { const st = await d.status(); return st && statusView(st); },
    };
  }

  // Every TOKEN_RECHECK_MS a process that holds a bridge looks at the others and at its own, and a session that holds none
  // at all of them: when one ends, its files are known, for how long they have been on their way, and that nothing opened
  // in between was missed (bridge-memory.ts LOOKED_MS). A look counts as no use of a bridge (served-session.ts) and says
  // nothing on stderr. An older bridge counts every question as use, and would stay up for ever: once known, it is only
  // connected to. One look at a time for each port, so that a bridge that does not answer holds up no look at another. None
  // while a connection there waits for its answer (unanswered), and with a growing pause while the port refuses them.
  const looking = new Set<number>();
  const every = deps.tokenRecheckMs ?? TOKEN_RECHECK_MS;
  const refusing = new Map<number, { ms: number; until: number }>();
  function watch(b: OwnBridge | null): void {
    if (!sharing) return;
    if (b) {
      const v = viewOf(b);
      memory.saw(settings.port, runOf(v), process.pid, v.clients);
    }
    const now = systemClock.now();
    for (const port of [...(b ? [] : [settings.port]), ...(settings.peers ?? [])]) {
      if (looking.has(port) || unanswered.has(port) || (silent.has(port) && now < (refusing.get(port)?.until ?? 0))) continue;
      void watchPort(port);
    }
  }
  async function watchPort(port: number): Promise<void> {
    looking.add(port);
    try {
      const old = memory.lastOf(port)?.run.startsWith("pid ");
      if (!old || await peerSide(port).knock(WATCH_ASK_MS, holdOn(port)) !== "yes") await lookAt(port, WATCH_ASK_MS);
    } finally {
      looking.delete(port);
      if (silent.has(port) && !unanswered.has(port)) {
        const ms = Math.min((refusing.get(port)?.ms ?? every) * 2, WATCH_PAUSE_MS);
        refusing.set(port, { ms, until: systemClock.now() + ms });
      } else refusing.delete(port);
    }
  }
  // A session's looks while it holds no bridge (hold() has its own), from its first call until it ends.
  let looks: ReturnType<typeof setInterval> | undefined;
  function startLooks(): void {
    if (looks !== undefined || lifetime !== "session" || !sharing || done) return;
    looks = setInterval(() => { if (!own) watch(null); }, every);
    looks.unref();
  }

  // ---- finding the bridge

  // A daemon found: its adapter (listings from its status, at the place it was found).
  async function viaDaemonOr(): Promise<Found | null> {
    const d = side();
    const via = await d.connect();
    if (done) throw new Error(RELEASED);
    if (!via) { viaDaemon = null; return null; }
    // A dtwin of another version holds it — the daemon, or the MCP server, that was running when dtwin was updated.
    // Refused, with what to do: this command would run through that one's code, and nothing would say so. Never
    // stopped from here: a session may be at work through it.
    const other = holderVersionProblem({ version: via.version, pid: via.pid, port: settings.port });
    if (other) { viaDaemon = null; throw new OtherVersionError(other); }
    viaDaemon = via.sock;
    portIsOurs();
    return { up: daemonUpstream(via, () => d.status()), port: settings.port };
  }
  const viaPeer = async (p: Beside): Promise<Found> => {
    const d = peerSide(p.port), via = await d.connect();
    if (!via) throw new daemon.BridgeGoneError("before", `nothing answers on port ${p.port} any more`);
    viaDaemon = via.sock;
    return { up: daemonUpstream(via, () => d.status()), port: p.port };
  };

  // A held port is looked at again until `by`: held by a process that started with this one and has not published its
  // bridge yet, or by one that is just ending. A plain HTTP server is somebody else's, and there is nothing to wait for;
  // whatever else holds the port fails when the time is up. True to try again, else the error to give.
  function heldPort(): (e: unknown) => Promise<true | Error> {
    const by = performance.now() + (deps.shareWaitMs ?? SHARE_WAIT_MS);
    return async (e) => {
      const err = e instanceof Error ? e : new Error(errMsg(e));
      const left = by - performance.now();
      if (errCode(e) !== "EADDRINUSE" || done || left <= 0) return err;
      const h = await (deps.portHolder ?? portHolder)(settings.port, left);
      if (h.holder === "http") return otherProgram(settings.port, h);
      said.say("held", `port ${settings.port} is held and no shared bridge is up yet — looking again, in case another session is just starting.`);
      await pause(SHARE_POLL_MS);
      return true;
    };
  }

  // A one-shot or a session: the bridge that is up, or one of its own.
  async function resolveShared(): Promise<Found> {
    if (own) return { up: own.up, port: settings.port };
    const again = heldPort();
    let b: OwnBridge;
    // Around again whenever the saved token changed under a step: neither a daemon found nor a bridge bound with the
    // earlier one is used.
    for (;;) {
      // The daemon is looked up under the saved token as it is now (it names the pipe on Windows). With none left to
      // use there is no lookup either: on POSIX the socket answers whatever the token, and may be an old one's.
      adoptSaved();
      if (!settings.token.ok && settings.token.error instanceof SavedTokenError) throw settings.token.error;
      const via = await viaDaemonOr();
      if (adoptSaved()) continue;
      if (via) return via;
      const joined = (await around(settings.port)).beside.find((p) => p.view.clients.length > 0);
      if (done) throw new Error(RELEASED);
      if (joined) {
        try { return await viaPeer(joined); } catch (e) { if (!(e instanceof daemon.BridgeGoneError)) throw e; continue; }
      }
      try {
        b = await bind();
      } catch (e) {
        const next = await again(e);
        if (next === true) continue;
        const { beside: [other], hidden }: Around = errCode(e) === "EADDRINUSE" && !done ? await around(settings.port) : { beside: [], hidden: [] };
        if (other) {
          said.say("elsewhere", `port ${settings.port} is held by something that does not share a bridge — using the bridge on port ${other.port}.`);
          return viaPeer(other);
        }
        if (hidden.length) throw new Error([errMsg(next), ...hidden.map((h) => hiddenNote(h, true))].join("\n"));
        throw gone && errMsg(e) === RELEASED ? new Error("the MCP client went away before the bridge was up") : next;
      }
      if (!tokenRevoked(settings)) break;
      b.close();
    }
    const mine = hold(b);
    share(mine);
    return { up: mine.up, port: settings.port };
  }

  async function resolveServe(): Promise<Found> {
    const again = heldPort();
    let b: OwnBridge;
    let waiting = false;
    for (;;) {
      if (done) throw new Error(RELEASED);
      // A command's own bridge goes when the command ends.
      const now = await side().status().catch(() => null);
      if (now?.holder === "one-shot") {
        if (!waiting) log(`another dtwin command (pid ${now.pid ?? "?"}) is using port ${settings.port} — starting when it is done.`);
        waiting = true;
        await pause(SHARE_POLL_MS);
        continue;
      }
      // The already-running probe FIRST: with a daemon up, its own refusal is the right answer, which names --stop.
      // serve() probes again right before listening (the race is handled there). No saved token yet (Windows, first run):
      // nothing can be serving a pipe named from a token nobody saved, and bind() commits the one it mints — the socket
      // is then named from it.
      try { await side().assertNoDaemon(); } catch (e) { if (errMsg(e) !== daemon.NO_DAEMON_TOKEN) throw e; }
      if (done) throw new Error(RELEASED);
      try { b = await bind(); break; } catch (e) {
        const next = await again(e);
        if (next !== true) throw next;
      }
    }
    const mine = hold(b);
    let h: ServeHandle;
    try {
      h = await publish(b, mine.close, settings.idleMs, true);
    } catch (e) {
      // Another daemon won the race to the socket: this bridge serves nobody. Let it go without "the daemon shut down".
      own = null;
      b.close();
      throw e;
    }
    // Released while the socket was binding: release() closed the bridge (hold()'s close); take the socket down too.
    if (done) { h.shutdown(); throw new Error(RELEASED); }
    served = h;
    return { up: mine.up, port: settings.port };
  }

  // One resolution shared by every caller while it is in flight, so concurrent first calls never both bind. serve keeps
  // it for good, and so does whoever holds the bridge (hold()'s close drops it); a daemon route or a failure is resolved
  // again — that owner may have gone since. A one-shot asks again only when it has (steady).
  function find(): Promise<Found> {
    if (done) return Promise.reject(new Error(RELEASED));
    return (resolving ??= (lifetime === "serve" ? resolveServe() : resolveShared()).then(
      (f) => { if (!own) resolving = null; return f; },
      (e) => { if (lifetime !== "serve") resolving = null; throw e; },
    ));
  }

  // What was found, for as long as the caller uses it: every bridge's files, and the next bridge when this one ends.
  // `kind` stays what it was: the route decides once from it whose the connect wait is (route.ts).
  function steady(found: Found): Upstream {
    const all = (f: Found): Upstream => (sharing ? acrossBridges({ primary: f.up, port: f.port, around: () => around(f.port), memory }) : f.up);
    let at = all(found);
    async function run<T>(ask: (up: Upstream) => Promise<T>, readOnly: boolean, signal?: AbortSignal): Promise<T> {
      let by: number | null = null; // counted from the first loss: a read may have run for minutes before it
      for (let lost = 0; ;) {
        try { return await ask(at); } catch (e) {
          if (!(e instanceof daemon.BridgeGoneError) || done || signal?.aborted) throw e;
          if (e.when === "during" && (!readOnly || ++lost > MAX_LOST)) throw e;
          if (e.when === "during") by = null;
          by ??= performance.now() + GONE_WAIT_MS;
          if (performance.now() >= by) throw e;
        }
        await pause(SHARE_POLL_MS);
        at = all(await find());
      }
    }
    // A daemon that has gone answers a listing with nothing, which would read as "no file is open".
    const present = async (up: Upstream): Promise<void> => { if (!(await up.view())) throw new daemon.BridgeGoneError("before", "it no longer answers"); };
    return {
      kind: found.up.kind,
      get address() { return at.address; },
      request: (cmd, args, o) => run((up) => up.request(cmd, args, o), repeatable(cmd), o.signal),
      awaitClient: (target, waitMs) => (found.up.kind === "own" ? run((up) => up.awaitClient(target, waitMs), true) : Promise.resolve(null)),
      listClients: () => run(async (up) => { await present(up); return up.listClients(); }, true),
      listing: () => run(async (up) => { await present(up); return up.listing ? up.listing() : { clients: await up.listClients(), notes: [], sure: true }; }, true),
      connectionInfo: (connId) => run((up) => up.connectionInfo(connId), true),
      view: () => run(async (up) => { await present(up); return up.view(); }, true),
    };
  }
  // The same object for as long as this process holds the bridge.
  let steadyOwn: { found: Upstream; up: Upstream } | null = null;
  function steadyOf(found: Found): Upstream {
    if (found.up.kind !== "own") return steady(found);
    if (steadyOwn?.found !== found.up) steadyOwn = { found: found.up, up: steady(found) };
    return steadyOwn.up;
  }

  function release(why?: string): void {
    if (done) return;
    if (why) log(why);
    // finish() first: the shutdown below closes the bridge through hold()'s close, which must not log a second reason.
    finish(why ?? "released");
    const s = served;
    served = null;
    const o = own;
    // A command that is done, with a change somebody else sent through its bridge still running: that one lands first.
    if (s && lifetime === "one-shot") {
      if (s.retire()) down();
      else log("another session is changing a Figma file through this command's bridge — waiting for that to finish.");
      return;
    }
    if (s) s.shutdown(); // aborts its forwarded requests, unlinks the socket, closes the bridge (hold()'s close)
    if (o) o.close();
    down();
  }

  function clientLeft(how: string): void {
    if (lifetime !== "session" || gone || done) return;
    gone = true;
    const s = served;
    if (!own || !s) return release(`the MCP client went away (${how}) — exiting`);
    const a = s.activity();
    if (a.frames === 0) return release(`the MCP client went away (${how}) and no other dtwin command or session used the shared bridge — closing it and exiting`);
    const ms = settings.idleMs;
    // Already quiet for the whole window (and nothing in flight): idleOut's check-at-once would shut it down right
    // away, so say that instead of "still serving".
    if (ms && a.inFlight === 0 && a.idleForMs >= ms) {
      return release(`the MCP client went away (${how}); other dtwin commands/sessions used this shared bridge (${a.frames} request(s)), but none in the last ${humanMs(ms)} (FIGMA_DAEMON_IDLE_MIN) — closing it and exiting`);
    }
    const used = `other dtwin commands/sessions use this shared bridge (${a.frames} request(s) so far)`;
    log(ms
      ? `the MCP client went away (${how}); ${used} — still serving it, shutting down after ${humanMs(ms)} without one (FIGMA_DAEMON_IDLE_MIN)`
      : `the MCP client went away (${how}); ${used} — still serving it, and it never shuts down on its own (${idleOffWhy(settings.idleRaw)}) — stop it with dtwin stop`);
    about.clientGone = true;
    // Its shutdown closes the bridge through hold()'s close, which releases.
    s.idleOut(ms);
  }

  return {
    upstream() {
      if (lifetime === "session" && !done) dropIfRevoked();
      startLooks();
      return find().then(steadyOf);
    },
    clientLeft,
    release,
    released,
    letGo,
    held(): Held {
      if (own) return { kind: "own", port: own.bridge.port, sock: served?.sock ?? null };
      return viaDaemon ? { kind: "daemon", sock: viaDaemon } : { kind: "none" };
    },
  };
}

/** The bridges of this user's on the ports other than the settings' own, asked as a look, which counts as no use of any.
 *  `status` null: it is there and did not answer. `same`: it uses the token of these settings (null: it cannot show it). */
export interface Elsewhere { port: number; status: DaemonStatusView | null; same: boolean | null }
export async function bridgesElsewhere(settings: BridgeSettings): Promise<Elsewhere[]> {
  const found = await Promise.all((settings.peers ?? []).map(async (port): Promise<Elsewhere | null> => {
    const d = daemonSide({ ...settings, port }, true);
    const status = await d.status().catch(() => "silent" as const);
    if (status === null) return null;
    if (status === "silent") return { port, status: null, same: null };
    return { port, status, same: (status.run !== undefined || process.platform === "win32") && settings.token.ok ? await d.sameToken(settings.token.resolved.token) : null };
  }));
  return found.filter((s) => s !== null);
}
/** What there is to say of one whose files are not used, or null. */
export function elsewhereNote({ port, status, same }: Elsewhere): string | null {
  const other = !!status && same !== false && holderVersionProblem({ version: status.version, port }) !== null;
  if (other) return hiddenNote({ port, pid: status.pid ?? null, why: "version", rows: null, version: status.version ?? null }, false);
  if (same === true) return null;
  return hiddenNote({ port, pid: status?.pid ?? null, why: !status ? "silent" : same === false ? "token" : "older", rows: null }, false);
}

/** Where a bridge was found: its adapter, and the port it is on. */
interface Found { up: Upstream; port: number }
// How long the look in the background waits for an answer: nobody is held up by it.
const WATCH_ASK_MS = 10_000;
// The longest pause between two looks at a port that refuses connections though its process runs.
const WATCH_PAUSE_MS = 15_000;
const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
// How long a request looks for the next bridge after its own has ended: a command that is ending may first wait for a
// change to land (release), which takes a write's budget at most. And how many times a read is sent again after it may
// have run: a request that brings every bridge down must not go on for ever.
const GONE_WAIT_MS = TIMEOUTS.write + 10_000;
const MAX_LOST = 3;

/** The held-port error when the holder is known to be another program. */
function otherProgram(port: number, h: PortHolder): Error {
  const others = ALLOWED_PORTS.filter((p) => p !== port).join(" or ");
  return new Error(`port ${port} is already in use by another program (${h.detail ?? "an HTTP server"}), not by dtwin. ` +
    `Stop it${process.platform === "win32" ? "" : ` (\`lsof -i :${port}\` names it)`}, or set FIGMA_BRIDGE_PORT to ${others}: the plugin finds dtwin on any of the three.`);
}

// Why the idle window is 0: the variable says 0, or it is not a usable number of minutes (idleMsFromEnv turns an
// unparsable or negative value into 0 = off, as it always has) — name which, with the raw value.
function idleOffWhy(raw: string | undefined): string {
  const v = (raw ?? "").trim();
  return v !== "" && Number(v) === 0
    ? `FIGMA_DAEMON_IDLE_MIN=${v}`
    : `FIGMA_DAEMON_IDLE_MIN=${JSON.stringify(raw ?? "")} is not a number of minutes above 0, which turns the idle shutdown off`;
}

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
//             takes the bridge over when the owner goes. Holding it, it publishes it with no idle window; when the
//             client leaves (clientLeft) it releases at once unless OTHER processes have used the socket, and then
//             keeps serving them with the settings' idle window.
//
// For all three:
//   - a port held by a bridge that is not on the socket yet (another process starting at the same moment) is looked at
//     again for SHARE_WAIT_MS. Held by something else, a one-shot or a session uses a bridge of this user's on another
//     port when one is up; else the held port is the caller's error, never an exit.
//   - bridges on several ports are used as one (all-bridges.ts): each open file is reachable whichever it is on. A
//     one-shot or a session joins one on another port that lets the same token in and has files, rather than open a
//     second.
//   - a bridge that ends under a request (its command finished, it was stopped or killed) is replaced: what was not sent
//     yet, and any read, is sent again on the next one (steady, below). A change that may have been applied is not.
//
// The saved token can be rotated or forgotten while a holder lives. Every bind, and every daemon lookup of a session,
// reads it again (settings.ts refreshToken); deleted, the bind is refused — never the old token, never a new mint.
// And a session or a `serve` lets its bridge go, with every plugin on it, once the token it admits with is not the
// saved one any more: checked on each session call and every TOKEN_RECHECK_MS, so it does not depend on the
// rotating command having reached the daemon socket.
//
// What the front-ends keep: their own events (the CLI's command finishing, the MCP server's stdin / stdout errors
// / signals) turned into release() or clientLeft(), and what to do once `released` settles (exit).
import { daemonUpstream, ownUpstream, servedBridge } from "./route.ts";
import type { HeldBridge, Upstream } from "./route.ts";
import type { DaemonBridge, DaemonConnection, DaemonStatusView, ServeHandle } from "./daemon.ts";
import * as daemon from "./daemon.ts";
import { acrossBridges } from "./all-bridges.ts";
import { recordBridge, recordedAddress } from "./bridge-record.ts";
import { repeatable } from "./commands.ts";
import type { About } from "./served-session.ts";
import { fingerprint } from "./token-store.ts";
import { commitToken, daemonAddressOf, humanMs, refreshToken, SavedTokenError, tokenRevoked } from "./settings.ts";
import type { BridgeSettings } from "./settings.ts";
import type { Bridge, BridgeOptions } from "./server-core.ts";
import { errCode, errMsg } from "./errmsg.ts";
import { onceLog } from "./once-log.ts";
import { portHolder } from "./port-probe.ts";
import type { PortHolder } from "./port-probe.ts";
import { ALLOWED_PORTS } from "./ports.ts";
import { SHARE_POLL_MS, SHARE_WAIT_MS, TIMEOUTS, TOKEN_RECHECK_MS } from "./timeouts.ts";
import { refreshInstalledPlugin } from "./plugin-install.ts";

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
  /** `timeoutMs`: how long to wait for its answer (daemon.ts's own budget when absent) */
  status(timeoutMs?: number): Promise<DaemonStatusView | null>;
  /** does a process listen there: asked without counting as use (daemon.ts listening) */
  listening(): Promise<boolean>;
  /** throws when a live daemon (or a foreign holder) already has the socket */
  assertNoDaemon(): Promise<string>;
  serve(bridge: DaemonBridge, o: { idleMs: number; signals: boolean; log: (m: string) => void; about?: About }): Promise<ServeHandle>;
  /** stops the live daemon; false when none is running (daemon.ts stop) */
  stop(): Promise<boolean>;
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
  return {
    refused: () => daemon.sockProblem(at),
    connect: () => either((a) => daemon.connect(a, undefined, look)),
    status: (timeoutMs) => either((a) => daemon.status(a, timeoutMs, look)),
    listening: () => either((a) => daemon.listening(a)),
    async assertNoDaemon() {
      const sock = await daemon.assertNoDaemon(at);
      const other = elsewhere();
      if (other && await daemon.listening(other)) await daemon.assertNoDaemon(other);
      return sock;
    },
    async serve(bridge, o) {
      let forget = (): void => { /* nothing written yet */ };
      let closed = false;
      const h = await daemon.serve({ ...bridge, close() { closed = true; forget(); bridge.close(); } }, at, o);
      if (!closed) forget = recordBridge(settings, h.sock);
      return h;
    },
    stop: () => either((a) => daemon.stop(a)),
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
  /** how often a held bridge's token is checked against the saved one (TOKEN_RECHECK_MS); a suite shortens it */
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
        await minded(b);
        // Closed under it by somebody else (`dtwin stop`, a new token): this process goes on with the next bridge.
        try { return await plain.request(cmd, args, o); } catch (e) { throw closed && !done ? new daemon.BridgeGoneError("during", errMsg(e)) : e; }
      },
    };
    const close = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(watch);
      own = null;
      served = null;
      resolving = null;
      b.close();
      if (done) down();
      if (lifetime === "serve") finish("the daemon shut down");
      else if (gone) release("the shared bridge was stopped after the MCP client went away — exiting");
    };
    const mine = { bridge: b, up, close };
    own = mine;
    portIsOurs();
    const watch = setInterval(() => {
      if (own !== mine) return clearInterval(watch);
      dropIfRevoked();
      void lookForPeers(b);
    }, deps.tokenRecheckMs ?? TOKEN_RECHECK_MS);
    watch.unref();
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
    const about: About = { holder: lifetime, tokenFingerprint: settings.token.ok ? fingerprint(settings.token.resolved.token) : null };
    const shared = servedBridge(b, close);
    const request: DaemonBridge["request"] = async (cmd, args, o) => { await minded(b); return shared.request(cmd, args, o); };
    return side().serve({ ...shared, request }, { idleMs, signals, log: lifetime === "one-shot" ? () => { /* quiet */ } : log, about });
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

  const peerSide = (port: number, look = true): DaemonSide => deps.daemon({ ...settings, port }, look);
  // A process that holds a socket and never answers is asked again only after a while: each question waits for seconds.
  const mutedUntil = new Map<number, number>();
  const MUTE_AFTER_MS = 5000, MUTE_MS = 60_000;
  interface Peer { port: number; up: Upstream; status: DaemonStatusView }
  async function bridgeAt(port: number): Promise<Peer | null> {
    if ((mutedUntil.get(port) ?? 0) > performance.now()) return null;
    const d = peerSide(port);
    if (!(await d.listening())) return null;
    const t0 = performance.now();
    const via = await d.connect();
    const status = via ? await d.status().catch(() => null) : null;
    if (via && status) return { port, up: daemonUpstream(via, () => d.status()), status };
    if (performance.now() - t0 > MUTE_AFTER_MS) mutedUntil.set(port, performance.now() + MUTE_MS);
    return null;
  }
  /** The live bridges on every port but `port`, in the order of the ports. */
  async function bridgesBeside(port: number): Promise<Peer[]> {
    const ports = [settings.port, ...(settings.peers ?? [])].filter((p) => p !== port);
    return (await Promise.all(ports.map(bridgeAt))).filter((p) => p !== null);
  }

  // The other bridges seen while this one is held. When one ends, its files redial, and one of them may be on its way
  // here: until it can have landed, a request that names no file must not take the ones already here for all there are.
  let peersSeen: readonly number[] = [];
  async function lookForPeers(b: OwnBridge): Promise<void> {
    const now: number[] = [];
    for (const p of settings.peers ?? []) if (await peerSide(p).listening()) now.push(p);
    if (peersSeen.some((p) => !now.includes(p))) b.resettle?.();
    peersSeen = now;
  }
  const minded = (b: OwnBridge): Promise<void> => (peersSeen.length ? lookForPeers(b) : Promise.resolve());

  // ---- finding the bridge

  // A daemon found: its adapter (listings from its status, at the place it was found).
  async function viaDaemonOr(): Promise<Found | null> {
    const d = side();
    const via = await d.connect();
    if (done) throw new Error(RELEASED);
    if (!via) { viaDaemon = null; return null; }
    viaDaemon = via.sock;
    portIsOurs();
    return { up: daemonUpstream(via, () => d.status()), port: settings.port };
  }
  const viaPeer = (p: Peer): Found => { viaDaemon = p.up.address; return { up: p.up, port: p.port }; };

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
      const mine = settings.token.ok ? fingerprint(settings.token.resolved.token) : null;
      const joined = (await bridgesBeside(settings.port)).find((p) => (p.status.clients ?? []).length > 0 && mine !== null && p.status.tokenFingerprint === mine);
      if (done) throw new Error(RELEASED);
      if (joined) return viaPeer(joined);
      try {
        b = await bind();
      } catch (e) {
        const next = await again(e);
        if (next === true) continue;
        const [other] = errCode(e) === "EADDRINUSE" && !done ? await bridgesBeside(settings.port) : [];
        if (other) {
          said.say("elsewhere", `port ${settings.port} is held by something that does not share a bridge — using the bridge on port ${other.port}.`);
          return viaPeer(other);
        }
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
    const all = (f: Found): Upstream => (settings.peers?.length ? acrossBridges(f.up, async () => (await bridgesBeside(f.port)).map((p) => p.up)) : f.up);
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
    // Its shutdown closes the bridge through hold()'s close, which releases.
    s.idleOut(ms);
  }

  return {
    upstream() {
      if (lifetime === "session" && !done) dropIfRevoked();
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

/** The status of every bridge of this user's on a port other than the settings' own. Asked as a look, which counts as no
 *  use of any. One that does not answer is left out. */
export async function bridgesElsewhere(settings: BridgeSettings): Promise<DaemonStatusView[]> {
  const found = await Promise.all((settings.peers ?? []).map(async (port) => {
    const d = daemonSide({ ...settings, port }, true);
    return await d.listening() ? d.status().catch(() => null) : null;
  }));
  return found.filter((s) => s !== null);
}

/** Where a bridge was found: its adapter, and the port it is on. */
interface Found { up: Upstream; port: number }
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

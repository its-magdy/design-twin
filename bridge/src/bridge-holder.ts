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
//   one-shot  a CLI command: the running daemon when there is one, else a bridge of its own for this command only
//             (never shared — a process that finds the port held exits on it, as it always did). release() closes it.
//   serve     `dtwin serve`: must be the owner (a live daemon is refused, naming --stop), publishes its bridge on the
//             daemon socket with the settings' idle window, and owns the process's signals (daemon.ts serve).
//   session   the MCP server: lives as long as its MCP client. Re-resolves the owner whenever it does not hold the
//             bridge itself (a daemon it routed through may have gone — that session closed, `dtwin stop`), so it
//             takes the bridge over when the owner goes. A port held by a bridge that is not on the socket
//             yet (another session starting at the same moment) is looked at again for SHARE_WAIT_MS. Holding it, it publishes it with no idle window; when the
//             client leaves (clientLeft) it releases at once unless OTHER processes have used the socket, and then
//             keeps serving them with the settings' idle window. A held port is the caller's error, never an exit:
//             the process is the user's stdio session.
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
import { commitToken, daemonAddressOf, humanMs, refreshToken, SavedTokenError, tokenRevoked } from "./settings.ts";
import type { BridgeSettings } from "./settings.ts";
import type { Bridge, BridgeOptions } from "./server-core.ts";
import { errCode, errMsg } from "./errmsg.ts";
import { portHolder } from "./port-probe.ts";
import type { PortHolder } from "./port-probe.ts";
import { SHARE_POLL_MS, SHARE_WAIT_MS, TOKEN_RECHECK_MS } from "./timeouts.ts";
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
  /** throws when a live daemon (or a foreign holder) already has the socket */
  assertNoDaemon(): Promise<string>;
  serve(bridge: DaemonBridge, o: { idleMs: number; signals: boolean; log: (m: string) => void }): Promise<ServeHandle>;
}

/** The daemon module, bound to the address `settings` resolve to (settings.ts daemonAddressOf) — resolved here, once. */
export function daemonSide(settings: BridgeSettings): DaemonSide {
  const at = daemonAddressOf(settings);
  return {
    refused: () => daemon.sockProblem(at),
    connect: () => daemon.connect(at),
    status: (timeoutMs) => daemon.status(at, timeoutMs),
    assertNoDaemon: () => daemon.assertNoDaemon(at),
    serve: (bridge, o) => daemon.serve(bridge, at, o),
  };
}

export interface HolderDeps {
  settings: BridgeSettings;
  createBridge: BridgeFactory;
  /** the daemon side for the settings as they are NOW (daemonSide): a token this process mints and saves keys every
   *  later lookup, so a first-run session still finds the daemon a later `dtwin serve` names from that token */
  daemon: (settings: BridgeSettings) => DaemonSide;
  /** the front-end's log line (stderr) */
  log: (m: string) => void;
  /** how often a held bridge's token is checked against the saved one (TOKEN_RECHECK_MS); a suite shortens it */
  tokenRecheckMs?: number;
  /** what answers on a held port (port-probe.ts portHolder); a suite passes a fake */
  portHolder?: (port: number, timeoutMs: number) => Promise<PortHolder>;
  /** how long a session looks for the socket of a bridge that holds the port (SHARE_WAIT_MS); a suite shortens it */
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
  held(): Held;
}

const RELEASED = "the bridge has been released";

/** Open a bridge of this process's own on the settings' port, settled once it holds the port. The one bind there is:
 *  the holder's (bind, below — after committing the token and refreshing the plugin copy) and `dtwin doctor`'s probe
 *  (bridge-observer.ts probePlugin — with neither) both go through it, so the two cannot drift. `survive`: a held port
 *  (or any other bind failure) rejects with server-core's message, the bridge closed — the caller's error; without it
 *  server-core prints that message and exits 1, which is what a one-shot command and `dtwin serve` want. */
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
  let resolving: Promise<Upstream> | null = null;
  let viaDaemon: string | null = null;
  let gone = false; // session: the client has left
  let done = false;
  let settle: (why: string) => void = () => {};
  const released = new Promise<string>((r) => { settle = r; });
  const finish = (why: string): void => {
    if (done) return;
    done = true;
    settle(why);
  };

  // Open a bridge of our own (openBridge). `survive`: a held port is this call's error (session), not an exit
  // (one-shot, serve).
  async function bind(survive: boolean): Promise<OwnBridge> {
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
    const b = await openBridge(deps.createBridge, settings, survive);
    // Released while it was binding (the command finished, a signal, the client left): nobody is left to use it.
    if (done) { b.close(); throw new Error(RELEASED); }
    return b;
  }

  // Hold `b`: its adapter, and a close that forgets it — so a session re-resolves instead of talking to a closed
  // server. Closed from outside (`dtwin stop`, the idle shutdown) after the client has gone, nothing is left to do.
  function hold(b: OwnBridge): NonNullable<typeof own> {
    const up = ownUpstream(b);
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(watch);
      own = null;
      served = null;
      resolving = null;
      b.close();
      if (lifetime === "serve") finish("the daemon shut down");
      else if (gone) release("the shared bridge was stopped after the MCP client went away — exiting");
    };
    const mine = { bridge: b, up, close };
    own = mine;
    const watch = setInterval(() => {
      if (own === mine) dropIfRevoked();
      else clearInterval(watch);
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

  // Publish the held bridge on the daemon socket. `idleMs` 0 for a session while its client is here.
  function publish(b: OwnBridge, close: () => void, idleMs: number, signals: boolean): Promise<ServeHandle> {
    return side().serve(servedBridge(b, close), { idleMs, signals, log });
  }

  // A daemon found: its adapter (listings from its status, at the place it was found).
  async function viaDaemonOr(): Promise<Upstream | null> {
    const d = side();
    const via = await d.connect();
    if (done) throw new Error(RELEASED);
    if (!via) { viaDaemon = null; return null; }
    viaDaemon = via.sock;
    return daemonUpstream(via, () => d.status());
  }

  async function resolveSession(): Promise<Upstream> {
    if (own) return own.up;
    let b: OwnBridge;
    const shareBy = performance.now() + (deps.shareWaitMs ?? SHARE_WAIT_MS);
    let waiting = false;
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
      try {
        b = await bind(true);
      } catch (e) {
        // Held by a session that started with this one and has not published its bridge yet? Then around again: route
        // through it, or bind if it has gone. A plain HTTP server is somebody else's and fails now; whatever else holds
        // the port fails when the time is up.
        if (errCode(e) === "EADDRINUSE" && !done) {
          const left = shareBy - performance.now();
          if (left > 0 && (await (deps.portHolder ?? portHolder)(settings.port, left)).holder !== "http") {
            if (!waiting) log(`port ${settings.port} is held and no shared bridge is up yet — looking again, in case another session is just starting.`);
            waiting = true;
            await new Promise<void>((r) => { setTimeout(r, SHARE_POLL_MS); });
            continue;
          }
        }
        throw gone && errMsg(e) === RELEASED ? new Error("the MCP client went away before the bridge was up") : e;
      }
      if (!tokenRevoked(settings)) break;
      b.close();
    }
    const mine = hold(b);
    publish(b, mine.close, 0, false).then(
      (h) => {
        // Gone (or this bridge stopped) while the socket was binding: take it down again at once.
        if (own !== mine || done) { h.shutdown(); return; }
        served = h;
        // A rotation while it was binding found no socket to stop this bridge through.
        dropIfRevoked();
      },
      (e) => log("not sharing the bridge with other sessions: " + errMsg(e)),
    );
    return mine.up;
  }

  async function resolveOneShot(): Promise<Upstream> {
    return (await viaDaemonOr()) ?? hold(await bind(false)).up;
  }

  async function resolveServe(): Promise<Upstream> {
    // The already-running probe FIRST: binding with a daemon already up is an EADDRINUSE exit naming "another dtwin
    // bridge" — the right answer is the daemon's own refusal, which names --stop. serve() probes again right before
    // listening (the race is handled there). No saved token yet (Windows, first run): nothing can be serving a pipe
    // named from a token nobody saved, and bind() commits the one it mints — the socket is then named from it.
    try { await side().assertNoDaemon(); } catch (e) { if (errMsg(e) !== daemon.NO_DAEMON_TOKEN) throw e; }
    if (done) throw new Error(RELEASED);
    const b = await bind(false);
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
    return mine.up;
  }

  const resolveFor = { "one-shot": resolveOneShot, serve: resolveServe, session: resolveSession }[lifetime];

  function release(why?: string): void {
    if (done) return;
    if (why) log(why);
    // finish() first: the shutdown below closes the bridge through hold()'s close, which must not log a second reason.
    finish(why ?? "released");
    const s = served;
    served = null;
    const o = own;
    if (s) s.shutdown(); // aborts its forwarded requests, unlinks the socket, closes the bridge (hold()'s close)
    if (o) o.close();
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
      if (done) return Promise.reject(new Error(RELEASED));
      // One resolution shared by every caller while it is in flight, so concurrent first calls never both bind.
      // one-shot and serve keep it for good. A session keeps it only while it holds the bridge (hold()'s close drops
      // it): a daemon route or a failure is re-resolved on the next call — that owner may have gone since.
      if (lifetime !== "session") return (resolving ??= resolveFor());
      dropIfRevoked();
      if (own) return Promise.resolve(own.up);
      return (resolving ??= resolveFor().finally(() => { if (!own) resolving = null; }));
    },
    clientLeft,
    release,
    released,
    held(): Held {
      if (own) return { kind: "own", port: own.bridge.port, sock: served?.sock ?? null };
      return viaDaemon ? { kind: "daemon", sock: viaDaemon } : { kind: "none" };
    },
  };
}

// Why the idle window is 0: the variable says 0, or it is not a usable number of minutes (idleMsFromEnv turns an
// unparsable or negative value into 0 = off, as it always has) — name which, with the raw value.
function idleOffWhy(raw: string | undefined): string {
  const v = (raw ?? "").trim();
  return v !== "" && Number(v) === 0
    ? `FIGMA_DAEMON_IDLE_MIN=${v}`
    : `FIGMA_DAEMON_IDLE_MIN=${JSON.stringify(raw ?? "")} is not a number of minutes above 0, which turns the idle shutdown off`;
}

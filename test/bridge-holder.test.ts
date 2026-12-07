// The bridge holder (bridge/src/bridge-holder.ts) through its interface, in-process: a fake bridge factory and a fake
// daemon side stand in for server-core and the daemon socket, so the sharing rules — who binds, when it is published,
// whether a session that lost its client may exit, and that everything is let go exactly once — are checked without
// a port, a socket or a subprocess. Which stdio event or signal means the client has gone is test/client-presence.test.ts's;
// test/mcp-lifecycle.test.ts and test/mcp-share.test.ts still boot the real MCP server for what only a process shows.
//   bun test/bridge-holder.test.ts
import { check, report } from "./assert.ts";
import { bridgeHolder, openBridge } from "../bridge/src/bridge-holder.ts";
import type { BridgeFactory, DaemonSide, Lifetime, OwnBridge } from "../bridge/src/bridge-holder.ts";
import type { BridgeSettings } from "../bridge/src/settings.ts";
import type { DaemonActivity, DaemonBridge, DaemonConnection, ServeHandle } from "../bridge/src/daemon.ts";
import type { BridgeOptions, ConnectionInfo } from "../bridge/src/server-core.ts";
import { NO_DAEMON_TOKEN } from "../bridge/src/daemon.ts";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The holder commits a minted token before its first bind (settings.ts commitToken): into an empty config dir, never
// the real user's.
const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-holder-"));
process.env.DESIGNTWIN_CONFIG_DIR = configDir;

const SETTINGS: BridgeSettings = {
  port: 8787,
  token: { ok: true, resolved: { token: "t", source: "env", path: null, created: false } },
  maxPayload: { mb: 128, bytes: 128 * 1024 * 1024 },
  idleMs: 60000,
  idleRaw: undefined,
  ephemeralPort: false,
};

const CONNECTION: ConnectionInfo = {
  connId: null, connected: false, connectedAt: null, connectionUptimeMs: 0, connectionsThisRun: 0, clientsConnected: 0,
  clients: [], takeovers: 0, lastTakeoverAt: null,
};

interface FakeBridge extends OwnBridge { closes: number; listenError: boolean }

/** A bridge factory whose bridges bind at once — or, with `held`, report a held port (through onListenError when given
 *  one, as server-core does; without one, the real thing would exit the process, which no case here asks for). */
function bridges({ held: heldAt = false, bindMs = 0 }: { held?: boolean | "once"; bindMs?: number } = {}) {
  let held = heldAt;
  const made: FakeBridge[] = [];
  const given: BridgeSettings[] = [];
  const factory: BridgeFactory = (_settings, opts) => {
    given.push(_settings);
    let ready: () => void = () => {};
    const listening = new Promise<void>((r) => { ready = r; });
    const b: FakeBridge = {
      port: _settings.port,
      closes: 0,
      listenError: false,
      isConnected: () => false,
      request: () => Promise.reject(new Error("no plugin in this suite")),
      awaitClient: () => Promise.resolve(),
      connectionInfo: () => CONNECTION,
      listClients: () => [],
      close() { b.closes++; },
      listening,
    };
    made.push(b);
    setTimeout(() => {
      if (!held) { ready(); return; }
      if (held === "once") held = false;
      b.listenError = true;
      opts.onListenError?.(new Error(`[bridge] port ${_settings.port} is already in use`));
    }, bindMs);
    return b;
  };
  return { factory, made, given };
}

interface Served { bridge: DaemonBridge; idleMs: number; shutdowns: number; idleOuts: number[]; activity: DaemonActivity; handle: ServeHandle }

/** The daemon side: `live` makes connect() find a daemon; serve() records what it was given, and its shutdown closes
 *  the served bridge, as daemon.ts does. */
function daemonSide({ live = false, assert = null, serveMs = 0, serveFails = null, assertMs = 0 }: { live?: boolean; assert?: string | null; serveMs?: number; serveFails?: string | null; assertMs?: number } = {}) {
  const served: Served[] = [];
  const keyedOn: BridgeSettings[] = [];
  let connects = 0;
  const conn: DaemonConnection = {
    sock: "/tmp/fake-daemon.sock",
    request: () => Promise.reject(new Error("unused")),
  };
  const side: DaemonSide = {
    refused: () => null,
    async connect() { connects++; return live ? conn : null; },
    status: async () => null,
    async assertNoDaemon() { await sleep(assertMs); if (assert) throw new Error(assert); return "/tmp/fake-daemon.sock"; },
    async serve(bridge, o) {
      await sleep(serveMs);
      if (serveFails) throw new Error(serveFails);
      const s: Served = {
        bridge, idleMs: o.idleMs, shutdowns: 0, idleOuts: [],
        activity: { frames: 0, inFlight: 0, idleForMs: 0 },
        handle: {
          sock: "/tmp/fake-daemon.sock",
          shutdown() { s.shutdowns++; bridge.close(); },
          activity: () => s.activity,
          idleOut(ms) { s.idleOuts.push(ms); },
        },
      };
      served.push(s);
      return s.handle;
    },
  };
  return { side, served, keyedOn, connects: () => connects, setLive(v: boolean) { live = v; } };
}

function holder(lifetime: Lifetime, b: ReturnType<typeof bridges>, d: ReturnType<typeof daemonSide>, settings: BridgeSettings = SETTINGS) {
  const logs: string[] = [];
  const h = bridgeHolder(lifetime, { settings, createBridge: b.factory, daemon: (s) => { d.keyedOn.push(s); return d.side; }, log: (m) => logs.push(m) });
  let why: string | null = null;
  void h.released.then((w) => { why = w; });
  return { h, logs, released: () => why };
}
const settled = () => sleep(5);
const errOf = async (p: Promise<unknown>): Promise<string | null> => { try { await p; return null; } catch (e) { return e instanceof Error ? e.message : String(e); } };

// ---------------------------------------------------------------- session (the MCP server)
console.log("\nsession:");
{
  const b = bridges({ bindMs: 20 });
  const d = daemonSide({ serveMs: 10 });
  const { h } = holder("session", b, d);
  const [u1, u2, u3] = await Promise.all([h.upstream(), h.upstream(), h.upstream()]);
  check("concurrent first calls bind ONE bridge and share it", b.made.length === 1 && u1 === u2 && u2 === u3 && u1.kind === "own");
  await settled();
  await sleep(15);
  check("the held bridge is published on the daemon socket with no idle window (the session has its own lifetime)",
    d.served.length === 1 && d.served[0]?.idleMs === 0);
  const h2 = h.held();
  check("held() names the port and the socket", h2.kind === "own" && h2.port === 8787 && h2.sock === "/tmp/fake-daemon.sock");
  check("a later call reuses it without asking the daemon again", (await h.upstream()) === u1 && d.connects() === 1);
}
{
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h } = holder("session", b, d);
  const up = await h.upstream();
  check("a running daemon is preferred: requests go to its socket, no bridge is opened", up.kind === "daemon" && b.made.length === 0);
  check("held() says it routes through the daemon", h.held().kind === "daemon");
  d.setLive(false);
  const again = await h.upstream();
  check("routing through a daemon, every call re-resolves: once it has gone, the session takes the bridge over",
    again.kind === "own" && b.made.length === 1 && d.connects() === 2);
  check("…on ONE daemon address: resolved once for the settings, again only after the token commit before the bind",
    d.keyedOn.length === 2);
  h.release();
}
{
  const b = bridges({ held: true });
  const d = daemonSide();
  const { h, released } = holder("session", b, d);
  const err = await errOf(h.upstream());
  check("a held port is the call's error, not an exit (the session's process is the user's stdio session)",
    err !== null && err.includes("already in use") && b.made[0]?.closes === 1);
  check("…and it releases nothing: the session lives on", released() === null);
  const err2 = await errOf(h.upstream());
  check("…and the next call tries again (a failure is not remembered)", err2 !== null && b.made.length === 2);
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, logs, released } = holder("session", b, d);
  await h.upstream();
  await settled();
  h.clientLeft("stdin closed");
  await settled();
  check("client left, nobody else used the shared socket → released at once, socket shut, bridge closed",
    released() !== null && d.served[0]?.shutdowns === 1 && b.made[0]?.closes === 1 &&
    logs.some((l) => l.includes("the MCP client went away (stdin closed) and no other dtwin command or session used the shared bridge")));
  check("upstream() after release is refused", (await errOf(h.upstream())) === "the bridge has been released");
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, logs, released } = holder("session", b, d);
  await h.upstream();
  await settled();
  const s = d.served[0];
  if (s) s.activity = { frames: 3, inFlight: 1, idleForMs: 0 };
  h.clientLeft("stdin closed");
  await settled();
  check("client left, others used the socket → still serving, idle window switched to the settings' one",
    released() === null && s?.idleOuts.length === 1 && s.idleOuts[0] === SETTINGS.idleMs && s.shutdowns === 0 &&
    logs.some((l) => l.includes("still serving it, shutting down after 1 min without one")));
  h.clientLeft("stdin closed again");
  check("clientLeft counts once", s?.idleOuts.length === 1);
  // The idle shutdown (or `dtwin stop`) closes the served bridge from outside: nothing is left to do but go.
  s?.handle.shutdown();
  await settled();
  check("the shared bridge stopped from outside after the client left → released with that reason",
    released() === "the shared bridge was stopped after the MCP client went away — exiting" && b.made[0]?.closes === 1);
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, released } = holder("session", b, d);
  await h.upstream();
  await settled();
  const s = d.served[0];
  if (s) s.activity = { frames: 2, inFlight: 0, idleForMs: 2 * SETTINGS.idleMs };
  h.clientLeft("stdout closed");
  await settled();
  check("client left, others used it but the window has already passed → released at once",
    released()?.includes("but none in the last 1 min") === true && s?.idleOuts.length === 0 && s.shutdowns === 1);
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, logs } = holder("session", b, d, { ...SETTINGS, idleMs: 0, idleRaw: "0" });
  await h.upstream();
  await settled();
  const s = d.served[0];
  if (s) s.activity = { frames: 1, inFlight: 0, idleForMs: 0 };
  h.clientLeft("stdin closed");
  check("idle window off → still serving, and the log says it never stops on its own and why",
    s?.idleOuts[0] === 0 && logs.some((l) => l.includes("never shuts down on its own (FIGMA_DAEMON_IDLE_MIN=0)")));
  h.release();
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, logs } = holder("session", b, d, { ...SETTINGS, idleMs: 0, idleRaw: "soon" });
  await h.upstream();
  await settled();
  const s = d.served[0];
  if (s) s.activity = { frames: 1, inFlight: 0, idleForMs: 0 };
  h.clientLeft("stdin closed");
  check("an unparsable idle value → the raw value is quoted as not a number of minutes, never reported as \"=0\"",
    s?.idleOuts[0] === 0 && logs.some((l) => l.includes('FIGMA_DAEMON_IDLE_MIN="soon" is not a number of minutes above 0')) &&
    !logs.some((l) => l.includes("(FIGMA_DAEMON_IDLE_MIN=0)")));
  h.release();
}
{
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h, released } = holder("session", b, d);
  const up = await h.upstream();
  h.clientLeft("stdin closed");
  await settled();
  check("routed through a daemon, the client leaves → released at once; the daemon is never touched (no bridge, nothing served)",
    up.kind === "daemon" && released() === "the MCP client went away (stdin closed) — exiting" && b.made.length === 0 && d.served.length === 0);
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, released } = holder("session", b, d);
  await h.upstream();
  await settled();
  // `dtwin stop` while the client is still here: the session forgets the bridge and binds again on the next call.
  d.served[0]?.handle.shutdown();
  await settled();
  check("the shared bridge stopped from outside while the client is here → not released", released() === null && h.held().kind === "none");
  const up = await h.upstream();
  check("…the next call takes the bridge again", up.kind === "own" && b.made.length === 2);
  h.release();
}
{
  const b = bridges({ bindMs: 30 });
  const d = daemonSide();
  const { h, released } = holder("session", b, d);
  const p = h.upstream();
  await sleep(5);
  h.clientLeft("stdin closed");
  const err = await errOf(p);
  check("the client left while the bridge was binding → the call fails, the new bridge is closed, nothing is published",
    err === "the MCP client went away before the bridge was up" && b.made[0]?.closes === 1 && d.served.length === 0 && released() !== null);
}
{
  const b = bridges();
  const d = daemonSide({ serveMs: 30 });
  const { h } = holder("session", b, d);
  await h.upstream();
  h.clientLeft("stdin closed"); // before the socket is up: nothing to share yet
  await sleep(50);
  check("the client left while the socket was binding → released at once, and the late socket is taken down again",
    b.made[0]?.closes === 1 && d.served.length === 1 && d.served[0]?.shutdowns === 1);
}
{
  const b = bridges();
  const d = daemonSide({ serveFails: "the socket is held" });
  const { h, logs, released } = holder("session", b, d);
  const up = await h.upstream();
  await settled();
  check("a socket that cannot be published is logged; the session keeps its own bridge",
    up.kind === "own" && logs.some((l) => l.startsWith("not sharing the bridge with other sessions")) && released() === null);
  h.release();
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, logs, released } = holder("session", b, d);
  await h.upstream();
  await settled();
  h.release("first");
  h.release("second");
  h.clientLeft("late");
  await settled();
  check("release happens exactly once: one reason logged, one shutdown, one close",
    released() === "first" && logs.filter((l) => l === "first" || l === "second").length === 1 &&
    d.served[0]?.shutdowns === 1 && b.made[0]?.closes === 1);
}

{
  // First run: nothing saved, so the settings carry a token that would be minted. The holder commits it before binding.
  const FIRST: BridgeSettings = { ...SETTINGS, token: { ok: true, resolved: { token: "minted", source: "ephemeral", path: null, created: false } } };
  const b = bridges();
  const d = daemonSide();
  const { h, logs } = holder("session", b, d, FIRST);
  await h.upstream();
  await settled();
  const first = b.given[0];
  check("the first bridge is given the token already saved (the commit runs before the bind, not inside it)",
    first?.token.ok === true && first.token.resolved.source === "file" && fs.readFileSync(path.join(configDir, "bridge-token"), "utf8").trim() === "minted");
  const afterBind = d.keyedOn[d.keyedOn.length - 1];
  check("a token minted and saved by this process keys every later daemon lookup (first run, then `dtwin serve` elsewhere)",
    afterBind?.token.ok === true && afterBind.token.resolved.source === "file" && afterBind.token.resolved.token === "minted");
  fs.writeFileSync(path.join(configDir, "bridge-token"), "rotated\n"); // `dtwin --rotate-token` elsewhere
  d.served[0]?.handle.shutdown(); // `dtwin stop` (or a rotation stopping it)
  await settled();
  await h.upstream();
  const rebind = b.given[1];
  check("…and a rebind is given it as saved: never minted again or written over the rotated file",
    b.given.length === 2 && rebind?.token.ok === true && rebind.token.resolved.token === "minted" &&
    fs.readFileSync(path.join(configDir, "bridge-token"), "utf8").trim() === "rotated");
  check("…and the token is printed once, on the commit that minted it — not again on the rebind",
    logs.filter((l) => l.includes("minted")).length === 1 && logs.some((l) => /saved to .*won't be asked to paste it again/.test(l)));
  h.release();
  fs.rmSync(path.join(configDir, "bridge-token"), { force: true });
}

{
  // First run with the port held: the commit ran before the bind that then failed.
  const FIRST: BridgeSettings = { ...SETTINGS, token: { ok: true, resolved: { token: "minted", source: "ephemeral", path: null, created: false } } };
  const b = bridges({ held: "once" });
  const d = daemonSide();
  const { h, logs } = holder("session", b, d, FIRST);
  const err = await errOf(h.upstream());
  await h.upstream();
  const retry = b.given[1];
  check("a token committed before a bind that then failed stays committed: the retry is given it as saved, unprinted",
    err !== null && b.given.length === 2 && retry?.token.ok === true && retry.token.resolved.source === "file" &&
    retry.token.resolved.token === "minted" && logs.filter((l) => l.includes("minted")).length === 1);
  h.release();
  fs.rmSync(path.join(configDir, "bridge-token"), { force: true });
}

{
  // Through a daemon, nothing is bound — and nothing committed: no token minted into the config dir, nothing printed.
  const FIRST: BridgeSettings = { ...SETTINGS, token: { ok: true, resolved: { token: "minted", source: "ephemeral", path: null, created: false } } };
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h, logs } = holder("one-shot", b, d, FIRST);
  await h.upstream();
  check("a command routed through a daemon commits no token (it never binds)",
    !fs.existsSync(path.join(configDir, "bridge-token")) && !logs.some((l) => l.includes("auth")));
  h.release();
}

// ---------------------------------------------------------------- one-shot (a CLI command)
console.log("\none-shot:");
{
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h } = holder("one-shot", b, d);
  const up = await h.upstream();
  check("a running daemon is used; no bridge is opened", up.kind === "daemon" && b.made.length === 0);
  h.release();
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, released } = holder("one-shot", b, d);
  const [u1, u2] = await Promise.all([h.upstream(), h.upstream()]);
  check("no daemon → one bridge of its own, never published", u1 === u2 && u1.kind === "own" && b.made.length === 1 && d.served.length === 0);
  h.release();
  await settled();
  check("release closes it", b.made[0]?.closes === 1 && released() === "released");
}

{
  const b = bridges({ bindMs: 30 });
  const d = daemonSide();
  const { h } = holder("one-shot", b, d);
  const p = h.upstream();
  await sleep(5);
  h.release();
  const err = await errOf(p);
  check("released while its bridge was binding → the call fails and the late bridge is closed, not held",
    err === "the bridge has been released" && b.made[0]?.closes === 1 && h.held().kind === "none");
}

// ---------------------------------------------------------------- serve (`dtwin serve`)
console.log("\nserve:");
{
  const b = bridges();
  const d = daemonSide({ assert: "a daemon is already running — dtwin stop" });
  const { h } = holder("serve", b, d);
  const err = await errOf(h.upstream());
  check("a live daemon is refused with its own message, before any bridge is opened", err === "a daemon is already running — dtwin stop" && b.made.length === 0);
}
{
  const b = bridges();
  const d = daemonSide({ assert: NO_DAEMON_TOKEN });
  const { h, released } = holder("serve", b, d);
  const up = await h.upstream();
  check("no saved token yet (nothing can be serving) → it serves, keyed on the bridge's token",
    up.kind === "own" && d.served.length === 1 && d.served[0]?.idleMs === SETTINGS.idleMs);
  d.served[0]?.handle.shutdown();
  await settled();
  check("the daemon shutting down (stop, idle, a signal) releases the holder", released() === "the daemon shut down" && b.made[0]?.closes === 1);
}
{
  const b = bridges();
  const d = daemonSide({ serveFails: "another daemon won the socket" });
  const { h, released } = holder("serve", b, d);
  const err = await errOf(h.upstream());
  await settled();
  check("a socket another daemon won → the call fails and the bridge is closed, without claiming a shutdown",
    err === "another daemon won the socket" && b.made[0]?.closes === 1 && released() === null);
}

{
  const b = bridges();
  const d = daemonSide({ assertMs: 20 });
  const { h } = holder("serve", b, d);
  const p = h.upstream();
  await sleep(5);
  h.release();
  check("released during the already-running probe → no bridge is opened at all",
    (await errOf(p)) === "the bridge has been released" && b.made.length === 0);
}
{
  const b = bridges();
  const d = daemonSide({ serveMs: 30 });
  const { h } = holder("serve", b, d);
  const p = h.upstream();
  await sleep(10);
  h.release();
  const err = await errOf(p);
  check("released while the socket was binding → the call fails, the bridge is closed and the late socket shut",
    err === "the bridge has been released" && b.made[0]?.closes === 1 && d.served[0]?.shutdowns === 1 && h.held().kind === "none");
}

// openBridge, the one bind the holder and doctor's probe (bridge-observer.ts) share (#249): surviving, a held port is the
// caller's error with the bridge closed; a free one settles with the bridge, open; not surviving, no onListenError is
// passed (server-core's own exit stands).
{
  const held = bridges({ held: true });
  const err = await errOf(openBridge(held.factory, SETTINGS, true));
  check("openBridge, surviving, on a held port → rejects with the bind error and closes the bridge",
    err === "[bridge] port 8787 is already in use" && held.made.length === 1 && held.made[0]?.closes === 1);
  const free = bridges();
  const b = await openBridge(free.factory, SETTINGS, true);
  check("openBridge on a free port → the bridge, bound and open", b === free.made[0] && free.made[0]?.closes === 0);
  let given: BridgeOptions | null = null;
  const plain: BridgeFactory = (s, o) => { given = o; return bridges().factory(s, o); };
  await openBridge(plain, SETTINGS, false);
  check("openBridge not surviving passes no onListenError (server-core prints the fix and exits, as a one-shot wants)",
    given !== null && (given as BridgeOptions).onListenError === undefined);
}

fs.rmSync(configDir, { recursive: true, force: true });
report();

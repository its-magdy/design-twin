// The bridge holder (bridge/src/bridge-holder.ts) through its interface, in-process: a fake bridge factory and a fake
// daemon side stand in for server-core and the daemon socket, so the sharing rules — who binds, when it is published,
// whether a session that lost its client may exit, and that everything is let go exactly once — are checked without
// a port, a socket or a subprocess. Which stdio event or signal means the client has gone is test/client-presence.test.ts's;
// test/mcp-lifecycle.test.ts and test/mcp-share.test.ts still boot the real MCP server for what only a process shows.
//   bun test/bridge-holder.test.ts
import { check, report } from "./assert.ts";
import { bridgeHolder, openBridge, OtherVersionError } from "../bridge/src/bridge-holder.ts";
import { BRIDGE_VERSION, holderVersion } from "../bridge/src/staleness.ts";
import type { BridgeFactory, DaemonSide, Lifetime, OwnBridge } from "../bridge/src/bridge-holder.ts";
import type { BridgeSettings } from "../bridge/src/settings.ts";
import type { DaemonActivity, DaemonBridge, DaemonConnection, ServeHandle } from "../bridge/src/daemon.ts";
import type { BridgeOptions, ConnectionInfo } from "../bridge/src/server-core.ts";
import { portHolder } from "../bridge/src/port-probe.ts";
import type { PortHolder } from "../bridge/src/port-probe.ts";
import net from "node:net";
import type { AddressInfo } from "node:net";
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
function daemonSide({ live = false, assert = null, serveMs = 0, serveFails = null, assertMs = 0, version = BRIDGE_VERSION }: { live?: boolean; assert?: string | null; serveMs?: number; serveFails?: string | null; assertMs?: number; version?: string | null } = {}) {
  const served: Served[] = [];
  const keyedOn: BridgeSettings[] = [];
  let connects = 0;
  const conn: DaemonConnection = {
    sock: "/tmp/fake-daemon.sock",
    version, pid: 4242,
    request: () => Promise.reject(new Error("unused")),
  };
  const side: DaemonSide = {
    refused: () => null,
    async connect() { connects++; return live ? conn : null; },
    status: async () => null,
    listening: async () => (live ? "yes" : "no"),
    knock: async () => (live ? "yes" : "no"),
    sameToken: async () => null,
    stop: async () => false,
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
          retire() { s.shutdowns++; bridge.close(); return true; },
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

/** A session that finds the port held (EADDRINUSE, as server-core reports it) by something answering as `by`: `act`
 *  runs on the first look at the port and may bring a daemon up or free the port. */
function collided(by: PortHolder["holder"], act: (d: ReturnType<typeof daemonSide>, b: { held: boolean }) => void = () => {}, shareWaitMs = 400) {
  const d = daemonSide();
  const port = { held: true };
  const all: FakeBridge[] = [];
  const logs: string[] = [];
  let looks = 0;
  const factory: BridgeFactory = (s, opts) => {
    const one = bridges({ held: port.held });
    const b = one.factory(s, { ...opts, onListenError: (e) => opts.onListenError?.(Object.assign(e, { code: "EADDRINUSE" })) });
    all.push(...one.made);
    return b;
  };
  const h = bridgeHolder("session", {
    settings: SETTINGS, createBridge: factory, daemon: () => d.side, log: (m) => logs.push(m), shareWaitMs,
    portHolder: async () => { if (looks++ === 0) act(d, port); return { holder: by }; },
  });
  return { h, d, all, logs, looks: () => looks };
}

function holder(lifetime: Lifetime, b: ReturnType<typeof bridges>, d: ReturnType<typeof daemonSide>, settings: BridgeSettings = SETTINGS, tokenRecheckMs = 60000) {
  const logs: string[] = [];
  const h = bridgeHolder(lifetime, { settings, createBridge: b.factory, daemon: (s) => { d.keyedOn.push(s); return d.side; }, log: (m) => logs.push(m), tokenRecheckMs });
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
// A session that holds no bridge looks at all of them, one look at a time for each port.
{
  const asked = new Map<number, number>();
  const d = daemonSide({ live: true });
  const h = bridgeHolder("session", {
    settings: { ...SETTINGS, peers: [8788] }, createBridge: bridges().factory, log: () => {}, tokenRecheckMs: 10,
    daemon: (s) => ({ ...d.side, status: () => { asked.set(s.port, (asked.get(s.port) ?? 0) + 1); return s.port === 8788 ? new Promise(() => { /* never answers */ }) : Promise.resolve(null); } }),
  });
  await sleep(50);
  check("a session looks at no bridge before its first call", asked.size === 0);
  await h.upstream();
  await sleep(200);
  const n = asked.get(8787) ?? 0;
  check(`…then at each, again and again; a bridge that does not answer gets one look at a time and holds up no other (${n}, ${asked.get(8788)})`, n > 3 && asked.get(8788) === 1);
  h.release();
  const at = asked.get(8787);
  await sleep(100);
  check("…and at none once it is released", asked.get(8787) === at);
}
// Two sessions starting together (#290): the other one has the port, its socket comes up a moment later.
{
  const c = collided("websocket", (d) => { d.setLive(true); });
  const up = await c.h.upstream();
  check("the port held by a session that publishes a moment later: this one shares it instead of failing",
    up.kind === "daemon" && c.all.length === 1 && c.all[0]?.closes === 1);
  check("…and says once that it is looking again", c.logs.filter((l) => l.includes("looking again")).length === 1);
  c.h.release();
}
{
  const c = collided("unknown", (_d, port) => { port.held = false; });
  const up = await c.h.upstream();
  check("the port held by a process that lets go meanwhile: this session binds", up.kind === "own" && c.all.length === 2);
  c.h.release();
}
{
  const c = collided("websocket");
  const t0 = performance.now();
  const err = await errOf(c.h.upstream());
  const took = performance.now() - t0;
  check("a bridge that never shares: the call fails with the held port once the wait is over",
    err !== null && err.includes("already in use") && took >= 400 && took < 5000);
  check("…every bridge it tried is closed, and it asked no more after that", c.all.every((b) => b.closes === 1) && c.looks() <= 5);
  await errOf(c.h.upstream());
  await errOf(c.h.upstream());
  check("…and the calls after it fail the same way without the same line in the log again (#487)", c.logs.filter((l) => l.includes("looking again")).length === 1);
}
{
  // Never silent and never done: every byte starts a socket's own timeout over.
  const drip = net.createServer((c) => {
    c.on("error", () => { /* the probe hung up */ });
    c.write("HTTP/1.1 200 OK\r\nX: ");
    const t = setInterval(() => c.write("a"), 50);
    c.on("close", () => clearInterval(t));
  });
  await new Promise<void>((r) => drip.listen(0, "127.0.0.1", () => r()));
  const got = await Promise.race([portHolder((drip.address() as AddressInfo).port, 300), sleep(5000).then(() => null)]);
  check("a program that keeps sending and never finishes an answer: the look at the port still ends in time", got?.holder === "unknown");
  drip.close();
}
{
  const c = collided("http", undefined, 60_000);
  const err = await errOf(c.h.upstream());
  check("a plain HTTP server on the port: the call fails at once, with no second try", err !== null && err.includes("already in use") && c.all.length === 1);
}
{
  const c = collided("websocket", undefined, 60_000);
  const call = errOf(c.h.upstream());
  await sleep(50);
  c.h.clientLeft("stdin closed");
  const tried = c.all.length;
  check("the client leaves during the wait: the call ends and nothing more is tried", (await call) !== null && c.all.length === tried);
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
  check("…and a rebind is given the ROTATED token, never the one this process started with, and leaves the file alone",
    b.given.length === 2 && rebind?.token.ok === true && rebind.token.resolved.token === "rotated" &&
    fs.readFileSync(path.join(configDir, "bridge-token"), "utf8").trim() === "rotated");
  check("…and the token is printed once, on the commit that minted it — not again on the rebind",
    logs.filter((l) => l.includes("minted")).length === 1 && logs.some((l) => /saved to .*won't be asked to paste it again/.test(l)));
  h.release();
  fs.rmSync(path.join(configDir, "bridge-token"), { force: true });
}

// ---- the saved token rotated or forgotten while the session runs. `saved` is the file `dtwin token rotate` replaces
// and `dtwin token forget` deletes; fromFile() is what a process that started with a saved token has.
const saved = path.join(configDir, "bridge-token");
const save = (t: string): void => fs.writeFileSync(saved, t + "\n");
const forget = (): void => fs.rmSync(saved, { force: true });
const savedNow = (): string | null => { try { return fs.readFileSync(saved, "utf8").trim(); } catch { return null; } };
const fromFile = (token: string): BridgeSettings => { save(token); return { ...SETTINGS, token: { ok: true, resolved: { token, source: "file", path: saved, created: false } } }; };
const tokenOf = (s: BridgeSettings | undefined): string | null => (s?.token.ok ? s.token.resolved.token : null);
const waitFor = async (cond: () => boolean): Promise<boolean> => { for (let i = 0; i < 400 && !cond(); i++) await sleep(5); return cond(); };

for (const published of [true, false]) {
  // Own bridge, rotated. Unpublished: the rotating command has no socket to stop it through.
  const how = published ? "shared" : "not shared";
  const b = bridges();
  const d = daemonSide(published ? {} : { serveFails: "the socket is held" });
  const { h, logs, released } = holder("session", b, d, fromFile("old"), 10);
  await h.upstream();
  await settled();
  await sleep(40);
  check(`own bridge (${how}), the saved token unchanged → kept`, b.made.length === 1 && b.made[0]?.closes === 0);
  save("new");
  check(`own bridge (${how}), rotated with no call made → it is closed, and every plugin on it with it; the session lives on`,
    await waitFor(() => b.made[0]?.closes === 1) && h.held().kind === "none" && released() === null &&
    d.served.every((s) => s.shutdowns === 1) && logs.some((l) => l.includes("replaced or deleted")));
  await h.upstream();
  check("…and the next call binds with the new token", b.given.length === 2 && tokenOf(b.given[1]) === "new" && savedNow() === "new");
  h.release();
  forget();
}
{
  const b = bridges();
  const { h } = holder("session", b, daemonSide(), fromFile("old"));
  await h.upstream();
  await settled();
  save("new");
  const up = await h.upstream();
  check("own bridge, rotated just before a call → that call already runs on a new bridge with the new token",
    up.kind === "own" && b.made[0]?.closes === 1 && b.made.length === 2 && tokenOf(b.given[1]) === "new" && b.made[1]?.closes === 0);
  h.release();
  forget();
}
{
  // Forgotten: no old token, no mint, no file written — an error that says what to do, until a token is saved again.
  const b = bridges();
  const { h, released } = holder("session", b, daemonSide(), fromFile("old"), 10);
  await h.upstream();
  await settled();
  forget();
  check("own bridge, forgotten → it is closed", await waitFor(() => b.made[0]?.closes === 1));
  const err = await errOf(h.upstream());
  const err2 = await errOf(h.upstream());
  check("…the next calls are refused, naming `dtwin token rotate`; nothing is bound, minted or saved, and the session lives on",
    err !== null && /was deleted/.test(err) && err.includes("dtwin token rotate") && err2 === err && b.made.length === 1 && savedNow() === null && released() === null);
  save("new");
  await h.upstream();
  check("…and once a token is saved again, the next call binds with it", b.made.length === 2 && tokenOf(b.given[1]) === "new");
  h.release();
  forget();
}
{
  // Through another process's daemon, then that daemon goes (what a rotation does to it).
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h } = holder("session", b, d, fromFile("old"));
  await h.upstream();
  save("new");
  const via = await h.upstream();
  check("shared daemon, rotated → the daemon is looked up under the new token",
    via.kind === "daemon" && tokenOf(d.keyedOn[0]) === "old" && tokenOf(d.keyedOn[d.keyedOn.length - 1]) === "new");
  d.setLive(false);
  await h.upstream();
  check("…and when it has gone, the session takes the bridge over with the new token", b.made.length === 1 && tokenOf(b.given[0]) === "new");
  h.release();
  forget();
}
{
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h } = holder("session", b, d, fromFile("old"));
  await h.upstream();
  forget();
  d.setLive(false);
  const err = await errOf(h.upstream());
  check("shared daemon, forgotten and gone → refused: no lookup or bind under the old token, nothing minted",
    err !== null && /was deleted/.test(err) && b.made.length === 0 && d.connects() === 1 && savedNow() === null);
  h.release();
}
{
  // Rotated while the lookup was under way: looked up again, then bound, both under the new token.
  const b = bridges();
  const d = daemonSide();
  const connect = d.side.connect.bind(d.side);
  let first = true;
  d.side.connect = () => { if (first) { first = false; save("new"); } return connect(); };
  const { h } = holder("session", b, d, fromFile("old"));
  await h.upstream();
  check("rotated during the daemon lookup → looked up again and bound under the new token",
    d.connects() === 2 && tokenOf(b.given[0]) === "new");
  h.release();
  forget();
}
{
  // Forgotten while the daemon still answers (on POSIX its address does not depend on the token).
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h } = holder("session", b, d, fromFile("old"));
  await h.upstream();
  forget();
  const err = await errOf(h.upstream());
  check("shared daemon, forgotten but still up → refused without asking it", err !== null && /was deleted/.test(err) && d.connects() === 1 && b.made.length === 0);
  h.release();
}
{
  // Rotated while a lookup that finds a daemon was under way: that answer is for the old token's daemon.
  const b = bridges();
  const d = daemonSide({ live: true });
  const connect = d.side.connect.bind(d.side);
  let first = true;
  d.side.connect = () => { if (first) { first = false; save("new"); } return connect(); };
  const { h } = holder("session", b, d, fromFile("old"));
  const up = await h.upstream();
  check("rotated during a lookup that finds a daemon → looked up again under the new token",
    up.kind === "daemon" && d.connects() === 2 && tokenOf(d.keyedOn[d.keyedOn.length - 1]) === "new");
  h.release();
  forget();
}
for (const change of ["rotated", "forgotten"] as const) {
  // The token changes while the bridge is binding: two calls share the resolution, and neither gets the stale bridge.
  const b = bridges({ bindMs: 30 });
  const { h } = holder("session", b, daemonSide(), fromFile("old"));
  const calls = Promise.all([errOf(h.upstream()), errOf(h.upstream())]);
  await sleep(10);
  if (change === "rotated") save("new"); else forget();
  const errs = await calls;
  if (change === "rotated") check("rotated while the bridge was binding → that bridge is closed and one is bound with the new token",
    errs.every((e) => e === null) && b.made.length === 2 && b.made[0]?.closes === 1 && b.made[1]?.closes === 0 && tokenOf(b.given[1]) === "new");
  else check("forgotten while the bridge was binding → that bridge is closed and the calls are refused",
    errs.every((e) => e !== null && /was deleted/.test(e)) && b.made.length === 1 && b.made[0]?.closes === 1 && savedNow() === null);
  h.release();
  forget();
}
{
  const b = bridges();
  const d = daemonSide({ serveMs: 30 });
  const { h, released } = holder("session", b, d, fromFile("old"));
  await h.upstream();
  save("new");
  check("rotated while the socket was binding → closed as soon as it is up, the socket with it",
    await waitFor(() => d.served[0]?.shutdowns === 1) && b.made[0]?.closes === 1 && h.held().kind === "none" && released() === null);
  h.release();
  forget();
}
{
  // Started with nothing saved, through a daemon; someone else then saves a token. The first bind uses it.
  const b = bridges();
  const d = daemonSide({ live: true });
  const { h, logs } = holder("session", b, d, { ...SETTINGS, token: { ok: true, resolved: { token: "minted", source: "ephemeral", path: null, created: false } } });
  await h.upstream();
  save("theirs");
  d.setLive(false);
  await h.upstream();
  check("started with no saved token, one saved since → the first bind uses it and never writes a minted one over it",
    tokenOf(b.given[0]) === "theirs" && savedNow() === "theirs" && !logs.some((l) => l.includes("minted")));
  h.release();
  forget();
}
{
  // FIGMA_BRIDGE_TOKEN: the saved file says nothing about it.
  const b = bridges();
  const { h } = holder("session", b, daemonSide(), SETTINGS, 10);
  save("old");
  await h.upstream();
  await settled();
  save("new");
  await sleep(40);
  await h.upstream();
  forget();
  await sleep(40);
  await h.upstream();
  check("a token from FIGMA_BRIDGE_TOKEN: rotating or forgetting the saved one changes nothing", b.made.length === 1 && b.made[0]?.closes === 0 && tokenOf(b.given[0]) === "t");
  h.release();
}
{
  // The client has gone and others are still served: a rotation ends that too.
  const b = bridges();
  const d = daemonSide();
  const { h, released } = holder("session", b, d, fromFile("old"), 10);
  await h.upstream();
  await settled();
  const s = d.served[0];
  if (s) s.activity = { frames: 1, inFlight: 0, idleForMs: 0 };
  h.clientLeft("stdin closed");
  save("new");
  check("serving others after its client left, rotated → closed and released", await waitFor(() => released() !== null) && b.made[0]?.closes === 1);
  forget();
}
{
  const b = bridges();
  const d = daemonSide();
  const { h, released } = holder("serve", b, d, fromFile("old"), 10);
  await h.upstream();
  save("new");
  check("`dtwin serve`, rotated without being stopped → it shuts down, saying how to start it again",
    await waitFor(() => released() !== null) && b.made[0]?.closes === 1 && d.served[0]?.shutdowns === 1 && released()?.includes("dtwin serve") === true);
  forget();
}
{
  const b = bridges();
  const { h } = holder("one-shot", b, daemonSide(), fromFile("old"), 10);
  await h.upstream();
  save("new");
  await sleep(40);
  check("a one-shot command under way when the token is rotated finishes on its own bridge", b.made[0]?.closes === 0);
  h.release();
  forget();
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
  const d = daemonSide({ serveMs: 60 });
  const { h } = holder("serve", b, d);
  const p = h.upstream();
  while (h.held().kind !== "own") await sleep(1); // bound, its socket still coming up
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

// A dtwin of another version holds the bridge — the daemon, or the MCP server, that was running when dtwin was updated
// (the 0.3.1 → 0.4.0 upgrade test: every command ran through the old one, and nothing said so). A 0.3.1 holder's __ping
// carries no version at all (asked of the real one), which is `version: null` here.
console.log("\nanother version holds the bridge:");
{
  const next = (BRIDGE_VERSION ?? "0.0.0").replace(/^(\d+)\./, (_m, major: string) => `${Number(major) + 1}.`);
  for (const lifetime of ["one-shot", "session"] as const) {
    for (const [what, version, names] of [["one older than 0.4.0, which reports no version", null, "an older dtwin (from before 0.4.0, pid 4242)"], ["an older one", "0.0.1", "an older dtwin (v0.0.1, pid 4242)"], ["a newer one", next, `a newer dtwin (v${next}, pid 4242)`]] as const) {
      const b = bridges();
      const d = daemonSide({ live: true, version });
      const { h, released } = holder(lifetime, b, d);
      let thrown: unknown = null;
      try { await h.upstream(); } catch (e) { thrown = e; }
      const msg = thrown instanceof Error ? thrown.message : "";
      check(`${lifetime}: ${what} is refused, by name, with the stop command and the Claude Code restart (${JSON.stringify(msg)})`,
        thrown instanceof OtherVersionError && msg.startsWith(names) && msg.includes("holds the bridge on port 8787") && msg.includes(`this one is v${BRIDGE_VERSION}`)
        && msg.includes("`dtwin --stop`") && msg.includes("quit and reopen it too") && (version === next) === msg.includes("Update this one (bun add -g @design-twin/dtwin@latest, or brew upgrade dtwin)"));
      check(`${lifetime}: …nothing is routed through it, no second bridge is opened, nothing is stopped or released`,
        h.held().kind === "none" && b.made.length === 0 && d.served.length === 0 && released() === null);
      // Stopped by the user: the next call goes on by itself.
      d.setLive(false);
      const up = await h.upstream();
      check(`${lifetime}: …and once it is gone, the next call takes the bridge itself`, up.kind === "own" && b.made.length === 1);
      h.release();
    }
  }
  // The same version is used as it always was (the session cases above); so is any holder when this package's own
  // version cannot be read, which is not this build.
  // A prerelease and the release of the same number: the release is the newer one, whichever of the two asks.
  const says = (own: string, version: string): string => (holderVersion({ version, port: 8787 }, own)?.what ?? "the same").split(")")[0] ?? "";
  check("a prerelease calls the release of its number newer, and an earlier prerelease older",
    says("0.4.1-alpha.2", "0.4.1") === "a newer dtwin (v0.4.1" && says("0.4.1-alpha.2", "0.4.1-alpha.10") === "a newer dtwin (v0.4.1-alpha.10"
    && says("0.4.1-alpha.2", "0.4.1-alpha.1") === "an older dtwin (v0.4.1-alpha.1" && says("0.4.1-alpha.2", "0.4.0") === "an older dtwin (v0.4.0");
  check("a release calls its own prerelease older, and the same version is not another one",
    says("0.4.1", "0.4.1-alpha.2") === "an older dtwin (v0.4.1-alpha.2" && says("0.4.1", "0.4.1") === "the same" && says("0.4.1-alpha.2", "0.4.1-alpha.2") === "the same");
  check("this build knows its own version (else nothing above was compared)", typeof BRIDGE_VERSION === "string" && /^\d+\.\d+\.\d+/.test(BRIDGE_VERSION));
}
// …and on another port: its files are there, and nothing is sent through it.
{
  const b = bridges();
  const here = daemonSide();
  const there = daemonSide({ live: true });
  const row = { connId: "c1", file: "Beta", identified: true, uptimeMs: 60_000 };
  const status = { daemon: true as const, pid: 77, port: 8788, pluginConnected: true, clients: [row], run: "r1", settleLeftMs: 0, version: "0.0.1" };
  const h = bridgeHolder("one-shot", {
    settings: { ...SETTINGS, peers: [8788] }, createBridge: b.factory, log: () => {},
    daemon: (s) => (s.port === 8788 ? { ...there.side, status: async () => status as never, sameToken: async () => true } : here.side),
  });
  const up = await h.upstream();
  const listing = await up.listing?.();
  check(`a bridge of an older version on another port is not joined, and the listing says why and how to stop it (${JSON.stringify(listing?.notes)})`,
    up.kind === "own" && there.connects() === 0 && listing?.clients.length === 0
    && !!listing.notes.some((n) => n.startsWith("An older dtwin (v0.0.1, pid 77) is still running and holds the bridge on port 8788") && n.includes("`FIGMA_BRIDGE_PORT=8788 dtwin --stop`") && n.includes("its files are not used from here")));
  h.release();
}

fs.rmSync(configDir, { recursive: true, force: true });
report();

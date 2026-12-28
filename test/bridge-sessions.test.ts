// The ways a bridge is started, shared, joined and lost by several processes at once: two that start at the same moment,
// two bridges on two ports, an older one beside a newer one, one that ends under a request. The guarantee checked: every
// open file is reachable from every session, no command fails because another one is running, and nothing goes to a file
// nobody named (#489, #314).
//   bun test/bridge-sessions.test.ts
// Real bridges (server-core), real daemon sockets and the real plugin handshake, in process: each "process" is a bridge
// holder of its own. Nothing here comes near ports 8787-8789 or a real session's socket: the three ports are mapped to
// free ones, and TMPDIR and the config folder are private. The last part drives real dtwin and MCP processes.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { check, report } from "./assert.ts";
import { bridgeEnv, dtwin, DTWIN, startChild, startMcp } from "./children.ts";
import { HANG, fakePlugin, type FakePlugin, type Handlers } from "./fake-plugin.ts";
import { malformed } from "./fixtures.ts";
import { settingsAt } from "./bridge-settings.ts";
import { bridgeHolder, daemonSide, type Holder, type Lifetime } from "../bridge/src/bridge-holder.ts";
import type { BridgeSettings } from "../bridge/src/settings.ts";
import type { WriteReply } from "../bridge/src/commands.ts";
import * as daemon from "../bridge/src/daemon.ts";
import { createBridge } from "../bridge/src/server-core.ts";
import { createRoute, servedBridge, type Route } from "../bridge/src/route.ts";
import { portHolder } from "../bridge/src/port-probe.ts";
import { SETTLE_MS } from "../bridge/src/timeouts.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";

const posix = process.platform !== "win32";
const TOKEN = "bridge-sessions-test-token";
const BASE = fs.mkdtempSync(path.join(posix ? "/tmp" : os.tmpdir(), "dt-bs-")); // short: a socket path has a limit
const setTmp = (dir: string): void => { fs.mkdirSync(dir, { recursive: true }); for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = dir; };
setTmp(path.join(BASE, "t"));
delete process.env.XDG_RUNTIME_DIR;
delete process.env.FIGMA_BRIDGE_TOKEN_FILE;
process.env.DESIGNTWIN_CONFIG_DIR = path.join(BASE, "config");
process.env.FIGMA_BRIDGE_TOKEN = TOKEN;
process.env.DT_TEST_PEERS = "1";

const freePort = (): Promise<number> => new Promise((r) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const a = s.address(); s.close(() => r(typeof a === "object" && a ? a.port : 0)); });
});
let real = new Map<number, number>();
const at = (port: number): number => real.get(port) ?? 0;
const all: Holder[] = [];
const plugins: FakePlugin[] = [];
const servers: Array<{ stop(): unknown }> = [];
/** Everything of the last case let go, and three ports nobody has used. */
async function fresh(): Promise<void> {
  for (const p of plugins.splice(0)) p.stop();
  for (const h of all.splice(0)) h.release();
  for (const s of servers.splice(0)) s.stop();
  await sleep(30);
  real = new Map([[8787, await freePort()], [8788, await freePort()], [8789, await freePort()]]);
}

interface Proc { h: Holder; logs: string[]; route: Route }
/** One "process": a holder with the real factory and socket. `socketMs`: how long after its port its socket comes up. */
function proc(lifetime: Lifetime, port = 8787, o: { socketMs?: number; settings?: Partial<BridgeSettings>; settleMs?: number; shareWaitMs?: number } = {}): Proc {
  const logs: string[] = [];
  const base = settingsAt(port);
  const h = bridgeHolder(lifetime, {
    settings: { ...base, peers: [8787, 8788, 8789].filter((p) => p !== port), ...o.settings },
    createBridge: (s, opts) => createBridge(s, { ...opts, bindPort: at(s.port), ...(o.settleMs !== undefined ? { settleMs: o.settleMs } : {}) }),
    daemon(s, look) {
      const d = daemonSide(s, look);
      return { ...d, async serve(b, so) { await sleep(o.socketMs ?? 0); return d.serve(b, { ...so, signals: false }); } };
    },
    portHolder: (p, ms) => portHolder(at(p), ms),
    ...(o.shareWaitMs !== undefined ? { shareWaitMs: o.shareWaitMs } : {}),
    log: (m) => logs.push(m),
  });
  all.push(h);
  const oneShot = lifetime === "one-shot";
  let up: ReturnType<Holder["upstream"]> | null = null;
  return { h, logs, route: createRoute(() => (oneShot ? (up ??= h.upstream()) : h.upstream()), { connectWaitMs: oneShot ? 8000 : 0, oneShot, namedWaitMs: 4000 }) };
}
function open(port: number, file: string, o: { on?: Handlers; token?: string; redialMs?: number; key?: string } = {}): FakePlugin {
  const p = fakePlugin(at(port), {
    token: o.token ?? TOKEN, hello: { instanceId: "i-" + file, file, page: "Home", pluginVersion: BRIDGE_VERSION, ...(o.key ? { fileKey: o.key } : {}) },
    on: { ping: () => ({ pong: true, page: "Home", file }), ...o.on },
    ...(o.redialMs ? { redial: { everyMs: o.redialMs } } : {}),
  });
  plugins.push(p);
  return p;
}
const errOf = async (p: Promise<unknown>): Promise<string> => { try { await p; return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } };
/** The file that answers a ping, or the error: a check then fails by name instead of ending the suite. */
const fileOf = (p: Proc, target?: string): Promise<string | null> => p.route.request("ping", {}, target === undefined ? {} : { target }).then((r) => r.reply.file, (e: unknown) => String(e));
const files = async (p: Proc): Promise<string> => (await p.route.listClients()).map((r) => r.file).sort().join(",");
const until = async (fn: () => boolean, ms = 5000): Promise<boolean> => { for (const t0 = performance.now(); performance.now() - t0 < ms; await sleep(10)) if (fn()) return true; return fn(); };

// The suite reports its own failures; nothing awaits the IIFE.
void (async () => {
  console.log("\nstarted at the same moment, on one port:");
  for (const first of ["one-shot", "session", "serve"] as const) for (const second of ["one-shot", "session"] as const) {
    await fresh();
    // The worst moment: the first has the port, and its socket comes up only later.
    const a = proc(first, 8787, { socketMs: 250 });
    const ua = a.h.upstream();
    await until(() => a.h.held().kind === "own");
    const b = proc(second);
    const ub = await b.h.upstream().catch((e: unknown) => e);
    check(`${first}, then ${second}: the second shares the first one's bridge (#489)`,
      (await ua).kind === "own" && !(ub instanceof Error) && b.h.held().kind === "daemon");
  }
  for (const pair of [["one-shot", "one-shot"], ["session", "one-shot"], ["session", "session"]] as const) {
    await fresh();
    const [a, b] = [proc(pair[0]), proc(pair[1])];
    const got = await Promise.allSettled([a.h.upstream(), b.h.upstream()]);
    check(`${pair.join(" and ")} together: both up, one bridge`,
      got.every((g) => g.status === "fulfilled") && [a, b].filter((p) => p.h.held().kind === "own").length === 1);
  }
  {
    await fresh();
    const a = proc("session", 8787, { socketMs: 250 });
    await a.h.upstream();
    const err = await proc("serve").h.upstream().then(() => null, (e: unknown) => e);
    check("session, then serve: serve says a bridge is up, not that the port is in use (#489)", err instanceof daemon.AlreadyRunningError);
    await fresh();
    const c = proc("one-shot");
    await c.h.upstream();
    const s = proc("serve");
    const up = s.h.upstream();
    up.catch(() => { /* checked below */ });
    check("one-shot, then serve: serve waits for the command", await until(() => s.logs.some((l) => /another dtwin command .* starting when it is done/.test(l))) && s.h.held().kind === "none");
    c.h.release();
    check("…and starts when it has ended", await up.then((u) => u.kind === "own", () => false));
  }

  console.log("\na port held by another program:");
  {
    await fresh();
    servers.push(Bun.serve({ hostname: "127.0.0.1", port: at(8787), fetch: () => new Response("hello") }));
    for (const l of ["one-shot", "session", "serve"] as const) {
      const t0 = performance.now();
      const err = await errOf(proc(l).h.upstream());
      check(`${l}: refused at once, naming what to do`, performance.now() - t0 < 1500 && /port 8787 is already in use by another program/.test(err) && /FIGMA_BRIDGE_PORT to 8788 or 8789/.test(err));
    }
    const b = proc("session", 8788);
    await b.h.upstream();
    await until(() => { const h = b.h.held(); return h.kind === "own" && h.sock !== null; });
    const early = proc("one-shot");
    const kind = await early.h.upstream().then((u) => u.kind, (e: unknown) => String(e));
    check(`…but with a bridge up on another port a command uses that one, before any file is on it (got ${kind})`, kind === "daemon");
    const asks = proc("session");
    for (let i = 0; i < 3; i++) await asks.h.upstream();
    check("…a session says so once, not on every call", asks.logs.filter((l) => l.includes("using the bridge on port 8788")).length === 1);
    await open(8788, "Beta").opened;
    check("…and every command and session works through it", await fileOf(proc("one-shot")) === "Beta" && await fileOf(proc("session")) === "Beta");
  }
  {
    await fresh();
    const mute = net.createServer(() => { /* never answers */ });
    await new Promise<void>((r) => mute.listen(at(8787), "127.0.0.1", () => r()));
    const t0 = performance.now();
    const err = await errOf(proc("one-shot", 8787, { shareWaitMs: 400 }).h.upstream());
    check("a program that answers nothing: refused once the short wait is over", performance.now() - t0 < 3000 && /port 8787 is already in use/.test(err));
    mute.close();
  }

  console.log("\ntwo bridges on two ports (#314):");
  {
    await fresh();
    const a = proc("session", 8787, { settleMs: 300 }), b = proc("session", 8788, { settleMs: 300 });
    await a.h.upstream();
    await b.h.upstream();
    const alpha = open(8787, "Alpha"), beta = open(8788, "Beta");
    await alpha.opened; await beta.opened;
    await sleep(350);
    for (const [name, p] of [["the first", a], ["the second", b], ["a command", proc("one-shot", 8789, { settleMs: 300 })]] as const) {
      const err = await errOf(p.route.request("ping", {}));
      check(`${name}: a request that names no file is refused and lists both`, /2 Figma files are connected/.test(err) && /"Alpha"/.test(err) && /"Beta"/.test(err));
      check(`${name}: each file is reached by name`, await fileOf(p, "Alpha") === "Alpha" && await fileOf(p, "Beta") === "Beta");
      check(`${name}: the listing has both`, await files(p) === "Alpha,Beta");
    }
    const rows = await a.route.listClients();
    const idOf = (f: string): string => rows.find((r) => r.file === f)?.connId ?? "?";
    check("…each under an id of its own, which reaches that file from either session",
      idOf("Alpha") === "c1" && idOf("Alpha") !== idOf("Beta") && await fileOf(b, idOf("Alpha")) === "Alpha" && await fileOf(a, idOf("Beta")) === "Beta");
    const info = await a.route.connectionInfo(idOf("Beta"));
    check("whoami describes the connection of the file that answered", info.connection?.connId === idOf("Beta") && info.owner.kind === "daemon" && info.connection.clientsConnected === 2);
    check("a name nobody has is refused with every file listed", /no connected Figma file matches 'Gamma'[\s\S]*"Alpha"[\s\S]*"Beta"/.test(await errOf(a.route.request("ping", {}, { target: "Gamma" }))));
    check("nothing reached a file that was not named", alpha.commands().length === 4 && beta.commands().length === 4);
  }
  {
    // One of two bridges is killed: its file redials, and until it can have landed it must not be passed over.
    await fresh();
    const a = proc("session"), b = proc("session", 8788);
    await a.h.upstream(); await b.h.upstream();
    await open(8787, "Alpha").opened;
    const beta = open(8788, "Beta");
    await beta.opened;
    await sleep(SETTLE_MS + 100);
    check("(both are seen)", /2 Figma files/.test(await errOf(a.route.request("ping", {}))));
    await until(() => false, 2200); // the holder's own look at the other ports
    b.h.release();
    beta.stop();
    await until(() => b.h.held().kind === "none");
    const asked = errOf(a.route.request("ping", {}));
    await sleep(900);
    await open(8787, "Beta").opened;
    check("a bridge that ends: a request waits for its file to come over instead of taking the one that is here", /2 Figma files/.test(await asked));
  }
  {
    // The file lands on the other bridge while a command waits on its own.
    await fresh();
    const a = proc("one-shot");
    const asked = fileOf(a);
    await sleep(100);
    const b = proc("session", 8788, { settleMs: 100 });
    await b.h.upstream();
    await open(8788, "Beta").opened;
    check("a command waiting for a file finds it on a bridge that came up later", await asked === "Beta");
  }
  {
    await fresh();
    const b = proc("session", 8788);
    await b.h.upstream();
    await open(8788, "Beta").opened;
    const c = proc("one-shot");
    check("a command joins the bridge that has the files, whatever its own port, and opens none", await fileOf(c) === "Beta" && c.h.held().kind === "daemon");
    const other = proc("session", 8789, { settings: { token: { ok: true, resolved: { token: "another-token", source: "env", path: null, created: false } } } });
    check("…but not one that lets another token in: its own files could not connect there", (await other.h.upstream()).kind === "own");
  }

  console.log("\nan older bridge beside a newer one:");
  {
    await fresh();
    // What 0.3.x answers: no holder, token or settle in the status, and ids that start at c1 on every port.
    const s = { ...settingsAt(8790), port: 8790 };
    const old = createBridge(s, { bindPort: at(8788), settleMs: 0 });
    const shared = servedBridge(old);
    const h = await daemonSide(settingsAt(8788)).serve({ port: 8788, request: shared.request, isConnected: shared.isConnected, close: shared.close, listClients: () => old.listClients(), connectionInfo: () => old.connectionInfo() }, { idleMs: 0, signals: false, log: () => {} });
    const a = proc("session", 8787, { settleMs: 300 });
    await a.h.upstream();
    await open(8787, "Alpha").opened;
    await open(8788, "Beta", { key: "KEYB" }).opened;
    check("its files are listed and reached", await files(a) === "Alpha,Beta" && await fileOf(a, "Beta") === "Beta" && await fileOf(a, "KEYB") === "Beta");
    check("a request that names no file is refused", /2 Figma files/.test(await errOf(a.route.request("ping", {}))));
    check("an id both bridges gave out is refused, not guessed", /'c1' names a file on each of two bridges/.test(await errOf(a.route.request("ping", {}, { target: "c1" }))));
    check("…and it is still running", (await daemonSide(settingsAt(8788)).status())?.daemon === true);
    h.shutdown();
  }

  console.log("\na bridge that ends while others use it:");
  {
    await fresh();
    const a = proc("session"), b = proc("session"), c = proc("one-shot");
    await a.h.upstream();
    await until(() => { const h = a.h.held(); return h.kind === "own" && h.sock !== null; });
    await b.h.upstream();
    await c.route.connect();
    a.h.release();
    setTimeout(() => { void open(8787, "Alpha"); }, 900);
    check("the next call takes over, and waits for a file that is a redial behind", await fileOf(b) === "Alpha");
    check("a command that had found it goes on with the next one", await fileOf(c) === "Alpha");
  }
  {
    await fresh();
    const a = proc("one-shot"), b = proc("session");
    await a.h.upstream();
    await until(() => { const h = a.h.held(); return h.kind === "own" && h.sock !== null; });
    let hang = true;
    const p = open(8787, "Alpha", { redialMs: 50, on: { ping: () => (hang ? HANG : { pong: true, page: "Home", file: "Alpha" }) } });
    const asked = fileOf(b);
    check("(a second session reads through a command's bridge)", await until(() => p.commands("ping").length === 1));
    hang = false;
    a.h.release();
    check("the command ends: the other session's read is asked again, and answered", await asked === "Alpha" && b.h.held().kind === "own");
  }
  const wrote = malformed<WriteReply>({ applied: 1 });
  {
    await fresh();
    const a = proc("one-shot"), b = proc("session");
    await a.h.upstream();
    await until(() => { const h = a.h.held(); return h.kind === "own" && h.sock !== null; });
    let land: () => void = () => {};
    const p = open(8787, "Alpha", { on: { write: () => new Promise((r) => { land = () => r(wrote); }) } });
    await p.opened;
    const asked = errOf(b.route.request("write", malformed({ ops: [] })));
    await until(() => p.commands("write").length === 1);
    a.h.release();
    let down = false;
    void a.h.letGo.then(() => { down = true; });
    await sleep(100);
    check("the command ends while a session's change runs through its bridge: the bridge waits for it", !down && p.cancels.length === 0);
    land();
    const err = await asked;
    check("…the change is answered, once", !/ended before it answered/.test(err) && p.commands("write").length === 1);
    check("…and then the bridge is closed", await until(() => down));
  }
  {
    await fresh();
    const a = proc("session"), b = proc("session");
    await a.h.upstream();
    await until(() => { const h = a.h.held(); return h.kind === "own" && h.sock !== null; });
    const p = open(8787, "Alpha", { redialMs: 50, on: { write: () => HANG } });
    await p.opened;
    const asked = errOf(b.route.request("write", malformed({ ops: [] })));
    await until(() => p.commands("write").length === 1);
    a.h.release();
    const err = await Promise.race([asked, sleep(5000).then(() => "no answer")]);
    check("a change whose bridge is lost is never sent twice, and the error says to look first", /look at the file before you send it again/.test(err) && p.commands("write").length === 1);
  }

  console.log("\nuse, and stopping:");
  {
    await fresh();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await b.h.upstream();
    await until(() => { const h = b.h.held(); return h.kind === "own" && h.sock !== null; });
    await a.route.listClients();
    b.h.clientLeft("stdin closed");
    check("a listing from the other bridge does not keep a session's bridge up after its client left", b.h.held().kind === "none");
    const c = proc("one-shot", 8789);
    await c.h.upstream();
    await until(() => { const h = c.h.held(); return h.kind === "own" && h.sock !== null; });
    check("`dtwin stop` does not end a command that is running", /a dtwin command is using the bridge/.test(await errOf(daemonSide(settingsAt(8789)).stop())) && c.h.held().kind === "own");
  }

  if (posix) {
    console.log("\nstarted with different TMPDIRs:");
    await fresh();
    // The saved token, as most setups have it.
    delete process.env.FIGMA_BRIDGE_TOKEN;
    const config = process.env.DESIGNTWIN_CONFIG_DIR ?? "";
    fs.mkdirSync(config, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(config, "bridge-token"), TOKEN + "\n", { mode: 0o600 });
    const a = proc("session");
    await a.h.upstream();
    await until(() => { const h = a.h.held(); return h.kind === "own" && h.sock !== null; });
    await open(8787, "Alpha").opened;
    setTmp(path.join(BASE, "u"));
    const b = proc("one-shot");
    check("a process with another TMPDIR finds the bridge", await fileOf(b) === "Alpha" && b.h.held().kind === "daemon");
    const record = path.join(config, "bridge-8787.json");
    fs.chmodSync(record, 0o666);
    check("…not by a record others can write", (await proc("session", 8787, { shareWaitMs: 50 }).h.upstream().catch(() => null)) === null);
    fs.chmodSync(record, 0o600);
    b.h.release();
    a.h.release();
    check("the record goes with the bridge", await until(() => !fs.existsSync(record)));
    process.env.FIGMA_BRIDGE_TOKEN = TOKEN;
    setTmp(path.join(BASE, "t"));
  }

  console.log("\nreal processes:");
  {
    await fresh();
    const env = (port: number): NodeJS.ProcessEnv => bridgeEnv({ port, token: TOKEN, set: { DT_TEST_EPHEMERAL_PORT: "1", MAX_MCP_OUTPUT_TOKENS: "" } });
    const cwd = path.join(BASE, "cwd");
    fs.mkdirSync(cwd);
    const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } };
    const boundIn = (err: string): number => Number([...err.matchAll(/DT_TEST_EPHEMERAL_PORT: \d+ -> (\d+)/g)].at(-1)?.[1] ?? 0);
    const dial = (port: number, file: string): FakePlugin => { const p = fakePlugin(port, { token: TOKEN, hello: { instanceId: "i-" + file, file, pluginVersion: BRIDGE_VERSION }, on: { ping: () => ({ pong: true, page: "Home", file }) } }); plugins.push(p); return p; };
    const owner = startMcp({ env: env(8787), cwd }), second = startMcp({ env: env(8788), cwd });
    await Promise.all([owner, second].map((m) => m.rpc("initialize", init)));
    await Promise.all([owner, second].map((m) => m.waitFor(/daemon listening/, 20_000)));
    await dial(boundIn(owner.stderr()), "Alpha").opened;
    await dial(boundIn(second.stderr()), "Beta").opened;
    const list = await dtwin(["list", "clients", "--json"], { cwd, env: env(8787), timeoutMs: 40_000 });
    check("dtwin list clients shows the files of both sessions", list.status === 0 && /"Alpha"/.test(list.stdout) && /"Beta"/.test(list.stdout));
    const seen = await second.call("figma_list_clients", {}, 20_000);
    check("…and so does each session", /Alpha/.test(seen?.text ?? "") && /Beta/.test(seen?.text ?? ""));
    const serve = await dtwin(["serve"], { cwd, env: env(8787), timeoutMs: 40_000 });
    check("dtwin serve with a session's bridge up: exit 0, saying there is nothing to start", serve.status === 0 && /Nothing to start/.test(serve.stderr) && /MCP session/.test(serve.stderr));
    const stop = await dtwin(["stop"], { cwd, env: env(8789), timeoutMs: 40_000 });
    check("dtwin stop on a port with no bridge names the ones that are up", /no daemon is running on port 8789/.test(stop.stderr) && /FIGMA_BRIDGE_PORT=8787 dtwin stop/.test(stop.stderr) && /FIGMA_BRIDGE_PORT=8788 dtwin stop/.test(stop.stderr));
    const doctor = await dtwin(["doctor"], { cwd, env: env(8789), timeoutMs: 40_000 });
    check("dtwin doctor on that port reports the files that are open", /Figma plugin: connected \(through the daemon\).*Alpha/.test(doctor.stdout) && /Beta/.test(doctor.stdout));
    owner.kill("SIGKILL");
    await owner.done;
    const call = second.call("figma_list_clients", {}, 20_000);
    check("a session that is killed: the other one still answers", /Beta/.test((await call)?.text ?? ""));
    const again = startChild([DTWIN, "serve"], { cwd, env: env(8787) });
    check("…and its stale socket does not keep a new bridge from starting", await again.waitFor(/daemon listening/, 20_000));
    again.kill("SIGTERM");
    second.kill();
    await Promise.all([again.done, second.done]);
  }

  await fresh();
  fs.rmSync(BASE, { recursive: true, force: true });
  report();
})();

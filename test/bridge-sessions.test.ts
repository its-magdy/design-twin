// The ways a bridge is started, shared, joined and lost by several processes at once: two that start at the same moment,
// two bridges on two ports, an older one beside a newer one, one that ends under a request. The guarantee checked: every
// open file is reachable from every session, no command fails because another one is running, and nothing goes to a file
// nobody named (#489, #314).
//   bun test/bridge-sessions.test.ts            (its parts run at the same time; `… ending` runs one: parts.ts)
// The rig is bridge-procs.ts: real bridges, sockets and handshakes, each "process" a bridge holder, off the real ports.
// The last part drives real dtwin and MCP processes, whose bridges bind free ports. Which file a request reaches when
// bridges are lost or silent is bridge-files.test.ts's.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { check } from "./assert.ts";
import { at, BASE, errOf, fileOf, files, fresh, open, plugins, posix, proc, servers, setTmp, shared, TOKEN, until } from "./bridge-procs.ts";
import { bridgeEnv, dtwin, DTWIN, startChild, startMcp } from "./children.ts";
import { HANG, fakePlugin, type FakePlugin } from "./fake-plugin.ts";
import { malformed } from "./fixtures.ts";
import { part, runParts } from "./parts.ts";
import { settingsAt } from "./bridge-settings.ts";
import { daemonSide } from "../bridge/src/bridge-holder.ts";
import type { WriteReply } from "../bridge/src/commands.ts";
import * as daemon from "../bridge/src/daemon.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";

const wrote = malformed<WriteReply>({ applied: 1 });

part("starting", async () => {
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
    const b = proc("session", 8788, { settleMs: 0 });
    await b.h.upstream();
    await shared(b);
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
});

part("two ports", async () => {
  console.log("\ntwo bridges on two ports (#314):");
  {
    await fresh();
    const a = proc("session", 8787, { settleMs: 300 }), b = proc("session", 8788, { settleMs: 300 });
    await a.h.upstream();
    await b.h.upstream();
    await shared(a); await shared(b);
    const alpha = open(8787, "Alpha"), beta = open(8788, "Beta");
    await alpha.opened; await beta.opened;
    for (const [name, p] of [["the first", a], ["the second", b], ["a command", proc("one-shot", 8789, { settleMs: 300 })]] as const) {
      const err = await errOf(p.route.request("ping", {}));
      check(`${name}: a request that names no file is refused and lists both`, /2 Figma files are connected/.test(err) && /"Alpha"/.test(err) && /"Beta"/.test(err));
      check(`${name}: each file is reached by name`, await fileOf(p, "Alpha") === "Alpha" && await fileOf(p, "Beta") === "Beta");
      check(`${name}: the listing has both`, await files(p) === "Alpha,Beta");
    }
    const rows = await a.route.listClients();
    const idOf = (f: string): string => rows.find((r) => r.file === f)?.connId ?? "?";
    check("…each under an id of its own, which reaches that file from either session",
      idOf("Alpha") !== idOf("Beta") && await fileOf(b, idOf("Alpha")) === "Alpha" && await fileOf(a, idOf("Beta")) === "Beta");
    const info = await a.route.connectionInfo(idOf("Beta"));
    check("whoami describes the connection of the file that answered", info.connection?.connId === idOf("Beta") && info.owner.kind === "daemon" && info.connection.clientsConnected === 2);
    check("a name nobody has is refused with every file listed", /no connected Figma file matches 'Gamma'[\s\S]*"Alpha"[\s\S]*"Beta"/.test(await errOf(a.route.request("ping", {}, { target: "Gamma" }))));
    check("nothing reached a file that was not named", alpha.commands().length === 4 && beta.commands().length === 4);
  }
  {
    // One of two bridges is killed: its file redials, and until it can have landed it must not be passed over.
    await fresh();
    // settleMs 0: both have been connected for longer than a settle.
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await b.h.upstream();
    await shared(b);
    await open(8787, "Alpha").opened;
    const beta = open(8788, "Beta");
    await beta.opened;
    check("(both are seen)", /2 Figma files/.test(await errOf(a.route.request("ping", {}))));
    b.h.release();
    beta.stop();
    await until(() => b.h.held().kind === "none");
    const asked = errOf(a.route.request("ping", {}));
    await sleep(900);
    await open(8787, "Beta").opened;
    check("a bridge that ends: a request waits for its file to come over instead of taking the one that is here", /2 Figma files/.test(await asked));
  }
});

part("joining", async () => {
  console.log("\na command and the bridge on another port:");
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
    const b = proc("session", 8788, { settleMs: 0 });
    await b.h.upstream();
    await shared(b);
    await open(8788, "Beta").opened;
    const c = proc("one-shot");
    check("a command joins the bridge that has the files, whatever its own port, and opens none", await fileOf(c) === "Beta" && c.h.held().kind === "daemon");
    const other = proc("session", 8789, { settings: { token: { ok: true, resolved: { token: "another-token", source: "env", path: null, created: false } } } });
    check("…but not one that lets another token in: its own files could not connect there", (await other.h.upstream()).kind === "own");
  }
  {
    // A plugin can be on a bridge whose socket is not up yet: a command cannot find that one, and opens its own.
    await fresh();
    let up: () => void = () => {};
    const b = proc("session", 8788, { socketAfter: new Promise<void>((r) => { up = r; }), settleMs: 0 });
    await b.h.upstream();
    await open(8788, "Beta").opened;
    const c = proc("one-shot");
    const asked = fileOf(c);
    check("a command that starts before that bridge can be found opens one of its own…", await until(() => c.h.held().kind === "own"));
    up();
    check("…and still reaches the file there", await asked === "Beta" && c.h.held().kind === "own");
  }
});

part("ending", async () => {
  console.log("\na bridge that ends while others use it:");
  {
    await fresh();
    const a = proc("session"), b = proc("session"), c = proc("one-shot");
    await a.h.upstream();
    await shared(a);
    await b.h.upstream();
    await c.route.connect();
    a.h.release();
    setTimeout(() => { void open(8787, "Alpha", { redialMs: 50 }); }, 900);
    check("the next call takes over, and waits for a file that is a redial behind", await fileOf(b) === "Alpha");
    check("a command that had found it goes on with the next one", await fileOf(c) === "Alpha");
  }
  {
    await fresh();
    const a = proc("one-shot", 8787, { settleMs: 0 }), b = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream();
    await shared(a);
    let hang = true;
    const p = open(8787, "Alpha", { redialMs: 50, on: { ping: () => (hang ? HANG : { pong: true, page: "Home", file: "Alpha" }) } });
    await p.opened; // a session does not wait for a first file
    const asked = fileOf(b);
    check("(a second session reads through a command's bridge)", await until(() => p.commands("ping").length === 1));
    hang = false;
    a.h.release();
    check("the command ends: the other session's read is asked again, and answered", await asked === "Alpha" && b.h.held().kind === "own");
  }
  {
    await fresh();
    const a = proc("one-shot", 8787, { settleMs: 0 }), b = proc("session");
    await a.h.upstream();
    await shared(a);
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
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session");
    await a.h.upstream();
    await shared(a);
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
    await shared(b);
    await a.route.listClients();
    b.h.clientLeft("stdin closed");
    check(`a listing from the other bridge does not keep a session's bridge up after its client left (${b.logs.at(-1)})`, b.h.held().kind === "none");
    await daemonSide(settingsAt(8787)).status(); // a use of it by another process, so it goes on serving
    const live = daemonSide(settingsAt(8787));
    a.h.clientLeft("stdin closed");
    const stopped = await live.stop();
    check("stopping the bridge of a session whose client has gone says that it does not come back", stopped !== false && stopped.holder === "session" && stopped.clientGone === true && stopped.running === undefined && a.h.held().kind === "none");
    const c = proc("one-shot", 8789);
    await c.h.upstream();
    await shared(c);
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
    const a = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream();
    await shared(a);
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
});

part("processes", async () => {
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
    // The session's bridge, with a change of its own running and a read by a command.
    const slow = fakePlugin(boundIn(owner.stderr()), { token: TOKEN, hello: { instanceId: "i-Slow", file: "Slow", pluginVersion: BRIDGE_VERSION }, on: { write: () => HANG, listPages: () => HANG } });
    plugins.push(slow);
    await slow.opened;
    const change = owner.call("figma_write", { client: "Slow", ops: [{ op: "setText", nodeId: "1:2", text: "x" }] }, 30_000);
    const read = dtwin(["list", "pages", "--client", "Slow"], { cwd, env: env(8787), timeoutMs: 40_000 });
    check("(a change and a read are running)", await until(() => slow.commands("write").length === 1 && slow.commands("listPages").length === 1, 20_000));
    const ended = await dtwin(["stop"], { cwd, env: env(8787), timeoutMs: 40_000 });
    check(`dtwin stop on a session's bridge: says whose it was, and that it comes back (${ended.stderr.trim()})`, ended.status === 0 && /closed the bridge that an MCP session was holding\. That session connects again when it needs to/.test(ended.stderr) && !/daemon stopped/.test(ended.stderr));
    check("…and that a change and a read were cut off", /A change to a Figma file was still running and was cut off.*look at the file/.test(ended.stderr) && /A read of a Figma file was still running/.test(ended.stderr));
    check("…the change is told so too, and not sent again", /look at the file before you send it again/.test((await change)?.text ?? "") && slow.commands("write").length === 1 && slow.cancels.length === 2);
    check("…and the session does connect again", /Beta/.test((await owner.call("figma_list_clients", {}, 20_000))?.text ?? ""));
    slow.stop();
    await read;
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

  console.log("\nthe saved token replaced, then deleted, under a session:");
  {
    await fresh();
    const config = path.join(BASE, "config-forget"), cwd = path.join(BASE, "cwd-forget"), tmp = path.join(BASE, "f");
    for (const d of [config, cwd, tmp]) fs.mkdirSync(d, { mode: 0o700 });
    fs.writeFileSync(path.join(config, "bridge-token"), TOKEN + "-saved\n", { mode: 0o600 });
    const env = bridgeEnv({ port: 8787, token: "", set: { DT_TEST_EPHEMERAL_PORT: "1", DESIGNTWIN_CONFIG_DIR: config, TMPDIR: tmp, TEMP: tmp, TMP: tmp } });
    const s = startMcp({ env, cwd });
    await s.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    const up = (n: number): Promise<boolean> => until(() => s.stderr().split("daemon listening").length > n, 20_000);
    await up(1);
    const rotated = await dtwin(["token", "rotate"], { cwd, env, timeoutMs: 40_000 });
    check("dtwin token rotate: the session connects again when it needs to", rotated.status === 0 && /closed the bridge an MCP session held on port 8787.*That session connects again when it needs to/.test(rotated.stderr));
    await s.call("figma_list_clients", {}, 20_000);
    check("…and it does", await up(2));
    const forgot = await dtwin(["token", "forget"], { cwd, env, timeoutMs: 40_000 });
    check("dtwin token forget: it cannot until a token is saved, and the message says so", forgot.status === 0 && /closed the bridge an MCP session held on port 8787.*cannot connect again until a token is saved \(`dtwin token rotate`\)/.test(forgot.stderr) && !/connects again when/.test(forgot.stderr));
    const refused = await s.call("figma_list_clients", {}, 20_000);
    check("…which is so", refused?.isError === true && /dtwin token rotate/.test(refused.text));
    await dtwin(["token", "rotate"], { cwd, env, timeoutMs: 40_000 });
    await s.call("figma_list_clients", {}, 20_000);
    check("…and with one saved it does", await up(3));
    s.kill();
    await s.done;
  }
});

runParts(import.meta.path, async () => {
  await fresh();
  fs.rmSync(BASE, { recursive: true, force: true });
});

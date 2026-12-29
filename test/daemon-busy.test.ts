// A daemon that is busy is still running (#290): its socket accepts a connection at once and answers only when its event
// loop is free again. Every command used to give it 1.5 s and then take it for absent, so `dtwin --stop` said none was
// running and exited 0. Checked against a real daemon socket in another process, blocked for longer than that — and the
// opposite cases: a crashed daemon's socket file still reads as "none" at once, and a process that never answers ends
// the wait, is not reported as stopped, and is sent nothing that could stop it.
//   bun test/daemon-busy.test.ts
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import * as daemon from "../bridge/src/daemon.ts";
import { serverHandshake } from "../bridge/src/daemon-auth.ts";
import { createServedSession } from "../bridge/src/served-session.ts";
import { check, report } from "./assert.ts";
import { bridgeEnv, dtwin, startChild, type Child } from "./children.ts";

const PORT = 8789;
const T = "b".repeat(48);
const win = process.platform === "win32";
const BLOCK_MS = 3000; // over the 1.5 s that used to be the limit, well under the wait
const base = fs.mkdtempSync(path.join(win ? os.tmpdir() : fs.realpathSync.native("/tmp"), "dtwin-busy-"));
let n = 0;

interface Place { dir: string; at: daemon.DaemonAddress; sock: string; token: string }
// A directory of its own for each daemon; `auth`: the handshake Windows always does, driven on POSIX too.
function place(auth = win): Place {
  const dir = path.join(base, `d${n++}`);
  fs.mkdirSync(dir, { mode: 0o700 });
  const token = auth ? T + n : "-";
  const at = daemon.daemonAddress({ port: PORT, token: auth ? token : null, platform: process.platform, uid: process.getuid?.(), tmpdir: dir, handshake: auth });
  return { dir, at, sock: daemon.sockPath(at), token };
}
async function started(p: Place): Promise<Child> {
  const c = startChild([path.join(import.meta.dirname, "busy-daemon.ts"), String(PORT), p.dir, p.token], { stdin: "pipe" });
  if (!(await c.waitFor(/ready/, 15_000, { stream: "stdout" }))) throw new Error("the test daemon did not start: " + c.stderr());
  return c;
}
async function block(c: Child, ms = BLOCK_MS): Promise<void> {
  const before = c.stdout().split("blocking").length; // each block says so once
  c.child.stdin?.write(`block ${ms}\n`);
  if (!(await c.waitFor(new RegExp(`(blocking[^]*){${before}}`), 15_000, { stream: "stdout", everyMs: 5 }))) throw new Error("the test daemon did not block");
}
const caught = async (p: Promise<unknown>): Promise<unknown> => { try { await p; return null; } catch (e) { return e; } };
async function timed<V>(p: Promise<V>): Promise<{ v: V; ms: number }> { const t = Date.now(); const v = await p; return { v, ms: Date.now() - t }; }

for (const auth of win ? [true] : [false, true]) {
  const how = auth ? "handshaking" : "plain";
  const p = place(auth);
  const c = await started(p);
  await block(c);
  const [conn, st, serve] = await Promise.all([daemon.connect(p.at), daemon.status(p.at), caught(daemon.assertNoDaemon(p.at))]);
  check(`${how}: connect() finds a daemon that is busy for ${BLOCK_MS / 1000}s`, conn !== null);
  check("…status() reads its answer", st?.daemon === true);
  check("…and a second daemon is refused as already running", serve instanceof Error && /already running/.test(serve.message));

  await block(c, BLOCK_MS);
  const e = await caught(daemon.stop(p.at, 300));
  check(`${how}: stop() that ran out of time says so — never "none running"`, e instanceof daemon.SilentHolderError && /did not answer within 0\.3s.*Nothing was stopped/.test(e.message));
  check("…the daemon it gave up on is still running, and stop() stops it", c.exit() === null && await daemon.stop(p.at) !== false);
  const end = await Promise.race([c.done, new Promise<null>((r) => setTimeout(r, 5000, null))]);
  check("…for real: its process ends", end !== null);
  c.kill();
  const after = await timed(daemon.stop(p.at));
  check("…and then none is running", !after.v && after.ms < 1000);

  // Killed while it is being waited for: the wait ends there, not at its limit.
  const k = await started(p);
  await block(k, 20_000);
  const waiting = timed(daemon.stop(p.at));
  const serving = caught(daemon.assertNoDaemon(p.at));
  setTimeout(() => { k.kill(); }, 500);
  const w = await waiting;
  check(`${how}: a daemon killed during the wait ends it at once, as none running`, !w.v && w.ms < 3000);
  check("…and a new daemon waiting for it may start: it is not taken for a squatter", (await serving) === null);
  await k.done;
  check("…and what the crash left behind", win || fs.existsSync(p.sock));
  const [a, b, d] = await Promise.all([timed(daemon.stop(p.at)), timed(daemon.connect(p.at)), timed(daemon.status(p.at))]);
  check("…reads as no daemon, quickly", !a.v && b.v === null && d.v === null && Math.max(a.ms, b.ms, d.ms) < 1000);
  check("…and does not keep a new one from starting", (await caught(daemon.assertNoDaemon(p.at))) === null);
}

// A process that accepts and never answers, and one that hangs up: neither is our daemon.
for (const auth of win ? [true] : [false, true]) {
  const how = auth ? "handshaking" : "plain";
  const p = place(auth);
  const got: string[] = [];
  const open = new Set<net.Socket>();
  let hangUp = false;
  const mute = net.createServer((s) => {
    open.add(s);
    s.on("error", () => { /* the client left */ });
    s.on("data", (d) => { got.push(String(d)); if (hangUp) s.destroy(); });
    if (hangUp && auth) s.destroy();
  });
  await new Promise<void>((r) => mute.listen(p.sock, () => r()));
  const stop = await timed(caught(daemon.stop(p.at, 400)));
  check(`${how}: a process that never answers is not reported as stopped, nor as none running`, stop.v instanceof daemon.SilentHolderError && stop.ms < 3000);
  const conn = await timed(daemon.connect(p.at, 400));
  check("…connect() goes on without a daemon", conn.v === null && conn.ms < 3000);
  check("…status() says it did not answer", (await caught(daemon.status(p.at, 400))) instanceof daemon.SilentHolderError);
  check("…its socket is not taken from it", (await caught(daemon.assertNoDaemon(p.at, 400))) instanceof daemon.SilentHolderError && (win || fs.existsSync(p.sock)));
  check("…and it is never sent a __shutdown", !got.join("").includes("__shutdown"));
  hangUp = true;
  const gone = await timed(daemon.stop(p.at));
  check(`${how}: a process that hangs up is no daemon, without a wait`, !gone.v && gone.ms < 1000 && !got.join("").includes("__shutdown"));
  for (const s of open) s.destroy();
  await new Promise<void>((r) => mute.close(() => r()));
}

// A daemon that shut down after it took the connection answers that it has (served-session.ts): none is running, and it is
// no error. A command that shares a bridge asks for its status all the time, also at the moment its holder ends (#489).
if (!win) {
  const p = place(false);
  const session = createServedSession({
    port: PORT, isConnected: () => true, close: () => { /* nothing held */ }, request: () => Promise.reject(new Error("nothing is sent here")),
  }, { idleMs: 0 });
  session.shutdown();
  const ended = net.createServer((s) => {
    s.on("error", () => { /* the client left */ });
    const client = session.connect((f) => { s.write(JSON.stringify(f) + "\n"); });
    s.on("data", daemon.framer((l) => { client.line(l); }));
  });
  await new Promise<void>((r) => ended.listen(p.sock, () => r()));
  const [st, quick, conn, same, serve, stop] = await Promise.all([p.at].flatMap((at) => [
    daemon.status(at), daemon.status(at, 1000), daemon.connect(at), daemon.sameToken(at, T), caught(daemon.assertNoDaemon(at)), daemon.stop(at),
  ].map((x) => x.catch((e: unknown) => String(e)))));
  check(`a daemon that has just shut down: status() is null, not an error (got ${String(st)}, ${String(quick)})`, st === null && quick === null);
  check("…connect() finds none, and which token it used cannot be told", conn === null && same === null);
  check("…a new one may start, and there is none to stop", serve === null && stop === false);
  await new Promise<void>((r) => ended.close(() => r()));
}

// The commands themselves.
{
  const p = place();
  const cfg = path.join(p.dir, "cfg");
  fs.mkdirSync(cfg, { mode: 0o700 });
  const env = bridgeEnv({ port: PORT, token: win ? p.token : T, set: { DESIGNTWIN_CONFIG_DIR: cfg, TMPDIR: p.dir, TEMP: p.dir, TMP: p.dir } });
  delete env.XDG_RUNTIME_DIR;
  const c = await started(p);
  await block(c, 4000);
  const list = await dtwin(["--list-clients", "--timeout", "1"], { env, timeoutMs: 40_000 });
  check("dtwin --list-clients goes through a busy daemon", list.status === 0 && /using the running daemon/.test(list.stderr));
  await block(c, 4000);
  const stop = await dtwin(["--stop"], { env, timeoutMs: 40_000 });
  check("dtwin --stop waits for a busy daemon, says it is waiting, and stops it", stop.status === 0 && /has not answered yet/.test(stop.stderr) && /daemon stopped\./.test(stop.stderr));
  c.kill();
  await c.done;

  const got: string[] = [];
  const mute = net.createServer((s) => { s.on("error", () => { /* left */ }); s.on("data", (d) => { got.push(String(d)); }); });
  await new Promise<void>((r) => mute.listen(p.sock, () => r()));
  // A daemon that answers until it is told to stop: seen running, so a token command must say it was not stopped.
  const p2 = place();
  const cfg2 = path.join(p2.dir, "cfg");
  fs.mkdirSync(cfg2, { mode: 0o700 });
  const T2 = win ? p2.token : T;
  fs.writeFileSync(path.join(cfg2, "bridge-token"), T2 + "\n", { mode: 0o600 });
  const env2: NodeJS.ProcessEnv = { ...env, DESIGNTWIN_CONFIG_DIR: cfg2, TMPDIR: p2.dir, TEMP: p2.dir, TMP: p2.dir };
  delete env2.FIGMA_BRIDGE_TOKEN;
  const stuck = net.createServer((s) => {
    s.setEncoding("utf8");
    s.on("error", () => { /* left */ });
    const onFrames = daemon.framer((line) => {
      if (!line.includes("__shutdown")) s.write(JSON.stringify({ ok: true, result: { daemon: true, pid: 1, port: PORT } }) + "\n");
    });
    if (!p2.at.ok || !p2.at.auth) { s.on("data", onFrames); return; }
    const hs = serverHandshake(p2.at.auth, { write: (l) => s.write(l + "\n"), sink: onFrames, fail: () => s.destroy() });
    s.on("data", hs.data);
    s.on("close", hs.stop);
  });
  await new Promise<void>((r) => stuck.listen(p2.sock, () => r()));
  const [t, st, rot] = await Promise.all([
    timed(dtwin(["--stop"], { env, timeoutMs: 40_000 })),
    dtwin(["--daemon-status"], { env, timeoutMs: 40_000 }),
    dtwin(["--rotate-token"], { env: env2, timeoutMs: 40_000 }),
  ]);
  check("dtwin --daemon-status there says it is waiting, then exits 1 without saying none is running",
    st.status === 1 && /has not answered yet/.test(st.stderr) && /did not answer within 10s/.test(st.stderr) && !/no daemon is running/.test(st.stderr));
  check("dtwin --rotate-token names a running daemon it could not stop, and still replaces the token",
    rot.status === 0 && /could not stop the daemon on port 8789 first/.test(rot.stderr) && fs.readFileSync(path.join(cfg2, "bridge-token"), "utf8").trim() !== T2);
  stuck.close();
  check("dtwin --stop facing a process that never answers exits 1, in bounded time, and says nothing was stopped",
    t.v.status === 1 && t.ms < 25_000 && /Nothing was stopped/.test(t.v.stderr) && !/no daemon is running|daemon stopped/.test(t.v.stderr) && !got.join("").includes("__shutdown"));
  mute.close();
}

fs.rmSync(base, { recursive: true, force: true });
report();

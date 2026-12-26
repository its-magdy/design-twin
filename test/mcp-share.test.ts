// Two MCP servers on one port — i.e. two Claude Code sessions in projects that both registered
// `designtwin`. The second must not die on EADDRINUSE; it must share the first one's bridge, and take
// the bridge over when that session ends.
//   bun test/mcp-share.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import type { ChildProcess } from "node:child_process";
import { DTWIN, startChild, startMcp } from "./children.ts";
import { fakePlugin } from "./fake-plugin.ts";
import * as daemon from "../bridge/src/daemon.ts";
import { addressAt } from "./bridge-settings.ts";
import { execFileSync } from "node:child_process";
import { createBridge } from "../bridge/src/server-core.ts";
import { daemonSide } from "../bridge/src/bridge-holder.ts";
import { settingsAt, tokenOf } from "./bridge-settings.ts";
import { servedBridge } from "../bridge/src/route.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";
import { check, report } from "./assert.ts";
import { setTimeout as sleep } from "node:timers/promises";

const env = { ...process.env, FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: "s".repeat(40) };
const until = async (fn: () => unknown, ms = 8000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (fn()) return true; return false; };

/** One MCP server subprocess (test/children.ts startMcp), read the way these checks read it. */
interface McpProc {
  proc: ChildProcess;
  readonly err: string;
  readonly out: string;
  /** exit code; undefined while running (null when killed by a signal) */
  readonly code: number | null | undefined;
  send(o: { id?: number; method: string; params?: object }): void;
  /** the raw reply line carrying this JSON-RPC id, if it has arrived */
  reply(id: number): string | undefined;
}

function start(procEnv: NodeJS.ProcessEnv = env): McpProc {
  const m = startMcp({ env: procEnv });
  return {
    proc: m.child,
    get err() { return m.stderr(); },
    get out() { return m.stdout(); },
    get code() { const e = m.exit(); return e ? e.code : undefined; },
    send: m.send,
    reply: m.replyLine,
  };
}

const init = { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } };

// The suite reports its own failures (report() sets the exit code); nothing awaits the IIFE.
void (async () => {
  const a = start();
  check("first server opens the bridge itself", await until(() => /Bridge listening on ws:\/\/localhost:8789/.test(a.err)));
  await until(() => /daemon listening/.test(a.err));
  const b = start();
  check("second server shares it instead of exiting on EADDRINUSE", await until(() => /Sharing the bridge already running/.test(b.err)) && b.code === undefined);
  b.send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  await until(() => b.reply(1));
  b.send({ method: "notifications/initialized" });
  b.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
  check("a tool call through the shared bridge answers", await until(() => b.reply(2)) && /Nothing connected/.test(b.reply(2) ?? ""));
  // `dtwin doctor --wait` while an MCP server holds the bridge (#404): it asked once and failed at once. The plugin
  // dials only when doctor says it is waiting, so nothing here depends on how long doctor takes to start.
  const docDir = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-share-doctor-"));
  const doc = startChild([DTWIN, "doctor", "--wait", "120"], { cwd: docDir, env });
  check("doctor --wait says it waits on the running bridge", await doc.waitFor(/waiting up to 120s .* to connect to the daemon/, 20_000, { stream: "stdout" }));
  const plugin = fakePlugin(8789, { token: env.FIGMA_BRIDGE_TOKEN, hello: { instanceId: "fig-1", file: "Sample App", pluginVersion: BRIDGE_VERSION } });
  await plugin.opened;
  check("…and ends when a plugin joins, naming its file, long before the limit",
    await until(() => doc.exit(), 30_000) && /^✓ Figma plugin: connected \(through the daemon\): Sample App/m.test(doc.stdout()));
  check(`…with exit 0 (got ${doc.exit()?.code}: ${doc.stdout().split("\n").filter((l) => l.startsWith("✗")).join(" | ")})`, doc.exit()?.code === 0);
  doc.kill();
  plugin.stop();
  b.send({ id: 4, method: "tools/call", params: { name: "figma_status", arguments: {} } });
  check("…leaving both sessions as they were", await until(() => b.reply(4)) && /"result":/.test(b.reply(4) ?? "") && !/"isError":true/.test(b.reply(4) ?? "") && a.code === undefined && b.code === undefined);
  fs.rmSync(docDir, { recursive: true, force: true });

  a.proc.kill();
  await until(() => a.code !== undefined || a.proc.killed);
  await sleep(500);
  b.send({ id: 3, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
  check("when the first session ends, the second takes the bridge over", await until(() => b.reply(3)) && !/"isError":true/.test(b.reply(3) ?? "") && /Bridge|daemon listening/.test(b.err.split("Sharing")[1] || ""));
  b.proc.kill();
  await until(() => b.code !== undefined);
  await sleep(300);

  // Two sessions started at the same moment (#290): one holds the port, the other shares it. Both answer.
  const pair = [start(), start()];
  for (const s of pair) {
    s.send(init);
    s.send({ method: "notifications/initialized" });
    s.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
  }
  const pairUp = await until(() => pair.every((s) => s.reply(2)), 20_000);
  check("two sessions started together both answer their first call",
    pairUp && pair.every((s) => /Nothing connected/.test(s.reply(2) ?? "") && !/"isError":true/.test(s.reply(2) ?? "")));
  check("…one with the bridge, the other sharing it, and neither says the port is in use",
    pair.filter((s) => /Bridge listening on/.test(s.err)).length === 1 && pair.filter((s) => /Sharing the bridge already running/.test(s.err)).length === 1 &&
    pair.every((s) => !/already in use/.test(s.err)));
  for (const s of pair) s.proc.kill();
  await until(() => pair.every((s) => s.code !== undefined));
  await sleep(300);

  // The same moment, held open: the port is taken, and its socket comes up only once the session has found it held.
  const early = settingsAt(8789, { token: tokenOf(env.FIGMA_BRIDGE_TOKEN) });
  const first = createBridge(early);
  await first.listening;
  const late = start();
  late.send(init);
  late.send({ method: "notifications/initialized" });
  late.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
  check("a session that finds the port held and no socket yet says it is looking again", await until(() => /looking again/.test(late.err) || late.reply(2)) && !late.reply(2));
  const h = await daemonSide(early).serve(servedBridge(first, () => first.close()), { idleMs: 0, signals: false, log: () => {} });
  check("…and shares the bridge once its socket is up", await until(() => late.reply(2)) && !/"isError":true/.test(late.reply(2) ?? "") && /Sharing the bridge already running/.test(late.err));
  late.proc.kill();
  await until(() => late.code !== undefined);
  h.shutdown();
  await sleep(300);

  // macOS: a daemon under the user's own temp directory, a session started without TMPDIR (many MCP clients pass only a
  // few variables on). It looked under /tmp, found nothing, and could not take the port either.
  if (process.platform === "darwin") {
    const own = execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).trim();
    const plain: NodeJS.ProcessEnv = { ...env };
    for (const k of ["TMPDIR", "TMP", "TEMP", "XDG_RUNTIME_DIR"]) delete plain[k];
    const dm = startChild([DTWIN, "serve"], { env: { ...plain, TMPDIR: own } });
    await dm.waitFor(/daemon listening/, 20_000, { stream: "stderr" });
    const n = start(plain);
    n.send(init);
    n.send({ method: "notifications/initialized" });
    n.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
    check("macOS: a session started without TMPDIR finds the daemon a terminal started",
      await until(() => n.reply(2)) && !/"isError":true/.test(n.reply(2) ?? "") && /Sharing the bridge already running/.test(n.err));
    n.proc.kill();
    dm.kill();
    await until(() => n.code !== undefined && dm.exit());
    await sleep(300);
  }

  // Concurrent first calls. holder() resolves once, not per call: otherwise main()'s startup resolution and two
  // tool calls sent in the same stdin write would each see no daemon and each call createBridge(), and the
  // second bind would hit EADDRINUSE. To hold that window open deterministically, a MUTE listener sits on
  // the daemon socket path: it accepts and never answers, so every daemon probe waits out its 10s
  // limit — long enough for all three resolutions to be in flight at once. A second bind would hit EADDRINUSE and
  // fail its tool call; the holder's token commit ("auth: using FIGMA_BRIDGE_TOKEN") runs once, before its first bind.
  // The spawned servers inherit this env, so they resolve the same address: on Windows a pipe named from the
  // token, which is the CHILDREN's (env above) — not whatever this process would resolve on its own.
  const sock = daemon.sockPath(addressAt(8789, env.FIGMA_BRIDGE_TOKEN));
  try { fs.unlinkSync(sock); } catch { /* none left over (and a pipe has no file) */ }
  const mute = net.createServer(() => { /* accept, never reply */ });
  await new Promise<void>((r) => mute.listen(sock, () => r()));
  const c = start();
  c.proc.stdin?.write([init, { method: "notifications/initialized" },
    { id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } },
    { id: 3, method: "tools/call", params: { name: "figma_status", arguments: {} } }]
    .map((o) => JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n").join(""));
  const both = await until(() => c.reply(2) && c.reply(3), 25_000);
  check("two concurrent tool calls both answer, neither as an error", both && !/"isError":true/.test((c.reply(2) ?? "") + (c.reply(3) ?? "")));
  check("…from ONE bridge (a second bind would have failed its call on the held port), the token committed once, and the process still up",
    (c.err.match(/auth: using FIGMA_BRIDGE_TOKEN/g) || []).length === 1 && c.code === undefined);
  c.proc.kill();
  await until(() => c.code !== undefined);
  mute.close();
  try { fs.unlinkSync(sock); } catch { /* the MCP server's own daemon may have replaced/removed it */ }
  await sleep(300);

  // A socket directory that is not private to this user (here: 0777, under the server's own TMPDIR)
  // is no daemon: the server holds the bridge itself, its tools work, and the refusal reaches stderr
  // once — never stdout, which is the JSON-RPC channel.
  const uid = process.getuid?.();
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-share-"));
  if (uid !== undefined) {
    const squatted = path.join(tmpBase, "squatted");
    fs.mkdirSync(path.join(squatted, `designtwin-${uid}`), { recursive: true });
    fs.chmodSync(path.join(squatted, `designtwin-${uid}`), 0o777);
    const rEnv: NodeJS.ProcessEnv = { ...env, TMPDIR: squatted };
    delete rEnv.XDG_RUNTIME_DIR;
    const r = start(rEnv);
    r.send(init);
    await until(() => r.reply(1));
    r.send({ method: "notifications/initialized" });
    r.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
    r.send({ id: 3, method: "tools/call", params: { name: "figma_status", arguments: {} } });
    const answered = await until(() => r.reply(2) && r.reply(3));
    check("a refused socket directory: the MCP tools still answer, not as errors",
      answered && !/"isError":true/.test((r.reply(2) ?? "") + (r.reply(3) ?? "")) && r.code === undefined);
    check("…the refusal is on stderr once, and stdout carries only JSON-RPC",
      (r.err.match(/Going on without a daemon/g) ?? []).length === 1 &&
      r.out.split("\n").filter((l) => l.trim()).every((l) => { try { JSON.parse(l) as unknown; return true; } catch { return false; } }));
    r.proc.kill();
    await until(() => r.code !== undefined);
    await sleep(300);
  }

  // A port held by something that is NOT a dtwin daemon (no socket to share through): the MCP server
  // must not process.exit(1) inside createBridge. It must stay up and report the held port per call.
  const squatter = net.createServer();
  await new Promise<void>((r) => squatter.listen(8789, "127.0.0.1", () => r()));
  const d = start();
  d.send(init);
  await until(() => d.reply(1));
  d.send({ method: "notifications/initialized" });
  const asked = performance.now();
  d.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
  check("a held port is a TOOL error naming the port, not a dead MCP server",
    await until(() => d.reply(2)) && /"isError":true/.test(d.reply(2) ?? "") && /already in use/.test(d.reply(2) ?? "") && d.code === undefined);
  // 3 s of looking for a session that is just starting (SHARE_WAIT_MS), and no more.
  check(`…within the short wait (${Math.round(performance.now() - asked)} ms)`, performance.now() - asked < 7000);
  if (uid !== undefined) {
    check("…saying where it looked for a daemon and that TMPDIR decides it",
      /looks for a running daemon only at [^ ]*designtwin-8789\.sock/.test(d.reply(2) ?? "") && /different TMPDIR or XDG_RUNTIME_DIR listens somewhere else/.test(d.reply(2) ?? ""));
  }
  d.proc.kill();
  await until(() => d.code !== undefined);
  // The same held port with a socket of ours at the location an earlier build's daemon used
  // (<tmpdir>/designtwin-<port>.sock): the error names it and how to stop it.
  if (uid !== undefined) {
    const oldBase = path.join(tmpBase, "old");
    fs.mkdirSync(oldBase);
    const oldDaemon = net.createServer(() => { /* accept, never reply */ });
    await new Promise<void>((r) => oldDaemon.listen(path.join(oldBase, "designtwin-8789.sock"), () => r()));
    const oEnv: NodeJS.ProcessEnv = { ...env, TMPDIR: oldBase };
    delete oEnv.XDG_RUNTIME_DIR;
    const o = start(oEnv);
    o.send(init);
    await until(() => o.reply(1));
    o.send({ method: "notifications/initialized" });
    o.send({ id: 2, method: "tools/call", params: { name: "figma_list_clients", arguments: {} } });
    check("a held port with an earlier build's daemon socket names it and `dtwin --stop`",
      await until(() => o.reply(2)) && /earlier version may be holding it \(socket [^)]*designtwin-8789\.sock\)/.test(o.reply(2) ?? "") && /dtwin --stop/.test(o.reply(2) ?? ""));
    o.proc.kill();
    await until(() => o.code !== undefined);
    oldDaemon.close();
  }
  fs.rmSync(tmpBase, { recursive: true, force: true });
  // Not awaited: close() waits for every connection to end, and a regression must fail, not hang.
  // report() exits the process.
  squatter.close();
  report();
})();

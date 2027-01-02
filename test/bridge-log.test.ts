// What the bridge writes to its log (#487): a line is there when it says something new, and not again until that changes.
// A real reconnect, another file, a rename, another plugin version and a window that left and came back are all new.
//   bun test/bridge-log.test.ts
// A real bridge on a free port and the real plugin handshake, in process; the daemon part looks at a socket in a
// private temp folder. Nothing here comes near ports 8787-8789.
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { check, report } from "./assert.ts";
import { settingsAt, addressAt } from "./bridge-settings.ts";
import { fakePlugin } from "./fake-plugin.ts";
import { must } from "./fixtures.ts";

const posix = process.platform !== "win32";
const BASE = fs.mkdtempSync(path.join(posix ? "/tmp" : os.tmpdir(), "dt-bl-"));
for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = BASE;
delete process.env.XDG_RUNTIME_DIR;
delete process.env.FIGMA_BRIDGE_TOKEN_FILE;
process.env.DESIGNTWIN_CONFIG_DIR = path.join(BASE, "config");
const TOKEN = "bridge-log-token";
process.env.FIGMA_BRIDGE_TOKEN = TOKEN;

const { createBridge } = await import("../bridge/src/server-core.ts");
const daemon = await import("../bridge/src/daemon.ts");
const { BRIDGE_VERSION } = await import("../bridge/src/staleness.ts");
const { onceLog } = await import("../bridge/src/once-log.ts");

let log: string[] = [];
console.error = (m: string) => { log.push(m); };
/** The matching lines written since `log` was last emptied. */
const lines = (re: RegExp): string[] => log.filter((x) => re.test(x));
const until = async (fn: () => boolean, ms = 4000): Promise<boolean> => { for (const t0 = performance.now(); performance.now() - t0 < ms; await sleep(5)) if (fn()) return true; return fn(); };

console.log("\na plugin from before 0.4.0, which sends the token itself:");
{
  // It redials every 15 s for as long as it is open, and a process can hold one bridge after another.
  for (const token of [TOKEN, "a-stale-token"]) {
    const bridge = createBridge(settingsAt(0), { settleMs: 0 });
    const port = must(bridge.boundPort(), "port");
    for (const how of [{ legacyUrlToken: true }, { sendsToken: true }]) for (let i = 0; i < 2; i++) await fakePlugin(port, { token, ...how }).opened.catch(() => {});
    bridge.close();
  }
  const said = lines(/older than 0\.4\.0/);
  check("is said once per process, whatever its token", said.length === 1 && log.length === 1);
  check("…that it was refused, that the token is not what is wrong, and what to do", /^\[bridge\] A Design Twin plugin older than 0\.4\.0 .* was refused/.test(said[0] ?? "")
    && /pasting the token again does not help/.test(said[0] ?? "") && /reopen the plugin in Figma/i.test(said[0] ?? "") && /`dtwin plugin status`.*`dtwin plugin update`/.test(said[0] ?? ""));
  const print = (t: string): string => createHash("sha256").update(t).digest("hex").slice(0, 8);
  check("…with no token in it, nor its fingerprint", [TOKEN, "a-stale-token"].every((t) => !log.join().includes(t) && !log.join().includes(print(t))));
  log = [];
}

console.log("\nwhat a window says about itself:");
{
  const bridge = createBridge(settingsAt(0), { settleMs: 0 });
  await until(() => bridge.boundPort() !== null);
  const port = must(bridge.boundPort(), "port");
  const connect = async (file: string, pluginVersion: string | undefined = BRIDGE_VERSION ?? "0") => {
    const p = fakePlugin(port, { token: TOKEN, hello: { instanceId: "i-" + file, file, page: "Home", pluginVersion } });
    await p.opened;
    const hello = async (h: { file?: string; page?: string; pluginVersion?: string; fileKey?: string }): Promise<void> => {
      p.send({ type: "hello", instanceId: "i-" + file, file, page: "Home", pluginVersion, ...h });
      // The bridge has read it once it lists the page.
      await until(() => bridge.listClients().some((c) => c.file === (h.file ?? file) && c.page === (h.page ?? "Home") && c.pluginVersion === (h.pluginVersion ?? pluginVersion)));
      await sleep(10);
    };
    await until(() => bridge.listClients().some((c) => c.file === file));
    return { p, hello, end: async () => { const n = bridge.listClients().length; p.stop(); await until(() => bridge.listClients().length === n - 1); } };
  };

  const a = await connect("App");
  for (const page of ["Forms", "Icons", "Forms", "Home"]) await a.hello({ page });
  check("walking through the pages writes the file's line once", lines(/identified: "App"/).length === 1);
  check("…and the pages are still known to the bridge", bridge.listClients()[0]?.page === "Home");
  const b = await connect("Library");
  check("another file is said", lines(/identified: "Library"/).length === 1 && lines(/identified/).length === 2);
  await a.hello({ file: "App v2" });
  check("a rename is said", lines(/identified: "App v2"/).length === 1);
  await a.hello({ file: "App" });
  check("…and the name put back", lines(/identified: "App"/).length === 2);
  await a.hello({ fileKey: "KEY" });
  check("a file key that was not there before is said", lines(/identified: "App" \[fileKey KEY\]/).length === 1);
  await b.end();
  log = [];
  const b2 = await connect("Library");
  check("a window that left and came back is said, as connected and by name", lines(/plugin connected/).length === 1 && lines(/identified: "Library"/).length === 1);
  await b2.end();

  log = [];
  const old = await connect("Old", "0.0.1");
  for (const page of ["Forms", "Icons"]) await old.hello({ page });
  const NOTE = /"Old": plugin v0\.0\.1 is older than this .* bridge — reload the plugin in Figma/;
  check("an out-of-date plugin's update note is one line, with the file it is about", lines(NOTE).length === 1 && lines(/is older than/).length === 1);
  const old2 = await connect("Old too", "0.0.1");
  check("…another file's is its own", lines(/"Old too": plugin v0\.0\.1 is older/).length === 1);
  await old2.end();
  await old.end();
  const back = await connect("Old", "0.0.1");
  check("a reconnect with the same plugin is said, without the note again", lines(/identified: "Old" /).length === 2 && lines(NOTE).length === 1);
  await back.hello({ pluginVersion: "0.0.2" });
  check("another out-of-date version is said, note included", lines(/identified: "Old" .*\[plugin v0\.0\.2\]/).length === 1 && lines(/"Old": plugin v0\.0\.2 is older/).length === 1);
  await back.hello({ pluginVersion: BRIDGE_VERSION ?? "0" });
  await back.hello({ pluginVersion: "0.0.2" });
  check("…and again when it was up to date in between", lines(/"Old": plugin v0\.0\.2 is older/).length === 2);
  await back.end();
  await a.end();
  bridge.close();
}

console.log("\na process that holds the socket and does not answer:");
if (posix) {
  log = [];
  const at = addressAt(8787, TOKEN);
  const sock = daemon.sockPath(at);
  fs.mkdirSync(path.dirname(sock), { recursive: true, mode: 0o700 });
  const open = new Set<net.Socket>();
  const mute = net.createServer((c) => { open.add(c); c.on("error", () => {}); });
  await new Promise<void>((r) => { mute.listen(sock, r); });
  for (let i = 0; i < 3; i++) await daemon.connect(at, 60);
  check("three calls that find it silent write one line", lines(/did not answer within .*Going on without a daemon/).length === 1);
  for (const c of open) c.destroy();
  await new Promise<void>((r) => { mute.close(() => r()); });
  const served = await daemon.serve({ port: 8787, isConnected: () => false, close() {}, listClients: () => [], request: () => Promise.reject(new Error("no plugin")) }, at, { idleMs: 0, signals: false });
  check("a daemon there that answers is used", (await daemon.connect(at, 2000)) !== null);
  served.shutdown();
  await until(() => !fs.existsSync(sock));
  const again = net.createServer((c) => { open.add(c); c.on("error", () => {}); });
  await new Promise<void>((r) => { again.listen(sock, r); });
  await daemon.connect(at, 60);
  check("…and one that is silent after that is news", lines(/Going on without a daemon/).length === 2);
  for (const c of open) c.destroy();
  again.close();
}

console.log("\nonce-log.ts:");
{
  const said: string[] = [];
  const o = onceLog((l) => said.push(l));
  o.say("a", "1"); o.say("a", "1"); o.say("b", "1"); o.say("a", "2"); o.say("a", "1"); o.over("a"); o.say("a", "1");
  check("a line once per topic, again when it changed, and again after it was over", said.join() === "1,1,2,1,1");
}

fs.rmSync(BASE, { recursive: true, force: true });
report();

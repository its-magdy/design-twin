// doctor.run() over a fake observer (bridge-observer.ts): every branch of the bridge part of the report — a bad port,
// a daemon with or without a plugin (and one too old to report versions), a port held by something else, no token
// yet, and the observer's own probe bridge (connected, several files, a wrong token, nobody, could not open) — with
// no socket, no port and no daemon. The real observer's probes are checked against real sockets in bridge.test.ts.
//   bun test/doctor-run.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { clientRow, malformed } from "./fixtures.ts";
import * as doctor from "../bridge/src/doctor.ts";
import type { Check, Report } from "../bridge/src/doctor.ts";
import { awaitDaemonPlugin } from "../bridge/src/bridge-observer.ts";
import type { BridgeObserver, DaemonWait, Holding, OwnView, PortProbe } from "../bridge/src/bridge-observer.ts";
import { readSettings } from "../bridge/src/settings.ts";
import type { BridgeSettings, SettingsResult } from "../bridge/src/settings.ts";
import { fingerprint } from "../bridge/src/token-store.ts";
import type { TokenStatus } from "../bridge/src/token-store.ts";
import type { DaemonStatusView } from "../bridge/src/daemon.ts";
import type { ClientRow } from "../bridge/src/server-core.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";
import { fakeClock } from "./fake-clock.ts";
import { PLUGIN_MENU } from "../bridge/src/hints.ts";

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-doctor-run-"));
// Inside the user profile: on Windows a token file outside it demotes the daemon check (doctor sharedTokenNote).
const TOKEN_FILE = path.join(os.homedir(), ".config", "design-twin", "bridge-token");
const settings = (source: "file" | "ephemeral" = "file"): BridgeSettings => ({
  port: 8787,
  token: { ok: true, resolved: { token: "t", source, path: TOKEN_FILE, created: false } },
  maxPayload: { mb: 128, bytes: 128 * 1024 * 1024 },
  idleMs: 0,
  idleRaw: undefined,
  ephemeralPort: false,
});
const tokS: TokenStatus = { path: TOKEN_FILE, stored: true, envSet: false, tokenFile: null, tokenFileSetting: null, activeSource: "file", fingerprint: "abcd1234", loosePerms: false, shadowed: false, next: null };

/** A fake observer that says `holding`, `own` when watched and `daemon` when a daemon is waited on — recording what it was asked. */
function fake(holding: Holding, own: OwnView = { via: "own", clients: [], badToken: null, expected: "ffff0000" }, daemon: DaemonWait = { status: { daemon: true, pluginConnected: false, clients: [], ...(BRIDGE_VERSION ? { version: BRIDGE_VERSION } : {}) } }) {
  const calls = { factory: [] as BridgeSettings[], holder: 0, watch: [] as number[], awaitDaemon: [] as number[], onWait: [] as string[] };
  const observer = (s: BridgeSettings): BridgeObserver => {
    calls.factory.push(s);
    return {
      holder: async () => { calls.holder++; return holding; },
      watch: async (ms) => { calls.watch.push(ms); return own; },
      awaitDaemon: async (ms) => { calls.awaitDaemon.push(ms); return daemon; },
    };
  };
  return { observer, calls };
}

async function runWith(o: { settings?: SettingsResult; holding?: Holding; own?: OwnView; daemon?: DaemonWait; waitSec?: number | null; token?: TokenStatus; env?: NodeJS.ProcessEnv }): Promise<{ r: Report; calls: ReturnType<typeof fake>["calls"]; plugin: Check | undefined; byId: (id: string) => Check | undefined }> {
  const f = fake(o.holding ?? { via: "free", port: { free: true }, refused: null }, o.own, o.daemon);
  const r = await doctor.run({
    cwd, ...(o.waitSec === null ? {} : { waitSec: o.waitSec ?? 7 }), settings: o.settings ?? { ok: true, settings: settings() }, observer: f.observer,
    token: o.token ?? tokS, env: o.env ?? {}, onWait: (s, on) => f.calls.onWait.push(`${on} ${s}`),
  });
  const byId = (id: string) => r.checks.find((c) => c.id === id);
  return { r, calls: f.calls, plugin: byId("plugin"), byId };
}

const daemonAt = (over: Partial<DaemonStatusView>): Holding => ({ via: "daemon", status: { daemon: true, pid: 77, port: 8787, ...(BRIDGE_VERSION ? { version: BRIDGE_VERSION } : {}), ...over }, port: { free: false, holder: "websocket" }, refused: null });
const current = (file: string, connId = "c1"): ClientRow => clientRow({ connId, file, identified: true, pluginVersion: BRIDGE_VERSION });

console.log("\ndoctor.run — a port setting no plugin can reach:");
{
  const { r, calls, plugin, byId } = await runWith({ settings: { ok: false, problem: "bad port" }, env: { FIGMA_BRIDGE_PORT: "9999" } });
  check("the port check fails, naming the value", byId("port")?.status === "fail" && /9999/.test(byId("port")?.detail ?? ""));
  check("the plugin check is skipped, so the report is not ok", plugin?.skipped === true && r.ok === false);
  check("the observer is never made or asked", calls.factory.length === 0 && calls.holder === 0 && calls.watch.length === 0);
}

console.log("\ndoctor.run — a daemon holds the bridge:");
{
  const s = settings();
  const f = fake(daemonAt({ pluginConnected: true, clients: [current("App")] }));
  const r = await doctor.run({ cwd, waitSec: 7, settings: { ok: true, settings: s }, observer: f.observer, token: tokS, env: {} });
  const plugin = r.checks.find((c) => c.id === "plugin");
  check("the observer gets the settings run() was given, and is asked once", f.calls.factory.length === 1 && f.calls.factory[0] === s && f.calls.holder === 1);
  check("its view is the answer: connected through the daemon, ok, no probe bridge", plugin?.status === "ok" && /through the daemon/.test(plugin.detail) && f.calls.watch.length === 0);
  check("the daemon and port checks say the daemon holds it", r.checks.find((c) => c.id === "daemon")?.status === "ok" && /held by the dtwin daemon \(pid 77\)/.test(r.checks.find((c) => c.id === "port")?.detail ?? ""));
}
{
  // A daemon whose own rows predate version reporting (no pluginVersion KEY at all): the daemon is stale, a warn.
  const old = malformed<ClientRow>({ connId: "c1", file: "Old Daemon File", identified: true });
  const { plugin } = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [old] }) });
  check("a daemon-relayed row with no pluginVersion key demotes the plugin check to a warn naming the daemon restart",
    plugin?.status === "warn" && /dtwin serve/.test(plugin.next ?? ""));
}
{
  const { plugin } = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [current("App"), current("Library", "c2")] }) });
  check("two files through the daemon: still ok, saying commands must pick one", plugin?.status === "ok" && /2 files/.test(plugin.detail) && /--client/.test(plugin.next ?? ""));
}
{
  const { plugin } = await runWith({ holding: daemonAt({ pluginConnected: false, clients: [] }) });
  check("a daemon with no plugin: a failure naming the plugin step and the token paste",
    plugin?.status === "fail" && (plugin.next ?? "").includes(PLUGIN_MENU) && /--show-token/.test(plugin.next ?? ""));
}
{
  const shadowed: TokenStatus = { ...tokS, envSet: true, activeSource: "env", shadowed: true };
  const { byId } = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [current("App")] }), token: shadowed });
  check("a shadowed token through a daemon proves nothing: could not be checked", byId("token")?.status === "warn" && /could not be checked/.test(byId("token")?.detail ?? ""));
}

// The daemon (or MCP server) that was running when dtwin was updated: a 0.3.1 one answers its status with no version at all.
console.log("\ndoctor.run — the bridge is held by a dtwin of another version:");
{
  const { version: _mine, ...unversioned } = (daemonAt({ pluginConnected: true, clients: [current("App")] }) as { status: DaemonStatusView }).status;
  const old = await runWith({ holding: { via: "daemon", status: unversioned, port: { free: false, holder: "websocket" }, refused: null } });
  const d = old.byId("daemon");
  check(`one older than 0.4.0 (no version in its status): a ✗ on the Daemon line that names it and the stop command (${JSON.stringify(d)})`,
    old.r.ok === false && d?.status === "fail" && d.detail.startsWith("an older dtwin (from before 0.4.0, pid 77) is still running and holds the bridge on port 8787")
    && d.detail.includes(`this one is v${BRIDGE_VERSION}`) && (d.next ?? "").startsWith("Stop the older one: `dtwin --stop`, then run this again.") && /quit and reopen it too$/.test(d.next ?? ""));
  const newer = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [current("App")], version: "99.0.0" }) });
  check("a newer one: a ✗ too, saying to update this dtwin",
    newer.r.ok === false && newer.byId("daemon")?.status === "fail" && /^a newer dtwin \(v99\.0\.0, pid 77\)/.test(newer.byId("daemon")?.detail ?? "") && /^Update this one \(bun add -g @design-twin\/dtwin@latest, or brew upgrade dtwin\)/.test(newer.byId("daemon")?.next ?? ""));
  const same = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [current("App")] }) });
  check("the same version: the Daemon line is ✓ as before", same.byId("daemon")?.status === "ok" && /^running \(pid 77, port 8787\)/.test(same.byId("daemon")?.detail ?? ""));
}

console.log("\ndoctor.run — --wait while a daemon holds the bridge (#404):");
{
  const none = daemonAt({ pluginConnected: false, clients: [] });
  const joined: DaemonWait = { status: { daemon: true, pid: 77, port: 8787, pluginConnected: true, clients: [current("App")], ...(BRIDGE_VERSION ? { version: BRIDGE_VERSION } : {}) } };
  const came = await runWith({ holding: none, daemon: joined });
  check("no plugin yet: waits --wait seconds on the daemon, never on a bridge of its own, saying so first",
    came.calls.awaitDaemon.join() === "7000" && came.calls.watch.length === 0 && came.calls.onWait.join() === "daemon 7");
  check("a plugin that joins meanwhile: ok, and the report's daemon check names it too",
    came.plugin?.status === "ok" && /through the daemon\): App/.test(came.plugin.detail) && came.r.checks.filter((c) => c.id === "daemon").length === 1 && /plugin connected: App/.test(came.byId("daemon")?.detail ?? ""));
  const nobody = await runWith({ holding: none });
  check("nobody in time: a failure (exit 1) naming the limit", nobody.r.ok === false && nobody.plugin?.status === "fail" && /within 7s/.test(nobody.plugin.detail) && (nobody.plugin.next ?? "").includes(PLUGIN_MENU));
  const stopped = await runWith({ holding: none, daemon: { status: null, port: { free: true } } });
  check("the daemon stopped meanwhile: a failure saying that", stopped.r.ok === false && /daemon stopped while/.test(stopped.plugin?.detail ?? "") && /run doctor again/.test(stopped.plugin?.next ?? ""));
  check("…and the daemon and port checks say it too, once each", /none running/.test(stopped.byId("daemon")?.detail ?? "") && /is free/.test(stopped.byId("port")?.detail ?? "")
    && stopped.r.checks.filter((c) => c.id === "daemon" || c.id === "port").length === 2);
  const taken = await runWith({ holding: none, daemon: { status: null, port: { free: false, holder: "http", detail: "an HTTP server, answered 200" } } });
  check("…and another program took its port: said", taken.plugin?.status === "fail" && /another program took its port .*answered 200/.test(taken.plugin.detail) && taken.byId("port")?.status === "fail");
  const mute = await runWith({ holding: none, daemon: { status: null, port: { free: false, holder: "unknown" } } });
  check("a daemon that no longer answers: a failure saying that", mute.plugin?.status === "fail" && /within 7s, and the daemon no longer answers/.test(mute.plugin.detail)
    && /no longer answers/.test(mute.byId("daemon")?.detail ?? "") && /still held/.test(mute.byId("port")?.detail ?? "") && !/pulls route through it/.test(JSON.stringify(mute.r)));
  const already = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [current("App")] }) });
  check("a plugin already there: no wait", already.plugin?.status === "ok" && already.calls.awaitDaemon.length === 0 && already.calls.onWait.length === 0);
  for (const waitSec of [null, 0]) {
    const now = await runWith({ holding: none, waitSec });
    check(`${waitSec === null ? "without --wait" : "--wait 0"}: the daemon's first answer is the answer`, now.plugin?.status === "fail" && /no plugin is connected to it/.test(now.plugin.detail) && now.calls.awaitDaemon.length === 0 && now.calls.onWait.length === 0);
  }
  const own = await runWith({ waitSec: null });
  check("without --wait and without a daemon: still 10 s on its own bridge", own.calls.watch.join() === "10000" && own.calls.onWait.join() === "own 10");
}

console.log("\nawaitDaemonPlugin — the wait itself, on a fake clock:");
{
  type St = DaemonStatusView | null;
  const st = (...clients: ClientRow[]): St => ({ daemon: true, pluginConnected: clients.length > 0, clients });
  const unnamed = clientRow({ connId: "c1", identified: false });
  const FREE: PortProbe = { free: true }, WS: PortProbe = { free: false, holder: "websocket" }, HTTP: PortProbe = { free: false, holder: "http" };
  /** Runs the wait with the daemon answering `at(ms)`; `hang`: a null answer takes its whole budget. */
  const wait = async (waitMs: number, at: (ms: number) => St, port: PortProbe = WS, hang = false) => {
    const clock = fakeClock();
    const asked: number[] = [];
    let live = 0, most = 0;
    let out: DaemonWait | undefined;
    void awaitDaemonPlugin({
      status: async (budget) => {
        asked.push(clock.now());
        most = Math.max(most, ++live);
        const a = at(clock.now());
        if (!a && hang) await new Promise<void>((r) => { clock.after(budget, r); });
        live--;
        return a;
      },
      port: async () => port,
    }, waitMs, clock).then((w) => { out = w; });
    for (let i = 0; !out && i < 4000; i++) {
      for (let k = 0; k < 20; k++) await Promise.resolve();
      if (!out) clock.advance(50);
    }
    return { out, took: clock.now(), asked, most };
  };
  const on = (w: DaemonWait | undefined): string => (w === undefined ? "never ended" : w.status ? (w.status.pluginConnected ? "connected" : "nobody") : "lost");

  const during = await wait(60_000, (t) => (t >= 5000 ? st(current("App")) : st()));
  check("a plugin that joins ends the wait at the next question", on(during.out) === "connected" && during.took >= 5000 && during.took <= 6100);
  const never = await wait(20_000, () => st());
  check("nobody: ends at its limit", on(never.out) === "nobody" && never.took >= 20_000 && never.took <= 20_100);
  check("…having asked about once a second, one question at a time", never.asked.length <= 21 && never.asked.length >= 19 && never.most === 1);
  const short = await wait(300, () => st());
  check("a wait shorter than the interval keeps its limit, and still asks at the end", on(short.out) === "nobody" && short.took <= 400 && short.asked.length === 1);

  const late = await wait(20_000, (t) => (t < 3000 ? st() : t < 4000 ? st(unnamed) : st(current("App"))));
  check("a plugin that has not named its file yet is given a moment to", late.out?.status?.clients?.[0]?.file === "App" && late.took < 5000);
  const old = await wait(20_000, (t) => (t < 3000 ? st() : st(unnamed)));
  check("…but one that never does is still connected", on(old.out) === "connected" && old.took <= 5500);
  const left = await wait(10_000, (t) => (t >= 3000 && t < 4000 ? st(unnamed) : st()));
  check("…and one that leaves again puts the wait back to its own limit", on(left.out) === "nobody" && left.took >= 10_000 && left.took <= 10_100);

  const gone = await wait(60_000, (t) => (t < 3000 ? st() : null), FREE);
  check("the daemon stopped, port free: ends soon after, not at the limit", on(gone.out) === "lost" && gone.took < 6000);
  const http = await wait(60_000, (t) => (t < 3000 ? st() : null), HTTP);
  check("another program on the port: the same", on(http.out) === "lost" && http.took < 6000);
  const over = await wait(60_000, (t) => (t >= 3000 && t < 4000 ? null : t < 9000 ? st() : st(current("App"))), FREE);
  check("one missed answer (another session takes the bridge over): keeps waiting", on(over.out) === "connected" && over.took >= 9000);
  const busy = await wait(60_000, (t) => (t < 9000 ? null : st(current("App"))), WS);
  check("a daemon too busy to answer, still on the port: keeps waiting", on(busy.out) === "connected");
  const hung = await wait(20_000, () => null, { free: false, holder: "unknown" }, true);
  check("a daemon that hangs: ends at most about a second past the limit", on(hung.out) === "lost" && hung.took >= 20_000 && hung.took <= 21_100 && hung.most === 1);
}

console.log("\ndoctor.run — the port is held by something else:");
{
  const silent = "the process that holds /s.sock did not answer within 10s.";
  const { byId } = await runWith({ holding: { heldBy: "unknown", detail: "no HTTP answer", port: { free: false, holder: "unknown", detail: "no HTTP answer" }, refused: null, silent } });
  check("a daemon too busy to answer is not reported as none running", byId("daemon")?.status === "warn" && byId("daemon")?.detail === silent);
  check("…nor the port it holds as another program's to stop", byId("port")?.status === "warn" && /by the process on the daemon socket or by another/.test(byId("port")?.detail ?? ""));
}
{
  const { plugin, byId, calls } = await runWith({ holding: { heldBy: "websocket", port: { free: false, holder: "websocket" }, refused: null } });
  check("a WebSocket holder: skipped, pointing at figma_status, and never probed", plugin?.skipped === true && /figma_status/.test(plugin.next ?? "") && calls.watch.length === 0);
  check("…and the port check is a note", byId("port")?.status === "warn");
}
{
  const { plugin, byId } = await runWith({ holding: { heldBy: "http", detail: "an HTTP server, answered 200", port: { free: false, holder: "http", detail: "an HTTP server, answered 200" }, refused: null } });
  check("an HTTP holder: skipped with no figma_status step, and the port check fails", plugin?.skipped === true && plugin.next === undefined && byId("port")?.status === "fail");
}

console.log("\ndoctor.run — a refused daemon socket location:");
{
  const { byId } = await runWith({ holding: { via: "free", port: { free: true }, refused: "the socket directory /x is not private" } });
  check("the daemon check fails with the reason", byId("daemon")?.status === "fail" && /not private/.test(byId("daemon")?.detail ?? ""));
}

console.log("\ndoctor.run — the port is free:");
{
  const { plugin, calls } = await runWith({ settings: { ok: true, settings: settings("ephemeral") } });
  check("no token yet: skipped, naming init — no wait, no probe bridge", plugin?.skipped === true && /dtwin init/.test(plugin.next ?? "") && calls.watch.length === 0 && calls.onWait.length === 0);
  check("…and it is a ✗, so exit 1 has a failing check to point at", plugin?.status === "fail");
}
{
  const { plugin, calls } = await runWith({ own: { via: "own", clients: [current("App")], badToken: null, expected: "ffff0000" } });
  check("a plugin on the probe bridge: ok, after onWait and one watch of waitSec", plugin?.status === "ok" && /connected: App/.test(plugin.detail)
    && calls.onWait.join() === "own 7" && calls.watch.join() === "7000");
}
{
  const { plugin } = await runWith({ own: { via: "own", clients: [current("App"), current("Library", "c2")], badToken: null, expected: null } });
  check("two files on the probe bridge: ok, naming --client", plugin?.status === "ok" && /--client/.test(plugin.next ?? ""));
}
{
  const { plugin } = await runWith({ own: { via: "own", clients: [], badToken: { at: 1, fingerprint: "11111111" }, expected: "22222222" } });
  check("a refused token: a failure with both fingerprints and the paste step",
    plugin?.status === "fail" && /11111111/.test(plugin.detail) && /22222222/.test(plugin.detail) && /--show-token/.test(plugin.next ?? ""));
}
{
  // A plugin from before 0.2.0 is refused whatever its token: the step is to reopen it, never to paste the token.
  const isOld = (p: Check | undefined): boolean => p?.status === "fail" && /older than 0\.2\.0/.test(p.detail) && /reopen the plugin/.test(p.next ?? "")
    && /`dtwin plugin status`/.test(p.next ?? "") && /`dtwin plugin update`/.test(p.next ?? "") && !/--show-token|different token/.test(p.detail + (p.next ?? ""));
  const own = await runWith({ own: { via: "own", clients: [], badToken: null, expected: "22222222", oldPlugin: true } });
  check("a plugin from before 0.2.0 on the probe bridge: says so, and to reopen it", isOld(own.plugin));
  const none = daemonAt({ pluginConnected: false, clients: [], oldPlugin: true });
  check("…on a daemon's bridge, and after a wait on it", isOld((await runWith({ holding: none, waitSec: null })).plugin)
    && isOld((await runWith({ holding: none, daemon: { status: { daemon: true, pluginConnected: false, clients: [], oldPlugin: true } } })).plugin));
  const there = await runWith({ holding: daemonAt({ pluginConnected: true, clients: [current("App")], oldPlugin: true }) });
  check("…and nothing of it once a current plugin is connected", there.plugin?.status === "ok" && !/0\.2\.0/.test(there.plugin.detail + (there.plugin.next ?? "")));
}
{
  const { plugin } = await runWith({});
  check("nobody came: a failure naming the plugin step and --wait", plugin?.status === "fail" && /within 7s/.test(plugin.detail) && (plugin.next ?? "").includes(PLUGIN_MENU) && /--wait/.test(plugin.next ?? ""));
}
{
  const { plugin } = await runWith({ own: { error: "EADDRINUSE" } });
  check("a probe bridge that could not open: a failure saying why", plugin?.status === "fail" && /could not open a bridge to check: EADDRINUSE/.test(plugin.detail));
}

// The token line with nothing injected: doctor reports on the token its settings resolved (#560: it did not read
// FIGMA_BRIDGE_TOKEN_FILE, and named the saved token or FIGMA_BRIDGE_TOKEN while the bridge used the file).
console.log("\ndoctor.run — the token line names the token the settings resolved:");
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-doctor-token-"));
  const before = { dir: process.env.DESIGNTWIN_CONFIG_DIR, tok: process.env.FIGMA_BRIDGE_TOKEN };
  process.env.DESIGNTWIN_CONFIG_DIR = home;
  delete process.env.FIGMA_BRIDGE_TOKEN;
  try {
    fs.writeFileSync(path.join(home, "bridge-token"), "the-saved-token\n", { mode: 0o600 });
    const other = path.join(home, "other-token");
    fs.writeFileSync(other, "from-the-token-file\n", { mode: 0o600 });
    const tokenLine = async (env: NodeJS.ProcessEnv, own: OwnView, settings: SettingsResult = readSettings({ env })): Promise<{ token: Check | undefined; r: Report }> => {
      const r = await doctor.run({ cwd, waitSec: 1, settings, observer: fake({ via: "free", port: { free: true }, refused: null }, own).observer, env });
      return { token: r.checks.find((c) => c.id === "token"), r };
    };
    const connected: OwnView = { via: "own", clients: [current("App")], badToken: null, expected: "ffff0000" };
    const fp = String(fingerprint("from-the-token-file"));

    const viaFile = await tokenLine({ FIGMA_BRIDGE_TOKEN_FILE: other }, connected);
    check(`a token file beside a saved token: the line names the file and its fingerprint, not the saved token (${JSON.stringify(viaFile.token)})`,
      viaFile.token?.status === "ok" && viaFile.token.detail.startsWith(`the token file ${other} (${fp}) OVERRIDES the saved token`) && !viaFile.token.detail.includes(String(fingerprint("the-saved-token"))));
    const unchecked = await tokenLine({ FIGMA_BRIDGE_TOKEN_FILE: other }, { via: "own", clients: [], badToken: null, expected: "ffff0000" });
    check("…with no plugin to prove it: a note whose step unsets FIGMA_BRIDGE_TOKEN_FILE, not FIGMA_BRIDGE_TOKEN",
      unchecked.token?.status === "warn" && /could not be checked/.test(unchecked.token.detail) && /unset FIGMA_BRIDGE_TOKEN_FILE to use the saved token/.test(unchecked.token.next ?? "") && !/FIGMA_BRIDGE_TOKEN(?!_FILE)/.test(unchecked.token.detail + (unchecked.token.next ?? "")));

    // The step on the token line is followed: the setting it names is taken away, and the settings a bridge reads must
    // then resolve the source the step named (it named the saved token whatever else was set).
    const noPlugin: OwnView = { via: "own", clients: [], badToken: null, expected: "ffff0000" };
    const refused: OwnView = { via: "own", clients: [], badToken: { at: 1, fingerprint: "11111111" }, expected: "22222222" };
    const nope = path.join(home, "nope");
    const mixes: Array<{ name: string; env: NodeJS.ProcessEnv; variable?: true; flag?: string; own: OwnView; status: string }> = [
      { name: "a token file beside FIGMA_BRIDGE_TOKEN, unchecked", env: { FIGMA_BRIDGE_TOKEN_FILE: other }, variable: true, own: noPlugin, status: "warn" },
      { name: "a token file beside FIGMA_BRIDGE_TOKEN, refused by the plugin", env: { FIGMA_BRIDGE_TOKEN_FILE: other }, variable: true, own: refused, status: "fail" },
      { name: "a token file alone, refused by the plugin", env: { FIGMA_BRIDGE_TOKEN_FILE: other }, own: refused, status: "fail" },
      { name: "FIGMA_BRIDGE_TOKEN alone", env: {}, variable: true, own: noPlugin, status: "warn" },
      { name: "--token-file beside FIGMA_BRIDGE_TOKEN_FILE", env: { FIGMA_BRIDGE_TOKEN_FILE: other }, flag: path.join(home, "flag-token"), own: noPlugin, status: "warn" },
      { name: "--token-file beside FIGMA_BRIDGE_TOKEN", env: {}, variable: true, flag: path.join(home, "flag-token"), own: noPlugin, status: "warn" },
      { name: "--token-file beside a missing FIGMA_BRIDGE_TOKEN_FILE", env: { FIGMA_BRIDGE_TOKEN_FILE: nope }, flag: path.join(home, "flag-token"), own: noPlugin, status: "warn" },
      { name: "a missing token file beside FIGMA_BRIDGE_TOKEN", env: { FIGMA_BRIDGE_TOKEN_FILE: nope }, variable: true, own: noPlugin, status: "fail" },
      { name: "a missing token file alone", env: { FIGMA_BRIDGE_TOKEN_FILE: nope }, own: noPlugin, status: "fail" },
      { name: "a missing --token-file beside FIGMA_BRIDGE_TOKEN_FILE", env: { FIGMA_BRIDGE_TOKEN_FILE: other }, flag: nope, own: noPlugin, status: "fail" },
    ];
    fs.writeFileSync(path.join(home, "flag-token"), "from-the-flag-file\n", { mode: 0o600 });
    for (const m of mixes) {
      if (m.variable) process.env.FIGMA_BRIDGE_TOKEN = "from-the-variable"; else delete process.env.FIGMA_BRIDGE_TOKEN;
      const line = (await tokenLine(m.env, m.own, readSettings({ env: m.env, ...(m.flag !== undefined ? { tokenFile: m.flag } : {}) }))).token;
      const step = /(drop --token-file|unset FIGMA_BRIDGE_TOKEN_FILE|unset FIGMA_BRIDGE_TOKEN)\b(?: to use (the saved token|FIGMA_BRIDGE_TOKEN|the token file (\S+) \((\S+)\))| and fix the token file (\S+) \((\S+)\), which comes next)/.exec(line?.next ?? "");
      const envAfter = { ...m.env };
      let flagAfter = m.flag;
      if (step?.[1] === "drop --token-file") flagAfter = undefined;
      else if (step?.[1] === "unset FIGMA_BRIDGE_TOKEN_FILE") delete envAfter.FIGMA_BRIDGE_TOKEN_FILE;
      else if (step) delete process.env.FIGMA_BRIDGE_TOKEN;
      const then = readSettings({ env: envAfter, ...(flagAfter !== undefined ? { tokenFile: flagAfter } : {}) });
      const t = then.ok ? then.settings.token : null;
      const kept = !step || !t ? false
        : step[2] === "the saved token" ? t.ok && t.resolved.token === "the-saved-token"
        : step[2] === "FIGMA_BRIDGE_TOKEN" ? t.ok && t.resolved.token === "from-the-variable"
        : step[3] !== undefined ? t.ok && t.resolved.path === step[3] && t.resolved.setting === step[4]
        : !t.ok && String(t.error).includes(`${step[6]}=${step[5]}: not readable`);
      const setting = m.flag !== undefined ? "--token-file" : "FIGMA_BRIDGE_TOKEN_FILE";
      check(`${m.name}: the step is followed, and a bridge then uses the source it named (${JSON.stringify(line)})`,
        line?.status === m.status && kept && (!(m.flag ?? m.env.FIGMA_BRIDGE_TOKEN_FILE) || step?.[1] === (m.flag !== undefined ? "drop --token-file" : "unset FIGMA_BRIDGE_TOKEN_FILE"))
        && (m.status !== "fail" || m.own === refused || line.detail.includes(`(${setting}) is missing`)));
    }
    delete process.env.FIGMA_BRIDGE_TOKEN;

    fs.rmSync(path.join(home, "bridge-token"));
    const alone = await tokenLine({ FIGMA_BRIDGE_TOKEN_FILE: other }, connected);
    check("a token file with nothing saved: ok, from the file — not \"none saved yet\"",
      alone.token?.status === "ok" && alone.token.detail === `from the token file ${other} (FIGMA_BRIDGE_TOKEN_FILE, fingerprint ${fp})`);
    const missing = await tokenLine({ FIGMA_BRIDGE_TOKEN_FILE: path.join(home, "nope") }, connected);
    check(`a token file that is missing: a ✗ naming the file, and the report is not ok (${JSON.stringify(missing.token)})`,
      missing.r.ok === false && missing.token?.status === "fail" && missing.token.detail.includes(`the token file ${path.join(home, "nope")} (FIGMA_BRIDGE_TOKEN_FILE)`) && /no bridge can start/.test(missing.token.detail) && /unset FIGMA_BRIDGE_TOKEN_FILE/.test(missing.token.next ?? ""));
    const badPort = await tokenLine({ FIGMA_BRIDGE_TOKEN_FILE: other, FIGMA_BRIDGE_PORT: "9999" }, connected);
    check("a bad port leaves no settings: the token line still names the token file", badPort.token?.status === "ok" && (badPort.token.detail.includes(other)));
  } finally {
    if (before.dir === undefined) delete process.env.DESIGNTWIN_CONFIG_DIR; else process.env.DESIGNTWIN_CONFIG_DIR = before.dir;
    if (before.tok !== undefined) process.env.FIGMA_BRIDGE_TOKEN = before.tok;
    fs.rmSync(home, { recursive: true, force: true });
  }
}

report();

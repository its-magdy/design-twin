// The bridge route (bridge/src/route.ts) against BOTH of its adapters: one contract, run twice.
//   bun test/bridge-route.test.ts
// The own adapter is a real server-core bridge; the daemon adapter is the same kind of bridge served by a real
// daemon socket (daemon.serve, in this process) and reached through daemon.connect — what a second dtwin command
// or MCP server sees. The plugins are fake WebSocket clients that say hello and answer each command. Every bridge
// binds an ephemeral port and every socket lives in a private temp XDG_RUNTIME_DIR, so the suite never contends
// with a bridge or daemon you have open.
// The contract: what a route answers is the same whichever adapter is under it. The policy cases after it
// (the connect window spent once, the stall check, the never-connected guard) are the rules the route owns.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakePlugin, HANG, type FakePlugin, type Handlers } from "./fake-plugin.ts";
import { check, report } from "./assert.ts";
import { screenReply } from "./fixtures.ts";
import { addressAt, settingsAt } from "./bridge-settings.ts";
import { setTimeout as sleep } from "node:timers/promises";
import type { ProgressTick } from "../bridge/src/server-core.ts";
import type { Route, RoutePolicy } from "../bridge/src/route.ts";
import type { ListPagesReply, PingReply } from "../bridge/src/commands.ts";
import { oldPluginNote, runPlugin } from "../bridge/src/hints.ts";

// resolveClient's text for nothing connected: the plugin step (hints.ts), whole.
const NOT_CONNECTED = { test: (s: string): boolean => s === `Figma plugin not connected — ${runPlugin}.` };

const TOKEN = "bridge-route-test-token";
process.env.FIGMA_BRIDGE_TOKEN = TOKEN;
process.env.XDG_RUNTIME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-route-")); // mkdtemp: 0700, ours
const core = await import("../bridge/src/server-core.ts");
const daemon = await import("../bridge/src/daemon.ts");
const { createRoute, ownUpstream, daemonUpstream, servedBridge } = await import("../bridge/src/route.ts");
const { isExportCmd } = await import("../bridge/src/commands.ts");

const asErr = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));
const failure = (p: Promise<unknown>): Promise<string> => p.then(() => "resolved", (e: unknown) => asErr(e).message);

// ---------------------------------------------------------------- the fake plugin

const ping = (file: string): PingReply => ({ pong: true, page: "Home", file });
const node = (file: string) => screenReply({ screenName: file, nodeId: "1:2", page: "Home", pageId: "0:1", screen: { screen: file, exportedAt: "2026-10-01T00:00:00.000Z", nodes: [] } });
const pages = (file: string): ListPagesReply => ({ exportedAt: "2026-10-01T00:00:00.000Z", file, depth: 1, pages: [], manifest: { pages: 0, warnings: [] } });
const answers = (file: string): Handlers => ({ ping: () => ping(file), exportNode: () => node(file), listPages: () => pages(file) });
const MUTE = (): typeof HANG => HANG; // never answers

/** Dials `port`, says hello as `file`, answers with `handlers` (any other command is never answered). */
async function plugin(port: number, file: string, handlers: Handlers = answers(file)): Promise<FakePlugin> {
  const p = fakePlugin(port, {
    token: TOKEN, hello: { instanceId: "fig-" + file, file, fileKey: "KEY" + file.toUpperCase(), page: "Home", pluginVersion: "0.0.0" },
    on: handlers, unhandled: HANG,
  });
  await p.opened;
  await sleep(50); // the hello lands before the caller asks anything
  return p;
}
const sent = (p: FakePlugin): string[] => p.commands().map((c) => c.cmd);

// ---------------------------------------------------------------- the two adapters

interface Rig { name: string; port: number; route(policy: RoutePolicy): Route; stop(): void }
let sockPort = 19797; // a socket NAME per daemon rig (the bridge's own TCP port is ephemeral)

async function bridge() {
  const b = core.createBridge(settingsAt(0), { firstConnId: 1, settleMs: 0, heartbeatMs: 0 });
  await b.listening;
  const port = b.boundPort();
  if (port === null) throw new Error("the bridge did not bind");
  return { b, port };
}

async function ownRig(): Promise<Rig> {
  const { b, port } = await bridge();
  const up = ownUpstream(b);
  return { name: "own", port, route: (policy) => createRoute(async () => up, policy), stop: () => b.close() };
}

const DAEMON_TOKEN = "bridge-route-daemon-token";
async function daemonRig(): Promise<Rig> {
  const { b, port } = await bridge();
  const name = sockPort++;
  // The token named on both ends, so on Windows the pipe is named from it and never the user's saved one.
  const at = addressAt(name, DAEMON_TOKEN);
  const h = await daemon.serve(servedBridge(b), at, { idleMs: 0, signals: false, crashHandlers: false });
  const conn = await daemon.connect(at);
  if (!conn) throw new Error("daemon.connect() returned null right after serve()");
  const up = daemonUpstream(conn, () => daemon.status(at));
  return { name: "daemon", port, route: (policy) => createRoute(async () => up, policy), stop: () => h.shutdown() };
}

// stallMs is set (and short) so a persistent route that DID stall-check would show it.
const PERSISTENT: RoutePolicy = { connectWaitMs: 0, oneShot: false, stallMs: 300, namedWaitMs: 600 };

// ---------------------------------------------------------------- the contract, once per adapter

async function contract(make: () => Promise<Rig>): Promise<void> {
  {
    const rig = await make();
    const t = `[${rig.name}]`;
    const route = rig.route(PERSISTENT);
    try {
      check(`${t} nothing connected: resolveClient's not-connected text, at once`,
        NOT_CONNECTED.test(await failure(route.request("ping", {}))));
      check(`${t} nothing connected: listClients is empty`, (await route.listClients()).length === 0);

      const a = await plugin(rig.port, "Alpha");
      const one = await route.request("ping", {});
      check(`${t} one file, unaddressed: answered by it, and the reply names it`, one.reply.file === "Alpha" && one.client?.connId === "c1" && one.client.file === "Alpha");

      const b = await plugin(rig.port, "Bravo");
      check(`${t} two files, unaddressed: refused, listing both`,
        /^2 Figma files are connected to the bridge — say which one to use\.\n {2}c1 {2}"Alpha".*\n {2}c2 {2}"Bravo"/.test(await failure(route.request("ping", {}))));
      const byId = await route.request("ping", {}, { target: "c2" });
      check(`${t} a connId routes to that file`, byId.reply.file === "Bravo" && byId.client?.connId === "c2");
      const byName = await route.request("ping", {}, { target: "Alpha" });
      check(`${t} a file name routes to that file`, byName.reply.file === "Alpha" && byName.client?.connId === "c1");

      const rows = await route.listClients();
      check(`${t} listClients: both files, by connId`, rows.map((r) => `${r.connId}:${r.file}`).join(",") === "c1:Alpha,c2:Bravo");

      const info = await route.connectionInfo("c2");
      check(`${t} connectionInfo(c2) describes c2's socket, not the first one`,
        info.connection !== null && info.connection.connId === "c2" && info.connection.clientsConnected === 2);
      check(`${t} connectionInfo says who holds the bridge`,
        rig.name === "own" ? info.owner.kind === "own" : info.owner.kind === "daemon" && info.owner.pid === process.pid);

      // A named file that is not connected yet is waited for (the named window), then routed.
      const late = route.request("ping", {}, { target: "Charlie" }).then((o) => o.reply.file, (e: unknown) => asErr(e).message);
      await sleep(150);
      const c = await plugin(rig.port, "Charlie");
      const got = await late;
      check(`${t} a named file that lands inside the named window is waited for`, got === "Charlie");
      c.terminate();
      await sleep(50);

      // …and one that never lands fails after the window with resolveClient's text, which lists what IS there.
      const t0 = Date.now();
      const never = await failure(route.request("ping", {}, { target: "Delta" }));
      const waited = Date.now() - t0;
      check(`${t} a named file that never lands: resolveClient's no-match text`, /^no connected Figma file matches 'Delta'\. Connected:\n {2}c1/.test(never));
      check(`${t} …after the named window, not at once and not the whole connect window (${waited} ms)`, waited >= 450 && waited < 5000);

      // Progress: an export-class command hears its ticks, in order; any other command never does.
      const ticks: string[] = [];
      const pb: Handlers = { ...answers("Echo"), exportNode: (_, ctx) => {
        ctx.progress({ phase: "pages", page: { index: 1, of: 2, name: "P1" }, nodes: 10, assets: null });
        ctx.progress({ phase: "assets", page: null, nodes: null, assets: 3 });
        return node("Echo");
      }, listPages: (_, ctx) => {
        ctx.progress({ phase: "pages", page: null, nodes: 1, assets: null });
        return pages("Echo");
      } };
      const e = await plugin(rig.port, "Echo", pb);
      const onProgress = (k: ProgressTick) => { ticks.push(k.phase ?? "?"); };
      await route.request("exportNode", { nodeId: "1:2" }, { target: "Echo", onProgress });
      check(`${t} an export hears its progress ticks, in order`, ticks.join(",") === "pages,assets");
      ticks.length = 0;
      await route.request("listPages", {}, { target: "Echo", onProgress });
      check(`${t} a non-export command never hears a tick`, ticks.length === 0);

      // Cancel: the caller's signal aborts the request, and the plugin is told.
      const m = await plugin(rig.port, "Mute", { ...answers("Mute"), exportNode: MUTE });
      const ac = new AbortController();
      const pending = failure(route.request("exportNode", { nodeId: "1:2" }, { target: "Mute", signal: ac.signal, timeoutMs: 10000 }));
      await sleep(200);
      ac.abort(new Error("caller gave up"));
      const why = await pending;
      for (let i = 0; i < 40 && m.cancels.length === 0; i++) await sleep(25);
      check(`${t} an aborted request rejects (${why})`, why !== "resolved");
      check(`${t} …and the plugin gets a cancel frame for it`, sent(m).includes("exportNode") && m.cancels.length === 1);

      for (const p of [a, b, e, m]) p.terminate();
    } finally {
      rig.stop();
    }
  }
  {
    // A one-shot route over this adapter: the window is the policy's, and a file landing inside it is waited for.
    const rig = await make();
    const t = `[${rig.name} one-shot]`;
    try {
      const route = rig.route({ connectWaitMs: 3000, oneShot: true, stallMs: 300, namedWaitMs: 600 });
      setTimeout(() => { void plugin(rig.port, "Late"); }, 300);
      const got = await route.request("ping", {}).then((o) => o.reply.file, (e: unknown) => asErr(e).message);
      check(`${t} a file that lands inside the connect window answers`, got === "Late");
    } finally {
      rig.stop();
    }
  }
  {
    // The CLI's explicit window (`--timeout 1`) is the window for a NAMED target too, through either adapter:
    // the policy is the CLI's own (no namedWaitMs), so a named file is not stretched to NAMED_CLIENT_WAIT_MS.
    const rig = await make();
    const t = `[${rig.name} one-shot, --timeout 1]`;
    try {
      const route = rig.route({ connectWaitMs: 1000, oneShot: true });
      let t0 = Date.now();
      const none = await failure(route.request("ping", {}, { target: "Bravo" }));
      let took = Date.now() - t0;
      check(`${t} a named file, no plugin ever connected: fails after the 1 s window, not 15 s (${took} ms)`,
        none !== "resolved" && took >= 800 && took < 3000);
      // A second command: a fresh one-shot route (one per CLI process), now with another file connected.
      const a = await plugin(rig.port, "Alpha");
      t0 = Date.now();
      const other = await failure(rig.route({ connectWaitMs: 1000, oneShot: true }).request("ping", {}, { target: "Bravo" }));
      took = Date.now() - t0;
      check(`${t} a named file while another is connected: resolveClient's no-match text within the window (${took} ms)`,
        /^no connected Figma file matches 'Bravo'\. Connected:\n {2}c1 {2}"Alpha"/.test(other) && took < 3000);
      a.terminate();
    } finally {
      rig.stop();
    }
  }
}

// ---------------------------------------------------------------- the rules a route owns, per policy

async function rules(): Promise<void> {
  check("isExportCmd: the six commands that walk a tree", ["exportNode", "exportSelection", "exportFull", "exportDesignSystem", "exportLibrary", "screenshot"].every((c) => isExportCmd(c)));
  check("isExportCmd: never the index reads, pings or writes", ["ping", "whoami", "getSelection", "listPages", "listChildren", "listLibraries", "write"].every((c) => !isExportCmd(c)));

  // The stall check: a one-shot route over its own bridge, export-class commands only.
  {
    const rig = await ownRig();
    try {
      const m = await plugin(rig.port, "Mute", { exportNode: MUTE, listPages: MUTE });
      const oneShot = rig.route({ connectWaitMs: 1000, oneShot: true, stallMs: 300 });
      let t0 = Date.now();
      const stalled = await failure(oneShot.request("exportNode", { nodeId: "1:2" }, { timeoutMs: 5000 }));
      check(`[stall] one-shot, own bridge, an export: the stall text after stallMs (${Date.now() - t0} ms)`,
        /^the plugin is connected but sent nothing for 'exportNode' \(node 1:2\) in 0s/.test(stalled) && Date.now() - t0 < 2500);
      t0 = Date.now();
      const listed = await failure(oneShot.request("listPages", {}, { timeoutMs: 1200 }));
      check("[stall] …a non-export command is not stall-checked: it runs to its timeout",
        /did not answer 'listPages' within 1s/.test(listed) && Date.now() - t0 >= 1100);
      const persistent = rig.route(PERSISTENT);
      const timedOut = await failure(persistent.request("exportNode", { nodeId: "1:2" }, { timeoutMs: 1200 }));
      check("[stall] a persistent route never stall-checks: the export runs to its timeout", /did not answer 'exportNode' within 1s/.test(timedOut));
      m.terminate();
    } finally {
      rig.stop();
    }
  }
  {
    const rig = await daemonRig();
    try {
      const m = await plugin(rig.port, "Mute", { exportNode: MUTE });
      const viaDaemon = await failure(rig.route({ connectWaitMs: 1000, oneShot: true, stallMs: 300 }).request("exportNode", { nodeId: "1:2" }, { timeoutMs: 1200 }));
      check("[stall] one-shot through a daemon: no stall check (its connection is warm), the export runs to its timeout",
        /did not answer 'exportNode' within 1s/.test(viaDaemon));
      m.terminate();
    } finally {
      rig.stop();
    }
  }

  // The connect window of a one-shot route over its own bridge is spent once, up front.
  {
    const rig = await ownRig();
    try {
      const route = rig.route({ connectWaitMs: 400, oneShot: true });
      check("[never] nothing ever connected: listClients is a legitimate empty answer", (await route.listClients()).length === 0);
      const never = await failure(route.request("ping", {}));
      check("[never] …and a command is the never-connected text, naming the window",
        /^no Figma plugin connected within 0s — in Figma DESKTOP open the file/.test(never));
      check("[never] …and so is connect(), before the caller says it is connected",
        /^no Figma plugin connected within 0s — in Figma DESKTOP open the file/.test(await failure(route.connect())));
      check("[never] …but connect() for the clients listing answers, the empty list is its result",
        typeof (await route.connect(null, { listing: true })).waitedMs === "number");
    } finally {
      rig.stop();
    }
  }
  // A plugin from before 0.2.0 is refused, and its own window sends the user to the token: the error says what to do.
  for (const make of [ownRig, daemonRig]) {
    const rig = await make(), t = `[old-plugin, ${rig.name}]`;
    try {
      const route = rig.route({ connectWaitMs: 0, oneShot: false });
      const old = async (): Promise<unknown> => fakePlugin(rig.port, { token: TOKEN, legacyUrlToken: true }).opened.catch(() => {});
      const none = `Figma plugin not connected — ${runPlugin}.`;
      check(`${t} nothing connected, no old plugin: no word of one`, await failure(route.request("ping", {})) === none);
      await old();
      check(`${t} one was refused: the error adds what it is and what to do`, await failure(route.request("ping", {})) === `${none}\n${oldPluginNote}`);
      const never = await failure(rig.route({ connectWaitMs: 300, oneShot: true }).request("ping", {}));
      check(`${t} …a one-shot command's too`, /^(no Figma plugin connected within|Figma plugin not connected)/.test(never) && never.endsWith("\n" + oldPluginNote));
      const p = await plugin(rig.port, "Alpha");
      check(`${t} a current plugin works beside it`, (await route.request("ping", {})).reply.file === "Alpha");
      p.terminate();
      await sleep(100);
      check(`${t} …and once it has connected the hint is gone, also when it has left`, await failure(route.request("ping", {})) === none);
    } finally {
      rig.stop();
    }
  }
  {
    // `dtwin list clients` on a bridge it just opened: the open windows are mid-redial, so it waits too.
    const rig = await ownRig();
    try {
      const route = rig.route({ connectWaitMs: 5000, oneShot: true });
      setTimeout(() => { void plugin(rig.port, "Alpha"); }, 200);
      const rows = await route.listClients();
      check("[connect] one-shot listClients waits for a file still reconnecting, and lists it", rows.length === 1 && rows[0]?.file === "Alpha");
    } finally {
      rig.stop();
    }
  }
  {
    // No verdict here is a number of milliseconds, so a busy machine changes none (#297). The window is long (WINDOW), and
    // what is checked is the order of things: connect() answers in the turns of the event loop right after the bridge has
    // the file, and a request to a file that left is answered without the bridge being asked to wait, in a few turns too.
    // A wait on any timer, of a second or of a whole window, takes many thousands of turns on a machine of any speed.
    const WINDOW = 30_000;
    /** The most turns of the event loop an answer that waits on no timer may take (measured: under 10). */
    const SOON = 200;
    const { b, port } = await bridge();
    const own = ownUpstream(b);
    // What the route asks of the bridge: each wait it starts, and the wait each request carries.
    const asked: string[] = [];
    const up: typeof own = {
      ...own,
      awaitClient: (target, waitMs) => { asked.push(`awaitClient ${waitMs}`); return own.awaitClient(target, waitMs); },
      request: (cmd, args, o) => { asked.push(`request ${cmd} waitMs ${String(o.waitMs)}`); return own.request(cmd, args, o); },
    };
    const turn = (): Promise<void> => new Promise((r) => { setImmediate(r); });
    try {
      const route = createRoute(async () => up, { connectWaitMs: WINDOW, oneShot: true });
      const alpha = sleep(200).then(() => plugin(port, "Alpha"));
      // The turn the bridge first lists the file in, and the turn connect() answered in.
      let turns = 0, listed = -1, answered = -1;
      const connecting = route.connect().then((c) => { answered = turns; return c; });
      while (answered < 0 && (listed < 0 || turns - listed <= SOON)) {
        await turn();
        turns++;
        if (listed < 0 && (await own.listClients()).some((r) => r.file === "Alpha")) listed = turns;
      }
      check(`[connect] connect() waits for the first file, and answers as soon as the bridge has it (listed in turn ${listed}, answered in turn ${answered})`,
        listed > 0 && answered >= listed - 1 && answered - listed <= SOON);
      const c = await connecting;
      check(`[connect] …and says how long it waited (${c.waitedMs} ms)`, c.waitedMs >= 150);
      check("[connect] …and is spent once: a second connect() waits no more, and asks the bridge for no second wait", (await route.connect()).waitedMs === c.waitedMs && asked.join("; ") === `awaitClient ${WINDOW}`);
      // Alpha leaves, and the bridge has seen it go (asked, not slept for).
      (await alpha).terminate();
      for (let i = 0; i < 400 && (await route.listClients()).length > 0; i++) await sleep(25);
      check("[connect] (the file has left: the bridge lists none)", (await route.listClients()).length === 0);
      asked.length = 0;
      let after = 0, settled = false;
      const leaving = failure(route.request("ping", {})).then((m) => { settled = true; return m; });
      while (!settled && after <= SOON) { await turn(); after++; }
      check(`[connect] a file that connected and left is answered at once: in ${settled ? after : "over " + SOON} turns of the event loop, no timer waited for`, settled && after <= SOON);
      check(`[connect] …the bridge was asked once, with no wait, not for another connect window (${asked.join("; ")})`, asked.join("; ") === "request ping waitMs 0");
      // (a route that does wait would hold this for the whole window: the checks above have failed it by then)
      const left = await leaving;
      check("[connect] …with resolveClient's text, not the never-connected one", NOT_CONNECTED.test(left));
    } finally {
      b.close();
    }
  }
  {
    // A daemon route spends no window up front: the daemon waits inside each request.
    const rig = await daemonRig();
    try {
      check("[connect] through a daemon connect() waits for nothing", (await rig.route({ connectWaitMs: 5000, oneShot: true }).connect()).waitedMs === 0);
    } finally {
      rig.stop();
    }
  }
}

// The suite reports its own failures (report() sets the exit code); nothing awaits the IIFE.
void (async () => {
  try {
    console.log("contract — own bridge:");
    await contract(ownRig);
    console.log("contract — daemon socket:");
    await contract(daemonRig);
    console.log("route rules:");
    await rules();
  } catch (e) {
    check("the suite ran without throwing — " + asErr(e).message, false);
  }
  report();
})();

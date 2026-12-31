// The CLI against a FAKE plugin (timing line, screenshot size, the port held, a daemon end to end).
//   bun test/cli-pull.test.ts
// The real `dtwin` process is spawned (it opens its own bridge on FIGMA_BRIDGE_PORT=8789, like a user's
// direct pull with no daemon running); the plugin side is a plain `ws` client that dials in, says hello and
// answers each command — the same shape bridge.test.ts fakes. Port 8789 is this suite's alone (bridge.test.ts
// binds above it), so the chain runs it after bridge.test.ts, never beside it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakePlugin, type FakePlugin, type Handlers } from "./fake-plugin.ts";
import { check, report } from "./assert.ts";
import { manifest, screenReply } from "./fixtures.ts";
import { formatDone } from "../bridge/src/figma-pull.ts";
import { base64Bytes, timingsTarget } from "../bridge/src/timings.ts";
import type { Asset } from "../bridge/src/doc-types.ts";
import type { ScreenReply, ScreenshotReply, WhoamiReply } from "../bridge/src/commands.ts";
import type { ChangeRecord, ChangesReply } from "../bridge/src/change-feed.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { bridgeEnv, dtwin as runDtwin, startChild, DTWIN } from "./children.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";
import { PLUGIN_MENU } from "../bridge/src/hints.ts";

const PORT = 8789;
const TOKEN = "cli-pull-test-token";

// ---------------------------------------------------------------- the fake plugin

/** Dials the bridge (retrying until it listens — the CLI is still starting), announces itself, answers commands. */
function dialPlugin(hello: { instanceId: string; file: string; fileKey: string }, handlers: Handlers, opts: { startAfterMs?: number; pluginVersion?: string } = {}): FakePlugin {
  return fakePlugin(PORT, {
    token: TOKEN, hello: { ...hello, page: "Home", pluginVersion: opts.pluginVersion ?? "0.0.0" }, on: handlers,
    redial: { ...(opts.startAfterMs !== undefined ? { startAfterMs: opts.startAfterMs } : {}), everyMs: 100 },
  });
}

// ---------------------------------------------------------------- the CLI

interface Ran { code: number | null; stdout: string; stderr: string }
/** dtwin to completion (test/children.ts), killed with SIGKILL at 40 s, read the way these checks read it. */
async function dtwin(cwd: string, args: string[]): Promise<Ran> {
  const r = await runDtwin(args, { cwd, env: bridgeEnv({ port: PORT, token: TOKEN }), timeoutMs: 40_000 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
const json = (s: string): Record<string, unknown> | null => { try { const v: unknown = JSON.parse(s); return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : null; } catch { return null; } };

// A 4x3 PNG header (signature + IHDR) — all pngSize reads. Only the size matters to the CLI.
const png = (() => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "latin1"); b.writeUInt32BE(4, 16); b.writeUInt32BE(3, 20);
  return b.toString("base64");
})();
const refAsset: Asset = { id: "1:2", name: "Sample Frame", format: "png", file: "1_2_ref.png", base64: png, kind: "reference" };
const shotReply = (extra: Pick<ScreenshotReply, "w" | "h" | "scale">): ScreenshotReply => ({ id: "1:2", name: "Sample Frame", type: "FRAME", reference: "assets/1_2_ref.png", manifest: manifest(), assets: [refAsset], ...extra });
const nodeReply = (): ScreenReply => screenReply({ screenName: "Sample Frame", nodeId: "1:2", page: "Home", pageId: "0:1", screen: { screen: "Sample Frame", exportedAt: "2026-10-01T00:00:00.000Z", nodes: [{ type: "FRAME", id: "1:2", name: "Sample Frame", box: { w: 10, h: 10, x: 0, y: 0 } }] } });
const whoamiReply = (instanceId: string, file: string, fileKey: string): WhoamiReply => ({ instanceId, startedAt: 1, uptimeMs: 5000, file, page: "Home", pageId: "0:1", editorType: "figma", pluginVersion: "0.0.0", fileKey, fileKeyAvailable: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-pull-"));
try {
  // a direct pull ends with where the time went.
  console.log("\ncli pull — the `done in …` timing line:");
  {
    const dir = path.join(tmp, "time");
    fs.mkdirSync(dir);
    const plugin = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, { exportNode: () => nodeReply() }, { startAfterMs: 400 });
    const r = await dtwin(dir, ["pull", "out", "--node", "1:2", "--timeout", "30"]);
    plugin.stop();
    check("the pull succeeds against the fake plugin and writes the screen", r.code === 0 && fs.existsSync(path.join(dir, "out", "pages", "index.json")));
    const m = /\[dtwin\] done in (\d+\.\d)s — waited (\d+\.\d)s for the plugin to connect · export (\d+\.\d)s · write (\d+\.\d)s/.exec(r.stderr);
    check("stderr has `done in … waited … for the plugin to connect · export … · write …`", m !== null);
    check("the connect wait is real (the plugin dialled in ~0.4 s late) and total >= connect", m !== null && Number(m[2]) >= 0.3 && Number(m[1]) >= Number(m[2]));
    check("a short wait does not print the reconnect hint", !/plugin reconnecting/.test(r.stderr));
    check("the bare `done.` line is gone", !/\[dtwin\] done\.\s*$/m.test(r.stderr));
    // The plugin that answered is older than this dtwin (0.0.0 here; a 0.3.1 one after an update that skipped the
    // plugin): the pull works, and says so once.
    const notes = r.stderr.split("\n").filter((l) => l.startsWith("[dtwin] note: plugin v"));
    check(`a pull through a plugin older than this dtwin says so once, with the reload and \`dtwin plugin update\` (${JSON.stringify(notes)})`,
      notes.length === 1 && notes[0] === `[dtwin] note: plugin v0.0.0 is older than this ${BRIDGE_VERSION} bridge — reload the plugin in Figma (${PLUGIN_MENU}) to pick up recent fixes. If it still says so afterwards, run \`dtwin plugin update\` first.`);
    const dir2 = path.join(tmp, "current");
    fs.mkdirSync(dir2);
    const now = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, { exportNode: () => nodeReply() }, { pluginVersion: BRIDGE_VERSION ?? "0.0.0" });
    const r2 = await dtwin(dir2, ["pull", "out", "--node", "1:2", "--timeout", "30"]);
    now.stop();
    check("…and nothing of the kind through a plugin of this dtwin's version", r2.code === 0 && typeof BRIDGE_VERSION === "string" && !/older than this/.test(r2.stderr));
  }
  // a `queued` frame (the plugin's run waits behind another in that file) is said once; `start` never is.
  console.log("\ncli pull — queued behind another run:");
  {
    const dir = path.join(tmp, "queued");
    fs.mkdirSync(dir);
    const plugin = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, {
      exportNode: (_a, ctx) => {
        ctx.progress({ phase: "queued" });
        ctx.progress({ phase: "queued" });
        ctx.progress({ phase: "start" });
        return nodeReply();
      },
    });
    const r = await dtwin(dir, ["pull", "out", "--node", "1:2", "--timeout", "30"]);
    plugin.stop();
    const said = r.stderr.split("\n").filter((l) => /queued behind another export in that file/.test(l));
    check("the pull still succeeds", r.code === 0);
    check("stderr has the queued line exactly once (two frames sent)", said.length === 1 && /^\[dtwin\] queued behind another export in that file — waiting \(up to --timeout\)/.test(said[0] ?? ""));
    const dir2 = path.join(tmp, "started");
    fs.mkdirSync(dir2);
    const p2 = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, { exportNode: (_a, ctx) => { ctx.progress({ phase: "start" }); return nodeReply(); } });
    const r2 = await dtwin(dir2, ["pull", "out", "--node", "1:2", "--timeout", "30"]);
    p2.stop();
    check("a `start` frame alone prints no queued line", r2.code === 0 && !/queued/.test(r2.stderr));
    check("without DTWIN_TIMINGS no timings record is printed", !/\[dtwin\] timings /.test(r.stderr + r2.stderr));
  }
  // DTWIN_TIMINGS (bridge/src/timings.ts): an opt-in stage record — phases by arrival, payload size, peak RSS — and
  // never a name, a key or document content.
  console.log("\ncli pull — DTWIN_TIMINGS stage record:");
  {
    const dir = path.join(tmp, "timings");
    fs.mkdirSync(dir);
    const svgText = "<svg><path d=\"M0 0h4\"/></svg>";
    const reply = (): ScreenReply => {
      const r = nodeReply();
      r.assets = [refAsset, { id: "1:3", name: "Secret Layer Name", format: "svg", file: "glyph.svg", text: svgText }];
      return r;
    };
    const plugin = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, {
      exportNode: async (_a, ctx) => {
        ctx.progress({ phase: "queued" });
        await sleep(60);
        ctx.progress({ phase: "start" });
        ctx.progress({ phase: "page", page: { index: 1, of: 1, name: "Private Page Name" }, nodes: 3 });
        ctx.progress({ phase: "assets", nodes: 3, assets: 1 });
        ctx.progress({ phase: "assets", nodes: 3, assets: 2 });
        return reply();
      },
    });
    const file = path.join(dir, "timings.jsonl");
    const r = await runDtwin(["pull", "out", "--node", "1:2", "--timeout", "30"], { cwd: dir, env: bridgeEnv({ port: PORT, token: TOKEN, set: { DTWIN_TIMINGS: file } }), timeoutMs: 40_000 });
    plugin.stop();
    const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n") : [];
    const rec = lines.length === 1 ? json(lines[0] ?? "") : null;
    const phases = rec && Array.isArray(rec.phases) ? rec.phases as Array<{ phase: string; ticks: number; firstMs: number }> : [];
    const payload = rec && rec.payload && typeof rec.payload === "object" ? rec.payload as { assets: number; assetBytes: number } : null;
    check(`one record is appended to the DTWIN_TIMINGS file (got ${lines.length})`, r.status === 0 && rec !== null && rec.schema === "designtwin/timings@1");
    check(`…phases in arrival order with their tick counts (got ${JSON.stringify(phases.map((p) => [p.phase, p.ticks]))})`,
      JSON.stringify(phases.map((p) => [p.phase, p.ticks])) === '[["queued",1],["start",1],["page",1],["assets",2]]');
    // exportMs is the done line's Date.now() figure (whole ms), queueMs a performance.now() span: allow that granularity
    check(`…the queue wait is the time to the first non-queued tick (got ${String(rec?.queueMs)} ms of ${String(rec?.exportMs)} ms)`,
      typeof rec?.queueMs === "number" && rec.queueMs >= 50 && rec.queueMs <= Number(rec.exportMs) + 2);
    check(`…the payload: 2 assets, their decoded bytes (got ${JSON.stringify(payload)})`,
      payload !== null && payload.assets === 2 && payload.assetBytes === Buffer.from(png, "base64").length + Buffer.byteLength(svgText));
    check("…the connect/export/write split and a peak RSS", typeof rec?.exportMs === "number" && typeof rec.writeMs === "number" && typeof rec.connectMs === "number" && typeof rec.peakRssBytes === "number" && rec.peakRssBytes > 0);
    check("…and no file, page or layer name, file key or content", !/Sample App|KEYA|Private Page Name|Secret Layer Name|Sample Frame|<svg/.test(lines.join("\n")));
    check("the ordinary done line is still printed", /\[dtwin\] done in /.test(r.stderr));
  }
  // The pure formatter: the daemon variant, and the hint at >= 5 s of connect wait.
  {
    const slow = { totalMs: 27200, connectMs: 24100, exportMs: 2800, writeMs: 300, viaDaemon: false };
    const own = formatDone(slow);
    check("formatDone: a 24 s connect wait prints the line and the reconnect hint naming `dtwin serve` (on every OS)",
      own[0] === "done in 27.2s — waited 24.1s for the plugin to connect · export 2.8s · write 0.3s" && own.length === 2 && /reconnecting/.test(own[1] ?? "") && /dtwin serve/.test(own[1] ?? ""));
    check("formatDone: 4.9 s of wait → no hint; 5.0 s → hint",
      formatDone({ totalMs: 6000, connectMs: 4900, exportMs: 1000, writeMs: 0, viaDaemon: false }).length === 1 && formatDone({ totalMs: 6000, connectMs: 5000, exportMs: 1000, writeMs: 0, viaDaemon: false }).length === 2);
    const via = formatDone({ totalMs: 3100, connectMs: 0, exportMs: 2800, writeMs: 300, viaDaemon: true });
    check("formatDone: via the daemon there is no connect-wait claim and no hint", via.length === 1 && /via the running daemon/.test(via[0] ?? "") && !/waited/.test(via[0] ?? "") && /2\.8s · write 0\.3s/.test(via[0] ?? ""));
    // the daemon waits for its plugin inside the request, so "no reconnect" can be false.
    check("formatDone: via the daemon, no '(no reconnect)' claim; the export figure says it includes any plugin wait",
      via[0] === "done in 3.1s — via the running daemon · export (incl. any wait for the plugin) 2.8s · write 0.3s");
    // timings.ts: where a record goes, and a base64 payload's decoded size without decoding it
    const to = (v: string | undefined): string => JSON.stringify(timingsTarget({ DTWIN_TIMINGS: v }));
    check("timingsTarget: unset/''/0/false → off; 1/true → stderr; anything else → that file",
      to(undefined) === "null" && to("") === "null" && to("0") === "null" && to("false") === "null" && to("1") === '"stderr"' && to("TRUE") === '"stderr"' && to("/tmp/t.jsonl") === '{"file":"/tmp/t.jsonl"}');
    check("base64Bytes matches the decoded length with 0, 1 and 2 padding characters",
      [0, 1, 2, 3, 4, 5, 31, 32, 33].every((n) => base64Bytes(Buffer.alloc(n, 7).toString("base64")) === n));
  }

  // the screenshot JSON carries the node size, the scale and the PNG's own size.
  console.log("\ncli pull — screenshot size:");
  {
    const dir = path.join(tmp, "shot");
    fs.mkdirSync(dir);
    const plugin = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, { screenshot: () => shotReply({ w: 1440, h: 1236, scale: 1.4222 }) });
    const r = await dtwin(dir, ["screenshot", "1:2", "shots", "--timeout", "30"]);
    plugin.stop();
    const j = json(r.stdout);
    check("the command succeeds and writes the PNG", r.code === 0 && fs.existsSync(path.join(dir, "shots", "assets", "1_2_ref.png")));
    check("stdout JSON has w, h, scale from the plugin", !!j && j.w === 1440 && j.h === 1236 && j.scale === 1.4222);
    check("…and png:{w:4,h:3} read from the bytes", !!j && JSON.stringify(j.png) === JSON.stringify({ w: 4, h: 3 }));
    check("…plus the existing id/name/type/reference", !!j && j.id === "1:2" && j.name === "Sample Frame" && j.type === "FRAME" && j.reference === "assets/1_2_ref.png");
    check("the screenshot run also ends with the timing line", /\[dtwin\] done in \d+\.\ds — waited/.test(r.stderr));
  }
  {
    // An older plugin sends no w/h/scale: the keys are omitted (never null), png still comes from the bytes.
    const dir = path.join(tmp, "shot-old");
    fs.mkdirSync(dir);
    const plugin = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, { screenshot: () => shotReply({}) });
    const r = await dtwin(dir, ["screenshot", "1:2", "shots", "--timeout", "30"]);
    plugin.stop();
    const j = json(r.stdout);
    check("an older plugin (no w/h/scale): those keys are absent, png is still there", !!j && !("w" in j) && !("h" in j) && !("scale" in j) && JSON.stringify(j.png) === JSON.stringify({ w: 4, h: 3 }));
  }

  // --changes: the plugin's change feed after --since, with its summary, printed as JSON; nothing written.
  console.log("\ncli pull — --changes:");
  {
    const dir = path.join(tmp, "changes");
    fs.mkdirSync(dir);
    const at = "2026-12-20T10:00:00.000Z";
    const recs: ChangeRecord[] = [
      { seq: 4, at, kind: "node", type: "create", id: "7:1", name: "Banner", nodeType: "FRAME", page: "Home", pageId: "0:1", parentId: "0:1", origin: "local" },
      { seq: 5, at, kind: "node", type: "change", id: "5:1", name: "Card", nodeType: "FRAME", page: "Home", pageId: "0:1", properties: ["fills"], origin: "remote" },
      { seq: 6, at, kind: "node", type: "delete", id: "5:9", nodeType: "TEXT", page: "Home", pageId: "0:1", origin: "local" },
      { seq: 7, at, kind: "style", type: "change", id: "S:ab", name: "Brand/Accent", styleType: "PAINT", properties: ["paint"], origin: "local" },
    ];
    const asked: unknown[] = [];
    const reply = (since: number | undefined): ChangesReply => ({ cursor: 7, oldest: 4, dropped: since === undefined, watching: { startedAt: at, pages: [{ page: "Home", pageId: "0:1" }] },
      changes: recs.filter((r) => r.seq > (since ?? 0)) });
    const plugin = dialPlugin({ instanceId: "fig-a", file: "Sample App", fileKey: "KEYA" }, {
      getChanges: (a) => { asked.push(a); return reply(typeof a.since === "number" ? a.since : undefined); },
    });
    const r = await dtwin(dir, ["--changes", "--since", "3", "--timeout", "30"]);
    const r2 = await dtwin(dir, ["changes", "--timeout", "30"]);
    plugin.stop();
    const j = json(r.stdout);
    const summary = j && typeof j.summary === "object" && j.summary !== null ? JSON.stringify(j.summary) : "";
    check("the command succeeds and sends getChanges {since: 3}", r.code === 0 && JSON.stringify(asked[0]) === JSON.stringify({ since: 3 }));
    check("stdout: cursor, oldest, dropped, watching, summary, changes — and nothing else", !!j && Object.keys(j).join() === "cursor,oldest,dropped,watching,summary,changes" && j.cursor === 7 && j.dropped === false);
    check("the summary: created, changed with properties, deleted, the style", summary.includes('"created":[{"id":"7:1","name":"Banner"') && summary.includes('"changed":[{"id":"5:1"') && summary.includes('"properties":["fills"]')
      && summary.includes('"deleted":[{"id":"5:9"') && summary.includes('"styles":{"created":[],"changed":[{"id":"S:ab"'));
    check("the records are passed through", !!j && Array.isArray(j.changes) && j.changes.length === 4);
    check("stderr says the next call", r.stderr.includes("next: dtwin --changes --since 7"));
    check("nothing is written to disk", fs.readdirSync(dir).length === 0);
    check("`dtwin changes` without --since sends no cursor, and says when changes were dropped", r2.code === 0 && JSON.stringify(asked[1]) === "{}" && json(r2.stdout)?.dropped === true && r2.stderr.includes("! dropped"));
  }

  // Which file a command is routed to, what whoami's socket half describes, and a plugin that connected and
  // left are the route's rules, checked against both adapters in bridge-route.test.ts; this suite keeps the
  // CLI's own surface (the lines it prints, its exit codes) and one whoami through a daemon end to end.
  // Commands started while another one runs, and all at the same moment (#489): one of them has the port, the rest go
  // through it, and a command goes on when the one that had the port has ended or was killed.
  console.log("\ncli pull — several commands at once:");
  {
    const dir = path.join(tmp, "held");
    fs.mkdirSync(dir);
    const own = (name: string): NodeJS.ProcessEnv => {
      const t = path.join(tmp, name);
      fs.mkdirSync(t);
      return bridgeEnv({ port: PORT, token: TOKEN, set: { TMPDIR: t, TEMP: t, TMP: t, XDG_RUNTIME_DIR: "", DT_TEST_PEERS: "1" } });
    };
    const answers: Handlers = { whoami: () => whoamiReply("fig-a", "App Alpha", "KEYA") };
    const alpha = { instanceId: "fig-a", file: "App Alpha", fileKey: "KEYA" };
    const env = own("h1");
    const holder = startChild([DTWIN, "whoami", "--timeout", "30"], { cwd: dir, env });
    try {
      check("fixture: a one-shot whoami (no plugin yet) holds 8789", await holder.waitFor(/listening on ws:\/\/localhost:8789/, 10_000));
      const second = startChild([DTWIN, "whoami", "--timeout", "30"], { cwd: dir, env });
      check("a second command goes through the first one's bridge", await second.waitFor(/using the running daemon/, 10_000) && !/already in use/.test(second.stderr()));
      holder.kill("SIGKILL");
      await holder.done;
      const plugin = dialPlugin(alpha, answers);
      const r = await second.done;
      plugin.stop();
      check(`the first is killed: the second takes the port and answers (exit ${r.status})`, r.status === 0 && /App Alpha/.test(r.stdout));
    } finally {
      holder.kill("SIGKILL");
      await holder.done;
    }
    const plugin = dialPlugin(alpha, answers);
    const env2 = own("h2");
    const all = await Promise.all([1, 2, 3, 4].map(() => runDtwin(["whoami", "--timeout", "30"], { cwd: dir, env: env2, timeoutMs: 40_000 })));
    plugin.stop();
    const failed = all.filter((r) => r.status !== 0).map((r) => `; one said: ${r.stderr.trim().split("\n").at(-1) ?? ""}`).join("");
    check(`four commands started together all answer (exits ${all.map((r) => r.status).join(", ")}${failed})`, all.every((r) => r.status === 0 && /App Alpha/.test(r.stdout)));
  }

  // `dtwin serve` says how long it holds the port, and which one: FIGMA_BRIDGE_PORT's, never a fixed number (#432). On
  // the ephemeral seam (server-core.ts), where the port still names every message but is not taken: so the default port's
  // text is checked too, without 8787 being free. Each has a temp dir and a token of its own, so a socket or pipe of its own;
  // the dir is short, because a socket path under macOS's own temp dir would pass the 103 bytes it allows.
  console.log("\ncli pull — serve names the port it holds:");
  await Promise.all([8787, PORT].flatMap((port) => ([
    [undefined, `[dtwin] It also shuts down after 120 min idle, so an abandoned daemon can't hold port ${port} forever (FIGMA_DAEMON_IDLE_MIN=0 disables).`],
    ["0", `[dtwin] Idle shutdown is DISABLED — remember to --stop it, or it holds port ${port} until you do.`],
  ] as const).map(async ([idle, line]) => {
    const own = fs.mkdtempSync(path.join(process.platform === "win32" ? os.tmpdir() : "/tmp", "dts-"));
    const serve = startChild([DTWIN, "serve"], { cwd: own, env: bridgeEnv({
      port, token: `${TOKEN}-${port}-${idle ?? "d"}`, unset: ["FIGMA_BRIDGE_TOKEN_FILE", "DTWIN_PORT", "FIGMA_DAEMON_IDLE_MIN"],
      set: { DT_TEST_EPHEMERAL_PORT: "1", TMPDIR: own, TEMP: own, TMP: own, XDG_RUNTIME_DIR: "", ...(idle === undefined ? {} : { FIGMA_DAEMON_IDLE_MIN: idle }) },
    }) });
    try {
      if (!await serve.waitFor(/(It also shuts down|Idle shutdown is DISABLED).*\n/, 20_000)) console.log("   (serve did not come up; stderr:)\n" + serve.stderr());
      const lines = serve.stderr().split(/\r?\n/);
      check(`FIGMA_BRIDGE_PORT=${port}, FIGMA_DAEMON_IDLE_MIN ${idle ?? "unset"}: the line names ${port}, the port it listens on`,
        lines.includes(line) && lines.some((l) => l.startsWith(`[dtwin] bridge listening on ws://localhost:${port} `)));
    } finally {
      serve.kill("SIGKILL");
      await serve.done;
      fs.rmSync(own, { recursive: true, force: true });
    }
  })));

  console.log("\ncli pull — through a daemon:");
  {
    const dir = path.join(tmp, "daemon");
    fs.mkdirSync(dir);
    // FIGMA_BRIDGE_TOKEN_FILE is left as it was (only DTWIN_PORT is unset), as before
    const serve = startChild([DTWIN, "serve"], { cwd: dir, env: bridgeEnv({ port: PORT, token: TOKEN, unset: ["DTWIN_PORT"] }) });
    try {
      let up = false;
      for (let i = 0; i < 60 && !up; i++) { await sleep(250); up = /"pid"/.test((await dtwin(dir, ["status"])).stdout); }
      check("the daemon came up on 8789", up);
      const a = dialPlugin({ instanceId: "fig-a", file: "App Alpha", fileKey: "KEYA" }, { whoami: () => whoamiReply("fig-a", "App Alpha", "KEYA"), exportNode: (_a, ctx) => { ctx.progress({ phase: "queued" }); return nodeReply(); } });
      await a.opened;
      const b = dialPlugin({ instanceId: "fig-b", file: "App Bravo", fileKey: "KEYB" }, { whoami: () => whoamiReply("fig-b", "App Bravo", "KEYB") });
      await b.opened;
      await sleep(300);
      const r = await dtwin(dir, ["whoami", "--client", "Bravo", "--timeout", "30"]);
      const j = json(r.stdout);
      const conn = j && j.connection && typeof j.connection === "object" ? Object.fromEntries(Object.entries(j.connection)) : null;
      // The connection comes from the daemon's status, narrowed to the addressed file; the timing line says it went via the daemon.
      check("through the daemon, `--client Bravo` → connection.connId is that file's", r.code === 0 && !!conn && typeof conn.connId === "string" && (conn.clients as Array<{ connId: string; file: string }>).find((c) => c.file === "App Bravo")?.connId === conn.connId && /the daemon/.test(String(j?.connectionFrom)));
      const p = await dtwin(dir, ["pull", "out", "--node", "1:2", "--client", "Alpha", "--timeout", "30"]);
      // the daemon waits for a not-yet-connected plugin inside the request, so the line claims no
      // "no reconnect" and labels the export figure as including any such wait.
      check("through the daemon the done line says so, with no connect-wait claim", p.code === 0 && /\[dtwin\] done in \d+\.\ds — via the running daemon · export \(incl\. any wait for the plugin\) \d+\.\ds · write \d+\.\ds/.test(p.stderr) && !/waited/.test(p.stderr) && !/no reconnect\)/.test(p.stderr));
      check("through the daemon the queued line is also printed once", (p.stderr.match(/queued behind another export in that file/g) ?? []).length === 1);
      a.stop(); b.stop();
    } finally {
      await dtwin(dir, ["stop"]);
      serve.kill("SIGKILL");
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

report();

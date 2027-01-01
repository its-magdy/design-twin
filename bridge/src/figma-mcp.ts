#!/usr/bin/env -S bun --no-install --no-env-file
// figma-mcp — WRITE plane (also exposes read tools).
// Exposes an MCP server to Claude Code over STDIO, and internally hosts the localhost WebSocket
// bridge the Figma plugin connects to. Use for code -> design (interactive authoring). For bulk
// reads prefer the dtwin CLI (files on disk).
//
// Run via .mcp.json: { "mcpServers": { "designtwin": { "type":"stdio",
//   "command":"<abs path to bun>", "args":["--no-install","--no-env-file","<abs path>/bridge/src/figma-mcp.ts"] } } }
// — Bun runs the TypeScript source directly, for an npm install and a repo checkout alike (the package
// ships src/; there is no build). `dtwin init --mcp` writes exactly that entry, naming the bun that ran
// it and the figma-mcp.ts beside it; the two flags are the shebang's (figma-pull.ts says why).
//
// ESM TypeScript like the rest of bridge/src/ (the MCP SDK is ESM-only). The bridge core and the other
// bridge modules are imported directly, typed by their own source.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, type ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { MCP_TOOLS, planeOf, type McpToolName } from "./mcp-tools.ts";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z, type ZodRawShape } from "zod";
import { nearestNames } from "./name-match.ts";

// The bridge core. `request`'s `timeoutMs` (3rd) is server-core's default-120s budget: exports on a
// real design-system file routinely run longer than that — the dtwin CLI scales its own default
// for the same reason — so the export tools below pass an explicit, larger budget rather than
// inheriting a default tuned for small commands like ping/getSelection. `target` (4th) selects WHICH
// connected Figma file the command goes to — a connId, a fileKey, or part of the file name. Omitted
// with one file connected, required with several (the bridge refuses rather than guessing; see
// server-core's resolveClient).
import { createBridge } from "./server-core.ts";
import { createRoute } from "./route.ts";
import type { RouteRequest, Upstream } from "./route.ts";
import { TIMEOUTS, NAMED_CLIENT_WAIT_MS, REVIEW_HOLD_MAX_MS, REVIEW_HOLD_MS } from "./timeouts.ts";
import { errMsg } from "./errmsg.ts";
import { runRead, tickMessage } from "./read-run.ts";
import type { ReadRun } from "./read-run.ts";
import type { ConnectionInfo, ProgressTick } from "./server-core.ts";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { ServerNotification, ServerRequest } from "@modelcontextprotocol/sdk/types.js";
// The command/reply contract shared with the plugin (commands.ts): every route request below is
// typed per command from it, so a tool cannot read a reply field the plugin never sends.
import { componentRootOf } from "./component-spec.ts";
import { swapBatchError } from "./swap-spec.ts";
import { otherAgeNote } from "./staleness.ts";
import { EDITS_OFF_MESSAGE, WRITE_OPS, WRITE_OP_NAMES, argsShapeError, isPending, unreviewedMessage, writeOpPreview, type Cmd, type Commands, type ExportReply, type WriteEffect, type WriteImpactReply, type WriteOp, type WriteOpName, type WriteReply, type WriteResult } from "./commands.ts";
import { RULE_TOKEN_MIN } from "./rule-spec.ts";
// TIMEOUTS is the per-command budget table shared with the dtwin CLI. Every EXPORT tool needs a
// budget well above server-core's 120s default (tuned for ping/getSelection, not for a walk of every
// node on a page) — a whole-file walk is the slow case, but a single big frame is the same shape of
// work, and inheriting the small default would make figma_export_url die at 120s on exactly the
// screen you most wanted. An export's tier is the read plan's (read-plan.ts, below), so this front-end
// cannot restate (or omit) a tier the CLI has.
// What an export tool SENDS — command, arguments, budget — is the read plan's (read-plan.ts), the same one
// the CLI sends; each tool's declared read options come from the scopes in the same registry rows.
import { MAX_SCREENSHOT_SCALE, planRead, readOptsFor } from "./read-plan.ts";
import type { PlanOf, ReadCmd, ReadPlan, ReadRefusal, ReadScopeKind } from "./read-plan.ts";
import { ifDefined } from "./json-util.ts";
import { changesView, fitChangesView } from "./change-feed.ts";
import type { ReadOptNameFor } from "./read-opts.ts";
import { parseNodeId, toNodeId } from "./node-id.ts";
import { routeForLink } from "./link-route.ts";
import { HEX_COLOR_RE, HEX_COLOR_HINT } from "./hex-color.ts";

// WHO holds the bridge. Port 8787 has one owner at a time, and this server does not insist on being it: with
// `dtwin serve` running, or a second Claude Code session open, it routes through that process's daemon socket; when
// it opens the bridge itself, it publishes it there so the NEXT session (or a `dtwin pull`) shares it instead of
// fighting for the port — and takes the bridge over when its owner goes. All of that is the bridge holder's
// "session" lifetime (bridge-holder.ts); this file only tells it when the client has left or a signal says stop.
import { bridgeHolder, daemonSide } from "./bridge-holder.ts";
import type { Holder } from "./bridge-holder.ts";
import { readSettings } from "./settings.ts";
import * as daemon from "./daemon.ts";
import { exitFlushed, installQueuedConsole } from "./stdio.ts";
import { clientPresence, processIO } from "./client-presence.ts";
import { presence as pluginPresence } from "./presence.ts";
import { pickClient, runPlugin, sentence, whoHolds } from "./hints.ts";
import { pluginSetup } from "./plugin-install.ts";
// The holder, made on first use from the settings this process was started with (startServer reads them first and
// exits on a bad port; a suite that loads this module in process has set its environment before the first call).
let holder: Holder | null = null;
function session(): Holder {
  if (holder) return holder;
  const r = readSettings();
  if (!r.ok) throw new Error(r.problem);
  holder = bridgeHolder("session", { settings: r.settings, createBridge, daemon: daemonSide, log: wlog });
  return holder;
}
// Every tool reaches the plugin through ONE route (route.ts), over whichever side holds the bridge — this
// process or a daemon (holder above, re-resolved per call). The route owns the rules, the same ones the CLI
// gets: a call with no `client`, or a bare c<N> connId, is resolved against what is connected now; a NAMED
// client (file name / fileKey) waits up to NAMED_CLIENT_WAIT_MS for that file — every open plugin window
// redials on its own clock (timeouts.ts PLUGIN_REDIAL_MS), so right after this process opened the bridge only
// one of two open files may have landed yet (seen live) — and then resolveClient reports whatever IS connected.
// Only an export hears progress ticks (withProgress relays them as notifications/progress, MCP spec 2025-06-18,
// basic/utilities/progress; through a daemon they come as progress frames, which also re-arm the socket's outer
// guard). No stall check: a long-lived server's connection is warm. Every reply is checked against commands.ts
// on arrival, and says WHICH connected file answered (null from a daemon too old to relay it) — what the export
// tools stamp as `sourceFile` and whoami describes. `signal` is the tool call's own: the SDK aborts
// `extra.signal` on notifications/cancelled, and stdin closing aborts every in-flight call (callSignal below);
// the plugin then gets a cancel frame for the request, whichever side holds the bridge.
const route = createRoute(() => session().upstream(), { connectWaitMs: 0, oneShot: false, namedWaitMs: NAMED_CLIENT_WAIT_MS });
/** A request's reply alone. */
const ask = async <C extends Cmd>(cmd: C, args: Commands[C]["args"], o: RouteRequest): Promise<Commands[C]["reply"]> => (await route.request(cmd, args, o)).reply;
// The socket half of whoami for `connId` — the connection a request was answered by, not the first live one — and
// who holds it, in the CLI's words (hints.ts whoHolds). Null from a daemon too old to relay its connection.
async function connectionInfo(connId: string | null): Promise<{ connection: ConnectionInfo | null; connectionFrom: string }> {
  const rc = await route.connectionInfo(connId);
  return { connection: rc.connection, connectionFrom: whoHolds(rc) };
}

// ---- result helpers ----
function textResult(obj: unknown): { content: [{ type: "text"; text: string }] } {
  return { content: [{ type: "text" as const, text: typeof obj === "string" ? obj : JSON.stringify(obj) }] };
}
// Takes the thrown value, not a pre-stringified message: the coercion lives once in server-core
// (`errMsg`) for the whole Bun side.
function errorResult(e: unknown) {
  return { content: [{ type: "text" as const, text: errMsg(e) }], isError: true as const };
}

// Every tool handler needs the same "turn a throw into an isError result" wrapper — a tool that
// forgets it throws through the MCP transport instead. Applying it at registration makes that
// impossible to forget and collapses each handler to its one expression.
const guarded = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A) => {
  try { return await fn(...a); } catch (e) { return errorResult(e); }
};

// Read results carry asset payloads (base64 PNG / SVG strings) that would dump megabytes of noise
// straight into the agent's context. Strip the payloads to a lightweight manifest — the figma-pull
// CLI is the path that actually writes asset bytes to disk.
/** An asset row with its bytes stripped: identity only. */
interface LightAsset { id: string; name: string; format: string; kind?: string }
function stripAssets(r: ExportReply): object {
  if (!("assets" in r)) return r; // a catalog-only pull carries no assets at all
  const light: Omit<typeof r, "assets"> & { assets: LightAsset[]; assetsNote?: string } =
    { ...r, assets: r.assets.map((a) => ({ id: a.id, name: a.name, format: a.format, ...(a.kind ? { kind: a.kind } : {}) })) };
  if (r.assets.length) light.assetsNote = "Asset bytes omitted from context — re-run with writeToDisk:true to write them to <outDir>/assets/.";
  return light;
}

// writeToDisk is the answer to the two things the in-context path cannot do: asset BYTES (stripAssets
// throws them away by design) and payloads past the MCP result cap (25k tokens by default, so a real
// page export is truncated). Writing the export and returning the compact index instead is also the
// cheaper path in context by a wide margin — the agent then Reads/Greps the files at whatever
// granularity it actually needs. It is opt-in, not the default, because a small selection export is
// genuinely more useful inline than as a file path — but only while it FITS. An inline result past the
// client's cap is not "more useful", it is cut off mid-JSON (a real design-system export measured
// 589 KB ≈ 147k tokens against a 25k cap). So an oversized inline result goes to disk on its own and
// says so; an explicit writeToDisk:false is refused with the size instead, never silently truncated.
//
// This matters more than it looks: the CLI cannot be used as the disk path WHILE the MCP server is
// running, because both call createBridge() and bind port 8787 — the second to start hits EADDRINUSE
// and exits (server-core.ts). Before this, an MCP-only session had no way to get assets at all.
import { writeAny, whenFree, assertInsideCwd, inlineLimitChars } from "./write-out.ts";
import { decideDelivery, describeWrite } from "./delivery.ts";
import { compactJsonWithin } from "./json-size.ts";
import { fitReply, saveReply, type FitOptions } from "./fit-reply.ts";
import { screenOutline } from "./outline.ts";
import type { OutlineLevel, OutlineSource } from "./outline.ts";
import { findMapFile } from "./project-layout.ts";
import { loadSpecFiles } from "./spec-file.ts";
import { inputIndex, loadSeedTokens, MAX_WRITE_OPS, seededPreview, seededReply } from "./seed-file.ts";
import { imagePreview, loadImageFiles } from "./image-file.ts";
import { loadSvgFiles, svgPreview } from "./svg-file.ts";
import { reviewDecision } from "./review-policy.ts";
import { lockedLine } from "./lock-spec.ts";
import type { SeedRecord } from "./seed-file.ts";
import { installOf } from "./install-layout.ts";
import { exportRoot, readComponentCatalog } from "./export-reader.ts";
import type { Stamped } from "./write-out.ts";
import type { CatalogComponent, ComponentDetailFile } from "./doc-types.ts";

// stderr, never stdout: stdout IS the MCP stdio transport, and a stray line there corrupts the
// protocol stream.
const wlog = (m: string) => console.error("[figma-mcp] " + m);

// MCP progress (spec 2025-06-18, basic/utilities/progress): "When a party wants to receive progress
// updates for a request, it includes a progressToken in the request metadata", and the receiver MAY
// then send notifications/progress carrying that token, where "The progress value MUST increase with
// each notification". The plugin's relayed progress ticks become those notifications — progress is a
// running tick count (the plugin's own counters can reset per page), the message says where the walk
// is. No token, no listener: nothing is sent to a client that did not ask.
//
// Ordering: the bridge hands a tick to the callback synchronously from the socket's message handler
// (the WebSocket's when this process holds the bridge; the daemon socket's reader, frame by frame and
// always ahead of the reply frame, when a daemon does), so a tick and the reply that lands in the same event-loop turn would otherwise race — the tool
// result could reach stdout before the last notification, which the client then drops (it does not
// know the token any more). The SDK's own progressExample.js `await`s each sendNotification; a callback cannot,
// so `withProgress` collects every send and awaits them all before the tool result is returned (the
// stdio transport's send() resolves once the frame is written, so the order on the wire is
// notifications first, result last). A send that fails (the client went away) is swallowed: the
// export itself carries on and its result is still the answer.
type ToolExtra = RequestHandlerExtra<ServerRequest, ServerNotification>;
type OnTick = (t: ProgressTick) => void;
async function withProgress<R>(extra: ToolExtra | undefined, run: (onTick: OnTick | undefined) => Promise<R>): Promise<R> {
  const progressToken = extra?._meta?.progressToken;
  if (!extra || progressToken === undefined) return run(undefined);
  let progress = 0;
  // Spec (basic/utilities/progress): "Progress notifications MUST stop after completion" — and Claude Code
  // has torn a stdio server down over a notification whose token was no longer in flight. So a
  // tick that lands once run() has settled (a late frame from the plugin or the daemon), or after the call
  // was cancelled, is dropped here; no notification ever carries a `total`, so none reads as a final one.
  let settled = false;
  const pending: Promise<void>[] = [];
  const onTick: OnTick = (t) => {
    if (settled || extra.signal.aborted || presence.gone.aborted) return;
    pending.push(extra.sendNotification({ method: "notifications/progress", params: { progressToken, progress: ++progress, message: tickMessage(t) } })
      .catch(() => { /* the client went away; the export itself carries on */ }));
  };
  try {
    return await run(onTick);
  } finally {
    settled = true;
    // Every entry already has its rejection handled, so this never throws and never masks run()'s
    // own error; it only holds the result until the last notification is on the wire.
    await Promise.all(pending);
  }
}

// Whether the MCP client is still there (client-presence.ts): stdin ending or closing, a write to stdout finding it
// gone, or a signal — whichever comes first — aborts `presence.gone`, which every tool call's bridge requests carry
// beside the SDK's own per-call signal; what the process does then is the bridge holder's decision (clientLeft).
const presence = clientPresence(processIO(), () => session());
const callSignal = (extra: ToolExtra | undefined): AbortSignal => (extra ? AbortSignal.any([extra.signal, presence.gone]) : presence.gone);

/** The two writeShape arguments every export tool reads — what Zod parses them to, not a restatement. */
type WriteArgs = z.output<z.ZodObject<typeof writeShape>>;

// One export, run (read-run.ts): the read plan sent to the file the call names, its ticks relayed as progress
// notifications, cancelled with the call, timed, and stamped with WHICH connected file answered — the same
// `sourceFile` the CLI writes (figma-pull.ts), on written and inline results alike.
function pull<C extends ReadCmd>(extra: ToolExtra | undefined, plan: PlanOf<C>, client: string | undefined, { progress = true, link }: { progress?: boolean; link?: string } = {}): Promise<ReadRun<C>> {
  const run = (onTick: OnTick | undefined): Promise<ReadRun<C>> => runRead(routeForLink(route, link), plan, { target: client, onProgress: onTick, signal: callSignal(extra) });
  return progress ? withProgress(extra, run) : run(undefined);
}

// The most recent write THIS server made (per process — gone on restart). figma_status reports
// it beside lastScreenExport (which is read from disk), so an agent can see what an implicit spill touched.
// `prevKept`: how many .prev copies an implicit full/design-system spill kept (0 when none differed).
interface LastWrite { tool: string; at: string; implicit: boolean; file: string; prev?: string; prevKept?: number }
let lastWrite: LastWrite | null = null;

// An outDir the caller NAMED (or a writeToDisk:true, which writes to the default) is
// checked BEFORE the export, so a refused path costs no plugin walk — the plugin is never asked.
// exportResult still checks again after it (the one case left: FIGMA_EXPORT_DIR alone plus an implicit
// spill — pre-checking that would refuse every inline call for a user whose env names a directory
// outside the project). writeToDisk:false writes nothing, so its outDir is not checked.
function preflightOut(a: WriteArgs): void {
  // `outDir: ""` is not a named outDir: resolveOutDir treats it as absent too (the env/default dir).
  if (a.writeToDisk === true || (a.writeToDisk !== false && !!a.outDir)) assertInsideCwd(a.outDir);
}

// One export, delivered: the pure step (delivery.ts) decides inline / written / refused and words the note, from the
// change report write-out returns for an implicit spill; this does the measuring, the writing and the bookkeeping.
async function exportResult(tool: string, a: WriteArgs, run: ReadRun<ReadCmd>, opts?: { scale?: number | undefined }) {
  const r: Stamped<ExportReply> = run.reply;
  // The clock rides along inline too (top level); `write` is 0 — nothing was written. The text only when it fits: a
  // real export is tens of megabytes, so the size is measured without serialising it.
  const d = decideDelivery(a.writeToDisk, (limit) => compactJsonWithin({ ...stripAssets(r), durationMs: run.durationMs() }, limit), inlineLimitChars());
  if (d.kind === "refuse") throw new Error(d.message);
  if (d.kind === "inline") return textResult(d.text);
  // Validate BEFORE writing anything: a rejected outDir must not leave a half-written export behind.
  // guarded() turns the throw into an isError result naming the offending path.
  const dir = assertInsideCwd(a.outDir);
  // An IMPLICIT spill must not silently replace what is on disk: it keeps `.prev` copies (keepPrev), and the change
  // report says which — kept, replaced, and the earlier ones still there. An explicit write keeps nothing.
  // Another process may be writing there (a CLI pull): waited for without blocking this server (whenFree).
  const { changes, ...written } = await whenFree(() => run.write((stamped) => writeAny(a.outDir, stamped, wlog, { scale: opts && opts.scale, keepPrev: d.implicit, lockWaitMs: 0 })));
  const wrote = written.wrote;
  const said = describeWrite(d, "screen" in wrote ? { kind: "screen", dir, screen: wrote.screen, changes }
    : "reference" in wrote ? { kind: "screenshot", dir, reference: wrote.reference, changes }
    : { kind: "export", dir, changes });
  lastWrite = { tool, at: new Date().toISOString(), implicit: d.implicit, file: said.file, ...ifDefined("prev", said.prev), ...ifDefined("prevKept", said.prevKept) };
  // A screenshot's node size and render scale (from the plugin; absent from an older one) beside the
  // PNG's own pixel size (writeScreenshot reads it from the bytes).
  const shot = "reference" in r ? { ...ifDefined("w", r.w), ...ifDefined("h", r.h), ...ifDefined("scale", r.scale) } : {};
  return textResult({ ...shot, ...written, durationMs: run.durationMs(), note: said.note });
}

// A screen read's default answer: its outline (outline.ts), never bigger than the client's limit. `format:"json"` and
// writeToDisk:true take the JSON path above unchanged. The JSON keeps deciding what is written: a screen too big
// to return as JSON still spills to disk on its own (a read of it took minutes, and the files are the source of truth),
// and its outline then comes beside that index. writeToDisk:false never writes, so it gets the outline alone.
async function screenAnswer(tool: string, a: WriteArgs & { format?: "outline" | "json" | undefined }, run: ReadRun<ReadCmd>) {
  const r: Stamped<ExportReply> = run.reply;
  if (a.format === "json" || a.writeToDisk === true || !("screen" in r)) return exportResult(tool, a, run);
  const limit = inlineLimitChars();
  const source: OutlineSource = { screen: r.screen, screenName: r.screen.screen || r.screenName, sourceFile: r.sourceFile, variableCount: r.variables?.variables?.length, assetCount: r.assets?.length };
  const durationMs = run.durationMs().total;
  const onward = `format:"json" returns the raw node JSON inline when it fits; writeToDisk:true writes the full JSON export, the source of truth, with its assets.`;
  const more = (level: OutlineLevel) => (level === "sections" ? `call ${tool === "figma_export_url" ? "this tool" : "figma_export_url"} with a section's id for its outline; ` : "") + onward;
  const fits = compactJsonWithin({ ...stripAssets(r), durationMs: run.durationMs() }, limit) !== null;
  if (fits || a.writeToDisk === false) {
    const outline = screenOutline(source, { limit, more, durationMs });
    return outline ? textResult(outline.text) : exportResult(tool, a, run);
  }
  const written = await exportResult(tool, a, run);
  const index = written.content[0].text;
  const outline = screenOutline(source, { limit: limit - index.length - 1, more, durationMs });
  return outline ? { content: [written.content[0], { type: "text" as const, text: outline.text }] } : written;
}

const formatShape = {
  format: z.enum(["outline", "json"]).optional().describe("How a screen comes back inline. Default \"outline\": one line per node with repeated styles hoisted, falling back to layout only, then a list of sections, when it is too big (the first line names the level; the text says how to get more). \"json\": the raw node JSON, as it is written to disk. A screen too big to return as JSON is still written to disk on its own."),
};

// Shared by every export tool, so the pair cannot end up declared on some and not others — the exact
// failure mode the readOptsShape comment below records for skipAssets (an option a tool forgets to declare was silently
// dropped before the handler saw it; it is refused by name now, registerTool).
// WHICH connected Figma file a tool talks to. Declared on every tool that reaches the plugin, for the
// same reason writeShape is shared: a tool that forgets to declare it would refuse `client`, and could not be pointed at
// one of several connected files.
// An array parameter that also accepts what some clients actually send for one — a JSON-encoded array
// string ('["1:2"]'; Claude Code has stringified array/object args on their way to tools/call)
// or a bare string where a one-element array was meant — including one that starts with "[" but does not
// parse as a JSON array (a page named "[WIP] Screens"). Anything else (a number, an object) reaches z.array
// unchanged and fails its validation. The
// advertised JSON Schema is still the inner `type: "array"` (zod's pipe emits its input side's target —
// mcp-smoke checks it through listTools), so a well-behaved client sees no change.
function tolerantStringArray() {
  return z.preprocess((v: unknown): unknown => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (!t.startsWith("[")) return [v];
    // a page literally named "[WIP] Screens" is not JSON (or not an array): it is still one bare name
    try { const p: unknown = JSON.parse(t); return Array.isArray(p) ? p : [v]; } catch { return [v]; }
  }, z.array(z.string()));
}

const clientShape = {
  client: z.string().optional().describe("WHICH connected Figma file to talk to — a connId (from figma_list_clients), a fileKey, or part of the file's name. The bridge accepts one connection per open Figma file, so a design file and the library it draws on can both be connected at once. Omit with one file connected, or for a link. With several, omitting is an ERROR listing the choices rather than a guess — an export from the wrong file is indistinguishable from a correct one."),
};

const writeShape = {
  writeToDisk: z.boolean().optional().describe("Write the export to disk and return a compact index (counts + file paths) instead of the node payloads. REQUIRED to get asset bytes — they are never returned inline — and the right choice for anything beyond one small frame. Omitted: a result that fits the client's output cap comes back inline, a larger one is written to disk automatically (the note says so). false: never write — a result too large to return is an error."),
  outDir: z.string().optional().describe("Directory for writeToDisk, relative to the directory this MCP server was started in (i.e. your project). Default: FIGMA_EXPORT_DIR or 'design/export'."),
};

// ---- read options, per export tool (opt-in; each costs extra Plugin-API work) ----
// DERIVED from bridge/src/read-opts.ts — the ONE registry the CLI flag table and the plugin's own run reads
// come from too — rather than a fifth hand-written list of the same names and help text. A restated
// literal is how skipAssets went missing on two of the three export tools: an option a tool's schema does not
// declare never reaches its handler (dropped silently then, refused by name now: registerTool). Each tool declares exactly the options its read scope takes (the rows' `scopes`),
// so what reaches the handler is what the read plan forwards.
function readOptsShapeFor<K extends ReadScopeKind>(kind: K): Record<ReadOptNameFor<K>, z.ZodOptional<z.ZodBoolean>> {
  return Object.fromEntries(readOptsFor(kind).map((o) => [o.name, z.boolean().optional().describe(o.describe)])) as Record<ReadOptNameFor<K>, z.ZodOptional<z.ZodBoolean>>;
}

// The read plan, or a refusal: unreachable while each tool declares only its scope's options (the rest is
// refused first), and an error naming them if a schema ever declares more than its scope takes.
function planned<P extends ReadPlan>(p: P | ReadRefusal): P {
  if ("refused" in p) throw new Error(`${p.refused.join(", ")} ${p.refused.length > 1 ? "are read options" : "is a read option"} that a ${p.scope} export does not read`);
  return p;
}

const READ_ONLY = { readOnlyHint: true } as const;

// figma_status reports the verdict on the export on disk (export-verdict.ts — the one `dtwin doctor` formats) so an
// agent can see how stale, and how mixed, its LAST EXPORT is without shelling out. That is distinct from bridge
// connectivity, so nothing exported is not an error, just `snapshot: null`.
import { readExportVerdict, statusSnapshot } from "./export-verdict.ts";

// The version the server reports in its MCP `initialize` answer: the package's own, never a literal that
// drifts from it.
import pkg from "../package.json" with { type: "json" };
const server = new McpServer({ name: "designtwin", version: pkg.version }, {
  instructions: "An answer too long to return whole is shortened, never cut mid-JSON: `shortened` comes first, says how much each list is missing (`leftOut`) and names a `file` with the whole answer. Read that file (offset and limit, or a search) before you conclude that something is not there.",
});

// The one place every answer leaves by, an error and the SDK's own refusal of bad arguments included: no answer is longer
// than the client takes inline (fit-reply.ts). Set where the SDK sets its tools/call handler, so no tool can go round it.
const NARROWER: { [T in McpToolName]?: string } = {
  figma_list_pages: "Or ask for less: depth 1 gives every page without its frames, and figma_list_children {nodeId: <page id>} the frames of one page.",
  figma_list_children: "Or name a row's id to figma_list_children for what is inside it.",
};
const setHandler = server.server.setRequestHandler.bind(server.server);
server.server.setRequestHandler = ((schema: typeof CallToolRequestSchema, handler: Parameters<typeof setHandler<typeof CallToolRequestSchema>>[1]) => {
  if (schema !== CallToolRequestSchema) { setHandler(schema, handler); return; }
  setHandler(schema, async (req, extra) => {
    const r = await handler(req, extra);
    const tool = req.params.name;
    const save: FitOptions["save"] = (text, ext) => saveReply(planeOf(tool) === undefined ? "answer" : tool, () => assertInsideCwd(), text, ext);
    let room = inlineLimitChars();
    if ("content" in r && Array.isArray(r.content)) {
      for (const c of r.content as Array<{ type: string; text?: string }>) {
        if (c.type !== "text" || c.text === undefined) continue;
        c.text = fitReply(c.text, { limit: Math.max(room, 0), save, narrower: planeOf(tool) === undefined ? undefined : NARROWER[tool as McpToolName] });
        room -= c.text.length;
      }
    }
    return r;
  });
}) as typeof server.server.setRequestHandler;

// Every tool is registered through here, by a name in MCP_TOOLS (mcp-tools.ts, the list `dtwin mcp --help` and the
// docs test read): a registration whose readOnlyHint disagrees with the list's plane stops the server at start-up, and
// so does a tool in the list that was never registered (checked once all are, below).
const registered = new Set<McpToolName>();
// The arguments are STRICT: one the tool does not declare is refused by name, before the handler runs. Zod's default
// strips it instead, and `figma_write {ops, dry_run: true}` was then a real write. A tool that takes none is given an
// empty object to be strict about (the SDK checks nothing otherwise).
function registerTool<S extends ZodRawShape>(
  name: McpToolName,
  config: { description: string; inputSchema?: S; annotations: ToolAnnotations },
  cb: ToolCallback<ReturnType<typeof z.strictObject<S>>>,
): void {
  if ((config.annotations.readOnlyHint === true) !== (planeOf(name) === "read")) throw new Error(`${name}: its readOnlyHint disagrees with its plane in MCP_TOOLS (${planeOf(name) ?? "?"})`);
  registered.add(name);
  const shape = (config.inputSchema ?? {}) as S;
  const inputSchema = z.strictObject(shape, { error: (issue) => (issue.code === "unrecognized_keys" ? unknownArgs(name, issue.keys, Object.keys(shape)) : undefined) });
  server.registerTool<ZodRawShape, typeof inputSchema>(name, { description: config.description, annotations: config.annotations, inputSchema }, cb);
}
/** Why a call with arguments the tool does not take is refused: each by name, with the one it was likely meant to be. */
function unknownArgs(tool: McpToolName, keys: readonly string[], known: readonly string[]): string {
  const said = keys.map((k) => {
    const near = nearestArg(k, known);
    return `\`${k}\`${near === null ? "" : ` (did you mean \`${near}\`?)`}`;
  });
  return `${tool} does not take ${said.join(", ")}; its arguments are ${known.length ? known.join(", ") : "none"}. Nothing was run${planeOf(tool) === "write" ? " and nothing in the file was changed" : ""}.`;
}
/** An argument name without its case, dashes and underscores: `dry_run`, `dry-run` and `DryRun` are all `dryRun`. */
const plainArg = (k: string): string => k.replace(/[-_\s]/g, "").toLowerCase();
function nearestArg(key: string, known: readonly string[]): string | null {
  return known.find((k) => plainArg(k) === plainArg(key)) ?? nearestNames(key, known)[0] ?? null;
}

registerTool(
  "figma_status",
  {
    description: "Check which Figma files are connected to the bridge, and which page each has open. Several files can be connected at once (one per open Figma file running the plugin) — the `clients` array lists them, and each row's connId is what you pass as `client` to every other tool. Also reports the export on disk, if any, as `snapshot`: the newest stamp's exportedAt/ageMs/sourceFile, `stale` (older than `staleAfterMs`), `sources` (the screens of each Figma file, and the design system, each with its own age) and `problems` (files there but unusable) — so an agent can tell whether it's about to read a stale or mixed snapshot — plus `lastScreenExport` (the newest screen in pages/index.json) and `lastWrite` (the last file this server wrote, and whether that was an implicit spill). When nothing is connected it also returns `setup`: whether the plugin's files are installed, the manifest to import, and the one-time import steps to walk the user through (the import itself is a click in Figma desktop that no tool can make; `dtwin plugin import` in a terminal does the rest).",
    inputSchema: { ...clientShape },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => {
    // One verdict on the export (export-verdict.ts) answers both the snapshot and the newest screen row (disk);
    // lastWrite is this server's own last write (session).
    const verdict = readExportVerdict(exportRoot());
    const snapshot = statusSnapshot(verdict);
    const ledger = { lastScreenExport: verdict.lastScreen, lastWrite };
    if (!(a && a.client)) {
      const { clients, notes, sure } = await route.listing();
      const p = pluginPresence(clients);
      const missing = notes.length ? { notes } : {};
      // Nothing connected may mean the plugin was never imported — a one-time click only the user can make, so
      // the agent gets the steps to walk them through (pluginSetup has no side effects: no clipboard, no app).
      if (p.kind === "none") return textResult({ connected: false, hint: sentence(runPlugin), ...missing, setup: pluginSetup(), snapshot, ...ledger });
      // With several connected, an unaddressed ping would be REFUSED — so report the roster instead of
      // failing. "Which files can I talk to?" is exactly what this tool is for.
      // The same with one listed and another that may be open where it cannot be seen (`notes`).
      if (p.kind === "ambiguous" || !sure) {
        return textResult({
          connected: true,
          clients,
          ...missing,
          snapshot,
          ...ledger,
          note: `${p.kind === "ambiguous" ? "Several Figma files are connected" : "Another Figma file may be open than the one listed (see notes)"}: on every tool call, ${pickClient}, or it will be refused rather than guess which file you meant.`,
        });
      }
    }
    // The ping comes BEFORE the roster is listed: the request wrapper above is where a named `client` is waited
    // for (NAMED_CLIENT_WAIT_MS, the same rule as `--client <name>`), and live (2026-09-25, §5.2c) right
    // after a bridge restart — every window mid-redial, nothing connected yet — the zero-clients early
    // return above answered `connected: false` in 10 ms for a file that landed two seconds later. With a
    // `client` the early returns are skipped, so the wait applies; listing after the ping also means the
    // roster shows the window the ping reached, identified. A bare connId never waits (resolveClient's
    // own refusal, as for every other tool).
    const pong = await ask("ping", {}, { timeoutMs: TIMEOUTS.command, target: a && a.client, signal: callSignal(extra) });
    const { clients, notes } = await route.listing();
    return textResult({ connected: true, clients, ...(notes.length ? { notes } : {}), ...pong, snapshot, ...ledger });
  })
);

// The discovery step for multi-file work: which files can I talk to, and what do I call them? Reads
// the bridge's OWN registry and never touches the plugin, so it answers instantly even while every
// connected file is mid-export — the same "cheap index you consult before committing" role
// figma_list_pages plays for a file's contents.
registerTool(
  "figma_list_clients",
  {
    description:
      "WHICH Figma files are currently connected to the bridge — the discovery step before addressing " +
      "one. Each row gives a connId (the routing key), the file name, its fileKey when available, the " +
      "open page, and how long it has been connected. Pass any of connId / fileKey / part of the file " +
      "name as `client` on the other tools. The bridge accepts one connection per open Figma file, so a " +
      "design file and the library it draws on can be driven in the same session without either " +
      "displacing the other. Costs nothing — it reads the bridge's own registry and never touches the " +
      "plugin, so it answers even while every connected file is busy with a long export.",
    annotations: READ_ONLY,
  },
  guarded(async () => {
    const { clients, notes } = await route.listing();
    return textResult({
      clients,
      count: clients.length,
      // What the list cannot show: a bridge that does not answer or has another token, a file that is not back yet.
      ...(notes.length ? { notes } : {}),
      // The EMPTY case has to explain itself: nothing connected is the normal state before the plugin
      // is opened, not a broken bridge.
      ...(clients.length ? {} : {
        note: `Nothing connected — ${runPlugin}: it connects and announces itself. You can run it in several files at once; each becomes a separate row here.`,
      }),
      ...(clients.some((c) => !c.identified) ? {
        identifiedNote: "A row with identified:false is connected but has not announced itself yet (or is an older plugin build that does not) — address it by connId.",
      } : {}),
    });
  })
);

// Identity of ONE connection. Distinct from figma_list_clients (which files are there?) — this asks a
// specific plugin instance who it is, which is how a runtime teardown is detected: the socket survives
// and the connId is unchanged, but the instanceId is new.
registerTool(
  "figma_whoami",
  {
    description:
      "Identity and liveness of ONE connected plugin: a per-run instanceId, the file/page name, whether " +
      "figma.fileKey is available, and how long its socket has been up. Use figma_list_clients to see " +
      "every connected file; use this to interrogate one of them. A CHANGED instanceId across two calls " +
      "addressing the same file means Figma tore down and re-ran the plugin runtime (the connection " +
      "survived, the runtime did not) — worth knowing if a long-idle file starts behaving oddly. Costs " +
      "nothing (no page load, no node walk, no assets).",
    inputSchema: { ...clientShape },
    annotations: READ_ONLY,
  },
  // `connection` describes the socket that ANSWERED, not whichever file connected first.
  guarded(async (a, extra) => {
    const sent = await route.request("whoami", {}, { target: a && a.client, signal: callSignal(extra) });
    return textResult({ plugin: sent.reply, ...(await connectionInfo(sent.client ? sent.client.connId : null)) });
  })
);

registerTool(
  "figma_get_selection",
  {
    description: "List the currently selected nodes (id, name, type) in a connected Figma file.",
    inputSchema: { ...clientShape },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => textResult(await ask("getSelection", {}, { timeoutMs: TIMEOUTS.command, target: a && a.client, signal: callSignal(extra) })))
);

// The plugin's live change feed (figma-plugin/src/change-feed.ts) with its summary: which nodes and styles to re-pull.
registerTool(
  "figma_get_changes",
  {
    description:
      "What changed in the open file since the plugin started (its live change feed), as {cursor, oldest, dropped, watching, summary, changes}. " +
      "`summary` lists nodes created / deleted / changed (with the properties) / transient, and the same for styles; `changes` are the records. " +
      "The loop: keep `cursor` and pass it as `since` next time; re-pull a changed node with figma_export_url (a created one: its parentId) or its page, " +
      "and on dropped:true (records missed: the feed keeps the last 1000, or the plugin restarted) re-pull what you depend on. " +
      "Re-pull too a page marked `partial` in `watching.pages` (watched only after your cursor), and, when the reply has `omitted` " +
      "(too big to inline: records or summary entries left out), every page in `watching.pages` — or read it all with `dtwin changes`. " +
      "Under a very small output limit the reply is only {cursor, dropped:true}. " +
      "Limits: only pages that have been the current page since the plugin started, or that a review card removing a layer there waited on, are watched (`watching.pages`); nothing before it started; " +
      "styles are this file's own, never a library's; a delete names only the removed top node, not its children. Costs nothing (no node read).",
    inputSchema: {
      ...clientShape,
      since: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().describe("Only the records after this cursor (an earlier call's `cursor`)."),
    },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => {
    const r = await ask("getChanges", ifDefined("since", a && a.since), { timeoutMs: TIMEOUTS.command, target: a && a.client, signal: callSignal(extra) });
    // A full ring is ~375k chars of records: over the inline cap, the summary (or its first entries) goes instead.
    const limit = inlineLimitChars();
    return textResult(fitChangesView(changesView(r), (v) => compactJsonWithin(v, limit) !== null));
  })
);

// The cheap map. This is the tool an agent should reach for FIRST: every other read here
// deep-serializes, so without it the only way to learn what a file holds was to export all of it —
// measured 12+ minutes and tens of MB on a real design system, straight into the context window.
registerTool(
  "figma_list_pages",
  {
    description:
      "CHEAP structural index of the open file: pages, and (depth 2) their top-level frames with " +
      "id/name/type/size/childCount. No assets, no node properties, and no recursion except a capped text walk of " +
      "same-name, same-size frames: those also carry the same `title` / `distinctTexts` figma_list_children gives " +
      "(same plugin read as `dtwin list`; frames with no twin are never walked; at most ~40000 node reads for the whole " +
      "listing, 20000 for titles and 20000 for distinctTexts — past that, a warning names the rows left without). " +
      "Call this FIRST to decide WHICH " +
      "page or frame to export, then pass those ids to figma_export_full({page}) or figma_export_url. " +
      "depth 1 is near-free (page names only, loads nothing); depth 2 loads every page, which Figma " +
      "warns can be slow on large files — still far cheaper than an export.",
    inputSchema: {
      ...clientShape,
      depth: z.union([z.literal(1), z.literal(2)]).optional().describe("1 = page names only (near-free). 2 = pages + their top-level frames (default)."),
    },
    annotations: READ_ONLY,
  },
  // Pass `depth` through unnormalised: listPages owns the default (and the 1-vs-2 clamp), so a third
  // tier there doesn't need a matching edit here.
  guarded(async (a, extra) => textResult(await ask("listPages", ifDefined("depth", a && a.depth), { timeoutMs: TIMEOUTS.list, target: a && a.client, signal: callSignal(extra) })))
);

// The library-scoped discovery call, and the other half of "look before you pull": figma_list_pages
// answers WHERE things are in this file, this one answers WHICH design libraries the file draws on.
// Same cheap tier (TIMEOUTS.list), no arguments, and the result is deliberately COMPACT — a handful
// of rows — because a discovery call that costs real context defeats its own purpose.
registerTool(
  "figma_list_libraries",
  {
    description:
      "The SLOWEST discovery read (a few seconds to ~15 s: it walks every instance and makes one Figma call per enabled library variable collection; about 2 s when no libraries are enabled): which design libraries this file draws on — the local file's own published " +
      "assets plus every ENABLED team library — with each one's variable collections and how many of " +
      "its components this file uses. Not part of the default discovery order (figma_status -> " +
      "figma_list_pages -> figma_list_children -> figma_export_url): call it to learn which library owns a " +
      "token, or before a CLI `dtwin pull --as-library`. Limits worth knowing: component " +
      "counts are USAGE-derived (Figma exposes no API to enumerate a library's full contents), and " +
      "libraries can only be enabled from the Figma UI — never via API — so results reflect whatever " +
      "was enabled at call time. An EMPTY result is a normal outcome (free plan, or no library " +
      "enabled), not a failure; check `warnings`. Requires a plugin built with the 'teamlibrary' " +
      "permission — re-import the plugin in Figma if this returns nothing.",
    inputSchema: { ...clientShape },
    annotations: READ_ONLY,
  },
  // Compacted here rather than passed through: the plugin's shape is already small, but an agent
  // reads this tool's result in full, so collapse each library's collections to name+count and keep
  // `warnings` (the field that explains an empty list) intact. Same spirit as stripAssets.
  guarded(async (a, extra) => {
    const r = await ask("listLibraries", {}, { timeoutMs: TIMEOUTS.list, target: a && a.client, signal: callSignal(extra) });
    const libraries = r.libraries.map((l) => ({
      key: l.key,
      name: l.name,
      kind: l.kind,
      componentCount: l.componentCount,
      variableCollections: l.variableCollections.map((c) => ({ key: c.key, name: c.name, variableCount: c.variableCount })),
      ...(l.note ? { note: l.note } : {}),
    }));
    const warnings = r.warnings;
    return textResult({
      libraries,
      warnings,
      ...(libraries.length
        ? {}
        : {
            note:
              "No libraries reported — a NORMAL outcome, not necessarily an error. Check, in order: " +
              "the plugin in Figma predates the 'teamlibrary' permission (re-import it); no team " +
              "library is enabled for this file (enable it in the Figma UI — no API can); free plan " +
              "(library variable collections are not exposed to plugins).",
          }),
      countsNote: "componentCount is USAGE-derived — components of that library used in THIS file. Figma exposes no API to enumerate a library's full contents.",
    });
  })
);

// The node-scoped twin: listPages depth 2 stops at a page's top-level frames, and peeking INSIDE one
// otherwise meant a full recursive export of it.
registerTool(
  "figma_list_children",
  {
    description:
      "CHEAP listing of ONE node's DIRECT children (id/name/type/size/childCount/hasChildren) — no recursion, no " +
      "assets. Rows that share name + size also carry a `title` (first visible text), with one warning per group; when their titles match too, `distinctTexts` (up to 3 texts that row shows and its twins do not). Titles and distinctTexts each have a read budget for the whole listing (20000 node reads each) — past them, a warning names the rows left without. Use it to drill into a frame that figma_list_pages surfaced before committing to a full " +
      "export of it. Accepts a bare node id or a figma.com URL containing ?node-id=.",
    inputSchema: {
      ...clientShape,
      nodeId: z.string().describe("A node id like '123:456' / '123-456', or a figma.com design URL containing ?node-id=..."),
    },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => {
    const nodeId = toNodeId(a.nodeId);
    if (!nodeId) return errorResult("Provide a node id (e.g. 123:456) or a Figma URL containing ?node-id=... — see figma_list_pages.");
    return textResult((await routeForLink(route, a.nodeId).request("listChildren", { nodeId }, { timeoutMs: TIMEOUTS.list, target: a && a.client, signal: callSignal(extra) })).reply);
  })
);

registerTool(
  "figma_export_full",
  {
    description:
      "Export the design system (component + token catalog — always spans the WHOLE file) plus frame " +
      "trees. Frames default to the CURRENT page; pass page:[ids] to export named page(s), or " +
      "allPages:true to walk every page. Large — call figma_list_pages first to pick a target, and " +
      "pass writeToDisk:true for anything beyond a quick look: it writes the export to your project " +
      "and returns a compact index, which is the only way to get asset bytes and avoids the result " +
      "cap truncating the tree.",
    inputSchema: {
      ...clientShape,
      allPages: z.boolean().optional().describe("Export frame trees from every page. Can be very large and slow (measured >15 min on a 25-page file) — prefer `page` with ids from figma_list_pages, or the dtwin CLI."),
      page: tolerantStringArray().optional().describe("Export these page(s) by id (preferred) or exact name, instead of the current page. Ids come from figma_list_pages. Cannot be combined with allPages — passing both is refused rather than silently resolved. An unknown or ambiguous name fails with the available pages listed."),
      ...readOptsShapeFor("pages"),
      ...writeShape,
    },
    annotations: READ_ONLY,
  },
  // The budget follows the SCOPE, exactly as the dtwin CLI's does (one read plan for both): exportAll (15 min) only for
  // the whole-file walk, export (5 min) for the current page or a bounded page:[ids] pull. Handing
  // every scope the whole-file budget made the bounded pull — the one this tool's own description
  // tells you to prefer — wait 15 minutes to report a hang that a 5-minute limit would have caught,
  // and quietly undid the point of having tiers in the shared TIMEOUTS table at all.
  // An empty `page` is the current page (the plan sends no selector for it). The allPages+page conflict is
  // refused by collectFull itself (one guard, every caller) — no copy of the rule here. This path always
  // needs a connected plugin anyway, so there is nothing to answer faster.
  guarded(async (a, extra) => {
    preflightOut(a);
    const plan = planned(planRead({ kind: "pages", allPages: !!a.allPages, pages: a.page ?? [] }, a));
    return exportResult("figma_export_full", a, await pull(extra, plan, a && a.client));
  })
);

registerTool(
  "figma_export_design_system",
  {
    description:
      "Export ONLY the design system — variables, styles, local + library components, hygiene report — " +
      "with no page/frame walk and therefore no assets (assets are exported per-node during that walk). " +
      "The cheap sibling of figma_export_full for callers who just want tokens/styles/components. One " +
      "tradeoff: on a file that CONSUMES a library this returns that file's OWN tokens, styles and components " +
      "plus only the library variables something in the file references (flagged remote:true) — never the " +
      "library's catalog; for that, run `dtwin pull --as-library \"<name>\"` (CLI) inside the library file. " +
      "A design-system export takes ~15–40 s on a real file and reports progress only to clients that send a " +
      "progress token. Pass writeToDisk:true for the design-system/ split. " +
      "Each catalogued component/variant carries its own fills/strokes/effects/cornerRadius/opacity/blendMode " +
      "(componentsLocal[].visuals) — components DEFINED in this file only, not ones consumed from a published " +
      "library (pull dtwin --as-library on the source library file for those). Pass variantVisuals:true " +
      "to also attach each COMPONENT_SET's variants' REAL layout/fills/radius/tokens (componentsLocal[].variants) " +
      "— the master-component source of truth, not the set wrapper's own selection-chrome visuals. It is the " +
      "ONE read option this tool accepts (the others need a node/page walk this tool skips); one extra node " +
      "walk per variant, so it is slower on a large design system.",
    inputSchema: { ...clientShape, ...readOptsShapeFor("designSystem"), ...writeShape },
    annotations: READ_ONLY,
  },
  // buildDesignSystem() walks every page's component catalog (loadAllPages + findAllWithCriteria), so
  // this is EXPORT-tier work despite taking no scope arguments — TIMEOUTS.list would undersell it.
  guarded(async (a, extra) => {
    preflightOut(a);
    return exportResult("figma_export_design_system", a, await pull(extra, planned(planRead({ kind: "designSystem" }, a)), a && a.client));
  })
);

registerTool(
  "figma_export_selection",
  {
    description: "Export the current selection. Inline it answers with an outline (one line per node, repeated styles hoisted; layout only or a section list when too big, and the first line says which). format:\"json\" returns the raw node JSON; writeToDisk:true writes the full JSON export, variables and assets.",
    inputSchema: { ...clientShape, ...readOptsShapeFor("selection"), ...formatShape, ...writeShape },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => {
    preflightOut(a);
    return screenAnswer("figma_export_selection", a, await pull(extra, planned(planRead({ kind: "selection" }, a)), a && a.client));
  })
);

registerTool(
  "figma_export_url",
  {
    description:
      "Given a Figma design URL (containing ?node-id=...) or a bare node id, read that node from the " +
      "open file (it leaves the designer's selection, viewport and page alone). Inline it answers with an outline: one line per node, repeated styles hoisted; " +
      "layout only or a list of sections when too big, and the first line says which. format:\"json\" returns the raw " +
      "node JSON; writeToDisk:true writes the full JSON export, variables and assets. This is the " +
      "'paste a link and ask about it' path. Requires the file the link points to be OPEN in the Figma " +
      "desktop app with the plugin running (the bridge reads the live file — it cannot fetch a link cold).",
    inputSchema: {
      ...clientShape,
      url: z.string().describe("A figma.com design/file URL with ?node-id=..., or a bare node id like '123:456' / '123-456'."),
      ...readOptsShapeFor("node"),
      ...formatShape,
      ...writeShape,
    },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => {
    const nodeId = parseNodeId(a.url);
    if (!nodeId) return errorResult("Couldn't find a node id in: " + a.url + " — paste a link that contains ?node-id=..., or the node id directly (e.g. 123:456).");
    preflightOut(a);
    return screenAnswer("figma_export_url", a, await pull(extra, planned(planRead({ kind: "node", nodeId }, a)), a && a.client, { link: a.url }));
  })
);

registerTool(
  "figma_screenshot",
  {
    description:
      "On-demand PNG of ONE node — the visual-validation counterpart to figma_export_* (which already " +
      "attach a whole-frame reference PNG to every exported root). Use this to check a SPECIFIC " +
      "component/instance buried in a dense screen against the code you generated for it, without " +
      "re-exporting or walking the whole frame. Mirrors Figma's own get_screenshot tool (single-node " +
      "scope, called on demand after get_metadata/figma_list_children, as a validation step) rather " +
      "than pre-rendering every node up front. Pass writeToDisk:true to get the actual PNG file — " +
      "REQUIRED, since asset bytes are never returned inline.",
    inputSchema: {
      ...clientShape,
      nodeId: z.string().describe("A node id like '123:456' / '123-456', or a figma.com design URL containing ?node-id=..."),
      scale: z.number().positive().max(MAX_SCREENSHOT_SCALE).optional().describe("Override the default render scale (auto, capped at 2048px on the longest side). At most 4."),
      ...readOptsShapeFor("screenshot"), // none: a screenshot renders a PNG and walks nothing
      ...writeShape,
    },
    annotations: READ_ONLY,
  },
  guarded(async (a, extra) => {
    const nodeId = toNodeId(a.nodeId);
    if (!nodeId) return errorResult("Provide a node id (e.g. 123:456) or a Figma URL containing ?node-id=... — see figma_list_pages.");
    preflightOut(a);
    return exportResult("figma_screenshot", a, await pull(extra, planned(planRead({ kind: "screenshot", nodeId, scale: a.scale })), a && a.client, { progress: false, link: a.nodeId }), { scale: a.scale });
  })
);

// What a figma_write batch WOULD do, without doing it. creates = additive; overwrites = replaces a property on a node
// the user already has; moves / deletes = reparents / removes a layer (docs/write-plane-spec.md decision 24).
// The op schema is the wire contract (commands.ts WriteOp) spelled in Zod: `op` is constrained to the
// ops the plugin implements — rejected at the boundary rather than round-tripped — and the fields
// each op reads are typed. `.passthrough()` keeps a stray field for the handler, which refuses it by name.
// A fill/color is a hex colour: "red" or "#12" is refused here rather than painted as a wrong colour.
const hexColor = z.string().regex(HEX_COLOR_RE, `must be ${HEX_COLOR_HINT}`);
// createFrame/createText `fill` also takes "" (the plugin reads it as "no fill"); one regex alternative, so the
// published JSON schema keeps a single `pattern`. setFill's `color` stays strict: it has no "none".
const hexColorOrEmpty = z.string().regex(new RegExp(`^(?:${HEX_COLOR_RE.source.slice(1, -1)}|)$`), `must be ${HEX_COLOR_HINT}, or "" for no fill`);
const writeOpShape = z.object({
  // seedTokens is read by this server into create tables (seed-file.ts): the plugin never sees it.
  op: z.enum([...WRITE_OP_NAMES, "seedTokens"]),
  parentId: z.string().optional(),
  name: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  layoutMode: z.enum(["HORIZONTAL", "VERTICAL"]).optional(),
  itemSpacing: z.number().optional(),
  padding: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  fill: hexColorOrEmpty.optional(),
  text: z.string().optional(),
  fontSize: z.number().optional(),
  nodeId: z.string().optional(),
  color: hexColor.optional(),
  collection: z.string().optional(),
  mode: z.string().optional(),
  // setReactions: a layer's prototype interactions in the read export's form, checked by reaction-spec.ts checkReactions
  // (the same three places as a tree spec), not spelled out here (spec decision 19).
  reactions: z.array(z.record(z.string(), z.unknown())).optional(),
  // createTree: the spec is checked by tree-spec.ts checkTree (the dry run, the wire check and the plugin all run it),
  // not spelled out here — a recursive schema would cost every tool listing its size (spec decision 19).
  tree: z.record(z.string(), z.unknown()).optional(),
  // createTree: the same spec as a JSON file, read by this server into `tree` before anything else (spec-file.ts).
  treeFile: z.string().optional(),
  page: z.string().optional(),
  // createTree: the section on that page it lands in, and whether to make the page or section when the file has none of
  // that name (place-spec.ts checks them at the same three places as a tree spec).
  section: z.string().optional(),
  createPage: z.boolean().optional(),
  createSection: z.boolean().optional(),
  // createTree: bind its raw values to the file's variables and text styles where exactly one equals them (bind-values.ts).
  bind: z.boolean().optional(),
  // patch: the fields to change, checked by patch-spec.ts checkPatch at the same three places as a tree spec.
  set: z.record(z.string(), z.unknown()).optional(),
  // patchWhere: the rule, where it looks and the dry run's token, checked by rule-spec.ts checkRule (same three places).
  where: z.record(z.string(), z.unknown()).optional(),
  scope: z.union([z.string(), z.array(z.string())]).optional(),
  token: z.string().optional(),
  index: z.number().int().min(0).optional(),
  // setVariable / setStyle (source-spec.ts): the local variable or style, by exact name, key or id. A style's fields go
  // in `set`; a variable's values in `values` (by mode) or `value` (one mode), checked by checkVariableEdit.
  variable: z.string().optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  value: z.unknown().optional(),
  style: z.string().optional(),
  // createVariables / createStyles (create-spec.ts): a table of variables (rows [name, type, value per mode…], one cell
  // per entry of `modes`) or of styles ({name, kind, set}), checked by checkCreateVariables / checkCreateStyles.
  modes: z.array(z.string()).optional(),
  variables: z.array(z.array(z.unknown())).optional(),
  styles: z.array(z.record(z.string(), z.unknown())).optional(),
  // seedTokens: a project's token file (DTCG, a DTCG resolver, or CSS custom properties), read by this server into the create tables above.
  file: z.string().optional(),
  // replaceWithInstance (swap-spec.ts): the component a layer is swapped for, and property values for the instance.
  component: z.string().optional(),
  props: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
}).passthrough();

// Each step is commands.ts writeOpPreview — the op's WRITE_OPS row, which the plugin's wire check (writeOpError) reads too.
// `editsAllowed` is the plugin's "Allow edits" checkbox as its whoami reports it: false => a real write would be
// refused (and `wouldRefuse` says what to ask the designer); null => unknown (no plugin reachable, or one built
// before the opt-in).
// `wouldWait` / `waitReason`: whether a real write would wait for the designer's review, by review-policy.ts — the rule
// the plugin applies — over what the dry run can see (only with a plugin that reports its review state). It cannot
// tell the layers this plugin session created (the plugin does not count them), so it may say a write waits that the
// plugin then applies at once; never the other way round. A keyed re-send counts the existing layers the plugin says it
// changes (writeImpact `changedLayers`, the session's own already left out), planned against the spec as sent (bound to the file, with `bind: true`).
function previewWrites(ops: WriteOp[], settings: PluginWriteSettings, impact: ImpactRead) {
  const { editsAllowed } = settings;
  const steps = ops.map(writeOpPreview);
  // A swap goes in a batch of its own (swap-spec.ts): the wire check refuses the batch whole, so the dry run says so.
  const badSwaps = swapBatchError(ops);
  const firstSwap = steps.find((st) => st.op === "replaceWithInstance" && st.invalid === undefined);
  if (badSwaps !== null && firstSwap) firstSwap.invalid = badSwaps;
  // A source edit's counts (and a refusal only the file can give) come from the plugin, when one answered.
  if (impact.reply) {
    for (const s of impact.reply.steps) {
      const step = steps[s.index];
      if (!step || step.invalid !== undefined) continue;
      if (s.affects) step.affects = s.affects;
      if (s.problem) step.refusedByFile = step.refusedByFile ? step.refusedByFile + "; " + s.problem : s.problem;
      if (s.plan) step.plan = s.plan;
      // A `bind: true` spec: what the file would bind, instance and leave raw.
      if (s.bind) step.bind = s.bind;
      // A createTree: the slots its instances leave at their default.
      if (s.slotsLeft) step.slotsLeft = s.slotsLeft;
      // A component spec: the file says whether it is made or updated in place (with how many instances follow).
      if (s.change) step.change = s.change + (step.change ? "; " + step.change : "");
      // A keyed re-send: the existing layers it changes, for wouldWait.
      if (s.changedLayers !== undefined) step.changedLayers = s.changedLayers;
      // A rule: what it matches (per page, samples, the token a real run sends back).
      if (s.match) step.match = s.match;
      // A delete: what it takes, and how many of those layers this plugin session did not create.
      if (s.deletes) step.deletes = s.deletes;
      // A swap: what its instance carries over, what is lost with the layer, and whose layers those are.
      if (s.swap) step.swap = s.swap;
    }
  }
  const review = settings.review;
  // The locked layers the batch changes, as the plugin found them (one built before this names none, and waits for none).
  const locked = impact.reply && impact.reply.locked;
  const wait = review ? (() => {
    // A source edit (WRITE_OPS `source`): a variable or style edit, any op the plugin counted followers for (a layer in a
    // main component, a component re-sent in place, deleted or swapped away), a create table that changes a variable or style the file has (the
    // plugin says which; with no answer from it, any table might).
    const sourceEdits = steps.filter((s, i) => {
      const o = ops[i];
      if (!o) return false;
      if (o.op === "createVariables" || o.op === "createStyles") return s.invalid === undefined && (!!s.affects || !impact.reply);
      return WRITE_OPS[o.op].source === "always" || !!s.affects;
    }).length;
    const ids = new Set<string>();
    let follows = 0;
    // A delete the plugin counted: the layers it takes that this session did not create (each counts, and any makes the
    // write wait). One it did not count is taken as one existing layer, so the dry run never says a delete goes straight
    // through that the plugin would hold.
    let existingDeletes = 0;
    steps.forEach((s, i) => {
      const o = ops[i];
      if (o && (o.op === "delete" || o.op === "replaceWithInstance") && s.invalid === undefined && s.refusedByFile === undefined) {
        const n = s.deletes ? s.deletes.existing : s.swap ? s.swap.existing : 1;
        existingDeletes += n;
        follows += n;
        // A delete inside a main component: its instances follow too.
        if (s.affects) follows += (s.affects.nodes || 0) + (s.affects.instances || 0);
        return;
      }
      if (o && o.nodeId && s.effect !== "creates") ids.add(o.nodeId); if (s.affects) follows += (s.affects.nodes || 0) + (s.affects.instances || 0); if (s.changedLayers) follows += s.changedLayers; if (s.match) follows += s.match.total;
    });
    // A bulk change by rule always waits, whatever it matches.
    const bulkByRule = ops.some((o) => o.op === "patchWhere");
    return reviewDecision({ checkbox: review.checkbox, sourceEdits, bulkByRule, lockedLayers: locked ? locked.count : 0, existingDeletes, layers: ids.size + follows, sinceApproval: review.layers });
  })() : null;
  const sourceNote = impact.asked
    ? impact.reply
      ? "A patchWhere's `match` counts what its rule matches per page, with a few samples and the `token` a real run over " + RULE_TOKEN_MIN + " matches must send back. A source edit's `affects` counts what follows it: the layers that use the variable or style (directly or through an alias or a style), the instances of a main component; a create table's `plan` lists the names it would create and the ones the file has, updated in place; a `bind: true` spec's `bind` counts what the file would bind; a createTree's `slotsLeft` counts the slots (instance-swap properties) its instances give no component, so they keep their default; a keyed re-send's `changedLayers` counts the existing layers it would change. " +
        (impact.reply.warnings && impact.reply.warnings.length ? "Some pages could not be read, so a count may be low: " + impact.reply.warnings.join("; ") + ". " : "")
      : "How much a source edit carries to (which names of a create table the file has already, what a `bind: true` spec binds) is read by the plugin, and none answered (" + impact.why + "); connect it and dry-run again to see it. "
    : "";
  return {
    dryRun: true,
    applied: false,
    creates: steps.filter((s) => s.effect === "creates").length,
    overwrites: steps.filter((s) => s.effect === "overwrites").length,
    ...counted(steps, "moves"),
    ...counted(steps, "deletes"),
    invalid: steps.filter((s) => "invalid" in s).length,
    ...(steps.some((s) => s.refusedByFile !== undefined) ? { refusedByFile: steps.filter((s) => s.refusedByFile !== undefined).length } : {}),
    ...(locked ? { locked: lockedLine(locked) } : {}),
    steps,
    editsAllowed,
    ...(editsAllowed === false ? { wouldRefuse: EDITS_OFF_MESSAGE } : {}),
    ...(wait ? { wouldWait: wait.wait, ...(wait.wait ? { waitReason: wait.reason } : {}) } : {}),
    ...(review && review.waiting ? { waitingTicket: review.waiting } : {}),
    note: "Nothing was changed. Once applied, a batch is undone only by the designer's Cmd-Z in Figma (one step per batch, except that each component property it declares, edits or deletes ends a step: the reply's undoSteps says how many). " + sourceNote +
      (wait && wait.wait ? "A real write WAITS for the designer's answer in the plugin window (" + wait.reason + "): the call returns {pending, ticket} if they have not answered within " + Math.round(REVIEW_HOLD / 1000) + " s — then call figma_write {ticket} until it answers, and tell the user it waits for them. " : "") +
      (review && review.waiting ? "Another write is waiting for the designer now (ticket '" + review.waiting + "'): a real write is refused until it ends. " : "") +
      (editsAllowed === false
        ? "A real write would be REFUSED right now: 'Allow edits' is off in the Design Twin plugin window — ask the designer to tick it, then re-call without dryRun."
        : editsAllowed === null
          ? "Could not read the plugin's 'Allow edits' setting (no single plugin reachable); a real write is refused while it is off. Re-call without dryRun to apply."
          : "Re-call without dryRun to apply."),
  };
}

/** `{moves: n}` / `{deletes: n}` when n > 0 (left out otherwise: most batches move and delete nothing). */
function counted(steps: ReadonlyArray<{ effect: WriteEffect }>, effect: "moves" | "deletes"): Partial<Record<"moves" | "deletes", number>> {
  const n = steps.filter((s) => s.effect === effect).length;
  return n ? { [effect]: n } : {};
}

/** Send a batch to the plugin. One whose shape it refuses though this server's copy of the same check takes it was sent
 *  to a plugin of another age: the refusal then says that too (staleness.ts), or it would read as a fault in the spec. */
async function askWrite<C extends "write" | "writeImpact">(cmd: C, args: Commands[C]["args"], a: { client?: string | undefined } | undefined, o: Omit<RouteRequest, "target">): Promise<Commands[C]["reply"]> {
  try {
    return await ask(cmd, args, { ...o, target: a && a.client });
  } catch (e) {
    const said = errMsg(e);
    // The plugin's wire check speaks in these words (commands.ts argsShapeError); every other error is not about shape.
    if (!said.includes(`bad ${cmd} args`) || argsShapeError(cmd, args) !== null) throw e;
    let version: string | null = null;
    try { const p = pluginPresence(await route.listClients(), a && a.client); if (p.kind === "one") version = p.row.pluginVersion; } catch { /* not known: said as an older one */ }
    throw new Error(`${said}\n${otherAgeNote(version)}${/Nothing was changed/.test(said) ? "" : " Nothing was changed."}`, { cause: e });
  }
}

// The dry run's count of what a source edit carries to (writeImpact): asked only when the batch has a source edit and
// one plugin is reachable, never waited for; `asked` false when the batch has none, `reply` null when nothing answered.
interface ImpactRead { asked: boolean; reply: WriteImpactReply | null; why: string }
async function readImpact(ops: WriteOp[], a: { client?: string | undefined } | undefined, extra: ToolExtra): Promise<ImpactRead> {
  // A component spec asks too: only the file knows whether it makes the component or updates the one it has.
  // So does a `bind: true` spec: only the file knows what its values bind to.
  // So does a keyed spec: only the file knows which of its layers a re-send changes (the review's count).
  // So does one that lands in a section: only the file knows whether the designer locked it.
  // So does a rule: only the file knows what it matches.
  // So does every other op that may be a source edit (WRITE_OPS `source`): only the file knows whether its layer is in a
  // main component, whether a layer may go, and what a delete or a swap takes. A new layer on the page is in none.
  const asks = (o: WriteOp): boolean => {
    if (o.op === "patchWhere") return true;
    if (o.op === "createTree") return componentRootOf(o.tree) !== null || o.bind === true || (!!o.tree && typeof o.tree.key === "string") || o.section !== undefined;
    if (o.op === "createFrame" || o.op === "createText") return !!o.parentId;
    return WRITE_OPS[o.op].source !== "never";
  };
  if (!ops.some(asks)) return { asked: false, reply: null, why: "" };
  try {
    const p = pluginPresence(await route.listClients(), a && a.client);
    if (p.kind !== "one") return { asked: true, reply: null, why: p.kind === "none" ? "no plugin is connected" : "several plugins are connected; name one with `client`" };
    return { asked: true, reply: await askWrite("writeImpact", { ops }, a, { timeoutMs: TIMEOUTS.list, signal: callSignal(extra) }), why: "" };
  } catch (e) {
    return { asked: true, reply: null, why: errMsg(e) };
  }
}

// The dry run's read of the "Allow edits" checkbox and of the review state (whoami). Never waits for a plugin to connect
// (the preview must answer with none): no connected file that `client` names (or none at all), several it could mean,
// or any failure, is `null` (unknown) — so a named file not connected yet is not waited for. `review` is null from a
// plugin that does not report it.
interface PluginWriteSettings { editsAllowed: boolean | null; review: { checkbox: boolean; layers: number; waiting: string | null } | null }
async function readWriteSettings(a: { client?: string | undefined } | undefined): Promise<PluginWriteSettings> {
  const unknown: PluginWriteSettings = { editsAllowed: null, review: null };
  try {
    const p = pluginPresence(await route.listClients(), a && a.client);
    if (p.kind !== "one") return unknown;
    const who = await ask("whoami", {}, { timeoutMs: TIMEOUTS.command, target: a && a.client });
    return {
      editsAllowed: typeof who.editsAllowed === "boolean" ? who.editsAllowed : null,
      review: typeof who.reviewWrites === "boolean" ? { checkbox: who.reviewWrites, layers: typeof who.reviewLayers === "number" ? who.reviewLayers : 0, waiting: typeof who.reviewWaiting === "string" ? who.reviewWaiting : null } : null,
    };
  } catch {
    return unknown;
  }
}

// How the agent waits for a write held for the designer's review (figma-plugin/src/review.ts): the PLUGIN owns the
// ticket and the outcome. A write that waits is answered after the hold — under the 60 s an MCP client built on the
// TypeScript SDK gives a tool call by default — with `{pending, ticket}`; `figma_write {ticket}` sends `writeTicket`,
// which the plugin answers with the result once there is one (pending again after the hold), and `{ticket, cancel}`
// withdraws it. Nothing about it lives here but each ticket's seeded rows (seed-file.ts cuts a seeded table's reply to
// what changed), so a restarted server still gets every answer (uncut, for a seeded table). DTWIN_REVIEW_HOLD_MS
// overrides the hold (tests), within 0…REVIEW_HOLD_MAX_MS.
const REVIEW_HOLD = ((): number => {
  const raw = process.env.DTWIN_REVIEW_HOLD_MS;
  const n = Number(raw);
  return raw !== undefined && raw !== "" && Number.isFinite(n) ? Math.max(0, Math.min(REVIEW_HOLD_MAX_MS, n)) : REVIEW_HOLD_MS;
})();
const ticketSeeds = new Map<string, readonly SeedRecord[]>();

/** A write's answer as the agent reads it: pending (its ticket remembered with its seeds), or the result. */
function writeAnswer(sent: WriteReply, seeds: readonly SeedRecord[]) {
  if (isPending(sent)) {
    if (seeds.length) { ticketSeeds.set(sent.ticket, seeds); while (ticketSeeds.size > 50) { const k = ticketSeeds.keys().next().value; if (k === undefined) break; ticketSeeds.delete(k); } }
    return textResult(sent);
  }
  return writeReply(sent, seeds);
}

/** A write's reply as the agent reads it (refused, failed partway, or applied). */
function writeReply(sent: WriteResult, seeds: readonly SeedRecord[]) {
  // A seeded table's reply is cut to what changed, at the seedTokens op's own index (seed-file.ts).
  const r = seededReply(sent, seeds);
  // Refused whole — the designer has not consented ("Allow edits" off), rejected the batch on the review card, or
  // nobody reviewed it: nothing was tried, so there is no op index and nothing to clean up. The answer is the
  // PERSON's, so say exactly what they did or must do (and pass on their reason) rather than "write failed".
  if (r.refused && !r.applied.length) return errorResult(r.error || EDITS_OFF_MESSAGE);
  // Partial failure is reported as an error result, but MUST still carry `applied` — those nodes
  // exist in the document and the agent needs their ids to continue or undo. A section with nothing in it
  // (no mode put back, no op left applied) is left out rather than printed as an empty list.
  if (!r.ok) {
    const applied = r.applied;
    const restored = r.restored ?? [];
    // No op index when the batch stopped for no op of its own ('Allow edits' turned off once the create tables ran).
    const at = r.failedAt !== undefined ? ` at op ${r.failedAt}${r.failedOp ? " (" + r.failedOp + ")" : ""}` : "";
    const lines = [`Write failed${at}: ${r.error}`];
    if (restored.length) lines.push(`${restored.length} earlier change(s) were undone (values put back, created nodes removed, moved nodes returned):\n` + JSON.stringify(restored, null, 2));
    if (applied.length) lines.push(`${applied.length} earlier op(s) stay applied (not undone):\n` + JSON.stringify(applied, null, 2));
    const text = lines.join("\n");
    // Too long to go back whole: as JSON, whose lists can be cut without a list breaking off mid-entry (fit-reply.ts).
    if (text.length > inlineLimitChars()) return errorResult(JSON.stringify({ error: lines[0], applied, note: "`applied` stays in the file (not undone); `restored` was undone.", ...(r.warnings ? { warnings: r.warnings } : {}), restored }));
    return errorResult(text);
  }
  return textResult(r);
}

// Constrain `op` to the ops the plugin actually implements — reject unknown ops at the
// boundary rather than round-tripping them to the plugin. Other fields stay open (.passthrough).
const writeOpsSchema = z.array(writeOpShape)
  // Writes are not transactional and cannot be undone from here, so a runaway batch is bounded:
  // 50 ops is several screens' worth of frames/text, and a larger job is simply several calls.
  .max(MAX_WRITE_OPS, `at most ${MAX_WRITE_OPS} ops per call — split a larger job into several calls (writes cannot be undone from here)`)
  .describe(`Ordered list of write operations (each must have an \`op\` field). At most ${MAX_WRITE_OPS} per call.`);
// …and the same list as a JSON string, which some clients send for an array (tolerantStringArray). A string that is not
// a JSON array is refused as it is: there is no bare form of a batch.
const tolerantWriteOps = z.preprocess((v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try { const p: unknown = JSON.parse(v); return Array.isArray(p) ? p : v; } catch { return v; }
}, writeOpsSchema);

registerTool(
  "figma_write",
  {
    description:
      // Kept short on purpose (spec decision 19): every listing of the tools pays for it. The spec, patch and style
      // fields, the replies and the limits are the designtwin plugin's design-in-figma skill (references/grammar.md),
      // and a field this summary leaves out is still checked: the refusal names it by path.
      "Apply a batch of typed ops to the open Figma file (≤50, in order). Checked whole before anything runs; one Cmd-Z undoes a batch, but each component property it declares, edits or deletes ends a step (the reply's `undoSteps`); a failure partway lists what was put back (`restored`) and what stays (`applied`). Ops: " +
      "createTree {tree|treeFile, page?, section?, createPage?, createSection?, bind?}: a whole screen as one nested spec in the read export's field names (component+props, variables, text styles; a root `key` makes a re-send update it in place; bind:true binds raw values to the one variable or text style equal to each; a node {type:\"SVG\", svg|svgFile, color?} draws an icon from SVG markup); createPage/createSection make a page or section the file lacks; a root of type COMPONENT, or COMPONENT_SET with a variant table, makes a local component that later specs use by name, updated in place when its name is sent again | " +
      "patch {nodeId, set}: change the given fields of an existing node. An image is a fill {type:\"image\", file|hash}: a PNG/JPEG/GIF path, or a hash the file has | " +
      "patchWhere {where:{text|fill|variable|instanceOf|name}, scope?, set, token?}: the same patch on every layer a rule matches (scope selection|page|file|[pages]); its dry run counts per page and gives a token, needed over " + RULE_TOKEN_MIN + " matches | " +
      "setVariable {variable, values|value} / setStyle {style, set}: change a local variable or style once; everything bound to it follows | " +
      "createVariables {collection, modes?, variables:[[name, type, …a value per mode]]} / createStyles {styles:[{name, kind, set}]}: variables or styles as one table, first in a batch; a name the file has updates in place | " +
      "seedTokens {file, collection?}: those tables from the project's tokens.dtcg.json, tokens.resolver.json or tokens.css | " +
      "setVariableMode {nodeId, collection, mode} / clearVariableMode {nodeId, collection}: a frame's variable mode | " +
      "setReactions {nodeId, reactions} / setFlowStart {nodeId, name} / clearFlowStart {nodeId}: a layer's prototype links (read form, replaced whole) and flow starts | " +
      "move {nodeId, parentId, index?} / delete {nodeId}: a layer, not a locked one or one inside an instance; deleting one this session did not create waits for the designer | " +
      "replaceWithInstance {nodeId, component, props?}: swap a hand-built copy for an instance, keeping matching texts and variant values; alone in its batch | " +
      "createFrame, createText, setFill, setText: one node or property per op. " +
      "The full spec and patch grammar is the designtwin plugin's design-in-figma skill (references/grammar.md); a refused batch names each offending field by path, with candidates for a name. " +
      "Dry-run first (dryRun:true), show the user the preview, apply only after they agree, for anything that OVERWRITES (patch, patchWhere, setFill, setText, the mode, prototype and source ops), moves or deletes, or re-sends a keyed createTree, a component or a create table. " +
      "The plugin's 'Allow edits' must be ticked by the designer (a dry run reports editsAllowed). A write may wait for their review (dry run: wouldWait): on {pending, ticket}, call figma_write {ticket} (not the ops) until it answers; cancel:true withdraws it.",
    inputSchema: {
      ...clientShape,
      // Constrain `op` to the ops the plugin actually implements (writeOpsSchema). Optional only for a ticket poll.
      ops: tolerantWriteOps.optional(),
      // A write waiting for the designer's review, asked about again (or withdrawn): figma-plugin/src/review.ts.
      ticket: z.string().optional(),
      cancel: z.boolean().optional(),
      dryRun: z.boolean().optional().describe("true = validate the batch and return a preview of what each op would create/overwrite, WITHOUT touching the Figma file (needs no plugin connection; when one is connected it also reports editsAllowed — false means a real write would be refused)."),
    },
    // destructiveHint MUST stay true. Per the MCP schema it asserts, when false, that "the tool
    // performs only additive updates" — but setFill/setText/patch/setVariableMode OVERWRITE properties on nodes the
    // user already has, delete removes nodes, and once a batch has landed nothing here can take it back.
    // Clients use these hints to decide whether to put a human in the loop, so declaring `false`
    // suppressed the confirmation prompt on the one tool that irreversibly mutates a design file.
    // idempotentHint is likewise false: re-running a batch creates a SECOND set of frames/text.
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  },
  guarded(async (a, extra) => {
    // The hold is the call's, from when it arrived: what this server spends first (reading files, checking the batch)
    // comes off it, so the first answer stays under the client's own limit for a tool call.
    const arrived = Date.now();
    const holdLeft = (): number => Math.max(0, REVIEW_HOLD - (Date.now() - arrived));
    if (a.ticket !== undefined) {
      if (a.ops !== undefined) return errorResult("Send either `ops` (a new batch) or `ticket` (a write already waiting for the designer), not both. Nothing was changed.");
      // A dry run previews a batch; it never asks about, or withdraws, a write that waits.
      if (a.dryRun) return errorResult("`dryRun` previews a batch (`ops`); it does not act on a `ticket`. Leave `dryRun` out to ask about the waiting write (or, with `cancel: true`, to withdraw it). Nothing was changed.");
      const sent = await ask("writeTicket", { ticket: a.ticket, holdMs: holdLeft(), ...(a.cancel ? { cancel: true } : {}) }, { timeoutMs: TIMEOUTS.write, target: a && a.client, signal: callSignal(extra) });
      const seeds = ticketSeeds.get(a.ticket) || [];
      // A withdrawal that took: say so plainly (it is what was asked, not a failure). Only a withdrawal: a write that had
      // ended another way (expired, out of time) is answered as that end. A plugin built before `unreviewed` says it by
      // its sentence.
      if (a.cancel && !isPending(sent) && sent.refused === "unreviewed" && (sent.unreviewed === "withdrawn" || (sent.unreviewed === undefined && sent.error === unreviewedMessage("withdrawn", 0)))) {
        return textResult({ cancelled: true, ticket: a.ticket, note: sent.error || "Withdrawn. Nothing in the file was changed." });
      }
      return writeAnswer(sent, seeds);
    }
    if (a.cancel) return errorResult("`cancel` withdraws a write waiting for review: send it with that write's `ticket`.");
    // A field no op has is refused by name, as an unknown argument is: ignored, a misspelt `dryRun` in an op made a write.
    const stray = (a.ops ?? []).flatMap((o, i) => Object.keys(o).filter((k) => !Object.hasOwn(writeOpShape.shape, k)).map((k) => ({ k, at: `ops[${i}].${k}` })))[0];
    if (stray) {
      const near = nearestArg(stray.k, ["dryRun", ...Object.keys(writeOpShape.shape)]);
      return errorResult(`\`${stray.at}\`: ` + (near === "dryRun"
        ? "a dry run is asked for beside `ops`, for the whole batch: figma_write {ops, dryRun: true}"
        : `no op has this field${near === null ? "" : ` (did you mean \`${near}\`?)`}`) + ". Nothing was changed.");
    }
    if (!a.ops) return errorResult("`ops` is missing: send the batch to apply (or `ticket`, to ask again about a write waiting for the designer's review).");
    // A spec given by path is read into the op first, so it meets every check below exactly as the same spec inline.
    const loaded = loadSpecFiles(a.ops, (p, what) => assertInsideCwd(p, what));
    if ("error" in loaded) return errorResult(loaded.error + ". Nothing was changed.");
    // …and so is a token file: seedTokens becomes its create tables in place (seed-file.ts).
    const seeded = loadSeedTokens(loaded.ops, (p, what) => assertInsideCwd(p, what));
    if ("error" in seeded) return errorResult(seeded.error + ". Nothing was changed.");
    const { seeds } = seeded;
    // …and so is every image a paint names on disk (image-file.ts): each file read and checked once, the paint given the
    // id of its bytes, the bytes sent once each beside the ops. They are never in a reply or the dry run.
    const imaged = loadImageFiles(seeded.ops, (p, what) => assertInsideCwd(p, what), { label: (i) => inputIndex(seeds, i) });
    if ("error" in imaged) return errorResult(imaged.error + ". Nothing was changed.");
    // …and so is every SVG drawing a node names on disk (svg-file.ts): each file read, checked and given to its node as
    // `svg`, so it meets the tree check exactly as the same markup inline.
    const drawn = loadSvgFiles(imaged.ops, (p, what) => assertInsideCwd(p, what), { label: (i) => inputIndex(seeds, i) });
    if ("error" in drawn) return errorResult(drawn.error + ". Nothing was changed.");
    const ops = drawn.ops.filter((o): o is typeof o & { op: WriteOpName } => o.op !== "seedTokens");
    const images = Object.keys(imaged.images).length ? imaged.images : undefined;
    // The preview is built HERE, not plugin-side: it must work before a connection exists, and the
    // annotations above are only a hint — not every MCP client turns destructiveHint into a prompt.
    if (a.dryRun) return textResult(seededPreview(svgPreview(imagePreview(previewWrites(ops, await readWriteSettings(a), await readImpact(ops, a, extra)), imaged.records, imaged.hashes), drawn.records), seeds));
    // The write's own budget (TIMEOUTS.write): the hold for the designer's review plus the batch itself. The plugin
    // answers within the hold either way — the result, or `{pending, ticket}` with the card still up — so ending this
    // call (the agent's cancel) does not withdraw the card: only {ticket, cancel} does, or the agent not asking again.
    const sent = await askWrite("write", { ops, ...(images ? { images } : {}), holdMs: holdLeft() }, a, { timeoutMs: TIMEOUTS.write, signal: callSignal(extra) });
    return writeAnswer(sent, seeds);
  })
);

// ---------------------------------------------------------------- design-to-code layer (no Figma)
// These two read the EXPORT ON DISK, not the live file, so they work with no plugin connected and
// cost nothing. The design-to-code layer is otherwise reachable only by a human typing `bun design-to-code/...`
// — without these the agent has the figma_* tools and no way in, and the map and the codegen skill drift
// into two different formats. Registering them here is what makes that layer exist for its actual
// consumer.
// Loaded LAZILY, on call, and never at module scope, from one of two places. In a repo checkout it is
// ../../design-to-code/<mod>.ts, a SIBLING of this package root (bridge/) — which npm's `files` cannot reach. So
// the npm package carries the layer as bundles instead: `prepack` (bridge/pack.ts) copies the committed,
// self-contained claude-plugin/scripts/<mod>.js into ../layer/. Neither there (a checkout without design-to-code/,
// a package packed without its prepack): importing eagerly would take the whole server down with a
// module-not-found, killing the other tools over two that merely cannot work — so the server always starts and only
// these two report, precisely, what is missing.
// The slice of each layer module this server calls, declared HERE (over doc-types.ts shapes) rather
// than as `typeof import("../../design-to-code/x.ts")`: even a type-only reference pulls that file and
// its imports into the bridge program, and the published package (src/ is TypeScript, the layer only bundles) would name files it
// does not ship (see doc-types.ts). So bridge/src has no dependency of any kind on the layer — only the
// dynamic import below, which fails soft. Mirrors design-to-code/get-component.ts GetComponentResult and
// design-to-code/drift-lint.ts runDriftLint(); keep them in step (test/mcp-smoke.test.ts checks the real modules still satisfy these at compile time).
export interface GetComponentModule {
  getComponent(catalogFile: string, handle: string):
    | { found: false }
    | { found: true; component: CatalogComponent; detail: ComponentDetailFile | null; detailPath?: string };
  /** design-to-code/variant-diff.ts: how each variant differs from the default one; `{problem, defaultVariant, …}` when
   *  the default variant's tree was not exported; null when the detail is no set with trees. */
  variantDiff(detail: ComponentDetailFile, component?: CatalogComponent | null): object | null;
}
/** design-to-code/drift-lint.ts runDriftLint(): the one run the CLI prints and design_drift_lint returns. */
export interface DriftLintModule {
  runDriftLint(input: { mapFile: string; catalogFile: string; extraCatalogFiles?: readonly string[]; screenFiles?: readonly string[]; maxAgeMs?: number }):
    | { status: "unusable" | "map-invalid"; message: string }
    | { status: "linted"; errors: unknown[]; warnings: unknown[]; freshness: unknown; summary: unknown; catalogs: ReadonlyArray<{ file: string }>; coverage: { coverage: object; warnings: unknown[] } | null };
}
async function loadLayer<T>(mod: string, tool: string): Promise<T> {
  // The source in a checkout first (what the repo's tests run), else the package's bundle. Whether either is there
  // is asked of the file system, before the import: the import's own failure cannot say it — a missing
  // dependency OF the layer fails the same way, and the error's code and url fields differ between
  // runtimes (Bun reports neither the way Node did). Any error from an import of a file that IS there
  // is passed on as it is.
  const url = installOf().layerUrl(mod);
  if (!url) {
    throw new Error(
      `${tool} needs the design-to-code layer, which is not present in this install: neither a repo checkout's ` +
        `design-to-code/${mod}.ts nor the npm package's layer/${mod}.js. Reinstall @design-twin/dtwin, or run this MCP ` +
        `server from a repo checkout (bun bridge/src/figma-mcp.ts). Everything else on this server works either way.`
    );
  }
  return (await import(url.href)) as T;
}
const getComponentLayer = () => loadLayer<GetComponentModule>("get-component", "design_get_component");
const driftLintLayer = () => loadLayer<DriftLintModule>("drift-lint", "design_drift_lint");

// The export's component catalog is export-reader.ts readComponentCatalog's: the `files.componentsLocal` pointer
// (inside the export only), else an older export's inline components[] in design-system.json — the catalog `dtwin
// seed` reads too. No exportDir: export-reader's one precedence (FIGMA_EXPORT_DIR, else this project's export). The
// server adds only its own boundary: the export and the catalog file are held inside its start directory (a symlink
// out included), so these read tools never read outside the project.
function componentCatalogFile(exportDir?: string): string {
  const root = assertInsideCwd(exportRoot(exportDir), "exportDir");
  const catalog = readComponentCatalog(root);
  if ("error" in catalog) throw new Error(catalog.missing ? `${catalog.error}; from this server, figma_export_design_system with writeToDisk:true — or pass exportDir` : catalog.error);
  return assertInsideCwd(catalog.file, "the component catalog");
}

const exportDirShape = {
  exportDir: z
    .string()
    .optional()
    .describe(
      "Directory holding the design export, relative to the directory this server was started in. Default: FIGMA_EXPORT_DIR, else this project's export (design/export, or design/ on the older flat layout)."
    ),
};

registerTool(
  "design_get_component",
  {
    description:
      "Read ONE component out of the design export on disk, with its real variant node trees. Handle is the component's stable publish `key` (preferred — survives renames), its node id, or its exact name (an ambiguous name is an ERROR listing the keys, never a guess). Use this when building a screen and you need one component's actual variant visuals: the catalog is deliberately slim, so every COMPONENT_SET's heavy per-variant node trees live in their own file and this is the tool that follows that pointer. When the trees are too big to return, `detail.shortened.file` is the file that has them. Needs NO Figma connection and costs nothing — it reads files an earlier export already wrote.",
    inputSchema: {
      handle: z.string().describe("Component publish key, node id, or exact name. Keys come from design_drift_lint or the components.local.json catalog."),
      diff: z.boolean().optional().describe("COMPONENT_SET only: return `diff` INSTEAD of the whole variant trees — the default variant and, per other variant, only the layer fields that differ from it (layers matched by name path), plus `byProperty`: which variant property value changes which fields on which layer. The CLI's get-component --diff."),
      ...exportDirShape,
    },
    annotations: READ_ONLY,
  },
  guarded(async (a) => {
    const layer = await getComponentLayer();
    const res = layer.getComponent(componentCatalogFile(a.exportDir), a.handle);
    if (!res.found) return errorResult(`No component matches '${a.handle}' in the export. Try its publish key or id.`);
    // A catalog entry with no exported node tree is a real, non-error outcome (the export ran without
    // variantVisuals) — say so rather than returning an empty-looking success.
    if (!res.detail) {
      return textResult({
        component: res.component,
        detail: null,
        note: "No node trees were exported for this component — re-run the export with variantVisuals:true to get its variant visuals.",
      });
    }
    if (a.diff) {
      const diff = layer.variantDiff(res.detail, res.component);
      if (!diff) return errorResult(`'${a.handle}' is not a component set with exported variant trees — diff compares the variants of a COMPONENT_SET.`);
      // The default variant has no tree: no diff (diffing against another variant would mislead), and the reason.
      if ("problem" in diff && typeof diff.problem === "string") return textResult({ component: res.component, diff: null, note: diff.problem });
      return textResult({ component: res.component, diff });
    }
    const full = { component: res.component, detail: res.detail };
    // Too big: its trees are in a file of their own already, so that file is named (the variants themselves are listed in
    // `component`). A tree cut to its first layers would look like a smaller component.
    if (res.detailPath === undefined || compactJsonWithin(full, inlineLimitChars()) !== null) return textResult(full);
    const variants = res.detail.variants?.length;
    return textResult({
      component: res.component,
      detail: {
        shortened: {
          note: `SHORTENED: with its node trees this answer is over the ${inlineLimitChars().toLocaleString("en-US")} characters that fit here, so they are left out. The file has them whole, one layer to a line: read it with an offset and a limit, or search it for a variant's id.` +
            (variants === undefined ? "" : " Or pass diff:true for only what differs between the variants."),
          leftOut: variants === undefined ? { node: "shown 0 of 1" } : { "variants[].node": `shown 0 of ${variants}` },
          file: res.detailPath,
        },
      },
    });
  })
);

registerTool(
  "design_drift_lint",
  {
    description:
      "Check a codeconnect.local.json map against the design export for DRIFT, and report snapshot staleness. Joins on the stable publish `key`, so it catches the case Figma's own Code Connect ships silently (its node-id join misses renamed/republished components — issue #337): orphaned map entries, unmapped components, stale or uncovered props, kind/enum mismatches. Also warns when the export on disk is older than --max-age. Run it before building a screen (so you find out the map is wrong BEFORE generating code against it) and in CI/pre-commit. Needs NO Figma connection.",
    inputSchema: {
      map: z.string().optional().describe("Path to the map, relative to the server's start directory. Default: design/codeconnect.local.json (or a root codeconnect.local.json an older project still has)."),
      maxAgeHours: z.number().optional().describe("Warn if the export snapshot is older than this many hours. Omit for the built-in default."),
      catalogs: tolerantStringArray().optional().describe("More component catalog file(s) the map may point into, relative to the server's start directory — the CLI's --catalog (e.g. a library's components.json kept outside the export). components.library.json and every pulled library are read without it."),
      screens: tolerantStringArray().optional().describe("Screen export JSON file(s) (e.g. design/export/pages/<Page>/<Screen>__<id>.json), relative to the server's start directory — the CLI's --screen. Adds `screenCoverage`: how many of the component sets placed on THOSE screens your map covers (by key), with the same warnings the CLI prints. The number that matters before building a screen."),
      ...exportDirShape,
    },
    annotations: READ_ONLY,
  },
  guarded(async (a) => {
    // Every path is held inside the server's start directory; reading, checking and linting them is the CLI's
    // own run (design-to-code/drift-lint.ts runDriftLint), so the two cannot disagree on what a file means.
    // The project layout's map (design/codeconnect.local.json), or the root copy an older project still has.
    const mapFile = assertInsideCwd(a.map || findMapFile(process.cwd()).rel, "map");
    const catalogFile = componentCatalogFile(a.exportDir);
    const run = (await driftLintLayer()).runDriftLint({
      mapFile,
      catalogFile,
      extraCatalogFiles: (a.catalogs || []).map((f) => assertInsideCwd(f, "catalogs")),
      screenFiles: (a.screens || []).map((f) => assertInsideCwd(f, "screens")),
      ...(a.maxAgeHours ? { maxAgeMs: a.maxAgeHours * 3600000 } : {}),
    });
    if (run.status !== "linted") return errorResult(run.message);
    // Drift is a FINDING, not a tool failure — return it as a normal result so the agent reads the
    // errors instead of an isError blob it may discard. `ok` is the thing to branch on.
    return textResult({
      ok: run.errors.length === 0,
      catalogsRead: run.catalogs.map((c) => c.file),
      errors: run.errors,
      warnings: run.warnings,
      freshness: run.freshness,
      summary: run.summary,
      ...(run.coverage ? { screenCoverage: { ...run.coverage.coverage, warnings: run.coverage.warnings } } : {}),
    });
  })
);

const unregistered = MCP_TOOLS.filter((t) => !registered.has(t.name)).map((t) => t.name);
if (unregistered.length) throw new Error(`MCP_TOOLS lists ${unregistered.join(", ")}, which the server never registers`);

// The server, started: stdio guards, signal handlers, the stdio transport, then the bridge. NOT run at import — only
// when this file is the process entry (`bun figma-mcp.ts`, the .mcp.json entry) or `dtwin mcp` calls runServer() once
// it has loaded this module — so a suite can load it and drive `server` in process.
async function startServer() {
  // This process IS the user's MCP session: a stray rejection is logged and the session stays up; an
  // uncaught exception is logged and exits 1 (daemon.ts installCrashHandlers says why). Before that exit waits on
  // stderr, the cleanup lets go of what this process holds — the daemon socket it serves (unlinked) and the bridge's
  // port — synchronously, so a Claude Code that restarts the server at once finds 8787 free.
  // The settings first, as the bridge core once did at its load: a port no plugin can reach leaves nothing to serve.
  const settings = readSettings();
  if (!settings.ok) {
    console.error(settings.problem);
    exitFlushed(1);
    return;
  }
  daemon.installCrashHandlers(wlog, () => { session().release(); });
  // Before anything can write to stdout (client-presence.ts says why its stdout guard cannot wait for the client to go):
  // the stdio guards, the signal handlers, and the exit once the holder has let go.
  presence.start();
  // console.* through the streams' queue (Bun drops a direct console write that meets a full pipe) — and ALL of it to
  // stderr: stdout carries the JSON-RPC the transport writes and nothing else.
  installQueuedConsole({ logTo: "stderr" });
  // stdio is the transport Claude Code speaks; the WebSocket to the plugin is internal.
  const transport = new StdioServerTransport();
  await server.connect(transport);
  presence.watchStdin();
  // Resolve the bridge up front, so a port problem is reported at startup — but only REPORTED: the
  // stdio session stays up, every tool call retries the resolution, and a held port comes back as that
  // call's error (the port may be free by then). Exiting here killed the whole MCP server.
  let h: Upstream;
  try {
    h = await session().upstream();
  } catch (e) {
    console.error("[figma-mcp] MCP server up (stdio), but no bridge yet: " + errMsg(e) + " Tool calls will retry.");
    return;
  }
  console.error("[figma-mcp] MCP server up (stdio). " + (h.kind === "own"
    ? "Bridge listening on " + h.address + "."
    : "Sharing the bridge already running at " + h.address + "."));
}

/** Start the server as the process's MCP session: a startup failure is fatal (logged, exit 1). */
export function runServer(): void {
  startServer().catch((e) => {
    console.error("[figma-mcp] fatal:", errMsg(e));
    exitFlushed(1);
  });
}
export { server };

if (import.meta.main) runServer();

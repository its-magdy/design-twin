// Behavioural smoke test for the MCP server: boot the REAL bridge/src/figma-mcp.ts over stdio with the
// SDK's own client, list its tools, and call the ones that need no Figma connection.
//   bun test/mcp-smoke.test.ts
// bridge.test.ts checks src/figma-mcp.ts by reading its SOURCE text; nothing there would catch a tool whose
// schema fails at registration time, or a server that writes a log line to stdout and corrupts the
// protocol stream. This does.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ok, report } from "./assert.ts";
import { must } from "./fixtures.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ProgressNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import type { JSONRPCMessage, Progress } from "@modelcontextprotocol/sdk/types.js";
// The plugin stand-in — see fake-plugin.ts.
import { fakePlugin, fail, HANG, type FakePlugin } from "./fake-plugin.ts";
import { malformed } from "./fixtures.ts";
import { EDITS_OFF_MESSAGE, pendingNote, rejectedMessage, unreviewedMessage, waitingMessage } from "../bridge/src/commands.ts";
import { REVIEW_CARD_MAX_MS, REVIEW_HOLD_MS, REVIEW_IDLE_MS } from "../bridge/src/timeouts.ts";
import type { PingReply, ScreenReply, ScreenshotReply, WhoamiReply, WriteImpactReply, WriteImpactStep, WritePending, WriteReply, WriteResult } from "../bridge/src/commands.ts";
import type { BridgeFrame, CommandFrame } from "../bridge/src/server-core.ts";
// Type-only: erased before Bun runs this file, so the server module is NOT imported here (it is
// booted as a subprocess below — importing it would start a real bridge + stdio transport).
import type { GetComponentModule, DriftLintModule } from "../bridge/src/figma-mcp.ts";
import type * as GetComponentMod from "../design-to-code/get-component.ts";
import type * as DriftLintMod from "../design-to-code/drift-lint.ts";
import { isUnknownArray } from "../bridge/src/json-util.ts";
import { LAYER, missingHints } from "../bridge/pack.ts";
import { MCP_TOOLS, planeOf } from "../bridge/src/mcp-tools.ts";
import { setTimeout as sleep } from "node:timers/promises";

// Compile-time only. figma-mcp.ts declares its OWN view of the two design-to-code modules it loads
// lazily (it cannot reference them: the bridge package ships bridge/src and, in place of the layer, bundles of it). Nothing else ties those local interfaces to
// the real modules, so drift between them would only show at runtime, inside a tool call. The test
// program sees both trees, so it checks here that the real modules still satisfy the server's view.
type Assert<T extends true> = T;
// Exported only so noUnusedLocals accepts a type whose whole job is to be checked, never referenced.
export type McpLayerConformance = [
  Assert<typeof GetComponentMod extends GetComponentModule ? true : false>,
  Assert<typeof DriftLintMod extends DriftLintModule ? true : false>,
];

// A tools/call JSON-RPC reply as the SDK client hands it back: a CallToolResult, or the legacy
// `{ toolResult }` compatibility shape (never sent by this server, so reading it fails the check).
type JsonRpcReply = Awaited<ReturnType<Client["callTool"]>>;
/** The text of a reply's first content block — throws (like the untyped `r.content[0].text` did) when there is none. */
function firstText(r: JsonRpcReply): string {
  const content: unknown = "content" in r ? r.content : undefined;
  const c: unknown = isUnknownArray(content) ? content[0] : undefined;
  if (typeof c !== "object" || c === null || !("type" in c) || c.type !== "text" || !("text" in c) || typeof c.text !== "string") throw new Error("tool reply has no text content");
  return c.text;
}
// figma_write's dryRun result — figma-mcp.ts previewWrites() (an inferred return type, not exported): the fields read below.
interface WritePreview { dryRun: boolean; applied: boolean; creates: number; overwrites: number; moves?: number; deletes?: number; invalid: number; refusedByFile?: number; steps: Array<{ target: string | null; effect?: string; invalid?: string; newMode?: string; change?: string; fields?: Array<{ field: string; to: string }>; affects?: Record<string, number>; refusedByFile?: string; plan?: { create: string[]; update: string[] } }>; editsAllowed: boolean | null; wouldRefuse?: string; wouldWait?: boolean; waitReason?: string; waitingTicket?: string; note: string }
// The compact result exportResult() returns once an export is written to disk: only its note is read.
interface WrittenExport { note: string }

const CWD = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-mcp-"));

// The suite reports its own failures (report() sets the exit code); nothing awaits the IIFE.
void (async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts")],
    // A spare allowed port so a developer's live bridge on 8787 doesn't fail the run, and a fixed
    // token so booting never mints/saves one into the user's real config dir.
    env: { ...process.env, FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: "smoke-test-token", MAX_MCP_OUTPUT_TOKENS: "" },
    cwd: CWD,
    stderr: "ignore",
  });
  const client = new Client({ name: "mcp-smoke", version: "0.0.0" });
  try {
    await client.connect(transport);
    const bridgePkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "bridge", "package.json"), "utf8")) as { version: string };
    ok("the server reports its name and the package's own version (not a literal that drifts)",
      client.getServerVersion()?.name === "designtwin" && client.getServerVersion()?.version === bridgePkg.version);

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    ok(`lists exactly MCP_TOOLS, in its order (${MCP_TOOLS.length})`, names.join() === MCP_TOOLS.map((t) => t.name).join());
    ok("each tool's readOnlyHint is its plane in MCP_TOOLS", tools.every((t) => (t.annotations?.readOnlyHint === true) === (planeOf(t.name) === "read")));
    ok("every tool has a description and an object input schema", tools.every((t) => t.description && t.inputSchema && t.inputSchema.type === "object"));
    const write = tools.find((t) => t.name === "figma_write");
    if (!write) throw new Error("figma_write is not listed");
    ok("figma_write is the ONLY non-read-only tool, and is marked destructive", write.annotations?.destructiveHint === true && write.annotations.readOnlyHint === false
      && tools.filter((t) => !(t.annotations && t.annotations.readOnlyHint)).map((t) => t.name).join() === "figma_write");
    ok("figma_write exposes dryRun", !!write.inputSchema.properties?.dryRun);

    const dry = await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createFrame", name: "Card" }, { op: "setFill", nodeId: "1:2", color: "#ff0000" }, { op: "setText", nodeId: "1:3" }] } });
    const preview = JSON.parse(firstText(dry)) as WritePreview;
    ok("dryRun previews without a plugin connected, and applies nothing", !dry.isError && preview.dryRun === true && preview.applied === false);
    ok("…and with no plugin connected it cannot tell whether edits are allowed (editsAllowed:null), without waiting for one", preview.editsAllowed === null && preview.wouldRefuse === undefined);
    ok("dryRun separates creates from overwrites and flags an invalid op", preview.creates === 1 && preview.overwrites === 2 && preview.invalid === 1 && preview.steps[1]?.target === "1:2" && /missing text/.test(preview.steps[2]?.invalid ?? ""));
    const dryModes = await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "setVariableMode", nodeId: "1:2", collection: "Theme", mode: "Dark" }, { op: "clearVariableMode", nodeId: "1:2", collection: "Theme" }, { op: "setVariableMode", nodeId: "1:2", collection: "Theme" }] } });
    const modes = JSON.parse(firstText(dryModes)) as WritePreview;
    ok("dryRun previews variable-mode ops as overwrites saying what changes, and flags one without a mode",
      !dryModes.isError && modes.overwrites === 3 && modes.invalid === 1 && modes.steps[0]?.newMode === "Dark" && modes.steps[1]?.newMode === "inherited"
      && /the 'Theme' variable mode goes from its current mode to 'Dark'/.test(modes.steps[0]?.change ?? "") && /missing mode/.test(modes.steps[2]?.invalid ?? ""));

    // createTree: one op for a whole screen. The dry run describes it, and refuses a read field by name, through the tool.
    const tree = { name: "Screen", box: { w: 390, h: 844 }, layout: { display: "flex", flexDirection: "column", gap: 8 }, children: [{ text: "Title", handle: "title" }, { name: "Body", widthMode: "fill" }] };
    const dryTree = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", tree }, { op: "createTree", page: "Screens", tree: { rotation: 15 } }] } }))) as WritePreview;
    ok("dryRun previews a createTree as one create with a plain description, and flags a read field it cannot set by name",
      dryTree.creates === 2 && dryTree.invalid === 1 && dryTree.steps[0]?.target === "new frame on the current page"
      && /^creates frame 'Screen' 390×844, vertical auto-layout with 3 nodes \(2 frames, 1 text\) on the current page, placed beside the existing frames; ids come back for 'title'/.test(dryTree.steps[0]?.change ?? "")
      && dryTree.steps[1]?.target === "new frame on page 'Screens'" && dryTree.steps[1]?.invalid === "tree.rotation: a read field a write cannot set yet");
    // Design-system references: named in the dry run (it does not read the file); a misplaced one refused by path.
    const refsTree = { layout: { display: "flex" }, tokens: { itemSpacing: "space/md" }, children: [{ component: "Button", props: { Size: "Large" } }, { text: "Hi", styles: { text: "Body" } }] };
    const dryRefs = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", tree: refsTree }, { op: "createTree", tree: { children: [{ text: "x", props: { a: "b" } }] } }] } }))) as WritePreview;
    ok("dryRun names a spec's components, variables and text styles, and refuses `props` off an instance, through the tool",
      dryRefs.creates === 2 && dryRefs.invalid === 1
      && /with 3 nodes \(1 frame, 1 text, 1 instance\)/.test(dryRefs.steps[0]?.change ?? "")
      && /components 'Button'; variables 'space\/md'; text styles 'Body'/.test(dryRefs.steps[0]?.change ?? "")
      && dryRefs.steps[1]?.invalid === "tree.children[0]: `props` is only on an INSTANCE node");
    // patch / move / delete: one row per patched field; a move and a delete counted apart; a bad patch refused by path.
    const dryPatch = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [
      { op: "patch", nodeId: "1:2", set: { text: "Hi", tokens: { opacity: "alpha/md" } } }, { op: "patch", nodeId: "1:3", set: { type: "FRAME" } },
      { op: "move", nodeId: "1:4", parentId: "1:5" }, { op: "delete", nodeId: "1:6" },
    ] } }))) as WritePreview;
    ok("dryRun previews a patch as an overwrite with one row per field, counts a move and a delete, and refuses a field a patch cannot set, through the tool",
      dryPatch.overwrites === 2 && dryPatch.moves === 1 && dryPatch.deletes === 1 && dryPatch.invalid === 1
      && JSON.stringify(dryPatch.steps[0]?.fields) === JSON.stringify([{ field: "text", to: '"Hi"' }, { field: "tokens", to: '{"opacity":"alpha/md"}' }])
      && /^set\.type: a patch cannot set it/.test(dryPatch.steps[1]?.invalid ?? "") && dryPatch.steps[3]?.effect === "deletes");
    ok("…and with no plugin to count what a source edit (a patch may be one) carries to, the note says so instead of guessing",
      /none answered \(no plugin is connected\)/.test(dryPatch.note) && dryPatch.steps.every((st) => st.affects === undefined));
    const dryProto = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", tree: { handle: "__proto__" } }] } }))) as WritePreview;
    ok("dryRun refuses a '__proto__' handle (the plugin's reply could not carry it back), through the tool",
      dryProto.invalid === 1 && /^tree\.handle '__proto__' cannot be a handle/.test(dryProto.steps[0]?.invalid ?? ""));
    ok("figma_write's published schema stays short: the tree is an open object, not the grammar", (() => {
      const item = JSON.stringify(write.inputSchema.properties?.ops);
      return /"tree":\{"type":"object"/.test(item) && !/"children"/.test(item);
    })());

    const bad = await client.callTool({ name: "figma_write", arguments: { ops: [{ op: "deleteEverything" }] } }).catch((e: unknown) => ({ isError: true, thrown: String(e instanceof Error ? e.message : e) }));
    ok("an op outside the four implemented ones is rejected at the schema boundary", bad.isError === true);

    // fill / color are hex colours: a name or a malformed value is refused at the schema, not painted as a wrong colour.
    const callWrite = async (op: object): Promise<{ isError: boolean; text: string }> => {
      try {
        const r = await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [op] } });
        return { isError: r.isError === true, text: firstText(r) };
      } catch (e) { return { isError: true, text: String(e instanceof Error ? e.message : e) }; }
    };
    const badFill = await callWrite({ op: "createFrame", fill: "red" });
    ok("figma_write refuses a colour name as a fill, naming the expected form", badFill.isError && /hex colour like #1A2B3C/.test(badFill.text));
    const badColor = await callWrite({ op: "setFill", nodeId: "1:2", color: "#12" });
    ok("figma_write refuses a malformed setFill color", badColor.isError && /hex colour like #1A2B3C/.test(badColor.text));
    ok("figma_write refuses a bare-digit colour and a createText fill that is not hex",
      (await callWrite({ op: "setFill", nodeId: "1:2", color: "ff0000" })).isError && (await callWrite({ op: "createText", text: "x", fill: "#gggggg" })).isError);
    ok("figma_write still accepts #rgb, #rgba, #rrggbb and #rrggbbaa", (await Promise.all(["#f00", "#f008", "#FF0000", "#ff000080"].map((c) => callWrite({ op: "setFill", nodeId: "1:2", color: c })))).every((r) => !r.isError));
    ok("figma_write accepts fill \"\" (no fill) on createFrame/createText but refuses color \"\" on setFill",
      !(await callWrite({ op: "createFrame", fill: "" })).isError && !(await callWrite({ op: "createText", text: "x", fill: "" })).isError &&
      (await callWrite({ op: "setFill", nodeId: "1:2", color: "" })).isError);
    ok("figma_write's published schema carries the hex pattern for fill and color", (() => {
      const item = JSON.stringify(write.inputSchema.properties?.ops);
      return /"fill":\{[^}]*"pattern"/.test(item) && /"color":\{[^}]*"pattern"/.test(item);
    })());

    const status = await client.callTool({ name: "figma_status", arguments: {} });
    ok("figma_status answers with no plugin connected (no hang, parseable JSON)", (() => { try { JSON.parse(firstText(status)) as unknown; return true; } catch { return false; } })());
    const setup = (() => { try { const v: unknown = JSON.parse(firstText(status)); return typeof v === "object" && v !== null && "setup" in v ? v.setup : null; } catch { return null; } })();
    const repoManifest = path.join(import.meta.dirname, "..", "figma-plugin", "manifest.json");
    ok("…with `setup`: from this checkout the checkout's own manifest, and the import steps naming it",
      typeof setup === "object" && setup !== null && "importPath" in setup && setup.importPath === repoManifest && "installed" in setup && setup.installed === true &&
      "steps" in setup && Array.isArray(setup.steps) && setup.steps.some((s: unknown) => typeof s === "string" && s.includes("Import plugin from manifest")) &&
      setup.steps.some((s: unknown) => typeof s === "string" && s.includes(repoManifest)) && "note" in setup && typeof setup.note === "string" && setup.note.includes("dtwin plugin import"));

    // design_drift_lint is the CLI's own run (design-to-code/drift-lint.ts runDriftLint — test/drift-lint-run.test.ts
    // checks the run and the CLI/tool parity). Here only the wiring over stdio: a run that is not linted is a tool
    // error carrying the run's message, a linted one a normal result.
    {
      const ex = path.join(CWD, "ddl");
      fs.mkdirSync(path.join(ex, "design-system"), { recursive: true });
      fs.writeFileSync(path.join(ex, "design-system.json"), JSON.stringify({ files: { componentsLocal: "design-system/components.local.json" } }));
      fs.writeFileSync(path.join(ex, "design-system", "components.local.json"), JSON.stringify({ exportedAt: new Date().toISOString(), components: [{ key: "k-local", id: "1:1", name: "Row", type: "COMPONENT" }] }));
      fs.writeFileSync(path.join(CWD, "lib-map.json"), JSON.stringify({ version: 1, components: { "k-local": { figma: { key: "k-local", name: "Row" }, code: { module: "src/ui/Row.tsx", export: "Row" } } } }));
      fs.writeFileSync(path.join(CWD, "bad-map.json"), JSON.stringify({ components: "not-an-object", bogus: 1 }));
      const invalid = await client.callTool({ name: "design_drift_lint", arguments: { map: "bad-map.json", exportDir: "ddl" } });
      ok("design_drift_lint: an invalid map is a tool error mentioning map-invalid", invalid.isError === true && /\[map-invalid\]/.test(firstText(invalid)) && /not a valid component map/.test(firstText(invalid)));
      const good = await client.callTool({ name: "design_drift_lint", arguments: { map: "lib-map.json", exportDir: "ddl" } });
      ok("design_drift_lint: a clean map is a normal result with ok:true and the catalogs read", good.isError !== true && /"ok":\s*true/.test(firstText(good)) && /"catalogsRead"/.test(firstText(good)));
    }

    // design_drift_lint with NO arguments on a `dtwin init` project: the map defaults to the project
    // layout's design/codeconnect.local.json and the export to design/export (like the CLI), not to a root
    // codeconnect.local.json and a bare design/. Its own server, started in that project.
    {
      const proj = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-mcp-layout-"));
      const ex = path.join(proj, "design", "export");
      fs.mkdirSync(path.join(ex, "design-system"), { recursive: true });
      fs.writeFileSync(path.join(ex, "design-system.json"), JSON.stringify({ files: { componentsLocal: "design-system/components.local.json" } }));
      fs.writeFileSync(path.join(ex, "design-system", "components.local.json"), JSON.stringify({ exportedAt: new Date().toISOString(), components: [{ key: "k-row", id: "1:1", name: "Row", type: "COMPONENT" }] }));
      const mapFile = path.join(proj, "design", "codeconnect.local.json");
      fs.writeFileSync(mapFile, JSON.stringify({ version: 1, components: { "k-row": { figma: { key: "k-row", name: "Row" }, code: { module: "src/ui/Row.tsx", export: "Row" } } } }));
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "FIGMA_EXPORT_DIR") env[k] = v;
      const tl = new StdioClientTransport({
        command: process.execPath,
        args: [path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts")],
        env: { ...env, FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: "smoke-test-token", MAX_MCP_OUTPUT_TOKENS: "" },
        cwd: proj,
        stderr: "ignore",
      });
      const cl = new Client({ name: "mcp-smoke-layout", version: "0.0.0" });
      try {
        await cl.connect(tl);
        const r = await cl.callTool({ name: "design_drift_lint", arguments: {} });
        const text = firstText(r);
        ok("no-argument design_drift_lint on a design/export + design/codeconnect.local.json project → ok", r.isError !== true && /"ok":\s*true/.test(text));
        fs.rmSync(mapFile);
        const miss = await cl.callTool({ name: "design_drift_lint", arguments: {} });
        const missText = firstText(miss);
        ok("…and with no map, the error and its scaffold hint name design/codeconnect.local.json",
          miss.isError === true && /map-bootstrap\.ts["']? <components\.local\.json> --out ["']?[^"'\n]*design[/\\]codeconnect\.local\.json/.test(missText));
      } finally {
        await cl.close().catch(() => {});
        fs.rmSync(proj, { recursive: true, force: true });
      }
    }

    // design_get_component / design_drift_lint read the export's component catalog through export-reader.ts
    // readComponentCatalog (test/export-reader.test.ts checks pre-split, split, missing pointer and pointer-outside-
    // the-export). Here only the wiring: the reader's refusal is the tool error, an older export's inline
    // components[] is read as `dtwin seed` reads it, and an exportDir outside the server's directory is refused.
    {
      const dsx = path.join(CWD, "dsx");
      fs.mkdirSync(dsx, { recursive: true });
      const get = async (manifest: string, exportDir = "dsx") => {
        fs.writeFileSync(path.join(dsx, "design-system.json"), manifest);
        const r = await client.callTool({ name: "design_get_component", arguments: { handle: "Btn", exportDir } });
        return { isError: r.isError === true, text: firstText(r) };
      };
      const nul = await get("null");
      ok("design_get_component: the reader's refusal is the tool error", nul.isError && /is not a design-system manifest/.test(nul.text));
      const inline = await get(JSON.stringify({ exportedAt: new Date().toISOString(), components: [{ key: "k-old", id: "1:1", name: "Btn" }] }));
      ok(`design_get_component: an older export's inline components[] resolves (got ${inline.text.slice(0, 160)})`, !inline.isError && /"k-old"/.test(inline.text));
      fs.writeFileSync(path.join(CWD, "old-map.json"), JSON.stringify({ version: 1, components: { "k-old": { figma: { key: "k-old", name: "Btn" }, code: { module: "src/ui/Btn.tsx", export: "Btn" } } } }));
      const lint = await client.callTool({ name: "design_drift_lint", arguments: { map: "old-map.json", exportDir: "dsx" } });
      ok(`design_drift_lint: an older export's inline components[] is linted (got ${firstText(lint).slice(0, 160)})`, lint.isError !== true && /"ok":\s*true/.test(firstText(lint)));
      fs.writeFileSync(path.join(dsx, "components.local.json"), JSON.stringify({ components: [{ key: "k1", id: "1:1", name: "Btn" }] }));
      const good = await get(JSON.stringify({ files: { componentsLocal: "components.local.json" } }));
      ok("design_get_component: a split export resolves through its pointer (control)", !good.isError && /"k1"/.test(good.text));
      // diff:true: the layer's variantDiff on the detail file the entry points at (test/variant-diff.test.ts checks its values)
      const chipNode = (id: string, color: string) => ({ id, type: "COMPONENT", name: id, children: [{ id: id + ":1", type: "RECTANGLE", name: "Bg", fills: [{ type: "solid", color }] }] });
      fs.mkdirSync(path.join(dsx, "components"), { recursive: true });
      fs.writeFileSync(path.join(dsx, "components", "Chip.json"), JSON.stringify({ name: "Chip", setId: "2:0", variants: [
        { id: "2:1", name: "State=Rest", values: { State: "Rest" }, node: chipNode("2:1", "#eeeeee") },
        { id: "2:2", name: "State=Hover", values: { State: "Hover" }, node: chipNode("2:2", "#dddddd") }] }));
      fs.writeFileSync(path.join(dsx, "components.local.json"), JSON.stringify({ components: [{ key: "k1", id: "1:1", name: "Btn" },
        { key: "kchip", id: "2:0", name: "Chip", type: "COMPONENT_SET", variantsFile: "components/Chip.json" }] }));
      const diffed = await client.callTool({ name: "design_get_component", arguments: { handle: "kchip", exportDir: "dsx", diff: true } });
      const diffText = firstText(diffed);
      ok(`design_get_component diff:true returns the variant diff instead of the trees (got ${diffText.slice(0, 160)})`,
        diffed.isError !== true && /"byProperty"/.test(diffText) && /"State=Hover"/.test(diffText) && /"fills\[0\]\.color"/.test(diffText) && !/"detail"/.test(diffText));
      fs.writeFileSync(path.join(dsx, "components", "Chip.json"), JSON.stringify({ name: "Chip", setId: "2:0", variants: [
        { id: "2:1", name: "State=Rest", values: { State: "Rest" } },
        { id: "2:2", name: "State=Hover", values: { State: "Hover" }, node: chipNode("2:2", "#dddddd") }] }));
      const treeless = await client.callTool({ name: "design_get_component", arguments: { handle: "kchip", exportDir: "dsx", diff: true } });
      const treelessText = firstText(treeless);
      ok(`design_get_component diff:true when the default variant has no tree: diff null and a note naming it, not a diff against another variant (got ${treelessText.slice(0, 160)})`,
        treeless.isError !== true && /"diff":null/.test(treelessText) && /default variant 'State=Rest'/.test(treelessText) && !/"byProperty"/.test(treelessText));
      const flatDiff = await client.callTool({ name: "design_get_component", arguments: { handle: "k1", exportDir: "dsx", diff: true } });
      ok("design_get_component diff:true on an entry with no variant trees says so (the no-trees note, not a diff)",
        flatDiff.isError !== true && /variantVisuals:true/.test(firstText(flatDiff)) && !/"byProperty"/.test(firstText(flatDiff)));
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-mcp-outside-"));
      const esc = await client.callTool({ name: "design_get_component", arguments: { handle: "Btn", exportDir: outside } });
      ok("design_get_component: an exportDir outside the server directory is refused",
        esc.isError === true && /exportDir must stay inside the directory this server was started in/.test(firstText(esc)));
    }

    // ---- the inline size guard, end to end, with a fake plugin answering the export.
    // It never identifies (no hello), and answers exportSelection only: every other command is left unanswered.
    let kids = 3;
    let ticks = 0; // progress frames to send before the reply, as ui.html relays a bridge-triggered run's
    let burst = false;
    const plugin = fakePlugin(8789, { token: "smoke-test-token", hello: false, unhandled: HANG, on: { exportSelection: (_args, ctx) => {
      for (let i = 1; i <= ticks; i++) ctx.progress({ phase: "pages", page: { index: i, of: ticks, name: "P" + i }, nodes: i * 10 });
      const children = Array.from({ length: kids }, (_, i) => ({ id: "9:" + i, name: "Row " + i, type: "FRAME", box: { x: 0, y: i * 40, w: 390, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }] }));
      // The REAL exportSelection shape (figma-plugin/src/collect.ts screenResult) — the bridge now
      // checks every reply against commands.ts before a tool sees it.
      // Not a full ScreenReply on purpose: its screen manifest carries only `nodes`.
      const screen = { exportedAt: "2026-09-21T00:00:00Z", screen: "Big", manifest: { nodes: kids + 1 }, nodes: [{ id: "9:999", name: "Big", type: "FRAME", box: { x: 0, y: 0, w: 390, h: 844 }, children }] };
      const result = malformed<ScreenReply>({ screenName: "Big", screen, variables: { collections: [], variables: [], hygiene: [] }, assets: [] });
      // `burst` = the WORST timing: every tick and the reply in the same event-loop turn. Otherwise
      // the reply trails the ticks by 50 ms (a real run's ticks are >=250 ms apart and long before
      // its reply). The SDK CLIENT (1.30: Protocol._onnotification dispatches on a microtask,
      // _onresponse deletes the progress handler synchronously) drops a notification that shares a
      // stdout read chunk with the response, so `onprogress` delivery is only asserted with the
      // delay; the burst case asserts what the SERVER owns — the order on the wire.
      if (ticks && !burst) return new Promise<ScreenReply>((res) => { setTimeout(() => res(result), 50); });
      return result;
    } } });
    await plugin.opened;
    const small = await client.callTool({ name: "figma_export_selection", arguments: { format: "json" } });
    ok("a small export still comes back INLINE", !small.isError && (JSON.parse(firstText(small)) as ScreenReply).screen.nodes[0]?.children?.length === 3);
    kids = 1500; // ~200 KB of indented JSON — far past the 25k-token default
    const big = await client.callTool({ name: "figma_export_selection", arguments: {} });
    const idx = JSON.parse(firstText(big)) as WrittenExport;
    ok("an export past the client's output cap is written to disk on its own, and the result says why", !big.isError && firstText(big).length < 8000 && /WITHOUT being asked/.test(idx.note) && /k tokens/.test(idx.note) && fs.existsSync(path.join(CWD, "design")));
    const refused = await client.callTool({ name: "figma_export_selection", arguments: { writeToDisk: false, format: "json" } });
    ok("…and an explicit writeToDisk:false is an error with the size, never a truncated result", refused.isError === true && /writeToDisk:false was passed/.test(firstText(refused)));
    // the limit is already at the 48,000-char cap, so the hint must not say the variable raises it.
    ok("the size message says MAX_MCP_OUTPUT_TOKENS can only lower the limit (it never raises it past the cap)",
      /MAX_MCP_OUTPUT_TOKENS can only lower this/.test(firstText(refused)) && !/raises it/.test(firstText(refused)) && !/raises it/.test(idx.note));

    // MCP progress: a call that carries a progressToken (the SDK client adds one for `onprogress`) gets
    // the plugin's relayed ticks as notifications/progress, with a strictly increasing `progress`.
    kids = 3;
    ticks = 2;
    const seen: Progress[] = [];
    const withProgress = await client.callTool({ name: "figma_export_selection", arguments: {} }, undefined, { onprogress: (p) => seen.push(p) });
    const p0 = must(seen[0], "first progress notification");
    const p1 = must(seen[1], "second progress notification");
    ok("export tools forward the plugin's progress as notifications/progress (increasing, with a message)",
      !withProgress.isError && seen.length === 2 && p0.progress < p1.progress && p1.message === "pages, page 2 of 2 (P2), 20 nodes");
    // Wire order under the worst timing: the raw frames the client transport hands up, in order.
    // Before withProgress held the result back, the last notification was written AFTER the result
    // (fire-and-forget sendNotification vs. the reply resolving in the same turn) — and a
    // notifications/progress after its result is one no client can use.
    burst = true;
    const wire: string[] = [];
    const prev = transport.onmessage;
    transport.onmessage = (m: JSONRPCMessage) => {
      if ("method" in m && m.method === "notifications/progress") wire.push("progress");
      else if ("id" in m && "result" in m) wire.push("result");
      prev?.(m);
    };
    for (let i = 0; i < 5; i++) await client.callTool({ name: "figma_export_selection", arguments: {} }, undefined, { onprogress: () => {} });
    if (prev) transport.onmessage = prev; else delete transport.onmessage;
    ok("…and with ticks and the reply sent in ONE turn, every notifications/progress is on the wire before its result (5 runs)",
      wire.join(",") === Array(5).fill("progress,progress,result").join(","));
    burst = false;
    const quiet: unknown[] = [];
    client.setNotificationHandler(ProgressNotificationSchema, (n) => { quiet.push(n); });
    await client.callTool({ name: "figma_export_selection", arguments: {} });
    ok("…and a call WITHOUT a progressToken is sent none", quiet.length === 0);

    // Daemon-routed: a SECOND MCP server on the same port cannot bind it (this one holds the bridge), so
    // it can only answer an export by routing through the daemon socket this one serves (figma-mcp.ts
    // resolveHolder). The plugin's ticks must reach ITS client as notifications/progress too (MCP spec
    // 2025-06-18, basic/utilities/progress) — relayed as daemon progress frames (daemon.ts).
    const transport2 = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts")],
      env: { ...process.env, FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: "smoke-test-token", MAX_MCP_OUTPUT_TOKENS: "" },
      cwd: CWD,
      stderr: "ignore",
    });
    const client2 = new Client({ name: "mcp-smoke-2", version: "0.0.0" });
    try {
      await client2.connect(transport2);
      {
        const seen2: Progress[] = [];
        const via = await client2.callTool({ name: "figma_export_selection", arguments: { format: "json" } }, undefined, { onprogress: (p) => seen2.push(p) });
        const s0b = must(seen2[0], "first daemon-routed progress notification");
        const s1b = must(seen2[1], "second daemon-routed progress notification");
        ok("a DAEMON-ROUTED export (a second session sharing this one's bridge) forwards the plugin's progress as notifications/progress too",
          !via.isError && (JSON.parse(firstText(via)) as ScreenReply).screen.nodes[0]?.children?.length === 3
          && seen2.length === 2 && s0b.progress < s1b.progress && s1b.message === "pages, page 2 of 2 (P2), 20 nodes");
        burst = true;
        const wire2: string[] = [];
        const prev2 = transport2.onmessage;
        transport2.onmessage = (m: JSONRPCMessage) => {
          if ("method" in m && m.method === "notifications/progress") wire2.push("progress");
          else if ("id" in m && "result" in m) wire2.push("result");
          prev2?.(m);
        };
        for (let i = 0; i < 3; i++) await client2.callTool({ name: "figma_export_selection", arguments: {} }, undefined, { onprogress: () => {} });
        if (prev2) transport2.onmessage = prev2; else delete transport2.onmessage;
        ok("…and with ticks and the reply sent in ONE turn, every daemon-relayed notifications/progress is on the wire before its result (3 runs)",
          wire2.join(",") === Array(3).fill("progress,progress,result").join(","));
        burst = false;
      }
    } finally {
      await client2.close().catch(() => {});
    }
    ticks = 0;

    // A NAMED `client` is waited for (figma-mcp.ts bridge.request, same bounded wait as `--client
    // <name>` in the CLI and the daemon): the fake plugin above never identified, so "Late File"
    // matches nothing when the call starts; a second window that says hello 400 ms later must be
    // routed to, not refused. A bare connId never waits: an unknown `c9` fails at once.
    const late = fakePlugin(8789, { token: "smoke-test-token", hello: false, unhandled: HANG, on: { ping: (): PingReply => ({ pong: true, page: "Cover", file: "Late File" }) } });
    await late.opened;
    const t0 = Date.now();
    const pending = client.callTool({ name: "figma_status", arguments: { client: "Late File" } });
    setTimeout(() => late.hello({ instanceId: "fig-late", file: "Late File" }), 400);
    const routed = await pending;
    const routedMs = Date.now() - t0;
    // With a `client`, figma_status pings first and lists the roster after (so the roster shows the
    // window the ping reached, identified); the ping's own `file` is the proof it was routed by name.
    const statusOf = (r: JsonRpcReply): { pong?: boolean; file?: string } => JSON.parse(firstText(r)) as { pong?: boolean; file?: string };
    ok("a NAMED client that lands after the call started is waited for and routed to (not refused on the first file that connected)",
      !routed.isError && late.commands("ping").length > 0 && statusOf(routed).pong === true && statusOf(routed).file === "Late File");
    ok("…and the wait ends as soon as the name matches, not at the 15 s window (took " + routedMs + " ms)", routedMs >= 300 && routedMs < 5000);
    const t1 = Date.now();
    const bare = await client.callTool({ name: "figma_status", arguments: { client: "c9" } });
    ok("a bare connId that nobody has is refused at once with the connected list (no wait)",
      bare.isError === true && /no connected Figma file matches 'c9'/.test(firstText(bare)) && /Late File/.test(firstText(bare)) && Date.now() - t1 < 2000);
    late.close();
    plugin.close();
    await sleep(200); // both sockets gone: the bridge has NO client now

    // ---- "Allow edits" (figma-plugin/src/edits.ts), as figma_write sees it. The fake plugin answers whoami with the
    // checkbox's state and refuses a write the way writes.ts does while it is off.
    let editsOn = false;
    let failWith: WriteResult | null = null; // set to make the next writes fail the way writes.ts reports it
    let lastWrite: unknown = null; // the args of the last write the plugin got
    let reviewOn = false; // "Review each change first" as whoami reports it
    let reviewLayers = 0; // the layers changed since the designer's last approval, as whoami reports them
    let holdWrite = false; // the next write waits for the designer: answered {pending, ticket} (review.ts)
    let lastHold: unknown = undefined; // the holdMs the last write was sent with
    // The hold a write or a poll is sent with: REVIEW_HOLD_MS less what the server spent on the call before it (counted
    // from the call's arrival, so the first answer stays under the client's limit).
    const ticketArgs = (x: unknown): Record<string, unknown> => (typeof x === "object" && x !== null ? { ...x } : {});
    const holdNear = (h: unknown): boolean => typeof h === "number" && h <= REVIEW_HOLD_MS && h > REVIEW_HOLD_MS - 5000;
    // The plugin's side of the ticket: the write waiting now; its first poll is pending again, the next gets the result.
    const TICKET = "rv-1-abcde";
    let waitingTicket: string | null = null;
    let ticketPolls = 0;
    let ticketDone: WriteResult | null = null;
    const pendingReply = (): WritePending => ({ pending: true, ticket: TICKET, why: "'Review each change first' is on", waited: "45 s", note: pendingNote(TICKET, REVIEW_IDLE_MS) });
    const editsPlugin = fakePlugin(8789, { token: "smoke-test-token", hello: { instanceId: "fig-edits", file: "Edits File" }, unhandled: HANG, on: {
      whoami: (): WhoamiReply => ({ instanceId: "fig-edits", startedAt: 0, uptimeMs: 1, file: "Edits File", page: "Page", pageId: "0:1", editorType: "figma", pluginVersion: "0.0.0", fileKey: null, fileKeyAvailable: false, editsAllowed: editsOn, reviewWrites: reviewOn, reviewLayers, ...(waitingTicket ? { reviewWaiting: waitingTicket } : {}) }),
      write: (a): WriteReply => {
        lastWrite = { ops: a.ops };
        lastHold = a.holdMs;
        if (waitingTicket) return { ok: false, applied: [], refused: "waiting", error: waitingMessage(waitingTicket) };
        if (holdWrite) { waitingTicket = TICKET; return pendingReply(); }
        return failWith ?? (editsOn ? { ok: true, applied: [{ id: "1:9" }] } : { ok: false, applied: [], refused: "edits-off", error: EDITS_OFF_MESSAGE });
      },
      writeTicket: (a) => {
        if (a.ticket !== TICKET) return fail("No write is waiting under ticket '" + a.ticket + "' in this file.");
        if (ticketDone) return ticketDone;
        if (a.cancel) { waitingTicket = null; ticketDone = { ok: false, applied: [], refused: "unreviewed", unreviewed: "withdrawn", error: unreviewedMessage("withdrawn", 0) }; return ticketDone; }
        if (++ticketPolls < 2) return pendingReply();
        waitingTicket = null;
        ticketDone = { ok: true, applied: [{ id: "1:9" }] };
        return ticketDone;
      },
      // The dry run's count of what a source edit carries to (figma-plugin/src/sources.ts writeImpact).
      writeImpact: (a): WriteImpactReply => (a.ops[0]?.op === "delete"
        // A delete: what it takes, and how many of those layers the session did not create (figma-plugin/src/structure.ts
        // structureImpact): "9:1" is the session's own, anything else the designer's.
        ? { steps: a.ops[0].nodeId === "8:8" ? [] : [{ index: 0, op: "delete", deletes: a.ops[0].nodeId === "9:1" ? { layers: 2, existing: 0 } : { layers: 3, existing: 3 } }] }
        : a.ops[0]?.op === "move"
        // A move out of a main component: what follows it (figma-plugin/src/sources.ts writeImpact's move case).
        ? { steps: [{ index: 0, op: "move", affects: { instances: 4 } }] }
        : a.ops[0]?.op === "createTree" && (a.ops[0].tree as { key?: string }).key === "resent"
        // A keyed re-send: what a rebuild loses, and the layers changed by hand (figma-plugin/src/keyed.ts keyedImpact).
        ? { steps: [{ index: 0, op: "createTree", changedLayers: 1, warnings: ["tree.children[0] (1:2, `truncate` changed): 'Total' is built anew, and what was set by hand on it (font size) is lost"], handEdits: { layers: [{ id: "1:2", name: "Total", loses: ["font size"] }], notRead: "a drawing" } }] }
        : a.ops[0]?.op === "createTree"
        // A component spec: whether the file makes it or updates its own (figma-plugin/src/component-build.ts componentImpact).
        ? { steps: [{ index: 0, op: "createTree", plan: { create: [], update: ["component set 'Button'"] }, affects: { instances: 3 }, change: "would update component set 'Button' in place (3 instances follow)" }] }
        : a.ops[0]?.op === "setVariableMode" || a.ops[0]?.op === "setReactions" || a.ops[0]?.op === "clearVariableMode" || a.ops[0]?.op === "annotate"
        // A mode, interactions or an annotation: a source edit only on a main component's layer ("c:2" here; sources.ts writeImpact).
        ? { steps: a.ops.flatMap((o, index): WriteImpactStep[] => (o.nodeId === "c:2" ? [{ index, op: o.op, affects: { instances: 2 } }] : o.op === "annotate" && o.nodeId === "c:4" ? [{ index, op: o.op, change: "it has this annotation already, so nothing changes" }] : o.op === "annotate" && o.nodeId === "c:5" ? [{ index, op: o.op, problem: "'Area' (c:5) is a SECTION, which has no annotations in Figma" }] : [])) }
        : a.ops[0]?.op === "setFill"
        // A legacy setFill: a source edit only on a main component's layer ("c:2" here; sources.ts writeImpact). "k:1" is
        // locked (creates.ts designImpact's `locked`).
        ? { ...(a.ops[0].nodeId === "k:1" ? { locked: { count: 1, layers: [{ id: "k:1", name: "Badge", inside: "Header" }] } } : {}), steps: a.ops.flatMap((o, index) => (o.nodeId === "c:2" ? [{ index, op: "setFill" as const, affects: { instances: 2 } }] : [])) }
        : a.ops[0]?.op === "createVariables"
        // A create table's plan: which names it would make and which the file has (figma-plugin/src/creates.ts createImpact).
        ? { steps: [{ index: 0, op: "createVariables", plan: { create: ["collection 'Tokens'", "color/bg"], update: [] } }, { index: 1, op: "createStyles", plan: { create: [], update: ["Card"] } }] }
        : { steps: [{ index: 0, op: "setVariable", affects: { nodes: 24, styles: 0, variables: 1 } }, { index: 1, op: "setStyle", problem: "paint style 'Core' lives in another library file" }], warnings: ["page 'Old' could not be read"] }),
    } });
    await editsPlugin.opened;
    const card = [{ op: "createFrame", name: "Card" }];
    const dryOff = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: card } }))) as WritePreview;
    ok("[EDITS] dryRun while edits are off still previews, and says a real write would be refused",
      dryOff.dryRun === true && dryOff.applied === false && dryOff.creates === 1 && dryOff.editsAllowed === false
      && dryOff.wouldRefuse === EDITS_OFF_MESSAGE && /would be REFUSED/.test(dryOff.note) && editsPlugin.commands("write").length === 0);
    const realOff = await client.callTool({ name: "figma_write", arguments: { ops: card } });
    ok("[EDITS] a write while edits are off is an error naming the fix (tick 'Allow edits'), not a generic failure",
      realOff.isError === true && firstText(realOff) === EDITS_OFF_MESSAGE && !/Write failed at op/.test(firstText(realOff)));
    editsOn = true;
    const dryOn = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: card } }))) as WritePreview;
    ok("[EDITS] dryRun with edits on reports editsAllowed:true and no refusal", dryOn.editsAllowed === true && dryOn.wouldRefuse === undefined);
    ok("[EDITS] a batch with no source edit never asks the plugin to count (writeImpact)", editsPlugin.commands("writeImpact").length === 0);
    // A mistyped argument is refused by name, never dropped: a dropped `dry_run` made the preview a real write.
    const sentBefore = editsPlugin.commands("write").length;
    for (const [args, says] of [
      [{ ops: card, dry_run: true }, /figma_write does not take `dry_run` \(did you mean `dryRun`\?\).*nothing in the file was changed/],
      [{ ops: card, dryrun: true }, /`dryrun` \(did you mean `dryRun`\?\)/],
      [{ ops: card, "dry-run": true }, /`dry-run` \(did you mean `dryRun`\?\)/],
      [{ ops: [{ ...card[0], dryRun: true }] }, /`ops\[0\]\.dryRun`: a dry run is asked for beside `ops`/],
      [{ ops: [{ ...card[0], dry_run: true }] }, /`ops\[0\]\.dry_run`/],
      [{ ops: [{ ...card[0], dryRnu: true }] }, /`ops\[0\]\.dryRnu`: a dry run is asked for beside `ops`/],
      [{ ops: [{ ...card[0], widht: 10 }] }, /`ops\[0\]\.widht`: no op has this field \(did you mean `width`\?\)/],
      [{ ops: "createFrame", dryRun: true }, /ops/],
    ] as Array<[Record<string, unknown>, RegExp]>) {
      const r = await client.callTool({ name: "figma_write", arguments: args });
      ok(`[ARGS] ${JSON.stringify(args)} is refused by name and writes nothing (got ${firstText(r).slice(0, 160)})`,
        r.isError === true && says.test(firstText(r)) && editsPlugin.commands("write").length === sentBefore);
    }
    const strOps = await client.callTool({ name: "figma_write", arguments: { ops: JSON.stringify(card), dryRun: true } });
    ok("[ARGS] `ops` as a JSON string is read as the list it spells", !strOps.isError && (JSON.parse(firstText(strOps)) as WritePreview).creates === 1);
    ok("[ARGS] …and the published schema is still an array of ops", write.inputSchema.properties?.ops !== undefined && (write.inputSchema.properties.ops as { type?: string }).type === "array");
    for (const [name, args, says] of [
      ["figma_export_full", { pages: ["Screens"] }, /figma_export_full does not take `pages` \(did you mean `page`\?\).*Nothing was run/],
      ["figma_list_clients", { client: "x" }, /figma_list_clients does not take `client`; its arguments are none/],
    ] as Array<[string, Record<string, unknown>, RegExp]>) {
      const r = await client.callTool({ name, arguments: args });
      ok(`[ARGS] ${name} refuses an argument it does not have (got ${firstText(r).slice(0, 160)})`, r.isError === true && says.test(firstText(r)));
    }
    ok("[ARGS] every tool publishes a closed argument list", tools.every((t) => (t.inputSchema as { additionalProperties?: unknown }).additionalProperties === false));
    const sourceOps = [{ op: "setVariable", variable: "color/brand", value: "#2563eb" }, { op: "setStyle", style: "Core", set: { paints: [{ type: "solid", color: "#ffffff" }] } }];
    const writesBeforeDry = editsPlugin.commands("write").length;
    const drySource = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: sourceOps } }))) as WritePreview;
    ok("[SOURCE] a source edit's dry run carries the plugin's count and the file's refusal, and says a count may be low",
      drySource.steps[0]?.affects?.nodes === 24 && drySource.steps[0].affects.variables === 1 && /another library file/.test(drySource.steps[1]?.refusedByFile ?? "")
      && drySource.refusedByFile === 1 && /`affects` counts what follows/.test(drySource.note) && !/`(match|plan|bind|slotsLeft|changedLayers)`/.test(drySource.note) && /page 'Old' could not be read/.test(drySource.note)
      && JSON.stringify(editsPlugin.commands("writeImpact").at(-1)?.args).includes('"variable":"color/brand","value":"#2563eb"') && editsPlugin.commands("write").length === writesBeforeDry);
    const dryAgain = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", tree: { key: "resent", layout: { display: "flex" }, children: [{ text: "x", x: 4 }] } }] } }))) as { steps: Array<{ warnings?: string[]; handEdits?: unknown }> };
    ok(`[RESEND] a keyed re-send's dry run carries what a rebuild loses, beside the spec's own warnings, and the layers changed by hand (${JSON.stringify(dryAgain.steps)})`,
      dryAgain.steps[0]?.warnings?.length === 2 && /have no effect inside auto-layout/.test(dryAgain.steps[0].warnings[0] ?? "") && /'Total' is built anew.*is lost$/.test(dryAgain.steps[0].warnings[1] ?? "")
      && JSON.stringify(dryAgain.steps[0].handEdits) === JSON.stringify({ layers: [{ id: "1:2", name: "Total", loses: ["font size"] }], notRead: "a drawing" }));
    const createOps = [{ op: "createVariables", collection: "Tokens", modes: ["Light", "Dark"], variables: [["color/bg", "color", "#ffffff", "#111111"]] },
      { op: "createStyles", styles: [{ name: "Card", kind: "effect", set: { effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 2 }, radius: 8 }] } }] }];
    const dryCreate = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: createOps } }))) as WritePreview;
    ok("[CREATE] a create table's dry run: its sentence, the plugin's plan of what it makes and what it updates, through the tool",
      dryCreate.creates === 2 && dryCreate.invalid === 0 && /^collection 'Tokens' \(modes 'Light', 'Dark'\): 1 variable \(1 color\)/.test(dryCreate.steps[0]?.change ?? "")
      && JSON.stringify(dryCreate.steps[0]?.plan) === JSON.stringify({ create: ["collection 'Tokens'", "color/bg"], update: [] }) && JSON.stringify(dryCreate.steps[1]?.plan?.update) === JSON.stringify(["Card"])
      && /`plan` lists the names it would create, and the ones the file has, updated in place/.test(dryCreate.note) && !/`(match|bind|slotsLeft|changedLayers)`/.test(dryCreate.note) && editsPlugin.commands("write").length === writesBeforeDry);
    const dryBadTable = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createVariables", collection: "T", modes: ["A", "B"], variables: [["x", "color", "#fff"]] }] } }))) as WritePreview;
    ok("[CREATE] a table short of a mode's value is invalid in the dry run, naming the row", dryBadTable.invalid === 1 && /variables\[0\]: 'x' has 1 value, and `modes` lists 2/.test(dryBadTable.steps[0]?.invalid ?? ""));
    ok(`[CREATE] …said once, on the step: the note neither repeats it nor says no plugin answered (got ${JSON.stringify(dryBadTable.note)})`, !dryBadTable.note.includes("has 1 value") && !/connect it/.test(dryBadTable.note));
    const componentOps = [{ op: "createTree", tree: { type: "COMPONENT_SET", name: "Button", props: { Label: { type: "TEXT", default: "Button" } },
      variant: { children: [{ name: "Label", text: "Button", propRefs: { characters: "Label" } }] }, columns: ["Size"], rows: [["md"], ["sm"]] } }];
    const dryComponent = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: componentOps } }))) as WritePreview;
    ok("[COMPONENT] a component spec's dry run asks the file: would update in place with its instances, then what the spec makes",
      dryComponent.invalid === 0 && /^would update component set 'Button' in place \(3 instances follow\); creates component set 'Button' of 2 variants/.test(dryComponent.steps[0]?.change ?? "")
      && JSON.stringify(dryComponent.steps[0]?.plan) === JSON.stringify({ create: [], update: ["component set 'Button'"] }) && dryComponent.steps[0]?.affects?.instances === 3
      && JSON.stringify(editsPlugin.commands("writeImpact").at(-1)?.args).includes('"COMPONENT_SET"') && editsPlugin.commands("write").length === writesBeforeDry);
    const realOn = await client.callTool({ name: "figma_write", arguments: { ops: card } });
    ok("[EDITS] a write with edits on is applied", !realOn.isError && (JSON.parse(firstText(realOn)) as WriteResult).applied[0]?.id === "1:9");
    // A spec by path (spec-file.ts): the server reads it, so the plugin gets the spec itself, exactly as if sent inline;
    // the dry run is the inline one's; a missing file or one that is not JSON is refused before anything is asked.
    const keyedSpec = { key: "card", name: "Card", children: [{ text: "Hi", handle: "hi" }] };
    fs.mkdirSync(path.join(CWD, "specs"), { recursive: true });
    fs.writeFileSync(path.join(CWD, "specs", "card.json"), JSON.stringify(keyedSpec, null, 2));
    fs.writeFileSync(path.join(CWD, "specs", "broken.json"), "{");
    const byPath = await client.callTool({ name: "figma_write", arguments: { ops: [{ op: "createTree", treeFile: "specs/card.json" }] } });
    ok("[SPEC-FILE] a spec by path reaches the plugin as the spec itself (no path), and is applied",
      !byPath.isError && JSON.stringify(lastWrite) === JSON.stringify({ ops: [{ op: "createTree", tree: keyedSpec }] }));
    const dryPath = firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", treeFile: "specs/card.json" }] } }));
    const dryInline = firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", tree: keyedSpec }] } }));
    ok("[SPEC-FILE] its dry run is the same spec's inline dry run", dryPath === dryInline && /key 'card'/.test(dryPath));
    lastWrite = null;
    const missingFile = await client.callTool({ name: "figma_write", arguments: { ops: [{ op: "createTree", treeFile: "specs/nope.json" }] } });
    const brokenFile = await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createTree", treeFile: "specs/broken.json" }] } });
    const outsideFile = await client.callTool({ name: "figma_write", arguments: { ops: [{ op: "createTree", treeFile: "../elsewhere.json" }] } });
    ok("[SPEC-FILE] a missing file, one that is not JSON, and one outside the project are refused, and the plugin is never asked",
      missingFile.isError === true && /^ops\[0\]\.treeFile: no file at .*nope\.json\. Nothing was changed\.$/.test(firstText(missingFile))
      && brokenFile.isError === true && /broken\.json is not valid JSON/.test(firstText(brokenFile))
      && outsideFile.isError === true && /ops\[0\]\.treeFile must stay inside the directory this server was started in/.test(firstText(outsideFile))
      && lastWrite === null);

    // A createTree reply through the real bridge path (plugin socket → bridge → tool text): handles named after
    // Object.prototype members arrive as own keys with their ids.
    const handles: Record<string, string> = Object.fromEntries([["constructor", "1:9"], ["toString", "1:10"], ["hasOwnProperty", "1:11"]]);
    failWith = { ok: true, applied: [{ id: "1:9", created: { frames: 2, texts: 1 }, handles }] };
    const treeReply = await client.callTool({ name: "figma_write", arguments: { ops: [{ op: "createTree", tree: { handle: "constructor", children: [{ text: "a", handle: "toString" }, { handle: "hasOwnProperty" }] } }] } });
    failWith = null;
    const gotHandles = (JSON.parse(firstText(treeReply)) as WriteResult).applied[0]?.handles ?? {};
    ok(`[WRITE] a createTree reply's handles survive the bridge as own keys (got ${JSON.stringify(gotHandles)})`,
      !treeReply.isError && JSON.stringify(Object.keys(gotHandles)) === JSON.stringify(["constructor", "toString", "hasOwnProperty"])
      && Object.getOwnPropertyDescriptor(gotHandles, "toString")?.value === "1:10");

    // A failed write's text has a section only for what is in it: a refusal that changed nothing has no empty
    // "0 earlier op(s) ... stay applied: []" tail, a put-back lists the modes it restored, and ops that stay
    // applied are still listed with their ids.
    const failText = async (r: WriteResult): Promise<string> => {
      failWith = r;
      const res = await client.callTool({ name: "figma_write", arguments: { ops: card } });
      failWith = null;
      return res.isError === true ? firstText(res) : "(not an error)";
    };
    const refusedText = await failText({ ok: false, applied: [], failedAt: 0, failedOp: "setVariableMode", error: "ops[0] (setVariableMode): mode 'Darkk' is not in collection 'Theme'. Nothing was changed." });
    ok(`[WRITE-FAIL] a refusal that changed nothing has no empty applied/put-back section (got ${JSON.stringify(refusedText)})`,
      refusedText === "Write failed at op 0 (setVariableMode): ops[0] (setVariableMode): mode 'Darkk' is not in collection 'Theme'. Nothing was changed.");
    const putBack = { id: "1:2", collection: "Theme", from: "Light", to: "Dark" };
    const putBackText = await failText({ ok: false, applied: [], failedAt: 1, failedOp: "setFill", error: "setFill: no node with id '9:9' (invalid or removed)", restored: [putBack] });
    ok(`[WRITE-FAIL] a put-back lists the restored mode changes and no empty applied section (got ${JSON.stringify(putBackText)})`,
      /^Write failed at op 1 \(setFill\): .*\n1 earlier change\(s\) were undone \(values put back, created nodes removed, moved nodes returned\):\n/.test(putBackText)
      && putBackText.endsWith("returned):\n" + JSON.stringify([putBack])) && !/stay applied/.test(putBackText));
    const partialText = await failText({ ok: false, applied: [{ id: "1:9" }], failedAt: 1, failedOp: "setFill", error: "setFill: no node with id '9:9' (invalid or removed)" });
    ok(`[WRITE-FAIL] ops that stay applied are still listed with their ids (got ${JSON.stringify(partialText)})`,
      partialText.endsWith('\n1 earlier op(s) stay applied (not undone):\n[{"id":"1:9"}]') && !/were undone/.test(partialText));

    const warnedText = await failText({ ok: false, applied: [{ id: "1:9" }], failedAt: 1, failedOp: "setFill", error: "no node", warnings: ["font kept"] });
    ok(`[WRITE-FAIL] a failed write's warnings are in its text (got ${JSON.stringify(warnedText)})`, warnedText.endsWith('\nWarnings:\n["font kept"]'));

    // ---- The designer's review (figma-plugin/src/review.ts), as figma_write sees it: the dry run's wouldWait (the
    // plugin's rule, review-policy.ts, over what whoami reports), and the ticket the agent waits with. The fake plays the
    // plugin's side of the ticket: pending, pending again, then the result; a repeat; a withdrawal; one card at a time.
    reviewOn = true;
    const dryReview = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: card } }))) as WritePreview;
    ok("[REVIEW] dryRun with the box on: wouldWait, why, and how a real write answers (pending, then figma_write {ticket})",
      dryReview.wouldWait === true && dryReview.waitReason === "'Review each change first' is on" && /\(see waitReason\)/.test(dryReview.note) && /returns \{pending, ticket\}/.test(dryReview.note) && /call figma_write \{ticket\}/.test(dryReview.note));
    reviewOn = false;
    const dryNoReview = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: card } }))) as WritePreview;
    ok("[REVIEW] …with it clear a small batch would not wait, and the note says nothing of waiting", dryNoReview.wouldWait === false && dryNoReview.waitReason === undefined && !/WAITS/.test(dryNoReview.note));
    const drySourceWait = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: sourceOps } }))) as WritePreview;
    ok(`[REVIEW] …a source edit would wait whatever the box says (${String(drySourceWait.waitReason)})`, drySourceWait.wouldWait === true && /other layers follow/.test(drySourceWait.waitReason ?? ""));
    const dryDelete = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "delete", nodeId: "1:2" }] } }))) as WritePreview & { steps: Array<{ deletes?: { layers: number; existing: number } }> };
    ok(`[REVIEW] …and so would a delete of layers the session did not create, the plugin's count on its step (${String(dryDelete.waitReason)})`,
      dryDelete.wouldWait === true && dryDelete.waitReason === "it deletes 3 existing layers (only Undo in Figma brings them back)" && JSON.stringify(dryDelete.steps[0]?.deletes) === JSON.stringify({ layers: 3, existing: 3 }));
    const dryOwnDelete = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "delete", nodeId: "9:1" }] } }))) as WritePreview;
    ok("[REVIEW] …not a delete of the session's own layers", dryOwnDelete.wouldWait === false);
    const dryUncounted = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "delete", nodeId: "8:8" }] } }))) as WritePreview;
    ok(`[REVIEW] …a delete the plugin did not count is taken as one existing layer, so it waits (${String(dryUncounted.waitReason)})`, dryUncounted.wouldWait === true && /it deletes 1 existing layer/.test(dryUncounted.waitReason ?? ""));
    const asksBefore = editsPlugin.commands("writeImpact").length;
    const dryMove = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "move", nodeId: "1:2", parentId: "1:3" }] } }))) as WritePreview;
    ok(`[REVIEW] …a move alone asks the plugin, and one out of a main component waits as a source edit (${String(dryMove.waitReason)})`,
      editsPlugin.commands("writeImpact").length === asksBefore + 1 && dryMove.wouldWait === true && /other layers follow/.test(dryMove.waitReason ?? ""));
    reviewLayers = 20;
    const sixFills = Array.from({ length: 6 }, (_, i) => ({ op: "setFill", nodeId: "5:" + (i + 1), color: "#ff0000" }));
    const dryNoted = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "annotate", nodeId: "c:4", text: "Which icon?" }] } }))) as WritePreview;
    ok(`[REVIEW] …and one its layer already has is called no new one (${String(dryNoted.waitReason)})`, dryNoted.wouldWait === true && dryNoted.waitReason === "it repeats 1 annotation its layer already has");
    const dryCount = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: sixFills } }))) as WritePreview;
    ok(`[REVIEW] …and so would one that takes the layers changed since the last approval over 25 (${String(dryCount.waitReason)})`,
      dryCount.wouldWait === true && /26 existing layers would have changed since your last approval \(over 25\)/.test(dryCount.waitReason ?? ""));
    reviewLayers = 0;
    const asksFill = editsPlugin.commands("writeImpact").length;
    const dryMainFill = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "setFill", nodeId: "c:2", color: "#ff0000" }] } }))) as WritePreview;
    ok(`[REVIEW] …a legacy setFill asks the plugin, and one of a main component's layer waits as the same patch does (${String(dryMainFill.waitReason)})`,
      editsPlugin.commands("writeImpact").length === asksFill + 1 && dryMainFill.wouldWait === true && /other layers follow/.test(dryMainFill.waitReason ?? ""));
    const dryLocked = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "setFill", nodeId: "k:1", color: "#ff0000" }] } }))) as WritePreview & { locked?: string };
    ok(`[REVIEW] …and one of a locked layer waits, the dry run naming it as the card does (${String(dryLocked.waitReason)}; ${String(dryLocked.locked)})`,
      dryLocked.wouldWait === true && dryLocked.waitReason === "it changes 1 locked layer" && dryLocked.locked === "Changes 1 locked layer: 'Badge' (inside the locked 'Header')");
    const dryFree = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "setFill", nodeId: "k:2", color: "#ff0000" }] } }))) as WritePreview & { locked?: string };
    ok("[REVIEW] …a reply that names none (no locked layer, or a plugin built before this) is no wait", dryFree.wouldWait === false && dryFree.locked === undefined);
    // Every op that may edit a source asks the plugin (WRITE_OPS `source`): modes and interactions too.
    const back = [{ trigger: "on_click", actions: [{ type: "back" }] }];
    for (const op of [{ op: "setVariableMode", collection: "Theme", mode: "Dark" }, { op: "clearVariableMode", collection: "Theme" }, { op: "setReactions", reactions: back }]) {
      const asked = editsPlugin.commands("writeImpact").length;
      const dry = async (nodeId: string): Promise<WritePreview> => JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ ...op, nodeId }] } }))) as WritePreview;
      const inMain = await dry("c:2"), outside = await dry("c:3");
      ok(`[REVIEW] …${op.op} asks the plugin: one in a main component waits, one outside does not (${String(inMain.waitReason)})`,
        editsPlugin.commands("writeImpact").length === asked + 2 && inMain.wouldWait === true && /other layers follow/.test(inMain.waitReason ?? "") && inMain.steps[0]?.affects?.instances === 2 && outside.wouldWait === false);
    }
    const dryNote = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "annotate", nodeId: "c:3", text: "Which icon?" }, { op: "annotate", nodeId: "c:3", text: " " }, { op: "annotate", nodeId: "c:5", text: "Which one?" }] } }))) as WritePreview;
    ok(`[REVIEW] …an annotation always waits, counted as an overwrite; an empty one is invalid, and neither that one nor one the file refuses is counted as added (${String(dryNote.waitReason)}; ${JSON.stringify(dryNote.steps)})`,
      dryNote.wouldWait === true && /^it adds 1 annotation /.test(dryNote.waitReason ?? "") && dryNote.overwrites === 3 && dryNote.invalid === 1 && dryNote.steps[2]?.refusedByFile !== undefined && /^node c:3: one annotation more/.test(dryNote.steps[0]?.change ?? "") && /needs a text/.test(dryNote.steps[1]?.invalid ?? ""));
    const drySame = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "annotate", nodeId: "c:3", text: "Which icon?" }, { op: "annotate", nodeId: "c:3", text: " Which\n icon? " }, { op: "annotate", nodeId: "c:6", text: "Which icon?" }] } }))) as WritePreview;
    ok(`[REVIEW] …and two with the same words on one layer are one, as the write adds one (${String(drySame.waitReason)})`, /^it adds 2 annotations /.test(drySame.waitReason ?? ""));
    const reason = "Use the spacing token instead.";
    const rejectedText = await failText({ ok: false, applied: [], refused: "rejected", reason, error: rejectedMessage(reason) });
    ok(`[REVIEW] a rejected write is an error carrying the designer's reason, not a generic failure (got ${JSON.stringify(rejectedText)})`,
      rejectedText === rejectedMessage(reason) && rejectedText.includes('Their reason: "' + reason + '"') && !/Write failed at op/.test(rejectedText));
    const timedOutText = await failText({ ok: false, applied: [], refused: "unreviewed", error: unreviewedMessage("timed-out", REVIEW_CARD_MAX_MS) });
    ok(`[REVIEW] an unreviewed write says nobody answered and nothing changed (got ${JSON.stringify(timedOutText)})`,
      timedOutText === unreviewedMessage("timed-out", REVIEW_CARD_MAX_MS) && /Nothing in the file was changed/.test(timedOutText));

    // The ticket.
    holdWrite = true;
    const held = await client.callTool({ name: "figma_write", arguments: { ops: card } });
    const heldJson = JSON.parse(firstText(held)) as { pending?: boolean; ticket?: string; note?: string };
    ok("[TICKET] a write that waits answers {pending, ticket} with what to do next (not an error), held for the default hold",
      held.isError !== true && heldJson.pending === true && heldJson.ticket === TICKET && /do not re-send the ops/.test(heldJson.note ?? "") && holdNear(lastHold));
    const dryWaiting = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { dryRun: true, ops: card } }))) as WritePreview;
    ok("[TICKET] the dry run names the write waiting now, and says a real write is refused until it ends", dryWaiting.waitingTicket === TICKET && /\(waitingTicket\): a real write is refused until it ends/.test(dryWaiting.note));
    const second = await client.callTool({ name: "figma_write", arguments: { ops: [{ op: "createFrame", name: "Other" }] } });
    ok("[TICKET] a second batch while one waits is refused at once, naming the waiting ticket", second.isError === true && firstText(second) === waitingMessage(TICKET));
    const poll1 = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { ticket: TICKET } }))) as { pending?: boolean };
    const pollFrame = editsPlugin.commands("writeTicket").at(-1);
    ok("[TICKET] figma_write {ticket} asks the plugin (writeTicket, the same hold): still pending", poll1.pending === true && ticketArgs(pollFrame?.args).ticket === TICKET && holdNear(ticketArgs(pollFrame?.args).holdMs) && Object.keys(ticketArgs(pollFrame?.args)).length === 2);
    const poll2 = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET } });
    ok("[TICKET] …asked again once the designer applied it: the write's own result", poll2.isError !== true && (JSON.parse(firstText(poll2)) as WriteResult).applied[0]?.id === "1:9");
    const repeat = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET } });
    ok("[TICKET] a repeat answers the same outcome", firstText(repeat) === firstText(poll2));
    const unknownTicket = await client.callTool({ name: "figma_write", arguments: { ticket: "rv-404-x" } });
    ok("[TICKET] an unknown ticket is an error saying nothing waits under it", unknownTicket.isError === true && /No write is waiting under ticket 'rv-404-x'/.test(firstText(unknownTicket)));
    const both = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET, ops: card } });
    const cancelAlone = await client.callTool({ name: "figma_write", arguments: { cancel: true } });
    const neither = await client.callTool({ name: "figma_write", arguments: {} });
    ok("[TICKET] ops with a ticket, cancel without one, or neither: refused before the plugin is asked",
      both.isError === true && /not both/.test(firstText(both)) && cancelAlone.isError === true && /with that write's `ticket`/.test(firstText(cancelAlone)) && neither.isError === true && /`ops` is missing/.test(firstText(neither)));
    ticketDone = null;
    ticketPolls = 0;
    const heldAgain = JSON.parse(firstText(await client.callTool({ name: "figma_write", arguments: { ops: card } }))) as { pending?: boolean };
    // A dry run never acts on a ticket: not a poll, not a withdrawal (the plugin is never asked).
    const asksBeforeDry = editsPlugin.commands("writeTicket").length;
    const dryCancel = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET, cancel: true, dryRun: true } });
    const dryPoll = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET, dryRun: true } });
    ok(`[TICKET] dryRun with a ticket (and cancel) is refused before the plugin is asked: nothing withdrawn (${firstText(dryCancel)})`,
      dryCancel.isError === true && dryPoll.isError === true && /dryRun/.test(firstText(dryCancel)) && editsPlugin.commands("writeTicket").length === asksBeforeDry && waitingTicket === TICKET);
    const cancelled = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET, cancel: true } });
    const cancelledJson = JSON.parse(firstText(cancelled)) as { cancelled?: boolean; note?: string };
    ok("[TICKET] {ticket, cancel:true} withdraws it: said plainly, nothing changed",
      heldAgain.pending === true && cancelled.isError !== true && cancelledJson.cancelled === true && cancelledJson.note === unreviewedMessage("withdrawn", 0)
      && ticketArgs(editsPlugin.commands("writeTicket").at(-1)?.args).cancel === true && holdNear(ticketArgs(editsPlugin.commands("writeTicket").at(-1)?.args).holdMs) && waitingTicket === null);
    // A ticket that ended another way (it expired, or ran out of time) before the withdrawal: not reported as withdrawn.
    for (const end of ["expired", "timed-out"] as const) {
      ticketDone = { ok: false, applied: [], refused: "unreviewed", unreviewed: end, error: unreviewedMessage(end, 60000) };
      const late = await client.callTool({ name: "figma_write", arguments: { ticket: TICKET, cancel: true } });
      const lateText = firstText(late);
      ok(`[TICKET] a cancel of a ticket that had ${end} says so, not that it was withdrawn (${lateText})`, late.isError === true && !/"cancelled":\s*true/.test(lateText) && lateText.includes(unreviewedMessage(end, 60000)));
    }
    holdWrite = false;
    editsPlugin.close();
    await sleep(200);

    // With NOTHING connected — every window mid-redial right after a bridge
    // restart — `figma_status {client:"<name>"}` must not answer `connected:false` in 10 ms: a zero-clients
    // early return would skip the named wait that bridge.request() gives every other tool. The ping
    // (and its wait) comes first. An early return fails the first check (no pong, connected:false) and the
    // second (a bare connId with nothing connected must give the refusal every other
    // tool gives, not `connected:false`).
    const t2 = Date.now();
    const pending0 = client.callTool({ name: "figma_status", arguments: { client: "Late File 2" } });
    const late2 = fakePlugin(8789, { token: "smoke-test-token", hello: false, unhandled: HANG, on: { ping: (): PingReply => ({ pong: true, page: "Cover", file: "Late File 2" }) } });
    await late2.opened;
    setTimeout(() => late2.hello({ instanceId: "fig-late-2", file: "Late File 2" }), 400);
    const routed0 = await pending0;
    const s0 = JSON.parse(firstText(routed0)) as { connected?: boolean; pong?: boolean; file?: string; clients?: Array<{ file?: string | null }> };
    ok("figma_status with a NAMED client and NOTHING yet connected waits for that window and answers connected:true with its pong and roster (took " + (Date.now() - t2) + " ms)",
      !routed0.isError && s0.connected === true && s0.pong === true && s0.file === "Late File 2" &&
      Array.isArray(s0.clients) && s0.clients.some((c) => c.file === "Late File 2") && Date.now() - t2 < 5000);
    late2.close();
    await sleep(200);
    const t3 = Date.now();
    const bare0 = await client.callTool({ name: "figma_status", arguments: { client: "c9" } });
    ok("figma_status with a bare connId and nothing connected is refused at once like every other tool (no wait, not connected:false)",
      bare0.isError === true && Date.now() - t3 < 2000);

    // ---- CLI/MCP parity. Two fake plugins that identify themselves: "Sample App" answers the
    // exports, "Acme Kit" only whoami. Every check reads the result defensively, so a server missing
    // a feature fails the check with ✗ instead of throwing.
    {
      const rec = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? { ...x } : {});
      const parse = (r: JsonRpcReply): Record<string, unknown> => { try { return rec(JSON.parse(firstText(r)) as unknown); } catch { return {}; } };
      // What the bridge sent the two plugins: mark() is how many frames each has had so far, sentSince(n)
      // every frame either has had since (each plugin's own frames past its own count).
      const plugins: FakePlugin[] = [];
      const mark = (): number[] => plugins.map((p) => p.frames.length);
      const sentSince = (n: number[]): BridgeFrame[] => plugins.flatMap((p, i) => p.frames.slice(n[i] ?? 0).map((f) => f.frame));
      const isCmd = (f: BridgeFrame, cmd: string): f is CommandFrame => "cmd" in f && f.cmd === cmd;
      const isCancelOf = (f: BridgeFrame, id: unknown): boolean => "type" in f && f.type === "cancel" && f.id === id;
      let rows = 3;
      let hang = false;
      // A 4×3 PNG's signature + IHDR: all pngSize reads.
      const png = Buffer.alloc(33);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
      png.writeUInt32BE(13, 8); png.write("IHDR", 12, "ascii"); png.writeUInt32BE(4, 16); png.writeUInt32BE(3, 20); png[24] = 8; png[25] = 6;
      // Its replies are thin on purpose (a whoami with only its identity, manifests carrying only `nodes`);
      // a command it has no answer for — or exportNode while `hang` — is never answered.
      const fake = async (file: string, instanceId: string): Promise<FakePlugin> => {
        const p = fakePlugin(8789, {
          token: "smoke-test-token", hello: { instanceId, file }, unhandled: HANG,
          on: {
            whoami: () => malformed<WhoamiReply>({ instanceId, file, fileKey: null, page: "Page", pluginVersion: null }),
            ping: (): PingReply => ({ pong: true, page: "Page", file }),
            getChanges: (a) => ({ cursor: 3, oldest: 1, dropped: false, watching: { startedAt: "2026-12-20T00:00:00.000Z", pages: [{ page: "Page", pageId: "0:1" }] },
              changes: [
                { seq: 2, at: "2026-12-20T00:00:01.000Z", kind: "node" as const, type: "change" as const, id: "9:1", name: "Sample", page: "Page", pageId: "0:1", properties: ["fills"], origin: "local" as const },
                { seq: 3, at: "2026-12-20T00:00:02.000Z", kind: "node" as const, type: "create" as const, id: "9:2", name: "Badge", page: "Page", pageId: "0:1", parentId: "9:1", origin: "remote" as const },
              ].filter((r) => r.seq > (typeof a.since === "number" ? a.since : 0)) }),
            exportFull: () => fail("smoke: page args captured"),
            screenshot: () => malformed<ScreenshotReply>({ id: "9:1", name: "Shot", type: "FRAME", reference: "refs/Shot_ref.png", manifest: { nodes: 1 }, w: 1440, h: 1236, scale: 1.4222,
              assets: [{ id: "9:1", name: "Shot", format: "png", kind: "reference", file: "Shot_ref.png", base64: png.toString("base64") }] }),
            exportNode: () => {
              if (hang) return HANG;
              const children = Array.from({ length: rows }, (_, i) => ({ id: "9:" + (i + 10), name: "Row " + i, type: "FRAME", box: { x: 0, y: i * 40, w: 390, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }] }));
              return malformed<ScreenReply>({ screenName: "Sample", nodeId: "9:1", page: "Page", pageId: "0:1",
                screen: { exportedAt: "2026-10-07T00:00:00.000Z", screen: "Sample", manifest: { nodes: rows + 1 }, nodes: [{ id: "9:1", name: "Sample", type: "FRAME", box: { x: 0, y: 0, w: 390, h: 844 }, children }] },
                variables: { collections: [], variables: [], hygiene: [] }, assets: [] });
            },
          },
        });
        plugins.push(p);
        await p.opened;
        return p;
      };
      const p1 = await fake("Sample App", "fig-sample");
      const p2 = await fake("Acme Kit", "fig-acme");
      await sleep(200);
      const roster = parse(await client.callTool({ name: "figma_list_clients", arguments: {} }));
      const rosterRows = Array.isArray(roster.clients) ? roster.clients.map(rec) : [];
      const c2 = rosterRows.find((c) => c.file === "Acme Kit")?.connId;
      const c1 = rosterRows.find((c) => c.file === "Sample App")?.connId;

      // whoami's `connection` is the socket that answered, not the first one connected.
      const who = parse(await client.callTool({ name: "figma_whoami", arguments: { client: String(c2) } }));
      ok("figma_whoami {client: c2} → connection.connId is c2 (not the first connected file)",
        typeof c2 === "string" && c1 !== c2 && rec(who.plugin).file === "Acme Kit" && rec(who.connection).connId === c2);

      // figma_get_changes: the feed after `since`, its summary, the cursor to pass next.
      const before = mark();
      const ch = parse(await client.callTool({ name: "figma_get_changes", arguments: { client: "Sample App", since: 1 } }));
      const sent = sentSince(before).filter((f) => isCmd(f, "getChanges"));
      const chSummary = rec(ch.summary);
      ok("figma_get_changes {since: 1} sends getChanges {since: 1} and answers cursor, oldest, dropped, watching, summary, changes",
        sent.length === 1 && JSON.stringify(sent[0]?.args ?? null) === JSON.stringify({ since: 1 })
        && Object.keys(ch).join() === "cursor,oldest,dropped,watching,summary,changes" && ch.cursor === 3 && ch.dropped === false);
      ok("…its summary: the changed node with its properties, the created one with its parent",
        JSON.stringify(chSummary.changed) === JSON.stringify([{ id: "9:1", name: "Sample", page: "Page", pageId: "0:1", properties: ["fills"] }])
        && JSON.stringify(chSummary.created) === JSON.stringify([{ id: "9:2", name: "Badge", page: "Page", pageId: "0:1", parentId: "9:1" }]));
      const badSince = await client.callTool({ name: "figma_get_changes", arguments: { client: "Sample App", since: -2 } });
      ok("figma_get_changes refuses a negative since", badSince.isError === true);

      // written export carries sourceFile (screen JSON + pages/index.json row); durationMs.
      const exportDir = path.join(CWD, "design", "export");
      const wrote = parse(await client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App", writeToDisk: true } }));
      const screenFile = String(rec(wrote.wrote).screen ?? "");
      const readJ = (f: string): Record<string, unknown> => { try { return rec(JSON.parse(fs.readFileSync(f, "utf8")) as unknown); } catch { return {}; } };
      const rootRows = (): Array<Record<string, unknown>> => { const l = readJ(path.join(exportDir, "pages", "index.json")).layers; return Array.isArray(l) ? l.map(rec) : []; };
      ok("an MCP-written screen export carries sourceFile (the screen JSON and its pages/index.json row)",
        screenFile.endsWith("Sample__9_1.json") && readJ(screenFile).sourceFile === "Sample App" && rootRows().some((r) => r.id === "9:1" && r.sourceFile === "Sample App"));
      const dur = (x: Record<string, unknown>) => rec(x.durationMs);
      const wd = dur(wrote);
      ok("a written export result carries durationMs {total ≥ request ≥ 0, write ≥ 0}",
        typeof wd.total === "number" && typeof wd.request === "number" && typeof wd.write === "number" && wd.total >= wd.request && wd.request >= 0 && wd.write >= 0);
      // + inline.
      const inline = parse(await client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App", format: "json" } }));
      const id2 = dur(inline);
      ok("an INLINE export result carries sourceFile too", rec(inline.screen).screen === "Sample" && inline.sourceFile === "Sample App");
      ok("…and durationMs at its top level", typeof id2.total === "number" && typeof id2.request === "number" && id2.total >= id2.request && id2.request >= 0);

      // an IMPLICIT spill over a differing screen keeps <screen>.json.prev and names it.
      fs.writeFileSync(screenFile, JSON.stringify({ marker: "hand-edited", nodes: [] }));
      rows = 1500;
      const spill = parse(await client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App" } }));
      const prevFile = screenFile + ".prev";
      ok("an implicit spill keeps the replaced screen as <screen>.json.prev, and the note names both",
        /WITHOUT being asked/.test(String(spill.note)) && fs.existsSync(prevFile) && /hand-edited/.test(fs.readFileSync(prevFile, "utf8")) &&
        String(spill.note).includes(prevFile) && String(spill.note).includes(screenFile) && rec(spill.wrote).prev === prevFile);
      ok("…and the spilled result carries durationMs too", typeof dur(spill).write === "number");
      // figma_status: lastWrite (this session) + lastScreenExport (disk).
      const st = parse(await client.callTool({ name: "figma_status", arguments: { client: "Sample App" } }));
      const lw = rec(st.lastWrite), lse = rec(st.lastScreenExport);
      ok("figma_status reports lastWrite {tool, implicit:true, file, prev} for that spill",
        lw.tool === "figma_export_url" && lw.implicit === true && lw.file === screenFile && lw.prev === prevFile && typeof lw.at === "string");
      ok("…and lastScreenExport from pages/index.json (id 9:1, its sourceFile)", lse.id === "9:1" && lse.sourceFile === "Sample App" && typeof lse.ageMs === "number");
      // The verdict on the export (export-verdict.ts, which test/export-verdict.test.ts checks) is what `snapshot` carries.
      const snap = rec(st.snapshot);
      ok(`…and \`snapshot\` is the export verdict: attributed to the screens' file, with its sources and staleness (got ${JSON.stringify(snap)})`,
        snap.sourceFile === "Sample App" && typeof snap.staleAfterMs === "number" && snap.stale === (Number(snap.ageMs) > snap.staleAfterMs)
        && Array.isArray(snap.sources) && snap.sources.map(rec).some((s) => s.kind === "screens" && s.sourceFile === "Sample App"));
      // re-spilling the SAME design keeps no new .prev, but the note and lastWrite still name the one from before.
      const respill = parse(await client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App" } }));
      const lw2 = rec(rec(parse(await client.callTool({ name: "figma_status", arguments: { client: "Sample App" } }))).lastWrite);
      ok("a re-spill of an unchanged design leaves the original .prev alone and the note names it",
        /hand-edited/.test(((): string => { try { return fs.readFileSync(prevFile, "utf8"); } catch { return ""; } })()) && rec(respill.wrote).prev === undefined && String(respill.note).includes(`An earlier version is still at ${prevFile}`));
      ok("…and lastWrite.prev names it", lw2.implicit === true && lw2.prev === prevFile);
      // an EXPLICIT pull over the same file keeps nothing (by design).
      fs.rmSync(prevFile, { force: true });
      fs.writeFileSync(screenFile, JSON.stringify({ marker: "hand-edited-2", nodes: [] }));
      const explicit = parse(await client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App", writeToDisk: true } }));
      ok("an explicit writeToDisk:true overwrite keeps no .prev", rec(explicit.wrote).screen === screenFile && !fs.existsSync(prevFile) && !/kept at/.test(String(explicit.note)));
      rows = 3;

      // the written screenshot result carries the node size, render scale and PNG size.
      const shot = parse(await client.callTool({ name: "figma_screenshot", arguments: { nodeId: "9:1", client: "Sample App", writeToDisk: true } }));
      ok("figma_screenshot writeToDisk → w/h/scale from the plugin and png:{w,h} from the bytes",
        shot.w === 1440 && shot.h === 1236 && shot.scale === 1.4222 && rec(shot.png).w === 4 && rec(shot.png).h === 3);

      // tolerant arrays: `page` as a JSON-encoded string or a bare string reaches the plugin as an array;
      // the advertised schema stays type:array.
      const pageArgs = async (page: unknown): Promise<unknown> => {
        const n = mark();
        await client.callTool({ name: "figma_export_full", arguments: { page, client: "Sample App" } });
        const f = sentSince(n).find((x): x is CommandFrame => isCmd(x, "exportFull"));
        return f ? rec(f.args).page : "not sent";
      };
      const asJson = await pageArgs('["0:1","0:2"]');
      const bareStr = await pageArgs("0:1");
      ok("page as a JSON-encoded array string reaches the plugin as that array", JSON.stringify(asJson) === '["0:1","0:2"]');
      ok("page as a bare string reaches the plugin as a one-element array", JSON.stringify(bareStr) === '["0:1"]');
      // a bare page name that starts with "[" but is not a JSON array is still one name.
      const bracketed = await pageArgs("[WIP] Screens");
      const bracketedObj = await pageArgs('["unclosed"');
      ok(`a bare page name starting with "[" ("[WIP] Screens") reaches the plugin as a one-element array (got ${JSON.stringify(bracketed)})`,
        JSON.stringify(bracketed) === '["[WIP] Screens"]' && JSON.stringify(bracketedObj) === '["[\\"unclosed\\""]');
      const { tools: tools2 } = await client.listTools();
      const prop = (tool: string, key: string): Record<string, unknown> => rec(rec(tools2.find((t) => t.name === tool)?.inputSchema.properties)[key]);
      ok("listTools still advertises page, screens and catalogs as type:array of strings",
        prop("figma_export_full", "page").type === "array" && rec(prop("figma_export_full", "page").items).type === "string" &&
        ["screens", "catalogs"].every((k) => prop("design_drift_lint", k).type === "array" && rec(prop("design_drift_lint", k).items).type === "string"));

      // design_drift_lint `screens` reaches the run as a list, whichever form it arrives in: 2 instances, one mapped → 50%.
      fs.writeFileSync(path.join(CWD, "ddl", "s.json"), JSON.stringify({ nodes: [{ id: "5:1", type: "FRAME", name: "S", children: [
        { id: "5:2", type: "INSTANCE", name: "Row", mainComponent: { key: "k-local", name: "Row" } },
        { id: "5:3", type: "INSTANCE", name: "Other", mainComponent: { key: "k-other", name: "Other" } },
      ] }] }));
      const lintS = async (screens: unknown) => client.callTool({ name: "design_drift_lint", arguments: { map: "lib-map.json", exportDir: "ddl", screens } });
      ok("design_drift_lint screens:[…] and a JSON-encoded string → the same screenCoverage (mapPct 50)",
        rec(parse(await lintS(["ddl/s.json"])).screenCoverage).mapPct === 50 && rec(parse(await lintS('["ddl/s.json"]')).screenCoverage).mapPct === 50);

      // a cancelled tool call cancels the plugin's request (notifications/cancelled →
      // extra.signal → server-core's cancel frame).
      hang = true;
      const ac = new AbortController();
      const n0 = mark();
      const cancelled = client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App" } }, undefined, { signal: ac.signal }).catch(() => "aborted");
      await sleep(300);
      const sentId = sentSince(n0).find((f) => isCmd(f, "exportNode"))?.id;
      ac.abort();
      await cancelled;
      await sleep(300);
      ok("an aborted figma_export_url → the plugin receives {type:\"cancel\"} for that request",
        typeof sentId === "string" && sentSince(n0).some((f) => isCancelOf(f, sentId)));

      // Via a daemon: a second MCP server shares this one's bridge through the daemon socket;
      // its cancelled call closes that socket, the daemon abandons the request, and the plugin is told.
      {
        const transport3 = new StdioClientTransport({
          command: process.execPath,
          args: [path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts")],
          env: { ...process.env, FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: "smoke-test-token", MAX_MCP_OUTPUT_TOKENS: "" },
          cwd: CWD,
          stderr: "ignore",
        });
        const client3 = new Client({ name: "mcp-smoke-3", version: "0.0.0" });
        try {
          await client3.connect(transport3);
          const ac3 = new AbortController();
          const n3 = mark();
          const viaCall = client3.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App" } }, undefined, { signal: ac3.signal }).catch(() => "aborted");
          const until = Date.now() + 3000;
          while (Date.now() < until && !sentSince(n3).some((f) => isCmd(f, "exportNode"))) await sleep(50);
          const sentId3 = sentSince(n3).find((f) => isCmd(f, "exportNode"))?.id;
          ac3.abort();
          await viaCall;
          const until2 = Date.now() + 1500;
          while (Date.now() < until2 && !sentSince(n3).some((f) => isCancelOf(f, sentId3))) await sleep(50);
          ok("an aborted call on a DAEMON-ROUTED session → the plugin receives {type:\"cancel\"} for that request",
            typeof sentId3 === "string" && sentSince(n3).some((f) => isCancelOf(f, sentId3)));
        } finally {
          await client3.close().catch(() => {});
        }
      }

      // The client going away (stdin end) aborts the in-flight request too — the
      // SDK's stdio transport does not notice stdin ending. client.close() ends stdin and waits 2 s before
      // SIGTERM, so a cancel frame inside that window can only come from the stdin watch.
      const n1 = mark();
      void client.callTool({ name: "figma_export_url", arguments: { url: "9:1", client: "Sample App" } }).catch(() => {});
      await sleep(300);
      const sentId2 = sentSince(n1).find((f) => isCmd(f, "exportNode"))?.id;
      const tClose = Date.now();
      const closing = client.close().catch(() => {});
      const deadline = Date.now() + 1500;
      while (Date.now() < deadline && !sentSince(n1).some((f) => isCancelOf(f, sentId2))) await sleep(50);
      ok("stdin closing (the client exited) → the plugin receives {type:\"cancel\"} for the in-flight request (within " + (Date.now() - tClose) + " ms)",
        typeof sentId2 === "string" && sentSince(n1).some((f) => isCancelOf(f, sentId2)));
      await closing;
      p1.close();
      p2.close();
    }
  } catch (e) {
    ok("MCP smoke run completed without throwing — " + (e instanceof Error ? e.message : e), false);
  } finally {
    await client.close().catch(() => {});
  }

  // The published-package shape: bridge/ on its own, with no design-to-code/ beside it. Without layer/ (what
  // `prepack`, bridge/pack.ts, copies in) the two design_* tools say what is missing — decided by whether the layer
  // FILE exists (figma-mcp.ts loadLayer), not by the import's error fields — and the server stays up for every other
  // tool. With it, they answer from the bundles. Its bridge binds an ephemeral port (DT_TEST_EPHEMERAL_PORT) and its
  // daemon socket lives under a TMPDIR of its own.
  {
    const inst = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-inst-"));
    const repo = path.join(import.meta.dirname, "..");
    fs.cpSync(path.join(repo, "bridge", "src"), path.join(inst, "bridge", "src"), { recursive: true });
    fs.copyFileSync(path.join(repo, "bridge", "package.json"), path.join(inst, "bridge", "package.json"));
    fs.symlinkSync(path.join(repo, "node_modules"), path.join(inst, "node_modules"), "junction");
    const cwd = path.join(inst, "project");
    fs.mkdirSync(path.join(cwd, "design", "export", "design-system"), { recursive: true });
    fs.writeFileSync(path.join(cwd, "design", "export", "design-system.json"), JSON.stringify({ files: { componentsLocal: "design-system/components.local.json" } }));
    fs.writeFileSync(path.join(cwd, "design", "export", "design-system", "components.local.json"), JSON.stringify({ components: [] }));
    const tmp = path.join(inst, "t");
    fs.mkdirSync(tmp);
    const instClient = new Client({ name: "mcp-smoke-install", version: "0.0.0" });
    try {
      await instClient.connect(new StdioClientTransport({
        command: process.execPath,
        args: [path.join(inst, "bridge", "src", "figma-mcp.ts")],
        env: { ...process.env, FIGMA_BRIDGE_PORT: "8788", FIGMA_BRIDGE_TOKEN: "smoke-test-token", MAX_MCP_OUTPUT_TOKENS: "", DT_TEST_EPHEMERAL_PORT: "1", TMPDIR: tmp, XDG_RUNTIME_DIR: "" },
        cwd,
        stderr: "ignore",
      }));
      const r = await instClient.callTool({ name: "design_get_component", arguments: { handle: "Btn" } });
      ok("an install without design-to-code/ or layer/: design_get_component is a tool error naming both places",
        r.isError === true && /needs the design-to-code layer, which is not present in this install/.test(firstText(r)) && /layer\/get-component\.js/.test(firstText(r)) && /bun bridge\/src\/figma-mcp\.ts/.test(firstText(r)));
      const dry = await instClient.callTool({ name: "figma_write", arguments: { dryRun: true, ops: [{ op: "createFrame", name: "Card" }] } });
      ok("…and the rest of the server works on (a figma_write dryRun answers)", !dry.isError && (JSON.parse(firstText(dry)) as WritePreview).dryRun === true);
      // The packed shape: the bundles pack.ts ships, in bridge/layer/. Asked per call, so the same server picks them up.
      fs.mkdirSync(path.join(inst, "bridge", "layer"));
      for (const n of LAYER) fs.copyFileSync(path.join(repo, "claude-plugin", "scripts", n + ".js"), path.join(inst, "bridge", "layer", n + ".js"));
      fs.writeFileSync(path.join(cwd, "design", "export", "design-system", "components.local.json"), JSON.stringify({ components: [{ key: "k-btn", id: "1:1", name: "Btn", type: "COMPONENT" }] }));
      const got = await instClient.callTool({ name: "design_get_component", arguments: { handle: "Btn" } });
      ok(`an install with layer/: design_get_component answers from the bundle (got ${firstText(got).slice(0, 120)})`,
        got.isError !== true && /"k-btn"/.test(firstText(got)));
      fs.writeFileSync(path.join(cwd, "map.json"), JSON.stringify({ components: "not-an-object" }));
      const lint = await instClient.callTool({ name: "design_drift_lint", arguments: { map: "map.json" } });
      // cli-args.ts shellQuote: double quotes, or single ones for a path holding a backslash (Windows)
      const hinted = /["']([^"']+map-validate\.js)["']/.exec(firstText(lint))?.[1];
      ok(`…design_drift_lint runs from the bundle, and its hint names a script the package ships (got ${firstText(lint).slice(-200)})`,
        lint.isError === true && /\[map-invalid\]/.test(firstText(lint)) && hinted !== undefined && fs.existsSync(hinted) &&
        // native realpath on both sides: macOS /var vs /private/var, Windows 8.3 short names (RUNNER~1)
        fs.realpathSync.native(hinted) === path.join(fs.realpathSync.native(inst), "bridge", "layer", "map-validate.js"));
    } catch (e) {
      ok("the install-shaped server ran without throwing — " + (e instanceof Error ? e.message : e), false);
    } finally {
      await instClient.close().catch(() => {});
      fs.rmSync(inst, { recursive: true, force: true });
    }
  }
  // Every script a shipped bundle's hints name is shipped too (pack.ts refuses to pack otherwise — this says so
  // before a release does).
  for (const n of LAYER) {
    const dangling = missingHints(fs.readFileSync(path.join(import.meta.dirname, "..", "claude-plugin", "scripts", n + ".js"), "utf8"), LAYER);
    ok(`packed layer: ${n}.js names only scripts the package ships${dangling.length ? " (not: " + dangling.join(", ") + ")" : ""}`, dangling.length === 0);
  }
  report();
})();

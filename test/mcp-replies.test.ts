// The size of what the MCP tools answer (#290): no reply, and no error, is longer than the client takes inline, however
// large the design or the input. One that would be is shortened, says so and by how much, and names a file with the
// whole of it; reading that file gives back exactly what was left out.
//   bun test/mcp-replies.test.ts
// The real tools, in process, over an in-memory transport; the plugin is a recording daemon with a large invented
// design. TMPDIR, the config folder and the project are private, so no real bridge or daemon is looked at.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { check, report } from "./assert.ts";
import { dtwin } from "./children.ts";
import { clientRow, manifest, node, variable } from "./fixtures.ts";

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === "win32" ? os.tmpdir() : "/tmp", "dt-mr-")));
const app = path.join(BASE, "app"), tmp = path.join(BASE, "t");
fs.mkdirSync(app); fs.mkdirSync(tmp);
for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = tmp;
for (const k of ["FIGMA_BRIDGE_TOKEN_FILE", "DTWIN_PORT", "FIGMA_EXPORT_DIR", "MAX_MCP_OUTPUT_TOKENS", "XDG_RUNTIME_DIR"]) delete process.env[k];
Object.assign(process.env, { DESIGNTWIN_CONFIG_DIR: path.join(BASE, "config"), FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: "mcp-replies-token" });
process.chdir(app);

const daemon = await import("../bridge/src/daemon.ts");
const { addressAt } = await import("./bridge-settings.ts");
type DaemonBridge = Parameters<typeof daemon.serve>[0];

const LIMIT = 48_000;
const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const at = "2026-01-01T00:00:00.000Z";

// ---------------------------------------------------------------- a large file
const rows = (n: number, of: string) => many(n, (i) => ({ id: `${of}:${i}`, name: `Card / size ${i} "wide"`, type: "FRAME", w: 390, h: 844, childCount: 3, hasChildren: true }));
const designSystem = () => ({ file: "Large File", exportedAt: at, collections: [], components: [], styles: { paint: [], text: [], effect: [], grid: [] }, hygiene: many(500, (i) => `component 'Card ${i}' has a duplicate name`), variables: many(3000, (i) => variable({ name: `color/${i}`, type: "COLOR", values: {} })) });
let clients = [clientRow({ connId: "c1", file: "Large File", fileKey: "KEY", identified: true })];
let failing: string | null = null;
const replies: Record<string, (a: Record<string, unknown>) => unknown> = {
  ping: () => ({ pong: true, file: "Large File", page: "Home" }),
  whoami: () => ({ instanceId: "i1", file: "Large File", page: "Home", pageId: "0:1", fileKey: null, fileKeyAvailable: false, editsAllowed: true }),
  getSelection: () => rows(6000, "7").map(({ id, name, type }) => ({ id, name, type })),
  getChanges: () => ({ cursor: 1000, oldest: 1, dropped: false, watching: { startedAt: at, pages: [{ id: "0:1", name: "Home" }] },
    changes: many(1000, (i) => ({ seq: i + 1, at, kind: "node", type: "change", id: `1:${i}`, name: `Layer ${i}`.repeat(8), nodeType: "FRAME", page: "Home", pageId: "0:1", parentId: "1:2", origin: "LOCAL", properties: ["fills", "x"] })) }),
  listPages: () => ({ exportedAt: at, file: "Large File", depth: 2, pages: many(60, (p) => ({ id: `0:${p}`, name: `Page ${p}`, frames: rows(90, String(p)) })), manifest: { pages: 60, frames: 5400, warnings: ["page 'Page 3': 2 top-level layer(s) not listed"] } }),
  listChildren: () => ({ exportedAt: at, id: "0:1", name: "Icons", type: "PAGE", children: rows(5000, "8"), manifest: { children: 5000, warnings: [] } }),
  listLibraries: () => ({ exportedAt: at, file: "Large File", warnings: [], libraries: many(40, (l) => ({ key: `L${l}`, name: `Library ${l}`, kind: "library", componentCount: 3, note: "used here", variableCollections: many(60, (c) => ({ key: `K${l}-${c}`.padEnd(40, "0"), name: `Collection ${c}`, variableCount: 9 })) })) }),
  exportNode: () => ({ screenName: "Sample", page: "Home", pageId: "0:1", nodeId: "1:2", assets: [], manifest: manifest(), screen: { screen: "Sample", exportedAt: at, nodes: [{ id: "1:2", type: "FRAME", name: "Sample", children: rows(4000, "9").map((r) => ({ ...r, children: [] })) }] } }),
  exportSelection: (a) => replies.exportNode?.(a),
  exportDesignSystem: () => ({ designSystem: designSystem() }),
  exportFull: () => ({ designSystem: designSystem(), assets: [], layersDoc: { exportedAt: at, manifest: manifest(), index: many(900, (i) => ({ page: "Home", pageId: "0:1", name: `Panel ${i}`, id: `5:${i}`, type: "FRAME", nodes: 1, bytes: 1 })), layers: many(900, (i) => ({ page: "Home", pageId: "0:1", name: `Panel ${i}`, id: `5:${i}`, tree: node({ id: `5:${i}`, name: `Panel ${i}`, type: "FRAME" }) })) } }),
  screenshot: () => ({ id: "1:2", name: "Sample", type: "FRAME", reference: "assets/1_2_ref.png", w: 1, h: 1, scale: 1, manifest: manifest(), assets: [{ id: "1:2", name: "Sample", format: "png", file: "1_2_ref.png", base64: "iVBORw0KGgo=".repeat(9000), kind: "reference" }] }),
  writeImpact: (a) => ({ steps: (a.ops as Array<{ op: string; variables?: string[][] }>).map((o, index) => ({ index, op: o.op, ...(o.variables ? { plan: { create: o.variables.map((v) => v[0]), update: [] } } : {}) })) }),
  write: (a) => write(a.ops as Array<{ op: string; variables?: string[][] }>),
};
const tableRows = (n: number, tag: string): Array<[string, string]> => many(n, (i) => [`VariableID:${tag}:${i}`, "created"]);
let write = (ops: Array<{ op: string; variables?: string[][] }>): unknown => ({ ok: true, applied: ops.map((o, i) => ({ id: `VariableCollectionId:${i}`, result: "created", ...(o.variables ? { rows: tableRows(o.variables.length, String(i)) } : {}) })) });
const fake: DaemonBridge = {
  port: 8789, isConnected: () => true, close() {}, listClients: () => clients,
  request: ((cmd: string, args: Record<string, unknown>) => {
    if (failing && cmd !== "ping") return Promise.reject(new Error(failing));
    const r = replies[cmd];
    return r ? Promise.resolve({ reply: r(args), client: clients[0] }) : Promise.reject(new Error("not answered here: " + cmd));
  }) as DaemonBridge["request"],
};
const served = await daemon.serve(fake, addressAt(8789, "mcp-replies-token"), { idleMs: 0, signals: false });

// ---------------------------------------------------------------- a large export, map and token file on disk
const put = (rel: string, v: unknown): void => { const f = path.join(app, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); };
const tree = (v: number) => ({ id: `3:${v}`, type: "COMPONENT", name: `Size=${v}`, box: { x: 0, y: 0, w: 100 + v, h: 40 }, children: many(60, (i) => ({ id: `3:${v}:${i}`, type: "TEXT", name: `Label ${i}`, text: `Text ${v} ${i}`, box: { x: i, y: v, w: 60, h: 20 } })) });
const variants = many(80, (v) => ({ name: `Size=${v}`, id: `3:${v}`, key: `VK${v}`, props: { Size: String(v) }, node: tree(v) }));
const detail = { id: "3:0", key: "BTNKEY", name: "Button", type: "COMPONENT_SET", variants };
put("design/export/design-system/components/Button__3_0.json", detail);
put("design/export/design-system/components.local.json", { exportedAt: at, file: "Large File", components: [
  { id: "3:0", key: "BTNKEY", name: "Button", type: "COMPONENT_SET", props: { Size: { type: "VARIANT", options: many(80, String), default: "0" } }, variantsFile: "design-system/components/Button__3_0.json" },
  { id: "6:0", key: "HUGEKEY", name: "Huge", type: "COMPONENT_SET", props: {}, variants: many(1500, (v) => ({ name: `Size=${v}`, id: `3:${v}`, key: `VK${v}` })), variantsFile: "design-system/components/Button__3_0.json" },
  ...many(1500, (i) => ({ id: `4:${i}`, key: `ICON${i}`.padEnd(40, "0"), name: "icon", type: "COMPONENT", props: {} })),
] });
put("design/export/design-system.json", { file: "Large File", exportedAt: at, files: { componentsLocal: "design-system/components.local.json" } });
put("design/codeconnect.local.json", { components: Object.fromEntries(many(900, (i) => [`Gone${i}`, { figma: { key: `GONE${i}`.padEnd(40, "0"), name: `Gone ${i}` }, code: { import: `import { Gone${i} } from "./gone"`, component: `Gone${i}` } }])) });
put("tokens.dtcg.json", { color: { $type: "color", ...Object.fromEntries(many(900, (i) => [`c${i}`, { $value: "#112233" }])) }, motion: Object.fromEntries(many(1800, (i) => [`m${i}`, { $type: "duration", $value: { value: i, unit: "ms" } }])) });

// ---------------------------------------------------------------- the tools
const { server } = await import("../bridge/src/figma-mcp.ts");
const { MCP_TOOLS } = await import("../bridge/src/mcp-tools.ts");
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await server.connect(serverSide);
const mc = new Client({ name: "mcp-replies", version: "0.0.0" });
await mc.connect(clientSide);
type Obj = Record<string, unknown>;
interface Got { isError: boolean; text: string; json: Obj | null }
const parse = (t: string): Obj | null => { try { return JSON.parse(t) as Obj; } catch { return null; } };
async function call(name: string, a: Obj = {}): Promise<Got> {
  const r = await mc.callTool({ name, arguments: a });
  const text = (r.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
  return { isError: r.isError === true, text, json: parse(text) };
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
interface Shortened { file?: string; leftOut?: Obj; characters?: number }
const short = (g: Got): Shortened => g.json?.shortened ?? {};
const whole = (g: Got): unknown => { try { return JSON.parse(fs.readFileSync(path.resolve(app, short(g).file ?? "?"), "utf8")) as unknown; } catch { return null; } };

const seedOps = [{ op: "seedTokens", file: "tokens.dtcg.json", collection: "Theme" }];
const CALLS: Record<(typeof MCP_TOOLS)[number]["name"], Obj> = {
  figma_status: {}, figma_list_clients: {}, figma_whoami: {}, figma_get_selection: {}, figma_get_changes: {}, figma_list_libraries: {}, figma_list_pages: {},
  figma_list_children: { nodeId: "0:1" }, figma_export_full: { outDir: "pulled" }, figma_export_design_system: { outDir: "pulled" }, figma_export_selection: { outDir: "pulled" }, figma_export_url: { url: "1:2", outDir: "pulled" }, figma_screenshot: { nodeId: "1:2", outDir: "pulled" },
  figma_write: { ops: seedOps, dryRun: true }, design_get_component: { handle: "BTNKEY" }, design_drift_lint: {},
};
console.log("\nhow long each tool's answer is, on a large design:");
for (const { name } of MCP_TOOLS) {
  const g = await call(name, CALLS[name]);
  check(`${name}: ${g.text.length} characters${g.isError ? " (an error)" : ""}`, g.text.length <= LIMIT);
}


console.log("\na shortened answer says so, counts what is left out, and its file has everything:");
/** `at` ("pages[].frames") read off a reply: how many entries all the lists there have. */
const entries = (v: unknown, at: string): number => at.split(".").reduce<unknown[]>((vs, p) => vs.flatMap((x) => {
  const m = (x as Obj)[p.replace("[]", "")];
  return p.endsWith("[]") && Array.isArray(m) ? (m as unknown[]) : [m];
}), [v]).reduce<number>((n, x) => n + (Array.isArray(x) ? x.length : 0), 0);
const LISTS: Array<[tool: string, args: Obj, list: string, expected: () => unknown]> = [
  ["figma_list_pages", {}, "pages[].frames", () => replies.listPages?.({})],
  ["figma_list_children", { nodeId: "0:1" }, "children", () => replies.listChildren?.({})],
];
for (const [tool, args, list, expected] of LISTS) {
  const g = await call(tool, args), want = expected();
  check(`${tool}: headed by \`shortened\`, with the size of the whole`, Object.keys(g.json ?? {})[0] === "shortened" && short(g).characters === JSON.stringify(want).length);
  check("…its file holds the whole answer, nothing lost or repeated", same(whole(g), want));
  check("…`leftOut` counts what is shown and what there is", short(g).leftOut?.[list] === `shown ${entries(g.json, list).toLocaleString("en-US")} of ${entries(want, list).toLocaleString("en-US")}`);
  check("…and it uses the room it has", g.text.length > LIMIT * 0.8);
}
{
  const g = await call("figma_list_pages");
  check("every page keeps its row: the lists inside are cut first", (g.json?.pages as unknown[]).length === 60 && (g.json?.pages as Obj[]).every((p) => (p.frames as unknown[]).length > 0));
  check("…a warning is not cut to make room", same((g.json?.manifest as Obj).warnings, ["page 'Page 3': 2 top-level layer(s) not listed"]));
  const lines = fs.readFileSync(short(g).file ?? "", "utf8").split("\n");
  check("the file can be read a page at a time: no line is long", lines.length > 5400 && lines.every((l) => l.length < 200));
  check("the same question asked again names the same file", short(await call("figma_list_pages")).file === short(g).file);
  const sel = await call("figma_get_selection");
  check("figma_get_selection: a bare list comes back as `items`", (sel.json?.items as unknown[]).length > 100 && same(whole(sel), replies.getSelection?.({})));
}

console.log("\ndesign_get_component:");
{
  const g = await call("design_get_component", { handle: "BTNKEY" });
  const d = (g.json?.detail ?? {}) as { shortened?: Shortened };
  check("the trees of a large set are left out whole, never cut to a part that looks complete", !JSON.stringify(g.json).includes('"children"') && d.shortened?.leftOut?.["variants[].node"] === "shown 0 of 80");
  check("…the catalog entry is there, and the file named has every tree", (g.json?.component as Obj).key === "BTNKEY" && same(JSON.parse(fs.readFileSync(d.shortened?.file ?? "", "utf8")) as unknown, detail));
  const huge = await call("design_get_component", { handle: "HUGEKEY" });
  check("a set whose list of variants alone is too long: that is cut too, and the file with the trees is still named", huge.text.length <= LIMIT && short(huge).leftOut?.["component.variants"] !== undefined
    && (huge.json?.detail as { shortened?: Shortened }).shortened?.file === d.shortened?.file && (whole(huge) as { component: { variants: unknown[] } } | null)?.component.variants.length === 1500);
  const diff = await call("design_get_component", { handle: "BTNKEY", diff: true });
  const full = whole(diff) as { diff: { variants: unknown[] } } | null;
  check("the advice works: diff:true answers, shortened too when it must be, with the whole in its file", !diff.isError && diff.text.length <= LIMIT && diff.json !== null && full !== null && JSON.stringify(full).includes("Text 79 59"));
}

console.log("\nfigma_write:");
{
  const dry = await call("figma_write", { ops: seedOps, dryRun: true });
  const step = (dry.json?.steps as Obj[] | undefined)?.[0] ?? {};
  const all = (whole(dry) as { steps: Array<{ unmapped: Array<{ token: string }>; tables: Array<{ plan: { create: string[] } }> }> } | null)?.steps[0];
  check("a seedTokens dry run is shortened and still previews: dryRun, the counts, the step's sentence", dry.json?.dryRun === true && dry.json.creates === 1 && /900 variables/.test(String(step.change)) && /1800 tokens are not seeded/.test(String(step.change)));
  check("…with the first tokens that are not seeded, and how many there are", (step.unmapped as unknown[]).length > 5 && String(short(dry).leftOut?.["steps[].unmapped"]).endsWith(" of 1,800"));
  check("…and its file lists every one, once, and every name it would create", new Set(all?.unmapped.map((u) => u.token)).size === 1800 && all?.unmapped.length === 1800 && all.tables[0]?.plan.create.length === 900);
  const table = many(1000, (i) => [`c/${i}`, "FLOAT", i]);
  const ok = await call("figma_write", { ops: many(3, (i) => ({ op: "createVariables", collection: `C${i}`, variables: table })) });
  check("a write's reply too: applied, with every id in the file", !ok.isError && ok.json?.ok === true && same((whole(ok) as { applied: Array<{ rows: unknown }> } | null)?.applied.map((a) => a.rows), many(3, (i) => tableRows(1000, String(i)))));
  const was = write;
  write = (ops) => ({ ok: false, failedAt: 2, failedOp: "patch", error: "node 9:9 is gone", applied: many(2, (i) => ({ id: `VariableCollectionId:${i}`, rows: tableRows(ops.length * 700, String(i)) })), restored: [{ id: "1:1" }] });
  const bad = await call("figma_write", { ops: many(3, (i) => ({ op: "createVariables", collection: `C${i}`, variables: table })) });
  check("a write that failed partway: an error, its sentence first and whole, valid JSON, what stays listed and counted", bad.isError && bad.json?.error === "Write failed at op 2 (patch): node 9:9 is gone" && same(bad.json.restored, [{ id: "1:1" }]) && (bad.json.applied as unknown[]).length === 2 && short(bad).leftOut?.["applied[].rows"] !== undefined);
  check("…and every id that stays is in its file", same((whole(bad) as { applied: Array<{ rows: unknown }> } | null)?.applied.map((a) => a.rows), many(2, (i) => tableRows(2100, String(i)))));
  write = was;
}

console.log("\nerrors:");
const fileIn = (t: string): string => { const f = /the whole answer is in (\S+\.txt)/.exec(t)?.[1]; return f ? fs.readFileSync(f, "utf8") : ""; };
{
  const lint = await call("design_drift_lint");
  check("a list of problems keeps its first ones and the sentence that sums them up", lint.isError && lint.text.startsWith("ERROR  [map-invalid]") && /is not a valid component map \(\d+ error\(s\)\) — fix it/.test(lint.text) && lint.text.includes("SHORTENED"));
  check("…its file has all of them", fileIn(lint.text).split("ERROR  [map-invalid]").length - 1 === Number(/\((\d+) error/.exec(lint.text)?.[1]) && fileIn(lint.text).startsWith(lint.text.slice(0, 1000)));
  const icon = await call("design_get_component", { handle: "icon" });
  check("an ambiguous name: refused, with the first keys, and every key in the file", icon.isError && icon.text.startsWith("'icon' matches 1500 components by name — use its key or id instead (ICON0") && (fileIn(icon.text).match(/ICON\d+/g) ?? []).length === 1500 && icon.text.length <= LIMIT);
  failing = "no page matches \"X\". Available pages:\n" + many(4000, (i) => `  0:${i} "Page ${i}"`).join("\n");
  const page = await call("figma_list_pages");
  check("the plugin's own error", page.isError && page.text.startsWith("no page matches") && page.text.length <= LIMIT && fileIn(page.text) === failing);
  failing = null;
  const args = await call("figma_get_selection", Object.fromEntries(many(3000, (i) => [`not_an_argument_${i}`, i])));
  check("the refusal of arguments the tool does not take", args.isError && args.text.length <= LIMIT && args.text.includes("SHORTENED"));
}

console.log("\nwhat fits is passed on as it is:");
{
  const kept = fs.readdirSync(path.join(app, "design", "export", "replies")).length;
  const st = await call("figma_status");
  check("figma_status: no `shortened`, no file", st.json?.connected === true && st.json.shortened === undefined && fs.readdirSync(path.join(app, "design", "export", "replies")).length === kept);
  clients = many(400, (i) => clientRow({ connId: `c${i}`, file: `File ${i}`, fileKey: `KEY${i}`, identified: true }));
  const cl = await call("figma_list_clients");
  check("figma_list_clients with 400 files: the count is whole, the rows are cut", cl.json?.count === 400 && cl.text.length <= LIMIT && (whole(cl) as { clients: unknown[] } | null)?.clients.length === 400);
  clients = clients.slice(0, 1);
}

console.log("\na lowered limit, and a project that cannot be written to:");
{
  process.env.MAX_MCP_OUTPUT_TOKENS = "1000"; // 2,240 characters
  for (const { name } of MCP_TOOLS) {
    const g = await call(name, CALLS[name]);
    check(`${name}: ${g.text.length} characters at a limit of 2,240`, g.text.length <= 2240 && (g.isError || parse(g.text.split("\nOUTLINE")[0] ?? "") !== null));
  }
  delete process.env.MAX_MCP_OUTPUT_TOKENS;
  process.env.FIGMA_EXPORT_DIR = path.join(BASE, "elsewhere");
  const g = await call("figma_list_children", { nodeId: "0:1" });
  check("an export directory outside the project: the file goes to a private temp folder", (short(g).file ?? "").startsWith(path.join(fs.realpathSync(tmp), "designtwin-replies-")) || (short(g).file ?? "").startsWith(path.join(tmp, "designtwin-replies-")));
  check("…and has everything", same(whole(g), replies.listChildren?.({})) && !fs.existsSync(path.join(BASE, "elsewhere")));
  delete process.env.FIGMA_EXPORT_DIR;
}

console.log("\nfit-reply.ts by itself:");
{
  const { fitReply, saveReply, MAX_SAVED_REPLIES } = await import("../bridge/src/fit-reply.ts");
  let seed = 7;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const KEYS = ["name", "rows", "warnings", "note", "__proto__", "a.b", "file", "error"];
  const make = (d: number): unknown => {
    const k = rnd(d > 3 ? 3 : 7);
    if (k === 0) return rnd(1000);
    if (k === 1) return "x\u{1F600}\"".repeat(rnd(rnd(8) === 0 ? 3000 : 12));
    if (k === 2) return null;
    if (k < 5) return many(rnd(rnd(6) === 0 && d > 1 ? 200 : 5), () => make(d + 1));
    return Object.fromEntries(many(rnd(rnd(6) === 0 && d > 1 ? 120 : 5), (i) => [(KEYS[rnd(KEYS.length)] ?? "k") + (i > 5 ? i : ""), make(d + 1)]));
  };
  let over = 0, wrong = "";
  for (let i = 0; i < 400; i++) {
    const v = [make(0), make(1), { list: make(1), error: "E" }], text = JSON.stringify(v), limit = 900 + rnd(6000);
    let saved = "";
    const out = fitReply(text, { limit, save: (t) => { saved = t; return { file: "/p/x.json" }; } });
    if (text.length <= limit) { if (out !== text || saved) wrong ||= `#${i}: a text that fits was changed`; continue; }
    over++;
    const got = parse(out);
    if (out.length > limit) wrong ||= `#${i}: ${out.length} over ${limit}`;
    else if (!got) wrong ||= `#${i}: does not parse`;
    else if (!same(JSON.parse(saved) as unknown, v)) wrong ||= `#${i}: the file is not the whole`;
    else if (!Object.keys((got.shortened as Shortened).leftOut ?? { x: 1 }).length && got.items !== undefined) wrong ||= `#${i}: cut, but nothing counted`;
  }
  check(`400 random answers (${over} too long): never over the limit, always valid JSON, always the whole in the file${wrong && " — " + wrong}`, wrong === "" && over > 100);
  const errs = { ok: false, errors: many(700, (i) => ({ code: "orphaned", message: `entry ${i} is gone` })), rows: many(5000, (i) => ({ id: i, name: "row" })) };
  const got = parse(fitReply(JSON.stringify(errs), { limit: 40_000, save: () => ({ file: "/p/x.json" }) }));
  check("errors are kept whole while the rest can give way", (got?.errors as unknown[]).length === 700 && (got?.rows as unknown[]).length < 5000);
  check("no file could be written: it says why", fitReply("word ".repeat(1000), { limit: 1000, save: () => ({ problem: "disk full" }) }).includes("could not be saved (disk full)"));
  const dir = path.join(BASE, "kept");
  put("../kept/replies/mine.json", "{}");
  for (let i = 0; i < MAX_SAVED_REPLIES + 5; i++) saveReply("figma_status", () => dir, `"${i}"`, "json");
  const left = fs.readdirSync(path.join(dir, "replies"));
  check("only the newest answers are kept, and nothing else in the folder is touched", left.length === MAX_SAVED_REPLIES + 2 && left.includes("mine.json"));
  check("git ignores the folder", fs.readFileSync(path.join(dir, "replies", ".gitignore"), "utf8") === "*\n");
  {
    // A project's files can hold a link: nothing is written, or tidied away, where it points.
    const outside = path.join(BASE, "outside"), linked = path.join(BASE, "linked");
    fs.mkdirSync(outside); fs.mkdirSync(linked);
    const theirs = many(MAX_SAVED_REPLIES + 5, (i) => `figma_status__${String(i).padStart(12, "0")}.json`);
    for (const f of theirs) fs.writeFileSync(path.join(outside, f), "theirs");
    fs.symlinkSync(outside, path.join(linked, "replies"), "junction"); // the one kind of link Windows lets any user make; elsewhere a plain link
    const saved = saveReply("figma_status", () => linked, "{}", "json");
    check("a replies folder that is a link out of the project is not followed: nothing is added or removed there", same(fs.readdirSync(outside).sort(), theirs));
    check("…the answer is saved in the private temp folder instead", "file" in saved && path.basename(path.dirname(saved.file)).startsWith("designtwin-replies-") && fs.readFileSync(saved.file, "utf8") === "{}");
  }
}

console.log("\nthe CLI's lines on stderr:");
{
  const { firstLines } = await import("../bridge/src/figma-pull.ts");
  const said = firstLines(many(500, (i) => `component ${i}`), "  - ", "the pull's hygiene.json");
  check("500 warnings: the first 50, then how many more and where they all are", said.length === 51 && said[0] === "  - component 0" && said[50] === "  - … and 450 more: all of them are in the pull's hygiene.json");
  // The commands themselves (a pull adds a warning of its own), through the daemon above.
  const lots = many(500, (i) => `library ${i} could not be read`);
  const run = (args: string[]) => dtwin(args, { cwd: app, env: { ...process.env, DT_TEST_PEERS: "0" }, timeoutMs: 40_000 });
  const warns = (err: string): string[] => err.split("\n").filter((l) => l.startsWith("[dtwin] warn  "));
  const capped = (r: { status: number | null; stderr: string }, where: string): boolean => r.status === 0 && warns(r.stderr).length === 51 && /… and 45\d more: all of them are in /.test(warns(r.stderr)[50] ?? "") && r.stderr.includes(`all of them are in ${where}`);
  const [libraries, shot, full] = [replies.listLibraries, replies.screenshot, replies.exportFull];
  replies.listLibraries = (a) => ({ ...(libraries?.(a) as object), warnings: lots });
  replies.screenshot = (a) => ({ ...(shot?.(a) as object), manifest: { ...manifest(), warnings: lots } });
  replies.exportFull = (a) => ({ ...(full?.(a) as object), layersDoc: { ...((full?.(a) as { layersDoc: object }).layersDoc), manifest: { ...manifest(), warnings: lots } } });
  check("dtwin list libraries: 50 warnings, then where the rest is", capped(await run(["list", "libraries"]), "`warnings` of `dtwin list libraries --json`"));
  const asJson = await run(["list", "libraries", "--json"]);
  check("…and it is there", capped(asJson, "`warnings` of the JSON") && same((parse(asJson.stdout) as Obj).warnings, lots));
  const png = await run(["screenshot", "1:2", "shots"]);
  check("dtwin screenshot: the same, with all of them in what it prints", capped(png, "`warnings` of the JSON") && same((parse(png.stdout) as Obj).warnings, lots));
  const pull = await run(["pull", "--page", "0:1", "pulled"]);
  const file = /all of them are in (.+)$/m.exec(pull.stderr)?.[1] ?? "";
  check("dtwin pull: the same, with all of them in a file of the export", capped(pull, path.join(app, "pulled", "replies", "pull_warnings__")) && lots.every((l) => fs.readFileSync(file, "utf8").split("\n").includes(l)));
  Object.assign(replies, { listLibraries: libraries, screenshot: shot, exportFull: full });
  check("a few are printed as they are", same(firstLines(["a", "b"], "  - ", "x"), ["  - a", "  - b"]));
}

served.shutdown();
await mc.close();
process.chdir(path.dirname(BASE)); // not os.tmpdir(): that is inside BASE here, and Windows removes no folder a process is in
fs.rmSync(BASE, { recursive: true, force: true });
report();

// Verify after write, against code (#179; docs/write-plane-spec.md decision 25): a captured screen, written to Figma and
// read back, checked against the page it was captured from with the verify step's own expect / probe / compare.
//   - the converter's page paths (capture-spec.ts `paths`) line up with the spec's nodes, one element per node;
//   - capture-verify.ts, pure: the page map's tree, the capture a root came from, tagsFor pairing an export with the map
//     (the same shape, a layer the designer added, one retyped, an instance's own layers);
//   - the CLI: --verify's usage refusals, verify-probe --tags refusals;
//   - end to end with the repo's own Playwright: the BUILT capture-page.js captures a generic page (Bun.serve, port 0) and
//     writes its page map; the export Figma would give of the written screen is made from the spec (ids, page-space boxes
//     where Figma states them); `capture-page --verify` runs expect → probe (--tags) → compare: every frame matched by its
//     tag, a changed fill in the file reported on that layer, a layer added in the file said not paired.
// Locally the browser half prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-verify.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import type { IrNode, ScreenExport } from "../bridge/src/doc-types.ts";
import { nodeKind, type TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { captureSpec, countNodes, type CapEl, type CapFont, type CapText, type CaptureDoc } from "../design-to-code/capture-spec.ts";
import { PAGE_MAP_SCHEMA, captureOfRoot, isPageMap, pageMapTree, tagsFor, unrounded, type PageMapNode } from "../design-to-code/capture-verify.ts";
import { runAsync, type ProcResult } from "../design-to-code/proc.ts";
import { buildExpectation } from "../design-to-code/verify-expect.ts";

const ROOT = path.join(import.meta.dirname, "..");
// (what the page does is other suites': no check here reads the behaviour checks, and each --verify takes a third of the time without)
process.env.DESIGNTWIN_TEST_BEHAVIOUR_OFF = "1";
const SCRIPTS = path.join(ROOT, "claude-plugin", "scripts");
const CI = process.env.CI === "true";
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dt-capverify-")));

// ---------------------------------------------------------------- the converter's page paths
const FONT: CapFont = { family: "Inter", size: 16, weight: 400, italic: false, lineHeight: 24, letterSpacing: 0, color: "rgb(24, 24, 27)", textAlign: "start", direction: "ltr", textTransform: "none", textDecoration: "none" };
let seq = 0;
function el(o: Partial<CapEl> & { rect: CapEl["rect"] }): CapEl {
  return {
    kind: "el", path: "p" + ++seq, tag: "div", name: "div", display: "block", position: "static", zIndex: 0,
    flexDirection: "row", flexWrap: "nowrap", justifyContent: "normal", alignItems: "normal", alignSelf: "auto", flexGrow: 0, order: 0,
    gridColumns: [], gridRows: [], gridPlaced: false, rowGap: 0, columnGap: 0, padding: [0, 0, 0, 0],
    background: null, border: null, radius: null, opacity: 1, clip: false, media: null, image: null, backgroundImage: null, text: null, dropped: [], children: [],
    ...o,
  };
}
const txt = (text: string, rect: CapEl["rect"]): CapText => ({ kind: "text", text, rect, lines: 1, font: { ...FONT } });
const docOf = (root: CapEl, o: Partial<CaptureDoc> = {}): CaptureDoc => ({ name: "t", width: root.rect.w, url: "http://127.0.0.1/t", document: true, background: "rgb(250, 250, 250)", root, ...o });
const pre = (n: TreeNodeSpec): TreeNodeSpec[] => [n, ...(n.children || []).flatMap(pre)];

console.log("what Figma's whole-px widths move along a row:");
{
  const text = (id: string, w: number): IrNode => ({ id, type: "TEXT", name: id, text: id, autoResize: "width_and_height", box: { w, h: 20 } });
  const row = (layout: NonNullable<IrNode["layout"]>, children: IrNode[], o: Partial<IrNode> = {}): IrNode => ({ id: "row", type: "FRAME", name: "row", box: { w: 400, h: 20 }, layout: { display: "flex", flexDirection: "row", ...layout }, children, ...o });
  // (60.4 px each on the page, 61 in the file; `d` moved by more than rounding can)
  const three = (): IrNode[] => ["a", "b", "c"].map((id) => text(id, 61)), nodes = ["a", "b", "c", "d"].map((nodeId) => ({ nodeId, styles: { textBox: { x: 0, w: nodeId === "d" ? 40 : 60.4 } } }));
  const moved = (root: IrNode): string => {
    const rows = tagsFor(root, { kind: "frame", path: null }).rounded;
    return unrounded(["a", "b", "c", "d"].map((nodeId) => ({ nodeId, name: nodeId, type: "TEXT", x: 100 })), nodes, rows).map((s) => Math.round((100 - (s.x ?? 0)) * 100) / 100).join(" ");
  };
  const got = {
    start: moved(row({}, three())), end: moved(row({ justifyContent: "flex-end" }, three())), centre: moved(row({ justifyContent: "center" }, three())), spread: moved(row({ justifyContent: "space-between" }, three())),
    hug: moved(row({ justifyContent: "center" }, three(), { widthMode: "hug" })), fill: moved(row({}, [text("a", 61), { ...text("b", 61), autoResize: "height", widthMode: "fill" }, text("c", 61)])),
    framed: moved(row({}, three().map((t) => ({ ...row({}, [t], { widthMode: "hug" as const }), id: "in " + t.id })))), wraps: moved(row({ flexWrap: "wrap" }, three())), column: moved(row({ flexDirection: "column" }, three())), other: moved(row({}, [text("d", 61), text("a", 61)])),
  };
  const want = { start: "0 0.6 1.2 0", end: "-1.8 -1.2 -0.6 0", centre: "-0.9 -0.3 0.3 0", spread: "0 -0.3 -0.6 0", hug: "0 0.6 1.2 0", fill: "0 0.6 -0.6 0", framed: "0 0.6 1.2 0", wraps: "0 0 0 0", column: "0 0 0 0", other: "0 0 0 0" };
  check(`a text is expected where the page's own widths put it, by what the row does with its room, and no other difference is taken off (${JSON.stringify(got)})`, same(got, want));
  const bullets = three().flatMap((t, i): IrNode[] => [{ ...text(`${t.id}0`, 7), x: 6, y: i * 20 }, { ...t, x: 24, y: i * 20 }]);
  check("a frame whose layout Figma only infers (a list) moves no text", tagsFor(row({ inferred: true }, bullets), { kind: "frame", path: null }).rounded.length === 0 && tagsFor(row({}, bullets), { kind: "frame", path: null }).rounded.length > 0);
  const [there] = unrounded([{ nodeId: "c", name: "c", type: "TEXT", x: 124 }], [...nodes.slice(0, 2), { nodeId: "c", styles: { textBox: { x: 124.3, w: 60 } } }], tagsFor(row({}, three()), { kind: "frame", path: null }).rounded);
  check(`a text where the file has it is not expected elsewhere (${there?.x})`, there?.x === 124);
}

console.log("the converter's page paths:");
{
  const label = el({ rect: { x: 10, y: 10, w: 60, h: 24 }, text: txt("Label", { x: 10, y: 10, w: 60, h: 24 }) });
  const painted = el({ rect: { x: 10, y: 40, w: 80, h: 32 }, background: "rgb(0, 0, 255)", padding: [4, 8, 4, 8], text: txt("Go", { x: 18, y: 44, w: 20, h: 24 }) });
  const box = el({ rect: { x: 10, y: 80, w: 100, h: 50 }, background: "rgb(255, 0, 0)", children: [txt("beside", { x: 10, y: 80, w: 40, h: 20 }), el({ rect: { x: 10, y: 100, w: 20, h: 20 }, background: "rgb(0, 0, 0)" })] });
  const body = el({ tag: "body", rect: { x: 0, y: 0, w: 400, h: 300 }, children: [label, painted, box] });
  const r = captureSpec(docOf(body));
  if (!r.ok) check(`converts (${r.error})`, false);
  else {
    const nodes = pre(r.spec);
    check("one path (or null) per node of the spec, in pre-order", r.paths.length === countNodes(r.spec) && r.paths.length === nodes.length);
    check("the root's is the captured element's", r.paths[0] === body.path);
    const at = (p: string): TreeNodeSpec | undefined => nodes[r.paths.indexOf(p)];
    check("a text-only element's TEXT has the element's path", at(label.path)?.text === "Label");
    const pf = at(painted.path);
    check("a painted text element: its frame has the path, the TEXT inside it none (one element, one node)", pf !== undefined && pf.text === undefined && pf.children?.[0]?.text === "Go" && r.paths[nodes.indexOf(pf.children[0] ?? {})] === null);
    const bf = at(box.path);
    const run = bf?.children?.find((c) => c.text === "beside");
    check("a run of text beside other children: no element of its own (null)", run !== undefined && r.paths[nodes.indexOf(run)] === null);
    check("no path is given twice", new Set(r.paths.filter((p) => p !== null)).size === r.paths.filter((p) => p !== null).length);
    const tree = pageMapTree(r.spec, r.paths);
    const flat = (n: PageMapNode): PageMapNode[] => [n, ...(n.children || []).flatMap(flat)];
    check("the page map's tree: the spec's shape, each node's kind and path", flat(tree).length === nodes.length && flat(tree).every((m, i) => m.path === r.paths[i] && m.kind === (nodeKind(nodes[i] ?? {}) === "TEXT" ? "text" : "frame")));
  }
  // the --root element is an instance: the screen frame holds it, and keeps the element (one element, one node)
  const inst = el({ rect: { x: 0, y: 0, w: 120, h: 40 }, instance: { component: "Button", props: {}, name: "Button" } });
  const ri = captureSpec(docOf(inst, { document: false }));
  check("a --root instance: the root frame has the element, the instance none", ri.ok && ri.paths.length === 2 && ri.paths[0] === inst.path && ri.paths[1] === null);
}

// ---------------------------------------------------------------- pairing an export with the page map
console.log("\npairing the written screen with the page:");
{
  check("the capture a root came from: '<name> @<width>'", same(captureOfRoot("settings @1280"), { name: "settings", width: 1280 }) && captureOfRoot("Settings") === null && captureOfRoot("a @12") === null);
  const tree: PageMapNode = { kind: "frame", path: "html", children: [
    { kind: "frame", path: "body>header", children: [{ kind: "text", path: "body>header>h1" }, { kind: "instance", path: "body>header>button" }] },
    { kind: "frame", path: "body>main", children: [{ kind: "text", path: null }] },
  ] };
  const ir = (id: string, type: IrNode["type"], children?: IrNode[]): IrNode => ({ id, type, name: id, ...(children ? { children } : {}) });
  const file = (): IrNode => ir("1:1", "FRAME", [
    ir("1:2", "FRAME", [ir("1:3", "TEXT"), ir("1:4", "INSTANCE", [ir("I1:4;5:1", "TEXT")])]),
    ir("1:5", "FRAME", [ir("1:6", "TEXT")]),
  ]);
  const t = tagsFor(file(), tree);
  check(`the same shape: every layer with an element paired by id, an instance's own layers left alone (${JSON.stringify(t.tags)})`,
    same(t.tags, [{ nodeId: "1:1", path: "html" }, { nodeId: "1:2", path: "body>header" }, { nodeId: "1:3", path: "body>header>h1" }, { nodeId: "1:4", path: "body>header>button" }, { nodeId: "1:5", path: "body>main" }]) &&
    t.tagged === 5 && t.noElement === 1 && t.unmapped === 0 && t.partings.length === 0);
  const added = file();
  added.children?.[0]?.children?.push(ir("1:9", "FRAME", [ir("1:10", "TEXT")]));
  const a = tagsFor(added, tree);
  check(`a layer the designer added: that frame's layers are not paired, and said where (${a.partings.join("; ")})`,
    a.tags.some((x) => x.nodeId === "1:2") && !a.tags.some((x) => x.nodeId === "1:3") && a.unmapped === 5 && a.missing === 2 && /1:2: the spec has 2 layers inside, the file 3/.test(a.partings[0] ?? "") && a.tags.some((x) => x.nodeId === "1:5"));
  const retyped = file();
  const main = retyped.children?.[1];
  if (main) main.children = [ir("1:6", "RECTANGLE")];
  const rt = tagsFor(retyped, tree);
  check(`a layer of another kind: not paired, its parent still is (${rt.partings.join("; ")})`, rt.tags.some((x) => x.nodeId === "1:5") && rt.unmapped === 1 && /the spec has a text here, the file a RECTANGLE/.test(rt.partings[0] ?? ""));
  // the designer removed a frame's only layer: no layer of the file is left unpaired, but the capture's is missing
  const gone = file();
  const g5 = gone.children?.[1];
  if (g5) g5.children = [];
  const gn = tagsFor(gone, tree);
  check(`a layer the designer removed (the last inside its frame): counted missing, said where (${gn.partings.join("; ")})`, gn.missing === 1 && gn.unmapped === 0 && /1:5: the spec has 1 layer inside, the file 0/.test(gn.partings[0] ?? ""));
  // two frames of other names swapped, or one renamed: not paired by order
  const named: PageMapNode = { kind: "frame", path: "html", name: "root", children: [{ kind: "frame", path: "a", name: "header" }, { kind: "frame", path: "b", name: "main" }] };
  const sw = tagsFor(ir("1:1", "FRAME", [{ ...ir("1:3", "FRAME"), name: "main" }, { ...ir("1:2", "FRAME"), name: "header" }]), named);
  check(`two frames swapped (other names): neither paired by order, both said (${sw.partings.join("; ")})`, sw.tags.length === 1 && sw.missing === 2 && sw.unmapped === 2 && sw.partings.length === 2 && /the spec's 'header' is 'main' in the file/.test(sw.partings[0] ?? ""));
  const rootRenamed = tagsFor({ ...ir("1:1", "FRAME", [{ ...ir("1:2", "FRAME"), name: "header" }, { ...ir("1:3", "FRAME"), name: "main" }]), name: "Settings" }, named);
  check("the root renamed: still paired (it is found by --name)", rootRenamed.tags.length === 3 && rootRenamed.partings.length === 0);
  const pm = { schema: PAGE_MAP_SCHEMA, name: "t", width: 400, spec: "design/capture/t@400.json", url: "http://x/", root: null, ready: null, viewport: { w: 400, h: 800 }, tree };
  check("a page map is read back; a wrong schema or a bad node is not one", isPageMap(pm) && !isPageMap({ ...pm, schema: "x" }) && !isPageMap({ ...pm, tree: { kind: "rect", path: null } }) && !isPageMap({ ...pm, tree: { kind: "frame", path: 3 } }));
}

// ---------------------------------------------------------------- what a capture check grades (verify-screen --expect --capture)
console.log("\nthe expectation of a written capture:");
{
  // as a real export of a captured screen reads (seen live): a root with no auto-layout, whose layout Figma inferred
  // (its padding the empty space below the children), and a hugging text whose box is Figma's metrics, its ink tighter
  const root: IrNode = { id: "1:1", type: "FRAME", name: "t @1280", box: { w: 1280, h: 800, x: 0, y: 0 }, fills: [{ type: "solid", color: "#ffffff" }],
    layout: { flexDirection: "column", gap: 24, padding: [0, 0, 446, 0], inferred: true },
    children: [{ id: "1:2", type: "TEXT", name: "Title", text: "Garden planner", box: { w: 212, h: 34, x: 24, y: 24 }, renderBox: { x: 24.5, y: 30, w: 209.43, h: 22 }, autoResize: "width_and_height",
      font: { family: "Inter", size: 28, weight: "Bold" }, fills: [{ type: "solid", color: "#111111" }] }] };
  const doc: ScreenExport = { exportedAt: "2026-11-29T00:00:00Z", screen: "t @1280", page: "P", nodeId: "1:1", nodes: [root] };
  const plain = buildExpectation([{ label: "t.json", doc }]);
  const cap = buildExpectation([{ label: "t.json", doc }], { capture: true });
  const rowOf = (e: typeof plain, id: string) => e.nodes.find((n) => n.nodeId === id);
  check(`without --capture (design→code): unchanged — the inferred padding and the text box's width are graded (${JSON.stringify(rowOf(plain, "1:1")?.padding)}, ${rowOf(plain, "1:2")?.width})`,
    same(rowOf(plain, "1:1")?.padding, [0, 0, 446, 0]) && rowOf(plain, "1:2")?.width === 212);
  check(`with --capture: an inferred layout's padding and gap are not comparable, said why (${JSON.stringify(cap.notComparable.filter((g) => g.nodeId === "1:1").map((g) => g.field))})`,
    rowOf(cap, "1:1")?.padding === undefined && rowOf(cap, "1:1")?.gap === undefined && cap.notComparable.some((g) => g.nodeId === "1:1" && g.field === "padding" && /inferred layout/.test(g.why)));
  check(`…a hugging text is graded by its ink width (renderBox), its box listed (${rowOf(cap, "1:2")?.width} from ${rowOf(cap, "1:2")?.widthFrom})`,
    rowOf(cap, "1:2")?.width === 209.43 && rowOf(cap, "1:2")?.widthFrom === "renderBox" && cap.notComparable.some((g) => g.nodeId === "1:2" && g.field === "width (text box)"));
}

// ---------------------------------------------------------------- the CLI
const bun = async (script: string, args: string[], cwd: string, timeoutMs = 400_000): Promise<ProcResult> =>
  await runAsync(process.execPath, ["--no-install", "--no-env-file", path.join(SCRIPTS, script + ".js"), ...args], { cwd, timeoutMs }).done;
const project = path.join(tmp, "project");
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(path.join(project, "package.json"), "{}\n");
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(project, "node_modules"), process.platform === "win32" ? "junction" : "dir");

console.log("\nthe CLI:");
{
  const help = await bun("capture-page", ["--help"], project);
  check("--help names --verify", help.status === 0 && /--verify <the written screen's export\.json>/.test(help.stdout) && /paths\.json/.test(help.stdout));
  const both = await bun("capture-page", ["--verify", "x.json", "--height", "900"], project);
  check(`--verify with a capture flag: exit 2 (${both.stderr.split("\n")[0] ?? ""})`, both.status === 2 && /--height does not apply to --verify/.test(both.stderr));
  const check2 = await bun("capture-page", ["--check", "--verify", "x.json"], project);
  check("--check with --verify: exit 2", check2.status === 2 && /--verify does not apply to --check/.test(check2.stderr));
  fs.mkdirSync(path.join(project, "design", "export"), { recursive: true });
  const lone: ScreenExport = { exportedAt: "2026-11-29T00:00:00Z", screen: "nomap @1280", page: "P", nodeId: "7:1", nodes: [{ id: "7:1", type: "FRAME", name: "nomap @1280", box: { w: 1280, h: 800, x: 0, y: 0 } }] };
  fs.writeFileSync(path.join(project, "design", "export", "nomap.json"), JSON.stringify(lone));
  const nomap = await bun("capture-page", ["--verify", "design/export/nomap.json"], project);
  check(`a screen whose capture wrote no page map: exit 2, says to capture again (${nomap.stderr.trim()})`, nomap.status === 2 && /no page map design\/capture\/nomap@1280\.paths\.json: capture the page again/.test(nomap.stderr));
  const renamed: ScreenExport = { ...lone, nodes: [{ id: "7:1", type: "FRAME", name: "Settings", box: { w: 1280, h: 800, x: 0, y: 0 } }] };
  fs.writeFileSync(path.join(project, "design", "export", "renamed.json"), JSON.stringify(renamed));
  const ren = await bun("capture-page", ["--verify", "design/export/renamed.json"], project);
  check(`a root renamed since: exit 2, pass --name (${ren.stderr.trim()})`, ren.status === 2 && /pass --name/.test(ren.stderr));
  const badW = await bun("capture-page", ["--verify", "x.json", "--width", "390,1280"], project);
  check("--verify --width takes one width", badW.status === 2 && /--width with --verify is the one width/.test(badW.stderr));
  const away = path.join(tmp, "away");
  fs.mkdirSync(away, { recursive: true });
  fs.symlinkSync(away, path.join(project, "out-link"), "dir");
  fs.writeFileSync(path.join(away, "nomap@1280.paths.json"), "{}");
  const linked = await bun("capture-page", ["--verify", "design/export/nomap.json", "--out", "out-link"], project);
  check(`an --out that is a symlink out of the project: exit 2, nothing written there (${linked.stderr.trim()})`, linked.status === 2 && /must stay inside --project on disk/.test(linked.stderr) && !fs.existsSync(path.join(away, "nomap@1280.verify-tags.json")));
  const outside = await bun("capture-page", ["--verify", path.join(tmp, "elsewhere.json")], project);
  check("an export outside the project: exit 2", outside.status === 2 && /is not inside --project/.test(outside.stderr));
  fs.writeFileSync(path.join(project, "bad-tags.json"), JSON.stringify({ tags: [{ nodeId: 1, path: "html" }] }));
  const badTags = await bun("verify-probe", ["--expected", "x.expected.json", "--url", "http://127.0.0.1:9/", "--tags", "bad-tags.json"], project);
  check(`verify-probe --tags that is not a tag list: exit 2 (${badTags.stderr.split("\n")[0] ?? ""})`, badTags.status === 2 && /--tags 'bad-tags\.json' is not/.test(badTags.stderr));
}

// ---------------------------------------------------------------- end to end
const pageHtml = `<!doctype html><html><head><style>
  body { margin: 0; background: #f3f4f6; font-family: Arial; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 24px; background: #1f2937; }
  h1 { margin: 0; font-size: 20px; line-height: 24px; font-weight: 700; color: #ffffff; }
  .new { display: block; padding: 6px 12px; border-radius: 6px; background: #2563eb; color: #ffffff; font-size: 14px; line-height: 20px; }
  main { display: flex; flex-direction: column; gap: 16px; padding: 24px; }
  .card { padding: 16px; border-radius: 8px; background: #ffffff; }
  .card p { margin: 0; font-size: 16px; line-height: 24px; color: #111827; }
</style></head><body>
  <header><h1>Orders</h1><span class="new">New order</span></header>
  <main><div class="card"><p>First order</p></div><div class="card"><p>Second order</p></div></main>
</body></html>`;
// the same page taller than the viewport (<html>'s box is the document's), with the default <body> margin (its box is not
// the document's origin)
const tallHtml = pageHtml.replace("main { display: flex;", "main { min-height: 1400px; display: flex;").replace("body { margin: 0; ", "body { ");
// a page whose CSS selects on data-dt-node (a tagged <html> would turn red)
const styledHtml = pageHtml.replace("</style>", "html[data-dt-node] { background: #ff0000; }\n</style>");
// a page with a tag of its own naming the header's id (4:2), on another element
const staleHtml = pageHtml.replace("</main>", "</main><aside data-dt-node=\"4:2\" style=\"display:block;height:40px;background:#00ff00\">old</aside>");
// an explicitly sized <html>, captured with --root html
const sizedHtml = pageHtml.replace("body { margin: 0;", "html { width: 1280px; height: 300px; overflow: hidden; background: #e5e7eb; }\n  body { margin: 0;");
// the page changed since the capture: an element before the first card shifts its path
const shiftedHtml = pageHtml.replace("<main>", "<main><div hidden></div>");
// an <html> with a margin: the capture's coordinates start at the document's origin, not at <html>'s box
const marginHtml = pageHtml.replace("body { margin: 0;", "html { margin: 30px; }\n  body { margin: 0;");
// a CSS family the browser lacks: Chromium draws the next one, and the capture writes the one it drew
const fontHtml = pageHtml.replace("font-family: Arial;", "font-family: \"No Such Face Xyz\", Arial;");
// a button the page gives no look, one with the page's own border, and a disabled one laid out as a row
const buttonHtml = pageHtml.replace("</main>", '<button><i></i></button><button style="border:2px solid #000"><i></i></button><button disabled style="display:flex;align-items:flex-start;justify-content:flex-start"><i></i></button></main>')
  .replace("</style>", "main > button { width: 90px; height: 40px; } i { display: block; width: 8px; height: 8px; background: #2563eb; }\n</style>");
// …the page since changed: the first button has a border of its own
const restyledHtml = buttonHtml.replace("</style>", "main > button:first-of-type { border: 3px solid #ff0000; }\n</style>");
// …or one that computes to the very values the default border does
const sameValuesHtml = buttonHtml.replace("</style>", "main > button:first-of-type { border: 2px outset #000000; }\n</style>");
const pages: Record<string, string> = { "/buttons": buttonHtml, "/same-values": sameValuesHtml, "/restyled": restyledHtml, "/font": fontHtml, "/tall": tallHtml, "/styled": styledHtml, "/stale": staleHtml, "/sized": sizedHtml, "/shifted": shiftedHtml, "/margin": marginHtml };
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => new Response(pages[new URL(req.url).pathname] ?? pageHtml, { headers: { "content-type": "text/html" } }) });
const base = `http://127.0.0.1:${server.port}/`;

/** The export Figma gives of the written screen: the spec's nodes with ids, their page-space box (x/y only where no
 *  auto-layout places the node, as the read states it), their paints, layout and text. */
function writtenExport(spec: TreeNodeSpec, at = { x: 3000, y: 0 }, idPrefix = "9:"): ScreenExport {
  let n = 0;
  const node = (s: TreeNodeSpec, abs: { x: number; y: number } | null): IrNode => {
    const k = nodeKind(s);
    const type: IrNode["type"] = k === "TEXT" ? "TEXT" : k === "INSTANCE" ? "INSTANCE" : "FRAME";
    const out: IrNode = { id: idPrefix + ++n, type, name: s.name ?? (s.text ?? type) };
    if (s.box) out.box = { w: s.box.w, h: s.box.h, ...(abs ? { x: abs.x, y: abs.y } : {}) };
    if (s.fills) out.fills = s.fills.flatMap((p) => (p.type === "solid" && typeof p.color === "string" ? [{ type: "solid" as const, color: p.color }] : []));
    if (s.radius !== undefined) out.radius = s.radius;
    if (s.strokes) out.strokes = { colors: (s.strokes.colors ?? []).flatMap((c) => (typeof c === "string" ? [c] : [])), align: s.strokes.align ?? "inside", ...(s.strokes.weights ? { weights: s.strokes.weights } : { weight: s.strokes.weight ?? 1 }) };
    if (s.strokesInLayout) out.strokesInLayout = true;
    if (s.layout) out.layout = { ...s.layout };
    if (s.clip) out.clip = true;
    if (s.text !== undefined) {
      out.text = s.text;
      // (the spec states a text's colour in its font; Figma as its fill too)
      if (typeof s.font?.color === "string") out.fills = [{ type: "solid", color: s.font.color }];
      const c = out.fills?.[0];
      out.font = { ...(s.font?.family ? { family: s.font.family } : {}), ...(s.font?.weight ? { weight: s.font.weight } : {}), ...(typeof s.font?.size === "number" ? { size: s.font.size } : {}),
        ...(s.font?.lineHeight ? { lineHeight: s.font.lineHeight } : {}), ...(c && c.type === "solid" ? { color: c.color } : {}) };
    }
    const placed = s.layout === undefined;
    const kids = (s.children || []).map((c) => node(c, placed && abs && typeof c.x === "number" && typeof c.y === "number" ? { x: abs.x + c.x, y: abs.y + c.y } : null));
    if (kids.length) out.children = kids;
    return out;
  };
  const root = node(spec, at);
  return { exportedAt: "2026-11-29T00:00:00Z", screen: root.name, page: "Page 1", pageId: "0:1", nodeId: root.id, sourceFile: "Sample App", nodes: [root] };
}
const readJson = (f: string): unknown => { const v: unknown = JSON.parse(fs.readFileSync(f, "utf8")); return v; };
const walk = (n: IrNode): IrNode[] => [n, ...(n.children || []).flatMap(walk)];
interface Measured { nodes: Array<{ nodeId: string; matchedBy?: string }>; notes?: string[] }
interface Report { verdict: string; deltas?: Array<{ nodeId: string; field: string; severity: string; expected?: unknown; actual?: unknown }> }
const reportOf = (dir: string, set: string): Report | null => { const f = path.join(dir, set + ".report.json"); return fs.existsSync(f) ? readJson(f) as Report : null; };

async function e2e(): Promise<void> {
  console.log("\nend to end (chromium):");
  const probe = await bun("capture-page", ["--check", "--project", project], project);
  if (probe.status !== 0) {
    const why = (probe.stderr.split("\n")[0] ?? "").slice(0, 200);
    if (!CI) { console.log(`SKIPPED (no playwright: ${why})`); return; }
    check(`chromium is usable (CI must run this): ${why}`, false);
    return;
  }
  const cap = await bun("capture-page", ["--url", base, "--name", "orders", "--no-bind"], project);
  check(`the capture: exit 0 (${cap.stderr.slice(0, 200)})`, cap.status === 0);
  const mapFile = path.join(project, "design", "capture", "orders@1280.paths.json");
  const map = fs.existsSync(mapFile) ? readJson(mapFile) : null;
  check("…writes the page map beside the spec: the url, the viewport, the spec's shape", isPageMap(map) && map.url === base && same(map.viewport, { w: 1280, h: 800 }) && map.ready === null && map.root === null && map.spec === "design/capture/orders@1280.json");
  const rep = readJson(path.join(project, "design", "capture", "orders.capture.json")) as { widths: Array<{ pageMap?: string }> };
  check("…and the report names it", rep.widths[0]?.pageMap === "design/capture/orders@1280.paths.json");
  const spec = readJson(path.join(project, "design", "capture", "orders@1280.json")) as TreeNodeSpec;
  const exp = writtenExport(spec);
  const root = exp.nodes[0];
  if (!root) return;
  const dir = path.join(project, "design", "export", "pages", "Page 1");
  fs.mkdirSync(dir, { recursive: true });
  const expFile = path.join(dir, "orders @1280__9_1.json");
  fs.writeFileSync(expFile, JSON.stringify(exp));
  const rel = path.relative(project, expFile);

  const run = await bun("capture-page", ["--verify", rel], project);
  console.log(run.stdout.trim().split("\n").map((l) => "    | " + l).join("\n"));
  const first = reportOf(path.join(project, "design", "capture", "verify"), "orders__1280__9_1");
  check(`--verify: a page shorter than the viewport, written as the capture made it, passes: its root is the canvas, the window's height (exit ${run.status}; ${run.stderr.slice(0, 400)}; ${JSON.stringify(first?.deltas)})`, run.status === 0 && /^PASS — 'orders @1280' \(9:1\) against http/m.test(run.stdout) && /^compare: PASS/m.test(run.stdout));
  const verifyDir = path.join(project, "design", "capture", "verify");
  const measured = fs.existsSync(verifyDir) ? fs.readdirSync(verifyDir).find((f) => f.endsWith(".measured.json")) : undefined;
  const m = measured ? readJson(path.join(verifyDir, measured)) as Measured : null;
  const frames = walk(root).filter((x) => x.type === "FRAME").map((x) => x.id);
  check(`…every frame measured on its own element, matched by its tag (${JSON.stringify(m?.nodes.map((x) => [x.nodeId, x.matchedBy]))})`,
    m !== null && frames.every((id) => m.nodes.some((x) => x.nodeId === id && x.matchedBy === "tag")));
  check("…the measured file says the tags came from the page map, not the code", m !== null && (m.notes ?? []).some((x) => /paired by the capture's page map, not tagged by the code \(nothing is set on the page\)/.test(x)));

  const again = await bun("capture-page", ["--verify", rel], project);
  check(`the same export checked again (the expectation kept as it is): passes again (exit ${again.status}; ${again.stderr.slice(0, 300)})`, again.status === 0 && /^PASS — /m.test(again.stdout));

  // a page taller than the viewport: the root is <html>, by its tag
  const capTall = await bun("capture-page", ["--url", base + "tall", "--name", "tall", "--no-bind"], project);
  const tallSpec = capTall.status === 0 ? readJson(path.join(project, "design", "capture", "tall@1280.json")) as TreeNodeSpec : {};
  const tallExp = writtenExport(tallSpec, { x: 5000, y: 0 }, "8:");
  const tallFile = path.join(dir, "tall @1280__8_1.json");
  fs.writeFileSync(tallFile, JSON.stringify(tallExp));
  const tallRun = await bun("capture-page", ["--verify", path.relative(project, tallFile)], project);
  const tallMFile = path.join(project, "design", "capture", "verify", "tall__1280__8_1.measured.json");
  const tallM = fs.existsSync(tallMFile) ? readJson(tallMFile) as Measured : null;
  check(`a page taller than the viewport, with <body>'s default margin, passes: its root <html> by its tag (exit ${tallRun.status}; ${capTall.stderr.slice(0, 200)}${tallRun.stdout.slice(0, 600)}${tallRun.stderr.slice(0, 600)})`,
    tallRun.status === 0 && tallM !== null && tallM.nodes.some((x) => x.nodeId === "8:1" && x.matchedBy === "tag") && /^PASS — /m.test(tallRun.stdout));

  // a --root capture: the root is that element
  const capPart = await bun("capture-page", ["--url", base, "--root", "main", "--name", "part", "--no-bind"], project);
  const partSpec = capPart.status === 0 ? readJson(path.join(project, "design", "capture", "part@1280.json")) as TreeNodeSpec : {};
  const partFile = path.join(dir, "part @1280__7_1.json");
  fs.writeFileSync(partFile, JSON.stringify(writtenExport(partSpec, { x: 7000, y: 0 }, "7:")));
  const partRun = await bun("capture-page", ["--verify", path.relative(project, partFile)], project);
  const partMFile = path.join(project, "design", "capture", "verify", "part__1280__7_1.measured.json");
  const partM = fs.existsSync(partMFile) ? readJson(partMFile) as Measured : null;
  check(`a --root capture passes, its root the element captured, by its tag (exit ${partRun.status}; ${capPart.stderr.slice(0, 200)}${JSON.stringify(reportOf(path.join(project, "design", "capture", "verify"), "part__1280__7_1")?.deltas)})`,
    partRun.status === 0 && partM !== null && partM.nodes.some((x) => x.nodeId === "7:1" && x.matchedBy === "tag") && /^PASS — /m.test(partRun.stdout));

  // the file differs from the page: a card's fill changed after the write
  const card = walk(root).find((x) => x.type === "FRAME" && x.fills?.[0]?.type === "solid" && x.fills[0].color === "#ffffff" && x.children?.length === 1);
  if (card) card.fills = [{ type: "solid", color: "#fde68a" }];
  fs.writeFileSync(expFile, JSON.stringify(exp));
  const off = await bun("capture-page", ["--verify", rel], project);
  const reportFile = path.join(verifyDir, "orders__1280__9_1.report.json");
  const r = fs.existsSync(reportFile) ? readJson(reportFile) as Report : null;
  check(`a fill the file has and the page does not: exit 1, the delta on that layer (${JSON.stringify(r?.deltas?.slice(0, 3))})`,
    off.status === 1 && card !== undefined && r !== null && (r.deltas ?? []).some((d) => d.nodeId === card.id && d.field === "background" && d.severity === "high"));

  // a layer the designer added since: not paired, and said so
  if (card) { card.fills = [{ type: "solid", color: "#ffffff" }]; card.children?.push({ id: "9:999", type: "FRAME", name: "Extra", box: { w: 10, h: 10 } }); }
  fs.writeFileSync(expFile, JSON.stringify(exp));
  const extra = await bun("capture-page", ["--verify", rel], project);
  check(`a layer added in the file: its frame's layers not paired, named in the summary, no pass (exit ${extra.status}; ${extra.stdout.split("\n")[0] ?? ""})`,
    extra.status === 1 && /not paired: 2 layer\(s\) of the file, 1 of the capture \(they part at .*the spec has 1 layer inside, the file 2/.test(extra.stdout) && /^NOT A PASS/m.test(extra.stdout));
  // a layer the designer removed (a card's only text): the compare has no row for it — still no pass
  if (card) card.children = [];
  fs.writeFileSync(expFile, JSON.stringify(exp));
  const removed = await bun("capture-page", ["--verify", rel], project);
  check(`a layer removed in the file: no pass, said where (exit ${removed.status}; ${removed.stdout.split("\n")[0] ?? ""})`, removed.status === 1 && /the spec has 1 layer inside, the file 0/.test(removed.stdout) && /^NOT A PASS/m.test(removed.stdout));
  // The compare's report there says pass (it has no row for the layer that went), so a capture check's verify set is kept
  // out of design/verify, where a plan's verify reports are found (verify-locate.ts): it is never read as a screen's.
  const planVerify = path.join(project, "design", "verify");
  check(`a capture check writes no verify set in design/verify (plan evidence): its own is under the capture's --out (${fs.existsSync(planVerify) ? fs.readdirSync(planVerify).join(", ") : "none"})`,
    !(fs.existsSync(planVerify) && fs.readdirSync(planVerify).some((f) => f.endsWith(".report.json"))) && reportOf(path.join(project, "design", "capture", "verify"), "orders__1280__9_1") !== null);
  const vfile = path.join(project, "design", "capture", "orders@1280.verify.json");
  const vdoc = fs.existsSync(vfile) ? readJson(vfile) as { verdict?: string; compare?: { verdict?: string } } : null;
  check(`…its verdict on disk says so, beside the compare's of the paired layers (${JSON.stringify(vdoc)})`, vdoc !== null && vdoc.verdict === "fail (the file and the capture part)" && typeof vdoc.compare?.verdict === "string");

  // the screen renamed in the file, captured at a --root: --name alone cannot know its width, --name and --width find it
  const renamedPart = writtenExport(partSpec, { x: 7000, y: 0 }, "6:");
  const rp = renamedPart.nodes[0];
  if (rp) rp.name = "Orders list";
  const rpFile = path.join(dir, "Orders list__6_1.json");
  fs.writeFileSync(rpFile, JSON.stringify(renamedPart));
  const noWidth = await bun("capture-page", ["--verify", path.relative(project, rpFile), "--name", "part", "--width", "390"], project);
  const withWidth = await bun("capture-page", ["--verify", path.relative(project, rpFile), "--name", "part", "--width", "1280"], project);
  check(`a renamed --root screen: --width names the capture's width (390: no such map, exit ${noWidth.status}); --name and --width 1280 find it and pass (exit ${withWidth.status}; ${withWidth.stderr.slice(0, 200)})`,
    noWidth.status === 2 && /no page map design\/capture\/part@390\.paths\.json/.test(noWidth.stderr) && withWidth.status === 0 && /^PASS — /m.test(withWidth.stdout));

  // a page whose CSS selects on data-dt-node: tagging would change what it draws, so nothing is tagged, and said so
  const capStyled = await bun("capture-page", ["--url", base + "styled", "--name", "styled", "--no-bind"], project);
  const styledSpec = capStyled.status === 0 ? readJson(path.join(project, "design", "capture", "styled@1280.json")) as TreeNodeSpec : {};
  const styledExp = writtenExport(styledSpec, { x: 9000, y: 0 }, "5:");
  const sr = styledExp.nodes[0];
  if (sr) sr.fills = [{ type: "solid", color: "#ff0000" }];
  const styledFile = path.join(dir, "styled @1280__5_1.json");
  fs.writeFileSync(styledFile, JSON.stringify(styledExp));
  const styled = await bun("capture-page", ["--verify", path.relative(project, styledFile)], project);
  const styledR = reportOf(path.join(project, "design", "capture", "verify"), "styled__1280__5_1");
  const styledBg = styledR?.deltas?.find((d) => d.nodeId === "5:1" && d.field === "background");
  check(`a page whose CSS selects on data-dt-node is never restyled by the check: the red frame is not passed, the page measured as it draws (exit ${styled.status}; ${JSON.stringify(styledBg)})`,
    styled.status === 1 && styledBg !== undefined && styledBg.actual !== "#ff0000ff");

  // a page carrying a data-dt-node of its own that names a layer of the screen (a leftover of another build) on another
  // element: the page map's pair is the one measured, the page's attribute is not read
  const capStale = await bun("capture-page", ["--url", base + "stale", "--name", "stale", "--no-bind"], project);
  const staleSpec = capStale.status === 0 ? readJson(path.join(project, "design", "capture", "stale@1280.json")) as TreeNodeSpec : {};
  const staleFile = path.join(dir, "stale @1280__4_1.json");
  fs.writeFileSync(staleFile, JSON.stringify(writtenExport(staleSpec, { x: 11000, y: 0 }, "4:")));
  const stale = await bun("capture-page", ["--verify", path.relative(project, staleFile)], project);
  const staleMFile = path.join(project, "design", "capture", "verify", "stale__1280__4_1.measured.json");
  const staleM = fs.existsSync(staleMFile) ? readJson(staleMFile) as { nodes: Array<{ nodeId: string; matchedBy?: string; selector?: string; styles?: { tag?: string } }> } : null;
  const header = staleM?.nodes.find((x) => x.nodeId === "4:2");
  check(`a page's own tag naming a layer's id on another element is not read: that layer is measured on its own element and passes (exit ${stale.status}; ${JSON.stringify(header)})`,
    stale.status === 0 && header !== undefined && header.matchedBy === "tag" && header.styles?.tag === "header" && /header/.test(header.selector ?? "") && !/data-dt-node/.test(header.selector ?? ""));

  // the page changed since the capture (a card's path names nothing now): those layers are not looked for elsewhere
  fs.writeFileSync(expFile, JSON.stringify(writtenExport(spec)));
  const shifted = await bun("capture-page", ["--verify", rel, "--url", base + "shifted"], project);
  const shiftedM = readJson(path.join(project, "design", "capture", "verify", "orders__1280__9_1.measured.json")) as Measured & { notMeasured?: Array<{ nodeId: string; why: string }> };
  check(`the page changed since the capture: the layers whose element is gone are not measured, no pass (exit ${shifted.status}; ${shifted.stdout.split("\n")[0] ?? ""})`,
    shifted.status === 1 && /^NOT A PASS/m.test(shifted.stdout) && /whose element the page no longer has/.test(shifted.stdout) &&
    (shiftedM.notMeasured ?? []).some((x) => /names no element on the page now/.test(x.why)));

  // an <html> with a margin: the whole page's root is the canvas at the document's origin
  const capMargin = await bun("capture-page", ["--url", base + "margin", "--name", "margin", "--no-bind"], project);
  const marginSpec = capMargin.status === 0 ? readJson(path.join(project, "design", "capture", "margin@1280.json")) as TreeNodeSpec : {};
  const marginFile = path.join(dir, "margin @1280__2_1.json");
  fs.writeFileSync(marginFile, JSON.stringify(writtenExport(marginSpec, { x: 15000, y: 0 }, "2:")));
  const margin = await bun("capture-page", ["--verify", path.relative(project, marginFile)], project);
  check(`an <html> with a margin: passes, positions from the document's origin (exit ${margin.status}; ${JSON.stringify(reportOf(path.join(project, "design", "capture", "verify"), "margin__1280__2_1")?.deltas)})`,
    margin.status === 0 && /^PASS — /m.test(margin.stdout));

  // a CSS family the browser lacks: measured by the font it drew (as the capture wrote it), not the missing one
  const capFont = await bun("capture-page", ["--url", base + "font", "--name", "font", "--no-bind"], project);
  const fontSpec = capFont.status === 0 ? readJson(path.join(project, "design", "capture", "font@1280.json")) as TreeNodeSpec : {};
  const fontFile = path.join(dir, "font @1280__1_1.json");
  fs.writeFileSync(fontFile, JSON.stringify(writtenExport(fontSpec, { x: 17000, y: 0 }, "1:")));
  const fontRun = await bun("capture-page", ["--verify", path.relative(project, fontFile)], project);
  const fontM = readJson(path.join(project, "design", "capture", "verify", "font__1280__1_1.measured.json")) as Measured;
  check(`a CSS family the browser lacks: the texts are measured by the font drawn, and pass (exit ${fontRun.status}; ${JSON.stringify(reportOf(path.join(project, "design", "capture", "verify"), "font__1280__1_1")?.deltas?.slice(0, 2))})`,
    fontRun.status === 0 && (fontM.notes ?? []).some((x) => /measured by the font Chromium drew them with/.test(x)));

  // a button the browser draws itself: the file has the border it draws, the page's computed style another one
  const capButtons = await bun("capture-page", ["--url", base + "buttons", "--name", "buttons", "--no-bind"], project);
  const buttonSpec = capButtons.status === 0 ? readJson(path.join(project, "design", "capture", "buttons@1280.json")) as TreeNodeSpec : {};
  const buttonFile = path.join(dir, "buttons @1280__12_1.json");
  const buttonExp = writtenExport(buttonSpec, { x: 19000, y: 0 }, "12:");
  fs.writeFileSync(buttonFile, JSON.stringify(buttonExp));
  const buttonReport = (): Report | null => reportOf(path.join(project, "design", "capture", "verify"), "buttons__1280__12_1");
  const buttonRun = await bun("capture-page", ["--verify", path.relative(project, buttonFile)], project);
  check(`buttons the browser draws itself, one with a border of the page's: passes (exit ${buttonRun.status}; ${capButtons.stderr.slice(0, 200)}${buttonRun.stderr.slice(0, 300)}${JSON.stringify(buttonReport()?.deltas)})`,
    buttonRun.status === 0 && /^PASS — /m.test(buttonRun.stdout));
  const nodesIn = buttonExp.nodes.flatMap(walk), bare = nodesIn.find((x) => x.name === "button");
  const restyled = await bun("capture-page", ["--verify", path.relative(project, buttonFile), "--url", base + "restyled"], project);
  check(`…the page gave it a border since: a difference on that button (exit ${restyled.status}; ${JSON.stringify(buttonReport()?.deltas)})`,
    restyled.status === 1 && (buttonReport()?.deltas ?? []).some((d) => d.nodeId === bare?.id && /border/.test(d.field)));
  const sameValues = await bun("capture-page", ["--verify", path.relative(project, buttonFile), "--url", base + "same-values"], project);
  check(`…one with the values the default border computes to: a difference as well (exit ${sameValues.status}; ${JSON.stringify(buttonReport()?.deltas?.map((d) => [d.nodeId, d.field]))})`,
    sameValues.status === 1 && (buttonReport()?.deltas ?? []).some((d) => d.nodeId === bare?.id && /border/.test(d.field)));
  if (bare) bare.strokes = { colors: ["#00ff00"], align: "inside", weight: 5 };
  fs.writeFileSync(buttonFile, JSON.stringify(buttonExp));
  const recoloured = await bun("capture-page", ["--verify", path.relative(project, buttonFile)], project);
  check(`…its border changed in the file: a difference too (exit ${recoloured.status}; ${JSON.stringify(buttonReport()?.deltas)})`,
    recoloured.status === 1 && (buttonReport()?.deltas ?? []).some((d) => d.nodeId === bare?.id && /border/.test(d.field)));

  // --project through a symlink (the MCP server names the export by its real path: /tmp is /private/tmp on macOS) — a
  // POSIX case; a Windows directory link is not what the server resolves, so it is not run there
  if (process.platform !== "win32") {
    const linkProj = path.join(tmp, "project-link");
    fs.symlinkSync(project, linkProj, "dir");
    const viaLink = await bun("capture-page", ["--verify", fs.realpathSync(path.join(project, rel)), "--project", linkProj], tmp);
    check(`--project through a symlink, the export by its real path: checked (exit ${viaLink.status}; ${viaLink.stderr.split("\n")[0] ?? ""})`, viaLink.status !== 2 && /^(PASS|NOT A PASS) — /m.test(viaLink.stdout));
    fs.unlinkSync(linkProj);
  }

  // --root html: the element captured, measured as the element (no canvas): an explicitly sized <html> passes
  const capHtml = await bun("capture-page", ["--url", base + "sized", "--root", "html", "--name", "sized", "--no-bind"], project);
  const sizedSpec = capHtml.status === 0 ? readJson(path.join(project, "design", "capture", "sized@1280.json")) as TreeNodeSpec : {};
  const sizedFile = path.join(dir, "sized @1280__3_1.json");
  fs.writeFileSync(sizedFile, JSON.stringify(writtenExport(sizedSpec, { x: 13000, y: 0 }, "3:")));
  const sized = await bun("capture-page", ["--verify", path.relative(project, sizedFile)], project);
  check(`--root html on a sized <html>: measured as that element, passes (exit ${sized.status}; ${capHtml.stderr.slice(0, 200)}${JSON.stringify(reportOf(path.join(project, "design", "capture", "verify"), "sized__1280__3_1")?.deltas)})`,
    sized.status === 0 && sizedSpec.box?.h === 300);
}

void (async () => {
  try {
    await e2e();
  } catch (e) {
    check(`the end-to-end half ran to the end (${e instanceof Error ? e.stack ?? e.message : String(e)})`, false);
  } finally {
    void server.stop(true);
    fs.unlinkSync(path.join(project, "node_modules"));
    fs.rmSync(tmp, { recursive: true, force: true });
    report();
  }
})();

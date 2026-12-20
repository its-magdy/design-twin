// Offline tests for design-to-code/flow-map.ts: the screen-flow graph of an export on disk.
// Invented screens; the export is written by bridge/src/pages-layout.ts buildPageLayout, as write-out.ts lands a page walk.
//   bun test/flow-map.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { cliRunner } from "./cli-runner.ts";
import { must, node } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { buildPageLayout } from "../bridge/src/pages-layout.ts";
import { readExportIndex } from "../bridge/src/export-reader.ts";
import type { LayersDoc, Reaction } from "../bridge/src/doc-types.ts";
import { flowMap, flowMarkdown, main as flowMapMain } from "../design-to-code/flow-map.ts";
import type { FlowMap } from "../design-to-code/flow-map.ts";
import { isJsonObject } from "../design-to-code/types.ts";

const CLI = path.join(import.meta.dirname, "..", "design-to-code", "flow-map.ts");
const fm = cliRunner(CLI, flowMapMain);
const put = (file: string, body: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(body, null, 2) + "\n");
};
const PAGE = { page: "App", pageId: "1:1" };
const click = (...actions: NonNullable<Reaction["actions"]>): Reaction[] => [{ trigger: "on_click", actions }];
const go = (navigation: string, destinationId: string, destination?: string) => ({ type: "node", navigation, destinationId, ...(destination ? { destination } : {}) });
const frame = (id: string, name: string, children: NodeInput[], reactions?: Reaction[]): NodeInput => ({ id, type: "FRAME", name, ...(reactions ? { reactions } : {}), children });

// Home → Details (navigate), Home opens Sheet (overlay), a HIDDEN Promo on Home → Settings, Home's tabs change_to and
// scroll_to (inside the screen). Details: back + a CONDITIONAL save → Settings or a url. Settings → Help (never
// exported) + a url + a `__proto__` destination id. Sheet: close. Orphan: nothing at all.
const screens: NodeInput[] = [
  frame("10:1", "Home", [
    { id: "10:11", type: "INSTANCE", name: "Open", reactions: click({ ...go("navigate", "10:2", "Details"), transition: { type: "smart_animate", duration: 0.3 } }) },
    { id: "10:12", type: "INSTANCE", name: "More", reactions: click(go("overlay", "10:5", "Sheet")) },
    { id: "10:13", type: "FRAME", name: "Promo", hidden: true, reactions: [{ trigger: "after_timeout", timeout: 2, actions: [go("navigate", "10:3", "Settings")] }] },
    { id: "10:14", type: "INSTANCE", name: "Tabs", reactions: click(go("change_to", "10:99", "Tab=Second"), go("scroll_to", "10:15", "Footer")) },
    { id: "10:15", type: "FRAME", name: "Footer" },
  ]),
  frame("10:2", "Details", [
    { id: "10:21", type: "INSTANCE", name: "Back", reactions: click({ type: "back" }) },
    { id: "10:22", type: "INSTANCE", name: "Save", reactions: click({ type: "conditional", conditionalBlocks: [
      { condition: { token: "Form/valid" }, actions: [go("navigate", "10:3", "Settings")] },
      { actions: [{ type: "url", url: "https://example.com/help" }] },
    ] }) },
  ]),
  frame("10:3", "Settings", [
    { id: "10:31", type: "INSTANCE", name: "Help", reactions: click(go("navigate", "99:1", "Help")) },
    { id: "10:32", type: "TEXT", name: "Terms", text: "Terms", reactions: click({ type: "url", url: "https://example.com/terms" }) },
    { id: "10:33", type: "INSTANCE", name: "Odd", reactions: click(go("navigate", "__proto__")) },
  ]),
  frame("10:4", "Orphan", [{ id: "10:41", type: "TEXT", name: "Note", text: "Nothing leads here" }]),
  frame("10:5", "Sheet", [{ id: "10:51", type: "INSTANCE", name: "Dismiss", reactions: click({ type: "close" }) }]),
];

function writeExport(root: string, extra: Partial<LayersDoc>, of: NodeInput[] = screens, page: { page: string; pageId: string } = PAGE): void {
  const doc: LayersDoc = {
    ...extra,
    layers: of.map((s) => ({ name: String(s.name), id: s.id, ...page, tree: node(s) })),
    index: of.map((s) => ({ name: String(s.name), id: s.id, type: s.type, ...page })),
  };
  const built = buildPageLayout(doc, "/");
  for (const f of [...built.layerFiles, ...built.indexFiles]) put(path.join(root, f.path), f.data);
  put(path.join(root, built.rootIndex), built.meta);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-"));
writeExport(root, { scope: "page", page: "App", flows: [{ ...PAGE, nodeId: "10:1", name: "Main" }, { ...PAGE, nodeId: "77:1", name: "Gone" }] });
const m = flowMap(root);
const screen = (id: string) => must(m.screens.find((s) => s.id === id), `screen ${id}`);

check("[flow-map] entry points are the index's flows, each marked exported or not",
  JSON.stringify(m.entryPoints) === JSON.stringify([{ flow: "Main", nodeId: "10:1", page: "App", pageId: "1:1", exported: true }, { flow: "Gone", nodeId: "77:1", page: "App", pageId: "1:1", exported: false }]));
check("[flow-map] a screen carries its page's id beside the (not unique) page name", screen("10:1").page === "App" && screen("10:1").pageId === "1:1");
check("[flow-map] a flow start is marked on its screen", JSON.stringify(screen("10:1").flowStarts) === JSON.stringify(["Main"]));
const home = screen("10:1");
check("[flow-map] Home's outbound edges: navigate, overlay, and the hidden layer's timed navigate — change_to/scroll_to are not edges",
  JSON.stringify(home.outbound.map((l) => [l.layer, l.trigger, l.navigation, l.to, l.toName, l.exported, l.hidden ?? false])) === JSON.stringify([
    ["Open", "on_click", "navigate", "10:2", "Details", true, false],
    ["More", "on_click", "overlay", "10:5", "Sheet", true, false],
    ["Promo", "after_timeout", "navigate", "10:3", "Settings", true, true],
  ]));
check("[flow-map] an edge carries the source layer id", home.outbound[0]?.layerId === "10:11");
check("[flow-map] overlays per screen", JSON.stringify(home.overlays) === JSON.stringify(["10:5"]) && screen("10:2").overlays.length === 0);
const details = screen("10:2");
check("[flow-map] a CONDITIONAL block's navigate is an edge, flagged conditional; its url is listed; back is counted, not an edge",
  details.outbound.length === 1 && details.outbound[0]?.to === "10:3" && details.outbound[0].conditional === true
  && JSON.stringify(details.urls) === JSON.stringify(["https://example.com/help"]) && details.back === 1);
check("[flow-map] inbound edges name the source screen and layer",
  JSON.stringify(screen("10:3").inbound.map((i) => [i.fromName, i.layer, i.navigation, i.conditional ?? false, i.hidden ?? false])) === JSON.stringify([["Home", "Promo", "navigate", false, true], ["Details", "Save", "navigate", true, false]]));
check("[flow-map] close is counted on the overlay", screen("10:5").close === 1 && screen("10:5").inbound[0]?.navigation === "overlay");
check("[flow-map] a destination nobody exported is a node (exported:false) and in notExported with who leads there",
  screen("99:1").exported === false && screen("99:1").name === "Help" && screen("99:1").file === undefined
  && JSON.stringify(m.notExported.find((n) => n.id === "99:1")) === JSON.stringify({ id: "99:1", name: "Help", referencedBy: ["10:3"] }));
check("[flow-map] a `__proto__` destination id is data, not a prototype key", m.notExported.some((n) => n.id === "__proto__" && n.name === undefined));
check("[flow-map] unreached: the exported screen no flow reaches (Settings is reached through the hidden and conditional edges)",
  JSON.stringify(m.unreached) === JSON.stringify(["10:4"]));
check("[flow-map] dead ends: an exported screen with no edge, back, close or url (the overlay with only close is not one)", JSON.stringify(m.deadEnds) === JSON.stringify(["10:4"]));
check("[flow-map] the summary counts", JSON.stringify(m.summary) === JSON.stringify({ screens: 8, exported: 5, edges: 6, overlays: 1, notExported: 2, unreached: 1, deadEnds: 1 }));
check("[flow-map] each exported screen carries its file, relative to the export root", typeof home.file === "string" && fs.existsSync(path.join(root, home.file)) && m.warnings.length === 0);

const md = flowMarkdown(m);
check("[flow-map --md] a mermaid flowchart: overlays dotted, a not-exported destination rounded",
  /```mermaid\nflowchart LR/.test(md) && /s1 -\.->\|overlay\| s5/.test(md) && /s1 -->\|navigate\| s2/.test(md) && /\(\["Help \(not exported\)"\]\)/.test(md));
check("[flow-map --md] lists flow starts, overlays, unexported destinations, unreached and dead ends",
  /## Flow starts\n\n- Main → Home \(10:1\)\n- Gone → Gone \(77:1\) — NOT exported/.test(md) && /Home \(10:1\) opens Sheet \(10:5\)/.test(md)
  && /- Help \(99:1\) — from Settings \(10:3\)/.test(md) && /## Exported screens no flow reaches\n\n- Orphan \(10:4\)/.test(md));

// The CLI
const isFlowMap = (x: unknown): x is FlowMap => isJsonObject(x) && Array.isArray(x.screens) && isJsonObject(x.summary);
const r = fm([root]);
const printed: unknown = r.status === 0 ? JSON.parse(r.stdout) as unknown : null;
check("[flow-map cli] prints the JSON graph (exit 0)", isFlowMap(printed) && printed.summary.edges === 6 && r.stderr === "");
const rmd = fm([root, "--md"]);
check("[flow-map cli] --md prints the markdown", rmd.status === 0 && rmd.stdout.startsWith("# Screen flow"));
const fromEnv = fm([], { env: { ...process.env, FIGMA_EXPORT_DIR: root } });
check("[flow-map cli] with no directory, the export is FIGMA_EXPORT_DIR's", fromEnv.status === 0 && /"edges": 6/.test(fromEnv.stdout));
const empty = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-empty-"));
const none = fm([empty]);
check("[flow-map cli] a directory with no export index is an error (exit 1)", none.status === 1 && /no pages\/index\.json/.test(none.stderr) && none.stdout === "");
const bad = fm([root, "--nope"]);
check("[flow-map cli] an unknown flag is a usage error (exit 2)", bad.status === 2 && /unknown flag --nope/.test(bad.stderr));

// No flows: nothing is "unreached" (there is no start), and the warning says why.
const noFlows = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-noflows-"));
writeExport(noFlows, { scope: "page", page: "App" });
const nf = flowMap(noFlows);
check("[flow-map] without flows: unreached is empty, entryPoints empty, and a warning explains it",
  nf.unreached.length === 0 && nf.entryPoints.length === 0 && nf.warnings.length === 1 && /no prototype flows/.test(nf.warnings[0] ?? ""));
const nfCli = fm([noFlows]);
check("[flow-map cli] that warning goes to stderr, the JSON still to stdout (exit 0)", nfCli.status === 0 && /^warn {3}the export carries no prototype flows/m.test(nfCli.stderr) && /"screens"/.test(nfCli.stdout));

// An unreadable screen file: its reactions are missing, and a warning says so.
fs.writeFileSync(path.join(root, must(screen("10:2").file, "Details file")), "{ not json");
const broken = flowMap(root);
check("[flow-map] an unreadable screen file is a warning naming it; the rest still maps",
  broken.warnings.length === 1 && broken.warnings[0]?.includes("Details") === true && broken.summary.edges === 5);

// A SECTION holds screens: a walk files the section as ONE layer, but each frame directly inside it (nested sections
// included) is a screen of its own — a link between two of them is an edge, not a self-loop on the section. A loose
// text in a section is no screen. A link to a node NESTED inside a screen (here a frame inside a section's frame) is
// exported and joins at the screen that holds it (`inScreen`). Live: Figma refuses a navigate to a frame nested in a
// frame ("Reaction at index 0 was invalid"), so a screen's own nested frames are rarely targets — but the data allows it.
const nested = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-nested-"));
writeExport(nested, { scope: "page", page: "App", flows: [{ ...PAGE, nodeId: "20:2", name: "Start" }] }, [
  frame("20:2", "Post", [
    { id: "20:21", type: "INSTANCE", name: "Reply", reactions: click(go("navigate", "20:11", "Comments")) },
    { id: "20:22", type: "INSTANCE", name: "Quote", reactions: click(go("navigate", "20:121", "Box")) },
  ]),
  { id: "20:1", type: "SECTION", name: "Feed", children: [
    frame("20:11", "Comments", [{ id: "20:111", type: "INSTANCE", name: "Next", reactions: click(go("navigate", "20:12", "Thread")) }]),
    { id: "20:13", type: "TEXT", name: "Note", text: "Draft" },
    { id: "20:3", type: "SECTION", name: "Inner", children: [frame("20:12", "Thread", [{ id: "20:121", type: "FRAME", name: "Box" }])] },
  ] },
]);
const nm = flowMap(nested);
const nscreen = (id: string) => must(nm.screens.find((s) => s.id === id), `screen ${id}`);
check("[flow-map] a section's frames are screens (nested sections too); the section and a loose text in it are not",
  JSON.stringify(nm.screens.map((s) => s.id)) === JSON.stringify(["20:2", "20:11", "20:12"]) && nm.summary.screens === 3);
check("[flow-map] a screen inside a section carries the section's file and page",
  nscreen("20:12").file === "pages/App/Feed__20_1.json" && nscreen("20:12").pageId === "1:1" && nscreen("20:12").exported);
const [reply, quote] = nscreen("20:2").outbound;
check("[flow-map] a link to a frame in a section is an exported edge to that screen (no inScreen)",
  reply?.to === "20:11" && reply.exported === true && reply.inScreen === undefined && nm.notExported.length === 0);
check("[flow-map] a link between two frames of a section is an edge between them",
  JSON.stringify(nscreen("20:11").outbound.map((l) => [l.to, l.exported, l.inScreen ?? null])) === JSON.stringify([["20:12", true, null]]));
check("[flow-map] a nested destination is exported, with the screen that holds it (inScreen)",
  quote?.to === "20:121" && quote.exported === true && quote.inScreen === "20:12");
check("[flow-map] the holding screen gets the inbound edges; no node is made for the nested frame; all are reached",
  nscreen("20:12").inbound.map((i) => i.from).join() === "20:2,20:11" && !nm.screens.some((s) => s.id === "20:121")
  && nm.unreached.length === 0 && JSON.stringify(nm.deadEnds) === JSON.stringify(["20:12"]));
check("[flow-map --md] mermaid edges join the section's screens, and the nested link at its holding screen",
  /s1 -->\|navigate\| s2/.test(flowMarkdown(nm)) && /s1 -->\|navigate\| s3/.test(flowMarkdown(nm)) && /s2 -->\|navigate\| s3/.test(flowMarkdown(nm)));

// A component set and a component sitting beside the screens on the walked page: listed, never called unreached or a
// dead end (they are not screens). A plain frame nothing reaches still is.
const parts = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-parts-"));
writeExport(parts, { scope: "page", page: "App", flows: [{ ...PAGE, nodeId: "30:1", name: "Main" }] }, [
  frame("30:1", "Start", [{ id: "30:11", type: "INSTANCE", name: "Next", reactions: click(go("navigate", "30:2", "End")) }]),
  frame("30:2", "End", [{ id: "30:21", type: "INSTANCE", name: "Back", reactions: click({ type: "back" }) }]),
  { id: "30:3", type: "COMPONENT_SET", name: "Chip", children: [{ id: "30:31", type: "COMPONENT", name: "State=Rest" }] },
  { id: "30:4", type: "COMPONENT", name: "Icon" },
  frame("30:5", "Lost", []),
  { id: "30:6", type: "TEXT", name: "Caption", text: "Notes for the team" },
]);
const pm = flowMap(parts);
check("[flow-map] a component set / component / loose text on the page is listed but never unreached or a dead end; a lost frame is both",
  pm.screens.some((s) => s.id === "30:3") && pm.screens.some((s) => s.id === "30:4") && pm.screens.some((s) => s.id === "30:6")
  && JSON.stringify(pm.unreached) === JSON.stringify(["30:5"]) && JSON.stringify(pm.deadEnds) === JSON.stringify(["30:5"]));

// A frame inside a section, pulled again on its own later: its own row is the fresh copy. The section's older copy of
// it neither overrides it nor adds its stale link — in either row order.
const fresh = frame("60:11", "Comments", [{ id: "60:111", type: "INSTANCE", name: "Go", reactions: click(go("navigate", "60:2", "Post")) }]);
const stale = frame("60:11", "Comments", [{ id: "60:111", type: "INSTANCE", name: "Go", reactions: click(go("navigate", "88:1", "Old")) }]);
const sectionWithStale: NodeInput = { id: "60:1", type: "SECTION", name: "Feed", children: [stale] };
const post = frame("60:2", "Post", [{ id: "60:21", type: "INSTANCE", name: "Back", reactions: click({ type: "back" }) }]);
const freshFlows = { scope: "page" as const, page: "App", flows: [{ ...PAGE, nodeId: "60:11", name: "Main" }] };
const shadowOk = (sm: FlowMap): boolean => {
  const c = sm.screens.filter((s) => s.id === "60:11");
  return c.length === 1 && JSON.stringify(c[0]?.outbound.map((l) => l.to)) === JSON.stringify(["60:2"]) && sm.notExported.length === 0 && sm.summary.edges === 1;
};
const shadowA = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-shadowA-"));
writeExport(shadowA, freshFlows, [sectionWithStale, fresh, post]);
const shadowB = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-shadowB-"));
writeExport(shadowB, freshFlows, [fresh, sectionWithStale, post]);
check("[flow-map] a section frame with its own (fresher) row is read from that row only — section row first", shadowOk(flowMap(shadowA)));
check("[flow-map] a section frame with its own (fresher) row is read from that row only — frame row first", shadowOk(flowMap(shadowB)));

// A section whose file cannot be read: a warning, and no screen made up for it (so no false dead end).
const lostSection = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-lostsection-"));
writeExport(lostSection, { scope: "page", page: "App" }, [{ id: "70:1", type: "SECTION", name: "Feed", children: [frame("70:11", "A", [])] }, frame("70:2", "B", [])]);
fs.rmSync(path.join(lostSection, "pages", "App", "Feed__70_1.json"));
const lsm = flowMap(lostSection);
check("[flow-map] an unreadable section is a warning, not a screen or a dead end",
  !lsm.screens.some((s) => s.id === "70:1") && !lsm.deadEnds.includes("70:1") && lsm.warnings.some((w) => w.includes("Feed__70_1.json")));

// A screen whose index row's file leads outside the export: a warning naming it, not a silent dead end.
const indexFile = path.join(nested, "pages", "index.json");
const ix = JSON.parse(fs.readFileSync(indexFile, "utf8")) as { layers: Array<{ id: string; file: string }> };
for (const l of ix.layers) if (l.id === "20:2") l.file = "../outside.json";
fs.writeFileSync(indexFile, JSON.stringify(ix));
const escaped = flowMap(nested);
check("[flow-map] an index row whose file does not resolve is a warning naming the screen; its reactions are missing (the section's link stays)",
  escaped.warnings.length === 1 && /screen 'Post' \(20:2\)/.test(escaped.warnings[0] ?? "") && /does not resolve inside the export/.test(escaped.warnings[0] ?? "") && escaped.summary.edges === 1
  && escaped.screens.some((s) => s.id === "20:2" && s.exported && !s.outbound.length));

// Two page walks in a row (--page Home, then --page Settings): the second REPLACES the root index, flows and all. Each
// page index keeps its own page's flows, so both walks' flow starts are known and nothing is falsely unreached.
const HOME = { page: "Home", pageId: "2:1" }, PREFS = { page: "Settings", pageId: "3:1" };
const homeScreens = [frame("30:1", "Start", [{ id: "30:11", type: "INSTANCE", name: "Go", reactions: click(go("navigate", "30:2", "Next")) }]), frame("30:2", "Next", [{ id: "30:21", type: "INSTANCE", name: "Back", reactions: click({ type: "back" }) }])];
const prefsScreens = [frame("40:1", "Prefs", [{ id: "40:11", type: "INSTANCE", name: "Done", reactions: click({ type: "back" }) }])];
const twoWalks = (dir: string): void => {
  writeExport(dir, { scope: "page", page: "Home", flows: [{ ...HOME, nodeId: "30:1", name: "Main" }] }, homeScreens, HOME);
  writeExport(dir, { scope: "page", page: "Settings", flows: [{ ...PREFS, nodeId: "40:1", name: "PrefsFlow" }] }, prefsScreens, PREFS);
};
const walks = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-walks-"));
twoWalks(walks);
const homeIndex = JSON.parse(fs.readFileSync(path.join(walks, "pages", "Home", "index.json"), "utf8")) as { flows?: unknown };
check("[pages-layout] a walk writes each page's own flow starts into its page index",
  JSON.stringify(homeIndex.flows) === JSON.stringify([{ ...HOME, nodeId: "30:1", name: "Main" }]));
const wm = flowMap(walks);
check("[flow-map] after two page walks, both walks' flow starts are entry points (the root's first)",
  JSON.stringify(wm.entryPoints.map((e) => [e.flow, e.nodeId, e.pageId])) === JSON.stringify([["PrefsFlow", "40:1", "3:1"], ["Main", "30:1", "2:1"]]));
check("[flow-map] after two page walks, nothing is falsely unreached and nothing warns",
  wm.unreached.length === 0 && wm.warnings.length === 0 && wm.summary.exported === 3);

// The same two walks by a writer from before page indexes kept flows: the first walk's flows are gone. Its page is
// named in a warning and its screens are left out of `unreached` — never reported unreached from a partial list.
const stripFlows = (dir: string): void => {
  for (const d of fs.readdirSync(path.join(dir, "pages"))) {
    const f = path.join(dir, "pages", d, "index.json");
    if (!fs.existsSync(f)) continue;
    const doc = JSON.parse(fs.readFileSync(f, "utf8")) as Record<string, unknown>;
    delete doc.flows;
    fs.writeFileSync(f, JSON.stringify(doc));
  }
};
const legacy = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-legacy-"));
writeExport(legacy, { scope: "page", page: "Home", flows: [{ ...HOME, nodeId: "30:1", name: "Main" }] }, homeScreens, HOME);
stripFlows(legacy);
writeExport(legacy, { scope: "page", page: "Settings", flows: [{ ...PREFS, nodeId: "40:1", name: "PrefsFlow" }] }, prefsScreens, PREFS);
stripFlows(legacy);
const lm = flowMap(legacy);
check("[flow-map] an earlier walk's lost flows: its screens are not unreached, and a warning names the page by name and id",
  lm.unreached.length === 0 && lm.entryPoints.map((e) => e.flow).join() === "PrefsFlow" && lm.warnings.length === 1
  && /page\(s\) 'Home' \(2:1\) are not in the export/.test(lm.warnings[0] ?? ""));
const lix = readExportIndex(legacy);
check("[export-reader] flowsKnown / flowsUnknownPages: the root's pages are known, the earlier walk's page is not",
  JSON.stringify(lix.flowsUnknownPages) === JSON.stringify([HOME]) && lix.rows.filter((r) => lix.flowsKnown(r)).map((r) => r.id).join() === "40:1");
// One walk by that older writer: the root's own pages' flows are known from the root, as before.
const oneLegacy = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-legacy1-"));
writeExport(oneLegacy, { scope: "page", page: "App", flows: [{ ...PAGE, nodeId: "10:1", name: "Main" }] });
stripFlows(oneLegacy);
const om = flowMap(oneLegacy);
check("[flow-map] a single walk from before page indexes kept flows still maps reachability from the root's flows",
  JSON.stringify(om.unreached) === JSON.stringify(["10:4"]) && om.warnings.length === 0);
// Then a single-screen pull on ANOTHER page: the merge adds that page to pageDirs (and its row) but keeps the root's walk
// fields, and the page index it writes has no flows. That page was never walked: its flows are unknown, not "none".
const OTHER = { page: "Other", pageId: "5:1" };
const otherTmp = fs.mkdtempSync(path.join(os.tmpdir(), "flow-map-other-"));
writeExport(otherTmp, { scope: "page", page: "Other" }, [frame("50:1", "Lone", [])], OTHER);
stripFlows(otherTmp);
fs.cpSync(path.join(otherTmp, "pages", "Other"), path.join(oneLegacy, "pages", "Other"), { recursive: true });
const otherRoot = JSON.parse(fs.readFileSync(path.join(otherTmp, "pages", "index.json"), "utf8")) as { pageDirs: unknown[]; layers: unknown[] };
const legacyRootFile = path.join(oneLegacy, "pages", "index.json");
const legacyRoot = JSON.parse(fs.readFileSync(legacyRootFile, "utf8")) as { pageDirs: unknown[]; layers: unknown[] };
legacyRoot.pageDirs.push(...otherRoot.pageDirs);
legacyRoot.layers.push(...otherRoot.layers);
fs.writeFileSync(legacyRootFile, JSON.stringify(legacyRoot));
const mixed = flowMap(oneLegacy);
check("[flow-map] legacy walk + a single pull on another page: that page's screen is not unreached, and a warning names it",
  JSON.stringify(mixed.unreached) === JSON.stringify(["10:4"]) && mixed.warnings.length === 1 && /page\(s\) 'Other' \(5:1\)/.test(mixed.warnings[0] ?? ""));

for (const d of [root, empty, noFlows, nested, parts, walks, legacy, oneLegacy, otherTmp, shadowA, shadowB, lostSection]) fs.rmSync(d, { recursive: true, force: true });
report();

// [UNREADABLE] a layer Figma throws on costs itself, never the pull (serialize.ts serialize / stubOf / componentPropertiesOf).
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import type { FakeNode } from "../fake-figma.ts";
import { cancelClick, ABANDONED, settle, type Case } from "./helpers.ts";
import { world } from "./scene.ts";

const SET_ERROR = "in get_componentProperties: Component set for node has existing errors";
const png = async (): Promise<Uint8Array> => new Uint8Array([137, 80, 78, 71]);
const text = (id: string, characters: string): FakeNode => ({ type: "TEXT", name: "Label " + id, id, visible: true, characters, width: 30, height: 10,
  fontName: { family: "Inter", style: "Regular" }, fontSize: 12, fills: [], getStyledTextSegments: () => [] });
const frame = (id: string, name: string, children: FakeNode[]): FakeNode => ({ type: "FRAME", name, id, visible: true, width: 100, height: 50, layoutMode: "NONE", exportAsync: png, children });
/** `node` with a getter that throws for each of `keys` (as Figma's do), `run` called first. */
function throwing(node: FakeNode, keys: readonly string[], message: string, run?: () => void): FakeNode {
  for (const k of keys) Object.defineProperty(node, k, { enumerable: true, configurable: true, get() { if (run) run(); throw new Error(message); } });
  return node;
}
/** An instance of a component set with errors: its own properties throw, its children read fine. */
const brokenInstance = (id: string, name: string): FakeNode => throwing({ type: "INSTANCE", name, id, visible: true, width: 40, height: 20, layoutMode: "NONE",
  getMainComponentAsync: async () => ({ id: "cv:1", name: "State=On", key: "cvkey", parent: { type: "COMPONENT_SET", id: "cs:1", name: "Chip", key: "cskey" } }),
  children: [text(id + ";1", "Chip label")] }, ["componentProperties"], SET_ERROR);
const pageOf = (children: FakeNode[]) => ({ id: "p:un", name: "Screens", selection: [], children, loadAsync: async () => {}, findAllWithCriteria: () => [] });
const has = (warnings: readonly string[], ...parts: string[]): boolean => warnings.some((w) => parts.every((p) => w.includes(p)));

export const cases: Case[] = [{
  name: "[UNREADABLE] an instance of a broken component set exports without props, and the rest of the pull succeeds",
  async run() {
    const { api, scene, figma, send } = world();
    scene.nodes["un:1"] = frame("un:1", "Screen", [text("un:2", "Before"), brokenInstance("un:3", "Status Chip"), text("un:4", "After")]);
    // pre-change: fails — the whole read rejects with Figma's error, which names no layer.
    const got = await settle(api.collectNode("un:1", { css: false }));
    ok(`collectNode resolves (threw: ${got.err?.message ?? "nothing"})`, got.err === null);
    const doc = must(got.v, "the node read").screen, kids = must(doc.nodes[0]?.children, "the screen's children");
    const chip = must(kids.find((k) => k.id === "un:3"), "the instance");
    ok("the instance is kept, with no `props` and `propsUnreadable: true`", chip.props === undefined && chip.propsUnreadable === true && chip.unreadable === undefined);
    ok("…its component and its children read as usual", chip.mainComponent?.setName === "Chip" && chip.children?.[0]?.text === "Chip label");
    ok("…and so do its siblings", kids.map((k) => k.id).join() === "un:2,un:3,un:4" && kids[2]?.text === "After");
    ok("one warning gives its name, its id and Figma's error", has(doc.manifest.warnings, "Status Chip (un:3)", "Component set for node has existing errors"));
    ok("a missing `props` is no stub: the manifest counts none", doc.manifest.unreadable === 0 && doc.manifest.skipped === 0);

    // the page walk, through the same message a CLI or MCP pull sends
    figma.root.children = [pageOf([must(scene.nodes["un:1"], "un:1"), frame("un:9", "Other", [])])];
    const posted = await send({ type: "bridge", id: "un-req", cmd: "exportFull", args: { allPages: true, css: false } });
    const reply = must(posted.find((m) => m.type === "bridge-result"), "the bridge's reply");
    ok(`a page pull over the bridge succeeds too (${String(reply.error ?? "ok")})`, reply.ok === true);
    const full = await api.collectFull({ allPages: true, css: false });
    ok("…with every frame, and the instance named", full.layersDoc.layers.length === 2 && has(full.layersDoc.manifest.warnings, "Status Chip (un:3)"));
  },
}, {
  name: "[UNREADABLE] any other failure on one layer leaves a marked stub there",
  async run() {
    const { api, scene } = world();
    const bad = throwing({ ...frame("un:13", "Broken Card", [text("un:14", "Inside")]), visible: false }, ["fills"], "boom in fills");
    // Figma throws on every property of a node removed during the walk but its id
    const gone = throwing({ id: "un:15" }, ["type", "name", "visible"], "The node with id un:15 does not exist");
    scene.nodes["un:11"] = frame("un:11", "Screen", [text("un:12", "Before"), bad, gone, text("un:16", "After")]);
    const { screen } = await api.collectNode("un:11", { css: false });
    const kids = must(screen.nodes[0]?.children, "the screen's children");
    ok("the stub keeps its place among its siblings", kids.map((k) => k.id).join() === "un:12,un:13,un:15,un:16");
    // exact: a field read before the failure would pass for the whole truth
    ok(`…and holds only what it is, that it is hidden, and why it is empty (${JSON.stringify(kids[1])})`,
      JSON.stringify(kids[1]) === '{"type":"FRAME","name":"Broken Card","id":"un:13","unreadable":"boom in fills","hidden":true}');
    ok("a removed layer is a stub with the id it still has", kids[2]?.id === "un:15" && kids[2].unreadable === "The node with id un:15 does not exist");
    ok("the manifest counts both, as `unreadable` and in `skipped`", screen.manifest.unreadable === 2 && screen.manifest.skipped === 2 && screen.manifest.truncated === 0);
    ok("…and names both", has(screen.manifest.warnings, "Broken Card (un:13): boom in fills", "(un:15)"));
  },
}, {
  name: "[UNREADABLE] optional reads (propRefs, overrides, a root's modes) cost only themselves",
  async run() {
    const { api, scene } = world();
    const label = throwing(text("un:22", "Label"), ["componentPropertyReferences"], "refs unreadable");
    const inst = throwing({ ...frame("un:23", "Row", [text("un:24", "Cell")]), type: "INSTANCE", componentProperties: { Size: { type: "VARIANT", value: "L" } }, getMainComponentAsync: async () => null },
      ["overrides"], "overrides unreadable");
    scene.nodes["un:21"] = throwing(frame("un:21", "Screen", [label, inst]), ["resolvedVariableModes"], "modes unreadable");
    const { screen } = await api.collectNode("un:21", { css: false });
    const kids = must(screen.nodes[0]?.children, "the screen's children");
    ok("the layers are whole", screen.manifest.unreadable === 0 && kids[0]?.text === "Label" && kids[1]?.props?.Size === "L" && kids[1].children?.[0]?.text === "Cell");
    ok("…and each read that failed is warned with its layer", has(screen.manifest.warnings, "`propRefs`", "(un:22)") && has(screen.manifest.warnings, "`overrides`", "Row (un:23)")
      && has(screen.manifest.warnings, "`resolvedModes`", "Screen (un:21)"));
  },
}, {
  name: "[UNREADABLE] a cancel is rethrown from any depth, never kept as a stub",
  async run() {
    const w = world();
    const { api, scene, figma, posted } = w;
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
    // the read that fails is the one during which the cancel lands: both reasons to throw at once, the cancel wins
    const trap = (msg: () => unknown): FakeNode => frame("un:31", "Screen", [frame("un:32", "Outer", [throwing(frame("un:33", "Inner", []), ["fills"], "boom", () => { void handler(msg()); }), text("un:34", "Next")])]);
    scene.nodes["un:31"] = trap(() => cancelClick(posted));
    const designer = await settle(api.serializeRun(() => api.collectNode("un:31", { css: false }), { source: "bridge", label: "un-a", requestId: "un-a" }));
    ok(`the designer's Cancel fails the read (${designer.err?.message ?? "it resolved"})`, designer.v === null && designer.err?.message === "export cancelled by the designer in Figma");
    scene.nodes["un:31"] = trap(() => ({ type: "cancel", id: "un-b" }));
    const abandoned = await settle(api.serializeRun(() => api.collectNode("un:31", { css: false }), { source: "bridge", label: "un-b", requestId: "un-b" }));
    ok("…and so does the bridge giving up", abandoned.v === null && abandoned.err?.message === ABANDONED);
    // and with nothing else failing: checkCancelled's own throw, two levels down
    const quiet = frame("un:41", "Screen", [frame("un:42", "Outer", [text("un:43", "a"), text("un:44", "b")])]);
    const first = must(must(quiet.children as FakeNode[] | undefined, "kids")[0], "Outer");
    const kids = first.children as FakeNode[];
    Object.defineProperty(first, "children", { get() { void handler(cancelClick(posted)); return kids; } });
    scene.nodes["un:41"] = quiet;
    const plain = await settle(api.serializeRun(() => api.collectNode("un:41", { css: false }), { source: "ui", label: "un-c" }));
    ok("…and a cancel with no failure beside it", plain.v === null && plain.err?.message === "export cancelled by the designer in Figma");
  },
}, {
  name: "[UNREADABLE] a read with nothing but a stub fails, naming the layer; a page keeps the stub",
  async run() {
    const { api, scene, figma } = world();
    const bad = throwing(frame("un:51", "Broken Screen", []), ["fills"], "boom");
    scene.nodes["un:51"] = bad;
    const node = await settle(api.collectNode("un:51", { css: false }));
    ok(`a pull of that one node fails with its name, id and Figma's error (${node.err?.message ?? "it resolved"})`,
      !!node.err && ["Broken Screen", "un:51", "boom"].every((p) => node.err?.message.includes(p)));
    figma.root.children = [pageOf([bad, frame("un:52", "Good Screen", [])])];
    const full = await api.collectFull({ allPages: true, css: false });
    ok("a page pull keeps it as a stub beside the frame that reads", full.layersDoc.layers.map((l) => l.tree.unreadable ?? "read").join() === "boom,read"
      && full.layersDoc.index.map((r) => r.name).join() === "Broken Screen,Good Screen" && full.layersDoc.manifest.unreadable === 1);
    const one = await settle(world({ selection: [bad] }).api.collectSelection({ css: false }));
    ok("a selection of that layer alone fails the same way", !!one.err && one.err.message.includes("un:51"));
    const two = await world({ selection: [bad, frame("un:53", "Good", [])] }).api.collectSelection({ css: false });
    ok("…and beside a layer that reads, it is a stub", two.screen.nodes.length === 2 && two.screen.nodes[0]?.unreadable === "boom" && two.screen.nodes[1]?.unreadable === undefined);
  },
}, {
  name: "[UNREADABLE] the reads around the walk do not fail the pull either",
  async run() {
    // css not asked for: collectNode first counts the subtree to decide whether to read it
    const w1 = world();
    w1.scene.nodes["un:81"] = frame("un:81", "Screen", [throwing(frame("un:82", "Broken", []), ["children"], "children boom"), text("un:83", "After")]);
    const auto = await settle(w1.api.collectNode("un:81"));
    ok(`a layer whose children throw is a stub on a default pull too (${auto.err?.message ?? "ok"})`, auto.v?.screen.nodes[0]?.children?.map((k) => k.unreadable ?? k.text).join() === "children boom,After");

    const w2 = world();
    w2.figma.root.children = [pageOf([throwing({ id: "un:84" }, ["type", "name", "visible"], "gone"), frame("un:85", "Good", [])])];
    const page = await settle(w2.api.collectFull({ allPages: true, css: false }));
    ok(`a top-level layer with no readable type is a stub on its page (${page.err?.message ?? "ok"})`, page.v?.layersDoc.layers.map((l) => l.id + ":" + (l.tree.unreadable ?? "read")).join() === "un:84:gone,un:85:read");

    const w3 = world({ selection: [throwing(frame("un:86", "Broken", []), ["visible"], "visible boom"), frame("un:87", "Good", [])] });
    const sel = await settle(w3.api.collectSelection({ css: false }));
    ok(`…and so is a selected one whose visibility throws (${sel.err?.message ?? "ok"})`, sel.v?.screen.nodes.map((n) => n.unreadable ?? "read").join() === "visible boom,read");

    // removed while its reference image renders: everything was read, only the name is gone
    const fading = frame("un:88", "Fading", []);
    fading.exportAsync = async () => { throwing(fading, ["name"], "gone"); return png(); };
    const w4 = world({ selection: [fading] });
    const faded = await settle(w4.api.collectSelection({ css: false }));
    const byId = frame("un:89", "Fading", []);
    byId.parent = { type: "PAGE", id: "p:fade", name: "Screens" };
    byId.exportAsync = async () => { throwing(byId, ["name", "parent", "type"], "gone"); return png(); };
    const w5 = world();
    w5.scene.nodes["un:89"] = byId;
    const node = await settle(w5.api.collectNode("un:89", { css: false }));
    ok(`…also when it was pulled by id, with the page it was on (${node.err?.message ?? "ok"})`, node.v?.screen.screen === "Fading" && node.v.pageId === "p:fade");
    ok(`a layer removed after it was read keeps the name it was read with (${faded.err?.message ?? "ok"})`, faded.v?.screen.screen === "Fading");
  },
}, {
  name: "[UNREADABLE] a cancel during the last render still fails the read",
  async run() {
    const { api, scene, figma, posted } = world();
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
    scene.nodes["un:91"] = { ...frame("un:91", "Screen", []), exportAsync: async () => { await handler(cancelClick(posted)); return png(); } };
    const r = await settle(api.serializeRun(() => api.collectNode("un:91", { css: false }), { source: "ui", label: "un-d" }));
    ok(`nothing is delivered (${r.err?.message ?? "it resolved"})`, r.v === null && r.err?.message === "export cancelled by the designer in Figma");
  },
}, {
  name: "[UNREADABLE] a table keeps a stub per cell it could not read",
  async run() {
    const { api, scene } = world();
    const table: FakeNode = { type: "TABLE", name: "Prices", id: "un:62", visible: true, numRows: 1, numColumns: 2,
      cellAt: (_r: number, c: number) => { if (c === 1) throw new Error("cell boom"); return { text: { characters: "ok" }, fills: [] }; } };
    scene.nodes["un:61"] = frame("un:61", "Screen", [table]);
    const { screen } = await api.collectNode("un:61", { css: false });
    const cells = screen.nodes[0]?.children?.[0]?.tableCells?.[0];
    ok("the other cell reads, the failed one is a marked stub in its place", cells?.length === 2 && cells[0]?.text === "ok" && JSON.stringify(cells[1]) === '{"row":0,"col":1,"unreadable":"cell boom"}');
    ok("…counted and named with its table", screen.manifest.unreadable === 1 && has(screen.manifest.warnings, "Prices (un:62) row 0, column 1: cell boom"));
  },
}, {
  name: "[UNREADABLE] a design-system pull says in hygiene what its variant walk could not read",
  async run() {
    const set: FakeNode = { type: "COMPONENT_SET", id: "un:70", name: "Chip", key: "unset", componentPropertyDefinitions: {} };
    const variant: FakeNode = { ...frame("un:71", "State=On", [throwing(frame("un:72", "Icon Slot", []), ["fills"], "boom"), brokenInstance("un:73", "Badge")]), type: "COMPONENT", key: "unv", parent: set };
    const page = { ...pageOf([]), findAllWithCriteria: ({ types }: { types: string[] }) => (types.includes("COMPONENT_SET") ? [set, variant] : []) };
    const { api } = world({ pages: [page], currentPage: page });
    const { designSystem } = await api.collectDesignSystemOnly({ variantVisuals: true });
    const node = designSystem.components.find((c) => c.id === "un:70")?.variants?.[0]?.node;
    ok("the variant is kept with the stub inside it", node?.children?.[0]?.unreadable === "boom");
    ok("…and hygiene names both layers (the reply has no manifest)", has(designSystem.hygiene, "Icon Slot (un:72)") && has(designSystem.hygiene, "Badge (un:73)"));
  },
}];

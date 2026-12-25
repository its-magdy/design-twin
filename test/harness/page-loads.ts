// Pages that are not loaded (manifest documentAccess "dynamic-page"): Figma refuses a page's `children`, its find*
// methods, appendChild, insertChild and exportAsync until page.loadAsync() (or while it is not the current page). The
// fake refuses them to the plugin only (test/fake-figma.ts gatePage). Then each write that reaches a layer on another
// page, one page load a case: with that load taken out of figma-plugin/src, the case fails.
//
// Figma's docs do not say whether a LAYER found by id on such a page refuses anything, so the fake lets it be read. The
// loads that come only before such a read (a copy's source, a swapped frame, a drawn layer) are held to the plugin's own rule: the
// page is loaded first.
import vm from "node:vm";
import type { WriteOp } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import { PLUGIN_BUNDLE_NAME, markRemoved, type FakeFigma, type FakeNode } from "../fake-figma.ts";
import { gate, thrown, type Case } from "./helpers.ts";
import { world } from "./scene.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
const kids = (n: FakeNode): readonly FakeNode[] => n.children ?? [];
const id = (n: FakeNode): string => String(n.id);
const parentId = (n: FakeNode): unknown => (n.parent as FakeNode | null)?.id;

/** What the plugin gets when its code reads `key` of `page` (and calls it with `args`, when given): "read", or the error. */
const asPlugin = new vm.Script("(page, key, args) => { const v = page[key]; return args ? v.apply(page, args) : v; }", { filename: PLUGIN_BUNDLE_NAME })
  .runInNewContext() as (page: FakeNode, key: string, args?: unknown[]) => unknown;
function pluginRead(page: FakeNode, key: string, args?: unknown[]): string {
  try { asPlugin(page, key, args); return "read"; } catch (e) { return thrown(e).message; }
}
const NOT_LOADED = /is not loaded; call page\.loadAsync\(\) first/;

/** "Page 1" is open; "Screens" (0:2), never loaded, holds the designer's frame "Far" (a "Row" inside it) and "Beside". */
async function farWorld(opts: Parameters<typeof treeWorld>[0] = {}) {
  const w = await treeWorld(opts);
  const make = (name: string, into: FakeNode): FakeNode => {
    if (!w.figma.createFrame) throw new Error("fake: no figma.createFrame");
    const n = w.figma.createFrame();
    n.name = name;
    (into.appendChild as (c: FakeNode) => void)(n);
    return n;
  };
  const far = make("Far", w.pages.screens);
  return { ...w, make, far, row: make("Row", far), beside: make("Beside", w.pages.screens) };
}
const loadedFar = (w: World): boolean => w.pageLoads.includes("0:2");
/** Each read of `n`'s layers from now on: whether "Screens" was still not loaded at it. */
function readsOf(w: World, n: FakeNode): boolean[] {
  const layers = kids(n);
  const early: boolean[] = [];
  Object.defineProperty(n, "children", { configurable: true, enumerable: true, get: () => { early.push(!loadedFar(w)); return layers; } });
  return early;
}
const write = (w: World, ops: WriteOp[]) => w.api.applyWrites(ops);

const cardOf = (w: World) => w.posted.find((m) => m.type === "review");
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 0));
}

export const cases: Case[] = [{
  name: "a page that is not loaded refuses the plugin what Figma does, and nothing else",
  async run() {
    const w = await farWorld();
    const { screens, current } = w.pages;
    const calls: Array<[string, unknown[]]> = [["findAll", [() => true]], ["findAllWithCriteria", [{ types: ["FRAME"] }]], ["appendChild", [w.far]], ["insertChild", [0, w.far]]];
    ok("[UNLOADED] its children are refused", NOT_LOADED.test(pluginRead(screens, "children")));
    for (const [key, args] of calls) {
      ok(`[UNLOADED] ${key} is refused when called`, NOT_LOADED.test(pluginRead(screens, key, args)));
      ok(`[UNLOADED] …and is there to be looked at (typeof page.${key})`, pluginRead(screens, key) === "read");
    }
    for (const [how, code] of [["Reflect.get", "(p) => Reflect.get(p, 'children')"], ["Object.assign", "(p) => Object.assign({}, p)"], ["a callback", "(p) => [p].map((x) => x.children)"]] as const) {
      const read = new vm.Script(code, { filename: PLUGIN_BUNDLE_NAME }).runInNewContext() as (p: FakeNode) => unknown;
      let said = "read";
      try { read(screens); } catch (e) { said = thrown(e).message; }
      ok(`[UNLOADED] its children are refused through ${how} too`, NOT_LOADED.test(said));
    }
    const held = asPlugin(screens, "findAll") as (f: () => boolean) => unknown[];
    ok("[UNLOADED] its name, id and parent are readable", ["name", "id", "parent"].every((k) => pluginRead(screens, k) === "read"));
    ok("[UNLOADED] a layer on it is readable", pluginRead(w.far, "children") === "read");
    ok("[UNLOADED] a test reads it directly", kids(screens).length === 2 && (screens.findAll as (f: () => boolean) => unknown[])(() => true).length === 3);
    ok("[UNLOADED] the current page is readable with no load", pluginRead(current, "children") === "read" && pluginRead(current, "findAll", [() => true]) === "read");
    await (screens.loadAsync as () => Promise<void>)();
    ok("[UNLOADED] a method the plugin took before the load works after it", held(() => true).length === 3);
    ok("[UNLOADED] once loaded, it is readable", pluginRead(screens, "children") === "read" && calls.every(([key, args]) => pluginRead(screens, key, args) === "read"));
  },
}, {
  name: "which pages count as loaded",
  async run() {
    const page = (name: string, more: Partial<FakeNode> = {}): FakeNode & { selection: FakeNode[] } => ({ type: "PAGE", id: "p:" + name, name, selection: [], children: [], loadAsync: async () => {}, ...more });
    const here = page("Here"), there = page("There"), broken = page("Broken", { loadAsync: async () => { throw new Error("offline"); } }), bare = page("Bare");
    delete bare.loadAsync;
    const w = world({ currentPage: here, pages: [here, there, broken, bare] });
    const refused = (p: FakeNode): boolean => NOT_LOADED.test(pluginRead(p, "children"));
    ok("[UNLOADED] a page opened with setCurrentPage is loaded, and the one left stays loaded", refused(there) && (w.events.setCurrentPage(there), !refused(there) && !refused(here)));
    const failed = await (broken.loadAsync as () => Promise<void>)().then(() => "", (e: unknown) => thrown(e).message);
    ok("[UNLOADED] a load that fails leaves it refused", failed === "offline" && refused(broken));
    ok("[UNLOADED] a stub with no loadAsync, which nothing could load, is never refused", !refused(bare));
    const late = page("Late");
    late.children = undefined as never;
    delete late.children;
    w.figma.root.children = [...w.figma.root.children, late];
    late.children = [];
    ok("[UNLOADED] a field a case adds later is refused too, once the page is seen again", w.figma.root.children.includes(late) && refused(late));
    await w.figma.loadAllPagesAsync();
    ok("[UNLOADED] loadAllPagesAsync loads every page", !refused(broken) && !refused(late));
    const second = world({ currentPage: page("Other"), pages: [there] });
    ok("[UNLOADED] loaded in one world, the same page is not loaded in the next", second.figma.root.children.length === 1 && refused(there));
    const slow = page("Slow"), open = gate();
    slow.loadAsync = () => open.p;
    const one = world({ currentPage: here, pages: [here, slow] });
    const loading = (one.figma.root.children[1]?.loadAsync as () => Promise<void>)();
    const two = world({ currentPage: page("Else"), pages: [slow] });
    open.open();
    await loading;
    ok("[UNLOADED] a load asked for in one world does not count in another", two.figma.root.children.length === 1 && refused(slow));
    const off = page("Off"), layer: FakeNode = { type: "FRAME", id: "off:1", name: "Layer", parent: off };
    const looked = world({ currentPage: here, pages: [here], nodes: { "off:1": layer } });
    await looked.figma.getNodeByIdAsync("off:1");
    ok("[UNLOADED] a page known only as a found layer's parent is refused", refused(off));
    const own = page("Own");
    looked.figma.getNodeByIdAsync = async () => own;
    await looked.figma.getNodeByIdAsync("p:Own");
    ok("[UNLOADED] …and one a case's own lookup answers with", refused(own));
    looked.figma.getNodeByIdAsync = async function (this: FakeFigma) { return this.root.children[0] ?? null; };
    ok("[UNLOADED] a case's own lookup still has figma as `this`", (await looked.figma.getNodeByIdAsync("x")) === here);
    const broke: FakeNode = { type: "FRAME", id: "br:1", name: "Broken", get parent(): never { throw new Error("no parent to read"); } };
    looked.figma.getNodeByIdAsync = async () => broke;
    ok("[UNLOADED] a found layer whose parent cannot be read is still handed over", (await looked.figma.getNodeByIdAsync("br:1"))?.name === "Broken");
    markRemoved(there);
    ok("[UNLOADED] a removed page still says it does not exist", second.figma.root.children.length === 1 && /does not exist/.test(pluginRead(there, "children")));
  },
}, {
  name: "a move takes a layer off a page that is not open: that page is loaded first",
  async run() {
    const w = await farWorld();
    const r = await write(w, [{ op: "move", nodeId: id(w.far), parentId: "0:1" }]);
    ok(`[UNLOADED] move from another page: its page is loaded before its layers are read (${r.error ?? ""})`, r.ok === true && parentId(w.far) === "0:1");
  },
}, {
  name: "a swap replaces a frame on a page that is not open: that page is loaded first",
  async run() {
    const w = await farWorld();
    if (!w.figma.createComponent) throw new Error("fake: no figma.createComponent");
    const card = w.figma.createComponent();
    card.name = "Card";
    const early = readsOf(w, w.beside);
    const r = await write(w, [{ op: "replaceWithInstance", nodeId: id(w.beside), component: id(card) }]);
    ok(`[UNLOADED] swap on another page: its page is loaded before its layers are read (${early.length} reads, ${early.filter(Boolean).length} early; ${r.error ?? ""})`,
      r.ok === true && kids(w.pages.screens)[1]?.type === "INSTANCE" && early.length > 0 && !early.includes(true));
  },
}, {
  name: "interactions on a page that is not open: that page is loaded before a destination is looked for",
  async run() {
    const w = await farWorld();
    const r = await write(w, [{ op: "setReactions", nodeId: id(w.row), reactions: [{ trigger: "on_click", actions: [{ type: "node", destination: "Beside" }] }] }]);
    ok(`[UNLOADED] a destination on another page: the page is loaded before its frames are read (${r.error ?? ""})`, r.ok === true && Array.isArray(w.row.reactions) && w.row.reactions.length === 1);
  },
}, {
  name: "a resize on a page that is not open, before a new frame: that page is loaded before the canvas reads what is on it",
  async run() {
    const w = await farWorld();
    const r = await write(w, [{ op: "patch", nodeId: id(w.far), set: { box: { w: 500, h: 400 } } }, { op: "createTree", tree: { name: "Added" } }]);
    ok(`[UNLOADED] a resize on another page: the page is loaded before the canvas reads what is on it (${r.error ?? ""})`, r.ok === true && loadedFar(w));
  },
}, {
  name: "a frame made on a page that is not open, before a new design: that page is loaded before the canvas reads what is on it",
  async run() {
    const w = await farWorld({ extra: { reviewer: "real", clientStorage: { reviewWrites: true } } });
    const reply = write(w, [{ op: "createFrame", name: "Made", parentId: "0:2" }, { op: "createTree", tree: { name: "Added" } }]);
    await until(() => cardOf(w) !== undefined);
    // Before Apply: the write itself loads the page too, once it runs.
    ok("[UNLOADED] a frame made on another page: the page is loaded by the time the card is shown", cardOf(w) !== undefined && loadedFar(w));
    void w.send({ type: "review-answer", id: String(cardOf(w)?.id), action: "reject" });
    await reply;
  },
}, {
  name: "a copy of a screen on a page that is not open: that page is loaded before the source's layers are read",
  async run() {
    const w = await farWorld();
    const early = readsOf(w, w.far);
    const r = await write(w, [{ op: "createTree", tree: { clone: id(w.far), name: "Copy", edits: { Row: { opacity: 0.5 } } } }]);
    ok(`[UNLOADED] a copy's source on another page: loaded before any of its layers is read (${early.length} reads, ${early.filter(Boolean).length} early; ${r.error ?? ""})`,
      r.ok === true && early.length > 0 && !early.includes(true));
  },
}, {
  name: "the card's picture of a layer on a page that is not open: that page is loaded before it is drawn",
  async run() {
    const w = await farWorld({ extra: { reviewer: "real" } });
    w.figma.viewport = { scrollAndZoomIntoView: () => {} };
    const drawn: boolean[] = [];
    w.far.exportAsync = async () => { drawn.push(loadedFar(w)); return new Uint8Array([1]); };
    const rows = Array.from({ length: 26 }, (_, i) => w.make("Row " + i, w.far)); // enough layers that the card offers a preview
    const reply = write(w, rows.map((n): WriteOp => ({ op: "patch", nodeId: id(n), set: { opacity: 0.5 } })));
    await until(() => cardOf(w) !== undefined);
    void w.send({ type: "review-answer", id: String(cardOf(w)?.id), action: "preview" });
    await until(() => drawn.length >= 2);
    ok(`[UNLOADED] a layer drawn on another page: its page is loaded first (${JSON.stringify(drawn)})`, drawn.length >= 2 && !drawn.includes(false));
    void w.send({ type: "review-answer", id: String(cardOf(w)?.id), action: "reject" });
    await reply;
  },
}];

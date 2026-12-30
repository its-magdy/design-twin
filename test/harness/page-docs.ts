// The full export's page-level docs: size hints on the layers index, and page canvas backgrounds.
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import type { IrNode } from "../../bridge/src/doc-types.ts";
import { flatPaint, type Case } from "./helpers.ts";
import type { FakeNode } from "../fake-figma.ts";
import { world } from "./scene.ts";

export const cases: Case[] = [{
  // ---- index size hints: the skill says "read ONLY that file", so say how big it is ----
  name: "index size hints: the skill says \"read ONLY that file\", so say how big it is",
  async run() {
    const sized = await world().api.collectFull({ css: false });
    const entry = must(must(sized.layersDoc.index, "sized.layersDoc.index")[0], "sized.layersDoc.index[0]");
    const layerTree = must(must(sized.layersDoc.layers, "sized.layersDoc.layers")[0], "sized.layersDoc.layers[0]").tree;
    const countTree = (t: IrNode): number => 1 + (Array.isArray(t.children) ? t.children.reduce((a: number, c) => a + countTree(c), 0) : 0);
    ok("index entries carry a subtree node count", entry.nodes === countTree(layerTree));
    ok("and an approximate serialized byte size", typeof entry.bytes === "number" && entry.bytes > 100);
    ok("bytes tracks the tree that actually lands in the layer file",
      Math.abs(must(entry.bytes, "entry.bytes") - JSON.stringify(layerTree).length) < 2);
    ok("the identity fields are unchanged", !!entry.id && !!entry.name && !!entry.type && !!entry.page);
  },
}, {
  // ---- page backgrounds: the canvas a screen sits on ----
  name: "page backgrounds: the canvas a screen sits on",
  async run() {
    const { api } = world((fx) => ({ pages: [{ name: "Dark", id: "p:bg", loadAsync: async () => {}, children: [fx.scrollFrame],
      findAllWithCriteria: () => [],
      backgrounds: [{ type: "SOLID", visible: true, color: { r: 0.1, g: 0.1, b: 0.1 }, opacity: 1 }],
      prototypeBackgrounds: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }] }, {
      name: "Plain", id: "p:plain", loadAsync: async () => {}, children: [],
      findAllWithCriteria: () => [],
      backgrounds: [{ type: "SOLID", visible: true, color: { r: 1, g: 1, b: 1 }, opacity: 1 }] }] }));
    const bgRun = await api.collectFull({ allPages: true, css: false });
    const bgEntry = (bgRun.layersDoc.pageSettings || []).find((p) => p.pageId === "p:bg");
    ok("a page's chosen canvas background is captured", !!(bgEntry && flatPaint(must(bgEntry.background?.[0], "bgEntry.background[0]")).color === "#1a1a1a"));
    ok("prototypeBackgrounds is captured separately", !!(bgEntry && flatPaint(must(bgEntry.prototypeBackground?.[0], "bgEntry.prototypeBackground[0]")).color === "#000000"));
    ok("the page entry is keyed by pageId, not by the non-unique name", !!(bgEntry && bgEntry.page === "Dark"));
    // Figma's own default carries no designer intent — emitting it would put a line on every page.
    ok("the plain-white default is omitted", !(bgRun.layersDoc.pageSettings || []).some((p) => p.pageId === "p:plain"));
  },
}, {
  // What Figma reports for pages nobody touched, and next to each a page somebody did change (#369, read live).
  name: "page backgrounds: untouched pages are left out, changed ones are not",
  async run() {
    const solid = (v: number, opacity = 1, extra: object = {}) => [{ type: "SOLID", visible: true, opacity, blendMode: "NORMAL", color: { r: v, g: v, b: v }, boundVariables: {}, ...extra }];
    const LIGHT = 0.9607843160629272, DARK = 0.11764705926179886, UNSET = solid(0, 0);
    const bound = { boundVariables: { color: { type: "VARIABLE_ALIAS", id: "v_primary" } } };
    const gone = { boundVariables: { color: { type: "VARIABLE_ALIAS", id: "v_not_there" } } };
    const { api } = world(() => ({ pages: ([
      ["untouched", solid(LIGHT), UNSET],
      ["proto-black", solid(LIGHT), solid(0)],
      ["proto-faint", solid(LIGHT), solid(0, 0.1)],
      ["proto-trace", solid(LIGHT), solid(0, 0.001)],
      ["proto-tint", solid(LIGHT), solid(0, 0, { color: { r: 0.001, g: 0, b: 0 } })],
      ["proto-bound", solid(LIGHT), solid(0, 0, bound)],
      ["proto-bound-gone", solid(LIGHT), solid(0, 0, gone)],
      ["proto-white", solid(LIGHT), solid(1)],
      ["proto-light", solid(LIGHT), solid(LIGHT)],
      ["proto-grey", solid(LIGHT), solid(0.8980392156862745)],
      ["proto-white-half", solid(LIGHT), solid(1, 0.5)],
      ["proto-white-clear", solid(LIGHT), solid(1, 0)],
      ["proto-hidden", solid(LIGHT), solid(1, 1, { visible: false })],
      ["dark-proto-white", solid(DARK), solid(1)],
      ["near-light", solid(0.9568627450980393), UNSET],
      ["near-dark", solid(0.12156862765550613), UNSET],
      ["clear-canvas", solid(LIGHT, 0), UNSET],
      ["dark", solid(DARK), UNSET],
      ["bound", solid(1, 1, bound), UNSET],
      ["bound-gone", solid(1, 1, gone), UNSET],
    ] as const).map(([id, backgrounds, prototypeBackgrounds]) => ({ name: id, id, loadAsync: async () => {}, children: [], findAllWithCriteria: () => [], backgrounds, prototypeBackgrounds })) }));
    const list = (await api.collectFull({ allPages: true, css: false })).layersDoc.pageSettings || [];
    const got = (id: string): string => {
      const e = list.find((p) => p.pageId === id);
      return e ? (["background", "prototypeBackground"] as const).map((k) => (e[k] ? flatPaint(must(e[k]?.[0], k)).color : "-")).join(" ") : "none";
    };
    const is = (what: string, id: string, want: string): void => { ok(`${what} (got ${got(id)})`, got(id) === want); };
    is("an untouched page has no entry: Figma reports its unset prototype background as black at 0%", "untouched", "none");
    is("a prototype background set to black is listed", "proto-black", "- #000000");
    is("and one that is only nearly transparent", "proto-faint", "- #0000001a");
    is("even at 0.1%, which the colour rounds to 0", "proto-trace", "- #00000000");
    is("and one at 0% whose colour only rounds to black", "proto-tint", "- #00000000");
    is("and one bound to a variable, even at 0%", "proto-bound", "- #00000000");
    is("also when that variable cannot be found", "proto-bound-gone", "- #00000000");
    // #391: the canvas's light defaults are no default of the prototype background, so somebody set these
    is("a prototype background set to white is listed, on a default canvas", "proto-white", "- #ffffff");
    is("and one set to the light canvas grey", "proto-light", "- #f5f5f5");
    is("and one set to #e5e5e5", "proto-grey", "- #e5e5e5");
    is("and white at 50%", "proto-white-half", "- #ffffff80");
    is("and white at 0%: only black at 0% is the unset one", "proto-white-clear", "- #ffffff00");
    is("one whose only paint is switched off shows nothing, and is not listed", "proto-hidden", "none");
    is("each page has its own: a dark canvas with a white prototype background", "dark-proto-white", "#1e1e1e #ffffff");
    is("a canvas one step away from the light default is listed, without the unset prototype background", "near-light", "#f4f4f4 -");
    is("and one a step away from the dark default", "near-dark", "#1f1f1f -");
    is("a canvas made transparent is listed: no page starts that way", "clear-canvas", "#f5f5f500 -");
    is("#1e1e1e is listed: Figma reports an untouched dark canvas and one set to it alike", "dark", "#1e1e1e -");
    is("a canvas bound to a variable is listed, though its value is a default", "bound", "#ffffff -");
    is("also when that variable cannot be found", "bound-gone", "#ffffff -");
  },
}, {
  // A screen pulled alone is filed by no walk, so its export says itself what its page's backgrounds are (#391).
  name: "page backgrounds: a screen pulled on its own records its page's",
  async run() {
    const solid = (v: number, opacity = 1) => [{ type: "SOLID", visible: true, opacity, blendMode: "NORMAL", color: { r: v, g: v, b: v }, boundVariables: {} }];
    const LIGHT = 0.9607843160629272;
    const pulled = async (backgrounds: unknown, prototypeBackgrounds: unknown, id: string): Promise<string> => {
      const page: FakeNode = { type: "PAGE", name: "Page " + id, id: "pg:" + id, backgrounds, prototypeBackgrounds };
      const card: FakeNode = { type: "FRAME", name: "Card", visible: true, id: "pb:" + id, width: 100, height: 60, x: 0, y: 0, layoutMode: "NONE", children: [], parent: page,
        exportAsync: async () => new Uint8Array([137, 80, 78, 71]) };
      const { screen } = await world({ nodes: { ["pb:" + id]: card } }).api.collectNode("pb:" + id, { css: false });
      const e = screen.pageSettings;
      return (screen.pageId ?? "?") + " " + (e ? (["background", "prototypeBackground"] as const).map((k) => (e[k] ? flatPaint(must(e[k]?.[0], k)).color : "-")).join(" ") : "none");
    };
    const is = async (what: string, got: Promise<string>, want: string): Promise<void> => { const g = await got; ok(`${what} (got ${g})`, g === want); };
    await is("an untouched page: nothing is recorded", pulled(solid(LIGHT), solid(0, 0), "1"), "pg:1 none");
    await is("a white prototype background on a default canvas", pulled(solid(LIGHT), solid(1), "2"), "pg:2 - #ffffff");
    await is("a dark canvas and a partly transparent prototype background, of that screen's own page", pulled(solid(0.2), solid(0, 0.5), "3"), "pg:3 #333333 #00000080");
    await is("a page whose backgrounds cannot be read still exports", pulled(undefined, undefined, "4"), "pg:4 none");
  },
}];

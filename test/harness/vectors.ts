// Vector/icon output that has to be USABLE: failed vector exports (skip the empty ones, recover the real ones),
// Figma's own isAsset heuristic, and tapered (variable-width) strokes.
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { world } from "./scene.ts";
import { assetsGeometryFadedLine, assetsGeometryWarning } from "../../bridge/src/write-out.ts";

// ==================================================================================
// Audit 2026-08-08 punch-list. The read plane was already broad; these are about the
// output being USABLE — recoverable icons, a readable warnings list, and no payload
// that nothing consumes.
// ==================================================================================

const vecHost = (id: string, kids: FakeNode[]): FakeNode => ({ type: "FRAME", name: "Host" + id, visible: true, id: "vh:" + id,
  width: 100, height: 100, layoutMode: "NONE", children: kids,
  exportAsync: async () => new Uint8Array([137, 80, 78, 71]) });
const boom = async (): Promise<never> => { throw new Error("could not be exported"); };

export const cases: Case[] = [{
  // ---- failed vector exports: skip the empty ones, recover the real ones ----
  // The live export reported assetsFailed: 807 and left 663 vector nodes with NO `asset` at all —
  // icons simply unimplementable. Two distinct causes were collapsed into one counter and one
  // warning each: nodes that paint NOTHING (Figma rightly refuses to render them — not a failure),
  // and nodes that do paint but whose export threw (a real loss, and recoverable from geometry).
  name: "failed vector exports: skip the empty ones, recover the real ones",
  async run() {
    const invisibleVec = { type: "VECTOR", name: "empty-path", visible: true, id: "iv:1", width: 16, height: 16,
      fills: [{ type: "SOLID", visible: false, color: { r: 0, g: 0, b: 0 }, opacity: 1 }], strokes: [], exportAsync: boom };
    const zeroAreaVec = { type: "VECTOR", name: "collapsed", visible: true, id: "iv:2", width: 0, height: 24,
      fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }], exportAsync: boom };
    const invRun = await world({ selection: [vecHost("inv", [invisibleVec, zeroAreaVec])] }).api.collectSelection({ css: false });
    const invRunChildren = must(must(invRun.screen.nodes[0], "invRun.screen.nodes[0]").children, "invRun tree children");
    const invNode = must(invRunChildren[0], "invRun tree children[0]");
    const zeroNode = must(invRunChildren[1], "invRun tree children[1]");

    ok("a vector with no visible paint is skipped (no asset, no geometry)",
      invNode.asset === undefined && invNode.geometry === undefined);
    ok("a zero-area vector is skipped too", zeroNode.asset === undefined && zeroNode.geometry === undefined);
    ok("the skip is COUNTED in its own counter", invRun.screen.manifest.assetsSkippedInvisible === 2);
    // The whole point of separating them: these must not inflate assetsFailed, which is the number an
    // agent (and this repo's own audit) reads as "icons you have lost".
    ok("and NOT counted as a failure", invRun.screen.manifest.assetsFailed === 0);
    ok("and NOT warned — there is nothing to render, so there is nothing to report",
      !invRun.screen.manifest.warnings.some((w) => /asset export/.test(w)));
    ok("exportAsync is never even attempted on them (they would have thrown)",
      invRun.screen.manifest.warnings.every((w) => !/could not be exported/.test(w)));

    // A node that DOES paint and still fails to export falls back to its resolved outlines. Docs call
    // `vectorPaths` "simple, but incomplete", so the fallback reads fillGeometry/strokeGeometry.
    const brokenVec = { type: "VECTOR", name: "icon-path", visible: true, id: "gv:1", width: 24, height: 24,
      fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
      fillGeometry: [{ data: "M0 0h24v24H0z", windingRule: "NONZERO" }],
      strokeGeometry: [{ data: "M2 2h20" }],
      vectorPaths: [{ data: "M9 9L1 1" }], // deliberately DIFFERENT: the fallback must not read this
      exportAsync: boom };
    const geoRun = await world({ selection: [vecHost("geo", [brokenVec])] }).api.collectSelection({ css: false });
    const geoNode = must(must(must(geoRun.screen.nodes[0], "geoRun.screen.nodes[0]").children, "geoRun tree children")[0], "geoRun tree children[0]");
    ok("a real export failure falls back to fillGeometry", !!(geoNode.geometry && geoNode.geometry.fills?.[0] === "M0 0h24v24H0z"));
    ok("strokeGeometry comes along when present", geoNode.geometry?.strokes?.[0] === "M2 2h20");
    // Without w/h the path data has no coordinate space — a consumer cannot build a viewBox from it.
    ok("geometry carries the node's own w/h so it can be rendered as inline SVG",
      geoNode.geometry?.w === 24 && geoNode.geometry?.h === 24);
    ok("the incomplete `vectorPaths` is NOT what gets captured", JSON.stringify(geoNode.geometry).indexOf("M9 9L1 1") === -1);
    ok("a recovered node is still a LEAF, like a successful export", geoNode.children === undefined && geoNode.asset === undefined);
    ok("recovery is counted, and is not a failure",
      geoRun.screen.manifest.assetsGeometry === 1 && geoRun.screen.manifest.assetsFailed === 0);

    // Only when BOTH the export and the geometry are gone is it a genuine, warn-worthy failure.
    const hopelessVec = { type: "VECTOR", name: "gone", visible: true, id: "hv:1", width: 24, height: 24,
      fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }], exportAsync: boom };
    const badRun = await world({ selection: [vecHost("bad", [hopelessVec])] }).api.collectSelection({ css: false });
    ok("an unrecoverable node IS counted as failed", badRun.screen.manifest.assetsFailed === 1);
    ok("and IS warned, naming the node and the reason",
      badRun.screen.manifest.warnings.some((w) => /asset export failed/.test(w) && /gone \(hv:1\)/.test(w) && /could not be exported/.test(w)));
  },
}, {
  // ---- #486: a vector at 0% opacity is no "visible vector that fell back" ----
  // Figma gives no SVG at 0% (the vector's own, or that of a layer above it), so its outlines are kept. That is expected:
  // counted apart, said in one info line, and never in the warning, which five of them could fill before a real one.
  name: "[FADED-GEOMETRY] vectors at 0% opacity are counted and said apart from real fallbacks",
  async run() {
    const path = [{ data: "M0 0h9v9z", windingRule: "NONZERO" }];
    const faded = (n: FakeNode): boolean => n.opacity === 0 || (!!n.parent && faded(n.parent as FakeNode));
    const glyph = (id: string, more: Partial<FakeNode> = {}): FakeNode => {
      const n: FakeNode = { type: "VECTOR", name: "glyph " + id, visible: true, id, width: 16, height: 16, fillGeometry: path,
        fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }], ...more };
      n.exportAsync = async () => { if (faded(n)) throw new Error("no visible layers"); return `<svg id="${id}"/>`; };
      return n;
    };
    const broken = (id: string): FakeNode => ({ ...glyph(id), name: "broken " + id, exportAsync: boom });
    const group = (id: string, children: FakeNode[], more: Partial<FakeNode> = {}): FakeNode => ({ type: "FRAME", name: "Group " + id, visible: true, id, width: 40, height: 40,
      layoutMode: "NONE", children, findOne: () => null, exportAsync: boom, ...more });
    const place = (n: FakeNode): FakeNode => { for (const c of (n.children as FakeNode[] | undefined) ?? []) { c.parent = n; place(c); } return n; };
    const lines = (screen: { manifest: Parameters<typeof assetsGeometryWarning>[0]; nodes: unknown }) => ({ warn: assetsGeometryWarning(screen.manifest, screen.nodes) ?? "", info: assetsGeometryFadedLine(screen.manifest, screen.nodes) ?? "" });

    // Only transparent ones: its own 0%, a plain frame's, an icon frame's (walked into at 0%), and one two levels down.
    const quiet = vecHost("fg", [glyph("fg:1", { opacity: 0 }), group("fg:2", [glyph("fg:3"), group("fg:4", [glyph("fg:5")])], { opacity: 0 }),
      group("fg:6", [glyph("fg:7")], { name: "icon/bell", width: 16, height: 16, opacity: 0 }), glyph("fg:8", { opacity: 0.4 })]);
    const q = (await world({ selection: [place(quiet)] }).api.collectSelection({ css: false })).screen;
    ok(`none of the four at 0% is counted as a fallback (assetsGeometry ${q.manifest.assetsGeometry}, assetsGeometryFaded ${q.manifest.assetsGeometryFaded})`,
      q.manifest.assetsGeometry === 0 && q.manifest.assetsGeometryFaded === 4 && q.manifest.assetsFailed === 0);
    ok("…each keeps its outlines", ["fg:1", "fg:3", "fg:5", "fg:7"].every((id) => JSON.stringify(q.nodes).includes(`"id":"${id}"`)) && (JSON.stringify(q.nodes).match(/"geometry"/g) ?? []).length === 4);
    ok("…and one that is only partly transparent is an ordinary file", typeof q.nodes[0]?.children?.[3]?.asset === "string");
    ok("the pull does not warn of a fallback", lines(q).warn === "" && !q.manifest.warnings.some((w) => /geometry|export failed/.test(w)));
    ok(`…and says the four in an info line of their own (${lines(q).info.slice(0, 40)}…)`, /^info {2}4 vector\(s\) at 0% opacity/.test(lines(q).info) && /Nothing failed/.test(lines(q).info)
      && lines(q).info.endsWith(": glyph fg:1 (fg:1), glyph fg:3 (fg:3), glyph fg:5 (fg:5), glyph fg:7 (fg:7)"));

    // A real fallback after six transparent ones is still warned, and it is the one that is named.
    const six = [1, 2, 3, 4, 5, 6].map((i) => glyph("fm:" + i, { opacity: 0 }));
    const m = (await world({ selection: [place(vecHost("fm", [...six, broken("fm:9")]))] }).api.collectSelection({ css: false })).screen;
    ok("a vector that shows and gave no SVG is still counted as a fallback, apart from the six", m.manifest.assetsGeometry === 1 && m.manifest.assetsGeometryFaded === 6);
    ok(`…and the warning counts and names it alone (${lines(m).warn.slice(-40)})`, /^warn {2}1 of 8 node\(s\) fell back to raw geometry/.test(lines(m).warn) && lines(m).warn.endsWith(": broken fm:9 (fm:9)"));
    ok("…while the info line has the six", /^info {2}6 vector/.test(lines(m).info) && !lines(m).info.includes("broken") && lines(m).info.endsWith(", …"));
    // A page walk said nothing of either: the same counters reach its manifest.
    const walk = await world({ pages: [{ type: "PAGE", name: "P", id: "fgp:0", children: [place(vecHost("fw", [glyph("fw:1", { opacity: 0 }), broken("fw:2")]))] }] }).api.collectFull({ page: "fgp:0", css: false });
    ok("a page walk counts them apart as well", walk.layersDoc.manifest.assetsGeometry === 1 && walk.layersDoc.manifest.assetsGeometryFaded === 1);

    // A layer pulled on its own from under a 0% layer: the pull cannot see that layer, so the root's `parent` says it.
    const page: FakeNode = { type: "PAGE", name: "Page", id: "fgr:0" };
    const veil: FakeNode = { type: "FRAME", name: "Veil", visible: true, id: "fgr:1", opacity: 0, layoutMode: "NONE", parent: page };
    const card = place(group("fgr:2", [glyph("fgr:3"), glyph("fgr:4")], { name: "Card", exportAsync: async () => new Uint8Array([137, 80, 78, 71]) }));
    card.parent = veil;
    const { api } = world({ nodes: { "fgr:2": card } });
    const under = (await api.collectNode("fgr:2", { css: false })).screen;
    ok("under a 0% layer that is not in the pull: no fallback is counted", under.manifest.assetsGeometry === 0 && under.manifest.assetsGeometryFaded === 2 && under.nodes[0]?.parent?.faded === true);
    ok("…the lines agree, though no layer in the tree is at 0%", lines(under).warn === "" && lines(under).info.endsWith(": glyph fgr:3 (fgr:3), glyph fgr:4 (fgr:4)"));
    ok("…and the pull says why the root shows nothing", under.manifest.warnings.filter((w) => /^'Card' \(fgr:2\) is at 0% opacity through a layer above it — /.test(w) && /reference image may be blank$/.test(w)).length === 1);
    veil.opacity = 1;
    card.opacity = 0;
    const own = (await api.collectNode("fgr:2", { css: false })).screen;
    ok("a root at 0% itself says so too, and carries no `faded` (its own opacity is in the tree)", own.manifest.warnings.some((w) => /^'Card' \(fgr:2\) is at 0% opacity itself — /.test(w)) && own.nodes[0]?.parent?.faded === undefined && own.manifest.assetsGeometryFaded === 2);
    card.opacity = 1;
    const seen = (await api.collectNode("fgr:2", { css: false })).screen;
    ok("a root that shows gets neither the warning nor the mark", !seen.manifest.warnings.some((w) => /0% opacity/.test(w)) && seen.manifest.assetsGeometryFaded === 0 && seen.nodes[0]?.parent?.faded === undefined);
  },
}, {
  // ---- #331: what holds a layer pulled on its own ----
  name: "[ROOT-PARENT] a layer pulled on its own records what holds it",
  async run() {
    const page: FakeNode = { type: "PAGE", name: "Page", id: "rp:0" };
    const held = async (parent: FakeNode, more: Partial<FakeNode> = {}) => {
      const card: FakeNode = { type: "FRAME", name: "Card", visible: true, id: "rp:9", width: 100, height: 60, x: 12, y: 8, layoutMode: "NONE", children: [], parent,
        exportAsync: async () => new Uint8Array([137, 80, 78, 71]), ...more };
      return JSON.stringify((await world({ nodes: { "rp:9": card } }).api.collectNode("rp:9", { css: false })).screen.nodes[0]?.parent);
    };
    const section: FakeNode = { type: "SECTION", name: "Flows", id: "rp:1", parent: page };
    const shell: FakeNode = { type: "FRAME", name: "Shell", id: "rp:2", layoutMode: "NONE", parent: page };
    const stack: FakeNode = { type: "FRAME", name: "Stack", id: "rp:3", layoutMode: "VERTICAL", parent: page };
    ok("on the page", await held(page) === '{"id":"rp:0","type":"PAGE","name":"Page"}');
    ok("in a section", await held(section) === '{"id":"rp:1","type":"SECTION","name":"Flows"}');
    ok("in a frame", await held(shell) === '{"id":"rp:2","type":"FRAME","name":"Shell"}');
    ok("in an auto-layout frame, which places it", await held(stack) === '{"id":"rp:3","type":"FRAME","name":"Stack","auto":true}');
    ok("…unless it is laid over that frame at its own x/y", await held(stack, { layoutPositioning: "ABSOLUTE" }) === '{"id":"rp:3","type":"FRAME","name":"Stack"}');
    ok("in a group in a frame: the frame is where its x/y are measured", await held({ type: "GROUP", name: "Pair", id: "rp:4", parent: { type: "GROUP", name: "Outer", id: "rp:5", parent: shell } })
      === '{"id":"rp:4","type":"GROUP","name":"Pair","space":{"id":"rp:2","type":"FRAME","name":"Shell"}}');
    const second = (kids: FakeNode[]): FakeNode => { const s: FakeNode = { type: "FRAME", name: "Stack", id: "rp:3", layoutMode: "VERTICAL", parent: page, children: kids }; return s; };
    ok("…with its place in that frame's order, so that a reorder can be told", await held(second([{ type: "TEXT", name: "Title", id: "rp:7" }, { type: "FRAME", name: "Card", id: "rp:9" }])) === '{"id":"rp:3","type":"FRAME","name":"Stack","auto":true,"index":1}');
    const pair: FakeNode = { type: "GROUP", name: "Pair", id: "rp:4", layoutPositioning: "ABSOLUTE" };
    pair.parent = second([pair]);
    ok("in a group laid over an auto-layout frame: the group's own setting decides, so the frame does not place it", await held(pair) === '{"id":"rp:4","type":"GROUP","name":"Pair","space":{"id":"rp:3","type":"FRAME","name":"Stack"}}');
    const flow: FakeNode = { type: "GROUP", name: "Pair", id: "rp:4" };
    flow.parent = second([{ type: "TEXT", name: "Title", id: "rp:7" }, flow]);
    ok("in a group the auto layout places: the group's place is the layer's", await held(flow) === '{"id":"rp:4","type":"GROUP","name":"Pair","space":{"id":"rp:3","type":"FRAME","name":"Stack"},"auto":true,"index":1}');
    const sel = (await world({ selection: [{ type: "FRAME", name: "Loose", visible: true, id: "rp:8", width: 10, height: 10, children: [] }] }).api.collectSelection({ css: false })).screen;
    ok("a layer with nothing above it carries no record", sel.nodes[0]?.parent === undefined);
  },
}, {
  // ---- [2026-08-13] isAsset: Figma's own icon/raster heuristic, OR'd into iconLike ----
  // A container that the name/size regex would NOT flag (unconventional name) but that Figma's own
  // `isAsset` says is an icon/raster subtree should still flatten to one asset leaf.
  name: "[isAsset] Figma's own icon/raster heuristic, OR'd into iconLike",
  async run() {
    const oddNameVec = { type: "VECTOR", name: "shape9", visible: true, id: "oa:v1", width: 16, height: 16,
      fills: [{ type: "SOLID", visible: true, color: { r: 1, g: 0, b: 0 }, opacity: 1 }], exportAsync: async () => "<svg/>" };
    const oddNameFrame = { type: "FRAME", name: "Group 42", visible: true, id: "oa:1", width: 20, height: 20,
      isAsset: true, children: [oddNameVec], findOne: () => null, exportAsync: async () => "<svg/>" };
    const isAssetRun = await world({ selection: [oddNameFrame] }).api.collectSelection({});
    const isAssetNode0 = must(isAssetRun.screen.nodes[0], "isAssetRun.screen.nodes[0]");
    ok("[isAsset] a container Figma flags as an asset flattens even with a non-matching name",
      typeof isAssetNode0.asset === "string" && !isAssetNode0.children);

    const oddNameFrameWithText = { type: "FRAME", name: "Group 43", visible: true, id: "oa:2", width: 20, height: 20,
      isAsset: true, children: [{ type: "TEXT", name: "t", visible: true, id: "oa:t1" }],
      findOne: (pred: (n: FakeNode) => boolean) => ([{ type: "TEXT", name: "t", visible: true, id: "oa:t1" }].find(pred) || null),
      exportAsync: async () => "<svg/>" };
    const isAssetTextRun = await world({ selection: [oddNameFrameWithText] }).api.collectSelection({});
    ok("[isAsset] isAsset:true is still overridden by a real TEXT descendant — never flatten real content",
      Array.isArray(isAssetTextRun.screen.nodes[0]?.children));
  },
}, {
  // ---- [2026-08-13, fixed 2026-09-24] variableWidthStrokeProperties: tapered strokes ----
  // Real shape per https://developers.figma.com/docs/plugins/api/VariableWidthStrokeProperties/ and
  // plugin-api.d.ts ~L8669-8697: CUSTOM carries `variableWidthPoints:[{position,width}]`; presets
  // (UNIFORM/WEDGE/TAPER/QUARTER_TAPER/EYE/MIRRORED_TAPER) carry only `widthProfile`, no points array.
  name: "[variableWidth] variableWidthStrokeProperties: tapered strokes",
  async run() {
    const taperedNode = { type: "VECTOR", name: "brush", visible: true, id: "vw:1", width: 40, height: 4,
      strokes: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
      strokeWeight: 2,
      variableWidthStrokeProperties: { widthProfile: "CUSTOM",
        variableWidthPoints: [{ position: 0, width: 1 }, { position: 0.5, width: 4 }, { position: 1, width: 1 }] },
      fills: [], exportAsync: async () => "<svg/>" };
    const taperedRun = await world({ selection: [taperedNode] }).api.collectSelection({});
    const taperedStroke = must(taperedRun.screen.nodes[0], "taperedRun.screen.nodes[0]").strokes;
    ok("[variableWidth] a CUSTOM tapered stroke's profile is captured",
      !!taperedStroke && !!taperedStroke.variableWidth && taperedStroke.variableWidth.profile === "custom");
    const taperedPoints = must(taperedStroke?.variableWidth?.points, "taperedStroke.variableWidth.points");
    ok("[variableWidth] and its points, with position+width",
      taperedPoints.length === 3 && taperedPoints[1]?.pos === 0.5 && taperedPoints[1]?.width === 4);

    const presetNode = { type: "VECTOR", name: "wedge", visible: true, id: "vw:3", width: 40, height: 4,
      strokes: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
      strokeWeight: 2,
      variableWidthStrokeProperties: { widthProfile: "WEDGE" },
      fills: [], exportAsync: async () => "<svg/>" };
    const presetRun = await world({ selection: [presetNode] }).api.collectSelection({});
    const presetStroke = must(presetRun.screen.nodes[0], "presetRun.screen.nodes[0]").strokes;
    ok("[variableWidth] a preset (WEDGE) stroke carries only a profile, no points",
      !!presetStroke && !!presetStroke.variableWidth && presetStroke.variableWidth.profile === "wedge" && presetStroke.variableWidth.points === undefined);

    const plainStrokeNode = { type: "VECTOR", name: "plain", visible: true, id: "vw:2", width: 40, height: 4,
      strokes: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
      strokeWeight: 2, fills: [], exportAsync: async () => "<svg/>" };
    const plainRun = await world({ selection: [plainStrokeNode] }).api.collectSelection({});
    const plainStroke = must(plainRun.screen.nodes[0], "plainRun.screen.nodes[0]").strokes;
    ok("[variableWidth] a normal stroke with no profile emits no variableWidth key",
      !plainStroke || plainStroke.variableWidth === undefined);
  },
}];

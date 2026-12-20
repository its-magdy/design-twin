// Geometry the serializer emits: box.x/y under auto-layout, widthMode/heightMode, numberOfFixedChildren,
// the designer's exportSettings, skew from a sheared relativeTransform, and the beta 3D transform reads
// (transformOrigin, transform3d, scene3d).
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { world } from "./scene.ts";

// The frame the numberOfFixedChildren section serializes at the 0 default; the exportSettings section's last
// check reads it too.
const plainFrameNode = (): FakeNode => ({ type: "FRAME", name: "Plain", visible: true, id: "fx:2",
  width: 10, height: 10, layoutMode: "NONE", numberOfFixedChildren: 0, children: [] });

export const cases: Case[] = [{
  // ---- box.x/y is page-space and must not survive inside an auto-layout parent ----
  name: "box.x/y is page-space and must not survive inside an auto-layout parent",
  async run() {
    const { api } = world();
    const boxed = (id: string, extra?: FakeNode): FakeNode => Object.assign({ type: "FRAME", name: "Row" + id, visible: true, id: "bx:" + id,
      width: 100, height: 20, layoutMode: "NONE", children: [],
      absoluteBoundingBox: { x: 40, y: 80, width: 100, height: 20 } }, extra || {});
    const flowKid = boxed("flow");
    const absKid = boxed("abs", { layoutPositioning: "ABSOLUTE" });
    const autoParent = { type: "FRAME", name: "Stack", visible: true, id: "bx:p", width: 100, height: 100,
      layoutMode: "VERTICAL", itemSpacing: 0, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0,
      absoluteBoundingBox: { x: 5, y: 6, width: 100, height: 100 }, children: [flowKid, absKid] };
    const stack = await api.serialize(autoParent, 0, false);
    const stackChildren = must(stack.children, "stack.children");
    const flowOut = must(stackChildren[0], "stack.children[0]");
    const absOut = must(stackChildren[1], "stack.children[1]");
    ok("a flow child of an auto-layout parent keeps w/h", flowOut.box?.w === 100 && flowOut.box?.h === 20);
    ok("but drops box.x/y — the container decides placement", flowOut.box !== undefined && flowOut.box.x === undefined && flowOut.box.y === undefined);
    // The exceptions have to survive, or absolutely-positioned overlays lose their only placement data.
    ok("an ABSOLUTE child keeps box.x/y", absOut.box?.x === 40 && absOut.box?.y === 80);
    const looseParent = { type: "FRAME", name: "Canvas", visible: true, id: "bx:l", width: 100, height: 100,
      layoutMode: "NONE", children: [boxed("loose")] };
    const loose = await api.serialize(looseParent, 0, false);
    const looseBox = must(must(loose.children, "loose.children")[0], "loose.children[0]").box;
    ok("a child of a NON-auto-layout parent keeps box.x/y", looseBox?.x === 40 && looseBox?.y === 80);
    // The export ROOT has no parent in the doc, so its own page-space origin is the only anchor there is.
    ok("an export ROOT keeps its own box.x/y", stack.box?.x === 5 && stack.box?.y === 6);
  },
}, {
  // ---- widthMode/heightMode: emit only the non-default values ----
  name: "widthMode/heightMode: emit only the non-default values",
  async run() {
    const { api } = world();
    const sizing = (h: string, v: string): FakeNode => ({ type: "FRAME", name: "S", visible: true, id: "sz:1", width: 10, height: 10,
      layoutMode: "NONE", layoutSizingHorizontal: h, layoutSizingVertical: v, children: [] });
    const fixedBoth = await api.serialize(sizing("FIXED", "FIXED"), 0, false);
    ok("the FIXED default emits neither key", fixedBoth.widthMode === undefined && fixedBoth.heightMode === undefined);
    const sizedFill = await api.serialize(sizing("FILL", "HUG"), 0, false);
    ok("FILL/HUG (the values that change the CSS) still emit", sizedFill.widthMode === "fill" && sizedFill.heightMode === "hug");
  },
}, {
  // ---- numberOfFixedChildren: sticky headers/footers/FABs ----
  name: "numberOfFixedChildren: sticky headers/footers/FABs",
  async run() {
    const { api } = world();
    const stickyFrame = { type: "FRAME", name: "Screen", visible: true, id: "fx:1", width: 375, height: 800,
      layoutMode: "NONE", overflowDirection: "VERTICAL", numberOfFixedChildren: 2, children: [] };
    const sticky = await api.serialize(stickyFrame, 0, false);
    ok("numberOfFixedChildren -> fixedChildren", sticky.fixedChildren === 2);
    const plainFrame = await api.serialize(plainFrameNode(), 0, false);
    ok("and is omitted at the 0 default (it is on every frame)", plainFrame.fixedChildren === undefined);
  },
}, {
  // ---- exportSettings: the designer's own asset intent ----
  name: "exportSettings: the designer's own asset intent",
  async run() {
    const { api } = world();
    const exportNode = await api.serialize({ type: "FRAME", name: "Logo", visible: true, id: "ex:1",
      width: 40, height: 40, layoutMode: "NONE", children: [],
      exportSettings: [
        { format: "SVG", suffix: "", constraint: { type: "SCALE", value: 1 } },
        { format: "PNG", suffix: "@3x", constraint: { type: "SCALE", value: 3 } },
      ] }, 0, false);
    ok("exportSettings captured, format lowercased", Array.isArray(exportNode.exportSettings) && exportNode.exportSettings[0]?.format === "svg");
    const es = must(exportNode.exportSettings, "exportNode.exportSettings");
    ok("the density suffix + scale survive", es[1]?.suffix === "@3x" && es[1]?.constraint?.value === 3);
    ok("the SCALE-1 default carries no intent and is omitted", must(es[0], "es[0]").constraint === undefined);
    // `plainFrame` is the numberOfFixedChildren section's frame with no presets, serialized here in this world.
    const plainFrame = await api.serialize(plainFrameNode(), 0, false);
    ok("a node with no presets emits nothing", plainFrame.exportSettings === undefined);
  },
}, {
  // ---- skew: the sheared transform the decomposition keeps ----
  name: "skew: the sheared transform the decomposition keeps",
  async run() {
    const { api } = world();
    const xf = (m: number[][]): FakeNode => ({ type: "FRAME", name: "T", visible: true, id: "sk:1", width: 10, height: 10,
      layoutMode: "NONE", relativeTransform: m, children: [] });
    const skewed = await api.serialize(xf([[1, 0.5, 0], [0, 1, 0]]), 0, false);
    ok("shear in relativeTransform -> skew (degrees, CSS skewX)", skewed.skew === 26.57);
    ok("a sheared node is not mistaken for a flip", skewed.flipped === undefined);
    // A pure rotation shears by exactly 0 — the decomposition must not manufacture a skew for it.
    const rot = Math.PI / 6;
    const rotated = await api.serialize(xf([[Math.cos(rot), -Math.sin(rot), 0], [Math.sin(rot), Math.cos(rot), 0]]), 0, false);
    ok("a pure rotation emits NO skew", rotated.skew === undefined);
    const flippedNode = await api.serialize(xf([[-1, 0, 0], [0, 1, 0]]), 0, false);
    ok("a pure flip still reads as flipped, with no skew", flippedNode.flipped === true && flippedNode.skew === undefined);
  },
}, {
  // ---- the 3D transform (Figma beta): transformOrigin, transform3d, scene3d ----
  name: "3D transform: transformOrigin / transform3d / scene3d, only when not Figma's default",
  async run() {
    const { api } = world();
    const pct = (value: number) => ({ unit: "PERCENT", value });
    const px = (value: number) => ({ unit: "PIXELS", value });
    const node = (extra: FakeNode): FakeNode => Object.assign({ type: "FRAME", name: "Card", visible: true, id: "t3:1",
      width: 160, height: 100, layoutMode: "NONE", children: [] }, extra);
    const read = (extra: FakeNode) => api.serialize(node(extra), 0, false);

    // Figma's defaults (centre origin, NONE, null) emit nothing, and neither does a Figma without the properties.
    const defaults = await read({ transformOrigin: { x: pct(50), y: pct(50) }, transform3d: { type: "NONE" }, scene3d: null });
    ok("default origin / NONE / null scene emit nothing",
      defaults.transformOrigin === undefined && defaults.transform3d === undefined && defaults.scene3d === undefined);
    const older = await read({});
    ok("a Figma without the beta properties emits nothing",
      older.transformOrigin === undefined && older.transform3d === undefined && older.scene3d === undefined);

    // A hinge origin: left edge in px, vertical centre in percent; both axes written, units lower-cased.
    const hinge = await read({ transformOrigin: { x: px(0), y: pct(50) } });
    ok("a non-default origin round-trips with both axes",
      JSON.stringify(hinge.transformOrigin) === '{"x":{"unit":"pixels","value":0},"y":{"unit":"percent","value":50}}');
    const offCentre = await read({ transformOrigin: { x: pct(50), y: pct(12.3456) } });
    ok("one off-centre axis is enough, the value rounded",
      JSON.stringify(offCentre.transformOrigin) === '{"x":{"unit":"percent","value":50},"y":{"unit":"percent","value":12.35}}');
    const odd = await read({ transformOrigin: { x: { unit: "EM", value: 1 }, y: pct(0) } });
    ok("an unknown unit drops the whole origin (no half origin)", odd.transformOrigin === undefined);

    // FIXED_ORDER keeps every number (zeros too); the true-by-default flags appear only when false.
    const fixed = await read({ transform3d: { type: "FIXED_ORDER", translateZ: 40, rotateX: 0, rotateY: 30.004, rotateZ: 0 } });
    ok("FIXED_ORDER round-trips with all four numbers",
      JSON.stringify(fixed.transform3d) === '{"type":"fixed_order","translateZ":40,"rotateX":0,"rotateY":30,"rotateZ":0}');
    const flags = await read({ transform3d: { type: "FIXED_ORDER", translateZ: 0, rotateX: 180, rotateY: 0, rotateZ: 0, backfaceVisible: false, visible: false } });
    ok("backfaceVisible:false and visible:false are kept",
      JSON.stringify(flags.transform3d) === '{"type":"fixed_order","translateZ":0,"rotateX":180,"rotateY":0,"rotateZ":0,"backfaceVisible":false,"visible":false}');
    const trueFlags = await read({ transform3d: { type: "FIXED_ORDER", translateZ: 1, rotateX: 0, rotateY: 0, rotateZ: 0, backfaceVisible: true, visible: true } });
    ok("true flags (the defaults) are omitted", JSON.stringify(trueFlags.transform3d) === '{"type":"fixed_order","translateZ":1,"rotateX":0,"rotateY":0,"rotateZ":0}');
    const free = await read({ transform3d: { type: "FREEFORM", backfaceVisible: false } });
    ok("FREEFORM: its type and flags (the API gives no matrix)", JSON.stringify(free.transform3d) === '{"type":"freeform","backfaceVisible":false}');

    // A configured scene, and one with its perspective switched off.
    const scene = await read({ scene3d: { perspective: 800, preserve3d: true } });
    ok("scene3d round-trips", JSON.stringify(scene.scene3d) === '{"perspective":800,"preserve3d":true}');
    const sceneOff = await read({ scene3d: { perspective: -1, preserve3d: false, visible: false } });
    ok("a scene with perspective off keeps the stored value and visible:false",
      JSON.stringify(sceneOff.scene3d) === '{"perspective":-1,"preserve3d":false,"visible":false}');

    // A beta getter that throws is tolerated: the field is absent and the rest of the node still reads.
    const throwing = node({ rotation: 15 });
    for (const key of ["transformOrigin", "transform3d", "scene3d"]) {
      Object.defineProperty(throwing, key, { enumerable: true, configurable: true, get() { throw new Error("in get_" + key + ": not supported"); } });
    }
    const tolerated = await api.serialize(throwing, 0, false);
    ok("throwing getters: no 3D fields, the node still serializes",
      tolerated.transformOrigin === undefined && tolerated.transform3d === undefined && tolerated.scene3d === undefined && tolerated.rotation === 15);
  },
}, {
  // ---- an asset leaf's 3D pose is drawn into its file, so it moves under sourceTransform ----
  name: "3D transform on an asset leaf moves under sourceTransform; a geometry leaf and a frame keep it bare",
  async run() {
    // Measured live: exportAsync of a STAR at rotateY 60 returns an SVG sized to the posed bounds that wraps the
    // flat path in a foreignObject carrying the CSS rotateY — the pose is already in the file.
    const solid = [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }];
    const square = [{ data: "M0 0L16 0L16 16L0 16L0 0Z", windingRule: "NONZERO" }];
    const pose = { type: "FIXED_ORDER", translateZ: 0, rotateX: 0, rotateY: 60, rotateZ: 0 };
    const hinge = { x: { unit: "PIXELS", value: 0 }, y: { unit: "PIXELS", value: 0 } };
    const star = { type: "STAR", name: "star", visible: true, id: "t3a:1", width: 58, height: 55, fills: solid,
      exportAsync: async () => "<svg width=\"29\" height=\"55\"><foreignObject data-figma-3d=\"true\"/></svg>", transform3d: pose, transformOrigin: hinge };
    const geo = { type: "VECTOR", name: "star-geo", visible: true, id: "t3a:2", width: 16, height: 16, fills: solid, fillGeometry: square,
      exportAsync: async () => { throw new Error("could not be exported"); }, transform3d: pose };
    const host = { type: "FRAME", name: "Host", visible: true, id: "t3a:0", width: 200, height: 100, layoutMode: "NONE",
      exportAsync: async () => new Uint8Array([137, 80, 78, 71]), transform3d: pose, children: [star, geo] };
    const { api } = world({ selection: [host] });
    const run = await api.collectSelection({ css: false });
    const root = must(run.screen.nodes[0], "host");
    const [aStar, aGeo] = [root.children?.[0], root.children?.[1]];
    ok("an asset leaf: sourceTransform.transform3d and .transformOrigin carry the pose, no bare transform3d/transformOrigin",
      typeof aStar?.asset === "string"
        && JSON.stringify(aStar.sourceTransform) === '{"transform3d":{"type":"fixed_order","translateZ":0,"rotateX":0,"rotateY":60,"rotateZ":0},"transformOrigin":{"x":{"unit":"pixels","value":0},"y":{"unit":"pixels","value":0}}}'
        && aStar.transform3d === undefined && aStar.transformOrigin === undefined);
    ok("a geometry leaf keeps the bare transform3d (paths are the flat local shape), no sourceTransform",
      !!aGeo?.geometry && aGeo.transform3d?.type === "fixed_order" && aGeo.transform3d.rotateY === 60 && aGeo.sourceTransform === undefined);
    ok("a non-asset frame keeps the bare transform3d, no sourceTransform",
      root.asset === undefined && root.transform3d?.rotateY === 60 && root.sourceTransform === undefined);
  },
}];

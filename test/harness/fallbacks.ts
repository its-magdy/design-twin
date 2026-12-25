// [FALLBACKS] the opt-in `fallbacks` read: a visible node whose look code cannot express (a noise/glass/texture/shader
// effect, a shader paint, a progressive blur, a diamond gradient, a linear-burn/dodge blend, text on a path) gets a 2x
// PNG render of itself as `fallback`, next to its normal fields. Off by default; never for a hidden node; the tree's
// structure is the same with or without it. Names are invented.
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import { MIXED, type FakeNode } from "../fake-figma.ts";
import type { IrNode } from "../../bridge/src/doc-types.ts";
import { fallbackRisks } from "../../bridge/src/fallback-risk.ts";
import type { Case } from "./helpers.ts";
import { world } from "./scene.ts";

/** A PNG-signed byte string unique to `id`, so two nodes' renders never dedupe by accident. */
const png = (id: string): Uint8Array => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...Array.from(id, (c) => c.charCodeAt(0))]);
interface ExportCall { id: string; settings: unknown }

/** A frame carrying `extra` (an effect, a paint, a blend), with one text child, that records every exportAsync call. */
function card(id: string, extra: Record<string, unknown>, calls: ExportCall[], over: Record<string, unknown> = {}): FakeNode {
  return {
    type: "FRAME", name: "Promo card", visible: true, id, width: 120, height: 80, layoutMode: "NONE",
    fills: [{ type: "SOLID", visible: true, color: { r: 1, g: 1, b: 1 }, opacity: 1 }],
    ...extra,
    children: [{ type: "TEXT", name: "Title", visible: true, id: id + "-t", characters: "Hello", width: 40, height: 16, fontSize: 14,
      fontName: { family: "Inter", style: "Regular" }, fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }] }],
    exportAsync: async (settings: unknown) => { calls.push({ id, settings }); return png(id); },
    ...over,
  };
}
const NOISE = { effects: [{ type: "NOISE", visible: true, noiseType: "MONOTONE", color: { r: 0, g: 0, b: 0, a: 1 }, density: 0.5, noiseSize: 1, opacity: 0.3, blendMode: "NORMAL" }] };
const findNode = (nodes: readonly IrNode[] | undefined, id: string): IrNode | undefined => {
  for (const n of nodes || []) { if (n.id === id) return n; const c = findNode(n.children, id); if (c) return c; }
  return undefined;
};
const strip = (n: IrNode): string => JSON.stringify(n, (k, v: unknown) => (k === "fallback" ? undefined : v));

export const cases: Case[] = [{
  name: "[FALLBACKS] fallbackRisks names each risk code cannot express, and nothing else",
  async run() {
    // Exactly the one risk: a check by `.includes` would let a rule that also fires for something else pass.
    const has = (n: Partial<IrNode>, risk: string) => JSON.stringify(fallbackRisks({ type: "FRAME", ...n })) === JSON.stringify([risk]);
    ok("[FALLBACKS] a noise effect", has({ effects: [{ type: "noise" }] }, "noise"));
    ok("[FALLBACKS] a glass effect", has({ effects: [{ type: "glass" }] }, "glass"));
    ok("[FALLBACKS] a texture effect", has({ effects: [{ type: "texture" }] }, "texture"));
    ok("[FALLBACKS] a shader effect", has({ effects: [{ type: "shader" }] }, "shader"));
    ok("[FALLBACKS] a shader fill", has({ fills: [{ type: "shader" }] }, "shader"));
    ok("[FALLBACKS] a shader stroke paint", has({ strokes: { paints: [{ type: "shader" }] } }, "shader"));
    ok("[FALLBACKS] a progressive blur", has({ effects: [{ type: "layer_blur", radius: 4, blurType: "progressive" }] }, "progressive-blur"));
    ok("[FALLBACKS] a progressive background blur", has({ effects: [{ type: "background_blur", radius: 4, blurType: "progressive" }] }, "progressive-blur"));
    ok("[FALLBACKS] a diamond gradient fill", has({ fills: [{ type: "gradient", kind: "GRADIENT_DIAMOND" }] }, "diamond-gradient"));
    ok("[FALLBACKS] a diamond gradient stroke", has({ strokes: { paints: [{ type: "gradient", kind: "GRADIENT_DIAMOND" }] } }, "diamond-gradient"));
    ok("[FALLBACKS] a linear-burn node blend", has({ blendMode: "linear_burn" }, "linear-burn"));
    ok("[FALLBACKS] a linear-dodge paint blend", has({ fills: [{ type: "solid", color: "#ff0000", blend: "linear_dodge" }] }, "linear-dodge"));
    ok("[FALLBACKS] a linear-burn shadow blend", has({ effects: [{ type: "drop_shadow", radius: 4, blendMode: "linear_burn" }] }, "linear-burn"));
    ok("[FALLBACKS] text on a path", has({ type: "TEXT_PATH" }, "text-path"));
    const calm: IrNode = { type: "FRAME", name: "Calm", id: "c:1", fills: [{ type: "gradient", kind: "GRADIENT_LINEAR" }, { type: "solid", color: "#000", blend: "multiply" }],
      strokes: { colors: ["#000"], weight: 1 }, effects: [{ type: "drop_shadow", radius: 4 }, { type: "layer_blur", radius: 4 }, { type: "background_blur", radius: 8 }],
      blendMode: "multiply", cornerSmoothing: 0.6, radius: 8 };
    const none = fallbackRisks(calm);
    ok(`[FALLBACKS] a linear gradient, a multiply blend, plain shadows/blurs and corner smoothing are no risk (got ${JSON.stringify(none)})`, none.length === 0);
    ok("[FALLBACKS] a linear-burn SOLID stroke (its blend passed from the raw strokes)",
      JSON.stringify(fallbackRisks({ type: "FRAME", strokes: { colors: ["#f00"] } }, ["linear_burn"])) === '["linear-burn"]');
    ok("[FALLBACKS] a multiply solid stroke is none", fallbackRisks({ type: "FRAME", strokes: { colors: ["#f00"] } }, ["multiply"]).length === 0);
    const two = fallbackRisks({ type: "FRAME", effects: [{ type: "noise" }, { type: "noise" }], fills: [{ type: "gradient", kind: "GRADIENT_DIAMOND" }] });
    ok(`[FALLBACKS] each risk is named once, in a fixed order (got ${JSON.stringify(two)})`, JSON.stringify(two) === JSON.stringify(["noise", "diamond-gradient"]));
  },
}, {
  name: "[FALLBACKS] off by default: no fallback, no extra render",
  async run() {
    const calls: ExportCall[] = [];
    const { api } = world({ selection: [card("fb:1", NOISE, calls)] });
    const r = await api.collectSelection({});
    const n = must(r.screen.nodes[0], "nodes[0]");
    ok("[FALLBACKS] no `fallback` without the read", n.fallback === undefined);
    ok("[FALLBACKS] no fallback asset", !r.assets.some((a) => a.kind === "fallback"));
    ok(`[FALLBACKS] only the reference render ran (got ${calls.length})`, calls.length === 1);
    ok("[FALLBACKS] the manifest does not list the read", !must(r.screen.manifest.reads, "reads").includes("fallbacks"));
  },
}, {
  name: "[FALLBACKS] a risky container gets a 2x PNG of its own box, and keeps its children",
  async run() {
    const calls: ExportCall[] = [];
    const { api } = world({ selection: [card("fb:2", NOISE, calls)] });
    const plain = await api.collectSelection({});
    calls.length = 0;
    const r = await api.collectSelection({ fallbacks: true });
    const n = must(r.screen.nodes[0], "nodes[0]");
    ok(`[FALLBACKS] the node points at its render (got ${String(n.fallback)})`, n.fallback === "assets/fb_2_fallback.png");
    const a = r.assets.find((x) => x.kind === "fallback");
    ok("[FALLBACKS] the asset is registered as a fallback PNG under the same name",
      !!a && a.file === "fb_2_fallback.png" && a.format === "png" && a.id === "fb:2:fallback" && typeof a.base64 === "string" && a.base64.length > 0);
    const own = calls.filter((c) => c.id === "fb:2");
    const settings = JSON.stringify(own.map((c) => c.settings));
    // Over Figma's render bounds (no useAbsoluteBounds): a live check found text on a path cut off by a box-only render.
    ok(`[FALLBACKS] rendered as PNG at 2x over the render bounds (calls ${settings})`,
      own.some((c) => JSON.stringify(c.settings) === JSON.stringify({ format: "PNG", constraint: { type: "SCALE", value: 2 } })));
    ok("[FALLBACKS] the children are still read (the node is not flattened)", findNode(n.children, "fb:2-t") !== undefined);
    ok("[FALLBACKS] apart from `fallback` the tree is the same as without the read",
      strip(n) === strip(must(plain.screen.nodes[0], "plain.nodes[0]")));
    ok("[FALLBACKS] the manifest lists the read", must(r.screen.manifest.reads, "reads").includes("fallbacks"));
  },
}, {
  name: "[FALLBACKS] only risky, visible nodes are rendered",
  async run() {
    const calls: ExportCall[] = [];
    const plainChild = card("fb:p", { effects: [{ type: "DROP_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 0.2 }, offset: { x: 0, y: 2 }, radius: 4, spread: 0, blendMode: "NORMAL" }] }, calls);
    const hiddenChild = card("fb:h", NOISE, calls, { visible: false });
    const underHidden = card("fb:u", {}, calls, { visible: false, children: [card("fb:u1", NOISE, calls)] });
    const diamond = card("fb:d", { fills: [{ type: "GRADIENT_DIAMOND", visible: true, gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }], gradientTransform: [[1, 0, 0], [0, 1, 0]] }] }, calls);
    const burn = card("fb:b", { blendMode: "LINEAR_BURN" }, calls);
    const root = card("fb:r", {}, calls, { children: [plainChild, hiddenChild, underHidden, diamond, burn] });
    const { api } = world({ selection: [root] });
    const r = await api.collectSelection({ fallbacks: true });
    const nodes = r.screen.nodes;
    ok("[FALLBACKS] a plain root gets none", must(nodes[0], "root").fallback === undefined);
    ok("[FALLBACKS] a plain drop shadow gets none", must(findNode(nodes, "fb:p"), "fb:p").fallback === undefined);
    ok("[FALLBACKS] a hidden risky node gets none (Figma renders nothing)", must(findNode(nodes, "fb:h"), "fb:h").fallback === undefined);
    ok("[FALLBACKS] a risky node under a hidden ancestor gets none", must(findNode(nodes, "fb:u1"), "fb:u1").fallback === undefined);
    ok("[FALLBACKS] a diamond gradient gets one", must(findNode(nodes, "fb:d"), "fb:d").fallback === "assets/fb_d_fallback.png");
    const b = must(findNode(nodes, "fb:b"), "fb:b");
    ok(`[FALLBACKS] a linear-burn node gets one (blendMode ${String(b.blendMode)}, fallback ${String(b.fallback)})`, b.fallback === "assets/fb_b_fallback.png");
    const rendered = new Set(calls.map((c) => c.id));
    ok(`[FALLBACKS] no render for the plain or hidden nodes (rendered ${[...rendered].join(",")})`,
      !rendered.has("fb:p") && !rendered.has("fb:h") && !rendered.has("fb:u") && !rendered.has("fb:u1"));
  },
}, {
  name: "[FALLBACKS] an asset leaf keeps its asset and gets a fallback too; a failed render warns and leaves no pointer",
  async run() {
    const calls: ExportCall[] = [];
    const vec: FakeNode = { type: "VECTOR", name: "glow", visible: true, id: "fb:v", width: 16, height: 16,
      fills: [{ type: "GRADIENT_DIAMOND", visible: true, gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }], gradientTransform: [[1, 0, 0], [0, 1, 0]] }],
      exportAsync: async (s: { format?: string }) => { calls.push({ id: "fb:v", settings: s }); return s && s.format === "SVG_STRING" ? "<svg><path d=\"M0 0\"/></svg>" : png("fb:v"); } };
    const broken = card("fb:x", NOISE, calls, { exportAsync: async () => { throw new Error("render refused"); } });
    const root = card("fb:r2", {}, calls, { children: [vec, broken] });
    const { api } = world({ selection: [root] });
    const r = await api.collectSelection({ fallbacks: true });
    const v = must(findNode(r.screen.nodes, "fb:v"), "fb:v");
    ok(`[FALLBACKS] the vector keeps its SVG (got ${String(v.asset)})`, typeof v.asset === "string" && /\.svg$/.test(v.asset));
    ok(`[FALLBACKS] and gets a PNG fallback (got ${String(v.fallback)})`, v.fallback === "assets/fb_v_fallback.png");
    const x = must(findNode(r.screen.nodes, "fb:x"), "fb:x");
    ok("[FALLBACKS] a failed render leaves no pointer", x.fallback === undefined);
    ok("[FALLBACKS] and is warned, naming the node",
      r.screen.manifest.warnings.some((w) => /fallback/i.test(w) && w.includes("fb:x") && /render refused/.test(w)));
  },
}, {
  name: "[FALLBACKS] --no-assets still renders an asked-for fallback",
  async run() {
    const calls: ExportCall[] = [];
    const { api } = world({ selection: [card("fb:n", NOISE, calls)] });
    const r = await api.collectSelection({ fallbacks: true, skipAssets: true });
    ok("[FALLBACKS] the fallback is there", must(r.screen.nodes[0], "nodes[0]").fallback === "assets/fb_n_fallback.png");
  },
}, {
  name: "[FALLBACKS] a solid linear-burn stroke, text on a path, a glass effect, and --no-assets on a vector leaf",
  async run() {
    const calls: ExportCall[] = [];
    const stroke = card("fb:k", { strokes: [{ type: "SOLID", visible: true, color: { r: 1, g: 0, b: 0 }, opacity: 1, blendMode: "LINEAR_BURN" }], strokeWeight: 2 }, calls);
    const glass = card("fb:g", { effects: [{ type: "GLASS", visible: true, lightIntensity: 0.5, lightAngle: 45, refraction: 0.2, depth: 4, dispersion: 0.1, radius: 8 }] }, calls);
    const textPath: FakeNode = { type: "TEXT_PATH", name: "Curve", visible: true, id: "fb:tp", characters: "On a curve", width: 80, height: 40, fontSize: 12,
      fontName: { family: "Inter", style: "Regular" }, fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
      vectorPaths: [{ windingRule: "NONZERO", data: "M 0 40 Q 40 0 80 40" }], textPathStartData: { segment: 0, position: 0 },
      exportAsync: async (st: unknown) => { calls.push({ id: "fb:tp", settings: st }); return png("fb:tp"); } };
    const vec: FakeNode = { type: "VECTOR", name: "glow", visible: true, id: "fb:vv", width: 16, height: 16,
      fills: [{ type: "GRADIENT_DIAMOND", visible: true, gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }], gradientTransform: [[1, 0, 0], [0, 1, 0]] }],
      exportAsync: async (st: { format?: string }) => { calls.push({ id: "fb:vv", settings: st }); return png("fb:vv"); } };
    const root = card("fb:r4", {}, calls, { children: [stroke, glass, textPath, vec] });
    const { api } = world({ selection: [root] });
    const r = await api.collectSelection({ fallbacks: true });
    ok("[FALLBACKS] a solid linear-burn stroke gets one", must(findNode(r.screen.nodes, "fb:k"), "fb:k").fallback === "assets/fb_k_fallback.png");
    ok("[FALLBACKS] a glass card gets one", must(findNode(r.screen.nodes, "fb:g"), "fb:g").fallback === "assets/fb_g_fallback.png");
    const tp = must(findNode(r.screen.nodes, "fb:tp"), "fb:tp");
    ok(`[FALLBACKS] text on a path gets one (got ${String(tp.fallback)})`, tp.fallback === "assets/fb_tp_fallback.png");
    const skip = await api.collectSelection({ fallbacks: true, skipAssets: true });
    const v = must(findNode(skip.screen.nodes, "fb:vv"), "fb:vv");
    ok(`[FALLBACKS] --no-assets: the vector stays a skipped leaf AND gets its fallback (assetSkipped ${String(v.assetSkipped)}, fallback ${String(v.fallback)})`,
      v.assetSkipped === true && v.asset === undefined && v.fallback === "assets/fb_vv_fallback.png");
  },
}, {
  name: "[FALLBACKS] an image leaf whose bytes match a parent's render stays a shipped asset",
  async run() {
    const calls: ExportCall[] = [];
    const photo: FakeNode = { type: "RECTANGLE", name: "Photo", visible: true, id: "fb:ph", width: 40, height: 40,
      fills: [{ type: "IMAGE", visible: true, scaleMode: "FILL", imageHash: "abc123" }], exportAsync: async () => png("same") };
    const noisy = card("fb:nz", NOISE, calls, { exportAsync: async () => png("same"), children: [photo] });
    const { api } = world({ selection: [card("fb:r5", {}, calls, { children: [noisy] })] });
    const r = await api.collectSelection({ fallbacks: true });
    const ph = must(findNode(r.screen.nodes, "fb:ph"), "fb:ph");
    ok(`[FALLBACKS] the photo points at its own asset, not the render (got ${String(ph.asset)})`, ph.asset === "assets/Photo.png");
    const rec = r.assets.find((a) => a.file === "Photo.png");
    ok("[FALLBACKS] …registered as a plain asset (no kind)", !!rec && rec.kind === undefined);
    ok("[FALLBACKS] the render is its own fallback record", r.assets.some((a) => a.kind === "fallback" && a.file === "fb_nz_fallback.png"));
  },
}, {
  name: "[FALLBACKS] a flattened container gets one when a visible layer inside it is a risk",
  async run() {
    const calls: ExportCall[] = [];
    const vecChild = (id: string, extra: Record<string, unknown>): FakeNode => ({ type: "VECTOR", name: "shape", visible: true, id, width: 16, height: 16,
      fills: [{ type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1 }], exportAsync: async () => "<svg/>", ...extra });
    // Icon-named, <=96px, no TEXT: collectAsset flattens it to one SVG, so its children are never serialized.
    const icon = (id: string, kids: FakeNode[]): FakeNode => ({ type: "FRAME", name: "icon/" + id, visible: true, id, width: 24, height: 24, children: kids,
      findOne: () => null, exportAsync: async (st: { format?: string }) => { calls.push({ id, settings: st }); return st && st.format === "SVG_STRING" ? "<svg><path d=\"M0 0\"/></svg>" : png(id); } });
    const diamondKid = icon("fi:d", [vecChild("fi:d1", { fills: [{ type: "GRADIENT_DIAMOND", visible: true, gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }], gradientTransform: [[1, 0, 0], [0, 1, 0]] }] })]);
    const burnKid = icon("fi:b", [vecChild("fi:b1", { blendMode: "LINEAR_BURN" })]);
    const noiseDeep = icon("fi:n", [{ type: "GROUP", name: "g", visible: true, id: "fi:n1", width: 16, height: 16,
      children: [vecChild("fi:n2", { effects: [{ type: "NOISE", visible: true, noiseType: "MONOTONE", color: { r: 0, g: 0, b: 0, a: 1 }, density: 0.5, noiseSize: 1, blendMode: "NORMAL" }] })] }]);
    const plainKid = icon("fi:p", [vecChild("fi:p1", { effects: [{ type: "DROP_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 0.2 }, offset: { x: 0, y: 1 }, radius: 2, spread: 0, blendMode: "NORMAL" }] })]);
    const hiddenKid = icon("fi:h", [vecChild("fi:h1", { visible: false, blendMode: "LINEAR_DODGE" })]);
    const { api } = world({ selection: [card("fb:r6", {}, calls, { children: [diamondKid, burnKid, noiseDeep, plainKid, hiddenKid] })] });
    const r = await api.collectSelection({ fallbacks: true });
    const at = (id: string) => must(findNode(r.screen.nodes, id), id);
    ok(`[FALLBACKS] the icon stays a flattened SVG leaf (asset ${String(at("fi:d").asset)}, children ${String(at("fi:d").children)})`,
      typeof at("fi:d").asset === "string" && at("fi:d").children === undefined);
    ok("[FALLBACKS] …with a diamond-gradient child: it gets a fallback", at("fi:d").fallback === "assets/fi_d_fallback.png");
    ok("[FALLBACKS] …with a linear-burn child: it gets a fallback", at("fi:b").fallback === "assets/fi_b_fallback.png");
    ok("[FALLBACKS] …with a noise layer two levels down: it gets a fallback", at("fi:n").fallback === "assets/fi_n_fallback.png");
    ok("[FALLBACKS] …with only a plain shadow inside: none", at("fi:p").fallback === undefined);
    ok("[FALLBACKS] …with the risky layer hidden: none", at("fi:h").fallback === undefined);
    const off = await api.collectSelection({});
    ok("[FALLBACKS] without the read, the flattened icon has none", must(findNode(off.screen.nodes, "fi:d"), "fi:d").fallback === undefined);
  },
}, {
  name: "[FALLBACKS] a text with one linear-burn range, and a flattened icon holding a linear-dodge pattern",
  async run() {
    const calls: ExportCall[] = [];
    const black = { type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1, blendMode: "NORMAL" };
    const burn = { type: "SOLID", visible: true, color: { r: 0.2, g: 0.5, b: 1 }, opacity: 1, blendMode: "LINEAR_BURN" };
    // Per-range fills read as figma.mixed on the node; the IR runs keep only each range's colour.
    const seg = (start: number, end: number, fills: unknown[]) => ({ characters: "Hello world".slice(start, end), start, end, fills,
      fontName: { family: "Inter", style: "Regular" }, fontSize: 14, fontWeight: 400, textDecoration: "NONE", textCase: "ORIGINAL",
      lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 } });
    const mixedText = (id: string, second: unknown[]): FakeNode => ({ type: "TEXT", name: "Mixed", visible: true, id, characters: "Hello world", width: 80, height: 16,
      fontSize: 14, fontName: { family: "Inter", style: "Regular" }, fills: MIXED,
      getStyledTextSegments: () => [seg(0, 6, [black]), seg(6, 11, second)],
      exportAsync: async (st: unknown) => { calls.push({ id, settings: st }); return png(id); } });
    const pattern = { type: "PATTERN", visible: true, sourceNodeId: "9:99", tileType: "RECTANGULAR", scalingFactor: 1, spacing: { x: 0, y: 0 }, horizontalAlignment: "START", blendMode: "LINEAR_DODGE" };
    const icon: FakeNode = { type: "FRAME", name: "icon/pattern", visible: true, id: "fp:i", width: 24, height: 24, findOne: () => null,
      children: [{ type: "VECTOR", name: "shape", visible: true, id: "fp:i1", width: 16, height: 16, fills: [pattern], exportAsync: async () => "<svg/>" }],
      exportAsync: async (st: { format?: string }) => { calls.push({ id: "fp:i", settings: st }); return st && st.format === "SVG_STRING" ? "<svg><path d=\"M0 0\"/></svg>" : png("fp:i"); } };
    const { api } = world({ selection: [card("fb:r7", {}, calls, { children: [mixedText("fp:t", [burn]), mixedText("fp:u", [black]), icon] })] });
    const r = await api.collectSelection({ fallbacks: true });
    const at = (id: string) => must(findNode(r.screen.nodes, id), id);
    ok(`[FALLBACKS] a text with one linear-burn range gets one (got ${String(at("fp:t").fallback)})`, at("fp:t").fallback === "assets/fp_t_fallback.png");
    ok("[FALLBACKS] a text whose ranges are all plain gets none", at("fp:u").fallback === undefined);
    ok(`[FALLBACKS] a flattened icon with a linear-dodge pattern inside gets one (got ${String(at("fp:i").fallback)})`, at("fp:i").fallback === "assets/fp_i_fallback.png");
  },
}, {
  name: "[FALLBACKS] a text recoloured part by part is judged by the paint that shows, not the layer's old one",
  async run() {
    const calls: ExportCall[] = [];
    const black = { type: "SOLID", visible: true, color: { r: 0, g: 0, b: 0 }, opacity: 1, blendMode: "NORMAL" };
    const burn = { ...black, blendMode: "LINEAR_BURN" };
    const diamond = { type: "GRADIENT_DIAMOND", visible: true, opacity: 1, blendMode: "NORMAL", gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }] };
    const text = (id: string, old: unknown[], first: unknown[], second: unknown[]): FakeNode => ({ type: "TEXT", name: "T", visible: true, id, characters: "ab", width: 80, height: 16,
      fontSize: 14, fontName: { family: "Inter", style: "Regular" }, fills: old,
      getStyledTextSegments: () => [first, second].map((fills, i) => ({ characters: "ab"[i], start: i, end: i + 1, fills, fontName: { family: "Inter", style: i ? "Bold" : "Regular" }, fontSize: 14 })),
      exportAsync: async (st: unknown) => { calls.push({ id, settings: st }); return png(id); } });
    const icon = (id: string, child: FakeNode): FakeNode => ({ type: "FRAME", name: "icon/x", visible: true, id, width: 24, height: 24, findOne: () => null, children: [child],
      exportAsync: async (st: { format?: string }) => { calls.push({ id, settings: st }); return st && st.format === "SVG_STRING" ? "<svg><path d=\"M0 0\"/></svg>" : png(id); } });
    const { api } = world({ selection: [card("fl:r", {}, calls, { children: [
      text("fl:was", [diamond], [black], [black]), text("fl:now", [black], [diamond], [diamond]), text("fl:part", [black], [black], [burn]), text("fl:real", [diamond], [diamond], [diamond]),
      icon("fl:i1", text("fl:c1", [diamond], [black], [black])), icon("fl:i2", text("fl:c2", [black], [black], [burn]))] })] });
    const r = await api.collectSelection({ fallbacks: true });
    const has = (id: string): boolean => must(findNode(r.screen.nodes, id), id).fallback !== undefined;
    ok("[FALLBACKS] an old diamond gradient that no longer shows gets none", !has("fl:was"));
    ok("[FALLBACKS] a diamond gradient set on every part gets one, and so does one the layer still has", has("fl:now") && has("fl:real"));
    ok("[FALLBACKS] a linear-burn part under a plain old paint gets one", has("fl:part"));
    ok("[FALLBACKS] the same inside a flattened icon", !has("fl:i1") && has("fl:i2"));
  },
}, {
  name: "[FALLBACKS] identical renders share one file",
  async run() {
    const calls: ExportCall[] = [];
    const same = (id: string) => card(id, NOISE, calls, { exportAsync: async () => png("same") });
    const root = card("fb:r3", {}, calls, { children: [same("fb:s1"), same("fb:s2")] });
    const { api } = world({ selection: [root] });
    const r = await api.collectSelection({ fallbacks: true });
    const s1 = must(findNode(r.screen.nodes, "fb:s1"), "fb:s1"), s2 = must(findNode(r.screen.nodes, "fb:s2"), "fb:s2");
    ok(`[FALLBACKS] both point at the first one's file (got ${String(s1.fallback)}, ${String(s2.fallback)})`,
      s1.fallback === "assets/fb_s1_fallback.png" && s2.fallback === s1.fallback);
    const fb = r.assets.filter((a) => a.kind === "fallback");
    ok("[FALLBACKS] one asset, naming both nodes in `from`",
      fb.length === 1 && JSON.stringify(must(fb[0], "fb[0]").from) === JSON.stringify(["fb:s1:fallback", "fb:s2:fallback"]));
  },
}];

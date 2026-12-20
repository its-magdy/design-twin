// [FALLBACKS] the opt-in `fallbacks` read: a visible node whose look code cannot express (a noise/glass/texture/shader
// effect, a shader paint, a progressive blur, a diamond gradient, a linear-burn/dodge blend, text on a path) gets a 2x
// PNG render of itself as `fallback`, next to its normal fields. Off by default; never for a hidden node; the tree's
// structure is the same with or without it. Names are invented.
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import type { FakeNode } from "../fake-figma.ts";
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
    const has = (n: Partial<IrNode>, risk: string) => fallbackRisks({ type: "FRAME", ...n }).includes(risk as never);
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
    ok(`[FALLBACKS] rendered as PNG at 2x over the node's own bounds (calls ${settings})`,
      own.some((c) => JSON.stringify(c.settings) === JSON.stringify({ format: "PNG", constraint: { type: "SCALE", value: 2 }, useAbsoluteBounds: true })));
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

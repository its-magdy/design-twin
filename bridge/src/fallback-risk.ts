// fallback-risk.ts — which nodes the opt-in `fallbacks` read renders to a PNG.
//
// A node is a precision risk when part of its look has no code equivalent on any platform, so a builder can only
// approximate it or use a picture of it: a noise, glass, texture or shader effect, a shader paint, a progressive
// blur, a diamond gradient, a linear-burn or linear-dodge blend (no CSS mix-blend-mode, no SwiftUI/Compose blend),
// and text set on a path. The audit (design-to-code/audit.ts) reports most of these per platform; this is the
// platform-free set the plugin renders under `--fallbacks`.
//
// Left out on purpose: corner smoothing (iOS draws continuous corners natively, and elsewhere the audit's advice is
// a plain radius, so a picture is never the only way), and plain shadows, blurs, gradients and blends, which every
// target can draw.
//
// Read off the node's IR (what serialize() has already built), so the rule is one pure function the plugin and a
// test can share. Dependency-free and ES2019 (no `?.`/`??`): esbuild inlines it into the plugin bundle.
import type { Effect, IrNode, Paint } from "./doc-types.ts";

/** A reason a node gets a fallback render, in the fixed order `fallbackRisks` lists them. */
export type FallbackRisk = "noise" | "glass" | "texture" | "shader" | "progressive-blur" | "diamond-gradient" | "linear-burn" | "linear-dodge" | "text-path";
const ORDER: readonly FallbackRisk[] = ["noise", "glass", "texture", "shader", "progressive-blur", "diamond-gradient", "linear-burn", "linear-dodge", "text-path"];

type RiskInput = Pick<IrNode, "type"> & Partial<Pick<IrNode, "fills" | "strokes" | "effects" | "blendMode">>;

function blendRisk(mode: string | undefined, add: (r: FallbackRisk) => void): void {
  if (mode === "linear_burn") add("linear-burn");
  else if (mode === "linear_dodge") add("linear-dodge");
}

function paintRisks(paints: readonly Paint[] | undefined, add: (r: FallbackRisk) => void): void {
  if (!paints) return;
  for (const p of paints) {
    if (!p) continue;
    if (p.type === "shader") add("shader");
    if (p.type === "gradient" && p.kind === "GRADIENT_DIAMOND") add("diamond-gradient");
    blendRisk(p.blend, add);
  }
}

function effectRisks(effects: readonly Effect[] | undefined, add: (r: FallbackRisk) => void): void {
  if (!effects) return;
  for (const e of effects) {
    if (!e) continue;
    switch (e.type) {
      case "noise": add("noise"); blendRisk(e.blendMode, add); break;
      case "glass": add("glass"); break;
      case "texture": add("texture"); break;
      case "shader": add("shader"); break;
      case "layer_blur": case "background_blur": if (e.blurType === "progressive") add("progressive-blur"); break;
      case "drop_shadow": case "inner_shadow": blendRisk(e.blendMode, add); break;
      default: break;
    }
  }
}

/** The reasons `node` needs a fallback render — empty when code can draw all of it. Each reason once, in ORDER.
 *  `solidStrokeBlends`: the lowercased blend modes of the node's visible SOLID strokes. The IR keeps a solid stroke
 *  as a bare hex in `strokes.colors`, so its blend is not on `node`; the plugin passes it from the raw strokes. */
export function fallbackRisks(node: RiskInput, solidStrokeBlends?: readonly string[]): FallbackRisk[] {
  const found = new Set<FallbackRisk>();
  const add = (r: FallbackRisk): void => { found.add(r); };
  paintRisks(node.fills, add);
  if (node.strokes) paintRisks(node.strokes.paints, add);
  if (solidStrokeBlends) for (const b of solidStrokeBlends) blendRisk(b, add);
  effectRisks(node.effects, add);
  blendRisk(node.blendMode, add);
  if (node.type === "TEXT_PATH") add("text-path");
  return ORDER.filter((r) => found.has(r));
}

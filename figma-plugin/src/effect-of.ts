// A shadow or a blur of a spec (bridge/src/tree-spec.ts EffectSpec, the read's effect fields) as Figma's Effect: what an
// effect style's `effects` (sources.ts, creates.ts) and a tree spec node's `effects` (tree.ts) are set to.
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import type { EffectSpec } from "../../bridge/src/tree-spec.ts";

export function effectOf(e: EffectSpec): Effect {
  if (!("color" in e)) return { type: e.type === "layer_blur" ? "LAYER_BLUR" : "BACKGROUND_BLUR", blurType: "NORMAL", radius: e.radius, visible: true };
  const c = parseHexColor(e.color);
  const color: RGBA = c ? { r: c.r, g: c.g, b: c.b, a: c.a === undefined ? 1 : c.a } : { r: 0, g: 0, b: 0, a: 1 };
  const base = { color, offset: { x: e.offset.x, y: e.offset.y }, radius: e.radius, spread: e.spread === undefined ? 0 : e.spread, visible: true, blendMode: "NORMAL" as const };
  return e.type === "drop_shadow" ? { type: "DROP_SHADOW", ...base, showShadowBehindNode: e.behindNode === true } : { type: "INNER_SHADOW", ...base };
}

// --fallbacks for a FLATTENED container: an icon frame (or any container collectAsset renders as one file) becomes a
// leaf, so its children are never serialized and fallbackRisks never sees them. Its SVG can still drop a child's
// look (a diamond gradient, a linear-burn blend, a noise), so the plugin asks the same rule of each visible
// descendant here. Each raw node is mapped to just the IR fields fallbackRisks reads (bridge/src/fallback-risk.ts),
// never a second copy of the rule. Found live: a linear-burn rectangle inside a frame Figma flags as an asset.
import type { Effect as IrEffect, Paint as IrPaint } from "../../bridge/src/doc-types.ts";
import { fallbackRisks } from "../../bridge/src/fallback-risk.ts";
import { isList } from "./util";
import { leftoverPaint } from "./text-paint";

const blendOf = (m: string | undefined): string | undefined => (m && m !== "NORMAL" && m !== "PASS_THROUGH" ? m.toLowerCase() : undefined);

function paintOf(p: Paint): IrPaint | null {
  const blend = blendOf(p.blendMode);
  const base = blend ? { blend } : {};
  if (p.type === "SOLID") return { type: "solid", color: "", ...base };
  if (p.type === "SHADER") return { type: "shader", ...base };
  if (p.type === "GRADIENT_LINEAR" || p.type === "GRADIENT_RADIAL" || p.type === "GRADIENT_ANGULAR" || p.type === "GRADIENT_DIAMOND") return { type: "gradient", kind: p.type, ...base };
  if (p.type === "IMAGE" || p.type === "VIDEO") return { type: p.type === "IMAGE" ? "image" : "video", ...base };
  if (p.type === "PATTERN") return { type: "pattern", ...base };
  return null;
}

function paintsOf(v: ReadonlyArray<Paint> | typeof figma.mixed | undefined): IrPaint[] {
  if (!isList(v)) return [];
  const out: IrPaint[] = [];
  for (const p of v) {
    if (!p || p.visible === false) continue;
    const ir = paintOf(p);
    if (ir) out.push(ir);
  }
  return out;
}

function effectsOf(v: ReadonlyArray<Effect> | typeof figma.mixed | undefined): IrEffect[] {
  if (!isList(v)) return [];
  const out: IrEffect[] = [];
  for (const e of v) {
    if (!e || e.visible === false) continue;
    if (e.type === "NOISE") { const b = blendOf(e.blendMode); out.push(b ? { type: "noise", blendMode: b } : { type: "noise" }); }
    else if (e.type === "GLASS") out.push({ type: "glass" });
    else if (e.type === "TEXTURE") out.push({ type: "texture" });
    else if (e.type === "SHADER") out.push({ type: "shader" });
    else if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") out.push(e.blurType === "PROGRESSIVE" ? { type: "layer_blur", blurType: "progressive" } : { type: "layer_blur" });
    else if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") { const b = blendOf(e.blendMode); out.push(b ? { type: "drop_shadow", blendMode: b } : { type: "drop_shadow" }); }
  }
  return out;
}

/** The node's fills as they show: a text's own can be left over from before its parts were recoloured (text-paint.ts). */
function shownFills(node: SceneNode): ReadonlyArray<Paint> | typeof figma.mixed | undefined {
  const left = leftoverPaint(node);
  return left ? left.fills : "fills" in node ? node.fills : undefined;
}

/** A text whose fills differ per range reads `fills` as figma.mixed, and the IR keeps only each run's colour, so a
 *  range painted with a diamond gradient or a linear-burn blend is invisible to fallbackRisks. Its visible range
 *  paints, from Figma's styled-text segments (`fills`: the node's as they show); [] for a text with uniform fills (those are in its IR) or any other node. */
export function mixedTextPaints(node: SceneNode, fills: ReadonlyArray<Paint> | typeof figma.mixed | undefined): IrPaint[] {
  if ((node.type !== "TEXT" && node.type !== "TEXT_PATH") || fills !== figma.mixed) return [];
  const out: IrPaint[] = [];
  try {
    for (const seg of node.getStyledTextSegments(["fills"])) out.push(...paintsOf(seg.fills));
  } catch (e) { /* unreadable segments: judge the node by its other fields */ }
  return out;
}

/** Does `node` itself have a look code cannot draw, read off its raw fields? */
function rawRisky(node: SceneNode): boolean {
  const fills = shownFills(node);
  const strokes = paintsOf("strokes" in node ? node.strokes : undefined);
  const solidBlends: string[] = [];
  const paints: IrPaint[] = [];
  for (const s of strokes) {
    if (s.type === "solid") { if (s.blend) solidBlends.push(s.blend); } else paints.push(s);
  }
  const blendMode = blendOf("blendMode" in node ? node.blendMode : undefined);
  return fallbackRisks({
    type: node.type,
    fills: paintsOf(fills).concat(mixedTextPaints(node, fills)),
    effects: effectsOf("effects" in node ? node.effects : undefined),
    ...(paints.length ? { strokes: { paints } } : {}),
    ...(blendMode ? { blendMode } : {}),
  }, solidBlends).length > 0;
}

/** Is any VISIBLE descendant of `node` (not `node` itself) a precision risk? Hidden subtrees are skipped: Figma
 *  draws nothing there. Stops at the first hit. */
export function descendantRisky(node: SceneNode): boolean {
  const kids: readonly SceneNode[] = "children" in node && isList(node.children) ? node.children : [];
  for (const c of kids) {
    if (!c || ("visible" in c && c.visible === false)) continue;
    if (rawRisky(c) || descendantRisky(c)) return true;
  }
  return false;
}

// A gradient paint of a spec (bridge/src/tree-spec.ts TreeGradientFill, the read's gradient fields) as Figma's
// GradientPaint, and back. One module for every write that sets paints: a tree spec node's (tree.ts), a patch's
// (patch.ts, a keyed re-send's too) and a paint style's (sources.ts setStyle); the hand-edit check (hand-edits.ts) and
// the review card's reads (review-reads.ts) ask it what a paint in the file is.
import { formatHex, parseHexColor } from "../../bridge/src/hex-color.ts";
import { isGradientKind } from "../../bridge/src/gradient-spec.ts";
import type { TreeGradientFill } from "../../bridge/src/tree-spec.ts";

/** `f` as Figma's GradientPaint: visible, normal blend, its stops in order, no variable bound. */
export function gradientPaint(f: TreeGradientFill): GradientPaint {
  const stops = f.stops.map((s): ColorStop => {
    const c = parseHexColor(s.color);
    return { position: s.pos, color: c ? { r: c.r, g: c.g, b: c.b, a: c.a === undefined ? 1 : c.a } : { r: 0, g: 0, b: 0, a: 1 } };
  });
  const t = f.transform;
  const p: { type: GradientPaint["type"]; gradientStops: ColorStop[]; gradientTransform: Transform; opacity?: number } = {
    type: f.kind, gradientStops: stops, gradientTransform: [[t[0][0], t[0][1], t[0][2]], [t[1][0], t[1][1], t[1][2]]],
  };
  if (f.opacity !== undefined && f.opacity < 1) p.opacity = f.opacity;
  return p;
}

/** `p` is one of Figma's gradient paints. */
export function isGradient(p: Paint | undefined): p is GradientPaint {
  return !!p && isGradientKind(p.type);
}

/** A gradient paint of the file in the spec's fields, as the review card shows what a layer holds now: its stops'
 *  positions to 4 decimals and its transform to 6 (Figma keeps both as 32-bit floats). */
export function gradientSpecOf(p: GradientPaint): TreeGradientFill {
  const r = (n: number, f: number): number => { const v = Math.round(n * f) / f; return v === 0 ? 0 : v; };
  const row = (i: 0 | 1): [number, number, number] => { const t = p.gradientTransform[i]; return [r(t[0], 1e6), r(t[1], 1e6), r(t[2], 1e6)]; };
  const out: TreeGradientFill = {
    type: "gradient", kind: p.type,
    stops: p.gradientStops.map((s) => ({ pos: r(s.position, 1e4), color: formatHex({ r: s.color.r * 255, g: s.color.g * 255, b: s.color.b * 255, a: s.color.a }) })),
    transform: [row(0), row(1)],
  };
  if (p.opacity !== undefined && p.opacity < 1) out.opacity = p.opacity;
  return out;
}

/** Whether the paint `now` is what a build of `f` makes: the same kind, as many stops, each where and what it was
 *  (`near`: the file's own tolerance for a colour channel and an opacity; a position and a transform entry within 0.001,
 *  as Figma keeps them as 32-bit floats), no stop bound to a variable. */
export function gradientIs(now: Paint | undefined, f: TreeGradientFill, near: (a: number, b: number) => boolean): boolean {
  if (!isGradient(now) || now.visible === false || now.type !== f.kind) return false;
  const want = gradientPaint(f);
  const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-3;
  if (now.gradientStops.length !== want.gradientStops.length) return false;
  for (let i = 0; i < want.gradientStops.length; i++) {
    const a = now.gradientStops[i], b = want.gradientStops[i];
    if (!a || !b || (a.boundVariables && a.boundVariables.color)) return false;
    if (!close(a.position, b.position) || !near(a.color.r, b.color.r) || !near(a.color.g, b.color.g) || !near(a.color.b, b.color.b) || !near(a.color.a, b.color.a)) return false;
  }
  for (const i of [0, 1] as const) for (const j of [0, 1, 2] as const) if (!close(now.gradientTransform[i][j], want.gradientTransform[i][j])) return false;
  return near(now.opacity === undefined ? 1 : now.opacity, want.opacity === undefined ? 1 : want.opacity);
}

// gradient-spec.ts — a gradient paint of a write (#298), in the read export's own fields (figma-plugin/src/paint.ts):
// `{type: "gradient", kind, stops: [{pos, color}], transform, opacity?}`. This is the pure half: what a gradient's
// `stops` and `transform` must be (tree-spec.ts puts them in its paint rules, so the dry run, the wire check and the
// plugin refuse the same things), and the geometry of the transform, which the capture (design-to-code/css-paint.ts)
// writes and `verify` reads back.
//
// The transform is Figma's `gradientTransform`: it maps the node's unit square (u, v from 0 to 1, v down) into gradient
// space. There a linear gradient runs from x = 0 to x = 1 (its lines of one colour are the lines of one x); a radial,
// angular or diamond one has its centre at (0.5, 0.5) and its edge at radius 0.5. A person thinks of it the other way
// round, as three handle points on the layer, which is what Figma draws on the canvas:
//
//             linear                    radial, angular, diamond
//   start     where pos 0 is            the centre
//   end       where pos 1 is            the edge along the first radius (an angular gradient starts on this ray)
//   width     start + a quarter turn    the edge along the second radius
//
// `transformOf` and `handlesOf` go between the two, with the handles in px of the layer's own box, so a gradient line
// that is at right angles to its colour lines on a box that is not square stays so.
//
// Pure and dependency-free (bar hex-color.ts): the plugin bundle imports it, so it must type-check under
// figma-plugin/tsconfig.json (ES2019 lib, no Node types).
import { parseHexColor, HEX_COLOR_HINT } from "./hex-color.ts";

/** Figma's gradient paint types, which the read writes as a gradient's `kind`. */
export const GRADIENT_KINDS = ["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"] as const;
export type GradientKind = (typeof GRADIENT_KINDS)[number];
/** Figma's `gradientTransform`: two rows of three numbers. */
export type GradientTransform = [[number, number, number], [number, number, number]];
export interface GradientStopSpec { pos: number; color: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** `v` is a paint a spec calls a gradient (its `type`; nothing else of it is checked). */
export const isGradientPaint = (v: unknown): v is Record<string, unknown> => isObj(v) && v.type === "gradient";
/** `v` is one of GRADIENT_KINDS. */
export const isGradientKind = (v: unknown): v is GradientKind => typeof v === "string" && (GRADIENT_KINDS as readonly string[]).indexOf(v) >= 0;

/** What a gradient's kind is called on the review card and in a message. */
export function gradientKindWord(kind: unknown): string {
  return kind === "GRADIENT_LINEAR" ? "linear" : kind === "GRADIENT_RADIAL" ? "radial" : kind === "GRADIENT_ANGULAR" ? "angular" : kind === "GRADIENT_DIAMOND" ? "diamond" : "";
}

/** What is wrong with a gradient's `stops`, or null: at least two, each `{pos, color}` and nothing else, `pos` from 0 to
 *  1 and never going backwards, `color` a hex. The message starts at the list (`[1].pos …`, or ` must be …`). */
export function gradientStopsProblem(v: unknown): string | null {
  if (!Array.isArray(v)) return "must be a list of stops ({pos, color}), at least 2";
  if (v.length < 2) return "has " + v.length + " stop" + (v.length === 1 ? "" : "s") + "; a gradient needs at least 2 (for one colour, write a solid paint)";
  let before = -Infinity;
  for (let i = 0; i < v.length; i++) {
    const s: unknown = v[i];
    const at = "[" + i + "]";
    if (!isObj(s)) return at + " must be a stop object {pos, color}";
    for (const k of Object.keys(s)) {
      if (s[k] === undefined || k === "pos" || k === "color") continue;
      if (k === "tokens") return at + ".tokens: a gradient stop cannot be bound to a variable yet; give its `color`";
      return at + "." + k + ": not a field of a gradient stop (`pos` and `color` are)";
    }
    if (s.pos === undefined) return at + " is missing pos (where the stop is, from 0 to 1)";
    if (s.color === undefined) return at + " is missing color (a hex colour)";
    if (!isNum(s.pos) || s.pos < 0 || s.pos > 1) return at + ".pos must be a number from 0 to 1";
    if (s.pos < before) return at + ".pos (" + s.pos + ") is before the stop ahead of it (" + before + "); stops go in order";
    if (!parseHexColor(s.color)) return at + ".color is not " + HEX_COLOR_HINT;
    before = s.pos;
  }
  return null;
}

/** `v` is two rows of three finite numbers. */
export function isGradientTransform(v: unknown): v is GradientTransform {
  return Array.isArray(v) && v.length === 2 && v.every((row: unknown) => Array.isArray(row) && row.length === 3 && row.every(isNum));
}
/** What is wrong with a gradient's `transform`, or null: two rows of three numbers, with an inverse (a transform
 *  without one squeezes the gradient onto a line, and Figma refuses it mid-build). */
export function gradientTransformProblem(v: unknown): string | null {
  if (!isGradientTransform(v)) return "must be two rows of three numbers, [[a, b, c], [d, e, f]] (Figma's gradient transform; [[1, 0, 0], [0, 1, 0]] runs left to right)";
  const [[a, b], [d, e]] = v;
  if (Math.abs(a * e - b * d) < 1e-9) return "has no inverse (its two rows point the same way), so it places no gradient";
  return null;
}

/** A point, in px of a layer's own box (x right, y down, from its top left corner). */
export interface Pt { x: number; y: number }
/** A gradient's three handles (see the table at the top of this file). */
export interface GradientHandles { start: Pt; end: Pt; width: Pt }

/** Where each handle sits in gradient space. */
const anchors = (kind: GradientKind): [Pt, Pt, Pt] =>
  kind === "GRADIENT_LINEAR" ? [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }] : [{ x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }];
/** Six decimals, and never a negative zero: the same gradient gives the same bytes. */
const r6 = (n: number): number => { const r = Math.round(n * 1e6) / 1e6; return r === 0 ? 0 : r; };

/** The `width` handle a gradient has when only its line is said: `start` plus a quarter turn of start → end (clockwise
 *  on screen), half as long for a linear gradient (so its colour lines are at right angles to its line), as long for the
 *  others (a circle). */
export function widthHandle(kind: GradientKind, start: Pt, end: Pt): Pt {
  const k = kind === "GRADIENT_LINEAR" ? 0.5 : 1;
  return { x: start.x - (end.y - start.y) * k, y: start.y + (end.x - start.x) * k };
}

/**
 * The transform of a gradient of `kind` whose handles are `h`, in px of a `box` of w × h (`width` left out: widthHandle).
 * Null when the handles place no gradient: a box without a size, a start on its end, three handles on one line.
 */
export function transformOf(kind: GradientKind, h: { start: Pt; end: Pt; width?: Pt }, box: { w: number; h: number }): GradientTransform | null {
  if (!(box.w > 0) || !(box.h > 0)) return null;
  const w = h.width !== undefined ? h.width : widthHandle(kind, h.start, h.end);
  const unit = (p: Pt): Pt => ({ x: p.x / box.w, y: p.y / box.h });
  const s = unit(h.start), e = unit(h.end), q = unit(w);
  const [g0, g1, g2] = anchors(kind);
  // M takes gradient space to the unit square: its columns are what one step of x and of y there is here.
  const kx = 1 / (g1.x - g0.x), ky = 1 / (g2.y - g0.y);
  const cx = { x: (e.x - s.x) * kx, y: (e.y - s.y) * kx }, cy = { x: (q.x - s.x) * ky, y: (q.y - s.y) * ky };
  const t = { x: s.x - cx.x * g0.x - cy.x * g0.y, y: s.y - cx.y * g0.x - cy.y * g0.y };
  const det = cx.x * cy.y - cy.x * cx.y;
  if (![cx.x, cx.y, cy.x, cy.y, t.x, t.y].every(isNum) || Math.abs(det) < 1e-12) return null;
  // The transform is M's inverse.
  const a = cy.y / det, b = -cy.x / det, d = -cx.y / det, e2 = cx.x / det;
  const out: GradientTransform = [[r6(a), r6(b), r6(-(a * t.x + b * t.y))], [r6(d), r6(e2), r6(-(d * t.x + e2 * t.y))]];
  return gradientTransformProblem(out) === null ? out : null;
}

/** The handles of a gradient of `kind` with `transform`, in px of a `box` of w × h; null for a transform without an inverse. */
export function handlesOf(kind: GradientKind, transform: GradientTransform, box: { w: number; h: number }): GradientHandles | null {
  if (gradientTransformProblem(transform) !== null) return null;
  const [[a, b, c], [d, e, f]] = transform;
  const det = a * e - b * d;
  const at = (g: Pt): Pt => {
    const x = g.x - c, y = g.y - f;
    return { x: ((e * x - b * y) / det) * box.w, y: ((a * y - d * x) / det) * box.h };
  };
  const [g0, g1, g2] = anchors(kind);
  return { start: at(g0), end: at(g1), width: at(g2) };
}

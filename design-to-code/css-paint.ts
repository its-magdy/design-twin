// css-paint.ts — a page's shadows and gradients as Figma has them (#298): the computed CSS strings the capture's walk hands
// out (box-shadow, text-shadow, the background-* properties) as the `effects` and gradient `fills` of a tree spec. The
// capture (capture-page.ts) writes what these functions give, and its check (capture-page --verify) reads the page with the
// same ones, so the two cannot disagree. Pure: no browser, no file system.
//
//   - a shadow: its offset, blur (Figma's radius) and spread one to one; CSS paints the first of a list on top, Figma the last;
//   - a gradient that fills its element once: linear, radial and conic, placed by its handles in px of the element's box
//     (bridge/src/gradient-spec.ts makes them Figma's transform). What Figma cannot draw is `lost`, with why; what it draws a
//     little otherwise is `approx`, by kind.
// Nothing is left out without one of the two, but what draws nothing: an entry whose colour is transparent. (A picture that is
// neither a url() nor a gradient, an image-set() say, is the walk's to say: WalkEl.oddPicture.)
import { gradientKindWord, handlesOf, isGradientKind, isGradientTransform, transformOf, type GradientKind, type GradientStopSpec, type GradientTransform, type Pt } from "../bridge/src/gradient-spec.ts";
import { formatHex, parseCssColor, type Rgba } from "./color.ts";

export interface PaintRect { x: number; y: number; w: number; h: number }
/** A shadow as a tree spec's `effects` has it. */
export interface CssShadow { type: "drop_shadow" | "inner_shadow"; color: string; offset: { x: number; y: number }; radius: number; spread?: number }
/** A gradient as a tree spec's `fills` has it. */
export interface CssGradient { type: "gradient"; kind: GradientKind; stops: GradientStopSpec[]; transform: GradientTransform }
/** The backgrounds of an element with a gradient among them: the computed background-* properties, what its border and padding
 *  take of its box ([top, right, bottom, left], px), and whether what is under its border shows. */
export interface PaintStrings {
  image: string; size: string; repeat: string; position: string; origin: string; clip: string; attachment: string; blend: string;
  border: number[]; padding: number[];
  /** a border one sees through (its colour, or between its dashes) */
  seeThrough?: true;
}
/** Why a shadow or a gradient is not written. */
export type Unwritten = "color" | "repeating" | "tiled" | "fixed" | "letters" | "blend" | "syntax" | "no-fill" | "under-picture" | "instance";
/** …in the capture's notes. */
export const UNWRITTEN_WORDS: Readonly<Record<Unwritten, string>> = {
  color: "in a colour space this does not read",
  repeating: "a repeating gradient",
  tiled: "one that is tiled, or does not fill its box once (background-size, -position, -repeat)",
  fixed: "one that stays with the window (background-attachment: fixed)",
  letters: "one in the letters of a text (background-clip: text)",
  blend: "one that is blended with what is under it (background-blend-mode)",
  syntax: "one written in a way this does not read",
  "no-fill": "on a box that paints nothing itself, whose contents Figma would shadow",
  "under-picture": "an inset one, which the page paints under a picture and Figma over it",
  instance: "on a component's instance, whose look is the component's",
};
export type GradientApprox = "gradient-hint" | "gradient-space" | "gradient-alpha" | "gradient-edge";

/** Two decimals, and never a negative zero: the same page gives the same bytes. */
const r2 = (n: number): number => { const r = Math.round(n * 100) / 100; return r === 0 ? 0 : r; };
const r4 = (n: number): number => { const r = Math.round(n * 1e4) / 1e4; return r === 0 ? 0 : r; };

/** The parts of a CSS value between `sep`, those inside brackets or quotes not divided. */
function split(v: string, sep: "," | " "): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", cur = "";
  for (const ch of v) {
    if (quote) { if (ch === quote) quote = ""; } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && !quote && (sep === "," ? ch === "," : /\s/.test(ch))) { if (cur.trim()) out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const NUMBER = "-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";
const PX = new RegExp(`^${NUMBER}(?:px)?$`, "i");
const ONE = new RegExp(`^(${NUMBER})(px|%|deg|grad|rad|turn)?$`, "i");
/** A length or percentage of `base` in px (an angle, of a turn, as a part of `base`), a sum of them in calc() too; null: it is none. */
function length(v: string, base: number): number | null {
  const m = ONE.exec(v);
  if (m) {
    const n = Number(m[1]), unit = (m[2] ?? "").toLowerCase();
    if (!unit) return n === 0 ? 0 : null;
    return unit === "px" ? n : (n / { "%": 100, deg: 360, grad: 400, rad: 2 * Math.PI, turn: 1 }[unit as "%" | "deg" | "grad" | "rad" | "turn"]) * base;
  }
  const calc = /^calc\((.*)\)$/is.exec(v);
  if (!calc) return null;
  let sum = 0, sign = 1, next = true;
  for (const t of split(calc[1] ?? "", " ")) {
    if (!next) { if (t !== "+" && t !== "-") return null; sign = t === "-" ? -1 : 1; next = true; continue; }
    const n = length(t, base);
    if (n === null) return null;
    sum += sign * n;
    next = false;
  }
  return next ? null : sum;
}

// ---------------------------------------------------------------- shadows
/** The ring among an element's shadows that was read as its border (probe-page.ts drawnStroke), as the capture has that border. */
export interface Ring { widths: readonly number[]; color: string; inset: boolean }
/** …of a border as the capture and the check have it; null: it is no ring. */
export const ringOf = (b: { widths: readonly number[]; color: string; from: string; align: string } | null): Ring | null => (b && b.from === "box-shadow" ? { widths: b.widths, color: b.color, inset: b.align === "inside" } : null);
interface Entry { inset: boolean; color: Rgba | null; x: number; y: number; blur: number; spread: number }
function entriesOf(v: string): Entry[] {
  return /^(none|)$/.test(v.trim()) ? [] : split(v, ",").map((e): Entry => {
    const lens: number[] = [], colour: string[] = [];
    let inset = false;
    for (const t of split(e, " ")) if (t === "inset") inset = true; else if (PX.test(t)) lens.push(parseFloat(t)); else colour.push(t);
    const [x = 0, y = 0, blur = 0, spread = 0] = lens;
    return { inset, color: parseCssColor(colour.join(" ")), x, y, blur, spread };
  });
}
/** `e` is the ring (by its size alone, when its colour is not read: the ring's was read in the page). */
function isRing(e: Entry, ring: Ring): boolean {
  const c = parseCssColor(ring.color), at = (n: number, i: number): boolean => Math.abs(n - (ring.widths[i] ?? 0)) < 0.011;
  if (!c || (e.color && formatHex(c) !== formatHex(e.color)) || e.blur !== 0 || e.inset !== ring.inset) return false;
  if (e.x === 0 && e.y === 0) return e.spread > 0 && [0, 1, 2, 3].every((i) => at(e.spread, i));
  // (a line along one side, drawn by an inset shadow moved off it)
  return e.inset && e.spread === 0 && (e.x === 0) !== (e.y === 0) && at(Math.max(0, e.y), 0) && at(Math.max(0, -e.x), 1) && at(Math.max(0, -e.y), 2) && at(Math.max(0, e.x), 3);
}
/** The shadows of a computed `box-shadow` (or `text-shadow`), bottom to top as Figma lists them, without the ring that is written
 *  as a stroke. `lost`: one has a colour that is not read. `overRing`: the page paints one of them over the ring (it is listed before it). */
export function shadowsOf(value: string | undefined, ring: Ring | null = null): { effects: CssShadow[]; lost: Unwritten[]; overRing?: true } {
  const effects: CssShadow[] = [];
  let unread = false, ringed = false, over = false;
  const entries = entriesOf(value ?? ""), named = ring !== null && entries.some((e) => e.color && isRing(e, ring));
  for (const e of entries) {
    if (!e.color) { if (!ring || named || !isRing(e, ring)) unread = true; continue; }
    // (what draws nothing: a framework's unused entries, `rgba(0, 0, 0, 0) 0px 0px 0px 0px`)
    if (ring && isRing(e, ring)) { ringed = true; continue; }
    if (e.color.a <= 0) continue;
    // (…and one that is no bigger than the box it is under)
    if (e.x === 0 && e.y === 0 && e.blur === 0 && e.spread <= 0) continue;
    if (ring && !ringed && e.inset === ring.inset) over = true;
    const spread = r2(e.spread);
    effects.unshift({ type: e.inset ? "inner_shadow" : "drop_shadow", color: formatHex(e.color), offset: { x: r2(e.x), y: r2(e.y) }, radius: r2(e.blur), ...(spread ? { spread } : {}) });
  }
  return { effects, lost: unread ? ["color"] : [], ...(over ? { overRing: true as const } : {}) };
}
/** How far a layer's stroke reaches in from its edge and out of it, px: of the border its inset shadows start inside of (`inset`: its
 *  widths, the least where they differ), and of a ring or outline round it. */
export interface StrokeRoom { inside: number; outside: number }
export const strokeRoom = (b: { widths: readonly number[]; from: string; align: string } | null, inset: readonly number[] | undefined): StrokeRoom =>
  ({ inside: inset?.length ? Math.min(...inset) : 0, outside: b && b.from !== "border" && b.align !== "inside" ? Math.max(0, ...b.widths) / (b.align === "center" ? 2 : 1) : 0 });
/** The shadows of a layer that clips, as Figma needs them to draw the page's (measured live): it starts an inner one at the layer's edge
 *  and paints the stroke over it, where the page starts it inside the border; it shadows a layer with its outside stroke, the page the
 *  box alone. A spread that much bigger, or smaller, makes them equal. */
export const spreadBy = (effects: readonly CssShadow[], room: StrokeRoom): CssShadow[] => effects.map(({ spread = 0, ...e }) => {
  const s = r2(spread + (e.type === "inner_shadow" ? room.inside : -room.outside));
  return { ...e, ...(s ? { spread: s } : {}) };
});
/** The shadows of a text (`text-shadow` has no spread and no inset). `fade`: how much of its words shows, by the opacity of the
 *  inline elements they are in: their colour is written so, and an opacity fades a shadow with its words. */
export const textShadowsOf = (value: string | undefined, fade = 1): { effects: CssShadow[]; lost: Unwritten[] } => {
  const kept = entriesOf(value ?? "").filter((e) => !e.color || e.color.a > 0);
  return { effects: kept.flatMap((e): CssShadow[] => (e.color ? [{ type: "drop_shadow", color: formatHex({ ...e.color, a: e.color.a * fade }), offset: { x: r2(e.x), y: r2(e.y) }, radius: r2(e.blur) }] : [])).reverse(), lost: kept.some((e) => !e.color) ? ["color"] : [] };
};

// ---------------------------------------------------------------- gradients
/** A colour stop: where along the gradient (0 its start, 1 its end) and in which colour (null: a hint, where the middle of its
 *  two neighbours' colours is). */
interface Stop { at: number | null; color: Rgba | null }
interface Fixed { at: number; color: Rgba }
const sameRgb = (a: Rgba, b: Rgba): boolean => formatHex({ ...a, a: 1 }) === formatHex({ ...b, a: 1 });
/** The colour between two stops, as CSS mixes them (premultiplied). */
function between(a: Fixed, b: Fixed, at: number): Rgba {
  const t = b.at > a.at ? (at - a.at) / (b.at - a.at) : 1, alpha = a.color.a * (1 - t) + b.color.a * t;
  const mix = (x: number, y: number): number => (alpha > 0 ? (x * a.color.a * (1 - t) + y * b.color.a * t) / alpha : x);
  return { r: mix(a.color.r, b.color.r), g: mix(a.color.g, b.color.g), b: mix(a.color.b, b.color.b), a: alpha };
}
function colourAt(stops: readonly Fixed[], at: number): Rgba {
  const i = stops.findIndex((s) => s.at > at), a = stops[i - 1], b = stops[i];
  const edge = i === 0 ? stops[0] : stops[stops.length - 1];
  return a && b ? between(a, b, at) : edge?.color ?? { r: 0, g: 0, b: 0, a: 0 };
}
/** What of `stops` is before `from` or after `to` cut off, in the colour the gradient has there. */
function cut(stops: readonly Fixed[], from: number, to: number): Fixed[] {
  const inside = stops.filter((s) => s.at >= from && s.at <= to), first = stops[0], last = stops[stops.length - 1];
  return [...(first && first.at < from ? [{ at: from, color: colourAt(stops, from) }] : []), ...inside, ...(last && last.at > to ? [{ at: to, color: colourAt(stops, to) }] : [])];
}
/** The stops of a gradient whose line is `size` long, their places settled as CSS settles them, or why there are none. */
function stopsOf(parts: readonly string[], size: number): { stops: Fixed[]; hint: boolean; modern: boolean } | Unwritten {
  const all: Stop[] = [];
  let modern = false;
  for (const p of parts) {
    const tokens = split(p, " "), places: number[] = [], colour: string[] = [];
    for (const t of tokens) { const at = size > 0 ? length(t, size) : null; if (at !== null) places.push(at / size); else colour.push(t); }
    if (!colour.length) { if (places.length !== 1) return "syntax"; all.push({ at: places[0] ?? 0, color: null }); continue; }
    const text = colour.join(" "), color = parseCssColor(text);
    if (!color) return /^(?!calc)[a-z-]+\(.*\)$/i.test(text) ? "color" : "syntax";
    if (/^(oklab|oklch|lab|lch|color|color-mix)\(/i.test(text)) modern = true;
    if (places.length > 2) return "syntax";
    if (places.length) for (const at of places) all.push({ at, color }); else all.push({ at: null, color });
  }
  if (!all.some((s) => s.color)) return "syntax";
  const first = all[0], last = all[all.length - 1];
  if (first && first.at === null) first.at = 0;
  if (last && last.at === null) last.at = 1;
  // never before the one ahead of it; those with no place are spread evenly between their neighbours
  let far = -Infinity;
  for (const s of all) if (s.at !== null) far = s.at = Math.max(far, s.at);
  for (let i = 0; i < all.length; i++) if (all[i]?.at === null) {
    let j = i;
    while (all[j]?.at === null) j++;
    const from = all[i - 1]?.at ?? 0, to = all[j]?.at ?? 1;
    for (let k = i; k < j; k++) { const s = all[k]; if (s) s.at = from + ((to - from) * (k - i + 1)) / (j - i + 1); }
  }
  // (a hint in the very middle, or between two of one colour, changes nothing)
  const hint = all.some((s, i) => {
    const a = all[i - 1], b = all[i + 1];
    return s.color === null && a?.color && b?.color && formatHex(a.color) !== formatHex(b.color) && Math.abs((s.at ?? 0) - ((a.at ?? 0) + (b.at ?? 0)) / 2) > 0.0005;
  });
  const stops = all.flatMap((s): Fixed[] => (s.color ? [{ at: s.at ?? 0, color: s.color }] : [])), one = stops[0];
  if (stops.length === 1 && one) stops.push({ ...one, at: Math.max(1, one.at) });
  return { stops, hint, modern };
}
/** …a see-through one in its neighbour's colour: CSS fades a colour to nothing without changing it, where a mix of the channels
 *  alone would go through grey. Between two neighbours of different colours it is two stops at one place. */
function clear(stops: readonly Fixed[]): Fixed[] {
  return stops.flatMap((s, i): Fixed[] => {
    if (s.color.a > 0) return [s];
    const a = stops[i - 1], b = stops[i + 1], left = a && a.color.a > 0 ? a.color : null, right = b && b.color.a > 0 ? b.color : null;
    const as = (c: Rgba): Fixed => ({ at: s.at, color: { ...c, a: 0 } });
    if (left && right) return sameRgb(left, right) ? [as(left)] : [as(left), as(right)];
    return [as(left ?? right ?? s.color)];
  });
}

/** Where a point of `w` × `h` is that a CSS position (`30% 20%`, `right 10px top`) names, or how far a tile moves in the room
 *  `w` × `h` that is left; null: it is not read. */
function place(v: string, w: number, h: number): Pt | null {
  const t = split(v, " ").map((x) => x.toLowerCase()), side = (s: string | undefined): boolean => s !== undefined && /^(left|right|top|bottom|center)$/.test(s);
  const of = (s: string | undefined, base: number): number | null => (s === undefined || s === "center" ? base / 2 : s === "left" || s === "top" ? 0 : s === "right" || s === "bottom" ? base : length(s, base));
  let x: number | null = null, y: number | null = null;
  if (t.length <= 2) {
    const [a = "center", b] = t, turned = /^(top|bottom)$/.test(a) || (b !== undefined && /^(left|right)$/.test(b));
    x = of(turned ? b : a, w);
    y = of(turned ? a : b, h);
  } else {
    // each side with how far from it
    const seen: { x?: number | null; y?: number | null } = {};
    for (let i = 0; i < t.length; i++) {
      const s = t[i] ?? "", off = t[i + 1];
      if (!side(s)) return null;
      const axis = /^(top|bottom)$/.test(s) || (s === "center" && seen.x !== undefined) ? "y" : "x", base = axis === "x" ? w : h, by = off !== undefined && !side(off) ? length(off, base) : 0;
      if (off !== undefined && !side(off)) i++;
      const at = of(s, base);
      seen[axis] = by === null || at === null ? null : /^(right|bottom)$/.test(s) ? at - by : at + by;
    }
    x = seen.x ?? null;
    y = seen.y ?? null;
  }
  return x === null || y === null ? null : { x, y };
}

interface Drawn { kind: GradientKind; start: Pt; end: Pt; width?: Pt; stops: Fixed[]; approx: GradientApprox[] }
/** One gradient on a tile of `w` × `h`, its handles in px of the tile; why it is not drawn, or null: it draws nothing. */
function gradientOn(layer: string, w: number, h: number): Drawn | Unwritten | null {
  const m = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/is.exec(layer);
  if (!m) return "syntax";
  if (m[1]) return "repeating";
  const shape = (m[2] ?? "").toLowerCase(), parts = split(m[3] ?? "", ",");
  // the first part says the shape, unless it is a colour
  const head = parts[0] ?? "", said = /(^|\s)in\s+([a-z0-9-]+)(\s+(?:shorter|longer|increasing|decreasing)\s+hue)?/i.exec(head);
  const about = head.replace(said ? said[0] : /$^/, " ").trim(), headed = said !== null || (shape === "linear" ? /^to\s/i.test(head) || ONE.test(head) || /^calc\(/i.test(head)
    : shape === "conic" ? /^(from|at)\s/i.test(head) : /^(circle|ellipse|closest|farthest|at\s|calc\()/i.test(head) || (ONE.test(split(head, " ")[0] ?? "") && split(head, " ").every((t) => length(t, 1) !== null || /^(at|left|right|top|bottom|center|circle|ellipse)$/i.test(t))));
  const colours = headed ? parts.slice(1) : parts, how = headed ? about : "";
  let kind: GradientKind, start: Pt, end: Pt, width: Pt | undefined, size: number;
  if (shape === "linear") {
    // the way it runs, one px of it (y down)
    let d: Pt;
    const to = /^to\s+(.+)$/i.exec(how);
    if (to) {
      const s = (to[1] ?? "").toLowerCase(), x = /right/.test(s) ? 1 : /left/.test(s) ? -1 : 0, y = /bottom/.test(s) ? 1 : /top/.test(s) ? -1 : 0, far = Math.hypot(w, h);
      // (to a corner: the line of the middle colour goes through the two others)
      d = x && y ? { x: (x * h) / far, y: (y * w) / far } : { x, y };
    } else {
      const turn = how ? length(how, 1) : 0.5;
      if (turn === null) return "syntax";
      const a = turn * 2 * Math.PI;
      d = { x: Math.sin(a), y: -Math.cos(a) };
    }
    size = Math.abs(w * d.x) + Math.abs(h * d.y);
    kind = "GRADIENT_LINEAR";
    start = { x: w / 2 - (d.x * size) / 2, y: h / 2 - (d.y * size) / 2 };
    end = { x: w / 2 + (d.x * size) / 2, y: h / 2 + (d.y * size) / 2 };
  } else {
    const [before = "", at] = how.split(/(?:^|\s)at\s/i), c = place(at ?? "center", w, h);
    if (!c) return "syntax";
    start = c;
    if (shape === "conic") {
      const from = /^\s*from\s+(\S+)\s*$/i.exec(before), turn = from ? length(from[1] ?? "", 1) : before.trim() ? null : 0;
      if (turn === null) return "syntax";
      const a = turn * 2 * Math.PI, r = Math.min(w, h) / 2;
      kind = "GRADIENT_ANGULAR";
      end = { x: c.x + r * Math.sin(a), y: c.y - r * Math.cos(a) };
      size = 1;
    } else {
      const words = split(before.toLowerCase(), " "), sizes = words.filter((t) => !/^(circle|ellipse|(closest|farthest)-(side|corner))$/.test(t)), circle = words.includes("circle") || (sizes.length === 1 && !words.includes("ellipse"));
      const l = Math.abs(c.x), r = Math.abs(w - c.x), t = Math.abs(c.y), b = Math.abs(h - c.y), close = words.some((x) => x.startsWith("closest")), corner = !words.some((x) => x.endsWith("-side")), pick = close ? Math.min : Math.max;
      let rx: number | null, ry: number | null;
      if (sizes.length) { rx = length(sizes[0] ?? "", w); ry = sizes.length > 1 ? length(sizes[1] ?? "", h) : rx; }
      else if (circle) rx = ry = corner ? pick(...[l, r].flatMap((x) => [t, b].map((y) => Math.hypot(x, y)))) : pick(l, r, t, b);
      else {
        rx = pick(l, r);
        ry = pick(t, b);
        if (corner && ry > 0) {
          // (through the corner, in the proportions the sides give)
          const ratio = rx / ry, [x, y] = [rx, ry];
          rx = Math.hypot(x, y * ratio);
          ry = ratio > 0 ? rx / ratio : 0;
        }
      }
      if (rx === null || ry === null) return "syntax";
      kind = "GRADIENT_RADIAL";
      size = rx;
      if (!(rx > 0) || !(ry > 0)) return "syntax";
      end = { x: c.x + rx, y: c.y };
      width = { x: c.x, y: c.y + ry };
    }
  }
  if (!(size > 0)) return null;
  const read = stopsOf(colours, size);
  if (typeof read === "string") return read;
  if (read.stops.every((s) => s.color.a <= 0)) return null;
  let stops = clear(read.stops);
  const approx: GradientApprox[] = [];
  const pairs = stops.slice(1).map((b, i): [Fixed, Fixed] => [stops[i] ?? b, b]).filter(([a, b]) => b.at > a.at && !sameRgb(a.color, b.color));
  if (read.hint) approx.push("gradient-hint");
  // (Between hues, "the longer way round" goes through all of them, from a colour to that same colour too; and a see-through stop
  // still turns the hue on its way out, where any other space only fades it.)
  const hued = (s: Fixed): boolean => Math.max(s.color.r, s.color.g, s.color.b) - Math.min(s.color.r, s.color.g, s.color.b) > 1.5, polar = /^(hsl|hwb|lch|oklch)$/i.test(said?.[2] ?? "");
  const turns = polar && read.stops.some((b, i) => {
    const a = read.stops[i - 1];
    if (!a || b.at <= a.at || (a.color.a <= 0 && b.color.a <= 0)) return false;
    return /longer/i.test(said?.[3] ?? "") ? hued(a) || hued(b) : (a.color.a <= 0 || b.color.a <= 0) && hued(a) && hued(b) && !sameRgb(a.color, b.color);
  });
  // (CSS mixes in Oklab where one of the colours is of a newer kind and nothing else is asked for)
  if (turns || (pairs.length && (said ? !/^srgb$/i.test(said[2] ?? "") : read.modern))) approx.push("gradient-space");
  if (pairs.some(([a, b]) => Math.abs(a.color.a - b.color.a) > 0.002)) approx.push("gradient-alpha");
  // a stop outside Figma's 0 to 1: the handles go to where it is; a circle's cannot start before its centre, nor a turn go on
  const first = stops[0]?.at ?? 0, last = stops[stops.length - 1]?.at ?? 1;
  if (kind === "GRADIENT_ANGULAR") {
    stops = cut(stops, 0, 1);
    // (what is before the first and after the last has its colour: said, as a turn ends where it starts)
    const a = stops[0], z = stops[stops.length - 1];
    if (a && a.at > 0) stops.unshift({ ...a, at: 0 });
    if (z && z.at < 1) stops.push({ ...z, at: 1 });
  } else {
    if (kind === "GRADIENT_RADIAL" && first < 0) { stops = cut(stops, 0, Math.max(1, last)); const a = stops[0]; if (stops.length === 1 && a) stops.push({ ...a, at: 1 }); }
    const lo = Math.min(0, stops[0]?.at ?? 0), hi = Math.max(1, last), along = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    if (lo < 0 || hi > 1) {
      stops = stops.map((s) => ({ ...s, at: (s.at - lo) / (hi - lo) }));
      if (width) width = along(start, width, hi);
      [start, end] = [along(start, end, lo), along(start, end, hi)];
    }
  }
  return { kind, start, end, ...(width ? { width } : {}), stops, approx };
}

/** One layer of an element's background, as it is written: a url() picture (which the capture has by itself), or a gradient. */
export type PaintLayer = { url: true } | CssGradient;
/** <body>'s backgrounds when they are the page's own: placed by the root element's border and padding (`edges`; none: it has none), not by <body>'s. */
export const onCanvas = (p: PaintStrings, edges?: { border: number[]; padding: number[] }): PaintStrings => ({ ...p, border: edges?.border ?? [0, 0, 0, 0], padding: edges?.padding ?? [0, 0, 0, 0] });
/** The backgrounds of an element at `box`, the first on top as CSS lists them. `canvas`: the page's own, which fill `box` from
 *  tiles as big as the page's root element, at `canvas`. */
export function backgroundsOf(p: PaintStrings, box: PaintRect, canvas?: PaintRect): { layers: PaintLayer[]; lost: Unwritten[]; approx: GradientApprox[] } {
  const layers: PaintLayer[] = [], lost = new Set<Unwritten>(), approx = new Set<GradientApprox>();
  const lists = { size: split(p.size, ","), repeat: split(p.repeat, ","), position: split(p.position, ","), origin: split(p.origin, ","), clip: split(p.clip, ","), attachment: split(p.attachment, ","), blend: split(p.blend, ",") };
  const images = split(p.image, ",");
  const inset = (r: PaintRect, by: number[]): PaintRect => { const [t = 0, rt = 0, b = 0, l = 0] = by; return { x: r.x + l, y: r.y + t, w: r.w - l - rt, h: r.h - t - b }; };
  const border = canvas ?? box, inner = inset(border, p.border), content = inset(inner, p.padding);
  const areaOf = (v: string | undefined, other: PaintRect): PaintRect => (v === "border-box" ? border : v === "padding-box" ? inner : v === "content-box" ? content : other);
  const holds = (a: PaintRect, b: PaintRect): boolean => a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.w >= b.x + b.w - 0.5 && a.y + a.h >= b.y + b.h - 0.5;
  images.forEach((layer, i) => {
    if (/^url\(\s*(?!""|''|\))/i.test(layer)) { layers.push({ url: true }); return; }
    if (!/gradient\(/i.test(layer)) return;
    const of = (k: keyof typeof lists): string => { const l = lists[k]; return l.length ? l[i % l.length] ?? "" : ""; };
    // the box its places are measured in, the one it is painted in, and its tile there
    const area = areaOf(of("origin"), inner), shown = canvas ? box : areaOf(of("clip"), border), size = of("size") || "auto", whole = /^(cover|contain|auto|auto auto)$/.test(size);
    const [sw = "auto", sh = "auto"] = split(size, " "), tw = whole || sw === "auto" ? area.w : length(sw, area.w), th = whole || sh === "auto" ? area.h : length(sh, area.h);
    if (tw === null || th === null) { lost.add("syntax"); return; }
    if (!(tw > 0) || !(th > 0) || !(box.w > 0) || !(box.h > 0)) return;
    const drawn = gradientOn(layer, tw, th);
    if (drawn === null) return;
    // (why it is not written: what is said first is what it is, not how it is placed)
    if (typeof drawn === "string") { lost.add(drawn); return; }
    if (/text/.test(of("clip"))) { lost.add("letters"); return; }
    if (/fixed/.test(of("attachment"))) { lost.add("fixed"); return; }
    if (!/^(normal|)$/.test(of("blend"))) { lost.add("blend"); return; }
    const off = place(of("position") || "0% 0%", area.w - tw, area.h - th);
    if (!off) { lost.add("syntax"); return; }
    const tile = { x: area.x + off.x, y: area.y + off.y, w: tw, h: th }, needs = canvas ? box : inner;
    if (!holds(shown, needs) || !holds(tile, needs) || (/round/.test(of("repeat")) && !holds(area, tile))) { lost.add("tiled"); return; }
    // (under its border the page goes on with the other end of the gradient, or with nothing)
    if (!canvas && p.seeThrough && p.border.some((w) => w > 0) && !(holds(tile, box) && holds(shown, box))) approx.add("gradient-edge");
    const move = (q: Pt): Pt => ({ x: q.x + tile.x - box.x, y: q.y + tile.y - box.y });
    const transform = transformOf(drawn.kind, { start: move(drawn.start), end: move(drawn.end), ...(drawn.width ? { width: move(drawn.width) } : {}) }, box);
    if (!transform) { lost.add("syntax"); return; }
    for (const a of drawn.approx) approx.add(a);
    layers.push({ type: "gradient", kind: drawn.kind, stops: drawn.stops.map((s) => ({ pos: r4(s.at), color: formatHex(s.color) })), transform });
  });
  return { layers, lost: [...lost], approx: [...approx] };
}
export const isGradientLayer = (l: PaintLayer): l is CssGradient => "type" in l;

// ---------------------------------------------------------------- what the check of a captured screen compares
/** A gradient by what is seen of it: its stops, its handles in px of its layer's box ([start, end] of a linear one, else
 *  [centre, end, width]), and that box, [w, h]. */
export interface PlacedGradient { kind: GradientKind; stops: GradientStopSpec[]; at: Array<[number, number]>; box: [number, number]; opacity?: number; blend?: string }
/** …of a gradient fill as a file's export or the page gives it; null when it states no such gradient. */
export function placedGradient(g: { kind?: unknown; stops?: ReadonlyArray<{ pos: number; color?: string }> | undefined; transform?: unknown; opacity?: number | undefined; blend?: string | undefined }, box: { w: number; h: number }): PlacedGradient | null {
  if (!isGradientKind(g.kind) || !isGradientTransform(g.transform) || !g.stops) return null;
  const h = handlesOf(g.kind, g.transform, box);
  if (!h) return null;
  return { kind: g.kind, stops: g.stops.map((s) => ({ pos: r4(s.pos), color: s.color ?? "" })), at: (g.kind === "GRADIENT_LINEAR" ? [h.start, h.end] : [h.start, h.end, h.width]).map((p): [number, number] => [r2(p.x), r2(p.y)]), box: [r2(box.w), r2(box.h)],
    ...(g.opacity !== undefined && g.opacity < 1 ? { opacity: g.opacity } : {}), ...(g.blend !== undefined && g.blend !== "normal" ? { blend: g.blend } : {}) };
}
/** Two colours no one tells apart: each channel, and how see-through they are, within one step of 255. */
function sameColour(a: string, b: string): boolean {
  const x = parseCssColor(a), y = parseCssColor(b);
  return a === b || (x !== null && y !== null && [x.r - y.r, x.g - y.g, x.b - y.b, (x.a - y.a) * 255].every((d) => Math.abs(d) <= 1.01));
}
const off = (what: string, want: string | number, got: string | number): string => `${what} ${want} in the file, ${got} on the page`;
const several = (n: number, what: string, i: number): string => (n > 1 ? `${what} ${i + 1} of ${n}: ` : "");
/** What of the shadows a layer has (`want`) is not what the page would be captured with now (`got`), the first of it; null: nothing. */
export function shadowsDiffer(want: readonly CssShadow[], got: readonly CssShadow[]): string | null {
  if (want.length !== got.length) return `the file has ${want.length || "none"}, the page ${got.length || "none"}`;
  for (const [i, w] of want.entries()) {
    const g = got[i], at = several(want.length, "shadow", i);
    if (!g) continue;
    if (w.type !== g.type) return at + off("a", w.type.replace("_", " "), g.type.replace("_", " "));
    if (!sameColour(w.color, g.color)) return at + off("colour", w.color, g.color);
    for (const [what, a, b] of [["x", w.offset.x, g.offset.x], ["y", w.offset.y, g.offset.y], ["radius", w.radius, g.radius], ["spread", w.spread ?? 0, g.spread ?? 0]] as const) if (!(Math.abs(a - b) <= 0.5)) return at + off(what, a, b);
  }
  return null;
}
type Handles = PlacedGradient["at"];
const apart = (p: readonly [number, number], q: readonly [number, number]): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
/** How far along a gradient with these handles the point x, y is: 0 at its start or centre, 1 at its end; null: it runs nowhere. */
function along(at: Handles, x: number, y: number): number | null {
  const [o, e, s] = at;
  if (!o || !e) return null;
  const a = e[0] - o[0], b = e[1] - o[1], px = x - o[0], py = y - o[1];
  let t: number;
  if (s) {
    const c = s[0] - o[0], d = s[1] - o[1], det = a * d - b * c;
    t = Math.hypot((px * d - py * c) / det, (py * a - px * b) / det);
  } else t = (px * a + py * b) / (a * a + b * b);
  return Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : null;
}
const GRID = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
/** Whether two gradients of one kind (`a` the file's, its handles on the page's box; `b` the page's) put a colour elsewhere on that box by
 *  more than `slack`. Held to the course the gradient has, not to the size of the layer: a px across a line 60 px long is more of it than ten
 *  along one of 1440. */
function strays(kind: GradientKind, a: Handles, b: Handles, [w, h]: readonly [number, number], slack: number): boolean {
  const [o, e, s] = b, [c] = a;
  if (!o || !e || !c) return true;
  if (kind === "GRADIENT_ANGULAR") {
    // (how long the two hands of a turn are shows nowhere, only where they point, and that one is as long as the other)
    const angle = (at: Handles, k: number): number => { const [m, p] = [at[0], at[k]]; return m && p ? Math.atan2(p[1] - m[1], p[0] - m[0]) : NaN; };
    const turned = [1, 2].some((k) => { const by = Math.abs(angle(a, k) - angle(b, k)) % (2 * Math.PI); return !(Math.min(by, 2 * Math.PI - by) <= Math.PI / 180); });
    return turned || !(Math.abs(c[0] - o[0]) <= Math.max(1, w / 100)) || !(Math.abs(c[1] - o[1]) <= Math.max(1, h / 100)) || !(Math.abs(stretch(a) / stretch(b) - 1) <= 0.1);
  }
  const tol = Math.max(0.01, 0.5 / Math.min(apart(o, e), s ? apart(o, s) : Infinity)) + slack;
  // (all over the box, and where the handles are: a small circle can lie between the points)
  const points = [...GRID.flatMap((u) => GRID.map((v): [number, number] => [u * w, v * h])), ...[...a, ...b].filter(([x, y]) => x >= 0 && y >= 0 && x <= w && y <= h)];
  return points.some(([x, y]) => { const p = along(a, x, y), q = along(b, x, y); return p === null || q === null || Math.abs(p - q) > tol; });
}
/** The second hand of a turn against the first. */
const stretch = (at: Handles): number => { const [o, e, s] = at; return o && e && s ? apart(s, o) / apart(e, o) : 1; };
/** …of its gradients. Their places may be a hundredth of the gradient's own length off, or half a px. */
export function gradientsDiffer(want: readonly PlacedGradient[], got: readonly PlacedGradient[]): string | null {
  if (want.length !== got.length) return `the file has ${want.length || "none"}, the page ${got.length || "none"}`;
  for (const [i, w] of want.entries()) {
    const g = got[i], at = several(want.length, "gradient", i);
    if (!g) continue;
    if (w.kind !== g.kind) return at + off("a", gradientKindWord(w.kind) + " one", gradientKindWord(g.kind) + " one");
    if (Math.abs((w.opacity ?? 1) - (g.opacity ?? 1)) > 0.02) return at + off("opacity", w.opacity ?? 1, g.opacity ?? 1);
    if (w.blend !== g.blend) return at + off("blend", w.blend ?? "normal", g.blend ?? "normal");
    if (w.stops.length !== g.stops.length) return at + off("stops", w.stops.length, g.stops.length);
    for (const [k, s] of w.stops.entries()) {
      const t = g.stops[k];
      if (t && !sameColour(s.color, t.color)) return at + off(`stop ${k + 1} colour`, s.color, t.color);
      if (t && Math.abs(s.pos - t.pos) > 0.0101) return at + off(`stop ${k + 1} at`, s.pos, t.pos);
    }
    // A layer a little bigger or smaller than its element is the size row's to say: its gradient is right when it is so in px, or as a part of
    // the box. (What the angle of one line does on a box of other proportions is at most a part of how much they differ.)
    const sx = g.box[0] / w.box[0], sy = g.box[1] / w.box[1], slack = (Math.abs(1 - sx) + Math.abs(1 - sy)) / 2;
    if (![w.at, w.at.map(([x, y]): [number, number] => [x * sx, y * sy])].every((a) => strays(w.kind, a, g.at, g.box, slack))) continue;
    const names = w.kind === "GRADIENT_LINEAR" ? ["start", "end"] : ["centre", "end", "width"], by = names.map((_, k) => { const [p, q] = [w.at[k], g.at[k]]; return p && q ? apart(p, q) : 0; });
    // (the hands of a turn: which way they point is said by the end, unless the turn is only out of round)
    const k = w.kind === "GRADIENT_ANGULAR" && (by[0] ?? 0) <= 1 ? 1 : by.findIndex((d) => d >= 0.95 * Math.max(...by)), [p, q] = [w.at[k], g.at[k]];
    if (w.kind === "GRADIENT_ANGULAR" && !(Math.abs(stretch(w.at) / stretch(g.at) - 1) <= 0.1)) return at + off("its turn is stretched", `${r2(stretch(w.at))}:1`, `${r2(stretch(g.at))}:1`);
    return p && q ? at + off(names[k] ?? "", `at ${p[0]},${p[1]}`, `at ${q[0]},${q[1]}`) : at + "its place cannot be read";
  }
  return null;
}
/** The two lists as a report prints them. */
export const shadowsText = (l: readonly CssShadow[]): string => l.map((e) => `${e.type.replace("_", " ")} ${e.color} ${e.offset.x},${e.offset.y} ${e.radius} ${e.spread ?? 0}`).join(", ") || "none";
export const gradientsText = (l: readonly PlacedGradient[]): string => l.map((g) => `${gradientKindWord(g.kind)} ${g.stops.map((s) => `${s.color} ${Math.round(s.pos * 100)}%`).join(" \u2192 ")}`).join(", ") || "none";

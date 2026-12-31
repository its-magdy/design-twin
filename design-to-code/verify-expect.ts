// verify-expect.ts — verify-screen --expect: the design's own numbers, as data. buildExpectation() reads the screen
// export(s) into the <Screen>.expected.json document — one spec row per visible node worth checking, the instances, the
// designed interactions (the export's reactions plus a plan's interactions[]), the design values the method cannot
// compare, the hidden layers, a shared shell's aliases, what an overlay opens, and where the reference PNG sits over the
// first frame. A library: the CLI (file reading, --out, the notes) is verify-screen.ts.
import path from "node:path";
import { sha256Hex } from "../bridge/src/hash.ts";
import { walkWithHidden } from "./visible-tree.ts";
import { unreadableIn } from "../bridge/src/unreadable.ts";
import type { WalkContext } from "./visible-tree.ts";
import { sameSvg } from "../bridge/src/svg-normalize.ts";
import { assetGeometry, assetIdentity, exportContentSha256 } from "./content-hash.ts";
import { planAtExpect } from "./plan-binding.ts";
import type { ExpectNodes, PlanAtExpect } from "./plan-binding.ts";
import { pngInfo } from "../bridge/src/png.ts";
import { isLayerFile, screenExportOf, screenRoots } from "./export-shape.ts";
import { PAINT_TYPES, idSuffix } from "./probe-match.ts";
import type {
  Action, Box, DrawnState, ExportInput, FontSpec, IndexRow, IrNode, JsonValue, LayoutSpec, NotComparable, Paint, Plan, Reaction, ScreenDoc, ScreenExport, SolidPaint, TextLook, TextPart, TextRun, VerifyExpectation,
  VerifyInstance, VerifyInteraction, VerifyFrame, VerifyReferenceImage, VerifyReferenceUnusable, VerifyRootFrame, VerifySpec,
  VerifyWrapper } from "./types.ts";
import { ifDefined } from "../bridge/src/json-util.ts";
import { formatHex, parseCssColor } from "./color.ts";
import { placedGradient } from "./css-paint.ts";
import { colouredRuns, drawnRuns, firstColour } from "./text-runs.ts";
import { leadOf, splitEnds, tailOf, wideUnknown } from "./text-lines.ts";
import type { DrawnRun } from "./text-runs.ts";
import { JOINER, spacesOf, unjoined } from "./text-spacing.ts";
import { getOrInit } from "./map-util.ts";
import { EXPORT_DIR } from "../bridge/src/project-layout.ts";
import { resolveInside } from "../bridge/src/export-reader.ts";
import {
  EXPECTATION_SCHEMA, PAD_SIDES, TEXT_BOX_HEIGHT, TOLERANCE, fontWeightOf, lineHeightPx, measuredKeysDoc, normColor, num, r2,
  ARROW,
  HANDLE,
  ALIGNED,
  WORDS,
} from "./verify-shared.ts";
import type { PadSide } from "./verify-shared.ts";

// ---------------------------------------------------------------- the expectation
//
// One row per node worth checking, carrying ONLY values the export actually states. A field the
// export does not define is OMITTED, never defaulted — a spec that invents `fontWeight: 400` because
// the node didn't say produces exactly the confident-and-wrong comparison this file exists to stop.
//
// Only layers that RENDER get a row. The rule is visible-tree.ts's one predicate (`hidden: true` on the
// node or any ancestor — never `visible === false`, which the export does not use). Without it, a real
// pull had 83 of 272 specs, 61 of 112 instances and 22 of 28 designed interactions for layers the
// designer switched off, and a build that correctly omitted them was graded on them.

/** The paints of a list that show: visible, and from the top one down to the first solid nothing shows through. (Figma lists
 *  paints from the bottom up; a solid's own opacity is in its colour, a blended one is seen with what is under it.) */
function paintsShown(fills: readonly (Paint | null | undefined)[]): Paint[] {
  const shown = fills.filter((p): p is Paint => !!p && p.visible !== false);
  const cover = shown.findLastIndex((p) => p.type === "solid" && !p.blend && parseCssColor(p.color)?.a === 1);
  return shown.slice(Math.max(0, cover));
}
/** The one colour a fill list draws: its lowest solids that show, as the eye sees them together. `under`: the lowest alone,
 *  when others lie on it (a build may draw those in layers of their own). A blended solid on another has no such colour. */
function solidDrawn(fills: readonly (Paint | null | undefined)[]): { color: string | null; under?: string } | null {
  const shown = paintsShown(fills), from = shown.findIndex((p) => p.type === "solid");
  if (from < 0) return null;
  const rest = shown.slice(from), end = rest.findIndex((p) => p.type !== "solid");
  const run = (end < 0 ? rest : rest.slice(0, end)).filter((p): p is SolidPaint => p.type === "solid");
  const base = run[0];
  if (!base) return null;
  if (run.length === 1) return { color: normColor(base.color) };
  let seen = parseCssColor(base.color);
  for (const p of run.slice(1)) {
    const top = parseCssColor(p.color);
    if (!top || !seen || p.blend) return { color: null };
    const a: number = top.a + seen.a * (1 - top.a), mix = (t: number, u: number, ua: number): number => (a === 0 ? 0 : (t * top.a + u * ua * (1 - top.a)) / a);
    seen = { r: mix(top.r, seen.r, seen.a), g: mix(top.g, seen.g, seen.a), b: mix(top.b, seen.b, seen.a), a };
  }
  const under = normColor(base.color);
  return { color: seen && normColor(formatHex(seen)), ...(under !== null ? { under } : {}) };
}

// A layer drawn IN an interaction state. The designer drew one table row hovered (its fill is bound
// to `Backgrounds/Row Hover`, and only that row carries the hover-only edit button); measuring the
// build at rest and calling #121319-vs-#46464f a high-severity colour bug was 1 of 4 false highs on
// BOTH screens. The export says which state it drew, through the fill's
// token name or a variant property, so the spec carries it and the probe measures that state.
const STATE_WORD = /(?:^|[^a-z])(hover(?:ed)?|pressed|focus(?:ed)?)(?:[^a-z]|$)/i;
const normState = (w: string): DrawnState => (/^hover/i.test(w) ? "hover" : /^press/i.test(w) ? "pressed" : "focus");
interface DrawnStateOf { state: DrawnState; why: string }
function drawnStateOf(n: IrNode): DrawnStateOf | null {
  const fillTok = (n.tokens && typeof n.tokens.fills === "string" && n.tokens.fills) ||
    (Array.isArray(n.fills) && n.fills.map((f) => f && f.tokens && f.tokens.color).find((t): t is string => typeof t === "string")) || null;
  const word = fillTok ? STATE_WORD.exec(fillTok)?.[1] : undefined; // the group is not optional: set whenever the regex matched
  if (word !== undefined) return { state: normState(word), why: `its fill is bound to '${fillTok}'` };
  for (const [k, v] of Object.entries(n.props || {})) {
    if (typeof v === "string" && /^\s*(hover(?:ed)?|pressed|focus(?:ed)?)\s*$/i.test(v)) return { state: normState(v.trim()), why: `variant ${k}=${v}` };
  }
  // `component` is the variant name, e.g. "Type=Primary, Status=Hover".
  for (const pair of String(n.component || "").split(",")) {
    const [k, v] = pair.split("=").map((s) => s && s.trim());
    if (k && v && /^(hover(?:ed)?|pressed|focus(?:ed)?)$/i.test(v)) return { state: normState(v), why: `variant ${k}=${v}` };
  }
  return null;
}

// An inline SVG's colour is its `fill`, not a CSS background. Comparing a vector's fills against
// `background-color` produced the other recurring false high (the moon glyph, the Union icon).
const isPaintNode = (n: IrNode): boolean => PAINT_TYPES.has(n.type) || (typeof n.asset === "string" && /\.svg$/i.test(n.asset));

// A text layer that IS an input's placeholder. Its colour lives on `::placeholder`, which
// getComputedStyle(el) cannot see, and an empty <input> has no textContent — so comparing it as
// ordinary text/colour would be two guaranteed high deltas per placeholder. Recognised by its layer or token name
// here; a TEXT no name marks is one only when the plan says so (a deviations[] row with field "placeholder") — never
// guessed from its words: Figma draws a hint and a typed value alike.
function isPlaceholder(n: IrNode): boolean {
  if (n.type !== "TEXT") return false;
  const toks = [n.tokens && n.tokens.fills, ...(Array.isArray(n.fills) ? n.fills.map((f) => f && f.tokens && f.tokens.color) : [])];
  return toks.some((t) => typeof t === "string" && /placeholder/i.test(t)) || /placeholder/i.test(n.name || "");
}

// Position, FRAME-RELATIVE. The export's `box.x/y` are page-space and only present where the parent
// does not auto-position the node (absolute children, non-auto-layout parents); `renderBox` is the
// render bounds (for TEXT: the glyph ink). Subtracting the frame's own `box.x/y` gives the same
// coordinates a probe gets from `el.getBoundingClientRect()` minus the frame element's rect. Without a position
// check, a pagination bar 130px below the frame and an 18.94px column drift score zero deltas.
/** the design's text starts with white space (an indented line of code), or its paragraph is indented, and its ink is known: its letters start further in
 *  than its box, by an amount only the ink (renderBox) tells — its x and width are read there, or a build with another
 *  indentation would pass. An effect, a stroke or an underline is in the render bounds too, so they are not the letters':
 *  its box is all there is. */
const indentedInk = (n: IrNode, capture = false): boolean => n.type === "TEXT" && typeof n.text === "string" && (/^\s+\S/.test(n.text) || (/\S/.test(n.text) && indentsFirst(n)) || spacedInBox(n, n.text) || (!capture && blankIsWidest(n))) && num(n.renderBox?.x) && num(n.renderBox?.w)
  && !(Array.isArray(n.effects) && n.effects.length > 0) && !n.strokes && !n.font?.decoration && !(n.runs ?? []).some((r) => r.font?.decoration);
/** a centred or right-aligned text with white space at the ends of any line: its box holds that too, and a page that makes the room another
 *  way does not. (Plain spaces at the end of the whole text are not in the box, and a left-aligned text starts at its box whatever a later line does) */
const spacedInBox = (n: IrNode, text: string): boolean => (n.font?.align === "center" || n.font?.align === "right") && /(^|[\n\u2028\u2029])[^\S\n\u2028\u2029]+\S|\S[^\S\n\u2028\u2029]+[\n\u2028\u2029]|\S\s*[^\S \n\u2028\u2029] *$/.test(text);
/** a text that hugs its words and has a line of only white space that can be the widest, however wide the font draws it */
const blankIsWidest = (n: IrNode): boolean => {
  const sizes = [n.font, ...(n.runs ?? []).map((r) => r.font)].flatMap((f) => (num(f?.size) ? [f.size] : [])), w = n.box?.w, apart = n.font?.letterSpacing;
  const most = Math.max(...sizes), more = num(apart?.value) ? Math.max(0, apart.unit === "px" ? apart.value : (apart.value / 100) * most) : 0;
  return n.type === "TEXT" && n.autoResize === "width_and_height" && typeof n.text === "string" && /\S/.test(n.text) && num(w)
    && n.text.split(/[\n\u2028\u2029]/).some((l) => l !== "" && l.trim() === "" && Array.from(l).reduce((s, c) => s + (/[ \t\u00a0]/.test(c) ? 0.65 : 1.15) * most + more, 0) >= w);
};
/** its first paragraph is indented by its own setting */
const indentsFirst = (n: IrNode): boolean => ((n.font?.paragraphIndent ?? n.runs?.[0]?.paragraphIndent) || 0) > 0;
/** its render bounds have an effect in them (a shadow, a blur) */
const shadowed = (n: IrNode): boolean => Array.isArray(n.effects) && n.effects.length > 0;
interface FramePos { x: number; y?: number; source: "box" | "renderBox" }
function framePosition(n: IrNode, frame: Partial<VerifyFrame> | null | undefined, capture = false): FramePos | null {
  if (!frame || !num(frame.x) || !num(frame.y)) return null;
  const b: Partial<Box> = n.box || {}, rb = n.renderBox;
  if (n.type === "TEXT") {
    // A Range's getBoundingClientRect().x is the text's LAYOUT start (side bearings included, not ink). For hug
    // text and left-aligned text that is the text box's own left edge (box.x, when the export states it); for
    // centred/right-aligned text in a wider box only the ink start (renderBox.x) is known: a side-bearing further in, which
    // grows with the font size — the probe reports where the build's own ink starts (textBox.ink) for it.
    // Vertical ink depends on font metrics, so a TEXT node carries no `y`.
    const align = n.font && n.font.align;
    // (the ink Figma gives a text with a shadow has the shadow in it)
    if (capture && shadowed(n) && n.autoResize !== "width_and_height" && align !== undefined && align !== "left") return null;
    if (num(b.x) && !indentedInk(n, capture) && (n.autoResize === "width_and_height" || align === undefined || align === "left")) return { x: r2(b.x - frame.x), source: "box" };
    if (rb && num(rb.x)) return { x: r2(rb.x - frame.x), source: "renderBox" };
    if (num(b.x)) return { x: r2(b.x - frame.x), source: "box" };
    return null;
  }
  if (num(b.x) && num(b.y)) return { x: r2(b.x - frame.x), y: r2(b.y - frame.y), source: "box" };
  // renderBox includes stroke/shadow/blur overflow; it is the layout box only when the sizes agree.
  if (rb && num(rb.x) && num(rb.y) && num(b.w) && num(b.h) && Math.abs(rb.w - b.w) <= 0.5 && Math.abs(rb.h - b.h) <= 0.5) {
    return { x: r2(rb.x - frame.x), y: r2(rb.y - frame.y), source: "renderBox" };
  }
  return null;
}

// Children that take part in the parent's flow: visible and not absolutely positioned.
const inFlowChildren = (n: IrNode): IrNode[] => (Array.isArray(n.children) ? n.children : []).filter((c) => c && !c.hidden && !c.absolute);
// `grow` is a number in the producer; `=== true` is an older export's spelling, still read.
interface LegacyGrow { grow?: number | boolean; heightMode?: IrNode["heightMode"]; widthMode?: IrNode["widthMode"] }
const growsAlong = (c: IrNode, dir: string): boolean => { const lc: LegacyGrow = c; return lc.grow === 1 || lc.grow === true || (dir === "column" ? lc.heightMode === "fill" : lc.widthMode === "fill"); };

// the older layout spelling (itemSpacing, paddingTop/Right/Bottom/Left) is still read beside the producer's gap/padding[].
interface LegacyLayout extends LayoutSpec { itemSpacing?: number; paddingTop?: number; paddingRight?: number; paddingBottom?: number; paddingLeft?: number }
const PAD_KEYS = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;

// per FIXED axis (no widthMode/heightMode for it), padding the design cannot show: padding + in-flow content
// (sum + gaps on the main axis — the largest child when the list wraps — the largest child on the counter axis, or
// for a wrapping list the stacked lines, see wrapLines) larger than the box (+1) skips the side the overflow runs out
// at (the end for start alignment, the start for end alignment, both when centred); or content CENTRED on that axis
// with equal padding and no child growing along it (the padding moves nothing) — never on a wrapping list's main
// axis, where the padding sets the wrap point and so shows. Flex only (a grid's tracks are not modelled). Known
// miss: padding split across nested nodes is still compared node by node.
// The counter-axis extent of a WRAPPING list's stacked lines (Figma layoutWrap "WRAP"; the export writes
// layout.flexWrap "wrap" and counterAxisSpacing as the CSS gap between the tracks: layout.rowGap for a row,
// layout.columnGap for a column — see trackGap). Figma Plugin API
// (counterAxisAlignContent): each track is sized by its largest child along the counter axis; under "AUTO"
// counterAxisSpacing is the gap between tracks, under "SPACE_BETWEEN" the free space is split between tracks and
// the spacing is zero once the tracks overflow (the producer then omits the track gap, so it reads as 0 — the
// least the tracks need, which is what an overfull check wants). Children are packed greedily along the main axis
// within the inner main size (the box's main size minus its main-axis padding, `gap` between items). Returns
// undefined when a size is unknown — the caller then falls back to the largest child.
function wrapLines(mainSizes: ReadonlyArray<number | undefined>, crossSizes: ReadonlyArray<number | undefined>, inner: number, gap: number, crossGap: number): number | undefined {
  if (!num(inner) || !mainSizes.every(num) || !crossSizes.every(num)) return undefined;
  const lines: number[] = [];
  let used = -1;
  mainSizes.forEach((w, i) => {
    const h = crossSizes[i] ?? 0;
    if (used >= 0 && used + gap + w <= inner + 1) { used += gap + w; lines[lines.length - 1] = Math.max(lines[lines.length - 1] ?? 0, h); }
    else { used = w; lines.push(h); }
  });
  return lines.reduce((s, v) => s + v, 0) + crossGap * Math.max(0, lines.length - 1);
}

// A wrapping list's gap between its tracks: rowGap between a row's wrapped rows, columnGap between a column's
// wrapped columns (CSS row-gap/column-gap follow the axes, not flex-direction). An export from before the producer
// told the two apart wrote rowGap for a column too — the producer never writes rowGap on a flex column, so a column's
// rowGap is still read as its track gap when columnGap is absent.
function trackGap(L: LayoutSpec, dir: "row" | "column"): number {
  if (dir === "row") return typeof L.rowGap === "number" ? L.rowGap : 0;
  return typeof L.columnGap === "number" ? L.columnGap : typeof L.rowGap === "number" ? L.rowGap : 0;
}

/** a layout's padding as [top, right, bottom, left] (0 where unstated) */
function padOf(L: LegacyLayout): number[] {
  const pad = Array.isArray(L.padding) ? L.padding.slice(0, 4) : PAD_KEYS.map((k) => L[k]);
  return [0, 1, 2, 3].map((i) => { const v = pad[i]; return typeof v === "number" ? v : 0; });
}
/** The size of a box's in-flow content along one axis, padding excluded: the children and gaps along the main axis, the
 *  largest child across it. A WRAPPING list's main axis is its largest child (its padding sets the wrap point); its
 *  counter axis holds the stacked lines (wrapLines) when the main size is known. null = not computable (no box, a grid or
 *  absolute layout, no in-flow child, a child with no size). */
function contentExtent(n: IrNode, L: LegacyLayout, ax: "x" | "y"): number | null {
  const b = n.box;
  if (!b || L.display === "grid" || L.mode === "absolute") return null;
  const dir = L.flexDirection === "column" ? "column" : "row";
  const flow = inFlowChildren(n);
  const sizes = flow.map((c) => (c.box ? (ax === "x" ? c.box.w : c.box.h) : undefined));
  if (!flow.length || !sizes.every(num)) return null;
  const spaced = L.justifyContent === "space-between" || L.justifyContent === "space-evenly" || L.justifyContent === "space-around";
  const g = !spaced && typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" && !spaced ? L.itemSpacing : 0;
  const main = (dir === "row") === (ax === "x");
  const wraps = L.flexWrap === "wrap";
  if (main && !wraps) return sizes.reduce((s, v) => s + v, 0) + g * Math.max(0, flow.length - 1);
  if (!main && wraps) {
    const pad = padOf(L);
    const mainSize = ax === "x" ? b.h : b.w;
    const [m0, m1] = ax === "x" ? [0, 2] : [3, 1];
    const mainSizes = flow.map((c) => (c.box ? (ax === "x" ? c.box.h : c.box.w) : undefined));
    return wrapLines(mainSizes, sizes, mainSize - (pad[m0] ?? 0) - (pad[m1] ?? 0), g, trackGap(L, dir)) ?? Math.max(...sizes);
  }
  return Math.max(...sizes);
}

function paddingNotShown(n: IrNode, L: LegacyLayout, pad: readonly number[]): Array<{ sides: PadSide[]; why: string }> {
  const b = n.box;
  if (!b || L.display === "grid" || L.mode === "absolute") return [];
  const dir = L.flexDirection === "column" ? "column" : "row";
  const flow = inFlowChildren(n);
  const out: Array<{ sides: PadSide[]; why: string }> = [];
  for (const ax of ["x", "y"] as const) {
    if (ax === "x" ? n.widthMode : n.heightMode) continue; // hug/fill: the box follows the content, padding shows
    const size = ax === "x" ? b.w : b.h;
    const [i0, i1] = ax === "x" ? [3, 1] : [0, 2];
    const a = pad[i0] ?? 0, z = pad[i1] ?? 0;
    if (!num(size) || (a === 0 && z === 0)) continue;
    const sides: PadSide[] = ax === "x" ? ["left", "right"] : ["top", "bottom"];
    const main = (dir === "row") === (ax === "x");
    const dim = ax === "x" ? "width" : "height";
    const wraps = L.flexWrap === "wrap";
    const content = contentExtent(n, L, ax);
    if (content !== null) {
      if (a + z + content > size + 1) {
        // Figma still insets the first child by the START padding of a start-aligned box whose content
        // overflows (the overflow runs out at the end) — only the end side cannot show; mirrored for end alignment;
        // both only when the content is centred (space-around/space-evenly centre under negative free space in CSS
        // flexbox; space-between starts at the start).
        const al0 = main ? L.justifyContent : L.alignItems;
        const al = al0 === "space-around" || al0 === "space-evenly" ? "center" : al0;
        const lost: PadSide[] = al === "center" ? sides : al === "flex-end" ? [sides[0] ?? "left"] : [sides[1] ?? "right"];
        const shown = lost.filter((sd) => (pad[PAD_SIDES.indexOf(sd)] ?? 0) !== 0);
        if (shown.length) out.push({ sides: shown, why: `padding ${a}+${z} plus its content (${r2(content)}px) exceeds the fixed ${size}px ${dim}, and the content is ` +
          `${al === "center" ? "centred" : al === "flex-end" ? "end-aligned" : "start-aligned"} — the design cannot show the ${shown.join("/")} padding, so the build need not have it` });
        continue;
      }
    }
    // (a wrapping list whose lines are spread by alignContent space-between puts its first and last line against the
    // padding, so that padding shows even with centred items)
    const centred = main ? L.justifyContent === "center" : L.alignItems === "center" && !(wraps && L.alignContent === "space-between");
    const grows = flow.some((c) => (main ? growsAlong(c, dir) : (ax === "x" ? c.widthMode === "fill" : c.heightMode === "fill") || c.alignSelf === "stretch"));
    if (flow.length && centred && a === z && !grows && !(main && wraps))
      out.push({ sides, why: `content centred in a fixed ${size}px ${dim} with equal padding (${a}) — the padding moves nothing, so the build need not have it` });
  }
  return out;
}

/** how far in its parent's box a layer without a place of its own starts (its parent stacks it); null: not worked out (a grid, a wrapping list) */
function stackedAt(p: IrNode, n: IrNode, ax: "x" | "y"): number | null {
  const L = p.layout, size = ax === "x" ? p.box?.w : p.box?.h, own = ax === "x" ? n.box?.w : n.box?.h;
  if (!L || !num(size) || !num(own) || n.absolute || L.display === "grid" || L.mode === "absolute" || L.flexWrap === "wrap") return null;
  const pad = padOf(L), [start = 0, end = 0] = ax === "x" ? [pad[3], pad[1]] : [pad[0], pad[2]], flow = inFlowChildren(p), main = (L.flexDirection !== "column") === (ax === "x"), content = contentExtent(p, L, ax);
  if (!main) { const by = n.alignSelf ?? L.alignItems; return by === "center" ? (start + size - end - own) / 2 : by === "max" || by === "flex-end" ? size - end - own : by === "baseline" ? null : start; }
  if (content === null || L.justifyContent === "space-around" || L.justifyContent === "space-evenly") return null;
  const spread = L.justifyContent === "space-between", gap = spread ? Math.max(0, (size - start - end - content) / Math.max(1, flow.length - 1)) : L.gap ?? 0;
  const before = flow.slice(0, flow.indexOf(n)).reduce((s, c) => s + ((ax === "x" ? c.box?.w : c.box?.h) ?? 0) + gap, 0), free = size - start - end - content;
  return start + before + (spread ? 0 : L.justifyContent === "center" ? free / 2 : L.justifyContent === "flex-end" ? free : 0);
}
/** Where a TEXT that runs past the edge of a layer around it that clips its content shows (types.ts VerifySpec.clipped); undefined when none cuts it. */
function clippedOf(n: IrNode, around: readonly IrNode[]): VerifySpec["clipped"] {
  if (n.type !== "TEXT" || !around.some((a) => a.clip === true)) return undefined;
  const plain = !n.strokes && !(n.effects ?? []).length, align = n.font?.align;
  const of = (ax: "x" | "y"): [number | null, number | null] | undefined => {
    const sizeOf = (b: Partial<Box> | undefined): number | undefined => (ax === "x" ? b?.w : b?.h);
    let at: number | null = null, lo = -Infinity, hi = Infinity, least = Infinity;
    for (const [i, a] of [...around, n].entries()) {
      const p = around[i - 1], own = a.box?.[ax], within: number | null = p && at !== null ? stackedAt(p, a, ax) : null;
      at = num(own) ? own : at !== null && within !== null ? at + within : null;
      const size = sizeOf(a.box);
      if (a === n || a.clip !== true || !num(size)) continue;
      if (at === null) least = Math.min(least, size); else { lo = Math.max(lo, at); hi = Math.min(hi, at + size); }
    }
    const size = sizeOf(n.box), ink = n.renderBox?.[ax], inkSize = sizeOf(n.renderBox), inked = plain && num(ink) && num(inkSize);
    if (!num(size)) return undefined;
    // (where it is in that layer is not known, but it is larger)
    if (size > least + 1 || (at === null && size > hi - lo + 1)) return [0, 0];
    if (at === null) return undefined;
    const from = inked ? Math.min(at, ink) : at, to = inked ? Math.max(at + size, ink + inkSize) : at + size, zero = at + (ax === "y" ? 0 : align === "center" ? size / 2 : align === "right" ? size : 0);
    return from < lo - 1 || to > hi + 1 ? [from < lo - 1 ? r2(lo - zero) : null, to > hi + 1 ? r2(hi - zero) : null] : undefined;
  };
  const x = of("x"), y = of("y");
  return x || y ? { ...(x ? { x } : {}), ...(y ? { y } : {}) } : undefined;
}
const lineBoxWhy = (lh: number, h: number): string =>
  `the line box (${r2(lh)}px) is taller than the fixed text box (${r2(h)}px): Figma lets the line overflow the box — the build chooses: line-height ${r2(lh)} (the text overflows its box, as in Figma) or ${r2(h)} ` +
    `(the glyphs sit about ${r2((lh - h) / 2)}px higher); the TEXT height is not compared`;

/** The drawn state a node inherits from an ancestor that was drawn in one. `from` = the owner's name (for the why),
 *  `fromId` = its id (the probe hovers the OWNER, not this node — spec.drawnStateFrom). */
export interface InheritedState { state: DrawnState; why: string; from: string; fromId: string }
/** expectNode()'s context: the node's path, its frame (for positions), and any inherited drawn state. */
export interface ExpectContext { path?: string; frame?: Partial<VerifyFrame> | null; inheritedState?: InheritedState; frameId?: string;
  /** the plan declares this node a placeholder (deviations[] field "placeholder") */
  planPlaceholder?: boolean;
  /** how the parent sizes its width (absent = fixed, or no parent) — a fixed-width TEXT in a hug parent sizes it */
  parentWidthMode?: IrNode["widthMode"];
  /** ExpectOptions.capture */
  capture?: boolean }
/**
 * The spec row for one VISIBLE node, plus any design values the method cannot compare
 * (`notComparable`, each with a reason). `ctx` = { path, frame, inheritedState }.
 */
function expectNode(n: IrNode, ctx: ExpectContext = {}): { spec: VerifySpec; notComparable: NotComparable[] } {
  const spec: VerifySpec = { nodeId: n.id, name: n.name, type: n.type, ...ifDefined("path", ctx.path) };
  const notComparable: NotComparable[] = [];
  const skip = (field: string, value: JsonValue, why: string): number => notComparable.push({ nodeId: n.id, name: n.name, field, value, why });
  // (a captured text is named by its words, and its colour bound by its value: that either says "placeholder" says nothing.
  // The page's control says what it shows)
  const placeholder = n.type === "TEXT" && (ctx.planPlaceholder === true || (!ctx.capture && isPlaceholder(n)));
  const x: NodeSpecCtx = { n, spec, skip, paints: Array.isArray(n.fills) ? n.fills : [], placeholder, ...ifDefined("parentWidthMode", ctx.parentWidthMode), ...(ctx.capture ? { capture: true } : {}), ...(placeholder && ctx.planPlaceholder === true ? { placeholderFrom: "plan" as const } : {}) };
  expectText(x);
  expectFont(x);
  if (ctx.capture) { expectParts(x); expectBare(x, ctx.frame); expectPaints(x); } else { expectLines(x, ctx.frame); expectLineGaps(x); }
  expectPaint(x);
  expectPlaceholder(x);
  expectStroke(x);
  expectRadius(x);
  expectLayout(x);
  if (n.box) expectSize(x, n.box);
  expectPosition(x, ctx.frame);
  expectOpacity(x);
  // (a page is captured at rest: a colour bound to a variable named "hover" was bound by its value)
  if (!ctx.capture) expectDrawnState(x, ctx.inheritedState);
  expectUncompared(x);

  // The token NAME, carried through for the report. A mismatch whose spec value is bound to a token is
  // a token bug, not a number bug, and that distinction is what tells a reader where to look.
  if (n.tokens && Object.keys(n.tokens).length) spec.tokens = n.tokens;
  if (ctx.frameId) spec.frameId = ctx.frameId;
  return { spec, notComparable };
}
/** expectNode()'s state: the node, the spec row being filled, `skip` (a design value the method cannot compare, with
 *  why) and the node's fills (`paints`, [] when it states none). Each expect* step adds its fields in turn — the order of
 *  the steps is the order of the spec's keys. */
interface NodeSpecCtx { n: IrNode; spec: VerifySpec; skip: (field: string, value: JsonValue, why: string) => number; paints: Paint[];
  /** an input placeholder (isPlaceholder, or the plan says so) — and "plan" when the plan is why */
  placeholder: boolean; placeholderFrom?: "plan";
  /** the parent's width sizing (ExpectContext.parentWidthMode) */
  parentWidthMode?: IrNode["widthMode"];
  /** ExpectOptions.capture */
  capture?: boolean }
/** the copy and how it renders (text, textCase) */
function expectText({ n, spec, skip }: NodeSpecCtx): void {
  // `text` is where the producer writes a TEXT node's content (text.ts); the export never carries `characters`.
  if (n.text != null) spec.text = n.text;
  // Figma stores the typed string and applies the text case at render time (font.case) — `text` stays the
  // stored string, `textCase` says how it renders; --compare judges the RENDERED strings (renderedText). Small caps are
  // a font variant (smaller capitals), not different characters: not compared.
  const fcase = n.font ? n.font.case : undefined;
  if (n.text != null && (fcase === "upper" || fcase === "lower" || fcase === "title")) spec.textCase = fcase;
  else if (n.text != null && (fcase === "small_caps" || fcase === "small_caps_forced"))
    skip("text case", fcase, "small caps (font-variant) not compared — Figma draws the stored characters as small capitals; the build's font-variant is not measured");
}
/** how high a text's lines are, and the room between them: its paragraphs' spacing, its list items', and its empty lines */
function expectLineGaps({ n, spec, placeholder }: NodeSpecCtx): void {
  const runs = Array.isArray(n.runs) ? n.runs : [], font = n.font, text = spec.text;
  if (n.type !== "TEXT" || text === undefined || placeholder || !font) return;
  if (wideUnknown(text, [font.family, ...runs.map((r) => r?.font?.family ?? font.family)])) spec.wideUnknown = true;
  const own = runs.flatMap((r) => Array.from({ length: r?.text?.length ?? 0 }, () => r)), gaps: Array<[number, number] | null> = [];
  const highOf = (r: Partial<TextRun> | undefined): number | null => lineHeightPx(r?.font?.lineHeight ?? font.lineHeight, r?.font?.size ?? font.size), lines: Array<[number, number] | null> = [];
  let at = 0, sum: [number, number] | null = [0, 0], began = false;
  for (const [i, part] of text.split(/([\n\u2028\u2029])/).entries()) {
    const r = own[at], next = own[at + 1];
    if (i % 2 === 1) {
      // (a soft break stays in its paragraph; between list items Figma draws the list spacing only; between one and a paragraph, which is not known)
      const apart = r?.paragraphSpacing ?? font.paragraphSpacing ?? 0, items = font.listSpacing ?? 0, listed = runs.length ? !!r?.list : !!n.list;
      if (part === "\n" && runs.length && listed !== !!(next ?? r)?.list && apart !== items) sum = null;
      else if (part === "\n" && sum) sum[0] += listed ? items : apart;
    } else if (part.trim() !== "") {
      if (began) gaps.push(sum && [r2(sum[0]), sum[1]]);
      began = true;
      sum = [0, 0];
      // (a line that cannot wrap is as high as its highest part; else a row is as high as those on it)
      const highs = (own.length ? [...new Set(own.slice(at, at + part.length))] : [undefined]).map(highOf), known = highs.filter(num), most = Math.max(...known);
      lines.push(known.length < highs.length ? null : [n.autoResize === "width_and_height" ? most : Math.min(...known), most]);
    } else if (sum) {
      const high = highOf(r);
      if (high == null) sum[1]++; else sum[0] += high;
    }
    at += part.length;
  }
  if ([n, ...runs].some((r) => r?.list)) spec.list = true;
  if (gaps.some((g) => g === null || g[0] !== 0 || g[1] !== 0)) spec.lineGaps = gaps;
  if (lines.some((l) => (l === null ? spec.lineHeight !== undefined : l[0] !== spec.lineHeight || l[1] !== spec.lineHeight))) {
    spec.lineHigh = lines;
    const by = Map.groupBy(runs.filter((q) => q?.text?.trim()), (q) => q.font?.size ?? font.size);
    const known = [...by].flatMap(([size, of]) => { const highs = [...new Set(of.map(highOf))]; return num(size) && highs.length === 1 && num(highs[0]) ? [[String(size), highs[0]] as const] : []; });
    if (known.length) spec.sizeHigh = Object.fromEntries(known);
  }
  const spaced = (font.paragraphSpacing ?? 0) !== 0 || (font.listSpacing ?? 0) !== 0;
  if (spec.lineHeight === undefined && n.autoResize === "width_and_height" && num(n.box?.h) && !runs.length && !spaced && !font.leadingTrim) spec.lineAuto = r2(n.box.h / text.split(/[\n\u2028\u2029]/).length);
}
/** how the text's lines start: its alignment, its paragraphs' indents, and empty lines at its ends (text-lines.ts). The words of a list
 *  start further in than their characters say: all as far, when every line is an item of one kind and level and is left-aligned */
function expectLines({ n, spec, placeholder }: NodeSpecCtx, frame: ExpectContext["frame"]): void {
  const runs = Array.isArray(n.runs) ? n.runs : [], font = n.font, text = spec.text;
  if (n.type !== "TEXT" || text === undefined || placeholder || !font || font.hangingPunctuation) return;
  const listed = [n, ...runs].some((r) => r?.list || r?.indent), items = runs.length ? runs : [n];
  if (listed && (new Set(items.map((r) => `${String(r?.list)} ${String(r?.indent)}`)).size > 1 || !items[0]?.list || (font.align ?? "left") !== "left" || font.paragraphIndent || runs.some((r) => r?.paragraphIndent) || /^\s*[\n\u2028\u2029]|[\n\u2028\u2029]\s*$/.test(text))) return;
  spec.align = font.align === "center" || font.align === "right" ? font.align : "left";
  // (a line after a soft break goes on with the paragraph)
  // (one entry a UTF-16 unit, as `at` counts: an emoji is two)
  const own = runs.flatMap((r) => Array.from({ length: r?.text?.length ?? 0 }, () => r)), indents: number[] = [], worth: Array<[number | null, number | null]> = [];
  // what the plain spaces from `from` to `to` are worth in spaces of the letter at `by`
  const spacesOf = (from: number, to: number, by: number): number | null => {
    const f = own[by]?.font, size = num(f?.size) ? f.size : font.size;
    let sum = 0;
    for (const r of own.slice(from, to)) {
      const g = r?.font, high = num(g?.size) ? g.size : font.size;
      if ((g?.family ?? font.family) !== (f?.family ?? font.family) || JSON.stringify(g?.letterSpacing) !== JSON.stringify(f?.letterSpacing) || !num(size) || !num(high) || size <= 0) return null;
      sum += high / size;
    }
    return r2(sum);
  };
  let at = 0;
  for (const [i, part] of text.split(/([\n\u2028\u2029])/).entries()) {
    if (i % 2 === 0) {
      indents.push(i > 0 && text[at - 1] !== "\n" ? 0 : font.paragraphIndent ?? own[at]?.paragraphIndent ?? 0);
      const lead = leadOf(part).length, tail = tailOf(part).length, end = at + part.length;
      worth.push([lead < part.length ? spacesOf(at, at + lead, at + lead) : 0, spacesOf(end - tail, end, end - tail - 1)]);
      if (own.length === text.length && (worth.at(-1)?.[0] !== (lead < part.length ? lead : 0) || worth.at(-1)?.[1] !== tail)) spec.lineSpaces = worth;
    }
    at += part.length;
  }
  if (listed) return;
  if (indents.some((x) => x !== 0)) spec.lineIndents = indents;
  if (n.autoResize !== "width_and_height" && num(n.box?.w)) {
    spec.lineRoom = n.box.w;
    if (spec.align !== "left" && num(n.box.x) && num(frame?.x)) spec.lineRoomX = r2(n.box.x - frame.x);
  }
  // (as many lines as its box is high, where that follows them)
  if (n.autoResize === "height" && num(n.box?.h) && spec.lineHeight !== undefined && spec.lineHeight > 0 && !font.paragraphSpacing && !runs.length && Math.round(n.box.h / spec.lineHeight) > indents.length) spec.linesWrap = true;
  const { before, after, body } = splitEnds(text);
  const hugs = n.autoResize === "height" || n.autoResize === "width_and_height", h = n.box?.h, high = spec.lineHeight ?? (n.autoResize === "width_and_height" && num(h) && !runs.length && !font.paragraphSpacing ? h / indents.length : undefined);
  // (its words are as far down as the box's free room puts them: how many rows they are is told by how high their ink is)
  const inked = !n.strokes && !(n.effects ?? []).length && num(n.renderBox?.h) && num(font.size) && high !== undefined ? 1 + Math.max(0, Math.round((n.renderBox.h - font.size) / high)) : undefined;
  const free = hugs || font.valign === undefined ? 0 : num(h) && high !== undefined && inked !== undefined ? (h - (before + inked + after) * high) * (font.valign === "bottom" ? 1 : 0.5) : undefined;
  if (body && (before || (after && !hugs && font.valign !== undefined)) && high !== undefined && free !== undefined) {
    spec.firstLineIn = r2(free + before * high);
    if (num(n.box?.y) && num(frame?.y)) spec.firstLineTop = r2(n.box.y - frame.y + free + before * high);
  }
  if (after && body) { if (!hugs) { if (font.valign === undefined || free !== undefined) spec.linesHeight = null; } else if (num(n.box?.h)) spec.linesHeight = n.box.h; }
}
/** A font's letter spacing, px. Figma's percent is a share of the font size; the producer writes "percent" (an older export
 *  "PERCENT") — read as px, -2% on 20px text would be expected as -2px, not -0.4px. */
function spacingPx(f: Pick<Partial<FontSpec>, "letterSpacing" | "size">): number | undefined {
  const ls: { value?: number; unit?: string } | undefined = f.letterSpacing;
  if (!ls || typeof ls.value !== "number") return undefined;
  if (String(ls.unit).toLowerCase() !== "percent") return ls.value;
  return typeof f.size === "number" ? r2((ls.value / 100) * f.size) : undefined;
}
/** the typography: family, size, weight, line height, letter spacing and the font colour */
function expectFont({ n, spec, skip, capture }: NodeSpecCtx): void {
  if (!n.font) return;
  // (spaces before the first words can have a font of their own, which the node's then is)
  const worded = capture || n.type !== "TEXT" ? undefined : (n.runs ?? []).find((r) => typeof r?.text === "string" && r.text.trim() !== ""), font: Partial<FontSpec> = worded && worded !== n.runs?.[0] ? { ...n.font, ...worded.font } : n.font;
  if (font.family !== undefined) spec.fontFamily = font.family;
  if (typeof font.size === "number") spec.fontSize = font.size;
  const parts = Array.isArray(n.runs) ? n.runs.filter((r) => typeof r?.text === "string" && r.text.trim() !== "") : [], partSizes = [...new Set(parts.map((r) => r.font?.size ?? n.font?.size))];
  const raised = (f: Partial<FontSpec> | undefined): boolean => f?.openType?.some((t) => /^(sups|subs|sinf|ordn)$/i.test(t)) ?? false;
  if (n.type === "TEXT" && !capture && (partSizes.length > 1 || [n.font, ...parts.map((r) => r.font)].some(raised))) spec.sizes = true;
  if (spec.sizes && [n.font, ...parts.map((r) => r.font)].some(raised)) skip("superscript or subscript size", parts.find((r) => raised(r.font))?.text ?? n.text ?? null, "a font feature draws these characters smaller than the size the export states \u2014 check by eye how large they are");
  // Mixed text's node `font` is its FIRST run's (text.ts serializeText): with several weights, none is the element's, and each
  // part's own is compared (expectRuns; a capture's, expectParts).
  const runWeights = [...new Set((Array.isArray(n.runs) ? n.runs : []).map((r) => (r && r.font ? fontWeightOf(r.font) : null)).filter((w) => w != null))];
  const w = fontWeightOf(n.font);
  if (runWeights.length <= 1 && w != null) spec.fontWeight = w;
  const lh = lineHeightPx(font.lineHeight, font.size);
  if (lh != null) spec.lineHeight = lh;
  const ls = spacingPx(font);
  if (ls !== undefined) spec.letterSpacing = ls;
  const runs = colouredRuns(n), colour = firstColour(n);
  if (n.type === "TEXT" && !capture) expectRuns(n, spec, raised);
  if (!runs) { if (colour) spec.color = normColor(colour); return; }
  // in several colours: the first part that shows says the text's (a gradient or image on a part: expectUncompared)
  const first = shownColour(runs[0]);
  if (first !== null) spec.color = first;
}
/** the one colour a part shows, as it shows (`font.color` of a gradient or a stack is its top solid); null: it has none */
const shownColour = (r: DrawnRun | undefined): string | null => { const c = r && !r.byEye && r.solids.length === 1 ? r.solids[0] : undefined; return c ? normColor(formatHex(c)) : null; };
/** the parts of a text that differ in size, weight or colour, each as the export states it */
function expectRuns(n: IrNode, spec: VerifySpec, raised: (f: Partial<FontSpec> | undefined) => boolean): void {
  const looks = (n.runs ?? []).map((r): TextLook => ({ text: r?.text ?? "",
    ...(raised(r?.font) || !num(r?.font?.size ?? n.font?.size) ? {} : { size: Number(r?.font?.size ?? n.font?.size) }), ...ifDefined("weight", fontWeightOf(r?.font ?? {}) ?? undefined),
    // (null: a gradient, an image, several see-through paints, or a part nobody can see)
    color: shownColour(drawnRuns({ ...n, runs: [r] })[0]) }));
  // (in another family, spacing or line height only: then the element's own is the first part's too)
  // (the export leaves out a letter spacing of 0)
  const more = (n.runs ?? []).map((r) => ({ family: r?.font?.family, lineHeight: lineHeightPx(r?.font?.lineHeight, r?.font?.size ?? n.font?.size) ?? undefined, letterSpacing: spacingPx(r?.font ?? {}) ?? 0 }));
  for (const key of ["family", "lineHeight", "letterSpacing"] as const) if (new Set(more.flatMap((m, i) => (looks[i]?.text.trim() ? [m[key]] : []))).size > 1) for (const [i, l] of looks.entries()) Object.assign(l, ifDefined(key, more[i]?.[key]));
  const styles = (n.runs ?? []).flatMap((r, i) => (r?.text?.trim() ? [JSON.stringify([{ ...looks[i], text: "" }, r.font?.family, r.font?.letterSpacing, r.font?.lineHeight])] : []));
  if (new Set(styles).size > 1) spec.runs = looks;
}
/** what a captured frame does not paint (an instance paints as its component does) */
function expectBare({ n, spec, paints }: NodeSpecCtx, frame: ExpectContext["frame"]): void {
  // (a text's element: one of its own, which would be written as a frame if it painted)
  if (n.type === "TEXT" && num(n.box?.y) && num(frame?.y) && n.font?.valign === undefined) spec.textTop = r2(n.box.y - frame.y);
  if (n.type === "TEXT") { spec.bare = { background: true, border: true }; return; }
  if (n.type !== "FRAME") return;
  const shown = paintsShown(paints), st = n.strokes, line = !!st && ((st.colors ?? []).length > 0 || (st.paints ?? []).length > 0);
  const square = n.radius === undefined || n.radius === 0;
  // (the frame around an instance that is the --root element: the paint is the instance's)
  if (n.id === frame?.nodeId && n.children?.length === 1 && n.children[0]?.type === "INSTANCE") return;
  const bare = { ...(shown.length ? {} : { background: true as const }), ...(line ? {} : { border: true as const }), ...(square && (shown.length || line) ? { radius: true as const } : {}), ...(shown.some((p) => p.type === "image") || n.asset ? {} : { picture: true as const }) };
  if (Object.keys(bare).length) spec.bare = bare;
}
/** a captured frame's or text's shadows, and a frame's gradients: what the page is held to, none among it. One that states less than
 *  is compared is left to the eye (expectUncompared). */
function expectPaints({ n, spec, paints }: NodeSpecCtx): void {
  if (n.type !== "FRAME" && n.type !== "TEXT") return;
  const shadows = (Array.isArray(n.effects) ? n.effects : []).flatMap((e) => (e.type === "drop_shadow" || e.type === "inner_shadow" ? [e] : []));
  if (shadows.every((e) => typeof e.color === "string" && e.behindNode !== true && (e.blendMode === undefined || e.blendMode === "normal"))) spec.shadows = shadows.map((e) => ({ type: e.type, color: e.color ?? "", offset: { x: e.offset?.x ?? 0, y: e.offset?.y ?? 0 }, radius: e.radius ?? 0, ...(e.spread ? { spread: e.spread } : {}) }));
  const box = n.box;
  if (n.type !== "FRAME" || !box || !num(box.w) || !num(box.h)) return;
  const all = paints.flatMap((p) => (p && p.type === "gradient" && p.visible !== false ? [p] : [])), placed = all.flatMap((p) => placedGradient(p, box) ?? []);
  if (placed.length === all.length) spec.gradients = placed;
}
/** a captured text's characters by style: what its export states of each part's font and colour */
function expectParts({ n, spec }: NodeSpecCtx): void {
  if (n.type !== "TEXT" || typeof n.text !== "string") return;
  const runs: Array<Partial<TextRun>> = Array.isArray(n.runs) && n.runs.length ? n.runs : [{ text: n.text, ...ifDefined("font", n.font) }];
  const drawn = drawnRuns(n);
  spec.spaces = spacesOf(runs.map((r) => ({ text: r.text ?? "", ...ifDefined("letterSpacing", spacingPx(r.font ?? {})) })));
  const indent = n.font?.paragraphIndent ?? runs[0]?.paragraphIndent;
  if (indent) spec.indent = indent;
  const later: Array<[number, number]> = [];
  let line = 0;
  for (const r of runs) for (const [i, part] of (r.text ?? "").split("\n").entries()) {
    if (i) line++;
    const by = r.paragraphIndent ?? n.font?.paragraphIndent;
    if (line && part && by && later[later.length - 1]?.[0] !== line) later.push([line, by]);
  }
  if (later.length) spec.indents = later;
  spec.parts = runs.flatMap((r): TextPart[] => {
    if (typeof r?.text !== "string" || !r.text.trim()) return [];
    const f = r.font ?? {}, w = fontWeightOf(f), paint = drawn.find((d) => d.text === r.text && d.font === r.font);
    const one = paint && !paint.byEye && paint.solids.length === 1 ? paint.solids[0] : undefined;
    const color = paint ? (one ? normColor(formatHex(one)) : paint.byEye || paint.solids.length ? null : undefined) : normColor(f.color);
    return [{ text: r.text, ...ifDefined("color", color ?? (color === null && paint ? null : undefined)), ...ifDefined("family", f.family), ...(typeof f.size === "number" ? { size: f.size } : {}), ...ifDefined("weight", w ?? undefined),
      italic: f.fontStyle === "italic" || /italic|oblique/i.test(f.weight ?? ""), decoration: f.decoration === "strikethrough" ? "line-through" : f.decoration ?? "",
      ...ifDefined("letterSpacing", spacingPx(f)), ...ifDefined("lineHeight", lineHeightPx(f.lineHeight, f.size) ?? undefined), case: /^(upper|lower|title)$/.test(f.case ?? "") ? f.case ?? "" : "" }];
  });
}
/** the solid fill that shows (a vector's fill, a box's background, a TEXT's colour) and whether other paint decorates it */
function expectPaint({ n, spec, paints }: NodeSpecCtx): void {
  const fill = solidDrawn(Array.isArray(n.fills) ? n.fills : []);
  // A TEXT node's fill is its TEXT colour, not a background — conflating the two is how a chip with a
  // missing background still looked "bound".
  if (fill && n.type !== "TEXT") {
    // (no one colour: listed as not compared, expectUncompared)
    if (fill.color === null) spec.decorated = true;
    else if (isPaintNode(n)) spec.fill = fill.color;
    else spec.backgroundColor = fill.color;
    if (fill.under !== undefined) spec.paintUnder = fill.under;
  }
  if (fill && fill.color !== null && n.type === "TEXT" && !spec.color) spec.color = fill.color;
  // Paint this method does not compare (a shadow, a blur, a gradient or image fill) is still paint: such a
  // wrapper is drawn, so a plan may never fold it away.
  if ((Array.isArray(n.effects) && n.effects.length > 0) || paints.some((p) => p && p.type !== "solid" && p.visible !== false)) spec.decorated = true;
}
/** an input placeholder's copy and colour move to placeholderText / placeholderColor */
function expectPlaceholder({ spec, placeholder, placeholderFrom }: NodeSpecCtx): void {
  if (placeholder) {
    spec.placeholder = true;
    if (placeholderFrom) spec.placeholderFrom = placeholderFrom;
    if (spec.text !== undefined) { spec.placeholderText = spec.text; delete spec.text; }
    if (spec.color !== undefined) { spec.placeholderColor = spec.color; delete spec.color; }
  }
}
/** the border: colour, one width or per-side widths, and the stroke alignment */
function expectStroke({ n, spec }: NodeSpecCtx): void {
  // `strokes` is an OBJECT, not an array of paints: `{colors:[…], weight | weights:{top,right,
  // bottom,left}, align, dash, …}` (figma-plugin/src/paint.ts simplifyStrokes). Treating it as an
  // array is how this blew up on the first real export it saw.
  const st = n.strokes;
  if (st && typeof st === "object" && Array.isArray(st.colors) && st.colors.length) {
    // (`colors` lists the solids from the bottom up; with other paints among them the lowest is kept)
    spec.borderColor = st.paints ? normColor(st.colors[0]) : solidDrawn(st.colors.map((color) => ({ type: "solid", color })))?.color ?? normColor(st.colors[0]);
    if (typeof st.weight === "number") spec.borderWidth = st.weight;
    // Per-side weights (a divider with only a bottom border) have no single CSS `border-width` to
    // compare against, so record them as their own field rather than picking one arbitrarily.
    else if (st.weights && typeof st.weights === "object") { const ws = st.weights;
      spec.borderWidths = (["top", "right", "bottom", "left"] as const).map((k) => { const v = ws[k]; return typeof v === "number" ? v : 0; }); }
    if (st.align) spec.strokeAlign = st.align; // (after the weight/weights chain)
    if (n.strokesInLayout) spec.strokesInLayout = true;
  }
}
/** the corner radius — one number or per corner, and not compared on a layer that draws nothing */
function expectRadius({ n, spec, skip, paints }: NodeSpecCtx): void {
  const st = n.strokes;
  // Radius: one number, or per-corner. A per-corner radius with UNEQUAL corners (a table header
  // rounded only at the top) is compared corner by corner — reading `radius.tl` only would give
  // a card rounded at the bottom ({bl,br}) no radius spec at all.
  // a radius shows only where something draws the corners — a visible fill or stroke, an effect, or a clip of
  // the content. On a layer that draws none of them it is invisible in Figma too, and a build need not carry it.
  const drawsBox = paints.some((p) => p && p.visible !== false) || !!(st && ((Array.isArray(st.colors) && st.colors.length > 0) || (Array.isArray(st.paints) && st.paints.some((p) => p && p.visible !== false))))
    || (Array.isArray(n.effects) && n.effects.length > 0) || n.clip === true;
  if (n.radius !== undefined && n.radius !== null && !drawsBox && n.type !== "TEXT") {
    const r = n.radius;
    const rv: JsonValue = typeof r === "number" ? r : { ...ifDefined("tl", r.tl), ...ifDefined("tr", r.tr), ...ifDefined("br", r.br), ...ifDefined("bl", r.bl) };
    if (typeof r !== "number" || r !== 0) skip("border-radius", rv,
      "radius on a layer that draws nothing (no visible fill, stroke or effect, and it does not clip its content) — its corners are invisible in the design too");
  } else if (typeof n.radius === "number") spec.borderRadius = n.radius;
  else if (n.radius && typeof n.radius === "object") {
    const rc = n.radius;
    const corner = (v: unknown): number => (num(v) ? v : 0);
    const c = { tl: corner(rc.tl), tr: corner(rc.tr), br: corner(rc.br), bl: corner(rc.bl) };
    if (c.tr === c.tl && c.br === c.tl && c.bl === c.tl) spec.borderRadius = c.tl;
    else spec.radiusCorners = c;
  }
}
/** the auto-layout gap and padding — never compared on an exported asset leaf, whose inset is baked into the file */
function expectLayout(x: NodeSpecCtx): void {
  const { n, skip } = x;
  const L: LegacyLayout | undefined = n.layout;
  // an asset/geometry/assetSkipped leaf is one exported image — whatever padding/gap an older export inferred for it is
  // the inset already baked into the file (current exports carry no `layout` on such a leaf). Never compared.
  if (L && typeof L === "object" && (n.asset || n.geometry || n.assetSkipped)) {
    const BAKED = "inset baked into the exported asset";
    const g = typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" ? L.itemSpacing : undefined;
    if (g !== undefined) skip("gap", g, BAKED);
    const pad = Array.isArray(L.padding) ? L.padding.slice(0, 4) : PAD_KEYS.some((k) => typeof L[k] === "number") ? PAD_KEYS.map((k) => L[k]) : null;
    if (pad && pad.some((v) => typeof v === "number" && v !== 0)) skip("padding", pad.map((v) => (typeof v === "number" ? v : 0)), BAKED);
  } else if (L && typeof L === "object" && x.capture && L.inferred) {
    // verify after write: a frame the capture wrote without auto-layout, whose layout Figma inferred — its gap and padding
    // are Figma's reading of where the children sit, which their positions are compared for instead
    const INFERRED = "an inferred layout (the frame has no auto-layout): its gap and padding are a reading of the children's positions, which are compared instead";
    const g = typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" ? L.itemSpacing : undefined;
    if (g !== undefined) skip("gap", g, INFERRED);
    const pad = Array.isArray(L.padding) ? L.padding.slice(0, 4) : PAD_KEYS.some((k) => typeof L[k] === "number") ? PAD_KEYS.map((k) => L[k]) : null;
    if (pad && pad.some((v) => typeof v === "number" && v !== 0)) skip("padding", pad.map((v) => (typeof v === "number" ? v : 0)), INFERRED);
  } else if (L && typeof L === "object") {
    expectGap(x, L);
    expectPadding(x, L);
  }
}
/** the stored gap, when it separates laid-out children (otherwise it is auto-layout slack, listed with why) */
function expectGap({ n, spec, skip }: NodeSpecCtx, L: LegacyLayout): void {
  const g = typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" ? L.itemSpacing : undefined;
  if (g !== undefined) {
    // A stored gap is only a GAP when it separates laid-out children. Three shapes where it is not
    // (real pulls showed `gap 200 → 16`, `gap 146`, `gap 160` that were all Figma auto-layout slack):
    const dir = L.flexDirection === "column" ? "column" : "row";
    const flow = inFlowChildren(n);
    if (flow.length < 2) skip("gap", g, `fewer than two laid-out children (${flow.length}) — a gap has nothing to separate`);
    // primaryAxisAlignItems distribution modes (SPACE_BETWEEN/SPACE_EVENLY/SPACE_AROUND) all space
    // children by dividing the frame's free space along the primary axis, ignoring itemSpacing
    // (Figma Help Center, "Guide to auto layout", article 31289464393751: gap can be a number or
    // "Auto — choose from Between, Around, and Evenly auto spacing options", which "match CSS
    // property values space-between, space-evenly and space-around respectively") — so the stored
    // value is slack for all three, not just space-between.
    else if (L.justifyContent === "space-between" || L.justifyContent === "space-evenly" || L.justifyContent === "space-around")
      skip("gap", g, `${L.justifyContent}: Figma ignores item spacing here, so the stored value is slack, not a gap`);
    else if (flow.some((c) => growsAlong(c, dir))) skip("gap", g,
      "a child fills the main axis, so the stored gap and that child's size trade off — placement is checked through the children's positions and sizes instead");
    else spec.gap = g;
  }
}
/** the padding (top, right, bottom, left), less the sides the design cannot show (paddingSkip) */
function expectPadding({ n, spec, skip }: NodeSpecCtx, L: LegacyLayout): void {
  let pad: Array<number | undefined> | null = null;
  if (Array.isArray(L.padding)) pad = L.padding.slice(0, 4);
  else if (PAD_KEYS.some((k) => typeof L[k] === "number")) pad = PAD_KEYS.map((k) => L[k]);
  if (pad && pad.some((v) => typeof v === "number" && v !== 0)) {
    const p4 = pad.map((v) => (typeof v === "number" ? v : 0));
    // padding that cannot show on a FIXED axis is not compared there (paddingSkip + a notComparable row per axis)
    const skipped: NonNullable<VerifySpec["paddingSkip"]> = [];
    for (const ax of paddingNotShown(n, L, p4)) {
      skipped.push(...ax.sides);
      skip(`padding (${ax.sides.join("/")})`, ax.sides.map((sd) => p4[PAD_SIDES.indexOf(sd)] ?? 0), ax.why);
    }
    if (skipped.length < 4) spec.padding = p4;
    if (skipped.length && skipped.length < 4) spec.paddingSkip = skipped;
  }
}
/** the size: a TEXT's width (expectTextSize), any other node's width, height and hug/fill sizing */
function expectSize(x: NodeSpecCtx, box: Box): void {
  const { n, spec } = x;
  if (n.type === "TEXT") expectTextSize(x, box);
  else {
    if (typeof box.w === "number") spec.width = box.w;
    if (typeof box.h === "number") spec.height = box.h;
    // a hug axis may GROW in the build (more content) without the match being wrong
    if (n.widthMode || n.heightMode) spec.sizing = { ...ifDefined("w", n.widthMode), ...ifDefined("h", n.heightMode) };
    // an exported asset: built as an <img>/<svg>, that leaf is the node (its box is compared)
    if (n.asset || n.geometry) spec.asset = true;
    else expectNominalOverflow(x, box);
  }
}
/** a fixed axis whose in-flow content (with padding) overflows the box and is not clipped: Figma shows the content past the
 *  box, so the design's nominal size is not what it shows — recorded (nominalOverflow), the size spec stays the nominal box */
function expectNominalOverflow({ n, spec }: NodeSpecCtx, box: Box): void {
  const L = n.layout;
  if (!L || typeof L !== "object" || n.clip === true || n.assetSkipped) return;
  const pad = padOf(L);
  const over: NonNullable<VerifySpec["nominalOverflow"]> = {};
  for (const ax of ["x", "y"] as const) {
    if (ax === "x" ? n.widthMode : n.heightMode) continue; // hug/fill: the box follows the content (or the parent)
    const size = ax === "x" ? box.w : box.h;
    const extent = contentExtent(n, L, ax);
    if (!num(size) || extent === null) continue;
    const content = r2(extent + (ax === "x" ? (pad[3] ?? 0) + (pad[1] ?? 0) : (pad[0] ?? 0) + (pad[2] ?? 0)));
    if (content > size + 1) over[ax === "x" ? "w" : "h"] = { nominal: size, content };
  }
  if (over.w || over.h) spec.nominalOverflow = over;
}
/** a TEXT's width (its box or its ink, or not comparable with why) and a line box taller than a fixed text box */
function expectTextSize({ n, spec, skip, placeholder, parentWidthMode, capture }: NodeSpecCtx, box: Box): void {
  // a TEXT's width. Hug text (autoResize width_and_height) IS its box — compared with
  // the Range width, tolerance 1. Any other text box (fixed or fill width, height-auto) is wider than its words:
  // the build's element hugs the text, so the design's INK width (renderBox.w) is compared, tolerance textInk.
  // Truncation set (ellipsis / line clamp): a Range spans the full unclipped string (text-overflow keeps it), so a
  // text the DESIGN truncates has no comparable width — but one whose ink ends well inside its box (a "12" in a
  // 121px cell set to truncate) is not truncated, and its ink is its full width. Several lines: not compared.
  // No height: neither a Range nor the element gives the line box Figma's text box has (see LIMITS).
  // A placeholder's characters are not in the DOM (the input's placeholder attribute): no Range measures them.
  const rb = n.renderBox;
  const lines = typeof n.maxLines === "number" ? n.maxLines : 0;
  const truncSet = n.autoResize === "truncate" || n.truncate === true || lines > 0;
  const truncated = truncSet && (lines > 1 || !rb || !num(rb.w) || rb.w >= box.w - TOLERANCE.textInk);
  const shaded = shadowed(n);
  if (!capture && truncated && !placeholder) spec.truncates = true;
  if (!capture && !placeholder && blankIsWidest(n)) spec.blankLine = true;
  // a FIXED-width text box inside a parent that hugs its width: the box (not the words) sizes the parent, so it is
  // compared — against the text's own element (verify-compare: never a container), whatever happens to its words
  const sizesParent = !placeholder && !n.widthMode && n.autoResize !== "width_and_height" && parentWidthMode === "hug" && num(box.w);
  if (sizesParent && (truncated || shaded || (rb && num(rb.w)))) spec.boxWidth = box.w;
  if (placeholder) skip("width", box.w, "an input placeholder: its characters are not in the DOM (the placeholder attribute), so no Range measures their width");
  else if (truncated) skip("width", box.w, "truncated text (ellipsis / line clamp) the design truncates or wraps: a Range over it measures the full unclipped string, not the box");
  else if (n.autoResize === "width_and_height" && capture && shaded) skip("width", box.w, "a hugging text with a shadow: its box is sized by Figma's own font metrics, and its ink (renderBox) has the shadow in it \u2014 check it by eye");
  else if (n.autoResize === "width_and_height" && capture && rb && num(rb.w)) {
    // verify after write: Figma sized the hugging box with its own font metrics; the words' ink is what both draw
    spec.width = rb.w;
    spec.widthFrom = "renderBox";
    skip("width (text box)", box.w, "a hugging text box Figma sized with its own font metrics — the ink width (renderBox) is compared instead");
  } else if (n.autoResize === "width_and_height" && rb && indentedInk(n, capture)) {
    spec.width = rb.w;
    spec.widthFrom = "renderBox";
    skip("width (text box)", box.w, "a hugging text box with the spaces its text starts with — the width of its letters (the ink, renderBox) is compared instead, and their x");
  } else if (n.autoResize === "width_and_height") {
    spec.width = box.w;
    // (its ink tells whether the box is a pixel wider than the words need, but where the box holds white space beside them, which the ink has not)
    if (!capture && !blankIsWidest(n) && ![n, ...(n.runs ?? [])].some((r) => r?.list) && !/(^|[\n\u2028\u2029])\s|[^\S\n\u2028\u2029]+[\n\u2028\u2029]|[^\S ] *$/.test(n.text ?? "")) {
      const lined = !!n.font?.decoration || (n.runs ?? []).some((r) => r?.font?.decoration);
      spec.inkWidth = rb && num(rb.w) && !shaded && !n.strokes ? rb.w : null;
      if (lined && spec.inkWidth !== null) spec.inkLined = true;
    }
  }
  else if (shaded) skip("width", box.w, "text with an effect (shadow/blur): its render bounds include the effect, so neither box nor ink width is the text's");
  else if (rb && num(rb.w)) {
    spec.width = rb.w;
    spec.widthFrom = "renderBox";
    if (spec.boxWidth === undefined) skip("width (text box)", box.w, `fixed-width text box (${n.widthMode === "fill" ? "fills its parent" : "set by the designer"}) wider than its words — the build's text hugs them, ` +
      `so the ink width (renderBox) is compared instead`);
  } else spec.width = box.w;
  // a FIXED-height text box shorter than its line box (a 28px line in a 24px box). Figma lets the line
  // overflow the box; CSS has no such box, so the build picks one — say so instead of letting a later height or
  // line-height delta read as a bug. Where Figma puts the glyphs inside the overflowing line is unverified.
  const lh = spec.lineHeight;
  if (num(lh) && num(box.h) && lh > box.h + 0.5 && n.autoResize !== "width_and_height" && n.autoResize !== "height") {
    skip(TEXT_BOX_HEIGHT, box.h, lineBoxWhy(lh, box.h));
  }
}
/** the frame-relative position (framePosition) */
function expectPosition({ n, spec, skip, placeholder, capture }: NodeSpecCtx, frame: ExpectContext["frame"]): void {
  const pos = placeholder ? null : framePosition(n, frame, capture); // (a placeholder: no Range, see width)
  if (pos) {
    spec.x = pos.x;
    if (pos.y !== undefined) spec.y = pos.y;
    spec.positionFrom = pos.source;
  } else if (capture && n.type === "TEXT" && shadowed(n)) skip("x (frame-relative)", n.box?.x ?? null, "a text with a shadow that is centred or set at the right: where its letters start is not in the export, whose ink (renderBox) has the shadow in it \u2014 check it by eye");
}
/** the opacity — stated, or 1 on a node that paints or carries copy */
function expectOpacity({ n, spec }: NodeSpecCtx): void {
  if (typeof n.opacity === "number" && n.opacity !== 1) spec.opacity = n.opacity;
  // the exporter omits opacity 1 — a node that paints or carries copy states it anyway, so a control
  // rendered at opacity 0.5 is a delta instead of passing unchecked
  else if (spec.text !== undefined || spec.placeholderText !== undefined || spec.color !== undefined || spec.backgroundColor !== undefined || spec.fill !== undefined || spec.borderColor !== undefined || spec.decorated)
    spec.opacity = 1;
}
/** what the design draws and no check looks at — effects, any paint but a layer's first solid, a dashed stroke, italics, a
 *  text decoration — listed, so a build without it never reads as checked. An exported asset's file already holds its own.
 *  (Field names share no first word with a compared field: a delta on that one is never read as excluded — excludedNow.) */
function expectUncompared({ n, spec, skip, paints, capture }: NodeSpecCtx): void {
  if (n.asset) return;
  const byEye = (what: string): string => `${what} not compared — check it by eye against the design`;
  // (a captured frame's or text's shadows and a frame's gradients are compared: expectPaints)
  for (const e of Array.isArray(n.effects) ? n.effects : []) {
    if (!e || !e.type || (spec.shadows && (e.type === "drop_shadow" || e.type === "inner_shadow"))) continue;
    const shadow = e.type === "drop_shadow" || e.type === "inner_shadow";
    skip(e.type.replace(/_/g, " "), shadow ? `${e.offset?.x ?? 0} ${e.offset?.y ?? 0} ${e.radius ?? 0} ${e.spread ?? 0} ${e.color ?? ""}`.trim() : "radius" in e && num(e.radius) ? e.radius : null,
      byEye(shadow ? "a shadow (box-shadow, text-shadow, filter) is" : "this effect is"));
  }
  const listPaint = (p: Paint, on: string, stacked: boolean): void => {
    if (p.type === "gradient") skip(`gradient ${on}`, (p.stops ?? []).map((s) => s.color).join(" → ") || null, byEye(`a gradient (a build may draw it as one flat colour) is`));
    else if (p.type !== "solid") skip(`${p.type} ${on}`, null, byEye(`a ${p.type} ${on} is`));
    else if (stacked) skip(`stacked ${on}`, p.color, byEye(`a see-through or blended solid on top of another ${on} is`));
  };
  const shown = paintsShown(paints);
  const first = shown.findIndex((p) => p.type === "solid");
  shown.forEach((p, i) => { if (!(spec.gradients && p.type === "gradient")) listPaint(p, "fill", i !== first); });
  const st = n.strokes;
  if (st && typeof st === "object") {
    for (const p of Array.isArray(st.paints) ? st.paints : []) if (p && p.visible !== false) listPaint(p, "stroke", true);
    if (Array.isArray(st.colors)) for (const p of (st.paints ? st.colors.map((color): Paint => ({ type: "solid", color })) : paintsShown(st.colors.map((color): Paint => ({ type: "solid", color })))).slice(1)) if (p.type === "solid") skip("stacked stroke", p.color, byEye("a solid on top of another stroke is"));
    if (Array.isArray(st.dash) && st.dash.some((d) => d > 0)) skip("dashed stroke", st.dash, byEye("a dash pattern (a build may draw a solid border) is"));
  }
  if (n.type !== "TEXT") return;
  // a mixed text's gradients, images and stacks are on its runs: each kind once, with every run's value
  const onRuns = new Set<string>();
  for (const r of Array.isArray(n.runs) ? n.runs : []) for (const [i, p] of (r && Array.isArray(r.fills) ? r.fills : []).filter((f) => f && f.visible !== false).entries()) {
    const key = JSON.stringify(p);
    if (!onRuns.has(key) && !paints.some((q) => JSON.stringify(q) === key)) { onRuns.add(key); listPaint(p, "fill", i > 0); }
  }
  if (capture) return; // (the slant and the lines: expectParts)
  // the node's font is its first run's: a run in the middle may carry the slant or the line on its own
  const fonts = [n.font, ...(Array.isArray(n.runs) ? n.runs : []).map((r) => r && r.font)].filter((f) => f != null);
  if (typeof spec.text === "string" && /[^\p{L}\p{N}\s\x21-\x7e]/u.test(spec.text)) {
    if (fonts.some((f) => f.openType?.length || String(f.case).startsWith("small_caps"))) spec.ownFace = true;
    else if (fonts.some((f) => f.fontStyle === "italic" || /italic|oblique/i.test(f.weight ?? ""))) spec.ownFace = "slant";
  }
  if (fonts.some((f) => f.fontStyle === "italic" || /italic|oblique/i.test(f.weight ?? ""))) skip("italic", "italic", byEye("the slant (font-style) is"));
  for (const d of new Set(fonts.map((f) => f.decoration))) if (d) skip("text decoration", d, byEye(`the ${d} (text-decoration) is`));
}
/** the interaction state the node is drawn in — its own, else the one it inherits from an ancestor */
function expectDrawnState({ n, spec }: NodeSpecCtx, inheritedState: InheritedState | undefined): void {
  const own = drawnStateOf(n);
  if (own) { spec.drawnState = own.state; spec.drawnStateWhy = own.why; spec.drawnStateOwn = true; }
  else if (inheritedState) {
    spec.drawnState = inheritedState.state; spec.drawnStateWhy = `inside '${inheritedState.from}', which ${inheritedState.why}`;
    spec.drawnStateFrom = inheritedState.fromId; // the owner the probe puts in that state
  }
}

// Which nodes are worth a row. Everything visible that CARRIES a checkable value — a node with no
// font, no fill, no radius, no layout and no stated position has nothing to be wrong about, and listing
// it would bury the rows that matter. A stated position counts: the pagination bar that rendered 130px
// below the frame carries nothing else.
function checkable(spec: VerifySpec): boolean {
  if (spec.bare) return true;
  return (["text", "placeholderText", "fontSize", "color", "backgroundColor", "fill", "borderRadius", "radiusCorners", "gap", "padding", "borderColor", "x"] as const).some((k) => spec[k] !== undefined);
}

const COORDINATES =
  "x/y are FRAME-RELATIVE: the node's page-space position minus the frame's own box.x/box.y. Measure " +
  "el.getBoundingClientRect() minus the rendered frame element's rect (the viewport origin when the frame " +
  "IS the page). A TEXT node's x and width are read ONLY from textBox {x,w} — a Range over its characters, " +
  "never the element's box. Its width is the text box for hug text (autoResize width_and_height) and the INK " +
  "width (the export's renderBox, widthFrom renderBox) for fixed- or fill-width text, whose box is wider than its " +
  "words; neither has the letter spacing after the last letter, so leave that out; its x is the box's left edge for hug or left-aligned text, else the ink start. A text that starts with spaces " +
  "has the ink's x and width, also when it hugs (not with an effect, a stroke or an underline, which the ink includes); the spaces a line of preformatted text starts or ends with are left out of the Range (the ones it ends with stay where the page draws an underline under them; a no-break space or a tab stays where a hug text ends a line with one, as its box has it). A fixed-width text in a parent " +
  "that hugs its width also carries boxWidth: its box sizes the parent, so its own element's width (never a padded " +
  "container's) is compared against it. TEXT nodes carry no y " +
  "and no height (vertical ink and line boxes depend on font metrics). " +
  "Auto-layout children carry no position (the export does not state one); their parent's is compared.";

// The export's reaction shape is reactions[].actions[] with `trigger` a plain lowercase string
// (figma-plugin/src/prototype.ts). A reaction with no trigger is read as a click.
/** The actions of one reaction that name something to do (an action type or a navigation). */
const actionsOf = (r: Reaction): Action[] => (Array.isArray(r.actions) ? r.actions : []).filter((a) => a && (a.type || a.navigation));
/** The reaction's trigger, lowercased; `on_click` when it names none. */
const triggerOf = (r: Reaction): string => String(r.trigger || "on_click").toLowerCase();

/** What buildExpectation() returns: every field present (frame's own fields still depend on the export having a root). */
export interface BuiltExpectation extends VerifyExpectation {
  exportContentSha256: string;
  counts: NonNullable<VerifyExpectation["counts"]>;
  nodes: VerifySpec[];
  instances: VerifyInstance[];
  interactions: VerifyInteraction[];
  notComparable: NotComparable[];
  hidden: NonNullable<VerifyExpectation["hidden"]>;
}
/** One screen export handed to buildExpectation(): the parsed document and the label it is known by. */
export interface ExpectInput { doc: ScreenDoc | undefined; label?: string; /** its path from the project root */ file?: string }
/** buildExpectation()'s context beyond the screens: the export's pages/index.json layers, to tell an
 *  interaction whose destination was never exported. A row's file is its own sourceFile stamp only. */
export interface ExpectOptions { index?: { layers: IndexRow[] } | null;
  /** reads a sibling screen export by its index row's `file` (relative to the export root) — aliases are built
   *  from the siblings of the SAME Figma file (the candidate rows); absent = no aliases */
  readSibling?: ((file: string) => ScreenDoc | null | undefined) | null;
  /** the plan for this screen — its interactions[] rows are merged (source "plan") when valid, the rest dropped
   *  with why; recorded as expectation.planInteractions (only when the plan has an interactions list) */
  plan?: { file: string; plan: Plan } | null;
  /** reads the reference PNG by its export pointer (`assets/<file>`, relative to design/export/); null = not on
   *  disk. Absent = no expectation.referenceImage is written (an in-memory caller with no export on disk). */
  readReference?: ((pointer: string) => Uint8Array | null) | null;
  /** design/export/design-system.json's `colorProfile` stamp (bridge doc-types DesignSystemStamp), when read */
  colorProfile?: string | null;
  /** the screens' asset manifests (<Screen>.assets.json `files[]`), the other files of the export's assets/, and a reader
   *  of a file by its pointer. Absent = no asset identity is expected (an in-memory caller, or no manifest). */
  assets?: { rows: ReadonlyArray<{ file: string; node?: string }>; others: readonly string[]; read: (pointer: string) => Uint8Array | null } | null;
  /** verify after write (capture-page --verify, verify-screen --expect --capture): the design is a screen written from
   *  the page, so what Figma computed for itself is not graded as designed — an inferred layout's gap and padding (a
   *  reading of the children's positions, which are compared instead), and a hugging text's box (Figma's font metrics:
   *  its ink width is compared, as a fixed-width text's is) */
  capture?: boolean }

// the OUTERMOST instances (no INSTANCE ancestor) of a screen's visible tree, by main component key, each indexed
// by the visible NAME PATH from the instance root ("" = the root itself) → node id. A path that repeats inside the
// instance maps to null (ambiguous). Hidden layers are skipped (visible-tree.ts: the flag is inherited).
// Each path also carries a CONTENT signature, and an alias needs both to agree (seen in a live run): a selected
// item moved between wrapper frames per screen, so one name path was unique in each export yet named "Orders" in
// one and "Invoices" in the other. The signature is the subtree's visible TEXT (concatenated in tree order,
// whitespace normalised); a subtree with no text uses the node types + main component key/set along the path.
interface ShellEntry { id: string; sig: string }
type ShellIndex = Map<string, Array<Map<string, ShellEntry | null>>>;
function shellIndex(roots: readonly IrNode[]): ShellIndex {
  const out: ShellIndex = new Map();
  const index = (inst: IrNode): Map<string, ShellEntry | null> => {
    const m = new Map<string, ShellEntry | null>();
    const textOf = new Map<IrNode, string>();
    const noText: Array<{ p: string; anc: IrNode[] }> = [];
    // returns the subtree's visible text pieces
    const go = (n: IrNode, p: string, chain: string, anc: IrNode[]): string[] => {
      if (n.hidden) return [];
      const mc = n.type === "INSTANCE" ? n.mainComponent : undefined;
      const here = `${chain}/${n.type}${mc ? `[${mc.key ?? ""}|${mc.setName ?? mc.name}]` : ""}`;
      const texts: string[] = n.type === "TEXT" && typeof n.text === "string" ? [n.text] : [];
      for (const c of Array.isArray(n.children) ? n.children : []) if (c) texts.push(...go(c, p === "" && n === inst ? c.name : `${p}\u0000${c.name}`, here, [n, ...anc]));
      const text = texts.join(" ").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
      textOf.set(n, text);
      if (n.id) {
        m.set(p, m.has(p) ? null : { id: n.id, sig: text ? `text:${text}` : `shape:${here}` });
        if (!text) noText.push({ p, anc });
      }
      return texts;
    };
    go(inst, "", "", []);
    // a node with no text of its own (a close icon) is also placed by its nearest ancestor (within the
    // instance) that HAS text — "x" in an "Add Item" popup is not the "x" of an "Edit Category" one
    for (const { p, anc } of noText) {
      const e = m.get(p);
      const owner = anc.find((a) => (textOf.get(a) ?? "") !== "");
      if (e && owner) e.sig += `|in:${textOf.get(owner) ?? ""}`;
    }
    return m;
  };
  const walk = (n: IrNode): void => {
    if (n.hidden) return;
    const key = n.type === "INSTANCE" && n.mainComponent ? n.mainComponent.key : undefined;
    if (key) { getOrInit(out, key, () => []).push(index(n)); return; } // outermost: nothing below is
    for (const c of Array.isArray(n.children) ? n.children : []) if (c) walk(c);
  };
  for (const r of roots) walk(r);
  return out;
}

// the shape a sibling row is recognised by — the same component, or the same tree of node types.
function rowSignature(n: IrNode): string {
  const mc = n.type === "INSTANCE" ? n.mainComponent : undefined;
  if (mc) return `I:${mc.setKey || mc.key || mc.setName || mc.name || ""}`;
  return `${n.type}(${(Array.isArray(n.children) ? n.children : []).filter((c) => c && !c.hidden).map(rowSignature).join(",")})`;
}
// under every parent, >=3 visible children with one signature are sibling ROWS; a TEXT at the same
// relative path (child indices) in >=3 of them with the IDENTICAL string is the designer's repeated placeholder
// copy ("14 Feb, 2026" in every row), not a claim about each row's data. Each such cluster is one group.
function markRepeatedText(root: IrNode, specById: Map<string, VerifySpec>): void {
  const visibleKids = (n: IrNode): IrNode[] => (Array.isArray(n.children) ? n.children : []).filter((c) => c && !c.hidden);
  const texts = (n: IrNode, rel: string, out: Map<string, Array<{ id: string; text: string }>>): void => {
    if (n.type === "TEXT" && typeof n.text === "string" && n.id) getOrInit(out, rel, () => []).push({ id: n.id, text: n.text.trim() });
    visibleKids(n).forEach((c, i) => texts(c, rel ? `${rel}/${i}` : String(i), out));
  };
  (function go(p: IrNode): void {
    if (p.hidden) return;
    const kids = visibleKids(p);
    const bySig = new Map<string, IrNode[]>();
    for (const k of kids) getOrInit(bySig, rowSignature(k), () => []).push(k);
    for (const rows of bySig.values()) {
      if (rows.length < 3) continue;
      const slots = new Map<string, Array<{ id: string; text: string }>>();
      for (const r of rows) texts(r, "", slots);
      for (const [rel, list] of slots) {
        const byText = new Map<string, string[]>();
        for (const e of list) if (e.text) getOrInit(byText, e.text, () => []).push(e.id);
        let k = 0;
        for (const ids of byText.values()) {
          if (ids.length < 3) continue;
          const group = `${p.id}>${rel || "."}#${k++}`;
          for (const id of ids) {
            const spec = specById.get(id);
            if (spec && spec.type === "TEXT" && spec.text !== undefined && !spec.repeatedText) { spec.repeatedText = true; spec.repeatedTextGroup = group; }
          }
        }
      }
    }
    for (const k of kids) go(k);
  })(root);
}

export function buildExpectation(docs: ExpectInput[], opts?: ExpectOptions | null): BuiltExpectation {
  const bx = expectBuildCtx(opts);
  for (const input of docs) readInput(bx, input);
  const plan = planRows(bx);
  // repeated placeholder copy in sibling rows
  const specById = new Map(bx.nodes.map((s) => [s.nodeId, s]));
  // (a captured page's words are its own, however often it repeats them)
  if (!bx.capture) for (const r of bx.roots) markRepeatedText(r, specById);
  markUndesigned(bx);
  if (bx.index && bx.readSibling) addAliases(bx, specById);
  addOverlays(bx);
  const assetIds = bx.assets?.known();
  const referenceImage = firstReferenceImage(bx, opts);
  return { ...expectationOf(bx, docs, plan, referenceImage), ...ifDefined("assetIds", assetIds) };
}

/** Did the designer tilt this asset — by anything but quarter turns and flips? Only then can another file turned by a few
 *  degrees be the same picture. */
const tilted = ({ sourceTransform: t }: IrNode): boolean => !!t && (!!t.skew || !!t.transform3d || Math.abs((t.rotation ?? 0) - Math.round((t.rotation ?? 0) / 90) * 90) > 0.01);

/** The export's assets as the expectation sees them: an asset node's accepted identities — its file, and an image fill's
 *  source file, from the manifest and read off the files themselves — and every exported file by identity, so --compare
 *  can tell a swapped asset from an unknown one. null without a manifest. */
function assetIdentities(opts: ExpectOptions | null | undefined): ExpectBuild["assets"] {
  const assets = opts?.assets;
  if (!assets) return null;
  const memo = new Map<string, { id: string | null; drawing: string | null }>();
  const read = (pointer: string): { id: string | null; drawing: string | null } => getOrInit(memo, pointer, () => { const b = assets.read(pointer); return b ? { id: assetIdentity(b), drawing: assetGeometry(b) } : { id: null, drawing: null }; });
  const idOf = (pointer: string): string | null => read(pointer).id;
  const listed = new Set(assets.rows.map((r) => r.file));
  const sourceOf = new Map(assets.rows.flatMap((r) => (r.node?.startsWith("img:") ? [[r.node.slice(4), r.file] as const] : [])));
  return {
    of: (n) => {
      if (typeof n.asset !== "string" || !listed.has(n.asset)) return undefined;
      const sources = (Array.isArray(n.fills) ? n.fills : []).flatMap((f) => { const file = f.type === "image" && f.hash ? sourceOf.get(f.hash) : undefined; return file ? [file] : []; });
      const files = [...new Set([n.asset, ...sources])].filter((f) => idOf(f) !== null);
      if (!files.length) return undefined;
      // the same drawing, re-exported with Figma's noise, is the same asset: bridge dedup keeps such twins as separate files
      const drawings = files.flatMap((f) => { const d = read(f).drawing; return d === null ? [] : [d]; });
      const twins = [...listed, ...assets.others].filter((p) => { const d = read(p).drawing; return d !== null && drawings.some((w) => sameSvg(w, d)); });
      return { files, ids: [...new Set([...files, ...twins].map((f) => idOf(f) ?? ""))], ...(tilted(n) ? { turned: true as const } : {}) };
    },
    known: () => {
      const known: Record<string, string> = {};
      for (const pointer of [...listed, ...assets.others]) { const id = idOf(pointer); if (id !== null && known[id] === undefined) known[id] = pointer; }
      return known;
    },
  };
}

/** the hidden layers the walk skipped: their roots, every id under them, and what they would have added */
interface HiddenTally { roots: Array<{ nodeId: string; name: string; path?: string }>; ids: string[]; specsSkipped: number; instancesSkipped: number; interactionsSkipped: number }
/** buildExpectation()'s state: the options, what the walk of the screen roots collects, and the indexes the passes after
 *  the walk read. Every collection is filled in place; screen, exportedAt and reference are the only fields set after
 *  expectBuildCtx() (the first input that states one wins). */
interface ExpectBuild {
  /** ExpectOptions.capture */
  capture: boolean;
  assets: { of: (n: IrNode) => VerifySpec["assetIdentity"]; known: () => Record<string, string> } | null;
  nodes: VerifySpec[]; wrappers: VerifyWrapper[]; arrows: NonNullable<VerifyExpectation["arrows"]>; instances: VerifyInstance[]; interactions: VerifyInteraction[]; notComparable: NotComparable[]; hidden: HiddenTally;
  frames: Array<Partial<VerifyFrame>>; seen: Set<string>;
  screen: string | undefined; exportedAt: string | undefined; reference: string | null;
  // every node id each Figma file's docs carry (ids are per FILE), and the file each interaction came from
  idsByFile: Map<string, Set<string>>;
  // each file's screen roots (id → name) — the index row that IS this screen ties it to its file
  // (names: the root's own and the export's title — a multi-frame selection pull is indexed as "selection")
  rootsByFile: Map<string, Map<string, Set<string>>>;
  interactionFile: Map<VerifyInteraction, string | undefined>;
  roots: IrNode[];
  // each root's reference pointer, wherever its document keeps it (rootReference)
  referenceOf: Map<IrNode, string>;
  rootNodesByFile: Map<string, IrNode[]>; // each Figma file's input roots
  visibleById: Map<string, { name: string; file: string; type: string }>; // a plan row's node — its name, file and type
  index: ExpectOptions["index"] | undefined;
  readSibling: ExpectOptions["readSibling"] | undefined;
  /** a sibling export by its index row's file, read from disk once per --expect (the alias and overlay passes share it) */
  sibling: (file: string) => ScreenDoc | null;
  /** the plan for this screen, as --expect consumes it (plan-binding.ts) */
  plan: PlanAtExpect;
}
/** buildExpectation()'s empty collections and the readers its options give */
function expectBuildCtx(opts: ExpectOptions | null | undefined): ExpectBuild {
  const readSibling = opts && opts.readSibling;
  const siblingCache = new Map<string, ScreenDoc | null>();
  const sibling = (file: string): ScreenDoc | null => {
    if (!readSibling) return null;
    if (!siblingCache.has(file)) siblingCache.set(file, readSibling(file) ?? null);
    return siblingCache.get(file) ?? null;
  };
  return {
    nodes: [], wrappers: [], arrows: [], instances: [], interactions: [], notComparable: [], hidden: { roots: [], ids: [], specsSkipped: 0, instancesSkipped: 0, interactionsSkipped: 0 },
    frames: [], seen: new Set<string>(), screen: undefined, exportedAt: undefined, reference: null,
    idsByFile: new Map(), rootsByFile: new Map(), interactionFile: new Map(), roots: [], referenceOf: new Map(), rootNodesByFile: new Map(), visibleById: new Map(),
    index: opts && opts.index, readSibling, sibling, assets: assetIdentities(opts), capture: !!(opts && opts.capture),
    plan: planAtExpect(opts && opts.plan),
  };
}

/** one screen export: its file stamp, the screen's title and pull time (the first input's), then each of its roots */
function readInput(bx: ExpectBuild, { doc, label }: ExpectInput): void {
  const exp = screenExportOf(doc);
  // (a screen export and a page-walk layer file both say which Figma file they came from; a bare node does not)
  const sf: unknown = doc && "sourceFile" in doc ? doc.sourceFile : exp ? exp.sourceFile : undefined;
  const sourceFile = typeof sf === "string" && sf ? sf : undefined;
  const fileIds = getOrInit(bx.idsByFile, sourceFile ?? "", () => new Set<string>());
  if (!bx.screen) bx.screen = (exp && exp.screen) || label;
  if (!bx.exportedAt) bx.exportedAt = exp ? exp.exportedAt : undefined;
  for (const root of screenRoots(doc)) readRoot(bx, root, exp, sourceFile, fileIds, rootReference(doc, root));
}
/** A root's reference PNG pointer: on the root node in a --node/--selection pull (collect.ts rootTree), BESIDE the tree in
 *  a page-walk layer file (collect.ts → pages-layout.ts: {name, id, …, tree, reference}). Both are rendered alike
 *  (serializeWithRefs → collectReference), so only where the pointer sits differs. */
function rootReference(doc: ExpectInput["doc"], root: IrNode): string | undefined {
  if (typeof root.reference === "string" && root.reference) return root.reference;
  return isLayerFile(doc) && doc.tree === root && typeof doc.reference === "string" && doc.reference ? doc.reference : undefined;
}
/** one root's walk: its frame, the drawn states and visible ancestors handed down, and the fixed children */
interface RootWalk {
  frame: Partial<VerifyFrame>; frameId: string | undefined; sourceFile: string | undefined;
  stateOf: WeakMap<IrNode, InheritedState>; chainOf: WeakMap<IrNode, string[]>; fixedNodes: WeakSet<IrNode>; unseenNodes: WeakSet<IrNode>;
}
/** one screen root: indexed by its file, its frame recorded, and every node under it walked (hiddenNode / visibleNode) */
function readRoot(bx: ExpectBuild, root: IrNode, exp: ScreenExport | null, sourceFile: string | undefined, fileIds: Set<string>, reference: string | undefined): void {
  if (root.id) {
    const names = getOrInit(getOrInit(bx.rootsByFile, sourceFile ?? "", () => new Map<string, Set<string>>()), root.id, () => new Set<string>());
    // (the title only for the frame the pull is filed under — the index row carries that one id)
    for (const n of [root.name, exp && exp.nodeId === root.id ? exp.screen : undefined]) if (typeof n === "string" && n) names.add(n);
  }
  getOrInit(bx.rootNodesByFile, sourceFile ?? "", () => []).push(root);
  if (reference) bx.referenceOf.set(root, reference);
  if (!bx.reference && reference) bx.reference = reference;
  const b: Partial<Box> = root.box || {};
  const frame: Partial<VerifyFrame> = { nodeId: root.id, name: root.name, ...ifDefined("w", b.w), ...ifDefined("h", b.h), ...ifDefined("x", b.x), ...ifDefined("y", b.y), clip: root.clip === true,
    ...ifDefined("scroll", root.scroll) }; // a frame designed to scroll sideways
  bx.frames.push(frame);
  const w: RootWalk = {
    frame, frameId: bx.frames.length > 1 ? root.id : undefined, sourceFile,
    stateOf: new WeakMap<IrNode, InheritedState>(), // node -> inherited drawn-state { state, why, from }
    // node -> the ancestorIds its CHILDREN get: itself then its own ancestors (the frame root contributes none)
    chainOf: new WeakMap<IrNode, string[]>(),
    // a frame's fixed children (pinned while scrolling) and everything inside them. Figma keeps them "on
    // top of scrolling children" (plugin typings, numberOfFixedChildren) — the LAST N of children[], which is bottom-to-top.
    fixedNodes: new WeakSet<IrNode>(), unseenNodes: new WeakSet<IrNode>(),
  };
  bx.roots.push(root);
  walkWithHidden(root, (n, c) => {
    if (n.id) fileIds.add(n.id);
    if (c.hidden) hiddenNode(bx, n, c);
    else visibleNode(bx, w, n, c);
  });
}
/** a hidden layer: counted, never specified */
function hiddenNode(bx: ExpectBuild, n: IrNode, c: WalkContext): void {
  const { hidden } = bx;
  // Counted, never specified. The ids travel with the expectation so --compare can say "you
  // drove a hidden layer" instead of crediting it.
  if (!c.parentHidden) hidden.roots.push({ nodeId: n.id, name: n.name, path: c.path });
  if (n.id) hidden.ids.push(n.id);
  if (checkable(expectNode(n, { path: c.path }).spec)) hidden.specsSkipped++;
  if (n.type === "INSTANCE" && n.mainComponent) hidden.instancesSkipped++;
  for (const r of Array.isArray(n.reactions) ? n.reactions : []) hidden.interactionsSkipped += actionsOf(r).length;
}
const without = <T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> => { const { [k]: _k, ...rest } = o; return rest; };
/** A TEXT without the characters a capture puts in it that do not show (WORD JOINER, for the room before a line's first letter): no page has
 *  them, and a build of the design needs none. */
function withoutJoiners(n: IrNode): IrNode {
  if (n.type !== "TEXT" || typeof n.text !== "string" || !n.text.includes(JOINER)) return n;
  const runs = Array.isArray(n.runs) ? n.runs.map((r) => (typeof r.text === "string" ? { ...r, text: unjoined(r.text) } : r)).filter((r) => r.text !== "") : undefined;
  // (the font of its first characters is the layer's own)
  const first = runs?.[0], font = first && n.runs?.[0]?.text !== undefined && unjoined(n.runs[0].text) === "" && n.font ? { font: { ...without(n.font, "letterSpacing"), ...first.font } } : {};
  return { ...n, ...font, text: unjoined(n.text), ...(typeof n.name === "string" ? { name: unjoined(n.name) } : {}), ...(runs ? { runs } : {}) };
}
/** a visible node: its spec row (when it carries a checkable value), the values excluded by method, its instance row
 *  and its designed interactions */
function visibleNode(bx: ExpectBuild, w: RootWalk, read: IrNode, c: WalkContext): void {
  const n = withoutJoiners(read);
  const { stateOf, chainOf, fixedNodes, unseenNodes } = w;
  const inherited = c.parent ? stateOf.get(c.parent) : undefined;
  // Every ancestor of a visible node is visible (hidden is inherited), so this is the visible chain,
  // nearest first. The probe scopes a text match to a tagged ancestor with it; compare ignores it.
  const ancestorIds = c.parent ? chainOf.get(c.parent) ?? [] : [];
  chainOf.set(n, c.parent ? [...(n.id ? [n.id] : []), ...ancestorIds] : []);
  if (n.id && bx.seen.has(n.id)) return;
  if (n.id) bx.seen.add(n.id);
  if (n.id) bx.visibleById.set(n.id, { name: n.name, file: w.sourceFile ?? "", type: n.type });
  // (a <select>'s arrow is in no element of the page: no row, the compare asks the select whether it still has one)
  if (bx.capture && n.id && n.type === "FRAME" && c.parent?.id && (n.name === ARROW ? /^select(#|$)/ : n.name === HANDLE ? /^textarea(#|$)/ : /$^/).test(c.parent.name ?? "") && !n.children?.length) {
    bx.arrows.push({ nodeId: n.id, name: n.name, path: c.path, in: c.parent.id });
    return;
  }
  // (the frame a capture puts round words is the capture's own, with nothing to show: the words are compared)
  if (bx.capture && n.type === "FRAME" && !n.fills?.length && !n.strokes && !n.clip && (n.name === WORDS || n.name === ALIGNED)) return;
  // a layer inside an instance is its component's: the page has the instance's element, not one for each of its layers. Its
  // words are looked for there, the rest is not compared
  if (bx.capture && n.type !== "TEXT" && n.id?.includes(";")) {
    bx.notComparable.push({ nodeId: n.id, name: n.name, field: "layer inside an instance", value: null, why: "its component's own layer, no element of the page: not compared \u2014 check it by eye" });
    return;
  }
  // A stub (Figma could not read the layer), or a table with such cells: a row that states nothing, which --compare never
  // counts as measured.
  // …or an instance with neither its props nor its component's variant name: the state it is drawn in (drawnStateOf) is
  // unknown, so its colours at rest may not be the design's.
  const lost = unreadableIn([{ ...n, children: [] }]).layers[0]
    ?? (n.propsUnreadable && !n.component ? { why: "neither its component properties nor its component, so the state it is drawn in is unknown", cells: undefined } : undefined);
  if (lost) {
    bx.nodes.push({ nodeId: n.id, name: n.name, type: n.type, path: c.path, unreadable: lost.cells ? `${lost.cells} of its cells: ${lost.why}` : lost.why, ...ifDefined("frameId", w.frameId), ancestorIds });
    return;
  }
  const planPlaceholder = !!n.id && bx.plan.isPlaceholder(n.id);
  const { spec, notComparable: gaps } = expectNode(n, { path: c.path, frame: w.frame, ...ifDefined("inheritedState", inherited), ...ifDefined("frameId", w.frameId),
    ...(planPlaceholder ? { planPlaceholder } : {}), ...ifDefined("parentWidthMode", c.parent?.widthMode), ...(bx.capture ? { capture: true } : {}) });
  spec.ancestorIds = ancestorIds;
  if (!bx.capture && spec.text !== undefined && !spec.truncates) { const clipped = clippedOf(n, c.ancestors.map((a) => a.node)); if (clipped) spec.clipped = clipped; }
  if (n.absolute) spec.absolute = true;
  const par = c.parent;
  const sibs = par && Array.isArray(par.children) ? par.children : [];
  if (par?.layout?.flexDirection === "column" && spec.align !== undefined && /^\s*[\n\u2028]|[\n\u2028]\s*$/.test(spec.text ?? "")) {
    // (its empty lines may be built as a margin: how much of that is the design's own gap)
    const flow = inFlowChildren(par), i = flow.indexOf(n), gap = par.layout.gap ?? 0;
    if (num(gap) && !/^space-/.test(par.layout.justifyContent ?? "")) { if (i > 0) spec.gapAbove = gap; if (i >= 0 && i < flow.length - 1) spec.gapBelow = gap; }
  }
  const nFixed = par && typeof par.fixedChildren === "number" ? par.fixedChildren : 0;
  if (par && (fixedNodes.has(par) || (nFixed > 0 && sibs.indexOf(n) >= sibs.length - nFixed))) { fixedNodes.add(n); spec.fixed = true; }
  // a layer the design itself does not show (opacity 0, or inside a clipping box of no size): the build need not either
  if ((c.parent && unseenNodes.has(c.parent)) || n.opacity === 0) { unseenNodes.add(n); spec.unseen = true; }
  else if (n.clip === true && n.box && (n.box.w < 1 || n.box.h < 1)) unseenNodes.add(n);
  if (spec.drawnState) stateOf.set(n, inherited || { state: spec.drawnState, why: spec.drawnStateWhy || "", from: n.name || n.id, fromId: n.id });
  // an image layer states no colour, so its file alone earns it a row — a row with nothing else, unmatched, is not "not measured"
  const worth = checkable(spec), identity = bx.assets?.of(n);
  if (identity) {
    spec.assetIdentity = identity;
    // (it had no row before: its identity is all this row grades)
    if (!worth) { spec.assetOnly = true; if (spec.opacity !== undefined && spec.opacity !== 1) spec.assetOpacity = spec.opacity; delete spec.width; delete spec.height; delete spec.y; delete spec.opacity; delete spec.sizing; }
  }
  if (worth || identity) bx.nodes.push(spec);
  else {
    // no row, but see-through it fades all it holds (a layer the design does not show is no matter)
    if (n.id && !spec.unseen) bx.wrappers.push({ nodeId: n.id, name: n.name, ...ifDefined("path", spec.path), ...(num(n.opacity) && n.opacity !== 1 ? { opacity: n.opacity } : {}),
      ancestorIds, ...ifDefined("frameId", w.frameId), ...ifDefined("paints", spec.decorated), ...ifDefined("drawnState", spec.drawnState) });
    // an exclusion (radius on a layer that draws nothing, padding the box cannot show) took the
    // node's only checkable value — it is not a spec; say so rather than let it vanish
    const g11 = gaps.filter((g) => g.field === "border-radius" || g.field.startsWith("padding ("));
    if (g11.length) gaps.push({ nodeId: n.id, name: n.name, field: "node", value: null,
      why: gaps.some((g) => g.field === "border-radius") ? "node not checked: it draws nothing (no fill, stroke, effect or clip) — its radius was its only stated value"
        : `node not checked: every value it states is excluded by method (${g11.map((g) => g.field).join(", ")})` });
  }
  if (n.propsUnreadable) gaps.push({ nodeId: n.id, name: n.name, field: "props", value: null, why: "Figma could not read the instance's component properties (its component set has errors) — fix the set and pull again" });
  bx.notComparable.push(...gaps);
  addInstance(bx, n, w.frameId);
  addReactions(bx, n, w.sourceFile);
}
/** an INSTANCE's row: its main component's set, key, variant and props, and the root it is under on a multi-root
 *  export's later roots (as a spec's frameId) */
function addInstance(bx: ExpectBuild, n: IrNode, frameId: string | undefined): void {
  if (n.type === "INSTANCE" && n.mainComponent) {
    bx.instances.push({
      nodeId: n.id,
      name: n.name,
      setName: n.mainComponent.setName || n.mainComponent.name,
      ...ifDefined("setKey", n.mainComponent.setKey || n.mainComponent.key),
      ...ifDefined("variant", n.mainComponent.variant),
      ...ifDefined("props", n.props || undefined),
      ...ifDefined("frameId", frameId),
    });
  }
}
/** one interaction row per action of each of the node's reactions, tied to the node's file */
function addReactions(bx: ExpectBuild, n: IrNode, sourceFile: string | undefined): void {
  // The interaction graph is already in the export, keyed by node id — the richest input in the
  // whole IR and the one nothing verified. The real shape is
  // `reactions[].actions[]` (plural on both), with `trigger` a plain string — see
  // figma-plugin/src/prototype.ts.
  for (const r of Array.isArray(n.reactions) ? n.reactions : []) {
    const trigger = triggerOf(r);
    for (const a of actionsOf(r)) {
      const row: VerifyInteraction = {
        nodeId: n.id,
        name: n.name,
        trigger,
        ...ifDefined("action", a.navigation || a.type),
        ...ifDefined("destinationId", a.destinationId),
        ...ifDefined("destination", a.destination),
      };
      bx.interactions.push(row);
      bx.interactionFile.set(row, sourceFile ?? "");
    }
  }
}

// ---- the plan's rows the expectation consumes (plan-binding.ts): its interactions[] merged beside the export's (source
// "plan"), and the record of them and of its placeholder rows — each row that cannot be used dropped with why
function planRows(bx: ExpectBuild): Pick<VerifyExpectation, "planInteractions" | "planPlaceholders"> {
  const hiddenIds = new Set(bx.hidden.ids);
  const nodes: ExpectNodes = { visible: (id) => bx.visibleById.get(id), hidden: (id) => hiddenIds.has(id) };
  const merged = bx.plan.mergeInteractions(bx.interactions, nodes);
  for (const { row, file } of merged ? merged.added : []) { bx.interactions.push(row); bx.interactionFile.set(row, file); }
  return { ...ifDefined("planInteractions", merged && merged.record), ...ifDefined("planPlaceholders", bx.plan.placeholders(nodes)) };
}

// a destination that is no node of the export FOR THE SAME FIGMA FILE was never designed here.
// Figma node ids are per file — a join across files would match unrelated nodes. So a row's file is only ever
// its OWN sourceFile stamp (never the index's top-level one: the CLI merges rows of several index files), and a
// destination is looked up among the rows that COULD be this screen's file: the rows naming it, plus every row
// naming none (an export written before the bridge stamped sourceFile — every field-test export, and the rest
// of such an index after one screen is re-pulled). Found in one of those, or among the ids of any
// unnamed input, it counts as exported (it may be this file's); found in none, it was never exported.
// The screen must be IN the index — a row with its root's id AND name (a bare id like 1:1 recurs across files),
// in its file or unnamed — or an index of another file would call every destination "never exported". A screen
// naming no file takes its file from that row: one named file → that file's rows + unnamed ones; any unnamed own
// row → every row; rows naming two files → nothing decided. Otherwise the row is left as it was.
// Known misses: sourceFile is the file's NAME — rows pulled before a rename name the old one and are excluded; a
// destination frame nested in an exported SECTION/GROUP is no index row of its own, so it reads as never exported.
function markUndesigned(bx: ExpectBuild): void {
  const { idsByFile, interactionFile } = bx;
  const unnamedIds = idsByFile.get("");
  for (const row of bx.interactions) {
    const file = interactionFile.get(row);
    // a change_to's destination is a component VARIANT — a drawn state of this very instance, never a
    // screen anyone exports — so it is never "undesigned"; undriven, it is not-probed like any other interaction.
    if (!row.destinationId || file === undefined || String(row.action).toLowerCase() === "change_to") continue;
    const known = idsByFile.get(file);
    if (!known || known.has(row.destinationId) || (unnamedIds && unnamedIds.has(row.destinationId))) continue;
    const candidates = candidatesOf(bx, file)?.rows ?? null;
    if (candidates && !candidates.some((l) => l.id === row.destinationId)) row.destinationExported = false;
  }
}
/** the index rows that could be this file's screen (see markUndesigned); null when the index does not cover it.
 *  (resolved: the Figma file the candidate rows belong to — null when they may be any file's) */
function candidatesOf(bx: ExpectBuild, file: string): { rows: IndexRow[]; resolved: string | null } | null {
  const { index } = bx;
  if (!index) return null;
  const own = bx.rootsByFile.get(file);
  const sameName = (l: IndexRow): boolean => { const names = own?.get(l.id); return !!names && (!names.size || l.name === undefined || names.has(l.name)); };
  const covering = own ? index.layers.filter((l) => sameName(l) && (file === "" || !l.sourceFile || l.sourceFile === file)) : [];
  if (!covering.length) return null; // the index does not cover this screen
  let f = file;
  if (f === "") {
    const named = new Set(covering.map((l) => l.sourceFile).filter((x): x is string => !!x));
    if (named.size > 1) return null;
    // an unnamed own row may be any file's (a duplicated file shares ids AND names) → every row
    if (named.size === 0 || covering.some((l) => !l.sourceFile)) return { rows: index.layers, resolved: null };
    f = [...named][0] ?? "";
  }
  return { rows: index.layers.filter((l) => !l.sourceFile || l.sourceFile === f), resolved: f || null };
}
/** whether a sibling export's own sourceFile stamp names another file than the one its index row resolved to (an
 *  unstamped sibling, or no resolved file, never does) */
function namesOtherFile(sib: ScreenDoc, resolved: string | null): boolean {
  const sx = screenExportOf(sib);
  const sibFile: unknown = "sourceFile" in sib ? sib.sourceFile : sx ? sx.sourceFile : undefined;
  return !!resolved && typeof sibFile === "string" && !!sibFile && sibFile !== resolved;
}

// ---- aliases. A shared shell (sidebar, header) is ONE component instance on every screen, but Figma re-mints
// the ids under each instance (`I<instance>;<path>`, nested instances re-mint the path too), so a build tagged
// with screen A's ids misses on screen B. For each outermost instance, the SAME node in a sibling export of the SAME
// Figma file (the candidate rows — never a join across files: ids and keys would match unrelated nodes) is
// the one at the same visible name path under an instance of the same main component key, when that key has exactly
// one outermost instance in both exports and the path is unique in both. Its id is an alias; an id whose `;` suffix
// equals the spec's own is left out (the probe's tag-shared-path finds it already). Rebuilt from the CURRENT
// siblings at every --expect (sublayer id stability is undocumented). Known misses: a renamed layer, a
// repeated name inside the instance (e.g. same-named menu items), a shell instantiated twice on one screen.
// Each sibling export is read from disk once per --expect: this pass and the overlay pass below share the memo.
function addAliases(bx: ExpectBuild, specById: Map<string, VerifySpec>): void {
  const ownRootIds = new Set(bx.roots.map((r) => r.id));
  const specSuffixes = new Set(bx.nodes.map((n) => idSuffix(n.nodeId)).filter((x): x is string => x !== null));
  const aliases = new Map<string, Set<string>>();
  for (const [file, fileRoots] of bx.rootNodesByFile) {
    const co = candidatesOf(bx, file);
    if (!co) continue;
    const cands = co.rows;
    const own = shellIndex(fileRoots);
    if (!own.size) continue;
    const read = new Set<string>();
    for (const row of cands) {
      if (ownRootIds.has(row.id) || !row.file || read.has(row.file)) continue;
      read.add(row.file);
      const sib = bx.sibling(row.file);
      if (!sib) continue;
      // the sibling's own stamp must not name another file (a row may be unnamed while its export is stamped). An
      // UNSTAMPED sibling is allowed for a stamped screen (a partly re-pulled export): the risk is small — an alias
      // also needs the same component key, a unique name path, the same content and texted ancestor, and a tag-alias
      // match is capped, so it cannot make a pass on its own.
      // (an unstamped screen is checked against the file its index row resolved to)
      if (namesOtherFile(sib, co.resolved)) continue;
      shellAliases(own, shellIndex(screenRoots(sib)), specSuffixes, aliases);
    }
  }
  for (const [id, set] of aliases) { const sp = specById.get(id); if (sp) sp.aliases = [...set].sort(); }
}
/** the aliases one sibling export gives: the node at the same name path, with the same content, under the one outermost
 *  instance of each main component key the two exports share */
function shellAliases(own: ShellIndex, theirs: ShellIndex, specSuffixes: Set<string>, aliases: Map<string, Set<string>>): void {
  for (const [key, mine] of own) {
    const other = theirs.get(key);
    const a = mine.length === 1 ? mine[0] : undefined, b = other && other.length === 1 ? other[0] : undefined;
    if (!a || !b) continue;
    for (const [p, mine1] of a) {
      const their1 = b.get(p);
      if (!mine1 || !their1 || mine1.sig !== their1.sig) continue; // same path, different content: another node
      const id = mine1.id, sid = their1.id;
      if (sid === id) continue;
      // (an id whose `;` suffix is ANY expected spec's suffix is that spec's tag-shared-path match)
      const s2 = idSuffix(sid);
      if (s2 !== null && specSuffixes.has(s2)) continue;
      getOrInit(aliases, id, () => new Set<string>()).add(sid);
    }
  }
}

// ---- what an overlay/swap opens. The destination frame's own overlay block (serialize.ts writes it only when it
// differs from Figma's default: centred, no scrim, no close-on-click-outside) — read off the destination ROOT among the
// inputs of the same file, else off the sibling export its index row names (the candidate rows). A destination
// that is no exported root (never exported, or nested in another frame) gets no overlay.
function addOverlays(bx: ExpectBuild): void {
  for (const row of bx.interactions) {
    const act = String(row.action).toLowerCase();
    if (!row.destinationId || (act !== "overlay" && act !== "swap") || row.destinationExported === false) continue;
    const dest = destinationRoot(bx, row.destinationId, bx.interactionFile.get(row) ?? "");
    if (!dest) continue;
    const ov = dest.overlay;
    row.overlay = { position: ov && typeof ov.position === "string" ? ov.position : "center", closeOnClickOutside: !!ov && ov.closeOnClickOutside === true,
      background: ov && typeof ov.background === "string" ? ov.background : null, from: ov ? "export" : "default" };
  }
}
/** the exported root a destination id names: among the inputs of the same file, else in a sibling export (addOverlays) */
function destinationRoot(bx: ExpectBuild, destId: string, file: string): IrNode | undefined {
  const own = [...(bx.rootNodesByFile.get(file) ?? []), ...(file !== "" ? bx.rootNodesByFile.get("") ?? [] : [])].find((r) => r.id === destId);
  if (own) return own;
  const co = candidatesOf(bx, file);
  for (const row of co ? co.rows : []) {
    if (row.id !== destId || !row.file) continue;
    const sib = bx.sibling(row.file);
    if (!sib) continue;
    if (co && namesOtherFile(sib, co.resolved)) continue;
    const hit = screenRoots(sib).find((r) => r.id === destId);
    if (hit) return hit;
  }
  return undefined;
}

/** the reference PNG's geometry over the first frame — only when the caller can read the PNG */
function firstReferenceImage(bx: ExpectBuild, opts: ExpectOptions | null | undefined): VerifyReferenceImage | VerifyReferenceUnusable | undefined {
  const readReference = opts && opts.readReference;
  if (!readReference) return undefined;
  const first = bx.roots[0];
  const firstFile = first ? [...bx.rootNodesByFile].find(([, rs]) => rs.includes(first))?.[0] : undefined;
  const { index } = bx;
  return referenceImageFor({ reference: bx.reference, root: first, rootReference: first ? bx.referenceOf.get(first) : undefined, sourceFile: firstFile || undefined, rows: index ? index.layers : [],
    readReference, colorProfile: opts && typeof opts.colorProfile === "string" ? opts.colorProfile : null });
}
// expectation.frame / frames[] row: the frame's id, name, size and clip (no x/y)
const rootFrame = (f: Partial<VerifyFrame>): Partial<VerifyRootFrame> =>
  ({ ...ifDefined("nodeId", f.nodeId), ...ifDefined("name", f.name), ...ifDefined("w", f.w), ...ifDefined("h", f.h), ...ifDefined("clip", f.clip), ...ifDefined("scroll", f.scroll) });
/** the expectation document: what the walk and the passes collected, the counts, and the notes for its reader */
function expectationOf(bx: ExpectBuild, docs: ExpectInput[], plan: Pick<VerifyExpectation, "planInteractions" | "planPlaceholders">,
  referenceImage: VerifyReferenceImage | VerifyReferenceUnusable | undefined): BuiltExpectation {
  const { nodes, instances, interactions, notComparable, hidden, frames } = bx;
  const f0: Partial<VerifyFrame> = frames[0] || {};
  const files = docs.flatMap((d): ExportInput[] => (d.file === undefined ? [] : [{ ...ifDefined("nodeId", screenRoots(d.doc)[0]?.id), file: d.file, contentSha256: exportContentSha256(d.doc) }]));
  return {
    schema: EXPECTATION_SCHEMA,
    textRuns: true,
    ...ifDefined("screen", bx.screen),
    ...ifDefined("exportedAt", bx.exportedAt),
    // the design's identity without the pull's timestamps, so a no-change
    // re-pull (only `exportedAt` differs) is recognised as the same design by content, not by clock.
    exportContentSha256: exportContentSha256(docs.map((d) => d.doc)),
    // a flow's exports one by one, in the order hashed: a plan's status finds each again (report-freshness.ts judge)
    ...(docs.length > 1 && files.length === docs.length ? { exports: files } : {}),
    reference: bx.reference,
    frame: rootFrame(f0),
    ...(frames.length > 1 ? { frames: frames.map(rootFrame) } : {}),
    coordinates: COORDINATES,
    note:
      "Generated from the export — do NOT retype these numbers into code comments. Every row is the " +
      "value the design states; a field the export does not define is absent rather than defaulted. " +
      "Layers the designer switched off (hidden: true on the node or an ancestor) have NO row: do not build, " +
      "measure or drive them — their ids are listed under `hidden`. Feed this to a renderer probe and compare " +
      "with `verify-screen.js --compare`; the probe's field names are listed under `measuredKeys`.",
    measuredKeys: measuredKeysDoc(),
    tolerance: TOLERANCE,
    counts: {
      nodes: nodes.length, instances: instances.length, interactions: interactions.length, notComparable: notComparable.length,
      hidden: { layers: hidden.roots.length, nodes: hidden.ids.length, specsSkipped: hidden.specsSkipped, instancesSkipped: hidden.instancesSkipped, interactionsSkipped: hidden.interactionsSkipped },
    },
    nodes,
    wrappers: bx.wrappers,
    ...(bx.capture ? { capture: true as const } : {}),
    ...(bx.arrows.length ? { arrows: bx.arrows } : {}),
    instances,
    interactions,
    notComparable,
    hidden: { roots: hidden.roots, ids: hidden.ids },
    ...plan,
    ...ifDefined("referenceImage", referenceImage),
  };
}

// ---------------------------------------------------------------- the reference image (--expect)
// Where the export's reference PNG sits over the first frame, so the probe can render the build at the reference's own
// scale and crop the frame box out of it. Index first (the row write-out.ts wrote for THIS png), else recomputed from
// the export root exactly as the bridge does. A png whose scale is not the one Figma renders a reference at is a
// discovery thumbnail — never diffed at its own scale.
const round4 = (n: number): number => Math.round(n * 10000) / 10000;
/** The scale Figma renders a root's reference at (figma-plugin/src/assets.ts collectReference: no explicit scale). */
export const figmaReferenceScale = (w: number, h: number): number => Math.min(2, 2048 / (Math.max(w, h) || 1));
const REFERENCE_SCALE_SLACK = 0.02;
interface ReferenceInput {
  /** `rootReference`: the root's own pointer, wherever its document keeps it (rootReference()) */
  reference: string | null; root: IrNode | undefined; rootReference: string | undefined; sourceFile: string | undefined; rows: readonly IndexRow[];
  readReference: (pointer: string) => Uint8Array | null; colorProfile: string | null;
}
/** expectation.referenceImage for the first frame (see the section comment). */
export function referenceImageFor(o: ReferenceInput): VerifyReferenceImage | VerifyReferenceUnusable {
  const { reference, root } = o;
  const unusable = (p: string | null, why: string): VerifyReferenceUnusable => ({ usable: false, path: p, why });
  if (!reference) return unusable(null, "the export has no reference PNG for this screen — re-pull it with its reference");
  const p = "design/export/" + reference;
  // confined to design/export (lexically — the root used here is any absolute one)
  if (resolveInside(path.resolve(EXPORT_DIR), reference) === null) return unusable(p, `the reference pointer ${reference} leads outside design/export — re-pull the screen`);
  if (!root || o.rootReference !== reference) return unusable(p, "the reference PNG belongs to another frame than the first one — only the first frame is diffed");
  const box = root.box;
  if (!box || !(num(box.w) && box.w > 0) || !(num(box.h) && box.h > 0)) return unusable(p, "the frame has no size in the export (box.w/h) — the reference cannot be placed");
  const bytes = o.readReference(reference);
  if (!bytes) return unusable(p, `the reference PNG ${p} is missing on disk (relative to the project root --expect runs from) — re-pull the screen`);
  const png = pngInfo(bytes);
  if (!png) return unusable(p, `the reference ${p} is not a PNG or is damaged — re-pull the screen`);
  if (png.bitDepth !== 8 || (png.colorType !== 2 && png.colorType !== 6) || png.interlace !== 0)
    return unusable(p, `the reference ${p} is a PNG of colour type ${png.colorType} / depth ${png.bitDepth}${png.interlace ? " / interlaced" : ""} — the visual diff reads 8-bit RGB/RGBA, non-interlaced`);
  if (!png.w || !png.h) return unusable(p, `the reference ${p} is an empty PNG`);
  // index first: the row write-out.ts wrote for THIS png (same id, same file when both are stamped, same pointer)
  const row = o.rows.find((r) => r.id === root.id && (!r.sourceFile || !o.sourceFile || r.sourceFile === o.sourceFile) && r.reference === reference
    && num(r.referenceScale) && r.referenceScale > 0);
  // The export fallback is bridge/src/write-out.ts writeScreen's formula, duplicated here — it is inline in
  // writeScreen, not an exported function; keep the two in step: refBox = renderBox || box; scale = round4(png.w / refBox.w);
  // offset = renderBox ? renderBox − box : {0, 0}.
  const rb = root.renderBox && num(root.renderBox.w) && root.renderBox.w > 0 ? root.renderBox : undefined;
  const exportOffset = !rb ? { x: 0, y: 0 } : num(rb.x) && num(rb.y) && num(box.x) && num(box.y) ? { x: rb.x - box.x, y: rb.y - box.y } : null;
  const rowOffset = row && row.referenceOffset && num(row.referenceOffset.x) && num(row.referenceOffset.y) ? { x: row.referenceOffset.x, y: row.referenceOffset.y } : null;
  const stated = row && num(row.referenceScale) ? row.referenceScale : round4(png.w / (rb ? rb.w : box.w));
  const offset = rowOffset ?? exportOffset;
  if (!offset) return unusable(p, "the export root has render bounds but no position (box.x/y) — where the reference sits over the frame is unknown");
  // a discovery thumbnail (360 px for a 1440 frame) is no export reference — Figma renders roots at s0
  // (the PNG on disk is checked too, not only the index's number: a thumbnail written over the pointer after the pull)
  const s0 = figmaReferenceScale(box.w, box.h), onDisk = png.w / (rb ? rb.w : box.w);
  if (![stated, onDisk].every((v) => Math.abs(v - s0) <= REFERENCE_SCALE_SLACK * s0))
    return unusable(p, `the reference is a ${png.w} px image, not the export reference (a discovery thumbnail) — re-pull the screen`);
  // the PNG must be the render bounds at that scale on BOTH axes (±2 px; on the height also the scale's own rounding — it
  // comes from png.w, up to 1 px off the true width, + round4 — so a tall narrow frame's round(h · scale) can be h/w px off:
  // 0 extra for 1440×720, 12 for 400×5000). A PNG of another height is a stale or
  // foreign image under the pointer — and an absurd one (150 000 px tall) would be decoded in full by the probe.
  const refW = rb ? rb.w : box.w, refH = rb && num(rb.h) && rb.h > 0 ? rb.h : box.h;
  const ew = Math.round(refW * stated), eh = Math.round(refH * stated), tolH = 2 + Math.floor(refH * (1 / refW + 0.00005));
  if (Math.abs(png.w - ew) > 2 || Math.abs(png.h - eh) > tolH)
    return unusable(p, `the reference ${p} is ${png.w}×${png.h} px, but the frame's render bounds at ${stated}x are ${ew}×${eh} — a stale or foreign PNG under the pointer; re-pull the screen, then re-run --expect`);
  // The scale the PNG was MADE at, which the probe captures at: Figma renders a root at s0 exactly (collectReference passes no
  // scale), and a stated scale is s0 up to its own rounding — png.w is whole pixels (≤ 1 px off refW · s0) and the index keeps
  // 4 decimals. Captured at the rounded value instead, the build drifts off the reference by up to ~0.3 device px across a
  // 1440 frame, which whole-pixel glyph placement (Windows) turns into hot text regions. A stated scale further from s0
  // (inside the slack above) is used as stated.
  const scale = Math.abs(stated - s0) <= 1 / refW + 0.00005 ? s0 : stated;
  // the frame box inside the PNG, device px, clamped to the image
  const x = Math.min(Math.max(0, Math.round(-offset.x * scale)), png.w), y = Math.min(Math.max(0, Math.round(-offset.y * scale)), png.h);
  const crop = { x, y, w: Math.max(0, Math.min(Math.round(box.w * scale), png.w - x)), h: Math.max(0, Math.min(Math.round(box.h * scale), png.h - y)) };
  const profiles = [o.colorProfile === "display_p3" ? "display_p3" : null, png.iccp !== null ? `iCCP:${png.iccp || "unnamed"}` : null].filter((v): v is string => v !== null);
  return {
    usable: true, path: p, sha256: sha256Hex(bytes), png: { w: png.w, h: png.h },
    scale, offset, from: row ? "index" : "export", crop, ...(profiles.length ? { colorProfile: profiles.join(" + ") } : {}),
  };
}

// tree-diff.ts — a keyed tree spec sent again: what to change in the result the file already holds (docs/write-plane-spec.md
// decision 11).
//
// The plugin stores, on every node a keyed spec built, that node's own spec fields as applied (figma-plugin/src/keyed.ts).
// When the same key comes back, the earlier spec is read off those nodes (an OldNode tree whose `ref` is the file's node)
// and planned against the new one here: a node whose fields changed is updated in place — through a `patch` (patch-spec.ts)
// for the fields a patch sets, directly for a few one-property fields (EXTRA_FIELDS) and a text's font (`font`) — so its id
// stays; a child the new spec adds is built; one it dropped is removed; a node that changed kind or component, or a field
// nothing sets in place (a text's runs, an instance's dropped property), is built anew beside the old one, which is then
// removed.
//
// Only the fields that DIFFER from the spec sent last time are touched, so whatever the designer changed by hand in
// the meantime stays unless the new spec changes that field too. A field the new spec drops goes back to what a fresh
// build leaves it at (no fills on a frame, opacity 1, no auto-layout, …).
//
// Children are matched by `handle`, by a name that is unique among the old and the new children, by an identical spec, then
// by what they have in common, in order (tree-match.ts); a match that could put the designer's own edit on another layer
// is listed (`unsure`). A set's variants by `handle`, exact name, then in order whatever their names (a variant's name is
// its values: matchVariants).
// A copy of an existing node (`clone`) is kept while its spec is the same, and made again when anything in it changes.
//
// A component root's property definitions (`props`) and every layer's `propRefs` are not fields a patch sets: they are
// left out here, and the plugin brings them to the new spec itself (figma-plugin/src/component-build.ts), reading
// `kept` for which node each spec node is.
//
// Pure and dependency-free (bar pure siblings): the plugin bundle imports it, so it must type-check under
// figma-plugin/tsconfig.json (ES2019 lib, no Node types).
import type { PatchLayout, PatchSet, PatchStrokes, PatchTokens } from "./patch-spec.ts";
import { nodeKind, NUMBER_TOKEN_FIELDS, runsOf, textOf, type NodeKind, type TreeFont, type TreeNodeSpec } from "./tree-spec.ts";
import { matchChildren, matcher, type Matcher } from "./tree-match.ts";
import { svgDigest } from "./svg-spec.ts";

/** What the designer can have changed on a layer that the plugin can tell (figma-plugin/src/hand-edits.ts). */
export type HandEdit = "words" | "colour" | "font" | "name" | "hidden" | "opacity";

/** A node of the earlier result: its own spec fields as last applied (no `children`), the file's node, its children
 *  (the ones the same key built, in the file's order). */
export interface OldNode<T> {
  ref: T;
  spec: TreeNodeSpec;
  children: Array<OldNode<T>>;
  /** the designer changed it by hand since (its words, its colour, …): it no longer is what `spec` made */
  edited?: boolean;
  /** what of it they changed, as far as it can be told */
  edits?: readonly HandEdit[];
  /** tree-stray.ts: the frame it was built in, when it is in another one now; "gone" when that one is no longer in the
   *  result; "unknown" when the result does not say (an earlier build of the plugin made it) */
  home?: { ref: T; spec?: TreeNodeSpec } | "gone" | "unknown";
  /** layers of the spec's moved into a copy or a drawing, which has no children of its own in a spec */
  strays?: Array<OldNode<T>>;
}

/** The fields a re-send sets on the node itself, one Figma property each (no patch sets them). */
export const EXTRA_FIELDS = ["x", "y", "absolute", "grow", "alignSelf", "clip", "sizeLimits", "strokesInLayout"] as const;
export type ExtraField = (typeof EXTRA_FIELDS)[number];

/** A kept node whose fields change. */
export interface NodeUpdate<T> {
  ref: T;
  /** the node's new spec (children included) */
  spec: TreeNodeSpec;
  /** the spec fields that differ and change something, in the order they are listed in the reply */
  fields: string[];
  /** what a patch sets for them (null when none goes through one) */
  set: PatchSet | null;
  /** the fields set on the node directly, read from `spec` */
  extras: ExtraField[];
  /** a text's font to set in place, from the one it was built with: only what differs between them */
  font?: { from: TreeFont; to: TreeFont };
  /** where it is in the new spec ("tree.children[1]") */
  path: string;
}
/** A node built from the new spec: a child it adds, or a node built anew in place of `replaces`. */
export interface NodeBuild<T> {
  /** the kept frame it is built in */
  parent: T;
  /** the whole subtree */
  spec: TreeNodeSpec;
  /** the old node it takes the place of (removed once the batch has landed), or null for a new child */
  replaces: T | null;
  /** the own spec `replaces` was last built or updated from */
  was?: TreeNodeSpec;
  /** why it is built anew ("`runs` changed") */
  why?: string;
  path: string;
}
/** The order a kept frame's spec children end in: a kept node, or the node `builds[build]` made. */
export interface ChildOrder<T> { parent: T; order: Array<{ ref: T } | { build: number }> }
export interface Plan<T> {
  /** parents before their children */
  updates: Array<NodeUpdate<T>>;
  builds: Array<NodeBuild<T>>;
  /** old nodes the new spec no longer has (a node built anew is removed through its build's `replaces`) */
  removals: T[];
  /** every frame whose spec children change order or gain a node */
  orders: Array<ChildOrder<T>>;
  /** every kept node whose stored spec changes (a handle-only change included), with its new own spec */
  stamps: Array<{ ref: T; spec: TreeNodeSpec }>;
  /** handles the new spec gives to kept nodes that did not have them (their ids come back) */
  handles: Array<{ handle: string; ref: T }>;
  /** every kept node (the root first), with its new spec, where that is, and the own spec it was last built or updated from */
  kept: Array<{ ref: T; spec: TreeNodeSpec; path: string; old: TreeNodeSpec }>;
  /** new children that could each be more than one old one, of which the designer changed one by hand (tree-match.ts):
   *  going on could put their edit on another layer */
  unsure: Array<{ path: string; refs: T[] }>;
  /** kept nodes changed by hand that share only their place with the new spec's child */
  byPlace: Array<{ path: string; ref: T }>;
}

/** An instance's property values (a component root's `props` are definitions, which no patch sets). */
export function valueProps(p: Readonly<Record<string, unknown>>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const k of Object.keys(p)) {
    const v = p[k];
    if (typeof v === "string" || typeof v === "boolean") Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/** How a stored spec says an SVG node's markup: its digest (svg-spec.ts), as the markup may be past a plugin data entry's
 *  100 kB. A re-send compares the digests, so the same markup is the same drawing. */
const STORED_SVG = "digest:";
const svgSaid = (v: unknown): unknown => (typeof v === "string" && v.indexOf(STORED_SVG) !== 0 ? STORED_SVG + svgDigest(v) : v);

/** A spec node's own fields: without `children`, an SVG's markup as its digest. */
export function ownSpec(s: TreeNodeSpec): TreeNodeSpec {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(s)) {
    const v = (s as Record<string, unknown>)[k];
    if (k !== "children" && v !== undefined) out[k] = k === "svg" ? svgSaid(v) : v;
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** `v` as JSON with every object's keys sorted (and undefined left out), so two equal values compare equal. */
export function canonical(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}
const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
/** `o` without `keys` (undefined when nothing is left). */
function without(o: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  if (!isObj(o)) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o)) if (keys.indexOf(k) < 0 && o[k] !== undefined) out[k] = o[k];
  return Object.keys(out).length ? out : undefined;
}

/** The fields compared as they set something: the ones that set nothing (`handle`, `renderBox`, `reference`, `fallback`, a box's
 *  page coordinates, a font's numeric weight, a text's style overrides, the `text` of a text with runs) are left out, and a frame's size is one field (`box`, or `layout`'s
 *  width/height). */
export function compared(s: TreeNodeSpec, kind: NodeKind): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(s)) {
    const v = (s as Record<string, unknown>)[k];
    if (v === undefined || k === "children" || k === "handle" || k === "renderBox" || k === "reference" || k === "fallback" || k === "key" || k === "propRefs" || k === "textStyleOverrides") continue;
    // A component's property definitions: brought to the new spec by the plugin, not by a patch.
    if (k === "props" && (s.type === "COMPONENT" || s.type === "COMPONENT_SET")) continue;
    // A text with `runs`: its `text` is the runs joined (checkTree made sure), so the runs say it; a re-send adding the
    // read's `text` beside the same runs changes nothing (a patch of `text` alone would wipe the runs' formatting). A
    // uniform link or list (`href`, `list`, `indent`, no `runs`) has its words only in `text`: compared, and patched in
    // place (the characters setter keeps the first character's link and list).
    if (k === "text" && kind === "TEXT" && Array.isArray(s.runs) && s.runs.length) continue;
    if (k === "box") { out.box = without(v, ["x", "y"]); continue; }
    // An SVG: the drawing is its markup, compared by digest; the file it was read from is only where it came from.
    if (k === "svg") { out.svg = svgSaid(v); continue; }
    if (k === "svgFile") continue;
    if (k === "font") { out.font = without(v, ["weightValue"]); continue; }
    if (k === "layout") { out.layout = without(v, ["width", "height"]); continue; }
    out[k] = v;
  }
  if (kind === "FRAME") {
    const size = sizeOf(s);
    if (size) out.box = size;
  }
  return out;
}
/** A frame's size as the build sets it: `box`, else `layout.width`/`height` (either may be left out). */
function sizeOf(s: TreeNodeSpec): { w?: number; h?: number } | undefined {
  if (s.box) return { w: s.box.w, h: s.box.h };
  const l = s.layout;
  if (!l || (l.width === undefined && l.height === undefined)) return undefined;
  return { ...(l.width !== undefined ? { w: l.width } : {}), ...(l.height !== undefined ? { h: l.height } : {}) };
}

/** Why a matched node is built anew instead of updated, or null when it can be updated in place. */
function rebuildReason(kind: NodeKind, a: TreeNodeSpec, b: TreeNodeSpec, changed: readonly string[]): string | null {
  if (nodeKind(a) !== kind) return "its type changed";
  // A copy is its source as it was when copied, with its edits: a change of either is a new copy (the source may have changed
  // since, and the edits are not what a patch of the copy would put back).
  if (kind === "CLONE") return changed.length ? "the copy changed" : null;
  if (kind === "INSTANCE") {
    if (a.component !== b.component) return "its component changed";
    if (changed.indexOf("name") >= 0 && b.name === undefined) return "its name was dropped";
    if (changed.indexOf("box") >= 0 && b.box === undefined) return "its size was dropped";
    // Own keys only: a property may be named "__proto__", which `in` would find on every object.
    const bp = b.props;
    const gone = Object.keys(a.props || {}).filter((k) => !bp || !Object.prototype.hasOwnProperty.call(bp, k));
    if (gone.length) return "a property it set was dropped";
  }
  // A drawing is made whole by Figma's SVG import: new markup, a new colour or a new size is a new drawing.
  if (kind === "SVG") {
    for (const f of ["svg", "color", "tokens", "box", "widthMode", "heightMode"]) if (changed.indexOf(f) >= 0) return "its `" + f + "` changed";
    if (changed.indexOf("name") >= 0 && b.name === undefined) return "its name was dropped";
  }
  if (kind === "TEXT") {
    // Mixed formatting (runs, a uniform link or list) is not a field a patch puts back as it was: built anew. A plain
    // text's font is set in place; under runs it is what each run leaves out, so they are built with it.
    if (changed.indexOf("font") >= 0 && (Array.isArray(a.runs) || Array.isArray(b.runs))) return "the font of a text with runs changed";
    for (const f of ["runs", "href", "list", "indent", "truncate", "maxLines", "widthMode", "heightMode"]) if (changed.indexOf(f) >= 0) return "`" + f + "` changed";
    if (styleOf(a, "text") !== undefined && styleOf(b, "text") === undefined) return "its text style was dropped";
    // A text with runs: a patch of its whole style or paints would wipe the runs' own formatting (a text style or a paint
    // set on the node is every character's), so it is built anew with them.
    // (An effect style is the node's alone: a change of it alone is patched.)
    const paintOrTextStyles = (s: TreeNodeSpec): Record<string, unknown> | undefined => without(s.styles, ["effect"]);
    const stylesChanged = changed.indexOf("styles") >= 0 && !same(paintOrTextStyles(a), paintOrTextStyles(b));
    if ((runsOf(a) || runsOf(b)) && (stylesChanged || ["fills", "tokens"].some((f) => changed.indexOf(f) >= 0))) return "the text style or paint of a text with runs changed";
    if (changed.indexOf("strokes") >= 0 && a.strokes && a.strokes.align !== undefined && !(b.strokes && b.strokes.align !== undefined)) return "its stroke alignment was dropped";
  }
  return null;
}

const SIDES = ["top", "right", "bottom", "left"] as const;
/** The text style (`text`), paint style (`fill`, `stroke`) or effect style (`effect`) a node's spec names. */
const styleOf = (s: TreeNodeSpec, k: "text" | "fill" | "stroke" | "effect"): string | undefined => (s.styles ? s.styles[k] : undefined);

/** The patch and the direct fields that bring a kept node from `a` to `b`, for the fields in `changed`. */
function translate(kind: NodeKind, a: TreeNodeSpec, b: TreeNodeSpec, changed: readonly string[]): { set: PatchSet; extras: ExtraField[]; fields: string[] } {
  const set: PatchSet = {};
  const tokens: PatchTokens = {};
  const extras: ExtraField[] = [];
  const fields: string[] = [];
  const has = (f: string): boolean => changed.indexOf(f) >= 0;
  const touch = (f: string): void => { if (fields.indexOf(f) < 0) fields.push(f); };
  const bt = b.tokens || {};
  const at = a.tokens || {};

  if (has("name")) { set.name = b.name !== undefined ? b.name : kind === "TEXT" ? textOf(b) : "Frame"; touch("name"); }
  if (has("hidden")) { set.hidden = b.hidden === true; touch("hidden"); }
  if (has("opacity")) { set.opacity = b.opacity !== undefined ? b.opacity : 1; touch("opacity"); }
  if (has("text") && b.text !== undefined) { set.text = b.text; touch("text"); }
  const styles: NonNullable<PatchSet["styles"]> = {};
  const bText = styleOf(b, "text");
  if (bText !== undefined && bText !== styleOf(a, "text")) styles.text = bText;
  if (has("props") && b.props) { set.props = valueProps(b.props); touch("props"); }
  if (has("layout") && kind === "FRAME") { set.layout = layoutOf(b); touch("layout"); }
  if (has("radius")) {
    const r = b.radius;
    set.radius = r === undefined ? 0 : typeof r === "number" ? r : { tl: r.tl || 0, tr: r.tr || 0, br: r.br || 0, bl: r.bl || 0 };
    touch("radius");
  }
  // The size: a frame's from `box` or `layout.width`/`height` (an axis a sizing mode decides is left to it); a text's with
  // how its box follows the text; an instance's from `box`.
  if (has("box") || (kind === "TEXT" && has("autoResize")) || (kind !== "TEXT" && (has("widthMode") || has("heightMode")))) {
    if (kind === "TEXT") {
      // An axis a sizing mode decides (`fill`, `hug`) is left to it: resizing it would fix it.
      if (b.box) {
        const box: { w?: number; h?: number } = {};
        if (b.widthMode === undefined) box.w = b.box.w;
        if (b.heightMode === undefined) box.h = b.box.h;
        if (box.w !== undefined || box.h !== undefined) set.box = box;
      }
      set.autoResize = b.autoResize !== undefined ? b.autoResize : b.box ? "none" : "width_and_height";
      if (has("box")) touch("box");
      if (has("autoResize")) touch("autoResize");
    } else {
      const size = kind === "FRAME" ? sizeOf(b) : b.box;
      const box: { w?: number; h?: number } = {};
      // An axis is sized when its size changed, or when a sizing mode that decided it was dropped (the spec's size
      // then applies again, as in a fresh build).
      // An axis the spec leaves without a size is a new frame's own (100), as in a fresh build.
      const w = size && size.w !== undefined ? size.w : 100;
      const h = size && size.h !== undefined ? size.h : 100;
      if (b.widthMode === undefined && (has("box") || has("widthMode"))) box.w = w;
      if (b.heightMode === undefined && (has("box") || has("heightMode"))) box.h = h;
      if (box.w !== undefined || box.h !== undefined) { set.box = box; touch("box"); }
    }
  }
  for (const axis of ["widthMode", "heightMode"] as const) {
    if (!has(axis)) continue;
    const m = b[axis];
    set[axis] = m !== undefined ? m : "fixed";
    touch(axis);
  }
  // Paints: `fills` and `tokens.fills` are one thing (the paints and the variables they are bound to).
  // A paint style (`styles.fill`, `styles.stroke`) goes on over the paints, so it is set again whenever they are: a new
  // style, or one dropped, sets the paints too (raw paints detach a style).
  const bFill = styleOf(b, "fill");
  // A text's `font.color` is its fill when nothing else says one.
  const fontColor = (s: TreeNodeSpec): string | undefined => (kind === "TEXT" && !s.fills && !(s.tokens && s.tokens.fills !== undefined) && s.font ? s.font.color : undefined);
  if (kind !== "INSTANCE" && (has("fills") || !same(at.fills, bt.fills) || bFill !== styleOf(a, "fill") || fontColor(a) !== fontColor(b))) {
    if (b.fills) set.fills = b.fills;
    else if (bt.fills !== undefined) tokens.fills = bt.fills;
    else set.fills = kind === "TEXT" ? [{ type: "solid", color: b.font && b.font.color !== undefined ? b.font.color : "#000000" }] : [];
    if (bFill !== undefined) styles.fill = bFill;
    touch("fills");
  }
  // Strokes: the colours with the variables bound to them, the weights, the alignment. A part the new spec drops goes
  // back to a new node's (weight 1, inside).
  const bStroke = styleOf(b, "stroke");
  if (kind !== "INSTANCE" && (has("strokes") || !same(at.strokes, bt.strokes) || bStroke !== styleOf(a, "stroke"))) {
    const sa = a.strokes || {};
    const sb = b.strokes || {};
    const st: PatchStrokes = {};
    if (sb.colors) st.colors = sb.colors;
    else if (bt.strokes === undefined) st.colors = [];
    if (st.colors !== undefined && st.colors.length && bt.strokes !== undefined) tokens.strokes = bt.strokes;
    else if (st.colors === undefined) tokens.strokes = bt.strokes !== undefined ? bt.strokes : null;
    if (sb.weight !== undefined) st.weight = sb.weight;
    else if (sa.weight !== undefined) st.weight = 1;
    if (kind === "FRAME" && (sb.weights !== undefined || sa.weights !== undefined)) {
      const w: { top?: number; right?: number; bottom?: number; left?: number } = {};
      for (const side of SIDES) {
        const v = sb.weights && sb.weights[side];
        if (v !== undefined) w[side] = v;
        // A side the new spec drops takes the even weight, as a fresh build leaves it.
        else if (sa.weights && sa.weights[side] !== undefined) w[side] = sb.weight !== undefined ? sb.weight : 1;
      }
      if (Object.keys(w).length) st.weights = w;
    }
    if (sb.align !== undefined) st.align = sb.align;
    else if (sa.align !== undefined) st.align = "inside";
    if (Object.keys(st).length) set.strokes = st;
    if (bStroke !== undefined) styles.stroke = bStroke;
    touch("strokes");
  }
  // Effects: the shadows and blurs, then the effect style over them (`styles.effect`), as paints and their paint style: a
  // new or dropped style sets the effects too (raw effects detach a style); effects the new spec drops go back to none.
  const bEffect = styleOf(b, "effect");
  if (kind !== "INSTANCE" && kind !== "SVG" && (has("effects") || bEffect !== styleOf(a, "effect"))) {
    set.effects = b.effects ? b.effects : [];
    if (bEffect !== undefined) styles.effect = bEffect;
    touch("effects");
  }
  if (Object.keys(styles).length) set.styles = styles;
  // A paint or effect style the new spec drops comes off with the raw paints or effects set above (the patch names no
  // style for it), but the link changed all the same: `styles` is listed with them.
  const dropped = (k: "fill" | "stroke" | "effect"): boolean => kind !== "INSTANCE" && styleOf(a, k) !== undefined && styleOf(b, k) === undefined;
  if (set.styles || dropped("fill") || dropped("stroke") || dropped("effect")) touch("styles");
  // The variables bound to number fields: a dropped one is unbound (its value stays), a new or changed one bound. A raw
  // value the patch sets unbinds its field, so once anything is set every binding the new spec has is given again.
  const numberChanged = NUMBER_TOKEN_FIELDS.filter((k) => at[k] !== bt[k]);
  if (numberChanged.length) touch("tokens");
  for (const k of numberChanged) tokens[k] = bt[k] !== undefined ? bt[k] : null;
  if (Object.keys(set).length || numberChanged.length) for (const k of NUMBER_TOKEN_FIELDS) if (bt[k] !== undefined) tokens[k] = bt[k];
  if (Object.keys(tokens).length) set.tokens = tokens;

  for (const f of EXTRA_FIELDS) {
    if (!has(f)) continue;
    // A position the new spec drops leaves the node where it is.
    if ((f === "x" || f === "y") && b[f] === undefined) continue;
    if ((f === "clip" || f === "sizeLimits" || f === "strokesInLayout") && kind !== "FRAME") continue;
    extras.push(f);
    touch(f);
  }
  return { set, extras, fields };
}

/** What of a text's font changes in place, or null when nothing does: its colour is its fill (translate), and a text style
 *  sets everything but the alignment. */
function fontChange(a: TreeNodeSpec, b: TreeNodeSpec): { from: TreeFont; to: TreeFont } | null {
  const own = (s: TreeNodeSpec): TreeFont => (without(s.font, styleOf(b, "text") !== undefined
    ? ["color", "weightValue", "fontStyle", "size", "family", "weight", "lineHeight", "letterSpacing", "case", "decoration", "variationSettings"] : ["color", "weightValue", "fontStyle"]) || {});
  const from = own(a), to = own(b);
  return same(from, to) ? null : { from, to };
}

/** A frame's auto-layout as a patch sets it whole: every field the new spec leaves out goes back to a new frame's. */
function layoutOf(b: TreeNodeSpec): PatchLayout {
  const l = b.layout;
  if (!l || l.display !== "flex") return { mode: "absolute" };
  const column = l.flexDirection === "column";
  const out: PatchLayout = {
    display: "flex",
    flexDirection: column ? "column" : "row",
    gap: l.gap !== undefined ? l.gap : 0,
    padding: l.padding ? l.padding : [0, 0, 0, 0],
    justifyContent: l.justifyContent !== undefined ? l.justifyContent : "flex-start",
    alignItems: l.alignItems !== undefined ? l.alignItems : "flex-start",
    flexWrap: l.flexWrap === "wrap" ? "wrap" : "nowrap",
    reverseZ: l.reverseZ === true,
  };
  if (l.flexWrap === "wrap") {
    // The gap between wrapped tracks: rowGap in a row, columnGap in a column.
    if (column) out.columnGap = l.columnGap !== undefined ? l.columnGap : 0;
    else out.rowGap = l.rowGap !== undefined ? l.rowGap : 0;
    out.alignContent = l.alignContent !== undefined ? l.alignContent : "auto";
  }
  return out;
}

/** Pair a component set's variants, whose name is their values, so a changed value (or a column added, renamed or dropped)
 *  renames them: by handle, then by exact name, then every variant left on both sides in order (the old ones in the file's
 *  order, the new ones in row order) whatever their names. A variant kept is renamed in place, so its id stays and its
 *  instances follow; only old variants left over (rows dropped) are removed. */
function matchVariants<T>(olds: ReadonlyArray<OldNode<T>>, news: readonly TreeNodeSpec[]): Array<OldNode<T> | null> {
  const out: Array<OldNode<T> | null> = news.map(() => null);
  const used = new Set<number>();
  news.forEach((n, i) => {
    if (n.handle === undefined) return;
    const j = olds.findIndex((o, k) => !used.has(k) && o.spec.handle === n.handle);
    if (j >= 0) { out[i] = olds[j] || null; used.add(j); }
  });
  news.forEach((n, i) => {
    if (out[i] || n.name === undefined) return;
    const j = olds.findIndex((o, k) => !used.has(k) && o.spec.name === n.name);
    if (j >= 0) { out[i] = olds[j] || null; used.add(j); }
  });
  let k = 0;
  for (let i = 0; i < news.length; i++) {
    if (out[i]) continue;
    while (k < olds.length && used.has(k)) k++;
    const o = olds[k];
    if (!o) break;
    out[i] = o; used.add(k); k++;
  }
  return out;
}

/** Plan the update of the result `old` (the root of the earlier spec) to the new spec `spec`. */
export function planUpdate<T>(old: OldNode<T>, spec: TreeNodeSpec): Plan<T> {
  const plan: Plan<T> = { updates: [], builds: [], removals: [], orders: [], stamps: [], handles: [], kept: [], unsure: [], byPlace: [] };
  visit(old, spec, "tree", plan, null, matcher((s) => compared(s, nodeKind(s) || "FRAME"), canonical));
  return plan;
}

/** Whether a node's `x` / `y` place it: at the top (no parent spec), in a parent without auto-layout, or taken out of
 *  its parent's auto-layout (`absolute`). In an auto-layout parent the layout places it, and its x / y do nothing. */
function placedByXY(s: TreeNodeSpec, parent: TreeNodeSpec | null): boolean {
  if (!parent) return true;
  const l = parent.layout;
  return !l || l.display !== "flex" || s.absolute === true;
}

/** The parent's old and new spec, for a kept child (null at the root). */
type Parents = { old: TreeNodeSpec; now: TreeNodeSpec } | null;

function visit<T>(old: OldNode<T>, spec: TreeNodeSpec, path: string, plan: Plan<T>, parents: Parents, m: Matcher): void {
  const kind = nodeKind(spec) || "FRAME";
  plan.kept.push({ ref: old.ref, spec, path, old: old.spec });
  const a = compared(old.spec, kind);
  const b = compared(spec, kind);
  const changed = Object.keys(a).concat(Object.keys(b).filter((k) => !(k in a))).filter((k) => !same(a[k], b[k]));
  // x / y that did nothing before (the node in its parent's auto-layout) and place it now (it, or its parent, changed):
  // set, even when the spec's values are the ones sent before, else the node lands where the layout last put it.
  // A layer moved here since stood in the frame it was built in too.
  const from = typeof old.home === "object" && old.home.spec ? old.home.spec : null;
  if (parents && !(placedByXY(old.spec, parents.old) && placedByXY(old.spec, from)) && placedByXY(spec, parents.now)) {
    for (const f of ["x", "y"] as const) if (spec[f] !== undefined && changed.indexOf(f) < 0) changed.push(f);
  }
  if (changed.length) {
    const t = translate(kind, old.spec, spec, changed);
    const font = kind === "TEXT" && changed.indexOf("font") >= 0 ? fontChange(old.spec, spec) : null;
    if (font) t.fields.push("font");
    if (t.fields.length) plan.updates.push({ ref: old.ref, spec, fields: t.fields, set: Object.keys(t.set).length ? t.set : null, extras: t.extras, ...(font ? { font } : {}), path });
  }
  if (!same(old.spec, ownSpec(spec))) plan.stamps.push({ ref: old.ref, spec: ownSpec(spec) });
  if (spec.handle !== undefined && spec.handle !== old.spec.handle) plan.handles.push({ handle: spec.handle, ref: old.ref });
  if (kind !== "FRAME") return;
  const news = spec.children || [];
  // A set's variants (the root's children) pair by handle, name, then order whatever their names: see matchVariants.
  const found = path === "tree" && spec.type === "COMPONENT_SET" ? null : matchChildren(old.children, news, m);
  const pairs = found ? found.pairs : matchVariants(old.children, news);
  if (found) {
    for (const u of found.unsure) plan.unsure.push({ path: path + ".children[" + u.child + "]", refs: u.olds.map((o) => o.ref) });
    for (const j of found.byPlace) { const o = pairs[j]; if (o) plan.byPlace.push({ path: path + ".children[" + j + "]", ref: o.ref }); }
  }
  const order: Array<{ ref: T } | { build: number }> = [];
  let built = false;
  news.forEach((n, i) => {
    const at = path + ".children[" + i + "]";
    const o = pairs[i];
    const why = o ? replaceReason(o, n) : null;
    if (o && why === null) { visit(o, n, at, plan, { old: old.spec, now: spec }, m); order.push({ ref: o.ref }); return; }
    order.push({ build: plan.builds.length });
    plan.builds.push({ parent: old.ref, spec: n, replaces: o ? o.ref : null, ...(o && why !== null ? { was: o.spec, why } : {}), path: at });
    built = true;
  });
  const kept = new Set(pairs.filter((p): p is OldNode<T> => p !== null).map((p) => p.ref));
  for (const o of old.children) if (!kept.has(o.ref)) plan.removals.push(o.ref);
  // The kept children in the file's order, against the new spec's order.
  const before = old.children.filter((o) => kept.has(o.ref)).map((o) => o.ref);
  const after = order.filter((e): e is { ref: T } => "ref" in e && kept.has(e.ref)).map((e) => e.ref);
  const reordered = before.some((r, i) => r !== after[i]);
  if (built || reordered) plan.orders.push({ parent: old.ref, order });
}

/** Why the old node `o` cannot become `n` in place (null when it can). */
function replaceReason<T>(o: OldNode<T>, n: TreeNodeSpec): string | null {
  const kind = nodeKind(n) || "FRAME";
  const a = compared(o.spec, kind);
  const b = compared(n, kind);
  const changed = Object.keys(a).concat(Object.keys(b).filter((k) => !(k in a))).filter((k) => !same(a[k], b[k]));
  return rebuildReason(kind, o.spec, n, changed);
}

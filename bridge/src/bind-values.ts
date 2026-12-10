// bind-values.ts — a tree spec's raw values bound to the file's variables and text styles (docs/write-plane-spec.md,
// "From an existing app to Figma" step 3; decisions 5 and 15): the binding a `createTree` op with `bind: true` asks for.
//
// The plugin gathers what the file has (figma-plugin/src/bind.ts: its local colour and number variables, each by its
// collection's default mode, their scopes, its local text styles, and what the create ops earlier in the batch make) and
// hands this module that table and the spec as it will be built. What comes back is the same spec with every raw value
// that equals exactly one of them rewritten into the reference fields the spec already has — `fills[i].tokens.color`, a
// text's `tokens.fills` (its font colour), `tokens.strokes`, `tokens.<itemSpacing | counterAxisSpacing | padding… |
// …Radius>` and `styles.text` — so the references then resolve through tree-refs.ts like any a person wrote. The raw
// value stays beside the reference (the tree spec allows both), bar a styled text's font fields, which the style sets
// (tree-spec.ts would only warn that they set nothing).
//
// Matching never guesses (decision 15). A colour matches by its 8-bit RGBA (the read's hex), a number when it is within
// 0.01. A variable's value is its value in its collection's default mode, through its aliases (a broken or looping chain:
// no value). When several variables match, in order: (1) the variable's scopes must allow the field; (2) of those left,
// the ones whose name has a word for the field's kind, when any has; (3) one that another candidate aliases is dropped
// (the semantic alias is kept over the primitive it names). Still more than one: the value stays raw and is listed in
// `ambiguous`. A text binds to a text style whose family, style, size, line height, letter spacing, case and decoration
// all equal the text's; several such styles: ambiguous.
//
// Paint and effect styles (#237): when no variable equals any of a node's paints, its fills (or a text's colour) bind as a
// whole to the one paint style whose solid paints equal them in order (colour and alpha), `styles.fill`; its stroke colours
// the same way, `styles.stroke`; and its effects to the one effect style with the same shadows and blurs, `styles.effect`.
// Several equal styles: raw, listed in `ambiguous`; each style bind is listed in `styles`. The plugin (bind.ts) leaves out
// a style it cannot compare exactly: one with an image fill (or any paint that is not a visible plain solid), or bound to
// variables.
//
// Not bound: sizes, opacity, stroke weights, image paints, a paint with its own opacity (to a variable), and nothing inside
// a copy (`clone`) or an instance.
//
// Pure and dependency-free (bar pure siblings): the plugin bundle imports it, so it must type-check under
// figma-plugin/tsconfig.json (ES2019 lib, no Node types), and use no `??` or `?.`.
import { formatHex, parseHexColor } from "./hex-color.ts";
import { DEFAULT_FONT, nodeKind, type EffectSpec, type TreeFont, type TreeNodeSpec, type TreeTokens } from "./tree-spec.ts";

/** A colour or number variable a value can bind to. `value` is its own value in its collection's default mode (a hex as
 *  formatHex writes it, or a number); `aliasOf` the `ref` of the variable that mode aliases instead (in the same list). */
export interface BindVariable {
  /** what the spec names it by: its name when that is its alone (in the file and the batch), else its id (bind.ts) */
  ref: string;
  name: string;
  value?: string | number;
  aliasOf?: string;
  /** Figma's VariableScope list (ALL_SCOPES allows every field; an empty list none) */
  scopes: readonly string[];
  /** false: only there to follow an alias through (a library variable): never bound to itself */
  candidate?: false;
}
/** A text style a text can bind to, in the tree spec's own vocabulary: `lineHeight` in px (null for auto), `letterSpacing`
 *  in px, `textCase` / `decoration` as the spec spells them ("original" / "none" for neither). */
export interface BindTextStyle {
  ref: string;
  name: string;
  family: string;
  style: string;
  size: number;
  lineHeight: number | null;
  letterSpacing: number;
  textCase: string;
  decoration: string;
}
/** One solid paint of a paint style: its colour as the read's 6-digit hex and its alpha (the paint's opacity times the
 *  colour's own alpha), 0–1. */
export interface BindPaint { color: string; alpha: number }
/** A paint style a node's fills (or its strokes' colours) can bind to: every paint of it, in order, each solid. */
export interface BindPaintStyle { ref: string; name: string; paints: readonly BindPaint[] }
/** An effect style a node's effects can bind to: every effect of it, in order, as a spec writes one. */
export interface BindEffectStyle { ref: string; name: string; effects: readonly EffectSpec[] }
export interface BindTable {
  colors: readonly BindVariable[];
  numbers: readonly BindVariable[];
  textStyles: readonly BindTextStyle[];
  paintStyles: readonly BindPaintStyle[];
  effectStyles: readonly BindEffectStyle[];
}
/** A node's fills, strokes or effects bound to a paint or effect style (the dry run lists them). */
export interface StyleBind { path: string; field: "styles.fill" | "styles.stroke" | "styles.effect"; style: string }
/** A value left raw because more than one variable or style matched it, with up to three of their names. */
export interface AmbiguousValue { path: string; field: string; value: string | number; candidates: string[] }
/** What a binding did: how many raw values it bound, and the ones it could not decide (at most AMBIGUOUS_SAMPLES of them,
 *  `count` all of them). */
export interface BindOutcome { bound: number; ambiguous: { count: number; samples: AmbiguousValue[] }; styles: { count: number; samples: StyleBind[] } }
/** What a `bind: true` createTree's reply (and its dry run, when a plugin answers) says: the raw values bound, the
 *  instances the spec places, the raw values left (tree-spec.ts `unbound`), and the ones several candidates matched. */
export interface BindCounts {
  bound: number;
  instanced: number;
  unbound: number;
  ambiguous?: { count: number; samples: AmbiguousValue[] };
  /** the fills, strokes and effects bound to a paint or effect style (at most STYLE_SAMPLES of them, `count` all) */
  styles?: { count: number; samples: StyleBind[] };
}
/** How many ambiguous values a reply lists (decision 20: a small reply); `count` says how many there were. */
export const AMBIGUOUS_SAMPLES = 5;
/** How many style binds a reply lists; `count` says how many there were. */
export const STYLE_SAMPLES = 20;

/** The field kinds a value binds as: which scopes allow it, and the words a variable's name has for it. */
type FieldKind = "fill" | "text" | "stroke" | "spacing" | "radius";
const SCOPES: { readonly [K in FieldKind]: readonly string[] } = {
  fill: ["ALL_SCOPES", "ALL_FILLS", "FRAME_FILL"],
  text: ["ALL_SCOPES", "ALL_FILLS", "TEXT_FILL"],
  stroke: ["ALL_SCOPES", "STROKE_COLOR"],
  spacing: ["ALL_SCOPES", "GAP"],
  radius: ["ALL_SCOPES", "CORNER_RADIUS"],
};
const WORDS: { readonly [K in FieldKind]: readonly string[] } = {
  fill: ["bg", "background", "surface", "fill"],
  text: ["text", "fg", "foreground", "content"],
  stroke: ["border", "stroke", "outline", "divider"],
  spacing: ["space", "spacing", "gap", "padding", "inset", "gutter"],
  radius: ["radius", "radii", "round", "corner"],
};
/** A name's words: split at every character that is not a letter or digit, and at a lower-to-upper case change. */
function wordsOf(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== "");
}
const hasWordFor = (name: string, kind: FieldKind): boolean => wordsOf(name).some((w) => WORDS[kind].some((k) => w.indexOf(k) === 0));
const allows = (v: BindVariable, kind: FieldKind): boolean => v.scopes.some((s) => SCOPES[kind].indexOf(s) >= 0);

/** A hex colour as the read writes it (formatHex: lower case, `#rrggbb`, `aa` only below 255), or null. */
export function canonicalHex(hex: unknown): string | null {
  const c = parseHexColor(hex);
  if (!c) return null;
  return formatHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: c.a === undefined ? 1 : c.a });
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const NUMBER_TOLERANCE = 0.01;

/** Each variable's resolved value (through its aliases) and the refs its chain passes through; null value: none. */
function resolveAll(list: readonly BindVariable[]): Map<string, { value: string | number | null; chain: string[] }> {
  const byRef = new Map<string, BindVariable>();
  for (const v of list) if (!byRef.has(v.ref)) byRef.set(v.ref, v);
  const out = new Map<string, { value: string | number | null; chain: string[] }>();
  for (const v of list) {
    const chain: string[] = [];
    let at: BindVariable | undefined = v;
    let value: string | number | null = null;
    const seen = new Set<string>();
    while (at) {
      if (seen.has(at.ref)) { value = null; break; } // a loop: no value
      seen.add(at.ref);
      if (at.aliasOf === undefined) { value = at.value === undefined ? null : at.value; break; }
      chain.push(at.aliasOf);
      at = byRef.get(at.aliasOf); // a broken chain ends with `at` undefined: no value
      if (!at) value = null;
    }
    out.set(v.ref, { value, chain });
  }
  return out;
}

/** The variables one value of `kind` binds to: exactly one (bound), several (ambiguous, with their names), or none. */
type Pick = { one: BindVariable } | { many: BindVariable[] } | { none: true };
function chooser(list: readonly BindVariable[], eq: (a: string | number, b: string | number) => boolean) {
  const resolved = resolveAll(list);
  const usable = list.filter((v) => v.candidate !== false);
  return (value: string | number, kind: FieldKind): Pick => {
    let cands = usable.filter((v) => { const r = resolved.get(v.ref); return r !== undefined && r.value !== null && eq(r.value, value); });
    // (1) the variable's scopes allow the field
    cands = cands.filter((v) => allows(v, kind));
    if (cands.length > 1) {
      // (2) a name with a word for the field's kind, when any has one
      const named = cands.filter((v) => hasWordFor(v.name, kind));
      if (named.length) cands = named;
    }
    if (cands.length > 1) {
      // (3) the semantic alias over the variable it names: a candidate another candidate's chain reaches is dropped
      const reached = new Set<string>();
      for (const v of cands) { const r = resolved.get(v.ref); if (r) for (const x of r.chain) reached.add(x); }
      const top = cands.filter((v) => !reached.has(v.ref));
      if (top.length) cands = top;
    }
    const first = cands[0];
    if (cands.length === 1 && first) return { one: first };
    return cands.length ? { many: cands } : { none: true };
  };
}

/** A text's font in the units a text style is compared in; null when it cannot be matched (a variable font's axes). */
function textFont(font: Record<string, unknown>): Omit<BindTextStyle, "ref" | "name"> | null {
  if (isObj(font.variationSettings) && Object.keys(font.variationSettings).length) return null;
  const size = typeof font.size === "number" ? font.size : 12; // Figma's size for a new text
  const lh = isObj(font.lineHeight) ? font.lineHeight : null;
  const lineHeight = !lh || lh.unit === "auto" ? null : typeof lh.value !== "number" ? null : lh.unit === "percent" ? lh.value * size / 100 : lh.value;
  const ls = isObj(font.letterSpacing) ? font.letterSpacing : null;
  const letterSpacing = !ls || typeof ls.value !== "number" ? 0 : ls.unit === "percent" ? ls.value * size / 100 : ls.value;
  return {
    family: typeof font.family === "string" ? font.family : DEFAULT_FONT.family,
    style: typeof font.weight === "string" ? font.weight : DEFAULT_FONT.weight,
    size, lineHeight, letterSpacing,
    textCase: typeof font.case === "string" ? font.case : "original",
    decoration: typeof font.decoration === "string" ? font.decoration : "none",
  };
}
const near = (a: number, b: number): boolean => Math.abs(a - b) < NUMBER_TOLERANCE;
const sameFont = (a: Omit<BindTextStyle, "ref" | "name">, b: Omit<BindTextStyle, "ref" | "name">): boolean =>
  a.family === b.family && a.style === b.style && near(a.size, b.size) &&
  (a.lineHeight === null ? b.lineHeight === null : b.lineHeight !== null && near(a.lineHeight, b.lineHeight)) &&
  near(a.letterSpacing, b.letterSpacing) && a.textCase === b.textCase && a.decoration === b.decoration;

/** A text style's fields as Figma's Plugin API gives them (TextStyle), in the units BindTextStyle compares. */
export function textStyleEntry(ref: string, name: string, s: {
  family: string; style: string; size: number;
  lineHeight: { unit: string; value?: number };
  letterSpacing: { unit: string; value: number };
  textCase: string; textDecoration: string;
}): BindTextStyle {
  const lineHeight = s.lineHeight.unit === "AUTO" || typeof s.lineHeight.value !== "number" ? null : s.lineHeight.unit === "PERCENT" ? s.lineHeight.value * s.size / 100 : s.lineHeight.value;
  const letterSpacing = s.letterSpacing.unit === "PERCENT" ? s.letterSpacing.value * s.size / 100 : s.letterSpacing.value;
  return { ref, name, family: s.family, style: s.style, size: s.size, lineHeight, letterSpacing, textCase: s.textCase.toLowerCase(), decoration: s.textDecoration.toLowerCase() };
}

/** A spec's colour (and a paint's own opacity) as a style paint is compared: the 6-digit hex and the alpha in 8 bits. */
export function bindPaint(color: unknown, opacity?: number): BindPaint | null {
  const c = parseHexColor(color);
  if (!c) return null;
  const hex = formatHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: 1 });
  return { color: hex, alpha: (c.a === undefined ? 1 : c.a) * (opacity === undefined ? 1 : opacity) };
}
const sameAlpha = (a: number, b: number): boolean => Math.round(a * 255) === Math.round(b * 255);
const samePaints = (a: readonly BindPaint[], b: readonly BindPaint[]): boolean =>
  a.length === b.length && a.every((p, i) => { const q = b[i]; return q !== undefined && p.color === q.color && sameAlpha(p.alpha, q.alpha); });
/** Two effects equal as a spec writes them: the type, a shadow's colour (8-bit RGBA), offset, radius, spread and whether it
 *  shows behind its node, a blur's radius (numbers within 0.01). */
function sameEffect(a: EffectSpec, b: EffectSpec): boolean {
  if (a.type !== b.type || !near(a.radius, b.radius)) return false;
  if (!("color" in a) || !("color" in b)) return !("color" in a) && !("color" in b);
  return canonicalHex(a.color) === canonicalHex(b.color) && canonicalHex(a.color) !== null && near(a.offset.x, b.offset.x) && near(a.offset.y, b.offset.y) &&
    near(a.spread === undefined ? 0 : a.spread, b.spread === undefined ? 0 : b.spread) && (a.behindNode === true) === (b.behindNode === true);
}
const sameEffects = (a: readonly EffectSpec[], b: readonly EffectSpec[]): boolean => a.length === b.length && a.every((e, i) => { const f = b[i]; return f !== undefined && sameEffect(e, f); });

/** The spec's fields that a text style sets: dropped from a text once it is bound to one (the style sets them). */
const STYLE_SET_FIELDS: ReadonlyArray<keyof TreeFont> = ["family", "weight", "weightValue", "size", "lineHeight", "letterSpacing", "case", "decoration", "variationSettings"];
const SIDES = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;
const CORNERS = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]] as const;

/**
 * `spec` (a valid tree spec, as checkTree expanded it) with every raw value that equals exactly one variable or text
 * style of `table` bound to it, and what was bound and left undecided. `spec` itself is not changed: the result is a copy.
 */
export function bindSpec(spec: TreeNodeSpec, table: BindTable): { spec: TreeNodeSpec; outcome: BindOutcome } {
  const copy = JSON.parse(JSON.stringify(spec)) as TreeNodeSpec;
  const outcome: BindOutcome = { bound: 0, ambiguous: { count: 0, samples: [] }, styles: { count: 0, samples: [] } };
  const color = chooser(table.colors, (a, b) => a === b);
  const number = chooser(table.numbers, (a, b) => typeof a === "number" && typeof b === "number" && near(a, b));
  const unsure = (path: string, field: string, value: string | number, many: readonly { name: string }[]): void => {
    outcome.ambiguous.count++;
    if (outcome.ambiguous.samples.length < AMBIGUOUS_SAMPLES) outcome.ambiguous.samples.push({ path, field, value, candidates: many.slice(0, 3).map((v) => v.name) });
  };
  /** The ref one value binds to, or null (no match, or several: listed). */
  const bindOne = (pick: (v: string | number, k: FieldKind) => Pick, value: string | number, kind: FieldKind, path: string, field: string): string | null => {
    const p = pick(value, kind);
    if ("one" in p) return p.one.ref;
    if ("many" in p) unsure(path, field, value, p.many);
    return null;
  };
  const tokensOf = (n: TreeNodeSpec): TreeTokens => { if (!n.tokens) n.tokens = {}; return n.tokens; };
  /** The one paint (or effect) style `hits` holds, bound at `field` and listed; several: ambiguous; none: null. */
  const styleOne = <S extends { ref: string; name: string }>(hits: readonly S[], path: string, field: StyleBind["field"], value: string, covers: number): string | null => {
    const one = hits[0];
    if (hits.length === 1 && one) {
      outcome.bound += covers;
      outcome.styles.count++;
      if (outcome.styles.samples.length < STYLE_SAMPLES) outcome.styles.samples.push({ path, field, style: one.name });
      return one.ref;
    }
    if (hits.length > 1) unsure(path, field, value, hits);
    return null;
  };
  const paintHits = (paints: readonly BindPaint[]): BindPaintStyle[] => table.paintStyles.filter((s) => samePaints(s.paints, paints));
  const describe = (paints: readonly BindPaint[]): string => paints.map((p) => p.color + (sameAlpha(p.alpha, 1) ? "" : " @" + Math.round(p.alpha * 100) + "%")).join(", ");
  const setStyle = (n: TreeNodeSpec, k: "fill" | "stroke" | "effect", ref: string): void => { n.styles = { ...(n.styles || {}), [k]: ref }; };

  const walk = (n: TreeNodeSpec, path: string): void => {
    const kind = nodeKind(n);
    // A copy's fields are a patch of it, an instance shows its component, and a drawing's colours are its markup's: none is bound here.
    if (kind === "CLONE" || kind === "INSTANCE" || kind === "SVG" || kind === null) return;
    const t: TreeTokens = n.tokens ? n.tokens : {};
    const styles = n.styles || {};
    const runs = Array.isArray(n.runs) && n.runs.length > 0;
    // Paints: each solid paint without a variable and without an opacity of its own binds to the one variable equal to
    // it. When none of them does, the paints as a whole bind to the one paint style that has the same solid paints.
    const fillKind: FieldKind = kind === "TEXT" ? "text" : "fill";
    const paintPicks: Array<{ i: number; value: string; pick: Pick }> = [];
    // A node that names its own paint style: its paints are the style's, never bound to a variable (checkTree refuses both).
    if (styles.fill === undefined) (n.fills || []).forEach((p, i) => {
      if (p.type !== "solid" || p.tokens !== undefined || (p.opacity !== undefined && p.opacity !== 1)) return;
      const hex = canonicalHex(p.color);
      if (hex !== null) paintPicks.push({ i, value: hex, pick: color(hex, fillKind) });
    });
    const fills = n.fills;
    // A paint some variable equals (one, or several: ambiguous) is the variables' to decide: no paint style then.
    const byVariable = paintPicks.some((x) => !("none" in x.pick));
    let fillStyle: string | null = null;
    if (fills && fills.length && !byVariable && styles.fill === undefined && t.fills === undefined && !runs && fills.every((p) => p.type === "solid" && p.tokens === undefined)) {
      const want = fills.map((p) => (p.type === "solid" ? bindPaint(p.color, p.opacity) : null));
      const paints = want.every((p): p is BindPaint => p !== null) ? want : null;
      if (paints) fillStyle = styleOne(paintHits(paints), path, "styles.fill", describe(paints), fills.length);
      if (fillStyle !== null) setStyle(n, "fill", fillStyle);
    }
    if (fillStyle === null) for (const x of paintPicks) {
      const p = fills ? fills[x.i] : undefined;
      if (!p || p.type !== "solid") continue;
      if ("one" in x.pick) { p.tokens = { color: x.pick.one.ref }; outcome.bound++; }
      else if ("many" in x.pick) unsure(path, "fills[" + x.i + "]", x.value, x.pick.many);
    }
    if (kind === "TEXT") {
      // A text without paints is coloured by its font: bound through `tokens.fills`.
      const font = n.font;
      if (n.fills === undefined && t.fills === undefined && styles.fill === undefined && font && font.color !== undefined) {
        const hex = canonicalHex(font.color);
        const pick = hex === null ? null : color(hex, "text");
        const one = font.color !== undefined ? bindPaint(font.color) : null;
        // No variable equals it: the one paint style that is just this colour.
        const viaStyle = pick && "none" in pick && one && !runs ? styleOne(paintHits([one]), path, "styles.fill", describe([one]), 1) : null;
        if (viaStyle !== null) setStyle(n, "fill", viaStyle);
        else if (pick && "one" in pick) { tokensOf(n).fills = pick.one.ref; outcome.bound++; }
        else if (pick && hex !== null && "many" in pick) unsure(path, "font.color", hex, pick.many);
      }
      if (!(n.styles && n.styles.text !== undefined)) {
        const want = textFont(isObj(font) ? font : {});
        if (want) {
          const hits = table.textStyles.filter((s) => sameFont(s, want));
          const one = hits[0];
          if (hits.length === 1 && one) {
            n.styles = { ...(n.styles || {}), text: one.ref };
            if (font) {
              for (const k of STYLE_SET_FIELDS) delete font[k];
              if (!Object.keys(font).length) delete n.font;
            }
            outcome.bound++;
          } else if (hits.length > 1) unsure(path, "styles.text", want.family + " " + want.style + " " + want.size, hits);
        }
      }
    }
    // Strokes: every colour, or none (`tokens.strokes` names one variable per colour, in order).
    // When no variable equals one of them (and the colours are not bound), the colours as a whole bind to the one paint
    // style that has the same solid paints.
    const st = n.strokes;
    if (st && st.colors && st.colors.length && t.strokes === undefined && styles.stroke === undefined) {
      const picks = st.colors.map((c) => { const hex = canonicalHex(c); return { hex, pick: hex === null ? null : color(hex, "stroke") }; });
      const refs: string[] = [];
      for (const x of picks) { if (!x.pick || !("one" in x.pick)) break; refs.push(x.pick.one.ref); }
      const want = st.colors.map((c) => bindPaint(c));
      const paints = want.every((p): p is BindPaint => p !== null) ? want : null;
      const viaStyle = picks.every((x) => x.pick !== null && "none" in x.pick) && paints ? styleOne(paintHits(paints), path, "styles.stroke", describe(paints), paints.length) : null;
      if (viaStyle !== null) setStyle(n, "stroke", viaStyle);
      else if (refs.length === st.colors.length) {
        const only = refs[0];
        tokensOf(n).strokes = refs.length === 1 && only !== undefined ? only : refs;
        outcome.bound += refs.length;
      } else {
        // the first colour no one variable equals: listed when several do (as before, the rest are not looked at)
        const i = refs.length;
        const x = picks[i];
        if (x && x.pick && x.hex !== null && "many" in x.pick) unsure(path, "strokes.colors[" + i + "]", x.hex, x.pick.many);
      }
    }
    // Effects: every effect of the node, as a whole, to the one effect style that has the same effects.
    const fx = n.effects;
    if (fx && fx.length && styles.effect === undefined && fx.every((e) => e.tokens === undefined)) {
      const ref = styleOne(table.effectStyles.filter((s) => sameEffects(s.effects, fx)), path, "styles.effect", fx.length + " effect" + (fx.length === 1 ? "" : "s"), fx.length);
      if (ref !== null) setStyle(n, "effect", ref);
    }
    if (kind === "FRAME") {
      const l = n.layout;
      if (l && l.display === "flex") {
        if (l.gap !== undefined && t.itemSpacing === undefined) {
          const ref = bindOne(number, l.gap, "spacing", path, "itemSpacing");
          if (ref !== null) { tokensOf(n).itemSpacing = ref; outcome.bound++; }
        }
        const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
        if (l.flexWrap !== undefined && track !== undefined && t.counterAxisSpacing === undefined) {
          const ref = bindOne(number, track, "spacing", path, "counterAxisSpacing");
          if (ref !== null) { tokensOf(n).counterAxisSpacing = ref; outcome.bound++; }
        }
        const pad = l.padding;
        if (pad) SIDES.forEach((side, i) => {
          const v = pad[i];
          if (v === undefined || t[side] !== undefined) return;
          const ref = bindOne(number, v, "spacing", path, side);
          if (ref !== null) { tokensOf(n)[side] = ref; outcome.bound++; }
        });
      }
      const r = n.radius;
      if (typeof r === "number" && CORNERS.every(([, f]) => t[f] === undefined)) {
        // One radius is four corners: each bound to the one variable (tree-spec counts it once).
        const ref = bindOne(number, r, "radius", path, "radius");
        if (ref !== null) { const tk = tokensOf(n); for (const [, f] of CORNERS) tk[f] = ref; outcome.bound++; }
      } else if (isObj(r)) {
        for (const [k, f] of CORNERS) {
          const v = r[k];
          if (typeof v !== "number" || t[f] !== undefined) continue;
          const ref = bindOne(number, v, "radius", path, f);
          if (ref !== null) { tokensOf(n)[f] = ref; outcome.bound++; }
        }
      }
    }
    (n.children || []).forEach((c, i) => walk(c, path + ".children[" + i + "]"));
  };
  walk(copy, "tree");
  return { spec: copy, outcome };
}

/** The counts a reply carries for a bound spec: `outcome` with the instances and raw values the checked spec has. */
export function bindCounts(outcome: BindOutcome, instanced: number, unbound: number): BindCounts {
  const out: BindCounts = { bound: outcome.bound, instanced, unbound };
  if (outcome.ambiguous.count) out.ambiguous = { count: outcome.ambiguous.count, samples: outcome.ambiguous.samples };
  if (outcome.styles.count) out.styles = { count: outcome.styles.count, samples: outcome.styles.samples };
  return out;
}

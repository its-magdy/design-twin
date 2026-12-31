// tokens-web-styles.ts — Figma text and effect styles as custom properties, for tokens.css and theme.css.
//
// Why this exists: tokens.ts wrote the VARIABLES only, so a web build retyped every text style and shadow from the
// style files (styles.text.json / styles.effect.json) while a native build got them in its token file
// (tokens-native.ts). This is the web half: the same two files, read into declarations tokens.ts puts after the
// variables' lines, in `:root` (tokens.css) and `@theme` (theme.css).
//
// It must not import tokens.ts (a cycle would break that file's `import.meta.main`): what it needs from the plan of the
// file being written comes in through WebStyleEnv — the property a bound variable is declared as, who already holds
// each name, and how a font family is written.
//
// tokens.css — a text style `Heading/Large` (the name part is the style's name as a variable's would be written):
//   --text-Heading-Large-font-family: "Example Sans", sans-serif;
//   --text-Heading-Large-font-size: 32px;
//   --text-Heading-Large-font-weight: 600;         the number its style name stands for ("Semi Bold Italic" → 600)
//   --text-Heading-Large-font-style: italic;       only when the style name says italic / oblique
//   --text-Heading-Large-line-height: 40px | 1.25 | normal     px → px; percent → value/100, unitless; Auto → normal
//   --text-Heading-Large-letter-spacing: 0.5px | -0.01em       px → px; percent → value/100 em
//   --text-Heading-Large-text-transform: uppercase | lowercase | capitalize
//   --text-Heading-Large-font-variant-caps: small-caps | all-small-caps
//   --text-Heading-Large-text-decoration-line: underline | line-through
//   --text-Heading-Large-text-indent: 12px         paragraph indent
//   --text-Heading-Large-text-wrap: balance | pretty
//   --text-Heading-Large: <style> <weight> <size>/<line height> <family>   a `font:` value of the lines above (only
//                                                                          with a size and a family)
// Each line only when the style has the value.
//
// tokens.css — an effect style `Card/Raised`:
//   --shadow-Card-Raised: inset 0 1px 0 0 #ffffff33, 0 4px 8px 0 #0000001a;   a box-shadow list: every drop and inner
//                                             shadow, x y blur spread colour, inner → `inset`; the export's order
//                                             reversed (Figma's last effect is on top, box-shadow's first is)
//   --blur-Card-Raised: 4px;                  layer blur, for filter: blur(var(…)) — HALF of Figma's radius (CSS blur()
//                                             takes a Gaussian's standard deviation, Figma its radius)
//   --backdrop-blur-Card-Raised: 8px;         background blur, for backdrop-filter: blur(var(…)), halved the same way
//
// theme.css — Tailwind v4 theme keys under the `figma-` sub-namespace (tailwindcss.com/docs/theme):
//   --text-figma-heading-large: 32px;                 `text-figma-heading-large`: the size and the three below
//   --text-figma-heading-large--line-height: 1.25;
//   --text-figma-heading-large--letter-spacing: -0.01em;
//   --text-figma-heading-large--font-weight: 600;
//   --font-figma-heading-large: "Example Sans", sans-serif;   `font-figma-heading-large`
//   --shadow-figma-card-raised: …;                    `shadow-figma-card-raised`
//   --blur-figma-card-raised: 4px;                    `blur-figma-card-raised`
//   --backdrop-blur-figma-card-raised: 8px;           `backdrop-blur-figma-card-raised`
// Italic, case, decoration, indent and wrap have no theme key: `legend` lists, per style, the classes that give them.
//
// A value BOUND to a variable (`tokens`: field → the variable's name) is written as `var(--that-variable)` when the
// variable's own line in this file has the form the property needs, so the style follows the variable through every
// mode and brand (tokens.ts declares it again where the variable changes). Otherwise the value Figma exported is
// written, and a warning says so when the variable differs between modes.
//
// Never silent: what a style has that cannot be written is a warning, and so is every name two styles share.
import type { EffectStyle, LengthSpec, TextStyle } from "./types.ts";
import { normHex } from "./color.ts";
import { fontWeightOf } from "./verify-shared.ts";
import { segs, commentText } from "./tokens-core.ts";
import { cssStyleVarName, disambiguated, keyTag, styleStem, styleStemExact, tailwindClasses, tailwindStyleVarName, type StyleNamespace } from "./token-naming.ts";

/** What a property needs of a variable's own line: a px length, a px length that is never 0 (it is halved in calc()),
 *  a unitless number, a font-family list, a colour. */
export type BoundForm = "length" | "half-length" | "number" | "family" | "color";
/** A bound variable in the file being written: its property, or why there is none to point at. */
export type Bound = { prop: string } | { why: "missing" | "form" };
export interface WebStyleEnv {
  file: "tokens.css" | "theme.css";
  /** The property the variable called `name` is declared as in this file, when its value has `form`. `who` is for an
   *  ambiguity warning (two variables of that name). */
  bound: (name: string, form: BoundForm, who: string) => Bound;
  /** Why no value of the variable called `name` can be followed: the catalog holds none ("missing"), or it aliases, in some
   *  mode, one the catalog does not hold or itself ("loose"). Null when it can. */
  broken: (name: string) => "missing" | "loose" | null;
  /** Every property the file declares already -> who holds it ("variable 'Text/Body'"). */
  holders: ReadonlyMap<string, string>;
  /** A family name as a font-family value (quoted, with a generic fallback); `escaped`: a character of it was rewritten. */
  family: (raw: string, hint: string) => { css: string; escaped: boolean };
  /** Says when a field written as Figma exported it is bound to a variable that differs between modes. */
  literalNote: (label: string, tokens: Readonly<Record<string, unknown>>) => void;
}
/** One custom property: its CSS, and the properties its value reads. */
export interface WebStyleDecl { prop: string; css: string; deps: readonly string[] }
export interface WebStyles {
  decls: WebStyleDecl[];
  warnings: string[];
  /** theme.css only: per style, the classes that give it (those its theme keys make, then the ones to add beside them) */
  legend: string[];
}

interface Val { css: string; deps: string[] }
const lit = (css: string): Val => ({ css, deps: [] });
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const round = (x: number): number => Math.round(x * 10000) / 10000;
const num = (x: number): string => String(round(x));
/** A length in px; 0 stays unitless. */
const px = (x: number): string => (round(x) === 0 ? "0" : num(x) + "px");

/** The variables a field is bound to, by name. */
function boundNames(tokens: unknown, field: string): string[] {
  if (!tokens || typeof tokens !== "object" || !Object.hasOwn(tokens, field)) return [];
  const b: unknown = (tokens as Record<string, unknown>)[field];
  return (Array.isArray(b) ? b : [b]).filter((x): x is string => typeof x === "string" && x !== "");
}

/** Bindings that name no variable (the export gives a name, or a list of them): each is a literal, so each is said. */
function noteBadBindings(tokens: unknown, label: string, warnings: string[]): void {
  if (tokens === undefined || tokens === null) return;
  const bad = typeof tokens !== "object" || Array.isArray(tokens) ? [JSON.stringify(tokens)]
    : Object.entries(tokens).flatMap(([field, b]: [string, unknown]) => (Array.isArray(b) ? b : [b]).filter((x) => x !== undefined && x !== null && (typeof x !== "string" || x === "")).map((x) => `${field} → ${JSON.stringify(x)}`));
  if (bad.length) warnings.push(`${label}: a binding that is not a variable's name (${bad.join("; ")}) — written as the value Figma exported, not as var()`);
}
/** Bindings whose variable cannot be followed, each with the value that is written instead. */
function noteLost(label: string, missing: readonly string[], loose: readonly string[], warnings: string[]): void {
  if (missing.length) warnings.push(`${label}: bound to a variable this catalog does not hold, or that has no line in the file (${missing.join("; ")}) — written as the value Figma exported, not as var()`);
  if (loose.length) warnings.push(`${label}: bound to a variable that aliases one this catalog does not hold, or itself (${loose.join("; ")}) — written as the value Figma exported, not as var()`);
}

/** Reads one style's bound fields: `value` gives var() or the literal, and `done` reports what stayed a literal. */
function binder(env: WebStyleEnv, label: string, tokens: unknown, warnings: string[]) {
  const missing: string[] = [], loose: string[] = [], literal: Record<string, string[]> = {};
  noteBadBindings(tokens, label, warnings);
  return {
    /** `literalCss`: the value Figma exported, as CSS (undefined: the style has none). `form` null: no variable can be written here. */
    value(field: string, literalCss: string | undefined, form: BoundForm | null, wrap?: (v: string) => string): Val | undefined {
      const names = boundNames(tokens, field), [name] = names;
      if (name === undefined) return literalCss === undefined ? undefined : lit(literalCss);
      const b: Bound = form === null || names.length > 1 ? { why: "form" } : env.bound(name, form, `${label} (${field})`);
      if ("prop" in b) return { css: wrap ? wrap(`var(${b.prop})`) : `var(${b.prop})`, deps: [b.prop] };
      for (const n of names) {
        const why = b.why === "missing" ? "missing" : env.broken(n);
        if (why) (why === "missing" ? missing : loose).push(`${field} → '${n}' (${literalCss ?? "the export has no value"})`);
      }
      literal[field] = names;
      return literalCss === undefined ? undefined : lit(literalCss);
    },
    done(): void {
      noteLost(label, missing, loose, warnings);
      if (Object.keys(literal).length) env.literalNote(label, literal);
    },
  };
}

// ------------------------------------------------------------------------------------ text styles
interface TextModel {
  family?: Val; size?: Val; weight?: Val; italic: boolean; lineHeight?: Val; letterSpacing?: Val;
  transform?: string; caps?: string; decoration?: string; indent?: Val; wrap?: string;
}
const CASE_TRANSFORM: Record<string, string> = { upper: "uppercase", lower: "lowercase", title: "capitalize" };
const CASE_CAPS: Record<string, string> = { small_caps: "small-caps", small_caps_forced: "all-small-caps" };
const DECORATION: Record<string, string> = { underline: "underline", strikethrough: "line-through" };
const WRAP: Record<string, string> = { balance: "balance", pretty: "pretty" };
const own = (table: Record<string, string>, key: unknown): string | undefined => (typeof key === "string" && Object.hasOwn(table, key) ? table[key] : undefined);

/** A Figma length as CSS: `px` as it is; a percentage through `pct`; Auto (line height) as `auto`. */
function lengthCss(spec: LengthSpec | undefined, pct: (v: number) => string, auto?: string): string | undefined {
  if (!spec || typeof spec !== "object") return undefined;
  if (spec.unit === "auto") return auto;
  if (!finite(spec.value)) return undefined;
  return spec.unit === "px" ? px(spec.value) : spec.unit === "percent" ? pct(spec.value) : undefined;
}

function textModel(s: TextStyle, env: WebStyleEnv, warnings: string[]): TextModel {
  const label = `text style "${s.name}"`;
  const b = binder(env, label, s.tokens, warnings);
  const t: TextModel = { italic: false };
  const set = <K extends keyof TextModel>(k: K, v: TextModel[K] | undefined): void => { if (v !== undefined) t[k] = v; };

  // a value of another type than the export's is left out, never quietly: `what` it is, and `is` it one
  const odd = (what: string, v: unknown, is: (v: unknown) => boolean): void => { if (v !== undefined && v !== null && !is(v)) warnings.push(`${label}: ${what} ${JSON.stringify(v)} is not a value this emitter can read — left out`); };
  const isWord = (v: unknown): boolean => typeof v === "string";
  odd("font family", s.font, (v) => typeof v === "string" && v.trim() !== "");
  odd("font style", s.weight, (v) => typeof v === "string" && v.trim() !== "");
  odd("paragraph indent", s.paragraphIndent, finite);
  odd("paragraph spacing", s.paragraphSpacing, finite);
  odd("list spacing", s.listSpacing, finite);
  odd("text case", s.case, isWord);
  odd("text decoration", s.decoration, isWord);
  odd("text wrap", s.textWrap, isWord);
  odd("leading trim", s.leadingTrim, isWord);
  const family = typeof s.font === "string" && s.font.trim() ? env.family(s.font, s.name) : undefined;
  if (family?.escaped) warnings.push(`${label}: font family ${JSON.stringify(s.font)} contains CSS-structural characters; escaped for safety`);
  set("family", b.value("fontFamily", family?.css, "family"));
  const sizeOk = finite(s.size) && s.size > 0;
  if (s.size !== undefined && !sizeOk) warnings.push(`${label}: font size ${JSON.stringify(s.size)} is not a positive number — left out`);
  set("size", b.value("fontSize", sizeOk && finite(s.size) ? px(s.size) : undefined, "length"));

  // Weight: the number the style name stands for. "350 Italic" is 350 (the shared reader takes a bare number only).
  let weight: string | undefined;
  if (typeof s.weight === "string" && s.weight.trim()) {
    t.italic = /italic|oblique/i.test(s.weight);
    const bare = s.weight.replace(/\b(italic|oblique)\b/gi, "").trim();
    const w = fontWeightOf({ weight: /^\d+(?:\.\d+)?$/.test(bare) ? bare : s.weight });
    if (w === null) warnings.push(`${label}: font style "${s.weight}" names no weight from 1 to 1000 this emitter can read — written without a font weight`);
    else weight = num(w);
  }
  // Figma binds the weight as a number (fontWeight) or as the style name (fontStyle, a STRING like "Semi Bold": no CSS value).
  set("weight", b.value("fontWeight", weight, "number"));
  b.value("fontStyle", weight, null);

  const lhPx = s.lineHeight?.unit === "px", lsPx = s.letterSpacing?.unit === "px";
  set("lineHeight", b.value("lineHeight", lengthCss(s.lineHeight, (v) => num(v / 100), "normal"), lhPx ? "length" : null));
  set("letterSpacing", b.value("letterSpacing", lengthCss(s.letterSpacing, (v) => (round(v / 100) === 0 ? "0" : num(v / 100) + "em")), lsPx ? "length" : null));
  for (const [k, spec] of [["line height", s.lineHeight], ["letter spacing", s.letterSpacing]] as const) {
    if (spec !== undefined && spec !== null && (typeof spec !== "object" || (spec.unit !== "auto" && (!finite(spec.value) || (spec.unit !== "px" && spec.unit !== "percent"))))) warnings.push(`${label}: ${k} ${JSON.stringify(spec)} is not a px or percent length — left out`);
  }

  if (typeof s.case === "string" && s.case) {
    set("transform", own(CASE_TRANSFORM, s.case));
    set("caps", own(CASE_CAPS, s.case));
    if (t.transform === undefined && t.caps === undefined) warnings.push(`${label}: text case "${s.case}" has no CSS form this emitter knows — left out`);
  }
  if (typeof s.decoration === "string" && s.decoration) {
    set("decoration", own(DECORATION, s.decoration));
    if (t.decoration === undefined) warnings.push(`${label}: text decoration "${s.decoration}" has no CSS form this emitter knows — left out`);
  }
  set("indent", b.value("paragraphIndent", finite(s.paragraphIndent) && s.paragraphIndent !== 0 ? px(s.paragraphIndent) : undefined, "length"));
  if (typeof s.textWrap === "string" && s.textWrap) {
    set("wrap", own(WRAP, s.textWrap));
    if (t.wrap === undefined) warnings.push(`${label}: text wrap "${s.textWrap}" has no CSS form this emitter knows — left out`);
  }
  // What CSS has no property of the text itself for: said, never dropped.
  const extra: string[] = [];
  for (const [field, what, how] of [["paragraphSpacing", "paragraph spacing", "a margin between paragraphs"], ["listSpacing", "list spacing", "a margin between list items"]] as const) {
    const v = s[field], names = boundNames(s.tokens, field);
    if ((finite(v) && v !== 0) || names.length) extra.push(`${what} ${finite(v) ? v : 0}${names.map((x) => `, bound to '${x}'`).join("")} (${how})`);
  }
  if (typeof s.leadingTrim === "string" && s.leadingTrim) extra.push(`leading trim ${s.leadingTrim} (text-box-trim on the element)`);
  if (extra.length) warnings.push(`${label}: ${extra.join(", ")} — not a value of the text itself in CSS, so not written; set it where the style is used`);
  b.done();
  return t;
}

/** tokens.css: one property per value, then the `font:` shorthand of them. */
function textCss(t: TextModel, stem: string): WebStyleDecl[] {
  const p = (part?: string): string => cssStyleVarName("text", stem, part);
  const out: WebStyleDecl[] = [];
  const add = (part: string, v: Val | undefined): string | null => { if (!v) return null; out.push({ prop: p(part), css: v.css, deps: v.deps }); return p(part); };
  const family = add("font-family", t.family), size = add("font-size", t.size), weight = add("font-weight", t.weight);
  const style = add("font-style", t.italic ? lit("italic") : undefined), lineHeight = add("line-height", t.lineHeight);
  add("letter-spacing", t.letterSpacing);
  add("text-transform", t.transform === undefined ? undefined : lit(t.transform));
  add("font-variant-caps", t.caps === undefined ? undefined : lit(t.caps));
  add("text-decoration-line", t.decoration === undefined ? undefined : lit(t.decoration));
  add("text-indent", t.indent);
  add("text-wrap", t.wrap === undefined ? undefined : lit(t.wrap));
  if (size !== null && family !== null) {
    const parts = [style, weight].filter((x): x is string => x !== null);
    out.push({ prop: p(), css: [...parts.map((x) => `var(${x})`), `var(${size})` + (lineHeight !== null ? `/var(${lineHeight})` : ""), `var(${family})`].join(" "), deps: [...parts, size, ...(lineHeight !== null ? [lineHeight] : []), family] });
  }
  return out;
}

/** theme.css: the size key with what it carries, and the family key. `extras`: the classes no theme key gives. */
function textTailwind(t: TextModel, stem: string): { decls: WebStyleDecl[]; extras: string[]; dropped: string[] } {
  const out: WebStyleDecl[] = [], dropped: string[] = [];
  const add = (ns: StyleNamespace, part: string | undefined, v: Val | undefined): void => { if (v) out.push({ prop: tailwindStyleVarName(ns, stem, part), css: v.css, deps: v.deps }); };
  if (t.size) {
    add("text", undefined, t.size);
    add("text", "line-height", t.lineHeight);
    add("text", "letter-spacing", t.letterSpacing);
    add("text", "font-weight", t.weight);
  } else {
    if (t.lineHeight) dropped.push(`line height ${t.lineHeight.css}`);
    if (t.letterSpacing) dropped.push(`letter spacing ${t.letterSpacing.css}`);
    if (t.weight) dropped.push(`font weight ${t.weight.css}`);
  }
  add("font", undefined, t.family);
  const extras = [
    ...(t.italic ? ["italic"] : []),
    ...(t.transform !== undefined ? [t.transform] : []),
    ...(t.caps !== undefined ? [`[font-variant-caps:${t.caps}]`] : []),
    ...(t.decoration !== undefined ? [t.decoration] : []),
    ...(t.indent ? [`[text-indent:${t.indent.css}]`] : []),
    ...(t.wrap !== undefined ? [`text-${t.wrap}`] : []),
  ];
  return { decls: out, extras, dropped };
}

// ------------------------------------------------------------------------------------ effect styles
interface ShadowModel { inset: boolean; x: Val; y: Val; blur: Val; spread: Val; color: Val }
interface EffectModel { shadows: ShadowModel[]; blur?: Val; backdrop?: Val }

function effectModel(s: EffectStyle, env: WebStyleEnv, warnings: string[]): EffectModel {
  const what = `effect style "${s.name}"`;
  const m: EffectModel = { shadows: [] };
  const half = (v: string): string => `calc(${v} / 2)`;
  const read = new Set<string>(); // the variables the effects themselves name
  for (const e of Array.isArray(s.effects) ? s.effects : []) {
    if (!e || typeof e !== "object") { warnings.push(`${what}: an effect that is no object (${JSON.stringify(e ?? null)}) — left out`); continue; }
    for (const field of Object.keys(e.tokens || {})) for (const name of boundNames(e.tokens, field)) read.add(name);
    if (e.type === "drop_shadow" || e.type === "inner_shadow") {
      const kind = e.type.replace("_", " "), label = `${what} (a ${kind})`;
      const b = binder(env, label, e.tokens, warnings);
      const hex = normHex(e.color);
      const color = b.value("color", hex ?? undefined, "color");
      if (!color) { warnings.push(`${what}: a ${kind} with no readable colour (${JSON.stringify(e.color)}) — left out`); continue; }
      if (e.blendMode) warnings.push(`${what}: a ${kind}'s blend mode "${e.blendMode}" has no box-shadow form — written as a normal shadow`);
      if (e.type === "drop_shadow" && e.behindNode === true) warnings.push(`${what}: a drop shadow that shows behind the layer's own fill — a box-shadow is never drawn under its box, so it only shows around it`);
      // A value the export leaves out is 0; one it gives that is no length (a box-shadow's blur is never below 0) is 0 and said.
      const zeroed: string[] = [];
      const len = (field: string, said: string, v: unknown, min = -Infinity): Val => {
        const ok = finite(v) && v >= min, val = b.value(field, ok ? px(v) : "0", "length") ?? lit("0");
        if (!ok && v !== undefined && !val.deps.length) zeroed.push(`${said} ${JSON.stringify(v)}`);
        return val;
      };
      const at: unknown = e.offset, isPoint = typeof at === "object" && at !== null;
      if (at !== undefined && !isPoint) zeroed.push(`offset ${JSON.stringify(at)}`);
      m.shadows.push({ inset: e.type === "inner_shadow", x: len("offsetX", "offset x", isPoint ? e.offset?.x : undefined), y: len("offsetY", "offset y", isPoint ? e.offset?.y : undefined), blur: len("radius", "radius", e.radius, 0), spread: len("spread", "spread", e.spread), color });
      if (zeroed.length) warnings.push(`${what}: a ${kind}'s ${zeroed.join(", ")} is not a length — written as 0`);
      b.done();
    } else if (e.type === "layer_blur" || e.type === "background_blur") {
      const slot = e.type === "layer_blur" ? "blur" : "backdrop";
      const kind = e.type === "layer_blur" ? "layer blur" : "background blur";
      if (e.blurType === "progressive") { warnings.push(`${what}: a progressive ${kind} has no CSS blur() form (a uniform blur would not be it) — left out`); continue; }
      if (!finite(e.radius) || e.radius < 0) { warnings.push(`${what}: a ${kind} with no radius${e.radius === undefined ? "" : ` (${JSON.stringify(e.radius)})`} — left out`); continue; }
      const was = m[slot];
      if (was !== undefined) { warnings.push(`${what}: a second ${kind} — the first (${was.css}) is kept`); continue; }
      const b = binder(env, `${what} (a ${kind})`, e.tokens, warnings);
      // CSS blur() takes the standard deviation, Figma the radius: half of it.
      m[slot] = b.value("radius", px(e.radius / 2), "half-length", half) ?? lit("0");
      b.done();
    } else {
      warnings.push(`${what}: a ${String(e.type)} effect has no CSS token form — left out`);
    }
  }
  // a binding on the style that no effect of it names: there is no value here to write it for
  noteBadBindings(s.tokens, what, warnings);
  const rest = Object.keys(s.tokens || {}).map((field): [string, string[]] => [field, boundNames(s.tokens, field).filter((name) => !read.has(name))]);
  const lost = (why: "missing" | "loose"): string[] => rest.flatMap(([field, names]) => names.filter((name) => env.broken(name) === why).map((name) => `${field} → '${name}'`));
  noteLost(what, lost("missing"), lost("loose"), warnings);
  env.literalNote(what, Object.fromEntries(rest));
  return m;
}

function effectDecls(m: EffectModel, stem: string, name: (ns: StyleNamespace, stem: string) => string): WebStyleDecl[] {
  const out: WebStyleDecl[] = [];
  if (m.shadows.length) {
    const shadows = [...m.shadows].reverse(); // Figma's last effect is on top, box-shadow's first one is
    const parts = shadows.map((sh) => [sh.x, sh.y, sh.blur, sh.spread, sh.color]);
    out.push({
      prop: name("shadow", stem),
      css: shadows.map((sh, i) => (sh.inset ? "inset " : "") + (parts[i] ?? []).map((v) => v.css).join(" ")).join(", "),
      deps: [...new Set(parts.flat().flatMap((v) => v.deps))],
    });
  }
  if (m.blur) out.push({ prop: name("blur", stem), css: m.blur.css, deps: m.blur.deps });
  if (m.backdrop) out.push({ prop: name("backdrop-blur", stem), css: m.backdrop.css, deps: m.backdrop.deps });
  return out;
}

// ------------------------------------------------------------------------------------ names
/** One style, ready to be named: `build(stem)` gives its declarations under that name part. */
interface Unit {
  kind: "text" | "effect"; name: string; key: string | null; stem: string;
  build: (stem: string) => WebStyleDecl[];
  /** theme.css: the classes to add beside the style's own */
  extras: string[];
}
// The classes to add count as well: in theme.css they are all that tells an italic style from an upright one.
const sig = (u: Unit): string => JSON.stringify([u.build("\u0000").map((d) => [d.prop, d.css]), u.extras]);

// Two styles on one name part (`Heading/Large` and `Heading Large`): the same declarations (and classes to add) are written once; otherwise
// every one is written — the name spelled exactly as the stem keeps it, the others carry their key tag (a counter
// without a key). The same rule a variable's identifier gets (tokens.ts planIds), per kind of style.
function planStems(units: Unit[], env: WebStyleEnv, warnings: string[]): Unit[] {
  const out: Unit[] = [];
  for (const kind of ["text", "effect"] as const) {
    const groups = new Map<string, Unit[]>();
    for (const u of units) if (u.kind === kind) { const g = groups.get(u.stem); if (g) g.push(u); else groups.set(u.stem, [u]); }
    const taken = new Set(groups.keys());
    for (const [stem, list] of groups) {
      // the same style listed twice (one key): the last record
      const byKey = new Map<string, Unit>();
      list.forEach((u, i) => byKey.set(u.key !== null ? "k:" + u.key : "i:" + i, u));
      const members = [...byKey.values()];
      const first = members[0];
      if (first === undefined) continue;
      if (members.length === 1) { out.push(first); continue; }
      const names = members.map((u) => `'${u.name}'`).join(", ");
      if (members.every((u) => sig(u) === sig(first))) {
        out.push(first);
        warnings.push(`${members.length} Figma ${kind} styles (${names}) fold onto one name in ${env.file} and hold the same values — written ONCE, as ${first.build(stem)[0]?.prop ?? stem}`);
        continue;
      }
      const exact = members.filter((u) => styleStemExact(u.name, env.file));
      const exactOne = exact.length === 1 ? exact[0] : undefined;
      const keeper = exactOne && members.filter((u) => u.name === exactOne.name).length === 1 ? exactOne : null;
      const as: string[] = [];
      for (const u of members) {
        if (u !== keeper) {
          const tag = keyTag(u.key);
          let next = tag !== null ? disambiguated(stem, tag, "css") : "";
          for (let n = 2; next === "" || taken.has(next); n++) next = disambiguated(tag !== null ? disambiguated(stem, tag, "css") : stem, String(n), "css");
          taken.add(next);
          u.stem = next;
        }
        out.push(u);
        as.push(`'${u.name}' ${u.build(u.stem)[0]?.prop ?? u.stem}`);
      }
      warnings.push(`${members.length} different Figma ${kind} styles (${names}) fold onto one name in ${env.file} and DIFFER — none is dropped, each keeps its own name: ${as.join(" / ")}. ` +
        "The name spelled exactly as written keeps the plain one; the others carry their key (a counter without one).");
    }
  }
  // text styles first, then effect styles, each in file order
  return out.sort((a, b) => (a.kind === b.kind ? units.indexOf(a) - units.indexOf(b) : a.kind === "text" ? -1 : 1));
}

/** The text and effect styles as the declarations of `env.file`, in file order: text styles, then effect styles. */
export function webStyles(text: readonly TextStyle[] | undefined, effects: readonly EffectStyle[] | undefined, env: WebStyleEnv): WebStyles {
  const warnings: string[] = [], units: Unit[] = [];
  const tw = env.file === "theme.css";
  const named = <S extends { name?: unknown }>(s: S | null | undefined, kind: string): s is S & { name: string } => {
    if (!s || typeof s !== "object") return false;
    if (typeof s.name === "string" && segs(s.name).length) return true;
    warnings.push(`a${kind === "effect" ? "n" : ""} ${kind} style without a name (${JSON.stringify(s.name ?? null)}) — left out`);
    return false;
  };
  for (const s of text || []) {
    if (!named(s, "text")) continue;
    const m = textModel(s, env, warnings);
    const t = tw ? textTailwind(m, "x") : null;
    if (t && t.dropped.length) warnings.push(`text style "${s.name}" has no font size, so theme.css has no text-figma-… key for it and leaves out what that key carries: ${t.dropped.join(", ")}`);
    units.push({ kind: "text", name: s.name, key: typeof s.key === "string" && s.key ? s.key : null, stem: styleStem(s.name, env.file), extras: t ? t.extras : [],
      build: (stem) => (tw ? textTailwind(m, stem).decls : textCss(m, stem)) });
  }
  for (const s of effects || []) {
    if (!named(s, "effect")) continue;
    const m = effectModel(s, env, warnings);
    units.push({ kind: "effect", name: s.name, key: typeof s.key === "string" && s.key ? s.key : null, stem: styleStem(s.name, env.file), extras: [],
      build: (stem) => effectDecls(m, stem, tw ? tailwindStyleVarName : cssStyleVarName) });
  }

  const decls: WebStyleDecl[] = [], legend: string[] = [], held = new Map(env.holders);
  // theme.css: a class is a name too. A colour's `--color-figma-x` and a text style's `--text-figma-x` both make `text-figma-x`.
  const heldClass = new Map<string, string>();
  const hold = (prop: string, who: string): void => { held.set(prop, who); if (tw) for (const c of tailwindClasses(prop)) if (!heldClass.has(c)) heldClass.set(c, who); };
  for (const [prop, who] of env.holders) hold(prop, who);
  const needExtras: string[] = [];
  for (const u of planStems(units, env, warnings)) {
    const who = `${u.kind} style '${u.name}'`;
    let rows = u.build(u.stem);
    if (!rows.length) { warnings.push(`${u.kind} style "${u.name}": nothing ${env.file} can hold (${u.kind === "text" ? "no font size or family" : "no shadow or blur"}) — left out`); continue; }
    // A name or a class a variable (or an earlier style) already has: that one keeps it, the whole style moves to `<stem>-style`.
    const clash = (list: WebStyleDecl[]): string | null => {
      for (const d of list) {
        const h = held.get(d.prop);
        if (h !== undefined) return `${d.prop} in ${env.file}, the name of ${h}`;
        for (const c of tw ? tailwindClasses(d.prop) : []) { const by = heldClass.get(c); if (by !== undefined) return `${d.prop} in ${env.file}, whose class ${c} ${by} gives too (Tailwind applies only one of them)`; }
      }
      return null;
    };
    const hit = clash(rows);
    if (hit) {
      const base = disambiguated(u.stem, "style", "css");
      let stem = base;
      for (let n = 2; clash(u.build(stem)); n++) stem = disambiguated(base, String(n), "css");
      u.stem = stem;
      rows = u.build(stem);
      warnings.push(`${who} would be written as ${hit}: that one keeps it, and the style is written under ${rows[0]?.prop ?? stem}${rows.length > 1 ? " (all its properties)" : ""}`);
    }
    for (const d of rows) { hold(d.prop, who); decls.push(d); }
    if (tw) {
      const classes = rows.filter((d) => !/--[a-z-]+$/.test(d.prop.slice(2))).map((d) => d.prop.slice(2));
      legend.push(`${commentText(u.name)}: ${[...classes, ...u.extras].join(" ")}`);
      if (u.extras.length) needExtras.push(u.name);
    }
  }
  if (needExtras.length) {
    warnings.push(`theme.css: ${needExtras.length} text style(s) have italic, case, decoration, indent or wrap, which no Tailwind theme key holds (${needExtras.slice(0, 4).map((x) => `'${x}'`).join(", ")}${needExtras.length > 4 ? `, … +${needExtras.length - 4} more` : ""}) — ` +
      "the comment at the top of theme.css lists, per style, the classes to add beside text-figma-…");
  }
  return { decls, warnings, legend };
}

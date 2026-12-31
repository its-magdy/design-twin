// token-seed.ts — a project's code tokens read back into the create tables (`seedTokens`, docs/write-plane-spec.md
// "Starting from nothing"). The file a project's tokens live in becomes createVariables tables (one per collection) and
// one createStyles table, which figma_write sends as if they had been written inline: so no token value passes
// through the model, and every check, the dry run and the one-undo write are the create tables' own.
//
// Read (the formats design-to-code/tokens.ts writes, and hand-written DTCG 2025.10):
//   tokens.dtcg.json      one DTCG tree. Its modes ride in $extensions["figma.com"].modes; it names no collection, so the
//                         tokens go into one collection (the op's `collection`, "Tokens" by default) — or, when they
//                         carry different sets of modes, one per set of modes, "<collection> (<mode> / <mode>)" (a
//                         number after a name two sets would share). The default mode goes first: its
//                         $extensions["figma.com"].defaultMode, else the one mode whose value is the $value, else
//                         the key order. A token with one mode is read as a mode is (that mode's value, for a variable
//                         and a style alike, and a colour variable's modeOpacity) into the one-mode collection;
//                         design-to-code writes no `modes` for one mode, only the $value. A style takes no opacity.
//   tokens.resolver.json  a DTCG resolver: each set is a collection (its $extensions["figma.com"].collection, else the
//                         set's name; the set's name too when two sets of one collection name have different
//                         collectionKeys), and the modifier of that collection gives its modes (the default first). A
//                         context file holds only what differs from the set's values. A token is typed by its set, else
//                         by the default context (never by the context listed first); a context of another kind of
//                         $type is refused. A name only modifiers give is the first collection's whose modifier gives
//                         it: seeded there or not at all (another collection's modifier value for it is said).
//                         Bounded before it is built: MAX_SEED_COLLECTIONS, MAX_SEED_TOKENS, MAX_SEED_WORK.
//   tokens.css            CSS custom properties (tokens.css, Tailwind's theme.css; css-tokens.ts reads them): :root, html
//                         and @theme are the base; [data-theme=…], .dark / .light, a class on :root or html and
//                         @media (prefers-color-scheme) are the theme's modes; another data- attribute is a set of
//                         modes of its own. A name is the property's without `--` (CSS has no groups; `\/` is a `/`).
//                         seedFromCss, below.
// Not read: Sass, Less, script and native (Swift, Kotlin, Dart) token files.
//
// Mapping:
//   names        the DTCG path joined with `/` (color.brand.primary → color/brand/primary); `{a.b}` → {aliasOf: "a/b"}
//   color        a hex string, or {colorSpace: "srgb", components, alpha?} → #rrggbb / #rrggbbaa (another colour space:
//                its `hex`, if it has one). A numeric $extensions["figma.com"].opacity (0–100) goes into the alpha.
//   dimension    px → a number; rem and em × 16 (the browser default font size)
//   number, string, boolean (a string token with $extensions["figma.com"].originalType "boolean"), fontFamily (the
//                first family of a list), fontWeight (a named weight → its number)
//   typography   a text style; shadow an effect style. A sub-value that is a `{ref}` is bound to that variable. A style
//                has no modes: the default mode's value is seeded, and a mode whose value differs is listed in `partly`.
// A token with children (a token cannot also be a group; DTCG puts a group's own token in `$root`; a `$root` with no
// $value is the group itself): each child listed, as is every token under a name no alias could spell.
// Anything else (gradient, cubicBezier, duration, border, transition, strokeStyle, an unknown type, a bad value, an
// alias to a token that is not here) is listed in `unmapped` with the reason, never dropped silently. A token that is
// seeded but not in full (a style's other modes, extended-collection overrides, a name two paths or two sets reach)
// is listed in `partly` with what was left out. A description is not carried (the create tables have no field for it).
//
// Names come from the project's files, so they are never keys of a plain object: Maps, own-property reads.
// Pure: no Node, no file system (the files are read by seed-file.ts).
import { cellProblem, MAX_TABLE_ROWS, type VariableTypeName } from "./create-spec.ts";
import { formatHex, parseHexColor } from "./hex-color.ts";
import { isUnknownArray } from "./json-util.ts";
import { checkStyleSet, type EffectSpec, type SourceValue, type StyleSet } from "./source-spec.ts";
import { cssStylesParts, isCssStyleLine } from "./css-styles.ts";
import { CSS_MODES_NOTE } from "./project-layout.ts";
import { cssDeclarations, cssExcerpt, cssTokenValue, cssWins, THEME_AXIS, type CssDecl, type CssValue } from "./css-tokens.ts";

/** A token that is not seeded (or, in `partly`, seeded only in part), and why. */
export interface SeedUnmapped { token: string; reason: string }
/** One row of a seeded createVariables table: [name, type, a value per mode…]. */
export type SeedRow = [string, VariableTypeName, ...SourceValue[]];
export interface SeedVariablesOp { op: "createVariables"; collection: string; modes?: string[]; variables: SeedRow[] }
export interface SeedStyle { name: string; kind: "text" | "effect"; set: StyleSet }
export interface SeedStylesOp { op: "createStyles"; styles: SeedStyle[] }
export type SeedOp = SeedVariablesOp | SeedStylesOp;
/** The tables a token file makes (variables first, in an order where each table's aliases name earlier ones), the
 *  tokens in no table (`unmapped`), and the tokens in a table but seeded only in part (`partly`). */
export interface SeedResult { ops: SeedOp[]; unmapped: SeedUnmapped[]; partly: SeedUnmapped[] }
export type SeedOutcome = SeedResult | { error: string };

/** The collection a tokens.dtcg.json lands in when the op names none. */
export const DEFAULT_SEED_COLLECTION = "Tokens";
/** The formats seedTokens reads, as a refusal names them. */
export const SEED_FORMATS = "a DTCG token file (tokens.dtcg.json), a DTCG resolver (tokens.resolver.json) with its set and context files, or a CSS file of custom properties (tokens.css, Tailwind's theme.css)";
/** The browser's default font size: what a rem or an em is taken to be. */
export const REM_PX = 16;
/** The most collections one resolver seeds: each is one createVariables op, and a figma_write batch takes at most 50
 *  ops (seed-file.ts MAX_WRITE_OPS). More is refused before anything is built. */
export const MAX_SEED_COLLECTIONS = 50;
/** The most tokens one seed reads: a tokens.dtcg.json's, or a resolver's across its sets and every context (a name two
 *  of them give counts each time, and so does every token the walk turns down: a bad name, a token inside a token, a
 *  name reached twice). The walk stops and the seed is refused once it passes this, before anything is built. */
export const MAX_SEED_TOKENS = 20_000;
/** The most one resolver's build may read: a value per mode of each name a collection seeds (a modifier of many
 *  contexts multiplies its names), and one per name of a collection with no modifier. Past this the seed is refused
 *  before it is built. */
export const MAX_SEED_WORK = 1_500_000;
/** The most modes a CSS file gives one set of modes (its default counted): Figma's own most for a collection (a
 *  file's plan may allow fewer, and the plugin refuses those). More is refused before anything is built. */
export const MAX_CSS_MODES = 40;
/** The most UTF-8 bytes a seed's tables may take as JSON (a value once per mode it is in), and a batch's seeds
 *  together: a long string in many modes is sent once per mode. */
export const MAX_SEED_BYTES = 8 * 1024 * 1024;
/** The UTF-8 bytes of `s` (as it is, no escapes). */
function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}
/** The UTF-8 bytes of `s` as a JSON string (its quotes and escapes counted, as JSON.stringify writes them), without
 *  making that string. */
function jsonStringBytes(s: string): number {
  let n = 2;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22 || c === 0x5c || c === 0x08 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d) n += 2;
    else if (c < 0x20) n += 6;
    else if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) { n += 4; i++; }
    else if (c >= 0xd800 && c <= 0xdfff) n += 6; // a lone surrogate, escaped
    else n += 3;
  }
  return n;
}
/** The UTF-8 bytes of `JSON.stringify(ops)`, exactly, without making that string (a long value in many modes is
 *  measured once): each table's other fields as JSON, then its rows. */
export function seedBytes(ops: readonly SeedOp[]): number {
  const known = new Map<string, number>();
  const cell = (c: unknown): number => {
    if (typeof c !== "string") return utf8Bytes(JSON.stringify(c) ?? "null");
    let b = known.get(c);
    if (b === undefined) { b = jsonStringBytes(c); known.set(c, b); }
    return b;
  };
  let n = 2 + Math.max(0, ops.length - 1);
  for (const o of ops) {
    if (o.op !== "createVariables") { n += utf8Bytes(JSON.stringify(o)); continue; }
    // The op with no rows, then the rows inside its `[]`: each `[cell,cell]`, with commas between.
    n += utf8Bytes(JSON.stringify({ ...o, variables: [] })) + Math.max(0, o.variables.length - 1);
    for (const r of o.variables) { n += 2 + Math.max(0, r.length - 1); for (const c of r) n += cell(c); }
  }
  return n;
}
/** How a note names a loop of aliases: at most 10 of its names, each cut to 40 characters, and back to the first. */
export function loopNote(ring: readonly string[]): string {
  if (ring.length === 1) return "it aliases itself";
  const nm = (x: string): string => "'" + (x.length > 40 ? x.slice(0, 39) + "…" : x) + "'";
  const shownRing = ring.length > 10 ? [...ring.slice(0, 10).map(nm), "… (" + ring.length + " in all)"] : ring.map(nm);
  return "its aliases loop: " + [...shownRing, nm(ring[0] ?? "")].join(" → ");
}
/** Thrown by the walk (flatten) the moment the tokens it has met pass MAX_SEED_TOKENS. */
class TooManyTokens extends Error {}
const tooManyTokens = (source: string, where: string): string =>
  source + " holds more than " + MAX_SEED_TOKENS + " tokens " + where + ", the most a seed reads (every token counts, one that is not seeded too): split it into smaller files";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** An own property of a parsed JSON object (JSON.parse makes "__proto__" an own key; a plain read could reach the
 *  prototype for a key the object lacks). */
function own(o: Obj, k: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d ? d.value : undefined;
}
const hasOwn = (o: Obj, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
/** Are two parsed JSON values the same, whatever their keys' order? Own keys only ("__proto__" included). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameJson(x, b[i]));
  }
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => hasOwn(b, k) && sameJson(own(a, k), own(b, k)));
}
/** The `figma.com` extension of a token, or null. */
function figmaExt(node: Obj): Obj | null {
  const ext = own(node, "$extensions");
  const f = isObj(ext) ? own(ext, "figma.com") : undefined;
  return isObj(f) ? f : null;
}

/** Is this parsed JSON a DTCG resolver document (rather than a token tree)? By its content, not its file name: a
 *  `resolutionOrder` list, or a `sets` entry with a `sources` list (the shape a set must have). A token tree may have a
 *  group, or a token, named `sets`. */
export function isResolverDoc(doc: unknown): boolean {
  if (!isObj(doc)) return false;
  if (Array.isArray(own(doc, "resolutionOrder"))) return true;
  const sets = own(doc, "sets");
  return isObj(sets) && Object.values(sets).some((s) => isObj(s) && Array.isArray(own(s, "sources")));
}

// ---------------------------------------------------------------- a token tree, flattened

/** One token of a DTCG tree: its `/` name, its $type (its own, or a group's above it), its $value and its figma.com
 *  extension. */
interface RawToken { name: string; type: string | null; value: unknown; ext: Obj | null }

/** The tokens of a DTCG tree by name, in document order. Every token of the tree is either here or listed (in
 *  `unmapped`, or as a note when its name is seeded): a name reached twice (a key with `/` in it), a name an alias
 *  could not spell and everything under it, a token inside a token, a stray value, a token with no name. A group's
 *  $extends is noted. No subtree is passed over without its tokens listed. Every token met, kept or listed, counts
 *  towards MAX_SEED_TOKENS (`g.met`, shared by every tree of one seed): past it, TooManyTokens stops the walk. A name
 *  two paths make keeps the first and is given to `dup` (a resolver says which value is read once its sources are in). */
function flatten(doc: unknown, g: Gather, dup: (name: string) => void = (n) => g.part(n, "two paths make this name once joined with '/'; the first is seeded")): Map<string, RawToken> {
  const out = new Map<string, RawToken>();
  /** One more token met (each entry of `unmapped` the walk makes, and each token it keeps or notes). */
  const met = (): void => { if (++g.met > MAX_SEED_TOKENS) throw new TooManyTokens(); };
  const unmap = (token: string, reason: string): void => { met(); g.unmapped.push({ token, reason }); };
  const named = (segs: readonly string[]): string => (segs.length ? segs.join("/") : "$root");
  /** A key that is a step of a path where no token is read: every key but a node's own `$` fields ($root is a step). */
  const step = (k: string): boolean => k === "$root" || !k.startsWith("$");
  /** Every token (and stray value) at and under `node`, none of them read: the node itself `why`, the rest `under`. */
  const listAll = (node: unknown, segs: readonly string[], why: string, under: string): void => {
    if (!isObj(node) || hasOwn(node, "$value")) unmap(named(segs), why);
    if (!isObj(node)) return;
    for (const [k, child] of Object.entries(node)) if (step(k)) listAll(child, [...segs, k], under, under);
  };
  /** A token at `segs`; what is under it (named from `childSegs`, which is `$root` deeper for a group's own token) is
   *  inside it. */
  const leaf = (segs: readonly string[], node: Obj, inherited: string | null, childSegs: readonly string[]): void => {
    const name = named(segs);
    const why = "it is inside token '" + name + "' (a token cannot also be a group; a group's own token goes in $root)";
    for (const [k, child] of Object.entries(node)) if (step(k)) listAll(child, [...childSegs, k], why, why);
    if (!segs.length) { unmap(name, "a token needs a name"); return; }
    met();
    if (out.has(name)) { dup(name); return; }
    const t = own(node, "$type");
    out.set(name, { name, type: typeof t === "string" ? t : inherited, value: own(node, "$value"), ext: figmaExt(node) });
  };
  const walk = (node: Obj, segs: readonly string[], inherited: string | null): void => {
    const t = own(node, "$type");
    const type = typeof t === "string" ? t : inherited;
    // The group's path is also its `$root` token's name: a note on that token when it is seeded, else in `unmapped`.
    if (own(node, "$extends") !== undefined) g.part(segs.join("/") || "(the root group)", "a group's $extends is not read; give its tokens in full", true);
    // A node walked into is a group, but the document root may be a token itself (it has no name).
    if (hasOwn(node, "$value")) { leaf(segs, node, inherited, segs); return; }
    for (const [k, child] of Object.entries(node)) {
      if (k === "$root") {
        // DTCG 2025.10: `$root` is the group's own token, named by the group's path; one with no $value is read as the
        // group itself.
        if (isObj(child) && hasOwn(child, "$value")) leaf(segs, child, type, [...segs, "$root"]);
        else if (isObj(child)) walk(child, segs, type);
        else unmap(named(segs), "its $root is neither a token (no $value) nor a group");
        continue;
      }
      if (k.startsWith("$")) continue; // the group's own fields ($type, $description, $extensions, …)
      const at = [...segs, k];
      const bad = !k.trim() ? "an empty name" : /[.{}]/.test(k) ? "a name with '.', '{' or '}' (no alias could name it)" : null;
      if (bad !== null) listAll(child, at, bad, "it is under '" + named(at) + "', which has " + bad);
      else if (!isObj(child)) unmap(named(at), "neither a token (no $value) nor a group");
      else if (hasOwn(child, "$value")) leaf(at, child, type, at);
      else walk(child, at, type);
    }
  };
  if (isObj(doc)) walk(doc, [], null);
  return out;
}

// ---------------------------------------------------------------- values

/** A value, or why it cannot be one. */
type Parsed<T> = { ok: T } | { bad: string };
const ALIAS_RE = /^\{([^{}]+)\}$/;
/** The `/` name a `{a.b}` reference names, or null. */
function aliasName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = ALIAS_RE.exec(v.trim());
  return m && m[1] ? m[1].split(".").join("/") : null;
}
const shownValue = (v: unknown): string => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 60 ? s.slice(0, 57) + "…" : s; };

/** How far outside 0 to 1 an sRGB component may be, as a conversion's rounding leaves it: half an 8-bit step, which the
 *  hex does not show. */
const SRGB_SLACK = 0.5 / 255;
/** A DTCG colour as a hex: a hex string, or a structured colour (sRGB from its components, refused when one is outside
 *  0 to 1; another space only through its `hex` fallback). `opacity` (0–100) multiplies the alpha. */
function parseColor(v: unknown, opacity = 100): Parsed<string> {
  const withAlpha = (r: number, g: number, b: number, a: number): Parsed<string> => ({ ok: formatHex({ r: r * 255, g: g * 255, b: b * 255, a: a * Math.min(100, Math.max(0, opacity)) / 100 }) });
  if (typeof v === "string") {
    const c = parseHexColor(v.trim());
    return c ? withAlpha(c.r, c.g, c.b, c.a === undefined ? 1 : c.a) : { bad: "not a colour: " + shownValue(v) };
  }
  if (!isObj(v)) return { bad: "not a colour: " + shownValue(v) };
  const space = own(v, "colorSpace"), comps = own(v, "components"), alphaV = own(v, "alpha"), hex = own(v, "hex");
  const alpha = alphaV === undefined ? 1 : isNum(alphaV) && alphaV >= 0 && alphaV <= 1 ? alphaV : NaN;
  if (Number.isNaN(alpha)) return { bad: "a colour's alpha must be a number from 0 to 1" };
  if (space === "srgb" && isUnknownArray(comps) && comps.length === 3) {
    // CSS Color 4's `none` is a missing channel, which reads as 0.
    const ch = comps.map((c: unknown): unknown => (c === "none" ? 0 : c));
    const [r, g, b] = ch;
    const inRange = (c: unknown): c is number => isNum(c) && c >= -SRGB_SLACK && c <= 1 + SRGB_SLACK;
    if (inRange(r) && inRange(g) && inRange(b)) return withAlpha(r, g, b, alpha);
    return { bad: "an srgb colour's components must be three numbers from 0 to 1" };
  }
  const fallback = typeof hex === "string" ? parseHexColor(hex.trim()) : null;
  if (fallback) return withAlpha(fallback.r, fallback.g, fallback.b, alpha * (fallback.a === undefined ? 1 : fallback.a));
  return { bad: typeof space === "string" ? "a " + space + " colour without a hex fallback (a Figma variable holds sRGB hex)" : "not a colour: " + shownValue(v) };
}
/** A DTCG dimension as px: {value, unit} or "12px" / "1.5rem"; rem and em are REM_PX each. A bare number is px. */
function parseDimension(v: unknown): Parsed<number> {
  let n: unknown, unit: unknown = "px";
  if (isNum(v)) n = v;
  else if (isObj(v)) { n = own(v, "value"); unit = own(v, "unit"); }
  else if (typeof v === "string") {
    // Trimmed first, and `\d+(?:\.\d*)?` rather than `\d+\.?\d*`: one way to split a run of digits or of white space, so
    // a long bad value is read in linear time.
    const m = /^(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(px|rem|em)?$/.exec(v.trim());
    if (m) { n = Number(m[1]); unit = m[2] || "px"; }
  }
  if (!isNum(n)) return { bad: "not a dimension: " + shownValue(v) };
  if (unit === "px") return { ok: n };
  if (unit === "rem" || unit === "em") return { ok: n * REM_PX };
  return { bad: "a dimension in '" + String(unit) + "' (px, rem and em are read)" };
}
/** DTCG's named font weights (Format 2025.10, fontWeight), by their number. */
const WEIGHT_NAMES = new Map<string, number>([
  ["thin", 100], ["hairline", 100], ["extralight", 200], ["ultralight", 200], ["light", 300], ["normal", 400], ["regular", 400], ["book", 400],
  ["medium", 500], ["semibold", 600], ["demibold", 600], ["bold", 700], ["extrabold", 800], ["ultrabold", 800], ["black", 900], ["heavy", 900],
  ["extrablack", 950], ["ultrablack", 950],
]);
function parseWeight(v: unknown): Parsed<number> {
  if (isNum(v) && v >= 1 && v <= 1000) return { ok: v };
  if (typeof v === "string") {
    const n = WEIGHT_NAMES.get(v.toLowerCase().replace(/[\s_-]/g, ""));
    if (n !== undefined) return { ok: n };
    if (/^\s*\d+\s*$/.test(v) && Number(v) >= 1 && Number(v) <= 1000) return { ok: Number(v) };
  }
  return { bad: "not a font weight: " + shownValue(v) };
}
/** A weight's number as the font style Figma names it (the common families' names: "Semi Bold", "Extra Light"). */
function weightStyle(n: number): string {
  const STYLES = ["Thin", "Extra Light", "Light", "Regular", "Medium", "Semi Bold", "Bold", "Extra Bold", "Black"];
  return STYLES[Math.min(8, Math.max(0, Math.round(n / 100) - 1))] || "Regular";
}
function parseFamily(v: unknown): Parsed<string> {
  if (typeof v === "string" && v.trim()) return { ok: v.trim() };
  if (Array.isArray(v) && typeof v[0] === "string" && v[0].trim()) return { ok: v[0].trim() };
  return { bad: "not a font family: " + shownValue(v) };
}

/** What each DTCG $type becomes as a variable. */
const VARIABLE_TYPE = new Map<string, VariableTypeName>([
  ["color", "color"], ["dimension", "number"], ["number", "number"], ["fontWeight", "number"], ["string", "string"], ["fontFamily", "string"], ["boolean", "boolean"],
]);
/** The DTCG types with no Figma variable or style here, as the reason says it. */
const NOT_SEEDED = new Set(["gradient", "cubicBezier", "duration", "border", "transition", "strokeStyle"]);

/** A token's type as this module reads it: its $type, or "boolean" for a string token that was a Figma boolean. */
function tokenType(t: RawToken): string | null {
  return t.ext && own(t.ext, "originalType") === "boolean" ? "boolean" : t.type;
}

/** One value of a `type` variable: an alias, or the raw value. `opacity` is a composed colour's opacity half (0–100,
 *  or a reference). */
function cellOf(type: string, v: unknown, opacity: unknown): Parsed<SourceValue> {
  const alias = aliasName(v);
  if (opacity !== undefined && type === "color") {
    if (aliasName(opacity) !== null || typeof opacity === "string") return { bad: "its opacity is a reference (" + String(opacity) + "); a colour variable holds one colour" };
    if (!isNum(opacity)) return { bad: "its opacity must be a number from 0 to 100" };
    if (alias !== null && opacity < 100) return { bad: "an alias with an opacity of its own (" + opacity + "%) is not a variable value" };
  }
  if (alias !== null) return { ok: { aliasOf: alias } };
  if (type === "color") return parseColor(v, isNum(opacity) ? opacity : 100);
  if (type === "dimension") return parseDimension(v);
  if (type === "number") return isNum(v) ? { ok: v } : { bad: "not a number: " + shownValue(v) };
  if (type === "fontWeight") return parseWeight(v);
  if (type === "fontFamily") return parseFamily(v);
  if (type === "boolean") {
    if (typeof v === "boolean") return { ok: v };
    if (v === "true" || v === "false") return { ok: v === "true" };
    return { bad: "not a boolean: " + shownValue(v) };
  }
  return typeof v === "string" ? { ok: v } : { bad: "not a string: " + shownValue(v) };
}

// ---------------------------------------------------------------- tables

/** One variable to seed: its name, type and a value per mode of its collection. */
interface Row { name: string; type: VariableTypeName; dtcgType: string; cells: SourceValue[]; coll: Coll }
interface Coll { name: string; modes: string[]; rows: Row[] }
/** A typography or shadow token: a style, built once the variables are known. */
interface StyleToken { name: string; type: "typography" | "shadow"; value: unknown }
/** The per-mode values of a token, before they are typed: `value`, the opacity half beside it, and the mode's name
 *  (absent for a collection with one mode). */
interface ModeValue { value: unknown; opacity: unknown; mode?: string }

/** Everything a reader (DTCG or resolver) gathers before the tables are finished. */
class Gather {
  readonly colls: Coll[] = [];
  readonly styles: StyleToken[] = [];
  readonly unmapped: SeedUnmapped[] = [];
  /** What a seeded token leaves out. Kept (in `partly`) only if the token ends up in a table; else dropped, or with
   *  `orUnmapped` moved to `unmapped` (finish sorts them). */
  readonly partNotes: Array<SeedUnmapped & { orUnmapped: boolean }> = [];
  part(token: string, reason: string, orUnmapped = false): void { this.partNotes.push({ token, reason, orUnmapped }); }
  /** every token by name, for the type of an alias-only token and the value a style's reference names */
  readonly raw = new Map<string, RawToken>();
  /** names the files give that are not in `raw` (a resolver's token no collection is trying to seed): for a reason */
  readonly known = new Set<string>();
  /** Is `name` a token of the files (seeded or not)? */
  has(name: string): boolean { return this.raw.has(name) || this.known.has(name); }
  /** The tokens the walk (flatten) has met so far, over every tree of this seed: bounded by MAX_SEED_TOKENS. */
  met = 0;
  /** typeOf's answers: `raw` is complete before the first one is asked. */
  private readonly typed = new Map<string, string | null>();
  coll(name: string, modes: string[]): Coll {
    const c: Coll = { name, modes, rows: [] };
    this.colls.push(c);
    return c;
  }
  /** The type of token `name`, following its aliases when it has no $type of its own (null: none found). Every name the
   *  walk passes has the same answer (its walk is the rest of this one), so each is kept: a long chain is walked once. */
  typeOf(name: string): string | null {
    const known = this.typed.get(name);
    if (known !== undefined) return known;
    const seen = new Set<string>();
    let found: string | null = null;
    for (let t = this.raw.get(name); t && !seen.has(t.name); t = this.raw.get(aliasName(t.value) ?? "")) {
      const kept = this.typed.get(t.name);
      if (kept !== undefined) { found = kept; break; }
      seen.add(t.name);
      const type = tokenType(t);
      if (type !== null) { found = type; break; }
      if (aliasName(t.value) === null) break;
    }
    this.typed.set(name, found);
    for (const n of seen) this.typed.set(n, found);
    return found;
  }
  /** Token `t` with a value per mode of `coll` (one ModeValue per mode; one for a collection with one mode): a row, a
   *  style, or an unmapped entry. True when it made a row or a style. */
  add(t: RawToken, coll: () => Coll, values: readonly ModeValue[]): boolean {
    const type = this.typeOf(t.name);
    if (type === null) {
      const a = aliasName(t.value);
      this.unmapped.push({ token: t.name, reason: a !== null && !this.raw.has(a) ? "its alias {" + a.split("/").join(".") + "} names " + (this.known.has(a) ? "a token that is not seeded" : "no token here") : "no $type (on it, a group above it, or the token it aliases)" });
      return false;
    }
    if (type === "typography" || type === "shadow") {
      // A style has no modes: the default mode's value (the first) is the style, as a variable's first cell; a mode
      // that differs is said.
      const [first, ...rest] = values;
      const value = first ? first.value : t.value;
      const differ = rest.filter((mv) => !sameJson(mv.value, value)).map((mv) => "'" + (mv.mode ?? "?") + "'");
      // Said only if the style is made (finish): a style that fails keeps only its own reason, in `unmapped`.
      if (differ.length) this.part(t.name, "a style has no modes; only the '" + (first?.mode ?? "?") + "' value was seeded (" + differ.join(", ") + (differ.length === 1 ? " differs)" : " differ)"));
      // A figma.com opacity is a colour variable's alpha; a style's colours are its own (a multi-mode one alike).
      if (values.some((mv) => mv.opacity !== undefined)) this.part(t.name, "a style takes no figma.com opacity; its colours are seeded as written");
      this.styles.push({ name: t.name, type, value });
      return true;
    }
    const vt = VARIABLE_TYPE.get(type);
    if (vt === undefined) {
      this.unmapped.push({ token: t.name, reason: NOT_SEEDED.has(type) ? "a " + type + " token has no Figma variable or style" : "unknown $type '" + type + "'" });
      return false;
    }
    const cells: SourceValue[] = [];
    const sentinel = t.ext ? own(t.ext, "sentinel") : undefined;
    const figmaValue = isObj(sentinel) ? own(sentinel, "figmaValue") : undefined;
    const base = cellOf(type, t.value, undefined);
    for (const mv of values) {
      const c = cellOf(type, mv.value, mv.opacity);
      if ("bad" in c) { this.unmapped.push({ token: t.name, reason: c.bad }); return false; }
      // A fully round radius is written for the web as a stand-in number (design-to-code: the sentinel); Figma had its own.
      const cell = isNum(figmaValue) && "ok" in base && c.ok === base.ok && typeof c.ok === "number" ? figmaValue : c.ok;
      const wrong = cellProblem(cell, vt);
      if (wrong !== null) { this.unmapped.push({ token: t.name, reason: wrong }); return false; }
      cells.push(cell);
    }
    const into = coll();
    into.rows.push({ name: t.name, type: vt, dtcgType: type, cells, coll: into });
    return true;
  }
}

/** The variables `rows` alias, and what each problem with them is: an alias to nothing here, to a token of another
 *  type, to one that is not seeded, round a loop, or to a later table. Rows are dropped (and listed) until every alias
 *  left names a row that is seeded, of its type, in its own table or an earlier one. Returns the tables in order. */
function settle(g: Gather): Coll[] {
  const byName = new Map<string, Row>();
  for (const c of g.colls) for (const r of c.rows) byName.set(r.name, r);
  const styleNames = new Set(g.styles.map((s) => s.name));
  // Each row's alias targets (in cell order), and the rows that alias each name: a drop re-checks only those.
  const targetsOf = new Map<Row, string[]>();
  const aliasers = new Map<string, Row[]>();
  for (const c of g.colls) for (const r of c.rows) {
    const ts = r.cells.flatMap((c) => (typeof c === "object" ? [c.aliasOf] : []));
    targetsOf.set(r, ts);
    for (const a of ts) { const l = aliasers.get(a); if (l) l.push(r); else aliasers.set(a, [r]); }
  }
  const targets = (r: Row): readonly string[] => targetsOf.get(r) ?? [];
  const dropped = new Map<Row, string>();
  /** Rows dropped whose aliasers are not re-checked yet. */
  const queue: Row[] = [];
  const drop = (r: Row, reason: string): void => {
    if (dropped.has(r)) return;
    dropped.set(r, reason);
    g.unmapped.push({ token: r.name, reason });
    queue.push(r);
  };
  const live = (): Row[] => g.colls.flatMap((c) => c.rows.filter((r) => !dropped.has(r)));
  const dotted = (n: string): string => "{" + n.split("/").join(".") + "}";
  /** Every alias of `r` names a seeded row of the same type: else `r` is dropped, for the first one that does not. */
  const checkAliases = (r: Row): void => {
    if (dropped.has(r)) return;
    for (const a of targets(r)) {
      const t = byName.get(a);
      if (!t) {
        if (styleNames.has(a)) drop(r, "its alias " + dotted(a) + " names a style token");
        else if (g.has(a)) drop(r, "its alias " + dotted(a) + " names a token that is not seeded");
        else drop(r, "its alias " + dotted(a) + " names no token here");
      } else if (dropped.has(t)) drop(r, "its alias " + dotted(a) + " names a token that is not seeded");
      else if (t.type !== r.type) drop(r, "its alias " + dotted(a) + " names a " + t.type + " token, and it is a " + r.type + " one");
      if (dropped.has(r)) return;
    }
  };
  for (const r of live()) checkAliases(r);
  let order: Coll[] = [];
  for (let changed = true; changed;) {
    changed = false;
    const before = dropped.size;
    // A dropped row's aliasers are dropped in turn (each row is re-checked only when a row it names is dropped).
    for (let d = queue.pop(); d; d = queue.pop()) {
      if (byName.get(d.name) !== d) continue;
      for (const r of aliasers.get(d.name) ?? []) checkAliases(r);
    }
    // No loop of aliases (in any mode: a loop across modes is refused by the create tables too). A walk with its own
    // stack, so a long chain does not run out of the call stack.
    const state = new Map<Row, 1 | 2>();
    for (const root of live()) {
      if (state.has(root)) continue;
      const path: Row[] = [], next: number[] = [];
      const at = new Map<Row, number>();
      const enter = (r: Row): void => { state.set(r, 1); at.set(r, path.length); path.push(r); next.push(0); };
      enter(root);
      while (path.length) {
        const top = path.length - 1;
        const r = path[top], k = next[top];
        if (r === undefined || k === undefined) break;
        const ts = targets(r);
        if (k >= ts.length) { path.pop(); next.pop(); at.delete(r); state.set(r, 2); continue; }
        next[top] = k + 1;
        const t = byName.get(ts[k] ?? "");
        if (!t || dropped.has(t) || t === r) continue;
        if (state.get(t) === 1) {
          const loop = path.slice(at.get(t) ?? 0);
          const said = loopNote(loop.map((x) => x.name));
          for (const x of loop) drop(x, said);
        } else if (!state.has(t)) enter(t);
      }
    }
    for (const r of live()) if (targets(r).indexOf(r.name) >= 0) drop(r, "it aliases itself");
    // The tables in an order where each one's aliases name rows of itself or of an earlier table.
    const depsOf = new Map<Coll, Set<Coll>>();
    for (const c of g.colls) {
      const s = new Set<Coll>();
      for (const r of c.rows) if (!dropped.has(r)) for (const a of targets(r)) { const t = byName.get(a); if (t && t.coll !== c) s.add(t.coll); }
      depsOf.set(c, s);
    }
    order = [];
    const placed = new Set<Coll>();
    const pending = g.colls.slice();
    while (pending.length) {
      const i = pending.findIndex((c) => [...(depsOf.get(c) ?? [])].every((d) => placed.has(d)));
      const next = pending.splice(i >= 0 ? i : 0, 1)[0];
      if (!next) break;
      order.push(next);
      placed.add(next);
    }
    const place = new Map<Coll, number>(order.map((c, i) => [c, i]));
    for (const [i, c] of order.entries()) {
      for (const r of c.rows) {
        if (dropped.has(r)) continue;
        for (const a of targets(r)) {
          const t = byName.get(a);
          if (t && t.coll !== c && (place.get(t.coll) ?? -1) > i) { drop(r, "its alias " + dotted(a) + " is in collection '" + t.coll.name + "', which aliases this one too (one of the two tables would have to come first)"); break; }
        }
      }
    }
    if (dropped.size !== before || queue.length) changed = true;
  }
  for (const c of g.colls) c.rows = c.rows.filter((r) => !dropped.has(r));
  return order.filter((c) => c.rows.length > 0);
}

/** The style token `s` as a createStyles row, or why it cannot be one. `vars` are the seeded rows by name. */
function styleOf(s: StyleToken, g: Gather, vars: ReadonlyMap<string, Row>, styles: ReadonlyMap<string, StyleToken>): Parsed<SeedStyle> {
  // A style token whose value is an alias is resolved by build (the style it names, once seeded), never here.
  const value = s.value;
  /** A sub-value that names a variable: the row, of the type the field takes, or why not. */
  const bound = (field: string, name: string, want: VariableTypeName): Parsed<Row> => {
    const r = vars.get(name);
    if (!r && styles.has(name)) return { bad: field + " names {" + name.split("/").join(".") + "}, a style token (a field is bound to a variable)" };
    if (!r) {
      return { bad: field + " names {" + name.split("/").join(".") + "}, " + (g.has(name) ? "which is not seeded" : "and there is no such token here") };
    }
    if (r.type !== want) return { bad: field + " names '" + name + "', a " + r.type + " token (it takes a " + want + " one)" };
    return { ok: r };
  };
  /** The default-mode raw value of a row, through its aliases. */
  const rawOf = (r: Row): SourceValue | null => {
    let cur: Row | undefined = r;
    for (let hops = 0; cur && hops < 50; hops++) {
      const c: SourceValue | undefined = cur.cells[0];
      if (c === undefined) return null;
      if (typeof c !== "object") return c;
      cur = vars.get(c.aliasOf);
    }
    return null;
  };
  /** A field's value: the raw value (parsed as `type`), and the variable it is bound to when it is a reference. */
  const field = <T>(label: string, v: unknown, want: VariableTypeName, parse: (x: unknown) => Parsed<T>): Parsed<{ value: T; bind: string | null; dtcgType: string | null }> => {
    const a = aliasName(v);
    if (a === null) { const p = parse(v); return "bad" in p ? { bad: label + ": " + p.bad } : { ok: { value: p.ok, bind: null, dtcgType: null } }; }
    const r = bound(label, a, want);
    if ("bad" in r) return r;
    const raw = rawOf(r.ok);
    const p = parse(raw);
    return "bad" in p ? { bad: label + " names '" + a + "', whose value cannot be read" } : { ok: { value: p.ok, bind: a, dtcgType: r.ok.dtcgType } };
  };
  const set: StyleSet = {};
  if (s.type === "typography") {
    if (!isObj(value)) return { bad: "a typography value must be an object {fontFamily, fontSize, …}" };
    const tokens: NonNullable<StyleSet["tokens"]> = {};
    const fam = own(value, "fontFamily"), weight = own(value, "fontWeight"), size = own(value, "fontSize"), spacing = own(value, "letterSpacing"), lh = own(value, "lineHeight");
    if (fam !== undefined) {
      const f = field("fontFamily", fam, "string", parseFamily);
      if ("bad" in f) return f;
      set.font = f.ok.value;
      if (f.ok.bind) tokens.fontFamily = f.ok.bind;
    }
    if (weight !== undefined) {
      const w = field("fontWeight", weight, "number", parseWeight);
      if ("bad" in w) return w;
      set.weight = weightStyle(w.ok.value);
      if (w.ok.bind) tokens.fontWeight = w.ok.bind;
    }
    if (size !== undefined) {
      const z = field("fontSize", size, "number", parseDimension);
      if ("bad" in z) return z;
      set.size = z.ok.value;
      if (z.ok.bind) tokens.fontSize = z.ok.bind;
    }
    if (spacing !== undefined) {
      const l = field("letterSpacing", spacing, "number", parseDimension);
      if ("bad" in l) return l;
      set.letterSpacing = { unit: "px", value: l.ok.value };
      if (l.ok.bind) tokens.letterSpacing = l.ok.bind;
    }
    if (lh !== undefined) {
      // DTCG's line height is a multiple of the font size; Figma binds a line height to a number of px. So a multiple is
      // set as a percentage (a reference to one gives its value, unbound), and only a dimension is bound.
      const asNumber = isNum(lh) || (aliasName(lh) !== null && vars.get(aliasName(lh) ?? "")?.dtcgType === "number");
      if (asNumber) {
        const n = field("lineHeight", lh, "number", (x) => (isNum(x) ? { ok: x } : { bad: "not a number" }));
        if ("bad" in n) return n;
        set.lineHeight = { unit: "percent", value: Math.round(n.ok.value * 100 * 100) / 100 };
      } else {
        const d = field("lineHeight", lh, "number", parseDimension);
        if ("bad" in d) return d;
        set.lineHeight = { unit: "px", value: d.ok.value };
        if (d.ok.bind) tokens.lineHeight = d.ok.bind;
      }
    }
    if (Object.keys(tokens).length) set.tokens = tokens;
  } else {
    const layers = Array.isArray(value) ? value : [value];
    if (!layers.length) return { bad: "a shadow with no layers" };
    const effects: EffectSpec[] = [];
    for (const [i, layer] of layers.entries()) {
      const at = layers.length > 1 ? "shadow[" + i + "]." : "";
      if (!isObj(layer)) return { bad: at + "a shadow must be an object {color, offsetX, offsetY, blur, spread}" };
      const tokens: { color?: string; radius?: string; spread?: string; offsetX?: string; offsetY?: string } = {};
      const c = field(at + "color", own(layer, "color"), "color", (x) => parseColor(x));
      if ("bad" in c) return c;
      if (c.ok.bind) tokens.color = c.ok.bind;
      const dim = (k: string, tokenField: "radius" | "spread" | "offsetX" | "offsetY", dflt: number | null): Parsed<number | null> => {
        const v = own(layer, k);
        if (v === undefined) return { ok: dflt };
        const d = field(at + k, v, "number", parseDimension);
        if ("bad" in d) return d;
        if (d.ok.bind) tokens[tokenField] = d.ok.bind;
        return { ok: d.ok.value };
      };
      const x = dim("offsetX", "offsetX", 0), y = dim("offsetY", "offsetY", 0), blur = dim("blur", "radius", 0), spread = dim("spread", "spread", null);
      for (const p of [x, y, blur, spread]) if ("bad" in p) return p;
      const n = (p: Parsed<number | null>): number | null => ("ok" in p ? p.ok : null);
      const inset = own(layer, "inset");
      const e: EffectSpec = { type: inset === true ? "inner_shadow" : "drop_shadow", color: c.ok.value, offset: { x: n(x) ?? 0, y: n(y) ?? 0 }, radius: Math.max(0, n(blur) ?? 0) };
      const sp = n(spread);
      if (sp !== null) e.spread = sp;
      if (Object.keys(tokens).length) e.tokens = tokens;
      effects.push(e);
    }
    set.effects = effects;
  }
  if (!Object.keys(set).length) return { bad: "no field a Figma text style takes (fontFamily, fontWeight, fontSize, letterSpacing, lineHeight)" };
  const { problems } = checkStyleSet(set, "");
  if (problems.length) return { bad: problems.map((p) => p.replace(/^\.?/, "")).join("; ") };
  return { ok: { name: s.name, kind: s.type === "typography" ? "text" : "effect", set } };
}

/** What survives every check once a reader has gathered its tokens: the tables in order, the seeded rows by name, the
 *  styles. Each row or style that fails is listed in `g.unmapped`. */
interface Built { order: Coll[]; vars: Map<string, Row>; styles: SeedStyle[] }
function build(g: Gather): Built {
  const order = settle(g);
  const vars = new Map<string, Row>();
  for (const c of order) for (const r of c.rows) vars.set(r.name, r);
  const styles: SeedStyle[] = [];
  const styleTokens = new Map<string, StyleToken>();
  for (const s of g.styles) if (!styleTokens.has(s.name)) styleTokens.set(s.name, s);
  const done = new Map<StyleToken, Parsed<SeedStyle>>();
  for (const s of g.styles) {
    const st = resolveStyle(s, g, vars, styleTokens, done);
    if ("bad" in st) g.unmapped.push({ token: s.name, reason: st.bad });
    else styles.push(st.ok);
  }
  return { order, vars, styles };
}

/** Style token `s` as a createStyles row, its aliases followed: a style whose value is `{x}` is seeded only when `x`
 *  is a style token of its own kind that is itself seeded (its set copied), else listed with the reason. A walk with
 *  its own list (a long chain does not run out of the call stack); `done` keeps each token's answer. */
function resolveStyle(s: StyleToken, g: Gather, vars: ReadonlyMap<string, Row>, styles: ReadonlyMap<string, StyleToken>, done: Map<StyleToken, Parsed<SeedStyle>>): Parsed<SeedStyle> {
  const dotted = (n: string): string => "{" + n.split("/").join(".") + "}";
  /** The tokens met whose answer waits on the next one's (each aliases the next). */
  const chain: StyleToken[] = [];
  const onChain = new Set<StyleToken>();
  let end: Parsed<SeedStyle> | undefined;
  for (let cur: StyleToken = s; ;) {
    const known = done.get(cur);
    if (known) { end = known; break; }
    const a = aliasName(cur.value);
    if (a === null) { end = styleOf(cur, g, vars, styles); done.set(cur, end); break; }
    const target = styles.get(a);
    let bad: string | null = null;
    if (!target) {
      bad = "its alias " + dotted(a) + " names " + (vars.has(a) ? "a variable (a style's alias names a style token of its kind)" : g.has(a) ? "a token that is not seeded" : "no token here");
    } else if (target.type !== cur.type) bad = "its alias " + dotted(a) + " names a " + target.type + " token, and it is a " + cur.type + " one";
    else if (target === cur) bad = "it aliases itself";
    else if (onChain.has(target)) {
      const loop = chain.slice(chain.indexOf(target));
      loop.push(cur);
      const said = [...loop, target].map((x) => "'" + x.name + "'").join(" → ");
      for (const x of loop) done.set(x, { bad: "its aliases loop: " + said });
      chain.length = chain.indexOf(target);
      end = done.get(target);
      break;
    }
    if (bad !== null) { end = { bad }; done.set(cur, end); break; }
    chain.push(cur);
    onChain.add(cur);
    if (!target) break;
    cur = target;
  }
  // Each token on the chain aliases the next (the last one, the token whose answer is `end`).
  for (let i = chain.length - 1; i >= 0; i--) {
    const x = chain[i];
    if (!x) continue;
    const next: Parsed<SeedStyle> = end ?? { bad: "unresolved" };
    const a = aliasName(x.value) ?? "";
    end = "ok" in next ? { ok: { name: x.name, kind: next.ok.kind, set: structuredClone(next.ok.set) } } : { bad: "its alias " + dotted(a) + " names a token that is not seeded" };
    done.set(x, end);
  }
  return done.get(s) ?? end ?? { bad: "unresolved" };
}

/** The tables, once every reader has gathered its tokens: one build, and its result is the seed's. */
function finish(g: Gather, source: string): SeedOutcome {
  const built = build(g);
  const { order, styles } = built;
  for (const c of order) {
    if (c.rows.length > MAX_TABLE_ROWS) return { error: "collection '" + c.name + "' would have " + c.rows.length + " variables, and a table takes at most " + MAX_TABLE_ROWS + " (split " + source + " into smaller sets)" };
  }
  if (styles.length > MAX_TABLE_ROWS) return { error: source + " has " + styles.length + " typography and shadow tokens, and a table takes at most " + MAX_TABLE_ROWS };
  const ops: SeedOp[] = order.map((c) => ({
    op: "createVariables" as const, collection: c.name, ...(c.modes.length ? { modes: c.modes } : {}),
    variables: c.rows.map((r): SeedRow => [r.name, r.type, ...r.cells]),
  }));
  if (styles.length) ops.push({ op: "createStyles", styles });
  const bytes = seedBytes(ops);
  if (bytes > MAX_SEED_BYTES) return { error: source + " would take about " + bytes + " bytes of names and values as JSON (a value once per mode it is in), more than the " + MAX_SEED_BYTES + " a seed sends: split it into smaller files" };
  // A note on what a token leaves out holds only for a token in a table.
  const seeded = new Set<string>([...built.vars.keys(), ...styles.map((s) => s.name)]);
  const partly: SeedUnmapped[] = [];
  for (const n of g.partNotes) {
    if (seeded.has(n.token)) partly.push({ token: n.token, reason: n.reason });
    else if (n.orUnmapped) g.unmapped.push({ token: n.token, reason: n.reason });
  }
  // `unmapped` is the tokens in no table. An entry made by its path (a token inside a token, a name that is not one)
  // can name a token a key with '/' in it seeds: that one is in a table, so the note is a `partly` one.
  const unmapped: SeedUnmapped[] = [];
  for (const u of g.unmapped) (seeded.has(u.token) ? partly : unmapped).push(u);
  if (!ops.length) {
    const first = g.unmapped.slice(0, 3).map((u) => "'" + u.token + "': " + u.reason).join("; ");
    return { error: "no token in " + source + " could be seeded" + (first ? " (" + first + (g.unmapped.length > 3 ? "; and " + (g.unmapped.length - 3) + " more" : "") + ")" : " (it holds no tokens)") };
  }
  return { ops, unmapped, partly };
}

// ---------------------------------------------------------------- tokens.dtcg.json

/** The tables a DTCG token tree makes. Its tokens go into `collection`; tokens with different modes go into one
 *  collection per set of modes ("<collection> (<mode> / <mode>)", numbered on a clash), the default mode first, and
 *  the ones with no modes into the one-mode one. */
export function seedFromDtcg(doc: unknown, opts: { collection?: string | undefined; source?: string | undefined } = {}): SeedOutcome {
  const source = opts.source || "the token file";
  if (!isObj(doc)) return { error: source + " is not a DTCG token tree (a JSON object of groups and tokens); seedTokens reads " + SEED_FORMATS };
  if (isResolverDoc(doc)) return { error: source + " is a DTCG resolver; read it with seedFromResolver" };
  const base = opts.collection || DEFAULT_SEED_COLLECTION;
  const g = new Gather();
  try {
    for (const [n, t] of flatten(doc, g)) g.raw.set(n, t);
  } catch (e) {
    if (e instanceof TooManyTokens) return { error: tooManyTokens(source, "in the file") };
    throw e;
  }
  // The modes each token has, and the groups they make (a Map keyed by the mode list: names are free text). A group's
  // modes are in its default-first order: the plugin makes the first mode the collection's default.
  //   how sure: 2 the token's figma.com defaultMode (design-to-code writes it), 1 the one mode whose value is the
  //   $value, 0 neither (the key order). A group takes the order of its first token that is surest.
  const groups = new Map<string, { modes: string[]; sure: number; name: string; coll: Coll | null }>();
  const keyOf = (modes: readonly string[]): string => JSON.stringify(modes.slice().sort());
  const plan: Array<{ t: RawToken; key: string; modesV: Obj | null; modeOpacity: unknown; opacity: unknown }> = [];
  for (const t of g.raw.values()) {
    const modesV = t.ext ? own(t.ext, "modes") : undefined;
    const modeOpacity = t.ext ? own(t.ext, "modeOpacity") : undefined;
    const opacity = t.ext ? own(t.ext, "opacity") : undefined;
    const modes = isObj(modesV) ? Object.keys(modesV) : [];
    if (modes.some((m) => !m.trim())) { g.unmapped.push({ token: t.name, reason: "a mode with an empty name" }); continue; }
    if (modes.length < 2 || !isObj(modesV)) {
      const key = keyOf([]);
      if (!groups.has(key)) groups.set(key, { modes: [], sure: 2, name: base, coll: null });
      plan.push({ t, key, modesV: isObj(modesV) && modes.length === 1 ? modesV : null, modeOpacity, opacity });
      continue;
    }
    const declared = t.ext ? own(t.ext, "defaultMode") : undefined;
    const matching = modes.filter((m) => sameJson(own(modesV, m), t.value));
    const [dflt, sure] = typeof declared === "string" && modes.indexOf(declared) >= 0 ? [declared, 2] : matching.length === 1 && matching[0] !== undefined ? [matching[0], 1] : [modes[0] ?? "", 0];
    const ordered = [dflt, ...modes.filter((m) => m !== dflt)];
    const key = keyOf(modes);
    const grp = groups.get(key);
    if (!grp) groups.set(key, { modes: ordered, sure, name: "", coll: null });
    else if (sure > grp.sure) { grp.modes = ordered; grp.sure = sure; }
    plan.push({ t, key, modesV, modeOpacity, opacity });
  }
  // Each group's collection name, unique in this seed (the plugin takes one table per collection): mode names may hold
  // " / ", so two sets of modes can join alike; a clash takes a number.
  const several = groups.size > 1;
  const used = new Set<string>();
  const plain = groups.get(keyOf([]));
  if (plain) used.add(plain.name);
  for (const grp of groups.values()) {
    if (grp === plain) continue;
    const want = several ? base + " (" + grp.modes.join(" / ") + ")" : base;
    let name = want;
    for (let n = 2; used.has(name); n++) name = want + " " + n;
    used.add(name);
    grp.name = name;
  }
  const collOf = (key: string): (() => Coll) => () => {
    const grp = groups.get(key);
    if (!grp) throw new Error("token-seed: no group " + key);
    if (!grp.coll) grp.coll = g.coll(grp.name, grp.modes);
    return grp.coll;
  };
  for (const p of plan) {
    const grp = groups.get(p.key);
    if (!grp) continue;
    const { modesV, modeOpacity, opacity } = p;
    const opacityIn = (m: string): unknown => (isObj(modeOpacity) ? own(modeOpacity, m) : opacity);
    // No modes: the token's $value. One mode (design-to-code writes none for a one-mode collection, only the $value; a
    // hand-written file may): read as a mode is, its value (and, for a colour variable, its modeOpacity), and a $value
    // or an opacity that differs is said. Its name is left to Figma (a one-mode table names no mode).
    const only = modesV && !grp.modes.length ? Object.keys(modesV)[0] : undefined;
    if (only !== undefined && modesV) {
      const value = own(modesV, only), modeOp = opacityIn(only);
      if (!sameJson(value, p.t.value)) g.part(p.t.name, "its $value differs from its one mode '" + only + "'; the mode's value was seeded");
      // Only a colour that is not an alias takes an opacity into its cell (cellOf); a style takes none (add says so).
      else if (!sameJson(modeOp, opacity) && g.typeOf(p.t.name) === "color" && aliasName(value) === null && isNum(modeOp)) g.part(p.t.name, "the opacity of its one mode '" + only + "' differs from its own; the mode's opacity was seeded");
    }
    const values: ModeValue[] = !grp.modes.length
      ? [only !== undefined && modesV ? { value: own(modesV, only), opacity: opacityIn(only) } : { value: p.t.value, opacity }]
      : grp.modes.map((m) => ({ value: modesV ? own(modesV, m) : undefined, opacity: opacityIn(m), mode: m }));
    g.add(p.t, collOf(p.key), values);
  }
  // Composite overrides an extended collection layers on a token are not seeded: say so, once per token.
  for (const t of g.raw.values()) if (t.ext && own(t.ext, "extensionOverrides") !== undefined) g.part(t.name, "its extended-collection overrides are not seeded (the base value is)");
  // Tables in first-seen order of their groups, so a one-mode collection made first stays first.
  return finish(g, source);
}

// ---------------------------------------------------------------- tokens.resolver.json

/** Why a `$ref` of a resolver is not read, or null: a URL, an absolute path, a pointer into the resolver, a fragment. */
export function refProblem(ref: unknown): string | null {
  if (typeof ref !== "string" || !ref.trim()) return "a $ref must be a file path (a non-empty string)";
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return "'" + ref + "' is a URL or a drive path; a $ref is a file next to the resolver";
  if (ref.startsWith("/") || ref.startsWith("\\")) return "'" + ref + "' is an absolute path; a $ref is relative to the resolver";
  if (ref.startsWith("#")) return "'" + ref + "' points into the resolver; give a set's tokens as a file, or inline";
  if (ref.indexOf("#") >= 0) return "'" + ref + "' has a #fragment, which is not read; point at the whole file";
  return null;
}

interface ResolverSetDef { name: string; collection: string; key: string | null; sources: unknown[] }
interface ResolverModDef { name: string; collection: string | null; key: string | null; contexts: Array<[string, unknown[]]>; dflt: string | null }
/** A resolver's sets and modifiers in resolution order, or the problem with it. */
function resolverParts(doc: Obj): { sets: ResolverSetDef[]; mods: ResolverModDef[] } | { error: string } {
  const setsV = own(doc, "sets"), modsV = own(doc, "modifiers"), orderV = own(doc, "resolutionOrder");
  const sets: ResolverSetDef[] = [], mods: ResolverModDef[] = [];
  const extCollection = (o: Obj): string | null | undefined => {
    const f = figmaExt(o);
    if (!f || !hasOwn(f, "collection")) return undefined;
    const c = own(f, "collection");
    return typeof c === "string" && c.trim() ? c : null;
  };
  const extKey = (o: Obj): string | null => { const f = figmaExt(o), k = f ? own(f, "collectionKey") : undefined; return typeof k === "string" && k ? k : null; };
  const asSet = (name: string, o: unknown): string | null => {
    if (!isObj(o)) return "set '" + name + "' is not an object";
    const src = own(o, "sources");
    if (!Array.isArray(src)) return "set '" + name + "' has no `sources` list";
    sets.push({ name, collection: extCollection(o) || name, key: extKey(o), sources: src });
    return null;
  };
  const asMod = (name: string, o: unknown): string | null => {
    if (!isObj(o)) return "modifier '" + name + "' is not an object";
    const ctx = own(o, "contexts");
    if (!isObj(ctx)) return "modifier '" + name + "' has no `contexts`";
    const contexts: Array<[string, unknown[]]> = [];
    for (const [k, v] of Object.entries(ctx)) {
      if (!Array.isArray(v)) return "modifier '" + name + "' context '" + k + "' is not a list of sources";
      contexts.push([k, v]);
    }
    const f = figmaExt(o);
    const d = own(o, "default");
    const dm = f ? own(f, "defaultMode") : undefined;
    const ec = extCollection(o);
    mods.push({ name, collection: ec === undefined ? null : ec === null ? name : ec, key: extKey(o), contexts, dflt: typeof d === "string" ? d : typeof dm === "string" ? dm : null });
    return null;
  };
  const unptr = (s: string): string => s.replace(/~1/g, "/").replace(/~0/g, "~");
  if (Array.isArray(orderV)) {
    for (const [i, item] of orderV.entries()) {
      if (!isObj(item)) return { error: "resolutionOrder[" + i + "] is not an object" };
      const ref = own(item, "$ref");
      if (typeof ref === "string") {
        const m = /^#\/(sets|modifiers)\/(.+)$/.exec(ref);
        if (!m || !m[2]) return { error: "resolutionOrder[" + i + "]: '" + ref + "' is not a #/sets/<name> or #/modifiers/<name> pointer" };
        const name = unptr(m[2]);
        const pool = m[1] === "sets" ? setsV : modsV;
        if (!isObj(pool) || !hasOwn(pool, name)) return { error: "resolutionOrder[" + i + "]: '" + ref + "' names nothing in the resolver" };
        const bad = m[1] === "sets" ? asSet(name, own(pool, name)) : asMod(name, own(pool, name));
        if (bad) return { error: bad };
        continue;
      }
      // An inline set or modifier (Resolver Module 2025.10: {type, name, …}).
      const type = own(item, "type"), name = own(item, "name");
      const label = typeof name === "string" && name ? name : "resolutionOrder[" + i + "]";
      const bad = type === "set" ? asSet(label, item) : type === "modifier" ? asMod(label, item) : "resolutionOrder[" + i + "] is neither a $ref nor an inline set or modifier";
      if (bad) return { error: bad };
    }
  } else {
    if (isObj(setsV)) for (const [k, v] of Object.entries(setsV)) { const bad = asSet(k, v); if (bad) return { error: bad }; }
    if (isObj(modsV)) for (const [k, v] of Object.entries(modsV)) { const bad = asMod(k, v); if (bad) return { error: bad }; }
  }
  // Two collections of one name (design-to-code writes each one's collectionKey) stay two: Figma's create tables go by
  // name, so each is called by its set's name, "<name> (<key>)", and a modifier follows the set that has its key.
  const shared = sets.filter((s) => s.key !== null && sets.some((o) => o.collection === s.collection && o.key !== null && o.key !== s.key));
  const renamed = shared.map((s) => ({ was: s.collection, key: s.key, now: s.name }));
  for (const s of shared) s.collection = s.name;
  for (const m of mods) { const r = m.key === null ? undefined : renamed.find((x) => x.was === m.collection && x.key === m.key); if (r) m.collection = r.now; }
  return { sets, mods };
}

/** Every file a resolver's sets and modifiers `$ref` (each once, as written), or the first one that is not read. */
export function resolverRefs(doc: unknown): { refs: string[] } | { error: string } {
  if (!isObj(doc)) return { error: "a resolver must be a JSON object" };
  const parts = resolverParts(doc);
  if ("error" in parts) return parts;
  const refs: string[] = [];
  const add = (src: readonly unknown[], where: string): string | null => {
    for (const s of src) {
      if (!isObj(s) || !hasOwn(s, "$ref")) continue; // inline tokens
      const ref = own(s, "$ref");
      const bad = refProblem(ref);
      if (bad) return where + ": " + bad;
      if (typeof ref === "string" && refs.indexOf(ref) < 0) refs.push(ref);
    }
    return null;
  };
  for (const s of parts.sets) { const bad = add(s.sources, "set '" + s.name + "'"); if (bad) return { error: bad }; }
  for (const m of parts.mods) for (const [k, src] of m.contexts) { const bad = add(src, "modifier '" + m.name + "' context '" + k + "'"); if (bad) return { error: bad }; }
  return { refs };
}

/**
 * The tables a DTCG resolver makes: a collection per set (by its figma.com collection, else its name), its modes from
 * the modifier of that collection (by its figma.com collection, its name, or the one set its tokens belong to), the
 * default mode first. `files` holds each `$ref`'s parsed content, by the ref as written (resolverRefs lists them).
 */
export function seedFromResolver(doc: unknown, files: ReadonlyMap<string, unknown>, opts: { source?: string | undefined } = {}): SeedOutcome {
  const source = opts.source || "the resolver";
  if (!isObj(doc)) return { error: source + " is not a DTCG resolver" };
  const parts = resolverParts(doc);
  if ("error" in parts) return { error: source + ": " + parts.error };
  // Bounded before anything is built: the collections (one op each), then the tokens met (phase 1) and the values read.
  const collections = new Set(parts.sets.map((s) => s.collection)).size;
  if (collections > MAX_SEED_COLLECTIONS) return { error: source + " makes " + collections + " collections; a seed makes at most " + MAX_SEED_COLLECTIONS + " (each is a createVariables op, and a figma_write batch takes at most " + MAX_SEED_COLLECTIONS + " ops): seed it from several resolvers" };
  // Phase 1, the walk (once): every file's tokens, and what the walk and the resolver's shape say about them. Every
  // token met counts (g.met, over every set and context): past MAX_SEED_TOKENS the walk stops and the seed is refused.
  const g = new Gather();
  /** The tokens of a list of sources, later sources over earlier ones. */
  const tokensOf = (src: readonly unknown[]): Map<string, RawToken> => {
    const out = new Map<string, RawToken>();
    for (const s of src) {
      const tree = isObj(s) && hasOwn(s, "$ref") ? files.get(String(own(s, "$ref"))) : s;
      // Which value is read is settled later (a later source, another set, a modifier's modes), so the note never
      // says which one: only that the name had two paths and one value is read for it.
      for (const [n, t] of flatten(tree, g, (n) => g.part(n, "two paths make this name once joined with '/' in one source; one value is read for it"))) out.set(n, t);
    }
    return out;
  };
  interface Build { name: string; base: Map<string, RawToken>; mod: { name: string; modes: string[]; ctx: Map<string, Map<string, RawToken>> } | null }
  const colls = new Map<string, Build>();
  /** The collection whose set gives a name. */
  const owner = new Map<string, Build>();
  const readFiles = (): void => {
    // Phase 2, the sets: one collection each (two sets of one collection are one). A name a set gives is that set's
    // collection's (the first set's, whole — its type and its value — when two sets give it; the later one is said).
    for (const s of parts.sets) {
      let b = colls.get(s.collection);
      if (!b) { b = { name: s.collection, base: new Map(), mod: null }; colls.set(s.collection, b); }
      for (const [n, t] of tokensOf(s.sources)) {
        const was = owner.get(n);
        if (was) { g.part(n, "set '" + s.name + "' has it too; it is seeded once, " + (was === b ? "from the first set" : "in collection '" + was.name + "'")); continue; }
        owner.set(n, b);
        b.base.set(n, t);
        g.raw.set(n, t);
      }
    }
    // Phase 3, the modifiers: the modes of one collection each.
    for (const m of parts.mods) {
      const ctx = new Map<string, Map<string, RawToken>>();
      for (const [k, src] of m.contexts) ctx.set(k, tokensOf(src));
      const names = new Set<string>();
      for (const t of ctx.values()) for (const n of t.keys()) names.add(n);
      // A token a set has too is still seeded (its set's value): the note is then a `partly` one.
      const unmapAll = (reason: string): void => { for (const n of names) g.part(n, reason, true); };
      let b: Build | undefined;
      if (m.collection !== null) {
        b = colls.get(m.collection);
        if (!b) { unmapAll("modifier '" + m.name + "' overrides collection '" + m.collection + "', which no set makes (an extended collection's overrides are not seeded)"); continue; }
      } else {
        b = colls.get(m.name);
        if (!b) {
          const owners = new Set<Build>();
          for (const n of names) { const o = owner.get(n); if (o) owners.add(o); }
          if (owners.size !== 1) { unmapAll(owners.size ? "modifier '" + m.name + "' changes tokens of several collections; a collection has one set of modes" : "modifier '" + m.name + "' changes tokens no set has"); continue; }
          b = [...owners][0];
        }
      }
      if (!b) continue;
      if (b.mod) { unmapAll("modifier '" + m.name + "' is a second set of modes for collection '" + b.name + "' (it has '" + b.mod.name + "')"); continue; }
      const keys = m.contexts.map(([k]) => k);
      if (keys.some((k) => !k.trim())) { unmapAll("modifier '" + m.name + "' has a context with an empty name"); continue; }
      const dflt = m.dflt !== null && keys.indexOf(m.dflt) >= 0 ? m.dflt : keys[0];
      if (dflt === undefined) { unmapAll("modifier '" + m.name + "' has no context"); continue; }
      b.mod = { name: m.name, modes: [dflt, ...keys.filter((k) => k !== dflt)], ctx };
    }
  };
  try { readFiles(); } catch (e) {
    if (e instanceof TooManyTokens) return { error: tooManyTokens(source, "across its sets and contexts") };
    throw e;
  }
  // Phase 4, who seeds a name only modifiers give: the first collection (in the sets' order) whose modifier gives it.
  // It is seeded there or not at all, typed by that modifier's default context (never by whichever context the files
  // list first); another collection's modifier value for it is said.
  const first = new Map<string, Build>();
  for (const b of colls.values()) if (b.mod) {
    for (const t of b.mod.ctx.values()) for (const n of t.keys()) if (!owner.has(n) && !first.has(n)) first.set(n, b);
  }
  for (const [n, b] of first) {
    const tok = b.mod ? b.mod.ctx.get(b.mod.modes[0] ?? "")?.get(n) : undefined;
    if (tok) g.raw.set(n, tok);
    else g.known.add(n);
  }
  // What the build reads: a value per mode of each name a collection seeds.
  let cost = 0;
  for (const b of colls.values()) {
    if (!b.mod) { cost += b.base.size; continue; }
    const names = new Set<string>(b.base.keys());
    for (const t of b.mod.ctx.values()) for (const n of t.keys()) names.add(n);
    cost += names.size * Math.max(1, b.mod.modes.length);
  }
  if (cost > MAX_SEED_WORK) return { error: source + " would read " + cost + " values in one build (each name once per mode of its collection), more than the " + MAX_SEED_WORK + " a seed reads: split it into smaller files" };
  // Phase 5, the build (once): each collection's rows, a value per mode — the mode's context, else the set's value.
  // A collection's table is made only once a row of it is (Gather.add), and a row claims its name only once it
  // survives the checks (finish: add, settle, styleOf).
  const kindOf = (t: string): string => VARIABLE_TYPE.get(t) ?? t;
  for (const b of colls.values()) {
    let made: Coll | null = null;
    const coll = (): Coll => (made ??= g.coll(b.name, b.mod ? b.mod.modes : []));
    if (!b.mod) {
      for (const t of b.base.values()) g.add(t, coll, [{ value: t.value, opacity: t.ext ? own(t.ext, "opacity") : undefined }]);
      continue;
    }
    const mod = b.mod;
    const dflt = mod.modes[0] ?? "";
    const names = new Set<string>(b.base.keys());
    for (const t of mod.ctx.values()) for (const n of t.keys()) names.add(n);
    for (const n of names) {
      const o = owner.get(n);
      if (o && o !== b) { g.part(n, "modifier '" + mod.name + "' sets it too; it is seeded from collection '" + o.name + "'"); continue; }
      const f = o ? undefined : first.get(n);
      if (f && f !== b) { g.part(n, "modifier '" + mod.name + "' gives it too; only the first collection whose modifier gives it, '" + f.name + "', is read", true); continue; }
      const set = b.base.get(n);
      const at = (m: string): RawToken | undefined => mod.ctx.get(m)?.get(n) ?? set ?? mod.ctx.get(dflt)?.get(n);
      const firstTok = at(dflt);
      if (!firstTok) { g.unmapped.push({ token: n, reason: "no value in the default mode '" + dflt + "' of modifier '" + mod.name + "'" }); continue; }
      // Typed by its set's token, else by the default context's (g.raw holds that one).
      const typed: RawToken = set ?? firstTok;
      // Every context that gives a $type of its own gives one that makes the same kind of variable (or style).
      const type = g.typeOf(n);
      const clash = type === null ? undefined : mod.modes.find((m) => { const t = at(m); const tt = t ? tokenType(t) : null; return tt !== null && kindOf(tt) !== kindOf(type); });
      const clashTok = clash === undefined ? undefined : at(clash);
      if (clash !== undefined && clashTok && type !== null) {
        g.unmapped.push({ token: n, reason: "modifier '" + mod.name + "' gives it $type '" + String(tokenType(clashTok)) + "' in context '" + clash + "', and " + (set ? "its set" : "the default context '" + dflt + "'") + " makes it a " + type + " token" });
        continue;
      }
      g.add(typed, coll, mod.modes.map((m) => { const t = at(m) ?? firstTok; return { value: t.value, opacity: t.ext ? own(t.ext, "opacity") : undefined, mode: m }; }));
    }
  }
  return finish(g, source);
}

// ---------------------------------------------------------------- tokens.css

/** How a note names a set of modes. */
const axisLabel = (axis: string): string => (axis === THEME_AXIS ? "the theme selectors ([data-theme], a class, prefers-color-scheme)" : "[" + axis + "]");

/**
 * The tables a CSS file of custom properties makes (css-tokens.ts reads it). A name is the property's without its `--`
 * (CSS has no groups: a `\/` in a name is a `/`). The base values (:root, html, @theme) of the tokens no theme selector
 * changes go into `collection` (one mode); the tokens a set of modes changes (the theme's, or another attribute's) go
 * into a collection of their own whose first mode is the base (`Default`, or the mode a selector list names with
 * :root), each mode a token is not set in taking its base value, as the cascade does. A set of modes' collection is
 * named by it ("<collection> (theme)", "<collection> (density)"), so a mode added later lands in the same one. A theme
 * selector not on :root or html (`.dark`) is read as if on the root element. Everything the file sets that is not
 * seeded, or is seeded in part, is listed with why.
 */
export function seedFromCss(text: string, opts: { collection?: string | undefined; source?: string | undefined } = {}): SeedOutcome {
  const source = opts.source || "the CSS file";
  const parsed = cssDeclarations(text);
  if ("error" in parsed) return { error: source + " cannot be read as CSS: " + parsed.error };
  const { rootNames } = parsed.read;
  // Our own file's Figma styles (a text style's `--text-…-font-size`, a `--shadow-…`) are no variables: seeded, each
  // would come back as one. They are left out wherever the file says them, but only what is surely one (css-styles.ts):
  // a line between their two comments that the command could have written, when there are no more of those than it
  // wrote. Any other line there may be the project's own, so it is seeded, and said. A line of the project's put in the
  // place of a style's cannot be told from one: every name left out is in the report, not only the first few.
  const styleNames = new Set<string>(), unsure = new Map<string, string>();
  // the lines as cssDeclarations counts them
  const lined = text.replace(/\r\n?|\f/g, "\n");
  let line = 1, counted = 0, next = 0;
  const lineOf = (i: number): number => { for (; counted < i; counted++) if (lined.charAt(counted) === "\n") line++; return line; };
  // (the parts and the declarations are both in file order, so each is gone through once)
  for (const part of cssStylesParts(lined)) {
    const from = lineOf(part.start), to = part.lines === null && part.end === lined.length ? Infinity : lineOf(part.end);
    const inside: CssDecl[] = [];
    for (; next < parsed.read.decls.length; next++) {
      const d = parsed.read.decls[next];
      if (!d || d.line >= to) break;
      if (d.line > from && d.target?.root === true) inside.push(d);
    }
    const like = inside.filter((d) => isCssStyleLine(d.name, d.value)), names = new Set(like.map((d) => d.name));
    if (part.lines !== null && names.size <= part.lines) {
      for (const n of names) styleNames.add(n);
      for (const d of inside) if (!names.has(d.name)) unsure.set(d.name, "it stands among the Figma styles, but is no line the tokens command writes for one: seeded as a variable");
    } else for (const n of names) unsure.set(n, part.lines === null ? "it may be a value of a Figma style, not a variable: the comment that ends the Figma styles is gone, so it cannot be told. Seeded; regenerate the file to leave the styles out"
      : "it may be a value of a Figma style, not a variable: " + names.size + " lines there look like one and the file's own comment counts " + part.lines + ", so which were added cannot be told. Seeded; move the added ones below that comment to leave the styles out");
  }
  for (const n of styleNames) unsure.delete(n);
  const decls = parsed.read.decls.filter((d) => !styleNames.has(d.name));
  // Our own tokens.css / theme.css says values again for a section in another mode, under @scope, `:where(…)` or `:is(…)`
  // (see below): those are no tokens of their own, so they do not count as tokens (each is still read once, bounded below).
  const generated = text.includes(CSS_MODES_NOTE);
  const isRepeat = (skipped: string | null): boolean => /^(?:@scope\b|':where\(|':is\()/i.test(skipped ?? "");
  let tokenDecls = decls.length;
  if (generated) for (const d of decls) if (isRepeat(d.skipped)) tokenDecls--;
  if (tokenDecls > MAX_SEED_TOKENS) return { error: tooManyTokens(source, "in the file") };
  // What filing the declarations takes, bounded before any is filed: each one once, and once per mode its rule sets.
  let filed = 0;
  for (const d of decls) filed += 1 + (d.target?.modes.length ?? 0);
  if (filed > MAX_SEED_WORK) return { error: source + " sets " + filed + " values (a declaration once per theme selector of its rule), more than the " + MAX_SEED_WORK + " a seed reads: split it into smaller files" };
  const base = opts.collection || DEFAULT_SEED_COLLECTION;
  const g = new Gather();
  if (styleNames.size) g.unmapped.push({ token: [...styleNames].join(", "), reason: "a value of a Figma text or effect style, not a variable (the file's own comment says so); if one of these is yours, move it below the comment that ends the Figma styles" });
  for (const [n, why] of unsure) g.part(n, why, true);
  /** One declaration, the specificity of the selector it is set under, and its bare selectors' (0: none). */
  interface At { d: CssDecl; spec: number; bareSpec: number }
  /** A base declaration; `named`: by set of modes, the specificity of the selector that named its default mode in the
   *  same list (`:root, :root.light`), which it has on an element in that mode. */
  interface RootAt extends At { named: Map<string, number> | null }
  /** The declaration the cascade picks from a list (importance, layer, specificity, place), or none. */
  const pick = (list: readonly At[]): At | undefined => {
    let best: At | undefined;
    for (const a of list) if (!best || cssWins(a.d, a.spec, best.d, best.spec)) best = a;
    return best;
  };
  /** Each value read once (a value many tokens or modes repeat is one entry). */
  const valueCache = new Map<string, CssValue>();
  const valueOf = (raw: string): CssValue => {
    let v = valueCache.get(raw);
    if (v === undefined) { v = cssTokenValue(raw); valueCache.set(raw, v); }
    return v;
  };
  /** Two declarations that seed the same (`1.0` and `1`, `#fff` and `white`). */
  /** What a value seeds, as a small id: values that seed the same cell (`1.0` and `1`, `1rem` and `16px`, `#fff`
   *  and `white`) share one. Each distinct text is measured once, so comparing two is cheap however long they are. */
  const cellIds = new Map<string, number>(), idOfRaw = new Map<string, number>();
  const cellId = (raw: string): number => {
    let id = idOfRaw.get(raw);
    if (id !== undefined) return id;
    const v = valueOf(raw);
    const key = "bad" in v ? "bad\0" + raw : "alias" in v ? "alias\0" + v.alias
      : v.type === "dimension" ? "number\0" + String(v.value.unit === "px" ? v.value.value : v.value.value * REM_PX)
      : (v.type === "number" ? "number" : v.type) + "\0" + String(v.value);
    id = cellIds.get(key);
    if (id === undefined) { id = cellIds.size; cellIds.set(key, id); }
    idOfRaw.set(raw, id);
    return id;
  };
  const sameValue = (a: At, b: At): boolean => a.d.value === b.d.value || cellId(a.d.value) === cellId(b.d.value);
  /** The base declarations as they weigh on an element in set `axis`'s default mode named with :root. */
  const asNamed = (root: readonly RootAt[], axis: string): At[] => root.map((a) => ({ d: a.d, spec: Math.max(a.spec, a.named?.get(axis) ?? 0), bareSpec: 0 }));
  /** Every declaration of one name, by where it sets its value. */
  interface Decls { name: string; root: RootAt[]; axes: Map<string, Map<string, At[]>>; skipped: CssDecl[] }
  const byName = new Map<string, Decls>();
  /** Each set of modes' modes, in the order the file first sets them. */
  const axisModes = new Map<string, string[]>();
  for (const d of decls) {
    let n = byName.get(d.name);
    if (!n) { n = { name: d.name, root: [], axes: new Map(), skipped: [] }; byName.set(d.name, n); }
    if (d.target === null) { n.skipped.push(d); continue; }
    let named: Map<string, number> | null = null;
    for (const { axis, mode, spec, bareSpec } of d.target.modes) {
      // `:root, [data-theme="light"]`: the base value is light's, not a change of it (with light's specificity there).
      if (d.target.root && rootNames.get(axis) === mode) { named ??= new Map(); named.set(axis, Math.max(named.get(axis) ?? 0, spec)); continue; }
      let modes = n.axes.get(axis);
      if (!modes) { modes = new Map(); n.axes.set(axis, modes); }
      const list = modes.get(mode);
      if (list) list.push({ d, spec, bareSpec }); else modes.set(mode, [{ d, spec, bareSpec }]);
      const all = axisModes.get(axis);
      if (!all) axisModes.set(axis, [mode]); else if (all.indexOf(mode) < 0) all.push(mode);
    }
    if (d.target.root) n.root.push({ d, spec: d.target.rootSpec, bareSpec: 0, named });
  }
  // Three ways our own tokens.css / theme.css says the base again, for a section in another mode, which change nothing:
  //   · an alias declared again as :root has it, since var() is resolved where it is declared;
  //   · :root's value under one set of modes, for a token another set does change;
  //   · a second name for the default mode (`:root, [data-theme="regular"]` after `:root, [data-theme="light"]`).
  // A repeat under @scope, in the `:where(…)` of a brand mode without an override, or in the `:is(…)` of the brand modes
  // that belong to a parent mode (a block of that mode's values; and in a selector list, the modes of the brands that
  // extend the list's brand: css-tokens.ts reads no mode in an `:is()`), is not read, and nothing is lost by it: its
  // value is one the token has in a block that is. So a brand's table holds its overrides alone, as before, and never
  // the values it inherits. In a file someone wrote, each is taken as it stands: there a theme that repeats a value
  // may be one still to be filled in.
  const isVar = (value: string): boolean => /^(?:var\(|color-mix\(in srgb, .*\bvar\()/i.test(value); // an alias, or one with an opacity
  const realModes = new Map<string, Set<string>>();
  if (generated) for (const n of byName.values()) {
    const base = pick(n.root);
    const isAgain = (a: At): boolean => base !== undefined && sameValue(a, base);
    const written = new Set([...n.root, ...[...n.axes.values()].flatMap((modes) => [...modes.values()].flat())].map((a) => a.d.value));
    n.skipped = n.skipped.filter((d) => !(isRepeat(d.skipped) && written.has(d.value)));
    const repeats = [...n.axes].filter(([, modes]) => [...modes.values()].every((list) => list.every(isAgain))).map(([axis]) => axis);
    if (repeats.length < n.axes.size || (base !== undefined && isVar(base.d.value))) for (const axis of repeats) n.axes.delete(axis);
    for (const [axis, modes] of n.axes) for (const [mode, list] of modes) {
      if (list.every((a) => a.d.target?.root === true && isAgain(a))) continue;
      const real = realModes.get(axis) ?? new Set<string>();
      realModes.set(axis, real.add(mode));
    }
  }
  if (generated) for (const [axis, all] of axisModes) {
    const real = all.filter((m) => realModes.get(axis)?.has(m));
    if (real.length) axisModes.set(axis, real); else axisModes.delete(axis);
    for (const n of byName.values()) {
      const modes = n.axes.get(axis);
      if (!modes) continue;
      for (const m of [...modes.keys()]) if (!real.includes(m)) modes.delete(m);
      if (!modes.size) n.axes.delete(axis);
    }
  }
  /** The set of modes each name is seeded in (the first that changes it), or none. */
  const axisOf = new Map<string, string>();
  for (const n of byName.values()) {
    const [first, ...others] = [...n.axes.keys()];
    if (first === undefined) continue;
    axisOf.set(n.name, first);
    for (const o of others) g.part(n.name, "it is also set under " + axisLabel(o) + " (" + [...(n.axes.get(o)?.keys() ?? [])].map((m) => "'" + m + "'").join(", ") + "); a token has one set of modes, and its first, " + axisLabel(first) + ", is seeded", true);
  }
  // A default mode named with :root (`:root, :root.light { … }`) can change a token by its specificity alone. Such a
  // token no theme selector sets is in that set of modes (its other modes take the plain :root value); when the set has
  // no other mode, the base is that default mode's value. Only the sets each token's own lists name are weighed, and
  // that work is bounded with the rest.
  /** The set of modes whose named default seeds a base-only token's value (no other mode in it). */
  const baseNamed = new Map<string, string>();
  let weighed = 0;
  for (const n of byName.values()) {
    const axes = new Set<string>();
    for (const a of n.root) if (a.named) for (const ax of a.named.keys()) axes.add(ax);
    if (!axes.size) continue;
    weighed += n.root.length * axes.size;
    if (weighed > MAX_SEED_WORK) return { error: source + " would weigh more than " + MAX_SEED_WORK + " declarations against the default modes its :root selector lists name: split it into smaller files" };
    const plain = pick(n.root);
    // In the order the file names the default modes, not this token's lists' order: a reseed keeps it where it was.
    const changed = [...rootNames.keys()].filter((ax) => axes.has(ax)).filter((ax) => { const there = pick(asNamed(n.root, ax)); return there !== undefined && plain !== undefined && !sameValue(there, plain); });
    const own = axisOf.get(n.name);
    const chosen = own ?? changed.find((ax) => axisModes.has(ax)) ?? changed[0];
    if (chosen === undefined) continue;
    if (own === undefined) { if (axisModes.has(chosen)) axisOf.set(n.name, chosen); else baseNamed.set(n.name, chosen); }
    for (const ax of changed) if (ax !== chosen) g.part(n.name, "its value in the default mode '" + String(rootNames.get(ax)) + "' that :root names for " + axisLabel(ax) + " differs too; a token has one set of modes, and " + axisLabel(chosen) + " is seeded", true);
  }
  // Each set of modes' modes, the base first: named by the selector list that named it with :root, else "Default".
  const modesOf = new Map<string, string[]>();
  const rootModeOf = new Map<string, string>();
  for (const [axis, modes] of axisModes) {
    const named = rootNames.get(axis);
    if (named === undefined && ![...byName.values()].some((n) => axisOf.get(n.name) === axis && n.root.length)) { modesOf.set(axis, modes.slice()); continue; }
    // The base is "Default" whatever modes the file has, so that a collection seeded before keeps its default mode: a
    // file mode of that name is refused rather than renamed (a renamed mode would move when the file changes).
    if (named === undefined && modes.indexOf("Default") >= 0) return { error: source + " sets a mode named 'Default' under " + axisLabel(axis) + ", the name of the base (:root) mode: rename it, or name the base with a selector list (:root, " + (axis === THEME_AXIS ? "[data-theme=\"light\"]" : "[" + axis + "=\"…\"]") + ")" };
    const rootMode = named ?? "Default";
    rootModeOf.set(axis, rootMode);
    modesOf.set(axis, [rootMode, ...modes.filter((m) => m !== rootMode)]);
  }
  for (const [axis, modes] of modesOf) {
    if (modes.length > MAX_CSS_MODES) return { error: source + " gives " + axisLabel(axis) + " " + modes.length + " modes (the default counted), and a Figma collection holds at most " + MAX_CSS_MODES + " (fewer on some plans): split it into smaller files" };
  }
  // What the build reads, bounded before a value is made: a value per mode of each token a set of modes changes, one
  // for each other token.
  let cost = 0;
  for (const n of byName.values()) { const k = axisOf.get(n.name); cost += k === undefined ? 1 : Math.max(1, modesOf.get(k)?.length ?? 1); }
  if (cost > MAX_SEED_WORK) return { error: source + " would read " + cost + " values in one build (each token once per mode of its set of modes), more than the " + MAX_SEED_WORK + " a seed reads: split it into smaller files" };
  // The collections: the one-mode base, and one per set of modes, named by it ("<collection> (theme)",
  // "<collection> (density)" for [data-density]), so that adding a mode later seeds into the same collection.
  const groupKeys: Array<string | null> = [];
  for (const n of byName.values()) {
    const k = n.root.length || n.axes.size ? axisOf.get(n.name) ?? null : undefined;
    if (k !== undefined && groupKeys.indexOf(k) < 0) groupKeys.push(k);
  }
  const collName = new Map<string | null, string>();
  const used = new Set<string>([base]);
  for (const k of groupKeys) {
    if (k === null) { collName.set(k, base); continue; }
    const want = base + " (" + (k === THEME_AXIS ? "theme" : k.replace(/^data-/, "")) + ")";
    let name = want;
    for (let c = 2; used.has(name); c++) name = want + " " + c;
    used.add(name);
    collName.set(k, name);
  }
  const made = new Map<string | null, Coll>();
  const collOf = (k: string | null) => (): Coll => {
    let c = made.get(k);
    if (!c) { c = g.coll(collName.get(k) ?? base, k === null ? [] : modesOf.get(k) ?? []); made.set(k, c); }
    return c;
  };
  /** Said when a list sets more than one value: the cascade's pick is seeded. */
  const noteRepeats = (n: string, list: readonly At[], where: string): void => {
    const best = pick(list);
    if (best && list.some((a) => a.d.value !== best.d.value)) g.part(n, "it is set " + list.length + " times in " + where + " with different values; the one the cascade picks (line " + best.d.line + ") is seeded");
  };
  const NAME_BAD = /[.{}]/;
  /** A value's kind for the check that every mode holds the same one (a px value and a bare number are both numbers). */
  const kindOf = (t: string): string => (t === "dimension" ? "number" : t);
  const plan: Array<{ t: RawToken; k: string | null; values: ModeValue[] }> = [];
  for (const n of byName.values()) {
    for (const where of new Set(n.skipped.map((d) => d.skipped ?? "?"))) g.part(n.name, "it is set under " + where + ", which is not read (:root, html, @theme and the theme selectors are)", true);
    if (!n.root.length && !n.axes.size) { g.known.add(n.name); continue; }
    if (!n.name.trim()) { g.unmapped.push({ token: n.name, reason: "a token needs a name ('--' alone)" }); continue; }
    if (NAME_BAD.test(n.name)) { g.unmapped.push({ token: n.name, reason: "a name with '.', '{' or '}' (no alias could name it, and Figma refuses it)" }); g.known.add(n.name); continue; }
    const k = axisOf.get(n.name) ?? null;
    const rootMode = k === null ? undefined : rootModeOf.get(k);
    const own = (m: string): At[] => n.axes.get(k ?? "")?.get(m) ?? [];
    // Each mode's value is what the cascade gives on an element in that mode: the base's declarations and the mode's.
    const modes = k === null ? [null] : modesOf.get(k) ?? [];
    if (k === null || rootMode === undefined) { const ax = baseNamed.get(n.name); noteRepeats(n.name, ax === undefined ? n.root : asNamed(n.root, ax), ":root"); }
    // The base's pick, once (on an element in the default mode a base declaration has the specificity its list
    // gives that mode).
    const rootBest = pick(n.root);
    const perMode = modes.map((m) => {
      if (m === null) { const ax = baseNamed.get(n.name); return { mode: null, at: ax === undefined ? rootBest : pick(asNamed(n.root, ax)) }; }
      const mine = own(m);
      const shown = m;
      let rootWin = rootBest;
      if (m === rootMode && k !== null) {
        const asMode = asNamed(n.root, k);
        noteRepeats(n.name, [...asMode, ...mine], "its default mode '" + shown + "'");
        rootWin = pick(asMode);
      } else noteRepeats(n.name, mine, "mode '" + shown + "'");
      const mineBest = pick(mine);
      const at = pick([...(rootWin ? [rootWin] : []), ...(mineBest ? [mineBest] : [])]);
      // A bare `.dark` is read as on the root element, where the base's declaration wins here; on an element inside
      // the root, the mode's own declaration is that element's, and wins.
      // An element inside the root with the mode's class: only the bare selectors match it, at their own specificity.
      const bareBest = pick(mine.filter((a) => a.bareSpec > 0).map((a) => ({ ...a, spec: a.bareSpec })));
      if (at !== undefined && at === rootWin && bareBest && !sameValue(bareBest, at)) g.part(n.name, "in mode '" + shown + "': on the root element its base value (line " + at.d.line + ") wins and is seeded; where the mode's selector is on an element inside the root, that element takes its own (line " + bareBest.d.line + ")");
      return { mode: shown, at };
    });
    const missing = perMode.find((p) => p.at === undefined);
    if (missing) {
      g.unmapped.push({ token: n.name, reason: "it has no value in mode '" + String(missing.mode) + "': it is not set in :root, only under " + axisLabel(k ?? "") + " (" + [...(n.axes.get(k ?? "")?.keys() ?? [])].map((m) => "'" + m + "'").join(", ") + ")" });
      g.known.add(n.name);
      continue;
    }
    const values: ModeValue[] = [];
    const types: Array<{ type: string; mode: string | null }> = [];
    let bad: string | null = null;
    for (const p of perMode) {
      const v = valueOf(p.at?.d.value ?? "");
      const at = p.mode !== null && modes.length > 1 ? "in mode '" + p.mode + "': " : "";
      if ("bad" in v) { bad = at + v.bad; break; }
      const mode = p.mode !== null ? { mode: p.mode } : {};
      if ("alias" in v) {
        if (NAME_BAD.test(v.alias) || !v.alias.trim()) { bad = at + "its var() names '--" + v.alias + "', which is not seeded (a name with '.', '{' or '}')"; break; }
        values.push({ value: "{" + v.alias + "}", opacity: undefined, ...mode });
      } else {
        if (v.type === "string" && typeof v.value === "string" && ALIAS_RE.test(v.value.trim())) { bad = at + "a string that reads as a {reference}: " + cssExcerpt(v.value); break; }
        types.push({ type: v.type, mode: p.mode });
        values.push({ value: v.value, opacity: undefined, ...mode });
      }
      if (v.note !== undefined) g.part(n.name, at + v.note);
    }
    // Every mode holds one kind of value: a string in one mode and a colour in another is not one variable.
    const firstType = types[0];
    const other = firstType ? types.find((x) => kindOf(x.type) !== kindOf(firstType.type)) : undefined;
    if (bad === null && firstType && other) bad = "its modes hold different kinds of value: '" + String(firstType.mode) + "' a " + firstType.type + ", '" + String(other.mode) + "' a " + other.type;
    if (bad !== null) { g.unmapped.push({ token: n.name, reason: bad }); g.known.add(n.name); continue; }
    const type = !firstType ? null : types.some((x) => x.type === "dimension") ? "dimension" : firstType.type;
    const first = values[0];
    const t: RawToken = { name: n.name, type, value: first ? first.value : undefined, ext: null };
    g.raw.set(n.name, t);
    plan.push({ t, k, values });
  }
  // A token that is only aliases round a loop (in its first mode) is said as a loop (Gather.add would say it has no
  // type). One walk over the alias graph: each name is visited once, and a loop's note names at most 10 of it.
  const loopOf = new Map<string, string | null>();
  for (const p of plan) {
    if (p.t.type !== null || loopOf.has(p.t.name)) continue;
    const path: string[] = [];
    const onPath = new Map<string, number>();
    let cur: string | null = p.t.name;
    while (cur !== null && !loopOf.has(cur) && !onPath.has(cur)) {
      onPath.set(cur, path.length);
      path.push(cur);
      const tok = g.raw.get(cur);
      cur = tok && tok.type === null ? aliasName(tok.value) : null;
    }
    // The names before the loop (or before a name already known to be in one) alias a token that is not seeded.
    let lead = path.length;
    if (cur !== null && onPath.has(cur)) {
      lead = onPath.get(cur) ?? 0;
      const ring = path.slice(lead);
      const verdict = loopNote(ring);
      for (const x of ring) loopOf.set(x, verdict);
    }
    const intoLoop = cur !== null && loopOf.get(cur) !== null && loopOf.get(cur) !== undefined;
    for (let i = 0; i < lead; i++) {
      const x = path[i] ?? "", next = path[i + 1] ?? cur ?? "";
      loopOf.set(x, intoLoop ? "its alias {" + next.split("/").join(".") + "} names a token that is not seeded" : null);
    }
  }
  for (const p of plan) {
    const loop = loopOf.get(p.t.name);
    if (loop) { g.unmapped.push({ token: p.t.name, reason: loop }); continue; }
    g.add(p.t, collOf(p.k), p.values);
  }
  return finish(g, source);
}

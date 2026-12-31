// tokens.ts — turn the extractor's variable dump into design tokens.
//
// Consumes the `designSystem` shape from figma-plugin/code.js buildDesignSystem()/dumpVariables():
//   { colorProfile?, collections:[{name,modes:[modeName],default,theming}],
//     variables:[{ name:"color/primary", type:"COLOR"|"FLOAT"|"STRING"|"BOOLEAN",
//                  collection, values:{ modeName: "#2563eb" | 123 | {aliasOf:"blue/600"}
//                                               | {composed:{color, opacity}} }, ... }] }
//
// Emits:
//   toDTCG(ds[, warnings, opts]) -> W3C DTCG JSON in the STABLE 2025.10 format (references PRESERVED
//                             as "{group.token}"; structured color {colorSpace,components,alpha?,
//                             hex(6-digit)}; length FLOATs as $type "dimension" {value,unit:"px"},
//                             unitless ones as "number"; every leaf carries a valid $type).
//                             Not emitted: composite types (typography/shadow/…): Figma's text and effect
//                             styles are in tokens.css, theme.css and the native files only. Modes ride in
//                             $extensions["figma.com"].modes here AND in the resolver below.
//   toResolver(ds[, warnings, opts]) -> { resolver, files }: a DTCG **Resolver Module** 2025.10
//                             document (the spec-blessed portable theming mechanism) plus the token
//                             files it $refs. Each multi-mode collection becomes a modifier whose
//                             contexts are its mode names; base sets carry default-mode values and a
//                             context carries ONLY what differs (same dedup as toCSS).
//   toCSS(ds[, opts])      -> :root + one block per (collection, mode): [data-theme="mode"], or
//                             [data-theme-<collection>="mode"] when collections share the mode name
//                             (see planModeScopes) — custom properties, zero-dependency. The attribute works on
//                             any element: aliases follow the section they are used in, and a brand mode's attribute
//                             alone gives the parent mode it belongs to in Figma (see themeBlocks).
//                             opts.textStyles / effectStyles: the Figma styles after them, in theme.css too
//                             (tokens-web-styles.ts has the properties each one becomes).
//                             Names: token-naming.ts. tokens.css keeps the letters of every script, theme.css is ASCII.
//                             main() lists what a run over files with earlier names renames (token-renames.ts).
//   lintTokens(ds[, opts]) -> string[] of problems (never-silent guarantee): group/leaf collisions,
//                             duplicate names, malformed/missing color, missing default-mode value,
//                             dangling aliases, CSS var-name collisions, empty names.
//
// A COMPOSED colour (a colour plus a separate opacity, either one a variable alias) is a $type "color"
// token whose $value is the colour half. DTCG 2025.10 cannot put a reference and an opacity in one
// colour value (`alpha` is 0–1 and cannot hold a reference), so the opacity half rides in
// $extensions["figma.com"].opacity (per-mode: .modeOpacity), in tokens.dtcg.json AND in the resolver
// set files — verbatim, on Figma's 0–100 scale (REST API variables types, VariableComposedColor.opacity —
// https://developers.figma.com/docs/rest-api/variables-types/). tokens.css/theme.css write the WHOLE
// value as `color-mix(in srgb, <colour> <opacity>%, transparent)` (see cssValue), except when the
// opacity half aliases a FLOAT whose CSS is not a percentage — then the colour half only, and
// lintTokens says so. OPACITY / COLOR_OPACITY-scoped FLOATs (the same 0–100 scale) are written to CSS
// as a clamped percentage (`40%`) and keep their verbatim number in DTCG with
// $extensions["figma.com"].unit: "percent" (same two places).
//
// An EXTENDED collection's overrides (Variable.extensions) are a layer over the base tokens. tokens.css/theme.css write
// them after every base block under `[data-theme-<collection>="<mode>"]`. Each of its modes belongs to one mode of the
// collection it extends (the export's `parentModes`), and has that mode's values where it has no override: written as one
// block per parent mode for the brand modes that belong to it. A mode of the parent set inside a brand mode's section
// puts the brand aside (the parent's own values, no override), as in Figma. For an export that does not say which, a value it merely
// inherits is written only for a variable some brand mode overrides, and as the parent's own blocks have it there (see themeBlocks). DTCG carries them in $extensions["figma.com"].extensionOverrides, the
// resolver in a modifier whose default context is off. tokens-native.ts writes the collection as a full type of its own.
// Two of them with one name are told apart by key in every file (variable-resolve.ts brandsOf).
//
// Defensive by construction: a collision or missing value is skipped + reported, never silently
// producing an illegal DTCG node or `--x: undefined;`. See docs/design-to-code-spec.md.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { EffectStyle, TextStyle, TokensDoc, Variable, VariableCollection, VariableExtension, VariableType, VariableValue } from "./types.ts";
import { loadDocFile, readOptionalDoc, readSplitFile, NO_DESIGN_SYSTEM_HINT } from "./catalog-input.ts";
import { NUMERIC_TEXT, isAlias, isComposed, isEffectStylesDoc, isTextStylesDoc, isTokensDoc } from "./doc-guards.ts";
import { STYLE_KIND_ROWS } from "../bridge/src/design-system-layout.ts";
import { cliArity, cliNoEmpty, cliOnce, cliParse, scriptCmd, shellArg } from "./cli-args.ts";
import { parseArgs } from "node:util";
import { sourcesOf, type SliceSources } from "./slice-sources.ts";
import { normHex, clampOpacityPct } from "./color.ts";
import { segs, commentText } from "./tokens-core.ts";
import { classifyVariable, isLengthClass, isSentinel, unitDecision, type UnitOpts, type VariableClass } from "./variable-class.ts";
import { variableResolver, defaultModeName, baseValue, extensionOverrides, extensionRow, brandsOf, type VariableResolver } from "./variable-resolve.ts";
import { modeBoundNotes, nativeNames, toNative, platformOf, PLATFORMS } from "./tokens-native.ts";
import { webStyles, type BoundForm, type WebStyleEnv, type WebStyles } from "./tokens-web-styles.ts";
import { asciiFold, cssVarName, disambiguated, hasLetter, isCoded, isRespelled, KEY_TAG_LEN, keyTag, respelledNote, tailwindVarName, TW_PREFIX, type TwKind, withNamesBefore } from "./token-naming.ts";
import { namesIn, type NameRow, type NameRows, type NamesFile, renameCount, renameNote, type Renames, renamesOf } from "./token-renames.ts";
import { errCode, errMsg } from "../bridge/src/errmsg.ts";
import { sha256Hex } from "../bridge/src/hash.ts";
import { renameOver } from "../bridge/src/atomic-write.ts";
import { runCli } from "./proc.ts";
import { ifDefined, nullProto } from "../bridge/src/json-util.ts";
import { sharedCollectionName } from "../bridge/src/mode-names.ts";
import { getOrInit } from "./map-util.ts";
import { CSS_STYLES_NOTE, cssStylesEnd } from "../bridge/src/css-styles.ts";
import { CSS_MODES_NOTE, MERGED_VARIABLES_FILE, TAILWIND_SOURCE_NOT_NOTE } from "../bridge/src/project-layout.ts";

/** The options every emitter shares (opts.unitless is honoured by the ONE classifyVariable, in variable-class.ts). */
export interface EmitOpts extends UnitOpts {
  /** toCSS: the selector a mode's block lives under (the default mode's too, beside `:root`). Default `[<scope.attribute>="<mode>"]`,
   *  where scope.attribute is `data-theme`, or `data-theme-<collection>` when several collections have a
   *  block for that mode name (see planModeScopes). `scope.collection` is the collection's name. */
  selector?: (mode: string, scope: ModeScope) => string;
  /** The CSS files the caller writes ("tokens.css", "theme.css") — warnings name these, not a fixed file.
   *  Default: tokens.css, plus theme.css when opts.tailwind. */
  cssFiles?: readonly string[];
  /** Map(variable key -> [screen]) so a collision warning can say which screen each variable came from. */
  sources?: SliceSources | null;
  /** emitTokens: also build theme.css in the same pass. */
  tailwind?: boolean;
  /** tokens.css / theme.css: the Figma text and effect styles to write after the variables (tokens-web-styles.ts). None
   *  given: the file is what the variables alone make. DTCG and the resolver never hold them. */
  textStyles?: readonly TextStyle[];
  effectStyles?: readonly EffectStyle[];
}

// ---- the DTCG tree this file emits (tokens.dtcg.json and every resolver set file)
export interface DtcgDimension { value: number; unit: "px" }
/** The DTCG Color Module colour spaces this emitter writes (the export's colorProfile decides). */
export type DtcgColorSpace = "srgb" | "display-p3";
/** DTCG Color Module 2025.10 structured color. */
export interface DtcgColor { colorSpace: DtcgColorSpace; components: number[]; alpha?: number; hex?: string }
/** The DTCG 2025.10 $types this emitter writes (BOOLEAN is coerced to "string"; a length FLOAT is "dimension"). */
export type DtcgType = "color" | "number" | "string" | "dimension";
export type DtcgLeafValue = string | number | boolean | DtcgDimension | DtcgColor;
/** A composed colour's opacity half: Figma's number verbatim (0–100, a percentage), or a "{ref}" to the opacity token. */
export type DtcgOpacity = number | string;
export interface DtcgFigmaExtension {
  modes?: Record<string, DtcgLeafValue>;
  /** 2+ modes: the mode $value holds (the collection default), so a reader can make it the default again */
  defaultMode?: string;
  /** composed colour: the opacity half of $value (see the header comment) */
  opacity?: DtcgOpacity;
  /** composed colour, 2+ modes: the opacity half per mode (only modes whose value is composed) */
  modeOpacity?: Record<string, DtcgOpacity>;
  key?: string;
  sentinel?: { figmaValue: VariableValue; meaning: string };
  scopes?: string[];
  /** an OPACITY / COLOR_OPACITY-scoped FLOAT: $value is Figma's 0–100 percentage, verbatim (tokens.css writes `N%`) */
  unit?: "percent";
  codeSyntax?: Variable["codeSyntax"];
  originalType?: "boolean";
  /** per extended collection (by name; "<name> (<key>)" when two have one name): the modes it overrides (a composed colour's opacity half beside them, as modeOpacity) */
  extensionOverrides?: Record<string, { modes: Record<string, DtcgLeafValue>; modeOpacity?: Record<string, DtcgOpacity> }>;
}
export interface DtcgLeaf { $type: DtcgType; $value: DtcgLeafValue; $description?: string; $extensions?: { "figma.com": DtcgFigmaExtension } }
export interface DtcgGroup { [key: string]: DtcgGroup | DtcgLeaf }
/** A node in the tree is a leaf iff it carries a $value (a group never does). */
const isLeaf = (n: DtcgGroup | DtcgLeaf | undefined): n is DtcgLeaf => n !== undefined && n.$value !== undefined;

// ---- the DTCG Resolver Module document (toResolver)
export interface ResolverRef { $ref: string }
export interface ResolverSet { description: string; sources: ResolverRef[]; $extensions: { "figma.com": { collection: string | null; collectionKey?: string } } }
export interface ResolverModifier { description: string; contexts: Record<string, ResolverRef[]>; default: string; $extensions: { "figma.com": { collection: string | null; collectionKey?: string; defaultMode: string } } }
/** toResolver()'s document: version, sets and resolutionOrder are always written; modifiers only when some collection has 2+ modes. */
export interface ResolverDoc { $schema: string; name?: string; version: typeof RESOLVER_VERSION; sets: Record<string, ResolverSet>; modifiers?: Record<string, ResolverModifier>; resolutionOrder: ResolverRef[] }

export interface TailwindResult { text: string; utilities: number; tokens: number; warnings: string[] }
export interface EmitResult {
  dtcg: DtcgGroup;
  css: string;
  tailwind: TailwindResult | undefined;
  resolver: ResolverDoc;
  resolverFiles: Record<string, DtcgGroup>;
  warnings: string[];
  collisions: string[];
}

const round = (x: number): number => Math.round(x * 10000) / 10000;

// --- name handling: the CSS / Tailwind / native names (and the key tag) are token-naming.ts's, which the Stop hook
// reads back with; the DTCG reference is this file's own. ---
const dtcgRef = (tokenName: string): string => "{" + segs(tokenName).join(".") + "}";

// --- identity: a Figma variable IS its key, never its name -------------------------------------
// Names are not unique. One real export held 96 variables with 96 distinct keys and only 94
// distinct names: two variables called `Spacing/Space 4` (24 in the design system's library, 16 in a
// screen-local one) and two called `Spacing/Space 2`. An emitter keyed on the NAME would let the
// second definition silently overwrite the first — theme.css would ship
// `--spacing-space-4: 16px` for two screens whose own Figma says 24, under a "later definition wins"
// warning that described nothing useful. Worse, `Space 3` (16) and `(Space 3)` (12) are two
// different names that only collide AFTER slugging, so that pair would be overwritten with no warning at
// all.
//
// So every emitter plans its identifiers here, on the EMITTED identifier (the DTCG path, the CSS
// custom property, the Tailwind variable), and never picks a winner:
//   * the same key listed twice is one variable (the last record is used);
//   * different keys that fold onto one identifier but resolve to the same value in every mode
//     (`Space 2` = 8 under Desktop/Tablet/Mobile vs 8 under Mode 1) are emitted ONCE, and reported;
//   * different keys that fold onto one identifier and DIFFER are ALL emitted, each under the
//     identifier plus `-<first 8 chars of its key>` (token-naming.ts keyTag / disambiguated), and the warning names
//     every key, its values, the screens whose slice carries it, and the identifier it landed on.
function identityOf(v: Variable): string {
  if (v && typeof v.key === "string" && v.key) return "k:" + v.key;
  return "n:" + String((v && v.collection) || "") + "\u0000" + String((v && v.name) || "");
}
const shortKey = (v: Variable | null | undefined): string | null => (v ? keyTag(v.key) : null);
const foldedSlug = (s: string | null | undefined): string => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const suffixSlug = (s: string | null | undefined): string => foldedSlug(asciiFold(String(s || "")));

// Equivalent = every mode either variable declares resolves to the same value (a mode one side lacks
// falls back to that side's own default, which is exactly what every emitter below does with it).
// An alias is compared by the variable it MEANS, not by the name it spells: `Brand/Primary` -> `Blue/600` in
// two collections that each have their own `Blue/600` points at two different variables (the duplicate-name
// rule picks the referrer's own collection first), so the pair must not fold onto one declaration. Targets
// that are themselves equivalent still fold: whichever one the emitted var() names, it holds the same value.
//
// Each pair is compared once. `memo` (one per planIds call) keeps settled answers; `assumed` holds the pairs of
// the comparison in progress, which a revisit takes as equal (two identical copies of an alias cycle fold, as
// they did when values were compared as text). That assumption only ever produces `true`, so any `false` is a
// real difference and is kept at once; the `true`s are kept when the outermost comparison comes back true.
interface EquivMemo { memo: Map<string, boolean>; assumed: Set<string> | null }
function equivalentVars(a: Variable, b: Variable, collections: VariableCollection[] | undefined, resolver?: VariableResolver, ctx: EquivMemo = { memo: new Map(), assumed: null }): boolean {
  if (a.type !== b.type || (a.extensions || []).length !== (b.extensions || []).length) return false;
  const pair = identityOf(a) + "\u0001" + identityOf(b);
  const known = ctx.memo.get(pair);
  if (known !== undefined) return known;
  if (ctx.assumed) {
    if (ctx.assumed.has(pair)) return true;
    ctx.assumed.add(pair);
    const r = sameModeValues(a, b, collections, resolver, ctx);
    if (!r) ctx.memo.set(pair, false);
    return r;
  }
  const assumed = new Set([pair]);
  const r = sameModeValues(a, b, collections, resolver, { memo: ctx.memo, assumed });
  if (r) for (const p of assumed) ctx.memo.set(p, true); else ctx.memo.set(pair, false);
  return r;
}
function sameModeValues(a: Variable, b: Variable, collections: VariableCollection[] | undefined, resolver: VariableResolver | undefined, ctx: EquivMemo): boolean {
  const sameTarget = (x: string, y: string): boolean => {
    if (!resolver) return x === y;
    const tx = resolver.target(x, a), ty = resolver.target(y, b);
    if (!tx || !ty) return !tx && !ty && x === y; // both dangling under one name: the same var() either way
    return tx === ty || identityOf(tx) === identityOf(ty) || (x === y && equivalentVars(tx, ty, collections, resolver, ctx));
  };
  const sameHalf = (x: unknown, y: unknown): boolean =>
    isAlias(x) && isAlias(y) ? sameTarget(x.aliasOf, y.aliasOf) : !isAlias(x) && !isAlias(y) && JSON.stringify(x) === JSON.stringify(y);
  const sameValue = (x: VariableValue | undefined, y: VariableValue | undefined): boolean => {
    if (isComposed(x) && isComposed(y)) return sameHalf(x.composed.color, y.composed.color) && sameHalf(x.composed.opacity, y.composed.opacity);
    if (isComposed(x) || isComposed(y)) return false;
    return sameHalf(x, y);
  };
  const ba = baseValue(a, collections), bb = baseValue(b, collections);
  if (!sameValue(ba, bb)) return false;
  const at = (v: Variable, base: VariableValue | undefined, m: string): VariableValue | undefined => { const x = (v.values || {})[m]; return x === undefined ? base : x; };
  for (const m of new Set([...Object.keys(a.values || {}), ...Object.keys(b.values || {})])) if (!sameValue(at(a, ba, m), at(b, bb, m))) return false;
  // Extended collections: each of a's extensions pairs with b's extension of the same collection, which overrides the
  // same modes (in any order) and holds the same value in every mode, by the rule above (an alias by what it means).
  // Inherited values count too, though the emitters write only overrides: stricter than the output, so a pair it
  // keeps apart is at worst emitted twice under keyed names, never folded onto a value one of them does not have.
  const extB = [...(b.extensions || [])];
  for (const ea of a.extensions || []) {
    const i = extB.findIndex((eb) => sameExtensionCollection(ea, eb));
    const eb = extB[i];
    if (!eb) return false;
    extB.splice(i, 1);
    const oa = new Set(ea.overrides || []), ob = new Set(eb.overrides || []);
    if (oa.size !== ob.size || [...oa].some((m) => !ob.has(m))) return false;
    const va = ea.values || {}, vb = eb.values || {};
    for (const m of new Set([...Object.keys(va), ...Object.keys(vb)])) {
      if ((va[m] === undefined) !== (vb[m] === undefined) || !sameValue(va[m], vb[m])) return false;
    }
  }
  return true;
}
const sameExtensionCollection = (x: VariableExtension, y: VariableExtension): boolean =>
  x.collectionKey && y.collectionKey ? x.collectionKey === y.collectionKey : x.collection === y.collection;

/** One identifier collision planIds found: the records that fold onto `id` in `output`, and what each was emitted as. */
export interface CollisionNote { output: string; id: string; differ: boolean; members: Array<{ v: Variable; id: string }> }
/** planIds' plan: `id(v)` is undefined for a variable the emitter skips (idOf gave null). */
export interface IdPlan {
  id: (v: Variable) => string | undefined;
  /** the ONE record emitted per identifier, mapped to that identifier (= its `id(v)`) */
  canonical: Map<Variable, string>;
  notes: CollisionNote[];
  /** the same variables, for alias targets (variable-resolve.ts: the duplicate-name and cycle rules) */
  vars: VariableResolver;
}

// idOf(v) -> the identifier an emitter would give v on its own (null = the emitter skips v).
// suffix(id, s) -> that identifier disambiguated with `s`.
// exact(v) -> true when v's NAME reaches the identifier without any character being folded away.
//   When two DIFFERENT names collide (`Space 3` vs `(Space 3)`), exactly one of them usually spells
//   the identifier as written; that one keeps it and only the folded one is suffixed — order-free,
//   so re-ordering the input cannot move the plain name. Same-name pairs are always all suffixed.
// Returns { id(v), canonical: Set(v) — the ONE record emitted per identifier, notes[], vars }.
function planIds(vars: readonly Variable[], idOf: (v: Variable) => string | null, suffix: (id: string, s: string) => string, collections: VariableCollection[] | undefined, output: string, exact?: (v: Variable) => boolean): IdPlan {
  const groups = new Map<string, Variable[]>();
  for (const v of vars) {
    const id = idOf(v);
    if (id == null) continue;
    getOrInit(groups, id, () => []).push(v);
  }
  const ids = new Map<Variable, string>(), canonical = new Map<Variable, string>(), notes: CollisionNote[] = [];
  const taken = new Set(groups.keys());
  const resolver = variableResolver({ variables: vars, collections });
  const memo = new Map<string, boolean>(); // equivalentVars: every pair compared once per plan
  for (const [id, list] of groups) {
    const byIdent = new Map<string, Variable>();
    for (const v of list) byIdent.set(identityOf(v), v); // the same variable read twice: last record
    const members = [...byIdent.values()];
    const clusters: [Variable, ...Variable[]][] = [];
    for (const v of members) {
      const c = clusters.find((cl) => equivalentVars(cl[0], v, collections, resolver, { memo, assumed: null }));
      if (c) c.push(v); else clusters.push([v]);
    }
    const onlyCluster = clusters.length === 1 ? clusters[0] : undefined;
    if (onlyCluster) {
      for (const v of list) ids.set(v, id);
      canonical.set(onlyCluster[0], id); // members[0]: the first member always opens the first cluster
      if (members.length > 1) notes.push({ output, id, differ: false, members: members.map((v) => ({ v, id })) });
      continue;
    }
    // Every member of this group gets exactly one identifier below, recorded in member order.
    const assigned = new Map<string, string>(), memberIds: CollisionNote["members"] = [];
    const exactOnes = exact ? members.filter((v) => exact(v)) : [];
    const exactOne = exactOnes.length === 1 ? exactOnes[0] : undefined;
    const keeper = exactOne && members.filter((v) => v.name === exactOne.name).length === 1 ? exactOne : null;
    for (const v of members) {
      if (v === keeper) { assigned.set(identityOf(v), id); canonical.set(v, id); memberIds.push({ v, id }); continue; }
      // (without a key: the collection's name in ASCII, as it always was — tokens.dtcg.json has this suffix too)
      const s = shortKey(v) || foldedSlug(v.collection) || "alt";
      let nid = suffix(id, s);
      for (let n = 2; taken.has(nid); n++) nid = suffix(id, s + "-" + n);
      taken.add(nid);
      assigned.set(identityOf(v), nid);
      canonical.set(v, nid);
      memberIds.push({ v, id: nid });
    }
    // Every record in `list` shares its identity with one member (byIdent above), so every lookup hits;
    // a miss would only leave id(v) undefined, which is what `ids.set(v, undefined)` would give too.
    for (const v of list) { const got = assigned.get(identityOf(v)); if (got !== undefined) ids.set(v, got); }
    notes.push({ output, id, differ: true, members: memberIds });
  }
  return { id: (v) => ids.get(v), canonical, notes, vars: resolver };
}

// An alias carries its target's NAME only (that is all the export writes), so a name shared by two
// variables makes the target ambiguous. variable-resolve.ts picks it (the referrer's own collection, then the
// lowest key — deterministic, so a re-ordered input cannot change the output; never the referrer itself), the
// same variable --native resolves to. Equivalent candidates share one identifier and it does not matter;
// otherwise SAY so. Returns the target together with its planned identifier (null when it has none).
// `who`: what points at `name` when it is not a variable (a style's bound field).
function aliasTargetId(plan: IdPlan, name: string, referrer: Variable | null | undefined, warn?: (m: string) => void, who?: string): { v: Variable; id: string } | null {
  const v = plan.vars.target(name, referrer);
  const id = v ? plan.id(v) : undefined;
  if (!v || id === undefined) return null;
  const cands = plan.vars.candidates(name, referrer).filter((c) => plan.id(c) !== undefined);
  if (warn && new Set(cands.map((c) => plan.id(c))).size > 1) {
    warn(`${who !== undefined ? `${who}: its variable` : `alias '${referrer ? referrer.name : "?"}' ->`} '${name}' is AMBIGUOUS: the export names an alias target by name, and ${cands.length} different variables are called '${name}' ` +
      `(${cands.map((c) => (shortKey(c) ? "key " + shortKey(c) + "…" : "'" + (c.collection ?? "") + "'") + " " + JSON.stringify(c.values)).join(", ")}) — pointed at ${id}; confirm in Figma which one it really ${who !== undefined ? "is" : "aliases"}`);
  }
  return { v, id };
}
function aliasTarget(plan: IdPlan, name: string, referrer: Variable | null | undefined): Variable | null {
  const t = aliasTargetId(plan, name, referrer);
  return t ? t.v : null;
}

/** The planned identifiers `raw`'s aliases point at (those the output has). */
const aliasIds = (plan: IdPlan, referrer: Variable, raw: VariableValue): string[] =>
  aliasNames(raw).flatMap((name) => aliasTargetId(plan, name, referrer)?.id ?? []);

// One message per SET of colliding variables, however many outputs it showed up in — the same
// `Space 4` pair collides in tokens.dtcg.json, tokens.css and theme.css, and three near-identical
// paragraphs is how a warning stops being read.
function collisionMessages(notes: readonly CollisionNote[], opts?: EmitOpts): string[] {
  const sources = (opts && opts.sources) || null;
  const bySet = new Map<string, [CollisionNote, ...CollisionNote[]]>();
  for (const n of notes) {
    const k = (n.differ ? "D" : "S") + n.members.map((m) => identityOf(m.v)).sort().join("|");
    const group = bySet.get(k);
    if (group) group.push(n); else bySet.set(k, [n]);
  }
  const out: string[] = [];
  for (const group of bySet.values()) {
    const first = group[0];
    const members = first.members.map((m) => m.v);
    const names = [...new Set(members.map((v) => v.name))];
    const who = (v: Variable): string => {
      const k = shortKey(v);
      // `k` is non-null only when v.key is a non-empty string, so String(v.key) is that key.
      const where = k && sources ? sources.get(String(v.key)) : null;
      return (k ? `key ${k}…` : `'${v.collection || ""}'`) + ` = ${JSON.stringify(v.values || {})}` +
        (where && where.length ? ` (from ${where.join(", ")})` : "");
    };
    const m0 = members[0];
    const oneColl = m0 !== undefined && members.every((v) => v.collection === m0.collection) && m0.collection;
    const subject = names.length === 1
      ? `${members.length} different Figma variables share the name '${names[0]}'${oneColl ? ` (collection '${oneColl}')` : ""}`
      : `${members.length} different Figma variables (${names.map((n) => `'${n}'`).join(", ")}) fold onto one identifier`;
    const where = group.map((n) => `${n.output} ${n.members.map((m) => m.id).join(" / ")}`).join("; ");
    if (first.differ) {
      out.push(`${subject} and resolve DIFFERENTLY — none is dropped, each keeps its own name: ${members.map(who).join(" vs ")}. ` +
        `Emitted as: ${where}. ` +
        (names.length === 1
          ? `Pick by key, never by name. A screen's own .vars.json usually carries only one of them under the plain name — ` +
            `generate that screen's theme from it (or from design-system/tokens.json), not from the merged variables.json.`
          : `The name spelled exactly as the identifier keeps it; a name that only reached it once its other characters were changed carries its key.`));
    } else {
      out.push(`${subject} but resolve identically in every mode — emitted ONCE: ${members.map(who).join(" and ")} → ${where}.`);
    }
  }
  return out;
}

// Figma's "fully rounded" corner (variable-class.ts isSentinel) is written as 9999px on the web, and in DTCG
// with the original kept under $extensions.
const WEB_FULL_ROUND = 9999;
const webNumber = (v: Variable, raw: VariableValue): VariableValue => (isSentinel(v, raw) ? WEB_FULL_ROUND : raw);

// --- color: color.ts normHex (optional #, 3/4/6/8 digits -> "#rrggbb" / "#rrggbbaa"). ---
const isHexish = (v: unknown): v is string => typeof v === "string" && /^#/.test(v);
const isScalar = (v: unknown): v is string | number | boolean => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
// The alias names a value references: a top-level alias, or a composed colour's nested alias(es).
function aliasNames(v: unknown): string[] {
  if (isAlias(v)) return [v.aliasOf];
  if (!isComposed(v)) return [];
  const out: string[] = [];
  if (isAlias(v.composed.color)) out.push(v.composed.color.aliasOf);
  if (isAlias(v.composed.opacity)) out.push(v.composed.opacity.aliasOf);
  return out;
}

// --- CSS string safety. A custom-property value is a token stream, so a STRING token can break out of
// its declaration, or lose it, five different ways; all five are neutralized with CSS hex escapes (`\3b ` etc.):
//
//   1. Terminators — `;` `{` `}` (plus newlines and backslash) end the declaration or block early. NUL goes with them:
//      the browser reads it as U+FFFD, a letter, so what follows it is not what it looks like.
//   2. Comment delimiters — `/*` opens a comment that swallows every following declaration to the end
//      of the stylesheet (`*/` closes one early). Only the two-character sequences are escaped, so a
//      lone `/` or `*` in a legitimate value (`url(/img.png)`, `2 * 4`) still passes through.
//   3. Unbalanced `(` `)`, `[` `]` or quotes — leave the parser inside a function/block/string to
//      end-of-stylesheet. Balance is checked first so ordinary values keep their delimiters verbatim:
//      `cubic-bezier(.4,0,.2,1)`, `[full-start] 1fr` and `"Inter", sans-serif` are balanced and are NOT escaped.
//   4. A bare `!` — the browser drops the declaration ("Save!"), or reads `!important` as the cascade's flag
//      and not as text. Inside quotes, parentheses or brackets it is legal and stays
//      (https://www.w3.org/TR/css-syntax-3/#typedef-declaration-value). The fallback of a var(), env() or attr() is such a
//      value too, and so are a branch of an if() and an argument of a custom function (`--name(…)`).
//   5. A malformed call of one of those five — `var(x)`, `env()`, `attr(1)`, `if(x)`, `--f(a,)` — the browser drops the
//      declaration, however deep in the value it is. Written as an unbalanced value is (3). The rules are what Chromium
//      160 drops, a little more than the grammar says (https://www.w3.org/TR/css-values-5/): `attr(ns|x)` is lost there too.
//
// lintTokens must report every value the emitter rewrites (the never-silent guarantee). Rather than
// keep a detector "twin" that has to be edited in lockstep with the escaper — and whose failure mode
// is invisible, a value quietly rewritten with no warning — the detector below simply ASKS the
// escaper whether it changed anything. The escaper is then the only place the rules live. ---
const CSS_UNSAFE = /[\0\\\n\r\f;{}]/g;
// `c` is always one character (a regex match), so it has a code point.
const hexEsc = (c: string): string => "\\" + (c.codePointAt(0) ?? 0).toString(16) + " "; // `?? 0` is inert

// An unquoted url( … ) is ONE token: a bracket or a `!` in it is part of the address, and a space, quote or `(` in
// it makes the browser drop the whole value. CSS_URL_OPEN is where one starts: not inside a longer name, nor right
// after one of our escapes, which joins the name (cssBareBangs checks that for a `!` it is about to escape). The calls of
// rule 5 start in the same places (CSS_CALL_OPEN); an escape inside a custom function's name is part of it.
const NAME_START = String.raw`(?:(?<=<!--)|(?<![-\w#@\u0080-\uffff]|\\[0-9a-f]+ ))`;
const NAME_CHAR = String.raw`(?:[-\w\u0080-\uffff]|\\[0-9a-f]+ )`;
const IDENT = String.raw`(?:--|-?(?:[a-z_\u0080-\uffff]|\\[0-9a-f]+ ))${NAME_CHAR}*(?!${NAME_CHAR})`;
const CSS_URL_OPEN = new RegExp(String.raw`${NAME_START}url\((?!\s*["'])`, "iy");
const CSS_URL = /url\([ \t]*(?:\\[0-9a-f]+ |[^"'()\\\x00-\x20\x7f])*[ \t]*\)/iy;
const CSS_CALL_OPEN = new RegExp(String.raw`${NAME_START}(var|env|attr|if|--${NAME_CHAR}+)\(`, "iy");
// What a var(), env() or attr() holds up to its `,` or `)`: `--name`; a name and whole numbers from 0; a name and a unit, `%` or type(…).
const ATTR_TYPE = String.raw`(?:<(?:length|number|percentage|length-percentage|color|image|integer|angle|time|resolution|transform-function|custom-ident|string)>[+#]?|<transform-list>|(?!(?:initial|inherit|unset|revert|revert-layer|revert-rule|default)[ \t|)+#])${IDENT}[+#]?)`;
const CSS_CALL_HEAD: Record<string, RegExp> = {
  var: new RegExp(String.raw`[ \t]*--${NAME_CHAR}+[ \t]*(?=[,)])`, "iy"),
  env: new RegExp(String.raw`[ \t]*${IDENT}(?:[ \t]*(?:\+?\d+|-0+)(?!\d))*[ \t]*(?=[,)])`, "iy"),
  attr: new RegExp(String.raw`[ \t]*${IDENT}(?:[ \t]*%(?=[,)])|[ \t]+${IDENT}|[ \t]+type\([ \t]*(?:\*|${ATTR_TYPE}(?:[ \t]*\|[ \t]*${ATTR_TYPE})*)[ \t]*\))?[ \t]*(?=[,)])`, "iy"),
};
// A custom function's argument the browser drops: empty (the first one may be), or one that starts like a declaration, `--a:`.
const CSS_BAD_ARG = new RegExp(String.raw`,[ \t]*[,)]|[(,][ \t]*--${NAME_CHAR}+[ \t]*:`, "iy");
// What an if() holds up to its `:`, each bracket pair in it emptied: `else`, or tests joined by `and` alone or `or` alone.
const IF_TEST = String.raw`(?:${IDENT})?\(\)`;
const CSS_IF_TEST = new RegExp(String.raw`^[ \t]*(?:else|not[ \t]+${IF_TEST}|${IF_TEST}(?:(?:[ \t]*and[ \t]+${IF_TEST})*|(?:[ \t]*or[ \t]+${IF_TEST})*))[ \t]*$`, "i");
// A style(), supports() or media() among them that starts with a bracket pair or a call holds such tests itself. The browser also
// takes one whose last `and` or `or` is followed by something else, and a style() with a comparison (`<`,
// `=` or `>`, but not the `>` of `-->`) whose calls are well-formed. Whether two comparisons agree is not checked.
const CSS_QUERY_OPEN = /(?<=(?:^|[ \t])(?<!\\[0-9a-f]+ ))(?:style|supports|media)$/i;
const CSS_QUERY_TESTS = new RegExp(String.raw`^[ \t]*(?:not[ \t]+)?${IF_TEST}`, "i");
const queryRest = (op: string): string => String.raw`(?:[ \t]*${op}[ \t]+${IF_TEST})*(?:[ \t]*${op}(?!${NAME_CHAR}|\(|[ \t]+${IF_TEST}).*)?`;
const CSS_QUERY_OK = new RegExp(String.raw`^[ \t]*(?:not[ \t]+${IF_TEST}|${IF_TEST}(?:${queryRest("and")}|${queryRest("or")}))[ \t]*$`, "i");
const CSS_COMPARES = new RegExp(String.raw`(?:[<=]|(?<!(?<!${NAME_CHAR})--)>)=?[ \t]*[^ \t=]`);
// `text` is what the query holds, each bracket pair in it emptied; `held` is all of it.
const queryDropped = (query: string, text: string, held: string): boolean => CSS_QUERY_TESTS.test(text) && !CSS_QUERY_OK.test(text)
  && !(query === "style" && CSS_COMPARES.test(text) && cssBareBangs(held) !== null);
/** An open bracket. `value`: a bare `!` in it is not legal. `list`: a custom function's arguments. `test`: the text so far
 *  of an if() (`isIf`), until its `:`, or of a `query` in it, which starts at `from`. `inTest`: somewhere in such a test, where the browser takes any other call. */
type OpenBracket = { close: string; value?: boolean; list?: boolean; isIf?: boolean; query?: string | undefined; from?: number; test?: string | undefined; inTest?: boolean };
// Where the bare `!`s are, or null when `(`/`)`, `[`/`]`, quotes or a url() don't close, or a call of rule 5 is malformed. A delimiter inside a quoted
// string is text. Reads the value AFTER steps 1 and 2, so a backslash only ever starts one of our own escapes.
function cssBareBangs(s: string): number[] | null {
  const open: OpenBracket[] = [], bangs: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const top = open.at(-1), inTest = top?.inTest || top?.test !== undefined;
    CSS_URL_OPEN.lastIndex = CSS_URL.lastIndex = CSS_CALL_OPEN.lastIndex = i;
    const joined = bangs.at(-1) === i - 1;
    if (!joined && CSS_URL_OPEN.test(s)) {
      if (!CSS_URL.test(s)) return null;
      if (top?.test !== undefined) top.test += "'"; // not a name, nor a test
      i = CSS_URL.lastIndex - 1; continue;
    }
    const name = joined || inTest ? undefined : CSS_CALL_OPEN.exec(s)?.[1]?.toLowerCase();
    if (name) {
      i = CSS_CALL_OPEN.lastIndex - 1;
      const head = CSS_CALL_HEAD[name], list = name.startsWith("--");
      CSS_BAD_ARG.lastIndex = i;
      if (list && CSS_BAD_ARG.test(s)) return null;
      if (head) {
        head.lastIndex = i + 1;
        const [held] = head.exec(s) ?? [];
        // `<length>` is a word whose case counts; a space after `number` or `raw-string` loses the value in Chromium, as one after `%` does
        if (held === undefined || /<[a-z-]*[A-Z]|[^ \t][ \t]+(?:number|raw-string)[ \t]+$/.test(held)) return null;
        i = head.lastIndex - 1;
      }
      open.push({ close: ")", value: true, list, isIf: name === "if", test: name === "if" ? "" : undefined });
      continue;
    }
    const ch = s.charAt(i), at = i;
    CSS_BAD_ARG.lastIndex = i;
    if (ch === '"' || ch === "'") { i = s.indexOf(ch, i + 1); if (i < 0) return null; }
    else if (ch === "(") {
      const query = top?.isIf ? CSS_QUERY_OPEN.exec(top.test ?? "")?.[0].toLowerCase() : undefined;
      open.push({ close: ")", inTest, query, from: i + 1, test: query && "" });
    }
    else if (ch === "[") open.push({ close: "]", inTest });
    else if (ch === ")" || ch === "]") {
      if (top?.close !== ch) return null;
      if (top.test !== undefined && (!top.query || queryDropped(top.query, top.test, s.slice(top.from, i)))) return null;
      open.pop();
      const outer = open.at(-1);
      if (outer?.test !== undefined) outer.test += ch === ")" ? "()" : "[]";
      continue;
    }
    else if (ch === "," && top?.list && CSS_BAD_ARG.test(s)) return null;
    else if (ch === ":" && top?.isIf && top.test !== undefined) { if (!CSS_IF_TEST.test(top.test)) return null; top.test = undefined; }
    else if (s.startsWith("<!--", i)) i += 3; // one token of its own (CDO), legal anywhere
    else if (ch === "!" && top?.test === undefined && (top ? top.value : true)) bangs.push(i);
    if (top?.test !== undefined && ch !== "(" && ch !== "[") top.test += i > at ? "'" : ch; // a string or `<!--` is one mark
  }
  return open.length ? null : bangs;
}
// Defined below cssEscapeText's declaration point in execution order (function hoisting) — it is
// exactly "would the emitter rewrite this?", so it can never be narrower than the escaper.
const cssNeedsEscape = (s: unknown): boolean => typeof s === "string" && cssEscapeText(s) !== s;

// A MODE NAME lands inside an attribute selector — `[data-theme="<mode>"]`. That's a quoted-string
// context, not a value context, so cssEscapeText's rules don't apply: only `"` and `\` are structural
// there, and either one closes the string early and lets the rest of the name inject arbitrary
// selectors and declarations. Mode names are free-form designer strings (the Plugin API documents no
// restriction on them), so escape the characters that end it (a line break does too). cssAttrNeedsEscape derives from the
// escaper for the same reason as cssNeedsEscape above — one rule, no twin to keep in sync.
const CSS_ATTR_UNSAFE = /["\\\n\r\f]/g;
const cssAttrEscape = (s: string): string => String(s).replace(CSS_ATTR_UNSAFE, hexEsc);
const cssAttrNeedsEscape = (s: string): boolean => cssAttrEscape(s) !== String(s);

function cssEscapeText(s: string): string {
  const raw = String(s);
  let out = raw.replace(CSS_UNSAFE, hexEsc);
  // Break comment delimiters by escaping only the `*`, so `/` and `*` alone survive untouched.
  out = out.replace(/\/\*/g, "/" + hexEsc("*")).replace(/\*\//g, hexEsc("*") + "/");
  // Only when the value is genuinely unbalanced, or a call in it malformed (5) — balanced parens/brackets/quotes are legitimate CSS. Once one is
  // escaped none of them groups anything, so all go, and every `!` with them.
  // Read again after a `!` is escaped: it joins the name it is in, and `--!f(a,)` is a custom function from then on.
  for (;;) {
    const bangs = cssBareBangs(out);
    if (bangs === null) return out.replace(/[()[\]"'!]/g, hexEsc);
    if (!bangs.length) return out;
    for (const i of bangs.reverse()) out = out.slice(0, i) + hexEsc("!") + out.slice(i + 1);
  }
}

// The plugin writes Figma's documentColorProfile lowercased: "display_p3" (underscore — the Plugin API's
// DISPLAY_P3). "display-p3" (DTCG's own spelling) is accepted too, for hand-written token files.
const isP3 = (colorProfile: string | undefined): boolean => colorProfile === "display_p3" || colorProfile === "display-p3";
function hexToColorValue(hex: unknown, colorProfile?: string): DtcgColor | null {
  const e = normHex(hex);
  if (!e) return null;
  const n = (i: number): number => parseInt(e.slice(i, i + 2), 16) / 255;
  const value: DtcgColor = { colorSpace: isP3(colorProfile) ? "display-p3" : "srgb", components: [round(n(1)), round(n(3)), round(n(5))] };
  // DTCG Color Module 2025.10: opacity lives in `alpha`; the `hex` fallback MUST be 6-digit
  // ("to avoid conflicts with the provided alpha value"). An 8-digit hex fallback is non-conformant.
  if (e.length === 9) value.alpha = round(n(7));
  value.hex = e.slice(0, 7);
  return value;
}

// DTCG 2025.10 $type mapping. `string` is a primitive type from 2025.10 on (so STRING is not
// typeless). BOOLEAN has NO DTCG type — handled separately (a typeless token is INVALID per spec).
const DTCG_TYPE: Partial<Record<VariableType, DtcgType>> = { COLOR: "color", FLOAT: "number", STRING: "string" };
// The variable types every emitter here writes. Anything else — EASING / TIMING variables, whose
// per-mode values are motion OBJECTS, not scalars — is skipped: toDTCG/toResolver say so (a warning
// per token), toCSS/theme.css leave it out, tokens-native.ts skips it with its own warning.
const EMITTED_TYPES: ReadonlySet<string> = new Set<VariableType>(["COLOR", "FLOAT", "STRING", "BOOLEAN"]);
const emitted = (v: Variable): boolean => EMITTED_TYPES.has(v.type);

// `dimension`: the FLOAT is a length (variable-class.ts: length, radius or font size) — DTCG 2025.10 requires the object form
// {value, unit:"px"|"rem"} for $type "dimension"; a bare number there is non-conformant.
// Only a scalar or an alias has a DTCG value here: an object (a motion value) is null — never "[object Object]".
// A composed colour's $value is its COLOUR half — a reference, or the structured colour of its hex (a
// malformed hex is null: skipped + reported); the opacity half is dtcgOpacity's, under $extensions.
// Only a COLOR variable's hex is a colour: the text "#123" of a STRING stays that text.
function dtcgValue(type: VariableType, raw: VariableValue, colorProfile: string | undefined, dimension: boolean, ref?: (name: string) => string): DtcgLeafValue | null {
  if (isAlias(raw)) return ref ? ref(raw.aliasOf) : dtcgRef(raw.aliasOf);
  if (isComposed(raw)) {
    const { color } = raw.composed;
    return isAlias(color) ? (ref ? ref(color.aliasOf) : dtcgRef(color.aliasOf)) : hexToColorValue(color, colorProfile);
  }
  if (!isScalar(raw)) return null;
  if (dimension) {
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? { value: n, unit: "px" } : raw;
  }
  const c = type === "COLOR" && isHexish(raw) ? hexToColorValue(raw, colorProfile) : null;
  return c || raw;
}
// The opacity half of a composed colour, for $extensions["figma.com"]: the number verbatim, or a
// "{ref}" built exactly like a $value reference. Undefined for every other value.
function dtcgOpacity(raw: VariableValue | undefined, ref?: (name: string) => string): DtcgOpacity | undefined {
  if (!isComposed(raw)) return undefined;
  const { opacity } = raw.composed;
  return isAlias(opacity) ? (ref ? ref(opacity.aliasOf) : dtcgRef(opacity.aliasOf)) : opacity;
}

// Build nested DTCG groups from "a/b/c". ONE builder behind BOTH emitters that produce DTCG trees:
// toDTCG (a single tree, default-mode values, every mode under $extensions) and toResolver (one tree
// per resolver set, values picked per mode). `pick` is the ONLY thing that varies — typing, the
// dimension/color/alias value shape, the reserved-key guard and the collision guards are shared, so a
// resolver set file and tokens.dtcg.json can never disagree about a token's $type or value form.
//
// `pick` returns SKIP when this particular tree deliberately does not carry the token (the resolver's
// per-mode dedup: unchanged-from-default). That is the ONE omission that is intentional rather than a
// loss, so it is the one that produces no warning; `undefined` still means "no value anywhere" and is
// reported. The value check runs BEFORE the group descent so a skipped token leaves no empty group
// behind in a context file.
// `opts` is the same bag toCSS takes (opts.unitless) — the px-vs-unitless decision for a FLOAT is made
// by the ONE classifyVariable() every emitter shares, so tokens.dtcg.json, tokens.css and the resolver set
// files cannot disagree about which numbers are lengths.
const SKIP = Symbol("resolver-set omits this token");
type PickValue = (v: Variable) => VariableValue | undefined | typeof SKIP;
// The DTCG plan: a token's path is its name's segments; two variables that fold onto one path are
// disambiguated on the LAST segment (see planIds). Planned over the WHOLE variable list even when a
// resolver set file only holds one collection, because every set is merged into one namespace.
const DTCG_SEP = "\u0000";
function dtcgPlan(designSystem: TokensDoc | null | undefined): IdPlan {
  const ds: TokensDoc = designSystem || {};
  return planIds(ds.variables || [], (v) => { const p = segs(v.name); return p.length ? p.join(DTCG_SEP) : null; },
    (id, s) => id + "-" + s, ds.collections, "tokens.dtcg.json", (v) => !/[.{}$]/.test(String(v.name)));
}
function buildTree(designSystem: TokensDoc | null | undefined, warn: (m: string) => void, opts: EmitOpts | undefined, pick: PickValue, withExtensions: boolean, plan?: IdPlan): DtcgGroup {
  const root: DtcgGroup = {};
  const ds: TokensDoc = designSystem || {};
  const { colorProfile } = ds;
  plan = plan || dtcgPlan(designSystem);
  const brands = brandsOf(designSystem);
  const ref = (referrer: Variable) => (name: string): string => {
    const t = aliasTargetId(plan, name, referrer, warn);
    return t ? "{" + t.id.split(DTCG_SEP).join(".") + "}" : dtcgRef(name);
  };
  for (const v of (designSystem && designSystem.variables) || []) {
    if (!segs(v.name).length) { warn(`variable with empty/degenerate name skipped: '${v.name}'`); continue; }
    if (!emitted(v)) { warn(`token '${v.name}' is a ${v.type} variable — its values are not colours, numbers or strings, so no DTCG token is emitted for it (skipped)`); continue; }
    const planned = plan.canonical.get(v);
    if (planned === undefined) continue; // the same variable twice, or an identical twin — emitted once, reported by planIds
    const path = planned.split(DTCG_SEP);
    // Reserved keys would let a token name walk into / write onto Object.prototype (prototype pollution)
    // — token maps are semi-trusted third-party dumps, so refuse them explicitly.
    if (path.some((s) => s === "__proto__" || s === "constructor" || s === "prototype")) {
      warn(`token '${v.name}' uses a reserved key (__proto__/constructor/prototype) — skipped`); continue;
    }
    const bv = pick(v);
    if (bv === SKIP) continue;
    if (bv === undefined) { warn(`token '${v.name}' has no value in any mode — skipped`); continue; }

    // Descend, guarding leaf/group collisions instead of clobbering or producing illegal nodes.
    let node: DtcgGroup = root, collided = false;
    for (const [i, seg] of path.slice(0, -1).entries()) {
      let child = node[seg];
      if (child === undefined) child = node[seg] = {};
      else if (isLeaf(child)) {
        warn(`token '${v.name}' collides with token '${path.slice(0, i + 1).join("/")}' (a name is used as both a value and a group) — skipped`);
        collided = true; break;
      }
      node = child;
    }
    if (collided) continue;
    const leafKey = path[path.length - 1] ?? ""; // ?? "": split() always returns at least one piece, so it never applies
    const existing = node[leafKey];
    if (existing !== undefined && !isLeaf(existing)) {
      warn(`token '${v.name}' collides with a group of the same name — skipped`); continue;
    }
    // planIds gave every distinct variable its own path, so an occupied leaf here can only be a
    // path that some OTHER name also reaches after sanitising (reported by planIds). Never overwrite.
    if (existing !== undefined) { warn(`token '${v.name}' lands on '${path.join("/")}', which another token already holds — skipped, nothing overwritten`); continue; }

    let type = DTCG_TYPE[v.type];
    if (v.type === "COLOR" && isHexish(bv) && !normHex(bv)) warn(`token '${v.name}' has malformed hex '${bv}'`);
    // A FLOAT that toCSS would emit with `px` IS a dimension; one it leaves unitless (opacity,
    // font-weight) stays a `number`.
    const cls = classifyVariable(v, opts);
    const dimension = isLengthClass(cls);
    if (dimension) type = "dimension";
    // Figma composes COLOR values only; one on any other type would put a colour under a non-colour $type.
    if (isComposed(bv) && v.type !== "COLOR") { warn(`token '${v.name}' is a ${v.type} variable holding a composed colour value — skipped`); continue; }
    const aliasRef = ref(v);
    const dv = dtcgValue(v.type, webNumber(v, bv), colorProfile, dimension, aliasRef);
    if (dv === null) { warn(`token '${v.name}' has a non-scalar value ${JSON.stringify(bv)} — skipped`); continue; }
    let value = dv;
    if (v.type === "BOOLEAN") {
      // DTCG 2025.10 has no boolean type, and a token with no resolvable $type is INVALID. Coerce to a
      // string token ("true"/"false"); the origin is recorded under $extensions so it round-trips.
      type = "string";
      if (!isAlias(bv)) value = String(value);
      warn(`token '${v.name}' is BOOLEAN — DTCG has no boolean type; emitted as $type:"string" (origin kept in $extensions)`);
    }
    if (!type) { warn(`token '${v.name}' (type ${v.type}) maps to no DTCG $type — skipped (a typeless token is invalid per DTCG 2025.10)`); continue; }
    const leaf: DtcgLeaf = { $type: type, $value: value };
    if (v.description) leaf.$description = v.description;

    // A composed colour's opacity half travels with its $value in EVERY tree — a resolver set file
    // picks one mode's value, so without it that file would carry the colour and silently drop the opacity.
    const opacity = dtcgOpacity(bv, aliasRef);

    if (!withExtensions) { // resolver set files: modes live in the resolver
      // …and so does an opacity FLOAT's scale: a set's `sources` are ordinary DTCG token files
      // (designtokens.org/tr/2025.10/resolver/), so a set file's `number` must say it is Figma's 0–100
      // percentage exactly as tokens.dtcg.json does (same key, same value, same condition: the `percent` class).
      const setExt: DtcgFigmaExtension = {};
      if (opacity !== undefined) setExt.opacity = opacity;
      if (cls === "percent") setExt.unit = "percent";
      // …and a boolean's origin, so a set file read back (bridge/src/token-seed.ts) makes a boolean, not a string.
      if (v.type === "BOOLEAN") setExt.originalType = "boolean";
      if (Object.keys(setExt).length) leaf.$extensions = { "figma.com": setExt };
      node[leafKey] = leaf; continue;
    }

    const values = v.values || {};
    const modeKeys = Object.keys(values);
    const ext: DtcgFigmaExtension = {};
    if (opacity !== undefined) ext.opacity = opacity;
    // Null-prototype: keyed by MODE NAMES, which are free-form designer strings (the Plugin API
    // documents no character/reserved-word restriction on addMode/renameMode) arriving via JSON.parse
    // — which, unlike an object literal, creates a REAL own "__proto__" key. On a plain object
    // `modes["__proto__"] = {...}` sets the prototype instead of an own key, so the mode vanished from
    // the emitted JSON with no warning. Same hardening as toDTCG's reserved-key guard on token NAMES.
    if (modeKeys.length > 1) { const modes: Record<string, DtcgLeafValue> = nullProto(); for (const m of modeKeys) { const mv = values[m] === undefined ? null : dtcgValue(v.type, webNumber(v, values[m]), colorProfile, dimension, aliasRef); if (mv !== null) modes[m] = mv; } ext.modes = modes; const def = defaultModeName(v, ds.collections); if (def !== undefined && modes[def] !== undefined) ext.defaultMode = def; }
    // …and each composed mode's opacity half beside it (null-prototype for the same reason as `modes`).
    if (modeKeys.length > 1 && modeKeys.some((m) => isComposed(values[m]))) {
      const byMode: Record<string, DtcgOpacity> = nullProto();
      for (const m of modeKeys) { const o = dtcgOpacity(values[m], aliasRef); if (o !== undefined) byMode[m] = o; }
      ext.modeOpacity = byMode;
    }
    // The key is the variable's identity (the name is not unique — see planIds), so it travels with
    // the token: a consumer can always get back from an emitted name to the one Figma variable.
    if (typeof v.key === "string" && v.key) ext.key = v.key;
    for (const { extension, mode, value } of extensionOverrides(v)) {
      const dv2 = dtcgValue(v.type, webNumber(v, value), colorProfile, dimension, aliasRef);
      if (dv2 === null) continue;
      const overrides = (ext.extensionOverrides ??= nullProto());
      const layer = (overrides[brands.label(extension.collection, extension.collectionKey)] ??= { modes: nullProto() });
      layer.modes[mode] = dv2;
      const o = dtcgOpacity(value, aliasRef);
      if (o !== undefined) (layer.modeOpacity ??= nullProto())[mode] = o;
    }
    if (isSentinel(v, bv)) ext.sentinel = { figmaValue: bv, meaning: "fully rounded — emitted as the platform idiom" };
    if (v.scopes && v.scopes.length) ext.scopes = v.scopes;
    // A `number` token says nothing about its scale; Figma's opacities are 0–100, not DTCG/CSS's 0–1.
    if (cls === "percent") ext.unit = "percent";
    if (v.codeSyntax && Object.keys(v.codeSyntax).length) ext.codeSyntax = v.codeSyntax;
    if (v.type === "BOOLEAN") ext.originalType = "boolean"; // marks a boolean coerced to a string token
    // Vendor key `figma.com` — the namespace the DTCG Resolver Module's own examples and Figma's native
    // export use (not the reverse-DNS `com.figma`). Modes are kept here as data-preserving metadata so
    // ONE file still carries everything; the spec-blessed portable theming mechanism is the Resolver
    // Module (per-mode files), emitted alongside by toResolver() — the two are kept in sync by the
    // shared buildTree/dtcgValue path, and the round-trip is asserted in test/design-to-code.test.ts.
    if (Object.keys(ext).length) leaf.$extensions = { "figma.com": ext };
    node[leafKey] = leaf;
  }
  return root;
}

// `notes` (internal): when given, name collisions are collected there as objects so emitTokens can
// report each colliding SET once across every output; otherwise they are formatted into `warnings`.
function toDTCG(designSystem: TokensDoc | null | undefined, warnings?: string[], opts?: EmitOpts, notes?: CollisionNote[]): DtcgGroup {
  const warn = (m: string): void => { if (warnings) warnings.push(m); };
  const collections = designSystem?.collections;
  const plan = dtcgPlan(designSystem);
  const tree = buildTree(designSystem, warn, opts, (v) => baseValue(v, collections), true, plan);
  if (notes) notes.push(...plan.notes);
  else for (const m of collisionMessages(plan.notes, opts)) warn(m);
  return tree;
}

// A number's CSS unit, by its class (variable-class.ts): '%' for an opacity percentage, px for a length, none otherwise.
function numberUnit(variable: Variable, opts?: UnitOpts): string {
  const cls = classifyVariable(variable, opts);
  return cls === "percent" ? "%" : isLengthClass(cls) ? "px" : "";
}
// Figma clamps an out-of-range opacity itself (Help Center,
// https://help.figma.com/hc/en-us/articles/14506821864087): "If the number variable has a negative
// value, the opacity will default to 0%. If the number variable has a value greater than 100, the
// opacity will default to 100%." The CSS does the same (and color-mix() REQUIRES 0%–100%); lintNames
// reports every clamp, and tokens.dtcg.json keeps the verbatim number. The clamp itself is color.ts
// clampOpacityPct — the one implementation every emitter and checker shares.
const pctOutOfRange = (n: number): boolean => n < 0 || n > 100;
// `s` is a number's CSS text ("40", "-5", "12.5"); in range it is kept verbatim.
const cssPercent = (s: string): string => (pctOutOfRange(Number(s)) ? String(clampOpacityPct(Number(s))) : s) + "%";
// Does v's custom property hold a percentage in EVERY mode? An opacity-scoped FLOAT whose values are
// numbers, or aliases to such a FLOAT — every variable its aliases reach, in any mode (a custom property
// chains in every mode at once), through the SAME targets the emitter named them with; a dangling alias or a
// cycle is no percentage. A composed colour may only put `var(--x)` in color-mix()'s <percentage> slot when
// this holds — a `40px` or a bare `0.4` there makes the whole declaration invalid at computed-value time.
function cssPercentVar(plan: IdPlan, v: Variable | null, opts: UnitOpts | undefined): boolean {
  if (!v) return false;
  const { vars, complete } = plan.vars.closure(v);
  return complete && vars.every((x) => {
    const vals = Object.values(x.values || {}).filter((val) => val !== undefined);
    return classifyVariable(x, opts) === "percent" && vals.length > 0 && vals.every((val) => isAlias(val) || typeof val === "number" || (typeof val === "string" && NUMERIC_TEXT.test(val)));
  });
}

// A value -> CSS text. Reference -> var(); color -> hex; number -> `${n}${unit}` (a 0 length stays
// unitless; a percentage is clamped and always carries its `%`, so `0%` is still an <alpha-value> and a
// color-mix() percentage). `pctRef(name)`: does that alias target's custom property hold a percentage
// (cssPercentVar)? Without it, no opacity alias is trusted.
// Composed colour: the colour mixed with `transparent` at the opacity —
//   color-mix(in srgb, <var(--colour) | #hex> <N% | var(--opacity)>, transparent)
// color-mix() mixes in premultiplied alpha, so this keeps the colour's channels and multiplies its alpha
// by the opacity; MDN's own "adding transparency" example is exactly `color-mix(in srgb, var(--base)
// 25%, transparent)`, and it notes this works "even if the color is already non-opaque"
// (https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix). The <percentage> slot takes
// 0%–100%, which is why every opacity percentage here is clamped; `var(--opacity)` substitutes that
// token's `N%` (https://developer.mozilla.org/en-US/docs/Web/CSS/var — "instead of any part of a value").
// alpha × opacity/100 is an INFERENCE: Figma documents the 0–100 range but not how the opacity combines
// with a colour whose own alpha is < 1; multiplying is what every other alpha stack does.
// An opacity alias whose target is not a percentage (a px/bare FLOAT) leaves the colour half only —
// lintNames reports it (never silent).
// `type`: only a COLOR's hex is written as a colour (`#123` -> `#112233`); a STRING's is text, kept as it is.
function cssValue(type: VariableType, raw: VariableValue, unit: string, ref?: (name: string) => string, pctRef?: (name: string) => boolean): string {
  if (isAlias(raw)) return "var(" + (ref ? ref(raw.aliasOf) : cssVarName(raw.aliasOf)) + ")";
  if (isComposed(raw)) {
    const { color, opacity } = raw.composed;
    const c = cssValue("COLOR", color, "", ref);
    const pct = isAlias(opacity) ? (pctRef && pctRef(opacity.aliasOf) ? cssValue("FLOAT", opacity, "", ref) : null) : cssPercent(String(opacity));
    return pct === null ? c : `color-mix(in srgb, ${c} ${pct}, transparent)`;
  }
  const e = type === "COLOR" && isHexish(raw) ? normHex(raw) : null;
  if (e) return e;
  const fmtNum = (s: string): string => (unit === "%" ? cssPercent(s) : s === "0" ? "0" : unit ? s + unit : s); // 0 stays unitless; String(0) === "0"
  if (typeof raw === "number") return fmtNum(String(raw));
  if (typeof raw === "string" && NUMERIC_TEXT.test(raw)) return fmtNum(raw); // string-number FLOAT
  if (typeof raw === "boolean") return String(raw);
  if (typeof raw === "string") return cssEscapeText(raw); // arbitrary STRING token -> escape CSS breakout chars
  return String(raw);
}

// The tokens.css plan: one custom property per distinct variable (see planIds).
function cssPlan(designSystem: TokensDoc | null | undefined): IdPlan {
  const ds: TokensDoc = designSystem || {};
  return planIds(ds.variables || [], (v) => (segs(v.name).length ? cssVarName(v.name) : null), (id, s) => disambiguated(id, s, "css"), ds.collections, "tokens.css",
    (v) => cssVarName(v.name) === "--" + segs(v.name).join("-"));
}

// --- non-default modes: one block per (collection, mode) -----------------------------------------
// Figma selects a mode PER COLLECTION. Keying the blocks by mode NAME alone flipped every collection that
// has a "Dark" at once. So lines are grouped by (collection, mode). A mode name only one
// collection has a block for keeps the plain `[data-theme="<mode>"]` (the usual single-theme file is
// unchanged); when two or more collections have a block for the same name, each gets
// `[data-theme-<collection slug>="<mode>"]`, a slug two collections share gets `-<first 8 of its key>`,
// and ONE warning per clashing name says which attributes to set.
/** What a block's selector is scoped by — handed to opts.selector. */
export interface ModeScope { collection: string | undefined; attribute: string }
interface ModeScopePlan {
  /** the extended collections' values `v` gets a line for: not those of a brand the export does not list, which would
   *  land under the selector of the one it does list by that name */
  overridesOf: (v: Variable) => ReturnType<typeof extensionOverrides>;
  /** the extended collections `v` has values in, overridden or inherited; `via`: those between one and `v`'s collection,
   *  from the nearest that overrides `v` on (one that does not passes on what its own parent has). Without those that
   *  inherit through more than MAX_VIA, which a warning names. */
  brandsOver: (v: Variable) => Array<{ group: string; modes: readonly string[]; via: readonly string[] }>;
  /** the brand modes that are a view of `v`'s collection in Figma: each belongs to one mode of it (see BrandMode). Not
   *  those of a brand the export does not say this for, which brandsOver has. */
  brandModesOf: (v: Variable) => readonly BrandMode[];
  /** how many extended collections `group` has between it and a plain one, when brandModesOf has its modes (else 0): its own block comes after theirs */
  depthOf: (group: string) => number;
  groupOf: (v: Variable) => string;
  scope: (group: string, mode: string) => ModeScope;
  /** the modes `v`'s collection can be switched to and back: its default, and the others (none: it has one mode) */
  modesOf: (v: Variable) => { def: string | undefined; others: string[] };
  /** where the default mode is set again inside another mode's section: the attributes the collection's other modes use,
   *  except a plain `data-theme` whose value would name another collection's mode too (the collection's own attribute then) */
  defaultScopes: (group: string, mode: string) => ModeScope[];
  /** every collection that has an attribute of its own, in the export's order */
  attributes: Array<{ collection: string; attribute: string }>;
  warnings: string[];
}
/** One mode of an extended collection as Figma has it: a view of the collection it extends in ONE of that collection's
 *  modes (`parentModeId`; the export's `parentModes`), so picking it picks that mode too. `up`: the modes of the
 *  extended collections it inherits through, nearest first; `rootMode`: the mode of the plain collection at the top. */
interface BrandMode { group: string; mode: string; up: ReadonlyArray<{ group: string; mode: string }>; rootMode: string }
// A brand's rules double with each brand it inherits a variable through (themeBlocks' placesOf). Past this many it gets
// none, and a section in it keeps the value of the section around it.
const MAX_VIA = 3;
// Which collection a variable belongs to. Variables carry only the collection NAME, and real exports have
// two collections of one name (a single-mode "Spacing" and a Desktop/Tablet/Mobile "Spacing"): among
// same-named collections, the one declaring every mode the variable has values for.
// Limit: two same-named collections with the SAME mode list and no collection key on the variable cannot be
// told apart — their variables all land in the first one.
function collectionOf(v: Variable, collections: readonly VariableCollection[]): VariableCollection | undefined {
  const named = collections.filter((c) => c.name === v.collection);
  if (named.length <= 1) return named[0];
  const byKey = v.collectionKey ? named.find((c) => c.key === v.collectionKey) : undefined;
  if (byKey) return byKey;
  const modes = Object.keys(v.values || {});
  return named.find((c) => modes.every((m) => (c.modes || []).includes(m))) ?? named[0];
}
// The (collection, mode) pairs that emit a block: exactly the condition toCSS/toTailwind emit a line on
// (a defined, non-default value that differs from the emitted base). theme.css plans off the same list
// as tokens.css, so the two files always agree on every block's selector.
function planModeScopes(designSystem: TokensDoc | null | undefined): ModeScopePlan {
  const collections = (designSystem && designSystem.collections) || [];
  const vars = (designSystem && designSystem.variables) || [];
  const brands = brandsOf(designSystem);
  const overridesOf = (v: Variable): ReturnType<typeof extensionOverrides> => extensionOverrides(v).filter((o) => brands.listed(o.extension));
  const groupIds = new Map<VariableCollection, string>();
  collections.forEach((c, i) => groupIds.set(c, "c" + i));
  const groupOf = (v: Variable): string => { const c = collectionOf(v, collections); return c ? groupIds.get(c) ?? "" : ""; };
  const collOfGroup = new Map<string, VariableCollection>();
  for (const [c, id] of groupIds) collOfGroup.set(id, c);
  const groupsPerMode = new Map<string, string[]>();
  // Shared = DECLARED by several collections (each collection's modes minus its default), not "has a
  // differing value today": otherwise one designer edit to a value flips the next pull from
  // [data-theme="Dark"] to [data-theme-<collection>="Dark"] with no change to the modes. A collection
  // counts once it has ANY emittable variable — whichever record tokens.css's or theme.css's plan keeps
  // as canonical, its group is in this list, so neither file can fall back to a bare selector for it.
  // The no-collection group ("") declares the non-default modes its variables have values for.
  const modesIn = (g: string, v: Variable): { def: string | undefined; others: string[] } => {
    const c = collOfGroup.get(g);
    const def = c ? c.default ?? (c.modes || [])[0] : defaultModeName(v, collections);
    return { def, others: (c ? c.modes || [] : Object.keys(v.values || {})).filter((m) => m !== def) };
  };
  // An extended collection always has its own attribute, and never counts as sharing a mode name: it inherits its
  // parent's mode names, so counting it would flip the parent's plain [data-theme="Dark"] for every file with a brand.
  const isExtended = (g: string): boolean => collOfGroup.get(g)?.extended === true;
  const overrideCount = new Map<string, number>();
  const defaultOf = new Map<string, Set<string>>(); // default mode name -> the groups with other modes to come back from
  for (const v of vars) {
    if (!segs(v.name).length || !emitted(v)) continue;
    for (const { extension } of overridesOf(v)) {
      const g = groupOf(extensionRow(v, extension));
      overrideCount.set(g, (overrideCount.get(g) ?? 0) + 1);
    }
    if (baseValue(v, collections) === undefined) continue;
    const g = groupOf(v);
    if (isExtended(g)) continue;
    const { def, others } = modesIn(g, v);
    if (def !== undefined && others.length) getOrInit(defaultOf, def, () => new Set()).add(g);
    for (const m of others) {
      const list = getOrInit(groupsPerMode, m, () => []);
      if (!list.includes(g)) list.push(g);
    }
  }
  // One attribute per collection that is ever qualified, the same for all its modes.
  const qualified = new Set<string>();
  for (const list of groupsPerMode.values()) if (list.length > 1) for (const g of list) qualified.add(g);
  for (const g of collOfGroup.keys()) if (isExtended(g)) qualified.add(g);
  const nameOf = (g: string): string | undefined => collOfGroup.get(g)?.name;
  const slugOf = (g: string): string => suffixSlug(nameOf(g) ?? "no collection") || "collection";
  const slugCount = new Map<string, number>();
  const attrOf = new Map<string, string>();
  const used = new Set<string>();
  const nameAttrs = (groups: Iterable<string>): void => {
    const list = [...groups];
    for (const g of list) slugCount.set(slugOf(g), (slugCount.get(slugOf(g)) ?? 0) + 1);
    for (const g of list) {
      const slug = slugOf(g);
      const c = collOfGroup.get(g), key = c?.key;
      let attr = "data-theme-" + slug + ((slugCount.get(slug) ?? 0) > 1 && key ? "-" + suffixSlug((c.extended && brands.tag(c.name, key)) || keyTag(key)) : "");
      for (let n = 2; used.has(attr); n++) attr = "data-theme-" + slug + "-" + n; // no key to tell them apart
      used.add(attr);
      attrOf.set(g, attr);
    }
  };
  nameAttrs(qualified);
  const isShared = (m: string): boolean => (groupsPerMode.get(m) || []).length > 1;
  // A default mode's name that another collection has too cannot be a plain data-theme value: setting one collection
  // back would set the other as well. Named after `qualified`, so no attribute above changes.
  const plainModes = (g: string): boolean => [...groupsPerMode].some(([m, list]) => list.includes(g) && !isShared(m));
  const sharedDefault = (g: string, m: string): boolean =>
    [...(defaultOf.get(m) || []), ...(groupsPerMode.get(m) || [])].some((o) => o !== g);
  const ownDefault = new Map<string, string[]>(); // such a mode name -> its collections
  for (const [m, groups] of defaultOf) for (const g of groups) if (plainModes(g) && sharedDefault(g, m)) getOrInit(ownDefault, m, () => []).push(g);
  nameAttrs(new Set([...ownDefault.values()].flat().filter((g) => !attrOf.has(g))));
  const warnings: string[] = [];
  for (const [m, list] of groupsPerMode) {
    if (list.length < 2) continue;
    const label = (g: string): string => nameOf(g) ?? "(no collection)";
    warnings.push(`mode '${m}' exists in ${list.length} collections (${list.map(label).join(", ")}); their blocks are scoped per collection instead of [data-theme="${m}"]: set ${list.map((g) => `${attrOf.get(g) ?? "data-theme"}="${m}"`).join(" / ")} on the element that picks each collection's mode`);
  }
  for (const [m, list] of ownDefault) {
    const attrs = list.map((g) => `${attrOf.get(g) ?? "data-theme"}="${m}"`).join(" / ");
    warnings.push(`default mode '${m}' is also a mode of another collection: to go back to it inside a section in another mode, set ${attrs}, not data-theme="${m}"`);
  }
  const scope = (g: string, m: string): ModeScope => {
    return { collection: nameOf(g), attribute: isShared(m) || isExtended(g) ? attrOf.get(g) ?? "data-theme" : "data-theme" };
  };
  const defaultScopes = (g: string, m: string): ModeScope[] => {
    const attrs = new Set<string>();
    for (const [other, list] of groupsPerMode) {
      if (!list.includes(g)) continue;
      attrs.add(isShared(other) || sharedDefault(g, m) ? attrOf.get(g) ?? "data-theme" : "data-theme");
    }
    // None: the collection declares no other mode, though a variable of it has a value for one.
    return attrs.size ? [...attrs].map((attribute) => ({ collection: nameOf(g), attribute })) : [scope(g, m)];
  };
  // Each extended collection's chain of parents, up to the first plain one (`root`; undefined: the export does not say).
  const parentOf = (c: VariableCollection): VariableCollection | undefined => {
    const byKey = c.parentKey ? collections.find((o) => o.key === c.parentKey) : undefined;
    const named = collections.filter((o) => o !== c && o.name === c.parent);
    return byKey ?? (named.length === 1 ? named[0] : undefined);
  };
  const lineages = collections.filter((c) => c.extended === true).map((c) => {
    const chain = new Set([c]);
    let up = parentOf(c);
    for (; up?.extended === true && !chain.has(up); up = parentOf(up)) chain.add(up);
    const [group = "", ...via] = [...chain].map((x) => groupIds.get(x) ?? "");
    return { group, modes: c.modes || [], via, root: up && up.extended !== true ? groupIds.get(up) : undefined };
  });
  // Which mode of the collection it extends each brand mode belongs to, up to the plain collection: from parentModes.
  // Null when the export does not say it for every mode on the way (an older export has no parentModes; a parent that
  // was not read leaves a raw mode id there; a parent that cannot be told from another of its name): never a guess.
  const viewsOf = new Map<VariableCollection, Map<string, BrandMode> | null>();
  const viewOf = (c: VariableCollection): Map<string, BrandMode> | null => {
    const known = viewsOf.get(c);
    if (known !== undefined) return known;
    viewsOf.set(c, null); // a brand that is its own ancestor ends here
    const parent = parentOf(c), group = groupIds.get(c) ?? "", parentGroup = parent ? groupIds.get(parent) ?? "" : "";
    const above = !parent ? null : parent.extended === true ? viewOf(parent) : undefined; // undefined: the plain collection
    const view = new Map<string, BrandMode>();
    for (const mode of c.modes || []) {
      const to = c.parentModes && Object.hasOwn(c.parentModes, mode) ? c.parentModes[mode] : undefined;
      if (!parent || above === null || to === undefined || !(parent.modes || []).includes(to)) return null;
      const up = above?.get(to);
      if (above !== undefined && !up) return null;
      view.set(mode, up ? { group, mode, up: [{ group: parentGroup, mode: to }, ...up.up], rootMode: up.rootMode } : { group, mode, up: [], rootMode: to });
    }
    viewsOf.set(c, view);
    return view;
  };
  const extendedOnes = collections.filter((c) => c.extended === true);
  const resolved = new Set(extendedOnes.filter((c) => viewOf(c) !== null).map((c) => groupIds.get(c) ?? ""));
  const brandModesByRoot = new Map<string, BrandMode[]>();
  for (const [i, c] of extendedOnes.entries()) {
    const root = lineages[i]?.root, view = viewOf(c);
    if (root !== undefined && view) getOrInit(brandModesByRoot, root, () => []).push(...view.values());
  }
  const depthOf = (g: string): number => (resolved.has(g) ? lineages.find((l) => l.group === g)?.via.length ?? 0 : 0);
  const heirsOf = (v: Variable): typeof lineages => {
    const g = groupOf(v), views = new Set((v.extensions || []).filter((e) => brands.listed(e)).map((e) => groupOf(extensionRow(v, e))));
    const overriding = new Set(overridesOf(v).map((o) => groupOf(extensionRow(v, o.extension))));
    return lineages.filter((l) => !resolved.has(l.group) && (l.root === undefined ? views.has(l.group) : l.root === g)).map((l) => {
      const nearest = l.via.findIndex((b) => overriding.has(b));
      return { ...l, via: nearest < 0 ? [] : l.via.slice(nearest) };
    });
  };
  // What a brand's attribute does, one line per brand. With the export's parentModes a mode of it is all of the parent mode
  // it belongs to in Figma, so the attribute alone says the section's colours; without them its inherited values follow
  // the parent collection's blocks around the section, as they always did, and that is said when it can show.
  const manyModes = (c: VariableCollection | undefined): boolean => (c?.modes || []).length > 1;
  // …and has a variable whose value is not the same in all of them: only then can a section show one mode's values where
  // Figma shows another's (a collection without variables, or with the same values in every mode, gives nothing to differ
  // by). A brand on the way has its values in its parent's variables: its modes alone say it.
  const differs = (c: VariableCollection): boolean => {
    const g = groupIds.get(c), modes = c.modes || [];
    return modes.length > 1 && (c.extended === true || vars.some((v) => groupOf(v) === g && new Set(modes.map((m) => JSON.stringify(v.values?.[m] ?? null))).size > 1));
  };
  const brandLine = (c: VariableCollection | undefined, g: string, n: number): string | null => {
    const named = `extended collection '${c?.name ?? nameOf(g) ?? "(no collection)"}' overrides ${n} value(s) under [${attrOf.get(g) ?? "data-theme"}="<mode>"]: set that attribute on the element that picks the collection`;
    const view = c?.extended === true ? viewOf(c) : null;
    if (c && view) {
      const root = lineages.find((l) => l.group === g)?.root, rootColl = root === undefined ? undefined : collOfGroup.get(root);
      if (!n && !manyModes(rootColl)) return null; // nothing of it is in the files
      const belongs = [...view.values()].map((b) => `${b.mode}: ${b.rootMode}`).join(", ");
      return `${named}; each mode of it also has the values of the mode of '${rootColl?.name ?? c.parent ?? "its parent"}' it belongs to in Figma (${belongs}), whatever theme is set around the section, so the section needs no other attribute`;
    }
    // Its chain as far as the export has it: when a collection on it has several modes (or is not there), which one a brand mode belongs to shows.
    const chain: VariableCollection[] = [];
    for (let up = c?.extended === true ? parentOf(c) : undefined; up && !chain.includes(up); up = up.extended === true ? parentOf(up) : undefined) chain.push(up);
    const shows = c?.extended === true && (!chain.length || chain.at(-1)?.extended === true || chain.some(differs));
    // One that overrides nothing has nothing in the files, so its attribute does nothing: said where a mode of it would show.
    if (!n) return shows ? `extended collection '${c?.name ?? nameOf(g) ?? "(no collection)"}' overrides nothing, and this export does not say which mode of the parent each of its modes belongs to (parentModes), so the files have nothing for it: a section that sets [${attrOf.get(g) ?? "data-theme"}="<mode>"] shows the theme set around it where Figma shows that mode's own. Pull again with the current plugin, or set the parent's attribute on the section` : null;
    return `${named}; inherited values keep following the parent collection's own blocks` + (shows
      ? `: this export does not say which mode of the parent each of its modes belongs to (parentModes), so a section in one of them shows the theme set around it where Figma shows that mode's own. Pull again with the current plugin, or set the parent's attribute beside it`
      : "");
  };
  // Those with overrides in the order they are first used, as before; then the ones that only pick their parent mode.
  for (const [g, n] of overrideCount) { const w = brandLine(collOfGroup.get(g), g, n); if (w !== null) warnings.push(w); }
  for (const c of extendedOnes) { const g = groupIds.get(c) ?? "", w = overrideCount.has(g) ? null : brandLine(c, g, 0); if (w !== null) warnings.push(w); }
  const brandsOver: ModeScopePlan["brandsOver"] = (v) => heirsOf(v).filter((l) => l.via.length <= MAX_VIA);
  const tooDeep = new Map<string, number>(); // such a brand -> how many variables it has no rule for
  for (const v of vars) {
    if (!segs(v.name).length || !emitted(v) || !overridesOf(v).length) continue;
    const own = new Set(overridesOf(v).map((o) => groupOf(extensionRow(v, o.extension)) + "\u0000" + o.mode));
    for (const l of heirsOf(v)) if (l.via.length > MAX_VIA && l.modes.some((m) => !own.has(l.group + "\u0000" + m))) tooDeep.set(l.group, (tooDeep.get(l.group) ?? 0) + 1);
  }
  for (const [g, n] of tooDeep) {
    warnings.push(`extended collection '${nameOf(g) ?? "(no collection)"}' ([${attrOf.get(g) ?? "data-theme"}]) inherits ${n} variable(s) through more than ${MAX_VIA} other extended collections: in tokens.css/theme.css, a section in a mode of it that does not override one of them keeps the value of the section around it`);
  }
  return { groupOf, overridesOf, brandsOver, brandModesOf: (v) => brandModesByRoot.get(groupOf(v)) ?? [], depthOf, scope, modesOf: (v) => modesIn(groupOf(v), v), defaultScopes, attributes: [...attrOf].map(([g, attribute]) => ({ collection: nameOf(g) ?? "(no collection)", attribute })), warnings };
}

// --- the mode blocks of tokens.css and theme.css -------------------------------------------------
// The browser substitutes a var() on the element that DECLARES the property; what is inherited is the result. So an
// alias declared at :root alone keeps its :root value inside a section that switches what it points at. Every alias is
// therefore declared again on each element that switches a variable it reaches:
//   · one with the same value in every mode: `[…="Light"], […="Dark"] { --alias: var(--x); }`.
//   · one with modes or brand overrides of its own: which of its values holds there depends on the nearest element that
//     picks one, and a plain rule would put back its default. `@scope (<that mode>) to (<its other modes>)` asks exactly
//     that. A browser without @scope skips the rule, and such an alias keeps what it inherits.
// A brand mode that does not override a variable some brand mode does override picks a value too: the one the collections
// it extends have there, whatever brand section is around it. `:where([…="<brand mode>"]) { --x: … }` says it, under the
// same @scope when those collections have several values (which one holds is theirs to say). It lists every mode of the
// brands, so that all variables share it: `:where` weighs nothing, and a mode's own line wins on the same element.
// That is for a brand whose export does not say which mode of its parent each of its modes belongs to. When it does
// (planModeScopes' brandModesOf), a brand mode is what it is in Figma: ALL of that parent mode, with its overrides on top,
// whatever theme is set around the section (#501). Before, such a section had its overrides over the values of the theme
// around it, a mix Figma cannot show. So an element in a brand mode sets every variable that has more than one value:
//   · `:is([…="<brand mode>"], …) { --x: … }`, one block per mode of the plain collection, holds that mode's values for
//     the brand modes that belong to it. After the modes' own blocks, so a brand mode wins over a theme on one element.
//   · a brand's own block also lists, in `:is(…)`, the modes of the brands that extend it and belong to that mode. A
//     brand's blocks come after those of the brand it extends.
//   · a theme set INSIDE a brand's section puts the brand aside, as a layer that sets the parent collection's mode does
//     in Figma: it shows the parent's own values, with none of the brand's overrides. A variable that differs by theme
//     has a line in every theme's block already; one with a single value that a brand overrides gets its base under
//     `:is([…="<theme>"], …)` of all the collection's modes (`pin`), before the brand modes' blocks, so that a brand mode
//     still wins over a theme on one element.
// `:is()` weighs what its selectors weigh, so the order of the blocks alone decides; and it marks a selector that repeats
// values, which `seedTokens` therefore does not read as a mode's own (bridge/src/css-tokens.ts).
// And a section can go back to a mode inside another one, so a variable that differs in SOME mode has a line in each,
// the default's under `:root, […="<default>"]` (what :root says already; first, so every other mode still wins).
/** One value of a declaration: its CSS, and the properties it reads. */
interface DeclValue { css: string; deps: readonly string[] }
/** An element that picks one of a declaration's values: `key` names the (collection, mode). */
interface DeclState { key: string; group: string; brand: boolean; value: DeclValue }
/** An extended collection beside a declaration some brand overrides: `keys` are its modes without an override. */
interface DeclBrand { group: string; via: readonly string[]; all: readonly string[]; keys: readonly string[] }
interface ThemeBlocks {
  /** the declaration of `v` as `prop`, with `base` at the root; `value` writes one of its raw values */
  declare: (v: Variable, prop: string, base: VariableValue, value: (raw: VariableValue) => DeclValue) => void;
  /** a property of a Figma style: one value in every mode, declared again where a mode changes what it reads */
  declareFixed: (prop: string, value: DeclValue) => void;
  has: (prop: string) => boolean;
  /** the root lines, in the order declared; the styles' between their two comments (css-styles.ts) */
  root: () => string[];
  render: (selector?: EmitOpts["selector"]) => string;
}
/** Above the blocks of the parent modes' values for the brand modes that belong to them. */
const HEIR_NOTE = "/* A brand mode has the values of the parent mode it belongs to in Figma, whatever theme is set around it. */";
/** Above the block that puts a brand's overrides aside where a theme is set inside the brand's section. */
const PIN_NOTE = "/* A theme set inside a brand mode's section has the parent's own values, without the brand's overrides, as in Figma. */";
/** A mode's selector, and where its block stands in the cascade. */
interface Sel { css: string; rank: number; group: string | null }
const ROOT: Sel = { css: ":root", rank: -1, group: null };
function themeBlocks(scopes: ModeScopePlan): ThemeBlocks {
  type Block = { group: string; mode: string; kind: "default" | "mode" | "pin" | "heir" | "brand"; lines: string[] };
  // Five layers, in cascade order (the selectors are equally specific): defaults, modes, the base again in every mode of
  // a collection for what only its brands change (`pin`), the modes again for the brand modes that belong to them
  // (`heir`), then brand overrides.
  const layers = { default: new Map<string, Block>(), mode: new Map<string, Block>(), pin: new Map<string, Block>(), heir: new Map<string, Block>(), brand: new Map<string, Block>() };
  /** per collection with a `pin` block: its modes, the default first */
  const pinModes = new Map<string, Set<string>>();
  /** every brand mode that belongs to a mode of its parent, by key; and, per block, the brand modes that have its lines too */
  const views = new Map<string, BrandMode>(), heirs = new Map<string, Set<string>>();
  type Decl = { base: DeclValue; states: DeclState[]; brands: DeclBrand[] };
  const decls = new Map<string, Decl>();
  /** every brand mode a declaration has no override in -> its collection and name */
  const inheriting = new Map<string, { group: string; mode: string }>();
  /** The lines that say the base again in a mode: added last, so they move no block and no line before them. */
  const repeats: Array<() => void> = [];
  const line = (prop: string, value: DeclValue): string => `  ${prop}: ${value.css};`;

  const declare: ThemeBlocks["declare"] = (v, prop, base, value) => {
    const states: DeclState[] = [];
    const add = (kind: Block["kind"], group: string, mode: string, val: DeclValue): void => {
      // A Map keyed by (collection, mode), never a plain object: mode names are free-form designer strings, and one
      // named "__proto__" resolved to Object.prototype on a plain object and crashed the CLI half-way through writing.
      const key = group + "\u0000" + mode;
      getOrInit(layers[kind], key, () => ({ group, mode, kind, lines: [] })).lines.push(line(prop, val));
      states.push({ key, group, brand: kind === "brand", value: val });
    };
    const values = v.values || {}, baseStr = JSON.stringify(base), baseValueOf = value(base), group = scopes.groupOf(v);
    const { def, others } = scopes.modesOf(v);
    const differs = (m: string): boolean => values[m] !== undefined && JSON.stringify(values[m]) !== baseStr;
    const modes = [...new Set([...Object.keys(values), ...others])].filter((m) => m !== def);
    if (modes.some(differs)) {
      for (const m of modes) { const raw = values[m]; if (raw !== undefined && differs(m)) add("mode", group, m, value(raw)); }
      for (const m of modes) if (!differs(m)) repeats.push(() => add("mode", group, m, baseValueOf));
      if (def !== undefined) add("default", group, def, baseValueOf);
    }
    for (const { extension, mode, value: raw } of scopes.overridesOf(v)) add("brand", scopes.groupOf(extensionRow(v, extension)), mode, value(raw));
    const own = new Set(states.filter((s) => s.brand).map((s) => s.key));
    // A brand mode that belongs to a mode of this collection has that mode's value, or the override of the nearest brand
    // it inherits through: a state of this declaration like any other, whose line is the one of the block it is taken from.
    if (modes.some(differs) || own.size) {
      const at = (m: string): DeclValue => { const raw = values[m]; return raw !== undefined && m !== def && differs(m) ? value(raw) : baseValueOf; };
      const overridden = new Map(states.filter((s) => s.brand).map((s) => [s.key, s.value]));
      const rootModes = new Set<string>();
      for (const b of scopes.brandModesOf(v)) {
        const key = b.group + "\u0000" + b.mode;
        views.set(key, b);
        rootModes.add(b.rootMode);
        const heirKey = group + "\u0000" + b.rootMode;
        getOrInit(heirs, "heir\u0000" + heirKey, () => new Set()).add(key);
        if (own.has(key)) continue;
        const from = b.up.map((u) => u.group + "\u0000" + u.mode).find((k) => overridden.has(k));
        if (from !== undefined) getOrInit(heirs, "brand\u0000" + from, () => new Set()).add(key);
        states.push({ key, group: b.group, brand: true, value: (from !== undefined ? overridden.get(from) : undefined) ?? at(b.rootMode) });
      }
      for (const m of rootModes) getOrInit(layers.heir, group + "\u0000" + m, (): Block => ({ group, mode: m, kind: "heir", lines: [] })).lines.push(line(prop, at(m)));
      // One value in every mode, and a brand mode that is a view of this collection overrides it: an element that sets a
      // mode of this collection inside that brand's section has the base again (the brand is put aside there). Each mode
      // is a state of the declaration, so an alias of it is declared again there too.
      const said = new Set(scopes.brandModesOf(v).map((b) => b.group));
      if (!modes.some(differs) && def !== undefined && modes.length && states.some((s) => s.brand && own.has(s.key) && said.has(s.group))) {
        getOrInit(layers.pin, group, (): Block => ({ group, mode: def, kind: "pin", lines: [] })).lines.push(line(prop, baseValueOf));
        const all = getOrInit(pinModes, group, () => new Set([def]));
        for (const m of [def, ...modes]) { all.add(m); states.push({ key: group + "\u0000" + m, group, brand: false, value: baseValueOf }); }
      }
    }
    const brands = !own.size ? [] : scopes.brandsOver(v).map(({ group: g, modes: names, via }): DeclBrand => {
      const all = names.map((mode) => { const key = g + "\u0000" + mode; inheriting.set(key, { group: g, mode }); return key; });
      return { group: g, via, all, keys: all.filter((k) => !own.has(k)) };
    });
    decls.set(prop, { base: baseValueOf, states, brands: brands.some((b) => b.keys.length) ? brands : [] });
  };

  /** The (collection, mode) keys whose elements can change what `value` resolves to: those of every property it reaches. */
  const switchesOf = (value: DeclValue): Set<string> => {
    const seen = new Set<string>(), todo = [...value.deps], keys = new Set<string>();
    for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
      const d = seen.has(id) ? undefined : decls.get(id);
      seen.add(id);
      if (!d) continue;
      todo.push(...d.base.deps);
      for (const s of d.states) { keys.add(s.key); todo.push(...s.value.deps); }
      for (const b of d.brands) for (const k of b.keys) keys.add(k);
    }
    return keys;
  };

  const render = (selector: EmitOpts["selector"]): string => {
    for (const add of repeats.splice(0)) add();
    const text = (mode: string, sc: ModeScope): string => (selector ? selector(mode, sc) : `[${sc.attribute}="${cssAttrEscape(mode)}"]`);
    // A brand's blocks after those of the brand it extends (the sort keeps the order they were first used in otherwise).
    const brandBlocks = [...layers.brand.values()].map((b) => ({ b, depth: scopes.depthOf(b.group) })).sort((x, y) => x.depth - y.depth).map((x) => x.b);
    const blocks = [...layers.default.values(), ...layers.mode.values(), ...layers.pin.values(), ...layers.heir.values(), ...brandBlocks];
    const selectors = new Map<string, Sel>();
    const viewSel = (key: string): string => { const b = views.get(key); return b ? text(b.mode, scopes.scope(b.group, b.mode)) : ""; };
    let out = blocks.length ? "\n" + CSS_MODES_NOTE + "\n" : "";
    blocks.forEach((b, rank) => {
      if (b.kind === "pin") {
        // Every mode of the collection, in `:is()` like the other blocks that say a value again (seedTokens reads no mode there).
        const list = [...(pinModes.get(b.group) ?? [])].map((m) => {
          const css = (m === b.mode ? scopes.defaultScopes(b.group, m) : [scopes.scope(b.group, m)]).map((sc) => text(m, sc)).join(", ");
          if (!selectors.has(b.group + "\u0000" + m)) selectors.set(b.group + "\u0000" + m, { css, rank, group: b.group });
          return css;
        });
        out += `${rank ? "\n" : ""}${blocks[rank - 1]?.kind === "pin" ? "" : PIN_NOTE + "\n"}:is(${list.join(", ")}) {\n${b.lines.join("\n")}\n}\n`;
        return;
      }
      const key = b.group + "\u0000" + b.mode;
      // The brand modes that have these lines too, in `:is()`: it weighs the same, and seedTokens reads no mode in it.
      const also = [...(heirs.get((b.kind === "heir" ? "heir" : "brand") + "\u0000" + key) ?? [])].map(viewSel);
      const more = b.kind !== "heir" && b.kind !== "brand" || !also.length ? "" : `:is(${also.join(", ")})`;
      if (b.kind === "heir") { out += `${rank ? "\n" : ""}${blocks[rank - 1]?.kind === "heir" ? "" : HEIR_NOTE + "\n"}${more} {\n${b.lines.join("\n")}\n}\n`; return; }
      const list = b.kind === "default" ? scopes.defaultScopes(b.group, b.mode) : [scopes.scope(b.group, b.mode)];
      const css = list.map((sc) => text(b.mode, sc)).join(", ");
      selectors.set(key, { css, rank, group: b.group });
      out += `${rank ? "\n" : ""}${b.kind === "default" ? ":root, " : ""}${css}${more && ", " + more} {\n${b.lines.join("\n")}\n}\n`;
    });
    for (const [key, b] of views) {
      if (!selectors.has(key)) selectors.set(key, { css: viewSel(key), rank: selectors.size + blocks.length, group: b.group });
    }
    for (const [key, { group, mode }] of inheriting) {
      if (!selectors.has(key)) selectors.set(key, { css: text(mode, scopes.scope(group, mode)), rank: selectors.size, group });
    }
    const pickSel = (keys: Iterable<string>) => [...keys].flatMap((k) => { const x = selectors.get(k); return x ? [x] : []; }).sort((x, y) => x.rank - y.rank);
    const listOf = (sels: ReadonlyArray<{ css: string }>): string => sels.map((x) => x.css).join(", ");

    // One element can pick a mode of two collections (its own and a brand's), and <html> is :root too: the later
    // block wins there. So a root that also matches a later `to` is none (a limit does not end a scope on its own
    // root), and an element that also matches a later `from` is no limit.
    const except = (x: Sel, others: readonly Sel[]): string => {
      const later = others.filter((o) => o.rank > x.rank && o.group !== x.group);
      return later.length ? `${/,/.test(x.css) ? `:is(${x.css})` : x.css}:not(${listOf(later)})` : x.css;
    };
    const scopeOf = (from: readonly Sel[], to: readonly Sel[]): string => {
      const ends = to.map((t) => except(t, from));
      return `@scope (${from.map((f) => except(f, to)).join(", ")})` + (ends.length ? ` to (${ends.join(", ")})` : "");
    };
    /** Brands that inherit through the same collections, as one: `sel` is their modes without an override, which any
     *  block outranks, and `fixed` says there is only the base to inherit. */
    interface Heirs { via: readonly string[]; sel: Sel; all: string; fixed: boolean }
    const seenBy = (d: Decl, via: readonly string[]): DeclState[] => d.states.filter((s) => !s.brand || via.includes(s.group));
    const heirsOf = (d: Decl, brands: readonly DeclBrand[]): Heirs[] => {
      const byVia = new Map<string, DeclBrand[]>();
      for (const b of brands) getOrInit(byVia, b.via.join(), () => []).push(b);
      return [...byVia.values()].flatMap((list) => {
        const keys = list.flatMap((b) => b.keys), via = list[0]?.via ?? [];
        if (!keys.length) return [];
        return [{ via, sel: { css: listOf(pickSel(keys)), rank: ROOT.rank, group: null }, all: listOf(pickSel(list.flatMap((b) => b.all))), fixed: !seenBy(d, via).length }];
      });
    };
    /** Where `d` has `value`, as nested @scope preludes, one list per place. `via`: as the collection above a brand has
     *  it, so with the picks of those brands only. */
    const placesOf = (d: Decl, value: DeclValue, via?: readonly string[]): string[][] => {
      const states = via ? seenBy(d, via) : d.states, isBase = value.css === d.base.css;
      const heirs = heirsOf(d, via ? d.brands.filter((b) => via.includes(b.group)) : d.brands);
      const fixed = heirs.filter((h) => h.fixed).map((h) => h.sel), following = heirs.filter((h) => !h.fixed);
      const from = [...(isBase ? [ROOT, ...fixed] : []), ...pickSel(states.filter((s) => s.value.css === value.css).map((s) => s.key))];
      const to = [...(isBase ? [] : fixed), ...following.map((h) => h.sel), ...pickSel(states.filter((s) => s.value.css !== value.css).map((s) => s.key))];
      const picks = pickSel(states.map((s) => s.key));
      return [
        ...(from.length ? [[scopeOf(from, to)]] : []),
        ...following.flatMap((h) => {
          const inside = scopeOf([h.sel], [...heirs.filter((o) => o !== h).map((o) => o.sel), ...picks]);
          return placesOf(d, value, h.via).map((outer) => [...outer, inside]);
        }),
      ];
    };

    type Rules = Map<string, { scopes: readonly string[]; on: string; lines: string[] }>;
    const rules: Rules = new Map(), inherited: Rules = new Map();
    const again = (to: Rules, within: readonly string[], on: string, l: string): void => { getOrInit(to, [...within, on].join("\u0000"), () => ({ scopes: within, on, lines: [] })).lines.push(l); };
    for (const [prop, d] of decls) {
      if (!d.states.length) {
        const on = pickSel(switchesOf(d.base));
        if (on.length) again(rules, [], listOf(on), line(prop, d.base));
        continue;
      }
      const own = new Set([...d.states.map((s) => s.key), ...d.brands.flatMap((b) => b.keys)]);
      const values = new Map([d.base, ...d.states.map((s) => s.value)].map((v) => [v.css, v]));
      for (const h of heirsOf(d, d.brands)) {
        const on = `:where(${h.all})`;
        if (h.fixed) again(inherited, [], on, line(prop, d.base));
        else for (const value of values.values()) for (const place of placesOf(d, value, h.via)) again(inherited, place, on, line(prop, value));
      }
      for (const value of values.values()) {
        const on = pickSel([...switchesOf(value)].filter((k) => !own.has(k)));
        if (on.length) for (const place of placesOf(d, value)) again(rules, place, listOf(on), line(prop, value));
      }
    }
    const write = (r: { scopes: readonly string[]; on: string; lines: string[] }): string => {
      const pad = "  ".repeat(r.scopes.length);
      return r.scopes.map((sc, i) => `${"  ".repeat(i)}${sc} {\n`).join("") + `${pad}${r.on} {\n${r.lines.map((l) => pad + l).join("\n")}\n${pad}}\n`
        + r.scopes.map((_sc, i) => `${"  ".repeat(r.scopes.length - 1 - i)}}\n`).join("");
    };
    if (inherited.size) out += "\n/* A brand mode without an override has the value it inherits, also inside another brand mode's section. */\n" + [...inherited.values()].map(write).join("");
    if (rules.size) out += "\n/* Aliases, declared again where a mode changes what they point at: var() is resolved where it is declared. */\n" + [...rules.values()].map(write).join("");
    return out;
  };
  const fixed = new Set<string>();
  const root = (): string[] => {
    const of = (styles: boolean): string[] => [...decls].filter(([prop]) => fixed.has(prop) === styles).map(([prop, d]) => line(prop, d.base));
    return [...of(false), ...(fixed.size ? ["  " + CSS_STYLES_NOTE, ...of(true), "  " + cssStylesEnd(fixed.size)] : [])];
  };
  return { declare, declareFixed: (prop, value) => { fixed.add(prop); decls.set(prop, { base: value, states: [], brands: [] }); }, has: (prop) => decls.has(prop), root, render };
}

// The Figma styles, declared after the variables: `blocks` holds the variables' lines already, so a style points only at
// a property this file has, and only when every value that property can take has the form the style's own property needs
// (one mode with another unit would make the whole declaration invalid there).
function declareStyles(blocks: ThemeBlocks, plan: IdPlan, fontIds: ReadonlySet<string>, file: WebStyleEnv["file"], ds: TokensDoc | null | undefined, opts: EmitOpts | undefined): WebStyles {
  const text = opts?.textStyles ?? [], effects = opts?.effectStyles ?? [];
  if (!text.length && !effects.length) return { decls: [], warnings: [], legend: [] };
  const warnings: string[] = [];
  const isZero = (raw: VariableValue): boolean => (typeof raw === "number" || (typeof raw === "string" && NUMERIC_TEXT.test(raw))) && Number(raw) === 0;
  const hasForm = (v: Variable, id: string, form: BoundForm): boolean => {
    const { vars, complete } = plan.vars.closure(v);
    if (!complete) return false;
    // (a composed colour reaches its opacity's FLOAT: the value is a colour all the same)
    if (form === "color") return v.type === "COLOR" && vars.every((x) => x.type === "COLOR" || x.type === "FLOAT");
    if (form === "family") return fontIds.has(id);
    const unit = form === "number" ? "" : "px";
    if (!vars.every((x) => x.type === "FLOAT" && numberUnit(x, opts) === unit)) return false;
    // `calc(0 / 2)` is a number, which blur() does not take
    return form !== "half-length" || !vars.some((x) => [...Object.values(x.values || {}), ...extensionOverrides(x).map((o) => o.value)].some((raw) => raw !== undefined && isZero(raw)));
  };
  const holders = new Map<string, string>();
  for (const [v, id] of plan.canonical) if (blocks.has(id)) holders.set(id, `variable '${v.name}'`);
  const out = webStyles(text, effects, {
    file,
    bound: (name, form, who) => {
      const t = aliasTargetId(plan, name, null, (m) => warnings.push(m), who);
      if (!t || !blocks.has(t.id)) return { why: "missing" };
      return hasForm(t.v, t.id, form) ? { prop: t.id } : { why: "form" };
    },
    broken: (name) => { const v = plan.vars.target(name, null); return !v ? "missing" : plan.vars.closure(v).complete ? null : "loose"; },
    holders,
    family: fontFamilyValue,
    literalNote: modeBoundNotes(ds, warnings, "the value written"),
  });
  for (const d of out.decls) blocks.declareFixed(d.prop, d);
  return { ...out, warnings: [...warnings, ...out.warnings] };
}

// `notes` (internal): see toDTCG. `warnings`: what a style has that tokens.css cannot hold.
function toCSS(designSystem: TokensDoc | null | undefined, opts?: EmitOpts, notes?: CollisionNote[], warnings?: string[]): string {
  const collections = (designSystem && designSystem.collections) || [];
  const vars = (designSystem && designSystem.variables) || [];

  // Keyed by custom-property NAME, not pushed as lines. Two records of the SAME variable, or two
  // variables that resolve identically in every mode (seen live: three "Schemes/On Primary" with
  // distinct keys, 22 copies of one declaration), emit ONE declaration. Two variables that fold onto
  // one property and DIFFER each get their own property (planIds) — the browser's "last one wins"
  // is exactly the silent overwrite that once shipped `--spacing-space-4: 16px`.
  const plan = cssPlan(designSystem);
  if (notes) notes.push(...plan.notes);
  const ref = (referrer: Variable) => (name: string): string => { const t = aliasTargetId(plan, name, referrer); return t ? t.id : cssVarName(name); };
  const pctRef = (referrer: Variable) => (name: string): boolean => cssPercentVar(plan, aliasTarget(plan, name, referrer), opts);
  const blocks = themeBlocks(planModeScopes(designSystem));
  const fontNames = fontFamilyNames(plan, vars, opts);
  for (const v of vars) {
    if (!segs(v.name).length) continue; // skip empty names (would emit invalid `--:`)
    if (!emitted(v)) continue; // EASING/TIMING: no CSS value (toDTCG reports the skip)
    const varName = plan.canonical.get(v);
    if (varName === undefined) continue;
    const base = baseValue(v, collections);
    if (base === undefined) continue; // never emit `--x: undefined;`
    const unit = numberUnit(v, opts);
    const r = ref(v), p = pctRef(v);
    // A font-family STRING (the same test theme.css uses) is written as a font-family value, quoted when
    // it is not one identifier — `font-family: var(--Heading)` must not get `Inter Display 2` bare.
    const font = fontNames.format.has(varName);
    const val = (raw: VariableValue): string => (font && typeof raw === "string" ? cssFontFamily(raw, v.name) : cssValue(v.type, webNumber(v, raw), unit, r, p));
    blocks.declare(v, varName, base, (raw) => ({ css: val(raw), deps: aliasIds(plan, v, raw) }));
  }
  const styles = declareStyles(blocks, plan, fontNames.format, "tokens.css", designSystem, opts);
  if (warnings) warnings.push(...styles.warnings);
  const root = blocks.root();
  return (root.length ? ":root {\n" + root.join("\n") + "\n}\n" : "") + blocks.render(opts && opts.selector);
}

// --- Tailwind v4 theme ------------------------------------------------------------------------
//
// Why this exists: tokens.css is plain custom properties, which Tailwind does not turn into
// utilities, so without a generated `@theme` file a builder hand-writes one from the bound token names
// and two screens built in separate sessions disagree about what `--color-primary` is called.
//
// Tailwind v4 generates a utility from a theme variable's NAMESPACE (tailwindcss.com/docs/theme):
// `--color-*` -> bg-/text-/border-, `--spacing-*` -> p-/m-/gap-, `--radius-*` -> rounded-,
// `--text-*` -> text-<size>, `--font-*` -> font-. A Figma variable has to be filed under the right
// namespace or it produces a custom property nobody can reach from a class. A FLOAT that carries no
// unit (opacity, font-weight) matches no namespace; it is still emitted, so `var(--x)` works, but it
// generates no utility — the honest outcome, not a silent drop.
//
// Every generated variable sits under a `figma-` sub-namespace (`--radius-figma-xl`, `--spacing-
// figma-space-4`), because Tailwind v4's own scale lives in the SAME namespaces and an `@theme`
// variable of the same name REPLACES it: Figma's `XL` radius as `--radius-xl: 16px` would silently
// redefine `rounded-xl` (12px), and `--radius-l`/`--radius-s` would mint `rounded-l`/`rounded-s`,
// which Tailwind defines as the LEFT/START-corner shorthands. Figma names are free-form, so no finite
// list of Tailwind's defaults can be relied on; one prefix makes a collision impossible.
//
// Modes: `@theme` cannot be nested in a selector, so the default mode's values live there and every
// other mode reassigns the SAME custom properties in a plain `[data-theme="…"]` block (per collection
// when the name is shared — the same planModeScopes selectors as tokens.css). Tailwind's
// generated utilities read `var(--color-…)`, so they follow the override with no extra work.
// The namespace is decided here (twKind); the name itself is token-naming.ts tailwindVarName's.
const twName = (v: Variable, opts?: EmitOpts): string => tailwindVarName(v.name, twKind(v, opts));

// The namespace each class earns (variable-class.ts decides the class). A unitless FLOAT (opacity, weight) and a STRING
// that is no font family match no namespace.
const TW_KIND: Partial<Record<VariableClass, TwKind>> = { color: "color", length: "dimension", radius: "radius", fontSize: "fontSize", fontFamily: "fontFamily" };
function twKind(v: Variable, opts?: EmitOpts): TwKind | null {
  const cls = classifyVariable(v, opts);
  return (cls && TW_KIND[cls]) ?? null;
}

// A font family as a font-family VALUE: a family name that is not a single identifier ("Open Sans",
// "Inter Display 2") is quoted — unquoted, a name with a digit-led word is invalid and one with spaces
// only survives by accident of the identifier rules (CSS Fonts 4 §2.1.1: "Font family names that happen
// to be the same as a keyword value … must be quoted"; names with whitespace SHOULD be). A value that is
// already a list or already quoted ("Inter, sans-serif", "'Inter'") is the designer's CSS, left as is.
// A plain family name also gets a generic fallback (`"Inter Display 2", sans-serif`), so a page that has
// not loaded the font falls back to the right KIND of face instead of the browser's default serif. Only a
// LITERAL gets one — an alias stays a bare `var()` — so a chain carries at most one, and it follows the
// literal's own mode and extension values. `hint` (the variable's name) helps pick it.
// `escaped`: a character of the value was written as a CSS escape. Putting a name in quotes is none: `a(b` is `"a(b"`,
// the same text. lintNames asks this for a token written here, so its warning says what this function did.
function fontFamilyValue(raw: string, hint: string): { css: string; escaped: boolean } {
  const s = raw.trim();
  if (!s || /[,'"!]/.test(s) || GENERIC_FAMILY.test(s) || CSS_WIDE.test(s)) { const css = cssEscapeText(raw); return { css, escaped: css !== raw }; }
  const text = s.replace(/["\\\n\r\f]/g, hexEsc);
  const family = /^[A-Za-z_-][A-Za-z0-9_-]*$/.test(s) ? s : '"' + text + '"';
  return { css: family + ", " + genericFamily(s, hint), escaped: text !== s };
}
const cssFontFamily = (raw: string, hint: string): string => fontFamilyValue(raw, hint).css;
// The emitted declarations (plan ids) that hold a font family: every font-family token's, and every STRING
// along its alias chain (the literal it ends on is the family, in each mode). Per declaration, so two equal
// rows folded onto one property agree whichever of them is canonical.
// `chain`: every one of them (theme.css keeps these so a var() resolves). `format`: the ones written as a family
// with its fallback — all but a plain STRING some other, non-font token ALSO reads through an alias: that one keeps
// its plain value (a `grid-area: var(--x)` must not get `Inter, sans-serif`), and its font chain stays without one.
function fontFamilyNames(plan: IdPlan, vars: readonly Variable[], opts: EmitOpts | undefined): { chain: Set<string>; format: Set<string> } {
  const fonts = vars.filter((v) => classifyVariable(v, opts) === "fontFamily");
  const chain = new Set<string>(), fontIds = new Set<string>(), inChain = new Set<Variable>();
  for (const v of fonts) {
    const own = plan.id(v);
    if (own !== undefined) { chain.add(own); fontIds.add(own); }
    for (const t of plan.vars.closure(v).vars.slice(1)) {
      if (t.type !== "STRING") continue;
      inChain.add(t);
      const id = plan.id(t);
      if (id !== undefined) chain.add(id);
    }
  }
  const plainUse = new Set<string>();
  for (const r of vars) {
    if (fonts.includes(r) || inChain.has(r)) continue;
    for (const t of plan.vars.closure(r).vars.slice(1)) { const id = plan.id(t); if (id !== undefined) plainUse.add(id); }
  }
  const format = new Set<string>([...chain].filter((id) => fontIds.has(id) || !plainUse.has(id)));
  return { chain, format };
}
// CSS Fonts 4 §2.1.1 generic families (and the ui-* ones), which need no fallback of their own.
const GENERIC_FAMILY = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong)$/i;
// CSS-wide keywords (and the reserved `default`): `inherit, sans-serif` is an invalid font-family, so they stay bare.
const CSS_WIDE = /^(inherit|initial|unset|revert|revert-layer|default)$/i;
// A guess from the family and token names only: monospace for code faces, serif for a name that says serif
// (not sans) or a well-known serif family, else sans-serif (the common case for UI type). A designer who
// wants another can write the whole list as the variable's value.
// The family itself decides first; the token name only when the family says nothing ("Georgia" under a
// `Font/Code` token is still a serif; "Inter" under `Font/Mono` is taken at its token's word).
function genericFamily(family: string, name: string): string {
  return genericOf(family) ?? genericOf(name) ?? "sans-serif";
}
function genericOf(s: string): string | null {
  if (/\b(mono|monospace|code)\b|courier|consol|menlo|monaco/i.test(s)) return "monospace";
  if (/\bserif\b/i.test(s) && !/\bsans\b/i.test(s)) return "serif";
  if (/\b(times|georgia|garamond|baskerville|caslon|bodoni|didot|palatino|cambria|merriweather|lora|playfair)\b/i.test(s)) return "serif";
  if (/\bsans\b/i.test(s)) return "sans-serif";
  return null;
}

// The theme.css plan: one theme variable per distinct variable (see planIds).
const themePlan = (ds: TokensDoc | null | undefined, opts?: EmitOpts): IdPlan =>
  planIds((ds && ds.variables) || [], (v) => (segs(v.name).length ? twName(v, opts) : null), (id, s) => disambiguated(id, s, "css"), (ds && ds.collections) || [], "theme.css",
    (v) => /^[A-Za-z0-9-]+$/.test(segs(v.name).join("-")));
// → { text, utilities, tokens, warnings[] }. `warnings` carries the name collisions (the slug folds
// case and punctuation, so `Space 3` and `(Space 3)` land on one Tailwind name even though tokens.css
// kept them apart) unless the internal `notes` array is passed, as emitTokens does — plus the STRING
// tokens left out of theme.css and the per-collection mode scoping (both always).
function toTailwind(designSystem: TokensDoc | null | undefined, opts?: EmitOpts, notes?: CollisionNote[]): TailwindResult {
  const collections = (designSystem && designSystem.collections) || [];
  const vars = (designSystem && designSystem.variables) || [];
  const plan = themePlan(designSystem, opts);
  const warnings: string[] = [];
  if (notes) notes.push(...plan.notes);
  else warnings.push(...collisionMessages(plan.notes, opts));
  const scopes = planModeScopes(designSystem);
  const blocks = themeBlocks(scopes); // the same selectors and layers as tokens.css
  warnings.push(...scopes.warnings);
  // a STRING that is not a font family ("Semi Bold", a label) is not a usable value in @theme and
  // earns no utility, so it is left out — unless a font-family token aliases it (then the var() must resolve).
  // Decided per emitted declaration, not per variable: an equivalent row folded onto it keeps it too.
  const fontNames = fontFamilyNames(plan, vars, opts);
  const leftOut: string[] = [], respelled: Array<{ name: string; id: string }> = [];
  let utilities = 0;
  for (const v of vars) {
    if (!segs(v.name).length) continue;
    if (!emitted(v)) continue; // EASING/TIMING: no CSS value (toDTCG reports the skip)
    const name = plan.canonical.get(v);
    if (name === undefined) continue;
    const base = baseValue(v, collections);
    if (base === undefined) continue;
    const kind = twKind(v, opts);
    const font = fontNames.format.has(name);
    if (v.type === "STRING" && !kind && !fontNames.chain.has(name)) { if (!leftOut.includes(v.name)) leftOut.push(v.name); continue; }
    if (kind) utilities++;
    if (isRespelled(v.name)) respelled.push({ name: v.name, id: name });
    const unit = numberUnit(v, opts);
    // An alias must point at the TAILWIND name of its target (its own namespace, its own
    // disambiguated name), not the tokens.css one.
    const ref = (n: string): string => { const t = aliasTargetId(plan, n, v); return t ? t.id : tailwindVarName(n, null); };
    const pctRef = (n: string): boolean => cssPercentVar(plan, aliasTarget(plan, n, v), opts);
    const val = (raw: VariableValue): string => (font && typeof raw === "string" ? cssFontFamily(raw, v.name) : cssValue(v.type, webNumber(v, raw), unit, ref, pctRef));
    blocks.declare(v, name, base, (raw) => ({ css: val(raw), deps: aliasIds(plan, v, raw) }));
  }
  if (leftOut.length) {
    warnings.push(`theme.css leaves out ${leftOut.length} STRING token(s) that are not font families (${leftOut.slice(0, 4).map((n) => `'${n}'`).join(", ")}${leftOut.length > 4 ? `, … +${leftOut.length - 4} more` : ""}) — ` +
      "a value like 'Semi Bold' is not usable in @theme and generates no utility. They are kept in tokens.dtcg.json and tokens.css (written with --also-generic); scope a font-family STRING to FONT_FAMILY in Figma to get a --font-figma-* utility");
  }
  const styles = declareStyles(blocks, plan, fontNames.format, "theme.css", designSystem, opts);
  warnings.push(...styles.warnings);
  let out = '@import "tailwindcss";\n' +
    "/* GENERATED by Design Twin (tokens.js --web tailwind) — do not edit by hand; re-run after a token pull.\n" +
    "   Every design-system variable sits under a `figma-` name (rounded-figma-xl, p-figma-space-4, bg-figma-…),\n" +
    "   so Tailwind's own scale (rounded-xl, p-4, …) keeps its framework meaning. */\n" +
    (styles.legend.length ? `/* Figma styles, and the classes that give each one:\n${styles.legend.map((l) => `   ${l}\n`).join("")}*/\n` : "");
  const coded = respelled.filter((r) => isCoded(r.name));
  if (respelled.length) warnings.push(respelledNote("theme.css", respelled, "so that each makes a plain class name") + (coded.length ? " — the comment at the top of theme.css has the Figma name of each one written as code points (u…)" : ""));
  if (coded.length) out += `/* Names written as code points (u + hex), and what each is in Figma:\n${coded.map((r) => `   ${r.id.slice(r.id.indexOf(TW_PREFIX) + TW_PREFIX.length)}: ${commentText(r.name)}\n`).join("")}*/\n`;
  const theme = blocks.root();
  if (theme.length) out += "\n@theme {\n" + theme.join("\n") + "\n}\n";
  out += blocks.render();
  // every style line is a theme key Tailwind reads, so it counts on both sides
  const lines = styles.decls.length;
  return { text: out, utilities: utilities + lines, tokens: theme.length - (lines ? 2 : 0), warnings };
}

// --- DTCG Resolver Module (2025.10) -------------------------------------------------------------
// The mapping rests on the spec (designtokens.org/tr/2025.10/resolver/):
//   · the root MUST carry `version: "2025.10"` and `resolutionOrder`; the rest is optional.
//   · a set's `sources` merge in array order, last occurrence wins; a source is inline tokens or a
//     `{ "$ref": <RFC6901 JSON pointer / relative URI> }` to a file.
//   · a modifier MUST declare a `contexts` map (SHOULD have two or more, since one is the equivalent of
//     a set; MUST NOT be empty; a context MAY be an empty ARRAY) and MAY declare a `default` that MUST
//     match one of its keys.
//   · resolutionOrder: later entries override earlier ones; only it may reference a modifier.
//   · documents SHOULD be named `.resolver.json`.
//
// The Figma mapping, chosen to be the most conservative reading of the above:
//   collection            -> one SET holding that collection's DEFAULT-mode values (a file $ref).
//   collection with >1 mode -> additionally one MODIFIER named after the collection, whose contexts
//                           are its mode names and whose `default` is the collection's default mode.
//                           A context's file carries ONLY the tokens whose value differs from the
//                           default mode (exactly toCSS's dedup, JSON-equality against the EMITTED
//                           base) — so resolution = base set then context override, which is what
//                           "later in the array overrides" gives us. The default mode therefore
//                           differs in nothing and gets the empty array, no file.
//   single-mode collection -> set only, no modifier (a 1-context modifier is a set; tools SHOULD error).
//   collections of one name -> a set and a modifier each, "<name> (<key>)", told apart by collectionKey as brands are.
//   extended collection   -> a modifier whose contexts are its modes (each file holds ONLY that mode's overrides)
//                           (two brands of one name: each modifier is "<name> (<key>)")
//                           plus a default, empty context: the layer is off unless chosen, as in tokens.css.
//   resolutionOrder       -> every set, then every modifier. Sets are unconditional foundations;
//                           modifiers must be able to override them.
// Nothing here resolves aliases: "Aliases MUST NOT be resolved until this step" (after ordering), so
// `{a.b}` references are passed through verbatim, same as toDTCG.
const RESOLVER_VERSION = "2025.10";
const RESOLVER_SCHEMA = "https://www.designtokens.org/schemas/2025.10/resolver.json";
const RESOLVER_DIR = "tokens"; // set files live in <outDir>/tokens/, the resolver doc in <outDir>/

// RFC6901: `~` and `/` are the two characters a JSON pointer token must escape. Collection names are
// designer-supplied and routinely contain `/`, which would otherwise silently re-point the reference
// at a nested key that does not exist.
const ptrEsc = (s: string): string => String(s).replace(/~/g, "~0").replace(/\//g, "~1");

// File names come from DESIGNER-supplied collection/mode names, which may contain anything: spaces,
// `/`, `..`, emoji, leading dots. Fold to [a-z0-9._-] (another script spelled in ASCII: token-naming.ts) so a name can never escape <outDir>/tokens/ nor
// hide a file from a shell. Lowercased deliberately: "Light" and "light" are two names but ONE file on
// a case-insensitive filesystem (macOS APFS default), so folding case makes that collision visible to
// the collision check below instead of letting one mode silently overwrite the other.
function fileSlug(s: string | null | undefined, fallback: string): string {
  const out = asciiFold(String(s == null ? "" : s).trim()).toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-._]+|[-._]+$/g, "");
  return out || fallback;
}

function toResolver(designSystem: TokensDoc | null | undefined, warnings?: string[], opts?: EmitOpts): { resolver: ResolverDoc; files: Record<string, DtcgGroup> } {
  // Dedupe against warnings ALREADY collected (emitTokens shares one array with toDTCG): every token
  // problem toDTCG reports is re-derived here, once per set the token appears in. Reporting the same
  // sentence three times is noise, not evidence — but a NEW problem (a filename collision) still gets
  // through, so the never-silent guarantee holds.
  const seen = new Set(warnings || []);
  const warn = (m: string): void => { if (warnings && !seen.has(m)) { seen.add(m); warnings.push(m); } };

  const ds: TokensDoc = designSystem || {};
  const collections = ds.collections || [];
  const vars = ds.variables || [];

  // Group variables by collection: by its NAME, or, when plain collections with different keys have that name, by the
  // one collectionOf gives (its key, else its modes, as in tokens.css). Without two keys nothing says they are two
  // collections (an older export has none), so the name stays one group. An extended collection owns no variable.
  // A Map, not an object: the names are designer strings (`__proto__` is a legal collection name).
  const declared = new Map<string, VariableCollection>(), plain = new Map<string, VariableCollection[]>();
  for (const c of collections) {
    if (!c || c.name == null) continue;
    const name = String(c.name);
    if (!declared.has(name)) declared.set(name, c);
    if (c.extended === true) continue;
    const list = getOrInit(plain, name, () => []);
    if (!c.key || !list.some((o) => o.key === c.key)) list.push(c); // one collection listed twice is one
  }
  interface Group { name: string; /** the collection, when its name alone does not say which */ twin?: VariableCollection; vars: Variable[] }
  const groups = new Map<string | VariableCollection, Group>();
  for (const v of vars) {
    const name = String((v && v.collection) || ""), named = plain.get(name) ?? [];
    const twin = named.filter((c) => c.key).length > 1 ? collectionOf(v, named) : undefined;
    getOrInit(groups, twin ?? name, () => ({ name, ...ifDefined("twin", twin), vars: [] })).vars.push(v);
  }
  /** A same-named collection's short key for its file names: longer when another's key starts alike (as brandsOf's tag). */
  const twinTag = (name: string, key: string): string => {
    const others = (plain.get(name) ?? []).filter((o) => o.key !== key);
    let n = KEY_TAG_LEN;
    while (n < key.length && others.some((o) => o.key?.slice(0, n).toLowerCase() === key.slice(0, n).toLowerCase())) n++;
    return key.slice(0, n).toLowerCase();
  };
  // ONE plan over every variable: resolver sets are merged into one token namespace, so a set file
  // must use exactly the (disambiguated) paths tokens.dtcg.json uses. Its notes are toDTCG's to report.
  const plan = dtcgPlan(ds);

  // Reserve every emitted path case-insensitively; a sanitized name that lands on a taken path is
  // disambiguated with -2/-3 and REPORTED, never silently overwritten.
  const takenFiles = new Map<string, string>();
  function reserveFile(base: string, ext: string, owner: string): string {
    let candidate = `${RESOLVER_DIR}/${base}${ext}`, n = 1;
    while (takenFiles.has(candidate.toLowerCase())) {
      n += 1;
      const next = `${RESOLVER_DIR}/${base}-${n}${ext}`;
      warn(`resolver file '${candidate}' for ${owner} collides with ${takenFiles.get(candidate.toLowerCase())} after sanitizing the name — wrote '${next}' instead`);
      candidate = next;
    }
    takenFiles.set(candidate.toLowerCase(), owner);
    return candidate;
  }
  // Same rule for the `sets`/`modifiers` map keys, which are JSON-pointer targets: a duplicate key
  // would drop a whole set. The two namespaces are SEPARATE — per the spec's own editorial note, "it
  // is valid for a set to share a name with a modifier"; only duplicates inside one map (or inside
  // resolutionOrder, which we never write inline) are invalid.
  const takenKeys: Record<"set" | "modifier", Set<string>> = { set: new Set(), modifier: new Set() };
  function reserveKey(name: string, kind: "set" | "modifier"): string {
    let candidate = name, n = 1;
    while (takenKeys[kind].has(candidate)) { n += 1; const next = `${name} ${n}`; warn(`resolver ${kind} name '${candidate}' is already used — renamed to '${next}'`); candidate = next; }
    takenKeys[kind].add(candidate);
    return candidate;
  }

  // Null-prototype: keyed by COLLECTION NAMES / MODE NAMES, free-form designer strings arriving via
  // JSON.parse — which creates a real own "__proto__" key that a plain object would turn into a
  // prototype write (the mode silently vanishes). Same hardening as toDTCG/toCSS.
  const sets: Record<string, ResolverSet> = nullProto();
  const modifiers: Record<string, ResolverModifier> = nullProto();
  const files: Record<string, DtcgGroup> = nullProto();
  const resolutionOrder: ResolverRef[] = [];
  const modifierRefs: ResolverRef[] = [];

  for (const { name: collName, twin, vars: groupVars } of groups.values()) {
    const c = twin ?? declared.get(collName), twinKey = twin?.key || undefined; // one without a key keeps the plain name
    const label = twinKey ? sharedCollectionName(collName, twinKey) : collName || "tokens"; // variables with no collection still need a set name
    const fileBase = fileSlug(twinKey ? `${collName}-${twinTag(collName, twinKey)}` : label, "tokens");
    const figma = { collection: collName || null, ...ifDefined("collectionKey", twinKey) };
    const sub: TokensDoc = { ...ifDefined("colorProfile", ds.colorProfile), collections, variables: groupVars };

    // Base set: the SAME values toDTCG puts in $value (baseValue), so the two outputs agree by
    // construction rather than by two parallel implementations.
    const base = buildTree(sub, warn, opts, (v) => baseValue(v, collections), false, plan);
    if (!Object.keys(base).length) continue; // every token in the collection was skipped + reported

    const setName = reserveKey(label, "set");
    const setFile = reserveFile(fileBase, ".json", `set '${label}'`);
    files[setFile] = base;
    sets[setName] = { description: `${label} (default mode values)`, sources: [{ $ref: setFile }], $extensions: { "figma.com": figma } };
    resolutionOrder.push({ $ref: `#/sets/${ptrEsc(setName)}` });

    // Modes: the collection's declaration, plus any mode that only shows up in a variable's values
    // (the declaration can lag a per-variable dump). Union, so no mode is lost.
    const modes: string[] = [];
    for (const m of (c && c.modes) || []) if (!modes.includes(m)) modes.push(m);
    for (const v of groupVars) for (const m of Object.keys((v && v.values) || {})) if (!modes.includes(m)) modes.push(m);
    if (modes.length < 2) continue; // one context "is the equivalent of a set" — emit no modifier

    const contexts: Record<string, ResolverRef[]> = nullProto();
    let nonEmpty = 0;
    for (const m of modes) {
      // Per-VARIABLE default mode + dedup, mirroring toCSS exactly: compare against the value actually
      // emitted into the base set (baseValue), not against collection.default, so a variable missing
      // the collection's default mode still dedupes against what it really shipped.
      const tree = buildTree(sub, warn, opts, (v) => {
        const values = (v && v.values) || {};
        const def = defaultModeName(v, collections);
        if (m === def || values[m] === undefined) return SKIP;
        const bv = baseValue(v, collections, def);
        return JSON.stringify(values[m]) === JSON.stringify(bv) ? SKIP : values[m];
      }, false, plan);
      if (!Object.keys(tree).length) { contexts[m] = []; continue; } // spec allows an empty context array
      const file = reserveFile(`${fileBase}.${fileSlug(m, "mode")}`, ".json", `collection '${label}' mode '${m}'`);
      files[file] = tree;
      contexts[m] = [{ $ref: file }];
      nonEmpty += 1;
    }
    if (!nonEmpty) continue; // every mode was identical to the default — a modifier would resolve to nothing

    const modName = reserveKey(label, "modifier");
    // ?? "": modes has at least two entries here (the `modes.length < 2` continue above), so it never applies
    const def = c && c.default != null && modes.includes(c.default) ? c.default : (modes[0] ?? "");
    modifiers[modName] = { description: `${label} mode`, contexts, default: def, $extensions: { "figma.com": { ...figma, defaultMode: def } } };
    modifierRefs.push({ $ref: `#/modifiers/${ptrEsc(modName)}` });
  }

  const brands = brandsOf(ds);
  for (const c of collections) {
    if (!c || c.extended !== true) continue;
    const name = String(c.name), label = brands.label(name, c.key), tag = brands.tag(name, c.key);
    const fileBase = fileSlug(tag ? `${name}-${tag}` : name, "tokens");
    let off = "none";
    for (let n = 2; (c.modes || []).includes(off); n++) off = "none-" + n;
    const contexts: Record<string, ResolverRef[]> = nullProto();
    contexts[off] = [];
    let overridden = 0;
    for (const m of c.modes || []) {
      const tree = buildTree(ds, warn, opts, (v) => {
        const hit = extensionOverrides(v).find((o) => brands.owns(c, o.extension) && o.mode === m);
        return hit ? hit.value : SKIP;
      }, false, plan);
      if (!Object.keys(tree).length) { contexts[m] = []; continue; }
      const file = reserveFile(`${fileBase}.${fileSlug(m, "mode")}`, ".json", `extended collection '${label}' mode '${m}'`);
      files[file] = tree;
      contexts[m] = [{ $ref: file }];
      overridden += 1;
    }
    if (!overridden) continue;
    const modName = reserveKey(label, "modifier");
    modifiers[modName] = { description: `${label} overrides (extended collection)`, contexts, default: off, $extensions: { "figma.com": { collection: name, ...ifDefined("collectionKey", tag ? c.key : undefined), defaultMode: off } } };
    modifierRefs.push({ $ref: `#/modifiers/${ptrEsc(modName)}` });
  }

  // Modifiers last: they exist to override the unconditional sets, and "tokens later in the array
  // override any tokens that came before them".
  for (const r of modifierRefs) resolutionOrder.push(r);

  const resolver: ResolverDoc = {
    $schema: RESOLVER_SCHEMA,
    ...(ds.file ? { name: String(ds.file) } : {}), // optional, but the filename alone rarely says which Figma file
    version: RESOLVER_VERSION, // REQUIRED, MUST be "2025.10"
    sets,
    ...(Object.keys(modifiers).length ? { modifiers } : {}), // omitted rather than empty: nothing to condition on
    resolutionOrder, // REQUIRED
  };
  return { resolver, files };
}

// Never-silent guarantee: every problem the emitters guard against is also reported here so a caller
// can surface it (mirrors the extractor's manifest.warnings discipline).
// `opts` is the SAME object you pass to toCSS. It has to be, because the name-heuristic warning below
// only makes sense for tokens the heuristic actually decided — and `opts.unitless` pre-empts it in
// numberUnit. Linting with different opts than you emitted with reports guesses that were never made.
// Same two warning sources emitTokens uses (toDTCG + lintNames) — toCSS contributes only what it says of the Figma
// styles, so a lint-only caller without styles does not pay for building and discarding the whole stylesheet.
function lintTokens(designSystem: TokensDoc | null | undefined, opts?: EmitOpts): string[] {
  const warnings: string[] = [];
  const notes: CollisionNote[] = [];
  toDTCG(designSystem, warnings, opts, notes);
  notes.push(...cssPlan(designSystem).notes);
  warnings.push(...collisionMessages(notes, opts));
  lintNames(designSystem, opts, warnings);
  if (opts?.textStyles?.length || opts?.effectStyles?.length) {
    if (cssFilesOf(opts).includes("tokens.css")) toCSS(designSystem, opts, [], warnings);
    if (opts.tailwind) warnings.push(...toTailwind(designSystem, opts, []).warnings);
  }
  return dedupe(warnings);
}
const dedupe = <T>(list: readonly T[]): T[] => [...new Set(list)];

// The half of the lint that does NOT come from toDTCG. Split out so emitTokens can lint off the
// warnings toDTCG already collected instead of building the whole DTCG tree a second time.
// the CSS file(s) the caller writes, as a warning names them — theme.css alone under `--web
// tailwind` (tokens.css is not written then), tokens.css by default, both with --also-generic.
function cssFilesOf(opts: EmitOpts | undefined): string[] {
  return opts && opts.cssFiles ? [...opts.cssFiles] : opts && opts.tailwind ? ["tokens.css", "theme.css"] : ["tokens.css"];
}
function lintNames(designSystem: TokensDoc | null | undefined, opts: EmitOpts | undefined, warnings: string[]): string[] {
  const base = (designSystem && designSystem.variables) || [];
  // Each extended collection's overrides are checked like values of their own (only what the emitters write).
  const rows = base.flatMap((v) => (v.extensions || []).map((e) => ({ of: v, row: { ...extensionRow(v, e),
    ...ifDefined("scopes", v.scopes), values: Object.fromEntries(extensionOverrides(v).filter((o) => o.extension === e).map((o) => [o.mode, o.value])) } })));
  const vars = base.concat(rows.map((r) => r.row));
  /** the variable each entry of `vars` is a value of: itself, or the one a brand's row overrides */
  const origin = base.concat(rows.map((r) => r.of));
  const files = cssFilesOf(opts);
  const inCss = files.join("/") || "the CSS";
  for (const b of brandsOf(designSystem).clashes) {
    warnings.push(`several extended collections are named '${b.name}': each is told apart by its key (${b.labels.map((l) => `'${l}'`).join(", ") || "none has one"})` +
      (b.keyless ? " — but one of them has no key in this export, so its values may be mixed with another's: pull again, or give them different names in Figma" : "") +
      (b.undeclared.length ? ` — but this export does not list ${b.undeclared.map((l) => `'${l}'`).join(", ")} as a collection, so only tokens.dtcg.json has its values: pull again` : ""));
  }
  // Several collections with a block for one mode name: scoped per collection (planModeScopes).
  warnings.push(...planModeScopes(designSystem).warnings);
  // Dangling aliases: an aliasOf whose target isn't a defined token.
  const names = new Set(vars.map((v) => segs(v.name).join(".")).filter(Boolean));
  for (const v of vars) for (const m of Object.keys(v.values || {})) {
    // A composed colour's nested alias(es) dangle exactly like a top-level one.
    for (const target of aliasNames(v.values[m])) {
      if (!names.has(segs(target).join("."))) warnings.push(`token '${v.name}' (mode ${m}) references undefined token '${target}'`);
    }
  }
  // Composed colours: tokens.css / theme.css write color-mix(); only an opacity alias whose target's
  // CSS is not a percentage falls back to the colour half (see cssValue). Same plan + test as toCSS.
  let plan: IdPlan | null = null;
  for (const v of vars) {
    if (v.type !== "COLOR") continue;
    for (const m of Object.keys(v.values || {})) {
      const raw = v.values[m];
      if (!isComposed(raw)) continue;
      const { opacity } = raw.composed;
      if (isAlias(opacity)) {
        plan = plan || cssPlan(designSystem);
        if (!cssPercentVar(plan, aliasTarget(plan, opacity.aliasOf, v), opts)) {
          warnings.push(`token '${v.name}' (mode ${m}) is a composed colour whose opacity '${opacity.aliasOf}' is not an OPACITY/COLOR_OPACITY-scoped number (its CSS is not a percentage); ${inCss} carr${files.length > 1 ? "y" : "ies"} the colour only — the opacity is in tokens.dtcg.json $extensions["figma.com"]`);
          break;
        }
      } else if (pctOutOfRange(opacity)) {
        warnings.push(`token '${v.name}' (mode ${m}) is a composed colour with opacity ${opacity}, outside Figma's 0–100 range; clamped to ${clampOpacityPct(opacity)}% in ${inCss} (as Figma does); tokens.dtcg.json keeps ${opacity}`);
      }
    }
  }
  // Opacity FLOATs outside 0–100: clamped in the CSS exactly as Figma clamps them (see clampOpacityPct in color.ts).
  for (const v of vars) {
    if (classifyVariable(v, opts) !== "percent") continue;
    for (const m of Object.keys(v.values || {})) {
      const raw = v.values[m];
      const txt = typeof raw === "number" ? String(raw) : typeof raw === "string" && NUMERIC_TEXT.test(raw) ? raw : null;
      if (txt !== null && pctOutOfRange(Number(txt))) warnings.push(`token '${v.name}' (mode ${m}) is an opacity of ${txt}, outside Figma's 0–100 range; clamped to ${clampOpacityPct(Number(txt))}% in ${inCss} (as Figma does); tokens.dtcg.json keeps ${txt}`);
    }
  }
  // STRING tokens carrying CSS-structural characters are emitted escaped (see cssEscapeText) — report
  // so the author knows the value was rewritten rather than passed through verbatim. cssNeedsEscape
  // runs the escaper itself, so terminators, comment delimiters, unbalanced parens/brackets/quotes, a bare `!` and a malformed call (var(), env() …) are ALL
  // reported by construction — the detector cannot be narrower than the rewrite.
  // A font family is written by cssFontFamily, which quotes a name and escapes far less: the same question, asked of it.
  // One warning per token, and per brand that overrides it, naming every mode whose value was rewritten.
  const brands = brandsOf(designSystem);
  const fontPlan = plan ?? cssPlan(designSystem);
  const fontIds = fontFamilyNames(fontPlan, base, opts).format;
  const asFont = (i: number): boolean => { const o = origin[i], id = o && fontPlan.id(o); return id !== undefined && fontIds.has(id); };
  for (const [i, v] of vars.entries()) {
    if (v.type !== "STRING") continue;
    const font = asFont(i);
    const rewritten = (raw: VariableValue | undefined): boolean => (font && typeof raw === "string" ? fontFamilyValue(raw, v.name).escaped : cssNeedsEscape(raw));
    const modes = Object.keys(v.values || {}).filter((m) => rewritten(v.values[m]));
    const of = i < base.length ? "" : ` of '${brands.label(v.collection ?? "", v.collectionKey)}'`; // the rows after `base` are the brands' own
    if (modes.length) warnings.push(`token '${v.name}' (mode ${modes.join(", ")}${of}) contains CSS-structural characters; escaped for safety in ${inCss}`);
  }
  // Mode names that had to be escaped to stay inside their `[data-theme="…"]` selector. Same
  // never-silent rule as the value escaper: if we rewrote it, say so. Collected from both the
  // collection declarations and the per-variable value maps, since either can name a mode.
  const modeNames = new Set<string>();
  for (const c of (designSystem && designSystem.collections) || []) for (const m of c.modes || []) modeNames.add(m);
  for (const v of vars) for (const m of Object.keys(v.values || {})) modeNames.add(m);
  for (const m of modeNames) {
    if (cssAttrNeedsEscape(m)) warnings.push(`mode '${m}' contains a quote, backslash or line break; escaped in its ${inCss} selector`);
  }

  // One pass per variable for the three name-derived checks below; `segs`/`cssVarName` are split +
  // regex chains, so computing each once per token keeps the lint linear in the token count.
  //  - Character folding (e.g. "(Space 3)" -> "---Space-3-"): same never-silent rule as the value/mode
  //    escapers. The "expected" form is built from segs() and compared to cssVarName()'s own output, so
  //    the detector is derived from the rewriter rather than being a twin that can drift out of sync.
  //  - FLOATs left unitless because their NAME looked like an opacity/font-weight, with no scope to
  //    confirm it. That is a guess — a defensible one, and better than emitting `opacity: 0.5px`, but it
  //    is still this file rewriting output off a pattern match, and every other such rewrite announces
  //    itself. Say which tokens it touched so a wrong guess is visible; the fix is to narrow the
  //    variable's scopes in Figma (or pass opts.unitless).
  //  - CSS var-name collisions are NOT here: they are planned (and reported, naming every
  //    key) by planIds, the same function that decides the emitted names — see cssPlan.
  for (const v of vars) {
    if (v.type === "FLOAT" && unitDecision(v, opts) === "name") {
      warnings.push(`token '${v.name}' has no narrowed scopes (Figma's ALL_SCOPES default); emitted UNITLESS because its name reads as an opacity/font-weight — scope it in Figma to make this explicit`);
    }
    const s = segs(v.name);
    if (!s.length) continue;
    const folded = cssVarName(v.name);
    if (!hasLetter(v.name) && isRespelled(v.name)) {
      if (files.includes("tokens.css")) warnings.push(`token '${v.name}' has no letter or digit, so its name is the code points of its characters: ${folded} in tokens.css`);
    } else if (folded.normalize("NFC") !== ("--" + s.join("-")).normalize("NFC")) {
      const as = files.map((f) => `${f === "theme.css" ? twName(v, opts) : folded} in ${f}`).join(", ");
      warnings.push(`token '${v.name}' contains characters that are illegal in a CSS custom property; emitted as ${as}`);
    }
  }
  return warnings;
}

// Both emitters + the lint under ONE opts object and ONE pass over the design system. lintTokens has
// to be called with the same opts as toCSS (it reports guesses the emitter actually made); making
// that one call removes the coupling from the caller instead of documenting it.
// opts.tailwind: also build theme.css in the same pass, so its name collisions are reported in the
// SAME message as tokens.dtcg.json's and tokens.css's. opts.sources: Map(key -> [screen]) so a
// collision warning can say which screen each colliding variable came from.
function emitTokens(designSystem: TokensDoc | null | undefined, opts?: EmitOpts): EmitResult {
  const warnings: string[] = [];
  const notes: CollisionNote[] = [];
  const dtcg = toDTCG(designSystem, warnings, opts, notes);
  // what tokens.css cannot hold of a style is only said when the caller writes that file
  const styleWarnings: string[] = [];
  const css = toCSS(designSystem, opts, notes, cssFilesOf(opts).includes("tokens.css") ? styleWarnings : undefined);
  const tailwind = opts && opts.tailwind ? toTailwind(designSystem, opts, notes) : undefined;
  // Additive: the resolver is a SECOND view of the same variables (per-mode files instead of
  // $extensions), not a replacement — toDTCG's output is unchanged. It runs after toDTCG so its
  // warning dedupe sees the messages toDTCG already recorded.
  const { resolver, files } = toResolver(designSystem, warnings, opts);
  const collisions = collisionMessages(notes, opts);
  if (tailwind) warnings.push(...tailwind.warnings); // no collisions in it (notes was passed): the left-out STRINGs, the mode scoping
  lintNames(designSystem, opts, warnings);
  warnings.push(...styleWarnings);
  return { dtcg, css, tailwind, resolver, resolverFiles: files, warnings: dedupe(collisions.concat(warnings)), collisions };
}

// --- a run over a file whose tokens had other names (token-renames.ts). `old`: that file's text, by its name in outDir.
/** The names of `file`'s variables and collection attributes, in the catalog's order. */
function webNames(ds: TokensDoc, opts: EmitOpts, file: "tokens.css" | "theme.css"): NameRows {
  const plan = file === "tokens.css" ? cssPlan(ds) : themePlan(ds, opts);
  const plain = (v: Variable): string => (file === "tokens.css" ? cssVarName(v.name) : twName(v, opts));
  return [...(ds.variables || []).map((v): NameRow | null => {
    const name = plan.id(v), tag = shortKey(v);
    // without the variables it met, or with some it does not meet now
    return name === undefined ? null : { figma: v.name, name, also: [...(tag ? [disambiguated(plain(v), tag, "css")] : []), plain(v)] };
  }), ...planModeScopes(ds).attributes.map((a) => ({ figma: a.collection, name: a.attribute }))];
}
function resolverNames(ds: TokensDoc, opts: EmitOpts): NameRows {
  const { sets, modifiers } = toResolver(ds, [], opts).resolver;
  const rows = (figma: string, refs: readonly unknown[]): NameRow[] => refs.flatMap((s) => (s && typeof s === "object" && "$ref" in s ? [{ figma, name: String(s.$ref) }] : []));
  return [...Object.entries(sets ?? {}).flatMap(([name, s]) => rows(name, s.sources)), ...Object.entries(modifiers ?? {}).flatMap(([name, m]) => Object.entries(m.contexts).flatMap(([mode, refs]) => rows(`${name}, mode ${mode}`, refs)))];
}
/** Is any name of the catalog, or of the styles beside it, spelled another way than before? */
const hasRespelled = (ds: TokensDoc, styles: SiblingStyles): boolean =>
  [...(ds.variables || []).map((v) => v.name), ...(ds.collections || []).flatMap((c) => [c.name, ...(c.modes || [])]), ...styles.text.flatMap((s) => [s.name, s.font]), ...styles.effect.map((s) => s.name)].some((n) => typeof n === "string" && isRespelled(n));
interface Written { name: string; kind: NamesFile; text: string; names: () => NameRows }
const cssWritten = (ds: TokensDoc, opts: EmitOpts, name: "tokens.css" | "theme.css", text: string): Written => ({ name, kind: "css", text, names: () => webNames(ds, opts, name) });
const nativeWritten = (ds: TokensDoc, platform: string, styles: SiblingStyles, out: { file: string; text: string }): Written =>
  ({ name: out.file, kind: "native", text: out.text, names: () => nativeNames(ds, platform, { textStyles: styles.text, effectStyles: styles.effect }) });
/** What `f` renames of the names in `was`, the file it is written over. `source`: the text whose source line says which catalog `was` is from. */
function renamesOver(f: Written, was: string, source: string | undefined, sha: { catalog: string; styles: string }): Renames {
  const m = source === undefined ? null : sourceLineOf(source);
  const same = m !== null && m[3] === sha.catalog && (f.kind !== "native" || m[5] === sha.styles);
  return renamesOf(withNamesBefore(f.names), f.names(), namesIn(was, f.kind), namesIn(f.text, f.kind), same);
}
/** What the user has to change in the code, per file this run replaces: nothing when no old name is in one. */
function renameNotes(files: readonly Written[], old: ReadonlyMap<string, string>, shown: (name: string) => string, ds: TokensDoc, styles: SiblingStyles): string[] {
  if (!old.size) return [];
  const sha = { catalog: catalogProvenance(ds).sha, styles: stylesProvenance(styles).sha };
  return files.flatMap((f) => {
    const was = old.get(f.name);
    if (was === undefined) return [];
    // (the resolver's JSON has no source line: tokens.css is written with it)
    return renameNote(shown(f.name), f.kind, renamesOver(f, was, f.kind === "resolver" ? old.get("tokens.css") : was, sha));
  });
}

export { toDTCG, toCSS, toResolver, toTailwind, lintTokens, emitTokens, hexToColorValue, WEB_FULL_ROUND };

// --- provenance: which catalog a generated file came from, and whether it is still current ---
// main() puts ONE comment line at the top of every CSS / native file it writes:
//   designtwin-source: <input's parent dir>/<input basename> · <n> variables · sha256 <first 12>
// (the parent dir tells a design-system tokens.json from a library's; an earlier run's basename-only line is still read)
// The hash is over a CANONICAL form of the catalog's payload (collections + variables, every object's keys
// sorted, collections and variables sorted by collection + name + key) — so a re-pull that changes nothing,
// or a pull that merely reorders variables, keeps it. exportedAt / hygiene / _slices / _conflicts / _note are
// not part of the payload and are left out. The emitters stay pure; only main() adds the line, and
// `--check <generated file>` compares it to the catalog as it is NOW.
const canonJson = (x: unknown): string => {
  if (Array.isArray(x)) return "[" + x.map(canonJson).join(",") + "]";
  if (x && typeof x === "object") {
    return "{" + Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => JSON.stringify(k) + ":" + canonJson(v)).join(",") + "}";
  }
  return JSON.stringify(x) ?? "null";
};
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
function catalogProvenance(ds: TokensDoc): { count: number; sha: string } {
  const collections = (ds.collections || []).map((c) => canonJson(c)).sort(cmpStr);
  const variables = (ds.variables || [])
    .map((v) => ({ sort: [v.collection ?? "", v.name, v.key ?? ""].join("\u0000"), json: canonJson(v) }))
    .sort((a, b) => cmpStr(a.sort, b.sort) || cmpStr(a.json, b.json)).map((v) => v.json);
  const sha = sha256Hex(`{"collections":[${collections.join(",")}],"variables":[${variables.join(",")}]}`).slice(0, 12);
  return { count: (ds.variables || []).length, sha };
}
// A native file also reads the style files beside its input (stylesBeside), and so do tokens.css and theme.css: the line
// carries their count and a hash of them too (a CSS file's only when there are styles) (` · <n> styles · sha256 <12>`, each style in the same canonical form, kept in file order), so --check says it is stale when a style changed.
// A line without that part (a CSS file made with no styles, or a file from before) is checked on its variables only, and
// --check says so when there are styles beside the catalog now.
const PROVENANCE_RE = /designtwin-source: (.+?) · (\d+) variables · sha256 ([0-9a-f]{12})(?: · (\d+) styles · sha256 ([0-9a-f]{12}))?/;
/** The style files a CSS or native file reads: design-system/ and libraries/<dir>/ keep them beside tokens.json. */
interface SiblingStyles { text: TextStyle[]; effect: EffectStyle[] }
function stylesBeside(input: string): SiblingStyles {
  const dir = path.dirname(input);
  const text = readOptionalDoc(path.join(dir, STYLE_KIND_ROWS.text.file), "text styles", isTextStylesDoc);
  const effect = readOptionalDoc(path.join(dir, STYLE_KIND_ROWS.effect.file), "effect styles", isEffectStylesDoc);
  return { text: text ? text.styles : [], effect: effect ? effect.styles : [] };
}
/** The same, for --check of a file that holds none: a style file that cannot be read is a reason, not the end of the run. */
function stylesNotIn(input: string): SiblingStyles | { error: string } {
  const dir = path.dirname(input), out: SiblingStyles = { text: [], effect: [] };
  const text = path.join(dir, STYLE_KIND_ROWS.text.file), effect = path.join(dir, STYLE_KIND_ROWS.effect.file);
  if (fs.existsSync(text)) { const r = loadDocFile(text, "text styles", isTextStylesDoc); if ("error" in r) return r; out.text = r.doc.styles; }
  if (fs.existsSync(effect)) { const r = loadDocFile(effect, "effect styles", isEffectStylesDoc); if ("error" in r) return r; out.effect = r.doc.styles; }
  return out;
}
const stylesCount = (s: SiblingStyles): string => `${s.text.length} text styles, ${s.effect.length} effect styles`;
function stylesProvenance(s: SiblingStyles): { count: number; sha: string } {
  // In ORDER, unlike the variables: two styles that spell one identifier are told apart by which comes first, so a
  // reorder can change what a generated name means — and then the file is stale.
  const inOrder = (list: readonly unknown[]): string => list.map(canonJson).join(",");
  return { count: s.text.length + s.effect.length, sha: sha256Hex(`{"text":[${inOrder(s.text)}],"effect":[${inOrder(s.effect)}]}`).slice(0, 12) };
}
// The recorded source name: `<parent dir>/<basename>` of the input as resolved from cwd (basename alone at a filesystem root).
function sourceName(input: string): string {
  const abs = path.resolve(input);
  const parent = path.basename(path.dirname(abs));
  return parent ? `${parent}/${path.basename(abs)}` : path.basename(abs);
}
function provenanceLine(input: string, ds: TokensDoc, comment: "css" | "line", styles?: SiblingStyles): string {
  const { count, sha } = catalogProvenance(ds);
  const st = styles && stylesProvenance(styles);
  const body = `designtwin-source: ${commentText(sourceName(input))} · ${count} variables · sha256 ${sha}${st ? ` · ${st.count} styles · sha256 ${st.sha}` : ""}`;
  return comment === "css" ? `/* ${body} */\n` : `// ${body}\n`;
}

// --- a Display P3 file. Its colours are written as Figma's own hex, which CSS and every native platform read as sRGB, so
// they look more muted than in Figma. Said on stderr and in the file, never converted: the build checks (verify, capture,
// the Stop hook, --lookup) compare a colour as hex. tokens.dtcg.json names the colour space beside each one.
const P3_SAYS = "its P3 values written as hex, which code reads as sRGB (more muted than in Figma). tokens.dtcg.json has them as display-p3";
function p3Line(ds: TokensDoc, comment: "css" | "line"): string {
  if (!isP3(ds.colorProfile)) return "";
  const body = `This Figma file is Display P3: the colours below are ${P3_SAYS}.`;
  return comment === "css" ? `/* ${body} */\n` : `// ${body}\n`;
}

// --- --lookup: which COLOR variables resolve to a hex, in which mode, directly or through an alias ---
export interface ColorHit { name: string; collection: string; mode: string; hex: string; via: string[] }
function lookupColor(ds: TokensDoc, query: string): ColorHit[] | null {
  const q = normHex(query);
  if (q === null) return null;
  const withAlpha = q.length === 9; // alpha is part of the query only when it was typed
  const same = (hex: string): boolean => (withAlpha ? (hex.length === 7 ? hex + "ff" : hex) === q : hex.slice(0, 7) === q.slice(0, 7));
  // variable-resolve.ts: the same alias targets, modes and cycle rule as every emitter; a composed colour is its fold.
  const resolver = variableResolver(ds);
  const hits: ColorHit[] = [];
  for (const v of ds.variables || []) {
    if (v.type !== "COLOR") continue;
    for (const mode of Object.keys(v.values || {})) {
      const r = resolver.resolve(v, { mode });
      const hex = r.variable && r.variable.type === "COLOR" && isHexish(r.value) ? normHex(r.value) : null;
      if (hex !== null && same(hex)) hits.push({ name: v.name, collection: v.collection ?? "(no collection)", mode, hex, via: r.via });
    }
  }
  return hits;
}

// `:root` holds every collection's DEFAULT-mode value. When two multi-mode COLOR collections
// share a mode name (both have Dark and Light) but default to different modes, :root is a mix — on a Dark
// screen, the tokens of the Light-default collection render their Light values until the element sets that
// collection's mode. The default is the export's `default` (Figma's defaultModeId — never modes[0] by
// assumption); a collection without one falls back to its first mode, and the warning says so.
// Null = nothing mixes (FLOAT-only collections never do: breakpoints are not a theme).
function mixedRootModes(ds: TokensDoc): string | null {
  const collections = ds.collections || [];
  const colour = new Set<VariableCollection>();
  for (const v of ds.variables || []) {
    if (v.type !== "COLOR") continue;
    const c = collectionOf(v, collections);
    if (c && (c.modes || []).length > 1) colour.add(c);
  }
  const list = [...colour];
  const assumed = (c: VariableCollection): boolean => c.default === undefined || !c.modes.includes(c.default);
  const defOf = (c: VariableCollection): string => (assumed(c) ? c.modes[0] ?? "?" : c.default ?? "?");
  const mixed = new Set<VariableCollection>();
  for (const a of list) {
    for (const b of list) {
      if (a !== b && defOf(a) !== defOf(b) && a.modes.some((m) => b.modes.includes(m))) { mixed.add(a); mixed.add(b); }
    }
  }
  if (!mixed.size) return null;
  const byDefault = new Map<string, VariableCollection[]>();
  for (const c of list) if (mixed.has(c)) getOrInit(byDefault, defOf(c), () => []).push(c);
  const groups = [...byDefault].sort((x, y) => y[1].length - x[1].length || cmpStr(x[0], y[0]));
  const named = (cs: VariableCollection[]): string =>
    cs.map((c) => `'${c.name}'${assumed(c) ? " (the export names no default mode — its first mode assumed)" : ""}`).join(", ");
  return `:root mixes modes: ` +
    groups.map(([mode, cs], i) => `${named(cs)} ${i ? "" : cs.length > 1 ? "default " : "defaults "}to '${mode}'`).join("; ") +
    ` — :root takes each collection's DEFAULT mode, so a screen drawn in one of these modes shows the other mode's values for the other collections' tokens. ` +
    `Set each collection's mode on the screen's root element (its export's resolvedModes says which), or have the designer give these collections one default`;
}

// The source line of a generated file's text: one of its first lines.
const sourceLineOf = (text: string): RegExpExecArray | null => PROVENANCE_RE.exec(text.slice(0, 4096));

// Why main() must not write `file`, or null: tokens.css, theme.css and the native names are names people use for their own
// files, so one that is there without a source line is not ours to replace. One that cannot be read may be theirs too.
function notOurs(file: string): string | null {
  let text: string;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) {
    const code = e instanceof Error && "code" in e ? e.code : undefined;
    return code === "ENOENT" || code === "ENOTDIR" ? null : `it is there and could not be read (${errMsg(e)})`;
  }
  return sourceLineOf(text) ? null : "it has no designtwin-source line, so it may be hand-written";
}

// What keeps mkdir from making `dir`, or null: the nearest path on the way to it that is there, when that is not a folder
// (a file, or a link that cannot be followed). Anything else that can go wrong is left to the write itself, with its own error.
function inTheWayOf(dir: string): { at: string; what: string } | null {
  // resolved, so that `file/` and `file` read the same; the writes below join onto `dir`, which resolves `..` the same way
  for (let p = path.resolve(dir); ; p = path.dirname(p)) {
    let unread: unknown;
    const shown = p === path.resolve(dir) ? dir : path.isAbsolute(dir) ? p : path.relative("", p) || ".";
    try { return fs.statSync(p).isDirectory() ? null : { at: shown, what: "a file, not a folder" }; } catch (e) { unread = e; /* not there, or a link that cannot be followed */ }
    try { if (fs.lstatSync(p).isSymbolicLink()) return { at: shown, what: errCode(unread) === "ENOENT" ? "a link that leads nowhere" : `a link that cannot be followed (${errMsg(unread)})` }; } catch { /* not there: its parent decides */ }
    if (p === path.dirname(p)) return null;
  }
}

// Where a file put at `file` goes: the place itself, or where the links at it lead — a chain of them, whose last one may
// name a file that is not there yet (it is made there, as a plain write through the links makes it).
function leadsTo(file: string): string {
  let p = file;
  for (let hops = 0; ; hops++) {
    let link: string;
    try { link = fs.readlinkSync(p); } catch { return p; /* no link, or nothing there */ }
    if (hops >= 40) throw Object.assign(new Error(`ELOOP: too many links to follow, '${file}'`), { code: "ELOOP" });
    p = path.resolve(path.dirname(p), link);
  }
}

// A run that is killed between its writes and its renames leaves its temporary files. One that can be told to stop
// (Ctrl-C, a `kill`, a closed terminal) is not stopped there: the signal waits until the files are in place or taken
// away again, a few milliseconds, and ends the run then as it would have. Set once a process; a signal that cannot be
// caught (kill -9, a power cut) leaves them for a later run on this machine to take away (staleBeside).
let signalsHeld = false;
function holdSignals(): void {
  if (signalsHeld) return;
  signalsHeld = true;
  for (const sig of process.platform === "win32" ? ["SIGINT", "SIGTERM"] as const : ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    const on = (): void => { process.off(sig, on); process.kill(process.pid, sig); };
    try { process.on(sig, on); } catch { /* a signal this platform does not have */ }
  }
}

// The name a run writes a file under before it is put in place: `<its name>.tmp-<machine>-<pid>-<8 hex digits>` beside
// it. `<machine>`: 8 hex digits of this machine's host name, hashed — a folder can be shared (a network drive, a volume
// two containers mount), and a process id says nothing of a run on another machine.
const HOST_TAG = crypto.createHash("sha256").update(os.hostname()).digest("hex").slice(0, 8);
const tmpName = (): string => `.tmp-${HOST_TAG}-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
/** how old a temporary file is before it is taken for one a killed run left: a run has its own for a few milliseconds */
export const STALE_TMP_MS = 60_000;

// The temporary files an earlier run left for the file that goes to `to`: of that name (tmpName) beside it, a plain
// file, written on this machine by a process that is gone, and not touched for a minute. Nothing of another name is ever
// in it, and no temporary file of a run that is still going: not one on another machine or in another container (its
// name has another machine in it — and should two have one host name, a run's file is only milliseconds old), not one a
// run of an earlier version left (no machine in its name: whose it is cannot be said, so it stays).
function staleBeside(to: string): string[] {
  const dir = path.dirname(to), name = path.basename(to);
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.flatMap((n) => {
    const m = n.startsWith(name + ".tmp-") ? /^([0-9a-f]{8})-(\d+)-[0-9a-f]{8}$/.exec(n.slice(name.length + 5)) : null, pid = Number(m?.[2]);
    if (!m || m[1] !== HOST_TAG || !Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return [];
    // (EPERM: it runs, as another user)
    try { process.kill(pid, 0); return []; } catch (e) { if (errCode(e) !== "ESRCH") return []; }
    try { const st = fs.lstatSync(path.join(dir, n)); return st.isFile() && Date.now() - st.mtimeMs >= STALE_TMP_MS ? [path.join(dir, n)] : []; } catch { return []; }
  });
}

// The owner and group of the file a temporary one is to replace, as far as this user may give them: all of it as root,
// the group when the user is in it. What cannot be given stays the user's own, as for any file the user makes.
function keepOwner(tmp: string, was: fs.Stats): void {
  let now: fs.Stats;
  try { now = fs.statSync(tmp); } catch { return; }
  if (now.uid === was.uid && now.gid === was.gid) return;
  try { fs.chownSync(tmp, was.uid, was.gid); return; } catch { /* not this user's to give away */ }
  if (now.gid !== was.gid) { try { fs.chownSync(tmp, now.uid, was.gid); } catch { /* a group the user is not in */ } }
}

// The folder a file goes into, made when it is not there: the first folder made for it, or undefined when it was there.
// A folder that is there is not asked for again — a recursive mkdir of one is refused on some hosts (EEXIST for `.`, the
// current folder, on Windows) — and one that another run makes meanwhile is there all the same. What is there and is no
// folder stays an error.
function makeFolder(dir: string): string | undefined {
  const there = (): boolean => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
  if (there()) return undefined;
  try { return fs.mkdirSync(dir, { recursive: true }); } catch (e) {
    if (errCode(e) === "EEXIST" && there()) return undefined;
    throw e;
  }
}

// The files of one run, all or none: each is written under a temporary name beside its place, and they are moved into place
// once every one is written. So a write that fails (a folder nobody may write into, a full disk) leaves an earlier run's
// set whole, never a new tokens.css beside an old tokens.resolver.json. A file is written where the links at its place
// lead, and keeps the permissions of the file it replaces, and its owner and group where this user may give them (its
// access-control list and extended attributes are not kept: the new file has its folder's). A file there that may not
// be written (read-only) is not replaced: it is named before anything is written. One that has another name too (a hard
// link) is written in its place once the set is ready, so both names keep one content — the one write here that is not
// all or none: when it stops part-way the content it had is put back, and where that fails too the file is named as cut
// short, never passed over as "nothing was written". The folders made for the run go again when it fails.
// Null, or what went wrong, in words. `staged`: called once every file is ready, before the first is put in place (the tests' seam).
export function writeTogether(files: ReadonlyArray<{ file: string; text: string }>, staged?: () => void): string | null {
  const made: string[] = [], ready: Array<{ tmp: string; to: string; file: string; text: string; inPlace: boolean; old: Buffer | null }> = [];
  const drop = (from: number): void => { for (const s of ready.slice(from)) { try { fs.rmSync(s.tmp, { force: true }); } catch { /* best effort */ } } };
  // Only folders this run made, and only while they are empty: rmdir refuses one that holds anything.
  const unmake = (dir: string): void => {
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) unmake(path.join(dir, n));
    try { fs.rmdirSync(dir); } catch { /* something is in it, or it is not a folder: it stays */ }
  };
  // where each goes, and what is there now
  const places: Array<{ file: string; text: string; to: string; was: fs.Stats | null }> = [];
  for (const { file, text } of files) {
    let to: string;
    try { to = leadsTo(file); } catch (e) { return `cannot write '${file}' (${errMsg(e)}).\nNothing was written.`; }
    let was: fs.Stats | null = null;
    try { was = fs.statSync(to); } catch { /* not there yet */ }
    places.push({ file, text, to, was });
  }
  const locked = places.filter((p) => { if (!p.was?.isFile()) return false; try { fs.accessSync(p.to, fs.constants.W_OK); return false; } catch { return true; } });
  if (locked.length) {
    return locked.map((p) => `cannot write the file '${p.file}': it is read-only${p.to === p.file ? "" : ` (the link leads to '${p.to}')`}.`).join("\nerror  ") +
      `\nNothing was written. Make ${locked.length > 1 ? "those files" : "it"} writable or move ${locked.length > 1 ? "them" : "it"} away, and run this again.`;
  }
  holdSignals();
  let at = "";
  try {
    for (const { file, text, to, was } of places) {
      at = file;
      const first = makeFolder(path.dirname(file));
      if (first !== undefined) made.push(first);
      for (const old of staleBeside(to)) { try { fs.rmSync(old, { force: true }); } catch { /* it stays: in nobody's way */ } }
      const tmp = to + tmpName(), inPlace = was !== null && was.isFile() && was.nlink > 1;
      // (what a file written in its place has now, to put back should that write stop part-way)
      let old: Buffer | null = null;
      if (inPlace) { try { old = fs.readFileSync(to); } catch { /* not readable: nothing to put back */ } }
      ready.push({ tmp, to, file, text, inPlace, old });
      fs.writeFileSync(tmp, text, { flag: "wx" });
      // (the owner first: giving a file away takes its set-id bits with it)
      if (was?.isFile() && process.platform !== "win32") { keepOwner(tmp, was); fs.chmodSync(tmp, was.mode & 0o7777); }
    }
    staged?.();
  } catch (e) {
    drop(0);
    for (const dir of made.reverse()) unmake(dir);
    return `cannot write '${at}' (${errMsg(e)}).\nNothing was written.`;
  }
  for (const [i, s] of ready.entries()) {
    try {
      if (s.inPlace) { fs.writeFileSync(s.to, s.text); fs.rmSync(s.tmp, { force: true }); } else renameOver(s.tmp, s.to);
    } catch (e) {
      drop(i);
      const done = ready.slice(0, i).map((x) => `'${x.file}'`);
      // A file written in its place is not swapped in whole: is it as it was? Else what it had is put back.
      let cut = false;
      if (s.inPlace) {
        let now: Buffer | null = null;
        try { now = fs.readFileSync(s.to); } catch { /* cannot be read: not known to be as it was */ }
        if (!s.old || !now || !now.equals(s.old)) { try { if (!s.old) throw e; fs.writeFileSync(s.to, s.old); } catch { cut = true; } }
      }
      if (cut) {
        return `cannot put '${s.file}' in place (${errMsg(e)}).\n'${s.file}' has another name too (a hard link), so it is written in its place and not swapped in whole: that write stopped part-way and what the file had could not be put back, so it may be cut short. ` +
          `${done.length ? `Already replaced: ${done.join(", ")}; the` : "No other file was written: the"} other files are as they were, so the set is mixed — run this again once that is solved.`;
      }
      return `cannot put '${s.file}' in place (${errMsg(e)}).\n${done.length ? `Already replaced: ${done.join(", ")}; the other files are as they were, so the set is mixed — run this again once that is solved.` : "Nothing was written."}`;
    }
  }
  return null;
}

/** How many names of a generated file a new run would spell another way. Its place and name are the project's: which file it is shows in its text and its ending. */
function oldNamesIn(generated: string, text: string, ds: TokensDoc, styles: SiblingStyles): number {
  if (!hasRespelled(ds, styles)) return 0;
  const platform = Object.keys(PLATFORMS).find((p) => path.extname(PLATFORMS[p]?.file ?? "") === path.extname(generated).toLowerCase());
  const theme = /^\s*@theme\b/m.test(text), opts: EmitOpts = { tailwind: theme };
  const now = platform !== undefined ? nativeWritten(ds, platform, styles, toNative(ds, platform, { textStyles: styles.text, effectStyles: styles.effect }))
    : theme ? cssWritten(ds, opts, "theme.css", toTailwind(ds, opts).text) : cssWritten(ds, opts, "tokens.css", toCSS(ds, opts));
  return renameCount(renamesOver(now, text, text, { catalog: catalogProvenance(ds).sha, styles: stylesProvenance(styles).sha }));
}

// `--check`: 0 current, 1 stale, 2 no source line (or unreadable). Writes nothing.
function checkGenerated(ds: TokensDoc, input: string, generated: string, cmd: string): number {
  let text: string;
  try { text = fs.readFileSync(generated, "utf8"); } catch (e) {
    console.error(`error  --check: '${generated}' could not be read (${errMsg(e)}).`);
    return 2;
  }
  const m = sourceLineOf(text);
  if (!m) {
    console.error(`no designtwin-source line in '${generated}' — it was generated before the line existed, or by hand: regenerate once with ${cmd} <outDir> [the same flags], then --check works (a file without the line is never replaced: move this one away first).`);
    return 2;
  }
  if (m[5] === undefined) {
    const there = stylesNotIn(input);
    if ("error" in there) console.error(`note  ${generated} has no text or effect styles in its source line, so only its variables are checked; the style files beside ${input} cannot be read: ${there.error}`);
    else if (there.text.length + there.effect.length) console.error(`note  ${generated} holds none of the styles beside ${input} (${stylesCount(there)}), so only its variables are checked — re-run ${cmd} <outDir> [the same flags] to add them`);
  }
  const now = catalogProvenance(ds);
  const styles = m[5] === undefined ? { text: [], effect: [] } : stylesBeside(input), stylesNow = m[5] === undefined ? null : stylesProvenance(styles);
  const stylesSame = stylesNow === null || stylesNow.sha === m[5];
  const sayOldNames = (): void => {
    const n = oldNamesIn(generated, text, ds, styles);
    if (n) console.error(`note  ${n} name(s) in ${generated} are spelled as in 0.4.0 and earlier, without the letters that are not in English: a new run renames them. Write it over this file (its folder as <outDir>): only then does it list each old name with its new one, for you to change in the code`);
  };
  if (m[3] === now.sha && stylesSame) { sayOldNames(); console.log(`current  ${generated} was generated from ${m[1]} (${m[2]} variables, sha ${m[3]}${stylesNow ? `; ${m[4]} styles, sha ${m[5]}` : ""}) — same content as ${input}${stylesNow ? " and the style files beside it" : ""}`); return 0; }
  // A different source is not "stale": regenerating from THIS input would narrow (or swap) the theme's catalog —
  // e.g. a theme made from the library tokens.json checked against the per-screen variables.json.
  // The recorded name is `<parent dir>/<basename>`; a basename-only line (an earlier run) is compared by basename. The
  // line carries the name as commentText wrote it, so the input's name is compared the same way.
  const here = sourceName(input);
  if (m[1] !== commentText(m[1]?.includes("/") ? here : path.basename(input))) {
    console.error(`other source  ${generated} was generated from ${m[1]}, not ${here} — pass that file: ${scriptCmd("tokens")} <path to ${m[1]}> --check ${shellArg(generated)}`);
    return 2;
  }
  sayOldNames();
  if (m[3] === now.sha && stylesNow !== null) {
    console.error(`stale  ${generated} was generated from ${m[4]} styles (sha ${m[5]}); the style files beside ${input} now hold ${stylesNow.count} (sha ${stylesNow.sha}) — re-run ${cmd} <outDir> [the same flags]`);
    return 1;
  }
  console.error(`stale  ${generated} was generated from ${m[2]} variables (sha ${m[3]}); ${input} now has ${now.count} (sha ${now.sha})${stylesSame ? "" : ", and the style files beside it changed too"} — re-run ${cmd} <outDir> [the same flags]`);
  return 1;
}

// CLI: bun design-to-code/tokens.ts <design-system/tokens.json> [outDir] [--native <platform>] [--package <kotlin.package>]
// --native swiftui | compose | flutter | react-native (a build-screen profile name works too) also
// writes ONE native token file next to the others — move it into the app's source tree and import it
// from every screen (see tokens-native.ts for why and for the shape of each file). The style files beside the catalog
// (stylesBeside) are read into that file, and into tokens.css / theme.css.
// The input is the SPLIT token file — design-system.json is a slim pointer manifest
// with no `variables` array (see bridge/src/design-system-layout.ts).
export function main(args: string[]): number {
  const USAGE = `usage: ${scriptCmd("tokens")} <design/export/design-system/tokens.json | design/export/variables.json> [outDir]\n` +
    "       [--native swiftui|compose|flutter|react-native] [--package <kotlin.package>] [--web tailwind] [--also-generic]\n" +
    "       With --web/--native, ONLY the target's file is written to [outDir]; pass --also-generic to\n" +
    "       additionally write the generic set (tokens.dtcg.json, tokens.css, tokens.resolver.json, tokens/).\n" +
    "       A CSS / native file already there with no `designtwin-source:` line (a hand-written one) is never replaced: the run writes nothing and exits 1.\n" +
    "       So does a run whose [outDir] is a file, or whose tokens/ folder in it is, or that finds a folder, or a read-only file, where one of its files goes.\n" +
    "       The files of a run are put in place together, once all are written: a run that cannot write one of them leaves the folder as it was.\n" +
    "       Without a target flag, only the generic set is written (unchanged).\n" +
    "       The style files beside the catalog (styles.text.json, styles.effect.json) are read too: into a native file's typography and effects, and into\n" +
    "       tokens.css / theme.css as --text-…, --shadow-…, --blur-… and --backdrop-blur-… properties (not into the JSON files, which hold variables only);\n" +
    "       one that is there but cannot be read ends the run with exit 2 and nothing written.\n" +
    "       Every CSS / native file it writes starts with a `designtwin-source:` line (input as <parent dir>/<name>, variable count, hash of its content;\n" +
    "       a native file's also counts and hashes those style files, and so does a CSS file's when there are styles).\n" +
    "       Names that are not in English keep their letters in tokens.css and are spelled in ASCII in the other files. When a file this run replaces has names\n" +
    "       made before that, every renamed token is listed, old name and new: change them in your code.\n" +
    "       A Display P3 file's colours are written as their P3 hex, unconverted: a warning, and a comment under that line, say so.\n" +
    `       ${scriptCmd("tokens")} <catalog> --check <generated file>   writes nothing: exit 0 when the file is current, 1 when the catalog has changed since, 2 when it has no source line or was generated from a different file or the command line is wrong\n` +
    `       ${scriptCmd("tokens")} <catalog> --lookup <hex> [--lookup <hex> …]   writes nothing (ffbc1c, or quote '#ffbc1c': an unquoted # is a shell comment): every COLOR variable that resolves to that hex, per mode, directly or through an alias (exit 1 when none, 2 on a usage error)`;
  const OPTIONS = { native: { type: "string" }, web: { type: "string" }, package: { type: "string" }, "also-generic": { type: "boolean" }, check: { type: "string" }, lookup: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } } as const;
  // --check / --lookup exit 1 means "stale" / "no match": a usage error there is 2, never 1.
  const readOnlyRun = args.some((x) => /^--(check|lookup)(=|$)/.test(x));
  const usageExit = readOnlyRun ? 2 : 1;
  const { values: flags, positionals } = cliParse("tokens", args, OPTIONS, USAGE, usageExit, (a) => parseArgs({ args: a, options: OPTIONS, allowPositionals: true }));
  if (flags.help) { console.log(USAGE); return 0; }
  const { native, web, package: kotlinPackage } = flags;
  const alsoGeneric = !!flags["also-generic"];
  const input = positionals[0];
  // (an empty one is an unset shell variable: named, as an empty output folder and an empty value of a flag are)
  if (input === "") { console.error(`tokens: the catalog is "" (an unset variable?): give the tokens.json or variables.json to read\n${USAGE}`); return usageExit; }
  if (!input) { console.error(USAGE); return usageExit; }
  // A word too many is a typo, or a path with a space that lost its quotes: named, never dropped. So are two values for
  // a flag that takes one, an output folder beside --check / --lookup (they write nothing) and an empty one (an unset
  // shell variable would otherwise write into the current folder).
  if (!cliOnce("tokens", args, OPTIONS, USAGE)) return usageExit;
  if (!cliNoEmpty("tokens", flags, USAGE)) return usageExit;
  if (readOnlyRun && positionals.length > 1) { console.error(`tokens: unexpected argument ${positionals.slice(1).join(", ")} (--check and --lookup write nothing, so they take the catalog alone)\n${USAGE}`); return usageExit; }
  if (!cliArity("tokens", positionals, 1, 2, USAGE)) return usageExit;
  if (positionals[1] === "") { console.error(`tokens: the output folder is "" (an unset variable?): leave it out to write into the current folder\n${USAGE}`); return usageExit; }
  const outDir = positionals[1] ?? ".";
  if (native !== undefined && !platformOf(native)) { console.error(`--native: unknown platform "${native}"\n${USAGE}`); return usageExit; }
  const WEB_TARGETS: Record<string, string> = { tailwind: "theme.css", "web-tailwind": "theme.css" }; // build-screen's profile name works too
  const webFile = web === undefined ? undefined : WEB_TARGETS[web];
  if (web !== undefined && !webFile) { console.error(`--web: unknown target "${web}" (known: tailwind)\n${USAGE}`); return usageExit; }
  // The SPLIT token file (or a merged variables.json): the manifest is refused with its own message, and
  // anything else that is not a token catalog is a one-line error — never an empty token set.
  const ds = readSplitFile(input, "token catalog", isTokensDoc, "variables", "design-system/tokens.json",
    NO_DESIGN_SYSTEM_HINT + "\n       A single-screen pull DOES write design/export/variables.json — pass that instead.");
  // --check / --lookup read the catalog and write nothing.
  const lookups = flags.lookup || [];
  if (flags.check !== undefined || lookups.length) {
    if (flags.check !== undefined && lookups.length) { console.error(`--check and --lookup are separate runs\n${USAGE}`); return usageExit; }
    const cmd = `${scriptCmd("tokens")} ${shellArg(input)}`;
    if (flags.check !== undefined) return checkGenerated(ds, input, flags.check, cmd);
    let status = 0;
    for (const q of lookups) {
      const hits = lookupColor(ds, q);
      if (hits === null) { console.error(`error  --lookup '${q}' is not a hex colour (#rgb, #rrggbb or #rrggbbaa)`); return 2; }
      for (const h of hits) console.log(`${h.name}  [${h.collection} / ${h.mode}]  ${h.hex}  (${h.via.length ? "via " + h.via.join(" -> ") : "direct"})`);
      if (!hits.length) {
        console.error(`no variable in ${input} resolves to ${normHex(q)} in any mode — a catalog holds only the variables its pulled nodes bind${/[\\/]libraries[\\/]/.test(path.resolve(input)) ? "" : "; try the library catalog: design/export/libraries/<dir>/tokens.json"}`);
        status = 1;
      }
    }
    return status;
  }
  // a --web/--native target would otherwise get the generic set (dtcg/css/resolver/tokens/)
  // written on top of it, with no indication of which file the app actually
  // consumes. So: a target selected -> ONLY that target's file(s) are written to outDir, unless
  // --also-generic is passed. No target -> the generic set only.
  const hasTarget = web !== undefined || native !== undefined;
  const writeGeneric = !hasTarget || alsoGeneric;
  // The CSS files actually written, so a warning names those — not tokens.css when only theme.css is.
  const cssFiles = [...(writeGeneric ? ["tokens.css"] : []), ...(webFile !== undefined ? [webFile] : [])];
  // Every file that carries a source line, checked before anything is written: a refused run leaves no other file
  // behind either. (The generic set's JSON files have no such line, so nothing tells ours from a hand-written one.)
  const nativeFile = PLATFORMS[platformOf(native) ?? ""]?.file;
  const refused = [...cssFiles, ...(nativeFile !== undefined ? [nativeFile] : [])].flatMap((name) => {
    const file = path.join(outDir, name), why = notOurs(file);
    return why === null ? [] : [`error  this would overwrite '${file}': ${why}.`];
  });
  if (refused.length) {
    refused.forEach((line) => console.error(line));
    console.error(`Nothing was written. Pass another directory, or move ${refused.length > 1 ? "those files" : "that file"} away (or delete ${refused.length > 1 ? "them, if they are old generated ones" : "it, if it is an old generated one"}) and run this again.`);
    return 1;
  }
  // The text and effect styles beside the catalog (design-system/ and libraries/<dir>/ keep them there; a variables.json
  // or a screen's .vars.json has none): a style file that is there but cannot be read ends the run here, with nothing written.
  const styles = stylesBeside(input);
  const hasStyles = styles.text.length + styles.effect.length > 0;
  // one pass: emit + lint share the same opts and traversal, and a name collision is reported once
  // across every output it touches, naming the screen(s) each colliding variable came from.
  const { dtcg, css, tailwind, resolver, resolverFiles, warnings } = emitTokens(ds, { tailwind: web !== undefined, sources: sourcesOf(ds, input), cssFiles, textStyles: styles.text, effectStyles: styles.effect });
  const genericCount = Object.keys(resolverFiles).length;
  const cssHead = provenanceLine(input, ds, "css", hasStyles ? styles : undefined) + p3Line(ds, "css");
  const nativeOut = native === undefined ? null : toNative(ds, native, { ...ifDefined("package", kotlinPackage || undefined), textStyles: styles.text, effectStyles: styles.effect });
  const nativeText = nativeOut && provenanceLine(input, ds, "line", styles) + p3Line(ds, "line") + nativeOut.text;
  // The files of this run, by their place under outDir. The resolver document's $refs are relative to it, and the keys of
  // resolverFiles ARE those refs: every key is a fileSlug()ed, collision-checked "tokens/<name>.json", split on "/"
  // so that the layout is the same on Windows.
  const files: Array<{ file: string; text: string }> = [];
  const put = (text: string, ...at: string[]): void => { files.push({ file: path.join(outDir, ...at), text }); };
  if (writeGeneric) {
    put(JSON.stringify(dtcg, null, 2), "tokens.dtcg.json");
    put(cssHead + css, "tokens.css");
    put(JSON.stringify(resolver, null, 2), "tokens.resolver.json");
    for (const rel of Object.keys(resolverFiles)) put(JSON.stringify(resolverFiles[rel], null, 2), ...rel.split("/"));
  }
  let canonicalFile: string | null = null;
  // webFile is set whenever web is (unknown targets exit above), and emitTokens built `tailwind` whenever
  // web is (opts.tailwind is `web !== undefined`), so the extra `tw` check never skips this block.
  const tw = tailwind;
  if (web !== undefined && webFile !== undefined && tw !== undefined) {
    const file = webFile;
    put(cssHead + tw.text, file);
    canonicalFile = file;
    if (tw.tokens && !tw.utilities) warnings.push(`--web ${web}: no variable mapped to a Tailwind namespace, so ${file} generates no utilities — every token is a plain custom property you must reference with var()`);
    else if (tw.tokens > tw.utilities) warnings.push(`--web ${web}: ${tw.tokens - tw.utilities} of ${tw.tokens} token(s) match no Tailwind namespace (unitless FLOATs like opacity/font-weight, booleans, strings a font family aliases) — emitted as plain --figma-* properties, usable via var() but generating no utility`);
  }
  const styleCounts = nativeOut || hasStyles ? `, ${stylesCount(styles)}` : "";
  if (nativeOut && nativeText !== null) {
    put(nativeText, nativeOut.file);
    warnings.push(...nativeOut.warnings);
    canonicalFile = nativeOut.file;
  }
  // Every folder the run writes into, checked before the first write: a file in the place of one leaves nothing half-written.
  // documented usage is `… ./out`, so a folder that is not there is made (path.join has normalized `a/../out` already).
  for (const dir of new Set([outDir, ...files.map((f) => path.dirname(f.file))])) {
    const found = inTheWayOf(dir);
    if (found === null) continue;
    console.error(`error  cannot write to the folder '${dir}': '${found.at}' is ${found.what}.\nNothing was written. Pass another folder, or move '${found.at}' away and run this again.`);
    return 1;
  }
  // …and the other way round: a folder in the place of a file.
  const isFolder = (p: string): boolean => { try { return fs.statSync(p).isDirectory(); } catch { return false; /* not there, or not ours to look at: the write says why */ } };
  const folders = files.filter((f) => isFolder(f.file));
  if (folders.length) {
    for (const f of folders) console.error(`error  cannot write the file '${f.file}': a folder is there.`);
    console.error(`Nothing was written. Pass another folder, or move ${folders.length > 1 ? "those folders" : `'${folders[0]?.file}'`} away and run this again.`);
    return 1;
  }
  // What the files this run replaces called their tokens, read before they go. Only a name that is not in English can have changed.
  const written: Written[] = [];
  const emitOpts: EmitOpts = { tailwind: web !== undefined };
  if (writeGeneric) written.push(cssWritten(ds, emitOpts, "tokens.css", css), { name: "tokens.resolver.json", kind: "resolver", text: JSON.stringify(resolver, null, 2), names: () => resolverNames(ds, emitOpts) });
  if (tw !== undefined) written.push(cssWritten(ds, emitOpts, "theme.css", tw.text));
  if (native !== undefined && nativeOut) written.push(nativeWritten(ds, native, styles, nativeOut));
  const old = new Map<string, string>();
  if (hasRespelled(ds, styles)) for (const f of written) { try { old.set(f.name, fs.readFileSync(path.join(outDir, f.name), "utf8")); } catch { /* not there: nothing had an old name */ } }
  const failed = writeTogether(files);
  if (failed !== null) { console.error("error  " + failed); return 1; }
  // a catalog whose variables are ALL library (remote) ones is a consuming file's design-system pull — the
  // library variables something in that file references, not the library's catalog. Mixed → nothing to say.
  // A screen's own slice (<Screen>.vars.json) or the merged variables.json of a consuming file is ALL
  // remote by nature and is the documented theme input there, so only a catalog file warns.
  const vars = ds.variables || [];
  const slice = /\.vars\.json$/i.test(input) || path.basename(input) === MERGED_VARIABLES_FILE;
  if (!slice && vars.length && vars.every((v) => v.remote === true)) {
    warnings.push(`all ${vars.length} variable(s) in ${input} are remote:true — this is a design-system pull of a file that CONSUMES a library (only the library variables it references), not the library's catalog; open the library file and run \`dtwin pull --as-library "<name>"\` for the catalog`);
  }
  if (isP3(ds.colorProfile)) warnings.push(`this Figma file is Display P3: ${[...cssFiles, ...(nativeOut ? [nativeOut.file] : [])].join(", ")} hold${cssFiles.length + (nativeOut ? 1 : 0) > 1 ? "" : "s"} ${P3_SAYS}${writeGeneric ? "" : " (pass --also-generic to write it)"}`);
  const mixedRoot = mixedRootModes(ds);
  if (mixedRoot) warnings.push(mixedRoot);
  warnings.forEach((w) => console.error("warn  " + w));
  // a suggestion only, printed — not written into theme.css, which the user moves into the app.
  if (writeGeneric && hasStyles) console.error(`note  tokens.dtcg.json, tokens.resolver.json and ${RESOLVER_DIR}/ hold variables only: the ${stylesCount(styles)} beside the catalog are in ${[...cssFiles, ...(nativeOut ? [nativeOut.file] : [])].join(", ")}`);
  for (const line of renameNotes(written, old, (name) => path.join(outDir, name), ds, styles)) console.error(line);
  if (webFile !== undefined) console.error("note  " + TAILWIND_SOURCE_NOT_NOTE);
  if (hasTarget) {
    const genericNote = writeGeneric
      ? ` (+ the generic set: tokens.dtcg.json, tokens.css, tokens.resolver.json, ${genericCount} file(s) under ${RESOLVER_DIR}/ — also written here because --also-generic was passed)`
      : ` — the generic handoff set (tokens.dtcg.json, tokens.css, tokens.resolver.json, tokens/) was NOT written here; it belongs under design/, not the app's source tree (pass --also-generic to also write it to ${outDir})`;
    console.log(`wrote ${canonicalFile} to ${outDir} — this is the file your app should import${genericNote} (${(ds.variables || []).length} variables${styleCounts})`);
  } else {
    console.log(`wrote tokens.dtcg.json + tokens.css + tokens.resolver.json (+${genericCount} set files under ${RESOLVER_DIR}/) (${(ds.variables || []).length} variables${styleCounts})`);
  }
  return 0;
}

if (import.meta.main) runCli(main, { name: "tokens" }); // exitCode, never exit(): every printed line drains first (proc.ts)

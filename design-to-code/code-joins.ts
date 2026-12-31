// code-joins.ts — a plan's token rows and icon instances joined to what the project's own code already has, read from
// one committed file, the code map (design/code-map.json):
//
//   { "version": 1,
//     "tokens":     { "<Figma variable name or key>": "<code token>" },   the project's own answers, joined first
//     "icons":      { "<Figma component name, key or set key>": "<module>#<export>" },
//     "tokenFiles": ["src/styles/theme.css"],   the code's token definitions (project-relative): CSS custom properties
//                                               in :root / @theme / @layer, top-level SCSS $variables, or a flat JSON
//                                               name -> value object (any stack)
//     "tailwind":   true }                      spacing and size rows join Tailwind's default spacing scale
//
// A token row joins, in this order: the map's `tokens` (by Figma key, then name); else the ONE code token whose value is
// the row's (a colour compared as a colour, a length in px with 1rem = 16px, a weight as a bare number); else, with
// `tailwind`, the default spacing step (16px -> "4"). Nothing is guessed: a value two code tokens hold, or none, joins
// nothing and says so in a warning — an ambiguous project value never falls through to the scale. The result is a lead
// (plan-skeleton's skeleton-owned `codeJoin`), never the person-owned `codeToken`. No file I/O here.
import type { CodeJoin, CodeJoinWarning, CodeUsage, CodeUsageWarning, ComponentPropValues, JsonValue } from "./types.ts";
import { isJsonObject } from "./types.ts";
import { colorKey, formatHex, parseCssColor } from "./color.ts";
import { CUSTOM_PROPERTY, NAME_CHAR } from "./token-naming.ts";
import { nullProto } from "../bridge/src/json-util.ts";

/** Where the code map is committed, project-relative (plan-skeleton's default for --code-map). */
export const CODE_MAP_FILE = "design/code-map.json";

export interface CodeMap {
  version: 1;
  tokens?: Record<string, string>;
  icons?: Record<string, string>;
  tokenFiles?: string[];
  tailwind?: boolean;
}

/** "<module>#<export>", split at the last '#'; null when either side is empty. */
function splitTarget(s: string): { module: string; export: string } | null {
  const i = s.lastIndexOf("#");
  const module = s.slice(0, i).trim(), exp = s.slice(i + 1).trim();
  return i > 0 && module && exp ? { module, export: exp } : null;
}

const isStringRecord = (x: unknown, ok: (v: string) => boolean): boolean => isJsonObject(x) && Object.values(x).every((v) => typeof v === "string" && ok(v));

/** Why `x` is not a code map, or null. */
export function codeMapProblem(x: unknown): string | null {
  if (!isJsonObject(x)) return "is not a JSON object";
  if (x.version !== 1) return "has no \"version\": 1";
  if (x.tokens !== undefined && !isStringRecord(x.tokens, (v) => v.trim() !== "")) return "\"tokens\" must map each Figma variable name or key to a code token name";
  if (x.icons !== undefined && !isStringRecord(x.icons, (v) => splitTarget(v) !== null)) return "\"icons\" must map each Figma component to \"<module>#<export>\"";
  if (x.tokenFiles !== undefined && !(Array.isArray(x.tokenFiles) && x.tokenFiles.every((f) => typeof f === "string" && f.trim() !== ""))) return "\"tokenFiles\" must be a list of project-relative paths";
  if (x.tailwind !== undefined && typeof x.tailwind !== "boolean") return "\"tailwind\" must be true or false";
  return null;
}
export function isCodeMap(x: unknown): x is CodeMap { return codeMapProblem(x) === null; }
isCodeMap.expected = "a code map: {\"version\": 1, \"tokens\"?, \"icons\"?, \"tokenFiles\"?, \"tailwind\"?}";

// ---------------------------------------------------------------- the code's tokens

export type CodeTokenValue = string | number;
export interface CodeTokens { tokens: Map<string, CodeTokenValue>; warnings: string[] }

// The blocks whose custom properties are the default theme: :root, html, :host, @theme (any modifier), and @layer
// around them. A mode block ([data-theme="dark"]), a media query or a component's own property is not.
const ROOTISH = /^(?::root|html|:host|@theme(?:\s+[\w-]+)*|@layer(?:\s[\s\S]*)?)$/i;
const rootish = (prelude: string): boolean => prelude.split(",").every((p) => ROOTISH.test(p.trim()));

const DECLARED = new RegExp(String.raw`^(${CUSTOM_PROPERTY}|\$${NAME_CHAR}+)\s*:\s*([\s\S]*?)\s*(?:!important|!default)?\s*$`);

/** Every custom property (and top-level SCSS $variable) a stylesheet defines for its default theme, as written. */
function stylesheetTokens(text: string, out: Map<string, CodeTokenValue>): void {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const stack: string[] = [];
  let start = 0;
  const declare = (raw: string): void => {
    const m = DECLARED.exec(raw.trim());
    if (!m || m[1] === undefined || m[2] === undefined || m[2] === "") return;
    const scss = m[1].startsWith("$");
    if (scss ? stack.length === 0 : stack.length > 0 && stack.every(rootish)) out.set(m[1], m[2]);
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") { const j = src.indexOf(c, i + 1); i = j < 0 ? src.length : j; continue; }
    if (c === "{") { stack.push(src.slice(start, i).trim()); start = i + 1; }
    else if (c === "}") { declare(src.slice(start, i)); stack.pop(); start = i + 1; }
    else if (c === ";") { declare(src.slice(start, i)); start = i + 1; }
  }
}

const VAR_REF = new RegExp(String.raw`^var\(\s*(${CUSTOM_PROPERTY})\s*(?:,([\s\S]*))?\)$`);

/** The code's tokens from its files (`rel` names the format: .json, else a stylesheet), with whole-value var() followed. */
export function codeTokensOf(files: ReadonlyArray<{ rel: string; text: string }>): CodeTokens {
  const raw = new Map<string, CodeTokenValue>();
  const warnings: string[] = [];
  for (const f of files) {
    if (/\.json$/i.test(f.rel)) {
      let doc: unknown;
      try { doc = JSON.parse(f.text) as unknown; } catch (e) { warnings.push(`${f.rel}: not JSON (${String(e)}) — no tokens read from it`); continue; }
      if (!isJsonObject(doc)) { warnings.push(`${f.rel}: not a name -> value object — no tokens read from it`); continue; }
      const skipped: string[] = [];
      for (const [k, v] of Object.entries(doc)) { if (typeof v === "string" || typeof v === "number") raw.set(k, v); else skipped.push(k); }
      if (skipped.length) warnings.push(`${f.rel}: ${skipped.length} entr${skipped.length === 1 ? "y is" : "ies are"} not a string or number value (${skipped.slice(0, 3).join(", ")}) — a token file is a flat name -> value object`);
    } else stylesheetTokens(f.text, raw);
  }
  const tokens = new Map<string, CodeTokenValue>();
  for (const [name, v] of raw) {
    let cur: CodeTokenValue | undefined = v;
    const seen = new Set([name]);
    for (let ref = typeof cur === "string" ? VAR_REF.exec(cur.trim()) : null; ref && ref[1] !== undefined; ref = typeof cur === "string" ? VAR_REF.exec(cur.trim()) : null) {
      const fallback = ref[2]?.trim();
      const declared = raw.get(ref[1]);
      // var(--x, <fallback>): the fallback when --x is not defined (a strictly shorter text, so no loop); a loop can only
      // run through declared properties
      if (declared === undefined) { cur = fallback ? fallback : undefined; continue; }
      if (seen.has(ref[1])) { cur = undefined; break; }
      seen.add(ref[1]);
      cur = declared;
    }
    if (cur === undefined) warnings.push(`${name}: its var() does not resolve to a value — not joined`);
    else tokens.set(name, cur);
  }
  return { tokens, warnings };
}

// ---------------------------------------------------------------- comparing values

const LENGTH_KINDS = new Set(["spacing", "size", "radius", "borderWidth", "fontSize"]);
const NUMBER_KINDS = new Set(["fontWeight", "number"]); // not opacity: Figma's are 0–100 percentages, CSS's 0–1
const STRING_KINDS = new Set(["string", "fontStyle"]);
// Rounded only past float noise (0.3rem × 16 = 4.800000000000001): 16.0004px is not 16px.
const num = (n: number): string => String(Math.round(n * 1e9) / 1e9);
const NUMBER = "-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";

/** A code value's comparison keys: "color:#rrggbbaa", "len:<px>", "num:<n>" or "str:<lowercased>". A number (a JSON
 *  token file's: a native stack writes dimensions unitless) is both a length and a bare number. */
function codeKeys(v: CodeTokenValue): string[] {
  if (typeof v === "number") return ["num:" + num(v), "len:" + num(v)];
  return [codeKey(v)];
}
function codeKey(v: string): string {
  const s = v.trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
  const c = parseCssColor(s);
  if (c) return "color:" + (colorKey(formatHex(c)) ?? "");
  const len = new RegExp(`^(${NUMBER})(px|rem)$`, "i").exec(s);
  if (len && len[1] !== undefined) return "len:" + num(Number(len[1]) * (len[2]?.toLowerCase() === "rem" ? 16 : 1));
  if (new RegExp(`^${NUMBER}$`).test(s)) return "num:" + num(Number(s));
  return "str:" + s.toLowerCase();
}

/** A Figma row's value as the same key, or null when its kind is not compared by value. */
function figmaKey(kind: string, value: JsonValue | null | undefined): string | null {
  if (kind === "color" && typeof value === "string") { const k = colorKey(value); return k ? "color:" + k : null; }
  if (typeof value === "number" && Number.isFinite(value)) return LENGTH_KINDS.has(kind) ? "len:" + num(value) : NUMBER_KINDS.has(kind) ? "num:" + num(value) : null;
  if (STRING_KINDS.has(kind) && typeof value === "string") return "str:" + value.trim().toLowerCase();
  return null;
}

// Tailwind's default spacing scale (v3, kept by v4): step n is n × 4px; "px" is 1px.
const TAILWIND_STEPS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96];
function tailwindStep(kind: string, value: JsonValue | null | undefined): string | null {
  if ((kind !== "spacing" && kind !== "size") || typeof value !== "number") return null;
  if (value === 1) return "px";
  return TAILWIND_STEPS.includes(value / 4) ? String(value / 4) : null;
}

// ---------------------------------------------------------------- the joins

export interface JoinContext { map: CodeMap; codeTokens: Map<string, CodeTokenValue> }
export interface TokenJoinInput {
  figmaName: string; key?: string | null; kind: string; value: JsonValue | null | undefined;
  /** several same-named variables (plan-skeleton's keyCandidates): `value` is only the first one's */
  keyCandidates?: ReadonlyArray<{ value: JsonValue }>;
}
export interface TokenJoinResult { join: CodeJoin | null; warnings: CodeJoinWarning[] }

/** The code tokens keyed by value, built once per token map. */
const byValueCache = new WeakMap<Map<string, CodeTokenValue>, Map<string, string[]>>();
function byValue(tokens: Map<string, CodeTokenValue>): Map<string, string[]> {
  let idx = byValueCache.get(tokens);
  if (!idx) {
    idx = new Map();
    for (const [name, v] of tokens) for (const k of codeKeys(v)) idx.set(k, [...(idx.get(k) ?? []), name]);
    byValueCache.set(tokens, idx);
  }
  return idx;
}

export function joinToken(row: TokenJoinInput, ctx: JoinContext): TokenJoinResult {
  const mapped = ctx.map.tokens;
  const own = (k: string | null | undefined): string | undefined => (k && mapped && Object.hasOwn(mapped, k) ? mapped[k] : undefined);
  const fromMap = own(row.key) ?? own(row.figmaName);
  if (fromMap !== undefined) return { join: { codeToken: fromMap, by: "token-map" }, warnings: [] };
  const shown = JSON.stringify(row.value ?? null);
  const values = new Set((row.keyCandidates || []).map((c) => JSON.stringify(c.value)));
  if (values.size > 1) return { join: null, warnings: [{ code: "ambiguous-value", message: `'${row.figmaName}': ${row.keyCandidates?.length ?? 0} variables of this name hold different values (${[...values].join(", ")}) — not joined by value; decide which one the design means, or name its code token in the code map's tokens` }] };
  const fk = figmaKey(row.kind, row.value);
  const hits = fk === null ? [] : (byValue(ctx.codeTokens).get(fk) ?? []);
  const one = hits[0];
  if (hits.length === 1 && one !== undefined) return { join: { codeToken: one, by: "value" }, warnings: [] };
  if (hits.length > 1) {
    const list = [...hits].sort();
    return { join: null, warnings: [{ code: "ambiguous-value", message: `'${row.figmaName}' ${shown}: ${hits.length} code tokens hold this value (${list.slice(0, 5).join(", ")}${list.length > 5 ? ", …" : ""}) — not joined; name one in the code map's tokens` }] };
  }
  const step = ctx.map.tailwind ? tailwindStep(row.kind, row.value) : null;
  if (step !== null) return { join: { codeToken: step, by: "tailwind-scale" }, warnings: [] };
  const why = fk === null && !(ctx.map.tailwind && (row.kind === "spacing" || row.kind === "size"))
    ? `a ${row.kind} value is not compared by value`
    : "no code token holds this value" + (ctx.map.tailwind && (row.kind === "spacing" || row.kind === "size") ? " and it is not a Tailwind spacing step" : "");
  return { join: null, warnings: [{ code: "no-code-token", message: `'${row.figmaName}' ${shown}: ${why} — stays raw; add it to the code map's tokens if the code has it` }] };
}

export interface IconInput { key: string | null; setKey: string | null; name: string; props?: ComponentPropValues | null }
export interface IconUsageResult { usage: CodeUsage & { via: "icon-map" }; warnings: CodeUsageWarning[] }

/** The code icon the code map's `icons` names for this instance (by key, set key, then component name), or null. */
export function iconUsageOf(inst: IconInput, map: CodeMap): IconUsageResult | null {
  const icons = map.icons;
  if (!icons) return null;
  const hit = [inst.key, inst.setKey, inst.name].find((k): k is string => !!k && Object.hasOwn(icons, k));
  const target = hit !== undefined ? splitTarget(icons[hit] ?? "") : null;
  if (!target) return null;
  // The icon map has no prop table: every prop the instance carries is left out and named, never guessed.
  const warnings: CodeUsageWarning[] = Object.entries(inst.props || {}).map(([p, v]) => ({
    code: "uncovered-prop", prop: p.replace(/#[^#]*$/, ""),
    message: `'${inst.name}': the code map's icons entry has no prop table, so Figma prop '${p.replace(/#[^#]*$/, "")}' (${JSON.stringify(v)}) is not translated — map the component in the component map to translate it`,
  }));
  return { usage: { module: target.module, export: target.export, status: "active", props: nullProto(), slots: nullProto(), via: "icon-map" }, warnings };
}

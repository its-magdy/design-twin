// css-tokens.ts — a CSS file of custom properties read for `seedTokens` (token-seed.ts seedFromCss builds the tables).
// Two halves: where each custom property is declared (the file's rules, read into declarations and the mode each one
// sets), and what one value is (a colour, a dimension, a number, a string, an alias, or why none of them).
//
// Where (cssDeclarations):
//   :root, html, Tailwind's @theme (and @theme inline)    the base value (the default mode)
//   [data-theme="dark"], :root[data-theme=dark], .dark,    mode `dark` of the theme (a bare class only when it is
//   .light, html.dark, :root.dark,                        .dark or .light; another class must be on :root or html)
//   @media (prefers-color-scheme: dark) { :root { … } }   (a theme selector not on :root or html is read as if it were)
//   [data-density="compact"] (another data- attribute)    mode `compact` of a set of modes of its own, by attribute
//   @layer                                                read through
//   any other selector, @media, @supports, @container,     not read: each custom property there is listed with where it
//   a rule nested in a rule                               was (a token also set in :root is seeded from there)
//   @font-face, @keyframes, @property, @page, @import, …  passed over (they hold no tokens)
// A selector list with :root and a theme selector (`:root, [data-theme="light"]`) names the default mode.
// A selector in `:is(…)` or `:where(…)` names no mode: alone it is "any other selector", and in a list it is passed over.
// design-to-code's tokens.css relies on that: it writes there the brand modes that only repeat a block's values (#501).
//
// What (cssTokenValue): `var(--x)` is an alias of x (a fallback is not read); hex, rgb(), hsl(), hwb(), oklab(),
// oklch(), color(srgb …), a named colour and `transparent` are a colour (sRGB hex; an oklab, oklch or color(srgb …)
// colour outside sRGB is clipped, and said); px, rem and em are a dimension; a bare number a number; a quoted string or words a string
// (a font list's first family). Anything else (calc(), a shorthand of several parts, another unit, a colour space other
// than sRGB, light-dark(), a CSS-wide keyword) is a reason, never a value.
//
// Pure: no Node, no file system (seed-file.ts reads the file). Names are free text: Maps only, never object keys.

import { hslRgb } from "./hex-color.ts";

/** One set of modes: the theme (data-theme, a class, prefers-color-scheme), or another attribute's name. */
export const THEME_AXIS = "theme";
/** Where one declaration of a custom property sets its value. A mode set by a selector that is not on :root or html
 *  (`.dark`, `[data-theme="dark"]`) is bare: it is read as if on the root element (see seedFromCss). `bareSpec` is the
 *  specificity of the list's bare selectors for the mode (what an element inside the root weighs), 0 when none is. */
export interface CssTarget { root: boolean; rootSpec: number; modes: Array<{ axis: string; mode: string; spec: number; bareSpec: number }> }
export interface CssDecl {
  /** the property's name without its leading `--`, escapes read */
  name: string;
  value: string;
  /** null when it is not read (`skipped` says where it was) */
  target: CssTarget | null;
  skipped: string | null;
  line: number;
  /** what the cascade weighs (cssWins): `!important`, the cascade layer's key, and the place in the file */
  important: boolean;
  layer: readonly number[];
  order: number;
}
/** The last part of every layer key: a layer's own declarations, after its sublayers (CSS's implicit final layer). */
const OWN_LAYER = Number.MAX_SAFE_INTEGER;
/** Layer keys in cascade order: each part is a layer's place among its siblings (the order the file first names them),
 *  the last OWN_LAYER; unlayered is [OWN_LAYER]. Below 0 when `a` comes first (it loses, for a normal declaration). */
function layerOrder(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length && i < b.length; i++) { const x = a[i] ?? 0, y = b[i] ?? 0; if (x !== y) return x < y ? -1 : 1; }
  return a.length - b.length;
}
/** Does declaration `a`, of specificity `sa`, win the cascade over `b` (of `sb`) on one element? Importance, then the
 *  layer (a later layer wins, and a layer's own declarations win over its sublayers'; all reversed for !important),
 *  then specificity, then the later one. */
export function cssWins(a: CssDecl, sa: number, b: CssDecl, sb: number): boolean {
  if (a.important !== b.important) return a.important;
  const l = layerOrder(a.layer, b.layer);
  if (l !== 0) return a.important ? l < 0 : l > 0;
  if (sa !== sb) return sa > sb;
  return a.order > b.order;
}
export interface CssRead {
  decls: CssDecl[];
  /** the default mode's name for a set of modes, when a selector list named it with :root */
  rootNames: Map<string, string>;
}

class CssError extends Error {}
/** The deepest a file's blocks nest (a rule in @layer in @media is 3). */
export const MAX_CSS_DEPTH = 32;

/** A CSS name or string with its escapes read: `\` and up to six hex digits (and one space after them), or `\` and a
 *  character. */
export function cssUnescape(s: string): string {
  return s.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|([\s\S]))/g, (_m, hex: string | undefined, ch: string | undefined) => {
    if (hex !== undefined) {
      const n = parseInt(hex, 16);
      return n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? "�" : String.fromCodePoint(n);
    }
    return ch === "\n" ? "" : ch ?? "";
  });
}

const HEX = /[0-9a-fA-F]/;
/** The end of the CSS name that starts at `i` in `s`: name characters and escapes, each escape read once (a `\` and up
 *  to six hex digits and one white space after them, or a `\` and a character). Linear: no regex backtracking. */
export function cssNameEnd(s: string, i: number): number {
  let k = i;
  while (k < s.length) {
    const ch = s.charAt(k);
    if (ch === "\\") {
      const nx = s.charAt(k + 1);
      if (nx === "" || nx === "\n") break;
      if (!HEX.test(nx)) { k += 2; continue; }
      let h = k + 1;
      while (h < s.length && h < k + 7 && HEX.test(s.charAt(h))) h++;
      if (/[ \t\n]/.test(s.charAt(h))) h++;
      k = h;
      continue;
    }
    if (/[\w-]/.test(ch) || ch.charCodeAt(0) > 0x7f) { k++; continue; }
    break;
  }
  return k;
}
/** `t` without the white space at either end, except a space an escape holds (`--x\ `). */
function trimCss(t: string): string {
  let e = t.length;
  while (e > 0 && /\s/.test(t.charAt(e - 1))) {
    let slashes = 0;
    for (let x = e - 2; x >= 0 && t.charAt(x) === "\\"; x--) slashes++;
    if (slashes % 2 === 1) break;
    e--;
  }
  return t.slice(0, e).replace(/^\s+/, "");
}

const ROOT_SEL = /^(?::root|html)$/i;
const ATTR_SEL = /^(?::root|html)?\[\s*(data-[\w-]+)\s*=\s*(?:"((?:[^"\\\n]|\\[\s\S])*)"|'((?:[^'\\\n]|\\[\s\S])*)'|((?:[\w-]|\\[\s\S])+))\s*(?:[iIsS]\s*)?\]$/;
/** A class on :root or html (`html.dark`), or the bare `.dark` / `.light` (Tailwind's and most kits' dark class): a
 *  bare class of another name is a component's own scope, not a mode. */
const CLASS_SEL = /^(?::root|html)\.((?:[\w-]|\\[\s\S])+)$/i;
const BARE_MODE_CLASS = /^\.(dark|light)$/i;
const SCHEME_MEDIA = /^@media\s*\(\s*prefers-color-scheme\s*:\s*([A-Za-z-]+)\s*\)$/i;
/** The values prefers-color-scheme matches, as their mode (another value's block is not read). */
const SCHEMES = new Set(["light", "dark"]);
/** At-rules whose body is rules, read as not holding tokens: a custom property in them is listed with where it was. */
const SKIPPED_AT = new Set(["media", "supports", "container", "scope", "document", "starting-style", "-moz-document"]);
/** Of those, the conditions on the whole page (not on an element): a layer first named under one that is not read
 *  takes no place in the order. A layer under @container or @scope takes its place wherever it is named. */
const PAGE_CONDITIONS = new Set(["media", "supports", "document", "-moz-document"]);

/** Where `sel` sets its custom properties: the base (root), a mode of a set of modes, or null (not read). */
function selectorTarget(sel: string): { root: true; spec: number } | { axis: string; mode: string; spec: number; bareSpec: number } | null {
  const s = sel.trim();
  // Specificity as a number (ids unused): a pseudo-class, a class or an attribute 100, an element 1.
  const spec = (/^:root/i.test(s) ? 100 : /^html/i.test(s) ? 1 : 0) + (/^(?::root|html)?[.[]/i.test(s) ? 100 : 0);
  const bareSpec = /^(?::root|html)/i.test(s) ? 0 : spec;
  if (ROOT_SEL.test(s)) return { root: true, spec };
  // A hex escape may end in a line feed (a backslash, 64, a line feed, then ark is dark): read it as the space it is.
  const a = ATTR_SEL.exec(s.replace(/(\\[0-9a-fA-F]{1,6})\n/g, "$1 "));
  if (a && a[1]) {
    const attr = a[1].toLowerCase();
    const mode = cssUnescape(a[2] ?? a[3] ?? a[4] ?? "");
    return mode.trim() ? { axis: attr === "data-theme" ? THEME_AXIS : attr, mode, spec, bareSpec } : null;
  }
  const c = CLASS_SEL.exec(s) ?? BARE_MODE_CLASS.exec(s);
  if (c && c[1]) return { axis: THEME_AXIS, mode: cssUnescape(c[1]), spec, bareSpec };
  return null;
}

/** Split at the top-level commas (not in a string, brackets or parentheses). */
function splitTop(s: string, sep: "," | "space"): string[] {
  const out: string[] = [];
  let depth = 0, cur = "", quote = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (quote) { cur += ch; if (ch === "\\") { cur += s.charAt(i + 1); i++; } else if (ch === quote) quote = ""; continue; }
    if (ch === "\\") { cur += ch + s.charAt(i + 1); i++; continue; }
    if (ch === "\"" || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if ((ch === ")" || ch === "]") && depth > 0) depth--;
    const at = sep === "," ? ch === "," : /\s/.test(ch);
    if (at && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return sep === "," ? out.map((x) => x.trim()) : out.filter((x) => x.length > 0);
}

/** Every custom property of a CSS file, where it is declared and what it sets, or why the file cannot be read (a block
 *  never closed, a `}` closing nothing, a comment or string never ended). */
export function cssDeclarations(input: string): { read: CssRead } | { error: string } {
  // CSS's own input preprocessing: CR LF, CR and FF are a line feed, NUL a replacement character.
  const src = input.replace(/\r\n?|\f/g, "\n").replace(/\0/g, "\ufffd");
  const decls: CssDecl[] = [];
  /** The layers as a tree: each layer's sublayers by name, their place the order the file first names them. */
  interface LayerNode { place: number; subs: Map<string, LayerNode> }
  const layerRoot: LayerNode = { place: 0, subs: new Map() };
  /** The cascade key of a layer's own declarations (cssWins): its place among its siblings at each level, then
   *  OWN_LAYER. Naming a layer the first time gives it its place. A path deeper than MAX_CSS_DEPTH is refused. */
  const layerKey = (path: readonly string[], at: number): number[] => {
    if (path.length > MAX_CSS_DEPTH) throw new CssError("the layer at line " + lineAt(at) + " is nested more than " + MAX_CSS_DEPTH + " deep");
    const key: number[] = [];
    let node = layerRoot;
    for (const name of path) {
      let sub = node.subs.get(name);
      if (!sub) { sub = { place: node.subs.size, subs: new Map() }; node.subs.set(name, sub); }
      key.push(sub.place);
      node = sub;
    }
    key.push(OWN_LAYER);
    return key;
  };
  /** A layer name's parts (`a.b` is b inside a), their escapes read (`\61` is `a`). */
  const layerPath = (name: string): string[] => {
    // Each part is a CSS name read through its escapes (an escaped `.` is part of the name, not a separator).
    const t = name.trim(), parts: string[] = [];
    for (let i = 0; ;) {
      const e = cssNameEnd(t, i);
      parts.push(cssUnescape(t.slice(i, e)));
      if (t.charAt(e) !== ".") break;
      i = e + 1;
    }
    return parts;
  };
  let anonymous = 0;
  const rootNames = new Map<string, string>();
  const breaks: number[] = [];
  for (let k = src.indexOf("\n"); k >= 0; k = src.indexOf("\n", k + 1)) breaks.push(k);
  /** The 1-based line of index `i` (a binary search of the line breaks before it). */
  const lineAt = (i: number): number => {
    let lo = 0, hi = breaks.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((breaks[mid] ?? 0) < i) lo = mid + 1; else hi = mid; }
    return lo + 1;
  };
  /** The index just past a comment or string that starts at `i`, else `i`. */
  const skipOver = (i: number, end: number): number => {
    const ch = src.charAt(i);
    if (ch === "/" && src.charAt(i + 1) === "*") {
      const k = src.indexOf("*/", i + 2);
      if (k < 0 || k + 2 > end) throw new CssError("a comment that starts at line " + lineAt(i) + " is never closed");
      return k + 2;
    }
    if (ch === "\"" || ch === "'") {
      for (let k = i + 1; k < end; k++) {
        const c = src.charAt(k);
        if (c === "\\") {
          // A hex escape takes up to six digits and one white space (a line feed too) after them.
          if (!HEX.test(src.charAt(k + 1))) { k++; continue; }
          let h = k + 1;
          while (h < end && h < k + 7 && HEX.test(src.charAt(h))) h++;
          if (/[ \t\n]/.test(src.charAt(h))) h++;
          k = h - 1;
          continue;
        }
        if (c === ch) return k + 1;
        if (c === "\n") break;
      }
      throw new CssError("a string that starts at line " + lineAt(i) + " is never closed");
    }
    return i;
  };
  /** The first of `stops` at the top level from `i` (not in a comment, a string or parentheses), or `end`. */
  const scanTo = (i: number, end: number, stops: string): number => {
    let depth = 0;
    for (let k = i; k < end;) {
      const past = skipOver(k, end);
      if (past !== k) { k = past; continue; }
      const ch = src.charAt(k);
      if (ch === "\\") { k += 2; continue; }
      // A bracket never closed ends at a block's brace.
      if (depth > 0 && (ch === "{" || ch === "}")) depth = 0;
      if (depth === 0 && stops.indexOf(ch) >= 0) return k;
      if (ch === "(" || ch === "[") depth++;
      else if ((ch === ")" || ch === "]") && depth > 0) depth--;
      k++;
    }
    return end;
  };
  /** The `}` that closes the `{` at `open`. */
  const closeOf = (open: number, end: number): number => {
    let depth = 1;
    for (let k = open + 1; k < end;) {
      const past = skipOver(k, end);
      if (past !== k) { k = past; continue; }
      const ch = src.charAt(k);
      if (ch === "\\") { k += 2; continue; }
      if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) return k;
      k++;
    }
    throw new CssError("the '{' at line " + lineAt(open) + " is never closed");
  };
  /** The end of a custom property's value from `i`: the first `;` outside every (), [] and {} it opens (a `;` inside
   *  `foo({a:1}; b)` is the value's), or `end`. */
  const valueEnd = (i: number, end: number): number => {
    const open: string[] = [];
    for (let k = i; k < end;) {
      const past = skipOver(k, end);
      if (past !== k) { k = past; continue; }
      const ch = src.charAt(k);
      if (ch === "\\") { k += 2; continue; }
      if (ch === "(") open.push(")");
      else if (ch === "[") open.push("]");
      else if (ch === "{") open.push("}");
      else if (ch === ")" || ch === "]" || ch === "}") { if (open[open.length - 1] === ch) open.pop(); }
      else if (ch === ";" && !open.length) return k;
      k++;
    }
    return end;
  };
  const NAME_CH = (c: string): boolean => /[\w\\-]/.test(c) || c.charCodeAt(0) > 0x7f;
  /** The text of [a, b) with its comments (not a string's `/*`) read as a space; or, in a selector or an at-rule's
   *  prelude (`joined`), as nothing, unless it parts one token (`@layer/**\/base` is `@layer base`, `:ro/**\/ot` is not
   *  `:root`, `@/**\/layer` is not `@layer`; `:root/**\/.dark` is one compound selector). Trimmed, keeping a space an escape holds. */
  const text = (a: number, b: number, joined = false): string => {
    let out = "";
    for (let k = a; k < b;) {
      const past = skipOver(k, b);
      if (past !== k) {
        if (src.charAt(k) !== "/") out += src.slice(k, past);
        else if (!joined) out += " "; // `out` not read here: that takes quadratic time over many comments
        else { const before = out.charAt(out.length - 1); out += (NAME_CH(before) || before === "@" || before === "#") && NAME_CH(src.charAt(past)) ? " " : ""; }
        k = past;
        continue;
      }
      if (src.charAt(k) === "\\") { out += src.slice(k, k + 2); k += 2; continue; }
      out += src.charAt(k);
      k++;
    }
    return trimCss(out);
  };
  /** Runs of white space as one space, outside strings (a quoted attribute value keeps its own). */
  const squash = (t: string): string => {
    let out = "", quote = "";
    for (let k = 0; k < t.length; k++) {
      const ch = t.charAt(k);
      if (quote) { out += ch; if (ch === "\\") { out += t.charAt(k + 1); k++; } else if (ch === quote) quote = ""; continue; }
      if (ch === "\\") { out += ch + t.charAt(k + 1); k++; continue; }
      if (ch === "\"" || ch === "'") { quote = ch; out += ch; continue; }
      if (/\s/.test(ch)) { if (!out.endsWith(" ")) out += " "; continue; }
      out += ch;
    }
    return out.trim();
  };
  /** `layer`: the path of the cascade layer the rules are in (empty: no layer). */
  /** `noLayers`: under a page condition that is not read (PAGE_CONDITIONS), where no layer takes its place. A layer
   *  first named under @media (prefers-color-scheme) is ranked as if it applied in every mode. */
  type Ctx = ({ kind: "plain" } | { kind: "scheme"; mode: string } | { kind: "skip"; where: string; noLayers: boolean }) & { layer: readonly string[] };
  const noLayers = (ctx: Ctx): boolean => ctx.kind === "skip" && ctx.noLayers;
  /** A context's layer key. Under a condition that is not read (`skip`) no layer is named: a layer first named under
   *  `@media print` takes its place only where that applies, and the declarations there are not seeded anyway. */
  const rankOf = (ctx: Ctx, at: number): readonly number[] => (noLayers(ctx) ? [OWN_LAYER] : layerKey(ctx.layer, at));
  /** The declarations of a block at [i, end): each custom property, set at `target` (null: listed as `skipped`). */
  let depth = 0;
  /** One block deeper; past MAX_CSS_DEPTH the file is refused (each level is scanned once more). */
  const deeper = (at: number): void => { if (++depth > MAX_CSS_DEPTH) throw new CssError("the block at line " + lineAt(at) + " is nested more than " + MAX_CSS_DEPTH + " deep"); };
  const readDecls = (i: number, end: number, target: CssTarget | null, skipped: string | null, layer: readonly number[]): void => {
    deeper(i);
    for (let k = i; k < end;) {
      const colon = scanTo(k, end, ":;{");
      const rawName = colon < end && src.charAt(colon) === ":" ? text(k, colon) : "";
      if (rawName.startsWith("--")) {
        // A custom property's value runs on to the `;` outside every bracket and {} block it opens.
        const j = valueEnd(colon + 1, end);
        let value = text(colon + 1, j);
        // `value` is trimmed. No `\s*` before the `!`: tried from each space of a long run, it takes quadratic time.
        const imp = /!\s*important$/i.exec(value);
        if (imp) value = trimCss(value.slice(0, imp.index));
        decls.push({ name: cssUnescape(rawName.slice(2)), value, target, skipped, line: lineAt(colon), important: imp !== null, layer, order: decls.length });
        k = j + 1;
        continue;
      }
      const j = scanTo(k, end, ";{");
      if (j < end && src.charAt(j) === "{") {
        const close = closeOf(j, end);
        const prelude = squash(text(k, j, true));
        // CSS nesting: a nested rule (or @media) holds declarations, and none of them is read.
        readDecls(j + 1, close, null, "a rule nested in a rule ('" + prelude + "')", layer);
        k = close + 1;
        continue;
      }
      k = j + 1;
    }
    depth--;
  };
  const readRules = (i: number, end: number, ctx: Ctx): void => {
    deeper(i);
    for (let k = i; k < end;) {
      const j = scanTo(k, end, "{;}");
      if (j >= end) break; // a trailing statement with no `;` holds no token
      const ch = src.charAt(j);
      if (ch === "}") throw new CssError("the '}' at line " + lineAt(j) + " closes no block");
      if (ch === ";") {
        // `@layer a, b;` names layers (and so ranks them) before their blocks come, and so does an
        // `@import … layer(a)` (the file it imports is not read); @charset passes by.
        const st = squash(text(k, j, true));
        if (!noLayers(ctx) && /^@layer\s/i.test(st)) for (const n of st.slice(6).split(",")) if (n.trim()) layerKey([...ctx.layer, ...layerPath(n)], k);
        const imp = noLayers(ctx) ? null : /^@import\s[\s\S]*?\blayer(?:\(\s*([^)]*?)\s*\)|(?=\s|$))/i.exec(st);
        if (imp) layerKey([...ctx.layer, ...(imp[1] ? layerPath(imp[1]) : ["\0anonymous " + ++anonymous])], k);
        k = j + 1;
        continue;
      }
      const close = closeOf(j, end);
      const prelude = squash(text(k, j, true));
      k = close + 1;
      if (prelude.startsWith("@")) {
        const name = (/^@([\w-]+)/.exec(prelude)?.[1] ?? "").toLowerCase();
        if (name === "layer") {
          const own = prelude.slice(6).trim();
          if (noLayers(ctx)) { readRules(j + 1, close, ctx); continue; }
          const path = [...ctx.layer, ...(own ? layerPath(own) : ["\0anonymous " + ++anonymous])];
          layerKey(path, j);
          readRules(j + 1, close, { ...ctx, layer: path });
          continue;
        }
        if (name === "theme") {
          // Tailwind puts @theme in `@layer theme`: an unlayered :root wins over it.
          const layer = noLayers(ctx) ? [OWN_LAYER] : layerKey([...ctx.layer, "theme"], j);
          if (ctx.kind === "plain") readDecls(j + 1, close, { root: true, rootSpec: 100, modes: [] }, null, layer);
          else readDecls(j + 1, close, null, ctx.kind === "skip" ? ctx.where : prelude + " inside @media (prefers-color-scheme)", layer);
          continue;
        }
        if (name === "media" && ctx.kind === "plain") {
          const m = SCHEME_MEDIA.exec(prelude);
          const mode = m?.[1]?.toLowerCase();
          if (mode !== undefined && SCHEMES.has(mode)) { readRules(j + 1, close, { kind: "scheme", mode, layer: ctx.layer }); continue; }
        }
        if (SKIPPED_AT.has(name)) { readRules(j + 1, close, { kind: "skip", where: ctx.kind === "skip" ? ctx.where : prelude, noLayers: noLayers(ctx) || PAGE_CONDITIONS.has(name), layer: ctx.layer }); continue; }
        continue; // @font-face, @keyframes, @property, @page, …: no tokens
      }
      if (ctx.kind === "skip") { readDecls(j + 1, close, null, ctx.where, rankOf(ctx, j)); continue; }
      const target: CssTarget = { root: false, rootSpec: 0, modes: [] };
      for (const sel of splitTop(prelude, ",")) {
        const t = selectorTarget(sel);
        if (t === null) continue;
        if (ctx.kind === "scheme") {
          const at = target.modes.find((m) => m.mode === ctx.mode);
          if ("root" in t) { if (at) at.spec = Math.max(at.spec, t.spec); else target.modes.push({ axis: THEME_AXIS, mode: ctx.mode, spec: t.spec, bareSpec: 0 }); }
          continue;
        }
        if ("root" in t) { target.root = true; target.rootSpec = Math.max(target.rootSpec, t.spec); continue; }
        const at = target.modes.find((m) => m.axis === t.axis && m.mode === t.mode);
        // `:root.dark, .dark`: the root weighs the highest, a descendant with .dark the bare one's.
        if (at) { at.spec = Math.max(at.spec, t.spec); at.bareSpec = Math.max(at.bareSpec, t.bareSpec); } else target.modes.push(t);
      }
      if (!target.root && !target.modes.length) {
        readDecls(j + 1, close, null, ctx.kind === "scheme" ? "'" + prelude + "' inside @media (prefers-color-scheme: " + ctx.mode + ")" : "'" + prelude + "'", rankOf(ctx, j));
        continue;
      }
      // `:root, [data-theme="light"]`: the default mode of that set of modes is `light` (the first list to name it).
      if (target.root) for (const m of target.modes) if (!rootNames.has(m.axis)) rootNames.set(m.axis, m.mode);
      readDecls(j + 1, close, target, null, rankOf(ctx, j));
    }
    depth--;
  };
  try {
    readRules(0, src.length, { kind: "plain", layer: [] });
  } catch (e) {
    if (e instanceof CssError) return { error: e.message };
    throw e;
  }
  return { read: { decls, rootNames } };
}

// ---------------------------------------------------------------- values

/** What one custom property's value is: an alias, a typed value, or why it is neither. `note` is what was left out. */
export type CssValue =
  | { alias: string; note?: string }
  | { type: "color" | "number" | "string"; value: string | number; note?: string }
  | { type: "dimension"; value: { value: number; unit: "px" | "rem" | "em" }; note?: string }
  | { bad: string };

// `\d+(?:\.\d+)?`, not `\d+\.?\d*`: one way to split a digit run, so a long bad value is read in linear time. A `.`
// takes a digit after it, as in CSS (`1.px` is not a number and a unit).
const NUM = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
const NUM_RE = new RegExp("^" + NUM + "$");
const DIM_RE = new RegExp("^(" + NUM + ")([A-Za-z%]+)$");
const WORDS_RE = /^-?[A-Za-z_][\w-]*(?:\s+-?[A-Za-z_][\w-]*)*$/;
const CSS_WIDE = new Set(["inherit", "initial", "unset", "revert", "revert-layer"]);
/** A piece of the file as a reason quotes it: at most 60 characters. */
export const cssExcerpt = (s: string): string => (s.length > 60 ? s.slice(0, 57) + "…" : s);
const shown = cssExcerpt;

/** The CSS named colours (CSS Color 4), by name: their sRGB hex. */
const NAMED = new Map<string, string>(("aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 " +
  "black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 " +
  "chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b " +
  "darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f " +
  "darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f " +
  "darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 " +
  "dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 " +
  "goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 " +
  "ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 " +
  "lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a " +
  "lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 " +
  "limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 " +
  "mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 " +
  "midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 " +
  "olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee " +
  "palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 " +
  "rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 " +
  "seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa " +
  "springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 " +
  "white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32").split(" ").map((p): [string, string] => { const [n = "", h = ""] = p.split(":"); return [n, "#" + h]; }));

/** 0–1 channels and alpha as #rrggbb / #rrggbbaa. */
function hexOf(r: number, g: number, b: number, a: number): string {
  const to = (x: number): string => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0");
  const al = Math.round(Math.min(1, Math.max(0, a)) * 255);
  return "#" + to(r) + to(g) + to(b) + (al < 255 ? al.toString(16).padStart(2, "0") : "");
}

/** One component of a colour function: a number, a percentage (scaled to `pct` at 100%), an angle (as degrees, when
 *  `angle`), or `none` (0). NaN when it is none of them. */
function component(s: string | undefined, pct: number, angle = false): number {
  if (s === undefined) return NaN;
  const t = s.trim().toLowerCase();
  if (t === "none") return 0;
  if (NUM_RE.test(t)) return Number(t);
  const m = DIM_RE.exec(t);
  if (!m || m[1] === undefined) return NaN;
  const n = Number(m[1]), unit = m[2];
  if (unit === "%") return n / 100 * pct;
  if (!angle) return NaN;
  if (unit === "deg") return n;
  if (unit === "grad") return n * 0.9;
  if (unit === "rad") return n * 180 / Math.PI;
  if (unit === "turn") return n * 360;
  return NaN;
}

/** OKLab as sRGB channels (not clipped). */
function oklabRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const gamma = (x: number): number => { const ax = Math.abs(x); const y = ax <= 0.0031308 ? 12.92 * ax : 1.055 * ax ** (1 / 2.4) - 0.055; return x < 0 ? -y : y; };
  return [gamma(lin[0] ?? 0), gamma(lin[1] ?? 0), gamma(lin[2] ?? 0)];
}

/** The note on a colour hexOf clips: a channel outside 0 to 1 by more than half an 8-bit step (less is a conversion's
 *  rounding, which the hex does not show). */
function clippedNote(rgb: readonly number[], fn: string): string | undefined {
  const EPS = 0.5 / 255;
  return rgb.some((ch) => ch < -EPS || ch > 1 + EPS) ? "its " + fn + " colour is outside sRGB; it was clipped to the nearest sRGB channels" : undefined;
}

/** A colour function's arguments: three components, and the alpha (after `/`, or a legacy fourth). */
function colorArgs(inner: string): { c: string[]; alpha: string | undefined } | null {
  const [main = "", alpha, ...more] = inner.split("/");
  if (more.length) return null;
  const parts = main.indexOf(",") >= 0 ? main.split(",").map((x) => x.trim()) : main.trim().split(/\s+/);
  if (alpha !== undefined) return parts.length === 3 && alpha.trim() ? { c: parts, alpha: alpha.trim() } : null;
  if (parts.length === 4) return { c: parts.slice(0, 3), alpha: parts[3] };
  return parts.length === 3 ? { c: parts, alpha: undefined } : null;
}

/** A CSS colour as sRGB hex, or why not (null: it is not written as a colour at all). */
export function cssColor(raw: string): { hex: string; note?: string } | { bad: string } | null {
  const v = raw.trim();
  const lower = v.toLowerCase();
  if (v.startsWith("#")) {
    return /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v) ? { hex: hexOfHex(v) } : { bad: "not a hex colour: " + shown(v) };
  }
  if (lower === "transparent") return { hex: "#00000000" };
  const named = NAMED.get(lower);
  if (named !== undefined) return { hex: named };
  if (lower === "currentcolor") return { bad: "currentColor is the text colour where it is used, not a colour of its own" };
  const fn = /^([a-z-]+)\(([\s\S]*)\)$/.exec(lower);
  if (!fn || fn[1] === undefined || fn[2] === undefined) return null;
  const name = fn[1], inner = fn[2];
  if (name === "light-dark") return { bad: "light-dark() holds two modes in one value; give each mode's value in its own block ([data-theme=\"dark\"] { … })" };
  if (name === "color-mix") return { bad: "color-mix() is worked out by the browser; a Figma variable holds one colour" };
  const known = ["rgb", "rgba", "hsl", "hsla", "hwb", "oklab", "oklch", "color", "lab", "lch"];
  if (known.indexOf(name) < 0) return null;
  if (name === "lab" || name === "lch") return { bad: "a " + name + "() colour (a Figma variable holds sRGB; write it as hex, rgb(), hsl() or oklch())" };
  if (/\bfrom\b/.test(inner)) return { bad: "a relative colour (" + name + "(from …)) is worked out by the browser" };
  let space = "";
  let body = inner;
  if (name === "color") {
    const m = /^\s*([a-z0-9-]+)\s+([\s\S]*)$/.exec(inner);
    space = m?.[1] ?? "";
    body = m?.[2] ?? "";
    if (space !== "srgb") return { bad: "a color(" + (space || "?") + " …) colour (a Figma variable holds sRGB; color(srgb …) is read)" };
  }
  const args = colorArgs(body);
  const bad = { bad: "not a colour: " + shown(v) };
  if (!args) return bad;
  const alpha = args.alpha === undefined ? 1 : component(args.alpha, 1);
  if (!Number.isFinite(alpha)) return bad;
  const [c0, c1, c2] = args.c;
  let rgb: [number, number, number];
  let note: string | undefined;
  if (name === "rgb" || name === "rgba") {
    rgb = [component(c0, 255) / 255, component(c1, 255) / 255, component(c2, 255) / 255];
  } else if (name === "hsl" || name === "hsla" || name === "hwb") {
    const h = component(c0, NaN, true), x = component(c1, 100) / 100, y = component(c2, 100) / 100;
    const hue = ((h % 360) + 360) % 360;
    if (name === "hwb") {
      if (x + y >= 1) { const g = x / (x + y); rgb = [g, g, g]; } else rgb = hslRgb(hue, 1, 0.5).map((ch) => ch * (1 - x - y) + x) as [number, number, number];
    } else rgb = hslRgb(hue, Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y)));
  } else if (name === "oklab" || name === "oklch") {
    // CSS Color 4 clamps the lightness to 0–1 and a negative chroma to 0 before the conversion.
    const L = Math.min(1, Math.max(0, component(c0, 1)));
    let a: number, b: number;
    if (name === "oklab") { a = component(c1, 0.4); b = component(c2, 0.4); } else {
      const C = Math.max(0, component(c1, 0.4)), H = component(c2, NaN, true) * Math.PI / 180;
      a = C * Math.cos(H); b = C * Math.sin(H);
    }
    rgb = oklabRgb(L, a, b);
    note = clippedNote(rgb, name + "()");
  } else {
    rgb = [component(c0, 1), component(c1, 1), component(c2, 1)];
    note = clippedNote(rgb, "color(srgb …)");
  }
  if (!rgb.every((ch) => Number.isFinite(ch))) return bad;
  const hex = hexOf(rgb[0], rgb[1], rgb[2], alpha);
  return note === undefined ? { hex } : { hex, note };
}
function hexOfHex(v: string): string {
  let h = v.slice(1).toLowerCase();
  if (h.length <= 4) h = h.split("").map((c) => c + c).join("");
  return "#" + (h.length === 8 && h.endsWith("ff") ? h.slice(0, 6) : h);
}

/** A family name as written: a quoted string, or words. */
function familyOf(s: string): string | null {
  const t = s.trim();
  // One string, not several (`"one" "two"` is two).
  const q = /^"((?:[^"\\]|\\[\s\S])*)"$|^'((?:[^'\\]|\\[\s\S])*)'$/.exec(t);
  if (q) return cssUnescape(q[1] ?? q[2] ?? "");
  return WORDS_RE.test(t) ? t.replace(/\s+/g, " ") : null;
}

/** `v` with every quoted string emptied (`"a;b"` → `""`), to look for syntax outside them. One scan, so linear: an
 *  escaped quote outside a string (`\"`) starts none. A string never closed is kept as it is. */
function outsideStrings(v: string): string {
  let out = "", from = 0;
  for (let k = 0; k < v.length; k++) {
    const quote = v.charAt(k);
    if (quote === "\\") { k++; continue; }
    if (quote !== "\"" && quote !== "'") continue;
    let e = k + 1;
    while (e < v.length && v.charAt(e) !== quote) e += v.charAt(e) === "\\" ? 2 : 1;
    if (e >= v.length) break;
    out += v.slice(from, k) + "\"\"";
    from = e + 1;
    k = e;
  }
  return out + v.slice(from);
}
/** The value as one whole `var(--name[, fallback])` (its `)` the value's last character), or null when it is not one;
 *  a `var(` whose name cannot be read is a reason. */
function wholeVar(v: string): { name: string; fallback?: string } | { bad: string } | null {
  if (!/^var\(/i.test(v)) return null;
  let depth = 0, comma = -1, close = -1, quote = "";
  for (let k = 3; k < v.length; k++) {
    const ch = v.charAt(k);
    if (quote) { if (ch === "\\") k++; else if (ch === quote) quote = ""; continue; }
    if (ch === "\\") { k++; continue; }
    if (ch === "\"" || ch === "'") { quote = ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) { close = k; break; }
    else if (ch === "," && depth === 1 && comma < 0) comma = k;
  }
  if (close !== v.length - 1) return null;
  // The name, read once through its escapes (cssNameEnd), then only white space before the `,` or `)`.
  const inner = v.slice(4, comma >= 0 ? comma : close);
  const start = inner.length - inner.replace(/^\s+/, "").length;
  const nameEnd = inner.startsWith("--", start) ? cssNameEnd(inner, start + 2) : start;
  if (nameEnd <= start + 2 || !/^\s*$/.test(inner.slice(nameEnd))) return { bad: "a var() whose name cannot be read: " + shown(v) };
  const name = cssUnescape(inner.slice(start + 2, nameEnd));
  return comma >= 0 ? { name, fallback: v.slice(comma + 1, close).trim() } : { name };
}

/** What one custom property's value is (see the header). */
export function cssTokenValue(raw: string): CssValue {
  const v = raw.trim();
  if (!v) return { bad: "an empty value" };
  const alias = wholeVar(v);
  if (alias !== null) {
    if ("bad" in alias) return alias;
    return alias.fallback !== undefined ? { alias: alias.name, note: "its var() fallback (" + shown(alias.fallback) + ") is not seeded; the alias is" } : { alias: alias.name };
  }
  const bare = outsideStrings(v);
  if (/[{}]/.test(bare)) return { bad: "a value holding a {} block (" + shown(v) + "); a Figma variable holds one colour, number or string" };
  if (/\bvar\(/i.test(bare)) return { bad: "a value that mixes var() with more (calc(), a shorthand, a colour function…): a Figma variable holds one value or one alias (" + shown(v) + ")" };
  const lower = v.toLowerCase();
  if (CSS_WIDE.has(lower)) return { bad: "'" + v + "' is a CSS-wide keyword, not a value" };
  const color = cssColor(v);
  if (color !== null) return "bad" in color ? color : color.note === undefined ? { type: "color", value: color.hex } : { type: "color", value: color.hex, note: color.note };
  if (NUM_RE.test(v)) return { type: "number", value: Number(v) };
  const d = DIM_RE.exec(v);
  if (d && d[1] !== undefined && d[2] !== undefined) {
    const unit = d[2].toLowerCase();
    if (unit === "px" || unit === "rem" || unit === "em") return { type: "dimension", value: { value: Number(d[1]), unit } };
    if (unit === "ms" || unit === "s") return { bad: "a duration has no Figma variable (" + shown(v) + ")" };
    return { bad: "a dimension in '" + shown(d[2]) + "' (px, rem and em are read): " + shown(v) };
  }
  if (/^[a-z-]+\(/i.test(v) && v.endsWith(")") && splitTop(v, "space").length === 1) {
    const fn = /^([a-z-]+)\(/i.exec(v)?.[1] ?? "";
    return { bad: "a " + fn + "() value is worked out by the browser; a Figma variable holds one colour, number or string" };
  }
  const list = splitTop(v, ",");
  if (list.length > 1) {
    const fams = list.map(familyOf);
    const first = fams[0];
    if (first && fams.every((f) => f !== null)) return { type: "string", value: first, note: "a list of " + list.length + " (a font stack): only its first, '" + first + "', is seeded" };
    return { bad: "a list of several values (" + shown(v) + "); a Figma variable holds one" };
  }
  const family = familyOf(v);
  if (family !== null) return { type: "string", value: family };
  return { bad: "a value of several parts (" + shown(v) + ": a shadow, a border, a transition…); a Figma variable holds one colour, number or string" };
}

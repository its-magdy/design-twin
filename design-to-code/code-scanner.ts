// code-scanner.ts — what the Stop hook (verify-build.ts) reads out of a build's source files: the text that is code
// (comments and prose strings blanked), the colour literals and Tailwind arbitrary values in it, whether a literal sits
// on a token's own definition line, what a file imports, and the project graph (every plan's files, their import edges,
// the stylesheets) that says which files can render a screen. No plan policy lives here: verify-build decides what
// blocks and what warns; this module only reads code. Token names are token-naming.ts's.
import fs from "node:fs";
import path from "node:path";
import { colorKey, formatHex, parseCssColor } from "./color.ts";
import { getOrInit } from "./map-util.ts";
import { DESIGN_DIR, isDesignTwinDir } from "../bridge/src/project-layout.ts";
import { cssStylesParts, isCssStyleLine } from "../bridge/src/css-styles.ts";
import { CUSTOM_PROPERTY, NAME_CHAR, namesToken } from "./token-naming.ts";

/** One file with its text (rel is project-relative). `styleShadows` (codeOf): where a generated stylesheet has the shadows of
 *  Figma's effect styles, each `[start, end)` one declaration's value. */
export interface FileText { rel: string; text: string; styleShadows?: ReadonlyArray<readonly [number, number]> }

// ================================================================ the text that is code

// Files whose text is CODE. Everything else in files[] (exported .svg artwork, .json data, docs,
// images, Dockerfiles) is not scanned for literals: a colour there is data, not a styling decision.
const SOURCE_EXT = new Set(["js", "jsx", "ts", "tsx", "mjs", "cjs", "vue", "svelte", "astro", "css", "scss", "sass", "less", "styl", "html", "htm",
  "swift", "kt", "kts", "java", "dart", "xml", "m", "mm", "h", "cs", "xaml"]);
// split() always returns at least one element, so pop() is never undefined: `?? ""` is inert.
export const extOf = (rel: string): string => String(rel).toLowerCase().split(".").pop() ?? "";
export const isSourceFile = (rel: string): boolean => SOURCE_EXT.has(extOf(rel));
const STYLESHEET_EXT = new Set(["css", "scss", "sass", "less", "styl"]);
const isStylesheet = (rel: string): boolean => STYLESHEET_EXT.has(extOf(rel));
/** A Sass, Less or Stylus file. */
const isPreprocessed = (rel: string): boolean => isStylesheet(rel) && extOf(rel) !== "css";

// A string literal that is prose — a provenance note like "bound to Neutrals/Neutral 0, #121319 in
// Dark" — rather than a style value. Three plain words in a row is prose; `1px solid #fff`,
// `bg-[#fff] px-4` and `#fff` are not.
const PROSE = /\b[A-Za-z]{2,}[,.;:]?\s+[A-Za-z]{2,}[,.;:]?\s+[A-Za-z]{2,}\b/;
const isProse = (s: string): boolean => PROSE.test(s) && !/-\[|\[#/.test(s);

/** The text the literal scan looks at: comments removed; prose strings blanked. Keeps line structure (newlines
 *  survive) so per-line definition detection still works. */
export function scanText(rel: string, text: string): string {
  const ext = extOf(rel);
  const lineComments = !["css", "html", "htm", "xml", "xaml"].includes(ext);
  const htmlComments = ["html", "htm", "xml", "xaml", "vue", "svelte", "astro"].includes(ext);
  const strings = !["html", "htm", "xml", "xaml"].includes(ext);
  const url = isPreprocessed(rel) ? /(?<![\w-])url\(\s*(?:#\{[^{}\n]*\}|#(?!\{)|[^\s"'()#])*\s*\)/iy : null;
  let out = "", i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i], d = text[i + 1];
    // in an unquoted `url(//host/x)` the `//` is no comment: what it blanks ends with the URL, not with the line
    if (url && (c === "u" || c === "U")) {
      url.lastIndex = i;
      const m = url.exec(text)?.[0];
      if (m !== undefined) { out += m.replace(/(?<!:)\/\/.*(?=\)$)/, (s) => " ".repeat(s.length)); i += m.length; continue; }
    }
    if (c === "/" && d === "*") { const j = text.indexOf("*/", i + 2); const end = j === -1 ? n : j + 2; out += text.slice(i, end).replace(/[^\n]/g, " "); i = end; continue; }
    if (lineComments && c === "/" && d === "/" && text[i - 1] !== ":") { const j = text.indexOf("\n", i); const end = j === -1 ? n : j; out += " ".repeat(end - i); i = end; continue; }
    if (htmlComments && text.startsWith("<!--", i)) { const j = text.indexOf("-->", i + 4); const end = j === -1 ? n : j + 3; out += text.slice(i, end).replace(/[^\n]/g, " "); i = end; continue; }
    if (strings && (c === '"' || c === "'" || c === "`")) {
      let j = i + 1;
      while (j < n && text[j] !== c && !(c !== "`" && text[j] === "\n")) j += text[j] === "\\" ? 2 : 1;
      const end = Math.min(n, j + 1);
      const body = text.slice(i + 1, j);
      out += isProse(body) ? c + body.replace(/[^\n]/g, " ") + (text[j] === c ? c : "") : text.slice(i, end);
      i = end;
      continue;
    }
    out += c; i++;
  }
  return out;
}

/** The text with the contents of its one-line strings blanked, every other character where it was. */
export const withoutStrings = (text: string): string =>
  text.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (s) => s.charAt(0) + " ".repeat(s.length - 2) + s.charAt(0));

/** The source files among `files`, each as its scanText (the text the literal checks read). */
export const codeOf = (files: readonly FileText[]): FileText[] => files.filter((f) => isSourceFile(f.rel)).map((f) => {
  const text = scanText(f.rel, f.text), styleShadows = styleShadowsOf(f, text);
  return { rel: f.rel, text, ...(styleShadows.length ? { styleShadows } : {}) };
});

// ================================================================ literals

/** One raw colour literal in a text: its colorKey ("#rrggbbaa", color.ts), its spelling and where it starts.
 *  Alpha is part of the key (live run #25): `#ffffff` and `#ffffff1a` are different colours bound to
 *  different tokens, and folding them together cross-contaminated both directions. */
export interface ColorHit { key: string; literal: string; index: number }

// Is `index` inside a Tailwind arbitrary value, `utility-[…]` or `[property:…]`, where `_` is a space? A class name has no
// white space, so only the run of text up to `index` is read, back to the bracket that is still open there. Anywhere else
// `_` is part of a name: `my_rgb(…)`, `#fade_in`.
// The look-back is capped: a minified file is one long line.
function inArbitraryValue(text: string, index: number): boolean {
  let closed = 0;
  for (let i = index - 1; i >= Math.max(0, index - 2000); i--) {
    const c = text.charAt(i);
    if (/\s/.test(c)) return false;
    if (c === "]") closed++;
    else if (c === "[" && closed > 0) closed--;
    else if (c === "[") return text.charAt(i - 1) === "-" || (/["'`]/.test(text.charAt(i - 1)) && !text.slice(i, index).includes("=")) || (!/[\w$)\]]/.test(text.charAt(i - 1)) && /^\[(?:[\w-]|[^\x00-\x7f])+:/.test(text.slice(i, index)));
  }
  return false;
}

// Where a colour only asks what the browser supports, and paints nothing: the condition of `@supports`, `CSS.supports(…)` and
// Tailwind's `supports-[…]`. Each is [start, end).
function featureQueries(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  // The end of the bracket opened at `open`, looked for in the next 500 characters that are not blank: a comment in it is
  // blanks here, however long. One that does not close there, or only past the `{` of a block, ends after 500 characters of any kind.
  const closed = (open: number): number => {
    for (let end = open, depth = 0, seen = 0; end < text.length && seen < 500; end++) {
      const c = text.charAt(end);
      if (/\s/.test(c)) continue;
      seen++;
      depth += c === "(" ? 1 : c === ")" ? -1 : 0;
      if (depth === 0) return end < open + 500 || !/[^#$]\{/.test(text.slice(open, end)) ? end + 1 : open + 500;
    }
    return Math.min(text.length, open + 500);
  };
  const first = /\s*(?:not\b\s*)?[\w-]*\(/y, next = /\s*(?:and|or)\b\s*(?:not\b\s*)?[\w-]*\(/y;
  for (const m of text.matchAll(/@supports\b|\bsupports-\[[^\s\]]*|\bCSS\.supports(?=\()/g)) {
    let end = m.index + m[0].length;
    if (m[0].startsWith("CSS")) end = closed(end);
    // a condition is bracketed terms joined by and/or: what follows its last bracket is not in it
    else if (m[0].startsWith("@")) for (let term = first; (term.lastIndex = end, term.test(text)); term = next) end = closed(term.lastIndex - 1);
    out.push([m.index, end]);
  }
  return out;
}

/** Every raw colour literal in one file's text (scanText'd), each occurrence at its own position, in text order. */
export function colorHits(text: string): ColorHit[] {
  const hits: ColorHit[] = [];
  const add = (key: string | null, literal: string, index: number): void => { if (key) hits.push({ key, literal, index }); };
  // `&#8217;` is an HTML character and `url(#fade)` a fragment, not a colour. A `_` after the digits is Tailwind's space (`[linear-gradient(#f00_0%,…)]`) or a name's.
  for (const m of text.matchAll(/(?<!&|url\(["']?)#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?:\b|(?=_))/gi))
    if (text.charAt(m.index + m[0].length) !== "_" || inArbitraryValue(text, m.index)) add(colorKey(m[1]), m[0], m.index);
  // Compose / Flutter `Color(0xFF5B5FC7)` — AARRGGBB (alpha FIRST), or bare 0xRRGGBB. A number in bit or product
  // arithmetic (`n & 0xffffff`, `x and 0xffffffff`) is a mask; `on && 0xff0000` is a colour, and so is `alpha | 0xff0000`.
  for (const m of text.matchAll(/(?<!(?:(?<!&)&|[*^%]|\b(?:and|xor))[^\S\n]*)\b0x([0-9a-fA-F]{8}|[0-9a-fA-F]{6})\b(?![^\S\n]*(?:&(?!&)|[*^%]|>>|<<|(?:and|xor|sh[lr]|ushr)\b))/g)) {
    const g = m[1];
    if (g === undefined) continue; // the group is not optional: set whenever the regex matched
    const h = g.toLowerCase();
    add("#" + (h.length === 8 ? h.slice(2) + h.slice(0, 2) : h + "ff"), m[0], m.index);
  }
  // The CSS colour functions, read by color.ts parseCssColor (the probe's own reader); a call it cannot read (a var(), a
  // template placeholder, another colour space) is not a literal. A longer name (`custom-hsl(`) is another function;
  // the `n` of a string's `\n` is not part of a name.
  for (const m of text.matchAll(/(?:(?<![a-z0-9-])|(?<=\\[nrt]))(?:rgba?|hsla?|oklab|oklch|color)\([^()]*\)/gi)) {
    const spaced = m[0].includes("_"), after = text.charAt(m.index - 1) === "_";
    if ((spaced || after) && !inArbitraryValue(text, m.index)) continue;
    const c = parseCssColor(spaced ? m[0].replaceAll("_", " ") : m[0]);
    // one written over several lines is named on one, as a message and an allowedLiterals value need it
    if (c) add(colorKey(formatHex(c)), m[0].replace(/\s*\n\s*/g, " "), m.index);
  }
  const asked = featureQueries(text);
  return hits.filter((h) => !asked.some(([start, end]) => start <= h.index && h.index < end)).sort((a, b) => a.index - b.index);
}

// Tailwind arbitrary dimensions: the utility PREFIX says which kind the number is (seen in a live run:
// `rounded-[20px]` is not the 20px a fontSize token resolves to).
const UTILITY_KIND: Array<[RegExp, string]> = [
  [/^rounded(-[a-z]+)?$/, "radius"],
  [/^text$/, "fontSize"],
  [/^leading$/, "lineHeight"],
  [/^tracking$/, "letterSpacing"],
  [/^(gap|gap-x|gap-y|space-x|space-y)$/, "spacing"],
  [/^([pm][trblxy]?)$/, "spacing"],
  [/^(top|right|bottom|left|inset(-[xy])?|start|end)$/, "spacing"],
  [/^(w|h|min-w|min-h|max-w|max-h|size|basis)$/, "size"],
  [/^border(-[trblxyse]+)?$/, "borderWidth"],
];
const KIND_MATCHES: Record<string, string[]> = {
  radius: ["radius", "borderradius", "cornerradius"],
  fontSize: ["fontsize", "font-size", "type", "typography"],
  lineHeight: ["lineheight", "line-height"],
  letterSpacing: ["letterspacing", "letter-spacing", "tracking"],
  spacing: ["spacing", "space", "gap", "padding", "margin", "size", "dimension"],
  size: ["size", "spacing", "space", "dimension", "width", "height"],
  borderWidth: ["borderwidth", "border-width", "border", "stroke"],
};
function utilityKind(utility: string | null | undefined): string | null {
  const u = String(utility || "").replace(/^-/, "");
  for (const [re, kind] of UTILITY_KIND) if (re.test(u)) return kind;
  return null;
}
/** Could an arbitrary value on `utility` (`rounded`, `gap-x`, null = unknown) be a token of `rowKind`? Unknown on
 *  either side keeps the check. */
export function kindsCompatible(utility: string | null | undefined, rowKind: unknown): boolean {
  const uk = utilityKind(utility);
  if (!uk) return true;
  const rk = String(rowKind || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!rk) return true;
  return (KIND_MATCHES[uk] || []).some((k) => k.replace(/[^a-z]/g, "") === rk);
}
/** An arbitrary value: its spelling (`[16px]`) and the utility it was on (null when none). */
export interface PxHit { literal: string; utility: string | null }
/** Every Tailwind arbitrary `[Npx]` / `[Nrem]` value, keyed by its px number. */
export function arbitraryPx(source: string): Map<number, PxHit[]> {
  const found = new Map<number, PxHit[]>();
  for (const m of source.matchAll(/(?:^|[\s"'`{(])([a-z-]+)-\[(-?\d+(?:\.\d+)?)(px|rem)\]/g)) {
    const px = Number(m[2]) * (m[3] === "rem" ? 16 : 1);
    const entry: PxHit = { literal: `[${m[2]}${m[3]}]`, utility: m[1] ?? null }; // ?? null: the group is not optional, so it never applies
    const list = found.get(px) || [];
    if (!list.some((e) => e.utility === entry.utility)) list.push(entry);
    found.set(px, list);
  }
  for (const m of source.matchAll(/\[(-?\d+(?:\.\d+)?)(px|rem)\]/g)) {
    const px = Number(m[1]) * (m[2] === "rem" ? 16 : 1);
    if (!found.has(px)) found.set(px, [{ literal: m[0], utility: null }]);
  }
  return found;
}

// ================================================================ definition lines

// Token definitions are not token usages. A DEFINITION line declares the code token itself:
// `--color-figma-brand-600: #5b5fc7` (web-tailwind's `figma-` namespace, profile web-tailwind.md),
// `--brand-600: #5b5fc7`, `brand600: "#5b5fc7"`, `val brand600 = Color(0xFF5B5FC7)`. The declared
// name must be the TOKEN's (token-naming.ts namesToken) — `color: #5b5fc7` inside a component declares a CSS property.
const DECLARATION = new RegExp(String.raw`(^|[\s;{,(])(${CUSTOM_PROPERTY}|[\w$][\w$-]*)\s*[:=]\s*[^;,}\n]*$`);
// Forms DECLARATION does not see. Each keeps to its own quotes and brackets, so nothing after the value counts as it:
// a quoted key that starts its line (`'brand-600': "#5b5fc7"`)…
const QUOTED_KEY = /^\s*(["'])([\w$-]+)\1\s*:\s*["'`]?[^;,}\n"'`[\]]*$/;
// …a Sass or Less variable at the top level of its file (an indented one is local to a rule, and one inside an open `(` is
// an argument or a parameter: inParens)…
const SASS_VARIABLE = new RegExp(String.raw`^[$@](${NAME_CHAR}+)\s*:[^;,}\n]*$`);
// …and a custom property further along the line: in a style object or attribute, in a Tailwind class
// (`[--brand-600:#5b5fc7]`), or either colour of a light-dark(…).
const INLINE_PROPERTY = new RegExp(String.raw`(?:^|[\s;{,("'\x60[])(${CUSTOM_PROPERTY})(?:["'\x60]\s*:\s*["'\x60]?|\s*:\s*)(?:[^;,}\n"'\x60\]]*|light-dark\((?:[^();}\n"'\x60]|\([^()\n]*\))*)$`);

// The bracketed blocks of a text — `{…}`, `(…)`, `[…]` — each with its HEAD: the text of its opening line up to the
// bracket (`data class ColorsTokens(`, `export const colorsTokens = {`, `val ColorsTokensLight = ColorsTokens(`), from
// after any statement closed earlier on that line at the same depth (a `;` or a `}`): `class A { … } const b = {` → `const b = `.
// An opener alone on its line takes the line above as its head.
// Memoised per text: literalUses asks once per occurrence. An unclosed block runs to the end of the text.
interface Block { open: number; close: number; head: string }
const CLOSER: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const blockCache = new Map<string, Block[]>();
function blocksOf(text: string): Block[] {
  const have = blockCache.get(text);
  if (have) return have;
  const out: Block[] = [], stack: Array<{ open: number; want: string; head: string }> = [];
  const stmtStart: number[] = []; // per depth: where the current statement began (after a `;` or `}` at that depth)
  const headOf = (open: number): string => {
    // the statement starts after a `;`/`}` at this depth, and never before the enclosing block's own bracket
    const stmt = stmtStart[stack.length] ?? 0, parent = (stack.at(-1)?.open ?? -1) + 1;
    const cut = Math.max(stmt, parent), lineStart = text.lastIndexOf("\n", open) + 1;
    if (text.slice(lineStart, open).trim() || lineStart === 0) return text.slice(Math.max(lineStart, cut), open);
    // an opener alone on its line (`=>` then `({`, a brace on its own line) belongs to the line above: its head is that
    // line's statement; one right after its parent's bracket (`light: [` then `{`) has none, a value in a value; one
    // after a statement ended there (`;`, `}`) opens a bare block, never a value
    let end = lineStart - 1;
    while (end > 0 && !text.slice(text.lastIndexOf("\n", end - 1) + 1, end).trim()) end = text.lastIndexOf("\n", end - 1);
    const above = text.slice(Math.max(text.lastIndexOf("\n", end - 1) + 1, cut), Math.max(end, 0));
    return above.trim() ? above : stmt > parent ? ";" : "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    // a bracket inside a string is not one: skip a quoted string — to its closing quote on the same line (a lone `'` in
    // prose, `don't`, is no string), a template literal to its closing backtick, a `"""`/`'''` string to its closing triple
    if ((c === '"' || c === "'") && text.startsWith(c + c + c, i)) {
      const end = text.indexOf(c + c + c, i + 3);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text.charAt(j) !== c && (c === "`" || text.charAt(j) !== "\n")) j += text.charAt(j) === "\\" ? 2 : 1;
      if (j < text.length && text.charAt(j) === c) i = j;
      continue;
    }
    const want = CLOSER[c];
    if (want !== undefined) { stmtStart.length = stack.length + 1; stack.push({ open: i, want, head: headOf(i) }); continue; }
    if (c === ";") stmtStart[stack.length] = i + 1;
    if (c !== ")" && c !== "]" && c !== "}") continue;
    // a closer closes the nearest block it matches (any unclosed ones inside it end with it); one matching none is stray
    let k = stack.length - 1;
    while (k >= 0 && stack[k]?.want !== c) k--;
    if (k < 0) continue;
    for (const s of stack.splice(k).reverse()) out.push({ open: s.open, close: i, head: s.head });
    if (c === "}") stmtStart[stack.length] = i + 1;
  }
  for (const s of stack) out.push({ open: s.open, close: text.length, head: s.head });
  if (blockCache.size > 64) blockCache.clear();
  blockCache.set(text, out);
  return out;
}
/** The heads of every block that encloses position `index` of `text`, innermost last. */
export const enclosingHeads = (text: string, index: number): string[] =>
  blocksOf(text).filter((b) => b.open < index && index <= b.close).sort((a, b) => a.open - b.open).map((b) => b.head);

// Is `index` between a `(` and its `)`? A `(` that a `}` or the end of the text closes lost its own to a `//` that was no
// comment (`url(//host/a.css)`), and holds nothing. `@use "theme" with (…)` sets the module's own variables: not counted.
const inParens = (text: string, index: number): boolean =>
  blocksOf(text).some((b) => b.open < index && index <= b.close && text.charAt(b.open) === "(" && text.charAt(b.close) === ")" && !/@(?:use|forward)\b[^;{}()]*\bwith\s*$/.test(text.slice(Math.max(0, b.open - 500), b.open)));

/** Is the value at `index` of `file` (scanText'd) — the start of a literal — the value of a declaration of `codeToken`? */
export function isDefinitionAt(file: FileText, index: number, codeToken: string): boolean {
  let lineStart = file.text.lastIndexOf("\n", index - 1) + 1;
  // a value on the line below its name (`--brand-600:`, then the colour) belongs to the line above. In a ternary (`? a :`, `on ?` ending the
  // line before) a name and a colon declare nothing.
  const inTernary = (start: number): boolean => /\?\s*$/.test(file.text.slice(Math.max(0, start - 200), start));
  if (lineStart > 0 && /^\s*["'`]?$/.test(file.text.slice(lineStart, index))) {
    const above = file.text.lastIndexOf("\n", lineStart - 2) + 1;
    if (/^[^?]*[:=]\s*$/.test(file.text.slice(above, lineStart)) && !inTernary(above)) lineStart = above;
  }
  const before = file.text.slice(lineStart, index), stylesheet = isStylesheet(file.rel);
  const names = (name: string | undefined, at: number): boolean => name !== undefined && namesToken(name, codeToken, { stylesheet, enclosing: () => enclosingHeads(file.text, lineStart + at) });
  const m = DECLARATION.exec(before);
  // the blocks around the declared NAME, not its value: `Color(` in `val brand600 = Color(0xFF…)` is not around it
  if (m && names(m[2], m.index + (m[1] ?? "").length)) return true;
  if (names(INLINE_PROPERTY.exec(before)?.[1], 0)) return true;
  const sass = stylesheet ? SASS_VARIABLE.exec(before)?.[1] : undefined;
  // asked at the name: a call in the value (`$brand-600: darken(#…)`) is not around it
  return sass !== undefined ? names("--" + sass, 0) && !inParens(file.text, lineStart) : !stylesheet && !inTernary(lineStart) && names(QUOTED_KEY.exec(before)?.[2], before.search(/\S/));
}
// A Figma effect style's own line in a generated stylesheet (`--shadow-figma-card: 0 4px 8px 0 #0000001a, …;`): the colours in
// its list are the shadow's definition, whatever token shares their value. That exempts them from the hard-coded colour check,
// so it holds only for what the tokens command surely wrote; anything else is judged as before:
//   · the file's first line is the command's source line (tokens.ts provenanceLine), counting styles;
//   · the line is a shadow list as the command writes one, between the styles' two comments in a top-level `:root` or `@theme`,
//     with no more lines there than the second comment counts (css-styles.ts);
//   · or it says such a line again, value and all, in a top-level block of modes (`[data-theme="Dark"], …`).
// Still not seen: such a line whose value was edited by hand into another shadow list, or one put in the place of another; the
// line of a file whose comments were copied. Nothing in the file tells those from the command's own.
const SOURCE_LINE = /^\uFEFF?\/\* designtwin-source: [^\n]*? · \d+ variables · sha256 [0-9a-f]{12} · [1-9]\d* styles · sha256 [0-9a-f]{12} \*\/\r?\n/;
/** A block of modes: attribute selectors alone, their values in the command's double quotes or a formatter's single ones. */
const MODE = /\[data-[\w-]+=(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\]/.source, MODES_PRELUDE = new RegExp(`^${MODE}(?:,\\s*${MODE})*$`);
/** `f` as it is on disk (its comments are what is looked for), `code` its scanText, which has every character at the same place. */
function styleShadowsOf(f: FileText, code: string): Array<readonly [number, number]> {
  if (extOf(f.rel) !== "css" || code.length !== f.text.length || !SOURCE_LINE.test(f.text)) return [];
  const [part, more] = cssStylesParts(f.text);
  if (part === undefined || more !== undefined || part.lines === null) return [];
  const all = blocksOf(code).filter((b) => code.charAt(b.open) === "{");
  const top = all.filter((b) => !all.some((o) => o.open < b.open && b.open < o.close));
  // (a brace or a semicolon in a quoted mode name ends nothing)
  const bare = withoutStrings(code);
  const prelude = (b: Block): string => code.slice(Math.max(...["{", "}", ";"].map((c) => bare.lastIndexOf(c, b.open - 1))) + 1, b.open).trim();
  const root = top.find((b) => b.open < part.start && part.end < b.close);
  if (!root || !/^(?::root|@theme)$/.test(prelude(root))) return [];
  interface Line { name: string; value: string; range: readonly [number, number] }
  const linesIn = (start: number, end: number): Line[] => [...code.slice(start, end).matchAll(/(?<=^|;)\s*--([^\s:;{}]+)\s*:([^;{}]*)(?=;|$)/g)].map((m) => {
    const to = start + m.index + m[0].length, value = m[2] ?? "";
    return { name: m[1] ?? "", value: value.trim().replace(/\s+/g, " "), range: [to - value.length, to] };
  });
  const own = linesIn(part.start, part.end).filter((l) => isCssStyleLine(l.name, l.value));
  if (own.length > part.lines) return [];
  const shadows = new Map(own.filter((l) => l.name.startsWith("shadow-")).map((l) => [l.name, l]));
  if (!shadows.size) return [];
  const again = top.filter((b) => b !== root && MODES_PRELUDE.test(prelude(b))).flatMap((b) => linesIn(b.open + 1, b.close)).filter((l) => shadows.get(l.name)?.value === l.value);
  return [...shadows.values(), ...again].map((l) => l.range);
}
const isShadowDefinition = (file: FileText, index: number): boolean => (file.styleShadows ?? []).some(([start, end]) => start <= index && index < end);
// An occurrence is a DEFINITION when it is the value of a declaration of one of `codeTokens` — every plan token that resolves
// to this value, not only the row being checked: `--color-surface: #1d1d1f; --color-canvas: #1d1d1f;` defines two tokens that
// share a value, and neither definition is a "usage" of the other.
const isUse = (file: FileText, index: number, codeTokens: readonly string[]): boolean => !codeTokens.some((t) => isDefinitionAt(file, index, t));

/** Where the text `literal` (an arbitrary value, `[16px]`) occurs in `code` (scanText'd source): `found` — in any file; `usedIn` —
 *  the files with an occurrence that is not the definition of one of `codeTokens`. A file in `exempt` (a token file a plan
 *  names in allowedLiterals) counts as found, never as a use. Colours go by position instead: colorUses. */
export function literalUses(code: readonly FileText[], literal: string, codeTokens: readonly string[], exempt: readonly string[] = []): { found: boolean; usedIn: string[] } {
  let found = false;
  const usedIn: string[] = [];
  if (!literal) return { found, usedIn };
  for (const f of code) {
    let at = f.text.indexOf(literal);
    if (at === -1) continue;
    found = true;
    if (exempt.includes(f.rel)) continue;
    while (at !== -1 && !isUse(f, at, codeTokens)) at = f.text.indexOf(literal, at + literal.length);
    if (at !== -1) usedIn.push(f.rel);
  }
  return { found, usedIn };
}

/** Every raw colour USED in `code` (scanText'd source): colorKey -> each spelling of it -> the files using that spelling. Each
 *  occurrence is judged where it stands, so a token defined in one spelling never hides a use in another. `codeTokensOf`
 *  gives the plan tokens that resolve to a colour (a definition of one is no use); `exempt` files are not read. */
export function colorUses(code: readonly FileText[], codeTokensOf: (key: string) => readonly string[], exempt: readonly string[] = []): Map<string, Map<string, string[]>> {
  const uses = new Map<string, Map<string, string[]>>();
  const tokens = new Map<string, readonly string[]>();
  for (const f of code) {
    if (exempt.includes(f.rel)) continue;
    for (const { key, literal, index } of colorHits(f.text)) {
      if (uses.get(key)?.get(literal)?.includes(f.rel) || isShadowDefinition(f, index) || !isUse(f, index, getOrInit(tokens, key, () => codeTokensOf(key)))) continue;
      getOrInit(getOrInit(uses, key, () => new Map<string, string[]>()), literal, () => []).push(f.rel);
    }
  }
  return uses;
}

// In Sass, Less and Stylus `$--color-x:` and `@--color-x:` are the preprocessor's own variables, and `&--color-x:hover` and
// `#{$b}--color-x:hover` are selectors: none declares the CSS property.
const CUSTOM_PROP = new RegExp(String.raw`(${CUSTOM_PROPERTY})\s*:`, "g"), PREPROCESSED_PROP = new RegExp(String.raw`(?<![\w$@&-]|[^\x00-\x7f]|[#@]\{[^{}]*\})(${CUSTOM_PROPERTY})\s*:`, "g");
/** Every CSS custom property DECLARED in the files (`--color-x:`, lower-cased), comments stripped. A name Sass or Less puts
 *  together is built-names.ts's. */
export function declaredCustomProps(files: readonly FileText[]): Set<string> {
  const out = new Set<string>();
  for (const f of files) {
    const text = isSourceFile(f.rel) ? scanText(f.rel, f.text) : f.text, preprocessed = isPreprocessed(f.rel);
    for (const m of (preprocessed ? withoutStrings(text) : text).matchAll(preprocessed ? PREPROCESSED_PROP : CUSTOM_PROP)) { const n = m[1]; if (n !== undefined) out.add(n.toLowerCase()); }
  }
  return out;
}

// ================================================================ imports

/** Module specifiers a source file imports: ES `import … from`, bare `import "x"`, `export … from`, dynamic
 *  `import("x")`, CommonJS `require("x")`, CSS `@import`. */
export function importsOf(text: string): string[] {
  const out: string[] = [];
  const re = /\bimport\s+(?:[^'"`;]*?\sfrom\s+)?["'`]([^"'`]+)["'`]|\bexport\s+[^'"`;]*?\sfrom\s+["'`]([^"'`]+)["'`]|\b(?:require|import)\s*\(\s*["'`]([^"'`]+)["'`]\s*\)|@import\s+(?:url\()?["']([^"']+)["']/g;
  for (const m of text.matchAll(re)) {
    const spec = m[1] || m[2] || m[3] || m[4]; // each alternative captures a non-empty specifier, so one is always set
    if (spec !== undefined) out.push(spec);
  }
  return out;
}

const SRC_EXT_RE = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro|css|scss|swift|kt|dart)$/i;
// "app/src/components/PageTitle.tsx" / "@/components/PageTitle" / "../../../components/PageTitle/index"
// → ["components", "PageTitle"] style segments, extension and trailing /index dropped, alias
// prefixes (`@/`, `~/`, `#/`, `@alias/`) and `.`/`..` removed.
function moduleSegments(spec: unknown): string[] {
  let s = String(spec || "").trim().replace(/\\/g, "/").replace(SRC_EXT_RE, "").replace(/\/index$/i, "");
  const segs = s.split("/").filter((x) => x && x !== "." && x !== "..");
  const [first] = segs;
  if (first !== undefined && /^[@~#]$/.test(first)) segs.shift();
  return segs;
}

// importsOf per file text, memoised: the import graph below asks the same file about every other file.
const importCache = new Map<string, string[]>();
const cachedImports = (text: string): string[] => getOrInit(importCache, text, () => importsOf(text));

/** Does any of `files` import `mapModule`? Relative specifiers are resolved against the importing file, then compared
 *  with mapModule by path SUFFIX; alias / bare specifiers are compared by suffix directly. A `mapModule` written as a repo
 *  path (`app/src/components/PageTitle.tsx`) therefore matches `'../../../components/PageTitle'` and
 *  `'@/components/PageTitle'` alike (a plain substring test would be unsatisfiable). Non-JS stacks (Swift/Kotlin/Dart
 *  import modules, not files): the component's own name used as an identifier counts. */
export function moduleImported(mapModule: string, files: readonly FileText[], cwd: string): boolean {
  const want = moduleSegments(mapModule);
  if (!want.length) return true;
  const suffixMatch = (have: string[]): boolean => {
    const k = Math.min(have.length, want.length);
    if (!k) return false;
    for (let i = 1; i <= k; i++) {
      const h = have[have.length - i], w = want[want.length - i]; // i <= k <= both lengths, so both are set
      if (h === undefined || w === undefined || h.toLowerCase() !== w.toLowerCase()) return false;
    }
    return true;
  };
  const wantAbs = moduleSegments(path.relative(cwd, path.resolve(cwd, String(mapModule))));
  for (const f of files) {
    for (const spec of cachedImports(f.text)) {
      if (spec.startsWith(".")) {
        const resolved = moduleSegments(path.relative(cwd, path.resolve(cwd, path.dirname(f.rel), spec)));
        if (resolved.join("/").toLowerCase() === wantAbs.join("/").toLowerCase() || suffixMatch(resolved)) return true;
      } else if (suffixMatch(moduleSegments(spec))) return true;
    }
    if (!/\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro)$/i.test(f.rel)) {
      const name = want[want.length - 1];
      if (name && new RegExp(`\\b${name.replace(/[^A-Za-z0-9_]/g, "")}\\b`).test(f.text)) return true;
    }
  }
  return false;
}

// ================================================================ the project graph

// `bytes` (when given) receives each file's raw bytes, which the text is decoded from.
function readFiles(rels: readonly string[], cwd: string, bytes?: Map<string, Buffer>): FileText[] {
  const out: FileText[] = [];
  for (const rel of rels) {
    const abs = path.join(cwd, rel);
    try {
      if (!fs.statSync(abs).isFile()) continue;
      const buf = fs.readFileSync(abs);
      out.push({ rel, text: buf.toString("utf8") });
      bytes?.set(rel, buf);
    } catch { /* absent: reported for its own plan */ }
  }
  return out;
}

// Every plan's files[], read once per hook run: their texts, how many plans list each file, and the import graph
// between the script files (each file's imports parsed once, then resolved through a path-suffix index — linear in
// files + imports, not files²).
const SCRIPT_RE = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro)$/i;
/** The project's stylesheets, and whether it has a Tailwind v3 config (its colours live there, not in CSS vars). */
export interface StyleScan { css: FileText[]; tailwindConfig: boolean }
export interface ProjectGraph {
  files: FileText[];
  /** how many file lists (plans) name each file */
  listCount: Map<string, number>;
  byRel: Map<string, FileText>;
  /** the project's stylesheets and whether it has a tailwind.config.* (walked on first use) */
  scan: () => StyleScan;
  /** the bytes the graph read for `rel` — undefined when it did not read it, or the run has since rewritten it */
  cached: (rel: string) => Buffer | undefined;
  /** records that the run wrote `file` (a plan), so cached() no longer answers for it */
  rewrote: (file: string) => void;
  /** the files whose imports count for a screen whose own files are `own` (see reachable below) */
  reachable: (own: readonly string[]) => FileText[];
}
/** The graph over every file in `lists` (each plan's files[]) plus `extra`, read now. */
export function projectGraph(cwd: string, lists: Iterable<readonly string[]>, extra: readonly string[] = []): ProjectGraph {
  const listCount = new Map<string, number>();
  for (const list of lists) for (const f of new Set(list)) listCount.set(f, (listCount.get(f) || 0) + 1);
  const bytes = new Map<string, Buffer>();
  const files = readFiles([...new Set([...listCount.keys(), ...extra])], cwd, bytes);
  const byRel = new Map(files.map((f): [string, FileText] => [f.rel, f]));
  const rewritten = new Set<string>();
  const cached = (rel: string): Buffer | undefined => (rewritten.has(path.resolve(cwd, rel)) ? undefined : bytes.get(rel));
  const rewrote = (file: string): void => { rewritten.add(path.resolve(cwd, file)); };
  const scripts = files.filter((f) => SCRIPT_RE.test(f.rel));
  const lower = (segs: string[]): string => segs.map((x) => x.toLowerCase()).join("/");
  const bySuffix = new Map<string, string[]>(), byFull = new Map<string, string[]>();
  for (const f of scripts) {
    const segs = moduleSegments(f.rel);
    getOrInit(byFull, lower(segs), () => []).push(f.rel);
    for (let i = 0; i < segs.length; i++) getOrInit(bySuffix, lower(segs.slice(i)), () => []).push(f.rel);
  }
  const kids = new Map<string, string[]>(), parents = new Map<string, string[]>();
  for (const f of scripts) {
    const found = new Set<string>();
    for (const spec of cachedImports(f.text)) {
      const segs = spec.startsWith(".") ? moduleSegments(path.relative(cwd, path.resolve(cwd, path.dirname(f.rel), spec))) : moduleSegments(spec);
      if (!segs.length) continue;
      for (const r of bySuffix.get(lower(segs)) || []) found.add(r); // spec is a suffix of the file's path
      for (let i = 1; i < segs.length; i++) for (const r of byFull.get(lower(segs.slice(i))) || []) found.add(r); // the file's path is a suffix of the spec
    }
    found.delete(f.rel);
    kids.set(f.rel, [...found]);
    for (const r of found) getOrInit(parents, r, () => []).push(f.rel);
  }
  let scanned: StyleScan | null = null;
  // a Tailwind config is looked for directly at the root and at each listed file's package root, not
  // only by the (capped) walk
  const scan = (): StyleScan => {
    if (scanned) return scanned;
    const walked = projectScan(cwd);
    const dirs = new Set([path.resolve(cwd), ...files.map((f) => packageDirOf(cwd, f.rel))]);
    return (scanned = { css: walked.css, tailwindConfig: walked.tailwindConfig || [...dirs].some(hasTwConfig) });
  };
  // The files whose imports count for a screen whose files are `own`: its own files; the files they
  // import (one hop — the shell a screen renders in); every ANCESTOR (a file that transitively imports one of
  // them: App → router → routes → this page); and the files an ancestor imports — except another screen's
  // own file (listed by exactly one plan, not this one): App → Page → {ScreenA, ScreenB} must not let plan A
  // borrow ScreenB's imports, while App → AppShell (listed by several plans) → Sidebar does count. The reverse
  // walk keeps a visited set, so an import cycle cannot loop.
  const reachable = (own: readonly string[]): FileText[] => {
    const mine = new Set(own);
    const ancestors = new Set<string>();
    const queue = own.filter((r) => kids.has(r));
    for (let i = 0; i < queue.length; i++) {
      for (const par of parents.get(queue[i] ?? "") || []) if (!mine.has(par) && !ancestors.has(par)) { ancestors.add(par); queue.push(par); }
    }
    const out = new Set<string>([...mine, ...ancestors]);
    for (const r of mine) for (const k of kids.get(r) || []) out.add(k);
    const steppable = (r: string): boolean => mine.has(r) || (listCount.get(r) || 0) !== 1;
    for (const r of ancestors) for (const k of kids.get(r) || []) if (steppable(k)) out.add(k);
    return [...out].map((r) => byRel.get(r)).filter((f): f is FileText => !!f);
  };
  return { files, listCount, byRel, scan, cached, rewrote, reachable };
}

const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".git", ".next", "out", "coverage", ".turbo", ".svelte-kit", ".nuxt", ".output",
  "Pods", ".venv", "venv", "vendor", "target", "tmp"]);
const TW_CONFIG = /^tailwind\.config\.(js|cjs|mjs|ts|mts|cts)$/i;
const hasTwConfig = (dir: string): boolean => { try { return fs.readdirSync(dir).some((n) => TW_CONFIG.test(n)); } catch { return false; } };
// The package root a file belongs to: the nearest directory up from it (not above cwd) with a package.json.
function packageDirOf(cwd: string, rel: string): string {
  const root = path.resolve(cwd);
  for (let d = path.dirname(path.resolve(cwd, rel)); d.startsWith(root); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, "package.json"))) return d;
    if (d === root) break;
  }
  return root;
}
// The project's stylesheets, and whether it has a Tailwind v3 config (its colours live there, not in CSS vars).
// Design Twin's own folder is not the app's code: design/ at the project root, and the design/ of another project below it. Any
// other folder named design (src/design/) is source. The .css files and the other stylesheets have a limit each, so a project
// full of partials still has all its .css read.
function projectScan(cwd: string, limit = 2000): StyleScan {
  const css: FileText[] = [], preprocessed: FileText[] = [];
  let tailwindConfig = false;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (css.length >= limit) return;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !(e.name === DESIGN_DIR && (dir === cwd || isDesignTwinDir(abs)))) walk(abs); }
      else if (e.isFile() && TW_CONFIG.test(e.name)) tailwindConfig = true;
      else if (e.isFile() && e.name.includes(".") && isStylesheet(e.name)) { // a file named just `less` is a program
        const list = extOf(e.name) === "css" ? css : preprocessed;
        if (list.length >= limit) continue;
        try { list.push({ rel: path.relative(cwd, abs).split(path.sep).join("/"), text: fs.readFileSync(abs, "utf8") }); } catch { /* unreadable: skip */ }
      }
    }
  };
  walk(cwd);
  return { css: [...css, ...preprocessed], tailwindConfig };
}

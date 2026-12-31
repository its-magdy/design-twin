// token-naming.ts — what a Figma variable is called in code, in both directions.
//
// FORWARD: the name each emitter writes — the CSS custom property (tokens.css), the Tailwind v4 theme variable
// (theme.css: a namespace + the `figma-` prefix), the native identifier (SwiftUI / Compose / Flutter / React Native),
// and the key tag a colliding variable carries. tokens.ts and tokens-native.ts name variables only through these. A name
// in another script keeps its letters in tokens.css and is spelled in ASCII elsewhere (below).
//
// REVERSE: whether a name declared in code (`--color-figma-brand-600:`, `brand600 =`) is the definition of the token a
// plan's free-text codeToken names (`bg-figma-brand-600`, `var(--x)`, `ColorsTokens.brand600`) — the Stop hook's
// (verify-build.ts) "a token's own definition line is not a usage of its colour" — and which custom properties a
// codeToken needs declared. The reverse is built from the forward constants (namespaces, prefix, key tag), so a change
// to what the emitters write is a change to what the gate recognises; test/token-naming.test.ts round-trips them.
import { segs } from "./tokens-core.ts";
import { nameKey } from "./map-util.ts";

// ================================================================ forward

// --- the key tag. Names are not unique (tokens.ts "identity"): two variables that fold onto one identifier and differ
// are both emitted, each under the identifier plus the first KEY_TAG_LEN characters of its Figma key.
export const KEY_TAG_LEN = 8;
/** The tag a colliding variable's identifier carries: its key's first 8 characters, lower-cased (null without a key). */
export const keyTag = (key: unknown): string | null => (typeof key === "string" && key ? key.slice(0, KEY_TAG_LEN).toLowerCase() : null);
/** Where an identifier lives: a CSS custom property (tokens.css, theme.css) or a native identifier. */
export type NameTarget = "css" | "native";
const SUFFIX_SEP: Record<NameTarget, string> = { css: "-", native: "_" };
/** The identifier a colliding variable gets: `id` + the target's separator + `suffix` (its key tag, else a fallback). */
export const disambiguated = (id: string, suffix: string, target: NameTarget): string => id + SUFFIX_SEP[target] + suffix;

// --- names that are not in English. Every function below gives an ASCII name the same result as before; the rest is here:
//   * tokens.css KEEPS the letters, marks and digits of every script (`--Größe-klein`, `--颜色-主要`), those CSS allows in a
//     name: a custom property may hold them, and it is the only spelling readable in every script;
//   * a Tailwind class, a native identifier (Dart's are ASCII), an attribute and a file name are ASCII. A Latin letter loses
//     its mark (`ö` → `o`), a Cyrillic one is spelled in Latin (`ж` → `zh`), a digit of any script is 0-9, and what has no
//     such spelling is CODED: `u` + its code points in hex, set apart from the text beside it (`主要100` → `u4e3b8981-100`,
//     natively `u4e3b8981_100`);
//   * a name with no letter or digit at all (`★/◆`) is coded everywhere. Before, each was `token`, whichever came first.
// Anything else (an emoji, `²`, punctuation) folds to a separator, as in an ASCII name.
//
// The code points CSS allows in a name beside ASCII: "non-ASCII ident code point", https://drafts.csswg.org/css-syntax/.
// (U+00B7 and the joiners are in that list and are no letters; a joiner stays between two letters, where it shapes them.)
const CSS_IDENT = "\\u{c0}-\\u{d6}\\u{d8}-\\u{f6}\\u{f8}-\\u{37d}\\u{37f}-\\u{1fff}\\u{2070}-\\u{218f}\\u{2c00}-\\u{2fef}\\u{3001}-\\u{d7ff}\\u{f900}-\\u{fdcf}\\u{fdf0}-\\u{fffd}\\u{10000}-\\u{10ffff}";
// Not the letters that are drawn as emoji (`ℹ️`, `㊗️`), nor what is not drawn at all (the variation selector after an emoji).
const LETTER = `(?![\\p{Extended_Pictographic}\\p{Default_Ignorable_Code_Point}])(?=[${CSS_IDENT}])[\\p{L}\\p{N}]`;
const MARK = `(?!\\p{Default_Ignorable_Code_Point})(?=[${CSS_IDENT}])[\\p{Mn}\\p{Mc}]`;
/** A name one character at a time: group 1 is a letter or digit with its marks (and a joiner to the next letter). */
const UNITS = new RegExp(`((?:[A-Za-z0-9]|${LETTER})(?:${MARK})*(?:[\\u200c\\u200d](?=${LETTER}))?)|[\\s\\S]`, "gu");
const HAS_LETTER = new RegExp(`[A-Za-z0-9]|${LETTER}`, "u");
const isAscii = (s: string): boolean => /^[\x00-\x7f]*$/.test(s);
// `ö` typed as one character or as `o` and a mark is one name (NFC). Only words are touched: `=` and a mark stay two characters.
const composed = (s: string): string => s.replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu, (w) => w.normalize("NFC"));
interface Unit { text: string; letter: boolean }
const unitsCache = new Map<string, readonly Unit[]>(); // each output and each check of one run asks again
function unitsOf(name: string): readonly Unit[] {
  let v = unitsCache.get(name);
  if (v === undefined) unitsCache.set(name, (v = [...composed(name).matchAll(UNITS)].map((m) => ({ text: m[0], letter: m[1] !== undefined }))));
  return v;
}
const codePoints = (s: string): string => [...s].map((c) => (c.codePointAt(0) ?? 0).toString(16).padStart(4, "0")).join("");

// Lower case → Latin letters, for those Unicode does not take apart into a letter and a mark.
const LATIN = new Map<string, string>(Object.entries({
  ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i", ŋ: "ng", ħ: "h", ŧ: "t", ə: "e", "ʻ": "", "ʼ": "", "·": "",
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  і: "i", ї: "yi", є: "ye", ґ: "g", ў: "u", ђ: "dj", ј: "j", љ: "lj", њ: "nj", ћ: "c", џ: "dz", ѕ: "dz",
  ә: "a", ғ: "g", қ: "q", ң: "ng", ө: "o", ұ: "u", ү: "u", һ: "h",
}));
// A decimal digit's value: Unicode keeps the ten digits of a script together, in order.
function digitValue(c: string): number {
  const at = c.codePointAt(0) ?? 0;
  let n = 0;
  while (/^\p{Nd}$/u.test(String.fromCodePoint(at - n - 1))) n++;
  return n % 10;
}
/** One letter or digit in ASCII, lower case; null when it has no such spelling. */
function latinOf(letter: string): string | null {
  const lower = letter.toLowerCase(), known = LATIN.get(lower);
  if (known !== undefined) return known;
  let out = "";
  for (const c of lower.normalize("NFKD").replace(/\p{M}+/gu, "")) {
    const latin = /^[a-z0-9]$/.test(c) ? c : LATIN.get(c) ?? (/^\p{Nd}$/u.test(c) ? String(digitValue(c)) : null);
    if (latin === null) return null;
    out += latin;
  }
  return out;
}
// A name in ASCII, as runs of plain text and of coded characters (`u4e3b8981`).
interface Piece { text: string; coded: boolean }
// `bare`: the whole name has no letter, so its signs are coded too. `codeAll`: no letter is spelled in Latin.
function asciiPieces(name: string, bare = !HAS_LETTER.test(name), codeAll = false): Piece[] {
  if (isAscii(name) || asciiNamesOnly) return [{ text: name, coded: false }];
  const units = unitsOf(name);
  const out: Piece[] = [];
  const add = (text: string, coded: boolean): void => { const last = out.at(-1); if (last?.coded === coded) last.text += text; else out.push({ text: coded ? "u" + text : text, coded }); };
  const isUpper = (u: Unit | undefined): boolean | undefined => (u?.letter ? u.text !== u.text.toLowerCase() : undefined);
  units.forEach((u, i) => {
    if (isAscii(u.text)) { add(u.text, false); return; }
    const latin = u.letter && !codeAll ? latinOf(u.text) : null;
    if (latin === null) { if (u.letter || bare) add(codePoints(u.text), true); else add("-", false); return; }
    // `Щит` → `Shchit`, `ЩИТ` → `SHCHIT`
    add(!isUpper(u) ? latin : latin.length < 2 || (isUpper(units[i + 1]) ?? isUpper(units[i - 1])) ? latin.toUpperCase() : latin.charAt(0).toUpperCase() + latin.slice(1), false);
  });
  // nothing left to call it by (a name of soft signs): coded whole
  return codeAll || !HAS_LETTER.test(name) || out.some((p) => /[A-Za-z0-9]/.test(p.text)) ? out : asciiPieces(name, bare, true);
}
/** `name` in ASCII, for a class, an attribute or a file name: coded characters are set apart by `-`. An ASCII name is returned as it is. */
export const asciiFold = (name: string): string => asciiPieces(name).map((p) => (p.coded ? `-${p.text}-` : p.text)).join("");
/** Does the ASCII spelling of `name` hold coded characters, which nobody can read back without the Figma name beside them? */
export const isCoded = (name: string): boolean => asciiPieces(segs(name).join("-")).some((p) => p.coded);
/** Has `name` a letter or a digit, of any script? */
export const hasLetter = (name: string): boolean => HAS_LETTER.test(name);
/** Is `name` spelled another way where only ASCII goes: has it a letter or digit of another script, or signs alone? */
export const isRespelled = (name: string): boolean => !isAscii(name) && (!HAS_LETTER.test(name) || unitsOf(name).some((u) => u.letter && !isAscii(u.text)));
/** The one line a file says that in: how many names, the first of them with their identifier, how many more. */
export function respelledNote(file: string, names: ReadonlyArray<{ name: string; id: string }>, why: string): string {
  return `${file} spells ${names.length} token name(s) in ASCII, ${why}: ${names.slice(0, 4).map((n) => `'${n.name}' is ${n.id}`).join(", ")}${names.length > 4 ? `, … +${names.length - 4} more` : ""}`;
}

/** `name` as two spellings of it are compared: what every output writes of it, without separators or capitals. A character
 *  they fold away (`²`, an emoji, punctuation) makes no other name; the signs of a name that has no letter are its name. */
export function comparableName(name: string): string {
  if (isAscii(name)) return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const units = unitsOf(name), letters = units.filter((u) => u.letter);
  return (letters.length ? letters : units.filter((u) => !isAscii(u.text))).map((u) => u.text).join("").toLowerCase().normalize("NFC");
}

// Up to 0.4.0 every non-ASCII character was folded away (`Größe/klein` → `--Gr--e-klein`, `颜色/主要` → `token`). `run` under
// those names: the tokens command asks for them only to say what a token of an earlier run is called now (token-renames.ts).
let asciiNamesOnly = false;
export function withNamesBefore<T>(run: () => T): T {
  const was = asciiNamesOnly;
  asciiNamesOnly = true;
  try { return run(); } finally { asciiNamesOnly = was; }
}

// --- tokens.css. CSS custom properties ARE case-sensitive, so var names PRESERVE case (only what cannot stand in one is
// folded) — otherwise "Gray/100" and "gray/100" would collide.
const varNameCache = new Map<string, string>();
/** The tokens.css custom property of a token name: `--` + its segments joined by `-`, case and every script's letters kept. */
export function cssVarName(tokenName: string): string {
  const key = String(tokenName || "");
  if (asciiNamesOnly) return "--" + segs(key).join("-").replace(/[^A-Za-z0-9-]/g, "-");
  let v = varNameCache.get(key);
  if (v === undefined) varNameCache.set(key, (v = "--" + cssNamePart(segs(key).join("-"))));
  return v;
}
function cssNamePart(name: string): string {
  if (isAscii(name)) return name.replace(/[^A-Za-z0-9-]/g, "-");
  if (!HAS_LETTER.test(name)) return asciiPieces(name).map((p) => (p.coded ? p.text : p.text.replace(/[^A-Za-z0-9-]/g, "-"))).join("");
  // (one `-` for each UTF-16 unit that is folded: an emoji has always been two)
  return unitsOf(name).map((u) => (u.letter || u.text === "-" ? u.text : "-".repeat(u.text.length))).join("");
}

// --- theme.css (Tailwind v4). The namespace a variable is filed under decides which utilities it makes (tokens.ts
// "Tailwind v4 theme"); every generated variable sits under the `figma-` sub-namespace so Tailwind's own scale cannot be
// redefined.
/** The Tailwind namespace a variable is filed under (variable-class.ts classifies the variable, tokens.ts twKind maps the class); null = none fits. */
export type TwKind = "color" | "dimension" | "radius" | "fontSize" | "fontFamily";
const TW_NAMESPACE: Record<TwKind, string> = { color: "color", dimension: "spacing", radius: "radius", fontSize: "text", fontFamily: "font" };
export const TW_PREFIX = "figma-";
// The Tailwind key for a token name: kebab-case, lowercased, from the SAME segs() every other emitter uses, so
// `--color-figma-schemes-on-primary` and the DTCG `schemes.on.primary` describe one token.
function twSlug(name: string): string {
  const slug = asciiFold(segs(name).join("-")).replace(/[^A-Za-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  return slug || "token";
}
/** The theme.css variable of a token name filed under `kind`: `--<namespace>-figma-<slug>`, or `--figma-<slug>` for none. */
export const tailwindVarName = (tokenName: string, kind: TwKind | null): string => "--" + (kind ? TW_NAMESPACE[kind] + "-" : "") + TW_PREFIX + twSlug(tokenName);

// --- Figma STYLES on the web (tokens-web-styles.ts). A text or effect style is several custom properties under one
// name part, the `stem`: the style's name through the SAME fold a variable's name gets in that file (cssVarName for
// tokens.css, twSlug for theme.css), so a change to how names are made changes both. A colliding style's stem carries
// its key tag (disambiguated), as a colliding variable's identifier does.
/** What a style property is filed under: Tailwind v4's namespaces for a text size, a family, a shadow and the blurs. */
export type StyleNamespace = "text" | "font" | "shadow" | "blur" | "backdrop-blur";
/** A style's name part in tokens.css (case kept) or theme.css (kebab-case, lowercased). */
export const styleStem = (styleName: string, file: "tokens.css" | "theme.css"): string => (file === "tokens.css" ? cssVarName(styleName).slice(2) : twSlug(styleName));
/** Does the name reach its stem without a character being folded away (the test each file's variables get)? */
export const styleStemExact = (styleName: string, file: "tokens.css" | "theme.css"): boolean =>
  (file === "tokens.css" ? cssVarName(styleName) === "--" + segs(styleName).join("-") : /^[A-Za-z0-9-]+$/.test(segs(styleName).join("-")));
/** tokens.css: `--<namespace>-<stem>`, and `--<namespace>-<stem>-<part>` for one value of a text style (`font-size`). */
export const cssStyleVarName = (ns: StyleNamespace, stem: string, part?: string): string => `--${ns}-${stem}${part ? "-" + part : ""}`;
/** theme.css: `--<namespace>-figma-<stem>`, and Tailwind's `--text-<name>--<part>` for what a text size carries with it. */
export const tailwindStyleVarName = (ns: StyleNamespace, stem: string, part?: string): string => `--${ns}-${TW_PREFIX}${stem}${part ? "--" + part : ""}`;

// The classes a theme key makes, of the ones a style's keys can make too: two keys that are not one name can still make one
// class, and Tailwind then applies one of them. `text-x` is a colour (--color-x) before a size (--text-x); `shadow-x` a shadow
// (--shadow-x) before a shadow colour (--color-x); `backdrop-blur-x` reads --backdrop-blur-x, then --blur-x. `font-x` is a
// family (--font-x) or a weight (--font-weight-x), and nothing here writes a --font-weight- key.
const TW_CLASSES: ReadonlyArray<[prefix: string, classes: readonly string[]]> = [
  ["--color-", ["text-", "shadow-"]], ["--text-", ["text-"]], ["--font-", ["font-"]], ["--shadow-", ["shadow-"]], ["--backdrop-blur-", ["backdrop-blur-"]], ["--blur-", ["blur-", "backdrop-blur-"]],
];
/** theme.css: the classes `prop` makes that a style could make too; none for a value a text size carries (`--text-x--line-height`). */
export function tailwindClasses(prop: string): string[] {
  const row = TW_CLASSES.find(([prefix]) => prop.startsWith(prefix));
  if (!row) return [];
  const name = prop.slice(row[0].length);
  return name.includes("--") ? [] : row[1].map((c) => c + name);
}

// --- native. Union of the four languages' reserved words that a token path can realistically spell, and the members a
// generated type inherits (Dart's Object and ThemeExtension: a field cannot be named like one). `typeof` is a Kotlin hard
// keyword; `assert`, `extends`, `finally` and `rethrow` are Dart reserved words (kotlinc and dart analyze reject each as a
// field name — .github/workflows/native-compile.yml). `double`, `bool` and `lerpDouble` are names the Flutter file uses
// inside its class (field types, lerp's helper): a member spelled like one shadows it there. The Swift keywords after
// them are from The Swift Programming Language's Lexical Structure.
const RESERVED = new Set(("default,class,object,in,is,as,do,if,else,for,while,return,var,val,let,func,fun,import,package,switch,case,break," +
  "continue,true,false,null,nil,self,super,this,new,static,final,const,enum,struct,extension,protocol,init,internal,public,private,open,operator," +
  "typealias,interface,when,try,catch,throw,void,with,get,set,dynamic,external,factory,mixin,part,required,show,hide,on,type,function,delete," +
  "export,yield,await,async,inout,repeat,guard,defer,where,any,some,lerp,copyWith,hashCode,toString,description," +
  "typeof,assert,extends,finally,rethrow,runtimeType,noSuchMethod,double,bool,lerpDouble," +
  "associatedtype,deinit,fallthrough,fileprivate,precedencegroup,rethrows,subscript,throws").split(","));
const words = (s: string): string[] => String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
/** The native identifier for a name's parts (a token's segments, a mode name): camelCase, legal in all four languages.
 *  `suffix`: words of ours after the name (an effect's `Inner`), which do not make a name of signs one with letters. */
export function nativeIdentifier(parts: readonly string[], suffix: readonly string[] = []): string {
  const bare = !HAS_LETTER.test(parts.join(""));
  const w = [...parts.flatMap((p) => asciiPieces(p, bare)), ...suffix.map((text): Piece => ({ text, coded: false }))].flatMap((p) => (p.coded ? [p] : words(p.text).map((text): Piece => ({ text, coded: false }))));
  // a digit after a coded word would read as more of its code points: `u4e3b8981_100`
  let id = w.map(({ text: x }, i) => (i === 0 ? x.charAt(0).toLowerCase() + x.slice(1) : (w[i - 1]?.coded && /^[0-9]/.test(x) ? "_" : "") + x.charAt(0).toUpperCase() + x.slice(1))).join("");
  if (!id) id = "token";
  if (/^[0-9]/.test(id)) id = "n" + id;
  if (RESERVED.has(id)) id += "Token";
  return id;
}

// ================================================================ reverse

// What differs between a declared name and the utility / variable that uses it, stripped to a CORE both sides share:
//   * a category prefix — a Tailwind namespace the emitter files under (TW_NAMESPACE), the other names a hand-written
//     theme uses for the same thing, and the utilities that read them (`bg-`, `gap-x-`, `rounded-` …). Longest first,
//     so `gap-x-` and `font-size-` are not read as `gap-` and `font-`;
//   * the `figma-` prefix (TW_PREFIX);
//   * a key tag (`-e26d506e` on the web, `_e26d506e` native: disambiguated) — 8 hex digits only, so a word is never one.
const CATEGORY_PREFIXES = [...new Set([
  ...Object.values(TW_NAMESPACE),
  "colors", "space", "rounded", "font-size", "font-weight", "leading", "tracking", "shadow",
  "bg", "border", "fill", "stroke", "ring", "outline", "gap", "gap-x", "gap-y",
  "p", "px", "py", "pt", "pr", "pb", "pl", "m", "mx", "my", "mt", "mr", "mb", "ml",
  "w", "h", "size", "inset", "top", "left", "right", "bottom",
])].sort((a, b) => b.length - a.length);
const CATEGORY = new RegExp(`^(${CATEGORY_PREFIXES.join("|")})-`);
const KEY_TAG = new RegExp(`[${Object.values(SUFFIX_SEP).join("")}][0-9a-f]{${KEY_TAG_LEN}}$`);
/** One character of a name in a stylesheet, as the source of a pattern: CSS, Sass and Less allow other scripts in one. */
export const NAME_CHAR = String.raw`[\w\u0080-\uffff-]`;
/** A custom property's name in code, as the source of a pattern; tokens.css writes them in every script. */
export const CUSTOM_PROPERTY = `--${NAME_CHAR}+`;
const VAR_WITH_FALLBACK = new RegExp(String.raw`var\(\s*(${CUSTOM_PROPERTY})\s*,[^)]*\)`, "g"), VAR_CALL = new RegExp(String.raw`^var\((${CUSTOM_PROPERTY})\)$`);
const V4_PROPERTY = new RegExp(String.raw`^[a-z-]+-\((${CUSTOM_PROPERTY})\)$`); // Tailwind v4 `bg-(--brand)` reads the property directly
function tokenCore(x: unknown): string {
  let s = String(x || "").toLowerCase().replace(/^--/, "").replace(/^var\(--|\)$/g, "");
  s = s.replace(CATEGORY, "");
  s = s.replace(new RegExp(`^${TW_PREFIX}`), "").replace(KEY_TAG, "");
  return nameKey(s);
}

// A free-text codeToken ("bg-primary / text-primary/80", "hover:bg-x", "var(--x)", "brand-600") split into the names it
// stands for — ONE reading, shared by the definition check and the undeclared-token check: split on whitespace, " / "
// and commas; strip variants (`hover:`), `!` and an opacity modifier (`/80`); `var(--x)` and `--x` name the custom
// property; a colour utility names `--color-<name>` (`builtin` when <name> is a Tailwind built-in colour, a width or an
// arbitrary value).
const COLOUR_UTILITY = /^(bg|text|border|ring|fill|stroke|outline|divide|placeholder|decoration|accent|caret|from|via|to|shadow)-(.+)$/;
const TW_PALETTE = /^(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}$/;
const TW_KEYWORD = new Set(["white", "black", "transparent", "current", "inherit"]);
interface TokenPart { text: string; prop: string | null; builtin: boolean }
function tokenParts(codeToken: string): TokenPart[] {
  const out: TokenPart[] = [];
  // `var(--x, fallback)` → `var(--x)` before splitting on commas
  for (const raw of codeToken.replace(VAR_WITH_FALLBACK, "var($1)").split(/[\s,]+/)) {
    let t = raw.trim().toLowerCase().replace(/!$/, ""); // trailing `!` (Tailwind v4 important)
    if (!t || t === "/") continue;
    const v = VAR_CALL.exec(t);
    if (v && v[1]) { out.push({ text: v[1], prop: v[1], builtin: false }); continue; }
    if (t.startsWith("--")) { const n = t.replace(/:$/, ""); out.push({ text: n, prop: n, builtin: false }); continue; }
    t = t.slice(t.lastIndexOf(":") + 1).replace(/^!/, "").replace(/\/[\w.[\]%]+$/, "");
    const v4 = V4_PROPERTY.exec(t);
    if (v4 && v4[1]) { out.push({ text: t, prop: v4[1], builtin: false }); continue; }
    const name = COLOUR_UTILITY.exec(t)?.[2];
    if (!name) { out.push({ text: t, prop: null, builtin: false }); continue; }
    out.push({ text: t, prop: `--color-${name}`, builtin: TW_KEYWORD.has(name) || TW_PALETTE.test(name) || /^[\d.]+$|^\[/.test(name) });
  }
  return out;
}
// A native token is read through its collection — `ColorsTokens.brand600`, `LocalColorsTokens.current.brand600`,
// `Theme.of(context).extension<ColorsTokens>()!.brand600` — and the generated file declares the member alone
// (`brand600 = Color(0xFF…)`). A generated token line and a component's styling argument are the same syntax
// (`color = Color(0xFF…)`, `colors: [Color(0xFF…)]`, `backgroundImage: "…"`), so the line cannot tell them apart; its
// SCOPE can. A dotted reference stands for its last member only when the declaration sits inside a block whose head
// names one of the reference's containers — the container's own body (`class ColorsTokens {`, `object SpacingTokens {`),
// an instance of it (`val ColorsTokensLight = ColorsTokens(`, `static const light = ColorsTokens(`) or its initialiser
// (`export const colorsTokens = {`), as in every generated token file. A component that merely binds the name
// (`const colorsTokens = useColorsTokens()`) opens no block around its own styles. A member that is a styling property
// name (`color`, `background`, `tintColor`, … — key tag stripped) is refused even there. Either way the token still
// matches when the codeToken names it bare, exactly as before the rule.
interface MemberRef { member: string; containers: string[] }
const STYLE_PROPERTY = /^(color|background|foreground|fill|stroke|tint|border|outline|shadow|.*color)$/;
const IDENT = /^[A-Za-z_$][\w$]*$/;
function memberRefs(codeToken: string): MemberRef[] {
  const out: MemberRef[] = [];
  for (const raw of codeToken.split(/[\s,]+/)) {
    const part = raw.trim().replace(/!$/, "");
    const dot = part.lastIndexOf(".");
    const member = part.slice(dot + 1);
    if (dot <= 0 || !IDENT.test(member) || /(^|[^\w])\d+\.\w+$/.test(part)) continue; // `p-1.5` is a utility, not a member
    if (STYLE_PROPERTY.test(nameKey(member.toLowerCase().replace(KEY_TAG, "")))) continue;
    // the path's own segments (`Theme`, `of`, `extension`) and generic arguments (`ColorsTokens`) — not call arguments
    const path = part.slice(0, dot).replace(/\([^()]*\)/g, "()");
    // (a container names a type or a collection — it has a capital: `ColorsTokens`, `colorsTokens`; never `light`, `current`)
    const containers = [...path.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]).filter((n) => n.length >= 3 && /[A-Z]/.test(n));
    if (containers.length) out.push({ member, containers });
  }
  return out;
}
// Is a block the container's own? Its head (string contents blanked: they are not code) must DECLARE the container
// (`data class ColorsTokens`, `public struct ColorsTokens: …`, `object SpacingTokens`), CONSTRUCT it into a binding
// (`val ColorsTokensLight = ColorsTokens`, `static const light = ColorsTokens`) or INITIALISE a binding of that name,
// with a literal or a construction (`export const colorsTokens: Record<…> = `, `val ColorsTokensLight = ColorsTokens`) —
// the shapes the generated files have. A head that only mentions it is a local override (`ColorsTokens.light.copy`,
// `extension<ColorsTokens>()!.copyWith`, `const o: Partial<ColorsTokens> = `) and a construction outside a binding is an
// argument or a default (`Card(colors = ColorsTokens`, `fun Card(t: ColorsTokens = ColorsTokens`) — hand-picked values.
// Compose's `LocalColorsTokens` provides `ColorsTokens` instances, so a `Local<C>` container also accepts C's blocks.
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BINDING = "(?:^|[^\\w$.])(?:const|val|var|let|final|static)\\s";
function headNames(rawHead: string, container: string): boolean {
  const head = rawHead.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
  const names = container.startsWith("Local") && container.length > 5 ? [container, container.slice(5)] : [container];
  return names.some((n) => {
    const c = escapeRe(n);
    return new RegExp(`\\b(?:class|struct|object|interface|enum|extension)\\s+${c}(?![\\w$])`).test(head)
      || new RegExp(`${BINDING}[^=(]*=\\s*${c}\\s*$`).test(head)
      || new RegExp(`${BINDING}(?:[\\w$]+\\s+)*${c}(?![\\w$])[^=]*=\\s*(?:[A-Z][\\w$]*)?\\s*$`).test(head);
  });
}
// Every spelling a declaration of this token may carry, whatever file it is in: the whole codeToken, each part, each
// part's property.
function tokenCandidates(codeToken: string): string[] {
  const out = [codeToken];
  for (const p of tokenParts(codeToken)) {
    out.push(p.text);
    if (p.prop) out.push(p.prop);
  }
  return [...new Set(out)];
}
// Those spellings as namesToken compares them. The Stop hook asks for the same few tokens at every colour of the project.
const spellingsCache = new Map<string, { exact: Set<string>; core: Set<string> }>();
function tokenSpellings(codeToken: string): { exact: Set<string>; core: Set<string> } {
  let v = spellingsCache.get(codeToken);
  if (v === undefined) { const all = tokenCandidates(codeToken); spellingsCache.set(codeToken, (v = { exact: new Set(all.map(nameKey)), core: new Set(all.map(tokenCore)) })); }
  return v;
}

/** Is `declared` (a name a line of code declares) the definition of the token `codeToken` names? Exactly — after
 *  normalising both sides (`--color-x`, `var(--x)`, `bg-x`, the `figma-` prefix, a key tag all reduce to the same core) —
 *  never by substring: with tokens `input` and `border`, `border-color:` is a CSS property, not either token's
 *  definition. In a stylesheet only a custom property (`--x:`) declares a token. `enclosing` gives the heads of the
 *  blocks around the declaration (code-scanner.ts enclosingHeads): a qualified native reference's member counts only
 *  inside a block that names its container, with only value blocks between them (never a function's body). */
export function namesToken(declared: string, codeToken: string, opts: { stylesheet: boolean; enclosing?: () => readonly string[] }): boolean {
  if (opts.stylesheet && !declared.startsWith("--")) return false;
  const exact = nameKey(declared), core = tokenCore(declared);
  if (!exact) return false;
  const token = tokenSpellings(codeToken);
  if (token.exact.has(exact) || (core && token.core.has(core))) return true;
  const refs = opts.enclosing ? memberRefs(codeToken).filter((m) => exact === nameKey(m.member) || (!!core && core === tokenCore(m.member))) : [];
  if (!refs.length || !opts.enclosing) return false;
  const heads = opts.enclosing();
  return refs.some((m) => m.containers.some((c) => {
    // innermost out: the nearest head naming the container, reached only through value heads (`light: {`, `= [`) —
    // a function, a call or a control block in between makes the declaration a local of that code, not a member
    for (let i = heads.length - 1; i >= 0; i--) {
      const h = heads[i] ?? "";
      if (headNames(h, c)) return true;
      if (!VALUE_HEAD.test(h)) return false;
    }
    return false;
  }));
}
// The head of a bracket that opens a value inside a value: nothing but a bare key (`light: {`, `"dark": [`, `light = {`),
// a `,` or other brackets on its line — never an expression that merely ends in one (`cond ? a : {`, `() => ({`).
const VALUE_HEAD = /^\s*(?:(?:[\w$]+|"[^"]*"|'[^']*')\s*[:=]\s*)?[([{,\s]*$/;

/** The custom properties `codeToken` needs declared (lower-cased): `--x` for `--x` / `var(--x)`, `--color-<name>` for a
 *  colour utility that is not a Tailwind built-in. Anything else (a bare name, `Color.brand`) needs none. */
export const requiredCustomProps = (codeToken: string): string[] => [...new Set(tokenParts(codeToken).filter((p) => p.prop && !p.builtin).map((p) => String(p.prop)))];

// test/tokens-web-styles.test.ts — Figma text and effect styles in tokens.css and theme.css (tokens-web-styles.ts, wired in
// tokens.ts), and that a catalog without style files gets exactly the files it got before them. Every expected value is
// written by hand. The command end to end (style files read, the source line, --check, Display P3) is tokens-cli.test.ts's.
import fs from "node:fs";
import path from "node:path";
import { emitTokens, lintTokens, toCSS, toTailwind } from "../design-to-code/tokens.ts";
import { codeOf, colorUses } from "../design-to-code/code-scanner.ts";
import { isCssStyleLine } from "../bridge/src/css-styles.ts";
import { seedFromCss } from "../bridge/src/token-seed.ts";
import type { Effect, EffectStyle, TextStyle, TokensDoc } from "../design-to-code/types.ts";
import { check, report } from "./assert.ts";
import { malformed, tokens, type VariableInput } from "./fixtures.ts";
import { baselineRuns } from "./tokens-baseline/runs.ts";

const NOTHING: TokensDoc = tokens({ collections: [], variables: [] });
interface Out { css: string; theme: string; warnings: string[]; root: string[]; themeRoot: string[] }
/** The style lines of the first block: what stands between the styles' two comments, without the indent. The second one
 *  counts them, and ends the block. */
const styleLines = (text: string): string[] => {
  const at = text.indexOf("  /* Figma text and effect styles");
  if (at < 0) return [];
  const lines = text.slice(at, text.indexOf("\n}", at)).split("\n").slice(1).map((l) => l.trim()), end = lines.pop();
  return end === `/* End of the Figma styles: ${lines.length} lines. */` ? lines : [...lines, `no end comment for ${lines.length} lines: ${end}`];
};
/** Every style line this suite had written, for the check that the readers know each one (css-styles.ts). */
const written: string[] = [];
const make = (textStyles: TextStyle[], effectStyles: EffectStyle[] = [], ds: TokensDoc = NOTHING): Out => {
  const r = emitTokens(ds, { tailwind: true, textStyles, effectStyles });
  const theme = r.tailwind?.text ?? "";
  const root = styleLines(r.css), themeRoot = styleLines(theme);
  written.push(...root, ...themeRoot);
  return { css: r.css, theme, warnings: r.warnings, root, themeRoot };
};
const text = (s: Omit<TextStyle, "name">, ds?: TokensDoc): Out => make([{ name: "T", ...s }], [], ds);
const fx = (effects: Effect[], ds?: TokensDoc): Out => make([], [{ name: "E", effects }], ds);
/** Exactly these lines, in this order. */
const same = (name: string, got: readonly string[], want: readonly string[]): boolean =>
  check(got.join("\n") === want.join("\n") ? name : `${name}\n    got:  ${got.join("\n          ")}\n    want: ${want.join("\n          ")}`, got.join("\n") === want.join("\n"));
const said = (o: { warnings: string[] }, re: RegExp): boolean => o.warnings.some((w) => re.test(w));

// ---------- no style files: nothing changes ----------
console.log("web styles — a catalog without style files:");
{
  const here = path.join(import.meta.dirname, "tokens-baseline"), golden = path.join(here, "golden");
  const now = new Map(baselineRuns(here));
  const files = fs.readdirSync(golden, { recursive: true }).map(String).filter((f) => !fs.statSync(path.join(golden, f)).isDirectory()).map((f) => f.split(path.sep).join("/")).sort();
  check(`the same ${files.length} files are written`, files.length === 14 && [...now.keys()].sort().join() === files.join());
  for (const f of files) check(`${f} is byte for byte what it was`, now.get(f) === fs.readFileSync(path.join(golden, ...f.split("/")), "utf8"));
}

// ---------- text styles, per value ----------
console.log("web styles — text styles:");
{
  const o = make([{ name: "Heading/Large", font: "Example Sans", size: 32, weight: "Semi Bold Italic", lineHeight: { value: 40, unit: "px" }, letterSpacing: { value: 0.5, unit: "px" },
    case: "upper", decoration: "underline", paragraphIndent: 12, textWrap: "balance" }]);
  same("tokens.css: one property per value, then the font shorthand of them", o.root, [
    `--text-Heading-Large-font-family: "Example Sans", sans-serif;`,
    "--text-Heading-Large-font-size: 32px;",
    "--text-Heading-Large-font-weight: 600;",
    "--text-Heading-Large-font-style: italic;",
    "--text-Heading-Large-line-height: 40px;",
    "--text-Heading-Large-letter-spacing: 0.5px;",
    "--text-Heading-Large-text-transform: uppercase;",
    "--text-Heading-Large-text-decoration-line: underline;",
    "--text-Heading-Large-text-indent: 12px;",
    "--text-Heading-Large-text-wrap: balance;",
    "--text-Heading-Large: var(--text-Heading-Large-font-style) var(--text-Heading-Large-font-weight) var(--text-Heading-Large-font-size)/var(--text-Heading-Large-line-height) var(--text-Heading-Large-font-family);",
  ]);
  same("theme.css: Tailwind's size key with what it carries, and the family key", o.themeRoot, [
    "--text-figma-heading-large: 32px;",
    "--text-figma-heading-large--line-height: 40px;",
    "--text-figma-heading-large--letter-spacing: 0.5px;",
    "--text-figma-heading-large--font-weight: 600;",
    `--font-figma-heading-large: "Example Sans", sans-serif;`,
  ]);
  check("theme.css: a comment lists the style's classes, the ones no theme key gives among them",
    o.theme.includes("\n   Heading/Large: text-figma-heading-large font-figma-heading-large italic uppercase underline [text-indent:12px] text-balance\n"));
  check("…and one warning says so", o.warnings.filter((w) => /no Tailwind theme key holds \('Heading\/Large'\)/.test(w)).length === 1 && o.warnings.length === 1);
}
for (const [weight, want] of [["Regular", "400"], ["Medium", "500"], ["Semi Bold", "600"], ["Bold", "700"], ["Black", "900"], ["350", "350"], ["Italic", "400"], ["350 Italic", "350"], ["Bold Oblique", "700"],
  // a numbered family: the number is the cut's code, not a weight, so the slanted regular cut is 400
  ["56 Italic", "400"], ["55 Oblique", "400"], ["46 Light Italic", "300"]] as const) {
  const o = text({ size: 10, weight }), slanted = /italic|oblique/i.test(weight);
  same(`weight "${weight}" is ${want}${slanted ? ", italic" : ""}`, o.root, ["--text-T-font-size: 10px;", `--text-T-font-weight: ${want};`, ...(slanted ? ["--text-T-font-style: italic;"] : [])]);
}
for (const weight of ["Condensed", "0", "1001"]) {
  const o = text({ size: 10, weight });
  check(`weight "${weight}" cannot be read as 1 to 1000: written without one, said`, o.root.join() === "--text-T-font-size: 10px;" && said(o, new RegExp(`text style "T": font style "${weight}" names no weight`)));
}
for (const [spec, css, tw] of [
  [{ lineHeight: { value: 125, unit: "percent" } }, "--text-T-line-height: 1.25;", "--text-figma-t--line-height: 1.25;"],
  [{ lineHeight: { value: 133.33333, unit: "percent" } }, "--text-T-line-height: 1.3333;", "--text-figma-t--line-height: 1.3333;"],
  [{ lineHeight: { unit: "auto" } }, "--text-T-line-height: normal;", "--text-figma-t--line-height: normal;"],
  [{ letterSpacing: { value: -1, unit: "percent" } }, "--text-T-letter-spacing: -0.01em;", "--text-figma-t--letter-spacing: -0.01em;"],
  [{ letterSpacing: { value: 0, unit: "percent" } }, "--text-T-letter-spacing: 0;", "--text-figma-t--letter-spacing: 0;"],
] satisfies [Partial<TextStyle>, string, string][]) {
  const o = text({ size: 10, ...spec });
  check(`${JSON.stringify(spec)} is ${css}`, o.root.join() === `--text-T-font-size: 10px;,${css}` && o.themeRoot.join() === `--text-figma-t: 10px;,${tw}` && o.warnings.length === 0);
}
for (const [spec, css, cls] of [
  [{ case: "lower" }, "text-transform: lowercase", "lowercase"], [{ case: "title" }, "text-transform: capitalize", "capitalize"],
  [{ case: "small_caps" }, "font-variant-caps: small-caps", "[font-variant-caps:small-caps]"], [{ case: "small_caps_forced" }, "font-variant-caps: all-small-caps", "[font-variant-caps:all-small-caps]"],
  [{ decoration: "strikethrough" }, "text-decoration-line: line-through", "line-through"], [{ textWrap: "pretty" }, "text-wrap: pretty", "text-pretty"],
] satisfies [Partial<TextStyle>, string, string][]) {
  const o = text({ size: 10, ...spec });
  check(`${JSON.stringify(spec)} is ${css}, and the class ${cls}`, o.root[1] === `--text-T-${css};` && o.theme.includes(`   T: text-figma-t ${cls}\n`));
}
{
  const o = text({ size: 10, case: "constructor", decoration: "wavy", textWrap: "odd", paragraphSpacing: 8, listSpacing: 4, leadingTrim: "cap_height", lineHeight: malformed({ value: 1, unit: "em" }) });
  same("what CSS has no form for is not written", o.root, ["--text-T-font-size: 10px;"]);
  for (const re of [/text case "constructor"/, /text decoration "wavy"/, /text wrap "odd"/, /paragraph spacing 8 .*list spacing 4 .*leading trim cap_height/, /line height \{"value":1,"unit":"em"\}/]) check(`…and said: ${re.source}`, said(o, re));
  const zero = text({ size: 0, font: "Example Sans", lineHeight: { value: 20, unit: "px" } });
  same("a size that is not a positive number is left out, and the shorthand with it", zero.root, [`--text-T-font-family: "Example Sans", sans-serif;`, "--text-T-line-height: 20px;"]);
  check("…said, and so is what theme.css's size key would have carried", said(zero, /font size 0 is not a positive number/) && said(zero, /no font size, so theme\.css .*line height 20px/) && zero.themeRoot.join() === `--font-figma-t: "Example Sans", sans-serif;`);
  const none = make([{ name: "Empty" }, malformed({ size: 3 })]);
  check("a style with nothing to write, and one without a name, are each said", none.root.length === 0 && said(none, /text style "Empty": nothing tokens\.css can hold/) && said(none, /a text style without a name/));
}

// ---------- effect styles ----------
console.log("web styles — effect styles:");
{
  const o = make([], [{ name: "Card/Raised", effects: [
    { type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 4 }, radius: 8 },
    { type: "inner_shadow", color: "#ffffff", offset: { x: -1.5, y: 1 }, radius: 2, spread: 3 },
    { type: "drop_shadow", color: "#ABC", offset: { x: 2, y: 0 }, radius: 0, spread: -2 },
    { type: "layer_blur", radius: 5 }, { type: "background_blur", radius: 16 }] }]);
  const list = "2px 0 0 -2px #aabbcc, inset -1.5px 1px 2px 3px #ffffff, 0 4px 8px 0 #0000001a";
  same("tokens.css: every shadow, Figma's last one first, the inner one inset; a blur is half Figma's radius", o.root, [`--shadow-Card-Raised: ${list};`, "--blur-Card-Raised: 2.5px;", "--backdrop-blur-Card-Raised: 8px;"]);
  same("theme.css: the same under Tailwind's keys", o.themeRoot, [`--shadow-figma-card-raised: ${list};`, "--blur-figma-card-raised: 2.5px;", "--backdrop-blur-figma-card-raised: 8px;"]);
  check("…with the classes in the comment, and nothing to say", o.theme.includes("   Card/Raised: shadow-figma-card-raised blur-figma-card-raised backdrop-blur-figma-card-raised\n") && o.warnings.length === 0);
}
// Figma draws the last effect on top, box-shadow the first: the list is written the other way round
for (const [what, effects, css] of [
  ["two drop shadows", [{ type: "drop_shadow", color: "#111111", offset: { x: 0, y: 1 }, radius: 2 }, { type: "drop_shadow", color: "#222222", offset: { x: 0, y: 8 }, radius: 16 }], "0 8px 16px 0 #222222, 0 1px 2px 0 #111111"],
  ["two inner shadows", [{ type: "inner_shadow", color: "#111111", offset: { x: 0, y: 1 }, radius: 2 }, { type: "inner_shadow", color: "#222222", offset: { x: 0, y: 8 }, radius: 16 }], "inset 0 8px 16px 0 #222222, inset 0 1px 2px 0 #111111"],
  ["a drop and an inner shadow", [{ type: "drop_shadow", color: "#111111", offset: { x: 0, y: 1 }, radius: 2 }, { type: "inner_shadow", color: "#222222", offset: { x: 0, y: 8 }, radius: 16 }], "inset 0 8px 16px 0 #222222, 0 1px 2px 0 #111111"],
] satisfies [string, EffectStyle["effects"], string][]) {
  const o = fx(effects);
  same(`${what}: the last in Figma is the first in tokens.css`, o.root, [`--shadow-E: ${css};`]);
  same("…and in theme.css", o.themeRoot, [`--shadow-figma-e: ${css};`]);
}
{
  const o = fx([
    { type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2, blendMode: "multiply", behindNode: true },
    { type: "drop_shadow", color: "nope", radius: 2 }, { type: "layer_blur", radius: 4 }, { type: "layer_blur", radius: 6 },
    { type: "background_blur", radius: 4, blurType: "progressive" }, { type: "background_blur" }, { type: "noise" }, { type: "glass" }, { type: "texture" }, { type: "shader" }]);
  same("what box-shadow and blur() can hold is written", o.root, ["--shadow-E: 0 1px 2px 0 #000000;", "--blur-E: 2px;"]);
  for (const re of [/blend mode "multiply" .*normal shadow/, /shows behind the layer's own fill/, /no readable colour \("nope"\) — left out/, /a second layer blur — the first \(2px\) is kept/, /a progressive background blur/, /a background blur with no radius/, /a noise effect/, /a glass effect/, /a texture effect/, /a shader effect/])
    check(`said: ${re.source}`, o.warnings.filter((w) => re.test(w)).length === 1);
  // a value that is not one is never a 0 or a missing line without a word
  const bad = fx([malformed({ type: "drop_shadow", color: "#000000", offset: { x: "1", y: 2 }, radius: "8", spread: null }), malformed({ type: "inner_shadow", color: "#000000", offset: "none", radius: -3 }), malformed({ type: "layer_blur", radius: "4" }), malformed(null)]);
  same("a shadow's unreadable value is 0", bad.root, ["--shadow-E: inset 0 0 0 0 #000000, 0 2px 0 0 #000000;"]);
  for (const re of [/a drop shadow's offset x "1".*radius "8".*spread null.*written as 0/, /an? inner shadow's offset "none".*radius -3.*written as 0/, /a layer blur with no radius \("4"\)/, /an effect that is no object \(null\)/]) check(`said: ${re.source}`, bad.warnings.filter((w) => re.test(w)).length === 1);
  const words = text(malformed({ size: 10, font: 3, weight: 600, lineHeight: "3", letterSpacing: 2, paragraphIndent: "12", paragraphSpacing: "4", case: 1, decoration: 2, textWrap: 3 }));
  check("a text style's too: left out, and each one said", words.root.join() === "--text-T-font-size: 10px;" && [/font family 3\b/, /font style 600\b/, /line height "3"/, /letter spacing 2\b/, /paragraph indent "12"/, /paragraph spacing "4"/, /text case 1\b/, /text decoration 2\b/, /text wrap 3\b/].every((re) => said(words, re)));
  check("a style left with nothing is said", said(fx([{ type: "noise" }]), /effect style "E": nothing tokens\.css can hold/));
}

// ---------- bound values ----------
console.log("web styles — values bound to variables:");
const THEME = { name: "Theme", modes: ["Light", "Dark"], default: "Light", key: "c1" };
const v = (name: string, type: VariableInput["type"], light: VariableInput["values"][string], dark: VariableInput["values"][string], extra: Partial<VariableInput> = {}): VariableInput =>
  ({ name, type, collection: "Theme", collectionKey: "c1", key: `key-${name}`, values: { Light: light, Dark: dark }, ...extra });
const BOUND = tokens({ collections: [THEME, { name: "Acme", modes: ["Light", "Dark"], default: "Light", extended: true, key: "x1" }], variables: [
  v("Shade", "COLOR", "#0000001a", "#00000080", { extensions: [{ collection: "Acme", collectionKey: "x1", values: { Light: "#ff000033" }, overrides: ["Light"] }] }),
  v("Soft", "COLOR", { composed: { color: { aliasOf: "Shade" }, opacity: { aliasOf: "Half" } } }, "#111111"),
  v("Half", "FLOAT", 50, 40, { scopes: ["OPACITY"] }),
  v("Size", "FLOAT", 32, 30, { scopes: ["FONT_SIZE"] }), v("Heavy", "FLOAT", 600, 700, { scopes: ["FONT_WEIGHT"] }),
  v("Face", "STRING", "Example Sans", "Example Serif", { scopes: ["FONT_FAMILY"] }), v("Weight name", "STRING", "Bold", "Black", { scopes: ["FONT_STYLE"] }),
  v("Len", "FLOAT", 8, 12), v("Zero", "FLOAT", 8, 0), v("Fixed", "FLOAT", 0, 0), v("Fixed weight", "FLOAT", 500, 500, { scopes: ["FONT_WEIGHT"] }),
] });
/** The same, with a variable that aliases one the catalog does not hold. */
const LOOSE: TokensDoc = { ...BOUND, variables: [...(BOUND.variables ?? []), ...(tokens({ collections: [THEME], variables: [v("Loose", "FLOAT", { aliasOf: "Not here" }, { aliasOf: "Not here" })] }).variables ?? [])] };
{
  const o = text({ font: "Example Sans", size: 32, weight: "Semi Bold", lineHeight: { value: 8, unit: "px" }, letterSpacing: { value: 8, unit: "px" }, paragraphIndent: 8,
    tokens: { fontFamily: "Face", fontSize: "Size", fontWeight: "Heavy", lineHeight: "Len", letterSpacing: "Len", paragraphIndent: "Len" } }, BOUND);
  same("tokens.css: each bound field reads its variable", o.root.slice(0, -1), ["--text-T-font-family: var(--Face);", "--text-T-font-size: var(--Size);", "--text-T-font-weight: var(--Heavy);",
    "--text-T-line-height: var(--Len);", "--text-T-letter-spacing: var(--Len);", "--text-T-text-indent: var(--Len);"]);
  same("theme.css: under the variables' Tailwind names", o.themeRoot, ["--text-figma-t: var(--text-figma-size);", "--text-figma-t--line-height: var(--spacing-figma-len);", "--text-figma-t--letter-spacing: var(--spacing-figma-len);",
    "--text-figma-t--font-weight: var(--figma-heavy);", "--font-figma-t: var(--font-figma-face);"]);
  // var() is resolved where it is declared: a section in the other mode needs the lines again, the shorthand too
  const again = o.css.slice(o.css.indexOf("/* Aliases"));
  check("a bound style is declared again where a mode changes its variable, the shorthand with it",
    /\[data-theme="Light"\], \[data-theme="Dark"\] \{\n {2}--text-T-font-family: var\(--Face\);[^}]*\n {2}--text-T: var\(--text-T-font-weight\) var\(--text-T-font-size\)\/var\(--text-T-line-height\) var\(--text-T-font-family\);\n\}/.test(again));
  check("nothing to say of them but the variables' own notes", !o.warnings.some((w) => /text style "T"/.test(w)));
}
{
  const o = fx([{ type: "drop_shadow", color: "#0000001a", offset: { x: 1, y: 2 }, radius: 8, spread: 1, tokens: { color: "Shade", radius: "Len", spread: "Fixed", offsetX: "Len", offsetY: "Fixed" } }, { type: "background_blur", radius: 8, tokens: { radius: "Len" } }], BOUND);
  same("a shadow reads its variables; a blur reads half of its own", o.root, ["--shadow-E: var(--Len) var(--Fixed) var(--Len) var(--Fixed) var(--Shade);", "--backdrop-blur-E: calc(var(--Len) / 2);"]);
  check("a shadow whose colour a brand overrides is declared again in the brand's sections too, in both files",
    [["--shadow-E", o.css], ["--shadow-figma-e", o.theme]].every(([prop, file]) => new RegExp(`\\[data-theme="Light"\\], \\[data-theme="Dark"\\], \\[data-theme-acme="Light"\\][^{]*\\{\\n {2}${prop}: `).test(file ?? "")));
  const two = fx([{ type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 1 }, radius: 2, tokens: { color: "Shade" } }, { type: "drop_shadow", color: "#222222", offset: { x: 0, y: 8 }, radius: 8, tokens: { radius: "Len" } }], BOUND);
  check("two bound shadows are the other way round in :root and in the mode block alike, in both files",
    [["--shadow-E: 0 8px var(--Len) 0 #222222, 0 1px 2px 0 var(--Shade);", two.css], ["--shadow-figma-e: 0 8px var(--spacing-figma-len) 0 #222222, 0 1px 2px 0 var(--color-figma-shade);", two.theme]].every(([line, file]) =>
      (file ?? "").split(`\n  ${line}\n`).length === 3 && /\[data-theme="Light"\], \[data-theme="Dark"\][^{}]*\{\n$/.test((file ?? "").split(`  ${line}\n`)[1] ?? "")));
  check("a composed colour (its opacity a variable) is a colour all the same", fx([{ type: "drop_shadow", color: "#0000000d", radius: 1, tokens: { color: "Soft" } }], BOUND).root.join() === "--shadow-E: 0 0 1px 0 var(--Soft);");
}
{
  const zero = fx([{ type: "layer_blur", radius: 8, tokens: { radius: "Zero" } }], BOUND);
  check("a blur bound to a variable that is 0 in some mode keeps the exported value (calc(0 / 2) is no length), said", zero.root.join() === "--blur-E: 4px;" && said(zero, /a layer blur\).*radius → Zero.*the value written is the one mode Figma exported/));
  const pct = text({ size: 10, lineHeight: { value: 120, unit: "percent" }, letterSpacing: { value: 2, unit: "percent" }, weight: "Bold", tokens: { lineHeight: "Len", letterSpacing: "Len", fontStyle: "Weight name" } }, BOUND);
  same("a percent line height or spacing, and a weight bound by its name, stay the exported values", pct.root, ["--text-T-font-size: 10px;", "--text-T-font-weight: 700;", "--text-T-line-height: 1.2;", "--text-T-letter-spacing: 0.02em;"]);
  check("…said, for they differ between the modes", said(pct, /text style "T": bound .*fontStyle → Weight name; lineHeight → Len; letterSpacing → Len/));
  const wrong = text({ size: 10, tokens: { fontSize: "Heavy" } }, BOUND);
  check("a size bound to a unitless variable stays the exported value, said", wrong.root.join() === "--text-T-font-size: 10px;" && said(wrong, /fontSize → Heavy/));
  const still = text({ size: 10, tokens: { fontSize: "Fixed weight" } }, BOUND);
  check("…and one that has the same value in every mode has nothing to say", still.root.join() === "--text-T-font-size: 10px;" && !said(still, /text style "T"/));
  const gone = text({ size: 10, tokens: { fontSize: "Not here" } }, BOUND);
  check("a variable the catalog does not hold: the exported value, said", gone.root.join() === "--text-T-font-size: 10px;" && said(gone, /does not hold.*fontSize → 'Not here' \(10px\)/));
  const unwritten = text({ size: 10, paragraphIndent: 0, tokens: { paragraphIndent: "Not here", paragraphSpacing: "Len", fontSize: ["Size", "Len"] } }, BOUND);
  check("a binding on a value the export leaves out, on a spacing CSS has no property for, or to two variables is never silent",
    said(unwritten, /paragraphIndent → 'Not here' \(the export has no value\)/) && said(unwritten, /paragraph spacing 0, bound to 'Len'/) && said(unwritten, /fontSize → Size, Len/));
  // a binding that cannot be followed is said whatever it is on, also when nothing else would differ
  const lost = make([{ name: "T", size: 10, weight: "Bold", lineHeight: { value: 120, unit: "percent" }, tokens: { fontSize: "Loose", fontStyle: "Gone 1", lineHeight: "Gone 2", paragraphIndent: ["Fixed", "Gone 3"] } }],
    [{ name: "E", tokens: { effects: "Gone 4" }, effects: [{ type: "drop_shadow", color: "#0000001a", radius: 1, tokens: { spread: "Loose" } }] }], LOOSE);
  for (const re of [/^text style "T": .*does not hold.*fontStyle → 'Gone 1' \(700\).*lineHeight → 'Gone 2' \(1\.2\).*paragraphIndent → 'Gone 3'/, /^effect style "E": .*does not hold.*effects → 'Gone 4'/, /^text style "T": .*aliases one .*does not hold.*fontSize → 'Loose' \(10px\)/, /^effect style "E" \(a drop shadow\): .*aliases one .*spread → 'Loose' \(0\)/])
    check(`said once: ${re.source}`, lost.warnings.filter((w) => re.test(w)).length === 1);
  check("…and the values are the exported ones", lost.root.includes("--text-T-font-size: 10px;") && lost.root.includes("--shadow-E: 0 0 1px 0 #0000001a;"));
  const odd = make([malformed({ name: "T", size: 10, tokens: { fontSize: { id: "1" }, letterSpacing: 3 } }), malformed({ name: "U", size: 10, tokens: "Size" })], [malformed({ name: "E", tokens: ["Shade"], effects: [{ type: "layer_blur", radius: 2, tokens: { radius: 7 } }] })], BOUND);
  for (const re of [/text style "T": .*not a variable's name \(fontSize → \{"id":"1"\}; letterSpacing → 3\)/, /text style "U": .*not a variable's name \("Size"\)/, /effect style "E" \(a layer blur\): .*not a variable's name \(radius → 7\)/, /effect style "E": .*not a variable's name \(\["Shade"\]\)/]) check(`a binding that names no variable is said: ${re.source}`, said(odd, re));
  const styleOnly = make([], [{ name: "E", tokens: { effects: "Shade" }, effects: [{ type: "drop_shadow", color: "#0000001a", radius: 1 }] }], BOUND);
  check("a binding on an effect style that none of its effects names is said", said(styleOnly, /effect style "E": bound .*effects → Shade/));
}
{
  // two variables of one name that differ: the one picked is said
  const two = tokens({ collections: [{ name: "A", modes: ["M"], default: "M" }, { name: "B", modes: ["M"], default: "M" }], variables: [
    { name: "Size", type: "FLOAT", collection: "A", key: "aaaa1111aaaa", values: { M: 10 } }, { name: "Size", type: "FLOAT", collection: "B", key: "bbbb2222bbbb", values: { M: 12 } }] });
  const o = text({ size: 10, tokens: { fontSize: "Size" } }, two);
  check("a style bound to a name two variables have: the pick is said, naming the style", o.root.join() === "--text-T-font-size: var(--Size-aaaa1111);" && said(o, /^text style "T" \(fontSize\): its variable 'Size' is AMBIGUOUS/));
}

// ---------- names ----------
console.log("web styles — two styles, or a style and a variable, on one name:");
{
  const o = make([{ name: "Body Text", size: 11, key: "AAAA1111cccc" }, { name: "Body-Text", size: 12, key: "BBBB2222cccc" }, { name: "Body.Text", size: 13, key: "x" }, { name: "Same A", size: 9 }, { name: "Same-A", size: 9 }]);
  same("different styles on one name are all written, under their keys; equal ones once", o.root, ["--text-Body-Text-aaaa1111-font-size: 11px;", "--text-Body-Text-bbbb2222-font-size: 12px;", "--text-BodyText-font-size: 13px;", "--text-Same-A-font-size: 9px;"]);
  check("…each said", said(o, /2 different Figma text styles \('Body Text', 'Body-Text'\).*DIFFER/) && said(o, /2 Figma text styles \('Same A', 'Same-A'\).*written ONCE/));
  // theme.css: what no theme key holds (italic, case, decoration…) is part of a style too
  const extras = make([{ name: "Note Text", size: 16, weight: "Regular", key: "AAAA1111cccc" }, { name: "Note-Text", size: 16, weight: "Italic", case: "upper", decoration: "underline", key: "BBBB2222cccc" }]);
  same("theme.css: two styles that differ only in the classes to add are both written", extras.themeRoot, ["--text-figma-note-text-aaaa1111: 16px;", "--text-figma-note-text-aaaa1111--font-weight: 400;", "--text-figma-note-text-bbbb2222: 16px;", "--text-figma-note-text-bbbb2222--font-weight: 400;"]);
  check("…each with its own classes in the comment, said", extras.theme.includes("   Note Text: text-figma-note-text-aaaa1111\n   Note-Text: text-figma-note-text-bbbb2222 italic uppercase underline\n") && extras.warnings.some((w) => /theme\.css and DIFFER/.test(w)) && !said(extras, /written ONCE/));
  const kept = make([{ name: "(Body)", size: 11 }, { name: "Body", size: 12 }, { name: "body", size: 13, key: "CCCC3333" }]);
  same("theme.css folds case and punctuation: the exact spellings are two here, so each carries a key or a counter", kept.themeRoot, ["--text-figma-body-2: 11px;", "--text-figma-body-3: 12px;", "--text-figma-body-cccc3333: 13px;"]);
  const exact = make([{ name: "(Body)", size: 11, key: "DDDD4444" }, { name: "Body", size: 12, key: "EEEE5555" }]);
  same("the name spelled exactly keeps the plain one", exact.themeRoot, ["--text-figma-body-dddd4444: 11px;", "--text-figma-body: 12px;"]);
}
{
  const ds = tokens({ collections: [{ name: "Type", modes: ["M"], default: "M" }], variables: [{ name: "Body", type: "FLOAT", collection: "Type", scopes: ["FONT_SIZE"], key: "k1", values: { M: 15 } }, { name: "shadow/E", type: "COLOR", collection: "Type", key: "k2", values: { M: "#123456" } }] });
  const o = make([{ name: "Body", size: 16, lineHeight: { value: 20, unit: "px" } }], [{ name: "E", effects: [{ type: "drop_shadow", color: "#000000", radius: 1 }] }], ds);
  check("a name a variable has stays the variable's in each file", o.theme.includes("\n  --text-figma-body: 15px;\n") && o.css.includes("\n  --shadow-E: #123456;\n"));
  same("…the whole style moves to -style in theme.css", o.themeRoot, ["--text-figma-body-style: 16px;", "--text-figma-body-style--line-height: 20px;", "--shadow-figma-e: 0 0 1px 0 #000000;"]);
  same("…and in tokens.css", o.root, ["--text-Body-font-size: 16px;", "--text-Body-line-height: 20px;", "--shadow-E-style: 0 0 1px 0 #000000;"]);
  check("…said, naming the variable", said(o, /--text-figma-body in theme\.css, the name of variable 'Body'/) && said(o, /--shadow-E in tokens\.css, the name of variable 'shadow\/E'/));
  // theme.css: two theme keys that are not one name can still make one class, and Tailwind then applies only one of them
  const colour = tokens({ collections: [{ name: "Type", modes: ["M"], default: "M" }], variables: [{ name: "Label/Primary", type: "COLOR", collection: "Type", key: "k3", values: { M: "#123456" } }, { name: "Tone", type: "COLOR", collection: "Type", key: "k4", values: { M: "#654321" } }] });
  const one = make([{ name: "Label/Primary", size: 14, font: "Example Sans", weight: "Bold" }, { name: "Tone", font: "Example Sans" }], [{ name: "Label/Primary", effects: [{ type: "drop_shadow", color: "#000000", radius: 1 }] }, { name: "Tone", effects: [{ type: "layer_blur", radius: 4 }] }], colour);
  same("theme.css: a style whose class a colour variable already gives (text-…, shadow-…) moves whole to -style; one whose class is free stays", one.themeRoot, [
    "--text-figma-label-primary-style: 14px;", "--text-figma-label-primary-style--font-weight: 700;", `--font-figma-label-primary-style: "Example Sans", sans-serif;`, `--font-figma-tone: "Example Sans", sans-serif;`,
    "--shadow-figma-label-primary-style: 0 0 1px 0 #000000;", "--blur-figma-tone: 2px;"]);
  check("…said for both, naming the class and the variable", ["text", "shadow"].every((c) => one.warnings.filter((w) => w.includes(`class ${c}-figma-label-primary`) && w.includes("variable 'Label/Primary'")).length === 1));
  check("…the comment lists the classes that work, and the variable's line is untouched", one.theme.includes("   Label/Primary: text-figma-label-primary-style font-figma-label-primary-style\n") && one.theme.includes("\n  --color-figma-label-primary: #123456;\n"));
  check("…and tokens.css, which makes no classes, keeps the plain names", one.root[0] === `--text-Label-Primary-font-family: "Example Sans", sans-serif;` && one.root.includes("--shadow-Label-Primary: 0 0 1px 0 #000000;"));
  const nested = make([{ name: "A", size: 1, font: "Example Sans" }, { name: "A/font-size", size: 2, font: "Example Sans" }]);
  const props = nested.root.map((l) => l.slice(0, l.indexOf(":")));
  check("a style named like another one's property takes no name twice, said", new Set(props).size === props.length && props.includes("--text-A-font-size-style") && said(nested, /the name of text style 'A'/));
  const hostile = make([{ name: "x */ } body { color: red", size: 1 }, { name: "__proto__", size: 2, font: `a"; } b {` }]);
  check("a style's name or family cannot leave its comment or its line", hostile.theme.includes("\n   x * / } body { color: red: text-figma-x-body-color-red\n") && hostile.root.slice(0, 3).join("\n")
    === "--text-x----body-color--red-font-size: 1px;\n--text---proto---font-family: a\\22 \\3b  \\7d  b \\7b ;\n--text---proto---font-size: 2px;" && said(hostile, /font family .* contains CSS-structural characters; escaped/));
}

// ---------- beside the variables ----------
console.log("web styles — beside the variables' lines, and what reads them:");
{
  const textStyles: TextStyle[] = [{ name: "T", size: 32, font: "Example Sans", tokens: { fontSize: "Size" } }], effectStyles: EffectStyle[] = [{ name: "E", effects: [{ type: "drop_shadow", color: "#0000001a", radius: 8, tokens: { color: "Shade" } }] }];
  const without = emitTokens(BOUND, { tailwind: true }), withThem = emitTokens(BOUND, { tailwind: true, textStyles, effectStyles });
  /** Is every line of `a` in `b`, in the same order? */
  const inOrder = (a: string, b: string): boolean => { const lines = b.split("\n"); let i = 0; return a.split("\n").every((l) => { const at = lines.indexOf(l, i); i = at + 1; return at >= 0; }); };
  check("every line of tokens.css and theme.css is still there, in order", inOrder(without.css, withThem.css) && inOrder(without.tailwind?.text ?? "", withThem.tailwind?.text ?? "") && withThem.css.length > without.css.length);
  check("tokens.dtcg.json and the resolver files are the same", JSON.stringify([without.dtcg, without.resolver, without.resolverFiles]) === JSON.stringify([withThem.dtcg, withThem.resolver, withThem.resolverFiles]));
  check("an empty list of styles is no styles", toCSS(BOUND, { textStyles: [], effectStyles: [] }) === toCSS(BOUND) && toTailwind(BOUND, { textStyles: [], effectStyles: [] }).text === toTailwind(BOUND).text);
  const a = without.tailwind, b = withThem.tailwind;
  check("each style line counts as a token and as one Tailwind reads", a !== undefined && b !== undefined && b.tokens === a.tokens + 3 && b.utilities === a.utilities + 3);
  const bad: TextStyle[] = [{ name: "T", size: 10, weight: "Condensed", tokens: { fontSize: "Not here" } }];
  check("theme.css alone: no warning is about tokens.css", !emitTokens(BOUND, { tailwind: true, cssFiles: ["theme.css"], textStyles: [{ name: "Empty" }] }).warnings.some((w) => /Empty.*tokens\.css/.test(w)));
  check("lintTokens says what the styles say", lintTokens(BOUND, { textStyles: bad }).some((w) => /names no weight/.test(w)) && !lintTokens(BOUND).some((w) => /text style/.test(w)));

  // tokens.css read back into Figma variables (seedTokens): a style is not one
  const names = (r: ReturnType<typeof seedFromCss>): string => ("error" in r ? r.error : JSON.stringify(r.ops));
  for (const [file, was, now] of [["tokens.css", without.css, withThem.css], ["theme.css", without.tailwind?.text ?? "", withThem.tailwind?.text ?? ""]] as const) {
    const before = seedFromCss(was), after = seedFromCss(now);
    check(`${file} seeds the same variables with styles as without, and says what it left`, names(before) === names(after) && !("error" in after) && after.unmapped.some((u) => /Figma text or effect style/.test(u.reason)) && after.partly.length === ("error" in before ? -1 : before.partly.length));
    check(`…with CRLF line endings too (${file})`, names(seedFromCss(now.replaceAll("\n", "\r\n"))) === names(after));
  }

  // …and only a style is left out: a line that may be the project's own is seeded, and said when it cannot be told
  const seeded = (css: string): { names: string[]; left: string; partly: string } => {
    const r = seedFromCss(css);
    if ("error" in r) return { names: [], left: r.error, partly: "" };
    return { names: r.ops.flatMap((o) => (o.op === "createVariables" ? o.variables.map((row) => row[0]) : [])), left: JSON.stringify(r.unmapped), partly: JSON.stringify(r.partly) };
  };
  const plain = seeded(without.css), END = "  /* End of the Figma styles: 4 lines. */\n";
  const minus = (a: readonly string[], b: readonly string[]): string => a.filter((x) => !b.includes(x)).join();
  check("the fixture: tokens.css ends its styles with a comment that counts them", withThem.css.includes(END));
  for (const [how, css] of [["@layer, indented", "@layer base {\n" + withThem.css.split("\n").map((l) => (l ? "  " + l : l)).join("\n") + "}\n"], ["@layer, as it is", "@layer base {\n" + withThem.css + "}\n"]] as const) {
    const r = seeded(css);
    check(`wrapped in ${how}: every variable is seeded, none is called a style`, r.names.join() === plain.names.join() && plain.names.length > 5 && r.left === seeded(withThem.css).left);
  }
  const appended = seeded(withThem.css.replace("\n}\n", "\n  --my-brand: #123456;\n  --shadow-tint: #654321;\n  --blur-mine: 3px;\n}\n"));
  check("a variable added at the end of :root is seeded, also one named like a style", minus(appended.names, plain.names) === "my-brand,shadow-tint,blur-mine" && !/my-brand|tint|mine/.test(appended.left));
  const among = seeded(withThem.css.replace(END, "  --my-brand: #123456;\n  --shadow-tint: #654321;\n" + END));
  check("one added among the styles that is no style line is seeded, said", minus(among.names, plain.names) === "my-brand,shadow-tint" && /my-brand.*stands among the Figma styles/.test(among.partly) && !/"E"/.test(among.partly));
  const alike = seeded(withThem.css.replace(END, "  --blur-mine: 3px;\n" + END));
  check("one more style-like line than the command wrote: none can be told apart, so all are seeded, said", minus(alike.names, plain.names).includes("blur-mine") && minus(alike.names, plain.names).includes("text-T-font-size") && /blur-mine.*5 .*4/.test(alike.partly));
  // one of theirs in the place of a style's: the count still fits, and nothing tells the two apart, so each one left out is named
  const swapped = seeded(withThem.css.replace(/ {2}--text-T-font-size: .*\n/g, "").replace(END, "  --blur-mine: 3px;\n" + END));
  check("a style's line replaced by one of the project's: every property left out is named, with what to do", swapped.names.join() === plain.names.join() && swapped.left.includes(`"text-T-font-family, text-T, shadow-E, blur-mine"`) && /yours.*below/.test(swapped.left));
  const open = seeded(withThem.css.replace(END, ""));
  check("no end comment: the same, said", minus(open.names, plain.names).includes("text-T-font-size") && /text-T-font-size.*comment that ends the Figma styles/.test(open.partly));

  const two = seeded(withThem.css + (withThem.tailwind?.text ?? "").replace(/^@import.*\n/, ""));
  check("both files in one: the styles of each are left out", two.names.length > plain.names.length && !two.names.some((n) => /^(?:text|shadow|font)-(?:T|E|figma-[te])\b/.test(n)) && /shadow-E|\(\d+ properties\)/.test(two.left));
  const NOTE = "/* Figma text and effect styles, not variables (from the style files beside the catalog). */", began = performance.now();
  seedFromCss(":root {\n" + ("--a: 1;\n" + NOTE + "\n").repeat(18000) + "}\n");
  check("a file full of such comments is read in one pass", performance.now() - began < 5000);

  // the Stop hook: a colour in a style's shadow line is its definition, whatever token has the same value — where the
  // tokens command wrote it, and nowhere else
  const uses = (css: string, rel = "theme.css"): string => [...colorUses(codeOf([{ rel, text: css }]), () => ["bg-figma-scrim"]).keys()].join();
  const LINE = "/* designtwin-source: design-system/tokens.json · 1 variables · sha256 0123456789ab · 1 styles · sha256 0123456789ab */\n";
  const E2: EffectStyle[] = [{ name: "E", effects: [{ type: "inner_shadow", color: "#ffffff33", radius: 1, tokens: { radius: "Len" } }, { type: "drop_shadow", color: "#0000001a", radius: 8 }] }];
  const ours = emitTokens(BOUND, { tailwind: true, effectStyles: E2 });
  const shadowUses = (css: string): string => uses(css).split(",").filter((k) => k === "#0000001a" || k === "#ffffff33" || k === "#5b5fc7ff").join();
  const noVars = (css: string): string => css.replaceAll("--Shade: #0000001a", "--Shade: #0000001b").replaceAll("--color-figma-shade: #0000001a", "--color-figma-shade: #0000001b");
  for (const [file, body] of [["tokens.css", noVars(ours.css)], ["theme.css", noVars(ours.tailwind?.text ?? "")]] as const) {
    check(`the hook: no shadow of a generated ${file} is a use of a colour, also where a mode says the style again`, (body.match(/inset 0 0 var/g) ?? []).length === 2 && shadowUses(LINE + body) === "" && shadowUses(LINE + body.replaceAll("\n", "\r\n")) === "");
    check("…a shadow list over several lines (a formatter's) is the same", shadowUses(LINE + body.replaceAll("#0000001a, inset", "#0000001a,\n    inset")) === "");
    for (const [what, css] of [
      ["the file has no source line", body], ["its source line counts no styles", LINE.replace(" · 1 styles · sha256 0123456789ab", "") + body], ["the source line is not the first", "a { color: red }\n" + LINE + body],
      ["the comments around the styles are gone", LINE + body.replace(/ {2}\/\* (?:Figma text and|End of).*\n/g, "")], ["the block is in another", LINE + "@layer base {\n" + body + "}\n"],
    ] as const) check(`…both are uses when ${what}`, shadowUses(css) === "#0000001a,#ffffff33");
  }
  const T = LINE + noVars(ours.css), after = (rule: string): string => shadowUses(T + rule), inRoot = (l: string): string => shadowUses(T.replace("  /* End of", `  ${l}\n  /* End of`));
  check("…in a rule someone wrote below, a colour, a custom property and a copy of the style's own line are uses", after(".x { box-shadow: 0 0 1px #0000001a; }") === "#0000001a" && after(".btn { --shadow-tint: #5b5fc7; background: var(--shadow-tint); }") === "#5b5fc7ff"
    && after(".btn { --shadow-E: 0 0 8px 0 #0000001a, inset 0 0 var(--Len) 0 #ffffff33; }") === "#0000001a,#ffffff33");
  check("…a lone colour among the styles is a use, and so is one after them", inRoot("--shadow-tint: #5b5fc7;") === "#5b5fc7ff" && shadowUses(T.replace("lines. */\n", "lines. */\n  --shadow-mine: 0 0 1px 0 #5b5fc7;\n")) === "#5b5fc7ff");
  check("…one more shadow than the command wrote: none is taken for a definition", inRoot("--shadow-mine: 0 0 1px 0 #5b5fc7;") === "#0000001a,#ffffff33,#5b5fc7ff");
  check("…a mode block with another value than the style's is a use", shadowUses(T + '[data-theme="Dark"] {\n  --shadow-E: 0 0 8px 0 #5b5fc7;\n}\n') === "#5b5fc7ff");
  // the same file as a formatter set to single quotes leaves it
  const single = T.replace(/="((?:[^"\\]|\\.)*)"/g, "='$1'");
  check("…a mode's value in single quotes is the same", single.includes("[data-theme='Dark']") && shadowUses(single) === "" && shadowUses(single.replace(/='Light'/g, '="Light"')) === "");
  check("…and in single quotes too, another value, another selector beside the mode's and a rule of someone's are uses", shadowUses(single + "[data-theme='Dark'] {\n  --shadow-E: 0 0 8px 0 #5b5fc7;\n}\n") === "#5b5fc7ff"
    && [".x, [data-theme='Dark']", "[data-theme='Dark'] .x", "[data-theme='Dark\"]"].every((sel) => shadowUses(single + sel + " { --shadow-E: 0 0 8px 0 #0000001a, inset 0 0 var(--Len) 0 #ffffff33; }\n") === "#0000001a,#ffffff33"));
  // a mode's name is the designer's: what it holds between its quotes is no block and no end of one
  for (const mode of ["{x", "x}", "{x}", "a;b", "a, b", "Don't {x}; y"]) {
    const named = T.replaceAll('="Dark"', `="${mode}"`), COPY = "--shadow-E: 0 0 8px 0 #0000001a, inset 0 0 var(--Len) 0 #ffffff33;";
    check(`…a mode named ${mode} is a mode like any other`, named.includes(`[data-theme="${mode}"]`) && shadowUses(named) === "" && (mode.includes("'") || shadowUses(named.replaceAll(`"${mode}"`, `'${mode}'`)) === ""));
    check("…and a rule of someone's that names it is none", [`.x[title="${mode}"]`, `.x[title="${mode}"], [data-theme="${mode}"]`, `[data-theme="${mode}"] .x`].every((sel) => shadowUses(`${named}${sel} { ${COPY} }\n`) === "#0000001a,#ffffff33")
      && shadowUses(`${named}[data-theme="${mode}"] { --shadow-E: 0 0 8px 0 #5b5fc7; }\n`) === "#5b5fc7ff");
  }
  const unknown = written.filter((l) => { const m = /^--([^:]+): (.*);$/.exec(l); return !m || !isCssStyleLine(m[1] ?? "", m[2] ?? ""); });
  check(`every one of the ${written.length} style lines written above is one the readers know as a style's${unknown.length ? ": " + unknown.join(" ") : ""}`, written.length > 100 && unknown.length === 0);
}

report();

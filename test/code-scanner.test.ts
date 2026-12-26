// test/code-scanner.test.ts — what the Stop hook reads out of a build's source (design-to-code/code-scanner.ts): the text
// that is code, colour literals and arbitrary values, whether a literal sits on a token's definition line, what a file
// imports, and the project graph. The plan policy on top (what blocks, what warns) is test/verify-build.test.ts's; token
// names in both directions are test/token-naming.test.ts's.
// Run with:  bun test/code-scanner.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { arbitraryPx, codeOf, colorHits, colorUses, declaredCustomProps, importsOf, isSourceFile, kindsCompatible, literalUses, projectGraph, scanText } from "../design-to-code/code-scanner.ts";
import { colorKey, formatHex, parseCssColor } from "../design-to-code/color.ts";
import { check, report } from "./assert.ts";

// Each colour of a text by its key -> the first spelling of it.
const colorLiterals = (text: string): Map<string, string> => new Map(colorHits(text).reverse().map((h) => [h.key, h.literal]));

console.log("literals:");
check("colorLiterals reads #hex, 0xAARRGGBB and rgb(), keyed rrggbb+alpha", (() => {
  const c = colorLiterals("a #5B5FC7 b Color(0xFF112233) c rgba(255, 0, 10, 0.5)");
  // opaque -> "ff"; 0xAARRGGBB puts alpha FIRST, so it must be moved to the end; rgba's 0.5 -> 80.
  return c.has("#5b5fc7ff") && c.has("#112233ff") && c.has("#ff000a80");
})());
// Alpha is part of the key: if it were folded away, #ffffff and #ffffff1a shared one key. The scan then
// reported whichever spelling it saw first — the live run said "raw literal #ffffff" for a plan row
// that read #ffffff1a, which looks like a hook bug — and an allowedLiterals entry for one exempted
// the other. They are different colors (opaque white vs a 10% scrim) and must stay different keys.
check("[alpha] 8-digit hex keeps its alpha, so it cannot collide with the opaque form", (() => {
  const c = colorLiterals("bg-[#ffffff1a] and #ffffff");
  return c.get("#ffffff1a") === "#ffffff1a" && c.get("#ffffffff") === "#ffffff" && c.size === 2;
})());
check("[alpha] colorKey normalises every spelling to 8 digits; 3- and 4-digit shorthand expand",
  colorKey("#abc") === "#aabbccff" && colorKey("#abcd") === "#aabbccdd" && colorKey("#5B5FC7") === "#5b5fc7ff"
  && colorKey("#5B5FC7CC") === "#5b5fc7cc" && colorKey("red") === null);
check("[alpha] rgba() percent and decimal alpha land on the SAME key as the #rrggbbaa spelling", (() => {
  const c = colorLiterals("rgba(255,255,255,0.1) rgb(1,2,3)");
  return c.has("#ffffff1a") && colorLiterals("rgba(255,255,255,10%)").has("#ffffff1a") && c.has("#010203ff");
})());
// rgb() literals go through color.ts parseCssColor, the same reader as the probe: percentage channels and decimal channels
// are colours too (100% = 255, CSS Color 4 §5.1); a call it cannot read (var(), a template placeholder) is not a literal.
check("[css] colorLiterals reads rgb(100% 0% 0% / 50%), rgb(10.4, 0, 0) and the modern rgb(0 0 0 / 40%); rgb(var(--x)) and rgba(${c}, 0.5) are skipped", (() => {
  const c = colorLiterals("rgb(100% 0% 0% / 50%) rgb(10.4, 0, 0) rgb(0 0 0 / 40%) rgb(var(--x)) rgba(${c}, 0.5)");
  return c.get("#ff000080") === "rgb(100% 0% 0% / 50%)" && c.has("#0a0000ff") && c.has("#00000066") && c.size === 3;
})());
// hsl() (#291). The expected values are what Chromium computes for each spelling.
const hexOfCss = (v: string): string | null => { const c = parseCssColor(v); return c && formatHex(c); };
const hexes = (pairs: ReadonlyArray<[string, string | null]>): boolean => pairs.every(([css, want]) => hexOfCss(css) === want || (console.error(`  ${css}: ${String(hexOfCss(css))}, not ${String(want)}`), false));
check("[hsl] parseCssColor reads the space and the comma syntax, hsla(), and alpha as a number or a percentage", hexes([
  ["hsl(0 100% 50%)", "#ff0000"], ["hsl(0, 100%, 50%)", "#ff0000"], ["hsl(120 100 50)", "#00ff00"], ["hsla(120 100% 50%)", "#00ff00"], [" HSL(120 100% 50%) ", "#00ff00"],
  ["hsl(222.2 47.4% 11.2%)", "#0f172a"], ["hsl(210 40% 96.1%)", "#f1f5f9"],
  ["hsl(120 100% 50% / 50%)", "#00ff0080"], ["hsl(120 100% 50%/.5)", "#00ff0080"], ["hsla(120, 100%, 50%, 0.5)", "#00ff0080"], ["hsla(120, 100%, 50%, 50%)", "#00ff0080"], ["hsl(120 100% 50% / 2)", "#00ff00"]]));
check("[hsl] the hue: deg, grad, rad and turn, negative, past a full turn, an exponent", hexes([
  ["hsl(120deg 100% 50%)", "#00ff00"], ["hsl(200grad 100% 50%)", "#00ffff"], ["hsl(3.14159rad 100% 50%)", "#00ffff"], ["hsl(0.5turn, 100%, 50%)", "#00ffff"],
  ["hsl(-120 100% 50%)", "#0000ff"], ["hsl(-0.25turn 100% 50%)", "#8000ff"], ["hsl(480 100% 50%)", "#00ff00"], ["hsl(1.5e2 100% 50%)", "#00ff80"]]));
check("[hsl] `none` is 0, in the space syntax only; saturation and lightness clamp to 0-100%", hexes([
  ["hsl(none 100% 50%)", "#ff0000"], ["hsl(120 none 50%)", "#808080"], ["hsl(120 100% none)", "#000000"], ["hsl(120 100% 50% / none)", "#00ff0000"],
  ["hsl(none, 100%, 50%)", null], ["hsl(120, 100%, 50%, none)", null],
  ["hsl(20 200% 40%)", "#cc4400"], ["hsl(20 -20% 40%)", "#666666"], ["hsl(20 50% 140%)", "#ffffff"], ["hsl(20 50% -10%)", "#000000"]]));
check("[hsl] a channel halfway between two steps rounds up, as in a browser (float noise must not take it down)", hexes([
  ["hsl(0 75% 40%)", "#b31a1a"], ["hsl(0 80% 50%)", "#e61a1a"], ["hsl(0 100% 95%)", "#ffe6e6"], ["hsl(0 0% 70%)", "#b3b3b3"]]));
check("[hsl] what CSS does not take is no colour", hexes(["hsl()", "hsl(120 100%)", "hsl(120, 100, 50)", "hsl(120, 100% 50%)", "hsl(120, 100%, 50% / 0.5)", "hsl(120 100% 50% 0.5)", "hsl(120% 100% 50%)",
  "hsl(120px 100% 50%)", "hsl(120 deg 100% 50%)", "hsl(120 100deg 50%)", "hsl(1. 100% 50%)", "hsl(1e999 100% 50%)", "hsl(var(--x))", "hsl(from red h s l)", "222.2 47.4% 11.2%"].map((v): [string, null] => [v, null])));
check("[hsl] colorLiterals reads hsl() and hsla() literals, keyed like every other spelling", (() => {
  const c = colorLiterals("a: hsl(0 100% 50%); b: hsla(-120, 100%, 50%, 0.5); className='bg-[hsl(0.5turn,100%,50%)]'");
  return c.get("#ff0000ff") === "hsl(0 100% 50%)" && c.get("#0000ff80") === "hsla(-120, 100%, 50%, 0.5)" && c.get("#00ffffff") === "hsl(0.5turn,100%,50%)" && c.size === 3;
})());
check("[hsl] a var(), a template placeholder, a Sass variable, calc(), a relative colour and Compose's Color.hsl(…) are not literals",
  colorLiterals("hsl(var(--x)) hsl(var(--x) / 0.5) hsl(var(--h), 50%, 50%) hsl(${h}, 50%, 50%) hsl(${h} 50% 50% / ${a}) hsl(#{$h}, 50%, 50%) hsl($h, 50%, 50%) hsl(calc(1 + 2) 50% 50%) hsl(from red h s l) Color.hsl(210f, 0.5f, 0.5f) hsl(210, 0.5, 0.5)").size === 0);
check("[hsl] any case, and after Tailwind's `_`; another function whose name ends in hsl is not one", (() => {
  const c = colorLiterals("color: HSL(0 100% 50%); shadow-[0_1px_2px_hsl(120,100%,50%)] custom-hsl(240, 100%, 50%) toHsl(240, 100%, 50%)");
  return c.get("#ff0000ff") === "HSL(0 100% 50%)" && c.has("#00ff00ff") && c.size === 2;
})());
// Colours by position (#405). `used` lists every use as "spelling in file"; brand-600 is the one token of the colour.
const used = (files: Record<string, string>, exempt: string[] = []): string[] =>
  [...colorUses(Object.entries(files).map(([rel, text]) => ({ rel, text })), () => ["brand-600"], exempt).values()].flatMap((m) => [...m].map(([lit, where]) => `${lit} in ${where.join("+")}`));
const RED = ["#ff0000", "#FF0000", "#f00", "#ff0000ff", "0xFFFF0000", "rgb(255 0 0)", "rgb(255, 0, 0)", "RGB(255 0 0)", "rgba(100%, 0%, 0%, 1)", "hsl(0 100% 50%)", "HSL(0 100% 50%)", "oklch(0.628 0.2577 29.23)",
  "oklch(0.628 0.2577 29.23deg)", "OKLCH(62.8% 0.2577 0.51016rad)", "oklab(0.628 0.2249 0.1258)", "color(srgb 1 0 0)"];
check("[spelling] every spelling of a colour is read, each occurrence at its own position", (() => {
  const text = RED.join("; "), hits = colorHits(text);
  return hits.length === RED.length && hits.every((h, i) => h.key === "#ff0000ff" && h.literal === RED[i] && text.startsWith(h.literal, h.index));
})());
check("[spelling] whichever spelling defines the token, a use in any spelling is found, and the definition is not one", RED.every((def) => RED.every((use) => {
  const u = used({ "theme.css": `:root {\n  --brand-600: ${def};\n}`, "Card.tsx": `style={{ color: '${use}' }}` });
  return u.join() === `${use} in Card.tsx` || (console.error(`  ${def} defined, ${use} used: ${u.join()}`), false);
})));
check("[spelling] a definition and a use of one colour on one line: only the use; two files with one spelling are named together",
  used({ "a.css": ":root { --brand-600: #f00 } .x { color: #f00; fill: rgb(255 0 0) }", "b.css": ".y { color: #f00 }" }).join() === "#f00 in a.css+b.css,rgb(255 0 0) in a.css");
check("[spelling] a file in allowedLiterals has no uses, in any spelling", used({ "gen.css": RED.map((s) => `.x { color: ${s} }`).join("\n") }, ["gen.css"]).length === 0);
check("[spelling] a function written over several lines is a use, named on one line; its definition is not one",
  used({ "a.css": ".x {\n  color: rgb(\n    255,\n    0,\n    0\n  );\n}" }).join() === "rgb( 255, 0, 0 ) in a.css" && used({ "a.css": ":root {\n  --brand-600: rgb(\n    255 0 0\n  );\n}" }).length === 0);
check("[names] a call to a longer name is no use, for every colour function",
  used({ "theme.css": "--brand-600: hsl(0 100% 50%);", "a.scss": "a { color: custom-hsl(0 100% 50%); b: custom-rgb(255, 0, 0); c: toRgb(255, 0, 0); d: x-oklch(0.628 0.2577 29.23); e: background-color(srgb 1 0 0) }" }).length === 0);
check("[tailwind] `_` is a space inside an arbitrary value: in every colour function, after `#hex`, before the function, in [property:…]", ["bg-[rgb(255_0_0)]", "bg-[rgb(255_0_0_/_100%)]", "hover:bg-[hsl(0_100%_50%)]", "bg-[hsl(0,_100%,_50%)]",
  "bg-[oklch(0.628_0.2577_29.23deg)]", "bg-[oklab(0.628_0.2249_0.1258)]", "bg-[color(srgb_1_0_0)]", "bg-[color:rgb(255_0_0)]", "shadow-[0_1px_2px_rgb(255_0_0)]", "shadow-[0_1px_2px_rgb(255,0,0)]", "bg-[linear-gradient(#ff0000_0%,white_100%)]",
  "bg-[linear-gradient(90deg,white_0%,rgb(255_0_0)_100%)]", "[background:0_0_rgb(255_0_0)]", "md:[background:0_0_rgb(255_0_0)]", "grid-cols-[[a]_1fr] bg-[rgb(255_0_0)]"].every((cls) => {
  const u = used({ "Card.tsx": `<i className="${cls}" />` });
  return u.length === 1 || (console.error(`  ${cls}: ${u.join()}`), false);
}));
check("[tailwind] …and the spelling reported is the one in the code", used({ "Card.tsx": "className='bg-[rgb(255_0_0)]'" }).join() === "rgb(255_0_0) in Card.tsx");
check("[tailwind] anywhere else `_` is part of a name: my_rgb(…), #fade_in, rgb_255_0_0, an index, a numeric separator",
  colorHits("my_rgb(255, 0, 0) to_hsl(0 100% 50%) href='#fade_in' '#ff0000_section' '[href=\"#f00_item\"]' rgb_255_0_0 x[my_rgb(255,0,0)] [my_rgb(255,0,0)] rgb(255_0_0) bg-[#x]-my_rgb(255,0,0) x-[ my_rgb(255,0,0)").length === 0);
check("[tailwind] a class in an attribute of its own is one too", used({ "Card.vue": '<i shadow="[0_1px_2px_rgb(255,0,0)]" />' }).length === 1);
check("[names] a colour after a string's \\n is one", colorHits(String.raw`'a:\nrgb(255,0,0)'`).length === 1);
check("[supports] a colour in a feature query is no use; one in its block, or beside it, is", (() => {
  const no = ["@supports (color: oklch(0.628 0.2577 29.23)) { a { b: c } }", "@supports (color: color(srgb 1 0 0)) and (color: #f00) {}", "CSS.supports('color','rgb(255 0 0)')", "CSS.supports('(color: rgb(255 0 0)) and (color: #f00)')", "supports-[color:oklch(0.628_0.2577_29.23)]:flex"];
  return no.every((s) => colorHits(s).length === 0) && colorHits("@supports (color: x)\n  .a\n    color: #f00\n    width: #{$w}").length === 1 && colorHits("const q = '@supports (display: grid)'\nconst a = '#f00'\nexport const f = () => {}").length === 1 && colorHits("@supports not ((color: #f00) or\n  (color: rgb(255 0 0))) { }").length === 0 && colorHits("@supports (color: oklch(0 0 0)) { a { color: #f00 } }").length === 1
    && colorHits("CSS.supports('color', 'oklch(0 0 0)') ? 'rgb(255 0 0)' : x").length === 1 && colorHits("supports-[color:oklch(0_0_0)]:bg-[rgb(255_0_0)]").length === 1;
})());
// A comment is scanned as blanks of its own length (#420).
const NOTE = (n: number): string => `/* ${"why ".repeat(n)}*/`;
const scannedHits = (rel: string, text: string): string[] => colorHits(scanText(rel, text)).map((h) => h.literal);
check("[supports] a comment of any length in the condition does not end it: between its terms, before the first, inside a term", [5, 30, 400].every((n) => [
  `@supports (color: red) ${NOTE(n)} and (color: #ff0000) { a { b: c } }`, `@supports (color: red) and ${NOTE(n)} (color: #ff0000) { a { b: c } }`, `@supports ${NOTE(n)} not ${NOTE(n)} (color: #ff0000) { a { b: c } }`,
  `@supports (color: ${NOTE(n)} #ff0000) and (color: rgb(255 0 0)) { a { b: c } }`, `CSS.supports('color', ${NOTE(n)} '#ff0000')`].every((s) => scannedHits("a.scss", s).length === 0 || (console.error(`  ${n}: ${s.replace(/(why )+/g, "why ")}`), false))));
check("[supports] …and a colour after the condition is still a use, whatever comment stands before it", [5, 30, 400].every((n) => [
  `@supports (color: red) ${NOTE(n)} { a { color: #ff0000 } }`, `@supports (color: red) { ${NOTE(n)} a { color: #ff0000 } }`, `@supports (color: ${NOTE(n)} red) { a { color: #ff0000 } }`, `@supports (color: red)\n  ${NOTE(n)}\n  .a\n    color: #ff0000`,
  `CSS.supports('color', ${NOTE(n)} 'red') ? '#ff0000' : x`].every((s) => scannedHits("a.scss", s).join() === "#ff0000" || (console.error(`  ${n}: ${s.replace(/(why )+/g, "why ")}`), false))));
check("[supports] …nor a call in the block, with no and/or before it", [5, 30, 400].every((n) => scannedHits("a.styl", `@supports (display: grid)\n  // ${"why ".repeat(n)}\n  btn(#ff0000)`).length === 1));
check("[supports] …nor one past a { when a string's ( leaves the bracket open", colorHits(`@supports (content: "(") {${" ".repeat(520)}a { color: #ff0000 } b { content: ")" } }`).length === 1);
check("[supports] a bracket that never closes hides no more than the 500 characters after it", colorHits(`@supports (display: grid\n${" ".repeat(520)}a { color: #ff0000 }`).length === 1);
check("[mask] a bit mask or a factor is no colour; a colour behind || or && is", colorHits("(a & 0xffffff)>>>0; 0xffffff & a; Math.random()*0xffffff; x and 0xffffffff;").length === 0
  && colorHits("c || 0xff0000; on && 0xff0000; Color(0xFFFF0000); color: 0xff0000; c.a | 0xff0000; 0xFF000000 or 0xFF0000; c = 0xff0000\n *g(){}").length === 8);
check("[fragment] url(#id) is no colour", colorHits("fill='url(#fade)' [mask:url(#fade_mask)] url('#add')").length === 0);
check("[defs] a definition is one with a quoted key, as a Sass or Less variable, in a style attribute, in a Tailwind class, on the line below its name, inside light-dark()", ([
  ["tailwind.config.js", "colors: {\n  'brand-600': '#FF0000',\n  \"brand-600\": \"rgb(255 0 0)\" }"], ["a.scss", "$brand-600: #FF0000;"], ["a.less", "@brand-600: rgb(255, 0, 0);"], ["Card.tsx", "style={{ '--brand-600': 'rgb(255 0 0)' }}"],
  ["a.html", '<i style="--brand-600: rgb(255 0 0)">'], ["Card.tsx", 'className="[--brand-600:rgb(255_0_0)]"'], ["a.css", ":root {\n  --brand-600:\n    oklch(0.628 0.2577 29.23);\n}"], ["a.ts", "const brand600 =\n  '#ff0000';"],
  ["a.css", "--brand-600: light-dark(#ff0000, rgb(255 0 0));"], ["a.css", "--brand-600: light-dark(rgb(255 0 0), rgb(255 0 0));"], ["Card.tsx", "style={{ color: 'white', '--brand-600': '#ff0000' }}"]] as Array<[string, string]>).every(([rel, text]) => used({ [rel]: text }).length === 0 || (console.error(`  ${rel}: ${text}`), false)));
check("[defs] …and what only looks like one is still a use", ([
  ["Card.tsx", "style={{ '--other': 'rgb(255 0 0)' }}"], ["Card.tsx", "style={{ 'color': '#ff0000' }}"], ["a.scss", "$other: #ff0000;"], ["a.css", ".x {\n  color:\n    #ff0000;\n}"], ["Card.tsx", "f({ 'brand-600': x, color: '#ff0000' })"],
  ["a.css", ":root { --brand-600: x; } .y { color: light-dark(#ff0000, white) }"], ["Card.tsx", 'className="[--other:#ff0000]"'], ["a.scss", ".brand-600 { color: #ff0000 }"],
  // the value ends with its own quote or bracket
  ["Card.tsx", 'className="[--brand-600:blue] bg-[#ff0000]"'], ["a.html", '<i style="--brand-600: blue" fill="#ff0000">'], ["Card.tsx", "cn('brand-600:bg-[#ff0000]')"], ["Card.tsx", "  'brand-600': 'bg-[#ff0000]'"],
  ["a.css", "--brand-600: light-dark(white, black), #ff0000"], ["a.scss", "@include btn($brand-600: #ff0000)"], ["a.scss", ".x {\n  $brand-600: #ff0000;\n}"],
  // a ternary, a case, a style object on one line
  ["Card.tsx", "color={on ? brand600 : '#ff0000'}"], ["Card.tsx", "return on ? 'brand-600' : '#ff0000'"], ["Card.tsx", "const c = on\n  ? brand600 :\n  '#ff0000'"], ["Card.tsx", "const c = on ?\n  'brand-600' : '#ff0000'"], ["Card.tsx", "const c = on ?\n  brand600 :\n  '#ff0000'"], ["Card.tsx", "case 'brand-600': return '#ff0000'"],
  ["Card.tsx", "<div style={{ brand600: '#ff0000' }} />"], ["Card.tsx", "const styles = { card: { brand600: '#ff0000' } }"], ["Card.tsx", "<div style={{ 'brand-600': '#ff0000' }} />"]] as Array<[string, string]>).every(([rel, text]) => used({ [rel]: text }).length === 1 || (console.error(`  ${rel}: ${text}`), false)));
// A Sass or Less variable with no indentation (#420): `used` reads the text as scanText leaves it, as the hook does.
const usedInStyles = (rel: string, text: string): number => used({ [rel]: scanText(rel, text) }).length;
check("[defs] an argument or a parameter with no indentation is a use: the variable is inside an open (", ([
  ["a.scss", ".x {\n@include btn(\n$brand-600: #ff0000\n);\n}"], ["a.scss", "@include btn(\n$size: 1px,\n$brand-600: rgb(255 0 0)\n);"], ["a.scss", "@include btn(\n$brand-600:\n#ff0000\n);"], ["a.scss", "@include btn(\n$a: f(1),\n$brand-600: darken(#ff0000, 1%)\n);"],
  ["a.scss", "@mixin btn(\n$brand-600: #ff0000\n) { a: b }"], ["a.scss", "@include btn( // note )\n$brand-600: #ff0000\n);"], ["a.less", ".x {\n.btn(\n@brand-600: #ff0000\n);\n}"], ["a.sass", "+btn(\n$brand-600: #ff0000\n)"]] as Array<[string, string]>)
  .every(([rel, text]) => usedInStyles(rel, text) === 1 || (console.error(`  ${rel}: ${text}`), false)));
check("[defs] …and a top-level variable stays a definition: its value in a call, after a closed (, after a ( whose ) a // took, in a block, in @use … with (", ([
  ["a.scss", "$brand-600: darken(#ff0000, 1%);"], ["a.scss", "$brand-600: rgb(\n255 0 0\n);"], ["a.scss", "@include btn(\n$size: 1px\n);\n$brand-600: #ff0000;"], ["a.scss", "@mixin btn($a: ')') { b: c }\n$brand-600: #ff0000;"],
  ["a.scss", "@import url(//example.com/a.css);\n$brand-600: #ff0000;\n.x { a: f(1) }"], ["a.scss", "@if $x {\na: url(//example.com/a.png);\n$brand-600: #ff0000 !global;\n}"], ["a.scss", "// see (\n/* ( */\n$brand-600: #ff0000;"],
  ["a.less", ".btn(@a) { b: @a }\n@brand-600: #ff0000;"], ["a.scss", '@use "theme" with (\n$brand-600: #ff0000\n);'], ["a.scss", '@use "theme"\n  with (\n$brand-600: #ff0000\n);'], ["a.scss", '@forward "theme" with (\n$size: 1px,\n$brand-600: #ff0000 !default\n);']] as Array<[string, string]>)
  .every(([rel, text]) => usedInStyles(rel, text) === 0 || (console.error(`  ${rel}: ${text}`), false)));
check("[placeholders] var(), a template placeholder or calc() inside any colour function is no literal", colorHits(["rgb", "hsl", "oklch", "oklab"].flatMap((f) =>
  [`${f}(var(--x))`, `${f}(var(--a) 0 0)`, `${f}(\${r} 0 0)`, `bg-[${f}(var(--a)_0_0)]`, `bg-[${f}(\${r}_0_0)]`, `${f}(calc(1 + 2) 0 0)`, `${f}(from red a b c)`]).concat("color(srgb var(--r) 0 0)", "color(display-p3 1 0 0)", "Color(red: 1, green: 0, blue: 0)", "color(primary)").join(" ")).length === 0);
check("[entity] an HTML character (&#8217;) is not a hex colour", colorHits("it&#8217;s &#169;").length === 0);
check("[oklch] the hue takes any angle unit and none, never a percentage or another unit; oklab() takes no angle", hexes([
  ["oklch(0.6 0.2 29)", "#de3d30"], ["oklch(0.6 0.2 29deg)", "#de3d30"], ["oklch(0.6 0.2 32.2222grad)", "#de3d30"], ["oklch(0.6 0.2 0.506145rad)", "#de3d30"], ["oklch(60% 50% 0.0805556turn / 50%)", "#de3d3080"], ["oklch(0.6 0.2 -331deg)", "#de3d30"],
  ["oklch(0.5 0 none)", "#636363"], ["oklch(0.6 0.2 50%)", null], ["oklch(0.6 0.2 29px)", null], ["oklch(0.6 0.2 29 deg)", null], ["oklch(0.6deg 0.2 29)", null], ["oklab(0.6 0.1 0.1deg)", null]]));
check("[oklch] a negative chroma is 0 and a lightness past 1 is 1, before the conversion", hexes([["oklch(.5 -.1 30)", "#636363"], ["oklch(1.5 0.1 30)", hexOfCss("oklch(1 0.1 30)")]]));
check("[hsl] a token's own definition line in hsl() is not a use; the same hsl() in a component is", (() => {
  const theme = { rel: "theme.css", text: ":root {\n  --brand-600: hsl(0 100% 50%);\n}" };
  const def = literalUses([theme], "hsl(0 100% 50%)", ["brand-600"]);
  const use = literalUses([theme, { rel: "Card.tsx", text: "style={{ color: 'hsl(0 100% 50%)' }}" }], "hsl(0 100% 50%)", ["brand-600"]);
  return def.found && !def.usedIn.length && use.usedIn.join() === "Card.tsx";
})());
check("arbitraryPx reads [Npx] and [Nrem] as px", (() => { const d = arbitraryPx("gap-[14px] p-[1.5rem]"); return d.has(14) && d.has(24); })());
// Keyed on the number alone, every `rounded-[20px]` was reported as the 20px a
// fontSize token resolves to — and applying the suggestion ("use text-body-1") would have put a
// font-size utility on a border-radius, which the gate would then have passed.
check("[kind] an arbitrary value remembers which utility it was on", (() => {
  const d = arbitraryPx("rounded-[20px] text-[20px]");
  const u = (d.get(20) || []).map((e) => e.utility).sort();
  return u.length === 2 && u[0] === "rounded" && u[1] === "text";
})());
check("[kind] a utility's kind gates which token kind its number can be; an unknown utility or kind keeps the check",
  kindsCompatible("rounded", "radius") && !kindsCompatible("rounded", "fontSize") && kindsCompatible("gap-x", "spacing") && kindsCompatible(null, "fontSize") && kindsCompatible("blob", "radius") && kindsCompatible("text", ""));

console.log("the text that is code:");
check("scanText drops //, /* */, JSX {/* */} and <!-- --> comments but keeps code", (() => {
  const t = scanText("a.tsx", "// #111111\nconst a = 1; /* #222222 */\n<div>{/* #333333 */}</div>\nconst b = '#444444';");
  const h = scanText("a.vue", "<!-- #555555 -->\n<p style=\"color:#666666\"></p>");
  return !/#111111|#222222|#333333/.test(t) && /#444444/.test(t) && !/#555555/.test(h) && /#666666/.test(h);
})());
check("a prose string (provenance note) is skipped; a style string is not", (() => {
  const t = scanText("a.tsx", "const note = \"bound to Neutrals/Neutral 0, which is #121319 in Dark\";\nconst c = \"#121319\";\nconst b = '1px solid #121319';\nconst k = 'flex items center bg-[#121319]';");
  return (t.match(/#121319/g) || []).length === 3 && !/Neutral 0, which/.test(t);
})());
check("`https://` in code is not mistaken for a comment", /#777777/.test(scanText("a.ts", "fetch(`https://x.test/a`); const c = '#777777';")));
check("isSourceFile: .tsx/.css/.swift/.kt are code; .svg/.json/.md/.png are not",
  ["a.tsx", "a.css", "A.swift", "A.kt", "a.dart"].every(isSourceFile) && !["a.svg", "tokens.json", "README.md", "x.png"].some(isSourceFile));
check("codeOf keeps only the source files, as their scanText", (() => {
  const c = codeOf([{ rel: "a.tsx", text: "// #111111\nconst b = '#222222';" }, { rel: "x.svg", text: "<path stroke=\"#333333\"/>" }]);
  return c.length === 1 && c[0]?.rel === "a.tsx" && !/#111111/.test(c[0]?.text ?? "") && /#222222/.test(c[0]?.text ?? "");
})());

console.log("definition lines (literalUses):");
check("[defs] a literal only on its token's definition line is found and used nowhere", (() => {
  const u = literalUses([{ rel: "theme.css", text: ":root {\n  --brand-600: #5B5FC7;\n}" }], "#5B5FC7", ["brand-600"]);
  return u.found && !u.usedIn.length;
})());
check("[defs] the same literal in a component is a use, named by its file", (() => {
  const u = literalUses([{ rel: "theme.css", text: "--brand-600: #5B5FC7;" }, { rel: "Card.tsx", text: "style={{ color: '#5B5FC7' }}" }], "#5B5FC7", ["brand-600"]);
  return u.found && u.usedIn.join() === "Card.tsx";
})());
check("[defs] in a stylesheet only a custom property declares a token; a plain property is a use", (() => {
  const u = literalUses([{ rel: "a.css", text: ".x { border-color: #e5e5e5 }" }], "#e5e5e5", ["border", "input"]);
  return u.usedIn.join() === "a.css";
})());
check("[defs] two tokens sharing one value, both defined on ONE line → neither is a use of the other", (() => {
  const u = literalUses([{ rel: "t.css", text: ":root { --color-surface: #1d1d1f; --color-canvas: #1d1d1f; }" }], "#1d1d1f", ["surface", "canvas"]);
  return u.found && !u.usedIn.length && literalUses([{ rel: "t.css", text: ":root { --color-surface: #1d1d1f; --color-canvas: #1d1d1f; }" }], "#1d1d1f", ["surface"]).usedIn.join() === "t.css";
})());
check("[defs] an exempt file (allowedLiterals {file}) is found but never a use", (() => {
  const u = literalUses([{ rel: "gen.css", text: ".x{background:#5B5FC7}" }], "#5B5FC7", ["brand-600"], ["gen.css"]);
  return u.found && !u.usedIn.length;
})());
check("[defs] a literal nowhere in the code is not found", (() => { const u = literalUses([{ rel: "a.tsx", text: "x" }], "#5B5FC7", ["brand-600"]); return !u.found && !u.usedIn.length; })());
check("declaredCustomProps: every --x: in the files, lower-cased, comments stripped", (() => {
  const d = declaredCustomProps([{ rel: "a.css", text: "/* --gone: 1 */ :root { --Color-Brand: #fff; --gap:4px }" }]);
  return d.has("--color-brand") && d.has("--gap") && !d.has("--gone");
})());

console.log("imports and the project graph:");
check("importsOf reads ES/CJS/dynamic/CSS imports",
  importsOf("import { A } from '../A';\nimport type { B } from \"@/B\";\nexport { C } from './C';\nconst d = require('d');\nimport('./e');\n@import url('f.css');").join(",") === "../A,@/B,./C,d,./e,f.css");
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-scan-"));
  const put = (rel: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  put("src/App.tsx", "import { Page } from './Page';\nimport { Shell } from './Shell';");
  put("src/Page.tsx", "import { A } from './screens/A';\nimport { B } from './screens/B';");
  put("src/Shell.tsx", "import { Sidebar } from './Sidebar';");
  put("src/Sidebar.tsx", "export const Sidebar = 1;");
  put("src/screens/A.tsx", "import { Row } from '../Row';");
  put("src/screens/B.tsx", "import { Only } from '../OnlyB';");
  put("src/Row.tsx", "x"); put("src/OnlyB.tsx", "x");
  // two plans: A's and B's own files, both listing the shared app shell
  const g = projectGraph(root, [["src/screens/A.tsx", "src/App.tsx", "src/Page.tsx", "src/Shell.tsx"], ["src/screens/B.tsx", "src/App.tsx", "src/Page.tsx", "src/Shell.tsx"]], ["src/Sidebar.tsx", "src/Row.tsx", "src/OnlyB.tsx"]);
  const reach = new Set(g.reachable(["src/screens/A.tsx"]).map((f) => f.rel));
  check("[graph] listCount counts the lists naming each file", g.listCount.get("src/App.tsx") === 2 && g.listCount.get("src/screens/A.tsx") === 1 && !g.listCount.has("src/Row.tsx"));
  check("[graph] a screen reaches its imports, its ancestors and what a shared ancestor imports…",
    ["src/screens/A.tsx", "src/Row.tsx", "src/Page.tsx", "src/App.tsx", "src/Shell.tsx"].every((r) => reach.has(r)));
  check("[graph] …but not another screen's own file (listed by one plan only)", !reach.has("src/screens/B.tsx") && !reach.has("src/OnlyB.tsx"));
  check("[graph] cached() answers with the bytes it read until the run rewrites the file", (() => {
    const had = g.cached("src/Row.tsx")?.toString("utf8") === "x";
    g.rewrote(path.join(root, "src/Row.tsx"));
    return had && g.cached("src/Row.tsx") === undefined;
  })());
  check("[graph] scan() finds the project's .css files and a tailwind.config", (() => {
    put("styles/app.css", ":root { --x: 1px }"); put("tailwind.config.ts", "export default {}");
    const s = projectGraph(root, []).scan();
    return s.tailwindConfig && s.css.some((f) => f.rel === "styles/app.css");
  })());
  fs.rmSync(root, { recursive: true, force: true });
}

// #291: only Design Twin's own design/ is left out of the walk, and every stylesheet language is read
{
  const scanOf = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-scan-"));
    try {
      for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); }
      const s = projectGraph(root, []).scan();
      return { rels: s.css.map((f) => f.rel).sort().join(), tailwindConfig: s.tailwindConfig };
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  };
  check("[scan] a source folder named design is read, at any depth, also with pages/, assets/ or export/ of its own", scanOf({
    "src/design/a.css": "", "packages/ui/design/theme/b.css": "", "src/design/pages/c.css": "", "src/design/assets/d.svg": "", "src/design/export/e.css": "", "src/design/plan": "a file" }).rels
    === "packages/ui/design/theme/b.css,src/design/a.css,src/design/export/e.css,src/design/pages/c.css");
  check("[scan] the project's own design/ is left out whole, with or without an export in it",
    scanOf({ "design/tokens.css": "", "design/export/tokens.css": "", "design/tailwind.config.js": "", "app.css": "" }).rels === "app.css" && !scanOf({ "design/tailwind.config.js": "" }).tailwindConfig);
  for (const mark of ["target.json", "codeconnect.local.json", "plan/home.json", "export/pages/index.json", "export/design-system/tokens.json", "export/design-system.json", "export/variables.json", "export/libraries/kit-1a2b3c4d/pages/index.json", "pages/index.json", "design-system/tokens.json"])
    check(`[scan] the design/ of another project below the root is left out (${mark})`, scanOf({ [`apps/web/design/${mark}`]: "{}", "apps/web/design/export/tokens.css": "", "apps/web/design/tokens.css": "", "apps/web/src/design/a.css": "" }).rels === "apps/web/src/design/a.css");
  check("[scan] Sass, Less and Stylus files are read; node_modules and build output are not, also inside a folder named design", scanOf({
    "a.scss": "", "b.sass": "", "c.less": "", "d.styl": "", "e.ts": "", "bin/less": "", "src/design/node_modules/x/f.scss": "", "src/design/dist/g.css": "", "node_modules/design/h.css": "", "build/i.scss": "" }).rels === "a.scss,b.sass,c.less,d.styl");
  check("[scan] a tailwind.config in a source folder named design is found", scanOf({ "src/design/tailwind.config.js": "" }).tailwindConfig);
  const declares = (rel: string, text: string): string => [...declaredCustomProps([{ rel, text }])].join();
  check("[scan] a preprocessor's own variable or a selector is no declaration of a custom property", [
    ["a.scss", "$--color-x: red;"], ["a.less", "@--color-x: red;"], ["a.scss", ".btn { &--color-x:hover { a: b } }"], ["a.scss", ".btn--color-x:hover { a: b }"],
    ["a.scss", "#{$b}--color-x:hover { a: b }"], ["a.less", ".@{b}--color-x:hover { a: b }"], ["a.scss", "// --color-x: red"]].every(([rel, text]) => declares(rel ?? "", text ?? "") === ""));
  check("[scan] in Sass, Less and Stylus a // in an unquoted url() ends no line: what follows it is read, a real comment is not", ["scss", "sass", "less", "styl"].every((ext) =>
    declares("a." + ext, ":root { background: url(//host/x.png); --color-x: red; } // --color-y: red") === "--color-x"
      && declares("a." + ext, ":root { background: url( http://host//x.png ) url(//h/#{$a + 1}.png); --color-x: red; }") === "--color-x"
      && declares("a." + ext, ".a { b: url(a // --color-y: red;\n) }") === "" && declares("a." + ext, "// url(//host/x); --color-y: red") === "")
    && !scanText("a.scss", "a: url(//host/x#abc); // #fff").includes("#"));
  check("[scan] a name in a string of a Sass, Less or Stylus file is no declaration", ["scss", "less", "styl"].every((ext) => declares("a." + ext, ".a { content: \"--color-x: red\"; }") === ""));
  check("[scan] …and a real one is, wherever it stands", [
    ["a.scss", ":root { --color-x: #{$x}; }"], ["a.scss", ":root{a{b:c}--color-x:red}"], ["a.scss", "@layer a{:root{--color-x:red}}"], ["a.less", ":root { --color-x: @x }"], ["a.sass", ":root\n  --color-x: red"], ["a.styl", ":root\n  --color-x: red"]]
    .every(([rel, text]) => declares(rel ?? "", text ?? "") === "--color-x"));
}

report();

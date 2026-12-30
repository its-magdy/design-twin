// seedTokens from a CSS file of custom properties (#240): bridge/src/css-tokens.ts reads the file, token-seed.ts
// seedFromCss builds the create tables with the same checks as a DTCG file, seed-file.ts reads it from disk with the
// same file rules. A round trip through design-to-code's own toCSS and toTailwind. The tool end to end is
// test/write-seed.test.ts.
//   bun test/css-seed.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { tokens } from "./fixtures.ts";
import { toCSS, toTailwind } from "../design-to-code/tokens.ts";
import { checkCreateVariables } from "../bridge/src/create-spec.ts";
import { cssColor, cssDeclarations, cssTokenValue, MAX_CSS_DEPTH } from "../bridge/src/css-tokens.ts";
import { MAX_CSS_MODES, MAX_SEED_BYTES, MAX_SEED_TOKENS, seedBytes, seedFromCss, seedFromDtcg, type SeedOutcome, type SeedResult, type SeedRow, type SeedVariablesOp } from "../bridge/src/token-seed.ts";
import { CSS_MODES_NOTE } from "../bridge/src/project-layout.ts";
import { loadSeedTokens } from "../bridge/src/seed-file.ts";
import { MAX_SPEC_FILE_BYTES } from "../bridge/src/spec-file.ts";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const res = (o: SeedOutcome): SeedResult => ("error" in o ? { ops: [], unmapped: [{ token: "(error)", reason: o.error }], partly: [] } : o);
const tables = (o: SeedOutcome): SeedVariablesOp[] => res(o).ops.filter((x): x is SeedVariablesOp => x.op === "createVariables");
const rowOf = (o: SeedOutcome, name: string): SeedRow | undefined => tables(o).flatMap((t) => t.variables).find((r) => r[0] === name);
const reasonOf = (o: SeedOutcome, name: string): string => res(o).unmapped.find((u) => u.token === name)?.reason ?? "";
const partOf = (o: SeedOutcome, name: string): string => res(o).partly.filter((u) => u.token === name).map((u) => u.reason).join(" | ");
const errOf = (o: SeedOutcome): string => ("error" in o ? o.error : "");
const css = (text: string, collection?: string): SeedOutcome => seedFromCss(text, { collection, source: "tokens.css" });
/** Every table passes the create tables' own check; no name both seeded and unmapped; every `partly` name seeded. */
const clean = (o: SeedOutcome): boolean => {
  if ("error" in o) return false;
  const rows = tables(o).flatMap((t) => t.variables.map((r) => r[0]));
  const seeded = new Set(rows);
  return rows.length === seeded.size && tables(o).every((t) => checkCreateVariables(t).problems.length === 0)
    && o.unmapped.every((u) => !seeded.has(u.token)) && o.partly.every((u) => seeded.has(u.token));
};
const colOf = (v: string): string => { const c = cssColor(v); return c && "hex" in c ? c.hex : c && "bad" in c ? "bad: " + c.bad : "null"; };

// ---- values
{
  check("hex: #rgb, #rgba, #rrggbb, #rrggbbaa (an opaque alpha dropped), any case", same(["#abc", "#abcd", "#A1B2C3", "#a1b2c3ff", "#a1b2c380"].map(colOf), ["#aabbcc", "#aabbccdd", "#a1b2c3", "#a1b2c3", "#a1b2c380"]));
  check(`rgb() and rgba(): commas or spaces, numbers or percentages, / alpha or a legacy fourth (${["rgb(255 0 0)", "rgba(0, 0, 0, .5)", "rgb(100% 0% 0% / 50%)", "rgb(0 128 255 / 0.25)", "RGB(255,255,255)"].map(colOf).join(" ")})`,
    same(["rgb(255 0 0)", "rgba(0, 0, 0, .5)", "rgb(100% 0% 0% / 50%)", "rgb(0 128 255 / 0.25)", "RGB(255,255,255)"].map(colOf), ["#ff0000", "#00000080", "#ff000080", "#0080ff40", "#ffffff"]));
  check(`hsl(), hsla() and hwb(), with angle units (${["hsl(120 100% 50%)", "hsla(0deg, 100%, 50%, 0.5)", "hsl(0.5turn 100% 50%)", "hwb(0 0% 0%)", "hwb(0 50% 50%)"].map(colOf).join(" ")})`,
    same(["hsl(120 100% 50%)", "hsla(0deg, 100%, 50%, 0.5)", "hsl(0.5turn 100% 50%)", "hwb(0 0% 0%)", "hwb(0 50% 50%)"].map(colOf), ["#00ff00", "#ff000080", "#00ffff", "#ff0000", "#808080"]));
  check("hsl(): a channel halfway between two steps rounds up, as in a browser", same(["hsl(0 75% 40%)", "hsl(0 80% 50%)"].map(colOf), ["#b31a1a", "#e61a1a"]));
  check(`oklch() and oklab(), as Tailwind writes them (${["oklch(62.8% 0.2577 29.23)", "oklab(1 0 0)", "oklch(0 0 0)", "oklch(100% 0 0 / 50%)"].map(colOf).join(" ")})`,
    same(["oklch(62.8% 0.2577 29.23)", "oklab(1 0 0)", "oklch(0 0 0)", "oklch(100% 0 0 / 50%)"].map(colOf), ["#ff0000", "#ffffff", "#000000", "#ffffff80"]));
  const p3 = cssColor("oklch(0.7 0.4 150)");
  check("an oklch colour outside sRGB is clipped, and said", p3 !== null && "hex" in p3 && /outside sRGB; it was clipped/.test(p3.note ?? ""));
  // #393: so is a color(srgb …) one.
  const wide = css(":root { --hot: color(srgb 1.2 0 0); --neg: color(srgb 0 -20% 1 / 50%); --in: color(srgb 1 0.5 0) } .dark { --in: color(srgb 0 0 101%) }");
  check(`a color(srgb …) colour outside 0 to 1 is clipped, and said in partly, in a mode too (${partOf(wide, "hot")})`, clean(wide) && rowOf(wide, "hot")?.[2] === "#ff0000" && rowOf(wide, "neg")?.[2] === "#0000ff80"
    && ["hot", "neg", "in"].every((n) => /its color\(srgb …\) colour is outside sRGB; it was clipped/.test(partOf(wide, n))));
  const NEAR = ["color(srgb 1 0 0)", "color(srgb 100% 0% none)", "color(srgb 1.0000001 -1e-7 0)", "color(srgb 1.0019 -0.0019 0)", "color(srgb 1 0 0 / 1.5)"];
  check("…one in range, or a rounding error past it, has no note (an alpha past 1 is clamped, CSS's own rule)", NEAR.every((v) => { const c = cssColor(v); return c !== null && "hex" in c && c.hex === "#ff0000" && c.note === undefined; }));
  check("…nor has rgb(), whose channels CSS clamps; a channel that is no number is still no colour", same(cssColor("rgb(300 -5 0)"), { hex: "#ff0000" }) && ["color(srgb 2 x 0)", "color(srgb 1e999 0 0)"].every((v) => /not a colour/.test(colOf(v))));
  check("color(srgb …), named colours and transparent", same(["color(srgb 1 0 0)", "color(srgb 0 0 1 / 50%)", "rebeccapurple", "White", "transparent"].map(colOf), ["#ff0000", "#0000ff80", "#663399", "#ffffff", "#00000000"]));
  const badColors: Array<[string, RegExp]> = [
    ["lab(50% 40 59)", /lab\(\) colour \(a Figma variable holds sRGB/], ["color(display-p3 1 0 0)", /color\(display-p3 …\) colour/], ["color-mix(in srgb, red, blue)", /color-mix\(\) is worked out/],
    ["light-dark(#fff, #000)", /light-dark\(\) holds two modes/], ["currentColor", /currentColor is the text colour/], ["#ggg", /not a hex colour/], ["rgb(1 2)", /not a colour/], ["rgb(from red r g b)", /relative colour/],
  ];
  for (const [v, want] of badColors) check(`not a colour, with why: ${v} (${colOf(v)})`, want.test(colOf(v)));

  const val = (v: string): unknown => { const r = cssTokenValue(v); return "bad" in r ? "bad" : "alias" in r ? { alias: r.alias } : [r.type, r.value]; };
  check("px, rem and em are dimensions; a bare number a number; a negative and a 0", same(["12px", "1.5rem", "2em", "-4px", "0", "1.5", "600"].map(val),
    [["dimension", { value: 12, unit: "px" }], ["dimension", { value: 1.5, unit: "rem" }], ["dimension", { value: 2, unit: "em" }], ["dimension", { value: -4, unit: "px" }], ["number", 0], ["number", 1.5], ["number", 600]]));
  check("a quoted string, words, a font stack (its first family), an escaped quote", same(['"Inter"', "Inter", "Open Sans", "'Fira Code', ui-monospace, monospace", '"a \\"b\\""', "bold"].map(val),
    [["string", "Inter"], ["string", "Inter"], ["string", "Open Sans"], ["string", "Fira Code"], ["string", 'a "b"'], ["string", "bold"]]));
  const stack = cssTokenValue('"Inter", system-ui, sans-serif');
  check("a font stack says its other families are not seeded", "note" in stack && /a list of 3 \(a font stack\): only its first, 'Inter', is seeded/.test(stack.note ?? ""));
  check("var(--x) is an alias; a fallback is noted, not seeded; an escaped name read", same([val("var(--brand)"), val("var( --brand-600 )"), val("var(--color\\/bg)")], [{ alias: "brand" }, { alias: "brand-600" }, { alias: "color/bg" }])
    && /fallback \(#fff\) is not seeded/.test((() => { const r = cssTokenValue("var(--brand, #fff)"); return "note" in r ? r.note ?? "" : ""; })()));
  const badValues: Array<[string, RegExp]> = [
    ["calc(var(--a) * 2)", /mixes var\(\) with more/], ["calc(4px * 2)", /a calc\(\) value is worked out/], ["50%", /a dimension in '%'/], ["10vh", /a dimension in 'vh'/],
    ["200ms", /a duration has no Figma variable/], ["0 1px 2px rgba(0,0,0,.1)", /several parts/], ["1px solid red", /several parts/], ["inherit", /CSS-wide keyword/],
    ["", /an empty value/], ["linear-gradient(red, blue)", /linear-gradient\(\) value is worked out/], ["1px, 2px", /a list of several values/],
  ];
  for (const [v, want] of badValues) { const r = cssTokenValue(v); check(`not a value, with why: '${v}' (${"bad" in r ? r.bad : "read"})`, "bad" in r && want.test(r.bad)); }
}

// ---- where a value is declared
{
  const d = cssDeclarations(`
    /* a comment with { braces } and --not-a-token: 1 */
    @import "tailwindcss";
    @charset "utf-8";
    :root { --a: 1px; color: red; --b: "x;y}" !important; }
    @layer base { html { --c: #fff } }
    @theme inline { --d: 2px; }
    [data-theme="dark"], .dim { --a: 2px }
    :root[data-theme='hc'] { --a: 3px }
    html.sepia { --a: 4px }
    @media (prefers-color-scheme: dark) { :root { --e: 5px } .x { --f: 6px } }
    @media (min-width: 600px) { :root { --g: 7px } }
    @supports (display: grid) { :root { --h: 8px } }
    .button { --i: 9px; padding: var(--a) }
    [type="x"] { --n: 1px } .theme-x { --o: 1px } body.dark { --p: 1px }
    :root { &.nested { --j: 10px } }
    @font-face { font-family: X; src: url("x;}.woff") }
    @keyframes k { from { --k: 1 } }
    [data-density=compact i] { --l: 11px }
    :root, [data-theme="light"] { --m: 12px }
  `);
  const read = "read" in d ? d.read : null;
  const at = (name: string): unknown[] | undefined => read?.decls.filter((x) => x.name === name).map((x) => (x.target ? [x.target.root, x.target.modes.map((m) => m.axis + ":" + m.mode)] : "skipped: " + x.skipped));
  check("the file reads", read !== null);
  check(":root, html and @theme are the base; a non-custom property, a comment, @import and @charset pass by; !important dropped; a string keeps its ; and }",
    same(at("a")?.[0], [true, []]) && same(at("c"), [[true, []]]) && same(at("d"), [[true, []]]) && read?.decls.find((x) => x.name === "b")?.value === '"x;y}"' && !read.decls.some((x) => x.name === "not-a-token"));
  check("[data-theme=…], .dark, .dim on :root, :root[…] and html.… are modes of the theme", same(at("a"), [[true, []], [false, ["theme:dark"]], [false, ["theme:hc"]], [false, ["theme:sepia"]]]));
  check("a bare class other than .dark and .light, another element's class, and an attribute that is not data-: not read",
    /skipped: '\.theme-x'/.test(String(at("o"))) && /skipped: 'body\.dark'/.test(String(at("p"))) && /skipped: '\[type="x"\]'/.test(String(at("n"))));
  check("@media (prefers-color-scheme: dark) { :root } is the theme's dark; another selector in it is not read", same(at("e"), [[false, ["theme:dark"]]]) && /'\.x' inside @media \(prefers-color-scheme: dark\)/.test(String(at("f"))));
  check("another @media, @supports, another selector and a nested rule are not read, each said with where",
    /skipped: @media \(min-width: 600px\)/.test(String(at("g"))) && /skipped: @supports/.test(String(at("h"))) && /skipped: '\.button'/.test(String(at("i"))) && /skipped: a rule nested in a rule \('&\.nested'\)/.test(String(at("j"))));
  check("@font-face and @keyframes hold no tokens (a string with ; and } in a url passes by)", same(at("k"), []));
  check("another attribute is a set of modes of its own; the i flag is read", same(at("l"), [[false, ["data-density:compact"]]]));
  check("`:root, [data-theme=light]` names the theme's default mode", read?.rootNames.get("theme") === "light" && same(at("m"), [[true, ["theme:light"]]]));
  check("a declaration's line is kept", read?.decls.find((x) => x.name === "a")?.line === 5);

  const broken: Array<[string, RegExp]> = [
    [":root { --a: 1px;", /the '\{' at line 1 is never closed/], [":root { --a: 1px; } }", /the '\}' at line 1 closes no block/],
    [":root { --a: 1px; /* never closed }", /a comment that starts at line 1 is never closed/], [':root { --a: "x; }', /a string that starts at line 1 is never closed/],
    ["@layer a {".repeat(MAX_CSS_DEPTH + 1) + "}".repeat(MAX_CSS_DEPTH + 1), new RegExp("nested more than " + MAX_CSS_DEPTH + " deep")],
  ];
  for (const [text, want] of broken) { const r = cssDeclarations(text); check(`refused, with where: ${JSON.stringify(text.slice(0, 40))} (${"error" in r ? r.error : "read"})`, "error" in r && want.test(r.error)); }
  const r = css(":root { --a: 1px;");
  check("seedFromCss names the file in a refusal", /^tokens\.css cannot be read as CSS: the '\{' at line 1 is never closed/.test(errOf(r)));
}

// ---- collections and modes
{
  const one = css(":root { --space-sm: 8px; --brand: #4f46e5; --font: 'Inter'; --ratio: 1.5; }");
  check("a :root only: one collection with one mode, named Tokens; names kept as written without the --", clean(one) && tables(one).length === 1 && tables(one)[0]?.collection === "Tokens" && tables(one)[0]?.modes === undefined
    && same(tables(one)[0]?.variables, [["space-sm", "number", 8], ["brand", "color", "#4f46e5"], ["font", "string", "Inter"], ["ratio", "number", 1.5]]));
  check("`collection` names it", tables(css(":root { --a: 1px }", "Theme"))[0]?.collection === "Theme");

  const themed = css(`
    :root { --gray-0: #ffffff; --gray-900: #111111; --bg: var(--gray-0); --text: var(--gray-900); --radius: 4px; }
    [data-theme="dark"] { --bg: var(--gray-900); --text: var(--gray-0); }
  `);
  check(`light and dark: the base tokens in Tokens, the themed ones in 'Tokens (theme)', aliases across them (${JSON.stringify(res(themed))})`, clean(themed)
    && same(tables(themed).map((t) => [t.collection, t.modes ?? null, t.variables.map((r) => r[0])]), [["Tokens", null, ["gray-0", "gray-900", "radius"]], ["Tokens (theme)", ["Default", "dark"], ["bg", "text"]]])
    && same(rowOf(themed, "bg"), ["bg", "color", { aliasOf: "gray-0" }, { aliasOf: "gray-900" }]) && res(themed).unmapped.length === 0 && res(themed).partly.length === 0);

  const named = css(`:root, [data-theme="light"] { --bg: #fff; --fg: #000; --pad: 4px }  [data-theme="dark"] { --bg: #000; --fg: #fff }`, "Theme");
  check("`:root, [data-theme=light]` names the default mode light (the tables in the order the file first sets them)", same(tables(named).map((t) => [t.collection, t.modes ?? null]), [["Theme (theme)", ["light", "dark"]], ["Theme", null]])
    && same(rowOf(named, "fg"), ["fg", "color", "#000000", "#ffffff"]) && same(rowOf(named, "pad"), ["pad", "number", 4]));

  const onlyThemed = css(`:root { --bg: #fff } [data-theme="dark"] { --bg: #000 }`);
  check("every token themed: one collection, still named by its set of modes", same(tables(onlyThemed).map((t) => [t.collection, t.modes]), [["Tokens (theme)", ["Default", "dark"]]]));

  const inherit = css(`:root { --a: 1px; --b: 2px } [data-theme="dark"] { --a: 10px } [data-theme="hc"] { --b: 20px }`);
  check("a mode a token is not set in takes its base value, as the cascade does", same(tables(inherit).map((t) => t.modes), [["Default", "dark", "hc"]])
    && same(rowOf(inherit, "a"), ["a", "number", 1, 10, 1]) && same(rowOf(inherit, "b"), ["b", "number", 2, 2, 20]));

  const kinds = css(`:root { --a: #fff } .dark { --a: #000 } @media (prefers-color-scheme: dark) { :root { --a: #000 } } [data-theme="dim"] { --a: #333 }`);
  check("a class, prefers-color-scheme and data-theme are one set of modes; the same mode from two of them is one mode", same(tables(kinds).map((t) => t.modes), [["Default", "dark", "dim"]]) && same(rowOf(kinds, "a"), ["a", "color", "#ffffff", "#000000", "#333333"]) && partOf(kinds, "a") === "");

  const axes = css(`:root { --bg: #fff; --pad: 8px; --gap: 4px } [data-theme="dark"] { --bg: #000 } [data-density="compact"] { --pad: 4px; --gap: 2px }`);
  check(`another attribute: a collection of its own (${JSON.stringify(tables(axes).map((t) => [t.collection, t.modes ?? null]))})`, clean(axes)
    && same(tables(axes).map((t) => [t.collection, t.modes ?? null]), [["Tokens (theme)", ["Default", "dark"]], ["Tokens (density)", ["Default", "compact"]]]) && same(rowOf(axes, "gap"), ["gap", "number", 4, 2]));

  const twoAxes = css(`:root { --pad: 8px } [data-theme="dark"] { --pad: 6px } [data-density="compact"] { --pad: 4px }`);
  check(`a token two sets of modes change: seeded in the first, the other said (${partOf(twoAxes, "pad")})`, clean(twoAxes) && same(rowOf(twoAxes, "pad"), ["pad", "number", 8, 6])
    && /also set under \[data-density\] \('compact'\); a token has one set of modes, and its first, the theme selectors/.test(partOf(twoAxes, "pad")));

  const noRoot = css(`[data-theme="light"] { --bg: #fff; --fg: #000 } [data-theme="dark"] { --bg: #000 }`);
  check(`no :root: the first mode is the default; a token missing a mode is not seeded, with why (${reasonOf(noRoot, "fg")})`, same(tables(noRoot).map((t) => t.modes), [["light", "dark"]])
    && same(rowOf(noRoot, "bg"), ["bg", "color", "#ffffff", "#000000"]) && /no value in mode 'dark': it is not set in :root, only under the theme selectors .* \('light'\)/.test(reasonOf(noRoot, "fg")));

  const themeOnly = css(`:root { --a: #fff } [data-theme="dark"] { --a: #000; --b: #111 }`);
  check(`a token only a theme sets, with a :root for the rest: not seeded, with why (${reasonOf(themeOnly, "b")})`, rowOf(themeOnly, "a") !== undefined && /no value in mode 'Default'/.test(reasonOf(themeOnly, "b")));

  const defaultClash = css(`:root { --a: 1px } [data-theme="Default"] { --a: 2px }`);
  check(`a theme mode named Default, the base's name, is refused, saying how to fix it (${errOf(defaultClash)})`, /sets a mode named 'Default' under the theme selectors .* the name of the base \(:root\) mode: rename it, or name the base/.test(errOf(defaultClash)));
  check("named with :root, a mode may be called Default", same(tables(css(`:root, [data-theme="Default"] { --a: 1px } [data-theme="dark"] { --a: 2px }`))[0]?.modes, ["Default", "dark"]));

  const clash = css(`:root { --a: 1px; --b: 2px } [data-theme="x"] { --a: 2px } [data-x="x"] { --b: 3px }`);
  check("two sets of modes with the same modes: each named by its own", same(tables(clash).map((t) => t.collection), ["Tokens (theme)", "Tokens (x)"]));
  check("a file mode named Default added later is refused, not put in the base's place", /sets a mode named 'Default'/.test(errOf(css(":root { --x: 1 } .dark { --x: 2 } [data-theme=\"Default\"] { --x: 3 }"))));
  check(`a named default that changes a base-only token: the base is its value (${JSON.stringify(rowOf(css(":root, :root.light { --x: 1 } :root { --x: 2 }"), "x"))})`, same(rowOf(css(":root, :root.light { --x: 1 } :root { --x: 2 }"), "x"), ["x", "number", 1]));
  const remPx = css(":root, :root.light { --x: 1rem } :root { --x: 16px; --y: 0 } :root.dark { --y: 3 }");
  check("1rem and 16px seed the same: the token stays in the base", tables(remPx).find((t) => t.collection === "Tokens")?.variables.some((r) => r[0] === "x") === true);
  const order = css(":root, :root.light { --a: 1 } :root, [data-density=\"comfortable\"] { --b: 1 } :root, [data-density=\"comfortable\"], :root.light { --pad: 8 } :root { --a: 0; --b: 0; --pad: 6 } :root.dark { --a: 2 } [data-density=\"tight\"] { --b: 2 }");
  check(`a token lists the named defaults in another order: it follows the file's order (${JSON.stringify(tables(order).map((t) => [t.collection, t.variables.map((r) => r[0])]))})`, tables(order).find((t) => t.collection === "Tokens (theme)")?.variables.some((r) => r[0] === "pad") === true);
  const baseNote = css(":root, :root.light { --space: 8px }\n:root { --space: 12px }");
  check(`a base-only token's note names the declaration seeded (${partOf(baseNote, "space")})`, same(rowOf(baseNote, "space"), ["space", "number", 8]) && /picks \(line 1\)/.test(partOf(baseNote, "space")));
  check(`the Default clash hint names the set of modes that clashed (${errOf(css(":root { --a: 1 } [data-density=\"Default\"] { --a: 2 }"))})`, /\(:root, \[data-density="…"\]\)/.test(errOf(css(":root { --a: 1 } [data-density=\"Default\"] { --a: 2 }"))));
  const sameConv = css(":root, :root.light { --x: 1.0 } :root { --x: 1; --y: 0 } :root.dark { --y: 3 }");
  check(`the same value written two ways does not move a token (${JSON.stringify(tables(sameConv).map((t) => [t.collection, t.variables.map((r) => r[0])]))})`, tables(sameConv).find((t) => t.collection === "Tokens")?.variables.some((r) => r[0] === "x") === true);
  const twoNamed = css(":root, :root.light, :root[data-density=\"roomy\"] { --x: 1 } :root { --x: 2 } :root.dark { --y: 3 } :root[data-density=\"tight\"] { --y: 4 } :root { --y: 0 }");
  check(`a token two named defaults change: the first seeded, the other said (${partOf(twoNamed, "x")})`, /differs too; a token has one set of modes/.test(partOf(twoNamed, "x")));
  const onlyNamed = css(":root, :root.light { --x: 1 } :root { --x: 2; --y: 0 } :root.dark { --y: 3 }");
  check(`a token only the named default mode's specificity changes is in that set of modes (${JSON.stringify(res(onlyNamed))})`, same(rowOf(onlyNamed, "x"), ["x", "number", 1, 2]) && same(rowOf(onlyNamed, "y"), ["y", "number", 0, 3]));
  const before = css(":root { --prim: 1; --x: 2 } .dark { --x: 3 }"), after = css(":root { --prim: 1; --x: 2 } .dark { --x: 3 } :root.dim { --x: 4 }");
  check(`a mode added later: the same collections, the token in the same one (${JSON.stringify(tables(after).map((t) => [t.collection, t.modes ?? null]))})`,
    same(tables(before).map((t) => t.collection), tables(after).map((t) => t.collection)) && tables(after).find((t) => t.variables.some((r) => r[0] === "x"))?.collection === "Tokens (theme)");
  const scheme = css(":root { --a: 1 } @media (prefers-color-scheme: DARK) { :root { --a: 2 } } .dark { --a: 3 } @media (prefers-color-scheme: sepia) { :root { --a: 4 } }");
  check(`prefers-color-scheme in any case is one mode with the class; a value it never matches is not read (${JSON.stringify(tables(scheme).map((t) => t.modes))})`, same(tables(scheme)[0]?.modes, ["Default", "dark"]) && /prefers-color-scheme: sepia/.test(partOf(scheme, "a")));
  const namedSpec = css(":root, :root.light { --x: 1 } :root { --x: 2 } :root.dark { --x: 3 }");
  check(`a default mode named with :root keeps its selector's specificity there (${JSON.stringify(rowOf(namedSpec, "x"))})`, same(tables(namedSpec)[0]?.modes, ["light", "dark"]) && same(rowOf(namedSpec, "x"), ["x", "number", 1, 3]));
  const bare = css(":root { --x: 1 !important } .dark { --x: 2 }");
  check(`a bare .dark the base outranks on the root: the root's value, and where the class sits said (${partOf(bare, "x")})`, same(rowOf(bare, "x"), ["x", "number", 1, 1]) && /in mode 'dark': on the root element its base value \(line 1\) wins .* element inside the root/.test(partOf(bare, "x")));
  check(`a list with :root.dark and a bare .dark: still said (${partOf(css(":root { --x: 1 !important } :root.dark, .dark { --x: 3 }"), "x")})`, /in mode 'dark': on the root element/.test(partOf(css(":root { --x: 1 !important } :root.dark, .dark { --x: 3 }"), "x")));
  const bareLines = css(":root { --x: 1 !important }\n:root.dark { --x: 2 }\n.dark { --x: 3 }");
  check(`the note names the declaration a descendant with the class takes (${partOf(bareLines, "x")})`, /takes its own \(line 3\)/.test(partOf(bareLines, "x")));
  const grouped2 = css(":root { --bg: white !important }\n:root.dark, .dark { --bg: #333 }\n.dark { --bg: black }");
  check(`a grouped :root.dark, .dark: the descendant weighs the bare selector (${partOf(grouped2, "bg")})`, /takes its own \(line 3\)/.test(partOf(grouped2, "bg")));
  check("the same value written two ways is not said as a difference", partOf(css(":root { --x: 16px !important } .dark { --x: 1rem }"), "x") === "");
  check("on :root itself, the same is not said", partOf(css(":root { --x: 1 !important } :root.dark { --x: 2 }"), "x") === "");
  const nModes = (n: number): string => ":root { --a: 1 }" + Array.from({ length: n }, (_v, i) => "[data-theme=\"m" + i + "\"] { --a: 2 }").join("");
  check(`${MAX_CSS_MODES} modes are read; one more is refused (${errOf(css(nModes(MAX_CSS_MODES)))})`, tables(css(nModes(MAX_CSS_MODES - 1)))[0]?.modes?.length === MAX_CSS_MODES
    && new RegExp("gives the theme selectors .* " + (MAX_CSS_MODES + 1) + " modes \\(the default counted\\), and a Figma collection holds at most " + MAX_CSS_MODES).test(errOf(css(nModes(MAX_CSS_MODES)))));
}

// ---- aliases, duplicates and what is not seeded
{
  const a = css(`:root {
    --blue: #2563eb; --brand: var(--blue); --link: var(--brand); --pad: 4px; --pad-lg: var(--pad);
    --missing: var(--nowhere); --calc: calc(1px + 2px); --uses-calc: var(--calc);
    --self: var(--self); --x: var(--y); --y: var(--x);
    --mixed: var(--pad); --wrong: #fff;
    --fallback: var(--blue, #000);
    --bad\\.name: 1px; --to-bad: var(--bad\\.name);
    --weird: "{blue}";
  }
  [data-theme="dark"] { --wrong: 4px; --mixed: var(--blue) }`);
  check(`an alias chain is typed by where it ends (${JSON.stringify(res(a))})`, clean(a) && same(rowOf(a, "link"), ["link", "color", { aliasOf: "brand" }]) && same(rowOf(a, "pad-lg"), ["pad-lg", "number", { aliasOf: "pad" }]));
  check("an alias to no token: not seeded, with why", /its alias \{nowhere\} names no token here/.test(reasonOf(a, "missing")));
  check("an alias to a token that is not seeded: not seeded, with why", /names a token that is not seeded/.test(reasonOf(a, "uses-calc")) && /calc\(\) value/.test(reasonOf(a, "calc")));
  check(`an alias of itself and a loop: not seeded, said as such (${reasonOf(a, "self")}; ${reasonOf(a, "x")})`, reasonOf(a, "self") === "it aliases itself" && reasonOf(a, "x") === "its aliases loop: 'x' → 'y' → 'x'" && reasonOf(a, "y") === "its aliases loop: 'x' → 'y' → 'x'");
  check(`a mode of another type: not seeded (${reasonOf(a, "wrong")}; ${reasonOf(a, "mixed")})`, /its modes hold different kinds of value: 'Default' a color, 'dark' a dimension/.test(reasonOf(a, "wrong")) && /names a color token, and it is a number one/.test(reasonOf(a, "mixed")));
  check("a fallback: the alias seeded, the fallback said", same(rowOf(a, "fallback"), ["fallback", "color", { aliasOf: "blue" }]) && /fallback \(#000\) is not seeded/.test(partOf(a, "fallback")));
  check("a name with '.': not seeded, and an alias to it says why", /a name with '\.'/.test(reasonOf(a, "bad.name")) && /names '--bad\.name', which is not seeded/.test(reasonOf(a, "to-bad")));
  check("a string that would read as a {reference} is not seeded", /reads as a \{reference\}/.test(reasonOf(a, "weird")));

  const dup = css(`:root { --a: #000; --a: #fff; --b: 1px; --b: 1px } :root { --a: #eee }`);
  check(`a name set twice with different values: the last (the cascade's), and said (${partOf(dup, "a")})`, same(rowOf(dup, "a"), ["a", "color", "#eeeeee"]) && /set 3 times in :root with different values; the one the cascade picks \(line 1\) is seeded/.test(partOf(dup, "a"))
    && same(rowOf(dup, "b"), ["b", "number", 1]) && partOf(dup, "b") === "");
  // The cascade, not the place alone (review findings): !important, specificity (:root over html), layers, ties by order.
  const cascade = (text: string): unknown => rowOf(css(text + " :root { --ok: 1 }"), "x")?.slice(2);
  check("!important wins over a later declaration", same(cascade(":root { --x: #f00 !important; --x: #00f }"), ["#ff0000"]));
  check(":root (a pseudo-class) wins over a later html (an element)", same(cascade(":root { --x: #f00 } html { --x: #00f }"), ["#ff0000"]));
  check("an unlayered :root wins over a later layered one; a later layer over an earlier one; @layer a, b; ranks first",
    same(cascade(":root { --x: #f00 } @layer base { :root { --x: #00f } }"), ["#ff0000"]) && same(cascade("@layer a { :root { --x: #f00 } } @layer b { :root { --x: #00f } }"), ["#0000ff"])
    && same(cascade("@layer b, a; @layer a { :root { --x: #f00 } } @layer b { :root { --x: #00f } }"), ["#ff0000"]) && same(cascade("@theme { --x: #f00 } :root { --x: #00f }"), ["#0000ff"]));
  check("a layer's own declarations win over its sublayers' (reversed for !important); a sublayer sits where its parent does",
    same(cascade("@layer a { @layer child { :root { --x: #f00 } } :root { --x: #00f } }"), ["#0000ff"]) && same(cascade("@layer a { @layer child { :root { --x: #f00 !important } } :root { --x: #00f !important } }"), ["#ff0000"])
    && same(cascade("@layer a { :root { --x: #f00 } } @layer b { :root { --x: #00f } } @layer a.c { :root { --x: #0f0 } }"), ["#0000ff"]) && same(cascade("@layer/**/base { :root { --x: #f00 } } @layer base { :root { --x: #00f } }"), ["#0000ff"]));
  check("a layer first named under a condition that is not read takes no place; an escaped layer name is read; @/**/layer is not @layer",
    same(cascade("@media print { @layer a { :root { --x: #000 } } } @layer b { :root { --x: #00f } } @layer a { :root { --x: #f00 } }"), ["#ff0000"])
    && same(cascade("@layer \\61, b; @layer b { :root { --x: #00f } } @layer a { :root { --x: #f00 } }"), ["#0000ff"])
    && rowOf(css("@/**/layer base { :root { --x: 1 } } :root { --ok: 1 }"), "x") === undefined);
  const deepLayer = "@layer " + Array.from({ length: 3000 }, (_v, i) => "l" + i).join(".") + " { :root { --x: 1 } }";
  check(`a layer name nested past the depth bound is refused (${errOf(css(deepLayer))})`, /the layer at line 1 is nested more than 32 deep/.test(errOf(css(deepLayer))));
  check("a layer first named under @container takes its place; an escaped '.' is part of a layer's name, at any length",
    same(cascade("@container (min-width: 1px) { @layer a { :root { --x: #000 } } } @layer b { :root { --x: #00f } } @layer a { :root { --x: #f00 } }"), ["#0000ff"])
    && same(cascade("@layer a\\.b, c; @layer c { :root { --x: #00f } } @layer a\\2e b { :root { --x: #f00 } }"), ["#0000ff"])
    && rowOf(css("@layer a" + "\\.x".repeat(40) + " { :root { --x: 1 } }"), "x") !== undefined);
  check("@import … layer(base) names its layer where it stands", same(cascade("@import \"./base.css\" layer(base); @layer utilities { :root { --x: #000 } } @layer base { :root { --x: #fff } }"), ["#000000"]));
  const bigStr = "q".repeat(600_000);
  const quoteCss = ":root, " + Array.from({ length: 8000 }, (_v, i) => "[data-b" + i + "=\"v\"]").join(", ") + " { --s: \"" + bigStr + "\" } :root { --s: '" + bigStr + "' }";
  const t5 = Date.now();
  css(quoteCss);
  check(`long values compared across named defaults are measured once (${Date.now() - t5} ms)`, Date.now() - t5 < 1500);
  check("!important in a layer wins over !important outside one", same(cascade("@layer a { :root { --x: #f00 !important } } :root { --x: #00f !important }"), ["#ff0000"]));
  const oneLine = css(":root, .light { --x: 0 } .light { --x: 1 } :root { --x: 2 } .dark { --x: 3 }");
  check(`ties go by place in the file, the same on one line or many (${JSON.stringify(rowOf(oneLine, "x"))})`, same(rowOf(oneLine, "x"), ["x", "number", 2, 3])
    && same(rowOf(css(":root, .light { --x: 0 }\n.light { --x: 1 }\n:root { --x: 2 }\n.dark { --x: 3 }"), "x"), ["x", "number", 2, 3]));
  const lowTheme = css(":root { --ok: 1 } [data-theme=\"dark\"] { --x: #000 } :root { --x: #fff }");
  check("a theme block the base outranks later: the mode takes the base's value, as the browser would", same(rowOf(lowTheme, "x"), ["x", "color", "#ffffff", "#ffffff"]));
  const kinds = css(":root { --a: 4px; --b: bright; --ok: 1 } .dark { --a: \"12px\"; --b: red }");
  check(`modes of different kinds are not seeded, with why (${reasonOf(kinds, "a")}; ${reasonOf(kinds, "b")})`, /'Default' a dimension, 'dark' a string/.test(reasonOf(kinds, "a")) && /'Default' a string, 'dark' a color/.test(reasonOf(kinds, "b")));
  const dupMode = css(`:root { --a: 1px } [data-theme="dark"] { --a: 2px } .dark { --a: 3px }`);
  check("set twice in one mode: the last, and said", same(rowOf(dupMode, "a"), ["a", "number", 1, 3]) && /set 2 times in mode 'dark'/.test(partOf(dupMode, "a")));

  const skipped = css(`:root { --a: 1px } .card { --a: 2px; --b: 3px } @media (min-width: 40em) { :root { --c: 4px } } :root { --d: var(--b) }`);
  check(`a token set elsewhere too: seeded from :root, the rest said (${partOf(skipped, "a")})`, same(rowOf(skipped, "a"), ["a", "number", 1]) && /set under '\.card', which is not read/.test(partOf(skipped, "a")));
  check("a token set only where nothing is read: not seeded, with where; an alias to it says it is not seeded", /set under '\.card', which is not read/.test(reasonOf(skipped, "b"))
    && /set under @media \(min-width: 40em\), which is not read/.test(reasonOf(skipped, "c")) && /\{b\} names a token that is not seeded/.test(reasonOf(skipped, "d")));

  const badMode = css(`:root { --a: 1px; --b: 2px } [data-theme="dark"] { --a: calc(2px * 2) }`);
  check("a value no mode can hold: not seeded, naming the mode", /^in mode 'dark': a calc\(\) value/.test(reasonOf(badMode, "a")));
  const zero = css(`:root { --a: 0 } [data-theme="dark"] { --a: 4px }`);
  check("a 0 and a px value in two modes: one number variable", same(rowOf(zero, "a"), ["a", "number", 0, 4]));

  const varShapes = css(":root { --x: red; --\\61 bc: blue; --short: var(--x, blue) solid var(--x); --esc: var(--\\61 bc); --label: \"var(--x)\"; --shape: { --inner: 1 }; --ok: 2 }");
  check(`var(): a shorthand that starts with one is not an alias; an escaped name is read (${JSON.stringify([reasonOf(varShapes, "short"), rowOf(varShapes, "esc")])})`,
    /mixes var\(\) with more/.test(reasonOf(varShapes, "short")) && same(rowOf(varShapes, "esc"), ["esc", "color", { aliasOf: "abc" }]));
  check("a quoted string with var( in it is a string", same(rowOf(varShapes, "label"), ["label", "string", "var(--x)"]));
  check(`a value that is a {} block is listed under its own name, not its insides (${reasonOf(varShapes, "shape")})`, /a \{\} block/.test(reasonOf(varShapes, "shape")) && reasonOf(varShapes, "inner") === "" && rowOf(varShapes, "ok") !== undefined);
  const sel = css(":root { --a: 1 } :root/**/.dark { --a: 2 } [data-theme=\"dark  mode\"] { --a: 3 } [data-theme=\"dark mode\"] { --a: 4 }");
  const braced = css(":root { --x: foo({a:1}; --inner: 3); --ok: 2 }");
  check(`a ; inside a function's brackets is the value's: no token made of its insides (${reasonOf(braced, "x")})`, reasonOf(braced, "inner") === "" && rowOf(braced, "inner") === undefined && reasonOf(braced, "x") !== "" && rowOf(braced, "ok") !== undefined);
  const parted = css(":ro/**/ot { --y: 1 } :root { --ok: 1 }");
  check(`a comment between two names parts them (:ro/**/ot is not :root) (${reasonOf(parted, "y")})`, rowOf(parted, "y") === undefined && /not read/.test(reasonOf(parted, "y")));
  const esc = css(":root { --x\\ : 1; --a: var(--x\\ ); --s: \"\\31\n2\" }");
  check(`an escaped space ends a name; a hex escape ended by a line feed in a string (${JSON.stringify(res(esc))})`, same(rowOf(esc, "x "), ["x ", "number", 1]) && same(rowOf(esc, "a"), ["a", "number", { aliasOf: "x " }]) && same(rowOf(esc, "s"), ["s", "string", "12"]));
  const t3 = Date.now();
  const slow = cssTokenValue("var(--" + "\\1".repeat(40) + ".)");
  check(`a var() name of many escapes and a bad end is refused in linear time (${Date.now() - t3} ms)`, Date.now() - t3 < 50 && "bad" in slow);
  const escMode = css(":root { --a: 1 } [data-theme=\"\\64\nark\"] { --a: 2 }");
  check(`a quoted mode with a hex escape ended by a line feed (${JSON.stringify(tables(escMode)[0]?.modes)})`, same(tables(escMode)[0]?.modes, ["Default", "dark"]));
  check(`a long bad dimension is cut in its reason (${reasonOf(css(":root { --x: 1" + "q".repeat(90) + "; --ok: 1 }"), "x").length})`, reasonOf(css(":root { --x: 1" + "q".repeat(90) + "; --ok: 1 }"), "x").length < 200);
  const longRef = reasonOf(css(":root { --w: \"{" + "a".repeat(300) + "}\"; --ok: 1 }"), "w"), longDur = reasonOf(css(":root { --d: 1" + "0".repeat(100) + "ms; --ok: 1 }"), "d");
  check(`a long {reference} string and a long duration are cut in their reasons (${longRef.length}, ${longDur.length})`, /reads as a \{reference\}/.test(longRef) && longRef.length < 120 && /a duration/.test(longDur) && longDur.length < 100);
  check("1.px and two strings are not values", /several parts/.test(reasonOf(css(":root { --x: 1.px; --ok: 1 }"), "x")) && /several parts/.test(reasonOf(css(":root { --y: \"one\" \"two\"; --ok: 1 }"), "y")));
  check(`a comment in a selector joins it; a quoted mode keeps its spaces (${JSON.stringify(tables(sel).map((t) => t.modes))})`, same(tables(sel)[0]?.modes, ["Default", "dark", "dark  mode", "dark mode"]) && same(rowOf(sel, "a"), ["a", "number", 1, 2, 3, 4]));
  const crlf = css(":root {\r\n  --s: \"line\\\r\ncontinued\";\r\n  --n: 1;\r\n}\r\n");
  check(`CR LF line ends, and a string continued over one (${JSON.stringify(res(crlf))})`, same(rowOf(crlf, "s"), ["s", "string", "linecontinued"]));
  check("oklch: a negative chroma and a lightness past 1 are clamped first", same([colOf("oklch(.5 -.1 30)"), colOf("oklch(1.5 0 0)")], ["#636363", "#ffffff"]));
  check("a dimension with an exponent", same(rowOf(css(":root { --size: 1e-7px; --big: 1.5E2rem }"), "size"), ["size", "number", 1e-7]) && same(rowOf(css(":root { --big: 1.5E2rem }"), "big"), ["big", "number", 2400]));
  const ring = 1600;
  const ringCss = ":root {" + Array.from({ length: ring }, (_v, i) => "--r" + i + ": var(--r" + ((i + 1) % ring) + ");").join("") + " --into: var(--r0); --ok: 1 }";
  const t1 = Date.now();
  const ringOut = css(ringCss);
  check(`a ring of ${ring} aliases: said once per token, in good time, its note bounded (${Date.now() - t1} ms)`, Date.now() - t1 < 2000 && /^its aliases loop: 'r0' → .*… \(1600 in all\) → 'r0'$/.test(reasonOf(ringOut, "r5"))
    && reasonOf(ringOut, "r5").length < 200 && /its alias \{r0\} names a token that is not seeded/.test(reasonOf(ringOut, "into")));
  const t2 = Date.now();
  cssTokenValue("1".repeat(32000) + "?");
  check(`a long bad number is read in linear time (${Date.now() - t2} ms)`, Date.now() - t2 < 200);
  // #393: escaped quotes outside a string start none, so the scan does not run to the end from each (1.5 s for 4,000 of them before, and it grew with the square).
  const quotes = ('\\"' + " ".repeat(16)).repeat(20_000);
  const t8 = Date.now();
  const quoted = cssTokenValue(quotes);
  check(`many escaped quotes outside a string are read in linear time (${Date.now() - t8} ms)`, Date.now() - t8 < 1500 && "bad" in quoted && /several parts/.test(quoted.bad));
  const why = (v: string): string => { const c = cssTokenValue(v); return "bad" in c ? c.bad : ""; };
  check("a {} or a var() in a string is text, with an escaped quote or the other quote in it", ['"a {b} \\" var(--x) {"', "'it\\'s {b} \" var(--x)'", '"a\\\\"'].every((v) => { const c = cssTokenValue(v); return "type" in c && c.type === "string"; }));
  check("…and outside one it is not, after an escaped backslash or between two escaped quotes", /\{\} block/.test(why('"a\\\\" {b} "c"')) && /mixes var\(\)/.test(why("'a' var(--x) 'b'")) && /\{\} block/.test(why('\\" {b} \\"')));
  // #290: long white space in a value. A pattern that tries each space takes about 10 s for the first one; the limit is far from that and from the fix.
  const gap = " ".repeat(200_000);
  const t6 = Date.now();
  const spaced = css(":root { --x: a" + gap + "b; --y: 1px" + gap + "!" + gap + "important; --y: 2px }");
  check(`long white space in a value is read in linear time (${Date.now() - t6} ms)`, Date.now() - t6 < 5000 && same(rowOf(spaced, "x"), ["x", "string", "a b"]) && same(rowOf(spaced, "y"), ["y", "number", 1]));
  const t7 = Date.now();
  const remarks = css(":root { --x: a" + " /**/".repeat(400_000) + "b }");
  check(`many comments in a value are read in linear time (${Date.now() - t7} ms)`, Date.now() - t7 < 3000 && same(rowOf(remarks, "x"), ["x", "string", "a b"]));
  const impOf = (v: string): unknown => { const r = cssDeclarations(":root { --x: " + v + "; }"); return "error" in r ? r.error : r.read.decls.map((d) => [d.value, d.important]); };
  check("!important is read with any spacing, comments and case", ["1px!important", "1px !important", "1px  !  important  ", "1px\t!\n important", "1px/**/!/**/important/**/", "1px !IMPORTANT"].every((v) => same(impOf(v), [["1px", true]])));
  check("…and not where it is not the value's end, or in a string", same(impOf("1px !important x"), [["1px !important x", false]]) && same(impOf("1px !importantly"), [["1px !importantly", false]]) && same(impOf("important"), [["important", false]]) && same(impOf("\"a !important\""), [["\"a !important\"", false]]));
  check("…a value that is only !important is empty; an escaped space before it is the value's", same(impOf("!important"), [["", true]]) && same(impOf("a\\ !important"), [["a\\ ", true]]));
  const sels = Array.from({ length: 1000 }, (_v, i) => "[data-theme=\"m" + i + "\"]").join(",");
  const wide = sels + " {" + Array.from({ length: 1500 }, (_v, i) => "--w" + i + ": 2;").join("") + "}";
  const t4 = Date.now();
  const wideErr = errOf(css(wide));
  check(`a rule of many theme selectors past the build bound is refused before a value is filed (${Date.now() - t4} ms; ${wideErr.slice(0, 120)})`, /sets 1501500 values \(a declaration once per theme selector of its rule\)/.test(wideErr) && Date.now() - t4 < 2000);
  const longStr = "a".repeat(300_000);
  const fat = ":root { --s: \"" + longStr + "\"; --n: 1 } .dark { --s: \"x\" }" + Array.from({ length: 38 }, (_v, i) => "[data-theme=\"m" + i + "\"] { --n: 2 }").join("");
  check(`a long string in many modes past the bytes a seed sends is refused (${errOf(css(fat)).slice(0, 140)})`, new RegExp("would take about \\d+ bytes of names and values as JSON .* more than the " + MAX_SEED_BYTES).test(errOf(css(fat))));
  const exact = (ops: SeedResult["ops"]): boolean => seedBytes(ops) === Buffer.byteLength(JSON.stringify(ops), "utf8");
  const mixed = res(css(":root { --a: \"é€😀\\1 \\a tab\\9 q\\\"\\\\\"; --b: var(--c); --c: #fff; --n: 1.5; --e: \"\\d800\" } .dark { --c: #000; --a: \"ok\" }"));
  const dtcg = seedFromDtcg({ font: { $type: "typography", $value: { fontFamily: "Inter", fontSize: "16px", fontWeight: 400, lineHeight: 1.5, letterSpacing: "0px" } }, c: { $type: "color", $value: "#123456" }, al: { $type: "color", $value: "{c}" } });
  check(`the seed byte count is JSON.stringify's, exactly: UTF-8, escapes, aliases, modes, styles (${seedBytes(mixed.ops)} vs ${Buffer.byteLength(JSON.stringify(mixed.ops))})`, exact(mixed.ops) && "ops" in dtcg && exact(dtcg.ops) && exact([]));
  const typedRing = ":root {" + Array.from({ length: 300 }, (_v, i) => "--c" + i + ": 1px;").join("") + " --ok: 1 } .dark {" + Array.from({ length: 300 }, (_v, i) => "--c" + i + ": var(--c" + ((i + 1) % 300) + ");").join("") + "}";
  check(`a loop of aliases in one mode only: its note bounded too (${reasonOf(css(typedRing), "c5").slice(0, 80)}…)`, /^its aliases loop: .*… \(300 in all\)/.test(reasonOf(css(typedRing), "c5")) && reasonOf(css(typedRing), "c5").length < 600);
  const proto = css(":root { --__proto__: #000; --constructor: var(--__proto__); --toString: 1px }");
  check("__proto__, constructor and toString are names like any other", clean(proto) && same(rowOf(proto, "constructor"), ["constructor", "color", { aliasOf: "__proto__" }]) && rowOf(proto, "toString") !== undefined);
  const grouped = css(":root { --color\\/brand\\/primary: #4f46e5; --link: var(--color\\/brand\\/primary) }");
  check("an escaped '/' keeps a group", same(rowOf(grouped, "color/brand/primary"), ["color/brand/primary", "color", "#4f46e5"]) && same(rowOf(grouped, "link"), ["link", "color", { aliasOf: "color/brand/primary" }]));

  check("a file with no custom property is refused, saying so", /no token in tokens\.css could be seeded \(it holds no tokens\)/.test(errOf(css(".a { color: red }"))));
  check("a file whose every token fails is refused with the first reasons", /no token in tokens\.css could be seeded \('a': a calc\(\) value/.test(errOf(css(":root { --a: calc(1px) }"))));
  const many = ":root {" + Array.from({ length: MAX_SEED_TOKENS + 1 }, (_v, i) => "--t" + i + ": 1px;").join("") + "}";
  check("more custom properties than a seed reads: refused before anything is built", new RegExp("tokens\\.css holds more than " + MAX_SEED_TOKENS + " tokens").test(errOf(css(many))));
  const t0 = Date.now();
  const big = ":root {" + Array.from({ length: 900 }, (_v, i) => "--c" + i + ": #" + (i % 4096).toString(16).padStart(3, "0") + "; --a" + i + ": var(--c" + i + ");").join("") + "}";
  const bigR = css(big);
  check(`1,800 tokens read in good time (${Date.now() - t0} ms)`, tables(bigR)[0]?.variables.length === 1000 || /would have 1800 variables/.test(errOf(bigR)));
}

// ---- a round trip through design-to-code's own CSS
{
  const ds = tokens({
    collections: [{ name: "Primitives", modes: ["Value"], default: "Value" }, { name: "Theme", modes: ["Light", 'Dark "OLED"'], default: "Light" }],
    variables: [
      { name: "blue/600", type: "COLOR" as const, collection: "Primitives", values: { Value: "#2563eb" } },
      { name: "gray/0", type: "COLOR" as const, collection: "Primitives", values: { Value: "#ffffff" } },
      { name: "space/md", type: "FLOAT" as const, collection: "Primitives", scopes: ["GAP"], values: { Value: 12 } },
      { name: "font/body", type: "STRING" as const, collection: "Primitives", values: { Value: "Inter" } },
      { name: "color/bg", type: "COLOR" as const, collection: "Theme", values: { Light: { aliasOf: "gray/0" }, 'Dark "OLED"': { aliasOf: "blue/600" } } },
      { name: "color/text", type: "COLOR" as const, collection: "Theme", values: { Light: "#111111", 'Dark "OLED"': "#fafafa" } },
    ],
  });
  const out = css(toCSS(ds));
  check(`toCSS back: the primitives, the themed tokens with a mode whose name has quotes, aliases kept (${JSON.stringify(res(out))})`, clean(out)
    && same(tables(out).map((t) => [t.collection, t.modes ?? null]), [["Tokens", null], ['Tokens (theme)', ["Light", 'Dark "OLED"']]])
    && same(rowOf(out, "color-bg"), ["color-bg", "color", { aliasOf: "gray-0" }, { aliasOf: "blue-600" }]) && same(rowOf(out, "space-md"), ["space-md", "number", 12]) && same(rowOf(out, "font-body"), ["font-body", "string", "Inter"]));
  // What tokens.css says again for a section in another mode is no change: an alias of a themed token stays a one-mode
  // token, and a second collection's default is no mode of the first's.
  const again = css(toCSS(tokens({
    collections: [{ name: "Theme", modes: ["Light", "Dark"], default: "Light" }, { name: "Density", modes: ["Regular", "Compact"], default: "Regular" }, { name: "Component", modes: ["M"], default: "M" }],
    variables: [
      { name: "bg", type: "COLOR" as const, collection: "Theme", values: { Light: "#ffffff", Dark: "#000000" } },
      { name: "ink", type: "COLOR" as const, collection: "Theme", values: { Light: "#111111", Dark: "#eeeeee" } },
      { name: "card", type: "COLOR" as const, collection: "Component", values: { M: { aliasOf: "bg" } } },
      { name: "edge", type: "COLOR" as const, collection: "Density", values: { Regular: { aliasOf: "bg" }, Compact: { aliasOf: "ink" } } },
    ],
  })));
  check(`toCSS back: an alias declared again is in one mode, and nothing is said of it (${JSON.stringify(res(again))})`, clean(again) && res(again).partly.length === 0
    && same(tables(again).map((t) => [t.collection, t.modes ?? null]), [["Tokens (theme)", ["Light", "Dark", "Compact"]], ["Tokens", null]])
    && same(rowOf(again, "card"), ["card", "color", { aliasOf: "bg" }]) && same(rowOf(again, "edge"), ["edge", "color", { aliasOf: "bg" }, { aliasOf: "bg" }, { aliasOf: "ink" }]));
  // Nor is the value a brand mode without an override inherits, whether the parent has modes (under @scope) or not (#455).
  const night = (collection: string): { collection: string; values: { Sunny: string }; overrides: string[] }[] => [{ collection, values: { Sunny: "#ff0000" }, overrides: ["Sunny"] }];
  const branded = css(toCSS(tokens({
    collections: [{ name: "Theme", modes: ["Light", "Dark"], default: "Light" }, { name: "Base", modes: ["M"], default: "M" },
      { name: "Brand", modes: ["Sunny", "Night"], default: "Sunny", extended: true, parent: "Theme" }, { name: "Trim", modes: ["Sunny", "Night"], default: "Sunny", extended: true, parent: "Base" }],
    variables: [
      { name: "bg", type: "COLOR" as const, collection: "Theme", values: { Light: "#ffffff", Dark: "#000000" }, extensions: night("Brand") },
      { name: "edge", type: "COLOR" as const, collection: "Base", values: { M: "#111111" }, extensions: night("Trim") },
      { name: "haze", type: "COLOR" as const, collection: "Base", values: { M: { composed: { color: { aliasOf: "edge" }, opacity: 50 } } } },
    ],
  })));
  check(`toCSS back: the values brand modes inherit add no mode, and nothing is said of them (${JSON.stringify(res(branded).partly)})`,
    same(rowOf(branded, "edge"), ["edge", "color", "#111111", "#ff0000"]) && same(tables(branded).find((t) => t.collection === "Tokens (theme-trim)")?.modes, ["Default", "Sunny"]) && !partOf(branded, "edge") && !/not read/.test(partOf(branded, "bg")));
  // Nor are the parent mode's values a brand mode has when the export says which parent mode it belongs to (#501): they
  // are written in `:is(…)`, which names no mode, so a brand's table holds its overrides alone and the theme's is whole.
  const ownedDoc = (n: number) => tokens({
    collections: [{ name: "Theme", key: "kt", modes: ["Light", "Dark"], default: "Light" }, { name: "Component", modes: ["M"], default: "M" },
      { name: "Brand", key: "kb", modes: ["Sunny", "Night"], default: "Sunny", extended: true, parent: "Theme", parentKey: "kt", parentModes: { Sunny: "Dark", Night: "Light" } },
      { name: "Kid", key: "kk", modes: ["Deep", "Pale"], default: "Deep", extended: true, parent: "Brand", parentKey: "kb", parentModes: { Deep: "Sunny", Pale: "Night" } }],
    variables: [
      { name: "bg", type: "COLOR" as const, collection: "Theme", values: { Light: "#ffffff", Dark: "#000000" },
        extensions: [{ collection: "Brand", values: { Sunny: "#ff0000", Night: "#ffffff" }, overrides: ["Sunny"] }, { collection: "Kid", values: { Deep: "#ff0000", Pale: "#0000ff" }, overrides: ["Pale"] }] },
      { name: "mark", type: "COLOR" as const, collection: "Theme", values: { Light: "#555555", Dark: "#555555" }, extensions: [{ collection: "Brand", values: { Sunny: "#555555", Night: "#00ff00" }, overrides: ["Night"] }] },
      { name: "card", type: "COLOR" as const, collection: "Component", values: { M: { aliasOf: "bg" } } },
      ...Array.from({ length: n }, (_v, i) => ({ name: "ink" + i, type: "COLOR" as const, collection: "Theme", values: { Light: "#111111", Dark: "#eeeeee" } })),
    ],
  });
  const ownedCss = toCSS(ownedDoc(1)), owned = css(ownedCss);
  check(`toCSS back: the values a brand mode has from its parent mode are no mode of the brand's (${JSON.stringify(tables(owned).map((t) => [t.collection, t.modes ?? null, t.variables.length]))})`,
    ownedCss.includes(':is([data-theme-brand="Sunny"], [data-theme-kid="Deep"]) {') && ownedCss.includes('[data-theme-brand="Sunny"], :is([data-theme-kid="Deep"]) {') && clean(owned)
    && same(tables(owned).map((t) => [t.collection, t.modes ?? null]), [["Tokens (theme)", ["Light", "Dark"]], ["Tokens (theme-brand)", ["Default", "Sunny", "Night"]], ["Tokens", null]])
    && same(rowOf(owned, "bg"), ["bg", "color", "#ffffff", "#000000"]) && same(rowOf(owned, "ink0"), ["ink0", "color", "#111111", "#eeeeee"]) && same(rowOf(owned, "mark"), ["mark", "color", "#555555", "#555555", "#00ff00"])
    && same(rowOf(owned, "card"), ["card", "color", { aliasOf: "bg" }]) && !partOf(owned, "ink0") && !partOf(owned, "card") && !partOf(owned, "mark") && !/not read|:is\(/.test(partOf(owned, "bg")) && res(owned).unmapped.length === 0);
  const olderCss = toCSS(tokens({ ...ownedDoc(1), collections: (ownedDoc(1).collections ?? []).map((c) => { const { parentModes: _said, ...rest } = c; return rest; }) }));
  check("…and it seeds the same tables as the file of an export without parentModes", same(res(css(olderCss)).ops, res(owned).ops));
  // Those repeats are no tokens, so they do not count against the tokens a seed reads.
  const perToken = 3, wide = Math.floor(MAX_SEED_TOKENS / perToken) - 20, wideCss = toCSS(ownedDoc(wide));
  const lines = wideCss.split("\n").filter((l) => /^ +--/.test(l)).length;
  check(`a large file's repeats for brand modes do not count as tokens (${lines} declarations)`, lines > MAX_SEED_TOKENS && !/holds more than/.test(errOf(css(wideCss))));
  // Nor is the base a theme says again for a variable only a brand changes (a theme set inside the brand's section): one
  // `:is(…)` block of every theme, so the variable stays out of the theme's table and its override stays the brand's.
  const pinnedDoc = (n: number) => tokens({
    collections: ownedDoc(0).collections ?? [],
    variables: Array.from({ length: n }, (_v, i) => ({ name: "mark" + i, type: "COLOR" as const, collection: "Theme", values: { Light: "#555555", Dark: "#555555" },
      extensions: [{ collection: "Brand", values: { Sunny: "#555555", Night: i % 2 ? "#555555" : "#00ff00" }, overrides: ["Night"] }] })),
  });
  const pinnedCss = toCSS(pinnedDoc(2)), pinned = css(pinnedCss);
  check(`toCSS back: the base a theme says again inside a brand's section is no mode of the theme's (${JSON.stringify(tables(pinned).map((t) => [t.collection, t.modes ?? null, t.variables.length]))})`,
    pinnedCss.includes('\n:is([data-theme="Light"], [data-theme="Dark"]) {\n  --mark0: #555555;\n  --mark1: #555555;\n}\n') && ownedCss.includes('\n:is([data-theme="Light"], [data-theme="Dark"]) {\n  --mark: #555555;\n}\n') && clean(pinned)
    && same(tables(pinned).map((t) => [t.collection, t.modes ?? null]), [["Tokens (theme-brand)", ["Default", "Night"]]])
    && same(rowOf(pinned, "mark0"), ["mark0", "color", "#555555", "#00ff00"]) && same(rowOf(pinned, "mark1"), ["mark1", "color", "#555555", "#555555"])
    && !partOf(pinned, "mark0") && !partOf(pinned, "mark1") && res(pinned).unmapped.length === 0);
  const manyPinned = Math.floor(MAX_SEED_TOKENS / 2) - 20, manyCss = toCSS(pinnedDoc(manyPinned));
  const manyLines = manyCss.split("\n").filter((l) => /^ +--/.test(l)).length;
  check(`…and it does not count as a token either (${manyLines} declarations)`, manyLines === manyPinned * 5 && manyLines > MAX_SEED_TOKENS && !/holds more than/.test(errOf(css(manyCss))));
  // A file someone wrote is read as it stands.
  const hand = ':root { --a: #fff; --b: var(--a) } :root, [data-theme="light"], [data-theme="brand"] { --c: #eee } [data-theme="dark"] { --a: #000; --b: var(--a) } @scope (.card) { .x { --b: var(--a) } }';
  check("a hand-written alias a theme repeats keeps its modes, a second default name is a mode, and @scope is said",
    same(rowOf(css(hand), "b"), ["b", "color", { aliasOf: "a" }, { aliasOf: "a" }, { aliasOf: "a" }]) && same(tables(css(hand)).map((t) => t.modes), [["light", "brand", "dark"]]) && /@scope/.test(partOf(css(hand), "b")));
  const mixed = css(`${CSS_MODES_NOTE} :root { --a: #fff; --b: #111 } [data-theme="dark"] { --a: #fff; --b: #222 } [data-density="compact"] { --a: #eee }`);
  check("in a generated file, a token one set of modes repeats and another changes is seeded in the one that changes it", clean(mixed) && same(rowOf(mixed, "a"), ["a", "color", "#ffffff", "#eeeeee"]));
  const tw = toTailwind(ds);
  const twOut = css(tw.text);
  check(`toTailwind's theme.css back: @theme is the base (${JSON.stringify(tables(twOut).map((t) => [t.collection, t.variables.length]))})`, clean(twOut) && rowOf(twOut, "color-figma-blue-600") !== undefined
    && same(rowOf(twOut, "color-figma-color-bg")?.slice(2), [{ aliasOf: "color-figma-gray-0" }, { aliasOf: "color-figma-blue-600" }]));
}

// ---- from disk: loadSeedTokens
{
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dtcss-")));
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dtcss-out-")));
  const put = (name: string, content: string | Buffer): void => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), content); };
  const resolved: string[] = [];
  const resolve = (p: string, what: string): string => {
    resolved.push(p);
    const abs = path.resolve(dir, p);
    if (path.relative(dir, abs).startsWith("..")) throw new Error(what + " must stay inside the directory this server was started in");
    return abs;
  };
  const load = (ops: Array<Record<string, unknown> & { op: string }>): ReturnType<typeof loadSeedTokens> => loadSeedTokens(ops, resolve, dir);
  const err = (r: ReturnType<typeof loadSeedTokens>): string => ("error" in r ? r.error : "");
  try {
    put("src/styles/tokens.css", "﻿:root { --a: #fff; --b: 4px } [data-theme=\"dark\"] { --a: #000 }");
    const r = load([{ op: "seedTokens", file: "src/styles/tokens.css", collection: "Theme" }, { op: "createFrame", name: "F" }]);
    check(`a .css file is read (a byte-order mark dropped): its tables in place of the op, the frame after them (${err(r)})`, "ops" in r
      && same(r.ops.map((o) => [o.op, "collection" in o ? o.collection : null]), [["createVariables", "Theme (theme)"], ["createVariables", "Theme"], ["createFrame", null]])
      && same(r.seeds.map((s) => [s.index, s.file, s.first, s.count]), [[0, "src/styles/tokens.css", 0, 2]]));
    put("THEME.CSS", ":root { --a: 1px }");
    check("the extension in any case", "ops" in load([{ op: "seedTokens", file: "THEME.CSS" }]));
    for (const f of ["tokens.scss", "tokens.less", "Tokens.swift", "Tokens.kt", "tokens.dart", "tokens.ts"]) {
      put(f, ":root { --a: 1px }");
      check(`${f} is refused, naming what is read`, new RegExp("'" + f.replace(".", "\\.") + "' is not read \\(Sass, Less, script and native Swift, Kotlin or Dart token files are not\\); seedTokens reads .*tokens\\.css").test(err(load([{ op: "seedTokens", file: f }]))));
    }
    put("latin1.css", Buffer.from([0x3a, 0x72, 0x6f, 0x6f, 0x74, 0x7b, 0x2d, 0x2d, 0x61, 0x3a, 0xe9, 0x7d]));
    check("bytes that are not UTF-8 are refused", /latin1\.css is not UTF-8 text/.test(err(load([{ op: "seedTokens", file: "latin1.css" }]))));
    put("huge.css", " ".repeat(MAX_SPEC_FILE_BYTES + 1));
    check("a file over the size cap is refused", /huge\.css is \d+ bytes; a token file is at most/.test(err(load([{ op: "seedTokens", file: "huge.css" }]))));
    fs.writeFileSync(path.join(outside, "secret.css"), ":root { --secret: #000 }");
    fs.symlinkSync(path.join(outside, "secret.css"), path.join(dir, "link.css"));
    check("a symbolic link out of the directory is refused, by its real path", /link\.css leads, through a symbolic link, to .*secret\.css, outside the directory/.test(err(load([{ op: "seedTokens", file: "link.css" }]))));
    check("a path out of the directory is refused by name", /must stay inside the directory/.test(err(load([{ op: "seedTokens", file: "../x.css" }]))));
    fs.mkdirSync(path.join(dir, "dir.css"));
    check("a directory is refused", /dir\.css is not a file/.test(err(load([{ op: "seedTokens", file: "dir.css" }]))));
    check("a missing file is refused", /no file at .*gone\.css/.test(err(load([{ op: "seedTokens", file: "gone.css" }]))));
    put("broken.css", ":root { --a: 1px");
    check("a file that cannot be read as CSS is refused, naming the file and the line", /^ops\[0\] \(seedTokens\): broken\.css cannot be read as CSS: the '\{' at line 1 is never closed/.test(err(load([{ op: "seedTokens", file: "broken.css" }]))));
    const half = ":root { --s: \"" + "b".repeat(150_000) + "\"; --n: 1 } .dark { --s: \"x\" }" + Array.from({ length: 38 }, (_v, i) => "[data-theme=\"m" + i + "\"] { --n: 2 }").join("");
    put("half1.css", half);
    put("half2.css", half);
    check("one such file is under the bytes a seed sends", "ops" in load([{ op: "seedTokens", file: "half1.css" }]));
    resolved.length = 0;
    const three = load([{ op: "seedTokens", file: "half1.css" }, { op: "seedTokens", file: "half2.css", collection: "B" }, { op: "seedTokens", file: "never.css", collection: "C" }]);
    check(`the batch stops at the file that passes the bound: a later one is never opened (${JSON.stringify(resolved)})`, "error" in three && resolved.indexOf("never.css") < 0);
    check(`two together are refused: the bound is the batch's (${err(load([{ op: "seedTokens", file: "half1.css" }, { op: "seedTokens", file: "half2.css", collection: "B" }])).slice(0, 120)})`,
      new RegExp("^ops\\[1\\] \\(seedTokens\\): the batch's seedTokens tables would take about \\d+ bytes .*once half2\\.css is added \\(half1\\.css, half2\\.css\\), more than the " + MAX_SEED_BYTES).test(err(load([{ op: "seedTokens", file: "half1.css" }, { op: "seedTokens", file: "half2.css", collection: "B" }]))));
    put("empty.css", "/* nothing */");
    check("a file with no token is refused", /no token in empty\.css could be seeded/.test(err(load([{ op: "seedTokens", file: "empty.css" }]))));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
}

report();

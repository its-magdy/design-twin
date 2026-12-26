// The colours a page gets from tokens.css / theme.css when a SECTION is in another mode (#291): the generated CSS on
// nested elements in chromium, against what Figma does — the nearest element that picks a collection's mode decides it,
// and an alias has the value its target has there. A brand mode without an override (#455) picks what the collections it
// extends have there.
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/tokens-modes.test.ts
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import type { TokensDoc, Variable, VariableCollection, VariableValue } from "../design-to-code/types.ts";
import { lintTokens, toCSS, toTailwind } from "../design-to-code/tokens.ts";
import { launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";

const ROOT = path.join(import.meta.dirname, "..");
const LD = ["Light", "Dark"];
const coll = (name: string, modes: string[], extra: { extended?: true; parent?: string; parentKey?: string } = {}): VariableCollection => ({ name, key: name.toLowerCase().padEnd(12, "0"), modes, default: modes[0] ?? "", theming: true, ...extra });
const colour = (name: string, collection: string, values: Record<string, VariableValue>, extra: Partial<Variable> = {}): Variable =>
  ({ name, type: "COLOR", tier: "semantic", collection, collectionKey: collection.toLowerCase().padEnd(12, "0"), key: "key-" + name, values, ...extra });
const to = (aliasOf: string): VariableValue => ({ aliasOf });
const ds = (collections: VariableCollection[], variables: Variable[]): TokensDoc => ({ collections, variables });

/** The attributes of <html>, then of each element inside the one before. */
type Chain = Array<Record<string, string>>;
type Read = (css: string, chain: Chain, names: string[]) => Promise<string[][]>;

// ---- the text (no browser)
const theme = ds([coll("Theme", LD), coll("Component", ["Mode 1"])], [
  colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }),
  colour("card", "Component", { "Mode 1": to("bg") }),
  colour("card-edge", "Component", { "Mode 1": to("card") }),
  colour("plain", "Component", { "Mode 1": "#123456" }),
  colour("still", "Component", { "Mode 1": to("plain") }),
]);
{
  const css = toCSS(theme);
  check(":root is what it was", css.startsWith(":root {\n  --bg: #ffffff;\n  --card: var(--bg);\n  --card-edge: var(--card);\n  --plain: #123456;\n  --still: var(--plain);\n}\n"));
  check("the Dark block holds only what differs", css.includes('\n[data-theme="Dark"] {\n  --bg: #000000;\n}\n'));
  check("every alias that reaches a themed variable is declared again, in one rule", css.includes('\n[data-theme="Light"], [data-theme="Dark"] {\n  --card: var(--bg);\n  --card-edge: var(--card);\n}\n'));
  check("an alias of a variable without modes is not", css.split("--still:").length === 2 && !css.includes("@scope"));
  const flat = toCSS(ds([coll("Component", ["Mode 1"])], [colour("plain", "Component", { "Mode 1": "#123456" }), colour("still", "Component", { "Mode 1": to("plain") })]));
  check("no modes: :root alone", flat === ":root {\n  --plain: #123456;\n  --still: var(--plain);\n}\n");
  const names = ds([coll("Theme", LD), coll("Glow", ["Light", "Dim"])], [colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }), colour("glow", "Glow", { Light: "#111111", Dim: "#222222" })]);
  check("a default mode's name two collections have: each goes back by its own attribute, and a warning says so",
    toCSS(names).includes(':root, [data-theme-theme="Light"] {') && toCSS(names).includes(':root, [data-theme-glow="Light"] {') && !toCSS(names).includes('[data-theme="Light"]')
    && lintTokens(names).filter((w) => w.startsWith("default mode 'Light' is also a mode of another collection") && w.includes('data-theme-theme="Light" / data-theme-glow="Light"')).length === 1);
  const undeclared = toCSS(ds([coll("Theme", ["Light"]), coll("Component", ["Mode 1"])], [colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }), colour("card", "Component", { "Mode 1": to("bg") })]));
  check("a mode the collection does not declare: no empty selector", undeclared.includes('\n:root, [data-theme="Light"] {') && undeclared.includes('\n[data-theme="Light"], [data-theme="Dark"] {\n  --card'));
  check("a line break in a mode name is escaped in every selector", !/="[^"]*\n[^"]*"\]/.test(toCSS(ds([coll("Theme", ["Light", "Da\nrk"])], [colour("bg", "Theme", { Light: "#ffffff", "Da\nrk": "#000000" })]))));
  check("opts.selector names the default mode's selector too", toCSS(theme, { selector: (m) => ".t-" + m }).includes("\n.t-Light, .t-Dark {\n  --card: var(--bg);"));
}

// A brand that overrides one of its two modes.
const over = (collection: string, values: Record<string, VariableValue>): NonNullable<Variable["extensions"]>[number] =>
  ({ collection, collectionKey: collection.toLowerCase().padEnd(12, "0"), values, overrides: Object.keys(values) });
const SN = ["Sunny", "Night"];
const brandOf = (name: string, parent: string, modes = SN): VariableCollection => coll(name, modes, { extended: true, parent, parentKey: parent.toLowerCase().padEnd(12, "0") });
const sunny = ds([coll("Base", ["Mode 1"]), brandOf("Brand", "Base")], [
  colour("surface", "Base", { "Mode 1": "#000000" }, { extensions: [over("Brand", { Sunny: "#ff0000" })] }),
  colour("other", "Base", { "Mode 1": "#00ff00" }),
]);
{
  const css = toCSS(sunny);
  check("a brand mode without an override: one plain rule, for the variable another mode overrides", css.includes('\n:where([data-theme-brand="Sunny"], [data-theme-brand="Night"]) {\n  --surface: #000000;\n}\n') && css.split("--other:").length === 2 && !css.includes("@scope"));
  const both = toCSS(ds(sunny.collections ?? [], [colour("surface", "Base", { "Mode 1": "#000000" }, { extensions: [over("Brand", { Sunny: "#ff0000", Night: "#0000ff" })] })]));
  check("every brand mode overrides it: no line is added", !both.includes(":where(") && both.split("--surface:").length === 4);
  // Many variables and brands: the rules are shared, so the file grows by a line per variable and value, not by a selector list each.
  const names = Array.from({ length: 12 }, (_x, i) => "Brand " + i), many = 300;
  const big = toCSS(ds([coll("Theme", LD), ...names.map((n) => brandOf(n, "Theme"))], Array.from({ length: many }, (_x, i) =>
    colour("v" + i, "Theme", { Light: "#ffffff", Dark: "#000000" }, { extensions: [over(names[i % 12] ?? "", { [SN[i % 2] ?? ""]: "#ff0000" })] }))));
  check("many brands: the inherited values share one rule for each mode of the parent", big.split(":where(").length === 3 && big.split("\n").filter((l) => /^ +--v/.test(l)).length === many * 6);
  // Brands of brands: one that overrides nothing costs nothing, and a chain too long for the rules is said, not written.
  const chainOf = (n: number, used: (i: number) => boolean): TokensDoc => ds([coll("Theme", LD), ...Array.from({ length: n }, (_x, i) => brandOf("B" + i, i ? "B" + (i - 1) : "Theme"))], [
    colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }, { extensions: Array.from({ length: n }, (_x, i) => i).filter(used).map((i) => over("B" + i, { Sunny: "#ff000" + i })) })]);
  const deep = (d: TokensDoc): string[] => lintTokens(d).filter((w) => w.includes("inherits 1 variable(s) through more than 3 other extended collections"));
  const idle = toCSS(chainOf(8, (i) => i === 7)), dense = toCSS(chainOf(8, () => true));
  check(`a chain of brands that override nothing shares the parent's rules (${idle.length})`, idle.split(":where(").length === 3 && !deep(chainOf(8, (i) => i === 7)).length);
  check(`a chain where each brand overrides stops at 3, and a warning names each brand past it (${dense.length}; ${deep(chainOf(8, () => true)).length})`,
    dense.length < 40_000 && deep(chainOf(8, () => true)).map((w) => w.slice(20, 24)).join() === "'B4','B5','B6','B7'" && !deep(chainOf(4, () => true)).length);
}

// ---- in the browser
async function cases(read: Read): Promise<void> {
  const says = async (name: string, doc: TokensDoc, chain: Chain, prop: string, want: string[]): Promise<void> => {
    for (const [file, css, p] of [["tokens.css", toCSS(doc), "--"], ["theme.css", toTailwind(doc).text, "--color-figma-"]] as const) {
      const got = (await read(css, chain, [p + prop])).map((r) => r[0]);
      check(`${name} (${file}: ${got.join(" ")})`, got.join() === want.join());
    }
  };
  const W = "#ffffff", K = "#000000";
  await says("an alias in a Dark section is dark", theme, [{}, { "data-theme": "Dark" }], "card", [W, K]);
  await says("an alias of an alias too", theme, [{}, { "data-theme": "Dark" }, {}], "card-edge", [W, K, K]);
  await says("a Light section inside a Dark one is light", theme, [{}, { "data-theme": "Dark" }, { "data-theme": "Light" }, { "data-theme": "Dark" }], "card-edge", [W, K, W, K]);
  await says("a Dark page with a Light section", theme, [{ "data-theme": "Dark" }, { "data-theme": "Light" }], "card", [K, W]);

  const glass = ds([coll("Theme", LD), coll("Component", ["Mode 1"])], [
    colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }), colour("glass", "Component", { "Mode 1": { composed: { color: { aliasOf: "bg" }, opacity: 50 } } }), colour("pane", "Component", { "Mode 1": to("glass") })]);
  await says("a colour with an opacity follows the section too", glass, [{}, { "data-theme": "Dark" }], "pane", ["color-mix(in srgb, #ffffff 50%, transparent)", "color-mix(in srgb, #000000 50%, transparent)"]);

  // An alias with modes of its own, into another collection's modes.
  const two = ds([coll("Theme", LD), coll("Density", ["Regular", "Compact"])], [
    colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }), colour("ink", "Theme", { Light: "#111111", Dark: "#eeeeee" }),
    colour("edge", "Density", { Regular: to("bg"), Compact: to("ink") }),
  ]);
  await says("a Dark section keeps the other collection's mode", two, [{}, { "data-theme": "Compact" }, { "data-theme": "Dark" }, { "data-theme": "Regular" }, { "data-theme": "Light" }], "edge", [W, "#111111", "#eeeeee", K, W]);
  await says("the other collection's mode on <html>", two, [{ "data-theme": "Compact" }, { "data-theme": "Dark" }], "edge", ["#111111", "#eeeeee"]);

  // A brand's override, an alias of a themed variable.
  const brand = ds([coll("Theme", LD), coll("Base", ["Mode 1"]), coll("Brand", ["Mode 1"], { extended: true, parent: "Base", parentKey: "base00000000" })], [
    colour("bg", "Theme", { Light: "#ffffff", Dark: "#000000" }), colour("ink", "Theme", { Light: "#111111", Dark: "#eeeeee" }),
    colour("card", "Base", { "Mode 1": to("bg") }, { extensions: [{ collection: "Brand", collectionKey: "brand0000000", values: { "Mode 1": to("ink") }, overrides: ["Mode 1"] }] }),
  ]);
  await says("a brand keeps its override in a Dark section, and it is dark", brand, [{}, { "data-theme-brand": "Mode 1" }, { "data-theme": "Dark" }], "card", [W, "#111111", "#eeeeee"]);
  await says("a brand and a mode on one element", brand, [{ "data-theme-brand": "Mode 1", "data-theme": "Dark" }, { "data-theme": "Light" }], "card", ["#eeeeee", "#111111"]);
  await says("outside the brand the base value follows the section", brand, [{}, { "data-theme": "Dark" }], "card", [W, K]);

  // A brand mode without an override, inside one with (#455).
  const R = "#ff0000", S = { "data-theme-brand": "Sunny" }, N = { "data-theme-brand": "Night" }, D = { "data-theme": "Dark" }, L = { "data-theme": "Light" };
  await says("a brand mode without an override has the inherited value, inside one with", sunny, [{}, S, N, {}, S, N], "surface", [K, R, K, K, R, K]);
  await says("the other way round, the override wins", sunny, [N, S, {}], "surface", [K, R, R]);
  const themed = ds([coll("Theme", LD), brandOf("Brand", "Theme"), brandOf("Beta", "Theme"), brandOf("Child", "Brand"), coll("Glow", ["Dim", "Lit"]), coll("Component", ["Mode 1"])], [
    colour("bg", "Theme", { Light: W, Dark: K }, { extensions: [over("Brand", { Sunny: R })] }),
    colour("card", "Component", { "Mode 1": to("bg") }),
    colour("glow", "Glow", { Dim: "#111111", Lit: "#eeeeee" }),
    colour("halo", "Theme", { Light: to("glow"), Dark: K }, { extensions: [over("Brand", { Sunny: R })] }),
  ]);
  for (const v of ["bg", "card"]) {
    await says(`${v}: the inherited value is the parent's in its own mode there`, themed, [{}, D, S, N, L, S, N], v, [W, K, R, K, W, R, W]);
    await says(`${v}: the parent's mode picked inside the brand's section`, themed, [S, D, N, S, { ...L, ...N }], v, [R, K, K, R, W]);
    await says(`${v}: a parent's mode and the override on one element`, themed, [{}, { ...D, ...S }, N, L], v, [W, R, K, W]);
    await says(`${v}: another brand of the same collection inherits too`, themed, [D, S, { "data-theme-beta": "Night" }], v, [K, R, K]);
    await says(`${v}: an override wins over another brand's inherited value on one element`, themed, [D, { ...S, "data-theme-beta": "Night" }, {}], v, [K, R, R]);
    await says(`${v}: a brand of the brand inherits the brand's override`, themed, [D, S, { "data-theme-child": "Night" }, N, { "data-theme-child": "Night" }], v, [K, R, R, K, K]);
  }
  await says("an inherited alias follows its target's mode inside the section", themed, [S, N, { "data-theme": "Lit" }, D, S, { "data-theme": "Dim" }, N], "halo", [R, "#111111", "#eeeeee", K, R, R, K]);

  await text(read);
  await random(read);
}

// A text token the browser would drop (#394): the browser reads a value for each, and the tokens after it, in every mode.
async function text(read: Read): Promise<void> {
  const str = (name: string, collection: string, values: Record<string, VariableValue>): Variable => colour(name, collection, values, { type: "STRING" });
  const lost: string[] = [], changed: string[] = [];
  const probe = async (value: string): Promise<string[]> => {
    const doc = ds([coll("Theme", LD), coll("Component", ["Mode 1"])], [str("x", "Theme", { Light: "X", Dark: "Y" }), str("text", "Theme", { Light: "fine", Dark: value }), str("label", "Component", { "Mode 1": to("text") }), str("after", "Theme", { Light: "ok", Dark: "still ok" })]);
    const [root = [], dark = []] = await read(toCSS(doc), [{}, { "data-theme": "Dark" }], ["--text", "--label", "--after"]);
    if (root.join() !== "fine,fine,ok" || dark[2] !== "still ok" || dark[1] !== dark[0]) lost.push(`${value} → ${root.join()} / ${dark.join()}`);
    return dark;
  };
  for (const v of ["var()", "var(x)", "var(-->)", "var(--)", "var(--x y)", "VAR(x)", "calc(var(x) * 2)", "var(--x, var(x))", "var(--x-->)", "<!--var(x)", "5%var(x)", "var(--x, a!b)", "!var(x)", "\u0001var(x)"]) if (["", "fine"].includes((await probe(v))[0] ?? "")) lost.push(v); // dropped in Dark: Light's value shows instead
  check(`a malformed var() no longer loses its token, nor an alias's or the ones after it (${lost.join("; ")})`, lost.length === 0);
  for (const [v, want] of [["var(--x)", "Y"], ["var( --x )", "Y"], ["var(--none, a)", "a"], ["var(--none, var(--x))", "Y"], ["calc(var(--x) * 2)", "calc(Y * 2)"], ["\"var(x)\"", "\"var(x)\""]] as const) {
    const got = (await probe(v))[0];
    if (got !== want) changed.push(`${v}: ${got}, not ${want}`);
  }
  check(`a well-formed var() still reads its variable, in the section's mode (${changed.join("; ")})`, changed.length === 0);
}

// The other calls the browser checks (#464): a value is written as it is exactly when the browser keeps it, and what is written is kept.
// When a newer chromium fails this, its grammar has changed: change the rules in tokens.ts with it.
async function calls(kept: (values: string[]) => Promise<boolean[]>): Promise<void> {
  const HELD: Record<string, string[]> = {
    env: ["", "1", "x y", "x -1", "x 1.5", "x 1px", "x 1e0", "x/1", "'x'", "(x)", "-", "x!", "x, a!b", "x, env()", "x, var(y)", "x var(--y)", "x", " x ", "x 1", "x 1 2, a", "x +1", "x -0", "x+1", "x,", "x,,", "--x", "--", "\u00e9", "x, (a!b)", "x, -->", "x, env(y)"],
    attr: ["", "1", "x y z", "x 1", "x (y)", "x %%", "x % ", "ns|x", "'x'", "x, a!b", "x, attr()", "x var(--y)", "x type()", "x type(<foo>)", "x type(<url>)", "x type(<Length>)", "x type(< length>)", "x type(a b)", "x type(a||b)", "x type(initial)", "x type(*|a)", "x type(a) b", "x type (a)", "x type(<transform-list>#)", "x number ", "x raw-string , 0",
      "x", "x px", "x %", "x%, a", "x raw-string", "x, y", "x px,", "x initial", "x type(*)", "x TYPE( <length>+ | auto ) , red", "x type(<transform-list>)", "x type(a#|<color>)", "x type(defaults)", "x number", "x number, 0", "x NUMBER ", "x string ", " number ", "x type(number) "],
    if: ["", "x", "x: a", ": a", "else", "else x", "else: x!", "else: var(x)", "else: if()", "style(--x)", "style(--x) a: b", "not else: a", "not not (a): b", "(a) (b): c", "(a) and(b): c", "(a) and not (b): c", "(a) and (b) or (c): d", "[a]: b", "'a': b", "url(a): b", "5a(): b", "(a)!: b", "url(a)env(): b", "url(a)(): b",
      "media((width > 1px), print): b", "supports((a:b) x): c", "supports(selector(a) b): c", "style((--x) and (--y) or (--z)): b", "style(f() a): b", "not style(f() a): b", "(a) and style(not (b) c): d", "style(var(x) > 1): b",
      "else: x", "ELSE :", "else: a:b", "else: (a!)", "style(--x: 1): a", "media(print) or supports(a:b): c", "not (a): b", "not(a): b", "(a)and (b) and (c): d", "((a) or (b) and (c)): d", "(a!b): c", "(,): c", "foo(): a", "style(--x: env()): a", "var(x): a", "url('a'): b",
      "style(--x: f() a): b", "style((--x) and (--y)): b", "style(not (--x)): b", "style((--x) and y): b", "style((--x) > 1px): b", "style(a > env()): b", "media(screen and (width > 1px) foo): b", "supports(a f() b): c", "(f() a): b", "foo(f() a): b", "(style(f() a)): b"],
    "--f": [",", "a,", "a,,b", " , ", "!", "a!b", "a, !", "env()", "--g(,)", "--a:1", "b, --a : 1", "", " ", "x", "a,b", ",a", "(a!b)", "[,]", "f(,)", "'!'", "a:b", "--:1", "(--a:1)", "--a", "-->", "a, (,)", "var(--x)", "--g()"],
  };
  const values = Object.entries(HELD).flatMap(([f, held]) => held.map((h) => `${f}(${h})`)).concat(
    ["--f(var(x))", "<!--env()", "<!--f(,)", "<!----f(,)", "5%env()", "5env()", "-env()", "#--f(,)", "@--f(,)", "a--f(,)", "+--f(,)", "a-->env()", "--(,)", "---(,)", "--1(,)", "--\u00e9(,)", "--f-->(,)", "calc(IF())", "'env()'", "env ()", "[attr()]", "f(attr())", "inherit()", "toggle()"]);
  const docs = values.concat("--;calc(,)", "--{(a,)", "--!(,)", "--!f(a,)", "--a!f(!)", "a!--f(,)", "!env()", ";if()", "--f(a;)", "--f({,})", "env(x;y)", "if(style(--x): 1; else: 2)", "if(style(--x); a)")
    .map((value) => ({ value, doc: ds([coll("Theme", ["Mode 1"])], [colour("text", "Theme", { "Mode 1": value }, { type: "STRING" })]) }));
  const written = docs.map(({ doc }) => /--text: (.*);\n/.exec(toCSS(doc))?.[1] ?? "");
  const [raw, out] = [await kept(values), await kept(written)];
  const wrong = values.filter((v, i) => raw[i] !== (written[i] === v));
  check(`env(), attr(), if() and --f(): rewritten exactly when the browser would drop it (${wrong.join("; ")})`, wrong.length === 0 && raw.includes(true) && raw.includes(false));
  const lost = docs.filter((_, i) => !out[i]).map((d) => d.value);
  check(`…and what is written is never dropped (${lost.join("; ")})`, lost.length === 0);
  const quiet = docs.filter(({ value, doc }, i) => lintTokens(doc).some((w) => w.includes("CSS-structural")) !== (written[i] !== value)).map((d) => d.value);
  check(`…with a warning for each rewritten one, and no other (${quiet.join("; ")})`, quiet.length === 0);
}

// Random collections, aliases, brands and nesting, against a model of the rule in the header.
async function random(read: Read): Promise<void> {
  let seed = 291;
  const int = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
  const wrong: string[] = [];
  let checked = 0;
  for (let round = 0; round < 120; round++) {
    let used = 0;
    const hex = (): string => "#" + (++used).toString(16).padStart(6, "0");
    // Names no two collections share, so every selector is a plain data-theme (the brand's aside).
    const cols = [coll("One", ["Light", "Dark", "Dim"]), coll("Two", ["Regular", "Compact"]), coll("Three", ["Mode 1"])];
    const values = (i: number, modes: string[]): Record<string, VariableValue> => {
      const one = (): VariableValue => (i > 0 && int(3) > 0 ? to("v" + int(i)) : hex());
      const base = one();
      return Object.fromEntries(modes.map((m) => [m, int(3) === 0 ? base : one()]));
    };
    const vars = Array.from({ length: 7 }, (_x, i) => { const c = cols[int(3)] ?? coll("One", LD); return colour("v" + i, c.name, values(i, c.modes ?? [])); });
    const extended = cols[int(3)]?.name ?? "";
    // Two brands of one collection, and a brand of the first; `via` is what a brand inherits through.
    const brands = [{ name: "Brand", via: [] }, { name: "Beta", via: [] }, { name: "Child", via: ["Brand"] }, { name: "Small", via: ["Child", "Brand"] }].slice(0, 1 + int(4));
    vars.forEach((v, i) => {
      if (v.collection === extended && int(2)) v.extensions = brands.filter(() => int(3) > 0).map((b) => over(b.name, values(i, [["S", "T"], ["S"], ["T"], []][int(4)] ?? [])));
    });
    const doc = ds([...cols, ...brands.map((b) => brandOf(b.name, b.via[0] ?? extended, ["S", "T"]))], vars);
    const chain: Chain = Array.from({ length: 6 }, () => ({
      ...(int(3) ? { "data-theme": ["Light", "Dark", "Dim", "Regular", "Compact"][int(5)] ?? "" } : {}),
      ...Object.fromEntries(brands.filter(() => int(3) === 0).map((b) => ["data-theme-" + b.name.toLowerCase(), int(2) ? "S" : "T"])) }));
    // On one element the override whose block comes last wins: the order the variables first use the brand modes in.
    const blocks = vars.flatMap((v) => (v.extensions ?? []).flatMap((e) => (e.overrides ?? []).map((m) => e.collection + m)));
    const pick = (v: Variable, depth: number, seen: string[] = brands.map((b) => b.name)): VariableValue | undefined => {
      const modes = cols.find((c) => c.name === v.collection)?.modes ?? [], base = v.values[modes[0] ?? ""];
      const varies = modes.some((m) => JSON.stringify(v.values[m]) !== JSON.stringify(base));
      for (let d = depth; d >= 0; d--) {
        const at = chain[d] ?? {}, m = at["data-theme"];
        const here = brands.flatMap((b) => { const mode = at["data-theme-" + b.name.toLowerCase()]; return mode !== undefined && seen.includes(b.name) ? [{ ...b, mode }] : []; });
        const [set] = here.flatMap((b) => (v.extensions ?? []).flatMap((e) => (e.collection === b.name && e.overrides?.includes(b.mode) ? [{ rank: blocks.indexOf(b.name + b.mode), raw: e.values?.[b.mode] }] : []))).sort((x, y) => y.rank - x.rank);
        if (set) return set.raw;
        if (m !== undefined && varies && modes.includes(m)) return v.values[m];
        const heir = here.at(-1); // the brand of a brand comes last
        if (heir && v.collection === extended) return pick(v, d, heir.via);
      }
      return base;
    };
    const value = (v: Variable | undefined, depth: number): string => {
      const x = v && pick(v, depth);
      return typeof x === "object" && "aliasOf" in x ? value(vars.find((o) => o.name === x.aliasOf), depth) : String(x);
    };
    const [css, p] = round % 3 === 2 ? [toTailwind(doc).text, "--color-figma-"] : [toCSS(doc), "--"];
    const got = await read(css, chain, vars.map((v) => p + v.name));
    got.forEach((row, depth) => row.forEach((g, i) => { checked++; const want = value(vars[i], depth); if (g !== want) wrong.push(`round ${round}, depth ${depth}, v${i}: ${g}, not ${want}`); }));
  }
  check(`random collections, brands and nesting: every value is the nearest mode's (${checked} read, ${wrong.length} wrong: ${wrong.slice(0, 3).join("; ")})`, wrong.length === 0 && checked === 120 * 6 * 7);
}

const res = resolvePlaywright(ROOT);
const launched = res.ok ? await launch(res, ROOT) : { error: res.reason, hint: "" };
if ("error" in launched) {
  if (process.env.CI === "true") check(`chromium is usable (CI must run this): ${launched.error}`, false);
  else console.log(`SKIPPED (no playwright: ${launched.error.slice(0, 200)})`);
} else {
  const browser: Browser = launched.browser;
  try {
    const page = await browser.newPage();
    await cases(async (css, chain, names) => {
      const attrs = (o: Record<string, string>): string => Object.entries(o).map(([k, v]) => ` ${k}="${v}"`).join("");
      // Tailwind's compiler writes @theme's variables on :root.
      const sheet = css.replace('@import "tailwindcss";', "").replace("@theme {", ":root {");
      await page.setContent(`<!doctype html><html${attrs(chain[0] ?? {})}><head><style>${sheet}</style></head><body data-props="${names.join(" ")}">${chain.slice(1).map((a) => `<div${attrs(a)}>`).join("")}</body></html>`);
      return await page.evaluate<string[][]>('[document.documentElement, ...document.querySelectorAll("div")].map((el) => document.body.dataset.props.split(" ").map((p) => getComputedStyle(el).getPropertyValue(p).trim()))');
    });
    // a string, as above: the tests' types have no DOM
    await calls((values) => page.evaluate<boolean[]>(`${JSON.stringify(values)}.map((v) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(":root { --text: " + v + "; --after: 1; }");
      const { length, 0: rule } = sheet.cssRules;
      return length === 1 && rule.style.getPropertyValue("--text") !== "" && rule.style.getPropertyValue("--after") === "1";
    })`));
  } finally { await browser.close(); }
}
report();

// test/token-renames.test.ts — the note of a tokens run that replaces a file whose names were made before names in other
// scripts kept their letters (#299): design-to-code/token-renames.ts, through the real command. The earlier files are
// written by the command under withNamesBefore(); what they hold is checked against hand-written lines first, so the note
// is compared with names 0.4.0 really wrote. Names are invented.
// Run with:  bun test/token-renames.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { main as tokensMain } from "../design-to-code/tokens.ts";
import { withNamesBefore } from "../design-to-code/token-naming.ts";
import { namesIn, renamesOf } from "../design-to-code/token-renames.ts";
import { check, report } from "./assert.ts";
import { runMainSync } from "./in-process.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "token-renames-"));
let n = 0;
interface Var { name: string; type?: string; collection?: string; key: string; values: Record<string, string | number>; scopes?: string[] }
interface Styles { text?: unknown[]; effect?: unknown[] }
type Collection = { name: string; modes: string[]; default: string };
const ONE: Collection[] = [{ name: "Kit", modes: ["M"], default: "M" }];
const colour = (name: string, hex: string, key: string): Var => ({ name, type: "COLOR", key, values: { M: hex } });
/** A project of its own: a run writes the earlier files, a second one the new ones. `then`: the catalog of the second run. */
function project(vars: Var[], flags: string[], more: { collections?: Collection[]; styles?: Styles; then?: Var[] } = {}) {
  const dir = path.join(tmp, String(++n)), input = path.join(dir, "tokens.json"), out = path.join(dir, "out");
  fs.mkdirSync(dir);
  const put = (list: Var[]): void => fs.writeFileSync(input, JSON.stringify({ collections: more.collections ?? ONE, variables: list.map((v) => ({ type: "FLOAT", collection: "Kit", ...v })) }));
  put(vars);
  if (more.styles?.text) fs.writeFileSync(path.join(dir, "styles.text.json"), JSON.stringify({ styles: more.styles.text }));
  if (more.styles?.effect) fs.writeFileSync(path.join(dir, "styles.effect.json"), JSON.stringify({ styles: more.styles.effect }));
  const run = (): { status: number; err: string } => { const r = runMainSync(tokensMain, [input, out, ...flags], {}); return { status: r.status ?? -1, err: r.err }; };
  const before = withNamesBefore(run);
  const read = (file: string): string => fs.readFileSync(path.join(out, file), "utf8");
  const files = Object.fromEntries(fs.readdirSync(out).filter((f) => fs.statSync(path.join(out, f)).isFile()).map((f) => [f, read(f)]));
  if (more.then) put(more.then);
  const now = run(), again = run();
  return { before, files, now, again, read, out, input, put, run };
}
/** The lines of the note on `file`, without the first. */
function noteOn(err: string, file: string): string[] {
  const lines = err.split("\n"), at = lines.findIndex((l) => l.startsWith("note  ") && l.includes(`${file}' changed`));
  if (at < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) { if (!l.startsWith("      ")) break; out.push(l.trim()); }
  return out;
}
const same = (a: readonly string[], b: readonly string[]): boolean => a.join("\n") === b.join("\n") || (console.error(a.join("\n")), false);

console.log("web:");
{
  const p = project([{ name: "Größe/klein", key: "aaaa0001x", values: { M: 8 } }, colour("Brand/600", "#5b5fc7", "aaaa0002x"), colour("Цвет/Основной", "#112233", "aaaa0003x"), colour("颜色/主要", "#ff3b30", "aaaa0004x")], ["--web", "tailwind", "--also-generic"]);
  check("the earlier files hold what 0.4.0 wrote", ["--Gr--e-klein: 8px;", "---------------: #112233;", "-------: #ff3b30;"].every((l) => p.files["tokens.css"]?.includes(`\n  ${l}\n`))
    && ["--spacing-figma-gr-e-klein: 8px;", "--color-figma-token-aaaa0003: #112233;", "--color-figma-token-aaaa0004: #ff3b30;"].every((l) => p.files["theme.css"]?.includes(`\n  ${l}\n`)));
  check("the earlier run says nothing of names that changed", p.before.status === 0 && !/ changed:/.test(p.before.err));
  check("tokens.css: every renamed token, old name to new", same(noteOn(p.now.err, "tokens.css"), [
    "--Gr--e-klein -> --Größe-klein  ('Größe/klein')", "--------------- -> --Цвет-Основной  ('Цвет/Основной')", "------- -> --颜色-主要  ('颜色/主要')"]));
  check("theme.css: with the key each name really had", same(noteOn(p.now.err, "theme.css"), [
    "--spacing-figma-gr-e-klein -> --spacing-figma-grosse-klein  ('Größe/klein')", "--color-figma-token-aaaa0003 -> --color-figma-tsvet-osnovnoy  ('Цвет/Основной')", "--color-figma-token-aaaa0004 -> --color-figma-u989c8272-u4e3b8981  ('颜色/主要')"]));
  check("it says where else the names are, and which file", /note {2}3 name\(s\) in '[^']*theme\.css' changed: .*plans' codeToken \(design\/plan\/\) and in code-map\.json/.test(p.now.err));
  check("a name that did not change is not listed", !p.now.err.includes("Brand/600"));
  check("the next run says nothing", p.again.status === 0 && !/ changed:/.test(p.again.err));
}
{
  const dir = path.join(tmp, "fresh"), input = path.join(dir, "tokens.json");
  fs.mkdirSync(dir);
  fs.writeFileSync(input, JSON.stringify({ collections: ONE, variables: [{ ...colour("颜色/主要", "#ff3b30", "k"), collection: "Kit" }] }));
  const r = runMainSync(tokensMain, [input, path.join(dir, "out")], {});
  check("a run into an empty folder says nothing", r.status === 0 && !/ changed:/.test(r.err));
}
{
  // one name for several: equal values were written once, under a name that names none of them
  const p = project([colour("颜色/主要", "#ff3b30", "aaaa0001x"), colour("文字/标题", "#ff3b30", "aaaa0002x")], ["--web", "tailwind"]);
  check("an old name that stood for several tokens cannot be replaced: said, with each one's Figma name", p.files["theme.css"]?.includes("--color-figma-token: #ff3b30;") === true && same(noteOn(p.now.err, "theme.css"), [
    "--color-figma-token was one name for 2 tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:", "'颜色/主要' is --color-figma-u989c8272-u4e3b8981", "'文字/标题' is --color-figma-u65875b57-u68079898"]));
  const stays = project([colour("primary", "#ff3b30", "aaaa0001x"), colour("颜色/primary", "#ff3b30", "aaaa0002x")], ["--web", "tailwind"]);
  check("…also when one of them keeps the name", same(noteOn(stays.now.err, "theme.css").slice(1), ["'primary' is --color-figma-primary", "'颜色/primary' is --color-figma-u989c8272-primary"]) && !/ changed:/.test(stays.again.err));
}
{
  // an ASCII name had a key only because a name that lost its letters met it
  const p = project([colour("(primary)", "#111111", "abcd1230x"), colour("颜色/primary", "#222222", "abcd1231x")], ["--web", "tailwind"]);
  check("an ASCII name that loses a key it had for a clash with such a name is listed too", p.files["theme.css"]?.includes("--color-figma-primary-abcd1230: #111111;") === true && same(noteOn(p.now.err, "theme.css"), [
    "--color-figma-primary-abcd1230 -> --color-figma-primary  ('(primary)')", "--color-figma-primary-abcd1231 -> --color-figma-u989c8272-primary  ('颜色/primary')"]));
}
{
  // the catalog changed as well: the file has the name the token had alone
  const p = project([colour("颜色/主要", "#ff3b30", "aaaa0001x")], ["--web", "tailwind"], { then: [colour("颜色/主要", "#ff3b30", "aaaa0001x"), colour("颜色/次要", "#34c759", "aaaa0002x"), colour("Token", "#000000", "aaaa0003x")] });
  check("an old name that a token added since has now: every token it can have been is listed", same(noteOn(p.now.err, "theme.css").slice(1), ["'颜色/主要' is --color-figma-u989c8272-u4e3b8981", "'颜色/次要' is --color-figma-u989c8272-u6b218981", "'Token' is --color-figma-token"]) && !/ changed:/.test(p.again.err));
  // a file that has the new names already, and a token added to it
  p.put([colour("颜色/主要", "#ff3b30", "aaaa0001x"), colour("Token", "#000000", "aaaa0003x"), colour("新", "#123456", "aaaa0009x")]);
  check("…a token added to a file that has the new names already is no renamed one", !/ changed:/.test(p.run().err));
  const q = project([colour("颜色/主要", "#ff3b30", "aaaa0001x")], [], { then: [colour("颜色/主要", "#ff3b30", "aaaa0001x"), colour("Größe", "#34c759", "aaaa0002x")] });
  check("…its real old name is the one listed", same(noteOn(q.now.err, "tokens.css"), ["------- -> --颜色-主要  ('颜色/主要')"]) && !/ changed:/.test(q.again.err));
}
{
  const p = project([{ name: "a", type: "COLOR", collection: "颜色", key: "k1", values: { 浅色: "#ffffff", 深色: "#000000" } }, { name: "b", collection: "Größen", key: "k2", values: { 浅色: 1, 深色: 2 } }], [],
    { collections: [{ name: "颜色", modes: ["浅色", "深色"], default: "浅色" }, { name: "Größen", modes: ["浅色", "深色"], default: "浅色" }] });
  check("a collection's attribute", same(noteOn(p.now.err, "tokens.css"), ["data-theme-collection -> data-theme-u989c8272  ('颜色')", "data-theme-gr-en -> data-theme-grossen  ('Größen')"]));
  check("the resolver's files, and that the old ones are left", noteOn(p.now.err, "tokens.resolver.json").includes("tokens/gr-en.json -> tokens/grossen.json") && /'[^']*tokens\.resolver\.json' changed: .*old ones are still there, delete them:/.test(p.now.err) && !/ changed:/.test(p.again.err));
}

{
  const p = project([{ ...colour("a", "#111111", "k1"), collection: "字体" }, { ...colour("b", "#222222", "k2"), collection: "Tokens" }], [], { collections: [{ name: "字体", modes: ["M"], default: "M" }, { name: "Tokens", modes: ["M"], default: "M" }] });
  check("…but not one that is another collection's now", same(noteOn(p.now.err, "tokens.resolver.json"), ["tokens/tokens-2.json -> tokens/tokens.json", "tokens/tokens.json -> tokens/u5b574f53.json  (the old name is another collection's file now: keep that one)"].reverse()) && p.read("tokens.resolver.json").includes("tokens/tokens.json"));
}

console.log("native:");
{
  const collections = [{ name: "颜色", modes: ["M", "深色"], default: "M" }];
  const vars: Var[] = [{ ...colour("主要", "#ff3b30", "aaaa0001x"), collection: "颜色" }, { ...colour("Größe/klein", "#112233", "aaaa0002x"), collection: "颜色" }, { ...colour("Brand", "#445566", "aaaa0003x"), collection: "颜色" }];
  const styles: Styles = { text: [{ name: "标题", key: "t", font: "思源黑体", size: 20 }], effect: [{ name: "Тень", key: "e", effects: [{ type: "drop_shadow", radius: 4, color: "#000000", offset: { x: 0, y: 1 } }] }] };
  const WANT: Record<string, string[]> = {
    swiftui: ["TokenTokens -> U989c8272Tokens  ('颜色')", "TokenTokens.tokenMode -> U989c8272Tokens.u6df18272  ('颜色, mode 深色')", "TokenTokens.token -> U989c8272Tokens.u4e3b8981  ('主要')", "TokenTokens.grEKlein -> U989c8272Tokens.grosseKlein  ('Größe/klein')",
      "TypographyTokens.token -> TypographyTokens.u68079898  ('标题')", "EffectTokens.token -> EffectTokens.ten  ('Тень')"],
    compose: ["TokenTokens -> U989c8272Tokens  ('颜色')", "LocalTokenTokens -> LocalU989c8272Tokens  ('颜色')", "TokenTokensTokenMode -> U989c8272TokensU6df18272  ('颜色, mode 深色')", "TokenTokens.token -> U989c8272Tokens.u4e3b8981  ('主要')",
      "TokenTokens.grEKlein -> U989c8272Tokens.grosseKlein  ('Größe/klein')", "TypographyTokens.token -> TypographyTokens.u68079898  ('标题')", "family -> u601d6e909ed14f53Family  ('font 思源黑体')", "EffectTokens.token -> EffectTokens.ten  ('Тень')"],
    "react-native": ["tokenTokens -> u989c8272Tokens  ('颜色')", "TokenTokens -> U989c8272Tokens  ('颜色')", "tokenTokens.tokenMode -> u989c8272Tokens.u6df18272  ('颜色, mode 深色')", "tokenTokens.token -> u989c8272Tokens.u4e3b8981  ('主要')",
      "typographyTokens.token -> typographyTokens.u68079898  ('标题')", "effectTokens.token -> effectTokens.ten  ('Тень')"],
  };
  WANT.flutter = WANT.swiftui ?? [];
  for (const [platform, file] of [["swiftui", "DesignTokens.swift"], ["compose", "DesignTokens.kt"], ["flutter", "design_tokens.dart"], ["react-native", "designTokens.ts"]] as const) {
    const p = project(vars, ["--native", platform], { collections, styles });
    const got = noteOn(p.now.err, file), missing = (WANT[platform] ?? []).filter((l) => !got.includes(l));
    check(`${platform}: types, modes, tokens and styles, as the code reads them${missing.length ? ` — missing ${missing.join(" | ")}; got ${got.join(" | ")}` : ""}`, missing.length === 0 && /\btoken\b/.test(p.files[file] ?? "") && !/ changed:/.test(p.again.err));
    check(`${platform}: a member that keeps its own name is not listed: its type is`, !got.some((l) => l.includes("Brand")));
    check(`${platform}: a token comes before the type it is read through`, got.findIndex((l) => /^\w+Tokens -> /.test(l)) > got.findLastIndex((l) => /^\w+\.\w+ -> /.test(l)));
  }
}

console.log("the order of the replacements:");
{
  const r = (figma: string, name: string) => ({ figma, name });
  const got = renamesOf([r("a", "x"), r("b", "x_1")], [r("a", "y"), r("b", "x")], new Set(["x", "x_1"]), new Set(["y", "x"]));
  check("a name that another token takes is replaced first, so nothing is renamed twice", same(got.one.map((x) => `${x.from}>${x.to}`), ["x>y", "x_1>x"]));
  const done = renamesOf([r("a", "x"), r("b", "x_1")], [r("a", "y"), r("b", "x")], new Set(["y", "x"]), new Set(["y", "x"]));
  check("…and once that is done, nothing is said", done.one.length === 0 && done.shared.length === 0);
}
check("a generated file's names: no comment's words, no string's", same([...namesIn('/* --gone */ :root { --a: 1; }\n[data-theme-x="--no"] { --颜色: var(--a); }', "css")].sort(), ["--a", "--颜色", "data-theme-x"]) && !namesIn('val a = "token" // token', "native").has("token"));

fs.rmSync(tmp, { recursive: true, force: true });
report();

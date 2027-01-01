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
import { namesIn, renameNote, renamesOf } from "../design-to-code/token-renames.ts";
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
function project(vars: Var[], flags: string[], more: { collections?: Collection[]; styles?: Styles; then?: Var[]; thenStyles?: Styles } = {}) {
  const dir = path.join(tmp, String(++n)), input = path.join(dir, "tokens.json"), out = path.join(dir, "out");
  fs.mkdirSync(dir);
  const put = (list: Var[]): void => fs.writeFileSync(input, JSON.stringify({ collections: more.collections ?? ONE, variables: list.map((v) => ({ type: "FLOAT", collection: "Kit", ...v })) }));
  put(vars);
  const style = (styles?: Styles): void => { for (const k of ["text", "effect"] as const) if (styles?.[k]) fs.writeFileSync(path.join(dir, `styles.${k}.json`), JSON.stringify({ styles: styles[k] })); };
  style(more.styles);
  const run = (): { status: number; err: string } => { const r = runMainSync(tokensMain, [input, out, ...flags], {}); return { status: r.status ?? -1, err: r.err }; };
  const before = withNamesBefore(run);
  const read = (file: string): string => fs.readFileSync(path.join(out, file), "utf8");
  const files = Object.fromEntries(fs.readdirSync(out).filter((f) => fs.statSync(path.join(out, f)).isFile()).map((f) => [f, read(f)]));
  if (more.then) put(more.then);
  style(more.thenStyles);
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
  check("an old name that a token added since has now: it was the token whose value the file gives it", same(noteOn(p.now.err, "theme.css"), ["--color-figma-token -> --color-figma-u989c8272-u4e3b8981  ('颜色/主要')"]) && !/ changed:/.test(p.again.err));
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

console.log("a file that holds no old name:");
{
  // written by the version that keeps the letters, then a token that is not in English is added. `old`: is the first file the earlier version's?
  const added = (first: Var[], then: Var[], flags: string[], more: { collections?: Collection[]; styles?: Styles; old?: boolean } = {}) => {
    const p = project(first, flags, more);
    fs.rmSync(p.out, { recursive: true });
    p.put(first);
    if (more.old) withNamesBefore(p.run); else p.run();
    p.put(then);
    return p.run().err;
  };
  const brand = colour("Brand", "#111111", "aaaa0001x"), zh = colour("颜色/Brand", "#222222", "aaaa0002x"), TW = ["--web", "tailwind", "--also-generic"];
  const NATIVE = ["swiftui", "compose", "flutter", "react-native"].map((p) => ["--native", p]);
  for (const flags of [TW, ...NATIVE]) {
    check(`${flags[1]}: a token added beside an English one of the same last word is no renamed one`, !/ changed:/.test(added([brand], [brand, zh], flags)));
    check(`${flags[1]}: …nor with the same value`, !/ changed:/.test(added([brand], [brand, { ...zh, values: { M: "#111111" } }], flags)));
    check(`${flags[1]}: …nor one that was \`token\`, beside a token of that name`, !/ changed:/.test(added([colour("Token", "#111111", "aaaa0001x")], [colour("Token", "#111111", "aaaa0001x"), colour("颜色", "#222222", "aaaa0002x")], flags)));
    check(`${flags[1]}: …nor one that has its new name already, when an English one of its earlier name is gone`, !/ changed:/.test(added([colour("颜色", "#222222", "aaaa0002x"), colour("Token", "#111111", "aaaa0001x")], [colour("颜色", "#222222", "aaaa0002x")], flags)));
    check(`${flags[1]}: …nor an English one that has a key from now on`, !/ changed:/.test(added([colour("Grosse!", "#111111", "aaaa0001x")], [colour("Grosse!", "#111111", "aaaa0001x"), colour("Größe", "#222222", "aaaa0002x"), colour("颜色/Grosse", "#333333", "aaaa0003x")], flags)));
    check(`${flags[1]}: …nor beside others that have their new names`, !/ changed:/.test(added([brand, colour("é", "#333333", "aaaa0003x")], [brand, colour("é", "#333333", "aaaa0003x"), zh, colour("颜色/e", "#444444", "aaaa0004x")], flags)));
  }
  for (const flags of NATIVE) check(`${flags[1]}: …nor one that was a word of the language`, !/ changed:/.test(added([brand], [brand, colour("颜色/color", "#222222", "aaaa0002x"), colour("颜色/size", "#222222", "aaaa0003x")], flags, { styles: { effect: [{ name: "Card", key: "e", effects: [{ type: "drop_shadow", radius: 4, color: "#000000", offset: { x: 0, y: 1 } }] }] } })));
  const collections = [{ name: "Größen", modes: ["M", "D"], default: "M" }, { name: "Gr en", modes: ["M", "D"], default: "M" }];
  const en = { name: "b", collection: "Gr en", key: "k2", values: { M: 1, D: 2 } }, de = { name: "a", collection: "Größen", key: "k1", values: { M: 1, D: 3 } };
  const p = project([en, de], [], { collections });
  fs.rmSync(p.out, { recursive: true });
  fs.writeFileSync(p.input, JSON.stringify({ collections: collections.slice(1), variables: [{ type: "FLOAT", ...en }] }));
  p.run();
  p.put([de, en]);
  check("a collection added beside one its name met is no renamed one", !/ changed:/.test(p.run().err));
  // …and the earlier version's file, changed in the same way, still gives its real renames
  const real = noteOn(added([brand, colour("Größe", "#333333", "aaaa0003x")], [brand, colour("Größe", "#333333", "aaaa0003x"), zh], TW, { old: true }), "theme.css");
  check(`a real old file with an added token lists the renamed one alone (${real.join(" | ")})`, same(real, ["--color-figma-gr-e -> --color-figma-grosse  ('Größe')"]));
  const both = noteOn(added([brand, zh, colour("Größe", "#333333", "aaaa0003x")], [brand, zh, colour("Größe", "#333333", "aaaa0003x"), colour("New", "#999999", "aaaa0009x")], ["--native", "swiftui"], { old: true }), "DesignTokens.swift");
  check(`…natively, a renamed one that met an English name, by its comment (${both.join(" | ")})`, both.includes("KitTokens.grE -> KitTokens.grosse  ('Größe')") && both.includes("KitTokens.brand_aaaa0002 -> KitTokens.u989c8272Brand  ('颜色/Brand')"));
}
{
  // A collection whose earlier type name is the name the styles' type has: 'Effect é' was EffectTokens, and is
  // EffectETokens beside the effect styles' EffectTokens in a file of this version. A style removed since (another
  // catalog) must not make that file's EffectTokens read as the collection's old name: renaming it breaks the styles.
  const shadow = [{ type: "drop_shadow", radius: 4, color: "#000000", offset: { x: 0, y: 1 } }];
  const styleOf: Record<"effect" | "text", (name: string) => unknown> = { effect: (name) => ({ name, key: "s" + name.codePointAt(0), effects: shadow }), text: (name) => ({ name, key: "s" + name.codePointAt(0), font: "Inter", size: 12 }) };
  const removed = (kind: "effect" | "text", collection: string, flags: string[], old: boolean): string[] => {
    const vars = [{ name: "Grosse", collection, key: "v1", values: { M: 1 } }, { name: "正文", collection, key: "v2", values: { M: 2 } }];
    const p = project(vars, flags, { collections: [{ name: collection, modes: ["M"], default: "M" }], styles: { [kind]: ["é", "正文"].map(styleOf[kind]) } });
    fs.rmSync(p.out, { recursive: true });
    if (old) withNamesBefore(p.run); else p.run();
    fs.writeFileSync(path.join(path.dirname(p.input), `styles.${kind}.json`), JSON.stringify({ styles: ["正文"].map(styleOf[kind]) }));
    return p.run().err.split("\n").filter((l) => / changed:|->| was one name/.test(l)).map((l) => l.trim().replace(/^note .* changed: .*$/, "note"));
  };
  for (const [platform, type] of [["compose", "EffectTokens"], ["swiftui", "EffectTokens"], ["flutter", "EffectTokens"], ["react-native", "effectTokens"]] as const) {
    const flags = ["--native", platform], to = type.replace("Tokens", "ETokens");
    // Not for React Native: its file never had the wrong line, so the two checks would say nothing there.
    if (platform !== "react-native") {
      const fresh = removed("effect", "Effect é", flags, false);
      check(`${platform}: a collection named like the effect styles' type, a style removed since: this version's file has no renamed name (${fresh.join(" | ")})`, fresh.length === 0);
      const text = removed("text", "Typography é", flags, false);
      check(`${platform}: …nor one named like the text styles' type (${text.join(" | ")})`, text.length === 0);
    }
    const real = removed("effect", "Effect é", flags, true);
    check(`${platform}: …and the earlier version's file still gives the collection's type and its token (${real.join(" | ")})`,
      same(real, ["note", `${type}.token -> ${to}.u6b636587  ('正文')`, `${type} -> ${to}  ('Effect é')`]));
  }
  // The other way round: two collections, and the second has the name now that the first had. The earlier file has that
  // name, which does not make it a file of this version: the second one's type is still listed (its earlier name,
  // TypographyTokens2, is the text styles' type now).
  const two = [{ name: "Typography é", modes: ["M"], default: "M" }, { name: "Typography", modes: ["M"], default: "M" }];
  const p = project([{ name: "★", collection: "Typography é", key: "v1", values: { M: 1 } }, { name: "正文", collection: "Typography", key: "v2", values: { M: 2 } }], ["--native", "swiftui"],
    { collections: two, styles: { effect: ["Card"].map(styleOf.effect) }, thenStyles: { effect: ["Card", "Card 2"].map(styleOf.effect) } });
  const lines = noteOn(p.now.err, "DesignTokens.swift");
  check(`a collection that takes the name another had is still listed over the earlier version's file (${lines.join(" | ")})`,
    lines.includes("TypographyTokens -> TypographyETokens  ('Typography é')") && lines.includes("TypographyTokens2 -> TypographyTokens  ('Typography')"));
}
{
  const p = project([colour("(a)", "#111111", "k1"), colour("a", "#111111", "k2"), colour("é/a", "#111111", "k3")], ["--web", "tailwind"]);
  check("a name that stood for several gives every one of them, also two that have one new name", same(noteOn(p.now.err, "theme.css"), ["--color-figma-a was one name for 3 tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:", "'(a)' is --color-figma-a", "'a' is --color-figma-a", "'é/a' is --color-figma-e-a"]) && /note {2}3 name\(s\)/.test(p.now.err));
  const twins = project([colour("é/a", "#111111", "k1"), colour("é-a", "#111111", "k2")], ["--web", "tailwind"]);
  check("…and so does a plain rename", same(noteOn(twins.now.err, "theme.css"), ["--color-figma-a -> --color-figma-e-a  ('é/a', 'é-a')"]));
}
{
  const p = project([], ["--native", "swiftui"], { styles: { text: [{ name: "标题", key: "t", font: "Inter", size: 20 }] } });
  check("a catalog where only the styles are not in English", same(noteOn(p.now.err, "DesignTokens.swift"), ["TypographyTokens.token -> TypographyTokens.u68079898  ('标题')"]) && !/ changed:/.test(p.again.err));
}

console.log("--check:");
{
  const vars = [colour("Brand", "#111111", "aaaa0001x"), colour("颜色/主要", "#ff3b30", "aaaa0002x"), colour("Größe", "#34c759", "aaaa0003x")];
  const styles: Styles = { text: [{ name: "标题", key: "t", font: "Inter", size: 20 }] };
  const NOTE = /^note {2}(\d+) name\(s\) in \S+ are spelled as in 0\.4\.0 and earlier, .*: a new run renames them\. Write it over this file .* list each old name with its new one/m;
  for (const [file, flags, n] of [["tokens.css", [], "2"], ["theme.css", ["--web", "tailwind"], "2"], ["DesignTokens.swift", ["--native", "swiftui"], "3"], ["DesignTokens.kt", ["--native", "compose"], "3"], ["design_tokens.dart", ["--native", "flutter"], "3"], ["designTokens.ts", ["--native", "react-native"], "3"]] as const) {
    const p = project(vars, [...flags], { styles }), at = path.join(p.out, "moved" + path.extname(file));
    const go = (text: string) => { fs.writeFileSync(at, text); return runMainSync(tokensMain, [p.input, "--check", at], {}); };
    const old = go(p.files[file] ?? ""), now = go(p.read(file));
    check(`${file}: a current file with the earlier names is current, and a note says a new run renames them (${old.status}, ${old.err})`, old.status === 0 && /^current /.test(old.out) && NOTE.exec(old.err)?.[1] === n);
    check(`${file}: …and one with the new names has no such note`, now.status === 0 && !NOTE.test(now.err));
    p.put([...vars.slice(1), colour("Brand", "#222222", "aaaa0001x")]);
    const stale = go(p.files[file] ?? "");
    check(`${file}: a stale one says both`, stale.status === 1 && /^stale /m.test(stale.err) && NOTE.test(stale.err));
  }
  const en = project(vars.slice(0, 1), []);
  check("a catalog in English: no note", !NOTE.test(runMainSync(tokensMain, [en.input, "--check", path.join(en.out, "tokens.css")], {}).err));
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

console.log("a catalog that changed since the earlier file was written:");
{
  const FILES = [["swiftui", "DesignTokens.swift", "KitTokens"], ["compose", "DesignTokens.kt", "KitTokens"], ["flutter", "design_tokens.dart", "KitTokens"], ["react-native", "designTokens.ts", "kitTokens"]] as const;
  const e = colour("é", "#111111", "aaaa0001x"), star = colour("★", "#222222", "aaaa0002x"), zc = colour("主要/Цвет", "#333333", "aaaa0003x"), en = colour("Grosse", "#444444", "aaaa0004x");
  const primary = colour("(primary)", "#111111", "aaaa0001x"), de = colour("Größe", "#555555", "aaaa0005x");
  const three = [colour("٥", "#111111", "abc01400x"), colour("★/Token", "#222222", "abc01403x"), colour("!!!/n5", "#333333", "abc01405x")];
  for (const [platform, file, t] of FILES) {
    const flags = ["--native", platform];
    // the catalog's hash is the same in any order, a native name is not: the first of two that meet has the name without a key
    const order = project([zc, star, en], flags, { then: [star, zc, en] }), o = noteOn(order.now.err, file);
    check(`${platform}: the same tokens in another order: each old name is the one its comment has in the file (${o.join(" | ")})`,
      /\btoken\b.*\/\/ 主要\/Цвет/.test(order.files[file] ?? "") && same([...o].sort(), [`${t}.token -> ${t}.u4e3b8981Tsvet  ('主要/Цвет')`, `${t}.token_aaaa0002 -> ${t}.u2605  ('★')`]) && !/ changed:/.test(order.again.err));
    const gone = noteOn(project([e, star, en], flags, { then: [star, en] }).now.err, file);
    check(`${platform}: a token that is not in English is gone: the name it had is not given to the next one (${gone.join(" | ")})`, same(gone, [`${t}.token_aaaa0002 -> ${t}.u2605  ('★')`]));
    const met = noteOn(project([primary, de], flags, { then: [primary, de, colour("primary", "#666666", "aaaa0006x")] }).now.err, file);
    check(`${platform}: an English token added under the name another had: that name was one token's (${met.join(" | ")})`, same([...met].sort(), [`${t}.grE -> ${t}.grosse  ('Größe')`, `${t}.primary -> ${t}.primary_aaaa0001  ('(primary)')`]));
    const more = noteOn(project(three, flags, { then: [...three, colour("Zeta", "#444444", "abc01409x")] }).now.err, file);
    check(`${platform}: a token added beside three that take each other's names: all three are listed (${more.join(" | ")})`, same([...more].sort(), [`${t}.n5 -> ${t}.n5_abc01405  ('!!!/n5')`, `${t}.token -> ${t}.n5  ('٥')`, `${t}.token_abc01403 -> ${t}.token  ('★/Token')`]));
    // equal tokens were written once, under the comment of the first: the other is found by the name both had
    const twins = [colour("é/a", "#222222", "aaaa0001x"), colour("a", "#222222", "aaaa0002x"), en];
    const both = noteOn(project(twins, flags, { then: [en, ...twins] }).now.err, file);
    check(`${platform}: two equal tokens that were written once are still given together (${both.join(" | ")})`, same(both, [`${t}.a was one name for 2 tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:`, `'é/a' is ${t}.eA`, `'a' is ${t}.a`]));
    // a comment counts for the token of the type it is written in: another type, or a style, can have a member of that name
    const TWO: Collection[] = [...ONE, { name: "Pack", modes: ["M"], default: "M" }], p = t.replace(/kit/i, (k) => (k === "Kit" ? "Pack" : "pack"));
    const inPack = (name: string, hex: string, key: string): Var => ({ ...colour(name, hex, key), collection: "Pack" });
    const pStar = inPack("★", "#777777", "bbbb0003x"), zh = colour("主要", "#333333", "aaaa0003x"), pZh = inPack("主要", "#888888", "bbbb0004x");
    const twoTypes = noteOn(project([e, star, pStar], flags, { collections: TWO, then: [star, pStar] }).now.err, file);
    check(`${platform}: the same Figma name in two types, and the token before one of them is gone: each type's own comment decides (${twoTypes.join(" | ")})`,
      same([...twoTypes].sort(), [`${t}.token_aaaa0002 -> ${t}.u2605  ('★')`, `${p}.token -> ${p}.u2605  ('★')`].sort()));
    // (a type with modes is laid out another way: React Native's comments are in `interface KitTokens`, read through `kitTokens`)
    const modes = (v: Var): Var => ({ ...v, values: { L: String(v.values.M), D: "#000000" } }), LD = TWO.map((c) => ({ ...c, modes: ["L", "D"], default: "L" }));
    const twoModes = noteOn(project([e, star, pStar].map(modes), flags, { collections: LD, then: [star, pStar].map(modes) }).now.err, file);
    check(`${platform}: …and in two types that have modes (${twoModes.join(" | ")})`, same([...twoModes].sort(), [`${t}.token_aaaa0002 -> ${t}.u2605  ('★')`, `${p}.token -> ${p}.u2605  ('★')`].sort()));
    const body = colour("正文", "#333333", "aaaa0003x"), typo = t.replace(/kit/i, (k) => (k === "Kit" ? "Typography" : "typography")), fx = t.replace(/kit/i, (k) => (k === "Kit" ? "Effect" : "effect"));
    const text = noteOn(project([e, body, en], flags, { styles: { text: [{ name: "正文", key: "t1", font: "Inter", size: 14 }] }, then: [body, en] }).now.err, file);
    check(`${platform}: a variable beside a text style of the same name, the token before it gone: the style's comment is not the variable's (${text.join(" | ")})`,
      same([...text].sort(), [`${t}.token_aaaa0003 -> ${t}.u6b636587  ('正文')`, `${typo}.token -> ${typo}.u6b636587  ('正文')`].sort()));
    const shadow = { name: "正文", key: "e1", effects: [{ type: "drop_shadow", radius: 4, color: "#000000", offset: { x: 0, y: 1 } }] };
    const effect = noteOn(project([e, body, en], flags, { styles: { effect: [shadow] }, then: [body, en] }).now.err, file);
    check(`${platform}: …and beside an effect style of the same name (${effect.join(" | ")})`,
      same([...effect].sort(), [`${t}.token_aaaa0003 -> ${t}.u6b636587  ('正文')`, `${fx}.token -> ${fx}.u6b636587  ('正文')`].sort()));
    const reorder = project([zh, star, pStar, pZh], flags, { collections: TWO, then: [star, zh, pStar, pZh] }), ro = noteOn(reorder.now.err, file);
    check(`${platform}: the same catalog with one type's tokens in another order, beside a type with the same names: each old name is one token's (${ro.join(" | ")})`,
      same([...ro].sort(), [`${t}.token -> ${t}.u4e3b8981  ('主要')`, `${t}.token_aaaa0002 -> ${t}.u2605  ('★')`, `${p}.token -> ${p}.u2605  ('★')`, `${p}.token_bbbb0004 -> ${p}.u4e3b8981  ('主要')`].sort()) && !/ changed:/.test(reorder.again.err));
    // a comment is the name alone, or the name and what the writer adds to a style's: not any comment that starts with the name
    for (const sep of ["—", "·"]) {
      const longer = noteOn(project([colour(`é ${sep} ★`, "#222222", "aaaa0002x"), colour("é", "#555555", "aaaa0005x"), en], flags, { then: [colour("é", "#555555", "aaaa0005x"), en] }).now.err, file);
      check(`${platform}: a token whose name starts with another's and ' ${sep} ' is gone: its comment is not the other's (${longer.join(" | ")})`, same(longer, [`${t}.token_aaaa0005 -> ${t}.e  ('é')`]));
    }
    // a type's name now can be the name another type had: each name of a token is read under the type of its own set
    const rn = platform === "react-native", T = (type: string): string => (rn ? type.charAt(0).toLowerCase() + type.slice(1) : type);
    for (const [first, second] of [["颜色 Color", "Color"], ["颜色", "Token"]] as const) {
      const cols: Collection[] = [first, second].map((name) => ({ name, modes: ["M"], default: "M" })), now1 = T(`U989c8272${first === "颜色" ? "" : "Color"}Tokens`), t1 = T(`${second}Tokens`), t2 = T(`${second}Tokens2`);
      const a: Var = { ...colour("主要", "#111111", "aaaa0001x"), collection: first }, gone2: Var = { ...colour("é", "#222222", "bbbb0001x"), collection: second }, b: Var = { ...colour("主要", "#333333", "bbbb0002x"), collection: second };
      const taken = noteOn(project([a, gone2, b], flags, { collections: cols, then: [a, b] }).now.err, file);
      check(`${platform}: collections '${first}' and '${second}', the second's type now named as the first's was, and the token before one is gone: the old name is the one under its own earlier type (${taken.join(" | ")})`,
        same([...taken].sort(), [`${t1}.token -> ${now1}.u4e3b8981  ('主要')`, `${t1} -> ${now1}  ('${first}')`, `${t2}.token_bbbb0002 -> ${t1}.u4e3b8981  ('主要')`, `${t2} -> ${t1}  ('${second}')`].sort()));
    }
    const fxCol: Collection[] = [{ name: "Effect é", modes: ["M"], default: "M" }], inFx = (v: Var): Var => ({ ...v, collection: "Effect é" });
    const shadows = ["é", "正文"].map((name, i) => ({ name, key: `e${i}`, effects: [{ type: "drop_shadow", radius: 2 + i, color: "#000000", offset: { x: 0, y: 1 } }] }));
    const beside = noteOn(project([inFx(en), inFx(body)], flags, { collections: fxCol, styles: { effect: shadows }, thenStyles: { effect: shadows.slice(1) } }).now.err, file);
    check(`${platform}: a collection whose type was named as the effect styles' type is now, and the style before one is gone: the collection's token of that name is not given as the style's (a style that takes the name of one before it is not listed) (${beside.join(" | ")})`,
      same([...beside].sort(), [`${T("EffectTokens")}.token -> ${T("EffectETokens")}.u6b636587  ('正文')`, `${T("EffectTokens")} -> ${T("EffectETokens")}  ('Effect é')`].sort()));
  }
  const web = project([primary, de], ["--web", "tailwind"], { then: [primary, de, colour("primary", "#666666", "aaaa0006x")] });
  const lines = noteOn(web.now.err, "theme.css");
  check(`theme.css: an English token added under the name another had: that name was one token's (${lines.join(" | ")})`, same([...lines].sort(), ["--color-figma-gr-e -> --color-figma-grosse  ('Größe')", "--color-figma-primary -> --color-figma-primary-aaaa0001  ('(primary)')"]) && /note {2}2 name\(s\)/.test(web.now.err));
}

console.log("the order of the replacements:");
{
  const r = (figma: string, name: string) => ({ figma, name });
  const names = (list: string[]) => new Map(list.map((x): [string, string[]] => [x, []]));
  /** Every old name with its new ones, one string per group: what replaces it in the code, in the order given. */
  const order = (before: string[], now: string[], sameCatalog = true): string[] =>
    renamesOf(before.map((x, i) => r(`é${i}`, x)), now.map((x, i) => r(`é${i}`, x)), names(before), names(now), sameCatalog).map((g) => g.map((x) => `${x.from}>${x.now.map((y) => y.to).join("|")}`).join(" & "));
  for (const catalog of [true, false]) {
    check(`a name that another token takes is replaced first, so nothing is renamed twice (${catalog ? "the same" : "another"} catalog)`, same(order(["x_1", "x"], ["x", "y"], catalog), ["x>y", "x_1>x"]));
    check("…a chain, from its end", same(order(["x_3", "x_2", "x_1", "x"], ["x_2", "x_1", "x", "y"], catalog), ["x>y", "x_1>x", "x_2>x_1", "x_3>x_2"]));
  }
  check("…and once that is done, nothing is said", [true, false].every((c) => renamesOf([r("a", "x"), r("b", "x_1")], [r("a", "y"), r("b", "x")], names(["y", "x"]), names(["y", "x"]), c).length === 0));
  check("a name that stood for several comes after the one its new name was", same(order(["s", "s", "a"], ["a", "b", "c"]), ["a>c", "s>a|b"]));
  check("two that swap their names are one group", same(order(["x", "y", "z"], ["y", "x", "w"]), ["x>y & y>x", "z>w"]));
  check("a token before its type, and before a type that takes the name of its own", same(order(["A", "B", "A.x", "B.y"], ["B", "C", "B.x", "C.z"]), ["B.y>C.z", "B>C", "A.x>B.x", "A>B"]));
  const swap = renameNote("f.css", "css", renamesOf([r("a", "x"), r("b", "y"), r("c", "z")], [r("a", "y"), r("b", "x"), r("c", "w")], names(["x", "y", "z"]), names(["x", "y", "w"]), true));
  check("…and the note says that no order is safe for them", swap.length === 6 && /^ {6}The next 2 old names are also new names of each other, so no order is safe\. Change all of them in one step, or give each a name of its own first \(x, y\):$/.test(swap[1] ?? "") && same(swap.slice(2), ["        x -> y  ('a')", "        y -> x  ('b')", "      Then:", "        z -> w  ('c')"]));
  // a real run: 'a' is a name of three tokens' and the new name of one of them
  const vars = [["é", "#111111"], ["e", "#222222"], ["(a)", "#333333"], ["é/a", "#222222"], ["a", "#222222"]].map(([name = "", hex = ""], i) => colour(name, hex, `k100000${i}`));
  const lines = noteOn(project(vars, ["--native", "react-native"]).now.err, "designTokens.ts");
  check(`a name in the list for several is replaced before it is given again (${lines.join(" | ")})`, same(lines, ["kitTokens.a -> kitTokens.a_k1000002  ('(a)')", "kitTokens.a_k1000003 was one name for 2 tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:", "'é/a' is kitTokens.eA", "'a' is kitTokens.a", "Then:", "kitTokens.token -> kitTokens.e_k1000000  ('é')"]));
}
check("a generated file's names: no comment's words, no string's", same([...namesIn('/* --gone */ :root { --a: 1; }\n[data-theme-x="--no"] { --颜色: var(--a); }', "css").keys()].sort(), ["--a", "--颜色", "data-theme-x"]) && !namesIn('val a = "token" // token', "native").has("token"));
check("…with what it says of each: a property's values, a native name's comment", namesIn(':root { --a: "x; y", 1px /* no */; }\n[data-m="D"] { --a: 2px; }', "css").get("--a")?.join("|") === '"x; y", 1px|2px'
  && same([...namesIn("  // 标题\n  val a = f(\n  val b: Color, // 颜色/主要\n  /** Тень — drop shadows */\n  c: 1,\n  d\n", "native")].filter(([k]) => /^[abcd]$/.test(k)).map(([k, v]) => `${k}=${v.join("+")}`), ["a=标题", "b=颜色/主要", "c=Тень — drop shadows", "d="]));

fs.rmSync(tmp, { recursive: true, force: true });
report();

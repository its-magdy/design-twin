// test/tokens-cli.test.ts — the tokens.js CLI's provenance line + --check and --lookup <#hex>.
// Fixture: invented catalogs (Acme Kit). The first runs are real subprocesses, so the exit codes are the ones a user
// sees; the rest call tokens.ts's main in-process (test/cli-runner.ts; DT_SPAWN=1 spawns every run).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { main as tokensMain, STALE_TMP_MS, writeTogether } from "../design-to-code/tokens.ts";
import { check as ok, report } from "./assert.ts";
import { cliRunner } from "./cli-runner.ts";

const SCRIPT = path.join(import.meta.dirname, "..", "design-to-code", "tokens.ts");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tokens-cli-"));
const tokens = cliRunner(SCRIPT, tokensMain);
const run = (cwd: string, ...args: string[]): { status: number | null; out: string; err: string } => {
  const r = tokens(args, { cwd });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const readOr = (f: string): string => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return `<unreadable: ${e instanceof Error ? e.message : String(e)}>`; } };

type V = { name: string; type: "COLOR" | "FLOAT"; collection: string; tier: "primitive" | "semantic"; values: Record<string, string | number | { aliasOf: string }>; key: string };
const prim = (name: string, hex: string, key: string): V => ({ name, type: "COLOR", collection: "Primitives", tier: "primitive", values: { "Mode 1": hex }, key });
const catalog = (variables: V[], extra: Record<string, unknown> = {}): string => JSON.stringify({
  exportedAt: "2026-10-01T00:00:00.000Z",
  collections: [{ name: "Primitives", modes: ["Mode 1"], default: "Mode 1", theming: false }, { name: "Theme", modes: ["Light", "Dark"], default: "Light", theming: true }],
  variables, ...extra,
}, null, 2);
const BASE: V[] = [prim("Y/500", "#ffbc1c", "k1"), prim("Y/600", "#e0a000", "k2")];

// ---------- provenance line + --check ----------
console.log("tokens CLI — provenance line in every generated file, --check:");
{
  const dir = path.join(tmp, "a"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json");
  fs.writeFileSync(vars, catalog(BASE));
  const g = run(dir, vars, "out", "--web", "tailwind", "--also-generic");
  const theme = readOr(path.join(dir, "out", "theme.css")), css = readOr(path.join(dir, "out", "tokens.css"));
  const LINE = /^\/\* designtwin-source: [^/ ]+\/variables\.json · 2 variables · sha256 [0-9a-f]{12} \*\/\n/;
  ok("theme.css starts with the source line (input, count, 12-hex hash)", g.status === 0 && LINE.test(theme) && /@import "tailwindcss"/.test(theme));
  ok("tokens.css starts with the same line", LINE.test(css) && css.includes(":root {"));
  const lineOf = (t: string): string => (LINE.exec(t) ?? [""])[0];
  ok("both files carry the SAME line", lineOf(theme) !== "" && lineOf(theme) === lineOf(css));
  const nat = run(dir, vars, "outn", "--native", "swiftui");
  const swiftFile = fs.existsSync(path.join(dir, "outn")) ? fs.readdirSync(path.join(dir, "outn")).find((f) => f.endsWith(".swift")) : undefined;
  const swiftText = swiftFile ? readOr(path.join(dir, "outn", swiftFile)) : "<no .swift file written>";
  ok("a native file starts with a // source line (with the style files beside it: none here, 0 styles)", nat.status === 0 && /^\/\/ designtwin-source: [^/ ]+\/variables\.json · 2 variables · sha256 [0-9a-f]{12} · 0 styles · sha256 [0-9a-f]{12}\n/.test(swiftText));

  const theme1 = path.join(dir, "out", "theme.css");
  const fresh = run(dir, vars, "--check", theme1);
  ok("--check on a fresh theme.css exits 0 and writes nothing", fresh.status === 0 && /current/.test(fresh.out) && readOr(theme1) === theme);

  // a pull merges a third variable into variables.json
  fs.writeFileSync(vars, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
  const stale = run(dir, vars, "--check", theme1);
  ok("after a variable is added --check exits 1 and names 2 -> 3", stale.status === 1 && /2 variables/.test(stale.err) && /now has 3/.test(stale.err) && /re-run/.test(stale.err));
  ok("the stale message prints a real command (this script's path), not a placeholder",
    stale.err.includes(SCRIPT) || stale.err.includes(path.basename(SCRIPT)));

  // same content, reordered + new exportedAt + a hygiene/_slices note -> still current
  fs.writeFileSync(vars, JSON.stringify({
    exportedAt: "2027-01-01T00:00:00.000Z", hygiene: ["something new"], _slices: [{ screen: "S", at: "2027-01-01", variables: 2, collections: 2 }],
    variables: [{ ...BASE[1], values: { "Mode 1": "#e0a000" } }, BASE[0]],
    collections: [{ theming: true, default: "Light", modes: ["Light", "Dark"], name: "Theme" }, { default: "Mode 1", name: "Primitives", theming: false, modes: ["Mode 1"] }],
  }));
  const same = run(dir, vars, "--check", theme1);
  ok("reordered variables / collections, a new exportedAt and _slices keep the hash: --check exits 0", same.status === 0);
  // a changed VALUE changes it, count unchanged
  fs.writeFileSync(vars, catalog([prim("Y/500", "#ffbc1d", "k1"), BASE[1] as V]));
  const val = run(dir, vars, "--check", theme1);
  ok("one changed value (same count) is stale", val.status === 1 && /2 variables/.test(val.err));

  const bare = path.join(dir, "bare.css");
  fs.writeFileSync(bare, '@import "tailwindcss";\n@theme {\n  --color-figma-y-500: #ffbc1c;\n}\n');
  const none = run(dir, vars, "--check", bare);
  ok("a theme.css without the line: exit 2, 'regenerate once'", none.status === 2 && /regenerate once/.test(none.err));
  const missing = run(dir, vars, "--check", path.join(dir, "nope.css"));
  ok("a missing generated file: exit 2, a sentence not a stack", missing.status === 2 && /could not be read/.test(missing.err) && !/at .*\.ts:\d+/.test(missing.err));
  ok("--check is a registered flag (usage lists it)", /--check/.test(run(dir, "--help").out));
}
{
  // a theme generated from the library tokens.json, checked against the narrower per-screen
  // variables.json, is not "stale" — --check names the recorded source and never says to regenerate from this one.
  const dir = path.join(tmp, "l6"); fs.mkdirSync(path.join(dir, "lib"), { recursive: true });
  const lib = path.join(dir, "lib", "tokens.json"), vars = path.join(dir, "variables.json");
  fs.writeFileSync(lib, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
  fs.writeFileSync(vars, catalog(BASE));
  const g = run(dir, lib, "out", "--web", "tailwind");
  const theme = path.join(dir, "out", "theme.css");
  const other = run(dir, vars, "--check", theme);
  ok(`--check against a different source names the recorded one and exits 2, not "stale" (got ${other.status}: ${other.err.trim()})`,
    g.status === 0 && other.status === 2 && /generated from lib\/tokens\.json, not l6\/variables\.json/.test(other.err) && !/^stale/m.test(other.err) && !/re-run/.test(other.err));
  const right = run(dir, lib, "--check", theme);
  ok("control: the recorded source itself is current", right.status === 0);
  fs.copyFileSync(lib, path.join(dir, "copy.json"));
  ok("control: another name with the SAME content is still current (the hash decides first)", run(dir, path.join(dir, "copy.json"), "--check", theme).status === 0);
}

if (process.platform !== "win32") {
  // The provenance line carries the source name as commentText wrote it (a `*/` in a directory name becomes `* /`), so
  // --check compares the input's name the same way: the same file with a changed catalog is "stale" (1), not "other source".
  const dir = path.join(tmp, "star"); fs.mkdirSync(path.join(dir, "kit*"), { recursive: true });
  const vars = path.join(dir, "kit*", "variables.json");
  fs.writeFileSync(vars, catalog(BASE));
  const g = run(dir, vars, "out", "--web", "tailwind");
  const theme = path.join(dir, "out", "theme.css");
  ok("a directory name ending in * is written into the provenance line as '* /'", g.status === 0 && readOr(theme).includes("kit* /variables.json"));
  fs.writeFileSync(vars, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
  const stale = run(dir, vars, "--check", theme);
  ok(`--check on the same file with a changed catalog exits 1 'stale' though the recorded name was rewritten (got ${stale.status}: ${stale.err.trim()})`,
    stale.status === 1 && /^stale/m.test(stale.err) && !/other source/.test(stale.err));
}

{
  // two files named tokens.json (the design-system's and a library's) are told apart by the recorded
  // parent directory, so a library theme checked against the design-system one is "other source", never "stale".
  const dir = path.join(tmp, "l2"); fs.mkdirSync(path.join(dir, "design-system"), { recursive: true }); fs.mkdirSync(path.join(dir, "libraries", "acme-kit"), { recursive: true });
  const ds = path.join(dir, "design-system", "tokens.json"), lib = path.join(dir, "libraries", "acme-kit", "tokens.json");
  fs.writeFileSync(lib, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
  fs.writeFileSync(ds, catalog([prim("Local/1", "#123456", "l1")]));
  const g = run(dir, lib, "out", "--web", "tailwind");
  const theme = path.join(dir, "out", "theme.css");
  ok("the provenance line records <parent dir>/<basename>", g.status === 0 && /^\/\* designtwin-source: acme-kit\/tokens\.json · 3 variables/.test(readOr(theme)));
  const other = run(dir, ds, "--check", theme);
  ok(`a library theme checked against the design-system tokens.json: exit 2 "other source", not "stale" (got ${other.status}: ${other.err.trim()})`,
    other.status === 2 && /^other source/m.test(other.err) && /acme-kit\/tokens\.json, not design-system\/tokens\.json/.test(other.err) && !/^stale/m.test(other.err) && !/re-run/.test(other.err));
  ok("control: the library's own tokens.json is current (also by a relative path)", run(dir, lib, "--check", theme).status === 0 && run(path.dirname(lib), "tokens.json", "--check", theme).status === 0);
  fs.writeFileSync(lib, catalog([...BASE, prim("Y/700", "#a07000", "k3"), prim("Y/800", "#805000", "k4")]));
  const stale = run(dir, lib, "--check", theme);
  ok("control: the same file after a change is still stale (exit 1)", stale.status === 1 && /^stale/m.test(stale.err));
  // A line written before the parent dir was recorded (basename only) keeps the basename rule.
  fs.writeFileSync(theme, readOr(theme).replace("acme-kit/tokens.json", "tokens.json"));
  ok("a basename-only line from an earlier run: same basename is compared (stale, exit 1)", run(dir, lib, "--check", theme).status === 1);
  ok("…and a different basename is still 'other source' (exit 2)", run(dir, path.join(dir, "variables.json"), "--check", theme).status === 2);
}
{
  // exit 1 is "stale" (--check) / "no match" (--lookup); a usage error in those runs is 2.
  const dir = path.join(tmp, "l1"); fs.mkdirSync(dir);
  const lib = path.join(dir, "tokens.json");
  fs.writeFileSync(lib, catalog(BASE));
  const noValue = run(dir, lib, "--check");
  ok(`--check with no value exits 2 (got ${noValue.status})`, noValue.status === 2 && /usage/.test(noValue.err));
  const unknown = run(dir, lib, "--check", "x.css", "--bogus");
  ok(`an unknown flag next to --check exits 2 (got ${unknown.status})`, unknown.status === 2);
  const both = run(dir, lib, "--check", "x.css", "--lookup", "ffbc1c");
  ok(`--check + --lookup ("separate runs") exits 2 (got ${both.status})`, both.status === 2 && /separate runs/.test(both.err));
  const lookNoValue = run(dir, lib, "--lookup");
  ok(`--lookup with no value exits 2 (got ${lookNoValue.status})`, lookNoValue.status === 2);
  const noInput = run(dir, "--check", "x.css");
  ok(`--check with no catalog exits 2 (got ${noInput.status})`, noInput.status === 2);
  ok("generation mode keeps exit 1 for a usage error", run(dir, lib, "out", "--bogus").status === 1 && run(dir, lib, "out", "--native", "nope").status === 1);
  ok("control: --lookup with no match is still exit 1", run(dir, lib, "--lookup", "#123456").status === 1);
}

// ---------- --lookup ----------
console.log("\ntokens CLI — --lookup <#hex>:");
{
  const dir = path.join(tmp, "b"); fs.mkdirSync(dir);
  const lib = path.join(dir, "tokens.json");
  const warning: V = {
    name: "Warning/Warning", type: "COLOR", collection: "Theme", tier: "semantic", key: "k9",
    values: { Light: { aliasOf: "Y/600" }, Dark: { aliasOf: "Y/500" } },
  };
  const info: V = { name: "Info/Info", type: "COLOR", collection: "Theme", tier: "semantic", key: "k8", values: { Light: { aliasOf: "Y/600" }, Dark: "#18a1ff" } };
  const chain: V = { name: "Alert/Banner", type: "COLOR", collection: "Theme", tier: "semantic", key: "k7", values: { Light: { aliasOf: "Warning/Warning" }, Dark: { aliasOf: "Warning/Warning" } } };
  const spacing: V = { name: "Space/4", type: "FLOAT", collection: "Primitives", tier: "primitive", key: "k6", values: { "Mode 1": 16 } };
  const translucent = prim("Y/500 half", "#ffbc1c80", "k5");
  fs.writeFileSync(lib, catalog([...BASE, warning, info, chain, spacing, translucent]));
  const r = run(dir, lib, "--lookup", "#FFBC1C");
  const lines = r.out.split("\n").filter(Boolean);
  ok("exit 0 on a hit; the primitive is listed as direct", r.status === 0 && lines.some((l) => /^Y\/500  \[Primitives \/ Mode 1\]  #ffbc1c  \(direct\)$/.test(l)));
  ok("the semantic token is listed for Dark, via the primitive it aliases", lines.some((l) => /^Warning\/Warning  \[Theme \/ Dark\]  #ffbc1c  \(via Y\/500\)$/.test(l)));
  ok("... and NOT for Light (that mode aliases Y/600)", !lines.some((l) => /Warning\/Warning  \[Theme \/ Light\]/.test(l)));
  ok("an alias of an alias lists the whole chain", lines.some((l) => /^Alert\/Banner  \[Theme \/ Dark\]  #ffbc1c  \(via Warning\/Warning -> Y\/500\)$/.test(l)));
  ok("a 6-digit query ignores alpha: the 50% variant is a hit, printed with its alpha", lines.some((l) => /^Y\/500 half .* #ffbc1c80 /.test(l)));
  const r8 = run(dir, lib, "--lookup", "#ffbc1cff");
  ok("an 8-digit query is exact on alpha: opaque hits stay, the 50% one drops", r8.status === 0 && /^Y\/500 /m.test(r8.out) && !/half/.test(r8.out));
  const r3 = run(dir, lib, "--lookup", "#fb1");
  ok("#rgb shorthand is expanded (#ffbb11 matches nothing here -> exit 1)", r3.status === 1);
  const miss = run(dir, lib, "--lookup", "#123456");
  ok("no hit: exit 1, a sentence naming the library catalog", miss.status === 1 && miss.out === "" && /no variable in .* resolves to #123456 in any mode/.test(miss.err) && /libraries/.test(miss.err));
  const two = run(dir, lib, "--lookup", "#18a1ff", "--lookup", "#123456");
  ok("repeatable: hits for one, exit 1 when another misses", two.status === 1 && /^Info\/Info  \[Theme \/ Dark\]  #18a1ff  \(direct\)$/m.test(two.out));
  ok("FLOAT variables are never listed", !/Space\/4/.test(r.out));
  const bad = run(dir, lib, "--lookup", "banana");
  ok("a non-hex query is an error (exit 2), not a miss", bad.status === 2 && /not a hex colour/.test(bad.err));
  ok("--lookup writes nothing", fs.readdirSync(dir).join() === "tokens.json");
  ok("--lookup is a registered flag (usage lists it)", /--lookup/.test(run(dir, "--help").out));
}

// ---------- an all-remote catalog is a consuming file's pull, not the library's ----------
console.log("\ntokens CLI — all-remote catalog warns:");
{
  const dir = path.join(tmp, "d8"); fs.mkdirSync(dir);
  const remote = (v: V): V & { remote: true } => ({ ...v, remote: true });
  const allRemote = path.join(dir, "all.json"), mixed = path.join(dir, "mixed.json"), local = path.join(dir, "local.json");
  fs.writeFileSync(allRemote, catalog(BASE.map(remote)));
  fs.writeFileSync(mixed, catalog([remote(BASE[0] as V), BASE[1] as V]));
  fs.writeFileSync(local, catalog(BASE));
  const a = run(dir, allRemote, "outa");
  const warns = a.err.split("\n").filter((l) => /^warn /.test(l) && /--as-library/.test(l));
  ok(`every variable remote:true -> exactly one stderr warn naming --as-library (got ${warns.length}; exit ${a.status})`,
    a.status === 0 && warns.length === 1 && /all 2 variable\(s\)/.test(warns[0] ?? "") && /CONSUMES a library/.test(warns[0] ?? ""));
  ok("the files are still written (a warning, not a refusal)", fs.existsSync(path.join(dir, "outa", "tokens.css")));
  ok("a MIXED local/remote catalog prints no such warn", !/--as-library/.test(run(dir, mixed, "outm").err));
  ok("a catalog with no remote variable prints none", !/--as-library/.test(run(dir, local, "outl").err));
  ok("--lookup / --check stay silent (they write nothing)", !/--as-library/.test(run(dir, allRemote, "--lookup", "#ffbc1c").err));
  const slice = path.join(dir, "Home__1_2.vars.json");
  fs.writeFileSync(slice, catalog(BASE.map(remote)));
  ok("a screen's own all-remote .vars.json (the documented theme input on a consuming file) prints no such warn", !/--as-library/.test(run(dir, slice, "outs").err));
}

// ---------- :root takes each collection's DEFAULT mode — warn when those disagree ----------
console.log("\ntokens CLI — :root mixes modes:");
{
  const dir = path.join(tmp, "f126"); fs.mkdirSync(dir);
  type C = { name: string; modes: string[]; default?: string };
  const doc = (collections: C[], type: "COLOR" | "FLOAT" = "COLOR"): string => JSON.stringify({
    collections: collections.map((c) => ({ ...c, theming: true })),
    variables: collections.map((c, i) => ({ name: `${c.name}/Surface`, type, collection: c.name, tier: "semantic", key: `m${i}`,
      values: Object.fromEntries(c.modes.map((m, j) => [m, type === "COLOR" ? (j ? "#ffffff" : "#121319") : 8 * (j + 1)])) })),
  });
  const warnOf = (name: string, collections: C[], type?: "COLOR" | "FLOAT"): string[] => {
    const f = path.join(dir, name + ".json");
    fs.writeFileSync(f, doc(collections, type));
    const r = run(dir, f, "out-" + name, "--web", "tailwind");
    return r.status === 0 ? r.err.split("\n").filter((l) => /^warn {2}:root mixes modes/.test(l)) : [`<exit ${r.status}: ${r.err}>`];
  };
  const mixed = warnOf("mixed", [{ name: "Theme", modes: ["Dark", "Light"], default: "Dark" }, { name: "Kit", modes: ["Light", "Dark"], default: "Light" }]);
  ok(`two COLOR collections sharing Dark/Light with different defaults -> one ':root mixes modes' warn naming both defaults (got ${mixed.length})`,
    mixed.length === 1 && /'Theme' defaults to 'Dark'; 'Kit' to 'Light'|'Kit' defaults to 'Light'; 'Theme' to 'Dark'/.test(mixed[0] ?? ""));
  ok("the same two collections with the same default -> silent",
    warnOf("same", [{ name: "Theme", modes: ["Dark", "Light"], default: "Dark" }, { name: "Kit", modes: ["Dark", "Light"], default: "Dark" }]).length === 0);
  ok("the default is the export's `default`, not modes[0]: [Dark, Light] and [Light, Dark] both defaulting to Dark -> silent",
    warnOf("order", [{ name: "Theme", modes: ["Dark", "Light"], default: "Dark" }, { name: "Kit", modes: ["Light", "Dark"], default: "Dark" }]).length === 0);
  const assumed = warnOf("nodefault", [{ name: "Theme", modes: ["Dark", "Light"], default: "Dark" }, { name: "Kit", modes: ["Light", "Dark"] }]);
  ok("no `default` in the export -> the first mode, and the warn says it was assumed",
    assumed.length === 1 && /'Kit' \(the export names no default mode — its first mode assumed\)/.test(assumed[0] ?? ""));
  ok("FLOAT-only collections (breakpoints, not a theme) -> silent",
    warnOf("float", [{ name: "Spacing", modes: ["Desktop", "Mobile"], default: "Desktop" }, { name: "Sizes", modes: ["Mobile", "Desktop"], default: "Mobile" }], "FLOAT").length === 0);
  ok("no shared mode name (Dark/Light vs Brand 1/Brand 2) -> silent",
    warnOf("vocab", [{ name: "Theme", modes: ["Dark", "Light"], default: "Dark" }, { name: "Brand", modes: ["Brand 1", "Brand 2"], default: "Brand 1" }]).length === 0);
}

// ---------- --native reads the style files beside the catalog ----------
console.log("tokens CLI — --native and the style files beside the catalog:");
{
  const dir = path.join(tmp, "styles"); fs.mkdirSync(path.join(dir, "design-system"), { recursive: true });
  const cat = path.join(dir, "design-system", "tokens.json"), text = path.join(dir, "design-system", "styles.text.json");
  fs.writeFileSync(cat, catalog(BASE));
  const textDoc = (size: number): string => JSON.stringify({ styles: [{ name: "Body/Default", size, font: "Inter", weight: "Regular" }] });
  fs.writeFileSync(text, textDoc(16));
  const g = run(dir, cat, "out", "--native", "compose");
  const kt = readOr(path.join(dir, "out", "DesignTokens.kt"));
  ok("--native reads styles.text.json beside tokens.json into the file's typography (and counts it in the summary)",
    g.status === 0 && kt.includes("val bodyDefault: TextStyle = TextStyle(") && kt.includes("fontSize = 16.sp,") && /2 variables, 1 text styles, 0 effect styles\)/.test(g.out));
  ok("the native file's source line adds the style files' count and hash", /^\/\/ designtwin-source: design-system\/tokens\.json · 2 variables · sha256 [0-9a-f]{12} · 1 styles · sha256 [0-9a-f]{12}\n/.test(kt));
  const genKt = path.join(dir, "out", "DesignTokens.kt");
  ok("--check: current while neither the catalog nor a style file changed", run(dir, cat, "--check", genKt).status === 0);
  fs.writeFileSync(text, textDoc(17));
  const stale = run(dir, cat, "--check", genKt);
  ok(`--check: a changed text style (same variables) is stale, exit 1, and says it was the styles (got ${stale.status}: ${stale.err.trim()})`,
    stale.status === 1 && /^stale .*generated from 1 styles .*the style files beside .* now hold 1/m.test(stale.err));
  fs.rmSync(text);
  ok("--check: the style file removed since is stale too", run(dir, cat, "--check", genKt).status === 1);
  // styles.effect.json beside it: its shadows land in the file, and a change to it alone makes the file stale
  fs.writeFileSync(text, textDoc(16));
  const effect = path.join(dir, "design-system", "styles.effect.json");
  const fxDoc = (y: number): string => JSON.stringify({ styles: [{ name: "Raised", effects: [{ type: "drop_shadow", color: "#00000033", offset: { x: 0, y }, radius: 4 }] }] });
  fs.writeFileSync(effect, fxDoc(2));
  const ge = run(dir, cat, "oute", "--native", "compose");
  const kte = readOr(path.join(dir, "oute", "DesignTokens.kt"));
  ok("--native reads styles.effect.json beside tokens.json too (2 styles in the line)",
    ge.status === 0 && kte.includes("val raised: List<Shadow> = listOf(") && / · 2 styles · sha256 [0-9a-f]{12}\n/.test(kte) && /1 text styles, 1 effect styles\)/.test(ge.out));
  fs.writeFileSync(effect, fxDoc(3));
  ok("--check: a changed effect style alone is stale", run(dir, cat, "--check", path.join(dir, "oute", "DesignTokens.kt")).status === 1);
  fs.rmSync(effect);
  // two styles on one identifier: the first keeps the plain name, so a reorder changes what the name means — stale
  // identical but for name and key, so only the ORDER changes (a sorted hash would call this current)
  const two = (a: string, b: string): string => JSON.stringify({ styles: [a, b].map((name) => ({ name, key: name === "Body/Large" ? "1111aaaa2222" : "3333bbbb4444", size: 12 })) });
  fs.writeFileSync(text, two("Body/Large", "Body Large"));
  const go = run(dir, cat, "outo", "--native", "compose");
  const ord = path.join(dir, "outo", "DesignTokens.kt");
  fs.writeFileSync(text, two("Body Large", "Body/Large"));
  ok("--check: the same text styles in another order are stale (which style keeps a shared identifier follows the order)", go.status === 0 && run(dir, cat, "--check", ord).status === 1);
  // a file whose line has no styles part (a CSS file, a native file written before) is checked on its variables only
  fs.writeFileSync(text, textDoc(18));
  fs.writeFileSync(genKt, kt.replace(/ · 1 styles · sha256 [0-9a-f]{12}/, ""));
  ok("--check: a line without a styles part is checked on the variables only (current)", run(dir, cat, "--check", genKt).status === 0);
  // a variables.json (no style files beside it): no typography, a 0-styles line
  const vars = path.join(dir, "variables.json");
  fs.writeFileSync(vars, catalog(BASE));
  const v = run(dir, vars, "outv", "--native", "swiftui");
  const sw = readOr(path.join(dir, "outv", "DesignTokens.swift"));
  ok("no style files beside the input: no typography, and the line says 0 styles", v.status === 0 && !sw.includes("TypographyTokens") && / · 0 styles · sha256 [0-9a-f]{12}\n/.test(sw));
  fs.writeFileSync(path.join(dir, "styles.text.json"), "{ not json");
  const bad = run(dir, vars, "outb", "--native", "swiftui");
  ok(`a style file that is not JSON fails loud (exit 2, names it) rather than being skipped (got ${bad.status}: ${bad.err.trim()})`, bad.status === 2 && /styles\.text\.json/.test(bad.err));
}

// ---------- the same style files in tokens.css and theme.css (#299) ----------
console.log("tokens CLI — the style files beside the catalog, for the web:");
{
  const dir = path.join(tmp, "web-styles"), ds = path.join(dir, "design-system"); fs.mkdirSync(ds, { recursive: true });
  const cat = path.join(ds, "tokens.json"), text = path.join(ds, "styles.text.json"), effect = path.join(ds, "styles.effect.json");
  const at = (...p: string[]): string => path.join(dir, ...p);
  fs.writeFileSync(cat, catalog(BASE));
  const bare = run(dir, cat, "bare", "--web", "tailwind", "--also-generic");
  const textDoc = (size: number): string => JSON.stringify({ styles: [{ name: "Body/Default", size, font: "Example Sans", weight: "Regular" }] });
  fs.writeFileSync(text, textDoc(16));
  fs.writeFileSync(effect, JSON.stringify({ styles: [{ name: "Raised", effects: [{ type: "drop_shadow", color: "#00000033", offset: { x: 0, y: 2 }, radius: 4 }, { type: "noise" }] }] }));
  const g = run(dir, cat, "out", "--web", "tailwind", "--also-generic");
  const css = readOr(at("out", "tokens.css")), theme = readOr(at("out", "theme.css"));
  ok("tokens.css and theme.css hold the styles, and the summary counts them", g.status === 0 && css.includes("  --text-Body-Default-font-size: 16px;\n") && css.includes("  --shadow-Raised: 0 2px 4px 0 #00000033;\n")
    && theme.includes("  --text-figma-body-default: 16px;\n") && theme.includes("  --shadow-figma-raised: 0 2px 4px 0 #00000033;\n") && /\(2 variables, 1 text styles, 1 effect styles\)/.test(g.out));
  const LINE = /^\/\* designtwin-source: design-system\/tokens\.json · 2 variables · sha256 [0-9a-f]{12} · 2 styles · sha256 [0-9a-f]{12} \*\/\n/;
  ok("both files' source lines count and hash the styles; without styles the line has no such part", LINE.test(css) && LINE.test(theme) && bare.status === 0 && !readOr(at("bare", "tokens.css")).includes("styles"));
  ok("what a style has that CSS cannot hold is on stderr, once for both files", g.err.split("a noise effect has no CSS token form").length === 2);
  ok("one note says the JSON files hold variables only, and they are what they were", g.err.split("hold variables only: the 1 text styles, 1 effect styles").length === 2 && !bare.err.includes("hold variables only")
    && ["tokens.dtcg.json", "tokens.resolver.json"].every((f) => readOr(at("out", f)) === readOr(at("bare", f))));
  const generic = run(dir, cat, "gen");
  ok("the generic set alone counts them too, and says nothing of theme.css", generic.status === 0 && readOr(at("gen", "tokens.css")) === css && /1 text styles, 1 effect styles\)/.test(generic.out) && !generic.err.includes("theme.css"));
  const alone = run(dir, cat, "alone", "--web", "tailwind");
  ok("theme.css alone: no note about JSON files it did not write, and nothing about tokens.css", alone.status === 0 && readOr(at("alone", "theme.css")) === theme && !/variables only|tokens\.css can/.test(alone.err));
  ok("our own file with styles is written again, byte for byte", run(dir, cat, "out", "--web", "tailwind", "--also-generic").status === 0 && readOr(at("out", "theme.css")) === theme);

  ok("--check: current, then stale when a style alone changed", run(dir, cat, "--check", at("out", "theme.css")).status === 0 && (fs.writeFileSync(text, textDoc(17)), run(dir, cat, "--check", at("out", "theme.css")).status === 1));
  const older = run(dir, cat, "--check", at("bare", "theme.css"));
  ok(`--check on a file made without them: still current, and says the styles are not in it (got ${older.status}: ${older.err.trim()})`, older.status === 0 && /^note .*holds none of the styles beside .*\(1 text styles, 1 effect styles\)/m.test(older.err));
  fs.writeFileSync(text, "{ not json");
  const broken = run(dir, cat, "--check", at("bare", "theme.css"));
  ok(`…and a style file it cannot read does not change its exit, but is said (got ${broken.status}: ${broken.err.trim()})`, broken.status === 0 && /^note .*cannot be read: .*styles\.text\.json/m.test(broken.err));
  fs.rmSync(text); fs.rmSync(effect);
  ok("…and with no style files there is nothing to say", run(dir, cat, "--check", at("bare", "theme.css")).err === "");
}

// ---------- a Display P3 file (#299) ----------
console.log("tokens CLI — a Display P3 file:");
{
  const dir = path.join(tmp, "p3"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json"), ALL = ["--web", "tailwind", "--also-generic"];
  const files = (out: string): Array<[string, string]> => [["tokens.css", "/* "], ["theme.css", "/* "], ["DesignTokens.kt", "// "]].map(([f, open]): [string, string] => [readOr(path.join(dir, out, f ?? "")), open ?? ""]);
  const go = (out: string, extra: Record<string, unknown>): { err: string; status: boolean } => {
    fs.writeFileSync(vars, catalog(BASE, extra));
    const a = run(dir, vars, out, ...ALL), b = run(dir, vars, out, "--native", "compose");
    return { err: a.err + b.err, status: a.status === 0 && b.status === 0 };
  };
  const p3 = go("p3", { colorProfile: "display_p3" });
  const COMMENT = "This Figma file is Display P3: the colours below are its P3 values written as hex, which code reads as sRGB (more muted than in Figma). tokens.dtcg.json has them as display-p3.";
  ok("the comment is the second line of tokens.css, theme.css and the native file", p3.status && files("p3").every(([t, open]) => (t.split("\n")[1] ?? "") === open + COMMENT + (open === "/* " ? " */" : "")));
  ok("each run warns once, naming the files it wrote", p3.err.split("warn  this Figma file is Display P3:").length === 3 && /Display P3: tokens\.css, theme\.css hold /.test(p3.err) && /Display P3: DesignTokens\.kt holds .*\(pass --also-generic to write it\)/.test(p3.err));
  ok("the colours stay the export's hex", files("p3").every(([t]) => /#ffbc1c|0xFFFFBC1C/i.test(t)));
  ok("--check still finds the source line", run(dir, vars, "--check", path.join(dir, "p3", "theme.css")).status === 0);
  for (const [name, extra] of [["srgb", { colorProfile: "srgb" }], ["legacy", { colorProfile: "legacy" }], ["none", {}]] as const) {
    const r = go(name, extra);
    ok(`${name}: no comment, no warning, and otherwise the same files`, r.status && !/P3/.test(r.err) && files(name).every(([t, open], i) => !t.includes("P3") && files("p3")[i]?.[0].replace(`${open}${COMMENT}${open === "/* " ? " */" : ""}\n`, "") === t));
  }
}

// ---------- a bad style file stops the run before its first write (#422) ----------
console.log("tokens CLI — a style file that cannot be read, and what the run leaves on disk:");
{
  const dir = path.join(tmp, "bad-styles"), ds = path.join(dir, "design-system"), out = path.join(dir, "out");
  fs.mkdirSync(ds, { recursive: true });
  const cat = path.join(ds, "tokens.json");
  fs.writeFileSync(cat, catalog(BASE));
  const GOOD = { "styles.text.json": JSON.stringify({ styles: [{ name: "Body", size: 16 }] }), "styles.effect.json": JSON.stringify({ styles: [{ name: "Raised", effects: [{ type: "drop_shadow", color: "#00000033", offset: { x: 0, y: 2 }, radius: 4 }] }] }) } as const;
  const FILES = ["styles.text.json", "styles.effect.json"] as const;
  const reset = (): void => { for (const f of FILES) { fs.rmSync(path.join(ds, f), { recursive: true, force: true }); fs.writeFileSync(path.join(ds, f), GOOD[f]); } fs.rmSync(out, { recursive: true, force: true }); };
  // every file under out/ with its text: what a run left behind
  const left = (): string => JSON.stringify(fs.readdirSync(out, { recursive: true }).map(String).sort().map((f) => [f, fs.statSync(path.join(out, f)).isDirectory() ? null : readOr(path.join(out, f))]));
  const ALL = ["--web", "tailwind", "--native", "compose", "--also-generic"];
  const BAD: readonly (readonly [string, (f: string) => void])[] = [
    ["malformed", (f) => { fs.writeFileSync(f, "{ not json"); }],
    ["not a style document", (f) => { fs.writeFileSync(f, '{"styles":7}'); }],
    ["a directory", (f) => { fs.rmSync(f); fs.mkdirSync(f); }],
  ];
  for (const name of FILES) for (const [kind, spoil] of BAD) {
    reset(); spoil(path.join(ds, name));
    const r = run(dir, cat, "out", ...ALL);
    ok(`${name} ${kind}: exit 2, the file named, no output directory made (got ${r.status}: ${r.err.trim()})`, r.status === 2 && r.err.includes(name) && r.out === "" && !fs.existsSync(out));
    for (const flags of [["--web", "tailwind"], []]) {
      const web = run(dir, cat, "out", ...flags);
      ok(`…and so is a CSS run (${flags.join(" ") || "the generic set"}): exit 2, nothing written (got ${web.status})`, web.status === 2 && web.err.includes(name) && !fs.existsSync(out));
    }
  }
  // over the output of an earlier run: every file stays as it was, though the catalog has changed since
  reset();
  ok("good style files: every file is written", run(dir, cat, "out", ...ALL).status === 0 && ["DesignTokens.kt", "theme.css", "tokens", "tokens.css", "tokens.dtcg.json", "tokens.resolver.json"].join() === fs.readdirSync(out).sort().join());
  const before = left();
  fs.writeFileSync(cat, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
  fs.writeFileSync(path.join(ds, "styles.effect.json"), "{ not json");
  ok("a bad style file leaves an earlier run's output untouched", run(dir, cat, "out", ...ALL).status === 2 && left() === before);
  for (const name of FILES) {
    reset(); fs.rmSync(path.join(ds, name));
    const r = run(dir, cat, "out", ...ALL);
    ok(`a missing ${name} is fine: the other one is read`, r.status === 0 && / · 1 styles · /.test(readOr(path.join(out, "DesignTokens.kt"))));
  }
}

// ---------- an output path that is a file (#427) ----------
console.log("tokens CLI — a file where the output folder should be:");
{
  const dir = path.join(tmp, "out-is-file"); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "variables.json"), catalog(BASE));
  fs.writeFileSync(path.join(dir, "taken"), "mine\n");
  fs.mkdirSync(path.join(dir, "half"));
  fs.writeFileSync(path.join(dir, "half", "tokens"), "mine too\n");
  // every path under the project, with each file's text: what a run changed
  const all = (): string => JSON.stringify(fs.readdirSync(dir, { recursive: true }).map(String).sort().map((f) => [f, fs.statSync(path.join(dir, f)).isDirectory() ? null : readOr(path.join(dir, f))]));
  const before = all();
  const refusal = (at: string, r: { status: number | null; out: string; err: string }, what = "a file, not a folder"): boolean =>
    r.status === 1 && r.out === "" && r.err.includes(`'${at}' is ${what}.`) && /Nothing was written/.test(r.err) && !/EEXIST|ENOTDIR|ENOENT|\n\s+at /.test(r.err) && r.err.trim().split("\n").length === 2;
  const HALF = path.join("half", "tokens");
  const CASES: readonly (readonly [string, string, readonly string[]])[] = [
    ["taken", "taken", []],
    ["taken/", "taken/", []],
    [path.join(dir, "taken"), path.join(dir, "taken"), []],
    ["taken/sub/deeper", "taken", []],
    ["taken", "taken", ["--web", "tailwind"]],
    ["taken", "taken", ["--native", "swiftui"]],
    ["half", HALF, []],
    ["half", HALF, ["--web", "tailwind", "--also-generic"]],
  ];
  for (const [outDir, at, flags] of CASES) {
    const r = run(dir, "variables.json", outDir, ...flags);
    ok(`${[outDir.replace(dir, "<dir>"), ...flags].join(" ")}: exit 1, two plain lines naming '${at.replace(dir, "<dir>")}', every file as it was (got ${r.status}: ${r.err.trim()})`, refusal(at, r) && all() === before);
  }
  // a link that leads nowhere is there for mkdir, though nothing can be read through it (making links needs rights on Windows)
  let linked = true;
  try { fs.symlinkSync("gone", path.join(dir, "link")); fs.symlinkSync("half", path.join(dir, "to-folder")); } catch { linked = false; }
  if (linked) {
    const r = run(dir, "variables.json", "link");
    ok(`a link that leads nowhere is named as one (got ${r.status}: ${r.err.trim()})`, refusal("link", r, "a link that leads nowhere") && fs.readlinkSync(path.join(dir, "link")) === "gone" && !fs.existsSync(path.join(dir, "gone")));
    fs.mkdirSync(path.join(dir, "looped")); fs.symlinkSync("tokens", path.join(dir, "looped", "tokens"));
    const loop = run(dir, "variables.json", "looped");
    ok(`a link that cannot be followed for another reason gives that reason (got ${loop.status}: ${loop.err.trim()})`, loop.status === 1 && loop.err.includes(`'${path.join("looped", "tokens")}' is a link that cannot be followed (ELOOP`) && fs.readdirSync(path.join(dir, "looped")).join() === "tokens");
    ok("…and a link to a folder is a folder", run(dir, "variables.json", "to-folder", "--web", "tailwind").status === 0 && fs.existsSync(path.join(dir, "half", "theme.css")));
    fs.rmSync(path.join(dir, "link"));
  }
  // what works as before: no tokens/ folder is needed without the generic set; new, nested and existing folders
  ok("a target's own file does not need the tokens/ folder", run(dir, "variables.json", "half", "--web", "tailwind").status === 0 && readOr(path.join(dir, HALF)) === "mine too\n");
  const SET = ["tokens", "tokens.css", "tokens.dtcg.json", "tokens.resolver.json"].join();
  for (const [name, outDir] of [["a new folder", "new"], ["…the same folder again", "new"], ["a new folder in a new folder", "deep/er/"], ["a path back out of a file", "taken/../beside"]] as const) {
    const r = run(dir, "variables.json", outDir);
    ok(`${name} (${outDir}): written, exit 0 (got ${r.status}: ${r.err.trim()})`, r.status === 0 && r.err === "" && /^wrote tokens\.dtcg\.json/.test(r.out) && fs.readdirSync(path.join(dir, outDir)).sort().join() === SET);
  }
  // another write failure keeps its own error: a folder nobody may write into (root may, and Windows has no such mode)
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    const ro = path.join(dir, "ro"); fs.mkdirSync(ro, { mode: 0o555 });
    let said = "";
    try { const r = run(dir, "variables.json", "ro/new"); said = `${r.status} ${r.err}`; } catch (e) { said = String(e); }
    ok(`a folder that may not be written says so, not that it is a file (got ${said.split("\n")[0]})`, /EACCES/.test(said) && !/not a folder/.test(said));
  }
}

// ---------- text tokens: what tokens.css / tokens.dtcg.json make of a STRING ----------
console.log("tokens CLI — text tokens stay text and stay inside their declaration:");
{
  const dir = path.join(tmp, "text"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json");
  const BRAND = { name: "Acme", modes: ["Light"], default: "Light", extended: true, key: "x1", rootCollectionKey: "c1" };
  // each value is a token of its own, followed by a colour that must survive it
  const emit = (value: string, brand?: string): { css: string; dtcg: string; err: string; line: string } => {
    fs.writeFileSync(vars, JSON.stringify({
      collections: [{ name: "Copy", modes: ["Light", "Dark"], default: "Light", key: "c1" }, ...(brand === undefined ? [] : [BRAND])],
      variables: [
        { name: "text", type: "STRING", collection: "Copy", collectionKey: "c1", key: "t1", values: { Light: value, Dark: value + " " },
          ...(brand === undefined ? {} : { extensions: [{ collection: "Acme", collectionKey: "x1", values: { Light: brand }, overrides: ["Light"] }] }) },
        { name: "after", type: "COLOR", collection: "Copy", collectionKey: "c1", key: "a1", values: { Light: "#123", Dark: "#ABCDEF80" } },
      ],
    }));
    const r = run(dir, vars, "out");
    const css = readOr(path.join(dir, "out", "tokens.css"));
    return { css, dtcg: readOr(path.join(dir, "out", "tokens.dtcg.json")), err: r.err + r.out, line: /^ {2}--text: (.*);$/m.exec(css)?.[1] ?? "<no line>" };
  };
  const warned = (err: string): boolean => /token 'text' .*CSS-structural characters; escaped/.test(err);

  for (const [value, want] of [
    ["[full-start", "\\5b full-start"], ["a] b", "a\\5d  b"], ["([)]", "\\28 \\5b \\29 \\5d "], ["\"a[\" [", "\\22 a\\5b \\22  \\5b "],
    ["Save!", "Save\\21 "], ["10px !important", "10px \\21 important"], ["\"a!\" b!", "\"a!\" b\\21 "], ["\"a! b", "\\22 a\\21  b"],
    [";url(a[b)", "\\3b url\\28 a\\5b b\\29 "], ["url(a b[)", "url\\28 a b\\5b \\29 "],
    ["\0url(a[b)", "\\0 url\\28 a\\5b b\\29 "], ["!url(a[b)", "\\21 url\\28 a\\5b b\\29 "], ["!url(/a.png)", "\\21 url(/a.png)"],
    ["var()", "var\\28 \\29 "], ["var(x)", "var\\28 x\\29 "], ["var(-->)", "var\\28 -->\\29 "], ["VAR(--)", "VAR\\28 --\\29 "], ["var(--x y)", "var\\28 --x y\\29 "],
    ["calc(var(x) * 2)", "calc\\28 var\\28 x\\29  * 2\\29 "], ["var(--x, var(x))", "var\\28 --x, var\\28 x\\29 \\29 "], ["<!--var(x)", "<\\21 --var\\28 x\\29 "],
    ["var(--x, a!b)", "var(--x, a\\21 b)"], ["var(--a;b)", "var(--a\\3b b)"], ["!var(x)", "\\21 var(x)"], [";var(x)", "\\3b var(x)"],
    ["env()", "env\\28 \\29 "], ["attr(1)", "attr\\28 1\\29 "], ["if(x)", "if\\28 x\\29 "], ["--foo(a,)", "--foo\\28 a,\\29 "], ["calc(ENV(x y) * 2)", "calc\\28 ENV\\28 x y\\29  * 2\\29 "],
    ["--;calc(,)", "--\\3b calc\\28 ,\\29 "], ["--!f(a,)", "--\\21 f\\28 a,\\29 "], ["--foo(!)", "--foo(\\21 )"], ["--!f(a!b)", "--\\21 f(a\\21 b)"],
    ["env(x, a!b)", "env(x, a\\21 b)"], ["attr(x, a!b)", "attr(x, a\\21 b)"], ["if(else: a!)", "if(else: a\\21 )"], ["if(style(--x): a; else: b)", "if(style(--x): a\\3b  else: b)"], [";env()", "\\3b env()"], ["!attr()", "\\21 attr()"],
  ] satisfies [string, string][]) {
    const r = emit(value);
    ok(`text ${JSON.stringify(value)} is escaped, with a warning (got ${r.line})`, r.line === want && warned(r.err));
  }
  for (const value of ["[full-start] 1fr", "[a] minmax(0, 1fr) [b]", "\"Hi! [\"", "'(' \"]\"", "\"Don't panic!\"", "(a!b)", "url(/a[1!.png)", "url( /a.png )", "url(\"a!.png\")", "<!-- a", "<!--url(/a[b.png)", "url(/a\u00a0b[.png)", "f(!url(/a[b.png))",
    "var(--x)", "VAR( --x )", "var(--x,)", "var(--x, fallback)", "var(--x, var(--y, (a!b)))", "calc(var(--x) * 2)", "var(--\u00e9)", "\"var(x)\"", "-var(x)", "#var(x)", "var (x)", "url(var)",
    "env(x)", "env(x 1)", "env(x,)", "env(safe-area-inset-top, 20px)", "attr(x)", "attr(x px)", "attr(x, y)", "attr(data-size type(<length> | auto), 0px)", "if(else: x)", "if(style(--x: 1) and (not media(print)): a)", "if(style(--x: env()): a)",
    "--foo()", "--foo(x)", "--foo(a, (b!), [,])", "\"env()\"", "my-env()", "env ()", "if (x)", "if only", "attr", "-- (,)", "--(,)", "f(,)", "notif(x)"]) {
    const r = emit(value);
    ok(`text ${JSON.stringify(value)} stays exactly as it is, no warning (got ${r.line})`, r.line === value && !warned(r.err));
  }
  const brand = emit("fine", "Save!");
  const reports = (err: string): string[] => [...err.matchAll(/token 'text' \((.*?)\) contains CSS-structural/g)].map((m) => m[1] ?? "");
  ok("a brand's own text is escaped and reported once, naming the brand", brand.css.includes("--text: Save\\21 ;") && reports(brand.err).join("|") === "mode Light of 'Acme'");
  ok("every mode that was escaped is named, the token's own and the brand's", reports(emit("a!", "b!").err).join("|") === "mode Light, Dark|mode Light of 'Acme'");

  fs.writeFileSync(vars, JSON.stringify({
    collections: [{ name: "Copy", modes: ["Light", "Dark"], default: "Light", key: "c1" }, ...["x1", "x2"].map((key) => ({ ...BRAND, modes: ["Light", "Dark"], key }))],
    variables: [{ name: "text", type: "STRING", collection: "Copy", collectionKey: "c1", key: "t1", values: { Light: "a", Dark: "b" },
      extensions: ["x1", "x2"].map((key) => ({ collection: "Acme", collectionKey: key, values: { Light: key + "!", Dark: key + "?!" }, overrides: ["Light", "Dark"] })) }],
  }));
  const twins = run(dir, vars, "out");
  ok("two brands of one name get a warning each, told apart by key", reports(twins.err + twins.out).join("|") === "mode Light, Dark of 'Acme (x1)'|mode Light, Dark of 'Acme (x2)'");

  const hash = emit("#123", "#ABC");
  const tree = JSON.parse(hash.dtcg) as { text: { $type: string; $value: unknown; $extensions: unknown }; after: { $type: string; $value: { hex: string }; $extensions: { "figma.com": { modes: { Dark: { hex: string; alpha: number } } } } } };
  ok("text \"#123\" is a string in tokens.dtcg.json, in every mode and brand", tree.text.$type === "string" && tree.text.$value === "#123" && !JSON.stringify(tree.text).includes("colorSpace"));
  ok("text \"#123\" is written as it is in tokens.css, in every mode and brand", hash.line === "#123" && hash.css.includes("--text: #ABC;") && !warned(hash.err));
  ok("a colour variable's #123 / #ABCDEF80 are still colours in both files", tree.after.$type === "color" && tree.after.$value.hex === "#112233" && tree.after.$extensions["figma.com"].modes.Dark.alpha === 0.502
    && hash.css.includes("--after: #112233;") && hash.css.includes("--after: #abcdef80;"));
}

// ---------- --web never replaces a hand-written theme.css (#291) ----------
console.log("tokens CLI — --web tailwind and a theme.css that is already there:");
{
  const dir = path.join(tmp, "own-theme"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json"), theme = path.join(dir, "out", "theme.css");
  fs.writeFileSync(vars, catalog(BASE));
  const web = (...more: string[]) => run(dir, vars, "out", "--web", "tailwind", ...more);
  const first = web();
  const generated = readOr(theme);
  ok("an absent theme.css (and directory) is written", first.status === 0 && generated.includes("--color-figma-y-500"));
  ok("our own file is written again, byte for byte", web().status === 0 && readOr(theme) === generated);
  fs.writeFileSync(theme, generated.replace(/\n/g, "\r\n"));
  ok("…with CRLF line endings too", web().status === 0 && readOr(theme) === generated);
  fs.writeFileSync(theme, "\ufeff" + generated);
  ok("…and with a byte order mark", web().status === 0 && readOr(theme) === generated);
  fs.writeFileSync(vars, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
  ok("…and after the catalog changed", web().status === 0 && readOr(theme).includes("--color-figma-y-700"));

  for (const [what, text] of [["a hand-written theme.css", '@import "tailwindcss";\n@theme {\n  --color-brand: #123456;\n}\n'], ["an empty one", ""]] as const) {
    fs.writeFileSync(theme, text);
    const r = web("--also-generic", "--native", "swiftui");
    ok(`${what} is refused: exit 1, the file named, the reason and the way out said`,
      r.status === 1 && r.err.includes("theme.css") && /no designtwin-source line/.test(r.err) && /Nothing was written/.test(r.err) && /move that file away/.test(r.err) && !/wrote/.test(r.out));
    ok("…and nothing at all is written: not the file, the generic set or the native file", readOr(theme) === text && fs.readdirSync(path.dirname(theme)).join() === "theme.css");
  }
  ok("--check on such a file says it will not be replaced", /move this one away first/.test(run(dir, vars, "--check", theme).err));
  fs.rmSync(theme); fs.mkdirSync(theme);
  const unreadable = web("--also-generic");
  ok("a theme.css that cannot be read (a directory) is refused the same way", unreadable.status === 1 && /could not be read/.test(unreadable.err) && fs.readdirSync(path.dirname(theme)).join() === "theme.css");
  fs.rmdirSync(theme); fs.writeFileSync(theme, "/* mine */\n");
  ok("without --web the generic set still goes beside a hand-written theme.css", run(dir, vars, "out").status === 0 && readOr(theme) === "/* mine */\n" && readOr(path.join(dir, "out", "tokens.css")).includes(":root"));
}

// ---------- nor a hand-written tokens.css or native file (#415) ----------
console.log("tokens CLI — a tokens.css or native file that is already there:");
{
  const dir = path.join(tmp, "own-files"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json"), out = path.join(dir, "out");
  const at = (f: string): string => path.join(out, f);
  const GENERIC = ["tokens", "tokens.css", "tokens.dtcg.json", "tokens.resolver.json"];
  const ls = (): string => fs.readdirSync(out).sort().join();
  const NATIVE = [["swiftui", "DesignTokens.swift"], ["compose", "DesignTokens.kt"], ["flutter", "design_tokens.dart"], ["react-native", "designTokens.ts"], ["android-compose", "DesignTokens.kt"]] as const;
  const mine = "// mine\n";

  for (const [file, args] of [["tokens.css", []], ...NATIVE.map(([p, f]) => [f, ["--native", p]] as const)] as const) {
    const what = `${file} (${args.join(" ") || "no flag"})`;
    fs.rmSync(out, { recursive: true, force: true });
    fs.writeFileSync(vars, catalog(BASE));
    const first = run(dir, vars, "out", ...args), generated = readOr(at(file));
    ok(`${what}: an absent file (and directory) is written`, first.status === 0 && generated.includes("designtwin-source: "));
    ok("…our own file is written again, byte for byte", run(dir, vars, "out", ...args).status === 0 && readOr(at(file)) === generated);
    fs.writeFileSync(at(file), "\ufeff" + generated.replace(/\n/g, "\r\n"));
    ok("…with CRLF line endings and a byte order mark too", run(dir, vars, "out", ...args).status === 0 && readOr(at(file)) === generated);
    fs.writeFileSync(vars, catalog([...BASE, prim("Y/700", "#a07000", "k3")]));
    ok("…and after the catalog changed", run(dir, vars, "out", ...args).status === 0 && readOr(at(file)) !== generated && /y-?700/i.test(readOr(at(file))));

    for (const [kind, text] of [["hand-written", mine], ["empty", ""], ["generated before the source line existed", generated.slice(generated.indexOf("\n") + 1)]] as const) {
      fs.rmSync(out, { recursive: true }); fs.mkdirSync(out);
      fs.writeFileSync(at(file), text);
      const r = run(dir, vars, "out", ...args);
      ok(`${what}, ${kind}: refused with exit 1, the file, the reason and the way out`,
        r.status === 1 && r.err.includes(`'${path.join("out", file)}'`) && /no designtwin-source line/.test(r.err) && /Nothing was written/.test(r.err) && /move that file away \(or delete it, if it is an old generated one\)/.test(r.err) && !/wrote/.test(r.out));
      ok("…and nothing is written", readOr(at(file)) === text && ls() === file);
    }
    fs.rmSync(at(file)); fs.mkdirSync(at(file));
    const unreadable = run(dir, vars, "out", ...args);
    ok("…one that cannot be read (a directory) is refused the same way", unreadable.status === 1 && /could not be read/.test(unreadable.err) && /Nothing was written/.test(unreadable.err) && ls() === file);
  }

  // Combined runs: one hand-written target stops every other one, whichever would have been written first.
  const ALL = ["--web", "tailwind", "--native", "swiftui", "--also-generic"];
  for (const [file, args] of [
    ["tokens.css", ["--web", "tailwind", "--also-generic"]], ["tokens.css", ["--native", "swiftui", "--also-generic"]],
    ["DesignTokens.swift", ["--native", "swiftui", "--also-generic"]], ["DesignTokens.swift", ["--web", "tailwind", "--native", "swiftui"]],
    ["tokens.css", ALL], ["theme.css", ALL], ["DesignTokens.swift", ALL],
  ] as const) {
    fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
    fs.writeFileSync(at(file), mine);
    const r = run(dir, vars, "out", ...args);
    ok(`${args.join(" ")} with only ${file} hand-written writes nothing`, r.status === 1 && r.err.includes(file) && readOr(at(file)) === mine && ls() === file);
  }
  for (const f of ["tokens.css", "theme.css"]) fs.writeFileSync(at(f), mine);
  const three = run(dir, vars, "out", ...ALL);
  ok("several hand-written files are all named at once", three.status === 1 && ["tokens.css", "theme.css", "DesignTokens.swift"].every((f) => three.err.includes(`'${path.join("out", f)}'`)) && /move those files away/.test(three.err));
  fs.rmSync(out, { recursive: true });
  ok("the combined run writes every file when none is there, and again over its own", [0, 1].every(() => run(dir, vars, "out", ...ALL).status === 0) && ls() === [...GENERIC, "theme.css", "DesignTokens.swift"].sort().join());

  // A file the run does not write is not its business.
  for (const f of ["tokens.css", "DesignTokens.kt"]) fs.writeFileSync(at(f), mine);
  ok("a target run without --also-generic leaves a hand-written tokens.css, and another platform's file, alone",
    run(dir, vars, "out", "--web", "tailwind", "--native", "swiftui").status === 0 && readOr(at("tokens.css")) === mine && readOr(at("DesignTokens.kt")) === mine);
}

// ---------- a folder where a file goes, and a run that stops on the way (#508) ----------
console.log("tokens CLI — a folder where one of its files goes, and a write that fails:");
{
  const dir = path.join(tmp, "file-is-folder"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json"), out = path.join(dir, "out");
  const themed = (extra: V[] = []): string => catalog([...BASE, { name: "bg", type: "COLOR", collection: "Theme", tier: "semantic", values: { Light: "#ffffff", Dark: "#000000" }, key: "k9" }, ...extra]);
  fs.writeFileSync(vars, themed());
  const left = (): string => JSON.stringify(fs.readdirSync(out, { recursive: true }).map(String).sort().map((f) => [f, fs.statSync(path.join(out, f)).isDirectory() ? null : readOr(path.join(out, f))]));
  const ALL = ["--web", "tailwind", "--native", "swiftui", "--also-generic"];
  const plain = (r: { status: number | null; out: string; err: string }): boolean => r.status === 1 && r.out === "" && /Nothing was written/.test(r.err) && !/EISDIR|\n\s+at /.test(r.err);
  for (const [name, args] of [["tokens.resolver.json", []], ["tokens.dtcg.json", []], [path.join("tokens", "theme.dark.json"), []], ["tokens.resolver.json", ALL], [path.join("tokens", "primitives.json"), ALL]] as const) {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(path.join(out, name), { recursive: true });
    const before = left(), r = run(dir, vars, "out", ...args);
    ok(`a folder named ${name} (${args.join(" ") || "no flag"}): exit 1, the file named in plain words, no file written (got ${r.status}: ${r.err.trim()})`,
      plain(r) && r.err.includes(`cannot write the file '${path.join("out", name)}': a folder is there.`) && r.err.trim().split("\n").length === 2 && left() === before);
  }
  fs.rmSync(out, { recursive: true, force: true });
  for (const name of ["tokens.resolver.json", "tokens.dtcg.json"]) fs.mkdirSync(path.join(out, name), { recursive: true });
  const two = run(dir, vars, "out");
  ok("two such folders are both named", plain(two) && ["tokens.resolver.json", "tokens.dtcg.json"].every((n) => two.err.includes(`'${path.join("out", n)}'`)) && /move those folders away/.test(two.err));
  // An empty folder named like a set file's folder is no obstacle, and a folder beside the files is left alone.
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, "tokens"), { recursive: true }); fs.mkdirSync(path.join(out, "notes"));
  ok("the tokens/ folder being there already, and another folder beside the files, do not stop a run", run(dir, vars, "out", ...ALL).status === 0 && fs.readdirSync(out).sort().join() === ["DesignTokens.swift", "notes", "theme.css", "tokens", "tokens.css", "tokens.dtcg.json", "tokens.resolver.json"].join());
  ok("no temporary file is left beside the set", !fs.readdirSync(out, { recursive: true }).map(String).some((f) => f.includes(".tmp-")));

  // A write that fails after others were ready (a set folder nobody may write into; root may, and Windows has no such mode).
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    const before = left();
    fs.writeFileSync(vars, themed([{ name: "gap", type: "FLOAT", collection: "Layout", tier: "primitive", values: { "Mode 1": 8 }, key: "k10" }]));
    fs.chmodSync(path.join(out, "tokens"), 0o555);
    const r = run(dir, vars, "out", ...ALL);
    fs.chmodSync(path.join(out, "tokens"), 0o755);
    ok(`a set file that cannot be written: exit 1 in plain words, and every file of the earlier run as it was (got ${r.status}: ${r.err.trim().split("\n")[0]})`,
      plain(r) && /cannot write '.*tokens.*' \(EACCES/.test(r.err) && left() === before);
    const fresh = path.join(dir, "ro"); fs.mkdirSync(fresh, { mode: 0o555 });
    const none = run(dir, vars, path.join("ro", "new", "deeper"));
    ok(`a folder that cannot be made: the same, and nothing is made (got ${none.status}: ${none.err.trim().split("\n")[0]})`, plain(none) && /EACCES/.test(none.err) && fs.readdirSync(fresh).length === 0);
    // the first file cannot be created in a new folder's read-only sibling: the folders made for the run go again
    const half = path.join(dir, "half-made"); fs.mkdirSync(path.join(half, "tokens"), { recursive: true }); fs.chmodSync(path.join(half, "tokens"), 0o555);
    const undone = run(dir, vars, "half-made");
    fs.chmodSync(path.join(half, "tokens"), 0o755);
    ok("a run that fails at its last files leaves none of the first ones", plain(undone) && fs.readdirSync(half).join() === "tokens" && fs.readdirSync(path.join(half, "tokens")).length === 0);
    ok("…and the same run writes the whole set once it may", run(dir, vars, "half-made").status === 0 && fs.readdirSync(path.join(half, "tokens")).sort().join() === "layout.json,primitives.json,theme.dark.json,theme.json");
  }
  // A link at a file's place is written through, as before.
  let linked = true;
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
  try { fs.symlinkSync(path.join("..", "real.json"), path.join(out, "tokens.dtcg.json")); } catch { linked = false; }
  if (linked) ok("a link where a file goes is written through, and stays a link", run(dir, vars, "out").status === 0 && fs.lstatSync(path.join(out, "tokens.dtcg.json")).isSymbolicLink() && readOr(path.join(dir, "real.json")).includes('"bg"'));
  // …through a chain of links too, whose last one names a file that is not there yet: each link stays one.
  if (linked) {
    fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
    fs.symlinkSync("hop", path.join(out, "tokens.css")); fs.symlinkSync(path.join("..", "final.css"), path.join(out, "hop"));
    ok("a chain of links is written through to its end, and every link of it stays", run(dir, vars, "out").status === 0 && fs.lstatSync(path.join(out, "tokens.css")).isSymbolicLink() && fs.lstatSync(path.join(out, "hop")).isSymbolicLink()
      && fs.lstatSync(path.join(dir, "final.css")).isFile() && readOr(path.join(dir, "final.css")).includes("--bg"));
    fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
    fs.symlinkSync("b", path.join(out, "tokens.dtcg.json")); fs.symlinkSync("tokens.dtcg.json", path.join(out, "b"));
    const round = run(dir, vars, "out");
    ok(`links that lead back to themselves: said in plain words, nothing written (got ${round.status}: ${round.err.trim().split("\n")[0]})`, plain(round) && /cannot write '.*tokens\.dtcg\.json' \(ELOOP/.test(round.err) && fs.readdirSync(out).sort().join() === "b,tokens.dtcg.json");
  }
  // What the file at a place has is kept when it is replaced: its permissions, and its other name.
  fs.rmSync(out, { recursive: true, force: true });
  fs.writeFileSync(vars, themed());
  const first = run(dir, vars, "out"), cssFile = path.join(out, "tokens.css"), dtcgFile = path.join(out, "tokens.dtcg.json"), twin = path.join(dir, "second-name.css");
  const more = themed([{ name: "gap", type: "FLOAT", collection: "Layout", tier: "primitive", values: { "Mode 1": 8 }, key: "k10" }]);
  if (process.platform !== "win32") {
    fs.chmodSync(cssFile, 0o600); fs.chmodSync(dtcgFile, 0o664);
    fs.writeFileSync(vars, more);
    ok(`a file that is replaced keeps its permissions (${(fs.statSync(cssFile).mode & 0o777).toString(8)})`, first.status === 0 && run(dir, vars, "out").status === 0 && readOr(cssFile).includes("--gap") && (fs.statSync(cssFile).mode & 0o777) === 0o600 && (fs.statSync(dtcgFile).mode & 0o777) === 0o664);
    if (process.getuid?.() !== 0) {
      fs.writeFileSync(vars, themed());
      fs.chmodSync(dtcgFile, 0o444);
      const before = left(), r = run(dir, vars, "out");
      ok(`a read-only file where one goes is not replaced: it is named, and nothing is written (got ${r.status}: ${r.err.trim().split("\n")[0]})`, plain(r) && r.err.includes(`cannot write the file '${path.join("out", "tokens.dtcg.json")}': it is read-only.`) && /Make it writable or move it away/.test(r.err) && left() === before && (fs.statSync(dtcgFile).mode & 0o777) === 0o444);
      fs.chmodSync(dtcgFile, 0o644);
    }
  }
  let named = true;
  try { fs.linkSync(cssFile, twin); } catch { named = false; }
  if (named) {
    fs.writeFileSync(vars, themed([{ name: "inset", type: "FLOAT", collection: "Layout", tier: "primitive", values: { "Mode 1": 4 }, key: "k11" }]));
    ok("a file with a second name (a hard link) is written in its place: both names have the new content", run(dir, vars, "out").status === 0 && readOr(cssFile).includes("--inset") && readOr(twin) === readOr(cssFile) && fs.statSync(cssFile).nlink === 2);
    fs.rmSync(twin);
  }
  // …and its group, where this user may give it (the owner too, as root); a file made anew has the folder's or the user's
  if (process.platform !== "win32") {
    const mine = fs.statSync(cssFile).gid, other = (process.getgroups?.() ?? []).find((g) => g !== mine && g !== process.getegid?.());
    let given = other !== undefined;
    try { if (other !== undefined) fs.chownSync(cssFile, fs.statSync(cssFile).uid, other); } catch { given = false; }
    if (given) {
      fs.writeFileSync(vars, themed([{ name: "pad", type: "FLOAT", collection: "Layout", tier: "primitive", values: { "Mode 1": 2 }, key: "k12" }]));
      ok(`a file that is replaced keeps its group (${other}, not the ${mine} a new file has)`, run(dir, vars, "out").status === 0 && readOr(cssFile).includes("--pad") && fs.statSync(cssFile).gid === other);
    }
  }
  // A file with a second name is written in its place, which is no swap: a write there that fails is said as it left the file.
  {
    const at = path.join(dir, "in-place"), a = path.join(at, "a.css"), b = path.join(at, "b.json"), second = path.join(at, "a-too.css");
    fs.mkdirSync(at);
    const fresh = (): void => { fs.rmSync(at, { recursive: true, force: true }); fs.mkdirSync(at); fs.writeFileSync(a, "old a"); fs.writeFileSync(b, "old b"); fs.linkSync(a, second); };
    const set = [{ file: a, text: "new a" }, { file: b, text: "new b" }];
    let links = true;
    try { fresh(); } catch { links = false; }
    if (links && process.platform !== "win32" && process.getuid?.() !== 0) {
      // (it turns read-only once the set is ready: the write is refused before it touches the file)
      const said = writeTogether(set, () => { fs.chmodSync(a, 0o444); }) ?? "";
      fs.chmodSync(a, 0o644);
      ok(`a write in place that is refused leaves the file as it was, and "Nothing was written" is true (${said.split("\n")[1]?.slice(0, 60)})`, /Nothing was written\.$/.test(said) && readOr(a) === "old a" && readOr(second) === "old a" && readOr(b) === "old b" && fs.readdirSync(at).sort().join() === "a-too.css,a.css,b.json");
    }
    if (links) {
      // (what is at its place changes once the set is ready, and cannot be written: neither the new content nor the old goes there)
      fresh();
      const said = writeTogether(set, () => { fs.rmSync(a); fs.mkdirSync(a); }) ?? "";
      ok(`one that leaves the file other than it was, and cannot put back what it had, says so: never "Nothing was written" (${said.split("\n")[1]?.slice(0, 110)})`,
        /^cannot put '.*a\.css' in place/.test(said) && !/Nothing was written/.test(said) && /has another name too \(a hard link\).*may be cut short\. No other file was written/.test(said) && readOr(b) === "old b" && fs.readdirSync(at).sort().join() === "a-too.css,a.css,b.json");
      // (the other way round: a file is already in place when the one written in its place fails)
      fresh();
      const later = writeTogether([...set].reverse(), () => { fs.rmSync(a); fs.mkdirSync(a); }) ?? "";
      ok("…and names the file that was already replaced beside it", /may be cut short\. Already replaced: '.*b\.json'/.test(later) && readOr(b) === "new b");
    }
  }
  // What a killed run left on this machine: its temporary files go with a later run, once they are a minute old; nothing else does.
  {
    let dead = 0;
    for (let pid = 4_190_000; pid > 4_189_000 && !dead; pid--) { try { process.kill(pid, 0); } catch (e) { if ((e as { code?: string }).code === "ESRCH") dead = pid; } }
    const here = crypto.createHash("sha256").update(os.hostname()).digest("hex").slice(0, 8), elsewhere = here === "0123abcd" ? "0123abce" : "0123abcd";
    const stale = [path.join(out, `tokens.css.tmp-${here}-${dead}-0123abcd`), path.join(out, "tokens", `theme.json.tmp-${here}-${dead}-89abcdef`)];
    // one of a run on another machine that shares the folder (its process id is no process here), and one just written
    const shared = path.join(out, `tokens.css.tmp-${elsewhere}-${dead}-0123abcd`), young = path.join(out, `tokens.css.tmp-${here}-${dead}-77777777`);
    const kept = [shared, young, path.join(out, `tokens.css.tmp-${here}-${process.pid}-0123abcd`), path.join(out, `tokens.css.tmp-${dead}-0123abcd`), path.join(out, "tokens.css.tmp-notes"), path.join(out, `notes.txt.tmp-${here}-${dead}-0123abcd`), path.join(out, `tokens.css.tmp-${here}-${dead}-0123abcd.bak`), path.join(out, `tokens.css.tmp-${here}-${dead}-xyz`)];
    const longAgo = new Date(Date.now() - 10 * STALE_TMP_MS);
    for (const f of [...stale, ...kept]) { fs.writeFileSync(f, "left behind"); if (f !== young) fs.utimesSync(f, longAgo, longAgo); }
    fs.mkdirSync(path.join(out, "tokens", `theme.dark.json.tmp-${here}-${dead}-0123abcd`));
    const r = run(dir, vars, "out");
    ok(`the temporary files a killed run left are taken away by a later one (pid ${dead}: ${stale.filter((f) => fs.existsSync(f)).length} left)`, dead > 0 && r.status === 0 && stale.every((f) => !fs.existsSync(f)));
    ok("…but not one of a run on another machine that shares the folder, whose process id is nobody's here", readOr(shared) === "left behind");
    ok("…nor one written a moment ago", readOr(young) === "left behind");
    ok("…and nothing else: one of a run that is still going, one without a machine in its name, a file of another name, a folder", kept.every((f) => readOr(f) === "left behind") && fs.statSync(path.join(out, "tokens", `theme.dark.json.tmp-${here}-${dead}-0123abcd`)).isDirectory());
  }
  // A run that is told to stop while its files are ready and not yet in place: they are put in place first.
  if (process.platform !== "win32") {
    const at = path.join(dir, "stopped"); fs.mkdirSync(at);
    fs.writeFileSync(path.join(at, "a.css"), "old a"); fs.writeFileSync(path.join(at, "b.json"), "old b");
    const script = `import { writeTogether } from ${JSON.stringify(SCRIPT)}; const r = writeTogether([{ file: "a.css", text: "new a" }, { file: "b.json", text: "new b" }], () => { process.kill(process.pid, "SIGTERM"); }); console.log("returned " + r);`;
    const child = Bun.spawnSync([process.execPath, "-e", script], { cwd: at, stdout: "pipe", stderr: "pipe" });
    ok(`a run stopped between writing and placing leaves the whole new set and no temporary file (${fs.readdirSync(at).join(", ")}; exit ${child.exitCode}, signal ${child.signalCode})`,
      fs.readdirSync(at).sort().join() === "a.css,b.json" && readOr(path.join(at, "a.css")) === "new a" && readOr(path.join(at, "b.json")) === "new b" && (child.signalCode === "SIGTERM" || child.exitCode === 143));
  }
}

// ---------- arguments that would be dropped (#291) ----------
console.log("tokens CLI — an argument too many, a flag given twice:");
{
  const dir = path.join(tmp, "args"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json");
  fs.writeFileSync(vars, catalog(BASE));
  const made = (): string => fs.readdirSync(dir).sort().join();
  const refused = (r: { status: number | null; out: string; err: string }, code: number, said: string): boolean => r.status === code && r.out === "" && r.err.startsWith(said + "\nusage: ") && made() === "variables.json";
  const more = run(dir, vars, "out", "extra", "more");
  ok(`a third and fourth word are named, exit 1, nothing written (got ${more.status}: ${more.err.split("\n")[0]})`, refused(more, 1, "tokens: unexpected argument extra, more"));
  ok("…also with a target flag between them", refused(run(dir, vars, "out", "--web", "tailwind", "stray"), 1, "tokens: unexpected argument stray"));
  ok("…and a path whose space lost its quotes", refused(run(dir, vars, "my", "out", "dir"), 1, "tokens: unexpected argument out, dir"));
  const check = run(dir, vars, "out", "--check", path.join(dir, "out", "theme.css"));
  ok(`an output folder beside --check is named, exit 2 (got ${check.status}: ${check.err.split("\n")[0]})`, refused(check, 2, "tokens: unexpected argument out (--check and --lookup write nothing, so they take the catalog alone)"));
  ok("…and beside --lookup", refused(run(dir, vars, "out", "--lookup", "ffbc1c"), 2, "tokens: unexpected argument out (--check and --lookup write nothing, so they take the catalog alone)"));
  ok("two different values for --web are named, exit 1", refused(run(dir, vars, "out", "--web", "tailwind", "--web", "web-tailwind"), 1, "tokens: --web takes one value, and it was given 2: tailwind, web-tailwind"));
  ok("…for --native", refused(run(dir, vars, "out", "--native", "swiftui", "--native=compose"), 1, "tokens: --native takes one value, and it was given 2: swiftui, compose"));
  ok("…for --check, exit 2", refused(run(dir, vars, "--check", "a.css", "--check", "b.css"), 2, "tokens: --check takes one value, and it was given 2: a.css, b.css"));
  ok("an empty output folder (an unset variable) is refused, not taken as the current folder", refused(run(dir, vars, ""), 1, 'tokens: the output folder is "" (an unset variable?): leave it out to write into the current folder'));
  ok("…and so is an empty catalog, alone or before a folder or a flag: it is named, not answered with the usage alone", refused(run(dir, ""), 1, 'tokens: the catalog is "" (an unset variable?): give the tokens.json or variables.json to read')
    && refused(run(dir, "", "out"), 1, 'tokens: the catalog is "" (an unset variable?): give the tokens.json or variables.json to read') && refused(run(dir, "", "--check", "a.css"), 2, 'tokens: the catalog is "" (an unset variable?): give the tokens.json or variables.json to read'));
  ok("…while no argument at all is answered with the usage, as before", ((r) => r.status === 1 && r.out === "" && r.err.startsWith("usage: "))(run(dir)));
  ok("…and so is an empty value of a flag: --package would have taken its default, silently", refused(run(dir, vars, "out", "--native", "compose", "--package", ""), 1, 'tokens: --package is "" (an unset variable?): give it a value, or leave it out')
    && refused(run(dir, vars, "out", "--native=", "--web", ""), 1, 'tokens: --native, --web are "" (an unset variable?): give each a value, or leave them out'));
  ok("…for --check and --lookup, exit 2", refused(run(dir, vars, "--check", ""), 2, 'tokens: --check is "" (an unset variable?): give it a value, or leave it out') && refused(run(dir, vars, "--lookup", "ffbc1c", "--lookup="), 2, 'tokens: --lookup is "" (an unset variable?): give it a value, or leave it out'));
  ok("a flag without its value, and a mistyped flag, are named as before", refused(run(dir, vars, "out", "--native"), 1, "tokens: --native needs a value") && refused(run(dir, vars, "out", "--wbe", "tailwind"), 1, "tokens: unknown flag --wbe"));
  // what is right today stays right
  ok("--lookup still takes several colours", run(dir, vars, "--lookup", "ffbc1c", "--lookup", "e0a000").status === 0);
  ok("the same value twice is one value", run(dir, vars, "out", "--web", "tailwind", "--web", "tailwind").status === 0 && fs.existsSync(path.join(dir, "out", "theme.css")));
  ok("flags before the paths, and --check with the target's flags", run(dir, "--web", "tailwind", "--also-generic", vars, "out").status === 0 && run(dir, vars, "--web", "tailwind", "--check", path.join(dir, "out", "theme.css")).status === 0);
  fs.rmSync(path.join(dir, "out"), { recursive: true });
  const alone = run(dir, vars);
  ok(`the catalog alone writes into the current folder (got ${alone.status}: ${made()}${alone.err.trim() ? `; ${alone.err.trim().split("\n")[0]}` : ""})`, alone.status === 0 && made() === "tokens,tokens.css,tokens.dtcg.json,tokens.resolver.json,variables.json");
  // The folder written into is there already: the current one (also spelled `.` and `./`), and one named. No host may
  // take that for an error — a recursive mkdir of `.` is refused with EEXIST on Windows.
  const SET = "tokens,tokens.css,tokens.dtcg.json,tokens.resolver.json,variables.json";
  for (const spelled of new Set([".", "./", "." + path.sep, dir])) {
    for (const f of ["tokens.css", "tokens.dtcg.json", "tokens.resolver.json"]) fs.rmSync(path.join(dir, f));
    const r = run(dir, vars, spelled);
    ok(`…and so does the current folder spelled '${spelled === dir ? "<its full path>" : spelled}' (got ${r.status}: ${made()}${r.err.trim() ? `; ${r.err.trim().split("\n")[0]}` : ""})`, r.status === 0 && made() === SET);
  }
  fs.mkdirSync(path.join(dir, "there"));
  const into = run(dir, vars, "there"), again = run(dir, vars, "there");
  ok(`a named folder that is there already is written into, a first time and again (got ${into.status}, ${again.status}${again.err.trim() ? `; ${again.err.trim().split("\n")[0]}` : ""})`,
    into.status === 0 && again.status === 0 && fs.readdirSync(path.join(dir, "there")).sort().join() === "tokens,tokens.css,tokens.dtcg.json,tokens.resolver.json");
  // The same on a host whose mkdir refuses EVERY folder that is there (stricter than Windows, which refuses `.`): played
  // here by a mkdir that does so, since this cannot wait for a Windows machine.
  {
    const at = path.join(dir, "strict"), was = process.cwd(), real = fs.mkdirSync;
    fs.mkdirSync(at);
    const exists = (p: fs.PathLike): Error => Object.assign(new Error(`EEXIST: file already exists, mkdir '${String(p)}'`), { code: "EEXIST", syscall: "mkdir", path: String(p) });
    let asked: string[] = [], raced = "";
    const strict = ((p: fs.PathLike, o?: fs.MakeDirectoryOptions | fs.Mode | null) => {
      asked.push(String(p));
      if (fs.existsSync(p)) throw exists(p);
      const first = real(p, o as fs.MakeDirectoryOptions);
      // (another run made the folder in the same moment: mkdir says EEXIST, and the folder is there)
      if (String(p) === raced) throw exists(p);
      return first;
    }) as typeof fs.mkdirSync;
    process.chdir(at);
    fs.mkdirSync = strict;
    try {
      const set = [{ file: "a.json", text: "a" }, { file: path.join("sets", "b.json"), text: "b" }];
      const first = writeTogether(set);
      ok(`a mkdir that refuses a folder that is there: the current folder is not asked for, a missing one is made (said ${first}; asked for ${asked.join()})`, first === null && asked.join() === "sets" && readOr("a.json") === "a" && readOr(path.join("sets", "b.json")) === "b");
      asked = [];
      const second = writeTogether(set.map((f) => ({ ...f, text: f.text + "2" })));
      ok(`…and a second run, with every folder there, asks for none (said ${second}; asked for ${asked.join() || "none"})`, second === null && asked.length === 0 && readOr("a.json") === "a2" && readOr(path.join("sets", "b.json")) === "b2");
      raced = "late";
      const third = writeTogether([{ file: path.join("late", "c.json"), text: "c" }]);
      ok(`…a folder made by another run in the same moment (EEXIST, and it is there) is written into (said ${third})`, third === null && readOr(path.join("late", "c.json")) === "c");
      const mixed = writeTogether([{ file: path.join("a.json", "d.json"), text: "d" }]) ?? "";
      ok(`…while a file where the folder goes is still an error, nothing written (${mixed.split("\n")[0]})`, /^cannot write '.*d\.json' \(/.test(mixed) && /Nothing was written\.$/.test(mixed) && readOr("a.json") === "a2" && fs.readdirSync(".").sort().join() === "a.json,late,sets");
    } finally { fs.mkdirSync = real; process.chdir(was); }
  }
}

// ---------- a font family is quoted, not escaped (#465) ----------
console.log("tokens CLI — a font family in quotes is not reported as escaped:");
{
  const dir = path.join(tmp, "fonts"); fs.mkdirSync(dir);
  const vars = path.join(dir, "variables.json");
  const emit = (value: string, scopes: string[] | undefined, more: Record<string, unknown>[] = []): { tokens: string; theme: string; warned: string[] } => {
    fs.writeFileSync(vars, JSON.stringify({
      collections: [{ name: "Type", modes: ["Mode 1"], default: "Mode 1", key: "c1" }],
      variables: [{ name: "f", type: "STRING", collection: "Type", collectionKey: "c1", key: "f1", values: { "Mode 1": value }, ...(scopes ? { scopes } : {}) }, ...more],
    }));
    const r = run(dir, vars, "out", "--web", "tailwind", "--also-generic");
    const line = (file: string, prop: string): string => new RegExp(`^ {2}${prop}: (.*);$`, "m").exec(readOr(path.join(dir, "out", file)))?.[1] ?? "<no line>";
    return { tokens: line("tokens.css", "--f"), theme: line("theme.css", "--font-figma-f"), warned: [...(r.err + r.out).matchAll(/token '([^']+)' \([^)]*\) contains CSS-structural/g)].map((m) => m[1] ?? "") };
  };
  const FONT = ["FONT_FAMILY"];
  for (const [value, want] of [
    ["a(b", '"a(b", sans-serif'], ["var(x)", '"var(x)", sans-serif'], ["Open Sans", '"Open Sans", sans-serif'], ["Inter Display 2", '"Inter Display 2", sans-serif'],
    ["Fira; Code", '"Fira; Code", monospace'], ["a/*b", '"a/*b", sans-serif'], ["[x", '"[x", sans-serif'], ["Inter", "Inter, sans-serif"],
    ["Inter, sans-serif", "Inter, sans-serif"], ['"Open Sans", serif', '"Open Sans", serif'], ["'Inter'", "'Inter'"], ["monospace", "monospace"], ["inherit", "inherit"],
  ] as const) {
    const r = emit(value, FONT);
    ok(`font family ${JSON.stringify(value)} is written whole in both files, with no warning (got ${r.tokens}; ${r.warned.join()})`, r.tokens === want && r.theme === want && r.warned.length === 0);
  }
  // the other risk: what really is rewritten is still said
  for (const [value, want] of [
    ["a\\b", '"a\\5c b", sans-serif'], ["Two\nLines", '"Two\\a Lines", sans-serif'], ['"Open Sans', "\\22 Open Sans"], ["Inter, sans-serif;", "Inter, sans-serif\\3b "],
    ["Save!", "Save\\21 "], ["Inter, var(x)", "Inter, var\\28 x\\29 "], ["'a", "\\27 a"],
  ] as const) {
    const r = emit(value, FONT);
    ok(`font family ${JSON.stringify(value)} is escaped, and the warning says so (got ${r.tokens}; ${r.warned.join()})`, r.tokens === want && r.theme === want && r.warned.join() === "f");
  }
  const text = emit("a(b", undefined);
  ok("the same text in a token that is no font family is escaped and reported, as before", text.tokens === "a\\28 b" && text.warned.join() === "f");
  // a text a font family aliases is a family too; one that another kind of token also reads keeps its plain value
  const alias = { name: "heading", type: "STRING", collection: "Type", collectionKey: "c1", key: "h1", scopes: FONT, values: { "Mode 1": { aliasOf: "f" } } };
  ok("a text a font family aliases is quoted without a warning", (() => { const r = emit("a(b", undefined, [alias]); return r.tokens === '"a(b", sans-serif' && r.warned.length === 0; })());
  const other = { name: "area", type: "STRING", collection: "Type", collectionKey: "c1", key: "g1", values: { "Mode 1": { aliasOf: "f" } } };
  ok("…and one another token reads as plain text is escaped, with its warning", (() => { const r = emit("a(b", undefined, [alias, other]); return r.tokens === "a\\28 b" && r.warned.join() === "f"; })());
  // a brand's own family
  fs.writeFileSync(vars, JSON.stringify({
    collections: [{ name: "Type", modes: ["Mode 1"], default: "Mode 1", key: "c1" }, { name: "Acme", modes: ["Mode 1"], default: "Mode 1", extended: true, key: "x1", parent: "Type", parentKey: "c1", parentModes: { "Mode 1": "Mode 1" } }],
    variables: [{ name: "f", type: "STRING", collection: "Type", collectionKey: "c1", key: "f1", scopes: FONT, values: { "Mode 1": "Inter" }, extensions: [{ collection: "Acme", collectionKey: "x1", values: { "Mode 1": "b(c" }, overrides: ["Mode 1"] }] },
      { name: "g", type: "STRING", collection: "Type", collectionKey: "c1", key: "g1", scopes: FONT, values: { "Mode 1": "Inter" }, extensions: [{ collection: "Acme", collectionKey: "x1", values: { "Mode 1": "b\\c" }, overrides: ["Mode 1"] }] }],
  }));
  const brand = run(dir, vars, "out");
  ok("a brand's family in quotes is not reported, and its escaped one is, naming the brand",
    readOr(path.join(dir, "out", "tokens.css")).includes('--f: "b(c", sans-serif;') && [...brand.err.matchAll(/token '(\w)' \((.*?)\) contains CSS-structural/g)].map((m) => `${m[1]}: ${m[2]}`).join("|") === "g: mode Mode 1 of 'Acme'");
}

fs.rmSync(tmp, { recursive: true, force: true });
report();

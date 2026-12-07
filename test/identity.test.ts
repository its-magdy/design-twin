// Token and component IDENTITY, against livetest-3's real export (test/fixtures/livetest3/, pruned from
// a live-test export, names replaced — pruned to the Spacing/Border Radius collections and to the
// instance skeleton of three screens, every other value copied, nothing hand-written).
//
// The defect under test: a pipeline that identifies a Figma variable — and a component — by NAME, while the
// export is keyed on the Figma KEY. Names are not unique: that export holds two `Spacing / Space 4` (24 and 16) and two
// `Spacing / Space 2`, and its screens' component keys were all re-minted by a file duplication.
//
// Run with:  bun test/identity.test.ts
// P1_SRC=<dir holding design-to-code/ and bridge/> runs the same checks against another checkout
// (that is how the "fails before" half of each check was demonstrated).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cliRunner } from "./cli-runner.ts";
import type { CliOpts, CliResult } from "./cli-runner.ts";
import { main as tokensMain, toCSS } from "../design-to-code/tokens.ts";
import { main as crossCheckMain } from "../design-to-code/cross-check.ts";
import { main as mapBootstrapMain } from "../design-to-code/map-bootstrap.ts";
import { main as mapValidateMain } from "../design-to-code/map-validate.ts";
import { pathToFileURL } from "node:url";
import { ok, report } from "./assert.ts";
import { must } from "./fixtures.ts";
import type {
  VariablesDoc, Variable, VariableCollection, VariableConflict, ComponentsCatalog, ComponentPropDef, IrNode, CrossCheckReport,
  ComponentProposal, CodeConnectMap, CrossCheckCoverage,
} from "../design-to-code/types.ts";
import type { MergedVariablesDoc } from "../bridge/src/variables-merge.ts";
import type { DtcgLeaf } from "../design-to-code/tokens.ts";
import type * as DesignDiffMod from "../design-to-code/design-diff.ts";
import type * as VariablesMergeMod from "../bridge/src/variables-merge.ts";

// The modules loaded through tryImport (P1_SRC may point them at another checkout — same exports).
type DesignDiffModule = typeof DesignDiffMod;
type VariablesMergeModule = typeof VariablesMergeMod;
/** mapping.reference.json: per screen, the reference matcher's verdict for every instance name. */
type MappingReference = Record<string, { instances: number; names: Record<string, { match: string | null; firstReason: string }> }>;
/** a screen export as this suite walks it */
interface ScreenFile { nodes: IrNode[] }

const SRC = process.env.P1_SRC || path.join(import.meta.dirname, "..");
const D2C = path.join(SRC, "design-to-code");
const FX = path.join(import.meta.dirname, "fixtures", "livetest3");
const read = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(FX, p), "utf8")) as T;
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "dt-identity-"));
// the first runs of each CLI are real children, the rest its main in-process (test/cli-runner.ts)
const RUNNERS: Readonly<Record<string, (args: string[], o?: CliOpts) => CliResult>> = {
  "tokens.ts": cliRunner(path.join(D2C, "tokens.ts"), tokensMain), "cross-check.ts": cliRunner(path.join(D2C, "cross-check.ts"), crossCheckMain),
  "map-bootstrap.ts": cliRunner(path.join(D2C, "map-bootstrap.ts"), mapBootstrapMain), "map-validate.ts": cliRunner(path.join(D2C, "map-validate.ts"), mapValidateMain),
  "drift-lint.ts": cliRunner(path.join(D2C, "drift-lint.ts"), null), // an async main: always a child
};
const node = (script: string, args: string[], opts: CliOpts = {}): CliResult => {
  const run = RUNNERS[script];
  if (run === undefined) throw new Error(`identity: no runner for ${script}`);
  return run(args, opts);
};
const tryImport = async <T>(p: string): Promise<T | null> => { try { return (await import(pathToFileURL(p).href)) as T; } catch { return null; } };

const POS = "pages/__Optimization_management_/positions___7314_87192";
const GP = "pages/__Optimization_management_/Studio_Configurations__1359_21337";
const CAT = "pages/In_progress/Create_Assembly_Type__18411_84111";
const K24 = "e26d506ea43ae0582896add59d9e04156fb3f6d5", K16 = "64928e3a5f094c0d9a2c916f50b98ff37c789882";

// ------------------------------------------------------------------ tokens.ts
console.log("tokens.js on the merged variables.json:");
{
  const out = tmp();
  const r = node("tokens.ts", [path.join(FX, "variables.json"), out, "--web", "tailwind", "--also-generic"]);
  const theme = fs.existsSync(path.join(out, "theme.css")) ? fs.readFileSync(path.join(out, "theme.css"), "utf8") : "";
  const css = fs.existsSync(path.join(out, "tokens.css")) ? fs.readFileSync(path.join(out, "tokens.css"), "utf8") : "";
  // tokens.dtcg.json read at the two top-level leaves this check names (their group key has no "/" in it).
  const dtcg = fs.existsSync(path.join(out, "tokens.dtcg.json")) ? JSON.parse(fs.readFileSync(path.join(out, "tokens.dtcg.json"), "utf8")) as Record<string, DtcgLeaf> : {};
  const warnings = r.stderr || "";
  ok("BOTH Space 4 variables reach theme.css — 24 and 16, each under its own name, neither silently dropped",
    /--spacing-figma-space-4-e26d506e: 24px;/.test(theme) && /--spacing-figma-space-4-64928e3a: 16px;/.test(theme));
  ok("and no bare name is left to mean whichever came last", !/--spacing(-figma)?-space-4: /.test(theme));
  ok("the warning names BOTH keys, BOTH values and the screen each came from — not 'later definition wins'",
    /e26d506e/.test(warnings) && /64928e3a/.test(warnings) && /"Mode 1":24/.test(warnings) && /"Desktop":16/.test(warnings)
      && /positions___7314_87192/.test(warnings) && /Create_Assembly_Type__18411_84111/.test(warnings) && !/later definition wins/.test(warnings));
  ok("tokens.css and tokens.dtcg.json keep both too, and the DTCG leaf carries its Figma key",
    /--Space-4-e26d506e: 24px;/.test(css) && /--Space-4-64928e3a: 16px;/.test(css)
      && !!dtcg["Space-4-e26d506e"] && dtcg["Space-4-e26d506e"].$extensions?.["figma.com"].key === K24);
  ok("`Space 3` (16) and `(Space 3)` (12) are two reachable properties in theme.css, not one",
    /--spacing-figma-space-3: 16px;/.test(theme) && /--spacing-figma-space-3-a96c665b: 12px;/.test(theme));
  ok("and the run WARNS about that pair (they are not folded silently)", /'Space 3', '\(Space 3\)'/.test(warnings) && /a96c665b/.test(warnings));
  ok("identical twins (the two `Space 2`, 8 everywhere) are emitted once and SAID to be two variables",
    (theme.match(/--spacing-figma-space-2(-[a-z0-9]+)?: /g) || []).length === 1 && /share the name 'Space 2'.*resolve identically/.test(warnings));

  // Order must not decide anything: the old emitters kept "the later one".
  const rev = clone(read<VariablesDoc>("variables.json")); must(rev.variables, "rev.variables").reverse();
  const revDir = tmp(); fs.writeFileSync(path.join(revDir, "v.json"), JSON.stringify(rev));
  node("tokens.ts", [path.join(revDir, "v.json"), revDir, "--web", "tailwind", "--also-generic"]);
  const decls = (t: string) => new Set((t.match(/^ {2}--[^\n]+$/gm) || []));
  const a = decls(theme), b = decls(fs.existsSync(path.join(revDir, "theme.css")) ? fs.readFileSync(path.join(revDir, "theme.css"), "utf8") : "");
  ok("reversing the input rows changes no name→value pair in theme.css", a.size > 0 && a.size === b.size && [...a].every((x) => b.has(x)));
}
{
  const out = tmp();
  const r = node("tokens.ts", [path.join(FX, POS + ".vars.json"), out, "--web", "tailwind", "--also-generic"]);
  const theme = fs.existsSync(path.join(out, "theme.css")) ? fs.readFileSync(path.join(out, "theme.css"), "utf8") : "";
  ok("a screen's OWN .vars.json (Jet Roles: one Space 4) gets the plain name, at the value its Figma binds: 24",
    r.status === 0 && /--spacing-figma-space-4: 24px;/.test(theme));
  ok("and even there `Space 3` keeps 16 — the screen's own slice does not collapse it onto `(Space 3)`'s 12",
    /--spacing-figma-space-3: 16px;/.test(theme) && /--spacing-figma-space-3-a96c665b: 12px;/.test(theme));
}
{
  const out = tmp();
  const r = node("tokens.ts", [path.join(FX, "design-system/tokens.json"), out, "--web", "tailwind", "--also-generic"]);
  const theme = fs.existsSync(path.join(out, "theme.css")) ? fs.readFileSync(path.join(out, "theme.css"), "utf8") : "";
  const css = fs.existsSync(path.join(out, "tokens.css")) ? fs.readFileSync(path.join(out, "tokens.css"), "utf8") : "";
  ok("no generated @theme variable redefines Tailwind's own scale: 0 lines of `--radius-xl:` (rounded-xl stays 12px)",
    r.status === 0 && (theme.match(/^ {2}--radius-xl:/gm) || []).length === 0 && !/^ {2}--radius-(l|s|m|full):/m.test(theme));
  ok("Figma's XL radius is still there, under its own namespace", /--radius-figma-xl: 16px;/.test(theme));
  ok("the 1e9 'fully rounded' sentinel never reaches CSS — 9999px instead", !/1000000000/.test(theme + css) && /--radius-figma-full: 9999px;/.test(theme) && /--Full: 9999px;/.test(css));
  const sw = tmp();
  node("tokens.ts", [path.join(FX, "design-system/tokens.json"), sw, "--native", "swiftui"]);
  const swift = fs.existsSync(path.join(sw, "DesignTokens.swift")) ? fs.readFileSync(path.join(sw, "DesignTokens.swift"), "utf8") : "";
  ok("…and SwiftUI gets `.infinity`, not 1000000000", /full: CGFloat = \.infinity/.test(swift) && !/1000000000/.test(swift));
}

// Two same-named aliases spell the same target NAME, but each collection has its own variable under that name:
// they mean two different variables, so they must not fold onto one declaration (they used to, on the raw
// `{aliasOf}` text, and the Local alias then pointed at the Lib colour).
console.log("tokens.js — same-named aliases are compared by the variable they mean:");
{
  const LIB_LOCAL: VariableCollection[] = [
    { name: "Lib", modes: ["Mode 1"], default: "Mode 1", theming: false },
    { name: "Local", modes: ["Mode 1"], default: "Mode 1", theming: false },
  ];
  const row = (name: string, collection: string, key: string, value: Variable["values"][string]): Variable =>
    ({ name, type: "COLOR", tier: "primitive", collection, key, values: { "Mode 1": value } });
  const aliasDoc = (localBlue: string): VariablesDoc => ({
    collections: LIB_LOCAL,
    variables: [
      row("Blue/600", "Lib", "aaaa1111aaaa1111", "#2563eb"),
      row("Blue/600", "Local", "bbbb2222bbbb2222", localBlue),
      row("Brand/Primary", "Lib", "cccc3333cccc3333", { aliasOf: "Blue/600" }),
      row("Brand/Primary", "Local", "dddd4444dddd4444", { aliasOf: "Blue/600" }),
    ],
  });
  const run = (doc: VariablesDoc) => {
    const dir = tmp(); fs.writeFileSync(path.join(dir, "v.json"), JSON.stringify(doc));
    const r = node("tokens.ts", [path.join(dir, "v.json"), dir, "--web", "tailwind"]);
    return { r, theme: fs.existsSync(path.join(dir, "theme.css")) ? fs.readFileSync(path.join(dir, "theme.css"), "utf8") : "" };
  };
  const diff = run(aliasDoc("#ff0000"));
  ok("aliases to two DIFFERENT same-named targets are both emitted, each pointing at its own collection's target",
    diff.r.status === 0
      && /--color-figma-brand-primary-cccc3333: var\(--color-figma-blue-600-aaaa1111\);/.test(diff.theme)
      && /--color-figma-brand-primary-dddd4444: var\(--color-figma-blue-600-bbbb2222\);/.test(diff.theme)
      && !/--color-figma-brand-primary: /.test(diff.theme));
  ok("and the run says they resolve DIFFERENTLY, not identically",
    /share the name 'Brand\/Primary' and resolve DIFFERENTLY/.test(diff.r.stderr || "") && !/'Brand\/Primary' but resolve identically/.test(diff.r.stderr || ""));
  const same = run(aliasDoc("#2563eb"));
  ok("aliases whose same-named targets are themselves identical still fold to ONE declaration",
    same.r.status === 0
      && (same.theme.match(/--color-figma-brand-primary(-[a-z0-9]+)?: /g) || []).length === 1
      && /--color-figma-brand-primary: var\(--color-figma-blue-600\);/.test(same.theme)
      && /'Brand\/Primary' but resolve identically/.test(same.r.stderr || ""));

  // Two identical copies of an alias cycle (A -> B -> A in each collection) fold, as they did when values were
  // compared as text; the comparison must not recurse forever.
  const cyc = toCSS({ collections: LIB_LOCAL, variables: [
    row("A", "Lib", "a1a1a1a1a1a1a1a1", { aliasOf: "B" }), row("B", "Lib", "b1b1b1b1b1b1b1b1", { aliasOf: "A" }),
    row("A", "Local", "a2a2a2a2a2a2a2a2", { aliasOf: "B" }), row("B", "Local", "b2b2b2b2b2b2b2b2", { aliasOf: "A" }),
  ] });
  ok("identical copies of an alias cycle fold to one declaration each (and the comparison terminates)",
    (cyc.match(/^ {2}--A(-[a-z0-9]+)?: /gm) || []).length === 1 && (cyc.match(/^ {2}--B(-[a-z0-9]+)?: /gm) || []).length === 1);

  // A library chain duplicated name for name in a local collection: each pair is compared once, not once per
  // mode per hop (that was (modes+1)^depth — 27 s at depth 15, 2 modes).
  const modes = ["M0", "M1", "M2", "M3"], depth = 60;
  const chain: Variable[] = [];
  for (const [ci, c] of ["Lib", "Local"].entries()) {
    for (let i = 0; i <= depth; i++) {
      const values = Object.fromEntries(modes.map((m) => [m, i === depth ? "#112233" : { aliasOf: "L" + (i + 1) }]));
      chain.push({ name: "L" + i, type: "COLOR", tier: "primitive", collection: c, key: (ci ? "b" : "a") + String(i).padStart(15, "0"), values });
    }
  }
  const t0 = performance.now();
  const chainCss = toCSS({ collections: ["Lib", "Local"].map((name) => ({ name, modes, default: "M0", theming: false })), variables: chain });
  const ms = performance.now() - t0;
  ok(`a ${depth}-hop alias chain duplicated in two collections folds once per name, in well under a second (${Math.round(ms)} ms)`,
    ms < 1000 && (chainCss.match(/^ {2}--L0(-[a-z0-9]+)?: /gm) || []).length === 1);

  // Extended-collection overrides follow the same rule as base values (#243): an override alias is compared by the
  // variable it means, and neither key order nor the order `overrides` lists its modes matters.
  const EXT_COLLS: VariableCollection[] = [
    ...LIB_LOCAL.map((c) => ({ ...c, modes: ["Light", "Dark"], default: "Light" })),
    { name: "Brand", modes: ["Light", "Dark"], default: "Light", theming: true, extended: true, parent: "Lib" },
  ];
  const extRow = (name: string, collection: string, key: string, value: string, extensions?: Variable["extensions"]): Variable =>
    ({ name, type: "COLOR", tier: "primitive", collection, key, values: { Light: value, Dark: value }, ...(extensions ? { extensions } : {}) });
  const extDoc = (localBlue: string, libExt: NonNullable<Variable["extensions"]>, localExt: NonNullable<Variable["extensions"]>): VariablesDoc => ({
    collections: EXT_COLLS,
    variables: [
      extRow("Blue", "Lib", "aaaa1111aaaa1111", "#2563eb"),
      extRow("Blue", "Local", "bbbb2222bbbb2222", localBlue),
      extRow("Primary", "Lib", "cccc3333cccc3333", "#000000", libExt),
      extRow("Primary", "Local", "dddd4444dddd4444", "#000000", localExt),
    ],
  });
  const rootPrimaries = (doc: VariablesDoc): number =>
    (must(toCSS(doc).split("}")[0], "root block").match(/^ {2}--Primary(-[a-z0-9]+)?: /gm) || []).length;
  const ext = (values: Record<string, Variable["values"][string]>, overrides: string[], key?: string): NonNullable<Variable["extensions"]> =>
    [key ? { collectionKey: key, values, overrides, collection: "Brand" } : { collection: "Brand", values, overrides }];
  ok("equal overrides written differently (key order, override order) fold to ONE declaration",
    rootPrimaries(extDoc("#2563eb",
      ext({ Light: { aliasOf: "Blue" }, Dark: "#111111" }, ["Light", "Dark"]),
      ext({ Dark: "#111111", Light: { aliasOf: "Blue" } }, ["Dark", "Light"]))) === 1);
  ok("…and overrides whose same-spelled aliases mean different values do NOT fold (they used to, on the raw JSON)",
    rootPrimaries(extDoc("#ff0000",
      ext({ Light: { aliasOf: "Blue" }, Dark: "#111111" }, ["Light"]),
      ext({ Light: { aliasOf: "Blue" }, Dark: "#111111" }, ["Light"]))) === 2);
  ok("…and overrides that really differ do NOT fold",
    rootPrimaries(extDoc("#2563eb",
      ext({ Light: "#111111", Dark: "#000000" }, ["Light"]),
      ext({ Light: "#222222", Dark: "#000000" }, ["Light"]))) === 2);
  ok("…and the same values overridden in different modes do NOT fold",
    rootPrimaries(extDoc("#2563eb",
      ext({ Light: "#111111", Dark: "#111111" }, ["Light"]),
      ext({ Light: "#111111", Dark: "#111111" }, ["Dark"]))) === 2);
}

// ------------------------------------------------------------------ design-diff.ts
console.log("design-diff.js — tokens are keyed by Figma key:");
{
  const dd = await tryImport<DesignDiffModule>(path.join(D2C, "design-diff.ts"));
  const base = read<VariablesDoc>("variables.json");
  const bump = (key: string, f: (v: Variable) => void) => { const d = clone(base); for (const v of must(d.variables, "d.variables")) if (v.key === key) f(v); return d; };
  const d1 = dd && dd.diffTokens(base, bump(K24, (v) => { v.values = { "Mode 1": 25 }; }));
  ok("changing ONLY the 24-valued Space 4 reports exactly one change, named with its key", (() => {
    if (!d1 || d1.changed.length !== 1) return false;
    const c0 = must(d1.changed[0], "d1.changed[0]");
    const m0 = must(c0.modes[0], "d1.changed[0].modes[0]");
    return /e26d506e/.test(c0.name) && m0.before === "24" && m0.after === "25";
  })());
  const d2 = dd && dd.diffTokens(base, bump(K16, (v) => { v.values = Object.assign({}, v.values, { Desktop: 17 }); }));
  ok("a change to the OTHER Space 4 is seen too (it is not shadowed)", (() => {
    if (!d2 || d2.changed.length !== 1) return false;
    const c0 = must(d2.changed[0], "d2.changed[0]");
    const m0 = must(c0.modes[0], "d2.changed[0].modes[0]");
    return /64928e3a/.test(c0.name) && m0.mode === "Desktop";
  })());
  const rev = clone(base); must(rev.variables, "rev.variables").reverse();
  const d3 = dd && dd.diffTokens(base, rev);
  ok("re-ordering the rows reports NOTHING (no false 24 → 16)", !!d3 && d3.summary.added + d3.summary.removed + d3.summary.changed === 0);
}

// ------------------------------------------------------------------ variables-merge.ts
console.log("variables-merge.js — same name, different key, is a conflict:");
{
  const vm = await tryImport<VariablesMergeModule>(path.join(SRC, "bridge", "src", "variables-merge.ts"));
  const merged = read<MergedVariablesDoc>("variables.json");
  const vmMod = must(vm, "variables-merge module (tryImport)");
  let acc: MergedVariablesDoc | null = null;
  for (const s of merged._slices) acc = vmMod.mergeVariablesDoc(acc, read<VariablesDoc>(must(s.file, `slice '${s.screen}' file`).replace(/\.json$/, ".vars.json")), { screen: s.screen, ...(s.file === undefined ? {} : { file: s.file }), at: s.at }).doc;
  const doc = must(acc, "merged variables doc (acc)");
  // a same-name conflict by name (a value-only conflict of that name is not the record these checks want)
  const sameName = (c: VariableConflict | undefined) => (c && c.kind === "same-name" ? c : undefined);
  const space4 = sameName((doc._conflicts || []).find((c) => c.name === "Space 4"));
  ok("replaying the five real pulls still ACCUMULATES", doc.variables.length === merged.variables.length);
  ok("`_conflicts` is not empty: the two `Space 4` are recorded, both keys, both values",
    !!space4 && space4.kind === "same-name" && space4.sameValue === false && space4.variants.map((v) => v.key).sort().join() === [K16, K24].sort().join());
  ok("…with the screens each came from (64928e3a only from the two Create Assembly Type pulls)",
    !!space4 && space4.variants.find((v) => v.key === K16)?.screens.join() === "Create_Assembly_Type__18411_84111,Create_Assembly_Type__18411_84502"
      && (space4.variants.find((v) => v.key === K24)?.screens.includes("positions___7314_87192") ?? false));
  ok("and mirrored into `hygiene`, the other place both skills say to read",
    doc.hygiene.some((h) => /CONFLICT/.test(h) && /'Space 4'/.test(h) && /e26d506e/.test(h) && /64928e3a/.test(h)));
  const space2 = sameName((doc._conflicts || []).find((c) => c.name === "Space 2"));
  ok("the two `Space 2` (8 under Desktop/Tablet/Mobile, 8 under Mode 1) are recorded as the same VALUE", !!space2 && space2.sameValue === true);
}

// ------------------------------------------------------------------ cross-check.ts
console.log("cross-check.js — attribution and the re-keyed catalog:");
/** cross-check --json output, or the empty stand-in for a run whose stdout did not parse (every check
 *  then fails) — that stand-in carries `coverage: {}`, hence the Partial coverage. */
type CcResult = Pick<CrossCheckReport, "findings"> & Partial<Omit<CrossCheckReport, "findings" | "coverage">> &
  { coverage?: Partial<CrossCheckCoverage> | null };
const cc = (screenRel: string, extra?: string[]): CcResult => {
  const r = node("cross-check.ts", [path.join(FX, screenRel + ".json"), "--design-system", path.join(FX, "design-system"), "--variables", path.join(FX, "variables.json"), "--json", ...(extra || [])]);
  try { return JSON.parse(r.stdout) as CcResult; } catch (e) { return { findings: [], coverage: {}, componentProposals: [] }; }
};
const blockerOn = (res: Pick<CrossCheckReport, "findings">, code: string, token?: string) => res.findings.some((f) => f.severity === "blocker" && f.code === code && (!token || f.token === token));
{
  const pos = cc(POS), cat = cc(CAT);
  ok("Jet Roles' own slice has ONE Space 4 (24, as the design system) — no token-name-collision blocker for it",
    Array.isArray(pos.findings) && pos.findings.length > 0 && !blockerOn(pos, "token-name-collision", "Space 4"));
  ok("the union's ambiguity is still said, once, as a note naming the screen it belongs to",
    pos.findings.some((f) => f.code === "token-name-collision-elsewhere" && f.severity === "info" && /Create_Assembly_Type__18411_84111/.test(f.message)));
  ok("Create Assembly Type's slice really carries both — there it IS a blocker, naming the 16-valued key",
    cat.findings.some((f) => f.severity === "blocker" && f.code === "token-name-collision" && f.token === "Space 4" && f.key === K16));
  ok("Guided Policies: no Space 4 blocker either", !blockerOn(cc(GP), "token-name-collision", "Space 4"));
}
{
  const ref = read<MappingReference>("mapping.reference.json");
  for (const [k, screenRel, min] of [["jet-roles", POS, 26], ["guided-policies", GP, 23]] as const) {
    const res = cc(screenRel);
    const props = res.componentProposals || [];
    const refEntry = must(ref[k], `mapping.reference.json['${k}']`);
    const refRows = refEntry.names;
    const refMatched = Object.entries(refRows).filter(([, r]) => r.match);
    const refResidual = Object.entries(refRows).filter(([, r]) => !r.match);
    // catalog-rekeyed is a warning with a confirm question, not a blocker.
    ok(`${k}: reports the copy/re-key case as its own finding (catalog-rekeyed, a warning to confirm), not catalog-covers-nothing`,
      res.findings.some((f) => f.code === "catalog-rekeyed" && f.severity === "warning" && !!f.confirm) && !res.findings.some((f) => f.code === "catalog-covers-nothing"));
    ok(`${k}: proposes ≥ 20 name+prop-signature matches (reference: ${min}) — ${props.length}`, props.length >= 20 && props.length === refMatched.length);
    ok(`${k}: name-for-name AND id-for-id the same as scripts-test/map-components.mjs`,
      refMatched.every(([n, r]) => props.some((p) => p.name === n && p.catalog?.id === r.match)) && props.every((p) => { const row = refRows[p.name]; return row && row.match === p.catalog?.id; }));
    ok(`${k}: the same ${refResidual.length}-name residual, with the same first reason`,
      (res.componentResidual || []).length === refResidual.length &&
        refResidual.every(([n, r]) => (res.componentResidual || []).some((x) => x.name === n && x.reasons[0] === r.firstReason)));
    ok(`${k}: every proposal waits for a person — none is pre-confirmed`, props.length > 0 && props.every((p) => p.confirmed === false));
    ok(`${k}: counts are over VISIBLE instances (${refEntry.instances}), like the build`, !!(res.coverage && res.coverage.instances === refEntry.instances));
  }
  // Tie-breaks the reference needed, checked individually.
  const byName = (res: CcResult) => new Map<string, ComponentProposal>((res.componentProposals || []).map((p) => [p.name, p]));
  const jr = byName(cc(POS));
  ok("tie-breaks: filter button → 326:2869, Header → 842:3470, Component 1 → 842:4815",
    jr.get("filter button")?.catalog?.id === "326:2869" && jr.get("Header")?.catalog?.id === "842:3470" && jr.get("Component 1")?.catalog?.id === "842:4815");
  ok("duplicated definitions (Button 1:1056 / 191:2702) are a harmless tie, not a failure",
    jr.get("Button")?.catalog?.id === "1:1056" && jr.get("Button")?.tie === "duplicate-definitions");
}
{
  // A genuinely unrelated pair: same names, different prop signatures → still "wrong catalog".
  const dir = tmp(), ds = path.join(dir, "ds");
  fs.mkdirSync(ds);
  for (const f of ["tokens.json", "components.library.json"]) fs.copyFileSync(path.join(FX, "design-system", f), path.join(ds, f));
  const cat = read<ComponentsCatalog>("design-system/components.local.json");
  for (const c of cat.components) {
    const p: Record<string, ComponentPropDef> = {};
    for (const [k, v] of Object.entries(c.props || {})) p["Other " + k] = Object.assign({}, v, v.options ? { options: v.options.map((o) => o + " (other)") } : {});
    c.props = p;
    if (c.type === "COMPONENT") c.type = "COMPONENT_SET";
  }
  fs.writeFileSync(path.join(ds, "components.local.json"), JSON.stringify(cat));
  const r = node("cross-check.ts", [path.join(FX, POS + ".json"), "--design-system", ds, "--json"]);
  let res: Partial<CrossCheckReport> = {}; try { res = JSON.parse(r.stdout) as CrossCheckReport; } catch (e) { /* stays empty */ }
  ok("an unrelated catalog (same names, different prop signatures) still reports catalog-covers-nothing, with no proposals",
    Array.isArray(res.findings) && res.findings.some((f) => f.code === "catalog-covers-nothing") && !res.findings.some((f) => f.code === "catalog-rekeyed") && !(res.componentProposals || []).length);

  // And the ordinary case: keys NOT re-minted → resolved by key, no re-key finding at all.
  const same = read<ComponentsCatalog>("design-system/components.local.json");
  const screen = read<ScreenFile>(POS + ".json");
  const keyOf = new Map<string, string | undefined>();
  const walk = (n: IrNode) => { if (n.type === "INSTANCE" && n.mainComponent) keyOf.set(n.mainComponent.setName || n.mainComponent.name, n.mainComponent.setKey || n.mainComponent.key); (n.children || []).forEach(walk); };
  screen.nodes.forEach(walk);
  for (const c of same.components) if (keyOf.has(c.name)) { const k = keyOf.get(c.name); if (k === undefined) delete c.key; else c.key = k; }
  fs.writeFileSync(path.join(ds, "components.local.json"), JSON.stringify(same));
  const r2 = node("cross-check.ts", [path.join(FX, POS + ".json"), "--design-system", ds, "--json"]);
  let res2: Partial<CrossCheckReport> = {}; try { res2 = JSON.parse(r2.stdout) as CrossCheckReport; } catch (e) { /* stays empty */ }
  ok("control: when the keys DO match, it is key coverage, not a re-key proposal",
    Array.isArray(res2.findings) && !res2.findings.some((f) => f.code === "catalog-rekeyed" || f.code === "catalog-covers-nothing") && (res2.coverage?.matchedByLocalKey ?? 0) > 0);
}

// ------------------------------------------------------------------ map-bootstrap / drift-lint (226, 103)
console.log("map-bootstrap.js --from-proposals / drift-lint.js:");
{
  const dir = tmp();
  const report0 = path.join(dir, "pos.cross.json");
  fs.writeFileSync(report0, JSON.stringify(cc(POS)));
  const map = path.join(dir, "codeconnect.local.json");
  const none = node("map-bootstrap.ts", [path.join(FX, "design-system/components.local.json"), "--out", map, "--from-proposals", report0]);
  ok("nothing confirmed → nothing written, exit 1 (proposals are never accepted automatically)", none.status === 1 && !fs.existsSync(map));
  const rep = JSON.parse(fs.readFileSync(report0, "utf8")) as CrossCheckReport;
  const accept = new Set(["Button", "Header", "Pagination"]);
  for (const p of rep.componentProposals || []) if (accept.has(p.name)) p.confirmed = true;
  fs.writeFileSync(report0, JSON.stringify(rep));
  const yes = node("map-bootstrap.ts", [path.join(FX, "design-system/components.local.json"), "--out", map, "--from-proposals", report0]);
  const m: Pick<CodeConnectMap, "components"> = fs.existsSync(map) ? JSON.parse(fs.readFileSync(map, "utf8")) as CodeConnectMap : { components: {} };
  const btn: Pick<ComponentProposal, "instanceKeys" | "catalog"> = (rep.componentProposals || []).find((p) => p.name === "Button") || { instanceKeys: [], catalog: null };
  const btnKey0 = must(btn.instanceKeys[0], "btn.instanceKeys[0]");
  ok("stubs ONLY the 3 confirmed, filed under the screen's own instance key, pointing at the catalog key",
    yes.status === 0 && Object.keys(m.components).length === 3 && !!m.components[btnKey0] && must(m.components[btnKey0], "m.components[btnKey0]").figma.key === btn.catalog?.key);
  ok("the stub map is schema-valid", node("map-validate.ts", [map]).status === 0);
  node("map-bootstrap.ts", [path.join(FX, "design-system/components.local.json"), "--out", map]);
  const m2: Pick<CodeConnectMap, "components"> = fs.existsSync(map) ? JSON.parse(fs.readFileSync(map, "utf8")) as CodeConnectMap : { components: {} };
  // The catalog key must exist for the second half to test anything (a `?? ""` fallback would pass on any map).
  const btnCatalogKey = btn.catalog?.key;
  ok("a later plain map-bootstrap keeps the confirmed entry under the instance key (it would otherwise unmap the screen again)",
    btnCatalogKey !== undefined && !!m2.components[btnKey0] && !m2.components[btnCatalogKey]);
  const dl = node("drift-lint.ts", [map, path.join(FX, "design-system/components.local.json"), "--screen", path.join(FX, POS + ".json")]);
  ok("drift-lint now resolves those instances through the map (screen coverage > 0)", /SCREEN COVERAGE: [1-9]\d*\//.test(dl.stderr));

  const fresh = path.join(dir, "fresh.json");
  node("map-bootstrap.ts", [path.join(FX, "design-system/components.local.json"), "--out", fresh]);
  const dl0 = node("drift-lint.ts", [fresh, path.join(FX, "design-system/components.local.json"), "--screen", path.join(FX, POS + ".json")]);
  // catalog-rekeyed is a warning with a question to confirm — exit 0, not 1.
  ok("with a catalog-only map, drift-lint names the re-key case (a warning to confirm, exit 0) instead of 'not the library this screen is built from'",
    dl0.status === 0 && /^warn {3}\[catalog-rekeyed\]/m.test(dl0.stderr) && /Confirm: /.test(dl0.stderr) && !/not the library this screen is built from/.test(dl0.stderr));
}

report();

// What a second pull must not get wrong: a plan row that keeps an answer the design no longer supports, and a diff that
// misses a real change or lists one nobody made. Offline: plan-skeleton.ts merge, design-diff.ts, screen-diff.ts and
// bridge/src/variables-merge.ts, on hand-built exports.
//   bun test/resync.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { cliRunner } from "./cli-runner.ts";
import { fakeWorld } from "./fake-figma.ts";
import type { FakeVariable } from "./fake-figma.ts";
import { codeMap, must, screenExport, tokens } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { keepLibraryVariables, mergeVariablesDoc } from "../bridge/src/variables-merge.ts";
import { diffTokens, markdown } from "../design-to-code/design-diff.ts";
import { main as planMain, mapKeysOf, merge, seed, skeleton } from "../design-to-code/plan-skeleton.ts";
import { diffScreens } from "../design-to-code/screen-diff.ts";
import type { CodeConnectMap, Plan, PlanComponentRow, PlanTokenRow } from "../design-to-code/types.ts";

const box = (w = 40, h = 40, x = 0, y = 0) => ({ w, h, x, y });
const screen = (children: NodeInput[], root: Partial<NodeInput> = {}) => screenExport([{ type: "FRAME", id: "1:1", name: "Home", x: 0, y: 0, box: box(400, 300), ...root, children }], { screen: "Home", nodeId: "1:1", exportedAt: "2026-12-01T00:00:00Z" });
const answer = <R extends object>(row: R | undefined, a: Partial<R>): void => { Object.assign(must(row, "row"), a); };

console.log("\nplan: a hidden layer is shown:");
{
  const vars = tokens({ variables: [{ name: "Accent", key: "v1", type: "COLOR", collection: "Theme", values: { M: "#112233" } }] });
  const at = (hidden: boolean) => skeleton({ doc: screen([{ type: "FRAME", id: "2:1", name: "Badge", ...(hidden ? { hidden: true } : {}), tokens: { fills: "Accent" } }]), vars });
  const again = (prev: Plan, hidden: boolean): PlanTokenRow => must(merge(at(hidden), prev).plan.tokens?.[0], "token row");
  const before = at(true);
  const shown = again(before, false);
  check("the hidden-only verdict and its decision go, so the row asks for a token", before.tokens[0]?.verdict === "hidden-only" && shown.verdict === null && shown.decision === undefined && shown.sites?.visible === 1);
  check("still hidden: the row stays hidden-only", again(before, true).verdict === "hidden-only" && !!again(before, true).decision);
  const filled = at(true);
  answer<PlanTokenRow>(filled.tokens[0], { codeToken: "--accent", decision: "shown in the empty state" });
  const kept = again(filled, false);
  check("a person's token and their own decision stay", kept.codeToken === "--accent" && kept.decision === "shown in the empty state" && kept.verdict === null);
  const decided = at(false);
  answer<PlanTokenRow>(decided.tokens[0], { codeToken: "--accent", verdict: "exact" });
  check("a visible row's own verdict stays, also once its layer is hidden", again(decided, false).verdict === "exact" && again(decided, true).verdict === "exact");
}

console.log("\nplan: an instance shows another component, or other props:");
{
  const inst = (key: string, setKey: string | null, name: string, props = {}): NodeInput => ({ type: "INSTANCE", id: "2:4", name: "Action", box: box(), mainComponent: { name, key, ...(setKey ? { setKey, setName: name } : {}) }, props });
  const plan = (n: NodeInput, map?: CodeConnectMap) => skeleton({ doc: screen([n]), ...(map ? { mapKeys: mapKeysOf(map) } : {}) });
  const row = (p: Plan): PlanComponentRow => must(p.components?.[0], "component row");
  const mine = { mapModule: "src/ui/Button.tsx", verdict: "reused", decision: "the app's button", matchedByName: "Button", seededFrom: "Other.json" };
  const answered = plan(inst("b1", "B", "Button"));
  answer<PlanComponentRow>(answered.components[0], mine);
  answer(answered.anchors["2:4"], { mapModule: "src/ui/Button.tsx" });
  answer(answered.anchors["1:1"], { mapModule: "src/Home.tsx" });
  const swapped = merge(plan(inst("l1", "L", "Link")), answered);
  const s = row(swapped.plan);
  check("a swap drops the old component's module, verdict, decision and marks", s.name === "Link" && s.mapModule === "" && s.verdict === null && s.decision === undefined && s.matchedByName === undefined && s.seededFrom === undefined);
  check("…and the anchor that named the old module, not the others", swapped.plan.anchors?.["2:4"]?.mapModule === "" && swapped.plan.anchors["1:1"]?.mapModule === "src/Home.tsx");
  check("…and says which instance", swapped.swapped.length === 1 && /Action.*2:4.*Button.*Link/.test(swapped.swapped[0] ?? ""));
  const kept = (n: NodeInput, prev: Plan = answered): boolean => { const m = merge(plan(n), prev), r = row(m.plan); return r.mapModule === mine.mapModule && r.verdict === "reused" && r.decision === mine.decision && !m.swapped.length; };
  check("another variant of the same set is the same component", kept(inst("b2", "B", "Button")));
  check("a component that became a variant of a new set is the same one", (() => { const p = plan(inst("b1", null, "Button")); answer<PlanComponentRow>(p.components[0], mine); return kept(inst("b1", "B", "Button"), p); })());
  check("a row with no key says nothing about a swap", (() => { const p = plan(inst("b1", "B", "Button")); answer<PlanComponentRow>(p.components[0], { ...mine, key: null, setKey: null }); return kept(inst("l1", "L", "Link"), p); })());
  check("a sibling plan then fills the emptied row", (() => {
    const sib = plan(inst("l1", "L", "Link")); answer<PlanComponentRow>(sib.components[0], { mapModule: "src/ui/Link.tsx", verdict: "reused" });
    const p = structuredClone(swapped.plan); seed(p, sib, "Sib.json"); return row(p).mapModule === "src/ui/Link.tsx";
  })());

  const chipMap = (base = "@/chip") => codeMap({ Chip: { figma: { name: "Chip", key: "C" }, code: { module: base, export: "Chip" }, props: {}, variantOverrides: [{ when: { Featured: "true" }, code: { module: "@/featured", export: "FeaturedChip" } }] } });
  const chip = (featured: string, map?: CodeConnectMap) => plan(inst("c1", "C", "Chip", { Featured: featured }), map);
  const first = chip("true", chipMap());
  const after = row(merge(chip("false", chipMap()), first).plan);
  check("changed props: the module the map gave the old ones follows the map", row(first).mapModule === "@/featured" && after.mapModule === "@/chip" && after.codeUsage?.module === "@/chip");
  check("…back again on a third run", row(merge(chip("true", chipMap()), merge(chip("false", chipMap()), first).plan).plan).mapModule === "@/featured");
  check("…also when the map itself changed, and the verdict stays", (() => { const p = chip("false", chipMap()); answer<PlanComponentRow>(p.components[0], { verdict: "reused" }); const r = row(merge(chip("false", chipMap("@/chip2")), p).plan); return r.mapModule === "@/chip2" && r.verdict === "reused"; })());
  const own = chip("true", chipMap()); answer<PlanComponentRow>(own.components[0], { mapModule: "@/mine" });
  check("a person's own module stays", row(merge(chip("false", chipMap()), own).plan).mapModule === "@/mine");
  check("…also after a run where the map gave the same one", (() => {
    const p = chip("false", chipMap("@/old")); answer<PlanComponentRow>(p.components[0], { mapModule: "@/mine" });
    const agreed = merge(chip("false", chipMap("@/mine")), p).plan, again = merge(chip("false", chipMap("@/mine")), agreed).plan;
    return row(merge(chip("false", chipMap("@/new")), again).plan).mapModule === "@/mine";
  })());
  check("a person's module on a row the map did not cover stays when a map arrives", (() => { const p = chip("true"); answer<PlanComponentRow>(p.components[0], { mapModule: "@/mine" }); return row(merge(chip("true", chipMap()), p).plan).mapModule === "@/mine"; })());

  // a plan an earlier version already re-ran: the module of the old props beside the usage of the new ones
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-resync-"));
  try {
    const write = (f: string, d: unknown): void => fs.writeFileSync(path.join(dir, f), JSON.stringify(d));
    const old = chip("false", chipMap()); answer<PlanComponentRow>(old.components[0], { mapModule: "@/featured" });
    write("s.json", screen([inst("c1", "C", "Chip", { Featured: "false" })])); write("s.vars.json", { variables: [] }); write("map.json", chipMap()); write("plan.json", old);
    const run = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "plan-skeleton.ts"), planMain);
    const args = ["s.json", "s.vars.json", "ds", "--map", "map.json", "--out", "plan.json"];
    const r = run(args, { cwd: dir });
    check(`a plan already re-run by an earlier version is told apart from nothing, so it is named (exit ${r.status})`, r.status === 0 && /@\/featured/.test(r.stderr) && /@\/chip/.test(r.stderr) && /Action \(2:4\)/.test(r.stderr));
    write("s.json", screen([inst("l1", "L", "Link")]));
    check("a swap is named on stderr", /1 instance\(s\) show another component.*Action \(2:4\)/.test(run(args, { cwd: dir }).stderr));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

console.log("\ntoken diff: names, scopes and the rest:");
{
  const doc = (o: { v?: string; c?: string; scopes?: string[]; alias?: string; extra?: object } = {}) => tokens({
    collections: [{ name: o.c ?? "Theme", key: "c1", modes: ["Light"], default: "Light" }],
    variables: [
      { name: o.v ?? "blue/500", key: "v1", type: "COLOR", collection: o.c ?? "Theme", collectionKey: "c1", values: { Light: "#1122ff" }, ...(o.scopes ? { scopes: o.scopes } : {}), ...o.extra },
      { name: "brand", key: "v2", type: "COLOR", collection: o.c ?? "Theme", collectionKey: "c1", values: { Light: { aliasOf: o.alias ?? o.v ?? "blue/500" } } },
    ],
  });
  const none = (a: ReturnType<typeof doc>, b: ReturnType<typeof doc>): boolean => /Nothing changed/.test(markdown(diffTokens(a, b), "x"));
  const r = diffTokens(doc(), doc({ v: "indigo/500" }));
  check("a renamed variable is one rename, not a removal and an addition", r.changed.length === 1 && r.changed[0]?.fields[0]?.field === "name" && r.changed[0].fields[0].before === "blue/500" && r.changed[0].fields[0].after === "indigo/500" && !r.added.length && !r.removed.length);
  check("…and the alias that follows it did not change its value", r.changed[0]?.key === "v1" && r.changed[0].modes.length === 0);
  check("…the report shows old → new", /`indigo\/500`.*name: blue\/500 → indigo\/500/.test(markdown(r, "x")));
  check("an alias pointed at another variable is still a value change", diffTokens(doc(), doc({ alias: "red/500" })).changed[0]?.modes[0]?.after?.includes("red/500") === true);
  const c = diffTokens(doc(), doc({ c: "Brand" }));
  check("a renamed collection is one collection change, not one per variable", c.changed.length === 0 && c.collections.length === 1 && c.collections[0]?.before === "Theme" && c.collections[0].after === "Brand" && !none(doc(), doc({ c: "Brand" })));
  const all = diffTokens(doc(), doc({ v: "indigo/500", c: "Brand" }));
  check("both renamed: both reported", all.changed.length === 1 && all.collections.length === 1);
  const sc = diffTokens(doc({ scopes: ["ALL_SCOPES"] }), doc({ scopes: ["FRAME_FILL", "TEXT_FILL"] }));
  check("changed scopes are a change", sc.changed.length === 1 && sc.changed[0]?.fields[0]?.field === "scopes" && /FRAME_FILL, TEXT_FILL/.test(sc.changed[0].fields[0].after ?? ""));
  check("…their order is not", none(doc({ scopes: ["TEXT_FILL", "FRAME_FILL"] }), doc({ scopes: ["FRAME_FILL", "TEXT_FILL"] })));
  check("a description and code syntax count too", diffTokens(doc(), doc({ extra: { description: "links", codeSyntax: { WEB: "--b" } } })).changed[0]?.fields.map((f) => f.field).join() === "description,codeSyntax");
  check("where the record came from (remote, publish, tier) does not", none(doc(), doc({ extra: { remote: true, publish: "changed", tier: "semantic" } })));
  const pair = (a: string, b: string) => tokens({ variables: [{ name: a, key: "k1", type: "FLOAT", values: { M: 1 } }, { name: b, key: "k2", type: "FLOAT", values: { M: 2 } }, { name: "use", key: "k3", type: "FLOAT", values: { M: { aliasOf: "a" } } }] });
  check("two variables that swapped names: an alias with the same text points at the other one, a value change", (() => { const u = diffTokens(pair("a", "b"), pair("b", "a")).changed.find((x) => x.key === "k3")?.modes[0]; return u?.before === '{"aliasOf":"b"}' && u.after === '{"aliasOf":"a"}'; })());
  const ext = (n: string) => tokens({ collections: [{ name: n, key: "x1", modes: ["A"], extended: true }], variables: [{ name: "a", key: "v1", type: "FLOAT", collection: "Base", values: { M: 1 }, extensions: [{ collection: n, collectionKey: "x1", values: { A: 2 }, overrides: ["A"] }] }] });
  check("a renamed extended collection is not a value change of what it overrides", diffTokens(ext("Acme"), ext("Acme 2")).changed.length === 0);

  const merged = mergeVariablesDoc(mergeVariablesDoc(null, doc({ scopes: ["ALL_SCOPES"], extra: { description: "links" } }), { screen: "A", at: "2026-12-01T00:00:00Z" }).doc, doc({ v: "indigo/500", c: "Brand" }), { screen: "A", at: "2026-12-02T00:00:00Z" }).doc;
  const v = must(merged.variables?.[0], "merged variable");
  check("variables.json takes the new name of a variable whose value did not change", v.name === "indigo/500" && v.collection === "Brand");
  check("…and a cleared description is cleared", v.description === undefined && v.scopes === undefined);
  const slice = (vs: Parameters<typeof tokens>[0]["variables"], prev: unknown = null) => mergeVariablesDoc(prev, tokens({ variables: vs ?? [] }), { screen: prev ? "B" : "A", at: "2026-12-01T00:00:00Z" });
  const uses = { name: "use", key: "k3", type: "COLOR" as const, values: { M: { composed: { color: { aliasOf: "a" }, opacity: 50 } } }, extensions: [{ collection: "X", collectionKey: "x", values: { M: { aliasOf: "a" } }, overrides: ["M"] }] };
  const a = (name: string, more = {}) => ({ name, key: "k1", type: "COLOR" as const, values: { M: "#000000" }, ...more });
  const kept = slice([a("new")], slice([a("a"), uses]).doc);
  check("a variable another screen carried still finds the renamed one", JSON.stringify(kept.doc.variables?.[1]).split('"aliasOf":"new"').length === 3 && !JSON.stringify(kept.doc.variables).includes('"aliasOf":"a"'));
  check("a mode that is itself called aliasOf keeps its text", slice([a("new")], slice([a("a"), { name: "s", key: "k4", type: "STRING", values: { aliasOf: "a" } }]).doc).doc.variables?.[1]?.values.aliasOf === "a");
  check("a changed value keeps an unresolved collection and the private mark, and what a brand overrides", (() => { const d = slice([a("a", { remote: true, values: { M: "#ffffff" } })], slice([a("a", { collection: "Theme", hiddenFromPublishing: true, extensions: uses.extensions })]).doc).doc.variables?.[0]; return d?.collection === "Theme" && d.hiddenFromPublishing === true && JSON.stringify(d.extensions?.[0]?.values) === '{"M":{"aliasOf":"a"}}'; })());
  check("a pull that did not see an extension, or a private mark, does not clear it", (() => { const d = slice([a("a", { remote: true })], slice([a("a", { hiddenFromPublishing: true, extensions: uses.extensions })]).doc).doc.variables?.[0]; return d?.hiddenFromPublishing === true && d.extensions?.length === 1; })());
}

console.log("\nvariables.json: a hygiene line a later pull fixed:");
{
  type Vars = NonNullable<Parameters<typeof tokens>[0]["variables"]>;
  const V = (name: string, key: string, more: object = {}) => ({ name, key, type: "COLOR" as const, collection: "Theme", values: { M: "#000000" }, scopes: ["ALL_SCOPES"], ...more });
  const fixed = { scopes: ["FRAME_FILL"] };
  const all = (name: string) => `ALL_SCOPES on '${name}' (pollutes every picker)`;
  const raw = (name: string) => `semantic color '${name}' holds a raw value in a multi-mode collection (breaks theming)`;
  const broken = (name: string) => `broken alias in '${name}' — target V:9 could not be resolved`;
  const pull = (prev: unknown, variables: Vars, hygiene: string[], screen = "A") => mergeVariablesDoc(prev, { ...tokens({ variables }), hygiene }, { screen, at: "2026-12-01T00:00:00Z" }).doc;
  const lines = (first: [Vars, string[]], ...later: [Vars, string[], string?][]): string => JSON.stringify(later.reduce((d, [v, h, s]) => pull(d, v, h, s), pull(null, ...first)).hygiene);
  const is = (got: string, want: string[]): boolean => got === JSON.stringify(want);

  check("renamed, still wrong: one line, under the new name", is(lines([[V("a", "k1")], [all("a")]], [[V("b", "k1")], [all("b")]]), [all("b")]));
  check("scopes narrowed, same name: the line goes", is(lines([[V("a", "k1")], [all("a")]], [[V("a", "k1", fixed)], []]), []));
  check("both at once: the line goes", is(lines([[V("a", "k1")], [all("a")]], [[V("b", "k1", fixed)], []]), []));
  check("each kind of line about a variable", is(lines([[V("it's 'x'", "k1")], [all("it's 'x'"), raw("it's 'x'"), broken("it's 'x'")]], [[V("b", "k1")], []]), []));
  check("one problem fixed: the other line stays", is(lines([[V("a", "k1")], [all("a"), raw("a")]], [[V("a", "k1")], [raw("a")]]), [raw("a")]));
  check("a variable only another screen carried keeps its line", is(lines([[V("a", "k1")], [all("a")]], [[V("z", "k2")], [all("z")], "B"]), [all("a"), all("z")]));
  check("two variables of one name, one pulled again: the line may be the other's, so it stays", is(lines([[V("a", "k1"), V("a", "k2")], [all("a")]], [[V("b", "k1", fixed)], [], "B"]), [all("a")]));
  check("…but not when the other one's own record shows it never had the problem", is(lines([[V("a", "k1"), V("a", "k2", fixed)], [all("a")]], [[V("b", "k1", fixed)], [], "B"]), []));
  check("a line an earlier version left about a name nothing has goes", is(lines([[V("b", "k1")], [all("a")]], [[V("z", "k2")], [], "B"]), []));
  check("a line about something else stays", is(lines([[V("a", "k1")], ["3 variable(s) referenced by this file"]], [[V("a", "k1")], []]), ["3 variable(s) referenced by this file"]));
  const changed = lines([[V("a", "k1")], []], [[V("a", "k1", { values: { M: "#ffffff" } })], [], "B"], [[V("b", "k1", { values: { M: "#ffffff" } })], [], "B"]);
  check("a value conflict is a record of what happened, so it stays", /CONFLICT: 'a'/.test(changed));

  const two = { M: "#000000", N: "#111111" }, dead = { M: { aliasOf: "V:9" } };
  check("a colour whose collection this pull could not resolve keeps its raw-value line", is(lines([[V("a", "k1", { values: two })], [raw("a")]], [[V("b", "k1", { values: two, collection: undefined })], [], "B"]), [raw("b")]));
  const inTheme = (modes: string[], next: Vars) => { const c = tokens({ collections: [{ name: "Theme", key: "c1", modes }], variables: [V("a", "k1", { collectionKey: "c1" })] });
    return JSON.stringify(mergeVariablesDoc(mergeVariablesDoc(null, { ...c, hygiene: [raw("a")] }, { screen: "A" }).doc, { ...tokens({ variables: next }), hygiene: [] }, { screen: "B" }).doc.hygiene); };
  check("…the collection's modes count, not the values the record has", [[V("z", "k2")], [V("a", "k1", { collection: undefined })]].every((next) => is(inTheme(["Day", "Night"], next), [raw("a")])));
  check("…so in a one-mode collection the line is not this variable's", is(inTheme(["Day"], [V("z", "k2")]), []));
  check("a malformed extension in the file on disk does not stop a pull", is(JSON.stringify(pull({ variables: [{ ...V("a", "k1"), extensions: [null] }], hygiene: ["file line"] }, [V("z", "k2")], []).hygiene), ["file line"]));
  check("a colour that is an alias now drops its raw-value line, even with its collection unresolved", !lines([[V("a", "k1", { values: two })], [raw("a")]], [[V("a", "k1", { values: { M: { aliasOf: "z" }, N: { aliasOf: "z" } }, collection: undefined })], [], "B"]).includes("semantic"));
  check("other screens' raw colours and broken aliases stay too", is(lines([[V("a", "k1", { values: two }), V("c", "k2", { values: { M: { composed: { color: { aliasOf: "V:9" }, opacity: 50 } } } })], [raw("a"), broken("c")]], [[V("z", "k3")], [], "B"]), [raw("a"), broken("c")]));
  const brand = (values: object) => ({ extensions: [{ collection: "Brand", collectionKey: "x", values, overrides: ["M"] }] });
  check("a broken alias in a brand this pull did not read stays, under the variable's new name", is(lines([[V("a", "k1", brand(dead))], [all("a"), broken("a")]], [[V("b", "k1", fixed)], [], "B"]), [broken("b")]));
  check("…and goes once a pull reads the brand without it", is(lines([[V("a", "k1", brand(dead))], [broken("a")]], [[V("a", "k1", brand({ M: "#111111" }))], [], "B"]), []));
  check("a healthy brand that was not read does not keep the line about the variable's own alias", is(lines([[V("a", "k1", { values: dead, ...brand({ M: "#111111" }) })], [broken("a")]], [[V("a", "k1", { values: dead })], [], "B"]), []));

  // The library count is about a whole pull, so the merged file has one, its own.
  const count = (n: number) => `${n} variable(s) referenced by this file come from a published LIBRARY, not this file — included below with remote:true (getLocalVariablesAsync cannot enumerate them)`;
  const lib = (...keys: string[]): Vars => keys.map((k) => V(k, k, { ...fixed, remote: true }));
  const own = V("own", "own", fixed);
  const A: [Vars, string[]] = [[own, ...lib("a", "b", "c")], [count(3)]], B: [Vars, string[], string] = [[own, ...lib("c", "d")], [count(2)], "B"];
  check("a single pull's library count is as the plugin wrote it", is(JSON.stringify(pull(null, ...A).hygiene), [count(3)]));
  check("two screens' library counts become the merged file's one count", is(lines(A, B), [count(4)]));
  check("…also when both screens have the same count", is(lines([lib("a", "b"), [count(2)]], [lib("c", "d"), [count(2)], "B"]), [count(4)]));
  check("…and when the second screen adds no new one", is(lines(A, [lib("a"), [count(1)], "B"]), [count(3)]));
  check("…and pulling a screen again changes nothing", is(lines(A, B, A, B), [count(4)]));
  check("a pull with no library variable keeps the count of those still in the file", is(lines(A, [[own], [], "B"]), [count(3)]));
  check("the first library variables of a later pull are counted", is(lines([[own], []], B), [count(2)]));
  check("no line is left once no variable is a library's: their own file was pulled", is(lines([lib("a"), [count(1)]], [[V("a", "a", fixed)], [], "B"]), []));
  check("a file that already holds several counts gets one", is(JSON.stringify(pull({ variables: lib("a", "b", "c"), hygiene: [count(2), "file line", count(1)] }, [own], []).hygiene), [count(3), "file line"]));
  const clash = lines([[...lib("a"), V("x", "k1"), V("n", "n1", fixed)], [count(1), all("x"), broken("x")]], [[...lib("b", "c"), V("n", "n1", { ...fixed, values: { M: "#ffffff" } }), V("n", "n2", fixed)], [count(2), all("n")], "B"]);
  check("the other lines stay beside it", clash.includes(count(3)) && !clash.includes(count(2)) && clash.includes(all("x")) && clash.includes(all("n")) && /CONFLICT: 'n'/.test(clash) && /CONFLICT \(same name\)/.test(clash));

  // The lines are the plugin's own text: its real code writes them here, so a reworded one fails.
  const read = async (name: string, more: Partial<FakeVariable>, remote: string[] = []) => {
    const coll = { id: "C:1", name: "Theme", key: "c1", defaultModeId: "m1", modes: [{ modeId: "m1", name: "Light" }, { modeId: "m2", name: "Dark" }] };
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const v = (id: string, o: Partial<FakeVariable>): FakeVariable => ({ id, key: id, name: "x", resolvedType: "COLOR", variableCollectionId: "C:1", scopes: ["FRAME_FILL"], codeSyntax: {}, remote: false, valuesByMode: { m1: black, m2: black }, ...o });
    const ds = await fakeWorld({ collections: { "C:1": coll }, remote: { variables: Object.fromEntries(remote.map((id) => [id, v(id, { name: id, remote: true })])) }, variables: { "V:1": v("V:1", { name, ...more }), "V:2": v("V:2", { name: "base", resolvedType: "FLOAT", valuesByMode: { m1: 1, m2: 2 } }) } }).api.buildDesignSystem();
    return { collections: ds.collections, variables: ds.variables, hygiene: ds.hygiene };
  };
  const alias = (id: string) => ({ type: "VARIABLE_ALIAS", id });
  const bad = [await read("accent/main", { scopes: ["ALL_SCOPES"] }), await read("accent/main", { valuesByMode: { m1: alias("V:gone"), m2: alias("V:gone") } })];
  const good = await read("accent/primary", { resolvedType: "FLOAT", valuesByMode: { m1: alias("V:2"), m2: alias("V:2") } });
  const said = bad.flatMap((d) => d.hygiene);
  check(`the plugin says all three kinds (${said.length} lines)`, [/^ALL_SCOPES on/, /^semantic color/, /^broken alias in/].every((re) => said.some((h) => re.test(h) && h.includes("'accent/main'"))) && !good.hygiene.length);
  check("…and none is left after the variable is renamed and fixed", bad.every((d) => mergeVariablesDoc(mergeVariablesDoc(null, d, { screen: "A" }).doc, good, { screen: "A" }).doc.hygiene.every((h) => /^CONFLICT/.test(h))));
  const uses = (...ids: [string, string]) => read("accent/main", { valuesByMode: { m1: alias(ids[0]), m2: alias(ids[1]) } }, ids);
  const both = mergeVariablesDoc(mergeVariablesDoc(null, await uses("L:1", "L:2"), { screen: "A" }).doc, await uses("L:2", "L:3"), { screen: "B" }).doc.hygiene.filter((h) => h.includes("published LIBRARY"));
  check("the plugin's own library counts, 2 and 2, become one line that says 3", both.length === 1 && must(both[0], "count") === count(3));
}

console.log("\nvariables.json: brands (extended collections) read by different pulls:");
{
  // One library base with two modes; each brand overrides Light and inherits Dark.
  type Brand = { name: string; remote?: boolean; light?: string; dark?: string; parent?: string; modes?: object };
  const read = (brands: Brand[], o: { light?: string; dark?: string; hygiene?: string[]; bare?: Brand[]; type?: "COLOR" | "STRING"; none?: boolean } = {}) => {
    const dark = o.dark ?? "#000000";
    return { ...tokens({
      collections: [{ name: "Base", key: "base", modes: ["Light", "Dark"], default: "Light" }, ...[...brands, ...(o.bare ?? [])].map((b) => ({ name: b.name, key: "k-" + b.name, modes: ["Sun", "Night"], extended: true as const,
        parent: b.parent ?? "Base", parentKey: b.parent ? "k-" + b.parent : "base", parentModes: b.parent ? { Sun: "Sun", Night: "Night" } : { Sun: "Light", Night: "Dark" }, ...(b.remote === undefined ? {} : { remote: b.remote }) }))],
      variables: o.none ? [] : [{ name: "surface", key: "v1", type: o.type ?? "COLOR", collection: "Base", collectionKey: "base", remote: true, values: { Light: o.light ?? "#ffffff", Dark: dark },
        ...(brands.length ? { extensions: brands.map((b) => ({ collection: b.name, collectionKey: "k-" + b.name, values: { Sun: b.light ?? "#" + b.name.repeat(6), Night: b.dark ?? dark }, overrides: ["Sun"] })) } : {}) }],
    }), hygiene: o.hygiene ?? [] };
  };
  const lib = (name: string, more: Partial<Brand> = {}): Brand => ({ name, remote: true, ...more }), local = (name: string, more: Partial<Brand> = {}): Brand => ({ name, remote: false, ...more });
  type Pull = [doc: ReturnType<typeof read>, screen: string, file?: string];
  const run = (...pulls: Pull[]) => pulls.reduce<ReturnType<typeof mergeVariablesDoc> | null>((r, [d, screen, file = "Product"]) => mergeVariablesDoc(r && (JSON.parse(JSON.stringify(r.doc)) as unknown), d, { screen, ...(file ? { sourceFile: file } : {}), at: "2026-12-01T00:00:00Z" }), null);
  const show = (r: ReturnType<typeof run>): string => (r?.doc.variables[0]?.extensions ?? []).map((e) => `${e.collection}:${Object.entries(e.values).map(([m, v]) => m + "=" + JSON.stringify(v).replace(/"/g, "")).join(",")}`).join(" ");
  const colls = (r: ReturnType<typeof run>): string => (r?.doc.collections ?? []).map((c) => c.name).join();
  const is = (label: string, got: string, want: string): void => { check(`${label} (got ${got || "nothing"})`, got === want); };
  const A = "a:Sun=#aaaaaa,Night=#000000", B = "b:Sun=#bbbbbb,Night=#000000";

  const ab: Pull[] = [[read([lib("a")]), "A"], [read([lib("b")]), "B"]];
  is("the second screen's brand does not replace the first one's", show(run(...ab)), `${A} ${B}`);
  is("…and pulling the first again keeps both, in the same order", show(run(...ab, [read([lib("a")]), "A"])), `${A} ${B}`);
  is("a brand read again takes the new values, whole", show(run(...ab, [read([lib("a", { light: "#a0a0a0" })]), "A"])), `a:Sun=#a0a0a0,Night=#000000 ${B}`);
  is("two brands of one name are two brands", String(run([read([lib("a")]), "A"], [JSON.parse(JSON.stringify(read([lib("a")])).replaceAll('"k-a"', '"k-2"')) as ReturnType<typeof read>, "B"])?.doc.variables[0]?.extensions?.length), "2");
  const dead = JSON.parse(JSON.stringify(read([lib("a")], { hygiene: ["broken alias in 'surface' — target V:9 could not be resolved"] })).replace('"#aaaaaa"', '{"aliasOf":"V:9"}')) as ReturnType<typeof read>;
  is("the broken-alias line of the brand that was not read stays", String(run([dead, "A"], [read([lib("b")]), "B"])?.doc.hygiene.filter((h) => /V:9/.test(h)).length), "1");
  is("…and goes once that brand is read without it", String(run([dead, "A"], [read([lib("b")]), "B"], [read([lib("a")]), "A"])?.doc.hygiene.filter((h) => /V:9/.test(h)).length), "0");

  // Gone or changed values are not kept as current.
  is("a brand that was read and no longer holds the variable loses it", show(run([read([lib("a")]), "A"], [read([lib("b")], { bare: [lib("a")] }), "B"])), B);
  is("…unless the pull says it could not read that brand's values", show(run([read([lib("a")]), "A"], [read([], { bare: [lib("a")], hygiene: ["extended collection 'a': values unreadable for 1 variable(s) — their inherited/override values are missing"] }), "B"])), A);
  const deleted = run([read([local("a"), local("b")]), "A"], [read([local("b")]), "B"]);
  is("a brand deleted from its own file goes", show(deleted), B);
  is("…its collection too", colls(deleted), "Base,b");
  is("…and the merge names it", String(deleted?.stats.goneBrands), "a");
  is("…once", String(run([read([local("a"), local("b")]), "A"], [read([local("b")]), "B"], [read([local("b")]), "B"])?.stats.goneBrands), "undefined");
  is("…from a variable this pull did not carry too", show(run([read([local("a"), lib("b")]), "A"], [read([], { none: true }), "B"])), B);
  is("…also when the pull that sees it is the same screen's", show(run([read([local("a")]), "A"], [read([]), "A"])), "");
  is("a local brand is not deleted by a pull of another file", show(run([read([local("a")]), "A", "Kit"], [read([lib("b")]), "B"])), `${A} ${B}`);
  is("…nor by one that does not say its file", show(run([read([local("a")]), "A"], [read([]), "B", ""])), A);
  is("a brand deleted from the library that another file's pull read stays", show(run([read([local("a")]), "K", "Kit"], [read([lib("a")]), "A"], [read([]), "K2", "Kit"])), A);
  is("a brand of an older plugin's pull, which does not say where it is from, stays", show(run([read([{ name: "a" }]), "A"], [read([lib("b")]), "B"])), `${A} ${B}`);
  const older = run([read([local("a")]), "A"], [read([local("a")]), "Old"]);
  for (const s of older?.doc._slices ?? []) if (s.screen === "Old") delete s.brands;
  is("nothing is called deleted while a slice of an older dtwin may have read it", String(mergeVariablesDoc(older?.doc, read([]), { screen: "B", sourceFile: "Product" }).stats.goneBrands), "undefined");

  is("…nor while a damaged file does not say what a slice read", String(mergeVariablesDoc({ ...older?.doc, _slices: [{ screen: "Old", brands: {} }] }, read([]), { screen: "B", sourceFile: "Product" }).stats.goneBrands), "undefined");
  // Two files with a screen of the same name and id, each in its own page directory.
  const at = (dir: string, sourceFile: string) => ({ screen: "S", file: `pages/${dir}/S.json`, sourceFile });
  const shared = [[read([local("a")]), at("K", "Kit")], [read([lib("a")]), at("P", "Product")], [read([local("a")]), at("K", "Kit")], [read([]), at("K", "Kit")]] as const;
  is("a screen of the same name in another file does not hide that the other file uses the brand", show(shared.reduce<ReturnType<typeof run>>((r, [d, s]) => mergeVariablesDoc(r?.doc, d, s), null)), A);
  const met = read([], { bare: [lib("a")] });
  for (const c of met.collections ?? []) if (c.extended) { delete c.parent; delete c.parentKey; delete c.parentModes; }
  is("a brand only met as a bound variable's collection was not read", show(run([read([lib("a")]), "A"], [met, "B"])), A);
  is("a variable the pull did not carry loses a brand that was read without it", show(run([read([lib("a"), lib("b")]), "A"], [read([], { bare: [lib("a")], none: true }), "B"])), B);
  is("what a brand inherited from a deleted one is not kept as current", show(run([read([local("a"), lib("c", { parent: "a", dark: "#0a0a0a" })]), "A"], [read([]), "B"])), "c:Sun=#cccccc");
  is("…on a variable the pull did not carry too", show(run([read([local("a"), lib("c", { parent: "a", dark: "#0a0a0a" })]), "A"], [read([], { none: true }), "B"])), "c:Sun=#cccccc");
  const parentLess = read([lib("a")]), child = read([lib("a", { dark: "#0a0a0a" }), lib("c", { parent: "a", dark: "#0a0a0a" })]);
  for (const e of parentLess.variables?.[0]?.extensions ?? []) e.values = { Sun: "#aaaaaa", Dusk: "#0a0a0a" };
  is("…but a mode its parent has under another name now is", show(run([child, "A"], [parentLess, "B"])), "a:Sun=#aaaaaa,Dusk=#0a0a0a c:Sun=#cccccc,Night=#0a0a0a");
  const cannot = "extended collection 'a': values unreadable for 1 variable(s) — their inherited/override values are missing";
  const unread = run([read([], { bare: [lib("a")], hygiene: [cannot] }), "A"], [read([lib("b")]), "B"]);
  is("the line about a brand that could not be read stays while no pull reads it", String(unread?.doc.hygiene.includes(cannot)), "true");
  is("…and goes once one does", String(mergeVariablesDoc(unread?.doc, read([lib("a")]), { screen: "A", sourceFile: "Product" }).doc.hygiene.includes(cannot)), "false");

  // The base value changed.
  const moved = { light: "#eeeeee", dark: "#111111" };
  is("the base changed: an unread brand keeps its override, and inherits the new value", show(run([read([lib("a")]), "A"], [read([lib("b")], moved), "B"])), "a:Sun=#aaaaaa,Night=#111111 b:Sun=#bbbbbb,Night=#111111");
  is("…a brand on top of a brand inherits through it", show(run([read([lib("a", { dark: "#0a0a0a" }), lib("c", { parent: "a", dark: "#0a0a0a" })]), "A"], [read([lib("a", { dark: "#0b0b0b" })], moved), "B"])), "a:Sun=#aaaaaa,Night=#0b0b0b c:Sun=#cccccc,Night=#0b0b0b");
  const noParent = JSON.parse(JSON.stringify(read([lib("a")])).replaceAll('"parentModes"', '"was"')) as ReturnType<typeof read>;
  is("…and with no way to tell what it inherits, only the override is kept", show(run([noParent, "A"], [read([lib("b")], moved), "B"])), "a:Sun=#aaaaaa b:Sun=#bbbbbb,Night=#111111");
  is("…while an unchanged base keeps both", show(run([noParent, "A"], [read([lib("b")]), "B"])), `${A} ${B}`);
  is("a variable that changed type keeps no brand's old values", show(run([read([lib("a")]), "A"], [read([], { type: "STRING", light: "x", dark: "y" }), "B"])), "");

  // design-system/tokens.json: the same rules, one file.
  const keep = (before: ReturnType<typeof read>, next: ReturnType<typeof read>) => {
    const k = keepLibraryVariables(before, { collections: next.collections ?? [], variables: next.variables ?? [], hygiene: next.hygiene });
    return `${(k.variables[0]?.extensions ?? []).map((e) => e.collection + "=" + Object.values(e.values).join()).join(" ")} | ${k.collections.map((c) => c.name).join()} | ${k.gone.join()}`;
  };
  is("tokens.json: both library brands, the unread one on the new base", keep(read([lib("a")]), read([lib("b")], moved)), "a=#aaaaaa,#111111 b=#bbbbbb,#111111 | Base,b,a | ");
  is("tokens.json: a deleted local brand goes", keep(read([local("a"), lib("b")]), read([lib("b")])), "b=#bbbbbb,#000000 | Base,b | a");
  is("…from a library variable this pull did not reach too", keep(read([local("a"), lib("b")]), read([], { none: true })), "b=#bbbbbb,#000000 | Base,b | a");
  is("…and one the pull only met keeps its values and lineage", keep(read([lib("a")]), met) + (keepLibraryVariables(read([lib("a")]), { collections: met.collections ?? [], variables: [] }).collections.find((c) => c.name === "a")?.parent ?? "none"), "a=#aaaaaa,#000000 | Base,a | Base");
  is("tokens.json: a brand that was read and no longer holds the variable loses it", keep(read([lib("a")]), read([], { bare: [lib("a")] })), " | Base,a | ");
}

console.log("\nscreen diff: a frame moved on the canvas:");
{
  const kids = (dx = 0, childX = 10): NodeInput[] => [{ type: "TEXT", id: "2:1", name: "T", text: "Hi", x: childX, y: 5, box: box(20, 10, dx + childX, 5) }];
  const at = (dx: number, childX = 10, more: Partial<NodeInput> = {}) => screen(kids(dx, childX), { x: dx, box: box(400, 300, dx, 0), ...more });
  const moved = diffScreens(at(0), at(500));
  check("nothing changed; the nodes are counted as moved", moved.changed.length === 0 && moved.summary.positionOnly === 2 && /Nothing changed/.test(markdown(moved, "x")));
  const inner = diffScreens(at(0), at(500, 30));
  check("a layer moved inside the frame is still a change", inner.changed.length === 1 && inner.changed[0]?.id === "2:1" && inner.changed[0].fields[0]?.field === "x");
  check("an overlay pulled on its own (absolute in its parent) still reports its move", diffScreens(at(0, 10, { absolute: true }), at(500, 10, { absolute: true })).changed[0]?.id === "1:1");
  const nested = (x: number) => screen([], { x, box: box(400, 300, 1000 + x, 0) });
  const held = diffScreens(nested(10), nested(40));
  check("a layer pulled on its own out of another frame: its move is said, since nothing shows what holds it", held.changed.length === 0 && held.warnings.length === 1 && /Home \(1:1\).*10, 0 → 40, 0/.test(held.warnings[0] ?? "") && moved.warnings.length === 0);
  const lost = screenExport([{ type: "FRAME", id: "1:1", name: "Home", unreadable: "boom" }]);
  check("…but not of one that could not be read", !diffScreens(nested(10), lost).warnings.some((w) => /itself moved/.test(w)));
  const group = (dx: number, childX: number) => screen([{ type: "TEXT", id: "2:1", name: "T", text: "Hi", x: dx + childX, y: 5, box: box(20, 10, dx + childX, 5) }], { type: "GROUP", x: dx, box: box(400, 300, dx, 0) });
  check("a moved group: its layers' x/y are canvas coordinates too", diffScreens(group(0, 10), group(500, 10)).changed.length === 0);
  check("…but a layer moved inside the group is a change", diffScreens(group(0, 10), group(500, 30)).changed[0]?.id === "2:1");
}

console.log("\nscreen diff: a layer pulled on its own says what holds it (#331):");
{
  // x/y as Figma gives them: in what holds the layer. `box` is where that lands on the page.
  type Holder = NonNullable<NodeInput["parent"]>;
  const page: Holder = { id: "0:1", type: "PAGE", name: "Page" }, section: Holder = { id: "5:1", type: "SECTION", name: "Flows" };
  const frame: Holder = { id: "6:1", type: "FRAME", name: "Shell" }, other: Holder = { id: "6:2", type: "FRAME", name: "Drawer" };
  const at = (x: number, parent: Holder | undefined, more: Partial<NodeInput> = {}, pageX = 1000 + x) =>
    screen([{ type: "TEXT", id: "2:1", name: "T", text: "Hi", x: 10, y: 5, box: box(20, 10, pageX + 10, 5) }], { x, box: box(400, 300, pageX, 0), ...(parent ? { parent } : {}), ...more });
  const said = (d: ReturnType<typeof diffScreens>) => `${d.changed.map((c) => c.id + ":" + c.fields.map((f) => f.field).join("/")).join()}|${d.warnings.length}|${d.summary.positionOnly}`;
  check("on the page: a move is no change, and nothing is warned", said(diffScreens(at(10, page), at(40, page))) === "|0|2");
  check("in a section: the same", said(diffScreens(at(10, section), at(40, section))) === "|0|2");
  check("…also when it went from the page into a section", said(diffScreens(at(10, page), at(40, section))) === "|0|2");
  check("turned on the page (its x/y is not its box): the same", said(diffScreens(at(10, page, { rotation: 30 }, 990), at(40, page, { rotation: 30 }, 1020))) === "|0|2");
  check("a variant moved in its component set: the same", said(diffScreens(at(10, { id: "7:1", type: "COMPONENT_SET", name: "Button" }), at(40, { id: "7:1", type: "COMPONENT_SET", name: "Button" }))) === "|0|2");
  const inFrame = diffScreens(at(10, frame), at(40, frame));
  check(`inside a frame that was not pulled: the move is a change (${said(inFrame)})`, said(inFrame) === "1:1:x|0|1" && inFrame.changed[0]?.fields[0]?.before === "10" && inFrame.changed[0].fields[0].after === "40");
  check("…also when that frame sits at the page origin, where x/y equals the page position", said(diffScreens(at(10, frame, {}, 10), at(40, frame, {}, 40))) === "1:1:x|0|1");
  check("…and the frame itself moved, the layer still in its place: no change", said(diffScreens(at(10, frame, {}, 1010), at(10, frame, {}, 1500))) === "|0|2");
  check("placed by the frame's auto layout: its x/y follow from its neighbours, no change", said(diffScreens(at(10, { ...frame, auto: true }), at(40, { ...frame, auto: true }))) === "|0|2");
  const grouped = (x: number) => at(x, { id: "8:1", type: "GROUP", name: "Group", space: frame });
  check("in a group in a frame: its x/y are the frame's, so a move is a change", said(diffScreens(grouped(10), grouped(40))) === "1:1:x|0|1");
  check("…and in a group on the page it is none", said(diffScreens(at(10, { id: "8:1", type: "GROUP", name: "Group", space: page }), at(40, { id: "8:1", type: "GROUP", name: "Group", space: page }))) === "|0|2");
  const rehomed = diffScreens(at(10, frame), at(10, other));
  check("moved into another frame: the holder is the change, by name", said(rehomed) === "1:1:parent|0|0" && rehomed.changed[0]?.fields[0]?.before === "FRAME Shell (6:1)" && rehomed.changed[0].fields[0].after === "FRAME Drawer (6:2)");
  check("taken out of a frame onto the page: the same", said(diffScreens(at(10, frame), at(700, page))) === "1:1:parent|0|1");
  const dimmed = diffScreens(at(10, frame), at(10, { ...frame, faded: true }));
  check("a layer above it went to 0%: said as a change of what shows", said(dimmed) === "1:1:parent.faded|0|0" && dimmed.changed[0]?.categories.join() === "visibility");
  // An export from before the field was written: read and compared as before, and the warning says what cannot be known.
  const movedLine = (d: ReturnType<typeof diffScreens>): string => d.warnings.filter((w) => /itself moved/.test(w)).join("\n");
  const mixed = diffScreens(at(10, undefined), at(40, frame));
  check("the OLD export does not say what holds it: the move is named, with why it cannot be judged", mixed.changed.length === 0
    && /^the pulled layer Home \(1:1\) itself moved: x\/y 10, 0 → 40, 0\./.test(movedLine(mixed)) && /the OLD export does not say what holds the layer/.test(movedLine(mixed)) && /Pulls made from now on record it\.$/.test(movedLine(mixed)));
  check("…the NEW one", /the NEW export does not say/.test(movedLine(diffScreens(at(10, frame), at(40, undefined)))));
  check("…neither", /neither export says/.test(movedLine(diffScreens(at(10, undefined), at(40, undefined)))));
  check("an old export at its page position and a new one on the page: no such warning", movedLine(diffScreens(at(10, undefined, {}, 10), at(40, page, {}, 40))) === "");
  check("two exports that both say it never get that warning", [page, section, frame, { ...frame, auto: true as const }].every((h) => movedLine(diffScreens(at(10, h), at(40, h))) === ""));
  const still = diffScreens(at(10, undefined), at(10, frame));
  check("only the record of the holder is new: nothing is listed, and it is counted as the exporter's format", still.changed.length === 0 && still.summary.formatOnly === 1 && /what holds the pulled layer/.test(still.warnings.join()));
  // Reported again: what the holder's auto layout does with the layer is the layer's own change.
  const stack = (index: number): Holder => ({ ...frame, auto: true, index });
  const reordered = diffScreens(at(10, stack(1)), at(40, stack(2)));
  check(`reordered in the frame whose auto layout places it: its place there is the change (${said(reordered)})`, said(reordered) === "1:1:parent.index|0|1" && reordered.changed[0]?.fields[0]?.before === "1" && /^2 — its place among the layers FRAME Shell \(6:1\) lays out changed/.test(reordered.changed[0].fields[0].after ?? ""));
  check("…and moved there by its neighbours alone, its place the same: no change", said(diffScreens(at(10, stack(1)), at(40, stack(1)))) === "|0|2");
  const nowAuto = diffScreens(at(10, frame), at(40, stack(0)));
  check(`its frame switched to auto layout: said, by name (${said(nowAuto)})`, nowAuto.changed[0]?.fields.map((f) => f.field).join() === "parent.auto" && /places the layer by auto layout now/.test(nowAuto.changed[0].fields[0]?.after ?? "") && nowAuto.changed[0].categories.join() === "layout");
  check("…and back", /no longer places the layer by auto layout/.test(diffScreens(at(10, stack(0)), at(10, frame)).changed[0]?.fields.find((f) => f.field === "parent.auto")?.after ?? ""));
  // A page walk's layer file against a pull of the same layer on its own, nothing changed in Figma: the plain design-diff
  // after `--page` then `--node`. The walk's file carries no record of the holder, and another envelope.
  const single = at(10, page), layerFile = { name: "Home", id: "1:1", page: "Page", pageId: "0:1", sourceFile: "Product", tree: must(at(10, undefined).nodes[0], "root") };
  for (const [label, a, b] of [["a page walk, then the layer alone", layerFile, single], ["the layer alone, then a page walk", single, layerFile]] as const) {
    const d = diffScreens(a, b);
    check(`${label}: nothing is listed (${JSON.stringify([d.summary, d.changed.map((c) => c.fields.map((f) => f.field)), d.document.map((f) => f.field), d.warnings])})`,
      d.summary.changed === 0 && d.changed.length === 0 && d.document.length === 0 && d.summary.formatOnly === 0 && d.warnings.length === 0);
  }
  // What the walk's file does not carry and the pull's does: said, not passed over.
  const white0: object = { prototypeBackground: [{ type: "solid", color: "#ffffff" }] };
  for (const [side, a, b] of [["OLD", layerFile, { ...single, pageSettings: white0 }], ["NEW", { ...single, pageSettings: white0 }, layerFile]] as const) {
    const d = diffScreens(a, b);
    check(`a page walk's file (${side}) against a pull that records its page's backgrounds: no change, and a warning says they were not compared (${JSON.stringify(d.warnings)})`,
      d.document.length === 0 && d.summary.changed === 0 && d.warnings.length === 1 && new RegExp(`^the ${side} export is a page walk's file of the layer`).test(d.warnings[0] ?? "") && /#ffffff/.test(d.warnings[0] ?? "") && /pages\/index\.json/.test(d.warnings[0] ?? ""));
  }
  const intoFrame = diffScreens(layerFile, at(10, frame));
  check(`a page walk's layer later pulled inside a frame: the holder before is the page's canvas, not "unknown" (${JSON.stringify(intoFrame.changed[0]?.fields)})`,
    intoFrame.changed[0]?.fields.find((f) => f.field === "parent")?.before === "the page's canvas (a page walk's layer)" && intoFrame.changed[0]?.fields.find((f) => f.field === "parent")?.after === "FRAME Shell (6:1)");
  check("…a layer above it at 0% in the pull of it alone is still said", said(diffScreens(layerFile, at(10, { ...page, faded: true }))) === "1:1:parent.faded|0|0");
  check("…and a text changed between the two is still listed", diffScreens(layerFile, screen([{ type: "TEXT", id: "2:1", name: "T", text: "Bye", x: 10, y: 5, box: box(20, 10, 1020, 5) }], { x: 10, box: box(400, 300, 1010, 0), parent: page })).changed.map((c) => c.id).join() === "2:1");
  // The page's backgrounds, which a screen's own file records from this version on.
  const withBg = (parent: Holder | undefined, pageSettings?: object) => ({ ...at(10, parent), ...(pageSettings ? { pageSettings } : {}) });
  const white = { prototypeBackground: [{ type: "solid", color: "#ffffff" }] }, grey = { prototypeBackground: [{ type: "solid", color: "#f5f5f5" }] };
  const first = diffScreens(withBg(undefined), withBg(page, white));
  check(`an export from before backgrounds were recorded, then one with them: no change, and the diff says what it cannot tell (${JSON.stringify([first.summary, first.warnings])})`,
    first.document.length === 0 && first.summary.changed === 0 && first.warnings.some((w) => /^the OLD export does not record its page's canvas and prototype backgrounds/.test(w) && /#ffffff/.test(w) && /cannot be told/.test(w)));
  check("…the other way round names the NEW one", diffScreens(withBg(page, white), withBg(undefined)).warnings.some((w) => /^the NEW export does not record/.test(w)));
  check("a background set between two exports that both record it is a change", diffScreens(withBg(page), withBg(page, white)).document.map((f) => f.field).join() === "pageSettings" && diffScreens(withBg(page, white), withBg(page)).summary.changed === 1);
  check("…and one changed", diffScreens(withBg(page, white), withBg(page, grey)).document.length === 1);
  // A page walk: a frame in a section is on the canvas as well.
  const walk = (x: number, childX = 10) => screenExport([{ type: "SECTION", id: "5:1", name: "Flows", x: 0, y: 0, box: box(900, 600), children: [
    { type: "FRAME", id: "1:1", name: "Home", x, y: 0, box: box(400, 300, x, 0), children: [{ type: "TEXT", id: "2:1", name: "T", text: "Hi", x: childX, y: 5, box: box(20, 10, x + childX, 5) }] }] }]);
  check("a frame moved inside a section that was pulled: no change", said(diffScreens(walk(10), walk(40))) === "|0|2");
  check("…but a layer moved inside that frame is one", said(diffScreens(walk(10), walk(10, 30))) === "2:1:x|0|0");
}

console.log("\nscreen diff: an icon frame that is one file on one side and its layers on the other:");
{
  const glyph = (id: string): NodeInput => ({ type: "VECTOR", id, name: "glyph", box: box(8, 8), geometry: { fills: ["M0 0h8v8z"], w: 8, h: 8 } });
  const walked = (more: Partial<NodeInput> = {}, kids = [glyph("3:1"), glyph("3:2")]): NodeInput => ({ type: "FRAME", id: "2:1", name: "icon/bell", box: box(24, 24), opacity: 0, layout: { mode: "absolute", width: 24, height: 24 }, children: kids, ...more });
  const oneFile: NodeInput = { type: "FRAME", id: "2:1", name: "icon/bell", box: box(24, 24), asset: "assets/bell.svg" };
  const beside: NodeInput = { type: "TEXT", id: "2:9", name: "Label", text: "Hi", box: box(20, 10) };
  const fadeIn = diffScreens(screen([walked(), beside]), screen([oneFile, beside]));
  const layers = fadeIn.changed[0]?.fields.find((f) => f.field === "layers");
  check(`shown again (0% → 100%): its layers are not listed as removed (${fadeIn.removed.map((n) => n.id).join()})`, fadeIn.removed.length === 0 && fadeIn.added.length === 0);
  check("…the frame says they are in its file now, and what cannot be known", fadeIn.changed.length === 1 && /^2 layer\(s\) listed in the tree$/.test(layers?.before ?? "") && /^one graphic: .* none of them is listed as removed\. Whether one was really deleted cannot be told from these two exports$/.test(layers?.after ?? ""));
  check("…with its real changes, and not its layout, which is drawn into the file", fadeIn.changed[0]?.fields.map((f) => f.field).join() === "opacity,asset,layers");
  const fadeOut = diffScreens(screen([oneFile, beside]), screen([walked(), beside]));
  check("faded out (100% → 0%): its layers are not listed as added", fadeOut.added.length === 0 && fadeOut.removed.length === 0 && /none of them is listed as added/.test(fadeOut.changed[0]?.fields.find((f) => f.field === "layers")?.after ?? ""));
  const lean = diffScreens(screen([walked()]), screen([{ type: "FRAME", id: "2:1", name: "icon/bell", box: box(24, 24), assetSkipped: true }]));
  check("the same against a --no-assets pull, where it is one marked leaf", lean.removed.length === 0 && lean.changed[0]?.fields.some((f) => f.field === "layers") === true);
  const nested = diffScreens(screen([walked({}, [glyph("3:1"), { type: "FRAME", id: "3:5", name: "icon/dot", box: box(8, 8), children: [glyph("3:6")] }])]), screen([oneFile]));
  check("layers nested in it are counted with it (3)", nested.removed.length === 0 && /^3 layer/.test(nested.changed[0]?.fields.find((f) => f.field === "layers")?.before ?? ""));
  // What is really gone, or new, is still listed.
  const gone = diffScreens(screen([walked(), beside]), screen([oneFile]));
  check("a layer deleted beside it is still the one removal", gone.removed.map((n) => n.id).join() === "2:9" && gone.added.length === 0);
  check("a layer deleted from a frame that is walked on both sides is still listed", diffScreens(screen([walked()]), screen([walked({}, [glyph("3:1")])])).removed.map((n) => n.id).join() === "3:2");
  check("the icon frame itself deleted is still listed", diffScreens(screen([oneFile, beside]), screen([beside])).removed.map((n) => n.id).join() === "2:1");
  const picture: NodeInput = { type: "FRAME", id: "2:1", name: "icon/bell", box: box(24, 24), fills: [{ type: "image", hash: "abc" }], asset: "assets/bell.png" };
  check("a frame emptied and given a picture holds no layers any more: each is still a removal", diffScreens(screen([walked()]), screen([picture])).removed.map((n) => n.id).join() === "3:1,3:2");
  check("…also against a --no-assets pull of it", diffScreens(screen([walked()]), screen([{ type: "FRAME", id: "2:1", name: "icon/bell", box: box(24, 24), fills: [{ type: "image", hash: "abc" }], assetSkipped: true }])).removed.length === 2);
  // An icon frame over a picture (an avatar with a badge drawn on it): one SVG when it shows, its layers in the tree at 0%.
  const img: NodeInput["fills"] = [{ type: "image", hash: "abc" }];
  const avatar = diffScreens(screen([walked({ fills: img })]), screen([{ type: "FRAME", id: "2:1", name: "icon/bell", box: box(24, 24), fills: img, assetSkipped: true }]));
  check(`an icon frame that has an image fill on both sides, against a --no-assets pull: its layers are not listed as removed (${avatar.removed.map((n) => n.id).join()})`,
    avatar.removed.length === 0 && /cannot be told/.test(avatar.changed[0]?.fields.find((f) => f.field === "layers")?.after ?? ""));
  check("…and its line says what the leaf may be, and to pull without --no-assets", /^one leaf with an image fill and no file \(--no-assets\)/.test(avatar.changed[0]?.fields.find((f) => f.field === "layers")?.after ?? "") && /pull both sides without `--no-assets`/.test(avatar.changed[0]?.fields.find((f) => f.field === "layers")?.after ?? ""));
  // The same two shapes with nothing between them that turns a frame into one graphic (it shows on both sides, its name
  // and size are the same, it held no text): the leaf is a frame with no layers left, and each is a removal.
  const cover = (more: Partial<NodeInput> = {}): NodeInput => ({ type: "FRAME", id: "2:1", name: "Cover", box: box(120, 80), fills: img, ...more });
  const emptied = diffScreens(screen([cover({ children: [glyph("3:1"), glyph("3:2")] })]), screen([cover({ assetSkipped: true })]));
  check(`a frame with an image fill on both sides, really emptied, against a --no-assets pull: each layer is a removal (${JSON.stringify([emptied.removed.map((n) => n.id), emptied.changed.map((c) => c.fields.map((f) => f.field))])})`,
    emptied.removed.map((n) => n.id).join() === "3:1,3:2" && !emptied.changed.some((c) => c.fields.some((f) => f.field === "layers")));
  check(`…and a warning says on what that rests, and how to confirm it (${JSON.stringify(emptied.warnings)})`, emptied.warnings.filter((w) => /Cover \(2:1\)/.test(w) && /--no-assets/.test(w) && /PNG/.test(w)).length === 1);
  check("…the other way round each is an addition", diffScreens(screen([cover({ assetSkipped: true })]), screen([cover({ children: [glyph("3:1"), glyph("3:2")] })])).added.map((n) => n.id).join() === "3:1,3:2");
  for (const [why, before, after] of [["renamed", {}, { name: "icon/cover" }], ["resized", {}, { box: box(24, 24) }], ["no longer at 0%", { opacity: 0 }, {}], ["under a layer no longer at 0%", {}, {}]] as const) {
    const up = why.startsWith("under") ? [{ opacity: 0 }, {}] : [{}, {}];
    const d = diffScreens(screen([cover({ ...before, children: [glyph("3:1"), glyph("3:2")] })], up[0]), screen([cover({ ...after, assetSkipped: true })], up[1]));
    const line = d.changed.find((c) => c.id === "2:1")?.fields.find((f) => f.field === "layers")?.after ?? "";
    check(`…but ${why} as well, it may be one graphic now: nothing is listed as removed, and the line says what to pull (${d.removed.map((n) => n.id).join()})`, d.removed.length === 0 && /cannot be told from these two exports/.test(line) && /without `--no-assets`/.test(line));
  }
  const coverText = diffScreens(screen([cover({ children: [glyph("3:1"), { type: "TEXT", id: "3:9", name: "Badge", text: "3", box: box(8, 8) }] })]), screen([cover({ assetSkipped: true })]));
  check(`…and when it held a text: the text is the removal, the other layers cannot be told (${coverText.removed.map((n) => n.id).join()})`, coverText.removed.map((n) => n.id).join() === "3:9" && /cannot be told/.test(coverText.changed[0]?.fields.find((f) => f.field === "layers")?.after ?? ""));
  check("…nor against its SVG", diffScreens(screen([walked({ fills: img })]), screen([{ ...oneFile, fills: img }])).removed.length === 0);
  check("…but against a PNG of it, which only a frame with no layers gets, each is a removal", diffScreens(screen([walked({ fills: img })]), screen([{ ...picture }])).removed.length === 2);
  // A text is never drawn into an icon's file, so one that is gone is known to be gone.
  const badge: NodeInput = { type: "TEXT", id: "3:9", name: "Badge", text: "3", box: box(8, 8) };
  const lostText = diffScreens(screen([walked({ opacity: 1 }, [glyph("3:1"), badge])]), screen([oneFile]));
  check(`a text deleted from a frame, which is one graphic from then on: the text is the removal, the other layers are not (${lostText.removed.map((n) => n.id).join()})`,
    lostText.removed.map((n) => n.id).join() === "3:9" && /^1 layer\(s\) listed in the tree$/.test(lostText.changed[0]?.fields.find((f) => f.field === "layers")?.before ?? ""));
  check("…also a text deeper inside it", diffScreens(screen([walked({ opacity: 1 }, [glyph("3:1"), { type: "FRAME", id: "3:5", name: "Row", box: box(8, 8), children: [badge] }])]), screen([oneFile])).removed.map((n) => n.id).join() === "3:9");
  const gotText = diffScreens(screen([oneFile]), screen([walked({ opacity: 1 }, [glyph("3:1"), badge])]));
  check("a text added to an icon frame, which is walked into from then on: the text is the addition", gotText.added.map((n) => n.id).join() === "3:9" && gotText.removed.length === 0);
  // The frame's own layout: drawn into the file on one side, so a change of it shows only when both sides say it.
  const row = { display: "flex", flexDirection: "row", gap: 4 } as const;
  const laidOut = diffScreens(screen([walked({ layout: row })]), screen([oneFile]));
  const layoutField = laidOut.changed[0]?.fields.find((f) => f.field === "layout");
  check(`an auto layout on the frame, which the one-graphic side does not record: named, with what cannot be told (${JSON.stringify(layoutField)})`,
    /"gap":4/.test(layoutField?.before ?? "") && /^not recorded: .* cannot be told from these two exports$/.test(layoutField?.after ?? "") && layoutField?.category === "layout");
  const bothSay = diffScreens(screen([walked({ layout: row })]), screen([{ ...oneFile, layout: { ...row, gap: 12 } }]));
  check(`…and when both sides record it (a leaf from an older plugin), its change is listed (${bothSay.changed[0]?.fields.map((f) => f.field).join()})`,
    bothSay.changed[0]?.fields.some((f) => f.field === "layout.gap" && f.before === "4" && f.after === "12") === true);
  check("…the same layout on both sides is none", !diffScreens(screen([walked({ layout: row })]), screen([{ ...oneFile, layout: row }])).changed[0]?.fields.some((f) => f.field.startsWith("layout")));
  check("a frame that lost all its layers and is no graphic is still a removal of each", diffScreens(screen([walked()]), screen([walked({}, [])])).removed.map((n) => n.id).join() === "3:1,3:2");
}

console.log("\nscreen diff: one side pulled with --no-assets:");
{
  const icon: NodeInput = { type: "VECTOR", id: "2:1", name: "chevron", box: box(18, 10) };
  const withFile = screen([{ ...icon, asset: "assets/chevron.svg", sourceTransform: { rotation: 90, flipped: true } }, { type: "VECTOR", id: "2:2", name: "blank", box: box() }, { ...icon, id: "2:3", name: "off", hidden: true, assetSkipped: "hidden" }]);
  const without = screen([{ ...icon, assetSkipped: true, rotation: 90, flipped: true }, { type: "VECTOR", id: "2:2", name: "blank", box: box(), assetSkipped: true }, { ...icon, id: "2:3", name: "off", hidden: true, assetSkipped: true }]);
  for (const [label, a, b] of [["the new side", withFile, without], ["the old side", without, withFile]] as const) {
    const d = diffScreens(a, b);
    check(`${label}: no icon is listed (${JSON.stringify(d.changed.flatMap((c) => c.fields.map((f) => f.field)))})`, d.changed.length === 0);
    check("…and a warning says a redrawn one would not show", d.warnings.length === 1 && /--no-assets/.test(d.warnings[0] ?? "") && /1 graphic/.test(d.warnings[0] ?? "") && /chevron \(2:1\)/.test(d.warnings[0] ?? ""));
  }
  const empty = (more: Partial<NodeInput>) => screen([{ type: "FRAME", id: "2:1", name: "Icon", box: box(0, 0), ...more }]);
  check("an icon frame with no area is unchanged, and has no graphic to name", (() => { const d = diffScreens(empty({}), empty({ assetSkipped: true })); return !d.changed.length && !d.warnings.length; })());
  const both = diffScreens(without, without);
  check("both sides without assets: nothing to say", !both.changed.length && !both.warnings.length);
  const turned = screen([{ ...icon, assetSkipped: true, rotation: 180, flipped: true }]);
  check("a rotation changed meanwhile is still reported", diffScreens(screen([{ ...icon, asset: "assets/chevron.svg", sourceTransform: { rotation: 90, flipped: true } }]), turned).changed[0]?.fields.map((f) => f.field).join() === "rotation");
  check("a layer that is no graphic any more still loses its asset", diffScreens(withFile, screen([{ type: "FRAME", id: "2:1", name: "chevron", box: box(18, 10) }])).changed.some((c) => c.id === "2:1" && c.fields.some((f) => f.field === "asset")));
  check("a layer that became a graphic is still a change", diffScreens(screen([{ type: "FRAME", id: "2:1", name: "chevron", box: box(18, 10) }]), screen([{ type: "FRAME", id: "2:1", name: "chevron", box: box(18, 10), assetSkipped: true }])).changed[0]?.fields[0]?.field === "assetSkipped");
}

report();

// test/resolve-screen.test.ts — screen resolution: title, layer name, text search, same-named frames.
//
// Fixture: test/fixtures/livetest3/pages/ is copied VERBATIM (node trees pruned to
// type/name/id/text/children/box/manifest/page/pageId/nodeId/screen/exportedAt — the fields
// deriveTitle/collectTexts/resolveScreen actually read) from a live-test export (names replaced), five
// real screens: `positions ` (visible title "Jet Roles"), `Studio Configurations` (visible title
// "Guided Policies"), `Jet Role Details`, and two same-named `Create Assembly Type` frames. The root
// pages/index.json in the fixture was regenerated the way bridge/write-out.js does it —
// pageDirs unchanged, `layers` added with title/texts derived by bridge/pages-layout.js's own
// deriveTitle/collectTexts run over each screen's real node tree — so this is exactly the shape a
// re-pull produces, not a hand-written approximation.
//
// test/identity.test.ts ALSO uses fixtures at
// pages/__Optimization_management_/positions___7314_87192.json,
// .../Studio_Configurations__1359_21337.json and pages/In_progress/Create_Assembly_Type__18411_84111.json
// — pruned differently (mainComponent/props/component/tokens kept, TEXT
// nodes/box/manifest/exportedAt dropped), so identity.test.js's component-identity checks have what
// they need. Two prompts need two different prunings of the SAME three real screens under the SAME
// canonical path; the canonical path
// stays identity.test.ts's (it hardcodes it), and this suite's own copies of exactly those three
// files — pruned the way THIS suite needs (TEXT nodes, box, manifest, exportedAt kept) — live under
// the sibling `pages-titled/` instead. Nothing here reads test/fixtures/livetest3/pages/<those three
// paths> for title/texts derivation; `Jet_Role_Details` and the second `Create_Assembly_Type` (both
// untouched by identity.test.ts) stay under `pages/`.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { runSync } from "../design-to-code/proc.ts";
import { cliRunner } from "./cli-runner.ts";
import { main as resolveScreenMain } from "../design-to-code/resolve-screen.ts";
// the first runs are real children, the rest resolve-screen.ts's main in-process (test/cli-runner.ts)
const resolveCli = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "resolve-screen.ts"), resolveScreenMain);
import { check as ok, report } from "./assert.ts";
import { buildPageLayout, collectTexts, deriveTitle, nodeIdFromSafe, nodeIdFromStem, safe, screenPaths, screenStem } from "../bridge/src/pages-layout.ts";
import { listPlans } from "../bridge/src/project-layout.ts";
import { resolveScreen } from "../design-to-code/resolve-screen-core.ts";
import type { ResolveScreenResult, PagesRootIndex } from "../design-to-code/types.ts";
import type { TextWalkNode } from "../bridge/src/pages-layout.ts";
import { writeScreen } from "../bridge/src/write-out.ts";
import { must, readFixture, screenReply } from "./fixtures.ts";
import { isRecord } from "../bridge/src/json-util.ts";
import { isScreenExport } from "../design-to-code/export-shape.ts";

type Unresolved = Exclude<ResolveScreenResult, { status: "resolved" }>;
// The arm a check expects; any other arm is a named failure (not a TypeError on a missing field).
const unresolved = (r: ResolveScreenResult): Unresolved => must(r.status === "resolved" ? null : r, "an unresolved result");
// A whitespace-insensitive (4c) result's candidate ids in order, or null for any other result (a resolve included).
const foldIds = (r: ResolveScreenResult): string | null =>
  r.status === "needs-confirmation" && r.stage === "whitespace-insensitive match (layer name / title / plan header)" ? r.candidates.map((c) => c.id).join() : null;

const FIXTURE = path.join(import.meta.dirname, "fixtures", "livetest3");

console.log("resolve-screen — title/texts derivation over the REAL export:");

// The fixture files as this suite reads them: a screen export and the root index, each checked by a guard.
const isPagesRootIndex = (x: unknown): x is PagesRootIndex => isRecord(x) && Array.isArray(x.pageDirs) && (x.layers === undefined || Array.isArray(x.layers));
const readRoot = (dir: string): PagesRootIndex => readFixture(path.join(dir, "pages", "index.json"), isPagesRootIndex);

function screenRoot(pageDir: string, file: string, base?: string): TextWalkNode {
  return must(readFixture(path.join(FIXTURE, base || "pages", pageDir, file), isScreenExport).nodes[0], "a root node");
}

ok("[title] `positions ` (trailing space, layer name) visibly reads 'Jet Roles' — deriveTitle finds it, not the sidebar nav item",
  deriveTitle(screenRoot("__Optimization_management_", "positions___7314_87192.json", "pages-titled")) === "Jet Roles");

ok("[title] `Studio Configurations` visibly reads 'Guided Policies' — NOT the `Sub titles` nav label of the same text",
  deriveTitle(screenRoot("__Optimization_management_", "Studio_Configurations__1359_21337.json", "pages-titled")) === "Guided Policies");

ok("[title] `Jet Role Details` (a real, different screen from 'Jet Roles') keeps its own title",
  deriveTitle(screenRoot("__Optimization_management_", "Jet_Role_Details__20174_143363.json")) === "Jet Role Details");

ok("[title] both same-named `Create Assembly Type` frames resolve their OWN Page Title text",
  deriveTitle(screenRoot("In_progress", "Create_Assembly_Type__18411_84111.json", "pages-titled")) === "Add Assembly Type" &&
  deriveTitle(screenRoot("In_progress", "Create_Assembly_Type__18411_84502.json")) === "Add Assembly Type");

ok("[title] a Page Title instance's leading Breadcrumb placeholder ('Text') is never mistaken for the title",
  deriveTitle(screenRoot("__Optimization_management_", "positions___7314_87192.json", "pages-titled")) !== "Text");

ok("[texts] collectTexts returns deduped, non-empty strings in reading order, capped",
  (() => {
    const texts = collectTexts(screenRoot("__Optimization_management_", "positions___7314_87192.json", "pages-titled"));
    return texts.length > 0 && texts.length <= 8 && new Set(texts).size === texts.length && texts.every((t) => t.trim());
  })());

console.log("\nresolve-screen — the resolution procedure (title, layer name, text search):");

ok("[resolve] 'Jet Roles' (visible title; the layer is named `positions ` with a trailing space) resolves to 7314:87192, not nothing",
  (() => { const r = resolveScreen(FIXTURE, "Jet Roles"); return r.status === "resolved" && r.row.id === "7314:87192"; })());

ok("[resolve] 'Jet Roles' never resolves to 'Jet Role Details' (20174:143363) — no fuzzy fallback",
  (() => { const r = resolveScreen(FIXTURE, "Jet Roles"); return r.status === "resolved" && r.row.id !== "20174:143363"; })());

ok("[resolve] 'Guided Policies' resolves to the ONE screen actually titled that (1359:21337), not the sidebar match on all three",
  (() => { const r = resolveScreen(FIXTURE, "Guided Policies"); return r.status === "resolved" && r.row.id === "1359:21337"; })());

// a text-search hit is NEVER auto-resolved, even the single-hit case (verbatim
// on an export without titles) — it is always `needs-confirmation`, a candidate list to pick from by id.
ok("[resolve] an ambiguous partial name ('Jet Role') STOPS as needs-confirmation and lists candidates rather than guessing",
  (() => {
    const r = resolveScreen(FIXTURE, "Jet Role");
    return r.status === "needs-confirmation" && r.stage === "text search" && r.candidates.length >= 2 &&
      r.candidates.some((c) => c.id === "20174:143363") && r.candidates.some((c) => c.id === "7314:87192");
  })());

ok("[resolve] a name matching nothing STOPS and lists every known layer (never the nearest string)",
  (() => {
    const r = resolveScreen(FIXTURE, "Totally Unknown Screen Name");
    return r.status === "not-found" && r.candidates.length === 5;
  })());

ok("[resolve] a bare node id resolves directly, ahead of any name stage",
  (() => { const r = resolveScreen(FIXTURE, "7314:87192"); return r.status === "resolved" && r.stage === "node id"; })());

ok("[resolve] two same-named `Create Assembly Type` frames are ambiguous and distinguishable by id, node count and reference",
  (() => {
    const r = resolveScreen(FIXTURE, "Create Assembly Type");
    if (r.status !== "ambiguous") return false;
    const ids = r.candidates.map((c) => c.id).sort();
    const nodes = r.candidates.map((c) => c.nodes);
    return ids.join("|") === "18411:84111|18411:84502" && new Set(nodes).size === r.candidates.length &&
      r.candidates.every((c) => c.reference && c.screenshot === `dtwin screenshot ${c.id}`);
  })());

ok("[resolve] node id ALWAYS beats a name stage, even if the id string also happens to be a substring elsewhere",
  (() => { const r = resolveScreen(FIXTURE, "20174:143363"); return r.status === "resolved" && r.row.name === "Jet Role Details"; })());

// The query is trimmed before matching (a human typing a query rarely means a trailing space), so
// 'positions ' (with the trailing space the layer itself carries) matches via text search rather
// than the exact-name stage — either way it must resolve to the ONE right screen.
ok("[resolve] 'positions ' (the layer's own trailing-space name) still resolves to the one screen it names",
  (() => { const r = resolveScreen(FIXTURE, "positions "); return r.status === "resolved" && r.row.id === "7314:87192"; })());

ok("[resolve] the untrimmed exact layer name matches byte for byte when queried without surrounding whitespace to strip",
  (() => { const r = resolveScreen(FIXTURE, "Studio Configurations"); return r.status === "resolved" && r.row.id === "1359:21337" && r.stage === "exact layer name"; })());

console.log("\nresolve-screen — root index shape:");

ok("[index] the fixture's root pages/index.json carries a row with name 'positions ' AND title 'Jet Roles'",
  (() => {
    const root = readRoot(FIXTURE);
    return (root.layers || []).some((l) => l.name === "positions " && l.title === "Jet Roles");
  })());

ok("[index] and a row with name 'Studio Configurations' AND title 'Guided Policies'",
  (() => {
    const root = readRoot(FIXTURE);
    return (root.layers || []).some((l) => l.name === "Studio Configurations" && l.title === "Guided Policies");
  })());

// A literal `grep -i "jet roles" pages/index.json` also matches a nav-label mention of
// "Jet Roles" inside OTHER screens' `texts[]` (it is drawn in the sidebar of every Optimization-
// management screen — the very trap this guards against) — grep on raw text cannot tell "the
// visible page title" from "a word that also appears in a sidebar". The row-level `title` field is
// exactly what lets a consumer (or this test) ask that question precisely.
ok("[index] exactly one row's `title` is 'Jet Roles', and it is 7314:87192",
  (() => {
    const root = readRoot(FIXTURE);
    const hits = (root.layers || []).filter((l) => l.title === "Jet Roles");
    return hits.length === 1 && hits[0]?.id === "7314:87192";
  })());

console.log("\nresolve-screen — text search never auto-resolves, and a title-less export says so:");

// LEGACY fixture: the real root+page index from before titles were indexed (test/fixtures/livetest3/pages-legacy/,
// pruned from a live-test export, names replaced). resolveScreen reads <exportDir>/pages/index.json, so build a
// throwaway exportDir whose pages/ IS this legacy content, rather than teaching the resolver a
// second index location it will never see in a real project.
function legacyExportDir() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-legacy-"));
  const pagesDir = path.join(tmp, "pages");
  fs.mkdirSync(path.join(pagesDir, "__Optimization_management_"), { recursive: true });
  fs.copyFileSync(path.join(FIXTURE, "pages-legacy", "index.json"), path.join(pagesDir, "index.json"));
  fs.copyFileSync(
    path.join(FIXTURE, "pages-legacy", "__Optimization_management_", "index.json"),
    path.join(pagesDir, "__Optimization_management_", "index.json")
  );
  return tmp;
}
const LEGACY = legacyExportDir();

ok("[legacy] the legacy index really has no titles at all (sanity check on the fixture itself)",
  (() => { const root = readRoot(LEGACY); return !root.layers; })());

ok("'Jet Role' on the LEGACY (title-less) export does NOT resolve — needs-confirmation, exit-worthy, not a silent wrong answer",
  (() => { const r = resolveScreen(LEGACY, "Jet Role"); return r.status === "needs-confirmation" && r.stage === "text search"; })());

ok("and the message says the export predates title indexing",
  (() => { const r = unresolved(resolveScreen(LEGACY, "Jet Role")); return "noTitles" in r && r.noTitles === true; })());

ok("a query matching NOTHING on the legacy export also flags noTitles",
  (() => { const r = resolveScreen(LEGACY, "Totally Unknown"); return r.status === "not-found" && r.noTitles === true; })());

ok("'positions' (no trailing space, no case match needed) resolves at 'exact layer name', not text search",
  (() => { const r = resolveScreen(FIXTURE, "positions"); return r.status === "resolved" && r.row.id === "7314:87192" && r.stage === "exact layer name"; })());

ok("'POSITIONS' (case-folded) also resolves at 'exact layer name'",
  (() => { const r = resolveScreen(FIXTURE, "POSITIONS"); return r.status === "resolved" && r.row.id === "7314:87192" && r.stage === "exact layer name"; })());

ok("'Guided Policies' on the NEW (titled) export resolves at 'indexed title', not text search",
  (() => { const r = resolveScreen(FIXTURE, "Guided Policies"); return r.status === "resolved" && r.row.id === "1359:21337" && r.stage === "indexed title"; })());

ok("a query that hits only texts[] ('Units') is needs-confirmation, never resolved, and lists the hits",
  (() => {
    const r = resolveScreen(FIXTURE, "Units");
    return r.status === "needs-confirmation" && r.stage === "text search" && r.candidates.length >= 1 &&
      !r.noTitles; // this export DOES carry titles — only the legacy one should ever set noTitles
  })());

// "Jet Role" above IS the single-substring-hit case (matches only "Jet Role Details" on the legacy,
// title-less export) and is already asserted `needs-confirmation`, not `resolved` — the case as it
// occurs on a real export without titles.

console.log("\nresolve-screen — the empty-state sibling collision:");

// The real empty-state sibling of "Jet Roles" — node 7314:83742, layer name `Jet roles` (lowercase
// r), visible title ALSO "Jet Roles" — pulled live with the bridge of the time (then a Node script; today the same pull
// is `dtwin /tmp/p3-pull-310 --node 7314:83742 --client "TideStack (Copy)"`) and
// pruned into test/fixtures/livetest3/pages-titled/__Optimization_management_/Jet_roles__7314_83742.json
// the same way as the fixture's other pages-titled/ files. The row below is exactly what write-out.js
// would index for it (name/title/texts/id/w/h/nodes/reference all copied from that real pull's own
// pages/index.json output, reproduced from that pull).
function fixtureWithEmptyStateSibling() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-310-"));
  const pagesDir = path.join(tmp, "pages", "__Optimization_management_");
  fs.mkdirSync(pagesDir, { recursive: true });
  const root = readRoot(FIXTURE);
  const sibling = readFixture(path.join(FIXTURE, "pages-titled", "__Optimization_management_", "Jet_roles__7314_83742.json"), isScreenExport);
  // deriveTitle/collectTexts are the same top-level import as line 29 — no need to re-require them.
  const siblingRoot = sibling.nodes[0];
  if (root.layers) root.layers = root.layers.concat([{
    name: "Jet roles",
    id: "7314:83742",
    type: "FRAME",
    page: "✅ Optimization management ",
    pageId: "5282:58823",
    title: deriveTitle(siblingRoot),
    texts: collectTexts(siblingRoot),
    file: "pages/__Optimization_management_/Jet_roles__7314_83742.json",
    reference: "assets/7314_83742_ref.png",
    nodes: 209,
    w: 1440,
    h: 1236,
  }]);
  fs.writeFileSync(path.join(tmp, "pages", "index.json"), JSON.stringify(root, null, 2));
  return tmp;
}
const SIBLING_FIXTURE = fixtureWithEmptyStateSibling();

ok("the sibling really is titled 'Jet Roles' too (sanity check on the real pulled data)",
  (() => {
    const root = readRoot(SIBLING_FIXTURE);
    const sib = root.layers?.find((l) => l.id === "7314:83742");
    return sib !== undefined && sib.name === "Jet roles" && sib.title === "Jet Roles";
  })());

ok("'Jet Roles' with BOTH a layer-name hit (Jet roles, case-insensitive) AND a title hit (positions ) STOPS as ambiguous, never resolves to either",
  (() => {
    const r = resolveScreen(SIBLING_FIXTURE, "Jet Roles");
    return r.status === "ambiguous" && r.candidates.length === 2 &&
      r.candidates.some((c) => c.id === "7314:83742") && r.candidates.some((c) => c.id === "7314:87192");
  })());

ok("the candidate list says WHICH field each row matched on",
  (() => {
    const r = unresolved(resolveScreen(SIBLING_FIXTURE, "Jet Roles"));
    const empty = r.candidates.find((c) => c.id === "7314:83742");
    const real = r.candidates.find((c) => c.id === "7314:87192");
    return (empty?.matchedVia || []).includes("exact layer name") && (real?.matchedVia || []).includes("indexed title");
  })());

ok("lower/upper case of the layer name ('jet roles') still joins the SAME union, still stops",
  (() => { const r = resolveScreen(SIBLING_FIXTURE, "jet roles"); return r.status === "ambiguous" && r.candidates.length === 2; })());

ok("a node id still wins alone even with the sibling present",
  (() => { const r = resolveScreen(SIBLING_FIXTURE, "7314:83742"); return r.status === "resolved" && r.stage === "node id" && r.row.id === "7314:83742"; })());

ok("'positions' (exact layer name only, no title collision on THIS query string) still resolves cleanly",
  (() => { const r = resolveScreen(SIBLING_FIXTURE, "positions"); return r.status === "resolved" && r.row.id === "7314:87192"; })());


// ---------- an index that is not an index is treated as no index (doc-guards.ts) — not iterated as one ----------
ok("[shape] a pages/index.json whose pageDirs is a string resolves nothing (no CHARACTER is walked as a page dir)", (() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-shape-"));
  fs.mkdirSync(path.join(tmp, "pages"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "pages", "index.json"), JSON.stringify({ pageDirs: "__Optimization_management_" }));
  const r = resolveScreen(tmp, "Jet Roles");
  return r.status === "not-found" && r.candidates.length === 0;
})());

// ---------- hidden nodes (and their subtrees) are invisible to the text walkers ----------
const txt = (text: string, extra: Record<string, unknown> = {}) => ({ type: "TEXT", name: "t", text, ...extra });
const hiddenTree = {
  type: "FRAME", name: "Screen",
  children: [
    txt("Ghost label", { hidden: true }),
    { type: "FRAME", name: "Ghost panel", hidden: true, children: [txt("Ghost inside"), { type: "FRAME", name: "Page Title", children: [txt("Ghost title")] }] },
    txt("Visible label"),
  ],
};
ok("hidden TEXT and hidden FRAME's TEXT are excluded from texts; the visible sibling stays",
  JSON.stringify(collectTexts(hiddenTree)) === JSON.stringify(["Visible label"]));
ok("title skips hidden TEXT, hidden subtree and a hidden 'Page Title' slot",
  deriveTitle(hiddenTree) === "Visible label");
ok("hidden:false behaves like absent",
  JSON.stringify(collectTexts({ type: "FRAME", name: "S", children: [txt("A", { hidden: false }), txt("B")] })) === JSON.stringify(["A", "B"]));
ok("DEFAULT (hidden absent) still collects every text and derives the first as title", (() => {
  const tree = { type: "FRAME", name: "S", children: [{ type: "FRAME", name: "Box", children: [txt("A")] }, txt("B")] };
  return JSON.stringify(collectTexts(tree)) === JSON.stringify(["A", "B"]) && deriveTitle(tree) === "A";
})());

// ---------- a HIDDEN ROOT keeps its title and texts — only hidden DESCENDANTS are skipped ----------
// (a hidden top-level frame in a page walk, a hidden frame pulled by id, a hidden listChildren row)
const hiddenRoot = { ...hiddenTree, hidden: true };
// The walkers do not return early on the root's own flag (title and texts are not undefined/[]).
ok("a hidden root's texts are its visible descendants' (the hidden ones still skipped)",
  JSON.stringify(collectTexts(hiddenRoot)) === JSON.stringify(["Visible label"]));
ok("a hidden root still gets its title", deriveTitle(hiddenRoot) === "Visible label");
ok("the 'Page Title' slot inside a hidden root is found",
  deriveTitle({ type: "FRAME", name: "Popup", hidden: true, children: [txt("Close"), { type: "FRAME", name: "Page Title", children: [txt("Edit profile", { name: "Title" })] }] }) === "Edit profile");
ok("a hidden TEXT root is its own text", deriveTitle(txt("Lonely", { hidden: true })) === "Lonely" && JSON.stringify(collectTexts(txt("Lonely", { hidden: true }))) === JSON.stringify(["Lonely"]));

// ---------- not an export root; the basename / path / dash id forms ----------
console.log("\nresolve-screen — a non-root dir says so; <Layer>__<a>_<b> basenames, .json paths and dash ids resolve:");
{
  const pageDir = path.join(FIXTURE, "pages", "__Optimization_management_");
  const nr = resolveScreen(pageDir, "Jet Roles");
  ok("a page subdir is not-found with noIndex naming the export root (not a silent empty list)",
    nr.status === "not-found" && !!nr.noIndex && nr.noIndex.dir === pageDir && nr.noIndex.hint === FIXTURE && nr.candidates.length === 0);
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "rs-noroot-"));
  const nr2 = resolveScreen(empty, "x");
  ok("a dir with no root above or below: noIndex.hint is null", nr2.status === "not-found" && !!nr2.noIndex && nr2.noIndex.hint === null);
  fs.mkdirSync(path.join(empty, "design", "export"), { recursive: true });
  fs.cpSync(path.join(FIXTURE, "pages"), path.join(empty, "design", "export", "pages"), { recursive: true });
  const nr3 = resolveScreen(empty, "x");
  ok("the root found BELOW the dir (design/export) is named", nr3.status === "not-found" && nr3.noIndex?.hint === path.join(empty, "design", "export"));
  fs.rmSync(empty, { recursive: true, force: true });
  ok("a real root has no noIndex", (() => { const r = resolveScreen(FIXTURE, "no such screen"); return r.status === "not-found" && !r.noIndex && r.candidates.length > 0; })());

  const idOf = (q: string): string | null => { const r = resolveScreen(FIXTURE, q); return r.status === "resolved" ? r.row.id : null; };
  ok("the basename `positions___7314_87192` resolves by node id", idOf("positions___7314_87192") === "7314:87192");
  ok("a path to the .json resolves by node id",
    idOf("pages/__Optimization_management_/positions___7314_87192.json") === "7314:87192");
  ok("a `.vars.json` / `.expected.json` tail is stripped too",
    idOf("Studio_Configurations__1359_21337.vars.json") === "1359:21337" && idOf("design/verify/Studio_Configurations__1359_21337.expected.json") === "1359:21337");
  ok("the resolved stage is 'node id'", (() => { const r = resolveScreen(FIXTURE, "positions___7314_87192"); return r.status === "resolved" && r.stage === "node id"; })());
  ok("a dash id `7314-87192` resolves", idOf("7314-87192") === "7314:87192");
  ok("a URL-ish `?node-id=7314-87192` resolves", idOf("https://www.figma.com/design/KEY/Name?node-id=7314-87192") === "7314:87192");
  {
    const kindOf = (q: string): string | null => { const r = resolveScreen(FIXTURE, q); return r.status === "resolved" ? r.kind : null; };
    ok(`each resolved result says its stage's kind: node id, exact, carried id (got ${JSON.stringify(["7314:87192", "Jet Roles", "positions___7314_87192"].map(kindOf))})`,
      kindOf("7314:87192") === "node id" && kindOf("Jet Roles") === "exact" && kindOf("positions___7314_87192") === "carried id");
  }
  const cliIn = (cwd: string | undefined, ...a: string[]): { status: number | null; err: string; out: string } => {
    const r = resolveCli(a, cwd !== undefined ? { cwd } : {});
    return { status: r.status, err: r.stderr, out: r.stdout };
  };
  const cli = (...a: string[]): { status: number | null; err: string; out: string } => cliIn(undefined, ...a);
  {
    // run from a project root: the stem is the verify dir's for the node when it holds a set (design/verify), else the derived one
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-stem-"));
    const byTitle = cliIn(proj, FIXTURE, "Jet Roles");
    const outLines = byTitle.out.split("\n");
    ok(`the CLI prints the resolved line, then \`stem <Layer>__<id>\`, then the row (got ${JSON.stringify(outLines.slice(0, 3))})`,
      byTitle.status === 0 && outLines[0] === "resolved 'Jet Roles' -> positions  (7314:87192) via indexed title" && outLines[1] === "stem positions___7314_87192"
      && (JSON.parse(outLines.slice(2).join("\n")) as { id?: unknown }).id === "7314:87192");
    const verify = path.join(proj, "design", "verify");
    fs.mkdirSync(verify, { recursive: true });
    fs.writeFileSync(path.join(verify, "JetRoles.expected.json"), JSON.stringify({ frame: { nodeId: "7314:87192", name: "positions " } }));
    const legacy = cliIn(proj, FIXTURE, "Jet Roles");
    ok(`a legacy-named set of the node: the stem is still the derived one, and a note names the set and --migrate (got ${JSON.stringify(legacy.out.split("\n")[1])}; ${legacy.err.trim()})`,
      legacy.out.split("\n")[1] === "stem positions___7314_87192" && /legacy-named verify set\(s\) of this node: JetRoles — verify-screen --migrate renames them to positions___7314_87192/.test(legacy.err));
    fs.rmSync(path.join(verify, "JetRoles.expected.json"));
    fs.writeFileSync(path.join(verify, "Jet_Roles__7314_87192.expected.json"), JSON.stringify({ frame: { nodeId: "7314:87192", name: "Jet Roles" } }));
    const renamed = cliIn(proj, FIXTURE, "7314:87192");
    ok(`a set already there under the node's earlier layer name keeps its stem: \`stem Jet_Roles__7314_87192\` (got ${JSON.stringify(renamed.out.split("\n")[1])})`,
      renamed.status === 0 && renamed.out.split("\n")[1] === "stem Jet_Roles__7314_87192");
    fs.rmSync(proj, { recursive: true, force: true });
  }
  {
    // a run opened by --status before any of its set's files exist keeps the stem: the frame renamed in Figma and re-pulled
    // as "New" since, the stem printed is the open run's (the one --status continues), not New__3_3
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-open-"));
    fs.writeFileSync(path.join(proj, "package.json"), "{}");
    const exp = path.join(proj, "design", "export");
    const index = (name: string): void => {
      fs.mkdirSync(path.join(exp, "pages"), { recursive: true });
      fs.writeFileSync(path.join(exp, "pages", "index.json"), JSON.stringify({ pageDirs: [{ page: "P", dir: "P" }], layers: [{ name, id: "3:3", type: "FRAME", page: "P", file: "pages/P/3_3.json" }] }));
    };
    index("Old");
    const q = runSync(process.execPath, [path.join(import.meta.dirname, "..", "design-to-code", "verify-screen.ts"), "--status", "Old__3_3", "--phase", "queued", "--new-run"], { cwd: proj });
    index("New");
    const r = cliIn(proj, exp, "3:3");
    ok(`a status-only run Old__3_3 is open and the frame is renamed "New": \`stem Old__3_3\` (status ${q.status}: ${q.stderr.trim()}; got ${JSON.stringify(r.out.split("\n")[1])})`,
      q.status === 0 && !fs.existsSync(path.join(proj, "design", "verify", "Old__3_3.expected.json")) && r.status === 0 && r.out.split("\n")[1] === "stem Old__3_3");
    fs.rmSync(proj, { recursive: true, force: true });
  }
  const c1 = cli(pageDir, "Jet Roles");
  ok("the CLI says 'not an export root' and names the root — no empty 'Known layers:'",
    c1.status === 1 && /not an export root/.test(c1.err) && c1.err.includes(`pass ${FIXTURE}`) && !/Known layers/.test(c1.err));
  ok("the CLI resolves a basename", cli(FIXTURE, "positions___7314_87192").status === 0);
  ok("a basename whose id is not in the export is still not-found (never a fuzzy pick)", idOf("Ghost__1_2") === null);
}
{
  // a layer actually NAMED `<x>__<a>_<b>` resolves by its exact name, not as the id a:b.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-l3-"));
  fs.mkdirSync(path.join(dir, "pages"), { recursive: true });
  fs.writeFileSync(path.join(dir, "pages", "index.json"), JSON.stringify({ pageDirs: [{ page: "P", dir: "P" }], layers: [
    { name: "Home", id: "1:2", type: "FRAME", page: "P", file: "pages/P/Home__1_2.json" },
    { name: "Wizard__1_2", id: "7:8", type: "FRAME", page: "P", file: "pages/P/Wizard__1_2__7_8.json" },
  ] }));
  const r = resolveScreen(dir, "Wizard__1_2");
  ok(`a layer named "Wizard__1_2" resolves by exact layer name, not to id 1:2 (got ${r.status === "resolved" ? `${r.row.name} via ${r.stage}` : r.status})`,
    r.status === "resolved" && r.row.id === "7:8" && r.stage === "exact layer name");
  const b = resolveScreen(dir, "Home__1_2");
  ok("control: a basename no layer is named still resolves by its id", b.status === "resolved" && b.row.id === "1:2" && b.stage === "node id");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- the stem -> node id inverse of the writers' safe() naming ----------
console.log("\nresolve-screen — nodeIdFromStem/nodeIdFromSafe invert the names the writers produce, instance sublayers included:");
{
  // Every id shape a pull can file under, named by the writers themselves (screenPaths for a --node/--selection
  // pull, buildPageLayout for a page sweep), reads back to the id it was named from.
  const IDS = ["12:34", "0:1", "7314:87192", "I12:34;56:78", "I1:2;3:4;5:6", "I20173:137670;72:3148"];
  for (const id of IDS) {
    const sp = screenPaths({ screenName: "Odd  name / ü_", page: "P", nodeId: id }, "/");
    const pl = buildPageLayout({ layers: [{ name: "Odd  name / ü_", id, page: "P", pageId: "0:1", tree: { id, name: "x", type: "FRAME" } }], index: [{ name: "x", id }] }, "/");
    const layerStem = path.basename(must(pl.layerFiles[0], "a layer file").path, ".json");
    ok(`[stem] ${id}: screenPaths' base (${sp.base}) and the page layout's file stem (${layerStem}) both read back as ${id}`,
      nodeIdFromStem(sp.base) === id && nodeIdFromStem(layerStem) === id && nodeIdFromSafe(safe(id)) === id);
    ok(`[stem] ${id}: both pull shapes give the same stem, screenStem's (${screenStem("Odd  name / ü_", id)})`,
      sp.base === layerStem && layerStem === screenStem("Odd  name / ü_", id));
  }
  {
    // a reply without a top-level nodeId: the root node's id names the file, as it keys the index row
    const viaRoot = screenPaths({ screenName: "Tray", page: "P", screen: { nodes: [{ id: "4:9" }] } }, "/");
    ok(`[stem] a reply naming no nodeId files under its root node's id (got ${viaRoot.base})`, viaRoot.base === "Tray__4_9" && viaRoot.nodeId === "4:9");
    const bare = screenPaths({ screenName: "Tray", page: "P" }, "/");
    ok("[stem] control: with no id anywhere the base carries none", bare.base === "Tray" && bare.nodeId === null);
    ok("[stem] a nameless layer's stem is `layer__<id>`", screenStem(undefined, "1:2") === "layer__1_2" && screenStem("", "1:2") === "layer__1_2");
  }
  {
    // A Figma name has no length limit; a file name holds 255 bytes, tails and the atomic write's suffix included.
    const long = "Very long / ".repeat(40);
    for (const id of ["12:34", "I20173:137670;72:3148"]) {
      const sp = screenPaths({ screenName: long, page: long, nodeId: id }, "/");
      const pl = buildPageLayout({ layers: [{ name: long, id, page: long, pageId: "0:1", tree: { id, name: "x", type: "FRAME" } }], index: [{ name: long, id }] }, "/");
      const file = must(pl.layerFiles[0], "a layer file").path;
      ok(`[stem] ${id}: a ${long.length}-character name is cut to the same page directory and stem by both pull shapes`, sp.screen === file && sp.base === screenStem(long, id));
      ok(`[stem] ${id}: the cut stem still reads back as its id, and leaves room for what follows it`, nodeIdFromStem(sp.base) === id && sp.base.length === 180 && sp.dir.length === 245);
    }
    ok("[stem] a name that fits is not cut", screenStem("a".repeat(170), "12:34") === "a".repeat(170) + "__12_34");
    ok("[stem] two long names alike up to the cut stay two files", screenStem(long + "A", "1:2") !== screenStem(long + "B", "1:3"));
    ok("[stem] …even with one node id (two Figma files pulled into one export)", screenStem(long + "A", "1:2") !== screenStem(long + "B", "1:2"));
    const dirOf = (page: string): string => screenPaths({ screenName: "S", page, nodeId: "1:2" }, "/").dir.toLowerCase();
    ok("[stem] …and so do two long page names, on a case-insensitive disk too", new Set([dirOf("P".repeat(300) + "A"), dirOf("P".repeat(300) + "B"), dirOf("p".repeat(300) + "B")]).size === 3);
    ok("[stem] a page name whose directory fits is not cut", dirOf("p".repeat(240)) === "p".repeat(240));
  }
  const table: Array<[string, string | null]> = [
    ["Foo__12_34", "12:34"], ["Foo____12_34", "12:34"], ["a__b__12_34", "12:34"], ["__12_34", "12:34"],
    ["Foo__I12_34_56_78", "I12:34;56:78"], ["Foo___I12_34_56_78", "I12:34;56:78"],
    // shapes safe() never makes of a Figma id: a lone "I" pair, an odd number count, several pairs without "I"
    ["Foo__I12_34", null], ["Foo__I12_34_56", null], ["Foo__12_34_56_78", null], ["Foo__12", null], ["Foo__i12_34_56_78", null],
    ["Foo_12_34", null], ["Foo", null], ["", null], ["Foo__12_34x", null], ["Foo__12_34_", null], ["Foo__12_34.json", null],
  ];
  const bad = table.filter(([s, want]) => nodeIdFromStem(s) !== want).map(([s, want]) => `${s}: want ${want}, got ${nodeIdFromStem(s)}`);
  ok(`[stem] the stem table reads back as expected (wrong: ${JSON.stringify(bad)})`, bad.length === 0);
  ok("[stem] a non-string reads as no id", nodeIdFromStem(undefined) === null && nodeIdFromStem(null) === null);

  // A --node pull of a layer inside an instance files as `<Name>__I<a>_<b>_<c>_<d>.json`; that basename (or a
  // path to it, with any tail) resolves to the row by its id.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-instance-"));
  fs.mkdirSync(path.join(dir, "pages"), { recursive: true });
  fs.writeFileSync(path.join(dir, "pages", "index.json"), JSON.stringify({ pageDirs: [{ page: "P", dir: "P" }], layers: [
    { name: "Chip", id: "I5:2;30:7", type: "INSTANCE", page: "P", file: "pages/P/Chip__I5_2_30_7.json" },
    { name: "Chip", id: "5:2", type: "FRAME", page: "P", file: "pages/P/Chip__5_2.json" },
  ] }));
  const idOf = (q: string): string | null => { const r = resolveScreen(dir, q); return r.status === "resolved" && r.stage === "node id" ? r.row.id : null; };
  ok("[stem] an instance sublayer's basename resolves by its id", idOf("Chip__I5_2_30_7") === "I5:2;30:7");
  ok("[stem] …and so does a path to its .json / a .vars.json tail",
    idOf("pages/P/Chip__I5_2_30_7.json") === "I5:2;30:7" && idOf("Chip__I5_2_30_7.vars.json") === "I5:2;30:7");
  ok("[stem] control: the plain id beside it still resolves to its own row", idOf("Chip__5_2.json") === "5:2");
  // The same id typed in colon form is stage 1; its dash and link forms (";" literal or %3B) are carried ids.
  ok("[id] a typed instance-sublayer id 'I5:2;30:7' resolves", idOf("I5:2;30:7") === "I5:2;30:7");
  ok("[id] its dash form 'I5-2;30-7' (and with ';' encoded) resolves", idOf("I5-2;30-7") === "I5:2;30:7" && idOf("I5-2%3B30-7") === "I5:2;30:7");
  ok("[id] a link carrying it (?node-id=I5-2;30-7 / I5-2%3B30-7) resolves",
    idOf("https://www.figma.com/design/KEY/Name?node-id=I5-2;30-7") === "I5:2;30:7" && idOf("https://www.figma.com/design/KEY/Name?node-id=I5-2%3B30-7&t=x") === "I5:2;30:7");
  ok("[id] control: a typed / linked plain id still resolves to its own row",
    idOf("5:2") === "5:2" && idOf("https://www.figma.com/design/KEY/Name?node-id=5-2") === "5:2");
  ok("[id] an instance id no row has is not found (never a fuzzy pick)", resolveScreen(dir, "I5:2;30:8").status === "not-found");
  fs.rmSync(dir, { recursive: true, force: true });
}

{
  // a plan file's name ("SeedSwaps", "StaffRoles") finds the screen named "Seed Swaps" / "Staff Roles" as a CANDIDATE:
  // no exact match -> compare with whitespace removed and case folded -> needs-confirmation, never a resolve (one hit
  // or several). Exact still wins.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-fold-"));
  fs.mkdirSync(path.join(dir, "pages"), { recursive: true });
  fs.mkdirSync(path.join(dir, "plan"), { recursive: true });
  fs.writeFileSync(path.join(dir, "pages", "index.json"), JSON.stringify({ pageDirs: [{ page: "P", dir: "P" }], layers: [
    { name: "Seed Swaps", id: "1:1", type: "FRAME", page: "P", file: "pages/P/Seed_Swaps__1_1.json" },
    { name: "Frame 9", title: "Staff Roles", id: "2:1", type: "FRAME", page: "P", file: "pages/P/Frame_9__2_1.json" },
    { name: "Staff roles", id: "2:2", type: "FRAME", page: "P", file: "pages/P/Staff_roles__2_2.json" },
    { name: "Shift Rota", id: "3:1", type: "FRAME", page: "P", file: "pages/P/Shift_Rota__3_1.json" },
    { name: "ShiftRota", id: "3:2", type: "FRAME", page: "P", file: "pages/P/ShiftRota__3_2.json" },
    { name: "Rota Settings", id: "4:1", type: "FRAME", page: "P", file: "pages/P/Rota_Settings__4_1.json" },
  ] }));
  fs.writeFileSync(path.join(dir, "plan", "RotaSettings.json"), JSON.stringify({ file: "RotaSettings.json", screenName: "Rota Prefs", nodeId: "4:1" }));
  const pub = resolveScreen(dir, "SeedSwaps");
  ok(`[fold] 'SeedSwaps' finds the layer "Seed Swaps" as the one candidate to confirm, never a resolve (got ${foldIds(pub)})`, foldIds(pub) === "1:1");
  ok("[fold] a lower-case, spaced-differently query ('seed  SWAPS') exact-folds", (() => { const r = resolveScreen(dir, "seed swaps"); return r.status === "resolved" && r.stage === "exact layer name"; })());
  const staff = resolveScreen(dir, "StaffRoles");
  ok(`[fold] 'StaffRoles' matching a title AND a layer name of different rows lists both node ids to confirm (got ${foldIds(staff)})`, foldIds(staff) === "2:1,2:2");
  const rota = resolveScreen(dir, "Shift Rota");
  ok("[fold] exact beats fold: 'Shift Rota' resolves to the layer so named, not ambiguous with 'ShiftRota'", rota.status === "resolved" && rota.row.id === "3:1" && rota.stage === "exact layer name");
  const rota2 = resolveScreen(dir, "SHIFTROTA");
  ok("[fold] exact beats fold: 'SHIFTROTA' (case-fold exact) resolves to 3:2 alone", rota2.status === "resolved" && rota2.row.id === "3:2");
  const rota3 = resolveScreen(dir, "shiftrota ");
  ok("[fold] a trailing space does not change the exact match", rota3.status === "resolved" && rota3.row.id === "3:2");
  const noPlan = resolveScreen(dir, "RotaPrefs");
  ok("[fold] control: with no plan dir, 'RotaPrefs' matches nothing", noPlan.status === "not-found");
  const planFold = resolveScreen(dir, "RotaPrefs", { planDir: path.join(dir, "plan") });
  ok(`[fold] the plan header's screenName is folded too ('RotaPrefs' -> 'Rota Prefs' -> the candidate 4:1; got ${foldIds(planFold)})`, foldIds(planFold) === "4:1");
  const cli4c = resolveCli([dir, "SeedSwaps"]);
  ok(`[4c] the CLI: exit 1, 'matched only ignoring spaces/-/_ — confirm with the node id', the candidate listed, no stem line (got ${cli4c.status}: ${cli4c.stderr.trim()})`,
    cli4c.status === 1 && /^error {2}'SeedSwaps' matched only ignoring spaces\/-\/_ — confirm with the node id/m.test(cli4c.stderr) && /^ {2}1:1 {2}Seed Swaps/m.test(cli4c.stderr) && !/^stem /m.test(cli4c.stdout));
  ok("[fold] a fold never reaches into a substring: 'Swap' is a text-search candidate list, not a resolve", (() => { const r = resolveScreen(dir, "Swap"); return r.status === "needs-confirmation" && r.stage === "text search"; })());
  fs.rmSync(dir, { recursive: true, force: true });
}

{
  // A plan file's name or path and a kebab/snake-case slug find the screen as a candidate to confirm (4c never
  // resolves); a differently-cased name resolves in the exact stage.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-query-"));
  fs.mkdirSync(path.join(dir, "pages"), { recursive: true });
  fs.mkdirSync(path.join(dir, "plan"), { recursive: true });
  fs.writeFileSync(path.join(dir, "pages", "index.json"), JSON.stringify({ pageDirs: [{ page: "P", dir: "P" }], layers: [
    { name: "Crop Plans", id: "1:1", type: "FRAME", page: "P", file: "pages/P/Crop_Plans__1_1.json" },
    { name: "Seed Swaps", id: "2:1", type: "FRAME", page: "P", file: "pages/P/Seed_Swaps__2_1.json", texts: ["seed-swaps"] },
    { name: "Yield Map", id: "3:1", type: "FRAME", page: "P", file: "pages/P/Yield_Map__3_1.json" },
    { name: "Yield-Map", id: "3:2", type: "FRAME", page: "P", file: "pages/P/Yield-Map__3_2.json" },
    { name: "Soil Tests", id: "4:1", type: "FRAME", page: "P", file: "pages/P/Soil_Tests__4_1.json" },
    { name: "Settings / Profile", id: "5:1", type: "FRAME", page: "P", file: "pages/P/Settings_Profile__5_1.json" },
    { name: "Profile", id: "5:2", type: "FRAME", page: "P", file: "pages/P/Profile__5_2.json" },
    { name: "Compost Bins", id: "6:1", type: "FRAME", page: "P", file: "pages/P/Compost_Bins__6_1.json" },
    { name: "Login", id: "7:1", type: "FRAME", page: "P", file: "pages/P/Login__7_1.json" },
    { name: "Tray Labels", id: "8:1", type: "FRAME", page: "P", file: "pages/P/Tray_Labels__8_1.json", texts: ["Seed-Swaps label"] },
  ] }));
  fs.writeFileSync(path.join(dir, "plan", "Unnamed.json"), JSON.stringify({ file: "Unnamed.json", nodeId: "6:1" }));
  fs.writeFileSync(path.join(dir, "plan", "Orchard.json"), JSON.stringify({ file: "Orchard.json", screenName: "Orchard Rows", nodeId: "4:1", route: "/Orchard/Rows" }));
  const idOf = (q: string, plan?: boolean): string | null => {
    const r = resolveScreen(dir, q, plan ? { planDir: path.join(dir, "plan") } : undefined);
    return r.status === "resolved" ? r.row.id : null;
  };
  const fold = (q: string, plan?: boolean): string | null => foldIds(resolveScreen(dir, q, plan ? { planDir: path.join(dir, "plan") } : undefined));
  ok("[query] 'CropPlans.json' finds the layer \"Crop Plans\" as a candidate, not a resolve", fold("CropPlans.json") === "1:1" && idOf("CropPlans.json") === null);
  ok("[query] 'CropPlans.JSON' (extension case) finds it too", fold("CropPlans.JSON") === "1:1");
  ok("[query] a path 'design/plan/CropPlans.json' finds it", fold("design/plan/CropPlans.json") === "1:1");
  ok("[query] a Windows path 'design\\plan\\CropPlans.json' finds it", fold("design\\plan\\CropPlans.json") === "1:1");
  ok("[query] a path without an extension 'design/plan/CropPlans' finds it", fold("design/plan/CropPlans") === "1:1");
  ok("[query] a screenshot name 'design/verify/Crop_Plans.png' finds it", fold("design/verify/Crop_Plans.png") === "1:1");
  ok("[query] a verify artefact name 'Crop_Plans.measured.json' finds it", fold("design/verify/Crop_Plans.measured.json") === "1:1");
  ok("[query] 'crop-plans' (kebab) finds the layer \"Crop Plans\"", fold("crop-plans") === "1:1");
  ok(`[4c] 'seed-swaps': the fold's row first, then the text-search rows not among it — 2:1 (whose text also holds it) once (got ${String(fold("seed-swaps"))})`, fold("seed-swaps") === "2:1,8:1");
  ok("[query] 'seed_swaps.json' finds \"Seed Swaps\"", fold("seed_swaps.json") === "2:1");
  const cased = resolveScreen(dir, "CROP PLANS");
  ok("[query] a case-different exact name resolves in the exact stage", cased.status === "resolved" && cased.row.id === "1:1" && cased.stage === "exact layer name");
  const ys = resolveScreen(dir, "yield_map.json");
  ok(`[query] a fold that makes two screens equal ('Yield Map' / 'Yield-Map') lists both, not a pick (got ${foldIds(ys)})`, foldIds(ys) === "3:1,3:2");
  ok("[query] exact still beats the fold: 'Yield-Map' resolves to 3:2 alone", idOf("Yield-Map") === "3:2");
  ok("[query] a layer name with a slash still resolves exactly ('Settings / Profile' -> 5:1)", idOf("Settings / Profile") === "5:1");
  ok("[query] a spaced 'Nope / Profile' does not fall back to its last segment ('Profile')", idOf("Nope / Profile") === null);
  ok("[query] a slash name without spaces ('Admin/Login') does not fall back to the screen 'Login'",
    idOf("Admin/Login") === null && fold("Admin/Login") === null && idOf("Login") === "7:1" && fold("design/plan/Login.json") === "7:1");
  ok("[query] control: a path to a screen that does not exist is not found", resolveScreen(dir, "design/plan/Nothing.json").status === "not-found");
  ok("[query] a bare '.json' is not found (empty after the tail)", resolveScreen(dir, ".json").status !== "resolved");
  ok("[query] the plan header's screenName is case-folded in the exact stage ('ORCHARD rows' -> 4:1)", (() => {
    const r = resolveScreen(dir, "ORCHARD rows", { planDir: path.join(dir, "plan") });
    return r.status === "resolved" && r.row.id === "4:1" && r.stage === "plan screenName/route";
  })());
  ok("[query] the plan header's route is case-folded too ('/ORCHARD/rows' -> 4:1 in the exact stage)", (() => {
    const r = resolveScreen(dir, "/ORCHARD/rows", { planDir: path.join(dir, "plan") });
    return r.status === "resolved" && r.row.id === "4:1" && r.stage === "plan screenName/route";
  })());
  ok("[query] control: without the plan dir 'ORCHARD rows' matches nothing", resolveScreen(dir, "ORCHARD rows").status === "not-found");
  ok("[query] a plan file name 'design/plan/OrchardRows.json' finds the plan's screen through the fold", fold("design/plan/OrchardRows.json", true) === "4:1");
  ok("[query] an empty query matches no plan header (a plan without a screenName does not fold to it)", (() => {
    const r = resolveScreen(dir, "  ", { planDir: path.join(dir, "plan") });
    return r.status !== "resolved";
  })());
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---- listPlans: the one plan-directory listing (resolve-screen, verify-screen and verify-build all read through it)
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-listplans-"));
  for (const f of ["b.json", "a.json", "notes.md", "c.json.bak", ".hidden.json"]) fs.writeFileSync(path.join(dir, f), "{}");
  fs.mkdirSync(path.join(dir, "sub"));
  ok("[listPlans] every *.json name, sorted; other files and subdirectories are left out",
    JSON.stringify(listPlans(dir)) === JSON.stringify([".hidden.json", "a.json", "b.json"]));
  ok("[listPlans] a directory that does not exist holds no plans", listPlans(path.join(dir, "missing")).length === 0);
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- the newest export of a screen is indexed, and its file is missing or cut short (#376) ----------
console.log("\nresolve-screen — a newer export that is indexed and cannot be read is named on stderr:");
{
  const OLD_AT = "2026-11-01T00:00:00.000Z", NEW_AT = "2026-12-01T00:00:00.000Z";
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "rs-newer-"));
  // one screen pulled into `dir` the way `dtwin pull --node` writes it
  const pull = (dir: string, name: string, page: string, at: string): void => {
    writeScreen(dir, screenReply({ screenName: name, nodeId: "10:1", page, pageId: "1:1", sourceFile: "Product",
      screen: { screen: name, exportedAt: at, nodes: [{ id: "10:1", type: "FRAME", name }] } }), () => {});
  };
  const rootOf = (dir: string): string => path.join(dir, "pages", "index.json");
  const run = (dir: string, q = "10:1") => { const r = resolveCli([dir, q], { cwd: proj }); return { status: r.status, out: r.stdout, err: r.stderr }; };
  type Run = ReturnType<typeof run>;
  const rowFile = (r: Run): unknown => (JSON.parse(r.out.split("\n").slice(2).join("\n")) as { file?: unknown }).file;
  const A = "pages/Home/Tray__10_1.json", B = "pages/Start/Tray__10_1.json";
  // the page renamed and the screen pulled again; `behind` puts an index of the first pull back, as a stopped pull leaves it
  const setup = (tag: string, behind: "none" | "root" | "old page"): string => {
    const dir = path.join(proj, tag), oldPage = path.join(dir, "pages", "Home", "index.json");
    pull(dir, "Tray", "Home", OLD_AT);
    const root = fs.readFileSync(rootOf(dir)), page = fs.readFileSync(oldPage);
    pull(dir, "Tray", "Start", NEW_AT);
    if (behind === "root") fs.writeFileSync(rootOf(dir), root);
    if (behind !== "none") fs.writeFileSync(oldPage, page);
    return dir;
  };
  const breaks: ReadonlyArray<readonly [string, (f: string) => void, RegExp]> = [
    ["missing", (f) => fs.rmSync(f), /is missing/],
    ["cut short", (f) => fs.writeFileSync(f, fs.readFileSync(f, "utf8").slice(0, 40)), /cannot be read/],
    ["not a screen", (f) => fs.writeFileSync(f, "{}"), /cannot be read/],
  ];
  for (const behind of ["none", "root", "old page"] as const) {
    const whole = setup(`whole-${behind}`, behind), healthy = run(whole);
    ok(`[newer] page renamed and pulled again (index put back: ${behind}): the newer export, nothing on stderr (got ${JSON.stringify(healthy.err)})`,
      healthy.status === 0 && healthy.err === "" && rowFile(healthy) === B);
    for (const [what, damage, why] of breaks) {
      const dir = setup(`${what}-${behind}`, behind);
      damage(path.join(dir, B));
      const r = run(dir), older = behind === "root";
      ok(`[newer] …its file ${what}: exit 0, the ${older ? "older" : "newer"} row on stdout, stderr names the newer file, why and the pull (got ${r.status}, ${String(rowFile(r))}, ${JSON.stringify(r.err)})`,
        r.status === 0 && rowFile(r) === (older ? A : B) && r.err.split("\n").length === 2 && r.err.startsWith("warn   ") && r.err.includes(B) && why.test(r.err)
        && r.err.includes("dtwin pull --node 10:1") && r.err.includes(A) === older);
      if (older) ok(`[newer] …and by name too`, run(dir, "Tray").err === r.err);
    }
  }
  {
    // the older file itself was written by a later pull that stopped before the indexes: it is the current design
    const dir = setup("rewritten", "root"), f = path.join(dir, A);
    fs.writeFileSync(f, JSON.stringify({ ...(JSON.parse(fs.readFileSync(f, "utf8")) as object), exportedAt: "2026-12-05T00:00:00.000Z" }));
    fs.rmSync(path.join(dir, B));
    const r = run(dir);
    ok(`[newer] the file printed is dated after the missing one: nothing on stderr (got ${JSON.stringify(r.err)})`, r.status === 0 && rowFile(r) === A && r.err === "");
  }
  {
    // an older dtwin's page walk dated the root index alone, not its rows
    const dir = setup("undated", "root");
    for (const f of [rootOf(dir), path.join(dir, "pages", "Home", "index.json")]) {
      const doc = JSON.parse(fs.readFileSync(f, "utf8")) as { layers: Array<{ exportedAt?: string }> };
      for (const l of doc.layers) delete l.exportedAt;
      fs.writeFileSync(f, JSON.stringify(f === rootOf(dir) ? { ...doc, exportedAt: OLD_AT } : doc));
    }
    const healthy = run(dir);
    fs.rmSync(path.join(dir, B));
    const r = run(dir);
    ok(`[newer] the older row has no date of its own, the root index does: the missing newer file is named (got ${JSON.stringify([healthy.err, r.err])})`,
      healthy.err === "" && rowFile(healthy) === B && r.status === 0 && rowFile(r) === A && r.err.includes(B) && /older design/.test(r.err));
  }
  {
    // a layer inside an instance: its id holds a ";", which a shell would split the command at
    const dir = path.join(proj, "sublayer"), id = "I5:2;30:7";
    fs.mkdirSync(path.join(dir, "pages"), { recursive: true });
    fs.writeFileSync(rootOf(dir), JSON.stringify({ pageDirs: [], layers: [{ id, name: "Slot", file: "pages/Home/Slot__I5_2_30_7.json" }] }));
    const r = run(dir, id);
    ok(`[newer] an id with a ";" is quoted in the command (got ${JSON.stringify(r.err)})`, r.status === 0 && r.err.includes(`dtwin pull --node "${id}"`));
  }
  {
    // the older file gone too: still the newer one is named
    const dir = setup("both-gone", "root");
    fs.rmSync(path.join(dir, A)); fs.rmSync(path.join(dir, B));
    const r = run(dir);
    ok(`[newer] both files missing: the newer one is named (got ${JSON.stringify(r.err)})`, r.status === 0 && r.err.includes(B));
  }
  {
    // pulled again into the same file, the root behind, the file cut short: one file, so no older one is spoken of
    const dir = path.join(proj, "same-file");
    pull(dir, "Tray", "Home", OLD_AT);
    const root = fs.readFileSync(rootOf(dir));
    pull(dir, "Tray", "Home", NEW_AT);
    fs.writeFileSync(rootOf(dir), root);
    const before = run(dir);
    fs.writeFileSync(path.join(dir, A), "{");
    const r = run(dir);
    ok(`[newer] one file pulled twice, cut short: its export is named as unreadable, no older one (got ${JSON.stringify([before.err, r.err])})`,
      before.err === "" && r.status === 0 && r.err.includes(A) && /cannot be read/.test(r.err) && !/older/.test(r.err));
  }
  fs.rmSync(proj, { recursive: true, force: true });
}

report();

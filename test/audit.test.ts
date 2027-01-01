// Offline tests for design-to-code/audit.ts — the pre-implementation design audit.
//   bun test/audit.test.ts
// The fixture is a deliberately flawed login screen: every seeded flaw has one assertion that the
// audit reports it, and the clean parts have assertions that it does NOT (no false positives).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { audit, toMarkdown, contrastRatio, parseHex, deltaE, controlKind, BLOCKER_CODES } from "../design-to-code/audit.ts";
import { blockerIds } from "../design-to-code/audit-gate.ts";
import type { AuditInput, AuditOptions } from "../design-to-code/audit.ts";
import type { AuditFinding, CatalogComponent, ComponentsCatalog, CrossCheckFinding, IrNode, ScreenAssetsDoc, TokensDoc } from "../design-to-code/types.ts";
import { screenAudit } from "../design-to-code/audit-gate.ts";
import type { ScreenAudit } from "../design-to-code/audit-gate.ts";
import { check, report } from "./assert.ts";
import { cliRunner, stdoutOf } from "./cli-runner.ts";
import { main as auditMain } from "../design-to-code/audit.ts";
import { main as crossCheckMain } from "../design-to-code/cross-check.ts";
import { RUNNER_RE } from "./plugin-invocation.ts";
import { catalog as catalog1, codeMap, malformed, must, node, parseAs, readFixture, screenExport, tokens } from "./fixtures.ts";
import { findExportNeighbours } from "../design-to-code/design-system-dir.ts";
import type { ExportNeighbours } from "../design-to-code/design-system-dir.ts";
import { isDisabledLayer, outermostControl } from "../design-to-code/control-kind.ts";
import type { NodeInput } from "./fixtures.ts";
import { isScreenExport } from "../design-to-code/export-shape.ts";
import { isAuditReport, isComponentsCatalog, isScreenAssetsDoc } from "../design-to-code/doc-guards.ts";
import { isJsonObject } from "../design-to-code/types.ts";
// cross-check --json: a report whose findings are the only part read here.
const isCrossCheckOut = (x: unknown): x is { findings: CrossCheckFinding[] } => isJsonObject(x) && Array.isArray(x.findings);

const screen = readFixture(path.join(import.meta.dirname, "fixtures", "audit", "flawed-login.json"), isScreenExport);
const catalog = readFixture(path.join(import.meta.dirname, "fixtures", "audit", "components.local.json"), isComponentsCatalog);
type FindingCode = AuditFinding["code"];
const codes = (res: { findings: AuditFinding[] }, code: FindingCode) => res.findings.filter((f) => f.code === code);
const onNode = (res: { findings: AuditFinding[] }, code: FindingCode, id: string) => codes(res, code).some((f) => f.nodeId === id);

console.log("color math:");
check("parseHex reads 6- and 8-digit hex", parseHex("#ff0000")?.r === 255 && Math.abs((parseHex("#0000001a")?.a ?? NaN) - 26 / 255) < 1e-9);
check("parseHex rejects junk", parseHex("red") === null && parseHex(undefined) === null);
check("contrast black/white = 21:1", Math.abs(contrastRatio(must(parseHex("#000000"), "parseHex('#000000')"), must(parseHex("#ffffff"), "parseHex('#ffffff')")) - 21) < 0.01);
check("contrast #767676 on white ≈ 4.54 (the AA boundary)", Math.abs(contrastRatio(must(parseHex("#767676"), "parseHex('#767676')"), must(parseHex("#ffffff"), "parseHex('#ffffff')")) - 4.54) < 0.02);
check("ΔE of near-identical colors < 3, distinct colors > 3", deltaE(must(parseHex("#4f46e5"), "parseHex('#4f46e5')"), must(parseHex("#4f46e6"), "parseHex('#4f46e6')")) < 3 && deltaE(must(parseHex("#4f46e5"), "parseHex('#4f46e5')"), must(parseHex("#e54f46"), "parseHex('#e54f46')")) > 3);
check("controlKind classifies common names", controlKind("Text Field") === "input" && controlKind("Primary Button") === "button" && controlKind("Toggle") === "toggle" && controlKind("Tabs") === "tab" && controlKind("Avatar") === null);

console.log("audit — ios:");
const ios = audit({ doc: screen, label: "Login" }, { platform: "ios", catalog });
check("reports the screen label", ios.screens[0] === "Login");
check("fake status bar flagged", onNode(ios, "fake-status-bar", "1:2"));
check("fake home indicator flagged", onNode(ios, "fake-home-indicator", "1:15"));
check("32×32 close button flagged below 44pt", onNode(ios, "small-touch-target", "1:8") && codes(ios, "small-touch-target").find((f) => f.nodeId === "1:8")?.min === 44);
check("icon INSIDE the tappable close button not double-reported", !onNode(ios, "small-touch-target", "1:9"));
check("48pt button/input not flagged", !onNode(ios, "small-touch-target", "1:7") && !onNode(ios, "small-touch-target", "1:6"));
check("fixed-size Subtitle text flagged", onNode(ios, "fixed-size-text", "1:4"));
check("auto-height Title text NOT flagged", !onNode(ios, "fixed-size-text", "1:3"));
check("#bbbbbb on white is low contrast", onNode(ios, "low-contrast", "1:4") && codes(ios, "low-contrast").find((f) => f.nodeId === "1:4")?.required === 4.5);
check("#111 28px bold on white passes", !onNode(ios, "low-contrast", "1:3"));
check("white text on #4f46e6 footer passes (real ancestor bg, not assumed white)", !onNode(ios, "low-contrast", "1:11"));
check("text over an image fill → manual contrast check", onNode(ios, "contrast-manual", "1:14"));
check("missing font is a blocker", codes(ios, "missing-font").length === 1 && must(codes(ios, "missing-font")[0], "missing-font finding").severity === "blocker");
check("detached instance flagged", onNode(ios, "detached-instance", "1:12"));
check("no-auto-layout frame flagged", onNode(ios, "no-auto-layout", "1:12"));
check("crop image scale mode flagged", onNode(ios, "image-scale-mode", "1:13"));
check("shadow spread flagged on iOS", onNode(ios, "shadow-spread", "1:7"));
check("corner smoothing NOT flagged on iOS (native continuous corners)", !onNode(ios, "corner-smoothing", "1:7"));
const formGrid = codes(ios, "off-grid-spacing").find((f) => f.nodeId === "1:5");
check("off-grid spacing: gap 10 + padding 13 reported on Form", !!formGrid && /gap=10/.test(formGrid.message) && /paddingTop=13/.test(formGrid.message));
check("auto-layout parent: siblings are NOT treated as a text backdrop", !onNode(ios, "contrast-manual", "1:4"));
check("on-grid root spacing (16/24/34?) — 34 IS off-grid, reported", onNode(ios, "off-grid-spacing", "1:1") && /paddingBottom=34/.test(String(codes(ios, "off-grid-spacing").find((f) => f.nodeId === "1:1")?.message)));
check("near-duplicate raw colors #4f46e6 not paired with bound #4f46e5 (only unbound are clustered)", codes(ios, "near-duplicate-colors").every((f) => !(f.colors || []).includes("#4f46e5")));
check("annotations collected verbatim", ios.annotations.some((a) => a.label === "Email must be validated on blur" && a.nodeId === "1:1"));

console.log("audit — component states:");
const btn = ios.components.find((c) => c.name === "Button");
const field = ios.components.find((c) => c.name === "Text Field");
check("Button on iOS is missing pressed + disabled (hover doesn't count on touch)", btn?.missing.join(",") === "pressed,disabled");
check("Button 'hover' variant VALUE detected despite property named 'Property 1'", btn?.present.includes("hover") === true);
check("Text Field has focus/error/disabled → nothing missing", field?.missing.length === 0);
check("missing-component-states is a warning for a local component", codes(ios, "missing-component-states").some((f) => f.component === "Button" && f.severity === "warning"));
check("Status Bar (remote, not a control) not in state table", !ios.components.some((c) => c.name === "Status Bar"));

console.log("audit — screen states + questions:");
check("no loading/empty/error drawn → not-found", ios.screenStates.loading === "not-found" && ios.screenStates.empty === "not-found" && ios.screenStates.error === "not-found");
check("questions ask for loading, empty, error", ["loading", "empty", "error"].every((s) => ios.questions.some((q) => q.includes(`No ${s} state`))));
check("questions ask about Button's missing states", ios.questions.some((q) => q.includes("'Button'")));

console.log("audit — token binding:");
check("color binding counted (bound < total)", ios.tokenBinding.color.total > ios.tokenBinding.color.bound && ios.tokenBinding.color.bound >= 3);
check("typography: styled Title counts as bound", ios.tokenBinding.typography.bound >= 1);

console.log("audit — platform differences:");
const web = audit(screen, { platform: "web", catalog });
const android = audit(screen, { platform: "android", catalog });
check("web: 32px close button passes the 24px WCAG 2.5.8 minimum", !onNode(web, "small-touch-target", "1:8"));
check("android: 32dp close flagged below 48dp", codes(android, "small-touch-target").find((f) => f.nodeId === "1:8")?.min === 48);
check("web: no fake-status-bar check (no system chrome on web)", codes(web, "fake-status-bar").length === 0);
check("web: Button needs hover+pressed+focus+disabled → missing pressed/focus/disabled", web.components.find((c) => c.name === "Button")?.missing.join(",") === "pressed,focus,disabled");
check("android: corner smoothing flagged (no native squircle)", onNode(android, "corner-smoothing", "1:7"));
check("unknown platform falls back to web", audit(screen, { platform: "watchos" }).platform === "web");

console.log("audit — input shapes + manifest gates:");
const screenRoot = must(screen.nodes[0], "screen.nodes[0]");
const bare = audit(screenRoot, { platform: "ios" });
check("bare layer tree accepted", bare.screens[0] === "Login" && onNode(bare, "fake-status-bar", "1:2"));
check("{tree} wrapper accepted", audit({ name: "Login", id: screenRoot.id, tree: screenRoot }, { platform: "ios" }).findings.length === bare.findings.length);
check("no catalog → component states unknown, not invented", bare.components.find((c) => c.name === "Button")?.known === false);
const truncated = audit(Object.assign({}, screen, { manifest: { truncated: 2, assetsFailed: 1 } }), { platform: "ios" });
check("truncated export is a blocker", must(codes(truncated, "export-truncated")[0], "export-truncated finding").severity === "blocker");
check("failed assets are a blocker", must(codes(truncated, "assets-failed")[0], "assets-failed finding").severity === "blocker");
check("blockers sort first", must(truncated.findings[0], "truncated.findings[0]").severity === "blocker");
const drawnStates = structuredClone(screen);
const drawnStatesRoot = must(drawnStates.nodes[0], "drawnStates.nodes[0]");
must(drawnStatesRoot.children, "the login root's children").push({ type: "FRAME", name: "Skeleton", id: "3:1", hidden: true }, { type: "FRAME", name: "Error toast", id: "3:2", hidden: true });
const ds = audit(drawnStates, { platform: "ios" });
check("hidden 'Skeleton' / 'Error toast' count as designed states", ds.screenStates.loading === "designed" && ds.screenStates.error === "designed" && ds.screenStates.empty === "not-found");
check("garbage input doesn't throw", audit(null).findings.length === 0 && audit(malformed<AuditInput[]>([{}, 42])).screens.length === 0);

console.log("audit — regressions:");
const styled = audit({ nodes: [{ type: "FRAME", name: "S", id: "9:1", children: [
  { type: "INSTANCE", name: "Delete", id: "9:2", component: "Button", mainComponent: { name: "Type=Danger", key: "K", setKey: "KS", setName: "Button" }, box: { w: 120, h: 44 } },
  { type: "TEXT", name: "T", id: "9:3", text: "x", autoResize: "height", font: { size: 14, color: "#111111" }, fills: [{ type: "solid", color: "#111111" }] },
] }] }, { platform: "ios", catalog: catalog1([{ name: "Button", type: "COMPONENT_SET", key: "KS", props: { Variant: { type: "VARIANT", options: ["Primary", "Danger", "Destructive"] } } }]) });
check("'Danger'/'Destructive' style variants are not an error state", !must(styled.components[0], "styled.components[0]").present.includes("error"));
check("TEXT node fills not double-counted as a second color", styled.tokenBinding.color.total === 1);
const stroked = audit({ type: "FRAME", name: "Search", id: "8:1", strokes: { colors: ["#d4d4d8"], weight: 1, align: "outside" } }, { platform: "web" });
check("outside stroke flagged with the web border/outline note", onNode(stroked, "stroke-align", "8:1") && /outline/.test(must(codes(stroked, "stroke-align")[0], "stroke-align finding").message));
check("inside stroke (the Figma default for borders) not flagged", !onNode(ios, "stroke-align", "1:6"));

console.log("markdown:");
const md = toMarkdown(ios);
check("markdown has summary, binding table, states, questions", /# Design audit — Login/.test(md) && /## Token binding/.test(md) && /## Component states/.test(md) && /## Questions for the designer/.test(md));
check("markdown lists blockers before warnings", md.indexOf("## Blockers") < md.indexOf("## Warnings"));

console.log("CLI:");
const cli = path.join(import.meta.dirname, "..", "design-to-code", "audit.ts");
// the first runs are real children, the rest audit.ts / cross-check.ts's main in-process (test/cli-runner.ts)
const auditCli = cliRunner(cli, auditMain);
const crossCheckCli = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "cross-check.ts"), crossCheckMain);
const out = stdoutOf(auditCli([path.join(import.meta.dirname, "fixtures/audit/flawed-login.json"), "--platform", "android", "--catalog", path.join(import.meta.dirname, "fixtures/audit/components.local.json"), "--json"]));
const parsed = parseAs(out, isAuditReport, "audit --json");
check("CLI --json emits the audit for the chosen platform", parsed.platform === "android" && parsed.summary.blockers === 1);
const badExit = auditCli(["x.json", "--platform", "tvos"]).status;
check("CLI rejects an unknown --platform with exit 2", badExit === 2);
{
  // Wrong-kind inputs are one line + exit 2 (doc-guards.ts), never a silent audit of nothing
  // (a non-screen JSON) or a stack (a malformed design-system file, a bad --grid).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audit-shape-"));
  const put = (name: string, doc: unknown): string => { const f = path.join(tmp, name); fs.writeFileSync(f, JSON.stringify(doc)); return f; };
  const login = path.join(import.meta.dirname, "fixtures/audit/flawed-login.json");
  const run = (args: string[]) => auditCli([...args], { cwd: tmp });
  const oneLine = (r: { status: number | null; stderr: string }, re: RegExp): boolean => r.status === 2 && re.test(r.stderr) && !/\n {4}at /.test(r.stderr);
  check("[shape] a screen argument that is not a screen export -> exit 2, one line, not an empty audit",
    oneLine(run([put("not-a-screen.json", { hello: "world" }), "--json"]), /screen export: '.*not-a-screen\.json' is not a screen export/));
  check("[shape] --catalog that is not a component catalog -> exit 2, one line",
    oneLine(run([login, "--catalog", put("cat.json", { components: [{ type: "COMPONENT" }] }), "--json"]), /component catalog: '.*cat\.json' is not a component catalog/));
  const ds = path.join(tmp, "ds");
  fs.mkdirSync(ds);
  fs.writeFileSync(path.join(ds, "tokens.json"), JSON.stringify({ variables: "none" }));
  check("[shape] a --design-system tokens.json that is not a token catalog -> exit 2, not a TypeError stack",
    oneLine(run([login, "--design-system", ds, "--json"]), /design-system tokens: '.*tokens\.json' is not a token catalog/));
  check("[shape] a --variables file that is not a token catalog -> exit 2, one line",
    oneLine(run([login, "--variables", put("vars.json", { collections: {} }), "--json"]), /variables: '.*vars\.json' is not a token catalog/));
  check("[grid] `--grid abc` is refused, not silently the 4px default", oneLine(run([login, "--grid", "abc", "--json"]), /--grid must be a positive number of px, got "abc"/));
  check("[grid] `--grid -1` (space form) reaches the same message, not '--grid needs a value'", oneLine(run([login, "--grid", "-1", "--json"]), /--grid must be a positive number of px, got "-1"/));
  check("[args] `--out --json` is '--out needs a value', never a report written to a file named --json", (() => {
    const r = run([login, "--out", "--json"]);
    return r.status === 2 && /audit: --out needs a value/.test(r.stderr) && !fs.existsSync(path.join(tmp, "--json.json"));
  })());
}

// ---------- the platform is a GUESS unless it was given -------------------------
// Touch-target minimums, shadow spread, blur and blend-mode support are all platform-dependent, so
// a wrong guess silently mis-audits the whole screen. The guess still happens — refusing to run is
// worse — but it must be visible, not buried as one designer question among 13.
(() => {
  const doc = screen;
  const guessed = audit([{ doc, label: "login" }]);
  const given = audit([{ doc, label: "login" }], { platform: "ios" });
  check("[platform-assumed] no platform -> still audits, still 'web', but flagged as assumed",
    guessed.platform === "web" && guessed.platformAssumed === true);
  check("[platform-assumed] an explicit platform is not flagged", given.platform === "ios" && given.platformAssumed === false);
  check("[platform-assumed] an UNKNOWN platform string is a guess too, not silently honoured",
    audit([{ doc, label: "login" }], { platform: "windows" }).platformAssumed === true);
  const md = toMarkdown(guessed);
  const head = must(md.split("## Token binding")[0], "markdown before '## Token binding'");
  check("[platform-assumed] the markdown says so at the TOP, above the findings, not in a question list",
    /\(ASSUMED — not given\)/.test(head) && /assumed `web`/.test(head) && /--platform ios\|android/.test(head));
  check("[platform-assumed] a given platform gets no banner", !/ASSUMED/.test(toMarkdown(given)));
})();

// ---------- "not found" is scoped to what was audited ---------------------------
(() => {
  const one = audit([{ doc: screen, label: "login" }]);
  check("[states-scope] a single-frame audit says so in the result, not only in prose",
    one.screenStatesScope.rootsAudited === 1 && one.screenStatesScope.singleFrame === true);
  const md = toMarkdown(one);
  const block = must(must(md.split("## Screen states")[1], "'## Screen states' section").split("##")[0], "block before next '##'");
  check("[states-scope] the markdown reads 'not in this frame', with the caveat above it",
    /not in this frame — ask/.test(block) && /does not/.test(block) && !/\*\*not found — ask\*\*/.test(block));
  const two = audit([{ doc: screen, label: "a" }, { doc: screen, label: "b" }]);
  check("[states-scope] several frames report the plain verdict and the count",
    two.screenStatesScope.singleFrame === false && two.screenStatesScope.rootsAudited === 2
    && /2 frames audited/.test(toMarkdown(two)));
})();

// The audit must never tell the build to approximate a value (see also [platform-assumed]).
check("[no-snap] the off-grid finding says to keep exact values, not to snap to the grid", (() => {
  const msgs = audit([{ doc: screen, label: "login" }]).findings.map((f) => f.message).join("\n");
  return !/snap to the nearest/.test(msgs) && !/map raw values to the nearest/.test(msgs);
})());

// ---------- CLI: --out defaults to the INPUT file's own basename ------------------
// The SAME node audited twice under two names the skill invented on the
// spot (`positions.md` vs `jet-roles.md`, `guided-policies.md` vs `Studio_Configurations.md`) wrote
// byte-identical reports under two filenames in design/audit/. The export file is already named
// `<LayerName>__<node-id>.json` (write-out.js/pages-layout.js) — the one artefact-naming rule — so
// defaulting `--out` to that same basename means two runs against the SAME export file always land
// on the SAME report pair, with no name to agree on out of band.
(() => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "audit-out-"));
  const screenFile = path.join(cwd, "positions___7314_87192.json");
  fs.writeFileSync(screenFile, JSON.stringify({
    exportedAt: "2026-09-22T00:00:00.000Z", screen: "positions ", page: "P", pageId: "1:1", nodeId: "7314:87192",
    nodes: [{ type: "FRAME", name: "positions ", id: "7314:87192", box: { w: 100, h: 100 }, children: [] }],
    manifest: { nodes: 1, truncated: 0, assetsFailed: 0, warnings: [] },
  }));
  const r = auditCli([screenFile], { cwd });
  check("[cli-out] with no --out, a report pair is written under design/audit/<the input file's own basename>",
    r.status === 0 &&
    fs.existsSync(path.join(cwd, "design", "audit", "positions___7314_87192.md")) &&
    fs.existsSync(path.join(cwd, "design", "audit", "positions___7314_87192.json")));
  // Re-run: same input file -> same default -> same report pair, not a second name.
  auditCli([screenFile], { cwd });
  const dir = fs.readdirSync(path.join(cwd, "design", "audit"));
  check("[cli-out] re-auditing the SAME screen never produces a second name for it",
    dir.filter((f) => f.startsWith("positions")).length === 2); // .md + .json, no duplicate under another name
  check("[cli-out] an explicit --out under a NEW name for the SAME already-audited node is refused (a sibling of the existing refusal), naming the existing file", (() => {
    const r2 = auditCli([screenFile, "--out", path.join(cwd, "design", "audit", "custom-name")], { cwd });
    return r2.status === 1 && /already has an audit report/.test(r2.stderr) && /positions___7314_87192/.test(r2.stderr) &&
      !fs.existsSync(path.join(cwd, "design", "audit", "custom-name.md"));
  })());
  check("[cli-out] --force overrides the refusal and writes the second name anyway", (() => {
    const r3 = auditCli([screenFile, "--out", path.join(cwd, "design", "audit", "custom-name"), "--force"], { cwd });
    return r3.status === 0 && fs.existsSync(path.join(cwd, "design", "audit", "custom-name.md"));
  })());
})();

// ---------- no finding may cite a layer the designer switched off ----------
// Real exports (test/fixtures/livetest3/verify/, built from a field run and proven to audit
// byte-identically to the full files). No finding cites a hidden node (they made up 44 of Jet Roles' 119 findings and 40 of Guided
// Policies' 105), such as I7314:87216;6:87 "_selected icon" with the instruction
// "the build uses these values EXACTLY".
(() => {
  const FX = path.join(import.meta.dirname, "fixtures", "livetest3", "verify");
  for (const [file, label] of [["positions___7314_87192.json", "Jet Roles"], ["Studio_Configurations__1359_21337.json", "Guided Policies"]] satisfies [string, string][]) {
    const doc = readFixture(path.join(FX, file), isScreenExport);
    // independent walk — the prompt's own snippet, not visible-tree.ts
    const hidden = new Set<string | undefined>();
    (function w(n: { id?: string; hidden?: boolean; children?: IrNode[] }, h: boolean) { h = h || !!n.hidden; if (h && n.id) hidden.add(n.id); for (const c of n.children || []) w(c, h); })({ children: doc.nodes }, false);
    const res = audit([{ doc, label: file.replace(/\.json$/, "") }], { platform: "web" });
    const cited = res.findings.filter((f) => f.nodeId && hidden.has(f.nodeId));
    check(`${label}: no finding cites a hidden node (${cited.length} do)`, cited.length === 0);
    check(`${label}: the skipped layers are counted in the result (${res.hiddenLayers && res.hiddenLayers.nodesSkipped} of ${hidden.size})`, !!res.hiddenLayers && res.hiddenLayers.nodesSkipped === hidden.size);
    check(`${label}: the markdown says hidden layers were skipped`, /hidden layers \(switched off in Figma\) were skipped/.test(toMarkdown(res)));
    if (label === "Jet Roles") {
      check("I7314:87216;6:87 ('_selected icon', hidden) is not cited at all", !res.findings.some((f) => f.nodeId === "I7314:87216;6:87"));
      check("…while visible off-grid spacing is still reported (the audit did not go quiet)", res.findings.some((f) => f.code === "off-grid-spacing" && !hidden.has(f.nodeId)));
    }
  }
})();

// ---------- self-inconsistent-geometry (FIXED-overflow / HUG-mismatch only) ----------
// Real Jet Roles table: header 20173:142077 (heightMode absent="fixed", padding [16,32,16,32], tallest
// child box.h=24, declared box.h=44 — content computes 56, OVERFLOWING a fixed box) and every table row
// 20173:142081/086/091/.../137 (heightMode:"hug", padding [16,24,16,24], declared box.h=48, content
// computes 56 — a hug box's declared size must equal its content, in EITHER direction).
// The rows' 24-high child is a menu instance with `hidden: true`; the
// visible content is 16+14…16+16 = 48, exactly as declared, so the rows do not fire.
// The header stays: its only FLOW child is 24 high (the other four are `absolute`).
//
// Ordinary auto-layout must not fire: a FIXED-height sidebar row
// (I10970:111588;1910:23337 'Component 2', box.h=40, padding [0,4,0,12]) whose tallest child is a
// 24-high icon centred in it. Content SHORTER than a fixed box is normal, not a contradiction; the
// rule must only fire when content OVERFLOWS a fixed/fill box, or a hug box's declared size does not
// equal its content (over or under). node.heightMode is the export's own sizing-mode field
// (figma-plugin/src/serialize.ts layoutSizingVertical -> heightMode, default "fixed").
(() => {
  const FX = path.join(import.meta.dirname, "fixtures", "livetest3", "verify");
  const doc = readFixture(path.join(FX, "positions___7314_87192.json"), isScreenExport);
  const res = audit([{ doc, label: "positions___7314_87192" }], { platform: "web" });
  const hits = res.findings.filter((f) => f.code === "self-inconsistent-geometry");
  const rowIds = ["20173:142081", "20173:142086", "20173:142091", "20173:142096", "20173:142102", "20173:142107", "20173:142112", "20173:142117", "20173:142122", "20173:142127", "20173:142132", "20173:142137"];
  check("table header (20173:142077, fixed, overflow 56>44) fires", hits.some((f) => f.nodeId === "20173:142077"));
  check("no table row fires — their 24px child is hidden, the visible content is the declared 48", rowIds.every((id) => !hits.some((f) => f.nodeId === id)));
  check("the message names the stated box.h, heightMode and the resulting mismatch", hits.some((f) => f.nodeId === "20173:142077" && /box\.h=44/.test(f.message) && /heightMode:"fixed"/.test(f.message) && /= 56/.test(f.message)));
  check("the sidebar's FIXED 40-high row (I10970:111588;1910:23337, 24-high icon centred, content fits) does NOT fire", !hits.some((f) => f.nodeId === "I10970:111588;1910:23337"));
  check("its siblings Component 5 / Leisure Health Check (same shape) do NOT fire either", !hits.some((f) => /Component 5|Leisure Health Check/.test(f.nodeName || "")));

  // A consistent FIXED node (padding + tallest child fits inside the declared box) must NOT fire.
  const consistentFixed = node({
    id: "root", name: "root", type: "FRAME", box: { w: 100, h: 100 },
    children: [{ id: "c1", name: "Row", type: "FRAME", box: { w: 100, h: 40 }, layout: { display: "flex", flexDirection: "row", padding: [8, 0, 8, 0] },
      children: [{ id: "c1a", name: "Icon", type: "FRAME", box: { w: 24, h: 24 } }] }], // 8+24+8=40 == declared 40: exact fit
  });
  const resFixed = audit([{ doc: screenExport([consistentFixed]), label: "consistent-fixed" }], { platform: "web" }); // ts-port: hand-built fixture
  check("a FIXED box with children fitting exactly (8+24+8=40, declared 40) does not fire", !resFixed.findings.some((f) => f.code === "self-inconsistent-geometry"));

  // A FIXED box with children SHORTER than the box (the sidebar-row shape) must NOT fire.
  const shorterFixed = node({
    id: "root", name: "root", type: "FRAME", box: { w: 100, h: 100 },
    children: [{ id: "c1", name: "Row", type: "FRAME", box: { w: 220, h: 40 }, layout: { display: "flex", flexDirection: "row", padding: [0, 4, 0, 12] },
      children: [{ id: "c1a", name: "Icon", type: "FRAME", box: { w: 24, h: 24 } }] }], // 0+24+0=24 < declared 40: content fits with room to spare
  });
  const resShorter = audit([{ doc: screenExport([shorterFixed]), label: "shorter-fixed" }], { platform: "web" }); // ts-port: hand-built fixture
  check("a FIXED box whose content is SHORTER than the declared box (normal centred auto-layout) does not fire", !resShorter.findings.some((f) => f.code === "self-inconsistent-geometry"));

  // A HUG box whose declared size DOES equal its content must NOT fire.
  const consistentHug = node({
    id: "root", name: "root", type: "FRAME", box: { w: 100, h: 100 },
    children: [{ id: "c1", name: "Row", type: "FRAME", box: { w: 100, h: 56 }, heightMode: "hug", layout: { display: "flex", flexDirection: "row", padding: [16, 0, 16, 0] },
      children: [{ id: "c1a", name: "Label", type: "TEXT", box: { w: 60, h: 24 } }] }],
  });
  const resHug = audit([{ doc: screenExport([consistentHug]), label: "consistent-hug" }], { platform: "web" }); // ts-port: hand-built fixture
  check("a HUG box whose declared size equals its content (16+24+16=56, declared 56) does not fire", !resHug.findings.some((f) => f.code === "self-inconsistent-geometry"));

  // A HUG box whose declared size is SMALLER than its content must fire (a hug mismatch, not just overflow).
  const shortHug = node({
    id: "root", name: "root", type: "FRAME", box: { w: 100, h: 100 },
    children: [{ id: "c1", name: "Row", type: "FRAME", box: { w: 100, h: 40 }, heightMode: "hug", layout: { display: "flex", flexDirection: "row", padding: [16, 0, 16, 0] },
      children: [{ id: "c1a", name: "Label", type: "TEXT", box: { w: 60, h: 24 } }] }], // 16+24+16=56 != declared 40
  });
  const resShortHug = audit([{ doc: screenExport([shortHug]), label: "short-hug" }], { platform: "web" }); // ts-port: hand-built fixture
  check("a HUG box whose declared size is smaller than its content (40 vs computed 56) DOES fire", resShortHug.findings.some((f) => f.code === "self-inconsistent-geometry"));
})();

// ---------- --grid default is echoed, and flagged when the design system's own scale disagrees ----------
{
  // The REAL tokens.json shape: a flat variables[] naming its collection. The legacy
  // {collections[].variables[].valuesByMode} shape exists in no export.
  const step = (name: string, v: number) => ({ name, type: "FLOAT" as const, collection: "Spacing", tier: "primitive" as const, values: { "Mode 1": v } });
  const dsTokens: TokensDoc = { collections: [{ name: "Spacing", modes: ["Mode 1"], theming: false }], variables: [step("Space 1", 8), step("Space 2", 16), step("Space 3", 24)] };
  const withDefault = audit([{ doc: screen, label: "s" }], { catalog, designSystem: { tokens: dsTokens } });
  check("[grid] the default (no --grid given) is recorded as assumed", withDefault.gridAssumed === true && withDefault.grid === 4);
  check("[grid] an 8px design-system spacing scale is detected and reported as a mismatch", withDefault.gridMismatch === 8);
  check("[grid] the markdown headline names the real step and suggests --grid 8", /grid 4px .*8px.*--grid 8/.test(must(toMarkdown(withDefault).split("\n")[2], "markdown headline line")));

  const withExplicit = audit([{ doc: screen, label: "s" }], { catalog, designSystem: { tokens: dsTokens }, grid: 8 });
  check("[grid] passing --grid explicitly turns gridAssumed off and reports no mismatch", withExplicit.gridAssumed === false && withExplicit.gridMismatch === null);
  check("[grid] the markdown headline carries no '(default'/'ASSUMED' grid note when --grid was given", !/grid 8px \*/.test(must(toMarkdown(withExplicit).split("\n")[2], "markdown headline line")));
}

// ---------- the audit's gate judges token collisions on the screen's OWN slice ----------
// audit.js embeds cross-check and feeds it the screen's own slice, not only the merged variables.json: the
// merged file would raise Create Assembly Type's `Space 4` (key 64928e3a…, 16) against Jet Roles, whose own
// .vars.json carries only the design system's 24 — 5 blockers where cross-check says 3. Real export: test/fixtures/livetest3/.
{
  const FX = path.join(import.meta.dirname, "fixtures", "livetest3");
  const POS = path.join(FX, "pages/__Optimization_management_/positions___7314_87192.json");
  const CAT = path.join(FX, "pages/In_progress/Create_Assembly_Type__18411_84111.json");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "audit-311-"));
  interface AuditOut { findings: AuditFinding[]; crossFile: { findings?: CrossCheckFinding[] } }
  const runAudit = (f: string, tag: string) => {
    const r = auditCli([f, "--platform", "web", "--design-system", path.join(FX, "design-system"), "--out", path.join(out, tag), "--gate", "--grid", "4"]);
    let json: AuditOut = { findings: [], crossFile: { findings: [] } };
    if (fs.existsSync(path.join(out, tag + ".json"))) { const rep = readFixture(path.join(out, tag + ".json"), isAuditReport); json = { findings: rep.findings, crossFile: { findings: rep.crossFile ? rep.crossFile.findings : [] } }; }
    return { r, json, md: fs.existsSync(path.join(out, tag + ".md")) ? fs.readFileSync(path.join(out, tag + ".md"), "utf8") : "" };
  };
  const runCross = (f: string): { findings: CrossCheckFinding[] } => {
    const r = crossCheckCli([f, "--design-system", path.join(FX, "design-system"), "--json"]);
    return r.stdout ? parseAs(r.stdout, isCrossCheckOut, "cross-check --json") : { findings: [] };
  };
  const blockerSet = (findings: AuditFinding[]) => findings.filter((f) => f.severity === "blocker" && (f.crossFile === undefined || f.crossFile)).map((f) => `${f.code}|${String(f.token || "")}|${String(f.key || "")}`).sort();
  const pos = runAudit(POS, "pos"), posCross = runCross(POS);
  const collision = (res: { findings: AuditFinding[] }, token: string) => res.findings.filter((f) => f.severity === "blocker" && f.code === "token-name-collision" && f.token === token);
  check("Jet Roles: the audit gate raises NO Space 4 collision blocker (its own slice has only the 24-valued key)",
    pos.json.findings.length > 0 && collision(pos.json, "Space 4").length === 0);
  check("Jet Roles: the audit's cross-file blockers are exactly cross-check's, same code/token/key",
    blockerSet(pos.json.findings.filter((f) => f.crossFile)).join() === blockerSet(posCross.findings).join() && blockerSet(posCross.findings).length > 0);
  check("and it does not claim the screen's .vars.json 'was not available' while it sits beside the screen",
    !pos.json.findings.some((f) => /was not available/.test(f.message)));
  check("the union's Space 4 ambiguity stays visible as the -elsewhere NOTE, naming the screen it belongs to",
    /token-name-collision-elsewhere/.test(pos.md) && (pos.json.crossFile.findings || []).some((f) => f.code === "token-name-collision-elsewhere" && f.severity === "info" && /Create_Assembly_Type__18411_84111/.test(f.message)));
  const cat = runAudit(CAT, "cat");
  check("Create Assembly Type still gets its REAL Space 4 blocker — on key 64928e3a…, the 16-valued one its own slice carries",
    collision(cat.json, "Space 4").some((f) => f.key === "64928e3a5f094c0d9a2c916f50b98ff37c789882") && cat.r.status === 1);
}

// ================================================================ audit correctness
// Shapes below are the plugin's real ones (serialize.ts / write-out.ts / library-layout.ts) as seen in
// the field-test exports; names are invented.
console.log("audit correctness:");
const g4 = (nodes: Parameters<typeof screenExport>[0], screenName = "Items"): AuditInput => ({ doc: screenExport(nodes, { screen: screenName }), label: screenName });

// ---- hidden and absolute children take no part in the flow height
{
  const res = audit(g4([{ id: "1:1", type: "FRAME", name: "Items", box: { w: 800, h: 600 }, children: [
    // hug row, padding 16/16, one visible 16px label and a HIDDEN 24px menu → 16+16+16 = 48 as declared
    { id: "1:2", type: "FRAME", name: "Row", heightMode: "hug", box: { w: 800, h: 48 }, layout: { display: "flex", flexDirection: "row", padding: [16, 24, 16, 24] }, children: [
      { id: "1:3", type: "TEXT", name: "Label", text: "Label", autoResize: "width_and_height", box: { w: 100, h: 16 } },
      { id: "1:4", type: "INSTANCE", name: "Row Menu", hidden: true, box: { w: 24, h: 24 } },
    ] },
    // hug column, gap 24, padding 40: 130 + 36 + one gap; the close icon is layoutPositioning ABSOLUTE
    { id: "1:5", type: "FRAME", name: "Dialog Body", heightMode: "hug", box: { w: 400, h: 270 }, layout: { display: "flex", flexDirection: "column", gap: 24, padding: [40, 24, 40, 24] }, children: [
      { id: "1:6", type: "FRAME", name: "Art", box: { w: 352, h: 130 } },
      { id: "1:7", type: "TEXT", name: "Title", text: "Title", autoResize: "height", box: { w: 352, h: 36 } },
      { id: "1:8", type: "INSTANCE", name: "Close Icon", absolute: true, box: { w: 24, h: 24, x: 360, y: 16 } },
    ] },
    // control: a hug row that really contradicts itself is still reported
    { id: "1:9", type: "FRAME", name: "Broken Row", heightMode: "hug", box: { w: 800, h: 40 }, layout: { display: "flex", flexDirection: "row", padding: [16, 24, 16, 24] }, children: [
      { id: "1:10", type: "TEXT", name: "Label", text: "Label", autoResize: "width_and_height", box: { w: 100, h: 24 } },
    ] },
  ] }]), { platform: "web" });
  check("a hidden child does not count toward a hug row's height (not 56 ≠ 48)", !onNode(res, "self-inconsistent-geometry", "1:2"));
  check("an absolute child and its gap do not count toward a column's height (not 318 ≠ 270)", !onNode(res, "self-inconsistent-geometry", "1:5"));
  check("a real hug mismatch is still reported (16+24+16 = 56 ≠ 40)", codes(res, "self-inconsistent-geometry").some((f) => f.nodeId === "1:9" && f.expectedH === 56));
  check("the hug row's message says a hug box's height IS the content height", codes(res, "self-inconsistent-geometry").some((f) => f.nodeId === "1:9" && /heightMode:"hug"/.test(f.message) && /IS the content height/.test(f.message)));
}

// ---- TEXT siblings' glyph fills are not a backdrop; a disjoint sibling is not either
{
  const white = [{ type: "solid" as const, color: "#ffffff" }];
  const res = audit(g4([{ id: "2:1", type: "FRAME", name: "Items", fills: [{ type: "solid", color: "#ffffff" }], box: { w: 1112, h: 600, x: 0, y: 0 }, children: [
    { id: "2:2", type: "FRAME", name: "table header", fills: [{ type: "solid", color: "#46464f" }], box: { w: 1112, h: 44 }, layout: { display: "flex", flexDirection: "row", gap: 146, padding: [16, 32, 16, 32] }, children: [
      { id: "2:3", type: "TEXT", name: "Table Header", text: "Name", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 102, h: 24 } },
      { id: "2:4", type: "TEXT", name: "Table Header", text: "Amount", autoResize: "width_and_height", absolute: true, fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 120, h: 24, x: 1025, y: 10 } },
      { id: "2:5", type: "TEXT", name: "Table Header", text: "Date", autoResize: "width_and_height", absolute: true, fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 121, h: 24, x: 578, y: 10 } },
    ] },
    // no auto layout: a pale chip UNDER the caption is a real backdrop; one far away is not
    { id: "2:6", type: "FRAME", name: "Card", fills: [{ type: "solid", color: "#46464f" }], box: { w: 400, h: 200, x: 0, y: 100 }, children: [
      { id: "2:7", type: "RECTANGLE", name: "Chip", fills: [{ type: "solid", color: "#eeeeee" }], box: { w: 100, h: 30, x: 10, y: 110 } },
      { id: "2:8", type: "TEXT", name: "Option 1", text: "Pick a category for this entry", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 80, h: 20, x: 15, y: 115 } },
      { id: "2:9", type: "RECTANGLE", name: "Far Chip", fills: [{ type: "solid", color: "#eeeeee" }], box: { w: 50, h: 30, x: 300, y: 250 } },
      { id: "2:10", type: "TEXT", name: "Caption", text: "Caption", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 80, h: 20, x: 150, y: 150 } },
    ] },
  ] }]), { platform: "web" });
  check("white absolute header labels after a white TEXT sibling are not 1:1 (not low-contrast on both)", !onNode(res, "low-contrast", "2:4") && !onNode(res, "low-contrast", "2:5"));
  check("white text over an overlapping pale chip IS low contrast", onNode(res, "low-contrast", "2:8"));
  check("a sibling that does not overlap the text is not its backdrop", !onNode(res, "low-contrast", "2:10"));
  const lc = codes(res, "low-contrast").find((f) => f.nodeId === "2:8");
  check("a contrast finding quotes the layer's text beside its name", !!lc && /'Option 1' \("Pick a category for this entry"\)/.test(lc.message) && lc.text === "Pick a category for this entry");
}

// ---- empty-state copy at any depth; dialogs; validation
{
  const deep = (depth: number, leaf: Parameters<typeof node>[0]): Parameters<typeof node>[0] => depth ? { id: `3:d${depth}`, type: "FRAME", name: `Level ${depth}`, children: [deep(depth - 1, leaf)] } : leaf;
  const res = audit(g4([{ id: "3:1", type: "FRAME", name: "Items", children: [deep(8, { id: "3:2", type: "TEXT", name: "Main Text", text: "No items added yet.", autoResize: "height" })] }]), { platform: "web" });
  check("'No items added yet.' 8 levels down (with a non-breaking space) → empty: designed", res.screenStates.empty === "designed" && !res.questions.some((q) => /No empty state/.test(q)));
  const neg = audit(g4([{ id: "3:3", type: "FRAME", name: "Items", children: [{ id: "3:4", type: "TEXT", name: "Answer", text: "No, keep editing", autoResize: "height" }] }]), { platform: "web" });
  check("ordinary 'No, …' copy is not an empty state", neg.screenStates.empty === "not-found");
  check("a page with no inputs has no validation state at all", !("validation" in res.screenStates));
  const field = (id: string, variant: string): Parameters<typeof node>[0] => ({ id, type: "INSTANCE", name: "Name Field", mainComponent: { name: variant, setName: "input Field", key: `k-${id}`, setKey: "k-field", remote: true }, box: { w: 300, h: 48 } });
  const dialog = audit(g4([{ id: "3:5", type: "FRAME", name: "Popup", children: [field("3:6", "Status=Default")] }], "Popup"), { platform: "web" });
  check("a dialog's empty state is not-applicable and not asked", dialog.screenStates.empty === "not-applicable" && !dialog.questions.some((q) => /No empty state/.test(q)));
  check("a dialog with an input asks about validation", dialog.screenStates.validation === "not-found" && dialog.questions.some((q) => /validation state/.test(q)));
  check("a dialog's loading question is about its action, not data", dialog.questions.some((q) => /No loading state.*action runs/.test(q)));
  const withError = audit(g4([{ id: "3:7", type: "FRAME", name: "Popup", children: [field("3:8", "Status=Default"), field("3:9", "Status=Error")] }], "Popup"), { platform: "web" });
  check("an input drawn in its Error variant → validation: designed", withError.screenStates.validation === "designed");
  const md4 = toMarkdown(dialog);
  check("markdown says not-applicable in words", /- empty: not applicable/.test(md4) && /- validation: \*\*not in this frame — ask\*\*/.test(md4));
}

// ---- heavy assets from <Screen>.assets.json; prototype links
{
  const assets: ScreenAssetsDoc = {
    heavy: [{ file: "assets/Illustration.svg", bytes: 2465864, paths: 1523 }, { file: "assets/Hidden_Art.svg", bytes: 900000, paths: 800 }],
    files: [{ file: "assets/Illustration.svg", node: "4:3" }, { file: "assets/Hidden_Art.svg", node: "4:4" }],
  };
  const click = (destination: string, navigation: string) => [{ trigger: "on_click", actions: [{ type: "node", destinationId: "9:1", destination, navigation }] }];
  const res = audit({ ...g4([{ id: "4:1", type: "FRAME", name: "Items", children: [
    { id: "4:3", type: "FRAME", name: "Art", asset: "assets/Illustration.svg" },
    { id: "4:4", type: "FRAME", name: "Old Art", hidden: true, asset: "assets/Hidden_Art.svg" },
    { id: "4:5", type: "INSTANCE", name: "Row", reactions: click("Item Details", "navigate") },
    { id: "4:6", type: "INSTANCE", name: "Row", reactions: click("Item Details", "navigate") },
    { id: "4:7", type: "INSTANCE", name: "Add Button", reactions: click("Add Item", "overlay") },
    { id: "4:8", type: "INSTANCE", name: "Menu Item", reactions: [{ trigger: "on_hover", actions: [{ type: "node", destinationId: "9:2", destination: "state=hover", navigation: "change_to" }] }] },
  ] }]), assets }, { platform: "web" });
  const heavy = codes(res, "heavy-asset");
  check("a heavy asset in <Screen>.assets.json is an info finding on its node", heavy.length === 1 && heavy[0]?.nodeId === "4:3" && heavy[0]?.severity === "info" && heavy[0]?.bytes === 2465864 && /2\.35 MB \/ 1523 <path>/.test(heavy[0]?.message ?? ""));
  check("a hidden layer's heavy asset is not reported", !heavy.some((f) => f.file === "assets/Hidden_Art.svg"));
  const nav = codes(res, "prototype-navigation");
  check("prototype links: one info per destination, counted", nav.length === 2 && nav.some((f) => f.destination === "Item Details" && f.sources === 2) && nav.some((f) => f.destination === "Add Item" && f.navigation === "overlay"));
  check("a hover variant swap (change_to) is not a link", !nav.some((f) => f.destination === "state=hover"));
}

// ---- asset-leaf spacing is the inset baked into the file; a raster in an SVG shell
{
  const pad = (v: number): { display: "flex"; padding: number[]; gap: number } => ({ display: "flex", padding: [v, v, v, v], gap: 5 });
  const res = audit(g4([{ id: "5:1", type: "FRAME", name: "Items", layout: { display: "flex", padding: [13, 13, 13, 13] }, children: [
    { id: "5:2", type: "VECTOR", name: "mark", asset: "assets/mark.svg", layout: pad(3.33) },
    { id: "5:3", type: "VECTOR", name: "mark two", geometry: { fills: ["M0 0"] }, layout: pad(1.25) },
    { id: "5:4", type: "VECTOR", name: "mark three", assetSkipped: "hidden", layout: pad(0.09375) },
    { id: "5:5", type: "VECTOR", name: "mark four", assetSkipped: true, layout: pad(5.0001) },
  ] }]), { platform: "web" });
  const og = codes(res, "off-grid-spacing");
  check("off-grid inferred padding/gap on asset leaves (asset, geometry, assetSkipped true and \"hidden\") is not reported", !og.some((f) => ["5:2", "5:3", "5:4", "5:5"].includes(String(f.nodeId))));
  check("…while a real frame's off-grid padding still is", og.some((f) => f.nodeId === "5:1" && /paddingTop=13/.test(f.message)));
  const tally = (r: typeof res) => JSON.stringify(r.tokenBinding.spacing);
  const plain = audit(g4([{ id: "5:1", type: "FRAME", name: "Items", layout: { display: "flex", padding: [13, 13, 13, 13] }, children: [] }]), { platform: "web" });
  check("…and the spacing tally counts only the real frame (the asset leaves add nothing)", tally(res) === tally(plain));

  // a wrap's track gap is bound through counterAxisSpacing whichever key carries it (rowGap on a row, columnGap
  // on a column); a grid's gaps through gridRowGap/gridColumnGap
  const wrapCol = { display: "flex" as const, flexDirection: "column" as const, flexWrap: "wrap" as const, columnGap: 10 };
  const gaps = audit(g4([{ id: "6:1", type: "FRAME", name: "Items", children: [
    { id: "6:2", type: "FRAME", name: "column wrap bound", layout: wrapCol, tokens: { counterAxisSpacing: "Space 10" } },
    { id: "6:3", type: "FRAME", name: "column wrap unbound", layout: wrapCol },
    { id: "6:4", type: "FRAME", name: "row wrap bound", layout: { display: "flex", flexWrap: "wrap", rowGap: 10 }, tokens: { counterAxisSpacing: "Space 10" } },
    { id: "6:5", type: "FRAME", name: "grid bound", layout: { display: "grid", rowGap: 10, columnGap: 10 }, tokens: { gridRowGap: "Space 10", gridColumnGap: "Space 10" } },
    { id: "6:6", type: "FRAME", name: "grid bound to the wrong field", layout: { display: "grid", rowGap: 10 }, tokens: { counterAxisSpacing: "Space 10" } },
  ] }]), { platform: "web" });
  const gapOg = codes(gaps, "off-grid-spacing");
  check("[wrap column] a columnGap bound through counterAxisSpacing is bound (no off-grid finding); unbound it is reported",
    !gapOg.some((f) => f.nodeId === "6:2") && gapOg.some((f) => f.nodeId === "6:3" && /columnGap=10/.test(f.message)));
  check("[wrap row] a rowGap bound through counterAxisSpacing is bound", !gapOg.some((f) => f.nodeId === "6:4"));
  check("[grid] rowGap/columnGap bound through gridRowGap/gridColumnGap are bound; counterAxisSpacing does not bind a grid's rowGap",
    !gapOg.some((f) => f.nodeId === "6:5") && gapOg.some((f) => f.nodeId === "6:6" && /rowGap=10/.test(f.message)));

  check("the .assets.json guard accepts heavy[].embeddedRaster and extra files[] fields, and rejects a non-number embeddedRaster",
    isScreenAssetsDoc({ heavy: [{ file: "assets/a.svg", bytes: 9, paths: 2, embeddedRaster: 1 }], files: [{ file: "assets/a.svg", node: "1:1", owner: "x", reuseKey: "k" }] })
    && isScreenAssetsDoc({ heavy: [{ file: "assets/a.svg", bytes: 9 }] })
    && !isScreenAssetsDoc({ heavy: [{ file: "assets/a.svg", bytes: 9, embeddedRaster: "1" }] }));
  const mk = (h: { file: string; bytes: number; paths?: number; embeddedRaster?: number }) => audit({ ...g4([{ id: "5:6", type: "FRAME", name: "Avatar", asset: h.file }]), assets: { heavy: [h], files: [{ file: h.file, node: "5:6" }] } }, { platform: "web" });
  const raster = codes(mk({ file: "assets/avatar-raster.svg", bytes: 1980000, paths: 2, embeddedRaster: 1 }), "heavy-asset");
  check("a heavy row with embeddedRaster uses the raster wording, not 'too heavy to inline'",
    raster.length === 1 && /1\.89 MB — a raster image embedded in an SVG shell; use it as an image/.test(raster[0]?.message ?? "") && /PNG\/JPG export/.test(raster[0]?.message ?? "") && !/<path>|too heavy/.test(raster[0]?.message ?? "") && raster[0]?.embeddedRaster === 1);
  const paths = codes(mk({ file: "assets/big.svg", bytes: 2465864, paths: 1523 }), "heavy-asset");
  // the pull's rule — an <image> in an illustration of 2000 paths is still "too many paths", not a shell.
  // the audit reads the path count too, not embeddedRaster alone (which would give the raster wording).
  const busy = codes(mk({ file: "assets/illustration.svg", bytes: 2400000, paths: 2000, embeddedRaster: 1 }), "heavy-asset");
  check("embeddedRaster with 2000 paths keeps the paths wording (the bridge's raster-shell rule: under 50 paths)",
    busy.length === 1 && /2\.29 MB \/ 2000 <path> elements — too heavy to inline/.test(busy[0]?.message ?? "") && !/SVG shell/.test(busy[0]?.message ?? "") && busy[0]?.embeddedRaster === 1);
  check("without embeddedRaster the paths wording stays (default)", paths.length === 1 && /2\.35 MB \/ 1523 <path> elements — too heavy to inline/.test(paths[0]?.message ?? "") && paths[0]?.embeddedRaster === undefined);
}

// ---- state coverage reads every catalog, and says so when it cannot run
{
  const button = (key: string): Parameters<typeof node>[0] => ({ id: `5:${key}`, type: "INSTANCE", name: "Button", mainComponent: { name: "Type=Primary, Status=Default", setName: "Button", key: `v-${key}`, setKey: key, remote: true }, box: { w: 120, h: 40 } });
  const buttonSet = (key: string): CatalogComponent => ({ name: "Button", id: "1:10", type: "COMPONENT_SET", key, props: {
    Type: { key: "Type", type: "VARIANT", options: ["Primary", "Secondary"] },
    Status: { key: "Status", type: "VARIANT", options: ["Default", "Hover", "Disabled"] },
    "Show Text": { key: "Show Text#2007:0", type: "BOOLEAN", default: true },
  } });
  const cat = (components: CatalogComponent[]): ComponentsCatalog => ({ components });
  const screen5 = g4([{ id: "5:1", type: "FRAME", name: "Items", children: [button("k-set"), { id: "5:9", type: "INSTANCE", name: "icons/line/magnifier-search", component: "icons/line/magnifier-search", asset: "assets/magnifier-search.svg", mainComponent: { name: "icons/line/magnifier-search", id: "18:31", key: "k-icon", remote: true } }] }]);
  const dsOnly = audit(screen5, { platform: "web", designSystem: { components: cat([buttonSet("k-set")]) } });
  const b = codes(dsOnly, "missing-component-states")[0];
  check("--design-system alone checks states (it is not skipped with no finding)", !!b && b.severity === "warning" && JSON.stringify(b.missing) === JSON.stringify(["pressed", "focus"]));
  check("the row says which catalog and how it matched", dsOnly.components.some((c) => c.name === "Button" && c.known && c.matchedBy === "key" && c.catalog === "the design system"));
  check("an icon instance (exported as an asset) is not a control to check", !dsOnly.components.some((c) => /search/.test(c.name)) && !codes(dsOnly, "component-states-unchecked").length);
  const none = audit(screen5, { platform: "web" });
  const u = codes(none, "component-states-unchecked")[0];
  check("no catalog → a warning that states could not be checked, plus a question", !!u && u.severity === "warning" && JSON.stringify(u.controls) === JSON.stringify(["Button"]) && none.questions.some((q) => /could not be checked/.test(q)));
  // A library export's FULL definitions, found under libraries/: matched by name (the screen's copy is re-keyed); a warning, not "sampled".
  const lib = audit(screen5, { platform: "web", designSystem: { components: cat([]) }, designSystemDir: "design/export/design-system", libraries: [{ rel: "design/export/libraries/shared-kit-ab12cd34", name: "Shared Kit", collectionKeys: ["c-1", "c-2"], components: cat([buttonSet("k-lib")]) }] });
  check("a --as-library export's components.json feeds the state check (by name, a warning — full definitions)", lib.components.some((c) => c.name === "Button" && c.catalog === "design/export/libraries/shared-kit-ab12cd34" && c.matchedBy === "name" && c.sampled === false) && codes(lib, "missing-component-states")[0]?.severity === "warning");
  check("the report names the library export and the command to check against it", lib.crossFile?.notChecked.some((n) => /libraries\/shared-kit-ab12cd34 \('Shared Kit'\).*--design-system design\/export\/libraries\/shared-kit-ab12cd34/.test(n)) === true);
  const self = audit(screen5, { platform: "web", designSystem: { components: cat([buttonSet("k-lib")]) }, designSystemDir: "design/export/libraries/shared-kit-ab12cd34", libraries: [{ rel: "design/export/libraries/shared-kit-ab12cd34", name: "Shared Kit", collectionKeys: [], components: cat([buttonSet("k-lib")]) }] });
  check("no hint when the audit already runs against that library", !self.crossFile?.notChecked.some((n) => /library export/.test(n)));
  // components.library.json: one sampled row per variant in use, values under `observed` → info, present from what was seen
  const sampledRow = (variant: string, status: string): CatalogComponent => ({ name: "Button", key: `v-${status}`, type: "COMPONENT", remote: true, source: "unknown-library", uses: 8, variant, props: { Status: { key: "Status", type: "VARIANT", observed: [status] } }, derivedFrom: "instances" });
  const sampled = audit(screen5, { platform: "web", designSystem: { componentsLibrary: cat([sampledRow("Type=Primary, Status=Default", "Default"), sampledRow("Type=Primary, Status=Hover", "Hover")]) } });
  const sRow = sampled.components.find((c) => c.name === "Button");
  check("a sampled library catalog: every row of the set is read, severity info", !!sRow && sRow.sampled === true && sRow.present.includes("hover") && codes(sampled, "missing-component-states")[0]?.severity === "info");
}

// ---- the spacing step comes from the REAL tokens.json shape, and a given --grid is checked too
{
  const space = (name: string, v: number) => ({ name, type: "FLOAT" as const, collection: "Spacing", tier: "primitive" as const, values: { "Mode 1": v }, scopes: ["WIDTH_HEIGHT", "GAP"], key: `s-${v}` });
  const tokens: TokensDoc = { collections: [{ name: "Spacing", modes: ["Mode 1"], default: "Mode 1", theming: false, key: "c-1" }], variables: [
    space("Space 1", 4), space("Space 2", 8), space("Space 3", 16), space("Space 4", 24), space("Space 5", 32), space("Space 6", 40), space("Space 7", 48),
    { name: "Cards Padding", type: "FLOAT", collection: "Semantic", tier: "semantic", values: { Dark: { aliasOf: "Space 4" } }, scopes: ["WIDTH_HEIGHT", "GAP"] },
    { name: "Radius 1", type: "FLOAT", collection: "Border Radius", tier: "primitive", values: { "Mode 1": 6 }, scopes: ["CORNER_RADIUS"] },
  ] };
  const s6 = g4([{ id: "6:1", type: "FRAME", name: "Items" }]);
  const given8 = audit(s6, { platform: "web", grid: 8, designSystem: { tokens } });
  check("--grid 8 on a 4-step spacing scale → gridMismatch 4 (the reader finds the flat variables[], not collections[].variables)", given8.gridMismatch === 4 && /as given; this system's own spacing tokens step by 4px, not 8px/.test(toMarkdown(given8)));
  check("the default 4 on a 4-step scale → no mismatch", audit(s6, { platform: "web", designSystem: { tokens } }).gridMismatch === null);
  const eight: TokensDoc = { variables: [space("S1", 8), space("S2", 16), space("S3", 24)] };
  check("an 8-step scale with the default grid → gridMismatch 8", audit(s6, { platform: "web", designSystem: { tokens: eight } }).gridMismatch === 8);
}

// ---- end to end: the CLI reads a library dir's components.json and finds libraries/ beside the export
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-lib-"));
  const put = (rel: string, doc: unknown): string => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(doc)); return f; };
  const libDir = "design/export/libraries/shared-kit-ab12cd34";
  put("design/export/design-system/tokens.json", { collections: [{ name: "Local", modes: ["Mode 1"], key: "c-local" }], variables: [] });
  put("design/export/design-system/components.local.json", { components: [{ name: "Header", type: "COMPONENT_SET", key: "k-header", props: {} }] });
  put("design/export/libraries/index.json", { libraries: [{ dir: "shared-kit-ab12cd34", libraryName: "Shared Kit", file: "Shared Kit", collectionKeys: ["c-1"], exportedAt: "2026-01-01T00:00:00.000Z", counts: { collections: 1, variables: 0, stylesPaint: 0, stylesText: 0, stylesEffect: 0, stylesGrid: 0, components: 1, hygiene: 0 }, index: "shared-kit-ab12cd34/index.json" }], generatedAt: "2026-01-01T00:00:00.000Z" });
  put(`${libDir}/tokens.json`, { collections: [{ name: "Spacing", modes: ["Mode 1"], key: "c-1" }], variables: [] });
  put(`${libDir}/components.json`, { components: [{ name: "Button", id: "1:10", type: "COMPONENT_SET", key: "k-lib", props: { Status: { key: "Status", type: "VARIANT", options: ["Default", "Hover", "Disabled"] } } }] });
  const screenFile = put("design/export/pages/Main/Items__1_1.json", screenExport([{ id: "1:1", type: "FRAME", name: "Items", children: [{ id: "1:2", type: "INSTANCE", name: "Button", mainComponent: { name: "Status=Default", setName: "Button", key: "v-1", setKey: "k-copy", remote: true }, box: { w: 120, h: 40 } }] }], { screen: "Items" }));
  put("design/export/pages/Main/Items__1_1.vars.json", { collections: [{ name: "Spacing", modes: ["Mode 1"], key: "c-1" }, { name: "Local", modes: ["Mode 1"], key: "c-local" }], variables: [] });
  const runAudit = (ds: string) => parseAs(stdoutOf(auditCli([path.relative(root, screenFile), "--platform", "web", "--design-system", ds, "--json"], { cwd: root })), isAuditReport, "audit --json");
  const viaDs = runAudit("design/export/design-system");
  check("[CLI] with design-system/, the library beside it still defines the Button's states", viaDs.components.some((c) => c.name === "Button" && c.known && c.catalog === libDir));
  check("[CLI] …and the report names it, with its by-key share of the screen's collections", viaDs.crossFile?.notChecked.some((n) => n.includes(`--design-system ${libDir}`) && /binds 1 of its 2 variable collection/.test(n)) === true);
  const viaLib = runAudit(libDir);
  check("[CLI] --design-system <library dir> reads its components.json (not silently none)", viaLib.crossFile?.inputs.components === true && viaLib.components.some((c) => c.name === "Button" && c.catalog === libDir) && !viaLib.crossFile?.notChecked.some((n) => /library export/.test(n)));
  const cc = parseAs(stdoutOf(crossCheckCli([path.relative(root, screenFile), "--design-system", libDir, "--json"], { cwd: root })), isCrossCheckOut, "cross-check --json");
  check("[CLI] cross-check reads a library dir's components.json too", !cc.findings.some((f) => /no components\.local\.json/.test(f.message)) && (cc as { inputs?: { components?: boolean } }).inputs?.components === true);
}

// ---- surfaces versus ink: avatar discs and photo rectangles
{
  const white = [{ type: "solid" as const, color: "#ffffff" }];
  // an ELLIPSE avatar disc and a photo RECTANGLE are exported as assets but ARE surfaces; a VECTOR icon is ink
  const res = audit(g4([{ id: "7:1", type: "FRAME", name: "Items", fills: [{ type: "solid", color: "#ffffff" }], box: { w: 600, h: 400, x: 0, y: 0 }, children: [
    { id: "7:2", type: "FRAME", name: "Avatar", box: { w: 40, h: 40, x: 10, y: 10 }, children: [
      { id: "7:3", type: "ELLIPSE", name: "Disc", asset: "assets/Disc.svg", fills: [{ type: "solid", color: "#1d4ed8" }], box: { w: 40, h: 40, x: 10, y: 10 } },
      { id: "7:4", type: "TEXT", name: "Initials", text: "AB", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 20, h: 16, x: 20, y: 22 } },
    ] },
    { id: "7:5", type: "FRAME", name: "Hero", box: { w: 300, h: 200, x: 100, y: 10 }, children: [
      { id: "7:6", type: "RECTANGLE", name: "Photo", asset: "assets/Photo.png", fills: [{ type: "image", scaleMode: "fill" }], box: { w: 300, h: 200, x: 100, y: 10 } },
      { id: "7:7", type: "TEXT", name: "Caption", text: "Summer sale", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 100, h: 16, x: 120, y: 150 } },
    ] },
    { id: "7:11", type: "FRAME", name: "Banner", box: { w: 200, h: 100, x: 100, y: 250 }, children: [
      { id: "7:12", type: "FRAME", name: "Banner Image", asset: "assets/Banner_Image.png", fills: [{ type: "image", scaleMode: "fill" }], box: { w: 200, h: 100, x: 100, y: 250 } },
      { id: "7:13", type: "TEXT", name: "Banner Title", text: "Welcome", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 80, h: 16, x: 110, y: 300 } },
    ] },
    { id: "7:8", type: "FRAME", name: "Badge", fills: [{ type: "solid", color: "#1f2937" }], box: { w: 40, h: 40, x: 450, y: 10 }, children: [
      { id: "7:9", type: "VECTOR", name: "Star Icon", asset: "assets/Star.svg", fills: white, box: { w: 40, h: 40, x: 450, y: 10 } },
      { id: "7:10", type: "TEXT", name: "Count", text: "3", autoResize: "width_and_height", fills: white, font: { color: "#ffffff", size: 14 }, box: { w: 10, h: 16, x: 465, y: 22 } },
    ] },
  ] }]), { platform: "web" });
  check("white initials on a blue ELLIPSE asset disc are not 1:1", !onNode(res, "low-contrast", "7:4"));
  check("a caption on a photo RECTANGLE asset → manual check, not 1:1", onNode(res, "contrast-manual", "7:7") && !onNode(res, "low-contrast", "7:7"));
  check("a VECTOR icon's ink is still not a backdrop", !onNode(res, "low-contrast", "7:10"));
  check("an image-filled FRAME asset leaf is a surface (manual check), not ink", onNode(res, "contrast-manual", "7:13") && !onNode(res, "low-contrast", "7:13"));
}
{
  // key matches (sampled included) beat name matches; an unrelated library is not name-matched; same-name rows read together
  const btn: Parameters<typeof node>[0] = { id: "8:2", type: "INSTANCE", name: "Button", mainComponent: { name: "Status=Default", setName: "Button", key: "v-default", setKey: "set-remote", remote: true }, box: { w: 120, h: 40 } };
  const sampledRow = (status: string): CatalogComponent => ({ name: "Button", key: status === "Default" ? "v-default" : `v-${status}`, type: "COMPONENT", remote: true, source: "unknown-library", uses: 3, variant: `Status=${status}`, props: { Status: { key: "Status", type: "VARIANT", observed: [status] } }, derivedFrom: "instances" });
  const unrelated: CatalogComponent = { name: "Button", id: "1:1", type: "COMPONENT_SET", key: "k-other", props: { Size: { key: "Size", type: "VARIANT", options: ["Small", "Large"] } } };
  const vars: TokensDoc = { collections: [{ name: "Brand", modes: ["Mode 1"], theming: false, key: "c-brand" }], variables: [] };
  const input: AuditInput = { doc: screenExport([{ id: "8:1", type: "FRAME", name: "Items", children: [btn] }], { screen: "Items" }), label: "Items", vars };
  const res = audit(input, { platform: "web", designSystem: { componentsLibrary: { components: ["Default", "Hover", "Pressed", "Focus", "Disabled"].map(sampledRow) } },
    libraries: [{ rel: "design/export/libraries/other-kit-00000000", name: "Other Kit", collectionKeys: ["c-other"], components: { components: [unrelated] } }] });
  const row = res.components.find((c) => c.name === "Button");
  const noSample = audit(input, { platform: "web", libraries: [{ rel: "design/export/libraries/other-kit-00000000", name: "Other Kit", collectionKeys: ["c-other"], components: { components: [unrelated] } }] });
  check("a library sharing no variable collection with the screen is not name-matched", codes(noSample, "component-states-unchecked").length === 1 && !codes(noSample, "missing-component-states").length);
  const related = audit(input, { platform: "web", libraries: [{ rel: "design/export/libraries/brand-kit-22222222", name: "Brand Kit", collectionKeys: ["c-brand"], components: { components: [unrelated] } }] });
  check("…one that does share a collection is", related.components.some((c) => c.name === "Button" && c.matchedBy === "name" && c.catalog === "design/export/libraries/brand-kit-22222222"));
  const defined: CatalogComponent = { name: "Button", id: "1:2", type: "COMPONENT_SET", key: "k-brand", props: { Status: { key: "Status", type: "VARIANT", options: ["Default", "Hover", "Disabled"] } } };
  const both = audit(input, { platform: "web", designSystem: { componentsLibrary: { components: ["Default", "Pressed"].map(sampledRow) } },
    libraries: [{ rel: "design/export/libraries/brand-kit-22222222", name: "Brand Kit", collectionKeys: ["c-brand"], components: { components: [defined] } }] });
  const bothRow = both.components.find((c) => c.name === "Button");
  check("a related library's definition gives the list, states seen in use are added: only focus missing, a warning", !!bothRow && bothRow.sampled === false && JSON.stringify(bothRow.missing) === JSON.stringify(["focus"]) && codes(both, "missing-component-states")[0]?.severity === "warning");
  const unknownLib = audit(input, { platform: "web", designSystem: { componentsLibrary: { components: ["Default"].map(sampledRow) } },
    libraries: [{ rel: "design/export/libraries/old-kit-33333333", name: "Old Kit", collectionKeys: [], components: { components: [unrelated] } }] });
  check("a library related only because its keys are unknown does not outrank a sampled key match", unknownLib.components.find((c) => c.name === "Button")?.catalog === "components.library.json" && codes(unknownLib, "missing-component-states")[0]?.severity === "info");
  check("a sampled KEY match wins over a same-named row in an unrelated library", !!row && row.matchedBy === "key" && row.catalog === "components.library.json" && row.missing.length === 0);
  const toggleUse: Parameters<typeof node>[0] = { id: "8:4", type: "INSTANCE", name: "Toggle", mainComponent: { name: "Status=Checked", setName: "Toggle", key: "v-t", setKey: "set-copy", remote: true }, box: { w: 40, h: 24 } };
  const toggleLib = { components: [
    { name: "Toggle", id: "2:1", type: "COMPONENT" as const, key: "k-bare" },
    { name: "Toggle", id: "2:2", type: "COMPONENT_SET" as const, key: "k-set-a", props: { Status: { key: "Status", type: "VARIANT" as const, options: ["Checked", "Unchecked", "Disabled"] } } },
  ] };
  const t = audit(g4([{ id: "8:3", type: "FRAME", name: "Items", children: [toggleUse] }]), { platform: "web", libraries: [{ rel: "design/export/libraries/kit-copy-11111111", name: "Kit Copy", collectionKeys: [], components: toggleLib }] });
  check("a bare COMPONENT sharing the name does not hide the set's states (the toggle keeps its selected/disabled)", !codes(t, "missing-component-states").length && t.components.some((c) => c.name === "Toggle" && c.present.includes("selected") && c.present.includes("disabled")));
}
{
  const inst = (id: string, name: string, extra: Partial<IrNode> = {}): Parameters<typeof node>[0] => ({ id, type: "INSTANCE", name, mainComponent: { name: "Status=Default", setName: name, key: `v-${id}`, setKey: `s-${id}`, remote: true }, box: { w: 200, h: 40 }, ...extra });
  const list = audit(g4([{ id: "9:1", type: "FRAME", name: "Items", children: [inst("9:2", "search bar"), inst("9:3", "filter button")] }]), { platform: "web" });
  check("a list page whose only input is a search bar is not asked about validation", !("validation" in list.screenStates));
  const iconBtn = audit(g4([{ id: "9:4", type: "FRAME", name: "Items", children: [inst("9:5", "Icon Button", { asset: "assets/Icon_Button.svg" })] }]), { platform: "web" });
  check("an Icon Button exported as an asset is still a control (row + unchecked warning)", iconBtn.components.some((c) => c.name === "Icon Button") && codes(iconBtn, "component-states-unchecked").length === 1);
  const skipped = audit(g4([{ id: "9:10", type: "FRAME", name: "Items", children: [inst("9:11", "icons/line/magnifier-search", { assetSkipped: true })] }]), { platform: "web" });
  check("an icon whose asset was skipped (--no-assets) is still an icon, not an input", !skipped.components.length && !("validation" in skipped.screenStates));
  const sheet = audit(g4([{ id: "9:6", type: "FRAME", name: "Time Sheet" }], "Time Sheet"), { platform: "web" });
  check("a page named '… Sheet' is not a dialog", sheet.screenStates.empty === "not-found");
  const two = audit(g4([{ id: "9:7", type: "FRAME", name: "Items", children: [
    { id: "9:8", type: "INSTANCE", name: "Row", reactions: [{ trigger: "on_click", actions: [{ type: "node", destinationId: "20:1", destination: "Details", navigation: "navigate" }] }] },
    { id: "9:9", type: "INSTANCE", name: "Row", reactions: [{ trigger: "on_click", actions: [{ type: "node", destinationId: "30:1", destination: "Details", navigation: "navigate" }] }] },
  ] }]), { platform: "web" });
  check("two different frames that share a name are two destinations, told apart by id", codes(two, "prototype-navigation").length === 2 && codes(two, "prototype-navigation").some((f) => f.destinationId === "30:1" && /\(30:1\)/.test(f.message)));
}

// ================================================================ audit skill + severity model
console.log("audit skill + severity model:");
const repoRoot = path.join(import.meta.dirname, "..");
const readRepo = (rel: string): string => fs.readFileSync(path.join(repoRoot, rel), "utf8");
{
  // Doc-guard: the SKILL's blocker list IS the code's, and no emit site can raise any other code as a blocker.
  const skill = readRepo("claude-plugin/skills/audit-design/SKILL.md");
  const line = /Blocker codes: ([^\n]*)/.exec(skill)?.[1] ?? "";
  const listed = [...line.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]).sort();
  check("[doc-guard] SKILL.md's 'Blocker codes:' list equals BLOCKER_CODES", JSON.stringify(listed) === JSON.stringify([...BLOCKER_CODES].sort()));
  const emitted = new Set<string>();
  for (const f of ["design-to-code/audit.ts", "design-to-code/cross-check-core.ts"]) {
    for (const m of readRepo(f).matchAll(/"blocker"(?:\s*:\s*"(?:warning|info)")?,\s*"([a-z]+(?:-[a-z]+)+)"/g)) if (m[1]) emitted.add(m[1]);
  }
  check("[doc-guard] every code emitted as \"blocker\" in audit.ts/cross-check-core.ts is in BLOCKER_CODES (and the scan found some)",
    emitted.size >= 3 && [...emitted].every((c) => (BLOCKER_CODES as readonly string[]).includes(c)));
  check("[doc-guard] the scan also sees the conditional token-name-collision emit", emitted.has("token-name-collision"));
}
{
  // cross-file warnings carry a confirm question, and the audit asks it with the others.
  const doc = screenExport([{ id: "1:1", type: "FRAME", name: "Items", children: [{ id: "1:2", type: "INSTANCE", name: "Widget", mainComponent: { name: "Widget", key: "k-w-v", setKey: "k-w", setName: "Widget" } }] }], { screen: "Items" });
  const res = audit({ doc, label: "Items" }, { platform: "web", designSystem: { components: { components: [{ name: "Other", type: "COMPONENT_SET", key: "k-o" }] } } });
  const f = res.findings.find((x) => x.code === "catalog-covers-nothing");
  check("catalog-covers-nothing reaches the audit as a warning, and its confirm question is asked", f?.severity === "warning" && res.questions.some((q) => /^Confirm \(catalog-covers-nothing\): /.test(q)));
  check("…so the gate has no blocker for it", res.summary.blockers === 0);
}
{
  // overrides re-render BOTH files; the gate reads the same severity as the .md.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "audit-overrides-"));
  const screenFile = path.join(cwd, "design", "export", "pages", "Main", "Login__1_1.json");
  fs.mkdirSync(path.dirname(screenFile), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, "fixtures/audit/flawed-login.json"), screenFile);
  const ovFile = path.join(cwd, "design", "audit", "Login__1_1.overrides.json");
  fs.mkdirSync(path.dirname(ovFile), { recursive: true });
  const run = (args: string[] = []) => auditCli([path.relative(cwd, screenFile), "--platform", "ios", ...args], { cwd });
  const before = run();
  const blockersOf = (a: ScreenAudit): readonly string[] => (a.status === "read" ? a.blockers : []);
  const gate = (): ScreenAudit => screenAudit(cwd, { nodeId: "1:1", screenFile, screenName: "Login" });
  const beforeGate = blockersOf(gate());
  fs.writeFileSync(ovFile, JSON.stringify({ overrides: [
    { code: "missing-font", nodeId: "1:11", severity: "warning", reason: "the font files are licensed and in the repo", decidedBy: "user", decidedAt: "2026-09-30T00:00:00Z" },
    { code: "export-truncated", severity: "info", reason: "stale decision" },
  ] }));
  const after = run();
  const json = parseAs(fs.readFileSync(path.join(cwd, "design", "audit", "Login__1_1.json"), "utf8"), isAuditReport, "audit report");
  const md = fs.readFileSync(path.join(cwd, "design", "audit", "Login__1_1.md"), "utf8");
  const font = json.findings.find((f) => f.code === "missing-font");
  check("before: missing-font is a blocker the gate sees", before.status === 0 && beforeGate.includes("missing-font@1:11"));
  check("an override downgrades it in the .json (summary + finding, with from/reason/decidedBy)",
    after.status === 0 && json.summary.blockers === 0 && font?.severity === "warning" && font.overridden?.from === "blocker" && font.overridden.decidedBy === "user");
  check("…and in the .md, marked with the old severity and the reason", /`missing-font` .*\*\(was blocker: the font files are licensed and in the repo\)\*/.test(md) && /\*\*0 blocker\(s\)\*\*/.test(md));
  check("the gate reads the same decision: no blockers left", (() => { const g = gate(); return g.status === "read" && g.blockers.length === 0; })());
  check("an override that matches nothing is reported (JSON, .md, stderr), not dropped",
    json.overridesUnmatched?.length === 1 && json.overridesUnmatched[0]?.code === "export-truncated" && /matched no finding/.test(md) && /override for export-truncated NOT applied: matched no finding/.test(after.stderr));
  fs.writeFileSync(ovFile, JSON.stringify({ overrides: [{ code: "missing-font", severity: "warning", reason: "" }] }));
  const bad = run();
  check("an override with no reason is refused (exit 2, one line) — a silent non-decision would re-open the blocker", bad.status === 2 && /audit overrides: .* is not an audit overrides file/.test(bad.stderr));
}
{
  // a same-page frame whose copy reads like the missing state is named; orphan screenshots are listed.
  const layers = [
    { id: "5:1", name: "Items", page: "Main", pageId: "0:1", file: "pages/Main/Items__5_1.json", title: "Items", texts: ["Items", "Add item"] },
    { id: "5:2", name: "Items", page: "Main", pageId: "0:1", file: "pages/Main/Items__5_2.json", title: "Items", texts: ["Items", "No items added yet.", "Add item"] },
    { id: "6:1", name: "Settings", page: "Other", pageId: "0:2", file: "pages/Other/Settings__6_1.json", texts: ["Something went wrong"] },
    { id: "5:3", name: "Projects", page: "Main", pageId: "0:1", file: "pages/Main/Projects__5_3.json", title: "Projects", texts: ["Projects", "No projects yet."] },
  ];
  const res = audit(g4([{ id: "5:1", type: "FRAME", name: "Items" }]), { platform: "web", neighbours: { layers, unexportedShots: ["7:1", "7:2"] } });
  const sib = res.findings.find((f) => f.code === "state-in-sibling");
  check("a same-page frame reading 'No items added yet.' is named as the likely empty state", sib?.state === "empty" && sib.candidates?.[0]?.id === "5:2" && res.questions.some((q) => /No empty state in this frame — is 'Items' \(5:2: "No items added yet\."\)/.test(q)));
  check("an unrelated frame on the same page ('No projects yet.') is not offered as THIS screen's empty state", !(sib?.candidates || []).some((c) => c.id === "5:3"));
  check("a frame on ANOTHER page is not a candidate (its 'Something went wrong' is someone else's error)", !res.findings.some((f) => f.code === "state-in-sibling" && f.state === "error"));
  check("the state itself stays not-found — a text match is a lead, not proof", res.screenStates.empty === "not-found");
  check("frames screenshotted but never exported are listed", res.findings.some((f) => f.code === "unexported-frames" && JSON.stringify(f.ids) === JSON.stringify(["7:1", "7:2"])));
  // End to end: the CLI reads pages/index.json and assets/ beside the screen.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-neighbours-"));
  const put = (rel: string, body: string | object): void => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof body === "string" ? body : JSON.stringify(body)); };
  // The index's texts are only the first few strings (on real screens: the sidebar); the empty-state
  // sentence is found in the sibling's own export, deep in its tree.
  put("design/export/pages/index.json", { pageDirs: [{ dir: "Main", index: "pages/Main/index.json" }], layers: layers.map((l) => ({ ...l, texts: ["Dashboard", "Items", "Settings"] })) });
  const nest = (depth: number, leaf: Parameters<typeof node>[0]): Parameters<typeof node>[0] => depth ? { id: `5:n${depth}`, type: "FRAME", name: `Level ${depth}`, children: [nest(depth - 1, leaf)] } : leaf;
  put("design/export/pages/Main/Items__5_2.json", screenExport([{ id: "5:2", type: "FRAME", name: "Items", children: [nest(7, { id: "5:26", type: "TEXT", name: "Main Text", text: "No items added yet." })] }], { screen: "Items" }));
  put("design/export/pages/Main/Items__5_1.json", screenExport([{ id: "5:1", type: "FRAME", name: "Items" }], { screen: "Items" }));
  put("design/export/assets/5_1_ref.png", "png"); put("design/export/assets/7_1_ref.png", "png"); put("design/export/assets/7_2_shot@0.25x.png", "png");
  // a screenshot of a layer inside an instance (an I… id) is a part of a component, not a frame left unexported
  put("design/export/assets/I7_3_40_1_ref.png", "png");
  const out = parseAs(stdoutOf(auditCli(["design/export/pages/Main/Items__5_1.json", "--platform", "web", "--json"], { cwd: root })), isAuditReport, "audit --json");
  check("[CLI] the sibling sweep and orphan screenshots come from disk (the audited frame's own ref is not an orphan, nor is an instance sublayer's)",
    out.findings.some((f) => f.code === "state-in-sibling" && f.candidates?.[0]?.id === "5:2") && JSON.stringify(out.findings.find((f) => f.code === "unexported-frames")?.ids) === JSON.stringify(["7:1", "7:2"]));
}
{
  // Doc-guards: the skill still forks, is disk-only by default, calls Figma only in paragraphs about `live`, and reports its commands.
  const skill = readRepo("claude-plugin/skills/audit-design/SKILL.md");
  check("audit-design keeps context: fork and takes a `--live` flag", /\ncontext: fork\n/.test(skill) && /argument-hint: .*\[--live\]/.test(skill));
  check("the disk-only rule is stated, keyed on the flag (not a word a screen name can contain)", /\*\*Disk-only unless told otherwise\.\*\*/.test(skill) && /ends with the flag `--live`/.test(skill) && !/contains the word `live`/.test(skill));
  // Any `dtwin <command>` or `figma_*` named in a paragraph — except the one sentence saying what --as-library WRITES.
  const callParas = skill.split(/\n\s*\n/).filter((p) => /`dtwin (?!pull --as-library)[a-z-]+|`figma_[a-z_]+`/.test(p));
  check("every paragraph that names a Figma-reaching call is about `--live` (or is printed output)", callParas.length > 0 && callParas.every((p) => /`--live`|\*\*Live only\*\*|prints/.test(p))); // not "the live run" — the FLAG
  check("the hand-back lists every command run", /list \*\*every command you ran\*\*/.test(skill));
  check("the skill says to record severity changes in the overrides file, not the .md", /Never change a severity by editing the `\.md`/.test(skill) && /\.overrides\.json/.test(skill));
}
{
  // every CLI remediation hint in finding text names its MCP twin, or says it has none.
  const lines = ["design-to-code/cross-check.ts", "design-to-code/cross-check-core.ts", "design-to-code/drift-lint.ts"].flatMap((f) => readRepo(f).split("\n")).filter((l) => !/^\s*\/\//.test(l));
  const asLib = lines.filter((l) => /dtwin pull --as-library/.test(l));
  const listLib = lines.filter((l) => /dtwin list libraries/.test(l));
  check("every `dtwin pull --as-library` hint says it is CLI only", asLib.length >= 2 && asLib.every((l) => /CLI only/.test(l)));
  check("every `dtwin list libraries` hint names figma_list_libraries", listLib.length >= 1 && listLib.every((l) => /figma_list_libraries/.test(l)));
}

// ---- override reaches the cross-file section
{
  // an override reaches the cross-file section too — .md, crossFile.findings and crossFile.summary agree.
  const vars: TokensDoc = { collections: [{ name: "Spacing", modes: ["Desktop"], default: "Desktop", theming: false, key: "screen-space" }],
    variables: [{ name: "(Space 3)", collection: "Spacing", tier: "primitive", key: "screen-k2", type: "FLOAT", values: { Desktop: 12 } }] };
  const dsTokens: TokensDoc = { collections: [{ name: "Spacing", modes: ["Mode 1"], default: "Mode 1", theming: false, key: "ds-space" }],
    variables: [{ name: "Space 3", collection: "Spacing", tier: "primitive", key: "ds-k2", type: "FLOAT", values: { "Mode 1": 16 } }] };
  const input: AuditInput = { doc: screenExport([{ id: "10:1", type: "FRAME", name: "Items", children: [{ id: "10:2", type: "FRAME", name: "Row", tokens: { itemSpacing: "(Space 3)" } }] }], { screen: "Items" }), label: "Items", vars };
  const base = audit(input, { platform: "web", designSystem: { tokens: dsTokens }, variables: vars });
  check("setup: a used name clash is a blocker in both places", base.summary.blockers === 1 && base.crossFile?.summary.blockers === 1);
  const decided = audit(input, { platform: "web", designSystem: { tokens: dsTokens }, variables: vars,
    overrides: [{ code: "token-name-collision", token: "(Space 3)", severity: "warning", reason: "the screen's value is the intended one", decidedBy: "user" }] });
  const md = toMarkdown(decided);
  const crossBlock = md.slice(md.indexOf("## Does this screen come from"), md.indexOf("## Token binding"));
  check("after a downgrade, crossFile.findings and crossFile.summary say warning too", decided.summary.blockers === 0 && decided.crossFile?.summary.blockers === 0 && decided.crossFile.findings.find((f) => f.code === "token-name-collision")?.severity === "warning");
  check("…and so does the .md's cross-file section, with the decision", !/\*\*blocker\*\*/.test(crossBlock) && /\*\*warning\*\* `token-name-collision`.*\(was blocker: the screen's value is the intended one\)/.test(crossBlock));
}
{
  // override rules.
  const login = readFixture(path.join(import.meta.dirname, "fixtures", "audit", "flawed-login.json"), isScreenExport);
  const run = (overrides: NonNullable<AuditOptions["overrides"]>) => audit({ doc: login, label: "Login" }, { platform: "ios", overrides });
  const broad = run([{ code: "missing-font", severity: "warning", reason: "fonts are licensed", decidedBy: "user" }]);
  check("an entry without nodeId for a node-level code is too broad — not applied", broad.summary.blockers === 1 && /too broad/.test(broad.overridesUnmatched?.[0]?.why ?? ""));
  const raise = run([{ code: "low-contrast", nodeId: "1:4", severity: "blocker", reason: "brand rule", decidedBy: "user" }]);
  check("a non-blocker code cannot be raised to a blocker", raise.summary.blockers === 1 && /can be blockers/.test(raise.overridesUnmatched?.[0]?.why ?? ""));
  const nobody = run([{ code: "missing-font", nodeId: "1:11", severity: "warning", reason: "fonts are licensed" }]);
  check("[review] downgrading a blocker without decidedBy is refused", nobody.summary.blockers === 1 && /needs decidedBy/.test(nobody.overridesUnmatched?.[0]?.why ?? ""));
  const twice = run([{ code: "missing-font", nodeId: "1:11", severity: "warning", reason: "a", decidedBy: "user" }, { code: "missing-font", nodeId: "1:11", severity: "info", reason: "b", decidedBy: "user" }]);
  check("a second entry on an already-decided finding is not reported as stale (first wins)", twice.summary.blockers === 0 && !twice.overridesUnmatched && twice.findings.find((f) => f.code === "missing-font")?.severity === "warning");
  // a decided cross-file warning's confirm question is not asked again.
  const doc = screenExport([{ id: "1:1", type: "FRAME", name: "Items", children: [{ id: "1:2", type: "INSTANCE", name: "Widget", mainComponent: { name: "Widget", key: "k-w-v", setKey: "k-w", setName: "Widget" } }] }], { screen: "Items" });
  const ds = { components: { components: [{ name: "Other", type: "COMPONENT_SET" as const, key: "k-o" }] } };
  const asked = audit({ doc, label: "Items" }, { platform: "web", designSystem: ds });
  const answered = audit({ doc, label: "Items" }, { platform: "web", designSystem: ds, overrides: [{ code: "catalog-covers-nothing", severity: "info", reason: "confirmed: every instance is new work", decidedBy: "user" }] });
  check("once decided, the confirm question is not asked again", asked.questions.some((q) => /^Confirm \(catalog-covers-nothing\)/.test(q)) && !answered.questions.some((q) => /^Confirm \(catalog-covers-nothing\)/.test(q)));
}
{
  // frames sharing a generic name ("Popup" ×3) are not related through the name; titles decide.
  const layers = [
    { id: "11:1", name: "Popup", page: "Main", pageId: "0:1", file: "pages/Main/Popup__11_1.json", title: "Add Item", texts: ["Add Item"] },
    { id: "11:2", name: "Popup", page: "Main", pageId: "0:1", file: "pages/Main/Popup__11_2.json", title: "Export Report", texts: ["Export Report", "Loading…", "Something went wrong"] },
    { id: "11:3", name: "Popup", page: "Main", pageId: "0:1", file: "pages/Main/Popup__11_3.json", title: "Add Item", texts: ["Add Item", "Something went wrong"] },
  ];
  const res = audit(g4([{ id: "11:1", type: "FRAME", name: "Popup" }], "Popup"), { platform: "web", neighbours: { layers, unexportedShots: [] } });
  const err = res.findings.find((f) => f.code === "state-in-sibling" && f.state === "error");
  check("a same-named frame with a DIFFERENT title is not offered; one with the same title is", !!err && JSON.stringify(err.candidates?.map((c) => c.id)) === JSON.stringify(["11:3"]) && !res.findings.some((f) => f.code === "state-in-sibling" && f.state === "loading"));
}
{
  // a sidecar report (<screen>.library.json) is not "an existing report for this node" — the documented re-run works.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "audit-sidecar-"));
  const screenFile = path.join(cwd, "design", "export", "pages", "Main", "Login__1_1.json");
  fs.mkdirSync(path.dirname(screenFile), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, "fixtures/audit/flawed-login.json"), screenFile);
  const run = (args: string[]) => auditCli([path.relative(cwd, screenFile), "--platform", "ios", ...args], { cwd });
  const first = run([]);
  const lib = run(["--out", "design/audit/Login__1_1.library"]);
  check("`--out design/audit/<screen>.library` beside the main report is not refused as a duplicate", first.status === 0 && lib.status === 0 && fs.existsSync(path.join(cwd, "design", "audit", "Login__1_1.library.json")));
}

// ---- narrowing codes that repeat per collection / mode / state
{
  // codes that repeat per collection / mode / state are narrowed by that key; a bare entry is too broad.
  const layers = [
    { id: "12:1", name: "Items", page: "Main", pageId: "0:1", file: "pages/Main/Items__12_1.json", title: "Items", texts: ["Items"] },
    { id: "12:2", name: "Items", page: "Main", pageId: "0:1", file: "pages/Main/Items__12_2.json", title: "Items", texts: ["No items added yet.", "Something went wrong"] },
  ];
  const run = (overrides: NonNullable<AuditOptions["overrides"]>) => audit(g4([{ id: "12:1", type: "FRAME", name: "Items" }]), { platform: "web", neighbours: { layers, unexportedShots: [] }, overrides });
  const bare = run([{ code: "state-in-sibling", severity: "warning", reason: "track it" }]);
  check("a bare entry on a code found twice (empty + error) is too broad", /too broad — name the finding \(.*state/.test(bare.overridesUnmatched?.[0]?.why ?? "") && bare.findings.every((f) => f.code !== "state-in-sibling" || f.severity === "info"));
  const one = run([{ code: "state-in-sibling", state: "empty", severity: "warning", reason: "track it" }]);
  check("naming `state` decides exactly that finding", one.findings.filter((f) => f.code === "state-in-sibling" && f.severity === "warning").map((f) => f.state).join() === "empty" && !one.overridesUnmatched);
}
{
  // each guard on its own.
  const mk = (rows: Array<{ id: string; name: string; title?: string; texts: string[] }>) => rows.map((r) => ({ ...r, page: "Main", pageId: "0:1", file: `pages/Main/x__${r.id.replace(":", "_")}.json` }));
  const cand = (layers: ReturnType<typeof mk>) => audit(g4([{ id: "13:1", type: "FRAME", name: "Popup" }], "Popup"), { platform: "web", neighbours: { layers, unexportedShots: [] } }).findings.find((f) => f.code === "state-in-sibling")?.candidates?.map((c) => c.id) ?? [];
  check("a name used 3 times on the page, no titles anywhere → not related by name",
    cand(mk([{ id: "13:1", name: "Popup", texts: [] }, { id: "13:2", name: "Popup", texts: ["Something went wrong"] }, { id: "13:3", name: "Popup", texts: [] }])).length === 0);
  check("a name used twice but the titles disagree → not related",
    cand(mk([{ id: "13:1", name: "Popup", title: "Add Item", texts: [] }, { id: "13:2", name: "Popup", title: "Export Report", texts: ["Something went wrong"] }])).length === 0);
  check("a name used twice, no titles → related",
    JSON.stringify(cand(mk([{ id: "13:1", name: "Popup", texts: [] }, { id: "13:2", name: "Popup", texts: ["Something went wrong"] }]))) === JSON.stringify(["13:2"]));
}
{
  // hashed reference names count as screenshots; a sidecar of ANOTHER report never blocks a write;
  // LOW: a sidecar run reads its report's overrides file.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-hash-"));
  const put = (rel: string, body: string | object): string => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof body === "string" ? body : JSON.stringify(body)); return f; };
  put("design/export/pages/index.json", { pageDirs: [{ dir: "Main", index: "pages/Main/index.json" }], layers: [{ id: "1:1", name: "Login", page: "Main", pageId: "0:1", file: "pages/Main/Login__1_1.json" }] });
  const screenRel = "design/export/pages/Main/Login__1_1.json";
  fs.mkdirSync(path.join(root, path.dirname(screenRel)), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, "fixtures/audit/flawed-login.json"), path.join(root, screenRel));
  put("design/export/assets/7_3_ref-a1b2c3.png", "png"); put("design/export/assets/7_4_ref-Zq9x_1.png", "png");
  const nodeId = audit({ doc: readFixture(path.join(import.meta.dirname, "fixtures", "audit", "flawed-login.json"), isScreenExport), label: "Login" }, { platform: "ios" }).nodeIds?.[0] ?? "";
  put("design/audit/Other__9_9.library.json", { nodeIds: [nodeId], findings: [], summary: {} });
  const r = auditCli([screenRel, "--platform", "ios"], { cwd: root });
  const repFile = path.join(root, "design/audit/Login__1_1.json");
  const rep = fs.existsSync(repFile) ? parseAs(fs.readFileSync(repFile, "utf8"), isAuditReport, "report") : { findings: [] as AuditFinding[] };
  check("another report's sidecar that covers the node does not refuse the write", r.status === 0);
  check("hashed reference names (_ref-<hash>.png, _ref-<hash>_N.png) are screenshots too", JSON.stringify(rep.findings.find((f) => f.code === "unexported-frames")?.ids) === JSON.stringify(["7:3", "7:4"]));
  put("design/audit/Login__1_1.overrides.json", { overrides: [{ code: "missing-font", nodeId: "1:11", severity: "warning", reason: "licensed", decidedBy: "user" }] });
  const lib = auditCli([screenRel, "--platform", "ios", "--out", "design/audit/Login__1_1.library"], { cwd: root });
  const libRep = parseAs(fs.readFileSync(path.join(root, "design/audit/Login__1_1.library.json"), "utf8"), isAuditReport, "library report");
  // the CLI prints the path as the OS spells it (path.join), so the expectation is built the same way
  const overridesShown = path.join("design", "audit", "Login__1_1.overrides.json");
  check("a `<report>.library` run applies the report's own overrides file", lib.status === 0 && libRep.summary.blockers === 0 && lib.stderr.includes(`overrides: ${overridesShown}`));
}

{
  // finding ids are `code` / `code@nodeId` (+ `~n`), on every finding — so a blocker added EARLIER in
  // the report leaves the others' ids alone. Not `<code>#<i>` by position among blockers (#0/#1 → #1/#2).
  const text = (id: string, name: string): NodeInput => ({ id, type: "TEXT", name, text: name, missingFont: true, font: { family: "Acme Sans", size: 14 } });
  const run = (nodes: NodeInput[]) => audit({ doc: screenExport([{ id: "1:0", type: "FRAME", name: "Sample App", children: nodes }], { screen: "Sample App" }), label: "Sample App" }, { platform: "web" });
  const two = run([text("1:1", "A"), text("1:2", "B")]);
  const three = run([text("1:5", "First"), text("1:1", "A"), text("1:2", "B")]);
  const ids2 = blockerIds(two), ids3 = blockerIds(three);
  check(`two missing-font blockers get node ids (got ${JSON.stringify(ids2)})`, JSON.stringify(ids2) === JSON.stringify(["missing-font@1:1", "missing-font@1:2"]));
  check(`a blocker inserted before them leaves both ids unchanged (got ${JSON.stringify(ids3)})`, ids3.includes("missing-font@1:1") && ids3.includes("missing-font@1:2") && ids3.length === 3);
  check("every finding of the report carries its id (the JSON a plan copies from)",
    three.findings.length > 3 && three.findings.every((f) => typeof f.id === "string" && f.id.startsWith(f.code)) && new Set(three.findings.map((f) => f.id)).size === three.findings.length);
  const old = { findings: two.findings.map(({ id: _id, ...f }) => f) }; // a report written before finding ids existed has no ids
  check("a report from before finding ids (no ids) gets the same ids, computed from code + node", JSON.stringify(blockerIds(old)) === JSON.stringify(ids2));
  const doc = screenExport([{ id: "1:1", type: "FRAME", name: "Items", children: [{ id: "1:2", type: "INSTANCE", name: "Widget", mainComponent: { name: "Widget", key: "k-w-v", setKey: "k-w", setName: "Widget" } }] }], { screen: "Items" });
  const res = audit({ doc, label: "Items" }, { platform: "web", designSystem: { components: { components: [{ name: "Other", type: "COMPONENT_SET", key: "k-o" }] } } });
  const merged = res.findings.find((x) => x.code === "catalog-covers-nothing");
  const own = res.crossFile?.findings.find((x) => x.code === "catalog-covers-nothing");
  check("a cross-file finding has the same id in the audit's findings and in its crossFile section", !!merged?.id && merged.id === own?.id);
}

{
  // The embedded cross-check gets the same default map + export siblings as a cross-check
  // run, so crossFile.componentProposals carry alreadyMapped / sharedWith.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audit-f47-"));
  const put = (rel: string, doc: unknown): string => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(doc)); return f; };
  const sidebar = (id: string): NodeInput => ({ type: "INSTANCE", id, name: "Sidebar", component: "State=Open", props: { State: "Open" }, mainComponent: { name: "State=Open", key: "s-sidebar-open", setKey: "s-sidebar", setName: "Sidebar" } });
  const plain = (id: string, name: string, key: string): NodeInput => ({ type: "INSTANCE", id, name, props: { "Title#2:0": "x" }, mainComponent: { name, key } });
  const fileA = put("design/export/pages/P/A__1_1.json", screenExport([{ type: "FRAME", id: "1:1", name: "A", children: [sidebar("1:2"), plain("1:3", "Card", "s-card"), plain("1:4", "Tile", "s-tile")] }], { screen: "A", nodeId: "1:1" }));
  put("design/export/pages/P/B__2_1.json", screenExport([{ type: "FRAME", id: "2:1", name: "B", children: [sidebar("2:2"), plain("2:3", "Card", "s-card")] }], { screen: "B", nodeId: "2:1" }));
  put("design/export/pages/index.json", { pageDirs: [{ page: "P", dir: "P", index: "pages/P/index.json", layers: 2 }], layers: [
    { name: "A", id: "1:1", file: "pages/P/A__1_1.json" }, { name: "B", id: "2:1", file: "pages/P/B__2_1.json" }] });
  put("design/export/design-system/components.local.json", catalog1([
    { name: "Sidebar", id: "9:1", key: "cat-sidebar", type: "COMPONENT_SET", props: { State: { type: "VARIANT", options: ["Open", "Closed"] } } },
    { name: "Card", id: "9:3", key: "cat-card", type: "COMPONENT", props: { Title: { type: "TEXT" } } },
    { name: "Tile", id: "9:4", key: "cat-tile", type: "COMPONENT", props: { Title: { type: "TEXT" } } },
  ]));
  put("design/codeconnect.local.json", codeMap({ "s-sidebar": { figma: { name: "Sidebar", key: "cat-sidebar", id: "9:1" } } }));
  const r = auditCli([path.relative(tmp, fileA), "--platform", "web", "--design-system", "design/export/design-system", "--json"], { cwd: tmp });
  let props: Array<{ name: string; alreadyMapped?: true; sharedWith?: number }> = [];
  try { props = parseAs(r.stdout, isAuditReport, "audit --json").crossFile?.componentProposals || []; } catch { props = []; }
  const p = (n: string) => props.find((x) => x.name === n);
  check(`[audit] the audit's cross-file proposals are labelled: Sidebar alreadyMapped + shared with 1, Card shared with 1, Tile screen-only (got ${JSON.stringify(props.map((x) => [x.name, x.alreadyMapped, x.sharedWith]))})`,
    r.status === 0 && p("Sidebar")?.alreadyMapped === true && p("Sidebar")?.sharedWith === 1 && p("Card")?.sharedWith === 1 && p("Tile")?.sharedWith === 0 && p("Tile")?.alreadyMapped === undefined);
}

// ================================================================ audit design-data checks
console.log("audit design-data checks:");
{
  // one component's text layer — its own copy on one instance, the component's default on another.
  const mc = { name: "Type=Default", key: "k-card-v", setKey: "k-card", setName: "Field Card" };
  const card = (id: string, text: string, extra: Partial<NodeInput> = {}, textExtra: Partial<NodeInput> = {}): NodeInput =>
    ({ id, type: "INSTANCE", name: "Field Card", mainComponent: mc, component: "Type=Default", ...extra, children: [{ id: `I${id};9:2`, type: "TEXT", name: "Label", text, autoResize: "height", ...textExtra }] });
  const own = { overrides: [{ id: "I31:2;9:2", fields: ["characters", "styledTextSegments"] }] };
  const run = (nodes: NodeInput[]) => audit(g4([{ id: "31:1", type: "FRAME", name: "Details", children: nodes }], "Details"), { platform: "web" });
  const res = run([card("31:2", "Sizes", own), card("31:3", "Summary")]);
  const f = codes(res, "default-copy-in-instance");
  check("an instance still showing the default copy beside one with its own → ONE info naming both copies",
    f.length === 1 && f[0]?.severity === "info" && f[0].nodeId === "I31:3;9:2" && JSON.stringify(f[0].nodeIds) === JSON.stringify(["I31:3;9:2"])
    && f[0].copies?.default === "Summary" && JSON.stringify(f[0].copies.overridden) === JSON.stringify(["Sizes"]) && /'Field Card' > 'Label'/.test(f[0].message));
  check("…and asks the designer", res.questions.some((q) => /still says "Summary" \(the component's default\)/.test(q)));
  check("negative: no instance overrides the layer → nothing to compare against", codes(run([card("31:3", "Summary"), card("31:4", "Summary")]), "default-copy-in-instance").length === 0);
  const prop = { propRefs: { characters: "Label#1:0" } };
  check("negative: a text a TEXT property drives (propRefs.characters) is not judged by overrides",
    codes(run([card("31:2", "Sizes", own, prop), card("31:3", "Summary", {}, prop)]), "default-copy-in-instance").length === 0);
  const capped = { overrides: [{ id: "I31:2;9:2", fields: ["characters"] }, ...Array.from({ length: 99 }, (_, i) => ({ id: `I31:2;8:${i}`, fields: ["fills"] }))] };
  check("negative: an instance whose override list hit the plugin's 100-entry cap is not judged",
    codes(run([card("31:2", "Sizes", capped), card("31:3", "Summary")]), "default-copy-in-instance").length === 0);
  check("negative: a default copy equal to an overridden one is a real value",
    codes(run([card("31:2", "Sizes", own), card("31:3", "Sizes")]), "default-copy-in-instance").length === 0);
}
{
  // a prototype target that was never exported.
  const opener = (dest: string, navigation: string, extra: Partial<NodeInput> = {}): NodeInput => ({ id: "40:2", type: "FRAME", name: "Export button", ...extra,
    reactions: [{ trigger: "on_click", actions: [{ type: "node", destinationId: dest, destination: "Export Dialog", navigation }] }] });
  const neighbours = (ids: string[], shots: string[] = []) => ({ layers: ids.map((id) => ({ id, name: id === "40:1" ? "Reports" : "Frame", file: `pages/Main/Frame__${id.replace(":", "_")}.json` })), unexportedShots: shots });
  const run = (kids: NodeInput[], nb: ExportNeighbours | null) => audit(g4([{ id: "40:1", type: "FRAME", name: "Reports", children: kids }], "Reports"), { platform: "web", neighbours: nb });
  const overlay = run([opener("9:9", "overlay")], neighbours(["40:1"]));
  const w = codes(overlay, "prototype-target-not-exported");
  const row = codes(overlay, "prototype-navigation")[0];
  check("an overlay target in no index → ONE warning naming it and the opener", w.length === 1 && w[0]?.severity === "warning" && /'Export Dialog' \(9:9\) opened by 'Export button'/.test(w[0].message) && JSON.stringify(w[0].ids) === JSON.stringify(["9:9"]));
  check("…and its prototype-navigation row says NOT exported (exported:false)", row?.exported === false && / — NOT exported$/.test(row.message));
  const nav = run([opener("9:9", "navigate")], neighbours(["40:1"]));
  check("a navigate-only target: no warning, the row is annotated", codes(nav, "prototype-target-not-exported").length === 0 && codes(nav, "prototype-navigation")[0]?.exported === false);
  const listed = run([opener("9:9", "overlay")], neighbours(["40:1", "9:9"]));
  check("a target some index lists → nothing", codes(listed, "prototype-target-not-exported").length === 0 && codes(listed, "prototype-navigation")[0]?.exported === undefined);
  const drawn = run([opener("40:5", "overlay"), { id: "40:5", type: "FRAME", name: "Export Dialog", hidden: true }], neighbours(["40:1"]));
  check("a target drawn inside this tree (even hidden) → nothing", codes(drawn, "prototype-target-not-exported").length === 0);
  const shot = run([opener("9:9", "swap")], neighbours(["40:1"], ["9:9"]));
  check("a swap target screenshotted but not exported → the warning says so", /screenshotted only \(assets\/9_9_ref\.png\)/.test(codes(shot, "prototype-target-not-exported")[0]?.message ?? ""));
  const none = run([opener("9:9", "overlay")], null);
  check("no index beside the screen → no claim either way", codes(none, "prototype-target-not-exported").length === 0 && codes(none, "prototype-navigation")[0]?.exported === undefined);
  // End to end: the page index (pages/<dir>/index.json) lists the dialog the root index does not.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-f55-"));
  const put = (rel: string, body: object): void => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(body)); };
  put("design/export/pages/index.json", { pageDirs: [{ page: "Main", dir: "Main", index: "pages/Main/index.json", layers: 2 }], layers: [{ id: "40:1", name: "Reports", page: "Main", file: "pages/Main/Reports__40_1.json" }] });
  put("design/export/pages/Main/index.json", { page: "Main", layers: [{ id: "40:1", name: "Reports", file: "pages/Main/Reports__40_1.json" }, { id: "9:9", name: "Export Dialog", file: "pages/Main/Export_Dialog__9_9.json" }] });
  put("design/export/pages/Main/Reports__40_1.json", screenExport([{ id: "40:1", type: "FRAME", name: "Reports", children: [opener("9:9", "overlay"), opener("9:8", "overlay", { id: "40:3", name: "Share button" })] }], { screen: "Reports" }));
  const nb = findExportNeighbours(path.join(root, "design/export/pages/Main/Reports__40_1.json"));
  check("findExportNeighbours: layers = the root index's rows ∪ every page index's, each frame once", JSON.stringify(nb?.layers.map((l) => l.id)) === JSON.stringify(["40:1", "9:9"]));
  const cliOut = parseAs(stdoutOf(auditCli(["design/export/pages/Main/Reports__40_1.json", "--platform", "web", "--json"], { cwd: root })), isAuditReport, "audit --json");
  const cw = codes(cliOut, "prototype-target-not-exported");
  check("[CLI] a target only the page index lists is exported; the other is the one warned about", cw.length === 1 && JSON.stringify(cw[0]?.ids) === JSON.stringify(["9:8"]));
}
{
  // a control's border against the colour AROUND it (WCAG 1.4.11), one finding per stroke/backdrop pair.
  const field = (id: string, opts: { fill?: string; stroke?: string; variant?: string; text?: string } = {}): NodeInput => ({
    id, type: "INSTANCE", name: "input Field", component: opts.variant ?? "Status=Default",
    mainComponent: { name: opts.variant ?? "Status=Default", key: "k-in-v", setKey: "k-in", setName: "input Field" },
    children: [{ id: `I${id};63:14`, type: "FRAME", name: "Text Input", box: { w: 320, h: 40 },
      strokes: { colors: [opts.stroke ?? "#46464f"], weight: 1, align: "inside" }, tokens: { strokes: "border/default", fills: "surface/input" },
      fills: [{ type: "solid", color: opts.fill ?? "#292931", tokens: { color: "surface/input" } }],
      children: [{ id: `I${id};63:15`, type: "TEXT", name: "Option 1", text: opts.text ?? "Enter a name", autoResize: "height", font: { size: 14, color: "#d4d4d4" } }] }],
  });
  const page = (kids: NodeInput[], fill: string | null = "#121319") => audit(g4([{ id: "41:1", type: "FRAME", name: "Settings",
    ...(fill ? { fills: [{ type: "solid" as const, color: fill, tokens: { color: "surface/page" } }] } : {}), children: kids }], "Settings"), { platform: "web" });
  const one = page([field("41:2")]);
  const f = codes(one, "non-text-contrast");
  const want = contrastRatio(must(parseHex("#46464f"), "stroke"), must(parseHex("#121319"), "page"));
  check(`#46464f border on a #121319 page (fill #292931 does not rescue it) → one warning ≈${want.toFixed(2)}:1, required 3, tokens named`,
    f.length === 1 && f[0]?.severity === "warning" && f[0].nodeId === "I41:2;63:14" && Math.abs((f[0].ratio ?? 0) - want) < 0.01 && f[0].required === 3
    && f[0].stroke === "#46464f" && f[0].backdrop === "#121319" && f[0].strokeToken === "border/default" && f[0].backdropToken === "surface/page" && /1\.4\.11/.test(f[0].message));
  check("visible text inside the field does not exempt it (the finding above has a placeholder)", f.length === 1);
  const two = codes(page([field("41:2"), field("41:3")]), "non-text-contrast");
  check("two fields with the same pair → ONE finding listing both", two.length === 1 && JSON.stringify(two[0]?.nodeIds) === JSON.stringify(["I41:2;63:14", "I41:3;63:14"]));
  check("a fill that reaches 3:1 against the page marks the boundary → nothing", codes(page([field("41:2", { fill: "#ffffff" })]), "non-text-contrast").length === 0);
  check("a disabled variant is exempt (inactive components)", codes(page([field("41:2", { variant: "Status=Disabled" })]), "non-text-contrast").length === 0);
  const assumed = codes(page([field("41:2", { stroke: "#d4d4d8", fill: "#fafafa" })], null), "non-text-contrast");
  check("nothing painted behind → measured on an assumed white page, info", assumed.length === 1 && assumed[0]?.severity === "info" && /assumed white page/.test(assumed[0].message));
  check("a stroked layer that is no control (a card) is not judged",
    codes(page([{ id: "41:9", type: "FRAME", name: "Summary Card", strokes: { colors: ["#46464f"], weight: 1 }, fills: [{ type: "solid", color: "#292931" }] }]), "non-text-contrast").length === 0);
  // The backdrop refactor keeps text contrast unchanged: the placeholder's low-contrast is still measured on the composited fill.
  const lc = codes(page([field("41:2", { text: "Enter a name" })], "#121319"), "low-contrast");
  check("text contrast still composites the same backdrop (#d4d4d4 on #292931 passes — no low-contrast)", lc.length === 0);
}
{
  // selects.
  check("controlKind: Dropdown / Select / Date Picker / Combo box are selects; Text Field stays an input",
    controlKind("Dropdown") === "select" && controlKind("Select Field") === "select" && controlKind("Date Picker") === "select" && controlKind("Combo box") === "select" && controlKind("Text Field") === "input" && controlKind("Search") === "input");
  const input = (id: string, kids: NodeInput[]): NodeInput => ({ id, type: "INSTANCE", name: "input Field", component: "Status=Default",
    mainComponent: { name: "Status=Default", key: "k-in-v", setKey: "k-in", setName: "input Field" }, children: [{ id: `I${id};1`, type: "FRAME", name: "Text Input", children: kids }] });
  const prompt = (id: string, text: string): NodeInput => ({ id, type: "TEXT", name: "Option 1", text, autoResize: "height" });
  const run = (kids: NodeInput[], cat?: ComponentsCatalog) => audit(g4([{ id: "42:1", type: "FRAME", name: "Add Item Dialog", children: kids }], "Add Item"), { platform: "web", ...(cat ? { designSystem: { components: cat } } : {}) });
  const res = run([input("42:2", [prompt("42:3", "Select a size")])]);
  const f = codes(res, "undesigned-open-state");
  check("a generic input showing \"Select a size\" → info + one question", f.length === 1 && f[0]?.severity === "info" && f[0].nodeId === "42:2" && /\("Select a size"\) reads like a select\/picker/.test(f[0].message)
    && res.questions.some((q) => /'input Field' 42:2 \("Select a size"\) reads like a select\/picker/.test(q)));
  const chevron = run([input("42:2", [prompt("42:3", "Sizes"), { id: "42:4", type: "INSTANCE", name: "chevron-down", mainComponent: { name: "chevron-down", key: "k-chev" }, asset: "assets/chev.svg" }])]);
  check("…or one with a visible chevron layer", codes(chevron, "undesigned-open-state").length === 1);
  const hiddenChevron = run([input("42:2", [prompt("42:3", "Sizes"), { id: "42:4", type: "INSTANCE", name: "chevron-down", hidden: true }])]);
  check("a hidden chevron and a plain prompt → nothing", codes(hiddenChevron, "undesigned-open-state").length === 0);
  const withOpen = catalog1([{ name: "input Field", type: "COMPONENT_SET", key: "k-in", props: { Status: { type: "VARIANT", options: ["Default", "Focus", "Error", "Disabled", "Open"] } } }]);
  check("the component's variants already draw it open (Status=Open) → nothing", codes(run([input("42:2", [prompt("42:3", "Select a size")])], withOpen), "undesigned-open-state").length === 0);
  const dd = run([{ id: "42:5", type: "INSTANCE", name: "Dropdown", mainComponent: { name: "State=Default", key: "k-dd-v", setKey: "k-dd", setName: "Dropdown" } }],
    catalog1([{ name: "Dropdown", type: "COMPONENT_SET", key: "k-dd", props: { State: { type: "VARIANT", options: ["Default", "Hover", "Focus", "Disabled"] } } }]));
  check("a catalog Dropdown with no open or error variant → missing-component-states lists `error` and `open` (a select in a form validates)",
    dd.components.find((c) => c.name === "Dropdown")?.kind === "select" && JSON.stringify(codes(dd, "missing-component-states")[0]?.missing) === JSON.stringify(["error", "open"]));
}
{
  // an unbound colour a hair off a token.
  const vars = tokens({ collections: [{ name: "Colors", modes: ["Dark"], default: "Dark", key: "c-col" }],
    variables: [{ name: "gray/900", collection: "Colors", key: "v-g900", type: "COLOR", values: { Dark: "#121319" } }] });
  const run = (hex: string) => audit(g4([{ id: "43:1", type: "FRAME", name: "Footer page", children: [{ id: "43:2", type: "FRAME", name: "Footer", fills: [{ type: "solid", color: hex }] }] }], "Footer page"), { platform: "web", variables: vars });
  const near = codes(run("#121318"), "near-token-color");
  check("raw #121318 beside token #121319 → info naming the token", near.length === 1 && near[0]?.severity === "info" && near[0].token === "gray/900" && near[0].nodeId === "43:2" && /ΔE 0\.\d+ from token 'gray\/900' \(#121319\)/.test(near[0].message));
  check("a raw colour EQUAL to a token value is not this finding", codes(run("#121319"), "near-token-color").length === 0);
  const mid = "#16171d", d = deltaE(must(parseHex(mid), "mid"), must(parseHex("#121319"), "token"));
  check(`ΔE ${d.toFixed(2)} (between 1 and 3) is a different colour → nothing`, d >= 1 && d < 3 && codes(run(mid), "near-token-color").length === 0);
}
{
  // the markdown names where a finding sits — the last three layers of its path.
  const res = audit(g4([{ id: "44:1", type: "FRAME", name: "A", children: [{ id: "44:2", type: "FRAME", name: "B", children: [{ id: "44:3", type: "FRAME", name: "C", children: [
    { id: "44:4", type: "TEXT", name: "D", text: "Deep" }] }] }, { id: "44:5", type: "TEXT", name: "E", text: "Shallow" }] }], "A"), { platform: "web" });
  const md = toMarkdown(res).split("\n");
  const deep = md.find((l) => l.includes("`fixed-size-text`") && l.includes("`44:4`")) ?? "";
  const shallow = md.find((l) => l.includes("`fixed-size-text`") && l.includes("`44:5`")) ?? "";
  check(`a deep finding's line ends with the path tail (got ${JSON.stringify(deep.slice(-40))})`, deep.endsWith(" in A (… > B > C > D)"));
  check("a short path is printed whole", shallow.endsWith(" in A (A > E)"));
  const bareMd = toMarkdown({ ...res, findings: [{ severity: "info", code: "near-duplicate-colors", id: "near-duplicate-colors", message: "m", nodeId: "44:9", screen: "A" }] });
  check("a finding with no path gains nothing", bareMd.split("\n").includes("- `near-duplicate-colors` m — node `44:9` in A"));
  check("the JSON keeps the full path", codes(res, "fixed-size-text").find((f) => f.nodeId === "44:4")?.path === "A > B > C > D");
}
{
  // a stray absolute copy laid over the frame.
  const footer = (id: string, extra: Partial<NodeInput> = {}, w = 1160): NodeInput => ({ id, type: "FRAME", name: "Footer", box: { w, h: 60 }, ...extra,
    children: [{ id: `${id}t`, type: "TEXT", name: "Copyright", text: "© 2026 Sample App", autoResize: "width_and_height" }] });
  const run = (kids: NodeInput[]) => audit(g4([{ id: "45:1", type: "FRAME", name: "Settings", box: { x: 100, y: 0, w: 1440, h: 1300 }, layout: { display: "flex", flexDirection: "column" }, children: [
    { id: "45:2", type: "FRAME", name: "Main", box: { w: 1160, h: 1240 }, children: [footer("45:3")] }, ...kids] }], "Settings"), { platform: "web" });
  const stray = codes(run([footer("45:9", { absolute: true, box: { x: 380, y: 1182, w: 1160, h: 60 } })]), "duplicate-root-subtree");
  check("an absolute root child with the same texts and size as an in-flow node → warning with twinId and position",
    stray.length === 1 && stray[0]?.severity === "warning" && stray[0].nodeId === "45:9" && stray[0].twinId === "45:3" && /at 280,1182 duplicates 'Footer' \(45:3\)/.test(stray[0].message));
  check("a hidden copy → nothing", codes(run([footer("45:9", { absolute: true, hidden: true, box: { x: 380, y: 1182, w: 1160, h: 60 } })]), "duplicate-root-subtree").length === 0);
  check("an in-flow copy (not absolute) → nothing", codes(run([footer("45:9")]), "duplicate-root-subtree").length === 0);
  check("an absolute copy of another size → nothing", codes(run([footer("45:9", { absolute: true, box: { x: 380, y: 1182, w: 900, h: 60 } }, 900)]), "duplicate-root-subtree").length === 0);
}
// ================================================================ input fields: border on an inner frame
console.log("input fields: border on an inner frame:");
{
  // Fixtures: an input instance (its fill on the instance, or none) holding an inner frame that carries the border.
  const field = (id: string, o: { instFill?: string; innerFill?: string; stroke?: string[]; variant?: string; props?: Record<string, string | boolean>; inner?: Partial<NodeInput> } = {}): NodeInput => ({
    id, type: "INSTANCE", name: "input Field", ...(o.props ? { props: o.props } : {}),
    mainComponent: { name: o.variant ?? "State=Default", key: "k-fx-v", setKey: "k-fx", setName: "input Field" },
    ...(o.instFill ? { fills: [{ type: "solid" as const, color: o.instFill }] } : {}),
    children: [{ id: `I${id};2`, type: "FRAME", name: "Container", box: { w: 320, h: 40 }, strokes: { colors: o.stroke ?? ["#3a3a3a"], weight: 1, align: "inside" },
      ...(o.innerFill ? { fills: [{ type: "solid" as const, color: o.innerFill }] } : {}), ...(o.inner || {}) }],
  });
  const page = (kids: NodeInput[], fill = "#121212", extra: Partial<NodeInput> = {}) => audit(g4([{ id: "50:1", type: "FRAME", name: "Profile", fills: [{ type: "solid", color: fill, tokens: { color: "surface/page" } }], ...extra, children: kids }], "Profile"), { platform: "web" });
  const ntc = (kids: NodeInput[], fill?: string) => codes(page(kids, fill), "non-text-contrast");

  // the stroke is measured against the colour OUTSIDE the control, also when fill and border sit on different layers.
  const split = ntc([field("50:2", { instFill: "#2a2a2a", stroke: ["#6b6b6b"] })], "#ffffff");
  check("fill on the instance, border on an inner frame: #6b6b6b passes 5.3:1 against the white page around the control → nothing (never measured against the control's own #2a2a2a)", split.length === 0);
  const splitFail = ntc([field("50:2", { instFill: "#2a2a2a", stroke: ["#3a3a3a"] })]);
  check("…and a border that fails is measured against the page (#121212, 1.65:1), not the instance's fill (#2a2a2a)",
    splitFail.length === 1 && splitFail[0]?.backdrop === "#121212" && Math.abs((splitFail[0].ratio ?? 0) - 1.65) < 0.01 && splitFail[0].backdropToken === "surface/page");
  check("a faint #f0f0f0 border (1.1:1 on the white page) around an instance filled #1f1f1f: the instance's fill draws the boundary (the rescue reads the control's layers down to the border)",
    ntc([field("50:2", { instFill: "#1f1f1f", stroke: ["#f0f0f0"] })], "#ffffff").length === 0);
  check("same colours on one layer → same verdict; with no fill at all → a finding",
    ntc([field("50:2", { innerFill: "#1f1f1f", stroke: ["#f0f0f0"] })], "#ffffff").length === 0 && ntc([field("50:2", { stroke: ["#f0f0f0"] })], "#ffffff").length === 1);

  // a disabled variant modelled as a True/False property is exempt, like State=Disabled.
  check("'Size=M, Disabled=True' is a disabled variant → exempt", ntc([field("50:2", { variant: "Size=M, Disabled=True", props: { Size: "M", Disabled: "True" } })]).length === 0);
  check("a BOOLEAN prop `Disabled: true` → exempt", ntc([field("50:2", { variant: "Size=M", props: { Size: "M", Disabled: true } })]).length === 0);
  check("negative: 'Disabled=False', and a TEXT prop whose copy says \"Inactive\", are not disabled",
    ntc([field("50:2", { variant: "Size=M, Disabled=False", props: { Label: "Inactive" } })]).length === 1);
  check("isDisabledLayer: one rule for audit and cross-check",
    isDisabledLayer({ mainComponent: { name: "State=Disabled" } }) && isDisabledLayer({ mainComponent: { name: "Disabled=Yes, Size=S" } }) && isDisabledLayer({ props: { "Is Disabled": "on" } })
    && !isDisabledLayer({ mainComponent: { name: "Disabled=Off" } }) && !isDisabledLayer({ props: { Status: "Inactive" } }));

  // a fully transparent stroke paints no border.
  check("a 0-opacity stroke (#46464f00) is not reported as a 1:1 border", ntc([field("50:2", { stroke: ["#46464f00"] })]).length === 0);
  const second = ntc([field("50:2", { stroke: ["#46464f00", "#3a3a3a"] })]);
  check("…the first VISIBLE stroke colour is the one measured", second.length === 1 && second[0]?.stroke === "#3a3a3a");

  // a LINE is a divider, never a control's boundary (as in cross-check).
  check("a LINE inside an input is not measured", ntc([field("50:2", { inner: { type: "LINE", name: "Divider" } })]).length === 0);

  // a translucent layer over the page names no backdrop token (the composite is no token's value).
  const scrim = ntc([{ id: "50:5", type: "FRAME", name: "Scrim", fills: [{ type: "solid", color: "#ffffff1a", tokens: { color: "overlay/scrim" } }], children: [field("50:2")] }]);
  check("under a translucent token-bound scrim the finding names no backdropToken",
    scrim.length === 1 && scrim[0]?.backdropToken === undefined && !/overlay\/scrim/.test(scrim[0]?.message ?? ""));

  // toggle words win over select; "Select All" is no select.
  check("controlKind: 'Select All Checkbox' / 'Dropdown Switch' are toggles; 'Select All' is no select; 'Select Field' still is",
    controlKind("Select All Checkbox") === "toggle" && controlKind("Dropdown Switch") === "toggle" && controlKind("Select All") === null && controlKind("Select Field") === "select");

  // the picker heuristic dedupes nested pickers and skips search fields.
  const inputInst = (id: string, setName: string, kids: NodeInput[]): NodeInput => ({ id, type: "INSTANCE", name: setName, mainComponent: { name: "State=Default", key: `k-${id}`, setKey: `k-${setName}-${id}`, setName }, children: kids });
  const prompt = (id: string): NodeInput => ({ id, type: "TEXT", name: "Value", text: "Select a size", autoResize: "height" });
  const pick = (kids: NodeInput[]) => codes(audit(g4([{ id: "51:1", type: "FRAME", name: "Add Item Dialog", children: kids }], "Add Item"), { platform: "web" }), "undesigned-open-state");
  const nested = pick([inputInst("51:2", "input Field", [inputInst("51:3", "Text Field", [prompt("51:4")])])]);
  check("an input instance nested in another that reads like a picker is ONE finding (the outer one)", nested.length === 1 && JSON.stringify(nested[0]?.nodeIds) === JSON.stringify(["51:2"]));
  check("a Search field with a chevron / a \"Select …\" prompt is no picker",
    pick([inputInst("51:2", "Search Field", [prompt("51:4"), { id: "51:5", type: "INSTANCE", name: "chevron-down", mainComponent: { name: "chevron-down", key: "k-chev" } }])]).length === 0);

  // a stray copy is sizeable and has an in-flow twin.
  const btn = (id: string, extra: Partial<NodeInput> = {}, texts = ["Save"]): NodeInput => ({ id, type: "INSTANCE", name: "Button", mainComponent: { name: "Type=Primary", key: "kb", setKey: "kbs", setName: "Button" }, box: { w: 120, h: 40 }, ...extra,
    children: texts.map((t, i) => ({ id: `${id}t${i}`, type: "TEXT" as const, name: "Label", text: t, autoResize: "width_and_height" as const })) });
  const dup = (kids: NodeInput[]) => codes(audit(g4([{ id: "52:1", type: "FRAME", name: "Edit", box: { x: 0, y: 0, w: 390, h: 1600 }, layout: { display: "flex", flexDirection: "column" }, children: kids }], "Edit"), { platform: "web" }), "duplicate-root-subtree");
  check("a small pinned 'Save' button (one text, under half the root's width) beside the form's own is no stray copy",
    dup([{ id: "52:2", type: "FRAME", name: "Form", box: { w: 390, h: 1500 }, children: [btn("52:3")] }, btn("52:9", { absolute: true, box: { x: 250, y: 1540, w: 120, h: 40 } })]).length === 0);
  const badge = (id: string, y: number, w = 60): NodeInput => ({ id, type: "FRAME", name: "Badge", absolute: true, box: { x: 10, y, w, h: 24 }, children: [{ id: id + "t", type: "TEXT", name: "t", text: "Beta" }, { id: id + "u", type: "TEXT", name: "u", text: "New" }] });
  check("two identical absolute badges are not each other's in-flow twin", dup([badge("52:4", 10), badge("52:5", 300)]).length === 0);
  const two = dup([{ id: "52:2", type: "FRAME", name: "Form", box: { w: 390, h: 1500 }, children: [btn("52:3", {}, ["Save", "Draft"])] }, btn("52:9", { absolute: true, box: { x: 250, y: 1540, w: 120, h: 40 } }, ["Save", "Draft"])]);
  check("a small copy with two texts or more is still one (the in-flow twin named)", two.length === 1 && two[0]?.twinId === "52:3");
}
{
  // an unindexed target may be nested in a SECTION — the warning says where to look before pulling.
  const res = audit(g4([{ id: "53:1", type: "FRAME", name: "Reports", children: [{ id: "53:2", type: "FRAME", name: "Export button",
    reactions: [{ trigger: "on_click", actions: [{ type: "node", destinationId: "9:9", destination: "Export Dialog", navigation: "overlay" }] }] }] }], "Reports"),
  { platform: "web", neighbours: { layers: [{ id: "53:1", name: "Reports", file: "pages/Main/Reports__53_1.json" }], unexportedShots: [] } });
  check("prototype-target-not-exported says 'in no index' and that a SECTION-nested frame has no index row",
    /are in no index of the export/.test(codes(res, "prototype-target-not-exported")[0]?.message ?? "") && /nested in a SECTION or another frame has no index row/.test(codes(res, "prototype-target-not-exported")[0]?.message ?? ""));
  // audit-design docs
  const skill = readRepo("claude-plugin/skills/audit-design/SKILL.md"), cl = readRepo("claude-plugin/skills/audit-design/references/checklist.md");
  check("audit-design: the loop skips page indexes, and the cross-check run is a runnable command over the screen files only",
    /case "\$f" in \*\.vars\.json\|\*\.assets\.json\|\*\/index\.json\) continue;; esac/.test(skill)
    && new RegExp(String.raw`find design\/export\/pages -name '\*\.json' ! -name '\*\.vars\.json' ! -name '\*\.assets\.json' ! -name index\.json -print0 \| \\\n\s+xargs -0 ${RUNNER_RE} "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/cross-check\.js"`).test(skill) && !/<every screen json>/.test(skill));
  check("checklist: the TEXT-property sentence is an instruction (the audit does not judge it); dividers are LINE layers",
    /The audit does not judge a text\s+driven by a TEXT property/.test(cl) && !/is judged by its `props` value/.test(cl) && /Dividers \(LINE layers\)/.test(cl));
  check("audit-design + checklist: a SECTION-nested target has no index row — search design/export/pages first",
    /SECTION or in another frame has no index row of its own/.test(skill) && /nested in a SECTION or another frame has no index row/.test(cl));
}
{
  // the skill names the new cross-file codes it merges / reads.
  const skill = readRepo("claude-plugin/skills/audit-design/SKILL.md");
  check("[docs] audit-design names `mixed-mode-bindings` (merged) and the cross-check's `token-pair-contrast` table", /`mixed-mode-bindings`/.test(skill) && /`token-pair-contrast`/.test(skill));
  const qs = readRepo("claude-plugin/skills/audit-design/references/questions.md");
  check("[docs] questions.md covers the new designer questions (default copy, open state, near-token colour, stray copy, non-text contrast)",
    ["default-copy-in-instance", "undesigned-open-state", "near-token-color", "duplicate-root-subtree", "non-text-contrast"].every((c) => qs.includes(`\`${c}\``)));
  // a TEXT property's copy never makes a control disabled; a wrapper named like a control is not it
  check("a radio button whose TEXT property reads \"Disabled\" is not a disabled variant; State=Disabled still is",
    !isDisabledLayer({ mainComponent: { name: "State=Default, Checked=False" }, props: { Text: "Disabled" } })
    && isDisabledLayer({ mainComponent: { name: "State=Disabled, Checked=False" }, props: { Text: "Label" } })
    && isDisabledLayer({ props: { State: "Disabled" } }));
  check("the nearest INSTANCE named a control is the control, not a farther wrapper named like one",
    outermostControl([{ name: "Border", type: "FRAME" }, { name: "Input Field", type: "INSTANCE" }, { name: "Search Panel", type: "FRAME" }]) === 1
    && outermostControl([{ name: "Border", type: "FRAME" }, { name: "Input Field", type: "FRAME" }, { name: "Search Panel", type: "FRAME" }]) === 2);
  check("[docs] extract says an audit names the overlays to pull too", /`prototype-target-not-exported`/.test(readRepo("claude-plugin/skills/extract/SKILL.md")));
}


// ---- layer opacity is part of a contrast (#279)
{
  const solid = (color: string) => [{ type: "solid" as const, color }];
  const label = (id: string, extra: Partial<NodeInput> = {}): NodeInput => ({ id, type: "TEXT", name: "Label", text: "Amount due", autoResize: "width_and_height", font: { size: 14, color: "#000000" }, ...extra });
  const page = (kids: NodeInput[], extra: Partial<NodeInput> = {}) => audit(g4([{ id: "60:1", type: "FRAME", name: "Checkout", fills: solid("#ffffff"), children: kids, ...extra }], "Checkout"), { platform: "web" });
  const low = (kids: NodeInput[], extra?: Partial<NodeInput>) => codes(page(kids, extra), "low-contrast");
  check("[opacity] black on white passes", low([label("60:2")]).length === 0);
  const own = low([label("60:2", { opacity: 0.4 })]);
  check("[opacity] …at 40% it fails, measured as #999999 (2.85:1), and the message says why",
    own.length === 1 && own[0]?.severity === "warning" && own[0].ratio === 2.85 && /at 40% layer opacity/.test(own[0].message));
  const group = low([{ id: "60:3", type: "FRAME", name: "Row", opacity: 0.4, children: [label("60:4")] }]);
  check("[opacity] an ancestor's opacity counts the same", group.length === 1 && group[0]?.nodeId === "60:4" && group[0].ratio === 2.85);
  check("[opacity] nested opacities multiply", low([{ id: "60:3", type: "FRAME", name: "Row", opacity: 0.7, children: [label("60:4", { opacity: 0.55 })] }]).length === 1
    && low([{ id: "60:3", type: "FRAME", name: "Row", opacity: 0.7, children: [label("60:4")] }]).length === 0);
  const card = low([{ id: "60:3", type: "FRAME", name: "Card", opacity: 0.3, fills: solid("#000000"), children: [label("60:4", { font: { size: 14, color: "#ffffff" } })] }]);
  check("[opacity] a faded card fades with its text: white on black at 30% renders white on #b3b3b3 (2.1:1), not 21:1", card.length === 1 && Math.abs((card[0]?.ratio ?? 0) - 2.1) < 0.02);
  const veil = (opacity?: number): NodeInput[] => [{ id: "60:5", type: "RECTANGLE", name: "Veil", fills: solid("#000000"), ...(opacity === undefined ? {} : { opacity }) }, label("60:6")];
  const stacked = { layout: { mode: "absolute" as const } };
  check("[opacity] a 10% black veil under black text is no 1:1 failure", low(veil(0.1), stacked).length === 0 && low(veil(0), stacked).length === 0);
  check("[opacity] …an opaque one still is", low(veil(), stacked).length === 1);
  const photo = page([{ id: "60:7", type: "FRAME", name: "Card", opacity: 0.5, fills: solid("#ffffff"), children: [label("60:8")] }], { fills: [{ type: "image" as const }] });
  check("[opacity] a photo showing through a faded card → check by eye", onNode(photo, "contrast-manual", "60:8") && !onNode(photo, "low-contrast", "60:8"));
  check("[opacity] text that renders nothing (0) is not measured", low([label("60:2", { opacity: 0 })]).length === 0);
  const button = (variant: string): NodeInput => ({ id: "60:9", type: "INSTANCE", name: "Button", component: variant, mainComponent: { name: variant, key: "k-b-v", setKey: "k-b", setName: "Button" }, opacity: 0.4, children: [label("I60:9;1")] });
  check("[opacity] a disabled variant's faded text is exempt; the default variant's is not", low([button("State=Disabled")]).length === 0 && low([button("State=Default")]).length === 1);

  // a control's border
  const field = (extra: Partial<NodeInput> = {}, inner: Partial<NodeInput> = {}): NodeInput => ({ id: "61:2", type: "INSTANCE", name: "Input Field", mainComponent: { name: "State=Default", key: "k-i-v", setKey: "k-i", setName: "Input Field" }, ...extra,
    children: [{ id: "I61:2;1", type: "FRAME", name: "Box", strokes: { colors: ["#000000"], weight: 1 }, ...inner }] });
  const ntc = (n: NodeInput) => codes(page([n]), "non-text-contrast");
  check("[opacity] a black border passes, at 30% it does not", ntc(field()).length === 0 && ntc(field({ opacity: 0.3 })).length === 1 && ntc(field({}, { opacity: 0.3 })).length === 1);
  const wrapped = ntc({ id: "61:1", type: "FRAME", name: "Row", opacity: 0.3, children: [field()] });
  check("[opacity] …also faded by a layer around the control, and the message says so", wrapped.length === 1 && /at 30% layer opacity/.test(wrapped[0]?.message ?? ""));
  const pale = { strokes: { colors: ["#eeeeee"], weight: 1 }, fills: solid("#000000") };
  check("[opacity] a dark fill marks the boundary, a 20% one does not", ntc(field({}, pale)).length === 0 && ntc(field({ opacity: 0.2 }, pale)).length === 1);
  // the stroke is drawn over the layer's own fill, then both fade
  const seen = (pageFill: string, fill: string, stroke: string, opacity: number) => codes(page([field({}, { opacity, fills: solid(fill), strokes: { colors: [stroke], weight: 1, align: "inside" } })], { fills: solid(pageFill) }), "non-text-contrast");
  const lost = seen("#777777", "#aaaaaa", "#000000bf", 0.9);
  check("[opacity] a translucent inside border is measured over its own fill (2.85:1, not 3.35:1)", lost.length === 1 && Math.abs((lost[0]?.ratio ?? 0) - 2.85) < 0.02);
  const outside = codes(page([field({ fills: solid("#aaaaaa") }, { strokes: { colors: ["#00000066"], weight: 1, align: "outside" } })]), "non-text-contrast");
  check("[opacity] a translucent outside border is measured over the page, not over the field's fill (2.85:1)", outside.length === 1 && Math.abs((outside[0]?.ratio ?? 0) - 2.85) < 0.02);
  const odd: unknown = field({}, { strokes: { colors: ["#eeeeee"], weight: 1, align: "inside" } });
  Object.assign(must((odd as NodeInput).children?.[0], "the box"), { fills: false });
  check("[opacity] fills that are no list are read as none, not a crash", ntc(odd as NodeInput).length === 1);
  check("[opacity] …and one that passes that way is not reported", seen("#ffffff", "#555555", "#00000099", 0.5).length === 0);
}

// ---- words that only look like a drawn state (#279)
{
  const states = (kids: NodeInput[]) => audit(g4([{ id: "62:1", type: "FRAME", name: "Customers", children: kids }], "Customers"), { platform: "web" }).screenStates;
  const text = (t: string, name = t): NodeInput => ({ id: "62:2", type: "TEXT", name, text: t, autoResize: "width_and_height" });
  const frame = (name: string): NodeInput => ({ id: "62:2", type: "FRAME", name });
  check("[states] a layer named 'Placeholder' is not a loading state", states([frame("Placeholder"), text("Your name", "Placeholder")]).loading === "not-found");
  for (const n of ["Skeleton", "Loading placeholder", "Spinner", "Shimmer"]) check(`[states] '${n}' still is`, states([frame(n)]).loading === "designed");
  for (const t of ["1,500 customers", "500 customers", "$404", "500", "404 orders", "12.500", "500 page views"]) check(`[states] "${t}" is not an error state`, states([text(t)]).error === "not-found");
  for (const t of ["404", "Error 500", "404 Not Found", "404 page", "HTTP 500", "500 - Internal server error", "Something went wrong"]) check(`[states] "${t}" still is`, states([text(t)]).error === "designed");
  check("[states] a frame named '500 Screen' still is", states([frame("500 Screen")]).error === "designed");
}

// ---- a text in several colours is judged part by part (#315)
{
  type Runs = NonNullable<NodeInput["runs"]>;
  const solid = (color: string) => ({ type: "solid" as const, color });
  const gradient = { type: "gradient" as const, kind: "GRADIENT_LINEAR" as const, stops: [{ pos: 0, color: "#ffffff" }, { pos: 1, color: "#eeeeee" }] };
  const part = (text: string, color?: string, extra: Partial<Runs[number]> = {}, size = 14): Runs[number] => ({ text, font: { size, ...(color ? { color } : {}) }, ...extra });
  const mixed = (runs: Runs, extra: Partial<NodeInput> = {}): NodeInput => ({ id: "63:2", type: "TEXT", name: "Label", text: runs.map((r) => r.text).join(""), autoResize: "width_and_height", font: runs[0]?.font ?? {}, runs, ...extra });
  const on = (n: NodeInput, fill = "#ffffff") => audit(g4([{ id: "63:1", type: "FRAME", name: "Checkout", fills: [solid(fill)], children: [n] }], "Checkout"), { platform: "web" });
  const low = (runs: Runs, extra?: Partial<NodeInput>) => codes(on(mixed(runs, extra)), "low-contrast");
  const eye = (runs: Runs) => codes(on(mixed(runs)), "contrast-manual");
  const white = low([part("Total ", "#000000"), part("due now", "#ffffff")]);
  check("[runs] black then white on white: the white part is reported, by its words", white.length === 1 && white[0]?.ratio === 1 && white[0].severity === "warning" && /on the part "due now"/.test(white[0].message));
  check("[runs] a correct text in two colours reports nothing", low([part("Total ", "#000000"), part("due", "#b00020")]).length === 0 && eye([part("Total ", "#000000"), part("due", "#b00020")]).length === 0);
  const three = low([part("a1", "#000000"), part("b2", "#bbbbbb"), part("c3", "#ffffff")]);
  check("[runs] two failing parts are one finding: the worst first, the other named", three.length === 1 && three[0]?.ratio === 1 && /on the part "c3".*also "b2" 1\.92:1/.test(three[0].message));
  check("[runs] each part by its own size: #888888 passes at 28px and fails at 14px", low([part("Big", "#888888", {}, 28), part("small", "#000000")]).length === 0 && low([part("Big", "#000000", {}, 28), part("small", "#888888")]).length === 1);
  check("[runs] a part's opacity counts with the layer's", low([part("a", "#000000"), part("b", "#333333")], { opacity: 0.4 }).length === 1);
  check("[runs] spaces in another colour, and a transparent part, are no finding", low([part("Total", "#000000"), part(" \n", "#ffffff"), part("x", "#ffffff00")]).length === 0);
  const g = eye([part("Total ", "#000000"), part("due", undefined, { fills: [gradient] })]);
  check("[runs] a part painted with a gradient → check by eye, naming the part", g.length === 1 && /"due"/.test(g[0]?.message ?? "") && low([part("Total ", "#000000"), part("due", undefined, { fills: [gradient] })]).length === 0);
  check("[runs] …an image too; not one under an opaque solid", eye([part("a", "#000000"), part("b", undefined, { fills: [{ type: "image" }] })]).length === 1 && eye([part("a", "#000000"), part("b", "#222222", { fills: [gradient, solid("#222222")] })]).length === 0);
  check("[runs] …and the plain part beside it is still measured", low([part("a", "#ffffff"), part("b", undefined, { fills: [gradient] })]).length === 1);
  const stack = low([part("a", "#000000"), part("b", "#ffffff80", { fills: [solid("#000000"), solid("#ffffff80")] })]);
  check("[runs] stacked solids are measured together (#808080, 3.95:1), not by the top one", stack.length === 1 && Math.abs((stack[0]?.ratio ?? 0) - 3.95) < 0.05 && /#808080/.test(stack[0]?.message ?? ""));
  check("[runs] an export from before runs[].fills: a part with no colour stated is not guessed", low([part("a", "#000000"), part("b")]).length === 0 && eye([part("a", "#000000"), part("b")]).length === 0);
  const grey = (fills?: Runs[number]["fills"]): Runs => [part("Big", "#888888", {}, 32), part("less big", "#888888", fills ? { fills } : {}, 28)];
  check("[runs] a paint hidden under a solid makes no second colour", low(grey([solid("#000000"), solid("#888888")])).length === 0 && low(grey()).length === 0);
  check("[runs] …nor does the same colour made of a see-through solid on an opaque one", low([part("Big", "#7f7f7f", {}, 32), part("less big", "#00000080", { fills: [solid("#ffffff"), solid("#00000080")] }, 28)]).length === 0);
  check("[runs] …nor a part whose colour an older export does not state", low([...grey(), part("?")]).length === 0);
  // one colour in several formats: word for word what the same text without runs gives
  const bare = (n: NodeInput) => { const { runs: _, ...rest } = n; return rest as NodeInput; };
  const same = (n: NodeInput): boolean => ["low-contrast", "contrast-manual"].every((c) => JSON.stringify(codes(on(n), c as "low-contrast")) === JSON.stringify(codes(on(bare(n)), c as "low-contrast")));
  check("[runs] one colour in bold and regular is judged as before", ["#bbbbbb", "#000000", "#ffffff"].every((c) => same(mixed([part("Total ", c, { font: { size: 14, color: c, weight: "Bold" } }), part("due", c)]))));
  // …and at its strictest part, when the parts differ in size (#373)
  for (const [name, runs] of [["32px then 14px", [part("Big", "#888888", {}, 32), part("small", "#888888")]], ["14px then 32px", [part("small", "#888888"), part("Big", "#888888", {}, 32)]]] as const) {
    const sizes = low([...runs]);
    check(`[sizes] #888888 on white, ${name}: one finding, on the small part at 4.5:1`, sizes.length === 1 && sizes[0]?.required === 4.5 && sizes[0].severity === "warning" && /on the part "small" \(normal text, #888888/.test(sizes[0].message) && !/also/.test(sizes[0].message));
  }
  check("[sizes] all large, or 18.66px bold beside large: 3:1 is enough", low([part("Big", "#888888", {}, 32), part("less", "#888888", {}, 24)]).length === 0 && low([part("Big", "#888888", {}, 32), part("bold", "#888888", { font: { size: 19, weightValue: 700, color: "#888888" } })]).length === 0);
  check("[sizes] …and one that fails at 3:1 too names no part", low([part("Big", "#bbbbbb", {}, 32), part("less", "#bbbbbb", {}, 24)]).every((f) => f.required === 3 && !/on the part/.test(f.message)) && low([part("Big", "#bbbbbb", {}, 32), part("less", "#bbbbbb", {}, 24)]).length === 1);
  check("[sizes] a small part that passes 4.5:1 is no finding", low([part("Big", "#666666", {}, 32), part("small", "#666666")]).length === 0);
  check("[sizes] a small part of spaces, or a transparent one, does not count", low([part(" \n", "#888888"), part("Big", "#888888", {}, 32), part(" ", "#888888")]).length === 0 && low([part("small", "#88888800"), part("Big", "#888888", {}, 32)]).length === 0);
  check("[sizes] a small part whose paint an older export does not state is not guessed", low([part("Big", "#888888", {}, 32), part("small")]).length === 0);
  check("[sizes] measured as it shows: black under #ffffff80 is #808080 in both parts", (() => { const fills = [solid("#000000"), solid("#ffffff80")]; const r = low([part("Big", "#ffffff80", { fills }, 32), part("small", "#ffffff80", { fills })]); return r.length === 1 && Math.abs((r[0]?.ratio ?? 0) - 3.95) < 0.05; })());
  const onPhoto = codes(audit(g4([{ id: "63:1", type: "FRAME", name: "Checkout", fills: [{ type: "image" }], children: [mixed([part("Big", "#888888", {}, 32), part("small", "#888888")])] }], "Checkout"), { platform: "web" }), "contrast-manual");
  check("[sizes] on a photo, the check by eye asks the small part's 4.5:1", onPhoto.length === 1 && /needs 4\.5:1/.test(onPhoto[0]?.message ?? ""));
  // only 700 and more is bold: Semi Bold of 18.66 to 24px is normal text (#462). #888888 on white is 3.54:1.
  const styled = (text: string, size: number, font: Partial<Runs[number]["font"]>): Runs[number] => part(text, "#888888", { font: { size, color: "#888888", ...font } });
  const needs = (size: number, font: Partial<Runs[number]["font"]>): number[] => codes(on({ id: "63:2", type: "TEXT", name: "Label", text: "Label", autoResize: "width_and_height", font: { size, color: "#888888", ...font } }), "low-contrast").map((f) => f.required ?? 0);
  const normal = (font: Partial<Runs[number]["font"]>, size = 20): boolean => JSON.stringify(needs(size, font)) === "[4.5]";
  const large = (font: Partial<Runs[number]["font"]>, size = 20): boolean => needs(size, font).length === 0;
  for (const weight of ["Semi Bold", "SemiBold", "Semibold Italic", "Semi-Bold", "Demi Bold", "DemiBold", "Demi Bold Oblique", "Condensed Semi Bold", "Semi Bold Condensed"]) {
    check(`[bold] 20px "${weight}" needs 4.5:1, with its number or without`, normal({ weight, weightValue: 600 }) && normal({ weight }));
  }
  for (const [weight, weightValue] of [["Bold", 700], ["Bold Italic", 700], ["Extra Bold", 800], ["ExtraBold Italic", 800], ["Ultra Bold", 800], ["Black", 900], ["Heavy", 900], ["Extra Black", 950], ["Condensed Bold", 700], ["Bold Condensed", 700], ["Semi Condensed Bold", 700]] as const) {
    check(`[bold] 20px "${weight}" needs 3:1, with its number or without`, large({ weight, weightValue }) && large({ weight }));
  }
  check("[bold] Regular and Medium need 4.5:1, and so does a font that states no weight", normal({ weight: "Regular", weightValue: 400 }) && normal({ weight: "Medium" }) && normal({}));
  check("[bold] a variable font goes by its number, not by the name it started from", normal({ weight: "Bold", weightValue: 650 }) && large({ weight: "Semi Bold", weightValue: 720 }) && normal({ weight: "Bold", variationSettings: { wght: 650 } }) && large({ weight: "Regular", variationSettings: { wght: 700 } }) && normal({ weight: "Bold", weightValue: 699 }));
  check("[bold] 24px and more is large at any weight; bold counts from 18.66px", large({ weight: "Semi Bold", weightValue: 600 }, 24) && large({ weight: "Regular", weightValue: 400 }, 24) && normal({ weight: "Semi Bold", weightValue: 600 }, 23.9) && large({ weight: "Bold", weightValue: 700 }, 18.66) && normal({ weight: "Bold", weightValue: 700 }, 18.6));
  const semi = styled("semi", 20, { weight: "Semi Bold", weightValue: 600 }), bold = styled("bold", 20, { weight: "Bold", weightValue: 700 });
  for (const [name, runs] of [["Semi Bold then Bold", [semi, bold]], ["Bold then Semi Bold", [bold, semi]]] as const) {
    const r = low([...runs]);
    check(`[bold] 20px ${name}: one finding, on the Semi Bold part at 4.5:1`, r.length === 1 && r[0]?.required === 4.5 && /on the part "semi" \(normal text, #888888/.test(r[0].message) && !/also/.test(r[0].message));
  }
  check("[bold] …none when the Semi Bold part is only spaces", low([bold, styled(" ", 20, { weight: "Semi Bold", weightValue: 600 })]).length === 0);
  check("[bold] …and in two colours each part goes by its own weight", low([{ ...bold, font: { ...bold.font, color: "#000000" } }, semi]).length === 1 && low([{ ...semi, font: { ...semi.font, color: "#000000" } }, bold]).length === 0);
  // a disabled variant is exempt, faded or not
  const inDisabled = (child: NodeInput) => audit(g4([{ id: "63:1", type: "FRAME", name: "Checkout", fills: [solid("#ffffff")], children: [{ id: "63:3", type: "INSTANCE", name: "Button", component: "Button", props: { State: "Disabled" }, children: [child] }] }], "Checkout"), { platform: "web" });

  // a whole text painted with a gradient or an image is checked by eye (#373)
  const whole = (fills: NonNullable<NodeInput["fills"]>, color?: string, extra: Partial<NodeInput> = {}): NodeInput => ({ id: "63:2", type: "TEXT", name: "Label", text: "Welcome", autoResize: "width_and_height", font: { size: 14, ...(color ? { color } : {}) }, fills, ...extra });
  const both = (n: NodeInput) => ({ eye: codes(on(n), "contrast-manual"), low: codes(on(n), "low-contrast") });
  const quiet = (n: NodeInput): boolean => both(n).eye.length + both(n).low.length === 0;
  for (const [name, paint] of [["gradient", gradient], ["image", { type: "image" as const }]] as const) {
    const r = both(whole([paint]));
    check(`[whole] a text painted with one ${name} → check by eye, as a whole`, r.eye.length === 1 && r.eye[0]?.severity === "info" && /is painted with.*needs 4\.5:1/.test(r.eye[0].message) && !/part/.test(r.eye[0].message) && r.low.length === 0);
  }
  check("[whole] …needs 3:1 when it is large", /needs 3:1/.test(both(whole([gradient], undefined, { font: { size: 32 } })).eye[0]?.message ?? ""));
  const formats = both({ ...mixed([part("Big", undefined, { fills: [gradient] }, 32), part("small", undefined, { fills: [gradient] })]), fills: [gradient] });
  check("[whole] …in several sizes: one finding, at the strictest", formats.eye.length === 1 && /is painted with.*needs 4\.5:1/.test(formats.eye[0]?.message ?? "") && formats.low.length === 0);
  const older = both({ ...mixed([part("Big", undefined, {}, 32), part("small")]), fills: [gradient] });
  check("[whole] …from an export before runs[].fills: read off the layer", older.eye.length === 1 && /needs 4\.5:1/.test(older.eye[0]?.message ?? ""));
  // 0.3.1 wrote a stack's bottom solid as each run's colour, and the stack on the layer alone
  const v031 = (fills: NonNullable<NodeInput["fills"]>, color: string) => both({ ...mixed([part("Big", color, {}, 32), part("small", color)]), fills });
  const covered = v031([solid("#888888"), solid("#000000")], "#888888"), pale = v031([solid("#000000"), solid("#888888")], "#000000"), graded = v031([solid("#888888"), gradient], "#888888");
  check("[whole] …and a stack from it is measured as it shows, not by its bottom colour", covered.low.length + covered.eye.length === 0 && pale.low.length === 1 && /on the part "small".*#888888/.test(pale.low[0]?.message ?? "") && graded.eye.length === 1 && graded.low.length === 0);
  // a part's variable: on the run for one solid, on the paint that shows for a stack (#429)
  const ink = (color: string, name?: string): NonNullable<Runs[number]["fills"]>[number] => ({ ...solid(color), ...(name ? { tokens: { color: name } } : {}) });
  const boundOf = (first: Runs[number]): number => on(mixed([first, part("raw", "#222222")])).tokenBinding.color.bound - on(mixed([part("a", "#111111"), part("raw", "#222222")])).tokenBinding.color.bound;
  check("[runs] a part counts as bound by its own variable, a stack by its top solid's", boundOf(part("a", "#111111", { tokens: { fills: "ink" } })) === 1 && boundOf(part("a", "#111111", { fills: [ink("#eeeeee"), ink("#111111", "ink")] })) === 1 && boundOf(part("a", "#111111", { fills: [ink("#eeeeee", "ink"), ink("#111111")] })) === 0);
  check("[runs] …and a fully transparent solid on top is not the one that shows", boundOf(part("a", "#111111", { fills: [ink("#111111", "ink"), ink("#eeeeee00")] })) === 1 && boundOf(part("a", "#111111", { fills: [ink("#111111"), ink("#eeeeee00", "ink")] })) === 0);
  // Figma keeps the layer's old paint when every part is recoloured on its own (seen live)
  const left = (fills: NonNullable<NodeInput["fills"]>, second: number) => both({ ...mixed([part("Big", "#888888", {}, 32), part("other", "#888888", {}, second)]), fills });
  check("[whole] a paint left over on the layer is not what the parts show", [[gradient], [solid("#000000"), gradient], [solid("#000000")]].every((fills) => { const large = left(fills, 28), small = left(fills, 14); return large.eye.length + large.low.length === 0 && small.eye.length === 0 && small.low.length === 1; }));
  const broken = (extra: Record<string, unknown>) => both({ ...whole([], "#cccccc"), ...extra });
  check("[whole] runs that cannot be read leave the layer's own colour to judge", [[null], [{}]].every((runs) => broken({ runs }).low.length === 1));
  check("[whole] a paint with no type is not taken for a gradient", [["#cccccc"], [{ color: "#cccccc" }]].every((fills) => { const r = broken({ fills }); return r.eye.length === 0 && r.low.length === 1; }));
  check("[whole] a gradient under an opaque solid does not show: the solid is measured", quiet(whole([gradient, solid("#222222")], "#222222")) && both(whole([gradient, solid("#bbbbbb")], "#bbbbbb")).low.length === 1 && both(whole([gradient, solid("#bbbbbb")], "#bbbbbb")).eye.length === 0);
  const over = both(whole([solid("#ffffff"), gradient], "#ffffff"));
  check("[whole] a gradient over a solid: by eye, and the covered solid is not measured", over.eye.length === 1 && over.low.length === 0);
  check("[whole] a hidden or fully transparent gradient is not there", quiet(whole([solid("#000000"), { ...gradient, visible: false }], "#000000")) && quiet(whole([solid("#000000"), { ...gradient, opacity: 0 }], "#000000")));
  check("[whole] blank or invisible text painted with a gradient is no finding", quiet(whole([gradient], undefined, { text: " \n" })) && quiet(whole([gradient], undefined, { opacity: 0 })) && quiet(whole([gradient], undefined, { hidden: true })));
  check("[whole] in a disabled variant, neither the gradient nor the small part is a finding", [whole([gradient]), mixed([part("Big", "#888888", {}, 32), part("small", "#888888")])].every((n) => { const r = inDisabled(n); return codes(r, "contrast-manual").length + codes(r, "low-contrast").length === 0; }));
  const odd: unknown = [null, { text: "a" }, { text: "b", font: { color: "#ffffff" }, fills: "x" }];
  check("[runs] runs that are not whole are read as far as they go, not a crash", on(mixed([part("a", "#000000")], { runs: odd as Runs })).findings.length >= 0);
}

// The report's top-level keys, in three places: what audit() returns, the header comment of audit.ts (which calls
// itself the only schema) and the list in the audit-design skill (#561: the header had lost crossFile, gridAssumed,
// gridMismatch and nodeIds).
console.log("\naudit \u2014 the report's top-level keys, wherever they are listed:");
{
  const ROOT = path.join(import.meta.dirname, "..");
  const login = readFixture(path.join(import.meta.dirname, "fixtures", "audit", "flawed-login.json"), isScreenExport);
  // An override that matches nothing, so the one optional key is written too.
  const written = Object.keys(audit({ doc: login, label: "Login" }, { platform: "ios", overrides: [{ code: "missing-font", severity: "warning", reason: "fonts are licensed", decidedBy: "user" }] }));
  const plain = Object.keys(audit({ doc: login, label: "Login" }, { platform: "ios" }));
  const src = fs.readFileSync(path.join(ROOT, "design-to-code", "audit.ts"), "utf8");
  const header = src.slice(src.indexOf("// Returns ONE object, whose full shape is"), src.indexOf("// There is no \x60exportedAt\x60"));
  const inHeader = [...header.matchAll(/^\/\/ {3}([A-Za-z]+) /gm)].map((m) => m[1] ?? "");
  const skill = fs.readFileSync(path.join(ROOT, "claude-plugin", "skills", "audit-design", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  const listed = /The JSON's top level is \x60\{([^}]*)\}\x60 \(plus \x60([A-Za-z]+)\x60 when/.exec(skill);
  const inSkill = listed ? [...(listed[1] ?? "").split(",").map((k) => k.trim()), listed[2] ?? ""] : [];
  const diff = (a: string[], b: string[]): string => { const d = [...a.filter((k) => !b.includes(k)).map((k) => "-" + k), ...b.filter((k) => !a.includes(k)).map((k) => "+" + k)]; return d.length ? " (" + d.join(" ") + ")" : ""; };
  check("audit() writes its optional key only when an override was not applied (" + written.length + " keys, " + plain.length + " without)", written.length > 10 && written.filter((k) => !plain.includes(k)).join() === "overridesUnmatched");
  check("the header comment of audit.ts names every key written, in the order written, and no other" + diff(written, inHeader), inHeader.join() === written.join());
  check("the audit-design skill lists the same keys" + diff(written, inSkill), [...inSkill].sort().join() === [...written].sort().join());
  // The shipped script is a bundle without its source's comments: the skill must not send a reader to one.
  const shipped = fs.readFileSync(path.join(ROOT, "claude-plugin", "scripts", "audit.js"), "utf8");
  check("the skill does not point at a header comment the shipped audit.js does not have", !/header comment of \x60audit\.js\x60/.test(skill) || shipped.includes("Returns ONE object, whose full shape is"));
}

report();

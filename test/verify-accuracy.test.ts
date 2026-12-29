// Verify accuracy: what the compare judges and what it only lists. Expectations come from the real `buildExpectation`
// over plugin-shaped screen exports (test/fixtures.ts, invented names): font.case lower-case ("title", "upper", "small_caps"), lineHeight {value, unit},
// autoResize lower-case, fills bound to a state token, reactions[].actions[]. Measurements are the probe's shape
// ({nodeId, styles, states.<s>.styles, matchedBy}); paintedBy / textTransform are the shipped probe's optional keys.
// Run with:  bun test/verify-accuracy.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { reportToMarkdown } from "../design-to-code/verify-report-md.ts";
import { compare } from "../design-to-code/verify-compare.ts";
import { buildExpectation } from "../design-to-code/verify-expect.ts";
import { publishStaged } from "../design-to-code/verify-run.ts";
import { isVerifyReport } from "../design-to-code/doc-guards.ts";
import type { ExpectInput, ExpectOptions } from "../design-to-code/verify-expect.ts";
import type { BuildIdentity, CodeInputs, FontDrawn, VerifyReport, FontSpec, IndexRow, JsonValue, MeasuredNode, MeasuredStyles, NotComparable, Plan, VerifyDelta, VerifyMeasured, VerifyReportV2, VerifySpec } from "../design-to-code/types.ts";
import { screenExport } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { check, report } from "./assert.ts";

const safe = (name: string, fn: () => boolean): boolean => { let r = false; try { r = fn(); } catch (e) { console.log(`    (threw: ${e instanceof Error ? e.message : String(e)})`); } return check(name, r); };

const FRAME = (children: NodeInput[]): NodeInput => ({ type: "FRAME", id: "1:1", name: "Orders", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children });
const doc = (children: NodeInput[]): ExpectInput => ({ doc: screenExport([FRAME(children)], { exportedAt: "2026-10-07T00:00:00Z", screen: "Orders", sourceFile: "Sample Kit" }), label: "Orders" });
const expect1 = (children: NodeInput[], opts?: ExpectOptions) => buildExpectation([doc(children)], opts);
const measured = (nodes: MeasuredNode[], extra?: Partial<VerifyMeasured>): VerifyMeasured => ({ measuredAt: "2026-10-07T01:00:00Z", renderer: "playwright-chromium", viewport: "1280x800", nodes, ...extra });
const node = (nodeId: string, styles: MeasuredStyles, extra?: Partial<MeasuredNode>): MeasuredNode => ({ nodeId, styles, matchedBy: "tag", ...extra });
const spec = (e: { nodes: VerifySpec[] }, id: string): VerifySpec | undefined => e.nodes.find((n) => n.nodeId === id);
const deltasOn = (r: VerifyReportV2, id: string, field: RegExp): VerifyDelta[] => r.deltas.filter((d) => d.nodeId === id && field.test(d.field));
const ncOn = (e: { notComparable: NotComparable[] }, id: string, field: string): NotComparable | undefined => e.notComparable.find((n) => n.nodeId === id && n.field === field);
const notes = (r: VerifyReportV2): string[] => r.probe.inputNotes || [];
const TXT: FontSpec = { family: "Inter", size: 14, color: "#333333", align: "left" };
const text = (id: string, name: string, t: string, font: FontSpec, extra: Partial<NodeInput> = {}): NodeInput => ({ type: "TEXT", id, name, text: t, font, ...extra });

// ---------------------------------------------------------------- what no check looks at is listed, never passed in silence
console.log("Design values nothing compares are listed:");
{
  const solid = (color: string) => ({ type: "solid" as const, color });
  const box = (id: string, extra: Partial<NodeInput>): NodeInput => ({ type: "FRAME", id, name: id, box: { x: 100, y: 50, w: 80, h: 40 }, ...extra });
  const run = (start: number, end: number, font: Partial<FontSpec>) => ({ start, end, text: "x", font: { ...TXT, ...font } });
  const e = expect1([
    box("8:1", { fills: [solid("#ffffff")], effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 4 }, radius: 12, spread: 0 }, { type: "layer_blur", radius: 3 }] }),
    box("8:2", { fills: [{ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#ff0000" }, { pos: 1, color: "#0000ff" }] }] }),
    box("8:3", { fills: [solid("#ffffff")], strokes: { colors: ["#333333"], weight: 1, dash: [4, 2] } }),
    text("8:4", "Slant", "a", { ...TXT, fontStyle: "italic", decoration: "underline" }),
    text("8:5", "Named slant", "a", { ...TXT, weight: "Bold Italic" }),
    text("8:6", "Mixed", "abc", TXT, { runs: [run(0, 1, {}), run(1, 2, { decoration: "strikethrough" }), run(2, 3, { fontStyle: "italic" })] as NonNullable<NodeInput["runs"]> }),
    box("8:7", { fills: [solid("#ffffff"), solid("#00000010")], strokes: { paints: [{ type: "gradient", kind: "GRADIENT_LINEAR" }], weight: 2 } }),
    text("8:11", "Run gradient", "abc", TXT, { runs: [run(0, 1, {}), { ...run(1, 3, {}), fills: [{ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#ff0000" }] }] }] as NonNullable<NodeInput["runs"]> }),
    // right as it is: one solid, one solid border, an exported file (its shadow and gradient are in the file)
    box("8:8", { fills: [solid("#ffffff")], strokes: { colors: ["#333333"], weight: 1 } }),
    text("8:9", "Plain", "a", TXT, { fills: [solid("#333333")] }),
    box("8:10", { type: "VECTOR", asset: "assets/a.svg", fills: [{ type: "gradient", kind: "GRADIENT_LINEAR" }], effects: [{ type: "drop_shadow", radius: 2 }] }),
  ]);
  const listed = (id: string): string => e.notComparable.filter((n) => n.nodeId === id).map((n) => `${n.field}=${String(n.value)}`).join("; ");
  const is = (label: string, id: string, want: string): void => { check(`${label} (${listed(id)})`, listed(id) === want); };
  is("[uncompared] a shadow and a blur", "8:1", "drop shadow=0 4 12 0 #00000040; layer blur=3");
  is("[uncompared] a gradient, with its colours", "8:2", "gradient fill=#ff0000 → #0000ff");
  is("[uncompared] a dashed border", "8:3", "dashed stroke=4,2");
  is("[uncompared] italics and an underline", "8:4", "italic=italic; text decoration=underline");
  is("[uncompared] italics only the style's name states", "8:5", "italic=italic");
  is("[uncompared] a run in the middle", "8:6", "italic=italic; text decoration=strikethrough");
  is("[uncompared] a gradient on one run", "8:11", "gradient fill=#ff0000");
  is("[uncompared] a second solid and a gradient border", "8:7", "stacked fill=#00000010; gradient stroke=null");
  check("[uncompared] a plain box, a plain text and an exported file list nothing", ["8:8", "8:9", "8:10"].every((id) => listed(id) === ""));
  const was: VerifyDelta = { severity: "high", nodeId: "8:7", name: "8:7", field: "background", expected: "#ffffffff", actual: "#000000ff" };
  const now = compare(e, measured([node("8:7", { backgroundColor: "#ffffff" })]), { against: { file: "r.json", report: Object.assign({}, compare(e, measured([])), { deltas: [was] }) as VerifyReport } });
  check(`[uncompared] a fixed background beside a listed fill counts as fixed, not as excluded (${JSON.stringify(now.against?.deltas)})`, now.against?.deltas?.fixed === 1 && now.against.deltas.nowUnverifiable === undefined);
}

{
  const e = expect1([text("7:1", "One", "a", TXT), text("7:2", "Two", "b", TXT), text("7:3", "Three", "c", TXT)]);
  const drawn = (id: string, family: string | null): MeasuredNode => node(id, { fontFamily: "Inter, serif", fontDrawn: family === null ? null : { family, why: "missing" } });
  const rows = compare(e, measured([drawn("7:1", "Times"), drawn("7:2", "Arial"), drawn("7:3", null)])).unverifiable.filter((u) => u.field === "font-family");
  // (…and that alone keeps the page from passing, whatever the widths are, unless the font is no fault of it)
  const said = (why: FontDrawn["why"], fine?: FontDrawn["fine"]): string => { const r = compare(e, measured(["7:1", "7:2", "7:3"].map((id) => node(id, { fontFamily: "Inter, serif", fontDrawn: { family: "Times", why, ...(fine ? { fine } : {}) } })))); return r.why.filter((w) => /design's font/.test(w)).join("; ") || "nothing"; };
  for (const [what, got, want] of [["missing", said("missing"), /^3 text\(s\) are not drawn with the design's font inter but with Times: the page declares no @font-face/i], ["still loading", said("loading"), /^3 text\(s\) .* still loading .* measure again$/], ["without these signs", said("missing", "signs"), /^nothing$/], ["the system's own cut", said("missing", "system"), /^nothing$/]] as const)
    check(`[verdict] what keeps a page from passing, its font ${what} (got ${got})`, want.test(got));
  check(`a font no text could be drawn with: one row, with the count and every font drawn instead (${rows.map((r) => r.why).join(" | ")})`, rows.length === 1 && /and 1 more are drawn with Times, Arial:/.test(rows[0]?.why ?? ""));
}

console.log("Extra characters after the designed words:");
{
  const e = expect1([text("9:1", "Count", "25", TXT), text("9:2", "Sort", "Name", TXT), text("9:3", "Grade", "A", TXT)]);
  const sev = (id: string, built: string): string => deltasOn(compare(e, measured([node(id, { text: built })])), id, /^text$/).map((d) => d.severity).join() || "none";
  const all = (id: string, want: string, ...built: string[]): boolean => built.every((b) => { const s = sev(id, b); if (s !== want) console.log(`    '${b}': ${s}`); return s === want; });
  check("[extra] a sign that changes the value or the words is a copy change: high", all("9:1", "high", "25%", "25 %", "25+", "25°", "25€", "25×", "25①", "250") && all("9:2", "high", "Name:", "Name*", "Name…", "Name™") && all("9:3", "high", "A+"));
  check("[extra] an icon beside the words: low", all("9:2", "low", "Name▲", "Name ↑", "Name ›", "Name \ue5cf", "Name ✓", "Name 🔥", "Name +", "Name ×") && all("9:1", "low", "25▲", "25 ↑"));
  check("[extra] the designed words alone: nothing", sev("9:1", "25") === "none" && sev("9:2", "Name") === "none");
}

// ---------------------------------------------------------------- text-case: the RENDERED strings
console.log("Figma's text case and CSS text-transform: compare what each side renders:");
{
  const e = expect1([
    text("2:1", "Notes", "shipping notes", { ...TXT, case: "title" }),
    text("2:2", "Count", "NO. of items", { ...TXT, case: "title" }),
    text("2:3", "Save", "save", { ...TXT, case: "upper" }),
    text("2:4", "Badge", "new", { ...TXT, case: "small_caps" }),
    text("2:5", "Plain", "Order Total", TXT),
    // a fixed-width text (the width gate): ink width compared only once the copy matches
    text("2:6", "Label", "delivery date", { ...TXT, case: "title" }, { autoResize: "height", box: { w: 200, h: 20 }, renderBox: { x: 116, y: 74, w: 88, h: 11 } }),
  ]);
  safe("[text-case] expect: the stored string stays in `text`, the case travels as textCase (title / upper)", () =>
    spec(e, "2:1")?.text === "shipping notes" && spec(e, "2:1")?.textCase === "title" && spec(e, "2:3")?.textCase === "upper");
  safe("[text-case] expect: no textCase on a text without a case", () => spec(e, "2:5")?.textCase === undefined);
  safe("[text-case] expect: small caps → no textCase, one notComparable 'text case' row (font-variant)", () =>
    spec(e, "2:4")?.textCase === undefined && /small caps \(font-variant\) not compared/.test(ncOn(e, "2:4", "text case")?.why ?? ""));
  const run = (id: string, styles: MeasuredStyles): VerifyDelta[] => deltasOn(compare(e, measured([node(id, styles)])), id, /^text$/);
  safe("[text-case] built 'Shipping Notes', no transform reported → 0 text deltas (the build typed the rendered string)", () => run("2:1", { text: "Shipping Notes" }).length === 0);
  safe("[text-case] built 'shipping notes' + text-transform capitalize → 0 (CSS renders 'Shipping Notes')", () => run("2:1", { text: "shipping notes", textTransform: "capitalize" }).length === 0);
  safe("[text-case] built 'shipping notes', no transform reported → 0 (the stored string: either form passes unaided)", () => run("2:1", { text: "shipping notes" }).length === 0);
  safe("[text-case] built 'shipping notes' + transform none → 1 LOW naming both renderings and the stored strings", () => {
    const d = run("2:1", { text: "shipping notes", textTransform: "none" });
    const n = d[0]?.note ?? "";
    return d.length === 1 && d[0]?.severity === "low" && d[0].expected === "Shipping Notes" && d[0].actual === "shipping notes"
      && /renders 'Shipping Notes'/.test(n) && /stored 'shipping notes'/.test(n) && /text-transform none/.test(n);
  });
  // Figma TITLE lower-cases the rest ("NO. of" → "No. Of"); CSS capitalize keeps it ("NO. of" → "NO. Of")
  safe("[text-case] 'NO. of items' title vs built 'No. of items' (no transform) → one LOW (designed renders 'No. Of Items')", () => {
    const d = run("2:2", { text: "No. of items" });
    return d.length === 1 && d[0]?.severity === "low" && d[0].expected === "No. Of Items";
  });
  safe("[text-case] 'NO. of items' title vs built 'NO. of items' + capitalize → one LOW ('NO. Of Items' vs 'No. Of Items')", () => {
    const d = run("2:2", { text: "NO. of items", textTransform: "capitalize" });
    return d.length === 1 && d[0]?.severity === "low" && d[0].actual === "NO. Of Items";
  });
  safe("[text-case] upper: 'save' + uppercase → 0; 'SAVE' unaided → 0; 'Save' + none → one LOW", () =>
    run("2:3", { text: "save", textTransform: "uppercase" }).length === 0 && run("2:3", { text: "SAVE" }).length === 0
    && run("2:3", { text: "Save", textTransform: "none" }).length === 1);
  safe("[text-case] a real copy change under a case is still HIGH", () => run("2:1", { text: "Billing Notes", textTransform: "none" })[0]?.severity === "high");
  safe("[text-case] no case anywhere: a case-only difference keeps the low + text-transform hint", () => {
    const d = run("2:5", { text: "ORDER TOTAL" });
    return d.length === 1 && d[0]?.severity === "low" && /^differs only in case — check for a text-transform/.test(d[0].note ?? "");
  });
  safe("[text-case] width agrees: the rendered copy matches → the ink width is compared (no 'text differs' gap, no width delta)", () => {
    const r = compare(e, measured([node("2:6", { text: "Delivery Date", textBox: { x: 16, w: 88.5 } })]));
    return !r.fieldsNotMeasured.some((g) => g.nodeId === "2:6" && /text differs/.test(g.why)) && deltasOn(r, "2:6", /width|text/).length === 0;
  });
}

// ---------------------------------------------------------------- text-box: line box taller than the text box
console.log("a line box taller than its fixed text box:");
{
  const lh = (v: number): FontSpec => ({ ...TXT, lineHeight: { value: v, unit: "px" } });
  const e = expect1([
    text("3:1", "Description", "Remove this item from the order?", lh(28), { box: { w: 320, h: 24 }, renderBox: { x: 120, y: 80, w: 300, h: 17 } }),
    text("3:2", "Fits", "Fits in its box", lh(20), { box: { w: 320, h: 24 }, renderBox: { x: 120, y: 80, w: 100, h: 17 } }),
    text("3:3", "Hug height", "Grows with its lines", lh(28), { autoResize: "height", box: { w: 320, h: 24 }, renderBox: { x: 120, y: 80, w: 140, h: 17 } }),
  ]);
  const row = ncOn(e, "3:1", "text box height");
  safe("[text-box] 28px line in a fixed 24px box → notComparable 'text box height' = 24, naming 28 and 24 and the build's choice", () =>
    !!row && row.value === 24 && /28px/.test(row.why) && /24px/.test(row.why) && /line-height 28/.test(row.why) && /TEXT height is not compared/.test(row.why));
  safe("[text-box] 20px line in a 24px box → no row", () => ncOn(e, "3:2", "text box height") === undefined);
  safe("[text-box] hug height (autoResize height) → no row", () => ncOn(e, "3:3", "text box height") === undefined);
  safe("[text-box] compare: a line-height delta on that node carries the same note", () => {
    const d = deltasOn(compare(e, measured([node("3:1", { lineHeight: 24 })])), "3:1", /^line-height$/);
    return d.length === 1 && /taller than the fixed text box/.test(d[0]?.note ?? "");
  });
}

// ---------------------------------------------------------------- states: misplaced / unused states
console.log("states beside styles, and states on a node whose design draws none:");
{
  const e = expect1([
    { type: "FRAME", id: "4:1", name: "Row", fills: [{ type: "solid", color: "#46464f", tokens: { color: "Backgrounds/Row Hover" } }], box: { x: 100, y: 100, w: 600, h: 48 } },
    { type: "INSTANCE", id: "4:2", name: "Header Button", fills: [{ type: "solid", color: "#121319" }], box: { x: 100, y: 60, w: 120, h: 36 } },
  ]);
  safe("[states] expect: the row is drawn hovered (own), the button is not", () => spec(e, "4:1")?.drawnState === "hover" && spec(e, "4:2")?.drawnState === undefined);
  // the hover block INSIDE styles (the misplaced-state shape) — never read
  const misplaced = node("4:1", { backgroundColor: "rgb(18, 19, 25)", width: 600, height: 48, x: 0, y: 50 });
  const styles = misplaced.styles;
  if (styles) styles.states = { hover: { styles: { backgroundColor: "rgb(70, 70, 79)" } } };
  const r = compare(e, measured([misplaced]));
  safe("[states] styles.states → listed as an unknown key with the hint 'nodes[].states (beside styles, not inside)'", () =>
    r.probe.unknownKeys.some((k) => k.key === "states" && k.canonical === "nodes[].states (beside styles, not inside)"));
  safe("[states] …and never read: the row's hover background is still not measured (the drawnState gap stays)", () =>
    r.fieldsNotMeasured.some((g) => g.nodeId === "4:1" && g.field === "background" && /hover/.test(g.why)) && deltasOn(r, "4:1", /background/).length === 0);
  safe("[states] any node-level key inside styles is listed with its place (styles.fillSource); free-text styles.note is tolerated", () => {
    const r3 = compare(e, measured([node("4:2", { backgroundColor: "rgb(18, 19, 25)", fillSource: "element", note: "matched by its label" })]));
    return r3.probe.unknownKeys.some((k) => k.key === "fillSource" && k.canonical === "nodes[].fillSource (beside styles, not inside)") && !r3.probe.unknownKeys.some((k) => k.key === "note");
  });
  safe("[states] the markdown names the canonical place", () => /`states`.*nodes\[\]\.states \(beside styles, not inside\)/.test(reportToMarkdown(r)));
  // states measured on a node whose design draws no state (an agent hovered a header button)
  const r2 = compare(e, measured([node("4:2", { backgroundColor: "rgb(18, 19, 25)" }, { states: { hover: { styles: { backgroundColor: "rgb(1, 2, 3)" } } } })]));
  safe("[states] states on a non-drawn spec → one input note, not compared (no background delta from the hover value)", () =>
    notes(r2).some((n) => /^states\.hover measured on 1 node\(s\) whose design draws no hover state — not compared/.test(n)) && deltasOn(r2, "4:2", /background/).length === 0);
  safe("[states] …and one Inferred row (undrawn-state, the node, state hover)", () =>
    (r2.inferred || []).length === 1 && r2.inferred?.[0]?.kind === "undrawn-state" && r2.inferred[0].nodeId === "4:2" && r2.inferred[0].state === "hover");
}

// ---------------------------------------------------------------- painted-by: compare: who paints the background
console.log("a transparent element whose background another element paints:");
{
  const e = expect1([{ type: "FRAME", id: "5:1", name: "Cell", fills: [{ type: "solid", color: "#46464f", tokens: { color: "Backgrounds/Row Hover" } }], box: { x: 100, y: 100, w: 200, h: 48 } }]);
  const hovered = (styles: MeasuredStyles): MeasuredNode => node("5:1", { backgroundColor: "rgb(18, 19, 25)", width: 200, height: 48, x: 0, y: 50 }, { states: { hover: { styles } } });
  const bg = (styles: MeasuredStyles): VerifyDelta[] => deltasOn(compare(e, measured([hovered(styles)])), "5:1", /^background$/);
  const TRANSPARENT = "rgba(0, 0, 0, 0)";
  const r = compare(e, measured([hovered({ backgroundColor: TRANSPARENT, paintedBy: { backgroundColor: "rgb(70, 70, 79)", via: "ancestor", tag: "tr", depth: 1 } })]));
  safe("[painted-by] own rgba(0,0,0,0), paintedBy rgb(70,70,79) (= #46464f) → 0 background deltas", () => deltasOn(r, "5:1", /^background$/).length === 0);
  safe("[painted-by] …and one input note naming the painter", () => notes(r).some((n) => /paintedBy/.test(n) && /5:1 by its ancestor <tr>/.test(n)));
  safe("[painted-by] paintedBy rgb(1,2,3) → HIGH, actual = the painted colour, note 'painted by its <tr>'", () => {
    const d = bg({ backgroundColor: TRANSPARENT, paintedBy: { backgroundColor: "rgb(1, 2, 3)", via: "ancestor", tag: "tr", depth: 1 } });
    return d.length === 1 && d[0]?.severity === "high" && d[0].actual === "#010203ff" && /painted by its <tr>/.test(d[0].note ?? "");
  });
  safe("[painted-by] no paintedBy (a hand-written probe) → HIGH with actual transparent (its own colour)", () => {
    const d = bg({ backgroundColor: TRANSPARENT });
    return d.length === 1 && d[0]?.severity === "high" && d[0].actual === "transparent";
  });
  safe("[painted-by] a RESTING paintedBy never stands in for the hovered pass", () => {
    const m = node("5:1", { backgroundColor: TRANSPARENT, paintedBy: { backgroundColor: "rgb(70, 70, 79)", via: "ancestor", tag: "tr", depth: 1 } }, { states: { hover: { styles: { backgroundColor: TRANSPARENT } } } });
    return deltasOn(compare(e, measured([m])), "5:1", /^background$/).length === 1;
  });
  safe("[painted-by] a same-box child that paints → no delta", () => bg({ backgroundColor: TRANSPARENT, paintedBy: { backgroundColor: "#46464f", via: "child", tag: "div", depth: 1 } }).length === 0);
}

// ---------------------------------------------------------------- state-owner: expect: whose drawn state
console.log("the expectation records the OWNER of an inherited drawn state:");
{
  const e = expect1([{ type: "FRAME", id: "6:1", name: "Row", fills: [{ type: "solid", color: "#46464f", tokens: { color: "Backgrounds/Row Hover" } }], box: { x: 100, y: 100, w: 600, h: 48 },
    children: [
      { type: "FRAME", id: "6:2", name: "Actions", box: { x: 500, y: 108, w: 80, h: 32 }, children: [
        { type: "INSTANCE", id: "6:3", name: "Delete Button", fills: [{ type: "solid", color: "#292931" }], box: { x: 540, y: 108, w: 32, h: 32 } },
      ] },
    ] }]);
  safe("[state-owner] a control inside the hovered row → drawnStateFrom = the row's id (the owner), also through a wrapper", () =>
    spec(e, "6:3")?.drawnState === "hover" && spec(e, "6:3")?.drawnStateFrom === "6:1");
  safe("[state-owner] the row drawn in its own state → no drawnStateFrom (absent = itself)", () => spec(e, "6:1")?.drawnStateOwn === true && spec(e, "6:1")?.drawnStateFrom === undefined);
  safe("[state-owner] the why still names the owner by name", () => /inside 'Row'/.test(spec(e, "6:3")?.drawnStateWhy ?? ""));
}

// ---------------------------------------------------------------- inferred: Inferred, not designed
console.log("what the build does that the design never drew, listed and never graded:");
{
  const INDEX: { layers: IndexRow[] } = { layers: [{ id: "1:1", name: "Orders", file: "pages/Main/Orders__1_1.json", sourceFile: "Sample Kit" }] };
  const plan: Plan = { nodeId: "1:1", interactions: [{ nodeId: "7:2", trigger: "on_click", expect: "url" }] };
  const e = expect1([
    { type: "INSTANCE", id: "7:1", name: "Share", fills: [{ type: "solid", color: "#121319" }], box: { x: 100, y: 100, w: 80, h: 32 },
      reactions: [{ trigger: "on_click", actions: [{ type: "node", navigation: "overlay", destinationId: "9:9" }] }] },
    { type: "INSTANCE", id: "7:2", name: "Help Link", fills: [{ type: "solid", color: "#121319" }], box: { x: 200, y: 100, w: 80, h: 32 } },
  ], { index: INDEX, plan: { file: "design/plan/Orders__1_1.json", plan } });
  safe("[inferred] setup: one undesigned destination, one plan-declared interaction", () =>
    e.interactions.some((i) => i.nodeId === "7:1" && i.destinationExported === false) && e.interactions.some((i) => i.nodeId === "7:2" && i.source === "plan"));
  const base = [node("7:1", { backgroundColor: "#121319" }), node("7:2", { backgroundColor: "#121319" })];
  const agent: JsonValue = [{ nodeId: "7:2", state: "error", built: "an inline error under the field", why: "the design draws no error copy" }];
  const withRows = compare(e, Object.assign(measured(base), { inferred: agent }));
  const without = compare(e, measured(base));
  const inf = withRows.inferred || [];
  safe("[inferred] report.inferred: plan-declared + undesigned + agent row = 3", () =>
    inf.length === 3 && inf.some((x) => x.kind === "plan-interaction" && x.nodeId === "7:2") && inf.some((x) => x.kind === "undesigned-interaction" && x.nodeId === "7:1" && /9:9/.test(x.why))
    && inf.some((x) => x.kind === "agent" && x.state === "error" && x.name === "Help Link"));
  // the undesigned interaction is already in the headline's "1 undesigned" — counted once
  safe("[inferred] summary.inferred 3 (rows); the headline counts each thing once: '1 undesigned' + '· 2 inferred (not designed; the 1 undesigned … counted above)'", () =>
    withRows.summary.inferred === 3 && /, 1 undesigned of 2 · /.test(withRows.headline)
    && / · 2 inferred \(not designed; the 1 undesigned interaction\(s\) are counted above\)/.test(withRows.headline) && !/ · 3 inferred/.test(withRows.headline));
  safe("[inferred] markdown: '## Inferred, not designed (3)' with the best-practice line, after 'Interactions not graded'", () => {
    const md = reportToMarkdown(withRows);
    const at = md.indexOf("## Inferred, not designed (3)");
    return at > 0 && md.indexOf("## Interactions not graded") < at && /judged against best practice and the design's intent, never 'matched'/.test(md);
  });
  safe("[inferred] never the verdict: verdict and why[] identical with and without the agent rows", () =>
    withRows.verdict === without.verdict && JSON.stringify(withRows.why) === JSON.stringify(without.why) && !withRows.why.some((w) => /inferred/i.test(w)));
  safe("[inferred] the evidence file's inferred[] counts too (compare opts.inferred)", () =>
    (compare(e, measured(base), { inferred: agent }).inferred || []).filter((x) => x.kind === "agent").length === 1);
  safe("[inferred] a malformed agent row (no built) → an input note, not a row; a non-list → a note", () => {
    const r = compare(e, Object.assign(measured(base), { inferred: [{ state: "empty" }] }), { inferred: { state: "x" } });
    return (r.inferred || []).every((x) => x.kind !== "agent") && notes(r).some((n) => /inferred\[0\] is not \{nodeId\?, state, built, why\?\}/.test(n))
      && notes(r).some((n) => /inferred is not a list/.test(n));
  });
  safe("[inferred] an agent row naming a node in the expectation → no unknown-id note", () => !notes(withRows).some((n) => /node id\(s\) not in this expectation/.test(n)));
  safe("[inferred][queued] agent rows whose nodeId matches no spec → ONE input note naming them (rows still listed)", () => {
    const r = compare(e, Object.assign(measured(base), { inferred: [{ nodeId: "99:1", state: "empty", built: "an empty list" }, { nodeId: "99:2", state: "error", built: "a toast" }] }), { inferred: [{ nodeId: "99:1", state: "x", built: "y" }] });
    const hits = notes(r).filter((n) => /inferred\[\] row\(s\) name 2 node id\(s\) not in this expectation: 99:1, 99:2/.test(n));
    return hits.length === 1 && (r.inferred || []).filter((x) => x.kind === "agent").length === 3;
  });
  safe("[inferred] measured.inferred is a known top-level key (not listed as unknown)", () => !(withRows.probe.unknownTopLevelKeys || []).some((k) => k.key === "inferred"));
}

// ---------------------------------------------------------------- illustrative: the reference is illustrative
console.log("a plan deviation that marks the reference PNG illustrative:");
{
  const e = expect1([{ type: "FRAME", id: "8:1", name: "Chart", fills: [{ type: "solid", color: "#121319" }], box: { x: 100, y: 100, w: 400, h: 200 } }]);
  const m = measured([node("8:1", { backgroundColor: "#ffffff" })]);
  const plan: Plan = { nodeId: "1:1", deviations: [{ nodeId: "8:1", field: "reference", designed: "a sample chart", built: "the live chart", reason: "the designer drew placeholder data" }] };
  const withDev = compare(e, m, { plan: { now: { file: "design/plan/Orders__1_1.json", plan, choice: "only" } } });
  const plain = compare(e, m, { plan: { now: { file: "design/plan/Orders__1_1.json", plan: { nodeId: "1:1" }, choice: "only" } } });
  safe("[illustrative] report.visual.illustrative: one row {nodeId, reason}", () =>
    withDev.visual.illustrative?.length === 1 && withDev.visual.illustrative[0]?.nodeId === "8:1" && withDev.visual.illustrative[0].reason === "the designer drew placeholder data");
  safe("[illustrative] the VISUAL line says so; an input note names the plan", () =>
    /\(the plan marks the reference illustrative for 1 node\(s\)\)$/.test(withDev.visual.headline) && notes(withDev).some((n) => /Orders__1_1\.json marks the reference PNG illustrative/.test(n)));
  safe("[illustrative] never waives: deltas, counts and verdict identical to the run without it", () =>
    JSON.stringify(withDev.summary) === JSON.stringify(plain.summary) && withDev.verdict === plain.verdict && withDev.deltas.length === plain.deltas.length && withDev.deltas.every((d) => !d.accepted));
}

// ---------------------------------------------------------------- the same build served
console.log("the same build served, publish, limits:");
{
  // the first --compare after the upgrade — the new report also hashes a mapped module the previous one never
  // recorded. Only the files BOTH hashed say whether the code changed.
  const e = expect1([{ type: "FRAME", id: "9:1", name: "Panel", fills: [{ type: "solid", color: "#121319" }], box: { x: 100, y: 100, w: 400, h: 200 } }]);
  const build: BuildIdentity = { url: "http://127.0.0.1:4173/", mode: "static", assets: 3, assetsSha256: "b1", gitHead: "a".repeat(40), gitDirty: false };
  const m = measured([node("9:1", { backgroundColor: "#121319" })], { build });
  const code = (files: Record<string, string | null>): CodeInputs => ({ plan: "design/plan/Orders__1_1.json", files, gitHead: "a".repeat(40) });
  const asPrev = (r: VerifyReportV2): VerifyReport => { const v: unknown = JSON.parse(JSON.stringify(r)); if (!isVerifyReport(v)) throw new Error("not a report"); return v; };
  const prev = asPrev(compare(e, m, { code: code({ "src/Orders.tsx": "h1" }) }));
  const upgraded = compare(e, m, { code: code({ "src/Orders.tsx": "h1", "src/shell/Shell.tsx": "s1" }), against: { file: "prev.report.json", report: prev } });
  safe("same build, the same hash for every file both reports recorded, plus a newly hashed mapped module → no 'SAME BUILD SERVED'", () =>
    upgraded.against?.sameBuild === true && !/SAME BUILD SERVED/.test(upgraded.headline));
  const edited = compare(e, m, { code: code({ "src/Orders.tsx": "h2", "src/shell/Shell.tsx": "s1" }), against: { file: "prev.report.json", report: prev } });
  safe("control: a file both recorded changed while the build is the same → 'SAME BUILD SERVED … although the code changed'", () =>
    /SAME BUILD SERVED as prev\.report\.json although the code changed/.test(edited.headline));
  const dropped = compare(e, m, { code: code({ "src/Other.tsx": "o1" }), against: { file: "prev.report.json", report: prev } });
  safe("no file in common → the git commits decide (same commit: no warning)", () => !/SAME BUILD SERVED/.test(dropped.headline));

  // the overlay known miss is stated in the report's limits
  safe("report.limits names paintedBy's overlay miss ('may PASS') and the children-paint case", () =>
    prev.limits !== undefined && prev.limits.some((l) => /paintedBy/.test(l) && /overlay/.test(l) && /may PASS/.test(l) && /children paint all of it gets no painter/.test(l)));

  // --expect keeps <S>.expected.prev.json — a staged copy of one must never be published over it
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-acc-"));
  const stage = path.join(tmp, "stage"), dest = path.join(tmp, "design", "verify");
  fs.mkdirSync(stage, { recursive: true }); fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(stage, "Orders.evidence.json"), "{}");
  fs.writeFileSync(path.join(stage, "Orders.expected.prev.json"), "{\"staged\": true}");
  fs.writeFileSync(path.join(dest, "Orders.expected.prev.json"), "{\"kept\": true}");
  const pub = publishStaged(stage, dest);
  safe("a stage dir holding a .prev.json → refused (tool-written), nothing copied", () =>
    "error" in pub && /Orders\.expected\.prev\.json/.test(pub.error) && fs.readFileSync(path.join(dest, "Orders.expected.prev.json"), "utf8") === "{\"kept\": true}" && !fs.existsSync(path.join(dest, "Orders.evidence.json")));
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------------------------------------------------------------- a text in several colours (#315)
console.log("A text in several colours:");
{
  type Runs = NonNullable<NodeInput["runs"]>;
  const part = (t: string, color?: string, extra: Partial<Runs[number]> = {}): Runs[number] => { const { color: _, ...f } = TXT; return { text: t, font: { ...f, ...(color ? { color } : {}) }, ...extra }; };
  const mixed = (id: string, runs: Runs, extra: Partial<NodeInput> = {}): NodeInput => text(id, "Label", runs.map((r) => r.text).join(""), runs[0]?.font ?? TXT, { runs, ...extra });
  const gradient = { type: "gradient" as const, kind: "GRADIENT_LINEAR" as const, stops: [{ pos: 0, color: "#ff0000" }] };
  const e = expect1([
    mixed("9:1", [part("Total ", "#333333"), part("due", "#b00020"), part(" now", "#333333"), part("!", "#0a7d32")]),
    mixed("9:2", [part("Total ", "#333333"), part("due", "#333333", { font: { ...TXT, weight: "Bold" } })]),
    mixed("9:3", [part("  ", "#0000ff"), part("Total", "#333333"), part(" ", "#ff0000")]),
    mixed("9:4", [part("Total ", undefined, { fills: [gradient] }), part("due", "#b00020")]),
    mixed("9:5", [part("Total ", "#333333"), part("due", undefined, { fills: [gradient] })]),
    mixed("9:6", [part("Total ", "#333333"), part("due")]),
    text("9:7", "Plain", "Total", TXT),
    mixed("9:9", [part("Total ", "#00000080", { fills: [{ type: "solid", color: "#ffffff" }, { type: "solid", color: "#00000080" }] }), part("due", "#b00020")]),
    mixed("9:8", [part("Total ", "#ffffff", { fills: [{ type: "solid", color: "#ffffff" }, gradient] }), part("due", "#b00020")]),
  ]);
  const colours = (id: string): string => JSON.stringify(spec(e, id)?.runs?.map((r) => r.color));
  check(`[runs] each part's colour is expected (${colours("9:1")})`, colours("9:1") === '["#333333ff","#b00020ff","#333333ff","#0a7d32ff"]' && ncOn(e, "9:1", "run colours") === undefined);
  check("[runs] the first part's is the text's", spec(e, "9:1")?.color === "#333333ff");
  check("[runs] one colour in two weights is expected as that, with each part's weight", spec(e, "9:2")?.color === "#333333ff" && spec(e, "9:2")?.fontWeight === undefined && spec(e, "9:2")?.runs?.[1]?.weight === 700);
  check("[runs] spaces have no colour: the words' one is expected", spec(e, "9:3")?.runs === undefined && spec(e, "9:3")?.color === "#333333ff");
  check("[runs] a gradient first part: no colour is expected of it, the later one's is", spec(e, "9:4")?.color === undefined && colours("9:4") === '[null,"#b00020ff"]' && ncOn(e, "9:4", "gradient fill") !== undefined);
  check("[runs] …nor for a gradient laid over a solid (font.color is that solid, which does not show)", spec(e, "9:8")?.color === undefined && ncOn(e, "9:8", "gradient fill") !== undefined);
  check(`[runs] a stacked first part is expected as it shows (${String(spec(e, "9:9")?.color)})`, spec(e, "9:9")?.color === "#7f7f7fff");
  check("[runs] a gradient later part is listed as a gradient only", colours("9:5") === '["#333333ff",null]' && ncOn(e, "9:5", "gradient fill") !== undefined);
  check("[runs] an export from before runs[].fills: nothing is made up for a part without a colour", spec(e, "9:6")?.color === "#333333ff");
  check("[runs] a plain text is as before", spec(e, "9:7")?.runs === undefined && spec(e, "9:7")?.color === "#333333ff");
  const right = compare(e, measured([node("9:1", { text: "Total due now!", color: "rgb(51, 51, 51)" })])), wrong = compare(e, measured([node("9:1", { text: "Total due now!", color: "rgb(255, 0, 0)" })]));
  check("[runs] the first colour right → no colour delta; wrong → one", deltasOn(right, "9:1", /color/).length === 0 && deltasOn(wrong, "9:1", /color/).length === 1);
  check("[runs] …and without the page's letters (a hand-written probe) the others' are left to check by eye", right.unverifiable.some((u) => u.nodeId === "9:1" && u.field === "text colours" && JSON.stringify(u.expected) === '["#333333ff","#b00020ff","#0a7d32ff"]'));
}

report();

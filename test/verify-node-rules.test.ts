// per-node-type rules and match confidence. Expectations come from the real `buildExpectation`
// over plugin-shaped screen exports (test/fixtures.ts, invented names): lowercase autoResize ("width_and_height" /
// "height"), widthMode "hug"/"fill", renderBox (ink) beside box, strokes {colors, weight, align}, clip,
// mainComponent {key, setName}, instance-sublayer ids "I<instance>;<child>". Measurements are the probe's shape.
// Run with:  bun test/verify-node-rules.test.ts
import { reportToMarkdown } from "../design-to-code/verify-report-md.ts";
import { compare } from "../design-to-code/verify-compare.ts";
import { buildExpectation } from "../design-to-code/verify-expect.ts";
import { CHECK_ORDER, PROPERTIES, STYLE_KEYS, TOLERANCE, toleranceOf } from "../design-to-code/verify-shared.ts";
import type { ExpectInput, ExpectOptions } from "../design-to-code/verify-expect.ts";
import type { IndexRow, JsonValue, MeasuredNode, MeasuredStyles, PlanWaiver, ScreenDoc, VerifyDelta, VerifyMeasured, VerifyReport, VerifyReportV2, VerifySpec } from "../design-to-code/types.ts";
import { readableMeasured } from "../design-to-code/doc-guards.ts";
import { screenExport, usingPlan } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { check, report } from "./assert.ts";

const safe = (name: string, fn: () => boolean): boolean => { let r = false; try { r = fn(); } catch (e) { console.log(`    (threw: ${e instanceof Error ? e.message : String(e)})`); } return check(name, r); };

const FRAME = (children: NodeInput[], extra: Partial<NodeInput> = {}): NodeInput => ({ type: "FRAME", id: "1:1", name: "Orders", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children, ...extra });
const doc = (children: NodeInput[], sourceFile = "Sample Kit", extra: Partial<NodeInput> = {}): ExpectInput => ({ doc: screenExport([FRAME(children, extra)], { exportedAt: "2026-10-01T00:00:00Z", screen: "Orders", sourceFile }), label: "Orders" });
const expect1 = (children: NodeInput[], opts?: ExpectOptions) => buildExpectation([doc(children)], opts);
const measured = (nodes: MeasuredNode[], extra?: Partial<VerifyMeasured>): VerifyMeasured => ({ measuredAt: "2026-10-01T01:00:00Z", renderer: "playwright-chromium", viewport: "1280x800", nodes, ...extra });
const node = (nodeId: string, styles: MeasuredStyles, matchedBy = "tag"): MeasuredNode => ({ nodeId, styles, matchedBy });
const spec = (e: { nodes: VerifySpec[] }, id: string): VerifySpec | undefined => e.nodes.find((n) => n.nodeId === id);
const deltaOn = (r: VerifyReportV2, id: string, field: RegExp): VerifyDelta | undefined => r.deltas.find((d) => d.nodeId === id && field.test(d.field));
const gapOn = (r: VerifyReportV2, id: string, field: RegExp) => r.fieldsNotMeasured.find((g) => g.nodeId === id && field.test(g.field));
const ncOn = (e: { notComparable: Array<{ nodeId: string; field: string; value: JsonValue; why: string }> }, id: string, field: RegExp) => e.notComparable.find((n) => n.nodeId === id && field.test(n.field));
const TXT = { family: "Inter", size: 14, color: "#333333", align: "left" as const };

// ---------------------------------------------------------------- A. TEXT width
console.log("A — TEXT width is the ink width, x/width only from textBox:");
{
  const e = expect1([
    // a fixed-width header cell text: 121px box around the word "Date" (ink 32.14)
    { type: "TEXT", id: "2:1", name: "Date", text: "Date", font: TXT, autoResize: "height", box: { w: 121, h: 20 }, renderBox: { x: 116.62, y: 74, w: 32.14, h: 11 } },
    // hug text: its box IS the text
    { type: "TEXT", id: "2:2", name: "Total", text: "Total", font: TXT, autoResize: "width_and_height", box: { w: 34, h: 20 }, renderBox: { x: 300.6, y: 74, w: 32.9, h: 11 } },
    // fill-width text in a row
    { type: "TEXT", id: "2:3", name: "Showing", text: "Showing 1 to 20", font: TXT, autoResize: "height", widthMode: "fill", box: { w: 895.62, h: 20 }, renderBox: { x: 0, y: 0, w: 207.4, h: 11 } },
    // truncation set, the design really truncates: ink reaches the box edge
    { type: "TEXT", id: "2:4", name: "Long", text: "A very long role name", font: TXT, autoResize: "height", truncate: true, maxLines: 1, box: { w: 197, h: 20 }, renderBox: { x: 0, y: 0, w: 195.5, h: 11 } },
    // truncation set, but "12" fits easily in its 121px cell: not truncated, its ink is its full width
    { type: "TEXT", id: "2:5", name: "Count", text: "12", font: TXT, autoResize: "height", truncate: true, maxLines: 1, box: { w: 121, h: 20 }, renderBox: { x: 0, y: 0, w: 9.77, h: 11 } },
    // left-aligned absolute text with a stated box and a centred one
    { type: "TEXT", id: "2:6", name: "Left", text: "Left", font: TXT, autoResize: "height", box: { x: 436, y: 70, w: 100, h: 20 }, renderBox: { x: 436.9, y: 74, w: 25, h: 11 } },
    { type: "TEXT", id: "2:7", name: "Centre", text: "Centre", font: { ...TXT, align: "center" }, autoResize: "height", box: { x: 436, y: 100, w: 100, h: 20 }, renderBox: { x: 469.2, y: 104, w: 33.6, h: 11 } },
  ]);
  const s1 = spec(e, "2:1"), s2 = spec(e, "2:2"), s3 = spec(e, "2:3"), s4 = spec(e, "2:4"), s5 = spec(e, "2:5"), s6 = spec(e, "2:6"), s7 = spec(e, "2:7");
  safe("fixed-width text: spec.width = renderBox.w 32.14 (not the 121 box), widthFrom renderBox", () => s1?.width === 32.14 && s1.widthFrom === "renderBox");
  safe("…the box width is notComparable 'width (text box)' value 121", () => ncOn(e, "2:1", /^width \(text box\)$/)?.value === 121);
  safe("no TEXT carries a height (neither a Range nor its element gives the line box)", () => s1?.height === undefined && s2?.height === undefined && e.nodes.filter((n) => n.type === "TEXT").every((n) => n.height === undefined));
  safe("hug text (width_and_height): spec.width = box.w 34, no widthFrom, no notComparable", () => s2?.width === 34 && s2.widthFrom === undefined && !ncOn(e, "2:2", /width/));
  safe("fill-width text: ink width 207.4 + notComparable 'fills its parent'", () => s3?.width === 207.4 && s3.widthFrom === "renderBox" && /fills its parent/.test(ncOn(e, "2:3", /width \(text box\)/)?.why ?? ""));
  safe("truncated text the design truncates: width notComparable (a Range spans the unclipped string), no width spec", () => s4?.width === undefined && /truncated/.test(ncOn(e, "2:4", /^width$/)?.why ?? ""));
  safe("truncation set but the text fits (ink 9.77 in 121): its ink width is compared", () => s5?.width === 9.77 && s5.widthFrom === "renderBox");
  safe("left-aligned text with a stated box: x = box.x − frame.x = 336 (positionFrom box), not the ink 336.9", () => s6?.x === 336 && s6.positionFrom === "box");
  safe("centred text in a wider box: x = renderBox.x − frame.x = 369.2 (ink start)", () => s7?.x === 369.2 && s7.positionFrom === "renderBox");

  // a text that starts with spaces (#469): its letters start further in than its box, so both are read off its ink
  const indented = (id: string, extra: Partial<NodeInput>): NodeInput => ({ type: "TEXT", id, name: "Code", text: "    one", font: TXT, autoResize: "width_and_height", box: { x: 110, y: 70, w: 84, h: 20 }, renderBox: { x: 159, y: 74, w: 34, h: 11 }, ...extra });
  const { renderBox: _ink, ...noInk } = indented("2:24", {});
  const ei = expect1([indented("2:21", {}), indented("2:22", { autoResize: "height", box: { x: 110, y: 70, w: 300, h: 20 } }), indented("2:23", { effects: [{ type: "drop_shadow", color: "#00000080", offset: { x: 0, y: 4 }, radius: 20 }] }), noInk, indented("2:25", { text: "one", box: { x: 158, y: 70, w: 36, h: 20 } })]);
  const at = (id: string): string => { const s = spec(ei, id); return `${String(s?.x)} ${s?.positionFrom} ${String(s?.width)} ${s?.widthFrom}`; };
  safe("text that starts with spaces: x and width are the ink's, hugging or in a fixed box; a hugging box is said as not compared", () => at("2:21") === "59 renderBox 34 renderBox" && at("2:22") === "59 renderBox 34 renderBox" && /spaces its text starts with/.test(ncOn(ei, "2:21", /^width \(text box\)$/)?.why ?? ""));
  safe("…with an effect (the render bounds are not the letters') or no ink stated: its box; without spaces: its box, as before", () => at("2:23") === "10 box 84 undefined" && at("2:24") === "10 box 84 undefined" && at("2:25") === "58 box 36 undefined");

  const textNode = (id: string, text: string, tb: MeasuredStyles["textBox"] | undefined, extra: MeasuredStyles = {}): MeasuredNode =>
    node(id, { fontFamily: "Inter", fontSize: 14, color: "rgb(51, 51, 51)", text, tag: "span", width: 146, ...(tb === undefined ? {} : { textBox: tb }), ...extra });
  const r = compare(e, measured([
    textNode("2:1", "Date", { x: 16, w: 33.9 }),
    textNode("2:2", "Total", { x: 200.6, w: 33.2 }),
    textNode("2:3", "Showing 1 to 20", { x: 0, w: 214 }),
    textNode("2:5", "12", { x: 0, w: 10.75 }),
  ]));
  safe("Range 33.9 vs ink 32.14 (within textInk 3): no width delta (not 121 → 33.9 medium)", () => !deltaOn(r, "2:1", /width/));
  safe("tolerance textInk is 3", () => TOLERANCE.textInk === 3);
  safe("fill text whose Range is 214 vs ink 207.4 (6.6 off): delta 'width (text ink)' medium, expected 207.4", () => { const d = deltaOn(r, "2:3", /width/); return d?.field === "width (text ink)" && d.severity === "medium" && d.expected === 207.4 && d.actual === 214; });
  safe("hug text 34 vs Range 33.2 (tol 1): no delta", () => !deltaOn(r, "2:2", /width/));
  safe("'12' 10.75 vs ink 9.77: no delta (not 121 → 10.75)", () => !deltaOn(r, "2:5", /width/));
  const hugOff = compare(e, measured([textNode("2:2", "Total", { x: 200.6, w: 36.5 })]));
  safe("hug text 34 vs 36.5: delta field 'width' (tolerance 1, not the ink's 3)", () => deltaOn(hugOff, "2:2", /^width$/)?.delta === 2.5);

  // no textBox → never the element box
  const noTb = compare(e, measured([textNode("2:1", "Date", undefined)]));
  safe("TEXT on a flex-1 <span> 146 wide, no textBox: gap 'report textBox' (absent), no width delta", () =>
    !deltaOn(noTb, "2:1", /width/) && /report textBox/.test(gapOn(noTb, "2:1", /width/)?.why ?? ""));
  const nullTb = compare(e, measured([{ ...textNode("2:1", "Date", null), unmeasured: { textBox: "the text's own characters have no rendered box" } }]));
  safe("textBox null: gap with the probe's reason, no delta", () => /no rendered box/.test(gapOn(nullTb, "2:1", /width/)?.why ?? "") && !deltaOn(nullTb, "2:1", /width/));
  const differs = compare(e, measured([textNode("2:3", "Showing 1 to 12 of 240 entries", { x: 0, w: 260 })]));
  safe("the copy differs: width gap 'the text differs', no width delta (the text delta stays)", () =>
    !deltaOn(differs, "2:3", /width/) && /text differs/.test(gapOn(differs, "2:3", /width/)?.why ?? "") && !!deltaOn(differs, "2:3", /^text$/));

  // a fixed-width label inside a HUG row: its 141px box is what sizes the row, so the element's own width is compared too
  const eHug = expect1([{ type: "FRAME", id: "2:8", name: "Nav Item", widthMode: "hug", box: { w: 165, h: 40 }, fills: [{ type: "solid", color: "#eeeeee" }], layout: { display: "flex", padding: [10, 12, 10, 12] },
    children: [{ type: "TEXT", id: "2:9", name: "Nav Label", text: "Members", font: TXT, autoResize: "height", box: { w: 141, h: 20 }, renderBox: { x: 0, y: 0, w: 60, h: 11 } },
      // a truncated fixed-width label: its words are not comparable, its box still sizes the row
      { type: "TEXT", id: "2:10", name: "Nav Hint", text: "A long hint that truncates", font: TXT, autoResize: "height", truncate: true, maxLines: 1, box: { w: 120, h: 20 }, renderBox: { x: 0, y: 0, w: 119, h: 11 } }] }]);
  const s9 = spec(eHug, "2:9");
  safe("fixed-width text in a hug parent: spec.boxWidth 141 beside the ink width 60, no notComparable 'width (text box)'", () =>
    s9?.boxWidth === 141 && s9.width === 60 && s9.widthFrom === "renderBox" && !ncOn(eHug, "2:9", /text box/));
  safe("…a truncated fixed-width text in the hug parent: boxWidth 120 (its width is not compared)", () => spec(eHug, "2:10")?.boxWidth === 120 && spec(eHug, "2:10")?.width === undefined);
  safe("…fixed-width text in a parent that does not hug keeps ink only (no boxWidth)", () => s1?.boxWidth === undefined && s3?.boxWidth === undefined);
  const hugText = (w: number, extra: MeasuredStyles = {}) => compare(eHug, measured([textNode("2:9", "Members", { x: 0, w: 60.5 }, { width: w, ...extra })]));
  safe("…the element hugging its words (60.5 wide): a medium 'width (text box)' delta 141 → 60.5", () => {
    const d = deltaOn(hugText(60.5), "2:9", /^width \(text box\)$/); return d?.expected === 141 && d.actual === 60.5 && d.severity === "medium"; });
  safe("…the element 141.5 wide (tolerance 1): no width delta at all", () => !deltaOn(hugText(141.5), "2:9", /width/));
  safe("…on a padded element: the text box is not measured (its box is not the text's), no delta", () => {
    const r = hugText(165, { padding: [0, 12, 0, 12] }); return !deltaOn(r, "2:9", /text box/) && /with padding, whose box is not the text's/.test(gapOn(r, "2:9", /^width \(text box\)$/)?.why ?? ""); });
}

// ---------------------------------------------------------------- B. stroke + opacity
console.log("B — stroke tolerance with CSS snapping, rings, opacity:");
{
  const btn = (id: string, weight: number, align: "inside" | "outside" | "center" = "inside"): NodeInput =>
    ({ type: "FRAME", id, name: "Menu Button", box: { w: 36, h: 36 }, fills: [{ type: "solid", color: "#ffffff" }], strokes: { colors: ["#cccccc"], weight, align } });
  const e = expect1([btn("3:1", 1), btn("3:2", 1.5), btn("3:3", 0.5), btn("3:4", 2, "outside"), btn("3:5", 1, "outside")]);
  const box = (id: string, extra: MeasuredStyles): MeasuredNode => node(id, { backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(204, 204, 204)", width: 36, height: 36, opacity: 1, ...extra });
  const r = compare(e, measured([
    box("3:1", { borderWidth: 0 }), box("3:2", { borderWidth: 1 }), box("3:3", { borderWidth: 1 }),
    box("3:4", { borderWidth: 1, strokeFrom: "box-shadow", strokeAlign: "outside" }), box("3:5", { borderWidth: 1, strokeFrom: "box-shadow", strokeAlign: "inside" }),
  ]));
  safe("a lost 1px stroke (1 → 0) is a medium border-width delta (not inside the padding tolerance 1)", () => deltaOn(r, "3:1", /border-width/)?.severity === "medium");
  safe("tolerance stroke is 0.5", () => TOLERANCE.stroke === 0.5);
  safe("design 1.5 vs a computed '1px' border: no delta (Chromium floors border widths)", () => !deltaOn(r, "3:2", /border-width/));
  safe("design 0.5 vs '1px': no delta (1px minimum)", () => !deltaOn(r, "3:3", /border-width/));
  safe("a box-shadow ring is compared with the RAW design width (2 vs 1): delta, expected 2", () => deltaOn(r, "3:4", /border-width/)?.expected === 2);
  const r2 = compare(e, measured([box("3:5", { borderWidth: 0, strokeFrom: "box-shadow", strokeAlign: "inside" })]));
  safe("a ring on the other side than the design's stroke: noted on the delta, not a delta of its own", () =>
    /ring inside the box; the design's stroke is outside/.test(deltaOn(r2, "3:5", /border-width/)?.note ?? "") && r2.deltas.filter((d) => d.nodeId === "3:5").length === 1);
  safe("…and no delta at all when the ring's width matches (only the side differs)", () => !r.deltas.some((d) => d.nodeId === "3:5"));
  // a CENTRE stroke built as the profiles say (outline, offset −w/2 — read by the probe as strokeAlign "center")
  const ec = expect1([btn("3:6", 2, "center"), btn("3:7", 2, "inside")]);
  const rc = compare(ec, measured([box("3:6", { borderWidth: 2, strokeFrom: "outline", strokeAlign: "center" }), box("3:7", { borderWidth: 1, strokeFrom: "outline", strokeAlign: "center" })]));
  safe("a centre stroke drawn as a centred outline of the same width: no delta", () => !rc.deltas.some((d) => d.nodeId === "3:6"));
  safe("a centred outline for an inside stroke, of another width: the delta's note says 'centred on the edge of the box'",
    () => /outline ring centred on the edge of the box; the design's stroke is inside/.test(deltaOn(rc, "3:7", /border-width/)?.note ?? ""));
  const snapped = compare(e, measured([box("3:2", { borderWidth: 0 })]));
  safe("design 1.5 lost entirely: delta expected 1 (what CSS draws), with a note naming the 1.5", () => { const d = deltaOn(snapped, "3:2", /border-width/); return d?.expected === 1 && d.actual === 0 && /1\.5px stroke draws as a 1px/.test(d.note ?? ""); });

  // opacity: stated (1) on every node that paints or carries copy
  const e2 = expect1([
    { type: "FRAME", id: "4:1", name: "Export", box: { w: 80, h: 32 }, fills: [{ type: "solid", color: "#0000ff" }] },
    { type: "FRAME", id: "4:2", name: "Wrapper", box: { w: 80, h: 32 }, layout: { display: "flex", padding: [4, 4, 4, 4] } },
    { type: "FRAME", id: "4:3", name: "Row Hovered", box: { w: 400, h: 40 }, fills: [{ type: "solid", color: "#46464f", tokens: { color: "Surface/Row Hover" } }], children: [
      { type: "FRAME", id: "4:4", name: "Edit", box: { w: 24, h: 24 }, fills: [{ type: "solid", color: "#ffffff" }] },
    ] },
  ]);
  safe("a painted node states opacity 1 (the exporter omits 1)", () => spec(e2, "4:1")?.opacity === 1);
  safe("a wrapper with no paint states none", () => spec(e2, "4:2")?.opacity === undefined);
  const half = compare(e2, measured([node("4:1", { backgroundColor: "rgb(0, 0, 255)", width: 80, height: 32, opacity: 0.5 })]));
  safe("the control rendered at opacity 0.5: a medium opacity delta (1 → 0.5)", () => { const d = deltaOn(half, "4:1", /opacity/); return d?.severity === "medium" && d.expected === 1 && d.actual === 0.5; });
  const rest = compare(e2, measured([node("4:3", { backgroundColor: "rgb(70, 70, 79)", width: 400, height: 40, opacity: 1 }), node("4:4", { backgroundColor: "rgb(255, 255, 255)", width: 24, height: 24, opacity: 0 })]));
  safe("hover-revealed content measured at rest (opacity 0): a gap naming the hover state, never a delta", () =>
    !deltaOn(rest, "4:4", /opacity/) && /hover/.test(gapOn(rest, "4:4", /opacity/)?.why ?? ""));
}

// ---------------------------------------------------------------- C. radius: <tr> and unpainted layers
console.log("C — radius on a table row, radius on a layer that draws nothing:");
{
  const e = expect1([
    { type: "FRAME", id: "5:1", name: "Header Row", box: { w: 1112, h: 48 }, fills: [{ type: "solid", color: "#121319" }], radius: 12 },
    { type: "FRAME", id: "5:2", name: "Last Row", box: { w: 1112, h: 48 }, fills: [{ type: "solid", color: "#121319" }], radius: { tl: 0, tr: 0, br: 12, bl: 12 } },
    { type: "INSTANCE", id: "5:3", name: "search and filter", box: { w: 1112, h: 36 }, radius: 8, mainComponent: { name: "search and filter", key: "k-search", setName: "search and filter" },
      layout: { display: "flex", gap: 8 }, children: [{ type: "TEXT", id: "I5:3;1:1", name: "Label", text: "Search", font: TXT }, { type: "TEXT", id: "I5:3;1:2", name: "Hint", text: "by name", font: TXT }] },
    { type: "FRAME", id: "5:4", name: "Clip Card", box: { w: 200, h: 100 }, radius: 8, clip: true, layout: { display: "flex", gap: 8 }, children: [
      { type: "FRAME", id: "5:5", name: "Photo", box: { w: 200, h: 60 }, fills: [{ type: "image", hash: "h1" }] }, { type: "FRAME", id: "5:6", name: "Strip", box: { w: 200, h: 32 }, fills: [{ type: "solid", color: "#eeeeee" }] }] },
  ]);
  const r = compare(e, measured([
    node("5:1", { backgroundColor: "rgb(18, 19, 25)", borderRadius: 0, width: 1112, height: 48, tag: "tr" }),
    node("5:2", { backgroundColor: "rgb(18, 19, 25)", borderRadius: 0, width: 1112, height: 48, tag: "thead" }),
  ]));
  safe("radius 12 measured 0 on a <tr>: gap 'table row … corner cells', no delta (not 12 → 0 medium)", () => !deltaOn(r, "5:1", /radius/) && /table row\/row-group/.test(gapOn(r, "5:1", /radius/)?.why ?? ""));
  safe("per-corner radius on a <thead>: gap too, no corner delta", () => !deltaOn(r, "5:2", /radius/) && !!gapOn(r, "5:2", /radius/));
  safe("radius 8 on an instance that paints nothing: no borderRadius spec, notComparable 'draws nothing' value 8", () => spec(e, "5:3")?.borderRadius === undefined && ncOn(e, "5:3", /border-radius/)?.value === 8);
  safe("a clipping frame keeps its radius (the clip shows the corners)", () => spec(e, "5:4")?.borderRadius === 8 && !ncOn(e, "5:4", /radius/));
}

// ---------------------------------------------------------------- D. padding on a fixed box
console.log("D — padding the design cannot show:");
{
  const e = expect1([
    // 36x36 fixed square button, its icon CENTRED, padding 16 + an 18px icon: 16+16+18 = 50 > 36 on both axes
    { type: "INSTANCE", id: "6:1", name: "Square Button", box: { w: 36, h: 36 }, fills: [{ type: "solid", color: "#ffffff" }], mainComponent: { name: "Square Button", key: "k-sq", setName: "Square Button" },
      layout: { display: "flex", justifyContent: "center", alignItems: "center", padding: [16, 16, 16, 16] }, children: [{ type: "VECTOR", id: "I6:1;1:1", name: "Icon", box: { w: 18, h: 18 }, fills: [{ type: "solid", color: "#000000" }] }] },
    // 224 wide fixed logo container, centred, equal side padding 60, content 104 (fits: 224) — top/bottom 0
    { type: "FRAME", id: "6:2", name: "Logo", box: { w: 224, h: 40 }, fills: [{ type: "solid", color: "#111111" }], layout: { display: "flex", justifyContent: "center", padding: [0, 60, 0, 60] },
      children: [{ type: "FRAME", id: "6:3", name: "Mark", box: { w: 104, h: 40 }, fills: [{ type: "solid", color: "#222222" }] }] },
    // a hug-width pill: padding shows (the box follows the content) — compared
    { type: "FRAME", id: "6:4", name: "Pill", box: { w: 60, h: 28 }, widthMode: "hug", heightMode: "hug", fills: [{ type: "solid", color: "#e8f5e9" }], layout: { display: "flex", padding: [4, 12, 4, 12] },
      children: [{ type: "TEXT", id: "6:5", name: "Pill Label", text: "Active", font: TXT, autoResize: "width_and_height", box: { w: 36, h: 20 } }] },
    // fixed 120 wide, left-aligned, padding 8+8 + 40 content: fits, not centred → compared
    { type: "FRAME", id: "6:6", name: "Cell", box: { w: 120, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }], layout: { display: "flex", padding: [8, 8, 8, 8] },
      children: [{ type: "FRAME", id: "6:7", name: "Dot", box: { w: 40, h: 24 }, fills: [{ type: "solid", color: "#00aa00" }] }] },
  ]);
  const s1 = spec(e, "6:1"), s2 = spec(e, "6:2"), s4 = spec(e, "6:4"), s6 = spec(e, "6:6");
  safe("36x36 box, padding 16 + 18px icon: padding dropped (all four sides cannot show), notComparable per axis", () =>
    s1?.padding === undefined && /exceeds the fixed 36px width/.test(ncOn(e, "6:1", /padding \(left\/right\)/)?.why ?? "") && /exceeds the fixed 36px height/.test(ncOn(e, "6:1", /padding \(top\/bottom\)/)?.why ?? ""));
  safe("centred content, equal side padding 60 on a fixed 224 width: left/right skipped (paddingSkip), padding kept", () =>
    JSON.stringify(s2?.paddingSkip) === JSON.stringify(["left", "right"]) && JSON.stringify(s2?.padding) === JSON.stringify([0, 60, 0, 60]) && /centred/.test(ncOn(e, "6:2", /padding/)?.why ?? ""));
  safe("a hug pill keeps its padding (the box follows the content)", () => JSON.stringify(s4?.padding) === JSON.stringify([4, 12, 4, 12]) && s4?.paddingSkip === undefined);
  safe("a fixed box whose padding fits and is not centred keeps it", () => JSON.stringify(s6?.padding) === JSON.stringify([8, 8, 8, 8]) && s6?.paddingSkip === undefined);
  const r = compare(e, measured([node("6:2", { backgroundColor: "rgb(17, 17, 17)", width: 224, height: 40, padding: [0, 0, 0, 0], tag: "div" })]));
  safe("compare: the build's justify-center with no padding (60 → 0 on skipped sides) is no padding delta", () => !deltaOn(r, "6:2", /padding/));
  const r2 = compare(e, measured([node("6:2", { backgroundColor: "rgb(17, 17, 17)", width: 224, height: 40, padding: [6, 0, 0, 0], tag: "div" })]));
  safe("…but a side still compared (top 0 → 6) is a delta, noting the skipped sides", () => { const d = deltaOn(r2, "6:2", /padding/); return d?.delta === 6 && /left\/right not compared/.test(d.note ?? ""); });

  // a fixed 24px-high header, padding 8+8 and a 24px child: its content (40) overflows the box — unclipped, the design shows 40
  const header = (id: string, extra: Partial<NodeInput> = {}): NodeInput => ({ type: "FRAME", id, name: "Header", box: { w: 200, h: 24 }, fills: [{ type: "solid", color: "#fafafa" }],
    layout: { display: "flex", padding: [8, 0, 8, 0] }, children: [{ type: "FRAME", id: `${id}1`, name: "Bar", box: { w: 100, h: 24 }, fills: [{ type: "solid", color: "#333333" }] }], ...extra });
  const eo = expect1([header("6:8"), header("6:9", { clip: true }), header("6:10", { heightMode: "hug" })]);
  safe("fixed 24 high, padding 8+8 + 24 child, no clip: nominalOverflow.h = {nominal 24, content 40}; height stays 24", () =>
    JSON.stringify(spec(eo, "6:8")?.nominalOverflow) === '{"h":{"nominal":24,"content":40}}' && spec(eo, "6:8")?.height === 24);
  safe("…a clipping box, or a hug axis: no nominalOverflow", () => spec(eo, "6:9")?.nominalOverflow === undefined && spec(eo, "6:10")?.nominalOverflow === undefined);
  const hdr = (id: string): MeasuredNode => node(id, { backgroundColor: "rgb(250, 250, 250)", width: 200, height: 40, padding: [8, 0, 8, 0], opacity: 1, tag: "div" });
  const ro = compare(eo, measured([hdr("6:8"), hdr("6:9")]));
  safe("measured 40: still a medium height delta 24 → 40, marked cause nominal-overflow with how to reproduce it", () => {
    const d = deltaOn(ro, "6:8", /^height$/);
    return d?.severity === "medium" && d.expected === 24 && d.actual === 40 && d.cause === "nominal-overflow" && /overflows its fixed box; height:24 with visible overflow reproduces it/.test(d.note ?? ""); });
  safe("…the clipping box's 24 → 40 is a plain delta (no cause, no note)", () => { const d = deltaOn(ro, "6:9", /^height$/); return d?.delta === 16 && d.cause === undefined && d.note === undefined; });
  safe("…report.md shows the marker", () => /\| height — nominal overflow: the design's content overflows/.test(reportToMarkdown(ro)));
}

// ---------------------------------------------------------------- E. a frame id on an inline element
console.log("E — a FRAME/INSTANCE id on an inline element:");
{
  const e = expect1([{ type: "FRAME", id: "7:1", name: "Page Number", box: { w: 121, h: 36 }, radius: 8, fills: [{ type: "solid", color: "#ffffff" }], layout: { display: "flex", padding: [8, 8, 8, 8] } }]);
  const r = compare(e, measured([node("7:1", { backgroundColor: "rgb(255, 255, 255)", width: 10.75, height: 20, borderRadius: 0, padding: [0, 0, 0, 0], tag: "span", display: "inline" })]));
  safe("FRAME id on an inline <span> 10.75 wide: width/height/radius/padding are gaps 'inline <span> … owns the box', no box deltas", () =>
    !deltaOn(r, "7:1", /^(width|height|border-radius|padding)$/) && ["width", "height", "border-radius", "padding"].every((f) => /inline <span>/.test(gapOn(r, "7:1", new RegExp(`^${f}$`))?.why ?? "")));
  const flex = compare(e, measured([node("7:1", { backgroundColor: "rgb(255, 255, 255)", width: 10.75, height: 20, borderRadius: 0, padding: [0, 0, 0, 0], tag: "span", display: "inline-flex" })]));
  safe("display inline-flex owns a box: the width delta stays", () => deltaOn(flex, "7:1", /^width$/)?.expected === 121);
  const none = compare(e, measured([node("7:1", { backgroundColor: "rgb(255, 255, 255)", width: 10.75, height: 20, borderRadius: 0, padding: [0, 0, 0, 0], tag: "span" })]));
  safe("no display reported: no rule (the width delta stays)", () => !!deltaOn(none, "7:1", /^width$/));
}

// ---------------------------------------------------------------- F. match confidence
console.log("F — the match's size and how it was found cap severity:");
{
  const e = expect1([
    { type: "FRAME", id: "8:1", name: "Search Field", box: { w: 380, h: 36 }, radius: 8, fills: [{ type: "solid", color: "#ffffff" }] },
    { type: "TEXT", id: "8:2", name: "Nav Label", text: "Day Of Ownership", font: { ...TXT, size: 14 }, autoResize: "width_and_height", box: { w: 110, h: 20 } },
    { type: "FRAME", id: "8:3", name: "Dot", box: { w: 6, h: 6 }, radius: 3, fills: [{ type: "solid", color: "#00aa00" }] },
    { type: "FRAME", id: "8:4", name: "Tag List", box: { w: 120, h: 28 }, widthMode: "hug", fills: [{ type: "solid", color: "#eeeeee" }] },
  ]);
  const wrapper = (matchedBy: string): MeasuredNode => node("8:1", { backgroundColor: "rgb(0, 0, 0)", borderRadius: 0, width: 1160, height: 1248, opacity: 1, tag: "div" }, matchedBy);
  const r = compare(e, measured([wrapper("tag")]));
  const size = deltaOn(r, "8:1", /^match \(size\)$/);
  safe("380×36 matched to a 1160×1248 wrapper: ONE medium 'match (size)' row, expected [380,36], actual [1160,1248]", () =>
    r.deltas.filter((d) => d.field === "match (size)").length === 1 && size?.severity === "medium" && JSON.stringify(size.expected) === "[380,36]" && JSON.stringify(size.actual) === "[1160,1248]");
  safe("…every other delta of the node is capped at low, recording cappedFrom (background high → low)", () => {
    const bg = deltaOn(r, "8:1", /background/);
    return bg?.severity === "low" && bg.cappedFrom === "high" && r.deltas.filter((d) => d.nodeId === "8:1" && d !== size).every((d) => d.severity === "low");
  });
  safe("…no high left: the verdict is decided by the size row (medium), not the wrong element's colours", () => r.summary.high === 0 && r.summary.medium === 1);
  const small = compare(e, measured([node("8:3", { backgroundColor: "rgb(0, 170, 0)", borderRadius: 3, width: 13, height: 13, opacity: 1 })]));
  safe("6×6 measured 13×13 (>2x but only 7px off — the 8px floor): no size suspect", () => !deltaOn(small, "8:3", /match/));
  const grew = compare(e, measured([node("8:4", { backgroundColor: "rgb(238, 238, 238)", width: 320, height: 28, opacity: 1 })]));
  safe("a hug axis that only GREW (120 → 320) with the other axis right: no size suspect (the width delta stays medium)", () => !deltaOn(grew, "8:4", /match/) && deltaOn(grew, "8:4", /^width$/)?.severity === "medium");
  const grewBoth = compare(e, measured([node("8:4", { backgroundColor: "rgb(238, 238, 238)", width: 320, height: 90, opacity: 1 })]));
  safe("…it counts once the other axis is off too (28 → 90)", () => !!deltaOn(grewBoth, "8:4", /match/));

  // the cap by matchedBy
  const nav = (matchedBy: string): MeasuredNode => node("8:2", { fontFamily: "Inter", fontSize: 14, color: "rgb(51, 51, 51)", text: "OKR Management", textBox: { x: 0, w: 110 }, opacity: 1 }, matchedBy);
  const sevOf = (matchedBy: string): VerifyDelta | undefined => deltaOn(compare(e, measured([nav(matchedBy)])), "8:2", /^text$/);
  safe("an off-by-one POSITION match: the text delta is low (cappedFrom high), not high", () => { const d = sevOf("position"); return d?.severity === "low" && d.cappedFrom === "high" && /capped at low: matched by position/.test(d.note ?? ""); });
  safe("a hand-written 'position-partial-size' (not canonical): low", () => sevOf("position-partial-size")?.severity === "low");
  safe("text-ordinal: capped at medium", () => { const d = sevOf("text-ordinal"); return d?.severity === "medium" && d.cappedFrom === "high"; });
  safe("tag-alias: capped at medium", () => sevOf("tag-alias")?.severity === "medium");
  safe("tag / data-dt-node / text / frame / tag-shared-path / unstated: no cap (high, no cappedFrom)", () =>
    ["tag", "data-dt-node", "text", "frame", "tag-shared-path", ""].every((mb) => { const d = sevOf(mb); return d?.severity === "high" && d.cappedFrom === undefined; }));
  safe("the census counts tag-alias as 'alias' and a hand-written 'id' as a tag", () => {
    const c = compare(e, measured([nav("tag-alias"), node("8:3", { backgroundColor: "rgb(0, 170, 0)", width: 6, height: 6, borderRadius: 3, opacity: 1 }, "id")])).coverage.matchedBy;
    return c.tagAlias === 1 && c.tag === 1 && c.other === 0;
  });

  // a waiver on match (size): the owner accepts the element
  const w: PlanWaiver = { nodeId: "8:1", field: "match (size)", designed: [380, 36], built: [1160, 1248], exportContentSha256: e.exportContentSha256, reason: "the field IS the full-width filter bar here", decidedBy: "Sam Doe", decidedAt: "2026-10-01T02:00:00Z" };
  const waived = compare(e, measured([wrapper("tag")]), { plan: usingPlan({ waivers: [w] }) });
  // (accepting the element lifts the size cap — a tag match has no other cap, so the wrong background is a real high again)
  safe("a waiver on 'match (size)' applies: the row is accepted and the size cap is lifted (tag match, no match cap: background high → fail)", () =>
    !!deltaOn(waived, "8:1", /match/)?.accepted && deltaOn(waived, "8:1", /background/)?.severity === "high" && waived.verdict === "fail");
}

// ---------------------------------------------------------------- a delta now excluded by method
console.log("a previous delta the expectation now excludes is now unverifiable, not fixed:");
{
  const e = expect1([{ type: "TEXT", id: "2:1", name: "Date", text: "Date", font: TXT, autoResize: "height", box: { w: 121, h: 20 }, renderBox: { x: 116.62, y: 74, w: 32.14, h: 11 } },
    { type: "FRAME", id: "3:1", name: "Box", box: { w: 36, h: 36 }, fills: [{ type: "solid", color: "#ffffff" }] }]);
  const prev: VerifyReport = { schema: "designtwin/verify-report@2", verdict: "fail", coverage: { nodesExpected: 2, nodesMeasured: 2, fieldsChecked: 4 },
    inputs: { measuredSha256: "a".repeat(64) },
    deltas: [{ severity: "medium", nodeId: "2:1", field: "width", expected: 121, actual: 33.9, delta: 87.1 }, { severity: "high", nodeId: "3:1", field: "background", expected: "#ffffffff", actual: "#000000ff" }] };
  const r = compare(e, measured([node("2:1", { fontFamily: "Inter", fontSize: 14, color: "rgb(51, 51, 51)", text: "Date", textBox: { x: 16, w: 33.9 }, opacity: 1 }), node("3:1", { backgroundColor: "rgb(0, 0, 0)", width: 36, height: 36, opacity: 1 }, "position")]),
    { measuredSha256: "b".repeat(64), against: { file: "Orders.report.json", report: prev } });
  const dc = r.against?.deltas;
  safe("the old box-width delta (121 → 33.9) is nowUnverifiable (the box width is notComparable), not fixed", () =>
    dc?.fixed === 0 && dc.nowUnverifiable?.some((x) => x.nodeId === "2:1" && x.field === "width" && /text box/.test(x.why)) === true);
  safe("a delta capped by its match keeps its key: unchanged (severity is not part of it)", () => dc?.unchanged === 1 && deltaOn(r, "3:1", /background/)?.severity === "low");
}

// ---------------------------------------------------------------- G. shell aliases, split, foreign tags
console.log("G — shared shell: aliases at --expect, coverage split, foreign tags:");
{
  // The same Sidebar component on two screens of one Figma file. Figma re-mints every id under each instance; the nested
  // "Settings" sub-item is re-minted INSIDE too, so its `;` suffix differs as well.
  const sidebar = (inst: string, nested: string): NodeInput => ({ type: "INSTANCE", id: inst, name: "Sidebar", box: { x: 100, y: 50, w: 240, h: 800 }, fills: [{ type: "solid", color: "#121319" }],
    mainComponent: { name: "Sidebar", key: "k-sidebar", setName: "Sidebar" }, children: [
      { type: "TEXT", id: `I${inst.replace(/^I/, "")};2:1`, name: "Brand", text: "Acme", font: TXT },
      { type: "INSTANCE", id: `I${inst};2:5`, name: "Settings Group", fills: [{ type: "solid", color: "#1d1d1f" }], mainComponent: { name: "Nav Group", key: "k-group", setName: "Nav Group" }, children: [
        { type: "TEXT", id: `I${inst};2:5;${nested}`, name: "Settings", text: "Settings", font: TXT },
        { type: "INSTANCE", id: `I${inst};2:5;${nested}9`, name: "Chevron", mainComponent: { name: "Chevron", key: "k-chev", setName: "Chevron" }, box: { w: 16, h: 16 } },
      ] },
    ] });
  const screen = (frameId: string, inst: string, nested: string, sourceFile = "Sample Kit"): ScreenDoc =>
    screenExport([{ type: "FRAME", id: frameId, name: frameId === "1:1" ? "Orders" : "Customers", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children: [sidebar(inst, nested)] }],
      { exportedAt: "2026-10-01T00:00:00Z", screen: frameId === "1:1" ? "Orders" : "Customers", sourceFile });
  const files: Record<string, ScreenDoc> = { "pages/Main/Customers__1_2.json": screen("1:2", "10:20", "7:40") };
  const ORDERS_ROW: IndexRow = { id: "1:1", name: "Orders", file: "pages/Main/Orders__1_1.json", sourceFile: "Sample Kit" };
  const layers: IndexRow[] = [ORDERS_ROW, { id: "1:2", name: "Customers", file: "pages/Main/Customers__1_2.json", sourceFile: "Sample Kit" }];
  const readSibling = (f: string): ScreenDoc | null => files[f] ?? null;
  const e = buildExpectation([{ doc: screen("1:1", "10:10", "7:30"), label: "Orders" }], { index: { layers }, readSibling });
  const aliasesOf = (id: string): string[] | undefined => spec(e, id)?.aliases;
  safe("the shell root instance gets the sibling's id as an alias (name path '')", () => JSON.stringify(aliasesOf("10:10")) === JSON.stringify(["10:20"]));
  safe("the nested re-minted 'Settings' text: alias I10:20;2:5;7:40 (same key + name path, different suffix)", () => JSON.stringify(aliasesOf("I10:10;2:5;7:30")) === JSON.stringify(["I10:20;2:5;7:40"]));
  safe("a node whose sibling id has the SAME `;` suffix gets no alias (tag-shared-path finds it)", () => aliasesOf("I10:10;2:1") === undefined && aliasesOf("I10:10;2:5") === undefined);
  // another Figma file's sibling: never joined (ids and component keys would match unrelated nodes)
  const other = buildExpectation([{ doc: screen("1:1", "10:10", "7:30"), label: "Orders" }], { index: { layers: [ORDERS_ROW, { id: "1:2", name: "Customers", file: "pages/Main/Customers__1_2.json", sourceFile: "Other Kit" }] }, readSibling });
  safe("a sibling row of ANOTHER Figma file: no aliases at all", () => other.nodes.every((n) => n.aliases === undefined));
  const stamped = buildExpectation([{ doc: screen("1:1", "10:10", "7:30"), label: "Orders" }], { index: { layers: [ORDERS_ROW, { id: "1:2", name: "Customers", file: "pages/Main/Customers__1_2.json" }] },
    readSibling: (f) => (f === "pages/Main/Customers__1_2.json" ? screen("1:2", "10:20", "7:40", "Other Kit") : null) });
  safe("an unnamed index row whose export is stamped with another file: no aliases", () => stamped.nodes.every((n) => n.aliases === undefined));
  const noIndex = buildExpectation([{ doc: screen("1:1", "10:10", "7:30"), label: "Orders" }], { readSibling });
  safe("no index: no aliases (nothing says which siblings are this file's)", () => noIndex.nodes.every((n) => n.aliases === undefined));
  const twice = buildExpectation([{ doc: screenExport([{ type: "FRAME", id: "1:1", name: "Orders", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children: [sidebar("10:10", "7:30"), sidebar("10:11", "7:31")] }], { screen: "Orders", sourceFile: "Sample Kit" }), label: "Orders" }], { index: { layers }, readSibling });
  safe("the shell instantiated twice on this screen: ambiguous, no aliases", () => twice.nodes.every((n) => n.aliases === undefined));

  // a selected nav item moves between wrapper frames per screen, so one name path is unique in
  // both exports yet names DIFFERENT nodes. An alias pair must also agree on content: the subtree's visible text, or —
  // with no text — the node types + main component key along the path.
  const slotShell = (inst: string, sfx: string, label: string, iconKey: string): NodeInput => ({ type: "INSTANCE", id: inst, name: "Sidebar", box: { x: 100, y: 50, w: 240, h: 800 }, fills: [{ type: "solid", color: "#121319" }],
    mainComponent: { name: "Sidebar", key: "k-sidebar", setName: "Sidebar" }, children: [
      { type: "FRAME", id: `I${inst};3:${sfx}`, name: "Selected Slot", fills: [{ type: "solid", color: "#2a2a30" }], children: [{ type: "TEXT", id: `I${inst};3:${sfx}1`, name: "Item", text: label, font: TXT }] },
      { type: "INSTANCE", id: `I${inst};4:${sfx}`, name: "Icon Slot", box: { w: 16, h: 16 }, fills: [{ type: "solid", color: "#ffffff" }], mainComponent: { name: "Icon", key: iconKey, setName: "Icon" } },
    ] });
  const slotScreen = (frameId: string, shell: NodeInput): ScreenDoc => screenExport([{ type: "FRAME", id: frameId, name: frameId === "1:1" ? "Orders" : "Customers", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children: [shell] }], { screen: frameId === "1:1" ? "Orders" : "Customers", sourceFile: "Sample Kit" });
  const withSibling = (sib: NodeInput) => buildExpectation([{ doc: slotScreen("1:1", slotShell("10:10", "1", "Orders", "k-gear")), label: "Orders" }],
    { index: { layers }, readSibling: (f) => (f === "pages/Main/Customers__1_2.json" ? slotScreen("1:2", sib) : null) });
  const moved = withSibling(slotShell("10:20", "2", "Customers", "k-gear"));
  safe("[alias] same key + unique name path but different text ('Orders' vs 'Customers'): no alias for the slot or its text", () =>
    spec(moved, "I10:10;3:1")?.aliases === undefined && spec(moved, "I10:10;3:11")?.aliases === undefined);
  const same = withSibling(slotShell("10:20", "2", "Orders", "k-gear"));
  safe("[alias] …same text: alias (I10:10;3:11 → I10:20;3:21)", () => JSON.stringify(spec(same, "I10:10;3:11")?.aliases) === JSON.stringify(["I10:20;3:21"]));
  safe("[alias] a no-text subtree with the same component key along the path: alias (Icon Slot)", () => JSON.stringify(spec(same, "I10:10;4:1")?.aliases) === JSON.stringify(["I10:20;4:2"]));
  const swapped = withSibling(slotShell("10:20", "2", "Orders", "k-card"));
  safe("[alias] a no-text subtree whose component key differs (k-gear vs k-card): no alias", () => spec(swapped, "I10:10;4:1")?.aliases === undefined && JSON.stringify(spec(swapped, "I10:10;3:11")?.aliases) === JSON.stringify(["I10:20;3:21"]));

  // the coverage split — matched through another screen's id
  const tagged = (id: string, styles: MeasuredStyles, mb: string): MeasuredNode => node(id, { opacity: 1, ...styles }, mb);
  const r = compare(e, measured([
    tagged("10:10", { backgroundColor: "rgb(18, 19, 25)", width: 240, height: 800, x: 0, y: 0 }, "tag-alias"),
    tagged("I10:10;2:1", { fontFamily: "Inter", fontSize: 14, color: "rgb(51, 51, 51)", text: "Acme", textBox: { x: 16, w: 30 } }, "tag-shared-path"),
  ], { tagsNotInExpectation: { count: 3, ids: [{ id: "10:20", elements: 1 }, { id: "I10:20;2:1", elements: 1 }, { id: "I99:1;4:4", elements: 2 }] } }));
  const sh = r.coverage.sharedShell;
  safe("a shell matched through another screen's id: coverage.sharedShell {Sidebar 10:10, measured 2 of its specs}", () =>
    sh?.instances.length === 1 && sh.instances[0]?.nodeId === "10:10" && sh.instances[0].setName === "Sidebar" && sh.measured === 2 && sh.expected === (e.nodes.filter((n) => n.nodeId === "10:10" || n.nodeId.startsWith("I10:10;")).length));
  safe("the headline says 'nodes measured a/b (shared shell c/d)'", () => new RegExp(`nodes measured ${r.coverage.nodesMeasured}/${r.coverage.nodesExpected} \\(shared shell 2/${sh?.expected ?? -1}\\)`).test(r.headline));
  safe("informational: the verdict reasons do not mention the shell", () => !r.why.some((w) => /shell/.test(w)));
  safe("the untagged Chevron set inside the shell is listed apart (untaggedInstanceSetsInShell), not under untaggedInstanceSets", () =>
    r.untaggedInstanceSetsInShell?.some((s) => s.setName === "Chevron") === true && !r.untaggedInstanceSets.some((s) => s.setName === "Chevron"));
  safe("…and the .md has its own section", () => /## Instance sets with no evidence, inside the shared shell \(/.test(reportToMarkdown(r)));
  const anchored = compare(e, measured([tagged("10:10", { backgroundColor: "rgb(18, 19, 25)", width: 240, height: 800 }, "tag")]), { plan: usingPlan({ anchors: { "10:10": { shared: true } } }) });
  safe("plan anchors[<instance>].shared: true marks the shell even when every match is by its own tag", () => anchored.coverage.sharedShell?.instances[0]?.nodeId === "10:10");
  const plain = compare(e, measured([tagged("10:10", { backgroundColor: "rgb(18, 19, 25)", width: 240, height: 800 }, "tag")]));
  safe("no other-screen match and no anchor: no sharedShell", () => plain.coverage.sharedShell === undefined && !/shared shell/.test(plain.headline));

  // the foreign tags, classified
  const ft = r.probe.foreignTags;
  safe("foreign tags: total 3 = 1 prefix drift (I10:20;2:1 — an expected suffix) + 1 alias (10:20) + 1 unknown", () =>
    ft?.total === 3 && ft.prefixDrift === 1 && ft.alias === 1 && ft.unknown === 1 && ft.sample[0] === "I99:1;4:4");
  safe("headline note (informational) and an .md line", () => /3 foreign tag\(s\) \(1 prefix drift, 1 alias, 1 unknown\)/.test(r.headline) && /3 tag\(s\)\/id\(s\) on the page name no node of this expectation/.test(reportToMarkdown(r)));
  // (one foreign id with an expected suffix is matched through it — shared-component-path; two are ambiguous and stay foreign)
  const hand = compare(e, measured([tagged("I77:7;2:1", { fontFamily: "Inter" }, "data-dt-node"), tagged("I78:8;2:1", { fontFamily: "Inter" }, "data-dt-node")]));
  const bad = readableMeasured({ nodes: [], tagsNotInExpectation: "three" });
  safe("a malformed measured.tagsNotInExpectation is dropped with a note (the measurements still compare)", () =>
    !!bad && bad.doc.tagsNotInExpectation === undefined && bad.notes.some((n) => /tagsNotInExpectation/.test(n)));
  safe("…and it is a known top-level key (not listed as unknown)", () => !(r.probe.unknownTopLevelKeys || []).some((k) => k.key === "tagsNotInExpectation"));
  safe("a hand-written probe's measured ids outside the expectation are classified too (2 prefix drift)", () => hand.probe.foreignTags?.prefixDrift === 2 && hand.probe.foreignTags.total === 2);
}

// ---------------------------------------------------------------- overfull padding sides, per-side strokes, dropped specs, mutation gaps, alias content
console.log("overfull padding sides, per-side strokes, dropped specs, mutation gaps, alias content:");
{
  const card: NodeInput = { type: "FRAME", id: "9:1", name: "Card", box: { w: 300, h: 120 }, fills: [{ type: "solid", color: "#f5f5f5" }], radius: 8 };
  const e = expect1([card]);
  const red = (mb: string, w = 300): MeasuredNode => node("9:1", { backgroundColor: "rgb(255, 0, 0)", width: w, height: 120, borderRadius: 8, opacity: 1, tag: "div", display: "block" }, mb);
  const frameNode = node("1:1", { backgroundColor: "rgb(255, 255, 255)", width: 1280, height: 800, x: 0, y: 0, opacity: 1 }, "frame");
  const structural = compare(e, measured([frameNode, red("structural")]));
  const byPos = compare(e, measured([frameNode, red("position")]));
  const byTag = compare(e, measured([frameNode, red("tag")]));
  safe("a wrong background on a 'structural' match (capped low): verdict incomplete with 'low-confidence matches — tag these elements', not pass", () =>
    structural.verdict === "incomplete" && structural.why.some((w) => /1 delta\(s\) on low-confidence matches — tag these elements/.test(w)) && structural.summary.lowConfidence === 1);
  safe("…the same on a position match: incomplete (never pass, never fail)", () => byPos.verdict === "incomplete" && deltaOn(byPos, "9:1", /background/)?.severity === "low");
  safe("…a tag match fails", () => byTag.verdict === "fail");
  safe("the headline counts the capped deltas", () => /\(\+1 capped on low-confidence matches\)/.test(structural.headline));
  const w: PlanWaiver = { nodeId: "9:1", field: "match (size)", designed: [300, 120], built: [640, 120], exportContentSha256: e.exportContentSha256, reason: "the card is full-width here", decidedBy: "Sam Doe", decidedAt: "2026-10-01T02:00:00Z" };
  const waived = compare(e, measured([frameNode, red("tag", 640)]), { plan: usingPlan({ waivers: [w] }) });
  safe("a waiver on match (size) lifts the size cap (tag match, no match cap): the red background is high again → fail", () =>
    waived.verdict === "fail" && deltaOn(waived, "9:1", /background/)?.severity === "high" && deltaOn(waived, "9:1", /background/)?.cappedFrom === undefined && !!deltaOn(waived, "9:1", /match/)?.accepted);

  // Figma insets the first child of a start-aligned overfull box by its start padding
  const e3 = expect1([{ type: "FRAME", id: "9:2", name: "Brand", box: { w: 247, h: 40 }, fills: [{ type: "solid", color: "#111111" }], layout: { display: "flex", padding: [0, 28, 0, 28] },
    children: [{ type: "FRAME", id: "9:3", name: "Logo", box: { w: 224, h: 40 }, fills: [{ type: "solid", color: "#222222" }] }] }]);
  safe("fixed 247, padding 28+28, 224 child, start-aligned: only the RIGHT side is skipped", () => JSON.stringify(spec(e3, "9:2")?.paddingSkip) === JSON.stringify(["right"]) && /start-aligned/.test(ncOn(e3, "9:2", /padding \(right\)/)?.why ?? ""));
  const r3 = compare(e3, measured([node("9:2", { backgroundColor: "rgb(17, 17, 17)", width: 247, height: 40, padding: [0, 0, 0, 0], opacity: 1 })]));
  safe("…so a build with no left padding is still a padding delta", () => !!deltaOn(r3, "9:2", /^padding$/));

  // per-side weights + align
  const e4 = expect1([{ type: "FRAME", id: "9:4", name: "Row", box: { w: 300, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }], strokes: { colors: ["#e6e6e6"], weights: { bottom: 1 }, align: "inside" } }]);
  safe("strokes {weights:{bottom:1}, align:inside} → borderWidths [0,0,1,0] AND strokeAlign inside", () => JSON.stringify(spec(e4, "9:4")?.borderWidths) === "[0,0,1,0]" && spec(e4, "9:4")?.strokeAlign === "inside");
  // per-side widths are compared side by side — a uniform border where the design has only a bottom one is a delta
  const eS = expect1([{ type: "FRAME", id: "9:12", name: "Rule", box: { w: 300, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }], strokes: { colors: ["#e6e6e6"], weights: { bottom: 2 }, align: "inside" } }]);
  const sideStyles = (borderWidths: NonNullable<MeasuredStyles["borderWidths"]> | null, extra: MeasuredStyles = {}): MeasuredStyles =>
    ({ backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(230, 230, 230)", borderWidth: 2, borderWidths, width: 300, height: 40, opacity: 1, ...extra });
  const uni = compare(eS, measured([node("9:12", sideStyles([1, 1, 1, 1], { borderWidth: 1 }))]));
  safe("borderWidths [0,0,2,0] vs a uniform 1px border: deltas on top, right, bottom and left; verdict not pass",
    () => ["top", "right", "bottom", "left"].every((s) => !!deltaOn(uni, "9:12", new RegExp(`^border-width \\(${s}\\)$`))) && uni.verdict !== "pass");
  safe("…the same bottom-only border measured: no border-width delta", () => !deltaOn(compare(eS, measured([node("9:12", sideStyles([0, 0, 2, 0]))])), "9:12", /border-width/));
  safe("…a measured file without borderWidths: 'the probe did not report this property'", () => {
    const { borderWidths: _bw, ...old } = sideStyles(null);
    return (compare(eS, measured([node("9:12", old)])).fieldsNotMeasured ?? []).some((g) => g.nodeId === "9:12" && g.field === "border-width" && /did not report/.test(g.why));
  });
  safe("…on an inline element too (inline elements draw borders): a missing bottom side is a delta",
    () => !!deltaOn(compare(eS, measured([node("9:12", sideStyles([0, 0, 0, 0], { display: "inline", borderWidth: 0 }))])), "9:12", /^border-width \(bottom\)$/));
  const eHalf = expect1([{ type: "FRAME", id: "9:13", name: "Hairline", box: { w: 300, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }], strokes: { colors: ["#e6e6e6"], weights: { bottom: 0.5 } } }]);
  safe("a 0.5px bottom side draws as a 1px CSS border: [0,0,1,0] passes", () => !deltaOn(compare(eHalf, measured([node("9:13", sideStyles([0, 0, 1, 0], { borderWidth: 1 }))])), "9:13", /border-width/));

  // border-collapse: one line between two cells (styles.sharedEdges: who is across, and the line drawn)
  const cellNode = (id: string, weights: Record<string, number>): NodeInput => ({ type: "FRAME", id, name: `Cell ${id}`, box: { w: 100, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }], strokes: { colors: ["#e6e6e6"], weights, align: "inside" } });
  const eC = expect1([cellNode("9:20", { top: 1, left: 1 }), cellNode("9:21", { top: 1, left: 1 }), cellNode("9:22", { top: 1 }), { type: "FRAME", id: "9:23", name: "Plain Cell", box: { w: 100, h: 40 }, fills: [{ type: "solid", color: "#ffffff" }] }]);
  type Edge = { dt: string | null; line: number | null; outer?: true };
  type Edges = [Edge[], Edge[], Edge[], Edge[]];
  const cellM = (id: string, bw: number[], edges?: Edges, extra: MeasuredStyles = {}): MeasuredNode => node(id, { ...sideStyles(bw, { borderWidth: 1, width: 100, ...extra }), ...(edges ? { sharedEdges: edges } : {}) });
  const sideRows = (r: VerifyReportV2, id: string): string[] => r.deltas.filter((d) => d.nodeId === id && d.field.startsWith("border-width")).map((d) => `${d.field.slice(14, -1)} ${String(d.expected)}→${String(d.actual)}`);
  const sideUnknown = (r: VerifyReportV2, id: string): string[] => r.unverifiable.filter((u) => u.nodeId === id && /collapsed table/.test(u.why)).map((u) => u.field.slice(14, -1));
  /** Cell 9:20 (design: top 1, left 1) with `edge` across its right side */
  const cells = (edge: Edge[], bw = [1, 1, 0, 1]): VerifyReportV2 => compare(eC, measured([cellM("9:20", bw, [[], edge, [], []])]));
  const same = (got: string[], want: string[]): boolean => JSON.stringify(got) === JSON.stringify(want);
  safe("a collapsed cell: the line on its right is the neighbour's left stroke in the design → no delta; its extra outer bottom edge is one", () =>
    same(sideRows(cells([{ dt: "9:21", line: 1 }], [1, 1, 1, 1]), "9:20"), ["bottom 0→1"]));
  safe("…an untagged table's own border is the stroke of whichever layer around the cell has it, never the widest one; one no layer has is unverifiable", () => {
    const e: Parameters<typeof compare>[0] = { frame: {}, nodes: [{ nodeId: "9:30", name: "Card", type: "FRAME", borderWidths: [0, 0, 8, 0] }, { nodeId: "9:31", name: "Table", type: "FRAME", borderWidth: 1 },
      { nodeId: "9:32", name: "Cell", type: "FRAME", borderWidths: [0, 1, 0, 0], ancestorIds: ["9:31", "9:30"] }] };
    const at = (line: number): VerifyReportV2 => compare(e, measured([{ ...node("9:32", sideStyles([0, 1, 0, 0])), styles: { ...sideStyles([0, 1, 0, 0]), sharedEdges: [[], [], [{ dt: null, line, outer: true, row: true, by: [{ dt: null, side: 2, table: true }] }], []] } }]));
    return same(sideRows(at(1), "9:32"), []) && sideUnknown(at(1), "9:32").length === 0 && same(sideUnknown(at(5), "9:32"), ["bottom"]);
  });
  safe("…nobody across (or separate borders, no sharedEdges): its own width decides", () => same(sideRows(compare(eC, measured([cellM("9:20", [1, 1, 1, 1])])), "9:20"), ["right 0→1", "bottom 0→1"]));
  safe("…neither cell has that line in the design (the neighbour states other sides, or no stroke at all): a delta", () =>
    same(sideRows(cells([{ dt: "9:22", line: 1 }]), "9:20"), ["right 0→1"]) && same(sideRows(cells([{ dt: "9:23", line: 1 }]), "9:20"), ["right 0→1"]));
  safe("…a line thicker than either stroke: a delta against the designed line", () => same(sideRows(cells([{ dt: "9:21", line: 3 }], [1, 3, 0, 1]), "9:20"), ["right 1→3"]));
  safe("…two cells across the edge, one without the line in the design: a delta", () => same(sideRows(cells([{ dt: "9:21", line: 1 }, { dt: "9:22", line: 1 }]), "9:20"), ["right 0→1"]));
  safe("…beside a cell that is no node of the design: unverifiable, never a delta and never silent", () =>
    [null, "5:5"].every((dt) => { const r = cells([{ dt, line: 1 }]); return same(sideRows(r, "9:20"), []) && same(sideUnknown(r, "9:20"), ["right"]); }));
  safe("…also when this cell's own width is right and the line is all the unknown neighbour's", () => { const r = cells([{ dt: "5:5", line: 3 }], [1, 0, 0, 1]); return same(sideRows(r, "9:20"), []) && same(sideUnknown(r, "9:20"), ["right"]); });
  safe("…all the neighbour's, which the design draws without a stroke (so it has no border row of its own): a delta here", () => same(sideRows(cells([{ dt: "9:23", line: 3 }], [1, 0, 0, 1]), "9:20"), ["right 0→3"]));
  safe("…all the neighbour's, which states its own strokes: that cell reports it, once", () => {
    const r = compare(eC, measured([cellM("9:20", [1, 0, 0, 1], [[], [{ dt: "9:21", line: 3 }], [], []]), cellM("9:21", [1, 0, 0, 3], [[], [], [], [{ dt: "9:20", line: 3 }]])]));
    return same(sideRows(r, "9:20"), []) && same(sideRows(r, "9:21"), ["left 1→3"]);
  });
  // the cell across reports the line only when it judges it: side by side, at rest, on a border of its own
  const beside = (over: Partial<VerifySpec>, m: MeasuredNode | null): string[] => sideRows(compare({ frame: {}, nodes: [{ nodeId: "9:20", name: "A", type: "FRAME", borderWidths: [1, 1, 0, 1] }, { nodeId: "9:21", name: "B", type: "FRAME", ...over }] },
    measured([cellM("9:20", [1, 1, 0, 1], [[], [{ dt: "9:21", line: 3 }], [], []]), ...(m ? [m] : [])])), "9:20");
  const across: Edges = [[], [], [], [{ dt: "9:20", line: 3 }]];
  safe("…the line is wrong and the cell across does not judge it (not measured, drawn hovered, a uniform border, a ring): a delta here", () =>
    same(beside({ borderWidths: [0, 0, 0, 1] }, cellM("9:21", [0, 0, 0, 3], across)), [])
    && [beside({ borderWidths: [0, 0, 0, 1] }, null), beside({ borderWidths: [0, 0, 0, 1], drawnState: "hover" }, cellM("9:21", [0, 0, 0, 3], across)), beside({ borderWidth: 1 }, cellM("9:21", [1, 1, 1, 3])),
      beside({ borderWidths: [0, 0, 0, 1] }, cellM("9:21", [0, 0, 0, 1], across, { strokeFrom: "box-shadow", strokeAlign: "inside" }))].every((r) => same(r, ["right 1→3"])));
  safe("…a neighbour that draws the shared stroke as its own inset ring: nothing is missing on the shared line, on either cell", () => {
    const r = compare({ frame: {}, nodes: [{ nodeId: "9:20", name: "A", type: "FRAME", borderWidths: [1, 0, 0, 1] }, { nodeId: "9:21", name: "B", type: "FRAME", borderWidths: [0, 0, 0, 1] }] },
      measured([cellM("9:20", [1, 0, 0, 1], [[], [{ dt: "9:21", line: 0 }], [], []]), cellM("9:21", [0, 0, 0, 1], [[], [], [], []], { strokeFrom: "box-shadow", strokeAlign: "inside" })]));
    return same(sideRows(r, "9:20"), []) && same(sideRows(r, "9:21"), []);
  });
  safe("…this cell measured hovered, its neighbour at rest: the hovered line is a delta here", () => {
    const a: VerifySpec = { nodeId: "9:20", name: "A", type: "FRAME", borderWidths: [1, 1, 0, 1], drawnState: "hover", drawnStateWhy: "State=Hover", drawnStateOwn: true };
    const edges: Edges = [[], [{ dt: "9:21", line: 3 }], [], []];
    return same(sideRows(compare({ frame: {}, nodes: [a, { nodeId: "9:21", name: "B", type: "FRAME", borderWidths: [0, 0, 0, 1] }] },
      measured([{ ...cellM("9:20", [1, 1, 0, 1]), states: { hover: { styles: { ...sideStyles([1, 1, 0, 1]), sharedEdges: edges } } } }, cellM("9:21", [0, 0, 0, 1], [[], [], [], [{ dt: "9:20", line: 1 }]])])), "9:20"), ["right 1→3"]);
  });
  safe("…an edge that could not be worked out: unverifiable, right or wrong", () =>
    [[1, 1, 0, 1], [1, 0, 0, 1]].every((bw) => { const r = cells([{ dt: null, line: null }], bw); return same(sideRows(r, "9:20"), []) && same(sideUnknown(r, "9:20"), ["right"]); }));
  safe("…the part of an edge with no cell across: an extra line there is a delta, beside a neighbour that has it designed", () =>
    same(sideRows(cells([{ dt: "9:21", line: 1 }, { dt: null, line: 1, outer: true }]), "9:20"), ["right 0→1"]) && same(sideRows(cells([{ dt: null, line: 0, outer: true }], [1, 0, 0, 1]), "9:20"), []));
  const left = (bw: number[], line: number, dt: string | null = "5:5"): string[] => sideRows(compare(eC, measured([cellM("9:20", bw, [[], [], [], [{ dt, line }]])])), "9:20");
  safe("…a designed left line drawn by the cell on its left → no delta; drawn by neither → a delta", () => same(left([1, 0, 0, 0], 1), []) && same(left([1, 0, 0, 0], 0), ["left 1→0"]));
  safe("…a designed line the cell across removes (`border-style: hidden`): a delta, though this cell's own width is right", () => same(left([1, 0, 0, 1], 0), ["left 1→0"]) && same(left([1, 0, 0, 1], 0, "9:22"), ["left 1→0"]));
  safe("…a designed line the unknown neighbour draws thicker: a delta", () => same(left([1, 0, 0, 1], 3), ["left 1→3"]));
  safe("…a ring ignores sharedEdges (it is the cell's own)", () => sideRows(compare(eC, measured([cellM("9:20", [1, 1, 1, 1], [[], [{ dt: "9:21", line: 1 }], [], []], { strokeFrom: "box-shadow", strokeAlign: "inside" })])), "9:20").includes("right 0→1"));
  safe("…a malformed sharedEdges is ignored; a real one is a known key", () => cells([{ dt: "9:21", line: -1 }]).deltas.some((d) => d.field === "border-width (right)") && cells([{ dt: "9:21", line: 1 }]).probe.unknownKeys.length === 0);
  safe("…a hovered cell that shares nothing any more (its state's own empty sharedEdges) never borrows the resting neighbour", () => {
    const hover: VerifySpec = { nodeId: "9:20", name: "Cell", type: "FRAME", borderWidths: [1, 0, 0, 1], drawnState: "hover", drawnStateWhy: "State=Hover", drawnStateOwn: true };
    const at = (edges: Edges): string[] => sideRows(compare({ frame: {}, nodes: [hover, { nodeId: "9:21", name: "Next", type: "FRAME", borderWidths: [1, 0, 0, 1] }] }, measured([{ ...cellM("9:20", [1, 1, 0, 1], [[], [{ dt: "9:21", line: 1 }], [], []]), states: { hover: { styles: { ...sideStyles([1, 1, 0, 1]), sharedEdges: edges } } } }])), "9:20");
    return same(at([[], [], [], []]), ["right 0→1"]) && same(at([[], [{ dt: "9:21", line: 1 }], [], []]), []);
  });

  // strokesInLayout: a hug box whose stroke the build draws as a ring (no layout space) measures 2×weight smaller
  const eL = expect1([{ type: "FRAME", id: "9:14", name: "Chip", box: { w: 82, h: 32 }, widthMode: "hug", fills: [{ type: "solid", color: "#ffffff" }], strokesInLayout: true, strokes: { colors: ["#e6e6e6"], weight: 1, align: "inside" } }]);
  safe("strokesInLayout is carried onto the spec", () => spec(eL, "9:14")?.strokesInLayout === true);
  const ringed = (from: NonNullable<MeasuredStyles["strokeFrom"]>, w: number): VerifyReportV2 => compare(eL, measured([node("9:14", { backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(230, 230, 230)", borderWidth: 1, borderWidths: [1, 1, 1, 1], strokeFrom: from, strokeAlign: "inside", width: w, height: 32, opacity: 1 })]));
  const NOTE = "stroke drawn without layout space — the design's stroke takes layout space (strokesInLayout); use a real border with box-sizing: border-box, not a box-shadow ring";
  safe("hug + ring + width 2×weight short: the width delta's note says the stroke takes no layout space", () => (deltaOn(ringed("box-shadow", 80), "9:14", /^width$/)?.note ?? "").includes(NOTE));
  safe("…the same with a real border: no such note", () => !(deltaOn(ringed("border", 80), "9:14", /^width$/)?.note ?? "").includes("without layout space"));
  safe("…a ring but 20px short: no such note", () => !(deltaOn(ringed("box-shadow", 62), "9:14", /^width$/)?.note ?? "").includes("without layout space"));

  // a node whose only checkable value was excluded says so
  const e5 = expect1([{ type: "FRAME", id: "9:5", name: "Hit Area", box: { w: 200, h: 36 }, radius: 8 }]);
  safe("a frame whose only value was an invisible radius: no spec, and a notComparable 'node' row 'it draws nothing'", () => !spec(e5, "9:5") && /node not checked: it draws nothing/.test(ncOn(e5, "9:5", /^node$/)?.why ?? ""));

  // mutation gaps
  const e6 = expect1([
    { type: "FRAME", id: "9:6", name: "Panel", box: { w: 300, h: 120 }, fills: [{ type: "solid", color: "#eeeeee" }] },
    { type: "TEXT", id: "9:7", name: "Two Lines", text: "Ok", font: TXT, autoResize: "height", truncate: true, maxLines: 2, box: { w: 200, h: 40 }, renderBox: { x: 0, y: 0, w: 14, h: 11 } },
    { type: "FRAME", id: "9:8", name: "Lopsided", box: { w: 224, h: 40 }, fills: [{ type: "solid", color: "#111111" }], layout: { display: "flex", justifyContent: "center", padding: [0, 40, 0, 60] },
      children: [{ type: "FRAME", id: "9:9", name: "Mark", box: { w: 104, h: 40 }, fills: [{ type: "solid", color: "#222222" }] }] },
  ]);
  const wide = compare(e6, measured([node("9:6", { backgroundColor: "rgb(238, 238, 238)", width: 450, height: 120, opacity: 1 })]));
  safe("1.5x wider (300 → 450, 150px off): not a size suspect (needs >= 2x)", () => !deltaOn(wide, "9:6", /match/) && deltaOn(wide, "9:6", /^width$/)?.severity === "medium");
  safe("maxLines 2 (several lines) even when the ink fits: width notComparable", () => spec(e6, "9:7")?.width === undefined && !!ncOn(e6, "9:7", /^width$/));
  safe("centred but UNEQUAL padding (60/40): not skipped", () => spec(e6, "9:8")?.paddingSkip === undefined && !!spec(e6, "9:8")?.padding);
  const tall = compare(expect1([]), measured([node("1:1", { backgroundColor: "rgb(255, 255, 255)", width: 1280, height: 2400, x: 0, y: 0, opacity: 1 }, "frame")]));
  safe("the frame root only taller (page scrolls, 800 → 2400): no size suspect", () => !deltaOn(tall, "1:1", /match/));

  // sibling stamping
  const popup = (inst: string, sfx: string, title: string, sourceFile: string | undefined, extra: NodeInput[] = []): ScreenDoc => screenExport([{ type: "FRAME", id: inst === "11:10" ? "1:1" : "1:2", name: inst === "11:10" ? "Orders" : "Customers", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children: [
    { type: "INSTANCE", id: inst, name: "Popup", box: { x: 400, y: 200, w: 480, h: 300 }, fills: [{ type: "solid", color: "#1d1d1f" }], mainComponent: { name: "Popup", key: "k-popup", setName: "Popup" }, children: [
      { type: "FRAME", id: `I${inst};5:${sfx}`, name: "Header", fills: [{ type: "solid", color: "#2a2a30" }], children: [
        { type: "TEXT", id: `I${inst};5:${sfx}1`, name: "Title", text: title, font: TXT },
        { type: "INSTANCE", id: `I${inst};5:${sfx}2`, name: "Close", box: { w: 16, h: 16 }, fills: [{ type: "solid", color: "#ffffff" }], mainComponent: { name: "x-close", key: "k-x", setName: "x-close" } },
      ] }, ...extra] }] }], { screen: inst === "11:10" ? "Orders" : "Customers", ...(sourceFile ? { sourceFile } : {}) });
  const ROWS: IndexRow[] = [{ id: "1:1", name: "Orders", file: "pages/Main/Orders__1_1.json", sourceFile: "Sample Kit" }, { id: "1:2", name: "Customers", file: "pages/Main/Customers__1_2.json" }];
  const withPopup = (sib: ScreenDoc, own = popup("11:10", "1", "Add Item", "Sample Kit")) => buildExpectation([{ doc: own, label: "Orders" }], { index: { layers: ROWS }, readSibling: (f) => (f === "pages/Main/Customers__1_2.json" ? sib : null) });
  const diffTitle = withPopup(popup("11:20", "2", "Edit Category", "Sample Kit"));
  safe("the close icon (no text, same key + path) under titles 'Add Item' vs 'Edit Category': no alias", () => spec(diffTitle, "I11:10;5:12")?.aliases === undefined);
  const sameTitle = withPopup(popup("11:20", "2", "Add Item", "Sample Kit"));
  safe("…same title: the close icon gets its alias", () => JSON.stringify(spec(sameTitle, "I11:10;5:12")?.aliases) === JSON.stringify(["I11:20;5:22"]));
  const unstamped = withPopup(popup("11:20", "2", "Add Item", undefined));
  safe("a stamped screen + an unstamped sibling export (unnamed row): aliases are built", () => JSON.stringify(spec(unstamped, "I11:10;5:12")?.aliases) === JSON.stringify(["I11:20;5:22"]));
  const otherFile = withPopup(popup("11:20", "2", "Add Item", "Other Kit"));
  safe("a stamped screen + a sibling export stamped with ANOTHER file (unnamed row): no aliases", () => otherFile.nodes.every((n) => n.aliases === undefined));
  // the sibling's id for the close icon carries the suffix of ANOTHER spec of this screen
  const clash = withPopup(popup("11:20", "2", "Add Item", "Sample Kit"), popup("11:10", "1", "Add Item", "Sample Kit", [{ type: "FRAME", id: "I11:10;5:22", name: "Footer", fills: [{ type: "solid", color: "#333333" }] }]));
  safe("an alias whose `;` suffix is ANY expected spec's suffix is left out", () => spec(clash, "I11:10;5:12")?.aliases === undefined);

  // padding by side
  const e7 = expect1([{ type: "FRAME", id: "9:10", name: "Logo", box: { w: 224, h: 40 }, fills: [{ type: "solid", color: "#111111" }], layout: { display: "flex", justifyContent: "center", padding: [4, 60, 4, 60] },
    children: [{ type: "FRAME", id: "9:11", name: "Mark", box: { w: 104, h: 32 }, fills: [{ type: "solid", color: "#222222" }] }] }]);
  const prevOf = (exp: number[], act: number[]): VerifyReport => ({ schema: "designtwin/verify-report@2", verdict: "fail", coverage: { nodesExpected: 1, nodesMeasured: 1, fieldsChecked: 1 }, inputs: { measuredSha256: "a".repeat(64) },
    deltas: [{ severity: "medium", nodeId: "9:10", field: "padding", expected: exp, actual: act, delta: 60 }] });
  const nowM = measured([node("9:10", { backgroundColor: "rgb(17, 17, 17)", width: 224, height: 40, padding: [4, 0, 4, 0], opacity: 1 })]);
  const lr = compare(e7, nowM, { measuredSha256: "b".repeat(64), against: { file: "Logo.report.json", report: prevOf([4, 60, 4, 60], [4, 0, 4, 0]) } }).against?.deltas;
  const tb = compare(e7, nowM, { measuredSha256: "b".repeat(64), against: { file: "Logo.report.json", report: prevOf([4, 60, 4, 60], [12, 60, 12, 60]) } }).against?.deltas;
  safe("a previous padding delta on the now-skipped left/right sides: nowUnverifiable", () => lr?.nowUnverifiable?.length === 1 && lr.fixed === 0);
  safe("…one on top/bottom (still compared, now right): fixed, not nowUnverifiable", () => tb?.fixed === 1 && !tb.nowUnverifiable);

  // a text-width waiver, and an expectation without textInk
  const eT = expect1([{ type: "TEXT", id: "2:1", name: "Date", text: "Date", font: TXT, autoResize: "height", box: { w: 121, h: 20 }, renderBox: { x: 116.62, y: 74, w: 32.14, h: 11 } }]);
  const oldW: PlanWaiver = { nodeId: "2:1", field: "width", designed: 121, built: 33.9, exportContentSha256: eT.exportContentSha256, reason: "box", decidedBy: "Sam Doe", decidedAt: "2026-09-30T00:00:00Z" };
  const rc = compare(eT, measured([node("2:1", { fontFamily: "Inter", fontSize: 14, color: "rgb(51, 51, 51)", text: "Date", textBox: { x: 16, w: 20 }, opacity: 1 })]), { plan: usingPlan({ waivers: [oldW] }) });
  safe("a 'width' waiver on a TEXT compared by ink: unused 'compared as width (text ink)'", () => rc.waivers.unused.some((u) => u.nodeId === "2:1" && /compared as 'width \(text ink\)'/.test(u.why ?? "")));
  const { textInk: _ink, ...oldTol } = eT.tolerance ?? {};
  const rd = compare({ ...eT, tolerance: oldTol }, measured([]));
  safe("an expectation whose tolerance has no textInk (an older expectation): a note 're-run --expect'", () => (rd.probe.inputNotes || []).some((n) => /older verify-screen.*re-run --expect/.test(n)) && !(compare(eT, measured([])).probe.inputNotes || []).some((n) => /older verify-screen/.test(n)));
}

// ---------------------------------------------------------------- overfull alignment, wrap, space-*, size waiver, sibling file
console.log("overfull alignment per axis, wrap, space-*, the size-waiver cap, nearest texted ancestor, resolved sibling file:");
{
  const box = (id: string, layout: NonNullable<NodeInput["layout"]>, w: number, h: number, kids: Array<[number, number]>): NodeInput =>
    ({ type: "FRAME", id, name: `Box ${id}`, box: { w, h }, fills: [{ type: "solid", color: "#ffffff" }], layout, children: kids.map(([cw, ch], i): NodeInput => ({ type: "FRAME", id: `${id}${i}`, name: `Kid ${i}`, box: { w: cw, h: ch }, fills: [{ type: "solid", color: "#eeeeee" }] })) });
  const e = expect1([
    // row, alignItems flex-end, overfull on y (8+8+40 > 40): the overflow runs out at the TOP
    box("12:1", { display: "flex", alignItems: "flex-end", padding: [8, 0, 8, 0] }, 100, 40, [[40, 40]]),
    // column, justifyContent flex-end (main = y) overfull on y; alignItems center overfull on x
    box("12:2", { display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", padding: [8, 8, 8, 8] }, 40, 40, [[40, 40]]),
    // start-aligned, overfull on x, right padding 0: the lost side has no padding → nothing skipped
    box("12:3", { display: "flex", padding: [0, 0, 0, 16] }, 100, 40, [[100, 40]]),
    // a wrapping chip list: 200 wide, padding 16, 4×60 chips gap 8 — the end padding sets the wrap point
    box("12:4", { display: "flex", flexWrap: "wrap", gap: 8, padding: [16, 16, 16, 16] }, 200, 120, [[60, 24], [60, 24], [60, 24], [60, 24]]),
    // space-around overfull on the main axis: CSS centres it → both sides
    box("12:5", { display: "flex", justifyContent: "space-around", padding: [0, 20, 0, 20] }, 100, 40, [[50, 40], [50, 40]]),
  ]);
  const skipOf = (id: string): string => JSON.stringify(spec(e, id)?.paddingSkip ?? null);
  safe("row + alignItems flex-end, overfull on y: paddingSkip [top]", () => skipOf("12:1") === '["top"]');
  safe("column + justifyContent flex-end (y) and alignItems center (x), both overfull: skip top AND left/right", () => {
    const sk = spec(e, "12:2")?.paddingSkip ?? [];
    return sk.length === 3 && ["top", "left", "right"].every((x) => sk.some((y) => y === x)) && !!ncOn(e, "12:2", /padding \(top\)/) && !!ncOn(e, "12:2", /padding \(left\/right\)/);
  });
  safe("start-aligned overfull whose right padding is 0: no paddingSkip (the left padding still shows)", () => skipOf("12:3") === "null" && !!spec(e, "12:3")?.padding);
  safe("[wrap] a wrapping list's main axis is not overfull (end padding sets the wrap point): no skip", () => skipOf("12:4") === "null");
  safe("[space-around] overfull space-around centres: both sides skipped", () => skipOf("12:5") === '["left","right"]' && !!ncOn(e, "12:5", /padding \(left\/right\)/));

  // refined: a size waiver lifts only the size cap
  const eC = expect1([{ type: "FRAME", id: "12:6", name: "Card", box: { w: 300, h: 120 }, fills: [{ type: "solid", color: "#f5f5f5" }] }]);
  const wv: PlanWaiver = { nodeId: "12:6", field: "match (size)", designed: [300, 120], built: [640, 120], exportContentSha256: eC.exportContentSha256, reason: "full-width here", decidedBy: "Sam Doe", decidedAt: "2026-10-01T02:00:00Z" };
  const big = (mb: string): MeasuredNode => node("12:6", { backgroundColor: "rgb(255, 0, 0)", width: 640, height: 120, opacity: 1, tag: "div" }, mb);
  const noWaiver = compare(eC, measured([big("position")]));
  safe("[refined] a position match + size suspect: the background records cappedBy [size, match]", () => JSON.stringify(deltaOn(noWaiver, "12:6", /background/)?.cappedBy) === '["size","match"]');
  const tagW = compare(eC, measured([big("tag")]), { plan: usingPlan({ waivers: [wv] }) });
  safe("[refined] tag match + size suspect + waiver: background back to high → fail", () => deltaOn(tagW, "12:6", /background/)?.severity === "high" && tagW.verdict === "fail");
  const posW = compare(eC, measured([big("position")]), { plan: usingPlan({ waivers: [wv] }) });
  safe("[refined] position match + size suspect + waiver: background stays low (capped by match) → incomplete via the waiver", () => {
    const d = deltaOn(posW, "12:6", /background/);
    return d?.severity === "low" && d.cappedFrom === "high" && JSON.stringify(d.cappedBy) === '["match"]' && posW.verdict === "incomplete" && posW.why.some((x) => /low-confidence matches/.test(x));
  });

  // the NEAREST texted ancestor decides
  const card2 = (inst: string, sfx: string, parentText: string, grandText: string, sourceFile: string | undefined): ScreenDoc => screenExport([{ type: "FRAME", id: inst === "13:10" ? "1:1" : "1:2", name: inst === "13:10" ? "Orders" : "Customers", box: { x: 100, y: 50, w: 1280, h: 800 }, fills: [{ type: "solid", color: "#ffffff" }], children: [
    { type: "INSTANCE", id: inst, name: "Panel", box: { x: 400, y: 200, w: 480, h: 300 }, fills: [{ type: "solid", color: "#1d1d1f" }], mainComponent: { name: "Panel", key: "k-panel", setName: "Panel" }, children: [
      { type: "FRAME", id: `I${inst};6:${sfx}`, name: "Body", fills: [{ type: "solid", color: "#2a2a30" }], children: [
        { type: "TEXT", id: `I${inst};6:${sfx}1`, name: "Caption", text: grandText, font: TXT },
        { type: "FRAME", id: `I${inst};6:${sfx}2`, name: "Row", fills: [{ type: "solid", color: "#333333" }], children: [
          { type: "TEXT", id: `I${inst};6:${sfx}3`, name: "Label", text: parentText, font: TXT },
          { type: "INSTANCE", id: `I${inst};6:${sfx}4`, name: "Icon", box: { w: 16, h: 16 }, fills: [{ type: "solid", color: "#ffffff" }], mainComponent: { name: "Icon", key: "k-icon", setName: "Icon" } },
        ] },
      ] },
    ] }] }], { screen: inst === "13:10" ? "Orders" : "Customers", ...(sourceFile ? { sourceFile } : {}) });
  const ROWS: IndexRow[] = [{ id: "1:1", name: "Orders", file: "pages/Main/Orders__1_1.json", sourceFile: "Sample Kit" }, { id: "1:2", name: "Customers", file: "pages/Main/Customers__1_2.json" }];
  const pair = (own: ScreenDoc, sib: ScreenDoc) => buildExpectation([{ doc: own, label: "Orders" }], { index: { layers: ROWS }, readSibling: (f) => (f === "pages/Main/Customers__1_2.json" ? sib : null) });
  const parentDiffers = pair(card2("13:10", "1", "Alpha", "Beta", "Sample Kit"), card2("13:20", "2", "Gamma", "Beta", "Sample Kit"));
  safe("untexted icon: parent text differs (Alpha vs Gamma), grandparent same: no alias", () => spec(parentDiffers, "I13:10;6:14")?.aliases === undefined);
  const grandDiffers = pair(card2("13:10", "1", "Alpha", "Beta", "Sample Kit"), card2("13:20", "2", "Alpha", "Delta", "Sample Kit"));
  safe("parent text same, grandparent differs: alias (the nearest texted ancestor decides)", () => JSON.stringify(spec(grandDiffers, "I13:10;6:14")?.aliases) === '["I13:20;6:24"]');

  // the sibling stamp is checked against the file an UNSTAMPED screen resolved to through its index row
  const unstampedOwn = card2("13:10", "1", "Alpha", "Beta", undefined);
  const otherStamp = pair(unstampedOwn, card2("13:20", "2", "Alpha", "Beta", "Other Kit"));
  safe("[sibling] an unstamped screen (its index row says Sample Kit) + a sibling stamped Other Kit: no aliases", () => otherStamp.nodes.every((n) => n.aliases === undefined));
  const sameStamp = pair(unstampedOwn, card2("13:20", "2", "Alpha", "Beta", "Sample Kit"));
  safe("[sibling] …a sibling stamped Sample Kit: aliases built", () => JSON.stringify(spec(sameStamp, "I13:10;6:14")?.aliases) === '["I13:20;6:24"]');

  safe("[LIMITS] the report's limits say capped deltas block a plain pass and a size waiver lifts only the size cap", () => (noWaiver.limits || []).some((l) => /capped delta blocks a plain pass/.test(l) && /lifts only the size cap/.test(l)));
}

// ---------------------------------------------------------------- a wrapping list's padding
console.log("a wrapping list's main-axis padding shows, its cross axis holds the stacked lines; a medium match cap still holds:");
{
  const box = (id: string, layout: NonNullable<NodeInput["layout"]>, w: number, h: number, kids: Array<[number, number]>): NodeInput =>
    ({ type: "FRAME", id, name: `Box ${id}`, box: { w, h }, fills: [{ type: "solid", color: "#ffffff" }], layout, children: kids.map(([cw, ch], i): NodeInput => ({ type: "FRAME", id: `${id}${i}`, name: `Kid ${i}`, box: { w: cw, h: ch }, fills: [{ type: "solid", color: "#eeeeee" }] })) });
  const e = expect1([
    // centred wrapping chip list, padding L/R 40: inner 220 holds 3 chips a line (no padding: 4) — the padding shows
    box("20:1", { display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, rowGap: 8, padding: [0, 40, 0, 40] }, 300, 100, [[60, 24], [60, 24], [60, 24], [60, 24], [60, 24]]),
    // fixed 200×60, padding 16: four 60×24 chips → 2 lines (24+8+24 = 56) + 32 > 60 — overfull on the cross axis
    box("20:2", { display: "flex", flexWrap: "wrap", gap: 8, rowGap: 8, padding: [16, 16, 16, 16] }, 200, 60, [[60, 24], [60, 24], [60, 24], [60, 24]]),
    // the gap between lines counts: three 60×20 chips in a 100-wide box → 3 lines, 60 + 2×4 = 68, + 16 > 80
    box("20:3", { display: "flex", flexWrap: "wrap", gap: 8, rowGap: 4, padding: [8, 0, 8, 0] }, 100, 80, [[60, 20], [60, 20], [60, 20]]),
    // …and the same lines that DO fit (height 90): nothing skipped
    box("20:4", { display: "flex", flexWrap: "wrap", gap: 8, rowGap: 4, padding: [8, 0, 8, 0] }, 100, 90, [[60, 20], [60, 20], [60, 20]]),
    // greedy packing per line: two chips share a line when they fit the inner width (40+8+40 ≤ 100) → 2 lines, 20+4+30 = 54, + 16 ≤ 80
    box("20:5", { display: "flex", flexWrap: "wrap", gap: 8, rowGap: 4, padding: [8, 0, 8, 0] }, 100, 80, [[40, 20], [40, 20], [40, 30]]),
    // lines pack within the INNER width: 140 − 10 − 10 = 120 < 60+8+60 → 2 lines (20+4+20 = 44) + 16 > 50 (in 140 they would share one line)
    box("20:6", { display: "flex", flexWrap: "wrap", gap: 8, rowGap: 4, padding: [8, 10, 8, 10] }, 140, 50, [[60, 20], [60, 20]]),
    // a line is as tall as its TALLEST child, not its last: 60×30 then 40×10 share line 1, 60×20 is line 2 → 30+4+20 = 54, + 16 > 66
    box("20:7", { display: "flex", flexWrap: "wrap", gap: 8, rowGap: 4, padding: [8, 0, 8, 0] }, 110, 66, [[60, 30], [40, 10], [60, 20]]),
    // centred items, but alignContent space-between spreads the 2 lines to the top and bottom padding → the padding shows
    box("20:8", { display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "space-between", gap: 8, padding: [20, 0, 20, 0] }, 130, 200, [[60, 24], [60, 24], [60, 24]]),
    // …and without space-between the centred, equal top/bottom padding moves nothing (unchanged rule)
    box("20:9", { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: [20, 0, 20, 0] }, 130, 200, [[60, 24], [60, 24], [60, 24]]),
    // a wrapping COLUMN (Figma VERTICAL + WRAP): three 20×60 chips in a 100-tall box → 3 columns (60+8+60 > 100), and the
    // gap between the columns is columnGap: 3×20 + 2×4 = 68, + 16 > 80 → the right padding cannot show
    box("22:1", { display: "flex", flexDirection: "column", flexWrap: "wrap", gap: 8, columnGap: 4, padding: [0, 8, 0, 8] }, 80, 100, [[20, 60], [20, 60], [20, 60]]),
    // …the same columns in 90px fit (68 + 16 ≤ 91): nothing skipped
    box("22:2", { display: "flex", flexDirection: "column", flexWrap: "wrap", gap: 8, columnGap: 4, padding: [0, 8, 0, 8] }, 90, 100, [[20, 60], [20, 60], [20, 60]]),
    // an export from before the producer wrote columnGap for a column carries the track gap as rowGap: still read
    box("22:3", { display: "flex", flexDirection: "column", flexWrap: "wrap", gap: 8, rowGap: 4, padding: [0, 8, 0, 8] }, 80, 100, [[20, 60], [20, 60], [20, 60]]),
    // a wrapping ROW's columnGap is not its track gap (rowGap is): 3 lines of 20 + 0 + 16 ≤ 80 → nothing skipped
    box("22:4", { display: "flex", flexWrap: "wrap", gap: 8, columnGap: 20, padding: [8, 0, 8, 0] }, 100, 80, [[60, 20], [60, 20], [60, 20]]),
  ]);
  const skipOf = (id: string): string => JSON.stringify(spec(e, id)?.paddingSkip ?? null);
  safe("[wrap] a centred wrapping list with equal L/R padding: the padding sets the wrap point → not skipped", () => skipOf("20:1") === "null" && JSON.stringify(spec(e, "20:1")?.padding) === "[0,40,0,40]" && !ncOn(e, "20:1", /padding/));
  safe("[wrap] cross axis = stacked lines: 2 lines (56px) + 32 padding > 60 → bottom skipped (start-aligned)", () => skipOf("20:2") === '["bottom"]' && /56px/.test(ncOn(e, "20:2", /padding \(bottom\)/)?.why ?? ""));
  safe("[wrap] the gap between lines (rowGap) counts: 3 lines + 2×4 + 16 > 80 → bottom skipped", () => skipOf("20:3") === '["bottom"]' && /68px/.test(ncOn(e, "20:3", /padding \(bottom\)/)?.why ?? ""));
  safe("[wrap] the same lines in 90px fit: nothing skipped", () => skipOf("20:4") === "null");
  safe("[wrap] children share a line when they fit (greedy packing): 2 lines of 54px fit 80 → nothing skipped", () => skipOf("20:5") === "null");
  safe("[wrap] a line is as tall as its tallest child: 30+4+20 = 54 + 16 > 66 → bottom skipped", () => skipOf("20:7") === '["bottom"]' && /54px/.test(ncOn(e, "20:7", /padding \(bottom\)/)?.why ?? ""));
  safe("[wrap] alignContent space-between: centred items still put the lines against the padding → not skipped", () => skipOf("20:8") === "null" && !ncOn(e, "20:8", /padding/));
  safe("[wrap] centred wrapping lines without space-between: equal top/bottom padding moves nothing → skipped", () => skipOf("20:9") === '["top","bottom"]');
  safe("[wrap] lines pack within the inner width (main-axis padding subtracted): 2 lines of 44px + 16 > 50 → bottom skipped", () => skipOf("20:6") === '["bottom"]' && /44px/.test(ncOn(e, "20:6", /padding \(bottom\)/)?.why ?? ""));
  safe("[wrap column] the gap between a column's wrapped columns is columnGap: 3 columns + 2×4 + 16 > 80 → right skipped", () => skipOf("22:1") === '["right"]' && /68px/.test(ncOn(e, "22:1", /padding \(right\)/)?.why ?? ""));
  safe("[wrap column] the same columns in 90px fit: nothing skipped", () => skipOf("22:2") === "null");
  safe("[wrap column] an older export's rowGap on a wrapping column is read as its column gap", () => skipOf("22:3") === '["right"]' && /68px/.test(ncOn(e, "22:3", /padding \(right\)/)?.why ?? ""));
  safe("[wrap] a wrapping row's columnGap is not its track gap: 60 + 16 ≤ 80 → nothing skipped", () => skipOf("22:4") === "null");

  // a medium match cap survives an accepted size waiver
  const eC = expect1([{ type: "FRAME", id: "21:1", name: "Card", box: { w: 300, h: 120 }, fills: [{ type: "solid", color: "#f5f5f5" }] }]);
  const wv: PlanWaiver = { nodeId: "21:1", field: "match (size)", designed: [300, 120], built: [640, 120], exportContentSha256: eC.exportContentSha256, reason: "full-width here", decidedBy: "Sam Doe", decidedAt: "2026-10-01T02:00:00Z" };
  const big = (mb: string): MeasuredNode => node("21:1", { backgroundColor: "rgb(255, 0, 0)", width: 640, height: 120, opacity: 1, tag: "div" }, mb);
  for (const mb of ["tag-alias", "text-ordinal"]) {
    const noW = compare(eC, measured([big(mb)]));
    const r = compare(eC, measured([big(mb)]), { plan: usingPlan({ waivers: [wv] }) });
    safe(`${mb} + size suspect: background low, cappedBy [size, match]`, () => { const d = deltaOn(noW, "21:1", /background/); return d?.severity === "low" && JSON.stringify(d.cappedBy) === '["size","match"]'; });
    safe(`${mb} + size suspect + waiver on match (size): background high → MEDIUM, cappedFrom high, cappedBy [match], verdict incomplete`, () => {
      const d = deltaOn(r, "21:1", /background/);
      return !!deltaOn(r, "21:1", /match/)?.accepted && d?.severity === "medium" && d.cappedFrom === "high" && JSON.stringify(d.cappedBy) === '["match"]' && r.verdict === "incomplete";
    });
  }
}

// ---------------------------------------------------------------- the property table: property × gap kind
console.log("the property table — every property under each gap kind (not reported, null, unreadable, negative, on a leaf, on an inline element):");
{
  const TXTP = { ...TXT, weight: "Regular", lineHeight: { value: 20, unit: "px" as const }, letterSpacing: { value: 0.5, unit: "px" as const } };
  const e = expect1([
    // a hug card: one radius, one border width, gap, padding, an absolute position
    { type: "FRAME", id: "30:1", name: "Card", box: { x: 110, y: 60, w: 200, h: 40 }, absolute: true, fills: [{ type: "solid", color: "#ffffff" }], radius: 8, strokes: { colors: ["#cccccc"], weight: 1, align: "inside" },
      widthMode: "hug", heightMode: "hug", layout: { display: "flex", gap: 8, padding: [4, 8, 4, 8] }, children: [
        { type: "FRAME", id: "30:2", name: "Dot", box: { w: 24, h: 24 }, fills: [{ type: "solid", color: "#00aa00" }] }, { type: "FRAME", id: "30:3", name: "Dot2", box: { w: 24, h: 24 }, fills: [{ type: "solid", color: "#00aa00" }] }] },
    // per-corner radius and a bottom-only border
    { type: "FRAME", id: "31:1", name: "Header", box: { w: 300, h: 48 }, fills: [{ type: "solid", color: "#121319" }], radius: { tl: 12, tr: 12, br: 0, bl: 0 }, strokes: { colors: ["#e6e6e6"], weights: { bottom: 1 }, align: "inside" } },
    { type: "TEXT", id: "32:1", name: "Label", text: "Members", font: TXTP, autoResize: "width_and_height", box: { w: 60, h: 20 } },
    { type: "FRAME", id: "33:1", name: "Field", box: { w: 200, h: 36 }, fills: [{ type: "solid", color: "#ffffff" }], children: [
      { type: "TEXT", id: "33:2", name: "Placeholder", text: "Search", font: { ...TXTP, color: "#999999" }, autoResize: "width_and_height", box: { w: 50, h: 20 } }] },
    { type: "VECTOR", id: "34:1", name: "Icon", box: { w: 16, h: 16 }, fills: [{ type: "solid", color: "#000000" }] },
    // a fixed-width label in a hug row: its own box width is compared too
    { type: "FRAME", id: "35:1", name: "Nav Item", widthMode: "hug", box: { w: 165, h: 40 }, fills: [{ type: "solid", color: "#eeeeee" }], layout: { display: "flex", padding: [10, 12, 10, 12] },
      children: [{ type: "TEXT", id: "35:2", name: "Nav Label", text: "Members", font: TXTP, autoResize: "height", box: { w: 141, h: 20 }, renderBox: { x: 0, y: 0, w: 60, h: 11 } }] },
  ]);
  safe("the fixture states every property the table has", () => {
    const has = (id: string, k: keyof VerifySpec): boolean => spec(e, id)?.[k] !== undefined;
    return (["backgroundColor", "borderColor", "borderWidth", "borderRadius", "gap", "padding", "width", "height", "x", "y", "opacity"] as const).every((k) => has("30:1", k))
      && has("31:1", "radiusCorners") && has("31:1", "borderWidths") && (["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "text"] as const).every((k) => has("32:1", k))
      && has("33:2", "placeholderText") && has("33:2", "placeholderColor") && has("34:1", "fill") && has("35:2", "boxWidth");
  });
  // a measurement of each node that matches its design — every case below changes one key
  const BASE: Record<string, MeasuredStyles> = {
    "30:1": { backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(204, 204, 204)", borderWidth: 1, borderRadius: 8, gap: 8, padding: [4, 8, 4, 8], width: 200, height: 40, x: 10, y: 10, opacity: 1, tag: "div", display: "flex" },
    "31:1": { backgroundColor: "rgb(18, 19, 25)", borderColor: "rgb(230, 230, 230)", borderWidths: [0, 0, 1, 0], borderRadius: [12, 12, 0, 0], width: 300, height: 48, opacity: 1, tag: "div", display: "block" },
    "32:1": { fontFamily: "Inter", fontSize: 14, fontWeight: 400, lineHeight: 20, letterSpacing: 0.5, color: "rgb(51, 51, 51)", text: "Members", textBox: { x: 0, w: 60 }, opacity: 1, tag: "span", display: "inline" },
    "33:2": { fontFamily: "Inter", fontSize: 14, fontWeight: 400, lineHeight: 20, letterSpacing: 0.5, placeholderText: "Search", placeholderColor: "rgb(153, 153, 153)", opacity: 1, tag: "input" },
    "34:1": { fill: "rgb(0, 0, 0)", width: 16, height: 16, opacity: 1, tag: "svg" },
    "35:2": { fontFamily: "Inter", fontSize: 14, fontWeight: 400, lineHeight: 20, letterSpacing: 0.5, color: "rgb(51, 51, 51)", text: "Members", textBox: { x: -100, w: 60 }, width: 141, opacity: 1, tag: "span" },
  };
  const run = (id: string, change: MeasuredStyles, drop: string[] = [], unmeasured?: Record<string, string>): VerifyReportV2 => {
    const styles: MeasuredStyles = { ...BASE[id], ...change };
    for (const k of drop) delete styles[k];
    return compare(e, measured([{ ...node(id, styles), ...(unmeasured ? { unmeasured } : {}) }]));
  };
  const clean = Object.keys(BASE).every((id) => { const r = run(id, {}); return !r.deltas.some((d) => d.nodeId === id) && !r.fieldsNotMeasured.some((g) => g.nodeId === id); });
  safe("each base measurement: no delta and no gap of its own", () => clean);
  // the gap the report lists for one field of one node (its why), or null when there is none
  const why = (r: VerifyReportV2, id: string, field: string): string | null => r.fieldsNotMeasured.find((g) => g.nodeId === id && g.field === field)?.why ?? null;
  const LEAF = /sits on a leaf <img> inside the element that implements it/, INLINE = /the id sits on an inline <span>, whose box is its text's/;
  const ARTEFACT_LONG = / \(CSS cannot make it negative\) — a measuring artefact \(children not laid out in one line, or rows read across columns\?\); not compared$/;
  const ARTEFACT = / \(CSS cannot make it negative\) — a measuring artefact; not compared$/;
  // [node, measured key, field, unreadable value → why, negative value → why (null: a negative value is a real one), leaf?, inline?]
  type Case = { id: string; key: string; field: string; bad: JsonValue; badWhy: RegExp; neg: JsonValue | null; negWhy: RegExp | null; leaf: boolean; inline: boolean };
  const C = (id: string, key: string, field: string, bad: JsonValue, badWhy: RegExp, neg: JsonValue | null, negWhy: RegExp | null, leaf: boolean, inline: boolean): Case =>
    ({ id, key, field, bad, badWhy, neg, negWhy, leaf, inline });
  const CASES: Case[] = [
    C("32:1", "fontFamily", "font-family", {}, /^could not read '\{\}' as font-family$/, null, null, false, false),
    C("32:1", "fontSize", "font-size", "50%", /^could not read '50%' as a px number$/, -1, /^-1 is impossible for font-size/, false, false),
    C("32:1", "fontWeight", "font-weight", "bolder", /^could not read 'bolder' as font-weight$/, null, null, false, false),
    C("32:1", "lineHeight", "line-height", "50%", /^could not read '50%' as a px number$/, -1, /^-1 is impossible for line-height/, false, false),
    C("32:1", "letterSpacing", "letter-spacing", "1em", /^could not read '1em' as a px number$/, null, null, false, false),
    C("32:1", "color", "color", {}, /^could not read '\{\}' as color$/, null, null, false, false),
    C("30:1", "backgroundColor", "background", {}, /^could not read '\{\}' as background$/, null, null, true, false),
    C("34:1", "fill", "fill (SVG paint)", {}, /^could not read '\{\}' as fill \(SVG paint\)$/, null, null, false, false),
    C("33:2", "placeholderColor", "placeholder colour", {}, /^could not read '\{\}' as placeholder colour$/, null, null, false, false),
    C("30:1", "borderColor", "border-color", {}, /^could not read '\{\}' as border-color$/, null, null, true, false),
    C("30:1", "borderWidth", "border-width", "thin", /^could not read 'thin' as a px number$/, -1, /^-1 is impossible for border-width/, true, false),
    C("31:1", "borderWidths", "border-width", "thin", /^could not read '"thin"' as px border widths \[t,r,b,l\]$/, [0, 0, -1, 0], /^\[0,0,-1,0\] is impossible for a border width/, true, false),
    C("30:1", "borderRadius", "border-radius", "50%", /^could not read '"50%"' as a px radius$/, -2, /^-2 is impossible for a radius/, true, true),
    C("31:1", "borderRadius", "border-radius", "50%", /^could not read '"50%"' as a px radius$/, [-1, 12, 0, 0], /^\[-1,12,0,0\] is impossible for a radius/, true, true),
    C("30:1", "gap", "gap", "50%", /^could not read '50%' as a px number$/, -3, /^-3 is impossible for gap/, true, false),
    C("30:1", "padding", "padding", "50%", /^could not read '"50%"' as px padding \[t,r,b,l\]$/, [-1, 8, 4, 8], /^\[-1,8,4,8\] is impossible for padding/, true, true),
    C("30:1", "width", "width", "50%", /^could not read '50%' as a px number$/, -3, /^-3 is impossible for width/, true, true),
    C("30:1", "height", "height", "50%", /^could not read '50%' as a px number$/, -3, /^-3 is impossible for height/, true, true),
    C("30:1", "x", "x (frame-relative)", "50%", /^could not read '50%' as a px number$/, null, null, true, true),
    C("30:1", "y", "y (frame-relative)", "50%", /^could not read '50%' as a px number$/, null, null, true, true),
    C("30:1", "opacity", "opacity", "50%", /^could not read '50%' as a px number$/, -1, /^-1 is impossible for opacity/, false, false),
    C("35:2", "width", "width (text box)", "50%", /^could not read '50%' as a px number$/, -3, /^-3 is impossible for width \(text box\)/, false, false),
  ];
  for (const c of CASES) {
    const at = `${c.field} (${c.id})`;
    // not reported: listed as such — never compared
    safe(`${at}: not reported → '${"the probe did not report this property"}'`, () => why(run(c.id, {}, [c.key]), c.id, c.field) === "the probe did not report this property"
      || (c.key === "placeholderColor" && run(c.id, {}, [c.key]).unverifiable.some((u) => u.nodeId === c.id && u.field === c.field)));
    safe(`${at}: null → the probe's reason`, () => why(run(c.id, { [c.key]: null }, [], { [c.key]: "the element was gone" }), c.id, c.field) === "the element was gone");
    safe(`${at}: unreadable ${JSON.stringify(c.bad)} → 'could not read …'`, () => c.badWhy.test(why(run(c.id, { [c.key]: c.bad }), c.id, c.field) ?? ""));
    if (c.neg !== null && c.negWhy) {
      const negWhy = c.negWhy;
      safe(`${at}: negative → 'impossible', a measuring artefact`, () => { const w = why(run(c.id, { [c.key]: c.neg }), c.id, c.field) ?? ""; return negWhy.test(w) && (["borderRadius", "borderWidths", "padding"].includes(c.key) ? ARTEFACT : ARTEFACT_LONG).test(w); });
    }
    if (c.id === "30:1" || c.id === "31:1") {
      safe(`${at}: on a leaf <img> → ${c.leaf ? "the leaf's why" : "compared as usual"}`, () => { const w = why(run(c.id, { tag: "img" }), c.id, c.field); return c.leaf ? LEAF.test(w ?? "") : w === null; });
      safe(`${at}: on an inline <span> → ${c.inline ? "the inline why" : "compared as usual"}`, () => { const w = why(run(c.id, { tag: "span", display: "inline" }), c.id, c.field); return c.inline ? INLINE.test(w ?? "") : w === null; });
    }
  }
  // a TEXT's x/width come only from its textBox
  safe("TEXT width: textBox not reported → 'report textBox {x,w}' (lost coverage)", () => /^report textBox \{x,w\}/.test(why(run("32:1", {}, ["textBox"]), "32:1", "width") ?? ""));
  safe("TEXT width: textBox null → the probe's reason", () => why(run("32:1", { textBox: null }, [], { textBox: "no rendered box" }), "32:1", "width") === "no rendered box");
  safe("TEXT width: textBox.w negative → impossible", () => /^-3 is impossible for width/.test(why(run("32:1", { textBox: { x: 0, w: -3 } }), "32:1", "width") ?? ""));
  // the copy
  safe("text not reported: no row of its own, but never measured on 0 of 1", () => { const r = run("32:1", {}, ["text"]); return why(r, "32:1", "text") === null && r.coverage.fieldsNeverMeasured.some((f) => f.field === "text"); });
  safe("text null → the probe's reason, else the text-specific advice", () => why(run("32:1", { text: null }, [], { text: "no text node" }), "32:1", "text") === "no text node"
    && /^the probe reported text: null — an element with child elements still has text/.test(why(run("32:1", { text: null }), "32:1", "text") ?? ""));
  safe("placeholder text not reported → 'report el.placeholder'; null → the reason", () => /^this layer is an input placeholder: report el\.placeholder/.test(why(run("33:2", {}, ["placeholderText"]), "33:2", "placeholder text") ?? "")
    && why(run("33:2", { placeholderText: null }, [], { placeholderText: "no input" }), "33:2", "placeholder text") === "no input");
  // an exported asset built as its <img>: only its box is measured
  const eA = expect1([{ type: "FRAME", id: "36:1", name: "Logo", box: { w: 120, h: 32 }, fills: [{ type: "solid", color: "#ffffff" }], radius: 4, asset: "assets/logo.svg" }]);
  const assetR = compare(eA, measured([node("36:1", { backgroundColor: "rgb(0, 0, 0)", borderRadius: 4, width: 120, height: 32, opacity: 1, tag: "img" })]));
  const ASSET = /is an exported asset built as an <img>: only its box is measured/;
  safe("an asset leaf <img>: its box is compared (no width/height gap); its radius is the asset file's, its fill pixels", () => spec(eA, "36:1")?.asset === true
    && why(assetR, "36:1", "width") === null && why(assetR, "36:1", "height") === null && ASSET.test(why(assetR, "36:1", "border-radius") ?? "")
    && assetR.unverifiable.some((u) => u.nodeId === "36:1" && u.field === "fill (SVG paint)"));

  // ---- the rules the table now applies to every property alike (each was missing from one check before)
  safe("[applies first] padding on a leaf <img> the probe did not report: the leaf's why, not 'did not report'", () => LEAF.test(why(run("30:1", { tag: "img" }, ["padding"]), "30:1", "padding") ?? ""));
  safe("[applies first] padding on a <tr> the probe did not report: the cells' why", () => /a table row's padding lives on its cells/.test(why(run("30:1", { tag: "tr", display: "table-row" }, ["padding"]), "30:1", "padding") ?? ""));
  safe("[applies first] a text box width on a padded container the probe did not report: the container's why", () =>
    /whose box is not the text's — tag the text's own element/.test(why(run("35:2", { padding: [0, 12, 0, 12] }, ["width"]), "35:2", "width (text box)") ?? ""));
  safe("[counted] a per-corner radius on a leaf counts toward coverage like one radius does (never measured on 0 of 1)", () =>
    run("31:1", { tag: "img" }, ["borderRadius"]).coverage.fieldsNeverMeasured.some((f) => f.field === "borderRadius")
    && run("30:1", { tag: "img" }, ["borderRadius"]).coverage.fieldsNeverMeasured.some((f) => f.field === "borderRadius"));
  const w: PlanWaiver = { nodeId: "31:1", field: "border-width (bottom)", designed: 1, built: 0.2, exportContentSha256: e.exportContentSha256, reason: "a hairline here", decidedBy: "Sam Doe", decidedAt: "2026-10-01T02:00:00Z" };
  safe("[tolerance] a waiver on a per-side border width matches within the stroke tolerance (0.5), like one on 'border-width'", () =>
    !!deltaOn(compare(e, measured([node("31:1", { ...BASE["31:1"], borderWidths: [0, 0, 0, 0] })]), { plan: usingPlan({ waivers: [w] }) }), "31:1", /^border-width \(bottom\)$/)?.accepted);
  // a layer inside a drawn state that renders 0×0 at rest: every property it states is listed, under its findings' field
  const eH = expect1([{ type: "FRAME", id: "37:1", name: "Row Hovered", box: { w: 400, h: 40 }, fills: [{ type: "solid", color: "#46464f", tokens: { color: "Surface/Row Hover" } }], children: [
    { type: "FRAME", id: "37:2", name: "Edit", box: { w: 60, h: 24 }, fills: [{ type: "solid", color: "#ffffff" }], radius: { tl: 4, tr: 0, br: 0, bl: 4 }, strokes: { colors: ["#cccccc"], weights: { left: 1 } }, layout: { display: "flex", padding: [2, 6, 2, 6] },
      children: [{ type: "FRAME", id: "37:3", name: "Mark", box: { w: 12, h: 12 }, fills: [{ type: "solid", color: "#000000" }] }] }] }]);
  const rest = compare(eH, measured([node("37:2", { backgroundColor: "rgb(255, 255, 255)", width: 0, height: 0, opacity: 0 })]));
  const AT_REST = /^renders 0×0 at rest:/;
  safe("[at rest] a 0×0 hover-only layer: padding, per-corner radius and per-side border listed too (not only the one-value fields)", () => spec(eH, "37:2")?.drawnState === "hover"
    && ["background", "width", "height", "padding", "border-radius", "border-width"].every((f) => AT_REST.test(why(rest, "37:2", f) ?? "")));
}

// ---------------------------------------------------------------- the registries derived from the table
console.log("the registries derived from the property table:");
{
  safe("STYLE_KEYS is the list every expectation's measuredKeys has named, in that order", () => JSON.stringify(STYLE_KEYS) === JSON.stringify([
    "fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "backgroundColor", "fill", "placeholderColor", "borderColor", "borderWidth", "borderRadius", "gap",
    "width", "height", "x", "y", "opacity", "borderWidths", "padding", "gapVisual", "text", "tag", "textBox", "placeholderText", "display", "assetIdentity"]));
  safe("every key a property reads or counts is one the probe is told to send", () => PROPERTIES.every((p) => p.shapes.every((s) => STYLE_KEYS.includes(s.measured) && STYLE_KEYS.includes(s.census)
    && (s.read === undefined || STYLE_KEYS.includes(s.read)))));
  safe("CHECK_ORDER names every spec value a shape states, once", () => {
    const specs = PROPERTIES.flatMap((p) => p.shapes.map((s) => s.spec));
    return CHECK_ORDER.length === new Set(CHECK_ORDER).size && new Set(specs).size === CHECK_ORDER.length && specs.every((k) => CHECK_ORDER.includes(k));
  });
  safe("a field's tolerance: per side and per corner too", () => toleranceOf("border-width (top)") === TOLERANCE.stroke && toleranceOf("border-radius (top-left)") === TOLERANCE.radius
    && toleranceOf("width (text ink)") === TOLERANCE.textInk && toleranceOf("width (text box)") === TOLERANCE.size && toleranceOf("padding") === TOLERANCE.padding && toleranceOf("text") === null && toleranceOf("placement") === undefined);
}

report();

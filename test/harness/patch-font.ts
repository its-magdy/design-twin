// `patch` sets a text's `font` in place (#558): each field given on the whole text, every other one as it was, run by run;
// a missing font and a text in a text style refused before anything changes; the same waits, put-back and dry run as every
// other patch field.
import { type WriteImpactReply, type WriteOp, type WriteResult } from "../../bridge/src/commands.ts";
import { lineText } from "../../bridge/src/review-card.ts";
import { checkPatch } from "../../bridge/src/patch-spec.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { call, carded, hex, named, press, previewed, reviewed, rule, send, solid, type World } from "./keep-edits.ts";

type Font = Record<string, unknown>;
const json = (v: unknown): string => JSON.stringify(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isImpact = (v: unknown): v is WriteImpactReply => isObj(v) && Array.isArray(v.steps);
const BOLD = { family: "Inter", style: "Bold" }, REGULAR = { family: "Inter", style: "Regular" };
const patch = (n: FakeNode, font: Font, more: Record<string, unknown> = {}): WriteOp => ({ op: "patch", nodeId: String(n.id), set: { font, ...more } });
const linesOf = (c: PostedMessage): string[] => (c.lines ?? []).map((l) => lineText({ ...l, ops: [] }));
const FIELDS = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "hyperlink", "fills", "textStyleId"];
/** All of a text a patch of its font could touch. */
const look = (t: FakeNode): string => json([t.characters, t.name, call(t, "getStyledTextSegments", FIELDS), t.textAlignHorizontal, t.textAlignVertical]);
const parts = (t: FakeNode, field: string): string => (call(t, "getStyledTextSegments", [field]) as Array<Record<string, unknown>>).map((s) => String(s.characters) + "=" + json(s[field])).join(" ");
/** What the dry run's plugin side says of `ops`. */
async function impact(w: World, ops: WriteOp[]): Promise<WriteImpactReply> {
  const posted = await w.send({ type: "bridge", id: "imp" + w.posted.length, cmd: "writeImpact", args: { ops } });
  const r = [...posted].reverse().find((m) => m.type === "bridge-result");
  if (!r || !r.ok || !isImpact(r.result)) throw new Error("no writeImpact reply: " + json(r));
  return r.result;
}
/** A file with one text, `make`'s, in a frame. */
async function file(make: Record<string, unknown> = {}): Promise<{ w: World; t: FakeNode }> {
  const w = await reviewed({ rich: true });
  for (const f of [BOLD, { family: "Roboto", style: "Regular" }]) await w.figma.loadFontAsync?.(f);
  const r = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Pay now", name: "Total", font: { size: 14, color: "#ff0000" }, ...make }] } }]);
  if (!r.ok) throw new Error("not built: " + String(r.error));
  const t = named(w, "Total");
  Object.assign(t, { textAlignHorizontal: "LEFT", textAlignVertical: "TOP" }); // a new text's in Figma, which the fake leaves out
  return { w, t };
}

export const cases: Case[] = [{
  name: "patch font: a plain text takes the font in place; its id, words, colour and name stay, and a second patch changes nothing (#558)",
  async run() {
    const { w, t } = await file();
    const font = { family: "Inter", weight: "Semi Bold", size: 20, lineHeight: { unit: "px", value: 30 }, letterSpacing: { unit: "percent", value: 2 }, case: "upper", decoration: "underline", align: "center", valign: "bottom" };
    const r = await send(w, [patch(t, font)]);
    const read = (): string => json([t.fontName, t.fontSize, t.lineHeight, t.letterSpacing, t.textCase, t.textDecoration, t.textAlignHorizontal, t.textAlignVertical]);
    ok(`[PATCH-FONT] every field is set (${read()}; ${String(r.error)})`, r.ok && read() === json([{ family: "Inter", style: "Semi Bold" }, 20, { unit: "PIXELS", value: 30 }, { unit: "PERCENT", value: 2 }, "UPPER", "UNDERLINE", "CENTER", "BOTTOM"]));
    ok(`[PATCH-FONT] …on the same text, its words, colour and name as they were; a raw font counts as unbound (${json(r.applied)})`,
      named(w, "Total") === t && t.characters === "Pay now" && hex(t) === "#ff0000" && json(r.applied) === json([{ id: t.id, unbound: 1 }]));
    const before = look(t);
    const again = await send(w, [patch(t, font)]);
    ok("[PATCH-FONT] …the same patch again changes nothing", again.ok && look(t) === before);
    const off = await send(w, [patch(t, { weight: "Regular", lineHeight: { unit: "auto" }, case: "original", decoration: "none", align: "left", valign: "top" })]);
    ok(`[PATCH-FONT] the off values turn each back (${read()})`, off.ok && read() === json([REGULAR, 20, { unit: "AUTO" }, { unit: "PERCENT", value: 2 }, "ORIGINAL", "NONE", "LEFT", "TOP"]));
    const axis = await send(w, [patch(t, { variationSettings: { wght: 560 } })]);
    ok(`[PATCH-FONT] a variable font's axis, in the family and weight it has (${json(t.fontName)})`, axis.ok && json(t.fontName) === json({ ...REGULAR, variationSettings: { wght: 560 } }));
    // A weight alone leaves the axes its style does not decide, part by part; the weight's own axis, and every one under another family, goes.
    const axes = (): string => parts(t, "fontName");
    t.fontName = { ...REGULAR, variationSettings: { wght: 560, opsz: 32 } };
    const bolder = await send(w, [patch(t, { weight: "Bold" })]);
    ok(`[PATCH-FONT] a weight alone keeps the other axes (${axes()}; ${String(bolder.error)})`, bolder.ok && axes() === "Pay now=" + json({ ...BOLD, variationSettings: { opsz: 32 } }));
    // A style that is italic, or has a width, decides that axis too: on, off, and from one to the other. One no name decides stays.
    const styles = ["Regular", "Bold", "Bold Italic", "Condensed Bold", "Condensed Oblique", "Expanded"].map((style) => ["Flex", style] as const);
    const v = await reviewed({ rich: true, fonts: styles });
    await send(v, [{ op: "createTree", tree: { name: "S", children: [{ text: "Pay now", name: "Total" }] } }]);
    for (const [family, style] of styles) await v.figma.loadFontAsync?.({ family, style });
    const u = named(v, "Total");
    const all = { wght: 400, slnt: 0, ital: 0, wdth: 100, opsz: 32 }, { slnt, ital, wdth, opsz } = all;
    for (const [from, to, want] of [
      ["Regular", "Bold Italic", { wdth, opsz }], ["Bold Italic", "Regular", { wdth, opsz }], ["Regular", "Condensed Bold", { slnt, ital, opsz }], ["Condensed Bold", "Regular", { slnt, ital, opsz }],
      ["Condensed Bold", "Expanded", { slnt, ital, opsz }], ["Bold Italic", "Condensed Oblique", { opsz }], ["Regular", "Bold", { slnt, ital, wdth, opsz }],
    ] as const) {
      u.fontName = { family: "Flex", style: from, variationSettings: all };
      const x = await send(v, [patch(u, { weight: to })]);
      ok(`[PATCH-FONT] ${from} to ${to}: the axes the style decides are left to it (${parts(u, "fontName")}; ${String(x.error)})`, x.ok && parts(u, "fontName") === "Pay now=" + json({ family: "Flex", style: to, variationSettings: want }));
    }
    call(t, "setRangeFontName", 0, 3, { ...REGULAR, variationSettings: { opsz: 14 } });
    const mixedAxes = await send(w, [patch(t, { family: "Inter", weight: "Semi Bold" })]);
    ok(`[PATCH-FONT] …each part its own, with the family it has named too (${axes()}; ${String(mixedAxes.error)})`, mixedAxes.ok && axes() === `Pay=${json({ family: "Inter", style: "Semi Bold", variationSettings: { opsz: 14 } })}  now=${json({ family: "Inter", style: "Semi Bold", variationSettings: { opsz: 32 } })}`);
    const given = await send(w, [patch(t, { weight: "Bold", variationSettings: { wght: 600 } })]);
    ok(`[PATCH-FONT] …axes given are the whole text's (${axes()})`, given.ok && axes() === "Pay now=" + json({ ...BOLD, variationSettings: { wght: 600 } }));
    t.fontName = { ...REGULAR, variationSettings: { opsz: 32 } };
    const other = await send(w, [patch(t, { family: "Roboto" })]);
    ok(`[PATCH-FONT] …another family has none of them (${axes()}; ${String(other.error)})`, other.ok && axes() === "Pay now=" + json({ family: "Roboto", style: "Regular" }));
    const words = await send(w, [patch(t, { size: 18 }, { text: "Pay later" })]);
    ok(`[PATCH-FONT] with new words in the same patch: both (${String(t.characters)}, ${String(t.fontSize)})`, words.ok && t.characters === "Pay later" && t.fontSize === 18);
  },
}, {
  name: "patch font: on mixed runs a field given is the whole text's, one left out stays run by run (#558)",
  async run() {
    const { w, t } = await file();
    call(t, "setRangeFontName", 4, 7, BOLD);
    call(t, "setRangeFontSize", 0, 3, 30);
    call(t, "setRangeHyperlink", 4, 7, { type: "URL", value: "https://example.com" });
    call(t, "setRangeFills", 4, 7, solid("#0000ff"));
    const kept = (): string => [parts(t, "fontName"), parts(t, "hyperlink"), parts(t, "fills")].join("\n");
    const before = kept();
    const size = await send(w, [patch(t, { size: 20 })]);
    ok(`[PATCH-FONT-RUNS] the size is the whole text's; the bold word, the link and the colours stay (${parts(t, "fontSize")}; ${String(size.error)})`, size.ok && t.fontSize === 20 && kept() === before);
    // A family alone: each run keeps its weight in it. The fake has Roboto in Regular only, so add its Bold.
    const v = await reviewed({ rich: true, fonts: [["Roboto", "Bold"]] });
    await send(v, [{ op: "createTree", tree: { name: "S", children: [{ text: "Pay now", name: "Total" }] } }]);
    const u = named(v, "Total");
    await v.figma.loadFontAsync?.(BOLD);
    call(u, "setRangeFontName", 4, 7, BOLD);
    const family = await send(v, [patch(u, { family: "Roboto" })]);
    ok(`[PATCH-FONT-RUNS] a family alone: each run keeps its weight (${parts(u, "fontName")}; ${String(family.error)})`, family.ok && parts(u, "fontName") === 'Pay ={"family":"Roboto","style":"Regular"} now={"family":"Roboto","style":"Bold"}');
    const weight = await send(v, [patch(u, { weight: "Regular" })]);
    ok(`[PATCH-FONT-RUNS] a weight alone: the whole text's (${parts(u, "fontName")})`, weight.ok && parts(u, "fontName") === 'Pay now={"family":"Roboto","style":"Regular"}');
  },
}, {
  name: "patch font: a font the file lacks fails before anything changes, as a tree spec's does, and in the dry run (#558)",
  async run() {
    const { w, t } = await file();
    const before = look(t);
    const tree = await send(w, [{ op: "createTree", tree: { name: "N", children: [{ text: "x", font: { family: "Intr", weight: "Bold" } }] } }]);
    const says = /font 'Intr Bold' is not available in this file; closest: .*?(?=\. Nothing)/.exec(tree.error ?? "")?.[0] ?? "(no message)";
    const ops = [{ op: "patch", nodeId: String(t.id), set: { name: "Renamed" } } as WriteOp, patch(t, { family: "Intr", weight: "Bold", size: 20 })];
    const r = await send(w, ops);
    ok(`[PATCH-FONT-MISSING] refused before the first op, with the tree's message (${String(r.error)} | ${says})`, !r.ok && r.applied.length === 0 && r.restored === undefined && (r.error ?? "").includes("ops[1] (patch): set.font: " + says) && look(t) === before);
    const dry = await impact(w, ops.slice(1));
    ok(`[PATCH-FONT-MISSING] …and the dry run refuses it the same (${json(dry.steps)})`, dry.steps.length === 1 && dry.steps[0]?.problem === "set.font: " + says && look(t) === before);
    ok("[PATCH-FONT-MISSING] …and says nothing of a font the file has", (await impact(w, [patch(t, { weight: "Bold" })])).steps.length === 0);
    // A run whose own weight the new family lacks: the family alone is refused for it.
    call(t, "setRangeFontName", 4, 7, BOLD);
    const mixed = await send(w, [patch(t, { family: "Roboto" })]);
    ok(`[PATCH-FONT-MISSING] a family that lacks one run's weight (${String(mixed.error)})`, !mixed.ok && /set\.font: font 'Roboto Bold' is not available/.test(mixed.error ?? "") && parts(t, "fontName").includes("Inter"));
    const axis = await send(w, [patch(t, { family: "Roboto", weight: "Regular", variationSettings: { wght: 500 } })]);
    ok(`[PATCH-FONT-MISSING] an axis its family lacks (${String(axis.error)})`, !axis.ok && /set\.font\.variationSettings: 'Roboto' is not a variable font/.test(axis.error ?? ""));
  },
}, {
  name: "patch font: what it cannot be is refused by name; on a text in a text style too (#558)",
  async run() {
    const bad = (set: Record<string, unknown>): string => checkPatch(set).problems.join("\n");
    ok(`[PATCH-FONT-SHAPE] a colour points at fills (${bad({ font: { color: "#ff0000" } })})`, /^set\.font\.color: .*set a text's colour with `fills`/.test(bad({ font: { color: "#ff0000" } })));
    ok(`[PATCH-FONT-SHAPE] an unknown field and a bad value (${bad({ font: { sise: 3 } })}; ${bad({ font: { size: 0 } })})`, /set\.font.*sise/.test(bad({ font: { sise: 3 } })) && /set\.font\.size must be a number ≥ 1/.test(bad({ font: { size: 0 } })));
    ok("[PATCH-FONT-SHAPE] one that sets nothing", /sets nothing/.test(bad({ font: {} })) && /sets nothing/.test(bad({ font: { weightValue: 400 } })));
    ok("[PATCH-FONT-SHAPE] beside a text style or runs: one of the two, but an alignment goes with both",
      /`styles\.text` sets `font\.size` too/.test(bad({ font: { size: 3 }, styles: { text: "Body" } })) && /`runs` says the font of each run/.test(bad({ font: { weight: "Bold" }, runs: [{ text: "a" }] }))
      && bad({ font: { align: "center" }, styles: { text: "Body" } }) === "" && bad({ font: { align: "center" }, runs: [{ text: "a" }] }) === "");
    const { w, t } = await file({ font: undefined, styles: { text: "Body" } });
    const before = look(t);
    const r = await send(w, [patch(t, { size: 20 })]);
    ok(`[PATCH-FONT-STYLE] a text in a text style: refused, naming the ways (${String(r.error)})`, !r.ok && /set\.font: 'Total' is in a text style .*which decides `size`; name another style in `styles\.text`, or edit the style with setStyle/.test(r.error ?? "") && look(t) === before);
    const align = await send(w, [patch(t, { align: "center" })]);
    ok("[PATCH-FONT-STYLE] …its alignment is its own, and is set", align.ok && t.textAlignHorizontal === "CENTER" && t.textStyleId !== "");
    const both = await send(w, [{ op: "patch", nodeId: String(named(w, "S").id), set: { opacity: 0.5 } }, patch(t, { size: 20 })]);
    ok(`[PATCH-FONT-STYLE] …after another op, refused right before it runs, and the batch put back (${String(both.error)})`, !both.ok && both.failedAt === 1 && /is in a text style/.test(both.error ?? "") && named(w, "S").opacity === 1);
    const frame = await send(w, [patch(named(w, "S"), { size: 20 })]);
    ok(`[PATCH-FONT-SHAPE] on a frame (${String(frame.error)})`, !frame.ok && /set\.font: only on a TEXT node; 'S' is a FRAME/.test(frame.error ?? ""));
  },
}, {
  name: "patch font: a locked text and a text in a main component wait for Apply; the card shows the old and the new font (#558)",
  async run() {
    for (const where of ["locked", "in a main component"]) {
      const w = await reviewed({ rich: true });
      await send(w, [{ op: "createTree", tree: { name: "S", ...(where === "locked" ? {} : { type: "COMPONENT", box: { w: 100, h: 40 } }), children: [{ text: "Pay now", name: "Total", font: { size: 14 } }] } }]);
      const t = named(w, "Total");
      if (where === "locked") t.locked = true;
      const { reply, card } = await carded(w, [patch(t, { weight: "Bold", size: 20, lineHeight: { unit: "percent", value: 150 } })]);
      const lines = linesOf(card).join(" | ");
      ok(`[PATCH-FONT-CARD] ${where}: waits, old and new on the card (${lines})`, t.fontSize === 14 && /font weight Regular → Bold, font size 14 → 20, line height auto → 150%/.test(lines));
      await press(w, card, "apply");
      const r = await reply;
      ok(`[PATCH-FONT-CARD] …applied on Apply (${String(r.error)})`, r.ok && t.fontSize === 20 && json(t.fontName) === json(BOLD));
    }
    const { w, t } = await file();
    t.locked = true;
    call(t, "setRangeFontSize", 0, 3, 30);
    const { reply, card } = await carded(w, [patch(t, { size: 20 })]);
    ok(`[PATCH-FONT-CARD] a mixed size reads mixed (${linesOf(card).join(" | ")})`, /font size mixed → 20/.test(linesOf(card).join(" | ")));
    // Changed while the card waits: the card comes back with the value of now.
    const from = w.posted.length;
    t.fontSize = 33;
    await press(w, card, "apply");
    const anew = w.posted.slice(from).find((m) => m.type === "review");
    ok(`[PATCH-FONT-CARD] a size the designer set while it waited: the card is made anew (${anew ? linesOf(anew).join(" | ") : "no card"})`, t.fontSize === 33 && !!anew && /font size 33 → 20/.test(linesOf(anew).join(" | ")));
    await press(w, card, "reject");
    await reply;
  },
}, {
  name: "patch font: a failed batch puts the font back, run by run; the designer's own change stays and is named (#558)",
  async run() {
    const { w, t } = await file();
    call(t, "setRangeFontName", 4, 7, BOLD);
    call(t, "setRangeFontSize", 4, 7, 22);
    const before = look(t);
    const font = { family: "Roboto", weight: "Regular", size: 40, lineHeight: { unit: "px", value: 50 }, case: "upper", align: "right" };
    const r: WriteResult = await send(w, [patch(t, font), { op: "setFill", nodeId: "gone:1", color: "#ffffff" }]);
    ok(`[PATCH-FONT-BACK] a later op fails: every run as it was, the alignment too (${look(t)}; ${String(r.error)})`, !r.ok && look(t) === before && !/keeps/.test(r.error ?? ""));
    await w.send({ type: "set-review-writes", on: true });
    const { r: back, said } = await previewed(w, [rule("Total", { font })], () => { t.fontSize = 50; });
    ok(`[PATCH-FONT-BACK] a size set over the preview stays and is named, in the reply and the toast (${String(t.fontSize)}; ${String(back.error)}; ${json(said)})`,
      !back.ok && t.fontSize === 50 && /'Total' \([^)]+\) keeps its font size, changed since/.test(back.error ?? "") && said.some((s) => /kept what you changed since: .*font size/.test(s)) && t.textAlignHorizontal !== "RIGHT");
    // A bigger font moves the layers under it: those go back too.
    const v = await reviewed({ rich: true, grows: true, layout: true });
    await send(v, [{ op: "createTree", tree: { name: "S", layout: { display: "flex", flexDirection: "column" }, children: [{ text: "Pay now", name: "Total", font: { size: 14 } }, { name: "Under", box: { w: 40, h: 40 } }] } }]);
    const at = (): string => json([named(v, "Total").height, named(v, "Under").y]);
    const was = at();
    let moved = "";
    await v.send({ type: "set-review-writes", on: true });
    await previewed(v, [rule("Total", { font: { size: 60 } })], () => { moved = at(); });
    ok(`[PATCH-FONT-BACK] what the new size moved is back (${was} → ${moved} → ${at()})`, moved !== was && at() === was);
  },
}, {
  name: "patch font: put back, each field of a plain text's font is its own: the designer's stays, the write's goes back (#558)",
  async run() {
    const SIZE = { unit: "PIXELS", value: 50 };
    type Row = readonly [what: string, ops: Font[], edit: (t: FakeNode) => void, left: Font, kept: string];
    const ROWS: readonly Row[] = [
      ["a size, then a weight by hand", [{ size: 40 }], (t) => { t.fontName = BOLD; }, { fontName: BOLD, fontSize: 14 }, "font"],
      ["a weight, then a size by hand", [{ weight: "Bold" }], (t) => { t.fontSize = 30; }, { fontName: REGULAR, fontSize: 30 }, "font size"],
      ["a size and a line height, then the size by hand", [{ size: 40, lineHeight: { unit: "px", value: 50 } }], (t) => { t.fontSize = 30; }, { fontSize: 30, lineHeight: { unit: "AUTO" } }, "font size"],
      ["a size and a case, then a letter spacing by hand", [{ size: 40, case: "upper" }], (t) => { t.letterSpacing = { unit: "PIXELS", value: 3 }; }, { fontSize: 14, textCase: "ORIGINAL", letterSpacing: { unit: "PIXELS", value: 3 } }, "letter spacing"],
      ["two ops, a size and a weight, then the weight by hand", [{ size: 40 }, { weight: "Semi Bold" }], (t) => { t.fontName = BOLD; }, { fontName: BOLD, fontSize: 14 }, "font"],
      ["two ops on the size, then a line height by hand", [{ size: 40 }, { size: 50 }], (t) => { t.lineHeight = SIZE; }, { fontSize: 14, lineHeight: SIZE }, "line height"],
      ["a size and a weight, then both by hand", [{ size: 40, weight: "Semi Bold" }], (t) => { t.fontName = BOLD; t.fontSize = 30; }, { fontName: BOLD, fontSize: 30 }, "font and its font size"],
    ];
    for (const [what, fonts, edit, left, kept] of ROWS) {
      const { w, t } = await file();
      await w.send({ type: "set-review-writes", on: true });
      const { r } = await previewed(w, fonts.map((font) => rule("Total", { font })), () => { edit(t); });
      const now = json(Object.fromEntries(Object.keys(left).map((k) => [k, t[k]])));
      ok(`[PATCH-FONT-MERGE] ${what} (${now}; ${String(r.error)})`, now === json(left) && new RegExp("'Total' \\([^)]+\\) keeps its " + kept + ", changed since").test(r.error ?? ""));
    }
    // A word made bold by hand: that word's weight stays, every part's size goes back.
    const { w, t } = await file();
    call(t, "setRangeFontSize", 0, 3, 22);
    await w.send({ type: "set-review-writes", on: true });
    await previewed(w, [rule("Total", { font: { size: 40 } })], () => { call(t, "setRangeFontName", 4, 7, BOLD); });
    ok(`[PATCH-FONT-MERGE] a word made bold (${parts(t, "fontSize")}; ${parts(t, "fontName")})`, parts(t, "fontSize") === "Pay=22  now=14" && parts(t, "fontName") === `Pay =${json(REGULAR)} now=${json(BOLD)}`);
    // A field bound to a variable by hand is that field's: the others go back.
    const b = await file();
    b.t.boundVariables = {};
    await b.w.send({ type: "set-review-writes", on: true });
    const segs = b.w.raw(b.t).getStyledTextSegments as (f: readonly string[]) => Array<Record<string, unknown>>;
    let bound = false;
    b.w.raw(b.t).getStyledTextSegments = (f: readonly string[]) => segs(f.filter((k) => k !== "boundVariables")).map((s) => ({ ...s, ...(f.includes("boundVariables") ? { boundVariables: bound ? { letterSpacing: { type: "VARIABLE_ALIAS", id: "VariableID:30:9" } } : {} } : {}) }));
    b.w.raw(b.t).getRangeBoundVariable = (_s: number, _e: number, f: string) => (bound && f === "letterSpacing" ? { type: "VARIABLE_ALIAS", id: "VariableID:30:9" } : null);
    const { r } = await previewed(b.w, [rule("Total", { font: { size: 40 } })], () => { bound = true; });
    ok(`[PATCH-FONT-MERGE] a letter spacing bound by hand (${String(b.t.fontSize)}; ${String(r.error)})`, b.t.fontSize === 14 && /keeps its letter spacing, changed since/.test(r.error ?? ""));
    // In a text style the font is one part still: a style taken off in part would be another look than either's.
    const s = await file({ font: undefined, styles: { text: "Body" } });
    await s.w.send({ type: "set-review-writes", on: true });
    const styled = await previewed(s.w, [rule("Total", { styles: { text: "Heading/H1" } })], () => { s.t.fontSize = 30; s.t.textStyleId = ""; });
    ok(`[PATCH-FONT-MERGE] a text in a style, its size set by hand: kept whole (${String(s.t.fontSize)}; ${String(styled.r.error)})`, s.t.fontSize === 30 && s.t.textStyleId === "" && /keeps its font, changed since/.test(styled.r.error ?? ""));
    // A text without words has one formatting all the same, read off the text itself: the same parts.
    const empty = async (ops: WriteOp[], edit: (t: FakeNode) => void): Promise<{ t: FakeNode; error: string }> => {
      const e = await file();
      e.t.characters = "";
      await e.w.send({ type: "set-review-writes", on: true });
      const { r: back } = await previewed(e.w, ops, () => { edit(e.t); });
      return { t: e.t, error: String(back.error) };
    };
    const bolder = await empty([rule("Total", { font: { size: 40 } })], (x) => { x.fontName = BOLD; });
    ok(`[PATCH-FONT-EMPTY] a size, then Bold by hand, on a text without words (${json([bolder.t.fontName, bolder.t.fontSize])}; ${bolder.error})`,
      json(bolder.t.fontName) === json(BOLD) && bolder.t.fontSize === 14 && /'Total' \([^)]+\) keeps its font, changed since/.test(bolder.error));
    for (const set of [{ font: { size: 40, weight: "Bold" } }, { styles: { text: "Body" } }]) {
      const own = await empty([rule("Total", set), rule("Total", { opacity: 0.5 })], () => {});
      ok(`[PATCH-FONT-EMPTY] …the write's own ${Object.keys(set).join()} goes back, and nothing is said to be kept (${json([own.t.fontName, own.t.fontSize, own.t.textStyleId])}; ${own.error})`,
        json([own.t.fontName, own.t.fontSize]) === json([REGULAR, 14]) && !own.t.textStyleId && !/keeps its/.test(own.error));
    }
    // …one the designer gives it while the write waits for the text style is theirs as well.
    const d = await file();
    d.t.characters = "";
    d.w.hooks.onStyle = async () => { d.t.fills = solid("#0000ff"); };
    const during = await send(d.w, [{ op: "patch", nodeId: String(d.t.id), set: { styles: { text: "Body" } } }, { op: "setFill", nodeId: "gone:1", color: "#ffffff" }]);
    ok(`[PATCH-FONT-EMPTY] a colour given while the write waits stays (${hex(d.t)}, ${json(d.t.textStyleId)}; ${String(during.error)})`, !during.ok && hex(d.t) === "#0000ff" && !d.t.textStyleId);
  },
}, {
  name: "patch font: the fonts are the text's as the earlier ops of the batch leave it (#558)",
  async run() {
    // The first op puts a word in Bold: the family the second sets is then needed in Bold too, which nothing has loaded.
    const runs = { op: "patch", set: { runs: [{ text: "Pay " }, { text: "now", font: { weight: "Bold" } }] } };
    for (const has of [true, false]) {
      const w = await reviewed({ rich: true, ...(has ? { fonts: [["Roboto", "Bold"]] as const } : {}) });
      await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Pay now", name: "Total" }] } }]);
      const t = named(w, "Total");
      const r = await send(w, [{ ...runs, nodeId: String(t.id) } as WriteOp, patch(t, { family: "Roboto" })]);
      if (has) ok(`[PATCH-FONT-LATE] loaded as the op runs (${parts(t, "fontName")}; ${String(r.error)})`, r.ok && parts(t, "fontName") === 'Pay ={"family":"Roboto","style":"Regular"} now={"family":"Roboto","style":"Bold"}');
      else ok(`[PATCH-FONT-LATE] one the file lacks: the batch is put back, naming it (${String(r.error)}; ${parts(t, "fontName")})`, !r.ok && r.failedAt === 1 && /^set\.font: font 'Roboto Bold' is not available in this file/.test(r.error ?? "") && parts(t, "fontName") === 'Pay now={"family":"Inter","style":"Regular"}');
    }
    // A copy after a variable edit: its source's fonts are left to the build, and so is the font its edit names.
    const { w, t } = await file();
    const made = await send(w, [{ op: "createVariables", collection: "Sizes", variables: [["gap", "number", 4]] }, { op: "createTree", tree: { name: "C", children: [{ clone: String(t.id), font: { weight: "Semi Bold" } }] } }]);
    const copy = w.alive().find((n) => n.type === "TEXT" && n !== t);
    ok(`[PATCH-FONT-LATE] a copy's, after a variable edit (${json(copy?.fontName)}; ${String(made.error)})`, made.ok && json(copy?.fontName) === json({ family: "Inter", style: "Semi Bold" }));
  },
}, {
  name: "patch font: a font given in part is looked up after the ops that can change the rest of it; one given in full before the first op, in the dry run too (#558)",
  async run() {
    /** A Bold text, in a file whose second family has only Regular. */
    const bold = (): Promise<{ w: World; t: FakeNode }> => file({ font: { weight: "Bold", size: 14 } });
    const ROBOTO = { family: "Roboto", style: "Regular" };
    const where = (set: Record<string, unknown>): WriteOp => ({ op: "patchWhere", where: { name: "Total" }, scope: "file", set });
    const FIRST: ReadonlyArray<readonly [string, (t: FakeNode) => WriteOp]> = [
      ["a patch", (t) => patch(t, { weight: "Regular" })],
      ["a rule", () => where({ font: { weight: "Regular" } })],
      ["new runs", (t) => ({ op: "patch", nodeId: String(t.id), set: { runs: [{ text: "Pay ", font: { weight: "Regular" } }, { text: "now", font: { weight: "Regular" } }] } })],
    ];
    const SECOND: ReadonlyArray<readonly [string, (t: FakeNode) => WriteOp]> = [
      ["a patch", (t) => patch(t, { family: "Roboto" })], ["a rule", () => where({ font: { family: "Roboto" } })],
      ["new runs", (t) => ({ op: "patch", nodeId: String(t.id), set: { runs: [{ text: "Pay now", font: { family: "Roboto" } }] } })],
    ];
    for (const [a, first] of FIRST) for (const [b, second] of SECOND) {
      const { w, t } = await bold(), ops = [first(t), second(t)], waits = a === "a rule" || b === "a rule";
      const dry = await impact(w, ops);
      ok(`[PATCH-FONT-ORDER] ${a}, then ${b}: the dry run refuses nothing (${json(dry.steps)})`, dry.steps.every((s) => s.problem === undefined));
      let r: WriteResult;
      if (waits) { const { reply, card } = await carded(w, ops); await press(w, card, "apply"); r = await reply; } else r = await send(w, ops);
      ok(`[PATCH-FONT-ORDER] …and it lands (${parts(t, "fontName")}; ${String(r.error)})`, r.ok && parts(t, "fontName") === "Pay now=" + json(ROBOTO));
    }
    const { w, t } = await bold(), before = look(t);
    const copied = await send(w, [patch(t, { weight: "Regular" }), { op: "createTree", tree: { name: "C", children: [{ clone: String(t.id), font: { family: "Roboto" } }] } }]);
    const copy = w.alive().find((n) => n.type === "TEXT" && n !== t);
    ok(`[PATCH-FONT-ORDER] …a copy's own font too (${json(copy?.fontName)}; ${String(copied.error)})`, copied.ok && json(copy?.fontName) === json(ROBOTO));
    // Only Bold is there when the op runs: it fails then, and the batch is put back.
    const v = await bold(), was = look(v.t);
    const late = await send(v.w, [patch(v.t, { size: 20, weight: "Bold" }), patch(v.t, { family: "Roboto" })]);
    ok(`[PATCH-FONT-ORDER] the rest is still wrong by then: refused as the op runs, all of it back (${String(late.error)})`, !late.ok && late.failedAt === 1 && /set\.font: font 'Roboto Bold' is not available/.test(late.error ?? "") && look(v.t) === was);
    const axis = await send(v.w, [patch(v.t, { weight: "Regular" }), patch(v.t, { family: "Roboto", variationSettings: { wght: 500 } })]);
    ok(`[PATCH-FONT-ORDER] …an axis it lacks too (${String(axis.error)})`, !axis.ok && /set\.font\.variationSettings: 'Roboto' is not a variable font/.test(axis.error ?? "") && look(v.t) === was);
    // Given in full, or after an op that changes no font: before the first op.
    for (const [what, make] of [
      ["given in full, after a font change", (x: FakeNode) => [patch(x, { weight: "Regular" }), patch(x, { family: "Roboto", weight: "Bold" })]],
      ["runs given in full, after a font change", (x: FakeNode) => [patch(x, { weight: "Regular" }), { op: "patch", nodeId: String(x.id), set: { runs: [{ text: "Pay", font: { family: "Roboto", weight: "Bold" } }] } }]],
      ["in part, after an op that changes no font", (x: FakeNode) => [{ op: "patch", nodeId: String(x.id), set: { opacity: 0.5, name: "Other" } }, patch(x, { family: "Roboto" })]],
    ] as ReadonlyArray<readonly [string, (x: FakeNode) => WriteOp[]]>) {
      const x = await bold(), at = look(x.t), ops = make(x.t), r = await send(x.w, ops), dry = await impact(x.w, ops);
      ok(`[PATCH-FONT-ORDER] ${what}: refused before the first op (${String(r.error)}; ${json(dry.steps)})`, !r.ok && r.restored === undefined && /ops\[1\].*font 'Roboto Bold' is not available/.test(r.error ?? "") && look(x.t) === at);
      if (!what.startsWith("runs")) ok("[PATCH-FONT-ORDER] …and in the dry run", dry.steps.some((s) => s.index === 1 && /font 'Roboto Bold' is not available/.test(s.problem ?? "")));
    }
    ok("[PATCH-FONT-ORDER] …the first text is as it was before its copy, but for the weight", look(t) !== before && json(t.fontName) === json(REGULAR));
  },
}, {
  name: "patch font: only an op that can change what a font leaves out, on that text, puts its check off; after any other a missing font is refused before the first op (#558)",
  async run() {
    /** A Bold text beside another one, in a file whose second family has only Regular. */
    const bold = async (make: Record<string, unknown> = {}): Promise<{ w: World; t: FakeNode; other: FakeNode }> => {
      const { w, t } = await file({ font: { weight: "Bold", size: 14 }, ...make });
      await send(w, [{ op: "createTree", tree: { name: "O", children: [{ text: "Go", name: "Other" }] } }]);
      return { w, t, other: named(w, "Other") };
    };
    const BESIDE: ReadonlyArray<readonly [string, (t: FakeNode, other: FakeNode) => WriteOp]> = [
      ["a font patch of another text", (_t, other) => patch(other, { weight: "Semi Bold", size: 32 })],
      ["a size", (t) => patch(t, { size: 32 })],
      ["another family, as the patch gives one", (t) => patch(t, { family: "Inter" })],
      ["a size by a rule", () => ({ op: "patchWhere", where: { name: "Total" }, scope: "file", set: { font: { size: 32 } } })],
      ["new words for a text in one font", (t) => ({ op: "setText", nodeId: String(t.id), text: "Pay later" })],
      ["a variable it does not use", () => ({ op: "createVariables", collection: "Sizes", variables: [["gap", "number", 4]] })],
      ["a style it does not use", () => ({ op: "setStyle", style: "Body", set: { size: 18 } })],
      ["a keyed tree that did not build it", () => ({ op: "createTree", tree: { name: "K", key: "k", children: [{ text: "x" }] } })],
      ["a new component", () => ({ op: "createTree", tree: { name: "Novel", type: "COMPONENT", box: { w: 10, h: 10 }, children: [{ text: "x" }] } })],
    ];
    const says = /font 'Roboto Bold' is not available/;
    for (const [what, first] of BESIDE) {
      const { w, t, other } = await bold(), ops = [first(t, other), patch(t, { family: "Roboto" })], was = look(t) + look(other), count = w.alive().length;
      const dry = await impact(w, ops), r = await send(w, ops);
      ok(`[PATCH-FONT-SCOPE] ${what}, then a family that lacks its weight: refused in the dry run and before the first op (${json(dry.steps)}; ${String(r.error)})`,
        dry.steps.some((s) => s.index === 1 && says.test(s.problem ?? "")) && !r.ok && r.restored === undefined && r.applied.length === 0 && says.test(r.error ?? "") && look(t) + look(other) === was && w.alive().length === count);
    }
    // A rule and a copy go by the same answer.
    const c = await bold(), rule2 = await impact(c.w, [patch(c.other, { weight: "Bold" }), rule("Total", { font: { family: "Roboto" } })]);
    ok(`[PATCH-FONT-SCOPE] …a rule after it too (${json(rule2.steps)})`, rule2.steps.some((s) => s.index === 1 && says.test(s.problem ?? "")));
    const copied = await send(c.w, [patch(c.other, { weight: "Bold" }), { op: "createTree", tree: { name: "C", children: [{ clone: String(c.t.id), font: { family: "Roboto" } }] } }]);
    ok(`[PATCH-FONT-SCOPE] …and a copy (${String(copied.error)})`, !copied.ok && copied.restored === undefined && says.test(copied.error ?? ""));
    // What can change it: nothing is said before, and the write lands.
    const m = await bold({ font: { size: 14 } });
    call(m.t, "setRangeFontName", 4, 7, BOLD);
    const words = [{ op: "setText", nodeId: String(m.t.id), text: "Pay later" } as WriteOp, patch(m.t, { family: "Roboto" })];
    const k = await bold();
    const keyed = (weight: string): WriteOp => ({ op: "createTree", tree: { name: "K", key: "k", children: [{ text: "Keyed", name: "Keyed", font: { weight } }] } });
    await send(k.w, [keyed("Bold")]);
    for (const [what, w, t, ops] of [["new words for a text in two fonts", m.w, m.t, words], ["the tree that built it, sent again", k.w, named(k.w, "Keyed"), [keyed("Regular"), patch(named(k.w, "Keyed"), { family: "Roboto" })]]] as const) {
      const dry = await impact(w, [...ops]), r = await send(w, [...ops]);
      ok(`[PATCH-FONT-SCOPE] ${what}: looked up as the patch runs (${json(dry.steps)}; ${parts(t, "fontName")}; ${String(r.error)})`, dry.steps.every((s) => s.problem === undefined) && r.ok && json(t.fontName) === json({ family: "Roboto", style: "Regular" }));
    }
    // A font that follows a variable, and a text inside an instance, whose main component's text is changed first.
    const v = await bold();
    const segs = v.w.raw(v.t).getStyledTextSegments as (f: readonly string[]) => Array<Record<string, unknown>>;
    v.w.raw(v.t).getStyledTextSegments = (f: readonly string[]) => segs(f).map((s) => ({ ...s, ...(f.includes("boundVariables") ? { boundVariables: { fontStyle: { type: "VARIABLE_ALIAS", id: "VariableID:30:9" } } } : {}) }));
    const follows = await impact(v.w, [{ op: "createVariables", collection: "Sizes", variables: [["gap", "number", 4]] }, patch(v.t, { family: "Roboto" })]);
    ok(`[PATCH-FONT-SCOPE] a weight that follows a variable, after a variable edit: put off (${json(follows.steps)})`, follows.steps.every((s) => s.problem === undefined));
    const inner = async (first: (main: FakeNode, other: FakeNode) => WriteOp): Promise<string> => {
      const x = await bold(), main = String(x.other.id);
      const id = x.w.raw(x.t); id.id = "I9:9;" + main;
      const real = x.w.figma.getNodeByIdAsync;
      x.w.figma.getNodeByIdAsync = (q: string) => (q === "I9:9;" + main ? Promise.resolve(x.t) : real(q));
      const dry = await impact(x.w, [first(x.other, named(x.w, "S")), patch(x.t, { family: "Roboto" })]);
      return json(dry.steps.map((s) => s.problem ?? ""));
    };
    const fromMain = await inner((main) => patch(main, { weight: "Regular" })), byProps = await inner(() => ({ op: "patch", nodeId: "9:9", set: { props: { State: "On" } } })), size = await inner((main) => patch(main, { size: 30 }));
    ok(`[PATCH-FONT-SCOPE] inside an instance: put off after its main component's text, or the instance's properties, are changed; not after a size (${fromMain}; ${byProps}; ${size})`, !says.test(fromMain) && !says.test(byProps) && says.test(size));
  },
}, {
  name: "patch font: patchWhere and a copy's edits take it too (#558)",
  async run() {
    const { w, t } = await file();
    const r = await send(w, [{ op: "createTree", tree: { name: "C", children: [{ clone: String(t.id), font: { size: 24 } }] } }]);
    const copy = w.alive().find((n) => n.type === "TEXT" && n !== t);
    ok(`[PATCH-FONT] a copy's own font (${String(copy?.fontSize)}; ${String(r.error)})`, r.ok && copy?.fontSize === 24 && t.fontSize === 14);
    const { reply, card } = await carded(w, [{ op: "patchWhere", where: { text: "Pay now" }, scope: "file", set: { font: { weight: "Bold" } } }]);
    ok(`[PATCH-FONT] a rule's card (${linesOf(card).join(" | ")})`, /font weight Regular → Bold/.test(linesOf(card).join(" | ")));
    await press(w, card, "apply");
    const all = await reply;
    ok(`[PATCH-FONT] …and every match (${String(all.error)})`, all.ok && json(t.fontName) === json(BOLD) && json(copy?.fontName) === json(BOLD));
  },
}];

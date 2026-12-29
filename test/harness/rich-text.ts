// Mixed-format text (#186): a TEXT node of a tree spec, or a patch, carries `runs` in the read export's own form — bold
// or coloured words, links, lists, a run's own text style or colour variable — set range by range on one text node
// (figma-plugin/src/text-runs.ts). The fake text is formatted per character (fake-figma.ts charText).
import { argsShapeError, writeOpPreview, type WriteOp } from "../../bridge/src/commands.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { ok } from "../assert.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const SEG = ["fontName", "fontSize", "fills", "textDecoration", "hyperlink", "listOptions", "indentation", "textStyleId", "textStyleOverrides"];
/** The text's runs as Figma groups them: characters and the fields asked for. */
function segs(n: FakeNode | undefined, fields: readonly string[] = SEG): Array<Record<string, unknown>> {
  const f = n?.getStyledTextSegments;
  if (typeof f !== "function") return [];
  return (f as (x: readonly string[]) => ReadonlyArray<Record<string, unknown>>)(fields).map((s) => {
    const o: Record<string, unknown> = { characters: s.characters };
    for (const k of fields) o[k] = s[k];
    return o;
  });
}
const json = (v: unknown): string => JSON.stringify(v);
const RED = { type: "SOLID", color: { r: 1, g: 0, b: 0 } };
const BLACK = { type: "SOLID", color: { r: 0, g: 0, b: 0 } };
const INTER = { family: "Inter", style: "Regular" }, BOLD = { family: "Inter", style: "Bold" };
const write = (w: World, ops: WriteOp[]) => w.api.applyWrites(ops.map((o) => ({ ...o })));
async function built(w: World, children: unknown[], extra: Record<string, unknown> = {}): Promise<{ r: Awaited<ReturnType<typeof write>>; texts: readonly FakeNode[] }> {
  const r = await write(w, [{ op: "createTree", tree: { name: "Screen", children, ...extra } }]);
  const root = w.alive().find((n) => n.id === r.applied[0]?.id);
  return { r, texts: kids(root) };
}

export const cases: Case[] = [{
  name: "rich text (createTree): bold and coloured runs, a link, over the node's font, in one text node",
  async run() {
    const w = await treeWorld({ rich: true });
    const { r, texts } = await built(w, [{
      font: { size: 16, color: "#000000" },
      runs: [{ text: "Read the " }, { text: "terms", font: { weight: "Bold" } }, { text: " in ", font: { color: "#ff0000" } }, { text: "full", href: "https://example.com/terms", font: { decoration: "underline" } }],
    }]);
    const t = texts[0];
    ok("[RICH] one text node with runs: ok, one text made, the text is the runs joined", r.ok === true && json(r.applied[0]?.created) === json({ frames: 1, texts: 1 }) && t?.characters === "Read the terms in full");
    ok("[RICH] each run's formatting on its characters: the weight in the node's family, a colour, a link with its underline; the rest the node's",
      json(segs(t, ["fontName", "fontSize", "fills", "hyperlink", "textDecoration"])) === json([
        { characters: "Read the ", fontName: INTER, fontSize: 16, fills: [BLACK], hyperlink: null, textDecoration: "NONE" },
        { characters: "terms", fontName: BOLD, fontSize: 16, fills: [BLACK], hyperlink: null, textDecoration: "NONE" },
        { characters: " in ", fontName: INTER, fontSize: 16, fills: [RED], hyperlink: null, textDecoration: "NONE" },
        { characters: "full", fontName: INTER, fontSize: 16, fills: [BLACK], hyperlink: { type: "URL", value: "https://example.com/terms" }, textDecoration: "UNDERLINE" },
      ]));
    ok("[RICH] the run fonts were loaded before the batch ran (Inter Bold), and the raw colours are counted unbound",
      w.fontLoaded(BOLD) && r.applied[0]?.unbound === 3); // the node's text (no style) and colour, and the red run
    // A run's size, line height, spacing and case: set on its range.
    const { texts: [big] } = await built(w, [{ runs: [{ text: "Big", font: { size: 32, lineHeight: { unit: "px", value: 40 }, letterSpacing: { unit: "percent", value: 2 }, case: "upper" } }, { text: " small" }] }]);
    ok("[RICH] a run's size, line height, letter spacing and case are its range's",
      json(segs(big, ["fontSize", "lineHeight", "letterSpacing", "textCase"])) === json([
        { characters: "Big", fontSize: 32, lineHeight: { unit: "PIXELS", value: 40 }, letterSpacing: { unit: "PERCENT", value: 2 }, textCase: "UPPER" },
        { characters: " small", fontSize: 12, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL" },
      ]));
    // The read's own form: `text` beside the runs, a numeric weight, the first run's font on the node.
    const { r: echo, texts: [same] } = await built(w, [{ text: "Hi there", font: { family: "Inter", weight: "Regular", weightValue: 400, size: 14 },
      runs: [{ text: "Hi ", font: { family: "Inter", weight: "Regular", weightValue: 400, size: 14 } }, { text: "there", font: { family: "Inter", weight: "Bold", weightValue: 700, size: 14 } }] }]);
    ok("[RICH] the read's form (text and runs, full fonts, weightValue) builds as is", echo.ok === true && json(segs(same, ["fontName"]).map((s) => s.fontName)) === json([INTER, BOLD]));
  },
}, {
  name: "rich text (createTree): lists by paragraph, a uniform link and list without runs",
  async run() {
    const w = await treeWorld({ rich: true });
    const { r, texts: [t] } = await built(w, [{ runs: [
      { text: "Steps\n" },
      { text: "Open the app\n", list: "ordered" },
      { text: "Tap ", list: "ordered" }, { text: "Start", list: "ordered", font: { weight: "Bold" } }, { text: "\n", list: "ordered" },
      { text: "Nested\n", list: "unordered", indent: 1 },
      { text: "Done" },
    ] }]);
    const lists = segs(t, ["listOptions", "indentation"]);
    ok("[LIST] ok: each paragraph is in the list its runs give, at their level; the others in none",
      r.ok === true && json(lists) === json([
        { characters: "Steps\n", listOptions: { type: "NONE" }, indentation: 0 },
        { characters: "Open the app\nTap Start\n", listOptions: { type: "ORDERED" }, indentation: 0 },
        { characters: "Nested\n", listOptions: { type: "UNORDERED" }, indentation: 1 },
        { characters: "Done", listOptions: { type: "NONE" }, indentation: 0 },
      ]));
    ok("[LIST] a list is set once per paragraph, over its characters and the line break that ends it",
      json(w.rangeCalls(t ?? {}).filter((c) => c[0] === "listOptions").map((c) => [c[1], c[2]])) === json([[6, 19], [19, 29], [29, 36]]));
    // A blank line of a list is in it; a run that is only a line break is its paragraph's (and must agree with it).
    const { texts: [gap] } = await built(w, [{ text: "A\n\nB", list: "unordered" }]);
    ok("[LIST] a blank line inside a list is in the list", json(segs(gap, ["listOptions"])) === json([{ characters: "A\n\nB", listOptions: { type: "UNORDERED" } }]));
    const { r: odd } = await built(w, [{ runs: [{ text: "Item", list: "unordered" }, { text: "\n", list: "ordered" }, { text: "Next" }] }]);
    ok("[LIST] a line-break run that disagrees with its paragraph's list is refused", odd.ok === false
      && /`runs\[0\]` and `runs\[1\]` are in one paragraph but differ in `list`/.test(odd.error ?? ""));
    // The read writes an indented paragraph's nesting with no list: written as it is.
    const { r: ind, texts: [deep] } = await built(w, [{ runs: [{ text: "World", indent: 1 }] }]);
    ok("[LIST] a nesting level without a list (as the read writes it) is set", ind.ok === true && json(segs(deep, ["indentation", "listOptions"])) === json([{ characters: "World", indentation: 1, listOptions: { type: "NONE" } }]));
    // A first line's indent is its paragraph's: the runs of it agree, the next paragraph has its own (none).
    const { r: first, texts: [lead] } = await built(w, [{ runs: [{ text: "First ", paragraphIndent: 40 }, { text: "one\n", paragraphIndent: 40, font: { weight: "Bold" } }, { text: "Second" }] }]);
    ok("[INDENT] a run's `paragraphIndent` is its paragraph's first line's, set once, up to its line break", first.ok === true && json(segs(lead, ["paragraphIndent"])) === json([{ characters: "First one\n", paragraphIndent: 40 }, { characters: "Second", paragraphIndent: 0 }])
      && json(w.rangeCalls(lead ?? {}).filter((c) => c[0] === "paragraphIndent").map((c) => [c[1], c[2]])) === json([[0, 9]]));
    const { r: two } = await built(w, [{ runs: [{ text: "First ", paragraphIndent: 40 }, { text: "one" }] }]), { r: back } = await built(w, [{ runs: [{ text: "First", paragraphIndent: -8 }] }]);
    ok("[INDENT] runs of one paragraph that differ in it, or one to the left, are refused", two.ok === false && /differ in `paragraphIndent`/.test(two.error ?? "") && back.ok === false && /paragraphIndent/.test(back.error ?? ""));
    const { texts: [link, list] } = await built(w, [{ text: "Docs", href: "https://example.com" }, { text: "A\nB", list: "unordered" }]);
    ok("[LIST] a uniform text's `href` is the node's link (set on the node, not on a range); its `list` is every paragraph's",
      json(link?.hyperlink) === json({ type: "URL", value: "https://example.com" }) && !w.rangeCalls(link ?? {}).some((c) => c[0] === "hyperlink")
      && json(segs(list, ["listOptions"])) === json([{ characters: "A\nB", listOptions: { type: "UNORDERED" } }]));
  },
}, {
  name: "rich text (createTree): over a text style, a run's own text style, a run's colour variable",
  async run() {
    const w = await treeWorld({ kit: true, rich: true });
    const { r, texts: [h, mix, tok] } = await built(w, [
      // Heading/H1 is Inter Bold: one regular word over it; a size over a style sets nothing (warned).
      { styles: { text: "Heading/H1" }, runs: [{ text: "Welcome " }, { text: "back", font: { weight: "Regular", size: 99 } }] },
      // A plain text with one run in the Body style, and one in Heading/H1 with an underline over it.
      { runs: [{ text: "Plain " }, { text: "body", textStyle: "Body" }, { text: " head", textStyle: "Heading/H1", font: { decoration: "underline" } }] },
      { runs: [{ text: "Brand", tokens: { fills: "color/brand" } }, { text: " plain" }] },
    ]);
    const warns = r.warnings ?? [];
    ok("[RICH-DS] ok; the size over the style is said not to be set, and the weight to take its characters out of the style", r.ok === true && warns.length === 2
      && warns[0] === "ops[0].tree.children[0]: `runs[1].font.size` is set by the text style, so it is not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)"
      && /^ops\[0\]: '.*' runs\[1\]: `font\.weight` 'Regular' over the text style 'Heading\/H1' took those characters out of the style/.test(warns[1] ?? ""));
    ok("[RICH-DS] over the node's style: the run's weight is set in the style's family, which takes it out of the style (as Figma does); its size not set",
      json(segs(h, ["fontName", "textStyleId", "textStyleOverrides"])) === json([
        { characters: "Welcome ", fontName: BOLD, textStyleId: "S:h1,", textStyleOverrides: [] },
        { characters: "back", fontName: INTER, textStyleId: "", textStyleOverrides: [] },
      ]) && !w.rangeCalls(h ?? {}).some((c) => c[0] === "fontSize"));
    ok("[RICH-DS] a run's own text style is its range's, with an underline over it as an override",
      json(segs(mix, ["textStyleId", "textDecoration", "textStyleOverrides"])) === json([
        { characters: "Plain ", textStyleId: "", textDecoration: "NONE", textStyleOverrides: [] },
        { characters: "body", textStyleId: "S:body,", textDecoration: "NONE", textStyleOverrides: [] },
        { characters: " head", textStyleId: "S:h1,", textDecoration: "UNDERLINE", textStyleOverrides: ["TEXT_DECORATION"] },
      ]));
    ok("[RICH-DS] a run's colour variable binds its range's paint",
      json(segs(tok, ["fills"])[0]) === json({ characters: "Brand", fills: [{ ...BLACK, boundVariables: { color: { type: "VARIABLE_ALIAS", id: "VariableID:30:1" } } }] }));
    // A weight over a style whose family has no such style: the op fails as it applies, and the batch is put back.
    const before = w.alive().length;
    const bad = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ styles: { text: "Body" }, runs: [{ text: "x", font: { weight: "Black" } }] }] } }]);
    const afterBad = w.alive().length;
    const pw = await write(w, [{ op: "patch", nodeId: String(tok?.id), set: { styles: { text: "Heading/H1" }, runs: [{ text: "Hi", font: { size: 99, weight: "Regular" } }] } }]);
    ok("[RICH-DS] a patch's run over the patch's text style: its size is said not to be set, its weight is set",
      pw.ok === true && (pw.warnings ?? [])[0] === "ops[0].set: `runs[0].font.size` is set by the text style, so it is not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)"
      && json(segs(tok, ["fontName", "fontSize"])) === json([{ characters: "Hi", fontName: INTER, fontSize: 12 }]));
    // A styled text's decoration and link a patch gave are put back when a later op fails (Figma keeps the style through
    // them, so the style alone would not take them back).
    const { r: sr, texts: [st] } = await built(w, [{ handle: "st", styles: { text: "Body" }, runs: [{ text: "alpha " }, { text: "beta" }] }]);
    const VALS = ["textDecoration", "hyperlink", "textStyleId"];
    const stBefore = json(segs(st, VALS));
    w.trap.add("cornerRadius");
    const back = await write(w, [{ op: "patch", nodeId: sr.applied[0]?.handles?.st ?? "", set: { runs: [{ text: "alpha ", font: { decoration: "strikethrough" } }, { text: "beta", href: "https://x.example" }] } },
      { op: "patch", nodeId: sr.applied[0]?.id ?? "", set: { radius: 4 } }]);
    w.trap.delete("cornerRadius");
    // (Figma keeps the override marks themselves, as it does when a designer sets a value back: only the values are said.)
    ok("[RICH-DS] a later failure puts a styled text's decoration and link back", back.ok === false && json(segs(st, VALS)) === stBefore);
    ok("[RICH-DS] a weight the style's family does not have: the batch fails and leaves nothing", bad.ok === false && /font 'Inter Black' \(runs\[0\]\.font\.weight over the text style 'Body'\) is not available/.test(bad.error ?? "") && afterBad === before);
  },
}, {
  name: "rich text: what a spec's runs cannot be is refused before anything lands, every problem at once",
  async run() {
    const w = await treeWorld({ rich: true });
    const before = w.made.length;
    const r = await write(w, [{ op: "createTree", tree: { name: "S", children: [
      { text: "Not it", runs: [{ text: "Hello" }] },
      { href: "https://x.y", runs: [{ text: "a" }] },
      { runs: [{ text: "one ", list: "ordered" }, { text: "line" }] },
      { runs: [{ text: "italic", font: { fontStyle: "oblique" } }] },
      { runs: [{ text: "a", linkNode: "1:2" }, { text: "b", fillStyle: "Primary" }, { text: "c", tokens: { fontSize: "size/md" } }, { text: "d", font: { align: "center" } }, { text: "" }] },
      { name: "Frame", runs: [{ text: "x" }], type: "FRAME" },
      { runs: [{ text: "no such", font: { family: "Nope" } }] },
    ] } }]);
    const err = r.error ?? "";
    ok("[RICH-REFUSE] refused whole, nothing made", r.ok === false && w.made.length === before);
    ok("[RICH-REFUSE] `text` that is not the runs joined", err.includes("ops[0].tree.children[0]: `text` is not the runs joined (\"Hello\")"));
    ok("[RICH-REFUSE] a link beside the runs", err.includes("ops[0].tree.children[1]: `href` beside `runs`: give it on each run it is on"));
    ok("[RICH-REFUSE] two runs of one paragraph in different lists", err.includes("ops[0].tree.children[2]: `runs[0]` and `runs[1]` are in one paragraph but differ in `list`"));
    ok("[RICH-REFUSE] a fontStyle other than the read's \"italic\"", err.includes("ops[0].tree.children[3].runs[0].font.fontStyle must be \"italic\""));
    ok("[RICH-REFUSE] every bad field of every run, each by name",
      err.includes("ops[0].tree.children[4].runs[0].linkNode: a read field a write cannot set yet — a link to a layer cannot be written yet; give `href`")
      && err.includes("ops[0].tree.children[4].runs[1].fillStyle: a read field a write cannot set yet")
      && err.includes("ops[0].tree.children[4].runs[2].tokens.fontSize: a run's fontSize cannot be bound")
      && err.includes("ops[0].tree.children[4].runs[3].font.align: a read field a write cannot set yet")
      && err.includes("ops[0].tree.children[4].runs[4].text must be a non-empty string"));
    ok("[RICH-REFUSE] runs on a frame", err.includes("ops[0].tree.children[5]: `runs` is only on a TEXT node"));
    // The font is checked against the file (the spec is otherwise valid), so it is one more problem.
    const font = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ runs: [{ text: "no such", font: { family: "Nope" } }] }] } }]);
    ok("[RICH-REFUSE] a run's font the file does not have: refused before anything runs, nothing made",
      font.ok === false && /font 'Nope Regular' is not available in this file/.test(font.error ?? "") && w.made.length === before);
    const each = (runs: unknown): string | null => argsShapeError("write", { ops: [{ op: "createTree", tree: { name: "S", children: [{ runs }] } }] });
    ok("[RICH-REFUSE] each bad run field is named on the wire",
      /runs\[0\]\.fillStyle: a read field a write cannot set yet — bind the run's colour to a variable instead/.test(each([{ text: "b", fillStyle: "P" }]) ?? "")
      && /runs\[0\]\.tokens\.fontSize: a run's fontSize cannot be bound to a variable yet/.test(each([{ text: "c", tokens: { fontSize: "s" } }]) ?? "")
      && /runs\[0\]\.font\.align: a read field a write cannot set yet — it is the whole text's: set it on the node's `font`/.test(each([{ text: "d", font: { align: "center" } }]) ?? "")
      && /runs\[0\]\.text must be a non-empty string/.test(each([{ text: "" }]) ?? "")
      && /runs\[0\] is missing text/.test(each([{ href: "https://a.b" }]) ?? "")
      && /runs\[0\]\.href must be a URL without spaces/.test(each([{ text: "a", href: "not a url" }]) ?? ""));
    ok("[RICH-REFUSE] …and a valid one passes the wire check", each([{ text: "a", font: { weight: "Bold" }, href: "https://a.b", list: "unordered", indent: 1, textStyleOverrides: ["semantic_weight"] }]) === null
      && each([{ text: "Emph", font: { family: "Inter", weight: "Italic", fontStyle: "italic", weightValue: 400 } }]) === null
      && argsShapeError("write", { ops: [{ op: "createTree", tree: { name: "S", children: [{ text: "Go", href: "https://a.b", styles: { text: "Body" }, textStyleOverrides: ["hyperlink"] }] } }] }) === null);
    const prop = argsShapeError("write", { ops: [{ op: "createTree", tree: { type: "COMPONENT", name: "Tag", props: { Label: { type: "TEXT", default: "ab" } }, children: [{ runs: [{ text: "a" }, { text: "b" }], propRefs: { characters: "Label" } }] } }] }) ?? "";
    ok("[RICH-REFUSE] a text that follows a component property has one style", prop.includes("a text that follows a property (`propRefs.characters`) shows the property's value in one style; leave `runs` out"));
  },
}, {
  name: "rich text (patch): a text's runs replace it whole, and a later failure puts the old formatting back",
  async run() {
    const w = await treeWorld({ rich: true });
    const { r, texts: [t] } = await built(w, [{ handle: "t", runs: [{ text: "Old " }, { text: "words", font: { weight: "Bold" } }] }]);
    const id = r.applied[0]?.handles?.t ?? "";
    const was = json(segs(t));
    // A later op fails (a node that is not there): the patch is put back, run by run.
    const failed = await write(w, [{ op: "patch", nodeId: id, set: { runs: [{ text: "New " }, { text: "text", font: { color: "#ff0000" }, href: "https://example.com" }] } }, { op: "patch", nodeId: "9:9", set: { name: "x" } }]);
    ok("[RICH-PATCH] a batch whose other op is refused leaves the text as it was", failed.ok === false && json(segs(t)) === was);
    const p = await write(w, [{ op: "patch", nodeId: id, set: { runs: [{ text: "New " }, { text: "text", font: { color: "#ff0000" }, href: "https://example.com" }] } }]);
    ok("[RICH-PATCH] ok: the characters are the runs joined, each run over the text's first character's formatting",
      p.ok === true && json(segs(t, ["fontName", "fills", "hyperlink"])) === json([
        { characters: "New ", fontName: INTER, fills: [BLACK], hyperlink: null },
        { characters: "text", fontName: INTER, fills: [RED], hyperlink: { type: "URL", value: "https://example.com" } },
      ]));
    const after = json(segs(t));
    // A later op that fails while applying (a frame that refuses its fills): the runs are put back.
    w.trap.add("cornerRadius");
    const rolled = await write(w, [{ op: "patch", nodeId: id, set: { runs: [{ text: "Third", font: { weight: "Bold", size: 30 } }] } }, { op: "patch", nodeId: r.applied[0]?.id ?? "", set: { radius: 4 } }]);
    w.trap.delete("cornerRadius");
    ok("[RICH-PATCH] an op after it fails as it applies: the text's runs are put back as they were", rolled.ok === false && (rolled.restored ?? []).length === 1 && json(segs(t)) === after);
    const bad = await write(w, [{ op: "patch", nodeId: id, set: { text: "Other", runs: [{ text: "x" }] } }]);
    ok("[RICH-PATCH] `text` that is not the runs joined is refused", bad.ok === false && /set: `text` is not the runs joined/.test(bad.error ?? ""));
    const frame = await write(w, [{ op: "patch", nodeId: r.applied[0]?.id ?? "", set: { runs: [{ text: "x" }] } }]);
    ok("[RICH-PATCH] runs on a frame are refused", frame.ok === false && /set\.runs: only on a TEXT node/.test(frame.error ?? ""));
    const missing = await write(w, [{ op: "patch", nodeId: id, set: { runs: [{ text: "x", font: { weight: "Nope" } }] } }]);
    ok("[RICH-PATCH] a run font the file does not have is refused before anything changes", missing.ok === false && /set\.runs: the font 'Inter Nope' is not available/.test(missing.error ?? "") && json(segs(t)) === after);
    // A link and a list the old text had: the runs say all of them, so ones they leave out are cleared.
    const { r: lr, texts: [linked, listed] } = await built(w, [{ handle: "l", text: "Go", href: "https://old.example" }, { handle: "b", text: "One\nTwo", list: "unordered" }]);
    const cleared = await write(w, [{ op: "patch", nodeId: lr.applied[0]?.handles?.l ?? "", set: { runs: [{ text: "Go", font: { weight: "Bold" } }] } },
      { op: "patch", nodeId: lr.applied[0]?.handles?.b ?? "", set: { runs: [{ text: "One\n", list: "ordered" }, { text: "Two" }] } }]);
    ok("[RICH-PATCH] a link or list the runs leave out is cleared; the ones they give are set", cleared.ok === true && linked?.hyperlink === null
      && json(segs(listed, ["listOptions"])) === json([{ characters: "One\n", listOptions: { type: "ORDERED" } }, { characters: "Two", listOptions: { type: "NONE" } }]));
    const axis = await write(w, [{ op: "patch", nodeId: id, set: { runs: [{ text: "Go", font: { variationSettings: { nope: 1 } } }] } }]);
    ok("[RICH-PATCH] a run's axis the family lacks is refused before anything changes", axis.ok === false && /set\.runs\[0\]\.font\.variationSettings: 'Inter' (has no axis|is not a variable font)/.test(axis.error ?? "") && json(segs(t)) === after);
    // After a createVariables the patch's fonts are left to apply time (fontsLater): the axis is checked then, against
    // the run's font, before the range is set; the batch fails and is put back, the variables with it.
    const deferred = await write(w, [{ op: "createVariables", collection: "Axes", variables: [["gap", "number", 4]] }, { op: "patch", nodeId: id, set: { runs: [{ text: "Go", font: { variationSettings: { nope: 1 } } }] } }]);
    ok(`[RICH-PATCH] …and so is one whose fonts load as it applies (after a createVariables), nothing of it left (${String(deferred.error)})`,
      deferred.ok === false && /set\.runs\[0\]\.font\.variationSettings: 'Inter' (has no axis|is not a variable font)/.test(deferred.error ?? "") && json(segs(t)) === after
      && !Object.values(w.scene.collections).some((c) => c.name === "Axes"));
    const { r: ur, texts: [under] } = await built(w, [{ handle: "u", text: "Go", font: { decoration: "underline" } }]);
    const none = await write(w, [{ op: "patch", nodeId: ur.applied[0]?.handles?.u ?? "", set: { runs: [{ text: "Go", font: { decoration: "none" } }] } }]);
    ok("[RICH-PATCH] `decoration: \"none\"` clears the underline the text's first character gave", none.ok === true && under?.textDecoration === "NONE");
    ok("[RICH-PATCH] a uniform link on a patch points at runs", /set\.href: a patch cannot set it — a link is set with the text: give `runs`/.test(argsShapeError("write", { ops: [{ op: "patch", nodeId: id, set: { href: "https://a.b" } }] }) ?? ""));
  },
}, {
  name: "rich text (keyed re-send): changed runs build the text anew; unchanged runs leave it",
  async run() {
    const w = await treeWorld({ rich: true });
    const spec = (word: string) => ({ op: "createTree" as const, tree: { name: "S", key: "rich-key", children: [{ name: "T", runs: [{ text: "Say " }, { text: word, font: { weight: "Bold" } }] }] } });
    const first = await write(w, [spec("hi")]);
    const root = w.alive().find((n) => n.id === first.applied[0]?.id);
    const t1 = kids(root)[0];
    const same = await write(w, [spec("hi")]);
    ok("[RICH-KEY] the same runs again: the text is kept", same.ok === true && kids(root)[0] === t1);
    const next = await write(w, [spec("bye")]);
    const t2 = kids(root)[0];
    ok("[RICH-KEY] other runs: built anew, with the new formatting", next.ok === true && t2 !== t1
      && json(segs(t2, ["fontName"])) === json([{ characters: "Say ", fontName: INTER }, { characters: "bye", fontName: BOLD }]));
    // A paint change on a text with runs: built anew, so the runs' own colours stay.
    const paint = (c: string) => ({ op: "createTree" as const, tree: { name: "P", key: "rich-paint", children: [{ name: "T", fills: [{ type: "solid" as const, color: c }], runs: [{ text: "a " }, { text: "red", font: { color: "#ff0000" } }] }] } });
    const p1 = await write(w, [paint("#000000")]);
    const proot = w.alive().find((n) => n.id === p1.applied[0]?.id);
    const p2 = await write(w, [paint("#00ff00")]);
    ok("[RICH-KEY] the node's paint changed on a text with runs: built anew, the red run keeps its colour",
      p2.ok === true && json(segs(kids(proot)[0], ["fills"]).map((x) => x.fills)) === json([[{ type: "SOLID", color: { r: 0, g: 1, b: 0 } }], [RED]]));
    // The read's `text` added beside the same runs (an agent copying the read's node onto a spec sent with runs alone):
    // nothing changed, so the bold run stays (a patch of `text` alone would make the whole text Regular).
    const both = (withText: boolean) => ({ op: "createTree" as const, tree: { name: "B", key: "rich-text-added", children: [{ name: "T",
      ...(withText ? { text: "Hi there" } : {}), runs: [{ text: "Hi " }, { text: "there", font: { weight: "Bold" } }] }] } });
    const b1 = await write(w, [both(false)]);
    const broot = w.alive().find((n) => n.id === b1.applied[0]?.id);
    const bt = kids(broot)[0];
    const b2 = await write(w, [both(true)]);
    ok("[RICH-KEY] the read's `text` added beside the same runs: the text is kept, its bold run too",
      b2.ok === true && kids(broot)[0] === bt && json(segs(bt, ["fontName"]).map((x) => x.fontName)) === json([INTER, BOLD]));
    // A uniform link or list has its words only in `text`: a re-send changing them changes the characters, link and list kept.
    const uni = (word: string) => ({ op: "createTree" as const, tree: { name: "U", key: "rich-uniform", children: [
      { name: "L", text: word, href: "https://example.com" }, { name: "B", text: word + "\nTwo", list: "unordered" as const }] } });
    const u1 = await write(w, [uni("Hello")]);
    const uroot = w.alive().find((n) => n.id === u1.applied[0]?.id);
    const [ul, ub] = kids(uroot);
    const u2 = await write(w, [uni("Goodbye")]);
    ok("[RICH-KEY] a uniform link's and list's words changed: patched in place, the link and list kept",
      u2.ok === true && kids(uroot)[0] === ul && kids(uroot)[1] === ub && ul?.characters === "Goodbye" && json(ul?.hyperlink) === json({ type: "URL", value: "https://example.com" })
      && ub?.characters === "Goodbye\nTwo" && json(segs(ub, ["listOptions"]).map((x) => x.listOptions)) === json([{ type: "UNORDERED" }]));
  },
}, {
  name: "rich text (read round-trip): a run's font says its spacing, case and decoration whole; warnings reach a copy's edits and a patchWhere dry run",
  async run() {
    const w = await treeWorld({ rich: true });
    // The read's form: the node font is the first run's (an underlined, upper-case link), and a later run leaves its
    // decoration, case and spacing out because they are the defaults.
    const LINK = { family: "Inter", weight: "Regular", size: 14, decoration: "underline" as const, case: "upper" as const, letterSpacing: { unit: "percent" as const, value: 5 } };
    const PLAIN = { family: "Inter", weight: "Regular", size: 14 };
    const FIELDS = ["textDecoration", "textCase", "letterSpacing"];
    const { r, texts: [t, kept] } = await built(w, [
      { text: "Link rest", font: LINK, runs: [{ text: "Link", font: LINK, href: "https://example.com" }, { text: " rest", font: PLAIN }] },
      // A run with no `font` keeps the node's.
      { font: { decoration: "underline" }, runs: [{ text: "a", href: "https://example.com" }, { text: " b" }] },
    ]);
    ok("[RICH-READ] a read text opening on an underlined link: the plain run is plain again (no underline, case or spacing carried over)",
      r.ok === true && json(segs(t, FIELDS)) === json([
        { characters: "Link", textDecoration: "UNDERLINE", textCase: "UPPER", letterSpacing: { unit: "PERCENT", value: 5 } },
        { characters: " rest", textDecoration: "NONE", textCase: "ORIGINAL", letterSpacing: { unit: "PERCENT", value: 0 } },
      ]));
    ok("[RICH-READ] runs with no `font` keep the node's decoration", json(segs(kept, ["textDecoration"]).map((x) => x.textDecoration)) === json(["UNDERLINE"]));
    // A patch: the text's first character is underlined; the read's runs sent back clear it on the run that leaves it out.
    const { r: ur, texts: [u] } = await built(w, [{ handle: "u", text: "Old", font: { decoration: "underline" } }]);
    const p = await write(w, [{ op: "patch", nodeId: ur.applied[0]?.handles?.u ?? "", set: { runs: [{ text: "Link", font: LINK }, { text: " rest", font: PLAIN }] } }]);
    ok("[RICH-READ] a patch with the read's runs: the run leaving decoration out is not underlined by the first character's",
      p.ok === true && json(segs(u, ["textDecoration"]).map((x) => x.textDecoration)) === json(["UNDERLINE", "NONE"]));
    // Over a style that underlines: the read leaves a cleared underline out of the run's font and marks the override
    // (`textStyleOverrides: ["text_decoration"]`), so it comes back cleared; a run marking none keeps the style's.
    const FACE = { family: "Inter", weight: "Regular", size: 16 };
    const sty = await write(w, [{ op: "createStyles", styles: [{ name: "LinkFace", kind: "text", set: { font: "Inter", weight: "Regular", size: 16, decoration: "underline" } }] },
      { op: "createTree", tree: { name: "S", children: [{ styles: { text: "LinkFace" }, text: "plain link styled",
        runs: [{ text: "plain", font: FACE, textStyleOverrides: ["text_decoration"] }, { text: " link", font: { ...FACE, decoration: "underline" as const } }, { text: " styled", font: FACE }] }] } }]);
    const sroot = w.alive().find((n) => n.id === sty.applied[1]?.id);
    ok("[RICH-READ] over an underlining style: the read's cleared underline (override, no decoration) is none; a run marking none keeps the style's",
      sty.ok === true && json(segs(kids(sroot)[0], ["textDecoration"])) === json([
        { characters: "plain", textDecoration: "NONE" }, { characters: " link styled", textDecoration: "UNDERLINE" }]));
    // Warnings of a run over a text style: a copy's edits and a patchWhere dry run say them as a patch does.
    const edit = { runs: [{ text: "Hi", font: { size: 40 } }], styles: { text: "Body" } };
    const tree = checkTree({ name: "S", children: [{ clone: "1:2", edits: { Title: edit } }] });
    ok("[RICH-WARN] a copy's edit with a run over its text style: the warning is in the tree's summary",
      tree.problems.length === 0 && tree.summary.warnings.some((m) => /edits\["Title"\]: `runs\[0\]\.font\.size` is set by the text style/.test(m)));
    const dry = writeOpPreview({ op: "patchWhere", where: { text: "Old" }, scope: "file", set: edit }, 0);
    ok("[RICH-WARN] a patchWhere dry run carries the patch's warnings", (dry.warnings ?? []).some((m) => /`runs\[0\]\.font\.size` is set by the text style/.test(m)));
  },
}];

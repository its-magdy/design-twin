// SVG drawings (#177): a tree spec node `{type: "SVG", svg}` drawn by Figma's SVG import (figma.createNodeFromSvg, faked
// by fake-figma.ts fakeSvgImport), with its one colour (bound to a variable when asked), scaled to its box, all or
// nothing with the batch, and updated in place by a keyed re-send. The markup check is bridge/src/svg-spec.ts.
import { writeOpPreview, type WriteOp } from "../../bridge/src/commands.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { checkPatch } from "../../bridge/src/patch-spec.ts";
import { svgDigest, svgProblem, svgSize, MAX_SVG_CHARS, MAX_SVG_ELEMENTS } from "../../bridge/src/svg-spec.ts";
import { ownSpec } from "../../bridge/src/tree-diff.ts";
import { ok } from "../assert.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const json = (v: unknown): string => JSON.stringify(v);
const write = (w: World, ops: WriteOp[]) => w.api.applyWrites(ops.map((o) => ({ ...o })));
const CHECK = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 12l5 5L20 6" fill="#ff0000"/><circle cx="12" cy="12" r="3" fill="#0000ff" fill-opacity="0.4"/></svg>';
const ARROW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="#333333"/></svg>';
const probs = (tree: unknown): string[] => checkTree(tree).problems;
const refused = (tree: unknown, part: string): boolean => probs(tree).some((p) => p.includes(part));
const inFrame = (node: Record<string, unknown>): Record<string, unknown> => ({ name: "Screen", children: [node] });
const svgNode = (svg: string): Record<string, unknown> => inFrame({ type: "SVG", svg });
const solid = (n: FakeNode | undefined, k: "fills" | "strokes"): Array<{ hex: string; opacity: unknown; bound: unknown }> =>
  ((n?.[k] ?? []) as Array<{ color: { r: number; g: number; b: number }; opacity?: number; boundVariables?: { color?: { id: string } } }>).map((p) => ({
    hex: "#" + [p.color.r, p.color.g, p.color.b].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join(""),
    opacity: p.opacity, bound: p.boundVariables?.color?.id ?? null,
  }));

export const cases: Case[] = [{
  name: "svg (check): markup that may be drawn, and what is refused — scripts, handlers, links out, foreign content, entities",
  async run() {
    ok("[SVG-CHECK] an icon with an XML declaration, a comment, internal refs, a style and CDATA is accepted",
      svgProblem('<?xml version="1.0" encoding="UTF-8"?>\n<!-- icon --><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><path id="p" d="M0 0h1"/></defs><style><![CDATA[.a{fill:url(#g)}]]></style><use xlink:href="#p"/><use href="#p" style="fill: url( \'#g\' )"/><rect class="a" fill="url(#g)" width="4" height="4"/><text>a &lt; b</text></svg>') === null);
    const bad: Array<[string, string]> = [
      ['<svg><script>alert(1)</script></svg>', "`<script>`"],
      ['<svg><svg:script>x</svg:script></svg>', "`<svg:script>`"],
      ['<svg onload="x()"><path d="M0 0"/></svg>', "event handler"],
      ['<svg><path d="M0 0" ONCLICK="x"/></svg>', "event handler"],
      // A `>` inside a quoted value does not end the tag: the handler after it is still read.
      ['<svg><path d="M0 0>" onload="x"/></svg>', "event handler"],
      ['<svg><foreignObject><div/></foreignObject></svg>', "foreign content"],
      ['<svg><image href="photo.png"/></svg>', "a picture inside the SVG"],
      ['<svg><use href="other.svg#a"/></svg>', "outside the drawing"],
      ['<svg><use xlink:href="data:image/svg+xml;base64,AAAA"/></svg>', "a data: URI"],
      ['<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>', "outside the drawing"],
      ['<svg><rect fill="url(https://example.com/x.svg#g)"/></svg>', "outside the drawing"],
      // An entity-encoded url( is still one.
      ['<svg><rect style="fill:&#117;rl(http://x/y)"/></svg>', "outside the drawing"],
      ['<svg><style>@import "x.css";</style></svg>', "@import"],
      ['<svg><rect style="fill:u\\72l(http://x)"/></svg>', "CSS escape"],
      ['<svg><style>.a{background:url(http://x)}</style></svg>', "outside the drawing"],
      ['<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>', "DOCTYPE"],
      ['<svg><!DOCTYPE x><path d="M0 0"/></svg>', "DOCTYPE"],
      ['<svg><?xml-stylesheet href="x.css"?><path/></svg>', "processing instruction"],
      ['<svg><path d=M0/></svg>', "unquoted"],
      ['<svg><path d="M0 0"/>', "does not end"],
      ['<svg><g><path d="M0 0"/></svg>', "closes the wrong element"], ['<svg><g>', "does not end"],
      ['<svg></svg><svg></svg>', "after the root"],
      ['<svg><g></svg></g>', "closes the wrong element"],
      // XML is case sensitive; an attribute is given once; a value holds no raw `<`.
      ['<svg><G></g></svg>', "closes the wrong element"],
      ['<SVG></SVG>', "does not start"],
      ['<svg><path d="M0 0" d="M1 1"/></svg>', "twice"],
      ['<svg><path d="M0 0"fill="red"/></svg>', "separated by white space"],
      // A style's text is checked whole: an import split across a CDATA boundary is still one.
      ['<svg><style>@im<![CDATA[port "x.css";]]></style></svg>', "@import"],
      ['<svg><style>.a{fill:u<![CDATA[rl(http://x)}]]></style></svg>', "outside the drawing"],
      // A presentation attribute is CSS: an escape in it is refused too.
      ['<svg><rect fill="u\\72l(http://x)"/></svg>', "CSS escape"],
      ['<svg/>trailing', "text after the root"],
      ['<div><svg/></div>', "does not start"],
      ['<svg><set attributeName="href" to="javascript:x"/></svg>', "animation"],
      ['<svg><feImage href="#a"/></svg>', "filter picture"],
      ['<svg><path d="1 < 2"/></svg>', "`<` in the value"], ['<svg><text>3 < 4</text></svg>', "starts no tag"],
      ['<svg><!-- open </svg>', "never closed"],
    ];
    for (const [svg, want] of bad) {
      const p = svgProblem(svg);
      ok("[SVG-CHECK] refused: " + svg.slice(0, 60) + " — " + want, p !== null && p.includes(want));
    }
    ok("[SVG-CHECK] a trailing comment, a title that reads like a link, white space around: accepted",
      svgProblem('\n<svg viewBox="0 0 2 2"><title>JavaScript: logo</title><desc>see url(http://example.com)</desc></svg>\n<!-- export metadata -->\n') === null && svgProblem("<svg/><!-- x -->") === null);
    const t0 = Date.now();
    const slow = svgProblem("<!---->".repeat(30) + "<div/>" + "<!-- a -->".repeat(2000));
    ok("[SVG-CHECK] many comments before a wrong root: refused at once (no backtracking pattern)", slow !== null && slow.includes("does not start") && Date.now() - t0 < 200);
    ok("[SVG-CHECK] too long: refused with the cap", (svgProblem("<svg>" + " ".repeat(MAX_SVG_CHARS) + "</svg>") ?? "").includes(String(MAX_SVG_CHARS)));
    ok("[SVG-CHECK] too many elements: refused with the cap", (svgProblem("<svg>" + "<path/>".repeat(MAX_SVG_ELEMENTS) + "</svg>") ?? "").includes(String(MAX_SVG_ELEMENTS)));
    ok("[SVG-CHECK] not a string, empty", svgProblem(42) !== null && svgProblem("  ") === "is empty");
    ok("[SVG-CHECK] its size: width/height, else the viewBox, one side by the viewBox's aspect",
      json(svgSize(CHECK)) === json({ w: 24, h: 24 }) && json(svgSize(ARROW)) === json({ w: 24, h: 24 }) && json(svgSize('<svg width="48" viewBox="0 0 24 12"/>')) === json({ w: 48, h: 24 }) && svgSize("<svg/>") === null
      && json(svgSize('<!-- was <svg width="16" height="16"/> --><svg data-x="a>b" width="24" height="24"/>')) === json({ w: 24, h: 24 }));
    ok("[SVG-CHECK] the digest: same markup same digest, one character apart differs", svgDigest(CHECK) === svgDigest(CHECK) && svgDigest(CHECK) !== svgDigest(CHECK.replace("M4", "M5")));
  },
}, {
  name: "svg (tree spec): an SVG node's fields, its kind, and what is refused on it",
  async run() {
    const good = checkTree(svgNode(CHECK));
    ok("[SVG-SPEC] an SVG node inside a frame: valid, counted as one drawing, its raw colour unbound",
      good.problems.length === 0 && good.summary.svgs === 1 && good.summary.frames === 1 && good.summary.unbound === 1);
    ok("[SVG-SPEC] `svg` alone makes the node an SVG (no `type` needed)", checkTree(inFrame({ svg: CHECK })).summary.svgs === 1);
    ok("[SVG-SPEC] with `color` bound by `tokens.color`: no raw value; with a raw `color` alone: one",
      checkTree(inFrame({ svg: CHECK, color: "#112233", tokens: { color: "color/brand" } })).summary.unbound === 0 && checkTree(inFrame({ svg: CHECK, color: "#112233" })).summary.unbound === 1);
    ok("[SVG-SPEC] bad markup is refused by path", refused(svgNode('<svg onload="x"/>'), "tree.children[0].svg holds an event handler"));
    ok("[SVG-SPEC] no markup and no file: refused", refused(inFrame({ type: "SVG" }), "needs `svg`"));
    for (const [field, value] of [["children", []], ["fills", [{ type: "solid", color: "#000000" }]], ["layout", { display: "flex" }], ["radius", 4], ["clip", true], ["strokes", { colors: ["#000000"] }]] as const) {
      ok("[SVG-SPEC] `" + field + "` is not on an SVG node", refused(inFrame({ svg: CHECK, [field]: value }), "`" + field + "` is not on an SVG node"));
    }
    ok("[SVG-SPEC] text fields on it: refused", refused(inFrame({ type: "SVG", svg: CHECK, text: "x" }), "`text` is not on an SVG node"));
    ok("[SVG-SPEC] hug: refused (no auto-layout)", refused(inFrame({ svg: CHECK, widthMode: "hug" }), "`widthMode: \"hug\"` is not on an SVG node"));
    ok("[SVG-SPEC] a number token other than opacity: refused", refused(inFrame({ svg: CHECK, tokens: { width: "size/min" } }), "`tokens.width` is not on an SVG node"));
    ok("[SVG-SPEC] `color` and `svg` on a frame: only on an SVG node", refused(inFrame({ type: "FRAME", svg: CHECK }), "`svg` is only on an SVG node") && refused(inFrame({ type: "FRAME", color: "#000000" }), "`color` is only on an SVG node"));
    ok("[SVG-SPEC] `tokens.color` on a frame: not on a FRAME node", refused(inFrame({ tokens: { color: "color/brand" } }), "`tokens.color` is not on a FRAME node"));
    ok("[SVG-SPEC] a bad colour", refused(inFrame({ svg: CHECK, color: "red" }), ".color is not"));
    ok("[SVG-SPEC] the root cannot be a drawing (it goes inside a frame or a component)", refused({ type: "SVG", svg: CHECK }, "the root must be a FRAME") && refused({ type: "SVG", svg: CHECK }, "COMPONENT root"));
    ok("[SVG-SPEC] `svgFile` as a URL, or markup given as a path: refused", refused(inFrame({ svgFile: "https://x/y.svg" }), "not a URL") && refused(inFrame({ svgFile: "<svg/>" }), "is markup"));
    ok("[SVG-SPEC] a patch cannot set `svg` or `color`", checkPatch({ svg: CHECK }).problems.some((p) => p.includes("a patch cannot set it — a drawing is made whole")) && checkPatch({ color: "#000000" }).problems.some((p) => p.includes("a patch cannot set it")));
    ok("[SVG-SPEC] the read's `asset` points at an SVG node", refused(inFrame({ asset: "assets/x.svg" }), "svgFile"));
    const step = writeOpPreview({ op: "createTree", tree: { name: "Screen", children: [{ svg: CHECK }, { svg: ARROW }] } }, 0);
    ok("[SVG-SPEC] the dry run counts the drawings", step.change !== undefined && step.change.includes("2 SVG drawings") && step.change.includes("3 nodes"));
    ok("[SVG-SPEC] a stored spec keeps a digest, not the markup", json(ownSpec({ type: "SVG", svg: CHECK })) === json({ type: "SVG", svg: "digest:" + svgDigest(CHECK) }));
  },
}, {
  name: "svg (createTree): drawn by Figma's import, recoloured, scaled to its box, its handle and count in the reply",
  async run() {
    const w = await treeWorld({ kit: true });
    // The kit's brand colour is black, the colour a bound paint is made with: a fresh paint is still told from one read back
    // (fake-figma.ts assignedPaints tracks the copies paintBound handed out, not their colour).
    const r = await write(w, [{ op: "createTree", tree: { name: "Screen", children: [
      { type: "SVG", svg: CHECK, name: "Check", handle: "check", box: { w: 48, h: 48 }, x: 10, y: 20 },
      { svg: ARROW, name: "Arrow", color: "#00ff00" },
      { svg: CHECK, name: "Brand", tokens: { color: "color/brand" }, opacity: 0.5 },
    ] } }]);
    const root = w.alive().find((n) => n.id === r.applied[0]?.id);
    const [check, arrow, brand] = kids(root);
    ok("[SVG-BUILD] ok: three drawings in one frame, counted, the handle's id is the drawing's",
      r.ok === true && json(r.applied[0]?.created) === json({ frames: 1, texts: 0, svgs: 3 }) && check?.name === "Check" && r.applied[0]?.handles?.check === check?.id && kids(root).length === 3);
    ok("[SVG-BUILD] the markup's colours stay when no `color` is given, the paint opacity too",
      json(solid(kids(check)[0], "fills")) === json([{ hex: "#ff0000", opacity: 1, bound: null }]) && json(solid(kids(check)[1], "fills")) === json([{ hex: "#0000ff", opacity: 0.4, bound: null }]));
    ok("[SVG-BUILD] a box scales the drawing: 24 → 48, every layer set to scale with it, placed at x/y",
      check?.width === 48 && check?.height === 48 && kids(check).every((v) => v.width === 48 && json(v.constraints) === json({ horizontal: "SCALE", vertical: "SCALE" })) && check?.x === 10 && check?.y === 20);
    ok("[SVG-BUILD] `color` recolours every solid paint (a stroke-only icon: its stroke; no fill added)",
      json(solid(kids(arrow)[0], "strokes")) === json([{ hex: "#00ff00", opacity: 1, bound: null }]) && json(kids(arrow)[0]?.fills) === json([]) && arrow?.width === 24);
    ok("[SVG-BUILD] `tokens.color` binds every paint to the variable, keeping each paint's opacity; the node's opacity set",
      json(solid(kids(brand)[0], "fills").map((p) => p.bound)) === json(["VariableID:30:1"]) && json(solid(kids(brand)[1], "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.4]]) && brand?.opacity === 0.5);
    ok("[SVG-BUILD] the reply counts the raw colours (two drawings without a variable)", r.applied[0]?.unbound === 2);
    // Any bound solid paint keeps its own opacity (Figma's bound copy drops it: put back), in a spec and in a patch.
    const f = await write(w, [{ op: "createTree", tree: { name: "Tinted", fills: [{ type: "solid", color: "#000000", opacity: 0.4, tokens: { color: "color/brand" } }] } }]);
    const tinted = w.alive().find((n) => n.id === f.applied[0]?.id);
    ok("[BOUND-OPACITY] a spec's bound fill keeps its opacity", json(solid(tinted, "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.4]]));
    const pt = await write(w, [{ op: "patch", nodeId: String(tinted?.id), set: { fills: [{ type: "solid", color: "#000000", opacity: 0.25, tokens: { color: "color/brand" } }] } }]);
    ok("[BOUND-OPACITY] a patch's bound fill keeps its opacity", pt.ok === true && json(solid(tinted, "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.25]]));
    // A text: one run over the whole text keeps its bound colour's alpha (the node's fills); a run over part of a text cannot
    // (Figma drops it on every range setter), so the check warns, in a spec and in a patch.
    const one = await write(w, [{ op: "createTree", tree: { name: "Run", children: [{ runs: [{ text: "Whole", font: { color: "#00000066" }, tokens: { fills: "color/brand" } }] }] } }]);
    const oneText = kids(w.alive().find((n) => n.id === one.applied[0]?.id))[0];
    ok("[BOUND-OPACITY] a run over the whole text keeps its bound colour's alpha", one.ok === true && json(solid(oneText, "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.4]]));
    const partTree = { name: "Run", children: [{ runs: [{ text: "Part", font: { color: "#00000066" }, tokens: { fills: "color/brand" } }, { text: " rest" }] }] };
    ok("[BOUND-OPACITY] a run over part of a text with a bound colour's alpha: warned, not refused",
      checkTree(partTree).problems.length === 0 && checkTree(partTree).summary.warnings.some((x) => x.includes("`runs[0].font.color` \"#00000066\" bound to 'color/brand' lands at full strength")));
    ok("[BOUND-OPACITY] the same in a patch: warned", checkPatch({ runs: partTree.children[0]?.runs }).summary.warnings.some((x) => x.includes("lands at full strength")));
    ok("[BOUND-OPACITY] no warning for an opaque bound run, or an alpha with no variable",
      !checkTree({ name: "R", children: [{ runs: [{ text: "A", font: { color: "#000000" }, tokens: { fills: "color/brand" } }, { text: " b", font: { color: "#00000066" } }] }] }).summary.warnings.some((x) => x.includes("full strength")));
    // A colour variable that is not one: refused before anything runs.
    const before = w.alive().length;
    const bad = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ svg: CHECK, tokens: { color: "space/md" } }] } }]);
    ok("[SVG-BUILD] `tokens.color` naming a number variable: refused, nothing made", bad.ok === false && /space\/md/.test(String(bad.error)) && w.alive().length === before);
  },
}, {
  name: "bound paint opacity: a batch's put-back of a text keeps its bound fill's own opacity",
  async run() {
    const w = await treeWorld({ kit: true, rich: true });
    // A text in two font runs sharing one bound fill at 40%.
    const made = await write(w, [{ op: "createTree", tree: { name: "Holder", children: [{ name: "T", handle: "t", fills: [{ type: "solid", color: "#000000", opacity: 0.4, tokens: { color: "color/brand" } }],
      runs: [{ text: "Bold", font: { weight: "Bold" } }, { text: " plain" }] }] } }]);
    const tid = made.applied[0]?.handles?.t ?? "";
    const text = w.alive().find((n) => n.id === tid);
    const fill = (): unknown => json(solid(text, "fills").map((p) => [p.bound, p.opacity]));
    ok("[BOUND-PUTBACK] the text's bound fill is at 40% across its runs", made.ok === true && fill() === json([["VariableID:30:1", 0.4]]));
    // A batch that changes its text and fill and then fails: the text is put back, its fill's 40% too.
    w.trap.add("opacity");
    const failed = await write(w, [{ op: "patch", nodeId: tid, set: { text: "Changed words", fills: [{ type: "solid", color: "#ff0000" }] } }, { op: "patch", nodeId: String(made.applied[0]?.id), set: { opacity: 0.5 } }]);
    w.trap.delete("opacity");
    ok("[BOUND-PUTBACK] the batch failed and put the text back, its bound fill still at 40%", failed.ok === false && text?.characters === "Bold plain" && fill() === json([["VariableID:30:1", 0.4]]));
  },
}, {
  name: "svg (all or nothing): Figma refusing the markup takes the whole batch back",
  async run() {
    const w = await treeWorld();
    const before = w.alive().length;
    w.trap.add("createNodeFromSvg");
    const r = await write(w, [
      { op: "createTree", tree: { name: "First", children: [{ text: "Hi" }] } },
      { op: "createTree", tree: { name: "Second", children: [{ svg: CHECK, name: "Icon" }] } },
    ]);
    ok("[SVG-ATOMIC] the import throws: the batch fails at that op, saying so, and nothing it made stays",
      r.ok === false && r.failedAt === 1 && String(r.error).includes("Figma could not draw the SVG 'Icon'") && w.alive().length === before);
    w.trap.delete("createNodeFromSvg");
    // Its layers are the build's: a failure after the drawing was made takes them too.
    w.trap.add("opacity");
    const r2 = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ svg: CHECK, opacity: 0.5 }] } }]);
    ok("[SVG-ATOMIC] a failure after the drawing was made: it and its vectors are gone", r2.ok === false && w.alive().length === before);
    w.trap.delete("opacity");
    const r3 = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ svgFile: "icons/check.svg" }] } }]);
    ok("[SVG-ATOMIC] an `svgFile` the server did not read: refused, nothing made", r3.ok === false && String(r3.error).includes("was not read before the batch ran") && w.alive().length === before);
  },
}, {
  name: "svg (keyed re-send and components): unchanged stays, new markup redraws, a rename patches; an icon component",
  async run() {
    const w = await treeWorld();
    const spec = (svg: string, name: string) => ({ op: "createTree" as const, tree: { name: "Icons", key: "svg-key", children: [{ svg, name, handle: "icon", box: { w: 32, h: 32 } }] } });
    const r1 = await write(w, [spec(CHECK, "Check")]);
    const root = w.alive().find((n) => n.id === r1.applied[0]?.id);
    const first = kids(root)[0];
    const r2 = await write(w, [spec(CHECK, "Check")]);
    ok("[SVG-KEY] the same spec sent again: unchanged, the same drawing", r2.ok === true && kids(root)[0] === first && kids(root).length === 1 && r2.applied[0]?.unchanged === true);
    const r3 = await write(w, [spec(CHECK, "Done")]);
    ok("[SVG-KEY] only its name changed (paired by its handle): renamed in place", r3.ok === true && kids(root)[0] === first && first?.name === "Done");
    const r4 = await write(w, [spec(ARROW, "Done")]);
    const now = kids(root)[0];
    ok("[SVG-KEY] new markup: drawn anew, the old drawing and its vectors gone",
      r4.ok === true && now !== first && kids(root).length === 1 && first?.removed === true && kids(now).length === 1 && kids(now)[0]?.name === "path" && now?.width === 32);
    ok("[SVG-KEY] its vectors carry the key, so the next re-send is unchanged", (await write(w, [spec(ARROW, "Done")])).applied[0]?.unchanged === true && kids(root)[0] === now);
    // A colour alone, then a size alone: each draws it anew (a patch cannot recolour or scale a drawing).
    const tinted = (color: string, w: number) => ({ op: "createTree" as const, tree: { name: "Icons", key: "svg-key", children: [{ svg: ARROW, name: "Done", handle: "icon", color, box: { w, h: w } }] } });
    const c1 = await write(w, [tinted("#00ff00", 32)]);
    const green = kids(root)[0];
    ok("[SVG-KEY] a colour added: drawn anew, in that colour", c1.ok === true && green !== now && json(solid(kids(green)[0], "strokes").map((p) => p.hex)) === json(["#00ff00"]));
    const c2 = await write(w, [tinted("#00ff00", 64)]);
    const big = kids(root)[0];
    ok("[SVG-KEY] a size alone changed: drawn anew at that size, its layers scaled", c2.ok === true && big !== green && big?.width === 64 && kids(big)[0]?.width === 64 && green?.removed === true);
    const c3 = await write(w, [tinted("#00ff00", 64)]);
    ok("[SVG-KEY] the same again: unchanged", c3.applied[0]?.unchanged === true && kids(root)[0] === big);
    // An icon component: a COMPONENT root holding the drawing, shown by a boolean property.
    const c = await write(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Icon/Check", box: { w: 24, h: 24 }, props: { Show: { type: "BOOLEAN", default: true } },
      children: [{ svg: CHECK, name: "Glyph", propRefs: { visible: "Show" } }] } }]);
    const comp = w.alive().find((n) => n.id === c.applied[0]?.id);
    const glyph = kids(comp)[0];
    ok("[SVG-COMP] an icon component of a drawing, its visibility wired to a property",
      c.ok === true && comp?.type === "COMPONENT" && glyph?.name === "Glyph" && kids(glyph).length === 2 && typeof (glyph?.componentPropertyReferences as { visible?: string } | null)?.visible === "string");
    ok("[SVG-COMP] a drawing cannot follow a text or swap property", probs({ type: "COMPONENT", name: "X", props: { T: { type: "TEXT", default: "a" } }, children: [{ svg: CHECK, propRefs: { characters: "T" } }] }).some((p) => p.includes("follows only a boolean property")));
  },
}];

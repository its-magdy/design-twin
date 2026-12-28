// A failed batch leaves the design as it was (#527): every kind of change a write makes, each followed by an op that
// fails, with the whole file compared before and after. Laid out as Figma lays it out (fake-layout.ts), so what a change
// moves around it is put back too, whatever the layers it sits among: an auto-layout, a group, constraints, a component.
import type { WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
type Set_ = Record<string, unknown>;
type Op = { op: string } & Set_;
const isNode = (v: unknown): v is FakeNode => typeof v === "object" && v !== null;
const id = (n: FakeNode): string => String(n.id);
const NONE: readonly string[] = ["undefined", "null", "[]", "{}", "0", '{"type":"NONE"}'];
const kids = (n: FakeNode): readonly FakeNode[] => n.children ?? [];

/** Everything the file holds of `n` and below it, by layer: its fields (a sixty-fourth of a pixel is Figma's own noise), its
 *  parent and place in it, its plugin data. */
function stateOf(w: World, roots: readonly FakeNode[]): Map<string, string> {
  const out = new Map<string, string>();
  const plain = (_k: string, v: unknown): unknown => (typeof v === "symbol" ? String(v) : typeof v === "function" ? undefined : typeof v === "number" ? Math.round(v * 1e4) / 1e4 : isNode(v) && "id" in v && "children" in v ? "node " + String(v.id) : v);
  const walk = (n: FakeNode, parent: string, at: number): void => {
    const f = w.raw(n), who = String(n.name) + " " + id(n);
    out.set(who + " place", parent + "@" + at);
    for (const k of Object.keys(f)) {
      // An instance's component by its id; what a failed op set in the fake's own books is not in the file.
      if (["parent", "children", "removed", "selection", "props", "propBound", "componentPropertyDefinitions"].includes(k) || typeof f[k] === "function") continue;
      const v = k === "mainComponent" && isNode(f[k]) ? f[k].id : f[k];
      const said = JSON.stringify(v, plain) ?? "undefined";
      if (!NONE.includes(said)) out.set(who + " " + k, said); // read or not, nothing is there
    }
    const keys = typeof n.getPluginDataKeys === "function" ? (n.getPluginDataKeys as () => string[])().sort() : [];
    out.set(who + " data", JSON.stringify(keys.map((k) => [k, (n.getPluginData as (k: string) => string)(k)])));
    kids(n).forEach((c, i) => { walk(c, id(n), i); });
  };
  roots.forEach((r, i) => { walk(r, "root", i); });
  return out;
}
const diff = (a: Map<string, string>, b: Map<string, string>): string[] => [
  ...[...a].filter(([k, v]) => b.get(k) !== v).map(([k, v]) => k + ": " + v + " -> " + String(b.get(k))),
  ...[...b].filter(([k]) => !a.has(k)).map(([k, v]) => k + ": new " + v),
].slice(0, 6);

interface Scene extends World { screen: FakeNode; bad: WriteOp }
/** A screen without auto-layout (400×400), and an op that fails as it runs. */
async function scene(opts: Parameters<typeof treeWorld>[0] = {}): Promise<Scene> {
  const w = await treeWorld({ kit: true, grows: true, layout: true, ...opts });
  const screen = w.layer("FRAME", "Screen", { size: [400, 400] });
  const spare = w.layer("FRAME", "Spare", { x: 900 });
  w.trap.add("cornerRadius=13");
  await w.figma.loadFontAsync?.({ family: "Inter", style: "Regular" });
  return { ...w, screen, bad: { op: "patch", nodeId: id(spare), set: { radius: 13 } } };
}
/** The state before, the batch with the failing op last, and what is other than it was. */
async function failed(w: Scene, ops: readonly unknown[]): Promise<{ r: WriteResult; off: string[] }> {
  const before = stateOf(w, w.figma.root.children);
  const r = await w.api.applyWrites([...(ops as WriteOp[]), w.bad]);
  return { r, off: diff(before, stateOf(w, w.figma.root.children)) };
}
/** One line for many batches: which did not leave the file as it was, or failed for another reason than the op meant to. */
async function allBack(name: string, runs: ReadonlyArray<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]>): Promise<void> {
  const wrong: string[] = [];
  for (const [what, run] of runs) {
    const { r, off } = await run();
    if (off.length || r.ok || !/cannot set cornerRadius to 13/.test(r.error ?? "") || /could not/.test(r.error ?? "")) wrong.push(what + ": " + JSON.stringify([r.error?.slice(0, 260), off]));
  }
  ok(`[PUTBACK] ${name}: ${runs.length} batches, ${wrong.length} not back${wrong.length ? " — " + wrong.slice(0, 4).join("\n      ") : ""}`, wrong.length === 0);
}

const H = ["LEFT", "CENTER", "RIGHT", "JUSTIFIED"] as const, V = ["TOP", "CENTER", "BOTTOM"] as const;
const FOUR = "words that wrap onto four lines here";
const text = (w: Scene, into: FakeNode, set: Set_ = {}, name = "Title"): FakeNode => {
  const { size, auto, x, y, ...rest } = { size: [80, 20], auto: "HEIGHT", x: 20, y: 100, ...set } as Set_;
  const t = w.layer("TEXT", name, { characters: "one line", ...rest }, into);
  if (auto !== "WIDTH_AND_HEIGHT") { (t.resize as (w: unknown, h: unknown) => void)(...(size as [number, number])); t.textAutoResize = auto; }
  t.x = x; t.y = y;
  return t;
};
/** What a batch can do to a text that moves or sizes it. */
const TEXT_SETS: ReadonlyArray<readonly [string, Set_]> = [
  ["words", { text: FOUR }], ["words and box", { text: FOUR, box: { w: 80, h: 80 } }], ["narrower box", { box: { w: 40 } }], ["words and narrower box", { text: FOUR, box: { w: 40, h: 160 } }],
  ["sizes to content", { autoResize: "width_and_height" }], ["fixed width", { text: FOUR, autoResize: "height" }], ["fixed", { autoResize: "none", text: FOUR }], ["cut off", { autoResize: "truncate", text: FOUR }],
  ["text style", { styles: { text: "Heading/H1" } }], ["words and style", { text: FOUR, styles: { text: "Heading/H1" } }], ["runs", { runs: [{ text: "four words are " }, { text: "bold", font: { weight: "Bold", size: 40 } }] }],
  ["hidden", { hidden: true }], ["name and words", { name: "Other", text: "x" }],
];

export const cases: Case[] = [{
  name: "a text is back at its place and size, whatever its alignment, its resizing and where it is",
  async run() {
    const places: ReadonlyArray<readonly [string, (w: Scene) => FakeNode, Set_]> = [
      ["in a frame", (w) => w.screen, {}],
      ["absolute in an auto-layout", (w) => w.layer("FRAME", "Column", { layoutMode: "VERTICAL", size: [300, 300] }, w.screen, [w.layer("FRAME", "Row", { size: [50, 50] })]), { layoutPositioning: "ABSOLUTE" }],
      ["in an auto-layout that hugs", (w) => w.layer("FRAME", "Column", { layoutMode: "VERTICAL", counterAxisAlignItems: "CENTER", itemSpacing: 8 }, w.screen, [w.layer("FRAME", "Row", { size: [150, 50] })]), {}],
      ["in a group", (w) => w.layer("GROUP", "Group", {}, w.screen, [w.layer("FRAME", "Dot", { size: [10, 10], x: 200, y: 90 })]), {}],
      ["in a group in an auto-layout", (w) => { const g = w.layer("GROUP", "Group", {}, null, [w.layer("FRAME", "Dot", { size: [10, 10], x: 200, y: 90 })]); w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL", size: [380, 200], primaryAxisAlignItems: "CENTER", counterAxisAlignItems: "CENTER" }, w.screen, [g]); return g; }, {}],
    ];
    for (const [where, into, more] of places) {
      const runs: Array<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]> = [];
      for (const auto of ["HEIGHT", "WIDTH_AND_HEIGHT", "NONE", "TRUNCATE"]) for (const h of H) for (const v of V) {
        if (h === "JUSTIFIED" && v !== "CENTER") continue; // left-aligned as a box: one of its kind is enough
        if ((auto === "NONE" || auto === "TRUNCATE") && h !== "CENTER") continue; // a fixed box follows no words
        // One file for every batch, as each leaves it as it was; made again after one that does not.
        let at: { w: Scene; t: FakeNode } | null = null;
        for (const [what, set] of TEXT_SETS) runs.push([`${auto} ${h} ${v}, ${what}`, async () => {
          if (!at) { const w = await scene(); at = { w, t: text(w, into(w), { ...more, auto, textAlignHorizontal: h, textAlignVertical: v }) }; }
          const out = await failed(at.w, [{ op: "patch", nodeId: id(at.t), set }]);
          if (out.off.length) at = null;
          return out;
        }]);
      }
      await allBack(`a text ${where}`, runs);
    }
  },
}, {
  name: "several ops on one text, setText, a keyed re-send, and a text turned",
  async run() {
    const low = { textAlignVertical: "BOTTOM", textAlignHorizontal: "CENTER" };
    const keyed = (text_: string, more: Set_ = {}, font: Set_ = {}) => ({ op: "createTree", tree: { key: "k", name: "Card", box: { w: 300, h: 300 }, children: [{ name: "T", text: text_, x: 20, y: 100, box: { w: 80, h: 20 }, autoResize: "height", font: { valign: "bottom", align: "center", size: 12, ...font }, ...more }] } });
    const resend = (next: unknown, hand?: (t: FakeNode) => void) => async () => {
      const w = await scene();
      const r = await w.api.applyWrites([keyed("one line")]);
      const t = must(w.alive().find((n) => n.name === "T"), "the keyed text " + String(r.error));
      if (hand) hand(t);
      const out = await failed(w, [next]);
      // The next send still finds the text where its spec, or the designer, has it.
      if (!hand) {
        w.trap.clear();
        const again = await w.api.applyWrites([keyed(FOUR)]);
        if (!again.ok || t.x !== 20 || t.y !== 100) out.off.push(`the next send left it at ${String(t.x)}, ${String(t.y)} (${String(again.error)})`);
      }
      return out;
    };
    await allBack("texts changed other ways", [
      ["setText", async () => { const w = await scene(); return failed(w, [{ op: "setText", nodeId: id(text(w, w.screen, { textAlignVertical: "CENTER", size: [80, 21] })), text: FOUR }]); }],
      ["three ops in turn", async () => { const w = await scene(); const n = id(text(w, w.screen, low)); return failed(w, [{ op: "setText", nodeId: n, text: FOUR }, { op: "patch", nodeId: n, set: { box: { w: 40, h: 100 } } }, { op: "patch", nodeId: n, set: { autoResize: "width_and_height", text: "ab" } }]); }],
      ["a re-send with other words", resend(keyed(FOUR))], ["…and their box", resend(keyed(FOUR, { box: { w: 80, h: 80 } }))], ["…a narrower box", resend(keyed(FOUR, { box: { w: 40, h: 160 } }))],
      ["…sized to its content", resend(keyed("one line", { autoResize: "width_and_height" }))], ["…another alignment and size", resend(keyed("one line", {}, { valign: "center", size: 30 }))],
      ["…moved and turned to another place", resend(keyed(FOUR, { x: 60, y: 10 }))],
      ["a re-send of one the designer moved", resend(keyed(FOUR, { box: { w: 80, h: 80 } }), (t) => { t.x = 33; t.y = 210; })],
    ]);
  },
}, {
  name: "what a change moves around it",
  async run() {
    const set = (n: FakeNode, s: Set_) => ({ op: "patch", nodeId: id(n), set: s });
    const pinned = (w: Scene, h: string, v: string, name = "Pinned"): FakeNode => w.layer("FRAME", name, { size: [360, 360], x: 20, y: 20, constraints: { horizontal: h, vertical: v } });
    const runs: Array<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]> = [];
    for (const c of ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"]) {
      runs.push([`a frame made small, its layer held ${c}`, async () => { const w = await scene(); const inner = w.layer("FRAME", "Inner", { size: [300, 300], x: 30, y: 30, constraints: { horizontal: c, vertical: c } }); w.layer("FRAME", "Mid", {}, null); const p = pinned(w, "STRETCH", "STRETCH"); (p.appendChild as (n: FakeNode) => void)(inner); (w.screen.appendChild as (n: FakeNode) => void)(p); return failed(w, [set(w.screen, { box: { w: 10, h: 10 } })]); }]);
      runs.push([`a group's layer held ${c}`, async () => { const w = await scene(); w.layer("GROUP", "G", {}, w.screen, [pinned(w, c, c), pinned(w, "MIN", "MIN", "Other")]); return failed(w, [set(w.screen, { box: { w: 20, h: 700 } })]); }]);
      runs.push([`an absolute layer held ${c} in a frame that hugs`, async () => {
        const w = await scene();
        const words = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "a line that is long enough to hold it" });
        const badge = w.layer("FRAME", "Badge", { size: [60, 10], x: 100, y: 2 });
        const hug = w.layer("FRAME", "Hug", { layoutMode: "HORIZONTAL" }, w.screen, [words, badge]);
        badge.layoutPositioning = "ABSOLUTE"; badge.x = 100; badge.y = 2; badge.constraints = { horizontal: c, vertical: "MIN" };
        void hug;
        return failed(w, [set(words, { text: "x" })]);
      }]);
      runs.push([`a sibling that fills, with a layer held ${c}`, async () => {
        const w = await scene();
        const words = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "ab" });
        const fill = w.layer("FRAME", "Fill", {}, null, [w.layer("FRAME", "Deep", { size: [80, 10], x: 5, constraints: { horizontal: c, vertical: "MIN" } })]);
        const row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", size: [200, 50] }, w.screen, [words, fill]);
        void row; fill.layoutSizingHorizontal = "FILL";
        return failed(w, [set(words, { text: "a line that leaves the other no room" })]);
      }]);
    }
    const row = (w: Scene, more: Set_ = {}): { row: FakeNode; a: FakeNode; b: FakeNode; abs: FakeNode } => {
      const a = w.layer("FRAME", "A", { size: [50, 40] }), b = w.layer("FRAME", "B", { size: [30, 20] }), abs = w.layer("FRAME", "Abs", { size: [10, 10] });
      const r = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 7, paddingLeft: 5, ...more }, w.screen, [a, b, abs]);
      abs.layoutPositioning = "ABSOLUTE"; abs.x = 44; abs.y = 33; b.layoutSizingVertical = "FILL";
      return { row: r, a, b, abs };
    };
    const on = (f: (w: Scene, r: ReturnType<typeof row>) => unknown[], more: Set_ = {}) => async () => { const w = await scene(); return failed(w, f(w, row(w, more))); };
    runs.push(
      ["auto-layout removed", on((_w, r) => [set(r.row, { layout: { mode: "absolute" } })])], ["…turned", on((_w, r) => [set(r.row, { layout: { flexDirection: "column", gap: 1, padding: [1, 2, 3, 4], justifyContent: "center" } })])],
      ["…added", async () => { const w = await scene(); text(w, w.screen, { textAlignVertical: "BOTTOM", auto: "WIDTH_AND_HEIGHT" }); w.layer("FRAME", "Box", { size: [70, 70], x: 200, y: 200 }, w.screen); return failed(w, [set(w.screen, { layout: { display: "flex", flexDirection: "column", alignItems: "center" } })]); }],
      ["…a child sized", on((_w, r) => [set(r.a, { box: { w: 100, h: 100 } }), set(r.b, { box: { h: 5 } })])], ["…a child fills", on((_w, r) => [set(r.a, { widthMode: "fill", heightMode: "fill" })], { size: [300, 90] })],
      ["…hugs, then does not", on((_w, r) => [set(r.row, { widthMode: "fixed", heightMode: "fixed", box: { w: 300, h: 300 } })])], ["…a child hidden", on((_w, r) => [set(r.a, { hidden: true })])],
      ["…size limits", on((_w, r) => [set(r.row, { tokens: { minWidth: "size/min" } })])],
      ["a group resized", async () => { const w = await scene(); const g = w.layer("GROUP", "G", {}, w.screen, [w.layer("FRAME", "One", { size: [33, 47], x: 11, y: 13 }), text(w, w.screen, { textAlignVertical: "CENTER" })]); return failed(w, [set(g, { box: { w: 5, h: 300 } })]); }],
      ["look only", on((_w, r) => [set(r.a, { fills: [{ type: "solid", color: "#ff0000" }], opacity: 0.5, name: "Else", effects: [], strokes: { colors: ["#000000"], weight: 4, align: "outside" }, radius: 3 }), { op: "setFill", nodeId: id(r.b), color: "#00ff00" }])],
      ["variables", on((_w, r) => [set(r.row, { tokens: { itemSpacing: "space/md", topLeftRadius: "radius/md", fills: "color/brand" } }), set(r.row, { layout: { gap: 40 } })])],
    );
    await allBack("frames, groups, constraints and auto-layout", runs);
  },
}, {
  name: "a keyed re-send of a whole card, and a swap that fails",
  async run() {
    const flex = { display: "flex", flexDirection: "column", gap: 8, padding: [4, 4, 4, 4] };
    const child = (name: string, more: Set_ = {}): Set_ => ({ name, handle: name, box: { w: 60, h: 20 }, ...more });
    const words = (more: Set_ = {}): Set_ => ({ name: "Words", handle: "Words", text: "one line", autoResize: "height", box: { w: 80, h: 20 }, font: { valign: "bottom" }, ...more });
    const card = (children: Set_[], more: Set_ = {}) => ({ op: "createTree", tree: { key: "card", name: "Card", box: { w: 300, h: 300 }, layout: flex, ...more, children } });
    const first = [child("A"), words(), child("B", { absolute: true, x: 200, y: 50 }), child("C", { widthMode: "fill" })];
    const resend = (next: Op, from: Op = card(first)) => async () => {
      const w = await scene();
      const r = await w.api.applyWrites([from]);
      const out = await failed(w, [next]);
      return r.ok ? out : { r, off: ["not built"] };
    };
    await allBack("keyed re-sends", [
      ["in the flow and out of it", resend(card([child("A", { absolute: true, x: 5, y: 5 }), words({ absolute: true, x: 9, y: 9, text: FOUR }), child("B"), child("C", { widthMode: "fill" })]))],
      ["placed in the flow otherwise", resend(card([child("A", { alignSelf: "center", grow: 1 }), words(), child("B", { absolute: true, x: 20, y: 60 }), child("C")]))],
      ["reordered, one gone, one new", resend(card([child("C", { widthMode: "fill" }), child("New", { box: { w: 200, h: 90 } }), child("A"), words({ text: FOUR })]))],
      ["no auto-layout", resend(card([child("A", { x: 1, y: 2 }), words({ x: 3, y: 90, text: FOUR })], { layout: undefined, clip: true }))],
      ["size limits and a hugging frame", resend(card(first, { heightMode: "hug", sizeLimits: { minWidth: 340, maxHeight: 90 }, strokesInLayout: true, strokes: { colors: ["#000000"], weight: 9 } }))],
      ["a set with a new variant", resend(...(() => { const set = (names: string[], h: number) => ({ op: "createTree", tree: { type: "COMPONENT_SET", name: "Chips", children: names.map((n) => ({ type: "COMPONENT", name: "Size=" + n, box: { w: 50, h }, children: [{ text: n, x: 2, y: 3, font: { align: "center" } }] })) } }); return [set(["S", "M", "L"], 30), set(["S", "M"], 20)] as const; })())],
    ]);
    const w = await scene();
    const old = w.layer("FRAME", "Badge", { size: [44, 44] }), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 4 }, w.screen, [w.layer("FRAME", "A", { size: [20, 20] }), old]);
    old.opacity = 0.13;
    const main = w.layer("COMPONENT", "Badge item", { size: [90, 90], x: 700 });
    w.trap.add("opacity=0.13");
    const before = stateOf(w, w.figma.root.children);
    const r: WriteResult = await w.api.applyWrites([{ op: "replaceWithInstance", nodeId: id(old), component: id(main) }]);
    ok(`[PUTBACK] a swap that fails leaves the layer and the row around it (${JSON.stringify([r.error, diff(before, stateOf(w, w.figma.root.children)), row.width])})`, !r.ok && /cannot set opacity/.test(r.error ?? "") && !diff(before, stateOf(w, w.figma.root.children)).length);
  },
}, {
  name: "layers moved, a group's last one, new ones and a swap",
  async run() {
    const move = (n: FakeNode, to: FakeNode, index?: number) => ({ op: "move", nodeId: id(n), parentId: id(to), ...(index !== undefined ? { index } : {}) });
    const parts = (w: Scene) => {
      const a = w.layer("FRAME", "A", { size: [50, 40] }), b = w.layer("FRAME", "B", { size: [30, 20] }), abs = w.layer("FRAME", "Abs", { size: [10, 10], constraints: { horizontal: "MAX", vertical: "MAX" } });
      const row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 7 }, w.screen, [a, b, abs]);
      abs.layoutPositioning = "ABSOLUTE"; abs.x = 44; abs.y = 33; b.layoutSizingVertical = "FILL";
      const only = text(w, w.screen, { textAlignVertical: "CENTER" }, "Only"), group = w.layer("GROUP", "Lone", { opacity: 0.5 }, w.screen, [only]);
      return { a, b, abs, row, only, group };
    };
    const on = (f: (w: Scene, p: ReturnType<typeof parts>) => unknown[]) => async () => { const w = await scene(); return failed(w, f(w, parts(w))); };
    await allBack("moves and new layers", [
      ["out of an auto-layout", on((w, p) => [move(p.b, w.screen)])], ["an absolute one out", on((w, p) => [move(p.abs, w.screen, 0)])], ["into an auto-layout, then sized", on((_w, p) => [move(p.group, p.row, 0), { op: "patch", nodeId: id(p.a), set: { box: { w: 3 } } }])],
      ["reordered", on((_w, p) => [move(p.a, p.row, 2)])], ["to another page", on((w, p) => [move(p.a, w.pages.screens)])],
      ["the last of a group", on((w, p) => [move(p.only, w.screen)])], ["…into the row", on((_w, p) => [move(p.only, p.row), { op: "setText", nodeId: id(p.only), text: FOUR }])],
      ["new layers", on((_w, p) => [{ op: "createFrame", parentId: id(p.row), name: "New", width: 90, height: 90 }, { op: "createText", parentId: id(p.group), text: "new words" }])],
      ["a new tree, and one updated", on(() => [{ op: "createTree", tree: { name: "New", children: [{ text: "x" }] } }])],
      ["prototype links", on((w, p) => [{ op: "setReactions", nodeId: id(p.a), reactions: [{ trigger: "on_click", actions: [{ type: "back" }] }] }, { op: "setFlowStart", nodeId: id(w.screen), name: "Start" }])],
    ]);
    // …and in a batch that lands, the group goes with its last layer, as it does by hand.
    const w = await scene(), p = parts(w);
    const r = await w.api.applyWrites([move(p.only, w.screen)]);
    ok(`[PUTBACK] a batch that lands leaves no stand-in: the group went with its last layer (${JSON.stringify([r.error, kids(w.screen).map((n) => n.name)])})`,
      r.ok && p.group.removed === true && !w.alive().some((n) => /Held open/.test(String(n.name))) && p.only.parent === w.screen);
  },
}, {
  name: "what follows a variable, a text style, a mode or a component",
  async run() {
    const middle = (w: Scene, into: FakeNode = w.screen): FakeNode => { const t = text(w, into, { textAlignVertical: "CENTER", textAlignHorizontal: "RIGHT", size: [81, 20] }); t.y = 101; return t; };
    /** A number variable the text's size follows, as Figma has a bound text follow it. */
    const bound = (w: Scene, texts: readonly FakeNode[]): string => {
      const gap = must(w.scene.variables["VariableID:30:2"], "space/md");
      const v = { ...gap, id: "VariableID:77:1", name: "type/size", key: "type-size", valuesByMode: { "30:0": 12 } as Record<string, unknown>,
        setValueForMode(m: string, x: unknown) { v.valuesByMode = { ...v.valuesByMode, [m]: x }; for (const t of texts) t.fontSize = x; } };
      w.scene.variables[v.id] = v;
      w.scene.collections["VariableCollectionId:30:1"] = { id: "VariableCollectionId:30:1", name: "Sizes", modes: [{ modeId: "30:0", name: "Base" }], defaultModeId: "30:0" };
      for (const t of texts) w.raw(t).boundVariables = { fontSize: [{ type: "VARIABLE_ALIAS", id: v.id }] };
      return v.id;
    };
    const styled = (w: Scene, texts: readonly FakeNode[]): string => {
      const st = must(w.figma.createTextStyle, "createTextStyle")();
      let size: unknown = 12;
      st.name = "Type/Odd";
      Object.defineProperty(st, "fontSize", { enumerable: true, configurable: true, get: () => size, set: (v: unknown) => { size = v; for (const t of texts) t.fontSize = v; } });
      st.getStyleConsumersAsync = async () => texts.map((node) => ({ node, fields: ["textStyleId"] }));
      for (const t of texts) w.raw(t).textStyleId = st.id;
      return String(st.id);
    };
    const component = (w: Scene): { main: FakeNode; words: FakeNode; inst: FakeNode } => {
      const words = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", textAlignHorizontal: "CENTER" }, "Label");
      const main = w.layer("COMPONENT", "Chip item", { layoutMode: "HORIZONTAL", x: 700 }, w.pages.current, [words]);
      const inst = (main.createInstance as () => FakeNode)();
      return { main, words, inst };
    };
    await allBack("source edits and modes", [
      ["a variable the text's size follows", async () => { const w = await scene(); const t = middle(w); return failed(w, [{ op: "setVariable", variable: bound(w, [t]), value: 25 }]); }],
      ["…set twice, the text changed between", async () => { const w = await scene(); const t = middle(w), v = bound(w, [t]); return failed(w, [{ op: "setVariable", variable: v, value: 25 }, { op: "setText", nodeId: id(t), text: FOUR }, { op: "setVariable", variable: v, value: 14 }]); }],
      ["a text style", async () => { const w = await scene(); const t = middle(w), st = styled(w, [t]); const out = await failed(w, [{ op: "setStyle", style: st, set: { size: 25 } }]); (w.scene.styles[st] as FakeNode & { remove(): void }).remove(); return out; }],
      ["a create table that updates the variable", async () => { const w = await scene(); const t = middle(w); bound(w, [t]); return failed(w, [{ op: "createVariables", collection: "Sizes", modes: ["Base"], variables: [["type/size", "number", 25], ["type/new", "number", 3]] }]); }],
      ["a mode of its frame", async () => {
        const w = await scene();
        const t = middle(w), coll = { id: "VariableCollectionId:9:9", name: "Density", modes: [{ modeId: "9:0", name: "Roomy" }, { modeId: "9:1", name: "Tight" }], defaultModeId: "9:0" };
        w.scene.collections[coll.id] = coll;
        const f = w.raw(w.screen);
        f.explicitVariableModes = {};
        f.setExplicitVariableModeForCollection = (_c: unknown, m: string) => { f.explicitVariableModes = { [coll.id]: m }; t.fontSize = 25; };
        f.clearExplicitVariableModeForCollection = () => { f.explicitVariableModes = {}; t.fontSize = 12; };
        return failed(w, [{ op: "setVariableMode", nodeId: id(w.screen), collection: "Density", mode: "Tight" }]);
      }],
      ["a main component's text", async () => { const w = await scene(); const c = component(w); return failed(w, [{ op: "patch", nodeId: id(c.words), set: { text: FOUR, styles: { text: "Heading/H1" } } }, { op: "patch", nodeId: id(c.main), set: { layout: { flexDirection: "column", gap: 3 } } }]); }],
      ["a component sent again with another default", async () => {
        const w = await scene();
        const spec = (label: string, more: Set_ = {}) => ({ op: "createTree", tree: { type: "COMPONENT", name: "Tall card", box: { w: 200, h: 400 }, props: { Label: { type: "TEXT", default: label }, ...more }, children: [{ name: "T", text: label, x: 20, y: 101, box: { w: 81, h: 20 }, autoResize: "height", font: { valign: "center" }, propRefs: { characters: "Label" } }] } });
        const first = await w.api.applyWrites([spec("one line")]);
        const out = await failed(w, [spec(FOUR, { On: { type: "BOOLEAN", default: true } })]);
        return first.ok ? out : { r: first, off: ["not built"] };
      }],
    ]);
  },
}, {
  name: "a text's own details: the variable of its words, its name, a visibility a variable decides, its proportions, a grid",
  async run() {
    const alias = (v: string) => ({ type: "VARIABLE_ALIAS", id: v });
    const w = await scene();
    const t = text(w, w.screen);
    w.raw(t).boundVariables = { characters: alias("VariableID:30:4"), visible: alias("VariableID:30:5") };
    // A raw value unbinds what a variable decided, as Figma's does.
    const unbinds = (n: FakeNode, k: string): void => { let v = n[k]; const f = w.raw(n); Object.defineProperty(f, k, { enumerable: true, configurable: true, get: () => v, set: (x: unknown) => { v = x; const b = { ...(f.boundVariables as Record<string, unknown>) }; delete b[k]; f.boundVariables = b; } }); };
    unbinds(t, "characters"); unbinds(t, "visible");
    const named = w.layer("TEXT", "Follows", {}, w.screen);
    named.characters = "Follows"; w.raw(named).autoRename = true;
    const locked = w.layer("FRAME", "Locked", { size: [120, 60] }, w.screen);
    Object.assign(w.raw(locked), { targetAspectRatio: { x: 120, y: 60 }, lockAspectRatio() { w.raw(locked).targetAspectRatio = { x: locked.width, y: locked.height }; }, unlockAspectRatio() { w.raw(locked).targetAspectRatio = null; } });
    const { r, off } = await failed(w, [{ op: "patch", nodeId: id(t), set: { text: "other", hidden: true } }, { op: "patch", nodeId: id(named), set: { name: "Mine", text: "new words" } }, { op: "patch", nodeId: id(locked), set: { box: { w: 10 } } }]);
    ok(`[PUTBACK] the variables of a text's words and visibility, a name that follows its words, locked proportions: all as they were (${JSON.stringify([r.error, off])})`, !r.ok && !off.length);
    named.characters = "Again";
    ok("[PUTBACK] …and the text's name still follows its words", named.name === "Again");

    // Proportions other than the size's cannot be set by a plugin: said, never passed over.
    w.raw(locked).targetAspectRatio = { x: 3, y: 1 };
    const ratio = await failed(w, [{ op: "patch", nodeId: id(locked), set: { box: { w: 10 } } }]);
    ok(`[PUTBACK] proportions a plugin cannot set again are said, with the op that failed (${ratio.r.error})`, /^in Figma: cannot set cornerRadius to 13; 'Locked' \([^)]*\) is not quite as it was: it is locked to the proportions of its size, not to the ones it had \(3:1\), which a plugin cannot set$/.test(ratio.r.error ?? ""));

    // A grid turned into a row loses its tracks and cells, as Figma drops them.
    const cells = [w.layer("FRAME", "C1", { size: [10, 10] }), w.layer("FRAME", "C2", { size: [10, 10] })];
    const grid = w.layer("FRAME", "Grid", { size: [200, 100] }, w.screen, cells);
    const g = w.raw(grid);
    const fresh = () => ({ gridRowCount: 1, gridColumnCount: 1, gridRowGap: 0, gridColumnGap: 0, gridAutoTracks: "NONE", gridItemsPositioning: "MANUAL", gridRowSizes: [{ type: "FLEX", value: 1 }], gridColumnSizes: [{ type: "FLEX", value: 1 }] });
    const tracks = (n: number, had: unknown): unknown[] => Array.from({ length: n }, (_x, i) => (Array.isArray(had) && had[i] ? had[i] as unknown : { type: "FLEX", value: 1 }));
    for (const [count, sizes] of [["gridRowCount", "gridRowSizes"], ["gridColumnCount", "gridColumnSizes"]] as const) { let n = 1; Object.defineProperty(g, count, { enumerable: true, configurable: true, get: () => n, set: (v: number) => { n = v; g[sizes] = tracks(v, g[sizes]); } }); }
    Object.assign(g, fresh(), { layoutMode: "GRID", dropGrid() { Object.assign(g, fresh()); for (const c of cells) Object.assign(w.raw(c), { gridRowAnchorIndex: 0, gridColumnAnchorIndex: 0, gridRowSpan: 1 }); } });
    Object.assign(grid, { gridRowCount: 2, gridColumnCount: 3, gridRowGap: 4, gridColumnGap: 6 });
    g.gridColumnSizes = [{ type: "FIXED", value: 40 }, { type: "FLEX", value: 2 }, { type: "HUG", value: 1 }];
    cells.forEach((c, i) => Object.assign(w.raw(c), { gridRowAnchorIndex: i, gridColumnAnchorIndex: 2 - i, gridRowSpan: 1, gridColumnSpan: 1, gridChildHorizontalAlign: "CENTER", gridChildVerticalAlign: "AUTO",
      setGridChildPosition(row: number, column: number) { if (cells.some((o) => o !== c && o.gridRowAnchorIndex === row && o.gridColumnAnchorIndex === column)) throw new Error("in Figma: the cell is taken"); Object.assign(w.raw(c), { gridRowAnchorIndex: row, gridColumnAnchorIndex: column }); } }));
    const back = await failed(w, [{ op: "patch", nodeId: id(grid), set: { layout: { display: "flex", gap: 9 } } }]);
    ok(`[PUTBACK] a grid turned into a row is the grid it was: its tracks, gaps and cells (${JSON.stringify([back.r.error, back.off])})`, !back.off.length && back.r.error === "in Figma: cannot set cornerRadius to 13");
  },
}, {
  name: "what Figma cannot put back on a text's parts is said",
  async run() {
    const w = await scene({ rich: true });
    const t = text(w, w.screen, { characters: "abcd" });
    const f = w.raw(t), segments = f.getStyledTextSegments as (x: readonly string[]) => Array<Record<string, unknown>>;
    f.openTypeFeatures = {};
    f.getStyledTextSegments = (x: readonly string[]) => (x.length === 1 && x[0] === "openTypeFeatures" ? (t.characters === "abcd" && !f.lost ? [{ start: 0, end: 2, openTypeFeatures: { TNUM: true } }, { start: 2, end: 4, openTypeFeatures: {} }] : [{ start: 0, end: 4, openTypeFeatures: { TNUM: true } }]) : segments(x));
    const wasSet = Object.getOwnPropertyDescriptor(f, "characters");
    Object.defineProperty(f, "characters", { ...wasSet, set: (v: string) => { f.lost = true; wasSet?.set?.call(f, v); } });
    const { r } = await failed(w, [{ op: "setText", nodeId: id(t), text: "other" }]);
    ok(`[PUTBACK] OpenType features of a part, which a plugin can only read (${r.error})`, /'Title' \([^)]*\) is not quite as it was: Figma gives plugins no way to set the OpenType features parts of it had$/.test(r.error ?? "") && t.characters === "abcd");

    const two = text(w, w.screen, { characters: "abcd", x: 200 }, "Faded");
    const paint = (opacity: number, v: string) => ({ type: "SOLID", color: { r: 0, g: 0, b: 0 }, opacity, boundVariables: { color: { type: "VARIABLE_ALIAS", id: v } } });
    (two.setRangeFills as (s: number, e: number, v: unknown) => void)(0, 2, [paint(1, "VariableID:30:1")]);
    const segs = w.raw(two).getStyledTextSegments as (x: readonly string[]) => Array<Record<string, unknown>>;
    let faded = true; // one part at 40%, until the text is written to
    w.raw(two).getStyledTextSegments = (x: readonly string[]) => segs(x).map((s, i) => (faded && i === 0 && x.includes("fills") ? { ...s, fills: [paint(0.4, "VariableID:30:1")] } : s));
    const d = Object.getOwnPropertyDescriptor(w.raw(two), "characters");
    Object.defineProperty(w.raw(two), "characters", { ...d, set: (v: string) => { faded = false; d?.set?.call(w.raw(two), v); } });
    const dim = await failed(w, [{ op: "setText", nodeId: id(two), text: "other" }]);
    ok(`[PUTBACK] the opacity of a part's variable colour (${dim.r.error})`, /'Faded' \([^)]*\) is not quite as it was: Figma resets the opacity of a variable's colour on a part of a text/.test(dim.r.error ?? ""));
  },
}, {
  name: "what a designer set by hand in an instance",
  async run() {
    /** An instance of a set whose Off variant has no label: a layer it has not loses what was set on it, for good. */
    const world = async (heals: boolean) => {
      const w = await scene();
      const on = w.layer("COMPONENT", "State=On", {}), offs = w.layer("COMPONENT", "State=Off", {});
      const set = (w.figma.combineAsVariants as (l: FakeNode[], p: FakeNode) => FakeNode)([on, offs], w.pages.current);
      const inst = (on.createInstance as () => FakeNode)();
      const label = w.layer("TEXT", "Label", { characters: "By hand", x: 3, y: 4 }), f = w.raw(label);
      delete w.scene.nodes[id(label)];
      f.id = "I" + id(inst) + ";1:9"; w.scene.nodes[id(label)] = label;
      const i = w.raw(inst);
      const page = w.pages.current; page.children = kids(page).filter((c) => c !== label);
      const show = (has: boolean): void => { i.children = has ? [label] : []; f.parent = has ? inst : null; };
      show(true);
      let hand: string[] = ["characters", "opacity"];
      f.opacity = 0.5;
      Object.defineProperty(i, "overrides", { enumerable: false, configurable: true, get: () => (hand.length && kids(inst).length ? [{ id: id(label), overriddenFields: hand }] : []) });
      // A value set again by hand (or by a plugin) is an override again.
      const track = (k: string): void => { let v = f[k]; Object.defineProperty(f, k, { enumerable: true, configurable: true, get: () => v, set: (x: unknown) => { v = x; if (heals && !hand.includes(k)) hand = [...hand, k].sort(); } }); };
      track("opacity"); track("characters");
      const given = i.setProperties as (p: Record<string, unknown>) => void;
      i.setProperties = (p: Record<string, unknown>) => {
        given(p);
        if (p.State === "Off") { hand = []; show(false); }
        if (p.State === "On") { show(true); const was = heals; heals = false; f.opacity = 1; f.characters = "Label"; heals = was; }
      };
      return { w, inst, label, set };
    };
    const a = await world(true);
    const r = await failed(a.w, [{ op: "patch", nodeId: id(a.inst), set: { props: { State: "Off" } } }]);
    ok(`[PUTBACK] another variant and back: what was set by hand on its layer is set again (${JSON.stringify([r.r.error, a.label.characters, a.label.opacity])})`, r.r.error === "in Figma: cannot set cornerRadius to 13" && a.label.characters === "By hand" && a.label.opacity === 0.5);
    const b = await world(false);
    const lost = await failed(b.w, [{ op: "patch", nodeId: id(b.inst), set: { props: { State: "Off" } } }]);
    ok(`[PUTBACK] …and said when Figma does not take it (${lost.r.error})`, /what was set by hand on 'Label' in 'State=On' \([^)]*\) could not all be put back: its text, opacity$/.test(lost.r.error ?? ""));
  },
}, {
  name: "an op that fails halfway, the designer's own moves, and a put-back in trouble",
  async run() {
    const low = { textAlignVertical: "BOTTOM", textAlignHorizontal: "CENTER" };
    // The op itself fails once it has changed part of its layer.
    const half = await scene(), ht = text(half, half.screen, low);
    half.trap.add("setEffectStyleIdAsync"); half.trap.add("opacity=0.25");
    const before = stateOf(half, half.figma.root.children);
    const halfway: WriteResult = await half.api.applyWrites([{ op: "patch", nodeId: id(ht), set: { text: FOUR, box: { w: 40, h: 100 }, tokens: { opacity: "space/md" }, runs: undefined } }, { op: "patch", nodeId: id(ht), set: { box: { w: 20 }, layout: undefined, fills: [{ type: "solid", color: "#ff0000" }], text: "x", styles: { text: "Heading/H1" }, name: "N", autoResize: "none" } }, { op: "patch", nodeId: id(half.screen), set: { layout: { display: "flex" }, box: { w: 100 }, opacity: 0.25 } }]);
    ok(`[PUTBACK] an op that fails partway leaves nothing of itself or the ones before it (${JSON.stringify([halfway.error, diff(before, stateOf(half, half.figma.root.children))])})`, !halfway.ok && !diff(before, stateOf(half, half.figma.root.children)).length);
    const mid = await scene(), mt = text(mid, mid.screen, low);
    const midBefore = stateOf(mid, mid.figma.root.children);
    mid.trap.add("textAutoResize=\"NONE\"");
    const late: WriteResult = await mid.api.applyWrites([{ op: "patch", nodeId: id(mt), set: { text: FOUR, box: { w: 40 }, autoResize: "none" } }]);
    ok(`[PUTBACK] …the first op of a batch too (${JSON.stringify([late.error, diff(midBefore, stateOf(mid, mid.figma.root.children))])})`, late.error === "in Figma: cannot set textAutoResize to \"NONE\"" && !diff(midBefore, stateOf(mid, mid.figma.root.children)).length);

    // A batch that lands keeps what it did.
    const good = await scene(), gt = text(good, good.screen, low);
    const done: WriteResult = await good.api.applyWrites([{ op: "patch", nodeId: id(gt), set: { text: FOUR, box: { w: 80, h: 80 } } }, { op: "patch", nodeId: id(good.screen), set: { box: { w: 100, h: 100 } } }]);
    ok(`[PUTBACK] a batch that lands is left as it is (${JSON.stringify([done.error, gt.characters, gt.height, good.screen.width])})`, done.ok && gt.characters === FOUR && gt.height === 80 && gt.width === 80 && good.screen.width === 100);

    // Dragged while the batch waits for a text style: theirs, kept and said; the rest goes back.
    const drag = await scene(), dt = text(drag, drag.screen, low), side = drag.layer("FRAME", "Side", { size: [50, 50], x: 300, y: 10, constraints: { horizontal: "MAX", vertical: "MIN" } }, drag.screen);
    let n = 0;
    drag.hooks.onStyle = async () => { if (n++ === 0) dt.x = 250; };
    const dragged: WriteResult = await drag.api.applyWrites([{ op: "patch", nodeId: id(dt), set: { text: FOUR, box: { w: 80, h: 80 } } }, { op: "patch", nodeId: id(dt), set: { styles: { text: "Heading/H1" } } }, { op: "patch", nodeId: id(drag.screen), set: { box: { w: 200 } } }, drag.bad]);
    ok(`[PUTBACK] a text dragged while the batch waits stays where they put it (${JSON.stringify([dragged.error, dt.x, dt.y, dt.width, dt.height, dt.characters, side.x])})`, !dragged.ok && dt.x === 250 && dt.y === 100 && dt.characters === "one line" && dt.width === 80 && dt.height === 20 && side.x === 300);

    // A layer the batch moved, dragged by the designer before a later op: kept there, and said.
    const late2 = await scene(), lt = text(late2, late2.screen), pinned = late2.layer("FRAME", "Pinned", { size: [50, 50], x: 300, y: 10, constraints: { horizontal: "MAX", vertical: "MIN" } }, late2.screen);
    late2.hooks.onStyle = async () => { late2.hooks.onStyle = undefined; pinned.x = 77; };
    const kept: WriteResult = await late2.api.applyWrites([{ op: "patch", nodeId: id(late2.screen), set: { box: { w: 350 } } }, { op: "patch", nodeId: id(lt), set: { styles: { text: "Heading/H1" } } }, late2.bad]);
    ok(`[PUTBACK] a layer the batch had moved, dragged since, keeps their place and is named (${JSON.stringify([kept.error, pinned.x, pinned.y, late2.screen.width])})`, /; 'Pinned' \([^)]*\) keeps its position, changed since$/.test(kept.error ?? "") && pinned.x === 77 && late2.screen.width === 400);

    // The put-back itself in trouble: the op's error first, then what stays where it should not.
    const bad = await scene(), bt = text(bad, bad.screen, low);
    bad.trap.add("x=20");
    const stuck: WriteResult = await bad.api.applyWrites([{ op: "patch", nodeId: id(bt), set: { autoResize: "width_and_height" } }, { op: "patch", nodeId: id(bt), set: { autoResize: "none" } }, { op: "setText", nodeId: id(bt), text: "ab" }, bad.bad]);
    ok(`[PUTBACK] a place Figma refuses is said after the error that failed the batch (${stuck.error})`, /^in Figma: cannot set cornerRadius to 13; the position of 'Title' \([^)]*\) could not be put back \(in Figma: cannot set x to 20\)$/.test(stuck.error ?? "") && bt.characters === "one line");
  },
}, {
  name: "a preview put back or kept, and Allow edits turned off partway",
  async run() {
    /** A screen whose main component's text (a source edit, so it waits and can be previewed) and a group's last layer the
     *  batch changes, with nobody answering its card but the case. */
    const world = async () => {
      const w = await scene({ extra: { reviewer: "real" } });
      const words = text(w, w.screen, { textAlignVertical: "BOTTOM" }, "Label");
      w.layer("COMPONENT", "Item", { size: [200, 200], x: 700 }, w.pages.current, [words]);
      const only = text(w, w.screen, {}, "Only"), group = w.layer("GROUP", "Lone", {}, w.screen, [only]);
      const ops = [{ op: "patch", nodeId: id(words), set: { text: FOUR, box: { w: 40, h: 160 } } }, { op: "patch", nodeId: id(words), set: { autoResize: "height" } }, { op: "move", nodeId: id(only), parentId: id(w.screen) }];
      const until = async (f: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 0)); };
      const seen = (state: string) => (): boolean => w.posted.some((m) => m.type === "review-state" && m.state === state);
      const press = async (action: string): Promise<void> => { const card = [...w.posted].reverse().find((m) => m.type === "review"); await w.send({ type: "review-answer", id: card?.id, action }); };
      const start = async (): Promise<{ reply: Promise<WriteResult> }> => { const reply = w.api.applyWrites(ops); await until(() => w.posted.some((m) => m.type === "review")); await press("preview"); await until(seen("previewing")); return { reply }; };
      return { w, words, only, group, press, until, start, ops };
    };
    const held = (w: Scene): FakeNode | undefined => w.alive().find((n) => /Held open/.test(String(n.name)));
    const a = await world(), before = stateOf(a.w, a.w.figma.root.children);
    const pa = await a.start();
    const shown = a.words.characters === FOUR && a.only.parent === a.w.screen && held(a.w) !== undefined;
    await a.press("reject");
    const ra = await pa.reply;
    ok(`[PUTBACK] a preview put back: the file as it was, the emptied group too (${JSON.stringify([shown, ra.error, diff(before, stateOf(a.w, a.w.figma.root.children))])})`, shown && !diff(before, stateOf(a.w, a.w.figma.root.children)).length);
    const b = await world(), pb = await b.start();
    await b.press("keep");
    const rb = await pb.reply;
    ok(`[PUTBACK] …and one kept: the group is gone with its last layer, no stand-in left (${JSON.stringify([rb.error, rb.ok])})`, rb.ok && held(b.w) === undefined && b.group.removed === true && b.words.characters === FOUR);
    const c = await world(), pc = await c.start();
    c.words.x = 5;
    await c.press("reject");
    const rc = await pc.reply;
    ok(`[PUTBACK] a layer dragged while the preview was up stays there, the rest of it goes back (${JSON.stringify([rc.error, c.words.x, c.words.y, c.words.height])})`, c.words.x === 5 && c.words.y === 100 && c.words.height === 20 && c.words.characters === "one line");

    // Turned off partway: nothing more changes, and the reply says what stays, the stand-in too.
    const d = await scene(), only = text(d, d.screen, {}, "Only");
    d.layer("GROUP", "Lone", {}, d.screen, [only]);
    d.hooks.onStyle = async () => { await d.allowEdits(false); };
    const off: WriteResult = await d.api.applyWrites([{ op: "move", nodeId: id(only), parentId: id(d.screen) }, { op: "patch", nodeId: id(only), set: { styles: { text: "Heading/H1" } } }]);
    ok(`[PUTBACK] Allow edits off partway: the group held open is said (${off.error})`, off.refused === "edits-off" && /the group 'Lone' \([^)]*\) is held open by a hidden layer 'Held open by Design Twin' \([^)]*\): delete it, and the empty group goes with it$/.test(off.error ?? ""));
  },
}];

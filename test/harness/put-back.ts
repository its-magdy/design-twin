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
export type Set_ = Record<string, unknown>;
export type Op = { op: string } & Set_;
export const isNode = (v: unknown): v is FakeNode => typeof v === "object" && v !== null;
export const id = (n: FakeNode): string => String(n.id);
const NONE: readonly string[] = ["undefined", "null", "[]", "{}", "0", '{"type":"NONE"}'];
export const kids = (n: FakeNode): readonly FakeNode[] => n.children ?? [];

/** Everything the file holds of `n` and below it, by layer: its fields (a sixty-fourth of a pixel is Figma's own noise), its
 *  parent and place in it, its plugin data. */
export function stateOf(w: World, roots: readonly FakeNode[]): Map<string, string> {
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
/** The same but for Figma's single precision, in a matrix too (stateOf leaves a 0 out). */
const alike = (a: string, b: string | undefined): boolean => {
  if (a === b || b === undefined) return a === b;
  const numbers = (s: string): number[] => s.replace(/[[\]]/g, "").split(",").map(Number), x = numbers(a), y = numbers(b);
  return x.length === y.length && x.every((v, i) => Math.abs(v - (y[i] ?? NaN)) < 0.001);
};
export const diff = (a: Map<string, string>, b: Map<string, string>): string[] => [
  ...[...a].filter(([k, v]) => !alike(v, b.get(k) ?? "0")).map(([k, v]) => k + ": " + v + " -> " + String(b.get(k))),
  ...[...b].filter(([k, v]) => !a.has(k) && !alike(v, "0")).map(([k, v]) => k + ": new " + v),
];

export interface Scene extends World { screen: FakeNode; bad: WriteOp }
/** A screen without auto-layout (400×400), and an op that fails as it runs. */
export async function scene(opts: Parameters<typeof treeWorld>[0] = {}): Promise<Scene> {
  const w = await treeWorld({ kit: true, grows: true, layout: true, ...opts });
  const screen = w.layer("FRAME", "Screen", { size: [400, 400] });
  const spare = w.layer("FRAME", "Spare", { x: 900 });
  w.trap.add("cornerRadius=13");
  await w.figma.loadFontAsync?.({ family: "Inter", style: "Regular" });
  return { ...w, screen, bad: { op: "patch", nodeId: id(spare), set: { radius: 13 } } };
}
/** The state before, the batch with the failing op last, and what is other than it was. */
export async function failed(w: Scene, ops: readonly unknown[], last: readonly WriteOp[] = [w.bad]): Promise<{ r: WriteResult; off: string[] }> {
  const before = stateOf(w, w.figma.root.children);
  const r = await w.api.applyWrites([...(ops as WriteOp[]), ...last]);
  return { r, off: diff(before, stateOf(w, w.figma.root.children)) };
}
/** One line for many batches: which did not leave the file as it was, or failed for another reason than the op meant to. */
async function allBack(name: string, runs: ReadonlyArray<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]>): Promise<void> {
  const wrong: string[] = [];
  for (const [what, run] of runs) {
    const { r, off } = await run();
    if (off.length || r.ok || !/cannot set cornerRadius to 13/.test(r.error ?? "") || /could not/.test(r.error ?? "")) wrong.push(what + ": " + JSON.stringify([r.error?.slice(0, 260), off.slice(0, 6)]));
  }
  ok(`[PUTBACK] ${name}: ${runs.length} batches, ${wrong.length} not back${wrong.length ? " — " + wrong.slice(0, process.env.PUTBACK_SHOW ? 40 : 4).join("\n      ") : ""}`, wrong.length === 0);
}

export const H = ["LEFT", "CENTER", "RIGHT", "JUSTIFIED"] as const, V = ["TOP", "CENTER", "BOTTOM"] as const;
export const FOUR = "words that wrap onto four lines here";
export const text = (w: Scene, into: FakeNode, set: Set_ = {}, name = "Title"): FakeNode => {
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
  ["font", { font: { size: 40, weight: "Bold" } }], ["hidden", { hidden: true }], ["name and words", { name: "Other", text: "x" }],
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
    // Past its other edge a layer that stretches is mirrored, on one axis or both, and Figma leaves it so.
    for (const [bw, bh] of [[10, 10], [700, 90], [10, 700]] as const) for (const where of ["", " in a group"]) runs.push([`a frame ${bw}×${bh}, its layers held STRETCH${where}`, async () => {
      const w = await scene(), held = { horizontal: "STRETCH", vertical: "STRETCH" };
      const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), k = w.layer("FRAME", "K", { size: [100, 80], x: 40, y: 30, constraints: held }), t = text(w, w.screen, { x: 200, y: 100, constraints: held });
      if (where) w.layer("GROUP", "G", {}, f, [k, t]); else for (const n of [k, t]) (f.appendChild as (n: FakeNode) => void)(n);
      return failed(w, [set(f, { box: { w: bw, h: bh } })]);
    }]);
    const row = (w: Scene, more: Set_ = {}): { row: FakeNode; a: FakeNode; b: FakeNode; abs: FakeNode } => {
      const a = w.layer("FRAME", "A", { size: [50, 40] }), b = w.layer("FRAME", "B", { size: [30, 20] }), abs = w.layer("FRAME", "Abs", { size: [10, 10] });
      const r = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 7, paddingLeft: 5, ...more }, w.screen, [a, b, abs]);
      abs.layoutPositioning = "ABSOLUTE"; abs.x = 44; abs.y = 33; b.layoutSizingVertical = "FILL";
      return { row: r, a, b, abs };
    };
    const on = (f: (w: Scene, r: ReturnType<typeof row>) => unknown[], more: Set_ = {}) => async () => { const w = await scene(); return failed(w, f(w, row(w, more))); };
    runs.push(
      ["auto-layout removed", on((_w, r) => [set(r.row, { layout: { mode: "absolute" } })])], ["…turned", on((_w, r) => [set(r.row, { layout: { flexDirection: "column", gap: 1, padding: [1, 2, 3, 4], justifyContent: "center" } })])],
      ["…added to a frame, which is sized too", async () => { const w = await scene(); w.layer("FRAME", "Box", { size: [70, 70], x: 200, y: 200 }, w.screen); return failed(w, [set(w.screen, { layout: { display: "flex", flexDirection: "column", gap: 9, reverseZ: true }, box: { w: 250, h: 70 } })]); }], ["…added", async () => { const w = await scene(); text(w, w.screen, { textAlignVertical: "BOTTOM", auto: "WIDTH_AND_HEIGHT" }); w.layer("FRAME", "Box", { size: [70, 70], x: 200, y: 200 }, w.screen); return failed(w, [set(w.screen, { layout: { display: "flex", flexDirection: "column", alignItems: "center" } })]); }],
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
      ["…and both left out again", resend(card([child("A", { x: 1, y: 2 })], { layout: undefined }), card([child("A")], { strokesInLayout: true }))],
      ["a set with a new variant", resend(...(() => { const set = (names: string[], h: number) => ({ op: "createTree", tree: { type: "COMPONENT_SET", name: "Chips", children: names.map((n) => ({ type: "COMPONENT", name: "Size=" + n, box: { w: 50, h }, children: [{ text: n, x: 2, y: 3, font: { align: "center" } }] })) } }); return [set(["S", "M", "L"], 30), set(["S", "M"], 20)] as const; })())],
    ]);
    const landed = await scene();
    await landed.api.applyWrites([card([child("A")], { strokesInLayout: true })] as WriteOp[]);
    const without: WriteResult = await landed.api.applyWrites([card([child("A", { x: 1, y: 2 })], { layout: undefined })] as WriteOp[]);
    ok(`[PUTBACK] a card sent again without its auto-layout and its strokes in the layout lands (${String(without.error)})`, without.ok && landed.alive().find((n) => n.name === "Card")?.layoutMode === "NONE");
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
      ["a layer that fills, its row given another gap, then the layer sized", async () => {
        const w = await scene(), b = w.layer("FRAME", "B", { size: [20, 20] }), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [w.layer("FRAME", "A", { size: [20, 20] }), b]);
        (row.resize as (w: number, h: number) => void)(300, 100); b.layoutAlign = "STRETCH"; b.layoutGrow = 1;
        return failed(w, [{ op: "patch", nodeId: id(row), set: { layout: { gap: 9 } } }, { op: "patch", nodeId: id(b), set: { box: { w: 40, h: 40 } } }]);
      }],
      // One that fills a row that hugs: the row is as long as it was before, and only the layer's own old size says how long.
      ...[true, false].flatMap((hugs) => (["out", "out, sized and back", "hidden", "its row's auto-layout off", "its row turned"] as const).map((how) => [`a layer that fills ${hugs ? "a row that hugs" : "a row"}, ${how}`, async () => {
        const w = await scene(), a = w.layer("FRAME", "A", { size: [20, 20] }), b = w.layer("FRAME", "B", { size: [20, 20] }), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 10 }, w.screen, [a, b]);
        const abs = w.layer("FRAME", "Abs", { size: [10, 10] }, row); abs.layoutPositioning = "ABSOLUTE"; abs.constraints = { horizontal: "MAX", vertical: "MIN" }; abs.x = 30;
        if (!hugs) (row.resize as (w: number, h: number) => void)(300, 100);
        b.layoutGrow = 1; b.layoutAlign = "STRETCH";
        const patch = (n: FakeNode, s: Set_) => ({ op: "patch", nodeId: id(n), set: s });
        return failed(w, how === "out" ? [move(b, w.screen)] : how === "out, sized and back" ? [move(b, w.screen), patch(b, { box: { w: 77, h: 7 } }), move(b, row, 0)] : how === "hidden" ? [patch(b, { hidden: true })] : [patch(row, { layout: how === "its row turned" ? { flexDirection: "column" } : { mode: "absolute" } })]);
      }] as const)),
      ["reordered", on((_w, p) => [move(p.a, p.row, 2)])], ["reordered to a place below", on((_w, p) => [move(p.abs, p.row, 0)])], ["…by one", on((_w, p) => [move(p.abs, p.row, 1)])], ["…twice", on((_w, p) => [move(p.abs, p.row, 0), move(p.a, p.row, 2)])], ["to another page", on((w, p) => [move(p.a, w.pages.screens)])],
      ["the last of a group", on((w, p) => [move(p.only, w.screen)])], ["…into the row", on((_w, p) => [move(p.only, p.row), { op: "setText", nodeId: id(p.only), text: FOUR }])],
      ["new layers", on((_w, p) => [{ op: "createFrame", parentId: id(p.row), name: "New", width: 90, height: 90 }, { op: "createText", parentId: id(p.group), text: "new words" }])],
      ["a new tree, and one updated", on(() => [{ op: "createTree", tree: { name: "New", children: [{ text: "x" }] } }])],
      ["prototype links", on((w, p) => [{ op: "setReactions", nodeId: id(p.a), reactions: [{ trigger: "on_click", actions: [{ type: "back" }] }] }, { op: "setFlowStart", nodeId: id(w.screen), name: "Start" }])],
    ]);
    // The index is the layer's place once it is there, wherever in the same parent it came from.
    const orders: string[] = [];
    for (const [from, to] of [[0, 2], [0, 1], [2, 0], [2, 1], [1, 1], [1, 2]] as const) {
      const o = await scene(), f = o.layer("FRAME", "F", {}, o.screen, ["a", "b", "c"].map((n) => o.layer("FRAME", n))), n = must(kids(f)[from], "a layer");
      const done = await o.api.applyWrites([move(n, f, to)] as WriteOp[]);
      if (!done.ok || kids(f).indexOf(n) !== to) orders.push(`${from} to ${to}: ${kids(f).map((x) => x.name).join("")} ${String(done.error)}`);
    }
    ok(`[PUTBACK] a layer moved within its parent ends at the index asked for (${orders.join("; ")})`, !orders.length);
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
    grid.visible = true; // laid out as it is now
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

    // Its frame made too small, then given another size by the designer: the layer is where its constraints have it in that
    // one, not mirrored.
    const big = await scene(), frame = big.layer("FRAME", "F", { size: [300, 200] }, big.screen), wide = big.layer("FRAME", "K", { size: [100, 80], x: 40, y: 30, constraints: { horizontal: "STRETCH", vertical: "MAX" } }, frame), words = text(big, big.screen);
    big.hooks.onStyle = async () => { big.hooks.onStyle = undefined; (frame.resize as (w: number, h: number) => void)(320, 210); };
    const sized: WriteResult = await big.api.applyWrites([{ op: "patch", nodeId: id(frame), set: { box: { w: 10, h: 10 } } }, { op: "patch", nodeId: id(words), set: { styles: { text: "Heading/H1" } } }, big.bad]);
    ok(`[PUTBACK] a frame made too small for its layer, then sized by the designer: theirs, and the layer is not left mirrored (${JSON.stringify([sized.error, frame.width, frame.height, wide.relativeTransform, wide.width, wide.height])})`,
      frame.width === 320 && /'F' \([^)]*\) keeps its width 320 and its height 210/.test(sized.error ?? "") && JSON.stringify([wide.relativeTransform, wide.width, wide.height]) === "[[[1,0,40],[0,1,40]],120,80]");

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
    const b = await world(), pb = await b.start(), steps = b.w.undo.commits;
    await b.press("keep");
    const rb = await pb.reply;
    ok(`[PUTBACK] …and one kept: the group is gone with its last layer, no stand-in left, in an undo step of its own that is said (${JSON.stringify([rb.error, rb.ok, rb.undoSteps, b.w.undo.commits - steps])})`, rb.ok && b.w.undo.commits === steps + 1 && rb.undoSteps === 2 && /one Undo \(Cmd-Z\) more/.test(rb.undoNote ?? "") && held(b.w) === undefined && b.group.removed === true && b.words.characters === FOUR);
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
}, {
  name: "the layers beside an instance that a change resizes from inside, or through its component",
  async run() {
    const set = (n: FakeNode, x: Set_) => ({ op: "patch", nodeId: id(n), set: x });
    const long = "a line that is long enough";
    let at = 0;
    /** `child` as a layer of the instance `of`: Figma's own id for it, and it cannot be moved. */
    const inside = (w: Scene, of: FakeNode, child: FakeNode): FakeNode => {
      const f = w.raw(child), home = f.parent as FakeNode;
      home.children = kids(home).filter((x) => x !== child);
      delete w.scene.nodes[id(child)];
      f.id = `I${id(of)};9:${++at}`; w.scene.nodes[id(child)] = child;
      f.parent = of; w.raw(of).children = [...kids(of), child];
      return child;
    };
    /** `inst` is as wide as `main` whenever that changes, as Figma keeps them. */
    const follows = (w: Scene, main: FakeNode, inst: FakeNode): void => {
      const f = w.raw(main); let v = f.width;
      const same = (): void => { (inst.resize as (a: unknown, b: unknown) => void)(v, inst.height); };
      Object.defineProperty(f, "width", { enumerable: true, configurable: true, get: () => v, set: (x: number) => { v = x; same(); } });
      same();
    };
    const instance = (main: FakeNode): FakeNode => (main.createInstance as () => FakeNode)();
    /** A row that hugs `inst`, a text and an absolutely placed layer held `c`. */
    const row = (w: Scene, inst: FakeNode, c: string): { side: FakeNode; abs: FakeNode } => {
      const side = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "s" }, "Side"), abs = w.layer("FRAME", "Abs", { size: [60, 10] });
      w.layer("FRAME", "Hug", { layoutMode: "HORIZONTAL" }, w.screen, [inst, side, abs]);
      abs.layoutPositioning = "ABSOLUTE"; abs.x = 100; abs.y = 2; abs.constraints = { horizontal: c, vertical: "MIN" };
      return { side, abs };
    };
    const chip = (w: Scene): { main: FakeNode; words: FakeNode } => { const words = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: long }, "Label"); return { words, main: w.layer("COMPONENT", "Chip", { layoutMode: "HORIZONTAL", x: 700 }, w.pages.current, [words]) }; };
    type Made = { w: Scene; inst: FakeNode; ops: unknown[] };
    const withText = async (): Promise<{ w: Scene; inst: FakeNode; words: FakeNode }> => {
      const w = await scene(), inst = instance(w.layer("COMPONENT", "Tag", { x: 700 }, w.pages.current));
      w.raw(inst).layoutMode = "HORIZONTAL";
      Object.assign(w.raw(inst), { layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" });
      return { w, inst, words: inside(w, inst, text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: long }, "Label")) };
    };
    const variant = (size: number, more: Set_[] = [], label = long): Set_ => ({ type: "COMPONENT", name: "Size=S", layout: { display: "flex", flexDirection: "row" }, widthMode: "hug", heightMode: "hug", children: [{ name: "T", text: label, autoResize: "width_and_height", font: { size } }, ...more] });
    const chips = (size: number, more?: Set_[], label?: string) => ({ op: "createTree", tree: { type: "COMPONENT_SET", name: "Chips", children: [variant(size, more, label), { type: "COMPONENT", name: "Size=M", box: { w: 9, h: 9 } }] } });
    const resent = (next: unknown) => async (): Promise<Made> => {
      const w = await scene();
      const r = await w.api.applyWrites([chips(20)]);
      const main = must(w.alive().find((n) => n.name === "Size=S"), "the variant " + String(r.error)), inst = instance(main);
      follows(w, main, inst);
      return { w, inst, ops: [next] };
    };
    const kinds: ReadonlyArray<readonly [string, () => Promise<Made>]> = [
      ["a text in the instance patched", async () => { const { w, inst, words } = await withText(); return { w, inst, ops: [set(words, { text: "x" })] }; }],
      ["…with setText", async () => { const { w, inst, words } = await withText(); return { w, inst, ops: [{ op: "setText", nodeId: id(words), text: "x" }] }; }],
      ["a mode of a layer in the instance", async () => {
        const { w, inst, words } = await withText(), f = w.raw(words);
        const coll = { id: "VariableCollectionId:9:9", name: "Density", modes: [{ modeId: "9:0", name: "Roomy" }, { modeId: "9:1", name: "Tight" }], defaultModeId: "9:0" };
        w.scene.collections[coll.id] = coll;
        f.explicitVariableModes = {};
        f.setExplicitVariableModeForCollection = (_c: unknown, m: string) => { f.explicitVariableModes = { [coll.id]: m }; words.fontSize = 3; };
        f.clearExplicitVariableModeForCollection = () => { f.explicitVariableModes = {}; words.fontSize = 12; };
        return { w, inst, ops: [{ op: "setVariableMode", nodeId: id(words), collection: "Density", mode: "Tight" }] };
      }],
      ["a component's text", async () => { const w = await scene(), { main, words } = chip(w), inst = instance(main); follows(w, main, inst); return { w, inst, ops: [set(words, { text: "x" })] }; }],
      ["a component whose instance is in another instance", async () => {
        const w = await scene(), { main, words } = chip(w);
        const outer = instance(w.layer("COMPONENT", "Outer", { x: 900, y: 500 }, w.pages.current));
        const nested = inside(w, outer, instance(main));
        follows(w, main, outer);
        main.getInstancesAsync = async () => [nested];
        return { w, inst: outer, ops: [set(words, { text: "x" })] };
      }],
      ["a component whose instance is in another component, by that one's instance", async () => {
        const w = await scene(), { main, words } = chip(w), inner = instance(main);
        const outer = w.layer("COMPONENT", "Outer", { layoutMode: "HORIZONTAL", x: 900, y: 500 }, w.pages.current, [inner]), inst = instance(outer);
        follows(w, main, inner); follows(w, outer, inst);
        main.getInstancesAsync = async () => [inner];
        return { w, inst, ops: [set(words, { text: "x" })] };
      }],
      ["a component set sent again with another font size", resent(chips(4))], ["…with a new layer", resent(chips(20, [{ name: "New", box: { w: 200, h: 5 } }]))], ["…with other words", resent(chips(20, [], "x"))],
    ];
    const runs: Array<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]> = [];
    for (const [what, make] of kinds) for (const c of ["MAX", "CENTER", "STRETCH", "SCALE"]) for (const before of [false, true]) runs.push([`${what}, ${c}${before ? ", after an op beside it" : ""}`, async () => {
      const { w, inst, ops } = await make();
      const { side } = row(w, inst, c);
      return failed(w, [...(before ? [set(side, { text: "side" })] : []), ...ops, set(side, { text: "again" })]);
    }]);
    await allBack("layers beside an instance", runs);

    // An instance the designer resizes in the very wait its component's size changes in: theirs, once the component is back.
    const own = await scene(), item = chip(own), copy = instance(item.main);
    follows(own, item.main, copy);
    own.hooks.onStyle = async () => { own.hooks.onStyle = undefined; own.raw(copy).height = 77; };
    const sized: WriteResult = await own.api.applyWrites([set(item.words, { styles: { text: "Heading/H1" } }), own.bad]);
    ok(`[PUTBACK] an instance resized by hand while its component changes keeps that size and is named, its other side is back (${JSON.stringify([sized.error, copy.height, copy.width === item.main.width])})`, copy.height === 77 && copy.width === item.main.width && /keeps its height, changed since$/.test(sized.error ?? ""));

    // Its frame resized first, which stretches it, and then its component: followed, or stretched, never the designer's.
    const sizedFrame = async (always: boolean, c: string, hand = false): Promise<{ r: WriteResult; off: string[] }> => {
      const w = await scene(), { main, words } = chip(w), inst = instance(main);
      (w.screen.appendChild as (n: FakeNode) => void)(inst);
      (inst.resize as (a: unknown, b: unknown) => void)(main.width, main.height); inst.x = 159; inst.y = 184; inst.constraints = { horizontal: c, vertical: c };
      const f = w.raw(main); let v = f.width as number;
      // `always`: it takes its component's size; else it keeps its own and takes on the change.
      Object.defineProperty(f, "width", { enumerable: true, configurable: true, get: () => v, set: (x: number) => { const by = x - v; v = x; if (by) (inst.resize as (a: unknown, b: unknown) => void)(always ? x : Number(inst.width) + by, inst.height); } });
      if (hand) w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; w.raw(inst).width = 66; };
      return failed(w, [set(w.screen, { box: { w: 300, h: 300 } }), set(words, { styles: { text: "Heading/H1" } })]);
    };
    await allBack("a frame resized, then the component of an instance in it", ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"].flatMap((c) => [true, false].map((a) => [`held ${c}${a ? "" : ", of its own size"}`, () => sizedFrame(a, c)] as const)));
    const byHand = await sizedFrame(false, "STRETCH", true);
    ok(`[PUTBACK] …and one sized by hand in that wait goes back, which is said, as its frame sized it too (${JSON.stringify([byHand.r.error, byHand.off])})`, !byHand.off.length && /; 'Chip' \([^)]*\) has its old width again; if that was changed by hand while the batch ran, it is undone too/.test(byHand.r.error ?? ""));

    // …and what the designer moves meanwhile is still theirs.
    const { w, inst, words } = await withText(), { side, abs } = row(w, inst, "MAX");
    w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; abs.x = 7; };
    const r: WriteResult = await w.api.applyWrites([set(words, { text: "x" }), set(side, { styles: { text: "Heading/H1" } }), w.bad]);
    ok(`[PUTBACK] a layer beside an instance, dragged while the batch waits, stays where they put it (and the row's growth then takes it) and is named (${JSON.stringify([r.error, abs.x])})`, Number(abs.x) >= 7 && Number(abs.x) < 20 && /; 'Abs' \([^)]*\) keeps its position, changed since$/.test(r.error ?? ""));
  },
}, {
  name: "a group's last layer when Figma refuses the stand-in, or the designer deletes it, and the undo steps",
  async run() {
    const held = (w: Scene): FakeNode | undefined => w.alive().find((n) => /Held open/.test(String(n.name)));
    const lone = async (kind = "GROUP") => {
      const w = await scene(), only = text(w, w.screen, {}, "Only"), group = w.layer("GROUP", "Lone", {}, w.screen, [only]);
      if (kind !== "GROUP") w.raw(group).appendChild = () => { throw new Error("in Figma: cannot take a frame"); };
      return { w, only, group, move: { op: "move", nodeId: id(only), parentId: id(w.screen) } as WriteOp };
    };
    const a = await lone("refuses");
    const done: WriteResult = await a.w.api.applyWrites([a.move]);
    ok(`[PUTBACK] a group that takes no stand-in: its last layer moves all the same, and no helper is left (${JSON.stringify([done.error, done.warnings])})`, done.ok && !done.warnings && a.only.parent === a.w.screen && held(a.w) === undefined);
    const b = await lone("refuses");
    const back: WriteResult = await b.w.api.applyWrites([b.move, b.w.bad]);
    ok(`[PUTBACK] …and in a batch that fails, what cannot come back is said, the layer still there (${back.error})`, /^in Figma: cannot set cornerRadius to 13; could not undo the move of 'Only' \([^)]*\) \(the group 'Lone' \([^)]*\) it was the last layer of is gone: Figma removes an empty group, and would not take a hidden layer to hold this one open\)$/.test(back.error ?? "") && b.only.parent === b.w.screen && held(b.w) === undefined && back.applied.length === 1);

    const c = await lone(), other = text(c.w, c.w.screen, {}, "Other");
    c.w.hooks.onStyle = async () => { c.w.hooks.onStyle = undefined; (c.only.remove as () => void)(); };
    const gone: WriteResult = await c.w.api.applyWrites([c.move, { op: "patch", nodeId: id(other), set: { styles: { text: "Heading/H1" } } }, c.w.bad]);
    ok(`[PUTBACK] the moved layer deleted by the designer, then the batch fails: no helper is left (${gone.error})`, held(c.w) === undefined && /went with that layer/.test(gone.error ?? "") && !/held open/.test(gone.error ?? ""));

    // One Figma does not let go: the batch that landed is still a batch that landed, and it is said.
    const d = await lone();
    const make = d.w.figma.createFrame as () => FakeNode;
    d.w.figma.createFrame = () => { const f = make(); d.w.raw(f).remove = () => { throw new Error("in Figma: cannot remove"); }; return f; };
    const stuck: WriteResult = await d.w.api.applyWrites([d.move]);
    ok(`[PUTBACK] a stand-in Figma does not remove is said, and the batch still landed (${JSON.stringify([stuck.ok, stuck.warnings])})`, stuck.ok && stuck.applied.length === 1 && /the group 'Lone' .* is held open by a hidden layer/.test((stuck.warnings ?? []).join()));
  },
}, {
  name: "a grid's rows, wrapped rows, and a mode of a whole page",
  async run() {
    const grid = (c: string, more: Set_) => async () => {
      const w = await scene();
      const words = text(w, w.screen, { characters: "one line", size: [80, 20] }, "Tall"), deep = w.layer("FRAME", "Deep", { size: [10, 12], y: 4, constraints: { horizontal: "MIN", vertical: c } });
      const cell = w.layer("FRAME", "Cell", { size: [50, 20] }, null, [deep]);
      const rows = w.layer("FRAME", "Rows", { size: [300, 300], ...more }, w.screen, [words, cell]);
      rows.layoutSizingHorizontal = "FIXED"; rows.layoutSizingVertical = "FIXED";
      for (const [n, i] of [[words, 0], [cell, 1]] as const) Object.assign(w.raw(n), { gridRowAnchorIndex: 0, gridColumnAnchorIndex: i });
      cell.layoutSizingVertical = "FILL";
      words.characters = FOUR; // the row is tall as the batch starts
      (deep.resize as (a: number, b: number) => void)(10, 30); // less than the row shrinks by, so it ends at its smallest on the way
      return failed(w, [{ op: "patch", nodeId: id(words), set: { text: "x" } }]);
    };
    await allBack("a cell that fills a row's height, its layers held by constraints", ["MAX", "CENTER", "STRETCH", "SCALE"].map((c) => [c, grid(c, { layoutMode: "GRID" })] as const));

    const w = await scene();
    const t = text(w, w.screen, { textAlignVertical: "CENTER", size: [81, 20] }); t.y = 101;
    const coll = { id: "VariableCollectionId:9:9", name: "Density", modes: [{ modeId: "9:0", name: "Roomy" }, { modeId: "9:1", name: "Tight" }], defaultModeId: "9:0" }, page = w.pages.current;
    w.scene.collections[coll.id] = coll;
    page.explicitVariableModes = {};
    page.setExplicitVariableModeForCollection = (_c: unknown, m: string) => { page.explicitVariableModes = { [coll.id]: m }; t.fontSize = 25; };
    page.clearExplicitVariableModeForCollection = () => { page.explicitVariableModes = {}; t.fontSize = 12; };
    await allBack("a mode of a page", [["a text in it", async () => failed(w, [{ op: "setVariableMode", nodeId: id(page), collection: "Density", mode: "Tight" }])]]);
  },
}, {
  name: "the designer's own moves while an op waits, and one walk for every variable",
  async run() {
    const pin = (w: Scene, name: string, more: Set_ = {}) => w.layer("FRAME", name, { size: [50, 50], x: 300, y: 10, constraints: { horizontal: "MAX", vertical: "MIN" }, ...more });
    /** A hugging row of a text and `n` layers pinned to its right edge. */
    const world = async (n: number) => {
      const w = await scene(), words = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "some words" }, "Words");
      const pins = Array.from({ length: n }, (_x, i) => pin(w, "Pin " + i));
      w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [words, ...pins]);
      for (const p of pins) { p.layoutPositioning = "ABSOLUTE"; p.constraints = { horizontal: "MAX", vertical: "MIN" }; }
      for (const p of pins) { p.x = 200; p.y = 5; }
      return { w, words, pins };
    };
    // While the op waits for its text style, which moves every pinned layer too: one of them dragged down, one left alone.
    for (const n of [2, 60]) {
      const { w, words, pins } = await world(n), [mine, other] = [must(pins[0], "a pin"), must(pins[1], "a pin")];
      w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; mine.x = 40; };
      const r: WriteResult = await w.api.applyWrites([{ op: "patch", nodeId: id(words), set: { styles: { text: "Heading/H1" } } }, w.bad]);
      ok(`[PUTBACK] one of ${n} layers dragged while the op that moves them waits keeps their place and is named (${JSON.stringify([r.error, mine.x, other.x])})`, Number(mine.x) !== 200 && other.x === 200 && /; 'Pin 0' \([^)]*\) keeps its position, changed since$/.test(r.error ?? ""));
    }
    // Resized by the designer: it keeps to its new edges, and nothing in it is called moved.
    const g = await scene(), gt = text(g, g.screen, {}, "Beside"), inner = pin(g, "Pinned");
    (g.screen.appendChild as (n: FakeNode) => void)(inner); inner.x = 300;
    g.hooks.onStyle = async () => { g.hooks.onStyle = undefined; (g.screen.resize as (a: number, b: number) => void)(500, 400); };
    const grown: WriteResult = await g.api.applyWrites([{ op: "patch", nodeId: id(g.screen), set: { box: { h: 390 } } }, { op: "patch", nodeId: id(gt), set: { styles: { text: "Heading/H1" } } }, g.bad]);
    ok(`[PUTBACK] a frame the designer widened keeps its width, what is pinned in it keeps to its edge (${JSON.stringify([grown.error, g.screen.width, inner.x])})`, g.screen.width === 500 && inner.x === 400 && !/Pinned/.test(grown.error ?? ""));

    // Forty ops on one row, whose bar is at its smallest for most of them.
    const many = await scene();
    const texts = Array.from({ length: 40 }, (_x, i) => text(many, many.screen, { auto: "WIDTH_AND_HEIGHT", characters: "words " + i, name: "T" }));
    const stretch = many.layer("FRAME", "Bar", { size: [60, 10] });
    many.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, many.screen, [...texts, stretch]);
    stretch.layoutPositioning = "ABSOLUTE"; stretch.constraints = { horizontal: "STRETCH", vertical: "MIN" }; stretch.x = 1; stretch.y = 1;
    const all: WriteResult = await many.api.applyWrites([...texts.map((t) => ({ op: "patch", nodeId: id(t), set: { text: "a" } })), many.bad]);
    ok(`[PUTBACK] forty ops on one row: the bar beside them is back (${JSON.stringify([all.error, stretch.width])})`, stretch.width === 60 && all.error === "in Figma: cannot set cornerRadius to 13");

    // One op on many layers reads all it moves only so many times (each of its changes would read every one): what it cannot
    // tell from the designer's own goes back, and that is said. A layer it can tell from its frame's new size is theirs still.
    const kept = async (drag: boolean) => {
      const w = await scene(), spec = (style?: string) => ({ op: "createTree", tree: { key: "bar", name: "Bar", layout: { display: "flex", flexDirection: "row" }, widthMode: "hug", heightMode: "hug", children: Array.from({ length: 30 }, (_x, i) => ({ name: "T" + i, handle: "t" + i, text: "words " + i, autoResize: "width_and_height", ...(style ? { styles: { text: style } } : {}) })) } });
      const first = await w.api.applyWrites([spec()]), bar = must(w.alive().find((n) => n.name === "Bar"), "the bar " + String(first.error));
      const wide = w.layer("FRAME", "Line", { size: [60, 10] }, bar), pinned = w.layer("FRAME", "Badge", { size: [10, 10] }, bar);
      for (const n of [wide, pinned]) n.layoutPositioning = "ABSOLUTE";
      wide.constraints = { horizontal: "STRETCH", vertical: "MIN" }; pinned.constraints = { horizontal: "MAX", vertical: "MIN" };
      Object.assign(wide, { x: 1, y: 1 }); Object.assign(pinned, { x: 50, y: 1 });
      let n = 0;
      if (drag) w.hooks.onStyle = async () => { if (++n === 25) wide.y = 90; };
      return { r: await w.api.applyWrites([spec("Heading/H1"), w.bad]), wide, pinned, first };
    };
    const calm = await kept(false);
    ok(`[PUTBACK] one op on thirty texts: the layers beside them are back, with nothing to say of them (${JSON.stringify([calm.r.error, calm.wide.width, calm.pinned.x])})`, calm.first.ok && calm.r.error === "in Figma: cannot set cornerRadius to 13" && calm.wide.width === 60 && calm.pinned.x === 50);
    const doubt = await kept(true);
    ok(`[PUTBACK] …and one dragged late in that op goes back, which is said (${JSON.stringify([doubt.r.error, doubt.wide.y])})`, doubt.wide.y === 1 && /; 'Line' \([^)]*\) has its old position again; if that was changed by hand while the batch ran, it is undone too, as it could not be told from the batch's own change$/.test(doubt.r.error ?? ""));

    // Twenty variables edited in one batch: the pages are walked once more for all of them, not once more for each.
    const v = await scene();
    const gap = must(v.scene.variables["VariableID:30:2"], "space/md");
    v.scene.collections["VariableCollectionId:30:1"] = { id: "VariableCollectionId:30:1", name: "Sizes", modes: [{ modeId: "30:0", name: "Base" }], defaultModeId: "30:0" };
    const edits = Array.from({ length: 20 }, (_x, i) => {
      const one = { ...gap, id: "VariableID:77:" + i, name: "size/" + i, key: "size-" + i, valuesByMode: { "30:0": 12 } as Record<string, unknown>, setValueForMode(m: string, x: unknown) { one.valuesByMode = { ...one.valuesByMode, [m]: x }; } };
      v.scene.variables[one.id] = one;
      return { op: "setVariable", variable: one.id, value: 20 };
    });
    let walks = 0;
    const find = v.pages.current.findAll as (f: unknown) => unknown;
    v.pages.current.findAll = (f: unknown) => { walks++; return find(f); };
    const landed: WriteResult = await v.api.applyWrites(edits);
    ok(`[PUTBACK] twenty variables edited in one batch: ${walks} walks of a page (${JSON.stringify([landed.ok, landed.error])})`, landed.ok && walks <= 2);
  },
}, {
  name: "an op that changes where another op's layer is",
  async run() {
    const set = (n: FakeNode, x: Set_) => ({ op: "patch", nodeId: id(n), set: x });
    await allBack("changed by one op, moved by a later one", [
      ["auto-layout added to a frame, then a layer in it", async () => { const w = await scene(), t = text(w, w.screen, { x: 65, y: 58 }); return failed(w, [set(w.screen, { layout: { display: "flex", gap: 9 } }), set(t, { box: { w: 30 } })]); }],
      ["…and one in a group in it", async () => { const w = await scene(), t = text(w, w.screen, { x: 65, y: 58 }); w.layer("GROUP", "G", {}, w.screen, [w.layer("FRAME", "Dot", { size: [10, 10], x: 200, y: 90 }), t]); return failed(w, [set(w.screen, { layout: { display: "flex", gap: 9 } }), set(t, { text: FOUR })]); }],
      ["a text in a group beside another layer, twice", async () => {
        const w = await scene(), t = text(w, w.screen, { textAlignVertical: "CENTER" }), dot = w.layer("FRAME", "Dot", { size: [10, 10], x: 60, y: 150 }), out = w.layer("FRAME", "Out", { size: [10, 10], x: 30, y: 120 });
        const inner = w.layer("GROUP", "In", {}, null, [t, dot]), group = w.layer("GROUP", "G", {}, null, [out, inner]);
        w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen, [group]);
        return failed(w, [set(t, { styles: { text: "Heading/H1" } }), set(t, { styles: { text: "Heading/H1" }, text: FOUR })]);
      }],
      ["a frame with a group in it given auto-layout, a layer of the group and then the frame changed", async () => {
        const w = await scene(), t = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", textAlignVertical: "CENTER", y: 220 }); t.constraints = { horizontal: "MIN", vertical: "MAX" };
        w.layer("GROUP", "G", {}, w.screen, [w.layer("FRAME", "Dot", { size: [10, 10], x: 12, y: 74 }), t]);
        return failed(w, [set(w.screen, { layout: { display: "flex", gap: 9 } }), set(t, { styles: { text: "Heading/H1" } }), set(w.screen, { box: { w: 239, h: 16 } })]);
      }],
      // The frame is too small for the layer on the way, so the layer is not what its own op left when that op is undone.
      ["a layer sized, then its frame made too small for it", async () => { const w = await scene(); const n = w.layer("FRAME", "Tall", { size: [100, 185], x: 10, y: 10, constraints: { horizontal: "MIN", vertical: "STRETCH" } }, w.screen); return failed(w, [set(n, { box: { h: 75 } }), set(w.screen, { box: { h: 181 } }), set(w.screen, { layout: { display: "flex", gap: 9 } })]); }],
    ]);
  },
}, {
  name: "a text's resizing changed where only its own put-back can size it, and a layer moved into a frame that is then laid out",
  async run() {
    const set = (n: FakeNode, x: Set_) => ({ op: "patch", nodeId: id(n), set: x });
    const runs: Array<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]> = [];
    for (const auto of ["NONE", "TRUNCATE", "HEIGHT"]) for (const to of ["width_and_height", "height", "none"]) {
      runs.push([`in an instance, ${auto} to ${to}`, async () => {
        const w = await scene(), inst = (w.layer("COMPONENT", "Tag", { x: 700 }, w.pages.current).createInstance as () => FakeNode)(), t = text(w, w.screen, { auto, size: [116, 43] }, "Label"), f = w.raw(t);
        w.screen.children = kids(w.screen).filter((x) => x !== t);
        delete w.scene.nodes[id(t)];
        f.id = `I${id(inst)};9:1`; w.scene.nodes[id(t)] = t; f.parent = inst; w.raw(inst).children = [t];
        return failed(w, [set(t, { autoResize: to })]);
      }]);
      for (const c of ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"]) runs.push([`in a button that hugs, held ${c}, ${auto} to ${to}`, async () => {
        const w = await scene(), t = text(w, w.screen, { auto, size: [112, 43], constraints: { horizontal: c, vertical: c } }, "Label");
        w.layer("FRAME", "Button", { layoutMode: "HORIZONTAL" }, w.screen, [t]);
        t.visible = true; // laid out
        return failed(w, [set(t, { autoResize: to })]);
      }]);
    }
    await allBack("a text given another resizing", runs);
    // The same for the layer of a group in a frame that hugs: the frame is the size it is because of it.
    await allBack("a new layer in a frame that hugs a group, its auto-layout removed and added again", ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"].map((c) => [`the group's layer held ${c}`, async () => {
      const w = await scene(), only = w.layer("FRAME", "Only", { size: [25, 51], constraints: { horizontal: c, vertical: c } }), hug = w.layer("FRAME", "Hug", { layoutMode: "VERTICAL" }, w.screen, [w.layer("GROUP", "G", {}, null, [only])]);
      return failed(w, [{ op: "createFrame", parentId: id(hug), name: "New", width: 41, height: 51 }, set(hug, { layout: { mode: "absolute" } }), set(hug, { layout: { display: "flex", flexDirection: "row", gap: 8 } })]);
    }] as const));
    // A text in an instance that its instance then stretches: its new width is no one's edit.
    await allBack("a text of an instance changed, then the frame the instance stretches in", [["held STRETCH in both", async () => {
      const w = await scene(), inst = (w.layer("COMPONENT", "Tag", { x: 700 }, w.pages.current).createInstance as () => FakeNode)(), t = text(w, w.screen, { auto: "NONE", size: [90, 43] }, "Label"), f = w.raw(t);
      (w.screen.appendChild as (n: FakeNode) => void)(inst); inst.constraints = { horizontal: "STRETCH", vertical: "MIN" };
      w.screen.children = kids(w.screen).filter((x) => x !== t);
      delete w.scene.nodes[id(t)];
      f.id = `I${id(inst)};9:1`; w.scene.nodes[id(t)] = t; f.parent = inst; w.raw(inst).children = [t]; t.constraints = { horizontal: "STRETCH", vertical: "MIN" };
      return failed(w, [set(t, { text: "other" }), set(w.screen, { box: { w: 450 } })]);
    }]]);

    const moved = async (c: string) => {
      const w = await scene(), box = w.layer("FRAME", "Box", { size: [50, 40], x: 173, y: 131, constraints: { horizontal: c, vertical: "MIN" } }, w.layer("FRAME", "From", { size: [300, 300] }, w.screen)), other = text(w, w.screen, {}, "Beside");
      return { w, box, other, ops: [{ op: "move", nodeId: id(box), parentId: id(w.screen) }, set(w.screen, { box: { w: 217 } })], flex: set(w.screen, { layout: { display: "flex", gap: 3 } }) };
    };
    await allBack("a layer moved into a frame, the frame sized and given auto-layout", ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"].map((c) => [c, async () => { const m = await moved(c); return failed(m.w, [...m.ops, m.flex]); }] as const));
    // The designer drags it in between: theirs, though the auto-layout then placed it.
    const { w, box, other, ops, flex } = await moved("MAX");
    w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; box.x = 33; };
    const r: WriteResult = await w.api.applyWrites([...ops, set(other, { styles: { text: "Heading/H1" } }), flex, w.bad] as WriteOp[]);
    ok(`[PUTBACK] …and dragged by the designer in between, it is not put back to its old place, and named (${JSON.stringify([r.error, box.x])})`, box.x !== 173 && /'Box' \([^)]*\) keeps its position, changed since/.test(r.error ?? ""));
  },
}, {
  name: "a layer Figma does not let be read",
  async run() {
    const w = await scene(), t = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "words" }), abs = w.layer("FRAME", "Abs", { size: [10, 10] });
    w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [t, abs]);
    abs.layoutPositioning = "ABSOLUTE"; abs.constraints = { horizontal: "CENTER", vertical: "MIN" };
    let on = false;
    const was = w.raw(abs).layoutSizingVertical;
    Object.defineProperty(w.raw(abs), "layoutSizingVertical", { configurable: true, enumerable: true, get: () => { if (on) throw new Error("in Figma: cannot read"); return was; }, set() { /* as it is */ } });
    on = true;
    const landed: WriteResult = await w.api.applyWrites([{ op: "setText", nodeId: id(t), text: "other" }]);
    const failedNow: WriteResult = await w.api.applyWrites([{ op: "setText", nodeId: id(t), text: "x" }, w.bad]);
    ok(`[PUTBACK] a layer beside the change that cannot be read stops no write, and a batch that fails says its own error first (${JSON.stringify([landed.ok, landed.error, failedNow.error])})`, landed.ok && t.characters === "other" && /^in Figma: cannot set cornerRadius to 13; .*could not be read \(in Figma: cannot read\), so whether everything the batch moved is back in its place is not known/.test(failedNow.error ?? ""));
  },
}, {
  name: "what a designer does between two ops, or before a Put back, is part of what a layer goes back to",
  async run() {
    const patch = (n: FakeNode, set: Set_): Op => ({ op: "patch", nodeId: id(n), set });
    const size = (n: FakeNode, w: number, h: number): void => { (n.resize as (w: number, h: number) => void)(w, h); };
    /** An op that waits, and what the designer does while it does. */
    const waits = (w: Scene, edit: () => void): Op => { const t = text(w, w.screen, { x: 200, y: 300 }, "Wait"); w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; edit(); }; return patch(t, { styles: { text: "Heading/H1" } }); };
    const layer = (w: Scene, more: Set_ = {}, into: FakeNode = w.screen): FakeNode => { const { x, ...rest } = { x: 5, ...more }, k = w.layer("FRAME", "K", { size: [20, 20], y: 5, ...rest }, into); k.x = x; return k; };
    const held = (horizontal: string): Set_ => ({ constraints: { horizontal, vertical: "MIN" }, x: 40 });
    const red = { fills: [{ type: "solid", color: "#ff0000" }] }, blue = { fills: [{ type: "solid", color: "#0000ff" }] }, green = [{ type: "SOLID", color: { r: 0, g: 1, b: 0 } }];
    const into = (f: FakeNode, n: FakeNode, at?: number): void => { if (at === undefined) (f.appendChild as (n: FakeNode) => void)(n); else (f.insertChild as (i: number, n: FakeNode) => void)(at, n); };
    const other = (w: Scene): FakeNode => w.layer("FRAME", "G", { size: [300, 300] }, w.screen), wide = { size: [100, 20] };
    const row = (w: Scene, names: string): { f: FakeNode; all: FakeNode[]; order: () => string } => { const all = [...names].map((n) => w.layer("FRAME", n, { size: [20, 20] })), f = w.layer("FRAME", "F", {}, w.screen, all); return { f, all, order: () => kids(f).map((n) => n.name).join("") }; };
    const move = (n: FakeNode, to: FakeNode): Op => ({ op: "move", nodeId: id(n), parentId: id(to) }), where = (n: FakeNode): unknown => (n.parent as FakeNode).name;
    interface Then { ops: Op[]; read: () => unknown; want: unknown; /** named */ on?: FakeNode }
    const cases: ReadonlyArray<readonly [string, (w: Scene) => Then]> = [
      ["a layer they sized, then the batch did", (w) => { const k = layer(w); return { ops: [waits(w, () => { size(k, 60, 20); }), patch(k, { box: { w: 100 } })], read: () => k.width, want: 60, on: k }; }],
      ["…which the batch had sized before too", (w) => { const k = layer(w); return { ops: [patch(k, { box: { w: 30 } }), waits(w, () => { size(k, 60, 20); }), patch(k, { box: { w: 100 } })], read: () => k.width, want: 60, on: k }; }],
      ...["MAX", "CENTER"].map((h) => [`a layer held ${h} they dragged, then its frame sized`, (w: Scene) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), k = layer(w, held(h), f); return { ops: [waits(w, () => { k.x = 99; }), patch(f, { box: { w: 200 } })], read: () => [k.x, f.width], want: [99, 300], on: k }; }] as const),
      ["…with its frame sized before the drag too", (w) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), k = layer(w, held("MAX"), f); return { ops: [patch(f, { box: { w: 290 } }), waits(w, () => { k.x = 77; }), patch(f, { box: { w: 200 } })], read: () => [k.x, f.width], want: [77, 300], on: k }; }],
      ["a layer held STRETCH they sized, then its frame sized", (w) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), k = layer(w, held("STRETCH"), f); return { ops: [waits(w, () => { size(k, 60, 20); }), patch(f, { box: { w: 350 } })], read: () => [k.x, k.width, f.width], want: [40, 60, 300], on: k }; }],
      ["a layer they dragged, then moved to another frame", (w) => { const f = w.layer("FRAME", "F", { layoutMode: "HORIZONTAL" }, w.screen), k = layer(w); return { ops: [waits(w, () => { k.x = 99; }), { op: "move", nodeId: id(k), parentId: id(f) }], read: () => [k.x, k.y, k.parent === w.screen], want: [99, 5, true], on: k }; }],
      ["a fill they gave a layer between two of the batch's", (w) => { const k = layer(w); return { ops: [patch(k, red), waits(w, () => { k.fills = green; }), patch(k, blue)], read: () => (k.fills as Array<{ color: unknown }>)[0]?.color, want: { r: 0, g: 1, b: 0 }, on: k }; }],
      ["words they typed between two of the batch's", (w) => { const t = text(w, w.screen); return { ops: [patch(t, { text: "ab" }), waits(w, () => { t.characters = "typed"; }), patch(t, { text: FOUR })], read: () => [t.characters, t.x, t.y], want: ["typed", 20, 100], on: t }; }],
      ["words they typed while the very op that then sets them waited", (w) => { const t = text(w, w.screen); w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; t.characters = "typed"; }; return { ops: [patch(t, { styles: { text: "Heading/H1" }, text: "ab" }), patch(t, { opacity: 0.5 })], read: () => t.characters, want: "typed", on: t }; }],
      ["words they typed before the first op that sets them", (w) => { const t = text(w, w.screen); return { ops: [waits(w, () => { t.characters = "typed"; }), patch(t, { text: "ab" })], read: () => t.characters, want: "typed", on: t }; }],
      ["a layer held STRETCH they sized in a row that hugs it", (w) => { const k = layer(w, { constraints: { horizontal: "STRETCH", vertical: "STRETCH" } }), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [k]); return { ops: [waits(w, () => { size(k, 60, 40); }), patch(k, { box: { w: 100, h: 90 } })], read: () => [k.width, k.height, row.width, row.height], want: [60, 40, 60, 40], on: k }; }],
      ["a layer that filled its row, sized by them once the batch had fixed it", (w) => { const k = layer(w), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [k]); size(row, 300, 90); k.layoutGrow = 1; return { ops: [patch(k, { box: { w: 30 } }), waits(w, () => { size(k, 60, 20); }), patch(k, { opacity: 0.5 })], read: () => [k.width, k.layoutGrow, row.width], want: [60, 0, 300], on: k }; }],
      ["a layer they put above another, once the batch had put one more in that frame", (w) => { const [a, b, c] = ["a", "b", "c"].map((n) => w.layer("FRAME", n)) as [FakeNode, FakeNode, FakeNode], from = w.layer("FRAME", "From", {}, w.screen, [a]), to = w.layer("FRAME", "To", {}, w.screen, [b, c]); return { ops: [{ op: "move", nodeId: id(a), parentId: id(to), index: 1 }, waits(w, () => { (to.insertChild as (i: number, n: FakeNode) => void)(0, c); })], read: () => [kids(from).map((n) => n.name), kids(to).map((n) => n.name)], want: [["a"], ["c", "b"]] }; }],
      ["a component they sized, whose words the batch had changed: its instance is as large", (w) => { const t = text(w, w.screen, { auto: "NONE" }), main = w.layer("COMPONENT", "Main", { layoutMode: "HORIZONTAL", x: 700 }, w.pages.current, [t]), i = (main.createInstance as () => FakeNode)(); (w.screen.appendChild as (n: FakeNode) => void)(i); i.layoutSizingHorizontal = "FIXED"; const follow = (): void => { w.sizeAlone(i, main.width as number, i.height as number); }; follow(); return { ops: [patch(t, { box: { w: 100 } }), waits(w, () => { size(t, 60, 20); follow(); }), patch(t, { opacity: 0.5 })], read: () => [t.width, main.width, i.width], want: [60, 60, 60], on: t }; }],
      // Put in another frame, or in a group: that stays, and is named; the size the batch had given it does not.
      ["a layer the batch had sized, dragged into another frame", (w) => { const k = layer(w, wide), g = other(w); return { ops: [patch(k, { box: { w: 200 } }), waits(w, () => { into(g, k); k.x = 7; })], read: () => [where(k), k.width, k.x], want: ["G", 100, 7], on: k }; }],
      ["…and sized again there", (w) => { const k = layer(w, wide), g = other(w); return { ops: [patch(k, { box: { w: 200 } }), waits(w, () => { into(g, k); }), patch(k, { box: { w: 70 } })], read: () => [where(k), k.width], want: ["G", 100], on: k }; }],
      ["…grouped with another", (w) => { const k = layer(w, wide), d = w.layer("FRAME", "D", { size: [10, 10] }, w.screen); return { ops: [patch(k, { box: { w: 200 } }), waits(w, () => { w.layer("GROUP", "Grouped", {}, w.screen, [d, k]); })], read: () => [where(k), k.width, k.x, k.y], want: ["Grouped", 100, 5, 5], on: k }; }],
      ["…which the batch had moved too", (w) => { const k = layer(w, wide), f = w.layer("FRAME", "F", {}, w.screen), g = other(w); return { ops: [patch(k, { box: { w: 200 } }), move(k, f), waits(w, () => { into(g, k); })], read: () => [where(k), k.width], want: ["G", 100], on: k }; }],
      ["…a text", (w) => { const t = text(w, w.screen), g = other(w); return { ops: [patch(t, { box: { w: 200, h: 90 } }), waits(w, () => { into(g, t); })], read: () => [where(t), t.width, t.height, t.textAutoResize], want: ["G", 80, 20, "HEIGHT"], on: t }; }],
      ["…that the batch had filling its row", (w) => { const k = layer(w, wide), f = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [k]), g = other(w); size(f, 300, 50); return { ops: [patch(k, { widthMode: "fill" }), waits(w, () => { into(g, k); })], read: () => [where(k), k.width, k.layoutGrow], want: ["G", 100, 0], on: k }; }],
      ["…that is as wide as its frame, which the batch had made narrow", (w) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), k = layer(w, { ...wide, ...held("STRETCH") }, f), g = other(w); return { ops: [patch(f, { box: { w: 250 } }), waits(w, () => { into(g, k); })], read: () => [where(k), k.width, f.width], want: ["G", 100, 300], on: k }; }],
      ["a layer dropped in a frame the batch had sized", (w) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), k = layer(w, held("MAX")); return { ops: [patch(f, { box: { w: 200 } }), waits(w, () => { into(f, k); k.x = 30; })], read: () => [where(k), k.x, f.width], want: ["F", 30, 300] }; }],
      ["a layer dragged out of a group in a row, one of whose others the batch had moved out", (w) => { const [p, q, r3] = [0, 30, 70].map((x, i) => w.layer("FRAME", "V" + i, { size: [20, 20], x })) as [FakeNode, FakeNode, FakeNode], n = w.layer("GROUP", "Three", {}, null, [p, q, r3]); w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [n]); const g = other(w); return { ops: [move(q, g), waits(w, () => { into(g, p); }), patch(r3, { opacity: 0.5 })], read: () => [where(p), where(q), Number(r3.x) - Number(q.x)], want: ["G", "Three", 40], on: p }; }],
      // Among layers they reordered.
      ["a layer the batch brought to the front, and another then brought there by hand", (w) => { const { f, all, order } = row(w, "abc"); return { ops: [move(all[1] as FakeNode, f), waits(w, () => { into(f, all[0] as FakeNode, 3); })], read: order, want: "bca", on: f }; }],
      ["…moved out by the batch", (w) => { const { f, all, order } = row(w, "abcd"), g = other(w); return { ops: [move(all[1] as FakeNode, g), waits(w, () => { into(f, all[0] as FakeNode, 3); })], read: order, want: "bcda", on: f }; }],
      ["…and one sent to the back", (w) => { const { f, all, order } = row(w, "abcd"), g = other(w); return { ops: [move(all[1] as FakeNode, g), waits(w, () => { into(f, all[3] as FakeNode, 0); })], read: order, want: "dabc", on: f }; }],
      ["a layer sent behind the one the batch had put in its frame: that one is back all the same", (w) => { const { all, order } = row(w, "ab"), g = w.layer("FRAME", "G", {}, w.screen, [w.layer("FRAME", "n")]); return { ops: [{ ...move(all[1] as FakeNode, g), index: 0 }, waits(w, () => { into(g, kids(g)[1] as FakeNode, 0); })], read: () => [order(), kids(g).length], want: ["ab", 1], on: g }; }],
      // Texts.
      ["a text that is cut off, sized by the batch and then by them", (w) => { const t = text(w, w.screen, { auto: "TRUNCATE" }); return { ops: [patch(t, { box: { w: 100, h: 50 } }), waits(w, () => { size(t, 150, 60); })], read: () => [t.textAutoResize, t.textTruncation, t.width, t.height], want: ["TRUNCATE", "ENDING", 150, 60], on: t }; }],
      ["a text that scales with its frame, which they sized while the batch had other words in it", (w) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), t = text(w, f, { constraints: { horizontal: "MIN", vertical: "SCALE" } }); return { ops: [patch(t, { text: FOUR }), waits(w, () => { size(f, 300, 100); })], read: () => [t.characters, t.height, f.height], want: ["one line", 10, 100] }; }],
      // Not of the batch's: what follows from it is no failure.
      ["words typed in a row that hugs, of which the batch changed another layer", (w) => { const t = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "ab" }), k = layer(w), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [t, k]); return { ops: [patch(k, { box: { w: 40 } }), waits(w, () => { t.characters = "abcdef"; })], read: () => [k.width, row.width], want: [20, 56] }; }],
      ["…while the batch had the row fixed", (w) => { const t = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "ab" }), k = layer(w), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [t, k]); return { ops: [patch(row, { widthMode: "fixed", box: { w: 300 } }), waits(w, () => { t.characters = "abcdef"; }), patch(k, { opacity: 0.5 })], read: () => [k.width, row.width], want: [20, 56] }; }],
      ["a frame they sized, with a row in it that wraps otherwise in that width", (w) => { const f = w.layer("FRAME", "F", { size: [300, 200] }, w.screen), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, f, ["a", "b"].map((n) => w.layer("FRAME", n, { size: [40, 40] }))), k = kids(row)[0] as FakeNode; w.raw(row).layoutWrap = "WRAP"; size(row, 100, 40); row.layoutSizingVertical = "HUG"; row.constraints = { horizontal: "STRETCH", vertical: "MIN" }; return { ops: [patch(k, { box: { h: 50 } }), waits(w, () => { size(f, 250, 200); })], read: () => [k.height, row.width, row.height, f.width], want: [40, 50, 80, 250] }; }],
      ["a layer put in a row that hugs", (w) => { const k = layer(w), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [k]); return { ops: [patch(k, { box: { w: 40 } }), waits(w, () => { w.layer("FRAME", "Mine", { size: [30, 30] }, row); }), patch(k, { opacity: 0.5 })], read: () => [k.width, row.width], want: [20, 50] }; }],
    ];
    for (const [what, make] of cases) {
      const w = await scene(), { ops, read, want, on } = make(w);
      const r: WriteResult = await w.api.applyWrites([...ops, w.bad]), got = JSON.stringify(read()), error = r.error ?? "";
      const named = on ? error.includes(`(${id(on)}) keeps its `) : !error.includes(";");
      ok(`[PUTBACK] ${what} (${JSON.stringify([got, error])})`, got === JSON.stringify(want) && named && /^in Figma: cannot set cornerRadius to 13/.test(error) && !/could not/.test(error));
    }
    for (const more of [false, true, "dragged"]) {
      const w = await scene({ extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
      const t = text(w, w.screen, { auto: "WIDTH_AND_HEIGHT", characters: "ab" }), k = layer(w), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, w.screen, [t, k]);
      const dot = w.layer("FRAME", "Dot", { size: [5, 5] });
      w.layer("COMPONENT", "Item", { size: [50, 50], x: 700 }, w.pages.current, [dot]);
      const until = async (f: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 0)); };
      const state = (): unknown => [...w.posted].reverse().find((m) => m.type === "review-state");
      const press = async (action: string): Promise<void> => { await w.send({ type: "review-answer", id: [...w.posted].reverse().find((m) => m.type === "review")?.id, action }); };
      const seen = patch(dot, { opacity: 0.5 }), sized = patch(k, { box: { w: 40 } });
      const reply: Promise<WriteResult> = w.api.applyWrites(more ? [sized, seen] : [seen, sized]);
      await until(() => w.posted.some((m) => m.type === "review"));
      await press("preview");
      await until(() => isNode(state()) && (state() as FakeNode).state === "previewing");
      if (more === "dragged") {
        const g = other(w);
        into(g, k);
        await press("put-back");
        const error = (await reply).error ?? "";
        ok(`[PUTBACK] a layer dragged into another frame during a preview, then Put back: there, as large as before the write, and named (${JSON.stringify([where(k), k.width, error])})`, where(k) === "G" && k.width === 20 && error.includes(`(${id(k)}) keeps its place, changed since`));
        continue;
      }
      t.characters = "abcdef";
      await press("put-back");
      await until(() => isNode(state()) && (state() as FakeNode).state === "waiting");
      const card = state() as FakeNode;
      await press("reject");
      await reply;
      ok(`[PUTBACK] words typed in a row during a preview, then Put back${more ? ", another op after the row's" : ""}: the card waits again (${JSON.stringify([card.state, card.note, row.width])})`, card.state === "waiting" && card.note === "Put back. It still waits for your answer." && row.width === 56);
    }
  },
}, {
  name: "what Figma changes by itself on the layers around the one an op names",
  async run() {
    const patch = (n: FakeNode, set: Set_) => ({ op: "patch", nodeId: id(n), set });
    const fixed = (n: FakeNode, w: number, h: number): void => { n.layoutSizingHorizontal = "FIXED"; n.layoutSizingVertical = "FIXED"; (n.resize as (w: number, h: number) => void)(w, h); };
    /** An instance (100×50) in `into`, with a layer in it that is held at both its sides. */
    const instance = (w: Scene, into: FakeNode, vertical = "MIN"): FakeNode => {
      const main = w.layer("COMPONENT", "Item", { size: [100, 50], x: 900 }, w.pages.current), i = (main.createInstance as () => FakeNode)();
      (i.resize as (w: number, h: number) => void)(100, 50);
      (into.appendChild as (n: FakeNode) => void)(i);
      w.inInstance(w.layer("FRAME", "Mark", { size: [30, 20], x: 60, y: 5, constraints: { horizontal: "STRETCH", vertical } }), i, main);
      return i;
    };
    const runs: Array<readonly [string, () => Promise<{ r: WriteResult; off: string[] }>]> = [];
    for (const [mode, side] of [["HORIZONTAL", "layoutSizingHorizontal"], ["VERTICAL", "layoutSizingHorizontal"]] as const) runs.push([`an instance that fills a ${mode} frame made too small for a layer in it`, async () => {
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: mode }, w.screen), i = instance(w, f);
      fixed(f, 300, 100); i[side] = "FILL";
      return failed(w, [patch(f, { box: { w: 5 } })]);
    }]);
    runs.push(["…with the instance deep in a frame that fills", async () => {
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), g = w.layer("FRAME", "In", { layoutMode: "VERTICAL" }, f), i = instance(w, g);
      fixed(f, 300, 100); fixed(g, 100, 60); g.layoutSizingHorizontal = "FILL"; i.layoutSizingHorizontal = "FILL";
      return failed(w, [patch(f, { box: { w: 5 } })]);
    }]);
    runs.push(["…held at both sides of a frame", async () => { const w = await scene(), f = w.layer("FRAME", "Bar", { size: [300, 100] }, w.screen), i = instance(w, f); i.constraints = { horizontal: "STRETCH", vertical: "MIN" }; return failed(w, [patch(f, { box: { w: 1, h: 1 } })]); }]);
    runs.push(["a text that grows with its column, as high as its words are", async () => {
      const w = await scene(), t = text(w, w.screen, { size: [80, 20] }), column = w.layer("FRAME", "Column", { layoutMode: "VERTICAL", itemSpacing: 5 }, w.screen, [w.layer("FRAME", "Box", { size: [44, 104] }), t]);
      fixed(column, 163, 109 + Number(t.height)); t.layoutGrow = 1;
      if (t.textAutoResize !== "HEIGHT") throw new Error("the text does not follow its words to begin with");
      return failed(w, [patch(column, { box: { h: 200 } })]);
    }]);
    for (const along of [true, false]) runs.push([`a row that hugs and ${along ? "grows in another, a layer moved out of it" : "stretches in a column, a wider layer moved in beside it"}`, async () => {
      const w = await scene(), box = (n: string, width = 100): FakeNode => w.layer("FRAME", n, { size: [width, 50] }), b = box("B"), wide = box("Wide", 300);
      const sub = w.layer("FRAME", "Sub", { layoutMode: "HORIZONTAL" }, null, [box("A"), b]), row = w.layer("FRAME", "Row", { layoutMode: along ? "HORIZONTAL" : "VERTICAL", itemSpacing: 4 }, w.screen, [box("First", 200), sub]);
      if (along) sub.layoutGrow = 1; else sub.layoutAlign = "STRETCH";
      if (sub.primaryAxisSizingMode !== "AUTO") throw new Error("the row does not hug to begin with");
      return failed(w, [{ op: "move", nodeId: id(along ? b : wide), parentId: id(row) }]);
    }]);
    for (const type of ["GROUP", "BOOLEAN_OPERATION"] as const) for (const h of [217, 195, 300]) runs.push([`a ${type} stretched in a row ${h} high, one of its layers moved into the row`, async () => {
      const w = await scene(), ks = [0, 1, 2].map((j) => w.layer("VECTOR", "b" + j, { size: [30, 30], x: j * 30, y: j * 20 }));
      const g = w.layer(type, "G", {}, null, ks), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 5 }, w.screen, [g]);
      fixed(row, 400, h); g.layoutAlign = "STRETCH";
      return failed(w, [{ op: "move", nodeId: id(ks[2] as FakeNode), parentId: id(row) }]);
    }]);
    await allBack("fields Figma sets beside the ones an op sets", runs);

    // A text that fills, exactly as high as its words, given other words or another look: Figma takes its resizing off as it is as
    // high as before again, also while the batch waits for the style. Nobody else changed it.
    const TALL = { runs: [{ text: "four words are " }, { text: "bold", font: { weight: "Bold", size: 40 } }] }, H1 = { styles: { text: "Heading/H1" } };
    const filling = async (grows: boolean, auto = "HEIGHT"): Promise<{ w: Scene; t: FakeNode; into: FakeNode }> => {
      const w = await scene(), t = text(w, w.screen, { size: [80, 20] }), into = w.layer("FRAME", "Column", { layoutMode: grows ? "VERTICAL" : "HORIZONTAL", itemSpacing: 5 }, w.screen, [w.layer("FRAME", "Box", { size: [44, 104] }), t]);
      t.textAutoResize = auto;
      fixed(into, 163, (grows ? 109 : 0) + Number(t.height));
      if (grows) t.layoutGrow = 1; else t.layoutAlign = "STRETCH";
      if (t.textAutoResize !== auto) throw new Error("the text does not say so to begin with");
      return { w, t, into };
    };
    /** The variable, or the shared style, that says how large the words of `t` are. */
    const sizeOf = (w: Scene, t: FakeNode, by: "variable" | "style"): Op => {
      if (by === "variable") {
        const v = { ...must(w.scene.variables["VariableID:30:2"], "space/md"), id: "VariableID:77:1", name: "type/size", key: "type-size", valuesByMode: { "30:0": 12 } as Record<string, unknown>, setValueForMode(m: string, x: unknown) { v.valuesByMode = { ...v.valuesByMode, [m]: x }; t.fontSize = x; } };
        w.scene.variables[v.id] = v;
        w.scene.collections["VariableCollectionId:30:1"] = { id: "VariableCollectionId:30:1", name: "Sizes", modes: [{ modeId: "30:0", name: "Base" }], defaultModeId: "30:0" };
        w.raw(t).boundVariables = { fontSize: [{ type: "VARIABLE_ALIAS", id: v.id }] };
        return { op: "setVariable", variable: v.id, value: 25 };
      }
      const st = must(w.figma.createTextStyle, "createTextStyle")();
      st.name = "Type/Odd";
      for (const k of ["fontSize", "fontName"]) { let v = st[k]; Object.defineProperty(st, k, { enumerable: true, configurable: true, get: () => v, set: (to: unknown) => { v = to; if (t.textStyleId === st.id) t[k] = to; } }); }
      st.getStyleConsumersAsync = async () => [{ node: t, fields: ["textStyleId"] }];
      w.raw(t).textStyleId = st.id;
      return { op: "setStyle", style: String(st.id), set: { size: 25, weight: "Bold" } };
    };
    const ways: ReadonlyArray<readonly [string, (w: Scene, t: FakeNode, into: FakeNode) => Op[]]> = [
      ["a text style", (_w, t) => [patch(t, H1)]], ["…twice", (_w, t) => [patch(t, H1), patch(t, H1)]], ["…and words", (_w, t) => [patch(t, { ...H1, text: FOUR })]], ["…and another resizing", (_w, t) => [patch(t, { ...H1, autoResize: "none" })]],
      ["…then its frame sized", (_w, t, into) => [patch(t, H1), patch(into, { box: { h: 200 } })]], ["…after its frame was", (_w, t, into) => [patch(into, { box: { w: 50 } }), patch(t, H1)]],
      ["words", (_w, t) => [patch(t, { text: FOUR }), { op: "setText", nodeId: id(t), text: "x" }]], ["parts of another font and size", (_w, t) => [patch(t, TALL)]], ["…one of a text style", (_w, t) => [patch(t, { runs: [{ text: "four words " }, { text: "styled", textStyle: "Heading/H1" }] })]],
      ["a variable's new value", (w, t) => [sizeOf(w, t, "variable")]], ["its style's new size and font", (w, t) => [sizeOf(w, t, "style")]], ["its style's, then another style", (w, t) => [sizeOf(w, t, "style"), patch(t, H1)]],
    ];
    const looks: typeof runs = [];
    for (const grows of [true, false]) for (const auto of ["HEIGHT", "TRUNCATE", "WIDTH_AND_HEIGHT"]) for (const [what, ops] of ways) looks.push([`${auto}, ${grows ? "grows" : "stretches"}, ${what}`, async () => {
      const { w, t, into } = await filling(grows, auto), out = await failed(w, ops(w, t, into));
      if (/ keeps /.test(String(out.r.error))) out.off.push("called the designer's");
      for (const s of Object.values(w.scene.styles)) if (s.name === "Type/Odd") { const gone: unknown = Reflect.get(s, "remove"); if (typeof gone === "function") Reflect.apply(gone, s, []); }
      return out;
    }]);
    looks.push(["one of a tree sent again with another font", async () => {
      const w = await scene(), card = (font: Set_): Op => ({ op: "createTree", tree: { key: "card", name: "Card", box: { w: 163, h: 129 }, layout: { display: "flex", flexDirection: "column", gap: 5 }, children: [{ name: "Box", box: { w: 44, h: 104 } }, { name: "Words", text: "one line", autoResize: "height", box: { w: 80 }, grow: 1, font }] } });
      const built = await w.api.applyWrites([card({ size: 12 })] as WriteOp[]), t = must(w.alive().find((n) => n.name === "Words"), "the text " + String(built.error));
      if (t.textAutoResize !== "HEIGHT" || t.layoutSizingVertical !== "FILL") throw new Error("the text does not follow its words, or fill, to begin with");
      return failed(w, [card({ size: 30, weight: "Bold" })]);
    }]);
    await allBack("a text that fills, given another look or other words", looks);
    // …and a resizing the designer gives it while the very style is set stays, but for the one Figma leaves it with itself.
    for (const grows of [true, false]) for (const [auto, to] of [["HEIGHT", "TRUNCATE"], ["TRUNCATE", "NONE"], ["HEIGHT", "WIDTH_AND_HEIGHT"]] as const) {
      const { w, t } = await filling(grows, auto);
      w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; t.textAutoResize = to; };
      const r = await w.api.applyWrites([patch(t, H1), w.bad] as WriteOp[]), error = String(r.error);
      ok(`[PUTBACK] a filling text (${grows ? "grows" : "stretches"}) they made ${to} while its style was set stays so and is named (${JSON.stringify([error, t.textAutoResize])})`, t.textAutoResize === to && error.includes(`'Title' (${id(t)}) keeps its resizing, changed since`) && !/could not/.test(error));
    }

    // One whose size a variable gives is as large as before once its style is set, and what fills beside it, in that, or around it
    // was another size for a moment: Figma took off that they hug, or follow their words. Nobody else changed them.
    const shaken: typeof runs = [];
    for (const way of ["VERTICAL", "HORIZONTAL"] as const) for (const auto of ["HEIGHT", "WIDTH_AND_HEIGHT"]) for (const where of ["beside", "in one beside", "around"]) for (const words of [false, true]) for (const twice of [false, true]) shaken.push([`${auto} in a ${way} frame, ${where}${words ? ", with words" : ""}${twice ? ", two ops" : ""}`, async () => {
      const w = await scene(), t = text(w, w.screen, { auto }), size = t.fontSize, set = w.raw(t).setTextStyleIdAsync as (x: string) => Promise<void>, row = (name: string, inside: FakeNode[]): FakeNode => w.layer("FRAME", name, { layoutMode: way }, null, inside);
      w.raw(t).setTextStyleIdAsync = async (x: string) => { await set(x); if (x) t.fontSize = size; };
      const inner = row("Inner", [w.layer("FRAME", "Box", { size: [40, 20] })]), other = row("Other", [where === "around" ? t : inner]), both = row("Both", where === "around" ? [w.layer("FRAME", "First", { size: [30, 30] }), other] : [t, other]);
      w.layer("FRAME", "Out", {}, w.screen, [both]);
      fixed(both, Number(both.width), Number(both.height));
      other.layoutGrow = 1; if (where === "in one beside") inner.layoutGrow = 1;
      if (other.primaryAxisSizingMode !== "AUTO" || inner.primaryAxisSizingMode !== "AUTO") throw new Error("the row does not hug to begin with");
      const op = patch(t, { styles: { text: "Heading/H1" }, ...(words ? { text: "ab" } : {}) }), out = await failed(w, twice ? [op, patch(t, { text: FOUR })] : [op]);
      if (/ keeps /.test(String(out.r.error))) out.off.push("called the designer's");
      return out;
    }]);
    await allBack("what fills around a text whose style is set, its size a variable's", shaken);

    // …and on another layer beside that text, or the one that holds it, the same change is theirs where the text's box follows no
    // words: a style does not make it there. Beside one that follows its words it is taken for Figma's own, and undone.
    for (const auto of ["NONE", "HEIGHT", "WIDTH_AND_HEIGHT"]) for (const kind of ["TEXT", "ROW", "ROW with the text"]) for (const first of auto === "NONE" ? ["", "column", "it"] : [""]) {
      const w = await scene(), a = text(w, w.screen, { size: [80, 20] }, "A"), b = kind === "TEXT" ? text(w, w.screen, { size: [80, 20] }, "B") : w.layer("FRAME", "B", { layoutMode: "VERTICAL" }, null, [kind === "ROW" ? w.layer("FRAME", "In", { size: [40, 20] }) : a]);
      a.textAutoResize = auto;
      const column = w.layer("FRAME", "Column", { layoutMode: "VERTICAL", itemSpacing: 5 }, w.screen, kind === "ROW with the text" ? [b] : [a, b]), high = b.height;
      fixed(column, 300, (kind === "ROW with the text" ? 0 : 5 + Number(a.height)) + Number(high)); b.layoutGrow = 1;
      const [k, was, to, word] = kind === "TEXT" ? ["textAutoResize", "HEIGHT", "NONE", "resizing"] as const : ["primaryAxisSizingMode", "AUTO", "FIXED", "auto-layout"] as const;
      if (b[k] !== was) throw new Error("the layer does not say so to begin with");
      const size = a.fontSize;
      w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; a.fontSize = size; b[k] = to; }; // as large as before: a variable gives its size
      const r = await w.api.applyWrites([...(first ? [first === "column" ? patch(column, { box: { w: 250 } }) : patch(b, kind === "TEXT" ? { text: "other" } : { layout: { gap: 9 } })] : []), patch(a, H1), w.bad] as WriteOp[]), error = String(r.error);
      if (auto !== "NONE") ok(`[PUTBACK] a filling ${kind} they made ${to} while the style of a text (${auto}) was set is as before the batch (${JSON.stringify([error, b[k], b.height])})`, b[k] === was && b.height === high && !/ keeps |could not/.test(error));
      else ok(`[PUTBACK] a filling ${kind} they made ${to} while another text's style was set${first ? ", after the batch had changed " + first : ""}, stays so and is named (${JSON.stringify([error, b[k], b.height])})`, b[k] === to && b.height === high && error.includes(`'B' (${id(b)}) keeps its ${word}, changed since`) && !/could not/.test(error));
    }

    // What the designer changes among them while the batch waits (its last op but one) stays, is named, and nothing else is.
    const waits = (w: Scene, edit: () => void): Op => { const t = text(w, w.screen, { x: 200, y: 300 }, "Wait"); w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; edit(); }; return patch(t, { styles: { text: "Heading/H1" } }); };
    const names = (r: WriteResult): string => String(r.error).replace(/^in Figma: cannot set cornerRadius to 13(; )?/, "");
    const filled = async (): Promise<{ w: Scene; t: FakeNode; column: FakeNode }> => {
      const w = await scene(), t = text(w, w.screen, { size: [80, 20] }), column = w.layer("FRAME", "Column", { layoutMode: "VERTICAL", itemSpacing: 5 }, w.screen, [w.layer("FRAME", "Box", { size: [44, 104] }), t]);
      fixed(column, 163, 109 + Number(t.height)); t.layoutGrow = 1;
      return { w, t, column };
    };
    {
      const { w, t, column } = await filled(), r = await w.api.applyWrites([waits(w, () => { t.textAutoResize = "NONE"; }), patch(column, { box: { h: 200 } }), w.bad] as WriteOp[]);
      ok(`[PUTBACK] a filling text they made a fixed size, before its column was sized, stays so and is named (${JSON.stringify([names(r), t.textAutoResize, t.height])})`, names(r) === `'Title' (${id(t)}) keeps its resizing, changed since` && t.textAutoResize === "NONE" && t.height === 20);
    }
    {
      const { w, t, column } = await filled(), r = await w.api.applyWrites([patch(column, { box: { h: 200 } }), waits(w, () => { t.characters = FOUR; }), w.bad] as WriteOp[]);
      ok(`[PUTBACK] words typed in a filling text while its column was larger: nothing is said not to be back (${JSON.stringify([names(r), t.characters, column.height])})`, names(r) === "" && t.characters === FOUR && column.height === 129);
    }
    for (const along of [true, false]) {
      const w = await scene(), box = (n: string, width = 100): FakeNode => w.layer("FRAME", n, { size: [width, 50] }), wide = box("Wide", 300);
      const sub = w.layer("FRAME", "Sub", { layoutMode: "HORIZONTAL" }, null, [box("A"), box("B")]), row = w.layer("FRAME", "Row", { layoutMode: along ? "HORIZONTAL" : "VERTICAL", itemSpacing: 4 }, w.screen, [box("First", 200), sub]);
      if (along) sub.layoutGrow = 1; else sub.layoutAlign = "STRETCH";
      const r = await w.api.applyWrites([waits(w, () => { sub.primaryAxisSizingMode = "FIXED"; }), { op: "move", nodeId: id(wide), parentId: id(row) }, w.bad] as WriteOp[]);
      ok(`[PUTBACK] a row that ${along ? "grows" : "stretches"}, no longer hugging by hand before a layer came beside it, stays so and is named (${JSON.stringify([names(r), sub.primaryAxisSizingMode, sub.width])})`, names(r) === `'Sub' (${id(sub)}) keeps its auto-layout, changed since` && sub.primaryAxisSizingMode === "FIXED" && sub.width === 200);
    }
    const bad: string[] = [];
    for (const type of ["GROUP", "BOOLEAN_OPERATION"] as const) for (const [dx, dy] of [[2, 0], [11, 0], [60, 0], [0, 7]] as const) {
      const w = await scene(), ks = [0, 1, 2].map((j) => w.layer("VECTOR", "b" + j, { size: [30, 30], x: j * 30, y: j * 20 })), g = w.layer(type, "G", {}, null, ks), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL", itemSpacing: 5 }, w.screen, [g]);
      fixed(row, 400, 217); g.layoutAlign = "STRETCH";
      const at = (): number[] => ks.flatMap((n) => [n.x, n.y, n.width, n.height] as number[]), was = at(), b = ks[1] as FakeNode;
      const r = await w.api.applyWrites([patch(row, { box: { h: 250 } }), waits(w, () => { b.x = Number(b.x) + dx; b.y = Number(b.y) + dy; }), w.bad] as WriteOp[]), now = at();
      // Down, it goes as far as it does in the row as high as it was.
      const back = was.every((v, i) => Math.abs((now[i] ?? NaN) - v - (i === 4 ? dx : i === 5 ? (dy * 217) / 250 : 0)) < 0.01);
      if (!back || names(r) !== `'b1' (${id(b)}) keeps its position, changed since`) bad.push(JSON.stringify([type, dx, dy, names(r), was, now]));
    }
    ok(`[PUTBACK] a layer dragged in a stretched group whose row the batch had sized: there, the others where they were, and only it is named${bad.length ? " — " + bad.slice(0, 3).join("\n      ") : ""}`, bad.length === 0);
    for (const what of ["words typed in it", "a layer moved in its component"]) for (const vertical of ["MIN", "MAX", "CENTER"]) {
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), i = instance(w, f, vertical), typed = what === "words typed in it";
      const main = w.raw(i).mainComponent as FakeNode, mark = kids(i)[0] as FakeNode, own = text(w, w.screen, { x: 5, y: 5, constraints: { horizontal: "STRETCH", vertical } });
      if (typed) w.inInstance(own, i, main); else { const m = w.layer("FRAME", "Mark", { size: [30, 20], x: 60, y: 5, constraints: { horizontal: "STRETCH", vertical } }, main); w.raw(m).id = id(mark).replace(/^.*;/, ""); w.scene.nodes[id(m)] = m; }
      fixed(f, 300, 100); i.layoutSizingHorizontal = "FILL"; i.layoutSizingVertical = "FILL";
      let sized = 0;
      const raw = w.raw(i), resize = raw.resize as (w: number, h: number) => void;
      raw.resize = (a: number, b: number) => { sized++; resize(a, b); };
      const r = await w.api.applyWrites([patch(f, { box: { w: 250, h: 80 } }), waits(w, () => { if (typed) own.characters = FOUR + FOUR + FOUR + FOUR + FOUR; else for (const n of [mark, kids(main)[0] as FakeNode]) { w.raw(n).x = 40; w.raw(n).y = 9 + Number(w.raw(n).y); } }), w.bad] as WriteOp[]);
      ok(`[PUTBACK] an instance whose row the batch had sized, ${what} meanwhile, held ${vertical}: not said, and it is not sized for it (${JSON.stringify([names(r), sized, i.width])})`, names(r) === "" && sized === 0 && i.width === 300);
    }
    // A text in it that wraps otherwise, aligned on the bottom: its auto-layout keeps its top, a resize its bottom (numbers from Figma).
    for (const [vertical, y] of [["MAX", 90], ["CENTER", 55], ["MIN", 20]] as const) for (const lost of [false, true]) for (const box of [{ w: 5 }, { w: 5, h: 7 }]) {
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), main = w.layer("COMPONENT", "Item", { size: [100, 50], x: 900 }, w.pages.current), i = (main.createInstance as () => FakeNode)();
      (i.resize as (w: number, h: number) => void)(100, 50);
      (f.appendChild as (n: FakeNode) => void)(i);
      const t = text(w, w.screen, { characters: "alpha beta gamma", lineHeight: { unit: "PIXELS", value: 15 }, size: [60, 30], textAlignVertical: "BOTTOM", x: 5, y: 20, constraints: { horizontal: "STRETCH", vertical } });
      w.inInstance(t, i, main);
      fixed(f, 300, 120); i.layoutSizingHorizontal = "FILL"; i.layoutSizingVertical = "FILL";
      const at = (): number[] => [t.x, t.y, t.width, t.height] as number[], was = at();
      if (lost) w.raw(i).getMainComponentAsync = async () => { throw new Error("no"); };
      const r = await w.api.applyWrites([patch(f, { box }), w.bad] as WriteOp[]), want = [5, y + (lost ? 15 : 0), 260, 15];
      ok(`[PUTBACK] a text held ${vertical} at the bottom of its box, in an instance whose row was too small for it, ${lost ? "that stays a line lower: the instance is named" : "is back"} (${JSON.stringify([was, at(), names(r)])})`,
        was.join() === [5, y, 260, 15].join() && at().join() === want.join() && names(r) === (lost ? `the layers in 'Item' (${id(i)}) could not all be put back in their place` : ""));
    }
    // …with locked proportions, which its component's size would change for good: a line lower then, and named. Where Figma does not
    // let it fill again from there, it is named, and as large as it was.
    for (const across of [true, false]) for (const what of ["locked", "layoutSizingHorizontal", "layoutSizingVertical"] as const) for (const from of what === "locked" ? [1] : [1, 3]) {
      if (across && what === "layoutSizingVertical") continue;
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), main = w.layer("COMPONENT", "Item", { size: [100, 50], x: 900 }, w.pages.current), i = (main.createInstance as () => FakeNode)();
      (i.resize as (w: number, h: number) => void)(100, 50);
      (f.appendChild as (n: FakeNode) => void)(i);
      w.inInstance(text(w, w.screen, { characters: "alpha beta gamma", lineHeight: { unit: "PIXELS", value: 15 }, size: [60, 30], textAlignVertical: "BOTTOM", x: 5, y: 20, constraints: { horizontal: "STRETCH", vertical: "MIN" } }), i, main);
      fixed(f, 300, 120); i.layoutSizingHorizontal = "FILL"; if (!across) i.layoutSizingVertical = "FILL";
      const raw = w.raw(i), high = across ? 50 : 120;
      let times = 0;
      if (what === "locked") raw.targetAspectRatio = { x: 300, y: high };
      else { const d = must(Object.getOwnPropertyDescriptor(raw, what), what); Object.defineProperty(raw, what, { ...d, set(v: unknown) { if (v === "FILL" && ++times >= from) throw new Error("no"); d.set?.call(raw, v); } }); }
      const r = await w.api.applyWrites([patch(f, { box: { w: 5 } }), w.bad] as WriteOp[]), want = `the layers in 'Item' (${id(i)}) could not all be put back in their place`;
      ok(`[PUTBACK] such an instance that fills ${across ? "across" : "both ways"}, ${what === "locked" ? "its proportions locked: they stay" : what + " refused from the " + from + ". time on: it is as large as before"}, and it is named (${JSON.stringify([names(r), i.width, i.height, raw.targetAspectRatio, times])})`,
        i.width === 300 && i.height === high && names(r) === want && (what === "locked" ? JSON.stringify(raw.targetAspectRatio) === JSON.stringify({ x: 300, y: high }) : times >= from));
    }
    // Its component's proportions are locked: the resize that brings its layers back locks the instance to its own size, for good.
    for (const how of ["failed", "preview"]) for (const [what, ratio, wide] of [["locked", { x: 100, y: 50 }, 5], ["locked", { x: 100, y: 50 }, 250], ["a text a line lower", { x: 100, y: 50 }, 5], ["its own size's", { x: 300, y: 150 }, 5], ["unlocked", null, 5]] as const) {
      const w = await scene(how === "preview" ? { extra: { reviewer: "real" } } : {}), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), i = instance(w, f, "MAX"), main = w.raw(i).mainComponent as FakeNode, mark = kids(i)[0] as FakeNode;
      if (what === "a text a line lower") w.inInstance(text(w, w.screen, { characters: "alpha beta gamma", lineHeight: { unit: "PIXELS", value: 15 }, size: [60, 30], textAlignVertical: "BOTTOM", x: 5, y: 20, constraints: { horizontal: "STRETCH", vertical: "MIN" } }), i, main);
      w.raw(main).targetAspectRatio = ratio;
      fixed(f, 300, 200); i.layoutSizingHorizontal = "FILL";
      const high = ratio ? 150 : 50, box = (): unknown => [i.width, i.height, i.layoutSizingHorizontal, mark.x, mark.y, mark.width, mark.height, w.raw(mark).relativeTransform], was = JSON.stringify(box()), held = (): string => JSON.stringify(i.targetAspectRatio);
      if (i.height !== high || mark.width !== 230 || held() !== JSON.stringify(ratio)) throw new Error("not so to begin with: " + JSON.stringify([was, held()]));
      const ops = [patch(f, { box: { w: wide } }), ...(how === "failed" ? [w.bad] : [patch(main, { opacity: 0.5 })])] as WriteOp[], reply = w.api.applyWrites(ops);
      if (how === "preview") {
        const until = async (on: () => boolean): Promise<void> => { for (let k = 0; k < 400 && !on(); k++) await new Promise((r) => setTimeout(r, 0)); };
        const press = async (action: string): Promise<void> => { await w.send({ type: "review-answer", id: [...w.posted].reverse().find((m) => m.type === "review")?.id, action }); };
        await until(() => w.posted.some((m) => m.type === "review"));
        await press("preview");
        await until(() => w.posted.some((m) => m.type === "review-state" && m.state === "previewing"));
        if (f.width !== wide) throw new Error("the preview does not show the write");
        await press("reject");
      }
      const error = String((await reply).error), alike = what === "its own size's", own = wide === 5 && !!ratio, lower = `the layers in 'Item' (${id(i)}) could not all be put back in their place`;
      const said = `'Item' (${id(i)}) is not quite as it was: ${alike ? "" : "it is locked to the proportions of its size (300:150), not to the ones it had (100:50), so "}its lock is now its own and no longer follows its component`; // the same numbers: only its overrides tell
      const now = held();
      w.raw(main).targetAspectRatio = { x: 100, y: 25 };
      const follows = held() === JSON.stringify({ x: 100, y: 25 });
      ok(`[PUTBACK] ${how === "preview" ? "a preview put back: " : ""}an instance that fills a row made ${wide} wide, ${what}: its layers are as before, and it is ${own ? "named once for the lock it has now" : "not named for its lock"} (${JSON.stringify([error, now, box(), was])})`,
        JSON.stringify(box()) === was && now === JSON.stringify(own ? { x: 300, y: 150 } : ratio) && error.split(said).length === (own ? 2 : 1) && error.includes("its lock is") === own && error.includes(lower) === (what === "a text a line lower") && follows === !own);
    }
    // The same where an op sizes the instance itself, by a patch or a tree sent again. Its lock was its own already: nothing is lost.
    for (const [what, own, by] of [["by a patch", null, "patch"], ["by a patch that fails itself", null, "itself"], ["by two, and its row", null, "twice"], ["by a tree sent again", null, "tree"], ["locked to its size itself", { x: 300, y: 150 }, "patch"], ["locked to the same proportions itself", { x: 600, y: 300 }, "patch"], ["locked to others itself", { x: 3, y: 1 }, "patch"], ["not locked", undefined, "patch"]] as const) {
      const w = await scene(), main = w.layer("COMPONENT", "Item", { size: [100, 50], x: 900 }, w.pages.current), locked = { x: 100, y: 50 };
      if (own !== undefined) w.raw(main).targetAspectRatio = locked;
      const tree = (set: Set_): Op => ({ op: "createTree", tree: { key: "bar", name: "Bar", box: { w: 300, h: 200 }, layout: { display: "flex" }, children: [{ component: main.key as string, handle: "item", ...set }] } });
      const made = await w.api.applyWrites([tree({ widthMode: "fill" })] as WriteOp[]), i = must(w.alive().find((n) => n.type === "INSTANCE"), "the instance: " + String(made.error)), f = i.parent as FakeNode;
      if (own) w.raw(i).targetAspectRatio = own;
      const box = (): string => JSON.stringify([i.width, i.height, i.layoutSizingHorizontal]), was = box(), before = own ?? (own === null ? locked : null);
      if (JSON.stringify(i.targetAspectRatio) !== JSON.stringify(before) || i.width !== 300) throw new Error("not so to begin with: " + was + JSON.stringify(i.targetAspectRatio));
      const ops = by === "patch" ? [patch(i, { box: { w: 80 } }), w.bad] : by === "itself" ? [patch(i, { box: { w: 80 }, radius: 13 })] : by === "twice" ? [patch(f, { box: { w: 5 } }), patch(i, { box: { w: 80 } }), patch(i, { box: { h: 70 } }), w.bad] : [tree({ box: { w: 80, h: 70 } }), w.bad];
      const r = await w.api.applyWrites(ops), said = names(r), now = by === "twice" ? { x: 5, y: 2.5 } : { x: 300, y: Number(i.height) };
      const want = own === null ? `'Item' (${id(i)}) is not quite as it was: it is locked to the proportions of its size (${now.x}:${now.y}), not to the ones it had (100:50), so its lock is now its own and no longer follows its component` : own?.x === 3 ? `'Item' (${id(i)}) is not quite as it was: it is locked to the proportions of its size, not to the ones it had (3:1), which a plugin cannot set` : "";
      ok(`[PUTBACK] an instance the batch sizes, ${what}: as large as before, ${want ? "and its lock is said once" : "and nothing is said"} (${JSON.stringify([r.error, i.targetAspectRatio, was, box()])})`,
        !r.ok && /cannot set cornerRadius/.test(String(r.error)) && said === want && (own?.x === 3 || box() === was) && JSON.stringify(i.targetAspectRatio) === JSON.stringify(own === undefined ? null : now));
    }
    {
      const w = await scene(), locked = w.layer("FRAME", "Locked", { size: [120, 60] }, w.screen);
      w.raw(locked).targetAspectRatio = { x: 2, y: 1 };
      const r = await w.api.applyWrites([patch(locked, { box: { w: 10 } }), w.bad] as WriteOp[]);
      ok(`[PUTBACK] a frame locked to the same proportions as before in other numbers: nothing is said (${JSON.stringify([names(r), locked.targetAspectRatio])})`, names(r) === "" && JSON.stringify(locked.targetAspectRatio) === JSON.stringify({ x: 120, y: 60 }));
    }
    // One held at both edges both ways, higher or lower than its component would have it now: that nobody changed, so it is no edit.
    for (const [box, typed] of [[{ w: 5, h: 7 }, false], [{ w: 5, h: 7 }, true]] as const) {
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), i = instance(w, f), main = w.raw(i).mainComponent as FakeNode;
      const words = (into: FakeNode): FakeNode => text(w, into, { characters: FOUR, size: [60, 20], x: 5, y: 10, textAlignVertical: "BOTTOM", constraints: { horizontal: "STRETCH", vertical: typed ? "MIN" : "STRETCH" } }), t = words(w.screen), m = words(main);
      w.inInstance(t, i, main);
      w.raw(m).id = id(t).replace(/^.*;/, ""); w.scene.nodes[id(m)] = m;
      fixed(f, 300, 120); i.layoutSizingHorizontal = "FILL"; i.layoutSizingVertical = "FILL";
      const high = t.height, r = await w.api.applyWrites([patch(f, { box }), ...(typed ? [waits(w, () => { t.characters = FOUR + FOUR + FOUR + FOUR; })] : []), w.bad] as WriteOp[]);
      ok(`[PUTBACK] a text in such an instance ${typed ? "typed in while the row was small, and not where its new words have it" : "that comes back as its component says, and not as it was"}: the instance is named (${JSON.stringify([high, t.y, t.height, names(r)])})`,
        (typed || t.height !== high) && names(r) === `the layers in 'Item' (${id(i)}) could not all be put back in their place`);
    }
    for (const times of [1, 9]) {
      const w = await scene(), f = w.layer("FRAME", "Bar", { layoutMode: "HORIZONTAL" }, w.screen), i = instance(w, f);
      fixed(f, 300, 100); i.layoutSizingHorizontal = "FILL";
      const raw = w.raw(i), resize = raw.resize as (w: number, h: number) => void;
      let left = times, first = true;
      raw.resize = (a: number, b: number) => { if (!first && left > 0) { left--; throw new Error("no"); } first = false; resize(a, b); };
      const r = await w.api.applyWrites([patch(f, { box: { w: 5 } }), w.bad] as WriteOp[]), back = i.width === 300 && i.height === 50 && i.layoutSizingHorizontal === "FILL";
      ok(`[PUTBACK] an instance Figma does not size back ${times === 1 ? "at once is sized once more" : "is named"} (${JSON.stringify([names(r), i.width, i.height, i.layoutSizingHorizontal])})`, times === 1 ? back && names(r) === "" : !back && names(r).includes(`the size of 'Item' (${id(i)}) could not be put back`));
    }
  },
}, {
  name: "what a failed batch leaves other than it was with every size back, each measured in Figma",
  async run() {
    const patch = (n: FakeNode, set: Set_): Op => ({ op: "patch", nodeId: id(n), set });
    const fixed = (n: FakeNode, w: number, h: number): void => { n.layoutSizingHorizontal = "FIXED"; n.layoutSizingVertical = "FIXED"; (n.resize as (w: number, h: number) => void)(w, h); };
    const waits = (w: Scene, edit: () => void): Op => { const t = text(w, w.screen, { x: 200, y: 300 }, "Wait"); w.hooks.onStyle = async () => { w.hooks.onStyle = undefined; edit(); }; return patch(t, { styles: { text: "Heading/H1" } }); };
    const names = (r: WriteResult): string => String(r.error).replace(/^in Figma: cannot set cornerRadius to 13(; )?/, "");
    const page = (w: Scene): FakeNode[] => w.figma.root.children;

    // An instance with its component's locked proportions, no auto-layout around it: a resize and back makes the lock its own.
    for (const what of ["sized", "sized twice", "its frame sized", "hidden", "its lock its own", "not locked", "locked again by hand", "its component locked otherwise by hand"]) {
      const w = await scene(), main = w.layer("COMPONENT", "Item", { size: [100, 50], x: 900 }, w.pages.current), i = (main.createInstance as () => FakeNode)(), raw = w.raw(i);
      const f = w.layer("FRAME", "Free", { size: [300, 120] }, w.screen);
      Object.assign(raw, { width: 100, height: 50 });
      (f.appendChild as (n: FakeNode) => void)(i);
      if (what !== "not locked") w.raw(main).targetAspectRatio = { x: 100, y: 50 };
      if (what === "its lock its own") raw.targetAspectRatio = { x: 100, y: 50 };
      if (what === "its frame sized") i.constraints = { horizontal: "STRETCH", vertical: "MIN" };
      const owns = (): boolean => (raw.overrides as Array<{ overriddenFields: string[] }>).some((o) => o.overriddenFields.includes("targetAspectRatio")), was = JSON.stringify([i.width, i.height, i.targetAspectRatio]);
      if (owns() !== (what === "its lock its own")) throw new Error("not so to begin with");
      const op = what === "its frame sized" ? [patch(f, { box: { w: 20 } })] : what === "hidden" || what === "locked again by hand" ? [patch(i, { hidden: true })] : what === "sized twice" ? [patch(i, { box: { w: 80 } }), patch(i, { box: { h: 70 } })] : what === "its component locked otherwise by hand" ? [patch(i, { hidden: true })] : [patch(i, { box: { w: 80 } })];
      const edit = what === "locked again by hand" ? [waits(w, () => { raw.targetAspectRatio = { x: 100, y: 50 }; })] : what === "its component locked otherwise by hand" ? [waits(w, () => { w.raw(main).targetAspectRatio = { x: 100, y: 25 }; })] : [];
      const r = await w.api.applyWrites([...op, ...edit, w.bad] as WriteOp[]), named = ["sized", "sized twice", "its frame sized"].includes(what);
      ok(`[PUTBACK] an instance with locked proportions in a free frame, ${what}: ${named ? "named for the lock that is its own now" : "nothing is said"} (${JSON.stringify([r.error, was, i.width, i.height, i.targetAspectRatio, owns()])})`,
        !r.ok && names(r) === (named ? `'Item' (${id(i)}) is not quite as it was: its lock is now its own and no longer follows its component` : "") && (what === "its component locked otherwise by hand" || JSON.stringify([i.width, i.height, i.targetAspectRatio]) === was) && (what === "its lock its own" || owns() === (named || what === "locked again by hand")));
    }

    // A text of a fixed size, as high as the row that hugs what is beside it: words set back while its text style is still the
    // batch's leave the row as high as they were in that. A row that fills across is one whose own height is what is not back.
    for (const across of ["FIXED", "FILL"]) for (const [what, ops] of [["its style, then its words", (t: FakeNode) => [patch(t, { styles: { text: "Heading/H1" } }), { op: "setText", nodeId: id(t), text: "x" }]], ["its style", (t: FakeNode) => [patch(t, { styles: { text: "Heading/H1" } })]], ["its words", (t: FakeNode) => [{ op: "setText", nodeId: id(t), text: FOUR }]], ["its words, then its style", (t: FakeNode) => [{ op: "setText", nodeId: id(t), text: FOUR }, patch(t, { styles: { text: "Heading/H1" } })]]] as const) for (const typed of what === "its style, then its words" ? [false, true] : [false]) {
      const w = await scene(), column = w.layer("FRAME", "Column", { layoutMode: "VERTICAL" }, w.screen), t = text(w, w.screen, { auto: "NONE" }), beside = w.layer("FRAME", "Beside", { size: [30, 20] }), row = w.layer("FRAME", "Row", { layoutMode: "HORIZONTAL" }, column, [t, beside]);
      fixed(column, 200, 200); row.layoutSizingHorizontal = across; row.layoutSizingVertical = "HUG"; t.layoutAlign = "STRETCH";
      if (row.height !== 20 || t.height !== 20) throw new Error("not so to begin with: " + JSON.stringify([row.height, t.height]));
      const before = stateOf(w, page(w)), r = await w.api.applyWrites([...ops(t), ...(typed ? [waits(w, () => { (beside.resize as (w: number, h: number) => void)(30, 90); })] : []), w.bad] as WriteOp[]), off = diff(before, stateOf(w, page(w))), tall = Number(row.height), high = what === "its style, then its words" && !typed;
      ok(`[PUTBACK] a row (${across} across) that hugs beside a text that fills it, given ${what}${typed ? ", the other layer in it made higher by hand" : ""}: ${high ? "its height is named" : "nothing is said"} (${JSON.stringify([names(r), row.height, t.height, off.length])})`,
        names(r) === (high ? `the height of 'Row' (${id(row)}) could not be put back` : "") && (high ? tall > 20 : typed ? tall === 90 : off.length === 0));
    }

    {
      const w = await scene(), t = text(w, w.screen, { auto: "NONE" }), beside = w.layer("FRAME", "Beside", { size: [30, 20] }), inner = w.layer("FRAME", "Inner", { layoutMode: "HORIZONTAL" }, null, [t, beside]), outer = w.layer("FRAME", "Outer", { layoutMode: "HORIZONTAL" }, w.screen, [inner]);
      t.layoutAlign = "STRETCH";
      const r = await w.api.applyWrites([patch(t, { styles: { text: "Heading/H1" } }), { op: "setText", nodeId: id(t), text: "x" }, w.bad] as WriteOp[]);
      ok(`[PUTBACK] …and so is the height of a row that hugs that one (${JSON.stringify([names(r), inner.height, outer.height])})`, Number(outer.height) > 20 && names(r).split("; ").sort().join("; ") === ["Inner", "Outer"].map((x, i) => `the height of '${x}' (${id(i ? outer : inner)}) could not be put back`).join("; "));
    }

    // A layer hidden in an instance and shown again: an auto-layout beside it that fills was another size meanwhile, and no longer
    // says that it hugs, with every size as before.
    for (const [how, what] of [["free", ""], ["in a row", ""], ["free", "it hugged no more by hand"], ["free", "…before the batch hid anything"], ["free", "its component made fixed by hand"], ["free", "the instance sized"], ["free", "nothing hidden"]] as const) for (const which of ["Shape", "Deep"]) {
      const w = await scene(), main = w.layer("COMPONENT", "Item", { size: [200, 100], x: 900 }, w.pages.current), i = (main.createInstance as () => FakeNode)(), host = w.layer("FRAME", "Host", how === "free" ? { size: [380, 200] } : { layoutMode: "HORIZONTAL" }, w.screen);
      (i.resize as (w: number, h: number) => void)(200, 100);
      (host.appendChild as (n: FakeNode) => void)(i);
      const make = (): { shape: FakeNode; sub: FakeNode; deep: FakeNode } => { const deep = w.layer("FRAME", "Deep", { size: [30, 20] }), sub = w.layer("FRAME", "Sub", { layoutMode: "VERTICAL" }, null, [deep, w.layer("FRAME", "Other", { size: [20, 10] })]); return { shape: w.layer("FRAME", "Shape", { size: [50, 40] }), sub, deep }; };
      const its = make(), of = make();
      for (const x of [main, i]) { w.raw(x).layoutMode = "HORIZONTAL"; Object.assign(w.raw(x), { primaryAxisSizingMode: "FIXED", counterAxisSizingMode: "FIXED" }); }
      w.inInstance(its.shape, i, main); w.inInstance(its.sub, i, main);
      for (const n of [its.sub, of.sub]) Object.assign(w.raw(n), { width: 150, layoutGrow: 1, primaryAxisSizingMode: "FIXED", counterAxisSizingMode: "AUTO" });
      w.raw(of.sub).id = id(its.sub).replace(/^.*;/, ""); w.scene.nodes[id(of.sub)] = of.sub;
      const hide = its[which === "Shape" ? "shape" : "deep"], sizes = (): string => JSON.stringify([i, its.shape, its.sub, its.deep].map((n) => [n.x, n.y, n.width, n.height])), was = sizes();
      if (its.sub.counterAxisSizingMode !== "AUTO" || its.sub.width !== 150) throw new Error("not so to begin with: " + JSON.stringify([its.sub.counterAxisSizingMode, was]));
      if (which === "Deep") { const f = w.raw(its.deep); let v = f.visible; Object.defineProperty(f, "visible", { enumerable: true, configurable: true, get: () => v, set: (x: unknown) => { v = x as boolean; w.raw(its.sub).counterAxisSizingMode = "FIXED"; } }); } // measured so, though it is as wide all along
      const by = (): void => { w.raw(its.sub).counterAxisSizingMode = "FIXED"; };
      const hidden = patch(hide, { hidden: true }), name = patch(hide, { name: "Else", opacity: 0.5 });
      const ops = what === "it hugged no more by hand" ? [name, waits(w, by)] : what === "…before the batch hid anything" ? [waits(w, by), hidden] : what === "its component made fixed by hand" ? [hidden, waits(w, () => { w.raw(of.sub).counterAxisSizingMode = "FIXED"; })] : what === "the instance sized" ? [hidden, patch(i, { box: { w: 120, h: 80 } })] : what === "nothing hidden" ? [name] : [hidden];
      const r = await w.api.applyWrites([...ops, w.bad] as WriteOp[]), says = !what || what === "the instance sized";
      ok(`[PUTBACK] ${which} hidden in an instance ${how}${what ? ", " + what : ""}: ${says ? "what no longer hugs beside it is named" : "nothing is said"} (${JSON.stringify([r.error, was, sizes(), its.sub.counterAxisSizingMode])})`,
        sizes() === was && (its.sub.counterAxisSizingMode === "AUTO" ? what === "nothing hidden" && names(r) === "" : !says ? names(r) === "" : names(r).includes(`'Sub' (${id(its.sub)})`) || names(r) === `the layers in 'Item' (${id(i)}) could not all be put back in their place`));
    }
  },
}];

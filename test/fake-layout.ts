// How Figma lays layers out around a change, for the fake nodes of a world (test/harness/writes.ts treeWorld `layout`): an
// auto-layout places and sizes what is in its flow and hugs it, a frame moves and sizes the rest by their constraints, a
// group is the box of its layers (their x and y are the frame's, not the group's) and goes with its last one.
//
// A row that wraps is packed from its top left corner. A grid is only its rows and columns, each as large as the largest layer in it that has a size of its own.
//
// What it does that a kinder fake hides: a layer that stretches never gets smaller than MIN_SIDE, so a frame made too small
// for it and back leaves it wider than it was; a resize fixes both sides, and a text's box; auto-layout turned on hugs.
import type { FakeNode } from "./fake-figma.ts";

const MIN_SIDE = 1;
const isNode = (v: unknown): v is FakeNode => typeof v === "object" && v !== null;
const num = (n: FakeNode, k: string): number => { const v = n[k]; return typeof v === "number" ? v : 0; };
const kids = (n: FakeNode): readonly FakeNode[] => n.children ?? [];
const parentOf = (n: FakeNode): FakeNode | null => (isNode(n.parent) ? n.parent : null);
const isGroup = (n: FakeNode | null): boolean => n?.type === "GROUP" || n?.type === "BOOLEAN_OPERATION";
const flex = (n: FakeNode | null): boolean => n?.layoutMode === "HORIZONTAL" || n?.layoutMode === "VERTICAL" || n?.layoutMode === "GRID";
const SIDE = { x: { size: "width", sizing: "layoutSizingHorizontal", pull: "horizontal" }, y: { size: "height", sizing: "layoutSizingVertical", pull: "vertical" } } as const;
type Axis = keyof typeof SIDE;

export interface FakeLayout {
  /** `n`'s size, place or content changed */
  changed(n: FakeNode): void;
  resize(n: FakeNode, w: number, h: number): void;
  /** `n` left `from` */
  left(from: FakeNode): void;
}
/** `raw`: a node's own fields, behind the proxy a write goes through; `grow`: a text's box follows its words again. */
export function fakeLayout(raw: (n: FakeNode) => FakeNode, grow: (n: FakeNode) => void): FakeLayout {
  const put = (n: FakeNode, k: string, v: number): void => { raw(n)[k] = v; };
  const shift = (n: FakeNode, k: Axis, by: number): void => { put(n, k, num(n, k) + by); if (isGroup(n)) for (const c of kids(n)) shift(c, k, by); };
  const inFlow = (n: FakeNode): boolean => flex(parentOf(n)) && n.layoutPositioning !== "ABSOLUTE";
  const flows = (n: FakeNode): boolean => inFlow(n) && n.visible !== false; // one that is hidden takes no room, and nothing moves it

  const regroup = (g: FakeNode): void => {
    const all = kids(g);
    if (!all.length) return;
    const x = Math.min(...all.map((c) => num(c, "x"))), y = Math.min(...all.map((c) => num(c, "y")));
    put(g, "x", x); put(g, "y", y);
    put(g, "width", Math.max(...all.map((c) => num(c, "x") + num(c, "width"))) - x);
    put(g, "height", Math.max(...all.map((c) => num(c, "y") + num(c, "height"))) - y);
  };
  /** Give `n` a size, and what is in it the place and size that go with it. */
  const size = (n: FakeNode, w: number, h: number): void => {
    if (n.type === "TEXT" && n.textAutoResize === "WIDTH_AND_HEIGHT") return; // follows its words, whatever holds it
    if (n.type === "TEXT" && n.textAutoResize === "HEIGHT") h = num(n, "height");
    const was = { x: num(n, "width"), y: num(n, "height") }, to = { x: w, y: h };
    if (was.x === w && was.y === h) return;
    if (isGroup(n)) {
      for (const c of kids(n)) {
        const at = { x: num(c, "x"), y: num(c, "y") };
        size(c, was.x ? (num(c, "width") * w) / was.x : num(c, "width"), was.y ? (num(c, "height") * h) / was.y : num(c, "height"));
        for (const k of ["x", "y"] as const) if (was[k]) shift(c, k, num(n, k) + ((at[k] - num(n, k)) * to[k]) / was[k] - num(c, k));
      }
      regroup(n);
      return;
    }
    put(n, "width", w); put(n, "height", h);
    if (n.type === "TEXT") { if (was.x !== w) grow(n); return; }
    pull(n, kids(n).filter((c) => !inFlow(c)), was, to);
    if (flex(n)) arrange(n);
  };
  /** The constraints of `layers` as their frame goes from `was` to `to`. */
  const pull = (frame: FakeNode, layers: readonly FakeNode[], was: Record<Axis, number>, to: Record<Axis, number>): void => {
    for (const c of layers) {
      if (isGroup(c)) { pull(frame, kids(c), was, to); regroup(c); continue; }
      const how = isNode(c.constraints) ? c.constraints : {};
      const next = { x: num(c, "width"), y: num(c, "height") };
      for (const k of ["x", "y"] as const) {
        const by = to[k] - was[k], v = how[SIDE[k].pull];
        if (!by) continue;
        if (v === "MAX") put(c, k, num(c, k) + by);
        if (v === "CENTER") put(c, k, num(c, k) + by / 2);
        if (v === "STRETCH") next[k] = Math.max(MIN_SIDE, next[k] + by);
        if (v === "SCALE" && was[k]) { put(c, k, (num(c, k) * to[k]) / was[k]); next[k] = Math.max(MIN_SIDE, (next[k] * to[k]) / was[k]); }
      }
      size(c, next.x, next.y);
    }
  };
  /** Place the layers of an auto-layout, and size it when it hugs. */
  const arrange = (f: FakeNode): void => {
    if (f.layoutMode === "GRID") { cells(f); return; }
    if (f.layoutMode === "HORIZONTAL" && f.layoutWrap === "WRAP" && f.layoutSizingHorizontal !== "HUG") { lines(f); return; }
    const main: Axis = f.layoutMode === "VERTICAL" ? "y" : "x", cross: Axis = main === "x" ? "y" : "x";
    const pads = { x: [num(f, "paddingLeft"), num(f, "paddingRight")] as const, y: [num(f, "paddingTop"), num(f, "paddingBottom")] as const };
    const all = kids(f).filter(flows);
    const side = (c: FakeNode, k: Axis): number => num(c, SIDE[k].size), sizing = (c: FakeNode, k: Axis): unknown => c[SIDE[k].sizing];
    const gaps = num(f, "itemSpacing") * Math.max(0, all.length - 1);
    const hug = { x: sizing(f, "x") === "HUG", y: sizing(f, "y") === "HUG" };
    const fixed = all.filter((c) => sizing(c, main) !== "FILL").reduce((s, c) => s + side(c, main), 0);
    const want = { x: num(f, "width"), y: num(f, "height") };
    if (hug[main]) want[main] = pads[main][0] + pads[main][1] + gaps + all.reduce((s, c) => s + side(c, main), 0);
    if (hug[cross]) want[cross] = pads[cross][0] + pads[cross][1] + Math.max(0, ...(all.some((c) => sizing(c, cross) !== "FILL") ? all.filter((c) => sizing(c, cross) !== "FILL") : all).map((c) => side(c, cross)));
    for (const k of ["x", "y"] as const) want[k] = Math.max(MIN_SIDE, want[k]);
    if (want.x !== num(f, "width") || want.y !== num(f, "height")) {
      const was = { x: num(f, "width"), y: num(f, "height") };
      put(f, "width", want.x); put(f, "height", want.y);
      pull(f, kids(f).filter((c) => !inFlow(c)), was, want);
    }
    const inner = { x: want.x - pads.x[0] - pads.x[1], y: want.y - pads.y[0] - pads.y[1] };
    const filling = all.filter((c) => sizing(c, main) === "FILL").length;
    for (const c of all) {
      const to = { x: num(c, "width"), y: num(c, "height") };
      if (sizing(c, main) === "FILL" && !hug[main]) to[main] = Math.max(MIN_SIDE, (inner[main] - gaps - fixed) / filling);
      if (sizing(c, cross) === "FILL") to[cross] = Math.max(MIN_SIDE, inner[cross]);
      size(c, to.x, to.y);
    }
    const used = all.reduce((s, c) => s + side(c, main), 0) + gaps, spare = inner[main] - used;
    let at = pads[main][0] + (f.primaryAxisAlignItems === "CENTER" ? spare / 2 : f.primaryAxisAlignItems === "MAX" ? spare : 0);
    for (const c of all) {
      const over = inner[cross] - side(c, cross);
      shift(c, main, at - num(c, main));
      shift(c, cross, pads[cross][0] + (f.counterAxisAlignItems === "CENTER" ? over / 2 : f.counterAxisAlignItems === "MAX" ? over : 0) - num(c, cross));
      at += side(c, main) + num(f, "itemSpacing");
    }
  };
  /** A row that wraps: each line as tall as its tallest layer with a height of its own, one that fills as tall as its line. */
  const lines = (f: FakeNode): void => {
    const all = kids(f).filter(flows), left = num(f, "paddingLeft"), room = num(f, "width") - left - num(f, "paddingRight"), gap = num(f, "itemSpacing");
    const rows: FakeNode[][] = [];
    let used = 0;
    for (const c of all) {
      if (c.layoutSizingHorizontal === "FILL") size(c, Math.max(MIN_SIDE, room), num(c, "height"));
      const last = rows.at(-1), w = num(c, "width");
      if (last && used + gap + w <= room) { last.push(c); used += gap + w; } else { rows.push([c]); used = w; }
    }
    let at = num(f, "paddingTop");
    for (const row of rows) {
      const own = row.filter((c) => c.layoutSizingVertical !== "FILL"), tall = Math.max(MIN_SIDE, ...own.map((c) => num(c, "height")));
      let x = left;
      for (const c of row) {
        if (c.layoutSizingVertical === "FILL") size(c, num(c, "width"), tall);
        shift(c, "x", x - num(c, "x"));
        shift(c, "y", at + (f.counterAxisAlignItems === "CENTER" ? (tall - num(c, "height")) / 2 : f.counterAxisAlignItems === "MAX" ? tall - num(c, "height") : 0) - num(c, "y"));
        x += num(c, "width") + gap;
      }
      at += tall + num(f, "counterAxisSpacing");
    }
    const high = Math.max(MIN_SIDE, at + num(f, "paddingBottom") - (rows.length ? num(f, "counterAxisSpacing") : 0));
    if (f.layoutSizingVertical !== "HUG" || high === num(f, "height")) return;
    const was = { x: num(f, "width"), y: num(f, "height") };
    put(f, "height", high);
    pull(f, kids(f).filter((c) => !inFlow(c)), was, { x: was.x, y: high });
  };
  const cells = (f: FakeNode): void => {
    const all = kids(f).filter(flows);
    for (const [k, track] of [["x", "gridColumnAnchorIndex"], ["y", "gridRowAnchorIndex"]] as const) {
      const cell = (c: FakeNode): number => (typeof c[track] === "number" ? num(c, track) : 0), last = Math.max(0, ...all.map(cell));
      let at = 0;
      for (let i = 0; i <= last; i++) {
        const mine = all.filter((c) => cell(c) === i), fixed = mine.filter((c) => c[SIDE[k].sizing] !== "FILL");
        const of = Math.max(MIN_SIDE, ...(fixed.length ? fixed : mine).map((c) => num(c, SIDE[k].size)));
        for (const c of mine) {
          if (c[SIDE[k].sizing] === "FILL") size(c, k === "x" ? of : num(c, "width"), k === "y" ? of : num(c, "height"));
          shift(c, k, at - num(c, k));
        }
        at += of;
      }
    }
  };
  /** Everything above a change follows it. */
  const climb = (n: FakeNode): void => {
    for (let p = parentOf(n); p && p.type !== "PAGE" && p.type !== "SECTION"; p = parentOf(p)) { if (isGroup(p)) regroup(p); else if (flex(p)) arrange(p); }
  };
  return {
    changed(n) { if (flex(n)) arrange(n); climb(n); },
    resize(n, w, h) { size(n, w, h); climb(n); },
    left(from) { if (isGroup(from)) regroup(from); else if (flex(from)) arrange(from); climb(from); },
  };
}

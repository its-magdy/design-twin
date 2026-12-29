// How Figma lays layers out around a change, for the fake nodes of a world (test/harness/writes.ts treeWorld `layout`): an
// auto-layout places and sizes what is in its flow and hugs it, a frame moves and sizes the rest by their constraints, a
// group is the box of its layers (their x and y are the frame's, not the group's) and goes with its last one.
//
// A row that wraps is packed from its top left corner. A grid is only its rows and columns, each as large as the largest layer in it that has a size of its own.
//
// What it does that a kinder fake hides, each measured in Figma: a layer that stretches past its other edge is mirrored, and
// stays so once its frame is back; a text whose height its frame changes no longer follows its words; a resize fixes both
// sides, and a text's box; auto-layout turned on hugs; a layer that fills while its own side still says it hugs (set through
// the API) says so until its auto-layout gives it another size; a group or a boolean group fills too, and scales its layers.
// The layers in an instance follow a size its auto-layout gives it step by step, as those of a frame do, mirrored ones too, and are
// worked out from the component again when it is resized itself (a pixel more and back does it, measured in Figma). Step by step, a
// text there that wraps otherwise keeps its top; worked out again, it grows from the edge or middle it is aligned on (measured: one
// aligned on the bottom, two lines high in the component and one in the instance, then ends a line lower).
// Locked proportions: one that fills along one side has the other by them, and a resize locks a layer to its new size. An instance
// has its component's until then; from then on they are its own, and what its component is locked to does not reach it (measured), also
// where the numbers are the same: only its overrides tell.
// A frame that hugs is also as high as the words of a text of a fixed size that fills it, beside a layer that does not fill, ask. How
// high that is Figma works out as the words are set, not as a style is: words set back before their style is leave the old words as high
// as they were in the other style (measured).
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
  /** `n`, in an instance, is where it is now in a component as large as `main` */
  inside(n: FakeNode, main: { width: number; height: number }): void;
  /** the words of `n` were set */
  worded(n: FakeNode): void;
  /** `n`, an instance of `main`, is locked to the proportions that one is locked to, until it has its own */
  locks(n: FakeNode, main: FakeNode): void;
}
/** `raw`: a node's own fields, behind the proxy a write goes through; `grow`: a text's box follows its words again; `tall`: how high its words are at its width. */
export function fakeLayout(raw: (n: FakeNode) => FakeNode, grow: (n: FakeNode) => void, tall: (n: FakeNode) => number): FakeLayout {
  const put = (n: FakeNode, k: string, v: number): void => { raw(n)[k] = v; };
  const shift = (n: FakeNode, k: Axis, by: number): void => { put(n, k, num(n, k) + by); if (isGroup(n)) for (const c of kids(n)) shift(c, k, by); };
  /** The turn of `n`'s axis `k` (its matrix's own column), below 0 when it is mirrored along it: it then starts at its far edge. */
  const turned = (n: FakeNode, k: Axis): number => { const m = raw(n).relativeTransform; return Array.isArray(m) ? (m as number[][])[k === "x" ? 0 : 1]?.[k === "x" ? 0 : 1] ?? 1 : 1; };
  const mirror = (n: FakeNode, k: Axis): void => { const m = raw(n).relativeTransform as number[][], i = k === "x" ? 0 : 1; raw(n).relativeTransform = m.map((row) => row.map((v, j) => (j === i ? -v : v))); };
  /** Where `n` starts along `k`, mirrored or not. */
  const edge = (n: FakeNode, k: Axis): number => num(n, k) - (turned(n, k) < 0 ? num(n, SIDE[k].size) : 0);
  const inFlow = (n: FakeNode): boolean => flex(parentOf(n)) && n.layoutPositioning !== "ABSOLUTE";
  const flows = (n: FakeNode): boolean => inFlow(n) && n.visible !== false; // one that is hidden takes no room, and nothing moves it

  /** How `c` is sized along `k` in its auto-layout. */
  const sizing = (c: FakeNode, k: Axis): unknown => {
    if (!isGroup(c)) return c[SIDE[k].sizing];
    const p = parentOf(c);
    return p?.layoutMode !== "GRID" && ((p?.layoutMode === "VERTICAL") === (k === "y") ? c.layoutGrow === 1 : c.layoutAlign === "STRETCH") ? "FILL" : "FIXED";
  };
  /** The auto-layout gives `c`, which fills along the axes `on`, the size `to`. */
  const fill = (c: FakeNode, to: Record<Axis, number>, on: readonly Axis[]): void => {
    const lock = raw(c).targetAspectRatio as Record<Axis, number> | null | undefined, one = on.length === 1 ? on[0] : undefined;
    if (lock && one) { const by: Axis = one === "x" ? "y" : "x"; to = { ...to, [by]: (to[one] * lock[by]) / lock[one] }; }
    const other = (k: Axis): boolean => Math.abs(num(c, SIDE[k].size) - to[k]) > 0.001;
    const own = c.layoutMode === "VERTICAL" ? { x: "counterAxisSizingMode", y: "primaryAxisSizingMode" } : { x: "primaryAxisSizingMode", y: "counterAxisSizingMode" };
    for (const k of on) if (other(k) && (c.layoutMode === "HORIZONTAL" || c.layoutMode === "VERTICAL") && c[own[k]] === "AUTO") raw(c)[own[k]] = "FIXED";
    if (c.type === "TEXT" && on.includes("y") && on.includes("x")) size(c, to.x, num(c, "height")); // its words wrap first
    if (on.includes("y") && other("y")) unfollow(c);
    size(c, to.x, to.y);
  };
  const born = new Map<FakeNode, { at: Record<string, number>; main: Record<Axis, number> }>();
  let afresh = false;
  /** The layers of an instance as its component has them, at the size of the instance. */
  const again = (n: FakeNode): void => {
    const all = kids(n).filter((c) => bornIn(c)), main = all.map((c) => born.get(raw(c)) ?? born.get(raw(kids(c)[0] ?? c)))[0]?.main;
    if (!main) return;
    all.forEach(asBorn);
    afresh = true;
    try { pull(n, all.filter((c) => !inFlow(c)), main, { x: num(n, "width"), y: num(n, "height") }); if (flex(n)) arrange(n); } finally { afresh = false; }
  };
  const bornIn = (c: FakeNode): boolean => born.has(raw(c)) || (isGroup(c) && kids(c).some(bornIn));
  const asBorn = (c: FakeNode): void => {
    kids(c).forEach(asBorn);
    const b = born.get(raw(c));
    if (!b) { if (isGroup(c)) regroup(c); return; }
    for (const k of ["x", "y"] as const) if (turned(c, k) < 0) mirror(c, k);
    for (const [k, v] of Object.entries(b.at)) put(c, k, v);
  };

  const regroup = (g: FakeNode): void => {
    const all = kids(g);
    if (!all.length) return;
    const x = Math.min(...all.map((c) => edge(c, "x"))), y = Math.min(...all.map((c) => edge(c, "y")));
    put(g, "x", x); put(g, "y", y);
    put(g, "width", Math.max(...all.map((c) => edge(c, "x") + num(c, "width"))) - x);
    put(g, "height", Math.max(...all.map((c) => edge(c, "y") + num(c, "height"))) - y);
  };
  /** A text whose height is set from around it does not follow its words any more. */
  const unfollow = (n: FakeNode): void => { if (n.type === "TEXT" && n.textAutoResize === "HEIGHT") raw(n).textAutoResize = "NONE"; };
  /** Give `n` a size, and what is in it the place and size that go with it. */
  const size = (n: FakeNode, w: number, h: number): void => {
    if (n.type === "TEXT" && n.textAutoResize === "WIDTH_AND_HEIGHT") return; // follows its words, whatever holds it
    if (n.type === "TEXT" && n.textAutoResize === "HEIGHT") h = num(n, "height");
    const was = { x: num(n, "width"), y: num(n, "height") }, to = { x: w, y: h };
    if (was.x === w && was.y === h) return;
    if (isGroup(n)) {
      for (const c of kids(n)) {
        const at = { x: num(c, "x"), y: num(c, "y") };
        if (was.y !== h) unfollow(c);
        size(c, was.x ? (num(c, "width") * w) / was.x : num(c, "width"), was.y ? (num(c, "height") * h) / was.y : num(c, "height"));
        for (const k of ["x", "y"] as const) if (was[k]) shift(c, k, num(n, k) + ((at[k] - num(n, k)) * to[k]) / was[k] - num(c, k));
      }
      regroup(n);
      return;
    }
    put(n, "width", w); put(n, "height", h);
    if (n.type === "TEXT") {
      if (was.x === w) return;
      const top = num(n, "y");
      grow(n);
      if (!afresh && String(n.id).startsWith("I")) put(n, "y", top);
      return;
    }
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
        if ((v === "STRETCH" || v === "SCALE") && c.type === "TEXT") { if (c.textAutoResize === "WIDTH_AND_HEIGHT" && v === "STRETCH") continue; if (k === "y") unfollow(c); }
        if (v === "STRETCH") {
          // Its two edges keep their distance to the frame's, even past each other: it is then mirrored.
          const far = turned(c, k) < 0, start = edge(c, k), end = start + next[k] + by;
          if (far) put(c, k, end);
          if (end < start) mirror(c, k);
          next[k] = Math.max(0.01, Math.abs(end - start));
        }
        if (v === "SCALE" && was[k]) { put(c, k, (num(c, k) * to[k]) / was[k]); next[k] = Math.max(MIN_SIDE, (next[k] * to[k]) / was[k]); }
      }
      size(c, next.x, next.y);
    }
  };
  /** How high the words of a text of a fixed size are, as they were last set. */
  const asked = new Map<FakeNode, number>();
  const asks = (c: FakeNode): number => { const f = raw(c), had = asked.get(f); if (had !== undefined) return had; const v = tall(c); asked.set(f, v); return v; };
  /** Place the layers of an auto-layout, and size it when it hugs. */
  const arrange = (f: FakeNode, more = 3): void => {
    if (f.layoutMode === "GRID") { cells(f); return; }
    if (f.layoutMode === "HORIZONTAL" && f.layoutWrap === "WRAP" && f.layoutSizingHorizontal !== "HUG") { lines(f); return; }
    const main: Axis = f.layoutMode === "VERTICAL" ? "y" : "x", cross: Axis = main === "x" ? "y" : "x";
    const pads = { x: [num(f, "paddingLeft"), num(f, "paddingRight")] as const, y: [num(f, "paddingTop"), num(f, "paddingBottom")] as const };
    const all = kids(f).filter(flows);
    const side = (c: FakeNode, k: Axis): number => num(c, SIDE[k].size);
    const gaps = num(f, "itemSpacing") * Math.max(0, all.length - 1);
    const hug = { x: sizing(f, "x") === "HUG", y: sizing(f, "y") === "HUG" };
    const fixed = all.filter((c) => sizing(c, main) !== "FILL").reduce((s, c) => s + side(c, main), 0);
    const want = { x: num(f, "width"), y: num(f, "height") };
    // One that hugs does not while a layer in it fills: it stays as long as it is, and that layer takes what is left.
    if (hug[main] && !all.some((c) => sizing(c, main) === "FILL")) want[main] = pads[main][0] + pads[main][1] + gaps + all.reduce((s, c) => s + side(c, main), 0);
    if (hug[cross]) want[cross] = pads[cross][0] + pads[cross][1] + Math.max(0, ...(all.some((c) => sizing(c, cross) !== "FILL") ? all.filter((c) => sizing(c, cross) !== "FILL") : all).map((c) => side(c, cross)));
    if (hug.y && cross === "y" && all.some((c) => sizing(c, "y") !== "FILL")) for (const c of all) if (c.type === "TEXT" && c.textAutoResize === "NONE" && sizing(c, "y") === "FILL") want.y = Math.max(want.y, pads.y[0] + pads.y[1] + asks(c));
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
      if (sizing(c, main) === "FILL") to[main] = Math.max(MIN_SIDE, (inner[main] - gaps - fixed) / filling);
      if (sizing(c, cross) === "FILL") to[cross] = Math.max(MIN_SIDE, inner[cross]);
      fill(c, to, (["x", "y"] as const).filter((k) => sizing(c, k) === "FILL"));
    }
    // One that fills can be another height at its new width: what hugs it is laid out again.
    if (hug[cross] && more && all.some((c) => sizing(c, cross) !== "FILL") && Math.abs(Math.max(MIN_SIDE, pads[cross][0] + pads[cross][1] + Math.max(0, ...all.filter((c) => sizing(c, cross) !== "FILL" || (cross === "y" && c.type === "TEXT" && c.textAutoResize === "NONE")).map((c) => (sizing(c, cross) === "FILL" ? asks(c) : side(c, cross))))) - want[cross]) > 0.001) { arrange(f, more - 1); return; }
    if (more && filling && Math.abs(all.filter((c) => sizing(c, main) !== "FILL").reduce((s, c) => s + side(c, main), 0) - fixed) > 0.001) { arrange(f, more - 1); return; }
    if (hug[main] && more && !all.some((c) => sizing(c, main) === "FILL") && Math.abs(Math.max(MIN_SIDE, pads[main][0] + pads[main][1] + gaps + all.reduce((s, c) => s + side(c, main), 0)) - want[main]) > 0.001) { arrange(f, more - 1); return; }
    const used = all.reduce((s, c) => s + side(c, main), 0) + gaps, spare = inner[main] - used;
    let at = pads[main][0] + (f.primaryAxisAlignItems === "CENTER" ? spare / 2 : f.primaryAxisAlignItems === "MAX" ? spare : 0);
    for (const c of all) {
      const over = inner[cross] - side(c, cross);
      shift(c, main, at - edge(c, main));
      shift(c, cross, pads[cross][0] + (f.counterAxisAlignItems === "CENTER" ? over / 2 : f.counterAxisAlignItems === "MAX" ? over : 0) - edge(c, cross));
      at += side(c, main) + num(f, "itemSpacing");
    }
  };
  /** A row that wraps: each line as tall as its tallest layer with a height of its own, one that fills as tall as its line. */
  const lines = (f: FakeNode): void => {
    const all = kids(f).filter(flows), left = num(f, "paddingLeft"), room = num(f, "width") - left - num(f, "paddingRight"), gap = num(f, "itemSpacing");
    const rows: FakeNode[][] = [];
    let used = 0;
    for (const c of all) {
      if (sizing(c, "x") === "FILL") fill(c, { x: Math.max(MIN_SIDE, room), y: num(c, "height") }, ["x"]);
      const last = rows.at(-1), w = num(c, "width");
      if (last && used + gap + w <= room) { last.push(c); used += gap + w; } else { rows.push([c]); used = w; }
    }
    let at = num(f, "paddingTop");
    for (const row of rows) {
      const own = row.filter((c) => sizing(c, "y") !== "FILL"), tall = Math.max(MIN_SIDE, ...own.map((c) => num(c, "height")));
      let x = left;
      for (const c of row) {
        if (sizing(c, "y") === "FILL") fill(c, { x: num(c, "width"), y: tall }, ["y"]);
        shift(c, "x", x - edge(c, "x"));
        shift(c, "y", at + (f.counterAxisAlignItems === "CENTER" ? (tall - num(c, "height")) / 2 : f.counterAxisAlignItems === "MAX" ? tall - num(c, "height") : 0) - edge(c, "y"));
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
        const mine = all.filter((c) => cell(c) === i), fixed = mine.filter((c) => sizing(c, k) !== "FILL");
        const of = Math.max(MIN_SIDE, ...(fixed.length ? fixed : mine).map((c) => num(c, SIDE[k].size)));
        for (const c of mine) {
          if (sizing(c, k) === "FILL") fill(c, { x: k === "x" ? of : num(c, "width"), y: k === "y" ? of : num(c, "height") }, [k]);
          shift(c, k, at - edge(c, k));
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
    resize(n, w, h) { if (isNode(raw(n).targetAspectRatio)) raw(n).targetAspectRatio = { x: w, y: h }; size(n, w, h); again(n); climb(n); },
    worded(n) { asked.set(raw(n), tall(n)); },
    locks(n, main) {
      let own: unknown;
      Object.defineProperty(raw(n), "overrides", { enumerable: false, configurable: true, get: () => (own === undefined ? [] : [{ id: n.id, overriddenFields: ["height", "targetAspectRatio", "width"] }]), set: (v: unknown) => { Object.defineProperty(raw(n), "overrides", { enumerable: true, configurable: true, writable: true, value: v }); } });
      Object.defineProperty(raw(n), "targetAspectRatio", { enumerable: true, configurable: true, get: () => own ?? raw(main).targetAspectRatio ?? null, set: (v: unknown) => { own = v; } });
    },
    inside(n, main) { born.set(raw(n), { at: { x: num(n, "x"), y: num(n, "y"), width: num(n, "width"), height: num(n, "height") }, main: { x: main.width, y: main.height } }); },
    left(from) { if (isGroup(from)) regroup(from); else if (flex(from)) arrange(from); climb(from); },
  };
}

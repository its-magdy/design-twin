// What a batch moves beside what it sets (#527). An op keeps and puts back the fields it sets (patch.ts, keyed.ts,
// structure.ts…), but Figma moves more with them: a text grows from the edge or middle it is aligned on, a frame that is
// resized moves and sizes its layers by their constraints, a frame that hugs its content grows with it and moves the
// absolutely placed layers in it. Most of that comes back by itself once the fields are back, and some does not: a text
// that grew while it was fixed and shrinks while it hugs ends somewhere else, one aligned in the middle is rounded to a
// whole pixel each time it grows, and a layer that stretches is mirrored once its frame was too small for it, and stays so.
// So the place, turn and size of every layer a batch can move so are read before the op that can move it, and put back last, once every change
// of the batch is back and the file is laid out as it was (write-batch.ts restoreChanges). The same for what a designer
// set by hand inside an instance, which can go when the instance is given other properties.
//
// Only what is not Figma's to work out is read: a layer in an auto-layout's flow is placed by it, one that hugs or fills
// has no size of its own, a group is where its layers are, and a layer inside an instance is where its component has it.
//
// What the designer moved since stays (as in kept.ts): a layer goes back to `base`, which is how it was before the batch with
// each edit of theirs folded in as it is seen, so one made between two ops is there again whatever a later op does to that
// layer. Each reading is compared with the one before it. What Figma's own
// layout explains (the layer's frame changed size and its constraints follow, a text grew from its alignment: laidOut) is
// never anyone's edit, whoever changed the frame, so a layer the batch displaced is not taken for one the designer moved even
// when no op was known to reach it. What it does not explain is the op's when read across the op's own change, with nothing
// awaited in between (card-guard.ts stillAsShown, asLeft), and the designer's when read across an await (backFrom), or
// between two ops. Where neither can be told, the layer goes back and the reply says so (Held.unsure).
import { boundId, canonical, inFlow, isGroup, keptSentence, resizeTo, same, sizingField, meaning, quoted, unsaid } from "./kept";
import { keepText, ratioLost, type PatchTarget, type Restore } from "./patch";
import { inDocument, nodeById, removedWith } from "./node-lookup";
import { componentHolding, type MoveTarget } from "./structure";
import { followersOfMany, type FollowedSource } from "./sources";
import type { PatchSet } from "../../bridge/src/patch-spec.ts";
import { watchSides } from "./card-guard";
import { errMsg } from "./util";
import { RestoreStopped, type Note, type RestorePass } from "./write-batch";

/** How a layer is laid out, in its parent and of itself: what an op sets of it, and what Figma sets with that. */
const LAYOUT = ["layoutMode", "layoutWrap", "primaryAxisSizingMode", "counterAxisSizingMode", "strokesIncludedInLayout", "itemReverseZIndex", "itemSpacing", "counterAxisSpacing", "counterAxisAlignContent", "primaryAxisAlignItems", "counterAxisAlignItems",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;
const PLACED = ["layoutPositioning", "layoutGrow", "layoutAlign", "constraints", "minWidth", "maxWidth", "minHeight", "maxHeight"] as const;
/** …which say how a side is decided, as the layer's own sizing does (Around.sizedBy). */
const SIZED: readonly string[] = ["primaryAxisSizingMode", "counterAxisSizingMode", "layoutGrow", "layoutAlign"];
const PLACE_WORDS: Readonly<Record<string, string>> = { constraints: "constraints", minWidth: "size limits", maxWidth: "size limits", minHeight: "size limits", maxHeight: "size limits" };
/** Those of one layer, field by field: before the batch, as the last op on it left them, and the ones changed by hand since. */
interface Layout { /** none that a variable, or the component of an instance, decides */ keys: readonly string[]; /** …with what was changed by hand since */ base: unknown[]; after: readonly unknown[]; theirs: Set<string>; parent: BaseNode | null; /** its own auto-layout too, not only its place in its parent's */ whole: boolean }
/** The layers of one parent: before the batch, and as the last op on it left them. */
interface Order { base: readonly string[]; after: readonly string[]; theirs: boolean }

/** What one op can move, before it runs. Whatever is inside an instance, or in a main component with instances, is followed to
 *  the layers around those instances here (Around.reached), so an op names only the layers it changes itself. */
export interface Reach {
  /** layers whose own box can change */
  boxes?: readonly BaseNode[];
  /** frames, groups and pages that gain or lose a layer */
  into?: ReadonlyArray<BaseNode | null>;
  /** layers whose whole content can change (a variable mode) */
  under?: readonly BaseNode[];
  /** frames whose auto-layout changes: every layer in them can go elsewhere */
  laid?: readonly BaseNode[];
  /** variables and styles that get another value: every layer that follows one */
  sources?: readonly FollowedSource[];
  /** what the op sets of a layer that moves nothing around it */
  looks?: ReadonlyArray<readonly [SceneNode, readonly LookKey[]]>;
  /** instances whose hand-made changes can go with the op */
  hands?: readonly InstanceNode[];
  /** a layer that can leave a main component, with what was set by hand on it in each instance */
  leaves?: SceneNode;
}

/** The plain parts of a layer an op sets, in words. */
const LOOKS = { characters: "text", fills: "fill", strokes: "stroke", effects: "effects", opacity: "opacity", visible: "visibility", name: "name", cornerRadius: "corner radius" } as const;
type LookKey = keyof typeof LOOKS;
/** `n`'s `k` is its own: no variable, style, property or component decides it, which the batch can change too. */
function plain(n: SceneNode, k: LookKey): boolean {
  const link = k === "fills" || k === "strokes" || k === "effects" ? mode(n, k.slice(0, -1) + "StyleId") : "", refs = "componentPropertyReferences" in n ? n.componentPropertyReferences : null;
  return k in n && !link && !(k === "name" && n.type === "TEXT" && n.autoRename) && !boundId(n, k) && !(refs && getF(refs, k)) && outermost(n) === n;
}

const AXES = ["x", "y", "width", "height"] as const;
type Side = (typeof AXES)[number];
/** Beside them, `turn`: the four numbers of a layer's matrix that turn, mirror and skew it. */
const KEYS = [...AXES, "turn"] as const;
type Key = (typeof KEYS)[number];
type Turn = readonly [number, number, number, number];
const UNTURNED: Turn = [1, 0, 0, 1];
type Mode = "layoutSizingHorizontal" | "layoutSizingVertical";
/** Where a layer is and how big: a number, or null where Figma decides it. */
interface Box { at: Record<Side, number | null>; /** its x and y in its frame, whatever they are measured from */ x: number; y: number; /** null in an instance, where it is its component's */ turn: Turn | null; size: Size; modes: Record<Mode, unknown>; auto: unknown; parent: BaseNode | null; /** its auto-layout places it */ flows: boolean; /** the frame it is in, through its groups, and that one's size */ frame: BaseNode | null; room: Size | null; /** the layer its place is measured from, else its frame */ from: { n: SceneNode; size: Size; auto: unknown } | null }
interface Size { width: number; height: number }
/** One layer a batch can move: as it was before the batch, what it goes back to (that, with the designer's edits since) and
 *  as it last read; what the batch moved of it, and what the designer did. */
interface Held {
  n: SceneNode; was: Box; base: Box; after: Box;
  moved: Set<Key>;
  /** the designer's */
  theirs: Set<Key>;
  /** moved by the batch, or by hand while an op ran: which, could not be told */
  unsure: Set<Key>;
  /** an instance's side that changed with its component, as it read then: the designer's if it is not back once the component is */
  judge: Map<Key, Box>;
  /** a side its frame's own new size changed on the way (held STRETCH or SCALE) */
  pulled: Set<Key>;
  /** a text's resizing is the designer's */
  refitted?: boolean;
  /** it is in an instance, and always will be */
  part?: boolean;
  /** the ops that were done when it was last read */
  at: number;
  /** put back by a change, whose doing it was not told (owns): said */
  doubted: Set<Key>;
  /** the sides of its place they moved it along itself, not the layer it is measured from */
  dragged?: Set<Key>;
  /** put by hand in a frame the batch had sized: it is to be where it is now, whatever size that frame ends with */
  dropped?: boolean;
}
const blank = (n: SceneNode, now: Box, base: Box, at: number): Held => ({ n, was: now, base, after: now, moved: new Set<Key>(), theirs: new Set<Key>(), unsure: new Set<Key>(), judge: new Map<Key, Box>(), pulled: new Set<Key>(), doubted: new Set<Key>(), at });
/** What the designer did to a layer, seen across an await: not in `base` yet. */
interface Edit { h: Held; now: Box; /** …and as it read before */ then: Box; keys: readonly Key[]; /** put in another parent */ elsewhere: boolean; /** what it reads is what it goes back to: not changed by the batch yet */ whole: boolean; /** a text's resizing */ refit: boolean; /** a text no longer follows its words, as its frame is another height */ led: boolean; /** a size of it that Figma gives was `from` before */ from: Size | null; /** its frame is another size since the last reading */ moved: boolean }
/** A size only Figma gives, before the batch, and all it follows from: another size with the same around it is not back. */
interface Given { size: Size; basis: Basis; parent: BaseNode | null; /** its sides that fill */ fills: ReadonlyArray<"width" | "height">; own: readonly Own[] }
/** …apart: what the auto-layout it fills lays out, with the layer's own size among it, which is no reason for that size, and what its own does. */
interface Basis { own: string; around: readonly string[]; inside: readonly string[] }
/** What a layer says of itself along a side it fills: that it follows its words, or hugs what is in it. Figma takes it off as it
 *  gives the layer another size there, and does not set it again once the old size is back. */
interface Own { readonly k: "textAutoResize" | "primaryAxisSizingMode" | "counterAxisSizingMode"; /** before the batch */ readonly was: unknown; /** …with what was changed by hand since */ v: unknown; readonly side: "width" | "height"; /** as it last read, and how large the layer was along that side then */ after: unknown; at: number; theirs?: boolean }
function ownOf(n: SceneNode, fills: Given["fills"]): Own[] {
  if (!fills.length) return [];
  if (n.type === "TEXT") { const v = n.textAutoResize; const side = fills[fills.length - 1] as "width" | "height"; return v === "NONE" ? [] : [{ k: "textAutoResize", was: v, v, side, after: v, at: n[side] }]; }
  const way = mode(n, "layoutMode");
  if (way !== "HORIZONTAL" && way !== "VERTICAL") return [];
  return fills.map((side): Own => { const k = (way === "VERTICAL") === (side === "height") ? "primaryAxisSizingMode" : "counterAxisSizingMode", v = mode(n, k); return { k, was: v, v, side, after: v, at: "width" in n ? n[side] : 0 }; }).filter((o) => o.v === "AUTO");
}
/** What Figma takes off so. An await that itself sets something (a text style) can do that and have the old size back: then it is
 *  taken for that, and not for the designer's. */
const takenOff = (was: unknown, now: unknown): boolean => (was === "HEIGHT" && now === "NONE") || (was === "AUTO" && now === "FIXED");
/** A layer in an instance as it was: its matrix (or its place) and its size, none for one that an auto-layout places and sizes, and what it says of itself. */
type Lain = readonly [SceneNode, readonly number[], readonly Own[]];
/** An instance's lock: the proportions, and whether it was its own and not its component's (null: Figma does not say). It became its own
 *  by an op, or by hand. */
interface Lock { was: Vector; own: boolean | null; by?: "op" | "hand" }
function ownLock(n: InstanceNode): boolean | null {
  try { return n.overrides ? n.overrides.some((o) => o.id === n.id && (o.overriddenFields as readonly string[]).indexOf("targetAspectRatio") >= 0) : null; } catch { return null; }
}
/** A side along which an auto-layout in an instance hugged what is in it. Figma can take that off as another layer there is hidden,
 *  with each size as it was once that is shown again; set back, it would be an override. */
interface Fold { n: SceneNode; k: "primaryAxisSizingMode" | "counterAxisSizingMode"; by?: "op" | "hand" }
function foldsIn(p: SceneNode, out: Fold[] = []): Fold[] {
  if ("children" in p) for (const n of p.children) {
    if (flexes(n)) for (const k of ["primaryAxisSizingMode", "counterAxisSizingMode"] as const) if (mode(n, k) === "AUTO") out.push({ n, k });
    foldsIn(n, out);
  }
  return out;
}
/** The layers in an instance that its size moves and Figma does not always bring back with it (mirrored ones, #527), as they
 *  were. Nothing can be set on them: only the instance itself. */
interface Inside { size: Size; layers: readonly Lain[]; /** the ways to bring them back that were tried */ tries: number }
const BOTH = ["width", "height"] as const;
const lies = (n: SceneNode): number[] => { const m = "relativeTransform" in n ? n.relativeTransform : null; return [...(m ? [...m[0], ...m[1]] : [n.x, n.y]), n.width, n.height]; };
const apart = (a: readonly number[], b: readonly number[], j: number): boolean => Math.abs((a[j] as number) - (b[j] as number)) >= 0.01;
/** The sides of `n` that hold it at both edges, or scale it: along the others, its size is only what is in it. */
const holding = (n: SceneNode): readonly [boolean, boolean] => { const c = "constraints" in n ? n.constraints : null, both = (v: string | null): boolean => v === "STRETCH" || v === "SCALE"; return [both(c && c.horizontal), both(c && c.vertical)]; };
/** Whether `n` is not turned as it was, or not where it was along a side that holds it. */
function astray(n: SceneNode, was: readonly number[], now: readonly number[]): boolean {
  const held = holding(n), turn = was.length > 4;
  return was.some((_v, j) => apart(was, now, j) && ((turn && j < 6 && j !== 2 && j !== 5) || held[(turn ? j === 2 || j === 6 : j === 0 || j === 2) ? 0 : 1]));
}
/** The frame `n` is held in, through its groups. */
function roomOf(n: BaseNode): Size | null { let p = n.parent; while (p && isGroup(p)) p = p.parent; return p && "width" in p ? p : null; }
/** The id of the layer of the component that `n`, in an instance, is. */
const mainId = (n: SceneNode): string => n.id.slice(n.id.lastIndexOf(";") + 1);
/** How a component's layer lies, and how large the frame it is held in is. */
const stands = (m: BaseNode | null): number[] => { const r = m && roomOf(m); return m && r && "width" in m && "x" in m ? [...lies(m), r.width, r.height] : []; };
/** Whether `n`, in an instance, is where its component has it now, in a frame as large as it is there: that was changed meanwhile. */
function asMain(n: SceneNode, m: BaseNode | null): boolean {
  if (!m || !("constraints" in m) || !("constraints" in n)) return false;
  const p = roomOf(n), q = roomOf(m), a = lies(n), b = lies(m);
  if (!p || !q || a.length !== b.length || a.length < 5) return false;
  if ([0, 1, 3, 4].some((j) => apart(a, b, j))) return false;
  return ([["horizontal", "width", 2, 6], ["vertical", "height", 5, 7]] as const).every(([axis, side, x, w]) => {
    const by = m.constraints[axis], at = b[x] as number, size = b[w] as number, to = p[side] - q[side], s = p[side] / q[side];
    return by === "STRETCH" ? Math.abs((a[x] as number) - at) < 0.01 && Math.abs((a[w] as number) - size - to) < 0.01 : by !== "SCALE" || (Math.abs((a[x] as number) - at * s) < 0.01 && Math.abs((a[w] as number) - size * s) < 0.01);
  });
}
/** How far along a text's side a change of its size moves it: it grows from the edge or middle its words are aligned on. */
const grownFrom = (n: BaseNode, k: 0 | 1): number => { const how = n.type === "TEXT" ? (k ? n.textAlignVertical : n.textAlignHorizontal) : ""; return how === "BOTTOM" || how === "RIGHT" ? 1 : how === "CENTER" ? 0.5 : 0; };
/** Whether the component's layer `m` says where `n` is `now` along the side `k`, which holds it at one edge or in the middle, and
 *  not where it `was`: it was moved meanwhile. A text of another height there can be measured from the edge its words are aligned on. */
function movedInMain(n: SceneNode, m: BaseNode | null, was: readonly number[], now: readonly number[], k: 0 | 1): boolean {
  const p = roomOf(n), q = m && roomOf(m);
  if (!m || !("constraints" in m) || !p || !q) return false;
  const b = lies(m), x = was.length > 4 ? 2 + 3 * k : k, w = was.length - 2 + k, side = k ? "height" : "width", by = m.constraints[k ? "vertical" : "horizontal"];
  if (b.length !== was.length) return false;
  const at = (b[x] as number) + (by === "MAX" ? 1 : by === "CENTER" ? 0.5 : 0) * (p[side] - q[side]), grown = at + grownFrom(m, k) * ((b[w] as number) - (now[w] as number));
  const says = (v: number): boolean => [at, grown, Math.floor(grown), Math.ceil(grown)].some((y) => Math.abs(v - y) < 0.01);
  return says(now[x] as number) && !says(was[x] as number);
}
/** Whether Figma left a layer in `instance` elsewhere, or took off it that it follows its words or hugs what is in it. What was
 *  changed by hand meanwhile, there or in the component, is not that. `mains`: how the component's layers were before the batch. */
async function amiss(instance: InstanceNode, i: Inside, mains: ReadonlyMap<string, readonly number[]>): Promise<boolean> {
  for (const [n, was, own] of i.layers) {
    if (removedWith(n)) continue;
    const now = was.length ? lies(n) : [], gone = own.filter((o) => takenOff(o.was, getF(n, o.k)) && (handsIn(instance).get(n.id) || []).indexOf(o.k) < 0);
    if (!gone.length && was.every((_v, j) => !apart(was, now, j))) continue;
    const m = await nodeById(mainId(n)).catch(() => null), had = mains.get(mainId(n)), has = stands(m);
    if (removedWith(n)) continue;
    // Nobody changed that layer in the component: then nothing but words typed in it moves it.
    const kept = !!had && had.length > 0 && had.length === has.length && had.every((_v, j) => !apart(had, has, j));
    if (gone.some((o) => !m || mode(m, o.k) === o.was)) return true;
    if (!was.length) continue;
    if (astray(n, was, now) && (kept || !asMain(n, m))) return true;
    const held = holding(n), w = was.length - 2;
    if (sameSize(instance, i.size)) for (const k of [0, 1] as const) if (!held[k]) {
      const x = w === 6 ? 2 + 3 * k : k, by = (was[w + k] as number) - (now[w + k] as number), other = Math.abs(by) >= 0.01, from = grownFrom(n, k);
      if (other && n.type !== "TEXT") continue;
      if (Math.abs((now[x] as number) - (was[x] as number) - from * by) >= (other && from === 0.5 ? 1.01 : 0.01) && (kept || !movedInMain(n, m, was, now, k))) return true;
      if (other && kept && n.type === "TEXT" && n.textAutoResize === "NONE") return true; // no words make it another size
    }
  }
  return false;
}
function insideOf(p: BaseNode, out: Lain[] = []): Lain[] {
  const all = "children" in p && p.type !== "DOCUMENT" && p.type !== "PAGE" ? p.children : [], flow = flexes(p);
  for (const c of all) {
    if (isGroup(c)) { insideOf(c, out); continue; }
    if (flow && !("layoutPositioning" in c && c.layoutPositioning === "ABSOLUTE")) {
      if (mode(c, "layoutSizingHorizontal") !== "FILL" && mode(c, "layoutSizingVertical") !== "FILL") continue;
      const own = ownOf(c, BOTH);
      if (own.length) out.push([c, [], own]);
    } else if (holding(c).some((v) => v)) out.push([c, lies(c), ownOf(c, BOTH)]); else continue;
    insideOf(c, out);
  }
  return out;
}

const getF = (n: object, k: string): unknown => Reflect.get(n, k);
const layersOf = (n: BaseNode): readonly SceneNode[] => (n.type !== "INSTANCE" && n.type !== "DOCUMENT" && "children" in n ? n.children : []);
const mode = (n: BaseNode, k: string): unknown => (k in n ? getF(n, k) : undefined);
const idsIn = (n: BaseNode): string[] => ("children" in n ? n.children.map((c) => c.id) : []);
/** Whether the layers both lists have are in the same order. */
const sameOrder = (a: readonly string[], b: readonly string[]): boolean => {
  const inA = new Set(a), inB = new Set(b);
  return a.filter((x) => inB.has(x)).join() === b.filter((x) => inA.has(x)).join();
};
const flexes = (n: BaseNode): boolean => "layoutMode" in n && n.layoutMode !== "NONE";
/** Two numbers the same but for Figma's single precision. */
const near = (a: number | null, b: number | null): boolean => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.001);
const sameSize = (a: Size, b: Size): boolean => near(a.width, b.width) && near(a.height, b.height);
const fine = (v: number): number => Math.round(v * 100) / 100;
const depth = (n: BaseNode): number => { let d = 0; for (let p = n.parent; p; p = p.parent) d++; return d; };
const sameTurn = (a: Turn | null, b: Turn | null): boolean => !a || !b || a.every((v, i) => near(v, b[i] as number));
/** Whether `t` mirrors its layer along `side`: its place is then where its far edge is. */
const mirrored = (t: Turn | null, side: "width" | "height"): boolean => !!t && t[side === "width" ? 0 : 3] < 0;

/** The outermost of the groups `n` is in, or `n`: what an auto-layout places. */
function placed(n: SceneNode): SceneNode {
  let top: SceneNode = n;
  while (top.parent && isGroup(top.parent)) top = top.parent as SceneNode;
  return top;
}
/** The layers in the group `g`, through the groups in it, but for what is in `not`. */
function leavesOf(g: BaseNode, not: BaseNode | null = null): SceneNode[] {
  const out: SceneNode[] = [];
  for (const c of layersOf(g)) if (c !== not) { if (isGroup(c)) out.push(...leavesOf(c)); else out.push(c); }
  return out;
}
/** What the layers in one parent all have of it: it is in an instance, a group, an auto-layout, and the size of its frame. */
interface About { part: boolean; group: boolean; flexes: boolean; frame: BaseNode; room: Size | null }
/** …kept while many layers are read in one turn (together), as nothing changes then. */
let abouts: Map<BaseNode, About> | null = null;
function aboutOf(p: BaseNode): About {
  const had = abouts && abouts.get(p);
  if (had) return had;
  const group = isGroup(p), type = p.type, over = group || (type !== "INSTANCE" && type !== "PAGE") ? p.parent : null, up = over ? aboutOf(over) : null;
  const a: About = { part: type === "INSTANCE" || (!!up && up.part), group, flexes: flexes(p), frame: group && up ? up.frame : p, room: group ? up && up.room : "width" in p ? { width: p.width, height: p.height } : null };
  if (abouts) abouts.set(p, a);
  return a;
}
function together(read: () => void): void { abouts = new Map(); try { read(); } finally { abouts = null; } }
/** The group `g` fills its auto-layout along one of its sides, which scales the layers in it: a group has no sizing of its own to read. */
const groupFills = (g: BaseNode): boolean => mode(g, "layoutGrow") === 1 || mode(g, "layoutAlign") === "STRETCH";
/** …and `n` is in it. */
const scales = (n: SceneNode): boolean => { const top = placed(n); return top !== n && inFlow(top) && groupFills(top); };
/** …along `side`. */
const fillsAlong = (g: SceneNode, side: "width" | "height"): boolean => !!g.parent && ((mode(g.parent, "layoutMode") === "VERTICAL") === (side === "height") ? mode(g, "layoutGrow") === 1 : mode(g, "layoutAlign") === "STRETCH");
/** How far `now` is from what `was` is once the group it is in is scaled along `k`: as its own size says, or that of the layer it is measured from. */
function unscaled(was: Box, now: Box, k: Side): number {
  const side = k === "x" || k === "width" ? "width" : "height", a = was.at[k], b = now.at[k];
  const own = now.size[side] / was.size[side], other = was.from && now.from && was.from.n === now.from.n ? now.from.size[side] / was.from.size[side] : null;
  if (k === side) return other === null ? 0 : Math.abs(now.size[k] - was.size[k] * other);
  return a === null || b === null ? Infinity : Math.min(...[own, other === null ? own : other].map((s) => Math.abs(b - a * s)));
}
/** What `n`'s place is measured from: a layer in a group that an auto-layout places moves with the group, so only where it
 *  is beside another layer of it is its own. Null: from its frame. "flow": its layout's to give; "part": its component's, in
 *  an instance. `last`: the one it was measured from before, if that still says it, whatever the order of the layers. */
function beside(n: SceneNode, last: SceneNode | null = null, parent: BaseNode | null = n.parent): SceneNode | "flow" | "part" | null {
  let grouped = false; // most layers are straight in a frame: nothing around that says more
  if (parent) { const a = aboutOf(parent); if (a.part) return "part"; grouped = a.group; }
  if (!grouped) return parent && aboutOf(parent).flexes && !("layoutPositioning" in n && n.layoutPositioning === "ABSOLUTE") ? "flow" : null;
  const top = placed(n);
  if (!inFlow(top)) return null;
  if (last && last !== n && !removedWith(last) && placed(last) === top) return last;
  for (let a: SceneNode = n; a !== top; a = a.parent as SceneNode) {
    const other = leavesOf(a.parent as BaseNode, a)[0]; // not a group: its box follows its layers
    if (other) return other;
  }
  return "flow";
}
/** `n` as it is. Run on every layer an op can move, several times an op, and each read of a Figma node is a call into Figma: a
 *  field is read once. */
function readBox(n: SceneNode, last: Box | null = null): Box {
  const parent = n.parent;
  const from = beside(n, last && last.from && last.from.n, parent);
  const m = "relativeTransform" in n ? n.relativeTransform : null; // its x and y too
  const own = { x: m ? m[0][2] : n.x, y: m ? m[1][2] : n.y };
  const auto = n.type === "TEXT" ? n.textAutoResize : undefined;
  const width = n.width, height = n.height;
  const modes = { layoutSizingHorizontal: mode(n, "layoutSizingHorizontal"), layoutSizingVertical: mode(n, "layoutSizingVertical") };
  const bound: unknown = "boundVariables" in n ? n.boundVariables : undefined;
  const size = (k: "width" | "height", v: number): number | null => {
    const m = modes[sizingField(k)];
    return m === "FILL" || m === "HUG" || auto === "WIDTH_AND_HEIGHT" || (auto === "HEIGHT" && k === "height") || (typeof bound === "object" && bound !== null && getF(bound, k)) ? null : v;
  };
  const spot = (k: "x" | "y"): number | null => (from === "flow" || from === "part" ? null : from ? own[k] - from[k] : own[k]);
  return {
    ...own, at: { x: spot("x"), y: spot("y"), width: size("width", width), height: size("height", height) }, turn: m && from !== "part" ? [m[0][0], m[0][1], m[1][0], m[1][1]] : null, size: { width, height }, modes, auto, parent, flows: from === "flow",
    frame: parent && aboutOf(parent).frame, room: parent && aboutOf(parent).room,
    from: from && from !== "flow" && from !== "part" ? { n: from, size: { width: from.width, height: from.height }, auto: mode(from, "textAutoResize") } : null,
  };
}
const sameBox = (a: Box, b: Box, k: Key): boolean => k === "turn" ? sameTurn(a.turn, b.turn) : near(a.at[k], b.at[k]) && (k === "x" || k === "y" || a.modes[sizingField(k)] === b.modes[sizingField(k)]);

/** Set the parts `keys` of `n` to what `b` has. */
function put(n: SceneNode, b: Box, keys: readonly Key[]): void {
  const to = (k: "width" | "height"): number => { const v = b.at[k]; return keys.indexOf(k) >= 0 && v !== null ? v : n[k]; };
  resizeTo(n, { width: to("width"), height: to("height") });
  for (const k of ["width", "height"] as const) {
    const f = sizingField(k);
    if (keys.indexOf(k) >= 0 && b.modes[f] !== undefined && getF(n, f) !== b.modes[f] && (b.modes[f] !== "FILL" || inFlow(n))) Reflect.set(n, f, b.modes[f]);
  }
  if (n.type === "TEXT" && n.textAutoResize !== b.auto && keys.some((k) => k === "width" || k === "height")) n.textAutoResize = b.auto as TextNode["textAutoResize"];
  if (keys.indexOf("turn") >= 0 && b.turn && "relativeTransform" in n) n.relativeTransform = [[b.turn[0], b.turn[1], n.x], [b.turn[2], b.turn[3], n.y]];
  const from = beside(n, b.from && b.from.n);
  if (from !== "flow" && from !== "part") for (const k of ["x", "y"] as const) { const v = b.at[k]; if (keys.indexOf(k) >= 0 && v !== null) n[k] = from ? from[k] + v : v; }
}
const wordsOf = (keys: readonly Key[]): string[] => keys.map((k) => (k === "x" || k === "y" ? "position" : k === "turn" ? "rotation" : k)).filter((w, i, all) => all.indexOf(w) === i);

/** `n`'s constraints move or size it when its frame is resized. */
function pulled(n: SceneNode, axis?: "horizontal" | "vertical"): boolean {
  const c = "constraints" in n ? n.constraints : null;
  if (!c) return false;
  return axis ? c[axis] !== "MIN" : c.horizontal !== "MIN" || c.vertical !== "MIN";
}
/** A text whose box follows its words from another corner than its top left one. */
const drifts = (n: SceneNode): boolean => n.type === "TEXT" && (n.textAutoResize === "WIDTH_AND_HEIGHT" || n.textAutoResize === "HEIGHT") &&
  (n.textAlignHorizontal === "CENTER" || n.textAlignHorizontal === "RIGHT" || n.textAlignVertical === "CENTER" || n.textAlignVertical === "BOTTOM");
/** How a text whose box grew by `dw`, `dh` moves: from the edge or middle it is aligned on, turned as `t` has it. */
function growth(n: TextNode, dw: number, dh: number, t: Turn | null): { x: number; y: number } {
  const lx = -dw * (n.textAlignHorizontal === "CENTER" ? 0.5 : n.textAlignHorizontal === "RIGHT" ? 1 : 0);
  const ly = -dh * (n.textAlignVertical === "CENTER" ? 0.5 : n.textAlignVertical === "BOTTOM" ? 1 : 0);
  const [a, b, c, d] = t || UNTURNED;
  return { x: a * lx + b * ly, y: c * lx + d * ly };
}
/** The ways the place of `n`, turned as `t` has it, can follow its own size from `was` to `now`, none first. */
function shifts(n: SceneNode, was: Size, now: Size, k: "x" | "y", t: Turn | null): number[] {
  const dw = now.width - was.width, dh = now.height - was.height;
  if (near(dw, 0) && near(dh, 0)) return [0];
  if (n.type === "TEXT") return [0, growth(n, dw, dh, t)[k], growth(n, 0, dh, t)[k], growth(n, dw, 0, t)[k]];
  const d = k === "x" ? dw : dh; // a frame that hugs, or an instance: from the edge or middle its content is aligned on
  return [0, -d / 2, -d];
}
/** Whether all that turned `n` from `was` to `now` is its frame's new size, which mirrors a layer that stretches. `passing`: one
 *  the frame no longer has will do, as over a whole op. */
function mirroredBy(n: SceneNode, was: Box, now: Box, passing = false): boolean {
  const { turn: t, room } = was, { turn: u, room: to } = now;
  if (was.from || !t || !u || !room || !to || !("constraints" in n)) return false;
  const flips = (side: "width" | "height", axis: "horizontal" | "vertical"): boolean => n.constraints[axis] === "STRETCH" && (passing || !near(room[side], to[side]));
  const kept = (i: 0 | 1, j: 2 | 3): boolean => near(t[i], u[i]) && near(t[j], u[j]), turned = (i: 0 | 1, j: 2 | 3): boolean => near(t[i], -u[i]) && near(t[j], -u[j]);
  return (kept(0, 2) || (turned(0, 2) && flips("width", "horizontal"))) && (kept(1, 3) || (turned(1, 3) && flips("height", "vertical")));
}
/** Whether Figma's layout alone takes `n`'s `k` from `was` to `now`: its constraints with a new size of its frame, and
 *  its own size with its content. To the pixel Figma rounds by (`slack`: each time it grew). `grows`: its size is not one they gave it, from its middle or its far edge; exactly the same where nothing around it changed. */
function laidOut(n: SceneNode, was: Box, now: Box, k: Key, slack = 1, grows = true): boolean {
  if (k === "turn") return mirroredBy(n, was, now);
  const a = was.at[k], b = now.at[k];
  if (a === null || b === null) return false;
  const side = k === "x" || k === "width" ? "width" : "height";
  const before = was.room && now.room && !was.from ? was.room[side] : 0, by = was.room && now.room && !was.from ? now.room[side] - before : 0;
  // No edge of its frame holds a layer in an auto-layout's flow: a frame that hugs is another size because of it.
  const held = "constraints" in n && !now.flows ? n.constraints[side === "width" ? "horizontal" : "vertical"] : "MIN";
  const scaled = before > 0 ? (a * (before + by)) / before - a : 0;
  const is = (to: number): boolean => !near(to, a) && Math.abs(b - to) <= slack;
  if (k === "width" || k === "height") {
    if (near(by, 0) || (held !== "STRETCH" && held !== "SCALE")) return false;
    const to = Math.abs(a + (held === "STRETCH" ? by : scaled)); // past its other edge, it is mirrored
    const least = mode(n, k === "width" ? "minWidth" : "minHeight"), most = mode(n, k === "width" ? "maxWidth" : "maxHeight");
    return is(to) || (to < b && (b <= 1 || b === least)) || (to > b && b === most); // …or as far as it goes
  }
  if ((was.from && was.from.n) !== (now.from && now.from.n)) return false;
  if ((drifts(n) || (was.from && drifts(was.from.n))) && Math.abs(b - a) < slack) return true; // grown and back: rounded to the pixel on the way
  const pull = held === "MAX" ? by : held === "CENTER" ? by / 2 : held === "SCALE" ? scaled : held === "STRETCH" && mirrored(was.turn, side) ? by : 0;
  const others = was.from && now.from ? shifts(was.from.n, was.from.size, now.from.size, k, null) : [0];
  return (grows ? shifts(n, was.size, now.size, k, was.turn) : [0]).some((own) => others.some((other) => is(a + pull + own - other)));
}
/** Where the constraints of `n` have it from `was`, now that its frame is another size: as it was, in the frame as that was,
 *  along a side that mirrors it. Null: its frame's edges do not hold it. */
function followed(n: SceneNode, was: Box, room: Size): Box | null {
  const at = { ...was.at }, had = was.room, to = { ...room };
  if (!had || was.from || was.flows || !("constraints" in n)) return null;
  for (const [k, side, axis] of [["x", "width", "horizontal"], ["y", "height", "vertical"]] as const) {
    const by = room[side] - had[side], held = n.constraints[axis], place = at[k], size = at[side];
    if (held === "STRETCH" && size !== null && size + by < 0.01) { to[side] = had[side]; continue; }
    if (size !== null) at[side] = held === "STRETCH" ? size + by : held === "SCALE" ? (size * room[side]) / had[side] : size;
    if (place !== null) at[k] = held === "MAX" || (held === "STRETCH" && mirrored(was.turn, side)) ? place + by : held === "CENTER" ? place + by / 2 : held === "SCALE" ? (place * room[side]) / had[side] : place;
  }
  return { ...was, at, room: to };
}
/** Where `h` goes back to, as it is `now`: its base, as its constraints have that in a frame that is another size now (the
 *  designer's), and a text, or a layer measured from one, as far as that grew from there with words that are not the old ones. */
function goal(h: Held, now: Box): Box {
  const n = h.n;
  let b = (now.room && h.base.room && !now.flows && !now.from && !sameSize(now.room, h.base.room) && followed(n, h.base, now.room)) || h.base;
  if (n.type === "TEXT" && (now.auto === "WIDTH_AND_HEIGHT" || now.auto === "HEIGHT") && now.auto === b.auto) b = grown(n, b, now.size);
  if (!b.from || !now.from || b.from.n !== now.from.n || b.from.n.type !== "TEXT" || b.from.auto !== now.from.auto || (now.from.auto !== "HEIGHT" && now.from.auto !== "WIDTH_AND_HEIGHT") || sameSize(b.from.size, now.from.size)) return b;
  const g = growth(b.from.n, now.from.auto === "HEIGHT" ? 0 : now.from.size.width - b.from.size.width, now.from.size.height - b.from.size.height, null), { x, y } = b.at;
  return { ...b, at: { ...b.at, x: x === null ? null : x - g.x, y: y === null ? null : y - g.y } };
}
/** The text `n` from `b`, its box now as large as `size`. */
function grown(n: TextNode, b: Box, size: Size): Box {
  const g = growth(n, b.auto === "HEIGHT" ? 0 : size.width - b.size.width, size.height - b.size.height, b.turn), { x, y } = b.at;
  return near(g.x, 0) && near(g.y, 0) ? b : { ...b, size, at: { ...b.at, x: x === null ? null : x + g.x, y: y === null ? null : y + g.y } };
}

/** What the size Figma gives `n` follows from: its words, or what its auto-layout (one it fills: its frame's) lays out. A layer
 *  that fills is as large as there is room, so its size decides nothing. `known`: frames read already; `auto`: a text's resizing. */
function basisOf(n: SceneNode, known: Map<BaseNode, readonly string[]>, auto: unknown = mode(n, "textAutoResize")): Basis {
  const p = n.parent, tall = mode(n, "layoutSizingVertical") === "FILL", wide = mode(n, "layoutSizingHorizontal") === "FILL";
  const around = (tall || wide) && p ? laysOut(p, known) : [], room = around.length && p && "width" in p ? [wide ? fine(p.width) : "", tall ? fine(p.height) : ""].join() + "\n" : "";
  if (n.type === "TEXT") return { around, inside: [], own: room + canonical([!tall && auto === "HEIGHT" ? fine(n.width) : null, tall ? null : auto, n.characters, n.fontSize, n.fontName, n.lineHeight, n.letterSpacing]) };
  return { around, inside: laysOut(n, known), own: room + (mode(n, "layoutWrap") === "WRAP" ? fine(n.width) : "") }; // its rows are as wide as it is
}
/** Whether all the size of `n` follows from is as it was, but for the sizes of the layers `said` (by id) not to be back. */
function sameBasis(n: SceneNode, a: Basis, b: Basis, said: ReadonlySet<string>): boolean {
  const idOf = (v: string): string => v.slice(0, v.indexOf(" "));
  const alike = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((v, i) => { const w = y[i] as string; return v === w || (i > 0 && idOf(v) === idOf(w) && (idOf(v) === n.id || said.has(idOf(v)))); });
  return a.own === b.own && alike(a.around, b.around) && alike(a.inside, b.inside);
}
/** How `f` lays out what is in it, then each layer it does: its id and its size. */
function laysOut(f: BaseNode, known: Map<BaseNode, readonly string[]>): readonly string[] {
  const had = known.get(f);
  if (had !== undefined) return had;
  const out = [canonical(LAYOUT.map((k) => (SIZED.indexOf(k) >= 0 ? null : mode(f, k))))]; // not those: Figma changes them with a size it gives (Own)
  const fills = (c: SceneNode, side: "width" | "height"): boolean => (isGroup(c) ? fillsAlong(c, side) : mode(c, sizingField(side)) === "FILL");
  if (flexes(f)) for (const c of layersOf(f)) if (c.visible && inFlow(c)) out.push(c.id + " " + (fills(c, "width") ? "" : fine(c.width)) + " " + (fills(c, "height") ? "" : fine(c.height)));
  known.set(f, out);
  return out;
}

/** The layers one op can move, but for those around instances further off (Around.reached). A frame is walked once for the op, however many of its layers the op changes. */
class Finder {
  readonly found = new Set<SceneNode>();
  /** Layers that fill: their size is Figma's to give, and is only compared once all is back. */
  readonly filling = new Set<SceneNode>();
  private readonly walked = new Set<BaseNode>();
  private readonly climbed = new Set<BaseNode>();

  /** `n`'s own box can change: it, what is in it, and what its size moves around it. */
  box(n: BaseNode): void {
    if (n.type === "PAGE" || n.type === "DOCUMENT") return;
    if (!isGroup(n)) this.found.add(n);
    this.inside(n);
    this.around(n);
  }
  /** What a new size of `n` moves in it. */
  private inside(n: BaseNode): void {
    if (this.walked.has(n)) return;
    this.walked.add(n);
    this.resized(n, layersOf(n));
  }
  private resized(frame: BaseNode, layers: readonly SceneNode[]): void {
    for (const c of layers) {
      if (isGroup(frame)) { if (!isGroup(c)) this.found.add(c); this.inside(c); continue; }
      if (isGroup(c) && inFlow(c)) { if (groupFills(c)) this.scaled(c); continue; }
      if (inFlow(c)) { if (mode(c, "layoutSizingHorizontal") === "FILL" || mode(c, "layoutSizingVertical") === "FILL") { this.filling.add(c); this.inside(c); } continue; }
      if (isGroup(c)) { this.resized(frame, layersOf(c)); continue; } // a group's layers follow the frame's edges themselves
      if (!pulled(c)) continue;
      this.found.add(c);
      this.inside(c);
    }
  }
  /** The group `g` has another size: so has every layer in it. */
  private scaled(g: BaseNode): void { for (const c of layersOf(g)) if (isGroup(c)) this.scaled(c); else { this.found.add(c); this.inside(c); } }
  /** What a new size of `n` moves around it: a frame that hugs it, up to the first that does not. */
  around(n: BaseNode): void {
    for (let a = n, p = n.parent; p && p.type !== "PAGE" && p.type !== "DOCUMENT" && p.type !== "SECTION"; a = p, p = p.parent) {
      if (this.climbed.has(p)) return;
      this.climbed.add(p);
      if (isGroup(p)) {
        if (inFlow(placed(a as SceneNode))) this.all(p);
        continue;
      }
      if (!flexes(p)) return;
      const hugs = { layoutSizingHorizontal: mode(p, "layoutSizingHorizontal") === "HUG", layoutSizingVertical: mode(p, "layoutSizingVertical") === "HUG" };
      const main: Mode = mode(p, "layoutMode") === "VERTICAL" ? "layoutSizingVertical" : "layoutSizingHorizontal";
      // A row of a grid, or of a frame that wraps, is as tall as its tallest layer, whatever the size of the frame.
      const rows = mode(p, "layoutMode") === "GRID" || mode(p, "layoutWrap") === "WRAP";
      for (const c of layersOf(p)) {
        if (!inFlow(c)) continue;
        if (isGroup(c)) { if (groupFills(c)) this.scaled(c); else this.all(c); } // it moves as one, and is where its layers are
        else for (const k of ["layoutSizingHorizontal", "layoutSizingVertical"] as const) if (mode(c, k) === "FILL" && (k === main || rows || hugs[k])) { this.filling.add(c); this.inside(c); }
      }
      if (!hugs.layoutSizingHorizontal && !hugs.layoutSizingVertical) return;
      this.found.add(p);
      this.resized(p, layersOf(p).filter((c) => !inFlow(c)));
    }
  }
  /** Every layer straight in `n`, a group's being the ones in it. */
  all(n: BaseNode): void {
    for (const c of layersOf(n)) if (isGroup(c)) this.all(c); else this.found.add(c);
  }
  /** Everything below `n` can change: the texts that drift, the layers their frames pull and the instances. */
  under(n: BaseNode): void {
    const flow = flexes(n);
    for (const c of layersOf(n)) {
      // One that fills, and says it follows its words or hugs, may not say so any more after it.
      if (flow && (c.type === "TEXT" || flexes(c)) && inFlow(c) && (mode(c, "layoutSizingHorizontal") === "FILL" || mode(c, "layoutSizingVertical") === "FILL")) this.filling.add(c);
      if (c.type === "INSTANCE" || ((drifts(c) || pulled(c)) && !inFlow(c))) this.found.add(c);
      if ((drifts(c) || c.type === "INSTANCE") && isGroup(c.parent)) this.around(c);
      this.under(c);
    }
  }
}

/** The outermost instance `n` is in, or `n`: a layer inside an instance has its place from its component, so what a new size
 *  of it moves is around that instance. */
function outermost(n: BaseNode): BaseNode {
  let top = n;
  for (let p = n.parent; p; p = p.parent) if (p.type === "INSTANCE") top = p;
  return top;
}

// ---------------------------------------------------------------- what a designer set by hand inside an instance

/** The plain fields of an instance's layer that are set back as they were. */
const HAND_FIELDS: readonly string[] = ["visible", "opacity", "blendMode", "fills", "strokes", "strokeWeight", "strokeAlign", "effects", "cornerRadius", "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius",
  "itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
/** A field of an override in words. */
const HAND_WORDS: Readonly<Record<string, string>> = { characters: "text", styledTextSegments: "text formatting", fills: "fill", strokes: "stroke", visible: "visibility", componentProperties: "properties", width: "size", height: "size" };
interface Hand { id: string; name: string; fields: readonly string[]; on: SceneNode | null; text: Restore | null; chars: string | null; values: Array<[string, unknown]>; /** what it still had once the batch was done, then what the designer cleared since */ had: readonly string[]; cleared: readonly string[] }
interface Hands { instance: InstanceNode; list: Hand[] }

/** What is set by hand in `instance` now, field by field, by layer id. */
function handsIn(instance: InstanceNode): Map<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  try { for (const o of instance.overrides || []) out.set(o.id, o.overriddenFields); } catch { /* Figma cannot read them (a broken set) */ }
  return out;
}
async function readHands(instance: InstanceNode, at: readonly BaseNode[] | undefined): Promise<Hands> {
  const list: Hand[] = [];
  const ids = at ? at.map((n) => ";" + n.id) : null;
  for (const [id, fields] of handsIn(instance)) {
    if (id === instance.id || !fields.length || (ids && !ids.some((x) => (id + ";").indexOf(x + ";") >= 0))) continue;
    const n = await nodeById(id);
    const on = n && !n.removed && n.type !== "PAGE" && n.type !== "DOCUMENT" ? n : null;
    const x: Hand = { id, name: on ? on.name : id, fields: fields.slice(), on, text: null, chars: null, values: [], had: [], cleared: [] };
    list.push(x);
    if (!on) continue;
    x.values = HAND_FIELDS.filter((k) => k in on).map((k): [string, unknown] => [k, getF(on, k)]);
    if (on.type !== "TEXT") continue;
    x.chars = on.characters;
    // A font that does not load leaves the text to Figma: said if it does not come back by itself.
    try { x.text = await keepText(on); } catch { x.text = null; }
  }
  return { instance, list };
}
/** Put back what the instance no longer has of what was set by hand in it. */
async function handsBack(h: Hands, allowed: () => boolean, pass: RestorePass, kept: Note[], lost: string[]): Promise<void> {
  const { instance } = h;
  const check = (): boolean => { if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off"); return inDocument(instance); };
  const missing = (x: Hand): string[] => { const has = handsIn(instance).get(x.id) || []; return x.fields.filter((f) => has.indexOf(f) < 0 && x.cleared.indexOf(f) < 0); };
  for (const x of h.list) {
    if (!check()) return;
    if (!missing(x).length && !x.text) continue;
    const n = await nodeById(x.id);
    if (!check()) return;
    const who = "'" + x.name + "' in '" + instance.name + "' (" + instance.id + ")";
    if (n && !n.removed) {
      const gone = missing(x);
      if (x.text && n === x.on) {
        try { const said = await x.text.restore(allowed, pass); if (said.length) kept.push(keptSentence(who, said)); } catch (e) { if (e instanceof RestoreStopped) throw e; }
      } else if (n.type === "TEXT" && x.chars !== null && gone.indexOf("characters") >= 0) { try { n.characters = x.chars; } catch { /* said below */ } }
      if (!check()) return;
      if (gone.length) for (const [k, v] of x.values) if (gone.indexOf(k) >= 0 && v !== figma.mixed && k in n && !same(getF(n, k), v)) { try { Reflect.set(n, k, v); } catch { /* said below */ } }
    }
    const gone = missing(x).map((f) => HAND_WORDS[f] || f).filter((f, i, all) => all.indexOf(f) === i);
    if (gone.length) lost.push("what was set by hand on " + who + " could not all be put back: its " + gone.join(", "));
  }
}

// ---------------------------------------------------------------- what an op can move

const SIZE_TOKENS: readonly string[] = ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
/** Whether a patch can change the size of its layer, or of what is in it. */
function resizes(n: SceneNode, set: PatchSet): boolean {
  if (set.text !== undefined || set.runs || set.font || set.autoResize !== undefined || set.box || set.widthMode !== undefined || set.heightMode !== undefined || set.layout || set.props || set.hidden !== undefined || (set.styles && set.styles.text !== undefined)) return true;
  const tok = set.tokens || {};
  if (SIZE_TOKENS.some((k) => getF(tok, k) !== undefined)) return true;
  // A stroke takes room only where the auto-layout counts it.
  return (set.strokes !== undefined || Object.keys(tok).some((k) => k.indexOf("stroke") === 0)) && "strokesIncludedInLayout" in n && n.strokesIncludedInLayout === true;
}
const looksOf = (set: PatchSet): LookKey[] => (Object.keys(LOOKS) as LookKey[]).filter((k) => (k === "characters" ? set.text !== undefined || set.runs !== undefined : k === "visible" ? set.hidden !== undefined : k === "cornerRadius" ? set.radius !== undefined : set[k] !== undefined));
export function patchReach(targets: readonly PatchTarget[]): Reach {
  const boxes = targets.filter((t) => inDocument(t.node) && resizes(t.node, t.set));
  return { boxes: boxes.map((t) => t.node), laid: boxes.filter((t) => t.set.layout).map((t) => t.node), looks: targets.filter((t) => inDocument(t.node)).map((t) => [t.node, looksOf(t.set)] as const), hands: boxes.filter((t) => t.set.props && t.node.type === "INSTANCE").map((t) => t.node as InstanceNode) };
}
/** A layer moved. The frame it goes into can give it another variable mode, so what is in it counts too. */
export const moveReach = (m: MoveTarget): Reach => (inDocument(m.node) && inDocument(m.parent) ? { boxes: [m.node], into: [m.node.parent, m.parent], under: [m.node], leaves: m.node } : {});
/** The sources among `list` whose new value moves the layers that follow: not a colour, a paint or an effect. */
export const moving = (list: readonly FollowedSource[]): FollowedSource[] => list.filter((s) => ("variable" in s ? s.variable.resolvedType !== "COLOR" : "style" in s ? s.style.type === "TEXT" : false));
const sourceId = (s: FollowedSource): string => ("variable" in s ? s.variable.id : "style" in s ? s.style.id : s.component.id);

// ---------------------------------------------------------------- the batch's own record

/** How often an op reads all the layers it can move, at its changes and awaits. One on hundreds of layers would read them all
 *  hundreds of times: past this, each change reads its own layer, and all of them are read once the op is done. */
const FULL_READS = 12;

export class Around {
  private readonly held = new Map<SceneNode, Held>();
  private readonly hands = new Map<string, Hands>();
  private op: Held[] = [];
  /** How the layers the ops change are laid out, and the order of the layers in the parents they put one in or take one from. */
  private readonly layouts = new Map<SceneNode, Layout>();
  private readonly orders = new Map<BaseNode, Order>();
  /** …of the running op */
  private laying: SceneNode[] = [];
  private ordering: BaseNode[] = [];
  /** The layers whose size Figma gives. */
  private readonly given = new Map<SceneNode, Given>();
  /** …of the running op, those that say they follow what is in them */
  private saying: Array<readonly [SceneNode, Given]> = [];
  private readonly insides = new Map<InstanceNode, Inside>();
  /** How the layers of their components were before the batch, by id. */
  private readonly stood = new Map<string, readonly number[]>();
  /** Instances that could not be sized again as they were (reworked). */
  private readonly stuck = new Map<InstanceNode, Size & { modes: ReadonlyArray<readonly [string, unknown]> }>();
  /** The proportions each instance was locked to before the batch, or null. A resize, an op's or the put-back's, locks it to its new
   *  size, as an override of its own, which a plugin cannot take off alone. */
  private readonly locks = new Map<InstanceNode, Lock | null>();
  /** What hugged in each instance in which an op changes a layer, and those of the running op. */
  private readonly folds = new Map<InstanceNode, Fold[]>();
  private folding: Fold[][] = [];
  /** Groups that fill in which the designer changed something once the batch had begun. */
  private readonly touched = new Set<SceneNode>();
  /** How the layers in a group read before the reading under way. */
  private readonly earlier = new Map<SceneNode, Box>();
  /** What the designer did, seen in the reading under way. */
  private edits: Edit[] = [];
  /** The layers an op changes itself. */
  private readonly own = new Set<BaseNode>();
  /** What the ops set of a layer besides, before the batch; and what of it was changed by hand before the first op that sets
   *  it. That op puts it back to what it finds, as they left it, and does not know it is news (after it, kept.ts does). */
  private readonly looks = new Map<SceneNode, { was: Map<LookKey, unknown>; set: Set<LookKey>; theirs: LookKey[] }>();
  /** How many ops are done, and how many were when one last was that can move more than was read (what follows a variable, a
   *  mode, a style or a component): a layer not read since then can be other than it read by the batch's own doing. */
  private ran = 0;
  private loose = 0;
  /** The running op has changed something: more can come after it (a style's font, and the frames that hug the text). */
  private begun = false;
  private wide = false;
  /** An await that itself set something is just over: what follows that is the op's. */
  private setting = false;
  private reads = 0;
  /** The instances that follow a component an op changed. */
  private readonly following = new Set<BaseNode>();
  /** …and the component of each that is in no other instance. */
  private readonly mains = new Map<BaseNode, ComponentNode>();
  /** What could not be read, in words. */
  private readonly blind = new Set<string>();
  private walked: Map<string, ReadonlySet<string>> | null = null;
  /** Every variable and style the batch gives another value (writes.ts): who follows them is looked for once, for all. */
  sources: () => readonly FollowedSource[] = () => [];

  /** The layers that follow `s`. One bound to it by an earlier op of the batch is not among them, and was read then. */
  private async followers(s: FollowedSource): Promise<BaseNode[]> {
    let ids = this.walked ? this.walked.get(sourceId(s)) : undefined;
    if (!ids) {
      const all = [s, ...(this.walked ? [] : moving(this.sources()))];
      const walked = this.walked || new Map<string, ReadonlySet<string>>();
      const sets = await followersOfMany(all, (m) => { this.blind.add(m); });
      all.forEach((x, i) => { walked.set(sourceId(x), sets[i] || new Set<string>()); });
      this.walked = walked;
      ids = walked.get(sourceId(s)) || new Set<string>();
    }
    const out: BaseNode[] = [];
    const seen = new Set<string>();
    for (const x of ids) {
      const id = x.charAt(0) === "I" ? x.slice(1).split(";")[0] as string : x; // an instance's layer: the outermost instance
      if (seen.has(id)) continue;
      seen.add(id);
      const n = await nodeById(id);
      if (n) out.push(n);
    }
    return out;
  }
  /** The outermost instances with an instance of `main` in them, or that are one. Asked again by each op: one before it can
   *  have swapped an instance to it. */
  private async instancesOf(main: ComponentNode | null): Promise<InstanceNode[]> {
    const found = new Set<InstanceNode>();
    if (main && !main.remote) try { for (const i of await main.getInstancesAsync()) if (inDocument(i)) { const top = outermost(i) as InstanceNode; found.add(top); if (top === i) this.mains.set(i, main); } } catch (e) {
      this.blind.add("the instances of '" + main.name + "' could not be read (" + errMsg(e) + ")");
    }
    return [...found];
  }
  /** `from`, each as what is around it sees it: the instance it is in, then every instance of the component it is in, and so
   *  on while one of those is in a component itself. */
  private async reached(from: readonly BaseNode[]): Promise<Set<BaseNode>> {
    const all = new Set<BaseNode>(), mains = new Set<ComponentNode>();
    const add = (n: BaseNode): void => { if (inDocument(n)) all.add(outermost(n)); };
    from.forEach(add);
    for (const n of all) {
      const main = inDocument(n) ? componentHolding(n) : null;
      if (!main || mains.has(main)) continue;
      mains.add(main);
      for (const i of await this.instancesOf(main)) { add(i); this.following.add(i); }
    }
    return all;
  }

  /** Before an op runs: what it can move is read (what the designer moved since the last op that could, told from it). */
  async before(r: Reach): Promise<void> {
    const roots = [...(r.boxes || []), ...(r.under || [])];
    for (const p of r.into || []) if (p && inDocument(p) && p.type !== "PAGE" && p.type !== "DOCUMENT" && p.type !== "SECTION") roots.push(p);
    for (const s of moving(r.sources || [])) roots.push(...await this.followers(s));
    if (moving(r.sources || []).length) for (const n of this.own) roots.push(n); // an earlier op can have bound one to it
    const hands: Array<readonly [InstanceNode, SceneNode | null]> = (r.hands || []).map((i) => [i, null] as const);
    if (r.leaves && inDocument(r.leaves)) for (const i of await this.instancesOf(componentHolding(r.leaves.parent))) hands.push([i, r.leaves]);
    for (const [i, at] of hands) {
      const key = i.id + " " + (at ? at.id : "");
      if (!this.hands.has(key) && inDocument(i)) this.hands.set(key, await readHands(i, at ? [at] : undefined));
    }
    const all = await this.reached(roots);
    // Nothing is awaited from here on.
    this.wide = !!(r.under || []).length || !!(r.sources || []).length || !!(r.hands || []).length || all.size > new Set(roots.filter(inDocument).map(outermost)).size;
    const f = new Finder();
    // One that Figma does not let be read (it throws) never stops the op: it is said if the batch then fails.
    const around = (n: BaseNode, find: () => void): void => { if (inDocument(n)) this.guard(n, find); };
    for (const n of all) around(n, () => { f.box(n); });
    for (const n of r.under || []) around(n, () => { f.under(n); });
    for (const n of r.laid || []) around(n, () => { f.all(n); });
    this.op = [];
    this.reads = 0;
    for (const n of r.boxes || []) this.own.add(n);
    for (const [n, keys] of r.looks || []) {
      const l = this.looks.get(n);
      if (l && inDocument(n)) this.guard(n, () => { for (const k of keys) if (l.was.has(k) && !l.set.has(k)) { l.set.add(k); if (!same(meaning(getF(n, k)), l.was.get(k))) l.theirs.push(k); } });
    }
    this.laying = [];
    const boxes = new Set((r.boxes || []) as readonly SceneNode[]), inLaid = (r.laid || []).flatMap((n) => (inDocument(n) ? [...layersOf(n)] : []));
    for (const n of new Set([...boxes, ...inLaid])) if (inDocument(n) && !isGroup(n) && outermost(n) === n) this.guard(n, () => { this.readLayout(n, boxes.has(n)); this.laying.push(n); });
    this.ordering = [];
    for (const p of new Set(r.into || [])) if (p && inDocument(p)) this.guard(p, () => {
      const o = this.orders.get(p), now = idsIn(p);
      if (!o) this.orders.set(p, { base: now, after: now, theirs: false }); else this.reordered(o, now);
      this.ordering.push(p);
    });
    // The ones the designer changed too, whatever the op is known to move: what they do next is told from it.
    // In an instance a layer is its component's to place and size, but for one an op sizes itself: its size alone, from then on.
    const own = (r.boxes || []).filter((n): n is SceneNode => inDocument(n) && outermost(n) !== n);
    for (const h of this.held.values()) if ((h.theirs.size || h.part) && inDocument(h.n) && (h.theirs.size || all.has(outermost(h.n)))) own.push(h.n);
    together(() => { for (const n of new Set<SceneNode>([...[...f.found].filter((x) => outermost(x) === x), ...[...f.filling].filter((x) => this.held.has(x)), ...own])) {
      let h = this.held.get(n);
      if (h) this.look(h, "await");
      else this.guard(n, () => { const now = readBox(n), part = outermost(n) !== n; h = { ...blank(n, now, this.ran && !part ? { ...now, room: this.roomOf(now) } : now, this.ran), part }; this.held.set(n, h); });
      if (h) this.op.push(h);
    } });
    this.fold();
    const known = new Map<BaseNode, readonly string[]>();
    this.saying = [...new Set([...f.filling, ...f.found])].flatMap((n) => { const g = this.given.get(n); return g && g.own.length ? [[n, g] as const] : []; });
    this.says(this.saying, true);
    for (const n of new Set([...f.filling, ...this.op.filter((h) => h.after.at.width === null || h.after.at.height === null).map((h) => h.n)])) if (!this.given.has(n) && outermost(n) === n) this.guard(n, () => {
      const h = this.held.get(n), fills = (["width", "height"] as const).filter((k) => (h ? h.was.modes[sizingField(k)] : mode(n, sizingField(k))) === "FILL");
      const g: Given = { size: h ? h.was.size : { width: n.width, height: n.height }, basis: basisOf(n, known), parent: n.parent, fills, own: ownOf(n, fills) };
      this.given.set(n, g);
      if (g.own.length) this.saying.push([n, g]);
    });
    for (const n of new Set([...f.found, ...f.filling, ...[...boxes].filter(inDocument)])) if (n.type === "INSTANCE" && !this.locks.has(n) && outermost(n) === n) this.guard(n, () => { const v = n.targetAspectRatio; this.locks.set(n, v ? { was: { x: v.x, y: v.y }, own: ownLock(n) } : null); });
    this.relocked("hand");
    // Nothing else of a layer in an instance is read: Figma gives it.
    this.folding = [];
    for (const n of new Set([...boxes].filter((b) => inDocument(b) && outermost(b) !== b).map((b) => outermost(b) as InstanceNode))) this.guard(n, () => {
      let l = this.folds.get(n);
      if (!l) this.folds.set(n, l = foldsIn(n));
      this.folding.push(l);
    });
    this.unfolded("hand", this.folding);
    for (const n of new Set([...f.found, ...f.filling])) if (n.type === "INSTANCE" && !this.insides.has(n) && outermost(n) === n) this.guard(n, () => {
      const h = this.held.get(n);
      // One of a size of its own, that nothing around it or in it gives another, is worked out again with the size it is put back to.
      if (h && !f.filling.has(n) && [h.was.modes.layoutSizingHorizontal, h.was.modes.layoutSizingVertical].every((m) => m !== "FILL" && m !== "HUG") && !this.own.has(n) && !this.following.has(n) && !isGroup(n.parent) && !pulled(n)) return;
      this.insides.set(n, { size: h ? h.was.size : { width: n.width, height: n.height }, layers: insideOf(n), tries: 0 });
    });
    watchSides({ still: (on) => { this.read(on, "await"); }, left: (on) => { this.read(on, "change"); }, back: (on, sets) => { this.setting = sets; this.read(on, "await"); this.setting = false; } });
  }
  /** The size the frame of a layer that reads `now` goes back to. */
  private roomOf(now: Box): Size | null {
    const f = this.held.get(now.frame as SceneNode), g = this.given.get(now.frame as SceneNode);
    return now.room && (f ? (sameSize(f.after.size, now.room) ? f.base.size : now.room) : g ? g.size : now.room);
  }
  /** Before the first op: what any of them is known to move, so that each layer is read as it was before the batch, not as an
   *  earlier op left it. What only an op itself can tell is read before that one. */
  async first(all: readonly Reach[]): Promise<void> {
    const of = <T>(f: (r: Reach) => readonly T[] | undefined): T[] => all.flatMap((r) => [...(f(r) || [])]);
    await this.before({ boxes: of((r) => r.boxes), into: of((r) => r.into), under: of((r) => r.under), laid: of((r) => r.laid), sources: of((r) => r.sources) });
    watchSides(null);
    this.op = [];
    // What the designer changes while this waits, the first op finds (before).
    const parts = new Set([...this.insides.values()].flatMap((i) => i.layers.filter(([n]) => !removedWith(n)).map(([n]) => mainId(n))));
    await Promise.all([...parts].map(async (x) => { try { this.stood.set(x, stands(await nodeById(x))); } catch { /* it is judged by what it is then */ } }));
    for (const [n, keys] of of((r) => r.looks)) if (inDocument(n)) this.guard(n, () => {
      const l = this.looks.get(n) || { was: new Map<LookKey, unknown>(), set: new Set<LookKey>(), theirs: [] };
      this.looks.set(n, l);
      for (const k of keys) if (!l.was.has(k) && plain(n, k)) l.was.set(k, meaning(getF(n, k)));
    });
  }
  /** The op is done. */
  done(): void {
    watchSides(null);
    this.ran++;
    if (this.wide) this.loose = this.ran;
    together(() => { for (const h of this.op) this.look(h, "op"); });
    this.says(this.saying, false);
    this.saying = [];
    this.begun = false;
    this.relocked("op");
    this.unfolded("op", this.folding);
    this.folding = [];
    for (const n of this.laying) { const l = this.layouts.get(n); if (l && inDocument(n)) this.guard(n, () => { l.after = l.keys.map((k) => getF(n, k)); }); }
    for (const p of this.ordering) { const o = this.orders.get(p); if (o && inDocument(p)) this.guard(p, () => { o.after = idsIn(p); }); }
    for (const h of this.hands.values()) if (inDocument(h.instance)) this.guard(h.instance, () => {
      const has = handsIn(h.instance);
      for (const x of h.list) {
        x.had = has.get(x.id) || [];
        if (x.text && x.on && inDocument(x.on)) x.text.settle();
      }
    });
    this.op = [];
  }

  /** Which of the instances the running op changes itself has a lock of its own now, and by whose doing. */
  private relocked(by: "op" | "hand", all = false): void {
    for (const [n, l] of this.locks) if (l && l.own === false && !l.by && (all || (this.own.has(n) && this.op.some((h) => h.n === n))) && inDocument(n) && ownLock(n)) l.by = by;
  }
  /** …and what in the instances it changes a layer of no longer hugs. */
  private unfolded(by: "op" | "hand", lists: Iterable<Fold[]>): void {
    for (const l of lists) for (const f of l) if (!f.by) try { if (getF(f.n, f.k) !== "AUTO") f.by = by; } catch { /* gone: nothing is said of it (folded) */ }
  }
  /** Those that still do not, but for what the designer, or the component, has so. */
  private async folded(pass: RestorePass, wry: readonly InstanceNode[]): Promise<SceneNode[]> {
    const out = new Set<SceneNode>();
    for (const [top, l] of this.folds) if (inDocument(top) && wry.indexOf(top) < 0) for (const { n, k, by } of l) {
      if (by === "hand" || removedWith(n) || !flexes(n) || getF(n, k) === "AUTO") continue;
      const side = (mode(n, "layoutMode") === "VERTICAL") === (k === "primaryAxisSizingMode") ? "height" : "width", said = pass.kept.get(n), h = this.held.get(n);
      if ((said && said.has(side)) || (h && h.theirs.has(side)) || (!this.own.has(n) && (handsIn(top).get(n.id) || []).indexOf(k) >= 0)) continue;
      const m = await nodeById(mainId(n)).catch(() => null);
      if (!removedWith(n) && (!m || mode(m, k) === "AUTO")) out.add(n);
    }
    return [...out];
  }
  /** How `n` is laid out, read once before the batch (`whole`: its own auto-layout too), then what was changed by hand since. */
  private readLayout(n: SceneNode, whole: boolean): void {
    const l = this.layouts.get(n);
    if (l) this.byHand(n, l);
    if (l && (l.whole || !whole)) return;
    const bound = { boundVariables: mode(n, "boundVariables") }; // read once for all of them
    const keys = [...(whole && n.type !== "INSTANCE" ? LAYOUT : []), ...PLACED].filter((k) => k in n && !boundId(bound, k));
    const now = keys.map((k) => getF(n, k)), had = (k: string, v: unknown): unknown => { const i = l ? l.keys.indexOf(k) : -1; return l && i >= 0 ? l.base[i] : v; };
    this.layouts.set(n, { keys, base: keys.map((k, i) => had(k, now[i])), after: now, theirs: l ? l.theirs : new Set<string>(), parent: l ? l.parent : n.parent, whole });
  }
  /** What was changed by hand of how `n` is laid out since the last op on it. */
  private byHand(n: SceneNode, l: Layout): void { l.after = l.keys.map((k, i) => { const now = getF(n, k); if (!same(now, l.after[i]) && !boundId(n, k) && !(this.held.has(n) && SIZED.indexOf(k) >= 0)) { l.theirs.add(k); l.base[i] = now; } return now; }); }
  /** …and of the order of its layers: beside a move of the batch's, where each belongs cannot be told. */
  private reordered(o: Order, now: readonly string[]): void {
    if (sameOrder(o.after, now)) return;
    if (sameOrder(o.base, o.after)) o.base = now; else o.theirs = true;
    o.after = now;
  }

  /** The op's layers read again, before or after a change of `on` or an await. */
  private read(on: object, across: "change" | "await"): void {
    if (across === "change" || this.setting) this.begun = true;
    let list: readonly Held[] = this.op, saying: ReadonlyArray<readonly [SceneNode, Given]> = this.saying;
    if (this.reads < FULL_READS) this.reads++;
    else { const h = this.held.get(on as SceneNode); list = h ? [h] : []; saying = saying.filter(([n]) => n === on); }
    this.says(saying, across === "await", this.setting && !removedWith(on as SceneNode) && (on as SceneNode).type === "TEXT" ? this.shaken(on as TextNode) : null);
    together(() => { for (const h of list) this.look(h, across); });
    this.fold();
  }
  /** What a text's new look can make another size and back within one await: itself and, where it follows its words, every layer
   *  of the auto-layouts it is in. */
  private shaken(t: TextNode): (n: SceneNode) => boolean {
    const h = this.held.get(t), auto = h ? h.after.auto : t.textAutoResize;
    let top: BaseNode = t;
    if (auto === "HEIGHT" || auto === "WIDTH_AND_HEIGHT") for (let p = t.parent; p && (isGroup(p) || flexes(p)); p = p.parent) top = p;
    return (n) => { for (let p: BaseNode | null = n; p; p = p.parent) if (p === top) return true; return false; };
  }
  /** What layers that fill say of themselves, read again. Figma takes it off only with another size: else, across an await, they
   *  did, on any but the ones `styled` answers for: what the await itself can have made another size and back (shaken). */
  private says(list: ReadonlyArray<readonly [SceneNode, Given]>, hand: boolean, styled: ((n: SceneNode) => boolean) | null = null): void {
    for (const [n, g] of list) if (g.own.length && !removedWith(n)) this.guard(n, () => { for (const o of g.own) {
      const v = getF(n, o.k), at = n[o.side];
      if (hand && v !== o.after && near(at, o.at) && !(this.setting && (!styled || styled(n)) && takenOff(o.after, v))) {
        o.v = v;
        o.theirs = true;
        const l = this.layouts.get(n), i = l ? l.keys.indexOf(o.k) : -1;
        if (l && i >= 0) { l.base[i] = v; l.theirs.add(o.k); }
      }
      o.after = v;
      o.at = at;
    } });
  }
  private look(h: Held, across: "change" | "await" | "op"): void { if (!removedWith(h.n)) this.guard(h.n, () => { if (h.after.from) this.earlier.set(h.n, h.after); this.across(h, readBox(h.n, h.after), across); }); }
  /** `read`, never throwing: it runs between an op and the error it failed with. */
  private guard(n: BaseNode, read: () => void): void {
    try { read(); } catch (e) { this.blind.add("the layers around '" + (removedWith(n) ? n.id : n.name) + "' could not be read (" + errMsg(e) + ")"); }
  }
  /** `h` reads `now`: whose doing the difference is, across a change of the op's own, an await, or a whole op. */
  private across(h: Held, now: Box, across: "change" | "await" | "op"): void {
    const hand = across === "await", elsewhere = hand && (now.parent !== h.after.parent || now.frame !== h.after.frame), keys: Key[] = [];
    // The op's own change can have its frame small and large again, and leaves it mirrored then.
    const passed = this.begun && !sameTurn(h.after.turn, now.turn) && mirroredBy(h.n, h.after, now, true);
    if (!sameBox(now, h.after, "turn")) {
      if (across === "change" || passed || mirroredBy(h.n, h.after, now, across === "op")) h.moved.add("turn");
      else if (hand) keys.push("turn"); else { h.moved.add("turn"); h.unsure.add("turn"); }
    }
    const room = h.after.room, resized = !!room && !!now.room && !near(room.height, now.room.height);
    // What the batch did was read before this await, and the running op has done nothing yet.
    const theirs = hand && h.at >= this.loose && !this.begun;
    const still = KEYS.every((k) => sameBox(now, h.after, k)) && sameSize(now.size, h.after.size);
    // The batch's new size of its frame gave a text another height: it no longer follows its words.
    const stopped = (!theirs || now.frame !== h.base.frame || now.flows !== h.base.flows) && now.auto === "NONE" && h.after.auto === "HEIGHT" && (resized || this.begun) && pulled(h.n, "vertical");
    // The same in a frame the designer had made another height: only the frame is theirs.
    const by = "constraints" in h.n && !now.flows ? h.n.constraints.vertical : "MIN", led = theirs && !stopped && !elsewhere && resized && now.auto === "NONE" && h.after.auto === "HEIGHT" && (by === "STRETCH" || by === "SCALE");
    // …and across an await that itself set its words' look (a style): as high again as what holds it has it.
    const taken = this.setting && takenOff(h.after.auto, now.auto) && (now.modes.layoutSizingVertical === "FILL" || scales(h.n));
    const refit = now.auto !== h.after.auto && hand && !stopped && !led && !taken;
    const main = this.following.has(h.n) ? this.mains.get(h.n) : undefined;
    // The layer it was measured from was put elsewhere: that says nothing of its own place (remeasured).
    const strayed = hand && !elsewhere && !!h.after.from && (!!now.from || now.flows) && (now.from && now.from.n) !== h.after.from.n;
    for (const k of AXES) {
      if (strayed && k !== "width" && k !== "height") continue;
      const wide = k === "x" || k === "width", axis = wide ? "horizontal" : "vertical", side = wide ? "width" : "height";
      if (k === side && room && now.room && !near(room[k], now.room[k]) && "constraints" in h.n && (h.n.constraints[axis] === "STRETCH" || h.n.constraints[axis] === "SCALE")) h.pulled.add(k);
      // Put in another parent, as large as the batch had it or as Figma has it there (one that filled is fixed then) or, grouped,
      // where it was: not theirs.
      if (elsewhere ? (k === "width" || k === "height" ? near(now.size[k], h.after.size[k]) || h.after.modes[sizingField(k)] === "FILL" || (now.at[k] === null && h.after.at[k] === null) : now.frame === h.after.frame && (near(now[k], h.after[k]) || (now.at[k] === null && h.after.at[k] === null))) : sameBox(now, h.after, k)) continue;
      const kept = k !== "width" && k !== "height" ? true : now.modes[sizingField(k)] === h.after.modes[sizingField(k)];
      // As large as its component, which the op changed: it followed it.
      if (k === side && !elsewhere && kept && main && inDocument(main) && near(now.size[k], main[k])) { h.moved.add(k); continue; }
      if (across === "change" || passed || ((stopped || led) && k === "height") || (!elsewhere && laidOut(h.n, h.after, now, k, this.setting ? 2 : 1, !hand || now.at[side] === null || (!theirs && this.following.has(outermost(h.n)))))) { h.moved.add(k); continue; }
      if (hand && !theirs && !elsewhere && k === side && kept && this.following.has(outermost(h.n))) { h.moved.add(k); h.judge.set(k, now); continue; }
      // Each time the auto-layout is laid out again, a group that fills has its layers scaled, up to half a pixel off: not told from
      // theirs, as whatever the running op does in it is not. Any further, they moved it, or the layer it is measured from.
      if (hand && !elsewhere && (this.ran || this.begun) && scales(h.n)) {
        const top = placed(h.n), by = fillsAlong(top, side) ? unscaled(h.after, now, k) : Infinity;
        // A text that follows its words is not scaled with the others: how far they went then says nothing.
        const uneven = by >= 0.6 && by < Infinity && (!near(now.size[side], h.after.size[side]) || (!!now.from && !!h.after.from && !near(now.from.size[side], h.after.from.size[side]))) && leavesOf(top).some((n) => n.type === "TEXT" && (n.textAutoResize === "WIDTH_AND_HEIGHT" || n.textAutoResize === "HEIGHT"));
        if (by < 0.6 || uneven || (!theirs && this.op.indexOf(h) >= 0)) { (by < 0.01 ? h.moved : h.unsure).add(k); continue; }
        this.touched.add(top);
      }
      if (hand) {
        keys.push(k);
        // …and moved by the op too, in the same wait: their place is then said (putBack).
        if (room && now.room && pulled(h.n, axis) && !near(room[side], now.room[side])) h.moved.add(k);
        continue;
      }
      h.moved.add(k);
      h.unsure.add(k);
    }
    // A size Figma gives is another after an await that set nothing: it follows from something they did (words typed), as it
    // does where they moved the text too.
    const was = h.after.size, given = hand && !elsewhere && !refit && !led && (theirs || (h.n.type === "TEXT" && keys.length > 0)) && !sameSize(now.size, was);
    for (const k of keys) h.theirs.add(k);
    if (given && theirs && h.n.type === "TEXT" && scales(h.n)) this.touched.add(placed(h.n)); // their words make its group another size, which is scaled then
    if (refit) h.refitted = true;
    const fresh = theirs && !still && !strayed && !this.following.has(h.n) && KEYS.every((k) => sameBox(h.after, h.base, k)) && sameSize(was, h.base.size) && h.after.auto === h.base.auto && h.after.parent === h.base.parent && h.after.frame === h.base.frame;
    if (keys.length || refit || given || fresh || elsewhere || led) this.edits.push({ h, now, then: h.after, keys, elsewhere, whole: fresh, refit, led, from: given ? was : null, moved: !!room && !!now.room && !sameSize(room, now.room) });
    h.after = now;
    h.at = this.ran;
  }
  /** Whether `h`, in a group, is along `k` where it was beside another layer of it, or in the frame: what it is measured from was moved. */
  private stayed(h: Held, k: "x" | "y"): boolean {
    const was = this.earlier.get(h.n), now = h.after, side = k === "x" ? "width" : "height";
    if (!was || !now.from) return false;
    const top = placed(h.n), fills = fillsAlong(top, side), by = fills ? now.size[side] / was.size[side] : 1;
    return near(now[k], was[k]) || leavesOf(top, h.n).some((n) => { const m = this.held.get(n), had = this.earlier.get(n); return !!m && !!had && Math.abs(m.after[k] - now[k] - (had[k] - was[k]) * by) < (fills ? 0.6 : 0.01); });
  }
  /** The designer's edits just seen are part of what their layers go back to. The outer layers first: a place is kept with the
   *  size its frame goes back to, as it is there that it is to be the same. */
  private fold(): void {
    if (!this.edits.length) { this.earlier.clear(); return; }
    for (const { h, keys, elsewhere } of this.edits) for (const k of keys) if ((k === "x" || k === "y") && (elsewhere || !this.stayed(h, k))) (h.dragged || (h.dragged = new Set<Key>())).add(k);
    this.earlier.clear();
    const edits = this.edits.map((e) => [depth(e.h.n), e] as const).sort((a, b) => a[0] - b[0]);
    this.edits = [];
    for (const [, { h, now, then, keys, elsewhere, whole, refit, led, from, moved }] of edits) {
      if (!elsewhere) for (const k of keys) if (k === "width" || k === "height") this.sizedBy(h, k, now.modes[sizingField(k)]);
      if (whole) { h.base = elsewhere ? { ...now, room: this.roomOf(now) } : now; continue; }
      // Out of the frame it goes back to, that is; else it was only put in a group, or taken out of one.
      const away = elsewhere && (now.frame !== then.frame || (now.frame === now.parent && now.frame !== h.base.frame));
      if (elsewhere) h.base = this.rehomed(h, now, then, keys, away);
      const frame = h.base.frame as SceneNode, f = this.held.get(frame), g = this.given.get(frame);
      let b = h.base;
      if (from && h.n.type === "TEXT" && now.at.height === null && now.auto === b.auto) b = grown(h.n, b, now.size);
      const room = !b.room ? null : f ? f.base.size : g ? g.size : moved && now.frame === frame ? now.room : b.room;
      // It follows its words still where its own frame, as that goes back, is as high as it was, or does not hold it.
      if (led && room && b.room && !near(room.height, b.room.height) && !b.flows && !b.from && b.auto === "HEIGHT") b = { ...b, auto: "NONE", at: { ...b.at, height: b.size.height } };
      b = { ...((room && b.room && !sameSize(room, b.room) && followed(h.n, b, room)) || b) };
      b.at = { ...b.at };
      // Both its x and its y are measured from the same.
      if (keys.some((k) => k === "x" || k === "y") && (b.from && b.from.n) !== (now.from && now.from.n)) { b.from = now.from; b.at.x = now.at.x; b.at.y = now.at.y; }
      b.modes = { ...b.modes };
      b.size = { ...b.size };
      if (from && now.auto === b.auto) for (const k of ["width", "height"] as const) if (now.at[k] === null && b.at[k] === null) b.size[k] = h.n.type === "TEXT" ? now.size[k] : b.size[k] + now.size[k] - from[k];
      for (const k of keys) {
        if (k === "turn") { b.turn = now.turn; continue; }
        if (away && (k === "x" || k === "y")) continue; // rehomed
        const side = k === "x" || k === "width" ? "width" : "height", at = now.at[k], own = then.size[side], by = !elsewhere && at !== null && scales(h.n) && fillsAlong(placed(h.n), side) ? h.base.size[side] / (keys.indexOf(side) >= 0 ? own : now.size[side]) : 1;
        b.at[k] = at === null ? null : at * by;
        if (k !== "width" && k !== "height") continue;
        b.size[k] = now.size[k] * by;
        b.modes[sizingField(k)] = now.modes[sizingField(k)];
      }
      if (refit) b.auto = now.auto;
      h.base = b;
    }
  }

  /** What the place of each of `here` is measured from once all is back: another layer than before, where the designer took that
   *  one out of the group. Both were measured from it, or it from the layer itself. */
  private remeasured(here: readonly Held[]): void {
    const all: Array<readonly [Held, Box]> = [];
    for (const h of here) {
      const b = h.base, now = b.from ? readBox(h.n, b).from : null;
      if (!b.from || !now || now.n === b.from.n) continue;
      const other = this.held.get(now.n), to = other && other.base, at = { ...b.at };
      if (!to || !to.from || (to.from.n !== b.from.n && to.from.n !== h.n)) continue;
      for (const k of ["x", "y"] as const) { const own = b.at[k], its = to.at[k]; at[k] = own === null || its === null ? null : to.from.n === h.n ? -its : own - its; }
      all.push([h, { ...b, at, from: { n: now.n, size: to.size, auto: to.auto } }]);
    }
    for (const [h, b] of all) h.base = b;
  }
  /** What `h`, `then` before, goes back to once the designer has put it in another parent: there, where they put it, as large as it was. */
  private rehomed(h: Held, now: Box, then: Box, keys: readonly Key[], away: boolean): Box {
    const b = h.base, out: Box = { ...b, at: { ...b.at }, size: { ...b.size }, modes: { ...b.modes }, parent: now.parent };
    if (away) {
      Object.assign(out, { flows: now.flows, frame: now.frame, from: now.from, room: this.roomOf(now) });
      // One that went with its group is where it was in that.
      for (const k of ["x", "y"] as const) { const a = now.at[k], own = b.at[k]; out.at[k] = a !== null && own !== null && now.parent === then.parent && b.frame === then.frame && !b.from && !then.from && !now.from ? own + a - then[k] : a; }
    } else if (keys.indexOf("x") >= 0 || keys.indexOf("y") >= 0) out.flows = now.flows;
    // One that filled is as large as it was then, but where it fills again.
    const l = this.layouts.get(h.n), p = now.parent;
    for (const side of ["width", "height"] as const) {
      const m = sizingField(side), along = p && mode(p, "layoutMode") === (side === "width" ? "HORIZONTAL" : "VERTICAL");
      if (b.modes[m] !== "FILL" || now.modes[m] === "FILL" || (inFlow(h.n) && then.modes[m] !== "FILL" && l && l.base[l.keys.indexOf(along ? "layoutGrow" : "layoutAlign")] === (along ? 1 : "STRETCH"))) continue;
      out.modes[m] = then.modes[m] === "FILL" && now.modes[m] !== "HUG" ? now.modes[m] : "FIXED";
      out.at[side] = b.size[side];
    }
    return out;
  }
  /** How a side is decided is said in two more places: whether it fills, in its place in the auto-layout it goes back to, and
   *  whether it hugs, in its own auto-layout. */
  private sizedBy(h: Held, side: "width" | "height", by: unknown): void {
    const l = this.layouts.get(h.n), along = side === "height" ? "VERTICAL" : "HORIZONTAL";
    if (!l) return;
    const set = (k: string, to: (had: unknown) => unknown): void => { const i = l.keys.indexOf(k); if (i >= 0) l.base[i] = to(l.base[i]); };
    const p = l.parent && this.layouts.get(l.parent as SceneNode), way = p && p.whole ? p.base[p.keys.indexOf("layoutMode")] : l.parent && mode(l.parent, "layoutMode");
    if (way === along) set("layoutGrow", () => (by === "FILL" ? 1 : 0)); else set("layoutAlign", (had) => (by === "FILL" ? "STRETCH" : had === "STRETCH" ? "INHERIT" : had));
    const own = l.base[l.keys.indexOf("layoutMode")];
    if (own === "HORIZONTAL" || own === "VERTICAL") set(own === along ? "primaryAxisSizingMode" : "counterAxisSizingMode", () => (by === "HUG" ? "AUTO" : "FIXED"));
  }
  /** As the put-back starts, before anything goes back: what the designer moved since the batch. */
  begin(): void {
    together(() => { for (const h of this.held.values()) this.look(h, "await"); });
    this.fold();
    // A layer they put in a frame that goes back to another size goes with it: it is to be where they put it.
    for (const f of [...this.held.values()]) if (inDocument(f.n) && !isGroup(f.n) && !sameSize(f.n, f.base.size)) this.guard(f.n, () => { for (const n of leavesOf(f.n)) if (!this.held.has(n) && pulled(n) && !inFlow(placed(n))) { const now = readBox(n); this.held.set(n, { ...blank(n, now, now, this.ran), dropped: true }); } });
    // One that filled, put elsewhere, is fixed at the size the batch's layout gave it then.
    for (const [n, g] of [...this.given]) if (!this.held.has(n) && inDocument(n) && n.parent !== g.parent) this.guard(n, () => {
      const now = readBox(n), at = { ...now.at };
      for (const k of g.fills) if (at[k] !== null) at[k] = g.size[k];
      this.held.set(n, { ...blank(n, now, { ...now, at }, this.ran), dropped: true });
    });
    this.says([...this.given], true);
    this.relocked("hand", true);
    this.unfolded("hand", this.folds.values());
    for (const [n, l] of this.layouts) if (inDocument(n)) this.guard(n, () => { this.byHand(n, l); });
    for (const [p, o] of this.orders) if (inDocument(p)) this.guard(p, () => { this.reordered(o, idsIn(p)); });
    for (const h of this.hands.values()) if (inDocument(h.instance)) {
      const has = handsIn(h.instance);
      for (const x of h.list) x.cleared = x.had.filter((f) => (has.get(x.id) || []).indexOf(f) < 0);
    }
  }
  /** Whether the designer left `on`'s place or side `key` alone, for a change that puts it back (kept.ts decide). Where it
   *  cannot be told, it goes back as everywhere else, and is said (putBack). */
  owns(on: object, key: string): boolean {
    if (key === "textAutoResize") { const h = this.held.get(on as SceneNode), g = this.given.get(on as SceneNode); return !!h && !h.refitted && !(g && g.own.some((o) => o.theirs)); }
    // A later op that sized it took its fill off: by hand, its sides read as changed across an await.
    if (key === "layoutGrow" || key === "layoutAlign") { const h = this.held.get(on as SceneNode), l = this.layouts.get(on as SceneNode); return !!h && !!l && !l.theirs.has(key) && !h.theirs.has("width") && !h.theirs.has("height"); }
    const k = AXES.filter((x) => x === key)[0];
    if (k === undefined) return false;
    // A group is where its layers are, and as large: they go where they belong once it is back, by hand or not.
    if (isGroup(on as BaseNode) && !removedWith(on as BaseNode)) return leavesOf(on as BaseNode).every((n) => this.held.has(n));
    const h = this.held.get(on as SceneNode);
    if (!h || h.theirs.has(k)) return false;
    if (h.unsure.has(k) || (h.judge.has(k) && h.pulled.has(k))) h.doubted.add(k);
    else if (h.judge.has(k)) return false;
    return true;
  }
  /** Whether the designer gave `n` a side of its own. */
  private sized(n: SceneNode, side: "width" | "height"): boolean { const h = this.held.get(n); return !!h && h.theirs.has(side); }
  /** Where `h` goes back to, as it is `now`. An instance that was as large as its component still is, whatever became of that. */
  private goal(h: Held, now: Box): Box {
    if (h.dropped) return { ...h.base, room: now.room };
    const to = goal(h, now), main = this.mains.get(h.n), m = main && inDocument(main) ? this.held.get(main) : undefined;
    const at = { ...to.at }, led = m ? (["width", "height"] as const).filter((k) => at[k] !== null && !h.theirs.has(k) && near(h.was.size[k], m.was.size[k]) && !near(m.was.size[k], (main as ComponentNode)[k])) : [];
    if (!m || !led.length) return to;
    for (const k of led) at[k] = (main as ComponentNode)[k];
    return { ...to, at };
  }
  /** The fields of `n`'s layout that are not as they were, or as the designer has them. */
  private unlaid(n: SceneNode, l: Layout, pass: RestorePass): string[] {
    const said = pass.kept.get(n);
    if (!inDocument(n) || (said && said.has("layoutMode"))) return [];
    // Whether it is out of its auto-layout's flow does not go with it to another parent.
    const home = n.parent === l.parent;
    return l.keys.filter((k, i) => (home || k !== "layoutPositioning") && !(said && said.has(k)) && !same(getF(n, k), l.base[i]));
  }
  /** A layer that fills a frame that hugs takes what the frame has left, and the frame stays as it is while it does: one that
   *  came back to a frame grown smaller without it leaves both too small. The same across, where every layer fills. So such
   *  layers are given their old size first, which the frame hugs, and fill again then. */
  private refilled(here: readonly Held[]): boolean {
    let any = false;
    for (const f of here) {
      const n = f.n, way = mode(n, "layoutMode");
      if (way !== "HORIZONTAL" && way !== "VERTICAL") continue;
      for (const side of ["width", "height"] as const) {
        const had = f.base.size, m = sizingField(side), main = (way === "VERTICAL") === (side === "height"), k = main ? "layoutGrow" : "layoutAlign";
        if (mode(n, m) !== "HUG" || f.base.modes[m] !== "HUG" || near(n[side], had[side])) continue;
        const flow = layersOf(n).filter((c) => inFlow(c) && c.visible), fill = flow.filter((c) => mode(c, m) === "FILL" && this.given.has(c) && !this.sized(c, side));
        if (!fill.length || (!main && fill.length < flow.length)) continue;
        any = true;
        const filled = fill.map((c) => [c, getF(c, k)] as const);
        for (const [c] of filled) {
          const was = (this.given.get(c) as Given).size;
          Reflect.set(c, k, main ? 0 : "INHERIT");
          resizeTo(c, side === "width" ? { width: was.width, height: c.height } : { width: c.width, height: was.height });
        }
        for (const [c, v] of filled) Reflect.set(c, k, v);
        if (near(n[side], had[side])) continue;
        // It was not as large as its layers: fixed at the size it had, then hugging again.
        const by = main ? "primaryAxisSizingMode" : "counterAxisSizingMode";
        Reflect.set(n, by, "FIXED");
        resizeTo(n, side === "width" ? { width: had.width, height: n.height } : { width: n.width, height: had.height });
        Reflect.set(n, by, "AUTO");
      }
    }
    return any;
  }
  /** What `n`, as large as before along the side it fills, no longer says of itself (as large as something else, what made it so takes it off again). */
  private unsaid(n: SceneNode, g: Given, pass: RestorePass): Own[] {
    if (!g.own.length || !inDocument(n) || n.parent !== g.parent) return [];
    const h = this.held.get(n), l = this.layouts.get(n), said = pass.kept.get(n);
    return g.own.filter((o) => getF(n, o.k) !== o.v && near(n[o.side], g.size[o.side]) && mode(n, sizingField(o.side)) === "FILL" && !(said && said.has(o.k)) && (o.theirs || (!(l && l.theirs.has(o.k)) && !(h && (o.k === "textAutoResize" ? h.refitted : h.theirs.has(o.side))))));
  }
  /** …says it again, and still fills. */
  private resaid(pass: RestorePass): boolean {
    let any = false;
    for (const [n, g] of this.given) for (const o of this.unsaid(n, g, pass)) {
      any = true;
      try {
        Reflect.set(n, o.k, o.v);
        if (mode(n, sizingField(o.side)) !== "FILL") { if ((mode(n.parent as BaseNode, "layoutMode") === "VERTICAL") === (o.side === "height")) Reflect.set(n, "layoutGrow", 1); else Reflect.set(n, "layoutAlign", "STRETCH"); }
      } catch { /* said below */ }
    }
    return any;
  }
  /** The layers in an instance that is as large as before are worked out from its component again: Figma does so as the
   *  instance is resized, but not as its auto-layout sizes it. By a pixel first, which moves little around it, then by way of its component's size, then from that by its auto-layout. */
  private async reworked(allowed: () => boolean): Promise<boolean> {
    let any = false;
    for (const [n, i] of this.insides) {
      if (i.tries > 2 || !inDocument(n) || boundId(n, "width") || boundId(n, "height") || (!this.stuck.has(n) && !(await amiss(n, i, this.stood)))) continue; // a resize takes a side off its variable
      const main = i.tries ? await n.getMainComponentAsync().catch(() => null) : null;
      if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
      if (!inDocument(n)) continue;
      const to = this.stuck.get(n) || { width: n.width, height: n.height, modes: (["width", "height"] as const).map((k) => [sizingField(k), mode(n, sizingField(k))] as const) }, { width, height, modes } = to;
      const other = main && (main.width !== width || main.height !== height) ? main : null, filled = modes.map(([, v]) => v === "FILL");
      any = true;
      i.tries++;
      // Locked proportions become its component's on that last way, and nothing sets them back.
      if (i.tries > 2 && (!other || !filled.some((v) => v) || ("targetAspectRatio" in n && n.targetAspectRatio))) continue;
      try {
        n.resize(...(other ? [other.width, other.height] as const : [width + 1, height + 1] as const));
        // The last way: from its component's size, it is its auto-layout that gives it its own, which places a text otherwise.
        if (i.tries < 3 || !other) n.resize(width, height); else if (!filled.every((v) => v)) n.resize(filled[0] ? other.width : width, filled[1] ? other.height : height);
      } catch { /* tried once more, by way of its component's size, then said */ }
      const again = (): void => { for (const [k, v] of modes) try { if ((v === "FILL" || v === "HUG") && getF(n, k) !== v) Reflect.set(n, k, v); } catch { /* said below */ } };
      again();
      // It does not fill again: no way is left after this one, so it is at least as large as it was.
      if (i.tries > 2 && modes.some(([k, v]) => v === "FILL" && getF(n, k) !== v)) { try { n.resize(width, height); } catch { /* said below */ } again(); }
      if (!sameSize(n, to) || modes.some(([k, v]) => getF(n, k) !== v)) this.stuck.set(n, to); else this.stuck.delete(n);
    }
    return any;
  }
  /** What became of `n`'s lock, if it is not as it was. Its overrides say whether it is its own now, which its numbers do not where
   *  those of its size are the same; where Figma does not say, its numbers do. */
  private async unlocked(n: InstanceNode, { was, own, by }: Lock): Promise<string | null> {
    const alike = (a: Vector | null): boolean => !!a && near(a.x, was.x) && near(a.y, was.y), h = this.held.get(n);
    if (!inDocument(n) || !n.targetAspectRatio || by === "hand" || (own !== false && alike(n.targetAspectRatio)) || (h && (h.theirs.has("width") || h.theirs.has("height")))) return null;
    const its = "its lock is now its own and no longer follows its component", is = own === false ? ownLock(n) : null;
    if (is === false) return null; // it follows its component still
    if (alike(n.targetAspectRatio)) return is ? its : null;
    if (own) return ratioLost(n.targetAspectRatio, was);
    const main = await n.getMainComponentAsync().catch(() => null), now = inDocument(n) ? n.targetAspectRatio : null;
    if (!now) return null;
    // Its component is locked otherwise: the lock was its own already.
    if (main && !alike(main.targetAspectRatio)) return ratioLost(now, was);
    const ratio = (v: Vector): string => "(" + [v.x, v.y].map((x) => Math.round(x * 100) / 100).join(":") + ")";
    return "it is locked to the proportions of its size " + ratio(now) + ", not to the ones it had " + ratio(was) + ", so " + its;
  }
  /** Where the designer changed a group that fills, Figma scales its layers once more as it fills again: they are to be as that has them. */
  private settled(here: readonly Held[]): void {
    for (const h of here) if (this.touched.has(placed(h.n))) for (const [k, side] of [["x", "width"], ["y", "height"]] as const) if (fillsAlong(placed(h.n), side)) {
      const now = readBox(h.n, h.base), b = h.base;
      h.base = { ...b, at: { ...b.at, [k]: now.at[k], [side]: now.at[side] }, size: { ...b.size, [side]: now.size[side] } };
    }
  }
  /** Once every change of the batch is back: the layers it moved go back too. Returns what stays as the designer has it, and
   *  what could not be put back. */
  async putBack(allowed: () => boolean, pass: RestorePass): Promise<{ kept: Note[]; lost: string[] }> {
    const kept: Note[] = [], lost: string[] = [];
    for (const h of this.hands.values()) await handsBack(h, allowed, pass, kept, lost);
    const here = [...this.held.values()].filter((h) => inDocument(h.n) && h.n.parent === h.base.parent).map((h) => [depth(h.n), h] as const).sort((a, b) => a[0] - b[0]).map(([, h]) => h);
    this.remeasured(here);
    const off = (h: Held): Key[] => {
      const now = readBox(h.n, h.base), said = pass.kept.get(h.n), to = this.goal(h, now);
      const room = now.room, had = to.room;
      return KEYS.filter((k) => {
        if ((said && said.has(k) && !h.theirs.has(k)) || sameBox(now, to, k)) return false;
        if (k === "turn") return inFlow(placed(h.n)) || !room || !had || (near(room.width, had.width) && near(room.height, had.height)) || !laidOut(h.n, h.base, now, k);
        const a = now.at[k], b = to.at[k];
        // An auto-layout's to give, then or now, or measured from something else.
        if ((k === "x" || k === "y") && (a === null || b === null || (now.from && now.from.n) !== (to.from && to.from.n))) return false;
        if (to.at !== h.base.at && a !== null && b !== null && Math.abs(a - b) <= 1) return false; // worked out: to the pixel Figma rounds by
        // Its frame is not the size it was (the designer's now): what holds on to the frame's edges stays where that puts it.
        // Not one in an auto-layout's flow: no edge holds it, and a frame that hugs is the size it is because of it.
        const wide = k === "x" || k === "width";
        // …nor one in a group that fills a frame they sized, or one that hugs a layer they sized, which scales it.
        const side = wide ? "width" : "height", frame = now.frame as SceneNode;
        if (scales(h.n) && fillsAlong(placed(h.n), side) && (this.sized(frame, side) || (room && had && !near(room[side], had[side]) && layersOf(frame).some((c) => this.sized(c, side))))) return false;
        return !(!now.from && !inFlow(placed(h.n)) && pulled(h.n, wide ? "horizontal" : "vertical") && room && had && !near(wide ? room.width : room.height, wide ? had.width : had.height));
      });
    };
    // Its component is back, and a side of the instance that follows it is not: the designer sized it, but where its frame
    // sized it too, which can leave it so as well.
    for (const h of here) if (h.judge.size) for (const k of off(h)) {
      const now = h.judge.get(k);
      if (!now) continue;
      if (h.pulled.has(k)) h.unsure.add(k); else { h.theirs.add(k); this.edits.push({ h, now, then: h.after, keys: [k], elsewhere: false, whole: false, refit: false, led: false, from: null, moved: false }); }
    }
    this.fold();
    let doubt: Array<readonly [Held, string[]]> = [];
    together(() => { doubt = here.map((h) => { const away = off(h); return [h, wordsOf(KEYS.filter((k) => h.doubted.has(k) || (h.unsure.has(k) && away.indexOf(k) >= 0)))] as const; }).filter(([, w]) => w.length); });
    for (const [n, l] of this.layouts) for (const k of this.unlaid(n, l, pass)) {
      if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
      try { Reflect.set(n, k, l.base[l.keys.indexOf(k)]); } catch { /* said below, if it is not back */ }
    }
    // The outer ones first, as a frame's size moves what is in it; again while one put back moved another.
    const failed = new Map<Held, string>();
    // A group that fills is given its size again, and its layers with it, at each of them that goes back: it fills once all have.
    const loose = new Map<SceneNode, ReadonlyArray<readonly [string, unknown]>>(), tighten = (): boolean => { const any = loose.size > 0; for (const [top, was] of loose) for (const [k, v] of was) try { Reflect.set(top, k, v); } catch { /* its layers' size, and that is said */ } loose.clear(); this.settled(here); return any; };
    for (let round = 0; round < 6; round++) {
      if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
      let any = false;
      try { any = this.refilled(here); } catch { /* said below: its size is not back */ }
      together(() => { for (const h of here) {
        const keys = off(h);
        if (!keys.length) continue;
        abouts = null; // it changes from here on
        if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
        any = true;
        try {
          const top = placed(h.n);
          if (top !== h.n && round < 3 && !loose.has(top) && inFlow(top)) {
            const fills = ([["layoutGrow", 1, 0], ["layoutAlign", "STRETCH", "INHERIT"]] as const).filter(([k, v]) => mode(top, k) === v);
            if (fills.length) loose.set(top, fills.map(([k, v]) => [k, v] as const));
            for (const [k, , not] of fills) Reflect.set(top, k, not);
          }
          put(h.n, this.goal(h, readBox(h.n, h.base)), keys);
          failed.delete(h);
        } catch (e) { failed.set(h, errMsg(e)); }
        abouts = new Map();
      } });
      if (!any) any = tighten() || await this.reworked(allowed);
      if (this.resaid(pass)) any = true;
      if (!any) break;
    }
    tighten();
    // A text the batch had fixed as it sized it, and the designer sized then, is cut off again as it was: that changes no side.
    for (const h of here) if (h.n.type === "TEXT" && !h.refitted && h.base.auto === "TRUNCATE" && h.n.textAutoResize === "NONE") {
      if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
      try { h.n.textAutoResize = "TRUNCATE"; } catch (e) { failed.set(h, errMsg(e)); }
    }
    const wry: InstanceNode[] = [];
    for (const [n, i] of this.insides) if (inDocument(n) && sameSize(n, i.size) && await amiss(n, i, this.stood)) wry.push(n);
    // Last of all, everything read before the batch is compared with what is there: what is not as it was is said.
    const label = (n: BaseNode): string => "'" + ("name" in n ? n.name : "") + "' (" + n.id + ")";
    for (const [n, l] of this.layouts) {
      const words = this.unlaid(n, l, pass).map((k) => PLACE_WORDS[k] || (PLACED.indexOf(k as typeof PLACED[number]) >= 0 ? "place in the auto-layout" : "auto-layout")).filter((x, i, all) => all.indexOf(x) === i);
      if (words.length) lost.push("the " + words.join(" and ") + " of " + label(n) + " could not all be put back");
    }
    for (const [p, o] of this.orders) if (!o.theirs && inDocument(p) && !sameOrder(o.base, idsIn(p))) lost.push("the order of the layers in " + label(p) + " could not be put back");
    // A size only Figma gives follows what else is there: where all that is as it was, the size is too.
    const known = new Map<BaseNode, readonly string[]>(), said = new Set<string>();
    let other: Array<readonly [SceneNode, Given, readonly string[]]> = [];
    for (const [n, was] of this.given) {
      const h = this.held.get(n);
      if (!inDocument(n) || sameSize(n, was.size) || (h && sameSize(n, h.base.size))) continue;
      const now = readBox(n), words = (["width", "height"] as const).filter((k) => now.at[k] === null && !(h && (h.theirs.has(k) || h.was.at[k] !== null)) && Math.abs(now.size[k] - was.size[k]) > 0.01);
      if (words.length) other.push([n, was, words]);
    }
    // …and one that follows from a size that is not back is not back either: a frame around a frame.
    for (let more = true; more;) {
      const left = other.filter(([n, was, words]) => {
        if (!sameBasis(n, basisOf(n, known), was.basis, said)) return true;
        said.add(n.id);
        lost.push("the " + words.join(" and ") + " of " + label(n) + " could not be put back");
        return false;
      });
      more = left.length < other.length && left.length > 0;
      other = left;
    }
    for (const [n, g] of this.given) {
      // Words typed in it since can make it another height than the one it fills: Figma takes it off again then.
      const words = this.unsaid(n, g, pass).filter((o) => sameBasis(n, basisOf(n, known, o.k === "textAutoResize" ? o.was : undefined), g.basis, said)).map((o) => (o.k === "textAutoResize" ? "resizing" : "auto-layout")).filter((x, i, all) => all.indexOf(x) === i);
      if (words.length) lost.push("the " + words.join(" and ") + " of " + label(n) + " could not be put back");
    }
    for (const n of await this.folded(pass, wry)) if (inDocument(n) && !lost.some((x) => x.indexOf("auto-layout of " + label(n)) >= 0)) lost.push("the auto-layout of " + label(n) + " could not be put back");
    // As large as before, but what is in it is not where it was (in one the designer sized, it is where that puts it).
    for (const n of wry) if (inDocument(n)) lost.push("the layers in " + label(n) + " could not all be put back in their place");
    for (const [n, was] of this.stuck) if (inDocument(n) && !lost.some((x) => x.indexOf(label(n)) >= 0) && !here.some((h) => h.n === n && off(h).length)) lost.push("the size of " + label(n) + " could not be put back" + (sameSize(n, was) ? ": it no longer fills or hugs" : ""));
    for (const [n, was] of this.locks) { const why = was && await this.unlocked(n, was); if (why && inDocument(n)) lost.push(label(n) + " is not quite as it was: " + why); }
    // What is the designer's, of what the batch had moved or set: said, unless the change that set it says it already.
    const theirs = new Map<SceneNode, string[]>();
    together(() => { for (const h of here) {
      const why = failed.get(h);
      const said = pass.kept.get(h.n), words = wordsOf(off(h).filter((k) => !(said && said.has(k))));
      if (words.length) lost.push("the " + words.join(" and ") + " of " + label(h.n) + " could not be put back" + (why !== undefined ? " (" + why + ")" : ""));
      const now = readBox(h.n, h.was);
      const away = h.base.parent !== h.was.parent && (h.moved.size > 0 || this.own.has(h.n)), spot = (k: Key): boolean => k === "x" || k === "y", own = wordsOf(KEYS.filter((k) => h.theirs.has(k) && (!spot(k) || (!!h.dragged && h.dragged.has(k))) && (h.moved.has(k) || (spot(k) && (h.moved.has("x") || h.moved.has("y"))) || this.own.has(h.n)) && !(said && said.has(k)) && !sameBox(now, h.was, k)));
      theirs.set(h.n, away ? [...(said && said.has("place") ? [] : ["place"]), ...own.filter((w) => w !== "position")] : own);
    } });
    for (const [n, l] of this.looks) if (l.theirs.length && inDocument(n)) {
      const said = pass.kept.get(n), words = l.theirs.filter((k) => !(said && ["", "text:"].some((x) => said.has(x + k) && !said.has(x + unsaid(k)))) && !same(meaning(getF(n, k)), l.was.get(k)));
      theirs.set(n, words.map((k) => (k === "characters" ? "text " + quoted(getF(n, k)) : LOOKS[k])).concat(theirs.get(n) || []));
    }
    for (const [n, g] of this.given) if (inDocument(n)) for (const o of g.own) {
      const said = pass.kept.get(n), now = getF(n, o.k), had = theirs.get(n) || [], word = o.k === "textAutoResize" ? "resizing" : "auto-layout";
      if (o.theirs && now === o.v && now !== o.was && !(said && said.has(o.k)) && had.indexOf(word) < 0) theirs.set(n, [...had, word]);
    }
    for (const [n, words] of theirs) if (words.length) kept.push(keptSentence(label(n), words));
    for (const [h, words] of doubt) if (!failed.has(h)) lost.push(label(h.n) + " has its old " + words.join(" and ") + " again; if that was changed by hand while the batch ran, it is undone too, as it could not be told from the batch's own change");
    for (const m of this.blind) lost.push(m + ", so whether everything the batch moved is back in its place is not known");
    return { kept, lost };
  }
}

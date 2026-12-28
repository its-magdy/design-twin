// What a batch moves beside what it sets (#527). An op keeps and puts back the fields it sets (patch.ts, keyed.ts,
// structure.ts…), but Figma moves more with them: a text grows from the edge or middle it is aligned on, a frame that is
// resized moves and sizes its layers by their constraints, a frame that hugs its content grows with it and moves the
// absolutely placed layers in it. Most of that comes back by itself once the fields are back, and some does not: a text
// that grew while it was fixed and shrinks while it hugs ends somewhere else, one aligned in the middle is rounded to a
// whole pixel each time it grows, and a layer that stretches is lost once its frame was too small for it. So the place and
// size of every layer a batch can move so are read before the op that can move it, and put back last, once every change
// of the batch is back and the file is laid out as it was (write-batch.ts restoreChanges). The same for what a designer
// set by hand inside an instance, which can go when the instance is given other properties.
//
// Only what is not Figma's to work out is read: a layer in an auto-layout's flow is placed by it, one that hugs or fills
// has no size of its own, a group is where its layers are, and a layer inside an instance is where its component has it.
//
// What the designer moved since stays (as in kept.ts): each reading is compared with what the last op that could move the
// layer left. It is taken in the same turn as the op's change (card-guard.ts asLeft) and again after each await
// (backFrom), so a drag at one of the op's awaits is told from the op's own.
import { boundId, inFlow, keptSentence, resizeTo, same, sizingField } from "./kept";
import { keepText, type PatchTarget, type Restore } from "./patch";
import { inDocument, nodeById } from "./node-lookup";
import { componentHolding, type MoveTarget } from "./structure";
import { followersOfMany, type FollowedSource } from "./sources";
import type { PatchSet } from "../../bridge/src/patch-spec.ts";
import { watchSides } from "./card-guard";
import { errMsg } from "./util";
import { RestoreStopped, type RestorePass } from "./write-batch";

/** What one op can move, before it runs. */
export interface Reach {
  /** layers whose own box can change */
  boxes?: readonly BaseNode[];
  /** frames, groups and pages that gain or lose a layer */
  into?: ReadonlyArray<BaseNode | null>;
  /** layers whose whole content can change (a variable mode) */
  under?: readonly BaseNode[];
  /** instances whose hand-made changes can go with the op: all of them, or those of the layers below `at` */
  hands?: ReadonlyArray<{ instance: InstanceNode; at?: readonly BaseNode[] }>;
}

const AXES = ["x", "y", "width", "height"] as const;
type Key = (typeof AXES)[number];
type Mode = "layoutSizingHorizontal" | "layoutSizingVertical";
/** Where a layer is and how big: a number, or null where Figma decides it. */
interface Box { at: Record<Key, number | null>; size: Size; modes: Record<Mode, unknown>; auto: unknown; parent: BaseNode | null; /** its frame's size */ room: Size | null }
interface Size { width: number; height: number }
/** One layer a batch can move: as it was before the batch and as its last op left it, what the batch moved of it, and what
 *  the designer did since. */
interface Held { n: SceneNode; was: Box; after: Box; moved: Set<Key>; /** the designer's: a drag, or a text that grew with words they typed */ theirs: Set<Key>; dragged: Set<Key>; /** as the put-back found it */ now: Box }

const getF = (n: object, k: string): unknown => Reflect.get(n, k);
const GROUPS: readonly string[] = ["GROUP", "BOOLEAN_OPERATION", "TRANSFORM_GROUP"];
const grouped = (n: BaseNode | null): boolean => !!n && GROUPS.indexOf(n.type) >= 0;
const layersOf = (n: BaseNode): readonly SceneNode[] => (n.type !== "INSTANCE" && n.type !== "DOCUMENT" && n.type !== "PAGE" && "children" in n ? n.children : []);
const mode = (n: BaseNode, k: string): unknown => (k in n ? getF(n, k) : undefined);
const flexes = (n: BaseNode): boolean => "layoutMode" in n && n.layoutMode !== "NONE";
/** Two numbers the same but for Figma's single precision. */
const near = (a: number | null, b: number | null): boolean => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.001);

/** The outermost of the groups `n` is in, or `n`: what an auto-layout places. */
function placed(n: SceneNode): SceneNode {
  let top: SceneNode = n;
  while (top.parent && grouped(top.parent)) top = top.parent as SceneNode;
  return top;
}
/** What `n`'s place is measured from: a layer in a group that an auto-layout places moves with the group, so only where it
 *  is beside another layer of it is its own. Null: from its frame. "flow": it is not its own at all. */
function beside(n: SceneNode): SceneNode | "flow" | null {
  const top = placed(n);
  if (!inFlow(top)) return null;
  for (let a: SceneNode = n; a !== top; a = a.parent as SceneNode) {
    const other = layersOf(a.parent as BaseNode).filter((c) => c !== a)[0];
    if (other) return other;
  }
  return "flow";
}
function readBox(n: SceneNode): Box {
  const from = beside(n);
  const auto = n.type === "TEXT" ? n.textAutoResize : undefined;
  const size = (k: "width" | "height"): number | null => {
    const m = mode(n, sizingField(k));
    return m === "FILL" || m === "HUG" || auto === "WIDTH_AND_HEIGHT" || (auto === "HEIGHT" && k === "height") || boundId(n, k) !== null ? null : n[k];
  };
  const spot = (k: "x" | "y"): number | null => (from === "flow" ? null : from ? n[k] - from[k] : n[k]);
  let holder: BaseNode | null = n.parent;
  while (holder && grouped(holder)) holder = holder.parent;
  return {
    at: { x: spot("x"), y: spot("y"), width: size("width"), height: size("height") }, size: { width: n.width, height: n.height },
    modes: { layoutSizingHorizontal: mode(n, "layoutSizingHorizontal"), layoutSizingVertical: mode(n, "layoutSizingVertical") },
    auto, parent: n.parent, room: holder && "width" in holder ? { width: holder.width, height: holder.height } : null,
  };
}
const sameBox = (a: Box, b: Box, k: Key): boolean => near(a.at[k], b.at[k]) && (k === "x" || k === "y" || a.modes[sizingField(k)] === b.modes[sizingField(k)]);

/** Set the parts `keys` of `n` to what `b` has. */
function put(n: SceneNode, b: Box, keys: readonly Key[]): void {
  const to = (k: "width" | "height"): number => { const v = b.at[k]; return keys.indexOf(k) >= 0 && v !== null ? v : n[k]; };
  resizeTo(n, { width: to("width"), height: to("height") });
  for (const k of ["width", "height"] as const) {
    const f = sizingField(k);
    if (keys.indexOf(k) >= 0 && b.modes[f] !== undefined && getF(n, f) !== b.modes[f] && (b.modes[f] !== "FILL" || inFlow(n))) Reflect.set(n, f, b.modes[f]);
  }
  if (n.type === "TEXT" && n.textAutoResize !== b.auto && keys.some((k) => k === "width" || k === "height")) n.textAutoResize = b.auto as TextNode["textAutoResize"];
  const from = beside(n);
  if (from !== "flow") for (const k of ["x", "y"] as const) { const v = b.at[k]; if (keys.indexOf(k) >= 0 && v !== null) n[k] = from ? from[k] + v : v; }
}
const wordsOf = (keys: readonly Key[]): string[] => keys.map((k) => (k === "x" || k === "y" ? "position" : k)).filter((w, i, all) => all.indexOf(w) === i);

/** `n`'s constraints move or size it when its frame is resized. */
function pulled(n: SceneNode, axis?: "horizontal" | "vertical"): boolean {
  const c = "constraints" in n ? n.constraints : null;
  if (!c) return false;
  return axis ? c[axis] !== "MIN" : c.horizontal !== "MIN" || c.vertical !== "MIN";
}
/** A text whose box follows its words from another corner than its top left one. */
const drifts = (n: SceneNode): boolean => n.type === "TEXT" && (n.textAutoResize === "WIDTH_AND_HEIGHT" || n.textAutoResize === "HEIGHT") &&
  (n.textAlignHorizontal === "CENTER" || n.textAlignHorizontal === "RIGHT" || n.textAlignVertical === "CENTER" || n.textAlignVertical === "BOTTOM");
/** How a text whose size changed by `dw`, `dh` moves: from the edge or middle it is aligned on, turned as it is. */
function growth(n: TextNode, dw: number, dh: number): { x: number; y: number } {
  const lx = -dw * (n.textAlignHorizontal === "CENTER" ? 0.5 : n.textAlignHorizontal === "RIGHT" ? 1 : 0);
  const ly = -dh * (n.textAlignVertical === "CENTER" ? 0.5 : n.textAlignVertical === "BOTTOM" ? 1 : 0);
  const a = ((n.rotation || 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return { x: cos * lx + sin * ly, y: -sin * lx + cos * ly };
}

/** The parts of `n` that went from `was` to `now` by more than a text's own growth, give or take the pixel Figma rounds by. */
function draggedBy(n: SceneNode, was: Box, now: Box): Key[] {
  const by = n.type === "TEXT" ? growth(n, now.size.width - was.size.width, now.size.height - was.size.height) : null;
  return AXES.filter((k) => {
    if (sameBox(now, was, k)) return false;
    const a = now.at[k], b = was.at[k];
    return !(by && (k === "x" || k === "y") && (by.x !== 0 || by.y !== 0) && a !== null && b !== null && Math.abs(a - b - by[k]) <= 1);
  });
}

/** The layers one op can move. A frame is walked once for the op, however many of its layers the op changes. */
class Finder {
  readonly found = new Set<SceneNode>();
  private readonly walked = new Set<BaseNode>();
  private readonly climbed = new Set<BaseNode>();

  /** `n`'s own box can change: it, what is in it, and what its size moves around it. */
  box(n: BaseNode): void {
    if (n.type === "PAGE" || n.type === "DOCUMENT") return;
    if (!grouped(n)) this.found.add(n);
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
      if (grouped(frame)) { if (!grouped(c)) this.found.add(c); this.inside(c); continue; }
      if (inFlow(c)) { if (mode(c, "layoutSizingHorizontal") === "FILL" || mode(c, "layoutSizingVertical") === "FILL") this.inside(c); continue; }
      if (grouped(c)) { this.resized(frame, layersOf(c)); continue; } // a group's layers follow the frame's edges themselves
      if (!pulled(c)) continue;
      this.found.add(c);
      this.inside(c);
    }
  }
  /** What a new size of `n` moves around it: a frame that hugs it, up to the first that does not. */
  around(n: BaseNode): void {
    for (let a = n, p = n.parent; p && p.type !== "PAGE" && p.type !== "DOCUMENT" && p.type !== "SECTION" && p.type !== "INSTANCE"; a = p, p = p.parent) {
      if (this.climbed.has(p)) return;
      this.climbed.add(p);
      if (grouped(p)) {
        if (inFlow(placed(a as SceneNode))) this.all(p);
        continue;
      }
      if (!flexes(p)) return;
      const hugs = { layoutSizingHorizontal: mode(p, "layoutSizingHorizontal") === "HUG", layoutSizingVertical: mode(p, "layoutSizingVertical") === "HUG" };
      const main: Mode = mode(p, "layoutMode") === "VERTICAL" ? "layoutSizingVertical" : "layoutSizingHorizontal";
      for (const c of layersOf(p)) {
        if (!inFlow(c)) continue;
        if (grouped(c)) this.all(c); // it moves as one, and is where its layers are
        else for (const k of ["layoutSizingHorizontal", "layoutSizingVertical"] as const) if (mode(c, k) === "FILL" && (k === main || hugs[k])) this.inside(c);
      }
      if (!hugs.layoutSizingHorizontal && !hugs.layoutSizingVertical) return;
      this.found.add(p);
      this.resized(p, layersOf(p).filter((c) => !inFlow(c)));
    }
  }
  /** Every layer of a group, through the groups in it. */
  private all(g: BaseNode): void {
    for (const c of layersOf(g)) if (grouped(c)) this.all(c); else this.found.add(c);
  }
  /** Everything below `n` can change: the texts that drift and the layers their frames pull. */
  under(n: BaseNode): void {
    for (const c of layersOf(n)) {
      if ((drifts(c) || pulled(c)) && !inFlow(c)) this.found.add(c);
      if (drifts(c) && grouped(c.parent)) this.around(c);
      this.under(c);
    }
  }
}

/** Whether a write may place `n` itself: not a layer inside an instance (its component's place is its own). */
function movable(n: SceneNode): boolean {
  for (let p = n.parent; p; p = p.parent) if (p.type === "INSTANCE") return false;
  return true;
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
async function handsBack(h: Hands, allowed: () => boolean, pass: RestorePass, kept: string[], lost: string[]): Promise<void> {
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
  if (set.text !== undefined || set.runs || set.autoResize !== undefined || set.box || set.widthMode !== undefined || set.heightMode !== undefined || set.layout || set.props || set.hidden !== undefined || (set.styles && set.styles.text !== undefined)) return true;
  const tok = set.tokens || {};
  if (SIZE_TOKENS.some((k) => getF(tok, k) !== undefined)) return true;
  // A stroke takes room only where the auto-layout counts it.
  return (set.strokes !== undefined || Object.keys(tok).some((k) => k.indexOf("stroke") === 0)) && "strokesIncludedInLayout" in n && n.strokesIncludedInLayout === true;
}
/** The instances of the main component `n` is in, or is, but for those inside another instance. */
async function instancesAround(n: BaseNode | null): Promise<InstanceNode[]> {
  const main = componentHolding(n);
  if (!main || main.remote) return [];
  let found: InstanceNode[] = [];
  try { found = await main.getInstancesAsync(); } catch { found = []; }
  return found.filter((i) => "parent" in i && inDocument(i) && movable(i));
}
export async function patchReach(targets: readonly PatchTarget[]): Promise<Reach> {
  const boxes: BaseNode[] = [], hands: Array<{ instance: InstanceNode }> = [];
  const mains = new Set<ComponentNode>();
  for (const t of targets) {
    if (!inDocument(t.node) || !resizes(t.node, t.set)) continue;
    boxes.push(t.node);
    if (t.set.props && t.node.type === "INSTANCE") hands.push({ instance: t.node });
    const main = componentHolding(t.node);
    if (main) mains.add(main);
  }
  for (const m of mains) boxes.push(...await instancesAround(m));
  return { boxes, hands };
}
/** A layer moved, or put in or taken out of `into`. A layer that leaves a main component takes what was set by hand on it
 *  in each instance with it. */
export async function moveReach(m: MoveTarget): Promise<Reach> {
  if (!inDocument(m.node) || !inDocument(m.parent)) return {};
  const left = await instancesAround(m.node.parent);
  return { boxes: [m.node, ...left, ...await instancesAround(m.parent)], into: [m.node.parent, m.parent], hands: left.map((instance) => ({ instance, at: [m.node] })) };
}
export async function intoReach(parent: BaseNode | null): Promise<Reach> {
  return parent && inDocument(parent) ? { into: [parent], boxes: await instancesAround(parent) } : {};
}
/** What a variable's or a text style's new value moves: every layer that follows it. A colour, a paint or an effect moves
 *  nothing. */
export async function sourceReach(sources: readonly FollowedSource[]): Promise<Reach> {
  const moving = sources.filter((s) => ("variable" in s ? s.variable.resolvedType !== "COLOR" : "style" in s ? s.style.type === "TEXT" : false));
  if (!moving.length) return {};
  const ids = new Set<string>();
  for (const set of await followersOfMany(moving, () => {})) for (const id of set) ids.add(id.charAt(0) === "I" ? id.slice(1).split(";")[0] as string : id); // an instance's layer: the outermost instance
  const boxes: BaseNode[] = [];
  for (const id of ids) { const n = await nodeById(id); if (n) boxes.push(n); }
  return { boxes };
}

// ---------------------------------------------------------------- the batch's own record

/** How many layers an op may move beside the ones it sets for all of them to be read again at each of its changes and
 *  awaits; past it they are read once it is done (an op on hundreds of texts would read them hundreds of times). */
const FEW = 20;

export class Around {
  private readonly held = new Map<SceneNode, Held>();
  private readonly hands = new Map<string, Hands>();
  private op: Held[] = [];
  /** …the ones it only moves */
  private sides: Held[] = [];

  /** Before an op runs: what it can move is read (what the designer moved since the last op that could, told from it). */
  async before(r: Reach): Promise<void> {
    for (const h of r.hands || []) {
      const key = h.instance.id + " " + (h.at || []).map((n) => n.id).join(" ");
      if (!this.hands.has(key) && inDocument(h.instance)) this.hands.set(key, await readHands(h.instance, h.at));
    }
    const f = new Finder();
    for (const n of r.boxes || []) if (inDocument(n)) f.box(n);
    for (const p of r.into || []) if (p && inDocument(p) && p.type !== "PAGE" && p.type !== "DOCUMENT" && p.type !== "SECTION") f.box(p);
    for (const n of r.under || []) if (inDocument(n)) { f.under(n); if (n.type !== "PAGE" && n.type !== "DOCUMENT") f.around(n); }
    this.op = [];
    this.sides = [];
    const sets = new Set<BaseNode>(r.boxes || []);
    for (const n of f.found) {
      if (!movable(n)) continue;
      const had = this.held.get(n);
      const now = readBox(n);
      if (had) this.seen(had, now);
      const h = had || { n, was: now, after: now, moved: new Set<Key>(), theirs: new Set<Key>(), dragged: new Set<Key>(), now };
      if (!had) this.held.set(n, h);
      this.op.push(h);
      if (!sets.has(n)) this.sides.push(h);
    }
    watchSides({ left: (on) => { this.left(on); }, back: (on, moved) => { this.back(on, moved); } });
  }
  /** The op is done: where its layers are now is its doing. */
  done(): void {
    watchSides(null);
    for (const h of this.op) this.own(h);
    for (const h of this.hands.values()) if (inDocument(h.instance)) {
      const has = handsIn(h.instance);
      for (const x of h.list) {
        x.had = has.get(x.id) || [];
        if (x.text && x.on && inDocument(x.on)) x.text.settle();
      }
    }
    this.op = [];
  }

  /** What reads other than the last op left it is the designer's. */
  private seen(h: Held, now: Box): void {
    const drag = now.parent !== h.after.parent ? AXES : draggedBy(h.n, h.after, now);
    for (const k of AXES) if (!sameBox(now, h.after, k) || drag.indexOf(k) >= 0) h.theirs.add(k);
    for (const k of drag) h.dragged.add(k);
    h.after = now;
    h.now = now;
  }
  private own(h: Held, now: Box | null = h.n.removed ? null : readBox(h.n)): void {
    if (!now) return;
    for (const k of AXES) if (!sameBox(now, h.after, k)) h.moved.add(k);
    h.after = now;
  }
  private mine(on: object): Held[] {
    const h = this.held.get(on as SceneNode), sides = this.sides.length <= FEW ? this.sides : [];
    return h && sides.indexOf(h) < 0 ? [h, ...sides] : sides;
  }
  private left(on: object): void { for (const h of this.mine(on)) this.own(h); }
  private back(on: object, moved: readonly string[]): void {
    for (const h of this.mine(on)) {
      if (h.n.removed) continue;
      const now = readBox(h.n);
      if (!moved.length) { this.seen(h, now); continue; }
      // The await set something itself (a text style): a text is where its growth takes it, or the designer dragged it
      // meanwhile. Any other layer is taken for the op's: what the style moved cannot be told from a drag there.
      if (h.n === on && h.n.type === "TEXT") for (const k of draggedBy(h.n, h.after, now)) if (k === "x" || k === "y") { h.theirs.add(k); h.dragged.add(k); }
      this.own(h, now);
    }
  }

  /** As the put-back starts, before anything goes back: what the designer moved since the batch. */
  begin(): void {
    for (const h of this.held.values()) if (!h.n.removed) this.seen(h, readBox(h.n));
    for (const h of this.hands.values()) if (inDocument(h.instance)) {
      const has = handsIn(h.instance);
      for (const x of h.list) x.cleared = x.had.filter((f) => (has.get(x.id) || []).indexOf(f) < 0);
    }
  }
  /** Once every change of the batch is back: the layers it moved go back too. Returns what stays as the designer has it, and
   *  what could not be put back. */
  async putBack(allowed: () => boolean, pass: RestorePass): Promise<{ kept: string[]; lost: string[] }> {
    const kept: string[] = [], lost: string[] = [];
    for (const h of this.hands.values()) await handsBack(h, allowed, pass, kept, lost);
    const depth = (n: SceneNode): number => { let d = 0; for (let p = n.parent; p; p = p.parent) d++; return d; };
    const here = [...this.held.values()].filter((h) => inDocument(h.n) && h.n.parent === h.was.parent).map((h) => [depth(h.n), h] as const).sort((a, b) => a[0] - b[0]).map(([, h]) => h);
    // …and one they dragged is where they left it, when what went back around it moved it.
    const strayed = (h: Held): Key[] => { const now = readBox(h.n), said = pass.kept.get(h.n); return h.now.parent === h.n.parent ? AXES.filter((k) => h.dragged.has(k) && !(said && said.has(k)) && !sameBox(now, h.now, k)) : []; };
    const off = (h: Held): Key[] => {
      const now = readBox(h.n), said = pass.kept.get(h.n);
      const room = now.room, had = h.was.room;
      return AXES.filter((k) => {
        if (h.theirs.has(k) || (said && said.has(k)) || sameBox(now, h.was, k)) return false;
        // Its frame is not the size it was (the designer's now): what holds on to the frame's edges stays where that puts it.
        const wide = k === "x" || k === "width";
        return !(pulled(h.n, wide ? "horizontal" : "vertical") && room && had && !near(wide ? room.width : room.height, wide ? had.width : had.height));
      });
    };
    // The outer ones first, as a frame's size moves what is in it; again while one put back moved another.
    const failed = new Map<Held, string>();
    for (let round = 0; round < 4; round++) {
      let any = false;
      for (const h of here) {
        const keys = off(h), theirs = strayed(h);
        if (!keys.length && !theirs.length) continue;
        if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
        any = true;
        try { if (theirs.length) put(h.n, h.now, theirs); if (keys.length) put(h.n, h.was, keys); failed.delete(h); } catch (e) { failed.set(h, errMsg(e)); }
      }
      if (!any) break;
    }
    for (const h of here) {
      const who = "'" + h.n.name + "' (" + h.n.id + ")";
      const why = failed.get(h);
      const words = wordsOf(off(h));
      if (words.length) lost.push("the " + words.join(" and ") + " of " + who + " could not be put back" + (why !== undefined ? " (" + why + ")" : ""));
      // What the designer moved, of what the batch had moved: said, unless the change that set it says it already.
      const said = pass.kept.get(h.n), now = readBox(h.n);
      const theirs = wordsOf(AXES.filter((k) => h.dragged.has(k) && h.moved.has(k) && !(said && said.has(k)) && !sameBox(now, h.was, k)));
      if (theirs.length) kept.push(keptSentence(who, theirs));
    }
    return { kept, lost };
  }
}

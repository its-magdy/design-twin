// What a write on a review card would overwrite, as the file has it (#285): read as the card goes up, and again when the
// designer presses Apply or Preview. Other than the card was made from, it shows them values the file no longer has, and
// going on would overwrite a change nobody has weighed: the card is made anew instead (writes.ts, review.ts) and nothing
// runs. What the card says in words is cut short and leaves out what it cannot say in few of them; this reads it whole.
//
// Read per op, one entry per layer (or variable, or style): only the fields the op sets, each as what it means (kept.ts
// `meaning`: a bound field by its variable, a hugging axis by its mode), so a change beside them asks nothing. A layer
// A lock on a layer it changes, or above it, is one of its fields: the card names it (locks.ts). A layer
// that goes (a delete, a swap, a re-send's removals) is read with everything below it. Reads only, and
// never throws.
import { isNoted } from "./annotations";
import { linksToSwapped } from "./swaps";
import type { WriteOp } from "../../bridge/src/commands.ts";
import type { ResolvedTargets } from "./review-reads";
import { addSize, boundId, canonical, inFlow, meaning, watch } from "./kept";
import { mainComponentOf } from "./sources";
import { comparableStyle } from "./creates";
import { readText } from "./patch";
import { runsMean } from "./text-merge";
import { swapped, UNREADABLE, type Guarded, type Reading } from "./card-guard";
import { nodesBelow } from "./structure";
import { pageHolding } from "./places";
import { movedIn, removalsOf } from "./keyed";
import { defsChange } from "./component-build";
import { lockOf } from "./locks";
import { inDocument, nodeById } from "./node-lookup";

/** One layer, variable or style a write changes, and what it holds under the fields the write sets: `value` as read, `now`
 *  to read it again (card-guard.ts). A layer that goes has `ids`, every layer below it. */
export type Entry = Guarded;
/** Every entry, by op and id. */
export type FileValues = ReadonlyMap<string, Entry>;

const getF = (n: object, k: string): unknown => (k in n ? Reflect.get(n, k) : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const label = (n: BaseNode): string => "'" + n.name + "'";

const LAYOUT = ["layoutMode", "layoutWrap", "itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "primaryAxisAlignItems", "counterAxisAlignItems", "counterAxisAlignContent", "itemReverseZIndex"] as const;
const STROKES = ["strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "strokeAlign"] as const;
const CORNERS = ["cornerRadius", "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"] as const;
const LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;
/** The node fields each field of a spec or a patch overwrites, but for the ones `read` handles by name. */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  name: ["name"], hidden: ["visible"], opacity: ["opacity"], layout: LAYOUT, radius: CORNERS, autoResize: ["textAutoResize"],
  absolute: ["layoutPositioning"], grow: ["layoutGrow"], alignSelf: ["layoutAlign"], clip: ["clipsContent"], sizeLimits: LIMITS, strokesInLayout: ["strokesIncludedInLayout"], x: ["x"], y: ["y"],
};

function field(n: object, k: string): unknown {
  const bound = boundId(n, k);
  return bound !== null ? { bound } : meaning(getF(n, k));
}
/** Paints or effects with the style that decides them (then only the style counts). */
function styled(n: object, k: string, link: string): unknown {
  const style = getF(n, link);
  return typeof style === "string" && style ? { style } : { v: meaning(getF(n, k)) };
}

/** What `n` holds under the fields `set` sets (a patch's `set`, or a spec's own fields). */
function under(n: SceneNode, set: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const add = (keys: readonly string[]): void => { for (const k of keys) if (k in n) out[k] = field(n, k); };
  const fills = (): void => { if (n.type === "TEXT") out.fills = runsMean(readText(n), "fills"); else if ("fills" in n) out.fills = styled(n, "fills", "fillStyleId"); };
  const strokes = (): void => { if ("strokes" in n) out.strokes = styled(n, "strokes", "strokeStyleId"); add(STROKES); };
  const effects = (): void => { if ("effects" in n) out.effects = styled(n, "effects", "effectStyleId"); };
  // (With what a text style sets on the node as a whole.)
  const font = (): void => { if (n.type === "TEXT") out.font = [runsMean(readText(n), "font"), n.leadingTrim, n.hangingPunctuation, n.hangingList]; };
  const size = (): void => {
    const w = watch(n);
    addSize(w, n);
    out.size = (["width", "height"] as const).map((a) => { const x = w.was(a) as { size: number; sizing: unknown; bound: string | null; follows: boolean }; return x.follows ? [x.sizing] : [x.sizing, x.bound !== null ? x.bound : Math.round(x.size * 1000) / 1000]; });
    // A text's box says how it follows the words too.
    if (n.type === "TEXT") add(["textAutoResize"]);
  };
  for (const k of Object.keys(set)) {
    if (set[k] === undefined) continue;
    const known = FIELDS[k];
    if (known) add(known);
    else if (k === "text" || k === "runs") {
      if (n.type !== "TEXT") continue;
      out.characters = n.characters;
      // New words take the first character's formatting: a text of several formattings loses them.
      if (k === "runs" || readText(n).runs.length > 1) { font(); fills(); out.lists = runsMean(readText(n), "lists"); }
    } else if (k === "font") { font(); if (n.type === "TEXT") add(["textAlignHorizontal", "textAlignVertical"]); }
    else if (k === "fills") fills();
    else if (k === "strokes") strokes();
    else if (k === "effects") effects();
    else if (k === "box" || k === "widthMode" || k === "heightMode") size();
    else if (k === "props" && n.type === "INSTANCE" && isObj(set.props)) {
      // Figma throws on them when the component set has errors: the op says so when it runs, and the rest still counts.
      let now: ComponentProperties;
      try { now = n.componentProperties; } catch { out.props = "unreadable"; continue; }
      out.props = Object.keys(set.props).map((p) => { const key = Object.keys(now).filter((x) => x === p || x.replace(/#[^#]*$/, "") === p)[0]; const v = key === undefined ? undefined : now[key]; return v ? [p, v.value, v.boundVariables && v.boundVariables.value ? v.boundVariables.value.id : null] : [p]; });
    } else if (k === "styles" && isObj(set.styles)) {
      const s = set.styles;
      if (s.text !== undefined) font();
      if (s.fill !== undefined) fills();
      if (s.stroke !== undefined) strokes();
      if (s.effect !== undefined) effects();
    } else if (k === "tokens" && isObj(set.tokens)) {
      for (const f of Object.keys(set.tokens)) if (f === "fills") fills(); else if (f === "strokes") strokes(); else if (f === "width" || f === "height") size(); else add([f]);
    }
  }
  return out;
}

/** Every field of a layer the designer can set and a delete would take, as a write names them, then the rest by name. */
const ALL = { name: 1, hidden: 1, opacity: 1, layout: 1, strokes: 1, radius: 1, effects: 1, autoResize: 1, absolute: 1, grow: 1, alignSelf: 1, clip: 1, sizeLimits: 1, strokesInLayout: 1, fills: 1, runs: 1, font: 1 } as const;
const REST = ["rotation", "blendMode", "isMask", "maskType", "locked", "constraints", "targetAspectRatio", "reactions", "arcData", "pointCount", "innerRadius", "booleanOperation", "cornerSmoothing", "strokeCap", "strokeJoin", "strokeMiterLimit", "dashPattern", "textTruncation", "maxLines", "leadingTrim", "hangingPunctuation", "hangingList", "autoRename", "gridStyleId", "layoutGrids", "guides", "gridRowCount", "gridColumnCount", "gridRowGap", "gridColumnGap", "gridRowSizes", "gridColumnSizes", "gridRowAnchorIndex", "gridColumnAnchorIndex", "gridRowSpan", "gridColumnSpan", "gridChildHorizontalAlign", "gridChildVerticalAlign", "overflowDirection", "numberOfFixedChildren", "sectionContentsHidden", "devStatus", "isExposedInstance", "exportSettings", "explicitVariableModes", "componentPropertyReferences", "annotations", "description", "descriptionMarkdown", "documentationLinks", "constrainProportions", "handleMirroring", "variableWidthStrokeProperties", "complexStrokeProperties", "transformModifiers", "transform3d", "transformOrigin", "scene3d", "textPathStartData", "characters", "fontName", "fontSize", "openTypeFeatures"] as const;
/** A vector network with its points as parts of `w` × `h`. */
function relative(net: Record<string, unknown>, w: number, h: number): unknown {
  const at = (v: unknown, all: number): unknown => (typeof v === "number" ? Math.round((v / (all || 1)) * 1000) / 1000 + 0 : v);
  const point = (p: unknown): unknown => (isObj(p) ? { ...p, x: at(p.x, w), y: at(p.y, h) } : p);
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
  return meaning({ ...net, vertices: list(net.vertices).map(point), segments: list(net.segments).map((g) => (isObj(g) ? { ...g, tangentStart: point(g.tangentStart), tangentEnd: point(g.tangentEnd) } : g)) });
}
const grouped = (n: BaseNode): n is GroupNode | BooleanOperationNode | TransformGroupNode => n.type === "GROUP" || n.type === "BOOLEAN_OPERATION" || n.type === "TRANSFORM_GROUP";
/** Where `x` is, and its size and outline, as far as they are its own. Figma moves and resizes layers when something around
 *  them changes, which is no edit of theirs: in an auto-layout flow the layout gives the place; outside one, a layer
 *  constrained to the right, the centre or both sides follows its frame's size, so it is read against that. A group has no
 *  place or size but its layers'. `sized`: its size is its own (an instance's is its main's until it is resized). `root`: the layer that goes itself, whose place is the layout's around it. */
function place(x: SceneNode, root: BaseNode, sized = true): unknown {
  if (grouped(x)) return "group";
  const top = x === root;
  const out: unknown[] = [];
  // Figma gives the place of a layer in a group (or a boolean operation) in the frame around the group. The outermost of
  // them moves with the layout, or is the layer that goes: then it is read from there.
  let group: SceneNode | null = null;
  let frame: BaseNode | null = x.parent;
  while (frame && grouped(frame) && !(group && group === root)) { group = frame; frame = frame.parent; }
  const from = group && (group === root || inFlow(group)) ? group : null;
  const flows = inFlow(x);
  const held = getF(x, "constraints");
  const near = (v: number): number => Math.round(v * 10) / 10;
  let resized = false;
  for (const [at, size, side, sizing] of [["x", "width", "horizontal", "layoutSizingHorizontal"], ["y", "height", "vertical", "layoutSizingVertical"]] as const) {
    const by = !flows && !from && isObj(held) && frame && size in frame ? held[side] : "MIN";
    const all = Number(frame ? getF(frame, size) : 0), v = x[at] - (from ? from[at] : 0), own = x[size];
    const follows = by === "STRETCH" || by === "SCALE";
    if (follows || getF(x, sizing) === "FILL" || getF(x, sizing) === "HUG") resized = true;
    if (!top && !flows) out.push(by === "MAX" ? ["end", near(all - v)] : by === "CENTER" ? ["mid", near(v - all / 2)] : by === "STRETCH" ? [near(v), near(all - v - own)] : by === "SCALE" && all ? [Math.round((v / all) * 10000), Math.round((own / all) * 10000)] : near(v));
    // Its own size, unless it follows its frame's (a hugging or filling one: said by its mode).
    if (!follows && sized) { const w = watch(x); addSize(w, x); const a = w.was(size) as { size: number; bound: string | null; follows: boolean }; out.push(a.follows ? "follows" : a.bound !== null ? a.bound : near(a.size)); }
  }
  // Flipped or turned, wherever it is.
  const m = getF(x, "relativeTransform");
  if (Array.isArray(m)) out.push((m as unknown[]).map((row) => (Array.isArray(row) ? (row as unknown[]).slice(0, 2).map((v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 + 0 : v)) : null)));
  // An outline: one that follows its frame's size is read against its own, as every point moves with it.
  let net: unknown;
  try { net = getF(x, "vectorNetwork"); } catch { net = undefined; }
  if (isObj(net)) out.push(resized ? relative(net, x.width, x.height) : meaning(net));
  else {
    let paths: unknown;
    try { paths = getF(x, "vectorPaths"); } catch { paths = undefined; }
    if (paths !== undefined) { const text = canonical(meaning(paths)); out.push(resized ? text.replace(/-?[0-9.]+(e-?[0-9]+)?/g, "#") : text); }
  }
  return out;
}

/** The layers of `n` read one by one: all below it, but for an instance's own. Those are its main component's and follow
 *  it; what the designer made of them is what Figma lists as the instance's overrides (null: it cannot say, so they are read).
 *  A slot in one holds layers of theirs. */
function overridesOf(x: InstanceNode): InstanceNode["overrides"] | null {
  try { return x.overrides || []; } catch { return null; }
}
function ownLayers(n: BaseNode, out: BaseNode[] = [], within = false): BaseNode[] {
  const slot = n.type === "SLOT";
  if (!within || slot) out.push(n);
  if ("children" in n) for (const c of n.children) ownLayers(c, out, (within && !slot) || (n.type === "INSTANCE" && overridesOf(n) !== null));
  return out;
}
/** What a designer sets on an instance or a layer of it that `overrides` never lists (its NodeChangeProperty has no such
 *  field). */
const UNLISTED = ["explicitVariableModes", "annotations"] as const;
/** The main component of `n` and of each instance below it, by the instance's id: a swap shows in nothing else for sure. It
 *  can only be read with an await, so it is compared apart (card-guard.ts stillMains). */
async function mainsBelow(n: BaseNode): Promise<Reading> {
  const out: Record<string, string> = {};
  await Promise.all(nodesBelow(n).map(async (x) => {
    if (x.type !== "INSTANCE" || typeof x.getMainComponentAsync !== "function") return;
    const id = x.id;
    let main: ComponentNode | null = null;
    try { main = await x.getMainComponentAsync(); } catch { main = null; }
    out["main " + id] = main ? main.id : "none";
  }));
  return out;
}
/** Which main component `x`, and each instance in it, shows, as far as it can be told with no await (#321): the ids of an
 *  instance's layers are its main component's layers' ("I5:2;9:4" is layer 9:4 of the main), so a swap gives it other
 *  ones. One whose main component has no layers shows only what it takes from it: its paints, strokes, effects, corners,
 *  layout and size. This is read again in the same turn as the removal (card-guard.ts stillGoing), which the main
 *  component itself cannot be (mainsBelow awaits, and the designer can swap during that). */
function shownBy(x: InstanceNode): unknown {
  const out: unknown[] = [];
  for (const c of nodesBelow(x)) {
    if (c.type !== "INSTANCE") continue;
    let layers: readonly SceneNode[];
    try { layers = c.children; } catch { out.push([c.id, null]); continue; }
    out.push(layers.length ? [c.id, layers.map((k) => k.id)] : [c.id, [], under(c, LOOK), Math.round(c.width * 100) / 100, Math.round(c.height * 100) / 100]);
  }
  return out;
}
/** What an instance with no layers takes from its main component. */
const LOOK = { fills: 1, strokes: 1, effects: 1, radius: 1, layout: 1, clip: 1 } as const;
/** An instance as the designer has it: its place, and each field they changed on it or on a layer of it. */
function instance(x: InstanceNode, root: BaseNode): unknown {
  const changed = overridesOf(x) || [];
  const below = new Map<string, BaseNode>();
  // What Figma lets them set without listing it, on any layer of it that has some.
  const unlisted: unknown[] = [];
  for (const c of nodesBelow(x)) {
    below.set(c.id, c);
    const set = UNLISTED.map((k) => { let v: unknown; try { v = getF(c, k); } catch { v = null; } return typeof v === "object" && v !== null && Object.keys(v).length ? [k, meaning(v)] : null; }).filter((v) => v !== null);
    if (set.length) unlisted.push([c.id, set]);
  }
  const said: unknown[] = [];
  let sized = false;
  for (const o of changed) {
    const at = below.get(o.id);
    if (o.id === x.id && o.overriddenFields.some((f) => f === "width" || f === "height")) sized = true;
    said.push([o.id, o.overriddenFields.slice().sort().map((f) => {
      if (!at) return [f];
      if (at.type === "TEXT" && (f === "characters" || f === "text")) return [f, at.characters];
      if (at.type === "TEXT" && f === "styledTextSegments") return [f, runsMean(readText(at), "font"), runsMean(readText(at), "fills"), runsMean(readText(at), "lists")];
      let v: unknown;
      try { v = getF(at, f); } catch { v = null; }
      return [f, f === "componentProperties" ? values(v) : f === "x" || f === "y" || f === "relativeTransform" || (at === x && (f === "width" || f === "height")) ? null : meaning(v)];
    })]);
  }
  return [place(x, root, sized), unlisted, said.sort((a, b) => (canonical(a) < canonical(b) ? -1 : 1)), ["name", "visible", "opacity", "blendMode", "rotation", "locked", "constraints", "layoutPositioning", "layoutGrow", "layoutAlign", "layoutSizingHorizontal", "layoutSizingVertical", "targetAspectRatio", "devStatus", "gridRowAnchorIndex", "gridColumnAnchorIndex", "gridRowSpan", "gridColumnSpan", "gridChildHorizontalAlign", "gridChildVerticalAlign", "isExposedInstance"].map((k) => { try { return meaning(getF(x, k)); } catch { return null; } })];
}
/** A component's property definitions but its variants' (those are their names). */
function definitions(c: ComponentNode | ComponentSetNode): unknown {
  const defs = c.componentPropertyDefinitions;
  return Object.keys(defs).map((k) => { const d = defs[k]; return d && d.type !== "VARIANT" ? [k, meaning(d)] : null; }).filter((d) => d !== null);
}
/** An instance's property values, by key. */
const values = (p: unknown): unknown => (isObj(p) ? Object.keys(p).map((k) => { const v = p[k]; return [k, isObj(v) ? v.value : null]; }) : null);

/** A layer that goes, with everything below it, layer by layer: what would be lost with it. Its own place is the layout's
 *  around it. */
function whole(n: BaseNode): Record<string, unknown> {
  const all: Record<string, unknown> = {};
  for (const x of ownLayers(n)) {
    // (Its parent first: card-guard.ts nameOf reads it.)
    const out: unknown[] = [x.parent && x !== n ? x.parent.id : null, x.type];
    all[x.id] = out;
    if (x.type === "PAGE" || x.type === "DOCUMENT") continue;
    if (x.type === "INSTANCE") {
      out.push(instance(x, n));
      // Its own field, as a new default of its main's moves this. Figma throws on it when its component set has errors.
      let p: unknown;
      try { p = x.componentProperties; } catch { p = null; }
      all["props " + x.id] = values(p);
      all["layers " + x.id] = shownBy(x);
      continue;
    }
    // Its own field: an op of the batch that builds in it changes this and nothing else (keyed.ts).
    if ("children" in x) all["order " + x.id] = x.children.map((c) => c.id);
    // A component's own properties, wired to a layer or not (a variant has none: Figma throws).
    if (x.type === "COMPONENT" || x.type === "COMPONENT_SET") { try { all["definitions " + x.id] = definitions(x); } catch { /* a variant */ } }
    out.push(under(x, ALL), place(x, n), getF(x, "layoutSizingHorizontal"), getF(x, "layoutSizingVertical"));
    for (const k of REST) { let v: unknown; try { v = getF(x, k); } catch { v = null; } if (v !== undefined) out.push(k, meaning(v)); }
  }
  return all;
}

/** Section `s` and the ones around it, where it is and where the batch moves it (or one around it) to. */
function sectionsAround(s: BaseNode | null, moves: ResolvedTargets["moves"]): SectionNode[] {
  const out: SectionNode[] = [];
  const walk = (n: BaseNode | null): void => {
    for (let p = n; p && p.type === "SECTION" && out.indexOf(p) < 0; p = p.parent) {
      out.push(p);
      for (const m of moves.values()) if (m.node === p) walk(m.parent);
    }
  };
  walk(s);
  return out;
}
/** `on` is a layer that is no longer in the document (a variable or a style has no place in it). */
const layerGone = (on: object | null): boolean => on !== null && "parent" in on && !inDocument(on as BaseNode);

/** What the file holds now under everything the batch `list` (resolved as `t`) would overwrite or remove. */
export async function fileValues(list: readonly WriteOp[], t: ResolvedTargets): Promise<FileValues> {
  const out = new Map<string, Entry>();
  const put = (op: number, id: string, who: string, value: () => Readonly<Record<string, unknown>>, on: object | null = null, ids?: () => ReadonlySet<string>): void => {
    // A layer Figma cannot read by then is other than expected, whatever it was: never an error of its own, never let by.
    const now = (): Reading => { let v: Readonly<Record<string, unknown>>; try { v = value(); } catch { v = { [UNREADABLE]: true }; } const r: Record<string, string> = {}; for (const k of Object.keys(v)) r[k] = canonical(v[k]); return r; };
    out.set(op + ":" + id, { key: op + ":" + id, op, who, on, value: now(), now, gone: () => layerGone(on), ...(ids ? { ids } : {}) });
  };
  /** The main component a layer is in is part of what the card says: moved into one since, other layers follow it. */
  const main = (n: BaseNode): string | null => { const c = mainComponentOf(n); return c ? c.id : null; };
  /** A layer held from before that has gone since is the op's to refuse as missing, not a value that changed. */
  const layer = (op: number, n: BaseNode, value: () => Readonly<Record<string, unknown>>, key = n.id, ids?: () => ReadonlySet<string>): void => {
    if (inDocument(n)) put(op, key, label(n), value, n, ids);
    else out.set(op + ":" + key, { key: op + ":" + key, op, who: "", on: null, value: {}, now: () => ({}), gone: () => true });
  };
  /** Where a layer is, for one that moves or goes: put somewhere else since, or into a main component, the card no longer
   *  says what the op does. */
  const where = (n: SceneNode): Record<string, unknown> => ({ parent: n.parent ? n.parent.id : null, main: main(n), at: spot(n) });
  /** A group has no place but its layers': where they are drawn from, unless a layout gives it. */
  const spot = (n: SceneNode): unknown => {
    if (!grouped(n)) return place(n, figma.root);
    for (let g: BaseNode | null = n; g && grouped(g); g = g.parent) if (inFlow(g)) return "flow";
    return [Math.round(n.x * 10) / 10, Math.round(n.y * 10) / 10];
  };
  const mains: Array<Promise<void>> = [];
  const going = (op: number, n: BaseNode, key = n.id): void => {
    const had = new Set(nodesBelow(n).map((x) => x.id));
    // The flows that start in it go with it.
    const page = pageHolding(n);
    const flows = (): unknown => (page ? (page.flowStartingPoints || []).filter((f) => had.has(f.nodeId)).map((f) => [f.nodeId, f.name]) : null);
    layer(op, n, () => ({ ...(n.type === "PAGE" || n.type === "DOCUMENT" ? {} : where(n)), flows: flows(), ...whole(n) }), key, () => new Set(nodesBelow(n).map((x) => x.id)));
    const e = out.get(op + ":" + key);
    if (!e || !inDocument(n)) return;
    const read = (): Promise<Reading> => mainsBelow(n);
    mains.push(read().then((m) => { out.set(e.key, { ...e, had, mains: m, readMains: read }); }));
  };
  const read = async (i: number, op: WriteOp): Promise<void> => {
    const p = t.patches.get(i);
    if (p) layer(i, p.node, () => ({ main: main(p.node), lock: lockOf(p.node), ...under(p.node, { ...p.set }) }));
    const r = t.rules.get(i);
    // (Its locks are its matches: one locked or unlocked since is refused by the rule's token.)
    if (r) for (const m of r.matches) layer(i, m.node, () => ({ main: main(m.node), ...under(m.node, { ...m.set }) }));
    if ((op.op === "setFill" || op.op === "setText") && op.nodeId) {
      const n = await nodeById(op.nodeId);
      if (n && n.type !== "PAGE" && n.type !== "DOCUMENT") layer(i, n, () => ({ main: main(n), lock: lockOf(n), ...under(n, op.op === "setFill" ? { fills: true } : { text: true }) }));
    }
    const mode = t.modes.get(i);
    if (mode) layer(i, mode.node, () => ({ main: main(mode.node), lock: lockOf(mode.node), mode: (mode.node.explicitVariableModes || {})[mode.collection.id] }));
    const proto = t.protos.get(i);
    if (proto) layer(i, proto.node, () => (proto.kind === "reactions" ? { main: main(proto.node), lock: lockOf(proto.node), reactions: proto.node.reactions } : { flow: proto.page.flowStartingPoints.filter((f) => f.nodeId === proto.node.id).map((f) => f.name) }));
    // (Another annotation on it is not the op's: both stay.)
    const note = t.notes.get(i);
    if (note) layer(i, note.node, () => ({ main: main(note.node), lock: lockOf(note.node), noted: isNoted(note.node, note.text) }));
    const move = t.moves.get(i);
    if (move) layer(i, move.node, () => ({ ...where(move.node), into: inDocument(move.parent) ? main(move.parent) : null }));
    // A place among others is said by its number: what is there has to be what the card was made from. (On the frame it goes
    // into, so what an earlier op adds there is the batch's.)
    if (move && inDocument(move.parent) && (move.index !== undefined || move.node.parent === move.parent)) layer(i, move.parent, () => ({ order: move.parent.children.map((c) => c.id) }), "into " + move.parent.id);
    const v = t.variables.get(i);
    if (v) put(i, v.variable.id, "'" + v.variable.name + "'", () => ({ values: v.modes.map((m) => v.variable.valuesByMode[m.modeId]) }), v.variable);
    const st = t.styles.get(i);
    if (st) put(i, st.style.id, "'" + st.style.name + "'", () => ({ style: comparableStyle(st.style) }), st.style);
    const made = t.creates ? t.creates.targets.get(i) : undefined;
    if (made && made.kind === "variables") for (const row of made.rows) { const x = row.existing; if (x) put(i, x.id, "'" + row.name + "'", () => ({ values: x.valuesByMode }), x); }
    if (made && made.kind === "styles") for (const row of made.rows) { const x = row.existing; if (x) put(i, x.id, "'" + x.name + "'", () => ({ style: comparableStyle(x) }), x); }
    const gone = t.deletes.get(i) || (t.swaps ? t.swaps.get(i) : undefined);
    if (gone) going(i, gone.node);
    const tree = t.trees.get(i);
    const u = tree ? tree.update : undefined;
    // A new frame grows the section it lands in, and the ones around that.
    if (tree && !u && tree.dest.section) for (const held of sectionsAround(tree.dest.section.node, t.moves)) { layer(i, held, () => ({ size: [Math.round(held.width * 100) / 100, Math.round(held.height * 100) / 100] }), "section " + held.id); }
    if (u) {
      layer(i, u.root, () => ({ root: u.root.id, main: main(u.root) }), "result");
      for (const x of u.plan.updates) {
        const direct: Record<string, unknown> = {};
        for (const e of x.extras) direct[e] = true;
        layer(i, x.ref, () => ({ lock: lockOf(x.ref), ...under(x.ref, { ...(x.set || {}), ...direct, ...(x.font ? { font: true } : {}) }) }));
      }
      // A component: its property definitions, brought to the spec whole (its variants' are their names), the wiring this
      // changes, and a set's size, which new variants grow.
      if (u.component) {
        const owner = u.component.defs.owner;
        const changes = defsChange(u.component.defs);
        layer(i, owner, () => ({ definitions: definitions(owner), ...(changes ? { lock: lockOf(owner) } : {}), ...(owner.type === "COMPONENT_SET" && u.plan.builds.length ? under(owner, { box: true }) : {}) }), "defs");
        // …and the bindings it leaves: what a layer follows decides how its new text is set (component-build.ts leaveBound).
        for (const w of u.component.defs.wiring) layer(i, w.ref, () => ({ ...(w.unwire.length || w.wire.length ? { lock: lockOf(w.ref) } : {}), wiring: getF(w.ref, "componentPropertyReferences") || null }), "wiring " + w.ref.id);
      }
      for (const n of removalsOf(u)) going(i, n, "gone " + n.id);
      for (const o of u.plan.orders) {
        const moves = movedIn(o);
        layer(i, o.parent, () => ({ order: "children" in o.parent ? o.parent.children.map((c) => c.id) : [], locks: moves.map((n) => (inDocument(n) ? lockOf(n) : null)) }), "order " + o.parent.id);
      }
    }
    if ((op.op === "createFrame" || op.op === "createText") && op.parentId) { const n = await nodeById(op.parentId); if (n) layer(i, n, () => ({ main: main(n) })); }
  };
  // A link to a layer a swap replaces is lost with it, and the card names the ones there are. One entry per page, checked
  // with the layers that go (`ids`), right before the first is removed.
  if (t.swaps) for (const l of linksToSwapped(t.swaps)) {
    put(l.op, "links " + l.page.id, l.who, () => ({ links: l.read() }), null, () => l.ids);
  }
  for (const [i, op] of list.entries()) {
    // What cannot be read is said by the op itself (or the card waits for it, review-reads.ts): never an error here.
    try { await read(i, op); } catch { put(i, "unread", "", () => ({})); }
  }
  await Promise.all(mains);
  return out;
}

/** The names of what reads other in `now` than in `then` (each once, in op order), or null when all of it is the same.
 *  `skip`: ops left out. */
export function changedSince(then: FileValues, now: FileValues, skip: (op: number) => boolean = () => false): string[] | null {
  const out: string[] = [];
  const add = (e: Entry): void => { if (!skip(e.op) && out.indexOf(e.who) < 0) out.push(e.who); };
  for (const [k, e] of now) { const was = then.get(k); if (!e.gone() && (!was || canonical(was.value) !== canonical(e.value) || swapped(was.mains, e.mains).length)) add(e); }
  for (const [k, e] of then) if (!now.has(k)) add(e);
  return out.length ? out : null;
}

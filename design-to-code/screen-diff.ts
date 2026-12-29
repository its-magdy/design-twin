// screen-diff.ts — the one notion of "changed" between two node trees: which fields of a node differ, in which
// category, and which nodes were added, removed, re-parented or re-ordered. A library, not an entry: design-diff
// (two exports of one screen, matched by node id) and get-component --diff (the variants of one component set,
// matched by layer name path) both compare with it, so the two never disagree on what a change is.
//
// The generic key loops below compare WHATEVER a document or node carries, named field or not; they
// read through types.ts `bag()` (the interfaces there name SOME keys and have no string index).
import type { TableCell } from "../bridge/src/doc-types.ts";
import type { Box, DiffCategory, DiffNodeRef, FieldDiff, IrNode, ScreenDiff, ScreenDoc } from "./types.ts";
import { bag } from "./types.ts";
import { manifestOf, screenRoots } from "./export-shape.ts";
import { namedLayers } from "../bridge/src/unreadable.ts";

const CATEGORY: Partial<Record<DiffCategory, string[]>> = {
  text: ["text", "runs", "truncate", "maxLines", "autoResize"],
  typography: ["font", "textTokens", "missingFont", "textStyleOverrides"], // overrides sit over the text STYLE the font came from
  paint: ["fills", "strokes", "effects", "opacity", "blendMode", "mask", "maskType"],
  layout: ["ownSize", "layout", "widthMode", "heightMode", "sizeLimits", "aspectRatio", "grow", "alignSelf", "absolute", "pin", "clip", "fixedChildren", "strokesInLayout", "layoutGrids",
    "gridColumnSpan", "gridRowSpan", "gridColumnStart", "gridRowStart", "gridJustifySelf", "gridAlignSelf", "size", "scroll"],
  shape: ["radius", "cornerSmoothing", "rotation", "flipped", "skew", "transformOrigin", "transform3d", "scene3d", "sourceTransform", "arc", "shape", "booleanOp", "textPath", "modifiers"],
  tokens: ["tokens", "styles", "variableModes", "propTokens"],
  component: ["component", "mainComponent", "props", "propRefs", "overrides", "exposedInstances", "detachedFrom", "scaleFactor", "tableCells"],
  visibility: ["hidden"],
  asset: ["asset", "assetFrom", "geometry", "assetSkipped", "exportSettings", "fallback"],
  interaction: ["reactions", "overlay", "motion"],
  handoff: ["annotations", "devStatus", "devStatusNote", "name", "type"],
};
// Object.keys widens CATEGORY's keys to string; the guard narrows them back (each IS a key of CATEGORY).
const isDiffCategory = (k: string): k is DiffCategory => Object.hasOwn(CATEGORY, k);
const CATEGORY_OF = new Map<string, DiffCategory>();
for (const cat of Object.keys(CATEGORY)) if (isDiffCategory(cat)) for (const f of CATEGORY[cat] || []) CATEGORY_OF.set(f, cat);
// `parent`: what holds a pulled root (doc-types.ts RootParent). Read by rootHeld below, never compared as a field.
const IGNORED = new Set(["children", "box", "renderBox", "id", "css", "measurements", "pluginData", "sharedData", "parent"]);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const brief = (v: unknown): string | undefined => { const s = typeof v === "string" ? v : JSON.stringify(v); return s === undefined ? undefined : s.length > 160 ? s.slice(0, 157) + "…" : s; };

// Every differing LEAF under a field, as `fills[0].stops[2].color`. Reporting a nested value whole
// meant a one-stop gradient edit printed as two blobs truncated to the same 157 characters — "paint
// changed", with nothing to say what. A value that changes TYPE (object ↔ scalar, array ↔ object) is a leaf.
const MAX_LEAVES = 12;
interface Leaf { at: string; before: unknown; after: unknown }
const isObj = (v: unknown): v is object => v !== null && typeof v === "object";
function leaves(before: unknown, after: unknown, at: string, out: Leaf[] = []): Leaf[] {
  if (same(before, after)) return out;
  if (!isObj(before) || !isObj(after) || Array.isArray(before) !== Array.isArray(after)) { out.push({ at, before, after }); return out; }
  // Past the guard above both sides are arrays or neither is.
  const keys: Array<string | number> = Array.isArray(before) && Array.isArray(after) ? Array.from({ length: Math.max(before.length, after.length) }, (_, i) => i) : [...new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const k of keys) leaves(bag(before)[k], bag(after)[k], typeof k === "number" ? `${at}[${k}]` : `${at}.${k}`, out);
  return out;
}
function fieldDiffs(key: string, before: unknown, after: unknown, category: DiffCategory): FieldDiff[] {
  const all = leaves(before, after, key);
  const out: FieldDiff[] = all.slice(0, MAX_LEAVES).map((l) => ({ field: l.at, category, before: brief(l.before), after: brief(l.after) }));
  if (all.length > MAX_LEAVES) out.push({ field: key, category, before: undefined, after: `… and ${all.length - MAX_LEAVES} more difference(s) under \`${key}\`` });
  return out;
}

// id -> { node, parentId, path, childIds }
// `parent`: the parent NODE (null on a root) — the format normaliser decides grid-child noise by it.
// `canvas`: the root whose move on the canvas also moves this node's own x/y (the root itself, or a layer whose ancestors are
// all groups: Figma gives a group's children coordinates of what holds the group), else null. An `absolute` root is a layer
// pulled on its own, laid over its parent: its x/y is its place there, not on the canvas. A layer in a SECTION lies on the
// canvas as a root does (a section is only ever on the canvas), so it is its own such root: where it is parked there is no change.
// `held`: for a root, where it lies (rootHeld); null for every other layer.
// `faded`: the layer, or one above it (in the export, or above the pulled root), is at 0% opacity: nothing in it shows.
interface IndexEntry { node: IrNode; parent: IrNode | null; parentId: string | null; path: string; childIds: string[]; canvas: IrNode | null; held: Held | null; faded: boolean }
function index(doc: ScreenDoc): Map<string, IndexEntry> {
  const out = new Map<string, IndexEntry>();
  const walk = (node: IrNode, parent: IrNode | null, trail: string[], canvas: IrNode | null, held: Held | null, under: boolean): void => {
    if (!node || typeof node !== "object" || node.id === undefined) return;
    const here = [...trail, node.name || node.type || node.id];
    const kids = Array.isArray(node.children) ? node.children : [];
    const faded = under || node.opacity === 0;
    out.set(String(node.id), { node, parent, parentId: parent ? String(parent.id) : null, path: here.join(" > "), childIds: kids.map((k) => String(k && k.id)), canvas, held, faded });
    for (const k of kids) walk(k, node, here, node.type === "GROUP" ? canvas : node.type === "SECTION" && k && !k.absolute ? k : null, null, faded);
  };
  for (const r of screenRoots(doc)) { const held = rootHeld(doc, r); walk(r, null, [], r.absolute ? null : r, held, held.faded); }
  return out;
}

// Where a root lies, from what the export says holds it (`parent`, written by a --node or selection pull):
//   canvas  on the page, in a section or in a component set: its x/y are where the designer parked it, and a move is no change
//   auto    in a layer whose auto layout places it: its x/y follow from its neighbours, and a move is no change of its own
//   placed  in a layer that was not pulled, at an x/y chosen there: a move is a change
//   unknown an export from before `parent` was written. A page walk's layers are the page's own, so they are on the canvas.
// `in`: the layer its x/y are measured in (for a root in a group, what holds the group). `index`: its place among the
// layers an auto layout places there, when the export says it. `walk`: a page walk's layer, which carries no record and needs none.
const CANVAS_HOLDERS = new Set(["PAGE", "SECTION", "COMPONENT_SET"]);
interface Held { kind: "canvas" | "auto" | "placed" | "unknown"; in?: { id: string; type: string; name: string }; faded: boolean; index?: number; walk?: true }
function rootHeld(doc: ScreenDoc, root: IrNode): Held {
  const p = root.parent;
  if (!p || typeof p !== "object" || typeof p.type !== "string") return "tree" in doc ? { kind: "canvas", faded: false, walk: true } : { kind: "unknown", faded: false };
  const holder = p.space ?? p;
  return { kind: CANVAS_HOLDERS.has(holder.type) ? "canvas" : p.auto ? "auto" : "placed", in: { id: holder.id, type: holder.type, name: holder.name }, faded: p.faded === true, ...(p.auto && typeof p.index === "number" ? { index: p.index } : {}) };
}
const holderName = (h: Held): string => h.in ? `${h.in.type} ${h.in.name} (${h.in.id})` : h.walk ? "the page's canvas (a page walk's layer)" : "unknown";

const ROOT_IGNORED = new Set(["tree", "nodes", "exportedAt", "manifest", "snapshot", "assets", "screen", "file", "reference"]);
const nameOf = (idx: Map<string, IndexEntry>, id: string): string => { const e = idx.get(id); return e ? e.node.name || e.node.type || id : id; };
const describe = (e: IndexEntry): DiffNodeRef => ({ id: String(e.node.id), name: e.node.name, type: e.node.type, path: e.path, parentId: e.parentId });

// The node types that hold children (Figma's ChildrenMixin) — `layout` describes how a node lays out ITS
// OWN children, so a newer plugin writes it only on these. An ALLOW-list: every other type (text, shapes,
// vectors, SLICE, STICKY, any type added later) counts as a leaf, so its `{mode:"absolute"}` is noise.
const CONTAINERS = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "GROUP", "BOOLEAN_OPERATION", "SECTION", "TRANSFORM_GROUP",
  "SLOT", "SLIDE", "SLIDE_ROW", "SLIDE_GRID", "PAGE"]);
const GRID_CHILD_KEYS = ["gridColumnStart", "gridRowStart", "gridColumnSpan", "gridRowSpan", "gridJustifySelf", "gridAlignSelf"] as const;
const ABSOLUTE_ONLY = new Set(["mode", "width", "height"]);
// What an older plugin wrote and a newer one does not, decided exactly as the plugin decides it:
//   - the six grid-child keys on a node that is NOT an in-flow child of a grid: a root (its parent is not
//     exported), an `absolute` child, or a child of a parent whose layout is not `display:"grid"` (the old
//     plugin wrote anchors -1 on every node and `gridAlignSelf/gridJustifySelf:"start"` off a grid). On an
//     in-flow grid child only an anchor of -1 (not a track index) is noise; a real anchor/span/self-align compares.
//   - `layout` that is the bare `{mode:"absolute",width,height}` record on a type that is not a container,
//     and any `layout` on an asset/geometry/assetSkipped leaf (the inset is baked into the picture). A node
//     that HAS children keeps its layout whatever its type. Everything else compares.
// Returns `n` itself when there is nothing to strip, else a shallow copy.
function formatNoise(n: IrNode, parent: IrNode | null): IrNode {
  const lay = n.layout, isAssetLeaf = n.asset !== undefined || n.geometry !== undefined || n.assetSkipped !== undefined;
  const gridItem = !!parent && !n.absolute && parent.layout?.display === "grid";
  const dropGrid = GRID_CHILD_KEYS.filter((k) => n[k] !== undefined && (!gridItem || ((k === "gridColumnStart" || k === "gridRowStart") && n[k] === -1)));
  const dropLayout = !!lay && !n.children && (isAssetLeaf || (!CONTAINERS.has(n.type) && lay.mode === "absolute" && Object.keys(lay).every((k) => ABSOLUTE_ONLY.has(k))));
  if (!dropGrid.length && !dropLayout) return n;
  const out: IrNode = { ...n };
  for (const k of dropGrid) delete out[k];
  if (dropLayout) delete out.layout;
  return out;
}
const hasNoise = (e: IndexEntry): boolean => formatNoise(e.node, e.parent) !== e.node;

const cellLost = (n: IrNode): boolean => (n.tableCells || []).some((row) => row.some((c) => c.unreadable !== undefined));
// Two versions of a table, less every cell that either side could not read, each cell at [row][col] (an export's own rows
// are packed), so the others are compared with themselves. The table is named in the warnings instead.
function readCells(a: IrNode, b: IrNode): [IrNode, IrNode] {
  if (!cellLost(a) && !cellLost(b)) return [a, b];
  const at = (c: TableCell): string => `${c.row},${c.col}`;
  const lost = new Set([a, b].flatMap((n) => (n.tableCells || []).flat().filter((c) => c.unreadable !== undefined).map(at)));
  const keep = (n: IrNode): IrNode => {
    const grid: TableCell[][] = [];
    for (const c of (n.tableCells || []).flat()) if (!lost.has(at(c))) (grid[c.row] ??= [])[c.col] = c;
    return { ...n, tableCells: grid };
  };
  return [keep(a), keep(b)];
}

// Moved with its root and nowhere else (0.02: both ends of both offsets are rounded to 2 decimals).
function movedWithCanvas(old: IndexEntry, neu: IndexEntry, key: "x" | "y"): boolean {
  if (!old.canvas || !neu.canvas) return false;
  // A root placed in a layer that was not pulled: its x/y are its place there, on both sides in the same layer.
  if (old.held?.kind === "placed" && neu.held?.kind === "placed" && old.held.in?.id === neu.held.in?.id && old.canvas === old.node && neu.canvas === neu.node) return false;
  const off = (e: IndexEntry, root: IrNode): number => (e.node[key] ?? 0) - (root[key] ?? 0);
  return Math.abs(off(old, old.canvas) - off(neu, neu.canvas)) <= 0.02;
}

// `--no-assets` on ONE side: whether that graphic changed is unknown, so nothing about its file is compared. The other side
// must be a graphic too (a file, its geometry, a hidden one, or a vector with nothing to paint or a frame with no area, which carry no mark):
// a layer that became a graphic, or stopped being one, is a change.
const ASSET_KEYS = new Set(["asset", "assetFrom", "assetSkipped", "geometry"]);
const VECTORS = new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "POLYGON", "ELLIPSE"]);
const noArea = (n: IrNode): boolean => n.box?.w === 0 || n.box?.h === 0; // an icon frame that draws nothing: marked only by --no-assets
const hasGraphic = (n: IrNode): boolean => n.asset !== undefined || n.geometry !== undefined;
const skippedBeside = (a: IrNode, b: IrNode): boolean => a.assetSkipped === true && b.assetSkipped !== true && (hasGraphic(b) || b.assetSkipped === "hidden" || VECTORS.has(b.type) || noArea(b));
const assetUnknown = (a: IrNode, b: IrNode): boolean => skippedBeside(a, b) || skippedBeside(b, a);
// An exported file has the layer's transform drawn in, so it sits under `sourceTransform` there and bare on a skipped one.
const bareTransform = (n: IrNode): IrNode => { const { sourceTransform, ...rest } = n; return { ...rest, ...sourceTransform }; };

// One graphic on one side, its layers in the tree on the other. The plugin draws an icon frame (or a painted boolean) into ONE
// file and lists none of its layers; it walks into the same frame when it cannot be one graphic: at 0% opacity (Figma gives no
// file there), with no width or height, renamed so that it no longer reads as an icon, grown past icon size, or holding a text.
// Its layers then appear or vanish from the tree without one of them having been added or deleted.
// Not a picture: a layer with an image fill is one file only when it holds no layers at all, so whatever it held is really gone.
// Its file says which it is (an icon's is an SVG). A `--no-assets` leaf has no file. Where the fill is new it is taken for a
// picture. Where the walked side has the fill as well (an icon frame over a picture, as an avatar is), the two exports decide
// (`fileless`): it may be an icon when they show one of the things that make a frame one graphic on one side only (iconTurn),
// and nothing then says its layers went; with none of them it is the frame it was, with no layers left.
const hasImageFill = (n: IrNode): boolean => (n.fills ?? []).some((f) => f.type === "image");
const holdsText = (n: IrNode): boolean => n.type === "TEXT" || (n.children ?? []).some(holdsText);
// What the plugin's rule turns on (figma-plugin assets.ts `iconLike`, `fadedOut`), as far as an export records it: the
// name, the size, a text inside, and a 0% opacity on the walked side that the leaf's side does not have. (Figma's own
// `isAsset` is not recorded: a frame it newly takes for an asset, with nothing else changed, reads as emptied.)
const iconTurn = (leaf: IndexEntry, walked: IndexEntry): boolean => leaf.node.name !== walked.node.name || leaf.node.box?.w !== walked.node.box?.w || leaf.node.box?.h !== walked.node.box?.h
  || (walked.faded && !leaf.faded) || holdsText(walked.node);
// A `--no-assets` leaf with an image fill beside its walked frame with the same fill: "icon?" (cannot be told), "emptied", or null (not that case).
const fileless = (leaf: IndexEntry, walked: IndexEntry): "icon?" | "emptied" | null =>
  leaf.node.asset === undefined && leaf.node.assetSkipped !== undefined && !leaf.node.children?.length && walked.childIds.length > 0 && hasImageFill(leaf.node) && hasImageFill(walked.node) ? (iconTurn(leaf, walked) ? "icon?" : "emptied") : null;
const isPicture = (leaf: IndexEntry, walked: IndexEntry): boolean => hasImageFill(leaf.node) && !(typeof leaf.node.asset === "string" && /\.svg$/i.test(leaf.node.asset)) && fileless(leaf, walked) !== "icon?";
const isLeafGraphic = (leaf: IndexEntry, walked: IndexEntry): boolean => { const n = leaf.node; return !n.children?.length && (n.asset !== undefined || n.geometry !== undefined || n.assetSkipped !== undefined) && !isPicture(leaf, walked); };
const flattenedBeside = (leaf: IndexEntry, walked: IndexEntry): boolean => isLeafGraphic(leaf, walked) && walked.childIds.length > 0;
// A layout a designer set (auto layout, a grid), as against the bare record every frame has.
const ownLayout = (n: IrNode): boolean => !!n.layout && !(n.layout.mode === "absolute" && Object.keys(n.layout).every((k) => ABSOLUTE_ONLY.has(k)));
const flatFlip = (a: IndexEntry, b: IndexEntry): "now" | "before" | null => flattenedBeside(b, a) ? "now" : flattenedBeside(a, b) ? "before" : null;

function nodeFields(old: IndexEntry, neu: IndexEntry, raw = false): FieldDiff[] {
  let [before, after] = readCells(raw ? old.node : formatNoise(old.node, old.parent), raw ? neu.node : formatNoise(neu.node, neu.parent));
  const noAsset = assetUnknown(before, after), flip = flatFlip(old, neu) !== null;
  if (noAsset) [before, after] = [bareTransform(before), bareTransform(after)];
  const fields: FieldDiff[] = [];
  const noProps = before.propsUnreadable || after.propsUnreadable; // unknown on one side: no property is known to have changed
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (noProps && (key === "props" || key === "propTokens" || key === "propsUnreadable")) continue;
    if (noAsset && ASSET_KEYS.has(key)) continue;
    if (key === "layout" && flip) continue; // a graphic's own layout is drawn into its file: on one side only here, and no change
    if ((key === "x" || key === "y") && movedWithCanvas(old, neu, key)) continue;
    if (IGNORED.has(key) || same(bag(before)[key], bag(after)[key])) continue;
    fields.push(...fieldDiffs(key, bag(before)[key], bag(after)[key], CATEGORY_OF.get(key) || "other"));
  }
  // The layout of a frame that is one graphic on one side: both sides say it only when the leaf is from an older plugin, and
  // then a difference is a change. Said on one side only, a layout somebody set is named, with what cannot be told of it.
  if (flip) {
    const [lb, la] = [old.node.layout, neu.node.layout];
    if (lb && la) { if (!same(lb, la)) fields.push(...fieldDiffs("layout", lb, la, "layout")); }
    else if (ownLayout(old.node) || ownLayout(neu.node)) {
      const drawn = "not recorded: this side has the frame as one graphic, with its layout drawn into the file — whether the layout changed cannot be told from these two exports";
      fields.push({ field: "layout", category: "layout", before: lb ? brief(lb) : drawn, after: la ? brief(la) : drawn });
    }
  }
  // A fixed-size node's own size is a design decision; a hug/fill node's size only echoes other changes.
  const fixedW = !after.widthMode && !before.widthMode, fixedH = !after.heightMode && !before.heightMode;
  const b: Partial<Box> = before.box || {}, a: Partial<Box> = after.box || {};
  if ((fixedW && b.w !== a.w) || (fixedH && b.h !== a.h)) fields.push({ field: "size", category: "layout", before: `${b.w}×${b.h}`, after: `${a.w}×${a.h}` });
  return fields;
}

interface SwapCount { gone: number; came: number }
// Older export spelling, still read: the producer (run.ts) writes `truncated` as a count; an older
// export wrote `true`, and the message below still spells that case out.
interface LegacyManifest { truncated?: number | boolean }
const truncatedOf = (m: LegacyManifest | undefined): number | boolean | undefined => m && m.truncated;
function diffScreens(oldDoc: ScreenDoc, newDoc: ScreenDoc, opts: { redrawn?: Set<string> } = {}): ScreenDiff {
  const redrawn = opts.redrawn || new Set<string>();
  const A = index(oldDoc), B = index(newDoc);
  const added: DiffNodeRef[] = [], removed: DiffNodeRef[] = [], changed: ScreenDiff["changed"] = [], reordered: ScreenDiff["reordered"] = [];
  let positionOnly = 0, formatOnly = 0;
  // Instances whose main component was swapped: their sublayer ids are regenerated (see the header).
  const swapped = new Map<string, SwapCount>(); // instance id -> { gone, came }
  for (const [id, b] of B) { const a = A.get(id); if (a && !same(a.node.mainComponent, b.node.mainComponent)) swapped.set(id, { gone: 0, came: 0 }); }
  const underSwap = (idx: Map<string, IndexEntry>, e: IndexEntry): SwapCount | null => {
    for (let p: string | null | undefined = e.parentId; p !== null && p !== undefined; p = idx.get(p)?.parentId) { const sw = swapped.get(p); if (sw) return sw; }
    return null;
  };
  // A layer one side could not read is a stub there: what it holds is unknown, so neither its fields nor what is inside it
  // can be called changed, added or removed. Named in the warnings instead.
  const lostIn = (idx: Map<string, IndexEntry>, has: (n: IrNode) => boolean): Array<{ id: string; name: string }> => [...idx.values()].filter((e) => has(e.node)).map((e) => ({ id: String(e.node.id), name: e.node.name }));
  const stub = (n: IrNode): boolean => n.unreadable !== undefined;
  const stubsNew = lostIn(B, stub), stubsOld = lostIn(A, stub), noPropsAny = [...new Map([...lostIn(A, (n) => !!n.propsUnreadable), ...lostIn(B, (n) => !!n.propsUnreadable)].map((l) => [l.id, l])).values()];
  const cellsAny = [...new Map([...lostIn(A, cellLost), ...lostIn(B, cellLost)].map((l) => [l.id, l])).values()];
  const noAssets = [...B].flatMap(([id, b]) => { const a = A.get(id); return a && assetUnknown(a.node, b.node) && (hasGraphic(a.node) || hasGraphic(b.node)) ? [{ id, name: b.node.name }] : []; });
  // Layers of a frame that is one graphic on one side (flatFlip): counted on that frame, never listed as added or removed.
  // But for a TEXT: the plugin draws a frame into one file only when it holds no text at all (figma-plugin assets.ts
  // `iconLike`), so a text on the walked side is in no file on the other, and is added or removed there as surely as elsewhere.
  const flat = new Map<string, { now: boolean; layers: number }>();
  for (const [id, b] of B) { const a = A.get(id), f = a ? flatFlip(a, b) : null; if (f) flat.set(id, { now: f === "now", layers: 0 }); }
  // Frames read as emptied (or as newly filled) with no file to say so: their layers are listed, and a warning says on what that rests.
  const emptied = [...B].flatMap(([id, b]) => { const a = A.get(id); return a && (fileless(b, a) === "emptied" || fileless(a, b) === "emptied") ? [{ id, name: b.node.name }] : []; });
  const underFlat = (idx: Map<string, IndexEntry>, e: IndexEntry): { layers: number } | null => {
    for (let p: string | null | undefined = e.parentId; p !== null && p !== undefined; p = idx.get(p)?.parentId) { const f = flat.get(p); if (f) return f; }
    return null;
  };
  const stubIds = new Set([...stubsNew, ...stubsOld].map((l) => l.id));
  const underStub = (idx: Map<string, IndexEntry>, e: IndexEntry): boolean => {
    for (let p: string | null | undefined = e.parentId; p !== null && p !== undefined; p = idx.get(p)?.parentId) if (stubIds.has(p)) return true;
    return false;
  };
  // Top-most only: a node whose parent is ALSO new/gone is covered by that parent's entry.
  for (const [id, e] of B) if (!A.has(id) && !underStub(B, e)) { const sw = underSwap(B, e), fl = sw ? null : underFlat(B, e); if (sw) sw.came++; else if (fl) { if (e.node.type === "TEXT") added.push(describe(e)); else fl.layers++; } else if (e.parentId === null || A.has(e.parentId)) added.push(describe(e)); }
  for (const [id, e] of A) if (!B.has(id) && !underStub(A, e)) { const sw = underSwap(A, e), fl = sw ? null : underFlat(A, e); if (sw) sw.gone++; else if (fl) { if (e.node.type === "TEXT") removed.push(describe(e)); else fl.layers++; } else if (e.parentId === null || B.has(e.parentId)) removed.push(describe(e)); }
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || stubIds.has(id)) continue;
    const fields = nodeFields(a, b);
    if (a.parentId !== b.parentId) fields.push({ field: "parent", category: "layout", before: a.path, after: b.path });
    if (typeof b.node.asset === "string" && b.node.asset === a.node.asset && redrawn.has(b.node.asset)) fields.push({ field: "asset bytes", category: "asset", before: "the previous render", after: `re-drawn — ${b.node.asset} has different contents under the same node id` });
    if (typeof b.node.fallback === "string" && b.node.fallback === a.node.fallback && redrawn.has(b.node.fallback)) fields.push({ field: "fallback bytes", category: "asset", before: "the previous render", after: `re-drawn — ${b.node.fallback} has different contents under the same node id` });
    const fl = flat.get(id);
    if (fl?.layers) {
      // With a file, or with no image fill, the leaf is one graphic. A `--no-assets` leaf with an image fill may be a picture too.
      const noFile = (fl.now ? fileless(b, a) : fileless(a, b)) === "icon?";
      const inTree = `${fl.layers} layer(s) listed in the tree`, oneFile = noFile
        ? "one leaf with an image fill and no file (--no-assets): an icon drawn as one graphic, its layers in it, or a picture, which a frame is only once it holds no layers"
        : "one graphic: its layers are drawn into its file, and the tree lists none";
      fields.push({ field: "layers", category: "asset", before: fl.now ? inTree : oneFile,
        after: (fl.now ? oneFile : inTree) + ` — none of them is listed as ${fl.now ? "removed" : "added"}. Whether one was really ${fl.now ? "deleted" : "added"} cannot be told from these two exports` +
          (noFile ? ": pull both sides without `--no-assets` and compare again (an SVG of the frame has its layers drawn in; a PNG means it holds none)" : "") });
    }
    // What holds a pulled root changed: it was taken out of a layer, put into one, or the layers above it went to 0% (or back).
    if (a.held && b.held && a.held.kind !== "unknown" && b.held.kind !== "unknown") {
      const onCanvas = a.held.kind === "canvas" && b.held.kind === "canvas";
      if (!onCanvas && a.held.in?.id !== b.held.in?.id) fields.push({ field: "parent", category: "layout", before: holderName(a.held), after: holderName(b.held) });
      // The same holder, which now places the layer by auto layout (or no longer does), or places it elsewhere in its order.
      const sameHolder = !onCanvas && a.held.in?.id === b.held.in?.id;
      if (sameHolder && a.held.kind !== b.held.kind) fields.push({ field: "parent.auto", category: "layout", before: brief(a.held.kind === "auto"), after: brief(b.held.kind === "auto") + ` — ${holderName(b.held)} ${b.held.kind === "auto" ? "places the layer by auto layout now: its x/y follow from its neighbours" : "no longer places the layer by auto layout: its x/y are set by hand"}` });
      if (sameHolder && a.held.kind === "auto" && b.held.kind === "auto" && a.held.index !== undefined && b.held.index !== undefined && a.held.index !== b.held.index) fields.push({ field: "parent.index", category: "layout", before: brief(a.held.index),
        after: brief(b.held.index) + ` — its place among the layers ${holderName(b.held)} lays out changed (0 is the first): it was reordered there, or a layer before it was added or removed` });
      if (a.held.faded !== b.held.faded) fields.push({ field: "parent.faded", category: "visibility", before: brief(a.held.faded), after: brief(b.held.faded) + (b.held.faded ? " — a layer above it is at 0% opacity now, so nothing in it shows" : " — no layer above it is at 0% opacity any more") });
    }
    const sw = swapped.get(id);
    if (sw && (sw.gone || sw.came)) fields.push({ field: "sublayers", category: "component", before: `${sw.gone} from the old main component`, after: `${sw.came} from the new one (regenerated by the swap — not listed)` });
    if (fields.length) changed.push({ ...describe(b), categories: [...new Set(fields.map((f) => f.category))], fields });
    // Only the old plugin's format noise differed, and it sits on ONE side (a re-pull with a newer plugin):
    // neither a change nor a move. Two exports from one plugin (noise on both or neither) never count here.
    else if ((hasNoise(a) !== hasNoise(b) && nodeFields(a, b, true).length) || (a.held?.kind === "unknown") !== (b.held?.kind === "unknown")) formatOnly++;
    else if (!same(a.node.box, b.node.box)) positionOnly++;
    const keptBefore = a.childIds.filter((c) => b.childIds.includes(c)), keptAfter = b.childIds.filter((c) => a.childIds.includes(c));
    if (!same(keptBefore, keptAfter)) reordered.push({ ...describe(b), before: keptBefore.map((c) => nameOf(A, c)), after: keptAfter.map((c) => nameOf(B, c)) });
  }
  // Facts that live beside the tree, not in it: prototype flows, the modes the frame resolves in,
  // dev resources. A new flow changes what has to be built as surely as a new layer does.
  const document: FieldDiff[] = [];
  const warnings: string[] = [];
  // A page walk's layer file against a pull of the same layer on its own: two envelopes (`name`/`id` there, `screen`/
  // `nodeId` here, and a walk files its page's facts in the index), so only what both say is compared.
  const mixed = "tree" in oldDoc !== "tree" in newDoc;
  // `pageSettings` on one side only, the other being from before a screen's export recorded it (it has no record of what
  // holds its layers either: both came with one plugin): absence says nothing there, so it is no change, and said.
  const predates = (doc: ScreenDoc): boolean => !("tree" in doc) && bag(doc).pageSettings === undefined && screenRoots(doc).every((r) => r.parent === undefined);
  for (const key of new Set([...Object.keys(oldDoc), ...Object.keys(newDoc)])) {
    if (ROOT_IGNORED.has(key)) continue;
    if (mixed && (bag(oldDoc)[key] === undefined || bag(newDoc)[key] === undefined)) {
      // …but for the page's backgrounds, which the pull's file says and the walk's does not: not compared, and said.
      const walkIsOld = "tree" in oldDoc, said = bag(walkIsOld ? newDoc : oldDoc).pageSettings;
      if (key === "pageSettings" && said !== undefined) warnings.push(`the ${walkIsOld ? "OLD" : "NEW"} export is a page walk's file of the layer, which does not carry its page's canvas and prototype backgrounds (a walk records them in its export's \`pages/index.json\`), ` +
        `so the other's — ${brief(said)} — are not compared here: whether they changed cannot be told from these two files. Compare them with \`pageSettings\` in that index.`);
      continue;
    }
    if (key === "pageSettings" && (predates(oldDoc) || predates(newDoc)) && !same(bag(oldDoc)[key], bag(newDoc)[key])) {
      warnings.push(`the ${predates(oldDoc) ? "OLD" : "NEW"} export does not record its page's canvas and prototype backgrounds (an export made before a screen's own file carried \`pageSettings\`), so the other's — ${brief(bag(oldDoc)[key] ?? bag(newDoc)[key])} — are not listed as a change: whether they changed cannot be told from these two exports.`);
      continue;
    }
    document.push(...fieldDiffs(key, bag(oldDoc)[key], bag(newDoc)[key], "document"));
  }
  const trunc = truncatedOf(manifestOf(newDoc));
  if (trunc) warnings.push(`the NEW export is truncated (${trunc === true ? "some" : trunc} subtree(s) past the depth limit) — anything under "Removed" may simply not have been exported. Re-pull a narrower scope before acting on removals.`);
  if (stubsNew.length) warnings.push(`the NEW export is PARTIAL: Figma could not read ${stubsNew.length} layer(s) — ${namedLayers(stubsNew)}. What changed in them, or inside them, is unknown and not listed. Fix them in Figma and pull again before acting on this diff.`);
  if (stubsOld.length) warnings.push(`the OLD export could not read ${stubsOld.length} layer(s) — ${namedLayers(stubsOld)}. What changed in them, or inside them, since then is unknown and not listed.`);
  if (cellsAny.length) warnings.push(`some cells of ${cellsAny.length} table(s) could not be read on one side or both, so a change in them is not listed: ${namedLayers(cellsAny)}.`);
  if (noPropsAny.length) warnings.push(`the component properties of ${noPropsAny.length} instance(s) could not be read on one side or both, so a change of theirs is not listed: ${namedLayers(noPropsAny)}.`);
  // A pulled layer that moved. Both exports say what holds it (rootHeld): on the canvas or placed by an auto layout it is no
  // change, and in a layer that was not pulled its x/y are listed above as one. An export from before that was written does
  // not say: there a frame whose x/y is its page position is taken to be on the canvas, and any other is named here, since
  // it may sit inside a frame that was not pulled, where a move counts.
  const settled = (e: IndexEntry): boolean => e.held?.kind === "unknown" ? e.node.x === e.node.box?.x && e.node.y === e.node.box?.y : e.held !== null && e.held.kind !== "placed";
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || !a.held || !b.held || stubIds.has(id) || a.node.absolute || b.node.absolute || (a.node.x === b.node.x && a.node.y === b.node.y)) continue;
    const blind = [a.held.kind === "unknown" ? "OLD" : "", b.held.kind === "unknown" ? "NEW" : ""].filter(Boolean);
    if (!blind.length || (settled(a) && settled(b))) continue;
    warnings.push(`the pulled layer ${namedLayers([{ id, name: b.node.name }])} itself moved: x/y ${a.node.x}, ${a.node.y} → ${b.node.x}, ${b.node.y}. That is a change only if it sits inside another frame; on the canvas or in a section it is not. ` +
      `Which it is cannot be told here: ${blind.length === 2 ? "neither export says" : `the ${blind[0]} export does not say`} what holds the layer (an export made before that was recorded). Pulls made from now on record it.`);
  }
  if (emptied.length) warnings.push(`the layers of ${emptied.length} frame(s) with an image fill are listed as removed (or added) though one side, pulled with --no-assets, has no file of the frame to say so: ${namedLayers(emptied)}. ` +
    "Nothing in the two exports says the frame became one graphic (it shows on both sides, with the same name and size, and held no text), so it is read as a frame that holds no layers there. To confirm, pull without --no-assets: a PNG of the frame means it holds none, an SVG has them drawn in.");
  if (noAssets.length) warnings.push(`one side was pulled with --no-assets, so ${noAssets.length} graphic(s) have a file on the other side only and a redrawn one is not listed: ${namedLayers(noAssets)}. Pull without --no-assets to compare them.`);
  if (formatOnly) warnings.push(`${formatOnly} node(s) differ only by the exporter's format (an export from an older plugin: grid-child fields off a grid, layout on text/shapes/leaves or asset leaves, or no record of what holds the pulled layer) — not listed. The export's content hash changed, so verification reopens once: re-run verify-screen --expect and --compare.`);
  return { kind: "screen", summary: { added: added.length, removed: removed.length, changed: changed.length + (document.length ? 1 : 0), reordered: reordered.length, positionOnly, formatOnly }, warnings, added, removed, reordered, changed, document };
}


export { same, brief, fieldDiffs, diffScreens };

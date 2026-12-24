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
const IGNORED = new Set(["children", "box", "renderBox", "id", "css", "measurements", "pluginData", "sharedData"]);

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
// pulled on its own, laid over its parent: its x/y is its place there, not on the canvas.
interface IndexEntry { node: IrNode; parent: IrNode | null; parentId: string | null; path: string; childIds: string[]; canvas: IrNode | null }
function index(doc: ScreenDoc): Map<string, IndexEntry> {
  const out = new Map<string, IndexEntry>();
  const walk = (node: IrNode, parent: IrNode | null, trail: string[], canvas: IrNode | null): void => {
    if (!node || typeof node !== "object" || node.id === undefined) return;
    const here = [...trail, node.name || node.type || node.id];
    const kids = Array.isArray(node.children) ? node.children : [];
    out.set(String(node.id), { node, parent, parentId: parent ? String(parent.id) : null, path: here.join(" > "), childIds: kids.map((k) => String(k && k.id)), canvas });
    for (const k of kids) walk(k, node, here, node.type === "GROUP" ? canvas : null);
  };
  for (const r of screenRoots(doc)) walk(r, null, [], r.absolute ? null : r);
  return out;
}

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

function nodeFields(old: IndexEntry, neu: IndexEntry, raw = false): FieldDiff[] {
  let [before, after] = readCells(raw ? old.node : formatNoise(old.node, old.parent), raw ? neu.node : formatNoise(neu.node, neu.parent));
  const noAsset = assetUnknown(before, after);
  if (noAsset) [before, after] = [bareTransform(before), bareTransform(after)];
  const fields: FieldDiff[] = [];
  const noProps = before.propsUnreadable || after.propsUnreadable; // unknown on one side: no property is known to have changed
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (noProps && (key === "props" || key === "propTokens" || key === "propsUnreadable")) continue;
    if (noAsset && ASSET_KEYS.has(key)) continue;
    if ((key === "x" || key === "y") && movedWithCanvas(old, neu, key)) continue;
    if (IGNORED.has(key) || same(bag(before)[key], bag(after)[key])) continue;
    fields.push(...fieldDiffs(key, bag(before)[key], bag(after)[key], CATEGORY_OF.get(key) || "other"));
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
  const stubIds = new Set([...stubsNew, ...stubsOld].map((l) => l.id));
  const underStub = (idx: Map<string, IndexEntry>, e: IndexEntry): boolean => {
    for (let p: string | null | undefined = e.parentId; p !== null && p !== undefined; p = idx.get(p)?.parentId) if (stubIds.has(p)) return true;
    return false;
  };
  // Top-most only: a node whose parent is ALSO new/gone is covered by that parent's entry.
  for (const [id, e] of B) if (!A.has(id) && !underStub(B, e)) { const sw = underSwap(B, e); if (sw) sw.came++; else if (e.parentId === null || A.has(e.parentId)) added.push(describe(e)); }
  for (const [id, e] of A) if (!B.has(id) && !underStub(A, e)) { const sw = underSwap(A, e); if (sw) sw.gone++; else if (e.parentId === null || B.has(e.parentId)) removed.push(describe(e)); }
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || stubIds.has(id)) continue;
    const fields = nodeFields(a, b);
    if (a.parentId !== b.parentId) fields.push({ field: "parent", category: "layout", before: a.path, after: b.path });
    if (typeof b.node.asset === "string" && b.node.asset === a.node.asset && redrawn.has(b.node.asset)) fields.push({ field: "asset bytes", category: "asset", before: "the previous render", after: `re-drawn — ${b.node.asset} has different contents under the same node id` });
    if (typeof b.node.fallback === "string" && b.node.fallback === a.node.fallback && redrawn.has(b.node.fallback)) fields.push({ field: "fallback bytes", category: "asset", before: "the previous render", after: `re-drawn — ${b.node.fallback} has different contents under the same node id` });
    const sw = swapped.get(id);
    if (sw && (sw.gone || sw.came)) fields.push({ field: "sublayers", category: "component", before: `${sw.gone} from the old main component`, after: `${sw.came} from the new one (regenerated by the swap — not listed)` });
    if (fields.length) changed.push({ ...describe(b), categories: [...new Set(fields.map((f) => f.category))], fields });
    // Only the old plugin's format noise differed, and it sits on ONE side (a re-pull with a newer plugin):
    // neither a change nor a move. Two exports from one plugin (noise on both or neither) never count here.
    else if (hasNoise(a) !== hasNoise(b) && nodeFields(a, b, true).length) formatOnly++;
    else if (!same(a.node.box, b.node.box)) positionOnly++;
    const keptBefore = a.childIds.filter((c) => b.childIds.includes(c)), keptAfter = b.childIds.filter((c) => a.childIds.includes(c));
    if (!same(keptBefore, keptAfter)) reordered.push({ ...describe(b), before: keptBefore.map((c) => nameOf(A, c)), after: keptAfter.map((c) => nameOf(B, c)) });
  }
  // Facts that live beside the tree, not in it: prototype flows, the modes the frame resolves in,
  // dev resources. A new flow changes what has to be built as surely as a new layer does.
  const document: FieldDiff[] = [];
  for (const key of new Set([...Object.keys(oldDoc), ...Object.keys(newDoc)])) {
    if (!ROOT_IGNORED.has(key)) document.push(...fieldDiffs(key, bag(oldDoc)[key], bag(newDoc)[key], "document"));
  }
  const warnings: string[] = [];
  const trunc = truncatedOf(manifestOf(newDoc));
  if (trunc) warnings.push(`the NEW export is truncated (${trunc === true ? "some" : trunc} subtree(s) past the depth limit) — anything under "Removed" may simply not have been exported. Re-pull a narrower scope before acting on removals.`);
  if (stubsNew.length) warnings.push(`the NEW export is PARTIAL: Figma could not read ${stubsNew.length} layer(s) — ${namedLayers(stubsNew)}. What changed in them, or inside them, is unknown and not listed. Fix them in Figma and pull again before acting on this diff.`);
  if (stubsOld.length) warnings.push(`the OLD export could not read ${stubsOld.length} layer(s) — ${namedLayers(stubsOld)}. What changed in them, or inside them, since then is unknown and not listed.`);
  if (cellsAny.length) warnings.push(`some cells of ${cellsAny.length} table(s) could not be read on one side or both, so a change in them is not listed: ${namedLayers(cellsAny)}.`);
  if (noPropsAny.length) warnings.push(`the component properties of ${noPropsAny.length} instance(s) could not be read on one side or both, so a change of theirs is not listed: ${namedLayers(noPropsAny)}.`);
  // The export does not say what holds the pulled layer. A page walk's frame is on the canvas, and so is one whose x/y is its
  // page position; any other may sit inside a frame that was not pulled, where a move counts.
  const onPage = (doc: ScreenDoc, n: IrNode): boolean => "tree" in doc || (n.x === n.box?.x && n.y === n.box?.y);
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || stubIds.has(id) || a.canvas !== a.node || b.canvas !== b.node || (a.node.x === b.node.x && a.node.y === b.node.y) || (onPage(oldDoc, a.node) && onPage(newDoc, b.node))) continue;
    warnings.push(`the pulled layer ${namedLayers([{ id, name: b.node.name }])} itself moved: x/y ${a.node.x}, ${a.node.y} → ${b.node.x}, ${b.node.y}. That is a change only if it sits inside another frame; on the canvas or in a section it is not.`);
  }
  if (noAssets.length) warnings.push(`one side was pulled with --no-assets, so ${noAssets.length} graphic(s) have a file on the other side only and a redrawn one is not listed: ${namedLayers(noAssets)}. Pull without --no-assets to compare them.`);
  if (formatOnly) warnings.push(`${formatOnly} node(s) differ only by the exporter's format (an export from an older plugin: grid-child fields off a grid, layout on text/shapes/leaves or asset leaves) — not listed. The export's content hash changed, so verification reopens once: re-run verify-screen --expect and --compare.`);
  return { kind: "screen", summary: { added: added.length, removed: removed.length, changed: changed.length + (document.length ? 1 : 0), reordered: reordered.length, positionOnly, formatOnly }, warnings, added, removed, reordered, changed, document };
}


export { same, brief, fieldDiffs, diffScreens };

// The recursive node serializer: one SceneNode -> compact JSON. Orchestrates the typed helper
// modules. Reads are defensive (`"x" in node` guards) because it runs over the whole SceneNode
// union; per-property values are typed inside the helpers it calls.
import type {
  IrNode, Box, SizeLimits, TableCell, ComponentPropValues, TokenMap,
  Annotation as IrAnnotation, ExportSetting as IrExportSetting, Overlay as IrOverlay,
  TransformModifier as IrTransformModifier,
} from "../../bridge/src/doc-types.ts";
import { round, lower, propNames, rgbaToHex, nonEmpty, putNonEmpty, xy, numProp, isList, errMsg, readOr } from "./util";
import { run } from "./run";
import { layout, GRID_SELF, simplifyGrids } from "./layout";
import { simplifyFills } from "./paint";
import { nodePaints, nodeCorners, nodeOpacity, nodeBlendMode } from "./node-visuals";
import { serializeText } from "./text";
import { boundTokens, nodeStyles, variableModes, resolveBoundMap } from "./variables";
import { simplifyReactions } from "./prototype";
import { collectAsset, collectFallback, type AssetPolicy } from "./assets";
import { fallbackRisks } from "../../bridge/src/fallback-risk.ts";
import { leftoverPaint, type TextPaint } from "./text-paint";
import { descendantRisky, mixedTextPaints } from "./fallback-scan";
import { instanceComponentRef, componentPropRefs, instanceOverrides } from "./instance-refs";
import { collectMotion } from "./motion";
import { transformOriginOf, transform3dOf, scene3dOf } from "./transform3d";
import { checkCancelled } from "./progress";

const MAX_DEPTH = 60;

// InstanceNode.scaleFactor: a number other than 1, or undefined (the read is guarded: an older Figma lacks it).
function readScaleFactor(node: InstanceNode): number | undefined {
  try {
    const sf: unknown = node.scaleFactor;
    if (typeof sf !== "number" || !isFinite(sf) || sf <= 0) return undefined;
    // Figma's own number, unrounded: every value under the instance is already multiplied by exactly this, so a builder
    // scaling the base component needs it exact (rounding turned 1.00002 into 1 and dropped 1.004 or less).
    return sf !== 1 ? sf : undefined;
  } catch (e) {
    return undefined;
  }
}

// The blend modes of a node's visible SOLID strokes, lowercased: the IR keeps a solid stroke as a bare hex
// (paint.ts simplifyStrokes), so fallbackRisks gets its blend from here. NORMAL (and no blend) is left out.
// A text with per-range fills: are any of its range paints a risk (fallback-scan.ts mixedTextPaints)?
function textRangesRisky(node: SceneNode, left: TextPaint | null): boolean {
  const paints = mixedTextPaints(node, left ? left.fills : "fills" in node ? node.fills : undefined);
  return paints.length > 0 && fallbackRisks({ type: node.type, fills: paints }).length > 0;
}

function solidStrokeBlends(node: SceneNode): string[] {
  if (!("strokes" in node) || !isList(node.strokes)) return [];
  const out: string[] = [];
  for (const s of node.strokes) {
    if (s && s.type === "SOLID" && s.visible !== false && s.blendMode && s.blendMode !== "NORMAL") out.push(s.blendMode.toLowerCase());
  }
  return out;
}

// Hoisted: this was a fresh array allocated on EVERY node, the vast majority of which have no size limits.
const SIZE_LIMIT_KEYS: Array<keyof SizeLimits> = ["minWidth", "maxWidth", "minHeight", "maxHeight"];

// Own-scope plugin data (getPluginData) written by THIS plugin — round-trip metadata (e.g. a future
// Code-Connect mapping our write plane stamps). Shared namespaces can't be enumerated by the API, so
// only own-scope keys are read. Opt-in via the run's pluginData read.
// getPluginData(Keys) is declared on PluginDataMixin, which every BaseNode extends (verified: plugin-api.d.ts
// PluginDataMixin ~6380, BaseNodeMixin extends it ~6220) — real methods, not a beta surface, so no cast.
function pluginData(node: BaseNode): Record<string, string> | undefined {
  let keys: string[] = [];
  try { keys = node.getPluginDataKeys(); } catch (e) { return undefined; }
  if (!keys || !keys.length) return undefined;
  const out: Record<string, string> = {};
  for (const k of keys) {
    try { const v = node.getPluginData(k); if (v) out[k] = v; } catch (e) {}
  }
  return nonEmpty(out);
}

// Cross-plugin SHARED plugin data (getSharedPluginData) — distinct from getPluginData, which only
// reads OUR own plugin's storage. The "tokens" namespace is where Tokens Studio persists the semantic
// token applied per-node (property -> token name); on files that predate/forgo native Figma Variables
// this is the ONLY place the token layer lives. Values are small uncompressed strings, so this is a
// cheap sync read. (The document-level compressed+chunked `values`/`themes` blob needs an lz-string
// decode and is deferred.) Opt-in via the run's sharedData read. Namespaces must be known ahead of time — the
// API can't enumerate them — so we probe the well-known ones.
const SHARED_NAMESPACES = ["tokens"];
function sharedData(node: BaseNode): Record<string, Record<string, string>> | undefined {
  const out: Record<string, Record<string, string>> = {};
  for (const ns of SHARED_NAMESPACES) {
    let keys: string[] = [];
    try { keys = node.getSharedPluginDataKeys(ns) || []; } catch (e) { continue; }
    const bucket: Record<string, string> = {};
    for (const k of keys) {
      try { const v = node.getSharedPluginData(ns, k); if (v) bucket[k] = v; } catch (e) {}
    }
    putNonEmpty(out, ns, bucket);
  }
  return nonEmpty(out);
}

// Figma's OWN computed CSS for the node — the oracle the paid get_design_context leans on. One async
// call per node, so opt-in via the run's css read. Ground truth for a codegen self-correction loop.
// getCSSAsync is declared directly on BaseNodeMixin (plugin-api.d.ts ~6367), i.e. every SceneNode has
// it — the original `typeof n.getCSSAsync === "function"` guard predates that and is now unreachable
// (kept as a try/catch instead, in case a given node type still rejects at runtime).
async function nodeCss(node: SceneNode): Promise<Record<string, string> | undefined> {
  try {
    const css = await node.getCSSAsync();
    return css && Object.keys(css).length ? css : undefined;
  } catch (e) {
    return undefined;
  }
}

// An asset/geometry/skipped node is a LEAF that ships as one picture, so its own `layout` (inferred
// padding, or a real auto-layout icon frame's padding/gap) describes an inset the file already
// contains — verify compared it and audit flagged it as off-grid spacing. Its role in its PARENT
// (widthMode/heightMode/alignSelf/grow/absolute/x/y/box) stays: the builder still places the leaf.
function leaf(out: IrNode): IrNode {
  delete out.layout;
  return out;
}

// exportAsync draws the node in its on-screen orientation (an `angle-left` VECTOR at rotation 90 +
// flipped exports an 18×10 down chevron whose box already matches), so a bare rotation/flipped/skew
// on an `asset` leaf invites a consumer to apply it a SECOND time. They move under sourceTransform:
// what Figma already baked in, kept for provenance. The 3D pose too (measured live): the SVG of a node
// with transform3d is sized to the posed bounds and wraps the flat artwork in a foreignObject carrying
// the CSS 3D transform, so transform3d and its pivot transformOrigin move as well. Not for `geometry`
// leaves — fillGeometry is in the node's local space, so their bare transform still applies.
function bakeTransform(out: IrNode): void {
  const st: NonNullable<IrNode["sourceTransform"]> = {};
  if (out.rotation !== undefined) { st.rotation = out.rotation; delete out.rotation; }
  if (out.flipped) { st.flipped = true; delete out.flipped; }
  if (out.skew !== undefined) { st.skew = out.skew; delete out.skew; }
  delete out.ownSize; // the file is drawn turned, at `box`'s size
  if (out.transform3d) { st.transform3d = out.transform3d; delete out.transform3d; }
  if (out.transformOrigin) { st.transformOrigin = out.transformOrigin; delete out.transformOrigin; }
  putNonEmpty(out, "sourceTransform", st);
}

// TEXT_PATH's curve + start point (TextPathNode.vectorPaths / textPathStartData). Empty `data` strings
// are dropped; no path data at all -> undefined (nothing to draw along). The text-path `position` (0..1)
// and a modifier's `offset` are both NOT rounded: as fractions, 2 decimals would move the text or
// compound across every repeat.
function textPathOf(node: TextPathNode): IrNode["textPath"] {
  let paths: string[] = [];
  try {
    const vp = node.vectorPaths;
    if (isList(vp)) paths = vp.map((p) => p && p.data).filter((d): d is string => typeof d === "string" && !!d);
  } catch (e) { return undefined; }
  if (!paths.length) return undefined;
  const tp: NonNullable<IrNode["textPath"]> = { paths };
  const s = node.textPathStartData;
  if (s && typeof s.segment === "number" && typeof s.position === "number") tp.start = { segment: s.segment, position: s.position };
  return tp;
}

// TRANSFORM_GROUP's modifiers, lowercased. REPEAT is the only kind the typings declare; anything else is
// skipped rather than guessed at.
function modifiersOf(node: TransformGroupNode): IrTransformModifier[] | undefined {
  const raw = node.transformModifiers;
  if (!isList(raw) || !raw.length) return undefined;
  const out: IrTransformModifier[] = [];
  for (const m of raw) {
    if (!m || m.type !== "REPEAT" || typeof m.count !== "number" || typeof m.offset !== "number") continue;
    const o: IrTransformModifier = { type: "repeat", repeat: lower(m.repeatType), count: m.count, unit: lower(m.unitType), offset: m.offset };
    if (m.repeatType === "LINEAR" && m.axis) o.axis = lower(m.axis);
    out.push(o);
  }
  return out.length ? out : undefined;
}

/** "<name> (<id>)", however little of the node can be read: how a warning names it. */
function nodeRef(node: SceneNode): string {
  return readOr(() => node.name, "(unnamed)") + " (" + readOr(() => node.id, "unknown id") + ")";
}

// The warning kinds of a read that left a mark in the tree. Exported: a catalog's reply has no manifest, so collect.ts
// says these lines in its hygiene.
const STUB_KIND = "layers Figma could not read, so only a stub is in the tree (marked `unreadable`, without the layer's look or anything inside it)";
const PROPS_KIND = "component properties Figma could not read, so the instance has no `props` (marked `propsUnreadable`); fix its component set in Figma and pull again";
const CELL_KIND = "table cells Figma could not read, so only stubs are in `tableCells` (marked `unreadable`)";
export const MARKED_KINDS: readonly string[] = [STUB_KIND, PROPS_KIND, CELL_KIND];

// What a node that could not be read leaves in the tree: what it is and why it is empty (`unreadable`), nothing else.
// The fields read before the failure are dropped: a frame with a layout and no fills would read as a frame without fills.
function stubOf(node: SceneNode, e: unknown): IrNode {
  const r = run();
  const why = errMsg(e) || "unknown error";
  r.stats.unreadable++;
  r.warnKind(STUB_KIND, nodeRef(node) + ": " + why);
  const out: IrNode = { type: readOr<IrNode["type"]>(() => node.type, "FRAME"), name: readOr(() => node.name, "(unreadable)"), id: node.id, unreadable: why };
  if (readOr(() => "visible" in node && node.visible === false, false)) out.hidden = true;
  return out;
}

// A side read of a node (what drives it, what it overrides) that Figma may refuse for a broken component set while the
// node itself reads fine: left out with a warning, never the reason to lose the node.
function sideRead<T>(node: SceneNode, what: string, read: () => T | undefined): T | undefined {
  try {
    return read();
  } catch (e) {
    run().warnKind(what + " could not be read and is left out", nodeRef(node) + ": " + errMsg(e));
    return undefined;
  }
}

// InstanceNode.componentProperties THROWS for an instance of a component set with errors ("Component set for node has
// existing errors": two variants with the same values, say). The instance is still a real layer with real children, so
// it exports without `props`, marked: a reader must not take the absence for "every property at its default".
function componentPropertiesOf(node: InstanceNode, out: IrNode): InstanceNode["componentProperties"] | null {
  try {
    return node.componentProperties;
  } catch (e) {
    out.propsUnreadable = true;
    run().warnKind(PROPS_KIND, nodeRef(node) + ": " + errMsg(e));
    return null;
  }
}

/**
 * One node and everything under it. A node Figma will not read costs itself, not the pull: a marked stub stands in its
 * place (stubOf), its siblings and ancestors carry on, and the manifest counts and names it. A cancel is never such a
 * failure: the flag that made checkCancelled throw is still set on the run, so asking again here throws it on.
 */
export async function serialize(node: SceneNode, depth: number, parentControlsLayout?: boolean, underHidden?: boolean, inGrid?: boolean,
  assets: AssetPolicy = "run"): Promise<IrNode | null> {
  try {
    return await serializeNode(node, depth, parentControlsLayout, underHidden, inGrid, assets);
  } catch (e) {
    checkCancelled();
    return stubOf(node, e);
  }
}

// `underHidden`: some ANCESTOR is `visible:false`. A root's own ancestor chain is computed once by its
// collector (collect.ts hiddenAncestor); below that it is threaded down here, never re-walked.
// `inGrid`: the parent is a GRID auto-layout frame. A root never gets it — its parent is not exported.
// `assets`: the walk's asset policy (assets.ts AssetPolicy), the same for every node of one walk.
async function serializeNode(node: SceneNode, depth: number, parentControlsLayout: boolean | undefined, underHidden: boolean | undefined,
  inGrid: boolean | undefined, assets: AssetPolicy): Promise<IrNode | null> {
  // The per-node abort point (b2): a cancel or an abandonment stops the walk within one node, not at
  // the next asset/frame/page — a cold first read of a dense screen can otherwise walk for a minute for
  // a caller that has already gone. Safe to throw here: children are serialized one at a time (never
  // inside a Promise.all), every partial `out` above this frame is dropped as the throw unwinds (serialize()
  // rethrows it at each level, never keeping a stub for it), every
  // collector's error path refuses to emit a doc, and the document toggle a walk sets
  // (skipInvisibleInstanceChildren) is restored by its own `finally` block.
  checkCancelled();
  const r = run();
  const stats = r.stats;
  if (depth > MAX_DEPTH) {
    stats.truncated++;
    if (stats.truncated === 1) r.warn("depth limit " + MAX_DEPTH + " reached — deep subtrees truncated (first: " + node.name + ")");
    return null;
  }
  stats.nodes++;
  // Hidden nodes are KEPT (flagged) — hidden variant states (error toasts, tooltips, empty states)
  // are part of the design and must be implementable; codegen decides render vs display:none.
  const out: IrNode = { type: node.type, name: node.name, id: node.id };
  if ("visible" in node && node.visible === false) out.hidden = true;
  const hidden = !!out.hidden || !!underHidden;
  if (hidden) stats.hiddenNodes++;

  const componentProperties = node.type === "INSTANCE" ? componentPropertiesOf(node, out) : null;
  if (componentProperties) {
    const props: ComponentPropValues = {};
    const propTokens: TokenMap = {}; // a BOOLEAN/TEXT prop whose value is driven by a variable (token link)
    const propEntries = Object.entries(componentProperties);
    // One await for the whole prop set rather than one per property — the bindings are independent.
    const bound = await Promise.all(propEntries.map(([, cp]) => resolveBoundMap(cp.boundVariables)));
    const names = propNames(propEntries.map(([k]) => k));
    propEntries.forEach(([k, cp], i) => {
      const name = names.get(k) || k;
      props[name] = cp.value;
      const bv = bound[i];
      if (bv && bv.value) propTokens[name] = bv.value;
    });
    putNonEmpty(out, "props", props);
    putNonEmpty(out, "propTokens", propTokens);
  }
  if (node.type === "COMPONENT" || node.type === "COMPONENT_SET") out.component = node.name;
  // The scale tool (K) on an instance: Figma then reports every value in its subtree already multiplied, and only this
  // says the instance is its component drawn ×n (a resize alone keeps 1). Values are left as reported.
  if (node.type === "INSTANCE") {
    const sf = readScaleFactor(node);
    if (sf !== undefined) out.scaleFactor = sf;
  }

  const lay = layout(node);
  if (lay) out.layout = lay;

  // Child-in-parent layout role (out of auto-layout flow / grows to fill).
  const absoluteInParent = "layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE";
  if (absoluteInParent) out.absolute = true;
  if ("layoutGrow" in node && node.layoutGrow) out.grow = node.layoutGrow;

  // Enum reads that are all "if present and not the default, emit lowercased". The fields span many
  // SceneNode-union members (layoutAlign/layoutSizing* only exist on auto-layout children,
  // overflowDirection only on scroll frames), hence the `in` guard on each.
  // Child sizing intent (FILL/HUG/FIXED), counter-axis alignment, scroll direction.
  if ("layoutAlign" in node && node.layoutAlign && node.layoutAlign !== "INHERIT") out.alignSelf = lower(node.layoutAlign);
  // FIXED is the default on nearly every node — two keys of pure noise per node. Only FILL/HUG
  // (the values that actually change the generated CSS) are worth emitting.
  if ("layoutSizingHorizontal" in node && node.layoutSizingHorizontal && node.layoutSizingHorizontal !== "FIXED") out.widthMode = lower(node.layoutSizingHorizontal);
  if ("layoutSizingVertical" in node && node.layoutSizingVertical && node.layoutSizingVertical !== "FIXED") out.heightMode = lower(node.layoutSizingVertical);
  if ("overflowDirection" in node && node.overflowDirection && node.overflowDirection !== "NONE") out.scroll = lower(node.overflowDirection);

  // Grid child placement — span across tracks AND the starting (anchor) cell. Anchor/span/self-align
  // are read only on an in-flow child of a GRID frame: off a grid the anchors read −1 on every node
  // (observed 7,882/7,882), which is not a track index; an absolute child is not a grid item.
  if (inGrid && !absoluteInParent) {
    if ("gridColumnSpan" in node && typeof node.gridColumnSpan === "number" && node.gridColumnSpan !== 1) out.gridColumnSpan = node.gridColumnSpan;
    if ("gridRowSpan" in node && typeof node.gridRowSpan === "number" && node.gridRowSpan !== 1) out.gridRowSpan = node.gridRowSpan;
    if ("gridColumnAnchorIndex" in node && typeof node.gridColumnAnchorIndex === "number" && node.gridColumnAnchorIndex >= 0) out.gridColumnStart = node.gridColumnAnchorIndex; // 0-based track index
    if ("gridRowAnchorIndex" in node && typeof node.gridRowAnchorIndex === "number" && node.gridRowAnchorIndex >= 0) out.gridRowStart = node.gridRowAnchorIndex;
    // Grid child cell alignment, mapped through GRID_SELF (MIN/CENTER/MAX -> start/center/end).
    if ("gridChildHorizontalAlign" in node && node.gridChildHorizontalAlign && node.gridChildHorizontalAlign !== "AUTO") out.gridJustifySelf = GRID_SELF[node.gridChildHorizontalAlign];
    if ("gridChildVerticalAlign" in node && node.gridChildVerticalAlign && node.gridChildVerticalAlign !== "AUTO") out.gridAlignSelf = GRID_SELF[node.gridChildVerticalAlign];
  }

  // Position — only when the parent does NOT auto-position this node.
  if ((!parentControlsLayout || absoluteInParent) && "x" in node && typeof node.x === "number") {
    out.x = round(node.x);
    out.y = round(node.y);
  }

  // Resolved page-space box — the ground-truth pixel size. `renderBox` = Figma's render bounds (absoluteRenderBounds): larger
  // with effects, tighter than `box` on TEXT; emitted only when it actually differs from the layout box.
  if ("absoluteBoundingBox" in node && node.absoluteBoundingBox) {
    const b = node.absoluteBoundingBox;
    // w/h always; x/y only under the SAME rule as the `x`/`y` fields above. These are PAGE-space
    // coordinates: inside an auto-layout or grid parent the container decides placement, so codegen
    // must never use them — and emitting them invites exactly that (absolutely-positioned children
    // reconstructed from page coords). An absolutely-positioned child still needs them, and so does
    // any child of a non-auto-layout parent.
    const box: Box = { w: round(b.width), h: round(b.height) };
    out.box = box;
    if (!parentControlsLayout || absoluteInParent) { box.x = round(b.x); box.y = round(b.y); }
    const rb = "absoluteRenderBounds" in node ? node.absoluteRenderBounds : null;
    if (rb && (rb.x !== b.x || rb.y !== b.y || rb.width !== b.width || rb.height !== b.height)) {
      out.renderBox = { ...xy(rb), w: round(rb.width), h: round(rb.height) };
    }
  }

  // Per-frame layout grids (responsive column/row grids).
  if ("layoutGrids" in node && Array.isArray(node.layoutGrids) && node.layoutGrids.length) {
    out.layoutGrids = await simplifyGrids(node.layoutGrids);
  }

  // Dev Mode handoff — FREE via the Plugin API and NOT surfaced by the paid REST/get_design_context.
  if ("annotations" in node && isList(node.annotations) && node.annotations.length) {
    out.annotations = await Promise.all(node.annotations.map(async (a) => {
      const o: IrAnnotation = {};
      if (a.label) o.label = a.label;
      if (a.labelMarkdown) o.markdown = a.labelMarkdown;
      if (a.categoryId) {
        o.categoryId = a.categoryId; // groups annotations by Dev-Mode category
        const category = await r.annotationCategory(a.categoryId);
        if (category) o.category = category;
      }
      if (isList(a.properties) && a.properties.length) o.props = a.properties.map((p: AnnotationProperty) => p.type);
      return o;
    }));
  }
  if ("devStatus" in node && node.devStatus && node.devStatus.type) {
    out.devStatus = lower(node.devStatus.type); // ready_for_dev | completed
    if (node.devStatus.description) out.devStatusNote = node.devStatus.description; // free-text handoff note
  }

  // Min/max size (responsive auto-layout constraints). Allocated lazily — most nodes have none.
  let sizeLimits: SizeLimits | undefined;
  for (const k of SIZE_LIMIT_KEYS) {
    const v = numProp(node, k);
    if (k in node && typeof v === "number") (sizeLimits || (sizeLimits = {}))[k] = round(v);
  }
  if (sizeLimits) out.sizeLimits = sizeLimits;

  // Pin constraints (how a non-auto-layout child resizes with its parent).
  if ("constraints" in node && node.constraints && (node.constraints.horizontal !== "MIN" || node.constraints.vertical !== "MIN")) {
    out.pin = { h: lower(node.constraints.horizontal), v: lower(node.constraints.vertical) };
  }

  // Sticky children: the LAST N children of a scrolling frame are PINNED (Figma's "fixed position
  // when scrolling"; children[] is back-to-front and Figma keeps the fixed children on top of the
  // scrolling ones). Without this a sticky header / bottom nav / FAB serializes as a plain flow
  // child and codegen emits a header that scrolls away with the content. Every pinned child carries
  // x/y + box.x/y (the children loop below).
  if ("numberOfFixedChildren" in node && typeof node.numberOfFixedChildren === "number" && node.numberOfFixedChildren > 0) {
    out.fixedChildren = node.numberOfFixedChildren;
  }

  // Clip — the difference between a ScrollView and a fixed frame (critical on mobile). The matching
  // `scroll` (overflowDirection) read is table-driven above.
  if ("clipsContent" in node && node.clipsContent) out.clip = true;

  // A text recoloured part by part keeps its old paint on the layer: every read of its fill below takes the shown one.
  const left = leftoverPaint(node);
  // Three INDEPENDENT paint reads that each end in resolveBoundMap (a getVariableByIdAsync round trip
  // on a cache miss), awaited one after another for no reason — none consumes another's result, and
  // they write distinct keys. Same treatment as the fan-out at the end of this function.
  const { fills, strokes, effects } = await nodePaints(node, left);
  if (fills) out.fills = fills;
  if (strokes) out.strokes = strokes;
  // Whether stroke weight counts toward auto-layout size (border-box vs content-box).
  if ("strokesIncludedInLayout" in node && node.strokesIncludedInLayout) out.strokesInLayout = true;
  if (effects) out.effects = effects;

  const { radiusFull, radius } = nodeCorners(node, out.box);
  if (radiusFull) out.radiusFull = true;
  if (radius !== undefined) out.radius = radius;
  const opacity = nodeOpacity(node);
  if (opacity !== undefined) out.opacity = opacity;
  if ("rotation" in node && node.rotation) out.rotation = round(node.rotation);
  // Transform decomposition. `rotation` above covers the rotation term; this recovers the two parts
  // of relativeTransform that were being thrown away.
  if ("relativeTransform" in node && Array.isArray(node.relativeTransform) && node.relativeTransform.length === 2) {
    const m = node.relativeTransform;
    // [[a c e],[b d f]] — column-major 2x3 affine, per developers.figma.com.
    const a = m[0][0], c = m[0][1], b = m[1][0], d = m[1][1];
    // Mirror (negative-scale flip): the sign of the determinant.
    if (a * d - c * b < 0) out.flipped = true;
    // Shear (QR decomposition): after factoring out rotation+scale, a non-zero shear term is a SKEW.
    // Emitted in degrees, matching CSS `transform: skewX()`. A pure flip/rotation shears by 0, so
    // this stays absent on the overwhelming majority of nodes.
    const sx = Math.sqrt(a * a + b * b);
    if (sx > 1e-6) {
      const skewDeg = (Math.atan2(a * c + b * d, sx * sx) * 180) / Math.PI;
      if (Math.abs(skewDeg) > 0.01) out.skew = round(skewDeg);
    }
  }
  // `box` is the upright box AROUND the layer, so one that is turned or skewed, itself or by a layer above it, loses its own
  // width and height there.
  if (out.box && "width" in node && typeof node.width === "number" && typeof node.height === "number") {
    const size = { w: round(node.width), h: round(node.height) };
    if (Math.abs(size.w - out.box.w) > 0.02 || Math.abs(size.h - out.box.h) > 0.02) out.ownSize = size;
  }
  // The 3D transform (Figma beta): each only when it differs from Figma's default (transform3d.ts).
  const transformOrigin = transformOriginOf(node);
  if (transformOrigin) out.transformOrigin = transformOrigin;
  const transform3d = transform3dOf(node);
  if (transform3d) out.transform3d = transform3d;
  const scene3d = scene3dOf(node);
  if (scene3d) out.scene3d = scene3d;
  const blendMode = nodeBlendMode(node);
  if (blendMode) out.blendMode = blendMode;
  if ("isMask" in node && node.isMask) out.mask = true;
  if (out.mask && "maskType" in node && node.maskType && node.maskType !== "ALPHA") out.maskType = String(node.maskType).toLowerCase(); // vector(clip-path) | luminance
  if ("cornerSmoothing" in node && typeof node.cornerSmoothing === "number" && node.cornerSmoothing) out.cornerSmoothing = round(node.cornerSmoothing); // squircle -> iOS "continuous" corners
  if ("targetAspectRatio" in node && node.targetAspectRatio && node.targetAspectRatio.y) out.aspectRatio = round(node.targetAspectRatio.x / node.targetAspectRatio.y); // locked ratio -> CSS aspect-ratio

  // Parametric shape intent. These node types flatten to SVG for rendering (assets.ts), but the raw
  // parameters preserve editable design intent codegen can act on (SVG arc/conic-gradient/dasharray,
  // clip-path, boolean mask). Read BEFORE the asset early-return below so they survive on asset leaves.
  if (node.type === "ELLIPSE" && node.arcData) {
    const a = node.arcData; // radians; innerRadius 0..1 (donut ratio)
    const isFull = (!a.startingAngle || a.startingAngle === 0) && Math.abs((a.endingAngle || 0) - Math.PI * 2) < 1e-4 && !a.innerRadius;
    if (!isFull) {
      const arc: NonNullable<IrNode["arc"]> = {};
      if (typeof a.startingAngle === "number") arc.start = round(a.startingAngle);
      if (typeof a.endingAngle === "number") arc.end = round(a.endingAngle);
      if (typeof a.innerRadius === "number" && a.innerRadius) arc.innerRadius = round(a.innerRadius); // >0 => donut/ring
      putNonEmpty(out, "arc", arc);
    }
  }
  if (node.type === "STAR") {
    const shape: NonNullable<IrNode["shape"]> = {};
    if (typeof node.pointCount === "number") shape.points = node.pointCount; // spikes, integer >= 3
    if (typeof node.innerRadius === "number") shape.innerRadius = round(node.innerRadius); // 0..1 acuteness
    putNonEmpty(out, "shape", shape);
  }
  if (node.type === "POLYGON" && typeof node.pointCount === "number") out.shape = { points: node.pointCount }; // 3=triangle, 6=hexagon
  if (node.type === "BOOLEAN_OPERATION" && node.booleanOperation) out.booleanOp = lower(node.booleanOperation); // union|intersect|subtract|exclude
  // Text on a curve: without the curve a TEXT_PATH reads as plain straight text. `vectorPaths` is the
  // path the text follows (fillGeometry would be the glyph outlines), in the node's local space.
  if (node.type === "TEXT_PATH") {
    const tp = textPathOf(node);
    if (tp) out.textPath = tp;
  }
  // A repeat group: `children` are the source layers, the modifiers say how Figma repeats them.
  if (node.type === "TRANSFORM_GROUP") {
    const mods = modifiersOf(node);
    if (mods) out.modifiers = mods;
  }

  // The designer's OWN export presets — @2x/@3x/SVG and the intended asset filename suffix. This is
  // explicit intent about which nodes ship as assets and at what density, which nothing else in the
  // export carries. Compacted to format/suffix/scale; omitted entirely when the node has none.
  if ("exportSettings" in node && isList(node.exportSettings) && node.exportSettings.length) {
    out.exportSettings = node.exportSettings.map((es) => {
      const o: IrExportSetting = { format: String(es.format || "").toLowerCase() };
      if ("suffix" in es && es.suffix) o.suffix = es.suffix;
      const con = "constraint" in es ? es.constraint : undefined; // PDF settings carry none
      // SCALE 1 is the default and says nothing; WIDTH/HEIGHT constraints carry a pixel target.
      if (con && typeof con.value === "number" && !(con.type === "SCALE" && con.value === 1)) {
        o.constraint = { type: String(con.type || "").toLowerCase(), value: round(con.value) };
      }
      return o;
    });
  }

  // Node detached from a component — codegen should map it back rather than treat it as bespoke markup.
  if ("detachedInfo" in node && node.detachedInfo) {
    out.detachedFrom = node.detachedInfo.type === "library" ? { key: node.detachedInfo.componentKey } : { componentId: node.detachedInfo.componentId };
  }
  // Nested instances whose component props surface at THIS instance's top level (distinct wiring).
  if (node.type === "INSTANCE" && "exposedInstances" in node) {
    try {
      if (Array.isArray(node.exposedInstances) && node.exposedInstances.length) out.exposedInstances = node.exposedInstances.map((i) => i.id);
    } catch (e) {}
  }
  // Overlay frame settings — emit when the frame carries any non-default overlay configuration.
  if ("overlayPositionType" in node) {
    const hasScrim = node.overlayBackground && node.overlayBackground.type === "SOLID_COLOR" && node.overlayBackground.color;
    const closeOutside = node.overlayBackgroundInteraction === "CLOSE_ON_CLICK_OUTSIDE";
    const posSet = node.overlayPositionType && node.overlayPositionType !== "CENTER";
    if (hasScrim || closeOutside || posSet) {
      const ov: IrOverlay = {};
      if (node.overlayPositionType) ov.position = node.overlayPositionType.toLowerCase();
      if (closeOutside) ov.closeOnClickOutside = true;
      if (hasScrim && node.overlayBackground.type === "SOLID_COLOR") ov.background = rgbaToHex(node.overlayBackground.color);
      out.overlay = ov;
    }
  }

  // TEXT_PATH (text on a curve) shares the TEXT characters/font surface.
  if (node.type === "TEXT" || node.type === "TEXT_PATH") Object.assign(out, await serializeText(node));

  // Which component prop drives this sublayer + how it diverges from its main component (sync reads).
  const propRefs = sideRead(node, "which component property drives the layer (`propRefs`)", () => componentPropRefs(node));
  if (propRefs) out.propRefs = propRefs;
  const overrides = sideRead(node, "the instance's overrides (`overrides`)", () => instanceOverrides(node));
  if (overrides) out.overrides = overrides;

  // Own-scope plugin data (opt-in).
  if (r.reads.pluginData) {
    const pd = pluginData(node);
    if (pd) out.pluginData = pd;
  }
  // Motion/animation keyframes & timelines (opt-in) — new free read plane (Plugin API Update 130).
  if (r.reads.motion) {
    const m = await collectMotion(node, depth === 0 || (assets === "none" && node.type === "COMPONENT")); // the walk's own root
    if (m) out.motion = m;
  }
  // Cross-plugin shared data (opt-in) — e.g. Tokens Studio applied tokens.
  if (r.reads.sharedData) {
    const sd = sharedData(node);
    if (sd) out.sharedData = sd;
  }

  // These hit the Plugin API independently and write distinct keys — resolve concurrently.
  const [mainRef, tokens, styles, asset, reactions, varModes, css] = await Promise.all([
    instanceComponentRef(node),
    boundTokens(node, left),
    nodeStyles(node, left),
    collectAsset(node, hidden, assets, left),
    simplifyReactions(node),
    variableModes(node),
    r.reads.css ? nodeCss(node) : Promise.resolve(undefined),
  ]);
  // out.component stays the bare name (byte-identical to before) for every existing consumer;
  // mainComponent is purely additive — the join keys (id/key/setId/setKey) back to the catalog.
  if (mainRef) { out.component = mainRef.name; out.mainComponent = mainRef; }
  if (tokens) out.tokens = tokens;
  if (styles) out.styles = styles;
  if (reactions) out.reactions = reactions;
  if (varModes) out.variableModes = varModes;
  // `resolvedModes` (the EFFECTIVE theme inherited from ancestors/page) is root-only, so it lives
  // with the other per-root enrichment in collect.ts — not behind a `depth === 0` branch in here.
  if (css) out.css = css;
  // --fallbacks: a picture of a node whose look code cannot draw, read off the IR built above (fills, strokes,
  // effects, blendMode, type). Before the leaf returns below so an asset leaf gets one too — its SVG may drop the
  // very effect (a diamond gradient, a noise). Never for a hidden node (Figma renders nothing) nor a walk whose doc
  // has no asset path (policy "none"). A container flattened into one file (an icon frame) is a leaf whose children
  // are never serialized, so its visible descendants are asked too (fallback-scan.ts).
  const flattened = !!asset && !("skipped" in asset && asset.skipped === "hidden") && "children" in node && isList(node.children) && node.children.length > 0;
  if (r.reads.fallbacks && assets === "run" && !hidden &&
    (fallbackRisks(out, solidStrokeBlends(node)).length > 0 || textRangesRisky(node, left) || (flattened && descendantRisky(node)))) {
    const fb = await collectFallback(node);
    if (fb) out.fallback = fb;
  }
  // NOTE: `inferredVariables` (Figma's guess at which token COULD apply to an unbound value) was
  // emitted here as `inferredTokens` and has been REMOVED. A live export measured it at 20.5% of the
  // whole payload — 2,151 occurrences — while the matches are pure value-coincidence (line-width
  // tokens suggested for `opacity`), and a repo-wide audit found ZERO consumers in profiles/, skills
  // or design-to-code/. Explicit bindings are in `tokens`; guesses are the codegen agent's job, not ours.
  // --no-assets suppressed a render that WOULD have produced an asset. Still a LEAF: the normal run
  // flattens this node to one SVG/PNG, so descending here would hand back a DIFFERENT tree than the
  // default export — the structural drift --no-assets promises not to cause. Flagged per-node (not
  // just counted in the manifest) so a consumer can tell "graphic omitted here" from "no graphic".
  // A HIDDEN graphic is the same kind of leaf, marked `"hidden"`: it was never rendered (see
  // collectAsset), and the bridge may point it at a visible twin's file (asset-owners.ts).
  if (asset && "skipped" in asset) {
    out.assetSkipped = asset.skipped;
    return leaf(out);
  }
  if (asset && "geometry" in asset) {
    // exportAsync refused a node that genuinely paints something, so its resolved outlines stand in.
    // Still a LEAF, exactly as a successful export would be — the paths ARE the whole subtree.
    out.geometry = asset.geometry;
    return leaf(out);
  }
  if (asset) {
    out.asset = asset.path;
    bakeTransform(out);
    return leaf(out); // asset nodes are leaves — skip children
  }

  // Tables expose NO `children` — cells are reached only via cellAt(r,c).
  if (node.type === "TABLE" && typeof node.numRows === "number" && typeof node.numColumns === "number") {
    // EVERY cell is an independent read, so the whole table resolves in one fan-out — row by row, a
    // 20x5 table still cost 20 serialized round-trip batches (and cell by cell, 200). The per-cell
    // try/catch keeps its exact scope: one unreadable cell is a marked stub alone, not the row.
    // Nested Promise.all is still ONE fan-out: every cell promise is created before the first await.
    const grid = await Promise.all(
      Array.from({ length: node.numRows }, (_: unknown, r: number) => Promise.all(
        Array.from({ length: node.numColumns }, async (__: unknown, cc: number) => {
        try {
          const cell = node.cellAt(r, cc);
          if (!cell) return undefined;
          const co: TableCell = { row: r, col: cc };
          // Delegate the cell's text to serializeText rather than reading .characters by hand — a
          // hand-rolled read here would be a second, permanently-lagging copy of the text surface
          // (runs, font, per-run tokens and styles all silently missing inside tables).
          if (cell.text) Object.assign(co, await serializeText(cell.text));
          const cfills = await simplifyFills(cell.fills);
          if (cfills) co.fills = cfills;
          // NOTE: TableCellNode has NO rowSpan/columnSpan — Figma table cells cannot merge via the API.
          return co;
        } catch (e) {
          const why = errMsg(e) || "unknown error";
          stats.unreadable++;
          run().warnKind(CELL_KIND, nodeRef(node) + " row " + r + ", column " + cc + ": " + why);
          return { row: r, col: cc, unreadable: why };
        }
        })
      ))
    );
    // Drop absent cells, then empty rows — exactly as the row-at-a-time version did.
    const rows = grid.map((row) => row.filter((c): c is TableCell => !!c)).filter((row) => row.length);
    if (rows.length) out.tableCells = rows;
  }

  // node.children is a Plugin-API getter that materializes a fresh array on each read — take it once.
  const children: readonly SceneNode[] | undefined = "children" in node ? node.children : undefined;
  if (children && children.length) {
    // An auto-layout or grid container positions its own children → they don't need x/y.
    const controlsChildren = "layoutMode" in node && !!node.layoutMode && node.layoutMode !== "NONE";
    const grid = "layoutMode" in node && node.layoutMode === "GRID";
    // A PINNED child (one of the LAST `numberOfFixedChildren`, counted by Figma over ALL children,
    // hidden ones included — so index node.children, not `kids`) always gets x/y + box.x/y: a builder
    // places it by its `y`. Figma lets only an absolute child of an auto-layout frame be fixed, so this
    // normally changes nothing — it guards a frame that got auto layout after its children were fixed.
    const nFixed = "numberOfFixedChildren" in node && typeof node.numberOfFixedChildren === "number" ? node.numberOfFixedChildren : 0;
    const pinnedFrom = children.length - nFixed;
    const kids: IrNode[] = [];
    for (let i = 0; i < children.length; i++) {
      const c = children[i];
      if (!c) continue;
      const s = await serialize(c, depth + 1, controlsChildren && !(nFixed > 0 && i >= pinnedFrom), hidden, grid, assets);
      if (s) kids.push(s);
    }
    if (kids.length) out.children = kids;
  }
  return out;
}

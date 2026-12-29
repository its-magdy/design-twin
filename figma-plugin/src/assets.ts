// Rendering nodes to assets: vector/icon -> SVG, image-fill -> PNG, whole-frame reference PNG,
// and Dev-Mode resource links.
import type { Geometry, DevResource as IrDevResource, AssetFormat, AssetKind } from "../../bridge/src/doc-types.ts";
import { fitName, MAX_ASSET_NAME, safe, toBase64, errMsg, round, normalizeSvgText, lower, readOr } from "./util";
import type { TextPaint } from "./text-paint";
import { type Asset, run } from "./run";
import { checkCancelled, progress } from "./progress";

// The ONE place an asset filename is decided. `register` returns the path that goes into the node
// tree, and stores the identical basename on the asset record — so figma-pull / the UI download write
// exactly the name the tree points at instead of each re-deriving the convention.
//
// It is not `safe(node.id) + "." + format`, which produces two problems a real build cannot
// work around:
//
//   * Every file is named after a node-id PATH. A layer named `icons/linear/arrow-down` lands as
//     `I10970_111374_1910_23337_1902_19173.svg`, and an app importing 41 icons imports 41 of those.
//     The layer name sits right beside it in the tree, unused.
//   * The id path includes the whole INSTANCE chain, so one shared sidebar icon is re-exported under
//     a different name for every screen and every instance that uses it — five identical avatar
//     placeholders on one frame become five files.
//
// So: name from the LAYER, dedupe on CONTENT. Two registrations whose bytes are identical return the
// same path and produce one file; the second one records its node id on the first's `from` list, so
// nothing about provenance is lost. Two different assets that sanitize to the same name are told
// apart by a short content hash, never by silently overwriting one another.
//
// The node id remains the reference PNG's name (`<id>_ref.png`): a reference belongs to one frame by
// definition, build-screen looks it up by id, and every doc names that shape.
const ASSET_DIR = "assets/";

// Figma's own SVG export is not bit-reproducible: re-exporting the SAME icon, with NOTHING changed in
// the design, comes back with different floating-point path coordinates (measured ≤0.002px drift).
// Hashing the raw SVG text would make every re-pull with zero design changes report a
// fresh batch of "changed" assets, and make two genuinely identical icons dedupe-fail.
// `normalizeSvgText` (bridge/src/svg-normalize.ts, re-exported via ./util — see its header for why 1
// decimal place, not 2) is the ONE shared definition of "same SVG, modulo export noise", used here AND
// by bridge/src/write-out.ts AND design-to-code/design-diff.ts so the three cannot silently disagree.
// PNG/base64 assets are untouched: they have no textual coordinate space to normalise, and their
// pixels really do change when Figma recompresses them, which is legitimate signal, not noise.

// FNV-1a, 32-bit. Not a cryptographic hash and does not need to be — it decides whether two byte
// strings in ONE export are the same, and a collision would at worst reuse one icon for another
// (which the length check below makes vanishingly unlikely). The Figma plugin sandbox has no
// crypto.subtle, so this is also the only option that does not cost a round trip.
function contentHash(a: { base64?: string; text?: string }): string {
  const src = a.text != null ? normalizeSvgText(a.text) : a.base64 != null ? a.base64 : "";
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0") + "-" + src.length.toString(36);
}

// Per-run: content hash -> the file already written for it, and taken basename -> the hash that owns
// it — the run's own tables (run.ts Run.assetFiles), so a new run starts with none and a settled one
// drops them with its payloads.

// A Figma layer name is often a path (`icons/linear/arrow-down`, `Linear / School / Award`) and may be
// empty, emoji-laden or whitespace-padded. Take the LAST segment — that is the icon's actual name —
// and fall back to the node id when nothing usable survives.
// safe() is the FILESYSTEM-boundary sanitiser shared with the pages/ layout, and it folds every
// non-alphanumeric to "_" — including the hyphen, which is the single most common character in an
// icon name (`element-4`, `calendar-tick`, `arrow-down`). Turning those into `element_4` would swap
// one unreadable convention for another, so asset names keep `-` and `.` is dropped (an extension is
// appended by the caller and a second dot in the stem confuses every bundler).
function assetSafe(x: string): string {
  return String(x).replace(/[^a-zA-Z0-9-]+/g, "_").replace(/_+/g, "_");
}

function baseNameFor(a: { id: string; name: string; kind?: string }): string {
  if (a.kind === "reference") return safe(a.id.replace(/:ref$/, "")) + "_ref";
  if (a.kind === "fallback") return safe(a.id.replace(/:fallback$/, "")) + "_fallback";
  if (a.kind === "source") return safe(a.id); // img:<hash> -> img_<hash>: the join back to a fill's `hash`
  const last = String(a.name || "").split("/").pop() || "";
  const cleaned = assetSafe(last.trim()).replace(/^[-_]+|[-_]+$/g, "");
  return fitName(cleaned, MAX_ASSET_NAME) || safe(a.id);
}

function register(a: { id: string; name: string; format: AssetFormat; base64?: string; text?: string; kind?: AssetKind }): string {
  const fmt = safe(a.format);
  // A reference PNG is per-frame and keyed by id; deduping it against an identical-looking frame
  // would point two screens' `reference` at one file, which is exactly the confusion it exists to
  // resolve. Source images are already content-addressed by Figma's own hash.
  const dedupable = a.kind !== "reference";
  const hash = contentHash(a);
  const r = run();
  const { byContent, byName } = r.assetFiles;

  // A --fallbacks render dedupes only against other renders: were it to share a key with the shippable assets, an
  // image leaf whose bytes match a noisy parent's render would become that render's record (`kind:"fallback"`) and
  // be listed as a fallback, not as an asset the screen ships.
  const contentKey = hash + "." + fmt + (a.kind === "fallback" ? ":fallback" : "");
  if (dedupable) {
    const hit = byContent.get(contentKey);
    if (hit) {
      // Same bytes, already on disk. Record who else points at it rather than writing a copy.
      (hit.asset.from || (hit.asset.from = [hit.asset.id])).push(a.id);
      return ASSET_DIR + hit.file;
    }
  }

  const base = baseNameFor(a);
  let file = base + "." + fmt;
  // Fold case for the UNIQUENESS check, not for the name written to disk: `angle-left.svg` and
  // `Angle-left.svg` are two different Figma layers that collide into ONE path on a case-insensitive
  // filesystem (macOS default) — write-out.ts writes both into the same shared assets/ dir, so
  // whichever pull ran second silently clobbered the first. Comparing case-folded keys
  // here means the SECOND name is treated as "taken" even though it differs only in case, so it gets
  // the same content-hash suffix a same-name-different-content collision gets — both files end up with
  // distinct, filesystem-safe names.
  const key = file.toLowerCase();
  const taken = byName.get(key);
  if (taken !== undefined && taken !== hash) {
    // Same human name (case-insensitively), different bytes — two distinct icons that happen to share
    // a leaf name, or differ only in case. Keep both, tell them apart by content, and never let the
    // second silently replace the first.
    const [head = ""] = hash.split("-"); // split() always returns at least one element, so the default never applies
    file = base + "-" + head.slice(0, 6) + "." + fmt;
  }
  byName.set(file.toLowerCase(), hash);

  const asset: Asset = { ...a, file, hash };
  r.assets.push(asset);
  if (dedupable) byContent.set(contentKey, { file, asset });
  return ASSET_DIR + file;
}

// Original uploaded image bytes + intrinsic size, resolved from an image-fill hash via
// figma.getImageByHash(). Distinct from collectAsset's PNG, which RE-rasterizes the node box (crop /
// filters / DPR baked in) — here we ship the un-re-encoded source at native resolution, and the
// intrinsic size gives the true aspect ratio (so codegen never upscales past native). Registered once
// per hash into the asset manifest (kind:"source"); returns the intrinsic size for the paint record.
// The real container format of an uploaded image, from its magic bytes. Figma re-encodes nothing here
// (these are the ORIGINAL bytes), so the extension has to come from the content — writing every source
// image as "<hash>.img" left files no viewer or bundler could open by name.
function imageFormat(b: Uint8Array): AssetFormat {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "gif";
  return "bin";
}

// figma.getImageByHash / Image.getSizeAsync / Image.getBytesAsync are all real, non-optional members
// (plugin-api.d.ts: PluginAPI.getImageByHash ~1705, Image ~12667) — `typeof === "function"` guards
// would be unreachable; try/catch is used instead.
export function collectSourceImage(hash: string | undefined | null): Promise<{ w: number; h: number } | undefined> {
  if (!hash) return Promise.resolve(undefined);
  const sizes = run().imageSizes;
  let p = sizes.get(hash);
  if (!p) {
    p = readSourceImage(hash);
    sizes.set(hash, p); // set BEFORE awaiting, so a concurrent fill joins this fetch
  }
  return p;
}

async function readSourceImage(hash: string): Promise<{ w: number; h: number } | undefined> {
  let size: { w: number; h: number } | undefined;
  try {
    const img = figma.getImageByHash(hash);
    if (img) {
      const s = await img.getSizeAsync();
      if (s && typeof s.width === "number") size = { w: s.width, h: s.height };
      // The promise cache above already guarantees one pass per hash, so no dedupe scan is needed. A reply that
      // delivers no assets (run.ts Delivery) has no use for the original bytes: the size above is all it keeps.
      if (run().sourceBytes) {
        try {
          const bytes = await img.getBytesAsync();
          if (bytes && bytes.length) register({ id: "img:" + hash, name: hash, format: imageFormat(bytes), base64: toBase64(bytes), kind: "source" });
        } catch (e) { /* bytes optional — intrinsic size alone is still useful */ }
      }
    }
  } catch (e) {
    run().warn("source image unavailable for hash " + hash + " (" + errMsg(e) + ")");
  }
  return size;
}

// Sets, not arrays: both are tested once per serialized node, so the membership test runs thousands
// of times per export.
const VECTOR_TYPES = new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "POLYGON", "ELLIPSE"]);
const ICON_CONTAINER_TYPES = new Set(["FRAME", "INSTANCE", "GROUP", "COMPONENT"]);

// Four outcomes, four shapes — NOT a magic string smuggled through the path channel: `undefined`
// (this node renders no asset), a path, `geometry` (the export failed but the node's own vector paths
// were recovered), or `skipped` when a render that WOULD have happened was not attempted — `true` for
// --no-assets, `"hidden"` for a hidden graphic (serialize.ts keeps the node a leaf either way — see the
// note on assetSkipped there). A caller that treats the result as a path can't accidentally write the
// sentinel into the exported tree.
/** How a walk treats a node that would render an asset. "run": as the run's reads say — rendered, or under
 *  --no-assets skipped and counted. "none": never rendered and not counted — a walk whose doc has no asset path
 *  (components.ts's variant walk rides on a design-system pull), so a render there would orphan a file no writer
 *  ever looks for. A walk-wide argument, not run state: the run's own reads never change mid-run. */
export type AssetPolicy = "run" | "none";

export type AssetResult = { path: string } | { geometry: Geometry } | { skipped: true | "hidden" } | undefined;

// Does this node paint ANYTHING? A live export reported 807 "failed" asset exports; the overwhelming
// majority were vector nodes with every fill and stroke invisible (or emptied), which Figma refuses to
// rasterize because there is genuinely nothing there. Those are not failures and must not be warned —
// warning on them buried the handful of real ones. `fills` can be figma.mixed, hence the Array guard.
function paints(v: unknown): ReadonlyArray<Paint> | null {
  return Array.isArray(v) ? (v as ReadonlyArray<Paint>) : null;
}
// `fills` is passed in rather than re-read: collectAsset already paid for that getter (see the note
// there — every read crosses the sandbox bridge and materializes fresh paint wrappers).
function hasVisiblePaint(node: SceneNode, fills: ReadonlyArray<Paint> | null): boolean {
  const shows = (p: Paint): boolean => p.visible !== false && p.opacity !== 0;
  if (fills && fills.some(shows)) return true;
  const s = paints("strokes" in node ? node.strokes : undefined);
  return !!s && s.some(shows);
}
function hasArea(node: SceneNode): boolean {
  if (!("width" in node) || typeof node.width !== "number" || typeof node.height !== "number") return true; // unknown -> don't skip
  return node.width > 0 && node.height > 0;
}
// Is the node, or a layer it is in, at 0% opacity? It walks up to the page, so it is asked only once a render failed, or
// under --no-assets, which has no render to go by.
function fadedOut(node: SceneNode): boolean {
  return readOr(() => {
    for (let n: BaseNode | null = node; n && n.type !== "PAGE"; n = n.parent) if ("opacity" in n && n.opacity === 0) return true;
    return false;
  }, false);
}
// The pre-check: VECTOR-ish leaves need area AND a visible paint; an icon CONTAINER only area (it paints
// nothing itself — its children do, so asking for its paint would skip every real icon frame).
function paintsNothing(node: SceneNode, isVector: boolean, fills: ReadonlyArray<Paint> | null): boolean {
  return !hasArea(node) || (isVector && !hasVisiblePaint(node, fills));
}

// Last-resort icon recovery when exportAsync genuinely fails on a node that DOES paint something.
// `fillGeometry`/`strokeGeometry` are the RESOLVED outlines Figma renders (VectorNetwork-derived);
// `vectorPaths` is documented as "simple, but incomplete", so it is deliberately not used here. The
// node's own w/h come along so a consumer can drop the `d` strings straight into an inline
// <svg viewBox="0 0 w h"> — otherwise the paths have no coordinate space to be interpreted in.
function geometryOf(node: SceneNode): Geometry | undefined {
  const ds = (g: VectorPaths | undefined): string[] =>
    g ? g.map((p) => p && p.data).filter((d): d is string => typeof d === "string" && !!d) : [];
  const fills = ds("fillGeometry" in node ? node.fillGeometry : undefined);
  const strokes = ds("strokeGeometry" in node ? node.strokeGeometry : undefined);
  if (!fills.length && !strokes.length) return undefined;
  const out: Geometry = {};
  if (fills.length) out.fills = fills;
  // A path's holes depend on its winding rule: one per path, only when some path has another than SVG's default.
  const rules = ("fillGeometry" in node && node.fillGeometry ? node.fillGeometry : []).filter((p) => p && typeof p.data === "string" && !!p.data).map((p) => lower(p.windingRule || "NONZERO"));
  if (rules.some((w) => w !== "nonzero")) out.fillRules = rules;
  if (strokes.length) out.strokes = strokes;
  if ("width" in node && typeof node.width === "number") { out.w = round(node.width); out.h = round(node.height); }
  return out;
}

// `hidden`: the node is `visible:false` itself or sits under a hidden ancestor (serialize.ts threads
// that down). Figma renders nothing for such a node — every one of 477 geometry fallbacks in a real
// export was hidden, and not one hidden node exported — so the call is not made at all.
// `left`: what a text shows when its own `fills` are left over (text-paint.ts): an image it no longer shows is no asset.
export async function collectAsset(node: SceneNode, hidden: boolean, policy: AssetPolicy, left: TextPaint | null = null): Promise<AssetResult> {
  const r = run();
  const stats = r.stats;
  const isVector = VECTOR_TYPES.has(node.type);
  // node.fills / node.children are Plugin-API GETTERS — each read crosses the sandbox bridge and
  // materializes a fresh array of paint/node wrappers. Read each once per node, not three times.
  const rawFills = left ? left.fills : "fills" in node ? node.fills : undefined;
  const fills: ReadonlyArray<Paint> | null = Array.isArray(rawFills) ? rawFills : null;
  const kids: readonly SceneNode[] | null = "children" in node && Array.isArray(node.children) ? node.children : null;
  // A visible image fill makes a LEAF (rectangle/shape) exportable as a PNG. But a CONTAINER that
  // merely uses an image as its BACKGROUND and has children (a hero/cover-card/banner/profile-header)
  // must NOT be flattened — doing so silently drops its text/buttons/nested layout and their tokens.
  // The image itself is already carried in the node's `fills`, so keep the structure and recurse;
  // only rasterize when there are no children to lose. (Mirrors the `iconLike` no-text guard below.)
  const hasImage = !!fills && fills.some((f) => f.type === "IMAGE" && f.visible !== false && f.opacity !== 0) && !(kids && kids.length > 0);
  // exportAsync flattens the WHOLE subtree into one SVG, so only treat a container as an icon/asset
  // when it's genuinely graphic: name matches AND it's icon-sized AND has no text descendant.
  // `findOne` (PluginAPI.findOne on ChildrenMixin) is real and typed on every ICON_CONTAINER_TYPES
  // member (FRAME/INSTANCE/GROUP/COMPONENT all have children) — no cast needed.
  let iconLike = false;
  if (
    ICON_CONTAINER_TYPES.has(node.type) &&
    node.name &&
    /icon|logo|illustration|avatar/i.test(node.name) &&
    "width" in node &&
    "findOne" in node &&
    Math.max(node.width, node.height) <= 96
  ) {
    try {
      iconLike = !node.findOne((x) => x.type === "TEXT");
    } catch (e) {
      iconLike = false; // when unsure, keep the structure rather than flatten it
    }
  }
  // Figma's own asset heuristic (icon or raster image) — a free cross-check alongside the name/size
  // rule above, for containers our regex misses (unconventional names) as long as there's no text to lose.
  if (!iconLike && ICON_CONTAINER_TYPES.has(node.type) && node.isAsset === true && "findOne" in node) {
    try {
      iconLike = !node.findOne((x) => x.type === "TEXT");
    } catch (e) {
      iconLike = false;
    }
  }
  // --no-assets: bail out HERE — after the full export decision (isVector / iconLike / hasImage) is
  // known, but before any exportAsync. Deciding earlier, off a hand-rolled copy of the predicate, got
  // both halves wrong: it missed `iconLike` containers, so the count undercounted the real exports,
  // and returning `undefined` for them let serialize recurse into an icon's vector guts instead of
  // stopping at the leaf the normal run produces. That expanded the tree (measured 4.3x larger and
  // 41 -> 161 nodes on a 40-icon sheet), breaking this flag's documented promise that structure is
  // unaffected — and inflating the very payload it exists to shrink. One decision, both paths.
  // A walk whose doc has no asset path (policy "none" — the catalog's variant walk) makes the same leaf, but it is
  // no --no-assets skip: the run never asked for one, so it is not counted (nor noted) as one. It asks nothing else:
  // its tree is the same with and without the flag as it is.
  const graphic = isVector || iconLike || hasImage;
  if (policy === "none" && graphic) return { skipped: true };
  // Does it draw anything? Asked before --no-assets and before hidden, so every page walk answers it alike: a layer with
  // no area or no visible paint has no render to skip and carries no mark, and one that holds layers (a zero-area icon
  // frame, an unpainted boolean) is walked into. Asked after --no-assets, that pull alone made it a leaf, and
  // design-diff listed its layers as removed.
  if ((isVector || iconLike) && paintsNothing(node, isVector, fills)) {
    stats.assetsSkippedInvisible++;
    return undefined; // silent by design — see RunStats.assetsSkippedInvisible
  }
  if (r.reads.skipAssets && graphic) {
    // An icon frame at 0% opacity has no render to skip either: a normal pull's SVG fails, and it walks into the frame.
    // Not a vector (its outlines stand in for the SVG) nor an image (its PNG does come, blank: seen live), so those stay
    // leaves. Nor a hidden one: a leaf in both.
    if (iconLike && !hidden && fadedOut(node)) {
      stats.assetsSkippedInvisible++;
      return undefined;
    }
    stats.assetsSkipped++;
    return { skipped: true };
  }
  // A hidden graphic: same decision point, same leaf shape, so the tree is identical whether the
  // layer is shown or not. Asking exportAsync anyway came back without an `<svg`, and the geometry
  // fallback then shipped a hidden icon's paths (or a container's background square) as if they
  // were a degraded VISIBLE vector — "N % fell back to raw geometry" on every screen.
  // One that draws nothing even when shown never gets here (above), so it is never a "hidden graphic" the
  // bridge could hand a twin's file.
  if (hidden && graphic) {
    stats.assetsHidden++;
    return { skipped: "hidden" };
  }
  // The finest safe abort point, and the only one INSIDE a single frame. exportAsync is the one
  // per-node await in the whole walk, so a dense screen of 600 icons is otherwise a multi-minute
  // stretch with no page/frame boundary to check at — a Cancel pressed there would appear ignored.
  // Gated on "this node really is going to render something" so the phase label isn't a lie and the
  // throttle isn't consumed by the thousands of plain layout nodes that pass through here.
  if (graphic) {
    checkCancelled();
    progress("assets", { nodes: stats.nodes, assets: r.assets.length });
  }
  if (isVector || iconLike) {
    let svg: string | null = null;
    let reason = "empty/invalid SVG";
    try {
      // Every VECTOR_TYPES/ICON_CONTAINER_TYPES member has ExportMixin (DefaultShapeMixin and
      // DefaultFrameMixin both extend it) — the guard is always true on this path, but narrows the
      // SVG_STRING overload (nodes/exportasync docs: exportAsync(settings) is overloaded per
      // `format`, and only the `SVG_STRING` overload returns `Promise<string>`) without a cast.
      if ("exportAsync" in node) svg = await node.exportAsync({ format: "SVG_STRING" });
    } catch (e) {
      reason = errMsg(e);
    }
    if (svg && svg.indexOf("<svg") !== -1) {
      return { path: register({ id: node.id, name: node.name, format: "svg", text: svg }) };
    }
    // The node DOES paint something and still would not render — recover its outlines rather than
    // emit a node with no graphic at all, which is what left 663 icons unimplementable.
    // VECTOR leaves only: an icon CONTAINER's fillGeometry is its OWN background rectangle
    // (GeometryMixin sits on the frame mixins), never its children's paths — so a failed container
    // recovered as a filled `M0 0 L16 0 …` square. That is a real failure, counted and warned below.
    const geo = isVector ? readOr(() => geometryOf(node), undefined) : undefined;
    if (geo) {
      // At 0% opacity (its own or a layer's above it) Figma gives no SVG for any vector: nothing is drawn, so nothing failed and
      // no picture can check it. Counted apart, so the warning about vectors that show and still did not render names only those.
      if (fadedOut(node)) stats.assetsGeometryFaded++;
      else stats.assetsGeometry++;
      return { geometry: geo };
    }
    // Figma renders nothing at 0% opacity (an icon that fades in on hover, say) and throws. No file is lost there: a
    // container's own layers are serialized next, each with its outlines (seen live), so the paths are all kept.
    if (fadedOut(node)) {
      stats.assetsSkippedInvisible++;
      // A vector with no outlines either has nothing left to be drawn from once it fades in: said, though nothing shows now.
      if (isVector) r.warnKind("at 0% opacity, so Figma gave no file for it, and it has no outlines to stand in", node.name + " (" + node.id + ")");
      return undefined;
    }
    stats.assetsFailed++;
    r.warnKind("asset export failed (no geometry to fall back on)", node.name + " (" + node.id + "): " + reason);
    return undefined;
  }
  try {
    if (hasImage && "exportAsync" in node) {
      // useAbsoluteBounds:true exports the node's full dimensions rather than the cropped/clipped box,
      // so overhanging content isn't clipped out of the raster. (Verified: developers.figma.com ExportSettings.)
      const bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: 2 }, useAbsoluteBounds: true });
      if (!bytes || !bytes.length) {
        if (fadedOut(node)) { stats.assetsSkippedInvisible++; return undefined; } // as for a throw below
        stats.assetsFailed++;
        r.warnKind("image asset export empty", node.name + " (" + node.id + ")");
        return undefined;
      }
      return { path: register({ id: node.id, name: node.name, format: "png", base64: toBase64(bytes) }) };
    }
  } catch (e) {
    if (fadedOut(node)) { stats.assetsSkippedInvisible++; return undefined; } // as above; the image itself is in `fills`
    stats.assetsFailed++;
    r.warnKind("image asset export failed", node.name + " (" + node.id + "): " + errMsg(e));
  }
  return undefined;
}

// The scale a reference render uses: the caller's own (a positive number), else 2x capped so the
// longer side is at most 2048 px. ONE rule for the render and for what collectScreenshot reports,
// so the reported scale is the one the PNG was actually made at.
export function referenceScale(node: SceneNode, opts?: { scale?: number }): number {
  if (opts && typeof opts.scale === "number" && opts.scale > 0) return opts.scale;
  const w = "width" in node ? node.width || 0 : 0;
  const h = "height" in node ? node.height || 0 : 0;
  return Math.min(2, 2048 / (Math.max(w, h) || 1));
}

// Render a whole top-level frame to a PNG the codegen agent can self-correct against. Also the
// on-demand single-node screenshot op (collectScreenshot in collect.ts) reuses this unchanged — same
// render, just called on a component/instance instead of a root. `opts.scale` lets that caller override
// the auto-capped default (a small icon rendered at the same 2048px cap as a full page would come out
// tiny); root callers never pass it, so their behavior is untouched.
export async function collectReference(node: SceneNode, opts?: { scale?: number }): Promise<string | undefined> {
  if (!node || !("exportAsync" in node) || !("width" in node)) return undefined;
  try {
    const value = referenceScale(node, opts);
    const bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value } });
    if (!bytes || !bytes.length) {
      run().warn("reference screenshot empty: " + node.name);
      return undefined;
    }
    return register({ id: node.id + ":ref", name: node.name + " (reference)", format: "png", base64: toBase64(bytes), kind: "reference" });
  } catch (e) {
    run().warn("reference screenshot failed: " + node.name + " (" + errMsg(e) + ")");
    return undefined;
  }
}

// The `--fallbacks` render (serialize.ts decides WHO gets one — bridge/src/fallback-risk.ts): the node at 2x over
// Figma's RENDER bounds (exportAsync's default), i.e. the node's `renderBox` when it has one, else its `box`. Not
// useAbsoluteBounds: a live check found text on a path spilling past its box (renderBox wider and offset) and the
// box-only render cut the text off; a glass edge or a blur reaching past the box is part of the look too. Named
// after the node id like the reference PNG (`<id>_fallback.png`); deduped only against other renders. A failed
// render is warned and leaves no pointer.
export async function collectFallback(node: SceneNode): Promise<string | undefined> {
  if (!("exportAsync" in node)) return undefined;
  checkCancelled();
  const r = run();
  progress("assets", { nodes: r.stats.nodes, assets: r.assets.length });
  try {
    const bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: 2 } });
    if (!bytes || !bytes.length) {
      r.warnKind("fallback render empty", node.name + " (" + node.id + ")");
      return undefined;
    }
    return register({ id: node.id + ":fallback", name: node.name, format: "png", base64: toBase64(bytes), kind: "fallback" });
  } catch (e) {
    r.warnKind("fallback render failed", node.name + " (" + node.id + "): " + errMsg(e));
    return undefined;
  }
}

// Dev-Mode resource links (Jira / GitHub / Storybook URLs pinned to nodes). Node-level + async, so
// call ONCE per exported root with includeChildren (never per-node — that would be O(nodes) round-trips).
// getDevResourcesAsync is declared on DevResourcesMixin, which BaseNodeMixin extends (plugin-api.d.ts
// ~6220/~6444) — every BaseNode has it for real, so a `typeof === "function"` probe would be
// unreachable; a try/catch is used instead. See developers.figma.com/docs/plugins/api/properties/nodes-getdevresourcesasync/.
export async function devResources(node: BaseNode): Promise<IrDevResource[] | undefined> {
  if (!node) return undefined;
  try {
    const rs = await node.getDevResourcesAsync({ includeChildren: true });
    if (!Array.isArray(rs) || !rs.length) return undefined;
    // Keep the owning node (r.nodeId) distinct from inheritedNodeId (a link inherited from the main
    // component), so a link on a specific child can be attributed rather than collapsed.
    return rs.map((r) => {
      const o: IrDevResource = { name: r.name, url: r.url };
      if (r.nodeId) o.nodeId = r.nodeId;
      if (r.inheritedNodeId) o.inheritedNodeId = r.inheritedNodeId;
      return o;
    });
  } catch (e) {
    run().warn("dev resources unavailable for '" + node.name + "' (" + errMsg(e) + ")");
    return undefined;
  }
}

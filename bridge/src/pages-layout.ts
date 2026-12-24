// The ONE definition of the pages/ layout an export lands in — shared by both writers.
//
// layers.json bundling EVERY exported top-level node into one file was measured at 24MB on a real
// design-system export, unworkable for an agent that only wants to load one at a time. So it is split further:
// one directory per Figma PAGE (mirroring Figma's own Page > Frame containment — a page can hold many
// layers, never the reverse; "layer" is Figma's OWN term for any object in the file, per its Layers
// panel — "screen" stays reserved for a hand-picked single selection, not this indiscriminate sweep),
// one small file per layer inside it (safe(name) + safe(id), so same-named frames on different pages
// still can't collide — and pages themselves are bucketed by their ID, since page NAMES aren't unique
// either), a per-page index.json (so an agent working ONE page never has to load every
// OTHER page's manifest), plus a slim root pages/index.json carrying the run-wide manifest (manifest
// is accumulated per-RUN, not per-layer — see run.ts) and a `pageDirs` pointer to each page's
// directory + index file.
//
// TWO writers materialise this: bridge/src/figma-pull.ts writes real nested directories, and the plugin's
// browser-download path (figma-plugin/src/main.ts) cannot — the HTML spec says user agents "should
// ignore any directory or path information provided by ... any download attribute", so `pages/Foo/bar
// .json` lands flat under a mangled name and every `file:` pointer with a slash was already dangling.
// It encodes the same hierarchy in the FILENAME instead. That separator is the ONLY difference, so it
// is the only knob here — everything else (bucketing, dir disambiguation, file naming, index shape,
// pageDirs) is computed once, in this file, and each caller only writes bytes. Kept dependency-free
// (no Node imports, ES2019-safe) so the bridge CLI can import it and esbuild can inline it into the
// plugin bundle — it type-checks under the plugin's tsconfig as well as the bridge's.

import type { LayerFile, IndexRow, PageDirEntry, PageIndex, PagesRootIndex, LayersDoc, Measurement, PageEntryStamp } from "./doc-types.ts";
import { ifDefined } from "./json-util.ts";
import { unreadableIn } from "./unreadable.ts";

/** One file a layout builder emits: where it lands (joined with the caller's separator — emit this
 *  verbatim) and its contents as an object (the caller decides how to stringify it). */
export interface PageLayoutFile<T> {
  path: string;
  data: T;
}

export interface PageLayout {
  /**
   * layersDoc minus layers/index, plus the computed `pageDirs` — one entry per page, carrying
   * `{page, pageId?, dir, index, layers}`. Pages are bucketed by `pageId`; `page` is a display name
   * and is NOT unique (Figma allows two pages of the same name), so `pageId` is the field to match
   * on. It is absent on exports written before page ids were emitted. Becomes pages/index.json.
   */
  meta: PagesRootIndex;
  layerFiles: Array<PageLayoutFile<LayerFile>>;
  /** One per page: where its index.json lands, and what goes in it (`{page, pageId?, flows, pageSettings, measurements?, layers}`). `flows` is the
   *  page's prototype flow starts, always written (empty when it has none): the root index's `flows` are replaced by
   *  the next walk's, and a page index is where an earlier walk's page keeps its own (export-reader.ts merges them).
   *  `pageSettings` is written the same way, `measurements` only when the walk read them; those two the bridge merges
   *  into the root index as well (export-indexes.ts). */
  indexFiles: Array<PageLayoutFile<PageIndex>>;
  /** Path of the root pages index, joined with the caller's separator. */
  rootIndex: string;
}

/** The fields the title/text walkers below read. Any IR node — or a partial one, or `{}` — fits. */
export interface TextWalkNode {
  name?: string;
  type?: string;
  text?: string;
  /** a hidden DESCENDANT and its subtree are skipped by every walker; the walk's own root is read even
   *  when hidden (a hidden frame pulled on its own keeps its title and texts) */
  hidden?: boolean;
  /** any iterable: an IR node's array, or the plugin's lazy live-node adapter (collect.ts titleOf) */
  children?: Iterable<TextWalkNode>;
}

// Filesystem-boundary sanitiser for names that become paths. Asset filenames are NOT derived here —
// the plugin names each asset (assets.ts) and the node tree's `asset` path is built from that same
// string, so re-deriving the convention could silently point every path at a missing file.
export function safe(id: unknown): string {
  return String(id).replace(/[^a-zA-Z0-9]/g, "_");
}

// A file name holds 255 bytes on every filesystem this writes to (sanitised names are ASCII, so characters are
// bytes), and a Figma name has no such limit: one long layer name used to abort the whole pull with ENAMETOOLONG.
// Each cap leaves room for what is added after the name, and no more, so a path that worked keeps its name:
/** a stem: `.assets.json`, verify's variant and report tails, atomic-write.ts's `.tmp-<pid>-<random>` */
const MAX_STEM = 180;
/** a page directory: pickPageDir's `_<n>` */
const MAX_PAGE_DIR = 245;
/** an asset's base name: the content suffixes the plugin and the bridge add to a taken name, and the extension */
export const MAX_ASSET_NAME = 230;

/**
 * An already sanitised name, cut to `max`. A name that fits is returned as it is. A cut one ends in a hash of the
 * WHOLE name: two long names alike up to the cut must stay two names, or one page's index, another file's screen or
 * another icon's artwork is written over the first. Lower-case hex, so they differ on a case-insensitive disk too.
 */
export function fitName(name: string, max: number): string {
  if (name.length <= max) return name;
  let h = 0x811c9dc5; // FNV-1a, 32 bits: this module has no Node imports (it is inlined into the plugin)
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  const hash = (h >>> 0).toString(16).padStart(8, "0");
  return name.slice(0, Math.max(1, max - hash.length - 1)) + "_" + hash;
}

/** `<safe(name)>__<safe(id)>`. Only the name is ever cut: the id is read back (nodeIdFromStem). */
export function nodeStem(name: unknown, id: unknown): string {
  const tail = "__" + safe(id);
  return fitName(safe(name), MAX_STEM - tail.length) + tail;
}

/** A page's directory name under pages/, before pickPageDir's `_2` for two pages that share one. */
const pageDirName = (page: unknown): string => fitName(safe(page), MAX_PAGE_DIR);

/** A directory under pages/ and the page it holds. Read off disk by the bridge (export-indexes.ts); a directory whose
 *  page nothing says has neither `page` nor `pageId`. */
export interface KnownPageDir {
  dir: string;
  page?: string | null;
  pageId?: string | null;
  /** the keys of the Figma files its rows came from: page ids repeat across files */
  fileKeys?: readonly string[];
}
/** The page a directory is picked for. */
export interface PageIdentity { page?: string | null | undefined; pageId?: string | null | undefined; fileKey?: string | null | undefined }

// Whether `d` holds this page: the same pageId, whatever either is called now. Without an id on one side (an export
// from before page ids) the name decides. Two files' pages can share an id, so file keys that differ keep them apart;
// file NAMES do not, since a renamed file would then leave its pages behind in a second directory.
function holdsPage(d: KnownPageDir, p: PageIdentity): boolean {
  if (p.fileKey && d.fileKeys && d.fileKeys.length && d.fileKeys.indexOf(p.fileKey) < 0) return false;
  return p.pageId && d.pageId ? p.pageId === d.pageId : (p.page || "") === (d.page || "");
}

/**
 * The directory of one page: the one of its name's family (`<base>`, `<base>_2`, …) that already holds it, else the
 * first name of the family no other page has. safe() folds distinct names together ("Design System" / "Design/System",
 * every name in a non-Latin script of one length), two pages can have one name, and names that differ only by case are
 * one directory on a case-insensitive disk — each of these used to put a second page's index over the first's.
 */
export function pickPageDir(base: string, page: PageIdentity, known: readonly KnownPageDir[]): string {
  const low = base.toLowerCase();
  const inFamily = (dir: string): boolean => {
    const d = dir.toLowerCase();
    return d === low || (d.slice(0, low.length + 1) === low + "_" && /^[1-9]\d*$/.test(d.slice(low.length + 1)));
  };
  const owned = known.filter((d) => inFamily(d.dir) && holdsPage(d, page));
  const own = owned.filter((d) => !!d.pageId)[0] || owned[0]; // an id match before one by name alone
  if (own) return own.dir;
  const taken = new Set(known.map((d) => d.dir.toLowerCase()));
  if (!taken.has(low)) return base;
  let i = 2;
  while (taken.has(low + "_" + i)) i++;
  return base + "_" + i;
}

// The inverse of safe() over a node id. safe() folds both of an id's separators to "_" — the ":" inside
// each "<digits>:<digits>" pair and the ";" that chains an instance sublayer's path — so the inverse
// rebuilds them from the shape a Figma id has: a plain id is ONE pair ("12:34"); an instance-sublayer id
// (what a --node or --selection pull of a layer inside an instance files under) is "I" + the instance's
// pair + one pair per level below it, ";"-joined ("I12:34;56:78"), so never fewer than two pairs. Every
// other shape — an odd number count, a lone "I12_34", several pairs without the "I" — is no id the
// writers here put in a filename, and gives null.
const SAFE_NODE_ID_RE = /^(?:\d+_\d+|I\d+_\d+(?:_\d+_\d+)+)$/;

/** `12_34` -> "12:34", `I12_34_56_78` -> "I12:34;56:78"; null for anything safe() never makes of a node id. */
export function nodeIdFromSafe(safeId: string): string | null {
  if (!SAFE_NODE_ID_RE.test(safeId)) return null;
  // The shape is checked, so the numbers pair up left to right: each pair gets its ":", the "_" left
  // between pairs is the ";".
  return safeId.replace(/(\d+)_(\d+)/g, "$1:$2").replace(/_/g, ";");
}

/**
 * The node id a `<safe(name)>__<safe(id)>` stem (buildPageLayout's layer files, screenPaths' `base`) carries,
 * or null when it carries none. The split is at the LAST "__": a safe() name can hold "__" itself (or end in
 * "_"), a safe() id never does. Takes the stem only — a caller holding a file name drops its tail first.
 */
export function nodeIdFromStem(stem: unknown): string | null {
  const s = String(stem || "");
  const i = s.lastIndexOf("__");
  return i < 0 ? null : nodeIdFromSafe(s.slice(i + 2));
}

/**
 * The ONE stem a screen's files share, whichever pull shape wrote them: `<safe(name)>__<safe(id)>` ("layer" when the
 * layer has no name). The id makes it unique (two frames called `Popup` are two stems) and nodeIdFromStem reads it
 * back; the name is only for a person reading the tree (a very long one is cut, nodeStem). buildPageLayout's layer
 * files and screenPaths' `base` are both this.
 */
export function screenStem(name: unknown, id: unknown): string {
  return nodeStem(name || "layer", id);
}

// --------------------------------------------------------- title / texts
//
// The Figma LAYER name is not the name a user reads on screen: `positions ` (trailing space) IS "Jet
// Roles"; `Studio Configurations` IS "Guided Policies". A user who types the name they see gets
// nothing from the index unless the index also carries that visible title. It must come from the
// frame's OWN title slot, never from a sidebar/nav label drawn on every sibling screen ("Guided Policies"
// also appears as a `Sub titles` nav item on all three Optimization-management
// screens) — so the rule is: the first TEXT node inside a descendant literally named "Page Title",
// and ONLY that; anywhere else and we would rather carry no title than a wrong one.
// Every walker below skips a hidden CHILD (and so its subtree), never the node it was called on: `shown`.
const shown = (c: TextWalkNode | null | undefined): c is TextWalkNode => !!c && typeof c === "object" && !c.hidden;

export function firstByName(node: TextWalkNode | null | undefined, name: string): TextWalkNode | null {
  if (!node || typeof node !== "object") return null;
  if (node.name === name) return node;
  for (const c of node.children || []) {
    const found = shown(c) ? firstByName(c, name) : null;
    if (found) return found;
  }
  return null;
}

// Figma's own placeholder for an unbound TEXT override inside a component instance renders the
// literal string "Text" (verified in the real export: a `Page Title` instance's leading `Breadcrumb`
// child carries one, "Back to Employees" style nav trails do too) — never a real title, so it is
// excluded rather than trusted as "the first text we found".
export const PLACEHOLDER_TEXT: ReadonlySet<string> = new Set(["text", "label"]);

export function firstText(node: TextWalkNode | null | undefined): string | null {
  if (!node || typeof node !== "object") return null;
  if (node.type === "TEXT" && typeof node.text === "string") {
    const t = node.text.trim();
    if (t && !PLACEHOLDER_TEXT.has(t.toLowerCase())) return node.text;
  }
  for (const c of node.children || []) {
    const found = shown(c) ? firstText(c) : null;
    if (found) return found;
  }
  return null;
}

// Within the Page Title slot, the layer that actually carries the visible title is itself named
// "Title" (verified across all five real screens in the test export: `Page Title > Title(FRAME) >
// Title Side(FRAME) > Title(TEXT)`, sitting AFTER a `Breadcrumb`/back-link instance that comes first
// in reading order but carries only nav chrome and unbound placeholder text). Preferring the node
// literally named "Title" over "first TEXT in the subtree" is what keeps the breadcrumb from winning.
function firstNamedText(node: TextWalkNode | null | undefined, name: string): string | null {
  if (!node || typeof node !== "object") return null;
  if (node.type === "TEXT" && node.name === name && typeof node.text === "string" && node.text.trim()) {
    return node.text;
  }
  for (const c of node.children || []) {
    const found = shown(c) ? firstNamedText(c, name) : null;
    if (found) return found;
  }
  return null;
}

// The frame's own `Page Title`-shaped instance's text first (a value that is
// scoped to THIS frame, not repeated on every sibling), else the first TEXT node in the whole tree
// in reading order (placeholder text excluded either way). If nothing yields a non-empty string,
// return undefined — JSON.stringify drops an undefined value, so the row simply carries no `title`
// (never a guessed/wrong one).
export function deriveTitle(root: TextWalkNode | null | undefined): string | undefined {
  const slot = firstByName(root, "Page Title");
  if (slot) {
    const named = firstNamedText(slot, "Title");
    if (named) return named;
    const anyText = firstText(slot);
    if (anyText) return anyText;
  }
  const fallback = firstText(root);
  return fallback || undefined;
}

// The first N distinct, non-empty text strings in the tree, in reading order — a coarse fingerprint
// a text search (or a human eyeballing the index) can match against, independent of the layer name.
export function collectTexts(root: TextWalkNode | null | undefined, limit?: number): string[] {
  const n = limit || 8;
  const seen = new Set<string>();
  const out: string[] = [];
  (function walk(node: TextWalkNode | null | undefined, isRoot: boolean): void {
    if (!node || typeof node !== "object" || (node.hidden && !isRoot) || out.length >= n) return;
    if (node.type === "TEXT" && typeof node.text === "string") {
      const t = node.text.trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
    for (const c of node.children || []) {
      if (out.length >= n) break;
      walk(c, false);
    }
  })(root, true);
  return out;
}

// A page's build state: its identity, its directory, and the index rows collected for it.
interface PageBucket {
  page: string;
  pageId?: string;
  dir: string;
  index: string;
  entries: IndexRow[];
}

/**
 * @param layersDoc  the collector's layersDoc ({layers, index, ...manifest fields})
 * @param sep        path separator: "/" for real directories, "__" for flat download names
 * @param onDisk     the page directories an export already holds, so a page keeps its own and takes no other's
 *                   (none for a download, which starts from nothing)
 */
export function buildPageLayout(layersDoc: LayersDoc | null | undefined, sep: string, onDisk: readonly KnownPageDir[] = []): PageLayout {
  const doc: LayersDoc = layersDoc || {};
  const { layers, index, ...rest } = doc;
  // the index row carries the file's key too (mergeScreenIndex tells two files of one name apart by it)
  const rowSrc = doc.sourceFile ? { sourceFile: doc.sourceFile, ...(doc.sourceFileKey ? { sourceFileKey: doc.sourceFileKey } : {}) } : {};
  // Stamped like a row, and for the same reason: a later walk of other pages keeps them in the root index.
  const stamped = <T extends PageEntryStamp>(list: T[]): T[] => list.map((e) => ({ ...e, ...ifDefined("exportedAt", doc.exportedAt), ...rowSrc }));
  if (Array.isArray(rest.pageSettings)) rest.pageSettings = stamped(rest.pageSettings);
  if (Array.isArray(rest.measurements)) rest.measurements = stamped(rest.measurements);
  const join = (...parts: string[]): string => ["pages"].concat(parts).join(sep);
  const byPage = new Map<string, PageBucket>(); // page IDENTITY (id, or name pre-pageId) -> { dir, entries: [{...index[i], file}] }
  const pages: PageBucket[] = [];
  const layerFiles: Array<PageLayoutFile<LayerFile>> = [];
  // Every directory taken so far, each with its page: those on disk, then the ones this walk picks (pickPageDir).
  let known: KnownPageDir[] = onDisk.slice();
  (layers || []).forEach((l, i) => {
    const pageName = l.page || "(no page)";
    // Bucket on the page ID, not its name. Figma's Plugin API documents NO uniqueness constraint on
    // PageNode.name (it is just "the name that appears in the layers panel", user-editable), and two
    // pages really can both be called "Screens" — collect.ts's resolveOne refuses an ambiguous name
    // for that reason. Keyed by name, those two DISTINCT pages merged into one bucket: one dir, one
    // index listing both, and a pageDirs entry claiming a layer count for a page that doesn't exist
    // as one page in Figma. no second directory was made, because only one bucket was ever created.
    // Fall back to the name when pageId is absent so exports written before it still lay out.
    const key = l.pageId || "name:" + pageName;
    let bucket = byPage.get(key);
    if (!bucket) {
      // The DIRECTORY still comes from the name (dirs are for humans reading the tree); pickPageDir
      // suffixes the duplicate, exactly as it does for distinct names that fold alike.
      const identity: PageIdentity = { page: pageName, pageId: l.pageId, fileKey: doc.sourceFileKey };
      const dir = pickPageDir(pageDirName(pageName) || "page", identity, known);
      // The directory is this page's from here on: one without a page id would otherwise be taken again, by name, by a
      // second page of the same name.
      known = known.filter((d) => d.dir !== dir);
      known.push({ dir, page: pageName, pageId: l.pageId || null, ...(doc.sourceFileKey ? { fileKeys: [doc.sourceFileKey] } : {}) });
      // `index` is a POINTER, like every layer entry's `file`, not something the consumer reassembles
      // from `dir` — a consumer rebuilding `pages/<dir>/index.json` would be right on exactly one of
      // the two layouts. Emitting the real relative path on both makes the rule uniform: open
      // `<outDir>/<index>` verbatim, whichever layout you were handed.
      bucket = { page: pageName, ...ifDefined("pageId", l.pageId), dir, index: join(dir, "index.json"), entries: [] };
      byPage.set(key, bucket);
      pages.push(bucket);
    }
    const base = screenStem(l.name, l.id) + ".json";
    // layersDoc.sourceFile is stamped by write-out.ts's writeExport (from what figma-pull.ts
    // resolved the connected client to be) — carry it onto every per-layer file too, same field a
    // single-screen pull's writeScreen stamps, so doctor's exportSourceCounts() reads one field regardless
    // of which pull shape produced the screen.
    const src = layersDoc && layersDoc.sourceFile ? { sourceFile: layersDoc.sourceFile } : {};
    layerFiles.push({
      path: join(bucket.dir, base),
      data: { name: l.name, id: l.id, ...ifDefined("page", l.page), ...ifDefined("pageId", l.pageId), ...src, tree: l.tree, ...ifDefined("reference", l.reference), ...ifDefined("devResources", l.devResources) },
    });
    // title/texts come from THIS layer's own tree — computed here, once,
    // so both the per-page index and the root index (below) carry the same values for the same layer.
    const title = l.tree ? deriveTitle(l.tree) : undefined;
    const texts = l.tree ? collectTexts(l.tree) : undefined;
    const lost = l.tree ? unreadableIn([l.tree]).layers.length : 0;
    // The collector pushes `layers` and `index` in lockstep (collect.ts), so row i exists. If a
    // hand-built layersDoc ever runs short, the row is undefined and the entry is written without its
    // name/id, exactly as the spread of undefined always did. Object.assign (not a spread) because it
    // keeps that runtime while its typing (`{} & (Row | undefined) & …`) drops the undefined branch;
    // same keys, same order, same values as `{ ...row, title, texts, …, file }`. `exportedAt` is the walk's, on each row:
    // a later walk of another page keeps the row in the root index, under a stamp that is not this row's.
    bucket.entries.push(Object.assign({}, (index || [])[i], { title, texts, ...ifDefined("unreadable", lost || undefined), ...ifDefined("exportedAt", doc.exportedAt), ...rowSrc, file: join(bucket.dir, base) }));
  });
  // `pageId` is what makes two same-named entries tellable apart by a consumer — without it the only
  // difference between them would be the disambiguating "_2" on a directory name, which is a
  // filesystem artefact, not identity. Omitted (not null) on pre-pageId exports: JSON.stringify drops
  // an undefined value, so the field's ABSENCE means "this export predates page ids", not "no page".
  const pageDirs: PageDirEntry[] = pages.map((b) => ({ page: b.page, ...ifDefined("pageId", b.pageId), dir: b.dir, index: b.index, layers: b.entries.length }));
  // A consumer is told to read the ROOT index (extract/SKILL.md), not walk every pageDirs.index one
  // hop down — so the root carries the same per-screen rows the per-page index does,
  // flattened across every page. Additive: pageDirs keeps its own shape/consumers (doctor.ts et al).
  // Object.assign onto the rest-copy (not a fresh literal) keeps the established key order: the
  // manifest fields first, then pageDirs, then layers.
  const meta: PagesRootIndex = Object.assign(rest, { pageDirs, layers: pages.flatMap((b) => b.entries) });
  // The per-page index CONTENTS, not just its path — same reasoning as layerFiles. Both writers would
  // otherwise spell `{ page, layers: entries }` out themselves, which would put the one shape this module exists to
  // single-source back into two files; they only stringify and write.
  // Each page's flow starts, canvas background and redlines, by the same page identity the buckets use (each carries its
  // page's id; a pre-pageId bucket matches on the name).
  const ofPage = <T extends { page: string; pageId: string }>(list: T[] | undefined, b: PageBucket): T[] =>
    (Array.isArray(list) ? list : []).filter((e) => (b.pageId ? e.pageId === b.pageId : !e.pageId && e.page === b.page));
  // An empty list says "none", so a page whose redlines were not asked for, or could not be read (collect.ts), has no list.
  const manifest = doc.manifest || { reads: [], warnings: [] };
  const asked = Array.isArray(rest.measurements) || (manifest.reads || []).indexOf("measurements") >= 0;
  const measurementsOf = (b: PageBucket): Measurement[] | undefined =>
    asked && !(manifest.warnings || []).some((w) => w.indexOf("measurements unavailable for page '" + b.page + "': ") === 0) ? ofPage(rest.measurements, b) : undefined;
  const indexFiles: Array<PageLayoutFile<PageIndex>> = pages.map((b) => ({ path: b.index, data: { page: b.page, ...ifDefined("pageId", b.pageId), flows: ofPage(rest.flows, b), pageSettings: ofPage(rest.pageSettings, b), ...ifDefined("measurements", measurementsOf(b)), layers: b.entries } }));
  // `pages`/`byPage` stay BUILD STATE, deliberately not returned: the same page list is already public
  // as meta.pageDirs (dir + index + layer count), and returning a second view of it invited each writer
  // to pick a different one — three shapes to keep in sync for one list. Writers mkdir from pageDirs.
  return { meta, layerFiles, indexFiles, rootIndex: join("index.json") };
}


// ---------------------------------------------------------------- the single-screen twin
//
// A --node/--selection pull does not land FLAT as design/<Screen>.json, named from the layer alone. That
// would give a frame whose name ends in a space a file ending in `_`, let a second frame called `Popup`
// silently overwrite the first, and leave the pull's variable slice and its assets with nowhere
// per-screen to live — while a --page pull of the very same frame writes the nested layout above.
// Two layouts for one kind of content, and every downstream skill would have to know which one it was
// looking at.
//
// So a screen files into the SAME tree: pages/<PageDir>/<Name>__<id>.json, with its token slice and
// its asset index as siblings. The difference from buildPageLayout is arrival, not shape — a page
// pull writes every layer at once and can compute its index in one pass, whereas screens accumulate
// one pull at a time, so the indexes here MERGE with whatever is already on disk (mergeScreenIndex
// below). The caller supplies the previous index; this module stays pure.
//
// `id` in the filename is the frame's own node id, which is what makes two same-named frames
// distinguishable — the same reason buildPageLayout suffixes its layer files.
export const NO_PAGE_DIR = "_unfiled";

/** Where a page/node identity can sit on the single-screen result screenPaths is handed. `nodes` is the screen doc's
 *  node list: its first node is the root, whose id stands in for a reply that carries no nodeId. */
interface ScreenIdentity {
  page?: string;
  pageId?: string;
  nodeId?: string;
  nodes?: ReadonlyArray<{ id?: string } | null | undefined>;
}

/**
 * What screenPaths reads: the plugin's single-screen result (`{screenName, screen: ScreenExport, …}`,
 * whose `screen` carries the page/node identity) or a bare screen doc carrying it at top level. On a
 * ScreenExport itself `screen` is the human label string — which has no identity fields, exactly as
 * `"label".page` is undefined in plain JS.
 */
export interface ScreenPathsInput extends ScreenIdentity {
  screenName?: string;
  screen?: string | ScreenIdentity;
}

/** Where ONE single-screen export's files land. The node id is part of the base name because a frame
 *  NAME does not identify a frame — two frames called `Popup` on one page are two screens. */
export interface ScreenPaths {
  /** The page's display name, or null on an export written before page identity was emitted. */
  page: string | null;
  pageId: string | null;
  nodeId: string | null;
  /** The sanitised page directory under pages/ (`_unfiled` when the page is unknown). */
  dir: string;
  /** `<safeName>__<safeNodeId>` — the stem every sibling file below shares. */
  base: string;
  screen: string;
  variables: string;
  assets: string;
  index: string;
  rootIndex: string;
}

/** `pick`: the page directories already on disk and the Figma file's key, so the page keeps its own directory and takes
 *  no other's (pickPageDir). Without it the directory is the page's name alone. */
export function screenPaths(screenDoc: ScreenPathsInput, sep: string, pick?: { onDisk: readonly KnownPageDir[]; fileKey?: string | undefined }): ScreenPaths {
  const join = (...parts: string[]): string => ["pages"].concat(parts).join(sep);
  const inner = screenDoc.screen && typeof screenDoc.screen === "object" ? screenDoc.screen : undefined;
  const page = screenDoc.page || (inner && inner.page);
  const pageId = screenDoc.pageId || (inner && inner.pageId);
  // An export written before the plugin emitted page identity still has to land somewhere, and
  // somewhere PREDICTABLE — a bucket named for what it is beats inventing a page that was never read.
  const base0 = page ? pageDirName(page) : NO_PAGE_DIR;
  const dir = pick ? pickPageDir(base0, { page, pageId, fileKey: pick.fileKey }, pick.onDisk) : base0;
  // The root node's id when the reply names none: the index row (write-out.ts writeScreen) is keyed on that same id,
  // so the file's stem and its row always name one node.
  const root = inner && inner.nodes ? inner.nodes[0] : undefined;
  const nodeId = screenDoc.nodeId || (inner && inner.nodeId) || (root && typeof root.id === "string" ? root.id : undefined);
  const base = nodeId ? screenStem(screenDoc.screenName, nodeId) : fitName(safe(screenDoc.screenName || "screen"), MAX_STEM);
  return {
    page: page || null,
    pageId: pageId || null,
    nodeId: nodeId || null,
    dir,
    base,
    screen: join(dir, base + ".json"),
    variables: join(dir, base + ".vars.json"),
    assets: join(dir, base + ".assets.json"),
    index: join(dir, "index.json"),
    rootIndex: join("index.json"),
  };
}

// Merge one screen's entry into a page index (or the root index's pageDirs), keyed on the FILE path —
// which is unique per (page, name, node id) by construction, so re-pulling the same frame replaces its
// row instead of appending a duplicate, and pulling a different frame with the same name adds one — and
// on the node id within one Figma file, so re-pulling a renamed frame replaces its old row too.
//
// `prev` is whatever is on disk (read back as untyped JSON — possibly written by an older version, or
// hand-edited), so it is narrowed, never trusted: rows already there are carried through as `unknown`.
// Only the row THIS pull adds is typed.

/** One single-screen row (write-out.ts writeScreen `entry`): an IndexRow whose page identity is
 *  `null` on an unfiled screen (screenPaths' `page`/`pageId`), not absent. */
export type ScreenIndexRow = Omit<IndexRow, "page" | "pageId"> & { page?: string | null; pageId?: string | null };

/** A page's index.json after a merge: the typed identity, the carried-through rows, and any other
 *  field the previous index held (kept verbatim). */
export interface MergedPageIndex {
  [field: string]: unknown;
  page: string | null | undefined;
  pageId: string | null | undefined;
  layers: unknown[];
}

/** pages/index.json after a single-screen merge (see mergeRootIndex). */
export interface MergedRootIndex {
  [field: string]: unknown;
  pageDirs: unknown[];
  layers?: unknown[];
}

// Not json-util's isRecord: an array counts here, so a previous index that is an array is merged over (its
// elements land on the result under their indices) instead of being replaced by {}.
const isObjectLike = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";

// Keeps a previous row unless it is the one being replaced: the same file, or the same node of the same Figma file
// under another name — a frame renamed in Figma and pulled again lands in a new file, and its old row would leave
// two rows with one id, which a lookup by id can never resolve. Node ids repeat across Figma files, so:
//   - two rows that both name their Figma file are one node only when they name the same one: when both carry a
//     sourceFileKey the key decides (a file renamed in Figma keeps its key; two files can share a name), otherwise
//     the same sourceFile (a file name);
//   - a row without a sourceFile (pulled before rows were stamped) is replaced by a stamped pull of the same pageId,
//     whatever the page is called now — a page renamed in Figma since keeps its id. Page ids repeat across files too
//     (every file's first page is 0:1), so an unstamped row can be dropped for a pull of another file; that risk is
//     taken for unstamped rows only, which a stamped re-pull of their own file would otherwise never replace;
//   - two rows of which the incoming one is unstamped are one node only when both name the same page: the same pageId
//     and the same page name.
// Beside an unstamped row, or for an unstamped incoming row, no pageId on the incoming row keeps the row. A truthy non-object has no `.file`, so it is kept.
const samePage = (l: Record<string, unknown>, entry: Pick<ScreenIndexRow, "page" | "pageId">): boolean =>
  !!entry.pageId && l.pageId === entry.pageId && (l.page ?? null) === (entry.page ?? null);
export const sameFigmaFile = (l: Record<string, unknown>, entry: Pick<ScreenIndexRow, "page" | "pageId" | "sourceFile" | "sourceFileKey">): boolean => {
  if (l.sourceFile && entry.sourceFile) {
    return l.sourceFileKey && entry.sourceFileKey ? l.sourceFileKey === entry.sourceFileKey : l.sourceFile === entry.sourceFile;
  }
  if (entry.sourceFile) return !!entry.pageId && l.pageId === entry.pageId;
  return samePage(l, entry);
};
const notSameRow = (entry: ScreenIndexRow) => (l: unknown): boolean => {
  if (!isObjectLike(l)) return !!l;
  if (l.file === entry.file) return false;
  if (l.id !== entry.id) return true;
  return !sameFigmaFile(l, entry);
};

/** Whether the index row `older` is the screen `newer` names — the row a merge of `newer` replaces (the rules above).
 *  The one identity every reader of the indexes merges rows by (export-reader.ts). */
export const sameScreenRow = (older: unknown, newer: ScreenIndexRow): boolean => isObjectLike(older) && !notSameRow(newer)(older);

export function mergeScreenIndex(prev: unknown, entry: ScreenIndexRow): MergedPageIndex {
  const base: Record<string, unknown> = isObjectLike(prev) ? prev : {};
  const layers: unknown[] = Array.isArray(base.layers) ? base.layers.filter(notSameRow(entry)) : [];
  layers.push(entry);
  return Object.assign({}, base, { page: entry.page, pageId: entry.pageId, layers });
}

// The root pages/index.json is the ONE entry point a consumer opens without knowing which pull shape
// produced the tree: it lists every page directory, whether that page arrived as a whole-page sweep
// or as single screens pulled one at a time.
// `entry` is the SAME row shape a full-page pull puts in meta.layers (name, id, title, texts, file,
// …) — so the root index looks identical to a consumer regardless of which pull shape produced it
// (the root is the ONE file every skill is told to read).
export function mergeRootIndex(prev: unknown, paths: ScreenPaths, layerCount: number, entry?: ScreenIndexRow): MergedRootIndex {
  const base: Record<string, unknown> = isObjectLike(prev) ? prev : {};
  const pageDirs: unknown[] = Array.isArray(base.pageDirs)
    ? base.pageDirs.filter((p: unknown) => (isObjectLike(p) ? p.dir !== paths.dir : !!p))
    : [];
  pageDirs.push({ page: paths.page, pageId: paths.pageId, dir: paths.dir, index: paths.index, layers: layerCount });
  const result: MergedRootIndex = Object.assign({}, base, { pageDirs });
  if (entry) {
    const layers: unknown[] = Array.isArray(base.layers) ? base.layers.filter(notSameRow(entry)) : [];
    layers.push(entry);
    result.layers = layers;
  }
  return result;
}

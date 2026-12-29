// Collectors (return data; shared by manual export AND the bridge). Each claims the run it reads into (run.ts
// claimRun — a fresh context, so there is nothing to reset), fixes its read options on it, walks the requested
// scope, and returns the compact screen/layer/design-system docs.
import type {
  IrNode, ScreenExport, Manifest, Measurement as IrMeasurement, DevResource as IrDevResource,
  PageSettings, PrototypeFlow, LayersDoc, LayersDocLayer, LayersDocIndexRow, RootParent,
} from "../../bridge/src/doc-types.ts";
import { safe, errMsg, exportedAt, nonEmpty, isList, readOr, round, solidHex } from "./util";
// Figma URLs carry `123-456`, the API wants `123:456`. bridge/src/node-id.ts is "the ONE place that knows
// what a node id looks like and how it hides in a Figma URL" — esbuild inlines that dependency-free
// module into the plugin bundle exactly as it does pages-layout.ts, so the plugin uses the SAME parser
// as the bridge front-ends instead of a weaker replace(/-/g,":") that accepted less (no URLs, no
// percent-encoding, no nested-instance paths). toNodeId is its LENIENT entry point: a shape node-id.ts
// doesn't recognise passes through and keeps working rather than becoming a new hard failure
// — the caller's own "node not found" error is the better message either way.
import { nearestNames } from "../../bridge/src/name-match.ts";
import { toNodeId } from "../../bridge/src/node-id.ts";
import { ifDefined } from "../../bridge/src/json-util.ts";
// NodeSummary is the bridge's own row type (commands.ts), not a copy: a field added there reaches summarize() here.
import { NO_NODE_ID, type ListPagesArgs, type NodeSummary } from "../../bridge/src/commands.ts";
import { deriveTitle, firstText, collectTexts, PLACEHOLDER_TEXT, type TextWalkNode } from "../../bridge/src/pages-layout.ts";
import { loadAllPages } from "./state";
import { type Asset, type Run, claimRun, manifestOf, run } from "./run";
import { checkCancelled, enterPage, progress } from "./progress";
import type { ReadOptName } from "../../bridge/src/read-opts.ts";
import { MARKED_KINDS, serialize } from "./serialize";
import { collectReference, devResources, referenceScale } from "./assets";
import { simplifyFills } from "./paint";
import { type BuiltDesignSystem, buildDesignSystem } from "./components";
import { type VariablesDump, dumpVariables, noteModeNames, resolvedModes } from "./variables";

// ---------------------------------------------------------------- what the collectors return
// The envelopes around the documented docs (doc-types.ts): subtypes of the per-command replies in
// bridge/src/commands.ts that write-out.ts receives, the UI's download path unpacks (main.ts), and
// test/harness.ts asserts on.

/** collectSelection / collectNode: the screen doc + its sibling variables dump + the run's assets.
 *  page/pageId/nodeId are repeated at the top level (see screenResult). */
export interface ScreenResult {
  screenName: string;
  screen: ScreenExport & { manifest: Manifest };
  variables: VariablesDump;
  assets: Asset[];
  page?: string;
  pageId?: string;
  nodeId?: string;
}
/** collectFull: the design system, the page-walk layers doc pages-layout.ts splits, and the assets. */
export interface FullResult { designSystem: BuiltDesignSystem; layersDoc: LayersDoc; assets: Asset[] }
/** collectDesignSystemOnly / collectLibraryFile. */
export interface DesignSystemResult { designSystem: BuiltDesignSystem }
/** collectScreenshot: one node's reference PNG (its path; the bytes ride in `assets`), plus the node's
 *  size and the scale the PNG was rendered at (`w`/`h` absent only for a node with no size). */
export interface ScreenshotResult { id: string; name: string; type: string; w?: number; h?: number; scale: number; reference: string; manifest: Manifest; assets: Asset[] }
// summarize() emits commands.ts NodeSummary — the ONLY shape the cheap index reads emit: structure, never an export.
export interface PageListing { name: string; id: string; current?: true; unreadable?: true; frames?: NodeSummary[] }
export interface ListPagesResult {
  exportedAt: string; file: string; depth: 1 | 2; pages: PageListing[];
  manifest: { pages: number; frames?: number; warnings: string[] };
}
export interface ListChildrenResult {
  exportedAt: string; id: string; name: string; type: string; children: NodeSummary[];
  manifest: { children: number; warnings: string[] };
}

// The read options are NOT restated here: they come from bridge/src/read-opts.ts's ReadOptName, the same
// registry the CLI flag table and the MCP tool schema derive from. Only the options this entrypoint
// owns (scope selection) are spelled out below.
export interface CollectOpts extends Partial<Record<ReadOptName, boolean>> {
  allPages?: boolean;
  /** Export specific page(s) by id or name instead of the current page. Repeatable. Ignored when
   *  allPages is set. Resolution is id -> exact name -> unique case-insensitive name, and an
   *  ambiguous or unknown selector THROWS with the available pages listed (never picks one). */
  page?: string | string[];
}

// Serialize one exported root plus ALL its per-root enrichment: a reference PNG, Dev-Mode resource
// links, and the effective variable modes. These are independent single-node reads, so run them
// concurrently once the tree is known exportable — gated on `tree` so a hidden/dropped node never
// emits a stray reference asset. Keeping every root-only read here (rather than a `depth === 0`
// branch inside the recursive serializer) means "computed once per exported root" has ONE home.
// Callers attach ref/dev where their own doc shape wants them (inline vs sibling fields).
// `underHidden`: the root sits under a hidden ancestor (hiddenAncestor below) — page-walk roots are a
// page's own children, so only the node/selection collectors ever pass it.
async function serializeWithRefs(node: SceneNode, underHidden?: boolean): Promise<{ tree: IrNode | null; ref?: string; dev?: IrDevResource[] }> {
  await noteModeNames(node);
  const tree = await serialize(node, 0, undefined, underHidden);
  if (!tree) return { tree: null };
  // A root that is only a stub still gets its picture when Figma can render it: the one thing left to look at.
  const [ref, dev, modes] = await Promise.all([rootRead(tree, "reference image", () => collectReference(node)), rootRead(tree, "dev resources", () => devResources(node)),
    tree.unreadable === undefined ? rootRead(tree, "effective variable modes (`resolvedModes`)", () => resolvedModes(node)) : undefined]);
  checkCancelled(); // a cancel during the render above: with this the last root, nothing after it would ask
  if (modes) tree.resolvedModes = modes;
  return { tree, ...ifDefined("ref", ref || undefined), ...ifDefined("dev", dev || undefined) };
}

// One of a root's side reads: a failure is warned with the root's name and costs that read only, not the pull.
async function rootRead<T>(tree: IrNode, what: string, read: () => Promise<T | undefined>): Promise<T | undefined> {
  try {
    return await read();
  } catch (e) {
    checkCancelled();
    run().warnKind(what + " unavailable", tree.name + " (" + tree.id + "): " + errMsg(e));
    return undefined;
  }
}

// Is any ANCESTOR of this root hidden? Walked once per root, up to its page: a frame pulled by id out
// of a hidden panel is just as unrendered as the panel, and serialize() only sees downward from the
// root. `parent` is a synchronous read under dynamic-page access (the node's page is loaded).
function hiddenAncestor(node: BaseNode): boolean {
  for (let p = node.parent; p && p.type !== "PAGE" && p.type !== "DOCUMENT"; p = p.parent) {
    if ("visible" in p && p.visible === false) return true;
  }
  return false;
}

// What holds a root in the file, which a pull of that one layer does not carry. Without it nobody reading two pulls could
// tell a move on the canvas from a move inside a frame that was not pulled (screen-diff.ts): both only change the root's x/y.
//   `space`: a group or a boolean operation places its layers in what holds IT, so the root's x/y are measured there.
//   `auto`:  that holder's auto layout places the root, so its x/y follow from its neighbours.
//   `index`: with `auto`, the root's place among that holder's layers (0 is the first).
//   `faded`: a layer above the root is at 0% opacity, so nothing in the root shows (and Figma gives no SVG for its vectors).
// Walked once per root, up to its page (`parent` is a synchronous read: the node's page is loaded).
function rootParent(node: SceneNode): RootParent | undefined {
  const p = node.parent;
  if (!p) return undefined;
  const out: RootParent = { id: p.id, type: p.type, name: p.name };
  // `placed`: the layer `space` itself places — the root, or the outermost group around it, whose own setting decides
  // whether the auto layout places it or it is laid over at its own x/y.
  let space: BaseNode | null = p, placed: BaseNode = node;
  while (space && (space.type === "GROUP" || space.type === "BOOLEAN_OPERATION")) { placed = space; space = space.parent; }
  if (space && space !== p) out.space = { id: space.id, type: space.type, name: space.name };
  const absolute = "layoutPositioning" in placed && placed.layoutPositioning === "ABSOLUTE";
  if (space && "layoutMode" in space && space.layoutMode !== "NONE" && !absolute) {
    out.auto = true;
    // its place in that layer's order: a reorder moves it as a neighbour's resize does, and only this tells the two apart
    const at = "children" in space ? space.children.findIndex((c) => c.id === placed.id) : -1;
    if (at >= 0) out.index = at;
  }
  for (let a: BaseNode | null = p; a && a.type !== "PAGE" && a.type !== "DOCUMENT"; a = a.parent) {
    if ("opacity" in a && a.opacity === 0) { out.faded = true; break; }
  }
  return out;
}

// Serialize a root and attach the enrichment inline (the shape both single-scope collectors want).
// A root that is hidden itself or sits under a hidden ancestor (a frame pulled by id out of a hidden panel)
// exports as usual, but none of its graphics is rendered (`assetSkipped:"hidden"`) and Figma may render
// its reference blank — the root itself carries no flag for an ancestor, so the pull says so.
async function rootTree(r: Run, node: SceneNode): Promise<IrNode | null> {
  // Guarded: a layer Figma will not read is serialize()'s to report, as a stub, never a reason to fail here.
  const self = readOr(() => "visible" in node && node.visible === false, false);
  const underHidden = readOr(() => hiddenAncestor(node), false);
  if (self || underHidden) {
    r.warn("'" + readOr(() => node.name, "(unnamed)") + "' (" + node.id + ") is hidden " + (self ? "itself" : "under a hidden ancestor") +
      " — its graphics are not exported (assetSkipped:\"hidden\") and its reference image may be blank");
  }
  // As for a hidden one: a root nobody can see (its own 0%, or that of a layer above it) is pulled whole, and the pull says
  // why its vectors have no file and its picture shows nothing. Not said twice for a root that is hidden as well.
  const parent = readOr(() => rootParent(node), undefined);
  const clear = readOr(() => "opacity" in node && node.opacity === 0, false);
  if (!self && !underHidden && (clear || (parent && parent.faded))) {
    r.warn("'" + readOr(() => node.name, "(unnamed)") + "' (" + node.id + ") is at 0% opacity " + (clear ? "itself" : "through a layer above it") +
      " — Figma gives no SVG for its vectors (their outlines are kept as `geometry`) and its reference image may be blank");
  }
  const { tree, ref, dev } = await serializeWithRefs(node, underHidden);
  if (!tree) return null;
  if (parent) tree.parent = parent;
  if (ref) tree.reference = ref;
  if (dev) tree.devResources = dev;
  return tree;
}

// Assemble the screen doc + sibling docs shared by collectSelection and collectNode. One place owns
// the screen-doc contract, so a new per-run field can't be added to one collector and missed on the
// other (which is how `measurements` nearly shipped half-wired).
// `title` is the human screen label; `fileBase` is what the output filename derives from — a
// multi-frame selection is titled "selection" but still files under its first frame's name.
// `origin` is the node's ADDRESS in the file — the owning page and the root node id. Without it a
// single-screen export could only ever be filed flat under its layer name, which is how two frames
// both called "Popup" silently overwrote each other and why a --node pull could not join the pages/
// layout a --page pull writes. pageId (not the page NAME) is the identity:
// PageNode.name is user-editable and the Plugin API documents no uniqueness constraint on it.
async function screenResult(r: Run, title: string, fileBase: string, nodes: IrNode[], origin?: { page: PageNode | null; nodeId?: string }): Promise<ScreenResult> {
  // The variable dump runs first: a lookup that first fails there warns into the run, and the manifest is a
  // snapshot of the run's warnings — taken before the dump, it would miss them.
  const variables = await dumpVariables();
  const page = origin && origin.page;
  // What the screen sits on: its page's canvas and prototype backgrounds, by pageBackground's rule (#391). A page walk
  // files them in the index (`pageSettings`); a screen pulled alone had them nowhere. Before the manifest, for the warning.
  let pageBg: Pick<PageSettings, "background" | "prototypeBackground"> | undefined;
  if (page) {
    try { pageBg = await pageBackground(page); } catch (e) { r.warn("page background unavailable for page '" + readOr(() => page.name, "(unnamed)") + "': " + errMsg(e)); }
  }
  checkCancelled(); // the last point before the doc is delivered
  const screen: ScreenResult["screen"] = { exportedAt: exportedAt(), screen: title, nodes, manifest: manifestOf(r) };
  if (page) { screen.page = page.name; screen.pageId = page.id; }
  if (pageBg) screen.pageSettings = pageBg;
  if (origin && origin.nodeId) screen.nodeId = origin.nodeId;
  // From the page the screen is ON, which a read by id never makes current (collectNodeTree).
  const measurements = collectMeasurements(r, page ? [page] : undefined);
  if (measurements) screen.measurements = measurements;
  // Repeated at the TOP level as well as inside `screen`: write-out.ts routes the file into
  // pages/<page>/ before it has a reason to open the screen doc, and the MCP path hands the same
  // envelope to a caller that may never write to disk at all.
  const out: ScreenResult = { screenName: safe(fileBase), screen, variables, assets: r.assets.slice() };
  if (page) { out.page = page.name; out.pageId = page.id; }
  if (origin && origin.nodeId) out.nodeId = origin.nodeId;
  return out;
}

// A node's STRUCTURAL summary — the only shape the cheap index tools emit (id/name/type/size), shared
// by listPages and listChildren so a new field can't be added to one index and missed on the other.
// PageNode is admitted because listChildren on the DOCUMENT node lists pages; pages have neither a
// size nor `visible`, which the `in` checks below already handle.
// `childCount` is the `.length` of the children array — the one extra read, and the cheapest signal
// that tells two same-name, same-size frames apart. A page that is not loaded throws on `.children`:
// the count is then simply omitted (its loader already warned).
function summarize(nd: SceneNode | PageNode): NodeSummary {
  const o: NodeSummary = { name: nd.name, id: nd.id, type: nd.type };
  if ("width" in nd) { o.w = Math.round(nd.width); o.h = Math.round(nd.height); }
  if ("visible" in nd && nd.visible === false) o.hidden = true;
  if ("children" in nd) {
    try {
      o.childCount = nd.children.length;
    } catch (e) { /* unreadable page — see above */ }
  }
  return o;
}

// Rows of one listing that share (name, w, h): the case where an agent cannot tell which frame is
// which (four "Screen" frames, all 1440×1236). Keyed only for rows that HAVE a size — a page has none.
function collisionGroups(rows: ReadonlyArray<NodeSummary>): NodeSummary[][] {
  const by = new Map<string, NodeSummary[]>();
  for (const r of rows) {
    if (typeof r.w !== "number") continue;
    const k = JSON.stringify([r.name, r.w, r.h]);
    const g = by.get(k);
    if (g) g.push(r);
    else by.set(k, [r]);
  }
  return Array.from(by.values()).filter((g) => g.length > 1);
}
/** How many rows of one name a note gives the ids of: the listing has them all. */
const MAX_NAMED_IDS = 20;
function collisionNote(g: ReadonlyArray<NodeSummary>, what: string, tellBy: string): string {
  const first = g[0];
  const name = first ? first.name : "";
  const size = first ? first.w + "×" + first.h : "";
  return g.length + " " + what + " share name '" + name + "' and size " + size + " — told apart by " + tellBy +
    "; when those match too, `dtwin screenshot <id> --scale 0.25` each (" + g.slice(0, MAX_NAMED_IDS).map((r) => r.id).join(", ") +
    (g.length > MAX_NAMED_IDS ? ", … and " + (g.length - MAX_NAMED_IDS) + " more rows with that name and size in this listing" : "") + ")";
}

// The title preview for a colliding row: the SAME rule the pages/ index uses (pages-layout deriveTitle —
// "Page Title" slot first, else the first visible TEXT, hidden subtrees skipped), run over the live
// node instead of an exported tree. The adapter is lazy — a node's children are wrapped one at a time,
// only as a walker reaches them, and memoised so deriveTitle's second pass re-reads nothing — and every
// node a walker VISITS counts toward TITLE_VISIT_CAP. The cap is PER SEARCH: the "Page Title"
// slot search walks the whole tree, so when it runs out, the first-text fallback still gets its own
// budget — a frame of 6000 cells whose first TEXT is its heading keeps that title. Only when the
// fallback runs out too does the row carry none (and the listing says so).
const TITLE_VISIT_CAP = 5000;
class TitleCapReached extends Error {}
// The listing-wide TITLE budget ran out mid-walk: the row gets no title, and neither does
// any colliding row after it. Not a TitleCapReached, so titleOf's first-text fallback does not retry it.
class TitleListingSpent extends Error {}
// A walk's visit budget. HARD (titleOf): past `cap` the walk throws TitleCapReached. SOFT (distinctTexts):
// past `cap` every child iterator just ends, so the walker returns what it found so far and `capped`
// says the result is partial. `listing`: the ONE budget a whole listing shares, charged only for a node
// no walk of this row has read yet (a fresh Plugin API read — titleOf's nodes are memoised and cost
// distinctTexts nothing). Once spent, a SOFT walk's every later step ends; a HARD (title) walk throws
// TitleListingSpent. Both walks always have one: without it the row count (listChildren's children of one
// node, listPages' frames across pages) would multiply the per-row cap.
interface ListingBudget { reads: number; readonly cap: number; spent?: boolean }
interface VisitBudget { visits: number; readonly cap: number; readonly soft?: boolean; capped?: boolean; readonly listing?: ListingBudget }
function spend(b: VisitBudget, fresh: boolean): boolean {
  if (b.listing && b.listing.spent) {
    if (!b.soft) throw new TitleListingSpent();
    return false;
  }
  if (++b.visits > b.cap) {
    if (!b.soft) throw new TitleCapReached();
    b.capped = true;
    return false;
  }
  if (fresh && b.listing && ++b.listing.reads > b.listing.cap) {
    b.listing.spent = true;
    if (!b.soft) throw new TitleListingSpent();
    return false;
  }
  return true;
}
// The budget a row's walks charge: titleOf sets a hard one, distinctTexts then swaps in a soft one over
// the SAME adapter tree (so the nodes titleOf already wrapped are not read again).
interface WalkRef { budget: VisitBudget }
interface RowWalk { root: TextWalkNode; ref: WalkRef }
// The lazy live-node adapter every walker over a live node shares (titleOf, distinctTexts).
function liveWalkNode(n: SceneNode | PageNode, ref: WalkRef): TextWalkNode {
  let src: ReadonlyArray<SceneNode> | undefined;
  const kids: TextWalkNode[] = [];
  const children: Iterable<TextWalkNode> = {
    [Symbol.iterator]: (): Iterator<TextWalkNode> => {
      let i = 0;
      return {
        next: (): IteratorResult<TextWalkNode> => {
          if (!src) src = "children" in n ? n.children : [];
          const c = src[i];
          if (!c || !spend(ref.budget, !kids[i])) return { done: true, value: undefined };
          const w = kids[i] || (kids[i] = liveWalkNode(c, ref));
          i++;
          return { done: false, value: w };
        },
      };
    },
  };
  return {
    name: n.name,
    type: n.type,
    hidden: "visible" in n && n.visible === false,
    get text() { return n.type === "TEXT" ? n.characters : ""; }, // read only when a walker hits a TEXT
    children,
  };
}
function rowWalk(node: SceneNode | PageNode): RowWalk {
  const ref: WalkRef = { budget: { visits: 0, cap: TITLE_VISIT_CAP } };
  return { root: liveWalkNode(node, ref), ref };
}
function titleOf(w: RowWalk, listing: ListingBudget): string | undefined {
  w.ref.budget = { visits: 1, cap: TITLE_VISIT_CAP, listing }; // the root counts
  try {
    return deriveTitle(w.root);
  } catch (e) {
    if (!(e instanceof TitleCapReached)) throw e;
  }
  w.ref.budget.visits = 1; // the root, again
  return firstText(w.root) || undefined; // throws TitleCapReached again only past the fallback's own budget
}

// Rows of one collision group whose titles do not tell them apart (a missing title counts as a
// match) each get `distinctTexts` — ≤ 3 visible texts that row shows and its twins do not: first the
// texts NO other row of the group has (U), then those not shared by EVERY row (N∖U), reading order
// within each, whitespace (line breaks too) collapsed to one space, each cut to 60 chars; omitted when
// empty. Same pages-layout walk as the index's `texts` (collectTexts, placeholders dropped) over the
// SAME lazy adapter titleOf walked, under a SOFT cap per row — a frame past it gets a partial list (and
// a warning), never an error — and ONE budget for the whole listing (DISTINCT_TEXT_LISTING_READS fresh
// node reads): a row the budget runs out on, and every row after it, gets none (listChildren warns
// once). A row it never read is left out of its twins' comparison. The unique texts sit deep — behind
// the chrome every twin repeats — so a first-N preview would not do.
const DISTINCT_TEXTS = 3;
const DISTINCT_TEXT_CHARS = 60;
const DISTINCT_TEXT_SCAN = 200;
const DISTINCT_TEXT_LISTING_READS = 20000;
const oneLine = (t: string): string => t.replace(/\s+/g, " ").trim();
function titlesTellApart(g: ReadonlyArray<NodeSummary>): boolean {
  const titles = g.map((r) => r.title);
  return titles.every((t) => !!t) && new Set(titles).size === g.length;
}
// Returns the ids of the rows the listing budget left without `distinctTexts`. When ANY row of the group was cut
// off or never read, NO row of the group gets them — "a text only this row shows" cannot be claimed against twins
// that were not read in full.
function addDistinctTexts(g: ReadonlyArray<NodeSummary>, walks: ReadonlyMap<string, RowWalk>, listing: ListingBudget, sink: (m: string) => void): string[] {
  let skipped = 0;
  // undefined = never read (the listing budget had run out); `cut` = read in part, then the budget ran out.
  const textsOf = g.map((row): { texts: Set<string>; cut: boolean } | undefined => {
    const w = walks.get(row.id);
    if (!w) return { texts: new Set(), cut: false };
    if (listing.spent) { skipped++; return undefined; }
    const budget: VisitBudget = { visits: 1, cap: TITLE_VISIT_CAP, soft: true, listing };
    w.ref.budget = budget;
    const texts = collectTexts(w.root, DISTINCT_TEXT_SCAN).map(oneLine).filter((t) => t && !PLACEHOLDER_TEXT.has(t.toLowerCase()));
    if (listing.spent) { skipped++; return { texts: new Set(texts), cut: true }; }
    if (budget.capped) sink("`distinctTexts` for '" + row.name + "' (" + row.id + ") read only its first " + TITLE_VISIT_CAP + " nodes");
    return { texts: new Set(texts), cut: false };
  });
  if (skipped) return g.filter((row) => walks.has(row.id)).map((row) => row.id);
  g.forEach((row, i) => {
    const mine = textsOf[i];
    if (!mine || mine.cut) return;
    const others = textsOf.filter((o, j): o is { texts: Set<string>; cut: boolean } => j !== i && !!o).map((o) => o.texts);
    const unique: string[] = [];
    const notCommon: string[] = [];
    for (const t of mine.texts) {
      if (others.every((o) => !o.has(t))) unique.push(t);
      else if (others.some((o) => !o.has(t))) notCommon.push(t);
    }
    const picked = unique.concat(notCommon).slice(0, DISTINCT_TEXTS).map((t) => Array.from(t).slice(0, DISTINCT_TEXT_CHARS).join("")); // by code point: never half an emoji
    if (picked.length) row.distinctTexts = picked;
  });
  return [];
}

// Tell one listing's colliding rows apart — shared by listChildren and listPages depth 2 so the two indexes
// cannot drift. `title` ONLY where it is needed (rows sharing name + size), `distinctTexts` only where the
// titles do not already tell a group apart: the cost (a walk per row) stays bounded to the ambiguous case.
// `nodes` are the live nodes the rows were summarized from; `note` is the per-group collision warning.
// The caller owns `b` — one per listing (across pages for listPages) — and reports its skipped ids once
// via skippedNotes. `b.titles` caps the title walks' fresh reads for the whole listing.
interface CollisionBudgets { readonly distinct: ListingBudget; readonly titles: ListingBudget; readonly noDistinct: string[]; readonly noTitle: string[] }
function newCollisionBudgets(): CollisionBudgets {
  return { distinct: { reads: 0, cap: DISTINCT_TEXT_LISTING_READS }, titles: { reads: 0, cap: TITLE_LISTING_READS }, noDistinct: [], noTitle: [] };
}
// The listing-wide cap on title-walk reads: with it and the distinctTexts budget, `dtwin list` and `dtwin list children`
// each read at most ~40000 nodes below the rows they list, however many colliding rows (or pages) there are.
const TITLE_LISTING_READS = 20000;
function tellCollisionsApart(rows: ReadonlyArray<NodeSummary>, nodes: ReadonlyArray<SceneNode | PageNode>, b: CollisionBudgets,
  sink: (m: string) => void, note: (g: ReadonlyArray<NodeSummary>) => string): void {
  for (const g of collisionGroups(rows)) {
    const walks = new Map<string, RowWalk>();
    for (const row of g) {
      const nd = nodes.find((k) => k.id === row.id);
      if (!nd) continue;
      const w = rowWalk(nd);
      walks.set(row.id, w);
      if (b.titles.spent) { b.noTitle.push(row.id); continue; }
      try {
        const t = titleOf(w, b.titles);
        if (t) row.title = t;
      } catch (e) {
        if (e instanceof TitleListingSpent) { b.noTitle.push(row.id); continue; }
        if (!(e instanceof TitleCapReached)) throw e;
        sink("no title for '" + row.name + "' (" + row.id + "): more than " + TITLE_VISIT_CAP + " nodes to search");
      }
    }
    if (!titlesTellApart(g)) b.noDistinct.push(...addDistinctTexts(g, walks, b.distinct, sink));
    sink(note(g));
  }
}
const someIds = (ids: ReadonlyArray<string>): string => ids.length + " row(s) (" + ids.slice(0, 6).join(", ") + (ids.length > 6 ? ", …" : "") + ")";
// `untitledHint`: what the caller's user can run instead. listPages: `dtwin list children <page id>` (one page, a
// fresh budget) MAY title more — not when one page alone spends it — so a screenshot is named for the rest.
// listChildren's rows are already in one listing, so it points at the rows themselves.
function skippedNotes(b: CollisionBudgets, sink: (m: string) => void, untitledHint: string): void {
  if (b.noTitle.length) sink("`title` skipped for " + someIds(b.noTitle) + ": the listing's budget of " + TITLE_LISTING_READS + " node reads for titles ran out — " + untitledHint);
  if (b.noDistinct.length) sink("`distinctTexts` skipped for " + someIds(b.noDistinct) + ": the listing's budget of " + DISTINCT_TEXT_LISTING_READS + " node reads ran out, and a group with a row not read in full gets none");
}

// Load ONE page, degrading to a warning. Deliberately not loadAllPagesAsync: the docs are explicit
// ("Calling this method may be slow for large documents, and should be avoided unless absolutely
// necessary"). The total work is identical when you do end up walking every page, but it is paid
// incrementally, a page that throws costs only itself, and it does not leave the whole document
// resident (and the documentchange bookkeeping enabled) for the rest of the plugin session.
// Returns false when the page has no loadAsync at all (older API surface / test doubles) so a caller
// scanning for a node can skip it rather than assume it was loaded.
async function loadPageSafely(page: PageNode, sink: (msg: string) => void, what: string): Promise<boolean> {
  if (typeof page.loadAsync !== "function") return false;
  try {
    await page.loadAsync();
  } catch (e) {
    sink("page '" + page.name + "' failed to load" + (what ? " " + what : "") + ": " + errMsg(e));
    return false;
  }
  return true;
}

// PageNode.children THROWS on a page that isn't current and wasn't loaded (dynamic-page access), and
// an unreadable page must never look like an EMPTY one — that is the failure mode where an index
// quietly becomes a lie and the caller concludes the content does not exist. Both the export walk and
// the cheap index share this catch + warning, so `consequence` is the only part that legitimately differs. Returns
// null when unreadable.
function pageChildren(page: PageNode, sink: (msg: string) => void, consequence: string): ReadonlyArray<SceneNode> | null {
  try {
    return page.children;
  } catch (e) {
    sink("page '" + page.name + "' could not be read (not loaded) — " + consequence + ": " + errMsg(e));
    return null;
  }
}

// id -> node, for every id-addressed entry point. ONE resolution policy, in one place: try the cheap
// lookup first (under dynamic-page access getNodeByIdAsync only sees LOADED pages, and the node is
// almost always on the page the user is already looking at), then load pages ONE AT A TIME, stopping
// the moment it resolves — never the blanket loadAllPagesAsync the docs say to avoid. collectNode and
// listChildren share it, so the incremental-scan fix lands on both and their "not in the open file"
// message cannot drift.
async function findNodeById(nodeId: string, sink: (msg: string) => void): Promise<BaseNode> {
  let node = await figma.getNodeByIdAsync(nodeId);
  if (!node) {
    for (const page of figma.root.children) {
      // `continue`, not `break`: one page that can't be loaded must cost only that page. Breaking
      // abandoned the whole scan on the FIRST such page, so a node on any later page reported "not in
      // the open file" — a wrong answer, where skipping reports a merely incomplete one.
      if (!(await loadPageSafely(page, sink, "during node lookup"))) continue;
      node = await figma.getNodeByIdAsync(nodeId);
      if (node) break;
    }
  }
  if (!node) throw new Error("Node " + nodeId + " is not in the open file — open the Figma file this link points to, then retry.");
  return node;
}

// Page selectors (ids or names) -> the pages to walk, deduped and in selector order. Module level, so
// the policy below is readable — and testable — without running a whole export.
// Self-healing errors (the pattern Figma's own get_metadata uses, and git's ambiguous-SHA behaviour):
// a failed lookup returns the valid choices so the caller can correct itself.
// Figma ALLOWS duplicate page names, so the exact-name path needs the same ambiguity guard as the
// case-insensitive one — it was pick-first, which is the more likely collision AND the one with no
// safety net. Never guess: this tool is agent-driven, with no tty to prompt. One `pick` so the two
// passes cannot disagree on the policy or on the wording of the error.
const MAX_PAGES_LISTED = 40;
function resolvePages(wanted: ReadonlyArray<string>, all: ReadonlyArray<PageNode>): PageNode[] {
  // At most MAX_PAGES_LISTED, the likeliest first when there are more: the whole list is one cheap call away.
  const avail = (likely: ReadonlyArray<PageNode>): string => {
    const over = all.length > MAX_PAGES_LISTED;
    const listed = over ? [...likely, ...all.filter((p) => !likely.includes(p))].slice(0, MAX_PAGES_LISTED) : all;
    return listed.map((p) => `${p.id} ${JSON.stringify(p.name)}`).join("\n  ") +
      (over ? `\n  … and ${all.length - MAX_PAGES_LISTED} more: \`dtwin list pages\` (MCP: figma_list_pages with depth 1) lists them all` : "");
  };
  const pick = (sel: string, matches: PageNode[], how: string): PageNode | null => {
    if (matches.length > 1) {
      throw new Error(`page name ${JSON.stringify(sel)} is ambiguous (${matches.length} pages ${how}) — use its id. Available pages:\n  ${avail(matches)}`);
    }
    const only = matches[0];
    return only === undefined ? null : only; // exactly one match -> it; none -> null
  };
  const resolveOne = (sel: string): PageNode => {
    const byId = all.find((p) => p.id === sel);
    if (byId) return byId;
    const exact = pick(sel, all.filter((p) => p.name === sel), "share it");
    if (exact) return exact;
    const ci = pick(sel, all.filter((p) => p.name.trim().toLowerCase() === sel.toLowerCase()), "match ignoring case");
    if (ci) return ci;
    const near = nearestNames(sel, all.map((p) => p.name));
    throw new Error(`no page matches ${JSON.stringify(sel)}. Available pages:\n  ${avail(near.flatMap((n) => all.filter((p) => p.name === n)))}`);
  };
  const picked: PageNode[] = [];
  for (const sel of wanted) {
    const p = resolveOne(sel);
    if (!picked.some((x) => x.id === p.id)) picked.push(p);
  }
  return picked;
}

// getCSSAsync (Figma's own CSS oracle) is opt-in because it's one async call PER NODE — O(nodes) on a
// big frame. But for the "inspect one small component" path it's cheap and high-value, so DEFAULT it
// ON when the caller didn't specify AND the exported subtree is small. Large/full exports keep it off
// unless explicitly requested. An explicit css:false/true always wins (only `undefined` auto-resolves).
const CSS_AUTO_NODE_CAP = 60;
// Counts only far enough to answer "is this subtree at or under the cap?" — the exact size of a big
// tree is never wanted, and walking to find it is the cost this gate exists to avoid.
// A subtree that cannot be counted is not small: the walk itself then meets the layer that throws, and keeps a stub for it.
function subtreeIsSmall(node: BaseNode): boolean {
  return readOr(() => countsUpTo(node, CSS_AUTO_NODE_CAP), false);
}
function countsUpTo(node: BaseNode, cap: number): boolean {
  let count = 0;
  const stack: BaseNode[] = [node];
  while (stack.length) {
    const n = stack.pop();
    if (++count > cap) return false;
    if (n && "children" in n && isList<BaseNode>(n.children)) {
      for (const c of n.children) stack.push(c);
    }
  }
  return true;
}
function autoCss(opts: CollectOpts | undefined, node: BaseNode): CollectOpts {
  // Spread, not a field-by-field clone: a hand-written copy silently DROPS any newly added read
  // option on exactly the single-selection / single-node paths, which is the hardest gap to notice.
  const o: CollectOpts = { ...opts };
  if (o.css === undefined && subtreeIsSmall(node)) o.css = true;
  return o;
}

// The canvas colour behind a page's frames (and the separate one prototypes play against). Codegen
// has no other signal for what a screen sits ON — a dark-canvas file whose frames are transparent
// renders white without it. Figma's own light defaults (white / the #f5f5f5 canvas grey) carry no intent, so
// they are omitted; one bound to a variable was chosen, so it is not.
// A file made while Figma is in its dark theme starts on #1e1e1e, stored in the file (later theme changes leave it).
// Checked live (#369): nothing the plugin API or the REST export returns tells that page from one set to #1e1e1e by
// hand, so #1e1e1e is listed: an entry too many can be read past, a lost dark canvas cannot be guessed.
const DEFAULT_PAGE_BG = ["#ffffff", "#f5f5f5", "#e5e5e5"];
// Asked of Figma's own paint, not the simplified one: that rounds 0.1% opacity to 0, and has no trace of a binding whose
// variable cannot be found.
function isDefaultBg(paints: ReadonlyArray<Paint>): boolean {
  const shown = paints.filter((p) => p.visible !== false);
  const only = shown[0];
  return shown.length === 1 && only !== undefined && only.type === "SOLID" && !(only.boundVariables && only.boundVariables.color) && DEFAULT_PAGE_BG.indexOf(solidHex(only)) !== -1;
}
// A prototype background nobody set is black at exactly 0% (read live in new files, #369). That is the only one left
// out: the canvas's light defaults are no default here, so white or light grey was set by somebody (#391). A file from
// an older Figma may report another value for a page nobody touched; nothing in the paint tells that page from one that
// was set, so it is listed, as #1e1e1e is for the canvas.
function isUnsetPrototypeBg(paints: ReadonlyArray<Paint>): boolean {
  const only = paints[0];
  return paints.length === 1 && only !== undefined && only.type === "SOLID" && only.opacity === 0 && !(only.boundVariables && only.boundVariables.color) && only.color.r === 0 && only.color.g === 0 && only.color.b === 0;
}
// Reuses simplifyFills rather than hand-reading `.color`: page backgrounds are full Paint[] (an image
// or gradient canvas is legal), and a second reader here would be a permanently-lagging copy of paint.ts.
async function pageBackground(page: PageNode): Promise<Pick<PageSettings, "background" | "prototypeBackground"> | undefined> {
  const out: Pick<PageSettings, "background" | "prototypeBackground"> = {};
  const { backgrounds, prototypeBackgrounds } = page; // read once: the page can change while the paints are simplified
  const bg = await simplifyFills(backgrounds);
  if (bg && !isDefaultBg(backgrounds)) out.background = bg;
  const proto = await simplifyFills(prototypeBackgrounds);
  if (proto && !isUnsetPrototypeBg(prototypeBackgrounds)) out.prototypeBackground = proto;
  return nonEmpty(out);
}

// Size hints for the cheap index. The skill instructs an agent to "read ONLY that file", but real
// layer files measured 5.3-7.6 MB with nothing in the index to warn about it — so the agent either
// blows its context or has to open the file to find out how big it is. `bytes` is the serialized
// length of exactly what lands in that layer's file; `nodes` is its subtree count. Both are computed
// from the tree already in hand, so neither costs a Plugin-API read.
function countNodes(tree: IrNode): number {
  let n = 1;
  const kids = tree.children;
  if (Array.isArray(kids)) for (const k of kids) n += countNodes(k);
  return n;
}

// Dev-Mode measurement redlines (spacing specs the designer placed). SYNCHRONOUS API on PageNode —
// note: getMeasurements(), not getMeasurementsAsync(). Read from the page(s) BEING EXPORTED: reading
// figma.currentPage would silently attach the open page's redlines to a --page export of a non-current
// page. Each entry is tagged with its page.
// `read`: gets the id of each page whose redlines were read, none found included.
function collectMeasurements(r: Run, pages?: ReadonlyArray<PageNode>, read?: Set<string>): IrMeasurement[] | undefined {
  if (!r.reads.measurements) return undefined;
  const targets = pages && pages.length ? pages : [figma.currentPage];
  const out: IrMeasurement[] = [];
  for (const page of targets) {
    if (typeof page.getMeasurements !== "function") continue;
    try {
      const ms = page.getMeasurements();
      if (!Array.isArray(ms)) continue;
      if (read) read.add(page.id);
      const side = (e: Measurement["start"] | undefined) => (e ? { nodeId: e.node && e.node.id, side: e.side } : undefined);
      for (const m of ms) {
        // Always tagged, even for a single-page run. Emitting `page` only when targets.length > 1 gave
        // consumers two shapes for one field and made the single-page case the one where you cannot
        // tell WHICH page a redline came from without cross-referencing the doc's own scope.
        const o: IrMeasurement = { page: page.name, pageId: page.id, ...ifDefined("start", side(m.start)), ...ifDefined("end", side(m.end)) };
        if (m.freeText) o.text = m.freeText;
        if (m.offset != null) o.offset = m.offset;
        out.push(o);
      }
    } catch (e) {
      // NOT "Dev Mode only" — per developers.figma.com only addMeasurement/editMeasurement/
      // deleteMeasurement carry that restriction; the READ does not. Naming the wrong cause sends
      // someone off to open Dev Mode instead of reading the actual error.
      r.warn("measurements unavailable for page '" + page.name + "': " + errMsg(e));
    }
  }
  return out.length ? out : undefined;
}

// The host may enter with this flag on (notably Dev Mode). It changes both `children` and
// getNodeByIdAsync, so disable it before lookup, sizing heuristics or serialization. Catalog scans
// may still enable it temporarily for speed; their own finally restores this complete-read scope.
// Production entry points are serialized by state.ts, so this scope never overlaps another walk —
// nor a write, which runs on the same chain (writes.ts applyWrites says why it needs no scope).
async function withAllInstanceChildren<T>(read: () => Promise<T>): Promise<T> {
  const previous = figma.skipInvisibleInstanceChildren;
  try {
    figma.skipInvisibleInstanceChildren = false;
    return await read();
  } finally {
    figma.skipInvisibleInstanceChildren = previous;
  }
}

export async function collectSelection(opts?: CollectOpts): Promise<ScreenResult> {
  return withAllInstanceChildren(() => collectSelectionTree(opts));
}

// A read whose every root is a stub has nothing to deliver. It fails naming the layers, so nobody has to bisect pulls.
function unreadableRoot(nodes: ReadonlyArray<IrNode>): Error {
  return new Error("Figma could not read " + nodes.map((n) => "'" + n.name + "' (" + n.id + "): " + n.unreadable).join("; ") + " — nothing was exported. Fix the layer in Figma, then pull again.");
}

async function collectSelectionTree(opts?: CollectOpts): Promise<ScreenResult> {
  const r = claimRun();
  const sel = figma.currentPage.selection;
  const first = sel[0]; // selection is ReadonlyArray<SceneNode>: undefined exactly when it is empty
  if (!first) throw new Error("Select at least one frame first.");
  // Single small selection ("inspect one component") auto-enables the CSS oracle; multi-select keeps
  // it opt-in (a several-frame selection is closer to a full export than a component inspect).
  r.useReads(sel.length === 1 ? autoCss(opts, first) : opts);
  const nodes: IrNode[] = [];
  for (const nd of sel) {
    const tree = await rootTree(r, nd);
    if (tree) nodes.push(tree);
  }
  // Nothing of the selection could be read: a failed read, never an export (it would replace a good one on disk).
  if (nodes.length && nodes.every((n) => n.unreadable !== undefined)) throw unreadableRoot(nodes);
  const name = nodes[0] ? nodes[0].name : first.name; // off the tree: a layer removed during the walk throws on `name`
  // A selection is always on the current page by construction, so no walk is needed — but the id of
  // the FIRST selected node is what the file is named after, so that is the one recorded.
  return screenResult(r, sel.length === 1 ? name : "selection", name, nodes, { page: figma.currentPage, nodeId: first.id });
}

// Walk up to the owning PAGE node (a read by id files its screen, and reads its measurements, under it).
function pageOf(node: BaseNode): PageNode | null {
  let n: BaseNode | null = node;
  while (n && n.type !== "PAGE") n = n.parent;
  return n && n.type === "PAGE" ? (n) : null;
}

// Export a single node addressed by id — the plane behind "paste a Figma link and ask".
export async function collectNode(rawId: string, opts?: CollectOpts): Promise<ScreenResult> {
  return withAllInstanceChildren(() => collectNodeTree(rawId, opts));
}

// A page or the whole file is not a layer: it has no box to serialize or render. `pageStep` is what to do with a page
// instead, up to "the id" of a frame on it.
function refuseContainer(node: BaseNode, nodeId: string, pageStep: string): asserts node is SceneNode {
  if (node.type !== "PAGE" && node.type !== "DOCUMENT") return;
  throw new Error("'" + node.name + "' (" + nodeId + ") is a " + (node.type === "PAGE" ? "page" : "whole file") + ", not a layer — " + (node.type === "PAGE"
    ? pageStep + " of a frame on it (`dtwin list children " + nodeId + "`)"
    : "pass the id of a frame, or list its pages with `dtwin list` (MCP: figma_list_pages)") + ".");
}

async function collectNodeTree(rawId: string, opts?: CollectOpts): Promise<ScreenResult> {
  const r = claimRun();
  const nodeId = toNodeId(rawId);
  if (!nodeId) throw new Error(NO_NODE_ID);
  const node = await findNodeById(nodeId, r.warn);
  refuseContainer(node, nodeId, "pull it with `dtwin pull --page " + nodeId + "` (MCP: figma_export_full with page), or pass the id");
  r.useReads(autoCss(opts, node)); // single-node export → auto-enable the CSS oracle when the tree is small
  // Deliberately NOT brought into view: no page switch, no selection, no scroll. Every read by id is a
  // CLI/MCP request (the plugin window has no by-id read), often an agent's between two of its own writes —
  // and Figma records a selection change in the open undo step, which applyWrites' commitUndo() then
  // closes as a step of its own, so the designer's next Cmd-Z only put the selection back (#194). Nothing
  // below needs the node's page to be current: findNodeById loads it, and screenResult reads measurements
  // from the node's own page.
  const page = readOr(() => pageOf(node), null); // before the walk: a layer removed during it has no readable parent
  const tree = await rootTree(r, node);
  if (!tree) throw new Error("Node " + nodeId + " is hidden or not exportable.");
  if (tree.unreadable !== undefined) throw unreadableRoot([tree]);
  return screenResult(r, tree.name, tree.name, [tree], { page, nodeId });
}

// On-demand visual reference for ONE node — the cheap, single-node twin of the whole-frame reference
// PNG every root export already carries (serializeWithRefs). Skips serialize() and the recursive asset
// walk entirely: exportAsync on the node itself is the only Plugin-API cost, so a component buried in a
// dense screen can be screenshotted without paying for (or re-emitting) a full export of it. Mirrors
// Figma's own get_screenshot (single-node/selection scope, pulled on demand for visual validation)
// rather than a bulk pre-render pass over every node/instance in a dense screen, which would pay the
// same O(nodes) cost --no-assets exists to avoid for a much bigger payload (PNG > structural JSON).
// It takes no read options, so its run makes none and its manifest says so (`reads: []`).
export async function collectScreenshot(rawId: string, opts?: { scale?: number }): Promise<ScreenshotResult> {
  return withAllInstanceChildren(() => collectScreenshotOf(rawId, opts));
}

async function collectScreenshotOf(rawId: string, opts?: { scale?: number }): Promise<ScreenshotResult> {
  const r = claimRun();
  const nodeId = toNodeId(rawId);
  if (!nodeId) throw new Error(NO_NODE_ID);
  const node = await findNodeById(nodeId, r.warn);
  refuseContainer(node, nodeId, "pass the id");
  const reference = await collectReference(node, opts);
  checkCancelled(); // a cancel during the render: nobody is waiting for the picture any more
  if (!reference) {
    // The reply that would carry the warnings is never sent, so they are said here.
    const why = manifestOf(r).warnings;
    throw new Error("Node " + nodeId + " could not be rendered" + (why.length ? ": " + why.join("; ") : " (hidden, zero-size, or a layer Figma cannot export)") + ".");
  }
  // What was rendered — the node's own size and the scale used (the same referenceScale the
  // render just used), so a caller can tell a 2x render of a small node from a capped big one.
  const size = "width" in node && "height" in node ? { w: round(node.width), h: round(node.height) } : {};
  return { id: node.id, name: node.name, type: node.type, ...size, scale: referenceScale(node, opts), reference, manifest: manifestOf(r), assets: r.assets.slice() };
}

// Containers first, then loose top-level canvas content — a standalone TEXT note, a logo VECTOR, an
// image RECTANGLE, a TABLE placed directly on the page is real design too. Anything else (SLICE, etc.)
// is warned, not dropped.
// A Set, not an array: this is tested once per top-level child on every page walk, and a linear scan
// of 15 strings is pure waste when the membership test is the whole point of the list.
const TOP_LEVEL_TYPES = new Set([
  "FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "GROUP", "SECTION",
  "TEXT", "RECTANGLE", "ELLIPSE", "POLYGON", "STAR", "LINE", "VECTOR", "BOOLEAN_OPERATION", "TABLE", "TEXT_PATH", "TRANSFORM_GROUP",
]);

// ---------------------------------------------------------------- cheap structural index
// The MAP, not the territory. Every other read command deep-serializes (serializeWithRefs per frame),
// so the only way to learn what a file contains was to export all of it — a measured 12+ minutes on a
// real design system even with --no-assets. This walks pages and their TOP-LEVEL children only, with
// NO recursion and NO asset export, so cost is O(pages x top-level children) instead of O(all nodes).
//
// Mirrors Figma's own two dials (REST `?depth=1|2`, MCP get_metadata -> get_design_context):
//   depth 1 -> page names only. Loads nothing: figma.root.children yields PageNodes whose `name` reads
//     without a loadAsync. NOTE this one is INFERRED, not documented — the dynamic-page docs specify
//     only that PageNode.children throws when unloaded, and say nothing about `name`. Every other API
//     claim in this file is doc-grounded; treat this as the observed behaviour it is. If it ever
//     regresses, depth 1 fails loudly (a throw), not silently, so it is a safe thing to be wrong about.
//   depth 2 -> pages + their top-level frames (default). Loads each page individually, as needed.
// Structural fields ONLY (id/name/type/size/childCount), plus — on frames that share name + size with
// another frame of the same page — the same `title`/`distinctTexts` listChildren gives (tellCollisionsApart:
// the only walk below the top level, only of colliding frames, at most ~40000 node reads per listing). Deliberately no variable or component counts: those are
// soft, driftable numbers an agent would treat as decision-grade, and they belong in their own op.
//
// Reuses TOP_LEVEL_TYPES so "what counts as a frame" cannot drift from collectFull's own index.
export async function listPages(opts?: ListPagesArgs): Promise<ListPagesResult> {
  return withAllInstanceChildren(() => listPagesTree(opts));
}

async function listPagesTree(opts?: ListPagesArgs): Promise<ListPagesResult> {
  const depth = opts && opts.depth === 1 ? 1 : 2;
  const localWarnings: string[] = [];
  const sink = (m: string) => localWarnings.push(m);
  // Page NAMES come off figma.root.children without loading anything; only reading a page's CHILDREN
  // requires it to be loaded (PageNode.children THROWS otherwise under dynamic-page access) — done
  // per page in the walk below rather than with one blanket loadAllPagesAsync. Read the getter once:
  // each read crosses the sandbox bridge and materialises a fresh wrapper array.
  const roots = figma.root.children;
  const currentId = figma.currentPage && figma.currentPage.id;
  const pages: PageListing[] = [];
  let frameCount = 0;
  const budgets = newCollisionBudgets();
  // At depth 2 EVERY page gets loaded (there is no early exit, unlike listChildren's lookup scan), and
  // the loads are independent — so issue them together rather than paying 25 round trips end-to-end on
  // a 25-page file. Same shape as collectFull's named-page path. Still per page, not
  // loadAllPagesAsync: a page that throws costs only itself (see loadPageSafely).
  if (depth >= 2) {
    await Promise.all(roots.map((p) => loadPageSafely(p, sink, "— its frames may be missing")));
  }
  for (const page of roots) {
    const entry: PageListing = { name: page.name, id: page.id };
    if (page.id === currentId) entry.current = true;
    if (depth >= 2) {
      const children = pageChildren(page, sink, "its frames are NOT listed");
      if (!children) {
        entry.unreadable = true;
        pages.push(entry);
        continue;
      }
      const frames = children.filter((nd) => TOP_LEVEL_TYPES.has(nd.type)).map(summarize);
      const left = children.filter((nd) => !TOP_LEVEL_TYPES.has(nd.type) && readOr(() => nd.visible !== false, true));
      if (left.length) sink("page '" + page.name + "': " + left.length + " top-level layer(s) not listed, of a type a page pull does not export (" + Array.from(new Set(left.map((nd) => nd.type))).join(", ") + ")");
      // Same `title`/`distinctTexts` as listChildren's, per page — only colliding frames are walked, so a
      // page without twins stays O(top-level frames) — under listing-wide budgets for titles AND distinctTexts
      // (20000 fresh node reads each, not per page: a many-page file cannot multiply them).
      tellCollisionsApart(frames, children, budgets, sink,
        (g) => "page '" + page.name + "': " + collisionNote(g, "frames", "`title`/`childCount`/`distinctTexts`"));
      frameCount += frames.length;
      entry.frames = frames;
    }
    pages.push(entry);
  }
  skippedNotes(budgets, sink, "`dtwin list children <page id>` may title more (one page, its own budget); `dtwin screenshot <id> --scale 0.25` each for rows still untitled");
  return {
    exportedAt: exportedAt(),
    file: figma.root.name,
    depth,
    pages,
    manifest: { pages: pages.length, ...ifDefined("frames", depth >= 2 ? frameCount : undefined), warnings: localWarnings },
  };
}

// ---------------------------------------------------------------- cheap structural index (node-scoped)
// listPages depth 2 stops at a page's TOP-LEVEL frames — peeking INSIDE one of those meant either a
// full recursive collectNode() (every property, every asset, minutes on a big frame) or nothing. This
// closes that gap: list one node's DIRECT children only, same cost model as listPages depth 2 (no
// recursion beyond one level, no asset export), just scoped by node id instead of by page.
// Deliberately does NOT filter by TOP_LEVEL_TYPES — that filter exists to drop loose canvas litter at
// a PAGE's top level (SLICE, etc.); once you're a level inside a frame every child type is real content
// (TEXT, VECTOR, INSTANCE...), so nothing here should be silently dropped from the count.
export async function listChildren(rawId: string): Promise<ListChildrenResult> {
  return withAllInstanceChildren(() => listChildrenTree(rawId));
}

async function listChildrenTree(rawId: string): Promise<ListChildrenResult> {
  const nodeId = toNodeId(rawId);
  if (!nodeId) throw new Error(NO_NODE_ID);
  const localWarnings: string[] = [];
  const sink = (m: string) => localWarnings.push(m);
  const node = await findNodeById(nodeId, sink);
  if (!("children" in node)) throw new Error("Node " + nodeId + " (" + node.type + ") is a leaf — it has no children to list.");
  // PageNode.children THROWS under dynamic-page access unless the page is loaded —
  // https://developers.figma.com/docs/plugins/migrating-to-dynamic-loading/: "Before traversing into
  // PageNode.children, plugins will have to explicitly call PageNode.loadAsync()". The migration guide
  // is explicit that even the CURRENT page needs this: "If you are accessing the current page using an
  // expression like figma.root.children[x], then you will be required to call loadAsync()" — so this
  // calls loadPageSafely unconditionally (a no-op when the page is already loaded) rather than skipping
  // it for figma.currentPage. findNodeById already loaded `node` itself when it's a plain scene node
  // reached via a page scan, but a PAGE node reached directly (rawId is a page id) never goes through
  // that path, so load it explicitly here.
  if (node.type === "PAGE") await loadPageSafely(node, sink, "before listing its children");
  let kids: ReadonlyArray<SceneNode | PageNode>;
  try {
    kids = node.children;
  } catch (e) {
    throw new Error("Node " + nodeId + "'s children could not be read: " + errMsg(e));
  }
  const children: NodeSummary[] = [];
  // node === figma.root (the DOCUMENT) means these `kids` are PageNodes, each of which has the SAME
  // dynamic-page rule as above — reading .children.length on one that isn't current/loaded throws.
  // This is a one-off (listChildren on the document id), so loading every page (rather than skipping
  // hasChildren for pages) is the cheap and complete choice, done concurrently like listPages does.
  if (node.type === "DOCUMENT") {
    await Promise.all((kids as ReadonlyArray<PageNode>).map((p) => loadPageSafely(p, sink, "— hasChildren omitted")));
  }
  for (const nd of kids) {
    // A page that failed to load above: childCount (and so hasChildren) simply omitted — already
    // warned by loadPageSafely.
    const c = summarize(nd);
    if (c.childCount !== undefined) c.hasChildren = c.childCount > 0;
    children.push(c);
  }
  // The same listing-wide budgets as listPages: hundreds of identical children must not cost hundreds × the per-row cap.
  const budgets = newCollisionBudgets();
  tellCollisionsApart(children, kids, budgets, sink, (g) => collisionNote(g, "children", "`title`/`childCount`/`distinctTexts`"));
  // The drill-down is qualified: a skipped leaf (a TEXT twin, say) has no children to list. (The row that spends
  // the budget always has children — only child reads are charged — so the drill-down is always worth naming.)
  skippedNotes(budgets, sink, "`dtwin screenshot <id> --scale 0.25` each, or `dtwin list children <row id>` to look inside one with hasChildren: true");
  return {
    exportedAt: exportedAt(),
    id: node.id,
    name: node.name,
    type: node.type,
    children,
    manifest: { children: children.length, warnings: localWarnings },
  };
}

// Export ONLY the design system (variables, styles, components, hygiene) — no page/frame walk, no
// assets. This is the cheap sibling of collectFull for callers who want tokens/styles/components and
// don't need any screen's layer tree: skipping the walk also skips the exportAsync render pass that
// dominates a full pull's cost. One real gap vs collectFull's designSystem: buildDesignSystem's
// library-variable dump only emits REMOTE variables this run actually reached (see dumpVariables in
// variables.ts) — with no page walk, only those the catalog itself reaches (local variables' alias
// targets, styles/components it serializes), never the library's catalog. Local variables/styles/
// components are unaffected; when the dump holds any remote variable that limitation is called out
// via `designSystem.hygiene` — NOT `manifest().warnings` — because hygiene is the one field that
// survives to disk: buildDesignSystemLayout (bridge/src/design-system-layout.ts) splits designSystem into
// tokens/styles/components.local/components.library/hygiene.json and a slim root manifest, copying
// only those five keys + the exportedAt/file/colorProfile stamp. A `manifest` field attached here would
// be silently dropped by that split, and dropped again by figma_export_design_system's
// `writeToDisk: true` MCP path — the one place a caller can't fall back to reading the CLI's stderr.
export async function collectDesignSystemOnly(opts?: CollectOpts): Promise<DesignSystemResult> {
  return withAllInstanceChildren(() => collectDesignSystemTree(opts));
}

// A catalog's reply has no manifest, so what its variant walk could not read is said in hygiene, for the reason above.
function noteUnreadable(r: Run, designSystem: BuiltDesignSystem): void {
  designSystem.hygiene.push(...r.warningLines().filter((w) => MARKED_KINDS.some((k) => w.indexOf(k) === 0)));
}

async function collectDesignSystemTree(opts?: CollectOpts): Promise<DesignSystemResult> {
  const r = claimRun({ sourceBytes: false }); // the reply has no `assets`: an image fill keeps its size, its original bytes go unread
  r.useReads(opts);
  const designSystem = await buildDesignSystem();
  // A cancel armed during the catalog's opt-in variant walk is caught there per variant (each one
  // warned "unreadable" and skipped, components.ts), so it must not end here as a delivered doc with
  // every variant missing: the flag is still armed, and this throws it.
  checkCancelled();
  noteUnreadable(r, designSystem);
  // Only on a file that really consumes library variables: on the file that DEFINES its tokens (no remote
  // variable) the line would call its own complete catalog partial.
  if ((designSystem.variables || []).some((v) => v && v.remote === true) || (designSystem.components || []).some((c) => c && c.remote === true)
    || Object.values(designSystem.styles).some((list) => list.some((s) => s.remote === true))) {
    designSystem.hygiene = [
      "design-system pull of a file that consumes libraries: library (remote) variables and styles are only the ones this pull reached — this is not the library's catalog; open the library file and run `dtwin pull --as-library \"<name>\"` for it.",
      ...(Array.isArray(designSystem.hygiene) ? designSystem.hygiene : []),
    ];
  }
  return { designSystem };
}

// LIBRARY-FILE export. The same catalog build as collectDesignSystemOnly, run INSIDE the library file
// itself rather than in a file that consumes it — which is what makes it complete. In a consuming file
// the Plugin API can only ever report the library variables some node happens to reference and the
// library components some INSTANCE happens to point at (there is no getAvailableLibraryComponentsAsync,
// and getVariablesInLibraryCollectionAsync returns name/key/resolvedType with NO values). Inside the
// library every one of those objects is LOCAL, so the ordinary local reads return the whole thing.
//
// Deliberately NOT done here: figma.variables.importVariableByKeyAsync. It would resolve library values
// from a consuming file, but the import* family MATERIALIZES into the current document (the typings say
// exactly that of its sibling importShaderAsync), i.e. it would make a read-plane command mutate the
// user's file — hundreds of subscribed variables, undoable but real. This path reads and writes nothing.
export async function collectLibraryFile(opts?: CollectOpts & { asLibrary?: string }): Promise<DesignSystemResult> {
  return withAllInstanceChildren(() => collectLibraryTree(opts));
}

async function collectLibraryTree(opts?: CollectOpts & { asLibrary?: string }): Promise<DesignSystemResult> {
  const r = claimRun({ sourceBytes: false }); // as collectDesignSystemOnly: the reply has no `assets`
  r.useReads(opts);
  const asLibrary = (opts && opts.asLibrary) || (figma.root && figma.root.name) || "library";
  const designSystem = await buildDesignSystem({ asLibrary });
  checkCancelled(); // the variant-walk backstop — see collectDesignSystemOnly
  noteUnreadable(r, designSystem);
  // Replaces collectDesignSystemOnly's caveat, which is FALSE here: nothing is limited to what a walk
  // referenced, because nothing in this file is remote.
  designSystem.hygiene = [
    "library pull: this is the COMPLETE local catalog of '" + asLibrary + "' — variables, styles and components, " +
      "with full per-mode values. It is a snapshot of the library file's CURRENT state, which is not necessarily what " +
      "consumers see: `publish` reports each object's own status (current | changed | unpublished).",
    ...(Array.isArray(designSystem.hygiene) ? designSystem.hygiene : []),
  ];
  return { designSystem };
}

// Export the design system + frame trees. Frame trees default to the CURRENT page; pass
// { allPages:true } to walk every page (opt-in — a whole multi-page file can be very large).
export async function collectFull(opts?: CollectOpts): Promise<FullResult> {
  return withAllInstanceChildren(() => collectFullTree(opts));
}

async function collectFullTree(opts?: CollectOpts): Promise<FullResult> {
  const r = claimRun();
  r.useReads(opts);
  const allPages = !!(opts && opts.allPages);
  if (allPages) await loadAllPages("all-pages export may miss pages", r.warn);
  // NAMED pages — the tier between "whatever page happens to be open" and "all 25 of them".
  // A real file makes --all-pages unfinishable, and the current-page default forces a human to
  // navigate in the UI first, which an agent driving the bridge cannot do. Pairs with listPages:
  // list -> pick page id(s) -> pull just those. Repeatable (`--page a --page b`) following the
  // accumulating-flag convention (docker -e, curl -H), which covers the bounded-subset case
  // --all-pages cannot.
  const rawWanted: string[] = opts && opts.page !== undefined
    ? (Array.isArray(opts.page) ? opts.page : [opts.page]).map((s) => String(s).trim())
    : [];
  // An explicitly-passed-but-empty selector is a CALLER bug (an interpolated variable that came out
  // blank). Silently falling back to the current page would export the wrong thing and say nothing.
  if (rawWanted.length && rawWanted.every((s) => !s)) {
    // Name the scope actually used. Hardcoding "the current page" was wrong whenever allPages was
    // also set, which is the one case where this warning fires and the fallback ISN'T the open page.
    r.warn("page selector was empty after trimming — ignored, exported " + (allPages ? "every page instead" : "the current page instead"));
  }
  const wanted = rawWanted.filter(Boolean);
  // Mutually exclusive scopes, refused HERE rather than only in the CLI's arg parser. The branch
  // below is `if (allPages) … else if (wanted)`, so allPages silently won and a caller who asked for
  // one page got all 25 — a plausible export of the WRONG scope, the failure you don't notice.
  // figma-pull refused it at parse time; the MCP path had no such check, and every future caller
  // would have needed its own. One guard at the collector covers all of them.
  if (allPages && wanted.length) {
    throw new Error("allPages and page select different scopes — pass only one (page:[ids] for a bounded pull, allPages for the whole file).");
  }

  let pages: ReadonlyArray<PageNode>;
  if (allPages) {
    pages = figma.root.children;
  } else if (wanted.length) {
    const picked = resolvePages(wanted, figma.root.children);
    // loadAsync() loads just THESE pages, and every one of them is going to be walked — so unlike the
    // scans above (which stop early) they can load CONCURRENTLY, N round trips deep instead of N in a
    // row. Deliberately NOT loadAllPagesAsync — the docs are explicit ("loading all pages can be slow
    // in large files... only load pages as needed"), and paying for all 25 to read one is the exact
    // cost this option exists to avoid. No setCurrentPageAsync either: that would yank the user's
    // editor to another page during a read-only export.
    await Promise.all(picked.map((p) => loadPageSafely(p, r.warn, "")));
    pages = picked;
  } else {
    pages = [figma.currentPage];
  }
  // "layers", not "screens": this sweeps EVERY top-level node on the walked page(s) indiscriminately —
  // real UI frames alongside design-system specimen sections and individual icon components (verified
  // live: a "🎨 Design System" page's top-level layers were mostly swatches/icons, not app screens).
  // "Screen" stays reserved for collectSelection/collectNode, where a human deliberately picked one node.
  const layers: LayersDocLayer[] = [];
  const index: LayersDocIndexRow[] = [];
  const flows: PrototypeFlow[] = []; // prototype entry points = the app's navigation-graph roots
  const pageSettings: PageSettings[] = []; // per-page canvas backgrounds (only those that are not a default; see pageBackground)
  const readPages: PageNode[] = []; // those Figma let us read: a page with no layers, on the default canvas, shows up nowhere else
  // 1-based, and counted over the pages actually WALKED (not figma.root.children) so "page 3 of 4"
  // means what it says on a --page pull of four named pages.
  let pageIndex = 0;
  for (const page of pages) {
    // The coarsest safe abort point: nothing is half-built between pages. Checked BEFORE the page
    // boundary frame so a cancel doesn't first announce a page it will never walk.
    checkCancelled();
    enterPage("pages", ++pageIndex, pages.length, page.name, page.id, { nodes: r.stats.nodes, assets: r.assets.length });
    // A page that failed to load must be skipped with a word, not abort the whole export.
    const children = pageChildren(page, r.warn, "its frames are missing from this export");
    if (!children) continue;
    readPages.push(page);
    // Only once the page is known readable — the same dynamic-page rule applies to its other props.
    const bg = await pageBackground(page);
    if (bg) pageSettings.push({ page: page.name, pageId: page.id, ...bg });
    if (isList(page.flowStartingPoints)) {
      for (const fp of page.flowStartingPoints) flows.push({ page: page.name, pageId: page.id, nodeId: fp.nodeId, name: fp.name });
    }
    const frames: SceneNode[] = [];
    for (const nd of children) {
      const type = readOr<string | null>(() => nd.type, null); // null: unreadable, so it goes to the walk, which keeps a stub for it
      if (type === null || TOP_LEVEL_TYPES.has(type)) frames.push(nd);
      else if (readOr(() => nd.visible !== false, true)) r.warn("top-level " + type + " '" + readOr(() => nd.name, "(unnamed)") + "' on page '" + page.name + "' not exported (unhandled top-level type)");
    }
    for (const f of frames) {
      // Second safe abort point: between TOP-LEVEL frames. One frame's serializeWithRefs is the unit
      // of work that cannot be interrupted, so this bounds a cancel's latency to one frame on a page
      // with many, while the per-asset checkpoint in assets.ts bounds it INSIDE one dense frame.
      checkCancelled();
      const { tree, ref, dev } = await serializeWithRefs(f);
      if (tree) {
        // `pageId` alongside `page`: PageNode.name is user-editable and the Plugin API documents no
        // uniqueness constraint on it — Figma really does allow two pages named "Screens" (resolveOne
        // above refuses an ambiguous name for exactly that reason). Anything keyed on the NAME merges
        // those two distinct pages into one; the id is the stable identity. Name stays for display.
        // Named from the tree, not read off `f` again: a layer deleted during the walk throws on `name`.
        layers.push({ name: tree.name, id: tree.id, page: page.name, pageId: page.id, tree, ...ifDefined("reference", ref), ...ifDefined("devResources", dev) });
        index.push({ name: tree.name, id: tree.id, type: tree.type, page: page.name, pageId: page.id,
          nodes: countNodes(tree), bytes: JSON.stringify(tree).length });
      }
      // Throttled (no `force`): a page of 200 small frames would otherwise post 200 frames the UI
      // renders for one animation tick each. The page boundary above is the one that must never drop.
      progress("pages", { nodes: r.stats.nodes, assets: r.assets.length });
    }
  }
  // Phase change — unthrottled, because the page walk going quiet while the catalog builds is exactly
  // when a static status line reads as "stuck". buildDesignSystem has its own per-page ticks inside it.
  checkCancelled();
  progress("design-system", { nodes: r.stats.nodes, assets: r.assets.length }, true);
  // AFTER the page walk: buildDesignSystem ends in dumpVariables, which uses the ids resolved during
  // that walk to also emit the LIBRARY variables the layers reference (see variables.ts). Building it
  // first would run the dump against an empty reference set.
  const designSystem = await buildDesignSystem();
  checkCancelled(); // the variant-walk backstop — see collectDesignSystemOnly
  // Measurements are a PER-PAGE read. Scoping them to figma.currentPage while exporting a DIFFERENT
  // page attached another page's redlines to this doc — silently, and mislabelled. Read them from
  // the page(s) actually walked.
  const measured = new Set<string>();
  const measurements = readPages.length ? collectMeasurements(r, readPages, measured) : undefined;
  const layersDoc: LayersDoc = {
    exportedAt: exportedAt(),
    // Three cases, not two. Folding an explicit --page into "current-page" left the consumer unable
    // to tell whether it got the page it asked for, next to a `page` field naming a page that was
    // never exported (the named page is loaded, NOT made current — so figma.currentPage is still
    // whatever the user happens to be looking at).
    scope: allPages ? "all-pages" : wanted.length ? "page" : "current-page",
    // `pages.map(...)[0]` rather than `pages[0]?.name`: the plugin bundle is ES2019, which has no `?.`.
    ...ifDefined("page", allPages || pages.length !== 1 ? undefined : pages.map((p) => p.name)[0]),
    ...ifDefined("pages", allPages || pages.length > 1 ? pages.map((p) => p.name) : undefined),
    pagesRead: readPages.map((p) => ({ page: p.name, pageId: p.id, ...(measured.has(p.id) ? { measurements: true as const } : {}) })),
    ...ifDefined("flows", flows.length ? flows : undefined),
    ...ifDefined("pageSettings", pageSettings.length ? pageSettings : undefined),
    ...ifDefined("measurements", measurements || undefined),
    index,
    layers,
    manifest: manifestOf(r),
  };
  return { designSystem, layersDoc, assets: r.assets.slice() };
}

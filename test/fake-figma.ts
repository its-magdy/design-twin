// The fake Figma the plugin's main thread runs against offline: a fresh world per case, built from a scene.
//
//   const w = fakeWorld(base, { selection: [node], variables: { v_x: X } }, { loadAllPagesAsync: async () => { throw … } });
//   await w.api.collectSelection();   // the plugin's own read API, from a VM that has seen nothing before
//   w.posted                           // every message the plugin posted to its UI
//   await w.send({ type: "bridge", … }) // one UI -> main message through main.ts's real handler; returns what it posted
//
// A scene DESCRIBES the file — its pages, the selection, the nodes/styles/variables/images reachable by id — and the
// Plugin API lookups are derived from it in one place, so a case says what is in the file rather than re-implementing
// getNodeByIdAsync. `overrides` are for what a description cannot say: a call that throws, counts, or changes the
// answer mid-run, or a lookup that must not see the base file's entries (a delta's tables only add to them). The lookups read the world's tables LIVE (`w.scene`), so a case may change its own file between two
// reads; nothing it changes reaches another case.
//
// Each world is a new VM running the plugin bundle, which is built ONCE per process from the current
// figma-plugin/src (build-options.ts, in memory): the plugin's module-level state (the run in
// progress, run.ts, and the run chain, state.ts) starts empty for every case, and the code under test is never a stale committed code.js.
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import esbuild from "esbuild";
import { CODE_JS, pluginBuildOptions } from "../figma-plugin/build-options.ts";
import type {
  IrNode, ScreenExport, Manifest, VariablesDoc, DesignSystemDoc, DesignSystemStyles, CatalogComponent, LayersDoc, Asset,
} from "../bridge/src/doc-types.ts";
import type { ScreenReply, FullExportReply, DesignSystemReply, ListLibrariesReply, WriteResult, WriteOp as ContractWriteOp } from "../bridge/src/commands.ts";
import type { ReadOptName } from "../bridge/src/read-opts.ts";
import { sniffImage } from "../bridge/src/image-file.ts";
import type { ReviewCardLine } from "../figma-plugin/src/messages.ts";

// ---- the fakes: stand-ins for Plugin API objects. code.js duck-types everything it is handed, so these
// are plain objects; the types below name only what the harness itself builds or reads back. (The real
// Plugin API typings are not visible to test/tsconfig.json — `types: ["bun"]` — and would not describe
// these partial doubles anyway.)

/** Any fake Plugin API object: a scene node, a page, a style, a main component, a write target. */
export interface FakeNode {
  type?: string;
  name?: string;
  id?: string;
  visible?: boolean;
  children?: readonly FakeNode[];
  [field: string]: unknown;
}
export interface FakeVariable {
  id: string; name: string; resolvedType: string; variableCollectionId: string;
  scopes: string[]; codeSyntax: Record<string, string>; remote: boolean;
  description?: string; hiddenFromPublishing?: boolean; key?: string;
  /** raw Plugin API values: RGBA, number, or a VARIABLE_ALIAS — code.js decodes them */
  valuesByMode: Record<string, unknown>;
  valuesByModeForCollectionAsync?: (collection: FakeCollection) => Promise<Record<string, unknown>>;
}
export interface FakeCollection {
  id: string; name: string; modes: Array<{ modeId: string; name: string; parentModeId?: string }>; defaultModeId: string; key?: unknown;
  isExtension?: boolean; parentVariableCollectionId?: string; rootVariableCollectionId?: string; variableIds?: string[];
  variableOverrides?: Record<string, Record<string, unknown>>;
}
interface FakeImage { hash?: string; getSizeAsync(): Promise<{ width: number; height: number }>; getBytesAsync(): Promise<Uint8Array> }
/** What the plugin posts to its UI (progress.ts): run-begin / progress / run-end frames. */
export interface PostedMessage {
  type: string; source?: string; label?: string; phase?: string;
  page?: { index: number; of: number; name: string; pageId?: string };
  nodes?: number; assets?: number;
  /** progress.ts run-begin / progress, main.ts `cancel-ack`: which run; `cancel-ack`: whether the click stopped it */
  runId?: number; accepted?: boolean;
  /** progress.ts run-begin / queued: the bridge request a run serves */
  requestId?: string;
  /** main.ts `bridge-result` */
  id?: string; ok?: boolean; result?: unknown; error?: string;
  /** review.ts `review` (id = its ticket, lines, details, why, previewable, waitMs) / `review-state` (state, note) /
   *  `review-end` (id, end) / `review-shown` (text); main.ts `review-writes` (on) */
  lines?: ReviewCardLine[]; details?: string[]; why?: string; previewable?: boolean; waitMs?: number; end?: string; on?: boolean;
  state?: string; note?: string; text?: string;
  /** review.ts `review-picture` (id, kind, rows: each screen's before and after, more, drawing, putBack) */
  kind?: string; rows?: Array<{ name: string; before: { png?: Uint8Array; note?: string }; after: { png?: Uint8Array; note?: string } }>; more?: number; drawing?: boolean; putBack?: boolean;
  /** writes.ts `writes` (text, ok, applied: how many edits stayed) */
  applied?: number;
}
export interface FakeTeamLibrary {
  getAvailableLibraryVariableCollectionsAsync(): Promise<Array<{ name: string; key: string; libraryName: string }>>;
  getVariablesInLibraryCollectionAsync(key: string): Promise<Array<{ name: string; key: string; resolvedType: string }>>;
}
type FakePage = FakeNode & { selection: FakeNode[]; appendChild?: (node: FakeNode) => void; loadAsync?: () => Promise<void> };
export interface FakeFigma {
  mixed: symbol;
  showUI(): void;
  /** figma.on: the handler is kept (World.events fires it); "documentchange" throws as it does for a dynamic-page plugin
   *  that has not loaded every page (seen live). */
  on(type: string, callback: (event: unknown) => void): void;
  /** `onmessage` is main.ts's UI -> main handler once code.js has been evaluated. */
  ui: { onmessage: ((msg: unknown) => Promise<void>) | null; postMessage(m: PostedMessage): void };
  /** Per-user plugin storage, keyed like the real one (the bridge token, the Allow edits setting). */
  clientStorage: { getAsync(key: string): Promise<unknown>; setAsync(key: string, value: unknown): Promise<void> };
  /** Figma's toast; the fake records each message in `World.notified`, and each one taken down (its handle's cancel) in
   *  `World.toastsDown`. */
  notify(message: string, options?: { error?: boolean }): { cancel(): void };
  /** Figma's undo checkpoint; the fake counts calls in `World.undo.commits`. */
  commitUndo(): void;
  currentPage: FakePage;
  fileKey: string;
  root: FakeNode & { type: "DOCUMENT"; id: string; parent: null; removed: false; name: string; documentColorProfile: string; children: FakeNode[]; getPluginData: (key: string) => string; setPluginData: (key: string, value: string) => void };
  loadAllPagesAsync(): Promise<void>;
  /** Absent unless a case passes one: the plugin's reads must not need them (a read leaves the view alone). */
  setCurrentPageAsync?(page: FakePage): Promise<void>;
  viewport?: { scrollAndZoomIntoView(nodes: FakeNode[]): void; center?: { x: number; y: number } };
  getImageByHash(hash: string): FakeImage | null;
  /** Figma's createImage: the image added to the file (the world's `images` table, by a hash of its bytes), or a throw
   *  for bytes that are not a PNG, JPEG or GIF (as Figma's "Image type is unsupported") */
  createImage(data: Uint8Array): FakeImage & { hash: string };
  base64Decode(data: string): Uint8Array;
  getNodeByIdAsync(id: string): Promise<FakeNode | null>;
  getStyleByIdAsync(id: string): Promise<FakeNode | null>;
  importStyleByKeyAsync?(key: string): Promise<FakeNode>;
  importComponentByKeyAsync?(key: string): Promise<FakeNode>;
  importComponentSetByKeyAsync?(key: string): Promise<FakeNode>;
  getLocalPaintStylesAsync(): Promise<FakeNode[]>;
  getLocalTextStylesAsync(): Promise<FakeNode[]>;
  getLocalEffectStylesAsync(): Promise<FakeNode[]>;
  getLocalGridStylesAsync(): Promise<FakeNode[]>;
  getLocalCustomAnimationStylesAsync?(): Promise<FakeNode[]>;
  variables: {
    getLocalVariablesAsync(): Promise<FakeVariable[]>;
    getLocalVariableCollectionsAsync(): Promise<FakeCollection[]>;
    getVariableByIdAsync(id: string): Promise<FakeVariable | null>;
    getVariableCollectionByIdAsync(id: string): Promise<FakeCollection | null>;
    importVariableByKeyAsync?(key: string): Promise<FakeVariable>;
    setBoundVariableForPaint?(paint: FakeNode, field: string, variable: FakeVariable | null): FakeNode;
    setBoundVariableForEffect?(effect: FakeNode, field: string, variable: FakeVariable | null): FakeNode;
    createVariableAlias?(variable: FakeVariable): { type: "VARIABLE_ALIAS"; id: string };
    createVariableCollection?(name: string): FakeCollection;
    createVariable?(name: string, collection: FakeCollection, resolvedType: string): FakeVariable;
  };
  createPaintStyle?: () => FakeNode;
  createTextStyle?: () => FakeNode;
  createEffectStyle?: () => FakeNode;
  annotations?: { getAnnotationCategoriesAsync(): Promise<Array<{ id: string; label: string }>> };
  editorType?: string;
  teamLibrary?: FakeTeamLibrary;
  skipInvisibleInstanceChildren?: boolean;
  createFrame?: () => FakeNode;
  createNodeFromSvg?: (svg: string) => FakeNode;
  createText?: () => FakeNode;
  createComponent?: () => FakeNode;
  createSection?: () => FakeNode;
  createPage?: () => FakeNode;
  combineAsVariants?: (nodes: FakeNode[], parent: FakeNode) => FakeNode;
  loadFontAsync?: (font: { family: string; style: string }) => Promise<void>;
  listAvailableFontsAsync?: () => Promise<Array<{ fontName: { family: string; style: string } }>>;
  getFontFamilyVariationAxes?: (family: string) => string[] | null;
}

// ---- what code.js's `__designExport` hands back, typed by the producer contract the bridge consumes
// (bridge/src/doc-types.ts and the per-command replies in bridge/src/commands.ts). The plugin source
// builds these same doc-types shapes (serialize() returns IrNode, buildDesignSystem a DesignSystemDoc,
// the collectors the envelopes in figma-plugin/src/collect.ts), but its program — Plugin API typings
// included — is not visible to test/tsconfig.json, so the contract is restated here from doc-types.

/** A variables dump (variables.ts dumpVariables): all three arrays are always present. */
type DumpedVariables = VariablesDoc & Required<Pick<VariablesDoc, "collections" | "variables" | "hygiene">>;
/** components.ts buildDesignSystem: every section is always present. */
type DesignSystemOut = DesignSystemDoc & Required<Pick<DesignSystemDoc, "collections" | "variables" | "components" | "hygiene">> &
  { styles: Required<DesignSystemStyles> };
/** collect.ts screenResult */
interface SelectionResult extends ScreenReply { screen: ScreenExport & { manifest: Manifest }; variables: DumpedVariables; assets: Asset[] }
/** collect.ts collectFull */
export interface FullResult extends FullExportReply {
  designSystem: DesignSystemOut;
  layersDoc: LayersDoc & Required<Pick<LayersDoc, "layers" | "index" | "manifest">>;
  assets: Asset[];
}
/** collect.ts collectDesignSystemOnly / collectLibraryFile */
interface DesignSystemResult extends DesignSystemReply { designSystem: DesignSystemOut }
/** collect.ts summarize(): the ONLY shape the cheap index reads emit. The `undefined` fields are
 *  never emitted — an index is not an export (the [LIST]/[CHILDREN] checks assert exactly that). */
interface NodeSummary {
  name: string; id: string; type: string; w?: number; h?: number; hidden?: true; hasChildren?: boolean;
  childCount?: number; title?: string; distinctTexts?: string[];
  children?: undefined; fills?: undefined; layout?: undefined; tokens?: undefined;
}
interface ListPagesResult {
  exportedAt: string; file: string; depth: number;
  pages: Array<{ name: string; id: string; current?: true; unreadable?: true; frames?: NodeSummary[] }>;
  manifest: { pages: number; frames?: number; warnings: string[] };
  /** never emitted (asserted) */
  assets?: undefined;
}
export interface ListChildrenResult {
  exportedAt: string; id: string; name: string; type: string; children: NodeSummary[];
  manifest: { children: number; warnings: string[] };
  /** never emitted (asserted) */
  assets?: undefined;
}
/** writes.ts WriteResult (applied rows are `{ id }`; a variable-mode row adds collection/from/to) */
/** writes.ts applyWrites' reply: the bridge's wire contract (commands.ts), which the plugin builds. */
export type { WriteResult } from "../bridge/src/commands.ts";
interface WriteOp { op: string; [field: string]: unknown }
/** progress.ts RunInfo */
export interface RunInfo { source: "ui" | "bridge"; label: string; requestId?: string }
/** collect.ts ScreenshotResult (w/h/scale). */
interface ScreenshotOut { id: string; name: string; type: string; w?: number; h?: number; scale?: number; reference: string; manifest: Manifest; assets: Asset[] }
/** collect.ts CollectOpts */
interface CollectOpts extends Partial<Record<ReadOptName, boolean>> { allPages?: boolean; page?: string | string[] }
export interface DesignExportApi {
  serialize(node: FakeNode, depth: number, parentControlsLayout?: boolean): Promise<IrNode>;
  collectSelection(opts?: CollectOpts): Promise<SelectionResult>;
  collectNode(rawId: string, opts?: CollectOpts): Promise<SelectionResult>;
  collectFull(opts?: CollectOpts): Promise<FullResult>;
  collectDesignSystemOnly(opts?: CollectOpts): Promise<DesignSystemResult>;
  collectLibraryFile(opts?: CollectOpts & { asLibrary?: string }): Promise<DesignSystemResult>;
  buildDesignSystem(): Promise<DesignSystemOut>;
  listPages(opts?: { depth?: number }): Promise<ListPagesResult>;
  listChildren(rawId: string): Promise<ListChildrenResult>;
  listLibraries(): Promise<ListLibrariesReply>;
  collectLibraryComponents(sink?: (m: string) => void): Promise<CatalogComponent[]>;
  applyWrites(ops?: ReadonlyArray<WriteOp | ContractWriteOp>, images?: Record<string, string>): Promise<WriteResult>;
  serializeRun<T>(fn: () => Promise<T>, run: RunInfo): Promise<T>;
  requestCancel(runId: number): RunInfo | null;
  collectScreenshot(rawId: string, opts?: { scale?: number }): Promise<ScreenshotOut>;
  /** run.ts assetRetention: entries the run-owned asset array and dedupe tables still hold. */
  assetRetention(): { assets: number; byContent: number; byName: number };
}

// ---- the scene: what is in the file

/** A style lookup's answer: the style, or a thunk (to count lookups, or throw as a failing lookup does). */
type StyleEntry = FakeNode | (() => FakeNode | null);
export interface Scene {
  file?: { name?: string; colorProfile?: string; fileKey?: string; editorType?: string };
  /** figma.root.children */
  pages?: FakeNode[];
  /** figma.currentPage (its `selection` is replaced by `selection` below when that is given) */
  currentPage?: FakePage;
  selection?: FakeNode[];
  /** getNodeByIdAsync's table, by id */
  nodes?: Record<string, FakeNode>;
  /** getStyleByIdAsync's table, by id */
  styles?: Record<string, StyleEntry>;
  /** the getLocal*StylesAsync lists; `animation: null` = a runtime without getLocalCustomAnimationStylesAsync */
  localStyles?: { paint?: FakeNode[]; text?: FakeNode[]; effect?: FakeNode[]; grid?: FakeNode[]; animation?: FakeNode[] | null };
  /** this file's variables and collections: listed by getLocal*Async AND resolvable by id */
  variables?: Record<string, FakeVariable>;
  collections?: Record<string, FakeCollection>;
  /** a library's variables and collections: resolvable by id only, never listed (as the Plugin API does for consumed ones) */
  remote?: { variables?: Record<string, FakeVariable>; collections?: Record<string, FakeCollection> };
  /** getImageByHash's table, by hash */
  images?: Record<string, FakeImage>;
  teamLibrary?: FakeTeamLibrary;
  rootPluginData?: (key: string) => string;
  /** what figma.clientStorage holds when the plugin starts (e.g. `{ allowEdits: true }` saved last session) */
  clientStorage?: Record<string, unknown>;
  /** the plugin realm's setTimeout/clearTimeout (the real ones by default): a fake clock's, for a case that times out */
  timers?: PluginTimers;
  /** The designer at the window, for the review of a write (figma-plugin/src/review.ts). "approves" (the default): they
   *  have cleared "Review each change first" (unless `clientStorage` says otherwise) and press Apply on every card a
   *  write still waits on (a source edit, a batch over the layer limit) — what a case about something else than the
   *  review needs. "real": nobody answers a card and the box starts as the plugin leaves it (on): the review's own cases. */
  reviewer?: "approves" | "real";
  /** the most modes a collection may have (the file plan's limit): addMode past it throws as Figma's does */
  modeLimit?: number;
}
/** The timer pair the plugin's main thread has (review.ts waits on one), and with `now` the time its `Date` tells. */
export interface PluginTimers { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void; now?: () => number }
/** A fake clock (fake-clock.ts) as the plugin realm's timers: time moves only when the case advances it. */
export function clockTimers(clock: { after(ms: number, fn: () => void): () => void }): PluginTimers {
  // A handle is the clock's own cancel function, kept here by id so clearTimeout needs no cast.
  const cancels = new Map<number, () => void>();
  let seq = 0;
  return {
    setTimeout: (fn, ms) => { const id = ++seq; cancels.set(id, clock.after(ms, () => { cancels.delete(id); fn(); })); return id; },
    clearTimeout: (h) => { const id = typeof h === "number" ? h : -1; const c = cancels.get(id); cancels.delete(id); if (c) c(); },
  };
}
/** A fake clock as the plugin realm's timers AND its `Date` (`Date.now()`, `new Date()`): what the plugin measures
 *  with the clock (a hold from a write's arrival, the picture's time limits) then depends on `advance` alone, never on
 *  how busy the machine is. */
export function clockRealm(clock: { after(ms: number, fn: () => void): () => void; now(): number }): PluginTimers {
  return { ...clockTimers(clock), now: () => clock.now() };
}
/** `Date` telling `now()`'s time when asked for the present; a date built from a value is as ever. */
function dateAt(now: () => number): object {
  return class extends Date {
    constructor(v?: number | string) { super(v === undefined ? now() : v); }
    static override now(): number { return now(); }
  };
}
/** A scene with every table present: what a world's lookups read, live. */
export interface ResolvedScene {
  nodes: Record<string, FakeNode>;
  styles: Record<string, StyleEntry>;
  localStyles: { paint: FakeNode[]; text: FakeNode[]; effect: FakeNode[]; grid: FakeNode[]; animation: FakeNode[] | null };
  variables: Record<string, FakeVariable>;
  collections: Record<string, FakeCollection>;
  remote: { variables: Record<string, FakeVariable>; collections: Record<string, FakeCollection> };
  images: Record<string, FakeImage>;
}
/** Behaviour a scene cannot describe, set on the fake after it is built (`variables` is merged, not replaced). */
export type FakeOverrides = Partial<Omit<FakeFigma, "variables">> & { variables?: Partial<FakeFigma["variables"]> };

export interface World {
  figma: FakeFigma;
  api: DesignExportApi;
  scene: ResolvedScene;
  /** every message the plugin posted to its UI, in order (clear it with `posted.length = 0`) */
  posted: PostedMessage[];
  /** one UI -> main message through main.ts's handler; resolves to what the plugin posted while handling it */
  send(msg: unknown): Promise<PostedMessage[]>;
  /** every figma.notify message, in order */
  notified: string[];
  /** how many toasts the plugin took down (a notification handle's cancel) */
  toastsDown: { n: number };
  /** how many times the plugin called figma.commitUndo() (one Cmd-Z step ends at each), and how many steps Figma ended
   *  on its own: it ends the open step at each addComponentProperty, editComponentProperty and deleteComponentProperty
   *  call, the call included (seen live). A fake component counts those when its componentApi is given the world's `undo`
   *  (below); `onImplicit` runs at each one, to see the file as that step leaves it. A box, not a number or a getter, so
   *  it stays live through the `{ ...world }` spreads the harness helpers make. */
  undo: { commits: number; implicit: number; onImplicit: ((call: string) => void) | null };
  /** what clientStorage holds (seed it with Scene.clientStorage) */
  storage: Map<string, unknown>;
  /** Tick "Allow edits" the way the plugin window does (a set-allow-edits message) — what a write case needs. */
  allowEdits(on?: boolean): Promise<void>;
  /** Figma's change events, as the plugin subscribed to them: page.on("nodechange") and figma.on(…). */
  events: FakeEvents;
}

/** One entry of a nodechange batch, in the shape Figma sends it (seen live). */
export interface FakeNodeChange { type: "CREATE" | "DELETE" | "PROPERTY_CHANGE"; id: string; origin: "LOCAL" | "REMOTE"; node: FakeNode; properties?: string[] }
/** One entry of a stylechange batch (seen live): a delete has only `type`, `id` and `origin`. */
export interface FakeStyleChange { type: "STYLE_CREATE" | "STYLE_DELETE" | "STYLE_PROPERTY_CHANGE"; id: string; origin: "LOCAL" | "REMOTE"; style?: FakeNode; properties?: string[] }
export interface FakeEvents {
  /** how many handlers figma.on registered for `type` */
  count(type: string): number;
  /** how many nodechange handlers `page` has */
  pageHandlers(page: FakeNode): number;
  /** one nodechange batch on `page`: `{ nodeChanges }` to each of its handlers */
  nodeChanges(page: FakeNode, changes: FakeNodeChange[]): void;
  /** one stylechange batch: `{ styleChanges }` to each handler */
  styleChanges(changes: FakeStyleChange[]): void;
  /** any value as a batch, for a case about what is not Figma's shape: to `page`'s nodechange handlers, or with no page
   *  to the stylechange handlers. Returns what a handler threw, or null. */
  raw(page: FakeNode | null, batch: unknown): unknown;
  /** the designer opens `page`: figma.currentPage becomes it and currentpagechange fires */
  setCurrentPage(page: FakeNode & { selection?: FakeNode[] }): void;
}
/** A node made in Figma, as the batch says it: CREATE, then PROPERTY_CHANGE of its name, size and place (seen live). */
export function nodeCreated(node: FakeNode, origin: "LOCAL" | "REMOTE" = "LOCAL"): FakeNodeChange[] {
  const id = String(node.id);
  return [{ type: "CREATE", id, origin, node }, { type: "PROPERTY_CHANGE", id, origin, node, properties: ["name", "width", "height", "relativeTransform", "y"] }];
}
/** A child added to a frame: CREATE for the child and PROPERTY_CHANGE ["name","parent"] on it; the parent gets nothing (seen live). */
export function childAdded(child: FakeNode, origin: "LOCAL" | "REMOTE" = "LOCAL"): FakeNodeChange[] {
  const id = String(child.id);
  return [{ type: "CREATE", id, origin, node: child }, { type: "PROPERTY_CHANGE", id, origin, node: child, properties: ["name", "parent"] }];
}
export function nodeChanged(node: FakeNode, properties: string[], origin: "LOCAL" | "REMOTE" = "LOCAL"): FakeNodeChange {
  return { type: "PROPERTY_CHANGE", id: String(node.id), origin, node, properties };
}
/** A delete: the node removed (markRemoved: its name throws) and one DELETE for it alone, none for its children (seen live). */
export function nodeDeleted(node: FakeNode, origin: "LOCAL" | "REMOTE" = "LOCAL"): FakeNodeChange {
  return { type: "DELETE", id: String(node.id), origin, node: markRemoved(node) };
}
/** A style event: its id is `S:<hash>,<n>:<suffix>`, and the suffix changes on every event for the same style (seen live). */
export function styleEvent(type: FakeStyleChange["type"], hash: string, suffix: number, style?: FakeNode, properties?: string[], origin: "LOCAL" | "REMOTE" = "LOCAL"): FakeStyleChange {
  return { type, id: "S:" + hash + ",20:" + suffix, origin, ...(style && type !== "STYLE_DELETE" ? { style } : {}), ...(properties ? { properties } : {}) };
}

/** figma.mixed. One symbol for every world, so a fixture can carry it before its world exists. */
export const MIXED = Symbol("figma.mixed");

/** figma.skipInvisibleInstanceChildren's effect on one INSTANCE subtree, which a plain fixture does not have: while
 *  `skipping()` is true, `children` of the instance and of every node inside it omits the invisible nodes (and so
 *  their descendants) — "Defaults to true in Figma Dev Mode and false in Figma and FigJam", and when true "`children`
 *  and methods such as `findAll` exclude these invisible nodes" (Plugin API docs, figma.skipInvisibleInstanceChildren).
 *  Opt-in per fixture: `skipping` reads the case's own world, e.g. `() => w.figma.skipInvisibleInstanceChildren === true`.
 *  Rewrites `children` in place as a getter and returns the same node. Not modelled: find* on the instance, and the
 *  throw on reading a property of an already-held invisible node. */
export function skipAwareInstance(instance: FakeNode, skipping: () => boolean): FakeNode {
  const wire = (n: FakeNode): void => {
    const all = n.children;
    if (all === undefined) return; // a leaf has no `children` at all — keep it that way
    for (const c of all) wire(c);
    Object.defineProperty(n, "children", {
      configurable: true, enumerable: true,
      get: () => (skipping() ? all.filter((c) => c.visible !== false) : all),
    });
  };
  wire(instance);
  return instance;
}

/** The fields a held handle on a removed node still reads (seen live, #206): the rest throw. */
const REMOVED_READABLE = new Set(["id", "removed", "type"]);
/** What a removed node held, behind the getters that now throw (peekRemoved reads it). */
const removedFields = new WeakMap<object, Map<string, unknown>>();
/**
 * Figma's node.remove() as a plugin holding the node sees it: `removed` true, no parent, and every field but `id`,
 * `removed` and `type` throws when read, as Figma's does (seen live: `name` threw "in get_name: The node with id "1:8" does
 * not exist"; `id` and `removed` read). Its methods are fields too, so calling one throws the same way. Setting a field
 * still stores it (not modelled: whether Figma's setters throw). In place, so every reference to the node sees it: a
 * fixture node and a world's proxied one alike. A field defined non-configurable is left readable. Returns `n`.
 */
export function markRemoved(n: FakeNode): FakeNode {
  if (removedFields.has(n)) return n;
  const id = String(n.id);
  const kept = new Map<string, unknown>();
  removedFields.set(n, kept);
  // Out of its parent's layers, as in Figma.
  const p = n.parent;
  if (typeof p === "object" && p !== null && "children" in p) {
    const list = (p as FakeNode).children;
    if (Array.isArray(list) && list.includes(n)) (p as FakeNode).children = list.filter((k: FakeNode) => k !== n);
  }
  n.parent = null;
  n.removed = true;
  // Every value read first (a computed field can read another), then every field replaced.
  const fields: Array<[string, boolean]> = [];
  for (const key of Object.getOwnPropertyNames(n)) {
    if (REMOVED_READABLE.has(key)) continue;
    const d = Object.getOwnPropertyDescriptor(n, key);
    if (!d || !d.configurable) continue;
    let v: unknown;
    try { v = d.get ? d.get.call(n) : d.value; } catch { v = undefined; }
    kept.set(key, v);
    fields.push([key, d.enumerable === true]);
  }
  for (const [key, enumerable] of fields) {
    Object.defineProperty(n, key, {
      configurable: true, enumerable,
      get: () => { throw new Error("in get_" + key + ': The node with id "' + id + '" does not exist'); },
      set: (v: unknown) => { kept.set(key, v); },
    });
  }
  return n;
}
/** A field of a node as it was when markRemoved removed it (a test checking what stayed); the field itself when it was
 *  not removed. */
export function peekRemoved(n: FakeNode, key: string): unknown {
  const kept = removedFields.get(n);
  return kept ? kept.get(key) : n[key];
}

// ---- the plugin bundle: built once per process from the current sources
const built = await esbuild.build({ ...pluginBuildOptions(), write: false, logLevel: "silent" });
const bundleText = built.outputFiles?.[0]?.text;
if (bundleText === undefined) throw new Error("fake-figma: esbuild produced no bundle for figma-plugin/src/main.ts");
/** The file name the plugin runs under, which is how the fake tells its reads from a test's (readByPlugin). */
export const PLUGIN_BUNDLE_NAME = "figma-plugin/code.js (built from src/)";
const BUNDLE = new vm.Script(bundleText, { filename: PLUGIN_BUNDLE_NAME });
/** False when the committed figma-plugin/code.js is not what src/ builds to (run `bun figma-plugin/build.ts`). */
export const committedBundleFresh = fs.existsSync(CODE_JS) && fs.readFileSync(CODE_JS, "utf8") === bundleText;

// main.ts announces itself on every load; one line per world is noise. Everything else the plugin logs passes through.
const LOAD_LINE = /^\[export\] (main\.ts loaded|main thread ready)/;
const pluginConsole: Pick<Console, "log" | "info" | "warn" | "error" | "debug"> = {
  log: (...a: unknown[]) => { if (!(typeof a[0] === "string" && LOAD_LINE.test(a[0]))) console.log(...a); },
  info: (...a: unknown[]) => console.info(...a),
  warn: (...a: unknown[]) => console.warn(...a),
  error: (...a: unknown[]) => console.error(...a),
  debug: (...a: unknown[]) => console.debug(...a),
};

const API_MEMBERS: Record<keyof DesignExportApi, true> = {
  serialize: true, collectSelection: true, collectNode: true, collectFull: true, collectDesignSystemOnly: true, collectLibraryFile: true,
  buildDesignSystem: true, listPages: true, listChildren: true, listLibraries: true, collectLibraryComponents: true,
  applyWrites: true, serializeRun: true, requestCancel: true, collectScreenshot: true, assetRetention: true,
};
const missingApi = (c: Record<string, unknown>): string[] => Object.keys(API_MEMBERS).filter((k) => typeof c[k] !== "function");
// The one VM boundary: what code.js put on its global is untyped to this realm (see DesignExportApi). Narrowed by a
// runtime check — every API member present as a function — so a bundle that stopped exporting a method fails here by
// name, not as a TypeError at first use.
function isApi(c: Record<string, unknown>): c is Record<string, unknown> & DesignExportApi {
  return missingApi(c).length === 0;
}

const noop = (): void => {};

// ---- pages that are not loaded (manifest documentAccess "dynamic-page")

/** What Figma refuses on a page that is neither the current one nor loaded: the members the Plugin API typings say need
 *  PageNode.loadAsync first ("the node is a PageNode, you must first call PageNode.loadAsync"). The rest of a page (its
 *  name, id, parent, `on`…) has no such note and stays readable, and so does a layer found by id on such a page. */
const PAGE_NEEDS_LOAD = ["children", "appendChild", "insertChild", "findChildren", "findChild", "findAll", "findOne", "findAllWithCriteria", "findWidgetNodesByWidgetId", "exportAsync"] as const;
/** How a gated page asks the world that last handed it out. A page object put in a second world answers for that one from
 *  then on, in the first too (not modelled: two worlds reading one page in turn). */
const pageGates = new WeakMap<FakeNode, { refused(): boolean; loaded(): void }>();
/** The getters gatePage put on pages, so a page seen again is not wrapped twice. */
const gateGetters = new WeakSet<object>();
/** Whether the plugin's own code reads the field, rather than a test or a fake's method (whose appendChild reads the
 *  page's `children`): the first frame above the getter, past the engine's own (Reflect.get, Object.assign), is in the
 *  plugin bundle. */
function readByPlugin(): boolean {
  const frames = (new Error().stack ?? "").split("\n").filter((l) => /^\s*at /.test(l));
  // [0] this function, [1] the getter, then who reads
  return (frames.slice(2).find((l) => !/\(?(native|unknown|\[native code\])(:\d+)*\)?$/.test(l.trim())) ?? "").includes(PLUGIN_BUNDLE_NAME);
}
/** Make page `p` refuse, to the plugin only, what Figma refuses before its load. In place, so a page keeps its identity;
 *  a field a case sets later goes through (or is wrapped when the page is next seen). A stub with no `loadAsync` cannot
 *  be loaded, so it is never refused. */
function gatePage(p: FakeNode, gate: { refused(): boolean; loaded(): void }): void {
  if (removedFields.has(p)) return; // its fields throw already (markRemoved)
  pageGates.set(p, gate);
  for (const key of [...PAGE_NEEDS_LOAD, "loadAsync"]) {
    const d = Object.getOwnPropertyDescriptor(p, key);
    if (!d || !d.configurable || (d.get && gateGetters.has(d.get))) continue;
    let slot: unknown = d.value;
    const read = (): unknown => (d.get ? d.get.call(p) : slot);
    const get = key === "loadAsync"
      ? function (): unknown {
          const load = read();
          if (typeof load !== "function") return load;
          // The world that asked for the load is the one it counts for.
          return async (): Promise<void> => { const asked = pageGates.get(p); await load.call(p); asked?.loaded(); };
        }
      : function (): unknown {
          const refused = (): boolean => pageGates.get(p)?.refused() === true && typeof p.loadAsync === "function";
          if (refused() && readByPlugin()) {
            const refuse = (): never => { throw new Error("in " + (key === "children" ? "get_children" : key) + ": the page " + JSON.stringify(p.name) + " is not loaded; call page.loadAsync() first (fake Figma, dynamic-page)"); };
            if (key === "children") return refuse();
            // A method is there to be read (`typeof page.findAll`), and refuses when called, unless the page has loaded by then.
            const method = read();
            return typeof method === "function" ? (...args: unknown[]): unknown => (refused() ? refuse() : method.apply(p, args)) : method;
          }
          return read();
        };
    gateGetters.add(get);
    const set = d.get ? d.set : (v: unknown): void => { slot = v; };
    Object.defineProperty(p, key, { configurable: true, enumerable: d.enumerable === true, get, ...(set ? { set } : {}) });
  }
}

/** A fresh world: `base` with `delta` over it (tables merged by key, everything else replaced), then `overrides`. */
export function fakeWorld(base: Scene, delta: Scene = {}, overrides: FakeOverrides = {}): World {
  const scene: ResolvedScene = {
    nodes: { ...base.nodes, ...delta.nodes },
    styles: { ...base.styles, ...delta.styles },
    localStyles: {
      paint: [], text: [], effect: [], grid: [], animation: [],
      ...base.localStyles, ...delta.localStyles,
    },
    variables: { ...base.variables, ...delta.variables },
    collections: { ...base.collections, ...delta.collections },
    remote: {
      variables: { ...base.remote?.variables, ...delta.remote?.variables },
      collections: { ...base.remote?.collections, ...delta.remote?.collections },
    },
    images: { ...base.images, ...delta.images },
  };
  const file = { ...base.file, ...delta.file };
  // The page object itself, not a copy: a case's page may have getters, or be the same object it also puts in `nodes`.
  const currentPage = delta.currentPage ?? base.currentPage ?? { name: "Page 1", selection: [], children: [] };
  const selection = delta.selection ?? base.selection;
  if (selection) currentPage.selection = selection;
  // Figma's document node (figma.root): every page's parent, so the top of every attached node's parent chain (the
  // write path counts a node only when its chain climbs to it: node-lookup.ts). A page the scene gives with no parent
  // is the root's: the current page, the scene's pages, any a case puts in `root.children` later, and one a lookup by id
  // finds. A node the scene gives with no `parent` field at all is on the current page once a lookup by id finds it; a
  // case that means one detached from the document (a soft-deleted main component, a library one) says `parent: null`.
  let pageList: FakeNode[] = [];
  // Which pages the plugin may read inside (gatePage): the current one, each one its loadAsync resolved for, and every
  // page once loadAllPagesAsync has. One that was current stays loaded.
  let openPage: FakePage = currentPage;
  let everyPage = false;
  const loadedPages = new WeakSet<FakeNode>([currentPage]);
  const gated = (p: FakeNode): void => gatePage(p, { refused: () => !everyPage && !loadedPages.has(p), loaded: () => { loadedPages.add(p); } });
  const gatePageOf = (n: FakeNode | null): void => {
    try {
      for (let a = n; a && !removedFields.has(a); a = (a.parent as FakeNode | null | undefined) ?? null) if (a.type === "PAGE") { gated(a); return; }
    } catch { /* a node made to throw when its parent is read: that is for the plugin to meet, not the lookup */ }
  };
  const adopt = (p: FakeNode): void => { gated(p); if (p.parent === undefined) p.parent = root; };
  const root: FakeFigma["root"] = {
    type: "DOCUMENT", id: "0:0", parent: null, removed: false,
    name: file.name ?? "", documentColorProfile: file.colorProfile ?? "",
    get children() { for (const p of pageList) gated(p); return pageList; }, // again: a case may have added fields since
    set children(list: FakeNode[]) { pageList = list; for (const p of list) adopt(p); },
    getPluginData: (k) => rootData.get(k) ?? (rootPluginData ? rootPluginData(k) : ""),
    setPluginData: (k, v) => { if (v === "") rootData.delete(k); else rootData.set(k, v); },
  };
  const onCurrentPage = (n: FakeNode): FakeNode => {
    if (n.type === "PAGE") adopt(n);
    else if (n.type !== "DOCUMENT" && !("parent" in n)) n.parent = currentPage;
    return n;
  };
  const posted: PostedMessage[] = [];
  const notified: string[] = [];
  const undo: World["undo"] = { commits: 0, implicit: 0, onImplicit: null };
  const reviewer = delta.reviewer ?? base.reviewer ?? "approves";
  const storage = new Map<string, unknown>(Object.entries({ ...(reviewer === "approves" ? { reviewWrites: false } : {}), ...(delta.clientStorage ?? base.clientStorage ?? {}) }));
  const toastsDown = { n: 0 };
  const rootPluginData = delta.rootPluginData ?? base.rootPluginData;
  // The document's own plugin data: what the plugin sets reads back; anything else is what the scene says (or "").
  const rootData = new Map<string, string>();
  const teamLibrary = delta.teamLibrary ?? base.teamLibrary;
  root.children = delta.pages ?? base.pages ?? [];
  adopt(currentPage);

  // Figma's change events: figma.on keeps its handlers by type, and each page gets an `on` for "nodechange" (kept out of
  // the page's own keys, so nothing that walks a page sees it).
  type Handler = (event: unknown) => void;
  const figmaHandlers = new Map<string, Handler[]>();
  const pageHandlers = new Map<FakeNode, Handler[]>();
  const wirePage = (p: FakeNode): void => {
    if (typeof p.on === "function") return;
    Object.defineProperty(p, "on", {
      configurable: true, enumerable: false,
      value: (type: string, cb: Handler) => {
        if (type !== "nodechange") throw new Error("in on: a page only emits nodechange");
        pageHandlers.set(p, [...(pageHandlers.get(p) ?? []), cb]);
      },
    });
  };
  wirePage(currentPage);
  for (const p of pageList) wirePage(p);

  const figma: FakeFigma = {
    mixed: MIXED,
    showUI: noop,
    on: (type, cb) => {
      if (type === "documentchange") throw new Error("in on: Cannot register documentchange handler in incremental mode without calling figma.loadAllPagesAsync first.");
      figmaHandlers.set(type, [...(figmaHandlers.get(type) ?? []), cb]);
    },
    ui: {
      onmessage: null,
      postMessage: (m) => {
        posted.push(m);
        // The approving designer answers a card on the next turn, the way a click arrives after the card is drawn.
        if (reviewer === "approves" && m.type === "review" && typeof m.id === "string") {
          const id = m.id;
          setTimeout(() => { void figma.ui.onmessage?.({ type: "review-answer", id, action: "apply" }); }, 0);
        }
      },
    },
    clientStorage: { getAsync: async (k) => storage.get(k), setAsync: async (k, v) => { storage.set(k, v); } },
    notify: (m) => { notified.push(m); return { cancel: () => { toastsDown.n++; } }; },
    commitUndo: () => { undo.commits++; },
    currentPage,
    fileKey: file.fileKey ?? "",
    root,
    loadAllPagesAsync: async () => {},
    getImageByHash: (hash) => scene.images[hash] ?? null,
    createImage: (data) => {
      const s = sniffImage(data);
      if ("error" in s) throw new Error("Image type is unsupported");
      const hash = crypto.createHash("sha1").update(data).digest("hex");
      const bytes = new Uint8Array(data);
      const img = { hash, getSizeAsync: async () => ({ width: s.w, height: s.h }), getBytesAsync: async () => bytes };
      scene.images[hash] = img;
      return img;
    },
    base64Decode: (data) => new Uint8Array(Buffer.from(data, "base64")),
    getNodeByIdAsync: async (id) => { const n = scene.nodes[id]; return n ? onCurrentPage(n) : null; },
    getStyleByIdAsync: async (id) => {
      const s = scene.styles[id];
      return typeof s === "function" ? s() : s ?? null;
    },
    getLocalPaintStylesAsync: async () => scene.localStyles.paint,
    getLocalTextStylesAsync: async () => scene.localStyles.text,
    getLocalEffectStylesAsync: async () => scene.localStyles.effect,
    getLocalGridStylesAsync: async () => scene.localStyles.grid,
    variables: {
      getLocalVariablesAsync: async () => Object.values(scene.variables),
      getLocalVariableCollectionsAsync: async () => Object.values(scene.collections),
      getVariableByIdAsync: async (id) => scene.variables[id] ?? scene.remote.variables[id] ?? null,
      getVariableCollectionByIdAsync: async (id) => scene.collections[id] ?? scene.remote.collections[id] ?? null,
    },
    ...(file.editorType !== undefined ? { editorType: file.editorType } : {}),
    ...(teamLibrary ? { teamLibrary } : {}),
  };
  if (scene.localStyles.animation !== null) figma.getLocalCustomAnimationStylesAsync = async () => scene.localStyles.animation ?? [];
  const { variables: dsVariables, ...dsStyles } = designSystemWrites(scene, delta.modeLimit ?? base.modeLimit);
  Object.assign(figma, dsStyles);
  Object.assign(figma.variables, dsVariables);
  Object.defineProperty(figma, "currentPage", { configurable: true, enumerable: true, get: () => openPage, set: (p: FakePage) => { openPage = p; gated(p); loadedPages.add(p); } });
  // Whatever answers a lookup (a case may put its own in), the page the node is on, or is, is gated.
  let lookup: FakeFigma["getNodeByIdAsync"] = figma.getNodeByIdAsync;
  Object.defineProperty(figma, "getNodeByIdAsync", {
    configurable: true, enumerable: true,
    // What it is when read, so a case can wrap the one before it.
    get: () => { const now = lookup; return async (id: string): Promise<FakeNode | null> => { const n = await now.call(figma, id); gatePageOf(n); return n; }; },
    set: (f: FakeFigma["getNodeByIdAsync"]) => { lookup = f; },
  });
  let loadAll: unknown = figma.loadAllPagesAsync;
  Object.defineProperty(figma, "loadAllPagesAsync", {
    configurable: true, enumerable: true,
    get: () => { const now = loadAll; return typeof now === "function" ? async (): Promise<void> => { await (now as () => Promise<void>).call(figma); everyPage = true; } : now; },
    set: (v: unknown) => { loadAll = v; },
  });
  const { variables: varOverrides, ...rest } = overrides;
  Object.assign(figma, rest);
  if (varOverrides) Object.assign(figma.variables, varOverrides);

  const timers = delta.timers ?? base.timers;
  const context: Record<string, unknown> = {
    figma, __html__: "<ui/>", Promise, JSON, Math, Array, Object, Symbol, Map, Set, Date: timers?.now ? dateAt(timers.now) : Date, console: pluginConsole,
    parseInt, Number, String, Boolean, isNaN, undefined,
    setTimeout: timers ? timers.setTimeout : setTimeout,
    clearTimeout: timers ? timers.clearTimeout : clearTimeout,
  };
  vm.createContext(context);
  BUNDLE.runInContext(context);
  // code.js is an esbuild IIFE bundle; it exposes its read API on a namespaced global.
  const exported = context.__designExport;
  const api: Record<string, unknown> = typeof exported === "object" && exported !== null ? { ...exported } : {};
  if (!isApi(api)) throw new Error(`code.js did not expose the export API: missing ${missingApi(api).join(", ")}`);

  const send = async (msg: unknown): Promise<PostedMessage[]> => {
    const handler = figma.ui.onmessage;
    if (!handler) throw new Error("code.js did not register figma.ui.onmessage");
    const from = posted.length;
    await handler(msg);
    return posted.slice(from);
  };
  const events: FakeEvents = {
    count: (type) => (figmaHandlers.get(type) ?? []).length,
    pageHandlers: (page) => (pageHandlers.get(page) ?? []).length,
    nodeChanges: (page, changes) => { for (const h of pageHandlers.get(page) ?? []) h({ nodeChanges: changes }); },
    styleChanges: (changes) => { for (const h of figmaHandlers.get("stylechange") ?? []) h({ styleChanges: changes }); },
    raw: (page, batch) => {
      try { for (const h of (page ? pageHandlers.get(page) : figmaHandlers.get("stylechange")) ?? []) h(batch); } catch (e) { return e; }
      return null;
    },
    setCurrentPage: (page) => {
      wirePage(page);
      adopt(page);
      figma.currentPage = Object.assign(page, { selection: Array.isArray(page.selection) ? page.selection : [] });
      for (const h of figmaHandlers.get("currentpagechange") ?? []) h(undefined);
    },
  };
  return {
    figma, api, scene, posted, send, notified, toastsDown, storage, events,
    undo,
    async allowEdits(on = true) { await send({ type: "set-allow-edits", allowed: on }); },
  };
}

/** What creates a design system (figma-plugin/src/creates.ts): collections with modes, variables and paint, text and
 *  effect styles, made into the world's live tables (so a lookup finds them at once) and removed from them again, with
 *  the binding helpers that go with them. A colour value is checked for its shape and an alias for a loop, as Figma's
 *  are; a mode past `modeLimit` is refused with Figma's message. Every world has them: a case can override any. */
function designSystemWrites(scene: ResolvedScene, modeLimit: number | undefined): Pick<FakeFigma, "createPaintStyle" | "createTextStyle" | "createEffectStyle"> & { variables: Partial<FakeFigma["variables"]> } {
  let seq = 0;
  const alias = (id: string): { type: "VARIABLE_ALIAS"; id: string } => ({ type: "VARIABLE_ALIAS", id });
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
  const aliasTo = (x: unknown): string | null => (isObj(x) && x.type === "VARIABLE_ALIAS" && typeof x.id === "string" ? x.id : null);
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set<string>();
    const queue = [from];
    while (queue.length) {
      const id = queue.shift();
      if (id === undefined || seen.has(id)) continue;
      if (id === to) return true;
      seen.add(id);
      const v = scene.variables[id] ?? scene.remote.variables[id];
      for (const x of Object.values(v?.valuesByMode ?? {})) { const a = aliasTo(x); if (a) queue.push(a); }
    }
    return false;
  };
  const DEFAULTS: Record<string, unknown> = { COLOR: { r: 0, g: 0, b: 0, a: 1 }, FLOAT: 0, STRING: "", BOOLEAN: false };
  const style = (type: string, fields: Record<string, unknown>, list: () => FakeNode[]): FakeNode => {
    const n = ++seq;
    const id = `S:new${n},`;
    const st: FakeNode = {
      id, key: `new-style-${n}`, type, name: type === "TEXT" ? "Text style" : "Style", description: "", remote: false, ...fields,
      getStyleConsumersAsync: async () => [],
      remove() { const l = list(); const i = l.indexOf(st); if (i >= 0) l.splice(i, 1); delete scene.styles[id]; },
    };
    list().push(st);
    scene.styles[id] = st;
    return st;
  };
  return {
    createPaintStyle: () => {
      const st = style("PAINT", {}, () => scene.localStyles.paint);
      // Assigned as Figma does it: a freshly bound paint's opacity is reset (assignedPaints).
      let paints: unknown = [];
      Object.defineProperty(st, "paints", { enumerable: true, configurable: true, get: () => paints, set: (v: unknown) => { paints = assignedPaints(v, variableColor(scene.variables)); } });
      return st;
    },
    createEffectStyle: () => style("EFFECT", { effects: [] }, () => scene.localStyles.effect),
    createTextStyle: () => {
      const st = style("TEXT", {
        fontName: { family: "Inter", style: "Regular" }, fontSize: 12, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 },
        textCase: "ORIGINAL", textDecoration: "NONE", paragraphSpacing: 0, paragraphIndent: 0, boundVariables: {},
      }, () => scene.localStyles.text);
      st.setBoundVariable = (field: string, v: FakeVariable | null) => {
        const b: Record<string, unknown> = isObj(st.boundVariables) ? { ...st.boundVariables } : {};
        if (v === null) delete b[field]; else b[field] = alias(v.id);
        st.boundVariables = b;
      };
      return st;
    },
    variables: {
      createVariableAlias: (v) => alias(v.id),
      setBoundVariableForPaint: paintBound,
      setBoundVariableForEffect: (e, field, v) => {
        const b: Record<string, unknown> = isObj(e.boundVariables) ? { ...e.boundVariables } : {};
        if (v === null) delete b[field]; else b[field] = alias(v.id);
        return { ...e, boundVariables: b };
      },
      createVariableCollection: (name) => {
        const n = ++seq;
        const id = `VariableCollectionId:new:${n}`;
        const variablesOf = (): FakeVariable[] => Object.values(scene.variables).filter((v) => v.variableCollectionId === id);
        const c: FakeCollection & Record<string, unknown> = {
          id, name, key: `new-collection-${n}`, remote: false, isExtension: false, hiddenFromPublishing: false,
          modes: [{ modeId: `${n}:0`, name: "Mode 1" }], defaultModeId: `${n}:0`, variableIds: [],
          addMode(modeName: string) {
            if (modeLimit !== undefined && c.modes.length >= modeLimit) throw new Error(`in addMode: Limited to ${modeLimit} modes only`);
            const modeId = `${n}:${c.modes.length + seq++}`;
            c.modes = [...c.modes, { modeId, name: modeName }];
            // A new mode starts with each variable's default-mode value, as in Figma.
            for (const v of variablesOf()) v.valuesByMode = { ...v.valuesByMode, [modeId]: v.valuesByMode[c.defaultModeId] };
            return modeId;
          },
          renameMode(modeId: string, newName: string) {
            if (!c.modes.some((m) => m.modeId === modeId)) throw new Error(`in renameMode: no mode ${modeId}`);
            c.modes = c.modes.map((m) => (m.modeId === modeId ? { ...m, name: newName } : m));
          },
          removeMode(modeId: string) {
            c.modes = c.modes.filter((m) => m.modeId !== modeId);
            for (const v of variablesOf()) { const rest = { ...v.valuesByMode }; delete rest[modeId]; v.valuesByMode = rest; }
          },
          remove() {
            for (const v of variablesOf()) delete scene.variables[v.id];
            delete scene.collections[id];
          },
        };
        scene.collections[id] = c;
        return c;
      },
      createVariable: (name, collection, resolvedType) => {
        const id = `VariableID:new:${++seq}`;
        const coll = scene.collections[collection.id];
        if (!coll) throw new Error("in createVariable: no such collection");
        const v: FakeVariable & Record<string, unknown> = {
          id, name, key: `new-variable-${seq}`, resolvedType, variableCollectionId: coll.id, scopes: ["ALL_SCOPES"], codeSyntax: {}, remote: false, description: "",
          valuesByMode: Object.fromEntries(coll.modes.map((m) => [m.modeId, DEFAULTS[resolvedType]])),
          setValueForMode(modeId: string, value: unknown) {
            const now = scene.collections[v.variableCollectionId];
            if (!now || !now.modes.some((m) => m.modeId === modeId)) throw new Error(`in setValueForMode: invalid mode ${modeId}`);
            const to = aliasTo(value);
            if (to !== null && reaches(to, id)) throw new Error("in setValueForMode: the alias would make a cycle");
            if (to === null && resolvedType === "COLOR" && !(isObj(value) && "r" in value)) throw new Error("in setValueForMode: a colour variable takes RGB(A) or an alias");
            v.valuesByMode = Object.freeze({ ...v.valuesByMode, [modeId]: value }); // a fresh frozen object, as Figma hands back
          },
          remove() { delete scene.variables[id]; coll.variableIds = (coll.variableIds ?? []).filter((x) => x !== id); },
        };
        scene.variables[id] = v;
        coll.variableIds = [...(coll.variableIds ?? []), id];
        return v;
      },
    },
  };
}

/** The text-run API on a fake TEXT node whose formatting is one run (its own fields): getStyledTextSegments answers one
 *  segment with the fields asked for, each getRange* reads the node's own field and each setRange* sets it, and range
 *  variable bindings live in `rangeBound` — what the plugin's write path uses to keep a text as it was and put it back
 *  (figma-plugin/src/patch.ts keepText). Returns the same node. A text with several runs: test/harness/writes.ts runText. */
/** What a text's range properties read when nothing set them (Figma's defaults). */
export const TEXT_RANGE_DEFAULTS: Readonly<Record<string, unknown>> = {
  textDecorationStyle: null, textDecorationOffset: null, textDecorationThickness: null, textDecorationColor: null, textDecorationSkipInk: null,
  paragraphSpacing: 0, paragraphIndent: 0, listOptions: { type: "NONE" }, listSpacing: 0, indentation: 0, hyperlink: null, textWrapStyle: "NONE",
};
/** What a text range holds once `list` is set as its fills (setRangeFills), as Figma does it (seen live, #177): a SOLID
 *  paint bound to a colour variable at opacity 1, however it was given (fresh, read back, set twice). */
export function rangePaints(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((p: unknown) => {
    const paint = typeof p === "object" && p !== null ? (p as FakeNode) : null;
    const bv = paint ? (paint.boundVariables as { color?: unknown } | undefined) : undefined;
    return paint && paint.type === "SOLID" && bv && bv.color && paint.opacity !== undefined ? { ...paint, opacity: 1 } : p;
  });
}
/** The suffixes of the getRange* / setRange* methods a fake text answers. */
export const TEXT_RANGE_METHODS = ["FontName", "FontSize", "LineHeight", "LetterSpacing", "TextCase", "TextDecoration", "TextDecorationStyle", "TextDecorationOffset",
  "TextDecorationThickness", "TextDecorationColor", "TextDecorationSkipInk", "ParagraphSpacing", "ParagraphIndent", "ListOptions", "ListSpacing", "Indentation",
  "Hyperlink", "TextWrapStyle", "Fills"];
export function textRuns<T extends FakeNode>(node: T): T {
  const n: FakeNode = node;
  const styleField = (k: string): boolean => k === "textStyleId" || k === "fillStyleId";
  const bound = (): Record<string, unknown> => (typeof n.rangeBound === "object" && n.rangeBound !== null ? { ...(n.rangeBound as Record<string, unknown>) } : {});
  const RANGE = TEXT_RANGE_METHODS;
  const field = (f: string): string => f.charAt(0).toLowerCase() + f.slice(1);
  const read = (f: string): unknown => (n[f] !== undefined ? n[f] : styleField(f) ? "" : TEXT_RANGE_DEFAULTS[f]);
  Object.assign(n, {
    getStyledTextSegments: (fields: readonly string[]) => {
      const chars = String(n.characters ?? "");
      if (!chars.length) return [];
      const seg: Record<string, unknown> = { start: 0, end: chars.length, characters: chars };
      for (const f of fields) seg[f] = f === "boundVariables" ? bound() : read(f);
      return Object.freeze([Object.freeze(seg)]); // Figma's arrays and segments are frozen
    },
    getRangeTextStyleId: () => n.textStyleId ?? "",
    getRangeFillStyleId: () => n.fillStyleId ?? "",
    setRangeTextStyleIdAsync: async (_s: number, _e: number, id: string) => {
      if (typeof n.setTextStyleIdAsync === "function" && id) await (n.setTextStyleIdAsync as (id: string) => Promise<void>)(id);
      else n.textStyleId = id;
      // Set through the RANGE setter, a style's link shows up as an override of it (seen live in Figma); the node's own
      // setTextStyleIdAsync starts with none.
      n.textStyleOverrides = id ? ["hyperlink"] : [];
    },
    setRangeFillStyleIdAsync: async (_s: number, _e: number, id: string) => { n.fillStyleId = id; },
    getRangeBoundVariable: (_s: number, _e: number, f: string) => bound()[f] ?? null,
    setRangeBoundVariable: (_s: number, _e: number, f: string, v: { id: string } | null) => {
      const b = bound();
      if (v === null) delete b[f]; else b[f] = { type: "VARIABLE_ALIAS", id: v.id };
      n.rangeBound = b;
    },
    // The range reads can differ in form from the segment reads (seen live: a link that is none, and float noise): a
    // getRange* answers undefined for a link that is none, and a letter spacing a hair off.
    ...Object.fromEntries(RANGE.map((f) => ["getRange" + f, () => {
      const v = read(field(f));
      if (f === "Hyperlink" && v === null) return undefined;
      if (f === "LetterSpacing" && typeof v === "object" && v !== null && typeof (v as { value?: unknown }).value === "number") return { ...v, value: (v as { value: number }).value + 1e-7 };
      return v;
    }])),
    // On styled text a decoration or a link is an override of the style, even set to the value it had; a font, a size, a height,
    // a spacing or a case takes the text out of its style; a list or a paint is none of the style's (as charText's below).
    ...Object.fromEntries(RANGE.map((f) => ["setRange" + f, (_s: number, _e: number, v: unknown) => {
      n[field(f)] = f === "Fills" ? rangePaints(v) : v;
      if (n.textStyleId && CHAR_OVERRIDE[field(f)]) n.textStyleOverrides = [...new Set([...(Array.isArray(n.textStyleOverrides) ? n.textStyleOverrides as string[] : []), CHAR_OVERRIDE[field(f)]])];
      if (n.textStyleId && CHAR_DETACHES.includes(field(f))) { n.textStyleId = ""; n.textStyleOverrides = []; }
    }])),
  });
  if (n.textStyleId === undefined) n.textStyleId = "";
  return node;
}

/** `n`, a `rich` text, as Figma leaves one a plugin then recolours part by part (seen live, #429): its own `fills`, fill
 *  style and `boundVariables.fills` go on answering what they do now, whatever its parts are given, until its `fills` are set. */
export function keepsOldPaint(n: FakeNode): void {
  const live = Object.getOwnPropertyDescriptor(n, "fills"), liveStyle = Object.getOwnPropertyDescriptor(n, "fillStyleId"), old = n.fills, oldStyle = n.fillStyleId;
  if (!live?.get || !live.set || !liveStyle?.set) throw new Error("keepsOldPaint: not a text formatted per character");
  const ids = (Array.isArray(old) ? old as Array<{ boundVariables?: { color?: unknown } }> : []).flatMap((p) => (p.boundVariables?.color ? [p.boundVariables.color] : []));
  if (ids.length) n.boundVariables = { ...(n.boundVariables as object | undefined), fills: ids };
  Object.defineProperty(n, "fills", { enumerable: true, configurable: true, get: () => old, set: (v: unknown) => { Object.defineProperties(n, { fills: live, fillStyleId: liveStyle }); n.fills = v; } });
  Object.defineProperty(n, "fillStyleId", { enumerable: true, configurable: true, get: () => oldStyle, set: (v: unknown) => { Object.defineProperties(n, { fills: live, fillStyleId: liveStyle }); n.fillStyleId = v; } });
}

/** The per-character fields charText keeps, with what a new text's characters have. */
const CHAR_FIELDS = ["fontName", "fontSize", "fills", "lineHeight", "letterSpacing", "textCase", "textDecoration", "hyperlink", "listOptions", "indentation", "paragraphIndent", "textStyleId", "textStyleOverrides", "fillStyleId"] as const;
/** Over a text style: the override a raw range setter records (Figma keeps the style), else the field detaches the style
 *  from the range (seen live for a weight picked by hand; the same rule as patch.ts STYLE_OWNED). */
/** Seen live (#186): a plugin's range decoration and link keep the style as overrides; its range font (a weight) detaches
 *  the style like a size does (no SEMANTIC_WEIGHT, unlike ⌘B in the editor). */
const CHAR_OVERRIDE: Readonly<Record<string, string>> = { textDecoration: "TEXT_DECORATION", hyperlink: "HYPERLINK" };
const CHAR_DETACHES: readonly string[] = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase"];
/**
 * A fake TEXT (`n`, its own raw fields) formatted per character, the way Figma keeps a text: each character has its font,
 * size, paints, spacing, case, decoration, link, list, nesting and text style. A node-level field reads the characters'
 * one value or MIXED and sets every character; setting `characters` gives the new text the first character's formatting;
 * each setRange* sets its range (a list and a nesting widen to whole paragraphs), needing the range's fonts loaded (and a
 * new font); over a text style a decoration and a link are overrides, a font, size, height, spacing or case detach the
 * style; setRangeTextStyleIdAsync gives its range the style's font, size and decoration, keeping the overrides it had.
 * getStyledTextSegments groups equal characters (frozen, as Figma's). `calls` logs every range set, in order.
 */
export function charText(n: FakeNode, o: { fontLoaded(f: unknown): boolean; style(id: string): FakeNode | undefined }): { calls: Array<[string, number, number, unknown]> } {
  const calls: Array<[string, number, number, unknown]> = [];
  const base: Record<string, unknown> = {
    fontName: n.fontName ?? { family: "Inter", style: "Regular" }, fontSize: n.fontSize ?? 12, fills: n.fills ?? [], lineHeight: n.lineHeight ?? { unit: "AUTO" },
    letterSpacing: n.letterSpacing ?? { unit: "PERCENT", value: 0 }, textCase: n.textCase ?? "ORIGINAL", textDecoration: n.textDecoration ?? "NONE",
    hyperlink: null, listOptions: { type: "NONE" }, indentation: 0, paragraphIndent: n.paragraphIndent ?? 0, textStyleId: n.textStyleId ?? "", textStyleOverrides: [], fillStyleId: n.fillStyleId ?? "",
  };
  let text = String(n.characters ?? "");
  let chars: Array<Record<string, unknown>> = Array.from(text, () => ({ ...base }));
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const uniform = (f: string, s = 0, e = chars.length): unknown => {
    if (!chars.length) return base[f];
    const part = chars.slice(s, e);
    return part.every((c) => same(c[f], part[0]?.[f])) ? part[0]?.[f] : MIXED;
  };
  const needFonts = (s: number, e: number, what: string): void => {
    for (const c of chars.slice(s, e)) if (!o.fontLoaded(c.fontName)) throw new Error("in Figma: font " + JSON.stringify(c.fontName) + " is not loaded (" + what + ")");
  };
  const set = (f: string, s: number, e: number, v: unknown): void => {
    for (const c of chars.slice(s, e)) {
      c[f] = v;
      if (f === "fills") c.fillStyleId = ""; // new paints detach the paint style, as in Figma
      if (c.textStyleId && CHAR_OVERRIDE[f]) c.textStyleOverrides = [...new Set([...(c.textStyleOverrides as string[]), CHAR_OVERRIDE[f]])];
      if (c.textStyleId && CHAR_DETACHES.includes(f)) { c.textStyleId = ""; c.textStyleOverrides = []; }
    }
  };
  /** [s, e) widened to the paragraphs it touches, each with the line break that ends it. */
  const paragraph = (s: number, e: number): [number, number] => {
    const from = s === 0 ? 0 : text.lastIndexOf("\n", s - 1) + 1;
    const nl = text.indexOf("\n", Math.max(s, e - 1));
    return [from, nl < 0 ? text.length : nl + 1]; // the line break is its paragraph's
  };
  /** …but an indent set on a range that ends with the line break is the next paragraph's too (seen live). */
  const indented = (s: number, e: number): [number, number] => {
    const nl = text[e - 1] === "\n" ? text.indexOf("\n", e) : -2;
    return nl === -2 ? paragraph(s, e) : [paragraph(s, e)[0], nl < 0 ? text.length : nl + 1];
  };
  for (const f of CHAR_FIELDS) {
    Object.defineProperty(n, f, {
      enumerable: true, configurable: true,
      get: () => uniform(f),
      set: (v: unknown) => { if (!chars.length) base[f] = v; for (const c of chars) c[f] = v; if (f === "fills") for (const c of [base, ...chars]) c.fillStyleId = ""; if (f === "textStyleId" && !chars.length) base.textStyleOverrides = []; },
    });
  }
  Object.defineProperty(n, "characters", {
    enumerable: true, configurable: true,
    get: () => text,
    set: (v: string) => { const first = { ...(chars[0] ?? base) }; text = v; chars = Array.from(v, () => ({ ...first })); },
  });
  const method = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);
  for (const f of CHAR_FIELDS) {
    if (f === "textStyleId" || f === "textStyleOverrides" || f === "fillStyleId") continue;
    n["getRange" + method(f)] = (s: number, e: number) => uniform(f, s, e);
    n["setRange" + method(f)] = (s: number, e: number, v: unknown) => {
      if (!(s >= 0 && e <= chars.length && s < e)) throw new Error("in Figma: range " + s + "–" + e + " is outside the text (" + chars.length + ")");
      needFonts(s, e, "setRange" + method(f));
      if (f === "fontName" && !o.fontLoaded(v)) throw new Error("in Figma: font " + JSON.stringify(v) + " is not loaded (setRangeFontName)");
      calls.push([f, s, e, v]);
      const [ps, pe] = f === "paragraphIndent" ? indented(s, e) : f === "listOptions" || f === "indentation" ? paragraph(s, e) : [s, e];
      set(f, ps, pe, f === "fills" ? rangePaints(v) : v);
    };
  }
  n.getRangeTextStyleId = (s: number, e: number) => uniform("textStyleId", s, e);
  n.getRangeFillStyleId = (s: number, e: number) => uniform("fillStyleId", s, e);
  n.setRangeFillStyleIdAsync = async (s: number, e: number, id: string) => {
    const paints = o.style(id)?.paints;
    if (paints !== undefined) set("fills", s, e, paints);
    set("fillStyleId", s, e, id);
  };
  n.getRangeAllFontNames = (s: number, e: number) => Object.freeze([...new Set(chars.slice(s, e).map((c) => JSON.stringify(c.fontName)))].map((f) => JSON.parse(f) as unknown));
  n.setRangeTextStyleIdAsync = async (s: number, e: number, id: string) => {
    const st = o.style(id);
    if (!st) throw new Error("in Figma: no style " + id);
    if (!o.fontLoaded(st.fontName)) throw new Error("in Figma: font " + JSON.stringify(st.fontName) + " is not loaded (setting a text style)");
    calls.push(["textStyleId", s, e, id]);
    // Seen live (#186): (re)applying a style keeps a character's overrides, and the values under them.
    for (const c of chars.slice(s, e)) {
      const kept = Array.isArray(c.textStyleOverrides) ? c.textStyleOverrides as string[] : [];
      Object.assign(c, { textStyleId: id, fontName: st.fontName, fontSize: st.fontSize ?? 12 });
      if (!kept.includes("TEXT_DECORATION")) c.textDecoration = st.textDecoration ?? "NONE";
    }
  };
  n.getStyledTextSegments = (fields: readonly string[]) => {
    const out: Array<Record<string, unknown>> = [];
    chars.forEach((c, i) => {
      const pick = Object.fromEntries(fields.map((f) => [f, c[f]]));
      const last = out.at(-1);
      if (last && fields.every((f) => same(last[f], pick[f]))) { last.end = i + 1; last.characters = text.slice(Number(last.start), i + 1); }
      else out.push({ characters: text[i], start: i, end: i + 1, ...pick });
    });
    return Object.freeze(out.map((x) => Object.freeze(x)));
  };
  return { calls };
}

/** A fake property definition, as componentPropertyDefinitions answers one. */
export interface FakePropDef { type: string; defaultValue: unknown; preferredValues?: unknown[]; variantOptions?: string[] }
/**
 * Figma's component property API on a fake main component or component set (`node`, its own fields): addComponentProperty
 * returns a new `name#id` key (`nextId` makes the id), editComponentProperty changes a definition's default or suggestions
 * (a new name gives a new key with the same id; a layer bound to it takes a new TEXT or BOOLEAN default, through followsDefault),
 * deleteComponentProperty removes one and every reference to it among `layers()`, and
 * componentPropertyDefinitions answers them all — a set's with its VARIANT properties first, read from its variants'
 * `variantProperties` (options in variant order, the first variant's value the default). A variant (a component inside a
 * set) throws on every one of them, as Figma's does, and so do the definitions of a set with errors (setHasErrors). Definitions are kept in a Map and answered as own properties, so a
 * property may be called "__proto__", "constructor" or "toString". With `undo` (the world's box), each successful add,
 * edit and delete ends an undo step, as Figma's does (World.undo).
 */
let followingDefault = false;
/** True while a layer bound to a property is given the property's new default (componentApi's editComponentProperty):
 *  a fake that refuses a write to a bound field lets that one through. */
export const followsDefault = (): boolean => followingDefault;
export function componentApi(node: FakeNode, layers: () => readonly FakeNode[], nextId: () => string, undo?: () => World["undo"]): void {
  const defs = new Map<string, FakePropDef>();
  // Figma ends the open undo step after each of the three calls that change a definition (World.undo).
  const ended = (call: string): void => { const u = undo ? undo() : null; if (!u) return; u.implicit++; if (u.onImplicit) u.onImplicit(call); };
  const parentType = (): unknown => { const p = node.parent; return typeof p === "object" && p !== null ? (p as FakeNode).type : undefined; };
  const guard = (what: string): void => { if (node.type === "COMPONENT" && parentType() === "COMPONENT_SET") throw new Error("in Figma: " + what + " can only be used on a component set or a non-variant component"); };
  const own = (o: Record<string, unknown>, k: string, v: unknown): void => { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); };
  const bare = (key: string): string => { const i = key.lastIndexOf("#"); return i > 0 ? key.slice(0, i) : key; };
  Object.defineProperty(node, "componentPropertyDefinitions", {
    enumerable: true, configurable: true,
    get() {
      guard("componentPropertyDefinitions");
      if (setHasErrors(node)) throw new Error("in get_componentPropertyDefinitions: Component set has existing errors");
      const out: Record<string, unknown> = {};
      if (node.type === "COMPONENT_SET") {
        const options = new Map<string, string[]>();
        for (const v of node.children ?? []) {
          const vp = v.variantProperties;
          if (typeof vp !== "object" || vp === null) continue;
          for (const [k, x] of Object.entries(vp as Record<string, string>)) { const list = options.get(k) ?? []; if (!list.includes(x)) list.push(x); options.set(k, list); }
        }
        for (const [k, list] of options) own(out, k, { type: "VARIANT", defaultValue: list[0], variantOptions: list });
      }
      for (const [k, d] of defs) own(out, k, { ...d });
      return out;
    },
  });
  node.addComponentProperty = (name: string, type: string, defaultValue: unknown, options?: { preferredValues?: unknown[] }) => {
    guard("addComponentProperty");
    if (type === "VARIANT" && node.type === "COMPONENT_SET") throw new Error("in Figma: a set's variant properties come from its variants");
    if (type === "BOOLEAN" && typeof defaultValue !== "boolean") throw new Error("in Figma: a BOOLEAN property's default is a boolean");
    if (type === "TEXT" && typeof defaultValue !== "string") throw new Error("in Figma: a TEXT property's default is a string");
    const key = name + "#" + nextId();
    // A swap without suggestions answers an empty list.
    defs.set(key, { type, defaultValue, ...(options && options.preferredValues ? { preferredValues: options.preferredValues } : type === "INSTANCE_SWAP" ? { preferredValues: [] } : {}) });
    ended("addComponentProperty");
    return key;
  };
  node.editComponentProperty = (key: string, value: { name?: string; defaultValue?: unknown; preferredValues?: unknown[] }) => {
    guard("editComponentProperty");
    const d = defs.get(key);
    if (!d) throw new Error("in Figma: no property " + key);
    const next: FakePropDef = { ...d, ...(value.defaultValue !== undefined ? { defaultValue: value.defaultValue } : {}), ...(value.preferredValues !== undefined ? { preferredValues: value.preferredValues } : {}) };
    if (value.name !== undefined && value.name !== bare(key)) { defs.delete(key); const k2 = value.name + key.slice(key.lastIndexOf("#")); defs.set(k2, next); ended("editComponentProperty"); return k2; }
    defs.set(key, next);
    // A layer bound to the property shows its new default (its text, its visibility), as in Figma.
    const field = d.type === "TEXT" ? "characters" : d.type === "BOOLEAN" ? "visible" : null;
    if (field && value.defaultValue !== undefined && value.defaultValue !== d.defaultValue) {
      for (const l of layers()) {
        if (l.removed === true) continue; // gone with remove(): Figma walks the layers it has
        const r = l.componentPropertyReferences;
        if (typeof r !== "object" || r === null || !Object.prototype.hasOwnProperty.call(r, field) || (r as Record<string, unknown>)[field] !== key) continue;
        followingDefault = true;
        try { Reflect.set(l, field, value.defaultValue); } finally { followingDefault = false; }
      }
    }
    ended("editComponentProperty");
    return key;
  };
  node.deleteComponentProperty = (key: string) => {
    guard("deleteComponentProperty");
    if (!defs.delete(key)) throw new Error("in Figma: no property " + key);
    for (const l of layers()) {
      if (l.removed === true) continue;
      const r = l.componentPropertyReferences;
      if (typeof r !== "object" || r === null) continue;
      const left: Record<string, unknown> = {};
      for (const [f, k] of Object.entries(r as Record<string, unknown>)) if (k !== key) own(left, f, k);
      l.componentPropertyReferences = left;
    }
    ended("deleteComponentProperty");
  };
}

/** What Figma's SVG import (figma.createNodeFromSvg) makes of markup, as the fakes model it: a frame the size the root
 *  gives (its width/height, else its viewBox; 100×100 without), holding one vector per shape element, each with the
 *  solid fill and stroke its attributes give (a shape with no `fill` is black; `none` is no paint). Markup that does
 *  not start with `<svg` throws, as Figma's import refuses what it cannot parse. Not a parser: just enough for tests. */
export interface FakeSvgShape { tag: string; fill: { r: number; g: number; b: number } | null; stroke: { r: number; g: number; b: number } | null; opacity?: number }
export function fakeSvgImport(svg: string): { w: number; h: number; shapes: FakeSvgShape[] } {
  if (!/^\s*(<\?xml[^>]*\?>\s*)?(<!--(?:[^-]|-(?!->))*-->\s*)*<svg[\s>/]/i.test(svg)) throw new Error("in Figma: Failed to import SVG");
  const root = /<svg\b([^>]*)>/i.exec(svg)?.[1] ?? "";
  const attr = (attrs: string, n: string): string | null => new RegExp("\\s" + n + "\\s*=\\s*\"([^\"]*)\"", "i").exec(attrs)?.[1] ?? null;
  const vb = (attr(root, "viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const w = Number(attr(root, "width") ?? vb[2] ?? 100) || 100, h = Number(attr(root, "height") ?? vb[3] ?? 100) || 100;
  const hex = (v: string | null): { r: number; g: number; b: number } | null => {
    if (v === null || v === "none") return null;
    const m = /^#([0-9a-f]{6})$/i.exec(v.trim());
    if (!m || !m[1]) return { r: 0, g: 0, b: 0 }; // currentColor and names: black, as Figma reads them
    const x = m[1];
    return { r: parseInt(x.slice(0, 2), 16) / 255, g: parseInt(x.slice(2, 4), 16) / 255, b: parseInt(x.slice(4, 6), 16) / 255 };
  };
  const shapes: FakeSvgShape[] = [];
  for (const m of svg.matchAll(/<(path|rect|circle|ellipse|polygon|polyline|line)\b([^>]*)>/gi)) {
    const a = m[2] ?? "";
    const op = attr(a, "fill-opacity");
    shapes.push({ tag: (m[1] ?? "").toLowerCase(), fill: attr(a, "fill") === null ? { r: 0, g: 0, b: 0 } : hex(attr(a, "fill")), stroke: hex(attr(a, "stroke")), ...(op !== null ? { opacity: Number(op) } : {}) });
  }
  return { w, h, shapes };
}

/** Figma's figma.variables.setBoundVariableForPaint: a copy bound to the variable (or unbound by null), its own
 *  opacity kept (seen live, #177; it is assigning the copy that drops it: assignedPaints). */
export function paintBound(p: FakeNode, field: string, v: FakeVariable | null): FakeNode {
  const out: FakeNode = { ...p, boundVariables: v ? { [field]: { type: "VARIABLE_ALIAS", id: v.id } } : {} };
  if (v) FRESH.add(out);
  return out;
}
/** A colour variable's value in `vars` (its first mode's, an alias left unresolved: null), for assignedPaints. */
export function variableColor(vars: Readonly<Record<string, FakeVariable>>): (id: string) => { r: number; g: number; b: number } | null {
  return (id) => {
    const v = vars[id];
    const x: unknown = v ? Object.values(v.valuesByMode)[0] : undefined;
    return typeof x === "object" && x !== null && "r" in x && "g" in x && "b" in x && typeof x.r === "number" && typeof x.g === "number" && typeof x.b === "number" ? { r: x.r, g: x.g, b: x.b } : null;
  };
}
/** The bound copies paintBound handed out and no node holds yet: Figma resets the opacity of exactly these when they are
 *  assigned (a copy of one, a paint read back from a node, is not fresh). */
const FRESH = new WeakSet<object>();
/** What a node (or a paint style) holds once `list` is assigned as its fills, strokes or paints, as Figma does it (seen
 *  live, #177): a freshly bound SOLID paint (one paintBound returned) takes the variable's colour and opacity 1; a bound
 *  paint read back from a node, or a copy of one, keeps the opacity it is given. `valueOf` gives a variable's colour. */
export function assignedPaints(list: unknown, valueOf: (id: string) => { r: number; g: number; b: number } | null): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((p: unknown) => {
    if (typeof p !== "object" || p === null) return p;
    const paint = p as FakeNode;
    const bv = paint.boundVariables as { color?: { id?: unknown } } | undefined;
    const id = bv && bv.color && typeof bv.color.id === "string" ? bv.color.id : null;
    const want = id === null ? null : valueOf(id);
    if (paint.type !== "SOLID" || want === null || !FRESH.has(paint) || paint.opacity === undefined) return paint;
    return { ...paint, color: { r: want.r, g: want.g, b: want.b }, opacity: 1 };
  });
}

/** Whether a component set is one Figma calls broken: its variants name different properties, or two have the same values.
 *  Every read of its definitions, of a variant's values and of an instance's properties then throws (seen live, #435). */
export function setHasErrors(set: { type?: unknown; children?: readonly { name?: unknown }[] | undefined } | null | undefined): boolean {
  if (!set || set.type !== "COMPONENT_SET") return false;
  const rows = (set.children ?? []).map((v) => Object.entries(variantValues(String(v.name))).sort(([a], [b]) => (a < b ? -1 : 1)));
  return new Set(rows.map((r) => JSON.stringify(r.map(([k]) => k)))).size > 1 || new Set(rows.map((r) => JSON.stringify(r))).size < rows.length;
}
/** …a variant's own values, as Figma answers them (null outside a set). */
export function variantPropertiesOf(name: string, set: Parameters<typeof setHasErrors>[0]): Record<string, string> | null {
  if (!set || set.type !== "COMPONENT_SET") return null;
  if (setHasErrors(set)) throw new Error("in get_variantProperties: Component set for node has existing errors");
  return variantValues(name);
}

/** A variant's VARIANT property values, from its name as Figma reads it ("Size=md, State=default"). */
export function variantValues(name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of name.split(",")) {
    const i = part.indexOf("=");
    if (i > 0) Object.defineProperty(out, part.slice(0, i).trim(), { value: part.slice(i + 1).trim(), enumerable: true, writable: true, configurable: true });
  }
  return out;
}

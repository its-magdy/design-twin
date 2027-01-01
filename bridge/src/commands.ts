// commands.ts — THE bridge command/reply contract: every command the plugin's `handleBridge`
// (figma-plugin/src/bridge.ts) accepts, with the argument shape each one reads and the reply shape
// each one returns. Both sides derive from this one map:
//   - the plugin dispatches on `Cmd` (an exhaustive switch — a command added here without a handler
//     fails to compile there);
//   - server-core.ts / daemon.ts / figma-mcp.ts / figma-pull.ts type `request()` per command, so a
//     caller cannot name a reply type the plugin never sends (a hand-mirror of `IndexReply`/`WhoamiReply`
//     was stale once already: an `r.frames` the plugin never produced);
//   - `replyShapeError` is the ONE structural check a reply passes at the point it enters the bridge
//     process (server-core.ts), so a plugin answering the wrong shape is a named error, not a
//     TypeError three modules later;
//   - `parseCommandRequest` is its twin on the way IN: the plugin's `handleBridge` narrows the wire's
//     `{ cmd, args }` to a `CommandRequest` through it, so no collector is handed an args shape that
//     was only asserted;
//   - the run traits (`runKind` / `isExportCmd`): which commands may run alongside which — the plugin's
//     scheduler orders every run from them, and the bridge side reads `export` for its stall check,
//     progress ticks and read plans.
//
// Dependency-free apart from read-opts.ts, tree-spec.ts, patch-spec.ts, rule-spec.ts, source-spec.ts, create-spec.ts and place-spec.ts (all pure) and type imports: the plugin bundle imports it too, so it
// must type-check under figma-plugin/tsconfig.json (ES2019 lib, no Node types). Reply shapes that ARE
// documents on disk (ScreenExport, LayersDoc, DesignSystemDoc, VariablesDoc, Manifest, Asset) are
// referenced from doc-types.ts, never restated.
import type { Asset, DesignSystemDoc, LayersDoc, Manifest, ScreenExport, VariablesDoc } from "./doc-types.ts";
import { isRecord } from "./json-util.ts";
import { READ_OPTS, type ReadOptName } from "./read-opts.ts";
import { checkPatch, describePatch, isPatchSet, patchRefusal, patchRows, type PatchRow, type PatchSet } from "./patch-spec.ts";
import type { LockedLayers } from "./lock-spec.ts";
import { checkRule, describeScope, describeWhere, RULE_TOKEN_MIN, type RuleMatch, type RuleScope, type RuleWhere } from "./rule-spec.ts";
import { checkCreateStyles, checkCreateVariables, describeCreateStyles, describeCreateVariables } from "./create-spec.ts";
import { checkStyleSet, checkVariableEdit, describeStyleEdit, describeVariableEdit, isStyleSet, sourceRefusal, styleRows, type SourceValue, type StyleField, type StyleSet } from "./source-spec.ts";
import { describeTree, treeRefusal, type TreeNodeSpec } from "./tree-spec.ts";
import { checkTree } from "./tree-check.ts";
import { componentRootOf } from "./component-spec.ts";
import { imageTableError, type ImageTable } from "./image-spec.ts";
import { describePlace, placeError } from "./place-spec.ts";
import { annotationTextError, describeAnnotation } from "./annotation-spec.ts";
import { checkReactions, describeFlow, describeReactions, flowNameError, isReactionList, reactionRefusal, type WriteReaction } from "./reaction-spec.ts";
import type { BindCounts } from "./bind-values.ts";
import { describeSwap, swapBatchError, swapFieldError, type SwapPlan } from "./swap-spec.ts";
import type { ChangesReply } from "./change-feed.ts";

// ---------------------------------------------------------------- arguments

/** The opt-in read options (read-opts.ts registry), as every walking export accepts them. */
export type ReadOptArgs = Partial<Record<ReadOptName, boolean>>;
/** A command that reads nothing from `args` (`{}` on the wire). */
export type NoArgs = Record<never, never>;

export interface ListPagesArgs {
  /** 1 = page names only (loads nothing); 2 = pages + their top-level layers (the default). Named after
   *  the REST API's `depth` query parameter on GET /v1/files/:key ("Positive integer representing how
   *  deep into the document tree to traverse" — https://developers.figma.com/docs/rest-api/file-endpoints/),
   *  where depth 1 returns pages only and depth 2 pages and their top-level objects. The Plugin API has
   *  no such parameter; collect.ts listPages implements the two levels itself. */
  depth?: 1 | 2;
}
/** getChanges: the records after `since` (a reply's `cursor`); every record kept, without it. */
export interface ChangesArgs {
  since?: number;
}
export interface NodeArgs {
  /** A node id (any form node-id.ts accepts — the plugin normalises it). */
  nodeId: string;
}
/** collect.ts CollectOpts: the read options plus the page scope. `page` and `allPages` are exclusive. */
export interface ExportFullArgs extends ReadOptArgs {
  allPages?: boolean;
  page?: string | string[];
}
/** The catalog-only pulls accept ONE read option: variantVisuals enriches the component catalog they build. */
export interface DesignSystemArgs {
  variantVisuals?: boolean;
}
export interface ExportLibraryArgs extends DesignSystemArgs {
  /** The library's display name (what libraries/<slug>-<key>/ is named after). Defaults to figma.root.name. */
  asLibrary?: string;
}
export interface ExportNodeArgs extends ReadOptArgs, NodeArgs {}
export interface ScreenshotArgs extends NodeArgs {
  /** Render scale override (default: auto, capped at 2048px on the longest side). Becomes the `value` of
   *  the `{ type: "SCALE", value }` ExportSettingsConstraints passed as ExportSettingsImage.constraint to
   *  exportAsync (assets.ts collectReference) — plugin-api.d.ts: `"SCALE"`: "The size of the exported
   *  image is proportional to the size of the exported layer in Figma. A `value` of 1 means the export
   *  is 100% of the layer size." (https://developers.figma.com/docs/plugins/api/ExportSettings). A value
   *  <= 0 falls back to the default there, as it always has. */
  scale?: number;
}

/** The write ops figma-plugin/src/writes.ts implements (figma_write's Zod enum reads this list). */
export const WRITE_OP_NAMES = ["createFrame", "createText", "setFill", "setText", "setVariableMode", "clearVariableMode", "setReactions", "setFlowStart", "clearFlowStart", "annotate", "createTree", "patch", "patchWhere", "move", "delete", "setVariable", "setStyle", "createVariables", "createStyles", "replaceWithInstance"] as const;
export type WriteOpName = (typeof WRITE_OP_NAMES)[number];
/** One write op (writes.ts applyWrite imports it): only the fields each op actually reads. Every optional
 *  field admits `undefined` because figma_write hands over its Zod-parsed ops as-is, and Zod types an
 *  `.optional()` field as `T | undefined`; the plugin reads an undefined field exactly as an absent one. */
export interface WriteOp {
  op: WriteOpName;
  parentId?: string | undefined;
  name?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
  layoutMode?: "HORIZONTAL" | "VERTICAL" | undefined;
  itemSpacing?: number | undefined;
  padding?: [number, number, number, number] | undefined;
  fill?: string | undefined;
  text?: string | undefined;
  fontSize?: number | undefined;
  nodeId?: string | undefined;
  color?: string | undefined;
  /** setVariableMode / clearVariableMode: a variable collection's name, or its exact id or key */
  collection?: string | undefined;
  /** setVariableMode: a mode's name within `collection`, or its exact modeId */
  mode?: string | undefined;
  /** setReactions: the layer's prototype interactions, in the read export's form (reaction-spec.ts); they replace the ones
   *  it has, `[]` removes them. Typed loosely on the wire: checkReactions narrows it, at all three readers of WRITE_OPS. */
  reactions?: readonly WriteReaction[] | readonly unknown[] | undefined;
  /** createTree: the whole screen, one nested spec in the read export's field names (tree-spec.ts). Typed loosely
   *  on the wire: tree-spec.ts checkTree is what narrows it, at all three readers of WRITE_OPS. */
  tree?: TreeNodeSpec | Record<string, unknown> | undefined;
  /** createTree: the page the new frame lands on — its exact name or id (the current page when absent) */
  page?: string | undefined;
  /** createTree: the section on that page the new frame lands in — its exact name or id (place-spec.ts) */
  section?: string | undefined;
  /** createTree: make `page` when the file has no page of that name (one it has exactly once is used) */
  createPage?: boolean | undefined;
  /** createTree: make `section` on the page when it has no section of that name (one it has exactly once is used) */
  createSection?: boolean | undefined;
  /** createTree: bind the spec's raw colours, spacing, radii and text fonts to the file's variables and text styles where
   *  exactly one equals them (bind-values.ts), before the spec resolves; the reply's `bind` counts what was bound */
  bind?: boolean | undefined;
  /** patch: the fields to change on node `nodeId`, in the read export's field names (patch-spec.ts); setStyle: the style's fields (source-spec.ts). Typed loosely on
   *  the wire, like `tree`: patch-spec.ts checkPatch narrows it, at all three readers of WRITE_OPS. */
  set?: PatchSet | StyleSet | Record<string, unknown> | undefined;
  /** move: the place among the new parent's children (0 = first; the end when absent) */
  index?: number | undefined;
  /** patchWhere: the rule that picks the layers — every kind given must hold (rule-spec.ts). Typed loosely on the wire:
   *  rule-spec.ts checkRule narrows it, at all three readers of WRITE_OPS. */
  where?: RuleWhere | Record<string, unknown> | undefined;
  /** patchWhere: where the rule looks — "selection", "page" (the current page, the default), "file", or page names */
  scope?: RuleScope | string | undefined;
  /** patchWhere: the token its dry run returned for these matches (needed above RULE_TOKEN_MIN of them) */
  token?: string | undefined;
  /** setVariable: the local variable to change — its exact name, key or id */
  variable?: string | undefined;
  /** setVariable: its new value by mode name (or modeId), as the read export writes a variable's `values`
   *  (source-spec.ts). Typed loosely on the wire: checkVariableEdit narrows it, at all three readers of WRITE_OPS. */
  values?: Record<string, SourceValue> | Record<string, unknown> | undefined;
  /** setVariable: its new value, for a collection with one mode */
  value?: unknown;
  /** setStyle: the local paint, text or effect style to change — its exact name, key or id (its fields are in `set`) */
  style?: string | undefined;
  /** createVariables: the collection's modes, in the order of each row's value cells (create-spec.ts). Typed loosely on
   *  the wire, like the tables: checkCreateVariables narrows it, at all three readers of WRITE_OPS. */
  modes?: readonly unknown[] | undefined;
  /** createVariables: the table, one row per variable — [name, type, value per mode…] (create-spec.ts) */
  variables?: readonly unknown[] | undefined;
  /** createStyles: the table, one row per style — {name, kind, set} (create-spec.ts) */
  styles?: readonly unknown[] | undefined;
  /** replaceWithInstance: the component the layer `nodeId` is swapped for — its exact name, key or id (swap-spec.ts) */
  component?: string | undefined;
  /** replaceWithInstance: property values for the instance, by name (a variant's, a text's, a boolean's); they win over
   *  what is carried over from the layer */
  props?: Record<string, string | boolean> | undefined;
}
export interface WriteArgs {
  ops: WriteOp[];
  /** The bytes of the images the ops' paints read from disk, once each: an image id (the sha-256 of its bytes, the
   *  paint's `image`) → base64 (image-spec.ts). Put here by figma_write on the MCP server (image-file.ts), never by the
   *  spec's author; absent when no paint names a file. */
  images?: ImageTable | undefined;
  /** How long the plugin holds this request for the designer's review before it answers `{pending, ticket}` instead
   *  (figma-plugin/src/review.ts): at most REVIEW_HOLD_MAX_MS, REVIEW_HOLD_MS when absent (timeouts.ts). */
  holdMs?: number | undefined;
}
/** `writeTicket`: a write waiting for the designer's review, asked about again by its ticket (figma_write {ticket}). */
export interface WriteTicketArgs {
  ticket: string;
  /** as for `write`: how long to hold for the designer's answer before answering `{pending}` again */
  holdMs?: number | undefined;
  /** withdraw the write instead: its card comes down, nothing is applied (a preview on the canvas is put back) */
  cancel?: boolean | undefined;
}

/** A WriteOp field that holds a string. */
type WriteStrField = "parentId" | "name" | "fill" | "text" | "nodeId" | "color" | "collection" | "mode" | "page" | "section" | "variable" | "style" | "component";
/** A WriteOp field an op can require: the string fields, createTree's spec, a patch's fields and the create tables. */
type WriteField = WriteStrField | "tree" | "set" | "where" | "variables" | "styles" | "reactions";
/** What each write op IS, in one row — read by figma_write's dry run (writeOpPreview), the wire check
 *  (writeOpError — the gate a `write` command passes in the plugin's handleBridge, via parseCommandRequest, before
 *  writes.ts applyWrites runs; applyWrites repeats it for its direct callers). So a batch the preview calls invalid
 *  is one the plugin refuses before it touches the file, never one it half-applies. */
interface WriteOpRow {
  /** creates = additive (a new node); overwrites = replaces a property on a node the user already has; moves =
   *  reparents a layer; deletes = removes one (docs/write-plane-spec.md decision 24 says which). */
  effect: WriteEffect;
  /** The fields the op cannot run without. */
  required: readonly WriteField[];
  /** The new value the preview shows, by preview key, and the op field it is read from. `newMode: INHERITED` is
   *  the value itself: the op puts the node back on the mode it inherits. */
  shows: { newFill?: WriteStrField; newText?: WriteStrField; collection?: WriteStrField; newMode?: WriteStrField | typeof INHERITED };
  /** Can the op change a main component, variable or style that other layers follow (a source edit)? One that does always
   *  waits for the designer's Apply (review-policy.ts).
   *    always: its target is one;
   *    file:   when what it changes is a main component or inside one, or a variable or style the file has: only the file
   *            knows, so the plugin decides it for the review (review-reads.ts) and for the dry run (writeImpact);
   *    never:  it cannot, for the reason given beside its row.
   *  test/harness/forced-review.ts runs every op against its answer. */
  source: "always" | "file" | "never";
}
/** What an op does to the file, as the dry run counts it. */
export type WriteEffect = "creates" | "overwrites" | "moves" | "deletes";
/** What a node's mode for a collection is when none is set on it explicitly: whatever its parent resolves to. */
export const INHERITED = "inherited";
// A Record keyed by the union, like COMMAND_SET: an op added to WRITE_OP_NAMES without a row fails to compile.
export const WRITE_OPS: { readonly [K in WriteOpName]: WriteOpRow } = {
  createFrame: { effect: "creates", required: [], shows: {}, source: "file" },
  createText: { effect: "creates", required: ["text"], shows: { newText: "text" }, source: "file" },
  setFill: { effect: "overwrites", required: ["nodeId", "color"], shows: { newFill: "color" }, source: "file" },
  setText: { effect: "overwrites", required: ["nodeId", "text"], shows: { newText: "text" }, source: "file" },
  setVariableMode: { effect: "overwrites", required: ["nodeId", "collection", "mode"], shows: { collection: "collection", newMode: "mode" }, source: "file" },
  clearVariableMode: { effect: "overwrites", required: ["nodeId", "collection"], shows: { collection: "collection", newMode: INHERITED }, source: "file" },
  // Prototype (reaction-spec.ts): a layer's interactions, replaced whole; a frame a flow starts from (`name`: the flow's).
  setReactions: { effect: "overwrites", required: ["nodeId", "reactions"], shows: {}, source: "file" },
  // A flow is an entry in its page's list, which no instance reads: never a source edit.
  setFlowStart: { effect: "overwrites", required: ["nodeId", "name"], shows: {}, source: "never" },
  clearFlowStart: { effect: "overwrites", required: ["nodeId"], shows: {}, source: "never" },
  // One annotation more on a layer (annotation-spec.ts). Everyone who can open the file reads it: it always waits.
  annotate: { effect: "overwrites", required: ["nodeId", "text"], shows: {}, source: "file" },
  createTree: { effect: "creates", required: ["tree"], shows: {}, source: "file" },
  patch: { effect: "overwrites", required: ["nodeId", "set"], shows: {}, source: "file" },
  // A bulk patch by rule (rule-spec.ts): the same `set` on every layer the rule matches within its scope.
  // It never matches a layer in a main component or a set (rules.ts), and always waits as a bulk change.
  patchWhere: { effect: "overwrites", required: ["where", "set"], shows: {}, source: "never" },
  move: { effect: "moves", required: ["nodeId", "parentId"], shows: {}, source: "file" },
  delete: { effect: "deletes", required: ["nodeId"], shows: {}, source: "file" },
  // Source edits (source-spec.ts): one change that every user of the variable or style follows.
  setVariable: { effect: "overwrites", required: ["variable"], shows: {}, source: "always" },
  setStyle: { effect: "overwrites", required: ["style", "set"], shows: {}, source: "always" },
  // A design system from nothing (create-spec.ts): a table of variables or styles. A name the file has is updated in
  // place, so the dry run asks the plugin which rows it would create and which it would update (writeImpact `plan`).
  createVariables: { effect: "creates", required: ["collection", "variables"], shows: {}, source: "file" },
  createStyles: { effect: "creates", required: ["styles"], shows: {}, source: "file" },
  // A candidate occurrence swapped for an instance of its component (swap-spec.ts): the instance is made where the layer
  // is, and the layer removed — counted as what cannot be put back from here, as a delete is.
  replaceWithInstance: { effect: "deletes", required: ["nodeId", "component"], shows: {}, source: "file" },
};
/** The ops that run before the rest of a batch (they must come first in it): what they make, the ops after can name. */
export const CREATE_OPS: readonly WriteOpName[] = ["createVariables", "createStyles"];

/** The fields op `op` requires that `fields` lacks (an undefined field is absent: see WriteOp). */
export function missingWriteFields(op: WriteOpName, fields: Partial<Record<WriteField, unknown>>): WriteField[] {
  return WRITE_OPS[op].required.filter((k) => fields[k] === undefined);
}

/** One step of figma_write's dry run: what op `index` would do, without doing it. */
export interface WritePreviewStep {
  index: number;
  op: WriteOpName;
  effect: WriteEffect;
  /** the node an overwrite changes (null when the op names none); where a create lands */
  target: string | null;
  newFill?: string | undefined;
  newText?: string | undefined;
  /** setVariableMode / clearVariableMode: the collection, the mode it is set to ("inherited" when cleared), and the
   *  change in one sentence. The current mode is in the file, which the preview does not read: the reply names it. */
  collection?: string | undefined;
  newMode?: string | undefined;
  change?: string;
  /** createTree: what the spec has no effect on (x/y inside auto-layout, …) */
  warnings?: string[];
  /** patch / setStyle: one row per field it sets, with the value it gets */
  fields?: Array<PatchRow | { field: StyleField; to: string }>;
  /** a source edit (WRITE_OPS `source`), when a plugin answered the dry run: what
   *  follows the change (writeImpact). Absent when no plugin was reachable or the op changes no source. */
  affects?: WriteImpactCounts;
  /** a source edit the file refuses as it is now (a library-owned variable, style or component, a name that matches
   *  nothing): the plugin's reason, from the dry run's writeImpact. A real write would be refused whole. */
  refusedByFile?: string;
  /** createVariables / createStyles, when a plugin answered the dry run: what it would create and update (writeImpact) */
  plan?: CreatePlan;
  /** "missing <fields>", or every problem with a createTree spec — the plugin refuses the batch up front for the same reason */
  invalid?: string;
  /** createTree with `bind`, when a plugin answered the dry run: what the file would bind (bind-values.ts) */
  bind?: BindCounts;
  /** createTree, when a plugin answered the dry run: the instance-swap properties (slots) its instances give no value,
   *  left showing their default (writeImpact) */
  slotsLeft?: SlotsLeft;
  /** patchWhere, when a plugin answered the dry run: how many layers the rule matches, per page, a few samples and the
   *  token a real run sends back (rule-spec.ts) */
  match?: RuleMatch;
  /** a keyed createTree re-send, when a plugin answered the dry run: the existing layers it would change (writeImpact),
   *  the ones this plugin session created left out */
  changedLayers?: number;
  /** a keyed createTree re-send, when a plugin answered the dry run: as the applied reply's (what a rebuild loses is in `warnings`) */
  handEdits?: HandEditList;
  /** delete, when a plugin answered the dry run: how many layers it takes and how many of them this plugin session did
   *  not create (writeImpact) — any makes a real write wait for the designer */
  deletes?: { layers: number; existing: number };
  /** the images its paints use, one line each: a file the server read ("photo.png: PNG 800×600, 41 kB"), or a hash the
   *  file must have (checked when the write runs) — figma_write's dry run (image-file.ts imagePreview) */
  images?: string[];
  /** the SVG files its drawings read, one line each ("icons/check.svg: SVG 24×24, 812 characters") — figma_write's dry
   *  run (svg-file.ts svgPreview) */
  svgs?: string[];
  /** replaceWithInstance, when a plugin answered the dry run: the component and variant, what is carried over, what is
   *  lost with the layer, and how many of its layers this plugin session did not create (writeImpact) */
  swap?: SwapPlan;
}
/** One op of figma_write's dry run. It refuses what the write refuses: an op the wire check (writeOpError, which the
 *  plugin runs on every op before anything) refuses is `invalid` here too, in its words, where the op's own preview
 *  found nothing wrong (a placement field on an op that takes none, a field of the wrong type). */
export function writeOpPreview(o: WriteOp, index: number): WritePreviewStep {
  const step = opPreview(o, index);
  if (step.invalid !== undefined) return step;
  const refused = writeOpError(o, index);
  return refused === null ? step : { ...step, invalid: refused };
}
function opPreview(o: WriteOp, index: number): WritePreviewStep {
  const row = WRITE_OPS[o.op];
  const creates = row.effect === "creates";
  const missing = missingWriteFields(o.op, o);
  if (o.op === "createTree") return treePreview(o, index, missing);
  if (o.op === "patch") return patchPreview(o, index, missing);
  if (o.op === "patchWhere") return rulePreview(o, index, missing);
  if (o.op === "move" || o.op === "delete") return structurePreview(o, index, missing);
  if (o.op === "setReactions" || o.op === "setFlowStart" || o.op === "clearFlowStart") return prototypePreview(o, index, missing);
  if (o.op === "annotate") {
    const base = { index, op: o.op, effect: row.effect, target: o.nodeId || null };
    return missing.length ? { ...base, invalid: `missing ${missing.join(", ")}` } : { ...base, change: describeAnnotation(o.nodeId) };
  }
  if (o.op === "setVariable" || o.op === "setStyle") return sourcePreview(o, index, missing);
  if (o.op === "createVariables" || o.op === "createStyles") return createPreview(o, index, missing);
  if (o.op === "replaceWithInstance") {
    const base = { index, op: o.op, effect: "deletes" as const, target: o.nodeId || null };
    return missing.length ? { ...base, invalid: `missing ${missing.join(", ")}` } : { ...base, change: describeSwap(o.nodeId, o.component, o.props) };
  }
  return {
    index,
    op: o.op,
    effect: row.effect,
    target: creates ? (o.parentId ? `new node under ${o.parentId}` : "new node on the current page") : o.nodeId || null,
    ...(row.shows.newFill ? { newFill: o[row.shows.newFill] } : {}),
    ...(row.shows.newText ? { newText: o[row.shows.newText] } : {}),
    ...(row.shows.collection ? { collection: o[row.shows.collection] } : {}),
    ...(row.shows.newMode ? modeChange(o, row.shows.newMode) : {}),
    ...(missing.length ? { invalid: `missing ${missing.join(", ")}` } : {}),
  };
}

/** A createTree op's preview: where the frame lands, what it makes in one sentence, and — for a spec the plugin would
 *  refuse — every problem (the same list writeOpError refuses with). */
function treePreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const comp = componentRootOf(o.tree);
  const what = comp ? (comp.type === "COMPONENT_SET" ? "component set" : "component") : "frame";
  const base = { index, op: o.op, effect: "creates" as const, target: `new ${what} ${describePlace(o)}` };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  const badPlace = placeError({ ...o }, `ops[${index}]`);
  if (badPlace !== null) return { ...base, invalid: badPlace };
  const { problems, summary, expanded } = checkTree(o.tree);
  if (problems.length || !expanded) return { ...base, invalid: problems.join("\n") };
  const bind = o.bind === true ? "; `bind`: its raw colours, spacing, radii and text fonts are bound to the file's variables and text styles where exactly one equals them (a node's colour no variable equals, to its one equal paint style; its effects, to their one equal effect style) — decided by the file when it is applied (a dry run a plugin answers counts them)" : "";
  return { ...base, change: describeTree(expanded, o, summary) + bind, ...(summary.warnings.length ? { warnings: summary.warnings } : {}) };
}

/** A patch op's preview: the node, one row per field it sets, the change in one sentence — or every problem. */
function patchPreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const base = { index, op: o.op, effect: "overwrites" as const, target: o.nodeId || null };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  const { problems, summary } = checkPatch(o.set);
  if (problems.length || !isPatchSet(o.set)) return { ...base, invalid: problems.join("\n") };
  return { ...base, fields: patchRows(o.set, summary), change: describePatch(o.nodeId, summary), ...(summary.warnings.length ? { warnings: summary.warnings } : {}) };
}

/** A patchWhere op's preview: where it looks, one row per field it sets, the change in one sentence — or every problem.
 *  How many layers match (per page, with samples and the token) is the plugin's answer (writeImpact `match`). */
function rulePreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const base = { index, op: o.op, effect: "overwrites" as const, target: describeScope(o.scope) };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  const r = checkRule({ ...o }, `ops[${index}]`);
  const { problems, summary } = checkPatch(o.set);
  if (r.problems.length || !r.rule || problems.length || !isPatchSet(o.set)) return { ...base, invalid: [...r.problems, ...problems].join("\n") };
  const sets = "sets " + summary.fields.join(", ") + (summary.refs.variables.length ? "; variables " + summary.refs.variables.map((v) => "'" + v + "'").join(", ") : "") +
    (summary.refs.textStyles.length ? "; text styles " + summary.refs.textStyles.map((v) => "'" + v + "'").join(", ") : "") +
    (summary.refs.paintStyles.length ? "; paint styles " + summary.refs.paintStyles.map((v) => "'" + v + "'").join(", ") : "");
  return {
    ...base, fields: patchRows(o.set, summary),
    change: `every layer matching ${describeWhere(r.rule.where)} on ${describeScope(r.rule.scope)}: ${sets} — the plugin counts the matches (a dry run it answers gives \`match\`: per page, samples and a \`token\`); a real run over ${RULE_TOKEN_MIN} matches must carry that token, and is refused when the matches changed since; always waits for the designer's review; one undo step, put back whole if it fails`,
    ...(summary.warnings.length ? { warnings: summary.warnings } : {}),
  };
}

/** A move or delete op's preview: the change in one sentence. What the node is, and whether this session created it,
 *  is the plugin's to say (the preview reads no file; a dry run it answers gives a delete's `deletes`). */
function structurePreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const base = { index, op: o.op, effect: WRITE_OPS[o.op].effect, target: o.nodeId || null };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  const rules = " — never a page, a layer inside an instance or a locked one (checked when applied)";
  const change = o.op === "delete"
    ? `deletes node ${o.nodeId} and everything inside it${rules}, nor a main component this plugin session did not create; deletes run after every other op of the batch has landed; one that takes a layer this plugin session did not create always waits for the designer's review, and only their Undo in Figma brings it back`
    : `moves node ${o.nodeId} into ${o.parentId}${o.index !== undefined ? ` at index ${o.index}` : " as its last child"}${rules}; a variant stays in its set; put back if a later op fails`;
  return { ...base, change };
}

/** A prototype op's preview: the change in one sentence, or every problem. Whether the node and its destinations exist
 *  and are of the right kind is the plugin's to say (the preview reads no file). */
function prototypePreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const base = { index, op: o.op, effect: "overwrites" as const, target: o.nodeId || null };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  if (o.op === "setReactions") {
    const { problems } = checkReactions(o.reactions);
    if (problems.length || !isReactionList(o.reactions)) return { ...base, invalid: problems.join("\n") };
    return { ...base, change: describeReactions(o.nodeId, o.reactions) };
  }
  return { ...base, change: describeFlow(o.nodeId, o.op === "setFlowStart" ? o.name : undefined) };
}

/** A setVariable or setStyle op's preview: what it changes in one sentence (and a style's rows), or every problem. How
 *  much follows is counted by the plugin (figma_write's dry run asks it: writeImpact). */
function sourcePreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const base = { index, op: o.op, effect: "overwrites" as const, target: (o.op === "setVariable" ? o.variable : o.style) || null };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  if (o.op === "setVariable") {
    const { problems } = checkVariableEdit(o);
    if (problems.length) return { ...base, invalid: problems.join("\n") };
    return { ...base, change: describeVariableEdit(o.variable, { values: isRecord(o.values) ? o.values : undefined, value: o.value }) };
  }
  const { problems, summary } = checkStyleSet(o.set);
  if (problems.length || !isStyleSet(o.set)) return { ...base, invalid: problems.join("\n") };
  return { ...base, fields: styleRows(o.set, summary), change: describeStyleEdit(o.style, summary) };
}

/** A createVariables or createStyles op's preview: what it makes in one sentence, or every problem. Which rows exist
 *  already (and are updated in place) is the plugin's answer (writeImpact `plan`). */
function createPreview(o: WriteOp, index: number, missing: readonly string[]): WritePreviewStep {
  const base = { index, op: o.op, effect: "creates" as const, target: o.op === "createVariables" ? (o.collection ? `collection '${o.collection}'` : null) : "local styles" };
  if (missing.length) return { ...base, invalid: `missing ${missing.join(", ")}` };
  if (o.op === "createVariables") {
    const { problems, summary } = checkCreateVariables(o);
    return problems.length ? { ...base, invalid: problems.join("\n") } : { ...base, change: describeCreateVariables(summary) };
  }
  const { problems, rows } = checkCreateStyles(o);
  return problems.length ? { ...base, invalid: problems.join("\n") } : { ...base, change: describeCreateStyles(rows) };
}

/** A mode op's preview fields: the new mode and the plain sentence of what changes. */
function modeChange(o: WriteOp, shows: WriteStrField | typeof INHERITED): { newMode: string | undefined; change: string } {
  const newMode = shows === INHERITED ? INHERITED : o[shows];
  const node = `node ${o.nodeId || "?"}`, coll = `'${o.collection || "?"}'`;
  // The op decides (clear vs set), never the mode's name: a mode can itself be called "inherited".
  const change = shows === INHERITED
    ? `${node}: the ${coll} variable mode goes from its current mode to inherited (whatever its parent uses)`
    : `${node}: the ${coll} variable mode goes from its current mode to '${newMode || "?"}'`;
  return { newMode, change: change + " — the reply names the mode it replaced; the names are checked against the file when applied" };
}

// ---------------------------------------------------------------- replies

export interface PingReply {
  pong: true;
  page: string;
  file: string;
  /** only when figma.fileKey is readable (private-plugin API) */
  fileKey?: string;
  /** the last write this plugin session answered (figma-plugin/src/review.ts), or a write waiting for review now */
  lastFigmaWrite?: LastFigmaWrite;
}
/** How the plugin's last write ended, for figma_status: a write the designer answered after its agent stopped asking
 *  is only ever seen here. */
export interface LastFigmaWrite {
  /** the review ticket, when the write waited for the designer */
  ticket?: string;
  /** when it ended (ISO), or when it began waiting */
  at: string;
  /** "applied", "failed", a refusal (WriteRefusal), or "waiting" (its card is up now) */
  outcome: "applied" | "failed" | WriteRefusal | "waiting";
  /** the reply's sentence, or what is applied */
  text: string;
  /** it ended after its agent had stopped asking (no reply carried it) */
  unseen?: true;
}

/** bridge.ts `whoami`: the plugin instance's identity (see the handler's comment for what each answers). */
export interface WhoamiReply {
  instanceId: string;
  startedAt: number;
  uptimeMs: number;
  file: string;
  page: string;
  pageId: string;
  editorType: string;
  pluginVersion: string;
  /** null when `figma.fileKey` is unavailable (not a private plugin) */
  fileKey: string | null;
  fileKeyAvailable: boolean;
  /** Whether the designer has ticked "Allow edits" in the plugin window (edits.ts). Absent from a plugin
   *  built before the opt-in existed — which applies every write it is sent. */
  editsAllowed?: boolean;
  /** "Review each change first" in the plugin window (figma-plugin/src/review.ts; on unless the designer cleared it):
   *  every write then waits for their answer there. Absent from a plugin built before the review card existed. */
  reviewWrites?: boolean;
  /** The existing layers changed since the designer last approved a write, this plugin session (review-policy.ts): a
   *  write that takes the count over REVIEW_LAYER_LIMIT waits even with the box clear. */
  reviewLayers?: number;
  /** The ticket of the write waiting for the designer now, if one is (a second write is refused until it ends). */
  reviewWaiting?: string;
}

/** One selected node (figma.currentPage.selection, summarised). */
export interface SelectionEntry {
  id: string;
  name: string;
  type: string;
}

/** collect.ts summarize(): the ONLY shape the cheap index reads emit. `hasChildren` is listChildren-only. */
export interface NodeSummary {
  name: string;
  id: string;
  type: string;
  w?: number;
  h?: number;
  hidden?: true;
  hasChildren?: boolean;
  /** number of direct children, when they are readable */
  childCount?: number;
  /** first-visible-text title, only on rows that share name + size with another row of the same listing
   *  (listChildren's children, or one page's top-level frames in listPages depth 2) */
  title?: string;
  /** colliding rows whose titles do not tell them apart — ≤ 3 texts this row shows and its twins do not
   *  (one read budget per listing; for listPages, one across all pages) */
  distinctTexts?: string[];
}
/** One page of a listPages reply. `frames` is present at depth 2 only, and absent on an `unreadable` page. */
export interface PageSummary {
  name: string;
  id: string;
  current?: true;
  unreadable?: true;
  frames?: NodeSummary[];
}
export interface ListPagesReply {
  exportedAt: string;
  file: string;
  depth: 1 | 2;
  pages: PageSummary[];
  manifest: { pages: number; frames?: number; warnings: string[] };
}
export interface ListChildrenReply {
  exportedAt: string;
  id: string;
  name: string;
  type: string;
  children: NodeSummary[];
  manifest: { children: number; warnings: string[] };
}

/** One variable collection of a library (libraries.ts). `variableCount` is omitted when it could not be read. */
export interface LibraryCollection {
  key: string;
  name: string;
  variableCount?: number;
}
/** One library row of a listLibraries reply — the open file itself (`kind: "local"`) or an enabled library. */
export interface LibraryRow {
  key: string;
  name: string;
  kind: "local" | "library";
  variableCollections: LibraryCollection[];
  /** USAGE-derived (components of that library used in this file); absent when it cannot be attributed */
  componentCount?: number;
  /** what the row's counts do and do not mean; the plugin sets it on every row */
  note: string;
}
export interface ListLibrariesReply {
  exportedAt: string;
  file?: string;
  libraries: LibraryRow[];
  warnings: string[];
}

/** collect.ts collectFull: the design system + the page walk + every asset the walk exported. */
export interface FullExportReply {
  designSystem: DesignSystemDoc;
  layersDoc: LayersDoc;
  assets: Asset[];
}
/** collect.ts collectDesignSystemOnly / collectLibraryFile: the catalog alone (a library's carries `source.role`). */
export interface DesignSystemReply {
  designSystem: DesignSystemDoc;
}
/** collect.ts screenResult (collectSelection / collectNode): one screen doc, its token slice, its assets,
 *  and the page/node identity repeated at the top level for the writer's routing. */
export interface ScreenReply {
  screenName: string;
  screen: ScreenExport;
  variables: VariablesDoc;
  assets: Asset[];
  page?: string;
  pageId?: string;
  nodeId?: string;
}
/** collect.ts collectScreenshot: one node's reference PNG (in `assets`, named by `reference`). */
export interface ScreenshotReply {
  id: string;
  name: string;
  type: string;
  reference: string;
  manifest: Manifest;
  assets: Asset[];
  /** the node's width/height and the render scale the plugin used — absent from an older plugin. */
  w?: number;
  h?: number;
  scale?: number;
}
/** Every reply write-out.ts knows how to land on disk. The members are told apart by the fields only
 *  they carry (`screen` / `reference` / `layersDoc`), which is what writeAny narrows on. */
export type ExportReply = FullExportReply | DesignSystemReply | ScreenReply | ScreenshotReply;

/** One applied write op: the id of the node it created, changed, moved or deleted (writes.ts applyWrite). A variable-mode op also
 *  names the collection and the mode before and after (by name; "inherited" when no mode was set on the node). */
export interface AppliedWrite {
  id?: string;
  /** createTree: how many nodes the tree made (`instances` and `clones`, the copies of existing nodes, only when it made any;
   *  `variants`, a component set's, only for a set). A component and its variants are not counted as frames. */
  created?: { frames: number; texts: number; instances?: number; svgs?: number; clones?: number; variants?: number };
  /** createTree with a COMPONENT or COMPONENT_SET root: the component's name (its key: the same name sent again updates it) */
  component?: string;
  /** createTree with a component root: each property it declared, bare name → the key Figma gave it ("Label#12:0"); a
   *  re-send lists only the ones it added or changed */
  props?: Record<string, string>;
  /** a component re-send: the properties it deleted (the spec no longer declares them), by name */
  propsRemoved?: string[];
  /** a component re-send: how many layers were wired to a property again */
  rewired?: number;
  /** createTree / patch: the raw values where a variable or text style could stand (colours, spacing, radii, stroke
   *  weights, a tree's texts without a style); absent when none */
  unbound?: number;
  /** createTree with `bind`: the raw values it bound to the file's variables and text styles, the instances the spec
   *  places, the raw values left (then not repeated as `unbound`), and the values several candidates matched */
  bind?: BindCounts;
  /** patchWhere: how many layers it changed, and on how many pages */
  matched?: number;
  /** patchWhere: the locked layers the rule fits, left as they are (absent: none) */
  skippedLocked?: LockedLayers;
  pages?: number;
  /** createTree: the id of each node the spec gave a `handle`, by handle (absent when none did). A keyed re-send lists
   *  only the handles that are new: on a node it built, or given to a node that had none. */
  handles?: Record<string, string>;
  /** createTree with `createPage`: the id of the page it made (on the op that made it; a page the file had is not named) */
  pageCreated?: string;
  /** createTree with `createSection`: the id of the section it made (on the op that made it) */
  sectionCreated?: string;
  /** createTree with a `key`: the key the result is stored under */
  key?: string;
  /** createTree, a keyed re-send: each node updated in place — its id, its handle, the spec fields that changed */
  changed?: Array<{ id: string; handle?: string; fields: string[] }>;
  /** createTree, a keyed re-send: how many nodes the spec no longer has (or built anew) were removed */
  removed?: number;
  /** createTree, a keyed re-send: how many frames had their layers put in a new order (and gained none) */
  reordered?: number;
  /** createTree, a keyed re-send: the spec is the one sent last time, so nothing changed; annotate: as `annotations` says */
  unchanged?: true;
  /** createTree, a keyed re-send: each layer built anew that a warning names, its old id → its new one */
  rebuilt?: Record<string, string>;
  /** createTree, a keyed re-send: the layers that were other than the spec they were last built from (absent: none) */
  handEdits?: HandEditList;
  collection?: string;
  from?: string;
  to?: string;
  /** move: the node's new parent */
  parentId?: string;
  /** delete: the node is gone */
  deleted?: true;
  /** replaceWithInstance: the layer the instance (`id`) replaced (`swapped`), removed; how many values it carried over, and how many
   *  layers and texts went with the layer that the component had no place for */
  swapped?: string;
  carried?: number;
  lost?: number;
  /** setReactions: how many reactions the layer has now, and how many it had before */
  reactions?: number;
  replaced?: number;
  /** setReactions: the flow Figma started on its own, the page having none, when the layer got its first connection */
  flowAdded?: string;
  /** setFlowStart: the flow the frame starts now (`from`: its old name, when it started one already); clearFlowStart:
   *  `from` is the flow it no longer starts */
  flow?: string;
  /** annotate: how many annotations the layer has now (with `unchanged`: it had this text already, so none was added) */
  annotations?: number;
  /** setVariable: the modes it changed, by name */
  modes?: string[];
  /** createVariables: what happened to the collection itself — made, given modes it lacked, or neither */
  result?: CreateOutcome;
  /** createVariables: the modes the collection gained, by name */
  modesAdded?: string[];
  /** createVariables / createStyles: each row of the table, in order — the id of its variable or style, and what
   *  happened to it */
  rows?: Array<[string, CreateOutcome]>;
}
/** One layer of a keyed result that is other than the spec it was last built from: what was changed on it, in the card's
 *  words, by what the write does with each (`keeps` it, `replaces` it with the new spec's, `loses` it with the layer). */
export interface HandEditedLayer { id: string; name: string; keeps?: string[]; replaces?: string[]; loses?: string[] }
/** Every such layer of a re-send, and what is not read. */
export interface HandEditList { layers: HandEditedLayer[]; notRead: string }
/** What a create op did with one name: made it, changed the one the file had, or found it already as asked. */
export type CreateOutcome = "created" | "updated" | "unchanged";
/** A create op as the dry run's plugin side sees it: the names it would make and the ones it would update in place (a
 *  createVariables op's collection and modes included, as "collection 'X'" and "mode 'Y'"). */
export interface CreatePlan {
  create: string[];
  update: string[];
}
/** Why a whole batch was refused before any op ran — the refusals a caller must hand to the PERSON at the Figma
 *  window rather than fix itself. Nothing in the file changed (unless `edits-off` also carries `failedAt`, below).
 *    `edits-off`  — the designer has not ticked "Allow edits" (figma-plugin/src/edits.ts).
 *    `rejected`   — review was on and the designer pressed Reject on the card (figma-plugin/src/review.ts); their
 *                   typed reason, if any, is in `reason`.
 *    `unreviewed` — it waited for review and nobody applied it: the card ran out of time, the agent stopped asking
 *                   for it, or withdrew it (figma_write {ticket, cancel}).
 *    `waiting`    — another write is waiting for the designer's review; one card at a time. */
export type WriteRefusal = "edits-off" | "rejected" | "unreviewed" | "waiting";
/** The sentence a refused `edits-off` batch carries as `error`, and what figma_write shows the agent. */
export const EDITS_OFF_MESSAGE =
  "Edits are off in the Design Twin plugin — tick 'Allow edits' in the plugin window, then retry. Nothing in the file was changed.";
/** The longest rejection reason passed on to the agent: longer text is cut, and says so. */
export const REVIEW_REASON_MAX = 500;
/** A rejection reason as the agent gets it: trimmed, cut to REVIEW_REASON_MAX; undefined when there is none. */
export function reviewReason(raw: unknown): string | undefined {
  const said = typeof raw === "string" ? raw.trim() : "";
  if (!said) return undefined;
  return said.length > REVIEW_REASON_MAX ? said.slice(0, REVIEW_REASON_MAX) + "… (cut)" : said;
}
/** The sentence a `rejected` batch carries as `error`: the refusal, then the designer's own reason, quoted so it reads
 *  as theirs. */
export function rejectedMessage(reason: string | undefined): string {
  return "The designer rejected this write in the Design Twin plugin window. Nothing in the file was changed. " +
    (reason ? "Their reason: \"" + reason + "\"" : "They gave no reason.");
}
/** How a waiting write ended without being applied: its card ran out of time (REVIEW_CARD_MAX_MS), its agent stopped
 *  asking for it (REVIEW_IDLE_MS after the last pending answer), or withdrew it. */
export type UnreviewedEnd = "timed-out" | "expired" | "withdrawn";
/** The sentence an `unreviewed` batch carries as `error`, by how its review card ended (figma-plugin/src/review.ts). */
export function unreviewedMessage(end: UnreviewedEnd, waitMs: number): string {
  const nothing = " Nothing in the file was changed.";
  if (end === "timed-out") {
    return "Nobody applied or rejected this write in the Design Twin plugin window within " + Math.round(waitMs / 60000) +
      " min, so it was not applied." + nothing + " Ask the designer to watch the plugin window, then send it again.";
  }
  if (end === "expired") return "This write was withdrawn: its ticket was not asked about again within " + Math.round(waitMs / 60000) + " min, so the card in the plugin window came down." + nothing;
  return "This write was withdrawn at the agent's request before the designer answered." + nothing;
}
/** The sentence a batch refused because another one waits for review carries as `error`. */
export function waitingMessage(ticket: string): string {
  return "Another write is waiting for the designer's review in the Design Twin plugin window (ticket '" + ticket + "'). " +
    "Call figma_write {ticket: '" + ticket + "'} to wait for its answer (or add cancel: true to withdraw it), then send this batch again. Nothing in the file was changed.";
}
/** A write waiting for the designer, answered after the hold (figma-plugin/src/review.ts): call figma_write {ticket}
 *  again. Small on purpose: the agent may poll it many times. */
export interface WritePending {
  pending: true;
  ticket: string;
  /** why it waits, in the designer's words (review-policy.ts) */
  why: string;
  /** how long it has waited so far, rounded ("2 min", "45 s") */
  waited: string;
  note: string;
}
/** What a `write` or `writeTicket` answers: the batch's result, or `pending` while the designer has not answered. */
export type WriteReply = WriteResult | WritePending;
export function isPending(r: WriteReply): r is WritePending {
  return (r as { pending?: unknown }).pending === true;
}
/** The note every pending answer carries. */
export function pendingNote(ticket: string, idleMs: number): string {
  return "The designer has not answered yet. Call figma_write {ticket: '" + ticket + "'} again to keep waiting — do not re-send the ops — and tell the user the change waits for them in the Design Twin plugin window. " +
    "If no call asks within " + Math.round(idleMs / 60000) + " min, the card is withdrawn and nothing is applied.";
}
/** One line of the plugin window's review card for each op: the sentence the dry run gives (`change`) where it has
 *  one, else one built from the same preview step's fields. So the card shows the data figma_write's dry run returns
 *  (writeOpPreview), and any later form of the review can show it too (docs/write-plane-spec.md decision 18). */
export function reviewLines(ops: readonly WriteOp[]): string[] {
  return ops.map((o, i) => {
    const s = writeOpPreview(o, i);
    if (s.change) return s.change;
    const parts: string[] = [];
    if (s.op === "createFrame") parts.push("creates a frame" + (o.name ? " '" + o.name + "'" : "") + " — " + s.target);
    else if (s.op === "createText") parts.push("creates a text" + (s.newText !== undefined ? " \"" + s.newText + "\"" : "") + " — " + s.target);
    else if (s.op === "setFill") parts.push("node " + (s.target || "?") + ": the fill becomes " + (s.newFill || "?"));
    else if (s.op === "setText") parts.push("node " + (s.target || "?") + ": the text becomes \"" + (s.newText !== undefined ? s.newText : "") + "\"");
    else parts.push(s.op + " " + (s.target || ""));
    // A create's preview step names only where it lands: what it makes is read from the op itself, every field the
    // plugin sets (writes.ts applyWrite), so the designer sees the whole of what they apply.
    if (s.op === "createFrame") {
      if (o.width && o.height) parts.push(o.width + "×" + o.height);
      if (o.layoutMode) parts.push((o.layoutMode === "HORIZONTAL" ? "row" : "column") + " auto-layout");
      if (o.itemSpacing != null) parts.push("gap " + o.itemSpacing);
      if (o.padding) parts.push("padding " + o.padding.join(" "));
    }
    if (s.op === "createText" && o.fontSize) parts.push("size " + o.fontSize);
    if ((s.op === "createFrame" || s.op === "createText") && o.fill) parts.push("fill " + o.fill);
    return parts.join(", ");
  });
}
/** writes.ts applyWrites' reply: `ok: false` on a partial failure, with what was applied before it. A batch
 *  refused whole carries `refused` (and no `failedAt`: no op was tried); one stopped partway because the designer
 *  unticked "Allow edits" carries `refused` AND `failedAt`, with the applied prefix. */
export interface WriteResult {
  ok: boolean;
  applied: AppliedWrite[];
  failedAt?: number;
  failedOp?: string;
  error?: string;
  refused?: WriteRefusal;
  /** `rejected` only: the reason the designer typed on the review card, when they typed one. */
  reason?: string;
  /** `unreviewed` only: how its review card ended — withdrawn at the agent's request, expired (not asked about again),
   *  or timed out (nobody answered). Only `withdrawn` is a withdrawal that took. */
  unreviewed?: UnreviewedEnd;
  /** On a failure: the changes earlier in the batch that were undone — values put back as they were, nodes the batch
   *  created removed, moved nodes back where they were (they are not in `applied`). Absent when there were none, and
   *  when the batch stopped because edits were turned off. */
  restored?: AppliedWrite[];
  /** What the batch accepted but had no effect (a createTree spec's x/y inside auto-layout, …). Absent when none. */
  warnings?: string[];
  /** On success, when Figma split the batch into several undo steps: how many Cmd-Z presses take it back. Figma ends a
   *  step at each component property declared, edited or deleted (the call included), so the count is those calls, plus
   *  one when the batch changed the file after the last of them. Absent when the batch is one step. */
  undoSteps?: number;
  /** With `undoSteps`: what each press takes back, in a sentence to pass on to the designer. */
  undoNote?: string;
  /** On success: each image the batch made from a file, with the hash Figma gave it (a later spec can name it by `hash`)
   *  and its size in pixels. Absent when no paint named a file. */
  images?: Array<{ file: string; hash: string; w: number; h: number }>;
}

/** What follows a source edit (writeImpact): the layers that use the variable or style (directly, or through an alias
 *  or a style bound to the variable), the instances of a main component, the styles bound to a variable and the
 *  variables that alias it. A count that does not apply is left out. */
export interface WriteImpactCounts {
  nodes?: number;
  instances?: number;
  styles?: number;
  variables?: number;
}
/** The slots (instance-swap properties) a createTree's instances leave at their default: how many, and up to five. */
export interface SlotsLeft {
  count: number;
  samples: string[];
  /** instances of a library component (by key) whose slots are not read before it is imported: `count` leaves them out */
  unread?: number;
}
/** One op of a writeImpact reply: a source edit's counts, or why the file refuses it. Only the source edits of the
 *  batch get `affects` (a layer op only when it changes a main component or a layer inside one). */
export interface WriteImpactStep {
  index: number;
  op: WriteOpName;
  affects?: WriteImpactCounts;
  /** the file refuses the op as it is now: a library-owned item (naming its file when Figma says which), no such name */
  problem?: string;
  /** createVariables / createStyles: what it would create and what it would update in place; a component spec: the
   *  component, under create or update */
  plan?: CreatePlan;
  /** annotate: that the layer has this text already; a component spec: what the write would do, in a sentence ("would update component 'Button' in place (3 instances follow)") */
  change?: string;
  /** a createTree with `bind`: what the file would bind */
  bind?: BindCounts;
  /** a createTree (not a component spec): the instance-swap properties its instances give no value, so they keep their
   *  default — how many, and a few ("tree.children[2]: 'Button'.Icon") */
  slotsLeft?: SlotsLeft;
  /** a keyed createTree (or component spec) the file has a result for: how many of its existing layers the re-send
   *  changes, those this plugin session created left out (the review's count, decision 18) */
  changedLayers?: number;
  /** …each layer it would build anew that loses or carries over something, word for word as the applied reply's `warnings` */
  warnings?: string[];
  /** …and the layers that are other than the spec they were last built from */
  handEdits?: HandEditList;
  /** patchWhere: what the rule matches (counts per page, samples, the token) */
  match?: RuleMatch;
  /** delete: how many layers it takes (the one named included, an instance as one) and how many of them this plugin
   *  session did not create — a delete that takes one always waits for the designer (decision 24) */
  deletes?: { layers: number; existing: number };
  /** replaceWithInstance: what the swap carries over and loses (swap-spec.ts SwapPlan) */
  swap?: SwapPlan;
}
/** writeImpact's reply: the dry run's file-side half. `warnings`: pages that could not be read, so a count may be low. */
export interface WriteImpactReply {
  steps: WriteImpactStep[];
  /** the locked layers the batch changes the values of, each once: one is enough to make a real write wait for the designer.
   *  Absent when it changes none, and from a plugin built before this. */
  locked?: LockedLayers;
  warnings?: string[];
}

// ---------------------------------------------------------------- the map

export interface Commands {
  ping: { args: NoArgs; reply: PingReply };
  whoami: { args: NoArgs; reply: WhoamiReply };
  getSelection: { args: NoArgs; reply: SelectionEntry[] };
  getChanges: { args: ChangesArgs; reply: ChangesReply };
  listPages: { args: ListPagesArgs; reply: ListPagesReply };
  listChildren: { args: NodeArgs; reply: ListChildrenReply };
  listLibraries: { args: NoArgs; reply: ListLibrariesReply };
  exportFull: { args: ExportFullArgs; reply: FullExportReply };
  exportDesignSystem: { args: DesignSystemArgs; reply: DesignSystemReply };
  exportLibrary: { args: ExportLibraryArgs; reply: DesignSystemReply };
  exportSelection: { args: ReadOptArgs; reply: ScreenReply };
  exportNode: { args: ExportNodeArgs; reply: ScreenReply };
  screenshot: { args: ScreenshotArgs; reply: ScreenshotReply };
  write: { args: WriteArgs; reply: WriteReply };
  writeTicket: { args: WriteTicketArgs; reply: WriteReply };
  writeImpact: { args: WriteArgs; reply: WriteImpactReply };
}

export type Cmd = keyof Commands;

/** A command with its arguments, as a discriminated union — `switch (req.cmd)` narrows `req.args`. */
export type CommandRequest = { [C in Cmd]: { cmd: C; args: Commands[C]["args"] } }[Cmd];

// ---------------------------------------------------------------- run traits

/**
 * How a command runs in the plugin relative to every other run in that file — the ONE rule, enforced by the
 * plugin's run scheduler (figma-plugin/src/state.ts scheduleRun) for every caller alike: a CLI or MCP request
 * through any bridge, and the plugin window's own export buttons.
 *   - exclusive: mutates the plugin's shared per-run state (assets, stats, warnings, memo caches) or the
 *     document. Runs alone, in arrival order, bracketed as a run (the window shows it; it can be cancelled).
 *   - scene: reads scene nodes and mutates nothing, but must not overlap an exclusive run. An export's
 *     catalogue walk holds figma.skipInvisibleInstanceChildren on across its awaits; a listing inside that
 *     window silently omits hidden layers of instances (listLibraries also toggles the flag itself), and
 *     getSelection's reads of a selected hidden instance layer throw (Plugin API docs,
 *     figma.skipInvisibleInstanceChildren). So it waits its turn on the same chain, but is not bracketed: it
 *     takes milliseconds, and the window has no export to show for it.
 *   - identity: reads only figma.root / figma.currentPage — no node walk. Answers at once, DURING an export:
 *     "is that file still there, and which file is it?" must not wait out a 12-minute pull.
 */
export type RunKind = "exclusive" | "scene" | "identity";

export interface CommandTraits {
  run: RunKind;
  /** Walks a tree into an export (a reply write-out.ts lands on disk) and can run for minutes: the commands a
   *  one-shot bridge's stall check and progress ticks are for (route.ts), and a read plan can send (read-plan.ts). */
  export: boolean;
}

// The runtime twin of `Cmd`, carrying each command's traits. `satisfies` a Record keyed by the union, so the
// compiler checks it both ways (a command added to `Commands` without a row here fails to compile, and so does a
// stray row) while keeping each row's literal types for ExportCmd below.
const COMMAND_TRAITS = {
  ping: { run: "identity", export: false },
  whoami: { run: "identity", export: false },
  getSelection: { run: "scene", export: false },
  // The change feed (figma-plugin/src/change-feed.ts): a copy out of the plugin's own ring, no node read (the
  // file's style lists at most) — answered without waiting for an export that is running.
  getChanges: { run: "identity", export: false },
  listPages: { run: "scene", export: false },
  listChildren: { run: "scene", export: false },
  listLibraries: { run: "scene", export: false },
  exportFull: { run: "exclusive", export: true },
  exportDesignSystem: { run: "exclusive", export: true },
  exportLibrary: { run: "exclusive", export: true },
  exportSelection: { run: "exclusive", export: true },
  exportNode: { run: "exclusive", export: true },
  screenshot: { run: "exclusive", export: true },
  write: { run: "exclusive", export: false },
  // A write waiting for review, asked about by its ticket: answered at once from the plugin's own record of it (a
  // document change it leads to — the batch applied on approval, a preview put back — is scheduled as a run of its own).
  writeTicket: { run: "identity", export: false },
  // Reads the file to count what a source edit would carry to (figma_write's dry run); changes nothing.
  writeImpact: { run: "scene", export: false },
} as const satisfies Record<Cmd, CommandTraits>;

export function isCmd(x: string): x is Cmd {
  return Object.prototype.hasOwnProperty.call(COMMAND_TRAITS, x);
}

/** Every command name, in declaration order. */
export const COMMANDS: readonly Cmd[] = Object.keys(COMMAND_TRAITS).filter(isCmd);

/** The commands whose traits say `export: true`. */
export type ExportCmd = { [C in Cmd]: (typeof COMMAND_TRAITS)[C]["export"] extends true ? C : never }[Cmd];

/** How `cmd` runs relative to other runs in its file (RunKind). */
export function runKind(cmd: Cmd): RunKind {
  return COMMAND_TRAITS[cmd].run;
}

/** May `cmd` be sent again when it is not known whether the first one ran? Every read may. A `write` may have changed the
 *  file, and a `writeTicket` may have collected the only answer to one. */
export function repeatable(cmd: Cmd): boolean {
  return cmd !== "write" && cmd !== "writeTicket";
}

/** Is `cmd` a command whose traits say it is an export (any string: an unknown one is not). */
export function isExportCmd(cmd: string): cmd is ExportCmd {
  return isCmd(cmd) && COMMAND_TRAITS[cmd].export;
}

// ---------------------------------------------------------------- reply shape checks

// Each check names the FIRST thing wrong, in the caller's vocabulary ("`pages` is not an array"), so
// the message that reaches a user says what the plugin sent instead of what the reader tripped over.
// Deliberately light — the required top-level fields and their kind — the documents inside are the
// producer's contract (doc-types.ts), not re-validated here.
type Field = [name: string, kind: "string" | "number" | "boolean" | "array" | "object"];

function fields(r: unknown, spec: Field[]): string | null {
  if (!isRecord(r)) return "not an object";
  for (const [name, kind] of spec) {
    const v = r[name];
    const bad =
      kind === "array" ? !Array.isArray(v)
      : kind === "object" ? !isRecord(v)
      : typeof v !== kind;
    if (bad) return v === undefined ? `\`${name}\` is missing` : `\`${name}\` is not ${kind === "array" ? "an array" : kind === "object" ? "an object" : "a " + kind}`;
  }
  return null;
}

const REPLY_CHECKS: { [C in Cmd]: (r: unknown) => string | null } = {
  ping: (r) => (isRecord(r) && r.pong === true ? null : isRecord(r) ? "`pong` is not true" : "not an object"),
  whoami: (r) => fields(r, [["instanceId", "string"], ["file", "string"]]),
  getSelection: (r) => (Array.isArray(r) ? null : "not an array"),
  getChanges: (r) => fields(r, [["cursor", "number"], ["dropped", "boolean"], ["watching", "object"], ["changes", "array"]]),
  listPages: (r) => fields(r, [["pages", "array"], ["manifest", "object"]]),
  listChildren: (r) => fields(r, [["id", "string"], ["children", "array"], ["manifest", "object"]]),
  listLibraries: (r) => fields(r, [["libraries", "array"], ["warnings", "array"]]),
  exportFull: (r) => fields(r, [["designSystem", "object"], ["layersDoc", "object"], ["assets", "array"]]),
  exportDesignSystem: (r) => fields(r, [["designSystem", "object"]]),
  exportLibrary: (r) => fields(r, [["designSystem", "object"]]),
  exportSelection: (r) => fields(r, [["screenName", "string"], ["screen", "object"], ["assets", "array"]]),
  exportNode: (r) => fields(r, [["screenName", "string"], ["screen", "object"], ["assets", "array"]]),
  screenshot: (r) => fields(r, [["id", "string"], ["reference", "string"], ["assets", "array"]]),
  write: (r) => writeReplyError(r),
  writeTicket: (r) => writeReplyError(r),
  writeImpact: (r) => fields(r, [["steps", "array"]]),
};

/** A write's answer: a result, or a pending ticket. */
function writeReplyError(r: unknown): string | null {
  if (isRecord(r) && r.pending === true) return fields(r, [["ticket", "string"]]);
  return fields(r, [["ok", "boolean"], ["applied", "array"]]);
}

/** What is structurally wrong with `reply` for `cmd`, or null when it has the shape `Commands[cmd]["reply"]` promises. */
export function replyShapeError(cmd: Cmd, reply: unknown): string | null {
  return REPLY_CHECKS[cmd](reply);
}

// ---------------------------------------------------------------- argument shape checks

/** What a node-scoped command answers when it has no node id. ONE string on purpose: the wire check
 *  below and the collectors (collect.ts, for their direct callers) both throw it, so a caller sees the
 *  same text whichever of them catches the omission. */
export const NO_NODE_ID = "No node id provided.";

// The argument twin of REPLY_CHECKS: each names the FIRST argument that does not have the type its
// `*Args` interface declares, or returns null. Two rules keep every call that worked before this
// check working:
//   - an UNDECLARED key is ignored, never refused. The collectors have only ever read the keys they
//     know (Run.useReads walks the read-option names, listPages reads `depth`, autoCss spreads and reads `css`),
//     so an extra key — e.g. a read option sent to a catalog pull — has always been harmless.
//   - `undefined` is "absent" (JSON drops it on the wire; in-process callers pass it for "default").
// `null` is NOT "absent" for an optional key (no typed sender produces it) — except `nodeId`, where the
// collectors have always mapped null to NO_NODE_ID, and that answer is kept.
type ArgsCheck = (a: Record<string, unknown>) => string | null;

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number";

/** `key` is absent or passes `ok`. `what` completes "`label` is not …" (`label` defaults to `key`). */
function opt(a: Record<string, unknown>, key: string, ok: (v: unknown) => boolean, what: string, label: string = key): string | null {
  const v = a[key];
  return v === undefined || ok(v) ? null : `\`${label}\` is not ${what}`;
}
/** The first non-null of a list of checks, or null. */
function first(errs: Array<string | null>): string | null {
  for (const e of errs) if (e !== null) return e;
  return null;
}

const READ_OPT_NAMES: readonly ReadOptName[] = READ_OPTS.map((o) => o.name);
const readOptArgs: ArgsCheck = (a) => first(READ_OPT_NAMES.map((k) => opt(a, k, isBool, "a boolean")));
const nodeArgs: ArgsCheck = (a) =>
  a.nodeId === undefined || a.nodeId === null ? NO_NODE_ID : isStr(a.nodeId) ? null : "`nodeId` is not a string";
const designSystemArgs: ArgsCheck = (a) => opt(a, "variantVisuals", isBool, "a boolean");
const isPageSel = (v: unknown): boolean => isStr(v) || (Array.isArray(v) && v.every(isStr));

const isWriteOpName = (v: unknown): v is WriteOpName => isStr(v) && Object.prototype.hasOwnProperty.call(WRITE_OPS, v);
const isPadding = (v: unknown): boolean => Array.isArray(v) && v.length === 4 && v.every(isNum);
const WRITE_STR_FIELDS: readonly WriteStrField[] = ["parentId", "name", "fill", "text", "nodeId", "color", "collection", "mode", "page", "section", "variable", "style", "component"];
const WRITE_NUM_FIELDS = ["width", "height", "itemSpacing", "fontSize"];
const isIndex = (v: unknown): boolean => isNum(v) && Number.isInteger(v) && v >= 0;
/** Op `i` of a write batch against WriteOp: `op` names one of the ops, every other declared field has its
 *  type, and the op's row in WRITE_OPS has every field it requires. The wire check (argsShapeError, which the
 *  plugin's handleBridge applies to every `write` before it runs) is this, and writes.ts applyWrites repeats it. */
export function writeOpError(o: unknown, i: number): string | null {
  const at = `ops[${i}]`;
  if (!isRecord(o)) return `\`${at}\` is not an object`;
  const op = o.op;
  if (!isWriteOpName(op)) return `\`${at}.op\` is not one of ${WRITE_OP_NAMES.join(" | ")}`;
  const typeErr = first([
    ...WRITE_STR_FIELDS.map((k) => opt(o, k, isStr, "a string", `${at}.${k}`)),
    ...WRITE_NUM_FIELDS.map((k) => opt(o, k, isNum, "a number", `${at}.${k}`)),
    opt(o, "layoutMode", (v) => v === "HORIZONTAL" || v === "VERTICAL", "HORIZONTAL or VERTICAL", `${at}.layoutMode`),
    opt(o, "padding", isPadding, "four numbers", `${at}.padding`),
    opt(o, "index", isIndex, "a whole number ≥ 0", `${at}.index`),
    opt(o, "bind", isBool, "a boolean", `${at}.bind`),
    opt(o, "createPage", isBool, "a boolean", `${at}.createPage`),
    opt(o, "createSection", isBool, "a boolean", `${at}.createSection`),
  ]);
  if (typeErr !== null) return typeErr;
  // The sizes Figma refuses, said before anything runs (0 is "not given", as the plugin reads it).
  const sizeErr = first([
    ...["width", "height"].map((k) => opt(o, k, (v) => v === 0 || (isNum(v) && v >= 0.01), "0.01 or more", `${at}.${k}`)),
    opt(o, "fontSize", (v) => v === 0 || (isNum(v) && v >= 1), "1 or more", `${at}.fontSize`),
    opt(o, "padding", (v) => Array.isArray(v) && v.every((n) => isNum(n) && n >= 0), "four numbers of 0 or more", `${at}.padding`),
  ]);
  if (sizeErr !== null) return sizeErr;
  // A spec path is read by figma_write (spec-file.ts), which hands the plugin the spec itself: one that arrives here
  // came round the MCP server.
  if (o.treeFile !== undefined) return `\`${at}.treeFile\`: a spec path is read by figma_write on the MCP server; send the spec itself as \`tree\``;
  if (o.reactions !== undefined && op !== "setReactions") return `\`${at}.reactions\`: only a setReactions op sets a layer's prototype interactions`;
  if (o.bind !== undefined && op !== "createTree") return `\`${at}.bind\`: only a createTree binds its spec's values to the file's variables and styles`;
  for (const k of ["where", "scope", "token"]) if (o[k] !== undefined && op !== "patchWhere") return `\`${at}.${k}\`: only patchWhere picks its layers by a rule (\`where\`, \`scope\`, \`token\`)`;
  const badPlace = placeError(o, at);
  if (badPlace !== null) return badPlace;
  const missing = missingWriteFields(op, o);
  if (missing.length) return `\`${at}\` (${op}): missing ${missing.join(", ")}`;
  if (op === "createTree") {
    const { problems } = checkTree(o.tree);
    if (problems.length) return treeRefusal(problems.map((p) => p.replace(/^tree/, `${at}.tree`)));
  }
  if (op === "patch") {
    const { problems } = checkPatch(o.set, `${at}.set`);
    if (problems.length) return patchRefusal(problems);
  }
  if (op === "patchWhere") {
    const problems = [...checkRule(o, at).problems, ...checkPatch(o.set, `${at}.set`).problems];
    if (problems.length) return patchRefusal(problems);
  }
  if (op === "setReactions") {
    const { problems } = checkReactions(o.reactions, `${at}.reactions`);
    if (problems.length) return reactionRefusal(problems);
  }
  if (op === "setFlowStart") {
    const bad = flowNameError(o.name, at);
    if (bad !== null) return bad;
  }
  if (op === "annotate") {
    const bad = annotationTextError(o.text, at);
    if (bad !== null) return bad;
  }
  const badSwap = swapFieldError(o, at);
  if (badSwap !== null) return badSwap;
  if (op === "clearFlowStart" && o.name !== undefined) return `\`${at}.name\`: clearFlowStart takes only the frame's \`nodeId\` (the flow it starts goes with it)`;
  if (op === "setVariable") {
    const { problems } = checkVariableEdit(o, at);
    if (problems.length) return sourceRefusal(problems);
  }
  if (op === "setStyle") {
    const { problems } = checkStyleSet(o.set, `${at}.set`);
    if (problems.length) return sourceRefusal(problems);
  }
  if (op === "createVariables") {
    const { problems } = checkCreateVariables(o, at);
    if (problems.length) return sourceRefusal(problems);
  }
  if (op === "createStyles") {
    const { problems } = checkCreateStyles(o, at);
    if (problems.length) return sourceRefusal(problems);
  }
  return null;
}
const writeArgs: ArgsCheck = (a) => {
  if (!Array.isArray(a.ops)) return a.ops === undefined ? "`ops` is missing" : "`ops` is not an array";
  return first([...a.ops.map(writeOpError), swapBatchError(a.ops), imageTableError(a.images), opt(a, "holdMs", isNum, "a number")]);
};
const writeTicketArgs: ArgsCheck = (a) => first([
  isStr(a.ticket) && a.ticket ? null : a.ticket === undefined ? "`ticket` is missing" : "`ticket` is not a non-empty string",
  opt(a, "holdMs", isNum, "a number"), opt(a, "cancel", isBool, "a boolean"),
]);

/** NoArgs: nothing is read, so nothing can be wrong (see the undeclared-key rule above). */
const noArgs: ArgsCheck = () => null;

const ARGS_CHECKS: { [C in Cmd]: ArgsCheck } = {
  ping: noArgs,
  whoami: noArgs,
  getSelection: noArgs,
  getChanges: (a) => opt(a, "since", (v) => isNum(v) && Number.isSafeInteger(v) && v >= 0, "a whole number ≥ 0"),
  listPages: (a) => opt(a, "depth", (v) => v === 1 || v === 2, "1 or 2"),
  listChildren: nodeArgs,
  listLibraries: noArgs,
  exportFull: (a) => first([readOptArgs(a), opt(a, "allPages", isBool, "a boolean"), opt(a, "page", isPageSel, "a string or an array of strings")]),
  exportDesignSystem: designSystemArgs,
  exportLibrary: (a) => first([designSystemArgs(a), opt(a, "asLibrary", isStr, "a string")]),
  exportSelection: readOptArgs,
  exportNode: (a) => first([nodeArgs(a), readOptArgs(a)]),
  screenshot: (a) => first([nodeArgs(a), opt(a, "scale", isNum, "a number")]),
  write: writeArgs,
  writeTicket: writeTicketArgs,
  writeImpact: writeArgs,
};

/** What is wrong with `args` for `cmd` — the text a caller sees — or null when it has the shape
 *  `Commands[cmd]["args"]` declares. A missing node id reads NO_NODE_ID verbatim (what the collectors
 *  answered before this check existed); anything else names the command it was sent to. */
export function argsShapeError(cmd: Cmd, args: unknown): string | null {
  if (!isRecord(args)) return `bad ${cmd} args: not an object`;
  const e = ARGS_CHECKS[cmd](args);
  return e === null || e === NO_NODE_ID ? e : `bad ${cmd} args: ${e}`;
}

/** The type-level face of ARGS_CHECKS (a predicate cannot be read off a table of `string | null`). */
function hasArgs<C extends Cmd>(cmd: C, a: Record<string, unknown>): a is Record<string, unknown> & Commands[C]["args"] {
  return ARGS_CHECKS[cmd](a) === null;
}

export type ParsedRequest = { ok: true; req: CommandRequest } | { ok: false; error: string };

/**
 * The wire's `{ cmd, args }` as a `CommandRequest`, or the error to answer with. `args` that is not an
 * object (absent, null, an array) reads as `{}` — what handleBridge has always done — so an
 * argument-less command keeps working whatever its sender put there, and a node-scoped one answers
 * NO_NODE_ID. A switch rather than a table lookup because it is what lets each branch build its own
 * `{ cmd, args }` member without an assertion: inside `case "x"` both `cmd` and (after the predicate)
 * `a` have that command's types.
 */
export function parseCommandRequest(cmd: string, args: unknown): ParsedRequest {
  if (!isCmd(cmd)) return { ok: false, error: "unknown cmd: " + cmd };
  const a: Record<string, unknown> = isRecord(args) ? args : {};
  const bad = (): ParsedRequest => ({ ok: false, error: argsShapeError(cmd, a) || `bad ${cmd} args` });
  switch (cmd) {
    case "ping": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "whoami": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "getSelection": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "getChanges": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "listPages": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "listChildren": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "listLibraries": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "exportFull": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "exportDesignSystem": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "exportLibrary": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "exportSelection": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "exportNode": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "screenshot": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "write": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "writeTicket": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    case "writeImpact": return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
    default: {
      // Exhaustive: a command added to `Commands` without a case here fails to compile.
      const exhaustive: never = cmd;
      return { ok: false, error: "unknown cmd: " + String(exhaustive) };
    }
  }
}

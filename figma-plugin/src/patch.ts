// Patch by id (writes: patch): change the fields of an existing node (docs/write-plane-spec.md decisions 2, 5, 14, 15, 16).
//
// The patch's `set` has been checked whole before this module sees it (bridge/src/patch-spec.ts checkPatch, run by
// the wire check and again by applyWrites). What is left can only be answered by the file, and is answered BEFORE the
// first op of the batch runs (resolvePatchOps): the node exists and is a kind that has each field (a text for `text`,
// an instance for `props`, auto-layout for a gap), the fonts a text change needs load, the instance's property names
// and values exist, and every variable and text style the patch names resolves — through tree-refs.ts, exactly as a
// tree spec's names do. Every problem of every op is listed in one refusal.
//
// Applying (applyPatch) first keeps what the node has now for everything the patch can touch, then sets the fields in
// PATCH_FIELDS order. The Change it returns puts all of it back, in a fixed order that Figma accepts (auto-layout before
// the sizes and sizing that need it, raw values before the variables bound to them, the text last); a patch that throws
// halfway puts itself back before the error reaches the batch, and a later op failing puts the whole patch back.
//
// Plugin API facts this leans on (@figma/plugin-typings):
//   * Setting a field's raw value unbinds a variable bound to it; node.setBoundVariable(field, null) unbinds and keeps
//     the value. A paint is bound or unbound with figma.variables.setBoundVariableForPaint (a copy comes back).
//   * Setting `characters`, a text style or a range's font needs every font involved loaded first; a text style is set
//     with setTextStyleIdAsync / setRangeTextStyleIdAsync under documentAccess "dynamic-page" ("" detaches it).
//   * getStyledTextSegments splits a text into runs that share the fields asked for, so a mixed text is kept run by run.
//   * layoutSizingHorizontal/Vertical "FILL" is valid only on a child of an auto-layout frame, "HUG" only on an
//     auto-layout frame or a text; resize() fixes the size it is given.
//   * An instance's getMainComponentAsync is the async form dynamic-page requires; componentProperties holds each
//     property's current value under the key setProperties takes.
import type { AppliedWrite, WriteOp } from "../../bridge/src/commands.ts";
import { checkPatch, isPatchSet, type PatchSet } from "../../bridge/src/patch-spec.ts";
import { imagePaint } from "./images";
import { NUMBER_TOKEN_FIELDS, runSummary, textOf, type NumberTokenField, type TreeFill } from "../../bridge/src/tree-spec.ts";
import { runDeps, solid } from "./tree";
import { applyRuns, axisProblem, runFontName } from "./text-runs";
import { isKey, mapProps, patchUses, resolveRefs, swapIds, swapTarget, variantFor, type RefResolution, type ResolvedRefs, type Use } from "./tree-refs";
import { errMsg, isList, setFills, setStrokes } from "./util";
import { boundEffect } from "./effect-of";
import { RestoreStopped, type Change, type OpProblem } from "./write-batch";
import { goneFrom, holding, inDocument, nodeById, noNode, removedWith, stillInDocument, stillToRestore } from "./node-lookup";

/** A patch op whose node, fonts and names all resolved. */
export interface PatchTarget {
  node: SceneNode;
  /** the node's name as the batch resolved it: what an error says of it once it is removed (Figma then reads no field
   *  of it but `id`, `removed` and `type`) */
  name: string;
  set: PatchSet;
  unbound: number;
  /** `props` keyed as setProperties takes them (null when the patch sets none) */
  props: Record<string, string | boolean> | null;
  /** a keyed update's swaps to a library component by key (keyed.ts): the key is in `props` until it applies, then the
   *  id of the component the tree's own resolution imported (`refs.components`) */
  swapsLater?: string[];
  refs: ResolvedRefs;
  /** the variables the node's number fields are bound to before the batch, by id: bound back on restore */
  bound: Map<string, Variable>;
  /** a text whose fonts were not loaded up front (a variable edit earlier in the batch may change them): applyPatch loads
   *  them, live, before anything is set */
  fontsLater?: true;
  /** a keyed update's clip as it was before the update set it (keyed.ts, just before this patch): put back first, before
   *  the paints and the effects, as a shadow's spread depends on it (Figma draws one only on a frame that clips and has a
   *  visible fill) */
  clipWas?: boolean;
}

/** A node field by name: read as unknown and written through its setter. The fields a patch keeps and puts back are
 *  listed by name (LAYOUT_PROPS, …), so they are reached the way Figma exposes them, as properties. */
const getF = (n: object, k: string): unknown => Reflect.get(n, k);
function setF(n: object, k: string, v: unknown): void {
  if (!Reflect.set(n, k, v)) throw new Error("cannot set " + k);
}
/** Bind (or, with null, unbind) a number field of `node` to a variable. */
function bindField(node: SceneNode, k: NumberTokenField, v: Variable | null): void {
  node.setBoundVariable(k, v);
}
/** The id of the variable `node`'s field `k` is bound to, or null. */
function boundId(node: SceneNode, k: string): string | null {
  const bv: unknown = "boundVariables" in node ? node.boundVariables : undefined;
  const a = bv && typeof bv === "object" ? getF(bv, k) : undefined;
  if (!a || typeof a !== "object") return null;
  const id = getF(a, "id");
  return typeof id === "string" ? id : null;
}
const has = (node: BaseNode, k: string): boolean => k in node;
const isFlex = (n: BaseNode | null): boolean => !!n && "layoutMode" in n && n.layoutMode !== "NONE";
const SPACING_FIELDS: readonly string[] = ["itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "counterAxisSpacing"];

type Direction = "row" | "column" | "none";
/** The node's auto-layout as the file has it now. */
function layoutNow(node: BaseNode | null): { dir: Direction; wrap: boolean } {
  const mode = node && "layoutMode" in node ? node.layoutMode : "NONE";
  return { dir: mode === "VERTICAL" ? "column" : mode === "HORIZONTAL" ? "row" : "none", wrap: !!node && "layoutWrap" in node && node.layoutWrap === "WRAP" };
}
/** The layout direction the node has once the patch's `layout` is set ("none" without auto-layout). */
function directionAfter(node: BaseNode, set: PatchSet): Direction {
  const l = set.layout;
  if (l && l.mode === "absolute") return "none";
  if (l && l.flexDirection) return l.flexDirection;
  const now = layoutNow(node).dir;
  if (now !== "none") return now;
  return l && l.display === "flex" ? "row" : "none";
}

/** Why the node cannot take this patch: `kind` — a field its kind of node does not have (fixed for the node); `state` —
 *  what depends on the file as it is now (its auto-layout, its parent's, its paints, its variant), which an earlier op of
 *  the same batch may change. Empty lists when it can. */
function unfit(node: SceneNode, set: PatchSet): { kind: string[]; state: string[] } {
  const kind: string[] = [];
  const state: string[] = [];
  const say = (list: string[]) => (field: string, m: string): void => { list.push("set." + field + ": " + m); };
  const fixed = say(kind), now = say(state);
  const what = "'" + node.name + "' is a " + node.type;
  for (const f of ["text", "runs", "autoResize"] as const) if (set[f] !== undefined && node.type !== "TEXT") fixed(f, "only on a TEXT node; " + what);
  const styles = set.styles;
  if (styles && styles.text !== undefined && node.type !== "TEXT") fixed("styles.text", "only on a TEXT node; " + what);
  if (styles && styles.fill !== undefined && !has(node, "setFillStyleIdAsync")) fixed("styles.fill", what + ", which has no fills");
  if (styles && styles.stroke !== undefined && !has(node, "setStrokeStyleIdAsync")) fixed("styles.stroke", what + ", which has no strokes");
  if (styles && styles.effect !== undefined && !has(node, "setEffectStyleIdAsync")) fixed("styles.effect", what + ", which has no effects");
  if (set.effects !== undefined && !has(node, "effects")) fixed("effects", what + ", which has no effects");
  if (set.props !== undefined && node.type !== "INSTANCE") fixed("props", "only on an INSTANCE node; " + what);
  if (set.fills !== undefined && !has(node, "fills")) fixed("fills", what + ", which has no fills");
  if (set.strokes !== undefined) {
    if (!has(node, "strokes")) fixed("strokes", what + ", which has no strokes");
    else if (set.strokes.weights !== undefined && !has(node, "strokeTopWeight")) fixed("strokes.weights", "per-side weights are not on a " + node.type + "; use `strokes.weight`");
  }
  if (set.radius !== undefined && !has(node, "cornerRadius")) fixed("radius", what + ", which has no corner radius");
  else if (set.radius !== undefined && node.type === "VECTOR") fixed("radius", "a vector's corner radius is set per vertex, which a patch cannot put back yet");
  else if (typeof set.radius === "object" && !has(node, "topLeftRadius")) fixed("radius", what + ", which has no per-corner radius; give one number");
  if (set.opacity !== undefined && !has(node, "opacity")) fixed("opacity", what + ", which has no opacity");
  if (set.box !== undefined && !has(node, "resize")) fixed("box", what + ", which cannot be resized");
  const flexAfter = directionAfter(node, set) !== "none";
  const l = set.layout;
  if (l) {
    if (!has(node, "layoutMode")) fixed("layout", what + ", which cannot have auto-layout (a frame, component or instance can)");
    else if (l.mode === undefined && l.display === undefined && !flexAfter) {
      const fields = Object.keys(l).filter((k) => l[k as keyof typeof l] !== undefined);
      now("layout", "'" + node.name + "' has no auto-layout, so " + fields.map((k) => "`layout." + k + "`").join(", ") + " would do nothing; add `display: \"flex\"`");
    } else if (flexAfter) {
      // Setting `display` keeps the wrapping the node has; only `flexWrap` changes it.
      const wraps = l.flexWrap === "wrap" || (l.flexWrap === undefined && layoutNow(node).wrap);
      for (const k of ["rowGap", "columnGap", "alignContent"] as const) if (l[k] !== undefined && !wraps) now("layout." + k, "needs wrapping: give `flexWrap: \"wrap\"` (the node does not wrap)");
      const dir = directionAfter(node, set);
      if (wraps && (dir === "column" ? l.rowGap : l.columnGap) !== undefined) now("layout." + (dir === "column" ? "rowGap" : "columnGap"), "is the main-axis gap in a wrapping " + dir + "; use `gap`");
      if (l.alignItems === "baseline" && dir === "column") now("layout.alignItems", "\"baseline\" works only in a row; the node is a column");
    }
  }
  for (const axis of ["widthMode", "heightMode"] as const) {
    const m = set[axis];
    if (m === undefined) continue;
    if (!has(node, "layoutSizingHorizontal")) { fixed(axis, what + ", which has no sizing mode"); continue; }
    if (m === "fill") {
      if (layoutNow(node.parent).dir === "none") now(axis, "\"fill\" needs a parent with auto-layout; '" + node.name + "''s parent has none");
      else if ("layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE") now(axis, "\"fill\" is not on an absolutely positioned child (it is out of the auto-layout flow)");
    }
    if (m === "hug" && node.type !== "TEXT" && !flexAfter) now(axis, "\"hug\" needs auto-layout on the node (or a TEXT); '" + node.name + "' has none — add `layout: {display: \"flex\"}`");
  }
  const t = set.tokens || {};
  for (const k of Object.keys(t) as Array<keyof typeof t>) {
    if (t[k] === undefined) continue;
    if (k === "fills" || k === "strokes") { if (!has(node, k)) fixed("tokens." + k, what + ", which has no " + k); continue; }
    if (!has(node, k)) { fixed("tokens." + k, what + ", which has no `" + k + "` to bind"); continue; }
    if (t[k] !== null && SPACING_FIELDS.indexOf(k) >= 0 && !flexAfter) now("tokens." + k, "needs auto-layout on the node; '" + node.name + "' has none");
  }
  if (t.fills === null && set.fills === undefined && node.type === "TEXT" && node.fills === figma.mixed) now("tokens.fills", "the text's paints differ from run to run; give `fills` to replace them instead");
  return { kind, state };
}

/** The instance's variant once `props` are set, checked against its variant now: the variant combination it ends on
 *  must exist (a state check: an earlier op may switch the variant). */
async function variantProblem(node: InstanceNode, props: Readonly<Record<string, string | boolean>>): Promise<string | null> {
  const main = await node.getMainComponentAsync();
  const owner = main && main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
  if (!main || !owner) return null;
  let defs: ComponentPropertyDefinitions;
  try { defs = owner.componentPropertyDefinitions; } catch { defs = {}; }
  const shown = variantFor(owner, main, props, defs);
  return "missing" in shown ? "set.props: component '" + owner.name + "' has no variant " + shown.missing : null;
}

/** The checks of a patch that read the file as it is now (unfit's `state`, the variant), run right before it applies:
 *  an earlier op of the batch may have changed what they read. Throws with every problem. */
export async function checkBeforeApply(t: PatchTarget): Promise<void> {
  const problems = unfit(t.node, t.set).state;
  if (t.props && t.node.type === "INSTANCE") { const v = await variantProblem(t.node, t.props); if (v) problems.push(v); }
  if (problems.length) throw new Error(problems.join("; ") + " (checked right before this op ran, after the earlier ops of the batch)");
}

/** An op before `index` in the batch can change the layout, parents, child lists or variants the checks of a later op
 *  read (everything but a variable-mode op, a prototype op and a delete, which runs last). */
export function changesBefore(ops: readonly WriteOp[], index: number): boolean {
  return ops.slice(0, index).some((o) => !leavesLayout(o));
}
/** An op that changes no layer's layout, parent, children or variant: a variable mode, a prototype interaction, a flow. */
export function leavesLayout(o: WriteOp): boolean {
  return o.op === "setVariableMode" || o.op === "clearVariableMode" || o.op === "setReactions" || o.op === "setFlowStart" || o.op === "clearFlowStart" || o.op === "delete";
}

/** The text style a whole text has now (null when it has none, or several). */
async function textStyleNow(t: TextNode): Promise<TextStyle | null> {
  const id = t.textStyleId;
  if (typeof id !== "string" || !id) return null;
  let st: BaseStyle | null = null;
  try { st = await figma.getStyleByIdAsync(id); } catch { st = null; }
  return st && st.type === "TEXT" ? st : null;
}

/** Every font a text node uses now (all of them, for a mixed text). */
function fontsOf(t: TextNode): FontName[] {
  const len = t.characters.length;
  if (len > 0) return t.getRangeAllFontNames(0, len);
  return t.fontName !== figma.mixed ? [t.fontName] : [];
}

/**
 * Resolve every patch op of a batch against the file. Every op is looked at, so the refusal lists every problem at
 * once; the variables and text styles of all of them are resolved together (one lookup per name).
 */
export async function resolvePatchOps(ops: readonly WriteOp[]): Promise<{ targets: Map<number, PatchTarget>; problems: OpProblem[]; imports: RefResolution["imports"]; importCount: number }> {
  const targets = new Map<number, PatchTarget>();
  const problems: OpProblem[] = [];
  const uses: Use[] = [];
  const loaded = new Map<string, Promise<string | null>>();
  const loadFont = (f: FontName): Promise<string | null> => {
    const key = f.family + "|" + f.style;
    let p = loaded.get(key);
    if (!p) {
      p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
      loaded.set(key, p);
    }
    return p;
  };

  for (const [index, op] of ops.entries()) {
    if (op.op !== "patch") continue;
    // After an op that can change the file's layout, parents or variants, the checks that read them run right before
    // this op applies instead (checkBeforeApply), against the file as the earlier ops left it.
    const later = changesBefore(ops, index);
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    const set = op.set;
    // Checked by writeOpError already; this is the narrowing, and a last line.
    if (!isPatchSet(set)) { bad("the patch did not pass its check"); continue; }
    uses.push(...patchUses(index, set));
    const nd = op.nodeId ? await nodeById(op.nodeId) : null;
    if (!nd) { bad("no node with id '" + String(op.nodeId) + "' (invalid or removed)"); continue; }
    // A text's fonts can be bound to variables, so after a variable edit of the batch (sources.ts) the fonts it has when
    // the patch runs are not known yet: keepText loads them then, and a missing one fails the op (the batch is put back).
    const fontsLater = ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables");
    const target = await resolvePatchNode(nd, set, later, loadFont, bad, fontsLater);
    if (target) targets.set(index, target);
  }
  const r = await resolveRefs(uses, loadFont);
  problems.push(...r.problems);
  for (const t of targets.values()) t.refs = r.refs;
  return { targets, problems, imports: r.imports, importCount: r.importCount };
}

/**
 * Resolve one patch against its node: the node is a layer the patch's fields fit (`later`: the checks that read the file
 * as it is now wait for checkBeforeApply), the fonts a text change keeps load, the instance's properties map. Every
 * problem goes to `bad`; null when there was one. The target's `refs` are empty: the caller fills them from its own
 * resolution of the patch's names (patchUses → resolveRefs).
 */
export async function resolvePatchNode(nd: BaseNode, set: PatchSet, later: boolean, loadFont: (f: FontName) => Promise<string | null>, bad: (message: string) => void, fontsLater = false, librarySwaps = false): Promise<PatchTarget | null> {
  // Deleted or detached since its caller found it, or at one of the awaits below (node-lookup.ts): missing, as its lookup
  // would have said, and nothing more of it is read (a removed node's fields throw).
  const gone = (): boolean => goneFrom(nd, bad);
  if (gone()) return null;
  if (nd.type === "DOCUMENT" || nd.type === "PAGE") { bad("'" + nd.name + "' is a " + nd.type + "; a patch changes a layer on a page"); return null; }
  const node = nd;
  const name = node.name;
  const fit = unfit(node, set);
  const misfits = later ? fit.kind : [...fit.kind, ...fit.state];
  for (const m of misfits) bad(m);
  // A text change keeps the text as it was, run by run, to put back: its fonts must load either way (`fontsLater`: checked
  // when it applies, by keepText).
  if (node.type === "TEXT" && !fontsLater) {
    const fonts = await fontsToKeep(node);
    if (gone()) return null;
    for (const f of fonts) {
      const err = await loadFont(f);
      if (err) bad("'" + name + "' uses the " + err + ", so it cannot be changed");
    }
    if (gone()) return null;
  }
  // A patch's runs without a text style use fonts of their own (a family or weight left out is the text's, as its first
  // character has it now: setting the characters gives every one that formatting): each must load. Runs over a text
  // style (the patch's, or the one the text has) load their weight when they apply (text-runs.ts).
  if (node.type === "TEXT" && set.runs && !(set.styles && set.styles.text !== undefined) && !fontsLater) {
    const len = node.characters.length;
    const sid = len ? node.getRangeTextStyleId(0, 1) : node.textStyleId;
    const f0 = len ? node.getRangeFontName(0, 1) : node.fontName;
    if (!(typeof sid === "string" && sid) && f0 !== figma.mixed) {
      const base = { family: f0.family, weight: f0.style };
      for (const f of runSummary(set.runs, base, false).fonts) {
        const err = await loadFont({ family: f.family, style: f.weight });
        if (err) bad("set.runs: the " + err);
      }
      // A run's variable-font axes, against the family it ends up in (as a tree spec's are, tree.ts variationProblems).
      set.runs.forEach((r, i) => {
        if (r.textStyle !== undefined || !r.font) return;
        const axis = axisProblem(r.font.variationSettings, runFontName(r.font, base).family, "set.runs[" + i + "]");
        if (axis !== null) bad(axis);
      });
      if (gone()) return null;
    }
  }
  let props: Record<string, string | boolean> | null = null;
  let swapsLater: string[] | undefined;
  if (set.props && node.type === "INSTANCE") {
    const main = await node.getMainComponentAsync();
    if (gone()) return null;
    if (!main) { bad("set.props: the instance '" + name + "' has no main component to read its properties from"); return null; }
    // its component (or set) removed since an earlier await of the batch: missing, never read; one only out of the
    // document (a soft-deleted main) is still read, as before (rules.ts ownersNow)
    if (removedWith(main)) { bad("set.props: " + noNode(main.id, "component")); return null; }
    const owner = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
    if (owner && removedWith(owner)) { bad("set.props: " + noNode(owner.id, "component")); return null; }
    let defs: ComponentPropertyDefinitions;
    try { defs = (owner || main).componentPropertyDefinitions; } catch { defs = {}; }
    const mname = (owner || main).name; // read before the swaps' awaits: a component gone at one of them is never read
    const mapped = mapProps(set.props, defs, mname, true);
    if ("errors" in mapped) { for (const e of mapped.errors) bad("set.props: " + e); return null; }
    // A keyed update (`librarySwaps`): a swap to a library component by key is imported by the tree's own resolution, and
    // set to it when the patch applies.
    const held: Array<[string, string]> = [];
    if (librarySwaps) for (const k of Object.keys(mapped.ok)) {
      const d = Object.prototype.hasOwnProperty.call(defs, k) ? defs[k] : undefined;
      const v = mapped.ok[k];
      if (!d || d.type !== "INSTANCE_SWAP" || typeof v !== "string" || !isKey(v) || "ok" in await swapTarget(v)) continue;
      held.push([k, v]);
      delete mapped.ok[k];
    }
    const swapErr = await swapIds(mapped.ok, defs, mname, swapTarget);
    if (swapErr) { bad("set.props: " + swapErr); return null; }
    for (const [k, v] of held) mapped.ok[k] = v;
    if (held.length) swapsLater = held.map(([k]) => k);
    if (gone()) return null;
    if (!later) { const v = await variantProblem(node, mapped.ok); if (v) { bad(v); return null; } }
    if (gone()) return null;
    props = mapped.ok;
  }
  // The variables the node's number fields are bound to now: a raw value set by the patch unbinds one, and a
  // restore binds it back.
  const bound = new Map<string, Variable>();
  const boundIds = NUMBER_TOKEN_FIELDS.map((k) => boundId(node, k));
  for (const id of boundIds) {
    if (!id || bound.has(id)) continue;
    let v: Variable | null = null;
    try { v = await figma.variables.getVariableByIdAsync(id); } catch { v = null; }
    if (v) bound.set(id, v);
  }
  if (gone()) return null;
  if (misfits.length) return null;
  return { node, name, set, unbound: checkPatch(set).summary.unbound, props, refs: { instances: new Map(), variables: new Map(), textStyles: new Map(), paintStyles: new Map(), effectStyles: new Map(), components: new Map() }, bound, ...(swapsLater ? { swapsLater } : {}), ...(fontsLater && node.type === "TEXT" ? { fontsLater: true as const } : {}) };
}

// ---------------------------------------------------------------- keeping and putting back

/** `v` as JSON with every object's keys sorted: two values Figma hands back with their keys in another order compare
 *  equal. */
function canonical(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(getF(v, k))).join(",") + "}";
}
const same = (a: unknown, b: unknown): boolean => a === b || canonical(a) === canonical(b);
/** Set `k` back to `v` when it differs (an unchanged field is not touched: setting some fields is only valid in some
 *  states, and a field the batch did not change needs no setting). */
function putBack(n: object, k: string, v: unknown): void {
  if (!same(getF(n, k), v)) setF(n, k, v);
}
const LAYOUT_PROPS = ["layoutMode", "layoutWrap", "itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "primaryAxisAlignItems",
  "counterAxisAlignItems", "counterAxisSpacing", "counterAxisAlignContent", "itemReverseZIndex"] as const;
const STROKE_PROPS = ["strokes", "strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "strokeAlign"] as const;
const CORNER_PROPS = ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"] as const;
/** Every writable range property of a text, by its StyledTextSegment field and the suffix of its getRange* / setRange*
 *  methods, in the order they are put back (a decoration's details after the decoration). */
const RANGE_PROPS = [
  ["fontName", "FontName"], ["fontSize", "FontSize"], ["lineHeight", "LineHeight"], ["letterSpacing", "LetterSpacing"], ["textCase", "TextCase"],
  ["textDecoration", "TextDecoration"], ["textDecorationStyle", "TextDecorationStyle"], ["textDecorationOffset", "TextDecorationOffset"],
  ["textDecorationThickness", "TextDecorationThickness"], ["textDecorationColor", "TextDecorationColor"], ["textDecorationSkipInk", "TextDecorationSkipInk"],
  ["paragraphSpacing", "ParagraphSpacing"], ["paragraphIndent", "ParagraphIndent"], ["listOptions", "ListOptions"], ["listSpacing", "ListSpacing"],
  ["indentation", "Indentation"], ["hyperlink", "Hyperlink"], ["textWrapStyle", "TextWrapStyle"], ["fills", "Fills"],
] as const;
/** A text's own properties a text style also replaces (they are per node, not per range): put back after the runs. */
const NODE_TEXT_PROPS = ["leadingTrim", "hangingPunctuation", "hangingList"] as const;
/** Decoration details read null when there is no decoration: nothing to set back. */
const NULLABLE_ONLY_READ: readonly string[] = ["textDecorationStyle", "textDecorationOffset", "textDecorationThickness", "textDecorationColor", "textDecorationSkipInk"];
const SEGMENT_FIELDS = [...RANGE_PROPS.map(([f]) => f), "textStyleId", "fillStyleId", "boundVariables", "textStyleOverrides"] as const;
/** On a run with a text style, the properties the style owns, and the override (TextStyleOverrideType) under which the
 *  run may differ from the style on each. A styled run can differ only by those overrides (any other change detaches the
 *  style), so once its style is set back only the overrides it had are set again: setting anything else on it would
 *  make an override it did not have (seen live: a link). Properties not listed here are not the style's (paints, lists). */
const STYLE_OWNED: Readonly<Record<string, string | null>> = {
  fontName: "SEMANTIC_WEIGHT|SEMANTIC_ITALIC", fontSize: null, lineHeight: null, letterSpacing: null, textCase: null,
  textDecoration: "TEXT_DECORATION", textDecorationStyle: "TEXT_DECORATION", textDecorationOffset: "TEXT_DECORATION",
  textDecorationThickness: "TEXT_DECORATION", textDecorationColor: "TEXT_DECORATION", textDecorationSkipInk: "TEXT_DECORATION",
  paragraphSpacing: null, paragraphIndent: null, listSpacing: null, hyperlink: "HYPERLINK",
};
/** The names of a segment's overrides (the runtime gives bare strings; the typings say `{type}`). */
const overrideNames = (r: { textStyleOverrides?: readonly unknown[] }): string[] =>
  (r.textStyleOverrides || []).map((o) => (typeof o === "string" ? o : o && typeof o === "object" ? String(getF(o, "type")) : "")).filter((x) => x !== "");
type Segment = Pick<StyledTextSegment, (typeof SEGMENT_FIELDS)[number] | "start" | "end">;
const TEXT_BINDABLE: readonly VariableBindableTextField[] = ["fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight", "paragraphSpacing", "paragraphIndent"];
/** Call `t`'s method `name` (a getRange* / setRange* the typings list in RANGE_PROPS) with `args`. */
const call = (t: TextNode, name: string, args: readonly unknown[]): unknown => {
  const fn = getF(t, name);
  if (typeof fn !== "function") throw new Error("this Figma version has no TextNode." + name);
  return Reflect.apply(fn, t, args);
};

/** Every font a text needs to be put back as it is now: the fonts it uses, and the fonts of the text styles its runs use
 *  (setting a style back needs the style's font loaded, even where the run overrides it with another). */
export async function fontsToKeep(t: TextNode): Promise<FontName[]> {
  const out = fontsOf(t).slice(); // a copy: Figma returns its arrays frozen
  const ids = new Set<string>();
  if (t.characters.length) { for (const r of t.getStyledTextSegments(["textStyleId"])) if (r.textStyleId) ids.add(r.textStyleId); }
  else if (typeof t.textStyleId === "string" && t.textStyleId) ids.add(t.textStyleId);
  for (const id of ids) {
    let st: BaseStyle | null = null;
    try { st = await figma.getStyleByIdAsync(id); } catch { st = null; }
    if (st && st.type === "TEXT") out.push(st.fontName);
  }
  return out;
}
/** A restore: puts a change back, asking `allowed` after every await (RestoreStopped once "Allow edits" is off). */
export type Restore = (allowed: () => boolean) => Promise<void>;
const checker = (allowed: () => boolean) => (): void => { if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off"); };

/** The props of `n` named in `keys` that it has, as they are now. */
function keep(n: object, keys: readonly string[]): Array<[string, unknown]> {
  return keys.filter((k) => k in n).map((k): [string, unknown] => [k, getF(n, k)]);
}
/** The variables `ids` name, by id (one that does not resolve is left out). */
async function variablesById(ids: Iterable<string>): Promise<Map<string, Variable>> {
  const out = new Map<string, Variable>();
  for (const id of ids) {
    if (out.has(id)) continue;
    let v: Variable | null = null;
    try { v = await figma.variables.getVariableByIdAsync(id); } catch { v = null; }
    if (v) out.set(id, v);
  }
  return out;
}

/** A text as it is now, run by run, and how to put it back: its characters; then each run's text style, every writable
 *  range property on top of it (RANGE_PROPS: font, size, spacing, case, decoration and its details, paragraph and list
 *  settings, link, paints), its paint style; then, last, the variables its runs were bound to (a raw value set above
 *  unbinds one). An empty text has no runs: the same properties are kept on the node. Every font it needs to be put back
 *  (fontsToKeep) is loaded here, before the caller changes anything; one that does not load is an error. `still` is called
 *  after each of those awaits, before the text is read again: it throws when the text is gone by then (holding). */
export async function keepText(t: TextNode, still: () => void = () => {}): Promise<Restore> {
  const fonts = await fontsToKeep(t);
  still();
  for (const f of fonts) {
    const failed = await figma.loadFontAsync(f).then(() => false, () => true);
    still();
    if (failed) throw new Error("'" + t.name + "' uses the font '" + f.family + " " + f.style + "', which is not available, so a change to it could not be put back");
  }
  const chars = t.characters;
  const runs: Segment[] = chars.length ? t.getStyledTextSegments([...SEGMENT_FIELDS]) : [];
  const nodeProps = keep(t, NODE_TEXT_PROPS).filter(([, v]) => v !== figma.mixed);
  // An empty text: its own properties (the ones it has), its style, paint style and bindings.
  const whole = chars.length ? null : {
    props: keep(t, RANGE_PROPS.map(([f]) => f)).filter(([, v]) => v !== figma.mixed && v !== null),
    textStyleId: t.textStyleId, fillStyleId: t.fillStyleId,
    bound: TEXT_BINDABLE.map((f): [VariableBindableTextField, string | null] => [f, boundId(t, f)]),
  };
  const ids: string[] = [];
  for (const r of runs) for (const f of TEXT_BINDABLE) { const a = r.boundVariables && r.boundVariables[f]; if (a) ids.push(a.id); }
  if (whole) for (const [, id] of whole.bound) if (id) ids.push(id);
  const vars = await variablesById(ids);
  return async (allowed) => {
    // After each await: "Allow edits" still on, and the text not removed meanwhile (its fields would throw; what was
    // set on it went with it, which the batch's put-back says: node-lookup.ts stillToRestore).
    const stop = checker(allowed);
    const check = (): void => { stop(); stillToRestore(t); };
    if (t.characters !== chars) t.characters = chars;
    if (whole) {
      // Its style (kept when it already matches), then the properties on top, then the bindings.
      const style = typeof whole.textStyleId === "string" ? whole.textStyleId : null;
      if (style !== null && t.textStyleId !== style) { await t.setTextStyleIdAsync(style); check(); }
      for (const [k, v] of whole.props) putBack(t, k, v);
      if (typeof whole.fillStyleId === "string" && t.fillStyleId !== whole.fillStyleId) { await t.setFillStyleIdAsync(whole.fillStyleId); check(); }
      for (const [f, id] of whole.bound) {
        if (boundId(t, f) === id) continue;
        const v = id ? vars.get(id) : null;
        if (v !== undefined) t.setBoundVariable(f, v);
      }
      for (const [k, v] of nodeProps) putBack(t, k, v);
      return;
    }
    if (same(t.getStyledTextSegments([...SEGMENT_FIELDS]), runs)) { for (const [k, v] of nodeProps) putBack(t, k, v); return; }
    // Runs that share one fill (a text split only by its fonts, or one run): put back through the text's own fills, which
    // keep a bound paint's own opacity; every range setter drops it (seen live, #177). The ranges then match, so the loop
    // below leaves them. Runs of different bound translucent fills cannot be put back as they were (the same range limit;
    // a write warns before making one).
    const first = runs[0];
    const fills0: unknown = first ? getF(first, "fills") : undefined;
    if (isList<Paint>(fills0 as ReadonlyArray<Paint> | undefined) && runs.every((r) => same(getF(r, "fills"), fills0))) {
      const now: unknown = t.fills;
      if (!same(now, fills0)) setFills(t, (fills0 as ReadonlyArray<Paint>).slice());
    }
    for (const r of runs) {
      const s = r.start, e = r.end;
      // A run that is the whole text takes its style through the node's own setter: the range setter marks the link
      // as an override of the style (seen live), the node setter does not.
      const all = s === 0 && e === t.characters.length;
      if (t.getRangeTextStyleId(s, e) !== r.textStyleId) {
        if (all) await t.setTextStyleIdAsync(r.textStyleId); else await t.setRangeTextStyleIdAsync(s, e, r.textStyleId);
        check();
      }
      const had = r.textStyleId ? overrideNames(r) : null;
      for (const [f, suffix] of RANGE_PROPS) {
        // A styled run: a property its style owns is set again only under an override the run had — except a decoration
        // and a link, which Figma keeps the style through (seen live, #186): one the batch gave the run is put back to
        // what it was (only when it differs, below), else a styled run's change to them stayed after a put-back. A
        // weight or a size set back would take the run out of its style, so those still wait for an override.
        if (had && Object.prototype.hasOwnProperty.call(STYLE_OWNED, f)) {
          const kind = STYLE_OWNED[f];
          const keepsStyle = kind === "TEXT_DECORATION" || kind === "HYPERLINK";
          if (!keepsStyle && (kind === null || kind === undefined || !kind.split("|").some((k) => had.indexOf(k) >= 0))) continue;
        }
        const want: unknown = getF(r, f);
        if (want === undefined || (want === null && NULLABLE_ONLY_READ.indexOf(f) >= 0)) continue;
        // Set only what differs (null and undefined alike are "none"): setting a property on a styled run makes it an
        // override of the style even when the value is the same (seen live: a link set to none became one).
        const got = call(t, "getRange" + suffix, [s, e]);
        if ((got === null || got === undefined) && (want === null || want === undefined)) continue;
        if (!same(got, want)) call(t, "setRange" + suffix, [s, e, want]);
      }
      if (typeof r.fillStyleId === "string" && t.getRangeFillStyleId(s, e) !== r.fillStyleId) {
        if (all) await t.setFillStyleIdAsync(r.fillStyleId); else await t.setRangeFillStyleIdAsync(s, e, r.fillStyleId);
        check();
      }
    }
    for (const r of runs) for (const f of TEXT_BINDABLE) {
      const want = r.boundVariables && r.boundVariables[f];
      const have = t.getRangeBoundVariable(r.start, r.end, f);
      const haveId = have && have !== figma.mixed ? have.id : null;
      if (want) {
        const v = vars.get(want.id);
        if (v && haveId !== want.id) t.setRangeBoundVariable(r.start, r.end, f, v);
      } else if (have !== null) t.setRangeBoundVariable(r.start, r.end, f, null);
    }
    for (const [k, v] of nodeProps) putBack(t, k, v);
  };
}

/** A node's paint or effect style link (fill, stroke, effect) as it is now, put back after its paints or effects: the
 *  style it had, or none ("", which detaches one the patch attached over values equal to it, where putting the values
 *  back would not). */
function keepStyleLink(n: SceneNode, field: "fillStyleId" | "strokeStyleId" | "effectStyleId"): ((check: () => void) => Promise<void>) | null {
  const old = field in n ? getF(n, field) : undefined;
  if (typeof old !== "string") return null;
  return async (check) => {
    if (getF(n, field) === old) return;
    if (field === "fillStyleId" && "setFillStyleIdAsync" in n) await n.setFillStyleIdAsync(old);
    else if (field === "strokeStyleId" && "setStrokeStyleIdAsync" in n) await n.setStrokeStyleIdAsync(old);
    else if (field === "effectStyleId" && "setEffectStyleIdAsync" in n) await n.setEffectStyleIdAsync(old);
    check();
  };
}

/** Everything the patch can change on the node, as it is now, and the restore that puts it back in a fixed order.
 *  `still` is checked after its awaits (keepText). */
async function snapshot(t: PatchTarget, still: () => void): Promise<Restore> {
  const n = t.node;
  const set = t.set;
  const tok = set.tokens || {};
  const steps: Array<(check: () => void) => void | Promise<void>> = [];
  // 0. a field the patch binds that was unbound: unbind it first, so the raw value below is the one it had
  const before = new Map<NumberTokenField, string | null>(NUMBER_TOKEN_FIELDS.filter((k) => k in n).map((k) => [k, boundId(n, k)]));
  steps.push(() => {
    for (const [k, id] of before) if (id === null && boundId(n, k) !== null) bindField(n, k, null);
  });
  // 1. the instance's property values (a variant switch can change its layout and size, which come after)
  if (t.props && n.type === "INSTANCE") {
    // A TEXT or BOOLEAN property can be bound to a variable: its alias is put back, not only the value it shows.
    const old: Record<string, string | boolean | VariableAlias> = {};
    const shown = (k: string): string => { const p = n.componentProperties[k]; return p ? JSON.stringify([p.value, p.boundVariables && p.boundVariables.value ? p.boundVariables.value.id : null]) : ""; };
    const was = new Map<string, string>();
    for (const k of Object.keys(t.props)) {
      const p = n.componentProperties[k];
      if (!p) continue;
      // An own property, whatever the name (a property may be named "__proto__").
      Object.defineProperty(old, k, { value: p.boundVariables && p.boundVariables.value ? p.boundVariables.value : p.value, enumerable: true, writable: true, configurable: true });
      was.set(k, shown(k));
    }
    steps.push(() => { if ([...was].some(([k, v]) => shown(k) !== v)) n.setProperties(old); });
  }
  // 2. auto-layout, and 3. the children's places when it is turned on or off (Figma moves them)
  const LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;
  const limitsTouched = LIMITS.some((k) => tok[k] !== undefined);
  const sizeTouched = set.box !== undefined || set.widthMode !== undefined || set.heightMode !== undefined || set.layout !== undefined || set.props !== undefined ||
    set.autoResize !== undefined || set.text !== undefined || set.runs !== undefined || set.styles !== undefined || tok.width !== undefined || tok.height !== undefined || limitsTouched;
  if (set.layout) {
    const props = keep(n, LAYOUT_PROPS);
    steps.push(() => { for (const [k, v] of props) putBack(n, k, v); });
    if ("children" in n) {
      const kids = n.children.map((k) => ({ k, at: keep(k, ["layoutPositioning", "layoutGrow", "layoutAlign"]), w: k.width, h: k.height, sizing: keep(k, ["layoutSizingHorizontal", "layoutSizingVertical"]), x: k.x, y: k.y }));
      steps.push(() => {
        const flex = isFlex(t.node);
        for (const c of kids) {
          if (flex) for (const [k, v] of c.at) putBack(c.k, k, v);
          if ((c.k.width !== c.w || c.k.height !== c.h) && "resize" in c.k) c.k.resize(c.w, c.h);
          if (flex) for (const [k, v] of c.sizing) putBack(c.k, k, v);
          putBack(c.k, "x", c.x);
          putBack(c.k, "y", c.y);
        }
      });
    }
  }
  // 4. the size and how it is decided
  if (sizeTouched && "resize" in n) {
    const w = t.node.width, h = t.node.height;
    const sizing = keep(n, ["layoutSizingHorizontal", "layoutSizingVertical"]);
    const auto = keep(n, ["textAutoResize"]);
    // A size limit bound to a variable can grow or shrink the node: the limits go back first, so they cannot hold the
    // size below away from what it was.
    const limits = limitsTouched ? keep(n, LIMITS) : [];
    steps.push(() => {
      for (const [k, v] of limits) putBack(n, k, v);
      if ((n.width !== w || n.height !== h) && "resize" in n) n.resize(w, h);
      const inFlex = isFlex(t.node.parent);
      for (const [k, v] of sizing) {
        if (v === "FILL" && !inFlex) continue; // valid only in an auto-layout parent: the size above stands
        if (v === "HUG" && t.node.type !== "TEXT" && !isFlex(t.node)) continue;
        if (v === "FIXED" && !inFlex && !isFlex(t.node)) continue;
        putBack(n, k, v);
      }
      for (const [k, v] of auto) putBack(n, k, v);
    });
  }
  // 5. paints (then the paint style they came from), strokes, corners and the plain fields; the raw values of the
  // number fields it binds
  const plain: Array<[string, unknown]> = [];
  const links: Array<(check: () => void) => Promise<void>> = [];
  // A text's paints and paint-style links can differ from run to run even when the paints look the same: every change
  // to them is kept run by run.
  // (An effect style alone is the node's, not its characters': no run-by-run keeping for it.)
  const textStyles = set.styles !== undefined && (set.styles.text !== undefined || set.styles.fill !== undefined || set.styles.stroke !== undefined);
  const textRuns = n.type === "TEXT" && (set.text !== undefined || set.runs !== undefined || textStyles || set.fills !== undefined || tok.fills !== undefined);
  const notMixed = ([, v]: [string, unknown]): boolean => v !== figma.mixed;
  const paintStyle = (k: "fill" | "stroke"): boolean => set.styles !== undefined && set.styles[k] !== undefined;
  if ((set.fills !== undefined || tok.fills !== undefined || paintStyle("fill")) && !textRuns) {
    plain.push(...keep(n, ["fills"]).filter(notMixed));
    const link = keepStyleLink(n, "fillStyleId");
    if (link) links.push(link);
  }
  if (set.strokes !== undefined || tok.strokes !== undefined || paintStyle("stroke") || tok.strokeWeight !== undefined || tok.strokeTopWeight !== undefined || tok.strokeRightWeight !== undefined ||
    tok.strokeBottomWeight !== undefined || tok.strokeLeftWeight !== undefined) {
    plain.push(...keep(n, STROKE_PROPS).filter(notMixed));
    const link = keepStyleLink(n, "strokeStyleId");
    if (link) links.push(link);
  }
  // Effects (each with the variables bound to it), then the effect style they came from: both after the clip, the paints
  // and their styles are back (a shadow's spread is drawn only on a frame that clips and has a visible fill).
  const effects: Array<[string, unknown]> = [];
  let effectLink: ((check: () => void) => Promise<void>) | null = null;
  if ((set.effects !== undefined || (set.styles !== undefined && set.styles.effect !== undefined)) && "effects" in n) {
    effects.push(...keep(n, ["effects"]));
    effectLink = keepStyleLink(n, "effectStyleId");
  }
  // A shape with one radius (a polygon, a star) has `cornerRadius` alone; a frame or rectangle has the four corners too
  // (`cornerRadius` is mixed when they differ).
  if (set.radius !== undefined || CORNER_PROPS.some((k) => tok[k] !== undefined)) plain.push(...keep(n, ["cornerRadius", ...CORNER_PROPS]).filter(notMixed));
  if (set.opacity !== undefined || tok.opacity !== undefined) plain.push(...keep(n, ["opacity"]));
  if (set.hidden !== undefined) plain.push(...keep(n, ["visible"]));
  if (set.name !== undefined) plain.push(...keep(n, ["name"]));
  const geometry: readonly string[] = ["width", "height", ...LIMITS];
  for (const k of Object.keys(tok) as NumberTokenField[]) if (geometry.indexOf(k) < 0 && NUMBER_TOKEN_FIELDS.indexOf(k) >= 0 && k in n) plain.push(...keep(n, [k]));
  // A keyed update's clip first, as its own step (set before this patch, so its Change is put back after this one): a
  // clip that cannot be put back is reported, and the fields below are still put back.
  const clipWas = t.clipWas;
  if (clipWas !== undefined && "clipsContent" in n) steps.push(() => { putBack(n, "clipsContent", clipWas); });
  steps.push(() => { for (const [k, v] of plain) putBack(n, k, v); });
  for (const link of links) steps.push(link);
  // 6. the text, run by run (its paints and paint-style links included)
  if (textRuns && n.type === "TEXT") {
    const text = await keepText(n, still);
    steps.push((check) => text(() => { check(); return true; }));
  }
  // 7. the effects, then the effect style: after the clip, the paints and their styles (a text's run by run) are back
  if (effects.length) steps.push(() => { for (const [k, v] of effects) putBack(n, k, v); });
  if (effectLink) steps.push(effectLink);
  // 8. the variables that were bound, bound again where a raw value above (or the patch) unbound them
  steps.push(() => {
    for (const [k, id] of before) {
      if (id === null || boundId(n, k) === id) continue;
      const v = t.bound.get(id);
      if (v) bindField(n, k, v);
    }
  });
  return async (allowed) => {
    // After each await (a paint style, a text style set back): "Allow edits" still on, and the node not removed meanwhile.
    // Removed, nothing is left to put back on it (its fields throw): the rest of the steps are not run, and the batch's
    // put-back says the change went with the node (node-lookup.ts stillToRestore).
    const stop = checker(allowed);
    const check = (): void => { stop(); stillToRestore(n); };
    const failed: string[] = [];
    for (const step of steps) {
      check();
      try { await step(check); } catch (e) {
        if (e instanceof RestoreStopped) throw e;
        failed.push(errMsg(e));
      }
    }
    if (failed.length) throw new Error(failed.join("; "));
  };
}

// ---------------------------------------------------------------- applying

const ALIGN_MAIN = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY", "space-around": "SPACE_AROUND" } as const;
const ALIGN_CROSS = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", baseline: "BASELINE" } as const;
const SIZING = { fill: "FILL", hug: "HUG", fixed: "FIXED" } as const;
const AUTO_RESIZE = { width_and_height: "WIDTH_AND_HEIGHT", height: "HEIGHT", truncate: "TRUNCATE", none: "NONE" } as const;
const nameList = (v: string | string[] | null | undefined): string[] => (v === undefined || v === null ? [] : typeof v === "string" ? [v] : v);

function variable(t: PatchTarget, ref: string): Variable {
  const v = t.refs.variables.get(ref);
  if (!v) throw new Error("variable '" + ref + "' was not resolved before the batch ran");
  return v;
}
const bindPaint = (t: PatchTarget, p: SolidPaint, ref: string | undefined): SolidPaint => (ref === undefined ? p : figma.variables.setBoundVariableForPaint(p, "color", variable(t, ref)));
/** `paints` with every colour variable unbound (the colour each shows stays). */
const unbindPaints = (paints: readonly Paint[]): Paint[] => paints.map((p) => (p.type === "SOLID" && p.boundVariables && p.boundVariables.color ? figma.variables.setBoundVariableForPaint(p, "color", null) : p));
const fillPaints = (t: PatchTarget, fills: readonly TreeFill[]): Paint[] => fills.map((f) => (f.type === "image" ? imagePaint(f) : bindPaint(t, solid(f.color === undefined ? "#000000" : f.color, f.opacity), f.tokens && f.tokens.color)));

/** Set the patch's fields on the node, in PATCH_FIELDS order. */
async function setFields(t: PatchTarget, consent: () => void): Promise<void> {
  const n = t.node;
  const { set } = t;
  const tok = set.tokens || {};
  if (t.props && n.type === "INSTANCE") {
    for (const k of t.swapsLater || []) {
      const ref = String(t.props[k]);
      const c = t.refs.components.get(ref);
      if (!c || !inDocument(c)) throw new Error("property '" + k + "' swaps to the library component '" + ref + "', which was not imported");
      t.props[k] = c.type === "COMPONENT_SET" ? c.defaultVariant.id : c.id;
    }
    n.setProperties(t.props);
  }
  if (set.name !== undefined) n.name = set.name;
  if (set.hidden !== undefined) n.visible = !set.hidden;
  if (set.opacity !== undefined) setF(n, "opacity", set.opacity);
  const l = set.layout;
  if (l && "layoutMode" in n) {
    if (l.mode === "absolute") n.layoutMode = "NONE";
    else {
      const dir = directionAfter(n, set);
      const mode = dir === "column" ? "VERTICAL" : "HORIZONTAL";
      if (n.layoutMode !== mode) n.layoutMode = mode;
      if (l.flexWrap !== undefined) setF(n, "layoutWrap", l.flexWrap === "wrap" ? "WRAP" : "NO_WRAP");
      if (l.gap !== undefined) setF(n, "itemSpacing", l.gap);
      if (l.padding) {
        setF(n, "paddingTop", l.padding[0] || 0);
        setF(n, "paddingRight", l.padding[1] || 0);
        setF(n, "paddingBottom", l.padding[2] || 0);
        setF(n, "paddingLeft", l.padding[3] || 0);
      }
      if (l.justifyContent) setF(n, "primaryAxisAlignItems", ALIGN_MAIN[l.justifyContent]);
      if (l.alignItems) setF(n, "counterAxisAlignItems", ALIGN_CROSS[l.alignItems]);
      const track = dir === "column" ? l.columnGap : l.rowGap;
      if (track !== undefined) setF(n, "counterAxisSpacing", track);
      if (l.alignContent) setF(n, "counterAxisAlignContent", l.alignContent === "space-between" ? "SPACE_BETWEEN" : "AUTO");
      if (l.reverseZ !== undefined) setF(n, "itemReverseZIndex", l.reverseZ);
    }
  }
  const box = set.box;
  if (box && "resize" in n) {
    const fixable = isFlex(n.parent) || isFlex(n);
    if (n.type === "TEXT" && set.autoResize === undefined) n.textAutoResize = box.h !== undefined ? "NONE" : "HEIGHT";
    if (fixable && box.w !== undefined) setF(n, "layoutSizingHorizontal", "FIXED");
    if (fixable && box.h !== undefined) setF(n, "layoutSizingVertical", "FIXED");
    n.resize(box.w !== undefined ? box.w : n.width, box.h !== undefined ? box.h : n.height);
  }
  for (const [axis, field] of [["widthMode", "layoutSizingHorizontal"], ["heightMode", "layoutSizingVertical"]] as const) {
    const m = set[axis];
    if (m === undefined) continue;
    // "fixed" outside any auto-layout is what the node already is: nothing to set.
    if (m === "fixed" && !isFlex(n.parent) && !isFlex(n)) continue;
    setF(n, field, SIZING[m]);
  }
  if (typeof set.radius === "number") setF(n, "cornerRadius", set.radius);
  else if (set.radius) {
    const r = set.radius;
    if (r.tl !== undefined) setF(n, "topLeftRadius", r.tl);
    if (r.tr !== undefined) setF(n, "topRightRadius", r.tr);
    if (r.br !== undefined) setF(n, "bottomRightRadius", r.br);
    if (r.bl !== undefined) setF(n, "bottomLeftRadius", r.bl);
  }
  if ("fills" in n) {
    if (set.fills) setFills(n, fillPaints(t, set.fills));
    else if (tok.fills === null && n.fills !== figma.mixed) n.fills = unbindPaints(n.fills);
    else if (tok.fills !== undefined && tok.fills !== null) setFills(n, nameList(tok.fills).map((ref) => bindPaint(t, solid("#000000"), ref)));
  }
  const st = set.strokes;
  if ("strokes" in n) {
    const strokeNames = nameList(tok.strokes);
    if (st && st.colors) setStrokes(n, st.colors.map((c, i) => bindPaint(t, solid(c), strokeNames[i])));
    else if (tok.strokes === null) n.strokes = unbindPaints(n.strokes);
    else if (strokeNames.length) setStrokes(n, strokeNames.map((ref) => bindPaint(t, solid("#000000"), ref)));
    if (st) {
      if (st.weight !== undefined) setF(n, "strokeWeight", st.weight);
      const w = st.weights;
      if (w) {
        if (w.top !== undefined) setF(n, "strokeTopWeight", w.top);
        if (w.right !== undefined) setF(n, "strokeRightWeight", w.right);
        if (w.bottom !== undefined) setF(n, "strokeBottomWeight", w.bottom);
        if (w.left !== undefined) setF(n, "strokeLeftWeight", w.left);
      }
      if (st.align) n.strokeAlign = st.align === "inside" ? "INSIDE" : st.align === "outside" ? "OUTSIDE" : "CENTER";
    }
  }
  // A paint style over the paints just set (setting raw paints detaches one).
  for (const k of ["fill", "stroke"] as const) {
    const ref = set.styles && set.styles[k];
    if (ref === undefined) continue;
    const style = t.refs.paintStyles.get(ref);
    if (!style) throw new Error("paint style '" + ref + "' was not resolved before the batch ran");
    if (k === "fill" && "setFillStyleIdAsync" in n) await n.setFillStyleIdAsync(style.id);
    else if (k === "stroke" && "setStrokeStyleIdAsync" in n) await n.setStrokeStyleIdAsync(style.id);
    consent();
  }
  // Effects, each bound to its variables, after the paints and their styles (a shadow's spread is drawn only over a
  // visible fill); an effect style over them (setting raw effects detaches one).
  if (set.effects && "effects" in n) n.effects = set.effects.map((e) => boundEffect(e, t.refs.variables));
  const effectRef = set.styles && set.styles.effect;
  if (effectRef !== undefined && "setEffectStyleIdAsync" in n) {
    const style = t.refs.effectStyles.get(effectRef);
    if (!style) throw new Error("effect style '" + effectRef + "' was not resolved before the batch ran");
    await n.setEffectStyleIdAsync(style.id);
    consent();
  }
  if (n.type === "TEXT") {
    const styleRef = set.styles && set.styles.text;
    if (styleRef !== undefined) {
      const style = t.refs.textStyles.get(styleRef);
      if (!style) throw new Error("text style '" + styleRef + "' was not resolved before the batch ran");
      await n.setTextStyleIdAsync(style.id);
      consent();
    }
    if (set.text !== undefined || set.runs) n.characters = textOf(set);
    if (set.runs) {
      // Over the text as it is now that its characters are set (each takes the first one's formatting): its text style,
      // the patch's or the one it had, else its font.
      const style = styleRef !== undefined ? t.refs.textStyles.get(styleRef) || null : await textStyleNow(n);
      consent();
      const f = n.fontName;
      await applyRuns(n, set.runs, f !== figma.mixed ? { family: f.family, weight: f.style } : undefined, style, { ...runDeps(t.refs, consent, !t.fontsLater), runsAt: "set.runs" }, true);
    }
    if (set.autoResize !== undefined) n.textAutoResize = AUTO_RESIZE[set.autoResize];
  }
  // Last: a raw value set above would unbind a variable bound here.
  for (const k of NUMBER_TOKEN_FIELDS) {
    const ref = tok[k];
    if (ref === undefined) continue;
    bindField(n, k, ref === null ? null : variable(t, ref));
  }
}

/**
 * Set a patch resolved against a source's layer on `node`, the same layer of a fresh copy of it (clones.ts): the checks
 * that read the file are run against the copy where it is now, then the fields are set. Nothing is kept to put back:
 * the copy is new, and a throw removes it with the tree it is in.
 */
export async function patchCopy(t: PatchTarget, node: SceneNode, consent: () => void): Promise<void> {
  // The copy's layer, made before the build's first await: deleted or detached at one of them (node-lookup.ts), it fails
  // as missing. Checked before it is read, and before anything is set after the awaits here (holding: the text-style
  // await in setFields too); between them nothing of it is read but its name, kept from before.
  stillInDocument(node);
  const name = node.name;
  const on: PatchTarget = { ...t, node };
  const fit = unfit(node, t.set);
  const problems = fit.kind.concat(fit.state);
  if (on.props && node.type === "INSTANCE") { const v = await variantProblem(node, on.props); if (v) problems.push(v); }
  if (problems.length) throw new Error("'" + name + "' (" + node.id + ", a layer of a copy): " + problems.join("; "));
  if (on.fontsLater && node.type === "TEXT") {
    for (const f of await fontsToKeep(node)) {
      try { await figma.loadFontAsync(f); } catch { throw new Error("'" + name + "' uses the font '" + f.family + " " + f.style + "', which is not available in this file, so it cannot be changed"); }
    }
  }
  const held = holding(node, consent);
  held();
  await setFields(on, held);
}

/**
 * Apply a resolved patch, keeping what it replaces. Its Change is on `changes` before the first field is set, so a
 * patch stopped partway ("Allow edits" turned off during the text-style await) is still reported as applied. A patch
 * that throws puts back what it already set before the error goes on (unless `allowed` says "Allow edits" is off by
 * then: the plugin then changes nothing more). `consent` is checked after every await.
 */
export async function applyPatch(t: PatchTarget, consent: () => void, allowed: () => boolean, changes: Change[]): Promise<Change> {
  // Resolved before the batch ran: deleted or detached since (before this op, or at any of its awaits), it fails as its
  // lookup would have. Checked before the node is read at all, and after every await (node-lookup.ts holding).
  const still = (): void => stillInDocument(t.node);
  still();
  await checkBeforeApply(t);
  still();
  // Every field of a text (its size and resizing included) needs its fonts loaded: the ones it has now, when they were
  // left to this point.
  if (t.fontsLater && t.node.type === "TEXT") {
    const fonts = await fontsToKeep(t.node);
    still();
    for (const f of fonts) {
      const failed = await figma.loadFontAsync(f).then(() => false, () => true);
      still();
      if (failed) throw new Error("'" + t.node.name + "' uses the font '" + f.family + " " + f.style + "', which is not available in this file, so it cannot be changed");
    }
  }
  const kept = await snapshot(t, still);
  still();
  consent();
  // A node removed since its fields were set reads nothing back (Figma throws on every field of it but `id`): what it
  // was set to went with it, and that is what the reply says, not Figma's read errors.
  const restore: Restore = async (ok) => {
    stillToRestore(t.node);
    await kept(ok);
  };
  const applied: AppliedWrite = { id: t.node.id };
  if (t.unbound) applied.unbound = t.unbound;
  const change: Change = { applied, kind: "patched node", what: "the changes to '" + t.node.name + "' (" + t.node.id + ")", on: t.node, restore };
  changes.push(change);
  try {
    // The node checked again after the text-style await, before the fields after it are set.
    await setFields(t, holding(t.node, consent));
  } catch (e) {
    if (allowed()) {
      // Put back here so the op leaves nothing; if that fails or is stopped, the Change stays for the batch to report.
      try { await restore(allowed); changes.splice(changes.indexOf(change), 1); } catch { /* the batch's restore tries again and reports it */ }
    }
    throw e;
  }
  return change;
}

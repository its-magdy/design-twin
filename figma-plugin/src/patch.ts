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
// halfway puts itself back before the error reaches the batch, and a later op failing puts the whole patch back. What it
// moves around the node, and the node's own place, are around.ts's.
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
import { componentKey, componentRootOf } from "../../bridge/src/component-spec.ts";
import { checkPatch, isPatchSet, styledFontFields, type PatchFont, type PatchSet } from "../../bridge/src/patch-spec.ts";
import { imagePaint } from "./images";
import { gradientPaint } from "./gradient-of";
import { NUMBER_TOKEN_FIELDS, runSummary, textOf, type NumberTokenField, type TreeFill } from "../../bridge/src/tree-spec.ts";
import { runDeps, solid } from "./tree";
import { applyRuns, axisProblem, DECORATION, LETTER_SPACING, LINE_HEIGHT, runFontName, TEXT_CASE } from "./text-runs";
import { isKey, mapProps, patchUses, resolveRefs, swapIds, swapTarget, variantFor, type RefResolution, type ResolvedRefs, type Use } from "./tree-refs";
import { errMsg, isList, setFills, setStrokes } from "./util";
import { boundEffect } from "./effect-of";
import { newRestorePass, notQuite, RestoreStopped, type Change, type Note, type OpProblem, type RestorePass } from "./write-batch";
import { addField, addPlace, canonical, isGroup, addSize, addStyled, boundId, coordTo, fieldTo, keptSentence, quoted, resizeTo, same, sizeTo, sizingField, sizingTo, styledTo, unsaid, watch, type Field, type Watch } from "./kept";
import { asLeft, backFrom, stillAsShown } from "./card-guard";
import { stillUnlocked } from "./locks";
import { mergeText, TEXT_KEYS, withoutTheirs, withPart, type Merged, type Run, type TextNow } from "./text-merge";
import { fontMissing, fontReady, loadFontAgain } from "./fonts";
import { shownFills } from "./text-paint";
import { KEY_DATA } from "./keyed-store";
import { goneFrom, holding, inDocument, nodeById, noNode, removedWith, stillInDocument, stillToRestore } from "./node-lookup";

/** A patch op whose node, fonts and names all resolved. */
export interface PatchTarget {
  /** a re-send's text: called after each step that can change its size (tree.ts standing), so each is judged alone */
  stepped?: () => void;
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
  /** a text whose fonts an earlier op of the batch may change: applyPatch loads what was left to it, live, before anything
   *  is set */
  fontsLater?: FontsLater;
  /** a keyed update's clip as it was before the update set it (keyed.ts, just before this patch): put back first, before
   *  the paints and the effects, as a shadow's spread depends on it (Figma draws one only on a frame that clips and has a
   *  visible fill) */
  clipWas?: boolean;
  /** a keyed update's frame: its sizing modes in the spec. Turning auto-layout on makes Figma hug the frame both ways, and
   *  turning it off fixes a side that fills; here it keeps the size and the sides that fill, as a fresh build has them */
  sized?: readonly [width: string | undefined, height: string | undefined];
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
  for (const f of ["text", "font", "runs", "autoResize"] as const) if (set[f] !== undefined && node.type !== "TEXT") fixed(f, "only on a TEXT node; " + what);
  // A raw font takes a text out of its text style: never by the way.
  const own = styledFontFields(set.font);
  if (own.length && node.type === "TEXT" && node.textStyleId !== "" && node.textStyleId !== undefined) now("font", "'" + node.name + "' is in a text style (the whole text or a part of it), which decides " + own.map((k) => "`" + k + "`").join(", ") + "; name another style in `styles.text`, or edit the style with setStyle");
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
  if (t.fills === null && set.fills === undefined && node.type === "TEXT" && shownFills(node) === figma.mixed) now("tokens.fills", "the text's paints differ from run to run; give `fills` to replace them instead");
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
 *  read (everything but a variable-mode op, a prototype op, an annotation and a delete, which runs last). */
export function changesBefore(ops: readonly WriteOp[], index: number): boolean {
  return ops.slice(0, index).some((o) => !leavesLayout(o));
}
/** An op that changes no layer's layout, parent, children or variant: a variable mode, a prototype interaction, a flow, an annotation. */
export function leavesLayout(o: WriteOp): boolean {
  return o.op === "setVariableMode" || o.op === "clearVariableMode" || o.op === "setReactions" || o.op === "setFlowStart" || o.op === "clearFlowStart" || o.op === "annotate" || o.op === "delete";
}

/** What the earlier ops of the batch leave unknown of a text's fonts, so it is looked up right before the patch applies:
 *  `kept`: the fonts it has (a variable edit, which can change what a bound font is); `family`, `weight`: that part of its
 *  font, for a patch that leaves it out. */
export interface FontsLater { kept: boolean; family: boolean; weight: boolean }
/** FontsLater of a text for the op at `index` (undefined: nothing waits). */
export type FontsLaterOf = (t: TextNode) => FontsLater | undefined;
export function fontsLaterAt(ops: readonly WriteOp[], index: number): FontsLaterOf {
  const before = ops.slice(0, index), kept = before.some((o) => o.op === "setVariable" || o.op === "createVariables");
  return (t) => {
    const sets = before.map((o) => fontSetBy(o, t));
    const family = sets.some((x) => x.family), weight = sets.some((x) => x.weight);
    return kept || family || weight ? { kept, family, weight } : undefined;
  };
}
/** Whether a font with these parts given (none: the text's own) waits for the rest of it. */
const waits = (f: { family?: string; weight?: string } | undefined, later: FontsLater | undefined): boolean =>
  !!later && ((later.family && (!f || f.family === undefined)) || (later.weight && (!f || f.weight === undefined)));
/** An id as a path of ids: a layer inside an instance is "I<instance>;<its id in the main component>". */
const idPath = (id: string): string => ";" + id.replace(/^I/, "") + ";";
/** Which parts of the font of `t` the op can change: set on it, on the instance it is in or on its text in the main
 *  component, or where that is not known (a rule, a component made or updated, a variable or a mode its font follows).
 *  An edit of a text style is none: a text in a style takes no font of its own (unfit), so nothing waits for it. */
function fontSetBy(o: WriteOp, t: TextNode): { family: boolean; weight: boolean } {
  const all = (v: boolean): { family: boolean; weight: boolean } => ({ family: v, weight: v });
  const inside = t.id.charAt(0) === "I";
  if (o.op === "patch" || o.op === "patchWhere" || o.op === "setText") {
    if (o.op !== "patchWhere" && (!o.nodeId || idPath(t.id).indexOf(idPath(o.nodeId)) < 0)) return all(false);
    const s: PatchSet = o.op === "setText" ? { text: "" } : isPatchSet(o.set) ? o.set : {};
    // New words take the first character's font: another one only where the text has several.
    if (s.runs || (s.styles && s.styles.text !== undefined) || (s.props && inside) || (s.text !== undefined && t.fontName === figma.mixed)) return all(true);
    return { family: !!s.font && s.font.family !== undefined, weight: !!s.font && s.font.weight !== undefined };
  }
  if (o.op === "setVariable" || o.op === "createVariables" || o.op === "setVariableMode" || o.op === "clearVariableMode" || o.op === "move") return all(fontBound(t));
  if (o.op === "replaceWithInstance") return all(inside);
  // A new tree changes no text there is; one sent again, the ones it built (and, a component, those in its instances).
  if (o.op === "createTree") {
    const comp = componentRootOf(o.tree), key = comp ? componentKey(comp.name) : o.tree ? o.tree.key : undefined;
    return all(typeof key === "string" && (inside || builtUnder(t, key)));
  }
  return all(false);
}
/** Whether some part of the text has a font bound to a variable. */
const fontBound = (t: TextNode): boolean => readText(t).runs.some((r) => { const b = asSegment(r).boundVariables; return !!b && !!(b.fontFamily || b.fontStyle || b.fontWeight); });
/** Whether `n`, or a layer it is in, carries the stamp of `key` (keyed-store.ts). */
function builtUnder(n: BaseNode, key: string): boolean {
  for (let a: BaseNode | null = n; a && a.type !== "PAGE"; a = a.parent) if (a.getPluginData(KEY_DATA) === key) return true;
  return false;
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

/** The axes a font's style name can decide besides the weight's, and the words that say it does. */
const STYLE_AXES: ReadonlyArray<readonly [axes: readonly string[], says: RegExp]> = [[["slnt", "ital"], /ital|obliq|slant/i], [["wdth"], /cond|compress|narrow|expand|extend|wide/i]];
/** Whether the style decides the axis `k` of a text that goes from the style `from` to `to`: Figma gives an axis left out the
 *  new style's value, and a read lists every axis, so one of these kept would undo the style. */
const styleDecides = (k: string, from: string, to: string): boolean => k === "wght" || STYLE_AXES.some(([axes, says]) => axes.indexOf(k) >= 0 && (says.test(from) || says.test(to)));
/** The font each part of a text is in once a patch's `font` is set: a family or weight it leaves out stays the part's own,
 *  and so do its variable-font axes while the family does, but for those a given weight (a style name) decides.
 *  Empty when it changes neither; one entry when the whole text is in one. */
function fontParts(t: TextNode, font: PatchFont | undefined): Array<{ start: number; end: number; name: FontName }> {
  if (!font || (font.family === undefined && font.weight === undefined && font.variationSettings === undefined)) return [];
  const given = { ...(font.family !== undefined ? { family: font.family } : {}), ...(font.weight !== undefined ? { weight: font.weight } : {}), ...(font.variationSettings ? { variationSettings: font.variationSettings } : {}) };
  const of = (f: FontName): FontName => {
    const vs = f.variationSettings || {}, own: Record<string, number> = {};
    if (!given.variationSettings && (font.family === undefined || font.family === f.family)) for (const k of Object.keys(vs)) { const v = vs[k]; if (v !== undefined && !(font.weight !== undefined && styleDecides(k, f.style, font.weight))) own[k] = v; }
    return runFontName(given.variationSettings ? given : { ...given, variationSettings: own }, { family: f.family, weight: f.style });
  };
  const len = t.characters.length;
  if (t.fontName !== figma.mixed) return [{ start: 0, end: len, name: of(t.fontName) }];
  const parts = t.getStyledTextSegments(["fontName"]).map((s) => ({ start: s.start, end: s.end, name: of(s.fontName) }));
  const first = parts[0];
  return first && parts.every((p) => same(p.name, first.name)) ? [{ start: 0, end: len, name: first.name }] : parts;
}
/** Why a patch's `font` cannot be set on `t` (a font the file lacks, an axis its family lacks); empty when it can, or when
 *  that is known only as the patch applies (`later`). */
export async function fontProblems(t: TextNode, font: PatchFont | undefined, loadFont: (f: FontName) => Promise<string | null>, later: FontsLater | undefined): Promise<string[]> {
  const out: string[] = [];
  if (waits(font, later)) return out;
  const say = (m: string): void => { if (out.indexOf(m) < 0) out.push(m); };
  for (const { name } of fontParts(t, font)) {
    const f = { family: name.family, style: name.style };
    if (await loadFont(f)) { say("set.font: " + (await fontMissing(f, loadFont))); continue; }
    const axis = axisProblem(font && font.variationSettings, f.family, "set");
    if (axis !== null) say(axis);
  }
  return out;
}
/** Load the fonts a patch's `font` needs on `t` as it is now, right before it applies, and check its axes against them: an
 *  op before it can have changed the text's own. `still` is called after each await. */
async function loadParts(t: TextNode, font: PatchFont | undefined, still: () => void): Promise<void> {
  for (const { name } of fontParts(t, font)) {
    const f = { family: name.family, style: name.style };
    if (!fontReady(f)) {
      const failed = !(await loadFontAgain(f));
      still();
      if (failed) throw new Error("set.font: " + (await fontMissing(f, t)));
    }
    const axis = axisProblem(font && font.variationSettings, f.family, "set");
    if (axis !== null) throw new Error(axis);
  }
}
/** Set a patch's `font` on the whole text; what it leaves out stays as it is, run by run. */
function setFont(t: TextNode, font: PatchFont): void {
  const parts = fontParts(t, font), first = parts[0];
  if (first && parts.length === 1) t.fontName = first.name;
  else for (const p of parts) t.setRangeFontName(p.start, p.end, p.name);
  if (font.size !== undefined) t.fontSize = font.size;
  if (font.lineHeight) t.lineHeight = LINE_HEIGHT(font.lineHeight);
  if (font.letterSpacing) t.letterSpacing = LETTER_SPACING(font.letterSpacing);
  if (font.case) t.textCase = font.case === "original" ? "ORIGINAL" : TEXT_CASE(font.case);
  if (font.decoration) t.textDecoration = DECORATION(font.decoration);
  if (font.align) t.textAlignHorizontal = ALIGN_TEXT[font.align];
  if (font.valign) t.textAlignVertical = font.valign === "center" ? "CENTER" : font.valign === "bottom" ? "BOTTOM" : "TOP";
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
    // A font left to the op (fontsLaterAt) that is missing then fails it, and the batch is put back.
    const target = await resolvePatchNode(nd, set, later, loadFont, bad, fontsLaterAt(ops, index));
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
export async function resolvePatchNode(nd: BaseNode, set: PatchSet, later: boolean, loadFont: (f: FontName) => Promise<string | null>, bad: (message: string) => void, fontsLaterOf?: FontsLaterOf, librarySwaps = false): Promise<PatchTarget | null> {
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
  // A text change keeps the text as it was, run by run, to put back: its fonts must load either way (after a variable
  // edit: checked when it applies, by keepText).
  const fontsLater = node.type === "TEXT" && fontsLaterOf ? fontsLaterOf(node) : undefined;
  if (node.type === "TEXT" && !(fontsLater && fontsLater.kept)) {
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
  // style (the patch's, or the one the text has) load their weight when they apply (text-runs.ts), and so does one that
  // leaves out what an earlier op can change (`fontsLater`).
  if (node.type === "TEXT" && set.runs && !(set.styles && set.styles.text !== undefined)) {
    const len = node.characters.length;
    const sid = len ? node.getRangeTextStyleId(0, 1) : node.textStyleId;
    const f0 = len ? node.getRangeFontName(0, 1) : node.fontName;
    if (!(typeof sid === "string" && sid) && f0 !== figma.mixed) {
      const base = { family: f0.family, weight: f0.style };
      for (const f of runSummary(set.runs.filter((r) => !waits(r.font, fontsLater)), base, false).fonts) {
        const err = await loadFont({ family: f.family, style: f.weight });
        if (err) bad("set.runs: the " + err);
      }
      // A run's variable-font axes, against the family it ends up in (as a tree spec's are, tree.ts variationProblems).
      set.runs.forEach((r, i) => {
        if (r.textStyle !== undefined || !r.font || waits(r.font, fontsLater)) return;
        const axis = axisProblem(r.font.variationSettings, runFontName(r.font, base).family, "set.runs[" + i + "]");
        if (axis !== null) bad(axis);
      });
      if (gone()) return null;
    }
  }
  if (node.type === "TEXT" && set.font) {
    for (const m of await fontProblems(node, set.font, loadFont, fontsLater)) bad(m);
    if (gone()) return null;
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
  return { node, name, set, unbound: checkPatch(set).summary.unbound, props, refs: { instances: new Map(), variables: new Map(), textStyles: new Map(), paintStyles: new Map(), effectStyles: new Map(), components: new Map() }, bound, ...(swapsLater ? { swapsLater } : {}), ...(fontsLater ? { fontsLater } : {}) };
}

// ---------------------------------------------------------------- keeping and putting back

/** Set `k` back to `v` when it differs (an unchanged field is not touched: setting some fields is only valid in some
 *  states, and a field the batch did not change needs no setting). */
function putBack(n: object, k: string, v: unknown): void {
  if (!same(getF(n, k), v)) setF(n, k, v);
}
const LAYOUT_PROPS = ["layoutMode", "layoutWrap", "itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "primaryAxisAlignItems",
  "counterAxisAlignItems", "counterAxisSpacing", "counterAxisAlignContent", "itemReverseZIndex", "strokesIncludedInLayout"] as const;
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
/** How a change is put back: `restore` asks `allowed` after every await (RestoreStopped once "Allow edits" is off), leaves
 *  what the designer changed since as they made it and returns it in words (kept.ts). `settle` is called once the change
 *  has set everything: what is there then is its own. A change that awaits between what it sets calls it before each await
 *  too, and after one with the fields that await itself set (`moved`: "fills", "strokes", "effects", "font"), so one that
 *  fails there still tells its own from what the designer did meanwhile. */
export interface Restore { settle(moved?: readonly string[]): void; restore(allowed: () => boolean, pass?: RestorePass): Promise<string[]>;
  /** What the last restore could not put back, as Figma gives a plugin no way to set it: in words. */
  lost?(): string[] }
/** A Change's `restore` from one: the parts it kept as a note about `n`, and what cannot be put back. */
export const restoring = (n: SceneNode, kept: Restore) => async (allowed: () => boolean, _ours: unknown, pass?: RestorePass): Promise<readonly Note[]> => {
  const parts = await kept.restore(allowed, pass);
  const who = "'" + n.name + "' (" + n.id + ")", lost = kept.lost ? kept.lost() : [];
  return [...(parts.length ? [keptSentence(who, parts)] : []), ...(lost.length ? [notQuite(who + " is not quite as it was: " + lost.join("; "))] : [])];
};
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

const fontId = (f: FontName): string => f.family + "|" + f.style;
/** A text's characters and runs, as text-merge.ts reads them: an empty text's own fields as one run of no length. */
export function readText(t: TextNode): TextNow {
  const chars = t.characters;
  if (chars.length) return { chars, runs: t.getStyledTextSegments([...SEGMENT_FIELDS]).map((r): Run => ({ ...r })) };
  const own: Record<string, unknown> = {};
  for (const [k, v] of keep(t, [...RANGE_PROPS.map(([f]) => f), "textStyleId", "fillStyleId"])) if (v !== figma.mixed) own[k] = v;
  const bound: Record<string, { id: string }> = {};
  for (const f of TEXT_BINDABLE) { const id = boundId(t, f); if (id !== null) bound[f] = { id }; }
  return { chars, runs: [{ ...own, boundVariables: bound, start: 0, end: 0 }] };
}
/** A run as the segment it was read from (its fields are getStyledTextSegments' own, SEGMENT_FIELDS). */
const asSegment = (r: Run): Segment => r as Run & Segment;

/** A text as it is now, run by run, and how to put it back: its characters; then each run's text style, every writable
 *  range property on top of it (RANGE_PROPS: font, size, spacing, case, decoration and its details, paragraph and list
 *  settings, link, paints), its paint style; then, last, the variables its runs were bound to (a raw value set above
 *  unbinds one). An empty text has no runs: the same properties are kept on the node. Every font it needs to be put back
 *  (fontsToKeep) is loaded here, before the caller changes anything; one that does not load is an error (one loaded just
 *  now is not waited for again: fonts.ts). `still` is called after each of those awaits, before the text is read again:
 *  it throws when the text is gone by then (holding). */
export async function keepText(t: TextNode, still: () => void = () => {}): Promise<Restore> {
  const fonts = await fontsToKeep(t);
  still();
  for (const f of fonts) {
    if (fontReady(f)) continue;
    const failed = !(await loadFontAgain(f));
    still();
    if (failed) throw new Error("'" + t.name + "' uses the font '" + f.family + " " + f.style + "', which is not available, so a change to it could not be put back");
  }
  const loaded = new Set(fonts.map(fontId));
  const read = (): TextNow => readText(t);
  let was = read(), typed = false;
  const nodeParts = watch(t);
  for (const k of NODE_TEXT_PROPS) if (k in t && getF(t, k) !== figma.mixed) addField(nodeParts, t, k, "font");
  // An empty text: its own properties (the ones it has), its style, paint style and bindings.
  const whole = was.chars.length ? null : {
    props: keep(t, RANGE_PROPS.map(([f]) => f)).filter(([, v]) => v !== figma.mixed && v !== null),
    textStyleId: t.textStyleId, fillStyleId: t.fillStyleId,
    bound: TEXT_BINDABLE.map((f): [VariableBindableTextField, string | null] => [f, boundId(t, f)]),
  };
  const boundIds = (x: TextNow): string[] => {
    const ids: string[] = [];
    for (const r of x.runs) for (const f of TEXT_BINDABLE) { const a = asSegment(r).boundVariables; const v = a && a[f]; if (v) ids.push(v.id); }
    return ids;
  };
  const ids = boundIds(was);
  if (whole) for (const [, id] of whole.bound) if (id) ids.push(id);
  // The words can follow a string variable: setting them unbinds it.
  const wordsBy = boundId(t, "characters");
  if (wordsBy !== null) ids.push(wordsBy);
  const vars = await variablesById(ids);
  const features = featuresOf(t);
  let lost: string[] = [];
  let after: TextNow | null = null;
  const theirs = new Set<string>();
  const settle = (moved?: readonly string[]): void => {
    const now = read();
    nodeParts.settle(moved && moved.indexOf("font") < 0 ? [] : undefined);
    if (!after) { after = now; return; }
    // What an await of the change's own set is its own; the rest that differs by then is the designer's from here on.
    if (moved) {
      for (const k of ["font", "fills"] as const) if (moved.indexOf(k) >= 0) after = withPart(after, now, k);
      // Words typed before the change sets its own are what it replaces.
      if (after.chars === was.chars && now.chars !== was.chars) { typed = true; was = withPart(withPart(now, was, "font"), was, "fills"); after = withPart(withPart(now, after, "font"), after, "fills"); }
      for (const k of mergeText(after, after, now, new Set()).kept) theirs.add(k);
      return;
    }
    after = theirs.size ? withoutTheirs(after, now, theirs) : now;
  };
  const restore = async (allowed: () => boolean, pass: RestorePass = newRestorePass()): Promise<string[]> => {
    // After each await: "Allow edits" still on, and the text not removed meanwhile (its fields would throw; what was
    // set on it went with it, which the batch's put-back says: node-lookup.ts stillToRestore).
    const stop = checker(allowed);
    const check = (): void => { stop(); stillToRestore(t); };
    // What the designer did to it since can need a font (or a variable) of its own: the characters around it are set
    // again. One that does not load leaves the text as they made it (the put-back says it could not be undone).
    let now = read();
    if (after && !same(now, after)) {
      for (const f of await fontsToKeep(t)) {
        if (loaded.has(fontId(f))) continue;
        const failed = await figma.loadFontAsync(f).then(() => false, () => true);
        check();
        if (failed) throw new Error("it was changed since, and uses the font '" + f.family + " " + f.style + "', which is not available");
        loaded.add(fontId(f));
      }
      for (const [id, v] of await variablesById(boundIds(now).filter((x) => !vars.has(x)))) vars.set(id, v);
      check();
      now = read();
    }
    const silent = pass.kept.get(t) || new Set<string>();
    pass.kept.set(t, silent);
    const mine = new Set<string>();
    for (const k of TEXT_KEYS) for (const key of [k, unsaid(k)]) if (silent.has("text:" + key)) mine.add(key);
    // Edited between this change and the newer one that put it back: what that one left is the designer's too.
    const newer = pass.texts.get(t), between = newer && after ? mergeText(after, after, newer.was, new Set()).kept.size > 0 : false;
    const m: Merged = mergeText(was, after || now, now, mine, newer && !between ? newer.v : undefined);
    nodeParts.decide(pass);
    if (typed && !m.kept.has("characters") && !mine.has("characters")) m.said.unshift("text " + quoted(was.chars));
    for (const k of m.kept) { silent.add("text:" + k); silent.delete("text:" + unsaid(k)); }
    for (const k of m.back) if (!m.kept.has(k)) { silent.add("text:" + k); silent.add("text:" + unsaid(k)); }
    await putBackText(m, allowed, check);
    if (wordsBy !== null && !m.kept.has("characters") && boundId(t, "characters") !== wordsBy) { const v = vars.get(wordsBy); if (v) t.setBoundVariable("characters", v); }
    lost = m.whole ? notBack(t, was, features) : [];
    pass.texts.set(t, { v: read(), was });
    return m.said.concat(nodeParts.finish(pass).filter((x) => m.said.indexOf(x) < 0));
  };
  const putBackText = async (m: Merged, _allowed: () => boolean, check: () => void): Promise<void> => {
    const chars = m.chars;
    const runs: Segment[] = m.runs.map(asSegment);
    // A style they chose sets these too: kept with it.
    const nodeProps = NODE_TEXT_PROPS.filter((k) => nodeParts.has(k) && !m.kept.has("font")).map((k): [string, unknown] => [k, fieldTo(nodeParts, k)]);
    if (t.characters !== chars) t.characters = chars;
    if (whole && !chars.length) {
      // Its style (kept when it already matches), then the properties on top, then the bindings — but for a formatting
      // the designer gave it since.
      const style = typeof whole.textStyleId === "string" && !m.keeps("textStyleId") ? whole.textStyleId : null;
      if (style !== null && t.textStyleId !== style) { await t.setTextStyleIdAsync(style); check(); }
      for (const [k, v] of whole.props) if (!m.keeps(k)) putBack(t, k, v);
      if (typeof whole.fillStyleId === "string" && !m.keeps("fillStyleId") && t.fillStyleId !== whole.fillStyleId) { await t.setFillStyleIdAsync(whole.fillStyleId); check(); }
      for (const [f, id] of whole.bound) {
        if (boundId(t, f) === id || m.keeps(f)) continue;
        const v = id ? vars.get(id) : null;
        if (v !== undefined) t.setBoundVariable(f, v);
      }
      for (const [k, v] of nodeProps) putBack(t, k, v);
      return;
    }
    if (m.whole && same(readText(t).runs, m.runs)) { for (const [k, v] of nodeProps) putBack(t, k, v); return; }
    // Runs that share one fill (a text split only by its fonts, or one run): put back through the text's own fills, which
    // keep a bound paint's own opacity; every range setter drops it (seen live, #177). The ranges then match, so the loop
    // below leaves them. Runs of different bound translucent fills cannot be put back as they were (the same range limit;
    // a write warns before making one).
    const first = runs[0];
    const fills0: unknown = first ? getF(first, "fills") : undefined;
    if (isList<Paint>(fills0 as ReadonlyArray<Paint> | undefined) && runs.every((r) => same(getF(r, "fills"), fills0))) {
      const now: unknown = shownFills(t); // its own can still be these while its parts were given others (text-paint.ts)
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
  return { settle, restore, lost: () => lost };
}

/** A text's OpenType features, run by run: a plugin reads them, and has no way to set them. */
function featuresOf(t: TextNode): string | null {
  if (!t.characters.length || !("openTypeFeatures" in t)) return null;
  try {
    const on = (f: unknown): string => canonical(f && typeof f === "object" ? Object.keys(f).filter((k) => getF(f, k) !== undefined).map((k) => [k, getF(f, k)]).sort() : []);
    return JSON.stringify(t.getStyledTextSegments(["openTypeFeatures"]).map((r) => [r.start, r.end, on(r.openTypeFeatures)]));
  } catch { return null; }
}
/** What of a text put back whole cannot be as it was: features set on a part of it, which new words drop, and the opacity
 *  of a part's colour that comes from a variable, which Figma resets when a part is given one (seen live, #177). */
function notBack(t: TextNode, was: TextNow, features: string | null): string[] {
  const out: string[] = [];
  if (features !== null && featuresOf(t) !== features) out.push("Figma gives plugins no way to set the OpenType features parts of it had");
  if (!was.chars.length) return out;
  const faded = (runs: readonly Run[]): string => canonical(runs.map((r) => (isList(r.fills as ReadonlyArray<Paint>) ? [r.start, (r.fills as ReadonlyArray<Paint>).map((p) => (p.type === "SOLID" && p.boundVariables && p.boundVariables.color ? Math.round((p.opacity === undefined ? 1 : p.opacity) * 1000) : null))] : null)));
  if (faded(was.runs) !== faded(readText(t).runs)) out.push("Figma resets the opacity of a variable's colour on a part of a text, so its parts' colours are solid now");
  return out;
}

/** What puts a node's paint or effect style link (fill, stroke, effect) back after its paints or effects: the style it
 *  had, or none ("", which detaches one the patch attached over values equal to it, where putting the values back would
 *  not). `want` is read once the put-back has decided what is the designer's. */
async function putStyleLink(n: SceneNode, field: "fillStyleId" | "strokeStyleId" | "effectStyleId", want: unknown, check: () => void): Promise<void> {
  if (typeof want !== "string" || getF(n, field) === want) return;
  if (field === "fillStyleId" && "setFillStyleIdAsync" in n) await n.setFillStyleIdAsync(want);
  else if (field === "strokeStyleId" && "setStrokeStyleIdAsync" in n) await n.setStrokeStyleIdAsync(want);
  else if (field === "effectStyleId" && "setEffectStyleIdAsync" in n) await n.setEffectStyleIdAsync(want);
  check();
}

/** What a kept part is called in the put-back's sentence, by field. */
const LABELS: Readonly<Record<string, string>> = {
  itemSpacing: "gap", counterAxisSpacing: "gap", paddingTop: "padding", paddingRight: "padding", paddingBottom: "padding", paddingLeft: "padding",
  strokeWeight: "stroke weight", strokeTopWeight: "stroke weight", strokeRightWeight: "stroke weight", strokeBottomWeight: "stroke weight", strokeLeftWeight: "stroke weight", strokeAlign: "stroke alignment",
  cornerRadius: "corner radius", topLeftRadius: "corner radius", topRightRadius: "corner radius", bottomRightRadius: "corner radius", bottomLeftRadius: "corner radius",
  opacity: "opacity", visible: "visibility", name: "name", clipsContent: "clipping", minWidth: "size limits", maxWidth: "size limits", minHeight: "size limits", maxHeight: "size limits",
  textAutoResize: "resizing", textAlignHorizontal: "alignment", textAlignVertical: "alignment",
};
const labelOf = (k: string): string => LABELS[k] || "auto-layout";
/** Set `k` back to what `w` says: the old value, or the designer's own when it is kept (set only if putting another
 *  part back moved it; where the file now refuses it, it is said as not quite kept, never an error). A mixed value names
 *  no one value to set: the parts it is mixed from go back on their own. */
function putField(w: Watch, n: object, k: string): void {
  const v = fieldTo(w, k);
  if (v === figma.mixed) return;
  if (!w.kept(k)) { putBack(n, k, v); return; }
  try { putBack(n, k, v); } catch { /* said by finish() */ }
}
/** An axis's sizing mode back, where the node (in this parent) can have it. */
function putSizing(w: Watch, n: SceneNode, fits: (mode: string) => boolean): void {
  for (const k of ["width", "height"] as const) {
    const v = sizingTo(w, k);
    if (typeof v !== "string" || !fits(v)) continue;
    if (!w.kept(k)) { putBack(n, sizingField(k), v); continue; }
    try { putBack(n, sizingField(k), v); } catch { /* said by finish() */ }
  }
}

/** Everything the patch can change on the node, as it is now, and the restore that puts it back in a fixed order — each
 *  part only while it still is what the patch left (kept.ts). `still` is checked after its awaits (keepText). */
async function snapshot(t: PatchTarget, still: () => void): Promise<Restore> {
  const n = t.node;
  const set = t.set;
  const tok = set.tokens || {};
  const w = watch(n);
  const steps: Array<(check: () => void, pass: RestorePass) => void | Promise<void>> = [];
  // A field whose binding is the designer's is theirs with it, and the reverse: decided together.
  const ties: Array<readonly [string, string]> = [];
  // 0. a field the patch binds that was unbound: unbind it first, so the raw value below is the one it had
  const bindable = NUMBER_TOKEN_FIELDS.filter((k) => k in n);
  for (const k of bindable) {
    w.add({ key: "bind:" + k, read: () => boundId(n, k) });
    ties.push([k, "bind:" + k]);
  }
  steps.push(() => {
    for (const k of bindable) if (w.to("bind:" + k) === null && boundId(n, k) !== null) bindField(n, k, null);
  });
  // 1. the instance's property values (a variant switch can change its layout and size, which come after)
  if (t.props && n.type === "INSTANCE") {
    // A TEXT or BOOLEAN property can be bound to a variable: its alias is put back, not only the value it shows.
    type Shown = { value: string | boolean; alias: VariableAlias | null } | null;
    const shown = (k: string): Shown => { const p = n.componentProperties[k]; return p ? { value: p.value, alias: p.boundVariables && p.boundVariables.value ? p.boundVariables.value : null } : null; };
    const view = (v: unknown): unknown => { const x = v as Shown; return x && [x.alias ? null : x.value, x.alias ? x.alias.id : null]; };
    const keys = Object.keys(t.props).filter((k) => shown(k) !== null);
    for (const k of keys) w.add({ key: "prop:" + k, label: "property '" + k.replace(/#[^#]*$/, "") + "'", read: () => shown(k), view });
    steps.push(() => {
      const old: Record<string, string | boolean | VariableAlias> = {};
      let differs = false;
      for (const k of keys) {
        const to = w.to("prop:" + k) as Shown;
        if (!to || w.kept("prop:" + k)) continue;
        if (!same(view(shown(k)), view(to))) differs = true;
        // An own property, whatever the name (a property may be named "__proto__").
        Object.defineProperty(old, k, { value: to.alias || to.value, enumerable: true, writable: true, configurable: true });
      }
      if (differs) n.setProperties(old);
    });
  }
  // 2. auto-layout, and 3. the children's places when it is turned on or off (Figma moves them)
  const LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;
  const limitsTouched = LIMITS.some((k) => tok[k] !== undefined);
  const sizeTouched = set.box !== undefined || set.widthMode !== undefined || set.heightMode !== undefined || set.layout !== undefined || set.props !== undefined ||
    set.autoResize !== undefined || set.text !== undefined || set.font !== undefined || set.runs !== undefined || set.styles !== undefined || tok.width !== undefined || tok.height !== undefined || limitsTouched;
  const kids: Watch[] = [];
  const lost: string[] = [];
  let sizeStep: (() => void) | null = null;
  if (set.layout) {
    const props = LAYOUT_PROPS.filter((k) => k in n);
    for (const k of props) addField(w, n, k, labelOf(k));
    // The designer turned the auto-layout the patch added to another direction (or off and on again): it is theirs now,
    // its gap and alignment with it.
    if (props.length && fieldTo(w, "layoutMode") === "NONE") for (const k of props) ties.push(["layoutMode", k]);
    // Auto-layout the patch adds changes how the frame's sides are decided too, and Figma keeps that when it goes. No one
    // sees the two on a frame without auto-layout, so they are never the designer's.
    const added = props.length > 0 && fieldTo(w, "layoutMode") === "NONE";
    const modes = added ? (["primaryAxisSizingMode", "counterAxisSizingMode"] as const).filter((k) => k in n) : [];
    for (const k of modes) w.add({ key: k, read: (): Field => ({ v: getF(n, k), bound: null }), view: () => null });
    const grid = keepGrid(n);
    steps.push(async (check) => {
      // Some of it Figma takes only while there is an auto-layout (strokesIncludedInLayout, itemReverseZIndex), so all of
      // it goes back once before the auto-layout does; what it does not take then, below.
      if (added && !w.kept("layoutMode") && isFlex(n)) for (const k of [...modes, ...props.filter((p) => p !== "layoutMode").reverse()]) { try { putField(w, n, k); } catch { /* below */ } }
      // As a grid again first: its other fields are read and set only then.
      for (const k of props) putField(w, n, k);
      for (const k of modes) { try { putField(w, n, k); } catch { /* said if it is not back in the end (around.ts) */ } }
      if (grid && !w.kept("layoutMode")) lost.push(...await grid(check));
    });
    if ("children" in n) {
      const FLOW = ["layoutPositioning", "layoutGrow", "layoutAlign"] as const;
      const all = n.children.map((k) => {
        const kid = watch(k);
        for (const f of FLOW) if (f in k) addField(kid, k, f, "place in the auto-layout");
        for (const f of LIMITS) if (f in k) addField(kid, k, f, labelOf(f));
        // A group is as large as its layers (around.ts puts those back): resized, it would scale them.
        if (!isGroup(k)) addSize(kid, k);
        addPlace(kid, k);
        kids.push(kid);
        return { k, kid };
      });
      steps.push(() => {
        const flex = isFlex(t.node);
        for (const { k, kid } of all) {
          // Deleted, or moved out of this frame since: it is where the designer has it.
          if (k.removed || k.parent !== t.node) continue;
          if (flex) for (const f of FLOW) if (kid.has(f)) putField(kid, k, f);
          for (const f of LIMITS) if (kid.has(f)) putField(kid, k, f);
          if (kid.has("width")) {
            resizeTo(k, sizeTo(kid, k));
            if (flex) putSizing(kid, k, () => true);
          }
          putBack(k, "x", coordTo(kid, "x"));
          putBack(k, "y", coordTo(kid, "y"));
        }
      });
    }
  }
  // 4. the size and how it is decided
  if (sizeTouched && "resize" in n) {
    addSize(w, n);
    const auto = "textAutoResize" in n;
    if (auto) { addField(w, n, "textAutoResize", labelOf("textAutoResize")); ties.push(["width", "textAutoResize"], ["height", "textAutoResize"]); }
    // Cutting a text off sets how it is cut too, and putting its resizing back alone would leave that.
    const cut = auto ? ["textTruncation", "maxLines"].filter((k) => k in n) : [];
    for (const k of cut) { addField(w, n, k, labelOf("textAutoResize")); ties.push(["textAutoResize", k]); }
    const ratio = ratioOf(n);
    // A size limit bound to a variable can grow or shrink the node: the limits go back first, so they cannot hold the
    // size below away from what it was.
    const limits = limitsTouched || set.layout ? LIMITS.filter((k) => k in n) : [];
    for (const k of limits) addField(w, n, k, labelOf(k));
    sizeStep = () => {
      for (const k of limits) putField(w, n, k);
      // How a text's box follows its words first: under the batch's own mode the size would follow them again. The resize
      // keeps the mode it finds (kept.ts resizeTo), and it is set once more below, as an axis's sizing can change it.
      if (auto) putField(w, n, "textAutoResize");
      resizeTo(n, sizeTo(w, n));
      const inFlex = isFlex(t.node.parent);
      putSizing(w, n, (v) => {
        if (v === "FILL" && !inFlex) return false; // valid only in an auto-layout parent: the size above stands
        if (v === "HUG" && t.node.type !== "TEXT" && !isFlex(t.node)) return false;
        return !(v === "FIXED" && !inFlex && !isFlex(t.node));
      });
      if (auto) putField(w, n, "textAutoResize");
      for (const k of cut) putField(w, n, k);
      // An instance's follow its component's, or did: what became of them is said once all is back (around.ts unlocked).
      if (!w.kept("width") && !w.kept("height")) { const off = ratioBack(n, ratio); if (off !== null && n.type !== "INSTANCE") lost.push(off); }
    };
    // A text's box follows its words, so it is set once they are back (step 6).
    if (n.type !== "TEXT") steps.push(sizeStep);
  }
  // 5. paints (then the paint style they came from), strokes, corners and the plain fields; the raw values of the
  // number fields it binds
  const plain: string[] = [];
  const add = (keys: readonly string[]): void => { for (const k of keys) if (k in n && plain.indexOf(k) < 0) { addField(w, n, k, labelOf(k)); plain.push(k); } };
  // A text's paints and paint-style links can differ from run to run even when the paints look the same: every change
  // to them is kept run by run.
  // (An effect style alone is the node's, not its characters': no run-by-run keeping for it.)
  const textStyles = set.styles !== undefined && (set.styles.text !== undefined || set.styles.fill !== undefined || set.styles.stroke !== undefined);
  const textRuns = n.type === "TEXT" && (set.text !== undefined || set.font !== undefined || set.runs !== undefined || textStyles || set.fills !== undefined || tok.fills !== undefined);
  const paintStyle = (k: "fill" | "stroke"): boolean => set.styles !== undefined && set.styles[k] !== undefined;
  const styled: Array<["fills" | "strokes" | "effects", "fillStyleId" | "strokeStyleId" | "effectStyleId"]> = [];
  const putStyled = (k: "fills" | "strokes" | "effects"): void => { const v = styledTo(w, k).v; if (v !== figma.mixed) putBack(n, k, v); };
  if ((set.fills !== undefined || tok.fills !== undefined || paintStyle("fill")) && !textRuns && "fills" in n) {
    addStyled(w, n, "fills", "fillStyleId", "fill");
    styled.push(["fills", "fillStyleId"]);
  }
  if (set.strokes !== undefined || tok.strokes !== undefined || paintStyle("stroke") || tok.strokeWeight !== undefined || tok.strokeTopWeight !== undefined || tok.strokeRightWeight !== undefined ||
    tok.strokeBottomWeight !== undefined || tok.strokeLeftWeight !== undefined) {
    if ("strokes" in n) { addStyled(w, n, "strokes", "strokeStyleId", "stroke"); styled.push(["strokes", "strokeStyleId"]); }
    add(STROKE_PROPS);
  }
  // Effects (each with the variables bound to it), then the effect style they came from: both after the clip, the paints
  // and their styles are back (a shadow's spread is drawn only on a frame that clips and has a visible fill).
  const effects = (set.effects !== undefined || (set.styles !== undefined && set.styles.effect !== undefined)) && "effects" in n;
  if (effects) addStyled(w, n, "effects", "effectStyleId", "effects");
  // A shape with one radius (a polygon, a star) has `cornerRadius` alone; a frame or rectangle has the four corners too
  // (`cornerRadius` is mixed when they differ).
  if (set.radius !== undefined || CORNER_PROPS.some((k) => tok[k] !== undefined)) add(["cornerRadius", ...CORNER_PROPS]);
  if (set.opacity !== undefined || tok.opacity !== undefined) add(["opacity"]);
  if (set.font !== undefined) add(["textAlignHorizontal", "textAlignVertical"]);
  if (set.hidden !== undefined) add(["visible"]);
  if (set.name !== undefined) add(["name"]);
  // Naming a text by hand stops its name following its words.
  const follows = set.name !== undefined && n.type === "TEXT" && n.autoRename === true;
  // A visibility a variable decides is unbound by a raw one.
  const seenBy = set.hidden !== undefined ? boundId(n, "visible") : null;
  const geometry: readonly string[] = ["width", "height", ...LIMITS];
  for (const k of Object.keys(tok) as NumberTokenField[]) if (geometry.indexOf(k) < 0 && NUMBER_TOKEN_FIELDS.indexOf(k) >= 0) add([k]);
  // A keyed update's clip first, as its own step (set before this patch, so its Change is put back after this one): a
  // clip that cannot be put back is reported, and the fields below are still put back.
  const clipWas = t.clipWas;
  if (clipWas !== undefined && "clipsContent" in n) {
    const set0 = n.clipsContent; // what the update set just before this patch
    steps.push(() => { if (n.clipsContent === set0) putBack(n, "clipsContent", clipWas); });
  }
  steps.push(() => { for (const [k] of styled) putStyled(k); for (const k of plain) putField(w, n, k); });
  for (const [k, link] of styled) steps.push((check) => putStyleLink(n, link, styledTo(w, k).style, check));
  // 6. the text, run by run (its paints and paint-style links included)
  const text = textRuns && n.type === "TEXT" ? await keepText(n, still) : null;
  const said: string[] = [];
  if (text) steps.push(async (check, pass) => { said.push(...await text.restore(() => { check(); return true; }, pass)); });
  else if (n.type === "TEXT") w.add({ key: "words", label: "text", read: () => n.characters, show: quoted });
  if (sizeStep && n.type === "TEXT") steps.push(sizeStep);
  // 7. the effects, then the effect style: after the clip, the paints and their styles (a text's run by run) are back
  if (effects) {
    steps.push(() => putStyled("effects"));
    steps.push((check) => putStyleLink(n, "effectStyleId", styledTo(w, "effects").style, check));
  }
  // 8. the variables that were bound, bound again where a raw value above (or the patch) unbound them
  steps.push(async (check) => {
    for (const k of bindable) {
      const id = w.to("bind:" + k);
      if (typeof id !== "string" || boundId(n, k) === id) continue;
      let v: Variable | null = t.bound.get(id) || null;
      if (!v) { v = await figma.variables.getVariableByIdAsync(id); check(); }
      if (v) bindField(n, k, v);
    }
    if (seenBy !== null && !w.kept("visible") && boundId(n, "visible") !== seenBy) {
      const v = await figma.variables.getVariableByIdAsync(seenBy);
      check();
      if (v) n.setBoundVariable("visible", v);
    }
    if (follows && n.type === "TEXT" && !w.kept("name") && !n.autoRename) n.autoRename = true;
  });
  return {
    settle(moved) {
      // A new font moves the size of a text that follows its words.
      w.settle(moved && moved.concat(moved.indexOf("font") >= 0 ? ["width", "height"] : []));
      if (!moved) for (const k of kids) if (inDocument(k.on as SceneNode)) k.settle();
      if (text) text.settle(moved);
    },
    async restore(allowed, pass = newRestorePass()) {
      // After each await (a paint style, a text style set back): "Allow edits" still on, and the node not removed meanwhile.
      // Removed, nothing is left to put back on it (its fields throw): the rest of the steps are not run, and the batch's
      // put-back says the change went with the node (node-lookup.ts stillToRestore).
      const stop = checker(allowed);
      const check = (): void => { stop(); stillToRestore(n); };
      const failed: string[] = [];
      lost.length = 0;
      check();
      // Decided before anything goes back: putting one part back moves others.
      w.decide(pass, ties);
      const here = kids.filter((k) => { const c = k.on as SceneNode; return !c.removed && c.parent === n; });
      for (const k of here) k.decide(pass);
      for (const step of steps) {
        check();
        try { await step(check, pass); } catch (e) {
          if (e instanceof RestoreStopped) throw e;
          failed.push(errMsg(e));
        }
      }
      check();
      const own = said.splice(0);
      const parts = own.concat(w.finish(pass).filter((x) => own.indexOf(x) < 0));
      // The children it kept are layers of their own: each is named with its parts.
      for (const k of here) {
        const c = k.on as SceneNode;
        if (c.removed) continue;
        const kept = k.finish(pass);
        if (kept.length) parts.push("child '" + c.name + "' (" + c.id + ") with its " + kept.join(" and "));
      }
      if (failed.length) throw new Error(failed.concat(lost, parts.length ? ["kept, changed since: " + parts.join(", ")] : []).join("; "));
      return parts;
    },
    lost: () => lost.concat(text && text.lost ? text.lost() : []),
  };
}

const GRID_PROPS = ["gridRowCount", "gridColumnCount", "gridRowGap", "gridColumnGap", "gridAutoTracks", "gridItemsPositioning"] as const;
const CELL_PROPS = ["gridRowSpan", "gridColumnSpan", "gridChildHorizontalAlign", "gridChildVerticalAlign"] as const;
/** A grid's rows, columns and cells, and how to put them back once it is a grid again (a patch to a row, a column or no
 *  auto-layout drops them); null on any other layer. The answer says what Figma refused. */
function keepGrid(n: SceneNode): ((check: () => void) => Promise<string[]>) | null {
  if (!("layoutMode" in n) || (n.layoutMode as string) !== "GRID") return null;
  const fields = keep(n, GRID_PROPS);
  const tracks = (["gridRowSizes", "gridColumnSizes"] as const).map((k) => [k, n[k].map((t) => ({ type: t.type, value: t.value }))] as const);
  const bound = (["gridRowGap", "gridColumnGap"] as const).map((k) => [k, boundId(n, k)] as const).filter((b): b is readonly ["gridRowGap" | "gridColumnGap", string] => b[1] !== null);
  const cells = n.children.map((c) => ({ c, row: getF(c, "gridRowAnchorIndex"), column: getF(c, "gridColumnAnchorIndex"), fields: keep(c, CELL_PROPS) }));
  return async (check) => {
    const failed: string[] = [];
    const attempt = (what: string, f: () => void): void => { try { f(); } catch (e) { if (failed.indexOf(what) < 0) failed.push(what); } };
    const get = (k: string): unknown => { const f = fields.filter(([x]) => x === k)[0]; return f && f[1]; };
    // By hand while the cells go back: Figma refuses a row count or a cell where it works them out itself.
    attempt("its rows and columns", () => { putBack(n, "gridAutoTracks", "NONE"); putBack(n, "gridItemsPositioning", "MANUAL"); });
    for (const k of ["gridRowCount", "gridColumnCount"] as const) attempt("its rows and columns", () => { if (Number(getF(n, k)) < Number(get(k))) setF(n, k, get(k)); });
    const here = cells.filter(({ c }) => !c.removed && c.parent === n && !("layoutPositioning" in c && c.layoutPositioning === "ABSOLUTE"));
    // One cell can be held by a layer whose own is taken in turn: tried until none more moves.
    const place = (c: SceneNode, row: unknown, column: unknown): boolean => {
      if (getF(c, "gridRowAnchorIndex") === row && getF(c, "gridColumnAnchorIndex") === column) return true;
      try { (c as FrameNode).setGridChildPosition(Number(row), Number(column)); return true; } catch { return false; }
    };
    let left = here.slice();
    for (let more = true; more && left.length;) { const rest = left.filter((x) => !place(x.c, x.row, x.column)); more = rest.length < left.length; left = rest; }
    if (left.length) failed.push("the cells of " + left.map(({ c }) => "'" + c.name + "'").join(", "));
    for (const { c, fields: own } of here) for (const [k, v] of own) attempt("the span and alignment of '" + c.name + "'", () => { putBack(c, k, v); });
    for (const k of ["gridRowCount", "gridColumnCount", "gridRowGap", "gridColumnGap"] as const) attempt("its rows and columns", () => { putBack(n, k, get(k)); });
    for (const [k, sizes] of tracks) attempt("the size of its rows and columns", () => {
      const now = n[k];
      sizes.forEach((t, i) => { const to = now[i]; if (!to) return; if (to.type !== t.type) to.type = t.type; if (t.value !== undefined && to.value !== t.value) to.value = t.value; });
    });
    for (const k of ["gridItemsPositioning", "gridAutoTracks"] as const) attempt("how its cells are filled", () => { putBack(n, k, get(k)); });
    for (const [k, id] of bound) {
      const v = await figma.variables.getVariableByIdAsync(id);
      check();
      if (v && boundId(n, k) !== id) attempt("the variables of its gaps", () => { n.setBoundVariable(k, v); });
    }
    return failed.length ? ["Figma did not take back " + failed.join(", ") + " of the grid it was"] : [];
  };
}

/** The proportions a layer is locked to, or null. */
function ratioOf(n: SceneNode): Vector | null { return "targetAspectRatio" in n ? n.targetAspectRatio : null; }
/** Figma moves a locked layer's proportions to whatever a resize leaves: locked again to its size, as a plugin can lock it
 *  to no other. */
function ratioBack(n: SceneNode, was: Vector | null): string | null {
  if (!("targetAspectRatio" in n)) return null;
  const now = n.targetAspectRatio;
  if (!was) { if (now) n.unlockAspectRatio(); return null; }
  if (!now) n.lockAspectRatio();
  return ratioLost(n.targetAspectRatio, was);
}
/** What is said of proportions that are `to` now and were `was`: null when they are the same. */
export function ratioLost(to: Vector | null, was: Vector): string | null {
  return to && Math.abs(to.x * was.y - to.y * was.x) <= 0.01 * Math.abs(to.y * was.y) ? null : "it is locked to the proportions of its size, not to the ones it had (" + was.x + ":" + was.y + "), which a plugin cannot set";
}

// ---------------------------------------------------------------- applying

const ALIGN_MAIN = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY", "space-around": "SPACE_AROUND" } as const;
const ALIGN_CROSS = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", baseline: "BASELINE" } as const;
const ALIGN_TEXT = { left: "LEFT", center: "CENTER", right: "RIGHT", justified: "JUSTIFIED" } as const;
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
const fillPaints = (t: PatchTarget, fills: readonly TreeFill[]): Paint[] => fills.map((f) => (f.type === "image" ? imagePaint(f) : f.type === "gradient" ? gradientPaint(f) : bindPaint(t, solid(f.color === undefined ? "#000000" : f.color, f.opacity), f.tokens && f.tokens.color)));

/** Set the patch's fields on the node, in PATCH_FIELDS order. */
async function setFields(t: PatchTarget, consent: () => void, kept?: Restore): Promise<void> {
  const n = t.node;
  // Around every await: what is set so far is the patch's own, and after it only what the await itself sets (`moved`).
  const leave = (): void => { asLeft(n); if (kept) kept.settle(); };
  const back = (moved: readonly string[] = []): void => { consent(); if (kept) kept.settle(moved); backFrom(n, moved.indexOf("font") >= 0 ? moved.concat("size") : moved); stillUnlocked(n); };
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
    const flexed = isFlex(n), width = n.width, height = n.height, was = [n.layoutSizingHorizontal, n.layoutSizingVertical];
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
    if (t.sized && flexed !== isFlex(n)) {
      if (!flexed) n.resize(width, height);
      (["layoutSizingHorizontal", "layoutSizingVertical"] as const).forEach((k, i) => {
        const want = was[i] === "FILL" && isFlex(n.parent) ? "FILL" : !flexed && t.sized && t.sized[i] === "hug" ? "HUG" : "FIXED";
        if (n[k] !== want) n[k] = want;
      });
    }
  }
  const box = set.box;
  if (box && "resize" in n) {
    const fixable = isFlex(n.parent) || isFlex(n);
    if (n.type === "TEXT" && set.autoResize === undefined) n.textAutoResize = box.h !== undefined ? "NONE" : "HEIGHT";
    if (fixable && box.w !== undefined) setF(n, "layoutSizingHorizontal", "FIXED");
    if (fixable && box.h !== undefined) setF(n, "layoutSizingVertical", "FIXED");
    n.resize(box.w !== undefined ? box.w : n.width, box.h !== undefined ? box.h : n.height);
    if (t.stepped) t.stepped();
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
    else if (tok.fills === null) {
      const shown = shownFills(n); // a text's own can be left over: set back, they would show again
      if (shown !== undefined && shown !== figma.mixed) n.fills = unbindPaints(shown);
    } else if (tok.fills !== undefined && tok.fills !== null) setFills(n, nameList(tok.fills).map((ref) => bindPaint(t, solid("#000000"), ref)));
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
    leave();
    if (k === "fill" && "setFillStyleIdAsync" in n) await n.setFillStyleIdAsync(style.id);
    else if (k === "stroke" && "setStrokeStyleIdAsync" in n) await n.setStrokeStyleIdAsync(style.id);
    back([k === "fill" ? "fills" : "strokes"]);
  }
  // Effects, each bound to its variables, after the paints and their styles (a shadow's spread is drawn only over a
  // visible fill); an effect style over them (setting raw effects detaches one).
  if (set.effects && "effects" in n) n.effects = set.effects.map((e) => boundEffect(e, t.refs.variables));
  const effectRef = set.styles && set.styles.effect;
  if (effectRef !== undefined && "setEffectStyleIdAsync" in n) {
    const style = t.refs.effectStyles.get(effectRef);
    if (!style) throw new Error("effect style '" + effectRef + "' was not resolved before the batch ran");
    leave();
    await n.setEffectStyleIdAsync(style.id);
    back(["effects"]);
  }
  if (n.type === "TEXT") {
    const styleRef = set.styles && set.styles.text;
    if (styleRef !== undefined) {
      const style = t.refs.textStyles.get(styleRef);
      if (!style) throw new Error("text style '" + styleRef + "' was not resolved before the batch ran");
      leave();
      await n.setTextStyleIdAsync(style.id);
      back(["font"]);
      if (t.stepped) t.stepped();
    }
    if (set.text !== undefined || set.runs) n.characters = textOf(set);
    if (t.stepped) t.stepped();
    if (set.font) setFont(n, set.font);
    if (set.runs) {
      // Over the text as it is now that its characters are set (each takes the first one's formatting): its text style,
      // the patch's or the one it had, else its font.
      leave();
      const style = styleRef !== undefined ? t.refs.textStyles.get(styleRef) || null : await textStyleNow(n);
      back();
      const f = n.fontName;
      await applyRuns(n, set.runs, f !== figma.mixed ? { family: f.family, weight: f.style } : undefined, style, { ...runDeps(t.refs, () => back(["font", "fills"]), !t.fontsLater), leaving: leave, runsAt: "set.runs" }, true);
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
  if (on.fontsLater && on.fontsLater.kept && node.type === "TEXT") {
    for (const f of await fontsToKeep(node)) {
      if (fontReady(f)) continue;
      if (!(await loadFontAgain(f))) throw new Error("'" + name + "' uses the font '" + f.family + " " + f.style + "', which is not available in this file, so it cannot be changed");
    }
  }
  if (node.type === "TEXT") await loadParts(node, t.set.font, () => stillInDocument(node));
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
  if (t.fontsLater && t.fontsLater.kept && t.node.type === "TEXT") {
    const fonts = await fontsToKeep(t.node);
    still();
    for (const f of fonts) {
      if (fontReady(f)) continue;
      const failed = !(await loadFontAgain(f));
      still();
      if (failed) throw new Error("'" + t.node.name + "' uses the font '" + f.family + " " + f.style + "', which is not available in this file, so it cannot be changed");
    }
  }
  if (t.node.type === "TEXT") await loadParts(t.node, t.set.font, still);
  const kept = await snapshot(t, still);
  still();
  consent();
  // A node removed since its fields were set reads nothing back (Figma throws on every field of it but `id`): what it
  // was set to went with it, and that is what the reply says, not Figma's read errors.
  const back = restoring(t.node, kept);
  const restore = async (ok: () => boolean, ours: unknown, pass?: RestorePass): Promise<readonly Note[]> => {
    stillToRestore(t.node);
    return back(ok, ours, pass);
  };
  const applied: AppliedWrite = { id: t.node.id };
  if (t.unbound) applied.unbound = t.unbound;
  const change: Change = { applied, kind: "patched node", what: "the changes to '" + t.node.name + "' (" + t.node.id + ")", on: t.node, restore };
  changes.push(change);
  try {
    // The designer can have typed at any await above: what the card showed is still there, or nothing is set.
    stillAsShown(t.node);
    stillUnlocked(t.node);
    // The node checked again after the text-style await, before the fields after it are set.
    await setFields(t, holding(t.node, consent), kept);
    asLeft(t.node);
    kept.settle();
  } catch (e) {
    if (allowed()) {
      // Put back here so the op leaves nothing; if that fails or is stopped, the Change stays for the batch to report.
      try { await restore(allowed, null); changes.splice(changes.indexOf(change), 1); } catch { /* the batch's restore tries again and reports it */ }
    }
    throw e;
  }
  return change;
}

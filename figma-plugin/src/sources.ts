// Source edits (writes: setVariable, setStyle, and a patch of a main component): change a local variable's values, a
// local paint, text or effect style, or a local main component once, and Figma carries it to everything that uses it
// (docs/write-plane-spec.md decision 9).
//
// The op's shape has been checked (bridge/src/source-spec.ts). This module answers what only the file can:
//   resolveSourceOps   the variable or style each op names is LOCAL (one from another library file is refused, naming
//                      the file when Figma says which), the modes exist, every value fits the variable's type, an alias
//                      makes no loop, a text style's fonts load, a style's fields fit its kind — and, for a patch, the
//                      node does not sit inside a library component. Every problem of every op is listed in one refusal.
//   applyVariable / applyStyle   keep what they replace and return a Change that puts it back.
//   writeImpact        the dry run's half that needs the file: how many layers, instances, styles and variables follow.
//
// Plugin API facts this leans on (@figma/plugin-typings):
//   * Variable.setValueForMode(modeId, value) takes RGB/RGBA for a COLOR, a number, a string, a boolean, or a
//     VariableAlias (figma.variables.createVariableAlias). It throws on an alias that would make a loop.
//   * A library variable, style or component the file uses is reachable by id with `remote: true`; it cannot be
//     changed here. Only variables carry their library's name (figma.teamLibrary lists the collections with
//     `libraryName`); a component or style key is named only by the user-kept registry (libraries.ts).
//   * BaseStyle.getStyleConsumersAsync lists the layers that use a style; ComponentNode.getInstancesAsync lists a main
//     component's instances. Nothing lists a variable's users: the pages are walked for bindings.
//   * Setting a text style's font, size or spacing needs its font loaded; a paint or effect style's paints and effects
//     carry their own variable bindings, so putting the old list back restores them.
import type { AppliedWrite, WriteImpactCounts, WriteImpactReply, WriteImpactStep, WriteOp } from "../../bridge/src/commands.ts";
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import { matchByName, nearestNames, quoteList } from "../../bridge/src/name-match.ts";
import { checkStyleSet, checkVariableEdit, isStyleSet, TEXT_STYLE_TOKEN_TYPES, type SourceValue, type StyleKindName, type StyleSet, type TextStyleTokenField } from "../../bridge/src/source-spec.ts";
import { plannedStyles, plannedVariables, plannedWhere } from "./batch-plan";
import { registeredLibrary } from "./libraries";
import { solid } from "./tree";
import { imagePaint } from "./images";
import { gradientPaint } from "./gradient-of";
import { boundEffect, effectOf, effectUses } from "./effect-of";
import { remoteVariableByKey, resolveRefs, type RefResolution, type ResolvedRefs, type Use } from "./tree-refs";
import { leftoverPaint, type TextPaint } from "./text-paint";
import { boundOpacityAgain, errMsg } from "./util";
import { newRestorePass, RestoreStopped, type Change, type Note, type OpProblem, type RestorePass } from "./write-batch";
import { asLeft, backFrom, stillAsShown } from "./card-guard";
import { fontUnder, keptSentence, meaning, watch } from "./kept";
import { nodeById } from "./node-lookup";
import { lockedAround } from "./locks";
import { changesBefore, fontProblems, fontsLaterAt } from "./patch";
import { isPatchSet } from "../../bridge/src/patch-spec.ts";
import { replaceProblem } from "./reactions";
import { ALREADY_NOTED } from "../../bridge/src/annotation-spec.ts";
import { isNoted, noteProblem } from "./annotations";
import { componentHolding, layerNodesDeletedWith, layersDeletedWith, mainsAmong, movedComponents, resolveStructureOps, type DeleteTarget, type MoveTarget } from "./structure";

/** A setVariable whose variable, modes and values resolved. */
export interface VariableTarget {
  variable: Variable;
  /** each mode it sets: its id and name, and the value as the op gave it */
  modes: Array<{ modeId: string; name: string; value: SourceValue }>;
  refs: ResolvedRefs;
}
/** A setStyle whose style resolved and fits its fields. */
export interface StyleTarget {
  style: PaintStyle | TextStyle | EffectStyle;
  set: StyleSet;
  refs: ResolvedRefs;
  /** a text style: the font it ends with, when the batch can know it before it runs (applyStyle loads it either way) */
  font: FontName | null;
  /** a text style: the variables its fields are bound to now, by field, bound back on restore */
  bound: Array<{ field: VariableBindableTextField; variable: Variable }>;
}

const isKey = (ref: string): boolean => /^[0-9a-f]{40}$/i.test(ref);
const getF = (o: object, k: string): unknown => Reflect.get(o, k);

/** "lives in the library 'X'" / "lives in another library file", and what to do instead. */
function libraryOwned(what: string, library: string | null): string {
  return what + " lives in " + (library ? "the library '" + library + "'" : "another library file (Figma does not tell plugins which)") +
    ", not in this file — change it in that library and publish it; this file then takes the update";
}

/** The file's variables, styles and libraries, each read once per batch and only when an op needs it. */
function sourceLookups() {
  let locals: Promise<Variable[]> | null = null;
  let libColls: Promise<LibraryVariableCollection[]> | null = null;
  let libVars: Promise<Array<LibraryVariable & { libraryName: string }>> | null = null;
  let styles: Promise<Array<PaintStyle | TextStyle | EffectStyle>> | null = null;
  const localVariables = (): Promise<Variable[]> => { if (!locals) locals = figma.variables.getLocalVariablesAsync(); return locals; };
  const libraryCollections = (): Promise<LibraryVariableCollection[]> => {
    // Needs permissions:["teamlibrary"]; a plan without libraries throws. Either way: no library to name.
    if (!libColls) libColls = figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync().then((c) => c, () => []);
    return libColls;
  };
  const libraryVariables = (): Promise<Array<LibraryVariable & { libraryName: string }>> => {
    if (!libVars) libVars = (async () => {
      const out: Array<LibraryVariable & { libraryName: string }> = [];
      for (const c of await libraryCollections()) {
        try { for (const v of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) out.push({ ...v, libraryName: c.libraryName }); } catch { /* skip it */ }
      }
      return out;
    })();
    return libVars;
  };
  const localStyles = (): Promise<Array<PaintStyle | TextStyle | EffectStyle>> => {
    if (!styles) styles = (async () => {
      const out: Array<PaintStyle | TextStyle | EffectStyle> = [];
      out.push(...(await figma.getLocalPaintStylesAsync()), ...(await figma.getLocalTextStylesAsync()), ...(await figma.getLocalEffectStylesAsync()));
      return out;
    })();
    return styles;
  };
  /** The library a remote variable comes from, by its collection's key (then its own key), or null. */
  const libraryOfVariable = async (v: Variable): Promise<string | null> => {
    let coll: VariableCollection | null = null;
    try { coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId); } catch { coll = null; }
    const colls = await libraryCollections();
    for (const c of colls) if (coll && c.key === coll.key) return c.libraryName;
    for (const lv of await libraryVariables()) if (lv.key === v.key) return lv.libraryName;
    return null;
  };

  return {
    localVariables,
    async variable(ref: string): Promise<{ ok: Variable } | { error: string }> {
      if (ref.indexOf("VariableID:") === 0) {
        let byId: Variable | null = null;
        try { byId = await figma.variables.getVariableByIdAsync(ref); } catch { byId = null; }
        if (byId && byId.remote) return { error: libraryOwned("variable '" + byId.name + "'", await libraryOfVariable(byId)) };
        if (byId) return { ok: byId };
      }
      const all = await localVariables();
      const exact = all.filter((v) => v.id === ref || v.key === ref);
      const first = exact[0];
      if (first && exact.length === 1) return { ok: first };
      if (isKey(ref)) {
        const inUse = await remoteVariableByKey(ref);
        if (inUse) return { error: libraryOwned("variable '" + inUse.name + "'", await libraryOfVariable(inUse)) };
        const lib = (await libraryVariables()).filter((v) => v.key === ref)[0];
        if (lib) return { error: libraryOwned("variable '" + lib.name + "'", lib.libraryName) };
        // A library variable the file uses but whose library is not enabled here: Figma lists it nowhere a plugin can name.
        return { error: "no local variable has the key '" + ref + "'; if it is a library's variable (the read marks those `remote`), it is changed in that library — this file's enabled libraries do not list it, so its library cannot be named" };
      }
      const m = matchByName(ref, all, (v) => v.name);
      // A variable a create op of this batch makes is set there, by its row.
      const planned = plannedVariables(ref)[0];
      if (planned && m.kind === "none") return { error: "variable '" + ref + "' is new in this batch (" + plannedWhere(planned) + "): give its values in that row" };
      if (m.kind === "one") return { ok: m.item };
      if (m.kind === "many") return { error: "variable '" + ref + "' matches " + m.matches.length + " variables — pass one's key or id: " + m.matches.slice(0, 3).map((v) => "'" + v.name + "' (" + v.id + ")").join(", ") };
      const lib = (await libraryVariables()).filter((v) => v.name === ref);
      if (lib.length) {
        const names = lib.map((v) => v.libraryName).filter((n, i, a) => a.indexOf(n) === i);
        return { error: names.length === 1 ? libraryOwned("variable '" + ref + "'", names[0] === undefined ? null : names[0]) : "variable '" + ref + "' is not in this file; libraries " + quoteList(names) + " have one by that name — a library's variable is changed in that library" };
      }
      return { error: "variable '" + ref + "' matches no local variable of this file (a library's variable is changed in that library)" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "") };
    },
    async style(ref: string, kind: StyleKindName | null): Promise<{ ok: PaintStyle | TextStyle | EffectStyle } | { error: string }> {
      const all = await localStyles();
      const exact = all.filter((st) => st.id === ref || st.key === ref);
      const first = exact[0];
      if (first && exact.length === 1) return { ok: first };
      if (ref.indexOf("S:") === 0) {
        let byId: BaseStyle | null = null;
        try { byId = await figma.getStyleByIdAsync(ref); } catch { byId = null; }
        if (byId && byId.remote) return { error: libraryOwned(byId.type.toLowerCase() + " style '" + byId.name + "'", registeredLibrary(byId.key)) };
        if (byId) return { error: "'" + byId.name + "' is a " + byId.type.toLowerCase() + " style, which a style edit cannot change yet (paint, text and effect styles can)" };
      }
      if (isKey(ref)) return { error: libraryOwned("the style with the key '" + ref + "' (it is not a style of this file)", registeredLibrary(ref)) };
      // A name can repeat across kinds ("Primary" as a paint and a text style): the fields say which kind is meant.
      const pool = kind ? all.filter((st) => st.type === kind.toUpperCase()) : all;
      const m = matchByName(ref, pool, (st) => st.name);
      const planned = plannedStyles(ref, kind ? (kind.toUpperCase() as "PAINT" | "TEXT" | "EFFECT") : undefined)[0];
      if (planned && m.kind === "none") return { error: "style '" + ref + "' is new in this batch (" + plannedWhere(planned) + "): give its fields in that row" };
      if (m.kind === "one") return { ok: m.item };
      if (m.kind === "many") return { error: "style '" + ref + "' matches " + m.matches.length + " styles — pass one's key or id: " + m.matches.slice(0, 3).map((st) => "'" + st.name + "' (" + st.type.toLowerCase() + ", " + st.id + ")").join(", ") };
      const near = nearestNames(ref, pool.map((st) => st.name));
      const elsewhere = kind ? all.filter((st) => st.name === ref)[0] : undefined;
      if (elsewhere) return { error: "'" + ref + "' is a " + elsewhere.type.toLowerCase() + " style, and these fields are a " + kind + " style's" };
      return { error: (kind ? kind + " " : "") + "style '" + ref + "' matches no style of this file (a library style is changed in its library)" + (near.length ? "; closest: " + quoteList(near) : "") };
    },
  };
}
type Lookups = ReturnType<typeof sourceLookups>;

/** The main component a node is, or sits inside (its variant when it is in a component set), or null. */
function componentOf(node: BaseNode): ComponentNode | ComponentSetNode | null {
  for (let n: BaseNode | null = node; n; n = n.parent) {
    if (n.type === "COMPONENT" || n.type === "COMPONENT_SET") return n;
    if (n.type === "PAGE" || n.type === "DOCUMENT") return null;
  }
  return null;
}
/** The layer an op that sets a layer's values changes, or the parent a legacy create puts its new layer in, by id
 *  (undefined: another kind of op, or a new layer on the page). In a main component, a source edit. */
function layerChanged(op: WriteOp): string | undefined {
  if (op.op === "createFrame" || op.op === "createText") return op.parentId || undefined;
  return LAYER_OPS.indexOf(op.op) >= 0 ? op.nodeId || undefined : undefined;
}
/** The ops that set a layer's own values, named by `nodeId`. */
export const LAYER_OPS: ReadonlyArray<WriteOp["op"]> = ["patch", "setVariableMode", "clearVariableMode", "setReactions", "annotate", "setFill", "setText"];
/** Why a change to `node` would change a library's component (refused), or null. */
export function libraryComponentProblem(node: BaseNode): string | null {
  const c = componentOf(node);
  if (!c || !c.remote) return null;
  return libraryOwned("the component '" + c.name + "'" + (c === node ? "" : " that '" + node.name + "' sits in"), registeredLibrary(c.key));
}

const MODE_LIMIT = 3;
/** Each of the op's modes on the variable's collection, by exact name or modeId, or the problem. */
function modesOf(op: WriteOp, coll: VariableCollection, v: Variable): { modes: Array<{ modeId: string; name: string; value: SourceValue }> } | { errors: string[] } {
  const errors: string[] = [];
  const modes: Array<{ modeId: string; name: string; value: SourceValue }> = [];
  if (op.value !== undefined) {
    const only = coll.modes[0];
    if (coll.modes.length !== 1 || !only) return { errors: ["`value` sets the only mode, and '" + coll.name + "' has " + coll.modes.length + " (" + quoteList(coll.modes.slice(0, MODE_LIMIT).map((m) => m.name)) + "); give `values` by mode"] };
    modes.push({ modeId: only.modeId, name: only.name, value: op.value as SourceValue });
    return { modes };
  }
  const values = op.values || {};
  for (const name of Object.keys(values)) {
    const value = values[name];
    if (value === undefined) continue;
    const m = matchByName(name, coll.modes, (x) => x.name, (x) => [x.modeId]);
    if (m.kind === "one") { modes.push({ modeId: m.item.modeId, name: m.item.name, value: value as SourceValue }); continue; }
    if (m.kind === "many") { errors.push("values[" + JSON.stringify(name) + "]: '" + coll.name + "' has " + m.matches.length + " modes named '" + name + "' — pass its modeId: " + m.matches.slice(0, MODE_LIMIT).map((x) => x.modeId).join(", ")); continue; }
    errors.push("values[" + JSON.stringify(name) + "]: '" + coll.name + "' (the collection of '" + v.name + "') has no mode '" + name + "'" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "; it has " + quoteList(coll.modes.map((x) => x.name))));
  }
  const ids = modes.map((m) => m.modeId);
  for (const [i, id] of ids.entries()) if (ids.indexOf(id) !== i) errors.push("values: two entries name the mode '" + (modes[i] ? modes[i].name : id) + "'");
  return errors.length ? { errors } : { modes };
}

/** Why `value` cannot be a value of a variable of `type` (an alias is checked by its target), or null. */
function valueProblem(value: SourceValue, type: VariableResolvedDataType): string | null {
  if (typeof value === "object") return null;
  if (type === "COLOR") return typeof value === "string" && parseHexColor(value) ? null : "a colour variable takes a hex colour (#rrggbb or #rrggbbaa) or {aliasOf}";
  if (type === "FLOAT") return typeof value === "number" ? null : "a number variable takes a number or {aliasOf}";
  if (type === "STRING") return typeof value === "string" ? null : "a string variable takes a string or {aliasOf}";
  if (type === "BOOLEAN") return typeof value === "boolean" ? null : "a boolean variable takes true, false or {aliasOf}";
  return "a " + String(type).toLowerCase() + " variable cannot be written yet";
}

/** The id a value aliases, or null. */
function aliasOf(x: unknown): string | null {
  if (!x || typeof x !== "object" || getF(x, "type") !== "VARIABLE_ALIAS") return null;
  const id = getF(x, "id");
  return typeof id === "string" ? id : null;
}
/** Each variable's alias per mode as the batch's earlier edits leave it: what a loop check follows. */
type AliasGraph = Map<string, Record<string, string | null>>;
/** `v`'s aliases by mode in `graph`, read from the file the first time. */
function aliasesIn(graph: AliasGraph, v: Variable): Record<string, string | null> {
  let modes = graph.get(v.id);
  if (!modes) {
    modes = {};
    for (const k of Object.keys(v.valuesByMode)) modes[k] = aliasOf(v.valuesByMode[k]);
    graph.set(v.id, modes);
  }
  return modes;
}
/** Does `from` (followed through its aliases in `graph`) reach the variable `to`? */
async function reaches(graph: AliasGraph, from: Variable, to: string): Promise<boolean> {
  const seen = new Set<string>();
  const queue: Variable[] = [from];
  while (queue.length) {
    const v = queue.shift();
    if (!v || seen.has(v.id)) continue;
    seen.add(v.id);
    if (v.id === to) return true;
    const modes = aliasesIn(graph, v);
    for (const k of Object.keys(modes)) {
      const id = modes[k];
      if (!id) continue;
      let next: Variable | null = null;
      try { next = await figma.variables.getVariableByIdAsync(id); } catch { next = null; }
      if (next) queue.push(next);
    }
  }
  return false;
}

/** Every string value `v` holds, across its modes and through its aliases (a few levels). */
async function stringValues(v: Variable, depth = 0): Promise<string[]> {
  const out: string[] = [];
  for (const k of Object.keys(v.valuesByMode)) {
    const x = v.valuesByMode[k];
    if (typeof x === "string") { if (out.indexOf(x) < 0) out.push(x); continue; }
    const id = aliasOf(x);
    if (!id || depth > 4) continue;
    let next: Variable | null = null;
    try { next = await figma.variables.getVariableByIdAsync(id); } catch { next = null; }
    if (next) for (const y of await stringValues(next, depth + 1)) if (out.indexOf(y) < 0) out.push(y);
  }
  return out;
}

/** Every variable a style's fields name, with the type each field takes: its paints' colours, a text style's `tokens`,
 *  its effects' `tokens` (a shadow's colour takes a colour variable, its numbers and a blur's radius a number one).
 *  Paths start with `at` (`set`, `styles[2].set`). */
export function styleUses(index: number, op: string, set: StyleSet, at: string): Use[] {
  const out: Use[] = [];
  (set.paints || []).forEach((p, i) => { if (p.type === "solid" && p.tokens) out.push({ index, op, path: at + ".paints[" + i + "].tokens.color", kind: "variable", ref: p.tokens.color, type: "COLOR" }); });
  const tok = set.tokens || {};
  for (const k of Object.keys(tok) as TextStyleTokenField[]) {
    const ref = tok[k];
    if (typeof ref === "string") out.push({ index, op, path: at + ".tokens." + k, kind: "variable", ref, type: TEXT_STYLE_TOKEN_TYPES[k] });
  }
  out.push(...effectUses(index, op, at, set.effects));
  return out;
}

/** The font a style's fields name, defaulting to `now` (what it has once the batch's earlier edits landed). */
export function fontAfter(now: FontName, set: StyleSet): FontName {
  return { family: set.font !== undefined ? set.font : now.family, style: set.weight !== undefined ? set.weight : now.style };
}

/**
 * Resolve every source edit of a batch (setVariable, setStyle; a patch only for the library check) against the file.
 * Every op is looked at, so the refusal lists every problem at once; the variables the edits name (aliases, a paint's
 * colour variable) are resolved together through tree-refs.ts, exactly as a tree spec's are.
 */
export async function resolveSourceOps(ops: readonly WriteOp[], lookups: Lookups = sourceLookups()): Promise<{ variables: Map<number, VariableTarget>; styles: Map<number, StyleTarget>; problems: OpProblem[]; imports: RefResolution["imports"]; importCount: number }> {
  const variables = new Map<number, VariableTarget>();
  const styles = new Map<number, StyleTarget>();
  const problems: OpProblem[] = [];
  const uses: Use[] = [];
  const empty = (): ResolvedRefs => ({ instances: new Map(), variables: new Map(), textStyles: new Map(), paintStyles: new Map(), effectStyles: new Map(), components: new Map() });
  const loaded = new Map<string, Promise<string | null>>();
  const loadFont = (f: FontName): Promise<string | null> => {
    const key = f.family + "|" + f.style;
    let p = loaded.get(key);
    if (!p) { p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file"); loaded.set(key, p); }
    return p;
  };
  // An alias the batch makes, checked for a loop once the names resolved.
  const aliases: Array<{ index: number; variable: Variable; ref: string; path: string }> = [];
  // A text style's font as the batch's earlier edits leave it (two edits of one style in a batch build on each other).
  const fontNow = new Map<string, FontName>();
  // …and the text styles whose font an earlier variable edit of the batch may change: checked when they apply.
  const fontUnknown = new Set<string>();

  for (const [index, op] of ops.entries()) {
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    // A change to a layer of a library's component is refused here, as the dry run says (writeImpact); it cannot be changed
    // in this file. (A legacy setFill / setText fails as it runs: Figma refuses it.)
    if ((op.op === "patch" || op.op === "setVariableMode" || op.op === "clearVariableMode" || op.op === "setReactions" || op.op === "annotate") && op.nodeId) {
      let nd: BaseNode | null = null;
      try { nd = await nodeById(op.nodeId); } catch { nd = null; }
      const lib = nd ? libraryComponentProblem(nd) : null;
      if (lib) bad(lib);
      continue;
    }
    if (op.op === "setVariable") {
      if (checkVariableEdit(op).problems.length || !op.variable) { bad("the edit did not pass its check"); continue; }
      const found = await lookups.variable(op.variable);
      if ("error" in found) { bad(found.error); continue; }
      const v = found.ok;
      let coll: VariableCollection | null = null;
      try { coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId); } catch { coll = null; }
      if (!coll) { bad("variable '" + v.name + "': its collection cannot be read"); continue; }
      const m = modesOf(op, coll, v);
      if ("errors" in m) { for (const e of m.errors) bad(e); continue; }
      let ok = true;
      for (const mode of m.modes) {
        const path = op.value !== undefined ? "value" : "values[" + JSON.stringify(mode.name) + "]";
        const err = valueProblem(mode.value, v.resolvedType);
        if (err) { bad(path + ": " + err + " ('" + v.name + "' is a " + v.resolvedType.toLowerCase() + " variable)"); ok = false; continue; }
        if (typeof mode.value === "object") {
          uses.push({ index, op: op.op, path: path + ".aliasOf", kind: "variable", ref: mode.value.aliasOf, type: v.resolvedType });
          aliases.push({ index, variable: v, ref: mode.value.aliasOf, path: path + ".aliasOf" });
        }
      }
      if (ok) variables.set(index, { variable: v, modes: m.modes, refs: empty() });
      continue;
    }
    if (op.op === "setStyle") {
      const set = op.set;
      if (!isStyleSet(set) || !op.style) { bad("the edit did not pass its check"); continue; }
      const { kind } = checkStyleSet(set).summary;
      const found = await lookups.style(op.style, kind);
      if ("error" in found) { bad(found.error); continue; }
      const st = found.ok;
      if (kind && st.type !== kind.toUpperCase()) { bad("'" + st.name + "' is a " + st.type.toLowerCase() + " style, and these fields are a " + kind + " style's"); continue; }
      uses.push(...styleUses(index, op.op, set, "set"));
      const tok = set.tokens || {};
      let font: FontName | null = null;
      const bound: StyleTarget["bound"] = [];
      if (st.type === "TEXT") {
        // Its font now (to set anything on it and to put it back) and the one it ends with must load. When its font is
        // bound to a variable an earlier op of the batch changes, neither is known yet: applyStyle loads both, live, and a
        // missing one fails the op there (the batch is put back).
        const bv = st.boundVariables || {};
        const fontBound = !!(bv.fontFamily || bv.fontStyle || bv.fontWeight);
        if (fontUnknown.has(st.id) || (fontBound && ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables"))) fontUnknown.add(st.id);
        else {
          let fontOk = true;
          const projected = fontNow.get(st.id);
          const now = projected ? projected : st.fontName;
          const after = fontAfter(now, set);
          for (const f of [st.fontName, now, after]) {
            const err = await loadFont(f);
            if (err) { bad("text style '" + st.name + "': its " + err + (f === after ? " (check `font` and `weight`)" : "")); fontOk = false; break; }
          }
          if (!fontOk) continue;
          font = after;
          fontNow.set(st.id, after);
        }
        // A font field bound to a variable makes the font this edit leaves depend on the variable's value: later edits of
        // the style check their fonts when they apply.
        if (tok.fontFamily !== undefined || tok.fontStyle !== undefined || tok.fontWeight !== undefined) fontUnknown.add(st.id);
        for (const field of Object.keys(bv) as VariableBindableTextField[]) {
          const a = bv[field];
          if (!a) continue;
          let v: Variable | null = null;
          try { v = await figma.variables.getVariableByIdAsync(a.id); } catch { v = null; }
          if (v) bound.push({ field, variable: v });
        }
      }
      styles.set(index, { style: st, set, refs: empty(), font, bound });
    }
  }
  const r = await resolveRefs(uses, loadFont);
  problems.push(...r.problems);
  // Loops are checked in op order against the alias graph the batch's earlier edits leave: an op that replaces an alias
  // with a value removes that edge for the ops after it. Each op's own edges land first, then its aliases are checked.
  const graph: AliasGraph = new Map();
  for (const [index, t] of variables) {
    const modes = aliasesIn(graph, t.variable);
    for (const m of t.modes) {
      const target = typeof m.value === "object" ? r.refs.variables.get(m.value.aliasOf) : undefined;
      modes[m.modeId] = target ? target.id : null;
    }
    for (const a of aliases) {
      if (a.index !== index) continue;
      const target = r.refs.variables.get(a.ref);
      if (!target) continue; // not resolved (a problem already), or a library variable still to import (it aliases no local one)
      if (target.id === a.variable.id || (await reaches(graph, target, a.variable.id))) problems.push({ index: a.index, op: "setVariable", message: a.path + ": '" + target.name + "' " + (target.id === a.variable.id ? "is '" + a.variable.name + "' itself" : "aliases '" + a.variable.name + "'") + ", so the alias would make a loop" });
    }
  }
  for (const t of variables.values()) t.refs = r.refs;
  for (const t of styles.values()) t.refs = r.refs;
  return { variables, styles, problems, imports: r.imports, importCount: r.importCount };
}

// ---------------------------------------------------------------- applying and putting back

function figmaValue(value: SourceValue, refs: ResolvedRefs): VariableValue {
  if (typeof value === "object") {
    const target = refs.variables.get(value.aliasOf);
    if (!target) throw new Error("variable '" + value.aliasOf + "' was not resolved before the batch ran");
    return figma.variables.createVariableAlias(target);
  }
  // Only a colour variable's value comes here: a hex the resolve step checked.
  const c = typeof value === "string" ? parseHexColor(value) : null;
  if (!c) throw new Error("'" + String(value) + "' is not a hex colour");
  return { r: c.r, g: c.g, b: c.b, a: c.a === undefined ? 1 : c.a };
}

/** Set a setVariable's values; the Change puts the old ones back. A failure partway puts back what it set first. */
export function applyVariable(t: VariableTarget, consent: () => void): Change {
  const v = t.variable;
  const kept: Array<{ modeId: string; value: VariableValue | undefined }> = [];
  // A mode's value the designer changed since stays as they set it, and is said (kept.ts).
  const w = watch(v);
  const several = t.modes.length > 1;
  for (const m of t.modes) w.add({ key: "mode:" + m.modeId, label: several ? "value in mode '" + m.name + "'" : "value", read: () => v.valuesByMode[m.modeId] });
  const restore = (allowed: () => boolean, _ours?: unknown, pass: RestorePass = newRestorePass()): readonly Note[] | undefined => {
    w.decide(pass);
    for (const k of kept.slice().reverse()) {
      if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
      if (k.value !== undefined && !w.kept("mode:" + k.modeId)) v.setValueForMode(k.modeId, k.value);
    }
    const parts = w.finish(pass);
    return parts.length ? [keptSentence("the variable '" + v.name + "'", parts)] : undefined;
  };
  try {
    for (const m of t.modes) {
      consent();
      const old = v.valuesByMode[m.modeId];
      // A value as Figma holds it: a colour or alias object is copied, so a later change cannot reach the kept one.
      const keptValue = old && typeof old === "object" ? JSON.parse(JSON.stringify(old)) as VariableValue : old;
      try {
        v.setValueForMode(m.modeId, t.variable.resolvedType === "COLOR" || typeof m.value === "object" ? figmaValue(m.value, t.refs) : m.value);
      } catch (e) {
        // Seen live: a file on a Figma plan with fewer modes than a copied collection has refuses every mode past the
        // plan's limit ("cannot modify modes beyond limit of 1").
        const msg = errMsg(e);
        throw new Error("Figma refused the value of '" + v.name + "' for mode '" + m.name + "': " + msg +
          (/limit/i.test(msg) ? " (this file's Figma plan lets a plugin change only a collection's first mode(s); change that mode by hand, or move the file to a plan with more modes)" : ""));
      }
      // Kept only once set: putting back a mode Figma refused would fail the same way and stop the rest.
      kept.push({ modeId: m.modeId, value: keptValue });
    }
  } catch (e) {
    try { restore(() => true); } catch { /* reported with the error below */ }
    throw e;
  }
  w.settle();
  const applied: AppliedWrite = { id: v.id, modes: t.modes.map((m) => m.name) };
  return { applied, kind: "variable change", what: "the values of the variable '" + v.name + "'", restore };
}

const LINE_UNIT = { px: "PIXELS", percent: "PERCENT" } as const;
const CASES = { original: "ORIGINAL", upper: "UPPER", lower: "LOWER", title: "TITLE", small_caps: "SMALL_CAPS", small_caps_forced: "SMALL_CAPS_FORCED" } as const;
const DECORATIONS = { none: "NONE", underline: "UNDERLINE", strikethrough: "STRIKETHROUGH" } as const;
/** The spec's units, cases and decorations as Figma names them (creates.ts compares a style row with them). */
export { LINE_UNIT as LINE_UNITS, CASES as TEXT_CASES, DECORATIONS as TEXT_DECORATIONS };

export { effectOf };

/** A style's fields and bindings as one string: two equal snapshots mean an edit left the style as it was. */
export function styleSnapshot(st: PaintStyle | TextStyle | EffectStyle): string {
  return JSON.stringify([keepStyle(st), st.type === "TEXT" ? st.boundVariables || {} : null]);
}

/** The style's fields a setStyle can change, as they are now (copied: Figma hands back frozen objects). */
function keepStyle(st: PaintStyle | TextStyle | EffectStyle): Record<string, unknown> {
  const out: Record<string, unknown> = { name: st.name, description: st.description };
  const copy = (v: unknown): unknown => (v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) as unknown : v);
  if (st.type === "PAINT") out.paints = st.paints.slice();
  if (st.type === "EFFECT") out.effects = st.effects.slice();
  if (st.type === "TEXT") for (const k of ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "paragraphSpacing", "paragraphIndent"]) out[k] = copy(getF(st, k));
  return out;
}
/** Set `k` on `o` to `v` when it differs (a text style field set to its own value would still unbind a variable). */
function putBack(o: object, k: string, v: unknown): void {
  if (JSON.stringify(getF(o, k)) === JSON.stringify(v)) return;
  if (!Reflect.set(o, k, v)) throw new Error("cannot set " + k);
}

/** What a kept field of a style is called. */
const STYLE_LABELS: Readonly<Record<string, string>> = { fontName: "font", fontSize: "font size", lineHeight: "line height", letterSpacing: "letter spacing", textCase: "case", textDecoration: "decoration", paragraphSpacing: "paragraph spacing", paragraphIndent: "paragraph indent" };

/** Set a setStyle's fields; the Change puts the old ones back (a text style's bound variables included). A text style's
 *  font now and the one it ends with are loaded first, read live: an earlier op of the batch (a variable its font is
 *  bound to) may have changed it since the batch resolved, and putting it back needs it loaded too. */
export async function applyStyle(t: StyleTarget, consent: () => void): Promise<Change> {
  const st = t.style;
  const set = t.set;
  if (st.type === "TEXT") {
    for (const f of [st.fontName, fontAfter(st.fontName, set)]) {
      try { await figma.loadFontAsync(f); } catch { throw new Error("text style '" + st.name + "': font '" + f.family + " " + f.style + "' is not available in this file (an earlier op of the batch changed its font)"); }
    }
  }
  // Each field goes back only while it is what this edit left; one the designer changed since stays, and is said
  // (kept.ts). A text style's field and the variable it is bound to are one: compared by the variable when it has one.
  const w = watch(st);
  const old = keepStyle(st);
  const fields = Object.keys(old);
  const boundTo = (k: string): string | null => { const b = st.type === "TEXT" ? (st.boundVariables || {})[k as VariableBindableTextField] : undefined; return b ? b.id : null; };
  for (const k of fields) {
    const by = k === "fontName" ? ["fontFamily", "fontStyle", "fontWeight"] : [k];
    w.add({ key: k, label: STYLE_LABELS[k] || k, read: () => ({ v: keepStyle(st)[k], bound: by.map(boundTo) }), view: (x) => { const f = x as { v: unknown; bound: Array<string | null> }; return { bound: f.bound, v: k === "fontName" ? fontUnder(f.v, !!f.bound[0], !!(f.bound[1] || f.bound[2])) : f.bound[0] ? null : meaning(f.v) }; } });
  }
  const holder = (k: string): string => (k === "fontFamily" || k === "fontStyle" || k === "fontWeight" ? "fontName" : k);
  const mine = (k: string): boolean => !w.has(holder(k)) || !w.kept(holder(k));
  const restore = (allowed: () => boolean, _ours?: unknown, pass: RestorePass = newRestorePass()): readonly Note[] | undefined => {
    const check = (): void => { if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off"); };
    check();
    w.decide(pass);
    if (st.type === "PAINT" && mine("paints")) putBack(st, "paints", old.paints);
    if (st.type === "EFFECT" && mine("effects")) putBack(st, "effects", old.effects);
    if (st.type === "TEXT") {
      // A field the edit bound that was not bound before is unbound first (its value stays), then the raw values go back,
      // then the old bindings.
      const was = new Set<string>(t.bound.map((b) => b.field));
      const nowBound = st.boundVariables || {};
      for (const k of Object.keys(nowBound) as VariableBindableTextField[]) if (nowBound[k] && !was.has(k) && mine(k)) { check(); st.setBoundVariable(k, null); }
      for (const k of ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "paragraphSpacing", "paragraphIndent"]) if (mine(k)) putBack(st, k, old[k]);
      const now = st.boundVariables || {};
      for (const b of t.bound) {
        check();
        const a = now[b.field];
        if (mine(b.field) && (!a || a.id !== b.variable.id)) st.setBoundVariable(b.field, b.variable);
      }
    }
    if (mine("description")) putBack(st, "description", old.description);
    if (mine("name")) putBack(st, "name", old.name);
    const parts = w.finish(pass);
    return parts.length ? [keptSentence("the style '" + st.name + "'", parts)] : undefined;
  };
  try {
    consent();
    stillAsShown(st);
    if (set.name !== undefined) st.name = set.name;
    if (set.description !== undefined) st.description = set.description;
    if (st.type === "PAINT" && set.paints) {
      const wanted = set.paints.map((p): Paint => {
        if (p.type === "image") return imagePaint(p);
        if (p.type === "gradient") return gradientPaint(p);
        const paint = solid(p.color === undefined ? "#000000" : p.color, p.opacity);
        const ref = p.tokens && p.tokens.color;
        if (ref === undefined) return paint;
        const v = t.refs.variables.get(ref);
        if (!v) throw new Error("variable '" + ref + "' was not resolved before the batch ran");
        return figma.variables.setBoundVariableForPaint(paint, "color", v);
      });
      st.paints = wanted;
      // A bound paint's own opacity is reset when it is set (util.ts boundOpacityAgain): set it again on what Figma holds.
      const again = boundOpacityAgain(wanted, st.paints);
      if (again) st.paints = again;
    }
    if (st.type === "EFFECT" && set.effects) st.effects = set.effects.map((e) => boundEffect(e, t.refs.variables));
    if (st.type === "TEXT") {
      if (set.font !== undefined || set.weight !== undefined) st.fontName = fontAfter(st.fontName, set);
      if (set.size !== undefined) st.fontSize = set.size;
      const lh = set.lineHeight;
      if (lh) st.lineHeight = lh.unit === "auto" ? { unit: "AUTO" } : { unit: LINE_UNIT[lh.unit], value: lh.value === undefined ? 0 : lh.value };
      const ls = set.letterSpacing;
      if (ls) st.letterSpacing = { unit: LINE_UNIT[ls.unit], value: ls.value };
      if (set.case !== undefined) st.textCase = CASES[set.case];
      if (set.decoration !== undefined) st.textDecoration = DECORATIONS[set.decoration];
      if (set.paragraphSpacing !== undefined) st.paragraphSpacing = set.paragraphSpacing;
      if (set.paragraphIndent !== undefined) st.paragraphIndent = set.paragraphIndent;
      const tok = set.tokens || {};
      // Binding the family or the style to a variable switches the style to the font its values name: those fonts are
      // loaded first (every mode's, crossed with the other half), best effort — Figma refuses the binding if the one it
      // needs is missing, and the batch is put back.
      // The current family and style stay among the candidates: each binding lands on its own, so the font in between
      // (the new family with the old style, or the reverse) is needed too. A weight names no style, so binding one loads
      // every style the file has of those families.
      const fam = tok.fontFamily ? t.refs.variables.get(tok.fontFamily) : undefined;
      const sty = tok.fontStyle ? t.refs.variables.get(tok.fontStyle) : undefined;
      const weight = tok.fontWeight !== undefined && tok.fontWeight !== null;
      asLeft(st);
      if (fam || sty || weight) {
        const families = [st.fontName.family];
        const styles = [st.fontName.style];
        for (const x of fam ? await stringValues(fam) : []) if (families.indexOf(x) < 0) families.push(x);
        for (const x of sty ? await stringValues(sty) : []) if (styles.indexOf(x) < 0) styles.push(x);
        if (weight) {
          let available: Font[] = [];
          try { available = await figma.listAvailableFontsAsync(); } catch { available = []; }
          for (const f of available) if (families.indexOf(f.fontName.family) >= 0 && styles.indexOf(f.fontName.style) < 0) styles.push(f.fontName.style);
        }
        for (const family of families) for (const style of styles) {
          if (family === st.fontName.family && style === st.fontName.style) continue; // loaded already
          try { await figma.loadFontAsync({ family, style }); } catch { /* not this one */ }
        }
      }
      backFrom(st);
      for (const k of Object.keys(tok) as TextStyleTokenField[]) {
        const ref = tok[k];
        if (ref === undefined) continue;
        consent();
        if (ref === null) { st.setBoundVariable(k, null); continue; }
        const v = t.refs.variables.get(ref);
        if (!v) throw new Error("variable '" + ref + "' was not resolved before the batch ran");
        st.setBoundVariable(k, v);
      }
    }
  } catch (e) {
    try { restore(() => true); } catch { /* reported with the error below */ }
    throw e;
  }
  w.settle();
  asLeft(st);
  return { applied: { id: st.id }, kind: "style change", what: "the " + st.type.toLowerCase() + " style '" + st.name + "'", restore };
}

// ---------------------------------------------------------------- what follows (the dry run)

/** Every variable id `node` (or one of its paints) is bound to. `text`: what a text shows when its own paint is left over
 *  (text-paint.ts); its parts' paints then say the variables of its fill, not the node, which can still name an old one. `own`: its `fills`, already read. */
function boundIds(node: SceneNode, out: Set<string>, text: TextPaint | null = null, own?: unknown): void {
  const walk = (v: unknown, depth: number): void => {
    if (!v || typeof v !== "object" || depth > 4) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (getF(v, "type") === "VARIABLE_ALIAS") { const id = getF(v, "id"); if (typeof id === "string") out.add(id); return; }
    for (const k of Object.keys(v)) walk(getF(v, k), depth + 1);
  };
  try {
    const bound = getF(node, "boundVariables");
    if (!text) walk(bound, 0);
    else if (bound && typeof bound === "object") for (const k of Object.keys(bound)) if (k !== "fills" && k !== "textRangeFills") walk(getF(bound, k), 1);
  } catch { /* a node without bindings */ }
  for (const k of ["fills", "strokes", "effects"]) {
    let list: unknown = null;
    try { list = k !== "fills" ? getF(node, k) : text ? text.all : own !== undefined ? own : getF(node, k); } catch { list = null; }
    if (Array.isArray(list)) for (const p of list as unknown[]) if (p && typeof p === "object") { walk(getF(p, "boundVariables"), 0); if (k !== "effects") walk(getF(p, "gradientStops"), 0); }
  }
}
/** Every variable id `node` (or one of its paints or effects) is bound to, a text by the paint it shows: a
 *  rule's `variable` kind (rules.ts). */
export const boundVariableIds = (node: SceneNode): Set<string> => shownBindings(node).ids;
/** …and, for a text whose own paint is left over, what its parts show (text-paint.ts). */
function shownBindings(node: SceneNode): { ids: Set<string>; left: TextPaint | null } {
  const out = new Set<string>();
  let fills: unknown, left: TextPaint | null = null;
  try {
    fills = "fills" in node ? node.fills : undefined;
    left = leftoverPaint(node, { fills });
  } catch { /* deleted since it was found: no fields to read, and the rule says it is gone */ }
  boundIds(node, out, left, fills);
  return { ids: out, left };
}
/** Every variable id a style's fields or paints/effects are bound to. */
function styleBoundIds(st: BaseStyle): Set<string> {
  const out = new Set<string>();
  const scan = (v: unknown): void => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v) scan(x); return; }
    if (getF(v, "type") === "VARIABLE_ALIAS") { const id = getF(v, "id"); if (typeof id === "string") out.add(id); return; }
    for (const k of Object.keys(v)) scan(getF(v, k));
  };
  scan(getF(st, "boundVariables"));
  for (const k of ["paints", "effects", "layoutGrids"]) { const list = getF(st, k); if (Array.isArray(list)) for (const p of list as unknown[]) if (p && typeof p === "object") { scan(getF(p, "boundVariables")); scan(getF(p, "gradientStops")); } }
  return out;
}

/** The layers that use `style`; a lookup Figma refuses is said through `warn` (the count is then low), never a quiet 0. A text
 *  whose parts were all given other colours can still name its old paint style, which it no longer shows: left out. */
async function consumersOf(style: BaseStyle, nodes: Set<string>, warn: (m: string) => void): Promise<void> {
  try { for (const c of await style.getStyleConsumersAsync()) if (style.type !== "PAINT" || showsStyle(c, style.id)) nodes.add(c.node.id); } catch (e) {
    warn("the layers using the style '" + style.name + "' could not be read (" + errMsg(e) + "), so they are not counted");
  }
}

function showsStyle(c: StyleConsumers, id: string): boolean {
  if (c.node.type !== "TEXT" || !c.fields || c.fields.some((f) => f !== "fillStyleId")) return true;
  let left: TextPaint | null = null;
  try { left = leftoverPaint(c.node); } catch { left = null; }
  return !left || left.styleIds.indexOf(id) >= 0;
}

/** A layer bound to variables: their ids, and for a text whose own paint is left over the paint styles its parts show. */
interface BoundLayer { id: string; ids: ReadonlySet<string>; styles: readonly string[] }
type BoundLayers = (colours: boolean, warn: (m: string) => void) => Promise<readonly BoundLayer[]>;
/** Every layer of the file bound to a variable, from one walk of each page. `colours`: a text is read by the colours it
 *  shows, which can be other than its own fields say (#504). That is one more read of every text of the file, so only for a
 *  colour variable: no other kind of value paints. */
const boundLayers: BoundLayers = async (colours, warn) => {
  const out: BoundLayer[] = [];
  for (const page of figma.root.children) {
    try {
      await page.loadAsync();
      page.findAll((n) => {
        if (colours && (n.type === "TEXT" || n.type === "TEXT_PATH")) {
          const { ids, left } = shownBindings(n);
          if (ids.size || left) out.push({ id: n.id, ids, styles: left ? left.styleIds : [] });
          return false;
        }
        const ids = new Set<string>();
        boundIds(n, ids);
        if (ids.size) out.push({ id: n.id, ids, styles: [] });
        return false;
      });
    } catch (e) {
      warn("page '" + page.name + "' could not be read (" + errMsg(e) + "), so its layers are not counted");
    }
  }
  return out;
};
/** boundLayers for a dry run, which changes nothing: the file is walked once for all its edits of colours, and once for all
 *  its other ones. */
function boundOnce(): BoundLayers {
  const had = new Map<boolean, Promise<readonly BoundLayer[]>>();
  return (colours, warn) => { let p = had.get(colours); if (!p) { p = boundLayers(colours, warn); had.set(colours, p); } return p; };
}

/** What follows a change of each variable of `vars`: the variables that alias it (through any chain), the local styles
 *  bound to any of those, and every layer bound to one of them or using such a style. One read of the variable and style
 *  lists and one walk of each page serve the whole list (a create table changes many variables at once), each variable
 *  keeping its own count. `warn` gets pages that could not be read. */
async function variablesImpact(vars: readonly Variable[], lookups: Lookups, graph: AliasGraph, warn: (m: string) => void, keeps?: ReadonlyArray<Set<string>>, layers: BoundLayers = boundLayers): Promise<WriteImpactCounts[]> {
  if (!vars.length) return [];
  const locals = await lookups.localVariables();
  // The aliases as the batch's earlier variable edits leave them (`graph`), else as the file has them.
  const aliasesNow = (x: Variable): string[] => { const modes = aliasesIn(graph, x); return Object.keys(modes).map((k) => modes[k]).filter((id): id is string => !!id); };
  /** One changed variable: the ids that carry its change, the styles bound to one, the layers that follow. */
  type Follow = { ids: Set<string>; styles: BaseStyle[]; nodes: Set<string> };
  const follows: Follow[] = vars.map((v, k) => {
    const ids = new Set<string>([v.id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const x of locals) if (!ids.has(x.id) && aliasesNow(x).some((id) => ids.has(id))) { ids.add(x.id); grew = true; }
    }
    return { ids, styles: [], nodes: (keeps && keeps[k]) || new Set<string>() };
  });
  // Which changed variables each variable id carries.
  const carriers = new Map<string, Follow[]>();
  for (const f of follows) for (const id of f.ids) { const at = carriers.get(id); if (at) at.push(f); else carriers.set(id, [f]); }
  const byStyle = new Map<string, Follow[]>();
  const local: BaseStyle[] = [...(await figma.getLocalPaintStylesAsync()), ...(await figma.getLocalTextStylesAsync()), ...(await figma.getLocalEffectStylesAsync()), ...(await figma.getLocalGridStylesAsync())];
  for (const st of local) {
    const hit = new Set<Follow>();
    for (const id of styleBoundIds(st)) for (const f of carriers.get(id) || []) hit.add(f);
    for (const f of hit) f.styles.push(st);
    if (hit.size) byStyle.set(st.id, [...hit]);
  }
  for (const l of await layers(vars.some((v) => v.resolvedType === "COLOR"), warn)) {
    for (const id of l.ids) for (const f of carriers.get(id) || []) f.nodes.add(l.id);
    for (const id of l.styles) for (const f of byStyle.get(id) || []) f.nodes.add(l.id);
  }
  // A style bound to several changed variables is asked for its users once.
  const users = new Map<BaseStyle, Set<string>>();
  for (const f of follows) for (const st of f.styles) {
    let u = users.get(st);
    if (!u) { u = new Set<string>(); await consumersOf(st, u, warn); users.set(st, u); }
    for (const id of u) f.nodes.add(id);
  }
  return follows.map((f) => ({ nodes: f.nodes.size, styles: f.styles.length, variables: f.ids.size - 1 }));
}
/** What follows a change of the variable `v` (variablesImpact for one). */
async function variableImpact(v: Variable, lookups: Lookups, graph: AliasGraph, warn: (m: string) => void, layers: BoundLayers): Promise<WriteImpactCounts> {
  const [counts] = await variablesImpact([v], lookups, graph, warn, undefined, layers);
  return counts || { nodes: 0, styles: 0, variables: 0 };
}

/** Record in `graph` the aliases a setVariable op leaves on `v` (a mode it sets to a value aliases nothing). */
async function projectAliases(op: WriteOp, v: Variable, lookups: Lookups, graph: AliasGraph): Promise<void> {
  let coll: VariableCollection | null = null;
  try { coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId); } catch { coll = null; }
  if (!coll) return;
  const m = modesOf(op, coll, v);
  if ("errors" in m) return;
  const modes = aliasesIn(graph, v);
  for (const x of m.modes) {
    if (typeof x.value !== "object") { modes[x.modeId] = null; continue; }
    const target = await lookups.variable(x.value.aliasOf);
    modes[x.modeId] = "ok" in target ? target.ok.id : null;
  }
}

/** The instances that follow a change of `c` (every variant's, for a component set). `locked` gets the locked ones. */
async function instancesOf(c: ComponentNode | ComponentSetNode, warn: (m: string) => void, keep?: Set<string>, locked?: Set<string>): Promise<number> {
  const mains = c.type === "COMPONENT_SET" ? c.children.filter((k): k is ComponentNode => k.type === "COMPONENT") : [c];
  let n = 0;
  for (const m of mains) {
    try { const found = await m.getInstancesAsync(); n += found.length; if (keep) for (const x of found) { keep.add(x.id); if (locked && lockedAround(x)) locked.add(x.id); } } catch (e) {
      warn("the instances of '" + m.name + "' could not be read (" + errMsg(e) + "), so they are not counted");
    }
  }
  return n;
}

/** A source an edit changes: what follows it is counted (followersOf, followersOfMany). */
export type FollowedSource = { variable: Variable } | { style: BaseStyle } | { component: ComponentNode | ComponentSetNode };

/** The layers that follow a change of one source, by id — writeImpact's own walk with the ids kept: a variable's layers
 *  (directly, through an alias or a style), a style's users, a main component's instances. For the review card's count
 *  and its Show me (figma-plugin/src/review-reads.ts). The batch's earlier alias edits are not projected here (the dry
 *  run's count does that); a page that cannot be read counts low, said by `warn`. `locked` gets the instances of a main
 *  component that are locked. */
export async function followersOf(source: FollowedSource, warn: (m: string) => void, locked?: Set<string>): Promise<Set<string>> {
  const [f] = await followersOfMany([source], warn, locked);
  return f || new Set<string>();
}

/** followersOf for many sources at once, one set per source in order: the variables among them share one read of the
 *  variable and style lists and one walk of each page (a create table's changed rows), not one per source. */
export async function followersOfMany(sources: readonly FollowedSource[], warn: (m: string) => void, locked?: Set<string>): Promise<Array<Set<string>>> {
  const out: Array<Set<string>> = [];
  const vars: Variable[] = [];
  const keeps: Array<Set<string>> = [];
  for (const source of sources) {
    const keep = new Set<string>();
    out.push(keep);
    if ("component" in source) await instancesOf(source.component, warn, keep, locked);
    else if ("style" in source) await consumersOf(source.style, keep, warn);
    else { vars.push(source.variable); keeps.push(keep); }
  }
  if (vars.length) await variablesImpact(vars, sourceLookups(), new Map(), warn, keeps);
  return out;
}

/** The main components the removal of `node` takes away (this session's: no other may go, structure.ts), and the instances
 *  of them that stay, outside the batch's `deletes`. Taking one is a source edit whatever the count, as a patch of one is. */
export async function mainsTaken(node: BaseNode, deletes: Iterable<DeleteTarget>, moves: ReadonlyMap<number, MoveTarget>, warn: (m: string) => void, locked?: Set<string>): Promise<{ mains: Array<ComponentNode | ComponentSetNode>; follows: Set<string> }> {
  const mains = mainsAmong(layerNodesDeletedWith(node, moves));
  const follows = new Set<string>();
  if (!mains.length) return { mains, follows };
  const gone = new Set<string>();
  for (const d of deletes) for (const id of layersDeletedWith(d.node, moves)) gone.add(id);
  const found = new Set<string>();
  for (const c of mains) await instancesOf(c, warn, found, locked);
  for (const id of found) {
    // An instance inside another ("I<outermost>;…") goes with the outermost one.
    const top = id.charAt(0) === "I" ? id.slice(1).split(";")[0] : id;
    if (top === undefined || !gone.has(top)) follows.add(id);
  }
  return { mains, follows };
}

/** The main component (or set) a node is, or is inside, or null: a change of it is a source edit. */
export function mainComponentOf(node: BaseNode): ComponentNode | ComponentSetNode | null {
  return componentOf(node);
}

/** The dry run's file-side half (the `writeImpact` command): for each source edit of the batch, how much follows, or
 *  why the file refuses it. Reads only; changes nothing. */
export async function writeImpact(ops: readonly WriteOp[]): Promise<WriteImpactReply> {
  const warnings: string[] = [];
  const warn = (m: string): void => { if (warnings.indexOf(m) < 0) warnings.push(m); };
  const lookups = sourceLookups();
  const steps: WriteImpactStep[] = [];
  const layers = boundOnce();
  // A patch's `font` the file lacks: refused as the write refuses it (patch.ts). A font's load changes nothing in the file.
  const loads = new Map<string, Promise<string | null>>();
  const loadFont = (f: FontName): Promise<string | null> => {
    const k = f.family + "|" + f.style;
    let p = loads.get(k);
    if (!p) { p = figma.loadFontAsync(f).then(() => null, () => "missing"); loads.set(k, p); }
    return p;
  };
  // Each count reads the aliases the batch's earlier variable edits leave (an edit that makes B alias A carries A's
  // later change to B's layers); bindings other ops add or remove are not projected.
  const graph: AliasGraph = new Map();
  // What the batch removes (its deletes, and the layers its swaps replace), as its moves leave the file: read once.
  let removed: Promise<{ deletes: Map<number, DeleteTarget>; moves: ReadonlyMap<number, MoveTarget> }> | null = null;
  const removals = (): Promise<{ deletes: Map<number, DeleteTarget>; moves: ReadonlyMap<number, MoveTarget> }> => {
    if (!removed) removed = (async () => {
      const { deletes, moves } = await resolveStructureOps(ops, (i) => changesBefore(ops, i));
      for (const [i, o] of ops.entries()) {
        const n = o.op === "replaceWithInstance" && o.nodeId ? await nodeById(o.nodeId) : null;
        if (n && n.type !== "PAGE" && n.type !== "DOCUMENT") deletes.set(i, { node: n });
      }
      return { deletes, moves };
    })();
    return removed;
  };
  for (const [index, op] of ops.entries()) {
    try {
      // A patch, a variable mode, prototype interactions (or a legacy setFill / setText) of a main component or a layer in
      // one, and a legacy createFrame / createText made inside one: its instances change too.
      const at = layerChanged(op);
      if (at !== undefined) {
        let nd: BaseNode | null = null;
        try { nd = await nodeById(at); } catch (e) {
          // Whether other layers follow it is not known: said as a source edit, as the write itself then waits.
          warn("the layer ops[" + index + "] changes could not be read (" + errMsg(e) + "), so what follows it is not counted");
          steps.push({ index, op: op.op, affects: { instances: 0 } });
          continue;
        }
        const fixed = nd && op.op === "setReactions" ? replaceProblem(nd) : nd && op.op === "annotate" ? noteProblem(nd) : null; // as the write refuses it
        if (fixed !== null) { steps.push({ index, op: op.op, problem: fixed }); continue; }
        if (nd && op.op === "annotate" && isNoted(nd, op.text)) { steps.push({ index, op: op.op, change: ALREADY_NOTED }); continue; }
        const font = nd && nd.type === "TEXT" && op.op === "patch" && isPatchSet(op.set) ? await fontProblems(nd, op.set.font, loadFont, fontsLaterAt(ops, index)(nd)) : [];
        if (font.length) { steps.push({ index, op: op.op, problem: font.join("; ") }); continue; }
        const c = nd ? componentOf(nd) : null;
        if (!nd || !c) continue; // not a source: an ordinary layer (or no node, which the write itself reports)
        const lib = libraryComponentProblem(nd);
        steps.push(lib ? { index, op: op.op, problem: lib } : { index, op: op.op, affects: { instances: await instancesOf(c, warn) } });
        continue;
      }
      // A move into, out of or within a main component, or a delete or a swap inside one, changes its instances
      // (structure.ts movedComponents, componentHolding): a source edit. Both components of a move count, each instance
      // once. So is a delete or a swap that takes a main component (mainsTaken).
      if (op.op === "move" || op.op === "delete" || op.op === "replaceWithInstance") {
        let nd: BaseNode | null = null, pd: BaseNode | null = null;
        try { nd = op.nodeId ? await nodeById(op.nodeId) : null; pd = op.op === "move" && op.parentId ? await nodeById(op.parentId) : null; } catch { nd = null; }
        if (!nd || nd.type === "PAGE" || nd.type === "DOCUMENT") continue;
        // A swap of anything but a frame or a group is refused (swaps.ts): it changes nothing.
        if (op.op === "replaceWithInstance" && nd.type !== "FRAME" && nd.type !== "GROUP") continue;
        const mains = op.op === "move" ? (pd ? movedComponents({ node: nd, parent: pd }) : []) : [componentHolding(nd.parent)].filter((c): c is ComponentNode => c !== null);
        const keep = new Set<string>();
        for (const c of mains) await instancesOf(c, warn, keep);
        let taken = 0;
        if (op.op !== "move") {
          const { deletes, moves } = await removals();
          const target = deletes.get(index);
          if (target) {
            const o = await mainsTaken(target.node, deletes.values(), moves, warn);
            taken = o.mains.length;
            for (const id of o.follows) keep.add(id);
          }
        }
        if (!mains.length && !taken) continue;
        steps.push({ index, op: op.op, affects: { instances: keep.size } });
        continue;
      }
      if (op.op === "setVariable" && op.variable) {
        const found = await lookups.variable(op.variable);
        if ("error" in found) { steps.push({ index, op: op.op, problem: found.error }); continue; }
        steps.push({ index, op: op.op, affects: await variableImpact(found.ok, lookups, graph, warn, layers) });
        await projectAliases(op, found.ok, lookups, graph);
        continue;
      }
      if (op.op === "setStyle" && op.style) {
        const kind = isStyleSet(op.set) ? checkStyleSet(op.set).summary.kind : null;
        const found = await lookups.style(op.style, kind);
        if ("error" in found) { steps.push({ index, op: op.op, problem: found.error }); continue; }
        const nodes = new Set<string>();
        await consumersOf(found.ok, nodes, warn);
        steps.push({ index, op: op.op, affects: { nodes: nodes.size } });
      }
    } catch (e) {
      steps.push({ index, op: op.op, problem: "could not be counted: " + errMsg(e) });
    }
  }
  return warnings.length ? { steps, warnings } : { steps };
}

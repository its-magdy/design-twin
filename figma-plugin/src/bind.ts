// Binding a createTree spec's raw values to the file (writes: createTree with `bind: true`; docs/write-plane-spec.md,
// "From an existing app to Figma" step 3). The matching itself is pure and lives in bridge/src/bind-values.ts; this module
// gathers what it matches against — the file's local colour and number variables, each by its collection's default mode
// (an alias followed through the file, a library variable it reaches included), their scopes, the file's local text
// styles, and what the create tables earlier in the batch make or change (creates.ts: their rows' default-mode values,
// a new name only when nothing else is called that) — and runs it on each `bind: true` spec, BEFORE the batch's names
// resolve (tree.ts resolveTreeOps) and before a keyed re-send compares the spec with its last one (keyed.ts), so a
// re-send binds the same way and only a real change shows. A variable or style is named by its name whenever that name
// is its alone (in the file and the batch's tables; tree-refs.ts finds one the batch makes in the batch's plan), else
// by its id: so one the batch makes is named the same on the send that makes it and on every re-send after, when the
// file has it (a keyed re-send of a seed-and-capture batch is unchanged).
//
// It reads only, and it adds no Figma call to the build (binding uses the fields a spec could carry anyway), so the batch
// stays one Undo step and all-or-nothing, as every createTree is.
import type { WriteImpactStep, WriteOp } from "../../bridge/src/commands.ts";
import { bindCounts, bindPaint, bindSpec, canonicalHex, textStyleEntry, type BindEffectStyle, type BindOutcome, type BindPaint, type BindPaintStyle, type BindTable, type BindTextStyle, type BindVariable } from "../../bridge/src/bind-values.ts";
import type { EffectSpec } from "../../bridge/src/tree-spec.ts";
import { formatHex } from "../../bridge/src/hex-color.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import type { TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import type { CreateResolution, CreateTarget } from "./creates";

/** A `bind: true` createTree op's spec as it is built (bound), and what the binding did. */
export interface BoundSpec { spec: TreeNodeSpec; outcome: BindOutcome }

/** The ops of a batch that ask for binding (a valid spec only: an invalid one is refused by resolveTreeOps as before). */
const bindsOf = (ops: readonly WriteOp[]): Array<[number, TreeNodeSpec]> => {
  const out: Array<[number, TreeNodeSpec]> = [];
  ops.forEach((op, i) => {
    if (op.op !== "createTree" || op.bind !== true) return;
    const c = checkTree(op.tree);
    if (!c.problems.length && c.expanded) out.push([i, c.expanded]);
  });
  return out;
};

/** Each `bind: true` createTree spec of `ops`, bound against the file and what `creates` (the batch's create tables,
 *  resolved) makes. Reads only. */
export async function bindTreeOps(ops: readonly WriteOp[], creates: CreateResolution | null): Promise<Map<number, BoundSpec>> {
  const out = new Map<number, BoundSpec>();
  const todo = bindsOf(ops);
  if (!todo.length) return out;
  const table = await bindTable(creates, ops);
  for (const [i, spec] of todo) {
    const b = bindSpec(spec, table);
    // A bound spec the check would refuse (a binding that clashes with a reference the spec gives itself) is never sent
    // on: the spec is built as written, nothing bound, so the dry run and the write agree.
    out.set(i, checkTree(b.spec).problems.length ? { spec, outcome: { bound: 0, ambiguous: { count: 0, samples: [] }, styles: { count: 0, samples: [] } } } : b);
  }
  return out;
}

/** The dry run's half of binding (the `writeImpact` command): for each `bind: true` createTree, what the file would bind,
 *  instance and leave raw. Reads only. */
export async function bindImpact(ops: readonly WriteOp[], creates: CreateResolution | null): Promise<WriteImpactStep[]> {
  const steps: WriteImpactStep[] = [];
  for (const [index, b] of await bindTreeOps(ops, creates)) {
    const { summary } = checkTree(b.spec);
    steps.push({ index, op: "createTree", bind: bindCounts(b.outcome, summary.instances, summary.unbound) });
  }
  return steps;
}

const getF = (o: object, k: string): unknown => Reflect.get(o, k);
/** The id a value aliases, or null. */
function aliasId(x: unknown): string | null {
  if (!x || typeof x !== "object" || getF(x, "type") !== "VARIABLE_ALIAS") return null;
  const id = getF(x, "id");
  return typeof id === "string" ? id : null;
}
/** A Figma colour (0–1 channels) as the read's hex. */
function hexOfRgba(x: unknown): string | null {
  if (!x || typeof x !== "object") return null;
  const r = getF(x, "r"), g = getF(x, "g"), b = getF(x, "b"), a = getF(x, "a");
  if (typeof r !== "number" || typeof g !== "number" || typeof b !== "number") return null;
  return formatHex({ r: r * 255, g: g * 255, b: b * 255, a: typeof a === "number" ? a : 1 });
}

/** What the table holds for one variable value in its default mode: its own value, or the id it aliases. */
function entryOf(ref: string, name: string, type: VariableResolvedDataType, x: unknown, scopes: readonly string[], candidate: boolean): BindVariable | null {
  const base: BindVariable = candidate ? { ref, name, scopes } : { ref, name, scopes, candidate: false };
  const to = aliasId(x);
  if (to !== null) return { ...base, aliasOf: to };
  if (type === "COLOR") { const hex = hexOfRgba(x); return hex === null ? null : { ...base, value: hex }; }
  return typeof x === "number" ? { ...base, value: x } : null;
}

/** The table the binder matches against: the file's, with the batch's create tables laid over it. */
async function bindTable(creates: CreateResolution | null, ops: readonly WriteOp[]): Promise<BindTable> {
  const colors = new Map<string, BindVariable>();
  const numbers = new Map<string, BindVariable>();
  const listFor = (t: VariableResolvedDataType): Map<string, BindVariable> | null => (t === "COLOR" ? colors : t === "FLOAT" ? numbers : null);
  const defaults = new Map<string, string>();
  const defaultModeOf = async (collectionId: string): Promise<string | null> => {
    const known = defaults.get(collectionId);
    if (known !== undefined) return known;
    let c: VariableCollection | null = null;
    try { c = await figma.variables.getVariableCollectionByIdAsync(collectionId); } catch { c = null; }
    if (!c) return null;
    defaults.set(collectionId, c.defaultModeId);
    return c.defaultModeId;
  };
  for (const c of await figma.variables.getLocalVariableCollectionsAsync()) defaults.set(c.id, c.defaultModeId);
  const locals = await figma.variables.getLocalVariablesAsync();
  const pending: string[] = [];
  const add = async (v: Variable, candidate: boolean): Promise<void> => {
    const list = listFor(v.resolvedType);
    if (!list || list.has(v.id)) return;
    const mode = await defaultModeOf(v.variableCollectionId);
    if (mode === null) return;
    const e = entryOf(v.id, v.name, v.resolvedType, v.valuesByMode[mode], v.scopes, candidate);
    if (!e) return;
    list.set(v.id, e);
    if (e.aliasOf !== undefined) pending.push(e.aliasOf);
  };
  for (const v of locals) await add(v, !v.remote && !readsAsRef(v.name, "VariableID:"));

  // ---- the batch's create tables: a row's value in its collection's default mode replaces what the file holds
  const localNames = new Map<string, number>();
  for (const v of locals) localNames.set(v.name, (localNames.get(v.name) || 0) + 1);
  const targets: CreateTarget[] = creates ? [...creates.targets.values()] : [];
  const plannedNames = new Map<string, number>();
  for (const t of targets) if (t.kind === "variables") for (const r of t.rows) if (!r.existing) plannedNames.set(r.name, (plannedNames.get(r.name) || 0) + 1);
  for (const t of targets) {
    if (t.kind !== "variables") continue;
    const coll = t.collection;
    const j = coll ? t.modes.findIndex((m) => m.modeId === coll.defaultModeId) : 0;
    for (const r of t.rows) {
      const list = listFor(r.type);
      if (!list) continue;
      // a new variable in a collection whose default mode the table leaves out takes its first value there
      const cell = j >= 0 ? r.values[j] : r.existing ? undefined : r.values[0];
      const at = j >= 0 ? j : 0;
      if (cell === undefined) continue;
      // A new name that reads as an id or a key is left out altogether (as its ref it could even stand for another
      // variable's id in this table).
      if (!r.existing && readsAsRef(r.name, "VariableID:")) continue;
      const ref = r.existing ? r.existing.id : r.name;
      // A new name the file or another table also has would match several things once the batch runs: never bound to.
      const unique = (r.existing !== null || (!localNames.get(r.name) && plannedNames.get(r.name) === 1)) && !readsAsRef(r.name, "VariableID:");
      const scopes = r.existing ? r.existing.scopes : ["ALL_SCOPES"];
      const base: BindVariable = unique ? { ref, name: r.name, scopes } : { ref, name: r.name, scopes, candidate: false };
      let e: BindVariable | null = null;
      if (typeof cell === "object") {
        const target = r.targets[at];
        // (an alias of a new row whose name reads as a ref: no value here, never bound)
        if (target && "row" in target) e = target.row.existing ? { ...base, aliasOf: target.row.existing.id } : readsAsRef(target.row.name, "VariableID:") ? null : { ...base, aliasOf: target.row.name };
        else if (target && creates) {
          const v = creates.refs.variables.get(target.ref);
          if (v) { e = { ...base, aliasOf: v.id }; pending.push(v.id); }
        }
      } else if (r.type === "COLOR") {
        const hex = canonicalHex(cell);
        if (hex !== null) e = { ...base, value: hex };
      } else if (typeof cell === "number") e = { ...base, value: cell };
      if (e) list.set(ref, e);
      else list.delete(ref);
    }
  }
  // A local variable whose name is its alone is named by it (the form a new one has: the same before and after it is made).
  const named = new Map<string, string>();
  for (const v of locals) if (!v.remote && byName(v.name, "VariableID:", localNames.get(v.name), plannedNames.get(v.name))) named.set(v.id, v.name);
  // ---- the variables an alias reaches outside the local ones (a library's): followed, never bound to themselves
  for (let hops = 0; pending.length && hops < 200; hops++) {
    const id = pending.shift();
    if (id === undefined || colors.has(id) || numbers.has(id)) continue;
    let v: Variable | null = null;
    try { v = await figma.variables.getVariableByIdAsync(id); } catch { v = null; }
    if (v) await add(v, false);
  }

  // ---- text styles: the file's, then what a createStyles table makes or changes
  const styles = new Map<string, BindTextStyle>();
  // A style with variable-font axis values (fontName.variationSettings) draws differently from a text with none, and a
  // captured text with axes is never bound: such a style is never matched.
  const hasAxes = (st: TextStyle): boolean => {
    const vs = getF(st.fontName, "variationSettings");
    return !!vs && typeof vs === "object" && Object.keys(vs).length > 0;
  };
  // A batch that changes a variable (a setVariable, or a create table row for one the file has) may change what a style
  // bound to variables shows, after the values read here: then a style with a bound field is never matched.
  const changesVariables = ops.some((o) => o.op === "setVariable") || targets.some((t) => t.kind === "variables" && t.rows.some((r) => r.existing !== null));
  const boundFields = (st: TextStyle): boolean => {
    const bv = getF(st, "boundVariables");
    return !!bv && typeof bv === "object" && Object.keys(bv).some((k) => getF(bv, k) !== undefined && getF(bv, k) !== null);
  };
  const steady = (st: TextStyle): boolean => !changesVariables || !boundFields(st);
  // A captured text has no paragraph settings (the tree spec writes none): a style with an indent, paragraph or list
  // spacing, or a leading trim would add them, so it is never matched.
  const plainParagraph = (st: TextStyle): boolean =>
    !hasAxes(st) && !st.paragraphIndent && !st.paragraphSpacing && !st.listSpacing && (st.leadingTrim === undefined || st.leadingTrim === "NONE");
  const fileStyles = await figma.getLocalTextStylesAsync();
  const styleNames = new Map<string, number>();
  for (const st of fileStyles) {
    styleNames.set(st.name, (styleNames.get(st.name) || 0) + 1);
    // every field a style has in Figma; one that cannot be read leaves the style out (it is never matched half-known)
    if (!st.fontName || typeof st.fontSize !== "number" || !st.lineHeight || !st.letterSpacing || typeof st.textCase !== "string" || typeof st.textDecoration !== "string") continue;
    if (readsAsRef(st.name, "S:") || !plainParagraph(st) || !steady(st)) continue;
    styles.set(st.id, textStyleEntry(st.id, st.name, {
      family: st.fontName.family, style: st.fontName.style, size: st.fontSize,
      lineHeight: st.lineHeight, letterSpacing: st.letterSpacing, textCase: st.textCase, textDecoration: st.textDecoration,
    }));
  }
  const plannedStyles = new Map<string, number>();
  for (const t of targets) if (t.kind === "styles") for (const s of t.rows) if (s.row.kind === "text" && !s.existing) plannedStyles.set(s.row.name, (plannedStyles.get(s.row.name) || 0) + 1);
  for (const t of targets) {
    if (t.kind !== "styles") continue;
    for (const s of t.rows) {
      if (s.row.kind !== "text") continue;
      const set = s.row.set;
      // a name that reads as an id or a key: never bound to (a new one left out, an existing one taken out by its id)
      if (readsAsRef(s.row.name, "S:")) { if (s.existing) styles.delete(s.existing.id); continue; }
      const ref = s.existing ? s.existing.id : s.row.name;
      // A field bound to a variable shows the variable's value, which the table may be changing: such a style is left out.
      const tokens = set.tokens || {};
      const boundAny = Object.keys(tokens).some((k) => Reflect.get(tokens, k) !== undefined && Reflect.get(tokens, k) !== null);
      const unique = s.existing !== null || (!styleNames.get(s.row.name) && plannedStyles.get(s.row.name) === 1);
      if (boundAny || !unique) { styles.delete(ref); continue; }
      const was = s.existing && s.existing.type === "TEXT" ? s.existing : null;
      // its paragraph settings once the row has run: the row's paragraph spacing and indent, else the style's own (list
      // spacing and leading trim a table cannot set)
      const paraSpacing = set.paragraphSpacing !== undefined ? set.paragraphSpacing : was ? was.paragraphSpacing : 0;
      const paraIndent = set.paragraphIndent !== undefined ? set.paragraphIndent : was ? was.paragraphIndent : 0;
      const restPlain = !was || (steady(was) && !hasAxes(was) && !was.listSpacing && (was.leadingTrim === undefined || was.leadingTrim === "NONE"));
      if (paraSpacing || paraIndent || !restPlain) { styles.delete(ref); continue; }
      const lh = set.lineHeight;
      const ls = set.letterSpacing;
      styles.set(ref, textStyleEntry(ref, s.row.name, {
        family: set.font !== undefined ? set.font : was ? was.fontName.family : "Inter",
        style: set.weight !== undefined ? set.weight : was ? was.fontName.style : "Regular",
        size: set.size !== undefined ? set.size : was ? was.fontSize : 12,
        lineHeight: lh ? (lh.unit === "auto" || lh.value === undefined ? { unit: "AUTO" } : { unit: lh.unit === "px" ? "PIXELS" : "PERCENT", value: lh.value }) : was ? was.lineHeight : { unit: "AUTO" },
        letterSpacing: ls ? { unit: ls.unit === "px" ? "PIXELS" : "PERCENT", value: ls.value } : was ? was.letterSpacing : { unit: "PERCENT", value: 0 },
        textCase: set.case !== undefined ? set.case : was ? was.textCase : "ORIGINAL",
        textDecoration: set.decoration !== undefined ? set.decoration : was ? was.textDecoration : "NONE",
      }));
    }
  }
  for (const st of fileStyles) if (byName(st.name, "S:", styleNames.get(st.name), plannedStyles.get(st.name))) named.set(st.id, st.name);
  // ---- what a source edit of the batch changes (setVariable, setStyle, wherever it stands: the screen shows the value
  // the batch leaves): never bound to, and a variable aliasing a changed one, its value then unknown here, neither
  const editedVars = new Set<string>(), editedStyles = new Set<string>();
  for (const o of ops) {
    if (o.op === "setVariable" && typeof o.variable === "string") editedVars.add(o.variable);
    if (o.op === "setStyle" && typeof o.style === "string") editedStyles.add(o.style);
  }
  if (editedVars.size) {
    const drop = (ref: string): void => { colors.delete(ref); numbers.delete(ref); };
    for (const v of locals) if (editedVars.has(v.id) || editedVars.has(v.name) || editedVars.has(v.key)) drop(v.id);
    editedVars.forEach(drop);
  }
  if (editedStyles.size) {
    for (const st of fileStyles) if (editedStyles.has(st.id) || editedStyles.has(st.name) || editedStyles.has(st.key)) styles.delete(st.id);
    editedStyles.forEach((ref) => { styles.delete(ref); });
  }
  // ---- paint and effect styles: the file's, then what a createStyles table makes or changes
  const paintStyles = new Map<string, BindPaintStyle>();
  const effectStyles = new Map<string, BindEffectStyle>();
  const filePaints = await figma.getLocalPaintStylesAsync();
  const fileEffects = await figma.getLocalEffectStylesAsync();
  const kindNames = (list: readonly BaseStyle[]): Map<string, number> => { const m = new Map<string, number>(); for (const st of list) m.set(st.name, (m.get(st.name) || 0) + 1); return m; };
  const paintNames = kindNames(filePaints), effectNames = kindNames(fileEffects);
  for (const st of filePaints) {
    const paints = stylePaints(st.paints);
    if (paints && !readsAsRef(st.name, "S:")) paintStyles.set(st.id, { ref: st.id, name: st.name, paints });
  }
  for (const st of fileEffects) {
    const effects = styleEffects(st.effects);
    if (effects && !readsAsRef(st.name, "S:")) effectStyles.set(st.id, { ref: st.id, name: st.name, effects });
  }
  const plannedKind = (kind: "paint" | "effect"): Map<string, number> => {
    const m = new Map<string, number>();
    for (const t of targets) if (t.kind === "styles") for (const r of t.rows) if (r.row.kind === kind && !r.existing) m.set(r.row.name, (m.get(r.row.name) || 0) + 1);
    return m;
  };
  const plannedPaints = plannedKind("paint"), plannedEffects = plannedKind("effect");
  for (const t of targets) {
    if (t.kind !== "styles") continue;
    for (const r of t.rows) {
      const kind = r.row.kind;
      if (kind === "text") continue;
      const set = r.row.set;
      const ref = r.existing ? r.existing.id : r.row.name;
      const fileCount = kind === "paint" ? paintNames : effectNames;
      const plannedCount = kind === "paint" ? plannedPaints : plannedEffects;
      const unique = r.existing !== null || (!fileCount.get(r.row.name) && plannedCount.get(r.row.name) === 1);
      // Once the row has run: its paints or effects (the style's own when it gives none). One bound to a variable, a
      // name that reads as a ref, or a name that would match several styles: never bound to.
      if (kind === "paint") {
        const was = r.existing && r.existing.type === "PAINT" ? paintStyles.get(r.existing.id) : undefined;
        paintStyles.delete(ref);
        const paints = set.paints !== undefined ? specPaints(set.paints) : was ? was.paints : null;
        if (paints && unique && !readsAsRef(r.row.name, "S:")) paintStyles.set(ref, { ref, name: r.row.name, paints });
      } else {
        effectStyles.delete(ref);
        const was = r.existing && r.existing.type === "EFFECT" ? r.existing : null;
        const effects = set.effects !== undefined ? (set.effects.some((e) => e.tokens !== undefined) ? null : set.effects) : was ? styleEffects(was.effects) : null;
        if (effects && unique && !readsAsRef(r.row.name, "S:")) effectStyles.set(ref, { ref, name: r.row.name, effects });
      }
    }
  }
  for (const st of filePaints) if (byName(st.name, "S:", paintNames.get(st.name), plannedPaints.get(st.name))) named.set(st.id, st.name);
  for (const st of fileEffects) if (byName(st.name, "S:", effectNames.get(st.name), plannedEffects.get(st.name))) named.set(st.id, st.name);
  if (editedStyles.size) {
    for (const st of [...filePaints, ...fileEffects]) if (editedStyles.has(st.id) || editedStyles.has(st.name) || editedStyles.has(st.key)) { paintStyles.delete(st.id); effectStyles.delete(st.id); }
    editedStyles.forEach((ref) => { paintStyles.delete(ref); effectStyles.delete(ref); });
  }
  const out = (ref: string): string => { const n = named.get(ref); return n === undefined ? ref : n; };
  const renamed = (e: BindVariable): BindVariable => (e.aliasOf === undefined ? { ...e, ref: out(e.ref) } : { ...e, ref: out(e.ref), aliasOf: out(e.aliasOf) });
  return {
    colors: [...colors.values()].map(renamed),
    numbers: [...numbers.values()].map(renamed),
    textStyles: [...styles.values()].map((s) => ({ ...s, ref: out(s.ref) })),
    paintStyles: [...paintStyles.values()].map((s) => ({ ...s, ref: out(s.ref) })),
    effectStyles: [...effectStyles.values()].map((s) => ({ ...s, ref: out(s.ref) })),
  };
}

/** A paint style's paints as the binder compares them, or null when it can never equal a spec's paints: none, one that
 *  is not a visible plain solid (an image, a gradient, a video, a pattern; a hidden paint or a blend mode), or one bound to
 *  a variable (what it shows is the variable's, which the variable bind decides). An image paint in particular cannot be
 *  compared exactly with a spec's (its bytes, scale and crop), so a style holding one is never matched. */
function stylePaints(list: ReadonlyArray<Paint>): BindPaint[] | null {
  if (!list.length) return null;
  const out: BindPaint[] = [];
  for (const p of list) {
    if (p.type !== "SOLID" || p.visible === false || (p.blendMode !== undefined && p.blendMode !== "NORMAL")) return null;
    const bv = getF(p, "boundVariables");
    if (bv && typeof bv === "object" && Object.keys(bv).some((k) => getF(bv, k))) return null;
    const hex = hexOfRgba({ r: p.color.r, g: p.color.g, b: p.color.b, a: 1 });
    if (hex === null) return null;
    out.push({ color: hex, alpha: p.opacity === undefined ? 1 : p.opacity });
  }
  return out;
}
/** A createStyles row's paints (a spec's), or null when one is not a plain solid or names a variable. */
function specPaints(list: ReadonlyArray<{ type: string; color?: string; opacity?: number; tokens?: unknown }>): BindPaint[] | null {
  if (!list.length) return null;
  const out: BindPaint[] = [];
  for (const p of list) {
    if (p.type !== "solid" || p.tokens !== undefined) return null;
    const b = bindPaint(p.color, p.opacity);
    if (!b) return null;
    out.push(b);
  }
  return out;
}
/** An effect style's effects as a spec writes them, or null when it can never equal a spec's: none, or one hidden, bound
 *  to a variable, blended, progressive, or of a kind a spec cannot write (noise, texture, glass, a shader). */
function styleEffects(list: ReadonlyArray<Effect>): EffectSpec[] | null {
  if (!list.length) return null;
  const out: EffectSpec[] = [];
  for (const e of list) {
    if (e.visible === false) return null;
    const bv = getF(e, "boundVariables");
    if (bv && typeof bv === "object" && Object.keys(bv).some((k) => getF(bv, k))) return null;
    if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
      if (e.blendMode !== undefined && e.blendMode !== "NORMAL") return null;
      const color = hexOfRgba(e.color);
      if (color === null) return null;
      const base = { color, offset: { x: e.offset.x, y: e.offset.y }, radius: e.radius, spread: e.spread === undefined ? 0 : e.spread };
      out.push(e.type === "DROP_SHADOW" ? { type: "drop_shadow", ...base, ...(e.showShadowBehindNode === true ? { behindNode: true as const } : {}) } : { type: "inner_shadow", ...base });
    } else if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") {
      if (getF(e, "blurType") !== undefined && getF(e, "blurType") !== "NORMAL") return null;
      out.push({ type: e.type === "LAYER_BLUR" ? "layer_blur" : "background_blur", radius: e.radius });
    } else return null;
  }
  return out;
}

/** A local variable or style is named by its name when the name resolves to it alone (tree-refs.ts): no other local one
 *  has it (`inFile` 1), no create table of the batch makes one (`planned`), and it reads as neither an id (`idPrefix`)
 *  nor a 40-hex key. */
function byName(name: string, idPrefix: string, inFile: number | undefined, planned: number | undefined): boolean {
  return inFile === 1 && !planned && !readsAsRef(name, idPrefix);
}
/** A name the resolver would read as an id (`idPrefix`) or a 40-hex key, not as a name: a variable or style called that
 *  is never bound to (named, it could resolve to another one, or to a library's), new or not, so a re-send stays raw too. */
function readsAsRef(name: string, idPrefix: string): boolean {
  return name.indexOf(idPrefix) === 0 || /^[0-9a-f]{40}$/i.test(name);
}

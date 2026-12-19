// Design-system references in a tree spec or a patch (docs/write-plane-spec.md decisions 5, 14, 15): what a createTree
// spec names — a component with property values, a variable, a text style — and what a patch names — a variable, a text
// style — resolved against the file before the batch runs, the same way for both.
//
// The spec's shape has been checked (bridge/src/tree-spec.ts). This module answers what only the file can: does each
// name match exactly one thing, is it the right kind (a colour variable for a paint, a number one for a spacing), do
// an instance's property names and values exist on its component. Every use is looked at, so the refusal lists every
// bad name at once, each with up to three candidates. Resolving runs in two steps:
//
//   resolveRefs   reads the file only: local components, variables and text styles by exact name, key or id, and a
//                 library variable by name (figma.teamLibrary lists those). A reference the file does not have yet
//                 but a library does becomes an import, not run here.
//   imports       runs those imports. Importing is a write that cannot be put back, so writes.ts calls it only once
//                 the whole batch resolved, with "Allow edits" still on, right before the first op.
//
// A new variable or text style a create op earlier in the batch makes (batch-plan.ts) is found by its name too: it
// resolves like an import, later — once the create op has run — and a variable's type is checked now, from its row.
//
// A key is accepted as exact (a component's, variable's or style's 40-hex `key`, as the read writes it); a key the file
// does not have is imported from an enabled library. A component or text style is found by NAME only in this file (the
// Plugin API lists no library components or styles), so a library one is named by its key.
//
// Plugin API facts this leans on (@figma/plugin-typings):
//   * Under documentAccess "dynamic-page" a page must be loaded (loadAsync) before findAllWithCriteria walks it.
//   * componentPropertyDefinitions throws on a variant (a COMPONENT inside a COMPONENT_SET): read the set's. A TEXT,
//     BOOLEAN or INSTANCE_SWAP property's key carries a "#id" suffix; a VARIANT property's key is its bare name.
//   * importComponentByKeyAsync / importComponentSetByKeyAsync / importStyleByKeyAsync /
//     figma.variables.importVariableByKeyAsync reject for a key no enabled library publishes.
import { matchByName, nearestNames, quoteList } from "../../bridge/src/name-match.ts";
import type { PatchSet } from "../../bridge/src/patch-spec.ts";
import { nodeKind, type TreeNodeSpec, type TreeRun } from "../../bridge/src/tree-spec.ts";
import type { OpProblem } from "./write-batch";
import { plannedComponent, plannedStyles, plannedVariables, plannedWhere, type Planned } from "./batch-plan";
import { componentRootOf, propDefComponents, propDefsOf } from "../../bridge/src/component-spec.ts";
import { valueProps } from "../../bridge/src/tree-diff.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import type { WriteImpactStep, WriteOp } from "../../bridge/src/commands.ts";
import { inDocument, nodeById, noNode } from "./node-lookup";
import { effectUses } from "./effect-of";

/** What a node of a spec resolved to, for the build. */
export interface ResolvedRefs {
  /** an INSTANCE node → the component to instantiate and its property values keyed as setProperties takes them */
  instances: Map<TreeNodeSpec, { main: ComponentNode; props: Record<string, string | boolean> }>;
  /** a variable reference → the variable */
  variables: Map<string, Variable>;
  /** a text style reference → the style */
  textStyles: Map<string, TextStyle>;
  /** a paint style reference (`styles.fill`, `styles.stroke`) → the style */
  paintStyles: Map<string, PaintStyle>;
  /** an effect style reference (`styles.effect`) → the style */
  effectStyles: Map<string, EffectStyle>;
  /** a component a component root's swap property names (its default, a suggestion) → the component or set */
  components: Map<string, ComponentNode | ComponentSetNode>;
}
/** An empty resolution. */
export const noRefs = (): ResolvedRefs => ({ instances: new Map(), variables: new Map(), textStyles: new Map(), paintStyles: new Map(), effectStyles: new Map(), components: new Map() });

/** One place a spec or a patch names something, with what it needs. */
export interface Use {
  index: number;
  /** the op that names it (createTree, patch), for the refusal */
  op: string;
  path: string;
  kind: "component" | "variable" | "textStyle" | "paintStyle" | "effectStyle";
  ref: string;
  /** a variable: the type the field takes */
  type?: VariableResolvedDataType;
  /** a component: the node that names it (an instance), or none for a swap property's default or suggestion */
  node?: TreeNodeSpec;
  /** a component a swap property only suggests (never its default): just its key is kept */
  suggestion?: true;
  /** a component a swap property shows by default (its id is kept) */
  swapDefault?: true;
}

/** A key as Figma writes one: 40 hex digits. */
export const isKey = (ref: string): boolean => /^[0-9a-f]{40}$/i.test(ref);

/** Every reference `spec` makes, with its path (as checkTree names it: `labels` holds the path the agent wrote for a node
 *  a fragment or a row table made). A copy's references are its patches' (clones.ts cloneUses). */
function usesOf(index: number, s: TreeNodeSpec, at: string, out: Use[], labels: ReadonlyMap<object, string>): Use[] {
  const kind = nodeKind(s);
  const lab = labels.get(s);
  const path = lab !== undefined ? lab : at;
  if (kind === "CLONE") return out;
  const op = "createTree";
  if (kind === "INSTANCE" && s.component !== undefined) out.push({ index, op, path: path + ".component", kind: "component", ref: s.component, node: s });
  // A component root's swap properties: the components they show and suggest.
  if (at === "tree" && componentRootOf(s)) {
    const defaults = new Set<string>();
    for (const [, d] of propDefsOf(s)) if (d.type === "INSTANCE_SWAP" && typeof d.default === "string") defaults.add(d.default);
    for (const ref of propDefComponents(s)) {
      const u: Use = { index, op, path: path + ".props", kind: "component", ref };
      if (defaults.has(ref)) u.swapDefault = true; else u.suggestion = true;
      out.push(u);
    }
  }
  if (kind === "TEXT" && s.styles && s.styles.text !== undefined) out.push({ index, op, path: path + ".styles.text", kind: "textStyle", ref: s.styles.text });
  if (kind === "TEXT" && s.runs) out.push(...runUses(index, op, path, s.runs));
  out.push(...paintStyleUses(index, op, path, s.styles));
  out.push(...effectUses(index, op, path, s.effects));
  (s.fills || []).forEach((f, i) => { if (f.type !== "image" && f.tokens) out.push({ index, op, path: path + ".fills[" + i + "].tokens.color", kind: "variable", ref: f.tokens.color, type: "COLOR" }); });
  const t = s.tokens || {};
  for (const k of Object.keys(t) as Array<keyof typeof t>) {
    const v = t[k];
    if (v === undefined) continue;
    const names = typeof v === "string" ? [v] : v;
    const type: VariableResolvedDataType = k === "fills" || k === "strokes" || k === "color" ? "COLOR" : "FLOAT";
    // `tokens.fills` beside `fills` repeats what the paints name (checkTree made sure): resolved once, from the paints.
    if (k === "fills" && s.fills) continue;
    names.forEach((ref, i) => out.push({ index, op, path: path + ".tokens." + k + (names.length > 1 ? "[" + i + "]" : ""), kind: "variable", ref, type }));
  }
  (s.children || []).forEach((c, i) => usesOf(index, c, path + ".children[" + i + "]", out, labels));
  return out;
}

/** Every reference the createTree specs of a batch make (`specs`: op index → the spec as built, and its paths). */
export function treeUses(specs: ReadonlyMap<number, { spec: TreeNodeSpec; labels: ReadonlyMap<object, string> }>): Use[] {
  const uses: Use[] = [];
  for (const [index, { spec, labels }] of specs) usesOf(index, spec, "tree", uses, labels);
  return uses;
}

/** The paint and effect styles a node's `styles` names (`styles.fill`, `styles.stroke`, `styles.effect`), at
 *  `path`.styles.<k>. */
function paintStyleUses(index: number, op: string, path: string, styles: { fill?: string; stroke?: string; effect?: string } | undefined): Use[] {
  const out: Use[] = [];
  for (const k of ["fill", "stroke", "effect"] as const) {
    const ref = styles && styles[k];
    if (ref !== undefined) out.push({ index, op, path: path + ".styles." + k, kind: k === "effect" ? "effectStyle" : "paintStyle", ref });
  }
  return out;
}

/** Every reference a text's runs make (#186): each run's text style and colour variable, at `path`.runs[i]. */
export function runUses(index: number, op: string, path: string, runs: readonly TreeRun[]): Use[] {
  const out: Use[] = [];
  runs.forEach((r, i) => {
    const at = path + ".runs[" + i + "]";
    if (r.textStyle !== undefined) out.push({ index, op, path: at + ".textStyle", kind: "textStyle", ref: r.textStyle });
    const fills = r.tokens && r.tokens.fills;
    const ref = typeof fills === "string" ? fills : Array.isArray(fills) ? fills[0] : undefined;
    if (ref !== undefined) out.push({ index, op, path: at + ".tokens.fills", kind: "variable", ref, type: "COLOR" });
  });
  return out;
}

/** Every reference patch op `index` makes: its paints' variables, its `tokens` (a `null` unbinds, naming nothing) and
 *  its text style. Paths read as checkPatch writes them (`set.fills[0].tokens.color`). */
export function patchUses(index: number, set: PatchSet): Use[] {
  const out: Use[] = [];
  const op = "patch";
  (set.fills || []).forEach((f, i) => { if (f.type !== "image" && f.tokens) out.push({ index, op, path: "set.fills[" + i + "].tokens.color", kind: "variable", ref: f.tokens.color, type: "COLOR" }); });
  const t = set.tokens || {};
  for (const k of Object.keys(t) as Array<keyof typeof t>) {
    const v = t[k];
    if (v === undefined || v === null) continue;
    // As in a tree spec: `tokens.fills` beside `fills` repeats what the paints name, so it is resolved once, from them.
    if (k === "fills" && set.fills) continue;
    const names = typeof v === "string" ? [v] : v;
    const type: VariableResolvedDataType = k === "fills" || k === "strokes" ? "COLOR" : "FLOAT";
    names.forEach((ref, i) => out.push({ index, op, path: "set.tokens." + k + (names.length > 1 ? "[" + i + "]" : ""), kind: "variable", ref, type }));
  }
  if (set.styles && set.styles.text !== undefined) out.push({ index, op, path: "set.styles.text", kind: "textStyle", ref: set.styles.text });
  out.push(...paintStyleUses(index, op, "set", set.styles));
  out.push(...effectUses(index, op, "set", set.effects));
  if (set.runs) out.push(...runUses(index, op, "set", set.runs));
  return out;
}

/** A name that resolved, or why it did not. `later` = a key the file does not have, to import; it calls `allowed`
 *  before each import it runs (a component key may take two: a component, then a component set). `local`: no import,
 *  but a name a create op of the batch makes, found once it has run (never counted as an import). */
type Found<T> = { ok: T } | { error: string } | { later: (allowed: () => boolean) => Promise<T>; local?: true };
/** A swap value: the component it swaps to, why not, or `later` (a library's the file does not have yet: imported first). */
type SwapFound = { ok: ComponentNode } | { error: string } | { later: true };
/** What `accept` answers for an instance that swaps to a library component not imported yet: accept it after the imports. */
const WAIT: unique symbol = Symbol("wait");
/** Thrown by an import that found "Allow edits" off: the batch stops there, refused as edits-off. */
export class ImportsRevoked extends Error {}

/** The resolution of every reference of a batch, and the imports it still needs. */
export interface RefResolution {
  refs: ResolvedRefs;
  problems: OpProblem[];
  /** Run the imports, then check what they brought in (property names, variable types, fonts). Every problem, or none;
   *  `revoked` when `allowed` said no before an import (the imports before it stay: an import cannot be put back);
   *  `imported`, how many library items it did bring in (what stays in the file whatever the batch comes to): a name a
   *  create op of the batch makes resolves here too, but is no import — a failure puts it back with the batch. */
  imports(allowed: () => boolean): Promise<{ problems: OpProblem[]; revoked: boolean; imported?: number }>;
  /** How many items the imports will bring in (0: nothing to import). */
  importCount: number;
}

/**
 * Resolve every design-system reference `uses` names (treeUses, patchUses). `loadFont` loads a font (null = loaded,
 * else why not), shared with the raw-font loads so a family loads once.
 */
export async function resolveRefs(uses: readonly Use[], loadFont: (f: FontName) => Promise<string | null>): Promise<RefResolution> {
  const refs: ResolvedRefs = noRefs();
  const problems: OpProblem[] = [];
  if (!uses.length) return { refs, problems, imports: async () => ({ problems: [], revoked: false }), importCount: 0 };

  const file = fileLookups();
  // An instance's swap value: a component in this file (an INSTANCE_SWAP takes the id of one the file has). One a library
  // has and the file does not yet (by its key) is imported with the batch's other library items (`swapImports`), and the
  // instance that swaps to it is accepted only then (`waiting`).
  const swapImports = new Map<string, (allowed: () => boolean) => Promise<unknown>>();
  const swapsImported = new Map<string, { item: unknown } | { error: unknown }>();
  const waiting: Array<{ use: Use; item: unknown }> = [];
  const swapOf = async (ref: string): Promise<SwapFound> => {
    const f = await lookup("component", ref, () => file.component(ref));
    if ("error" in f) return f;
    let c: ComponentNode | ComponentSetNode;
    if ("later" in f) {
      const got = swapsImported.get(ref);
      if (!got) { swapImports.set(ref, f.later); return { later: true }; }
      if ("error" in got) return { error: importFailed({ index: 0, op: "createTree", path: "", kind: "component", ref }, got.error) };
      c = got.item as ComponentNode | ComponentSetNode;
    } else c = f.ok;
    // Found once per name and held across every later lookup's awaits: gone since, it is missing (node-lookup.ts).
    if (!inDocument(c)) return { error: noNode(c.id, "component") };
    return { ok: c.type === "COMPONENT_SET" ? c.defaultVariant : c };
  };
  // One lookup per distinct name; one problem per op per name (the first place it is used, and how many more).
  const found = new Map<string, Promise<Found<unknown>>>();
  const lookup = <T>(kind: Use["kind"], ref: string, run: () => Promise<Found<T>>): Promise<Found<T>> => {
    const k = kind + "\u0000" + ref;
    let p = found.get(k);
    if (!p) { p = run(); found.set(k, p); }
    return p as Promise<Found<T>>;
  };
  const report = reporter(problems);
  const bad = report.bad;

  const imported: Array<{ use: Use; get: (allowed: () => boolean) => Promise<unknown>; local: boolean }> = [];
  for (const u of uses) {
    const f: Found<unknown> = u.kind === "component" && (u.suggestion || u.swapDefault) ? await lookup(u.kind, (u.swapDefault ? "default" : "suggest") + "\u0000" + u.ref, () => file.swapDef(u.ref, u.swapDefault === true))
      : u.kind === "component" ? await lookup(u.kind, u.ref, () => file.component(u.ref))
      : u.kind === "variable" ? await lookup(u.kind, u.ref, () => file.variable(u.ref))
      : await lookup(u.kind, u.ref, () => file.style(u.ref, u.kind === "paintStyle" ? "PAINT" : u.kind === "effectStyle" ? "EFFECT" : "TEXT"));
    if ("error" in f) { bad(u, f.error); continue; }
    if ("later" in f) {
      // A library variable listed by name says its type before it is imported: a wrong one is refused now.
      const typed = file.libraryType(u.ref);
      if (u.kind === "variable" && typed && u.type && typed !== u.type) { bad(u, typeMismatch(u, typed)); continue; }
      imported.push({ use: u, get: f.later, local: f.local === true });
      continue;
    }
    const err = await accept(u, f.ok, refs, loadFont, swapOf);
    if (err === WAIT) waiting.push({ use: u, item: f.ok });
    else if (err) bad(u, err);
  }
  report.finish();

  const importCount = new Set([...imported.map((i) => i.use.kind + "\u0000" + i.use.ref), ...[...swapImports.keys()].map((ref) => "component\u0000" + ref)]).size;
  return {
    refs, problems, importCount,
    async imports(allowed) {
      const late: OpProblem[] = [];
      const lateReport = reporter(late);
      // Each distinct item imports once, however many places name it; one at a time (an import is a network round
      // trip Figma serialises anyway), in spec order, with consent checked before each.
      const once = new Map<string, { item: unknown } | { error: unknown }>();
      let landed = 0;
      for (const { use, get, local } of imported) {
        const k = use.kind + "\u0000" + use.ref;
        let got = once.get(k);
        if (!got) {
          if (!allowed()) return { problems: [], revoked: true, imported: landed };
          // A name the batch's own create op made is no library import: a failure puts it back with the batch.
          try { got = { item: await get(allowed) }; if (!local) landed++; } catch (e) {
            if (e instanceof ImportsRevoked) return { problems: [], revoked: true, imported: landed };
            got = { error: e };
          }
          once.set(k, got);
        }
        if ("error" in got) { lateReport.bad(use, importFailed(use, got.error)); continue; }
        const err = await accept(use, got.item, refs, loadFont, swapOf);
        if (err === WAIT) waiting.push({ use, item: got.item });
        else if (err) lateReport.bad(use, err);
      }
      // A problem already found refuses the batch: no swap target is imported for it.
      if (late.length) { lateReport.finish(); return { problems: late, revoked: false, imported: landed }; }
      // The library components instances swap to (one an instance above uses imported once), then those instances.
      for (const [ref, get] of swapImports) {
        const k = "component\u0000" + ref;
        let got = once.get(k);
        if (!got) {
          if (!allowed()) return { problems: [], revoked: true, imported: landed };
          try { got = { item: await get(allowed) }; landed++; } catch (e) {
            if (e instanceof ImportsRevoked) return { problems: [], revoked: true, imported: landed };
            got = { error: e };
          }
          once.set(k, got);
        }
        swapsImported.set(ref, got);
        // kept by its key too: a keyed update's patch of an instance it already has swaps to it when it applies (patch.ts)
        if ("item" in got) refs.components.set(ref, got.item as ComponentNode | ComponentSetNode);
      }
      for (const { use, item } of waiting) {
        const err = await accept(use, item, refs, loadFont, swapOf);
        if (err) lateReport.bad(use, err === WAIT ? "a component it swaps to could not be imported" : err);
      }
      lateReport.finish();
      return { problems: late, revoked: false, imported: landed };
    },
  };
}

/** Problems for `out`, one per op per name and message (the first place it is used, then "and N more places"). */
function reporter(out: OpProblem[]): { bad: (u: Use, message: string) => void; finish: () => void } {
  const reported = new Map<string, { problem: OpProblem; more: number }>();
  return {
    bad(u, message) {
      const k = u.index + "\u0000" + u.kind + "\u0000" + u.ref + "\u0000" + message;
      const seen = reported.get(k);
      if (seen) { seen.more++; return; }
      const problem: OpProblem = { index: u.index, op: u.op, message: u.path + ": " + message };
      reported.set(k, { problem, more: 0 });
      out.push(problem);
    },
    finish() {
      for (const { problem, more } of reported.values()) if (more) problem.message += " (and " + more + " more place" + (more === 1 ? "" : "s") + " in this spec)";
    },
  };
}

function importFailed(u: Use, e: unknown): string {
  const what = u.kind === "component" ? "component" : u.kind === "variable" ? "variable" : u.kind === "paintStyle" ? "paint style" : u.kind === "effectStyle" ? "effect style" : "text style";
  return "no " + what + " in this file or an enabled library has the key '" + u.ref + "'" + (e instanceof Error && e.message ? " (" + e.message + ")" : "");
}

const typeMismatch = (u: Use, actual: VariableResolvedDataType): string =>
  "variable '" + u.ref + "' holds a " + actual.toLowerCase() + ", and this field takes a " + (u.type || "").toLowerCase() + " variable";

/** Record a resolved item for its use, or say why it does not fit there. */
async function accept(u: Use, item: unknown, refs: ResolvedRefs, loadFont: (f: FontName) => Promise<string | null>, swapOf: (ref: string) => Promise<SwapFound>): Promise<string | null | typeof WAIT> {
  if (u.kind === "variable") {
    const v = item as Variable;
    if (u.type && v.resolvedType !== u.type) return typeMismatch(u, v.resolvedType);
    refs.variables.set(u.ref, v);
    return null;
  }
  if (u.kind === "textStyle") {
    const st = item as BaseStyle;
    if (st.type !== "TEXT") return "'" + u.ref + "' is a " + st.type.toLowerCase() + " style, not a text style";
    const font = st.fontName;
    const err = await loadFont(font);
    if (err) return "text style '" + st.name + "': its " + err;
    refs.textStyles.set(u.ref, st);
    return null;
  }
  if (u.kind === "paintStyle") {
    const st = item as BaseStyle;
    if (st.type !== "PAINT") return "'" + u.ref + "' is a " + st.type.toLowerCase() + " style, not a paint style";
    refs.paintStyles.set(u.ref, st);
    return null;
  }
  if (u.kind === "effectStyle") {
    const st = item as BaseStyle;
    if (st.type !== "EFFECT") return "'" + u.ref + "' is a " + st.type.toLowerCase() + " style, not an effect style";
    refs.effectStyles.set(u.ref, st);
    return null;
  }
  const c = item as ComponentNode | ComponentSetNode;
  // A component is looked up once per name (and imported once per key), then held across every later use's awaits (a
  // text style's font, a swap's lookup): one deleted or detached since is missing, never read (node-lookup.ts).
  if (!inDocument(c)) return noNode(c.id, "component");
  const node = u.node;
  // A swap property's default or suggestion: the component itself (a set shows its default variant).
  if (!node) { refs.components.set(u.ref, c); return null; }
  const set = c.type === "COMPONENT_SET" ? c : c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
  let defs: ComponentPropertyDefinitions;
  try { defs = (set || c).componentPropertyDefinitions; } catch { defs = {}; }
  const cname = (set || c).name; // read before the swaps' awaits: a component gone at one of them is never read
  const mapped = mapProps(valueProps(node.props || {}), defs, cname, true);
  if ("errors" in mapped) return mapped.errors.join("; ");
  // Every swap value is checked now. One to a library component the file does not have yet makes the instance wait for
  // the batch's imports (each such component registered for them); the instance's other checks still run now.
  let wait = false;
  for (const key of Object.keys(mapped.ok)) {
    const d = Object.prototype.hasOwnProperty.call(defs, key) ? defs[key] : undefined;
    const v = mapped.ok[key];
    if (!d || d.type !== "INSTANCE_SWAP" || typeof v !== "string") continue;
    const g = await swapOf(v);
    if ("later" in g) wait = true;
    else if ("error" in g) return "property '" + key + "' of '" + cname + "' swaps to a component: " + g.error;
  }
  if (!wait) {
    const swapErr = await swapIds(mapped.ok, defs, cname, async (ref) => { const g = await swapOf(ref); return "later" in g ? { error: "component '" + ref + "' is not imported yet" } : g; });
    if (swapErr) return swapErr;
  }
  if (!inDocument(c)) return noNode(c.id, "component"); // gone during the swaps' lookups
  // A set's default variant, read only now: the one it had before the swaps' lookups may be deleted or moved out by now
  // (node-lookup.ts), and the instance is of the set's default as it is when it is placed.
  const main = c.type === "COMPONENT_SET" ? c.defaultVariant : c;
  // An instance hugs only when the variant it ends up as has auto-layout (checkTree cannot know; Figma would refuse
  // mid-build): the variant the given variant values pick, the default's values for the rest.
  const shown = set ? variantFor(set, main, mapped.ok, defs) : main;
  if ("missing" in shown) {
    const have = set ? set.children.filter((k): k is ComponentNode => k.type === "COMPONENT").map((k) => k.name) : [];
    return "component '" + (set || c).name + "' has no variant " + shown.missing + (have.length ? "; closest: " + quoteList(nearestNames(shown.missing, have)) : "");
  }
  if (shown.layoutMode === "NONE") for (const axis of ["widthMode", "heightMode"] as const) {
    if (node[axis] === "hug") return "component '" + (set || c).name + "' has no auto-layout, so its instance cannot `" + axis + ": \"hug\"`";
  }
  if (wait) return WAIT;
  refs.instances.set(node, { main, props: mapped.ok });
  return null;
}

/** Set `o[k]` as an own property: a property name is the file's or the agent's, and may be "__proto__", which plain
 *  assignment would turn into a prototype instead of a key. */
function putOwn<T>(o: Record<string, T>, k: string, v: T): void {
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}

/** The variant of `set` an instance made from `start` shows once `props` are set: each VARIANT property at its given
 *  value, else at `start`'s. A combination the set does not have is `missing` (as "Size=Large, Tone=Off"): Figma would
 *  keep the instance on another variant, so it is refused rather than built wrong. */
export function variantFor(set: ComponentSetNode, start: ComponentNode, props: Readonly<Record<string, string | boolean>>, defs: ComponentPropertyDefinitions): ComponentNode | { missing: string } {
  // Own keys only, everywhere: a column may be called "toString", which every object answers from its prototype.
  const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
  const want: Record<string, string> = {};
  const from = start.variantProperties || {};
  const givenAt = (k: string): string | undefined => { const g = has(props, k) ? props[k] : undefined; return typeof g === "string" ? g : undefined; };
  for (const k of Object.keys(defs)) {
    const d = defs[k];
    if (!d || d.type !== "VARIANT") continue;
    const given = givenAt(k);
    const v = given !== undefined ? given : has(from, k) ? from[k] : undefined;
    if (typeof v === "string") putOwn(want, k, v);
  }
  // No variant value given, or the start already shows them: the instance stays on `start` (two variants can share
  // their values, so the first match need not be the one that is built).
  const given = Object.keys(want).some((k) => givenAt(k) !== undefined);
  const matches = (c: ComponentNode): boolean => { const vp = c.variantProperties || {}; return Object.keys(want).every((k) => has(vp, k) && vp[k] === want[k]); };
  if (!given || matches(start)) return start;
  for (const c of set.children) if (c.type === "COMPONENT" && matches(c)) return c;
  return { missing: Object.keys(want).map((k) => k + "=" + want[k]).join(", ") };
}

/** Every INSTANCE_SWAP value of `props` (mapped: keyed as setProperties takes them, each a component's name, key or id)
 *  replaced by the id of the component it names (a set: its default variant). The first problem, or null. */
export async function swapIds(props: Record<string, string | boolean>, defs: ComponentPropertyDefinitions, component: string, swapOf: (ref: string) => Promise<{ ok: ComponentNode } | { error: string }>): Promise<string | null> {
  for (const key of Object.keys(props)) {
    const d = Object.prototype.hasOwnProperty.call(defs, key) ? defs[key] : undefined;
    const v = props[key];
    if (!d || d.type !== "INSTANCE_SWAP" || typeof v !== "string") continue;
    const got = await swapOf(v);
    if ("error" in got) return "property '" + key + "' of '" + component + "' swaps to a component: " + got.error;
    putOwn(props, key, got.ok.id);
  }
  return null;
}

/** An instance's property values keyed the way setProperties takes them: a VARIANT property by its name, the others
 *  by their "name#id" key. A bare name is enough when it names one property; the full key always works. With `swaps`, an
 *  INSTANCE_SWAP property takes a component's name, key or id (swapIds resolves it); without, it is refused. */
export function mapProps(given: Readonly<Record<string, string | boolean>>, defs: ComponentPropertyDefinitions, component: string, swaps = false):
  { ok: Record<string, string | boolean> } | { errors: string[] } {
  const keys = Object.keys(defs);
  const bare = (k: string): string => { const i = k.lastIndexOf("#"); return i > 0 ? k.slice(0, i) : k; };
  const ok: Record<string, string | boolean> = {};
  const errors: string[] = [];
  for (const name of Object.keys(given)) {
    const value = given[name];
    if (value === undefined) continue;
    const hits = keys.indexOf(name) >= 0 ? [name] : keys.filter((k) => bare(k) === name);
    const key = hits[0];
    if (key === undefined) {
      const near = nearestNames(name, keys.map(bare));
      errors.push("component '" + component + "' has no property '" + name + "'" + (near.length ? "; closest: " + quoteList(near) : keys.length ? "" : " (it has none)"));
      continue;
    }
    if (hits.length > 1) { errors.push("component '" + component + "' has " + hits.length + " properties named '" + name + "' — pass one's full key: " + quoteList(hits.slice(0, 3))); continue; }
    const def = defs[key];
    if (!def) continue;
    if (def.type === "VARIANT") {
      const options = def.variantOptions || [];
      if (typeof value !== "string" || options.indexOf(value) < 0) {
        const near = typeof value === "string" ? nearestNames(value, options) : options.slice(0, 3);
        errors.push("property '" + name + "' of '" + component + "' has no value " + JSON.stringify(value) + (near.length ? "; closest: " + quoteList(near) : ""));
        continue;
      }
    } else if (def.type === "BOOLEAN") {
      if (typeof value !== "boolean") { errors.push("property '" + name + "' of '" + component + "' is a boolean: give true or false"); continue; }
    } else if (def.type === "TEXT") {
      if (typeof value !== "string") { errors.push("property '" + name + "' of '" + component + "' is a text: give a string"); continue; }
    } else if (def.type === "INSTANCE_SWAP" && swaps) {
      if (typeof value !== "string" || !value.trim()) { errors.push("property '" + name + "' of '" + component + "' swaps the nested instance: give a component (its exact name, key or id)"); continue; }
    } else {
      errors.push("property '" + name + "' of '" + component + "' swaps a nested instance, which a write cannot set yet");
      continue;
    }
    putOwn(ok, key, value);
  }
  return errors.length ? { errors } : { ok };
}

/** The file's components, variables and text, paint and effect styles, each read once and only when a reference needs it. */
function fileLookups() {
  let components: Promise<Array<ComponentNode | ComponentSetNode>> | null = null;
  let variables: Promise<Variable[]> | null = null;
  let styles: Promise<TextStyle[]> | null = null;
  let paints: Promise<PaintStyle[]> | null = null;
  let effects: Promise<EffectStyle[]> | null = null;
  let library: Promise<Array<LibraryVariable & { libraryName: string }>> | null = null;
  const libraryTypes = new Map<string, VariableResolvedDataType>();

  const allComponents = (): Promise<Array<ComponentNode | ComponentSetNode>> => {
    if (!components) components = (async () => {
      const out: Array<ComponentNode | ComponentSetNode> = [];
      for (const page of figma.root.children) {
        try {
          await page.loadAsync(); // dynamic-page: before it is walked
          out.push(...page.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] }));
        } catch { /* a page that will not load holds no component a name could match */ }
      }
      return out;
    })();
    return components;
  };
  const libraryVariables = (): Promise<Array<LibraryVariable & { libraryName: string }>> => {
    if (!library) library = (async () => {
      const out: Array<LibraryVariable & { libraryName: string }> = [];
      let colls: LibraryVariableCollection[] = [];
      // Needs permissions:["teamlibrary"]; a plan without libraries throws. Either way: no library to name.
      try { colls = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync(); } catch { colls = []; }
      for (const c of colls) {
        try { for (const v of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) out.push({ ...v, libraryName: c.libraryName }); } catch { /* skip it */ }
      }
      return out;
    })();
    return library;
  };
  const ambiguous = (what: string, ref: string, items: ReadonlyArray<{ name: string; id: string }>): { error: string } =>
    ({ error: what + " '" + ref + "' matches " + items.length + " " + what + "s — pass one's key or id: " + items.slice(0, 3).map((x) => "'" + x.name + "' (" + x.id + ")").join(", ") });
  const none = (what: string, ref: string, candidates: readonly string[], where: string): { error: string } =>
    ({ error: what + " '" + ref + "' matches no " + what + " " + where + (candidates.length ? "; closest: " + quoteList(candidates) : "") });

  return {
    libraryType: (ref: string): VariableResolvedDataType | undefined => libraryTypes.get(ref),
    async component(ref: string): Promise<Found<ComponentNode | ComponentSetNode>> {
      const f = await this.findComponent(ref);
      if (!("ok" in f)) return f;
      // A local component an op of this batch updates (by its name, id or key): that op may drop or rename what this
      // reference resolved to, so it is refused like one the batch makes.
      const c = f.ok;
      const owner = c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : c;
      const planned = owner.remote ? undefined : plannedComponent(owner.name);
      if (planned !== undefined) return { error: "component '" + ref + "' is one ops[" + planned + "] of this batch updates, and a batch resolves every name before it runs — use it in a later call" };
      return f;
    },
    // A swap property's default or suggestion naming a component the batch updates. An update keeps a set's and a
    // standalone component's node (id and key), so a suggestion (which keeps the key) may name either, and a default
    // (which keeps the id it shows) a standalone component. A variant inside a set may be dropped or renamed by the
    // update, and a set's default variant may change: those are refused like an instance's use.
    async swapDef(ref: string, isDefault: boolean): Promise<Found<ComponentNode | ComponentSetNode>> {
      const f = await this.findComponent(ref);
      if (!("ok" in f)) return f;
      const c = f.ok;
      const inSet = c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
      const owner = inSet || c;
      const planned = owner.remote ? undefined : plannedComponent(owner.name);
      if (planned === undefined) return f;
      if (!inSet && !(isDefault && c.type === "COMPONENT_SET")) return f;
      return { error: "component '" + ref + "' is " + (inSet ? "a variant of '" + owner.name + "'" : "a set") + " that ops[" + planned + "] of this batch updates, and a batch resolves every name before it runs — " + (isDefault ? "default to it in a later call" : "suggest the set, or use it in a later call") };
    },
    async findComponent(ref: string): Promise<Found<ComponentNode | ComponentSetNode>> {
      let byId: BaseNode | null = null;
      try { byId = /^[I\d][\d:;I-]*$/.test(ref) ? await nodeById(ref) : null; } catch { byId = null; }
      if (byId && (byId.type === "COMPONENT" || byId.type === "COMPONENT_SET")) return { ok: byId };
      // Walked page by page, each page load an await (and kept for the batch's later lookups): a component found on one
      // page and deleted since is no component of the file (node-lookup.ts), and never read.
      const all = (await allComponents()).filter(inDocument);
      const exact = all.filter((c) => c.key === ref || c.id === ref);
      const first = exact[0];
      if (first && exact.length === 1) return { ok: first };
      // A key is exact: it imports the item it names, even when some local component happens to be called that.
      if (isKey(ref)) return { later: (allowed) => importComponent(ref, allowed) };
      // By name: a component set, or a component outside one (a variant is chosen through `props`).
      const named = all.filter((c) => !(c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET"));
      const m = matchByName(ref, named, (c) => c.name);
      if (m.kind === "one") return { ok: m.item };
      if (m.kind === "many") return ambiguous("component", ref, m.matches);
      // A component an op of this same batch makes: every name resolves before the batch runs.
      const planned = plannedComponent(ref);
      if (planned !== undefined) return { error: "component '" + ref + "' matches no component in this file yet: ops[" + planned + "] of this batch makes it, and a batch resolves every name before it runs — create it in an earlier call, then use it" };
      return none("component", ref, m.candidates, "in this file (a library component is named by its key)");
    },
    async variable(ref: string): Promise<Found<Variable>> {
      let byId: Variable | null = null;
      try { byId = ref.indexOf("VariableID:") === 0 ? await figma.variables.getVariableByIdAsync(ref) : null; } catch { byId = null; }
      if (byId) return { ok: byId };
      if (!variables) variables = figma.variables.getLocalVariablesAsync();
      const locals = await variables;
      const exact = locals.filter((v) => v.id === ref || v.key === ref);
      const first = exact[0];
      if (first && exact.length === 1) return { ok: first };
      if (isKey(ref)) {
        // A library variable this file already uses is in the file: found by its key without an import (its library need
        // not be enabled any more).
        const inUse = await remoteVariableByKey(ref);
        if (inUse) return { ok: inUse };
        // A key is exact: a library variable listed with it says its type before the import.
        const listed = (await libraryVariables()).filter((v) => v.key === ref)[0];
        if (listed) libraryTypes.set(ref, listed.resolvedType);
        return { later: () => figma.variables.importVariableByKeyAsync(ref) };
      }
      const m = matchByName(ref, locals, (v) => v.name);
      const planned = plannedVariables(ref);
      if (planned.length) return later("variable", ref, planned, m.kind === "one" ? 1 : m.kind === "many" ? m.matches.length : 0, libraryTypes);
      if (m.kind === "one") return { ok: m.item };
      if (m.kind === "many") return ambiguous("variable", ref, m.matches);
      const lib = (await libraryVariables()).filter((v) => v.name === ref);
      const one = lib[0];
      if (one && lib.length === 1) {
        libraryTypes.set(ref, one.resolvedType);
        return { later: () => figma.variables.importVariableByKeyAsync(one.key) };
      }
      if (lib.length > 1) return { error: "variable '" + ref + "' matches " + lib.length + " library variables — pass one's key: " + lib.slice(0, 3).map((v) => "'" + v.name + "' in '" + v.libraryName + "' (" + v.key + ")").join(", ") };
      const near = nearestNames(ref, [...locals.map((v) => v.name), ...(await libraryVariables()).map((v) => v.name)]);
      return none("variable", ref, near, "in this file or an enabled library");
    },
    async style(ref: string, type: "TEXT" | "PAINT" | "EFFECT"): Promise<Found<BaseStyle>> {
      const what = type === "TEXT" ? "text style" : type === "PAINT" ? "paint style" : "effect style";
      let locals: BaseStyle[];
      if (type === "TEXT") { if (!styles) styles = figma.getLocalTextStylesAsync(); locals = await styles; }
      else if (type === "PAINT") { if (!paints) paints = figma.getLocalPaintStylesAsync(); locals = await paints; }
      else { if (!effects) effects = figma.getLocalEffectStylesAsync(); locals = await effects; }
      const exact = locals.filter((st) => st.id === ref || st.key === ref);
      const first = exact[0];
      if (first && exact.length === 1) return { ok: first };
      let byId: BaseStyle | null = null;
      try { byId = ref.indexOf("S:") === 0 ? await figma.getStyleByIdAsync(ref) : null; } catch { byId = null; }
      if (byId) return { ok: byId };
      // A key is exact: it imports the style it names, even when a local style happens to be called that.
      if (isKey(ref)) return { later: () => figma.importStyleByKeyAsync(ref) };
      const m = matchByName(ref, locals, (st) => st.name);
      const planned = plannedStyles(ref, type);
      if (planned.length) return later(what, ref, planned, m.kind === "one" ? 1 : m.kind === "many" ? m.matches.length : 0, libraryTypes);
      if (m.kind === "one") return { ok: m.item };
      if (m.kind === "many") return ambiguous(what, ref, m.matches);
      return none(what, ref, m.candidates, "in this file (a library style is named by its key)");
    },
  };
}

/** The component or set `ref` (its exact name, key or id) names in this file, for replaceWithInstance (swaps.ts): a
 *  library one only once the file has it (no import runs for a swap). */
export async function componentInFile(ref: string): Promise<{ ok: ComponentNode | ComponentSetNode } | { error: string }> {
  const f = await fileLookups().component(ref);
  if ("error" in f) return f;
  if ("later" in f) return { error: "component '" + ref + "' is a library's that this file does not have yet; place an instance of it first (a createTree spec naming it by key), then swap to it" };
  return { ok: f.ok };
}

/** A swap value outside a tree spec (a patch's): the component `ref` names in this file (a set: its default variant). */
export async function swapTarget(ref: string): Promise<{ ok: ComponentNode } | { error: string }> {
  const f = await fileLookups().component(ref);
  if ("error" in f) return f;
  if ("later" in f) return { error: "component '" + ref + "' is a library's that this file does not have yet; use it in an instance first (by its key), then swap to it" };
  return { ok: f.ok.type === "COMPONENT_SET" ? f.ok.defaultVariant : f.ok };
}

/** A name a create op of the batch makes (and nothing else in the file has): resolved once that op has run. Its type is
 *  known now (`types`, as a listed library variable's is). A name the file has too, or that two create ops make, would
 *  match several things once the batch runs: refused. */
function later<T>(what: string, ref: string, planned: ReadonlyArray<Planned<T>>, inFile: number, types: Map<string, VariableResolvedDataType>): Found<T> {
  const one = planned[0];
  if (!one || planned.length + inFile > 1) {
    return { error: what + " '" + ref + "' would match " + (planned.length + inFile) + " " + what + "s once this batch runs (" + planned.map(plannedWhere).join("; ") +
      (inFile ? "; the file has " + inFile + " already" : "") + ") — give the new one a name of its own" };
  }
  if (one.type) types.set(ref, one.type);
  return {
    local: true,
    later: async () => {
      if (!one.made) throw new Error(what + " '" + ref + "' was to be made by ops[" + one.op + "], which has not run");
      return one.made;
    },
  };
}

/** The library variables this file uses, reachable from what is local: the variables its local variables alias, the
 *  ones its local styles are bound to, and every variable of their collections. Read on each call: it runs only for a
 *  key that matches nothing local. */
async function remoteVariablesInUse(): Promise<Variable[]> {
  const ids = new Set<string>();
  const scan = (v: unknown, depth: number): void => {
    if (!v || typeof v !== "object" || depth > 5) return;
    if (Array.isArray(v)) { for (const x of v as unknown[]) scan(x, depth + 1); return; }
    if (Reflect.get(v, "type") === "VARIABLE_ALIAS") { const id: unknown = Reflect.get(v, "id"); if (typeof id === "string") ids.add(id); return; }
    for (const k of Object.keys(v)) scan(Reflect.get(v, k), depth + 1);
  };
  for (const v of await figma.variables.getLocalVariablesAsync()) scan(v.valuesByMode, 0);
  const styles: BaseStyle[] = [...(await figma.getLocalPaintStylesAsync()), ...(await figma.getLocalTextStylesAsync()), ...(await figma.getLocalEffectStylesAsync()), ...(await figma.getLocalGridStylesAsync())];
  for (const st of styles) { scan(Reflect.get(st, "boundVariables"), 0); for (const k of ["paints", "effects", "layoutGrids"]) scan(Reflect.get(st, k), 0); }
  const out = new Map<string, Variable>();
  const get = async (id: string): Promise<Variable | null> => { try { return await figma.variables.getVariableByIdAsync(id); } catch { return null; } };
  const collections = new Set<string>();
  for (const id of ids) { const v = await get(id); if (v && v.remote) { out.set(v.id, v); collections.add(v.variableCollectionId); } }
  for (const cid of collections) {
    let c: VariableCollection | null = null;
    try { c = await figma.variables.getVariableCollectionByIdAsync(cid); } catch { c = null; }
    for (const id of c ? c.variableIds : []) if (!out.has(id)) { const v = await get(id); if (v && v.remote) out.set(v.id, v); }
  }
  return [...out.values()];
}
/** The library variable with key `key` this file already uses, or null. */
export async function remoteVariableByKey(key: string): Promise<Variable | null> {
  for (const v of await remoteVariablesInUse()) if (v.key === key) return v;
  return null;
}

/** A library component by key: a component, else a component set (consent checked again before the second import). */
async function importComponent(key: string, allowed: () => boolean): Promise<ComponentNode | ComponentSetNode> {
  try { return await figma.importComponentByKeyAsync(key); } catch (e) {
    if (!allowed()) throw new ImportsRevoked("'Allow edits' was turned off");
    try { return await figma.importComponentSetByKeyAsync(key); } catch { throw e; }
  }
}

/**
 * The dry run's slots (the `writeImpact` command): for each createTree that is not a component spec, the instance-swap
 * properties its instances are given no value for, so they keep showing their default — counted, a few named
 * ("tree.children[2]: 'Button'.Icon"). An instance of a library component (by key) is not read before it is imported: counted
 * as `unread`. Reads only.
 */
export async function slotImpact(ops: readonly WriteOp[]): Promise<WriteImpactStep[]> {
  const out: WriteImpactStep[] = [];
  const file = fileLookups();
  const bare = (k: string): string => { const i = k.lastIndexOf("#"); return i > 0 ? k.slice(0, i) : k; };
  for (const [index, op] of ops.entries()) {
    if (op.op !== "createTree" || op.tree === undefined) continue;
    const { expanded: spec, labels } = checkTree(op.tree);
    if (!spec || componentRootOf(spec)) continue;
    let count = 0, unread = 0;
    const samples: string[] = [];
    for (const u of usesOf(index, spec, "tree", [], labels)) {
      if (u.kind !== "component" || !u.node) continue;
      const f = await file.findComponent(u.ref);
      if ("later" in f) { unread++; continue; }
      if (!("ok" in f) || !inDocument(f.ok)) continue;
      const c = f.ok;
      const set = c.type === "COMPONENT_SET" ? c : c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
      let defs: ComponentPropertyDefinitions;
      try { defs = (set || c).componentPropertyDefinitions; } catch { defs = {}; }
      const given = Object.keys(valueProps(u.node.props || {}));
      for (const key of Object.keys(defs)) {
        const d = defs[key];
        if (!d || d.type !== "INSTANCE_SWAP" || given.some((g) => g === key || g === bare(key))) continue;
        count++;
        if (samples.length < 5) samples.push(u.path.replace(/\.component$/, "") + ": '" + (set || c).name + "'." + bare(key));
      }
    }
    if (count || unread) out.push({ index, op: "createTree", slotsLeft: { count, samples, ...(unread ? { unread } : {}) } });
  }
  return out;
}

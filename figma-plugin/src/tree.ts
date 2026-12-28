// Tree specs (writes: createTree): one nested spec creates a whole screen (docs/write-plane-spec.md 1, 4, 13, 14, 20).
//
// The spec has been checked whole before this module sees it (bridge/src/tree-spec.ts checkTree, run by the wire
// check and again by applyWrites). What is left can only be answered by the file, and is answered BEFORE the first op
// of the batch runs (resolveTreeOps): the page the frame lands on resolves to exactly one page (and its section to one
// section; either may be one the batch makes: places.ts), every font the
// texts use loads, and every component, variable and text style the spec names resolves to one thing that fits
// (tree-refs.ts). A spec that fails any of it is refused with the rest of the batch, every problem listed. A library
// item the spec names by key is imported only after all of that passed (writes.ts runs `imports`).
//
// Building (buildTree) makes every node without an await, so the designer cannot untick "Allow edits" halfway
// through the nodes. The root is built hidden on the page Figma creates nodes on; then the texts that name a text
// style get it (setTextStyleIdAsync, the one await, with consent checked after each), and so do the nodes that name a
// paint or effect style (setFillStyleIdAsync / setStrokeStyleIdAsync / setEffectStyleIdAsync, over the paints and effects
// already set); and only once every node is in
// place is the root moved to its page or section, placed (places.ts land), and shown. Any throw on the way removes the root — and with it
// everything below — so a tree either lands whole or leaves no trace. Applied, it is a Change (write-batch.ts) whose
// undo removes it, so a later op of the same batch failing takes it back too.
//
// Plugin API facts this leans on (@figma/plugin-typings):
//   * figma.createFrame/createText append the new node to figma.currentPage; appendChild moves a node (reparents it).
//   * A new frame has a white fill and clipsContent true; the read export omits "no fills" and "no clip", so a spec
//     without them gets neither (the read's inverse).
//   * layoutSizingHorizontal/Vertical "FILL" is valid only on a child of an auto-layout frame (so it is set after the
//     append), "HUG" only on an auto-layout frame or a text node.
//   * Setting `characters` or any text property needs the node's font loaded (figma.loadFontAsync) first.
//   * Under documentAccess "dynamic-page" a page other than the current one must be loaded (loadAsync) before its
//     children are read or it is appended to, and a text style is set with setTextStyleIdAsync (textStyleId is
//     read-only there).
//   * A paint is bound with figma.variables.setBoundVariableForPaint (it returns a bound copy); a number field with
//     node.setBoundVariable(field, variable). Setting the raw value afterwards unbinds it, so binding comes last.
import type { AppliedWrite, WriteOp } from "../../bridge/src/commands.ts";
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import { nearestNames, quoteList } from "../../bridge/src/name-match.ts";
import { imagePaint } from "./images";
import { fontOf, givenSize, nodeKind, NUMBER_TOKEN_FIELDS, runsOf, textOf, type EffectSpec, type TreeFill, type TreeNodeSpec, type TreeSummary } from "../../bridge/src/tree-spec.ts";
import { applyRuns, axisProblem, runFontName, DECORATION, LETTER_SPACING, LINE_HEIGHT, TEXT_CASE, type RunDeps } from "./text-runs";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { cloneUses, copiedLayers, copiesOf, makeCopy, resolveClones, restamp, type CloneTarget, type CopyPatch } from "./clones";
import { patchCopy } from "./patch";
import { noRefs, resolveRefs, treeUses, type RefResolution, type ResolvedRefs, type Use } from "./tree-refs";
import { componentKey, componentRootOf, type ComponentRootType } from "../../bridge/src/component-spec.ts";
import { inFlow } from "./kept";
import { addDefs, arrangeVariants, fileDefs, propRecord, wireAll } from "./component-build";
import { setPlannedComponents } from "./batch-plan";
import { markCreated } from "./session";
import { editsAllowedNow } from "./edits";
import { PROPS_DATA, propIdData, readIndex, stampNode, writeIndex } from "./keyed-store";
import type { KeyedUpdate } from "./keyed";
import { batchMade, type Change, type OpProblem } from "./write-batch";
import type { BoundSpec } from "./bind";
import { bindCounts, type BindCounts } from "../../bridge/src/bind-values.ts";
import { destGone, holdingDest, land, resolveDests, type Dest, type Landed } from "./places";
import { holding, idsOf, inDocument, noNode, removedWith, stillInDocument, takeBack } from "./node-lookup";
import { isList, setFills, setStrokes } from "./util";
import { changedNow } from "./card-guard";
import { boundEffect } from "./effect-of";

/** A createTree op whose page (and section) resolved, whose fonts loaded and whose design-system names resolved. */
export interface TreeTarget {
  /** the spec as built: its fragments placed and its row tables spread (bridge/src/tree-expand.ts) */
  spec: TreeNodeSpec;
  /** the path the agent wrote for each node of `spec` a fragment or a row table made */
  labels: ReadonlyMap<object, string>;
  /** each copy of an existing node in `spec`, resolved (clones.ts) */
  clones: Map<TreeNodeSpec, CloneTarget>;
  /** where it lands: its page and section, either of which the batch may make (places.ts) */
  dest: Dest;
  summary: TreeSummary;
  refs: ResolvedRefs;
  /** set when the spec's key names a result the file already holds: the op updates it in place (keyed.ts) */
  update?: KeyedUpdate | undefined;
  /** a `bind: true` op: what binding its values to the file did (bind.ts), for the reply */
  bind?: BindCounts | undefined;
  /** what landing it said (a section it grew now runs into a neighbour), filled by the build, for the reply's warnings */
  landed: string[];
}

/**
 * Resolve every createTree op of a batch against the file: its page, its fonts. Every op is looked at, so the
 * refusal lists every bad page name and every missing font at once. The available-font list is read only when a font
 * fails to load (for its candidates).
 */
export async function resolveTreeOps(ops: readonly WriteOp[], bound: ReadonlyMap<number, BoundSpec> = new Map()): Promise<{ targets: Map<number, TreeTarget>; problems: OpProblem[]; imports: RefResolution["imports"]; importCount: number }> {
  const targets = new Map<number, TreeTarget>();
  const specs = new Map<number, { spec: TreeNodeSpec; labels: ReadonlyMap<object, string> }>();
  const cloneRefs: Use[] = [];
  const cloneTargets: CloneTarget[] = [];
  const problems: OpProblem[] = [];
  const loaded = new Map<string, Promise<string | null>>();
  let available: Promise<string[]> | null = null;
  const availableNames = (): Promise<string[]> => {
    if (!available) available = figma.listAvailableFontsAsync().then((fs) => fs.map((f) => f.fontName.family + " " + f.fontName.style), () => []);
    return available;
  };
  // One load per distinct font across the batch; null = loaded, else the reason it did not.
  const load = (family: string, weight: string): Promise<string | null> => {
    const key = family + "|" + weight;
    let p = loaded.get(key);
    if (!p) {
      p = figma.loadFontAsync({ family, style: weight }).then(() => null, async () => {
        const near = nearestNames(family + " " + weight, await availableNames());
        return "font '" + family + " " + weight + "' is not available in this file" + (near.length ? "; closest: " + quoteList(near) : "");
      });
      loaded.set(key, p);
    }
    return p;
  };

  // The components the batch makes or updates (by name), installed before anything resolves (a copy's swap values
  // too): another spec of the same batch cannot use one yet. A component root's name is the spec's own, expanded or not.
  const planned = new Map<string, number>();
  for (const [index, op] of ops.entries()) {
    const c = op.op === "createTree" ? componentRootOf(op.tree) : null;
    if (c && !planned.has(c.name)) planned.set(c.name, index);
  }
  setPlannedComponents(planned);
  // Where each op lands: its page and section, and the ones the batch makes (places.ts), every problem listed.
  const places = await resolveDests(ops);
  problems.push(...places.problems);

  for (const [index, op] of ops.entries()) {
    if (op.op !== "createTree") continue;
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    // Checked by writeOpError already; this is the narrowing, and a last line. What is built is the spec with its
    // fragments placed and its row tables spread.
    // A `bind: true` op builds its spec as bound to the file (bind.ts): that spec is the one checked and resolved.
    const b = bound.get(index);
    const { problems: invalid, summary, expanded: spec, labels } = checkTree(b ? b.spec : op.tree);
    if (invalid.length || !spec) { bad("the tree spec did not pass its check"); continue; }
    const dest = places.dests.get(index);
    const fontErrors = (await Promise.all(summary.fonts.map((f) => load(f.family, f.weight)))).filter((e): e is string => e !== null);
    for (const e of fontErrors) bad(e);
    const axisErrors = fontErrors.length ? [] : variationProblems(spec, labels);
    for (const e of axisErrors) bad(e);
    specs.set(index, { spec, labels });
    // The copies: each source and the layers its edits name (a text's fonts are loaded when its patch applies after a
    // variable edit of the batch, as a patch op's are).
    const copies = copiesOf(spec, "tree", labels, []);
    const fontsLater = ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables");
    const clones = copies.length ? await resolveClones(copies, (f) => load(f.family, f.style), bad, fontsLater) : new Map<TreeNodeSpec, CloneTarget>();
    for (const c of copies) cloneRefs.push(...cloneUses(index, c.s, c.path));
    for (const c of clones.values()) cloneTargets.push(c);
    // (Its page, when the file has it, was loaded by resolveDests: dynamic-page, before its children are read.)
    if (!dest || fontErrors.length || axisErrors.length || clones.size !== copies.length) continue;
    // Held across the font loads and the copies' lookups (node-lookup.ts): its page or section deleted by then is
    // missing, never read.
    const gone = destGone(dest);
    if (gone !== null) { bad(gone); continue; }
    targets.set(index, { spec, labels, clones, dest, summary, refs: noRefs(), landed: [], ...(b ? { bind: bindCounts(b.outcome, summary.instances, summary.unbound) } : {}) });
  }
  // Every op's references, resolved together (one lookup per name across the batch), into one shared map.
  const r = await resolveRefs(treeUses(specs).concat(cloneRefs), (f) => load(f.family, f.style));
  problems.push(...r.problems);
  for (const t of targets.values()) t.refs = r.refs;
  for (const c of cloneTargets) { if (c.self) c.self.refs = r.refs; for (const e of c.edits) e.refs = r.refs; }
  return { targets, problems, imports: r.imports, importCount: r.importCount };
}

/** Every text node of a spec, with its path (as checkTree names it). */
function textsOf(s: TreeNodeSpec, at: string, labels: ReadonlyMap<object, string>, out: Array<{ s: TreeNodeSpec; path: string }>): Array<{ s: TreeNodeSpec; path: string }> {
  const lab = labels.get(s);
  const path = lab !== undefined ? lab : at;
  if (nodeKind(s) === "TEXT") out.push({ s, path });
  (s.children || []).forEach((c, i) => textsOf(c, path + ".children[" + i + "]", labels, out));
  return out;
}

/** A `font.variationSettings` axis the family does not define makes Figma throw when the font is set: refused here,
 *  before the build, with the axes it has (getFontFamilyVariationAxes: null for a static family). */
function variationProblems(spec: TreeNodeSpec, labels: ReadonlyMap<object, string>): string[] {
  const out: string[] = [];
  const check = (vs: Record<string, number> | undefined, family: string, at: string): void => {
    const bad = axisProblem(vs, family, at);
    if (bad !== null) out.push(bad);
  };
  for (const { s, path } of textsOf(spec, "tree", labels, [])) {
    // A styled text takes its font from the style: its own `font` axes set nothing (checkTree warns), so they are not
    // checked; nor are a run's over a text style (its own, or the node's).
    const styled = s.styles && s.styles.text !== undefined;
    if (!styled) check(s.font && s.font.variationSettings, fontOf(s.font).family, path);
    if (!styled) (s.runs || []).forEach((r, i) => { if (r.textStyle === undefined && r.font) check(r.font.variationSettings, runFontName(r.font, s.font).family, path + ".runs[" + i + "]"); });
  }
  return out;
}

/**
 * Build a resolved tree and attach it to its page or section (made already: places.ts makeDest). Throws (leaving nothing behind) when Figma refuses a value, or when
 * `consent` throws: it is called after each await, so "Allow edits" turned off while the text styles are set stops
 * the build and removes the hidden, unplaced root (it never showed in the file). What Figma will not remove then goes
 * on `changes` (discard), so the batch says it stays.
 */
export async function buildTree(t: TreeTarget, consent: () => void, changes: Change[]): Promise<Change> {
  const comp = componentRootOf(t.spec);
  if (comp) return buildComponent(t, comp.type, comp.name, consent, changes);
  // Handles are the agent's own strings: a Map, so one called "__proto__" is a key like any other.
  const made = newMade(t.refs, t.clones);
  // A copy as the root (a screen like an existing one): the source's copy, made where Figma makes a new frame.
  const rootCopy = nodeKind(t.spec) === "CLONE" ? t.clones.get(t.spec) : undefined;
  let root: SceneNode;
  try { root = rootCopy ? copyOf(rootCopy, t.spec, made) : figma.createFrame(); } catch (e) {
    discard([], made, START, "created tree", changes);
    throw e;
  }
  const key = t.spec.key;
  const indexWas = key !== undefined ? readIndex(key) : "";
  let shown = true;
  let landed: Landed | null = null;
  try {
    shown = rootCopy ? root.visible : t.spec.hidden !== true;
    root.visible = false; // built to the side: nothing shows until the whole tree is in place
    if (!rootCopy && root.type === "FRAME") applyFrame(root, t.spec, null, made);
    // Its page and section checked after each await (places.ts holdingDest): deleted meanwhile, the tree lands nowhere.
    await finish(made, START, holdingDest(t.dest, consent));
    landed = land(root, t.dest, t.spec);
    t.landed.push(...landed.warnings);
    root.visible = shown;
    // A keyed spec leaves its key and each node's own spec on the nodes, and the root's id under the key on the
    // document, so the same key sent again finds this result and updates it (keyed.ts).
    if (key !== undefined) {
      stampAll(made, key);
      writeIndex(key, root.id);
    }
    markCreated(root);
  } catch (e) {
    discard([[root, "the unfinished tree"]], made, START, "created tree", changes);
    if (landed) { try { landed.undo(); } catch { /* the section's size is said by the restore of the batch */ } }
    throw e;
  }
  const grew = landed;
  const applied: AppliedWrite = { id: root.id, created: createdCount(made) };
  if (key !== undefined) applied.key = key;
  if (made.handles.size) applied.handles = handleRecord(made.handles);
  if (t.summary.unbound) applied.unbound = t.summary.unbound;
  const owns = [root, ...madeNodes(made)];
  return {
    applied,
    kind: "created tree",
    what: "the tree '" + root.name + "' (" + root.id + ")",
    on: root, made: true, owns,
    // Deleted with no put-back run for it ("Allow edits" off): the sections it grew may still be the size it gave them.
    leaves: () => leftOf(grew),
    // Every node the build made, not only the root: a layer the designer moved out of the tree since is the batch's too.
    // Run even when the root is gone (write-batch.ts restoreChanges): the key's earlier result goes back in the index.
    // One of them holding a layer the batch did not make (the designer's, moved into it): all of it stays (node-lookup.ts
    // takeBack throws first). One another op of the batch made is the batch's: it goes with it (`ours`).
    restore(_allowed, ours, pass) {
      takeBack(owns, ours);
      if (key !== undefined && readIndex(key) === root.id) writeIndex(key, indexWas);
      // The sections it grew, back to their size (a side the designer has resized since keeps theirs, and is said).
      const kept = grew ? grew.undo(pass) : [];
      return kept.length ? kept.join("; ") : undefined;
    },
  };
}

/** What of a build's section growth is still in the file (places.ts Landed.left), said, or null. */
function leftOf(grew: Landed | null): string | null {
  const left = grew ? grew.left() : [];
  return left.length ? left.join("; ") : null;
}

/**
 * Build a component spec (component-build.ts): a main component, or a set whose variants are built one by one and then
 * combined. Like a frame's, it is built hidden where Figma creates nodes, its properties declared and its layers wired,
 * and only then moved to its page, placed and shown; any throw removes everything it made. It is stamped with its name
 * as key, so the same name sent again updates it in place.
 */
async function buildComponent(t: TreeTarget, type: ComponentRootType, name: string, consent: () => void, changes: Change[]): Promise<Change> {
  const made = newMade(t.refs, t.clones);
  const key = componentKey(name);
  const parts: SceneNode[] = [];
  let root: ComponentNode | ComponentSetNode | null = null;
  let landed: Landed | null = null;
  try {
    if (type === "COMPONENT") {
      const c = figma.createComponent();
      parts.push(c);
      root = c;
      c.visible = false; // built to the side: nothing shows until the whole component is in place
      applyFrame(c, t.spec, null, made);
    } else {
      const variants: Array<[ComponentNode, TreeNodeSpec]> = [];
      for (const v of t.spec.children || []) {
        const c = figma.createComponent();
        parts.push(c);
        c.visible = false;
        applyFrame(c, v, null, made);
        variants.push([c, v]);
      }
      const set = figma.combineAsVariants(variants.map(([c]) => c), figma.currentPage);
      parts.push(set);
      root = set;
      set.visible = false;
      // The set's own fields; its children are the variants, already built.
      applyFrame(set, t.spec, null, made, false);
      for (const [c, v] of variants) {
        c.visible = v.hidden !== true;
        place(c, v, set); // its place in the set's flow, now that it is in the set
        sizing(c, v);
      }
      arrangeVariants(set, t.spec, null);
    }
    await finish(made, START, holdingDest(t.dest, consent));
    const keys = addDefs(root, fileDefs(t.spec, t.refs));
    root.setPluginData(PROPS_DATA, propIdData(keys));
    wireAll(made.pairs, keys);
    landed = land(root, t.dest, t.spec);
    t.landed.push(...landed.warnings);
    root.visible = t.spec.hidden !== true;
    stampAll(made, key);
    markCreated(root);
    const applied: AppliedWrite = { id: root.id, component: name, created: createdCount(made) };
    if (type === "COMPONENT_SET" && applied.created) applied.created.variants = (t.spec.children || []).length;
    if (keys.size) applied.props = propRecord(keys);
    if (made.handles.size) applied.handles = handleRecord(made.handles);
    if (t.summary.unbound) applied.unbound = t.summary.unbound;
    const owns = [root, ...madeNodes(made)];
    const grew = landed;
    return {
      applied, kind: "created component", what: "the component '" + name + "' (" + root.id + ")", on: root, made: true, owns, leaves: () => leftOf(grew),
      restore(_allowed, ours, pass) {
        takeBack(owns, ours);
        // The sections it grew, back to their size (a side the designer has resized since keeps theirs, and is said).
        const kept = grew.undo(pass);
        return kept.length ? kept.join("; ") : undefined;
      },
    };
  } catch (e) {
    discard(parts.slice().reverse().map((p): [SceneNode, string] => [p, p === root ? "the unfinished component" : "the unfinished variant"]), made, START, "created component", changes);
    if (landed) { try { landed.undo(); } catch { /* the section's size is said by the restore of the batch */ } }
    throw e;
  }
}

/**
 * Take back what a build that failed made (`nodes`, each with what a sentence calls it, the outer ones first; then every
 * node it made from `from` on, and the copies it could not put in their parents). Every node, not only the outer ones: a
 * node made and not yet in its parent (an append that threw), or one the designer moved out during an await, is not
 * below the root, and removing the root leaves it on the page. A node Figma will not remove (its remove() throws) and
 * that is still in the document stays in the file: it goes on `changes` as a Change whose restore tries again, so the
 * batch lists it as applied and says it could not be put back, never that nothing changed. So does one that now holds a
 * layer the build did not make (the designer moved one of theirs into it during an await): removing it would delete
 * their layer too, so it stays, their layer in it as they left it (node-lookup.ts takeBack). One gone already, or left
 * only inside a node that is itself out of the document (a deleted frame), is in no page: gone.
 */
function discard(nodes: ReadonlyArray<[SceneNode, string]>, made: Made, from: MadeFrom, kind: string, changes: Change[]): void {
  const stayed: SceneNode[] = [];
  // A copy not yet in its parent is one of both lists: said as the copy it is.
  const rest = made.strays.slice(from.strays).map((c): [SceneNode, string] => [c, "the unfinished copy"])
    .concat(madeNodes(made, from).map((c): [SceneNode, string] => [c, "the unfinished layer"]));
  const all = nodes.concat(rest);
  // Every node the build made: one holding a layer that is none of them (the designer's, moved into it) stays (takeBack).
  // A copy left out of its parent (clones.ts makeCopy) had its layers recorded by no one: they are its own, read now
  // (it is cleaned up in the same turn it was made, so nothing of the designer's can be in it).
  const everyNode = all.map(([n]) => n);
  for (const c of made.strays.slice(from.strays)) if (!removedWith(c)) copiedLayers(c, everyNode);
  // What an earlier op of the batch made is the batch's too (write-batch.ts batchMade): moved into this build, it goes
  // with it, as the batch's put-back would take it back anyway. Not once "Allow edits" is off: the batch's put-back
  // changes nothing then, so an earlier op's layer stays, and with it the layer of this build that holds it.
  const own = editsAllowedNow() ? batchMade(changes) : new Set<string>();
  for (const n of everyNode) own.add(n.id);
  for (const [n, what] of all) {
    // Below one that stayed: it stays with it, as it is (inDocument first: a removed node's parent throws when read).
    if (inDocument(n) && stayed.some((s) => below(n, s))) continue;
    try { takeBack([n], own); } catch { /* checked below */ }
    if (!inDocument(n)) continue;
    stayed.push(n);
    // What it owns: it and the build's layers below it (what stays with it); the build's others went, or stay as their own.
    const owns = everyNode.filter((m) => !removedWith(m) && below(m, n));
    changes.push({ applied: { id: n.id }, kind, what: what + " '" + n.name + "' (" + n.id + ")", on: n, made: true, owns, restore(_allowed, ours) { takeBack([n], ours); } });
  }
}
/** The nodes a build made, from `from` on: each node it made, then every layer of each copy it made (a layer the
 *  designer moved out of a copy is the build's too: removing the copy leaves it on the page). In order, outer ones first:
 *  takeBack skips a node already gone with one before it. */
export function madeNodes(made: Made, from: MadeFrom = START): SceneNode[] {
  return made.pairs.slice(from.pairs).map(([n]) => n).concat(made.layers.slice(from.layers));
}
/** `n` is `of` or below it. */
function below(n: BaseNode, of: BaseNode): boolean {
  for (let p: BaseNode | null = n; p; p = p.parent) if (p === of) return true;
  return false;
}

/** What a build made, as the reply counts it (`instances` and `clones` only when it made any). */
export function createdCount(made: Made): { frames: number; texts: number; instances?: number; svgs?: number; clones?: number; variants?: number } {
  const out: { frames: number; texts: number; instances?: number; svgs?: number; clones?: number; variants?: number } = { frames: made.frames, texts: made.texts };
  if (made.instances) out.instances = made.instances;
  if (made.svgs) out.svgs = made.svgs;
  if (made.clones) out.clones = made.clones;
  return out;
}

/** An empty build record over the resolved names `refs` and copies `clones`. */
export function newMade(refs: ResolvedRefs, clones: ReadonlyMap<TreeNodeSpec, CloneTarget>): Made {
  return { frames: 0, texts: 0, instances: 0, svgs: 0, clones: 0, handles: new Map<string, string>(), refs, copies: clones, styled: [], painted: [], effected: [], rich: [], patches: [], pairs: [], layers: [], strays: [] };
}

/** Where a build's own entries start in `made` (a keyed re-send builds several subtrees into one record). */
export interface MadeFrom { styled: number; painted: number; effected: number; rich: number; patches: number; pairs: number; layers: number; strays: number }
const START: MadeFrom = { styled: 0, painted: 0, effected: 0, rich: 0, patches: 0, pairs: 0, layers: 0, strays: 0 };
export const madeFrom = (made: Made): MadeFrom => ({ styled: made.styled.length, painted: made.painted.length, effected: made.effected.length, rich: made.rich.length, patches: made.patches.length, pairs: made.pairs.length, layers: made.layers.length, strays: made.strays.length });

/** Every node `made` holds from `from` on is still in the document (stillInDocument throws as missing): each node it
 *  made, and each layer of a copy it patched. Run once a build's last await is done (finish), and once a keyed re-send's
 *  last subtree is built (keyed.ts applyUpdate): a node of an earlier subtree, or a layer an earlier patch changed,
 *  deleted or detached at a later await is not counted, nor its handle returned. (A copy's other layers are the copy's
 *  own, not held: one the designer deletes from it is their edit of the result.) */
export function checkMade(made: Made, from: MadeFrom = START): void {
  for (const [n] of made.pairs.slice(from.pairs)) stillInDocument(n);
  for (const p of made.patches.slice(from.patches)) stillInDocument(p.node);
}

/** Once every node of a build is made: the text styles its texts name, then the patches of its copies, from `from` on
 *  (the one awaits; `consent` is checked after each). The designer can delete any node at any of them (node-lookup.ts):
 *  a text is checked before its style is set, a copy's layer before its patch, and once the last await is done every node
 *  the build made, so a build missing a node fails as missing (its caller removes what is left) and never lands without
 *  it. The page or frame it goes into is checked first (`consent`): gone, that is what the op fails on. */
async function finish(made: Made, from: MadeFrom, consent: () => void): Promise<void> {
  const specOf = (n: SceneNode): TreeNodeSpec | undefined => { const pair = made.pairs.find(([m]) => m === n); return pair && pair[1]; };
  for (const [text, style] of made.styled.slice(from.styled)) {
    stillInDocument(text);
    await text.setTextStyleIdAsync(style.id);
    consent();
    stillInDocument(text);
    placeAgain(text, specOf(text));
  }
  // Paint styles, over the paints the build set (a raw paint set after would detach one), before a text's runs colour it.
  for (const [n, k, style] of made.painted.slice(from.painted)) {
    stillInDocument(n);
    if (k === "fill") await n.setFillStyleIdAsync(style.id);
    else await n.setStrokeStyleIdAsync(style.id);
    consent();
  }
  // Effects last of a node's looks: a shadow's spread is drawn only on a frame that clips and has a visible fill, so they
  // go on once the clip (applyFrame) and the fill style (above) are set; then the effect style over them.
  for (const [n, effects, style] of made.effected.slice(from.effected)) {
    stillInDocument(n);
    if (effects) n.effects = effects.map((e) => boundEffect(e, made.refs.variables));
    if (style) { await n.setEffectStyleIdAsync(style.id); consent(); }
  }
  // Mixed formatting, over each text's style (set above: a style set after would replace it).
  for (const [text, spec, style] of made.rich.slice(from.rich)) {
    const runs = runsOf(spec);
    if (!runs) continue;
    const held = holding(text, consent);
    held();
    await applyRuns(text, runs, spec.font, style, runDeps(made.refs, held));
    placeAgain(text, spec);
  }
  for (const p of made.patches.slice(from.patches)) {
    stillInDocument(p.node);
    const grew = growsOn(p.node);
    await patchCopy(p.target, p.node, consent);
    consent();
    // The copy itself, when it is a text: a layer inside a copy has no place in the spec.
    if (p.node.type === "TEXT") { stillInDocument(p.node); placeAgain(p.node, specOf(p.node), grew); }
  }
  checkMade(made, from);
}

/** Stamp every node a keyed build made with the key and its own spec; a copy's layers are marked as the key's, with no
 *  spec of their own (keyed.ts reads the copy's spec off the copy). Only the layers the build made: one the designer
 *  moved into a copy during an await is theirs, never the key's (a re-send would remove it with the copy). */
export function stampAll(made: Made, key: string, from = 0): void {
  const ours = idsOf(madeNodes(made));
  for (const [n, s] of made.pairs.slice(from)) {
    stampNode(n, key, s);
    // A copy's layers, and the layers Figma's SVG import drew, are the key's, with no spec of their own.
    if (nodeKind(s) === "CLONE" || nodeKind(s) === "SVG") restamp(n, key, true, ours);
  }
}

/** The copy a spec node names (clones.ts), counted and recorded; its handle's id is the copy's. */
function copyOf(r: CloneTarget, s: TreeNodeSpec, made: Made): SceneNode {
  const copy = makeCopy(r, made.patches, made.strays);
  made.clones++;
  made.pairs.push([copy, s]);
  copiedLayers(copy, made.layers);
  if (s.handle) made.handles.set(s.handle, copy.id);
  return copy;
}
/** A copy as a child of `parent`, placed in it. */
function applyClone(s: TreeNodeSpec, parent: Parent, made: Made): SceneNode {
  const r = made.copies.get(s);
  if (!r) throw new Error("the copy of '" + String(s.clone) + "' was not resolved before the batch ran");
  const copy = copyOf(r, s, made);
  // Until it is in `parent`, removing the tree's root would not take it: a throw here removes it.
  try {
    parent.appendChild(copy);
    place(copy, s, parent);
  } catch (e) {
    try { copy.remove(); } catch { /* left for the build's cleanup (discard) */ }
    if (copy.parent !== parent && !copy.removed) made.strays.push(copy);
    throw e;
  }
  return copy;
}

/**
 * Build `spec` (a whole subtree) as the last child of the frame `parent`, with the names resolved in `made.refs`: a node
 * a keyed re-send adds or builds anew (keyed.ts). Its texts' styles are set before it returns (the one await; `consent`
 * is checked after each). Throws, leaving nothing behind, when Figma refuses a value.
 */
export async function buildSubtree(spec: TreeNodeSpec, parent: Parent, made: Made, consent: () => void, changes: Change[]): Promise<SceneNode> {
  // The frame it goes into was resolved before the batch ran: deleted or detached since (at an earlier op's await, or an
  // earlier subtree's), nothing is built into it; deleted during this one's own awaits, what was built is removed.
  stillInDocument(parent);
  const kind = nodeKind(spec);
  const from = madeFrom(made);
  let node: SceneNode | null = null;
  try {
    if (kind === "TEXT") { const t = figma.createText(); node = t; applyText(t, spec, parent, made); }
    else if (kind === "INSTANCE") node = applyInstance(spec, parent, made);
    else if (kind === "CLONE") node = applyClone(spec, parent, made);
    else if (kind === "SVG") node = applySvg(spec, parent, made);
    // A new variant of a set a re-send updates: a component, appended to the set.
    else if (spec.type === "COMPONENT") { const c = figma.createComponent(); node = c; applyFrame(c, spec, parent, made); }
    else { const f = figma.createFrame(); node = f; applyFrame(f, spec, parent, made); }
    changedNow();
    await finish(made, from, holding(parent, consent));
  } catch (e) {
    // An instance is made only once its component resolved: before that there is nothing to remove.
    const made0 = made.pairs[from.pairs];
    const n = node || (made0 ? made0[0] : null);
    discard(n ? [[n, "the unfinished node"]] : [], made, from, "created node", changes);
    throw e;
  }
  if (!node) throw new Error("the subtree '" + String(spec.name) + "' was not built");
  markCreated(node);
  return node;
}

/** The handles as a reply record, own properties all ("__proto__" included: defineProperty, not assignment). */
function handleRecord(m: ReadonlyMap<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of m) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  return out;
}

/** What a createTree holds from before its batch ran that is no longer in the document (node-lookup.ts): its page and
 *  section (places.ts destGone), the result a keyed re-send updates, a layer it copies (or one of its layers a copy
 *  patches). The error its lookup would have given, or null. A component it places or names is checked as the build
 *  uses it (applyInstance, fileDefs): the batch's names resolve together, so `refs` holds every op's. */
export function treeGone(t: TreeTarget): string | null {
  const dest = destGone(t.dest);
  if (dest !== null) return dest;
  if (t.update && !inDocument(t.update.root)) return noNode(t.update.root.id);
  for (const c of t.clones.values()) {
    if (!inDocument(c.source)) return noNode(c.source.id);
    for (const e of c.edits) if (!inDocument(e.node)) return noNode(e.node.id);
  }
  return null;
}

export interface Made {
  frames: number;
  texts: number;
  instances: number;
  /** SVG drawings (each a frame Figma's SVG import made) */
  svgs: number;
  /** copies of existing nodes */
  clones: number;
  handles: Map<string, string>;
  refs: ResolvedRefs;
  /** each copy of the spec, resolved (clones.ts) */
  copies: ReadonlyMap<TreeNodeSpec, CloneTarget>;
  /** the texts that name a text style, set once every node is made (it awaits) */
  styled: Array<[TextNode, TextStyle]>;
  /** the nodes that name a paint style for their fills or strokes, or an effect style for their effects, set once every
   *  node is made (it awaits) */
  painted: Array<[FrameNode | ComponentNode | ComponentSetNode | TextNode, "fill" | "stroke", PaintStyle]>;
  /** the nodes with effects or an effect style: set after the paint styles, once every node is made (it awaits) */
  effected: Array<[FrameNode | ComponentNode | ComponentSetNode | TextNode, EffectSpec[] | null, EffectStyle | null]>;
  /** the texts with runs (or a uniform link or list), set once their text styles are (text-runs.ts), with the style each
   *  node has */
  rich: Array<[TextNode, TreeNodeSpec, TextStyle | null]>;
  /** the patches of the copies' layers, set once every node is made (they can await) */
  patches: CopyPatch[];
  /** every node made, with the spec it was made from (a keyed spec stamps each with its own fields) */
  pairs: Array<[SceneNode, TreeNodeSpec]>;
  /** every layer below each copy made (clones.ts copiedLayers), and below each SVG drawing, outer ones first: made with
   *  it, so a build's cleanup and a put-back take back one the designer moved out of it */
  layers: SceneNode[];
  /** a copy that failed before it was put in its parent and that Figma would not remove: taken back (discard) with the
   *  build it was for */
  strays: SceneNode[];
}
type Parent = FrameNode | ComponentNode | ComponentSetNode;
type Built = FrameNode | ComponentNode | ComponentSetNode | TextNode | InstanceNode;

const ALIGN_MAIN = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY", "space-around": "SPACE_AROUND" } as const;
const ALIGN_CROSS = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", baseline: "BASELINE" } as const;
const SIZING = { fill: "FILL", hug: "HUG" } as const;

/** The node's paints: `fills` (each bound to its `tokens.color`), else one bound paint per name in `names` (the
 *  node's `tokens.fills` / `tokens.strokes` without the raw list). */
function paints(fills: readonly TreeFill[] | undefined, names: string | string[] | undefined, made: Made): Paint[] {
  if (fills) return fills.map((f) => (f.type === "image" ? imagePaint(f) : bindPaint(solid(f.color === undefined ? "#000000" : f.color, f.opacity), f.tokens && f.tokens.color, made)));
  return nameList(names).map((n) => bindPaint(solid("#000000"), n, made));
}
const nameList = (v: string | string[] | undefined): string[] => (v === undefined ? [] : typeof v === "string" ? [v] : v);
/** `p` bound to the variable `ref` resolved to (tree-refs.ts), or `p` itself without one. */
function bindPaint(p: SolidPaint, ref: string | undefined, made: Made): SolidPaint {
  if (ref === undefined) return p;
  return figma.variables.setBoundVariableForPaint(p, "color", variable(ref, made));
}
function variable(ref: string, made: Made): Variable {
  const v = made.refs.variables.get(ref);
  if (!v) throw new Error("variable '" + ref + "' was not resolved before the batch ran");
  return v;
}
/** What a text's runs need (text-runs.ts): the batch's resolved names, a raw paint, and `still` after every await. */
export function runDeps(refs: ResolvedRefs, still: () => void, loaded = true): RunDeps {
  return {
    loaded,
    textStyle: (ref) => {
      const st = refs.textStyles.get(ref);
      if (!st) throw new Error("text style '" + ref + "' was not resolved before the batch ran");
      return st;
    },
    variable: (ref) => {
      const v = refs.variables.get(ref);
      if (!v) throw new Error("variable '" + ref + "' was not resolved before the batch ran");
      return v;
    },
    paint: (c) => solid(c),
    still,
  };
}
/** Bind the spec's number tokens: last, as a raw value set afterwards would unbind it. */
function bindNumbers(n: Built, s: TreeNodeSpec, made: Made): void {
  const t = s.tokens;
  if (!t) return;
  for (const k of NUMBER_TOKEN_FIELDS) {
    const ref = t[k];
    if (ref !== undefined) n.setBoundVariable(k, variable(ref, made));
  }
}
export function solid(color: string, opacity?: number): SolidPaint {
  const c = parseHexColor(color);
  if (!c) throw new Error("'" + color + "' is not a hex colour"); // checkTree refused it already
  const alpha = (c.a === undefined ? 1 : c.a) * (opacity === undefined ? 1 : opacity);
  return alpha < 1 ? { type: "SOLID", color: { r: c.r, g: c.g, b: c.b }, opacity: alpha } : { type: "SOLID", color: { r: c.r, g: c.g, b: c.b } };
}

/** The props every node kind shares, then its place in the parent. Runs after the node is appended to `parent`. */
function common(n: Built, s: TreeNodeSpec, parent: Parent | null, made: Made): void {
  if (s.name !== undefined) n.name = s.name;
  if (s.hidden && parent) n.visible = false; // the root stays hidden until it is placed (buildTree)
  if (s.opacity !== undefined) n.opacity = s.opacity;
  const strokeNames = nameList(s.tokens && s.tokens.strokes);
  if (s.strokes || strokeNames.length) {
    // Each colour bound to the variable at its place (checkTree made the counts match), or one bound paint per name.
    if (s.strokes && s.strokes.colors) setStrokes(n, s.strokes.colors.map((c, i) => bindPaint(solid(c), strokeNames[i], made)));
    else if (strokeNames.length) setStrokes(n, paints(undefined, strokeNames, made));
  }
  if (s.strokes) {
    if (s.strokes.weight !== undefined) n.strokeWeight = s.strokes.weight;
    const w = s.strokes.weights;
    if (w && (n.type === "FRAME" || n.type === "COMPONENT" || n.type === "COMPONENT_SET")) {
      if (w.top !== undefined) n.strokeTopWeight = w.top;
      if (w.right !== undefined) n.strokeRightWeight = w.right;
      if (w.bottom !== undefined) n.strokeBottomWeight = w.bottom;
      if (w.left !== undefined) n.strokeLeftWeight = w.left;
    }
    if (s.strokes.align) n.strokeAlign = s.strokes.align === "inside" ? "INSIDE" : s.strokes.align === "outside" ? "OUTSIDE" : "CENTER";
  }
  // A paint style (`styles.fill`, `styles.stroke`; checkTree allows them on a frame or a text): set once every node is made.
  if (n.type !== "INSTANCE") for (const k of ["fill", "stroke"] as const) {
    const ref = s.styles && s.styles[k];
    if (ref === undefined) continue;
    const style = made.refs.paintStyles.get(ref);
    if (!style) throw new Error("paint style '" + ref + "' was not resolved before the batch ran");
    made.painted.push([n, k, style]);
  }
  // Shadows and blurs (checkTree allows them on a frame or a text), each bound to the variables its `tokens` name, and an
  // effect style (`styles.effect`) over them: set once every node is made, after its paint styles (finish).
  if (n.type !== "INSTANCE") {
    const ref = s.styles && s.styles.effect;
    const style = ref === undefined ? null : made.refs.effectStyles.get(ref);
    if (ref !== undefined && !style) throw new Error("effect style '" + ref + "' was not resolved before the batch ran");
    if (s.effects || style) made.effected.push([n, s.effects || null, style || null]);
  }
  if (s.handle) made.handles.set(s.handle, n.id);
  if (parent) place(n, s, parent);
}

/** A node's place in its parent: out of the flow, its grow and alignment in an auto-layout parent, else its x/y. */
function place(n: SceneNode, s: TreeNodeSpec, parent: Parent): void {
  const inFlex = parent.layoutMode !== "NONE";
  if (inFlex && (s.absolute || s.grow !== undefined || s.alignSelf)) {
    // Every layer a frame holds can be placed in its flow; a copy of an exotic one (a widget) says so.
    if (!("layoutPositioning" in n)) throw new Error("'" + n.name + "' (a " + n.type + ") cannot be placed in an auto-layout flow");
    if (s.absolute) n.layoutPositioning = "ABSOLUTE";
    if (s.grow !== undefined) n.layoutGrow = s.grow;
    if (s.alignSelf) n.layoutAlign = s.alignSelf === "min" ? "MIN" : s.alignSelf === "center" ? "CENTER" : s.alignSelf === "max" ? "MAX" : "STRETCH";
  }
  if (!inFlex || s.absolute) {
    if (s.x !== undefined) n.x = s.x;
    if (s.y !== undefined) n.y = s.y;
  }
}

const AXES = ["x", "y"] as const;
type Axis = (typeof AXES)[number];
/** The axes a text's box follows its words on: both when it sizes to its content, its height alone at a fixed width. */
const growsOn = (n: SceneNode): readonly Axis[] => (n.type !== "TEXT" ? [] : n.textAutoResize === "WIDTH_AND_HEIGHT" ? AXES : n.textAutoResize === "HEIGHT" ? ["y"] : []);
/** Whether `n`'s own x / y place it: a frame's child, out of its auto-layout flow. */
const placedByXY = (n: SceneNode): boolean => !!n.parent && "layoutMode" in n.parent && !inFlow(n);

/** A text grows from the edge or middle it is aligned on when its words, a style or a run change its size: a centred or
 *  right-aligned one that sizes to its content sideways (seen live, #441), a middle- or bottom-aligned one upwards, at a
 *  fixed width too (#525). Back to the place its spec gives, on the axes it grows on. A frame's child only, where `place`
 *  put it. `grew`: the axes it grew on before the change, whatever it does now. */
export function placeAgain(t: SceneNode, s: TreeNodeSpec | undefined, grew: readonly Axis[] = []): void {
  if (!s || !placedByXY(t)) return;
  const now = growsOn(t);
  for (const k of AXES) { const v = s[k]; if (v !== undefined && (now.includes(k) || grew.includes(k))) t[k] = v; }
}
/** The same for a text a re-send keeps (#514), asked before its words or font change. The answer is called after each
 *  step that changes them, and gives the axes those steps have moved off the spec's place. Only an axis on that place
 *  before, and only a shift the text's own growth makes, from the step's alignment, give or take the pixel Figma rounds a
 *  middle-aligned one by: another shift is the designer's, who can drag it at one of the step's awaits. */
export function standing(n: SceneNode, s: TreeNodeSpec): () => Axis[] {
  if (n.type !== "TEXT" || !placedByXY(n)) return () => [];
  const read = (): { x: number; y: number; w: number; h: number; on: readonly Axis[]; ax: number; ay: number } => ({
    x: n.x, y: n.y, w: n.width, h: n.height, on: growsOn(n),
    ax: n.textAlignHorizontal === "CENTER" ? 0.5 : n.textAlignHorizontal === "RIGHT" ? 1 : 0,
    ay: n.textAlignVertical === "CENTER" ? 0.5 : n.textAlignVertical === "BOTTOM" ? 1 : 0,
  });
  let was = read();
  // Figma keeps a place in single precision, so it may not read back quite as the spec says it.
  let on = AXES.filter((k) => { const to = s[k]; return to !== undefined && Math.abs(was[k] - to) < 0.01; });
  const moved = new Set<Axis>();
  return () => {
    const now = read();
    on = on.filter((k) => {
      const by = now[k] - was[k];
      if (by === 0) return true;
      const grew = k === "x" ? (now.w - was.w) * was.ax : (now.h - was.h) * was.ay;
      if (!(was.on.includes(k) || now.on.includes(k)) || Math.abs(by + grew) > 1) { moved.delete(k); return false; }
      moved.add(k);
      return true;
    });
    was = now;
    return AXES.filter((k) => moved.has(k));
  };
}

function sizing(n: Built, s: TreeNodeSpec): void {
  // A variant fills its set only once it is in it (buildComponent sizes it again there).
  const p = n.parent;
  const inFlex = !!p && "layoutMode" in p && p.layoutMode !== "NONE";
  if (s.widthMode && (s.widthMode !== "fill" || inFlex)) n.layoutSizingHorizontal = SIZING[s.widthMode];
  if (s.heightMode && (s.heightMode !== "fill" || inFlex)) n.layoutSizingVertical = SIZING[s.heightMode];
}

/** A frame's fields (a component's and a set's too), then its children unless `withChildren` is false (a set's children
 *  are its variants, built apart). */
function applyFrame(f: FrameNode | ComponentNode | ComponentSetNode, s: TreeNodeSpec, parent: Parent | null, made: Made, withChildren = true): void {
  if (f.type === "FRAME") made.frames++;
  made.pairs.push([f, s]);
  if (parent) parent.appendChild(f);
  setFills(f, paints(s.fills, s.tokens && s.tokens.fills, made));
  f.clipsContent = s.clip === true;
  if (typeof s.radius === "number") f.cornerRadius = s.radius;
  else if (s.radius) {
    if (s.radius.tl !== undefined) f.topLeftRadius = s.radius.tl;
    if (s.radius.tr !== undefined) f.topRightRadius = s.radius.tr;
    if (s.radius.br !== undefined) f.bottomRightRadius = s.radius.br;
    if (s.radius.bl !== undefined) f.bottomLeftRadius = s.radius.bl;
  }
  const l = s.layout;
  if (l && l.display === "flex") {
    f.layoutMode = l.flexDirection === "column" ? "VERTICAL" : "HORIZONTAL";
    if (l.gap !== undefined) f.itemSpacing = l.gap;
    const p = l.padding;
    if (p) {
      f.paddingTop = p[0] || 0;
      f.paddingRight = p[1] || 0;
      f.paddingBottom = p[2] || 0;
      f.paddingLeft = p[3] || 0;
    }
    if (l.justifyContent) f.primaryAxisAlignItems = ALIGN_MAIN[l.justifyContent];
    if (l.alignItems) f.counterAxisAlignItems = ALIGN_CROSS[l.alignItems];
    if (l.flexWrap) f.layoutWrap = "WRAP";
    const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
    if (l.flexWrap && track !== undefined) f.counterAxisSpacing = track;
    if (l.alignContent) f.counterAxisAlignContent = "SPACE_BETWEEN";
    if (l.reverseZ) f.itemReverseZIndex = true;
    if (s.strokesInLayout) f.strokesIncludedInLayout = true; // applicable only with auto-layout (checkTree warns otherwise)
  }
  const { w, h } = givenSize(s);
  if (w !== undefined && h !== undefined) f.resize(w, h);
  else if (w !== undefined || h !== undefined) f.resize(w !== undefined ? w : f.width, h !== undefined ? h : f.height);
  // A frame's sizing is said explicitly: FIXED is the read's default, and a new auto-layout frame's own may differ.
  if (l && l.display === "flex" || parent && parent.layoutMode !== "NONE") {
    f.layoutSizingHorizontal = "FIXED";
    f.layoutSizingVertical = "FIXED";
  }
  common(f, s, parent, made);
  if (s.sizeLimits) {
    const m = s.sizeLimits;
    if (m.minWidth !== undefined) f.minWidth = m.minWidth;
    if (m.maxWidth !== undefined) f.maxWidth = m.maxWidth;
    if (m.minHeight !== undefined) f.minHeight = m.minHeight;
    if (m.maxHeight !== undefined) f.maxHeight = m.maxHeight;
  }
  for (const c of withChildren ? s.children || [] : []) {
    const kind = nodeKind(c);
    if (kind === "TEXT") applyText(figma.createText(), c, f, made);
    else if (kind === "INSTANCE") applyInstance(c, f, made);
    else if (kind === "CLONE") applyClone(c, f, made);
    else if (kind === "SVG") applySvg(c, f, made);
    else applyFrame(figma.createFrame(), c, f, made);
  }
  // After the children: a hugging frame sizes to them, and a fill needs the parent's layout in place (it is).
  sizing(f, s);
  bindNumbers(f, s, made);
}

/**
 * An SVG drawing (#177): the markup (checked whole by checkTree: svg-spec.ts) drawn by Figma's own SVG import, a frame of
 * vectors, in `parent`. Its one `color` (bound to `tokens.color` when given) goes on every solid paint of the drawing; a
 * `box` (or a `fill` sizing) scales it, every layer of it set to scale with the frame first.
 */
function applySvg(s: TreeNodeSpec, parent: Parent, made: Made): FrameNode {
  // An `svgFile` is read into `svg` by the MCP server before the batch is sent: without it, nothing was read.
  if (typeof s.svg !== "string") throw new Error("the SVG of '" + String(s.svgFile !== undefined ? s.svgFile : s.name) + "' was not read before the batch ran (an `svgFile` is read by the MCP server)");
  let f: FrameNode;
  try { f = figma.createNodeFromSvg(s.svg); } catch (e) {
    throw new Error("Figma could not draw the SVG" + (s.name !== undefined ? " '" + s.name + "'" : "") + ": " + (e instanceof Error ? e.message : String(e)));
  }
  made.svgs++;
  made.pairs.push([f, s]);
  copiedLayers(f, made.layers);
  parent.appendChild(f);
  const ref = s.tokens && s.tokens.color;
  if (s.color !== undefined || ref !== undefined) recolour(f, s.color, ref, made);
  if (s.box || s.widthMode || s.heightMode) {
    // Scaled, not cropped: resize moves each layer by its constraints.
    for (const n of f.findAll(() => true)) if ("constraints" in n) n.constraints = { horizontal: "SCALE", vertical: "SCALE" };
    if (s.box) f.resize(s.box.w, s.box.h);
  }
  common(f, s, parent, made);
  sizing(f, s);
  bindNumbers(f, s, made);
  return f;
}
/** Every solid fill and stroke of the drawing below `f` in `color` (each keeping its own opacity and visibility), bound to
 *  the variable `ref` resolved to when given (a raw black under it when no colour is). Gradients and pictures stay. */
function recolour(f: FrameNode, color: string | undefined, ref: string | undefined, made: Made): void {
  const raw = solid(color === undefined ? "#000000" : color);
  const alpha = raw.opacity === undefined ? 1 : raw.opacity;
  const swap = (list: readonly Paint[]): Paint[] => list.map((p) => {
    if (p.type !== "SOLID") return p;
    const own = p.opacity === undefined ? 1 : p.opacity;
    const next: SolidPaint = { type: "SOLID", color: raw.color, opacity: own * alpha, visible: p.visible !== false, blendMode: p.blendMode === undefined ? "NORMAL" : p.blendMode };
    return bindPaint(next, ref, made);
  });
  for (const n of f.findAll(() => true)) {
    // A text the markup made keeps its colour (as the grammar says): its font is the import's, which the batch neither
    // checked nor loaded, and a text's paints are text properties.
    if (n.type === "TEXT") continue;
    if ("fills" in n && isList(n.fills) && n.fills.length) setFills(n, swap(n.fills));
    if ("strokes" in n && n.strokes.length) setStrokes(n, swap(n.strokes));
  }
}

/** An instance of the component the spec named (resolved by tree-refs.ts), with its property values. */
function applyInstance(s: TreeNodeSpec, parent: Parent, made: Made): InstanceNode {
  const r = made.refs.instances.get(s);
  if (!r) throw new Error("component '" + String(s.component) + "' was not resolved before the batch ran");
  // Resolved before the batch ran: deleted since (soft-deleted, a main component stays for its instances), it is missing.
  if (!inDocument(r.main)) throw new Error(noNode(r.main.id, "component"));
  made.instances++;
  const inst = r.main.createInstance();
  made.pairs.push([inst, s]);
  parent.appendChild(inst);
  if (Object.keys(r.props).length) inst.setProperties(r.props);
  if (s.box) inst.resize(s.box.w, s.box.h);
  common(inst, s, parent, made);
  sizing(inst, s);
  bindNumbers(inst, s, made);
  return inst;
}

function applyText(t: TextNode, s: TreeNodeSpec, parent: Parent, made: Made): void {
  made.texts++;
  made.pairs.push([t, s]);
  parent.appendChild(t);
  const font = s.font || {};
  const styleRef = s.styles && s.styles.text;
  const style = styleRef !== undefined ? made.refs.textStyles.get(styleRef) : undefined;
  if (styleRef !== undefined && !style) throw new Error("text style '" + styleRef + "' was not resolved before the batch ran");
  if (style) {
    // The style's own font (loaded by resolveTreeOps); the style itself is set once every node is made (buildTree).
    t.fontName = style.fontName;
    made.styled.push([t, style]);
  } else {
    const { family, weight } = fontOf(font);
    // Loaded by resolveTreeOps, which also checked every axis against the family. An axis left out keeps the style's.
    const vs = font.variationSettings;
    t.fontName = vs && Object.keys(vs).length ? { family, style: weight, variationSettings: vs } : { family, style: weight };
    if (font.size !== undefined) t.fontSize = font.size;
  }
  t.characters = textOf(s);
  const fillNames = s.tokens && s.tokens.fills;
  if (s.fills || fillNames !== undefined) setFills(t, paints(s.fills, fillNames, made));
  else if (font.color) t.fills = [solid(font.color)];
  if (font.align) t.textAlignHorizontal = font.align === "justified" ? "JUSTIFIED" : font.align === "center" ? "CENTER" : font.align === "right" ? "RIGHT" : "LEFT";
  if (font.valign) t.textAlignVertical = font.valign === "center" ? "CENTER" : "BOTTOM";
  // A text style sets these (checkTree warned that they are not set on a styled text).
  if (!style) {
    if (font.lineHeight) t.lineHeight = LINE_HEIGHT(font.lineHeight);
    if (font.letterSpacing) t.letterSpacing = LETTER_SPACING(font.letterSpacing);
    if (font.case) t.textCase = TEXT_CASE(font.case);
    if (font.decoration) t.textDecoration = DECORATION(font.decoration);
  }
  // Box first (resize fixes the size), then how the box follows the text: the read writes `autoResize` only when it
  // is not NONE, so a box without it is a fixed box, and neither keeps Figma's default (grow with the text).
  if (s.box) t.resize(s.box.w, s.box.h);
  if (s.autoResize) t.textAutoResize = s.autoResize === "height" ? "HEIGHT" : s.autoResize === "truncate" ? "TRUNCATE" : "WIDTH_AND_HEIGHT";
  else if (s.box) t.textAutoResize = "NONE";
  if (s.truncate) t.textTruncation = "ENDING";
  if (s.maxLines !== undefined && s.truncate) t.maxLines = s.maxLines; // only with truncation (checkTree warns otherwise)
  if (runsOf(s)) made.rich.push([t, s, style || null]);
  common(t, s, parent, made);
  sizing(t, s);
  bindNumbers(t, s, made);
}

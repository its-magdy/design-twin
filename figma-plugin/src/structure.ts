// Moving and deleting layers (writes: move, delete; docs/write-plane-spec.md decisions 17 and 24). Any layer of the file
// may be moved or deleted, the ones this plugin session did not create (session.ts keeps the list) included, within
// limits that keep the designer's work safe:
//   - never a page or the document, nor a layer inside an instance (its layers are its main component's);
//   - never a locked layer, one inside a locked layer, nor into a locked layer: Figma's lock is the designer's "leave this
//     alone", which a plugin could otherwise write through;
//   - a delete never takes a main component or component set the session did not create (its instances would be left
//     pointing at a deleted component), nor a locked layer below the one named; a batch's deletes take at most
//     DELETE_LAYER_LIMIT layers the session did not create;
//   - a variant stays in its set, a set takes no layer from outside it, and a section moves only onto a page or into a
//     section.
// A delete that takes a layer the session did not create always waits for the designer's review (review-policy.ts): it
// is the one change the batch's put-back cannot undo.
//
// Both are resolved before the batch runs, every problem listed: the node exists and may be moved or deleted (for a
// delete, everything below it too: a delete takes it all), the new parent exists, can hold children, is not inside an
// instance and is not the node itself or below it, and the index fits. What an earlier op of the same batch can change
// (what a parent holds, where a node sits) is checked up front only when no earlier op could have changed it, and
// always again right before the op runs.
//
// A move is a Change: it keeps the parent, the place among its siblings and the x/y the node had, and a later op failing
// puts it back. A deleted node cannot be brought back through the Plugin API, so writes.ts runs the deletes last, once
// every other op of the batch has landed and every delete has been checked again: a batch never needs to undo one. The
// batch is one undo step (decision 16), so the designer's Cmd-Z in Figma brings a deleted layer back.
//
// Plugin API facts this leans on (@figma/plugin-typings): insertChild(index, child) reparents (or reorders) a node (what
// the index counts within one parent: node-lookup.ts putAt);
// appendChild adds it last; reparenting "is subject to many restrictions" and throws when Figma refuses it (the batch is
// then put back); a node inside an instance cannot take new children; `locked` does not stop a plugin writing a node
// (so the write refuses it itself); remove() takes the node and all of its children; under documentAccess
// "dynamic-page" a page must be loaded (loadAsync) before a node is appended to it.
import type { AppliedWrite, WriteOp } from "../../bridge/src/commands.ts";
import { createdThisSession, layersTaken, markCreated } from "./session";
import { changesBefore, leavesLayout } from "./patch";
import { newRestorePass, type Change, type OpProblem } from "./write-batch";
import { addPlace, addSize, addField, coordTo, fieldTo, inFlow, isGroup, joined, keptSentence, resizeTo, same, sizeTo, sizingField, sizingTo, watch } from "./kept";
import { goneFrom, inDocument, nodeById, putAt, stillInDocument } from "./node-lookup";
import { pageHolding } from "./places";
import { intoLocked, lockedAround } from "./locks";

type Parent = PageNode | (SceneNode & ChildrenMixin);
export interface MoveTarget { node: SceneNode; parent: Parent; index: number | undefined }
export interface DeleteTarget { node: SceneNode }

/** The most layers this plugin session did not create that one batch's deletes may take (decision 24). Fixed. */
export const DELETE_LAYER_LIMIT = 500;

const label = (n: BaseNode): string => "'" + n.name + "' (" + n.id + ")";
const plural = (n: number, one: string, many: string = one + "s"): string => n + " " + (n === 1 ? one : many);

/** The instance `n` is part of (itself, or one above it), or null. */
function instanceAround(n: BaseNode): BaseNode | null {
  for (let p: BaseNode | null = n; p; p = p.parent) if (p.type === "INSTANCE") return p;
  return null;
}
/** `n` is `of` or below it. */
function within(n: BaseNode, of: BaseNode): boolean {
  for (let p: BaseNode | null = n; p; p = p.parent) if (p.id === of.id) return true;
  return false;
}
/** Why the layer itself may not be moved or deleted at all, wherever it is going (null when it may): it is inside an
 *  instance, or locked or inside a locked layer. */
function nodeProblem(node: SceneNode, verb: "moved" | "deleted"): string | null {
  const inst = node.parent ? instanceAround(node.parent) : null;
  if (inst) return "node " + label(node) + " is inside the instance " + label(inst) + ": an instance's layers are its main component's and cannot be " + verb + " on their own (hide it with a patch `hidden: true`, or change the main component)";
  const lock = lockedAround(node);
  if (lock) return "node " + label(node) + (lock === node ? " is locked" : " is inside the locked layer " + label(lock)) + ": the designer locked it, so a write leaves it alone (unlock it in Figma first)";
  return null;
}
/** What is wrong with deleting `node` and everything below it, in the file as it is now (null when nothing): a locked
 *  layer below it, or a main component or set this session did not create (its instances would lose it). */
function deleteProblem(node: SceneNode): string | null {
  return deleteProblemOver(node, layersTaken(node));
}
/** deleteProblem over `layers`: what the delete of `node` takes (the file as it is, or as the batch's moves leave it). */
function deleteProblemOver(node: SceneNode, layers: readonly BaseNode[]): string | null {
  for (const n of layers) {
    if (n !== node && "locked" in n && n.locked) return "node " + label(node) + " holds the locked layer " + label(n) + "; a delete takes everything below a node, and a write leaves a locked layer alone (unlock it in Figma first)";
    if ((n.type === "COMPONENT" || n.type === "COMPONENT_SET") && !createdThisSession(n.id)) {
      const what = n.type === "COMPONENT_SET" ? "component set " : n.parent && n.parent.type === "COMPONENT_SET" ? "variant " : "main component ";
      return "node " + label(node) + (n === node ? " is a " + what.trim() : " holds the " + what + label(n)) + " this plugin session did not create; its instances would be left pointing at a deleted component, so a write does not delete one (delete it in Figma, where its instances show)";
    }
  }
  return null;
}
/** Why `node` may not be removed with everything below it, in the file as it is now (null when it may): what a delete
 *  of it would refuse (replaceWithInstance removes the layer it swaps, swaps.ts). */
export function removalProblem(node: SceneNode): string | null {
  return nodeProblem(node, "deleted") || deleteProblem(node);
}
/** What is wrong with moving `node` into `parent` at `index` in the file as it is now (null when nothing): the parent is
 *  not in an instance, not locked, not the node or below it; a variant stays in its set, a set takes nothing from
 *  outside it, a section goes onto a page or into a section; and the index fits its children. */
function placeProblem(node: SceneNode, parent: BaseNode & ChildrenMixin, index: number | undefined): string | null {
  const kind = moveProblem(node, parent);
  if (kind) return kind;
  if (within(parent, node)) return "parent " + label(parent) + " is " + (parent.id === node.id ? "the node itself" : "inside the node") + "; a node cannot move into itself";
  const same = !!node.parent && node.parent.id === parent.id;
  const room = parent.children.length - (same ? 1 : 0);
  if (index !== undefined && index > room) return "index " + index + " is past the end: " + label(parent) + " would have " + room + " other child" + (room === 1 ? "" : "ren") + " (0 is first; leave `index` out for last)";
  return null;
}
/** What is wrong with moving `node` into `parent` that no op of the batch can change (a write sets no lock and changes
 *  no node's type; a variant's set and an instance are what they are): the node itself, the parent in an instance or
 *  locked, a variant leaving its set, a layer into a set, a section into a frame. Checked up front always, so such a
 *  move is refused before anything runs, and again right before it runs. */
function moveProblem(node: SceneNode, parent: BaseNode & ChildrenMixin): string | null {
  const own = nodeProblem(node, "moved");
  if (own) return own;
  const inst = instanceAround(parent);
  if (inst) return "parent " + label(parent) + " is " + (inst === parent ? "an instance" : "inside the instance " + label(inst)) + ", which cannot take new children";
  const lock = intoLocked(parent);
  if (lock !== null) return lock;
  const from = node.parent;
  const same = !!from && from.id === parent.id;
  if (from && from.type === "COMPONENT_SET" && !same) return "node " + label(node) + " is a variant of the set " + label(from) + "; a variant moves only within its set (a set's variants come from its variant table: re-send the set's spec without it)";
  if (parent.type === "COMPONENT_SET" && !same) return "parent " + label(parent) + " is a component set; a set takes no layer from outside it (its variants come from its variant table)";
  if (node.type === "SECTION" && parent.type !== "PAGE" && parent.type !== "SECTION") return "node " + label(node) + " is a section, which goes only onto a page or into another section; parent " + label(parent) + " is a " + parent.type;
  return null;
}
const NO_MOVES: ReadonlyMap<number, MoveTarget> = new Map();
/** The layers the batch's deletes take that this session did not create, each once — in the tree as the batch's
 *  `moves` will leave it (none given: the tree as it is now, after they ran). */
function existingOfDeletes(deletes: Iterable<DeleteTarget>, moves: ReadonlyMap<number, MoveTarget> = NO_MOVES): Set<string> {
  const ids = new Set<string>();
  for (const t of deletes) for (const id of layersDeletedWith(t.node, moves)) if (!createdThisSession(id)) ids.add(id);
  return ids;
}
/** The main component `n` is in (itself or up the chain), or null — not a set: a set's own variants reordered, or one
 *  deleted, changes no instance's layers. */
export function componentHolding(n: BaseNode | null): ComponentNode | null {
  for (let p: BaseNode | null = n; p; p = p.parent) {
    if (p.type === "COMPONENT_SET") return null;
    if (p.type === "COMPONENT") return p;
    if (p.type === "PAGE" || p.type === "DOCUMENT") return null;
  }
  return null;
}
/** The main components among `layers`, a set standing for its variants. */
export function mainsAmong(layers: readonly BaseNode[]): Array<ComponentNode | ComponentSetNode> {
  const all = layers.filter((n): n is ComponentNode | ComponentSetNode => n.type === "COMPONENT" || n.type === "COMPONENT_SET");
  return all.filter((n) => !n.parent || n.parent.type !== "COMPONENT_SET" || all.indexOf(n.parent) < 0);
}
/** The main component a removal of `node` changes, in the file as it is now: the one it is in, or one it takes (null:
 *  none). A source edit: the batch waits for the designer (writes.ts asks again right before the deletes). */
export function mainRemovedWith(node: BaseNode): ComponentNode | ComponentSetNode | null {
  return componentHolding(node.parent) || mainsAmong(layersTaken(node))[0] || null;
}
/** The main components a move changes: the one the layer leaves and the one it joins (each once) — a layer moved
 *  into, out of or within a main component changes its instances, so it is a source edit (decision 24), as a patch of
 *  a layer in one is. */
export function movedComponents(t: { node: BaseNode; parent: BaseNode }): ComponentNode[] {
  const out: ComponentNode[] = [];
  for (const c of [componentHolding(t.node.parent), componentHolding(t.parent)]) if (c && out.indexOf(c) < 0) out.push(c);
  return out;
}

/** A delete whose node a later delete of the same batch takes too (below it, once the batch's moves have run): refused,
 *  so each layer is deleted and counted once (a delete after the one taking it is refused as every op naming a node the
 *  batch deletes). */
export function nestedDeletes(list: readonly WriteOp[], deletes: ReadonlyMap<number, DeleteTarget>, moves: ReadonlyMap<number, MoveTarget>): OpProblem[] {
  const out: OpProblem[] = [];
  const sets = [...deletes].map(([i, t]): [number, Set<string>] => [i, idsDeletedWith(t.node, moves)]);
  for (const [i, t] of deletes) {
    // Only a delete that comes before the one taking it: the other order is writes.ts deleteConflicts' (and the dry
    // run's) rule for any op naming a node a delete of the batch removes.
    for (const [j, ids] of sets) {
      if (j <= i || !ids.has(t.node.id)) continue;
      out.push({ index: i, op: String(list[i] ? list[i].op : "delete"), message: "`nodeId` '" + t.node.id + "' is deleted with " + label(t.node.parent || t.node) + " by ops[" + j + "] of this batch too; drop one of the two" });
      break;
    }
  }
  return out;
}

/** How many layers the batch's deletes take that this plugin session did not create, each once: a batch whose count is
 *  not 0 always waits for the designer (review-policy.ts `existingDeletes`). */
export function existingDeleteCount(deletes: Iterable<DeleteTarget>, moves: ReadonlyMap<number, MoveTarget> = NO_MOVES): number {
  return existingOfDeletes(deletes, moves).size;
}
/** The batch's deletes over DELETE_LAYER_LIMIT existing layers: the refusal, or null. */
function overLimit(deletes: Iterable<DeleteTarget>, moves: ReadonlyMap<number, MoveTarget> = NO_MOVES): string | null {
  const n = existingOfDeletes(deletes, moves).size;
  return n > DELETE_LAYER_LIMIT
    ? "the batch's deletes take " + plural(n, "layer") + " this plugin session did not create, over the " + DELETE_LAYER_LIMIT + " one batch may delete; delete fewer at a time, or in Figma"
    : null;
}

/**
 * Resolve every move and delete op of a batch against the file and this session. What can only change by an earlier
 * op of the same batch — where a node sits, what a parent holds, what a delete takes with it — is checked here when no
 * earlier op could have changed it (`changesBefore`), and otherwise right before the op runs (applyMove, the deletes'
 * own check in writes.ts), against the file as the earlier ops left it. Whether the node itself may go (in an
 * instance, locked, a main component the session did not create) is checked here always.
 */
export async function resolveStructureOps(ops: readonly WriteOp[], changesBefore: (index: number) => boolean): Promise<{ moves: Map<number, MoveTarget>; deletes: Map<number, DeleteTarget>; problems: OpProblem[] }> {
  const moves = new Map<number, MoveTarget>();
  const deletes = new Map<number, DeleteTarget>();
  const problems: OpProblem[] = [];
  // Deletes run after every other op, so any other op in the batch can change what a delete takes with it.
  const others = ops.some((o) => !leavesLayout(o));
  for (const [index, op] of ops.entries()) {
    if (op.op !== "move" && op.op !== "delete") continue;
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    const nd = op.nodeId ? await nodeById(op.nodeId) : null;
    if (!nd) { bad("no node with id '" + String(op.nodeId) + "' (invalid or removed)"); continue; }
    if (nd.type === "DOCUMENT" || nd.type === "PAGE") { bad(label(nd) + " is a " + nd.type + "; a write moves or deletes layers, never a page or the document"); continue; }
    const node = nd;
    // dynamic-page: its page loaded before what is below it is read.
    const pg = pageHolding(node);
    if (pg) await pg.loadAsync();
    if (goneFrom(node, bad)) continue; // held across the page load (node-lookup.ts)
    if (op.op === "delete") {
      const own = nodeProblem(node, "deleted");
      if (own) { bad(own); continue; }
      // The node itself: a main component the session did not create is refused whatever the batch does first.
      const self = (node.type === "COMPONENT" || node.type === "COMPONENT_SET") ? deleteProblem(node) : null;
      if (self) { bad(self); continue; }
      const below = others ? null : deleteProblem(node);
      if (below) { bad(below); continue; }
      deletes.set(index, { node });
      continue;
    }
    const pd = op.parentId ? await nodeById(op.parentId) : null;
    if (!pd) { bad("no parent with id '" + String(op.parentId) + "' (invalid or removed)"); continue; }
    if (pd.type === "DOCUMENT" || !("insertChild" in pd)) { bad("parent " + label(pd) + " is a " + pd.type + ", which cannot have children"); continue; }
    // dynamic-page: the new parent's page loaded before its children are read or it is appended to (a frame or section
    // on another page too, not only a page itself).
    const into = pd.type === "PAGE" ? pd : pageHolding(pd);
    if (into) await into.loadAsync();
    // Both held across the lookup and the page load (node-lookup.ts): gone by then, missing, as their lookups would say.
    if (goneFrom(node, bad) || goneFrom(pd, bad, "parent")) continue;
    const own = moveProblem(node, pd);
    if (own) { bad(own); continue; }
    if (!changesBefore(index)) {
      const wrong = placeProblem(node, pd, op.index);
      if (wrong) { bad(wrong); continue; }
    }
    moves.set(index, { node, parent: pd, index: op.index });
  }
  // What a delete takes once the batch's moves have run, checked up front too (a patch, a create or a keyed re-send
  // cannot put a locked layer or the designer's main component below a node; only a move can, and its target is
  // known), so such a refusal never waits for the designer's Apply. It is checked again right before the deletes run.
  if (others) {
    for (const [index, t] of deletes) {
      const wrong = deleteProblemOver(t.node, layerNodesDeletedWith(t.node, moves));
      if (wrong) { problems.push({ index, op: "delete", message: wrong }); deletes.delete(index); }
    }
  }
  // The limit is the batch's: counted over every delete, each layer once.
  const first = [...deletes.keys()][0];
  const over = overLimit(deletes.values(), moves);
  if (over && first !== undefined) problems.push({ index: first, op: "delete", message: over });
  return { moves, deletes, problems };
}

/** A delete's own check, right before the deletes run: the node is still in the document and may still go, and nothing
 *  below it is locked or a main component the session did not create (an earlier op of the batch may have changed what
 *  is below it). Throws. */
export function checkDelete(t: DeleteTarget): void {
  stillInDocument(t.node); // resolved before the batch ran: deleted since, it fails as its lookup would have
  const wrong = nodeProblem(t.node, "deleted") || deleteProblem(t.node);
  if (wrong) throw new Error(wrong);
}
/** What someone moved while the batch ran so that a removal would take more than its own layer: a layer the batch removes
 *  now inside another it removes, or a layer the batch made (`owns`) now inside one. Null when there is none. Asked right
 *  before the first removal, in the file as it is (nestedDeletes and the conflicts of writes.ts ask as the batch
 *  resolves). The outer removal takes the inner layer, so its own would fail with layers already gone, in either order: a
 *  group goes with the last layer removed from it. A made layer would be lost and still reported as made; `swapped`,
 *  each swap's new instance by op index, may not be deleted either: its layer would go with nothing in its place. */
export function nestedNow(deletes: ReadonlyMap<number, DeleteTarget>, swapped: ReadonlyMap<number, SceneNode>, owns: Iterable<SceneNode>): { index: number; message: string } | null {
  const byId = new Map<string, number>();
  for (const [i, t] of deletes) byId.set(t.node.id, i);
  const around = (from: BaseNode | null): { index: number; what: string } | null => {
    for (let p = from; p; p = p.parent) { const i = byId.get(p.id); if (i !== undefined) return { index: i, what: label(p) + ", which ops[" + i + "] " + (swapped.has(i) ? "replaces" : "deletes") }; }
    return null;
  };
  const why = " (a layer was moved while the batch ran); no delete ran — ";
  for (const [index, t] of deletes) {
    if (!inDocument(t.node)) continue; // checkDelete says so
    const outer = around(t.node.parent);
    if (outer) return { index, message: "node " + label(t.node) + " is now inside " + outer.what + " too" + why + "move it out, or drop one of the two, and send the batch again" };
    const inst = swapped.get(index);
    if (inst && !inDocument(inst)) return { index, message: "the instance made for " + label(t.node) + " was deleted while the batch ran; no delete ran — send the batch again" };
  }
  if (deletes.size) for (const n of owns) {
    if (!inDocument(n)) continue;
    const holds = around(n.parent);
    if (holds) return { index: holds.index, message: "the new layer " + label(n) + " is now inside " + holds.what + why + "send the batch again" };
  }
  return null;
}
/** The batch's deletes checked whole, right before the first runs (after each one's checkDelete): they take no more than
 *  DELETE_LAYER_LIMIT layers the session did not create. Throws. */
export function checkDeleteLimit(deletes: Iterable<DeleteTarget>): void {
  const over = overLimit(deletes);
  if (over) throw new Error(over);
}

/** What a dry run can say of the batch's moves and deletes from the file as it is (writeImpact): each one the file
 *  refuses — resolved as the real write resolves the batch (resolveStructureOps, the batch's delete limit, nested
 *  deletes) — any op that names a node a delete of the batch removes (writes.ts deleteConflicts' rule for `nodeId` and
 *  `parentId`; a prototype destination is the real write's to say), and what each delete takes once the batch's moves
 *  have run: how many layers, and how many of them this session did not create (a delete that takes one waits for the
 *  designer). Reads only. */
export async function structureImpact(ops: readonly WriteOp[]): Promise<Array<{ index: number; op: WriteOp["op"]; problem?: string; deletes?: { layers: number; existing: number } }>> {
  const out: Array<{ index: number; op: WriteOp["op"]; problem?: string; deletes?: { layers: number; existing: number } }> = [];
  const r = await resolveStructureOps(ops, (i) => changesBefore(ops, i));
  const problems = new Map<number, string>();
  const add = (p: OpProblem): void => { const was = problems.get(p.index); problems.set(p.index, was !== undefined ? was + "; " + p.message : p.message); };
  for (const p of r.problems) add(p);
  for (const p of nestedDeletes(ops, r.deletes, r.moves)) add(p);
  const gone = new Map<string, number>();
  for (const [i, t] of r.deletes) for (const id of idsDeletedWith(t.node, r.moves)) if (!gone.has(id)) gone.set(id, i);
  for (const [index, op] of ops.entries()) {
    if (problems.has(index)) continue;
    for (const k of ["nodeId", "parentId"] as const) {
      const id = op[k];
      const by = id === undefined ? undefined : gone.get(id);
      if (by === undefined || by === index) continue;
      add({ index, op: op.op, message: "`" + k + "` '" + String(id) + "' is deleted by ops[" + by + "] of this batch (deletes run after every other op); drop one of the two" });
      break;
    }
  }
  for (const [index, op] of ops.entries()) {
    const p = problems.get(index);
    if (p !== undefined) { out.push({ index, op: op.op, problem: p }); continue; }
    const d = r.deletes.get(index);
    if (!d) continue;
    const taken = layersDeletedWith(d.node, r.moves);
    let existing = 0;
    taken.forEach((id) => { if (!createdThisSession(id)) existing++; });
    out.push({ index, op: op.op, deletes: { layers: taken.size, existing } });
  }
  return out;
}

/** What a layer keeps of its place in an auto-layout, and its constraints: another parent can change them. */
const PLACE_PROPS = ["layoutPositioning", "layoutGrow", "layoutAlign", "constraints"] as const;
/** Whether `from` goes once `node` leaves it: Figma removes a group with its last layer. */
const lastOf = (from: BaseNode & ChildrenMixin): boolean => (from.type === "GROUP" || from.type === "BOOLEAN_OPERATION") && from.children.length === 1;
/** Nothing brings such a group back: so a hidden stand-in holds `from` open once its last layer leaves it, until the batch
 *  has landed (the group then goes, as it does by hand) or the put-back is done. Null when Figma refuses one there: the
 *  layer moves all the same, and the group cannot be brought back. */
function standIn(from: BaseNode & ChildrenMixin, node: SceneNode): SceneNode | null {
  let s: FrameNode | null = null;
  try {
    s = figma.createFrame();
    markCreated(s);
    s.name = "Held open by Design Twin";
    s.visible = false;
    s.fills = [];
    from.appendChild(s);
    s.resize(Math.max(node.width, 0.01), Math.max(node.height, 0.01));
    s.x = node.x;
    s.y = node.y;
    return s;
  } catch {
    if (s && !s.removed) s.remove();
    return null;
  }
}

/** The layers of `now` in the order `left` had them, `through` among them: all but the fewest that were moved since. */
function unmoved(left: readonly BaseNode[], now: readonly BaseNode[], through: BaseNode | null): ReadonlySet<BaseNode> {
  const at = new Map<BaseNode, number>();
  left.forEach((c, i) => { at.set(c, i); });
  let list = now.map((c) => [c, at.get(c)] as const).filter((x): x is readonly [BaseNode, number] => x[1] !== undefined);
  const mid = list.findIndex(([c]) => c === through), own = mid >= 0 ? (list[mid] as readonly [BaseNode, number])[1] : 0;
  if (mid >= 0) list = list.filter(([, v], i) => i === mid || i < mid === v < own);
  // The longest run of them that still goes up: `ends[k]` is where the best one of k + 1 layers ends, `prev` the layer before each.
  const ends: number[] = [], prev: number[] = [], value = (i: number): number => (list[i] as readonly [BaseNode, number])[1];
  list.forEach(([, v], i) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (value(ends[m] as number) < v) lo = m + 1; else hi = m; }
    prev[i] = lo ? ends[lo - 1] as number : -1;
    ends[lo] = i;
  });
  const out = new Set<BaseNode>();
  for (let i = ends.length ? ends[ends.length - 1] as number : -1; i >= 0; i = prev[i] as number) out.add((list[i] as readonly [BaseNode, number])[0]);
  return out;
}

/** Move a resolved node, keeping where it was. */
export function applyMove(t: MoveTarget): Change {
  const { node, parent } = t;
  // Both resolved before the batch ran: deleted since, the move fails as their lookups would have.
  stillInDocument(node);
  stillInDocument(parent, "parent");
  const wrong = placeProblem(node, parent, t.index); // the file as the earlier ops of the batch left it
  if (wrong) throw new Error(wrong);
  const from = node.parent;
  if (!from || !("insertChild" in from)) throw new Error("node " + label(node) + " has no parent to move it from");
  const under = from.children.slice(0, from.children.indexOf(node)).reverse(); // the layers below it, the nearest first
  const over = from.children.slice(from.children.indexOf(node) + 1);
  // Where it is, its size and how that is decided (reparenting can change it: a FILL child leaving auto-layout becomes
  // fixed): each goes back only while it is what the move left (kept.ts). The place is its parent, and within the parent
  // it was moved in its order among the layers that were there: one added beside it since does not move it.
  const w = watch(node);
  let passed = 0; // how many of them it is on the other side of since
  let left: { beside: ReadonlySet<BaseNode>; before: ReadonlySet<BaseNode> } | null = null; // the layers it was put among, and after
  // Inside a layer the batch itself made (its put-back is taking that one back): no place to keep, so it goes home.
  let made: ReadonlySet<string> = new Set<string>();
  const inMade = (): boolean => { for (let p: BaseNode | null = node.parent; p; p = p.parent) if (made.has(p.id)) return true; return false; };
  w.add({ key: "place", label: "place", read: () => {
    passed = 0;
    if (left && inMade()) return "as moved";
    if (!left || node.parent !== parent) return node.parent ? node.parent.id : null;
    const l = left, at = parent.children.indexOf(node), others = parent.children.filter((c) => c !== node && l.beside.has(c)), here = new Set<BaseNode>(others);
    // The others are in another order among themselves: it is one of those that was moved past it.
    if ([...l.beside].filter((c) => here.has(c)).some((c, i) => c !== others[i])) return "as moved";
    // Past one of them alone, which of the two was moved is not plain: in another frame than its own it goes home all the same.
    passed = parent.children.filter((c, i) => c !== node && l.beside.has(c) && l.before.has(c) !== (i < at)).length;
    return passed > (parent === from ? 0 : 1) ? "reordered" : "as moved";
  } });
  const sized = !isGroup(node); // a group is as large as its layers, which around.ts puts back
  if (sized) addSize(w, node);
  addPlace(w, node);
  const props = PLACE_PROPS.filter((k) => k in node);
  for (const k of props) addField(w, node, k, "place");
  const last = parent.id !== from.id && lastOf(from);
  const held = last ? standIn(from, node) : null;
  const group = isGroup(from) ? label(from) : "";
  const letGo = (): void => { if (held && !held.removed) held.remove(); };
  try {
    if (t.index === undefined) parent.appendChild(node);
    else putAt(parent, node, t.index);
  } catch (e) { letGo(); throw e; }
  const put = parent.children.indexOf(node);
  left = { beside: new Set<BaseNode>(parent.children), before: new Set<BaseNode>(parent.children.slice(0, put)) };
  const behind = from.removed ? [] : from.children.slice(); // the layers it was taken from, as the move left them
  w.settle();
  const applied: AppliedWrite = { id: node.id, parentId: parent.id };
  return {
    applied,
    kind: "moved node",
    what: "the move of " + label(node),
    on: node,
    ...(held ? { landed: letGo, aside: () => (held.removed ? null : "the group " + group + " is held open by a hidden layer '" + held.name + "' (" + held.id + "): delete it, and the empty group goes with it") } : {}),
    restore(_allowed, ours, pass = newRestorePass()) {
      made = ours;
      // Moved somewhere else by the designer since: it stays there, with its size and position, but for what of those is
      // the batch's (around.ts puts it back).
      w.decide(pass, [...(["width", "height", "x", "y"] as const).filter((k) => !(pass.ours && pass.ours(node, k))).map((k) => ["place", k] as const), ...props.map((k) => ["place", k] as const)]);
      const orders: string[] = [];
      const ordered = (p: BaseNode): void => {
        const said = pass.kept.get(p) || new Set<string>();
        if (!said.has("layer order")) orders.push(keptSentence(label(p), ["layer order"]));
        pass.kept.set(p, said.add("layer order"));
      };
      if (passed && !w.kept("place")) ordered(parent);
      if (!w.kept("place")) {
        if (from.removed && !last) throw new Error("the group " + group + " is gone: its other layers were taken out of it meanwhile, and Figma removes an empty group");
        if (from.removed && !held) throw new Error("the group " + group + " it was the last layer of is gone: Figma removes an empty group, and would not take a hidden layer to hold this one open");
        // Right above the nearest layer that was below it, or below the one that was above it, whatever was added or deleted
        // since. One the designer put elsewhere among them says nothing of its place; which one they moved is not always
        // plain (two that changed places), so their order is said.
        const now = from.children, was = new Set<BaseNode>(behind), stay = unmoved(behind, now, from === parent ? node : null);
        const others: BaseNode[] = now.filter((c) => c !== node);
        // One they grouped is where that group is.
        const spot = (c: BaseNode): BaseNode | null => { if (stay.has(c)) return c; let p: BaseNode | null = c.removed || c.parent === from ? null : c.parent; while (p && p.parent !== from) p = p.parent; return p && isGroup(p) && !was.has(p) && p !== node ? p : null; };
        const first = (list: readonly BaseNode[]): BaseNode | null => { for (const c of list) { const s = spot(c); if (s) return s; } return null; }, next = first(under), above = first(over);
        if (now.filter((c) => was.has(c)).length > stay.size) ordered(from);
        putAt(from, node, next ? others.indexOf(next) + 1 : above ? others.indexOf(above) : 0);
        letGo();
        const back = (k: string): void => { const v = fieldTo(w, k); if (!same(Reflect.get(node, k), v)) Reflect.set(node, k, v); };
        for (const k of props) if (k === "constraints" || k === "layoutPositioning") back(k);
        if (sized) resizeTo(node, sizeTo(w, node));
        const inFlex = !!node.parent && "layoutMode" in node.parent && node.parent.layoutMode !== "NONE";
        const ownFlex = "layoutMode" in node && node.layoutMode !== "NONE";
        const fits = (m: string): boolean => (m === "FILL" ? inFlex : m === "HUG" ? ownFlex || node.type === "TEXT" : inFlex || ownFlex);
        if (sized) for (const k of ["width", "height"] as const) {
          const mode = sizingTo(w, k), f = sizingField(k);
          if (typeof mode === "string" && Reflect.get(node, f) !== mode && fits(mode)) Reflect.set(node, f, mode);
        }
        for (const k of props) if (inFlex && k !== "constraints" && k !== "layoutPositioning") back(k);
        const x = coordTo(w, "x"), y = coordTo(w, "y");
        if (!inFlow(node) && node.x !== x) node.x = x;
        if (!inFlow(node) && node.y !== y) node.y = y;
      } else letGo();
      const parts = w.finish(pass);
      return joined([...(parts.length ? [keptSentence(label(node), parts)] : []), ...orders]);
    },
  };
}

/** Delete a resolved node (checked again: an op of this batch may have put a node below it). Cannot be undone. */
export function applyDelete(t: DeleteTarget): AppliedWrite {
  checkDelete(t);
  const id = t.node.id;
  t.node.remove();
  return { id, deleted: true };
}

/** Every node at or below `n` in the file (an instance's sublayers included). */
export function nodesBelow(n: BaseNode, out: BaseNode[] = []): BaseNode[] {
  out.push(n);
  if ("children" in n) for (const c of n.children) nodesBelow(c, out);
  return out;
}

/** Every node id a delete of `n` takes with it, once the batch's moves have run (deletes run last): what is below `n`
 *  in the file and stays there, and what a move puts below it. */
export function idsDeletedWith(n: BaseNode, moves: ReadonlyMap<number, MoveTarget>): Set<string> {
  return takenWith(n, moves, nodesBelow);
}

/** The layers a delete of `n` takes once the batch's moves have run, an instance as one (session.ts layersTaken): what
 *  the review and the batch's limit count. */
export function layersDeletedWith(n: BaseNode, moves: ReadonlyMap<number, MoveTarget>): Set<string> {
  return idsOfNodes(layerNodesDeletedWith(n, moves));
}
/** layersDeletedWith's layers themselves, `n` first. */
export function layerNodesDeletedWith(n: BaseNode, moves: ReadonlyMap<number, MoveTarget>): BaseNode[] {
  return takenNodes(n, moves, (x) => layersTaken(x));
}
function idsOfNodes(nodes: readonly BaseNode[]): Set<string> {
  const out = new Set<string>();
  for (const x of nodes) out.add(x.id);
  return out;
}

function takenWith(n: BaseNode, moves: ReadonlyMap<number, MoveTarget>, walk: (x: BaseNode) => BaseNode[]): Set<string> {
  return idsOfNodes(takenNodes(n, moves, walk));
}
function takenNodes(n: BaseNode, moves: ReadonlyMap<number, MoveTarget>, walk: (x: BaseNode) => BaseNode[]): BaseNode[] {
  const movedTo = new Map<string, BaseNode>();
  for (const [, m] of [...moves].sort((a, b) => a[0] - b[0])) movedTo.set(m.node.id, m.parent);
  const up = (x: BaseNode): BaseNode | null => { const m = movedTo.get(x.id); return m !== undefined ? m : x.parent; };
  // Moves that would nest nodes in each other (refused when they run) can make a loop here: each node is visited once.
  const under = (x: BaseNode): boolean => {
    const seen = new Set<string>();
    for (let p: BaseNode | null = x; p && !seen.has(p.id); p = up(p)) { if (p.id === n.id) return true; seen.add(p.id); }
    return false;
  };
  const candidates = [...walk(n), ...[...moves.values()].flatMap((m) => walk(m.node))];
  const seen = new Set<string>();
  const out: BaseNode[] = [];
  for (const c of candidates) if (!seen.has(c.id) && under(c)) { seen.add(c.id); out.push(c); }
  return out;
}

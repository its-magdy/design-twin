// The names of a component set's variants on a re-send, changed as one step.
//
// A variant's name is its property values ("Size=md, State=default"), and the set's properties are read off its variants'
// names. While two variants name other properties than each other, or hold the same values, Figma throws "Component set has
// existing errors" on every read of the set's definitions, a variant's values and an instance's properties (seen live). A
// renamed column passes through that state between its first variant and its last. So all of them are renamed in one turn,
// with no await and no read of the set in between: nothing else ever sees it unreadable, the card guard included, which
// takes a set it cannot read for one the designer changed (card-guard.ts).
//
// A variant whose row goes stays in the set until the whole batch has landed (writes.ts): where its old name does not go
// with the new ones, it holds a stand-in that does, and gets its own name back right before it is removed. A variant that
// stays though the spec does not name it (the designer's own, or one renamed by hand) is never renamed: where it would
// leave the set unreadable, the write is refused.
import type { Plan } from "../../bridge/src/tree-diff.ts";
import { stillUnlocked } from "./locks";
import { addField, fieldTo, joined, keptSentence, watch } from "./kept";
import { stillInDocument } from "./node-lookup";
import { newRestorePass, type Change } from "./write-batch";

const label = (n: BaseNode): string => "'" + n.name + "' (" + n.id + ")";
/** A variant's values, as Figma reads them off its name. */
function valuesOf(name: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of name.split(",")) { const i = part.indexOf("="); if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim()); }
  return out;
}
const columnsOf = (name: string): string => JSON.stringify([...valuesOf(name).keys()].sort());
const rowOf = (name: string): string => JSON.stringify([...valuesOf(name)].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
/** Whether Figma can read a set whose variants have these names: the same properties on each, no two with the same values. */
const readable = (names: readonly string[]): boolean => new Set(names.map(columnsOf)).size <= 1 && new Set(names.map(rowOf)).size === names.length;

interface Names {
  /** the variants the spec renames, in the set's order, with their new names */
  renames: Array<{ n: SceneNode; name: string }>;
  /** the ones that go, each with the stand-in it needs until then (none: its own name goes with the others) */
  going: Array<{ n: SceneNode; name: string }>;
  problem: string | null;
}
/** What `plan` does to the names of the variants of `root`, in the file as it is now. */
function namesOf(root: SceneNode, plan: Plan<SceneNode>): Names {
  const none: Names = { renames: [], going: [], problem: null };
  if (root.type !== "COMPONENT_SET") return none;
  const to = new Map<SceneNode, string>();
  for (const u of plan.updates) if (u.ref.parent === root && u.set && u.set.name !== undefined) to.set(u.ref, u.set.name);
  const built = plan.builds.filter((b) => b.parent === root).map((b) => b.spec.name || "");
  if (!to.size && !built.length) return none;
  const goes = new Set<SceneNode>([...plan.removals, ...plan.builds.map((b) => b.replaces).filter((n): n is SceneNode => !!n)]);
  const all: readonly SceneNode[] = root.children;
  const stay = all.filter((n) => !goes.has(n)), go = all.filter((n) => goes.has(n));
  const said = [...to.values(), ...built]; // the names the spec gives
  const after = stay.map((n) => to.get(n) || n.name).concat(built);
  const out: Names = { renames: stay.filter((n) => to.has(n)).map((n) => ({ n, name: to.get(n) as string })), going: [], problem: null };
  if (!readable(after)) {
    // Unreadable as it is: the spec does not make it so.
    if (!readable(all.map((n) => n.name))) return out;
    const others = stay.filter((n) => !to.has(n));
    const first = said[0] || "";
    const odd = others.filter((n) => columnsOf(n.name) !== columnsOf(first));
    const twins = others.filter((n) => said.some((s) => rowOf(s) === rowOf(n.name)));
    const names = (l: readonly SceneNode[]): string => l.slice(0, 3).map(label).join(", ") + (l.length > 3 ? " and " + (l.length - 3) + " more" : "");
    out.problem = odd.length
      ? "the spec names its variants like '" + first + "', but " + names(odd) + " would keep other properties (a variant this spec did not make, or a property renamed in Figma), and Figma cannot read a set whose variants differ in them; give the set the same properties in Figma as the spec's `columns` (or the spec the set's), then send it again"
      : "the spec gives a variant the same values as " + names(twins.length ? twins : others) + ", which this spec did not make or was renamed in Figma, and Figma cannot read a set with two such variants; rename or delete it in Figma, or change the row, then send it again";
    return out;
  }
  if (go.length && !readable(after.concat(go.map((n) => n.name)))) {
    const like = [...valuesOf(after[0] || "")];
    out.going = go.map((n) => ({ n, name: like.map(([c, v], i) => c + "=" + (i ? v : "removed " + n.id)).join(", ") }));
  }
  return out;
}

/** Why the names `plan` gives the variants of `root` would leave the set unreadable; null when they do not. */
export const variantNamesProblem = (root: SceneNode, plan: Plan<SceneNode>): string | null => namesOf(root, plan).problem;

/** What renameVariants did: the variants whose new name is set, and the own name of each that holds a stand-in. */
export interface VariantNames { renamed: ReadonlySet<SceneNode>; standIns: ReadonlyMap<SceneNode, string> }

/** Give every variant of `root` its new name, in one turn (never an await in it). Its Change puts them back the same way,
 *  in the set's order (Figma lists a property's options in the order they come up); a name the designer gave one since
 *  stays, under the old properties when they had changed only its values. */
export function renameVariants(root: SceneNode, plan: Plan<SceneNode>, consent: () => void, changes: Change[]): VariantNames {
  const { renames, going, problem } = namesOf(root, plan);
  if (problem !== null) throw new Error(problem);
  const all = [...renames, ...going].filter((r) => r.n.name !== r.name);
  const names: VariantNames = { renamed: new Set(renames.map((r) => r.n)), standIns: new Map(going.map((r) => [r.n, r.n.name] as const)) };
  if (!all.length || root.type !== "COMPONENT_SET") return names;
  consent();
  for (const { n } of all) { stillInDocument(n); stillUnlocked(n); }
  const order: readonly SceneNode[] = root.children.slice();
  const steps = all.map((r) => { const w = watch(r.n); addField(w, r.n, "name", "name"); return { ...r, w, was: r.n.name }; }).sort((a, b) => order.indexOf(a.n) - order.indexOf(b.n));
  changes.push({
    applied: { id: root.id }, kind: "renamed variants", what: "the names of the variants of " + label(root), on: root,
    restore(_allowed, _ours, pass = newRestorePass()) {
      const said: string[] = [];
      const left = steps.filter((s) => !s.n.removed); // one deleted since took its name with it
      for (const s of left) s.w.decide(pass);
      for (const s of left) {
        const name = s.w.kept("name") ? underOld(s.n.name, s.name, s.was) : String(fieldTo(s.w, "name"));
        if (s.n.name !== name) s.n.name = name;
      }
      for (const s of left) { const kept = s.w.finish(pass); if (kept.length) said.push(keptSentence(label(s.n), kept)); }
      return joined(said);
    },
  });
  for (const s of steps) s.n.name = s.name;
  for (const s of steps) s.w.settle();
  return names;
}
/** The designer's name `theirs` for a variant the write had renamed from `was` to `to`: their values under the properties
 *  the set goes back to, when they are the write's in the same places; else as it is. */
function underOld(theirs: string, to: string, was: string): string {
  const now = [...valuesOf(theirs)], set = [...valuesOf(to)], old = [...valuesOf(was)];
  if (old.length !== set.length || now.length !== set.length || now.some(([c], i) => c !== (set[i] as [string, string])[0])) return theirs;
  return old.map(([c], i) => c + "=" + (now[i] as [string, string])[1]).join(", ");
}

/** Remove a variant that goes, under its own name again when it held a stand-in: that is what Figma keeps of it for the
 *  instances it leaves. */
export function removeVariant(n: SceneNode, names: VariantNames | undefined): void {
  const own = names ? names.standIns.get(n) : undefined;
  if (own === undefined) { n.remove(); return; }
  const standIn = n.name;
  n.name = own;
  try { n.remove(); } catch (e) { n.name = standIn; throw e; }
}

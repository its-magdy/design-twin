// tree-stray.ts — a layer a keyed spec built that has been moved into another frame of the result since (#372,
// docs/write-plane-spec.md decision 11). planUpdate matches a spec child with the children of its own frame alone, so such
// a layer counts as new in the frame the spec has it in and as dropped in the one it is in now: it is built again from the
// spec, and what the designer changed on it goes. Found here, before anything runs, for the caller to refuse or say.
//
// The plugin records on each node the frame it was built in (`OldNode.home` when it is in another one now). The update is
// planned a second time with those layers back in their frames, as if nobody had moved them: one that is matched there is
// one the spec still has. A layer the spec now has where it was moved to (same handle, or the same spec) is where it belongs.
//
// Pure: the plugin bundle inlines it (ES2019 lib).
import { canonical, ownSpec, planUpdate, type OldNode, type Plan } from "./tree-diff.ts";
import { editedIn } from "./tree-match.ts";
import { nodeKind, type TreeNodeSpec } from "./tree-spec.ts";

export interface Stray<T> {
  ref: T;
  /** the frame the spec has it in */
  home: T;
  /** where it is in the new spec ("tree.children[1]") */
  path: string;
  /** the designer changed it, or a layer in it that the new spec still has, by hand */
  edited: boolean;
}

const wholeOld = <T>(o: OldNode<T>): string => canonical([ownSpec(o.spec), o.children.map(wholeOld)]);
const wholeNew = (s: TreeNodeSpec): string => canonical([ownSpec(s), (s.children || []).map(wholeNew)]);

function walk<T>(o: OldNode<T>, see: (n: OldNode<T>) => void): void {
  see(o);
  for (const c of o.children) walk(c, see);
}

/** `old` with the layers of `back` in the frames they were built in (a copy). */
function putHome<T>(old: OldNode<T>, back: ReadonlySet<T>): OldNode<T> {
  const nodes = new Map<T, OldNode<T>>(), parents = new Map<T, OldNode<T>>();
  const copy = (o: OldNode<T>): OldNode<T> => {
    const c: OldNode<T> = { ...o, children: o.children.map(copy) };
    nodes.set(c.ref, c);
    for (const k of c.children) parents.set(k.ref, c);
    return c;
  };
  const root = copy(old);
  for (const ref of back) {
    const n = nodes.get(ref) as OldNode<T>, from = parents.get(ref), to = nodes.get(n.home as T);
    if (!from || !to) continue;
    let below = false; // never into itself
    walk(n, (x) => { if (x === to) below = true; });
    if (below) continue;
    from.children = from.children.filter((c) => c !== n);
    to.children.push(n);
    parents.set(ref, to);
  }
  return root;
}

/** The layers moved out of the frame the new spec still has them in, which `plan` would build again there (or, changed by
 *  hand, take for another layer of the frame they are in now). */
export function straysOf<T>(old: OldNode<T>, spec: TreeNodeSpec, plan: Plan<T>): Array<Stray<T>> {
  const out: Array<Stray<T>> = [];
  const known = new Set<T>();
  const moved: Array<OldNode<T>> = [], unrecorded: Array<OldNode<T>> = [];
  walk(old, (n) => known.add(n.ref));
  walk(old, (n) => { if (n.home === null) unrecorded.push(n); else if (n.home !== undefined && known.has(n.home)) moved.push(n); });
  const keptAs = new Map<T, TreeNodeSpec>(plan.kept.map((k) => [k.ref, k.spec] as const));

  const settled = (n: OldNode<T>): boolean => {
    const s = keptAs.get(n.ref);
    return s !== undefined && ((s.handle !== undefined && s.handle === n.spec.handle) || wholeOld(n) === wholeNew(s));
  };
  const astray = moved.filter((n) => !settled(n));
  if (astray.length) {
    const back = putHome(old, new Set(astray.map((n) => n.ref)));
    const nodes = new Map<T, OldNode<T>>();
    walk(back, (n) => nodes.set(n.ref, n));
    const paths = new Map<TreeNodeSpec, string>();
    const see = (s: TreeNodeSpec, path: string): void => { paths.set(s, path); (s.children || []).forEach((c, i) => see(c, path + ".children[" + i + "]")); };
    see(spec, "tree");
    // Where each old node is in the new spec, had nobody moved it. One known by its place alone is not told to be the same.
    const home = planUpdate(back, spec);
    const at = new Map<T, string>();
    for (const k of home.kept) at.set(k.ref, paths.get(k.spec) || "tree");
    for (const b of home.builds) if (b.replaces !== null && b.was && nodeKind(b.was) === nodeKind(b.spec)) at.set(b.replaces, b.path);
    for (const p of home.byPlace) at.delete(p.ref);
    for (const u of home.unsure) for (const r of u.refs) if (!at.has(r)) at.set(r, u.path);
    for (const n of astray) {
      const path = at.get(n.ref);
      if (path === undefined) continue; // the spec dropped it
      let edited = false;
      walk(nodes.get(n.ref) as OldNode<T>, (x) => { if (x.edited === true && at.has(x.ref)) edited = true; });
      if (edited || !keptAs.has(n.ref)) out.push({ ref: n.ref, home: n.home as T, path, edited });
    }
  }

  // A result an earlier build of the plugin made has no record. A layer changed by hand that would go, while the very same
  // one (its handle, or the same spec, and only one on each side) would be built in a frame that stays, is taken for it.
  const replaced = new Set<T>();
  for (const b of plan.builds) if (b.replaces !== null) replaced.add(b.replaces);
  const going = unrecorded.filter((n) => n !== old && !keptAs.has(n.ref) && !replaced.has(n.ref));
  if (!going.some(editedIn)) return out;
  const fresh = plan.builds.filter((b) => b.replaces === null).map((b) => ({ b, whole: wholeNew(b.spec) }));
  const olds = going.map((n) => ({ n, whole: wholeOld(n) }));
  for (const { b, whole } of fresh) {
    const like = b.spec.handle !== undefined
      ? olds.filter((o) => o.n.spec.handle === b.spec.handle && nodeKind(o.n.spec) === nodeKind(b.spec))
      : fresh.filter((f) => f.whole === whole).length === 1 ? olds.filter((o) => o.whole === whole) : [];
    const o = like[0];
    if (o && like.length === 1 && editedIn(o.n)) out.push({ ref: o.n.ref, home: b.parent, path: b.path, edited: true });
  }
  return out;
}

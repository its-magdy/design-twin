// tree-stray.ts — a layer a keyed spec built that has been moved into another frame of the result since (#372,
// docs/write-plane-spec.md decision 11). planUpdate matches a spec child with the children of its own frame alone, so such
// a layer counts as new in the frame the spec has it in and as dropped in the one it is in now: it is built again from the
// spec, and what the designer changed on it goes. Found here, before anything runs, for the caller to refuse or say.
//
// The plugin records on each node the frame it was built in (`OldNode.home` when it is in another one now). The update is
// planned a second time with those layers back in their frames, as if nobody had moved them: one that is matched there is
// one the spec still has. A layer the spec now has where it was moved to (same handle, or the same spec) is where it belongs.
// With that frame deleted since, or no record (an earlier build's result), a layer is known by its handle or its spec alone.
//
// Pure: the plugin bundle inlines it (ES2019 lib).
import { canonical, ownSpec, planUpdate, type OldNode, type Plan } from "./tree-diff.ts";
import { editedIn } from "./tree-match.ts";
import { nodeKind, type TreeNodeSpec } from "./tree-spec.ts";

export interface Stray<T> {
  ref: T;
  /** the frame the spec has it in; null when that one has to be built first */
  home: T | null;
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
  for (const c of o.strays || []) walk(c, see);
}

/** `old` with the layers of `back` in the frames they were built in (a copy). */
function putHome<T>(old: OldNode<T>, back: ReadonlySet<T>): OldNode<T> {
  // All are taken out first, then each is put in its frame once that one is in the tree again: one may have been moved
  // into another (B out of A, then A into B).
  const out: Array<OldNode<T>> = [];
  const inTree = new Map<T, OldNode<T>>();
  const copy = (o: OldNode<T>): OldNode<T> => {
    const c: OldNode<T> = { ...o, children: [], strays: [] };
    for (const [from, to] of [[o.children, c.children], [o.strays || [], c.strays as Array<OldNode<T>>]] as const) for (const k of from) {
      const n = copy(k);
      if (back.has(k.ref)) out.push(n); else to.push(n);
    }
    return c;
  };
  const root = copy(old);
  const add = (to: OldNode<T>, n: OldNode<T>): void => { to.children.push(n); walk(n, (x) => inTree.set(x.ref, x)); };
  walk(root, (x) => inTree.set(x.ref, x));
  for (let rest = out; rest.length;) {
    const next = rest.filter((n) => {
      const to = typeof n.home === "object" ? inTree.get(n.home.ref) : undefined;
      if (to) add(to, n);
      return !to;
    });
    if (next.length === rest.length) break; // each waits for another: not where any was built
    rest = next;
  }
  return root;
}

/** The layers moved out of the frame the new spec still has them in, which `plan` would build again there (or, changed by
 *  hand, take for another layer of the frame they are in now). */
export function straysOf<T>(old: OldNode<T>, spec: TreeNodeSpec, plan: Plan<T>): Array<Stray<T>> {
  const out: Array<Stray<T>> = [];
  const olds: Array<OldNode<T>> = [];
  walk(old, (n) => olds.push(n));
  const keptAs = new Map<T, TreeNodeSpec>(plan.kept.map((k) => [k.ref, k.spec] as const));

  const settled = (n: OldNode<T>): boolean => {
    const s = keptAs.get(n.ref);
    return s !== undefined && ((s.handle !== undefined && s.handle === n.spec.handle) || wholeOld(n) === wholeNew(s));
  };
  const astray = olds.filter((n) => typeof n.home === "object" && !settled(n));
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
      if (edited || !keptAs.has(n.ref)) out.push({ ref: n.ref, home: typeof n.home === "object" ? n.home.ref : null, path, edited });
    }
  }

  // The others are known by their handle, or by the same spec, when only one layer of the old and of the new has it.
  const news: Array<{ s: TreeNodeSpec; path: string; whole: string }> = [];
  const list = (n: TreeNodeSpec, path: string): void => { news.push({ s: n, path, whole: wholeNew(n) }); (n.children || []).forEach((c, i) => list(c, path + ".children[" + i + "]")); };
  const lone = olds.filter((n) => n !== old && (n.home === "gone" || n.home === "unknown") && !settled(n));
  if (!lone.length) return out;
  list(spec, "tree");
  const wholes = olds.map(wholeOld);
  const only = <X>(xs: readonly X[], is: (x: X) => boolean): X | null => { const f = xs.filter(is); return f.length === 1 ? f[0] as X : null; };
  const within = (path: string, b: { path: string }): boolean => path.indexOf(b.path + ".") === 0;
  const twin = (n: OldNode<T>): { path: string } | null => {
    if (n.spec.handle !== undefined) return only(news, (x) => x.s.handle === n.spec.handle && nodeKind(x.s) === nodeKind(n.spec));
    const whole = wholeOld(n);
    const same = wholes.filter((w) => w === whole).length === 1 ? only(news, (x) => x.whole === whole) : null;
    // One that is known to have been moved may have been changed by the spec too: then by its name, in a frame that is
    // built again as its own has to be (one of that name new in a frame that stays is another layer).
    if (same || n.home !== "gone" || n.spec.name === undefined || !only(olds, (o) => o.spec.name === n.spec.name)) return same;
    const named = only(news, (x) => x.s.name === n.spec.name && nodeKind(x.s) === nodeKind(n.spec));
    return named && plan.builds.some((b) => b.replaces === null && within(named.path, b)) ? named : null;
  };
  for (const b of plan.builds) if (b.replaces !== null) keptAs.set(b.replaces, b.spec);
  for (const n of lone) {
    // An earlier build's result has no record of the frame: only a layer that would go, for one built in a frame that stays.
    if (n.home === "unknown" && keptAs.has(n.ref)) continue;
    const t = twin(n);
    const b = t && plan.builds.filter((f) => f.replaces !== n.ref && (n.home === "gone" ? t.path === f.path || within(t.path, f) : f.replaces === null && t.path === f.path))[0];
    if (!t || !b) continue;
    const edited = editedIn(n);
    if (edited || !keptAs.has(n.ref)) out.push({ ref: n.ref, home: t.path === b.path ? b.parent : null, path: t.path, edited });
  }
  return out;
}

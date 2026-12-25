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
// The other way round (#378, movedBySpec): the design itself has the layer in another frame than last time. It is built
// there from the spec just the same, and the designer's changes on it go with the old one.
//
// Pure: the plugin bundle inlines it (ES2019 lib).
import { canonical, compared, ownSpec, planUpdate, type OldNode, type Plan } from "./tree-diff.ts";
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

/** What a layer is, but for where it sits (its own x and y) and what sets nothing (its handle, its page coordinates): a
 *  design that moves a layer to another frame gives it another position there. */
function essence(s: TreeNodeSpec, kids: readonly string[], top: boolean): string {
  const f = compared(s, nodeKind(s) || "FRAME");
  if (top) { delete f.x; delete f.y; }
  return canonical([nodeKind(s) || "FRAME", f, s.propRefs, kids]);
}
const sameOld = <T>(o: OldNode<T>, top = true): string => essence(o.spec, o.children.map((c) => sameOld(c, false)), top);
const sameNew = (s: TreeNodeSpec, top = true): string => essence(s, (s.children || []).map((c) => sameNew(c, false)), top);

/** One layer of the new spec, and where it is in it. */
interface Placed { s: TreeNodeSpec; path: string }
function placed(s: TreeNodeSpec, path = "tree", out: Placed[] = []): Placed[] {
  out.push({ s, path });
  (s.children || []).forEach((c, i) => placed(c, path + ".children[" + i + "]", out));
  return out;
}
const only = <X>(xs: readonly X[], is: (x: X) => boolean): X | null => { const f = xs.filter(is); return f.length === 1 ? f[0] as X : null; };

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

/** Where each node of `old` is in the new spec. One known by its place alone is not told to be the same. */
function whereIn<T>(old: OldNode<T>, spec: TreeNodeSpec): Map<T, string> {
  const plan = planUpdate(old, spec);
  const at = new Map<T, string>();
  for (const k of plan.kept) at.set(k.ref, k.path);
  for (const b of plan.builds) if (b.replaces !== null && b.was && nodeKind(b.was) === nodeKind(b.spec)) at.set(b.replaces, b.path);
  for (const p of plan.byPlace) at.delete(p.ref);
  for (const u of plan.unsure) for (const r of u.refs) if (!at.has(r)) at.set(r, u.path);
  return at;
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
    if (s === undefined) return false;
    if ((s.handle !== undefined && s.handle === n.spec.handle) || wholeOld(n) === wholeNew(s)) return true;
    // At another position in the frame it is in now, and nowhere else in the spec.
    const as = sameOld(n);
    return as === sameNew(s) && only(placed(spec), (x) => sameNew(x.s) === as) !== null;
  };
  const astray = olds.filter((n) => typeof n.home === "object" && !settled(n));
  if (astray.length) {
    const back = putHome(old, new Set(astray.map((n) => n.ref)));
    const nodes = new Map<T, OldNode<T>>();
    walk(back, (n) => nodes.set(n.ref, n));
    // Where each old node is in the new spec, had nobody moved it.
    const at = whereIn(back, spec);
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

/** A layer changed by hand (it, or one in it) that the new spec has in another frame. */
export interface Moved<T> {
  ref: T;
  /** where it is in the new spec */
  path: string;
  /** the frame it goes in; null when that one has to be built first */
  to: T | null;
}

/** Finds the layer of the new spec that `n` is: by its handle, else by a spec that one layer alone has on each side, as it
 *  is or with its position aside. Never one that is only like it. */
function twins<T>(olds: ReadonlyArray<OldNode<T>>, news: readonly Placed[]): (n: OldNode<T>) => Placed | null {
  const by = (ofOld: (o: OldNode<T>) => string, ofNew: (s: TreeNodeSpec) => string): ((n: OldNode<T>) => Placed | null) => {
    const count = new Map<string, number>(), at = new Map<string, Placed[]>();
    for (const o of olds) { const k = ofOld(o); count.set(k, (count.get(k) || 0) + 1); }
    for (const x of news) { const k = ofNew(x.s); at.set(k, (at.get(k) || []).concat([x])); }
    return (n) => { const k = ofOld(n), xs = at.get(k) || []; return count.get(k) === 1 && xs.length === 1 ? xs[0] as Placed : null; };
  };
  const exact = by(wholeOld, wholeNew), elsewhere = by((o) => sameOld(o), (s) => sameNew(s));
  return (n) => n.spec.handle !== undefined
    ? only(news, (x) => x.s.handle === n.spec.handle && nodeKind(x.s) === nodeKind(n.spec))
    : exact(n) || elsewhere(n);
}

/** The layers changed by hand that the new spec has in another frame than the one they are in, where `plan` would lose the
 *  change: the layer goes (it, or what holds it, is dropped there), or is taken for another child of its frame. Outer ones
 *  first. `strays` (straysOf) are the ones the designer moved: said already. */
export function movedBySpec<T>(old: OldNode<T>, spec: TreeNodeSpec, plan: Plan<T>, strays: ReadonlyArray<Stray<T>>): Array<Moved<T>> {
  const out: Array<Moved<T>> = [];
  let edits = false;
  // The roots are each other's: neither is a layer that moved.
  const news = placed(spec).slice(1);
  const olds: Array<OldNode<T>> = [];
  walk(old, (n) => { if (n !== old) { olds.push(n); if (n.edited === true) edits = true; } });
  if (!edits) return out;
  const twin = twins(olds, news);
  const now = new Map<T, TreeNodeSpec>(plan.kept.map((k) => [k.ref, k.spec] as const));
  for (const b of plan.builds) if (b.replaces !== null) now.set(b.replaces, b.spec);
  /** The plan has it as the same layer: what the spec changes on it is an ordinary change. */
  const settled = (n: OldNode<T>): boolean => {
    const s = now.get(n.ref);
    return s !== undefined && nodeKind(s) === nodeKind(n.spec) && ((s.handle !== undefined && s.handle === n.spec.handle) || (s.name !== undefined && s.name === n.spec.name) || sameOld(n) === sameNew(s));
  };
  const frameAt = new Map<string, T>(plan.kept.map((k) => [k.path, k.ref] as const));
  const bySpec = new Map<string, TreeNodeSpec>(news.map((x) => [x.path, x.s] as const));
  const stray = new Map<T, string>(strays.map((s) => [s.ref, s.path] as const));
  const covered = new Set<T>();
  /** The layers changed by hand at or below `n` that `s` still has and the plan would lose. */
  const lostIn = (n: OldNode<T>, s: TreeNodeSpec): T[] => {
    const at = whereIn(n, s), refs: T[] = [];
    walk(n, (x) => { if (x.edited === true && at.has(x.ref) && !covered.has(x.ref) && !settled(x)) refs.push(x.ref); });
    return refs;
  };
  const visit = (n: OldNode<T>, parent: T | null): void => {
    const said = stray.get(n.ref), was = said === undefined ? undefined : bySpec.get(said);
    if (was) for (const r of lostIn(n, was)) covered.add(r);
    const t = parent === null || said !== undefined || settled(n) ? null : twin(n);
    const lost = t ? lostIn(n, t.s) : [];
    if (t && lost.length) {
      let to = frameAt.get(t.path.slice(0, t.path.lastIndexOf(".children[")));
      // Around it: a frame it was itself taken for, so a new one.
      walk(n, (x) => { if (x.ref === to) to = undefined; });
      if (to !== parent) {
        out.push({ ref: n.ref, path: t.path, to: to === undefined ? null : to });
        for (const r of lost) covered.add(r);
      }
    }
    for (const c of n.children) visit(c, n.ref);
    for (const c of n.strays || []) visit(c, n.ref);
  };
  visit(old, null);
  return out;
}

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
import { canonical, compared, ownSpec, planUpdate, type HandEdit, type OldNode, type Plan } from "./tree-diff.ts";
import { editedIn } from "./tree-match.ts";
import { nodeKind, textOf, type TreeNodeSpec } from "./tree-spec.ts";

export interface Stray<T> {
  ref: T;
  /** the frame the spec has it in; null when that one has to be built first */
  home: T | null;
  /** where it is in the new spec ("tree.children[1]") */
  path: string;
  /** the designer changed it, or a layer in it that the new spec still has, by hand */
  edited: boolean;
}

/** What each layer is, itself and all below it, as a short key: two are the same when their keys are. The keys are of one
 *  `keys()` only. A layer's children go into its key by theirs, never by their text: that would be escaped again, and so
 *  double, at every level.
 *  `whole`: everything its spec says. `moved`: that, but for where it sits (its own x and y) and what sets nothing (its
 *  handle, its page coordinates): a design that moves a layer to another frame gives it another position there. */
interface Keys { whole(n: AnyNode): string; moved(n: AnyNode): string }
type AnyNode = OldNode<unknown> | TreeNodeSpec;
function keys(): Keys {
  const ids = new Map<string, string>();
  const id = (text: string): string => { let x = ids.get(text); if (x === undefined) { x = "#" + ids.size; ids.set(text, x); } return x; };
  const isOld = (n: AnyNode): n is OldNode<unknown> => "ref" in n;
  const own = (n: AnyNode): TreeNodeSpec => (isOld(n) ? n.spec : n);
  const kept = (make: (n: AnyNode) => string): ((n: AnyNode) => string) => {
    const seen = new Map<AnyNode, string>();
    return (n) => { let k = seen.get(n); if (k === undefined) { k = id(make(n)); seen.set(n, k); } return k; };
  };
  const below = (n: AnyNode, of: (c: AnyNode) => string): string[] => ((n.children || []) as readonly AnyNode[]).map(of);
  const whole = kept((n) => canonical([ownSpec(own(n)), below(n, whole)]));
  const essence = (n: AnyNode, top: boolean): string => {
    const s = own(n), kind = nodeKind(s) || "FRAME", f = compared(s, kind);
    if (top) { delete f.x; delete f.y; }
    return canonical([kind, f, s.propRefs, below(n, inside)]);
  };
  const inside: (n: AnyNode) => string = kept((n) => essence(n, false));
  return { whole, moved: kept((n) => essence(n, true)) };
}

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
  const k = keys();
  walk(old, (n) => olds.push(n));
  const keptAs = new Map<T, TreeNodeSpec>(plan.kept.map((x) => [x.ref, x.spec] as const));
  let all: string[] | null = null; // what each layer of the new spec is, once needed

  const settled = (n: OldNode<T>): boolean => {
    const s = keptAs.get(n.ref);
    if (s === undefined) return false;
    if ((s.handle !== undefined && s.handle === n.spec.handle) || k.whole(n) === k.whole(s)) return true;
    // At another position in the frame it is in now, and nowhere else in the spec.
    const as = k.moved(n);
    if (as !== k.moved(s)) return false;
    if (!all) all = placed(spec).map((x) => k.moved(x.s));
    return only(all, (x) => x === as) !== null;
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
  const list = (n: TreeNodeSpec, path: string): void => { news.push({ s: n, path, whole: k.whole(n) }); (n.children || []).forEach((c, i) => list(c, path + ".children[" + i + "]")); };
  const lone = olds.filter((n) => n !== old && (n.home === "gone" || n.home === "unknown") && !settled(n));
  if (!lone.length) return out;
  list(spec, "tree");
  const wholes = olds.map(k.whole);
  const within = (path: string, b: { path: string }): boolean => path.indexOf(b.path + ".") === 0;
  const twin = (n: OldNode<T>): { path: string } | null => {
    if (n.spec.handle !== undefined) return only(news, (x) => x.s.handle === n.spec.handle && nodeKind(x.s) === nodeKind(n.spec));
    const whole = k.whole(n);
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
  /** that new frame, or one built around it, has the handle of a layer that is still in the result */
  handled: boolean;
}

/** Finds the layer of the new spec that `n` is: by its handle, else by a spec that one layer alone has on each side, as it
 *  is or with its position aside. Never one that is only like it. */
function twins<T>(olds: ReadonlyArray<OldNode<T>>, news: readonly Placed[], k: Keys): (n: OldNode<T>) => Placed | null {
  const by = (key: (n: AnyNode) => string): ((n: OldNode<T>) => Placed | null) => {
    const count = new Map<string, number>(), at = new Map<string, Placed[]>();
    for (const o of olds) { const x = key(o); count.set(x, (count.get(x) || 0) + 1); }
    for (const x of news) { const w = key(x.s), xs = at.get(w); if (xs) xs.push(x); else at.set(w, [x]); }
    return (n) => { const w = key(n), xs = at.get(w) || []; return count.get(w) === 1 && xs.length === 1 ? xs[0] as Placed : null; };
  };
  const exact = by(k.whole), elsewhere = by(k.moved);
  return (n) => n.spec.handle !== undefined
    ? only(news, (x) => x.s.handle === n.spec.handle && nodeKind(x.s) === nodeKind(n.spec))
    : exact(n) || elsewhere(n);
}

const colourOf = (s: TreeNodeSpec): string => canonical([s.runs, s.fills, s.tokens && s.tokens.fills, s.styles && s.styles.fill, s.font && s.font.color]);
/** Whether going from `a` to `b` sets something the designer changed on the layer by hand. */
function overwrites(edits: readonly HandEdit[], a: TreeNodeSpec, b: TreeNodeSpec): boolean {
  const says: Record<HandEdit, (s: TreeNodeSpec) => string> = {
    words: (s) => textOf(s),
    colour: colourOf,
    font: (s) => canonical([s.font, s.styles && s.styles.text]),
    name: (s) => canonical(s.name),
    hidden: (s) => canonical(s.hidden === true),
    opacity: (s) => canonical([s.opacity, s.tokens && s.tokens.opacity]),
  };
  return edits.some((e) => says[e](a) !== says[e](b));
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
  const k = keys();
  const twin = twins(olds, news, k);
  const now = new Map<T, Placed>(plan.kept.map((x) => [x.ref, { s: x.spec, path: x.path }] as const));
  for (const b of plan.builds) if (b.replaces !== null) now.set(b.replaces, { s: b.spec, path: b.path });
  /** The plan has it as the same layer, told by more than its name. */
  const settled = (n: OldNode<T>): boolean => {
    const x = now.get(n.ref);
    return x !== undefined && nodeKind(x.s) === nodeKind(n.spec) && ((x.s.handle !== undefined && x.s.handle === n.spec.handle) || k.moved(n) === k.moved(x.s));
  };
  /** Its changes stay on it: it is settled, or goes on under its name with nothing they changed set by the spec. */
  const safe = (n: OldNode<T>): boolean => {
    if (settled(n)) return true;
    const x = now.get(n.ref);
    return x !== undefined && nodeKind(x.s) === nodeKind(n.spec) && x.s.name !== undefined && x.s.name === n.spec.name && !overwrites(n.edits || [], n.spec, x.s);
  };
  const frameAt = new Map<string, T>(plan.kept.map((x) => [x.path, x.ref] as const));
  const bySpec = new Map<string, TreeNodeSpec>(news.map((x) => [x.path, x.s] as const));
  const handles = new Set<string>();
  for (const o of olds) if (o.spec.handle !== undefined) handles.add(o.spec.handle);
  const stray = new Map<T, string>(strays.map((s) => [s.ref, s.path] as const));
  const covered = new Set<T>();
  /** The layers changed by hand at or below `n` that the new spec still has in `to`, and the plan would lose. */
  const lostIn = (n: OldNode<T>, to: Placed): T[] => {
    const at = whereIn(n, to.s), refs: T[] = [];
    // Taken for the frame that is new around it, by their one name: what is changed on it is not that one's.
    const mine = now.get(n.ref), around = mine !== undefined && !settled(n) && to.path.indexOf(mine.path + ".") === 0;
    walk(n, (x) => { if (x.edited === true && at.has(x.ref) && !covered.has(x.ref) && (x === n && around || !safe(x))) refs.push(x.ref); });
    return refs;
  };
  /** Whether a frame to be built at `path`, or around it, has the handle of an old layer. */
  const taken = (path: string): boolean => {
    for (let p = path; p !== "tree" && !frameAt.has(p); p = p.slice(0, p.lastIndexOf(".children["))) {
      const s = bySpec.get(p);
      if (s && s.handle !== undefined && handles.has(s.handle)) return true;
    }
    return false;
  };
  const visit = (n: OldNode<T>, parent: T | null): void => {
    const said = stray.get(n.ref), was = said === undefined ? undefined : bySpec.get(said);
    if (was && said !== undefined) for (const r of lostIn(n, { s: was, path: said })) covered.add(r);
    const t = parent === null || said !== undefined || settled(n) ? null : twin(n);
    const lost = t ? lostIn(n, t) : [];
    if (t && lost.length) {
      const up = t.path.slice(0, t.path.lastIndexOf(".children["));
      let to = frameAt.get(up);
      // Around it: a frame it was itself taken for, so a new one.
      walk(n, (x) => { if (x.ref === to) to = undefined; });
      if (to !== parent) {
        out.push({ ref: n.ref, path: t.path, to: to === undefined ? null : to, handled: to === undefined && taken(up) });
        for (const r of lost) covered.add(r);
      }
    }
    for (const c of n.children) visit(c, n.ref);
    for (const c of n.strays || []) visit(c, n.ref);
  };
  visit(old, null);
  return out;
}

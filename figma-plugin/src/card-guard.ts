// While an approved write (or a preview) runs, each layer is changed only if it still holds what its card showed (#285).
// The file is compared once before the batch starts (review-compare.ts), but a batch awaits as it goes: fonts, images, a
// text style, the ops before. The designer can type at any of those, so what an op overwrites is read once more in the
// same turn as its first change (stillAsShown), and again after each await between its changes (backFrom): other than
// expected, it throws ShownChanged, the batch is put back, and the card is shown anew (writes.ts).
//
// What the batch itself does is expected, and only that: `asLeft` is called in the same turn as a change, before anything
// can await, so an edit of the designer's is never taken for the batch's. A change of a layer can move what is read of the
// ones around it (a parent's auto-layout its children's sizing), so those that another op still has to change are checked
// and expected with it.
//
// Live only for a run that has a card; every call is nothing otherwise. No dependencies: the ops import it.

/** What a layer, variable or style holds under the fields a write sets, by field ("fills", "characters", "size"…). */
export type Reading = Readonly<Record<string, string>>;
/** One layer, variable or style an op overwrites (review-compare.ts Entry): `value` as the card has it, `now` to read it
 *  again, `gone` once it is out of the document. One the op removes has `ids`, every layer below it. */
export interface Guarded { key: string; op: number; who: string; on: object | null; value: Reading; now(): Reading; gone(): boolean; ids?: () => ReadonlySet<string> }

/** A value the card showed was changed before the write got to it. */
export class ShownChanged extends Error {
  /** the entry that read other than expected (Guarded.key; "" for a layer's order) */
  readonly key: string;
  constructor(message: string, key = "") { super(message); this.key = key; }
}
const changed = (e: Guarded): ShownChanged => new ShownChanged(e.who + " changed while the write was being applied", e.key);

let held: Guarded[] | null = null;
let current = -1;
/** The entries a change of each layer (by id) can move: on it, above it, below it. Made when first asked for, again once
 *  a layer has moved. */
let near: Map<string, Set<Guarded>> | null = null;
/** The entries on each layer itself, by id. */
let on0: Map<string, Guarded[]> = new Map();

export function guardWith(entries: Iterable<Guarded> | null): void {
  held = entries ? [...entries].map((e) => ({ ...e })) : null;
  current = -1;
  near = null;
  on0 = new Map();
  for (const e of held || []) if (e.on) { const l = on0.get(idOf(e.on)); if (l) l.push(e); else on0.set(idOf(e.on), [e]); }
}
export const guarded = (): boolean => held !== null;

const idOf = (o: object): string => String(Reflect.get(o, "id"));
/** `o` and what it is in, by id, up to the page. */
function chain(o: object): string[] {
  const out: string[] = [];
  let n: unknown = o;
  while (typeof n === "object" && n !== null && Reflect.get(n, "removed") !== true) { out.push(idOf(n)); n = Reflect.get(n, "parent"); }
  return out;
}
/** A variable or a style, or a layer of a main component: a change of one moves what the layers that use it (its instances,
 *  wherever they are) read, without a word on them. */
const isNode = (o: object): boolean => "parent" in o;
function isSource(o: object): boolean {
  let n: unknown = o;
  if (!isNode(o)) return true;
  while (typeof n === "object" && n !== null && Reflect.get(n, "removed") !== true) { const t: unknown = Reflect.get(n, "type"); if (t === "COMPONENT" || t === "COMPONENT_SET") return true; n = Reflect.get(n, "parent"); }
  return false;
}

/** Every entry still to be written that a change of `on` can move (its own of the running op included). */
function around(on: object): Guarded[] {
  if (!held) return [];
  const open = (e: Guarded): boolean => e.op >= current || !!e.ids;
  if (isSource(on)) return held.filter(open);
  if (!near) {
    near = new Map();
    const put = (id: string, e: Guarded): void => { let s = (near as Map<string, Set<Guarded>>).get(id); if (!s) { s = new Set(); (near as Map<string, Set<Guarded>>).set(id, s); } s.add(e); };
    for (const e of held) {
      if (!e.on || e.gone()) continue;
      for (const id of !isNode(e.on) ? [idOf(e.on)] : chain(e.on)) put(id, e);
      if (e.ids) for (const id of e.ids()) put(id, e);
    }
  }
  const out = new Set<Guarded>(near.get(idOf(on)) || []);
  for (const id of chain(on).slice(1)) for (const e of on0.get(id) || []) out.add(e);
  return [...out].filter(open);
}

/** `e` reads as expected, but for the fields in `moved` (and, with "+", ones it did not have). */
function check(e: Guarded, moved: readonly string[] = []): void {
  if (e.gone()) return; // the op refuses it as missing
  const now = e.now();
  for (const k of Object.keys(now)) if (now[k] !== e.value[k] && moved.indexOf(k) < 0 && !(e.value[k] === undefined && moved.indexOf("+") >= 0)) throw changed(e);
  for (const k of Object.keys(e.value)) if (now[k] === undefined && moved.indexOf(k) < 0) throw changed(e);
}
const expectNow = (e: Guarded): void => { if (!e.gone()) e.value = e.now(); };

/** Op `op` is about to run (`checked`: it was checked with others before the first of them ran). */
export function startOp(op: number, checked = false): void {
  current = op;
  if (!checked) for (const e of held || []) if (e.op === op && !e.ids) check(e);
}
/** Right before the running op changes `on`, nothing awaited in between. */
export function stillAsShown(on: object): void { for (const e of around(on)) check(e); }
/** Right after the running op changed `on`, nothing awaited in between: what is there is its own. */
export function asLeft(on: object): void { for (const e of around(on)) expectNow(e); }
/** Back from an await that itself sets the fields `moved` of `on` (none: a font load): whatever else changed since
 *  asLeft is the designer's. */
export function backFrom(on: object, moved: readonly string[] = []): void {
  // A layer that goes is read layer by layer: the await's own fields are then under `on`'s id.
  const fields = moved.length ? moved.concat(idOf(on)) : moved;
  for (const e of around(on)) { check(e, fields); expectNow(e); }
}
/** Right before op `op` removes its layers: each still holds what the card showed below it. */
export function stillGoing(op: number): void { for (const e of held || []) if (e.op === op && e.ids) check(e); }
/** A layer was moved: what is around what is looked up again. */
export function layersMoved(): void { near = null; }
/** Everything the op `op` overwrites that it changes in the turn it starts (a mode, a move, a variable, a flow). */
export function changesOf(op: number): object[] { return (held || []).filter((e) => e.op === op && !!e.on && !e.ids).map((e) => e.on as object); }
/** Figma started a flow at the layer `id` for a connection the running op made: a later op that names that flow expects it. */
export function flowAdded(id: string): void {
  for (const e of held || []) {
    if (e.op <= current || !e.on || idOf(e.on) !== id || e.value.flow === undefined || e.gone()) continue;
    const flow = e.now().flow;
    if (flow !== undefined) e.value = { ...e.value, flow };
  }
}

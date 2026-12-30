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
// Live only for a run that has a card; every call is nothing otherwise, but for what around.ts reads in the same turns
// (watchSides). No dependencies: the ops import it.

/** What a layer, variable or style holds under the fields a write sets, by field ("fills", "characters", "size"…). */
export type Reading = Readonly<Record<string, string>>;
/** One layer, variable or style an op overwrites (review-compare.ts Entry): `value` as the card has it, `now` to read it
 *  again, `gone` once it is out of the document. One the op removes has `ids`, every layer below it. */
export interface Guarded { key: string; op: number; who: string; on: object | null; value: Reading; now(): Reading; gone(): boolean; ids?: () => ReadonlySet<string>; /** …as it was when read */ had?: ReadonlySet<string>;
  /** …and the main component of each instance in it, read again by `readMains` (it takes an await) */
  mains?: Reading; readMains?: () => Promise<Reading> }

/** A value the card showed was changed before the write got to it. */
export class ShownChanged extends Error {
  /** every field that read other than expected then, as `loose` names them (none: a layer order) */
  readonly fields: readonly string[];
  /** the op whose layer it is */
  readonly op: number | undefined;
  constructor(message: string, fields: readonly string[] = [], op?: number) { super(message); this.fields = fields; this.op = op; }
}
/** The field of a reading Figma refused. */
export const UNREADABLE = "?";
/** One field of one entry, as guardWith's `loose` has it. A layer new below one that goes (an instance's, following a layer
 *  its main gained) has another id each run: it is named by the layer it is new in. */
function nameOf(e: Held, field: string, now: Reading): string {
  if (e.card.has(field) || !e.ids) return e.key + "\n" + field;
  let id = field.replace(/^(order|props|definitions|layers) /, "");
  for (let n = 0; n < 100 && !e.card.has(id); n++) {
    const parent = /^\["([^"]*)"/.exec(now[id] || ""); // review-compare.ts whole: a layer's parent first
    if (!parent || parent[1] === undefined) return e.key + "\n+";
    id = parent[1];
  }
  return e.key + "\n+ " + id;
}

interface Held extends Guarded { /** the fields the card had */ card: ReadonlySet<string> }
let held: Held[] | null = null;
/** Fields not checked: Figma was seen to move them as this very batch ran (writes.ts gatedWrites). */
let loose: ReadonlySet<string> = new Set<string>();
let current = -1;
/** The entries a change of each layer (by id) can move: on it, above it, below it. Made when first asked for, again once
 *  a layer has moved. */
let near: Map<string, Set<Held>> | null = null;
/** The entries on each layer itself, by id. */
let on0: Map<string, Held[]> = new Map();

export function guardWith(entries: Iterable<Guarded> | null, unchecked: ReadonlySet<string> = new Set<string>()): void {
  loose = unchecked;
  held = entries ? [...entries].map((e) => ({ ...e, card: new Set(Object.keys(e.value)) })) : null;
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

const open = (e: Held): boolean => e.op >= current || !!e.ids;
/** Every entry still to be written that a change of `on` can move (its own of the running op included). */
function around(on: object): Held[] {
  if (!held) return [];
  return isSource(on) ? held.filter(open) : beside(on);
}
/** The ones on `on` itself, above it and below it. */
function beside(on: object): Held[] {
  if (!held) return [];
  if (!isNode(on)) return held.filter((e) => open(e) && e.on === on);
  if (!near) {
    near = new Map();
    const put = (id: string, e: Held): void => { let s = (near as Map<string, Set<Held>>).get(id); if (!s) { s = new Set(); (near as Map<string, Set<Held>>).set(id, s); } s.add(e); };
    for (const e of held) {
      if (!e.on || e.gone()) continue;
      for (const id of !isNode(e.on) ? [idOf(e.on)] : chain(e.on)) put(id, e);
      if (e.ids) for (const id of e.ids()) put(id, e);
    }
  }
  const out = new Set<Held>(near.get(idOf(on)) || []);
  for (const id of chain(on).slice(1)) for (const e of on0.get(id) || []) out.add(e);
  return [...out].filter(open);
}

/** What an instance shows of its main component (review-compare.ts shownBy), as a field of a layer that goes. */
const SHOWN = "layers ";
/** The fields of `e` that read other than expected, but for the ones in `moved` (and, with "+", ones it did not have).
 *  `follows`: the await was in a change of a main component, whose instances show its layers wherever they are. */
function differs(e: Held, moved: readonly string[] = [], follows = false): string[] {
  if (e.gone()) return []; // the op refuses it as missing
  const now = e.now();
  if (now[UNREADABLE] !== undefined) return e.card.has(UNREADABLE) ? [] : [UNREADABLE];
  const all = Object.keys(now).concat(Object.keys(e.value).filter((k) => now[k] === undefined));
  return all.filter((k) => now[k] !== e.value[k] && moved.indexOf(k) < 0 && !(follows && k.indexOf(SHOWN) === 0) && !(e.value[k] === undefined && moved.indexOf("+") >= 0) && !(loose.size && loose.has(nameOf(e, k, now))));
}
/** Throws when one of `list` reads other than expected (`moved`: fields that may, on the entries `near`), naming every
 *  field of the batch that does. */
function checkAll(list: readonly Held[], moved: readonly string[] = [], near0: ReadonlySet<Held> = new Set<Held>(), follows = false): void {
  const may = (e: Held): readonly string[] => (near0.has(e) ? moved : []);
  const bad = list.filter((e) => differs(e, may(e), follows).length)[0];
  if (!bad) return;
  const fields: string[] = [];
  for (const e of (held || []).filter(open)) { const now = e.gone() ? {} : e.now(); for (const k of differs(e, may(e), follows)) fields.push(nameOf(e, k, now)); }
  throw new ShownChanged(bad.who + " changed while the write was being applied", fields);
}
const expectNow = (e: Held): void => { if (e.gone()) return; const now = e.now(); if (now[UNREADABLE] === undefined) e.value = now; };

/** Op `op` is about to run (`checked`: it was checked with others before the first of them ran). */
export function startOp(op: number, checked = false): void {
  current = op;
  if (!checked) checkAll((held || []).filter((e) => e.op === op && !e.ids));
}
/** What the running op moves beside what it sets (around.ts), read again in the same turns as what the card showed. */
export interface Sides { still(on: object): void; left(on: object): void; /** `sets`: the await itself set some of it */ back(on: object, sets: boolean): void }
let sides: Sides | null = null;
export function watchSides(s: Sides | null): void { sides = s; }
/** Right before the running op changes `on`, nothing awaited in between. */
export function stillAsShown(on: object): void { if (sides) sides.still(on); checkAll(around(on)); }
/** Right after the running op changed `on`, nothing awaited in between: what is there is its own. */
export function asLeft(on: object): void { if (sides) sides.left(on); for (const e of around(on)) expectNow(e); }
/** …after a change of no one layer (a create table's variables), for around.ts alone. */
export function changedNow(): void { if (sides) sides.left({}); }
/** Back from an await that itself sets the fields `moved` of `on` (none: a font load): whatever else changed since
 *  asLeft is the designer's. */
export function backFrom(on: object, moved: readonly string[] = []): void {
  if (sides) sides.back(on, moved.length > 0);
  // A layer that goes is read layer by layer: the await's own fields are then under `on`'s id. Only what is on, above or
  // below `on` may have moved with them: the same field of another layer is the designer's.
  const fields = moved.length ? moved.concat(idOf(on)) : moved;
  const all = around(on);
  // A layer the op put into a main component before this await is in every instance of it by now: which layers an
  // instance shows moved with the op, wherever the instance is. (A swap made meanwhile is still seen: the main component
  // of each instance that goes is read once more before the removals, stillMains.)
  checkAll(all, fields, new Set(beside(on)), moved.length > 0 && isSource(on));
  for (const e of all) expectNow(e);
}
/** Right before op `op` removes its layers: each still holds what the card showed below it. */
export function stillGoing(op: number): void { checkAll((held || []).filter((e) => e.op === op && !!e.ids)); }
/** The instances of `then` still there in `now` that have another main component. */
export function swapped(then: Reading | undefined, now: Reading | undefined): string[] {
  return then && now ? Object.keys(then).filter((k) => now[k] !== undefined && now[k] !== then[k]) : [];
}
/** Before the batch removes any layer: no instance in one was swapped since the card. Awaits, so stillGoing follows it:
 *  a swap made while these reads are out is seen there, by the layers the instance shows (review-compare.ts shownBy, #321). */
export async function stillMains(): Promise<void> {
  // All read together: one wait, however many layers go, and every swap named at once (a rerun then leaves out all of them).
  const going = (held || []).filter((e) => !!e.ids && !!e.readMains && !e.gone());
  const now = await Promise.all(going.map((e) => (e.readMains ? e.readMains() : Promise.resolve({}))));
  const fields: string[] = [];
  let first: Held | null = null;
  going.forEach((e, i) => {
    const own = swapped(e.mains, now[i]).map((k) => e.key + "\n" + k).filter((k) => !loose.has(k));
    if (own.length && !first) first = e;
    fields.push(...own);
  });
  const e = first as Held | null;
  if (e) throw new ShownChanged(e.who + " changed while the write was being applied", fields, e.op);
}
/** The running op put its new layer `made` in `into`: the order an op still to run is numbered among has it too. Only it:
 *  whatever else differs is left to be seen (a reorder made while the layer was being built). */
export function joined(into: object, made: object): void {
  if (!held) return;
  const id = idOf(made);
  const others = (order: string | undefined): string => JSON.stringify((JSON.parse(order || "[]") as unknown[]).filter((x) => x !== id));
  for (const e of on0.get(idOf(into)) || []) {
    if (e.value.order === undefined || e.gone()) continue;
    const order = e.now().order;
    if (order !== undefined && others(order) === others(e.value.order)) e.value = { ...e.value, order };
  }
}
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

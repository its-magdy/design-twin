// While an approved write (or a preview) runs, each layer is changed only if it still holds what its card showed (#285).
// The file is compared once before the batch starts (review-compare.ts), but a batch awaits as it goes: fonts, images, a
// text style, the ops before. The designer can type at any of those, so what an op overwrites is read once more in the
// same turn as its first change: other than expected, the op throws ShownChanged, the batch is put back, and the card is
// shown anew (writes.ts). What the batch's own earlier ops did to a layer is expected (opLanded).
//
// Live only for a run that has a card; every call is nothing otherwise. No dependencies: the ops import it.

/** One layer, variable or style an op overwrites (review-compare.ts Entry). */
export interface Guarded { op: number; who: string; on: object | null; value: string; now(): string; ids?: () => ReadonlySet<string> }

/** A value the card showed was changed before the write got to it. */
export class ShownChanged extends Error {}

interface Held extends Guarded { below: ReadonlySet<string> | null }
/** What `now` answers for a layer no longer in the document. */
export const GONE_VALUE = "gone";
let held: Held[] | null = null;
let current = -1;

export function guardWith(entries: Iterable<Guarded> | null): void {
  held = entries ? [...entries].map((e) => ({ ...e, below: e.ids ? e.ids() : null })) : null;
  current = -1;
}
export const guarded = (): boolean => held !== null;

const alive = (o: object | null): boolean => !(o && Reflect.get(o, "removed") === true);
function check(e: Held): void {
  // Gone since (removed, or out of the document): the op refuses it as missing.
  const now = alive(e.on) ? e.now() : GONE_VALUE;
  if (now !== GONE_VALUE && now !== e.value) throw new ShownChanged(e.who + " changed while the write was being applied");
}
function expectNow(e: Held): void {
  if (!alive(e.on)) return;
  e.value = e.now();
  if (e.ids) e.below = e.ids();
}

/** A variable or a style: a change of one moves what layers and styles that use it read, without a word on them. So all
 *  that is still to change is checked right before it, and expected as it is right after. */
const isSource = (o: object | null): boolean => o !== null && !("parent" in o);
const pending = (op: number): Held[] => (held || []).filter((e) => e.op > op || !!e.ids);

/** Op `op`, one of a set checked together before the first of them ran, runs now (creates.ts: the tables drop each other's
 *  aliases first). */
export function inOp(op: number): void { current = op; }
/** Op `op` is about to run. */
export function startOp(op: number): void {
  current = op;
  let source = false;
  for (const e of held || []) if (e.op === op && !e.ids) { check(e); if (isSource(e.on)) source = true; }
  if (source) for (const e of pending(op)) check(e);
}
/** Right before the running op first changes `on`, nothing awaited in between. */
export function stillAsShown(on: object): void {
  for (const e of held || []) if (e.op === current && e.on === on && !e.ids) check(e);
  if (held && isSource(on)) for (const e of pending(current)) check(e);
}
/** The running op changed `on` and will again after an await: what it holds now is the op's own. */
export function asLeft(on: object): void {
  for (const e of held || []) if (e.op === current && e.on === on) expectNow(e);
}
/** Right before op `op` removes its layers: each still holds what the card showed below it. */
export function stillGoing(op: number): void {
  for (const e of held || []) if (e.op === op && e.ids) check(e);
}

const idOf = (o: object): string => String(Reflect.get(o, "id"));
function* chain(o: object): Generator<string> {
  let n: unknown = o;
  while (typeof n === "object" && n !== null && Reflect.get(n, "removed") !== true) { yield idOf(n); n = Reflect.get(n, "parent"); }
}
/** Op `op` landed: what it did to a layer another op still has to change (the same one, one above it or below it) is
 *  expected from now on. */
export function opLanded(op: number): void {
  if (!held) return;
  if (held.some((e) => e.op === op && isSource(e.on))) { for (const e of pending(op)) expectNow(e); return; }
  const own = new Set<string>(), above = new Set<string>();
  for (const e of held) if (e.op === op && e.on && !e.ids) { own.add(idOf(e.on)); for (const id of chain(e.on)) above.add(id); }
  if (!own.size) return;
  for (const e of held) {
    if (!e.on || !(e.op > op || e.ids) || !alive(e.on)) continue;
    let near = above.has(idOf(e.on));
    if (!near) for (const id of chain(e.on)) if (own.has(id)) { near = true; break; }
    if (!near && e.below) for (const id of own) if (e.below.has(id)) { near = true; break; }
    if (near) expectNow(e);
  }
}

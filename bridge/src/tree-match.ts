// tree-match.ts — which of the layers a keyed spec built is which of the children it has now (docs/write-plane-spec.md
// decision 11, #285). A child is known by what it holds, never by its place alone when that could be the wrong one: a
// row dropped from the middle of a list must not make every row after it the next one's, the designer's edits with it.
//
// In turn: by `handle`; by a name only one child on each side has; by an identical spec, in order; then what is left,
// between the children found so far, by the best in-order pairing — the one that keeps the most words in common (a text's
// words, an instance's component and values, everything below a frame) or, where there are none, the most fields. Two
// children that both have names pair only when the names are the same.
//
// Where two pairings are as good as each other the first is taken, unless the designer changed one of the layers by hand
// (OldNode.edited): then nothing says whose the edit is, and the match is `unsure`, for the caller to refuse. A lone
// child whose words all changed is taken as the same layer (`byPlace`, when it was changed by hand: the caller says so).
//
// Pure: the plugin bundle inlines it (ES2019 lib).
import { nodeKind, textOf, type TreeNodeSpec } from "./tree-spec.ts";
import type { OldNode } from "./tree-diff.ts";

export interface Matches<T> {
  /** the old node of each new child, or null (built) */
  pairs: Array<OldNode<T> | null>;
  /** new children (by index) that could each be more than one old one, of which the designer changed one by hand */
  unsure: Array<{ child: number; olds: Array<OldNode<T>> }>;
  /** pairs with nothing in common but their place, the old node changed by hand */
  byPlace: number[];
}

/** What of a node's spec counts when two are compared: tree-diff.ts `compared`, as text. */
export type Fields = (s: TreeNodeSpec) => Record<string, unknown>;
type Say = (v: unknown) => string;

/** Whether the designer changed `o`, or a layer below it, by hand. */
export const editedIn = <T>(o: OldNode<T>): boolean => o.edited === true || o.children.some(editedIn);

/** One child on either side, with what it is compared by. `whole`: the id of everything it says, itself and below; two sides of
 *  one matcher have the same id exactly when they say the same. */
interface Side { spec: TreeNodeSpec; kind: string; fields: Numbers; whole: number; words: Numbers; count: number }
/** Numbers by id, as two lists side by side: `ids` in rising order, `values[k]` the number of `ids[k]`. */
interface Numbers { ids: Int32Array; values: Int32Array }
const listed = (of: ReadonlyMap<number, number>): Numbers => {
  const ids = Int32Array.from(of.keys()).sort();
  return { ids, values: ids.map((id) => of.get(id) as number) };
};

const kindOf = (s: TreeNodeSpec): string => nodeKind(s) || "FRAME";
/** Everything a spec node says in words, itself and below: enough of it to tell two apart. */
const MAX_WORDS = 2000;
function wordsOf(s: TreeNodeSpec, kids: readonly string[]): string {
  const own: string[] = [];
  if (kindOf(s) === "TEXT") own.push(textOf(s));
  if (s.component !== undefined) own.push(s.component);
  for (const k of Object.keys(s.props || {})) { const v = (s.props as Record<string, unknown>)[k]; if (typeof v === "string") own.push(v); }
  return own.concat(kids).filter((x) => x !== "").join(" ").slice(0, MAX_WORDS);
}
/** Pairs of neighbouring characters: two texts with a word (or most of one) in common share many. `idOf`: a small number
 *  for each pair and which of its times in the text it is (the second "th" is another than the first), the same in every
 *  text. A text is the set of its numbers, 32 to a value (`ids[k]`: which 32), so that two are compared 32 at a time. */
function bigrams(text: string, idOf: (pair: number) => number): { words: Numbers; count: number } {
  const t = " " + text.toLowerCase().replace(/\s+/g, " ").trim() + " ";
  const bits = new Map<number, number>();
  if (t.length < 3) return { words: listed(bits), count: 0 };
  const times = new Map<number, number>();
  for (let i = 0; i + 1 < t.length; i++) {
    const pair = t.charCodeAt(i) * 65536 + t.charCodeAt(i + 1), nth = times.get(pair) || 0;
    times.set(pair, nth + 1);
    const id = idOf(pair * MAX_TIMES + nth);
    bits.set(id >>> 5, (bits.get(id >>> 5) || 0) | (1 << (id & 31)));
  }
  return { words: listed(bits), count: t.length - 1 };
}
/** More than the characters of a text (MAX_WORDS, a few of them longer in lower case). */
const MAX_TIMES = 8192;
/** How many bits of `x` are set. */
function ones(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
/** A number for each different value, from 0. */
function numbered<K>(): { idOf(x: K): number; size(): number } {
  const ids = new Map<K, number>();
  return { idOf(x) { let i = ids.get(x); if (i === undefined) { i = ids.size; ids.set(x, i); } return i; }, size: () => ids.size };
}

/** What tells the layers of one old tree and one new one apart, for every `matchChildren` of the two: each is read once,
 *  however many frames it is in. The trees must not change meanwhile. */
export type Matcher = ReturnType<typeof matcher>;
export function matcher(fieldsOf: Fields, say: Say) {
  // One table for the old and the new layers. A layer's children go into its text by their ids, never by their own text:
  // that would be escaped again, and so double, at every level.
  const { idOf } = numbered<string>();
  // The letter pairs, the fields' names and their values are numbers too: hundreds of rows are each compared with hundreds.
  const letters = numbered<number>(), names = numbered<string>(), values = numbered<string>();
  const side = (s: TreeNodeSpec, kids: readonly Side[], said: readonly string[]): { side: Side; text: string } => {
    const f = fieldsOf(s);
    const fields = new Map<string, string>();
    for (const k of Object.keys(f)) if (f[k] !== undefined) fields.set(k, say(f[k]));
    const text = wordsOf(s, said);
    const whole = idOf(JSON.stringify([kindOf(s), [...fields].sort((a, b) => (a[0] < b[0] ? -1 : 1)), say(s.propRefs), kids.map((k) => k.whole)]));
    const byId = new Map<number, number>();
    fields.forEach((v, k) => byId.set(names.idOf(k), values.idOf(v)));
    return { side: { spec: s, kind: kindOf(s), fields: listed(byId), whole, ...bigrams(text, letters.idOf) }, text };
  };
  type Read = ReturnType<typeof side>;
  const read = new Map<object, Read>();
  const once = (n: object, make: () => Read): Read => { let x = read.get(n); if (x === undefined) { x = make(); read.set(n, x); } return x; };
  const over = (s: TreeNodeSpec, kids: readonly Read[]): Read => side(s, kids.map((k) => k.side), kids.map((k) => k.text));
  const ofNew = (s: TreeNodeSpec): Read => once(s, () => over(s, (s.children || []).map(ofNew)));
  const ofOld = <T>(o: OldNode<T>): Read => once(o, () => over(o.spec, o.children.map((c) => ofOld(c))));
  /** The letter pairs of `held`, by which 32: 0 for every other. */
  let bits = new Int32Array(0), held: Side | null = null;
  const hold = (s: Side): void => {
    if (held === s) return;
    if (bits.length * 32 < letters.size()) bits = new Int32Array((letters.size() >>> 4) + 1);
    else if (held) for (const at of held.words.ids) bits[at] = 0;
    s.words.ids.forEach((at, k) => { bits[at] = s.words.values[k] as number; });
    held = s;
  };
  /** How much two texts share, 0 to 1 (0 when it is no more than any two texts do). Quickest when `a` is the one of the call
   *  before. */
  const shared = (a: Side, b: Side): number => {
    const all = a.count + b.count;
    // No more in common than the shorter one has.
    if (!a.count || !b.count || (2 * Math.min(a.count, b.count)) / all < COMMON) return 0;
    hold(a);
    work.texts++;
    const { ids, values } = b.words;
    let n = 0;
    for (let k = 0; k < ids.length; k++) {
      const both = (bits[ids[k] as number] as number) & (values[k] as number);
      if (both) n += ones(both);
    }
    const s = (2 * n) / all;
    return s < COMMON ? 0 : s;
  };
  /** What was compared so far (test/write-keyed.test.ts counts it). */
  const work = { texts: 0, fields: 0 };
  return { ofNew, ofOld, shared, alike: (a: Side, b: Side): number => { work.fields++; return alike(a, b); }, work };
}
/** Two texts that share less than this have nothing in common. */
const COMMON = 0.35;

/** The part of their fields two nodes have the same, 0 to 1. */
function alike(a: Side, b: Side): number {
  const p = a.fields, q = b.fields;
  let same = 0, both = 0;
  for (let i = 0, j = 0; i < p.ids.length && j < q.ids.length;) {
    const x = p.ids[i] as number, y = q.ids[j] as number;
    if (x === y) { both++; if (p.values[i] === q.values[j]) same++; i++; j++; } else if (x < y) i++; else j++;
  }
  const all = p.ids.length + q.ids.length - both;
  return all ? same / all : 1;
}

/** The old children `os` against the new ones `ns`, by index (none at the ones already paired): each pair is compared once,
 *  however often it is asked for. Figma runs this without compiling it, so what runs for each pair is kept short. */
function comparer(os: ReadonlyArray<Side | undefined>, ns: ReadonlyArray<Side | undefined>, m: Matcher) {
  const O = (i: number): Side => os[i] as Side, N = (j: number): Side => ns[j] as Side;
  // By old child, then new one: -1 until it is asked for.
  const rows: Float64Array[] = [];
  // Asked row by row or column by column: the side that stays goes first.
  let last: Side | null = null;
  const shared = (i: number, j: number): number => {
    const row = rows[i] || (rows[i] = new Float64Array(ns.length).fill(-1));
    const known = row[j] as number;
    if (known !== -1) return known;
    const o = O(i), n = N(j), s = last === n ? m.shared(n, o) : m.shared(o, n);
    last = n;
    row[j] = s;
    return s;
  };
  // The fields: a value only one side has is like no other, whatever it is, so rows that differ in nothing but their words are
  // all of one sort, and two sorts are compared once.
  const inOld = new Set<number>(), inNew = new Set<number>();
  for (const x of os) if (x) for (const v of x.fields.values) inOld.add(v);
  for (const x of ns) if (x) for (const v of x.fields.values) inNew.add(v);
  const { idOf } = numbered<string>();
  const sortOf = (x: Side | undefined): number => (x ? idOf(x.fields.ids.join() + "|" + x.fields.values.map((v) => (inOld.has(v) && inNew.has(v) ? v : -1)).join()) : -1);
  const oldSort = os.map(sortOf), newSort = ns.map(sortOf);
  const sorts: number[][] = [];
  const fields = (i: number, j: number): number => {
    const x = oldSort[i] as number, y = newSort[j] as number, row = sorts[x] || (sorts[x] = []);
    const known = row[y];
    return known !== undefined ? known : (row[y] = m.alike(O(i), N(j)));
  };
  const named = (o: Side, n: Side): boolean => o.spec.name !== undefined && n.spec.name !== undefined && o.spec.name !== n.spec.name;
  /** What two children have in common: their words, or their fields when neither says a word. */
  const common = (i: number, j: number): number => (O(i).count || N(j).count ? shared(i, j) : fields(i, j));
  return {
    shared,
    common,
    /** Whether `j` may continue `i`: not when each has a name, and they differ. */
    may: (i: number, j: number): boolean => !named(O(i), N(j)),
    /** How well `j` continues `i`: null when it cannot. A pair is worth 1 for its place, up to 4 for its words (its fields,
     *  when neither says a word), and a little for its fields. */
    score(i: number, j: number): number | null {
      const o = O(i), n = N(j);
      if (named(o, n)) return null;
      if (o.kind !== n.kind) return 0.1; // built anew in its place
      const f = fields(i, j);
      return 1 + 4 * (o.count || n.count ? shared(i, j) : f) + 0.5 * f;
    },
    /** The most `score` can be for one of `a` with one of `b`: that of the same words, and of the two sorts most alike. */
    most(a: readonly number[], b: readonly number[]): number {
      const one = (all: readonly number[], sort: readonly number[]): number[] => { const seen = new Set<number>(); return all.filter((x) => { const k = sort[x] as number; if (seen.has(k)) return false; seen.add(k); return true; }); };
      const news = one(b, newSort);
      let f = 0;
      for (const i of one(a, oldSort)) for (const j of news) f = Math.max(f, fields(i, j));
      return 5 + 0.5 * f;
    },
  };
}
/** What a pair with the same spec is worth that is to be kept before another (1). */
const SAME = 1.001;
/** Two pairings this close are as good as each other. */
const CLOSE = 0.6;
/** Past this many combinations a gap is paired in order alone (a list of many hundreds of rows all changed at once), and
 *  not at all when the designer changed one of them by hand. */
const MAX_CELLS = 250000;

/** The indexes (into `seq`) of a longest increasing run of `seq`. */
function increasing(seq: readonly number[]): number[] {
  const best: number[] = [], back: number[] = [];
  let end = -1;
  seq.forEach((x, i) => {
    best[i] = 1; back[i] = -1;
    for (let j = 0; j < i; j++) if ((seq[j] as number) < x && (best[j] as number) + 1 > (best[i])) { best[i] = (best[j] as number) + 1; back[i] = j; }
    if (end < 0 || (best[i]) > (best[end] as number)) end = i;
  });
  const out: number[] = [];
  for (let i = end; i >= 0; i = back[i] as number) out.unshift(i);
  return out;
}

/** How far from the straight way through a grid the first try looks. */
const BAND = 8;
/** The best in-order pairing of `rows` with `cols` under `worth` (null: cannot pair; else over 0, at most `top`), and which
 *  pairs another pairing as good (within `close`) has.
 *
 *  Only what can matter is looked at. A pair `d` places off the straight way leaves `d` rows or columns out, so a pairing with
 *  it is worth at most `top` for each of the others: when that is less than a pairing already found, no pair so far off is in
 *  the best one or in one as good. A list whose rows are mostly still like themselves needs a narrow band of the grid. */
function align(rows: number, cols: number, worth: (i: number, j: number) => number | null, top: number, close: number): { pairs: Array<[number, number]>; rival(i: number, j: number): boolean } {
  const most = Math.min(rows, cols);
  const near = band(rows, cols, worth, Math.min(BAND, most));
  // A width outside which every pairing is worth less than the one found, by more than `close`.
  const width = Math.min(most, Math.max(0, most - Math.floor((near.best - close - 1e-6) / top)));
  let enough = width <= near.width ? near : band(rows, cols, worth, width);
  const pairs = enough.pairs() || (enough = band(rows, cols, worth, most)).pairs() || [];
  return { pairs, rival: (i, j) => enough.through(i, j) >= enough.best - close };
}

/** `align` over the pairs at most `width` places off the straight way (all of them, from the lesser of `rows` and `cols` on). */
function band(rows: number, cols: number, worth: (i: number, j: number) => number | null, width: number) {
  // Row by row, `span` cells to each: column j of row i is at i * span + j - i - low. One cell more on each side stays 0.
  const low = Math.min(0, cols - rows) - width - 1, high = Math.max(0, cols - rows) + width + 1;
  const span = high - low + 1;
  const w = new Float64Array((rows + 1) * span).fill(-1), head = new Float64Array((rows + 1) * span), tail = new Float64Array((rows + 1) * span);
  for (let i = 0; i < rows; i++) for (let j = Math.max(0, i + low + 1), end = Math.min(cols - 1, i + high - 1); j <= end; j++) {
    const c = worth(i, j);
    if (c !== null) w[i * span + j - i - low] = c;
  }
  // Cell (i + 1, j) is `span - 1` after (i, j), and (i + 1, j + 1) is `span` after it.
  for (let i = 0; i <= rows; i++) for (let j = Math.max(0, i + low + 1), end = Math.min(cols, i + high - 1); j <= end; j++) {
    const at = i * span + j - i - low;
    let x = 0;
    if (j > 0) x = head[at - 1] as number;
    if (i > 0) {
      const up = head[at - span + 1] as number;
      if (up > x) x = up;
      if (j > 0) { const c = w[at - span] as number, y = (head[at - span] as number) + c; if (c >= 0 && y > x) x = y; }
    }
    head[at] = x;
  }
  for (let i = rows - 1; i >= 0; i--) for (let j = Math.min(cols - 1, i + high - 1), end = Math.max(0, i + low + 1); j >= end; j--) {
    const at = i * span + j - i - low;
    const down = tail[at + span - 1] as number, right = tail[at + 1] as number, c = w[at] as number, y = (tail[at + span] as number) + c;
    let x = down > right ? down : right;
    if (c >= 0 && y > x) x = y;
    tail[at] = x;
  }
  return {
    width,
    /** what the best pairing is worth */
    best: head[rows * span + cols - rows - low] as number,
    /** what the best pairing with (i, j) in it is worth (-Infinity when they cannot pair, or it is past the band) */
    through(i: number, j: number): number {
      if (j - i <= low || j - i >= high) return -Infinity;
      const at = i * span + j - i - low, c = w[at] as number;
      return c < 0 ? -Infinity : (head[at] as number) + c + (tail[at + span] as number);
    },
    /** the first best pairing, or null when it leaves the band (`align`'s width leaves no room for that) */
    pairs(): Array<[number, number]> | null {
      const out: Array<[number, number]> = [];
      for (let i = 0, j = 0; i < rows && j < cols;) {
        if (j - i <= low || j - i >= high) return null;
        const at = i * span + j - i - low, c = w[at] as number;
        if (c >= 0 && Math.abs((tail[at] as number) - (c + (tail[at + span] as number))) < 1e-9) { out.push([i, j]); i++; j++; continue; }
        // A cell past the band has no worth of its own to compare.
        if ((i + 1 < rows && j - i - 1 <= low) || (j + 1 < cols && j + 1 - i >= high)) return null;
        if ((tail[at + span - 1] as number) >= (tail[at + 1] as number)) i++;
        else j++;
      }
      return out;
    },
  };
}

/** Pair the new children `news` with the old `olds` (in the file's order). An old child with a handle pairs only by it (a
 *  new spec that gives a node a handle pairs it with an old one that had none). */
export function matchChildren<T>(olds: ReadonlyArray<OldNode<T>>, news: readonly TreeNodeSpec[], m: Matcher): Matches<T> {
  const of: Array<number | null> = news.map(() => null);
  const used = new Set<number>();
  const unsure: Matches<T>["unsure"] = [];
  const byPlace: number[] = [];
  const pair = (j: number, i: number): void => { of[j] = i; used.add(i); };
  const old = (i: number): OldNode<T> => olds[i] as OldNode<T>;
  const done = (): Matches<T> => ({ pairs: of.map((i) => (i === null ? null : old(i))), unsure, byPlace });
  news.forEach((n, j) => {
    if (n.handle === undefined) return;
    const i = olds.findIndex((o, k) => !used.has(k) && o.spec.handle === n.handle);
    if (i >= 0) pair(j, i);
  });
  const counted = (names: ReadonlyArray<string | undefined>): Map<string, number> => { const m = new Map<string, number>(); for (const x of names) if (x !== undefined) m.set(x, (m.get(x) || 0) + 1); return m; };
  const inNew = counted(news.map((n) => n.name)), inOld = counted(olds.map((o) => o.spec.name));
  const byName = new Map<string, number>();
  olds.forEach((o, i) => { if (o.spec.name !== undefined && !used.has(i) && o.spec.handle === undefined) byName.set(o.spec.name, i); });
  news.forEach((n, j) => {
    if (of[j] !== null || n.name === undefined || inNew.get(n.name) !== 1 || inOld.get(n.name) !== 1) return;
    const i = byName.get(n.name);
    if (i !== undefined) pair(j, i);
  });
  const freeOld = (): number[] => olds.map((_, i) => i).filter((i) => !used.has(i) && old(i).spec.handle === undefined);
  const freeNew = (): number[] => news.map((_, j) => j).filter((j) => of[j] === null);
  if (!freeOld().length || !freeNew().length) return done();

  const os = olds.map((o, i) => (used.has(i) || o.spec.handle !== undefined ? undefined : m.ofOld(o).side));
  const ns = news.map((n, j) => (of[j] !== null ? undefined : m.ofNew(n).side));
  const O = (i: number): Side => os[i] as Side, N = (j: number): Side => ns[j] as Side;
  const { shared, common, may, score, most } = comparer(os, ns, m);
  const edited = new Map<number, boolean>();
  const isEdited = (i: number): boolean => { let e = edited.get(i); if (e === undefined) { e = editedIn(old(i)); edited.set(i, e); } return e; };

  // Identical specs, in order. Of several alike when some went, the ones changed by hand are the last to go; when none did,
  // each keeps its own place.
  const groups = new Map<number, { olds: number[]; news: number[] }>();
  const group = (k: number): { olds: number[]; news: number[] } => { let g = groups.get(k); if (!g) { g = { olds: [], news: [] }; groups.set(k, g); } return g; };
  for (const i of freeOld()) group(O(i).whole).olds.push(i);
  for (const j of freeNew()) group(N(j).whole).news.push(j);
  const left = freeOld(), wanted = freeNew();
  const fewer = left.length > wanted.length;
  const doubtful = new Set<number>(); // alike with one changed by hand, and fewer of them now
  if (left.length * wanted.length <= MAX_CELLS) {
    // Only the old ones some new one is like; `at`: their places among all that are left.
    const at = left.map((_, a) => a).filter((a) => group(O(left[a] as number).whole).news.length > 0);
    const worth = (a: number, b: number): number | null => { const i = left[at[a] as number] as number; return O(i).whole === N(wanted[b] as number).whole ? ((fewer ? isEdited(i) : at[a] === b) ? SAME : 1) : null; };
    if (at.length) for (const [a, b] of align(at.length, wanted.length, worth, SAME, 0).pairs) pair(wanted[b] as number, left[at[a] as number] as number);
  }
  for (const g of groups.values()) {
    // The same ones in another place.
    const rest = g.olds.filter((i) => !used.has(i)).sort((a, b) => Number(isEdited(b)) - Number(isEdited(a)) || a - b);
    for (const j of g.news) { if (of[j] !== null) continue; const i = rest.shift(); if (i === undefined) break; pair(j, i); }
    // Fewer of them now, and more than are kept were changed by hand: which one went is anyone's guess.
    const lost = rest.filter(isEdited);
    if (fewer && g.news.length && g.olds.some(isEdited)) for (const i of rest) doubtful.add(i);
    const j = g.news[0];
    if (lost.length && j !== undefined) unsure.push({ child: j, olds: g.olds.map(old) });
  }

  // What is left, between the children that kept their order.
  const kept = of.map((i, j) => [i, j] as const).filter((p): p is readonly [number, number] => p[0] !== null);
  const fixed = increasing(kept.map(([i]) => i)).map((k) => kept[k] as readonly [number, number]);
  let from: readonly [number, number] = [-1, -1];
  for (const to of [...fixed, [olds.length, news.length] as const]) {
    const a = freeOld().filter((i) => i > from[0] && i < to[0]);
    const b = freeNew().filter((j) => j > from[1] && j < to[1]);
    from = to;
    if (!a.length || !b.length) continue;
    if (a.length * b.length > MAX_CELLS) {
      if (a.some(isEdited)) { unsure.push({ child: b[0] as number, olds: a.filter(isEdited).map(old) }); continue; }
      a.forEach((i, k) => { const j = b[k]; if (j !== undefined && may(i, j)) pair(j, i); });
      continue;
    }
    const best = align(a.length, b.length, (x, y) => score(a[x] as number, b[y] as number), most(a, b), CLOSE);
    // In order is not always right (a list turned round, each row reworded): a layer changed by hand that has more in
    // common with another child than with the one it got (or that child with it than with its own) is not told for sure.
    const got = new Map<number, number>(best.pairs.map(([x, y]) => [x, y] as const)), by = new Map<number, number>(best.pairs.map(([x, y]) => [y, x] as const));
    const like = (x: number, y: number): number => { const i = a[x] as number, j = b[y] as number; return O(i).kind === N(j).kind && may(i, j) ? common(i, j) : 0; };
    const crossed = new Set<number>();
    a.forEach((i, x) => {
      if (!isEdited(i)) return;
      const mineAt = got.get(x), mine = mineAt === undefined ? 0 : like(x, mineAt);
      b.forEach((j, y) => {
        if (y === mineAt || crossed.has(x)) return;
        const s = like(x, y), other = by.get(y);
        if (s > mine + 0.01 && (mineAt !== undefined || s > 0.5) && (other === undefined || s > like(other, y) + 0.01)) { crossed.add(x); unsure.push({ child: j, olds: [old(i)].concat(other === undefined ? [] : [old(a[other] as number)]) }); }
      });
    });
    for (const [x, y] of best.pairs) {
      const i = a[x] as number, j = b[y] as number;
      pair(j, i);
      if (crossed.has(x)) continue;
      const rivals = a.filter((i, r) => isEdited(i) && best.rival(r, y)).length ? a.filter((_, r) => best.rival(r, y)) : [];
      const words = common(i, j);
      if (doubtful.has(i)) unsure.push({ child: j, olds: (groups.get(O(i).whole) as { olds: number[] }).olds.map(old) });
      else if (rivals.length > 1) unsure.push({ child: j, olds: rivals.map(old) });
      else if (words === 0 && isEdited(i)) { if (a.length === 1 && b.length === 1) byPlace.push(j); else unsure.push({ child: j, olds: [old(i)] }); }
    }
  }
  // Moved and changed at once: only a child with most of its words (or fields) still there is taken for the same one.
  const o = freeOld(), n = freeNew();
  if (o.length * n.length <= MAX_CELLS) for (const j of n) {
    const likely = o.filter((i) => !used.has(i) && O(i).kind === N(j).kind && O(i).count > 0 && may(i, j) && shared(i, j) >= 0.5).sort((x, y) => shared(y, j) - shared(x, j) || x - y);
    const i = likely[0], next = likely[1];
    if (i === undefined) continue;
    if (next !== undefined && 4 * (shared(i, j) - shared(next, j)) <= CLOSE && likely.some(isEdited) || doubtful.has(i)) { unsure.push({ child: j, olds: likely.map(old) }); continue; }
    pair(j, i);
  }
  return done();
}

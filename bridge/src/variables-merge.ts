// variables-merge.ts — design/variables.json accumulates across single-screen pulls.
//
// A `--node`/`--selection` pull returns only the variables THAT node binds. Writing that slice
// straight to design/variables.json would make every pull silently delete
// the previous screen's tokens: pull screen A, pull screen B, and A's theme no longer resolves.
// Nothing would warn, because the screen JSON carries raw hex beside every binding — so the build would still
// render, just unthemed. That is the worst shape a data-loss bug can take.
//
// So: merge. A variable's identity is its Figma `key` (stable across files and across pulls); only
// when a key is absent (never seen on a real export, but the field is optional in the IR) do we fall
// back to collection+name, which is the weakest thing that is still not wrong. Collections merge the
// same way, unioning their `modes` — two slices of one collection can legitimately report different
// mode subsets.
//
// Merge direction: the NEW slice wins a value conflict (it is the fresher read of the same file) and
// the disagreement is recorded in `_conflicts` + `hygiene` rather than silently resolved. On the live
// runs that produced this module there were zero conflicts across five slices, which is the expected
// case: the slices are views of one variable set.
//
// Provenance is kept, not inferred: `_slices` records one entry per contributing pull — including the
// KEYS that pull carried — and the raw slice is also written verbatim beside its screen as
// <Screen>.vars.json by write-out.ts. So "which screen did this variable come from" survives the
// merge, and deleting design/export/variables.json resets everything.
//
// Two DIFFERENT variables (distinct keys) with the SAME collection and name are both kept — the key
// is the identity — but they are a conflict for every consumer that looks a token up by name, which
// is most of them (a theme generator, a slugged CSS variable, a designer reading a list). A real
// pull had two `Spacing / Space 4` (24 and 16) and two `Spacing / Space 2` in the union and
// an EMPTY `_conflicts`, because only same-key value changes were recorded. Each such pair is
// a `_conflicts` entry of kind "same-name", naming every key, its values and the screens whose
// slice carries it, and a CONFLICT line in `hygiene` — the two places the skills tell a reader to look.

// The per-pull slices are not under a "variables/" directory (none exists): bridge/src/pages-layout.ts's
// screenPaths() writes each slice BESIDE its screen, as pages/<Page>/<Screen>__<id>.vars.json (see
// design/README.md's template), not into a top-level variables/ directory.
import type {
  VariableCollection, Variable, VariableExtension, SliceEntry, SliceBrand, ValueConflict, SameNameConflict, VariableConflict, VariablesDoc, VariableValue,
} from "./doc-types.ts";
import { ifDefined, isRecord, isUnknownArray } from "./json-util.ts";

/** The pull a slice came from: its screen stem, its screen file, when it was read, and the Figma file it was read from. */
export interface SliceInput {
  screen: string;
  file?: string;
  at?: string;
  sourceFile?: string;
  sourceFileKey?: string;
}

/** The merged design/export/variables.json. `_note`/`exportedAt` are always set by mergeVariablesDoc
 *  (they are optional only because VariablesDoc declares them so); `_conflicts` only when non-empty. */
export interface MergedVariablesDoc extends VariablesDoc {
  collections: VariableCollection[];
  variables: Variable[];
  hygiene: string[];
  _slices: SliceEntry[];
}

/** What the CLI prints about one merge — this module never logs. */
export interface MergeStats {
  added: number;
  updated: number;
  kept: number;
  conflicts: ValueConflict[];
  nameConflicts?: SameNameConflict[];
  collections: number;
  first: boolean;
  /** the brands (extended collections) whose values were removed, because the file they were defined in no longer has them */
  goneBrands?: string[];
}

export interface MergeResult {
  doc: MergedVariablesDoc;
  stats: MergeStats;
}

/** What varId / collId read — any variable or collection (or a partial one, or nothing). */
interface Keyed { key?: unknown; name?: unknown; collection?: unknown }

export const MERGE_NOTE =
  "Merged across single-screen pulls: this file is the UNION of every --node/--selection export " +
  "written into this directory, keyed on each variable's Figma key. Per-pull slices are kept verbatim " +
  "beside each screen, as pages/<Page>/<Screen>__<id>.vars.json. Delete this file to start over.";

export function varId(v: Keyed | null | undefined): string {
  if (v && typeof v.key === "string" && v.key) return "k:" + v.key;
  return "n:" + String((v && v.collection) || "") + "\u0000" + String((v && v.name) || "");
}

export function collId(c: Keyed | null | undefined): string {
  if (c && typeof c.key === "string" && c.key) return "k:" + c.key;
  return "n:" + String((c && c.name) || "");
}

// Value equality is compared on the fields that DECIDE a token: what it resolves to per mode, and
// what kind of thing it is. Metadata that legitimately differs between slices (scopes reported by a
// partial read, hiddenFromPublishing) is not a conflict, so it does not generate noise.
function sameValue(a: Variable | null | undefined, b: Variable | null | undefined): boolean {
  return JSON.stringify(a && a.values) === JSON.stringify(b && b.values) && (a && a.type) === (b && b.type);
}

function mergeModes(prev: unknown, next: unknown): string[] {
  // Mode lists from two exports on disk (untyped JSON): only their string entries are modes.
  const out: string[] = isUnknownArray(prev) ? prev.filter((m): m is string => typeof m === "string") : [];
  for (const m of isUnknownArray(next) ? next : []) if (typeof m === "string" && !out.includes(m)) out.push(m);
  return out;
}

// prev/next are whole variables.json documents ({collections, variables, hygiene}). `slice` names the
// pull that produced `next` so the provenance list can carry it. Returns the merged doc plus the
// stats the CLI prints — callers decide how loud to be, this module never logs.
//
// `prev` is whatever variables.json is on disk (untyped JSON). It is only merged when it is an object
// carrying a `variables` or `collections` array — i.e. a document this module wrote on an earlier
// pull — and from there it is read as that shape; every array is still re-checked with
// Array.isArray and every element null-guarded, exactly as the JS did.
function asMergedDoc(prev: unknown): VariablesDoc | null {
  if (!prev || typeof prev !== "object") return null;
  const d = prev as VariablesDoc;
  return !Array.isArray(d.variables) && !Array.isArray(d.collections) ? null : d;
}

/** Old name -> new name of every variable (by Figma key) renamed between two reads. An alias names its target, so a name that
 *  several variables of the older read share says nothing about which one it meant, and is left out. */
export function renamedVariables(older: readonly Variable[], newer: readonly Variable[]): Map<string, string> {
  const uses = new Map<string, number>(), now = new Map<string, string>(), out = new Map<string, string>();
  for (const v of older) if (v) uses.set(v.name, (uses.get(v.name) ?? 0) + 1);
  for (const v of newer) if (v && v.key) now.set(v.key, v.name);
  for (const v of older) { const n = v && v.key ? now.get(v.key) : undefined; if (n !== undefined && n !== v.name && uses.get(v.name) === 1) out.set(v.name, n); }
  return out;
}
type ModeValues = Variable["values"];
/** Every mode's value with its alias (a composed colour's halves too) read through `names`. */
export function renameAliases(values: ModeValues, names: ReadonlyMap<string, string>): ModeValues {
  if (!names.size) return values;
  const read = <T,>(x: T): T => isRecord(x) && typeof x.aliasOf === "string" ? { ...x, aliasOf: names.get(x.aliasOf) ?? x.aliasOf } : x;
  const readValue = (v: VariableValue): VariableValue => {
    if (typeof v !== "object" || !("composed" in v)) return read(v);
    const c = v.composed;
    return { composed: { ...c, color: read(c.color), opacity: read(c.opacity) } as typeof c };
  };
  return Object.fromEntries(Object.entries(values).map(([mode, v]) => [mode, readValue(v)]));
}
const followRenames = (v: Variable, names: ReadonlyMap<string, string>): Variable => !names.size || !v ? v : { ...v,
  ...(v.values ? { values: renameAliases(v.values, names) } : {}),
  ...(v.extensions ? { extensions: v.extensions.map((x) => ({ ...x, values: renameAliases(x.values, names) })) } : {}) };
const brandId = (e: VariableExtension): string => collId({ key: e.collectionKey, name: e.collection });
/** A record's extensions; an entry of the file on disk that is not one is left out. */
const brandsOf = (v: Variable | undefined): VariableExtension[] =>
  (v && isUnknownArray(v.extensions) ? v.extensions : []).filter((e) => isRecord(e) && isRecord(e.values));

/** The brands (extended collections) one pull read. A pull reads every brand its file defines, and a library's only when
 *  a walked frame uses it. One listed without its `parent` was only met as the collection of a bound variable: its values
 *  were not read. */
const brandsRead = (doc: { collections?: VariableCollection[] }): SliceBrand[] => (Array.isArray(doc.collections) ? doc.collections : [])
  .flatMap((c) => (c && c.extended && c.parent !== undefined ? [{ name: c.name, ...ifDefined("key", c.key), ...ifDefined("remote", c.remote) }] : []));

const sameSource = (a: Pick<SliceInput, "sourceFile" | "sourceFileKey">, b: Pick<SliceInput, "sourceFile" | "sourceFileKey">): boolean =>
  a.sourceFileKey && b.sourceFileKey ? a.sourceFileKey === b.sourceFileKey : !!a.sourceFile && a.sourceFile === b.sourceFile;

/** The brands a recorded slice read; undefined when it does not say (an older dtwin, a damaged file). */
const sliceBrands = (s: SliceEntry): SliceBrand[] | undefined => (isUnknownArray(s.brands) ? s.brands.filter((b) => isRecord(b)) : undefined);
/** Whether `slice` takes the place of `s`: the same screen, unless each is known to be of another file and in its own place. */
const replaces = (slice: SliceInput, s: SliceEntry): boolean =>
  s.screen === slice.screen && (!s.sourceFile || !slice.sourceFile || s.file === slice.file || sameSource(s, slice));

/** The brands deleted from the file `slice` was pulled from: an earlier pull of that file found them defined in it, and
 *  this one did not. A brand another file's pull read, or may have read (an older dtwin did not record it), is not one. */
function deletedBrands(slices: readonly SliceEntry[], slice: SliceInput | undefined, read: ReadonlySet<string>): Set<string> {
  const gone = new Set<string>();
  if (!slice) return gone;
  const earlier = slices.filter((s) => s && (sliceBrands(s) || !replaces(slice, s)));
  if (earlier.some((s) => !sliceBrands(s))) return gone;
  for (const s of earlier) if (sameSource(s, slice)) for (const b of sliceBrands(s) ?? []) if (b.remote === false && !read.has(collId(b))) gone.add(collId(b));
  for (const s of earlier) if (!sameSource(s, slice)) for (const b of sliceBrands(s) ?? []) gone.delete(collId(b));
  return gone;
}

/** What a merge knows about brands: those the new pull read, those deleted, those whose values it could not read in full
 *  (by name, as the plugin's hygiene line has it), and each brand's collection. */
interface BrandContext { read: ReadonlySet<string>; gone: ReadonlySet<string>; unreadable: ReadonlySet<string>; collection: (id: string) => VariableCollection | undefined }
const UNREADABLE_BRAND = /^extended collection '(.*)': values unreadable for /s;
const unreadableBrands = (hygiene: unknown): Set<string> =>
  new Set((isUnknownArray(hygiene) ? hygiene : []).flatMap((h) => UNREADABLE_BRAND.exec(String(h))?.[1] ?? []));

const withExtensions = (v: Variable, extensions: VariableExtension[]): Variable => {
  const { extensions: _, ...rest } = v;
  return extensions.length ? { ...rest, extensions } : rest;
};
/** A variable this pull did not carry, without the brands that are gone or that the pull read and did not find it in. */
const uncarried = (v: Variable, ctx: BrandContext): Variable => (brandsOf(v).length ? withUnreadBrands(withExtensions(v, []), v, ctx) : v);

/** `v`, just read, with the brands of the earlier record that this pull did not read. What such a brand overrides is its
 *  own, so it stays when the base value changed. The modes it inherits are read again through its parent; one whose
 *  parent mode is not known keeps its value only while the base is unchanged and the parent was not seen to go. (A mode missing from
 *  a parent that was read may only be renamed, and Figma keeps a brand's mode when the parent's is deleted: it stays.) */
function withUnreadBrands(v: Variable, before: Variable, ctx: BrandContext): Variable {
  if (v.type !== before.type) return v;
  const now = new Map(brandsOf(v).map((e) => [brandId(e), e])), old = brandsOf(before);
  const lost = (id: string, name: string | undefined): boolean => ctx.gone.has(id) || (ctx.read.has(id) && !ctx.unreadable.has(name ?? ""));
  const kept = new Map(old.filter((e) => !now.has(brandId(e)) && !lost(brandId(e), e.collection)).map((e) => [brandId(e), e]));
  if (!kept.size) return v;
  const baseId = collId({ key: v.collectionKey, name: v.collection }), sameBase = sameValue(before, v);
  const done = new Map<string, ModeValues>();
  const valuesOf = (id: string): ModeValues | undefined => {
    if (id === baseId) return v.values;
    const e = kept.get(id);
    if (!e) return now.get(id)?.values;
    const known = done.get(id);
    if (known) return known;
    done.set(id, {}); // a brand that is its own ancestor (a damaged file) ends here
    const c = ctx.collection(id);
    const parentId = c && (c.parentKey || c.parent) ? collId({ key: c.parentKey, name: c.parent }) : undefined;
    const parent = parentId === undefined ? undefined : valuesOf(parentId);
    const current = sameBase && !(parentId !== undefined && !parent && lost(parentId, c?.parent));
    const overrides = new Set(Array.isArray(e.overrides) ? e.overrides : []);
    const values = Object.fromEntries(Object.entries(e.values).flatMap(([mode, value]): Array<[string, VariableValue]> => {
      if (overrides.has(mode)) return [[mode, value]];
      const from = c?.parentModes?.[mode], inherited = from === undefined ? undefined : parent?.[from];
      return inherited !== undefined ? [[mode, inherited]] : current ? [[mode, value]] : [];
    }));
    done.set(id, values);
    return values;
  };
  // In the earlier order, so pulls that alternate between two brands do not reorder the file.
  const order = [...new Set([...old.map(brandId), ...now.keys()])];
  return withExtensions(v, order.flatMap((id) => {
    const fresh = now.get(id), e = kept.get(id);
    if (fresh) return [fresh];
    const values = e && valuesOf(id);
    return values && Object.keys(values).length ? [{ ...e, values }] : [];
  }));
}

/** `v` with what its read can miss taken from the earlier record: a collection it could not resolve, and the private mark,
 *  which a consuming file cannot see. */
const withUnseen = (v: Variable, before: Variable): Variable => Object.assign({}, v,
  v.collection === undefined ? { ...ifDefined("collection", before.collection), ...ifDefined("collectionKey", before.collectionKey) } : {},
  v.remote ? ifDefined("hiddenFromPublishing", before.hiddenFromPublishing) : {});

// The hygiene lines about ONE variable, which they know by name only. The wording is figma-plugin/src/variables.ts's;
// test/resync.test.ts runs that code, so a reworded line fails there.
const VARIABLE_LINES = { scopes: /^ALL_SCOPES on '(.*)' \(/s, raw: /^semantic color '(.*)' holds a raw value /s, alias: /^broken alias in '(.*)' — target (.*) could not be resolved$/s };
type Problem = keyof typeof VARIABLE_LINES;
/** What the aliases in `values` say they point at (a composed colour's halves too): the target's id when it is broken. */
const aliasTargets = (values: ModeValues | undefined): string[] => Object.values(values ?? {})
  .flatMap((v): unknown[] => (isRecord(v) && isRecord(v.composed) ? [v.composed.color, v.composed.opacity] : [v]))
  .flatMap((x) => (isRecord(x) && typeof x.aliasOf === "string" ? [x.aliasOf] : []));

/** The earlier hygiene lines that still hold, each under its variable's present name. A pull that read a variable again
 *  says itself what is wrong with it, so an earlier line stays only where a record that pull could not judge still shows
 *  the problem: a variable it did not carry, a colour whose collection it could not resolve (so not how many modes it
 *  has), a brand it did not read. `merged` is a variable's record after the merge, `modesOf` its collection's modes. */
function linesStillHeld(lines: readonly string[], before: readonly Variable[], next: readonly Variable[],
  merged: (v: Variable) => Variable | undefined, modesOf: (v: Variable) => readonly string[] | undefined, unreadBrand: (name: string) => boolean): string[] {
  const keyOf = (problem: Problem, name: string, target = ""): string => JSON.stringify([problem, name, target]);
  const read = new Map(next.map((v) => [varId(v), v]));
  const held = new Map<string, Set<string>>(); // a problem the records show -> the present names of the variables that have it
  for (const v of before) {
    if (!v) continue;
    const now = read.get(varId(v)), last = now ?? v, after = merged(v);
    const show = (problem: Problem, target?: string): void => {
      const key = keyOf(problem, v.name, target), names = held.get(key) ?? new Set<string>();
      held.set(key, names.add(after?.name ?? v.name));
    };
    if (!now && Array.isArray(v.scopes) && v.scopes.includes("ALL_SCOPES")) show("scopes");
    if ((!now || now.collection === undefined) && last.type === "COLOR" && modesOf(after ?? v)?.length !== 1 && !aliasTargets(last.values).length) show("raw");
    const readBrands = new Set(brandsOf(now).map(brandId));
    for (const values of [now ? undefined : v.values, ...brandsOf(after ?? v).filter((e) => !readBrands.has(brandId(e))).map((e) => e.values)]) for (const target of aliasTargets(values)) show("alias", target);
  }
  return lines.flatMap((line) => {
    const text = String(line);
    for (const problem of ["scopes", "raw", "alias"] as const) {
      const [, name, target] = VARIABLE_LINES[problem].exec(text) ?? [];
      if (name !== undefined) return [...(held.get(keyOf(problem, name, target)) ?? [])].map((n) => text.replace(`'${name}'`, () => `'${n}'`));
    }
    const brand = UNREADABLE_BRAND.exec(text)?.[1];
    return brand === undefined || unreadBrand(brand) ? [line] : [];
  });
}

// The plugin's line on how many of the variables ONE pull read are a library's (figma-plugin/src/variables.ts).
const LIBRARY_COUNT = /^\d+(?= variable\(s\) referenced by this file come from a published LIBRARY)/;
/** `lines` with one library count, that of `variables`, where the first count was; none when no library variable is left. */
function withOneLibraryCount(lines: readonly string[], variables: readonly Variable[]): string[] {
  const count = variables.filter((v) => v && v.remote === true).length;
  const first = lines.findIndex((l) => LIBRARY_COUNT.test(String(l)));
  return lines.flatMap((l, i) => (!LIBRARY_COUNT.test(String(l)) ? [l] : i === first && count ? [String(l).replace(LIBRARY_COUNT, String(count))] : []));
}

export function mergeVariablesDoc(prevRaw: unknown, next: VariablesDoc | null | undefined, slice?: SliceInput): MergeResult {
  const nextDoc: VariablesDoc = next || {};
  const prev = asMergedDoc(prevRaw);
  if (!prev) {
    // First pull into this directory: nothing to merge, but stamp the provenance so the second pull
    // has a list to append to rather than an unexplained new key.
    const core = {
      collections: Array.isArray(nextDoc.collections) ? nextDoc.collections.slice() : [],
      variables: Array.isArray(nextDoc.variables) ? nextDoc.variables.slice() : [],
      hygiene: Array.isArray(nextDoc.hygiene) ? nextDoc.hygiene.slice() : [],
    };
    // Object.assign onto `core` keeps the JS key order: collections, variables, hygiene, _slices, …
    const doc: MergedVariablesDoc = Object.assign(core, { _slices: slice ? [sliceEntry(slice, core)] : [] });
    const nameConflicts = sameNameConflicts(doc.variables, doc._slices);
    applyNameConflicts(doc, nameConflicts, []);
    doc._note = MERGE_NOTE;
    doc.exportedAt = docExportedAt(doc._slices);
    return {
      doc,
      stats: { added: doc.variables.length, updated: 0, kept: 0, conflicts: [], nameConflicts, collections: doc.collections.length, first: true },
    };
  }

  const collections: VariableCollection[] = [];
  const collIndex = new Map<string, number>();
  for (const c of Array.isArray(prev.collections) ? prev.collections : []) {
    const id = collId(c);
    if (collIndex.has(id)) continue;
    collIndex.set(id, collections.length);
    collections.push(Object.assign({}, c));
  }
  for (const c of Array.isArray(nextDoc.collections) ? nextDoc.collections : []) {
    const id = collId(c);
    const at = collIndex.get(id);
    // `was` is always set when `at` is: collIndex only ever holds indexes of pushed (object) entries.
    const was = at === undefined ? undefined : collections[at];
    if (at === undefined || was === undefined) {
      collIndex.set(id, collections.length);
      collections.push(Object.assign({}, c));
      continue;
    }
    const merged: VariableCollection = Object.assign({}, was, c);
    merged.modes = mergeModes(was.modes, c.modes);
    collections[at] = merged;
  }

  const prevSlices = Array.isArray(prev._slices) ? prev._slices : [];
  const read = new Set(brandsRead(nextDoc).map(collId));
  const gone = deletedBrands(prevSlices, slice, read);
  const brands: BrandContext = { read, gone, unreadable: unreadableBrands(nextDoc.hygiene), collection: (id) => collections[collIndex.get(id) ?? -1] };

  const variables: Variable[] = [];
  const varIndex = new Map<string, number>();
  const prevVariables = Array.isArray(prev.variables) ? prev.variables : [];
  const carried = new Set((Array.isArray(nextDoc.variables) ? nextDoc.variables : []).map(varId));
  // A variable this pull does not carry may point at one it renames: its alias follows the rename, or it would name nothing.
  const renamed = renamedVariables(prevVariables, Array.isArray(nextDoc.variables) ? nextDoc.variables : []);
  for (const v of prevVariables) {
    const id = varId(v);
    if (varIndex.has(id)) continue;
    varIndex.set(id, variables.length);
    const now = followRenames(v, renamed);
    variables.push(carried.has(id) ? now : uncarried(now, brands));
  }
  const stats: MergeStats = { added: 0, updated: 0, kept: 0, conflicts: [], collections: 0, first: false };
  for (const v of Array.isArray(nextDoc.variables) ? nextDoc.variables : []) {
    const id = varId(v);
    const at = varIndex.get(id);
    // `before` is always set when `at` is: varIndex only ever holds indexes of pushed entries.
    const before = at === undefined ? undefined : variables[at];
    if (at === undefined || before === undefined) {
      varIndex.set(id, variables.length);
      variables.push(v);
      stats.added++;
      continue;
    }
    if (sameValue(before, v)) {
      // Same token, same resolution: the newer record wins whole, so a rename, new scopes and a cleared description (an
      // empty field is not written) all get here. Kept from the earlier one is only what a read can miss (withUnseen, and
      // the library brands this screen never pinned: withUnreadBrands).
      variables[at] = withUnreadBrands(withUnseen(v, before), before, brands);
      stats.kept++;
      continue;
    }
    stats.conflicts.push({
      name: v.name,
      ...ifDefined("collection", v.collection),
      ...ifDefined("key", v.key),
      was: before.values,
      now: v.values,
      ...ifDefined("from", slice && slice.screen),
    });
    variables[at] = withUnreadBrands(withUnseen(v, before), before, brands);
    stats.updated++;
  }

  const hygiene: string[] = [];
  const seenHy = new Set<string>();
  const held = linesStillHeld(Array.isArray(prev.hygiene) ? prev.hygiene : [], prevVariables, Array.isArray(nextDoc.variables) ? nextDoc.variables : [],
    (v) => variables[varIndex.get(varId(v)) ?? -1], (v) => collections[collIndex.get(collId({ key: v.collectionKey, name: v.collection })) ?? -1]?.modes,
    (name) => collections.some((c) => c.name === name && c.extended && !read.has(collId(c)) && !gone.has(collId(c))));
  for (const h of withOneLibraryCount(held.concat(Array.isArray(nextDoc.hygiene) ? nextDoc.hygiene : []), variables)) {
    const s = String(h);
    if (seenHy.has(s)) continue;
    seenHy.add(s);
    hygiene.push(h);
  }
  for (const c of stats.conflicts) {
    const line =
      `CONFLICT: '${c.name}' (${c.collection}) resolves differently in ${slice && slice.screen ? "'" + slice.screen + "'" : "the newest pull"} ` +
      `than in an earlier pull — the newest value is kept. Check which screen is right before generating a theme.`;
    if (!seenHy.has(line)) {
      seenHy.add(line);
      hygiene.push(line);
    }
  }

  // A deleted brand's collection goes too, unless a variable of its own is still here.
  const owners = new Set(variables.map((v) => collId({ key: v?.collectionKey, name: v?.collection })));
  const present = collections.filter((c) => !gone.has(collId(c)) || owners.has(collId(c)));
  const goneNames = collections.filter((c) => gone.has(collId(c)) && (!owners.has(collId(c)) || prevVariables.some((v) => brandsOf(v).some((e) => brandId(e) === collId(c))))).map((c) => c.name);
  if (goneNames.length) stats.goneBrands = goneNames;
  stats.collections = present.length;

  const slices: SliceEntry[] = prevSlices.filter((s) => !slice || !replaces(slice, s));
  if (slice) slices.push(sliceEntry(slice, nextDoc));
  const doc: MergedVariablesDoc = { collections: present, variables, hygiene, _slices: slices };
  // Value conflicts are events (a pull changed a known variable), so earlier ones are carried forward
  // rather than wiped by the next pull; same-name conflicts are a property of the union, so they are
  // recomputed from it every time.
  const seenValue = new Set<string>();
  const valueConflicts: ValueConflict[] = [];
  for (const c of (Array.isArray(prev._conflicts) ? prev._conflicts : []).concat(stats.conflicts)) {
    if (!c || c.kind === "same-name") continue;
    const id = JSON.stringify([c.key, c.name, c.collection, c.now, c.from]);
    if (seenValue.has(id)) continue;
    seenValue.add(id);
    valueConflicts.push(Object.assign({ kind: "value" }, c));
  }
  stats.nameConflicts = sameNameConflicts(variables, slices);
  applyNameConflicts(doc, stats.nameConflicts, valueConflicts);
  doc._note = MERGE_NOTE;
  doc.exportedAt = docExportedAt(doc._slices);
  return { doc, stats };
}

const SAME_NAME_PREFIX = "CONFLICT (same name): ";
const short = (k: unknown): string => (typeof k === "string" && k ? k.slice(0, 8) + "…" : "(no key)");

// Every [collection, name] held by more than one distinct variable in the union.
export function sameNameConflicts(variables: Variable[], slices: SliceEntry[] | null | undefined): SameNameConflict[] {
  const groups = new Map<string, Map<string, Variable>>();
  for (const v of variables) {
    if (!v || !v.name) continue;
    const id = String(v.collection || "") + "\u0000" + v.name;
    let group = groups.get(id);
    if (!group) { group = new Map(); groups.set(id, group); }
    group.set(varId(v), v);
  }
  const out: SameNameConflict[] = [];
  for (const members of groups.values()) {
    if (members.size < 2) continue;
    const list = [...members.values()];
    const [first] = list;
    if (first === undefined) continue; // cannot happen: members.size >= 2
    out.push({
      kind: "same-name",
      name: first.name,
      ...ifDefined("collection", first.collection),
      sameValue: list.every((v) => resolvesAlike(v, first)),
      variants: list.map((v) => ({
        ...ifDefined("key", v.key),
        values: v.values,
        screens: (slices || []).filter((s) => Array.isArray(s.keys) && v.key !== undefined && s.keys.includes(v.key)).map((s) => s.screen),
      })),
    });
  }
  return out;
}

// Same resolution under different MODE NAMES: `Space 2` = 8 under Desktop/Tablet/Mobile and 8 under
// Mode 1 is one value, and tokens.ts emits such a pair once. Shared modes must agree; with no shared
// mode, both must be one constant, and the same one.
function resolvesAlike(a: Variable, b: Variable): boolean {
  if (sameValue(a, b)) return true;
  if ((a && a.type) !== (b && b.type)) return false;
  const va = (a && a.values) || {}, vb = (b && b.values) || {};
  const shared = Object.keys(va).filter((m) => m in vb);
  if (shared.length) return shared.every((m) => JSON.stringify(va[m]) === JSON.stringify(vb[m]));
  const all = [...Object.values(va), ...Object.values(vb)].map((x) => JSON.stringify(x));
  return all.length > 0 && all.every((x) => x === all[0]);
}

function applyNameConflicts(doc: MergedVariablesDoc, nameConflicts: SameNameConflict[], valueConflicts: ValueConflict[]): void {
  // Stale same-name lines (an earlier union's screen lists) are replaced, not accumulated.
  doc.hygiene = doc.hygiene.filter((h) => !String(h).startsWith(SAME_NAME_PREFIX));
  for (const c of nameConflicts) {
    const parts = c.variants.map((v) => `key ${short(v.key)} = ${JSON.stringify(v.values || {})}` + (v.screens.length ? ` (from ${v.screens.join(", ")})` : ""));
    doc.hygiene.push(
      SAME_NAME_PREFIX +
        `${c.variants.length} different variables are all called '${c.name}'${c.collection ? ` in collection '${c.collection}'` : ""} — ` +
        parts.join(c.sameValue ? " and " : " vs ") + ". " +
        (c.sameValue
          ? "They resolve identically, so a theme emits them once, but they are still two variables."
          : "They resolve DIFFERENTLY. Both are kept here (keyed by Figma key), but anything that looks a token up by NAME gets one of them — " +
            "generate a screen's theme from that screen's own .vars.json (or design-system/tokens.json), not from this union.")
    );
  }
  const all: VariableConflict[] = [...valueConflicts, ...nameConflicts];
  if (all.length) doc._conflicts = all;
}

function sliceEntry(slice: SliceInput, doc: { variables?: Variable[]; collections?: VariableCollection[] } | null | undefined): SliceEntry {
  const vars = doc && Array.isArray(doc.variables) ? doc.variables : [];
  return {
    screen: slice.screen,
    ...ifDefined("file", slice.file),
    ...ifDefined("sourceFile", slice.sourceFile),
    ...ifDefined("sourceFileKey", slice.sourceFileKey),
    at: slice.at || new Date().toISOString(),
    variables: vars.length,
    collections: doc && Array.isArray(doc.collections) ? doc.collections.length : 0,
    brands: brandsRead(doc ?? {}),
    // Which variables THIS pull carried, by key — the provenance a same-name conflict needs to say
    // which screen each of the two variables came from.
    keys: [...new Set(vars.map((v) => v && v.key).filter((k): k is string => typeof k === "string" && !!k))].sort(),
  };
}

// A top-level freshness stamp, derived from `_slices[].at` (never invented separately from it) so a
// consumer that expects every export document to carry `exportedAt` (design-diff.ts's `previous()`,
// `dtwin doctor`'s export-age check) has one to read (without it the
// stale-baseline check that works for tokens.json could never fire for it). This is a MAX over the
// slice times, i.e. "when did the most recent contributing pull happen" — not a plain re-stamped
// "now", which must be avoided: `_slices[].at` legitimately re-appends on every
// re-pull of any ONE screen, so `exportedAt` moves whenever slices do, same as they do,
// and nothing here compares variable VALUES by exportedAt equality — that comparison stays keyed
// (`varId`/`sameValue` above), so a moved `exportedAt` alone can never manufacture a fake "token
// changed" the way a naive independent timestamp would.
export function docExportedAt(slices: SliceEntry[] | null | undefined): string | null {
  const times = (Array.isArray(slices) ? slices : []).map((s) => s && typeof s.at === "string" ? s.at : null).filter((t): t is string => Boolean(t));
  return times.length ? times.reduce((mx, t) => (t > mx ? t : mx)) : null;
}

/**
 * The library variables an earlier pull of the SAME Figma file read and this one did not, added to this pull's catalog.
 * Figma lists only the variables a file defines; a library's are found through what the walked layers bind, so walking
 * page B alone finds none of the ones only page A uses, and writing its catalog as it is would lose page A's tokens.
 * `prevRaw`: design-system/tokens.json as it was. Local variables are always read in full, so a missing one is a
 * deleted one and is not kept. A library variable both pulls read is the new read's, plus the brands (`extensions`) only
 * the earlier one saw, by mergeVariablesDoc's rules. `gone`: the brands left out because the file no longer defines them. The caller decides whether the two are one file, and skips an all-pages walk.
 */
export function keepLibraryVariables(prevRaw: unknown, next: { collections: VariableCollection[]; variables: Variable[]; hygiene?: string[] }): { collections: VariableCollection[]; variables: Variable[]; kept: number; gone: string[] } {
  const prev = asMergedDoc(prevRaw);
  const collections: VariableCollection[] = [], variables = next.variables.slice();
  const at = new Map<string, number>();
  variables.forEach((v, i) => { if (!at.has(varId(v))) at.set(varId(v), i); });
  const wanted = new Set<string>();
  const want = (key: string | undefined, name: string | undefined): void => { wanted.add(collId({ key, name })); };
  const prevCollections = (Array.isArray(prev?.collections) ? prev.collections : []).filter(Boolean);
  const read = new Set(brandsRead(next).map(collId));
  const gone = new Set(prevCollections.filter((c) => c.extended && c.remote === false && !read.has(collId(c))).map(collId));
  const lineage = new Map(prevCollections.map((c) => [collId(c), c]));
  for (const c of next.collections) lineage.set(collId(c), { ...lineage.get(collId(c)), ...c });
  const brands: BrandContext = { read, gone, unreadable: unreadableBrands(next.hygiene), collection: (id) => lineage.get(id) };
  let kept = 0;
  for (const v of Array.isArray(prev?.variables) ? prev.variables : []) {
    if (!v || v.remote !== true) continue;
    const i = at.get(varId(v));
    const now = i === undefined ? undefined : variables[i];
    if (i === undefined || now === undefined) {
      at.set(varId(v), variables.length);
      const old = uncarried(v, brands);
      variables.push(old);
      want(v.collectionKey, v.collection);
      for (const e of brandsOf(old)) want(e.collectionKey, e.collection);
      kept++;
      continue;
    }
    if (now.remote !== true) continue;
    const merged = withUnreadBrands(now, v, brands);
    variables[i] = merged;
    for (const e of brandsOf(merged)) want(e.collectionKey, e.collection);
  }
  // A brand only met this time (brandsRead) keeps the lineage read before, which its kept values are inherited through.
  for (const c of next.collections) collections.push(c.extended && c.parent === undefined ? lineage.get(collId(c)) ?? c : c);
  const have = new Set(collections.map(collId));
  for (const c of prevCollections) {
    if (have.has(collId(c)) || !(wanted.has(collId(c)) || wanted.has(collId({ name: c.name })))) continue;
    have.add(collId(c));
    collections.push(c);
  }
  return { collections, variables, kept, gone: prevCollections.filter((c) => gone.has(collId(c))).map((c) => c.name) };
}

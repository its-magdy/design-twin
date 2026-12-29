// export-indexes.ts — the indexes a pull MERGES into: what is on disk before it writes, and what a page walk leaves of it.
//
// An export directory fills up over many pulls, so no pull may write an index from its own reply alone. pages-layout.ts
// says what a pull's own files and rows are (pure, shared with the plugin's download); write-out.ts writes bytes, under
// the export's lock. This module is between them: it reads the earlier indexes, and merges a walk into them. (A single
// screen merges by pages-layout.ts mergeScreenIndex / mergeRootIndex.)
//
// An index that is there but unusable (a merge conflict's markers, a hand edit) is never taken for an absent one: it is
// copied to `<file>.broken` before it is replaced, the pull says so, and its rows are taken from the other index — the
// root lists every page's screens, and each page index lists its own.
import fs from "node:fs";
import path from "node:path";
import { errCode } from "./errmsg.ts";
import { ifDefined, isRecord } from "./json-util.ts";
import { sameFigmaFile, sameScreenRow } from "./pages-layout.ts";
import type { KnownPageDir, PageLayout, ScreenIndexRow } from "./pages-layout.ts";
import { isRowList, pulledLater } from "./export-reader.ts";
import { anyJson, readJson } from "./read-json.ts";
import type { IndexRow, IrNode, LayersDoc } from "./doc-types.ts";

/** A JSON file to merge into: its document, null when there is none, or `broken` — why it is there but unusable. */
export function readToMerge(file: string, usable: (doc: unknown) => boolean): { doc: unknown; broken?: string } {
  const read = readJson(file, anyJson);
  if ("error" in read) return read.missing ? { doc: null } : { doc: null, broken: read.error };
  return usable(read.doc) ? { doc: read.doc } : { doc: null, broken: "is not a document dtwin writes" };
}

/** Copies an unusable file to `<file>.broken` (`.broken-2`, …: never over an earlier one) and returns the copy's name.
 *  Throws when it cannot be copied, so a file that could not be kept is not replaced either. */
export function setAside(file: string): string {
  for (let i = 1; ; i++) {
    const to = file + ".broken" + (i > 1 ? "-" + i : "");
    try { fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL); return path.basename(to); } catch (e) { if (errCode(e) !== "EEXIST") throw e; }
  }
}

const rowsOf = (doc: unknown): unknown[] => (isRecord(doc) && Array.isArray(doc.layers) ? doc.layers.filter(Boolean) : []);
const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

// The lists beside the rows that hold entries of many pages: each page's canvas background, and its redlines. A page index
// holds its own page's, the root every page's — also those of a page with no layers, which has no page index.
const PAGE_LISTS = ["pageSettings", "measurements"] as const;
type PageList = (typeof PAGE_LISTS)[number];
const entriesOf = (doc: unknown, list: PageList): Array<Record<string, unknown>> => (isRecord(doc) && Array.isArray(doc[list]) ? doc[list].filter(isRecord) : []);
/** Whether two things filed under a page (a row, a list's entry, a page) are of one page: its id, else its name. */
const onePage = (a: { page?: unknown; pageId?: unknown }, b: { page?: unknown; pageId?: unknown }): boolean => (a.pageId && b.pageId ? a.pageId === b.pageId : a.page === b.page);

/** The page indexes of an export before a pull writes to it. */
export interface PriorIndexes {
  /** pages/index.json with its `pageDirs` and `layers` put together again from the page indexes (readPriorIndexes);
   *  null when the export has no index at all */
  root: Record<string, unknown> | null;
  /** every directory under pages/ that holds a known page */
  dirs: KnownPageDir[];
  /** a directory's index; put together from the root's rows when it is unusable or missing, null when nothing lists it */
  pageIndex(dir: string): Record<string, unknown> | null;
  /** the unusable indexes ("/"-separated, relative to the export), and why */
  broken: ReadonlyMap<string, string>;
  /** whether a row of these indexes is dated by its file's time on disk alone: neither it nor its root said when it was pulled */
  guessed(row: unknown): boolean;
  /** rows only the root index held, with no date and no file on disk, that are not in `root`: an export of their screen
   *  is on disk, and which of the two is the older cannot be told */
  undated: readonly MissingScreen[];
  /** rows a PAGE index still holds, their file not on disk, that gave way to an export of their screen that is on disk
   *  and that a walk takes out of that index (mergeWalk): a row with no date (`undated`: which of the two is the older
   *  cannot be told), or a dated one beside a pull that stopped before the indexes, whose file says the later date. A
   *  pull of one screen takes them out too (withoutScreen), and says the undated ones */
  leftPages: ReadonlyArray<MissingScreen & { undated: boolean }>;
}

/**
 * Reads the indexes, the page indexes first: every pull writes its page's index before the root, so a page index is
 * never behind the root for the rows of its own directory. The root can be behind: a pull stopped between the two, and
 * dtwin 0.3.1 and earlier wrote a walk's own pages into it and nothing else. So the root's rows are the page indexes',
 * each screen once (the one pulled last, export-reader.ts pulledLater: a page renamed in Figma leaves its old directory's rows), and
 * the root's own only where no page index is. A row that says its own date and is the later one stays also when its file
 * is gone — a row with no date counts as the earlier one — so that it reaches the root and the readers, which then name the
 * missing file instead of reading the older export as the screen's design (#376). Not beside a pull that stopped before the
 * indexes: its row says no date, its file a later one than the missing row, and it is the screen's current export.
 *
 * Every row comes with a date, because a walk's row had none before it carried `exportedAt`: the root's stamp when the
 * root listed it, else the time its file was written.
 *
 * `pageSettings` and `measurements` are put together from both, the last read of a page deciding: an entry goes when a
 * page index says its page was walked since (`walk`), so a pull stopped before the root brings nothing back. An entry of
 * an export from before entries were dated has the root's date and file, since that root held one walk's entries only.
 */
export function readPriorIndexes(exportDir: string): PriorIndexes {
  const broken = new Map<string, string>();
  const read = (rel: string, usable: (doc: Record<string, unknown>) => boolean): Record<string, unknown> | null => {
    const r = readToMerge(path.join(exportDir, rel), (d) => isRecord(d) && usable(d));
    if (r.broken) broken.set(rel, r.broken);
    return isRecord(r.doc) ? r.doc : null;
  };
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(exportDir, "pages"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { /* no pages/ yet */ }
  const onDisk = read("pages/index.json", (d) => (Array.isArray(d.pageDirs) || Array.isArray(d.layers)) && (d.layers === undefined || isRowList(d.layers)));
  const rootRows = rowsOf(onDisk), rootStamp = onDisk ? str(onDisk.exportedAt) : null;
  const listed = new Set(rootRows.map(fileOf));
  const entries: unknown[] = onDisk && Array.isArray(onDisk.pageDirs) ? onDisk.pageDirs : [];
  const written = new Map<string, number>();
  const writtenAt = (file: string | null): number => {
    if (file === null) return -1;
    let t = written.get(file);
    if (t === undefined) { try { t = fs.statSync(path.join(exportDir, file)).mtimeMs; } catch { t = -1; } written.set(file, t); }
    return t;
  };
  const guessed = new Set<unknown>(); // rows dated by their file alone: nothing else says when they were pulled
  const pulled = (row: unknown): { at: string | undefined; written: number } =>
    ({ at: isRecord(row) && !guessed.has(row) ? str(row.exportedAt) ?? undefined : undefined, written: writtenAt(fileOf(row)) });
  const dated = (row: unknown): unknown => {
    if (!isRecord(row) || str(row.exportedAt)) return row;
    const file = fileOf(row), t = writtenAt(file);
    const at = rootStamp && listed.has(file) ? rootStamp : t >= 0 ? new Date(t).toISOString() : null;
    if (!at) return row;
    const out = { ...row, exportedAt: at };
    if (at !== rootStamp || !listed.has(file)) guessed.add(out);
    return out;
  };

  const pages = new Map<string, Record<string, unknown> | null>();
  for (const dir of names) {
    const doc = read(`pages/${dir}/index.json`, (d) => isRowList(d.layers));
    if (doc) { pages.set(dir, { ...doc, layers: rowsOf(doc).map(dated) }); continue; }
    const entry = entries.find((e) => isRecord(e) && e.dir === dir);
    pages.set(dir, isRecord(entry) ? { page: entry.page, pageId: entry.pageId, layers: rootRows.filter((r) => inDir(fileOf(r), dir)).map(dated) } : null);
  }

  const rows: unknown[] = [];
  const at = new Map<unknown, number[]>(); // node id -> where its rows are in `rows`
  const sameScreen = (a: unknown, b: unknown): boolean => isRecord(a) && isRecord(b) && (sameScreenRow(a, asRow(b)) || sameScreenRow(b, asRow(a)));
  const inRoot = (row: unknown): boolean => rootRows.some((r) => sameScreen(r, row));
  // A row that says when it was pulled and whose file is gone, beside a row of the same screen whose file is there and
  // that was pulled earlier, or says no date (a row without one is from dtwin 0.3.1 or earlier). Its file is
  // the screen's newest export, so its row is the one that stays: with the other, the older export would be the screen's.
  const saidAt = (r: unknown): number => (isRecord(r) && !guessed.has(r) ? Date.parse(str(r.exportedAt) ?? "") : NaN);
  const gone = (r: unknown): boolean => fileOf(r) !== null && writtenAt(fileOf(r)) < 0;
  const missingNewer = (r: unknown, other: unknown): boolean => gone(r) && !gone(other) && !Number.isNaN(saidAt(r)) && !(saidAt(other) >= saidAt(r));
  // A pull that stopped before the indexes: `r`'s file is there and says a later date than the row of the missing `other`,
  // while r's own row says none (it is dated by its file's time). That file is the screen's current export, as
  // otherExports and verify-locate.ts read it, so the missing row gives way to it.
  const fileSaid = new Map<string, number>();
  const saidByFile = (r: unknown): number => {
    const file = fileOf(r);
    if (file === null) return NaN;
    let t = fileSaid.get(file);
    if (t === undefined) { const doc = readJson(path.join(exportDir, file), anyJson); t = "doc" in doc && isRecord(doc.doc) ? Date.parse(str(doc.doc.exportedAt) ?? "") : NaN; fileSaid.set(file, t); }
    return t;
  };
  const stoppedPull = (r: unknown, other: unknown): boolean => gone(other) && !gone(r) && guessed.has(r) && !Number.isNaN(saidAt(other)) && saidByFile(r) >= saidAt(other);
  const undated: MissingScreen[] = [], rootOnly = new Set<unknown>(), leftPages: Array<MissingScreen & { undated: boolean }> = [];
  const add = (row: unknown, fromRoot = false): void => {
    const id = isRecord(row) ? row.id : undefined;
    if (fromRoot) rootOnly.add(row);
    const same = (at.get(id) ?? []).find((i) => sameScreen(rows[i], row));
    if (same !== undefined) {
      const was = rows[same];
      // of a screen the root lists, a row dated by its file alone gives way to any other, whatever that file's time (as
      // export-reader.ts reads them) — also to one whose file is gone: that one is then named, no older one judged
      const firm = (r: unknown): boolean => !guessed.has(r) && inRoot(r);
      const [a, b] = [firm(row) && guessed.has(was), firm(was) && guessed.has(row)];
      const [c, d] = [missingNewer(row, was), missingNewer(was, row)];
      const [e, f] = [stoppedPull(row, was), stoppedPull(was, row)];
      const wins = e || (!f && (c || (!d && (a || (!b && pulledLater(pulled(row), pulled(was)))))));
      const lost = wins ? was : row, kept = wins ? row : was;
      if (wins) rows[same] = row;
      if (!isRecord(lost) || !gone(lost)) return;
      const left = { name: str(lost.name) ?? String(id), id: String(id), file: fileOf(lost) ?? "", older: fileOf(kept) ?? "" };
      const noDate = Number.isNaN(saidAt(lost));
      if (rootOnly.has(lost)) { if (noDate) undated.push(left); }
      else if (!gone(kept) && (noDate || e || f)) leftPages.push({ ...left, undated: noDate });
      return;
    }
    at.set(id, [...(at.get(id) ?? []), rows.length]);
    rows.push(row);
  };
  for (const doc of pages.values()) for (const r of rowsOf(doc)) add(r);
  for (const r of rootRows) if (![...pages].some(([dir, doc]) => doc && inDir(fileOf(r), dir))) add(dated(r), true);
  const pageDirs = [...pages].flatMap(([dir, doc]) => {
    const n = rowsOf(doc).length;
    return doc && n ? [{ page: doc.page, pageId: doc.pageId, dir, index: `pages/${dir}/index.json`, layers: n }] : [];
  });
  const lists: Partial<Record<PageList, unknown[]>> = {};
  const docs = [...pages.values()];
  const walks = docs.flatMap((doc): Array<Record<string, unknown>> => (doc && isRecord(doc.walk) ? [{ ...doc.walk, page: doc.page, pageId: doc.pageId }] : []));
  const when = (x: Record<string, unknown>): string => str(x.exportedAt) ?? "";
  const ofOnePage = (x: Record<string, unknown>, e: Record<string, unknown>): boolean => onePage(x, e) && sameFigmaFile(x, { ...asRow(e), page: str(x.page) });
  // each read of a page once, however many entries it left
  const readsOf = (list: Array<Record<string, unknown>>): Array<Record<string, unknown>> =>
    [...new Map(list.map((x) => [JSON.stringify([x.page, x.pageId, x.exportedAt, x.sourceFile, x.sourceFileKey]), x])).values()];
  for (const list of PAGE_LISTS) {
    const inPages = docs.flatMap((doc) => entriesOf(doc, list));
    const inRoot = entriesOf(onDisk, list)
      .map((e) => (str(e.exportedAt) ? e : { ...e, ...ifDefined("exportedAt", rootStamp ?? undefined), ...ifDefined("sourceFile", str(onDisk?.sourceFile) ?? undefined), ...ifDefined("sourceFileKey", str(onDisk?.sourceFileKey) ?? undefined) }));
    const read = readsOf([...walks, ...inPages]), readAny = readsOf([...read, ...inRoot]);
    const own = inPages.filter((e) => !readAny.some((x) => when(x) > when(e) && ofOnePage(x, e)));
    const rest = inRoot.filter((e) => !read.some((x) => when(x) >= when(e) && ofOnePage(x, e)));
    if (own.length || rest.length) lists[list] = [...own, ...rest];
  }
  const { pageSettings: _s, measurements: _m, ...rootFields } = onDisk ?? {};
  const root = onDisk || rows.length ? { ...rootFields, ...lists, pageDirs, layers: rows } : null;

  // A directory nothing describes (no index, or an unusable one the root does not list) is left out: the next page of
  // that name takes it, as it would an empty one. Its unusable index is still set aside, never lost.
  const dirs = [...pages].flatMap(([dir, doc]): KnownPageDir[] => {
    if (!doc) return [];
    const fileKeys = [...new Set(rowsOf(doc).map((r) => (isRecord(r) ? str(r.sourceFileKey) : null)).filter((k): k is string => k !== null))];
    return [{ dir, page: str(doc.page), pageId: str(doc.pageId), fileKeys }];
  });
  return { root, dirs, pageIndex: (dir) => pages.get(dir) ?? null, broken, guessed: (row) => guessed.has(row), undated, leftPages };
}
const fileOf = (row: unknown): string | null => (isRecord(row) ? str(row.file) : null);
const inDir = (file: string | null, dir: string): boolean => file !== null && file.startsWith(`pages/${dir}/`);
// A row read off disk as sameScreenRow takes one: only its identity fields are read.
const asRow = (r: Record<string, unknown>): ScreenIndexRow => ({
  name: str(r.name) ?? "", id: str(r.id) ?? "", file: str(r.file) ?? "", page: str(r.page), pageId: str(r.pageId),
  ...ifDefined("sourceFile", str(r.sourceFile) ?? undefined), ...ifDefined("sourceFileKey", str(r.sourceFileKey) ?? undefined),
});

/** The other page indexes that list a screen `row` replaces (its page was renamed or it moved, so it has a new directory),
 *  without it: left there, its old row would come back once the new one is gone. Also without the rows that left for an
 *  export on disk (`prior.leftPages`, and `gone`: missingBeside's undated ones), as a walk writes them. */
export function withoutScreen(prior: PriorIndexes, row: ScreenIndexRow, ownDir: string, gone: readonly string[] = []): Array<{ path: string; data: { layers: unknown[] } }> {
  const left = new Set([...prior.leftPages.map((l) => l.file), ...gone]);
  return prior.dirs.flatMap(({ dir }) => {
    const doc = dir === ownDir ? null : prior.pageIndex(dir);
    const before = rowsOf(doc), layers = before.filter((r) => !sameScreenRow(r, row) && !left.has(fileOf(r) ?? ""));
    return layers.length === before.length ? [] : [{ path: `pages/${dir}/index.json`, data: { ...doc, layers } }];
  });
}

/** Whether a walk read everything on the pages it covered. When not (a depth limit, a layer or a page Figma could not
 *  read), what it did not find may still be there. A page that failed is said only in the plugin's warnings (collect.ts). */
export function walkIsComplete(doc: LayersDoc): boolean {
  const m = doc.manifest;
  if (!m) return true;
  return !m.truncated && !m.unreadable && !(m.warnings ?? []).some((w) => /may miss pages|^page '.*' (?:failed to load|could not be read)/s.test(w));
}

/** Whether a complete walk also read every variable it met: one Figma could not look up is said only in the warnings
 *  (run.ts varName). It says nothing about the screens, so it is not part of walkIsComplete. */
export const variablesAreComplete = (doc: LayersDoc): boolean =>
  walkIsComplete(doc) && !(doc.manifest?.warnings ?? []).some((w) => w.startsWith("variable metadata unavailable"));

/** A screen an earlier pull wrote that a walk of its page no longer finds. */
export interface StaleScreen {
  name: string;
  id: string;
  /** its file, still on disk */
  file: string;
  /** `renamed`: the walk wrote the layer under another file name. `gone`: an earlier walk's top-level layer this walk
   *  has nowhere. `unseen`: a screen pulled on its own that this walk has nowhere — deleted, moved to another page, or
   *  inside something a walk exports as one picture, which cannot be told apart, so its row stays. */
  why: "renamed" | "gone" | "unseen";
}

/** A screen whose newest indexed export is not on disk while an older export of it still is (#376). */
export interface MissingScreen {
  name: string;
  id: string;
  /** the file its row names, which is not on disk */
  file: string;
  /** the older export of the same screen that is on disk */
  older: string;
}

/** A screen an index row names with no date, whose file is not on disk, while another export of it is: the row goes, and
 *  which of the two was the older cannot be told. `older` is that other export. */
export type UndatedScreen = MissingScreen;

/** A screen file on disk whose name carries a node id (`<Layer>__<id>.json`), as mergeWalk asks for them: what its
 *  document says of when it was pulled and from which Figma file (a walk's layer file says no date). */
export interface ScreenFileOnDisk { file: string; exportedAt?: string; sourceFile?: string; sourceFileKey?: string }

/** What a page walk writes to the indexes once it is merged with the earlier ones. */
export interface MergedWalk {
  indexFiles: Array<{ path: string; data: unknown }>;
  root: Record<string, unknown>;
  stale: StaleScreen[];
  /** rows kept though their file is not on disk: an older export of the screen is, and must not be read as the current one */
  missing: MissingScreen[];
  /** rows with no date that left with their file, an export of their screen being on disk: which is older cannot be told */
  undated: UndatedScreen[];
  /** screen files of ANOTHER Figma file this walk writes over (a copied file repeats names and ids) */
  replacedFromOther: string[];
}

function idsIn(roots: ReadonlyArray<IrNode | undefined>): Set<string> {
  const ids = new Set<string>();
  const visit = (n: IrNode | null | undefined): void => {
    if (!n || typeof n !== "object") return;
    ids.add(n.id);
    if (Array.isArray(n.children)) for (const c of n.children) visit(c);
  };
  for (const r of roots) visit(r);
  return ids;
}

/**
 * Merges a walk's own layout (buildPageLayout) into the earlier indexes. A walk rewrites its pages' rows and leaves
 * every other row it finds, as long as the row's file is on disk (a row whose file is gone goes with it: that is how a
 * screen deleted from disk leaves the index — unless an older export of the same screen is still on disk, see below):
 *   - a row of a screen the walk exported gives way to the walk's (sameScreenRow), which keeps the earlier row's
 *     `variables` / `assets` pointers when it names the same file of the same Figma file: those siblings are still there;
 *   - an earlier WALK's row (it has `bytes`) of a layer that is nowhere on its page any more is dropped, its file kept;
 *   - a row a single-screen pull wrote is kept, whether or not the walk reached that layer;
 *   - a row whose file is NOT on disk stays while an older export of its screen is (another index's row of the screen,
 *     or a file no row names — `exportsOf`): without the row nothing would say that a newer export existed, and every
 *     reader would take the older one for the current design (#376). It is returned in `missing`, and it goes once the
 *     screen is pulled again, the older export is deleted too, or a complete walk of its page no longer finds a
 *     top-level layer an earlier walk exported. A row with no date cannot be told from an older pull, and goes: it is
 *     returned in `undated` when another export of its screen is on disk, so that the pull says so.
 * The same goes for the page indexes the walk does not write itself: one that loses a row (its page was renamed, so the
 * walk's directory is another) is written again without it. `pageSettings` and `measurements` keep the entries of every page
 * the walk did not read, each under its own date; a page it did read has what it read, so a background put back to the
 * default, or redlines that were removed or not asked for this time, are gone. The walk's other fields (`exportedAt`, `scope`,
 * `flows`, `manifest`, …) are the root's. `oneFile`: whether two paths that differ only by case are one file on this disk.
 */
/**
 * The other export of a row's screen that is on disk, the row's own file being gone: another row's file, else a file no
 * row names. `older`: whether it is the older one by the dates — only then is the row kept (mergeWalk). A file dated later
 * than the row is none: it is a pull that stopped before the indexes (verify-locate.ts reads that one as current). What
 * says no date counts as older than a dated row: a row dated by its file's time alone (its time on disk is reset by a
 * checkout) by its export's own date when that says one, else it is from dtwin 0.3.1 or earlier; a file no row names
 * (a walk's layer file says none) was replaced by the row. Beside a row that itself says no date, nothing is known to
 * be older. `taken`: the files the pull at hand writes itself.
 */
export function otherExports(prior: PriorIndexes, exists: (rel: string) => boolean, exportsOf: (id: string) => readonly ScreenFileOnDisk[], taken: (file: string) => boolean):
  (row: Record<string, unknown>, file: string, id: string) => { file: string; older: boolean } | null {
  const everyRow = [...rowsOf(prior.root), ...prior.dirs.flatMap(({ dir }) => rowsOf(prior.pageIndex(dir)))].filter(isRecord);
  const indexedFiles = new Set(everyRow.map(fileOf));
  return (row, file, id) => {
    const at = Date.parse(str(row.exportedAt) ?? "");
    const dated = !Number.isNaN(at);
    const later = (when: string | null | undefined): boolean => dated && Date.parse(when ?? "") >= at;
    let onDisk: readonly ScreenFileOnDisk[] | null = null;
    const files = (): readonly ScreenFileOnDisk[] => (onDisk ??= exportsOf(id));
    for (const r of everyRow) {
      const other = fileOf(r);
      if (r === row || other === null || other === file || r.id !== id || taken(other)) continue;
      if (!(sameScreenRow(r, asRow(row)) || sameScreenRow(row, asRow(r))) || !exists(other)) continue;
      if (later(prior.guessed(r) ? files().find((x) => x.file === other)?.exportedAt : str(r.exportedAt))) continue;
      return { file: other, older: dated };
    }
    for (const x of files()) {
      if (x.file === file || indexedFiles.has(x.file) || taken(x.file) || later(x.exportedAt)) continue;
      // of another Figma file only when both say which and they differ (node ids repeat across files)
      const src = str(row.sourceFile), key = str(row.sourceFileKey);
      if (src && x.sourceFile && (key && x.sourceFileKey ? key !== x.sourceFileKey : src !== x.sourceFile)) continue;
      return { file: x.file, older: dated };
    }
    return null;
  };
}

/** The rows of `prior`'s root whose file is not on disk while another export of their screen is (#376), as a pull of one
 *  screen finds them. `own`: the row the pull writes. `missing`: that export is the older one by the dates — the pull
 *  leaves the row, and only says so. `undated`: the row says no date, so which is older cannot be told (mergeWalk) — the
 *  pull takes it out of the indexes (withoutScreen's `gone`) and says so. That other export is then a file no row
 *  names: beside another ROW the dateless one is in `prior.undated` / `prior.leftPages` already, and not in the root. */
export function missingBeside(prior: PriorIndexes, own: ScreenIndexRow, exists: (rel: string) => boolean, exportsOf: (id: string) => readonly ScreenFileOnDisk[]): { missing: MissingScreen[]; undated: UndatedScreen[] } {
  const beside = otherExports(prior, exists, exportsOf, (file) => file === own.file);
  const missing: MissingScreen[] = [], undated: UndatedScreen[] = [];
  for (const row of rowsOf(prior.root)) {
    if (!isRecord(row)) continue;
    const file = str(row.file), id = str(row.id);
    if (file === null || id === null || file === own.file || sameScreenRow(row, own) || exists(file)) continue;
    const other = beside(row, file, id);
    if (other) (other.older ? missing : undated).push({ name: str(row.name) ?? id, id, file, older: other.file });
  }
  return { missing, undated };
}

export function mergeWalk(built: PageLayout, doc: LayersDoc, prior: PriorIndexes, exists: (rel: string) => boolean, oneFile: (a: string, b: string) => boolean,
  exportsOf: (id: string) => readonly ScreenFileOnDisk[] = () => []): MergedWalk {
  const stale = new Map<string, StaleScreen>();
  const missing = new Map<string, MissingScreen>();
  const undated = new Map<string, UndatedScreen>(prior.undated.map((u) => [u.file, u]));
  const replacedFromOther = new Set<string>();
  const walked = built.meta.layers ?? [];
  const byFile = new Map(walked.map((r) => [r.file.toLowerCase(), r]));
  const byId = new Map<string, IndexRow[]>();
  for (const r of walked) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  const ids = idsIn((doc.layers ?? []).map((l) => l.tree));
  const source = { ...ifDefined("sourceFile", doc.sourceFile), ...ifDefined("sourceFileKey", doc.sourceFile ? doc.sourceFileKey : undefined) };
  const walkedPages = built.meta.pageDirs;
  const pageOf = (row: Record<string, unknown>) => walkedPages.find((p) => onePage(p, row));
  // A page the walk covered and found no layers on has no directory of its own to merge: it is known by name only.
  const named = new Set([...(doc.pages ?? []), ...(doc.page ? [doc.page] : [])]);
  const cut = !walkIsComplete(doc); // absence says nothing
  const beside = otherExports(prior, exists, exportsOf, (file) => byFile.has(file.toLowerCase()));
  const keeps = (row: unknown): boolean => {
    if (!isRecord(row)) return true;
    const file = str(row.file), id = str(row.id);
    if (file === null) return true;
    const page = pageOf(row);
    const mine = sameFigmaFile(row, { ...source, page: page ? page.page : str(row.page), pageId: page ? page.pageId ?? null : str(row.pageId) });
    const over = byFile.get(file.toLowerCase());
    if (over && (over.file === file || oneFile(over.file, file))) {
      if (row.sourceFile && doc.sourceFile && !mine) replacedFromOther.add(file);
      return false;
    }
    const there = exists(file);
    if (id === null) return there;
    const entry: Omit<StaleScreen, "why"> = { name: str(row.name) ?? id, id, file };
    if ((byId.get(id) ?? []).some((w) => sameScreenRow(row, w))) {
      if (there) stale.set(file, { ...entry, why: "renamed" });
      return false;
    }
    if (!there) {
      // gone from disk. An earlier walk's layer that a complete walk of its page no longer finds is gone from Figma too.
      if (mine && page && !ids.has(id) && !cut && typeof row.bytes === "number") return false;
      const other = beside(row, file, id);
      if (other === null) return false;
      if (!other.older) { undated.set(file, { ...entry, older: other.file }); return false; }
      missing.set(file, { ...entry, older: other.file });
      return true;
    }
    if (!mine || ids.has(id) || cut) return true;
    if (page) {
      const gone = typeof row.bytes === "number";
      stale.set(file, { ...entry, why: gone ? "gone" : "unseen" });
      return !gone;
    }
    if (doc.scope === "all-pages" || (typeof row.page === "string" && named.has(row.page))) stale.set(file, { ...entry, why: "unseen" });
    return true;
  };

  // The pages the walk read. A plugin from before `pagesRead` names a page with no layers only by
  // the entries it sends; without any, the earlier ones stay, dated.
  const readPages: Array<{ page?: unknown; pageId?: unknown }> = [...walkedPages, ...(doc.pagesRead ?? []), ...(doc.pageSettings ?? []), ...(doc.measurements ?? [])];
  // An entry of pageSettings / measurements stays unless the walk read its page, or its page is not in the file any more.
  const keepsEntry = (e: Record<string, unknown>): boolean => {
    if (!sameFigmaFile(e, { ...source, page: str(e.page), pageId: str(e.pageId) })) return true;
    if (readPages.some((p) => onePage(p, e))) return false;
    return cut || doc.scope !== "all-pages";
  };
  const keptEntries = (from: unknown, own?: unknown): Partial<Record<PageList, unknown[]>> => {
    const out: Partial<Record<PageList, unknown[]>> = {};
    for (const list of PAGE_LISTS) {
      const mine = entriesOf(own, list), kept = entriesOf(from, list).filter(keepsEntry);
      if (mine.length || kept.length) out[list] = [...mine, ...kept];
    }
    return out;
  };

  const priorRows = rowsOf(prior.root);
  const earlier = new Map(priorRows.map((r) => [fileOf(r), r]));
  // The walk's row, with the pointers to the siblings an earlier single-screen pull of the same file left.
  const withSiblings = (row: IndexRow): IndexRow => {
    const was = earlier.get(row.file);
    if (!isRecord(was) || !sameFigmaFile(was, row)) return row;
    const pointer = (key: "variables" | "assets"): string | undefined => { const f = str(was[key]); return f !== null && !row[key] && exists(f) ? f : undefined; };
    return { ...row, ...ifDefined("variables", pointer("variables")), ...ifDefined("assets", pointer("assets")) };
  };

  const own = new Set(walkedPages.map((p) => p.dir));
  const indexFiles: MergedWalk["indexFiles"] = built.indexFiles.map((f, i) => {
    const was = prior.pageIndex(walkedPages[i]?.dir ?? ""), before = rowsOf(was);
    return { path: f.path, data: { ...f.data, ...keptEntries(was, f.data), layers: [...f.data.layers.map(withSiblings), ...before.filter(keeps)] } };
  });
  const counts = new Map(indexFiles.map((f) => [f.path, rowsOf(f.data).length]));
  const otherDirs: unknown[] = [];
  for (const { dir } of prior.dirs) {
    if (own.has(dir)) continue;
    const doc = prior.pageIndex(dir), before = rowsOf(doc), layers = before.filter(keeps);
    const lost = PAGE_LISTS.some((list) => !entriesOf(doc, list).every(keepsEntry));
    if (doc && (lost || layers.length !== before.length)) {
      const { pageSettings, measurements, ...fields } = doc;
      indexFiles.push({ path: `pages/${dir}/index.json`, data: { ...fields, ...(lost ? keptEntries(doc) : { ...ifDefined("pageSettings", pageSettings), ...ifDefined("measurements", measurements) }), layers } });
    }
    if (doc && layers.length) otherDirs.push({ page: doc.page, pageId: doc.pageId, dir, index: `pages/${dir}/index.json`, layers: layers.length });
  }
  const root = {
    ...built.meta,
    ...keptEntries(prior.root, built.meta),
    pageDirs: [...walkedPages.map((p) => ({ ...p, layers: counts.get(p.index) ?? p.layers })), ...otherDirs],
    layers: [...walked.map(withSiblings), ...priorRows.filter(keeps)],
  };
  return { indexFiles, root, stale: [...stale.values()], missing: [...missing.values()], undated: [...undated.values()], replacedFromOther: [...replacedFromOther] };
}

/** The screens whose newest export is missing beside an older one, in one line; none when there are none. */
export function missingLines(missing: readonly MissingScreen[]): string[] {
  if (!missing.length) return [];
  const max = 10;
  return [`MISSING: the newest export of ${missing.length} screen(s) is in the index but its file is not on disk, and an older export of the same screen is — ` +
    "the row stays, so that the older file is not read as the current design. Pull each again (`dtwin pull --node <id>`), or delete the older file too to drop the screen: " +
    missing.slice(0, max).map((m) => `'${m.name}' (${m.id}) ${m.file} (older: ${m.older})`).join(", ") + (missing.length > max ? `, …and ${missing.length - max} more` : "")];
}

/** The rows that left with no date beside another export of their screen, in one line; none when there are none. */
export function undatedLines(undated: readonly UndatedScreen[]): string[] {
  if (!undated.length) return [];
  const max = 10;
  return [`UNDATED: ${undated.length} screen(s) left the index: their row named a file that is not on disk and said no date (an export of dtwin 0.3.1 or earlier), ` +
    "so it cannot be told whether the export of the same screen that is on disk is the older one. If that one may be out of date, pull the screen again (`dtwin pull --node <id>`): " +
    undated.slice(0, max).map((m) => `'${m.name}' (${m.id}) ${m.file} (on disk: ${m.older})`).join(", ") + (undated.length > max ? `, …and ${undated.length - max} more` : "")];
}

/** The stale screens in words, one line per kind. */
export function staleLines(stale: readonly StaleScreen[]): string[] {
  const of = (why: StaleScreen["why"], say: (n: number) => string): string[] => {
    const list = stale.filter((s) => s.why === why);
    if (!list.length) return [];
    const max = 10;
    return [`STALE: ${say(list.length)}: ` + list.slice(0, max).map((s) => `'${s.name}' (${s.id}) ${s.file}`).join(", ") + (list.length > max ? `, …and ${list.length - max} more` : "")];
  };
  return [
    ...of("gone", (n) => `${n} screen(s) from an earlier pull are not on their page in Figma any more — taken out of the index, files NOT deleted`),
    ...of("renamed", (n) => `${n} screen(s) were renamed in Figma or moved since an earlier pull — the index names the new file, the old one was NOT deleted`),
    ...of("unseen", (n) => `${n} screen(s) from an earlier pull were not found by this walk (deleted or moved in Figma, or inside a layer exported as one picture) — still in the index, check them`),
  ];
}

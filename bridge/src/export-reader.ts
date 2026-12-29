// export-reader.ts — the READING side of an export: the one module every reader of the export layout asks, beside the
// modules that WRITE it (pages-layout.ts the pages/ tree, design-system-layout.ts the design-system split, both written
// by write-out.ts). It owns six things, and no reader re-derives any of them:
//
//   1) WHICH export: exportRoot(dir) — the dir given, else FIGMA_EXPORT_DIR, else this project's export (project-layout
//      findExportDir: design/export, or design/ on the older flat layout). write-out.ts writes where this reads. A
//      reader handed the design dir instead asks exportInDesignDir.
//   2) EVERY SCREEN: readExportIndex(root). An export indexes its screens twice: the root pages/index.json (`layers`,
//      flattened across pages, plus `pageDirs`) and each page's own pages/<dir>/index.json. A walk now merges into
//      both (export-indexes.ts mergeWalk), but in an export from before it did they disagree: a page walk REPLACED the
//      root index with that walk's pages alone, while the page indexes of an earlier walk stayed on disk and stayed true. So "the root's `layers`"
//      is not "every screen": a screen the first walk exported is in its page's index only once a second walk covers
//      other pages. The index gives one answer:
//        - rows: every row of the root index, then of every page index on disk (each `pageDirs` entry's index, then
//          every pages/<dir>/index.json), each screen once. Two rows are one screen by the WRITER's identity
//          (pages-layout.ts sameScreenRow, the rule mergeScreenIndex replaces a row by: the same file, or the same node
//          of the same Figma file — the key when both rows carry one, else the file name; an unstamped row and a
//          stamped one by their pageId), so a reader never keeps a row the next write would replace. The root's row
//          beats a page index's, unless the page index's is dated later and its file can be read: a pull writes the
//          page index first, so one stopped before the root (or an older root put back) leaves the root behind.
//          Between two page indexes' rows of one screen — a page renamed in Figma between pulls files the screen under
//          a second dir, and the old dir's index keeps the old row — the one pulled later wins (pulledLater): by the
//          rows' own dates, an undated one's being when its screen file was written. An index's own write time says nothing of
//          its rows (a single-screen pull rewrites a page index and carries its other rows over unchanged).
//        - isExported(id): some index lists the node.
//        - fileOf(row): the row's screen file, inside the export root only (a hand-edited `file` with `..` reads nothing).
//        - exportedAtOf(row): when the row's screen was pulled — its own stamp, else (a page walk stamps its root index
//          once) the root index's, for a row the root index lists.
//        - problems: every index that is there but unusable, by its export-relative name.
//        - flows: the prototype flow starts, merged the same way, since a walk replaces the root's `flows` with its own
//          pages' alone. A page's flows are KNOWN from the root's `flows`, or from its page index's `flows` (a walk
//          writes them there, empty for a page with none); one page's flows come from one source — the root first,
//          then the first page index that has them (each pageDirs entry's index before the leftovers); a page index
//          whose `walk` is of the same Figma file and dated later than the source so far replaces it (the root is
//          behind, as above). An export none
//          of whose page indexes carries `flows` (written before they did) knows the flows of the root's own pages
//          (its pageDirs). Every other indexed page's flows are UNKNOWN — an earlier walk's page whose index predates
//          `flows`, a page only single-screen pulls filed — and flowsKnown(row) / flowsUnknownPages say which, so a
//          reader never computes reachability from a partial list.
//   3) THE DESIGN SYSTEM'S STAMP: readDesignSystemStamp(root) — design-system.json's exportedAt/file/colorProfile, else
//      those a split part carries (design-system-layout.ts stamps every part).
//   4) A MANIFEST POINTER: designSystemPart(root, part) — the file design-system.json's `files.<part>` names, inside the
//      export only, or one sentence saying why there is none.
//   5) THE COMPONENT CATALOG: readComponentCatalog(root) — its rows and where they came from: the `files.componentsLocal`
//      pointer (the split layout), else design-system.json's own inline `components` (an export from before the split);
//      or why there is none.
//   6) FRESHNESS, PER SOURCE: readExportFreshness(root) — the design system's stamp (3), the page walk's, every screen (2)
//      grouped by the Figma file it came from, and the newest screen. export-verdict.ts judges it (attribution, age,
//      staleness), which is what doctor's export summary and figma_status's snapshot / lastScreenExport report.
//
// Nothing here throws: a missing or unreadable file adds nothing, and a reader that reports it gets the reason.
import fs from "node:fs";
import path from "node:path";
import { EXPORT_DIR, EXPORT_SUBDIR, findExportDir, looksLikeExportDir } from "./project-layout.ts";
import { sameFigmaFile, sameScreenRow } from "./pages-layout.ts";
import { DESIGN_SYSTEM_DIR, DESIGN_SYSTEM_FILES } from "./design-system-layout.ts";
import { isRecord } from "./json-util.ts";
import { isScreenDoc } from "./screen-shape.ts";
import { readJson } from "./read-json.ts";
import type { DocGuard, ReadResult } from "./read-json.ts";
import type { DesignSystemManifest, DesignSystemStamp, IndexRow, PageDirEntry, PrototypeFlow } from "./doc-types.ts";

const PAGES = "pages";
const INDEX = "index.json";

/** The export root a reader reads: `dir` when given, else FIGMA_EXPORT_DIR, else this project's export (project-layout
 *  findExportDir: design/export, or design/ on the older flat layout) — absolute, resolved against `cwd`. */
export function exportRoot(dir?: string | null, cwd: string = process.cwd()): string {
  return path.resolve(cwd, dir || process.env.FIGMA_EXPORT_DIR || findExportDir(cwd).rel);
}

/** The export a design dir holds, by findExportDir's rule one level down: `<designDir>/export`, else `<designDir>`
 *  itself when that is an export (the older flat layout). For a reader handed the design dir rather than the export. */
export function exportInDesignDir(designDir: string): string {
  const sub = path.join(designDir, EXPORT_SUBDIR);
  return !looksLikeExportDir(sub) && looksLikeExportDir(designDir) ? path.resolve(designDir) : path.resolve(sub);
}

/** `base` joined with a "/"-separated relative path, resolved, when it lies strictly inside `within` (default `base`) —
 *  else null (a pointer or a referenceImage.path with `..` segments never reads a file outside the export). Lexical
 *  only: no file is touched, and a symlink placed inside is followed (no writer here makes one). */
export function resolveInside(base: string, rel: string, within: string = base): string | null {
  const root = path.resolve(within), file = path.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path.sep) ? file : null;
}

/** A pointer an export document holds ("/"-separated, relative to the export root), resolved inside the root only;
 *  an absolute pointer is refused too. */
const inside = (root: string, rel: unknown): string | null => (typeof rel === "string" && rel && !path.isAbsolute(rel) ? resolveInside(root, rel) : null);
/** A file an export document names ("/"-separated, relative to the export root — an index row's `file`), absolute,
 *  inside the root only; null for anything else (an absolute path, `..` leaving the root, a non-string). */
export const exportFileOf = (root: string, rel: unknown): string | null => inside(root, rel);

/** An export file that is there but unusable: its name relative to the export root ("/"-spelt), and why. */
export interface ExportProblem { readonly file: string; readonly error: string }
const relOf = (root: string, file: string): string => path.relative(root, file).split(path.sep).join("/");
const problemOf = (root: string, file: string, read: ReadResult<unknown>): ExportProblem | null =>
  "error" in read && !read.missing ? { file: relOf(root, file), error: read.error } : null;

// ---------------------------------------------------------------- the index's guards
// Each checks the fields this module reads, and nothing more. A null row (an older index could hold one) is skipped.
// Each `Object.assign` is marked pure so a bundle that inlines this module for one helper drops the guards it never calls.
const optStr = (x: unknown): boolean => x === undefined || typeof x === "string";
const isIndexRowLike = (x: unknown): x is IndexRow => isRecord(x) && typeof x.id === "string" && typeof x.name === "string";
/** An index's `layers`: what a page or root index must hold to be read, and to be merged into (export-indexes.ts). */
export const isRowList = (x: unknown): x is Array<IndexRow | null> => Array.isArray(x) && x.every((r) => r === null || isIndexRowLike(r));
/** pages/index.json as read: `pageDirs` entries are checked for their `dir`/`index` pointers only. */
interface RootIndexOnDisk { pageDirs: Array<Partial<Pick<PageDirEntry, "dir" | "index">> & { page?: unknown; pageId?: unknown }>; layers?: Array<IndexRow | null>; exportedAt?: string; file?: unknown; sourceFile?: unknown; flows?: unknown; page?: unknown; pages?: unknown; pageSettings?: unknown }
// A prototype flow's start as pages-layout.ts writes it into pages/index.json `flows`; the reader keeps the rows that name a node.
const isFlowLike = (x: unknown): x is PrototypeFlow => isRecord(x) && typeof x.nodeId === "string" && typeof x.name === "string" && optStr(x.page) && optStr(x.pageId);
const isPagesRootIndex: DocGuard<RootIndexOnDisk> = /* @__PURE__ */ Object.assign(
  (x: unknown): x is RootIndexOnDisk => isRecord(x) && Array.isArray(x.pageDirs) && x.pageDirs.every((d) => isRecord(d) && optStr(d.dir) && optStr(d.index))
    && (x.layers === undefined || isRowList(x.layers)) && optStr(x.exportedAt),
  { expected: "the export's pages/index.json: an object with a `pageDirs` array (and `layers`, when present, an array of {id, name, file})" });
interface PageIndexOnDisk { layers: Array<IndexRow | null>; page?: unknown; pageId?: unknown; flows?: unknown; walk?: unknown }
const isPageIndex: DocGuard<PageIndexOnDisk> = /* @__PURE__ */ Object.assign(
  (x: unknown): x is PageIndexOnDisk => isRecord(x) && isRowList(x.layers),
  { expected: "a page index (pages/<Page>/index.json): an object with a `layers` array of {id, name, file}" });

// ---------------------------------------------------------------- where the index lives
/** A screen export's sibling file of `kind`: `<stem>.vars.json` (its variable slice) or `<stem>.assets.json` (its asset
 *  manifest) — pages-layout.ts screenPaths' names, beside the screen. */
export function screenSiblingFile(screenFile: string, kind: "vars" | "assets"): string {
  return screenFile.replace(/\.json$/i, "") + "." + kind + ".json";
}

/** The root index file of the export at `exportRoot`. */
export const rootIndexFile = (exportRoot: string): string => path.join(exportRoot, PAGES, INDEX);
/** Whether `exportRoot` holds an export index (pages/index.json). */
export const hasExportIndex = (exportRoot: string): boolean => fs.existsSync(rootIndexFile(exportRoot));

/** The root of the pages/ tree a screen file sits in — `<root>/pages/<dir>/<Screen>.json` — whether or not its root
 *  index is there (readExportIndex still reads the page indexes of such a tree); else null. */
export function pagesRootOfScreen(screenFile: string): string | null {
  const pages = path.dirname(path.dirname(path.resolve(screenFile)));
  return path.basename(pages) === PAGES ? path.dirname(pages) : null;
}

/** The export root a screen file sits in — `<root>/pages/<dir>/<Screen>.json`, with `<root>/pages/index.json` there —
 *  else null (a legacy design/<Screen>.json, a file outside any export). */
export function exportRootOfScreen(screenFile: string): string | null {
  const root = pagesRootOfScreen(screenFile);
  return root !== null && hasExportIndex(root) ? root : null;
}

/** The export root a mistaken dir points at: the first ancestor holding pages/index.json, else one that sits just below
 *  (`<dir>/export`, `<dir>/design/export`). null when there is none. */
export function findExportRoot(dir: string): string | null {
  const abs = path.resolve(dir);
  for (let d = path.dirname(abs); ; d = path.dirname(d)) {
    if (hasExportIndex(d)) return d;
    if (path.dirname(d) === d) break;
  }
  for (const sub of [EXPORT_SUBDIR, EXPORT_DIR]) {
    if (hasExportIndex(path.join(abs, sub))) return path.join(abs, sub);
  }
  return null;
}

// ---------------------------------------------------------------- every screen
/** Whether the index row `a` is a later pull of its screen than `b`: by the rows' own dates (a checkout or a copy resets a
 *  file's time, not a row's date), an undated row's being the time its screen file was written; equal dates by those times.
 *  One order for any number of rows, whichever is read first. `written` is -1 for a file that is not there: never the later one. */
export function pulledLater(a: { at: string | undefined; written: number }, b: { at: string | undefined; written: number }): boolean {
  const when = (x: typeof a): number => { const t = Date.parse(x.at ?? ""); return Number.isNaN(t) ? x.written : t; };
  return a.written >= 0 && b.written >= 0 && when(a) !== when(b) ? when(a) > when(b) : a.written > b.written;
}

/** One export's index, read once. */
export interface ExportIndex {
  /** the export root, as given */
  readonly root: string;
  /** pages/index.json was read */
  readonly indexed: boolean;
  /** why pages/index.json is there but unusable; null when it was read or is absent */
  readonly rootProblem: string | null;
  /** every index that is there but unusable (the root's among them): its rows are not in `rows` */
  readonly problems: readonly ExportProblem[];
  /** every indexed screen once: the root index's rows, then the page indexes' (see the top of the file) */
  readonly rows: readonly IndexRow[];
  /** pages/index.json's own `exportedAt` (a page walk stamps its root index once); undefined when absent */
  readonly rootExportedAt: string | undefined;
  /** the Figma file pages/index.json names: its `file`, else its `sourceFile`, when a non-empty string */
  readonly rootSourceFile: string | undefined;
  /** the prototype flow starts of every page whose flows are known (see the top of the file): the rows that name a
   *  start node; empty when there are none */
  readonly flows: readonly PrototypeFlow[];
  /** the indexed pages whose flows are not known, each once (by pageId, else name) — their screens' reachability
   *  cannot be told from `flows` */
  readonly flowsUnknownPages: ReadonlyArray<{ readonly page?: string; readonly pageId?: string }>;
  /** whether the flows of the row's page are known */
  flowsKnown(row: IndexRow): boolean;
  /** some index lists the node */
  isExported(id: string): boolean;
  /** the row's screen file (absolute), when its `file` lies inside the export root; else null */
  fileOf(row: Pick<IndexRow, "file">): string | null;
  /** when the row's screen was pulled: its own `exportedAt`, else the root index's for a row the root index lists (a
   *  page walk stamps its root index once); undefined when neither is there */
  exportedAtOf(row: IndexRow): string | undefined;
  /** the latest page index's row of the same screen pulled later than `row`, by its own date, that `rows` left out (its
   *  file is missing or cannot be read): `row` is an older pull of the screen. undefined: none is known */
  newerLeftOutOf(row: IndexRow): IndexRow | undefined;
  /** the rows that gave way to another row of their screen: older pulls, whose files may still be on disk */
  readonly leftOut: readonly IndexRow[];
}

// A page's identity: its id, else (an export from before page ids) its name — buildPageLayout's bucket key.
const pageKey = (pageId: unknown, page: unknown): string =>
  typeof pageId === "string" && pageId ? "id:" + pageId : "name:" + (typeof page === "string" && page ? page : "(no page)");

// Every page index file, each once (absolute): each pageDirs entry's `index` pointer (else pages/<dir>/index.json), then
// every other pages/<dir>/index.json on disk — a page an earlier walk exported is listed by no pageDirs entry any more.
function pageIndexFiles(root: string, pageDirs: RootIndexOnDisk["pageDirs"]): string[] {
  const files: string[] = [];
  const add = (f: string | null): void => { if (f !== null && !files.includes(path.resolve(f))) files.push(path.resolve(f)); };
  const ofDir = (dir: string | undefined): string | null =>
    dir && !/[\\/]/.test(dir) && dir !== ".." && dir !== "." ? path.join(root, PAGES, dir, INDEX) : null;
  for (const pd of pageDirs) add(pd.index ? inside(root, pd.index) : ofDir(pd.dir));
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(path.join(root, PAGES), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { /* no pages/ */ }
  for (const d of dirs) add(ofDir(d));
  return files;
}

/** The export at `exportRoot`'s index: every screen row once, under one merge rule. Never throws. */
export function readExportIndex(exportRoot: string): ExportIndex {
  const root = exportRoot;
  const rootFile = rootIndexFile(root);
  const read = readJson(rootFile, isPagesRootIndex);
  const rootDoc = "doc" in read ? read.doc : null;
  const problems: ExportProblem[] = [];
  const rootProblem = problemOf(root, rootFile, read);
  if (rootProblem) problems.push(rootProblem);
  const rows: IndexRow[] = [];
  const byId = new Map<string, IndexRow[]>();
  const files = new Set<string>();
  const fromRoot = new Set<IndexRow>();
  const leftOut: IndexRow[] = []; // rows dropped beside another row of their screen
  const overRoot = new Set<IndexRow>(); // page index rows that replaced a root row: what takes their place must be able to take the root's
  // when the row's screen file was last written; -1 when it cannot be read (it loses to any row whose file is there)
  const written = new Map<IndexRow, number>();
  const writtenAt = (row: IndexRow): number => {
    let t = written.get(row);
    if (t === undefined) {
      const f = inside(root, row.file);
      try { t = f === null ? -1 : fs.statSync(f).mtimeMs; } catch { t = -1; }
      written.set(row, t);
    }
    return t;
  };
  const hasFile = (row: IndexRow): boolean => { const file: unknown = row.file; return typeof file === "string" && file !== ""; };
  // A row with no `file` (hand-edited; the guards ask only for id and name) shares no file with another such row.
  const probeOf = (row: IndexRow): IndexRow => (hasFile(row) ? row : { ...row, file: "\u0000no file " + rows.length });
  // sameScreenRow(older, newer) is the writer's rule, and it is not symmetric: asked with the newer row second
  const sameScreen = (older: IndexRow, newer: IndexRow): boolean => (hasFile(older) && older.file === newer.file) || sameScreenRow(probeOf(older), newer);
  const keep = (row: IndexRow, isRoot: boolean): void => {
    rows.push(row);
    const bucket = byId.get(row.id);
    if (bucket) bucket.push(row); else byId.set(row.id, [row]);
    if (hasFile(row)) files.add(row.file);
    if (isRoot) fromRoot.add(row);
  };
  const rootStamp = rootDoc?.exportedAt || undefined;
  const exportedAtOf = (row: IndexRow): string | undefined => (typeof row.exportedAt === "string" && row.exportedAt) || (fromRoot.has(row) ? rootStamp : undefined);
  const dateOf = (row: IndexRow): number => Date.parse(exportedAtOf(row) ?? "");
  // `a` says when it was pulled, and that is after `b` — or `b` says no date at all: only dtwin 0.3.1 and earlier wrote rows without one, so
  // a row without is the earlier pull (it used to count as the later one, and the older export was read without a word)
  const datedAfter = (a: IndexRow, b: IndexRow): boolean => !Number.isNaN(dateOf(a)) && !(dateOf(b) >= dateOf(a));
  // a page index's row a root row gives way to must be one a reader can use: its file is there and holds a screen
  const readable = (row: IndexRow): boolean => { const f = inside(root, row.file); return f !== null && "doc" in readJson(f, isScreenDoc); };
  // one screen, one row (see the top of the file). The root's rows come first: the writer merged them already, and the
  // first of two it left is kept. A page index's row replaces the rows of its screen kept so far when it was pulled after
  // each of them, else it is dropped.
  const take = (row: IndexRow, isRoot: boolean): void => {
    const candidates = [...(byId.get(row.id) ?? []), ...(hasFile(row) && files.has(row.file) ? rows.filter((k) => k.file === row.file && k.id !== row.id) : [])];
    if (isRoot) { if (!candidates.some((k) => sameScreen(row, k))) keep(row, true); return; }
    const newer = (k: IndexRow): boolean =>
      fromRoot.has(k) || overRoot.has(k) ? datedAfter(row, k) && readable(row) : pulledLater({ at: exportedAtOf(row), written: writtenAt(row) }, { at: exportedAtOf(k), written: writtenAt(k) });
    const conflicts = candidates.filter((k) => (newer(k) ? sameScreen(k, row) : sameScreen(row, k)));
    if (!conflicts.length) { keep(row, false); return; }
    if (conflicts.some((k) => !newer(k))) { if (hasFile(row)) leftOut.push(row); return; }
    const at = Math.min(...conflicts.map((k) => rows.indexOf(k))); // the earliest: removing the others leaves it in place
    if (conflicts.some((k) => fromRoot.has(k) || overRoot.has(k))) overRoot.add(row);
    for (const k of conflicts) {
      if (hasFile(k)) leftOut.push(k);
      rows.splice(rows.indexOf(k), 1);
      const bucket = byId.get(k.id) ?? [];
      bucket.splice(bucket.indexOf(k), 1);
      if (!bucket.length) byId.delete(k.id);
      if (hasFile(k) && !rows.some((r) => r.file === k.file)) files.delete(k.file);
    }
    keep(row, false);
    rows.splice(rows.length - 1, 1);
    rows.splice(at, 0, row);
  };
  for (const row of rootDoc?.layers ?? []) if (row) take(row, true);
  // flows, by page identity (pageId, else the name): the root's first, then each page index's that carries them
  const flowsByPage = new Map<string, PrototypeFlow[]>();
  const rootFlows = Array.isArray(rootDoc?.flows) ? rootDoc.flows.filter(isFlowLike) : [];
  for (const fl of rootFlows) {
    const k = pageKey(fl.pageId, fl.page);
    const list = flowsByPage.get(k);
    if (list) list.push(fl); else flowsByPage.set(k, [fl]);
  }
  const fromRootFlows = new Set(flowsByPage.keys());
  // the walk that found them: when it ran, and the Figma file it read (page ids repeat across files)
  const walkOf = (w: Record<string, unknown>): { at: number; source: Pick<IndexRow, "sourceFile" | "sourceFileKey"> } => ({
    at: typeof w.exportedAt === "string" ? Date.parse(w.exportedAt) : NaN,
    source: { ...(typeof w.sourceFile === "string" ? { sourceFile: w.sourceFile } : {}), ...(typeof w.sourceFileKey === "string" ? { sourceFileKey: w.sourceFileKey } : {}) },
  });
  const flowsFrom = new Map([...fromRootFlows].map((k) => [k, walkOf(isRecord(rootDoc) ? rootDoc : {})]));
  let pageIndexFlows = false;
  for (const f of pageIndexFiles(root, rootDoc?.pageDirs ?? [])) {
    const page = readJson(f, isPageIndex);
    const problem = problemOf(root, f, page);
    if (problem) problems.push(problem);
    if (!("doc" in page)) continue;
    for (const row of page.doc.layers) if (row) take(row, false);
    if (!Array.isArray(page.doc.flows)) continue;
    pageIndexFlows = true;
    const k = pageKey(page.doc.pageId, page.doc.page);
    const walk = walkOf(isRecord(page.doc.walk) ? page.doc.walk : {}), had = flowsFrom.get(k);
    const id = { page: typeof page.doc.page === "string" ? page.doc.page : null, pageId: typeof page.doc.pageId === "string" ? page.doc.pageId : null };
    if (had && !(walk.at > had.at && sameFigmaFile({ ...id, ...had.source }, { ...id, ...walk.source }))) continue;
    flowsByPage.set(k, page.doc.flows.filter(isFlowLike));
    flowsFrom.set(k, walk);
    fromRootFlows.delete(k);
  }
  // an export from before page indexes carried flows: the root's flows are those of the pages its walk covered — by
  // pageSettings' identity, else the walk's page name(s). A page a later single-screen pull added to pageDirs was not
  // walked: its flows stay unknown (a merge keeps the root's walk fields). With neither recorded, every page dir.
  if (!pageIndexFlows) {
    const walked = new Set<string>();
    const settings: unknown[] = Array.isArray(rootDoc?.pageSettings) ? rootDoc.pageSettings : [];
    // a merged root also keeps the settings of pages earlier walks read, each under its own date: not this walk's
    for (const s of settings) if (isRecord(s) && (s.exportedAt === undefined || s.exportedAt === rootDoc?.exportedAt)) walked.add(pageKey(s.pageId, s.page));
    const names = new Set<string>();
    if (typeof rootDoc?.page === "string" && rootDoc.page) names.add(rootDoc.page);
    const pages: unknown[] = Array.isArray(rootDoc?.pages) ? rootDoc.pages : [];
    for (const p of pages) if (typeof p === "string" && p) names.add(p);
    const covered = (pd: RootIndexOnDisk["pageDirs"][number]): boolean =>
      walked.size ? walked.has(pageKey(pd.pageId, pd.page)) : names.size ? typeof pd.page === "string" && names.has(pd.page) : true;
    for (const pd of rootDoc?.pageDirs ?? []) { const k = pageKey(pd.pageId, pd.page); if (!flowsByPage.has(k) && covered(pd)) flowsByPage.set(k, []); }
  }
  const flowsKnown = (row: IndexRow): boolean => flowsByPage.has(pageKey(row.pageId, row.page));
  const unknownPages = new Map<string, { page?: string; pageId?: string }>();
  for (const row of rows) {
    const k = pageKey(row.pageId, row.page);
    if (flowsByPage.has(k) || unknownPages.has(k)) continue;
    const p: { page?: string; pageId?: string } = {};
    if (typeof row.page === "string" && row.page) p.page = row.page;
    if (typeof row.pageId === "string" && row.pageId) p.pageId = row.pageId;
    unknownPages.set(k, p);
  }
  // the root's flows in their order, then each other known page's
  const flows = [...rootFlows.filter((fl) => fromRootFlows.has(pageKey(fl.pageId, fl.page))), ...[...flowsByPage].filter(([k]) => !fromRootFlows.has(k)).flatMap(([, list]) => list)];
  const label = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
  const rootLabel = rootDoc ? label(rootDoc.file) ?? label(rootDoc.sourceFile) : undefined;
  const newerLeftOutOf = (row: IndexRow): IndexRow | undefined => {
    return leftOut.filter((l) => l.id === row.id && datedAfter(l, row) && (sameScreen(row, l) || sameScreen(l, row))).sort((a, b) => dateOf(b) - dateOf(a))[0];
  };
  return {
    root,
    indexed: rootDoc !== null,
    rootProblem: rootProblem && rootProblem.error,
    problems,
    rows,
    rootExportedAt: rootStamp,
    rootSourceFile: rootLabel,
    flows,
    flowsUnknownPages: [...unknownPages.values()],
    flowsKnown,
    isExported: (id) => byId.has(id),
    fileOf: (row) => inside(root, row.file),
    exportedAtOf,
    newerLeftOutOf,
    leftOut,
  };
}

// ---------------------------------------------------------------- a screen file given by its path
/**
 * Why the screen export at `file` is NOT its screen's current design, as far as its export's indexes say: an index names
 * another file for a later pull of the same screen, and that file is missing or cannot be read (#376). One sentence, for a
 * command that was handed the file itself and so never asked the index (plan-skeleton, audit, cross-check, verify-screen
 * --expect, design-diff, outline); null when nothing says so — also for a file in no export, or one that cannot be read
 * (its reader says that). The file may be the row's own, an older pull's that another row replaced, or one no row names.
 * Its own date decides when it says one (a pull that stopped before the indexes is current whatever they say), else its
 * row's; with neither (a page walk's layer file that no row names) a dated row of the screen is taken to be the later.
 * Never throws.
 */
export function olderThanIndexed(file: string): string | null {
  try {
    const root = pagesRootOfScreen(file);
    if (root === null) return null;
    const read = readJson(file, isScreenDoc);
    if (!("doc" in read)) return null;
    const doc: unknown = read.doc;
    if (!isRecord(doc)) return null;
    const rel = path.relative(root, path.resolve(file)).split(path.sep).join("/");
    const ix = readExportIndex(root);
    const all = [...ix.rows, ...ix.leftOut];
    const own = all.find((r) => r.file === rel);
    const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
    const first: unknown = Array.isArray(doc.nodes) ? doc.nodes[0] : undefined;
    // the node: the row's, else the document's (a screen's `nodeId` or first root, a layer file's `id`)
    const id = own?.id ?? text(doc.nodeId) ?? (isRecord(first) ? text(first.id) : undefined) ?? text(doc.id);
    if (id === undefined) return null;
    const at = Date.parse(text(doc.exportedAt) ?? (own ? ix.exportedAtOf(own) : undefined) ?? "");
    const source = { sourceFile: text(doc.sourceFile) ?? own?.sourceFile, sourceFileKey: text(doc.sourceFileKey) ?? own?.sourceFileKey };
    // of another Figma file only when both say which and they differ (node ids repeat across files)
    const otherFile = (r: IndexRow): boolean => !!source.sourceFile && !!r.sourceFile && (source.sourceFileKey && r.sourceFileKey ? source.sourceFileKey !== r.sourceFileKey : source.sourceFile !== r.sourceFile);
    const newer = all
      .filter((r) => r.id === id && typeof r.file === "string" && r.file !== "" && r.file !== rel && !otherFile(r))
      .map((r) => ({ r, t: Date.parse(ix.exportedAtOf(r) ?? "") }))
      .filter((x) => !Number.isNaN(x.t) && !(at >= x.t))
      .sort((a, b) => b.t - a.t)[0];
    if (!newer) return null;
    const f = inside(root, newer.r.file);
    const there = f === null ? { error: "its path leads outside the export" } : readJson(f, isScreenDoc);
    if ("doc" in there) return null;
    return `a newer export of this screen is indexed, ${newer.r.file} (pulled ${ix.exportedAtOf(newer.r)}), but that file ${"missing" in there && there.missing ? "is missing" : `cannot be read (${there.error})`}; ` +
      `${rel} is an older design: pull the screen again (\`dtwin pull --node ${id.includes(";") ? `"${id}"` : id}\`) before using it`;
  } catch { return null; }
}

// ---------------------------------------------------------------- the design system
/** A part design-system.json's `files` map points at. */
export type DesignSystemPart = keyof DesignSystemManifest["files"];
/** design-system.json as a reader sees it: the stamp and the `files` pointer map (each pointer checked when followed).
 *  A pre-split export inlined `components` here instead. */
export interface DesignSystemManifestView extends DesignSystemStamp { files?: Record<string, unknown>; components?: unknown }
const isStampLike = (x: unknown): x is DesignSystemStamp => isRecord(x) && optStr(x.exportedAt) && optStr(x.file) && optStr(x.colorProfile);
const isDesignSystemManifest: DocGuard<DesignSystemManifestView> = /* @__PURE__ */ Object.assign(
  (x: unknown): x is DesignSystemManifestView => isStampLike(x) && isRecord(x) && (x.files === undefined || isRecord(x.files)),
  { expected: "a design-system manifest: an object whose `exportedAt`, `file` and `colorProfile`, when present, are strings and whose `files`, when present, is an object of pointers" });
const isStampedPart: DocGuard<DesignSystemStamp> = /* @__PURE__ */ Object.assign(isStampLike,
  { expected: "a design-system part: an object whose `exportedAt`, `file` and `colorProfile`, when present, are strings" });

/** design-system.json of the export at `root`. */
export const designSystemManifestFile = (root: string): string => path.join(root, DESIGN_SYSTEM_FILES.MANIFEST);
/** design-system.json, read and checked (the reason, when unusable, follows the file name). */
export const readDesignSystemManifest = (root: string): ReadResult<DesignSystemManifestView> => readJson(designSystemManifestFile(root), isDesignSystemManifest);

const stampOf = (doc: DesignSystemStamp): DesignSystemStamp => {
  const s: DesignSystemStamp = {};
  if (doc.exportedAt !== undefined) s.exportedAt = doc.exportedAt;
  if (doc.file !== undefined) s.file = doc.file;
  if (doc.colorProfile !== undefined) s.colorProfile = doc.colorProfile;
  return s;
};

/** The design system's stamp and the file it was read from — design-system.json's, else that of
 *  design-system/tokens.json (every split part carries it); of the two, the first that carries `exportedAt`, else the
 *  first usable. null when neither is there and usable; `problems` names each that is there but unusable. */
export function readDesignSystemStamp(root: string): { stamp: DesignSystemStamp | null; from: string | null; problems: ExportProblem[] } {
  const problems: ExportProblem[] = [];
  const manifestFile = designSystemManifestFile(root);
  const manifest = readDesignSystemManifest(root);
  if ("doc" in manifest && manifest.doc.exportedAt) return { stamp: stampOf(manifest.doc), from: manifestFile, problems };
  const mp = problemOf(root, manifestFile, manifest);
  if (mp) problems.push(mp);
  const tokensFile = path.join(root, DESIGN_SYSTEM_DIR, DESIGN_SYSTEM_FILES.TOKENS);
  const tokens = readJson(tokensFile, isStampedPart);
  const tp = problemOf(root, tokensFile, tokens);
  if (tp) problems.push(tp);
  if ("doc" in tokens && tokens.doc.exportedAt) return { stamp: stampOf(tokens.doc), from: tokensFile, problems };
  if ("doc" in manifest) return { stamp: stampOf(manifest.doc), from: manifestFile, problems };
  return "doc" in tokens ? { stamp: stampOf(tokens.doc), from: tokensFile, problems } : { stamp: null, from: null, problems };
}

// A pointer of a manifest already read: the file, inside the export only, or why there is none.
function partOf(root: string, manifest: ReadResult<DesignSystemManifestView>, part: DesignSystemPart): { file: string } | { error: string } {
  const file = designSystemManifestFile(root);
  if ("error" in manifest) {
    return { error: manifest.missing
      ? `no design export found at ${file} — run an export first (a --design-system or full pull)`
      : `${file} ${manifest.error} — re-export with a current dtwin` };
  }
  const rel = manifest.doc.files?.[part];
  if (typeof rel !== "string" || !rel) return { error: `${file} has no files.${part} pointer — re-export with a current dtwin` };
  const target = inside(root, rel);
  return target === null ? { error: `${file} files.${part} ('${rel}') leads outside the export — re-export with a current dtwin` } : { file: target };
}

/** The file design-system.json's `files.<part>` pointer names (absolute), inside the export only — else why there is
 *  none, as one sentence naming the manifest. A reader that cannot go on without the part says it; one that can, may. */
export function designSystemPart(root: string, part: DesignSystemPart): { file: string } | { error: string } {
  return partOf(root, readDesignSystemManifest(root), part);
}

// ---------------------------------------------------------------- the component catalog
/** The export's component catalog: its rows and the file they were read from — `pointer`: the file design-system.json's
 *  `files.componentsLocal` names (the split layout); `inline`: design-system.json itself, whose own `components` array an
 *  export from before the split carries — or why there is none (`missing`: no design-system.json at all, i.e. nothing
 *  exported yet, which a reader that can go on without the catalog may pass over). Rows are as on disk: each reader
 *  checks the fields it reads. */
export type ComponentCatalog =
  | { readonly file: string; readonly source: "pointer" | "inline"; readonly components: readonly unknown[] }
  | { readonly error: string; readonly missing: boolean };
const isCatalogDoc: DocGuard<{ components: unknown[] }> = /* @__PURE__ */ Object.assign(
  (x: unknown): x is { components: unknown[] } => isRecord(x) && Array.isArray(x.components),
  { expected: "a component catalog: an object with a `components` array" });

/** The component catalog of the export at `root`: the `files.componentsLocal` pointer when the manifest has one, else
 *  the manifest's inline `components` (a pre-split export). Never throws. */
export function readComponentCatalog(root: string): ComponentCatalog {
  const manifest = readDesignSystemManifest(root);
  if ("doc" in manifest && manifest.doc.files?.componentsLocal === undefined && Array.isArray(manifest.doc.components)) {
    return { file: designSystemManifestFile(root), source: "inline", components: manifest.doc.components };
  }
  const part = partOf(root, manifest, "componentsLocal");
  if ("error" in part) return { error: part.error, missing: "error" in manifest && manifest.missing === true };
  const catalog = readJson(part.file, isCatalogDoc);
  return "doc" in catalog
    ? { file: part.file, source: "pointer", components: catalog.doc.components }
    : { error: `${part.file} ${catalog.error}`, missing: false };
}

// ---------------------------------------------------------------- freshness, per source
/** The screens one Figma file contributed: rows sharing a `sourceFile` (null: rows pulled before rows were stamped). */
export interface ScreenSource {
  readonly sourceFile: string | null;
  readonly count: number;
  /** the newest parseable stamp among them (exportedAtOf); undefined when none has one */
  readonly newestAt: string | undefined;
  /** the row that stamp is on; null when none has one */
  readonly newestRow: IndexRow | null;
}
/** How fresh the export at `root` is, per source, read once: the design system's stamp, the page walk's, every screen
 *  grouped by the Figma file it came from, and the newest screen. */
export interface ExportFreshness {
  readonly root: string;
  /** readDesignSystemStamp's answer, when there is one: the stamp and the file (absolute) it was read from */
  readonly designSystem: { readonly stamp: DesignSystemStamp; readonly from: string } | null;
  /** pages/index.json's own stamp and the Figma file it names, when it was read */
  readonly index: { readonly from: string; readonly exportedAt: string | undefined; readonly sourceFile: string | undefined } | null;
  /** every indexed screen (readExportIndex), grouped by source in first-seen order */
  readonly screens: readonly ScreenSource[];
  /** the row with the newest parseable stamp (a tie goes to the later row: merges append the newest pull) */
  readonly newestScreen: { readonly row: IndexRow; readonly exportedAt: string; readonly t: number } | null;
  /** every manifest, part or index that is there but unusable — the design system's first, as a reader reports them */
  readonly problems: readonly ExportProblem[];
}

/** The export at `root`'s freshness, per source. Never throws. */
export function readExportFreshness(root: string): ExportFreshness {
  const ix = readExportIndex(root);
  const ds = readDesignSystemStamp(root);
  const groups = new Map<string | null, { count: number; newestAt: string | undefined; newestRow: IndexRow | null; t: number }>();
  let newestScreen: ExportFreshness["newestScreen"] = null;
  for (const row of ix.rows) {
    const at = ix.exportedAtOf(row);
    const t = at ? Date.parse(at) : NaN;
    const key = typeof row.sourceFile === "string" && row.sourceFile ? row.sourceFile : null;
    let g = groups.get(key);
    if (!g) { g = { count: 0, newestAt: undefined, newestRow: null, t: -Infinity }; groups.set(key, g); }
    g.count++;
    if (at && !Number.isNaN(t) && t > g.t) { g.newestAt = at; g.newestRow = row; g.t = t; }
    if (row.id && at && !Number.isNaN(t) && (!newestScreen || t >= newestScreen.t)) newestScreen = { row, exportedAt: at, t };
  }
  return {
    root,
    designSystem: ds.stamp && ds.from ? { stamp: ds.stamp, from: ds.from } : null,
    index: ix.indexed ? { from: rootIndexFile(root), exportedAt: ix.rootExportedAt, sourceFile: ix.rootSourceFile } : null,
    screens: [...groups].map(([sourceFile, g]) => ({ sourceFile, count: g.count, newestAt: g.newestAt, newestRow: g.newestRow })),
    newestScreen,
    problems: [...ds.problems, ...ix.problems],
  };
}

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
import type { KnownPageDir, PageLayout } from "./pages-layout.ts";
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

/** The page indexes of an export before a pull writes to it. */
export interface PriorIndexes {
  /** pages/index.json; put together from the page indexes when it is unusable, null when there is none */
  root: Record<string, unknown> | null;
  /** every directory under pages/, with the page it holds */
  dirs: KnownPageDir[];
  /** a directory's index; put together from the root's rows when it is unusable, null when there is none */
  pageIndex(dir: string): Record<string, unknown> | null;
  /** the unusable indexes ("/"-separated, relative to the export), and why */
  broken: ReadonlyMap<string, string>;
}

export function readPriorIndexes(exportDir: string): PriorIndexes {
  const broken = new Map<string, string>();
  const read = (rel: string): Record<string, unknown> | null => {
    const r = readToMerge(path.join(exportDir, rel), isRecord);
    if (r.broken) broken.set(rel, r.broken);
    return isRecord(r.doc) ? r.doc : null;
  };
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(exportDir, "pages"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { /* no pages/ yet */ }
  let root = read("pages/index.json");
  const pages = new Map(names.map((d) => [d, read(`pages/${d}/index.json`)]));
  if (broken.has("pages/index.json")) {
    root = {
      pageDirs: [...pages].flatMap(([dir, doc]) => (doc ? [{ page: doc.page, pageId: doc.pageId, dir, index: `pages/${dir}/index.json`, layers: rowsOf(doc).length }] : [])),
      layers: [...pages.values()].flatMap(rowsOf),
    };
  }
  const entries: unknown[] = root && Array.isArray(root.pageDirs) ? root.pageDirs : [];
  for (const [dir, doc] of pages) {
    if (doc) continue;
    const entry = entries.find((e) => isRecord(e) && e.dir === dir);
    if (!isRecord(entry) || !broken.has(`pages/${dir}/index.json`)) continue;
    pages.set(dir, { page: entry.page, pageId: entry.pageId, layers: rowsOf(root).filter((r) => isRecord(r) && inDir(r.file, dir)) });
  }
  // A directory nothing describes (no index, or an unusable one the root does not list) is left out: the next page of
  // that name takes it, as it would an empty one. Its unusable index is still set aside, never lost.
  const dirs = [...pages].flatMap(([dir, doc]): KnownPageDir[] => {
    if (!doc) return [];
    const fileKeys = [...new Set(rowsOf(doc).map((r) => (isRecord(r) ? str(r.sourceFileKey) : null)).filter((k): k is string => k !== null))];
    return [{ dir, page: str(doc.page), pageId: str(doc.pageId), fileKeys }];
  });
  return { root, dirs, pageIndex: (dir) => pages.get(dir) ?? null, broken };
}
const inDir = (file: unknown, dir: string): boolean => typeof file === "string" && file.startsWith(`pages/${dir}/`);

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

/** What a page walk writes to the indexes once it is merged with the earlier ones. */
export interface MergedWalk {
  indexFiles: Array<{ path: string; data: unknown }>;
  root: Record<string, unknown>;
  stale: StaleScreen[];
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
 * every other row it finds, as long as the row's file is on disk:
 *   - a row of a screen the walk exported gives way to the walk's (sameScreenRow), which keeps the earlier row's
 *     `variables` / `assets` pointers when it names the same file: those siblings are still there;
 *   - an earlier WALK's row (it has `bytes`) of a layer that is nowhere on its page any more is dropped, its file kept;
 *   - a row a single-screen pull wrote is kept, whether or not the walk reached that layer.
 * The walk's own fields (`exportedAt`, `scope`, `flows`, `manifest`, …) are the root's, so an earlier walk's row
 * without a stamp of its own is given the earlier root's before it moves under the new one.
 */
export function mergeWalk(built: PageLayout, doc: LayersDoc, prior: PriorIndexes, exists: (rel: string) => boolean): MergedWalk {
  const stale = new Map<string, StaleScreen>();
  const replacedFromOther = new Set<string>();
  const walked = built.meta.layers ?? [];
  const byFile = new Map(walked.map((r) => [r.file, r]));
  const byId = new Map<string, IndexRow[]>();
  for (const r of walked) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  const ids = idsIn((doc.layers ?? []).map((l) => l.tree));
  const source = { ...ifDefined("sourceFile", doc.sourceFile), ...ifDefined("sourceFileKey", doc.sourceFile ? doc.sourceFileKey : undefined) };
  const walkedPages = built.meta.pageDirs;
  const pageOf = (row: Record<string, unknown>) => walkedPages.find((p) => (p.pageId && row.pageId ? p.pageId === row.pageId : p.page === row.page));
  // A page the walk covered and found no layers on has no directory of its own to merge: it is known by name only.
  const named = new Set([...(doc.pages ?? []), ...(doc.page ? [doc.page] : [])]);
  const cut = !!(doc.manifest && (doc.manifest.truncated || doc.manifest.unreadable)); // part of a tree is missing: absence says nothing
  const keeps = (row: unknown): boolean => {
    if (!isRecord(row)) return true;
    const file = str(row.file), id = str(row.id);
    if (file === null) return true;
    const page = pageOf(row);
    const mine = sameFigmaFile(row, { ...source, page: page ? page.page : str(row.page), pageId: page ? page.pageId ?? null : str(row.pageId) });
    const over = byFile.get(file);
    if (over) {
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
    if (!there) return false;
    if (!mine || ids.has(id) || cut) return true;
    if (page) {
      const gone = typeof row.bytes === "number";
      stale.set(file, { ...entry, why: gone ? "gone" : "unseen" });
      return !gone;
    }
    if (doc.scope === "all-pages" || (typeof row.page === "string" && named.has(row.page))) stale.set(file, { ...entry, why: "unseen" });
    return true;
  };

  const priorRoot = prior.root ?? {};
  const rootStamp = str(priorRoot.exportedAt);
  const priorRootRows = rowsOf(priorRoot).map((r) => (isRecord(r) && !str(r.exportedAt) && rootStamp ? { ...r, exportedAt: rootStamp } : r));
  const stamped = new Map(priorRootRows.flatMap((r): Array<[string, unknown]> => (isRecord(r) && str(r.file) ? [[String(r.file), r]] : [])));
  // The walk's row, with the pointers to the siblings an earlier single-screen pull of the same file left.
  const withSiblings = (row: IndexRow, earlier: unknown): IndexRow => {
    if (!isRecord(earlier)) return row;
    const pointer = (key: "variables" | "assets"): string | undefined => { const f = str(earlier[key]); return f !== null && !row[key] && exists(f) ? f : undefined; };
    return { ...row, ...ifDefined("variables", pointer("variables")), ...ifDefined("assets", pointer("assets")) };
  };

  const siblings = new Map<string, unknown>(stamped);
  const indexFiles = built.indexFiles.map((f) => {
    const dir = f.path.split("/")[1] ?? "";
    const before = rowsOf(prior.pageIndex(dir));
    for (const r of before) if (isRecord(r) && str(r.file) && !siblings.has(String(r.file))) siblings.set(String(r.file), r);
    const kept = before.filter(keeps).map((r) => (isRecord(r) && !str(r.exportedAt) && stamped.has(String(r.file)) ? stamped.get(String(r.file)) : r));
    return { path: f.path, data: { ...f.data, layers: [...f.data.layers.map((r) => withSiblings(r, siblings.get(r.file))), ...kept] } };
  });
  const counts = new Map(indexFiles.map((f) => [f.path, f.data.layers.length]));
  const taken = new Set(walkedPages.map((p) => p.dir.toLowerCase()));
  const rootRows = [...walked.map((r) => withSiblings(r, siblings.get(r.file))), ...priorRootRows.filter(keeps)];
  // An earlier page's entry goes only with its last row (a page renamed in Figma, its screens now under the new name).
  const holds = (rows: readonly unknown[], dir: string): boolean => rows.some((r) => isRecord(r) && inDir(r.file, dir));
  const priorDirs: unknown[] = Array.isArray(priorRoot.pageDirs) ? priorRoot.pageDirs : [];
  const otherDirs = priorDirs.filter((p) => isRecord(p) && typeof p.dir === "string" && !taken.has(p.dir.toLowerCase()) && exists(`pages/${p.dir}`)
      && (holds(rootRows, p.dir) || !holds(priorRootRows, p.dir)));
  const root = {
    ...built.meta,
    pageDirs: [...walkedPages.map((p) => ({ ...p, layers: counts.get(p.index) ?? p.layers })), ...otherDirs],
    layers: rootRows,
  };
  return { indexFiles, root, stale: [...stale.values()], replacedFromOther: [...replacedFromOther] };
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

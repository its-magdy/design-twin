// What one pull leaves of the pulls before it (bridge/src/write-out.ts, export-indexes.ts, pages-layout.ts pickPageDir,
// variables-merge.ts keepLibraryVariables): the page and root indexes, variables.json, the design system's library
// variables — and what the pull says when it does replace something. Invented screens, temp dirs only; binds no port.
//   bun test/pull-index.test.ts
//   bun test/pull-index.test.ts child <dir> <who> <count>    (its own second writer: <count> screens, one page each time)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { manifest, node, screenReply, variable } from "./fixtures.ts";
import type { NodeInput, VariableInput } from "./fixtures.ts";
import * as OUT from "../bridge/src/write-out.ts";
import { acquireFileLock } from "../bridge/src/file-lock.ts";
import { olderThanIndexed, readExportFreshness, readExportIndex } from "../bridge/src/export-reader.ts";
import { readScreenInputs } from "../design-to-code/screen-inputs.ts";
import { flowMap } from "../design-to-code/flow-map.ts";
import { resolveScreen, unreadExport } from "../design-to-code/resolve-screen-core.ts";
import { locateExport, missingExport } from "../design-to-code/verify-locate.ts";
import { staleText } from "../design-to-code/report-freshness.ts";
import { buildPageLayout } from "../bridge/src/pages-layout.ts";
import type { LayersDoc, Manifest, Variable } from "../bridge/src/doc-types.ts";

interface Row { id?: string; name?: string; file?: string; exportedAt?: string; variables?: string; assets?: string; sourceFile?: string }
interface Dir { dir: string; page?: string; pageId?: string; layers?: number }
const read = (...p: string[]): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(...p), "utf8")) as Record<string, unknown>;
const rows = (dir: string, rel = "pages/index.json"): Row[] => read(dir, rel).layers as Row[];
const dirs = (dir: string): Dir[] => read(dir, "pages/index.json").pageDirs as Dir[];
const ids = (list: readonly Row[]): string => list.map((r) => r.id).sort().join(",");
const made: string[] = [];
const tmp = (tag: string): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-pullix-" + tag + "-")); made.push(d); return d; };

interface Frame { id: string; name: string; page?: string; pageId?: string; children?: NodeInput[] }
interface WalkOpts { at?: string; file?: string; key?: string; vars?: VariableInput[]; doc?: Partial<LayersDoc>; keepPrev?: boolean; manifest?: Partial<Manifest> }
const HOME = { page: "Home", pageId: "1:1" }, PREFS = { page: "Settings", pageId: "2:1" };
const designSystem = (o: WalkOpts) => {
  const vars: Variable[] = (o.vars ?? []).map(variable);
  return { file: o.file ?? "Product", exportedAt: o.at ?? "2026-12-01T00:00:00.000Z", variables: vars,
    collections: [...new Set(vars.map((v) => v.collection))].map((c) => ({ name: c ?? "", modes: ["Mode 1"], theming: false })),
    styles: { paint: [], text: [], effect: [], grid: [] }, components: [], hygiene: [] };
};
function walk(dir: string, frames: Frame[], o: WalkOpts = {}, log: string[] = []): { warnings: string[]; prevKept: string[] } {
  const at = (f: Frame) => ({ page: f.page ?? HOME.page, pageId: f.pageId ?? HOME.pageId });
  const res = OUT.writeExport(dir, {
    designSystem: designSystem(o), assets: [], sourceFile: o.file ?? "Product", ...(o.key ? { sourceFileKey: o.key } : {}),
    layersDoc: { exportedAt: o.at ?? "2026-12-01T00:00:00.000Z", scope: "page", manifest: manifest(o.manifest), ...o.doc,
      index: frames.map((f) => ({ id: f.id, name: f.name, type: "FRAME" as const, ...at(f), nodes: 1, bytes: 10 })),
      layers: frames.map((f) => ({ id: f.id, name: f.name, ...at(f), tree: node({ id: f.id, type: "FRAME", name: f.name, ...(f.children ? { children: f.children } : {}) }) })) },
  }, (m) => log.push(m), o.keepPrev ? { keepPrev: true } : undefined);
  const prevKept: unknown = "prevKept" in res.wrote ? res.wrote.prevKept : undefined;
  return { warnings: ("warnings" in res.wrote && res.wrote.warnings) || [], prevKept: (Array.isArray(prevKept) ? prevKept : []).map((f) => path.relative(dir, String(f)).split(path.sep).join("/")) };
}
function pull(dir: string, f: Frame, o: WalkOpts = {}, log: string[] = []): { warnings: string[] } {
  const res = OUT.writeScreen(dir, screenReply({
    screenName: f.name, nodeId: f.id, page: f.page ?? HOME.page, pageId: f.pageId ?? HOME.pageId, sourceFile: o.file ?? "Product", ...(o.key ? { sourceFileKey: o.key } : {}),
    screen: { screen: f.name, exportedAt: o.at ?? "2026-12-01T00:00:00.000Z", nodes: [{ id: f.id, type: "FRAME", name: f.name }], manifest: manifest(o.manifest) },
    ...(o.vars ? { variables: { collections: [], variables: o.vars.map(variable), hygiene: [] } } : {}),
  }), (m) => log.push(m));
  return { warnings: ("warnings" in res.wrote && res.wrote.warnings) || [] };
}
/** One group of checks: a throw inside it is one failed check, so the later groups still run. */
async function group(title: string, body: () => void | Promise<void>): Promise<void> {
  console.log("\n" + title);
  try { await body(); } catch (e) { check(`${title} ran to its end (${e instanceof Error ? e.message : String(e)})`, false); }
}
const v = (name: string, key: string, extra: Partial<VariableInput> = {}): VariableInput => ({ name, key, type: "COLOR", collection: "Kit", values: { "Mode 1": "#112233" }, ...extra });

if (process.argv[2] === "child") {
  const [dir = "", who = "", count = "0"] = process.argv.slice(3);
  // both wait for the go file, so their writes overlap
  for (const t0 = Date.now(); !fs.existsSync(dir + ".go") && Date.now() - t0 < 20_000;) await new Promise((r) => setTimeout(r, 2));
  for (let i = 0; i < Number(count); i++) pull(dir, { id: `${who}:${i}`, name: `S${who}x${i}` }, { vars: [v(`c/${who}/${i}`, `k-${who}-${i}`)] });
  process.exit(0);
}

await group("a page walk after single-screen pulls keeps their rows:", () => {
  const dir = tmp("node-then-page");
  // 10:5 sits inside the walked frame 10:1; 10:9 is nowhere in the walk (a walk exports an icon as one picture)
  pull(dir, { id: "10:5", name: "Panel" }, { at: "2026-11-01T00:00:00.000Z", vars: [v("a", "ka")] });
  pull(dir, { id: "10:9", name: "Glyph" }, { at: "2026-11-01T00:00:00.000Z" });
  pull(dir, { id: "10:1", name: "Dashboard" }, { at: "2026-11-01T00:00:00.000Z", vars: [v("a", "ka")] });
  pull(dir, { id: "20:1", name: "Profile", ...PREFS }, { at: "2026-11-01T00:00:00.000Z" });
  const res = walk(dir, [{ id: "10:1", name: "Dashboard", children: [{ id: "10:5", type: "FRAME", name: "Panel" }] }]);
  check(`the page's index keeps them (got ${ids(rows(dir, "pages/Home/index.json"))})`, ids(rows(dir, "pages/Home/index.json")) === "10:1,10:5,10:9");
  check(`the root index keeps them, and the other page's (got ${ids(rows(dir))})`, ids(rows(dir)) === "10:1,10:5,10:9,20:1");
  check("…and both pages' directories, with the merged counts", dirs(dir).map((d) => `${d.dir}:${d.layers}`).sort().join() === "Home:3,Settings:1");
  const dash = rows(dir).find((r) => r.id === "10:1");
  check("a screen both pulled: one row, the walk's, still naming its variables file", dash?.exportedAt === "2026-12-01T00:00:00.000Z" && dash.variables === "pages/Home/Dashboard__10_1.vars.json");
  check("a kept row keeps its own date", rows(dir).find((r) => r.id === "10:5")?.exportedAt === "2026-11-01T00:00:00.000Z");
  check("only the screen the walk did not find is reported, and its row stays", res.warnings.filter((w) => w.startsWith("STALE")).length === 1 && !!res.warnings.find((w) => w.startsWith("STALE"))?.includes("(10:9)"));
  fs.rmSync(path.join(dir, "pages/Home/Panel__10_5.json"));
  walk(dir, [{ id: "10:1", name: "Dashboard" }]);
  check("a row whose file was deleted from disk goes", ids(rows(dir)) === "10:1,10:9,20:1");
});

await group("one walk after another:", () => {
  const dir = tmp("walks");
  walk(dir, [{ id: "10:1", name: "Dashboard" }, { id: "10:2", name: "Reports" }, { id: "10:3", name: "Old name" }], { at: "2026-11-01T00:00:00.000Z" });
  // an export written before a walk stamped its rows: the root's date is theirs
  const root = path.join(dir, "pages/index.json");
  fs.writeFileSync(root, JSON.stringify({ ...read(root), layers: rows(dir).map(({ exportedAt: _, ...r }) => r) }));
  walk(dir, [{ id: "20:1", name: "Profile", ...PREFS }]);
  check("another page's walk keeps the first page in the root index", ids(rows(dir)) === "10:1,10:2,10:3,20:1" && dirs(dir).length === 2);
  check("…each screen under the date it was pulled", readExportIndex(dir).rows.every((r) => readExportIndex(dir).exportedAtOf(r) === (r.id === "20:1" ? "2026-12-01T00:00:00.000Z" : "2026-11-01T00:00:00.000Z")));
  const log: string[] = [];
  const res = walk(dir, [{ id: "10:1", name: "Dashboard" }, { id: "10:3", name: "New name" }], {}, log);
  check("a screen deleted in Figma leaves both indexes", ids(rows(dir)) === "10:1,10:3,20:1" && ids(rows(dir, "pages/Home/index.json")) === "10:1,10:3");
  const gone = res.warnings.find((w) => w.includes("not on their page")) ?? "", renamed = res.warnings.find((w) => w.includes("renamed")) ?? "";
  check("…is reported with its file, which stays", gone.includes("pages/Home/Reports__10_2.json") && fs.existsSync(path.join(dir, "pages/Home/Reports__10_2.json")));
  check("a renamed screen's old file is reported", renamed.includes("pages/Home/Old_name__10_3.json"));
  check("both lines are printed too", log.some((l) => l === "warn  " + gone) && log.some((l) => l === "warn  " + renamed));
  walk(dir, [{ id: "10:1", name: "Dashboard" }], { manifest: { truncated: 4 } });
  check("a walk that was cut short takes nothing out", ids(rows(dir)) === "10:1,10:3,20:1");
  const noVar = walk(dir, [{ id: "10:1", name: "Dashboard" }], { manifest: { warnings: ["variable metadata unavailable for 'VariableID:1' — token names unavailable"] } });
  check("…but one that only failed to look up a variable does", ids(rows(dir)) === "10:1,20:1" && noVar.warnings.some((w) => w.startsWith("STALE")));
});

// ---- the lists beside the rows (#325): each page's canvas background, and its Dev Mode redlines
interface Entry { page?: string; pageId?: string; exportedAt?: string; sourceFile?: string; text?: string; background?: Array<{ color?: string }> }
const entries = (dir: string, list: "pageSettings" | "measurements", rel = "pages/index.json"): Entry[] => (read(dir, rel)[list] ?? []) as Entry[];
const canvas = (p: { page: string; pageId: string }, color: string) => ({ ...p, background: [{ type: "solid" as const, color }] });
const redline = (p: { page: string; pageId: string }, text: string) => ({ ...p, text });
const colours = (dir: string, rel?: string): string => entries(dir, "pageSettings", rel).map((e) => `${e.pageId}=${e.background?.[0]?.color}`).sort().join();
const texts = (dir: string, rel?: string): string => entries(dir, "measurements", rel).map((e) => `${e.pageId}=${e.text}`).sort().join();
const NOV = "2026-11-01T00:00:00.000Z", DEC = "2026-12-01T00:00:00.000Z";
const HOME_IX = "pages/Home/index.json";
/** The walk read these pages, redlines included. */
const readAll = (...pages: Array<{ page: string; pageId: string }>) => ({ pagesRead: pages.map((p) => ({ ...p, measurements: true as const })) });
const dash: Frame = { id: "10:1", name: "Dashboard" }, prof: Frame = { id: "20:1", name: "Profile", ...PREFS };
/** Page Home with a dark canvas and one redline, pulled in November. */
const homeWalk = (dir: string, o: WalkOpts = {}): void => {
  walk(dir, [dash], { at: NOV, ...o, doc: { page: "Home", pageSettings: [canvas(HOME, "#111111")], measurements: [redline(HOME, "16")], ...o.doc } });
};

await group("canvas backgrounds and measurements of pages pulled earlier:", () => {
  const dir = tmp("lists");
  homeWalk(dir);
  walk(dir, [prof], { doc: { page: "Settings", pageSettings: [canvas(PREFS, "#222222")], measurements: [redline(PREFS, "24")] } });
  check(`another page's walk keeps the first page's background in the root (got ${colours(dir)})`, colours(dir) === "1:1=#111111,2:1=#222222");
  check(`…and its measurements (got ${texts(dir)})`, texts(dir) === "1:1=16,2:1=24");
  check("…each page's own index has its own", colours(dir, HOME_IX) === "1:1=#111111" && texts(dir, HOME_IX) === "1:1=16" && colours(dir, "pages/Settings/index.json") === "2:1=#222222");
  check("a kept entry says when it was read and from which file", (["pageSettings", "measurements"] as const).every((l) => entries(dir, l).every((e) => e.exportedAt === (e.pageId === "1:1" ? NOV : DEC) && e.sourceFile === "Product")));
  pull(dir, { id: "20:2", name: "Extra", ...PREFS });
  pull(dir, { id: "10:2", name: "More" });
  check("single-screen pulls keep them too", colours(dir) === "1:1=#111111,2:1=#222222" && texts(dir) === "1:1=16,2:1=24" && texts(dir, HOME_IX) === "1:1=16");
  walk(dir, [prof], { doc: { page: "Settings" } });
  check(`a background put back to the default goes, the other page's stays (got ${colours(dir)})`, colours(dir) === "1:1=#111111" && JSON.stringify(read(dir, "pages/Settings/index.json").pageSettings) === "[]");
  check("measurements this walk did not ask for go from its page, and its index has no list", texts(dir) === "1:1=16" && !("measurements" in read(dir, "pages/Settings/index.json")));
  walk(dir, [dash], { doc: { page: "Home", ...readAll(HOME), pageSettings: [canvas(HOME, "#333333")] } });
  check("a changed background replaces the earlier one", colours(dir) === "1:1=#333333" && colours(dir, HOME_IX) === "1:1=#333333");
  check("removed measurements go: the page's list is empty, not absent", texts(dir) === "" && JSON.stringify(read(dir, HOME_IX).measurements) === "[]");
  walk(dir, [dash, { ...prof, page: "Home" }], { doc: { pages: ["Home", "Home"], pagesRead: [HOME, { page: "Home", pageId: "2:1", measurements: true }] } });
  check("measurements that could not be read are not written as none, those of a page of the same name are", !("measurements" in read(dir, HOME_IX)) && JSON.stringify(read(dir, "pages/Home_2/index.json").measurements) === "[]");
});

await group("…a page renamed, emptied, deleted or not readable:", () => {
  const renamed = tmp("lists-renamed");
  homeWalk(renamed);
  const START = { page: "Start", pageId: HOME.pageId };
  walk(renamed, [{ ...dash, ...START }], { doc: { page: "Start", pageSettings: [canvas(START, "#444444")] } });
  walk(renamed, [prof], { doc: { page: "Settings" } });
  check(`a page renamed in Figma has one background, the new one (got ${colours(renamed)})`, colours(renamed) === "1:1=#444444" && texts(renamed) === "" && entries(renamed, "pageSettings")[0]?.page === "Start");

  const EMPTY = { page: "Blank", pageId: "7:1" };
  const blank = tmp("lists-empty");
  homeWalk(blank);
  walk(blank, [], { doc: { page: "Blank", pageSettings: [canvas(EMPTY, "#555555")] } });
  walk(blank, [prof], { doc: { page: "Settings" } });
  check(`a page with no layers keeps its background (got ${colours(blank)})`, colours(blank) === "1:1=#111111,7:1=#555555");
  walk(blank, [], { doc: { page: "Blank", pagesRead: [EMPTY] } });
  check("…until it is walked again without one", colours(blank) === "1:1=#111111");
  walk(blank, [], { doc: { page: "Home" }, manifest: { warnings: ["page 'Home' failed to load: timeout"] } });
  check("a page that failed to load keeps what it had", colours(blank) === "1:1=#111111" && texts(blank) === "1:1=16");
  walk(blank, [], { doc: { page: "Home", pagesRead: [{ page: "Home", pageId: "9:9" }] } });
  check("an empty page of the same name is not taken for it", colours(blank) === "1:1=#111111" && texts(blank) === "1:1=16");
  walk(blank, [], { doc: { pages: ["Start", "Settings"], pagesRead: [{ ...HOME, page: "Start" }] }, manifest: { warnings: ["page 'Settings' failed to load: timeout"] } });
  check("a page emptied (and renamed) in Figma loses it, in its own index too, though another page failed", colours(blank) === "" && texts(blank) === "" && colours(blank, HOME_IX) === "");

  // a plugin from before pagesRead: the entries it sends say which page they are of
  const before = tmp("lists-no-pagesread");
  homeWalk(before);
  walk(before, [], { doc: { page: "Home", measurements: [redline(HOME, "20")] } });
  check(`a page with no layers has the redlines just read, not the earlier ones too (got ${texts(before)})`, texts(before) === "1:1=20" && colours(before) === "");

  const twins = tmp("lists-twins"), TWIN = { page: "Home", pageId: "8:1" };
  homeWalk(twins);
  walk(twins, [{ id: "80:1", name: "Other", ...TWIN }], { doc: { page: "Home" } });
  check("a second page of the same name is not taken for the first", colours(twins) === "1:1=#111111");

  const all = tmp("lists-all");
  homeWalk(all);
  walk(all, [prof], { doc: { scope: "all-pages", pages: ["Settings"] }, manifest: { truncated: 1 } });
  check("a whole-file walk that was cut short takes nothing out", colours(all) === "1:1=#111111");
  walk(all, [prof], { doc: { scope: "all-pages", pages: ["Settings"] } });
  check("a complete one drops a page deleted in Figma", colours(all) === "" && texts(all) === "" && colours(all, HOME_IX) === "");
});

await group("…two Figma files, older exports and damaged indexes:", () => {
  const two = tmp("lists-files");
  homeWalk(two, { file: "Product", key: "K1" });
  walk(two, [{ id: "90:1", name: "Kit" }], { file: "Brand", key: "K2", doc: { page: "Home", pageSettings: [canvas(HOME, "#666666")] } });
  check(`another file's page with the same id does not replace it (got ${colours(two)})`, colours(two) === "1:1=#111111,1:1=#666666" && entries(two, "pageSettings").map((e) => e.sourceFile).sort().join() === "Brand,Product");
  walk(two, [dash], { file: "Product", key: "K1", doc: { page: "Home" } });
  check("…and its own file's next walk does", colours(two) === "1:1=#666666");

  // dtwin 0.3.1 and earlier: the lists are in the root alone, with no date of their own
  const old = tmp("lists-old");
  homeWalk(old);
  const strip = (rel: string, change: (doc: Record<string, unknown>) => void): void => { const doc = read(old, rel); change(doc); fs.writeFileSync(path.join(old, rel), JSON.stringify(doc)); };
  strip(HOME_IX, (d) => { delete d.pageSettings; delete d.measurements; delete d.flows; delete d.walk; });
  strip("pages/index.json", (d) => { d.pageSettings = [canvas(HOME, "#111111")]; d.measurements = [redline(HOME, "16")]; });
  walk(old, [], { doc: { page: "Blank" } });
  check("an older export's entries are kept, under the date of the walk that wrote them", colours(old) === "1:1=#111111" && texts(old) === "1:1=16" && entries(old, "pageSettings")[0]?.exportedAt === NOV && entries(old, "measurements")[0]?.sourceFile === "Product");
  check("a kept background does not make that page's lost flow starts read as none", readExportIndex(old).flowsUnknownPages.map((p) => p.pageId).join() === "1:1");

  // the MCP server's spill keeps a .prev of what it replaces: a new date alone is no change
  const spill = tmp("lists-prev"), doc = { page: "Home", pageSettings: [canvas(HOME, "#111111")], measurements: [redline(HOME, "16")] };
  walk(spill, [dash], { at: NOV, doc });
  check("the same design pulled again keeps no .prev", walk(spill, [dash], { doc, keepPrev: true }).prevKept.join() === "");
  const kept = walk(spill, [dash], { doc: { ...doc, pageSettings: [canvas(HOME, "#777777")] }, keepPrev: true }).prevKept;
  check(`a changed background does (got ${kept.join()})`, kept.filter((f) => f.startsWith("pages/")).sort().join() === "pages/Home/index.json.prev,pages/index.json.prev");

  // a pull stopped after its page index, before the root
  const cut = tmp("lists-cut");
  homeWalk(cut);
  const rootWas = fs.readFileSync(path.join(cut, "pages/index.json"));
  walk(cut, [dash], { doc: { page: "Home" } });
  fs.writeFileSync(path.join(cut, "pages/index.json"), rootWas);
  pull(cut, prof);
  check("a pull that stopped before the root brings no old entry back", colours(cut) === "" && texts(cut) === "");
  const half = tmp("lists-half");
  homeWalk(half);
  const homeWas = fs.readFileSync(path.join(half, HOME_IX));
  walk(half, [{ ...dash, page: "Start" }], { doc: { page: "Start", pageSettings: [canvas({ ...HOME, page: "Start" }, "#444444")] } });
  fs.writeFileSync(path.join(half, HOME_IX), homeWas);
  pull(half, prof);
  check(`…nor after a rename (got ${colours(half)})`, colours(half) === "1:1=#444444" && texts(half) === "");

  // no file keys: both files' pages share one directory
  const keyless = tmp("lists-keyless");
  homeWalk(keyless);
  walk(keyless, [], { file: "Brand", doc: { page: "Home", pageSettings: [canvas(HOME, "#666666")], measurements: [redline(HOME, "9")] } });
  pull(keyless, { id: "90:1", name: "Kit" }, { file: "Brand" });
  walk(keyless, [prof], { doc: { page: "Settings" } });
  check(`a single-screen pull of one file does not drop its page's entries (got ${colours(keyless)})`, colours(keyless) === "1:1=#111111,1:1=#666666" && texts(keyless) === "1:1=16,1:1=9");

  fs.writeFileSync(path.join(half, "pages/Start/index.json"), "<<<<<<< HEAD");
  pull(half, { ...prof, id: "20:3" });
  check(`the root's newer entry is not dropped for the page's older directory (got ${colours(half)})`, colours(half) === "1:1=#444444");

  const torn = tmp("lists-broken");
  homeWalk(torn);
  fs.writeFileSync(path.join(torn, "pages/index.json"), "<<<<<<< HEAD");
  walk(torn, [prof], { doc: { page: "Settings" } });
  check("a damaged root index gets them back from the page indexes", colours(torn) === "1:1=#111111" && texts(torn) === "1:1=16");
  fs.writeFileSync(path.join(torn, HOME_IX), "<<<<<<< HEAD");
  walk(torn, [prof], { doc: { page: "Settings" } });
  check("a damaged page index leaves the root's", colours(torn) === "1:1=#111111" && texts(torn) === "1:1=16");
});

await group("two pages never share a directory:", () => {
  const A = { page: "日本", pageId: "3:1" }, B = { page: "中国", pageId: "3:2" };
  for (const how of ["walk", "pull"] as const) {
    const dir = tmp("dirs-" + how);
    const put = (f: Frame) => (how === "walk" ? walk(dir, [f]) : pull(dir, f));
    put({ id: "30:1", name: "One", ...A });
    put({ id: "30:2", name: "Two", ...B });
    check(`[${how}] two names that fold to underscores are two directories (got ${dirs(dir).map((d) => d.dir).join()})`, dirs(dir).length === 2 && ids(rows(dir)) === "30:1,30:2");
    const own = dirs(dir).find((d) => d.pageId === A.pageId)?.dir ?? "?";
    check(`[${how}] the first page's index is still its own`, ids(rows(dir, `pages/${own}/index.json`)) === "30:1" && read(dir, `pages/${own}/index.json`).pageId === A.pageId);
    put({ id: "30:3", name: "Three", ...A });
    check(`[${how}] a page goes back to its own directory`, dirs(dir).length === 2 && !!rows(dir).find((r) => r.id === "30:3")?.file?.startsWith(`pages/${own}/`));
  }
  const dir = tmp("case");
  walk(dir, [{ id: "40:1", name: "One", page: "Flows", pageId: "4:1" }, { id: "40:2", name: "Two", page: "flows", pageId: "4:2" }]);
  pull(dir, { id: "40:3", name: "Three", page: "FLOWS", pageId: "4:3" });
  check("names that differ only by case are directories that differ by more", new Set(dirs(dir).map((d) => d.dir.toLowerCase())).size === 3);
  const flat = buildPageLayout({ index: [], layers: ["a", "A"].map((page, i) => ({ id: `1:${i}`, name: "S", page, pageId: `0:${i}`, tree: node({ id: `1:${i}`, type: "FRAME" }) })) }, "__");
  check("…in the plugin's download too", new Set(flat.indexFiles.map((f) => f.path.toLowerCase())).size === 2);
  const keyed = tmp("keys");
  pull(keyed, { id: "10:1", name: "Same" }, { file: "Product", key: "k1" });
  pull(keyed, { id: "10:1", name: "Same" }, { file: "Product copy", key: "k2" });
  check("a page of another Figma file (another key) has its own directory, though ids and names repeat", rows(keyed).length === 2 && new Set(rows(keyed).map((r) => r.file)).size === 2);
});

await group("two pulls at once:", async () => {
  const dir = path.join(tmp("race"), "export"), N = 25;
  const kids = ["7", "8", "9"].map((who) => new Promise<number | null>((res) => { spawn(process.execPath, [import.meta.filename, "child", dir, who, String(N)], { stdio: "inherit" }).on("close", res); }));
  setTimeout(() => fs.writeFileSync(dir + ".go", ""), 500);
  const codes = await Promise.all(kids);
  check(`every writer finished (got ${codes.join()})`, codes.every((c) => c === 0));
  check(`the root index has every screen (got ${rows(dir).length} of ${3 * N})`, rows(dir).length === 3 * N);
  check(`the page index too (got ${rows(dir, "pages/Home/index.json").length})`, rows(dir, "pages/Home/index.json").length === 3 * N);
  const vars = read(dir, "variables.json").variables as unknown[];
  check(`variables.json has every variable (got ${vars.length})`, vars.length === 3 * N);
  check("no lock is left", !fs.existsSync(path.join(dir, ".write.lock")));
});

await group("a file with a conflict marker is kept and rebuilt, never restarted:", () => {
  const dir = tmp("broken");
  const conflict = '<<<<<<< HEAD\n{ "variables": [] }\n=======\n{}\n>>>>>>> theirs\n';
  pull(dir, { id: "10:1", name: "One" }, { vars: [v("a", "ka")], at: "2026-11-01T00:00:00.000Z" });
  pull(dir, { id: "20:1", name: "Two", ...PREFS }, { vars: [v("b", "kb")], at: "2026-11-02T00:00:00.000Z" });
  for (const f of ["variables.json", "pages/index.json", "pages/Home/index.json"]) fs.writeFileSync(path.join(dir, f), conflict);
  const log: string[] = [];
  const res = pull(dir, { id: "10:2", name: "Three" }, { vars: [v("c", "kc")] }, log);
  const keys = (read(dir, "variables.json").variables as Variable[]).map((x) => x.key).sort().join();
  check(`variables.json holds every earlier screen's variables (got ${keys})`, keys === "ka,kb,kc");
  check("the unusable file is beside it", fs.readFileSync(path.join(dir, "variables.json.broken"), "utf8") === conflict);
  check("the pull says so, in the log and in its result", res.warnings.some((w) => w.startsWith("variables.json is not valid JSON")) && log.some((l) => l.startsWith("warn  variables.json is not valid JSON")));
  check(`the screens no index could be read for are the only ones missing (got ${ids(rows(dir))})`, ids(rows(dir)) === "10:2,20:1" && fs.existsSync(path.join(dir, "pages/index.json.broken")) && fs.existsSync(path.join(dir, "pages/Home/index.json.broken")));
  fs.writeFileSync(path.join(dir, "pages/index.json"), conflict);
  pull(dir, { id: "10:2", name: "Three" });
  check("one broken index is rebuilt whole from the other, and an earlier .broken is not written over", ids(rows(dir)) === "10:2,20:1" && dirs(dir).length === 2 && fs.existsSync(path.join(dir, "pages/index.json.broken-2")));
  fs.writeFileSync(path.join(dir, "variables.json"), "\ufeff" + JSON.stringify(read(dir, "variables.json")));
  check("a byte order mark is not damage", pull(dir, { id: "10:2", name: "Three" }, { vars: [v("c", "kc")] }).warnings.length === 0);

  const lib = (name: string, key: string) => OUT.writeExport(dir, { designSystem: { ...designSystem({ file: name }), source: { role: "library", libraryName: name, fileKey: key } } });
  lib("Kit A", "aaaa1111"); lib("Kit B", "bbbb2222");
  fs.writeFileSync(path.join(dir, "libraries/index.json"), conflict);
  lib("Kit B", "bbbb2222");
  check("libraries/index.json is rebuilt from the libraries on disk", (read(dir, "libraries/index.json").libraries as unknown[]).length === 2 && fs.existsSync(path.join(dir, "libraries/index.json.broken")));
});

await group("brands (extended collections) read by different pulls:", () => {
  const brand = (name: string, remote: boolean) => ({ name, key: "k-" + name, modes: ["Sun"], theming: false, extended: true as const, parent: "Kit", parentModes: { Sun: "Mode 1" }, remote });
  const base = (names: string[]) => variable(v("surface", "ks", { remote: true, ...(names.length ? { extensions: names.map((n) => ({ collection: n, collectionKey: "k-" + n, values: { Sun: "#" + n.repeat(6) }, overrides: ["Sun"] })) } : {}) }));
  const screen = (dir: string, id: string, brands: Array<[string, boolean]>, file = "Product"): string[] => {
    const res = OUT.writeScreen(dir, screenReply({ screenName: "S" + id, nodeId: id, ...HOME, sourceFile: file,
      screen: { screen: "S" + id, exportedAt: `2026-12-01T00:00:0${id.at(-1)}.000Z`, nodes: [{ id, type: "FRAME", name: "S" + id }], manifest: manifest({}) },
      variables: { collections: brands.map(([n, r]) => brand(n, r)), variables: [base(brands.map(([n]) => n))], hygiene: [] } }));
    return ("warnings" in res.wrote && res.wrote.warnings) || [];
  };
  const has = (dir: string, rel = "variables.json"): string => ((read(dir, rel).variables as Variable[])[0]?.extensions ?? []).map((e) => e.collection).join();
  const dir = tmp("brands");
  screen(dir, "1:1", [["a", true], ["c", false]]);
  check(`both screens' library brands are in variables.json, with nothing to say (got ${has(dir)})`, screen(dir, "1:2", [["b", true], ["c", false]]).length === 0 && has(dir) === "a,c,b");
  check("another file's pull does not count as deleting this file's brand", screen(dir, "1:3", [], "Website").length === 0 && has(dir) === "a,c,b");
  const said = screen(dir, "1:4", [["b", true]]);
  check(`a brand deleted from the file is removed, and the pull says so (got ${has(dir)}; ${said.join()})`, has(dir) === "a,b" && said.length === 1 && /'c'/.test(said[0] ?? ""));
  fs.writeFileSync(path.join(dir, "variables.json"), "<<<<<<< ours");
  screen(dir, "1:5", [["b", true]]);
  check(`a rebuild from the screens' own files knows the same (got ${has(dir)})`, has(dir) === "a,b");
  fs.writeFileSync(path.join(dir, "variables.json"), "<<<<<<< ours");
  screen(dir, "1:1", [["b", true]]);
  check(`…also a brand only the pulled screen's own earlier file had (got ${has(dir)})`, has(dir).split(",").includes("a"));

  const conflicted = tmp("brands-conflict");
  screen(conflicted, "1:1", [["b", true], ["c", false]]);
  fs.writeFileSync(path.join(conflicted, "variables.json"), "<<<<<<< ours");
  const both = screen(conflicted, "1:1", [["b", true]]);
  check(`…and a brand deleted since that file was written goes, named (got ${has(conflicted)}; ${both.join()})`, has(conflicted) === "b" && both.some((w) => /'c'/.test(w)));

  const ds = tmp("brands-ds");
  const catalog = (brands: Array<[string, boolean]>, all = false): string[] => {
    const res = OUT.writeExport(ds, { ...(all ? { assets: [], layersDoc: { exportedAt: "2026-12-01T00:00:00.000Z", scope: "all-pages", manifest: manifest({}), index: [], layers: [] } } : {}), designSystem: { ...designSystem({}), variables: [base(brands.map(([n]) => n))], collections: brands.map(([n, r]) => brand(n, r)) } });
    return ("warnings" in res.wrote && res.wrote.warnings) || [];
  };
  catalog([["a", true], ["c", false]]);
  const gone = catalog([["b", true]]);
  check(`design-system/tokens.json follows the same rules (got ${has(ds, "design-system/tokens.json")}; ${gone.join()})`, has(ds, "design-system/tokens.json") === "a,b" && gone.length === 1 && /'c'/.test(gone[0] ?? ""));
  catalog([["b", true], ["c", false]]);
  const every = catalog([["b", true]], true);
  check(`a walk of every page names a deleted brand too, and keeps only what it read (got ${has(ds, "design-system/tokens.json")}; ${every.join()})`, has(ds, "design-system/tokens.json") === "b" && every.some((w) => /'c'/.test(w)));
});

await group("the design system of a second file, and of the same one:", () => {
  const dir = tmp("ds");
  const first = walk(dir, [{ id: "10:1", name: "One" }], { vars: [v("brand/a", "ra", { remote: true, collection: "Library" }), v("local/old", "lo")] });
  check("the first pull has nothing to say", first.warnings.length === 0);
  walk(dir, [{ id: "20:1", name: "Two", ...PREFS }], { vars: [v("brand/b", "rb", { remote: true, collection: "Other library" })] });
  const tokens = () => { const t = read(dir, "design-system/tokens.json"); return { variables: t.variables as Variable[], collections: t.collections as Array<{ name: string }> }; };
  const keys = () => tokens().variables.map((x) => x.key).sort().join();
  check(`the library variables of the page walked before are kept, a deleted local one is not (got ${keys()})`, keys() === "ra,rb");
  check("…with their collection", tokens().collections.map((c) => c.name).sort().join() === "Library,Other library");
  check("…and hygiene.json says they are from an earlier pull", (read(dir, "design-system/hygiene.json").hygiene as string[]).some((h) => h.startsWith("1 library variable(s)")));
  OUT.writeExport(dir, { designSystem: designSystem({}) });
  check("a --design-system pull keeps them", keys() === "ra,rb");
  walk(dir, [{ id: "20:1", name: "Two", ...PREFS }], { vars: [v("brand/b", "rb", { remote: true })], doc: { scope: "all-pages" } });
  check("a walk of every page is complete: what it did not read is gone", keys() === "rb");
  const log: string[] = [];
  const other = walk(dir, [{ id: "10:1", name: "One" }], { file: "Website" }, log);
  const said = other.warnings.find((w) => w.startsWith("design-system/")) ?? "";
  check("another file's pull says whose design system it replaced", said.includes("'Product'") && said.includes("'Website'") && log.includes("warn  " + said));
  check("…takes over none of its variables", keys() === "");
  check("…and says it wrote over a screen with the same page, name and id", other.warnings.some((w) => w.includes("another Figma file") && w.includes("pages/Home/One__10_1.json")));
  const keyed = tmp("ds-key");
  walk(keyed, [], { file: "Product", key: "k1" });
  check("a renamed file (same key) is the same file", walk(keyed, [], { file: "Product v2", key: "k1" }).warnings.length === 0);
  check("…and two files of one name (two keys) are not", walk(keyed, [], { file: "Product v2", key: "k2" }).warnings.length === 1);
});

await group("the plugin's own warnings:", () => {
  const dir = tmp("warn");
  const warnings = ["fonts missing: 2 node(s)"];
  for (const [how, run] of [["--node", (log: string[]) => pull(dir, { id: "10:1", name: "One" }, { manifest: { warnings } }, log)], ["--page", (log: string[]) => walk(dir, [{ id: "10:1", name: "One" }], { manifest: { warnings } }, log)]] as const) {
    const log: string[] = [];
    const res = run(log);
    check(`[${how}] are printed, and returned`, log.includes("warn  fonts missing: 2 node(s)") && res.warnings.includes("fonts missing: 2 node(s)"));
  }
});

await group("exports an older dtwin wrote, and writes that were cut short:", () => {
  const legacy = tmp("legacy-root");
  walk(legacy, [{ id: "10:1", name: "One" }], { at: "2026-11-01T00:00:00.000Z" });
  walk(legacy, [{ id: "20:1", name: "Two", ...PREFS }]);
  // 0.3.1's root: the last walk's page alone
  const root = path.join(legacy, "pages/index.json");
  fs.writeFileSync(root, JSON.stringify({ ...read(root), pageDirs: dirs(legacy).filter((d) => d.dir === "Settings"), layers: rows(legacy).filter((r) => r.id === "20:1") }));
  walk(legacy, [{ id: "20:1", name: "Two", ...PREFS }]);
  check(`a page only its own index lists is in the root again (got ${ids(rows(legacy))})`, ids(rows(legacy)) === "10:1,20:1" && dirs(legacy).length === 2);

  const cut = tmp("cut");
  walk(cut, [{ id: "10:1", name: "One" }]);
  const before = fs.readFileSync(path.join(cut, "pages/index.json"));
  walk(cut, [{ id: "10:2", name: "New" }]);
  fs.writeFileSync(path.join(cut, "pages/index.json"), before); // stopped between the page index and the root
  pull(cut, { id: "20:1", name: "Two", ...PREFS });
  check(`the next pull completes the root from the page index (got ${ids(rows(cut))})`, ids(rows(cut)) === "10:2,20:1");

  const empty = tmp("empty-root");
  pull(empty, { id: "10:1", name: "One" });
  fs.writeFileSync(path.join(empty, "pages/index.json"), "{}");
  pull(empty, { id: "20:1", name: "Two", ...PREFS });
  check("a root index of `{}` is kept aside and rebuilt", ids(rows(empty)) === "10:1,20:1" && fs.existsSync(path.join(empty, "pages/index.json.broken")));

  const noIds = tmp("no-page-ids");
  walk(noIds, [{ id: "10:1", name: "One" }]);
  const { pageId: _, ...bare } = read(noIds, "pages/Home/index.json");
  fs.writeFileSync(path.join(noIds, "pages/Home/index.json"), JSON.stringify(bare));
  walk(noIds, [{ id: "10:1", name: "One" }, { id: "30:1", name: "Other", page: "Home", pageId: "3:1" }]);
  check(`two pages of one name do not both take a directory with no page id (got ${dirs(noIds).map((d) => d.dir).join()})`, dirs(noIds).length === 2 && new Set(dirs(noIds).map((d) => d.dir)).size === 2);

  const renamed = tmp("page-renamed");
  walk(renamed, [{ id: "10:1", name: "One" }, { id: "10:2", name: "Two" }]);
  walk(renamed, [{ id: "10:1", name: "One", page: "Start" }, { id: "10:2", name: "Two", page: "Start" }]);
  walk(renamed, [{ id: "10:1", name: "One", page: "Start" }]);
  check(`a screen deleted after its page was renamed does not come back from the old directory (got ${ids(readExportIndex(renamed).rows)})`, ids(readExportIndex(renamed).rows) === "10:1" && dirs(renamed).length === 1);
  pull(renamed, { id: "10:1", name: "One", page: "Begin" });
  check("…nor after a single pull under the new name", rows(renamed, "pages/Start/index.json").length === 0 && dirs(renamed).map((d) => `${d.dir}:${d.layers}`).join() === "Begin:1");

  const stopped = tmp("stopped-rename");
  pull(stopped, { id: "10:1", name: "One" });
  fs.mkdirSync(path.join(stopped, "pages/Start/index.json"), { recursive: true }); // the new page's index cannot be written
  let failed = false;
  try { pull(stopped, { id: "10:1", name: "One", page: "Start" }); } catch { failed = true; }
  fs.rmSync(path.join(stopped, "pages/Start/index.json"), { recursive: true });
  pull(stopped, { id: "20:1", name: "Two", ...PREFS });
  check(`a pull that failed before its page index leaves the earlier row (got ${ids(rows(stopped))})`, failed && ids(rows(stopped)) === "10:1,20:1");

  const badRow = tmp("bad-row");
  pull(badRow, { id: "10:1", name: "One" });
  fs.writeFileSync(path.join(badRow, "pages/Home/index.json"), JSON.stringify({ page: "Home", pageId: "1:1", layers: [{}] }));
  pull(badRow, { id: "20:1", name: "Two", ...PREFS });
  check("a page index with an unusable row does not replace the root's good one", ids(rows(badRow)) === "10:1,20:1");
});

await group("what the review found in the merges:", () => {
  const copy = tmp("copied-file");
  pull(copy, { id: "10:1", name: "One" }, { vars: [v("a", "ka")] });
  walk(copy, [{ id: "10:1", name: "One" }], { file: "Website" });
  check("another file's row does not point at the first file's variables", rows(copy)[0]?.sourceFile === "Website" && rows(copy)[0]?.variables === undefined);

  for (const how of ["pull", "walk"] as const) {
    const dir = tmp("case-file-" + how);
    pull(dir, { id: "10:1", name: "Dashboard" });
    const res = how === "pull" ? pull(dir, { id: "10:1", name: "dashboard" }, { file: "Website" }) : walk(dir, [{ id: "10:1", name: "dashboard" }], { file: "Website" });
    const files = fs.readdirSync(path.join(dir, "pages/Home")).filter((f) => /^dashboard__10_1\.json$/i.test(f)).length;
    check(`[${how}] one row per file on this disk when names differ by case, and an overwrite is said (${files} file(s))`, rows(dir).length === files && res.warnings.some((w) => w.includes("another Figma file")) === (files === 1));
  }
  const recased = tmp("recased");
  walk(recased, [{ id: "10:1", name: "Dashboard" }]);
  const lower = walk(recased, [{ id: "10:1", name: "dashboard" }]);
  const both = fs.readdirSync(path.join(recased, "pages/Home")).filter((f) => /^dashboard__/i.test(f)).length;
  check("a screen renamed by case alone is not reported as a leftover when it is the same file", lower.warnings.length === (both === 1 ? 0 : 1) && rows(recased).length === 1);

  const partial = tmp("partial-all");
  walk(partial, [{ id: "10:1", name: "One" }], { vars: [v("brand/a", "ra", { remote: true })] });
  for (const m of [{ truncated: 1 }, { unreadable: 1 }, { warnings: ["variable metadata unavailable for 'VariableID:1' — token names unavailable"] }, { warnings: ["page 'Home' could not be read (not loaded) — its frames are missing from this export: x"] }]) {
    walk(partial, [{ id: "20:1", name: "Two", ...PREFS }], { doc: { scope: "all-pages" }, manifest: m });
    check(`an --all-pages walk that missed something keeps library variables (${Object.keys(m).join()})`, (read(partial, "design-system/tokens.json").variables as unknown[]).length === 1);
  }

  const order = tmp("slice-order");
  pull(order, { id: "10:1", name: "One" }, { vars: [v("a", "ka", { values: { "Mode 1": "#000000" } })], at: "2026-11-01T00:00:00.000Z" });
  pull(order, { id: "20:1", name: "Two", ...PREFS }, { vars: [v("a", "ka", { values: { "Mode 1": "#ffffff" } })], at: "2026-11-02T00:00:00.000Z" });
  walk(order, [{ id: "10:1", name: "One" }]);
  fs.writeFileSync(path.join(order, "variables.json"), "<<<<<<<");
  pull(order, { id: "20:2", name: "Three", ...PREFS }, { vars: [] });
  check("a rebuilt variables.json keeps the newest value, though the older screen was walked since", JSON.stringify((read(order, "variables.json").variables as Variable[])[0]?.values) === '{"Mode 1":"#ffffff"}');
});

await group("a busy export:", async () => {
  const dir = tmp("busy"), lock = path.join(dir, ".write.lock");
  const other = acquireFileLock(lock);
  // No clock: the other writer lets go from this process's own event loop, once the write has been refused three times. A
  // wait that blocks never gets there, and one that blocks only between turns is seen by its sleep: Atomics.wait or
  // Bun.sleepSync before then is the fault itself (the lock is let go at once, so that the check fails without the 60 s limit).
  let tries = 0, slept = 0;
  const atomicsWait = Atomics.wait, sleepSync = Bun.sleepSync;
  const letGo = (): void => { clearInterval(timer); Atomics.wait = atomicsWait; Bun.sleepSync = sleepSync; other.release(); };
  const timer = setInterval(() => { if (tries >= 3) letGo(); }, 10);
  const blocked = (): "timed-out" => { slept++; letGo(); return "timed-out"; };
  Atomics.wait = blocked;
  Bun.sleepSync = blocked;
  try {
    await OUT.whenFree(() => {
      tries++;
      return OUT.writeAny(dir, screenReply({ screenName: "One", nodeId: "10:1", page: "Home", pageId: "1:1", screen: { nodes: [{ id: "10:1", type: "FRAME" }] } }), undefined, { lockWaitMs: 0 });
    });
  } finally { letGo(); }
  check(`the MCP server's wait does not block it (${tries} tries, ${slept} blocking sleeps), and the write lands`, tries > 3 && slept === 0 && rows(dir).length === 1);

  // the lock taken over while this write is under way: nothing more is written, assets included
  const svg = { id: "10:2", name: "Icon", format: "svg" as const, file: "icon.svg", text: "<svg/>" };
  let threw = "";
  try {
    OUT.writeScreen(dir, screenReply({ screenName: "One", nodeId: "10:1", page: "Home", pageId: "1:1", screen: { nodes: [{ id: "10:1", type: "FRAME" }] },
      assets: [new Proxy(svg, { get: (t, k, self) => { if (k === "text") fs.writeFileSync(lock, "another writer"); return Reflect.get(t, k, self) as unknown; } })] }));
  } catch (e) { threw = e instanceof Error ? e.name : ""; }
  check(`a write that lost its lock writes no asset (got ${threw})`, threw === "LockLost" && !fs.existsSync(path.join(dir, "assets/icon.svg")));
  fs.rmSync(lock);
});

// A pull writes its page's index before the root: one stopped between the two (or an earlier root put back) leaves the root
// naming the older export, while the newer one is on disk and its page index says so (#363).
await group("a root index behind its page index", () => {
  const OLD_AT = "2026-11-01T00:00:00.000Z", NEW_AT = "2026-12-01T00:00:00.000Z", LATER = "2026-12-05T00:00:00.000Z";
  const A = "pages/Home/Tray__10_1.json", B = "pages/Home/Tray_Panel__10_1.json";
  const setup = (first: (d: string) => void, second: (d: string) => void): { project: string; dir: string } => {
    const project = tmp("behind"), dir = path.join(project, "design", "export"), root = path.join(dir, "pages/index.json");
    first(dir);
    const before = fs.readFileSync(root);
    second(dir);
    fs.writeFileSync(root, before);
    return { project, dir };
  };
  const one = (name: string, at: string, page = HOME) => (d: string): void => { pull(d, { id: "10:1", name, ...page }, { at }); };
  const whole = (name: string, at: string) => (d: string): void => { walk(d, [{ id: "10:1", name }], { at }); };
  const read1 = (project: string, plan: { file?: string; nodeId?: string }) => {
    const hit = locateExport(plan, undefined, project);
    return { file: hit ? path.relative(path.join(project, "design/export"), hit.file).split(path.sep).join("/") : null, read: !!hit?.doc, stale: hit?.staleFile ?? null };
  };
  const header = { file: "design/export/" + A, nodeId: "10:1" };
  for (const [what, first, second] of [["pulled alone", one("Tray", OLD_AT), one("Tray Panel", NEW_AT)], ["pulled with its page", whole("Tray", OLD_AT), whole("Tray Panel", NEW_AT)]] as const) {
    const { project, dir } = setup(first, second);
    check(`fixture (${what}): the root still names the old file, both are on disk`, rows(dir)[0]?.file === A && fs.existsSync(path.join(dir, A)) && fs.existsSync(path.join(dir, B)));
    const byHeader = read1(project, header), byNode = read1(project, { nodeId: "10:1" }), found = resolveScreen(dir, "10:1");
    check(`${what}: a plan naming the old file is judged by the newer export, and told so (got ${JSON.stringify(byHeader)})`, byHeader.file === B && byHeader.read && byHeader.stale === header.file);
    check(`${what}: …so is a plan with no file, and resolve-screen names it (got ${JSON.stringify(byNode)})`, byNode.file === B && byNode.read && found.status === "resolved" && found.row.file === B);
    check(`${what}: one row for the screen, under its own date`, readExportIndex(dir).rows.length === 1 && readExportFreshness(dir).newestScreen?.exportedAt === NEW_AT);
    // the newer file unusable: the older one is still never judged, with or without a header (#342)
    fs.writeFileSync(path.join(dir, B), "{");
    const broken = [read1(project, header), read1(project, { nodeId: "10:1" })];
    check(`${what}: the newer export unreadable: no older one is judged (got ${JSON.stringify(broken)})`, broken.every((r) => r.file === B && !r.read));
    fs.rmSync(path.join(dir, B));
    const gone = [read1(project, header), read1(project, { nodeId: "10:1" })];
    check(`${what}: …nor when it is missing (got ${JSON.stringify(gone)})`, gone.every((r) => r.file === B && !r.read));
  }
  // the opposite: the current export is there and readable, and is read as before
  const current = (what: string, project: string, file = A): void => {
    const r = [read1(project, { file: "design/export/" + file, nodeId: "10:1" }), read1(project, { nodeId: "10:1" })];
    check(`${what}: read as before, no warning (got ${JSON.stringify(r)})`, r.every((x) => x.file === file && x.read && x.stale === null));
  };
  const again = setup(one("Tray", OLD_AT), one("Tray", NEW_AT));
  current("pulled again under the same name, the root behind", again.project);
  { const ix = readExportIndex(again.dir); check("…dated by the newer pull", ix.rows.map((r) => ix.exportedAtOf(r)).join() === NEW_AT); }
  const stalePage = tmp("page-behind"), pageDir = path.join(stalePage, "design/export");
  pull(pageDir, { id: "10:1", name: "Tray" }, { at: OLD_AT });
  const pageBefore = fs.readFileSync(path.join(pageDir, "pages/Home/index.json"));
  pull(pageDir, { id: "10:1", name: "Tray Panel" }, { at: NEW_AT });
  current("an up-to-date export", stalePage, B);
  fs.writeFileSync(path.join(pageDir, "pages/Home/index.json"), pageBefore);
  current("the page index behind the root", stalePage, B);
  // the layer got its first name back, and that pull stopped before it wrote any index: the header's export is the newest
  const back = setup(one("Tray", OLD_AT), one("Tray Panel", NEW_AT));
  const backFile = path.join(back.dir, A), backDoc = read(backFile);
  fs.writeFileSync(backFile, JSON.stringify({ ...backDoc, exportedAt: LATER }));
  const kept = read1(back.project, header);
  const again2 = setup(one("Tray", OLD_AT), one("Tray Panel", NEW_AT));
  fs.writeFileSync(path.join(again2.dir, B), "{}");
  check("a newer export that holds no screen is named, and no older one is judged", [read1(again2.project, header), read1(again2.project, { nodeId: "10:1" })].every((r) => r.file === B && !r.read));
  // …but not when a third pull, later than that one, is known and its file is missing (#342)
  const C = "pages/Home/Tray_Three__10_1.json", third = setup(one("Tray Two", OLD_AT), one("Tray Three", LATER));
  fs.rmSync(path.join(third.dir, C));
  fs.writeFileSync(path.join(third.dir, A), JSON.stringify({ ...backDoc, exportedAt: NEW_AT }));
  const refused = read1(third.project, header);
  check(`a header's export newer than the root's row, older than a missing one: not judged (got ${JSON.stringify(refused)})`, refused.file === C && !refused.read);
  // a walk's export carries no file key: the page renamed and the Figma file renamed since, the old directory tells it
  const both = setup((d) => walk(d, [{ id: "10:1", name: "Tray" }], { at: OLD_AT, file: "Product", key: "k1" }), (d) => walk(d, [{ id: "10:1", name: "Tray", page: "Main", pageId: "1:1" }], { at: NEW_AT, file: "Product v2", key: "k1" }));
  fs.writeFileSync(path.join(both.dir, "pages/Home/index.json"), JSON.stringify({ page: "Home", pageId: "1:1", layers: rows(both.dir) }));
  const renamed = read1(both.project, header);
  check(`page and Figma file both renamed: the newer export is read, the header flagged (got ${JSON.stringify(renamed)})`, renamed.file === "pages/Main/Tray__10_1.json" && renamed.read && renamed.stale === header.file);
  check(`an export dated after everything the indexes file is read (got ${JSON.stringify(kept)})`, kept.file === A && kept.read && kept.stale === null);

  // the page renamed too: three rows of one screen, and files whose times say nothing (a checkout writes them in any order)
  for (const [from, to] of [["Alpha", "Zeta"], ["Zeta", "Alpha"]] as const) {
    const moved = setup(one("Tray", OLD_AT, { page: from, pageId: "1:1" }), one("Tray", NEW_AT, { page: to, pageId: "1:1" }));
    // the old page's index as a stopped pull leaves it: its row still there
    fs.mkdirSync(path.join(moved.dir, "pages", from), { recursive: true });
    fs.writeFileSync(path.join(moved.dir, "pages", from, "index.json"), JSON.stringify({ page: from, pageId: "1:1", layers: rows(moved.dir) }));
    const newer = path.join(moved.dir, "pages", to, "Tray__10_1.json"), older = path.join(moved.dir, "pages", from, "Tray__10_1.json");
    fs.utimesSync(newer, new Date(1000), new Date(1000)); fs.utimesSync(older, new Date(9000), new Date(9000));
    const r = read1(moved.project, { nodeId: "10:1" });
    check(`page ${from} renamed ${to}: the later pull by its date, whatever the files' times (got ${JSON.stringify(r)})`, r.file === `pages/${to}/Tray__10_1.json`);
    pull(moved.dir, { id: "20:1", name: "Other", ...PREFS }, { at: LATER });
    const next = rows(moved.dir).filter((x) => x.id === "10:1").map((x) => x.file).join();
    check(`…and the next pull writes that row into the root (got ${next})`, next === `pages/${to}/Tray__10_1.json`);
  }

  // several rows of one screen, one of them undated (an old walk's): one answer, whichever directory is read first
  const winners = (["Alpha,Beta,Gamma", "Gamma,Beta,Alpha", "Beta,Gamma,Alpha"]).flatMap((order) => [false, true].map((withRoot) => {
    const dir = tmp("three"), ds = order.split(",");
    const pulls = [{ name: "Third", at: LATER, t: 1 }, { name: "Undated", t: 2 }, { name: "Second", at: NEW_AT, t: 3 }];
    const put = (rel: string, doc: unknown): void => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), JSON.stringify(doc)); };
    const rowOf = (d: string, p: { name: string; at?: string }) => ({ id: "10:1", name: p.name, page: d, pageId: "1:1", file: `pages/${d}/Tray__10_1.json`, sourceFile: "Product", ...(p.at ? { exportedAt: p.at } : {}) });
    pulls.forEach((p, i) => {
      const d = ds[i] ?? "", file = `pages/${d}/Tray__10_1.json`;
      put(file, { nodes: [{ id: "10:1", type: "FRAME", name: p.name }] });
      fs.utimesSync(path.join(dir, file), new Date(p.t * 1000), new Date(p.t * 1000));
      put(`pages/${d}/index.json`, { page: d, pageId: "1:1", layers: [rowOf(d, p)] });
    });
    put("pages/Root/Tray__10_1.json", { nodes: [{ id: "10:1", type: "FRAME", name: "Root" }] });
    put("pages/index.json", { pageDirs: [], layers: withRoot ? [rowOf("Root", { name: "Root", at: OLD_AT })] : [] });
    const now = readExportIndex(dir).rows.map((r) => r.name).join();
    pull(dir, { id: "20:1", name: "Other", ...PREFS }, { at: LATER });
    return now + ">" + rows(dir).filter((r) => r.id === "10:1").map((r) => r.name).join();
  }));
  check(`three pulls of one screen, one undated: the latest in any order, and after another screen's pull (got ${winners.join(" ")})`, winners.every((w) => w === "Third>Third"));

  // two page renames behind the root, the newest export cut short: it is named, whichever directory is read first (#342)
  for (const ds of [["Alpha", "Beta", "Gamma"], ["Alpha", "Gamma", "Beta"]] as const) {
    const at = (i: number, when: string) => one("Tray", when, { page: ds[i] ?? "", pageId: "1:1" });
    const cut = setup(at(0, OLD_AT), (d) => {
      at(1, NEW_AT)(d);
      const kept = fs.readFileSync(path.join(d, "pages", ds[1], "index.json"));
      at(2, LATER)(d);
      fs.writeFileSync(path.join(d, "pages", ds[1], "index.json"), kept);
    });
    const last = `pages/${ds[2]}/Tray__10_1.json`;
    fs.writeFileSync(path.join(cut.dir, last), "{");
    const r = [read1(cut.project, { nodeId: "10:1" }), read1(cut.project, { file: `design/export/pages/${ds[0]}/Tray__10_1.json`, nodeId: "10:1" })];
    check(`three pulls, the newest (page ${ds[2]}) cut short: named, no older one judged (got ${JSON.stringify(r)})`, r.every((x) => x.file === last && !x.read));
  }
  // a dtwin 0.3.1 page directory copied in (its rows undated, its files new) beside the root's own, dated row
  for (const [old, now] of [["Alpha", "Zeta"], ["Zeta", "Alpha"]] as const) {
    const dir = tmp("legacy-copy");
    pull(dir, { id: "10:1", name: "Now", page: now, pageId: "1:1" }, { at: OLD_AT });
    const file = `pages/${old}/Was__10_1.json`;
    fs.mkdirSync(path.join(dir, "pages", old));
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ name: "Was", id: "10:1", tree: { id: "10:1", type: "FRAME", name: "Was" } }));
    fs.writeFileSync(path.join(dir, "pages", old, "index.json"), JSON.stringify({ page: old, pageId: "1:1", layers: [{ id: "10:1", name: "Was", page: old, pageId: "1:1", file, sourceFile: "Product" }] }));
    fs.utimesSync(path.join(dir, "pages", now, "Now__10_1.json"), new Date(1000), new Date(1000));
    const name = (): string => readExportIndex(dir).rows.filter((r) => r.id === "10:1").map((r) => r.name).join();
    const before = name();
    pull(dir, { id: "20:1", name: "Other", ...PREFS }, { at: LATER });
    check(`an undated page directory (${old}) copied in: the root's row stays, also after another screen's pull (got ${before}>${name()})`, before === "Now" && name() === "Now");
  }

  // …and beside two page renames the root is behind
  const orders = [["Alpha", "Beta", "Gamma", "Delta"], ["Delta", "Gamma", "Beta", "Alpha"], ["Beta", "Delta", "Alpha", "Gamma"], ["Gamma", "Alpha", "Delta", "Beta"]].flatMap((ds) => [false, true].map((gone) => {
    const at = (i: number, name: string, when: string) => one(name, when, { page: ds[i] ?? "", pageId: "1:1" });
    const { project, dir } = setup(at(0, "First", OLD_AT), (d) => { at(1, "Second", NEW_AT)(d); at(2, "Third", LATER)(d); });
    const old = ds[3] ?? "", file = `pages/${old}/Was__10_1.json`;
    fs.mkdirSync(path.join(dir, "pages", old));
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ name: "Was", id: "10:1", tree: { id: "10:1", type: "FRAME", name: "Was" } }));
    fs.writeFileSync(path.join(dir, "pages", old, "index.json"), JSON.stringify({ page: old, pageId: "1:1", layers: [{ id: "10:1", name: "Was", page: old, pageId: "1:1", file, sourceFile: "Product" }] }));
    fs.utimesSync(path.join(dir, file), new Date("2027-01-01"), new Date("2027-01-01"));
    const name = (): string => readExportIndex(dir).rows.filter((r) => r.id === "10:1").map((r) => r.name).join();
    const before = name(), newest = `pages/${ds[2] ?? ""}/Third__10_1.json`;
    if (gone) fs.rmSync(path.join(dir, newest));
    pull(dir, { id: "20:1", name: "Other", ...PREFS }, { at: LATER });
    const hit = read1(project, { file: `design/export/pages/${ds[0] ?? ""}/First__10_1.json`, nodeId: "10:1" });
    return `${before}>${gone && !hit.read && hit.file === newest ? "Third" : gone ? `read ${hit.file ?? ""}` : name()}`;
  }));
  check(`…nor does it replace the newest of three pulls, there or gone (then named, #342), in any order (got ${orders.join(" ")})`, orders.every((o) => o === "Third>Third"));

  // prototype flow starts are merged the same way
  const flow = (nodeId: string, name: string) => ({ ...HOME, nodeId, name });
  const flowing = (at: string, flows: NonNullable<LayersDoc["flows"]>) => (d: string): void => { walk(d, [{ id: "10:1", name: "Tray" }], { at, doc: { flows } }); };
  const names = (d: string): string => flowMap(d).entryPoints.map((e) => e.flow).join();
  const f1 = setup(flowing(OLD_AT, [flow("10:1", "Old start")]), flowing(NEW_AT, [flow("10:1", "New start")]));
  check(`the page index's newer flow starts replace the root's (got ${names(f1.dir)})`, names(f1.dir) === "New start");
  const f2 = setup(flowing(OLD_AT, [flow("10:1", "Old start")]), flowing(NEW_AT, []));
  check(`…also when the newer walk found none (got '${names(f2.dir)}')`, names(f2.dir) === "");
  const f4 = setup(flowing(OLD_AT, [flow("10:1", "Start")]), (d) => walk(d, [{ id: "30:1", name: "Lid", page: "Cover", pageId: "1:1" }], { at: NEW_AT, file: "Other", key: "k2" }));
  check(`…never by another Figma file's page of the same id (got '${names(f4.dir)}')`, names(f4.dir) === "Start");
  const f3 = tmp("flows-current");
  flowing(NEW_AT, [flow("10:1", "Start")])(f3);
  check("…and flow starts of one date are listed once, the root's", names(f3) === "Start");
});

// The newest export of a screen is in the index and its file is not on disk, an older export of the screen still is:
// no pull may leave the older one as the screen's export without a word, and every reader names the missing file (#376).
await group("a newer export that is missing beside an older one (#376)", () => {
  const OLD_AT = "2026-11-01T00:00:00.000Z", NEW_AT = "2026-12-01T00:00:00.000Z", LATER = "2026-12-05T00:00:00.000Z";
  const A = "pages/Alpha/Tray__10_1.json", B = "pages/Zeta/Tray__10_1.json";
  const ALPHA = { page: "Alpha", pageId: "1:1" }, ZETA = { page: "Zeta", pageId: "1:1" };
  const about = (w: readonly string[]): string[] => w.filter((l) => /^(MISSING|UNDATED):/.test(l));
  const other = (d: string, at = LATER): string[] => about(walk(d, [{ id: "20:1", name: "Other", ...PREFS }], { at }).warnings);
  const third = (d: string): string[] => about(pull(d, { id: "30:1", name: "Third", ...PREFS }, { at: LATER }).warnings);
  const undate = (d: string, rel: string): void => fs.writeFileSync(path.join(d, rel), JSON.stringify({ ...read(d, rel), layers: rows(d, rel).map(({ exportedAt: _, ...x }) => x) }));
  /** what each reader says of node 10:1: verify-build's lookup by node id and by `file`, and resolve-screen */
  const said = (project: string, header = A) => {
    const dir = path.join(project, "design/export"), ix = readExportIndex(dir);
    const hit = (plan: { file?: string; nodeId: string }) => {
      const h = locateExport(plan, undefined, project), m = missingExport(h, project);
      return { file: h ? path.relative(dir, h.file).split(path.sep).join("/") : null, read: !!h?.doc, text: m ? staleText("", { kind: "export-missing", ...m }) : null };
    };
    const found = resolveScreen(dir, "10:1", { index: ix });
    return { byNode: hit({ nodeId: "10:1" }), byFile: hit({ file: "design/export/" + header, nodeId: "10:1" }), resolved: found.status === "resolved" ? found.row.file : found.status, warn: found.status === "resolved" ? unreadExport(ix, found.row) : null };
  };
  const refused = (r: ReturnType<typeof said>, missing: string, older: string | null): boolean =>
    [r.byNode, ...(older ? [r.byFile] : [])].every((h) => h.file === missing && !h.read && !!h.text?.includes(missing) && h.text.endsWith("pull the screen again"))
    && !!r.warn?.includes(missing) && r.warn.includes("dtwin pull --node 10:1") && (older === null || !!r.byFile.text?.includes(older));
  // page renamed in Figma and the screen pulled again; `putBack`: the older page's index is as an earlier copy had it
  const renamed = (putBack: boolean): { project: string; dir: string } => {
    const project = tmp("missing-newer"), dir = path.join(project, "design", "export");
    pull(dir, { id: "10:1", name: "Tray", ...ALPHA }, { at: OLD_AT });
    const kept = fs.readFileSync(path.join(dir, "pages/Alpha/index.json"));
    pull(dir, { id: "10:1", name: "Tray", ...ZETA }, { at: NEW_AT });
    if (putBack) fs.writeFileSync(path.join(dir, "pages/Alpha/index.json"), kept);
    return { project, dir };
  };

  for (const putBack of [true, false]) {
    const what = putBack ? "the older page's index put back" : "the older file on disk, in no index";
    const { project, dir } = renamed(putBack);
    const healthy = said(project, B);
    // a command handed the screen FILE (plan-skeleton, audit, cross-check, verify-screen --expect, design-diff, outline)
    const direct = (rel: string): string | null => olderThanIndexed(path.join(dir, rel));
    check(`${what}: both files there: a command handed either file says nothing (got ${JSON.stringify([direct(A), direct(B)])})`, direct(A) === null && direct(B) === null);
    check(`${what}: both files there: the newer one is read, nothing is said (got ${JSON.stringify(healthy)})`,
      healthy.byNode.file === B && healthy.byNode.read && healthy.byFile.read && healthy.resolved === B && healthy.warn === null && other(dir, NEW_AT).length === 0);
    fs.rmSync(path.join(dir, B));
    const lines = other(dir);
    check(`${what}: a page pull keeps the row of the missing newer export, and says so with both files (got ${JSON.stringify(lines)})`,
      rows(dir, "pages/Zeta/index.json").some((r) => r.file === B) && lines.length === 1 && !!lines[0]?.includes(`'Tray' (10:1) ${B} (older: ${A})`) && lines[0].includes("dtwin pull --node"));
    const after = said(project);
    check(`${what}: …so every reader still names it, and none reads the older one (got ${JSON.stringify(after)})`, refused(after, B, A));
    check(`${what}: …and a plan naming the node alone is told of the older file on disk, not that no other export is known (got ${JSON.stringify(after.byNode.text)})`,
      after.byNode.text === `the export index files node 10:1 under design/export/${B}, which is missing or cannot be read, so design/export/${A} may be an older design and was not read — pull the screen again`);
    const handed = direct(A), notes = readScreenInputs([path.join(dir, A)]);
    check(`${what}: …and a command handed the older file itself is told so, with the file to pull again (got ${JSON.stringify(handed)})`,
      !!handed?.startsWith(`a newer export of this screen is indexed, ${B} (pulled ${NEW_AT}), but that file is missing; ${A} is an older design`) && handed.includes("dtwin pull --node 10:1")
      && "inputs" in notes && notes.inputs.notes.includes(`warn  ${handed}`));
    pull(dir, { id: "30:1", name: "Third", ...PREFS }, { at: LATER });
    check(`${what}: …also after a single screen's pull, and a second page pull`, refused(said(project), B, A) && other(dir).length === 1 && refused(said(project), B, A));
    // the way out, one: the screen is pulled again
    pull(dir, { id: "10:1", name: "Tray", ...ZETA }, { at: LATER });
    const again = said(project, B);
    check(`${what}: pulled again: a command handed either file says nothing`, direct(A) === null && direct(B) === null);
    check(`${what}: pulled again: read, and nothing more is said (got ${JSON.stringify(again)})`, again.byNode.file === B && again.byNode.read && again.warn === null && other(dir).length === 0);
  }
  // the newer page's whole DIRECTORY gone (its index with it), the root still naming its file: a single screen's pull
  // writes the root from what it reads, and used to leave the older page's row there as the screen's export, with no word
  for (const lost of ["nothing else", "the root index too", "the root index cut short"] as const) {
    const { project, dir } = renamed(true);
    if (lost === "nothing else") fs.rmSync(path.join(dir, "pages/Zeta"), { recursive: true }); else fs.rmSync(path.join(dir, B));
    if (lost === "the root index too") fs.rmSync(path.join(dir, "pages/index.json"));
    if (lost === "the root index cut short") fs.writeFileSync(path.join(dir, "pages/index.json"), "{");
    const what = lost === "nothing else" ? "the newer page's directory deleted" : `the newer file deleted and ${lost}`;
    const before = said(project); // with no root index resolve-screen finds no export at all: it never names the older one
    check(`${what}: before any pull no reader takes the older export (got ${JSON.stringify(before)})`,
      lost === "the root index too" ? !before.byNode.read && !before.byFile.read && !!before.byFile.text?.includes(B) && before.resolved === "not-found" : refused(before, B, A));
    const one = third(dir);
    check(`${what}: a single screen's pull keeps the newer row in the root, and says so (got ${JSON.stringify([one, rows(dir).map((r) => r.file)])})`,
      one.length === 1 && !!one[0]?.includes(`'Tray' (10:1) ${B} (older: ${A})`) && rows(dir).some((r) => r.file === B) && !rows(dir).some((r) => r.file === A));
    check(`${what}: …and no reader takes the older export (got ${JSON.stringify(said(project))})`, refused(said(project), B, A));
    check(`${what}: …nor after a page pull, which says so again`, other(dir).length === 1 && refused(said(project), B, A));
    pull(dir, { id: "10:1", name: "Tray", ...ZETA }, { at: LATER });
    check(`${what}: pulled again: read, nothing more is said`, said(project, B).byNode.read && third(dir).length === 0 && other(dir).length === 0);
  }
  { // the older row says no date (dtwin 0.3.1 or earlier): it is still the older one beside a row that says one
    const { project, dir } = renamed(true);
    undate(dir, "pages/Alpha/index.json");
    fs.rmSync(path.join(dir, B));
    const lines = other(dir);
    check(`the older row has no date: a page pull keeps the newer row and names both files (got ${JSON.stringify(lines)})`,
      lines.length === 1 && !!lines[0]?.startsWith("MISSING:") && !!lines[0]?.includes(`${B} (older: ${A})`) && refused(said(project), B, A));
    check("the older row has no date: …a single screen's pull too", third(dir).length === 1 && refused(said(project), B, A) && rows(dir).some((r) => r.file === B));
    // its own export says a LATER date than the row of the missing one: a pull that stopped before the indexes, and current
    const doc = read(dir, A);
    fs.writeFileSync(path.join(dir, A), JSON.stringify({ ...doc, exportedAt: LATER }));
    check(`the undated row's own export is dated later than the missing one: that row goes, nothing is said (got ${JSON.stringify(other(dir))})`, other(dir).length === 0 && !rows(dir).some((r) => r.file === B));
  }
  { // a root index that still lists the older row, with no date (a pull stopped before the root; dtwin 0.3.1 or earlier wrote the row)
    const { project, dir } = renamed(true);
    undate(dir, "pages/Alpha/index.json");
    fs.writeFileSync(path.join(dir, "pages/index.json"), JSON.stringify({ ...read(dir, "pages/index.json"), layers: rows(dir, "pages/Alpha/index.json") }));
    const healthy = said(project, B);
    check(`the root lists an older row with no date, the newer file there: the newer one is read (got ${JSON.stringify(healthy)})`, healthy.byNode.file === B && healthy.byNode.read && healthy.resolved === B && healthy.warn === null);
    fs.rmSync(path.join(dir, B));
    check(`the root lists an older row with no date, the newer file gone: every reader names it (got ${JSON.stringify(said(project))})`, refused(said(project), B, A));
  }
  { // the MISSING row itself says no date and only the root holds it: which export is older cannot be told, and the pull says that
    const { dir } = renamed(true);
    undate(dir, "pages/index.json");
    fs.rmSync(path.join(dir, "pages/Zeta"), { recursive: true });
    const one = third(dir);
    check(`a row with no date whose file is gone, beside another export: it goes, and the pull says that it cannot tell (got ${JSON.stringify(one)})`,
      one.length === 1 && !!one[0]?.startsWith("UNDATED:") && !!one[0]?.includes(`'Tray' (10:1) ${B} (on disk: ${A})`) && !rows(dir).some((r) => r.file === B) && third(dir).length === 0);
  }
  // …the same row when its page's index holds it too (only the file was deleted): a single screen's pull wrote the root
  // without it and said nothing, and the line came with the next page pull only
  for (const into of [PREFS, ZETA]) {
    const { project, dir } = renamed(true);
    for (const rel of ["pages/index.json", "pages/Zeta/index.json"]) undate(dir, rel);
    fs.rmSync(path.join(dir, B));
    const one = about(pull(dir, { id: "30:1", name: "Third", ...into }, { at: LATER }).warnings);
    check(`a row with no date in its page's index too, its file gone, a single pull into '${into.page}': it leaves both indexes, and the pull says so (got ${JSON.stringify([one, rows(dir).map((r) => r.file), rows(dir, "pages/Zeta/index.json").map((r) => r.file)])})`,
      one.length === 1 && !!one[0]?.startsWith("UNDATED:") && !!one[0]?.includes(`'Tray' (10:1) ${B} (on disk: ${A})`) && !rows(dir).some((r) => r.file === B) && !rows(dir, "pages/Zeta/index.json").some((r) => r.file === B)
      && rows(dir).some((r) => r.file === A) && said(project).byNode.read);
    check("…once: neither the next single pull nor the next page pull repeats it", third(dir).length === 0 && other(dir).length === 0);
  }
  // …and when the export on disk is in no index at all (a file no row names): a single screen's pull kept the row and
  // said nothing, while a page pull said UNDATED
  for (const into of [PREFS, ZETA]) {
    const { dir } = renamed(false);
    for (const rel of ["pages/index.json", "pages/Zeta/index.json"]) undate(dir, rel);
    fs.rmSync(path.join(dir, B));
    const all = pull(dir, { id: "30:1", name: "Third", ...into }, { at: LATER }).warnings, one = about(all);
    check(`a row with no date, its file gone, beside an export no index names, a single pull into '${into.page}': it leaves both indexes, and the pull says so (got ${JSON.stringify([one, rows(dir).map((r) => r.file), rows(dir, "pages/Zeta/index.json").map((r) => r.file)])})`,
      one.length === 1 && !!one[0]?.startsWith("UNDATED:") && !!one[0]?.includes(`'Tray' (10:1) ${B} (on disk: ${A})`) && !rows(dir).some((r) => r.file === B) && !rows(dir, "pages/Zeta/index.json").some((r) => r.file === B)
      && rows(dir).some((r) => r.id === "30:1") && !all.some((l) => l.includes("another Figma file")));
    check("…once: neither the next single pull nor the next page pull repeats it", third(dir).length === 0 && other(dir).length === 0);
  }
  { // …but a DATED row beside such a file stays, with MISSING, and a pull of the screen itself says nothing
    const { dir } = renamed(false);
    fs.rmSync(path.join(dir, B));
    const one = third(dir);
    check(`a dated row, its file gone, beside an export no index names: a single pull keeps it and says MISSING (got ${JSON.stringify(one)})`,
      one.length === 1 && !!one[0]?.startsWith("MISSING:") && rows(dir).some((r) => r.file === B));
    const own = renamed(false).dir;
    for (const rel of ["pages/index.json", "pages/Zeta/index.json"]) undate(own, rel);
    fs.rmSync(path.join(own, B));
    check("…and with no date, a pull of the screen itself says nothing of it", about(pull(own, { id: "10:1", name: "Tray", ...ZETA }, { at: LATER }).warnings).length === 0 && third(own).length === 0);
  }
  { // …and the pull that takes that row out is of another Figma file (no file keys: one directory): no file was written over
    const { dir } = renamed(true);
    for (const rel of ["pages/index.json", "pages/Zeta/index.json"]) undate(dir, rel);
    fs.rmSync(path.join(dir, B));
    const all = pull(dir, { id: "30:1", name: "Third", ...ZETA }, { at: LATER, file: "Website" }).warnings;
    check(`…and another Figma file's single pull into that page says no screen file was replaced: none was (got ${JSON.stringify(all)})`,
      !all.some((l) => l.includes("another Figma file")) && about(all).length === 1 && !!about(all)[0]?.startsWith("UNDATED:"));
  }
  { // …and nothing is said when the pull at hand is of that screen
    const { dir } = renamed(true);
    for (const rel of ["pages/index.json", "pages/Zeta/index.json"]) undate(dir, rel);
    fs.rmSync(path.join(dir, B));
    check("…and a pull of the screen itself says nothing of it", about(pull(dir, { id: "10:1", name: "Tray", ...ZETA }, { at: LATER }).warnings).length === 0 && third(dir).length === 0);
  }
  { // a pull that stopped before the indexes (the older row says no date, its file a later date than the missing row):
    // that file is current. A page pull took the missing row out; a single screen's pull kept it, and every reader refused
    const { project, dir } = renamed(true);
    undate(dir, "pages/Alpha/index.json");
    fs.rmSync(path.join(dir, B));
    fs.writeFileSync(path.join(dir, A), JSON.stringify({ ...read(dir, A), exportedAt: LATER }));
    const one = third(dir), r = said(project);
    check(`a row with no date whose own export is dated later than the missing one: a single screen's pull takes the missing row out as a page pull does, nothing is said (got ${JSON.stringify([one, rows(dir).map((x) => x.file), r])})`,
      one.length === 0 && !rows(dir).some((x) => x.file === B) && !rows(dir, "pages/Zeta/index.json").some((x) => x.file === B) && rows(dir).some((x) => x.file === A) && r.byNode.file === A && r.byNode.read && r.warn === null);
    check("…and a page pull after it says nothing either", other(dir).length === 0 && said(project).byNode.read);
  }
  { // the way out, two: the older export is deleted too — the screen leaves the index, as one deleted on purpose always did
    const { project, dir } = renamed(true);
    fs.rmSync(path.join(dir, B));
    other(dir);
    fs.rmSync(path.join(dir, A));
    const lines = other(dir), r = said(project);
    check(`both exports deleted: the screen leaves the index, nothing is said (got ${JSON.stringify([lines, ids(rows(dir)), r.resolved])})`, lines.length === 0 && ids(rows(dir)) === "20:1" && r.resolved === "not-found" && r.byNode.file === null);
  }
  { // deleted on purpose, no older export anywhere
    const dir = tmp("missing-only");
    pull(dir, { id: "10:1", name: "Tray", ...ZETA }, { at: NEW_AT });
    fs.rmSync(path.join(dir, B));
    check("the only export of a screen deleted: its row goes with the next page pull, with no warning", other(dir).length === 0 && ids(rows(dir)) === "20:1" && !fs.existsSync(path.join(dir, "pages/Zeta/index.json")) === false && rows(dir, "pages/Zeta/index.json").length === 0);
  }
  { // the OLDER export deleted (a clean-up), the newer one healthy: the old row goes, the newer one is read
    const { project, dir } = renamed(true);
    fs.rmSync(path.join(dir, A));
    const lines = other(dir), r = said(project, B);
    check(`the older export deleted, the newer one there: no warning, the old row goes (got ${JSON.stringify([lines, r])})`,
      lines.length === 0 && r.byNode.file === B && r.byNode.read && r.warn === null && rows(dir, "pages/Alpha/index.json").length === 0);
  }
  { // renamed on its page: one directory, the older file in no index
    const project = tmp("missing-renamed"), dir = path.join(project, "design", "export");
    const OLD = "pages/Home/Tray__10_1.json", NEW = "pages/Home/Tray_Panel__10_1.json";
    pull(dir, { id: "10:1", name: "Tray" }, { at: OLD_AT });
    pull(dir, { id: "10:1", name: "Tray Panel" }, { at: NEW_AT });
    fs.rmSync(path.join(dir, NEW));
    const lines = other(dir), r = said(project, OLD);
    check(`a screen renamed and pulled again, the newer file deleted, then a page pull: named, the older file not read (got ${JSON.stringify([lines, r])})`,
      lines.length === 1 && refused(r, NEW, OLD) && r.resolved === NEW);
    // an export of another Figma file with the same node id is no older export of this screen
    const two = tmp("missing-other-file");
    pull(two, { id: "10:1", name: "Tray" }, { at: OLD_AT, file: "Brand", key: "K2" });
    pull(two, { id: "10:1", name: "Tray Panel" }, { at: NEW_AT, file: "Product", key: "K1" });
    const mine = rows(two).find((x) => x.sourceFile === "Product")?.file ?? "";
    fs.rmSync(path.join(two, mine));
    check(`another Figma file's export of the same node id holds no row (got ${JSON.stringify(rows(two).map((x) => x.file))})`, other(two).length === 0 && ids(rows(two)) === "10:1,20:1" && rows(two).every((x) => x.file !== mine));
    // a row with no date cannot be told from an older pull: it goes, as before
    const undated = tmp("missing-undated");
    pull(undated, { id: "10:1", name: "Tray" }, { at: OLD_AT });
    pull(undated, { id: "10:1", name: "Tray Panel" }, { at: NEW_AT });
    for (const rel of ["pages/index.json", "pages/Home/index.json"]) undate(undated, rel);
    fs.rmSync(path.join(undated, NEW));
    const gone = other(undated);
    check(`a row with no date goes with its file, and the pull says that the file on disk may be the older one (got ${JSON.stringify(gone)})`,
      gone.length === 1 && !!gone[0]?.startsWith("UNDATED:") && !!gone[0]?.includes(`${NEW} (on disk: ${OLD})`) && ids(rows(undated)) === "20:1" && other(undated).length === 0);
  }
  { // an earlier walk's layer that a complete walk of its page no longer finds is gone from Figma: nothing to pull again
    const dir = tmp("missing-gone");
    walk(dir, [{ id: "10:1", name: "Tray" }], { at: OLD_AT });
    walk(dir, [{ id: "10:1", name: "Tray Panel" }], { at: NEW_AT });
    fs.rmSync(path.join(dir, "pages/Home/Tray_Panel__10_1.json"));
    check("…a walk of another page keeps its row beside the older file", other(dir).length === 1);
    const home = walk(dir, [{ id: "10:2", name: "Bin" }], { at: LATER }).warnings.filter((w) => w.startsWith("MISSING"));
    check(`…a complete walk of its own page drops it (got ${JSON.stringify([home, ids(rows(dir))])})`, home.length === 0 && ids(rows(dir)) === "10:2,20:1");
  }
  // the screen's only (or newest) export unreadable: a plan that names the node alone is told which file, not "no export"
  for (const [what, spoil] of [["missing", (f: string) => fs.rmSync(f)], ["cut short", (f: string) => fs.writeFileSync(f, "{")], ["a folder", (f: string) => { fs.rmSync(f); fs.mkdirSync(f); }]] as const) {
    const project = tmp("unread-only"), dir = path.join(project, "design", "export");
    pull(dir, { id: "10:1", name: "Tray", ...ZETA }, { at: NEW_AT });
    spoil(path.join(dir, B));
    const r = said(project, B);
    check(`the only export is ${what}: a plan naming the node alone is told the file and to pull again (got ${JSON.stringify(r.byNode)})`,
      r.byNode.file === B && !r.byNode.read && r.byNode.text === `the export index files node 10:1 under design/export/${B}, which is missing or cannot be read, and no other export of it is known — pull the screen again` && !!r.warn?.includes(B));
  }
});

for (const d of made) fs.rmSync(d, { recursive: true, force: true });
report();

#!/usr/bin/env -S bun --no-install --no-env-file
// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// bridge/src/export-reader.ts
import fs3 from "node:fs";
import path2 from "node:path";

// bridge/src/project-layout.ts
import fs from "node:fs";
import path from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path.join(DESIGN_DIR, "target.json");
var MAP_FILE = path.join(DESIGN_DIR, "codeconnect.local.json");
var PLAN_DIR = path.join(DESIGN_DIR, "plan");
var AUDIT_DIR = path.join(DESIGN_DIR, "audit");
var VERIFY_DIR = path.join(DESIGN_DIR, "verify");
var SNAPSHOT_DIR = path.join(DESIGN_DIR, ".sync");
var MERGED_VARIABLES_FILE = "variables.json";
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
var EXPORT_MARKERS = ["pages", "design-system", "design-system.json", MERGED_VARIABLES_FILE, "assets", "libraries"];
function looksLikeExportDir(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
  } catch {
    return false;
  }
  return EXPORT_MARKERS.some((m) => fs.existsSync(path.join(dir, m)));
}

// bridge/src/json-util.ts
function isRecord(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function isStringArray(x) {
  return Array.isArray(x) && x.every((v) => typeof v === "string");
}
function ifDefined(key, v) {
  const o = {};
  if (v !== void 0) o[key] = v;
  return o;
}

// bridge/src/unreadable.ts
function namedLayers(list, max = 5) {
  return list.slice(0, max).map((l) => l.name + " (" + l.id + ")").join(", ") + (list.length > max ? ", \u2026and " + (list.length - max) + " more" : "");
}

// bridge/src/pages-layout.ts
var isObjectLike = (x) => !!x && typeof x === "object";
var samePage = (l, entry) => !!entry.pageId && l.pageId === entry.pageId && (l.page ?? null) === (entry.page ?? null);
var sameFigmaFile = (l, entry) => {
  if (l.sourceFile && entry.sourceFile) {
    return l.sourceFileKey && entry.sourceFileKey ? l.sourceFileKey === entry.sourceFileKey : l.sourceFile === entry.sourceFile;
  }
  if (entry.sourceFile) return !!entry.pageId && l.pageId === entry.pageId;
  return samePage(l, entry);
};
var notSameRow = (entry) => (l) => {
  if (!isObjectLike(l)) return !!l;
  if (l.file === entry.file) return false;
  if (l.id !== entry.id) return true;
  return !sameFigmaFile(l, entry);
};
var sameScreenRow = (older, newer) => isObjectLike(older) && !notSameRow(newer)(older);

// bridge/src/design-system-layout.ts
var DIR = "design-system";
var COMPONENTS_DIR = "components";
var TOKENS = "tokens.json";
var COMPONENTS_LOCAL = "components.local.json";
var COMPONENTS_LIBRARY = "components.library.json";
var HYGIENE = "hygiene.json";
var MANIFEST = "design-system.json";
var STYLE_KIND_ROWS = {
  paint: { kind: "paint", file: "styles.paint.json", key: "stylesPaint" },
  text: { kind: "text", file: "styles.text.json", key: "stylesText" },
  effect: { kind: "effect", file: "styles.effect.json", key: "stylesEffect" },
  grid: { kind: "grid", file: "styles.grid.json", key: "stylesGrid" },
  animation: { kind: "animation", file: "styles.animation.json", key: "stylesAnimation" }
  // local custom animation styles
};
var STYLE_KINDS = Object.values(STYLE_KIND_ROWS);
var DESIGN_SYSTEM_DIR = DIR;
var DESIGN_SYSTEM_FILES = { TOKENS, COMPONENTS_LOCAL, COMPONENTS_LIBRARY, COMPONENTS_DIR, HYGIENE, MANIFEST };
var DESIGN_SYSTEM_FILE_NAMES = [TOKENS, ...STYLE_KINDS.map((row) => row.file), COMPONENTS_LOCAL, COMPONENTS_LIBRARY, HYGIENE, MANIFEST];

// bridge/src/screen-shape.ts
function isIrNode(x) {
  return isRecord(x) && typeof x.id === "string" && typeof x.type === "string" && (x.children === void 0 || Array.isArray(x.children));
}
function isScreenExport(x) {
  return isRecord(x) && Array.isArray(x.nodes) && x.nodes.every(isIrNode);
}
function isLayerFile(x) {
  return isRecord(x) && !Array.isArray(x.nodes) && isIrNode(x.tree);
}
var isScreenDoc = /* @__PURE__ */ Object.assign(
  (x) => isScreenExport(x) || isLayerFile(x) || isIrNode(x),
  { expected: "a screen export: {nodes:[\u2026]} whose every node has a string id and type, a layer file {tree: node}, or a bare node {id, type, \u2026}" }
);

// bridge/src/read-json.ts
import fs2 from "node:fs";

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);
var errCode = (e) => e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : void 0;

// bridge/src/read-json.ts
var anyJson = (_x) => true;
function readFailure(e) {
  const code = e && typeof e === "object" && "code" in e ? e.code : void 0;
  if (code === "ENOENT") return { error: "does not exist", missing: true };
  return {
    error: code === "EISDIR" ? "is a directory, not a file" : code === "EACCES" ? "is not readable (permission denied)" : `could not be read (${String(code || e)})`
  };
}
function readJson(file, guard) {
  let buf;
  try {
    buf = fs2.readFileSync(file);
  } catch (e) {
    return readFailure(e);
  }
  if (buf.length >= 2 && (buf[0] === 255 && buf[1] === 254 || buf[0] === 254 && buf[1] === 255)) {
    return { error: "is UTF-16, not UTF-8 \u2014 re-save it as UTF-8" };
  }
  let raw = buf.toString("utf8");
  if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
  let parsed;
  try {
    const value = JSON.parse(raw);
    parsed = value;
  } catch (e) {
    return { error: `is not valid JSON \u2014 ${errMsg(e)}` };
  }
  if (!guard(parsed)) return { error: `is not ${guard.expected || "the expected kind of document"}` };
  return { doc: parsed };
}
function readJsonOrNull(file, guard) {
  const r = readJson(file, guard);
  return "doc" in r ? r.doc : null;
}

// bridge/src/export-reader.ts
var PAGES = "pages";
var INDEX = "index.json";
function resolveInside(base, rel, within = base) {
  const root = path2.resolve(within), file = path2.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path2.sep) ? file : null;
}
var inside = (root, rel) => typeof rel === "string" && rel && !path2.isAbsolute(rel) ? resolveInside(root, rel) : null;
var relOf = (root, file) => path2.relative(root, file).split(path2.sep).join("/");
var problemOf = (root, file, read) => "error" in read && !read.missing ? { file: relOf(root, file), error: read.error } : null;
var optStr = (x) => x === void 0 || typeof x === "string";
var isIndexRowLike = (x) => isRecord(x) && typeof x.id === "string" && typeof x.name === "string";
var isRowList = (x) => Array.isArray(x) && x.every((r) => r === null || isIndexRowLike(r));
var isFlowLike = (x) => isRecord(x) && typeof x.nodeId === "string" && typeof x.name === "string" && optStr(x.page) && optStr(x.pageId);
var isPagesRootIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && Array.isArray(x.pageDirs) && x.pageDirs.every((d) => isRecord(d) && optStr(d.dir) && optStr(d.index)) && (x.layers === void 0 || isRowList(x.layers)) && optStr(x.exportedAt),
  { expected: "the export's pages/index.json: an object with a `pageDirs` array (and `layers`, when present, an array of {id, name, file})" }
);
var isPageIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && isRowList(x.layers),
  { expected: "a page index (pages/<Page>/index.json): an object with a `layers` array of {id, name, file}" }
);
function screenSiblingFile(screenFile, kind) {
  return screenFile.replace(/\.json$/i, "") + "." + kind + ".json";
}
var rootIndexFile = (exportRoot) => path2.join(exportRoot, PAGES, INDEX);
var hasExportIndex = (exportRoot) => fs3.existsSync(rootIndexFile(exportRoot));
function pagesRootOfScreen(screenFile) {
  const pages = path2.dirname(path2.dirname(path2.resolve(screenFile)));
  return path2.basename(pages) === PAGES ? path2.dirname(pages) : null;
}
function pulledLater(a, b) {
  const when = (x) => {
    const t = Date.parse(x.at ?? "");
    return Number.isNaN(t) ? x.written : t;
  };
  return a.written >= 0 && b.written >= 0 && when(a) !== when(b) ? when(a) > when(b) : a.written > b.written;
}
var pageKey = (pageId, page) => typeof pageId === "string" && pageId ? "id:" + pageId : "name:" + (typeof page === "string" && page ? page : "(no page)");
function pageIndexFiles(root, pageDirs) {
  const files = [];
  const add = (f) => {
    if (f !== null && !files.includes(path2.resolve(f))) files.push(path2.resolve(f));
  };
  const ofDir = (dir) => dir && !/[\\/]/.test(dir) && dir !== ".." && dir !== "." ? path2.join(root, PAGES, dir, INDEX) : null;
  for (const pd of pageDirs) add(pd.index ? inside(root, pd.index) : ofDir(pd.dir));
  let dirs = [];
  try {
    dirs = fs3.readdirSync(path2.join(root, PAGES), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
  }
  for (const d of dirs) add(ofDir(d));
  return files;
}
function readExportIndex(exportRoot) {
  const root = exportRoot;
  const rootFile = rootIndexFile(root);
  const read = readJson(rootFile, isPagesRootIndex);
  const rootDoc = "doc" in read ? read.doc : null;
  const problems = [];
  const rootProblem = problemOf(root, rootFile, read);
  if (rootProblem) problems.push(rootProblem);
  const rows = [];
  const byId = /* @__PURE__ */ new Map();
  const files = /* @__PURE__ */ new Set();
  const fromRoot = /* @__PURE__ */ new Set();
  const leftOut = [];
  const overRoot = /* @__PURE__ */ new Set();
  const written = /* @__PURE__ */ new Map();
  const writtenAt = (row) => {
    let t = written.get(row);
    if (t === void 0) {
      const f = inside(root, row.file);
      try {
        t = f === null ? -1 : fs3.statSync(f).mtimeMs;
      } catch {
        t = -1;
      }
      written.set(row, t);
    }
    return t;
  };
  const hasFile = (row) => {
    const file = row.file;
    return typeof file === "string" && file !== "";
  };
  const probeOf = (row) => hasFile(row) ? row : { ...row, file: "\0no file " + rows.length };
  const sameScreen = (older, newer) => hasFile(older) && older.file === newer.file || sameScreenRow(probeOf(older), newer);
  const keep = (row, isRoot) => {
    rows.push(row);
    const bucket = byId.get(row.id);
    if (bucket) bucket.push(row);
    else byId.set(row.id, [row]);
    if (hasFile(row)) files.add(row.file);
    if (isRoot) fromRoot.add(row);
  };
  const rootStamp = rootDoc?.exportedAt || void 0;
  const exportedAtOf = (row) => typeof row.exportedAt === "string" && row.exportedAt || (fromRoot.has(row) ? rootStamp : void 0);
  const dateOf = (row) => Date.parse(exportedAtOf(row) ?? "");
  const datedAfter = (a, b) => !Number.isNaN(dateOf(a)) && !(dateOf(b) >= dateOf(a));
  const readable = (row) => {
    const f = inside(root, row.file);
    return f !== null && "doc" in readJson(f, isScreenDoc);
  };
  const take = (row, isRoot) => {
    const candidates = [...byId.get(row.id) ?? [], ...hasFile(row) && files.has(row.file) ? rows.filter((k) => k.file === row.file && k.id !== row.id) : []];
    if (isRoot) {
      if (!candidates.some((k) => sameScreen(row, k))) keep(row, true);
      return;
    }
    const newer = (k) => fromRoot.has(k) || overRoot.has(k) ? datedAfter(row, k) && readable(row) : pulledLater({ at: exportedAtOf(row), written: writtenAt(row) }, { at: exportedAtOf(k), written: writtenAt(k) });
    const conflicts = candidates.filter((k) => newer(k) ? sameScreen(k, row) : sameScreen(row, k));
    if (!conflicts.length) {
      keep(row, false);
      return;
    }
    if (conflicts.some((k) => !newer(k))) {
      if (hasFile(row)) leftOut.push(row);
      return;
    }
    const at = Math.min(...conflicts.map((k) => rows.indexOf(k)));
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
  const flowsByPage = /* @__PURE__ */ new Map();
  const rootFlows = Array.isArray(rootDoc?.flows) ? rootDoc.flows.filter(isFlowLike) : [];
  for (const fl of rootFlows) {
    const k = pageKey(fl.pageId, fl.page);
    const list = flowsByPage.get(k);
    if (list) list.push(fl);
    else flowsByPage.set(k, [fl]);
  }
  const fromRootFlows = new Set(flowsByPage.keys());
  const walkOf = (w) => ({
    at: typeof w.exportedAt === "string" ? Date.parse(w.exportedAt) : NaN,
    source: { ...typeof w.sourceFile === "string" ? { sourceFile: w.sourceFile } : {}, ...typeof w.sourceFileKey === "string" ? { sourceFileKey: w.sourceFileKey } : {} }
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
    const walk2 = walkOf(isRecord(page.doc.walk) ? page.doc.walk : {}), had = flowsFrom.get(k);
    const id = { page: typeof page.doc.page === "string" ? page.doc.page : null, pageId: typeof page.doc.pageId === "string" ? page.doc.pageId : null };
    if (had && !(walk2.at > had.at && sameFigmaFile({ ...id, ...had.source }, { ...id, ...walk2.source }))) continue;
    flowsByPage.set(k, page.doc.flows.filter(isFlowLike));
    flowsFrom.set(k, walk2);
    fromRootFlows.delete(k);
  }
  if (!pageIndexFlows) {
    const walked = /* @__PURE__ */ new Set();
    const settings = Array.isArray(rootDoc?.pageSettings) ? rootDoc.pageSettings : [];
    for (const s of settings) if (isRecord(s) && (s.exportedAt === void 0 || s.exportedAt === rootDoc?.exportedAt)) walked.add(pageKey(s.pageId, s.page));
    const names = /* @__PURE__ */ new Set();
    if (typeof rootDoc?.page === "string" && rootDoc.page) names.add(rootDoc.page);
    const pages = Array.isArray(rootDoc?.pages) ? rootDoc.pages : [];
    for (const p of pages) if (typeof p === "string" && p) names.add(p);
    const covered = (pd) => walked.size ? walked.has(pageKey(pd.pageId, pd.page)) : names.size ? typeof pd.page === "string" && names.has(pd.page) : true;
    for (const pd of rootDoc?.pageDirs ?? []) {
      const k = pageKey(pd.pageId, pd.page);
      if (!flowsByPage.has(k) && covered(pd)) flowsByPage.set(k, []);
    }
  }
  const flowsKnown = (row) => flowsByPage.has(pageKey(row.pageId, row.page));
  const unknownPages = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const k = pageKey(row.pageId, row.page);
    if (flowsByPage.has(k) || unknownPages.has(k)) continue;
    const p = {};
    if (typeof row.page === "string" && row.page) p.page = row.page;
    if (typeof row.pageId === "string" && row.pageId) p.pageId = row.pageId;
    unknownPages.set(k, p);
  }
  const flows = [...rootFlows.filter((fl) => fromRootFlows.has(pageKey(fl.pageId, fl.page))), ...[...flowsByPage].filter(([k]) => !fromRootFlows.has(k)).flatMap(([, list]) => list)];
  const label = (v) => typeof v === "string" && v ? v : void 0;
  const rootLabel = rootDoc ? label(rootDoc.file) ?? label(rootDoc.sourceFile) : void 0;
  const newerLeftOutOf = (row) => {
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
    leftOut
  };
}
function olderThanIndexed(file) {
  try {
    const root = pagesRootOfScreen(file);
    if (root === null) return null;
    const read = readJson(file, isScreenDoc);
    if (!("doc" in read)) return null;
    const doc = read.doc;
    if (!isRecord(doc)) return null;
    const rel = path2.relative(root, path2.resolve(file)).split(path2.sep).join("/");
    const ix = readExportIndex(root);
    const all = [...ix.rows, ...ix.leftOut];
    const own = all.find((r) => r.file === rel);
    const text = (v) => typeof v === "string" && v ? v : void 0;
    const first = Array.isArray(doc.nodes) ? doc.nodes[0] : void 0;
    const id = own?.id ?? text(doc.nodeId) ?? (isRecord(first) ? text(first.id) : void 0) ?? text(doc.id);
    if (id === void 0) return null;
    const at = Date.parse(text(doc.exportedAt) ?? (own ? ix.exportedAtOf(own) : void 0) ?? "");
    const source = { sourceFile: text(doc.sourceFile) ?? own?.sourceFile, sourceFileKey: text(doc.sourceFileKey) ?? own?.sourceFileKey };
    const otherFile = (r) => !!source.sourceFile && !!r.sourceFile && (source.sourceFileKey && r.sourceFileKey ? source.sourceFileKey !== r.sourceFileKey : source.sourceFile !== r.sourceFile);
    const newer = all.filter((r) => r.id === id && typeof r.file === "string" && r.file !== "" && r.file !== rel && !otherFile(r)).map((r) => ({ r, t: Date.parse(ix.exportedAtOf(r) ?? "") })).filter((x) => !Number.isNaN(x.t) && !(at >= x.t)).sort((a, b) => b.t - a.t)[0];
    if (!newer) return null;
    const f = inside(root, newer.r.file);
    const there = f === null ? { error: "its path leads outside the export" } : readJson(f, isScreenDoc);
    if ("doc" in there) return null;
    return `a newer export of this screen is indexed, ${newer.r.file} (pulled ${ix.exportedAtOf(newer.r)}), but that file ${"missing" in there && there.missing ? "is missing" : `cannot be read (${there.error})`}; ${rel} is an older design: pull the screen again (\`dtwin pull --node ${id.includes(";") ? `"${id}"` : id}\`) before using it`;
  } catch {
    return null;
  }
}

// design-to-code/design-diff.ts
import fs7 from "node:fs";
import path5 from "node:path";

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function bag(o) {
  const u = o;
  return u;
}

// design-to-code/doc-guards.ts
function optArrayOf(x, each) {
  return x === void 0 || Array.isArray(x) && x.every(each);
}
var optObj = (x) => x === void 0 || isJsonObject(x);
var optStr2 = (x) => x === void 0 || typeof x === "string";
var anyObject = (x) => isJsonObject(x);
function isVariable(x) {
  return isJsonObject(x) && typeof x.name === "string" && typeof x.type === "string" && isJsonObject(x.values) && optStr2(x.collection) && optArrayOf(x.extensions, anyObject);
}
function isVariableCollection(x) {
  return isJsonObject(x) && typeof x.name === "string" && isStringArray(x.modes);
}
function isTokensDoc(x) {
  return isJsonObject(x) && optArrayOf(x.variables, isVariable) && optArrayOf(x.collections, isVariableCollection) && optArrayOf(x._slices, anyObject) && optArrayOf(x._conflicts, anyObject) && (x.hygiene === void 0 || isStringArray(x.hygiene));
}
isTokensDoc.expected = "a token catalog: an object whose `variables` (each {name, type, values}) and `collections` (each {name, modes[]}), when present, are arrays";
function isCatalogComponent(x) {
  return isJsonObject(x) && typeof x.name === "string" && optStr2(x.key) && optStr2(x.id) && optObj(x.props) && optArrayOf(x.variants, anyObject);
}
function isComponentsCatalog(x) {
  return isJsonObject(x) && Array.isArray(x.components) && x.components.every(isCatalogComponent);
}
isComponentsCatalog.expected = "a component catalog: an object with a `components` array of {name, type, key?, id?, props?}";
function isComponentDetailFile(x) {
  return isJsonObject(x) && typeof x.name === "string" && optArrayOf(x.variants, anyObject) && optObj(x.node);
}
isComponentDetailFile.expected = "a component detail file: an object with a `name` and `variants[]` or `node`";
function isTextStylesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.styles) && x.styles.every((s) => isJsonObject(s) && typeof s.name === "string");
}
isTextStylesDoc.expected = "a text-style sheet: an object with a `styles` array of {name, \u2026}";
function isEffectStylesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.styles) && x.styles.every((s) => isJsonObject(s) && typeof s.name === "string" && (s.effects === void 0 || Array.isArray(s.effects)));
}
isEffectStylesDoc.expected = "an effect-style sheet: an object with a `styles` array of {name, effects?: [\u2026]}";
function isScreenAssetsDoc(x) {
  return isJsonObject(x) && optArrayOf(x.heavy, (h) => isJsonObject(h) && typeof h.file === "string" && typeof h.bytes === "number" && (h.paths === void 0 || typeof h.paths === "number") && (h.embeddedRaster === void 0 || typeof h.embeddedRaster === "number")) && optArrayOf(x.files, (f) => isJsonObject(f) && typeof f.file === "string" && optStr2(f.node));
}
isScreenAssetsDoc.expected = "a screen asset manifest: an object whose `heavy` ({file, bytes}) and `files` ({file, node?}), when present, are arrays";
function isLibrariesIndex(x) {
  return isJsonObject(x) && Array.isArray(x.libraries) && x.libraries.every((r) => isJsonObject(r) && typeof r.dir === "string" && optStr2(r.libraryName) && (r.collectionKeys === void 0 || isStringArray(r.collectionKeys)));
}
isLibrariesIndex.expected = "a library index: an object with a `libraries` array of {dir, libraryName?, collectionKeys?}";
var SEVERITIES = ["blocker", "warning", "info"];
function isAuditOverridesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.overrides) && x.overrides.every((o) => isJsonObject(o) && typeof o.code === "string" && typeof o.severity === "string" && SEVERITIES.includes(o.severity) && typeof o.reason === "string" && o.reason.trim() !== "" && ["nodeId", "token", "component", "collection", "mode", "category", "state", "screen", "decidedBy", "decidedAt"].every((k) => optStr2(o[k])));
}
isAuditOverridesDoc.expected = "an audit overrides file: { overrides: [{ code, severity: blocker|warning|info, reason (non-empty), nodeId?, token?, component?, collection?, mode?, category?, state?, screen?, decidedBy?, decidedAt? }] }";
function isAuditReport(x) {
  return isJsonObject(x) && isJsonObject(x.summary) && Array.isArray(x.findings) && x.findings.every((f) => isJsonObject(f) && typeof f.severity === "string" && typeof f.code === "string");
}
isAuditReport.expected = "an audit report (written by the audit script's --out): an object with `summary` and a `findings` array of {severity, code, message}";
function isProposal(x) {
  return isJsonObject(x) && typeof x.name === "string";
}
function isProposalList(x) {
  return Array.isArray(x) && x.every(isProposal);
}
isProposalList.expected = "a list of component proposals: an array of {name, catalog, confirmed, \u2026}";
function isEmulation(x) {
  return isJsonObject(x) && Object.entries(x).every(([k, v]) => k === "colorScheme" && v === "dark" || k === "mobile" && v === true);
}
function isVerifyExpectation(x) {
  return isJsonObject(x) && isJsonObject(x.frame) && Array.isArray(x.nodes) && x.nodes.every((n) => isJsonObject(n) && typeof n.nodeId === "string") && optArrayOf(x.instances, anyObject) && optArrayOf(x.interactions, anyObject) && optArrayOf(x.notComparable, anyObject) && optArrayOf(x.frames, anyObject) && (x.emulate === void 0 || isEmulation(x.emulate));
}
isVerifyExpectation.expected = 'a verify expectation (the verify-screen script\'s --expect output): an object with `frame`, a `nodes` array of {nodeId, \u2026} and, for a flow, a `frames` array (`emulate`, when present, is {colorScheme: "dark", mobile: true} or one of the two)';
var isNameVersion = (x) => isJsonObject(x) && typeof x.version === "string" && (typeof x.package === "string" || typeof x.name === "string");
function isProbeIdentity(x) {
  return isJsonObject(x) && typeof x.name === "string" && (x.version === null || typeof x.version === "string") && typeof x.sha256 === "string" && isNameVersion(x.playwright) && isNameVersion(x.browser);
}
function isBuildIdentity(x) {
  return isJsonObject(x) && typeof x.url === "string" && (x.mode === "vite-dev" || x.mode === "static" || x.mode === "unknown") && typeof x.assets === "number" && typeof x.assetsSha256 === "string" && (x.unhashed === void 0 || typeof x.unhashed === "number") && (x.gitHead === null || typeof x.gitHead === "string") && (x.gitDirty === null || typeof x.gitDirty === "boolean");
}
var isProbeFrame = (x) => isJsonObject(x) && typeof x.nodeId === "string" && typeof x.selector === "string" && typeof x.via === "string" && isJsonObject(x.rect);
var isCountMap = (x) => isJsonObject(x) && Object.values(x).every((v) => typeof v === "number");
var isNavigation = (x) => isJsonObject(x) && Array.isArray(x.events) && typeof x.afterInitialLoad === "number" && typeof x.reruns === "number";
var isTagsNotInExpectation = (x) => isJsonObject(x) && typeof x.count === "number" && Array.isArray(x.ids) && x.ids.every((r) => isJsonObject(r) && typeof r.id === "string" && typeof r.elements === "number");
var isReasonMap = (x) => isJsonObject(x) && Object.values(x).every((v) => typeof v === "string");
var isNum = (x) => typeof x === "number" && Number.isFinite(x);
function isProbeReach(x) {
  return isJsonObject(x) && Array.isArray(x.steps) && x.steps.every(isJsonObject) && typeof x.sha256 === "string" && typeof x.source === "string" && typeof x.url === "string";
}
function isPageOverflow(x) {
  return isJsonObject(x) && isJsonObject(x.viewport) && isNum(x.viewport.w) && isNum(x.viewport.h) && isNum(x.scrollWidth) && isNum(x.clientWidth) && typeof x.overflowX === "string" && typeof x.scrollable === "boolean" && Array.isArray(x.offenders) && x.offenders.every((o) => isJsonObject(o) && typeof o.path === "string" && (o.dt === null || typeof o.dt === "string") && isNum(o.right)) && optStr2(x.compatMode);
}
var BEHAVIOUR_STATUSES = ["pass", "fail", "warn", "not-run", "unsupported"];
var isBehaviourStatus = (x) => typeof x === "string" && BEHAVIOUR_STATUSES.some((s) => s === x);
function isBehaviourCheck(x) {
  return isJsonObject(x) && typeof x.id === "string" && isBehaviourStatus(x.status) && typeof x.detail === "string";
}
function isMeasuredBehaviour(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? Array.isArray(x.checks) && x.checks.every(isBehaviourCheck) : typeof x.why === "string");
}
function isMeasuredVisual(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? isNum(x.differingPct) && isNum(x.shiftTolerantPct) && Array.isArray(x.regions) : typeof x.why === "string");
}
var MEASURED_EXTRAS = [
  ["probe", isProbeIdentity, "the shipped probe's identity {name, version, sha256, playwright:{package, version}, browser:{name, version}} \u2014 read as probe: unknown"],
  ["frame", isProbeFrame, "a probe frame {nodeId, selector, via, rect}"],
  ["frames", (x) => Array.isArray(x) && x.every(isProbeFrame), "a list of probe frames {nodeId, selector, via, rect}"],
  ["navigation", isNavigation, "a navigation log {events[], afterInitialLoad, reruns}"],
  ["matchedByCensus", isCountMap, "a {rule: count} map"],
  ["notMeasured", Array.isArray, "a list \u2014 the probe's reasons for unmatched nodes are not used"],
  // the run it belongs to and the build it was served
  ["runId", (x) => typeof x === "string" && x !== "", "a run id (string) \u2014 the measurement is tied to no verify run"],
  ["build", isBuildIdentity, "a build identity {url, mode: vite-dev|static|unknown, assets, assetsSha256, gitHead, gitDirty} \u2014 read as build: unknown"],
  ["code", isMeasuredCode, "the measured code {root, plans, frames, files: {path: hash}, changed?: [path]} \u2014 read as no code recorded"],
  // the shipped probe's foreign tags
  ["tagsNotInExpectation", isTagsNotInExpectation, "a foreign-tag list {count, ids: [{id, elements}]}"],
  // the steps replayed, the page's overflow, the behaviour/a11y block
  ["reach", isProbeReach, "the probe's steps {steps[], sha256, source, url}"],
  ["page", isPageOverflow, "a page overflow {viewport:{w,h}, scrollWidth, clientWidth, overflowX, scrollable, offenders[]} \u2014 page overflow not measured"],
  ["behaviour", isMeasuredBehaviour, "a behaviour block {version: 1, ran: true, checks: [{id, status: pass|fail|warn|not-run|unsupported, detail}], \u2026} or {version: 1, ran: false, why} \u2014 behaviour/a11y not reported"],
  // how it was measured: a malformed one no longer matches an expectation that asks for dark mode or touch
  ["emulate", isEmulation, 'how the page was measured {colorScheme: "dark", mobile: true} \u2014 read as light, with a mouse'],
  // the visual diff (informational)
  ["visual", isMeasuredVisual, "a visual block {version: 1, ran: true, differingPct, shiftTolerantPct, regions: [\u2026], \u2026} or {version: 1, ran: false, why} \u2014 the visual diff not reported"]
];
function isMeasuredCore(x) {
  return isJsonObject(x) && optArrayOf(x.nodes, (n) => isJsonObject(n) && typeof n.nodeId === "string") && optArrayOf(x.components, anyObject) && optArrayOf(x.interactions, anyObject) && (x.artifacts === void 0 || Array.isArray(x.artifacts)) && optStr2(x.mode) && optStr2(x.expectationSha256);
}
function isVerifyMeasured(x) {
  return isMeasuredCore(x) && MEASURED_EXTRAS.every(([k, ok2]) => x[k] === void 0 || ok2(x[k])) && (x.nodes === void 0 || Array.isArray(x.nodes) && x.nodes.every((n) => !isJsonObject(n) || n.unmeasured === void 0 || isReasonMap(n.unmeasured)));
}
isVerifyMeasured.expected = "probe measurements: an object whose `nodes` (each {nodeId, styles}), `components`, `interactions` and `artifacts`, when present, are arrays";
function isEvidence(x) {
  return isJsonObject(x) && typeof x.nodeId === "string";
}
function isInteractionEvidenceList(x) {
  return Array.isArray(x) && x.every(isEvidence);
}
isInteractionEvidenceList.expected = "interaction evidence: a JSON array of {nodeId, trigger, ok, selector, selectorCount, detail}";
function isMeasuredComponentList(x) {
  return Array.isArray(x) && x.every((c) => isJsonObject(c) && optStr2(c.setName) && optStr2(c.name) && optStr2(c.nodeId) && (c.present === void 0 || typeof c.present === "boolean"));
}
isMeasuredComponentList.expected = "component evidence: a JSON array of {setName|nodeId, present: true|false}";
function isVerifyReport(x) {
  return isJsonObject(x) && optStr2(x.schema) && optStr2(x.verdict) && optStr2(x.screen) && optStr2(x.nodeId) && optStr2(x.headline) && (x.why === void 0 || isStringArray(x.why)) && (x.integrity === void 0 || isStringArray(x.integrity)) && optArrayOf(x.deltas, anyObject) && optObj(x.inputs);
}
isVerifyReport.expected = "a verify report (the verify-screen script's --compare output): an object with `verdict`, `why[]`, `deltas[]`, `inputs`";
var PLAN_ARRAYS = ["files", "tokens", "components", "hidden", "anchorsSuggested", "deviations", "allowedLiterals", "waivers", "descopes"];
var PLAN_OBJECTS = ["anchors", "verification", "counts"];
var PLAN_STRINGS = ["schema", "screen", "screenName", "nodeId", "route", "file", "exportedAt", "status"];
function planProblem(x) {
  if (!isJsonObject(x)) return "is not a plan (the file holds " + (Array.isArray(x) ? "an array" : x === null ? "null" : typeof x) + ", not an object)";
  for (const k of PLAN_ARRAYS) if (x[k] !== void 0 && !Array.isArray(x[k])) return `is not a valid plan: \`${k}\` must be an array`;
  for (const k of PLAN_OBJECTS) if (x[k] !== void 0 && !isJsonObject(x[k])) return `is not a valid plan: \`${k}\` must be an object`;
  for (const k of PLAN_STRINGS) if (x[k] !== void 0 && x[k] !== null && typeof x[k] !== "string") return `is not a valid plan: \`${k}\` must be a string`;
  if (x.files !== void 0 && !isStringArray(x.files)) return "is not a valid plan: `files` must be an array of paths (strings)";
  for (const k of ["tokens", "components", "allowedLiterals", "deviations", "hidden", "anchorsSuggested", "waivers", "descopes"]) {
    const list = x[k];
    if (Array.isArray(list) && !list.every(isJsonObject)) return `is not a valid plan: every \`${k}\` entry must be an object`;
  }
  if (Array.isArray(x.tokens) && !x.tokens.every((t) => isJsonObject(t) && (t.figmaName === null || optStr2(t.figmaName)))) return "is not a valid plan: a `tokens` row's `figmaName` must be a string";
  if (Array.isArray(x.components) && !x.components.every((c) => isJsonObject(c) && typeof c.name === "string")) return "is not a valid plan: every `components` row needs its `name`";
  if (isJsonObject(x.anchors) && !Object.values(x.anchors).every(isJsonObject)) return "is not a valid plan: every `anchors` entry must be an object";
  if (x.auditGate !== void 0 && x.auditGate !== null && !isJsonObject(x.auditGate)) return "is not a valid plan: `auditGate` must be an object or null";
  if (x.target !== void 0 && x.target !== null && typeof x.target !== "string" && !isJsonObject(x.target)) return "is not a valid plan: `target` must be a profile name, an object or null";
  if (x.tagging !== void 0 && x.tagging !== null && !(isJsonObject(x.tagging) && (x.tagging.off === void 0 || typeof x.tagging.off === "boolean") && optStr2(x.tagging.reason))) return 'is not a valid plan: `tagging` must be {"off": true, "reason": "\u2026"}';
  if (Array.isArray(x.tokens) && !x.tokens.every((t) => isJsonObject(t) && optStr2(t.acknowledged))) return "is not a valid plan: a `tokens` row's `acknowledged` must be a string (the reason)";
  if (isJsonObject(x.verification) && x.verification.hook !== void 0 && !isJsonObject(x.verification.hook)) return "is not a valid plan: `verification.hook` must be an object";
  if (isJsonObject(x.verification) && x.verification.recorded !== void 0 && !isJsonObject(x.verification.recorded)) return "is not a valid plan: `verification.recorded` must be an object";
  for (const k of ["navigate", "interactions"]) if (x[k] !== void 0 && !Array.isArray(x[k])) return `is not a valid plan: \`${k}\` must be an array`;
  return null;
}
function isPlan(x) {
  return planProblem(x) === null;
}
isPlan.expected = "a plan (started by the plan-skeleton script): an object whose files/tokens/components/deviations are arrays of objects and whose anchors/verification are objects";
var recIsCount = (x) => typeof x === "number" && Number.isFinite(x);
var recIsStr = (v) => typeof v === "string";
var recNeed = (ok2) => ({ need: true, ok: ok2 });
var recOpt = (ok2) => ({ need: false, ok: ok2 });
var RECORD_COUNTS = Object.fromEntries(["high", "medium", "low", "accepted", "notMeasured", "inferred"].map((k) => [k, recNeed(recIsCount)]));
var RECORD_DELTA = { nodeId: recNeed(recIsStr), field: recNeed(recIsStr), severity: recNeed((v) => v === "high" || v === "medium"), expected: recOpt(() => true), actual: recOpt(() => true) };
var RECORD_A11Y = { tool: recNeed(recIsStr), violations: recNeed(recIsCount), warnings: recNeed(recIsCount), report: recNeed(recIsStr) };
var RECORD_FIELDS = {
  schema: recNeed((v) => v === PLAN_VERIFICATION_RECORD_SCHEMA),
  by: recNeed(recIsStr),
  at: recNeed(recIsStr),
  report: recNeed(recIsStr),
  reportSha256: recNeed(recIsStr),
  verdict: recNeed(recIsStr),
  headline: recNeed(recIsStr),
  behaviourHeadline: recOpt(recIsStr),
  counts: recNeed(isJsonObject),
  mode: recNeed((v) => v === "rendered" || v === "static-only"),
  reason: recOpt(recIsStr),
  renderer: recOpt(recIsStr),
  artifacts: recNeed(isStringArray),
  deltas: recNeed(Array.isArray),
  a11y: recOpt(isJsonObject)
};
var RECORD_KEYS = Object.keys(RECORD_FIELDS);
var reqStr = (v) => typeof v === "string" && v.trim() !== "";
function isPlanWaiver(x) {
  return isJsonObject(x) && reqStr(x.nodeId) && reqStr(x.field) && x.designed !== void 0 && x.built !== void 0 && reqStr(x.exportContentSha256) && reqStr(x.reason) && reqStr(x.decidedBy) && reqStr(x.decidedAt) && (x.tolerance === void 0 || typeof x.tolerance === "number" && x.tolerance >= 0) && optStr2(x.cause);
}
isPlanWaiver.expected = "a plan waiver {nodeId, field, designed, built, exportContentSha256, reason, decidedBy, decidedAt, tolerance?, cause?}";
function isPlanDescope(x) {
  return isJsonObject(x) && reqStr(x.nodeId) && reqStr(x.trigger) && optStr2(x.destinationId) && reqStr(x.exportContentSha256) && reqStr(x.reason) && reqStr(x.decidedBy) && reqStr(x.decidedAt);
}
isPlanDescope.expected = "a plan descope {nodeId, trigger, destinationId?, exportContentSha256, reason, decidedBy, decidedAt}";
function isStringRecord(x) {
  return isJsonObject(x) && Object.values(x).every((v) => typeof v === "string");
}
isStringRecord.expected = "an object of strings";

// design-to-code/map-util.ts
function getOrInit(m, k, init) {
  const have = m.get(k);
  if (have !== void 0) return have;
  const made = init();
  m.set(k, made);
  return made;
}

// design-to-code/token-naming.ts
var KEY_TAG_LEN = 8;
var SUFFIX_SEP = { css: "-", native: "_" };
var CSS_IDENT = "\\u{c0}-\\u{d6}\\u{d8}-\\u{f6}\\u{f8}-\\u{37d}\\u{37f}-\\u{1fff}\\u{2070}-\\u{218f}\\u{2c00}-\\u{2fef}\\u{3001}-\\u{d7ff}\\u{f900}-\\u{fdcf}\\u{fdf0}-\\u{fffd}\\u{10000}-\\u{10ffff}";
var LETTER = `(?![\\p{Extended_Pictographic}\\p{Default_Ignorable_Code_Point}])(?=[${CSS_IDENT}])[\\p{L}\\p{N}]`;
var MARK = `(?!\\p{Default_Ignorable_Code_Point})(?=[${CSS_IDENT}])[\\p{Mn}\\p{Mc}]`;
var UNITS = new RegExp(`((?:[A-Za-z0-9]|${LETTER})(?:${MARK})*(?:[\\u200c\\u200d](?=${LETTER}))?)|[\\s\\S]`, "gu");
var HAS_LETTER = new RegExp(`[A-Za-z0-9]|${LETTER}`, "u");
var LATIN = new Map(Object.entries({
  \u00DF: "ss",
  \u00E6: "ae",
  \u0153: "oe",
  \u00F8: "o",
  \u0142: "l",
  \u0111: "d",
  \u00F0: "d",
  \u00FE: "th",
  \u0131: "i",
  \u014B: "ng",
  \u0127: "h",
  \u0167: "t",
  \u0259: "e",
  "\u02BB": "",
  "\u02BC": "",
  "\xB7": "",
  \u0430: "a",
  \u0431: "b",
  \u0432: "v",
  \u0433: "g",
  \u0434: "d",
  \u0435: "e",
  \u0451: "yo",
  \u0436: "zh",
  \u0437: "z",
  \u0438: "i",
  \u0439: "y",
  \u043A: "k",
  \u043B: "l",
  \u043C: "m",
  \u043D: "n",
  \u043E: "o",
  \u043F: "p",
  \u0440: "r",
  \u0441: "s",
  \u0442: "t",
  \u0443: "u",
  \u0444: "f",
  \u0445: "kh",
  \u0446: "ts",
  \u0447: "ch",
  \u0448: "sh",
  \u0449: "shch",
  \u044A: "",
  \u044B: "y",
  \u044C: "",
  \u044D: "e",
  \u044E: "yu",
  \u044F: "ya",
  \u0456: "i",
  \u0457: "yi",
  \u0454: "ye",
  \u0491: "g",
  \u045E: "u",
  \u0452: "dj",
  \u0458: "j",
  \u0459: "lj",
  \u045A: "nj",
  \u045B: "c",
  \u045F: "dz",
  \u0455: "dz",
  \u04D9: "a",
  \u0493: "g",
  \u049B: "q",
  \u04A3: "ng",
  \u04E9: "o",
  \u04B1: "u",
  \u04AF: "u",
  \u04BB: "h"
}));
var TW_NAMESPACE = { color: "color", dimension: "spacing", radius: "radius", fontSize: "text", fontFamily: "font" };
var RESERVED = new Set("default,class,object,in,is,as,do,if,else,for,while,return,var,val,let,func,fun,import,package,switch,case,break,continue,true,false,null,nil,self,super,this,new,static,final,const,enum,struct,extension,protocol,init,internal,public,private,open,operator,typealias,interface,when,try,catch,throw,void,with,get,set,dynamic,external,factory,mixin,part,required,show,hide,on,type,function,delete,export,yield,await,async,inout,repeat,guard,defer,where,any,some,lerp,copyWith,hashCode,toString,description,typeof,assert,extends,finally,rethrow,runtimeType,noSuchMethod,double,bool,lerpDouble,associatedtype,deinit,fallthrough,fileprivate,precedencegroup,rethrows,subscript,throws".split(","));
var CATEGORY_PREFIXES = [.../* @__PURE__ */ new Set([
  ...Object.values(TW_NAMESPACE),
  "colors",
  "space",
  "rounded",
  "font-size",
  "font-weight",
  "leading",
  "tracking",
  "shadow",
  "bg",
  "border",
  "fill",
  "stroke",
  "ring",
  "outline",
  "gap",
  "gap-x",
  "gap-y",
  "p",
  "px",
  "py",
  "pt",
  "pr",
  "pb",
  "pl",
  "m",
  "mx",
  "my",
  "mt",
  "mr",
  "mb",
  "ml",
  "w",
  "h",
  "size",
  "inset",
  "top",
  "left",
  "right",
  "bottom"
])].sort((a, b) => b.length - a.length);
var CATEGORY = new RegExp(`^(${CATEGORY_PREFIXES.join("|")})-`);
var KEY_TAG = new RegExp(`[${Object.values(SUFFIX_SEP).join("")}][0-9a-f]{${KEY_TAG_LEN}}$`);
var NAME_CHAR = String.raw`[\w\u0080-\uffff-]`;
var CUSTOM_PROPERTY = `--${NAME_CHAR}+`;
var VAR_WITH_FALLBACK = new RegExp(String.raw`var\(\s*(${CUSTOM_PROPERTY})\s*,[^)]*\)`, "g");
var VAR_CALL = new RegExp(String.raw`^var\((${CUSTOM_PROPERTY})\)$`);
var V4_PROPERTY = new RegExp(String.raw`^[a-z-]+-\((${CUSTOM_PROPERTY})\)$`);

// design-to-code/color.ts
var HEX = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
function normHex(v) {
  if (typeof v !== "string") return null;
  const g = HEX.exec(v.trim())?.[1];
  if (g === void 0) return null;
  const h = g.toLowerCase();
  return "#" + (h.length <= 4 ? h.split("").map((c) => c + c).join("") : h);
}
function colorKey(v) {
  const h = normHex(v);
  return h === null ? null : h.length === 7 ? h + "ff" : h;
}
function parseHex(v) {
  const k = colorKey(v);
  if (k === null) return null;
  const n = (i) => parseInt(k.slice(i, i + 2), 16);
  return { r: n(1), g: n(3), b: n(5), a: n(7) / 255 };
}
var NUM = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?";
var PCT = `${NUM}%`;
var CH = `${NUM}%?`;
var CH_OR_NONE = `(?:${CH}|none)`;
var legacy = (ch) => `\\(\\s*(${ch})\\s*,\\s*(${ch})\\s*,\\s*(${ch})\\s*(?:,\\s*(${CH})\\s*)?\\)`;
var RGB_LEGACY = new RegExp(`^rgba?(?:${legacy(PCT)}|${legacy(NUM)})$`);
var RGB_MODERN = new RegExp(`^rgba?\\(\\s*(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var HUE = `${NUM}(?:deg|grad|rad|turn)?`;
var HSL_LEGACY = new RegExp(`^hsla?\\(\\s*(${HUE})\\s*,\\s*(${PCT})\\s*,\\s*(${PCT})\\s*(?:,\\s*(${CH})\\s*)?\\)$`);
var HSL_MODERN = new RegExp(`^hsla?\\(\\s*(${HUE}|none)\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var ok = (name, third) => new RegExp(`^${name}\\(\\s*(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s+(${third})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var OKLAB = ok("oklab", CH_OR_NONE);
var OKLCH = ok("oklch", `${HUE}|none`);
var SRGB = new RegExp(`^color\\(\\s*srgb\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var DEGREES = [["deg", 1], ["grad", 0.9], ["rad", 180 / Math.PI], ["turn", 360]];
function compositeOver(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
  };
}

// design-to-code/variable-resolve.ts
function extensionOverrides(v) {
  const out = [];
  for (const extension of v.extensions || []) {
    for (const mode of extension.overrides || []) {
      const value = (extension.values || {})[mode];
      if (value !== void 0) out.push({ extension, mode, value });
    }
  }
  return out;
}

// design-to-code/export-shape.ts
function screenRoots(doc) {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}
function manifestOf(doc) {
  return isScreenExport(doc) || isLayerFile(doc) ? doc.manifest : void 0;
}

// design-to-code/screen-diff.ts
var CATEGORY2 = {
  text: ["text", "runs", "truncate", "maxLines", "autoResize"],
  typography: ["font", "textTokens", "missingFont", "textStyleOverrides"],
  // overrides sit over the text STYLE the font came from
  paint: ["fills", "strokes", "effects", "opacity", "blendMode", "mask", "maskType"],
  layout: [
    "ownSize",
    "layout",
    "widthMode",
    "heightMode",
    "sizeLimits",
    "aspectRatio",
    "grow",
    "alignSelf",
    "absolute",
    "pin",
    "clip",
    "fixedChildren",
    "strokesInLayout",
    "layoutGrids",
    "gridColumnSpan",
    "gridRowSpan",
    "gridColumnStart",
    "gridRowStart",
    "gridJustifySelf",
    "gridAlignSelf",
    "size",
    "scroll"
  ],
  shape: ["radius", "cornerSmoothing", "rotation", "flipped", "skew", "transformOrigin", "transform3d", "scene3d", "sourceTransform", "arc", "shape", "booleanOp", "textPath", "modifiers"],
  tokens: ["tokens", "styles", "variableModes", "propTokens"],
  component: ["component", "mainComponent", "props", "propRefs", "overrides", "exposedInstances", "detachedFrom", "scaleFactor", "tableCells"],
  visibility: ["hidden"],
  asset: ["asset", "assetFrom", "geometry", "assetSkipped", "exportSettings", "fallback"],
  interaction: ["reactions", "overlay", "motion"],
  handoff: ["annotations", "devStatus", "devStatusNote", "name", "type"]
};
var isDiffCategory = (k) => Object.hasOwn(CATEGORY2, k);
var CATEGORY_OF = /* @__PURE__ */ new Map();
for (const cat of Object.keys(CATEGORY2)) if (isDiffCategory(cat)) for (const f of CATEGORY2[cat] || []) CATEGORY_OF.set(f, cat);
var IGNORED = /* @__PURE__ */ new Set(["children", "box", "renderBox", "id", "css", "measurements", "pluginData", "sharedData", "parent"]);
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var brief = (v) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s === void 0 ? void 0 : s.length > 160 ? s.slice(0, 157) + "\u2026" : s;
};
var MAX_LEAVES = 12;
var isObj = (v) => v !== null && typeof v === "object";
function leaves(before, after, at, out = []) {
  if (same(before, after)) return out;
  if (!isObj(before) || !isObj(after) || Array.isArray(before) !== Array.isArray(after)) {
    out.push({ at, before, after });
    return out;
  }
  const keys = Array.isArray(before) && Array.isArray(after) ? Array.from({ length: Math.max(before.length, after.length) }, (_, i) => i) : [.../* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const k of keys) leaves(bag(before)[k], bag(after)[k], typeof k === "number" ? `${at}[${k}]` : `${at}.${k}`, out);
  return out;
}
function fieldDiffs(key, before, after, category) {
  const all = leaves(before, after, key);
  const out = all.slice(0, MAX_LEAVES).map((l) => ({ field: l.at, category, before: brief(l.before), after: brief(l.after) }));
  if (all.length > MAX_LEAVES) out.push({ field: key, category, before: void 0, after: `\u2026 and ${all.length - MAX_LEAVES} more difference(s) under \`${key}\`` });
  return out;
}
function index(doc) {
  const out = /* @__PURE__ */ new Map();
  const walk2 = (node, parent, trail, canvas, held, under) => {
    if (!node || typeof node !== "object" || node.id === void 0) return;
    const here = [...trail, node.name || node.type || node.id];
    const kids = Array.isArray(node.children) ? node.children : [];
    const faded = under || node.opacity === 0;
    out.set(String(node.id), { node, parent, parentId: parent ? String(parent.id) : null, path: here.join(" > "), childIds: kids.map((k) => String(k && k.id)), canvas, held, faded });
    for (const k of kids) walk2(k, node, here, node.type === "GROUP" ? canvas : node.type === "SECTION" && k && !k.absolute ? k : null, null, faded);
  };
  for (const r of screenRoots(doc)) {
    const held = rootHeld(doc, r);
    walk2(r, null, [], r.absolute ? null : r, held, held.faded);
  }
  return out;
}
var CANVAS_HOLDERS = /* @__PURE__ */ new Set(["PAGE", "SECTION", "COMPONENT_SET"]);
function rootHeld(doc, root) {
  const p = root.parent;
  if (!p || typeof p !== "object" || typeof p.type !== "string") return "tree" in doc ? { kind: "canvas", faded: false, walk: true } : { kind: "unknown", faded: false };
  const holder = p.space ?? p;
  return { kind: CANVAS_HOLDERS.has(holder.type) ? "canvas" : p.auto ? "auto" : "placed", in: { id: holder.id, type: holder.type, name: holder.name }, faded: p.faded === true, ...p.auto && typeof p.index === "number" ? { index: p.index } : {} };
}
var holderName = (h) => h.in ? `${h.in.type} ${h.in.name} (${h.in.id})` : h.walk ? "the page's canvas (a page walk's layer)" : "unknown";
var ROOT_IGNORED = /* @__PURE__ */ new Set(["tree", "nodes", "exportedAt", "manifest", "snapshot", "assets", "screen", "file", "reference"]);
var nameOf = (idx, id) => {
  const e = idx.get(id);
  return e ? e.node.name || e.node.type || id : id;
};
var describe = (e) => ({ id: String(e.node.id), name: e.node.name, type: e.node.type, path: e.path, parentId: e.parentId });
var CONTAINERS = /* @__PURE__ */ new Set([
  "FRAME",
  "COMPONENT",
  "COMPONENT_SET",
  "INSTANCE",
  "GROUP",
  "BOOLEAN_OPERATION",
  "SECTION",
  "TRANSFORM_GROUP",
  "SLOT",
  "SLIDE",
  "SLIDE_ROW",
  "SLIDE_GRID",
  "PAGE"
]);
var GRID_CHILD_KEYS = ["gridColumnStart", "gridRowStart", "gridColumnSpan", "gridRowSpan", "gridJustifySelf", "gridAlignSelf"];
var ABSOLUTE_ONLY = /* @__PURE__ */ new Set(["mode", "width", "height"]);
function formatNoise(n, parent) {
  const lay = n.layout, isAssetLeaf = n.asset !== void 0 || n.geometry !== void 0 || n.assetSkipped !== void 0;
  const gridItem = !!parent && !n.absolute && parent.layout?.display === "grid";
  const dropGrid = GRID_CHILD_KEYS.filter((k) => n[k] !== void 0 && (!gridItem || (k === "gridColumnStart" || k === "gridRowStart") && n[k] === -1));
  const dropLayout = !!lay && !n.children && (isAssetLeaf || !CONTAINERS.has(n.type) && lay.mode === "absolute" && Object.keys(lay).every((k) => ABSOLUTE_ONLY.has(k)));
  if (!dropGrid.length && !dropLayout) return n;
  const out = { ...n };
  for (const k of dropGrid) delete out[k];
  if (dropLayout) delete out.layout;
  return out;
}
var hasNoise = (e) => formatNoise(e.node, e.parent) !== e.node;
var cellLost = (n) => (n.tableCells || []).some((row) => row.some((c) => c.unreadable !== void 0));
function readCells(a, b) {
  if (!cellLost(a) && !cellLost(b)) return [a, b];
  const at = (c) => `${c.row},${c.col}`;
  const lost = new Set([a, b].flatMap((n) => (n.tableCells || []).flat().filter((c) => c.unreadable !== void 0).map(at)));
  const keep = (n) => {
    const grid = [];
    for (const c of (n.tableCells || []).flat()) if (!lost.has(at(c))) (grid[c.row] ??= [])[c.col] = c;
    return { ...n, tableCells: grid };
  };
  return [keep(a), keep(b)];
}
function movedWithCanvas(old, neu, key) {
  if (!old.canvas || !neu.canvas) return false;
  if (old.held?.kind === "placed" && neu.held?.kind === "placed" && old.held.in?.id === neu.held.in?.id && old.canvas === old.node && neu.canvas === neu.node) return false;
  const off = (e, root) => (e.node[key] ?? 0) - (root[key] ?? 0);
  return Math.abs(off(old, old.canvas) - off(neu, neu.canvas)) <= 0.02;
}
var ASSET_KEYS = /* @__PURE__ */ new Set(["asset", "assetFrom", "assetSkipped", "geometry"]);
var VECTORS = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "POLYGON", "ELLIPSE"]);
var noArea = (n) => n.box?.w === 0 || n.box?.h === 0;
var hasGraphic = (n) => n.asset !== void 0 || n.geometry !== void 0;
var skippedBeside = (a, b) => a.assetSkipped === true && b.assetSkipped !== true && (hasGraphic(b) || b.assetSkipped === "hidden" || VECTORS.has(b.type) || noArea(b));
var assetUnknown = (a, b) => skippedBeside(a, b) || skippedBeside(b, a);
var bareTransform = (n) => {
  const { sourceTransform, ...rest } = n;
  return { ...rest, ...sourceTransform };
};
var hasImageFill = (n) => (n.fills ?? []).some((f) => f.type === "image");
var holdsText = (n) => n.type === "TEXT" || (n.children ?? []).some(holdsText);
var iconTurn = (leaf, walked) => leaf.node.name !== walked.node.name || leaf.node.box?.w !== walked.node.box?.w || leaf.node.box?.h !== walked.node.box?.h || walked.faded && !leaf.faded || holdsText(walked.node);
var fileless = (leaf, walked) => leaf.node.asset === void 0 && leaf.node.assetSkipped !== void 0 && !leaf.node.children?.length && walked.childIds.length > 0 && hasImageFill(leaf.node) && hasImageFill(walked.node) ? iconTurn(leaf, walked) ? "icon?" : "emptied" : null;
var isPicture = (leaf, walked) => hasImageFill(leaf.node) && !(typeof leaf.node.asset === "string" && /\.svg$/i.test(leaf.node.asset)) && fileless(leaf, walked) !== "icon?";
var isLeafGraphic = (leaf, walked) => {
  const n = leaf.node;
  return !n.children?.length && (n.asset !== void 0 || n.geometry !== void 0 || n.assetSkipped !== void 0) && !isPicture(leaf, walked);
};
var flattenedBeside = (leaf, walked) => isLeafGraphic(leaf, walked) && walked.childIds.length > 0;
var ownLayout = (n) => !!n.layout && !(n.layout.mode === "absolute" && Object.keys(n.layout).every((k) => ABSOLUTE_ONLY.has(k)));
var flatFlip = (a, b) => flattenedBeside(b, a) ? "now" : flattenedBeside(a, b) ? "before" : null;
function nodeFields(old, neu, raw = false) {
  let [before, after] = readCells(raw ? old.node : formatNoise(old.node, old.parent), raw ? neu.node : formatNoise(neu.node, neu.parent));
  const noAsset = assetUnknown(before, after), flip = flatFlip(old, neu) !== null;
  if (noAsset) [before, after] = [bareTransform(before), bareTransform(after)];
  const fields = [];
  const noProps = before.propsUnreadable || after.propsUnreadable;
  for (const key of /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (noProps && (key === "props" || key === "propTokens" || key === "propsUnreadable")) continue;
    if (noAsset && ASSET_KEYS.has(key)) continue;
    if (key === "layout" && flip) continue;
    if ((key === "x" || key === "y") && movedWithCanvas(old, neu, key)) continue;
    if (IGNORED.has(key) || same(bag(before)[key], bag(after)[key])) continue;
    fields.push(...fieldDiffs(key, bag(before)[key], bag(after)[key], CATEGORY_OF.get(key) || "other"));
  }
  if (flip) {
    const [lb, la] = [old.node.layout, neu.node.layout];
    if (lb && la) {
      if (!same(lb, la)) fields.push(...fieldDiffs("layout", lb, la, "layout"));
    } else if (ownLayout(old.node) || ownLayout(neu.node)) {
      const drawn = "not recorded: this side has the frame as one graphic, with its layout drawn into the file \u2014 whether the layout changed cannot be told from these two exports";
      fields.push({ field: "layout", category: "layout", before: lb ? brief(lb) : drawn, after: la ? brief(la) : drawn });
    }
  }
  const fixedW = !after.widthMode && !before.widthMode, fixedH = !after.heightMode && !before.heightMode;
  const b = before.box || {}, a = after.box || {};
  if (fixedW && b.w !== a.w || fixedH && b.h !== a.h) fields.push({ field: "size", category: "layout", before: `${b.w}\xD7${b.h}`, after: `${a.w}\xD7${a.h}` });
  return fields;
}
var truncatedOf = (m) => m && m.truncated;
function diffScreens(oldDoc, newDoc, opts = {}) {
  const redrawn = opts.redrawn || /* @__PURE__ */ new Set();
  const A = index(oldDoc), B = index(newDoc);
  const added = [], removed = [], changed = [], reordered = [];
  let positionOnly = 0, formatOnly = 0;
  const swapped = /* @__PURE__ */ new Map();
  for (const [id, b] of B) {
    const a = A.get(id);
    if (a && !same(a.node.mainComponent, b.node.mainComponent)) swapped.set(id, { gone: 0, came: 0 });
  }
  const underSwap = (idx, e) => {
    for (let p = e.parentId; p !== null && p !== void 0; p = idx.get(p)?.parentId) {
      const sw = swapped.get(p);
      if (sw) return sw;
    }
    return null;
  };
  const lostIn = (idx, has) => [...idx.values()].filter((e) => has(e.node)).map((e) => ({ id: String(e.node.id), name: e.node.name }));
  const stub = (n) => n.unreadable !== void 0;
  const stubsNew = lostIn(B, stub), stubsOld = lostIn(A, stub), noPropsAny = [...new Map([...lostIn(A, (n) => !!n.propsUnreadable), ...lostIn(B, (n) => !!n.propsUnreadable)].map((l) => [l.id, l])).values()];
  const cellsAny = [...new Map([...lostIn(A, cellLost), ...lostIn(B, cellLost)].map((l) => [l.id, l])).values()];
  const noAssets = [...B].flatMap(([id, b]) => {
    const a = A.get(id);
    return a && assetUnknown(a.node, b.node) && (hasGraphic(a.node) || hasGraphic(b.node)) ? [{ id, name: b.node.name }] : [];
  });
  const flat = /* @__PURE__ */ new Map();
  for (const [id, b] of B) {
    const a = A.get(id), f = a ? flatFlip(a, b) : null;
    if (f) flat.set(id, { now: f === "now", layers: 0 });
  }
  const emptied = [...B].flatMap(([id, b]) => {
    const a = A.get(id);
    return a && (fileless(b, a) === "emptied" || fileless(a, b) === "emptied") ? [{ id, name: b.node.name }] : [];
  });
  const underFlat = (idx, e) => {
    for (let p = e.parentId; p !== null && p !== void 0; p = idx.get(p)?.parentId) {
      const f = flat.get(p);
      if (f) return f;
    }
    return null;
  };
  const stubIds = new Set([...stubsNew, ...stubsOld].map((l) => l.id));
  const underStub = (idx, e) => {
    for (let p = e.parentId; p !== null && p !== void 0; p = idx.get(p)?.parentId) if (stubIds.has(p)) return true;
    return false;
  };
  for (const [id, e] of B) if (!A.has(id) && !underStub(B, e)) {
    const sw = underSwap(B, e), fl = sw ? null : underFlat(B, e);
    if (sw) sw.came++;
    else if (fl) {
      if (e.node.type === "TEXT") added.push(describe(e));
      else fl.layers++;
    } else if (e.parentId === null || A.has(e.parentId)) added.push(describe(e));
  }
  for (const [id, e] of A) if (!B.has(id) && !underStub(A, e)) {
    const sw = underSwap(A, e), fl = sw ? null : underFlat(A, e);
    if (sw) sw.gone++;
    else if (fl) {
      if (e.node.type === "TEXT") removed.push(describe(e));
      else fl.layers++;
    } else if (e.parentId === null || B.has(e.parentId)) removed.push(describe(e));
  }
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || stubIds.has(id)) continue;
    const fields = nodeFields(a, b);
    if (a.parentId !== b.parentId) fields.push({ field: "parent", category: "layout", before: a.path, after: b.path });
    if (typeof b.node.asset === "string" && b.node.asset === a.node.asset && redrawn.has(b.node.asset)) fields.push({ field: "asset bytes", category: "asset", before: "the previous render", after: `re-drawn \u2014 ${b.node.asset} has different contents under the same node id` });
    if (typeof b.node.fallback === "string" && b.node.fallback === a.node.fallback && redrawn.has(b.node.fallback)) fields.push({ field: "fallback bytes", category: "asset", before: "the previous render", after: `re-drawn \u2014 ${b.node.fallback} has different contents under the same node id` });
    const fl = flat.get(id);
    if (fl?.layers) {
      const noFile = (fl.now ? fileless(b, a) : fileless(a, b)) === "icon?";
      const inTree = `${fl.layers} layer(s) listed in the tree`, oneFile = noFile ? "one leaf with an image fill and no file (--no-assets): an icon drawn as one graphic, its layers in it, or a picture, which a frame is only once it holds no layers" : "one graphic: its layers are drawn into its file, and the tree lists none";
      fields.push({
        field: "layers",
        category: "asset",
        before: fl.now ? inTree : oneFile,
        after: (fl.now ? oneFile : inTree) + ` \u2014 none of them is listed as ${fl.now ? "removed" : "added"}. Whether one was really ${fl.now ? "deleted" : "added"} cannot be told from these two exports` + (noFile ? ": pull both sides without `--no-assets` and compare again (an SVG of the frame has its layers drawn in; a PNG means it holds none)" : "")
      });
    }
    if (a.held && b.held && a.held.kind !== "unknown" && b.held.kind !== "unknown") {
      const onCanvas = a.held.kind === "canvas" && b.held.kind === "canvas";
      if (!onCanvas && a.held.in?.id !== b.held.in?.id) fields.push({ field: "parent", category: "layout", before: holderName(a.held), after: holderName(b.held) });
      const sameHolder = !onCanvas && a.held.in?.id === b.held.in?.id;
      if (sameHolder && a.held.kind !== b.held.kind) fields.push({ field: "parent.auto", category: "layout", before: brief(a.held.kind === "auto"), after: brief(b.held.kind === "auto") + ` \u2014 ${holderName(b.held)} ${b.held.kind === "auto" ? "places the layer by auto layout now: its x/y follow from its neighbours" : "no longer places the layer by auto layout: its x/y are set by hand"}` });
      if (sameHolder && a.held.kind === "auto" && b.held.kind === "auto" && a.held.index !== void 0 && b.held.index !== void 0 && a.held.index !== b.held.index) fields.push({
        field: "parent.index",
        category: "layout",
        before: brief(a.held.index),
        after: brief(b.held.index) + ` \u2014 its place among the layers ${holderName(b.held)} lays out changed (0 is the first): it was reordered there, or a layer before it was added or removed`
      });
      if (a.held.faded !== b.held.faded) fields.push({ field: "parent.faded", category: "visibility", before: brief(a.held.faded), after: brief(b.held.faded) + (b.held.faded ? " \u2014 a layer above it is at 0% opacity now, so nothing in it shows" : " \u2014 no layer above it is at 0% opacity any more") });
    }
    const sw = swapped.get(id);
    if (sw && (sw.gone || sw.came)) fields.push({ field: "sublayers", category: "component", before: `${sw.gone} from the old main component`, after: `${sw.came} from the new one (regenerated by the swap \u2014 not listed)` });
    if (fields.length) changed.push({ ...describe(b), categories: [...new Set(fields.map((f) => f.category))], fields });
    else if (hasNoise(a) !== hasNoise(b) && nodeFields(a, b, true).length || a.held?.kind === "unknown" !== (b.held?.kind === "unknown")) formatOnly++;
    else if (!same(a.node.box, b.node.box)) positionOnly++;
    const keptBefore = a.childIds.filter((c) => b.childIds.includes(c)), keptAfter = b.childIds.filter((c) => a.childIds.includes(c));
    if (!same(keptBefore, keptAfter)) reordered.push({ ...describe(b), before: keptBefore.map((c) => nameOf(A, c)), after: keptAfter.map((c) => nameOf(B, c)) });
  }
  const document = [];
  const warnings = [];
  const mixed = "tree" in oldDoc !== "tree" in newDoc;
  const predates = (doc) => !("tree" in doc) && bag(doc).pageSettings === void 0 && screenRoots(doc).every((r) => r.parent === void 0);
  for (const key of /* @__PURE__ */ new Set([...Object.keys(oldDoc), ...Object.keys(newDoc)])) {
    if (ROOT_IGNORED.has(key)) continue;
    if (mixed && (bag(oldDoc)[key] === void 0 || bag(newDoc)[key] === void 0)) {
      const walkIsOld = "tree" in oldDoc, said = bag(walkIsOld ? newDoc : oldDoc).pageSettings;
      if (key === "pageSettings" && said !== void 0) warnings.push(`the ${walkIsOld ? "OLD" : "NEW"} export is a page walk's file of the layer, which does not carry its page's canvas and prototype backgrounds (a walk records them in its export's \`pages/index.json\`), so the other's \u2014 ${brief(said)} \u2014 are not compared here: whether they changed cannot be told from these two files. Compare them with \`pageSettings\` in that index.`);
      continue;
    }
    if (key === "pageSettings" && (predates(oldDoc) || predates(newDoc)) && !same(bag(oldDoc)[key], bag(newDoc)[key])) {
      warnings.push(`the ${predates(oldDoc) ? "OLD" : "NEW"} export does not record its page's canvas and prototype backgrounds (an export made before a screen's own file carried \`pageSettings\`), so the other's \u2014 ${brief(bag(oldDoc)[key] ?? bag(newDoc)[key])} \u2014 are not listed as a change: whether they changed cannot be told from these two exports.`);
      continue;
    }
    document.push(...fieldDiffs(key, bag(oldDoc)[key], bag(newDoc)[key], "document"));
  }
  const trunc = truncatedOf(manifestOf(newDoc));
  if (trunc) warnings.push(`the NEW export is truncated (${trunc === true ? "some" : trunc} subtree(s) past the depth limit) \u2014 anything under "Removed" may simply not have been exported. Re-pull a narrower scope before acting on removals.`);
  if (stubsNew.length) warnings.push(`the NEW export is PARTIAL: Figma could not read ${stubsNew.length} layer(s) \u2014 ${namedLayers(stubsNew)}. What changed in them, or inside them, is unknown and not listed. Fix them in Figma and pull again before acting on this diff.`);
  if (stubsOld.length) warnings.push(`the OLD export could not read ${stubsOld.length} layer(s) \u2014 ${namedLayers(stubsOld)}. What changed in them, or inside them, since then is unknown and not listed.`);
  if (cellsAny.length) warnings.push(`some cells of ${cellsAny.length} table(s) could not be read on one side or both, so a change in them is not listed: ${namedLayers(cellsAny)}.`);
  if (noPropsAny.length) warnings.push(`the component properties of ${noPropsAny.length} instance(s) could not be read on one side or both, so a change of theirs is not listed: ${namedLayers(noPropsAny)}.`);
  const settled = (e) => e.held?.kind === "unknown" ? e.node.x === e.node.box?.x && e.node.y === e.node.box?.y : e.held !== null && e.held.kind !== "placed";
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || !a.held || !b.held || stubIds.has(id) || a.node.absolute || b.node.absolute || a.node.x === b.node.x && a.node.y === b.node.y) continue;
    const blind = [a.held.kind === "unknown" ? "OLD" : "", b.held.kind === "unknown" ? "NEW" : ""].filter(Boolean);
    if (!blind.length || settled(a) && settled(b)) continue;
    warnings.push(`the pulled layer ${namedLayers([{ id, name: b.node.name }])} itself moved: x/y ${a.node.x}, ${a.node.y} \u2192 ${b.node.x}, ${b.node.y}. That is a change only if it sits inside another frame; on the canvas or in a section it is not. Which it is cannot be told here: ${blind.length === 2 ? "neither export says" : `the ${blind[0]} export does not say`} what holds the layer (an export made before that was recorded). Pulls made from now on record it.`);
  }
  if (emptied.length) warnings.push(`the layers of ${emptied.length} frame(s) with an image fill are listed as removed (or added) though one side, pulled with --no-assets, has no file of the frame to say so: ${namedLayers(emptied)}. Nothing in the two exports says the frame became one graphic (it shows on both sides, with the same name and size, and held no text), so it is read as a frame that holds no layers there. To confirm, pull without --no-assets: a PNG of the frame means it holds none, an SVG has them drawn in.`);
  if (noAssets.length) warnings.push(`one side was pulled with --no-assets, so ${noAssets.length} graphic(s) have a file on the other side only and a redrawn one is not listed: ${namedLayers(noAssets)}. Pull without --no-assets to compare them.`);
  if (formatOnly) warnings.push(`${formatOnly} node(s) differ only by the exporter's format (an export from an older plugin: grid-child fields off a grid, layout on text/shapes/leaves or asset leaves, or no record of what holds the pulled layer) \u2014 not listed. The export's content hash changed, so verification reopens once: re-run verify-screen --expect and --compare.`);
  return { kind: "screen", summary: { added: added.length, removed: removed.length, changed: changed.length + (document.length ? 1 : 0), reordered: reordered.length, positionOnly, formatOnly }, warnings, added, removed, reordered, changed, document };
}

// design-to-code/proc.ts
import { spawn, spawnSync } from "node:child_process";
import fs4 from "node:fs";
import os from "node:os";
import path3 from "node:path";

// bridge/src/stdio.ts
import { format, inspect } from "node:util";
function installQueuedConsole(o = {}) {
  trackWrites(process.stdout);
  trackWrites(process.stderr);
  const out = o.logTo === "stderr" ? process.stderr : process.stdout;
  const err = process.stderr;
  let indent = "";
  const write = (s, text) => {
    s.write((indent ? text.replace(/^/gm, indent) : text) + "\n");
  };
  const line = (s) => (...a) => {
    write(s, format(...a));
  };
  console.log = console.info = console.debug = line(out);
  console.warn = console.error = line(err);
  console.dir = (item, options) => {
    write(out, inspect(item, { customInspect: false, ...options }));
  };
  console.dirxml = line(out);
  console.table = (data) => {
    write(out, inspect(data));
  };
  console.write = (...data) => {
    let n = 0;
    for (const d of data) {
      const b = typeof d === "string" ? Buffer.from(d) : d instanceof ArrayBuffer ? Buffer.from(d) : Buffer.from(d.buffer, d.byteOffset, d.byteLength);
      if (b.length) {
        out.write(b);
        n += b.length;
      }
    }
    return n;
  };
  console.clear = () => {
    if (out.isTTY) out.write("\x1B[1;1H\x1B[0J");
  };
  console.trace = (...a) => {
    const e = new Error(format(...a));
    e.name = "Trace";
    Error.captureStackTrace(e, console.trace);
    write(err, e.stack ?? `Trace: ${e.message}`);
  };
  console.assert = (cond, ...a) => {
    if (!cond) write(err, a.length ? "Assertion failed: " + format(...a) : "Assertion failed");
  };
  console.group = console.groupCollapsed = (...a) => {
    if (a.length) write(out, format(...a));
    indent += "  ";
  };
  console.groupEnd = () => {
    indent = indent.slice(0, -2);
  };
  const counts = /* @__PURE__ */ new Map();
  console.count = (label = "default") => {
    const n = (counts.get(label) ?? 0) + 1;
    counts.set(label, n);
    write(out, `${label}: ${n}`);
  };
  console.countReset = (label = "default") => {
    counts.delete(label);
  };
  const timers = /* @__PURE__ */ new Map();
  const elapsed = (label) => {
    const t = timers.get(label);
    return t === void 0 ? null : `${label}: ${(performance.now() - t).toFixed(3)}ms`;
  };
  console.time = (label = "default") => {
    timers.set(label, performance.now());
  };
  console.timeLog = (label = "default", ...a) => {
    const e = elapsed(label);
    if (e === null) write(err, `Warning: No such label '${label}' for console.timeLog()`);
    else write(out, [e, ...a.map((x) => format(x))].join(" "));
  };
  console.timeEnd = (label = "default") => {
    const e = elapsed(label);
    timers.delete(label);
    write(e === null ? err : out, e ?? `Warning: No such label '${label}' for console.timeEnd()`);
  };
}
var inFlight = /* @__PURE__ */ new Map();
function trackWrites(s) {
  if (inFlight.has(s)) return;
  const st = { n: 0, idle: [] };
  inFlight.set(s, st);
  const write = s.write.bind(s);
  const settle = () => {
    if (--st.n === 0) for (const r of st.idle.splice(0)) r();
  };
  s.write = (chunk, encoding, cb) => {
    const done = typeof encoding === "function" ? encoding : cb;
    const enc = typeof encoding === "function" ? void 0 : encoding;
    if (chunk.length === 0) return write(chunk, enc, done);
    st.n++;
    let called = false;
    return write(chunk, enc, (err) => {
      if (!called) {
        called = true;
        settle();
      }
      done?.(err);
    });
  };
}
var CliExit = class extends Error {
  code;
  constructor(code) {
    super(`exit ${code}`);
    this.name = "CliExit";
    this.code = code;
  }
};
var cliDepth = 0;
function exitCli(code) {
  if (cliDepth > 0) throw new CliExit(code);
  process.exit(code);
}
function runCli(main2, o, argv = process.argv.slice(2)) {
  installQueuedConsole();
  const done = o.done ?? ((code) => {
    process.exitCode = code;
  });
  const fail = (e) => {
    if (e instanceof CliExit) return done(e.code);
    console.error(o.errorLine ? o.errorLine(e) : `${o.name}: ${e instanceof Error && e.stack || String(e)}`);
    done(o.errorCode ?? 1);
  };
  cliDepth++;
  let settled = false;
  const leave = () => {
    if (!settled) {
      settled = true;
      cliDepth--;
    }
  };
  try {
    const r = main2(argv);
    if (typeof r === "number") {
      leave();
      done(r);
    } else r.then((c) => {
      leave();
      done(c);
    }, (e) => {
      leave();
      fail(e);
    });
  } catch (e) {
    leave();
    fail(e);
  }
}

// design-to-code/proc.ts
var readBytes = (f) => {
  try {
    return fs4.readFileSync(f);
  } catch {
    return Buffer.alloc(0);
  }
};
function syncOnce(cmd, args, o, attempt) {
  const t0 = Date.now();
  const opts = { cwd: o.cwd, env: o.env, input: o.input, timeout: o.timeoutMs, windowsHide: true, killSignal: "SIGKILL", maxBuffer: 256 * 1024 * 1024, shell: false };
  const stdin = o.input !== void 0 ? "pipe" : "ignore";
  const done = (s, stdout, stderr) => ({
    status: s.error !== void 0 && !s.pid ? null : s.status ?? null,
    signal: s.signal ?? null,
    stdout,
    stderr,
    ms: Date.now() - t0,
    ...s.error ? { error: s.error } : {},
    ...s.pid ? { pid: s.pid } : {},
    timedOut: s.error !== void 0 && "code" in s.error && s.error.code === "ETIMEDOUT",
    attempts: attempt
  });
  const piped = () => {
    const s = spawnSync(cmd, args, { ...opts, stdio: [stdin, "pipe", "pipe"] });
    const bytes = Buffer.isBuffer(s.stdout) ? s.stdout : Buffer.from(String(s.stdout ?? ""));
    return { ...done(s, bytes.toString("utf8"), String(s.stderr ?? "")), ...o.binary ? { stdoutBytes: bytes } : {} };
  };
  let dir = null;
  if (o.capture !== "pipe") try {
    dir = fs4.mkdtempSync(path3.join(os.tmpdir(), "dt-spawn-"));
  } catch {
  }
  if (dir === null) return piped();
  const outF = path3.join(dir, "out"), errF = path3.join(dir, "err");
  try {
    let out = null, err = null;
    try {
      out = fs4.openSync(outF, "wx+");
      err = fs4.openSync(errF, "wx+");
    } catch {
      if (out !== null) fs4.closeSync(out);
      return piped();
    }
    let s;
    try {
      s = spawnSync(cmd, args, { ...opts, stdio: [stdin, out, err] });
    } finally {
      fs4.closeSync(out);
      fs4.closeSync(err);
    }
    const bytes = readBytes(outF);
    return { ...done(s, bytes.toString("utf8"), readBytes(errF).toString("utf8")), ...o.binary ? { stdoutBytes: bytes } : {} };
  } finally {
    try {
      fs4.rmSync(dir, { recursive: true, force: true });
    } catch {
    }
  }
}
function runSync(cmd, args, o = {}) {
  const valid = (r2) => o.expect === void 0 ? true : o.expect === "stdout" ? r2.stdout.length > 0 : o.expect instanceof RegExp ? o.expect.test(r2.stdout) || o.expect.test(r2.stderr) : o.expect(r2);
  let r = syncOnce(cmd, args, o, 1);
  if (!valid(r) && r.status === 0 && !r.error) {
    if (!o.quiet) process.stderr.write(`[spawn-helper] ${path3.basename(cmd)} ${args.slice(0, 2).join(" ")}: exit 0 but its output failed the check (stdout ${r.stdout.length} B) \u2014 re-running once
`);
    r = syncOnce(cmd, args, o, 2);
  }
  if (!valid(r)) r.lost = `output failed its check after ${r.attempts} run(s) (stdout ${r.stdout.length} B, status ${r.status})`;
  return r;
}
var pause = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/catalog-input.ts
function readJsonFile(file, what, hint) {
  return readDocFile(file, what, anyJson, hint);
}
function readDocFile(file, what, guard, hint) {
  return docOrExit(loadDocFile(file, what, guard, hint));
}
function loadDocFile(file, what, guard, hint, readAt = file) {
  const r = readJson(readAt, guard);
  if ("doc" in r) return r;
  const ioFailure = r.missing || /^(is a directory|is not readable|could not be read)/.test(r.error);
  return { error: `${what}: '${file}' ${r.error}${ioFailure ? "." : ""}` + (ioFailure && hint ? `
       ${hint}` : "") };
}
function docOrExit(r) {
  if ("doc" in r) return r.doc;
  console.error(`error  ${r.error}`);
  exitCli(2);
}

// design-to-code/text-runs.ts
var isClear = (p) => !p || p.visible === false || p.opacity === 0 || (p.type === "solid" ? parseHex(p.color)?.a === 0 : p.type === "gradient" && Array.isArray(p.stops) && p.stops.length > 0 && p.stops.every((s) => parseHex(s?.color)?.a === 0));

// design-to-code/visible-tree.ts
var hiddenSelf = (node) => !!(node && typeof node === "object" && "hidden" in node && node.hidden);
var isHidden = (node, ancestorHidden) => !!ancestorHidden || hiddenSelf(node);
var WHITE = { r: 255, g: 255, b: 255, a: 1 };
var NOTHING = { color: null, complex: false, token: null };
var paintToken = (p) => {
  const t = p.tokens && p.tokens.color;
  const s = Array.isArray(t) ? t[0] : t;
  return typeof s === "string" && s ? s : null;
};
function paintOver(base, n) {
  if (n.type === "TEXT") return base;
  if (n.unreadable !== void 0) return { ...base, complex: true, token: null };
  const fills = (Array.isArray(n.fills) ? n.fills : []).filter(Boolean);
  const nodeTok = n.tokens && typeof n.tokens.fills === "string" && n.tokens.fills ? n.tokens.fills : null;
  if (!fills.length) return nodeTok ? { ...base, token: nodeTok } : base;
  let { color, complex, token } = base;
  for (const f of fills) {
    if (isClear(f)) continue;
    if (f.type !== "solid") {
      complex = true;
      token = null;
      continue;
    }
    const c = parseHex(f.color);
    const tok = paintToken(f) ?? (fills.length === 1 ? nodeTok : null);
    if (!c) {
      token = tok;
      continue;
    }
    if (c.a <= 0) continue;
    color = color ? compositeOver(c, color) : c.a >= 1 ? c : compositeOver(c, WHITE);
    if (c.a >= 1) {
      complex = false;
      token = tok;
    } else token = null;
  }
  return { color, complex, token };
}
var layerOpacity = (n) => typeof n.opacity === "number" ? Math.min(1, Math.max(0, n.opacity)) : 1;
var fade = (base, c, o) => compositeOver({ ...c, a: o }, base);
function laidOver(base, n) {
  const o = layerOpacity(n), p = o > 0 ? paintOver(base, n) : base;
  if (o >= 1 || p === base) return p;
  return { color: p.color && fade(base.color || WHITE, p.color, o), complex: base.complex || p.complex, token: null };
}
var INK_TYPES = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "LINE", "FRAME", "INSTANCE", "GROUP", "COMPONENT"]);
function isIconInk(n) {
  if (!(n.asset || n.geometry || n.assetSkipped) || !INK_TYPES.has(String(n.type))) return false;
  return !(Array.isArray(n.fills) && n.fills.some((f) => f.type === "image" || f.type === "gradient"));
}
function overlaps(a, b) {
  if (!a || !b || typeof a.x !== "number" || typeof a.y !== "number" || typeof b.x !== "number" || typeof b.y !== "number") return true;
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
var paintsSurface = (n) => !hiddenSelf(n) && n.type !== "TEXT" && !isIconInk(n) && (n.unreadable !== void 0 || Array.isArray(n.fills) && n.fills.length > 0);
function beneathOf(parent, kids, i) {
  const child = kids[i];
  if (!child) return [];
  const stacks = !parent.layout || parent.layout.mode === "absolute";
  if (!stacks && !child.absolute) return kids.slice(0, i).filter((s) => s && s.unreadable !== void 0 && paintsSurface(s));
  return kids.slice(0, i).filter((s) => s && typeof s === "object" && paintsSurface(s) && overlaps(s.box, child.box));
}
function memo(fn) {
  let cell = null;
  return () => (cell ??= { v: fn() }).v;
}
function walk(root, fn, prune, opts) {
  const pathOf = opts && opts.pathOf || ((n, i) => n.name || n.type || String(i));
  (function go(node, parentHidden, path6, ancestors, under, beneath) {
    if (!node || typeof node !== "object") return;
    const hidden = isHidden(node, parentHidden);
    if (hidden && prune) return;
    const backdrop = memo(() => beneath().reduce(laidOver, under()));
    const parentFrame = ancestors[ancestors.length - 1];
    const frame = { node, hidden, get backdrop() {
      return backdrop();
    }, get beneath() {
      return beneath();
    } };
    fn(node, {
      hidden,
      parentHidden: !!parentHidden,
      path: path6,
      parent: parentFrame ? parentFrame.node : null,
      depth: ancestors.length,
      ancestors,
      get backdrop() {
        return backdrop();
      },
      get beneath() {
        return beneath();
      }
    });
    const kids = Array.isArray(node.children) ? node.children : [];
    if (!kids.length) return;
    const inside2 = memo(() => paintOver(backdrop(), node));
    const chain = [...ancestors, frame];
    for (const [i, kid] of kids.entries()) go(kid, hidden, (path6 ? path6 + " > " : "") + pathOf(kid, i), chain, inside2, memo(() => beneathOf(node, kids, i)));
  })(root, false, root ? pathOf(root, 0) : "", [], () => NOTHING, () => []);
}
function walkWithHidden(root, fn, opts) {
  walk(root, fn, false, opts);
}

// bridge/src/variables-merge.ts
function renamedVariables(older, newer) {
  const uses = /* @__PURE__ */ new Map(), now = /* @__PURE__ */ new Map(), out = /* @__PURE__ */ new Map();
  for (const v of older) if (v) uses.set(v.name, (uses.get(v.name) ?? 0) + 1);
  for (const v of newer) if (v && v.key) now.set(v.key, v.name);
  for (const v of older) {
    const n = v && v.key ? now.get(v.key) : void 0;
    if (n !== void 0 && n !== v.name && uses.get(v.name) === 1) out.set(v.name, n);
  }
  return out;
}
function renameAliases(values, names) {
  if (!names.size) return values;
  const read = (x) => isRecord(x) && typeof x.aliasOf === "string" ? { ...x, aliasOf: names.get(x.aliasOf) ?? x.aliasOf } : x;
  const readValue = (v) => {
    if (typeof v !== "object" || !("composed" in v)) return read(v);
    const c = v.composed;
    return { composed: { ...c, color: read(c.color), opacity: read(c.opacity) } };
  };
  return Object.fromEntries(Object.entries(values).map(([mode, v]) => [mode, readValue(v)]));
}

// design-to-code/cli-args.ts
import path4 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var siblingScript = (name) => path4.join(path4.dirname(SELF), name + path4.extname(SELF));
var scriptCmd = (name) => `${SCRIPT_RUNNER} ${shellQuote(siblingScript(name))}`;
function joinNegativeValues(argv, options) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i], next = argv[i + 1];
    if (tok === void 0) continue;
    if (tok === "--") {
      out.push(...argv.slice(i));
      break;
    }
    const name = tok.startsWith("--") ? tok.slice(2) : void 0;
    if (name !== void 0 && next !== void 0 && options[name]?.type === "string" && /^-\d/.test(next)) {
      out.push(`${tok}=${next}`);
      i++;
    } else out.push(tok);
  }
  return out;
}
function badShortWords(args, options) {
  const shorts = /* @__PURE__ */ new Map();
  for (const o of Object.values(options)) if (o.short) shorts.set(o.short, o.type);
  const bad = [];
  let takesNext = false;
  for (const a of args) {
    if (a === "--") break;
    if (takesNext) {
      takesNext = false;
      continue;
    }
    if (a.startsWith("--")) {
      takesNext = !a.includes("=") && options[a.slice(2)]?.type === "string";
      continue;
    }
    if (!/^-[^-]/.test(a)) continue;
    let ok2 = true;
    for (const [i, c] of [...a.slice(1)].entries()) {
      const type = shorts.get(c);
      if (type === void 0) {
        ok2 = false;
        break;
      }
      if (type === "string") {
        takesNext = i === a.length - 2;
        break;
      }
    }
    if (!ok2) bad.push(a);
  }
  return bad;
}
function cliParse(tool, argv, options, usage, exitCode, parse) {
  const args = joinNegativeValues(argv, options);
  const unknownFlags = () => {
    const { tokens } = parseArgs({ args, options, strict: false, allowPositionals: true, tokens: true });
    const long = tokens.flatMap((t) => t.kind === "option" && t.rawName.startsWith("--") && args[t.index]?.startsWith("--") && !(t.name in options) ? [{ name: t.rawName, at: t.index }] : []);
    const short = badShortWords(args, options);
    const hint = short.some((w) => w.length > 2) ? ' (a value starting with "-": put -- before it, or use --flag=value)' : "";
    const named = [...long, ...short.map((w) => ({ name: w, at: args.indexOf(w) }))].sort((a, b) => a.at - b.at).map((n) => n.name);
    return `${tool}: unknown flag ${[...new Set(named)].join(", ")}${hint}
${usage}`;
  };
  let failure;
  try {
    const parsed = parse(args);
    if (!badShortWords(args, options).length) return parsed;
    failure = unknownFlags();
  } catch (e) {
    const code = errCode(e);
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
      failure = unknownFlags();
    } else if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      const msg = e instanceof Error ? e.message : "";
      const names = /Option '([^']*)'/.exec(msg)?.[1]?.match(/--?[\w-]+/g) ?? [];
      const typed = names.find((n) => args.some((a) => a === n || a.startsWith(n + "="))) ?? names.at(-1);
      failure = `${tool}: ${typed ?? "an option"} ${/does not take an argument/.test(msg) ? "takes no value" : "needs a value"}
${usage}`;
    } else {
      failure = `${tool}: ${errMsg(e)}
${usage}`;
    }
  }
  console.error(failure);
  exitCli(exitCode);
}
function cliArity(tool, positionals, min, max, usage) {
  if (positionals.length < min) {
    console.error(usage);
    return false;
  }
  if (positionals.length > max) {
    console.error(`${tool}: unexpected argument ${positionals.slice(max).map((p) => p === "" ? '""' : p).join(", ")}
${usage}`);
    return false;
  }
  return true;
}
function cliOnce(tool, argv, options, usage) {
  const { tokens } = parseArgs({ args: joinNegativeValues(argv, options), options, strict: false, allowPositionals: true, tokens: true });
  const given = /* @__PURE__ */ new Map();
  for (const t of tokens) {
    const o = t.kind === "option" ? options[t.name] : void 0;
    if (t.kind !== "option" || !o || o.type !== "string" || o.multiple || t.value === void 0) continue;
    const list = given.get(t.name) ?? [];
    given.set(t.name, list);
    if (!list.includes(t.value)) list.push(t.value);
  }
  const twice = [...given].filter(([, values]) => values.length > 1);
  if (!twice.length) return true;
  console.error(twice.map(([name, values]) => `${tool}: --${name} takes one value, and it was given ${values.length}: ${values.join(", ")}`).join("\n") + `
${usage}`);
  return false;
}
function cliNoEmpty(tool, flags, usage, positionals = []) {
  const empty = Object.entries(flags).filter(([, v]) => v === "" || Array.isArray(v) && v.includes("")).map(([name]) => "--" + name);
  const blank = positionals.flatMap((p, i) => p === "" ? [i + 1] : []);
  if (!empty.length && !blank.length) return true;
  const lines = [
    ...empty.length ? [`${tool}: ${empty.join(", ")} ${empty.length > 1 ? "are" : "is"} "" (an unset variable?): give ${empty.length > 1 ? "each" : "it"} a value, or leave ${empty.length > 1 ? "them" : "it"} out`] : [],
    ...blank.length ? [`${tool}: argument ${blank.join(", ")} is "" (an unset variable?): give a file or folder there, or leave it out`] : []
  ];
  console.error(lines.join("\n") + `
${usage}`);
  return false;
}

// design-to-code/design-diff.ts
import { parseArgs as parseArgs2 } from "node:util";

// bridge/src/asset-compare.ts
import crypto from "node:crypto";
import fs6 from "node:fs";

// bridge/src/svg-normalize.ts
var NUM_RE = /-?\d+\.\d+(?:[eE][+-]?\d+)?/g;
function normalizeSvgText(svg) {
  return svg.replace(NUM_RE, (m) => {
    const n = Number(m);
    if (!Number.isFinite(n)) return m;
    const fixed = n.toFixed(1);
    return fixed === "-0.0" ? "0.0" : fixed;
  });
}
function isSvgName(fileName) {
  return /\.svg$/i.test(String(fileName || ""));
}
var ID_DEF_RE = /(?<![\w:-])id\s*=\s*(["'])(.*?)\1/g;
var ID_MARK = "\0";
var TOKEN_RE = /(\u0000id\d+\u0000)|(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-]))|(base64,[A-Za-z0-9+/=]+)|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function canonicalIds(svg) {
  const order = /* @__PURE__ */ new Map();
  ID_DEF_RE.lastIndex = 0;
  for (let m = ID_DEF_RE.exec(svg); m; m = ID_DEF_RE.exec(svg)) {
    const id = m[2];
    if (id && !order.has(id)) order.set(id, ID_MARK + "id" + order.size + ID_MARK);
  }
  if (!order.size) return svg;
  const alts = [...order.keys()].sort((x, y) => y.length - x.length).map(escapeRe).join("|");
  const re = new RegExp(`(?<![\\w:-])(id\\s*=\\s*["'])(` + alts + `)(?=["'])|#(` + alts + ")(?![\\w.:-])", "g");
  return svg.replace(re, (m, attr, defined, ref) => {
    if (attr !== void 0 && defined !== void 0) return attr + (order.get(defined) ?? defined);
    if (ref !== void 0) return "#" + (order.get(ref) ?? ref);
    return m;
  });
}
var REL_TAG_RE = /<(?:use|image|pattern)\b[^>]*>/g;
var TRANSFORM_ATTR_RE = /(?<![\w:-])transform\s*=\s*(["'])([^"']*)\1/g;
var PATTERN_ATTR_RE = /(?<![\w:-])(?:x|y|width|height|patternTransform)\s*=\s*(["'])([^"']*)\1/g;
function relSpans(svg) {
  const spans = [];
  REL_TAG_RE.lastIndex = 0;
  for (let t = REL_TAG_RE.exec(svg); t; t = REL_TAG_RE.exec(svg)) {
    const re = t[0].startsWith("<pattern") ? /patternUnits\s*=\s*["']userSpaceOnUse/.test(t[0]) ? null : PATTERN_ATTR_RE : TRANSFORM_ATTR_RE;
    if (!re) continue;
    re.lastIndex = 0;
    for (let a = re.exec(t[0]); a; a = re.exec(t[0])) {
      const start = t.index + a.index + a[0].length - 1 - (a[2] || "").length;
      spans.push([start, start + (a[2] || "").length]);
    }
  }
  return spans;
}
function svgFingerprint(svg) {
  const nums = [];
  const rel = [];
  const text = canonicalIds(svg);
  const spans = relSpans(text);
  const inRel = (at) => spans.some(([s, e]) => at >= s && at < e);
  const skeleton = text.replace(TOKEN_RE, (m, _id, _hex, _b64, num, at) => {
    if (num === void 0) return m;
    if (spans.length && inRel(at)) {
      rel.push(Number(num));
      return "%";
    }
    nums.push(Number(num));
    return "#";
  });
  return { skeleton, nums: Float64Array.from(nums), rel: Float64Array.from(rel) };
}

// bridge/src/file-memo.ts
import fs5 from "node:fs";
var FileMemo = class {
  entries = /* @__PURE__ */ new Map();
  recentMs;
  maxEntries;
  now;
  constructor(o = {}) {
    this.recentMs = o.recentMs ?? 2e3;
    this.maxEntries = o.maxEntries ?? 5e4;
    this.now = o.now ?? Date.now;
  }
  get size() {
    return this.entries.size;
  }
  clear() {
    this.entries.clear();
  }
  /** `compute()` for `file` — it reads the file itself — or the value it gave while the file is unchanged.
   *  undefined when `file` cannot be stat'ed (compute is not called) or when compute returns undefined (nothing is
   *  stored). A path that is not a regular file is computed every time and never stored. */
  get(file, compute) {
    const now = this.now();
    let st;
    try {
      st = fs5.statSync(file, { bigint: true });
    } catch {
      return void 0;
    }
    if (!st.isFile()) return compute();
    const hit = this.entries.get(file);
    if (hit && hit.size === st.size && hit.mtimeNs === st.mtimeNs && hit.ctimeNs === st.ctimeNs && hit.ino === st.ino && hit.dev === st.dev) {
      this.entries.delete(file);
      this.entries.set(file, hit);
      return hit.value;
    }
    this.entries.delete(file);
    const value = compute();
    if (value === void 0) return void 0;
    const changedNs = st.mtimeNs > st.ctimeNs ? st.mtimeNs : st.ctimeNs;
    if (changedNs <= BigInt(Math.floor(now - this.recentMs)) * 1000000n) {
      this.entries.set(file, { size: st.size, mtimeNs: st.mtimeNs, ctimeNs: st.ctimeNs, ino: st.ino, dev: st.dev, value });
      for (const oldest of this.entries.keys()) {
        if (this.entries.size <= this.maxEntries) break;
        this.entries.delete(oldest);
      }
    }
    return value;
  }
};

// bridge/src/asset-compare.ts
function normalizeForCompare(fileName, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
  if (!isSvgName(fileName)) return buf;
  return Buffer.from(normalizeSvgText(buf.toString("utf8")), "utf8");
}
function sha1Hex(buf) {
  return crypto.createHash("sha1").update(buf).digest("hex");
}
var EMPTY_NUMS = new Float64Array(0);
function contentKey(fileName, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
  if (!isSvgName(fileName)) return { key: "b:" + sha1Hex(buf), nums: EMPTY_NUMS, rel: EMPTY_NUMS };
  const fp = svgFingerprint(buf.toString("utf8"));
  return { key: "s:" + sha1Hex(fp.skeleton), nums: fp.nums, rel: fp.rel };
}
var FileKeyCache = class extends FileMemo {
  /** contentKey(name, <the bytes of `file`>), or undefined when the file cannot be read. */
  keyOf(file, name) {
    return this.get(file, () => {
      let bytes;
      try {
        bytes = fs6.readFileSync(file);
      } catch {
        return void 0;
      }
      return contentKey(name, bytes);
    });
  }
};
var fileKeyCache = new FileKeyCache();

// bridge/src/library-layout.ts
var ROOT = "libraries";
var INDEX2 = "index.json";
var { TOKENS: TOKENS2, HYGIENE: HYGIENE2 } = DESIGN_SYSTEM_FILES;
var COMPONENTS = "components.json";
var LIBRARY_FILE_NAMES = [TOKENS2, ...STYLE_KINDS.map((row) => row.file), COMPONENTS, HYGIENE2, INDEX2];

// design-to-code/design-diff.ts
var TOKEN_IGNORED = /* @__PURE__ */ new Set(["values", "extensions", "key", "collection", "collectionKey", "tier", "remote", "publish"]);
function modeValuesReader(oldDoc, newDoc, nameNow) {
  const nameOf2 = (name, key) => nameNow.get(key ?? "") ?? name;
  const keys = /* @__PURE__ */ new Map(), shared = /* @__PURE__ */ new Set();
  for (const doc of [oldDoc, newDoc]) {
    const here = /* @__PURE__ */ new Map();
    const add = (name, key) => {
      if (key) getOrInit(here, nameOf2(name, key), () => /* @__PURE__ */ new Set()).add(key);
    };
    for (const c of doc.collections || []) if (c.extended) add(c.name, c.key);
    for (const v of doc.variables || []) {
      const keyless = new Set((v.extensions || []).filter((e) => !e.collectionKey).map((e) => e.collection));
      for (const e of v.extensions || []) {
        add(e.collection, e.collectionKey);
        const name = nameOf2(e.collection, e.collectionKey);
        if (e.collectionKey && keyless.has(name)) shared.add(name);
      }
    }
    for (const [name, ks] of here) {
      if (ks.size > 1) shared.add(name);
      for (const k of ks) getOrInit(keys, name, () => /* @__PURE__ */ new Set()).add(k);
    }
  }
  const shortKey = (name, key) => {
    let n = KEY_TAG_LEN;
    while (n < key.length && [...keys.get(name) || []].some((k) => k !== key && k.startsWith(key.slice(0, n)))) n++;
    return key.slice(0, n);
  };
  return (v) => [
    ...Object.entries(v.values || {}).map(([mode, value]) => ({ id: JSON.stringify([mode]), label: mode, value })),
    ...extensionOverrides(v).map(({ extension: e, mode, value }) => {
      const key = e.collectionKey, name = nameOf2(e.collection, key);
      if (key && shared.has(name)) return { id: JSON.stringify([name, key, mode]), label: `${name} (key ${shortKey(name, key)}\u2026) / ${mode}`, value };
      const at = key ? 0 : (v.extensions || []).filter((x) => !x.collectionKey && x.collection === e.collection).indexOf(e);
      return { id: JSON.stringify([name, at, mode]), label: `${name}${at ? ` (${at + 1})` : ""} / ${mode}`, value };
    })
  ];
}
function diffTokens(oldDoc, newDoc) {
  const idOf = (v) => typeof v.key === "string" && v.key ? "k:" + v.key : "n:" + JSON.stringify([v.collection || "", v.name]);
  const keyed = (doc) => new Map((doc.variables || []).map((v) => [idOf(v), v]));
  const A = keyed(oldDoc), B = keyed(newDoc);
  const byName = (m) => {
    const o = /* @__PURE__ */ new Map();
    for (const [id, v] of m) {
      const n = JSON.stringify([v.collection || "", v.name]);
      o.set(n, o.has(n) ? null : id);
    }
    return o;
  };
  const nA = byName(A), nB = byName(B), pairs = /* @__PURE__ */ new Map();
  for (const [id, v] of B) {
    if (A.has(id)) {
      pairs.set(id, id);
      continue;
    }
    const n = JSON.stringify([v.collection || "", v.name]), aId = nA.get(n);
    if (aId && nB.get(n) === id && !B.has(aId) && (aId.startsWith("n:") || id.startsWith("n:"))) pairs.set(id, aId);
  }
  const pairedA = new Set(pairs.values());
  const identities = /* @__PURE__ */ new Map();
  for (const v of [...A.values(), ...B.values()]) {
    getOrInit(identities, v.name, () => /* @__PURE__ */ new Map()).set(idOf(v), v.collection || "");
  }
  const label = (v) => {
    const ids = identities.get(v.name);
    if (!ids || ids.size < 2) return v.name;
    const sameColl = [...ids.values()].filter((c) => c === (v.collection || "")).length > 1;
    return (v.collection ? `${v.collection} / ${v.name}` : v.name) + (sameColl && typeof v.key === "string" && v.key ? ` (key ${v.key.slice(0, 8)}\u2026)` : "");
  };
  const added = [...B].filter(([k]) => !pairs.has(k)).map(([, v]) => label(v));
  const removed = [...A].filter(([k]) => !pairedA.has(k)).map(([, v]) => label(v));
  const renamed = renamedVariables([...A.values()], [...B.values()]);
  const newCollection = new Map((newDoc.collections || []).flatMap((c) => c.key ? [[c.key, c.name]] : []));
  const renamedCollections = new Set((oldDoc.collections || []).flatMap((c) => {
    const n = c.key ? newCollection.get(c.key) : void 0;
    return n !== void 0 && n !== c.name ? [JSON.stringify([c.name, n])] : [];
  }));
  const modeValues = modeValuesReader(oldDoc, newDoc, newCollection);
  const byId = (vals) => Object.fromEntries(vals.map((m) => [m.id, m.value]));
  const changed = [];
  for (const [k, b] of B) {
    const pk = pairs.get(k);
    const a = pk !== void 0 ? A.get(pk) : null;
    if (!a) continue;
    const was = modeValues(a), is = modeValues(b);
    const av = renameAliases(byId(was), renamed), bv = byId(is);
    const labels = new Map([...was, ...is].map((m) => [m.id, m.label]));
    const modes = [...labels].filter(([id]) => !same(av[id], bv[id]));
    const fields = [];
    if (a.collection !== b.collection && !renamedCollections.has(JSON.stringify([a.collection, b.collection]))) fields.push(...fieldDiffs("collection", a.collection, b.collection, "tokens"));
    const scopesOf = (v) => v.scopes && [...v.scopes].sort().join(", ");
    for (const key of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!TOKEN_IGNORED.has(key)) fields.push(...key === "scopes" ? fieldDiffs(key, scopesOf(a), scopesOf(b), "tokens") : fieldDiffs(key, bag(a)[key], bag(b)[key], "tokens"));
    }
    if (modes.length || fields.length) changed.push({ name: label(b), ...ifDefined("collection", b.collection), ...ifDefined("key", b.key), modes: modes.map(([id, mode]) => ({ mode, before: brief(av[id]), after: brief(bv[id]) })), fields });
  }
  const collNames = /* @__PURE__ */ new Map();
  for (const c of [...oldDoc.collections || [], ...newDoc.collections || []]) collNames.set(c.name, (collNames.get(c.name) || /* @__PURE__ */ new Set()).add(c.key || c.name));
  const colLabel = (c) => (collNames.get(c.name)?.size ?? 0) > 1 && c.key ? `${c.name} (key ${String(c.key).slice(0, 8)}\u2026)` : c.name;
  const cols = (doc) => new Map((doc.collections || []).map((c) => [c.key ? "k:" + c.key : "n:" + c.name, { label: colLabel(c), v: { name: c.name, modes: c.modes, ...ifDefined("default", c.default), ...ifDefined("hiddenFromPublishing", c.hiddenFromPublishing) } }]));
  const CA = cols(oldDoc), CB = cols(newDoc), collections = [];
  for (const [id, e] of new Map([...CA, ...CB])) collections.push(...fieldDiffs(e.label, CA.get(id)?.v, CB.get(id)?.v, "collection"));
  return { kind: "tokens", summary: { added: added.length, removed: removed.length, changed: changed.length + (collections.length ? 1 : 0) }, warnings: [], added, removed, changed, collections };
}
function diffCatalog(oldDoc, newDoc) {
  const keyed = (doc) => new Map((doc.components || []).map((c) => [String(c.key || c.id), c]));
  const A = keyed(oldDoc), B = keyed(newDoc);
  const brief1 = (c) => ({ ...ifDefined("key", c.key), ...ifDefined("id", c.id), name: c.name, type: c.type });
  const added = [...B].filter(([k]) => !A.has(k)).map(([, c]) => brief1(c)), removed = [...A].filter(([k]) => !B.has(k)).map(([, c]) => brief1(c)), changed = [];
  for (const [k, b] of B) {
    const a = A.get(k);
    if (!a) continue;
    const fields = [];
    for (const key of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) if (!CATALOG_IGNORED.has(key)) fields.push(...fieldDiffs(key, bag(a)[key], bag(b)[key], "component"));
    if (fields.length) changed.push({ ...brief1(b), fields });
  }
  return { kind: "catalog", summary: { added: added.length, removed: removed.length, changed: changed.length }, warnings: [], added, removed, changed };
}
var CATALOG_IGNORED = /* @__PURE__ */ new Set(["page", "pageId", "box", "renderBox"]);
function styleKey(s) {
  return s && typeof s.key === "string" && s.key ? "k:" + s.key : "n:" + String(s && s.name || "");
}
var STYLE_IGNORED = /* @__PURE__ */ new Set(["key", "id"]);
function diffStyles(oldDoc, newDoc) {
  const keyed = (doc) => new Map((doc.styles || []).map((s) => [styleKey(s), s]));
  const A = keyed(oldDoc), B = keyed(newDoc);
  const brief2 = (s) => ({ ...ifDefined("key", s.key), ...ifDefined("id", s.id), name: s.name });
  const added = [...B].filter(([k]) => !A.has(k)).map(([, s]) => brief2(s));
  const removed = [...A].filter(([k]) => !B.has(k)).map(([, s]) => brief2(s));
  const changed = [];
  for (const [k, b] of B) {
    const a = A.get(k);
    if (!a) continue;
    const fields = [];
    for (const key of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) if (!STYLE_IGNORED.has(key)) fields.push(...fieldDiffs(key, bag(a)[key], bag(b)[key], "style"));
    if (fields.length) changed.push({ ...brief2(b), fields });
  }
  return { kind: "styles", summary: { added: added.length, removed: removed.length, changed: changed.length }, warnings: [], added, removed, changed };
}
function diffHygiene(oldDoc, newDoc) {
  const A = new Set((oldDoc.hygiene || []).map(String)), B = new Set((newDoc.hygiene || []).map(String));
  const added = [...B].filter((h) => !A.has(h));
  const removed = [...A].filter((h) => !B.has(h));
  return { kind: "hygiene", summary: { added: added.length, removed: removed.length, changed: 0 }, warnings: [], added, removed, changed: [] };
}
var MANIFEST_IGNORED = /* @__PURE__ */ new Set(["exportedAt"]);
function diffManifest(oldDoc, newDoc) {
  const fields = [];
  for (const key of /* @__PURE__ */ new Set([...Object.keys(oldDoc || {}), ...Object.keys(newDoc || {})])) {
    if (MANIFEST_IGNORED.has(key)) continue;
    fields.push(...fieldDiffs(key, bag(oldDoc || {})[key], bag(newDoc || {})[key], "manifest"));
  }
  return { kind: "manifest", summary: { added: 0, removed: 0, changed: fields.length ? 1 : 0 }, warnings: [], fields };
}
var hasArray = (doc, key) => isJsonObject(doc) && Array.isArray(doc[key]);
var isManifest = (doc) => isJsonObject(doc) && isJsonObject(doc.counts) && isJsonObject(doc.files);
var isStyles = (doc) => isJsonObject(doc) && Array.isArray(doc.styles) && doc.styles.every((st) => isJsonObject(st) && typeof st.name === "string");
isStyles.expected = "a style sheet: an object with a `styles` array of {name, key?, \u2026}";
var isHygiene = (doc) => isJsonObject(doc) && isStringArray(doc.hygiene);
isHygiene.expected = "hygiene.json: an object with a `hygiene` array of strings";
var isScreen = (doc) => isScreenExport(doc) || isLayerFile(doc);
isScreen.expected = "a screen export: an object whose `nodes` is an array of nodes {id, type, \u2026}, or a layer file whose `tree` is one";
function checked(doc, guard) {
  if (guard(doc)) return doc;
  throw new Error(`is not ${guard.expected || "a document of that kind"}`);
}
function diffDocs(oldDoc, newDoc, opts) {
  if (hasArray(newDoc, "variables")) return diffTokens(isTokensDoc(oldDoc) ? oldDoc : {}, checked(newDoc, isTokensDoc));
  if (hasArray(newDoc, "components")) return diffCatalog(isComponentsCatalog(oldDoc) ? oldDoc : { components: [] }, checked(newDoc, isComponentsCatalog));
  if (hasArray(newDoc, "styles")) return diffStyles(isStyles(oldDoc) ? oldDoc : { styles: [] }, checked(newDoc, isStyles));
  if (hasArray(newDoc, "hygiene")) return diffHygiene(isHygiene(oldDoc) ? oldDoc : { hygiene: [] }, checked(newDoc, isHygiene));
  if (hasArray(newDoc, "nodes") || isJsonObject(newDoc) && isJsonObject(newDoc.tree)) return diffScreens(isScreen(oldDoc) ? oldDoc : { nodes: [] }, checked(newDoc, isScreen), opts);
  if (isManifest(newDoc)) return diffManifest(isManifest(oldDoc) ? oldDoc : null, newDoc);
  throw new Error("not a screen export, a token file, a component catalog, a style sheet, hygiene.json or the design-system manifest (no `tree`/`nodes`, `variables`, `components`, `styles`, `hygiene` or `counts`+`files` at the top level) \u2014 nothing here can be diffed");
}
function markdown(d, label) {
  const s = d.summary, L = [`# What changed \u2014 ${label}`, ""];
  for (const w of d.warnings || []) L.push(`> **Warning:** ${w}`, "");
  const total = s.added + s.removed + s.changed + (s.reordered || 0);
  if (!total) {
    const why = d.kind === "screen" ? [s.positionOnly ? `${s.positionOnly} node(s) only moved with their surroundings` : "", s.formatOnly ? `${s.formatOnly} node(s) differ only by the exporter's format` : ""].filter(Boolean) : [];
    return L.concat(why.length ? `Nothing changed (${why.join("; ")}).` : "Nothing changed.").join("\n") + "\n";
  }
  const arrow = (c) => `${c.before ?? "\u2014"} \u2192 ${c.after ?? "\u2014"}`;
  const line = (f) => `  - \`${f.field}\`: ${arrow(f)}`;
  if (d.kind === "tokens") {
    const values = d.changed.filter((c) => c.modes.length), facts = d.changed.filter((c) => c.fields.length);
    if (values.length) L.push("## Token values changed", ...values.map((c) => `- \`${c.name}\` \u2014 ${c.modes.map((m) => `${m.mode}: ${arrow(m)}`).join("; ")}`), "");
    if (facts.length) L.push("## Tokens renamed, or their scopes or other details changed", ...facts.map((c) => `- \`${c.name}\` \u2014 ${c.fields.map((f) => `${f.field}: ${arrow(f)}`).join("; ")}`), "");
    if (d.collections.length) L.push("## Collections / modes changed", ...d.collections.map(line), "");
    if (d.added.length) L.push("## Tokens added", ...d.added.map((n) => `- \`${n}\``), "");
    if (d.removed.length) L.push("## Tokens removed", ...d.removed.map((n) => `- \`${n}\``), "");
    return L.join("\n") + "\n";
  }
  if (d.kind === "catalog") {
    const one = (c) => `- **${c.name}** (${c.type || "component"}, key \`${c.key || c.id || "\u2014"}\`)`;
    L.push("_A catalog change affects every built screen that uses the component \u2014 check each `design/plan/*.json` `components[]`, not only the screen in hand._", "");
    if (d.changed.length) L.push("## Components changed", ...d.changed.flatMap((c) => [one(c), ...c.fields.map(line)]), "");
    if (d.added.length) L.push("## Components added", ...d.added.map(one), "");
    if (d.removed.length) L.push("## Components removed", ...d.removed.map(one), "");
    return L.join("\n") + "\n";
  }
  if (d.kind === "styles") {
    const one = (s2) => `- **${s2.name}** (key \`${s2.key || s2.id || "\u2014"}\`)`;
    if (d.changed.length) L.push("## Styles changed", ...d.changed.flatMap((s2) => [one(s2), ...s2.fields.map(line)]), "");
    if (d.added.length) L.push("## Styles added", ...d.added.map(one), "");
    if (d.removed.length) L.push("## Styles removed", ...d.removed.map(one), "");
    return L.join("\n") + "\n";
  }
  if (d.kind === "hygiene") {
    if (d.added.length) L.push("## New warning(s)", ...d.added.map((h) => `- ${h}`), "");
    if (d.removed.length) L.push("## Resolved warning(s)", ...d.removed.map((h) => `- ${h}`), "");
    return L.join("\n") + "\n";
  }
  if (d.kind === "manifest") {
    L.push("## Design system summary changed", ...d.fields.map(line), "");
    return L.join("\n") + "\n";
  }
  if (d.changed.length) L.push("## Changed", ...d.changed.flatMap((c) => [`- **${c.path}** (\`${c.id}\`, ${c.categories.join(" + ")})`, ...c.fields.map(line)]), "");
  if (d.document && d.document.length) L.push("## Beside the tree (flows, modes, dev resources)", ...d.document.map(line), "");
  if (d.added.length) L.push("## Added (each stands for its whole subtree)", ...d.added.map((n) => `- **${n.path}** (\`${n.id}\`, ${n.type})`), "");
  if (d.removed.length) L.push("## Removed (each stands for its whole subtree)", ...d.removed.map((n) => `- **${n.path}** (\`${n.id}\`, ${n.type})`), "");
  if (d.reordered.length) L.push("## Reordered children", ...d.reordered.map((r) => `- **${r.path}**: ${r.before.join(", ")} \u2192 ${r.after.join(", ")}`), "");
  if (s.positionOnly) L.push(`_${s.positionOnly} other node(s) only moved with their surroundings \u2014 not listed._`, "");
  if (s.formatOnly) L.push(`_${s.formatOnly} other node(s) differ only by the exporter's format \u2014 not listed._`, "");
  return L.join("\n") + "\n";
}
function realOf(p) {
  try {
    return fs7.realpathSync(p);
  } catch {
    const d = path5.dirname(p);
    return d === p ? p : path5.join(realOf(d), path5.basename(p));
  }
}
var escapes = (rel) => rel === "" || rel === ".." || rel.startsWith(".." + path5.sep) || path5.isAbsolute(rel);
function relUnder(base, abs) {
  const logical = path5.relative(base, abs);
  if (!escapes(logical)) return logical;
  const real = path5.relative(realOf(base), realOf(abs));
  return escapes(real) ? null : real;
}
var ancestorsOf = (from) => {
  const out = [];
  for (let d = from; ; d = path5.dirname(d)) {
    out.push(d);
    if (path5.dirname(d) === d) return out;
  }
};
var hasProjectDesign = (d) => looksLikeExportDir(path5.join(d, DESIGN_DIR)) || looksLikeExportDir(path5.join(d, EXPORT_DIR)) || fs7.existsSync(path5.join(d, SNAPSHOT_DIR));
function snapshotPath(file, cwd = process.cwd()) {
  const abs = path5.resolve(cwd, file);
  const placeUnder = (d) => {
    const rel = relUnder(path5.join(d, DESIGN_DIR), abs);
    return rel === null ? null : path5.join(d, SNAPSHOT_DIR, rel.split(path5.sep).join("__"));
  };
  const fromCwd = ancestorsOf(cwd);
  for (const d of [...fromCwd.filter(hasProjectDesign), ...ancestorsOf(path5.dirname(abs)).filter(hasProjectDesign), ...fromCwd]) {
    const p = placeUnder(d);
    if (p !== null) return p;
  }
  return null;
}
function hashAssetBytes(fileName, buf) {
  return sha1Hex(normalizeForCompare(fileName, buf));
}
function assetPaths(doc) {
  const out = /* @__PURE__ */ new Set();
  for (const r of screenRoots(doc)) walkWithHidden(r, (n) => {
    if (typeof n.asset === "string") out.add(n.asset);
    if (typeof n.fallback === "string") out.add(n.fallback);
  });
  return [...out];
}
function assetRoot(file, assets) {
  let dir = path5.dirname(path5.resolve(file));
  for (let i = 0; i < 6; i++, dir = path5.dirname(dir)) if (assets.some((a) => fs7.existsSync(path5.join(dir, a)))) return dir;
  return null;
}
function assetHashes(file, doc) {
  const assets = assetPaths(doc), root = assets.length ? assetRoot(file, assets) : null, out = {};
  if (root) for (const a of assets) {
    try {
      out[a] = hashAssetBytes(a, fs7.readFileSync(path5.join(root, a)));
    } catch {
    }
  }
  return { root, hashes: out };
}
function redrawnAssets(file, newDoc, prev, cwd) {
  const now = assetHashes(file, newDoc), out = /* @__PURE__ */ new Set();
  if (!now.root) return out;
  const root = now.root, entries = Object.entries(now.hashes);
  const headHashes = prev.kind === "git" ? gitHeadAssetHashes(cwd, entries.map(([a]) => a), (a) => (relUnder(cwd, path5.join(root, a)) ?? path5.relative(cwd, path5.join(root, a))).split(path5.sep).join("/")) : null;
  for (const [a, h] of entries) {
    const before = prev.kind === "snapshot" ? (prev.assets || {})[a] : headHashes?.get(a);
    if (before && before !== h) out.add(a);
  }
  return out;
}
var headHashMemo = /* @__PURE__ */ new Map();
function gitHeadAssetHashes(cwd, assets, relOf2) {
  const out = /* @__PURE__ */ new Map();
  const rels = assets.map(relOf2), blobs = gitHeadBlobs(cwd, rels);
  assets.forEach((a, i) => {
    const b = blobs === null ? void 0 : blobs[i];
    if (b === void 0) {
      const bytes = gitShowHead(cwd, rels[i] ?? "");
      if (bytes) out.set(a, hashAssetBytes(a, bytes));
      return;
    }
    if (b === null || b.bytes.length === 0) return;
    const key = (isSvgName(a) ? "svg:" : "raw:") + b.oid;
    out.set(a, getOrInit(headHashMemo, key, () => hashAssetBytes(a, b.bytes)));
  });
  return out;
}
function gitHeadBlobs(cwd, rels) {
  if (!rels.length) return [];
  const reqs = rels.map((rel) => "HEAD:./" + rel);
  const input = Buffer.from(reqs.map((q) => q + "\0").join(""), "utf8");
  const r = runSync("git", ["cat-file", "--batch", "-Z"], { cwd, input, binary: true, expect: (x) => parseCatFileBatch(x.stdoutBytes, reqs) !== null, quiet: true, timeoutMs: 6e4 });
  return !r.timedOut && r.status === 0 ? parseCatFileBatch(r.stdoutBytes, reqs) : null;
}
function parseCatFileBatch(out, reqs) {
  if (!out) return null;
  const got = [];
  let at = 0;
  for (const req of reqs) {
    const end = out.indexOf(0, at);
    if (end < 0) return null;
    const head = out.toString("utf8", at, end);
    at = end + 1;
    if (head === req + " missing" || head === req + " ambiguous") {
      got.push(null);
      continue;
    }
    const m = /^([0-9a-f]{40,64}) ([a-z]+) (\d+)$/.exec(head);
    if (!m) return null;
    const size = Number(m[3]);
    if (at + size >= out.length || out[at + size] !== 0) return null;
    got.push(m[2] === "blob" ? { oid: m[1] ?? "", bytes: out.subarray(at, at + size) } : void 0);
    at += size + 1;
  }
  return at === out.length ? got : null;
}
function gitShowHead(cwd, rel) {
  const r = runSync("git", ["show", "HEAD:./" + rel], { cwd, binary: true, expect: "stdout", quiet: true, timeoutMs: 6e4 });
  return r.status === 0 && !r.lost && r.stdoutBytes ? r.stdoutBytes : null;
}
function previous(file, against, cwd = process.cwd(), current = null) {
  if (against) {
    return { doc: readJsonFile(against, "baseline (--against)"), source: against, kind: "file", notes: [] };
  }
  const found = [];
  const snap = snapshotPath(file, cwd);
  if (snap !== null && fs7.existsSync(snap)) {
    const assets = readJsonOrNull(snap + ".assets.json", isStringRecord);
    const r = readJson(snap, anyJson);
    if (!("doc" in r)) throw new Error(`the snapshot ${path5.relative(cwd, snap)} ${r.error} \u2014 re-take it with --snapshot --force if the export has not been re-pulled yet; after the re-pull the snapshot would be the new export, so the diff then uses git HEAD or --against <an older copy>`);
    found.push({ doc: r.doc, source: path5.relative(cwd, snap), kind: "snapshot", assets });
  }
  if (snap !== null && fs7.existsSync(snap + ".prev") && !fs7.existsSync(snap + ".prev" + DIFFED)) {
    const assets = readJsonOrNull(snap + ".assets.json.prev", isStringRecord);
    const r = readJson(snap + ".prev", anyJson);
    if ("doc" in r) found.push({ doc: r.doc, source: path5.relative(cwd, snap) + ".prev", kind: "snapshot", assets });
  }
  try {
    const rel = (relUnder(cwd, path5.resolve(cwd, file)) ?? path5.relative(cwd, path5.resolve(cwd, file))).split(path5.sep).join("/");
    const bytes = gitShowHead(cwd, rel);
    if (bytes) found.push({ doc: JSON.parse(bytes.toString("utf8")), source: "git HEAD", kind: "git" });
  } catch {
  }
  const firstFound = found[0];
  if (firstFound === void 0) return null;
  const at = (d) => {
    if (!d || typeof d !== "object") return null;
    if ("exportedAt" in d && typeof d.exportedAt === "string") return d.exportedAt;
    if ("_slices" in d && Array.isArray(d._slices) && d._slices.length) {
      const times = d._slices.map((s) => s && typeof s === "object" && "at" in s && typeof s.at === "string" ? s.at : null).filter((t) => !!t);
      if (times.length) return times.reduce((mx, t) => t > mx ? t : mx);
    }
    return null;
  };
  const now = at(current), notes = [];
  const useful = found.filter((c) => !(now && at(c.doc) === now));
  for (const c of found) if (!useful.includes(c)) notes.push(`${c.source} is the SAME export as ${file} (exportedAt ${now}) \u2014 ${c.kind === "snapshot" ? "the snapshot was taken after the re-pull" : "the new export is already committed"}, so it was not used as the baseline.`);
  useful.sort((x, y) => String(at(y.doc) || "").localeCompare(String(at(x.doc) || "")));
  const [newest, older] = useful;
  if (newest === void 0) return { ...firstFound, notes: [...notes, `There is no OLDER export to compare against, so this says nothing about what the designer changed. Pass --against <an older copy>.`], same: true };
  if (older !== void 0 && at(newest.doc) !== at(older.doc)) notes.push(`${older.source} is older than ${newest.source} \u2014 used the newer one, so changes already applied are not listed again.`);
  if (snap !== null && newest.source === path5.relative(cwd, snap) && diffedSince(file, snap)) notes.push(`${newest.source} was already diffed against an earlier export of ${file}, and the file was re-pulled since \u2014 this lists everything since that diff, including changes the earlier sync already applied.`);
  return { ...newest, notes };
}
var DS_FILE_NAMES = DESIGN_SYSTEM_FILE_NAMES;
var dsFilePath = (exportRoot, name) => name === DESIGN_SYSTEM_FILES.MANIFEST ? path5.join(exportRoot, name) : path5.join(exportRoot, DESIGN_SYSTEM_DIR, name);
function exportSetCandidates(exportRoot) {
  const libRoot = path5.join(exportRoot, ROOT);
  const onDisk = fs7.existsSync(libRoot) ? fs7.readdirSync(libRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
  const libDirs = [.../* @__PURE__ */ new Set([...onDisk, ...snapshotLibraryDirs(libRoot)])].sort();
  return [
    path5.join(exportRoot, MERGED_VARIABLES_FILE),
    ...DS_FILE_NAMES.map((n) => dsFilePath(exportRoot, n)),
    ...libDirs.flatMap((d) => LIBRARY_FILE_NAMES.map((n) => path5.join(libRoot, d, n)))
  ];
}
function snapshotLibraryDirs(libRoot) {
  const probe = snapshotPath(path5.join(libRoot, "d", "f.json"));
  if (probe === null) return [];
  const prefix = path5.basename(probe).slice(0, -"d__f.json".length);
  let names;
  try {
    names = fs7.readdirSync(path5.dirname(probe));
  } catch {
    return [];
  }
  const dirs = /* @__PURE__ */ new Set();
  for (const n of names) {
    if (!n.startsWith(prefix)) continue;
    for (const f of LIBRARY_FILE_NAMES) if (n.endsWith("__" + f) && n.length > prefix.length + f.length + 2) dirs.add(n.slice(prefix.length, -(f.length + 2)));
  }
  return [...dirs];
}
function exportSetFiles(exportRoot) {
  return exportSetCandidates(exportRoot).filter((f) => fs7.existsSync(f));
}
function siblingFilesOf(f) {
  const abs = path5.resolve(f);
  const dir = path5.dirname(abs);
  const base = path5.basename(abs);
  const out = [];
  if (DS_FILE_NAMES.includes(base)) {
    const exportRoot = path5.relative(process.cwd(), base === DESIGN_SYSTEM_FILES.MANIFEST ? dir : path5.dirname(dir));
    for (const name of DS_FILE_NAMES) {
      const p = dsFilePath(exportRoot, name);
      if (name !== base && fs7.existsSync(p)) out.push(p);
    }
    return out;
  }
  if (/\.json$/i.test(base)) {
    for (const kind of ["vars", "assets"]) {
      const p = screenSiblingFile(abs, kind);
      if (fs7.existsSync(p)) out.push(path5.relative(process.cwd(), p));
    }
  }
  const pagesRoot = pagesRootOfScreen(abs);
  if (pagesRoot !== null && hasExportIndex(pagesRoot)) out.push(path5.relative(process.cwd(), rootIndexFile(pagesRoot)));
  return out;
}
var DIFFED = ".diffed";
var fileHash = (f) => {
  try {
    return sha1Hex(fs7.readFileSync(f));
  } catch {
    return null;
  }
};
function markDiffed(file, cwd) {
  const snap = snapshotPath(file, cwd), h = fileHash(file);
  if (h && snap !== null && fs7.existsSync(snap)) {
    try {
      fs7.writeFileSync(snap + DIFFED, h + "\n");
    } catch {
    }
  }
}
var diffedHash = (snap) => {
  try {
    return fs7.readFileSync(snap + DIFFED, "utf8").trim() || null;
  } catch {
    return null;
  }
};
var isSpent = (file, snap) => {
  const m = diffedHash(snap);
  return m !== null && m === fileHash(file);
};
var diffedSince = (file, snap) => {
  const m = diffedHash(snap);
  return m !== null && m !== fileHash(file) && m !== fileHash(snap);
};
var errorText = (e) => String(e && typeof e === "object" && "message" in e ? e.message : void 0);
function compareFile(file, current, against, cwd) {
  let prev;
  try {
    prev = previous(file, against, cwd, current);
  } catch (e) {
    return { error: errorText(e) };
  }
  if (!prev) return { none: true };
  let diff;
  try {
    diff = diffDocs(prev.doc, current, { redrawn: isScreen(current) ? redrawnAssets(file, current, prev, cwd) : /* @__PURE__ */ new Set() });
  } catch (e) {
    return { error: errorText(e) };
  }
  const olderExport = isScreen(current) ? olderThanIndexed(file) : null;
  diff.warnings = [...olderExport ? [olderExport] : [], ...prev.notes, ...diff.warnings || []];
  return { result: { file, against: prev.source, baseline: prev.kind, warned: diff.warnings.length > 0, ...diff }, same: !!prev.same };
}
function writeReport(out, text, summary) {
  if (!out) {
    process.stdout.write(text);
    return true;
  }
  try {
    fs7.mkdirSync(path5.dirname(path5.resolve(out)), { recursive: true });
    fs7.writeFileSync(out, text);
  } catch (e) {
    console.error(`design-diff: cannot write ${out}: ${errorText(e)}`);
    return false;
  }
  console.log(`wrote ${out} \u2014 ${summary()}`);
  return true;
}
var changeCount = (r) => r.summary.added + r.summary.removed + r.summary.changed + (r.summary.reordered || 0);
var noBaselineHint = (what) => `no snapshot in ${SNAPSHOT_DIR.split(path5.sep).join("/")}/, and it is not committed in git.
Next time run \`${scriptCmd("design-diff")} --snapshot ${what}\` BEFORE re-pulling`;
var SAME_EXPORT_NOTE = / is the SAME export as /;
function directoryMarkdown(d) {
  const L = [`# What changed \u2014 ${d.dir}`, ""];
  const quiet = [], viaOther = [];
  for (const r of d.results) {
    if (!changeCount(r) && !r.warnings.length) {
      quiet.push(r.file);
      continue;
    }
    if (!changeCount(r) && r.warnings.every((w) => SAME_EXPORT_NOTE.test(w))) {
      viaOther.push(`\`${r.file}\` (vs ${r.against})`);
      continue;
    }
    L.push(markdown(r, `${r.file} vs ${r.against}`).replace(/^(#+) /gm, "#$1 ").replace(/\n+$/, ""), "");
  }
  if (quiet.length) L.push(`Nothing changed: ${quiet.map((f) => `\`${f}\``).join(", ")}.`, "");
  if (viaOther.length) L.push(`Nothing changed against an older copy (each snapshot was the same export, so it was skipped): ${viaOther.join(", ")}.`, "");
  if (d.notCompared.length) L.push("## Not compared", ...d.notCompared.map((n) => `- \`${n.file}\`: ${n.reason}`), "");
  return L.join("\n").replace(/\n+$/, "") + "\n";
}
function diffDirectory(dir, json, out) {
  const files = exportSetFiles(dir);
  const gone = exportSetCandidates(dir).filter((f) => {
    const snap = snapshotPath(f);
    return !fs7.existsSync(f) && snap !== null && fs7.existsSync(snap);
  });
  if (!files.length && !gone.length) {
    console.error(`design-diff: ${dir} holds no ${MERGED_VARIABLES_FILE}, design-system or library files \u2014 pass the export directory (the one with ${MERGED_VARIABLES_FILE}, ${DESIGN_SYSTEM_FILES.MANIFEST} and ${DESIGN_SYSTEM_DIR}/), or one file.`);
    return 2;
  }
  const d = { dir, results: [], notCompared: [] };
  const failed = [];
  const compared = [];
  let missing = 0;
  for (const file of files) {
    const r = readJson(file, anyJson);
    const c = "doc" in r ? compareFile(file, r.doc, void 0, process.cwd()) : { error: r.error };
    if ("error" in c) {
      failed.push(`design-diff: ${file}: ${c.error}`);
      d.notCompared.push({ file, reason: c.error });
    } else if ("none" in c) {
      missing++;
      d.notCompared.push({ file, reason: `no snapshot and not committed in git \u2014 nothing older to compare against` });
    } else {
      compared.push(file);
      if (c.same) d.notCompared.push({ file, reason: `the same export as ${c.result.against} \u2014 not re-pulled since it was snapshotted (or snapshotted after the re-pull)` });
      else d.results.push(c.result);
    }
  }
  for (const file of gone) d.notCompared.push({ file, reason: "in the snapshot, no longer in the export" });
  if (files.length && missing === files.length) {
    console.error(`design-diff: nothing to compare the files in ${dir} against \u2014 ${noBaselineHint(dir)}.`);
    return 2;
  }
  const text = json ? JSON.stringify(d, null, 2) + "\n" : directoryMarkdown(d);
  const wrote = writeReport(out, text, () => {
    const changed = d.results.filter((r) => changeCount(r)).length, warned = d.results.filter((r) => r.warnings.length).length;
    return `${d.results.length} file(s) compared, ${changed} changed, ${d.notCompared.length} not compared${warned ? ` \u2014 ${warned} with warning(s), read them` : ""}`;
  });
  if (!wrote) return 1;
  for (const file of compared) markDiffed(file, process.cwd());
  for (const line of failed) console.error(line);
  return failed.length ? 2 : 0;
}
var isDirectory = (p) => fs7.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
function main(argv) {
  const USAGE = `usage: ${scriptCmd("design-diff")} --snapshot <file.json | export dir>... [--force]
       ${scriptCmd("design-diff")} <file.json> [--against <old.json>] [--json] [--out <file>]
       ${scriptCmd("design-diff")} <export dir> [--json] [--out <file>]   (${MERGED_VARIABLES_FILE} + every design-system file present, one report)`;
  if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
    console.error(USAGE);
    return argv.length ? 0 : 2;
  }
  const OPTIONS = { snapshot: { type: "boolean" }, against: { type: "string" }, out: { type: "string" }, json: { type: "boolean" }, force: { type: "boolean" }, help: { type: "boolean", short: "h" } };
  const { values: flags, positionals } = cliParse("design-diff", argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: true }));
  if (!cliOnce("design-diff", argv, OPTIONS, USAGE)) return 2;
  if (!cliNoEmpty("design-diff", flags, USAGE, positionals)) return 2;
  const stray = flags.snapshot ? [flags.against !== void 0 ? "--against" : "", flags.out !== void 0 ? "--out" : "", flags.json ? "--json" : ""].filter(Boolean) : [flags.force ? "--force" : ""].filter(Boolean);
  if (stray.length) {
    console.error(`design-diff: ${stray.join(", ")} ${stray.length > 1 ? "do" : "does"} not go with ${flags.snapshot ? "--snapshot, which copies files and writes no report" : "a diff: it is --snapshot's"}
${USAGE}`);
    return 2;
  }
  if (flags.snapshot) {
    const force = !!flags.force;
    const requested = positionals;
    if (!requested.length) {
      console.error(USAGE);
      return 2;
    }
    const entries = /* @__PURE__ */ new Map();
    const add = (file2, follows) => {
      const key = path5.resolve(file2), had = entries.get(key);
      if (!had) entries.set(key, { file: file2, ...ifDefined("follows", follows) });
      else if (had.follows !== void 0 && follows === void 0) entries.set(key, { file: had.file });
    };
    for (const r of requested) {
      if (isDirectory(r)) {
        for (const f of exportSetFiles(r)) add(f);
        continue;
      }
      add(r);
      const screenSiblings = !DS_FILE_NAMES.includes(path5.basename(r));
      for (const f of siblingFilesOf(r)) add(f, screenSiblings ? path5.resolve(r) : void 0);
    }
    for (const r of requested) if (isDirectory(r) && !exportSetFiles(r).length) console.error(`design-diff: ${r} holds no ${MERGED_VARIABLES_FILE}, design-system or library files \u2014 nothing to snapshot there (first pull?)`);
    for (const { file: f } of entries.values()) {
      if (fs7.existsSync(f) && snapshotPath(f) === null) {
        console.error(`design-diff: ${f} is not under a design/ directory that holds an export (looked above the file and above ${process.cwd()}) \u2014 run this from the project root, or name the file by its path inside design/export/`);
        return 2;
      }
    }
    let refused = 0, missing = 0;
    const refusedKeys = /* @__PURE__ */ new Set();
    for (const [key, { file: f, follows }] of entries) {
      if (!fs7.existsSync(f)) {
        console.error(`design-diff: ${f} not found \u2014 nothing to snapshot (first pull?)`);
        missing++;
        continue;
      }
      const dest = snapshotPath(f);
      if (dest === null) continue;
      fs7.mkdirSync(path5.dirname(dest), { recursive: true });
      let identical = false;
      if (fs7.existsSync(dest)) {
        try {
          identical = Buffer.compare(fs7.readFileSync(dest), fs7.readFileSync(f)) === 0;
        } catch {
        }
      }
      const replacing = fs7.existsSync(dest) && !identical;
      const rel = path5.relative(process.cwd(), dest), prevOf = (p) => p + ".prev";
      let spent = false, demoted = false;
      if (identical && follows === void 0) {
        const mark = diffedHash(dest);
        if (mark !== null && fs7.existsSync(prevOf(dest)) && !fs7.existsSync(prevOf(dest) + DIFFED)) {
          try {
            fs7.writeFileSync(prevOf(dest) + DIFFED, mark + "\n");
            demoted = true;
          } catch {
          }
        }
        fs7.rmSync(dest + DIFFED, { force: true });
      }
      if (replacing) {
        spent = follows === void 0 && isSpent(f, dest);
        if (follows !== void 0 ? refusedKeys.has(follows) : !force && !spent) {
          if (follows === void 0) {
            const unreadable = readJson(dest, anyJson);
            const shared = path5.basename(f) === MERGED_VARIABLES_FILE ? ` (every screen and design-system pull merges into ${MERGED_VARIABLES_FILE}, so a pull for another screen changes it too)` : "";
            console.error(!("doc" in unreadable) ? `design-diff: ${rel} ${unreadable.error} \u2014 there is nothing in it to protect, and no diff can use it: re-take it with --snapshot --force.` : diffedSince(f, dest) ? `design-diff: ${rel} was already diffed against an earlier export, and ${f} was re-pulled since${shared} \u2014 refusing to overwrite it. Run the diff now (its report lists the earlier sync's changes again), then snapshot again.` : `design-diff: ${rel} already exists, would change, and no diff has used it yet${shared} \u2014 refusing to overwrite it. Run the diff now, then snapshot again (--force replaces it without a diff, the old one is kept as .prev).`);
            refused++;
            refusedKeys.add(key);
          }
          continue;
        }
        const keepPrev = follows === void 0;
        for (const [from, to] of [[dest, prevOf(dest)], [dest + ".assets.json", prevOf(dest + ".assets.json")]]) {
          try {
            if (keepPrev && fs7.existsSync(from)) fs7.copyFileSync(from, to);
            else if (!keepPrev) fs7.rmSync(to, { force: true });
          } catch {
          }
        }
        try {
          if (spent) fs7.copyFileSync(dest + DIFFED, prevOf(dest) + DIFFED);
          else fs7.rmSync(prevOf(dest) + DIFFED, { force: true });
        } catch {
        }
      }
      if (!identical) {
        fs7.copyFileSync(f, dest);
        fs7.rmSync(dest + DIFFED, { force: true });
      }
      let n = 0;
      try {
        const parsed = readJsonOrNull(f, isScreen);
        if (parsed) {
          const h = assetHashes(f, parsed).hashes;
          n = Object.keys(h).length;
          fs7.writeFileSync(dest + ".assets.json", JSON.stringify(h, null, 2) + "\n");
        }
      } catch {
      }
      console.log(`snapshot: ${f} -> ${path5.relative(process.cwd(), dest)}${n ? ` (+ ${n} asset hash(es))` : ""}${identical ? " (unchanged)" : replacing ? " (replaced)" : ""}`);
      if (spent || demoted) console.log(`  the old snapshot (spent by the last diff) is kept as ${rel}.prev, never used as a baseline \u2014 if the last sync was stopped before its report was applied, diff against it: --against ${rel}.prev`);
    }
    return refused || missing ? 1 : 0;
  }
  const { against, out } = flags;
  const json = !!flags.json;
  const file = positionals[0];
  if (!file) {
    console.error(USAGE);
    return 2;
  }
  if (!cliArity("design-diff", positionals, 1, 1, USAGE)) return 2;
  if (isDirectory(file)) {
    if (against) {
      console.error(`design-diff: --against takes one file \u2014 a directory diffs each file against its own snapshot or git HEAD copy.
${USAGE}`);
      return 2;
    }
    return diffDirectory(file, json, out);
  }
  const current = readJsonFile(file, "export");
  if (against) readJsonFile(against, "baseline (--against)");
  const c = compareFile(file, current, against, process.cwd());
  if ("error" in c) {
    console.error(`design-diff: ${file}: ${c.error}`);
    return 2;
  }
  if ("none" in c) {
    console.error(`design-diff: nothing to compare ${file} against \u2014 ${noBaselineHint(file)}; for now pass --against <an older copy>.`);
    return 2;
  }
  const result = c.result;
  const text = json ? JSON.stringify(result, null, 2) + "\n" : markdown(result, `${file} vs ${result.against}`);
  if (!writeReport(out, text, () => `${JSON.stringify(result.summary)}${result.warnings.length ? ` \u2014 ${result.warnings.length} warning(s), read them` : ""}`)) return 1;
  if (!against) markDiffed(file, process.cwd());
  return 0;
}
if (import.meta.main) runCli(main, { name: "design-diff" });
export {
  assetHashes,
  diffCatalog,
  diffDocs,
  diffHygiene,
  diffManifest,
  diffScreens,
  diffStyles,
  diffTokens,
  directoryMarkdown,
  exportSetFiles,
  main,
  markdown,
  previous,
  redrawnAssets,
  snapshotPath
};

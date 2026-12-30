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
function findExportDir(cwd) {
  const modern = path.join(cwd, EXPORT_DIR);
  const legacy2 = path.join(cwd, DESIGN_DIR);
  const modernExists = looksLikeExportDir(modern);
  const legacyExists = looksLikeExportDir(legacy2);
  if (modernExists) return { dir: modern, layout: "export-subdir", rel: EXPORT_DIR, parallelLegacy: legacyExists };
  if (legacyExists) return { dir: legacy2, layout: "legacy-flat", rel: DESIGN_DIR };
  return { dir: modern, layout: "none", rel: EXPORT_DIR };
}

// bridge/src/json-util.ts
function isRecord(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function ifDefined(key, v) {
  const o = {};
  if (v !== void 0) o[key] = v;
  return o;
}

// bridge/src/unreadable.ts
function unreadableIn(roots) {
  const out = { layers: [], props: [] };
  const visit = (n, under) => {
    if (!n || typeof n !== "object") return;
    const hidden = under || !!n.hidden;
    if (n.unreadable !== void 0) out.layers.push({ id: n.id, name: n.name, why: n.unreadable, hidden });
    if (n.propsUnreadable) out.props.push({ id: n.id, name: n.name, hidden });
    if (Array.isArray(n.tableCells)) {
      const lost = n.tableCells.reduce((all, row) => all.concat(row.map((c) => c.unreadable).filter((w) => w !== void 0)), []);
      if (lost[0] !== void 0) out.layers.push({ id: n.id, name: n.name, why: lost[0], hidden, cells: lost.length });
    }
    if (Array.isArray(n.children)) for (const c of n.children) visit(c, hidden);
  };
  for (const r of roots) visit(r, false);
  return out;
}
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

// bridge/src/export-reader.ts
var PAGES = "pages";
var INDEX = "index.json";
function exportRoot(dir, cwd = process.cwd()) {
  return path2.resolve(cwd, dir || process.env.FIGMA_EXPORT_DIR || findExportDir(cwd).rel);
}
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
var rootIndexFile = (exportRoot2) => path2.join(exportRoot2, PAGES, INDEX);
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
function readExportIndex(exportRoot2) {
  const root = exportRoot2;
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
  const label2 = (v) => typeof v === "string" && v ? v : void 0;
  const rootLabel = rootDoc ? label2(rootDoc.file) ?? label2(rootDoc.sourceFile) : void 0;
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

// design-to-code/export-shape.ts
function screenRoots(doc) {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}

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
  (function go(node, parentHidden, path4, ancestors, under, beneath) {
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
      path: path4,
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
    for (const [i, kid] of kids.entries()) go(kid, hidden, (path4 ? path4 + " > " : "") + pathOf(kid, i), chain, inside2, memo(() => beneathOf(node, kids, i)));
  })(root, false, root ? pathOf(root, 0) : "", [], () => NOTHING, () => []);
}
function walkWithHidden(root, fn, opts) {
  walk(root, fn, false, opts);
}
function walkNodes(roots, visit) {
  for (const r of roots || []) {
    walkWithHidden(r, (n, c) => {
      const above = c.ancestors.findLast((a) => a.node.type === "INSTANCE");
      visit(n, { parent: c.parent, hidden: c.hidden, hiddenRoot: c.hidden && !c.parentHidden, insideInstance: above ? above.node.id || null : null });
    });
  }
}

// design-to-code/cli-args.ts
import path3 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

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
  console.count = (label2 = "default") => {
    const n = (counts.get(label2) ?? 0) + 1;
    counts.set(label2, n);
    write(out, `${label2}: ${n}`);
  };
  console.countReset = (label2 = "default") => {
    counts.delete(label2);
  };
  const timers = /* @__PURE__ */ new Map();
  const elapsed = (label2) => {
    const t = timers.get(label2);
    return t === void 0 ? null : `${label2}: ${(performance.now() - t).toFixed(3)}ms`;
  };
  console.time = (label2 = "default") => {
    timers.set(label2, performance.now());
  };
  console.timeLog = (label2 = "default", ...a) => {
    const e = elapsed(label2);
    if (e === null) write(err, `Warning: No such label '${label2}' for console.timeLog()`);
    else write(out, [e, ...a.map((x) => format(x))].join(" "));
  };
  console.timeEnd = (label2 = "default") => {
    const e = elapsed(label2);
    timers.delete(label2);
    write(e === null ? err : out, e ?? `Warning: No such label '${label2}' for console.timeEnd()`);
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
var pause = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/cli-args.ts
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var siblingScript = (name) => path3.join(path3.dirname(SELF), name + path3.extname(SELF));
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

// design-to-code/flow-map.ts
import { parseArgs as parseArgs2 } from "node:util";
var EDGE_NAVIGATIONS = /* @__PURE__ */ new Set(["navigate", "swap", "overlay"]);
var LISTED_TYPES = /* @__PURE__ */ new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "GROUP"]);
var SCREEN_TYPES = /* @__PURE__ */ new Set(["FRAME", "INSTANCE", "GROUP"]);
function actionsOf(node, hidden, out) {
  const visit = (a, trigger, conditional) => {
    if (!a || typeof a !== "object") return;
    out.push({ node, action: a, trigger, conditional, hidden });
    for (const block of Array.isArray(a.conditionalBlocks) ? a.conditionalBlocks : []) {
      const inner = block && Array.isArray(block.actions) ? block.actions : [];
      for (const next of inner) visit(next, trigger, true);
    }
  };
  for (const r of Array.isArray(node.reactions) ? node.reactions : []) {
    if (!r || typeof r !== "object") continue;
    for (const a of Array.isArray(r.actions) ? r.actions : []) visit(a, r.trigger || "unknown", false);
  }
}
function flowMap(root) {
  const index = readExportIndex(root);
  const warnings = [];
  if (!index.indexed) warnings.push(index.rootProblem ? `pages/index.json is unusable: ${index.rootProblem}` : "no pages/index.json under the export root \u2014 nothing to map (pass the directory that holds pages/, e.g. design/export)");
  for (const p of index.problems) if (p.error !== index.rootProblem) warnings.push(`${p.file}: ${p.error}`);
  const screens = /* @__PURE__ */ new Map();
  const newScreen = (id, name, exported2, row) => {
    const s = {
      id,
      name,
      ...row && row.page ? { page: row.page } : {},
      ...row && row.pageId ? { pageId: row.pageId } : {},
      ...row && row.file ? { file: row.file } : {},
      exported: exported2,
      outbound: [],
      inbound: [],
      overlays: [],
      back: 0,
      close: 0,
      urls: []
    };
    screens.set(id, s);
    return s;
  };
  const edges = [];
  const holder = /* @__PURE__ */ new Map();
  const inSection = /* @__PURE__ */ new Map();
  const typeOf = /* @__PURE__ */ new Map();
  const rowIds = new Set(index.rows.map((r) => r.id));
  for (const row of index.rows) {
    if (screens.has(row.id) || inSection.has(row.id)) continue;
    const file = index.fileOf(row);
    const read = file === null ? null : readJson(file, isScreenDoc);
    const roots = read && "doc" in read ? screenRoots(read.doc) : [];
    const units = [];
    const open = (n) => {
      if (n.type === "SECTION") {
        for (const c of Array.isArray(n.children) ? n.children : []) open(c);
        return;
      }
      if (LISTED_TYPES.has(String(n.type)) && !rowIds.has(String(n.id))) units.push({ node: n, id: String(n.id), name: n.name });
    };
    const sectionRow = row.type === "SECTION" || !row.type && roots.length === 1 && roots[0]?.type === "SECTION";
    if (sectionRow) for (const r of roots) open(r);
    else units.push({ node: null, id: row.id, name: row.name });
    for (const u of units) {
      if (screens.has(u.id)) continue;
      newScreen(u.id, u.name, true, row);
      if (u.node) inSection.set(u.id, row);
      const t = u.node ? u.node.type : row.type;
      if (t) typeOf.set(u.id, String(t));
    }
    if (file === null) {
      warnings.push(`screen '${row.name}' (${row.id}): its index row's file ${JSON.stringify(row.file ?? null)} does not resolve inside the export \u2014 its reactions are not in the map`);
      continue;
    }
    if (!read || !("doc" in read)) {
      warnings.push(`${row.file}: ${read ? read.error : "unreadable"} \u2014 its reactions are not in the map`);
      continue;
    }
    const lost = unreadableIn(roots).layers.filter((l) => l.cells === void 0);
    if (lost.length) warnings.push(`${row.file}: Figma could not read ${lost.length} layer(s) (${namedLayers(lost)}) \u2014 a link on or inside one is not in the map`);
    for (const u of units) {
      const from = screens.get(u.id);
      if (!from) continue;
      const found = [];
      walkNodes(u.node ? [u.node] : roots, (n, ctx) => {
        const id = String(n.id);
        if (id !== u.id && !holder.has(id)) holder.set(id, u.id);
        actionsOf(n, ctx.hidden, found);
      });
      collect(from, found);
    }
  }
  function collect(from, found) {
    for (const f of found) {
      const a = f.action;
      if (a.type === "back") {
        from.back++;
        continue;
      }
      if (a.type === "close") {
        from.close++;
        continue;
      }
      if (a.type === "url") {
        if (typeof a.url === "string" && !from.urls.includes(a.url)) from.urls.push(a.url);
        continue;
      }
      if (a.type !== "node" || typeof a.destinationId !== "string" || !a.destinationId) continue;
      const navigation = a.navigation || "navigate";
      if (!EDGE_NAVIGATIONS.has(navigation)) continue;
      const edge = {
        from: from.id,
        fromName: from.name,
        layer: f.node.name,
        layerId: String(f.node.id),
        trigger: f.trigger,
        navigation,
        to: a.destinationId,
        ...ifDefined("toName", a.destination),
        exported: false,
        ...f.conditional ? { conditional: true } : {},
        ...f.hidden ? { hidden: true } : {}
      };
      edges.push(edge);
    }
  }
  const where = (id) => {
    if (inSection.has(id) || index.isExported(id) && screens.has(id)) return { exported: true };
    const inScreen = holder.get(id);
    return inScreen === void 0 ? { exported: false } : { exported: true, inScreen };
  };
  for (const e of edges) Object.assign(e, where(e.to));
  for (const e of edges) {
    const { from: _from, fromName: _fromName, ...link } = e;
    const src = screens.get(e.from);
    if (src) {
      src.outbound.push(link);
      if (e.navigation === "overlay" && !src.overlays.includes(e.to)) src.overlays.push(e.to);
    }
    const dst = screens.get(e.inScreen ?? e.to) || newScreen(e.to, e.toName || e.to, false);
    if (!dst.exported && dst.name === dst.id && e.toName) dst.name = e.toName;
    dst.inbound.push({
      from: e.from,
      fromName: e.fromName,
      layer: e.layer,
      layerId: e.layerId,
      trigger: e.trigger,
      navigation: e.navigation,
      ...e.conditional ? { conditional: true } : {},
      ...e.hidden ? { hidden: true } : {}
    });
  }
  const entryPoints = index.flows.map((fl) => ({ flow: fl.name, nodeId: fl.nodeId, ...ifDefined("page", fl.page), ...ifDefined("pageId", fl.pageId), ...where(fl.nodeId) }));
  for (const fl of index.flows) {
    const s = screens.get(where(fl.nodeId).inScreen ?? fl.nodeId) || newScreen(fl.nodeId, fl.name, false);
    s.flowStarts = [...s.flowStarts || [], fl.name];
  }
  const reached = /* @__PURE__ */ new Set();
  const queue = index.flows.map((fl) => where(fl.nodeId).inScreen ?? fl.nodeId);
  while (queue.length) {
    const id = queue.shift();
    if (id === void 0 || reached.has(id)) continue;
    reached.add(id);
    for (const l of screens.get(id)?.outbound || []) if (!reached.has(l.inScreen ?? l.to)) queue.push(l.inScreen ?? l.to);
  }
  const all = [...screens.values()];
  const exported = all.filter((s) => s.exported);
  if (index.indexed && !index.flows.length) warnings.push("the export carries no prototype flows (pages/index.json `flows`) \u2014 `unreached` is empty because there is no start to reach from; add a flow starting point in Figma and re-pull, or read `inbound` (a screen nothing leads to has none)");
  const unknown = index.flowsUnknownPages;
  if (index.indexed && unknown.length) {
    const pages = unknown.map((p) => `'${p.page ?? "(no page)"}'${p.pageId ? ` (${p.pageId})` : ""}`).join(", ");
    warnings.push(`the prototype flows of page(s) ${pages} are not in the export (a later walk replaced the root index's flows, or only single-screen pulls filed the page) \u2014 their screens are left out of \`unreached\`; re-walk those pages (--page, or --all-pages) to map their flow starts`);
  }
  const flowsUnknown = new Set(index.rows.filter((r) => !index.flowsKnown(r)).map((r) => r.id));
  const unknownFlows = (id) => flowsUnknown.has(inSection.get(id)?.id ?? id);
  const screensOnly = exported.filter((s) => {
    const t = typeOf.get(s.id);
    return t === void 0 || SCREEN_TYPES.has(t);
  });
  const unreached = index.flows.length ? screensOnly.filter((s) => !reached.has(s.id) && !unknownFlows(s.id)).map((s) => s.id) : [];
  const deadEnds = screensOnly.filter((s) => !s.outbound.length && !s.back && !s.close && !s.urls.length).map((s) => s.id);
  const notExported = all.filter((s) => !s.exported && s.inbound.length).map((s) => ({ id: s.id, ...s.name !== s.id ? { name: s.name } : {}, referencedBy: [...new Set(s.inbound.map((i) => i.from))] }));
  return {
    exportRoot: root,
    indexed: index.indexed,
    entryPoints,
    screens: all,
    notExported,
    unreached,
    deadEnds,
    summary: { screens: all.length, exported: exported.length, edges: edges.length, overlays: edges.filter((e) => e.navigation === "overlay").length, notExported: notExported.length, unreached: unreached.length, deadEnds: deadEnds.length },
    warnings
  };
}
var label = (s) => s.replace(/["[\]{}<>|]/g, " ").trim() || "?";
function flowMarkdown(m) {
  const ids = /* @__PURE__ */ new Map();
  const idOf = (id) => {
    let k = ids.get(id);
    if (!k) {
      k = `s${ids.size + 1}`;
      ids.set(id, k);
    }
    return k;
  };
  const nameOf = new Map(m.screens.map((s) => [s.id, s.name]));
  const L = ["# Screen flow", "", `${m.summary.exported} exported screen(s), ${m.summary.edges} edge(s) (${m.summary.overlays} overlay), ${m.entryPoints.length} flow start(s).`, ""];
  L.push("```mermaid", "flowchart LR");
  for (const s of m.screens) {
    const text = label(s.name) + (s.exported ? "" : " (not exported)");
    L.push(`  ${idOf(s.id)}${s.exported ? `["${text}"]` : `(["${text}"])`}`);
  }
  for (const s of m.screens) {
    const seen = /* @__PURE__ */ new Set();
    for (const l of s.outbound) {
      const to = l.inScreen ?? l.to;
      const key = l.navigation + "|" + to;
      if (seen.has(key)) continue;
      seen.add(key);
      L.push(`  ${idOf(s.id)} ${l.navigation === "overlay" ? "-.->" : "-->"}|${l.navigation}| ${idOf(to)}`);
    }
  }
  L.push("```", "");
  const list = (title, rows) => {
    if (rows.length) L.push(`## ${title}`, "", ...rows.map((r) => `- ${r}`), "");
  };
  const named = (id) => `${nameOf.get(id) ?? id} (${id})`;
  list("Flow starts", m.entryPoints.map((e) => `${e.flow} \u2192 ${named(e.nodeId)}${e.inScreen ? ` in ${named(e.inScreen)}` : ""}${e.exported ? "" : " \u2014 NOT exported"}`));
  list("Overlays", m.screens.filter((s) => s.overlays.length).map((s) => `${named(s.id)} opens ${s.overlays.map(named).join(", ")}`));
  list("Destinations not exported", m.notExported.map((n) => `${named(n.id)} \u2014 from ${n.referencedBy.map(named).join(", ")}`));
  list("Exported screens no flow reaches", m.unreached.map(named));
  list("Dead ends (no way out)", m.deadEnds.map(named));
  list("Warnings", m.warnings);
  return L.join("\n");
}
function main(argv) {
  const usage = `usage: ${scriptCmd("flow-map")} [<design/export dir>] [--md]
  the screen-flow graph of the export (default: FIGMA_EXPORT_DIR, else this project's design/export) as JSON:
  entryPoints, screens[] with outbound/inbound edges and overlays, notExported, unreached, deadEnds
  --md  print a short markdown summary with a mermaid flowchart instead of the JSON`;
  const options = { md: { type: "boolean" }, help: { type: "boolean", short: "h" } };
  const { values, positionals } = cliParse("flow-map", argv, options, usage, 2, (args) => parseArgs2({ args, options, allowPositionals: true }));
  if (values.help) {
    console.log(usage);
    return 0;
  }
  if (!cliArity("flow-map", positionals, 0, 1, usage)) return 2;
  const root = exportRoot(positionals[0]);
  const m = flowMap(root);
  if (!m.indexed) {
    console.error(`error  ${m.warnings[0] ?? "no export index"} (${root})`);
    return 1;
  }
  for (const w of m.warnings) console.error(`warn   ${w}`);
  process.stdout.write((values.md ? flowMarkdown(m) : JSON.stringify(m, null, 2)) + "\n");
  return 0;
}
if (import.meta.main) runCli(main, { name: "flow-map" });
export {
  flowMap,
  flowMarkdown,
  main
};

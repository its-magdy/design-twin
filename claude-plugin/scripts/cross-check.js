// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/cross-check.ts
import fs8 from "node:fs";
import path7 from "node:path";

// design-to-code/screen-inputs.ts
import fs7 from "node:fs";
import path5 from "node:path";

// bridge/src/project-layout.ts
import fs from "node:fs";
import path from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path.join(DESIGN_DIR, "target.json");
var MAP_FILE = path.join(DESIGN_DIR, "codeconnect.local.json");
var LEGACY_MAP_FILE = "codeconnect.local.json";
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
function findMapFile(cwd) {
  const modern = path.join(cwd, MAP_FILE);
  if (fs.existsSync(modern)) return { file: modern, rel: MAP_FILE, legacy: false };
  const legacy2 = path.join(cwd, LEGACY_MAP_FILE);
  if (fs.existsSync(legacy2)) return { file: legacy2, rel: LEGACY_MAP_FILE, legacy: true };
  return { file: modern, rel: MAP_FILE, legacy: false, missing: true };
}

// bridge/src/json-util.ts
function nullProto() {
  return /* @__PURE__ */ Object.create(null);
}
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

// design-to-code/catalog-input.ts
import fs3 from "node:fs";

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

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
function readJsonOrNull(file, guard) {
  const r = readJson(file, guard);
  return "doc" in r ? r.doc : null;
}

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
var pause = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/catalog-input.ts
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
function readOptionalDoc(file, what, guard) {
  return fs3.existsSync(file) ? readDocFile(file, what, guard) : null;
}

// design-to-code/design-system-dir.ts
import fs5 from "node:fs";
import path3 from "node:path";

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

// design-to-code/export-shape.ts
function screenRoots(doc) {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}
function screenExportOf(doc) {
  return isScreenExport(doc) ? doc : null;
}

// bridge/src/hex-color.ts
function formatHex(c) {
  const to = (x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0");
  const a = Math.round(c.a * 255);
  return "#" + to(c.r) + to(c.g) + to(c.b) + (a < 255 ? to(a) : "");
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
function clampOpacityPct(n) {
  return Math.min(100, Math.max(0, n));
}
function composeAlpha(alpha, opacityPct) {
  return alpha * (clampOpacityPct(opacityPct) / 100);
}
function compositeOver(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
  };
}
function luminance(c) {
  const ch = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}
function contrastRatio(a, b) {
  const la = luminance(a), lb = luminance(b);
  const hi = Math.max(la, lb), lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

// design-to-code/text-runs.ts
var BLANK = /^[\s\u200b-\u200d\u2060\ufeff]*$/;
var oneName = (t) => {
  const n = Array.isArray(t) && t.length === 1 ? t[0] : t;
  return typeof n === "string" && n ? n : null;
};
function paintOf(r, font) {
  let solids = [], byEye = false, token = null;
  const stack = Array.isArray(r.fills) && r.fills.length > 0;
  const paints = stack ? r.fills ?? [] : font.color ? [{ type: "solid", color: font.color }] : [];
  for (const p of paints) {
    if (!p || p.visible === false || p.opacity === 0) continue;
    if (p.type !== "solid") {
      byEye = true;
      continue;
    }
    const c = parseHex(p.color);
    if (!c || c.a <= 0) continue;
    const under = solids[0];
    if (p.blend) byEye = true;
    else if (c.a >= 1) {
      solids = [c];
      byEye = false;
      token = stack ? oneName(p.tokens?.color) : oneName(r.tokens?.fills);
    } else if (solids.length === 1 && under && under.a >= 1) {
      solids = [compositeOver(c, under)];
      token = null;
    } else {
      token = solids.length ? null : stack ? oneName(p.tokens?.color) : oneName(r.tokens?.fills);
      solids.push(c);
    }
  }
  return { solids, byEye, token: byEye ? null : token };
}
function drawnRuns(n) {
  const out = [];
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    if (!r || typeof r.text !== "string" || BLANK.test(r.text)) continue;
    const font = r.font || {};
    const paint = paintOf(r, font);
    if (!paint.byEye && !paint.solids.length && font.color) continue;
    out.push({ text: r.text, font, ...paint, key: paint.byEye ? JSON.stringify(r.fills) : paint.solids.map(formatHex).join() });
  }
  return out;
}
var isClear = (p) => !p || p.visible === false || p.opacity === 0 || (p.type === "solid" ? parseHex(p.color)?.a === 0 : p.type === "gradient" && Array.isArray(p.stops) && p.stops.length > 0 && p.stops.every((s) => parseHex(s?.color)?.a === 0));
function unseenText(n) {
  const layer = Array.isArray(n.fills) ? n.fills : [];
  const runs = Array.isArray(n.runs) && n.runs.length ? n.runs : [{ ...ifDefined("text", n.text), ...ifDefined("font", n.font) }];
  const worded = runs.filter((r) => typeof r?.text !== "string" || !BLANK.test(r.text));
  const clear = (r) => {
    const color = r?.font?.color;
    const solids = layer.filter((p) => p?.type === "solid");
    const stack = Array.isArray(r?.fills) && r.fills.length ? r.fills : (solids.length ? solids.some((p) => p.color === color) : color === void 0) ? layer : [];
    return stack.length ? stack.every(isClear) : parseHex(color)?.a === 0;
  };
  return !worded.length ? "blank" : worded.every(clear) ? "clear" : null;
}
function colouredRuns(n) {
  const runs = drawnRuns(n);
  const paints = new Set(runs.map((r) => r.key));
  if (runs[0]?.key !== "") paints.delete("");
  return paints.size > 1 ? runs : null;
}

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
function paintedInside(under, layers, tokenColor) {
  const faded = (base, p, o) => o >= 1 ? p : o <= 0 || !p.painted ? base : { color: fade(base.color, p.color, o), complex: base.complex || p.complex, painted: true };
  let at = { color: under, complex: false, painted: false };
  const bases = [];
  for (const [i, f] of layers.entries()) {
    if (i > 0) for (const s of f.beneath) at = faded(at, paintLayer(at, s, tokenColor), layerOpacity(s));
    bases.push({ base: at, o: layerOpacity(f.node) });
    at = paintLayer(at, f.node, tokenColor);
  }
  for (const { base, o } of bases.reverse()) at = faded(base, at, o);
  return at.painted ? { color: at.color, complex: at.complex } : null;
}
function paintLayer(base, n, tokenColor) {
  if (n.type === "TEXT") return base;
  if (n.unreadable !== void 0) return { ...base, complex: true, painted: true };
  let { color, complex, painted } = base;
  const fills = (Array.isArray(n.fills) ? n.fills : []).filter(Boolean);
  const nodeTok = n.tokens && typeof n.tokens.fills === "string" && n.tokens.fills ? n.tokens.fills : null;
  const lt = !fills.length && nodeTok && tokenColor ? tokenColor(nodeTok) : null;
  if (lt && lt.a > 0) {
    color = compositeOver(lt, color);
    painted = true;
    if (lt.a >= 1) complex = false;
  }
  for (const f of fills) {
    if (isClear(f)) continue;
    if (f.type !== "solid") {
      complex = true;
      painted = true;
      continue;
    }
    const c = parseHex(f.color);
    if (!c || c.a <= 0) continue;
    color = compositeOver(c, color);
    painted = true;
    if (c.a >= 1) complex = false;
  }
  return { color, complex, painted };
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
  (function go(node, parentHidden, path8, ancestors, under, beneath) {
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
      path: path8,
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
    for (const [i, kid] of kids.entries()) go(kid, hidden, (path8 ? path8 + " > " : "") + pathOf(kid, i), chain, inside2, memo(() => beneathOf(node, kids, i)));
  })(root, false, root ? pathOf(root, 0) : "", [], () => NOTHING, () => []);
}
function walkVisible(root, fn, opts) {
  walk(root, fn, true, opts);
}

// design-to-code/doc-guards.ts
function optArrayOf(x, each) {
  return x === void 0 || Array.isArray(x) && x.every(each);
}
var optObj = (x) => x === void 0 || isJsonObject(x);
var optStr = (x) => x === void 0 || typeof x === "string";
var anyObject = (x) => isJsonObject(x);
var isAlias = (v) => !!v && typeof v === "object" && "aliasOf" in v && typeof v.aliasOf === "string";
var isComposed = (v) => {
  if (!v || typeof v !== "object" || !("composed" in v)) return false;
  const c = v.composed;
  if (!c || typeof c !== "object" || !("color" in c) || !("opacity" in c)) return false;
  const colorOk = typeof c.color === "string" || isAlias(c.color);
  const opacityOk = typeof c.opacity === "number" || isAlias(c.opacity);
  return colorOk && opacityOk && (isAlias(c.color) || isAlias(c.opacity));
};
var NUMERIC_TEXT = /^-?\d+(?:\.\d+)?$/;
function isVariable(x) {
  return isJsonObject(x) && typeof x.name === "string" && typeof x.type === "string" && isJsonObject(x.values) && optStr(x.collection) && optArrayOf(x.extensions, anyObject);
}
function isVariableCollection(x) {
  return isJsonObject(x) && typeof x.name === "string" && isStringArray(x.modes);
}
function isTokensDoc(x) {
  return isJsonObject(x) && optArrayOf(x.variables, isVariable) && optArrayOf(x.collections, isVariableCollection) && optArrayOf(x._slices, anyObject) && optArrayOf(x._conflicts, anyObject) && (x.hygiene === void 0 || isStringArray(x.hygiene));
}
isTokensDoc.expected = "a token catalog: an object whose `variables` (each {name, type, values}) and `collections` (each {name, modes[]}), when present, are arrays";
function isCatalogComponent(x) {
  return isJsonObject(x) && typeof x.name === "string" && optStr(x.key) && optStr(x.id) && optObj(x.props) && optArrayOf(x.variants, anyObject);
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
  return isJsonObject(x) && optArrayOf(x.heavy, (h) => isJsonObject(h) && typeof h.file === "string" && typeof h.bytes === "number" && (h.paths === void 0 || typeof h.paths === "number") && (h.embeddedRaster === void 0 || typeof h.embeddedRaster === "number")) && optArrayOf(x.files, (f) => isJsonObject(f) && typeof f.file === "string" && optStr(f.node));
}
isScreenAssetsDoc.expected = "a screen asset manifest: an object whose `heavy` ({file, bytes}) and `files` ({file, node?}), when present, are arrays";
function isLibrariesIndex(x) {
  return isJsonObject(x) && Array.isArray(x.libraries) && x.libraries.every((r) => isJsonObject(r) && typeof r.dir === "string" && optStr(r.libraryName) && (r.collectionKeys === void 0 || isStringArray(r.collectionKeys)));
}
isLibrariesIndex.expected = "a library index: an object with a `libraries` array of {dir, libraryName?, collectionKeys?}";
var SEVERITIES = ["blocker", "warning", "info"];
function isAuditOverridesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.overrides) && x.overrides.every((o) => isJsonObject(o) && typeof o.code === "string" && typeof o.severity === "string" && SEVERITIES.includes(o.severity) && typeof o.reason === "string" && o.reason.trim() !== "" && ["nodeId", "token", "component", "collection", "mode", "category", "state", "screen", "decidedBy", "decidedAt"].every((k) => optStr(o[k])));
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
  return isJsonObject(x) && isJsonObject(x.viewport) && isNum(x.viewport.w) && isNum(x.viewport.h) && isNum(x.scrollWidth) && isNum(x.clientWidth) && typeof x.overflowX === "string" && typeof x.scrollable === "boolean" && Array.isArray(x.offenders) && x.offenders.every((o) => isJsonObject(o) && typeof o.path === "string" && (o.dt === null || typeof o.dt === "string") && isNum(o.right)) && optStr(x.compatMode);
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
  return isJsonObject(x) && optArrayOf(x.nodes, (n) => isJsonObject(n) && typeof n.nodeId === "string") && optArrayOf(x.components, anyObject) && optArrayOf(x.interactions, anyObject) && (x.artifacts === void 0 || Array.isArray(x.artifacts)) && optStr(x.mode) && optStr(x.expectationSha256);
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
  return Array.isArray(x) && x.every((c) => isJsonObject(c) && optStr(c.setName) && optStr(c.name) && optStr(c.nodeId) && (c.present === void 0 || typeof c.present === "boolean"));
}
isMeasuredComponentList.expected = "component evidence: a JSON array of {setName|nodeId, present: true|false}";
function isVerifyReport(x) {
  return isJsonObject(x) && optStr(x.schema) && optStr(x.verdict) && optStr(x.screen) && optStr(x.nodeId) && optStr(x.headline) && (x.why === void 0 || isStringArray(x.why)) && (x.integrity === void 0 || isStringArray(x.integrity)) && optArrayOf(x.deltas, anyObject) && optObj(x.inputs);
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
  if (Array.isArray(x.tokens) && !x.tokens.every((t) => isJsonObject(t) && (t.figmaName === null || optStr(t.figmaName)))) return "is not a valid plan: a `tokens` row's `figmaName` must be a string";
  if (Array.isArray(x.components) && !x.components.every((c) => isJsonObject(c) && typeof c.name === "string")) return "is not a valid plan: every `components` row needs its `name`";
  if (isJsonObject(x.anchors) && !Object.values(x.anchors).every(isJsonObject)) return "is not a valid plan: every `anchors` entry must be an object";
  if (x.auditGate !== void 0 && x.auditGate !== null && !isJsonObject(x.auditGate)) return "is not a valid plan: `auditGate` must be an object or null";
  if (x.target !== void 0 && x.target !== null && typeof x.target !== "string" && !isJsonObject(x.target)) return "is not a valid plan: `target` must be a profile name, an object or null";
  if (x.tagging !== void 0 && x.tagging !== null && !(isJsonObject(x.tagging) && (x.tagging.off === void 0 || typeof x.tagging.off === "boolean") && optStr(x.tagging.reason))) return 'is not a valid plan: `tagging` must be {"off": true, "reason": "\u2026"}';
  if (Array.isArray(x.tokens) && !x.tokens.every((t) => isJsonObject(t) && optStr(t.acknowledged))) return "is not a valid plan: a `tokens` row's `acknowledged` must be a string (the reason)";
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
  return isJsonObject(x) && reqStr(x.nodeId) && reqStr(x.field) && x.designed !== void 0 && x.built !== void 0 && reqStr(x.exportContentSha256) && reqStr(x.reason) && reqStr(x.decidedBy) && reqStr(x.decidedAt) && (x.tolerance === void 0 || typeof x.tolerance === "number" && x.tolerance >= 0) && optStr(x.cause);
}
isPlanWaiver.expected = "a plan waiver {nodeId, field, designed, built, exportContentSha256, reason, decidedBy, decidedAt, tolerance?, cause?}";
function isPlanDescope(x) {
  return isJsonObject(x) && reqStr(x.nodeId) && reqStr(x.trigger) && optStr(x.destinationId) && reqStr(x.exportContentSha256) && reqStr(x.reason) && reqStr(x.decidedBy) && reqStr(x.decidedAt);
}
isPlanDescope.expected = "a plan descope {nodeId, trigger, destinationId?, exportContentSha256, reason, decidedBy, decidedAt}";
function isStringRecord(x) {
  return isJsonObject(x) && Object.values(x).every((v) => typeof v === "string");
}
isStringRecord.expected = "an object of strings";

// bridge/src/export-reader.ts
import fs4 from "node:fs";
import path2 from "node:path";
var PAGES = "pages";
var INDEX = "index.json";
function resolveInside(base, rel, within = base) {
  const root = path2.resolve(within), file = path2.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path2.sep) ? file : null;
}
var inside = (root, rel) => typeof rel === "string" && rel && !path2.isAbsolute(rel) ? resolveInside(root, rel) : null;
var relOf = (root, file) => path2.relative(root, file).split(path2.sep).join("/");
var problemOf = (root, file, read) => "error" in read && !read.missing ? { file: relOf(root, file), error: read.error } : null;
var optStr2 = (x) => x === void 0 || typeof x === "string";
var isIndexRowLike = (x) => isRecord(x) && typeof x.id === "string" && typeof x.name === "string";
var isRowList = (x) => Array.isArray(x) && x.every((r) => r === null || isIndexRowLike(r));
var isFlowLike = (x) => isRecord(x) && typeof x.nodeId === "string" && typeof x.name === "string" && optStr2(x.page) && optStr2(x.pageId);
var isPagesRootIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && Array.isArray(x.pageDirs) && x.pageDirs.every((d) => isRecord(d) && optStr2(d.dir) && optStr2(d.index)) && (x.layers === void 0 || isRowList(x.layers)) && optStr2(x.exportedAt),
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
var hasExportIndex = (exportRoot) => fs4.existsSync(rootIndexFile(exportRoot));
function pagesRootOfScreen(screenFile) {
  const pages = path2.dirname(path2.dirname(path2.resolve(screenFile)));
  return path2.basename(pages) === PAGES ? path2.dirname(pages) : null;
}
function exportRootOfScreen(screenFile) {
  const root = pagesRootOfScreen(screenFile);
  return root !== null && hasExportIndex(root) ? root : null;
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
    dirs = fs4.readdirSync(path2.join(root, PAGES), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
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
        t = f === null ? -1 : fs4.statSync(f).mtimeMs;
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

// bridge/src/library-layout.ts
var ROOT = "libraries";
var INDEX2 = "index.json";
var { TOKENS: TOKENS2, HYGIENE: HYGIENE2 } = DESIGN_SYSTEM_FILES;
var COMPONENTS = "components.json";
var LIBRARY_FILE_NAMES = [TOKENS2, ...STYLE_KINDS.map((row) => row.file), COMPONENTS, HYGIENE2, INDEX2];

// design-to-code/design-system-dir.ts
var { TOKENS: TOKENS3, COMPONENTS_LOCAL: COMPONENTS_LOCAL2, COMPONENTS_LIBRARY: COMPONENTS_LIBRARY2 } = DESIGN_SYSTEM_FILES;
var STYLES_TEXT = STYLE_KIND_ROWS.text.file;
function designSystemFiles(dir) {
  const local = path3.join(dir, COMPONENTS_LOCAL2);
  const isLibrary = !fs5.existsSync(local) && fs5.existsSync(path3.join(dir, COMPONENTS));
  return {
    tokens: path3.join(dir, TOKENS3),
    components: isLibrary ? path3.join(dir, COMPONENTS) : local,
    componentsLibrary: path3.join(dir, COMPONENTS_LIBRARY2),
    stylesText: path3.join(dir, STYLES_TEXT),
    componentsFile: isLibrary ? COMPONENTS : COMPONENTS_LOCAL2,
    isLibrary
  };
}
function readDesignSystemDir(dir) {
  const f = designSystemFiles(dir);
  return {
    tokens: readOptionalDoc(f.tokens, "design-system tokens", isTokensDoc),
    components: readOptionalDoc(f.components, "component catalog", isComponentsCatalog),
    componentsLibrary: readOptionalDoc(f.componentsLibrary, "library component catalog", isComponentsCatalog),
    stylesText: readOptionalDoc(f.stylesText, "text styles", isTextStylesDoc),
    componentsFile: f.componentsFile,
    isLibrary: f.isLibrary
  };
}
function exportRootOf(screenFile, dsDir) {
  const roots = [];
  if (screenFile) {
    const pages = path3.dirname(path3.dirname(screenFile));
    if (path3.basename(pages) === "pages") roots.push(path3.dirname(pages));
  }
  if (dsDir) {
    const parent = path3.dirname(path3.normalize(dsDir));
    roots.push(path3.basename(parent) === ROOT ? path3.dirname(parent) : parent);
  }
  return roots.find((r) => fs5.existsSync(path3.join(r, ROOT, INDEX2))) ?? null;
}
function findLibraryExports(screenFile, dsDir) {
  const root = exportRootOf(screenFile, dsDir);
  if (!root) return [];
  const index = readJsonOrNull(path3.join(root, ROOT, INDEX2), isLibrariesIndex);
  if (!index) return [];
  return index.libraries.filter((r) => r.dir && r.dir !== "." && r.dir !== ".." && !/[\\/]/.test(r.dir)).map((r) => {
    const rel = path3.join(root, ROOT, r.dir).split(path3.sep).join("/");
    return { rel, name: r.libraryName || r.dir, collectionKeys: r.collectionKeys || [], components: readJsonOrNull(path3.join(rel, COMPONENTS), isComponentsCatalog) };
  });
}

// design-to-code/map-validate-core.ts
var STATUSES = ["active", "deprecated", "needs-review"];
var KEYS = {
  root: ["version", "figmaFileKey", "components"],
  entry: ["figma", "code", "props", "variantOverrides", "childrenByLayer", "status", "note"],
  figma: ["key", "id", "name", "unstable"],
  code: ["module", "export", "targets"],
  target: ["module", "export"],
  vo: ["when", "code"],
  voCode: ["module", "export"],
  children: ["layerNamePattern", "slot"],
  prop: Object.assign(nullProto(), {
    enum: ["kind", "codeProp", "values", "default", "omitDefault"],
    boolean: ["kind", "codeProp", "default", "omitDefault"],
    string: ["kind", "codeProp"],
    instance: ["kind", "codeProp", "slot"]
  })
};
var PROP_KINDS = Object.keys(KEYS.prop);
var isStr = (v) => typeof v === "string";
var isBool = (v) => typeof v === "boolean";
var noExtra = (obj, allowed, at, err) => {
  if (!Array.isArray(allowed)) return;
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(`${at}.${k}`, "unknown property (additionalProperties:false)");
};
var optStrings = (obj, keys, at, err) => {
  for (const k of keys) if (obj[k] !== void 0 && !isStr(obj[k])) err(`${at}.${k}`, "must be a string");
};
function validateMap(map) {
  const errors = [];
  const err = (path8, message) => errors.push({ path: path8, message });
  if (!isRecord(map)) return { ok: false, errors: [{ path: "", message: "map must be an object" }] };
  noExtra(map, KEYS.root, "", err);
  if (map.version !== 1) err("version", "must be 1");
  if (map.figmaFileKey !== void 0 && !isStr(map.figmaFileKey)) err("figmaFileKey", "must be a string");
  if (!isRecord(map.components)) {
    err("components", "must be an object");
    return { ok: false, errors };
  }
  for (const key of Object.keys(map.components)) {
    const e = map.components[key];
    const at = `components.${key}`;
    if (!isRecord(e)) {
      err(at, "entry must be an object");
      continue;
    }
    noExtra(e, KEYS.entry, at, err);
    if (!isRecord(e.figma)) err(`${at}.figma`, "required object");
    else {
      noExtra(e.figma, KEYS.figma, `${at}.figma`, err);
      if (!isStr(e.figma.name)) err(`${at}.figma.name`, "required string");
      optStrings(e.figma, ["key", "id"], `${at}.figma`, err);
      if (e.figma.unstable !== void 0 && !isBool(e.figma.unstable)) err(`${at}.figma.unstable`, "must be a boolean");
    }
    if (!isRecord(e.code)) err(`${at}.code`, "required object");
    else {
      noExtra(e.code, KEYS.code, `${at}.code`, err);
      if (!isStr(e.code.module)) err(`${at}.code.module`, "required string");
      if (!isStr(e.code.export)) err(`${at}.code.export`, "required string");
      if (e.code.targets !== void 0) {
        if (!isRecord(e.code.targets)) err(`${at}.code.targets`, "must be an object");
        else for (const t of Object.keys(e.code.targets)) {
          const tv = e.code.targets[t], ta = `${at}.code.targets.${t}`;
          if (!isRecord(tv)) err(ta, "must be an object");
          else {
            noExtra(tv, KEYS.target, ta, err);
            optStrings(tv, ["module", "export"], ta, err);
          }
        }
      }
    }
    if (e.status !== void 0 && (!isStr(e.status) || !STATUSES.includes(e.status))) err(`${at}.status`, `must be one of ${STATUSES.join("|")}`);
    optStrings(e, ["note"], at, err);
    if (e.props !== void 0) {
      if (!isRecord(e.props)) err(`${at}.props`, "must be an object");
      else for (const pn of Object.keys(e.props)) validateProp(e.props[pn], `${at}.props.${pn}`, err);
    }
    if (e.variantOverrides !== void 0) {
      if (!Array.isArray(e.variantOverrides)) err(`${at}.variantOverrides`, "must be an array");
      else e.variantOverrides.forEach((vo, i) => {
        const va = `${at}.variantOverrides[${i}]`;
        if (!isRecord(vo)) {
          err(va, "must be an object");
          return;
        }
        noExtra(vo, KEYS.vo, va, err);
        if (!isRecord(vo.when)) err(`${va}.when`, "required object");
        else for (const wk of Object.keys(vo.when)) if (!isStr(vo.when[wk])) err(`${va}.when.${wk}`, "value must be a string");
        if (!isRecord(vo.code)) err(`${va}.code`, "required object");
        else {
          noExtra(vo.code, KEYS.voCode, `${va}.code`, err);
          if (!isStr(vo.code.module)) err(`${va}.code.module`, "required string");
          if (!isStr(vo.code.export)) err(`${va}.code.export`, "required string");
        }
      });
    }
    if (e.childrenByLayer !== void 0) {
      if (!isRecord(e.childrenByLayer)) err(`${at}.childrenByLayer`, "must be an object");
      else {
        noExtra(e.childrenByLayer, KEYS.children, `${at}.childrenByLayer`, err);
        optStrings(e.childrenByLayer, ["layerNamePattern", "slot"], `${at}.childrenByLayer`, err);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
function validateProp(p, at, err) {
  if (!isRecord(p)) {
    err(at, "prop must be an object");
    return;
  }
  const allowed = typeof p.kind === "string" ? KEYS.prop[p.kind] : void 0;
  if (!Array.isArray(allowed)) {
    err(`${at}.kind`, `must be one of ${PROP_KINDS.join("|")}`);
    return;
  }
  noExtra(p, allowed, at, err);
  if (p.kind !== "instance" && !isStr(p.codeProp)) err(`${at}.codeProp`, "required string");
  if (p.kind === "instance" && p.codeProp !== void 0 && !isStr(p.codeProp)) err(`${at}.codeProp`, "must be a string");
  if (p.kind === "instance" && p.slot !== void 0 && !isStr(p.slot)) err(`${at}.slot`, "must be a string");
  if (p.kind === "enum") {
    if (p.values !== void 0 && !isRecord(p.values)) err(`${at}.values`, "must be an object (VARIANT option -> code value)");
    else if (isRecord(p.values)) for (const k of Object.keys(p.values)) {
      const t = typeof p.values[k];
      if (p.values[k] !== null && !["string", "number", "boolean"].includes(t)) err(`${at}.values.${k}`, "value must be string|number|boolean|null");
    }
    if (p.default !== void 0 && !["string", "number", "boolean"].includes(typeof p.default)) err(`${at}.default`, "must be string|number|boolean");
  }
  if (p.kind === "boolean" && p.default !== void 0 && !isBool(p.default)) err(`${at}.default`, "must be a boolean");
  if ((p.kind === "enum" || p.kind === "boolean") && p.omitDefault !== void 0 && !isBool(p.omitDefault)) err(`${at}.omitDefault`, "must be a boolean");
}
function isCodeConnectMap(x) {
  return validateMap(x).ok;
}
isCodeConnectMap.expected = "a valid component map (the map-validate script lists what is wrong with it)";

// design-to-code/slice-sources.ts
import fs6 from "node:fs";
import path4 from "node:path";
function sourcesOf(doc, docPath) {
  const out = /* @__PURE__ */ new Map();
  const add = (key, screen) => {
    if (typeof key !== "string" || !key || !screen) return;
    const list = out.get(key) || [];
    if (!list.includes(screen)) list.push(screen);
    out.set(key, list);
  };
  const base = docPath ? path4.dirname(docPath) : ".";
  for (const sl of doc && Array.isArray(doc._slices) ? doc._slices : []) {
    if (!sl) continue;
    let read = false;
    if (typeof sl.file === "string") {
      const slice = readJsonOrNull(path4.join(base, sl.file.replace(/\.json$/, ".vars.json")), isTokensDoc);
      if (slice) {
        for (const v of slice.variables || []) add(v.key, sl.screen);
        read = true;
      }
    }
    if (!read) for (const k of Array.isArray(sl.keys) ? sl.keys : []) add(k, sl.screen);
  }
  for (const c of doc && Array.isArray(doc._conflicts) ? doc._conflicts : []) {
    for (const vr of c && "variants" in c && c.variants || []) for (const sc of vr.screens || []) add(vr.key, sc);
  }
  if (!out.size && docPath && /\.vars\.json$/.test(docPath)) {
    for (const v of doc && doc.variables || []) add(v.key, path4.basename(docPath, ".vars.json"));
  }
  return out;
}
function variablesContext(screenFiles, varsFile, opts) {
  const invalid = [];
  const readTokens = (f) => {
    if (!f) return null;
    const r = readJson(f, isTokensDoc);
    if ("doc" in r) return r.doc;
    if (!r.missing) invalid.push({ file: f, error: r.error });
    return null;
  };
  const files = screenFiles || [];
  const own = files.map((f) => readTokens(screenSiblingFile(String(f), "vars")));
  let variablesPath = varsFile || null;
  const firstFile = files[0];
  if (!variablesPath && firstFile !== void 0) {
    const exportRoot = path4.resolve(path4.dirname(firstFile), "..", "..");
    const rootVars = path4.join(exportRoot, MERGED_VARIABLES_FILE);
    const sibling = path4.join(path4.dirname(firstFile), MERGED_VARIABLES_FILE);
    if (fs6.existsSync(rootVars)) variablesPath = rootVars;
    else if (fs6.existsSync(sibling)) variablesPath = sibling;
    else if (opts && opts.sliceFallback && files.length === 1 && own[0]) variablesPath = screenSiblingFile(String(firstFile), "vars");
  }
  const variablesDoc = readTokens(variablesPath);
  let staleLegacy = null;
  if (firstFile !== void 0) {
    const legacy2 = path4.join(path4.resolve(path4.dirname(firstFile), "..", ".."), "..", MERGED_VARIABLES_FILE);
    if (fs6.existsSync(legacy2) && path4.resolve(legacy2) !== path4.resolve(variablesPath || "")) staleLegacy = legacy2;
  }
  return { own, variablesPath, variablesDoc, sliceSources: variablesDoc ? sourcesOf(variablesDoc, variablesPath) : null, staleLegacy, invalid };
}

// design-to-code/screen-inputs.ts
function exportSiblings(files) {
  const checked = new Set(files.map((f) => path5.resolve(f)));
  const roots = /* @__PURE__ */ new Set();
  for (const f of checked) {
    const root = exportRootOfScreen(f);
    if (root !== null) roots.add(root);
  }
  if (!roots.size) return null;
  return () => {
    const out = [];
    const seen = new Set(checked);
    for (const root of roots) {
      const ix = readExportIndex(root);
      for (const row of ix.rows) {
        const file = ix.fileOf(row);
        if (file === null || seen.has(file)) continue;
        seen.add(file);
        const doc = readJsonOrNull(file, isScreenDoc);
        if (doc) out.push({ doc, label: path5.basename(file, ".json") });
      }
    }
    return out;
  };
}
function designSystemDirOf(firstFile, named) {
  if (named) return { dir: named, given: true };
  const shown = (abs) => {
    const rel = path5.relative(process.cwd(), abs);
    return rel && !rel.startsWith("..") && !path5.isAbsolute(rel) ? rel.split(path5.sep).join("/") : abs;
  };
  const root = firstFile === void 0 ? null : pagesRootOfScreen(firstFile);
  const dir = root !== null ? path5.join(root, DESIGN_SYSTEM_DIR) : path5.resolve(findExportDir(process.cwd()).rel, DESIGN_SYSTEM_DIR);
  return fs7.existsSync(dir) && fs7.statSync(dir).isDirectory() ? { dir: shown(dir), given: false } : null;
}
function readScreenInputs(files, flags = {}) {
  const ctx = variablesContext(files, flags.variables, { sliceFallback: true });
  if (ctx.invalid.length) return { errors: ctx.invalid.map((bad) => `error  variables: '${bad.file}' ${bad.error}`) };
  const notes = [];
  if (ctx.variablesPath) notes.push(`variables: ${ctx.variablesPath}`);
  else notes.push("note  no variables: no variables.json at the export root or beside the screen (pass --variables)");
  if (ctx.staleLegacy) notes.push(`warn  ${ctx.staleLegacy} also exists and was NOT used (stale sibling of design/export/) \u2014 remove it or re-pull into design/export/.`);
  const screens = files.map((f, i) => ({
    file: f,
    doc: readDocFile(f, "screen export", isScreenDoc),
    label: path5.basename(f, ".json"),
    ...ctx.own[i] ? { vars: ctx.own[i] } : {},
    assets: readJsonOrNull(screenSiblingFile(f, "assets"), isScreenAssetsDoc)
  }));
  for (const f of files) {
    const older = olderThanIndexed(f);
    if (older) notes.push(`warn  ${older}`);
  }
  const firstFile = files[0];
  const at = designSystemDirOf(firstFile, flags.designSystem);
  const designSystem = at === null ? null : { ...readDesignSystemDir(at.dir), ...at };
  if (at === null) notes.push(`note  no design system: none given, and no ${DESIGN_SYSTEM_DIR}/ beside the export (pass --design-system)`);
  else if (at.given && !fs7.existsSync(at.dir)) notes.push(`note  --design-system ${at.dir} does not exist \u2014 no design system was read`);
  else notes.push(`design system: ${at.dir}${at.given ? "" : " (found beside the export; pass --design-system to choose another)"}`);
  const libraries = findLibraryExports(firstFile, at?.dir);
  let map = null, mapFile = null;
  if (flags.map) {
    map = readDocFile(flags.map, "component map", isCodeConnectMap);
    mapFile = flags.map;
  } else {
    const found = findMapFile(process.cwd());
    const r = found.missing ? null : readJson(found.rel, isCodeConnectMap);
    if (r && "doc" in r) {
      map = r.doc;
      mapFile = found.rel;
      notes.push(`map: ${found.rel}`);
    } else if (r) notes.push(`warn  ${found.rel} ${r.error} \u2014 proposals are not labelled alreadyMapped${flags.mapFlag ? " (pass --map to fail on it)" : ""}`);
  }
  return {
    inputs: {
      screens,
      variables: ctx.variablesDoc,
      variablesPath: ctx.variablesPath,
      sliceSources: ctx.sliceSources,
      designSystem,
      libraries,
      map,
      mapFile,
      siblings: exportSiblings(files),
      notes
    }
  };
}
function crossCheckInputOf(c, fallback = {}) {
  const ds = c.designSystem;
  return {
    screens: c.screens,
    variables: c.variables ?? null,
    variablesPath: c.variablesPath ?? null,
    sliceSources: c.sliceSources ?? null,
    tokens: ds?.tokens ?? null,
    components: ds?.components || fallback.components || null,
    componentsLibrary: ds?.componentsLibrary ?? null,
    stylesText: ds?.stylesText ?? null,
    ...ds?.componentsFile !== void 0 ? { componentsFile: ds.componentsFile } : {},
    ...ds?.isLibrary !== void 0 ? { designSystemIsLibrary: ds.isLibrary } : {},
    map: c.map ?? null,
    siblings: c.siblings ?? null
  };
}

// design-to-code/cli-args.ts
import path6 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var siblingScript = (name) => path6.join(path6.dirname(SELF), name + path6.extname(SELF));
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

// design-to-code/cross-check.ts
import { parseArgs as parseArgs2 } from "node:util";

// design-to-code/map-util.ts
var alnumKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
function getOrInit(m, k, init) {
  const have = m.get(k);
  if (have !== void 0) return have;
  const made = init();
  m.set(k, made);
  return made;
}

// design-to-code/component-match.ts
function visibleInstances(doc, label) {
  const out = [];
  const visit = (n) => {
    if (n.type === "INSTANCE" && n.mainComponent) {
      const mc = n.mainComponent;
      out.push({
        screen: label,
        nodeId: n.id,
        layer: n.name,
        name: mc.setName || mc.name || n.name,
        ...ifDefined("key", mc.key),
        ...ifDefined("setKey", mc.setKey),
        remote: mc.remote === true,
        variant: parseVariant(n.component) || parseVariant(mc.variant),
        props: n.props && typeof n.props === "object" ? n.props : {}
      });
    }
  };
  for (const r of screenRoots(doc)) walkVisible(r, visit);
  return out;
}
function parseVariant(s) {
  if (isJsonObject(s)) {
    const out2 = Object.fromEntries(Object.entries(s).filter((e) => typeof e[1] === "string"));
    return Object.keys(out2).length ? out2 : null;
  }
  if (!s || typeof s !== "string" || !s.includes("=")) return null;
  const out = {};
  for (const part of s.split(/,\s*(?=[^,=]+=)/)) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return Object.keys(out).length ? out : null;
}
var baseProp = (p) => String(p).split("#")[0] ?? "";
var SHARED_PAGE = /shared|style ?guide|foundation|core|global|design.?system|librar|banner|badge/i;
function signature(inst, cand) {
  const props = {};
  for (const [k, v] of Object.entries(cand.props || {})) {
    props[k] = v;
    if (props[baseProp(k)]?.type !== "VARIANT") props[baseProp(k)] = v;
  }
  const reasons = [];
  let score = 40, verified = true;
  reasons.push("name matches catalog entry verbatim");
  const variant = inst.variant;
  if (variant) {
    const axes = Object.keys(variant);
    const known = axes.filter((k) => props[k] && props[k].type === "VARIANT");
    if (known.length === axes.length) {
      score += 25;
      reasons.push(`all ${axes.length} variant prop name(s) exist as VARIANT props`);
    } else {
      verified = false;
      score += known.length ? 10 : -15;
      reasons.push(known.length ? `${known.length}/${axes.length} variant prop names exist` : "variant prop names are NOT on this candidate");
    }
    const bad = Object.entries(variant).filter(([k, val]) => {
      const d = props[k];
      return d && d.type === "VARIANT" && !(d.options || []).includes(val);
    }).map(([k]) => k);
    if (known.length && !bad.length) {
      score += 25;
      reasons.push(`variant value(s) ${known.map((k) => `${k}=${variant[k]}`).join(", ")} are in the option list`);
    } else if (bad.length) {
      verified = false;
      score -= 20;
      reasons.push(`variant value(s) not in option list (${bad.map((k) => `${k}=${variant[k]}`).join(", ")})`);
    }
  } else if (cand.type === "COMPONENT") {
    score += 15;
    reasons.push("instance has no variant string and the catalog entry is a plain COMPONENT");
  } else {
    verified = false;
    reasons.push(`instance sets no variant but the catalog entry is a ${cand.type}`);
  }
  const own = Object.keys(inst.props || {}).filter((k) => !variant || !(k in variant));
  if (own.length) {
    const typed = own.filter((k) => {
      const base = baseProp(k), d = props[k] ?? (k !== base && Object.hasOwn(inst.props, base) ? void 0 : props[base]), v = inst.props[k];
      if (!d) return false;
      if (typeof v === "boolean") return d.type === "BOOLEAN";
      return d.type === "TEXT" || d.type === "INSTANCE_SWAP" || d.type === "VARIANT";
    });
    if (typed.length === own.length) {
      score += 15;
      reasons.push(`all ${own.length} non-variant prop name(s) exist on the definition`);
    } else {
      verified = false;
      score += typed.length ? 5 : -10;
      reasons.push(typed.length ? `${typed.length}/${own.length} non-variant prop names exist with a matching type` : "none of the instance prop names exist on this definition");
    }
  }
  if (SHARED_PAGE.test(String(cand.page || ""))) {
    score += 5;
    reasons.push(`lives on a shared page (${cand.page})`);
  }
  return { verified, score, reasons };
}
var sigOf = (c) => JSON.stringify(Object.entries(c.props || {}).map(([k, v]) => [baseProp(k), v.type, v.options || null]).sort());
function matchByNameAndSignature(instances, catalog, library) {
  const comps = catalog && catalog.components || [];
  const byName = /* @__PURE__ */ new Map();
  comps.forEach((c, i) => {
    getOrInit(byName, c.name, () => []).push(Object.assign({ _order: i }, c));
  });
  const catKeys = new Set(comps.map((c) => c.key).filter((k) => !!k));
  const libKeys = new Set((library && library.components || []).map((c) => c.key).filter((k) => !!k));
  const libNames = new Set((library && library.components || []).map((c) => c.name));
  const groups = /* @__PURE__ */ new Map();
  for (const inst of instances) {
    const group = groups.get(inst.name);
    if (group) group.push(inst);
    else groups.set(inst.name, [inst]);
  }
  const rows = [];
  for (const [name, list] of groups) {
    const byKey = list.some((i) => catKeys.has(i.key ?? "") || catKeys.has(i.setKey ?? ""));
    const row = {
      name,
      instances: list.length,
      nodeIds: list.map((i) => i.nodeId),
      screens: [...new Set(list.map((i) => i.screen).filter((s) => !!s))],
      instanceKeys: [...new Set(list.map((i) => i.setKey || i.key).filter((k) => !!k))],
      remote: list.every((i) => i.remote),
      byKey,
      match: null,
      alternatives: [],
      reasons: []
    };
    const cands = byName.get(name) || [];
    if (!cands.length) {
      const inLibrary = list.some((i) => libKeys.has(i.key ?? "") || libKeys.has(i.setKey ?? ""));
      row.reasons.push(`no catalog entry named ${JSON.stringify(name)}`);
      row.reasons.push(inLibrary ? "its key IS in components.library.json \u2014 a third-party library both files consume, not the design system's own component" : libNames.has(name) ? "the name appears in components.library.json \u2014 a third-party library the design system consumes, not one of its own components" : "not a component of the exported design system (typically an external icon library) \u2014 expected, not a miss");
      rows.push(row);
      continue;
    }
    if (cands.length > 1) row.candidates = cands.map((c) => ({ ...ifDefined("id", c.id), ...ifDefined("key", c.key), name: c.name }));
    const [firstInst, ...otherInsts] = list;
    const scored = cands.map((c) => {
      const first = signature(firstInst, c);
      const per = [first, ...otherInsts.map((i) => signature(i, c))];
      return { c, verified: per.every((p) => p.verified), score: Math.min(...per.map((p) => p.score)), reasons: first.reasons, failing: per.find((p) => !p.verified) };
    }).sort((a, b) => Number(b.verified) - Number(a.verified) || b.score - a.score || a.c._order - b.c._order);
    const best = scored[0];
    if (best === void 0) throw new Error("component-match: a non-empty candidate list scored to nothing");
    if (!best.verified) {
      row.reasons.push(`${cands.length} catalog entr${cands.length === 1 ? "y is" : "ies are"} named ${JSON.stringify(name)}, but no prop signature agrees: ` + (best.failing ? best.failing.reasons.filter((r) => /NOT|not in|none of|\d+\/\d+|sets no variant/.test(r)).join("; ") : "signature mismatch") + " \u2014 a name alone is not a match");
      rows.push(row);
      continue;
    }
    const verifiedOnes = scored.filter((s) => s.verified);
    const runnerUp = verifiedOnes[1];
    const ties = verifiedOnes.filter((s) => s.score === best.score && s !== best);
    row.match = { ...ifDefined("id", best.c.id), ...ifDefined("key", best.c.key), name: best.c.name, type: best.c.type, ...ifDefined("page", best.c.page) };
    row.evidence = list.some((i) => i.variant || Object.keys(i.props || {}).length) ? "name+signature" : "name+no-props";
    row.reasons = best.reasons.slice();
    if (ties.length) {
      const identical = ties.every((t) => sigOf(t.c) === sigOf(best.c));
      row.reasons.push(identical ? `${ties.length + 1} catalog entries named "${name}" score identically \u2014 they are duplicates of one definition (same props, same variants); the first in the catalog is used` : `${ties.length + 1} catalog entries named "${name}" score identically with DIFFERENT signatures \u2014 the first in the catalog is used; confirm which one`);
      row.tie = identical ? "duplicate-definitions" : "different-signatures";
    } else if (scored.length > 1) {
      row.reasons.push(`beat ${scored.length - 1} same-named candidate(s)${runnerUp ? ` by ${best.score - runnerUp.score} pts` : " (their prop signatures do not agree)"}`);
    }
    row.alternatives = verifiedOnes.filter((s) => s !== best).map((s) => ({ ...ifDefined("id", s.c.id), ...ifDefined("key", s.c.key), ...ifDefined("page", s.c.page), score: s.score }));
    row.reasons.push("key lookup: " + (byKey ? "matched" : "NO MATCH (the instance's key is not in the catalog \u2014 re-keyed)"));
    rows.push(row);
  }
  const proposals = rows.filter((r) => !!r.match && !r.byKey);
  return {
    rows,
    proposals,
    summary: {
      instances: instances.length,
      names: rows.length,
      byKey: rows.filter((r) => r.byKey).length,
      proposed: proposals.length,
      proposedWithSignature: proposals.filter((r) => r.evidence === "name+signature").length,
      withCandidates: rows.filter((r) => (byName.get(r.name) || []).length).length,
      unmatched: rows.filter((r) => !r.match).length,
      remote: instances.filter((i) => i.remote).length
    }
  };
}
function nameVerdict(row) {
  if (row.match && row.tie === "different-signatures") {
    return { status: "ambiguous", reason: `several catalog entries named ${JSON.stringify(row.name)} agree with the instance equally but have DIFFERENT signatures \u2014 confirm which one` };
  }
  if (row.match) return { status: "matched", reason: `name + ${row.evidence === "name+no-props" ? "no props to check (a plain component)" : "prop signature"}${row.tie === "duplicate-definitions" ? "; same-named duplicates of one definition" : ""}` };
  const n = (row.candidates || []).length;
  if (n > 1) return { status: "ambiguous", reason: `${n} catalog entries are named ${JSON.stringify(row.name)} and none agrees with the instance's prop signature \u2014 confirm which one, if any` };
  const why = (row.reasons || []).find((r) => /no catalog entry named|no prop signature agrees/.test(r));
  return { status: "unmatched", reason: why || `no catalog entry named ${JSON.stringify(row.name)} agrees with the instance` };
}
var REKEY_MIN_PROPOSALS = 3;
var REKEY_MIN_SHARE = 0.5;
function isRekeyed(result) {
  const s = result.summary;
  return s.names > 0 && s.byKey / s.names <= 0.05 && s.proposedWithSignature >= REKEY_MIN_PROPOSALS && s.withCandidates > 0 && s.proposedWithSignature / s.withCandidates >= REKEY_MIN_SHARE;
}

// design-to-code/finding-id.ts
function findingIds(findings) {
  const seen = /* @__PURE__ */ new Map();
  return findings.map((f) => {
    const base = f.nodeId ? `${f.code}@${f.nodeId}` : f.code;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}~${n}`;
  });
}

// design-to-code/control-kind.ts
var TOGGLE_WORD = /\b(checkbox|check box|radio|switch|toggle)\b/i;
function controlKind(name) {
  const s = String(name || "");
  const toggle = TOGGLE_WORD.test(s);
  if (!toggle && /\b(select|dropdown|drop ?down|combo ?box|multi-?select|picker)\b/i.test(s.replace(/\bselect ?all\b/gi, ""))) return "select";
  if (/\b(input|text ?field|textfield|search|textarea)\b/i.test(s)) return "input";
  if (toggle) return "toggle";
  if (/\b(tab|tabs|segmented|nav ?item|navigation item)\b/i.test(s)) return "tab";
  if (/\blink\b/i.test(s)) return "link";
  if (/\b(button|btn|cta|icon ?button|chip)\b/i.test(s)) return "button";
  return null;
}
var isBoundaryKind = (a) => [a.name, a.mainComponent && a.mainComponent.setName, a.component].some((l) => {
  const k = controlKind(l);
  return k === "input" || k === "select" || k === "toggle";
});
function outermostControl(near) {
  for (let i = 0; i < near.length; i++) {
    const a = near[i];
    if (a && a.type === "INSTANCE" && isBoundaryKind(a)) return i;
  }
  for (let i = near.length - 1; i >= 0; i--) {
    const a = near[i];
    if (a && isBoundaryKind(a)) return i;
  }
  return -1;
}
var DISABLED_WORD = /^(disabled|inactive|is ?disabled)$/i;
var ON_VALUE = /^(true|yes|on)$/i;
function isDisabledLayer(layer) {
  for (const part of String(layer.mainComponent && layer.mainComponent.name || "").split(",")) {
    const [k = "", v = ""] = part.split("=").map((x) => x.trim());
    if (DISABLED_WORD.test(v) || DISABLED_WORD.test(k) && ON_VALUE.test(v)) return true;
  }
  for (const [k, v] of Object.entries(layer.props || {})) {
    if (DISABLED_WORD.test(k.trim()) && (v === true || typeof v === "string" && ON_VALUE.test(v.trim()))) return true;
    if (!layer.mainComponent && typeof v === "string" && /^disabled$/i.test(v.trim())) return true;
  }
  return false;
}

// bridge/src/mode-names.ts
var sharedCollectionName = (name, key) => name + " (" + key + ")";
function modeFor(modes, name, key) {
  if (!modes) return void 0;
  const own = key === void 0 ? void 0 : modes[sharedCollectionName(name, key)];
  return own !== void 0 ? own : modes[name];
}

// design-to-code/token-naming.ts
var KEY_TAG_LEN = 8;
var SUFFIX_SEP = { css: "-", native: "_" };
var CSS_IDENT = "\\u{c0}-\\u{d6}\\u{d8}-\\u{f6}\\u{f8}-\\u{37d}\\u{37f}-\\u{1fff}\\u{2070}-\\u{218f}\\u{2c00}-\\u{2fef}\\u{3001}-\\u{d7ff}\\u{f900}-\\u{fdcf}\\u{fdf0}-\\u{fffd}\\u{10000}-\\u{10ffff}";
var LETTER = `(?![\\p{Extended_Pictographic}\\p{Default_Ignorable_Code_Point}])(?=[${CSS_IDENT}])[\\p{L}\\p{N}]`;
var MARK = `(?!\\p{Default_Ignorable_Code_Point})(?=[${CSS_IDENT}])[\\p{Mn}\\p{Mc}]`;
var UNITS = new RegExp(`((?:[A-Za-z0-9]|${LETTER})(?:${MARK})*(?:[\\u200c\\u200d](?=${LETTER}))?)|[\\s\\S]`, "gu");
var HAS_LETTER = new RegExp(`[A-Za-z0-9]|${LETTER}`, "u");
var isAscii = (s) => /^[\x00-\x7f]*$/.test(s);
var composed = (s) => s.replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu, (w) => w.normalize("NFC"));
var unitsCache = /* @__PURE__ */ new Map();
function unitsOf(name) {
  let v = unitsCache.get(name);
  if (v === void 0) unitsCache.set(name, v = [...composed(name).matchAll(UNITS)].map((m) => ({ text: m[0], letter: m[1] !== void 0 })));
  return v;
}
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
function comparableName(name) {
  if (isAscii(name)) return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const units = unitsOf(name), letters = units.filter((u) => u.letter);
  return (letters.length ? letters : units.filter((u) => !isAscii(u.text))).map((u) => u.text).join("").toLowerCase().normalize("NFC");
}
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
function extensionValue(v, req) {
  for (const e of v.extensions || []) {
    const want = req.brand ? req.brand(e) ? req.mode : void 0 : modeFor(req.byCollection, e.collection, e.collectionKey);
    if (want === void 0) continue;
    const values = e.values || {};
    const lower = want.toLowerCase();
    const mode = values[want] !== void 0 ? want : Object.keys(values).find((m) => m.toLowerCase() === lower);
    const raw = mode === void 0 ? void 0 : values[mode];
    if (mode !== void 0 && raw !== void 0) return { mode, raw };
  }
  return void 0;
}
var cmpStr = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var definedModes = (v) => {
  const vals = v.values || {};
  return Object.keys(vals).filter((m) => vals[m] !== void 0);
};
var sameVariable = (a, b) => a === b || !!a.key && a.key === b.key;
var sameCollection = (a, b) => a.collectionKey && b.collectionKey ? a.collectionKey === b.collectionKey : a.collection !== void 0 && a.collection === b.collection;
function defaultAmong(v, modes, collections) {
  const hasDefault = (c) => c.default !== void 0 && modes.includes(c.default);
  const byKey = v.collectionKey ? collections.find((c) => c.key === v.collectionKey && hasDefault(c)) : void 0;
  return (byKey ?? (v.collection === void 0 ? void 0 : collections.find((c) => c.name === v.collection && hasDefault(c))))?.default;
}
var isLegacyRgba = (x) => !!x && typeof x === "object" && "r" in x && "g" in x && "b" in x && typeof x.r === "number" && typeof x.g === "number" && typeof x.b === "number";
function readColour(raw) {
  if (typeof raw === "string") return parseHex(raw);
  if (!isLegacyRgba(raw)) return null;
  const a = raw.a === void 0 ? 1 : Number(raw.a);
  return { r: raw.r * 255, g: raw.g * 255, b: raw.b * 255, a: Number.isNaN(a) ? 1 : a };
}
var readNumber = (raw) => {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && NUMERIC_TEXT.test(raw) ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
};
var isSourceList = (x) => Array.isArray(x);
var colourOf = (r) => r.fold ?? readColour(r.value);
function variableResolver(input) {
  const sources = isSourceList(input) ? input : [input];
  const byName = /* @__PURE__ */ new Map();
  const collections = [];
  let order = 0;
  for (const [source, src] of sources.entries()) {
    for (const v of src && src.variables || []) {
      if (!v || typeof v.name !== "string") continue;
      const list = byName.get(v.name);
      const entry = { v, source, order: order++ };
      if (list) list.push(entry);
      else byName.set(v.name, [entry]);
    }
    for (const c of src && src.collections || []) if (c) collections.push(c);
  }
  const entries = (name, referrer) => (byName.get(name) || []).filter((e) => !referrer || !sameVariable(e.v, referrer));
  function target(name, referrer) {
    const cands = entries(name, referrer);
    if (cands.length <= 1) return cands[0]?.v ?? null;
    const own = (e) => referrer && sameCollection(e.v, referrer) ? 0 : 1;
    return cands.slice().sort((a, b) => own(a) - own(b) || a.source - b.source || cmpStr(a.v.key || "", b.v.key || "") || a.order - b.order)[0]?.v ?? null;
  }
  function modeOf(v, req = {}) {
    const modes = definedModes(v);
    const fromFrame = v.collection === void 0 ? void 0 : modeFor(req.byCollection, v.collection, v.collectionKey);
    for (const want of [fromFrame, req.mode]) {
      if (want === void 0) continue;
      if (modes.includes(want)) return want;
      const lower = want.toLowerCase();
      const ci = modes.find((m) => m.toLowerCase() === lower);
      if (ci !== void 0) return ci;
    }
    if (modes.length === 1) return modes[0];
    const fallback = req.fallback ?? "first";
    if (fallback === "none") return void 0;
    const def = defaultAmong(v, modes, collections);
    if (def !== void 0 || fallback === "default") return def;
    return modes[0];
  }
  function walk2(v, req, seen) {
    const none = (mode2) => ({ value: void 0, variable: null, mode: mode2, via: [] });
    if (!v || seen.has(v)) return none();
    const ext = extensionValue(v, req);
    const mode = ext ? ext.mode : modeOf(v, req);
    if (mode === void 0) return none();
    const raw = ext ? ext.raw : (v.values || {})[mode];
    const next = new Set(seen).add(v);
    if (isAlias(raw)) {
      const r = walk2(target(raw.aliasOf, v), req, next);
      return { ...r, mode, via: [raw.aliasOf, ...r.via] };
    }
    if (isComposed(raw)) {
      const c = composed2(v, raw.composed, req, next);
      return c ? { value: formatHex(c), variable: v, mode, via: [], fold: c } : none(mode);
    }
    if (raw === void 0 || !!raw && typeof raw === "object" && "composed" in raw) return none(mode);
    return { value: raw, variable: v, mode, via: [] };
  }
  function composed2(owner, half, req, seen) {
    const c = isAlias(half.color) ? colourOf(walk2(target(half.color.aliasOf, owner), req, seen)) : readColour(half.color);
    const o = isAlias(half.opacity) ? readNumber(walk2(target(half.opacity.aliasOf, owner), req, seen).value) : readNumber(half.opacity);
    return c && o !== null ? { ...c, a: composeAlpha(c.a, o) } : null;
  }
  function closure(v) {
    const vars = [];
    let complete = true;
    const done = /* @__PURE__ */ new Set();
    const path8 = /* @__PURE__ */ new Set();
    const visit = (x) => {
      if (path8.has(x)) {
        complete = false;
        return;
      }
      if (done.has(x)) return;
      vars.push(x);
      path8.add(x);
      for (const val of [...Object.values(x.values || {}), ...extensionOverrides(x).map((o) => o.value)]) {
        const names = isAlias(val) ? [val.aliasOf] : isComposed(val) ? [val.composed.color, val.composed.opacity].filter(isAlias).map((a) => a.aliasOf) : [];
        for (const n of names) {
          const t = target(n, x);
          if (t) visit(t);
          else complete = false;
        }
      }
      path8.delete(x);
      done.add(x);
    };
    visit(v);
    return { vars, complete };
  }
  return {
    candidates: (name, referrer) => entries(name, referrer).map((e) => e.v),
    target,
    modeOf,
    resolve: (v, req = {}) => {
      const { value, variable, mode, via } = walk2(v, req, /* @__PURE__ */ new Set());
      return { value, variable, mode, via };
    },
    colour: (v, req = {}) => colourOf(walk2(v, req, /* @__PURE__ */ new Set())),
    number: (v, req = {}) => readNumber(walk2(v, req, /* @__PURE__ */ new Set()).value),
    closure
  };
}

// design-to-code/cross-check-core.ts
var SEVERITY_ORDER = { blocker: 0, warning: 1, info: 2 };
var ABSURD_NUMBER = 1e4;
var looseKey = (name) => comparableName(String(name || ""));
var WRONG_CATALOG_PCT = 5;
function crossCheck(input) {
  const screens = input.screens || [];
  const variables = input.variables || null;
  const tokens = input.tokens || null;
  const components = input.components || null;
  const componentsLibrary = input.componentsLibrary || null;
  const stylesText = input.stylesText || null;
  const catFile = input.componentsFile || "components.local.json";
  const LIST_LIBRARIES = "`dtwin list libraries --client <the screen's file>` (MCP: `figma_list_libraries`)";
  const EXPORT_LIBRARY = input.designSystemIsLibrary ? 'check that the library export you passed is the one the screen consumes (a DUPLICATED library file re-keys everything \u2014 re-export the original with `dtwin pull --as-library "<name>"`, CLI only)' : 'export it with `dtwin pull --as-library "<name>"` (CLI only \u2014 the MCP server has no library export)';
  const findings = [];
  const notChecked = [];
  const push = (severity, code, message, extra) => {
    findings.push(Object.assign({ severity, code, message }, extra || {}));
  };
  const usage = screenUsage(screens, variables, tokens);
  const cc = { input, screens, variables, tokens, components, componentsLibrary, stylesText, catFile, LIST_LIBRARIES, EXPORT_LIBRARY, findings, notChecked, push, ...usage };
  for (const s of screens) {
    const lost = unreadableIn(screenRoots(s.doc)), layers = lost.layers.filter((l) => !l.hidden), props = lost.props.filter((p) => !p.hidden);
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    if (layers.length) notChecked.push(`${layers.length} layer(s) of ${label} \u2014 Figma could not read them, so their tokens, fonts and components are unknown: ${namedLayers(layers)}. Fix them in Figma and pull again.`);
    if (props.length) notChecked.push(`the properties of ${props.length} instance(s) of ${label} \u2014 Figma could not read them (their component set has errors): ${namedLayers(props)}.`);
  }
  const sv = screenVariables(cc);
  const prov = collectionProvenance(cc, sv);
  foreignNameMap(cc, prov, sv);
  nameCollisions(cc, sv);
  danglingTokens(cc, sv);
  const { coverage, rekey, proposals } = catalogCoverage(cc);
  fontStrays(cc);
  textStyleStrays(cc);
  sentinelValues(cc);
  singleModeExport(cc, prov.screenColls);
  mixedModeBindings(screens, variables, tokens, push);
  contrastPerMode(screens, variables, tokens, push, cc.resolvedModes);
  contrastRendered(screens, variables, tokens, push);
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.code.localeCompare(b.code));
  const ids = findingIds(findings);
  findings.forEach((f, i) => {
    const id = ids[i];
    if (id !== void 0) f.id = id;
  });
  const count = (s) => findings.filter((f) => f.severity === s).length;
  return {
    summary: { blockers: count("blocker"), warnings: count("warning"), info: count("info") },
    coverage,
    // The confirmation list (catalog-rekeyed). Every entry starts unconfirmed; map-bootstrap.ts
    // --from-proposals stubs only the ones a person set "confirmed": true on.
    // Unconfirmed first (shared chrome before screen-only), already-mapped last.
    componentProposals: proposals,
    componentResidual: rekey && coverage.rekey && coverage.rekey.rekeyed ? rekey.rows.filter((r) => !r.match).map((r) => ({ name: r.name, instances: r.instances, reasons: r.reasons })) : [],
    findings,
    notChecked,
    inputs: {
      screens: screens.map((s) => s.label),
      variables: !!variables,
      tokens: !!tokens,
      components: !!components,
      stylesText: !!stylesText
    }
  };
}
function tokenBindings(n) {
  const out = [];
  const add = (map, field) => {
    for (const [k, v] of Object.entries(map || {})) for (const name of Array.isArray(v) ? v : [v]) if (typeof name === "string" && name) out.push([field ?? k, name]);
  };
  const paints = (list, field) => {
    for (const p of Array.isArray(list) ? list : []) {
      add(p?.tokens, field);
      if (p?.type === "gradient") for (const s of Array.isArray(p.stops) ? p.stops : []) add(s?.tokens, field);
    }
  };
  add(n.tokens);
  add(n.propTokens);
  add(n.textTokens);
  paints(n.fills, "fills");
  paints(n.strokes?.paints, "strokes");
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    add(r?.tokens);
    paints(r?.fills, "fills");
  }
  for (const e of Array.isArray(n.effects) ? n.effects : []) add(e?.tokens, "effects");
  for (const g of Array.isArray(n.layoutGrids) ? n.layoutGrids : []) add(g?.tokens, "layoutGrids");
  return out;
}
function screenUsage(screens, variables, tokens) {
  const usedTokenNames = /* @__PURE__ */ new Map();
  const hidingTokens = /* @__PURE__ */ new Map();
  const instances = [];
  const fonts = /* @__PURE__ */ new Map();
  const textStyles = /* @__PURE__ */ new Map();
  const resolvedModes = /* @__PURE__ */ new Map();
  for (const s of screens) {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen", seen = seenReader(s, variables, tokens);
    for (const root of screenRoots(s.doc)) {
      if (root && root.resolvedModes) {
        for (const [coll, mode] of Object.entries(root.resolvedModes)) {
          getOrInit(resolvedModes, coll, () => /* @__PURE__ */ new Set()).add(mode);
        }
      }
      walkVisible(root, (n, ctx) => {
        const shows = seen(n, ctx.ancestors, root.resolvedModes);
        for (const [field, name] of tokenBindings(n)) {
          const binds = shows.binds(field, name);
          if (!binds && !shows.hides(field, name)) continue;
          const at = getOrInit(binds ? usedTokenNames : hidingTokens, name, () => []);
          if (!at.some((u) => u.screen === label && u.nodeId === n.id && u.field === field)) at.push({ screen: label, nodeId: n.id, field });
        }
        if (!shows.words) return;
        if (n.font && n.font.family) fonts.set(n.font.family, (fonts.get(n.font.family) || 0) + 1);
        const ts = n.styles && n.styles.text;
        if (ts) textStyles.set(ts, (textStyles.get(ts) || 0) + 1);
      });
    }
  }
  const visible = [];
  screens.forEach((s) => {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    for (const i of visibleInstances(s.doc, label)) {
      visible.push(i);
      instances.push({ screen: label, nodeId: i.nodeId, name: i.layer, ...ifDefined("key", i.key), ...ifDefined("setKey", i.setKey), setName: i.name, propNames: Object.keys(i.props || {}) });
    }
  });
  return { usedTokenNames, hidingTokens, instances, fonts, textStyles, resolvedModes, visible };
}
function screenCollections({ screens, variables }, { varScope, screenVars }) {
  const union = variables && variables.collections || [];
  if (varScope === "union") return union;
  const of = (vars) => {
    const keys = /* @__PURE__ */ new Set(), names = /* @__PURE__ */ new Set();
    for (const v of vars) for (const at of v ? [v, ...v.extensions || []] : []) {
      if (at.collectionKey) keys.add(at.collectionKey);
      else if (at.collection) names.add(at.collection);
    }
    return union.filter((c) => c.key !== void 0 && keys.has(c.key) || names.has(c.name));
  };
  if (varScope !== "own") return of(screenVars);
  const out = [];
  for (const c of screens.flatMap((s) => s.vars?.collections ?? of(s.vars?.variables ?? []))) {
    if (!out.some((x) => x.key || c.key ? x.key === c.key : x.name === c.name)) out.push(c);
  }
  return out;
}
function collectionProvenance(cc, sv) {
  const { input, tokens, findings, notChecked, push, LIST_LIBRARIES, EXPORT_LIBRARY } = cc;
  const dsCollByKey = /* @__PURE__ */ new Map();
  const dsCollByName = /* @__PURE__ */ new Map();
  for (const c of tokens && tokens.collections || []) {
    if (c.key) dsCollByKey.set(c.key, c);
    if (c.name) dsCollByName.set(looseKey(c.name), c);
  }
  const screenColls = screenCollections(cc, sv);
  let foreignPatch = null;
  if (!tokens) {
    notChecked.push(
      "collection provenance \u2014 no design-system tokens.json was given, so nothing could verify that the screen's variables come from the design system you exported. Run `dtwin pull --design-system` and pass it."
    );
  } else if (!screenColls.length) {
    notChecked.push(
      input.variablesPath ? `collection provenance \u2014 ${input.variablesPath} was checked but carries no collections for this screen, so its own token library is unknown.` : `collection provenance \u2014 no variables.json was found (looked in design/export/variables.json), so the screen's own token library is unknown.`
    );
  } else {
    const foreign = [];
    for (const c of screenColls) {
      if (c.key && dsCollByKey.has(c.key)) continue;
      const twin = dsCollByName.get(looseKey(c.name));
      foreign.push({ name: c.name, ...ifDefined("key", c.key), ...ifDefined("twinKey", twin && twin.key), ...ifDefined("twinName", twin && twin.name) });
    }
    if (foreign.length) {
      const sameNameDifferentKey = foreign.filter((f) => f.twinKey);
      const all = foreign.length === screenColls.length;
      foreignPatch = {
        foreign,
        head: `${foreign.length} of ${screenColls.length} variable collection(s) the screen binds are NOT in the design-system export \u2014 the screen consumes a DIFFERENT library than the one you pulled. ` + (sameNameDifferentKey.length ? `${sameNameDifferentKey.length} of them carry a design-system collection's name under a different key (${sameNameDifferentKey.slice(0, 3).map((f) => `'${f.name}'`).join(", ")}), which is the signature of a DUPLICATED Figma file: duplicating a library re-keys everything while leaving names and values identical. ` : "") + `Names and values may still line up (check the collisions below), but nothing here is the same variable. `,
        tail: `Only to find the owning file: run ${LIST_LIBRARIES} \u2014 variable collections are the ONE thing Figma attributes to a library by name \u2014 then open that file and ${EXPORT_LIBRARY}.` + (sv.varScope === "union" && input.variablesPath ? ` (Read from the MERGED ${input.variablesPath}: this screen's own .vars.json was not available, so a collection listed here may be another screen's \u2014 re-pull the screen to be exact.)` : ""),
        at: findings.length
      };
      push(
        "warning",
        "foreign-token-library",
        foreignPatch.head + foreignPatch.tail,
        { collections: foreign, confirm: `${all ? "None" : `Only ${screenColls.length - foreign.length} of ${screenColls.length}`} of the screen's variable collections are in the design system you passed \u2014 is it the library this screen uses? Until confirmed, values come from the screen's own .vars.json.` }
      );
    } else {
      push("info", "token-library-matches", `all ${screenColls.length} variable collection(s) the screen binds resolve to the design-system export by key.`, {});
    }
  }
  return { dsCollByKey, screenColls, foreignPatch };
}
function screenVariables(cc) {
  const { input, screens, tokens, variables } = cc;
  const dsVarsByName = variablesByName(tokens && tokens.variables || []);
  const sliceSources = input.sliceSources || null;
  const labels = screens.map((s) => s.label || screenExportOf(s.doc)?.screen || "screen");
  const own = screens.map((s) => s && s.vars && Array.isArray(s.vars.variables) ? s.vars.variables : null);
  let varScope = "own";
  let screenVars = [];
  const none = [];
  if (own.length && own.every((o) => !!o)) {
    screenVars = none.concat(...own);
  } else if (variables && sliceSources && sliceSources.size) {
    varScope = "union-by-source";
    screenVars = (variables && variables.variables || []).filter((v) => {
      const from = v.key ? sliceSources.get(v.key) : void 0;
      return !from || from.some((sc) => labels.includes(sc));
    });
  } else {
    varScope = "union";
    screenVars = variables && variables.variables || [];
  }
  const screenVarsByName = variablesByName(screenVars);
  const screenVarByName = new Map([...screenVarsByName].map(([n, l]) => [n, l[0]]));
  const shortKey = (v) => v && typeof v.key === "string" && v.key ? v.key.slice(0, 8) + "\u2026" : null;
  const fromWhere = (v) => {
    const sc = v && v.key && sliceSources && sliceSources.get(v.key);
    return sc && sc.length ? ` (from ${sc.join(", ")})` : "";
  };
  return { dsVarsByName, sliceSources, varScope, screenVars, screenVarsByName, screenVarByName, shortKey, fromWhere };
}
function variablesByName(vars) {
  const out = /* @__PURE__ */ new Map();
  for (const v of vars) {
    if (!v || !v.name) continue;
    const list = out.get(v.name);
    if (!list) out.set(v.name, [v]);
    else if (!list.some((x) => x.key && x.key === v.key || !x.key && !v.key && x.collection === v.collection)) list.push(v);
  }
  return out;
}
function flatten(v) {
  const out = {};
  for (const [mode, val] of Object.entries(v && v.values || {})) {
    out[mode] = val && typeof val === "object" ? "aliasOf" in val ? "-> " + val.aliasOf : JSON.stringify(val) : String(val);
  }
  return out;
}
function valueSet(v) {
  return new Set(Object.values(flatten(v)));
}
function sameResolution(a, b) {
  const fa = flatten(a), fb = flatten(b);
  const shared = Object.keys(fa).filter((m) => m in fb);
  if (shared.length) return shared.every((m) => fa[m] === fb[m]);
  const sa = valueSet(a), sb = valueSet(b);
  if (!sa.size || !sb.size) return null;
  for (const x of sa) if (sb.has(x)) return null;
  return false;
}
function compareToDesignSystem(sv, twins) {
  const keyed = sv.key ? twins.filter((v) => v.key === sv.key) : [];
  const collection = sv.collection ? twins.filter((v) => v.collection === sv.collection) : [];
  const among = keyed.length ? keyed : collection.length ? collection : twins;
  const rows = among.map((dv) => ({ same: sameResolution(sv, dv), dv }));
  return rows.find((r) => r.same === true) ?? rows.find((r) => r.same === null) ?? rows[0] ?? { same: null, dv: twins[0] };
}
function foreignNameMap(cc, { dsCollByKey, screenColls, foreignPatch }, { screenVars, dsVarsByName }) {
  const { findings } = cc;
  if (foreignPatch) {
    const fp = foreignPatch;
    const foreignNames = new Set(fp.foreign.map((f2) => f2.name));
    const foreignKeys = new Set(fp.foreign.map((f2) => f2.key).filter((k) => !!k));
    const screenKeys = new Set(screenColls.map((c) => c.key).filter((k) => !!k));
    const sharedNames = new Set(screenColls.filter((c) => c.key && dsCollByKey.has(c.key) && foreignNames.has(c.name)).map((c) => c.name));
    const nameMap = { agree: 0, differ: 0, undecidable: 0, absent: 0 };
    let ambiguous = 0, shared = 0;
    const seen = /* @__PURE__ */ new Set();
    for (const v of screenVars) {
      if (!v || !v.name || !v.collection) continue;
      const byKey = !!v.collectionKey && screenKeys.has(v.collectionKey);
      if (byKey ? !foreignKeys.has(v.collectionKey ?? "") : !foreignNames.has(v.collection)) continue;
      const id = v.key || `${v.collection}\0${v.name}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (!byKey && sharedNames.has(v.collection)) ambiguous++;
      const twins = dsVarsByName.get(v.name);
      if (!twins) {
        nameMap.absent++;
        continue;
      }
      const r = compareToDesignSystem(v, twins).same;
      if (r === true) {
        nameMap.agree++;
        if (twins.some((t) => sameResolution(v, t) === false)) shared++;
      } else if (r === false) nameMap.differ++;
      else nameMap.undecidable++;
    }
    const n = seen.size;
    let offline = "";
    if (n) {
      offline = `Offline check (no Figma needed): of the ${n} variables in those collections, ${nameMap.agree} have a design-system variable of the same name resolving the same in every shared mode, ${nameMap.differ} resolve differently (listed as token-name-collision), ${nameMap.undecidable} cannot be compared (no shared mode), ${nameMap.absent} have no same-name variable. ` + (nameMap.differ === 0 && nameMap.agree > shared ? `Mapping by NAME is safe for ${shared ? nameMap.agree - shared : `the ${nameMap.agree}`}: the screen's own .vars.json is the ground truth for names and values. ` : "") + (shared ? `${shared} of the ${nameMap.agree} share their name with another design-system variable that resolves differently: map those by collection AND name, and check the value. ` : "") + (nameMap.agree === 0 && nameMap.absent === n ? `None of them exists here by name \u2014 this is not the screen's library; pull the one it uses. ` : "") + (ambiguous ? `(${ambiguous} of them come from a collection whose name a design-system collection also has \u2014 this export predates collection keys on variables; re-pull to tell them apart.) ` : "");
    }
    const f = findings[fp.at];
    if (f) {
      f.message = fp.head + offline + fp.tail;
      f.nameMap = ambiguous ? { ...nameMap, ambiguous } : nameMap;
    }
  }
}
function nameCollisions(cc, vars) {
  const { tokens, usedTokenNames, hidingTokens, push } = cc;
  const showsWith = (dv) => !Object.values(dv.values ?? {}).every((x) => typeof x === "number" ? x <= 0 : typeof x === "string" && parseHex(x)?.a === 0);
  const usedAt = (name, dv) => (usedTokenNames.get(name) ?? (showsWith(dv) ? hidingTokens.get(name) : void 0) ?? []).slice(0, 3);
  const { dsVarsByName, varScope, screenVarsByName, screenVarByName, shortKey, fromWhere } = vars;
  if (tokens && screenVarByName.size) {
    const collisions = [], missing = [];
    const dsByNorm = /* @__PURE__ */ new Map();
    for (const [dname, twins] of dsVarsByName) getOrInit(dsByNorm, looseKey(dname), () => []).push({ name: dname, twins });
    for (const [name, list] of screenVarsByName) {
      const twins = dsVarsByName.get(name);
      if (!twins) {
        const near = dsByNorm.get(looseKey(name))?.[0]?.name ?? null;
        if (usedTokenNames.has(name) || near) missing.push({ name, near });
        continue;
      }
      for (const sv of list) {
        const { same, dv } = compareToDesignSystem(sv, twins);
        if (same === false) {
          collisions.push({ name, ...ifDefined("key", sv.key), twins: list, sv, screen: flatten(sv), designSystem: flatten(dv), usedAt: usedAt(name, dv) });
        }
      }
    }
    for (const [name, list] of screenVarsByName) {
      if (dsVarsByName.has(name)) continue;
      const near = dsByNorm.get(looseKey(name)) || [];
      for (const sv of list) {
        const itself = near.filter((c) => sv.key && c.twins.some((t) => t.key === sv.key));
        for (const cand of itself.length ? itself : near) {
          const { same, dv } = compareToDesignSystem(sv, cand.twins);
          if (same === false) {
            collisions.push({ name, ...ifDefined("key", sv.key), twins: list, sv, alsoKnownAs: cand.name, screen: flatten(sv), designSystem: flatten(dv), usedAt: usedAt(name, dv) });
          }
        }
      }
    }
    const scopeNote = varScope === "own" ? "" : varScope === "union-by-source" ? " (read from the merged variables.json, restricted to the variables its slice records for this screen \u2014 pass the screen's .vars.json to be exact)" : " (read from the MERGED variables.json: this screen's own .vars.json was not available, so this may be another screen's variable \u2014 check its key)";
    for (const c of collisions) {
      const twinNote = c.twins.length > 1 ? ` This screen's own variables include ${c.twins.length} DIFFERENT variables called '${c.name}': ` + c.twins.map((t) => `${shortKey(t) ? "key " + shortKey(t) : "'" + (t.collection || "") + "'"} = ${JSON.stringify(flatten(t))}${fromWhere(t)}`).join(" vs ") + ` \u2014 only the one(s) listed as colliding differ from the design system.` : "";
      const used = c.usedAt.length > 0;
      const message = `The screen's '${c.name}'${shortKey(c.sv) ? ` (key ${shortKey(c.sv)})` : ""} and the design system's '${c.alsoKnownAs || c.name}' ${c.alsoKnownAs ? "differ only by case or punctuation" : "share a name"} but resolve DIFFERENTLY: screen ${JSON.stringify(c.screen)} vs design system ${JSON.stringify(c.designSystem)}` + (Object.keys(c.screen).some((m) => m in c.designSystem) ? ". " : " \u2014 no mode name is shared and the two value sets are disjoint. ") + `Slugging the name onto the existing token would silently apply the wrong value \u2014 namespace the screen's copy, or confirm which library is authoritative.` + twinNote + scopeNote;
      const extra = { token: c.name, ...ifDefined("key", c.key), ...ifDefined("alsoKnownAs", c.alsoKnownAs), screenValue: c.screen, designSystemValue: c.designSystem, usedAt: c.usedAt, scope: varScope };
      if (used) push("blocker", "token-name-collision", message, extra);
      else push("warning", "token-name-collision", message, { ...extra, confirm: `'${c.name}' has different values here and in the design system, but no visible layer on this screen binds it \u2014 which one is authoritative if it is used later?` });
    }
    collisionsElsewhere(cc, vars);
    if (missing.length) {
      push(
        "warning",
        "token-absent-from-design-system",
        `${missing.length} token name(s) the screen binds do not exist in the design-system export` + (missing.some((m) => m.near) ? ` (${missing.filter((m) => m.near).length} differ from a design-system name only by case or punctuation \u2014 e.g. ` + missing.filter((m) => m.near).slice(0, 2).map((m) => `'${m.name}' vs '${m.near}'`).join(", ") + ")" : "") + `: ${missing.slice(0, 8).map((m) => "'" + m.name + "'").join(", ")}${missing.length > 8 ? ", \u2026" : ""}. Build these as literals with a recorded decision \u2014 do not invent a design-system token for them.`,
        { tokens: missing }
      );
    }
  }
}
function collisionsElsewhere(cc, sv) {
  const { variables, push } = cc;
  const { sliceSources, varScope, screenVars, shortKey, fromWhere } = sv;
  if (variables && varScope !== "union") {
    const mine = new Set(screenVars.map((v) => v.key).filter(Boolean));
    const unionByName = /* @__PURE__ */ new Map();
    for (const v of variables && variables.variables || []) {
      if (!v || !v.name || !v.key) continue;
      getOrInit(unionByName, v.name, () => /* @__PURE__ */ new Map()).set(v.key, v);
    }
    for (const [name, byKey] of unionByName) {
      if (byKey.size < 2) continue;
      const all = [...byKey.values()];
      const others = all.filter((v) => !mine.has(v.key));
      if (!others.length) continue;
      if (new Set(all.flatMap((v) => Object.values(flatten(v)))).size <= 1) continue;
      if (all.every((v) => JSON.stringify(flatten(v)) === JSON.stringify(flatten(all[0])))) continue;
      const ours = all.filter((v) => mine.has(v.key));
      push(
        "info",
        "token-name-collision-elsewhere",
        `'${name}' is ${all.length} different variables in the merged variables.json \u2014 ` + all.map((v) => `key ${shortKey(v)} = ${JSON.stringify(flatten(v))}${fromWhere(v)}`).join(" vs ") + ". " + (ours.length ? `THIS screen's own variables carry only key ${ours.map(shortKey).join(", ")}, so the ambiguity belongs to ${[...new Set(others.flatMap((v) => sliceSources && v.key && sliceSources.get(v.key) || []))].join(", ") || "another screen"} \u2014 do not change this screen's value to match it.` : `THIS screen carries none of them.`) + ` Generate this screen's theme from its own .vars.json (or design-system/tokens.json), not from the union.`,
        { token: name, keys: all.map((v) => v.key), mine: ours.map((v) => v.key) }
      );
    }
  }
}
function danglingTokens(cc, { dsVarsByName, varScope, screenVarByName }) {
  const { variables, usedTokenNames, push } = cc;
  if (variables || varScope === "own") {
    const dangling = [];
    for (const name of usedTokenNames.keys()) {
      if (screenVarByName.has(name) || dsVarsByName.has(name)) continue;
      dangling.push(name);
    }
    if (dangling.length) {
      push(
        "warning",
        "unresolvable-token",
        `${dangling.length} token name(s) are bound by a node but defined in NEITHER design/export/variables.json nor the design-system export: ${dangling.slice(0, 8).map((n) => "'" + n + "'").join(", ")}${dangling.length > 8 ? ", \u2026" : ""}. Re-pull the screen (variables.json now merges, so nothing is lost) or treat the node's raw value as authoritative.`,
        { tokens: dangling }
      );
    }
  }
}
function catalogCoverage(cc) {
  const { input, components, componentsLibrary, catFile, EXPORT_LIBRARY, visible, instances, notChecked, push } = cc;
  let rekey = null;
  let proposals = [];
  const coverage = { instances: instances.length, distinct: 0, matchedByKey: 0, matchedByLocalKey: 0, matchedByName: 0, ambiguousName: 0, unmatched: 0, pct: null, localPct: null, entries: [] };
  const localComps = components && components.components || [];
  const localKeys = new Set(localComps.map((c) => c.key).filter((k) => !!k));
  const catalog = localComps.concat(componentsLibrary && componentsLibrary.components || []);
  if (!catalog.length) {
    notChecked.push(`component coverage \u2014 no ${catFile} was given, so every instance counts as new by default.`);
  } else if (!instances.length) {
    notChecked.push("component coverage \u2014 the screen export contains no INSTANCE nodes to compare.");
  } else {
    rekey = coverageEntries(cc, coverage, localComps, localKeys, catalog);
    coverage.pct = Math.round(coverage.matchedByKey / coverage.distinct * 100);
    coverage.localPct = Math.round(coverage.matchedByLocalKey / coverage.distinct * 100);
    const rekeyedBy = rekey && coverage.localPct <= WRONG_CATALOG_PCT && isRekeyed(rekey) ? rekey : null;
    const rekeyed = !!rekeyedBy;
    coverage.rekey = rekey ? Object.assign({ rekeyed }, rekey.summary) : null;
    const proposedNames = new Set(rekeyedBy ? rekeyedBy.proposals.map((r) => r.name) : []);
    const buckets = { localKey: 0, libraryKey: 0, proposed: 0, nameOnly: 0, ambiguous: 0, newWork: 0 };
    for (const e of coverage.entries) {
      const b = e.matchedBy === "key" ? e.scope === "local" ? "localKey" : "libraryKey" : proposedNames.has(e.setName) ? "proposed" : e.matchedBy === "name" ? "nameOnly" : e.ambiguous ? "ambiguous" : "newWork";
      e.bucket = b;
      buckets[b]++;
    }
    coverage.buckets = buckets;
    const hiddenOnly = hiddenOnlyComponents(cc);
    coverage.hiddenOnly = hiddenOnly.size;
    if (rekeyedBy) {
      const s = rekeyedBy.summary;
      proposals = labelProposals(rekeyedBy, visible, input.map || null, input.siblings || null);
      const props = proposals;
      const mapped = props.filter((p) => p.alreadyMapped).length, toConfirm = props.length - mapped;
      const shared = props.filter((p) => !p.alreadyMapped && (p.sharedWith || 0) > 0).length;
      const residual = rekeyedBy.rows.filter((r) => !r.match);
      push(
        "warning",
        "catalog-rekeyed",
        `0 of ${s.names} component(s) on this screen resolve to ${catFile} by key, but ${s.proposed} of the ${s.withCandidates} whose NAME is in the catalog also match it by prop signature (variant axes + values, prop names + types)${s.remote ? `, and ${s.remote} of the ${s.instances} visible instance(s) say remote:true` : ""}. That is not a foreign library \u2014 it is the SAME components under new keys: one or both Figma files are duplicates (duplicating a file re-mints every component key), or the library was re-published. Proposed matches (confirm each before reuse \u2014 nothing is auto-accepted): ` + props.slice(0, 12).map((r) => `'${r.name}' \u2192 ${r.catalog ? r.catalog.id : "?"}${r.evidence === "name+no-props" ? " (no props to compare \u2014 weaker)" : ""}${r.tie === "duplicate-definitions" ? " (duplicate definitions, harmless tie)" : ""}${r.alreadyMapped ? " (already mapped)" : ""}`).join(", ") + (props.length > 12 ? `, \u2026 (${props.length} in all \u2014 see componentProposals)` : "") + `. ` + // Labels only — what is already in the map, and what other exported screens share
        (mapped ? toConfirm ? `${props.length} proposals, ${mapped} already mapped in the component map \u2014 confirm only the other ${toConfirm}. ` : `All ${props.length} proposals are already mapped in the component map \u2014 nothing is left to confirm. ` : "") + (shared ? `${shared} of the proposals to confirm are on other exported screens too (shared chrome) \u2014 confirm those once. ` : "") + `${residual.length} name(s) are not in ${catFile}` + (buckets.libraryKey ? ` \u2014 of the table's rows, ${buckets.libraryKey} are third-party components.library.json key matches and ${buckets.newWork} new work` : ` and stay new work`) + (residual.length ? ` (${residual.slice(0, 5).map((r) => `'${r.name}'`).join(", ")}${residual.length > 5 ? ", \u2026" : ""})` : "") + `. To use them: show the user the list, set "confirmed": true on each accepted entry of componentProposals in this report's JSON, then run the map-bootstrap script (\`<${catFile}> --out design/codeconnect.local.json --from-proposals <this report>.json\`) \u2014 it stubs ONLY the confirmed ones, keyed by the screen's own instance key.`,
        { rekey: s, proposals: props.length, confirm: `${toConfirm} component(s) match the catalog by name and prop signature but not by key (a duplicated or re-published file)${mapped ? ` \u2014 ${mapped} more are already mapped` : ""} \u2014 confirm the proposed matches before reusing them as mappings.` }
      );
    } else if (coverage.localPct <= WRONG_CATALOG_PCT) {
      push(
        "warning",
        "catalog-covers-nothing",
        `${coverage.matchedByLocalKey} of ${coverage.distinct} component(s) used on this screen (${coverage.localPct}%) are in ${catFile} by key \u2014 the catalog you exported is not the library this screen is built from. ` + (coverage.matchedByKey > coverage.matchedByLocalKey ? `${coverage.matchedByKey - coverage.matchedByLocalKey} more match components.library.json, which only means both files consume the same third-party set. ` : "") + (coverage.matchedByName ? `${coverage.matchedByName} match BY NAME only and are marked unverified: a lead, not a mapping. ` : "") + (coverage.ambiguousName ? `${coverage.ambiguousName} more share a name with SEVERAL catalog entries ('Component 1'-class names) and are deliberately left unmatched. ` : "") + `A "318/318 mapped" count measures the catalog against itself and means nothing here. To find the owning library: open any instance in Figma and use right-click > "Go to main component" \u2014 it jumps to the file that defines it. Then connect that file and ${EXPORT_LIBRARY}. Until then every instance is correctly a \`verdict:"new"\` build, not a port of the catalog.` + (rekey && rekey.summary.withCandidates ? ` (Checked for the duplicated-file case too: only ${rekey.summary.proposedWithSignature} of the ${rekey.summary.withCandidates} name twin(s) also agree on prop signature \u2014 too few to call it the same library under new keys.)` : ""),
        { coverage: { distinct: coverage.distinct, byLocalKey: coverage.matchedByLocalKey, byKey: coverage.matchedByKey, byName: coverage.matchedByName, ambiguousName: coverage.ambiguousName, localPct: coverage.localPct }, confirm: `Only ${coverage.localPct}% of this screen's components are in ${catFile} by key \u2014 is that the component library this screen is built from? Until confirmed, every instance is new work.` }
      );
    } else if (coverage.localPct < 100) {
      push(
        "warning",
        "partial-catalog-coverage",
        `${coverage.matchedByLocalKey} of ${coverage.distinct} component(s) on this screen (${coverage.localPct}%) resolve to ${catFile} by key` + (coverage.matchedByName ? `, ${coverage.matchedByName} more by name only (unverified)` : "") + `. The rest are new work: ${coverage.entries.filter((e) => !e.matchedBy).slice(0, 6).map((e) => "'" + e.setName + "'").join(", ")}.`,
        { coverage: { distinct: coverage.distinct, byLocalKey: coverage.matchedByLocalKey, byKey: coverage.matchedByKey, byName: coverage.matchedByName, localPct: coverage.localPct } }
      );
    } else {
      push("info", "catalog-covers-screen", `all ${coverage.distinct} component(s) on this screen resolve to ${catFile} by key.`, {});
    }
    nameMatchFindings(cc, coverage, proposedNames);
  }
  return { coverage, rekey, proposals };
}
function coverageEntries(cc, coverage, localComps, localKeys, catalog) {
  const { components, componentsLibrary, visible, instances, catFile } = cc;
  const byKey = /* @__PURE__ */ new Map();
  for (const c of catalog) if (c.key) byKey.set(c.key, c);
  const rekey = localComps.length ? matchByNameAndSignature(visible, components, componentsLibrary) : null;
  const rowByName = new Map((rekey ? rekey.rows : []).map((r) => [r.name, r]));
  const distinct = /* @__PURE__ */ new Map();
  for (const i of instances) {
    const id = i.setKey || i.key || "name:" + alnumKey(i.setName);
    getOrInit(distinct, id, () => Object.assign({ count: 0 }, i)).count++;
  }
  coverage.distinct = distinct.size;
  for (const i of distinct.values()) {
    const byKeyHit = i.setKey && byKey.get(i.setKey) || i.key && byKey.get(i.key);
    if (byKeyHit) {
      coverage.matchedByKey++;
      const local = !!byKeyHit.key && localKeys.has(byKeyHit.key);
      if (local) coverage.matchedByLocalKey++;
      coverage.entries.push({ setName: i.setName, ...ifDefined("key", i.setKey || i.key), matchedBy: "key", scope: local ? "local" : "library", verified: true, catalogName: byKeyHit.name, instances: i.count });
      continue;
    }
    const row = rowByName.get(i.setName);
    const verdict = row ? nameVerdict(row) : null;
    const matched = row && verdict && verdict.status === "matched" ? row.match : null;
    if (row && matched) {
      coverage.matchedByName++;
      const cat = localComps.find((c) => matched.key ? c.key === matched.key : matched.id !== void 0 && c.id === matched.id);
      const props = Object.keys(cat && cat.props || {}).map((p) => alnumKey(String(p).split("#")[0]));
      const hit = i.propNames.filter((p) => props.includes(alnumKey(String(p).split("#")[0]))).length;
      coverage.entries.push({
        setName: i.setName,
        ...ifDefined("key", i.setKey || i.key),
        matchedBy: "name",
        verified: false,
        catalogName: matched.name,
        ...ifDefined("catalogKey", matched.key),
        ...ifDefined("evidence", row.evidence),
        propOverlap: `${hit}/${i.propNames.length}`,
        instances: i.count
      });
    } else if (row && verdict && verdict.status === "ambiguous") {
      coverage.ambiguousName++;
      coverage.entries.push({ setName: i.setName, ...ifDefined("key", i.setKey || i.key), matchedBy: null, ambiguous: true, candidates: (row.candidates || []).length, reason: verdict.reason, instances: i.count });
    } else {
      coverage.unmatched++;
      coverage.entries.push({
        setName: i.setName,
        ...ifDefined("key", i.setKey || i.key),
        matchedBy: null,
        verified: false,
        reason: verdict ? verdict.reason : `no ${catFile} to match names against (a components.library.json name alone is not a match)`,
        instances: i.count
      });
    }
  }
  return rekey;
}
function hiddenOnlyComponents(cc) {
  const { screens, instances } = cc;
  const visibleSets = new Set(instances.map((i) => i.setKey || i.key || "name:" + alnumKey(i.setName)));
  const hiddenOnly = /* @__PURE__ */ new Set();
  const everyInstance = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "INSTANCE" && n.mainComponent) {
      const mc = n.mainComponent, id = mc.setKey || mc.key || "name:" + alnumKey(mc.setName || mc.name);
      if (!visibleSets.has(id)) hiddenOnly.add(id);
    }
    for (const c of n.children || []) everyInstance(c);
  };
  for (const s of screens) for (const root of screenRoots(s.doc)) everyInstance(root);
  return hiddenOnly;
}
function nameMatchFindings(cc, coverage, proposedNames) {
  const { push } = cc;
  const named = coverage.entries.filter((e) => e.matchedBy === "name" && !proposedNames.has(e.setName));
  if (named.length) {
    push(
      "info",
      "name-matched-components",
      `${named.length} component(s) have no key in the catalog but DO have an exact name twin there whose prop signature agrees: ` + named.slice(0, 10).map((e) => `'${e.setName}' (${e.evidence === "name+no-props" ? "no props to compare" : `props ${e.propOverlap}`})`).join(", ") + (named.length > 10 ? `, \u2026` : "") + `. Mapped BY NAME, UNVERIFIED \u2014 confirm one with "Go to main component" before reusing any of their code; if that one instance points at the catalog's file, the rest almost certainly do too.`,
      { components: named.map((e) => ({ setName: e.setName, ...ifDefined("catalogName", e.catalogName), ...ifDefined("catalogKey", e.catalogKey), ...ifDefined("propOverlap", e.propOverlap), verified: false })) }
    );
  }
  const amb = coverage.entries.filter((e) => e.ambiguous && !proposedNames.has(e.setName));
  const firstAmb = amb[0];
  if (firstAmb) {
    push(
      "warning",
      "ambiguous-component-name",
      `${amb.length} component(s) share their name with SEVERAL catalog entries, and no prop signature picks one of them, so they were left unmatched on purpose: ` + amb.slice(0, 8).map((e) => `'${e.setName}' (${e.candidates} candidates)`).join(", ") + (amb.length > 8 ? ", \u2026" : "") + `. Generic names like these are what the design system's own hygiene report flags as duplicated/unnamed \u2014 binding code to one of them by name would be a guess with a 1-in-${firstAmb.candidates} chance.`,
      { components: amb.map((e) => ({ setName: e.setName, ...ifDefined("candidates", e.candidates) })) }
    );
  }
}
function fontStrays(cc) {
  const { stylesText, fonts, push } = cc;
  const sorted = [...fonts.entries()].sort((a, b) => b[1] - a[1]);
  const [main2, ...strays] = sorted;
  if (fonts.size > 1 && main2) {
    const [mainFamily, mainCount] = main2;
    const total = sorted.reduce((n, [, c]) => n + c, 0);
    push(
      "warning",
      "font-family-stray",
      `${total} text node(s) use ${sorted.length} different font families: ${sorted.map(([f, c]) => `${f} (${c})`).join(", ")}. '${mainFamily}' carries ${mainCount}; the rest are strays \u2014 usually a starter-kit style (Figma's Material 3 kit leaks \`material-theme/*\`) left on a layer. Ask the designer before shipping a second webfont for ${strays.reduce((n, [, c]) => n + c, 0)} node(s).`,
      { families: sorted.map(([family, count]) => ({ family, count })) }
    );
  }
  if (stylesText && fonts.size) {
    const dsFamilies = new Set(stylesText.styles.map((s) => s.font).filter((f) => !!f));
    const foreign = [...fonts.keys()].filter((f) => dsFamilies.size && !dsFamilies.has(f));
    if (foreign.length) {
      push(
        "warning",
        "font-not-in-design-system",
        `font ${foreign.map((f) => `'${f}'`).join(", ")} appears on the screen but NO design-system text style uses it (the design system's text styles are all ${[...dsFamilies].join(", ")}). Nothing in the export declares a font file or a webfont for either, so "is it installed and licensed" is a question only the designer can answer.`,
        { fonts: foreign, designSystemFonts: [...dsFamilies] }
      );
    }
  }
}
function textStyleStrays(cc) {
  const { stylesText, textStyles, push } = cc;
  if (stylesText && stylesText.styles && textStyles.size) {
    const dsByName = new Map((stylesText.styles || []).map((s) => [s.name, s]));
    const dsNorm = /* @__PURE__ */ new Map();
    for (const s of stylesText.styles || []) dsNorm.set(looseKey(s.name), s.name);
    const absent = [], nearMiss = [];
    for (const name of textStyles.keys()) {
      if (dsByName.has(name)) continue;
      const near = dsNorm.get(looseKey(name));
      if (near) nearMiss.push({ name, near });
      else absent.push(name);
    }
    if (nearMiss.length) {
      push(
        "warning",
        "text-style-near-miss",
        `${nearMiss.length} text style name(s) differ from a design-system style ONLY by case or punctuation: ` + nearMiss.map((n) => `'${n.name}' vs '${n.near}'`).join(", ") + `. That is the exact near-miss a name-based mapping binds wrongly and silently. Confirm they are the same style before reusing it.`,
        { styles: nearMiss, confirm: `${nearMiss.map((n) => `'${n.name}' = '${n.near}'`).join(", ")} \u2014 the same style? Until confirmed, use the screen's own text values, not the design-system style.` }
      );
    }
    if (absent.length) {
      push(
        "warning",
        "text-style-absent",
        `${absent.length} of ${textStyles.size} text style(s) used on the screen are not in the design-system export: ` + absent.slice(0, 8).map((n) => "'" + n + "'").join(", ") + (absent.length > 8 ? ", \u2026" : "") + ".",
        { styles: absent }
      );
    }
  }
}
function sentinelValues(cc) {
  const { tokens, variables, push } = cc;
  const absurd = [];
  const seenAbsurd = /* @__PURE__ */ new Set();
  const allVars = (tokens && tokens.variables || []).concat(variables && variables.variables || []);
  for (const v of allVars) {
    for (const [mode, val] of Object.entries(v && v.values || {})) {
      const n = typeof val === "number" ? val : val && typeof val === "object" && "value" in val && typeof val.value === "number" ? val.value : null;
      if (n == null || Math.abs(n) < ABSURD_NUMBER) continue;
      const id = JSON.stringify([v.collection ?? null, v.name, mode]);
      if (seenAbsurd.has(id)) continue;
      seenAbsurd.add(id);
      absurd.push({ name: v.name, collection: v.collection, mode, value: n });
    }
  }
  const firstAbsurd = absurd[0];
  if (firstAbsurd) {
    push(
      "warning",
      "sentinel-token-value",
      `${absurd.length} token value(s) are sentinels, not measurements: ` + absurd.slice(0, 4).map((a) => `'${a.name}' = ${a.value} (${a.mode})`).join(", ") + (absurd.length > 4 ? ", \u2026" : "") + `. Figma's "fully rounded" corner exports as a literal 1e9. Emit these as the platform's own idiom (CSS 9999px or 50%, SwiftUI .infinity, Compose CircleShape) \u2014 never as \`${firstAbsurd.value}px\`.`,
      { tokens: absurd }
    );
  }
}
function singleModeExport(cc, screenColls) {
  const { tokens, variables, resolvedModes, push } = cc;
  const multiModeColls = [];
  const seenColl = /* @__PURE__ */ new Set();
  const allColls = (tokens && tokens.collections || []).concat(screenColls);
  for (const c of allColls) {
    if (!Array.isArray(c.modes) || c.modes.length <= 1) continue;
    if (seenColl.has(c.name)) continue;
    seenColl.add(c.name);
    multiModeColls.push(c);
  }
  for (const c of multiModeColls) {
    const seen = (c.key === void 0 ? void 0 : resolvedModes.get(sharedCollectionName(c.name, c.key))) ?? resolvedModes.get(c.name);
    if (!seen || !seen.size) continue;
    const only = seen.size === 1 ? [...seen][0] : void 0;
    if (only !== void 0 && c.modes.length > 1) {
      const rest = c.modes.filter((m) => m !== only);
      const colour = [...tokens && tokens.variables || [], ...variables && variables.variables || []].some((v) => v.collection === c.name && v.type === "COLOR");
      const example = colour ? "a dark surface token that stays dark in Light" : `a size or spacing value that should differ in '${rest[0] ?? "another mode"}' but keeps its '${only}' value`;
      push(
        "warning",
        "single-mode-export",
        `every exported frame resolved collection '${c.name}' in mode '${only}', but it defines ${c.modes.length} modes (${c.modes.join(", ")}). The other ${rest.length} mode(s) are DERIVED from variable values, never seen rendered \u2014 so any element whose ${only}-mode token has no sensible counterpart (${example}) will be mechanically correct and visually broken. Export a frame in ${rest.map((m) => `'${m}'`).join(" / ")} too, or have the designer confirm the derivation before it ships.`,
        { collection: c.name, exportedMode: only, modes: c.modes }
      );
    }
  }
}
function labelProposals(rekey, visible, map, siblings) {
  const mapKeys = /* @__PURE__ */ new Set();
  for (const [k, e] of Object.entries(map && map.components || {})) {
    mapKeys.add(k);
    if (e && e.figma && e.figma.key) mapKeys.add(e.figma.key);
  }
  const keysOf = /* @__PURE__ */ new Map();
  for (const i of visible) {
    const ks = getOrInit(keysOf, i.name, () => /* @__PURE__ */ new Set());
    if (i.key) ks.add(i.key);
    if (i.setKey) ks.add(i.setKey);
  }
  const others = rekey.proposals.length && siblings ? siblings().map((s) => {
    const ks = /* @__PURE__ */ new Set();
    for (const i of visibleInstances(s.doc, s.label)) {
      if (i.key) ks.add(i.key);
      if (i.setKey) ks.add(i.setKey);
    }
    return ks;
  }) : null;
  const out = rekey.proposals.map((r) => {
    const keys = keysOf.get(r.name) || new Set(r.instanceKeys);
    const mapped = [...keys].some((k) => mapKeys.has(k));
    return {
      name: r.name,
      instances: r.instances,
      screens: r.screens,
      instanceKeys: r.instanceKeys,
      remote: r.remote,
      catalog: r.match,
      ...ifDefined("evidence", r.evidence),
      tie: r.tie || null,
      alternatives: r.alternatives,
      reasons: r.reasons,
      confirmed: false,
      ...mapped ? { alreadyMapped: true } : {},
      ...ifDefined("sharedWith", others ? others.filter((o) => [...keys].some((k) => o.has(k))).length : void 0)
    };
  });
  const rank = (p) => p.alreadyMapped ? 2 : (p.sharedWith || 0) > 0 ? 0 : 1;
  return out.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || (b.p.sharedWith || 0) - (a.p.sharedWith || 0) || a.i - b.i).map((x) => x.p);
}
var MIN_CONTRAST = 4.5;
function staysHidden(vars) {
  const alwaysHides = (bound, hides) => {
    const v = typeof bound === "string" ? vars.target(bound) : null, own = Object.keys(v?.values ?? {});
    return bound === void 0 || v !== null && !v.extensions && own.length > 0 && own.every((mode) => hides(v, mode));
  };
  const staysFaded = (n) => layerOpacity(n) <= 0 && alwaysHides(n.tokens?.opacity, (v, mode) => (vars.number(v, { mode, fallback: "none" }) ?? 1) <= 0);
  return { alwaysHides, staysFaded };
}
function contrastPerMode(screens, variables, tokens, push, resolvedModes) {
  if (![variables, tokens].some((d) => (d && d.variables || []).length)) return;
  const vars = variableResolver([variables, tokens]);
  const resolve = (name, mode) => vars.colour(vars.target(name), { mode, fallback: "none" });
  const modes = /* @__PURE__ */ new Set(), everyMode = /* @__PURE__ */ new Set();
  const allColls = (tokens && tokens.collections || []).concat(variables && variables.collections || []);
  for (const c of allColls) {
    for (const m of c && c.modes || []) {
      modes.add(m);
      everyMode.add(m);
    }
  }
  const rendered = /* @__PURE__ */ new Set();
  for (const set of (resolvedModes || /* @__PURE__ */ new Map()).values()) for (const m of set) rendered.add(m);
  for (const m of rendered) modes.delete(m);
  if (!modes.size) return;
  if (!rendered.size) return;
  const { alwaysHides, staysFaded } = staysHidden(vars);
  const staysBlank = (n) => alwaysHides(n.tokens?.characters, (v, mode) => {
    const x = v.values?.[mode];
    return typeof x === "string" && !x.trim();
  });
  const clearsText = (name, drawnIn) => vars.colour(vars.target(name), { byCollection: drawnIn, fallback: "default" })?.a === 0 || [...everyMode].some((m) => resolve(name, m)?.a === 0);
  const pairs = /* @__PURE__ */ new Map();
  for (const s of screens) {
    for (const root of screenRoots(s.doc)) {
      walkVisible(root, (n, ctx) => {
        const bgToken = ctx.backdrop.token;
        if (n.type !== "TEXT" || !bgToken) return;
        const unseen = unseenText(n);
        if (unseen === "blank" && staysBlank(n) || staysFaded(n) || ctx.ancestors.some((a) => staysFaded(a.node))) return;
        const own = n.tokens && (n.tokens.fills || n.tokens.textRangeFills) || (n.fills || []).map((f) => f && f.tokens && f.tokens.color).find(Boolean);
        const drawnIn = [...ctx.ancestors.map((a) => a.node), n].reduce((m, l) => ({ ...m, ...l.variableModes }), root.resolvedModes || {});
        for (const { fg, font } of runTokens(n) ?? [{ fg: own, font: void 0 }]) {
          if (!fg || typeof fg !== "string" || unseen === "clear" && !clearsText(fg, drawnIn)) continue;
          const pair = getOrInit(pairs, fg + "|" + bgToken, () => ({ fg, bg: bgToken, nodes: [], sample: n.name, required: 0, drawn: false }));
          pair.drawn ||= unseen === null;
          pair.required = Math.max(pair.required, isLargeText(font) ? NON_TEXT_CONTRAST : MIN_CONTRAST);
          if (pair.nodes.length < 4 && !pair.nodes.includes(n.id)) pair.nodes.push(n.id);
        }
      });
    }
  }
  if (!pairs.size) return;
  const failures = [];
  for (const p of pairs.values()) {
    for (const mode of modes) {
      const fg = resolve(p.fg, mode);
      const bg = resolve(p.bg, mode);
      if (!fg || !bg) continue;
      if (fg.a <= 0 && !p.drawn) continue;
      const r = contrastRatio(fg.a < 1 ? compositeOver(fg, bg) : fg, bg);
      if (r >= p.required) continue;
      failures.push({ mode, fg: p.fg, bg: p.bg, ratio: Number(r.toFixed(2)), nodes: p.nodes, sample: p.sample });
    }
  }
  if (!failures.length) return;
  const byMode = /* @__PURE__ */ new Map();
  for (const f of failures) {
    getOrInit(byMode, f.mode, () => []).push(f);
  }
  for (const [mode, list] of byMode) {
    push(
      "warning",
      "derived-mode-contrast",
      `in mode '${mode}', ${list.length} text/background token pair(s) fall below WCAG AA (${MIN_CONTRAST}:1): ` + list.slice(0, 4).map((f) => `'${f.fg}' on '${f.bg}' = ${f.ratio}:1 (e.g. ${f.sample})`).join("; ") + (list.length > 4 ? ", \u2026" : "") + `. No frame was exported in '${mode}', so this mode is DERIVED from variable values and nobody has ever seen it rendered \u2014 the derivation is mechanically correct and visually broken. Export a '${mode}' frame, or get the designer to say which token each of these should use there. Do not invent an override and call it done.`,
      { mode, pairs: list, confirm: `Mode '${mode}' was never drawn and ${list.length} derived text/background pair(s) in it fail contrast \u2014 ship '${mode}' as derived, or will the designer supply it?` }
    );
  }
}
function fillToken(n) {
  const own = n.tokens && n.tokens.fills || (n.fills || []).map((f) => f && f.tokens && f.tokens.color).find(Boolean);
  return own && typeof own === "string" ? own : null;
}
function textToken(n) {
  const t = n.tokens || {}, tt = n.textTokens || {};
  for (const x of [t.fills, t.textRangeFills, fillToken(n), tt.fills]) if (typeof x === "string" && x) return x;
  return null;
}
function alikeParts(n) {
  const runs = Array.isArray(n.runs) && n.runs.length ? n.runs : [{ text: n.text ?? "", font: n.font ?? {}, ...ifDefined("fills", n.fills) }];
  const parts = drawnRuns({ ...n, runs });
  const [first, ...others] = new Set(parts.map((r) => r.token));
  const own = textToken(n);
  if (first === void 0 || !others.length && first === own) return null;
  if (others.length || first !== null) return parts;
  const covered = /* @__PURE__ */ new Set(), showing = /* @__PURE__ */ new Set();
  for (const r of runs) {
    const paints = (Array.isArray(r?.fills) ? r.fills : []).filter((p) => p && p.visible !== false && p.opacity !== 0);
    const top = paints.findLastIndex((p) => p.type === "solid" && !p.blend && (parseHex(p.color)?.a ?? 0) >= 1);
    const shows = drawnRuns({ ...n, runs: [r] }).length > 0;
    if (!shows) for (const t of [r?.tokens?.fills].flat()) covered.add(t);
    paints.forEach((p, i) => {
      for (const t of paintTokens(p)) (i < top || !shows ? covered : showing).add(t);
    });
  }
  return covered.has(own) && !showing.has(own) ? parts : null;
}
function paintTokens(p) {
  return [p.tokens?.color, ...(p.type === "gradient" && Array.isArray(p.stops) ? p.stops : []).map((s) => s?.tokens?.color)].flat();
}
function runTokens(n) {
  const runs = n.type === "TEXT" ? colouredRuns(n) ?? alikeParts(n) : null;
  return runs && runs.toSorted((a, b) => Number(isLargeText(a.font)) - Number(isLargeText(b.font))).flatMap((r) => r.token !== null ? [{ fg: r.token, font: r.font }] : []);
}
function strictestFont(n) {
  const shown = drawnRuns(n), stated = shown.filter((r) => r.key !== "");
  const among = stated.length ? stated : shown;
  return (among.find((r) => !isLargeText(r.font)) ?? among[0])?.font ?? n.font;
}
var strokeWidth = (n) => {
  const sides = [n.strokes?.weight, ...Object.values(n.strokes?.weights || {})].filter((x) => typeof x === "number");
  return sides.length ? Math.max(...sides) : null;
};
var clearHex = (c) => parseHex(c)?.a === 0;
function shownStrokes(n) {
  const colours = [...n.strokes?.colors ?? []], others = [...n.strokes?.paints ?? []], out = [];
  for (const kind of n.strokes?.order ?? [...colours.map(() => "color"), ...others.map(() => "paint")]) {
    if (kind === "color") {
      const c = colours.shift();
      if (c === void 0 || clearHex(c)) continue;
      if ((parseHex(c)?.a ?? 0) >= 1) out.length = 0;
      out.push(c);
    } else {
      const p = others.shift();
      if (p && !isClear(p)) out.push(null);
    }
  }
  return out;
}
var strokeStated = (n) => (n.strokes?.colors ?? []).length + (n.strokes?.paints ?? []).length > 0;
var coloursOf = (n, value) => value ? (n.strokes?.colors ?? []).filter((c) => {
  const x = parseHex(c);
  return !!x && x.r === value.r && x.g === value.g && x.b === value.b;
}) : [];
function strokeToken(n, resolve) {
  const names = [...new Set([n.tokens?.strokes].flat())].filter((x) => typeof x === "string" && x !== ""), only = names.length === 1 ? names[0] ?? null : null;
  if (!names.length || !((strokeWidth(n) ?? 0) > 0)) return null;
  const stack = shownStrokes(n);
  if (!stack.length) return strokeStated(n) ? null : only;
  if ((n.strokes?.colors ?? []).length + (n.strokes?.paints ?? []).length < 2) return only;
  const [shown] = stack;
  const given = names.filter((x) => coloursOf(n, resolve(x)).some((c) => stack.includes(c)));
  if (stack.length === 1 && shown !== null && given.length) return given[0] ?? null;
  return only !== null && (given.length > 0 || !coloursOf(n, resolve(only)).length) ? only : null;
}
function seenPaints(paints) {
  const top = paints.findLastIndex((p) => p.type === "solid" && !p.blend && !isClear(p) && (parseHex(p.color)?.a ?? 0) >= 1);
  return new Set(paints.filter((p, i) => i >= top && !isClear(p)));
}
function colourBindings(n, resolve, unhides, staysBlank, noBorder) {
  const out = [];
  const add = (x) => {
    for (const s of Array.isArray(x) ? x : [x]) if (typeof s === "string" && s && !out.includes(s)) out.push(s);
  };
  const addClear = (x) => add([x].flat().filter((s) => typeof s === "string" && unhides(s)));
  const text = n.type === "TEXT", unseen = text ? unseenText(n) : null;
  if (unseen === "blank" && staysBlank(n)) return out;
  const fills = (Array.isArray(n.fills) ? n.fills : []).filter(Boolean);
  const seen = seenPaints(fills), stack = shownStrokes(n);
  const shown = new Set([...seen].flatMap(paintTokens)), others = new Set(fills.filter((f) => !seen.has(f)).flatMap(paintTokens));
  const faded = (name) => unseen === "clear" || !text && fills.length > 0 && !seen.size || others.has(name) && !shown.has(name);
  for (const [k, v] of Object.entries(n.tokens || {})) {
    if (/^stroke\w*Weight$/.test(k)) continue;
    if (/stroke/i.test(k) && !noBorder(n)) for (const name of [v].flat()) {
      const of = coloursOf(n, resolve(name));
      (strokeStated(n) && !stack.length || of.length > 0 && !of.some((c) => stack.includes(c)) ? addClear : add)(name);
    }
    else if (/fill/i.test(k)) for (const name of [v].flat()) (faded(name) ? addClear : add)(name);
  }
  for (const f of fills) (unseen === "clear" || !seen.has(f) ? addClear : add)(f.tokens?.color);
  (unseen === "clear" ? addClear : add)((n.textTokens || {}).fills);
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    if (!r) continue;
    const why = unseenText({ ...n, text: r.text, runs: [r] });
    if (why === "blank") continue;
    (why === "clear" ? addClear : add)(r.tokens?.fills);
    const paints = (Array.isArray(r.fills) ? r.fills : []).filter(Boolean), on = seenPaints(paints);
    for (const p of paints) (on.has(p) ? add : addClear)(paintTokens(p));
  }
  return out;
}
function seenReader(s, variables, tokens) {
  const vars = variableResolver([s.vars || null, variables, tokens]), { alwaysHides, staysFaded } = staysHidden(vars);
  const staysBlank = (n) => alwaysHides(n.tokens?.characters, (v, mode) => {
    const x = v.values?.[mode];
    return typeof x === "string" && !x.trim();
  });
  const everyMode = [...new Set([s.vars, variables, tokens].flatMap((d) => (d?.collections ?? []).flatMap((c) => c.modes || [])))];
  return (n, ancestors, modes) => {
    const byCollection = [...ancestors.map((a) => a.node), n].reduce((m, l) => l.variableModes ? { ...m, ...l.variableModes } : m, modes || {});
    const resolve = (name) => vars.colour(vars.target(name), { byCollection, fallback: "default" });
    const unhides = (name) => resolve(name)?.a === 0 && everyMode.some((mode) => (vars.colour(vars.target(name), { mode, fallback: "none" })?.a ?? 0) > 0);
    const noBorder = (l) => {
      if (l.strokes && strokeWidth(l) !== 0) return false;
      const widths = Object.entries(l.tokens ?? {}).flatMap(([k, v]) => /^stroke\w*Weight$/.test(k) ? [v].flat() : []);
      return !widths.some((w) => (vars.number(vars.target(w), { byCollection, fallback: "default" }) ?? 0) <= 0 && !alwaysHides(w, (v, mode) => (vars.number(v, { mode, fallback: "none" }) ?? 1) <= 0));
    };
    const faded = staysFaded(n) || ancestors.some((a) => staysFaded(a.node));
    const colours = faded ? [] : colourBindings(n, resolve, unhides, staysBlank, noBorder), shown = new Set(colours);
    const unseen = n.type === "TEXT" ? unseenText(n) : null;
    if (!faded && unseen !== "clear") for (const p of [...seenPaints((Array.isArray(n.fills) ? n.fills : []).filter(Boolean)), ...noBorder(n) ? [] : (n.strokes?.paints ?? []).filter((x) => x && !isClear(x))]) for (const t of [...paintTokens(p), ...Object.values(p.tokens ?? {}).flat()]) shown.add(t);
    const border = !faded && !noBorder(n) && (shownStrokes(n).length > 0 || !strokeStated(n) || [n.tokens?.strokes].flat().some((x) => shown.has(x)));
    const effects = new Set(faded ? [] : (n.effects ?? []).filter(Boolean).flatMap((e) => {
      const of = Object.values(e.tokens ?? {}).flat();
      return "color" in e && typeof e.color === "string" && clearHex(e.color) && !of.some((x) => typeof x === "string" && unhides(x)) ? [] : of;
    }));
    return {
      colours,
      words: !faded && !(unseen === "blank" && staysBlank(n)) && !(unseen === "clear" && !colours.length),
      binds: (field, name) => /^(fills|strokes|textRangeFills)$/.test(field) ? shown.has(name) : field === "effects" ? effects.has(name) : /^stroke\w*Weight$/.test(field) ? border || n.strokesInLayout === true || !faded && (!n.strokes || strokeWidth(n) === 0) && !noBorder(n) : true,
      hides: (field, name) => !faded && (/^(fills|strokes|textRangeFills|effects)$/.test(field) ? resolve(name)?.a === 0 : /^stroke\w*Weight$/.test(field) && (vars.number(vars.target(name), { byCollection, fallback: "default" }) ?? 1) <= 0)
    };
  };
}
function mixedModeBindings(screens, variables, tokens, push) {
  for (const s of screens) {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    const defs = /* @__PURE__ */ new Map();
    for (const doc of [tokens, variables, s.vars || null]) for (const v of doc && doc.variables || []) if (v.name) defs.set(v.name, v);
    const colls = [...s.vars && s.vars.collections || [], ...variables && variables.collections || [], ...tokens && tokens.collections || []];
    const collOf = (v) => {
      const keyed = v.collectionKey ? colls.find((c) => c.key === v.collectionKey && Array.isArray(c.modes)) : void 0;
      if (keyed) return keyed;
      const named = colls.filter((c) => c.name === v.collection && Array.isArray(c.modes));
      const modes = Object.keys(v.values || {});
      return named.find((c) => modes.every((m) => c.modes.includes(m))) ?? named[0];
    };
    const seen = seenReader(s, variables, tokens);
    for (const root of screenRoots(s.doc)) {
      const rm = root.resolvedModes;
      if (!rm) continue;
      const use = /* @__PURE__ */ new Map();
      walkVisible(root, (n, ctx) => {
        for (const name of seen(n, ctx.ancestors, rm).colours) {
          const v = defs.get(name);
          if (!v || v.type !== "COLOR") continue;
          const c = collOf(v);
          const mode = c ? modeFor(rm, c.name, c.key) : void 0;
          if (!c || c.modes.length < 2 || mode === void 0) continue;
          const u = getOrInit(use, c.key ?? c.name, () => ({ coll: c, mode, count: 0, tokens: [], nodes: [], samples: [] }));
          u.count++;
          if (!u.tokens.includes(name) && u.tokens.length < 20) u.tokens.push(name);
          if (!u.nodes.includes(n.id) && u.nodes.length < 8) u.nodes.push(n.id);
          if (u.samples.length < 3) u.samples.push(`'${name}' on '${n.name}'`);
        }
      });
      const groups = [];
      for (const u of use.values()) {
        const joined = groups.filter((g) => g.some((o) => o.coll.modes.some((m) => u.coll.modes.includes(m))));
        const merged = [...joined.flat(), u];
        for (const g of joined) groups.splice(groups.indexOf(g), 1);
        groups.push(merged);
      }
      for (const group of groups) {
        const perMode = /* @__PURE__ */ new Map();
        for (const u of group) perMode.set(u.mode, (perMode.get(u.mode) || 0) + u.count);
        if (perMode.size < 2) continue;
        const [major] = [...perMode].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
        if (major === void 0) continue;
        const majority = group.filter((u) => u.mode === major);
        const minority = group.filter((u) => u.mode !== major && u.coll.modes.includes(major));
        const first = minority[0];
        if (!first) continue;
        const names = (list) => list.map((u) => `'${u.coll.name}'`).join(", ");
        const minModes = [...new Set(minority.map((u) => `'${u.mode}'`))].join("/");
        push(
          "warning",
          "mixed-mode-bindings",
          `'${label}' renders ${names(majority)} in '${major}' (\xD7${perMode.get(major)} bindings) but ` + minority.map((u) => `'${u.coll.name}' in '${u.mode}' (\xD7${u.count}: ${u.samples.join(", ")}${u.count > u.samples.length ? " \u2026" : ""})`).join(", ") + ` \u2014 ${minority.length > 1 ? "tokens from these collections show their" : `a token from '${first.coll.name}' shows its`} ${minModes} value in a '${major}' screen. Pin ${names(minority)} to '${major}' in Figma (the frame's variable mode), or alias these tokens under a role name in code \u2014 a theme built from one mode per collection gives them their '${major}' value, which nobody drew.`,
          {
            ...ifDefined("nodeId", first.nodes[0]),
            // the first node binding a minority-mode token
            bindings: [...majority, ...minority].map((u) => ({ collection: u.coll.name, mode: u.mode, tokens: u.tokens, nodes: u.nodes })),
            confirm: `'${label}' binds ${minority.reduce((k, u) => k + u.count, 0)} colour token(s) from ${names(minority)} in ${minModes} while the rest of the screen is '${major}' \u2014 intended, or should they follow '${major}'? Until confirmed, build what was drawn (the ${minModes} values).`
          }
        );
      }
    }
  }
}
var LARGE_TEXT_PX = 24;
var LARGE_BOLD_TEXT_PX = 18.66;
var NON_TEXT_CONTRAST = 3;
function isLargeText(f) {
  const size = f && typeof f.size === "number" ? f.size : 0;
  const bold = !!f && (typeof f.weightValue === "number" ? f.weightValue >= 700 : /(^|\s)(extra\s*)?(bold|black|heavy)/i.test(f.weight || "") && !/semi|demi/i.test(f.weight || ""));
  return size >= LARGE_TEXT_PX || size >= LARGE_BOLD_TEXT_PX && bold;
}
var isDisabledVariant = (n) => n.type === "INSTANCE" && isDisabledLayer(n);
function contrastRendered(screens, variables, tokens, push) {
  const rows = /* @__PURE__ */ new Map();
  for (const s of screens) {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    const docs = [s.vars || null, variables, tokens];
    if (!docs.some((d) => (d && d.variables || []).length)) continue;
    const vars = variableResolver(docs);
    for (const root of screenRoots(s.doc)) {
      const req = { byCollection: root.resolvedModes || {}, fallback: "default" };
      const resolve = (name) => vars.colour(vars.target(name), req);
      const modeLabel = (...names) => {
        const ms = [];
        for (const nm of names) {
          const v = vars.target(nm);
          const m = v && Object.keys(v.values || {}).length > 1 ? vars.modeOf(v, req) : void 0;
          if (m !== void 0 && !ms.includes(m)) ms.push(m);
        }
        return ms.join("/") || "single mode";
      };
      const check = (kind, fgTok, bgTok, required, nodeId) => {
        const fg = resolve(fgTok), bg = resolve(bgTok);
        if (!fg || !bg) return;
        if (kind === "non-text" && fg.a <= 0) return;
        const r = contrastRatio(fg.a < 1 ? compositeOver(fg, bg) : fg, bg);
        if (r >= required) return;
        const mode = modeLabel(fgTok, bgTok);
        const row = getOrInit(rows, [kind, fgTok, bgTok, mode].join("\0"), () => ({ kind, fg: fgTok, bg: bgTok, mode, ratio: Number(r.toFixed(2)), required, screens: [], nodes: [] }));
        if (!row.screens.includes(label)) row.screens.push(label);
        if (row.nodes.length < 4 && !row.nodes.includes(nodeId)) row.nodes.push(nodeId);
      };
      walkVisible(root, (n, ctx) => {
        if (isDisabledVariant(n) || ctx.ancestors.some((a) => isDisabledVariant(a.node))) return;
        if (layerOpacity(n) <= 0 || ctx.ancestors.some((a) => layerOpacity(a.node) <= 0)) return;
        const above = ctx.backdrop.token;
        if (n.type === "TEXT") {
          if (unseenText(n) !== null) return;
          for (const { fg, font } of runTokens(n) ?? [{ fg: textToken(n), font: strictestFont(n) }])
            if (fg && above) check("text", fg, above, isLargeText(font) ? NON_TEXT_CONTRAST : MIN_CONTRAST, n.id);
        } else if (n.type !== "LINE") {
          const byCollection = [...ctx.ancestors.map((a) => a.node), n].reduce((m, l) => l.variableModes ? { ...m, ...l.variableModes } : m, req.byCollection);
          const st = strokeToken(n, (name) => vars.colour(vars.target(name), { byCollection, fallback: "default" }));
          const frames = [...ctx.ancestors, { node: n, hidden: false, backdrop: ctx.backdrop, beneath: ctx.beneath }];
          const outer = st !== null ? outermostControl(frames.slice(-4).reverse().map((f) => f.node)) : -1;
          const inside2 = outer < 0 ? [] : frames.slice(frames.length - 1 - outer);
          const outside = inside2[0]?.backdrop.token ?? null;
          const bg = outside ? resolve(outside) : null;
          if (st !== null && outside && bg) {
            const inner = paintedInside(bg, inside2, resolve);
            const rescued = !!inner && contrastRatio(inner.color, bg) >= NON_TEXT_CONTRAST;
            if (!rescued && !(inner && inner.complex)) check("non-text", st, outside, NON_TEXT_CONTRAST, n.id);
          }
        }
      });
    }
  }
  if (!rows.size) return;
  const list = [...rows.values()].sort((a, b) => b.screens.length - a.screens.length || a.ratio - b.ratio || a.fg.localeCompare(b.fg));
  push(
    "info",
    "token-pair-contrast",
    `${list.length} token pair(s) fail WCAG in the rendered mode(s) \u2014 ask the designer once per pair: ` + list.slice(0, 8).map((p) => `${p.kind === "text" ? "" : "stroke "}'${p.fg}' on '${p.bg}' (${p.mode}) ${p.ratio}:1 < ${p.required}:1 \u2014 ${p.screens.length} screen(s)`).join("; ") + (list.length > 8 ? `; \u2026 (${list.length} in all \u2014 see tokenPairs)` : "") + `. Token-level: the token-bound background (a gradient / image / raw or translucent fill in between is not judged), no compositing \u2014 the per-screen audit's low-contrast / non-text-contrast / contrast-manual measure what renders.`,
    { tokenPairs: list }
  );
}
function toMarkdown(res) {
  const L = [];
  L.push(`# Cross-file check \u2014 ${res.inputs.screens.join(", ") || "(no screens)"}`, "");
  L.push(
    `**${res.summary.blockers} blocker(s)**, ${res.summary.warnings} warning(s), ${res.summary.info} info. Every check here is a JOIN between the screen and the design system \u2014 none of it is visible from either file alone.`,
    ""
  );
  const c = res.coverage;
  if (c && c.distinct) {
    L.push("## Component coverage of THIS screen", "");
    L.push(`| | count |`, `|---|---|`);
    L.push(`| visible instances on the screen | ${c.instances} |`);
    L.push(`| **distinct components** (each lands in exactly one row below) | **${c.distinct}** |`);
    const b = c.buckets || {};
    L.push(`| in **the component catalog** by key (verified) | ${b.localKey || 0} (${c.localPct}%) |`);
    L.push(`| in components.library.json by key (a shared third-party set) | ${b.libraryKey || 0} |`);
    if (c.rekey && c.rekey.rekeyed) L.push(`| same name **and** prop signature as a catalog entry \u2014 proposed, confirm below | ${b.proposed || 0} |`);
    L.push(`| exact name twin only (**unverified**) | ${b.nameOnly || 0} |`);
    L.push(`| name shared with several catalog entries \u2014 left unmatched | ${b.ambiguous || 0} |`);
    L.push(`| no match at all \u2014 new work | ${b.newWork || 0} |`);
    if (c.hiddenOnly) L.push(`| *(not counted: components used only on hidden layers \u2014 not built)* | ${c.hiddenOnly} |`);
    L.push("");
  }
  if (res.componentProposals && res.componentProposals.length) {
    L.push("## Proposed component matches \u2014 confirm before reuse", "");
    L.push(
      "*Matched by name + prop signature because the keys were re-minted (a duplicated file or a re-published library).",
      'Nothing here is accepted until a person sets `"confirmed": true` on the entry in the JSON report.*',
      ""
    );
    const all = res.componentProposals;
    const groups = [
      ["Shared with other exported screens \u2014 confirm once", all.filter((p) => !p.alreadyMapped && (p.sharedWith || 0) > 0)],
      [all.some((p) => p.sharedWith !== void 0) ? "This screen only" : "To confirm", all.filter((p) => !p.alreadyMapped && !((p.sharedWith || 0) > 0))],
      ["Already in the component map \u2014 nothing to confirm", all.filter((p) => p.alreadyMapped)]
    ];
    for (const [title, list] of groups) {
      if (!list.length) continue;
      L.push(`### ${title} (${list.length})`, "");
      L.push("| instance name | \xD7 | \u2192 catalog | id | page | evidence | shared with | why |", "|---|--:|---|---|---|---|--:|---|");
      for (const p of list) {
        const cat = p.catalog;
        if (!cat) continue;
        L.push(`| \`${p.name}\` | ${p.instances} | \`${cat.name}\` | ${cat.id} | ${cat.page || ""} | ${p.evidence}${p.tie ? ` (${p.tie})` : ""} | ${p.sharedWith === void 0 ? "?" : `${p.sharedWith} other screen(s)`} | ${p.reasons.join("; ")} |`);
      }
      L.push("");
    }
    if (res.componentResidual && res.componentResidual.length) {
      const twin = new Set((c && c.entries ? c.entries : []).filter((e) => e.bucket === "libraryKey").map((e) => e.setName));
      const fresh = res.componentResidual.filter((r) => !twin.has(r.name)), known = res.componentResidual.filter((r) => twin.has(r.name));
      L.push(`**Not in the component catalog (${res.componentResidual.length}):** ` + (known.length ? `${known.length} are in components.library.json by key \u2014 third-party, see the table: ${known.map((r) => `\`${r.name}\``).join(", ")}. ` : "") + `${fresh.length} are new work${fresh.length ? ": " + fresh.map((r) => `\`${r.name}\``).join(", ") : ""}.`, "");
    }
  }
  for (const sev of ["blocker", "warning", "info"]) {
    const fs9 = res.findings.filter((f) => f.severity === sev);
    if (!fs9.length) continue;
    L.push(`## ${sev === "blocker" ? "Blockers" : sev === "warning" ? "Warnings" : "Info"} (${fs9.length})`, "");
    for (const f of fs9) L.push(`- \`${f.code}\` ${f.message}`);
    L.push("");
  }
  const pairs = res.findings.find((f) => f.code === "token-pair-contrast")?.tokenPairs || [];
  if (pairs.length) {
    L.push("## Token pairs below WCAG in the rendered modes \u2014 ask once per pair", "");
    L.push("| kind | foreground | background | mode | ratio | needs | screens | nodes |", "|---|---|---|---|--:|--:|---|---|");
    for (const p of pairs) {
      L.push(`| ${p.kind} | \`${p.fg}\` | \`${p.bg}\` | ${p.mode} | ${p.ratio}:1 | ${p.required}:1 | ${p.screens.length}: ${p.screens.slice(0, 4).join(", ")}${p.screens.length > 4 ? ", \u2026" : ""} | ${p.nodes.join(", ")} |`);
    }
    L.push("");
  }
  if (res.notChecked.length) {
    L.push("## Not checked", "", "*These are gaps in the INPUT, not clean results:*", "");
    for (const n of res.notChecked) L.push(`- ${n}`);
    L.push("");
  }
  return L.join("\n") + "\n";
}

// design-to-code/cross-check.ts
function main(argv) {
  const USAGE = `usage: ${scriptCmd("cross-check")} <screen.json>... [--design-system design/export/design-system | design/export/libraries/<dir>] [--variables design/export/variables.json] [--map design/codeconnect.local.json] [--out design/audit/<screen>.cross] [--json] [--gate]`;
  const OPTIONS = {
    "design-system": { type: "string" },
    variables: { type: "string" },
    map: { type: "string" },
    out: { type: "string" },
    json: { type: "boolean" },
    gate: { type: "boolean" },
    help: { type: "boolean", short: "h" }
  };
  const { values: flags, positionals: files } = cliParse("cross-check", argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: true }));
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  if (!files.length) {
    console.error(USAGE);
    return 2;
  }
  const { "design-system": dsDir, variables: varsFile, map: mapFlag, out } = flags;
  const jsonOnly = !!flags.json, gate = !!flags.gate;
  const read = readScreenInputs(files, { variables: varsFile, designSystem: dsDir, map: mapFlag, mapFlag: true });
  if ("errors" in read) {
    for (const e of read.errors) console.error(e);
    return 2;
  }
  for (const n of read.inputs.notes) console.error(n);
  const res = crossCheck(crossCheckInputOf(read.inputs));
  if (jsonOnly) {
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
  } else if (out) {
    fs8.mkdirSync(path7.dirname(out), { recursive: true });
    fs8.writeFileSync(out + ".json", JSON.stringify(res, null, 2) + "\n");
    fs8.writeFileSync(out + ".md", toMarkdown(res));
    console.error(`wrote ${out}.json and ${out}.md`);
  } else {
    process.stdout.write(toMarkdown(res));
  }
  console.error(`${res.summary.blockers} blocker(s), ${res.summary.warnings} warning(s), ${res.summary.info} info`);
  for (const n of res.notChecked) console.error(`note  not checked: ${n}`);
  return gate && res.summary.blockers > 0 ? 1 : 0;
}
if (import.meta.main) runCli(main, { name: "cross-check" });
export {
  main
};

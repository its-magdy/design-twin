// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/verify-build.ts
import fs20 from "node:fs";
import os4 from "node:os";
import path20 from "node:path";
import { parseArgs as parseArgs2 } from "node:util";

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);
var errCode = (e) => e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : void 0;

// bridge/src/hex-color.ts
function formatHex(c) {
  const to = (x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0");
  const a = Math.round(c.a * 255);
  return "#" + to(c.r) + to(c.g) + to(c.b) + (a < 255 ? to(a) : "");
}
function hslRgb(h, s, l) {
  const hue = (h % 360 + 360) % 360;
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 1e12) / 1e12;
  };
  return [f(0), f(8), f(4)];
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
var comp = (x, pct) => x === void 0 || x === "none" ? 0 : x.endsWith("%") ? Number(x.slice(0, -1)) / 100 * pct : Number(x);
var clamp = (n, hi) => Math.min(hi, Math.max(0, n));
var alphaOf = (x) => x === void 0 ? 1 : clamp(comp(x, 1), 1);
var DEGREES = [["deg", 1], ["grad", 0.9], ["rad", 180 / Math.PI], ["turn", 360]];
var degreesOf = (x) => {
  const unit = DEGREES.find(([u]) => x?.endsWith(u));
  return x !== void 0 && unit ? Number(x.slice(0, -unit[0].length)) * unit[1] : comp(x, 1);
};
function parseCssColor(v) {
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  if (t === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (t.startsWith("#")) return parseHex(t);
  const leg = RGB_LEGACY.exec(t);
  const rgb = leg ? leg[1] !== void 0 ? leg.slice(1, 5) : leg.slice(5, 9) : RGB_MODERN.exec(t)?.slice(1, 5);
  if (rgb) {
    const ch = (x) => clamp(comp(x, 255), 255);
    const c = { r: ch(rgb[0]), g: ch(rgb[1]), b: ch(rgb[2]), a: alphaOf(rgb[3]) };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  const hsl = HSL_LEGACY.exec(t) ?? HSL_MODERN.exec(t);
  if (hsl) {
    const sl = (x) => clamp(comp(x, 100), 100) / 100;
    const [r, g, b] = hslRgb(degreesOf(hsl[1]), sl(hsl[2]), sl(hsl[3]));
    const c = { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255), a: alphaOf(hsl[4]) };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  const lab = OKLAB.exec(t), okv = lab ?? OKLCH.exec(t);
  if (okv) {
    const L = clamp(comp(okv[1], 1), 1);
    let a, b;
    if (lab) {
      a = comp(okv[2], 0.4);
      b = comp(okv[3], 0.4);
    } else {
      const C = Math.max(0, comp(okv[2], 0.4)), h = degreesOf(okv[3]) * Math.PI / 180;
      a = C * Math.cos(h);
      b = C * Math.sin(h);
    }
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s3 = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const enc = (c2) => Math.round(255 * clamp(c2 <= 31308e-7 ? 12.92 * c2 : 1.055 * c2 ** (1 / 2.4) - 0.055, 1));
    const c = {
      r: enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s3),
      g: enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s3),
      b: enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s3),
      a: alphaOf(okv[4])
    };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  const srgb = SRGB.exec(t);
  if (srgb) {
    const ch = (x) => Math.round(clamp(comp(x, 1) * 255, 255));
    const c = { r: ch(srgb[1]), g: ch(srgb[2]), b: ch(srgb[3]), a: alphaOf(srgb[4]) };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  return null;
}
function compositeOver(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
  };
}

// bridge/src/json-util.ts
function nullProto() {
  return /* @__PURE__ */ Object.create(null);
}
function isRecord(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function isUnknownArray(x) {
  return Array.isArray(x);
}
function isStringArray(x) {
  return Array.isArray(x) && x.every((v) => typeof v === "string");
}
function ifDefined(key, v) {
  const o = {};
  if (v !== void 0) o[key] = v;
  return o;
}
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v).filter(([, x]) => x !== void 0).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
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
  (function go(node, parentHidden, path21, ancestors, under, beneath) {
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
      path: path21,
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
    for (const [i, kid] of kids.entries()) go(kid, hidden, (path21 ? path21 + " > " : "") + pathOf(kid, i), chain, inside2, memo(() => beneathOf(node, kids, i)));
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
function visibility(roots) {
  const visible = /* @__PURE__ */ new Map(), hidden = /* @__PURE__ */ new Set(), hiddenRoots = [];
  const count = /* @__PURE__ */ new Map();
  walkNodes(roots, (n, ctx) => {
    if (!n.id) return;
    if (ctx.hidden) {
      hidden.add(n.id);
      if (ctx.hiddenRoot) {
        const root = { id: n.id, name: n.name, type: n.type, nodes: 0 };
        hiddenRoots.push(root);
        count.set(n.id, root);
      }
    } else visible.set(n.id, { node: n, parentId: ctx.parent ? ctx.parent.id : null, insideInstance: ctx.insideInstance });
  });
  const tally = (n, root) => {
    if (!n || typeof n !== "object") return;
    const r = root || (count.has(n.id) ? n.id : null);
    const entry = r ? count.get(r) : void 0;
    if (entry) entry.nodes++;
    for (const c of n.children || []) tally(c, r);
  };
  for (const r of roots || []) tally(r, null);
  return { visible, hidden, hiddenRoots };
}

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

// design-to-code/content-hash.ts
import fs from "node:fs";
import path from "node:path";

// bridge/src/hash.ts
import crypto from "node:crypto";
var sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

// design-to-code/content-hash.ts
function stripPullTimes(v, parentKey) {
  if (isUnknownArray(v)) return v.map((x) => stripPullTimes(x, parentKey));
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "exportedAt") continue;
    if (k === "at" && parentKey === "_slices") continue;
    out[k] = stripPullTimes(x, k);
  }
  return out;
}
function exportContentSha256(docs) {
  const list = isUnknownArray(docs) ? docs : [docs];
  return sha256Hex(JSON.stringify(list.map((d) => stripPullTimes(d))));
}
function fileHashes(files, cwd, cached) {
  const out = {};
  for (const rel of isUnknownArray(files) ? files.map(String) : []) {
    try {
      out[rel] = sha256Hex(cached?.(rel) ?? fs.readFileSync(path.join(cwd, rel))).slice(0, 16);
    } catch {
      out[rel] = null;
    }
  }
  return out;
}
var RESOLVE_EXT = ["tsx", "ts", "jsx", "js"];
var isFile = (abs) => {
  try {
    return fs.statSync(abs).isFile();
  } catch {
    return false;
  }
};
function mappedModulePath(raw, cwd) {
  if (typeof raw !== "string") return null;
  const s = (raw.split("#")[0] ?? "").trim().split("\\").join("/");
  if (!s || s.startsWith("/") || /^[A-Za-z]:/.test(s) || /^[@~]/.test(s) || s.includes(":")) return null;
  const rel = path.posix.normalize(s).replace(/\/+$/, "");
  if (rel === ".." || rel.startsWith("../") || rel === "." || !rel) return null;
  const dotted = /\.[A-Za-z0-9]+$/.test(path.posix.basename(rel));
  if (cwd === void 0) return dotted ? rel : null;
  if (dotted && isFile(path.join(cwd, rel))) return rel;
  const tries = [...RESOLVE_EXT.map((e) => `${rel}.${e}`), ...RESOLVE_EXT.map((e) => `${rel}/index.${e}`)];
  return tries.find((t) => isFile(path.join(cwd, t))) ?? (dotted ? rel : null);
}
function mapModules(plan) {
  const out = [];
  if (isRecord(plan.anchors)) {
    for (const a of Object.values(plan.anchors)) if (isRecord(a)) out.push(a.mapModule);
  }
  if (isUnknownArray(plan.components)) {
    for (const c of plan.components) if (isRecord(c)) out.push(c.mapModule);
  }
  return out;
}
function planCodeFiles(plan, cwd) {
  const listed3 = isUnknownArray(plan.files) ? plan.files.map(String) : [];
  const seen = new Set(listed3.map((f) => path.posix.normalize(f.trim().split("\\").join("/"))));
  const extra = /* @__PURE__ */ new Set();
  for (const m of mapModules(plan)) {
    const rel = mappedModulePath(m, cwd);
    if (rel !== null && !seen.has(rel)) extra.add(rel);
  }
  return [...listed3, ...[...extra].sort()];
}
function planCodeSkipped(plan, cwd) {
  const out = /* @__PURE__ */ new Set();
  for (const m of mapModules(plan)) {
    if (typeof m !== "string" || !m.trim()) continue;
    const rel = mappedModulePath(m, cwd);
    if (rel === null || !isFile(path.join(cwd, rel))) out.add(m.trim());
  }
  return [...out].sort();
}
function planCodeSkippedNote(plan, cwd) {
  const s = planCodeSkipped(plan, cwd);
  return s.length ? `mapModule path(s) not hashed with this plan's code: ${s.slice(0, 6).join(", ")}${s.length > 6 ? `, +${s.length - 6} more` : ""} \u2014 not a file under the project (an \`@/\`/\`~/\` alias, a package, a path outside the project, or a path that names no file even with .tsx/.ts/.jsx/.js or /index added), so an edit to it does not reopen the plan; for code this project owns write the project-relative file path` : null;
}
function planHash(plan) {
  const copy = { ...plan || {} };
  delete copy.status;
  delete copy.waivers;
  delete copy.descopes;
  delete copy.verification;
  return sha256Hex(JSON.stringify(copy)).slice(0, 16);
}
function legacyPlanHash(plan) {
  const copy = structuredClone({ ...plan || {} });
  delete copy.status;
  delete copy.waivers;
  delete copy.descopes;
  if (isRecord(copy.verification)) {
    const v = { ...copy.verification };
    delete v.hook;
    if (Object.keys(v).length) copy.verification = v;
    else delete copy.verification;
  }
  return sha256Hex(JSON.stringify(copy)).slice(0, 16);
}
function hookHashOf(hook, plan) {
  const h = hook && typeof hook.planHash === "string" ? hook.planHash : null;
  if (h === null) return null;
  if (h === planHash(plan)) return "current";
  return h === legacyPlanHash(plan) ? "legacy" : null;
}

// design-to-code/audit-gate.ts
import fs10 from "node:fs";
import path10 from "node:path";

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
function legacyBlockerIds(findings) {
  return findings.filter((f) => f.severity === "blocker").map((f, i) => `${f.code || "blocker"}#${i}`);
}

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
var PASSING_VERDICTS = ["pass", "pass-with-deviations"];
function isPassingVerdict(v) {
  return typeof v === "string" && PASSING_VERDICTS.includes(v);
}
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// design-to-code/doc-guards.ts
function optArrayOf(x, each) {
  return x === void 0 || Array.isArray(x) && x.every(each);
}
var optObj = (x) => x === void 0 || isJsonObject(x);
var optStr = (x) => x === void 0 || typeof x === "string";
var anyObject = (x) => isJsonObject(x);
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
function isReportBehaviour(x) {
  return isJsonObject(x) && typeof x.ran === "boolean" && isJsonObject(x.summary) && ["pass", "fail", "warn", "notRun", "unsupported"].every((k) => isJsonObject(x.summary) && isNum(x.summary[k])) && Array.isArray(x.checks) && x.checks.every(isBehaviourCheck) && optStr(x.why) && optStr(x.headline);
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
function parsePlan(x) {
  return isPlan(x) ? { plan: x } : { error: planProblem(x) || "is not a plan" };
}
var recIsCount = (x) => typeof x === "number" && Number.isFinite(x);
var recIsStr = (v) => typeof v === "string";
var recNeed = (ok2) => ({ need: true, ok: ok2 });
var recOpt = (ok2) => ({ need: false, ok: ok2 });
var recClosed = (o, at, fields) => {
  const out = Object.keys(o).filter((k) => !Object.hasOwn(fields, k)).map((k) => `${at}${k}`);
  for (const [k, f] of Object.entries(fields)) if (o[k] === void 0 ? f.need : !f.ok(o[k])) out.push(`${at}${k}`);
  return out;
};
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
var RECORD_V1_KEYS = ["by", "at", "report", "reportSha256", "verdict", "headline", "behaviourHeadline", "counts"];
function recordV2OnlyKeys(rec) {
  return Object.keys(rec).filter((k) => !RECORD_V1_KEYS.includes(k) && RECORD_KEYS.includes(k));
}
function isRecordV2Shaped(rec) {
  return rec.schema !== void 0 || recordV2OnlyKeys(rec).length > 0;
}
function recordV1HandKeys(rec) {
  return isRecordV2Shaped(rec) ? [] : Object.keys(rec).filter((k) => !RECORD_KEYS.includes(k));
}
function recordProblems(rec) {
  const out = recClosed(rec, "", RECORD_FIELDS);
  if (isJsonObject(rec.counts)) out.push(...recClosed(rec.counts, "counts.", RECORD_COUNTS));
  if (Array.isArray(rec.deltas)) rec.deltas.forEach((d, i) => out.push(...isJsonObject(d) ? recClosed(d, `deltas[${i}].`, RECORD_DELTA) : [`deltas[${i}]`]));
  if (isJsonObject(rec.a11y)) out.push(...recClosed(rec.a11y, "a11y.", RECORD_A11Y));
  return out;
}
function isVerificationRecord(x) {
  return isJsonObject(x) && isRecordV2Shaped(x) && recordProblems(x).length === 0;
}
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

// bridge/src/read-json.ts
import fs2 from "node:fs";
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
function readRegularFile(file) {
  try {
    if (!fs2.statSync(file).isFile()) return null;
  } catch {
    return null;
  }
  let fd;
  try {
    fd = fs2.openSync(file, "r");
  } catch {
    return null;
  }
  try {
    return fs2.fstatSync(fd).isFile() ? fs2.readFileSync(fd) : null;
  } catch {
    return null;
  } finally {
    fs2.closeSync(fd);
  }
}
function readJsonOrNull(file, guard) {
  const r = readJson(file, guard);
  return "doc" in r ? r.doc : null;
}

// design-to-code/node-artefacts.ts
import fs9 from "node:fs";
import path9 from "node:path";

// bridge/src/pages-layout.ts
function safe(id) {
  return String(id).replace(/[^a-zA-Z0-9]/g, "_");
}
var MAX_STEM = 180;
function fitName(name, max) {
  if (name.length <= max) return name;
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  const hash = (h >>> 0).toString(16).padStart(8, "0");
  return name.slice(0, Math.max(1, max - hash.length - 1)) + "_" + hash;
}
function nodeStem(name, id) {
  const tail = "__" + safe(id);
  return fitName(safe(name), MAX_STEM - tail.length) + tail;
}
var SAFE_NODE_ID_RE = /^(?:\d+_\d+|I\d+_\d+(?:_\d+_\d+)+)$/;
function nodeIdFromSafe(safeId) {
  if (!SAFE_NODE_ID_RE.test(safeId)) return null;
  return safeId.replace(/(\d+)_(\d+)/g, "$1:$2").replace(/_/g, ";");
}
function nodeIdFromStem(stem) {
  const s = String(stem || "");
  const i = s.lastIndexOf("__");
  return i < 0 ? null : nodeIdFromSafe(s.slice(i + 2));
}
function screenStem(name, id) {
  return nodeStem(name || "layer", id);
}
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

// bridge/src/project-layout.ts
import fs3 from "node:fs";
import path2 from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path2.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path2.join(DESIGN_DIR, "target.json");
var MAP_FILE = path2.join(DESIGN_DIR, "codeconnect.local.json");
var LEGACY_MAP_FILE = "codeconnect.local.json";
var PLAN_DIR = path2.join(DESIGN_DIR, "plan");
var AUDIT_DIR = path2.join(DESIGN_DIR, "audit");
var VERIFY_DIR = path2.join(DESIGN_DIR, "verify");
var SNAPSHOT_DIR = path2.join(DESIGN_DIR, ".sync");
var MERGED_VARIABLES_FILE = "variables.json";
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path2.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
function isDesignTwinDir(dir) {
  const has = (...p) => fs3.existsSync(path2.join(dir, ...p));
  const holdsExport = (...at) => has(...at, "design-system.json") || has(...at, "design-system", "tokens.json") || has(...at, "pages", "index.json");
  const holdsPlan = () => {
    try {
      return listPlans(path2.join(dir, path2.basename(PLAN_DIR))).length > 0;
    } catch {
      return false;
    }
  };
  return has(path2.basename(TARGET_FILE)) || has(path2.basename(MAP_FILE)) || holdsExport(EXPORT_SUBDIR) || has(EXPORT_SUBDIR, MERGED_VARIABLES_FILE) || has(EXPORT_SUBDIR, "libraries") || holdsExport() || holdsPlan();
}
function listPlans(dir) {
  if (!fs3.existsSync(dir)) return [];
  return fs3.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
}

// design-to-code/map-util.ts
var alnumKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
var nameKey = (s) => String(s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "").normalize("NFC");
function getOrInit(m, k, init) {
  const have = m.get(k);
  if (have !== void 0) return have;
  const made = init();
  m.set(k, made);
  return made;
}

// design-to-code/verify-sets.ts
import fs8 from "node:fs";
import path8 from "node:path";

// design-to-code/verify-status.ts
import path7 from "node:path";
import fs7 from "node:fs";

// design-to-code/run-cache.ts
import fs5 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";

// bridge/src/file-lock.ts
import crypto2 from "node:crypto";
import fs4 from "node:fs";
import os from "node:os";
import path3 from "node:path";
var STALE_MS = 3e4;
var WAIT_MS = 1e4;
var POLL_MS = 25;
var LIVE_STALE_MS = 2 * 6e4;
var UNWRITTEN_STALE_MS = 2e3;
var TRANSIENT_MS = 2e3;
var TRANSIENT_CODES = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var lockFileOf = (file) => file + ".lock";
var breakGuardOf = (lockFile) => lockFile + ".break";
var LockBusy = class extends Error {
  lockFile;
  constructor(lockFile, message) {
    super(message);
    this.name = "LockBusy";
    this.lockFile = lockFile;
  }
};
var LockLost = class extends LockBusy {
  constructor(lockFile) {
    super(lockFile, `${lockFile} was taken over by another writer while this one held it \u2014 nothing more written; retry`);
    this.name = "LockLost";
  }
};
var PID_NS = (() => {
  if (process.platform !== "linux") return "";
  try {
    return fs4.readlinkSync("/proc/self/ns/pid");
  } catch {
    return "";
  }
})();
function holderOf(text) {
  try {
    const v = JSON.parse(text);
    if (v === null || typeof v !== "object" || !("pid" in v) || !("host" in v) || !("at" in v) || !("token" in v)) return null;
    const { pid, host, at, token } = v;
    const ns = "ns" in v ? v.ns : "";
    return typeof pid === "number" && Number.isInteger(pid) && pid > 0 && typeof host === "string" && typeof at === "number" && typeof token === "string" && typeof ns === "string" ? { pid, host, at, token, ns } : null;
  } catch {
    return null;
  }
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errCode(e) === "EPERM";
  }
}
var sameMachine = (h) => h.host === os.hostname() && h.ns === PID_NS;
var thisProcess = () => ({ pid: process.pid, host: os.hostname(), ...PID_NS ? { ns: PID_NS } : {} });
function processState(p) {
  if (!Number.isInteger(p.pid) || p.pid <= 0 || !sameMachine({ host: p.host, ns: p.ns ?? "" })) return "unknown";
  return pidAlive(p.pid) ? "alive" : "gone";
}
var read = (file) => {
  try {
    return fs4.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
var ageOf = (t) => Math.abs(Date.now() - t);
var describeHolder = (text) => {
  const h = text === null ? null : holderOf(text);
  return h ? `process ${h.pid}${h.host !== os.hostname() ? ` on ${h.host}` : ""} since ${new Date(h.at).toISOString()}` : "another process";
};
function isStale(file, text, staleMs, liveStaleMs = LIVE_STALE_MS) {
  const h = holderOf(text);
  if (h === null) {
    try {
      return ageOf(fs4.statSync(file).mtimeMs) > Math.min(staleMs, UNWRITTEN_STALE_MS);
    } catch {
      return false;
    }
  }
  const state = processState(h);
  if (state !== "unknown") return state === "gone" || ageOf(h.at) > Math.max(staleMs, liveStaleMs);
  return ageOf(h.at) > staleMs;
}
var stampOf = (token) => JSON.stringify({ ...thisProcess(), at: Date.now(), token });
function claim(file, token) {
  const fd = fs4.openSync(file, "wx");
  const mine = stampOf(token);
  try {
    fs4.writeSync(fd, mine);
  } catch (e) {
    fs4.closeSync(fd);
    fs4.rmSync(file, { force: true });
    throw e;
  }
  fs4.closeSync(fd);
  return read(file) === mine ? mine : null;
}
function breakStale(lockFile, seen, staleMs = STALE_MS, liveStaleMs = LIVE_STALE_MS) {
  const guard = breakGuardOf(lockFile);
  let mine;
  try {
    mine = claim(guard, crypto2.randomBytes(8).toString("hex"));
  } catch (e) {
    if (errCode(e) !== "EEXIST") throw e;
    const g = read(guard);
    if (g !== null && isStale(guard, g, staleMs) && read(guard) === g) try {
      fs4.unlinkSync(guard);
    } catch {
    }
    return false;
  }
  if (mine === null) return false;
  try {
    if (read(lockFile) !== seen || !isStale(lockFile, seen, staleMs, liveStaleMs)) return false;
    if (read(guard) !== mine) return false;
    try {
      fs4.unlinkSync(lockFile);
    } catch (e) {
      if (errCode(e) === "ENOENT") return false;
      throw e;
    }
    return true;
  } finally {
    if (read(guard) === mine) try {
      fs4.rmSync(guard, { force: true });
    } catch {
    }
  }
}
var maybeTransient = (code) => process.platform === "win32" && code !== void 0 && TRANSIENT_CODES.has(code);
var sleeper = new Int32Array(new SharedArrayBuffer(4));
var sleepSync = (ms) => {
  Atomics.wait(sleeper, 0, 0, ms);
};
function acquireFileLock(lockFile, opts = {}) {
  const staleMs = opts.staleMs ?? STALE_MS, waitMs = opts.waitMs ?? WAIT_MS, liveStaleMs = opts.liveStaleMs ?? LIVE_STALE_MS;
  const token = crypto2.randomBytes(8).toString("hex");
  fs4.mkdirSync(path3.dirname(path3.resolve(lockFile)), { recursive: true });
  const t0 = Date.now();
  let firstTransientAt = null;
  const transientYet = (e) => {
    if (!maybeTransient(errCode(e))) return false;
    firstTransientAt ??= Date.now();
    return Date.now() - firstTransientAt < TRANSIENT_MS;
  };
  for (; ; ) {
    let mine = null, text = null, transient = false;
    let refused = null;
    try {
      mine = claim(lockFile, token);
    } catch (e) {
      const code = errCode(e);
      if (code === "EEXIST") {
        text = read(lockFile);
        if (text !== null && isStale(lockFile, text, staleMs, liveStaleMs)) {
          try {
            if (breakStale(lockFile, text, staleMs, liveStaleMs)) continue;
          } catch (be) {
            if (transientYet(be)) transient = true;
            else refused = be;
          }
        }
      } else if (transientYet(e)) transient = true;
      else throw e;
    }
    if (!transient) firstTransientAt = null;
    if (mine !== null) {
      const held = mine;
      const stillMine = () => read(lockFile) === held;
      return {
        // only our own lock: one broken as stale and taken by another holder is theirs now
        release: () => {
          if (stillMine()) try {
            fs4.rmSync(lockFile, { force: true });
          } catch {
          }
        },
        stillMine,
        assertMine: () => {
          if (!stillMine()) throw new LockLost(lockFile);
        }
      };
    }
    const waited = Date.now() - t0;
    if (waited >= waitMs) {
      if (refused !== null) throw refused;
      if (transient) throw new LockBusy(lockFile, `${lockFile} could not be created for ${Math.round((Date.now() - (firstTransientAt ?? t0)) / 100) / 10}s (a lock just released is still being removed, or a scan holds it); retry`);
      throw new LockBusy(lockFile, `${lockFile} is held by ${describeHolder(text)} \u2014 another write was still in progress after ${Math.round(waited / 100) / 10}s; retry once it is done`);
    }
    sleepSync(Math.min(POLL_MS, waitMs - waited));
  }
}

// design-to-code/run-cache.ts
var CACHE_NAME = "designtwin-verify";
var RUN_CACHE_SEGMENTS = ["node_modules", ".cache", CACHE_NAME];
var shortSha = (s) => sha256Hex(s).slice(0, 16);
var isDir = (p) => {
  try {
    return fs5.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
var exists = (p) => fs5.existsSync(p);
function realpath(p) {
  if (typeof fs5.realpathSync.native === "function") {
    try {
      return fs5.realpathSync.native(p);
    } catch {
    }
  }
  return fs5.realpathSync(p);
}
function canonical2(p) {
  const abs = path4.resolve(p);
  try {
    return realpath(abs);
  } catch {
    const parent = path4.dirname(abs);
    return parent === abs ? abs : path4.join(canonical2(parent), path4.basename(abs));
  }
}
var hasPnp = (d) => exists(path4.join(d, ".pnp.cjs")) || exists(path4.join(d, ".pnp.js"));
function isWorkspaceRoot(d) {
  if (exists(path4.join(d, "pnpm-workspace.yaml"))) return true;
  const r = readJson(path4.join(d, "package.json"), anyJson);
  return "doc" in r && isJsonObject(r.doc) && r.doc.workspaces !== void 0;
}
function installRootOf(dir) {
  let P = null;
  for (let d = dir; ; d = path4.dirname(d)) {
    if (exists(path4.join(d, "package.json"))) {
      P = d;
      break;
    }
    if (exists(path4.join(d, ".git")) || path4.dirname(d) === d) return null;
  }
  if (isDir(path4.join(P, "node_modules"))) return P;
  let ws = null;
  for (let d = P; ; d = path4.dirname(d)) {
    if (isWorkspaceRoot(d)) {
      ws = d;
      break;
    }
    if (exists(path4.join(d, ".git")) || path4.dirname(d) === d) break;
  }
  if (ws !== null && isDir(path4.join(ws, "node_modules"))) return ws;
  if (hasPnp(P) || ws !== null && hasPnp(ws)) return null;
  return P;
}
function runCacheOf(verifyDir) {
  const v = canonical2(verifyDir);
  const root = installRootOf(v);
  if (root !== null) {
    const cache = path4.join(root, ...RUN_CACHE_SEGMENTS);
    const rel = path4.relative(root, v).split(path4.sep).join("/");
    return { dir: rel === VERIFY_DIR.split(path4.sep).join("/") ? cache : path4.join(cache, "dirs", shortSha(rel)), root };
  }
  return { dir: path4.join(os2.tmpdir(), CACHE_NAME, shortSha(v)), root: v };
}
function runCacheDir(verifyDir) {
  return runCacheOf(verifyDir).dir;
}
function planLockOf(planFile) {
  const abs = canonical2(planFile);
  const root = installRootOf(path4.dirname(abs));
  if (root === null) return { lockFile: lockFileOf(planFile), cache: null };
  const rel = path4.relative(root, abs).split(path4.sep).join("/");
  const dir = path4.join(root, ...RUN_CACHE_SEGMENTS);
  return { lockFile: path4.join(dir, "plan-locks", `${path4.basename(abs)}.${shortSha(rel)}.lock`), cache: { dir, root } };
}
var planLockFile = (planFile) => planLockOf(planFile).lockFile;
var PLAN_LOCK_UNWRITABLE = /* @__PURE__ */ new Set(["EACCES", "EPERM", "EROFS"]);
function planLockRefused(planFile, e) {
  const code = errCode(e);
  const { cache } = planLockOf(planFile);
  return cache !== null && code !== void 0 && PLAN_LOCK_UNWRITABLE.has(code) ? new RunCacheUnwritable(cache.dir, cache.root, code) : e;
}
var GONE_CODES = /* @__PURE__ */ new Set(["ENOENT", "ENOTDIR"]);
var RunCacheUnwritable = class extends Error {
  cacheDir;
  root;
  /** `code`: the refusal's errno, or "read" when the run cache exists but cannot be read (--wait). ENOENT / ENOTDIR are
   *  not a permission: a directory on the way was removed while the run wrote there */
  constructor(cacheDir, root, code) {
    super(GONE_CODES.has(code) ? `run cache ${cacheDir} disappeared \u2014 was node_modules reinstalled during the run? (a reinstall clears node_modules/.cache: the live status and the staged files with it) \u2014 start a new run once it is back` : `run cache ${cacheDir} is not ${code === "read" ? "readable" : "writable"} (sandbox write scope?) \u2014 run from ${root} or allow ${code === "read" ? "access" : "writes"} there`);
    this.name = "RunCacheUnwritable";
    this.cacheDir = cacheDir;
    this.root = root;
  }
};

// design-to-code/cli-args.ts
import path6 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// design-to-code/proc.ts
import { spawn, spawnSync } from "node:child_process";
import fs6 from "node:fs";
import os3 from "node:os";
import path5 from "node:path";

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
var flushStdio = () => Promise.all([process.stdout, process.stderr].map((s) => new Promise((r) => {
  const st = inFlight.get(s);
  if (!st || st.n === 0) r();
  else st.idle.push(r);
}))).then(() => void 0);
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
function exitFlushed(code, capMs = 2e3) {
  const exit = () => process.exit(code);
  setTimeout(exit, capMs).unref();
  void flushStdio().then(exit);
}

// design-to-code/proc.ts
var readBytes = (f) => {
  try {
    return fs6.readFileSync(f);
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
    dir = fs6.mkdtempSync(path5.join(os3.tmpdir(), "dt-spawn-"));
  } catch {
  }
  if (dir === null) return piped();
  const outF = path5.join(dir, "out"), errF = path5.join(dir, "err");
  try {
    let out = null, err = null;
    try {
      out = fs6.openSync(outF, "wx+");
      err = fs6.openSync(errF, "wx+");
    } catch {
      if (out !== null) fs6.closeSync(out);
      return piped();
    }
    let s;
    try {
      s = spawnSync(cmd, args, { ...opts, stdio: [stdin, out, err] });
    } finally {
      fs6.closeSync(out);
      fs6.closeSync(err);
    }
    const bytes = readBytes(outF);
    return { ...done(s, bytes.toString("utf8"), readBytes(errF).toString("utf8")), ...o.binary ? { stdoutBytes: bytes } : {} };
  } finally {
    try {
      fs6.rmSync(dir, { recursive: true, force: true });
    } catch {
    }
  }
}
function runSync(cmd, args, o = {}) {
  const valid = (r2) => o.expect === void 0 ? true : o.expect === "stdout" ? r2.stdout.length > 0 : o.expect instanceof RegExp ? o.expect.test(r2.stdout) || o.expect.test(r2.stderr) : o.expect(r2);
  let r = syncOnce(cmd, args, o, 1);
  if (!valid(r) && r.status === 0 && !r.error) {
    if (!o.quiet) process.stderr.write(`[spawn-helper] ${path5.basename(cmd)} ${args.slice(0, 2).join(" ")}: exit 0 but its output failed the check (stdout ${r.stdout.length} B) \u2014 re-running once
`);
    r = syncOnce(cmd, args, o, 2);
  }
  if (!valid(r)) r.lost = `output failed its check after ${r.attempts} run(s) (stdout ${r.stdout.length} B, status ${r.status})`;
  return r;
}
var pause = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/cli-args.ts
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var shellArg = (a) => /^[\w@%+=:,./-]+$/.test(a) ? a : shellQuote(a);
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

// design-to-code/verify-status.ts
var STATUS_SCHEMA = "designtwin/verify-status@2";
var STATUS_PHASES = ["queued", "starting", "renderer-found", "renderer-ready", "measuring", "measured", "driving", "done", "failed", "blocked"];
var TERMINAL_PHASES = ["done", "failed", "blocked"];
var isPhase = (x) => typeof x === "string" && STATUS_PHASES.some((p) => p === x);
var optStr2 = (x) => x === void 0 || typeof x === "string";
var isCodeBefore = (x) => isJsonObject(x) && isJsonObject(x.at) && isMeasuredCode(x.at) && typeof x.at.from === "string" && isJsonObject(x.at.written) && Object.values(x.at.written).every((t) => typeof t === "number") && (x.captures === void 0 || Array.isArray(x.captures) && x.captures.every((c) => typeof c === "string"));
var isOwnRunStamp = (x) => isJsonObject(x) && typeof x.pid === "number" && typeof x.host === "string" && optStr2(x.ns) && typeof x.startedAt === "string" && typeof x.deadline === "string";
var isFailureCount = (x) => typeof x === "number" && Number.isInteger(x) && x >= 0;
var isReplacedRun = (x) => isJsonObject(x) && typeof x.runId === "string" && isPhase(x.phase) && typeof x.at === "string";
function isVerifyStatusV2(x) {
  return isJsonObject(x) && x.schema === STATUS_SCHEMA && typeof x.screen === "string" && typeof x.runId === "string" && typeof x.rev === "number" && isPhase(x.phase) && typeof x.detail === "string" && typeof x.at === "string" && (x.by === "verify-probe" || x.by === "agent" || x.by === "orchestrator") && optStr2(x.expectationSha256) && optStr2(x.measuredSha256) && optStr2(x.evidenceSha256) && (x.code === void 0 || isMeasuredCode(x.code)) && (x.codeBefore === void 0 || isCodeBefore(x.codeBefore)) && (x.published === void 0 || Array.isArray(x.published) && x.published.every((p) => typeof p === "string")) && (x.ownRun === void 0 || isOwnRunStamp(x.ownRun)) && (x.probeFailures === void 0 || isFailureCount(x.probeFailures)) && (x.replaced === void 0 || isReplacedRun(x.replaced));
}
isVerifyStatusV2.expected = "a verify status @2 {schema, screen, runId, rev, phase, detail, at, by}";
var liveStatusFile = (base) => path7.join(runCacheDir(path7.dirname(base)), setFile(path7.basename(base), "status"));
function readStatusFile(file) {
  const r = readJson(file, anyJson);
  if (!("doc" in r)) return null;
  if (isVerifyStatusV2(r.doc)) return r.doc;
  if (isJsonObject(r.doc) && (r.doc.ownRun !== void 0 || r.doc.code !== void 0 || r.doc.codeBefore !== void 0 || r.doc.probeFailures !== void 0 || r.doc.replaced !== void 0)) {
    const { ownRun, probeFailures, replaced, code, codeBefore, ...rest } = r.doc;
    const kept = {
      ...rest,
      ...isOwnRunStamp(ownRun) ? { ownRun } : {},
      ...isFailureCount(probeFailures) ? { probeFailures } : {},
      ...isReplacedRun(replaced) ? { replaced } : {},
      ...isMeasuredCode(code) ? { code } : {},
      ...isCodeBefore(codeBefore) ? { codeBefore } : {}
    };
    if (isVerifyStatusV2(kept)) return kept;
  }
  return isJsonObject(r.doc) && r.doc.schema === void 0 && typeof r.doc.phase === "string" ? "v1" : null;
}
function runCommands(base, open) {
  const vs = scriptCmd("verify-screen"), S = shellArg(path7.basename(base)), id = shellArg(open.runId), dir = shellArg(path7.resolve(path7.dirname(base)));
  return { waitIt: `${vs} --wait ${S} --run ${id} --dir ${dir}`, endIt: `${vs} --status ${S} --phase failed --run ${id} --dir ${dir}` };
}
function openRunSets(verifyDir) {
  let files;
  try {
    files = fs7.readdirSync(runCacheDir(verifyDir), { withFileTypes: true });
  } catch {
    return [];
  }
  return files.filter((e) => e.isFile() && setBaseOf(e.name, "status") !== null).map((e) => setBaseOf(e.name, "status") ?? e.name).filter((name) => {
    const st = readStatusFile(liveStatusFile(path7.join(verifyDir, name)));
    return st !== null && st !== "v1" && !TERMINAL_PHASES.includes(st.phase);
  }).sort();
}

// design-to-code/verify-sets.ts
var RESERVED_SLUGS = /* @__PURE__ */ new Set(["expected", "report", "measured", "status", "evidence", "prev", "retired", "diff", "forced-colors", "json", "md", "png", "tmp"]);
var MAX_SLUG = 32;
var VARIANT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var STEM_RE = /^[A-Za-z0-9_]+$/;
var isVariantSlug = (s) => s.length <= MAX_SLUG && VARIANT_RE.test(s) && !RESERVED_SLUGS.has(s);
function parseSetName(name) {
  const dot = name.indexOf(".");
  const stem = dot < 0 ? name : name.slice(0, dot);
  const variant = dot < 0 ? null : name.slice(dot + 1);
  if (!STEM_RE.test(stem)) return null;
  const nodeId = nodeIdFromStem(stem);
  if (nodeId === null) return null;
  if (variant !== null && !isVariantSlug(variant)) return null;
  return { stem, nodeId, variant };
}
function nodeIdFromSetName(name) {
  const dot = name.indexOf(".");
  return nodeIdFromStem(dot < 0 ? name : name.slice(0, dot));
}
var SET_FILE = {
  /** the expectation (verify-screen --expect) — what names the set */
  expected: ".expected.json",
  /** the expectation --expect replaced, kept beside it */
  expectedPrev: ".expected.prev.json",
  /** the report and its markdown (verify-screen --compare) */
  report: ".report.json",
  reportMd: ".report.md",
  /** what the probe (or the verifier) measured */
  measured: ".measured.json",
  /** the run's status (verify-run.ts: the live one is in the run cache, the final one published here) */
  status: ".status.json",
  /** the interactions the verifier drove (--interactions) */
  evidence: ".evidence.json",
  /** the probe's visual diff and forced-colors screenshot */
  diff: ".diff.png",
  forcedColors: ".forced-colors.png",
  /** an expectation moved aside: history, never a live set (allSets) */
  retired: ".expected.json.retired"
};
var setFile = (base, kind) => base + SET_FILE[kind];
var setBaseOf = (file, kind) => file.endsWith(SET_FILE[kind]) ? file.slice(0, -SET_FILE[kind].length) : null;
var siblingFile = (file, from, to) => {
  const b = setBaseOf(file, from);
  return b === null ? file : setFile(b, to);
};
var EXPECTED_SUFFIX = SET_FILE.expected;
var TRAILING_SEP = path8.sep === "\\" ? /[\\/]+$/ : /\/+$/;
var NAMING_KINDS = ["expected", "report", "measured"];
var namedBy = (f) => {
  for (const k of NAMING_KINDS) if (f.endsWith(SET_FILE[k])) return f.slice(0, -SET_FILE[k].length);
  return null;
};
function allSets(verifyDir) {
  let files;
  try {
    files = fs8.readdirSync(verifyDir);
  } catch {
    return [];
  }
  const have = new Set(files);
  const names = /* @__PURE__ */ new Set();
  for (const f of files) {
    const named = namedBy(f);
    if (named !== null) names.add(named);
    else if (f.endsWith(SET_FILE.retired)) names.add(f.slice(0, -SET_FILE.retired.length));
  }
  return [...names].sort().map((name) => ({ name, retired: !have.has(setFile(name, "expected")) && have.has(setFile(name, "retired")) }));
}
function verifySets(verifyDir) {
  return allSets(verifyDir).filter((s) => !s.retired).map((s) => s.name);
}
function setFacts(verifyDir, name) {
  const exp = readJsonOrNull(setFile(path8.join(verifyDir, name), "expected"), isJsonObject);
  const rep = readJsonOrNull(setFile(path8.join(verifyDir, name), "report"), isJsonObject);
  return setFactsOf(exp, rep);
}
function setFactsOf(exp, rep) {
  const str2 = (x) => typeof x === "string" && x ? x : null;
  const e = isJsonObject(exp) ? exp : null;
  const frame = e && isJsonObject(e.frame) ? e.frame : null;
  const r = isJsonObject(rep) ? rep : null;
  return { expectedId: str2(frame && frame.nodeId), expectedName: str2(frame && frame.name), reportId: str2(r && r.nodeId), reportScreen: str2(r && r.screen) };
}
function stemHolders(verifyDir, stems, open) {
  const onDisk = new Set(verifySets(verifyDir).map((n) => parseSetName(n)?.stem));
  return stems.map((stem) => {
    const set = onDisk.has(stem) ? void 0 : open.find((n) => parseSetName(n)?.stem === stem);
    const st = set !== void 0 ? readStatusFile(liveStatusFile(path8.join(verifyDir, set))) : null;
    if (set === void 0 || st === null || st === "v1") return stem;
    return `an open run ${st.runId} under ${set} (no file of it yet; end it: ${runCommands(path8.join(verifyDir, set), st).endIt})`;
  }).join(", ");
}

// design-to-code/node-artefacts.ts
function planNode(plan, file) {
  return plan.nodeId || (file !== void 0 ? nodeIdFromStem(path9.basename(file).replace(/\.json$/i, "")) : null);
}
function setIdsOf(name, f) {
  return [...new Set([nodeIdFromSetName(name), f.expectedId, f.reportId].filter((x) => x !== null))].sort();
}
function setNodeOf(name, f) {
  const ids = setIdsOf(name, f);
  return ids.length === 1 ? ids[0] ?? null : null;
}
function readPlan(file) {
  const r = readJson(file, anyJson);
  if (!("doc" in r)) return { file, error: r.error };
  const p = parsePlan(r.doc);
  return "plan" in p ? { file, plan: p.plan } : { file, error: p.error };
}
var isPlanFile = (p) => "plan" in p;
var article = (kind) => kind === "audit report" ? "an" : "a";
var several = (kind, nodeId, holders, shown = holders.join(", ")) => ({ ok: false, why: `node ${nodeId} has ${holders.length} ${kind}s (${shown}) \u2014 one node, one ${kind}: keep one`, holders, reason: "several" });
var already = (kind, nodeId, holders, shown = holders.join(", ")) => ({ ok: false, why: `node ${nodeId} already has ${article(kind)} ${kind} (${shown}) \u2014 one node, one ${kind}`, holders, reason: "held" });
var slash = (p) => p.split(path9.sep).join("/");
function nodeArtefacts(root, dirs = {}) {
  const planDir = dirs.planDir ?? PLAN_DIR;
  const verifyDir = dirs.verifyDir ?? VERIFY_DIR;
  const auditDir = dirs.auditDir ?? AUDIT_DIR;
  const abs = (p) => path9.resolve(root, p);
  const spell = (dir, name) => path9.isAbsolute(dir) ? path9.join(dir, name) : slash(path9.join(dir, name));
  const verifyAbs = abs(verifyDir);
  const open = () => dirs.openSets ?? openRunSets(verifyAbs);
  function plans() {
    const out = [], bad = [];
    for (const f of listPlans(abs(planDir))) {
      const file = spell(planDir, f);
      const r = readPlan(abs(file));
      if (isPlanFile(r)) out.push({ file, plan: r.plan, nodeId: planNode(r.plan, f) });
      else bad.push({ file, error: r.error });
    }
    return { plans: out, bad };
  }
  const plansOf = (nodeId) => plans().plans.filter((p) => p.nodeId === nodeId);
  const setIds = (name) => setIdsOf(name, setFacts(verifyAbs, name));
  const setNode = (name) => setNodeOf(name, setFacts(verifyAbs, name));
  function setHolders(nodeId, runs) {
    const stems = /* @__PURE__ */ new Set(), conflicted = [], legacy2 = [];
    for (const name of [.../* @__PURE__ */ new Set([...verifySets(verifyAbs), ...runs])].sort()) {
      const ids = setIds(name);
      if (!ids.includes(nodeId)) continue;
      const p = parseSetName(name);
      if (p === null) {
        legacy2.push(name);
        continue;
      }
      stems.add(p.stem);
      if (ids.length > 1) conflicted.push({ name, ids });
    }
    return { stems: [...stems].sort(), conflicted, legacy: legacy2 };
  }
  function auditReports() {
    let files;
    try {
      files = fs9.readdirSync(abs(auditDir)).filter((f) => f.endsWith(".json") && !f.slice(0, -5).includes(".")).sort();
    } catch {
      return [];
    }
    return files.map((f) => {
      const doc = readJsonOrNull(path9.join(abs(auditDir), f), isJsonObject);
      const ids = doc && Array.isArray(doc.nodeIds) ? doc.nodeIds.filter((x) => typeof x === "string") : [];
      return { f, stem: f.slice(0, -5), nodeIds: ids.length ? ids : null };
    });
  }
  const auditNodeIs = (r, nodeId) => r.nodeIds ? r.nodeIds.includes(nodeId) : nodeIdFromStem(r.stem) === nodeId;
  const auditNamesNode = (r) => r.nodeIds !== null || nodeIdFromStem(r.stem) !== null;
  const auditsOf = (nodeId) => auditReports().filter((r) => auditNodeIs(r, nodeId)).map((r) => spell(auditDir, r.f));
  function auditFor(nodeId, hints = {}) {
    if (!fs9.existsSync(abs(auditDir))) return null;
    if (hints.screenFile) {
      const own = path9.basename(hints.screenFile, ".json") + ".json";
      if (fs9.existsSync(path9.join(abs(auditDir), own))) return spell(auditDir, own);
    }
    if (nodeId) {
      const held = auditsOf(nodeId)[0];
      if (held !== void 0) return held;
    }
    const want = alnumKey(hints.screenName);
    if (!want) return null;
    const pool = auditReports().filter((r) => !nodeId || !auditNamesNode(r));
    const nameOf = (s) => {
      const i = s.lastIndexOf("__");
      return i > 0 ? s.slice(0, i) : null;
    };
    const hit = pool.find((r) => alnumKey(r.stem) === want) ?? pool.find((r) => {
      const n = nameOf(r.stem);
      return n !== null && alnumKey(n) === want;
    });
    return hit ? spell(auditDir, hit.f) : null;
  }
  function claimSet(nodeId, o) {
    const runs = open();
    const { stems, conflicted, legacy: legacy2 } = setHolders(nodeId, runs);
    const shown = (names) => stemHolders(verifyAbs, names, runs);
    const mixed = conflicted[0];
    if (mixed !== void 0) {
      return {
        ok: false,
        why: `node ${nodeId}'s verify set ${mixed.name} also carries node ${mixed.ids.filter((x) => x !== nodeId).join(", ")} (its name, expectation and report disagree) \u2014 one node, one verify set: keep one node's files`,
        holders: conflicted.map((c) => c.name),
        reason: "held"
      };
    }
    if (o.target !== void 0) {
      const others = stems.filter((s) => s !== o.target);
      if (others.length) return already("verify set", nodeId, others, shown(others));
      return { ok: true, name: o.target, existing: stems.includes(o.target), legacy: legacy2 };
    }
    if (stems.length > 1) return several("verify set", nodeId, stems, shown(stems));
    const have = stems[0];
    return { ok: true, name: have ?? screenStem(o.layerName ?? "", nodeId), existing: have !== void 0, legacy: legacy2 };
  }
  function claimPlan(nodeId, o) {
    const held = plansOf(nodeId).map((p) => p.file);
    if (held.length > 1) return several("plan", nodeId, held);
    const target = o.target !== void 0 ? abs(o.target) : void 0;
    const have = held[0];
    if (have !== void 0) return target === void 0 || abs(have) === target ? { ok: true, name: have, existing: true, legacy: [] } : already("plan", nodeId, held);
    const s = claimSet(nodeId, { layerName: o.layerName });
    if (!s.ok) return s;
    const name = spell(planDir, s.name + ".json");
    if (target !== void 0 && path9.basename(target) !== path9.basename(name)) return { ok: false, why: `a new plan of node ${nodeId} is named by its node: ${name}, not ${path9.basename(target)}`, holders: [], reason: "misnamed" };
    return { ok: true, name, existing: false, legacy: [] };
  }
  function claimAudit(nodeId, target) {
    const t = abs(target);
    const own = path9.basename(t, ".json");
    const held = auditsOf(nodeId).filter((f) => abs(f) !== t && !own.startsWith(path9.basename(f, ".json") + "."));
    return held.length ? already("audit report", nodeId, held) : { ok: true, name: target, existing: false, legacy: [] };
  }
  function claim2(kind, nodeId, o = {}) {
    if (kind === "plan") return claimPlan(nodeId, o);
    if (kind === "verify set") return claimSet(nodeId, o);
    if (o.target === void 0) throw new Error("claim('audit report') takes the target it is about to write");
    return claimAudit(nodeId, o.target);
  }
  return {
    root,
    planDir,
    verifyDir,
    auditDir,
    plans,
    plansOf,
    idlessPlans: () => plans().plans.filter((p) => p.nodeId === null).map((p) => p.file),
    setIds,
    setNode,
    setsOf: (nodeId) => {
      const h = setHolders(nodeId, open());
      return { stems: h.stems, legacy: h.legacy };
    },
    auditsOf,
    auditFor,
    claim: claim2
  };
}
function plansFound(root, nodeId) {
  const art = nodeArtefacts(root);
  const hits = nodeId === void 0 ? [] : art.plansOf(nodeId);
  const c = nodeId !== void 0 && hits.length > 1 ? art.claim("plan", nodeId) : null;
  return { hits, idless: art.idlessPlans(), several: c && !c.ok ? c.why : null };
}

// design-to-code/audit-gate.ts
var crossCheckFileOf = (auditFile) => auditFile.replace(/\.json$/, ".cross.json");
function reportFindings(auditDoc) {
  const findings = auditDoc && typeof auditDoc === "object" && "findings" in auditDoc && Array.isArray(auditDoc.findings) ? auditDoc.findings : [];
  const str2 = (v) => typeof v === "string" && v ? v : void 0;
  return findings.filter(isJsonObject).map((f) => ({ ...ifDefined("code", str2(f.code)), ...ifDefined("nodeId", str2(f.nodeId)), ...ifDefined("severity", str2(f.severity)), ...ifDefined("id", str2(f.id)) }));
}
function blockerIds(auditDoc) {
  const findings = reportFindings(auditDoc);
  const ids = findingIds(findings.map((f) => ({ code: f.code || "blocker", nodeId: f.nodeId })));
  return findings.flatMap((f, i) => f.severity === "blocker" ? [f.id || ids[i] || f.code || "blocker"] : []);
}
function screenAudit(cwd, screen) {
  let rel;
  try {
    rel = nodeArtefacts(cwd).auditFor(screen.nodeId, { screenFile: screen.screenFile, screenName: screen.screenName });
  } catch {
    return { status: "none" };
  }
  if (!rel) return { status: "none" };
  const r = readJson(path10.join(cwd, rel), isAuditReport);
  if (!("doc" in r)) return { status: "unreadable", auditFile: rel, error: r.error };
  const cross = crossCheckFileOf(rel);
  return {
    status: "read",
    auditFile: rel,
    blockers: blockerIds(r.doc),
    legacyBlockers: legacyBlockerIds(reportFindings(r.doc)),
    crossCheckFile: cross !== rel && fs10.existsSync(path10.join(cwd, cross)) ? cross : null
  };
}
var POSITIONAL = /^[^@#~]+#\d+$/;
function judgeGate(audit, gate) {
  if (audit.status === "none") return { status: "clear" };
  if (audit.status === "unreadable") return { status: "unchecked", auditFile: audit.auditFile, error: audit.error };
  const { auditFile, blockers, legacyBlockers } = audit;
  if (!blockers.length) return { status: "clear" };
  if (!gate) return { status: "ungated", auditFile, blockers };
  const overridden = new Set(Array.isArray(gate.overridden) ? gate.overridden : []);
  const legacySet = new Set(legacyBlockers);
  const via = [];
  blockers.forEach((id, i) => {
    const old = legacyBlockers[i];
    if (old !== void 0 && !overridden.has(id) && overridden.has(old)) via.push({ old, id });
  });
  const stale = [...overridden].filter((e) => typeof e === "string" && POSITIONAL.test(e) && !legacySet.has(e));
  const legacy2 = { via, stale };
  const uncovered = blockers.filter((id, i) => !overridden.has(id) && !overridden.has(legacyBlockers[i] ?? id));
  if (uncovered.length) return { status: "uncovered", auditFile, uncovered, legacy: legacy2 };
  if (!gate.reason) return { status: "unreasoned", auditFile, overridden: overridden.size, legacy: legacy2 };
  return { status: "covered", auditFile, legacy: legacy2 };
}

// design-to-code/verification-evidence.ts
import fs11 from "node:fs";
import path11 from "node:path";
var TOOL_KEYS = ["mode", "reason", "renderer", "artifacts", "deltas", "a11y"];
function verificationFacts(v) {
  const top = v && typeof v === "object" ? v : {};
  const rec = top.recorded;
  if (!isJsonObject(rec) || !isRecordV2Shaped(rec)) {
    return { at: "verification", a11yAt: "verification", record: null, mode: top.mode, reason: top.reason, renderer: top.renderer, artifacts: top.artifacts, deltas: top.deltas, a11y: top.a11y };
  }
  const r = rec;
  const has = (k) => r[k] !== void 0;
  const str2 = (x) => typeof x === "string" ? x : void 0;
  const num = (x) => typeof x === "number" ? x : void 0;
  const a = r.a11y;
  const a11y = isJsonObject(a) ? { ...ifDefined("tool", str2(a.tool)), ...ifDefined("violations", num(a.violations)), ...ifDefined("warnings", num(a.warnings)), ...ifDefined("report", str2(a.report)) } : void 0;
  return {
    at: "verification.recorded",
    a11yAt: has("a11y") ? "verification.recorded" : "verification",
    record: isVerificationRecord(r) ? r : null,
    mode: has("mode") ? str2(r.mode) : top.mode,
    reason: has("reason") ? str2(r.reason) : top.reason,
    renderer: has("renderer") ? str2(r.renderer) : top.renderer,
    artifacts: has("artifacts") ? r.artifacts : top.artifacts,
    deltas: has("deltas") ? r.deltas : top.deltas,
    a11y: has("a11y") ? a11y : top.a11y
  };
}
var slash2 = (x) => x.split(path11.sep).join("/").split("\\").join("/");
var asJson = (x) => siblingFile(x, "reportMd", "report");
function recordedRel(report, cwd) {
  if (typeof report !== "string" || !report.trim()) return null;
  return asJson(slash2(path11.relative(cwd, path11.resolve(cwd, report.trim()))));
}
var recordedName = (plan) => {
  const v = plan.verification;
  const rec = isJsonObject(v) ? v.recorded : void 0;
  return isJsonObject(rec) ? rec.report : void 0;
};
function recordedReport(plan, cwd) {
  const v = plan.verification;
  const rec = isJsonObject(v) ? v.recorded : void 0;
  const rel = recordedRel(recordedName(plan), cwd);
  if (!isJsonObject(rec) || rel === null) return { kind: "none" };
  return reportNamed(rel, rec.reportSha256, cwd);
}
function reportNamed(report, sha, cwd) {
  if (!fs11.existsSync(path11.resolve(cwd, report))) return { kind: "missing", report };
  const bytes = readRegularFile(path11.resolve(cwd, report));
  if (!bytes) return { kind: "unreadable", report };
  if (typeof sha !== "string" || sha256Hex(bytes) !== sha) return { kind: "rewritten", report };
  let parsed = null;
  try {
    const x = JSON.parse(bytes.toString("utf8"));
    parsed = x;
  } catch {
  }
  return isVerifyReport(parsed) ? { kind: "names", report, doc: parsed } : { kind: "not-a-report", report };
}
function reportRecordNames(report, reportSha256, cwd) {
  const rel = recordedRel(report, cwd);
  if (rel === null) return null;
  const r = reportNamed(rel, reportSha256, cwd);
  return r.kind === "names" ? r.doc : null;
}
var measuredMs = (r) => {
  const t = r.measuredAt === null ? NaN : Date.parse(r.measuredAt);
  return Number.isNaN(t) ? -Infinity : t;
};
function ownAmong(reports, recorded) {
  const named = recorded === null ? void 0 : reports.find((r) => r.rel === recorded);
  if (named) return named;
  const own = reports.filter((r) => r.matchedBy === "name");
  const later = (r, best) => measuredMs(r) > measuredMs(best) || measuredMs(r) === measuredMs(best) && r.mtimeMs > best.mtimeMs;
  return (own.length ? own : reports).reduce((best, r) => !best || later(r, best) ? r : best, null);
}
function verificationEvidence(plan, located, ctx) {
  const facts = verificationFacts(plan.verification);
  const recorded = recordedRel(recordedName(plan), ctx.cwd);
  const recordedRef = recorded === null ? null : located.find((r) => r.rel === recorded) ?? null;
  const own = ownAmong(located, recorded);
  return {
    facts,
    recorded,
    recordedRef,
    located,
    own,
    shapeWarnings: () => [
      ...checkVerification(facts, ctx.cwd),
      ...missingEvidence(plan, facts),
      ...recordWarnings(plan, located, ctx.cwd),
      ...recordedShadowWarnings(plan),
      ...contradictions(plan, facts, located, recorded)
    ],
    behaviourWarnings: () => behaviourWarnings(facts, located, own, recorded, ctx)
  };
}
function checkVerification(f, cwd) {
  const at = f.at;
  if (f.mode === void 0) {
    return ['no `verification.mode` in the plan \u2014 record how the build was checked: {mode:"rendered", renderer, artifacts:[\u2026], deltas:[\u2026]} after rendering and comparing (references/verify.md), or {mode:"static-only", reason} if the project genuinely has no way to render'];
  }
  if (f.mode === "rendered") {
    const shape = (x) => x === null ? "null" : Array.isArray(x) ? "an array" : typeof x === "object" ? "an object" : typeof x;
    const wrongShape = [];
    if (f.artifacts !== void 0 && !Array.isArray(f.artifacts))
      wrongShape.push(`${at}.artifacts must be an array of paths, got ${shape(f.artifacts)} \u2014 e.g. ["design/verify/<Layer>__<id>.png", "design/verify/<Layer>__<id>.report.json"]`);
    if (f.deltas !== void 0 && !Array.isArray(f.deltas))
      wrongShape.push(`${at}.deltas must be an array of the residual differences, got ${shape(f.deltas)} \u2014 the counts live in the report; list each difference ([] if none were found)`);
    if (wrongShape.length) return f.deltas === void 0 ? [...wrongShape, `${at}.deltas is missing \u2014 list the residual differences against the reference ([] if none were found)`] : wrongShape;
    const artifacts = Array.isArray(f.artifacts) ? f.artifacts : [];
    if (!artifacts.length) return [`${at}.mode is "rendered" but \`artifacts\` is empty \u2014 list the screenshot(s)/report the render produced`];
    const missing = artifacts.filter((a) => !fs11.existsSync(path11.join(cwd, String(a))));
    if (missing.length) return [`${at} artifact(s) not found on disk: ${missing.join(", ")} \u2014 render the screen, or record mode "static-only" with the reason`];
    if (!Array.isArray(f.deltas)) return [`${at}.deltas is missing \u2014 list the residual differences against the reference ([] if none were found)`];
    return [];
  }
  if (f.mode === "static-only") {
    if (f.reason) return [];
    return [at === "verification.recorded" ? 'verification.recorded.mode is "static-only" with no `reason` \u2014 the measured file gave none: put what was checked for and not found (dev server, Playwright, simulator\u2026) in the measured file\'s `reason`, then re-run --compare --record-plan' : 'verification.mode is "static-only" with no `reason` \u2014 say what was checked for and not found (dev server, Playwright, simulator\u2026)'];
  }
  return [`${at}.mode must be "rendered" or "static-only", got ${JSON.stringify(f.mode)}`];
}
function missingEvidence(plan, f) {
  const v = plan.verification;
  if (!v || f.mode !== "rendered") return [];
  const out = [];
  const c = v.coverage;
  if (!c || !Array.isArray(c.rendered) || !c.rendered.length)
    out.push('verification.coverage is missing \u2014 record {rendered:[\u2026], notChecked:[{what, why}]} so the report can say which states/themes/sizes were never rendered (references/verify.md, "Beyond the ideal frame")');
  if (!f.a11y) out.push(f.at === "verification.recorded" ? "verification.recorded has no a11y \u2014 the recorded report's behaviour/a11y checks did not run; re-run the probe with them and --compare --record-plan, or say in the report that accessibility was not checked" : "verification.a11y is missing \u2014 copy report.behaviour.summary into it ({tool, violations: summary.fail, warnings: summary.warn, report: the report.json it came from}) \u2014 `verify-screen --compare --record-plan` writes it; when no behaviour checks ran, no accessibility check is recorded \u2014 say so in the report rather than implying one ran");
  return out;
}
function recordWarnings(plan, located, cwd) {
  const r = recordedReport(plan, cwd);
  if (r.kind === "missing") {
    return [`plan.verification.recorded names ${r.report}, which is not on disk (renamed or deleted) \u2014 the record cannot be checked against its report: run verify-screen --migrate for a legacy-named verify set, else re-run verify-screen --compare --record-plan`];
  }
  const out = [];
  if (r.kind === "rewritten") out.push(`plan.verification records an older run of ${r.report} \u2014 re-run ${scriptCmd("verify-screen")} --compare --record-plan (the report is the verdict)`);
  if ((r.kind === "names" || r.kind === "rewritten") && !located.some((x) => x.rel === r.report))
    out.push(`plan.verification.recorded names ${r.report}, which is not a verify report found for this plan in design/verify/ (${located.length ? `found: ${located.map((x) => x.rel).join(", ")}` : "none found"}) \u2014 the status and the a11y check read the reports found; re-run ${scriptCmd("verify-screen")} --compare --record-plan for this plan's screen`);
  return out;
}
var HAND_VERDICT_KEYS = ["headline", "verdict", "verifyScreenVerdict"];
function recordedShadowWarnings(plan) {
  const v = plan.verification;
  const rec = v && typeof v === "object" ? v.recorded : void 0;
  if (!v || !isJsonObject(rec)) return [];
  const v2 = isRecordV2Shaped(rec);
  if (v2 && !isVerificationRecord(rec)) return [];
  const top = Object.keys(v);
  const keys = [...v2 ? TOOL_KEYS.filter((k) => top.includes(k) && rec[k] !== void 0) : [], ...HAND_VERDICT_KEYS.filter((k) => top.includes(k))];
  return keys.length ? [`verification.${keys.join(", verification.")} ${keys.length > 1 ? "are" : "is"} ignored \u2014 verification.recorded is the record (${scriptCmd("verify-screen")} --compare --record-plan writes it); remove ` + (keys.length > 1 ? "them" : "it") + " from the top level: a residual goes in deviations[] (with the why), anything else in notes"] : [];
}
var A11Y = /\b(a11y|axe|accessib)/i;
function contradictions(plan, f, located, recorded) {
  const v = plan.verification;
  if (!v || typeof v !== "object") return [];
  const out = [];
  const notChecked = v.coverage && Array.isArray(v.coverage.notChecked) ? v.coverage.notChecked : [];
  const what = (e) => String(e && typeof e === "object" ? e.what || "" : e || "");
  const rendered = v.coverage && Array.isArray(v.coverage.rendered) ? v.coverage.rendered.map((x) => String(x).trim().toLowerCase()) : [];
  if (f.a11y && typeof f.a11y === "object" && f.a11y.violations !== void 0) {
    const nc = notChecked.find((e) => A11Y.test(what(e)));
    if (nc) out.push(`verification contradicts itself: \`${f.a11yAt === "verification" ? "" : "recorded."}a11y\` records ${JSON.stringify(f.a11y.violations)} violation(s) from ${JSON.stringify(f.a11y.tool || "an a11y scan")}, while \`coverage.notChecked\` says "${what(nc)}" was not checked${typeof nc === "object" && nc.why ? ` (${nc.why})` : ""} \u2014 keep the one that is true`);
  }
  for (const e of notChecked) if (rendered.includes(what(e).trim().toLowerCase())) out.push(`verification contradicts itself: "${what(e)}" is listed both in coverage.rendered and in coverage.notChecked`);
  const rec = v.recorded;
  for (const r of located) {
    const recordedHere = r.rel === recorded;
    if (!recordedHere && Array.isArray(f.deltas) && !f.deltas.length && Array.isArray(r.deltas) && r.deltas.length)
      out.push(`${f.at}.deltas is [] but ${r.rel} lists ${r.deltas.length} delta(s) \u2014 ` + (f.at === "verification.recorded" ? `the record is of another report; if ${r.rel} is this build's, record it (${scriptCmd("verify-screen")} --compare --record-plan)` : "copy them (or the ones you judged real, with why) into the plan"));
    if (rec !== void 0) continue;
    for (const k of ["verifyScreenVerdict", "verdict"]) {
      const claimed = v[k];
      const s = claimed && typeof claimed === "object" ? claimed.verdict : claimed;
      if (typeof s === "string" && /pass/i.test(s) && !isPassingVerdict(r.verdict))
        out.push(`verification.${k} says ${JSON.stringify(s)} but ${r.rel} says verdict ${JSON.stringify(r.verdict)} \u2014 the report is the verdict; the plan cannot overrule it`);
      else if (typeof s === "string" && /^\s*pass\s*$/i.test(s) && r.verdict === "pass-with-deviations")
        out.push(`verification.${k} says "pass" but ${r.rel} says "pass-with-deviations" \u2014 say the accepted deviations, not a plain pass`);
    }
  }
  return out;
}
function a11yReportOf(named, located, own, recorded, ctx) {
  if (named === void 0 || !named.trim()) return { ref: own };
  const want = slash2(named.trim());
  const rels = /* @__PURE__ */ new Set([asJson(want.replace(/^\.\//, "")), recordedRel(named, ctx.cwd) ?? ""]);
  if (ctx.planFile !== void 0) rels.add(asJson(slash2(path11.relative(ctx.cwd, path11.resolve(path11.dirname(path11.resolve(ctx.cwd, ctx.planFile)), named.trim())))));
  const exact = located.find((r) => rels.has(r.rel));
  if (exact) return { ref: exact };
  const base = asJson(path11.posix.basename(want));
  const byBase = located.filter((r) => path11.posix.basename(r.rel) === base);
  if (byBase.length) return { ref: byBase.length === 1 ? byBase[0] ?? null : ownAmong(byBase, recorded) };
  return { ref: null, missing: want };
}
function behaviourWarnings(f, located, own, recorded, ctx) {
  const out = [];
  const a11y = f.a11y;
  const copied = a11y && typeof a11y === "object" ? a11y.violations : void 0;
  const target = a11yReportOf(a11y && typeof a11y === "object" && typeof a11y.report === "string" ? a11y.report : void 0, located, own, recorded, ctx);
  if (copied !== void 0 && target.missing !== void 0 && located.some((r2) => r2.behaviour && r2.behaviour.ran))
    out.push(`${f.a11yAt}.a11y.report names ${target.missing}, which is not a verify report found for this plan in design/verify/ \u2014 the a11y count was not checked against it`);
  const r = target.ref ?? own;
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const failWarning = (ref, fail, failed) => {
    const ids = [...new Set(failed)];
    return `${ref.rel}: behaviour/a11y \u2014 ${n(fail, "failure", "failures")} (${ids.slice(0, 6).join(", ")}${ids.length > 6 ? `, +${ids.length - 6} more` : ""}) \u2014 not the fidelity verdict, but a measurable accessibility failure is never waived: fix it or raise a designer question`;
  };
  const otherFails = located.filter((x) => x !== r).flatMap((x) => x.behaviour && x.behaviour.ran && x.behaviour.fail > 0 ? [failWarning(x, x.behaviour.fail, x.behaviour.failed)] : []);
  const b = r ? r.behaviour : null;
  if (!r || !b) return [...out, ...otherFails];
  if (!b.ran) {
    if (b.why !== "--behaviour off" && !r.shippedProbe) return out;
    out.push(b.why === "--behaviour off" ? `${r.rel}: behaviour/a11y checks were not run (--behaviour off) \u2014 a switch for the probe's own tests only; re-run the probe without it before claiming accessibility` : `${r.rel}: behaviour/a11y checks did not run (${b.why || "no reason recorded"}) \u2014 re-run the shipped probe, or say in the report that accessibility was not checked`);
    return [...out, ...otherFails];
  }
  if (b.fail > 0) out.push(failWarning(r, b.fail, b.failed));
  if (copied !== void 0 && target.missing === void 0 && copied !== b.fail)
    out.push(`${f.a11yAt}.a11y records ${JSON.stringify(copied)} ${copied === 1 ? "violation" : "violations"} but ${r.rel} behaviour has ${n(b.fail, "failure", "failures")} \u2014 ` + (f.a11yAt === "verification.recorded" ? "re-run --compare --record-plan against that report" : "copy report.behaviour.summary"));
  return [...out, ...otherFails];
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
  const err = (path21, message) => errors.push({ path: path21, message });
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

// design-to-code/code-scanner.ts
import fs12 from "node:fs";
import path12 from "node:path";

// bridge/src/css-styles.ts
var COMMENTS = /\/\* (?:Figma text and effect styles, not variables \(from the style files beside the catalog\)\.|End of the Figma styles: (\d{1,9}) lines\.) \*\//g;
function cssStylesParts(css) {
  const out = [];
  let open = null;
  for (const m of css.matchAll(COMMENTS)) {
    if (open) {
      open.end = m.index;
      if (m[1] !== void 0) open.lines = Number(m[1]);
      open = null;
    }
    if (m[1] === void 0) out.push(open = { start: m.index + m[0].length, end: css.length, lines: null });
  }
  return out;
}
var VAR = "var\\(--[^\\s()]+\\)";
var NUM2 = "-?\\d+(?:\\.\\d+)?";
var LEN = `(?:0|${NUM2}px|${VAR})`;
var SHADOW = `(?:inset )?${LEN} ${LEN} ${LEN} ${LEN} (?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|${VAR})`;
var whole = (re) => new RegExp(`^(?:${re})$`);
var LENGTH = whole(LEN);
var WEIGHT = whole(`${NUM2}|${VAR}`);
var LINE_HEIGHT = whole(`normal|${NUM2}|${LEN}`);
var SPACING = whole(`${NUM2}em|${LEN}`);
var ANY = /\S/;
var SHADOWS = whole(`${SHADOW}(?:, ${SHADOW})*`);
var BLUR = whole(`${LEN}|calc\\(${VAR} / 2\\)`);
var LINES = [
  [/^text-figma-.+--line-height$/, LINE_HEIGHT],
  [/^text-figma-.+--letter-spacing$/, SPACING],
  [/^text-figma-.+--font-weight$/, WEIGHT],
  [/^text-.+-font-family$/, ANY],
  [/^text-.+-font-size$/, LENGTH],
  [/^text-.+-font-weight$/, WEIGHT],
  [/^text-.+-font-style$/, /^italic$/],
  [/^text-.+-line-height$/, LINE_HEIGHT],
  [/^text-.+-letter-spacing$/, SPACING],
  [/^text-.+-text-transform$/, /^(?:uppercase|lowercase|capitalize)$/],
  [/^text-.+-font-variant-caps$/, /^(?:all-)?small-caps$/],
  [/^text-.+-text-decoration-line$/, /^(?:underline|line-through)$/],
  [/^text-.+-text-indent$/, LENGTH],
  [/^text-.+-text-wrap$/, /^(?:balance|pretty)$/],
  [/^font-figma-./, ANY],
  [/^shadow-./, SHADOWS],
  [/^(?:backdrop-)?blur-./, BLUR]
];
var THEME_SIZE = /^text-figma-./;
var SHORTHAND = whole(`(?:${VAR} ){1,3}${VAR}|${VAR}/${VAR} ${VAR}|(?:${VAR} ){1,2}${VAR}/${VAR} ${VAR}`);
function isCssStyleLine(name, value) {
  const v = value.trim().replace(/\s+/g, " ");
  const row = LINES.find(([re]) => re.test(name));
  if (row && row[1].test(v)) return true;
  return THEME_SIZE.test(name) && LENGTH.test(v) || /^text-./.test(name) && SHORTHAND.test(v);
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
var TW_PREFIX = "figma-";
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
function tokenCore(x) {
  let s = String(x || "").toLowerCase().replace(/^--/, "").replace(/^var\(--|\)$/g, "");
  s = s.replace(CATEGORY, "");
  s = s.replace(new RegExp(`^${TW_PREFIX}`), "").replace(KEY_TAG, "");
  return nameKey(s);
}
var COLOUR_UTILITY = /^(bg|text|border|ring|fill|stroke|outline|divide|placeholder|decoration|accent|caret|from|via|to|shadow)-(.+)$/;
var TW_PALETTE = /^(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}$/;
var TW_KEYWORD = /* @__PURE__ */ new Set(["white", "black", "transparent", "current", "inherit"]);
function tokenParts(codeToken) {
  const out = [];
  for (const raw of codeToken.replace(VAR_WITH_FALLBACK, "var($1)").split(/[\s,]+/)) {
    let t = raw.trim().toLowerCase().replace(/!$/, "");
    if (!t || t === "/") continue;
    const v = VAR_CALL.exec(t);
    if (v && v[1]) {
      out.push({ text: v[1], prop: v[1], builtin: false });
      continue;
    }
    if (t.startsWith("--")) {
      const n = t.replace(/:$/, "");
      out.push({ text: n, prop: n, builtin: false });
      continue;
    }
    t = t.slice(t.lastIndexOf(":") + 1).replace(/^!/, "").replace(/\/[\w.[\]%]+$/, "");
    const v4 = V4_PROPERTY.exec(t);
    if (v4 && v4[1]) {
      out.push({ text: t, prop: v4[1], builtin: false });
      continue;
    }
    const name = COLOUR_UTILITY.exec(t)?.[2];
    if (!name) {
      out.push({ text: t, prop: null, builtin: false });
      continue;
    }
    out.push({ text: t, prop: `--color-${name}`, builtin: TW_KEYWORD.has(name) || TW_PALETTE.test(name) || /^[\d.]+$|^\[/.test(name) });
  }
  return out;
}
var STYLE_PROPERTY = /^(color|background|foreground|fill|stroke|tint|border|outline|shadow|.*color)$/;
var IDENT = /^[A-Za-z_$][\w$]*$/;
function memberRefs(codeToken) {
  const out = [];
  for (const raw of codeToken.split(/[\s,]+/)) {
    const part = raw.trim().replace(/!$/, "");
    const dot = part.lastIndexOf(".");
    const member = part.slice(dot + 1);
    if (dot <= 0 || !IDENT.test(member) || /(^|[^\w])\d+\.\w+$/.test(part)) continue;
    if (STYLE_PROPERTY.test(nameKey(member.toLowerCase().replace(KEY_TAG, "")))) continue;
    const path21 = part.slice(0, dot).replace(/\([^()]*\)/g, "()");
    const containers = [...path21.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]).filter((n) => n.length >= 3 && /[A-Z]/.test(n));
    if (containers.length) out.push({ member, containers });
  }
  return out;
}
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var BINDING = "(?:^|[^\\w$.])(?:const|val|var|let|final|static)\\s";
function headNames(rawHead, container) {
  const head = rawHead.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
  const names = container.startsWith("Local") && container.length > 5 ? [container, container.slice(5)] : [container];
  return names.some((n) => {
    const c = escapeRe(n);
    return new RegExp(`\\b(?:class|struct|object|interface|enum|extension)\\s+${c}(?![\\w$])`).test(head) || new RegExp(`${BINDING}[^=(]*=\\s*${c}\\s*$`).test(head) || new RegExp(`${BINDING}(?:[\\w$]+\\s+)*${c}(?![\\w$])[^=]*=\\s*(?:[A-Z][\\w$]*)?\\s*$`).test(head);
  });
}
function tokenCandidates(codeToken) {
  const out = [codeToken];
  for (const p of tokenParts(codeToken)) {
    out.push(p.text);
    if (p.prop) out.push(p.prop);
  }
  return [...new Set(out)];
}
var spellingsCache = /* @__PURE__ */ new Map();
function tokenSpellings(codeToken) {
  let v = spellingsCache.get(codeToken);
  if (v === void 0) {
    const all = tokenCandidates(codeToken);
    spellingsCache.set(codeToken, v = { exact: new Set(all.map(nameKey)), core: new Set(all.map(tokenCore)) });
  }
  return v;
}
function namesToken(declared, codeToken, opts) {
  if (opts.stylesheet && !declared.startsWith("--")) return false;
  const exact = nameKey(declared), core = tokenCore(declared);
  if (!exact) return false;
  const token = tokenSpellings(codeToken);
  if (token.exact.has(exact) || core && token.core.has(core)) return true;
  const refs = opts.enclosing ? memberRefs(codeToken).filter((m) => exact === nameKey(m.member) || !!core && core === tokenCore(m.member)) : [];
  if (!refs.length || !opts.enclosing) return false;
  const heads = opts.enclosing();
  return refs.some((m) => m.containers.some((c) => {
    for (let i = heads.length - 1; i >= 0; i--) {
      const h = heads[i] ?? "";
      if (headNames(h, c)) return true;
      if (!VALUE_HEAD.test(h)) return false;
    }
    return false;
  }));
}
var VALUE_HEAD = /^\s*(?:(?:[\w$]+|"[^"]*"|'[^']*')\s*[:=]\s*)?[([{,\s]*$/;
var requiredCustomProps = (codeToken) => [...new Set(tokenParts(codeToken).filter((p) => p.prop && !p.builtin).map((p) => String(p.prop)))];

// design-to-code/code-scanner.ts
var SOURCE_EXT = /* @__PURE__ */ new Set([
  "js",
  "jsx",
  "ts",
  "tsx",
  "mjs",
  "cjs",
  "vue",
  "svelte",
  "astro",
  "css",
  "scss",
  "sass",
  "less",
  "styl",
  "html",
  "htm",
  "swift",
  "kt",
  "kts",
  "java",
  "dart",
  "xml",
  "m",
  "mm",
  "h",
  "cs",
  "xaml"
]);
var extOf = (rel) => String(rel).toLowerCase().split(".").pop() ?? "";
var isSourceFile = (rel) => SOURCE_EXT.has(extOf(rel));
var STYLESHEET_EXT = /* @__PURE__ */ new Set(["css", "scss", "sass", "less", "styl"]);
var isStylesheet = (rel) => STYLESHEET_EXT.has(extOf(rel));
var isPreprocessed = (rel) => isStylesheet(rel) && extOf(rel) !== "css";
var PROSE = /\b[A-Za-z]{2,}[,.;:]?\s+[A-Za-z]{2,}[,.;:]?\s+[A-Za-z]{2,}\b/;
var isProse = (s) => PROSE.test(s) && !/-\[|\[#/.test(s);
function scanText(rel, text) {
  const ext = extOf(rel);
  const lineComments = !["css", "html", "htm", "xml", "xaml"].includes(ext);
  const htmlComments = ["html", "htm", "xml", "xaml", "vue", "svelte", "astro"].includes(ext);
  const strings = !["html", "htm", "xml", "xaml"].includes(ext);
  const url = isPreprocessed(rel) ? /(?<![\w-])url\(\s*(?:#\{[^{}\n]*\}|#(?!\{)|[^\s"'()#])*\s*\)/iy : null;
  let out = "", i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (url && (c === "u" || c === "U")) {
      url.lastIndex = i;
      const m = url.exec(text)?.[0];
      if (m !== void 0) {
        out += m.replace(/(?<!:)\/\/.*(?=\)$)/, (s) => " ".repeat(s.length));
        i += m.length;
        continue;
      }
    }
    if (c === "/" && d === "*") {
      const j = text.indexOf("*/", i + 2);
      const end = j === -1 ? n : j + 2;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
      continue;
    }
    if (lineComments && c === "/" && d === "/" && text[i - 1] !== ":") {
      const j = text.indexOf("\n", i);
      const end = j === -1 ? n : j;
      out += " ".repeat(end - i);
      i = end;
      continue;
    }
    if (htmlComments && text.startsWith("<!--", i)) {
      const j = text.indexOf("-->", i + 4);
      const end = j === -1 ? n : j + 3;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
      continue;
    }
    if (strings && (c === '"' || c === "'" || c === "`")) {
      let j = i + 1;
      while (j < n && text[j] !== c && !(c !== "`" && text[j] === "\n")) j += text[j] === "\\" ? 2 : 1;
      const end = Math.min(n, j + 1);
      const body = text.slice(i + 1, j);
      out += isProse(body) ? c + body.replace(/[^\n]/g, " ") + (text[j] === c ? c : "") : text.slice(i, end);
      i = end;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}
var withoutStrings = (text) => text.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (s) => s.charAt(0) + " ".repeat(s.length - 2) + s.charAt(0));
var codeOf = (files) => files.filter((f) => isSourceFile(f.rel)).map((f) => {
  const text = scanText(f.rel, f.text), styleShadows = styleShadowsOf(f, text);
  return { rel: f.rel, text, ...styleShadows.length ? { styleShadows } : {} };
});
function inArbitraryValue(text, index) {
  let closed = 0;
  for (let i = index - 1; i >= Math.max(0, index - 2e3); i--) {
    const c = text.charAt(i);
    if (/\s/.test(c)) return false;
    if (c === "]") closed++;
    else if (c === "[" && closed > 0) closed--;
    else if (c === "[") return text.charAt(i - 1) === "-" || /["'`]/.test(text.charAt(i - 1)) && !text.slice(i, index).includes("=") || !/[\w$)\]]/.test(text.charAt(i - 1)) && /^\[(?:[\w-]|[^\x00-\x7f])+:/.test(text.slice(i, index));
  }
  return false;
}
function featureQueries(text) {
  const out = [];
  const closed = (open) => {
    for (let end = open, depth = 0, seen = 0; end < text.length && seen < 500; end++) {
      const c = text.charAt(end);
      if (/\s/.test(c)) continue;
      seen++;
      depth += c === "(" ? 1 : c === ")" ? -1 : 0;
      if (depth === 0) return end < open + 500 || !/[^#$]\{/.test(text.slice(open, end)) ? end + 1 : open + 500;
    }
    return Math.min(text.length, open + 500);
  };
  const first = /\s*(?:not\b\s*)?[\w-]*\(/y, next = /\s*(?:and|or)\b\s*(?:not\b\s*)?[\w-]*\(/y;
  for (const m of text.matchAll(/@supports\b|\bsupports-\[[^\s\]]*|\bCSS\.supports(?=\()/g)) {
    let end = m.index + m[0].length;
    if (m[0].startsWith("CSS")) end = closed(end);
    else if (m[0].startsWith("@")) for (let term = first; term.lastIndex = end, term.test(text); term = next) end = closed(term.lastIndex - 1);
    out.push([m.index, end]);
  }
  return out;
}
function colorHits(text) {
  const hits = [];
  const add = (key, literal, index) => {
    if (key) hits.push({ key, literal, index });
  };
  for (const m of text.matchAll(/(?<!&|url\(["']?)#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?:\b|(?=_))/gi))
    if (text.charAt(m.index + m[0].length) !== "_" || inArbitraryValue(text, m.index)) add(colorKey(m[1]), m[0], m.index);
  for (const m of text.matchAll(/(?<!(?:(?<!&)&|[*^%]|\b(?:and|xor))[^\S\n]*)\b0x([0-9a-fA-F]{8}|[0-9a-fA-F]{6})\b(?![^\S\n]*(?:&(?!&)|[*^%]|>>|<<|(?:and|xor|sh[lr]|ushr)\b))/g)) {
    const g = m[1];
    if (g === void 0) continue;
    const h = g.toLowerCase();
    add("#" + (h.length === 8 ? h.slice(2) + h.slice(0, 2) : h + "ff"), m[0], m.index);
  }
  for (const m of text.matchAll(/(?:(?<![a-z0-9-])|(?<=\\[nrt]))(?:rgba?|hsla?|oklab|oklch|color)\([^()]*\)/gi)) {
    const spaced = m[0].includes("_"), after = text.charAt(m.index - 1) === "_";
    if ((spaced || after) && !inArbitraryValue(text, m.index)) continue;
    const c = parseCssColor(spaced ? m[0].replaceAll("_", " ") : m[0]);
    if (c) add(colorKey(formatHex(c)), m[0].replace(/\s*\n\s*/g, " "), m.index);
  }
  const asked = featureQueries(text);
  return hits.filter((h) => !asked.some(([start, end]) => start <= h.index && h.index < end)).sort((a, b) => a.index - b.index);
}
var UTILITY_KIND = [
  [/^rounded(-[a-z]+)?$/, "radius"],
  [/^text$/, "fontSize"],
  [/^leading$/, "lineHeight"],
  [/^tracking$/, "letterSpacing"],
  [/^(gap|gap-x|gap-y|space-x|space-y)$/, "spacing"],
  [/^([pm][trblxy]?)$/, "spacing"],
  [/^(top|right|bottom|left|inset(-[xy])?|start|end)$/, "spacing"],
  [/^(w|h|min-w|min-h|max-w|max-h|size|basis)$/, "size"],
  [/^border(-[trblxyse]+)?$/, "borderWidth"]
];
var KIND_MATCHES = {
  radius: ["radius", "borderradius", "cornerradius"],
  fontSize: ["fontsize", "font-size", "type", "typography"],
  lineHeight: ["lineheight", "line-height"],
  letterSpacing: ["letterspacing", "letter-spacing", "tracking"],
  spacing: ["spacing", "space", "gap", "padding", "margin", "size", "dimension"],
  size: ["size", "spacing", "space", "dimension", "width", "height"],
  borderWidth: ["borderwidth", "border-width", "border", "stroke"]
};
function utilityKind(utility) {
  const u = String(utility || "").replace(/^-/, "");
  for (const [re, kind] of UTILITY_KIND) if (re.test(u)) return kind;
  return null;
}
function kindsCompatible(utility, rowKind) {
  const uk = utilityKind(utility);
  if (!uk) return true;
  const rk = String(rowKind || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!rk) return true;
  return (KIND_MATCHES[uk] || []).some((k) => k.replace(/[^a-z]/g, "") === rk);
}
function arbitraryPx(source) {
  const found = /* @__PURE__ */ new Map();
  for (const m of source.matchAll(/(?:^|[\s"'`{(])([a-z-]+)-\[(-?\d+(?:\.\d+)?)(px|rem)\]/g)) {
    const px = Number(m[2]) * (m[3] === "rem" ? 16 : 1);
    const entry = { literal: `[${m[2]}${m[3]}]`, utility: m[1] ?? null };
    const list = found.get(px) || [];
    if (!list.some((e) => e.utility === entry.utility)) list.push(entry);
    found.set(px, list);
  }
  for (const m of source.matchAll(/\[(-?\d+(?:\.\d+)?)(px|rem)\]/g)) {
    const px = Number(m[1]) * (m[2] === "rem" ? 16 : 1);
    if (!found.has(px)) found.set(px, [{ literal: m[0], utility: null }]);
  }
  return found;
}
var DECLARATION = new RegExp(String.raw`(^|[\s;{,(])(${CUSTOM_PROPERTY}|[\w$][\w$-]*)\s*[:=]\s*[^;,}\n]*$`);
var QUOTED_KEY = /^\s*(["'])([\w$-]+)\1\s*:\s*["'`]?[^;,}\n"'`[\]]*$/;
var SASS_VARIABLE = new RegExp(String.raw`^[$@](${NAME_CHAR}+)\s*:[^;,}\n]*$`);
var INLINE_PROPERTY = new RegExp(String.raw`(?:^|[\s;{,("'\x60[])(${CUSTOM_PROPERTY})(?:["'\x60]\s*:\s*["'\x60]?|\s*:\s*)(?:[^;,}\n"'\x60\]]*|light-dark\((?:[^();}\n"'\x60]|\([^()\n]*\))*)$`);
var CLOSER = { "(": ")", "[": "]", "{": "}" };
var blockCache = /* @__PURE__ */ new Map();
function blocksOf(text) {
  const have = blockCache.get(text);
  if (have) return have;
  const out = [], stack = [];
  const stmtStart = [];
  const headOf = (open) => {
    const stmt = stmtStart[stack.length] ?? 0, parent = (stack.at(-1)?.open ?? -1) + 1;
    const cut = Math.max(stmt, parent), lineStart = text.lastIndexOf("\n", open) + 1;
    if (text.slice(lineStart, open).trim() || lineStart === 0) return text.slice(Math.max(lineStart, cut), open);
    let end = lineStart - 1;
    while (end > 0 && !text.slice(text.lastIndexOf("\n", end - 1) + 1, end).trim()) end = text.lastIndexOf("\n", end - 1);
    const above = text.slice(Math.max(text.lastIndexOf("\n", end - 1) + 1, cut), Math.max(end, 0));
    return above.trim() ? above : stmt > parent ? ";" : "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if ((c === '"' || c === "'") && text.startsWith(c + c + c, i)) {
      const end = text.indexOf(c + c + c, i + 3);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text.charAt(j) !== c && (c === "`" || text.charAt(j) !== "\n")) j += text.charAt(j) === "\\" ? 2 : 1;
      if (j < text.length && text.charAt(j) === c) i = j;
      continue;
    }
    const want = CLOSER[c];
    if (want !== void 0) {
      stmtStart.length = stack.length + 1;
      stack.push({ open: i, want, head: headOf(i) });
      continue;
    }
    if (c === ";") stmtStart[stack.length] = i + 1;
    if (c !== ")" && c !== "]" && c !== "}") continue;
    let k = stack.length - 1;
    while (k >= 0 && stack[k]?.want !== c) k--;
    if (k < 0) continue;
    for (const s of stack.splice(k).reverse()) out.push({ open: s.open, close: i, head: s.head });
    if (c === "}") stmtStart[stack.length] = i + 1;
  }
  for (const s of stack) out.push({ open: s.open, close: text.length, head: s.head });
  if (blockCache.size > 64) blockCache.clear();
  blockCache.set(text, out);
  return out;
}
var enclosingHeads = (text, index) => blocksOf(text).filter((b) => b.open < index && index <= b.close).sort((a, b) => a.open - b.open).map((b) => b.head);
var inParens = (text, index) => blocksOf(text).some((b) => b.open < index && index <= b.close && text.charAt(b.open) === "(" && text.charAt(b.close) === ")" && !/@(?:use|forward)\b[^;{}()]*\bwith\s*$/.test(text.slice(Math.max(0, b.open - 500), b.open)));
function isDefinitionAt(file, index, codeToken) {
  let lineStart = file.text.lastIndexOf("\n", index - 1) + 1;
  const inTernary = (start) => /\?\s*$/.test(file.text.slice(Math.max(0, start - 200), start));
  if (lineStart > 0 && /^\s*["'`]?$/.test(file.text.slice(lineStart, index))) {
    const above = file.text.lastIndexOf("\n", lineStart - 2) + 1;
    if (/^[^?]*[:=]\s*$/.test(file.text.slice(above, lineStart)) && !inTernary(above)) lineStart = above;
  }
  const before = file.text.slice(lineStart, index), stylesheet = isStylesheet(file.rel);
  const names = (name, at) => name !== void 0 && namesToken(name, codeToken, { stylesheet, enclosing: () => enclosingHeads(file.text, lineStart + at) });
  const m = DECLARATION.exec(before);
  if (m && names(m[2], m.index + (m[1] ?? "").length)) return true;
  if (names(INLINE_PROPERTY.exec(before)?.[1], 0)) return true;
  const sass = stylesheet ? SASS_VARIABLE.exec(before)?.[1] : void 0;
  return sass !== void 0 ? names("--" + sass, 0) && !inParens(file.text, lineStart) : !stylesheet && !inTernary(lineStart) && names(QUOTED_KEY.exec(before)?.[2], before.search(/\S/));
}
var SOURCE_LINE = /^\uFEFF?\/\* designtwin-source: [^\n]*? · \d+ variables · sha256 [0-9a-f]{12} · [1-9]\d* styles · sha256 [0-9a-f]{12} \*\/\r?\n/;
var MODE = /\[data-[\w-]+=(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\]/.source;
var MODES_PRELUDE = new RegExp(`^${MODE}(?:,\\s*${MODE})*$`);
function styleShadowsOf(f, code) {
  if (extOf(f.rel) !== "css" || code.length !== f.text.length || !SOURCE_LINE.test(f.text)) return [];
  const [part, more] = cssStylesParts(f.text);
  if (part === void 0 || more !== void 0 || part.lines === null) return [];
  const all = blocksOf(code).filter((b) => code.charAt(b.open) === "{");
  const top = all.filter((b) => !all.some((o) => o.open < b.open && b.open < o.close));
  const bare = withoutStrings(code);
  const prelude = (b) => code.slice(Math.max(...["{", "}", ";"].map((c) => bare.lastIndexOf(c, b.open - 1))) + 1, b.open).trim();
  const root = top.find((b) => b.open < part.start && part.end < b.close);
  if (!root || !/^(?::root|@theme)$/.test(prelude(root))) return [];
  const linesIn = (start, end) => [...code.slice(start, end).matchAll(/(?<=^|;)\s*--([^\s:;{}]+)\s*:([^;{}]*)(?=;|$)/g)].map((m) => {
    const to = start + m.index + m[0].length, value = m[2] ?? "";
    return { name: m[1] ?? "", value: value.trim().replace(/\s+/g, " "), range: [to - value.length, to] };
  });
  const own = linesIn(part.start, part.end).filter((l) => isCssStyleLine(l.name, l.value));
  if (own.length > part.lines) return [];
  const shadows = new Map(own.filter((l) => l.name.startsWith("shadow-")).map((l) => [l.name, l]));
  if (!shadows.size) return [];
  const again = top.filter((b) => b !== root && MODES_PRELUDE.test(prelude(b))).flatMap((b) => linesIn(b.open + 1, b.close)).filter((l) => shadows.get(l.name)?.value === l.value);
  return [...shadows.values(), ...again].map((l) => l.range);
}
var isShadowDefinition = (file, index) => (file.styleShadows ?? []).some(([start, end]) => start <= index && index < end);
var isUse = (file, index, codeTokens) => !codeTokens.some((t) => isDefinitionAt(file, index, t));
function literalUses(code, literal, codeTokens, exempt = []) {
  let found = false;
  const usedIn = [];
  if (!literal) return { found, usedIn };
  for (const f of code) {
    let at = f.text.indexOf(literal);
    if (at === -1) continue;
    found = true;
    if (exempt.includes(f.rel)) continue;
    while (at !== -1 && !isUse(f, at, codeTokens)) at = f.text.indexOf(literal, at + literal.length);
    if (at !== -1) usedIn.push(f.rel);
  }
  return { found, usedIn };
}
function colorUses(code, codeTokensOf, exempt = []) {
  const uses = /* @__PURE__ */ new Map();
  const tokens = /* @__PURE__ */ new Map();
  for (const f of code) {
    if (exempt.includes(f.rel)) continue;
    for (const { key, literal, index } of colorHits(f.text)) {
      if (uses.get(key)?.get(literal)?.includes(f.rel) || isShadowDefinition(f, index) || !isUse(f, index, getOrInit(tokens, key, () => codeTokensOf(key)))) continue;
      getOrInit(getOrInit(uses, key, () => /* @__PURE__ */ new Map()), literal, () => []).push(f.rel);
    }
  }
  return uses;
}
var CUSTOM_PROP = new RegExp(String.raw`(${CUSTOM_PROPERTY})\s*:`, "g");
var PREPROCESSED_PROP = new RegExp(String.raw`(?<![\w$@&-]|[^\x00-\x7f]|[#@]\{[^{}]*\})(${CUSTOM_PROPERTY})\s*:`, "g");
function declaredCustomProps(files) {
  const out = /* @__PURE__ */ new Set();
  for (const f of files) {
    const text = isSourceFile(f.rel) ? scanText(f.rel, f.text) : f.text, preprocessed = isPreprocessed(f.rel);
    for (const m of (preprocessed ? withoutStrings(text) : text).matchAll(preprocessed ? PREPROCESSED_PROP : CUSTOM_PROP)) {
      const n = m[1];
      if (n !== void 0) out.add(n.toLowerCase());
    }
  }
  return out;
}
function importsOf(text) {
  const out = [];
  const re = /\bimport\s+(?:[^'"`;]*?\sfrom\s+)?["'`]([^"'`]+)["'`]|\bexport\s+[^'"`;]*?\sfrom\s+["'`]([^"'`]+)["'`]|\b(?:require|import)\s*\(\s*["'`]([^"'`]+)["'`]\s*\)|@import\s+(?:url\()?["']([^"']+)["']/g;
  for (const m of text.matchAll(re)) {
    const spec = m[1] || m[2] || m[3] || m[4];
    if (spec !== void 0) out.push(spec);
  }
  return out;
}
var SRC_EXT_RE = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro|css|scss|swift|kt|dart)$/i;
function moduleSegments(spec) {
  let s = String(spec || "").trim().replace(/\\/g, "/").replace(SRC_EXT_RE, "").replace(/\/index$/i, "");
  const segs2 = s.split("/").filter((x) => x && x !== "." && x !== "..");
  const [first] = segs2;
  if (first !== void 0 && /^[@~#]$/.test(first)) segs2.shift();
  return segs2;
}
var importCache = /* @__PURE__ */ new Map();
var cachedImports = (text) => getOrInit(importCache, text, () => importsOf(text));
function moduleImported(mapModule, files, cwd) {
  const want = moduleSegments(mapModule);
  if (!want.length) return true;
  const suffixMatch = (have) => {
    const k = Math.min(have.length, want.length);
    if (!k) return false;
    for (let i = 1; i <= k; i++) {
      const h = have[have.length - i], w = want[want.length - i];
      if (h === void 0 || w === void 0 || h.toLowerCase() !== w.toLowerCase()) return false;
    }
    return true;
  };
  const wantAbs = moduleSegments(path12.relative(cwd, path12.resolve(cwd, String(mapModule))));
  for (const f of files) {
    for (const spec of cachedImports(f.text)) {
      if (spec.startsWith(".")) {
        const resolved = moduleSegments(path12.relative(cwd, path12.resolve(cwd, path12.dirname(f.rel), spec)));
        if (resolved.join("/").toLowerCase() === wantAbs.join("/").toLowerCase() || suffixMatch(resolved)) return true;
      } else if (suffixMatch(moduleSegments(spec))) return true;
    }
    if (!/\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro)$/i.test(f.rel)) {
      const name = want[want.length - 1];
      if (name && new RegExp(`\\b${name.replace(/[^A-Za-z0-9_]/g, "")}\\b`).test(f.text)) return true;
    }
  }
  return false;
}
function readFiles(rels, cwd, bytes) {
  const out = [];
  for (const rel of rels) {
    const abs = path12.join(cwd, rel);
    try {
      if (!fs12.statSync(abs).isFile()) continue;
      const buf = fs12.readFileSync(abs);
      out.push({ rel, text: buf.toString("utf8") });
      bytes?.set(rel, buf);
    } catch {
    }
  }
  return out;
}
var SCRIPT_RE = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro)$/i;
function projectGraph(cwd, lists, extra = []) {
  const listCount = /* @__PURE__ */ new Map();
  for (const list of lists) for (const f of new Set(list)) listCount.set(f, (listCount.get(f) || 0) + 1);
  const bytes = /* @__PURE__ */ new Map();
  const files = readFiles([.../* @__PURE__ */ new Set([...listCount.keys(), ...extra])], cwd, bytes);
  const byRel = new Map(files.map((f) => [f.rel, f]));
  const rewritten = /* @__PURE__ */ new Set();
  const cached = (rel) => rewritten.has(path12.resolve(cwd, rel)) ? void 0 : bytes.get(rel);
  const rewrote = (file) => {
    rewritten.add(path12.resolve(cwd, file));
  };
  const scripts = files.filter((f) => SCRIPT_RE.test(f.rel));
  const lower = (segs2) => segs2.map((x) => x.toLowerCase()).join("/");
  const bySuffix = /* @__PURE__ */ new Map(), byFull = /* @__PURE__ */ new Map();
  for (const f of scripts) {
    const segs2 = moduleSegments(f.rel);
    getOrInit(byFull, lower(segs2), () => []).push(f.rel);
    for (let i = 0; i < segs2.length; i++) getOrInit(bySuffix, lower(segs2.slice(i)), () => []).push(f.rel);
  }
  const kids = /* @__PURE__ */ new Map(), parents = /* @__PURE__ */ new Map();
  for (const f of scripts) {
    const found = /* @__PURE__ */ new Set();
    for (const spec of cachedImports(f.text)) {
      const segs2 = spec.startsWith(".") ? moduleSegments(path12.relative(cwd, path12.resolve(cwd, path12.dirname(f.rel), spec))) : moduleSegments(spec);
      if (!segs2.length) continue;
      for (const r of bySuffix.get(lower(segs2)) || []) found.add(r);
      for (let i = 1; i < segs2.length; i++) for (const r of byFull.get(lower(segs2.slice(i))) || []) found.add(r);
    }
    found.delete(f.rel);
    kids.set(f.rel, [...found]);
    for (const r of found) getOrInit(parents, r, () => []).push(f.rel);
  }
  let scanned = null;
  const scan = () => {
    if (scanned) return scanned;
    const walked = projectScan(cwd);
    const dirs = /* @__PURE__ */ new Set([path12.resolve(cwd), ...files.map((f) => packageDirOf(cwd, f.rel))]);
    return scanned = { css: walked.css, tailwindConfig: walked.tailwindConfig || [...dirs].some(hasTwConfig) };
  };
  const reachable = (own) => {
    const mine = new Set(own);
    const ancestors = /* @__PURE__ */ new Set();
    const queue = own.filter((r) => kids.has(r));
    for (let i = 0; i < queue.length; i++) {
      for (const par of parents.get(queue[i] ?? "") || []) if (!mine.has(par) && !ancestors.has(par)) {
        ancestors.add(par);
        queue.push(par);
      }
    }
    const out = /* @__PURE__ */ new Set([...mine, ...ancestors]);
    for (const r of mine) for (const k of kids.get(r) || []) out.add(k);
    const steppable = (r) => mine.has(r) || (listCount.get(r) || 0) !== 1;
    for (const r of ancestors) for (const k of kids.get(r) || []) if (steppable(k)) out.add(k);
    return [...out].map((r) => byRel.get(r)).filter((f) => !!f);
  };
  return { files, listCount, byRel, scan, cached, rewrote, reachable };
}
var SKIP_DIRS = /* @__PURE__ */ new Set([
  "node_modules",
  "dist",
  "build",
  ".git",
  ".next",
  "out",
  "coverage",
  ".turbo",
  ".svelte-kit",
  ".nuxt",
  ".output",
  "Pods",
  ".venv",
  "venv",
  "vendor",
  "target",
  "tmp"
]);
var TW_CONFIG = /^tailwind\.config\.(js|cjs|mjs|ts|mts|cts)$/i;
var hasTwConfig = (dir) => {
  try {
    return fs12.readdirSync(dir).some((n) => TW_CONFIG.test(n));
  } catch {
    return false;
  }
};
function packageDirOf(cwd, rel) {
  const root = path12.resolve(cwd);
  for (let d = path12.dirname(path12.resolve(cwd, rel)); d.startsWith(root); d = path12.dirname(d)) {
    if (fs12.existsSync(path12.join(d, "package.json"))) return d;
    if (d === root) break;
  }
  return root;
}
function projectScan(cwd, limit = 2e3) {
  const css = [], preprocessed = [];
  let tailwindConfig = false;
  const walk2 = (dir) => {
    let entries;
    try {
      entries = fs12.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (css.length >= limit) return;
      const abs = path12.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !(e.name === DESIGN_DIR && (dir === cwd || isDesignTwinDir(abs)))) walk2(abs);
      } else if (e.isFile() && TW_CONFIG.test(e.name)) tailwindConfig = true;
      else if (e.isFile() && e.name.includes(".") && isStylesheet(e.name)) {
        const list = extOf(e.name) === "css" ? css : preprocessed;
        if (list.length >= limit) continue;
        try {
          list.push({ rel: path12.relative(cwd, abs).split(path12.sep).join("/"), text: fs12.readFileSync(abs, "utf8") });
        } catch {
        }
      }
    }
  };
  walk2(cwd);
  return { css: [...css, ...preprocessed], tailwindConfig };
}

// design-to-code/built-names.ts
var isPreprocessed2 = (rel) => ["scss", "sass", "less"].includes(extOf(rel));
var HOLE = /(#\{[^{}]*\}|@\{[^{}]*\})/;
var PROPERTY = /^\s*(--(?:[\w-]|[^\x00-\x7f]|[#@]\{[^{}]*\})+)\s*:/;
var varName = (v) => (v.startsWith("$") ? v.replace(/_/g, "-") : v.replace(/[{}]/g, "")).toLowerCase();
var VARIABLE = new RegExp(String.raw`(?<!\w)(?:\$${NAME_CHAR}+|@\{${NAME_CHAR}+\}|@${NAME_CHAR}+)`, "g");
var TIMES = new RegExp(String.raw`^#\{\s*\$${NAME_CHAR}+\s*\*\s*(\d+)\s*\}$`);
var variablesIn = (text) => (text.match(VARIABLE) ?? []).map(varName);
function braced(text) {
  const lines = text.split("\n").filter((l) => l.trim());
  const open = [];
  let out = "", depth = 0;
  lines.forEach((line, i) => {
    const indentOf2 = (l) => (l ?? "").search(/\S|$/);
    const indent = indentOf2(line), next = indentOf2(lines[i + 1]);
    out += depth ? line : line.replace(/^(\s*)=\s*(?=[\w-])/, "$1@mixin ").replace(/^(\s*)\+\s*(?=[\w-])/, "$1@include ");
    for (const c of withoutStrings(line)) depth = Math.max(0, depth + (c === "(" ? 1 : c === ")" ? -1 : 0));
    if (depth) {
      out += "\n";
      return;
    }
    if (next > indent) {
      out += " {\n";
      open.push(indent);
      return;
    }
    out += ";\n";
    while (open.length && (open.at(-1) ?? 0) >= next) {
      out += "}\n";
      open.pop();
    }
  });
  return out;
}
function splitTop(text, separator) {
  const out = [], bare = withoutStrings(text);
  let depth = 0, from = 0;
  for (let i = 0; i < bare.length; i++) {
    const c = bare.charAt(i);
    if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) depth--;
    else if (c === separator && depth === 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, text.slice(from)];
}
function argumentsAt(text, open) {
  const bare = withoutStrings(text);
  let depth = 0, end = open;
  for (; end < bare.length; end++) if ((depth += bare.charAt(end) === "(" ? 1 : bare.charAt(end) === ")" ? -1 : 0) === 0) break;
  const inside2 = text.slice(open + 1, end), byLess = splitTop(inside2, ";");
  return byLess.length > 1 ? byLess : splitTop(inside2, ",");
}
var ASSIGNED = new RegExp(String.raw`^\s*([$@]${NAME_CHAR}+)\s*:([^]*)$`);
var LESS_MAP = new RegExp(String.raw`^\s*@${NAME_CHAR}+\s*:\s*$`);
var FOR = new RegExp(String.raw`^\s*@for\s+(\$${NAME_CHAR}+)\s+from\s+(\d+)\s+(through|to)\s+(\d+)\s*$`);
var PARTS = new RegExp(String.raw`""|''|(?<![\w$@.#!\u0080-\uffff-])${NAME_CHAR}{1,200}(?![\w(.\u0080-\uffff-])|${VARIABLE.source}|[#@]\{|[(){}[\],]`, "g");
var DEEPEST = 8;
function unwrapped(text) {
  const t = text.trim(), inside2 = t.slice(1, -1);
  return t.startsWith("(") && t.endsWith(")") && argumentsAt(t, 0).join().length === inside2.length && [":", ","].every((c) => splitTop(inside2, c).length === 1) ? unwrapped(inside2) : t;
}
function readValue(whole2, level) {
  const text = level ? unwrapped(whole2) : whole2;
  const all = [], keys = [], variables = [];
  const stack = [];
  let depth = 0, keyed = false;
  for (const m of text.matchAll(PARTS)) {
    const t = m[0], end = m.index + t.length;
    if (t === ",") {
      const top = stack.at(-1);
      if (top?.skip) top.past = true;
      continue;
    }
    if (t === ")" || t === "}" || t === "]") {
      if (stack.pop()?.map) depth--;
      continue;
    }
    if (t === "(" || t === "[" || t.endsWith("{")) {
      const call = (t === "(" || t === "[") && /[\w}\]-]/.test(text.charAt(m.index - 1)), map = !call && t !== "[" && t.length === 1;
      const get = t === "(" && call && /\bmap[.-]get$/.test(text.slice(Math.max(0, m.index - 8), m.index));
      stack.push({ map, call, skip: get ? argumentsAt(text, m.index).filter((a) => a.trim()).length - 1 : t === "[" && call ? 1 : 0, past: t === "[" && call });
      if (map) depth++;
      continue;
    }
    if (level && stack.some((b) => b.past)) continue;
    const isKey = /^\}?["']?\s*:/.test(text.slice(end, end + 20));
    if (/^[$@]/.test(t)) {
      const down = stack.reduce((n, b) => n + b.skip, 0) + (/^(?:\[[^[\]]*\])*/.exec(text.slice(end, end + 500))?.[0].split("[").length ?? 1) - 1;
      if (level === 0) variables.push({ name: varName(t), level: 0 });
      else if (isKey) {
        if (depth === level && !/^@\w/.test(t)) variables.push({ name: varName(t), level: 0 });
      } else if (level > depth) variables.push({ name: varName(t), level: level - depth + down });
      continue;
    }
    const word = t.replace(/^(?:""|'')$/, "").toLowerCase();
    if (!level || !stack.some((b) => b.call)) all.push(word);
    keyed ||= isKey;
    if (isKey && depth === level) keys.push(word);
  }
  return { words: level === 0 || !keyed ? all : keys, variables: variables.filter((v) => v.level <= DEEPEST) };
}
function statementsOf(text, visit) {
  const bare = withoutStrings(text);
  const stack = [{ from: 0, parens: 0, heads: [], map: false }];
  for (let i = 0; i <= bare.length; i++) {
    const c = bare.charAt(i), top = stack.at(-1);
    if (!top) return;
    if ((c === "#" || c === "@") && bare.charAt(i + 1) === "{") {
      const end = bare.indexOf("}", i);
      i = end < 0 ? bare.length : end;
      continue;
    }
    if (c === "(") top.parens++;
    else if (c === ")") top.parens = Math.max(0, top.parens - 1);
    else if (c === "{") {
      const head = text.slice(top.from, i), map = LESS_MAP.test(head);
      if (!map) visit(head, top.heads, true);
      stack.push({ from: i + 1, parens: 0, heads: map ? top.heads : [...top.heads, head], map });
    } else if (c === ";" || c === "}" || c === "") {
      if (c === ";" && top.parens) continue;
      visit(text.slice(top.from, i), top.heads, false);
      top.from = i + 1;
      if (c !== "}" || stack.length < 2) continue;
      stack.pop();
      const outer = stack.at(-1);
      if (!outer || outer.parens) continue;
      if (top.map) visit(text.slice(outer.from, i), outer.heads, false);
      outer.from = i + 1;
    }
  }
}
function builtCustomProps(files) {
  const built = [], values = /* @__PURE__ */ new Map(), calls = /* @__PURE__ */ new Map();
  const sources = [...new Map(files.filter((f) => isPreprocessed2(f.rel) && isSourceFile(f.rel)).map((f) => [f.rel, f])).values()];
  if (!sources.some((f) => /(?<![\w-])--(?:[\w-]|[^\x00-\x7f])*[#@]\{/.test(f.text))) return { makes: () => false, like: () => void 0 };
  for (const f of sources) {
    const code = scanText(f.rel, f.text), less = extOf(f.rel) === "less";
    statementsOf(extOf(f.rel) === "sass" ? braced(code) : code, (statement, heads, body) => {
      const name = PROPERTY.exec(statement)?.[1];
      if (name?.includes("{")) built.push({ name, rel: f.rel, parts: name.split(HOLE), heads });
      const own = ASSIGNED.exec(statement);
      if (own?.[1] !== void 0) getOrInit(values, varName(own[1]), () => []).push({ text: own[2] ?? "", heads });
      const configured = /@(?:use|forward)\b[^(]*\bwith\s*\(/.exec(statement);
      if (configured) for (const a of argumentsAt(statement, configured[0].length - 1)) {
        const set = ASSIGNED.exec(a);
        if (set?.[1] !== void 0) getOrInit(values, varName(set[1]), () => []).push({ text: set[2] ?? "", heads });
      }
      const call = less ? body ? null : /^[^:({]*[.#]([\w-]+)\s*\(/.exec(statement) : /^\s*@include\s+(?:[\w-]+\.)?([\w-]+)\s*\(/.exec(statement);
      if (call?.[1] !== void 0) getOrInit(calls, call[1].toLowerCase(), () => []).push({ text: statement.slice(call[0].length - 1), heads });
    });
  }
  const boundBy = (head, variable, outer) => {
    const loop = /^\s*@each\s+([^]*?)\s+in\s([^]*)$/.exec(head);
    if (loop) {
      const at2 = variablesIn(loop[1] ?? "").indexOf(variable);
      if (at2 < 0) return null;
      const list = { text: loop[2] ?? "", heads: outer };
      return [(loop[1] ?? "").includes(",") ? { ...list, of: at2 === 0 ? "key" : "value" } : list];
    }
    const count = FOR.exec(head);
    if (count) {
      if (varName(count[1] ?? "") !== variable) return null;
      const a = Number(count[2]), b = Number(count[4]), step = a <= b ? 1 : -1, n = Math.min(1e3, Math.abs(b - a) + (count[3] === "through" ? 1 : 0));
      return [{ text: Array.from({ length: n }, (_, i) => a + i * step).join(" "), heads: [] }];
    }
    const each = /^\s*each\s*\(/.exec(head);
    if (each) {
      const [list = "", ...rest] = argumentsAt(head, each[0].length - 1), named = variablesIn(rest.join());
      const at2 = (named.length ? named : ["@value", "@key", "@index"]).indexOf(variable);
      return at2 < 0 ? null : at2 === 2 ? [] : [{ text: list, heads: outer, of: at2 === 1 ? "key" : "value" }];
    }
    const mixin = /^\s*(?:@mixin\s+|[.#])([\w-]+)\s*\(/.exec(head);
    if (!mixin) return null;
    const params = argumentsAt(head, mixin[0].length - 1), at = params.findIndex((p) => variablesIn(p)[0] === variable);
    if (at < 0) return null;
    const param = params[at] ?? "", out = [{ text: ASSIGNED.exec(param)?.[2] ?? "", heads: outer }];
    for (const call of calls.get((mixin[1] ?? "").toLowerCase()) ?? []) {
      const given = argumentsAt(call.text, 0), named = given.map((a) => ASSIGNED.exec(a)).find((m) => m?.[1] !== void 0 && varName(m[1]) === variable);
      const positional = (param.includes("...") ? given.slice(at) : given.slice(at, at + 1)).filter((a) => !ASSIGNED.test(a));
      for (const text of named ? [named[2] ?? ""] : positional) out.push({ text, heads: call.heads });
    }
    return out;
  };
  const wordsOf = (hole, around) => {
    const words = /* @__PURE__ */ new Set(), seen = /* @__PURE__ */ new Map();
    const queue = [{ text: hole.startsWith("@") ? hole : hole.slice(2, -1), heads: around, level: 0 }];
    for (let q = queue.pop(); q; q = queue.pop()) {
      const level = q.level || (/\bmap[.-]keys\(/.test(q.text) ? 1 : 0), read2 = readValue(q.text, level);
      for (const w of read2.words) words.add(w);
      for (const v of read2.variables) {
        const asked = getOrInit(seen, q.heads, () => /* @__PURE__ */ new Set()), id = `${v.name}:${v.level}`;
        if (asked.has(id)) continue;
        asked.add(id);
        let from = null;
        for (let i = q.heads.length - 1; i >= 0 && !from; i--) from = boundBy(q.heads[i] ?? "", v.name, q.heads.slice(0, i));
        if (!from) {
          for (const s of values.get(v.name) ?? []) queue.push({ ...s, level: v.level });
          continue;
        }
        for (const s of from) queue.push({ text: s.text, heads: s.heads, level: s.of === "key" ? 1 : s.of === "value" && v.level ? v.level + 1 : v.level });
      }
    }
    const times = TIMES.exec(hole)?.[1];
    return times === void 0 ? words : new Set([...words].filter((w) => /^\d+$/.test(w)).map((w) => String(Number(w) * Number(times))));
  };
  const matches = (b, prop, fits) => {
    let ends = /* @__PURE__ */ new Set([0]);
    b.parts.forEach((part, i) => {
      const next = /* @__PURE__ */ new Set();
      for (const at of ends) {
        if (i % 2 === 0) {
          if (prop.startsWith(part.toLowerCase(), at)) next.add(at + part.length);
        } else for (let end = at; end <= prop.length; end++) if (fits(part, prop.slice(at, end))) next.add(end);
      }
      ends = next;
    });
    return ends.has(prop.length);
  };
  const known = /* @__PURE__ */ new Map();
  return {
    makes: (prop) => built.some((b) => matches(b, prop, (hole, text) => getOrInit(getOrInit(known, b, () => /* @__PURE__ */ new Map()), hole, () => wordsOf(hole, b.heads)).has(text))),
    like: (prop) => built.find((b) => matches(b, prop, (_, text) => text !== ""))
  };
}

// bridge/src/json-file.ts
import fs14 from "node:fs";

// bridge/src/atomic-write.ts
import crypto3 from "node:crypto";
import fs13 from "node:fs";
import path13 from "node:path";
var tmpSuffix = () => `.tmp-${process.pid}-${crypto3.randomBytes(4).toString("hex")}`;
var RENAME_RETRY_MS = 2e3;
var RENAME_TRANSIENT = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var sleeper2 = new Int32Array(new SharedArrayBuffer(4));
function renameOver(from, to) {
  const t0 = Date.now();
  for (let delay = 5; ; delay = Math.min(delay * 2, 100)) {
    try {
      fs13.renameSync(from, to);
      return;
    } catch (e) {
      const code = errCode(e);
      if (process.platform !== "win32" || code === void 0 || !RENAME_TRANSIENT.has(code) || Date.now() - t0 >= RENAME_RETRY_MS) throw e;
      let dir = false;
      try {
        dir = fs13.statSync(to).isDirectory();
      } catch {
      }
      if (dir) throw e;
      Atomics.wait(sleeper2, 0, 0, delay);
    }
  }
}
function syncDir(dir) {
  if (process.platform === "win32") return;
  try {
    const fd = fs13.openSync(dir, "r");
    try {
      fs13.fsyncSync(fd);
    } finally {
      fs13.closeSync(fd);
    }
  } catch {
  }
}
function writeFileAtomic(file, data, opts = {}) {
  const dir = path13.dirname(path13.resolve(file));
  fs13.mkdirSync(dir, { recursive: true });
  const tmp = file + tmpSuffix();
  try {
    if (opts.sync) {
      const fd = fs13.openSync(tmp, "wx", opts.mode);
      try {
        fs13.writeFileSync(fd, data);
        fs13.fsyncSync(fd);
      } finally {
        fs13.closeSync(fd);
      }
    } else {
      fs13.writeFileSync(tmp, data, { flag: "wx", ...opts.mode === void 0 ? {} : { mode: opts.mode } });
    }
    if (opts.mode !== void 0) fs13.chmodSync(tmp, opts.mode);
    renameOver(tmp, file);
  } catch (e) {
    try {
      fs13.rmSync(tmp, { force: true });
    } catch {
    }
    throw e;
  }
  if (opts.sync) syncDir(dir);
}

// bridge/src/json-file.ts
var indentOf = (text) => /\n([ \t]+)\S/.exec(text)?.[1] ?? "  ";
function formatJsonLike(value, raw) {
  if (raw === null) return JSON.stringify(value, null, 2) + "\n";
  const bom = raw.charCodeAt(0) === 65279 ? "\uFEFF" : "";
  const text = raw.slice(bom.length);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return bom + JSON.stringify(value, null, indentOf(text)).split("\n").join(eol) + (/\n$/.test(text) ? eol : "");
}
var UPDATE_TRIES = 3;
var readIfThere = (file) => {
  try {
    return fs14.readFileSync(file, "utf8");
  } catch (e) {
    if (errCode(e) === "ENOENT") return null;
    throw e;
  }
};
function updateJsonLike(file, fn, opts = {}) {
  const { lockFile = lockFileOf(file), afterWrite, lockRefused, ...lockOpts } = opts;
  let lock;
  try {
    lock = acquireFileLock(lockFile, lockOpts);
  } catch (e) {
    throw lockRefused ? lockRefused(e) : e;
  }
  try {
    for (let tries = 1; ; tries++) {
      const raw = readIfThere(file);
      const out = formatJsonLike(fn(raw), raw);
      if (out === raw) return false;
      if (readIfThere(file) === raw) {
        lock.assertMine();
        writeFileAtomic(file, out);
        afterWrite?.();
        return true;
      }
      if (tries >= UPDATE_TRIES) throw new Error(`${file} kept changing while it was being updated (${UPDATE_TRIES} tries) \u2014 retry once its other writer is done`);
    }
  } finally {
    lock.release();
  }
}

// design-to-code/plan-record.ts
var updatePlan = (file, fn, opts = {}) => updateJsonLike(file, fn, { lockFile: planLockFile(file), lockRefused: (e) => planLockRefused(file, e), ...opts });
function parsePlanText(raw, file) {
  const parsed = JSON.parse(raw.charCodeAt(0) === 65279 ? raw.slice(1) : raw);
  const pp = parsePlan(parsed);
  if (!("plan" in pp)) throw new Error(`${file} ${pp.error}`);
  return pp.plan;
}
function recordFacts(report, reportAt) {
  const count = (x) => typeof x === "number" && Number.isFinite(x) ? x : 0;
  const text = (x) => typeof x === "string" && x ? x : void 0;
  const s = report.summary;
  const all = Array.isArray(report.deltas) ? report.deltas : [];
  const b = report.behaviour;
  const notMeasured = report.coverage && typeof report.coverage.nodesNotMeasured === "number" ? report.coverage.nodesNotMeasured : Array.isArray(report.notMeasured) ? report.notMeasured.length : 0;
  const counts = {
    high: count(s && s.high),
    medium: count(s && s.medium),
    low: count(s && s.low),
    accepted: s && typeof s.accepted === "number" ? count(s.accepted) : all.filter((d) => d.accepted).length,
    notMeasured: count(notMeasured),
    inferred: s && typeof s.inferred === "number" ? count(s.inferred) : Array.isArray(report.inferred) ? report.inferred.length : 0
  };
  const deltas = [];
  for (const d of all) {
    if (d.accepted || typeof d.nodeId !== "string" || typeof d.field !== "string") continue;
    const severity = d.severity === "high" ? "high" : d.severity === "medium" ? "medium" : null;
    if (severity) deltas.push({ nodeId: d.nodeId, field: d.field, severity, ...ifDefined("expected", d.expected), ...ifDefined("actual", d.actual) });
  }
  const staticOnly = report.mode === "static-only";
  const ran = !!b && b.ran === true;
  const tool = b && b.axe && "version" in b.axe && typeof b.axe.version === "string" ? `axe-core ${b.axe.version}` : "verify-probe behaviour checks";
  return {
    verdict: typeof report.verdict === "string" ? report.verdict : "",
    headline: typeof report.headline === "string" ? report.headline : "",
    ...ifDefined("behaviourHeadline", text(b && b.headline)),
    counts,
    mode: staticOnly ? "static-only" : "rendered",
    ...staticOnly ? ifDefined("reason", text(report.reason)) : ifDefined("renderer", text(report.renderer)),
    deltas,
    ...ran && b ? { a11y: { tool, violations: count(b.summary && b.summary.fail), warnings: count(b.summary && b.summary.warn), report: reportAt } } : {}
  };
}
var COUNT_KEYS = ["high", "medium", "low", "accepted", "notMeasured", "inferred"];
var RECORD_FACT_KEYS = ["verdict", "headline", "behaviourHeadline", "mode", "reason", "renderer", "deltas", "a11y"];
function recordedV1Edits(rec, cwd) {
  const report = reportRecordNames(rec.report, rec.reportSha256, cwd);
  if (!report || typeof rec.report !== "string") return [];
  const said = recordFacts(report, recordedRel(rec.report, cwd) ?? rec.report);
  const edited = [];
  for (const k of ["verdict", "headline", "behaviourHeadline"]) if (rec[k] === void 0 !== (said[k] === void 0) || canonical(rec[k]) !== canonical(said[k])) edited.push(k);
  const counts = rec.counts;
  if (!isJsonObject(counts)) edited.push("counts");
  else for (const k of COUNT_KEYS) if (counts[k] !== said.counts[k]) edited.push(`counts.${k}`);
  return edited.map((k) => ({
    fact: `verification.recorded.${k} is not what the report its reportSha256 names says (a hand edit, or an older record of a report another --compare rewrote)`,
    advice: "re-run verify-screen --compare --record-plan (it rewrites the block in the current format), or restore the block; residuals go in deviations[]"
  }));
}
function recordedEdits(plan, cwd) {
  return recordedEditFacts(plan, cwd).map((e) => `${e.fact} \u2014 ${e.advice}`);
}
function recordedEditFacts(plan, cwd) {
  const rec = plan.verification && typeof plan.verification === "object" ? plan.verification.recorded : void 0;
  if (!isJsonObject(rec)) return [];
  const added = recordV1HandKeys(rec);
  if (added.length) {
    const named = added.map((k) => `\`${k}\``).join(", ");
    const them = added.length > 1 ? "them" : "it";
    if (!Object.keys(rec).some((k) => RECORD_V1_KEYS.includes(k)))
      return [{
        fact: `verification.recorded holds only ${named}, which no record writes`,
        advice: `remove ${them}, or re-run verify-screen --compare --record-plan (it writes the block); residuals go in deviations[], anything else in notes`
      }];
    return [{
      fact: `verification.recorded is a record in the first format (no schema) with ${named} added by hand, which verify-screen --compare --record-plan never writes`,
      advice: `remove ${them}, or re-run verify-screen --compare --record-plan (it rewrites the block in the current format and drops ${them}); residuals go in deviations[], anything else in notes`
    }];
  }
  if (!isRecordV2Shaped(rec)) return recordedV1Edits(rec, cwd);
  const all = recordProblems(rec);
  const lacks = rec.schema === void 0 ? all.filter((k) => RECORD_KEYS.includes(k) && rec[k] === void 0) : [];
  const edited = all.filter((k) => !lacks.includes(k));
  if (!edited.length && isVerificationRecord(rec)) {
    const report = reportRecordNames(rec.report, rec.reportSha256, cwd);
    if (report) {
      const said = recordFacts(report, recordedRel(rec.report, cwd) ?? rec.report);
      const a = rec.a11y;
      const held = a && typeof a.report === "string" ? { ...rec, a11y: { ...a, report: recordedRel(a.report, cwd) ?? a.report } } : rec;
      for (const k of RECORD_FACT_KEYS) if (held[k] === void 0 !== (said[k] === void 0) || canonical(held[k]) !== canonical(said[k])) edited.push(k);
      for (const k of COUNT_KEYS) if (rec.counts[k] !== said.counts[k]) edited.push(`counts.${k}`);
    }
  }
  const advice = "re-run verify-screen --compare --record-plan (or restore the block); residuals go in deviations[]";
  const out = edited.map((k) => ({ fact: `verification.recorded.${k} is tool-owned and was edited`, advice }));
  if (lacks.length) {
    const held = recordV2OnlyKeys(rec).map((k) => `\`${k}\``).join(", ");
    out.push({ fact: `verification.recorded has no schema but holds ${held}, which only a @2 record writes; it lacks ${lacks.map((k) => `\`${k}\``).join(", ")}`, advice });
  }
  return out;
}

// design-to-code/plan-status.ts
import path18 from "node:path";

// design-to-code/report-freshness.ts
import fs15 from "node:fs";
import path15 from "node:path";

// design-to-code/measured-code.ts
import path14 from "node:path";

// design-to-code/verify-shared.ts
var TOLERANCE = {
  fontSize: 0.5,
  // a browser rounds; a different token does not
  fontWeight: 0,
  // 500 vs 600 is a different style, never a rendering artifact
  lineHeight: 2,
  // normal/unitless line-heights and font-metric rounding genuinely differ
  letterSpacing: 0.2,
  radius: 0.5,
  padding: 1,
  gap: 1,
  // 1, not 2: a 2px box error is exactly a border put on the wrong side of the box — the filter button
  // measured 111.83×38 against 110×36, which an inclusive 2px tolerance would let through.
  size: 1,
  // Frame-relative x/y. Loose enough for sub-pixel layout and a glyph's side-bearing, tight enough that
  // a column 18.94px out of place or a bar 130px below the frame cannot hide.
  position: 2,
  opacity: 0.02,
  // a stroke's own tolerance, inclusive — a lost 1px border (1 → 0) is a delta; the padding tolerance (1) would let it pass
  stroke: 0.5,
  // a fixed/fill-width TEXT's INK width (renderBox.w) against a Range's width (the layout advance box,
  // side bearings included). Empirical: hand-written textBox.w − renderBox.w was −0.63..+2.41 px (p5..p95, n=157)
  // in the field runs. Known miss: heavy italics/overhang can exceed it.
  textInk: 3
};
function normColor(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  const key = colorKey(s);
  if (key) return key.endsWith("00") ? "transparent" : key;
  const c = parseCssColor(s);
  if (c === null) return s;
  if (c.a === 0) return "transparent";
  return colorKey(formatHex(c)) ?? s;
}
var WEIGHTS = {
  thin: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  normal: 400,
  regular: 400,
  book: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  heavy: 900
};
function normWeight(v) {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const s = String(v).trim();
  const NUMBER = /^\d+(?:\.\d+)?$/;
  if (NUMBER.test(s)) return Number(s);
  const upright = s.replace(/\b(?:italic|oblique)\b/gi, "").trim();
  if (NUMBER.test(upright) && Number(upright) >= 100 && Number(upright) <= 1e3) return Number(upright);
  const name = s.toLowerCase().replace(/[^a-z]/g, "");
  const key = name === "italic" || name === "oblique" ? "regular" : name.replace(/(italic|oblique)$/, "");
  return WEIGHTS[key] != null ? WEIGHTS[key] : null;
}
function normFamily(v) {
  if (v == null) return null;
  const s = String(v).trim();
  const q = s[0];
  if (q === '"' || q === "'") {
    let out = "";
    for (let i = 1; i < s.length; i++) {
      const c = s[i];
      if (c === "\\" && i + 1 < s.length) {
        out += s[++i];
        continue;
      }
      if (c === q) return out.trim().toLowerCase();
      out += c;
    }
    return out.trim().toLowerCase();
  }
  return (s.split(",")[0] ?? "").trim().toLowerCase();
}
var PAD_SIDES = ["top", "right", "bottom", "left"];
var BOX_RULES = ["leaf", "inline"];
var ASSET_IDENTITY = "asset identity";
var CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
var field = (key, label, tol, extra = {}) => ({ spec: key, label, measured: key, census: key, parse: tol !== null && !extra.parse ? "px" : "norm", compare: "field", tol, ...extra });
var PROPERTIES = [
  { key: "fontFamily", norm: normFamily, typography: true, applies: [], shapes: [field("fontFamily", "font-family", null)] },
  { key: "fontSize", unit: "px", high: true, typography: true, applies: [], shapes: [field("fontSize", "font-size", TOLERANCE.fontSize, { nonNegative: true, paints: true })] },
  { key: "fontWeight", norm: normWeight, high: true, typography: true, applies: [], shapes: [field("fontWeight", "font-weight", TOLERANCE.fontWeight, { parse: "norm" })] },
  { key: "lineHeight", unit: "px", typography: true, applies: [], shapes: [field("lineHeight", "line-height", TOLERANCE.lineHeight, { nonNegative: true })] },
  { key: "letterSpacing", unit: "px", typography: true, applies: [], shapes: [field("letterSpacing", "letter-spacing", TOLERANCE.letterSpacing)] },
  { key: "color", norm: normColor, high: true, colour: true, typography: true, applies: ["drawnState"], shapes: [field("color", "color", null, { paints: true })] },
  { key: "backgroundColor", norm: normColor, high: true, colour: true, applies: ["drawnState", "leaf"], shapes: [field("backgroundColor", "background", null, { paints: true })] },
  { key: "fill", norm: normColor, high: true, colour: true, pixels: true, applies: ["drawnState"], shapes: [field("fill", "fill (SVG paint)", null, { paints: true, doc: "an SVG's paint" })] },
  {
    key: "placeholderColor",
    norm: normColor,
    high: true,
    colour: true,
    optional: true,
    applies: ["drawnState"],
    shapes: [field("placeholderColor", "placeholder colour", null, {
      doc: "the ::placeholder colour",
      absentWhy: "a ::placeholder colour is not readable from getComputedStyle(el) \u2014 report placeholderColor to have it checked"
    })]
  },
  { key: "borderColor", norm: normColor, colour: true, applies: ["drawnState", "leaf"], shapes: [field("borderColor", "border-color", null, { paints: true })] },
  // one border width, or four sides (a divider with only a bottom stroke) — read off a border, or a ring (box-shadow/outline)
  { key: "border", unit: "px", applies: ["leaf"], shapes: [
    field("borderWidth", "border-width", TOLERANCE.stroke, { nonNegative: true, paints: true }),
    {
      spec: "borderWidths",
      label: "border-width",
      parts: PAD_SIDES,
      measured: "borderWidths",
      census: "borderWidths",
      parse: "sides",
      compare: "sides",
      tol: TOLERANCE.stroke,
      as: "px border widths [t,r,b,l]",
      noun: "a border width",
      doc: "[t,r,b,l] \u2014 a ring's sides when it draws the stroke",
      paints: true
    }
  ] },
  // one radius, or four unequal corners (a table header rounded only at the top) — both read off borderRadius
  { key: "radius", unit: "px", applies: [...BOX_RULES, "rowTag"], shapes: [
    field("borderRadius", "border-radius", TOLERANCE.radius, { parse: "corners", as: "a px radius", noun: "a radius", doc: "number | [tl,tr,br,bl]", paints: true }),
    {
      spec: "radiusCorners",
      label: "border-radius",
      parts: CORNERS,
      measured: "borderRadius",
      census: "borderRadius",
      parse: "corners",
      compare: "corners",
      tol: TOLERANCE.radius,
      as: "a px radius",
      noun: "a radius",
      paints: true
    }
  ] },
  { key: "gap", unit: "px", applies: ["leaf", "tableGap"], shapes: [field("gap", "gap", TOLERANCE.gap, { read: "gapVisual", nonNegative: true })] },
  { key: "width", unit: "px", box: true, applies: [...BOX_RULES, "textDiffers", "textBoxAbsent", "textOnContainer"], shapes: [
    field("width", "width (text ink)", TOLERANCE.textInk, { when: "textInk", read: "textBox", nonNegative: true }),
    field("width", "width", TOLERANCE.size, { read: "textBox", nonNegative: true })
  ] },
  { key: "height", unit: "px", box: true, applies: [...BOX_RULES, "textOnContainer", "textHeight"], shapes: [field("height", "height", TOLERANCE.size, { nonNegative: true })] },
  { key: "x", unit: "px", box: true, applies: [...BOX_RULES, "textDiffers", "textBoxAbsent", "textOnContainer"], shapes: [field("x", "x (frame-relative)", TOLERANCE.position, { read: "textBox" })] },
  { key: "y", unit: "px", box: true, applies: [...BOX_RULES, "textOnContainer"], shapes: [field("y", "y (frame-relative)", TOLERANCE.position)] },
  { key: "opacity", applies: ["revealed"], shapes: [field("opacity", "opacity", TOLERANCE.opacity, { nonNegative: true, paints: true })] },
  // a fixed-width TEXT's box in a parent that hugs its width: the width of the text's own element
  {
    key: "textBoxWidth",
    unit: "px",
    applies: ["boxOnContainer"],
    shapes: [{ spec: "boxWidth", label: "width (text box)", measured: "width", census: "width", parse: "px", compare: "textBox", tol: TOLERANCE.size, nonNegative: true }]
  },
  {
    key: "padding",
    unit: "px",
    applies: ["tableRow", ...BOX_RULES],
    shapes: [{ spec: "padding", label: "padding", measured: "padding", census: "padding", parse: "sides", compare: "padding", tol: TOLERANCE.padding, as: "px padding [t,r,b,l]", noun: "padding", doc: "[t,r,b,l]" }]
  },
  { key: "placeholderText", applies: [], shapes: [{
    spec: "placeholderText",
    label: "placeholder text",
    measured: "placeholderText",
    census: "placeholderText",
    parse: "string",
    compare: "placeholder",
    tol: null,
    doc: "el.placeholder",
    absentWhy: "this layer is an input placeholder: report el.placeholder as placeholderText (textContent of an empty input is '')",
    paints: true
  }] },
  { key: "text", applies: [], shapes: [{
    spec: "text",
    label: "text",
    measured: "text",
    census: "text",
    parse: "string",
    compare: "copy",
    tol: null,
    absent: "unlisted",
    nullWhy: "the probe reported text: null \u2014 an element with child elements still has text; report its textContent",
    paints: true
  }] },
  // the exported file this node draws: never a CSS property, so a probe that cannot say leaves it unverified, not unmeasured
  { key: "assetIdentity", optional: true, applies: [], shapes: [{
    spec: "assetIdentity",
    label: ASSET_IDENTITY,
    measured: "assetIdentity",
    census: "assetIdentity",
    parse: "string",
    compare: "asset",
    tol: null,
    doc: "{from, src?, id?, why?} \u2014 what draws the node and its content identity (content-hash.ts assetIdentity)",
    absentWhy: "the probe did not report which file this node draws (a native or hand-written measurement) \u2014 compare the asset by eye"
  }] }
];
var SHAPES = PROPERTIES.flatMap((p) => p.shapes.map((s) => ({ p, s })));
var isFieldKey = (k) => SHAPES.some(({ s }) => s.compare === "field" && s.spec === k);
var FIELDS = SHAPES.filter(({ s }) => s.compare === "field" && !s.when).flatMap(({ p, s }) => isFieldKey(s.spec) ? [{
  key: s.spec,
  tol: s.tol,
  ...p.norm ? { norm: p.norm } : {},
  label: s.label,
  ...p.unit ? { unit: p.unit } : {},
  ...p.high ? { high: true } : {},
  ...p.colour ? { colour: true } : {},
  ...p.box ? { box: true } : {},
  ...p.optional ? { optional: true } : {}
}] : []);
var STYLE_KEYS = [...FIELDS.map((f) => f.key), "borderWidths", "padding", "gapVisual", "text", "tag", "textBox", "placeholderText", "display", "assetIdentity"];
var STYLE_KEY_SHAPE = {
  ...Object.fromEntries(SHAPES.flatMap(({ s }) => s.doc ? [[s.measured, s.doc]] : [])),
  textBox: "{x,w} of a Range over the text",
  tag: "tagName, lower-case",
  display: "getComputedStyle(el).display"
};

// design-to-code/owner-decisions.ts
function waiversHash(plan) {
  const waivers = Array.isArray(plan?.waivers) ? plan.waivers : [];
  const descopes = Array.isArray(plan?.descopes) ? plan.descopes : [];
  return sha256Hex(canonical({ descopes, waivers }));
}
function waiversChanged(recorded, plan) {
  return (recorded || waiversHash(null)) !== waiversHash(plan);
}

// design-to-code/measured-code.ts
var rootFrom = (file, root) => path14.relative(canonical2(path14.dirname(file)), canonical2(root)).split(path14.sep).join("/") || ".";
var planKey = (root, file) => path14.relative(path14.resolve(root), path14.resolve(root, file)).split(path14.sep).join("/");
var plansOfFrames = (root, ids) => ids.flatMap((id) => plansFound(root, id).hits);

// design-to-code/report-freshness.ts
var OBJECT_ID_LINE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})\s*$/;
var systemGit = {
  head(cwd) {
    try {
      const r = runSync("git", ["rev-parse", "HEAD"], { cwd, timeoutMs: 2e3, expect: OBJECT_ID_LINE });
      const h = r.status === 0 && r.stdout.trim();
      return h && OBJECT_ID_LINE.test(h) ? h : null;
    } catch {
      return null;
    }
  },
  dirty(cwd) {
    try {
      const r = runSync("git", ["status", "--porcelain=v2", "--branch", "--", ".", ":(exclude)design"], { cwd, timeoutMs: 5e3, expect: /^# branch\.oid /m });
      return r.status === 0 && !r.lost ? r.stdout.split("\n").some((l) => l !== "" && !l.startsWith("#")) : null;
    } catch {
      return null;
    }
  }
};
var str = (x) => typeof x === "string" && x ? x : null;
function exportInputs(x) {
  if (!Array.isArray(x) || !x.length) return null;
  const rows = x.flatMap((r) => {
    const file = isJsonObject(r) ? str(r.file) : null, sha = isJsonObject(r) ? str(r.contentSha256) : null, nodeId = isJsonObject(r) ? str(r.nodeId) : null;
    return file !== null && sha !== null ? [{ ...nodeId !== null ? { nodeId } : {}, file, contentSha256: sha }] : [];
  });
  return rows.length === x.length ? rows : null;
}
function reportInputs(report) {
  const i = isJsonObject(report.inputs) ? report.inputs : {};
  const code = isJsonObject(i.code) && isJsonObject(i.code.files) ? i.code : null;
  const files = {};
  if (code && isJsonObject(code.files)) for (const [k, v] of Object.entries(code.files)) files[k] = typeof v === "string" ? v : null;
  const exports = exportInputs(i.exports);
  return {
    exportContentSha256: str(i.exportContentSha256),
    ...exports ? { exports } : {},
    expectationSha256: str(i.expectationSha256),
    code: code ? {
      ...typeof code.plan === "string" ? { plan: code.plan } : {},
      ...typeof code.root === "string" ? { root: code.root } : {},
      ...Array.isArray(code.frames) ? { frames: code.frames.filter((f) => typeof f === "string") } : {},
      files,
      ...code.gitHead === null || typeof code.gitHead === "string" ? { gitHead: code.gitHead } : {}
    } : null,
    waiversSha256: isJsonObject(i.waivers) ? str(i.waivers.sha256) : null
  };
}
var listed = (files) => `${files.slice(0, 6).join(", ")}${files.length > 6 ? `, +${files.length - 6} more` : ""}`;
var missingAdvice = (files) => files.some((f) => f.endsWith(" (missing)")) ? "; a missing file: restore it, or correct its path in the plan's files[]" : "";
var WAIVERS_CHANGED = "waivers changed since the last compare \u2014 re-run --compare (with --plan <plan.json> when several plans describe the frame)";
function staleText(rel, r) {
  switch (r.kind) {
    case "no-export-sha":
      return `${rel} does not record the content hash of the export it measured (inputs.exportContentSha256) \u2014 re-run ${scriptCmd("verify-screen")} --expect and --compare`;
    case "no-export":
      if (r.file !== void 0) return `cannot find ${r.file}, one of the screens ${rel} was computed from \u2014 pull it again, or re-run --expect and --compare on the screens there are`;
      return `cannot find this plan's screen export to compare with ${rel}'s inputs.exportContentSha256 \u2014 give the plan its \`file\` header`;
    case "export-missing":
      return `the export index files ${r.nodeId !== null ? `node ${r.nodeId}` : "this screen"} under ${r.filed}, which is missing or cannot be read${r.file ? `, so ${r.file} may be an older design and was not read` : ", and no other export of it is known"} \u2014 pull the screen again`;
    case "export-changed":
      return `the design changed since ${rel} was computed (${r.file !== void 0 ? `${r.file}: ` : ""}export content sha256 ${r.was.slice(0, 12)}\u2026 \u2192 ${r.now.slice(0, 12)}\u2026, timestamps ignored) \u2014 re-run --expect and --compare`;
    case "expectation-changed":
      return `${rel} was computed against a different ${r.expectation} than the one on disk (inputs.expectationSha256 no longer matches) \u2014 re-run --compare`;
    case "no-code":
      return `${rel} does not record which code it measured (inputs.code) \u2014 re-measure the screen from the project root, where design/plan/ lists this screen's files, then --compare`;
    case "code-elsewhere":
      return `${rel} was compared in another project folder than this plan's \u2014 run --compare from the folder that holds design/plan/ for this screen`;
    case "code-changed":
      return `${rel} measured different code \u2014 changed since: ${listed(r.files)} \u2014 re-measure the screen, then --compare (comparing the old measurements again cannot verify it)${missingAdvice(r.files)}`;
    case "waivers-changed":
      return `${rel}: ${WAIVERS_CHANGED} (the plan's waivers[]/descopes[] are not the ones the report applied)`;
  }
}
function bindCode(was, o) {
  const out = [];
  const now = { ...o.now, ...o.hash(o.scope.filter((f) => !Object.hasOwn(o.now, f))) };
  const differ = Object.keys(now).filter((f) => !Object.hasOwn(was.files, f) || was.files[f] !== now[f] || now[f] === null && o.listed.has(f)).map((f) => now[f] === null ? `${f} (missing)` : !Object.hasOwn(was.files, f) ? `${f} (not recorded when measured)` : f);
  if (differ.length) out.push({ kind: "code-differs", files: differ });
  const moved = (was.changed ?? []).filter((f) => Object.hasOwn(now, f));
  if (moved.length) out.push({ kind: "code-moved", files: moved });
  return out;
}
var listedFiles = (plan) => new Set(Array.isArray(plan?.files) ? plan.files.map(String) : []);
function reportFreshness(root, o = {}) {
  const git = o.git ?? systemGit;
  const codeNow = (plan) => fileHashes(planCodeFiles(plan, root), root, o.cached);
  function expectationChanged(rel, inputs) {
    const want = inputs.expectationSha256;
    if (!want) return null;
    const expRel = siblingFile(rel, "report", "expected");
    try {
      return sha256Hex(fs15.readFileSync(path15.resolve(root, expRel))) !== want ? expRel : null;
    } catch {
      return null;
    }
  }
  function exportStale(inputs, was, exportDoc, exportOf) {
    if (!exportDoc) return { kind: "no-export" };
    const own = exportContentSha256(exportDoc);
    if (!inputs.exports || !exportOf) return own === was ? null : { kind: "export-changed", was, now: own };
    const docs = [];
    for (const x of inputs.exports) {
      const found = exportOf(x);
      if (!found) return { kind: "no-export", file: x.file };
      if ("missing" in found) return { kind: "export-missing", ...found.missing };
      const doc = found.doc;
      const now = exportContentSha256(doc);
      if (now !== x.contentSha256) return { kind: "export-changed", was: x.contentSha256, now, file: x.file };
      docs.push(doc);
    }
    const all = exportContentSha256(docs);
    if (all !== was) return { kind: "export-changed", was, now: all };
    return inputs.exports.some((x) => x.contentSha256 === own) ? null : { kind: "export-changed", was, now: own };
  }
  function flowPlans(code, plan, planFile) {
    if (!code.frames?.length) return [];
    const own = planNode(plan, planFile), read2 = code.plan !== void 0 ? readPlan(path15.resolve(root, code.plan)) : null;
    const used = code.plan !== void 0 && read2 && isPlanFile(read2) ? { file: code.plan, plan: read2.plan } : null;
    const usedNode = used ? planNode(used.plan, used.file) : null;
    return [...used && (planFile === void 0 || planKey(root, used.file) !== planKey(root, planFile)) ? [used] : [], ...plansOfFrames(root, code.frames.filter((f) => f !== own && f !== usedNode))];
  }
  function codeOf2(plan, others) {
    const all = [...plan ? [plan] : [], ...others.map((x) => x.plan)];
    const now = {};
    for (const x of all) Object.assign(now, codeNow(x));
    return { now, listed: new Set(all.flatMap((x) => [...listedFiles(x)])) };
  }
  return {
    stamp(p, m) {
      const own = p ? planNode(p.plan, p.file) : null, frames = (m.frames ?? []).filter((f) => f !== own);
      const others = plansOfFrames(root, frames), { now, listed: listed3 } = codeOf2(p?.plan ?? null, others);
      const code = (files) => p && listedFiles(p.plan).size ? { code: { plan: p.file, root: rootFrom(m.report, root), ...m.frames?.length ? { frames: m.frames } : {}, files, gitHead: git.head(root) } } : {};
      if (m.staticOnly) return { ...code(p ? codeNow(p.plan) : {}), reasons: [] };
      const was = m.code;
      if (!was) {
        const plan = [...p ? [p] : [], ...others].find((x) => planCodeFiles(x.plan, root).length)?.file;
        return { reasons: plan !== void 0 ? [{ kind: "code-unrecorded", plan }] : [] };
      }
      if (was.root !== rootFrom(m.expectation, root)) {
        const project = path15.relative(canonical2(root), path15.resolve(canonical2(path15.dirname(m.expectation)), was.root));
        return { reasons: [{ kind: "code-elsewhere", project: project.split(path15.sep).join("/") }] };
      }
      const then = p ? was.plans[planKey(root, p.file)] : void 0;
      const scope = then ? [...then, ...frames.flatMap((f) => was.frames[f] ?? [])] : Object.keys(was.files);
      const names = [.../* @__PURE__ */ new Set([...Object.keys(now), ...scope])].filter((f) => Object.hasOwn(was.files, f));
      return { ...code(Object.fromEntries(names.map((f) => [f, was.files[f] ?? null]))), reasons: bindCode(was, { now, listed: listed3, scope, hash: (files) => fileHashes(files, root, o.cached) }) };
    },
    judge(rel, inputs, now) {
      const out = [];
      const exp = expectationChanged(rel, inputs);
      if (!inputs.exportContentSha256) {
        if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
        out.push({ kind: "no-export-sha" });
        return out;
      }
      const design = exportStale(inputs, inputs.exportContentSha256, now.exportDoc, now.exportOf);
      if (design?.kind === "no-export" || design?.kind === "export-missing") return [design];
      if (design) out.push(design);
      if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
      const measured = inputs.code && listedFiles(now.plan).size ? inputs.code : null;
      if (!measured) out.push({ kind: "no-code" });
      else if (measured.root !== void 0 && measured.root !== rootFrom(path15.resolve(root, rel), root)) out.push({ kind: "code-elsewhere" });
      else {
        const { now: own, listed: listed3 } = codeOf2(now.plan, flowPlans(measured, now.plan, now.planFile)), was = measured.files;
        const h = { ...own, ...fileHashes(Object.keys(was).filter((f) => !Object.hasOwn(own, f)), root, o.cached) };
        const differ = Object.keys(h).filter((f) => was[f] !== h[f] || h[f] === null && listed3.has(f)).map((f) => h[f] === null ? `${f} (missing)` : was[f] === void 0 ? `${f} (not recorded)` : f);
        if (differ.length) out.push({ kind: "code-changed", files: differ });
      }
      if (waiversChanged(inputs.waiversSha256, now.plan)) out.push({ kind: "waivers-changed" });
      return out;
    },
    waiversChanged: (inputs, plan) => waiversChanged(inputs.waiversSha256, plan)
  };
}

// design-to-code/verify-locate.ts
import fs17 from "node:fs";
import path17 from "node:path";

// bridge/src/export-reader.ts
import fs16 from "node:fs";
import path16 from "node:path";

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

// bridge/src/export-reader.ts
var PAGES = "pages";
var INDEX = "index.json";
function resolveInside(base, rel, within = base) {
  const root = path16.resolve(within), file = path16.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path16.sep) ? file : null;
}
var inside = (root, rel) => typeof rel === "string" && rel && !path16.isAbsolute(rel) ? resolveInside(root, rel) : null;
var relOf = (root, file) => path16.relative(root, file).split(path16.sep).join("/");
var problemOf = (root, file, read2) => "error" in read2 && !read2.missing ? { file: relOf(root, file), error: read2.error } : null;
var optStr3 = (x) => x === void 0 || typeof x === "string";
var isIndexRowLike = (x) => isRecord(x) && typeof x.id === "string" && typeof x.name === "string";
var isRowList = (x) => Array.isArray(x) && x.every((r) => r === null || isIndexRowLike(r));
var isFlowLike = (x) => isRecord(x) && typeof x.nodeId === "string" && typeof x.name === "string" && optStr3(x.page) && optStr3(x.pageId);
var isPagesRootIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && Array.isArray(x.pageDirs) && x.pageDirs.every((d) => isRecord(d) && optStr3(d.dir) && optStr3(d.index)) && (x.layers === void 0 || isRowList(x.layers)) && optStr3(x.exportedAt),
  { expected: "the export's pages/index.json: an object with a `pageDirs` array (and `layers`, when present, an array of {id, name, file})" }
);
var isPageIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && isRowList(x.layers),
  { expected: "a page index (pages/<Page>/index.json): an object with a `layers` array of {id, name, file}" }
);
var rootIndexFile = (exportRoot) => path16.join(exportRoot, PAGES, INDEX);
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
    if (f !== null && !files.includes(path16.resolve(f))) files.push(path16.resolve(f));
  };
  const ofDir = (dir) => dir && !/[\\/]/.test(dir) && dir !== ".." && dir !== "." ? path16.join(root, PAGES, dir, INDEX) : null;
  for (const pd of pageDirs) add(pd.index ? inside(root, pd.index) : ofDir(pd.dir));
  let dirs = [];
  try {
    dirs = fs16.readdirSync(path16.join(root, PAGES), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
  }
  for (const d of dirs) add(ofDir(d));
  return files;
}
function readExportIndex(exportRoot) {
  const root = exportRoot;
  const rootFile = rootIndexFile(root);
  const read2 = readJson(rootFile, isPagesRootIndex);
  const rootDoc = "doc" in read2 ? read2.doc : null;
  const problems = [];
  const rootProblem = problemOf(root, rootFile, read2);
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
        t = f === null ? -1 : fs16.statSync(f).mtimeMs;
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

// design-to-code/verify-locate.ts
function exportDirOf(cwd) {
  const e = path17.join(cwd, EXPORT_DIR);
  return fs17.existsSync(path17.join(e, "pages")) ? e : path17.join(cwd, DESIGN_DIR);
}
var locateCache = () => ({ reports: /* @__PURE__ */ new Map(), indexes: /* @__PURE__ */ new Map() });
function exportIndexOf(exportDir, cache) {
  if (!cache) return readExportIndex(exportDir);
  let ix = cache.indexes.get(exportDir);
  if (!ix) {
    ix = readExportIndex(exportDir);
    cache.indexes.set(exportDir, ix);
  }
  return ix;
}
function missingExport(hit, cwd) {
  if (!hit || hit.doc !== null) return null;
  return { nodeId: hit.nodeId, filed: path17.relative(cwd, hit.file).split(path17.sep).join("/"), file: hit.staleFile ?? "" };
}
var docNodeId = (doc) => screenExportOf(doc)?.nodeId || screenRoots(doc)[0]?.id || null;
var sameFile = (a, b) => path17.resolve(a) === path17.resolve(b) || canonical2(a) === canonical2(b);
function sourceOf(doc) {
  const exp = screenExportOf(doc);
  const file = exp ? exp.sourceFile : isLayerFile(doc) ? doc.sourceFile : void 0;
  if (!file) return null;
  return { file, key: exp?.sourceFileKey || null };
}
function keyedSource(src, file, exportDir, rows) {
  if (!src || src.key) return src;
  const dir = path17.relative(exportDir, path17.dirname(file)).split(path17.sep).join("/") + "/";
  const keys = new Set(rows.filter((r) => typeof r.file === "string" && r.file.startsWith(dir)).map((r) => r.sourceFileKey ?? null));
  return keys.size === 1 ? { file: src.file, key: [...keys][0] ?? null } : src;
}
function sameSource(r, src) {
  if (!src || !r.sourceFile) return null;
  return r.sourceFileKey && src.key ? r.sourceFileKey === src.key : r.sourceFile === src.file;
}
function oneSource(rows) {
  const first = rows.find((r) => r.sourceFile);
  if (!first?.sourceFile) return true;
  if (new Set(rows.flatMap((r) => r.sourceFile && r.sourceFileKey ? [r.sourceFileKey] : [])).size > 1) return false;
  const src = { file: first.sourceFile, key: first.sourceFileKey || null };
  return rows.every((r) => !r.sourceFile || sameSource(r, src) === true);
}
var filesIn = (dir) => {
  try {
    return fs17.readdirSync(dir).sort();
  } catch {
    return [];
  }
};
var pageDirsOf = (exportDir) => {
  try {
    return fs17.readdirSync(path17.join(exportDir, "pages"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path17.join(exportDir, "pages", d.name)).sort();
  } catch {
    return [];
  }
};
function locateExport(plan, planFile, cwd, cache) {
  const exportDir = exportDirOf(cwd);
  const tryFile = (rel) => {
    if (!rel) return null;
    for (const f of [path17.resolve(cwd, rel), path17.resolve(exportDir, rel)]) {
      const doc = readJsonOrNull(f, isScreenDoc);
      if (doc) return { file: f, doc };
    }
    return null;
  };
  let hit = tryFile(plan.file && /\.json$/i.test(plan.file) ? plan.file : null);
  const ix = exportIndexOf(exportDir, cache);
  const rows = ix.rows;
  const unread = (r) => ({ file: ix.fileOf(r) ?? path17.resolve(exportDir, r.file), doc: null });
  const tryRow = (r) => {
    const f = ix.fileOf(r);
    const doc = f === null ? null : readJsonOrNull(f, isScreenDoc);
    return f !== null && doc ? { file: f, doc } : unread(r);
  };
  const ids = [planNode(plan, planFile), nodeIdFromStem(plan.screen)].filter((id) => !!id);
  let row = null;
  for (const id of ids) {
    row = rows.find((r) => r.id === id) || null;
    if (row) break;
  }
  let staleFile = null;
  let noRow = false;
  let headerId = null;
  let beside = null;
  if (hit?.doc && plan.file) {
    const header = { file: hit.file, doc: hit.doc };
    const id = headerId = docNodeId(header.doc) || plan.nodeId || null;
    const filed = (id ? rows.filter((r) => r.id === id && typeof r.file === "string" && r.file) : []).map((r) => ({ r, now: tryRow(r) }));
    const own = filed.find((x) => sameFile(x.now.file, header.file));
    if (own) {
      if (!row || row.id === id) row = own.r;
    } else {
      const src = keyedSource(sourceOf(header.doc), header.file, exportDir, [...rows, ...ix.leftOut]);
      const fromSource = filed.filter((x) => sameSource(x.r, src) === true);
      const unknown = filed.filter((x) => sameSource(x.r, src) === null && (src !== null || !x.r.sourceFile || oneSource(rows)));
      const candidates = fromSource.length ? fromSource : unknown, readable = candidates.filter((x) => x.now.doc);
      const shared = !!src && !src.key && new Set(rows.flatMap((r) => r.sourceFile === src.file && r.sourceFileKey ? [r.sourceFileKey] : [])).size > 1;
      const pick = readable.length === 1 ? readable[0] : !readable.length && (fromSource.length ? !shared : unknown.length === 1) ? candidates[0] : void 0;
      const at = (doc) => Date.parse(doc && screenExportOf(doc)?.exportedAt || "");
      const headerIsLater = !!pick && at(header.doc) > (at(pick.now.doc) || Date.parse(ix.exportedAtOf(pick.r) ?? ""));
      if (pick && headerIsLater) beside = pick.r;
      if (pick && !headerIsLater) {
        hit = pick.now;
        row = pick.r;
        staleFile = plan.file;
      } else {
        row = null;
        noRow = true;
      }
    }
  }
  if (!hit && row) {
    const now = tryRow(row);
    if (now.doc || typeof row.file === "string" && row.file) {
      hit = now;
      headerId = row.id;
    }
  }
  if (!hit) return null;
  const known = beside ?? (hit.doc && row && sameFile(tryRow(row).file, hit.file) ? row : null);
  const newer = known ? ix.newerLeftOutOf(known) : void 0;
  const readAt = Date.parse(hit.doc && screenExportOf(hit.doc)?.exportedAt || "");
  if (newer && !tryRow(newer).doc && !(readAt >= Date.parse(newer.exportedAt ?? ""))) {
    staleFile = path17.relative(cwd, hit.file).split(path17.sep).join("/");
    row = newer;
    hit = unread(newer);
  }
  if (!hit.doc && staleFile === null && row) {
    const unreadFile = hit.file, of = row;
    const other = pageDirsOf(exportDir).flatMap((d) => filesIn(d).filter((n) => /\.json$/i.test(n) && nodeIdFromStem(n.slice(0, -5)) === of.id).map((n) => path17.join(d, n))).find((f) => {
      const doc = sameFile(f, unreadFile) ? null : readJsonOrNull(f, isScreenDoc);
      return !!doc && sameSource(of, sourceOf(doc)) !== false;
    });
    if (other) staleFile = path17.relative(cwd, other).split(path17.sep).join("/");
  }
  const root = hit.doc ? screenRoots(hit.doc)[0] : void 0;
  const exp = hit.doc && screenExportOf(hit.doc);
  const nodeId = hit.doc ? docNodeId(hit.doc) : headerId;
  const layerName = String(exp && exp.screen || root && root.name || !hit.doc && row?.name || "");
  if (!row && !noRow) row = rows.find((r) => r.id === nodeId) || null;
  return Object.assign(hit, { row, nodeId, layerName, sameNameRows: rows.filter((r) => String(r.name || "").trim() === layerName.trim()).length, staleFile });
}
function behaviourRef(x) {
  if (!isReportBehaviour(x)) return null;
  return { ran: x.ran, why: x.why ?? null, fail: x.summary.fail, warn: x.summary.warn, failed: x.checks.filter((c) => c.status === "fail").map((c) => c.id) };
}
function reportEntries(dir) {
  if (!fs17.existsSync(dir)) return null;
  const out = [];
  for (const f of fs17.readdirSync(dir).filter((x) => setBaseOf(x, "report") !== null).sort()) {
    const abs = path17.join(dir, f);
    const r = readJsonOrNull(abs, isVerifyReport);
    if (!r) continue;
    const stem = setBaseOf(f, "report") ?? f;
    if (!fs17.existsSync(setFile(path17.join(dir, stem), "expected")) && fs17.existsSync(setFile(path17.join(dir, stem), "retired"))) continue;
    out.push({ f, abs, stem, r, facts: null, mtimeMs: null });
  }
  return out;
}
var factsOf = (dir, x) => x.facts ??= setFactsOf(readJsonOrNull(setFile(path17.join(dir, x.stem), "expected"), isJsonObject), x.r);
function locateReports(plan, planFile, cwd, exp, cache) {
  const dir = path17.join(cwd, VERIFY_DIR);
  let entries = cache ? cache.reports.get(dir) : void 0;
  if (entries === void 0) {
    entries = reportEntries(dir);
    if (cache) cache.reports.set(dir, entries);
  }
  if (entries === null) return [];
  const e = exp === void 0 ? locateExport(plan, planFile, cwd, cache) : exp;
  const stems = new Set([
    plan.file ? path17.basename(String(plan.file)).replace(/\.json$/i, "") : null,
    e ? path17.basename(e.file).replace(/\.json$/i, "") : null,
    planFile ? path17.basename(planFile, ".json") : null,
    plan.screen ? String(plan.screen) : null
  ].filter((s) => !!s));
  const nodeId = planNode(plan, planFile);
  const layer = e ? e.layerName.trim() : null;
  const out = [];
  for (const x of entries) {
    const { r, stem, abs } = x;
    let by = null;
    if (stems.has(stem)) by = "name";
    else if (nodeId && setNodeOf(stem, factsOf(dir, x)) === nodeId) by = factsOf(dir, x).expectedId === nodeId ? "expectation frame" : "nodeId";
    else if (e && layer && e.sameNameRows <= 1 && String(r.screen || "").trim() === layer) by = "layer name";
    if (!by) continue;
    if (x.mtimeMs === null) {
      x.mtimeMs = 0;
      try {
        x.mtimeMs = fs17.statSync(abs).mtimeMs;
      } catch {
      }
    }
    out.push({
      rel: path17.relative(cwd, abs).split(path17.sep).join("/"),
      matchedBy: by,
      schema: r.schema || null,
      verdict: r.verdict || null,
      headline: r.headline || null,
      why: r.why || [],
      integrity: r.integrity || [],
      deltas: r.deltas || null,
      measuredAt: r.measuredAt || null,
      mtimeMs: x.mtimeMs,
      inputs: reportInputs(r),
      behaviour: behaviourRef(r.behaviour),
      shippedProbe: isProbeIdentity(r.inputs && r.inputs.probe)
    });
  }
  return out;
}

// design-to-code/plan-status.ts
var LIFECYCLE = /* @__PURE__ */ new Set(["pending", "awaiting-user", "abandoned"]);
var COMPUTED_STORED = /* @__PURE__ */ new Set(["verified", "verified-with-deviations", "static-only"]);
var storedText = (doc) => isJsonObject(doc) && typeof doc.status === "string" ? doc.status : null;
var isLifecycle = (s) => LIFECYCLE.has(s);
function lifecycleOf(doc) {
  const s = (storedText(doc) ?? "").trim().toLowerCase();
  return isLifecycle(s) ? s : "pending";
}
function storedComputed(doc) {
  const s = storedText(doc);
  return s !== null && COMPUTED_STORED.has(s.trim().toLowerCase()) ? s : null;
}
function rootOfPlan(file, fallback) {
  const dir = path18.dirname(path18.resolve(file));
  if (dir.endsWith(path18.sep + PLAN_DIR)) return path18.dirname(path18.dirname(dir));
  return fallback || process.cwd();
}
var REPORT_SCHEMA_V2 = "designtwin/verify-report@2";
var listed2 = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? `, +${xs.length - 6} more` : ""}`;
function planStatus(root, o = {}) {
  const codeHashes = (plan) => fileHashes(planCodeFiles(plan || {}, root), root, o.cached);
  function codeDiff(plan, recorded) {
    const now = codeHashes(plan);
    const files = new Set(Array.isArray(plan.files) ? plan.files.map(String) : []);
    const changed = [], unhashed = [];
    for (const f of /* @__PURE__ */ new Set([...Object.keys(recorded), ...Object.keys(now)])) {
      if (recorded[f] === now[f]) continue;
      if (now[f] === void 0) changed.push(`${f} (no longer hashed: not in files[] nor a mapped module that resolves)`);
      else if (recorded[f] === void 0) {
        if (files.has(f)) changed.push(`${f} (added to files[])`);
        else unhashed.push(`${f} (now hashed: mapped module)`);
      } else changed.push(now[f] === null ? `${f} (missing)` : f);
    }
    return { changed, unhashed };
  }
  function hook(plan) {
    const h = plan.verification && plan.verification.hook;
    if (!h || !h.result) return { kind: "unchecked" };
    const matches = hookHashOf(h, plan) !== null;
    if (h.planHash && !matches) return { kind: "plan-changed" };
    if (h.result !== "pass") return { kind: "blocked", blocking: h.blocking && h.blocking.length ? h.blocking : ["the hook's last check blocked"] };
    const d = h.files ? codeDiff(plan, h.files) : { changed: [], unhashed: [] };
    const edits = recordedEdits(plan, root);
    if (edits.length) return { kind: "edited", edits, unhashed: d.unhashed };
    if (d.changed.length) return { kind: "stale", changed: d.changed, unhashed: d.unhashed };
    return { kind: "passed", complete: matches && !!h.files, unhashed: d.unhashed };
  }
  const open = (plan) => {
    if (lifecycleOf(plan) !== "pending") return false;
    const h = hook(plan);
    return h.kind !== "passed" || !h.complete;
  };
  const reports = (plan, planFile, exp) => locateReports(plan, planFile, root, exp, o.locate);
  const exportGone = (exp) => {
    const missing = missingExport(exp, root);
    return missing && staleText("", { kind: "export-missing", ...missing });
  };
  function reportVerdict(plan, planFile, exp, found) {
    const ev = verificationEvidence(plan, found, { cwd: root });
    const f = ev.facts;
    if (!found.length) {
      if (f.mode === "static-only") return { status: "static-only", reasons: [`built and checked statically \u2014 not rendered (${f.reason || "no reason recorded"})`] };
      return { status: "unverified", reasons: [`no verify report found for this screen in design/verify/ \u2014 run ${scriptCmd("verify-screen")} --expect/--compare (the report's verdict is what grants "verified")`] };
    }
    const legacy2 = found.filter((r) => r.schema !== REPORT_SCHEMA_V2);
    if (legacy2.length) return { status: "unverified", reasons: legacy2.map((r) => `${r.rel} is ${r.schema || "an unversioned report"} (its verdict: ${JSON.stringify(r.verdict)}) \u2014 it predates ${REPORT_SCHEMA_V2}, whose counts exclude hidden layers, so its verdict and figures are not reliable. Regenerate it: ${scriptCmd("verify-screen")} --expect, then --compare`) };
    const said = (r) => `${r.rel} says verdict ${JSON.stringify(r.verdict)}${r.headline ? ` (${r.headline})` : r.why.length ? `: ${r.why.join("; ")}` : ""}`;
    const fresh = reportFreshness(root, { ...o.cached ? { cached: o.cached } : {} });
    const failing = found.filter((r) => r.verdict === "fail");
    if (failing.length) return { status: "failed", reasons: failing.map((r) => said(r) + (fresh.waiversChanged(r.inputs, plan) ? ` \u2014 ${WAIVERS_CHANGED}` : "")) };
    const notPass = found.filter((r) => !isPassingVerdict(r.verdict));
    if (notPass.length) return { status: "unverified", reasons: notPass.map((r) => said(r) + (r.headline && r.integrity?.length ? ` \u2014 ${r.integrity.join("; ")}` : "")) };
    const gone = exportGone(exp);
    if (gone !== null) return { status: "unverified", reasons: [gone] };
    for (const r of found) {
      const stale = fresh.judge(r.rel, r.inputs, {
        plan,
        planFile,
        exportDoc: exp ? exp.doc : null,
        exportOf: (x) => {
          const hit = locateExport({ file: x.file, ...ifDefined("nodeId", x.nodeId) }, void 0, root, o.locate), missing = missingExport(hit, root);
          return missing ? { missing } : hit && { doc: hit.doc };
        }
      })[0];
      if (stale !== void 0) return { status: "unverified", reasons: [staleText(r.rel, stale)] };
    }
    const head = [ev.own, ...found].map((r) => r && r.inputs.code && r.inputs.code.gitHead).find(Boolean);
    const withDeviations = found.filter((r) => r.verdict === "pass-with-deviations");
    const says = withDeviations.length ? `says pass (${withDeviations.map((r) => r.rel).join(", ")}: pass-with-deviations \u2014 accepted deltas / descoped interactions are listed in the report)` : "says pass";
    return {
      status: withDeviations.length ? "verified-with-deviations" : "verified",
      reasons: [`${found.map((r) => r.rel).join(", ")} ${says} and measured this design and exactly these files (by content)${head ? ` \u2014 at git ${head.slice(0, 12)}` : ""}`]
    };
  }
  function status(plan, so = {}) {
    const notes = [];
    const stored = storedComputed(plan);
    if (stored !== null) notes.push(`the stored "status": "${stored}" was not confirmed by the current hook and is ignored \u2014 status is computed, never stored`);
    const life = lifecycleOf(plan);
    if (life !== "pending") return { status: life, reasons: [life === "abandoned" ? 'retired by hand ("status": "abandoned")' : 'paused on a question for the user ("status": "awaiting-user")'], reports: [] };
    const exp = so.export === void 0 ? locateExport(plan, so.planFile, root, o.locate) : so.export;
    const found = so.reports || reports(plan, so.planFile, exp);
    const rv = reportVerdict(plan, so.planFile, exp, found);
    const h = hook(plan);
    let hookState = null, hookWhy = [];
    switch (h.kind) {
      case "unchecked":
        hookState = "pending";
        hookWhy = ["the build-screen Stop hook has not checked this plan"];
        break;
      case "plan-changed":
        hookState = "pending";
        hookWhy = ["the plan changed after the hook's last check"];
        break;
      case "blocked":
        hookState = "blocked";
        hookWhy = h.blocking;
        break;
      case "edited":
        hookState = "blocked";
        hookWhy = h.edits;
        break;
      case "stale":
        hookState = "stale";
        hookWhy = [`file(s) changed since the hook passed: ${listed2(h.changed)}`];
        break;
      case "passed":
        break;
    }
    const unhashed = "unhashed" in h ? h.unhashed : [];
    const unhashedWhy = unhashed.length ? [`hook: not hashed by the hook's last check (its record predates hashing of mapped modules), so not a change: ${listed2(unhashed)} \u2014 the hook's next check of this plan records it; until then an edit to it does not reopen the plan (\`verify-build <plan>\` re-checks now)`] : [];
    const gone = rv.status === "unverified" ? exportGone(exp) : null;
    if (gone !== null && !rv.reasons.includes(gone)) rv.reasons.unshift(gone);
    const reportWhy = rv.reasons.map((r) => (hookState ? "report: " : "") + r);
    if (rv.status === "failed") return { status: "failed", reasons: notes.concat(reportWhy, hookWhy.map((x) => "hook: " + x), unhashedWhy), reports: found };
    if (hookState) return { status: hookState, reasons: notes.concat(hookWhy, reportWhy, unhashedWhy), reports: found };
    return { status: rv.status, reasons: notes.concat(rv.status === "verified" || rv.status === "verified-with-deviations" ? ["hook passed; " + rv.reasons[0]] : rv.reasons, unhashedWhy), reports: found };
  }
  return { root, codeHashes, hook, open, reports, status };
}

// design-to-code/hook-input.ts
import fs18 from "node:fs";
function parseHookPayload(raw) {
  if (!raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    return isJsonObject(v) ? v : {};
  } catch {
    return {};
  }
}
function readHookInput(opts) {
  if (process.stdin.isTTY) return Promise.resolve({ payload: {}, source: "tty" });
  let st;
  try {
    st = fs18.fstatSync(0);
  } catch {
    return Promise.resolve({ payload: {}, source: "closed" });
  }
  if (st.isFile() || st.isCharacterDevice()) {
    try {
      return Promise.resolve({ payload: parseHookPayload(fs18.readFileSync(0, "utf8")), source: "file" });
    } catch {
      return Promise.resolve({ payload: {}, source: "unreadable" });
    }
  }
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0, finished = false;
    const done = (value) => {
      if (finished) return;
      finished = true;
      clearTimeout(first);
      clearTimeout(hard);
      process.stdin.removeAllListeners("data");
      process.stdin.removeAllListeners("end");
      try {
        process.stdin.pause();
        process.stdin.unref && process.stdin.unref();
      } catch {
      }
      resolve(value);
    };
    const first = setTimeout(() => {
      if (!bytes) done({ payload: {}, source: "silent-pipe" });
    }, opts.waitMs);
    const hard = setTimeout(() => done({ error: opts.stalled(bytes) }), opts.hardMs);
    process.stdin.on("data", (c) => {
      bytes += c.length;
      chunks.push(c);
    });
    process.stdin.on("end", () => done({ payload: parseHookPayload(Buffer.concat(chunks).toString("utf8")), source: "pipe" }));
    process.stdin.on("error", () => done({ payload: {}, source: "error" }));
    process.stdin.resume();
  });
}

// design-to-code/session-claim.ts
import fs19 from "node:fs";
import path19 from "node:path";

// design-to-code/shell-words.ts
var simpleCommands = (src, opts = {}) => shellCommands(src, opts).map((c) => c.words);
function shellCommands(src, opts = {}) {
  const ps = opts.powershell === true;
  const cmds = [];
  const stack = [];
  let words = [], word = "", inWord = false, quote = null;
  let last = null, op = "", pipe = false;
  let parens = 0;
  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCmd = () => {
    endWord();
    if (words.length) {
      last = { words, piped: pipe ? last : null, op, sub: parens > 0 || stack.length > 0 };
      cmds.push(last);
      op = "";
      pipe = false;
    }
    words = [];
  };
  const separate = (sep) => {
    endCmd();
    if (sep === "(") parens++;
    else if (sep === ")" && parens > 0) parens--;
    if (sep === "|") pipe = true;
    else if (pipe && (sep === ";" || sep === "&" || sep === "(")) return;
    else if (sep !== "(" && sep !== ")") pipe = false;
    op = sep;
  };
  const open = (closer, start) => {
    stack.push({ words, word, inWord, quote, closer, start, last, op, pipe });
    words = [];
    word = "";
    inWord = false;
    quote = null;
    last = null;
    op = "";
    pipe = false;
  };
  const close = (end) => {
    endCmd();
    const f = stack.pop();
    if (!f) return;
    ({ words, word, quote, last, op, pipe } = f);
    word += src.slice(f.start, end + 1);
    inWord = true;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src.charAt(i);
    if (quote === "'") {
      if (c === "'") quote = null;
      else word += c;
      continue;
    }
    const top = stack[stack.length - 1];
    if (c === "`" && ps) {
      if (i + 1 < src.length) {
        word += src.charAt(++i);
        inWord = true;
      }
      continue;
    }
    if (c === "`") {
      if (top?.closer === "`") close(i);
      else open("`", i);
      continue;
    }
    if (c === "$" && src.charAt(i + 1) === "(") {
      open(")", i);
      i++;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\" && !ps && '$`"\\\n'.includes(src.charAt(i + 1)) && i + 1 < src.length) word += src.charAt(++i);
      else word += c;
      continue;
    }
    if (c === ")" && top?.closer === ")") {
      close(i);
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
      continue;
    }
    if (c === "\\" && !ps) {
      if (i + 1 < src.length && src.charAt(i + 1) !== "\n") {
        word += src.charAt(i + 1);
        inWord = true;
      }
      i++;
      continue;
    }
    if (c === "#" && !inWord) {
      while (i + 1 < src.length && src.charAt(i + 1) !== "\n") i++;
      continue;
    }
    const next = src.charAt(i + 1);
    if (!ps && next === "(" && (c === "<" || c === ">")) {
      open(")", i);
      i++;
      continue;
    }
    if (!ps && c === "(" && /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=$/.test(word)) {
      open(")", i);
      continue;
    }
    if (c === "&" && (next === ">" || /[<>]$/.test(word))) {
      word += c;
      inWord = true;
      continue;
    }
    if ((c === "&" || c === "|") && next === c) {
      separate(c === "&" ? "&&" : "||");
      i++;
      continue;
    }
    if (c === "\n" || c === ";" || c === "&" || c === "|" || c === "(" || c === ")") {
      separate(c === "\n" ? ";" : c);
      continue;
    }
    if (/\s/.test(c)) {
      endWord();
      continue;
    }
    word += c;
    inWord = true;
  }
  while (stack.length) close(src.length - 1);
  endCmd();
  return cmds;
}
function dropHeredocBodies(cmd) {
  const kept = [];
  let delim = null;
  for (const line of cmd.split("\n")) {
    if (delim !== null) {
      if (line.trim() === delim) delim = null;
      continue;
    }
    kept.push(line);
    const h = /(?<!<)<<(?!<)-?\s*(['"]?)([A-Za-z_][\w-]*)\1/.exec(line);
    if (h && h[2]) delim = h[2];
  }
  return kept.join("\n");
}

// design-to-code/session-claim.ts
var NO_CLAIM_MARK = "are stopping without claiming a plan, so your build has NOT been checked";
var BUILDER_AGENT = /^(designtwin:)?screen-builder$/;
function sessionClaim({ payload, cwd, open, all, bad }) {
  if (!open.length && !bad.length) return { kind: "claimed", plans: [], unreadable: [] };
  const agent = typeof payload.agent_transcript_path === "string" && !!payload.agent_transcript_path;
  const file = payload.agent_transcript_path || (payload.agent_id ? null : payload.transcript_path);
  if (!file || typeof file !== "string") return { kind: "unscoped", plans: [...open] };
  let scan;
  try {
    scan = scanTranscript(file, !agent);
  } catch {
    return { kind: "unscoped", plans: [...open] };
  }
  const shellCwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : cwd;
  const wrote = (rel) => scan.writes.some((w) => sameFile2(w, rel, cwd) || !w.base && sameFile2({ ...w, base: shellCwd }, rel, cwd));
  const relOf2 = (file2) => path19.relative(cwd, path19.resolve(file2));
  const listers = /* @__PURE__ */ new Map();
  for (const p of open) for (const f of new Set(p.plan.files || [])) listers.set(f, (listers.get(f) || 0) + 1);
  const owns = (p) => wrote(relOf2(p.file)) || open.includes(p) && (p.plan.files || []).some((f) => listers.get(f) === 1 && wrote(f));
  const unreadable = bad.filter((b) => wrote(relOf2(b.file)) && !closedStatusOf(b));
  const known = all.length ? all : open;
  if (known.some(owns) || unreadable.length || !open.length) return { kind: "claimed", plans: open.filter(owns), unreadable };
  const builder = payload.hook_event_name === "SubagentStop" && typeof payload.agent_type === "string" && BUILDER_AGENT.test(payload.agent_type);
  return { kind: "none", sendBack: builder && scan.toolUses > 0 && !scan.sentBack };
}
function closedStatusOf(b) {
  const life = lifecycleOf(readJsonOrNull(b.file, anyJson));
  return life === "pending" ? null : life;
}
function scanTranscript(file, ownOnly) {
  const scan = { writes: [], toolUses: 0, sentBack: false };
  forEachLine(file, (line) => {
    if (!scan.sentBack && line.includes(NO_CLAIM_MARK) && isHookFeedback(line)) scan.sentBack = true;
    if (mayHoldToolUse(line)) scan.toolUses += lineActions(line, ownOnly, scan.writes);
  });
  return scan;
}
function isHookFeedback(line) {
  let v = null;
  try {
    const parsed = JSON.parse(line);
    v = parsed;
  } catch {
    return false;
  }
  if (!isJsonObject(v) || !isJsonObject(v.message) || v.message.role !== "user") return false;
  const c = v.message.content;
  return typeof c === "string" || Array.isArray(c) && !c.some((item) => isJsonObject(item) && item.type === "tool_result");
}
var WRITE_TOOLS = /* @__PURE__ */ new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
function lineActions(line, ownOnly, out) {
  if (!line.trim()) return 0;
  let v = null;
  try {
    const parsed = JSON.parse(line);
    v = parsed;
  } catch {
    return 0;
  }
  if (!isJsonObject(v) || ownOnly && v.isSidechain === true || !isJsonObject(v.message) || !Array.isArray(v.message.content)) return 0;
  let uses = 0;
  for (const item of v.message.content) {
    if (!isJsonObject(item) || item.type !== "tool_use") continue;
    uses++;
    if (typeof item.name !== "string" || !isJsonObject(item.input)) continue;
    const inp = item.input;
    const base = typeof v.cwd === "string" && v.cwd ? v.cwd : null;
    if (WRITE_TOOLS.has(item.name)) {
      for (const k of ["file_path", "notebook_path"]) {
        const f = inp[k];
        if (typeof f === "string") out.push({ path: f, base });
      }
    } else if (SHELL_TOOLS.has(item.name) && typeof inp.command === "string") for (const f of planSkeletonOuts(inp.command, item.name === "PowerShell")) out.push({ path: f, base });
  }
  return uses;
}
var TOOL_USE_ESCAPED = /"(?:t|\\u0074)(?:o|\\u006f)(?:o|\\u006f)(?:l|\\u006c)(?:_|\\u005f)(?:u|\\u0075)(?:s|\\u0073)(?:e|\\u0065)"/i;
var mayHoldToolUse = (line) => line.includes('"tool_use"') || line.includes("\\u") && TOOL_USE_ESCAPED.test(line);
var LINE_CHUNK = 1 << 20;
function forEachLine(file, onLine) {
  const fd = fs19.openSync(file, "r");
  try {
    const buf = Buffer.allocUnsafe(LINE_CHUNK);
    let carry = [];
    for (; ; ) {
      const n = fs19.readSync(fd, buf, 0, LINE_CHUNK, null);
      if (n === 0) break;
      const cut = buf.subarray(0, n).lastIndexOf(10);
      if (cut < 0) {
        carry.push(Buffer.from(buf.subarray(0, n)));
        continue;
      }
      const head = buf.subarray(0, cut);
      const text = (carry.length ? Buffer.concat([...carry, head]) : head).toString("utf8");
      for (const line of text.split("\n")) onLine(line);
      carry = cut + 1 < n ? [Buffer.from(buf.subarray(cut + 1, n))] : [];
    }
    onLine(Buffer.concat(carry).toString("utf8"));
  } finally {
    fs19.closeSync(fd);
  }
}
var SHELL_TOOLS = /* @__PURE__ */ new Set(["Bash", "PowerShell"]);
var PLAN_SKELETON = /^plan-skeleton(\.[cm]?[jt]s)?$/i;
var CHANGE_DIR = /^(cd|chdir|pushd|popd|set-location|sl|push-location|pop-location)$/i;
var isAbsPath = (p) => /^(?:[A-Za-z]:)?[\\/]/.test(p);
function planSkeletonOuts(cmd, powershell = false) {
  const out = [];
  const text = powershell ? cmd : dropHeredocBodies(cmd);
  const nested = (powershell ? /\(/ : /[(`]/).test(text);
  let dir = "";
  const under = (d, p) => d && !isAbsPath(p) ? `${d.replace(/[\\/]+$/, "")}/${p}` : p;
  for (const all of simpleCommands(text, { powershell })) {
    const words = all[0] === "builtin" || all[0] === "command" ? all.slice(1) : all;
    const head = words[0] ?? "";
    if (CHANGE_DIR.test(head)) {
      const to = /^pop/i.test(head) ? void 0 : words.slice(1).find((w) => w === "-" || !w.startsWith("-"));
      dir = nested || to === void 0 || to === "-" || /^~|\$|`/.test(to) ? null : isAbsPath(to) ? to : dir === null ? null : under(dir, to);
      continue;
    }
    if (!words.some((w) => PLAN_SKELETON.test(w.split(/[\\/]/).pop() ?? ""))) continue;
    words.forEach((w, k) => {
      const eq = /^--out=(.+)$/.exec(w);
      const target = w === "--out" ? words[k + 1] : eq?.[1];
      if (target) out.push(dir === null ? target : under(dir, target));
    });
  }
  return out;
}
function sameFile2(w, rel, cwd) {
  const c = w.path.trim().replace(/\\/g, "/");
  if (!c) return false;
  const want = path19.resolve(cwd, rel).replace(/\\/g, "/");
  if (/^[A-Za-z]:\//.test(c) && !/^[A-Za-z]:\//.test(want)) return path19.posix.normalize(c).toLowerCase().endsWith("/" + path19.posix.normalize(rel.replace(/\\/g, "/")).toLowerCase());
  const got = path19.resolve(w.base || cwd, c).replace(/\\/g, "/");
  return /^[A-Za-z]:\//.test(want) ? got.toLowerCase() === want.toLowerCase() : got === want;
}

// design-to-code/verify-build.ts
var HOOK_TIMEOUT_MS = () => Number(process.env.DTWIN_HOOK_TIMEOUT_MS) || 6e4;
var STDIN_WAIT_MS = () => {
  const n = Number(process.env.DTWIN_HOOK_STDIN_WAIT_MS);
  return Number.isFinite(n) && n >= 0 && process.env.DTWIN_HOOK_STDIN_WAIT_MS !== "" ? n : 1e3;
};
var phase = "starting";
var setPhase = (p) => {
  phase = p;
};
function readHookInput2() {
  return readHookInput({
    waitMs: STDIN_WAIT_MS(),
    hardMs: Math.max(50, HOOK_TIMEOUT_MS() - 250),
    stalled: (bytes) => `timed out after ${Math.round(HOOK_TIMEOUT_MS() / 1e3)} s waiting for the hook payload on stdin (${bytes} byte(s) received, no end-of-file) \u2014 pass the plan path as an argument instead, or pipe the payload: echo '{"cwd":"\u2026"}' | ${scriptCmd("verify-build")}`
  });
}
var STALE_HOURS = 12;
function staleCutoffMs() {
  const raw = process.env.DTWIN_PLAN_STALE_HOURS;
  const h = raw === void 0 || raw === "" ? STALE_HOURS : Number(raw);
  return Number.isFinite(h) && h > 0 ? h * 3600 * 1e3 : 0;
}
function isStale2(file, now = Date.now()) {
  const cutoff = staleCutoffMs();
  if (!cutoff) return false;
  try {
    return now - fs20.statSync(file).mtimeMs > cutoff;
  } catch {
    return false;
  }
}
function findPlans(cwd) {
  return nodeArtefacts(cwd, { planDir: path20.join(cwd, PLAN_DIR) }).plans();
}
function projectRoots(cwd) {
  const home = path20.resolve(os4.homedir());
  const up = (from) => {
    const start = path20.resolve(from);
    for (let dir = start; dir === start || dir !== home; dir = path20.dirname(dir)) {
      if (listPlans(path20.join(dir, PLAN_DIR)).length) return dir;
      if (fs20.existsSync(path20.join(dir, ".git")) || path20.dirname(dir) === dir) return null;
    }
    return null;
  };
  const session = process.env.CLAUDE_PROJECT_DIR;
  const here = up(cwd), own = session ? up(session) : null;
  if (here === null) return [own ?? cwd];
  return own !== null && own !== here ? [here, own] : [here];
}
function isOpen(p, cwd) {
  return !isStale2(p.file) && planStatus(cwd).open(p.plan);
}
var anchored = (a) => !!a && typeof a === "object" && ["mapModule", "file", "symbol", "omitted"].some((k) => {
  const v = a[k];
  return typeof v === "string" && !!v.trim();
});
function anchorCoverage(plan, doc) {
  const { visible, hidden } = visibility(screenRoots(doc));
  const anchors = plan.anchors || {};
  const covered = /* @__PURE__ */ new Map();
  const isCovered = (id) => {
    const known = covered.get(id);
    if (known !== void 0) return known;
    const v = visible.get(id);
    const r = anchored(anchors[id]) || !!v && !!v.parentId && visible.has(v.parentId) && isCovered(v.parentId);
    covered.set(id, r);
    return r;
  };
  const hasAnchoredBelow = /* @__PURE__ */ new Set();
  for (const [id, v] of visible) {
    if (!anchored(anchors[id])) continue;
    let p = v.parentId;
    while (p && !hasAnchoredBelow.has(p)) {
      const pv = visible.get(p);
      if (!pv) break;
      hasAnchoredBelow.add(p);
      p = pv.parentId;
    }
  }
  const unmapped = [], wrappers = [];
  for (const [id, v] of visible) {
    if (isCovered(id)) continue;
    if (hasAnchoredBelow.has(id)) {
      wrappers.push({ id, name: v.node.name, type: v.node.type });
      continue;
    }
    const parentUnmapped = v.parentId && visible.has(v.parentId) && !isCovered(v.parentId) && !hasAnchoredBelow.has(v.parentId);
    if (!parentUnmapped) unmapped.push({ id, name: v.node.name, type: v.node.type });
  }
  const unmappedNodes = [...visible.keys()].filter((id) => !isCovered(id) && !hasAnchoredBelow.has(id)).length;
  return {
    visible: visible.size,
    unmapped,
    unmappedNodes,
    wrappers,
    hiddenAnchored: Object.keys(anchors).filter((id) => hidden.has(id)),
    unknown: Object.keys(anchors).filter((id) => !visible.has(id) && !hidden.has(id))
  };
}
var verdictOf = (row) => String(row && row.verdict || "").trim().toLowerCase();
var NO_TOKEN = /* @__PURE__ */ new Set(["missing", "none", "n/a", "na", "-", "null", "tbd"]);
var hasToken = (row) => !!row.codeToken && !NO_TOKEN.has(String(row.codeToken).trim().toLowerCase());
function loadMapKeys(cwd) {
  for (const f of [path20.join(cwd, MAP_FILE), path20.join(cwd, LEGACY_MAP_FILE)]) {
    const map = readJsonOrNull(f, isCodeConnectMap);
    if (!map) continue;
    const keys = /* @__PURE__ */ new Map();
    for (const [name, e] of Object.entries(map.components)) {
      if (e.figma.key && e.status !== "deprecated") keys.set(e.figma.key, { name, module: e.code.module });
    }
    return keys;
  }
  return /* @__PURE__ */ new Map();
}
var DEVIATION_FIELDS = ["nodeId", "field", "designed", "built", "reason"];
function deviationWarnings(plan) {
  if (plan.deviations === void 0) return [];
  const bad = [];
  plan.deviations.forEach((d, i) => {
    const miss = DEVIATION_FIELDS.filter((k) => {
      if (k === "nodeId") return !(d && (typeof d.nodeId === "string" && d.nodeId || Array.isArray(d.nodeIds) && d.nodeIds.length));
      return !(d && d[k] !== void 0 && d[k] !== null && d[k] !== "");
    });
    if (miss.length) bad.push(`#${i}${d && d.id ? ` (${d.id})` : ""}: ${miss.join(", ")}`);
  });
  return bad.length ? [`${bad.length} deviation(s) are missing fields \u2014 each needs {nodeId, field, designed, built, reason} so a reviewer can check it against the export: ${bad.slice(0, 6).join("; ")}${bad.length > 6 ? `; +${bad.length - 6} more` : ""}`] : [];
}
function validatePlanHeader(plan) {
  const missing = ["screenName", "nodeId", "route", "file"].filter((k) => plan[k] === void 0 || plan[k] === null || plan[k] === "");
  if (!missing.length) return [];
  return [
    `plan header is missing ${missing.map((k) => `\`${k}\``).join(", ")} \u2014 other skills (verify, sync-design) resolve a screen through this header, not through the free-text \`screen\` field; add ${missing.length > 1 ? "them" : "it"} so this plan is findable by node id/name/route without guessing (the plan-skeleton script writes the header; only the route is yours to fill)`
  ];
}
var isAcknowledged = (row) => typeof row.acknowledged === "string" && !!row.acknowledged.trim();
function planGraph(cwd, extra = [], plans) {
  return projectGraph(cwd, (plans ?? findPlans(cwd).plans).map((p) => p.plan.files || []), extra);
}
function profileOf(plan, cwd) {
  const t = plan.target;
  if (typeof t === "string" && t.trim()) return t.trim();
  if (t && typeof t === "object" && typeof t.profile === "string" && t.profile.trim()) return t.profile.trim();
  const doc = readJsonOrNull(path20.join(cwd, TARGET_FILE), isJsonObject);
  return doc && typeof doc.profile === "string" && doc.profile.trim() ? doc.profile.trim() : null;
}
var isWebProfile = (p) => !!p && /^web(-|$)/i.test(p);
function tagCoverageOf(plan, exp, files) {
  const anchors = plan.anchors || {};
  const vis = exp?.doc ? visibility(screenRoots(exp.doc)).visible : null;
  const ids = Object.keys(anchors).filter((id) => {
    const a = anchors[id];
    return anchored(a) && !(a && typeof a.omitted === "string" && a.omitted.trim()) && (!vis || vis.has(id));
  });
  const attribute = files.some((f) => f.text.includes("data-dt-node"));
  const untagged = attribute ? ids.filter((id) => !files.some((f) => f.text.includes(`"${id}"`) || f.text.includes(`'${id}'`) || f.text.includes("`" + id + "`"))) : ids;
  return { tagged: ids.length - untagged.length, anchored: ids.length, attribute, untagged };
}
function undeclaredColourTokens(live, g) {
  const colour = [...new Set(live.filter((r) => hasToken(r) && String(r.kind).toLowerCase() === "color").map((r) => String(r.codeToken).trim()))];
  const wanted = colour.map((t) => ({ t, props: requiredCustomProps(t) })).filter((x) => x.props.length);
  if (!wanted.length) return [];
  const scan = g.scan();
  if (scan.tailwindConfig) return [];
  const declared = declaredCustomProps([...g.files, ...scan.css]);
  const plain = wanted.map((x) => ({ t: x.t, props: x.props.filter((p) => !declared.has(p)) })).filter((x) => x.props.length);
  if (!plain.length) return [];
  const built = builtCustomProps([...g.files, ...scan.css]);
  const missing = plain.map((x) => ({ t: x.t, props: x.props.filter((p) => !built.makes(p)) })).filter((x) => x.props.length);
  if (!missing.length) return [];
  const show = missing.slice(0, 8).map((x) => `'${x.t}' (needs ${x.props.join(", ")})`).join(", ");
  const like = missing.flatMap((x) => x.props).map((p) => built.like(p)).find((b) => b !== void 0);
  return [`${missing.length} colour code token(s) are declared nowhere \u2014 not in any plan's files[] nor in a stylesheet of the project (its ${DESIGN_DIR}/ folder is not read): ${show}${missing.length > 8 ? `, +${missing.length - 8} more` : ""} \u2014 a utility or variable with no definition renders nothing; add the alias to the theme (e.g. in the @theme block the tokens script writes)` + (like ? `. ${like.rel} puts names together (\`${like.name}\`), and nothing this check can read there gives ${missing.length === 1 ? "this one" : "these"}: if the compiled CSS has the name, there is nothing to add` : "")];
}
var STYLE_FIELDS = /* @__PURE__ */ new Set([
  "effects",
  "shadow",
  "fill",
  "fills",
  "stroke",
  "strokes",
  "radius",
  "cornerradius",
  "opacity",
  "padding",
  "gap",
  "font",
  "typography",
  "color",
  "background",
  "border",
  "blur",
  "size",
  "width",
  "height",
  "fontsize",
  "fontweight",
  "lineheight",
  "letterspacing",
  "borderradius",
  "borderwidth",
  "textalign",
  "textcase"
]);
function deviationConflicts(plan) {
  const out = [];
  const anchors = plan.anchors || {};
  (plan.deviations || []).forEach((d, i) => {
    if (!d) return;
    const field2 = typeof d.field === "string" ? d.field.trim().toLowerCase().split(/[.[\]\s/]+/).filter(Boolean).pop() ?? "" : "";
    if (STYLE_FIELDS.has(field2)) return;
    const built = d.built;
    const omitted = built === null || built === false || typeof built === "string" && /^(omitted|not built|not rendered|removed)/i.test(built.trim());
    if (!omitted) return;
    const ids = [...typeof d.nodeId === "string" && d.nodeId ? [d.nodeId] : [], ...Array.isArray(d.nodeIds) ? d.nodeIds : []];
    for (const id of ids) {
      const comp2 = (plan.components || []).find((c) => c.nodeId === id && verdictOf(c) === "reused");
      const a = anchors[id];
      const mod = a && typeof a.mapModule === "string" && a.mapModule.trim() ? a.mapModule : null;
      if (!comp2 && !mod) continue;
      const says = [comp2 ? `components[] marks '${comp2.name}' "reused"${comp2.mapModule ? ` from ${comp2.mapModule}` : ""}` : null, mod ? `anchors["${id}"] maps it to ${mod}` : null].filter(Boolean).join(" and ");
      out.push(`deviation #${i}${d.id ? ` (${d.id})` : ""} says node ${id} was not built, but ${says} \u2014 one of them is wrong: if it was left out, anchor it as {"omitted": "<why>"} and drop the reuse claim; if it was built, correct the deviation`);
    }
  });
  return out;
}
function checkPlan({ plan, file }, cwd, opts) {
  const o = opts || {};
  const blocking = [], warnings = [];
  const listed3 = plan.files || [];
  const absent = listed3.filter((f) => !fs20.existsSync(path20.join(cwd, f)));
  if (!listed3.length) warnings.push("`files` is empty \u2014 list every file this build created or changed; the literal and import checks only read the files named there, so nothing was checked");
  if (absent.length) warnings.push(`file(s) listed in \`files\` not found on disk: ${absent.join(", ")} \u2014 fix the path(s) (relative to the project root) or remove entries for files that were not written`);
  let built = null;
  const graph = () => built || (built = o.graph ? o.graph() : planGraph(cwd, listed3));
  const g = graph();
  const isFileNow = (rel) => {
    try {
      return fs20.statSync(path20.join(cwd, rel)).isFile();
    } catch {
      return false;
    }
  };
  const byFile = listed3.filter(isFileNow).map((rel) => g.cached(rel) !== void 0 && g.byRel.get(rel) || { rel, text: fs20.readFileSync(path20.join(cwd, rel), "utf8") });
  const code = codeOf(byFile);
  const source = code.map((f) => f.text).join("\n");
  const allowed = new Set((plan.allowedLiterals || []).filter((a) => a && a.reason && a.value !== void 0).map((a) => String(a.value).toLowerCase()));
  const allowedFiles = (plan.allowedLiterals || []).filter((a) => a && a.reason && a.file).map((a) => String(a.file));
  const isAllowed = (row, literal) => allowed.has(String(row.value).toLowerCase()) || allowed.has(String(literal).toLowerCase());
  const uses = (literal, codeTokens) => literalUses(code, literal, codeTokens, allowedFiles);
  const definedOnly = (literal, codeTokens) => {
    const u = uses(literal, codeTokens);
    return u.found && !u.usedIn.length;
  };
  const tokens = plan.tokens || [];
  const live = tokens.filter((r) => verdictOf(r) !== "hidden-only");
  const colourTokensOf = (key) => [...new Set(live.filter((r) => hasToken(r) && String(r.kind).toLowerCase() === "color" && colorKey(r.value) === key).map((r) => String(r.codeToken)))];
  const dimTokensOf = (n) => [...new Set(live.filter((r) => hasToken(r) && String(r.kind).toLowerCase() !== "color" && parseFloat(String(r.value)) === n).map((r) => String(r.codeToken)))];
  const undecided = live.filter((row) => (verdictOf(row) === "missing" || !hasToken(row)) && !row.decision);
  if (undecided.length) {
    const show = undecided.slice(0, 8).map((row) => `${row.figmaName ? `'${row.figmaName}' ` : ""}${String(row.value)} (${row.kind})`).join(", ");
    warnings.push(`${undecided.length} token row(s) have no token and no recorded decision: ${show}${undecided.length > 8 ? `, +${undecided.length - 8} more` : ""} \u2014 fill codeToken, or say what you did about it in \`decision\` (a one-off literal is a legitimate answer; say so)`);
  }
  for (const row of live) if (row.acknowledged !== void 0 && !isAcknowledged(row))
    warnings.push(`token row '${row.figmaName || String(row.value)}' has an empty \`acknowledged\` \u2014 say why the shared code token is right, or remove the field`);
  const byCodeToken = /* @__PURE__ */ new Map();
  for (const row of live) {
    if (!hasToken(row) || !row.figmaName || isAcknowledged(row)) continue;
    const c = String(row.codeToken).trim();
    const names = byCodeToken.get(c) || /* @__PURE__ */ new Map();
    if (!names.has(row.figmaName)) names.set(row.figmaName, row.value);
    byCodeToken.set(c, names);
  }
  for (const [c, names] of byCodeToken) {
    if (names.size < 2) continue;
    const l = [...names].map(([n, v]) => `'${n}' (${String(v)})`).join(" and ");
    warnings.push(`code token '${c}' is mapped from ${names.size} DIFFERENT Figma tokens \u2014 ${l}. They may share a value in the exported mode, but they are separate tokens and will diverge in another mode/theme; give each its own code token named after its own Figma name (or, if sharing is deliberate, add "acknowledged": "<why>" to the row that shares it)`);
  }
  const colors = colorUses(code, colourTokensOf, allowedFiles);
  const colourHits = /* @__PURE__ */ new Map();
  for (const row of live) {
    if (!hasToken(row) || String(row.kind).toLowerCase() !== "color") continue;
    const h = colorKey(row.value);
    for (const [lit, where] of h && colors.get(h) || []) {
      if (isAllowed(row, lit)) continue;
      const e = getOrInit(colourHits, lit, () => ({ value: row.value, tokens: [], where }));
      if (!e.tokens.includes(row.codeToken)) e.tokens.push(row.codeToken);
    }
  }
  for (const [lit, e] of colourHits) {
    blocking.push(`raw colour ${lit} in ${e.where.join(", ")}, but the plan resolved ${String(e.value)} to token ${e.tokens.map((t) => `'${t}'`).join(" / ")} \u2014 use the token, not the literal (comments, prose strings and non-source files such as .svg are not scanned). A value that must stay literal goes in allowedLiterals as {"value": "${lit}", "reason": "\u2026"}, matched on the exact value string, or name the file that defines the tokens: {"file": "\u2026", "reason": "\u2026"}`);
  }
  const dims = arbitraryPx(source);
  for (const row of live) {
    if (!hasToken(row) || String(row.kind).toLowerCase() === "color") continue;
    const n = parseFloat(String(row.value));
    const hits = Number.isFinite(n) ? dims.get(n) || [] : [];
    const hit = hits.find((e) => kindsCompatible(e.utility, row.kind) && !isAllowed(row, e.literal) && !definedOnly(e.literal, dimTokensOf(n)));
    if (hit) warnings.push(`arbitrary value ${hit.utility ? `${hit.utility}-${hit.literal}` : hit.literal} in built code, but the plan resolved ${String(row.value)} (${row.kind}) to token '${String(row.codeToken)}' \u2014 use the token (or add it to allowedLiterals with a reason)`);
  }
  const sharedByFile = () => graph().files.filter((f) => !listed3.includes(f.rel));
  let reach = null;
  const reachable = () => reach || (reach = graph().reachable(listed3));
  const mapped = loadMapKeys(cwd);
  const seenModule = /* @__PURE__ */ new Set();
  for (const row of plan.components || []) {
    const verdict = verdictOf(row);
    if (verdict === "reused" && row.mapModule && !seenModule.has(row.mapModule)) {
      seenModule.add(row.mapModule);
      if (!moduleImported(row.mapModule, byFile, cwd) && !moduleImported(row.mapModule, reachable(), cwd))
        warnings.push(`component '${row.name}' is "reused" from ${row.mapModule}, but no file in files[] imports that module (neither this plan's files, nor a plan file they import, nor one that renders them \u2014 an app shell \u2014 or its direct imports; compared by resolved path / path suffix, so '../../components/X' and '@/components/X' both count) \u2014 was it regenerated instead of reused? If it is rendered by a shared layout above this screen (e.g. an app shell), list that layout file in this plan's files[] too`);
    }
    const mappedTo = verdict === "new" && row.key ? mapped.get(row.key) : void 0;
    if (mappedTo) {
      warnings.push(`component '${row.name}' is marked "new" in the plan, but its Figma key is mapped to ${mappedTo.module} in codeconnect.local.json \u2014 reuse the existing component`);
    }
    if (verdict === "missing") warnings.push(`component '${row.name}' has no recorded reuse/new decision`);
  }
  const exp = o.export === void 0 ? locateExport(plan, file, cwd) : o.export;
  if (!exp) {
    warnings.push(`could not find this plan's screen export (no \`file\`/\`nodeId\` header, and no node id in its name) \u2014 the anchor check did not run; the plan-skeleton script writes the header`);
  } else if (exp.doc === null) {
    const missing = missingExport(exp, cwd);
    if (missing) warnings.push(`${staleText("", { kind: "export-missing", ...missing })}; the anchor check did not run`);
  } else {
    if (exp.staleFile) {
      const now = path20.relative(cwd, exp.file).split(path20.sep).join("/");
      warnings.push(`plan.file names ${exp.staleFile}; the index files node ${String(exp.nodeId)} under ${now} \u2014 read ${now}; re-run plan-skeleton --out to refresh the header`);
    }
    const cov = anchorCoverage(plan, exp.doc);
    if (cov.unmapped.length) {
      const show = cov.unmapped.slice(0, 10).map((u) => `${u.id} '${String(u.name).trim()}' (${u.type})`).join(", ");
      blocking.push(`${cov.unmappedNodes} visible design node(s) have no anchor in the plan \u2014 neither they nor any ancestor map to code. Top of each unmapped subtree: ${show}${cov.unmapped.length > 10 ? `, +${cov.unmapped.length - 10} more` : ""}. Add anchors["<id>"] = {"mapModule": "<the file that renders it>"} on the subtree's top (children inherit it), or {"omitted": "<why it is not built>"} \u2014 the plan-skeleton script lists every visible node`);
    }
    if (cov.wrappers.length) warnings.push(`${cov.wrappers.length} visible container(s) have anchored children but no anchor of their own (e.g. ${cov.wrappers.slice(0, 3).map((w) => `${w.id} '${String(w.name).trim()}'`).join(", ")}) \u2014 anchor the frame to the screen component so sync-design can place a change to it`);
    if (cov.hiddenAnchored.length) warnings.push(`${cov.hiddenAnchored.length} anchor(s) point at HIDDEN nodes (${cov.hiddenAnchored.slice(0, 4).join(", ")}${cov.hiddenAnchored.length > 4 ? ", \u2026" : ""}) \u2014 hidden layers are not built; remove them`);
    if (cov.unknown.length) warnings.push(`${cov.unknown.length} anchor(s) name node ids that are not on this frame (${cov.unknown.slice(0, 4).join(", ")}${cov.unknown.length > 4 ? ", \u2026" : ""}) \u2014 e.g. a shared shell tagged with another frame's instance ids; anchor THIS frame's ids`);
  }
  let tagCoverage;
  if (isWebProfile(profileOf(plan, cwd))) {
    const optOut = plan.tagging;
    const reason = optOut && optOut.off === true && typeof optOut.reason === "string" ? optOut.reason.trim() : "";
    if (optOut && optOut.off === true && !reason) warnings.push("`tagging.off` is set with no `reason` \u2014 the opt-out is ignored until it says why this project cannot carry data-dt-node tags");
    if (!reason && listed3.length) {
      const tagged = tagCoverageOf(plan, exp, [...code, ...codeOf(sharedByFile())]);
      if (tagged.anchored > 0) {
        tagCoverage = { tagged: tagged.tagged, anchored: tagged.anchored };
        const pct = Math.round(100 * tagged.tagged / tagged.anchored);
        const how = 'tag every element that implements a design node one-to-one with data-dt-node="<node id>" (an id from a lookup table counts: the id string only has to appear in a listed file), so the verify step measures the right element instead of guessing';
        if (!tagged.attribute) blocking.push(`web build with no data-dt-node tags: none of the files in any plan's files[] carries the attribute, so 0 of ${tagged.anchored} anchored visible node(s) can be measured \u2014 ${how}. A project that genuinely cannot tag records "tagging": {"off": true, "reason": "\u2026"} in the plan`);
        else if (tagged.tagged * 2 < tagged.anchored) warnings.push(`data-dt-node tag coverage is ${tagged.tagged}/${tagged.anchored} anchored visible node(s) (${pct}%), below 50% \u2014 ${how}${tagged.untagged.length ? `; untagged e.g. ${tagged.untagged.slice(0, 5).join(", ")}` : ""}`);
      }
    }
  }
  warnings.push(...undeclaredColourTokens(live, graph()));
  blocking.push(...recordedEdits(plan, cwd));
  const reports = o.reports || locateReports(plan, file, cwd, exp);
  const evidence = verificationEvidence(plan, reports, { cwd, planFile: file });
  warnings.push(...evidence.shapeWarnings());
  warnings.push(...evidence.behaviourWarnings());
  warnings.push(...legacySetWarnings(plan, file, reports));
  warnings.push(...deviationWarnings(plan));
  warnings.push(...deviationConflicts(plan));
  warnings.push(...validatePlanHeader(plan));
  warnings.push(...auditGateWarnings(plan, cwd, exp, file));
  return { blocking: [...new Set(blocking)], warnings: [...new Set(warnings)], ...tagCoverage ? { tagCoverage } : {} };
}
function auditGateWarnings(plan, cwd, exp, planFile) {
  const screen = { nodeId: planNode(plan, planFile), screenFile: plan.file ? path20.resolve(cwd, plan.file) : null, screenName: plan.screenName || exp && exp.layerName || null };
  const v = judgeGate(screenAudit(cwd, screen), plan.auditGate);
  if (v.status === "clear") return [];
  if (v.status === "unchecked") return [`${v.auditFile} ${v.error} \u2014 the audit gate was NOT checked; re-run the audit script for this screen`];
  if (v.status === "ungated") {
    return [`${v.auditFile} is Blocked (${v.blockers.length} blocker(s): ${v.blockers.join(", ")}) and this plan has no \`auditGate\` \u2014 either resolve the blocker(s) or record {auditGate:{auditFile,verdict,overridden:[...],reason,decidedBy,decidedAt}} naming which one(s) were acknowledged and why`];
  }
  const out = [];
  if (v.status === "uncovered") out.push(`${v.auditFile} has ${v.uncovered.length} blocker(s) not listed in this plan's auditGate.overridden: ${v.uncovered.join(", ")} \u2014 either resolve them or add them with a reason`);
  else if (v.status === "unreasoned") out.push(`this plan's auditGate overrides ${v.overridden} blocker(s) but gives no \`reason\` \u2014 say why it is safe to build past ${v.auditFile}`);
  const { via, stale } = v.legacy;
  if (via.length || stale.length) {
    const parts = [...via.map((x) => `${x.old} \u2192 ${x.id}`), ...stale.length ? [`no current blocker: ${stale.map((e) => `${e} (drop it)`).join(", ")}`] : []];
    out.push(`${v.auditFile}: this plan's auditGate.overridden still names blockers by the old positional id \u2014 a position shifts when an earlier blocker is fixed or a new one appears, so an old id can silently cover a different blocker. ${via.length ? "Replace each with its stable id and check it is the blocker you meant" : "None of them covers a current blocker \u2014 if one was meant for a blocker listed as not overridden, write that blocker's stable id instead"}: ${parts.join("; ")}`);
  }
  return out;
}
function legacySetWarnings(plan, planFile, reports) {
  const nodeId = planNode(plan, planFile);
  return reports.flatMap((r) => {
    const set = setBaseOf(path20.posix.basename(r.rel), "report") ?? path20.posix.basename(r.rel);
    return parseSetName(set) === null ? [`legacy-named verify set ${set} for ${nodeId ? `node ${nodeId}` : "this plan's screen"} \u2014 run verify-screen --migrate`] : [];
  });
}
var USAGE = [
  `usage: ${scriptCmd("verify-build")}                     (Stop hook: reads the hook JSON from stdin when stdin is not a terminal)`,
  `       ${scriptCmd("verify-build")} <plan.json>\u2026        check these plans now (no stdin read)`,
  `       ${scriptCmd("verify-build")} --status [<plan.json>\u2026] [--json]   print each plan's computed status (all of design/plan/ by default); never writes`,
  "",
  "Blocks (exit 2) on: a raw colour the plan resolved to a token, in a source file of files[] (comments,",
  "prose strings and .svg/.json/non-source files are not scanned); a visible design node with no anchor",
  "(itself or an ancestor) in anchors{}; on web profiles, no data-dt-node tag in any plan's files[]",
  '(opt out: "tagging": {"off": true, "reason": "\u2026"}); and a hand edit of verification.recorded, the block',
  "verify-screen --compare --record-plan writes whole (a key it does not write, a value of the wrong kind, or a",
  "verdict, count, mode, delta, \u2026 the report it names \u2014 same sha256 \u2014 does not say; re-run --compare --record-plan",
  "or restore the block; residuals go in deviations[]). Everything else is a warning (exit 0). Beside a recorded",
  "block, the keys it holds at verification's top level (mode, artifacts, deltas, a11y, \u2026) and a hand",
  "headline/verdict are ignored.",
  'A Claude Code hook payload (it has hook_event_name) gets a block as {"decision":"block","reason":\u2026} on stdout',
  "and exit 0 instead \u2014 a native exit 2 under PowerShell reaches Claude Code as 1, which would not block.",
  "Hook mode checks the plans the stopping agent's own tool calls wrote (Write/Edit, plan-skeleton --out) and the",
  "plan that alone lists a file it wrote (Write/Edit); an agent that claims none checks nothing. A screen-builder's",
  "SubagentStop that claims none blocks once instead, naming the open plans: the builder runs verify-build <plan.json>",
  "on the plan it built and names it in its report (or says it built none); its next stop (stop_hook_active) passes,",
  "as does a builder whose transcript already holds that request or holds no tool call. A plan the agent wrote that",
  "cannot be read blocks (another unreadable plan is a warning, and so is one whose raw JSON says status abandoned or awaiting-user).",
  "Never writes plan.status: it records verification.hook {result, planHash, files:{path: sha256}}, and",
  "--status computes the status from that, the file hashes, and design/verify/<\u2026>.report.json. First match wins:",
  "  1. abandoned | awaiting-user  set by a person in plan.status; nothing else is evaluated",
  "  2. failed       a verify-report@2 for this screen says fail (never hidden behind the hook's state)",
  "  3. pending      the hook has not checked this version of the plan (no hook record, or the plan changed since)",
  "  4. blocked      the Stop hook's last check blocked, or it passed and verification.recorded was edited by hand",
  "                  since (its next check blocks on that)",
  "  5. stale        a file in files[] or a module anchors/components map changed (by content) since the hook passed",
  "  6. unverified | static-only | verified | verified-with-deviations   what the report says: verified",
  "     only for an @2 'pass' that measured this design, these files and the plan's current waivers[]/",
  "     descopes[], by content hash (no report / a pre-@2 report / other design, code or waivers ->",
  "     unverified); verified-with-deviations when every report passes and >=1 says 'pass-with-deviations'.",
  `     A stored "verified" is ignored. waivers[]/descopes[] and verification{} are not part of the hook's`,
  "     planHash (a hook record with the older formula, which hashed verification, is still accepted); a hand",
  "     edit of verification.recorded reopens the plan all the same.",
  "Every non-verified status carries a non-empty why: the hook's state AND what the report says (a",
  "report too old to trust is named with its schema). --json prints {plan, status, why, reasons, reports}."
].join("\n");
function checkAndRecord(p, cwd, graph, locate) {
  const exp = locateExport(p.plan, p.file, cwd, locate);
  const reports = locateReports(p.plan, p.file, cwd, exp, locate);
  setPhase(`checking ${path20.basename(p.file)}`);
  const { blocking, warnings, tagCoverage } = checkPlan(p, cwd, { export: exp, reports, ...graph ? { graph } : {} });
  const plan = p.plan;
  const cleared = storedComputed(plan);
  if (cleared) delete plan.status;
  if (!plan.verification) plan.verification = {};
  setPhase(`hashing files[] of ${path20.basename(p.file)}`);
  const cached = graph ? graph().cached : void 0;
  const hook = {
    result: blocking.length ? "blocked" : "pass",
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    blocking,
    warnings: warnings.length,
    planHash: planHash(plan),
    files: planStatus(cwd, { cached }).codeHashes(plan),
    ...tagCoverage ? { tagCoverage } : {}
  };
  plan.verification.hook = hook;
  const was = {};
  let recorded = plan;
  try {
    updatePlan(p.file, (raw) => {
      if (raw === null) throw new Error("it no longer exists");
      const fresh = parsePlanText(raw, p.file);
      try {
        const s = fs20.statSync(p.file);
        was.times = [s.atime, s.mtime];
      } catch {
        delete was.times;
      }
      if (storedComputed(fresh) !== null) delete fresh.status;
      fresh.verification = { ...fresh.verification, hook };
      recorded = fresh;
      return fresh;
    }, { afterWrite: () => {
      if (was.times) try {
        fs20.utimesSync(p.file, was.times[0], was.times[1]);
      } catch {
      }
    } });
  } catch (e) {
    const v = { ...plan.verification };
    delete v.hook;
    recorded = { ...plan, verification: v };
    warnings.push(`the hook record was not written into ${path20.basename(p.file)} (${errMsg(e)}) \u2014 the plan stays pending until a check is recorded`);
  }
  if (graph) graph().rewrote(p.file);
  const st = planStatus(cwd, { cached }).status(recorded, { planFile: p.file, export: exp, reports });
  return { blocking, warnings, cleared, status: st };
}
async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const OPTIONS = { status: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } };
  const { values: flags, positionals: planArgs } = cliParse("verify-build", argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: true }));
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  const statusMode = !!flags.status, json = !!flags.json;
  if (statusMode) {
    setPhase("computing plan status");
    const found = planArgs.length ? planArgs.map((f) => readPlan(path20.resolve(f))) : null;
    const { plans, bad } = found ? { plans: found.filter(isPlanFile), bad: found.filter((p) => !isPlanFile(p)) } : findPlans(projectRoots(process.cwd())[0]);
    const show = (f) => {
      const r = path20.relative(process.cwd(), f);
      return r.startsWith("..") ? f : r;
    };
    for (const b of bad) {
      const closed = closedStatusOf(b);
      console.error(closed ? `verify-build: ${show(b.file)} is "${closed}" \u2014 skipped (the file ${b.error})` : `verify-build: cannot read plan ${b.file}: ${b.error}`);
    }
    const locate2 = locateCache();
    const rows = plans.map((p) => {
      const st = planStatus(rootOfPlan(p.file), { locate: locate2 }).status(p.plan, { planFile: p.file });
      const skipped = planCodeSkippedNote(p.plan, rootOfPlan(p.file));
      return Object.assign({ plan: show(p.file) }, st, skipped ? { reasons: [...st.reasons, `note: ${skipped}`] } : {});
    });
    if (json) console.log(JSON.stringify(rows.map((r) => ({ plan: r.plan, status: r.status, why: r.reasons.join(" \xB7 ") || null, reasons: r.reasons, reports: r.reports.map((x) => ({ file: x.rel, verdict: x.verdict, matchedBy: x.matchedBy })) })), null, 2));
    else for (const r of rows) console.log(`${r.plan}: ${r.status}${r.reasons.length ? "\n  - " + r.reasons.join("\n  - ") : ""}`);
    if (!plans.length) console.error("verify-build: no plans found (design/plan/*.json)");
    return 0;
  }
  let input = {};
  let targets;
  if (planArgs.length) {
    const read2 = planArgs.map((f) => readPlan(path20.resolve(f)));
    const bad = read2.filter((p) => !isPlanFile(p));
    if (bad.length) {
      console.error(`verify-build: cannot read plan(s): ${bad.map((b) => `${path20.relative(process.cwd(), b.file) || b.file} (${b.error})`).join(", ")}`);
      return 1;
    }
    targets = read2.filter(isPlanFile);
  } else {
    setPhase("reading the hook payload on stdin");
    const r = await readHookInput2();
    if (r.error) {
      console.error(`verify-build: ${r.error}`);
      return 1;
    }
    input = r.payload || {};
    if (input.stop_hook_active) return 0;
  }
  const asDecision = typeof input.hook_event_name === "string";
  const thenAsk = input.hook_event_name === "SubagentStop" ? "then put the question in your report to the session that delegated this build" : "then ask the user";
  const said = [];
  const say = (s) => {
    console.error(s);
    said.push(s);
  };
  const all = [];
  const blockedOut = [];
  let checkBlocked = false;
  let hookCwd = null, hookPlans;
  if (targets) {
    for (const p of targets) {
      const cwd = rootOfPlan(p.file);
      const life = lifecycleOf(p.plan);
      if (life !== "pending") {
        console.error(`verify-build: ${path20.basename(p.file)} is "${life}" \u2014 not checked`);
        continue;
      }
      all.push({ p, cwd });
    }
  } else {
    const shellCwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
    const show = (f) => path20.relative(shellCwd, f);
    setPhase("finding open plans in design/plan/");
    const look = (cwd2) => {
      const { plans: plans2, bad: bad2 } = findPlans(cwd2);
      const open2 = plans2.filter((p) => isOpen(p, cwd2));
      return { cwd: cwd2, plans: plans2, bad: bad2, open: open2, claim: sessionClaim({ payload: input, cwd: cwd2, open: open2, all: plans2, bad: bad2 }) };
    };
    const [first, ...others] = projectRoots(shellCwd);
    let at = look(first);
    const claims = (x) => x.claim.kind === "claimed" && x.claim.plans.length + x.claim.unreadable.length > 0;
    if (at.claim.kind !== "unscoped" && !claims(at)) at = others.map(look).find(claims) ?? at;
    const { cwd, plans, bad, open, claim: claim2 } = at;
    hookCwd = cwd;
    hookPlans = plans;
    const unreadable = claim2.kind === "claimed" ? claim2.unreadable : [];
    const fixIt = `fix it (${scriptCmd("plan-skeleton")} rewrites the skeleton fields and keeps what you filled)`;
    for (const b of bad) if (!unreadable.includes(b)) say(`verify-build: warning: ${show(b.file)} ${b.error} \u2014 it was NOT checked; ${fixIt}`);
    for (const b of unreadable) {
      const rel = show(b.file);
      blockedOut.push(`# ${path20.basename(b.file)}`, `  - ${rel} ${b.error} \u2014 you wrote this plan and it cannot be read, so it was NOT checked; ${fixIt}, then run ${scriptCmd("verify-build")} ${rel}. A plan you will not finish: set "status" to "abandoned" (or "awaiting-user", for a build paused on a question for the user, ${thenAsk}) in the file, which must be valid JSON, or move it out of design/plan/`);
    }
    if (claim2.kind === "none") {
      console.error(`verify-build: this session claimed no plan under design/plan/ (no Write/Edit or plan-skeleton --out of one, no Write/Edit of a file only one plan lists) \u2014 nothing checked (${open.length} open plan(s) belong to other sessions; check one by hand with ${scriptCmd("verify-build")} <plan.json>)`);
      if (claim2.sendBack) {
        const names = open.map((p) => show(p.file).replace(/\\/g, "/"));
        console.log(JSON.stringify({ decision: "block", reason: `verify-build: you (${String(input.agent_type)}) ${NO_CLAIM_MARK}. Open plan(s): ${names.slice(0, 6).join(", ")}${names.length > 6 ? `, +${names.length - 6} more` : ""}. A builder's plan is the one it writes with Write/Edit or creates with plan-skeleton --out (or the one plan listing a file it writes with Write/Edit); shell edits (sed, cp, a redirect) are not read. Before you stop: if you built one of these plans, run ${scriptCmd("verify-build")} <that plan.json>, fix what it blocks on, and name the plan and its result in your report; if you built none of them, say so in your report. This is asked once: your next stop is not checked again.` }));
      }
      return 0;
    }
    for (const p of claim2.plans) all.push({ p, cwd });
  }
  const lines = [];
  const warned = /* @__PURE__ */ new Map();
  const graphs = /* @__PURE__ */ new Map();
  const locate = locateCache();
  for (const { p, cwd } of all) {
    const res = checkAndRecord(p, cwd, () => getOrInit(graphs, cwd, () => planGraph(cwd, [], cwd === hookCwd ? hookPlans : void 0)), locate);
    const name = path20.basename(p.file);
    if (res.cleared) say(`verify-build: ${name}: removed the stored "status": "${res.cleared}" \u2014 status is computed now (${scriptCmd("verify-build")} --status), never stored`);
    for (const w of res.warnings) getOrInit(warned, w, () => []).push(name);
    if (res.blocking.length) {
      checkBlocked = true;
      blockedOut.push(`# ${name}`, ...res.blocking.map((m) => `  - ${m}`));
    }
    const why = res.blocking.length ? "see below" : res.status.reasons[res.status.reasons.length - 1];
    lines.push(`verify-build: ${name}: hook ${res.blocking.length ? "BLOCKED" : "passed"} \xB7 computed status: ${res.status.status}${why ? ` \u2014 ${why}` : ""}`);
  }
  for (const [w, names] of warned) say(`verify-build: warning (${names.join(", ")}): ${w}`);
  for (const l of lines) say(l);
  if (blockedOut.length) {
    say("\nverify-build: build-screen check failed \u2014 do not report this screen as done until these are resolved");
    if (checkBlocked) say(`(a plan that will not be finished: set its status to "abandoned", or move it out of design/plan/; a build paused on a question for the user: "awaiting-user", ${thenAsk}):
`);
    else say("");
    say(blockedOut.join("\n"));
    if (!asDecision) return 2;
    console.log(JSON.stringify({ decision: "block", reason: said.join("\n") }));
  }
  return 0;
}
if (import.meta.main) {
  const watchdog = setTimeout(() => {
    console.error(`verify-build: gave up after ${Math.round(HOOK_TIMEOUT_MS() / 1e3)} s while ${phase} \u2014 nothing was blocked; re-run \`${scriptCmd("verify-build")} <plan.json>\` to check the plan directly`);
    exitFlushed(1);
  }, HOOK_TIMEOUT_MS());
  watchdog.unref();
  runCli(main, { name: "verify-build" });
}
export {
  anchorCoverage,
  auditGateWarnings,
  checkPlan,
  deviationConflicts,
  deviationWarnings,
  isStale2 as isStale,
  legacySetWarnings,
  main,
  validatePlanHeader
};

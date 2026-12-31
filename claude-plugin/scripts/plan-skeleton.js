// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/plan-skeleton.ts
import fs13 from "node:fs";
import path12 from "node:path";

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
  (function go(node, parentHidden, path13, ancestors, under, beneath) {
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
      path: path13,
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
    for (const [i, kid] of kids.entries()) go(kid, hidden, (path13 ? path13 + " > " : "") + pathOf(kid, i), chain, inside2, memo(() => beneathOf(node, kids, i)));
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

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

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

// design-to-code/audit-gate.ts
import fs8 from "node:fs";
import path8 from "node:path";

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
function parsePlan(x) {
  return isPlan(x) ? { plan: x } : { error: planProblem(x) || "is not a plan" };
}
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

// bridge/src/read-json.ts
import fs from "node:fs";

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
    buf = fs.readFileSync(file);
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

// design-to-code/node-artefacts.ts
import fs7 from "node:fs";
import path7 from "node:path";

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
import fs2 from "node:fs";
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
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
function findMapFile(cwd) {
  const modern = path.join(cwd, MAP_FILE);
  if (fs2.existsSync(modern)) return { file: modern, rel: MAP_FILE, legacy: false };
  const legacy2 = path.join(cwd, LEGACY_MAP_FILE);
  if (fs2.existsSync(legacy2)) return { file: legacy2, rel: LEGACY_MAP_FILE, legacy: true };
  return { file: modern, rel: MAP_FILE, legacy: false, missing: true };
}
function listPlans(dir) {
  if (!fs2.existsSync(dir)) return [];
  return fs2.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
}

// design-to-code/verify-sets.ts
import fs6 from "node:fs";
import path6 from "node:path";

// design-to-code/verify-status.ts
import path5 from "node:path";
import fs5 from "node:fs";

// design-to-code/run-cache.ts
import fs4 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";

// bridge/src/hash.ts
import crypto from "node:crypto";
var sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

// bridge/src/file-lock.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import os from "node:os";
import path2 from "node:path";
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
    return fs3.readlinkSync("/proc/self/ns/pid");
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
    return fs3.readFileSync(file, "utf8");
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
      return ageOf(fs3.statSync(file).mtimeMs) > Math.min(staleMs, UNWRITTEN_STALE_MS);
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
  const fd = fs3.openSync(file, "wx");
  const mine = stampOf(token);
  try {
    fs3.writeSync(fd, mine);
  } catch (e) {
    fs3.closeSync(fd);
    fs3.rmSync(file, { force: true });
    throw e;
  }
  fs3.closeSync(fd);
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
      fs3.unlinkSync(guard);
    } catch {
    }
    return false;
  }
  if (mine === null) return false;
  try {
    if (read(lockFile) !== seen || !isStale(lockFile, seen, staleMs, liveStaleMs)) return false;
    if (read(guard) !== mine) return false;
    try {
      fs3.unlinkSync(lockFile);
    } catch (e) {
      if (errCode(e) === "ENOENT") return false;
      throw e;
    }
    return true;
  } finally {
    if (read(guard) === mine) try {
      fs3.rmSync(guard, { force: true });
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
  fs3.mkdirSync(path2.dirname(path2.resolve(lockFile)), { recursive: true });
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
            fs3.rmSync(lockFile, { force: true });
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
    return fs4.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
var exists = (p) => fs4.existsSync(p);
function realpath(p) {
  if (typeof fs4.realpathSync.native === "function") {
    try {
      return fs4.realpathSync.native(p);
    } catch {
    }
  }
  return fs4.realpathSync(p);
}
function canonical(p) {
  const abs = path3.resolve(p);
  try {
    return realpath(abs);
  } catch {
    const parent = path3.dirname(abs);
    return parent === abs ? abs : path3.join(canonical(parent), path3.basename(abs));
  }
}
var hasPnp = (d) => exists(path3.join(d, ".pnp.cjs")) || exists(path3.join(d, ".pnp.js"));
function isWorkspaceRoot(d) {
  if (exists(path3.join(d, "pnpm-workspace.yaml"))) return true;
  const r = readJson(path3.join(d, "package.json"), anyJson);
  return "doc" in r && isJsonObject(r.doc) && r.doc.workspaces !== void 0;
}
function installRootOf(dir) {
  let P = null;
  for (let d = dir; ; d = path3.dirname(d)) {
    if (exists(path3.join(d, "package.json"))) {
      P = d;
      break;
    }
    if (exists(path3.join(d, ".git")) || path3.dirname(d) === d) return null;
  }
  if (isDir(path3.join(P, "node_modules"))) return P;
  let ws = null;
  for (let d = P; ; d = path3.dirname(d)) {
    if (isWorkspaceRoot(d)) {
      ws = d;
      break;
    }
    if (exists(path3.join(d, ".git")) || path3.dirname(d) === d) break;
  }
  if (ws !== null && isDir(path3.join(ws, "node_modules"))) return ws;
  if (hasPnp(P) || ws !== null && hasPnp(ws)) return null;
  return P;
}
function runCacheOf(verifyDir) {
  const v = canonical(verifyDir);
  const root = installRootOf(v);
  if (root !== null) {
    const cache = path3.join(root, ...RUN_CACHE_SEGMENTS);
    const rel = path3.relative(root, v).split(path3.sep).join("/");
    return { dir: rel === VERIFY_DIR.split(path3.sep).join("/") ? cache : path3.join(cache, "dirs", shortSha(rel)), root };
  }
  return { dir: path3.join(os2.tmpdir(), CACHE_NAME, shortSha(v)), root: v };
}
function runCacheDir(verifyDir) {
  return runCacheOf(verifyDir).dir;
}
function planLockOf(planFile) {
  const abs = canonical(planFile);
  const root = installRootOf(path3.dirname(abs));
  if (root === null) return { lockFile: lockFileOf(planFile), cache: null };
  const rel = path3.relative(root, abs).split(path3.sep).join("/");
  const dir = path3.join(root, ...RUN_CACHE_SEGMENTS);
  return { lockFile: path3.join(dir, "plan-locks", `${path3.basename(abs)}.${shortSha(rel)}.lock`), cache: { dir, root } };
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
import path4 from "node:path";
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

// design-to-code/cli-args.ts
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var shellArg = (a) => /^[\w@%+=:,./-]+$/.test(a) ? a : shellQuote(a);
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
var liveStatusFile = (base) => path5.join(runCacheDir(path5.dirname(base)), setFile(path5.basename(base), "status"));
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
  const vs = scriptCmd("verify-screen"), S = shellArg(path5.basename(base)), id = shellArg(open.runId), dir = shellArg(path5.resolve(path5.dirname(base)));
  return { waitIt: `${vs} --wait ${S} --run ${id} --dir ${dir}`, endIt: `${vs} --status ${S} --phase failed --run ${id} --dir ${dir}` };
}
function openRunSets(verifyDir) {
  let files;
  try {
    files = fs5.readdirSync(runCacheDir(verifyDir), { withFileTypes: true });
  } catch {
    return [];
  }
  return files.filter((e) => e.isFile() && setBaseOf(e.name, "status") !== null).map((e) => setBaseOf(e.name, "status") ?? e.name).filter((name) => {
    const st = readStatusFile(liveStatusFile(path5.join(verifyDir, name)));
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
var EXPECTED_SUFFIX = SET_FILE.expected;
var TRAILING_SEP = path6.sep === "\\" ? /[\\/]+$/ : /\/+$/;
var NAMING_KINDS = ["expected", "report", "measured"];
var namedBy = (f) => {
  for (const k of NAMING_KINDS) if (f.endsWith(SET_FILE[k])) return f.slice(0, -SET_FILE[k].length);
  return null;
};
function allSets(verifyDir) {
  let files;
  try {
    files = fs6.readdirSync(verifyDir);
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
  const exp = readJsonOrNull(setFile(path6.join(verifyDir, name), "expected"), isJsonObject);
  const rep = readJsonOrNull(setFile(path6.join(verifyDir, name), "report"), isJsonObject);
  return setFactsOf(exp, rep);
}
function setFactsOf(exp, rep) {
  const str = (x) => typeof x === "string" && x ? x : null;
  const e = isJsonObject(exp) ? exp : null;
  const frame = e && isJsonObject(e.frame) ? e.frame : null;
  const r = isJsonObject(rep) ? rep : null;
  return { expectedId: str(frame && frame.nodeId), expectedName: str(frame && frame.name), reportId: str(r && r.nodeId), reportScreen: str(r && r.screen) };
}
function stemHolders(verifyDir, stems, open) {
  const onDisk = new Set(verifySets(verifyDir).map((n) => parseSetName(n)?.stem));
  return stems.map((stem) => {
    const set = onDisk.has(stem) ? void 0 : open.find((n) => parseSetName(n)?.stem === stem);
    const st = set !== void 0 ? readStatusFile(liveStatusFile(path6.join(verifyDir, set))) : null;
    if (set === void 0 || st === null || st === "v1") return stem;
    return `an open run ${st.runId} under ${set} (no file of it yet; end it: ${runCommands(path6.join(verifyDir, set), st).endIt})`;
  }).join(", ");
}

// design-to-code/node-artefacts.ts
function planNode(plan, file) {
  return plan.nodeId || (file !== void 0 ? nodeIdFromStem(path7.basename(file).replace(/\.json$/i, "")) : null);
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
var slash = (p) => p.split(path7.sep).join("/");
function nodeArtefacts(root, dirs = {}) {
  const planDir = dirs.planDir ?? PLAN_DIR;
  const verifyDir = dirs.verifyDir ?? VERIFY_DIR;
  const auditDir = dirs.auditDir ?? AUDIT_DIR;
  const abs = (p) => path7.resolve(root, p);
  const spell = (dir, name) => path7.isAbsolute(dir) ? path7.join(dir, name) : slash(path7.join(dir, name));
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
      files = fs7.readdirSync(abs(auditDir)).filter((f) => f.endsWith(".json") && !f.slice(0, -5).includes(".")).sort();
    } catch {
      return [];
    }
    return files.map((f) => {
      const doc = readJsonOrNull(path7.join(abs(auditDir), f), isJsonObject);
      const ids = doc && Array.isArray(doc.nodeIds) ? doc.nodeIds.filter((x) => typeof x === "string") : [];
      return { f, stem: f.slice(0, -5), nodeIds: ids.length ? ids : null };
    });
  }
  const auditNodeIs = (r, nodeId) => r.nodeIds ? r.nodeIds.includes(nodeId) : nodeIdFromStem(r.stem) === nodeId;
  const auditNamesNode = (r) => r.nodeIds !== null || nodeIdFromStem(r.stem) !== null;
  const auditsOf = (nodeId) => auditReports().filter((r) => auditNodeIs(r, nodeId)).map((r) => spell(auditDir, r.f));
  function auditFor(nodeId, hints = {}) {
    if (!fs7.existsSync(abs(auditDir))) return null;
    if (hints.screenFile) {
      const own = path7.basename(hints.screenFile, ".json") + ".json";
      if (fs7.existsSync(path7.join(abs(auditDir), own))) return spell(auditDir, own);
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
    if (target !== void 0 && path7.basename(target) !== path7.basename(name)) return { ok: false, why: `a new plan of node ${nodeId} is named by its node: ${name}, not ${path7.basename(target)}`, holders: [], reason: "misnamed" };
    return { ok: true, name, existing: false, legacy: [] };
  }
  function claimAudit(nodeId, target) {
    const t = abs(target);
    const own = path7.basename(t, ".json");
    const held = auditsOf(nodeId).filter((f) => abs(f) !== t && !own.startsWith(path7.basename(f, ".json") + "."));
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

// design-to-code/audit-gate.ts
var crossCheckFileOf = (auditFile) => auditFile.replace(/\.json$/, ".cross.json");
function reportFindings(auditDoc) {
  const findings = auditDoc && typeof auditDoc === "object" && "findings" in auditDoc && Array.isArray(auditDoc.findings) ? auditDoc.findings : [];
  const str = (v) => typeof v === "string" && v ? v : void 0;
  return findings.filter(isJsonObject).map((f) => ({ ...ifDefined("code", str(f.code)), ...ifDefined("nodeId", str(f.nodeId)), ...ifDefined("severity", str(f.severity)), ...ifDefined("id", str(f.id)) }));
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
  const r = readJson(path8.join(cwd, rel), isAuditReport);
  if (!("doc" in r)) return { status: "unreadable", auditFile: rel, error: r.error };
  const cross = crossCheckFileOf(rel);
  return {
    status: "read",
    auditFile: rel,
    blockers: blockerIds(r.doc),
    legacyBlockers: legacyBlockerIds(reportFindings(r.doc)),
    crossCheckFile: cross !== rel && fs8.existsSync(path8.join(cwd, cross)) ? cross : null
  };
}
function gatePrefill(audit) {
  if (audit.status !== "read" || !audit.blockers.length) return null;
  return { auditFile: audit.auditFile, crossCheckFile: audit.crossCheckFile, verdict: "blocked", blockers: [...audit.blockers], overridden: [], reason: null, decidedBy: null, decidedAt: null };
}
function mergeGate(prev, fresh) {
  if (!prev || typeof prev !== "object") return fresh;
  if (!fresh) return prev;
  return { ...prev, auditFile: fresh.auditFile, crossCheckFile: fresh.crossCheckFile, blockers: fresh.blockers };
}

// bridge/src/export-reader.ts
import fs9 from "node:fs";
import path9 from "node:path";

// bridge/src/design-system-layout.ts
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
var DESIGN_SYSTEM_FILES = { TOKENS, COMPONENTS_LOCAL, COMPONENTS_LIBRARY, COMPONENTS_DIR, HYGIENE, MANIFEST };
var DESIGN_SYSTEM_FILE_NAMES = [TOKENS, ...STYLE_KINDS.map((row) => row.file), COMPONENTS_LOCAL, COMPONENTS_LIBRARY, HYGIENE, MANIFEST];

// bridge/src/export-reader.ts
var PAGES = "pages";
var INDEX = "index.json";
function resolveInside(base, rel, within = base) {
  const root = path9.resolve(within), file = path9.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path9.sep) ? file : null;
}
var inside = (root, rel) => typeof rel === "string" && rel && !path9.isAbsolute(rel) ? resolveInside(root, rel) : null;
var relOf = (root, file) => path9.relative(root, file).split(path9.sep).join("/");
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
function screenSiblingFile(screenFile, kind) {
  return screenFile.replace(/\.json$/i, "") + "." + kind + ".json";
}
var rootIndexFile = (exportRoot) => path9.join(exportRoot, PAGES, INDEX);
function pagesRootOfScreen(screenFile) {
  const pages = path9.dirname(path9.dirname(path9.resolve(screenFile)));
  return path9.basename(pages) === PAGES ? path9.dirname(pages) : null;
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
    if (f !== null && !files.includes(path9.resolve(f))) files.push(path9.resolve(f));
  };
  const ofDir = (dir) => dir && !/[\\/]/.test(dir) && dir !== ".." && dir !== "." ? path9.join(root, PAGES, dir, INDEX) : null;
  for (const pd of pageDirs) add(pd.index ? inside(root, pd.index) : ofDir(pd.dir));
  let dirs = [];
  try {
    dirs = fs9.readdirSync(path9.join(root, PAGES), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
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
        t = f === null ? -1 : fs9.statSync(f).mtimeMs;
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
    const read2 = readJson(file, isScreenDoc);
    if (!("doc" in read2)) return null;
    const doc = read2.doc;
    if (!isRecord(doc)) return null;
    const rel = path9.relative(root, path9.resolve(file)).split(path9.sep).join("/");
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
  const err = (path13, message) => errors.push({ path: path13, message });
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

// design-to-code/plan-skeleton.ts
import { parseArgs as parseArgs2 } from "node:util";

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
      const c = composed(v, raw.composed, req, next);
      return c ? { value: formatHex(c), variable: v, mode, via: [], fold: c } : none(mode);
    }
    if (raw === void 0 || !!raw && typeof raw === "object" && "composed" in raw) return none(mode);
    return { value: raw, variable: v, mode, via: [] };
  }
  function composed(owner, half, req, seen) {
    const c = isAlias(half.color) ? colourOf(walk2(target(half.color.aliasOf, owner), req, seen)) : readColour(half.color);
    const o = isAlias(half.opacity) ? readNumber(walk2(target(half.opacity.aliasOf, owner), req, seen).value) : readNumber(half.opacity);
    return c && o !== null ? { ...c, a: composeAlpha(c.a, o) } : null;
  }
  function closure(v) {
    const vars = [];
    let complete = true;
    const done = /* @__PURE__ */ new Set();
    const path13 = /* @__PURE__ */ new Set();
    const visit = (x) => {
      if (path13.has(x)) {
        complete = false;
        return;
      }
      if (done.has(x)) return;
      vars.push(x);
      path13.add(x);
      for (const val of [...Object.values(x.values || {}), ...extensionOverrides(x).map((o) => o.value)]) {
        const names = isAlias(val) ? [val.aliasOf] : isComposed(val) ? [val.composed.color, val.composed.opacity].filter(isAlias).map((a) => a.aliasOf) : [];
        for (const n of names) {
          const t = target(n, x);
          if (t) visit(t);
          else complete = false;
        }
      }
      path13.delete(x);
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

// bridge/src/json-file.ts
import fs11 from "node:fs";

// bridge/src/atomic-write.ts
import crypto3 from "node:crypto";
import fs10 from "node:fs";
import path10 from "node:path";
var tmpSuffix = () => `.tmp-${process.pid}-${crypto3.randomBytes(4).toString("hex")}`;
var RENAME_RETRY_MS = 2e3;
var RENAME_TRANSIENT = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var sleeper2 = new Int32Array(new SharedArrayBuffer(4));
function renameOver(from, to) {
  const t0 = Date.now();
  for (let delay = 5; ; delay = Math.min(delay * 2, 100)) {
    try {
      fs10.renameSync(from, to);
      return;
    } catch (e) {
      const code = errCode(e);
      if (process.platform !== "win32" || code === void 0 || !RENAME_TRANSIENT.has(code) || Date.now() - t0 >= RENAME_RETRY_MS) throw e;
      let dir = false;
      try {
        dir = fs10.statSync(to).isDirectory();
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
    const fd = fs10.openSync(dir, "r");
    try {
      fs10.fsyncSync(fd);
    } finally {
      fs10.closeSync(fd);
    }
  } catch {
  }
}
function writeFileAtomic(file, data, opts = {}) {
  const dir = path10.dirname(path10.resolve(file));
  fs10.mkdirSync(dir, { recursive: true });
  const tmp = file + tmpSuffix();
  try {
    if (opts.sync) {
      const fd = fs10.openSync(tmp, "wx", opts.mode);
      try {
        fs10.writeFileSync(fd, data);
        fs10.fsyncSync(fd);
      } finally {
        fs10.closeSync(fd);
      }
    } else {
      fs10.writeFileSync(tmp, data, { flag: "wx", ...opts.mode === void 0 ? {} : { mode: opts.mode } });
    }
    if (opts.mode !== void 0) fs10.chmodSync(tmp, opts.mode);
    renameOver(tmp, file);
  } catch (e) {
    try {
      fs10.rmSync(tmp, { force: true });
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
    return fs11.readFileSync(file, "utf8");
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

// design-to-code/design-system-dir.ts
import fs12 from "node:fs";
import path11 from "node:path";

// bridge/src/library-layout.ts
var INDEX2 = "index.json";
var { TOKENS: TOKENS2, HYGIENE: HYGIENE2 } = DESIGN_SYSTEM_FILES;
var COMPONENTS = "components.json";
var LIBRARY_FILE_NAMES = [TOKENS2, ...STYLE_KINDS.map((row) => row.file), COMPONENTS, HYGIENE2, INDEX2];

// design-to-code/design-system-dir.ts
var { TOKENS: TOKENS3, COMPONENTS_LOCAL: COMPONENTS_LOCAL2, COMPONENTS_LIBRARY: COMPONENTS_LIBRARY2 } = DESIGN_SYSTEM_FILES;
var STYLES_TEXT = STYLE_KIND_ROWS.text.file;
function designSystemFiles(dir) {
  const local = path11.join(dir, COMPONENTS_LOCAL2);
  const isLibrary = !fs12.existsSync(local) && fs12.existsSync(path11.join(dir, COMPONENTS));
  return {
    tokens: path11.join(dir, TOKENS3),
    components: isLibrary ? path11.join(dir, COMPONENTS) : local,
    componentsLibrary: path11.join(dir, COMPONENTS_LIBRARY2),
    stylesText: path11.join(dir, STYLES_TEXT),
    componentsFile: isLibrary ? COMPONENTS : COMPONENTS_LOCAL2,
    isLibrary
  };
}

// design-to-code/map-props.ts
var propBase = (k) => String(k).split("#")[0] ?? "";
function propsByBase(raw) {
  const props = nullProto(), collisions = [];
  for (const [orig, value] of Object.entries(raw || {})) {
    const base = propBase(orig), prev = props[base];
    if (prev !== void 0 && prev.orig !== orig) collisions.push({ base, first: prev.orig, second: orig });
    props[base] = { orig, value };
  }
  return { props, collisions, ambiguous: new Set(collisions.map((c) => c.base)) };
}

// design-to-code/code-usage.ts
var isPlaceholderModule = (module) => !module || /^TODO/.test(module);
function resolveTarget(entry, instance, given, warn) {
  const values = instance.props;
  const holds = (entry.variantOverrides || []).filter((o) => {
    const when = Object.entries(o.when);
    return when.length > 0 && when.every(([key, want]) => {
      if (Object.hasOwn(given, key)) return String(given[key]) === want;
      const base = propBase(key);
      return !instance.ambiguous.has(base) && values[base] !== void 0 && String(values[base].value) === want;
    });
  });
  const distinct = new Map(holds.map((o) => [`${o.code.module}\0${o.code.export}`, o.code]));
  if (distinct.size > 1) {
    warn({ code: "ambiguous-variant-override", message: `${distinct.size} variantOverrides hold for this instance with different code targets (${[...distinct.values()].map((c) => `${c.module}#${c.export}`).join(", ")}): choose one in the map` });
    return null;
  }
  const [override] = distinct.values();
  const target = override ?? entry.code;
  if (isPlaceholderModule(target.module)) {
    warn({ code: "no-code-target", message: `'${entry.figma.name}' has no import path yet (module '${target.module}'): fill it in the map` });
    return null;
  }
  return { module: target.module, export: target.export, ...ifDefined("targets", override ? void 0 : entry.code.targets) };
}
function codeUsageOf(entry, instance) {
  const warnings = [];
  const warn = (w) => {
    warnings.push(w);
  };
  const name = entry.figma.name;
  const mapIdx = propsByBase(entry.props);
  const instIdx = propsByBase({ ...instance.variant || {}, ...instance.props || {} });
  const given = { ...instance.variant || {}, ...instance.props || {} };
  const exact = (base) => {
    const keys = Object.keys(given).filter((k) => propBase(k) === base);
    return keys.length > 0 && keys.every((k) => entry.props !== void 0 && Object.hasOwn(entry.props, k)) ? keys : null;
  };
  for (const c of [...mapIdx.collisions, ...instIdx.collisions]) if (!exact(c.base)) warn({ code: "ambiguous-prop", prop: c.base, message: `'${name}' has two props with base name '${c.base}' ('${c.first}', '${c.second}'): not translated` });
  const target = resolveTarget(entry, instIdx, given, warn);
  const assigned = /* @__PURE__ */ new Map(), assignedSlots = /* @__PURE__ */ new Map();
  const assign = (to, key, figma, value) => {
    to.set(key, [...to.get(key) ?? [], { figma, value }]);
  };
  const mismatch = (p, kind, value) => warn({ code: "prop-value-mismatch", prop: p, message: `'${name}'.${p} is mapped as ${kind} but this instance's value is ${JSON.stringify(value)}: not translated` });
  const rows = [];
  for (const [base, inst] of Object.entries(instIdx.props)) {
    if (!mapIdx.ambiguous.has(base) && !instIdx.ambiguous.has(base)) {
      rows.push({ base, inst, mapped: mapIdx.props[base] });
      continue;
    }
    for (const k of exact(base) || []) {
      const value = given[k], p = entry.props?.[k];
      if (value !== void 0 && p !== void 0) rows.push({ base: k, inst: { value }, mapped: { value: p } });
    }
  }
  for (const { base, inst, mapped } of rows) {
    if (!mapped) {
      warn({ code: "uncovered-prop", prop: base, message: `'${name}': Figma prop '${base}' is not mapped: its value ${JSON.stringify(inst.value)} is not translated` });
      continue;
    }
    const p = mapped.value, value = inst.value;
    let out;
    if (p.kind === "enum") {
      if (typeof value !== "string") {
        mismatch(base, "an enum", value);
        continue;
      }
      const table = p.values || {};
      if (!Object.hasOwn(table, value)) {
        warn({ code: "unmapped-variant-value", prop: base, message: `'${name}'.${base}: option '${value}' has no code mapping: add it to the map's values` });
        continue;
      }
      const code = table[value];
      if (code === null || code === void 0 || p.omitDefault && p.default === value) continue;
      out = code;
    } else if (p.kind === "boolean") {
      if (typeof value !== "boolean") {
        mismatch(base, "a boolean", value);
        continue;
      }
      if (p.omitDefault && p.default === value) continue;
      out = value;
    } else if (p.kind === "string") {
      if (typeof value !== "string") {
        mismatch(base, "a string", value);
        continue;
      }
      out = value;
    } else {
      if (typeof value !== "string") {
        mismatch(base, "an instance swap", value);
        continue;
      }
      const slot = p.slot ?? p.codeProp;
      if (slot) assign(assignedSlots, slot, base, value);
      else warn({ code: "no-slot-name", prop: base, message: `'${name}'.${base} is an instance prop with neither slot nor codeProp: not translated` });
      continue;
    }
    assign(assigned, p.codeProp, base, out);
  }
  const settle = (from, what) => {
    const out = nullProto();
    for (const [key, list] of from) {
      const first = list[0];
      if (first && list.every((x) => x.value === first.value)) {
        out[key] = first.value;
        continue;
      }
      warn({ code: "conflicting-code-prop", prop: key, message: `'${name}': ${list.map((x) => `${x.figma}=${JSON.stringify(x.value)}`).join(", ")} all map to ${what} '${key}' with different values: not translated` });
    }
    return out;
  };
  const props = settle(assigned, "code prop"), slots = settle(assignedSlots, "slot");
  return { usage: target ? { ...target, status: entry.status ?? null, props, slots } : null, warnings };
}

// design-to-code/code-joins.ts
var CODE_MAP_FILE = "design/code-map.json";
function splitTarget(s) {
  const i = s.lastIndexOf("#");
  const module = s.slice(0, i).trim(), exp = s.slice(i + 1).trim();
  return i > 0 && module && exp ? { module, export: exp } : null;
}
var isStringRecord2 = (x, ok2) => isJsonObject(x) && Object.values(x).every((v) => typeof v === "string" && ok2(v));
function codeMapProblem(x) {
  if (!isJsonObject(x)) return "is not a JSON object";
  if (x.version !== 1) return 'has no "version": 1';
  if (x.tokens !== void 0 && !isStringRecord2(x.tokens, (v) => v.trim() !== "")) return '"tokens" must map each Figma variable name or key to a code token name';
  if (x.icons !== void 0 && !isStringRecord2(x.icons, (v) => splitTarget(v) !== null)) return '"icons" must map each Figma component to "<module>#<export>"';
  if (x.tokenFiles !== void 0 && !(Array.isArray(x.tokenFiles) && x.tokenFiles.every((f) => typeof f === "string" && f.trim() !== ""))) return '"tokenFiles" must be a list of project-relative paths';
  if (x.tailwind !== void 0 && typeof x.tailwind !== "boolean") return '"tailwind" must be true or false';
  return null;
}
function isCodeMap(x) {
  return codeMapProblem(x) === null;
}
isCodeMap.expected = 'a code map: {"version": 1, "tokens"?, "icons"?, "tokenFiles"?, "tailwind"?}';
var ROOTISH = /^(?::root|html|:host|@theme(?:\s+[\w-]+)*|@layer(?:\s[\s\S]*)?)$/i;
var rootish = (prelude) => prelude.split(",").every((p) => ROOTISH.test(p.trim()));
var DECLARED = new RegExp(String.raw`^(${CUSTOM_PROPERTY}|\$${NAME_CHAR}+)\s*:\s*([\s\S]*?)\s*(?:!important|!default)?\s*$`);
function stylesheetTokens(text, out) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const stack = [];
  let start = 0;
  const declare = (raw) => {
    const m = DECLARED.exec(raw.trim());
    if (!m || m[1] === void 0 || m[2] === void 0 || m[2] === "") return;
    const scss = m[1].startsWith("$");
    if (scss ? stack.length === 0 : stack.length > 0 && stack.every(rootish)) out.set(m[1], m[2]);
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const j = src.indexOf(c, i + 1);
      i = j < 0 ? src.length : j;
      continue;
    }
    if (c === "{") {
      stack.push(src.slice(start, i).trim());
      start = i + 1;
    } else if (c === "}") {
      declare(src.slice(start, i));
      stack.pop();
      start = i + 1;
    } else if (c === ";") {
      declare(src.slice(start, i));
      start = i + 1;
    }
  }
}
var VAR_REF = new RegExp(String.raw`^var\(\s*(${CUSTOM_PROPERTY})\s*(?:,([\s\S]*))?\)$`);
function codeTokensOf(files) {
  const raw = /* @__PURE__ */ new Map();
  const warnings = [];
  for (const f of files) {
    if (/\.json$/i.test(f.rel)) {
      let doc;
      try {
        doc = JSON.parse(f.text);
      } catch (e) {
        warnings.push(`${f.rel}: not JSON (${String(e)}) \u2014 no tokens read from it`);
        continue;
      }
      if (!isJsonObject(doc)) {
        warnings.push(`${f.rel}: not a name -> value object \u2014 no tokens read from it`);
        continue;
      }
      const skipped = [];
      for (const [k, v] of Object.entries(doc)) {
        if (typeof v === "string" || typeof v === "number") raw.set(k, v);
        else skipped.push(k);
      }
      if (skipped.length) warnings.push(`${f.rel}: ${skipped.length} entr${skipped.length === 1 ? "y is" : "ies are"} not a string or number value (${skipped.slice(0, 3).join(", ")}) \u2014 a token file is a flat name -> value object`);
    } else stylesheetTokens(f.text, raw);
  }
  const tokens = /* @__PURE__ */ new Map();
  for (const [name, v] of raw) {
    let cur = v;
    const seen = /* @__PURE__ */ new Set([name]);
    for (let ref = typeof cur === "string" ? VAR_REF.exec(cur.trim()) : null; ref && ref[1] !== void 0; ref = typeof cur === "string" ? VAR_REF.exec(cur.trim()) : null) {
      const fallback = ref[2]?.trim();
      const declared = raw.get(ref[1]);
      if (declared === void 0) {
        cur = fallback ? fallback : void 0;
        continue;
      }
      if (seen.has(ref[1])) {
        cur = void 0;
        break;
      }
      seen.add(ref[1]);
      cur = declared;
    }
    if (cur === void 0) warnings.push(`${name}: its var() does not resolve to a value \u2014 not joined`);
    else tokens.set(name, cur);
  }
  return { tokens, warnings };
}
var LENGTH_KINDS = /* @__PURE__ */ new Set(["spacing", "size", "radius", "borderWidth", "fontSize"]);
var NUMBER_KINDS = /* @__PURE__ */ new Set(["fontWeight", "number"]);
var STRING_KINDS = /* @__PURE__ */ new Set(["string", "fontStyle"]);
var num = (n) => String(Math.round(n * 1e9) / 1e9);
var NUMBER = "-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
function codeKeys(v) {
  if (typeof v === "number") return ["num:" + num(v), "len:" + num(v)];
  return [codeKey(v)];
}
function codeKey(v) {
  const s = v.trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
  const c = parseCssColor(s);
  if (c) return "color:" + (colorKey(formatHex(c)) ?? "");
  const len = new RegExp(`^(${NUMBER})(px|rem)$`, "i").exec(s);
  if (len && len[1] !== void 0) return "len:" + num(Number(len[1]) * (len[2]?.toLowerCase() === "rem" ? 16 : 1));
  if (new RegExp(`^${NUMBER}$`).test(s)) return "num:" + num(Number(s));
  return "str:" + s.toLowerCase();
}
function figmaKey(kind, value) {
  if (kind === "color" && typeof value === "string") {
    const k = colorKey(value);
    return k ? "color:" + k : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return LENGTH_KINDS.has(kind) ? "len:" + num(value) : NUMBER_KINDS.has(kind) ? "num:" + num(value) : null;
  if (STRING_KINDS.has(kind) && typeof value === "string") return "str:" + value.trim().toLowerCase();
  return null;
}
var TAILWIND_STEPS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96];
function tailwindStep(kind, value) {
  if (kind !== "spacing" && kind !== "size" || typeof value !== "number") return null;
  if (value === 1) return "px";
  return TAILWIND_STEPS.includes(value / 4) ? String(value / 4) : null;
}
var byValueCache = /* @__PURE__ */ new WeakMap();
function byValue(tokens) {
  let idx = byValueCache.get(tokens);
  if (!idx) {
    idx = /* @__PURE__ */ new Map();
    for (const [name, v] of tokens) for (const k of codeKeys(v)) idx.set(k, [...idx.get(k) ?? [], name]);
    byValueCache.set(tokens, idx);
  }
  return idx;
}
function joinToken(row, ctx) {
  const mapped = ctx.map.tokens;
  const own = (k) => k && mapped && Object.hasOwn(mapped, k) ? mapped[k] : void 0;
  const fromMap = own(row.key) ?? own(row.figmaName);
  if (fromMap !== void 0) return { join: { codeToken: fromMap, by: "token-map" }, warnings: [] };
  const shown = JSON.stringify(row.value ?? null);
  const values = new Set((row.keyCandidates || []).map((c) => JSON.stringify(c.value)));
  if (values.size > 1) return { join: null, warnings: [{ code: "ambiguous-value", message: `'${row.figmaName}': ${row.keyCandidates?.length ?? 0} variables of this name hold different values (${[...values].join(", ")}) \u2014 not joined by value; decide which one the design means, or name its code token in the code map's tokens` }] };
  const fk = figmaKey(row.kind, row.value);
  const hits = fk === null ? [] : byValue(ctx.codeTokens).get(fk) ?? [];
  const one = hits[0];
  if (hits.length === 1 && one !== void 0) return { join: { codeToken: one, by: "value" }, warnings: [] };
  if (hits.length > 1) {
    const list = [...hits].sort();
    return { join: null, warnings: [{ code: "ambiguous-value", message: `'${row.figmaName}' ${shown}: ${hits.length} code tokens hold this value (${list.slice(0, 5).join(", ")}${list.length > 5 ? ", \u2026" : ""}) \u2014 not joined; name one in the code map's tokens` }] };
  }
  const step = ctx.map.tailwind ? tailwindStep(row.kind, row.value) : null;
  if (step !== null) return { join: { codeToken: step, by: "tailwind-scale" }, warnings: [] };
  const why = fk === null && !(ctx.map.tailwind && (row.kind === "spacing" || row.kind === "size")) ? `a ${row.kind} value is not compared by value` : "no code token holds this value" + (ctx.map.tailwind && (row.kind === "spacing" || row.kind === "size") ? " and it is not a Tailwind spacing step" : "");
  return { join: null, warnings: [{ code: "no-code-token", message: `'${row.figmaName}' ${shown}: ${why} \u2014 stays raw; add it to the code map's tokens if the code has it` }] };
}
function iconUsageOf(inst, map) {
  const icons = map.icons;
  if (!icons) return null;
  const hit = [inst.key, inst.setKey, inst.name].find((k) => !!k && Object.hasOwn(icons, k));
  const target = hit !== void 0 ? splitTarget(icons[hit] ?? "") : null;
  if (!target) return null;
  const warnings = Object.entries(inst.props || {}).map(([p, v]) => ({
    code: "uncovered-prop",
    prop: p.replace(/#[^#]*$/, ""),
    message: `'${inst.name}': the code map's icons entry has no prop table, so Figma prop '${p.replace(/#[^#]*$/, "")}' (${JSON.stringify(v)}) is not translated \u2014 map the component in the component map to translate it`
  }));
  return { usage: { module: target.module, export: target.export, status: "active", props: nullProto(), slots: nullProto(), via: "icon-map" }, warnings };
}

// design-to-code/plan-skeleton.ts
var USAGE = [
  `usage: ${scriptCmd("plan-skeleton")} <screen.json> <screen.vars.json> <design-system dir> [--out <plan.json>] [--map <codeconnect.local.json>] [--code-map <code-map.json>] [--route <route>] [--seed-from <plan.json>]...`,
  "",
  "  Emits the build-screen plan skeleton for one screen, derived from the export:",
  "    tokens[]      every bound variable (keyed by Figma key, value in the frame's mode, design-system match)",
  "    components[]  every VISIBLE instance (key/setKey/name/props + catalog match / codeconnect mapping;",
  "                  a mapped one gets codeUsage: module, export, code props, slots, and codeUsageWarnings)",
  "    anchors{}     every VISIBLE node id, mapModule empty \u2014 fill it on sections and instances",
  "    anchorsSuggested[]  the few anchors worth filling first (the screen frame, root sections, outermost instances, repeated lists)",
  "    hidden[]      roots of hidden subtrees (hidden: true or a hidden ancestor) \u2014 never built, never anchored",
  "    screenName / nodeId / file / route   the header every skill resolves a plan by",
  "",
  "  You fill in: codeToken, mapModule, verdict, decision, route, deviations[] (and files[], architecture,",
  "  verification as you build).",
  "",
  "  <screen.vars.json>   the screen's variable slice, beside it. A file that does not exist is allowed (a",
  "                       screen that binds no variables, or a pull that wrote none): it is read as no screen",
  "                       variables \u2014 a bound token then takes the design system's variable of its name, keyless",
  "                       and noted (designSystem.agrees null: not compared) \u2014 and stderr says so. One that is",
  "                       there but unreadable is refused (exit 1), and so is a missing path while the screen's",
  "                       own <stem>.vars.json exists, or whose directory does not exist (a mistyped path).",
  "  <design-system dir>  design/export/design-system (tokens.json, components.local.json), or a library",
  "                       export's design/export/libraries/<dir> (its catalog is components.json). A missing",
  "                       directory is allowed (single-screen pull): values then come from the screen's",
  "                       own .vars.json and no catalog match is attempted \u2014 stderr says so.",
  "  --out <file>         write the plan there (default: stdout). An existing plan is MERGED, never",
  "                       overwritten: every field you filled is kept. A new plan is named by its node,",
  "                       design/plan/<Layer>__<id>.json (the stem its verify set already has, if any);",
  "                       another name, or a second plan of a node that already has one, is refused (exit 2).",
  "  --map <file>         codeconnect.local.json (default: design/codeconnect.local.json or",
  "                       codeconnect.local.json in the current directory, when present).",
  "  --code-map <file>    the project's code map (default: design/code-map.json, when present): its token map,",
  "                       icon map, tokenFiles and tailwind flag join each visible token row to the code token",
  "                       the project already has (codeJoin: by token-map, value, or tailwind-scale) and give an",
  "                       icon instance its codeUsage. An ambiguous or unmatched value joins nothing and is",
  "                       named in codeJoinWarnings. A join is a lead: codeToken stays yours to fill.",
  "  --route <route>      the app route this screen will live at (else left null for you to fill).",
  "  --seed-from <plan>   a sibling screen's plan (repeatable; the first that has an answer wins). A row still",
  "                       empty here takes that plan's answer when it is the SAME thing: a token with the same",
  "                       key (or, both keyless, the same Figma name) AND the same value \u2192 codeToken/verdict/",
  "                       decision; a component with the same setKey (else key) \u2192 mapModule/verdict/decision.",
  "                       Nothing filled is ever overwritten. Seeded rows carry `seededFrom` \u2014 review them."
].join("\n");
var walkNodes2 = (doc, visit) => walkNodes(screenRoots(doc), visit);
function bindingsOf(node) {
  const out = [];
  const collect = (o, where) => {
    if (Array.isArray(o)) {
      for (const x of o) collect(x, where);
      return;
    }
    if (!isJsonObject(o)) return;
    if (o.tokens && typeof o.tokens === "object") {
      for (const [field, v] of Object.entries(o.tokens)) for (const name of Array.isArray(v) ? v : [v]) if (typeof name === "string") out.push({ name, field: where ? `${where}.${field}` : field });
    }
    for (const [k, v] of Object.entries(o)) if (k !== "tokens" && k !== "children" && v && typeof v === "object") collect(v, where || k);
  };
  collect(Object.assign({}, node, { children: void 0 }), "");
  return out;
}
function kindOf(variable, fields) {
  const t = variable && variable.type;
  if (t === "COLOR") return "color";
  if (t === "STRING") return /fontStyle|fontFamily|fontName/.test(fields.join(" ")) ? "fontStyle" : "string";
  if (t === "BOOLEAN") return "boolean";
  const f = fields.join(" ");
  if (/Radius/i.test(f)) return "radius";
  if (/fontSize/.test(f)) return "fontSize";
  if (/fontWeight/.test(f)) return "fontWeight";
  if (/lineHeight/.test(f)) return "lineHeight";
  if (/letterSpacing/.test(f)) return "letterSpacing";
  if (/padding|itemSpacing|counterAxisSpacing|gap/i.test(f)) return "spacing";
  if (/strokeWeight|strokeTopWeight|strokeWidth/i.test(f)) return "borderWidth";
  if (/width|height/i.test(f)) return "size";
  if (/opacity/i.test(f)) return "opacity";
  return "number";
}
function resolver(sources, resolvedModes) {
  const vars = variableResolver(sources);
  return (v) => {
    if (!v) return { value: null, mode: null };
    const r = vars.resolve(v, { byCollection: resolvedModes });
    const out = { value: normValue(r.variable ? r.variable.type : void 0, r.value), mode: r.mode };
    if (r.via[0] !== void 0) out.via = r.via[0];
    return out;
  };
}
function normValue(type, raw) {
  if (raw === void 0 || raw === null) return null;
  if (type === "COLOR") {
    const c = readColour(raw);
    if (c) return formatHex(c);
    if (typeof raw === "string") return raw.trim().toLowerCase();
  }
  return raw;
}
var HIDDEN_DECISION = "bound only by hidden layers \u2014 not built, so no code token is needed";
function buildTokens(doc, vars, ds, resolvedModes) {
  const uses = /* @__PURE__ */ new Map();
  walkNodes2(doc, (n, ctx) => {
    for (const b of bindingsOf(n)) {
      const u = getOrInit(uses, b.name, () => ({ fields: /* @__PURE__ */ new Set(), visible: 0, hidden: 0 }));
      u.fields.add(b.field);
      if (ctx.hidden) u.hidden++;
      else u.visible++;
    }
  });
  const own = /* @__PURE__ */ new Map();
  for (const v of vars && vars.variables || []) getOrInit(own, v.name, () => []).push(v);
  const dsByKey = /* @__PURE__ */ new Map(), dsByName = /* @__PURE__ */ new Map();
  for (const v of ds && ds.variables || []) {
    if (v.key) dsByKey.set(v.key, v);
    getOrInit(dsByName, v.name, () => []).push(v);
  }
  const ownResolve = resolver([vars, ds], resolvedModes);
  const dsResolve = resolver([ds], resolvedModes);
  const rows = [];
  for (const [name, u] of uses) {
    const fields = [...u.fields].sort();
    const cands = own.get(name) || [];
    const v = cands[0] || null;
    const r = v ? ownResolve(v) : { value: null, mode: null };
    const row = {
      figmaName: name,
      key: cands.length === 1 && v ? v.key || null : null,
      // v is cands[0] here
      collection: (v && v.collection) ?? null,
      // null: no variable, or the export could not name its collection
      kind: kindOf(v, fields),
      value: r.value,
      ...ifDefined("mode", r.mode),
      bindings: fields,
      sites: { visible: u.visible, hidden: u.hidden }
    };
    if (r.via) row.aliasOf = r.via;
    if (cands.length > 1) {
      const vals = cands.map((c) => ({ ...ifDefined("key", c.key), ...ifDefined("collection", c.collection), value: ownResolve(c).value }));
      row.keyCandidates = vals;
      row.note = `${cands.length} variables in this screen's .vars.json are named '${name}'` + (new Set(vals.map((x) => JSON.stringify(x.value))).size > 1 ? " WITH DIFFERENT VALUES \u2014 decide which one the design means before mapping it" : " (same value) \u2014 either key describes it");
    }
    if (!v) {
      row.note = vars ? `'${name}' is bound on the frame but not defined in the screen's .vars.json \u2014 re-pull the screen` : `'${name}' is bound on the frame, but this screen has no .vars.json and ${ds ? "the design system does not define it" : "no design system was given"} \u2014 re-pull the screen`;
    }
    let dv = null, how = null;
    for (const c of cands) {
      const hit = c.key ? dsByKey.get(c.key) : void 0;
      if (hit) {
        dv = hit;
        how = "key";
        break;
      }
    }
    const named = dv ? void 0 : dsByName.get(name);
    if (named) {
      const same = named.filter((x) => !v || x.collection === v.collection);
      dv = (same.length ? same : named)[0] ?? null;
      how = "name";
    }
    if (dv && how) {
      const dr = dsResolve(dv);
      if (!vars) {
        row.collection = dv.collection ?? null;
        row.kind = kindOf(dv, fields);
        row.value = dr.value;
        if (dr.mode !== void 0) row.mode = dr.mode;
        if (dr.via) row.aliasOf = dr.via;
        const many = named && named.length > 1 ? ` (${named.length} design-system variables share this name \u2014 the first is shown; check it)` : "";
        row.note = `'${name}' is bound on the frame and this screen has no .vars.json \u2014 its value is the design system's variable of that NAME${many}, unconfirmed by key: re-pull the screen to confirm it`;
      }
      row.designSystem = {
        match: how,
        key: dv.key || null,
        value: dr.value,
        // no .vars.json: the row's value IS this one, so nothing was compared — null, never a self-agreeing true
        agrees: vars ? JSON.stringify(dr.value) === JSON.stringify(r.value) : null
      };
    } else row.designSystem = null;
    row.codeToken = null;
    if (!u.visible) {
      row.verdict = "hidden-only";
      row.decision = HIDDEN_DECISION;
    } else row.verdict = null;
    rows.push({ ...row, codeToken: row.codeToken ?? null, verdict: row.verdict ?? null });
  }
  rows.sort((a, b) => Number(b.sites.visible > 0) - Number(a.sites.visible > 0) || a.figmaName.localeCompare(b.figmaName));
  return rows;
}
function mapKeysOf(map) {
  const keys = /* @__PURE__ */ new Map();
  for (const [name, e] of Object.entries(map.components)) {
    const entry = { name: e.figma.name, module: e.code.module, export: e.code.export, status: e.status || null, entry: e };
    if (e.figma.key) keys.set(e.figma.key, entry);
    if (!keys.has(name)) keys.set(name, entry);
  }
  return keys;
}
var unknownUsage = (entry) => ({ usage: null, warnings: [{
  code: "props-unreadable",
  message: `'${entry.figma.name}': Figma could not read this instance's properties (its component set has errors), so its code props${entry.variantOverrides?.length ? " and which variantOverride holds" : ""} are unknown: read them off the reference image, or fix the set and pull again`
}] });
function buildComponents(doc, catalog, library, mapKeys, codeMap) {
  const insts = [];
  walkNodes2(doc, (n, ctx) => {
    if (ctx.hidden || n.type !== "INSTANCE" || n.unreadable !== void 0) return;
    const mc = n.mainComponent || {};
    insts.push({
      nodeId: n.id,
      layer: n.name,
      name: mc.setName || mc.name || n.name,
      key: mc.key || null,
      setKey: mc.setKey || null,
      remote: mc.remote === true,
      variant: parseVariant(n.component) || parseVariant(mc.variant),
      props: n.props && typeof n.props === "object" ? n.props : {},
      insideInstance: ctx.insideInstance || null,
      ...ifDefined("propsUnreadable", n.propsUnreadable)
    });
  });
  const catKeys = /* @__PURE__ */ new Map();
  for (const c of catalog && catalog.components || []) if (c.key) catKeys.set(c.key, c);
  const byName = /* @__PURE__ */ new Map();
  if (catalog) for (const r of matchByNameAndSignature(insts, catalog, library).rows) byName.set(r.name, r);
  return insts.map((i) => {
    let match = null;
    const c = (i.key ? catKeys.get(i.key) : void 0) ?? (i.setKey ? catKeys.get(i.setKey) : void 0);
    const r = byName.get(i.name);
    const verdict = !c && r ? nameVerdict(r).status : null;
    if (c) match = { by: "key", ...ifDefined("id", c.id), ...ifDefined("key", c.key), name: c.name };
    else if (r && r.match && verdict === "matched") {
      match = { by: r.evidence || "name+signature", ...ifDefined("id", r.match.id), ...ifDefined("key", r.match.key), name: r.match.name, confirmed: false };
    } else if (r && verdict === "ambiguous") match = { by: "ambiguous", candidates: r.candidates || [] };
    const mapped = [i.key, i.setKey].map((x) => x && mapKeys.get(x)).find(Boolean) || null;
    const translated = mapped && i.propsUnreadable ? unknownUsage(mapped.entry) : mapped ? codeUsageOf(mapped.entry, i) : codeMap ? iconUsageOf(i, codeMap) : null;
    const row = {
      nodeId: i.nodeId,
      name: i.name,
      layer: i.layer,
      key: i.key,
      setKey: i.setKey,
      variant: i.variant,
      props: i.props,
      catalog: match,
      mapped: mapped ? { module: mapped.module, export: mapped.export, status: mapped.status } : null,
      ...translated ? { codeUsage: translated.usage, ...translated.warnings.length ? { codeUsageWarnings: translated.warnings } : {} } : {},
      mapModule: translated?.usage?.module ?? "",
      verdict: null
    };
    if (i.propsUnreadable) row.propsUnreadable = true;
    if (i.insideInstance) row.insideInstance = i.insideInstance;
    return row;
  });
}
var REPEAT_MIN = 3;
function suggestAnchors(doc, vis) {
  const out = [];
  const kids = (n) => (n.children || []).filter((c) => !!c.id && vis.visible.has(c.id));
  const size = (n) => 1 + kids(n).reduce((a, c) => a + size(c), 0);
  const sig = (n) => {
    if (n.type === "INSTANCE") {
      const mc = n.mainComponent;
      return "I:" + (mc && (mc.setKey || mc.key || mc.setName || mc.name) || n.name);
    }
    const k = kids(n);
    return k.length ? n.type + ":" + k.map((c) => c.type).join(",") : null;
  };
  const listRows = (n) => {
    const all = kids(n);
    const seen = /* @__PURE__ */ new Map();
    for (const c of all) {
      const g = sig(c);
      if (g !== null) getOrInit(seen, g, () => []).push(c);
    }
    let best = null, bestSig = null;
    for (const [g, l] of seen) if (l.length >= REPEAT_MIN && (!best || l.length > best.length)) {
      best = l;
      bestSig = g;
    }
    if (!best) return null;
    const names = new Set(best.map((c) => c.type + ":" + c.name));
    const rows = all.filter((c) => {
      const g = sig(c);
      return g !== null && (g === bestSig || names.has(c.type + ":" + c.name));
    });
    const rowSet = new Set(rows);
    const isRow = (c) => c !== void 0 && rowSet.has(c);
    const between = all.filter((c, i) => !rowSet.has(c) && sig(c) !== null && isRow(all[i - 1]) && isRow(all[i + 1]));
    const sepSigs = new Set(between.map(sig));
    const seps = between.length === rows.length - 1 && sepSigs.size === 1 && !all.some((c) => !between.includes(c) && sepSigs.has(sig(c))) ? between : [];
    const shaped = all.filter((c) => sig(c) !== null).length - seps.length;
    return rows.length * 2 > shaped ? /* @__PURE__ */ new Set([...rows, ...seps]) : null;
  };
  const visit = (n, section) => {
    const instance = n.type === "INSTANCE";
    const rows = instance ? null : listRows(n);
    const why = section ? "section" : instance ? "instance" : rows ? "repeat" : null;
    if (why) out.push({ id: n.id, name: n.name, why, covers: size(n) });
    if (instance) return;
    for (const c of kids(n)) if (!rows || !rows.has(c)) visit(c, false);
  };
  for (const r of screenRoots(doc)) {
    if (!r.id || !vis.visible.has(r.id)) continue;
    out.push({ id: r.id, name: r.name, why: "screen", covers: size(r) });
    if (r.type === "INSTANCE") continue;
    for (const c of kids(r)) visit(c, true);
  }
  return out;
}
function skeleton({ doc, vars, ds, catalog, library, mapKeys, screenFile, cwd, route, indexRow, joins }) {
  const vis = visibility(screenRoots(doc));
  const roots = screenRoots(doc);
  const root = roots[0];
  const exp = screenExportOf(doc);
  const resolvedModes = root && root.resolvedModes || {};
  const tokens = buildTokens(doc, vars, ds, resolvedModes);
  if (joins) for (const t of tokens) {
    if (t.verdict === "hidden-only") continue;
    const j = joinToken(t, joins);
    t.codeJoin = j.join;
    if (j.warnings.length) t.codeJoinWarnings = j.warnings;
  }
  const components = buildComponents(doc, catalog, library, mapKeys || /* @__PURE__ */ new Map(), joins?.map);
  const anchors = {};
  for (const [id, v] of vis.visible) anchors[id] = { name: v.node.name, type: v.node.type, parent: v.parentId, mapModule: "" };
  const nodeId = exp && exp.nodeId || root && root.id || null;
  const title = indexRow && indexRow.title;
  const rel = screenFile ? path12.relative(cwd || process.cwd(), path12.resolve(screenFile)).split(path12.sep).join("/") : null;
  const screenName = String(title || exp && exp.screen || root && root.name || "").trim() || null;
  const auditGate = gatePrefill(screenAudit(cwd || process.cwd(), { nodeId, screenFile, screenName }));
  return {
    schema: "designtwin/plan@2",
    screen: screenFile ? path12.basename(screenFile).replace(/\.json$/, "") : null,
    screenName,
    nodeId,
    route: route || null,
    file: rel,
    exportedAt: exp && exp.exportedAt || null,
    status: "pending",
    target: null,
    architecture: null,
    files: [],
    tokens,
    components,
    anchors,
    anchorsSuggested: suggestAnchors(doc, vis),
    hidden: vis.hiddenRoots,
    deviations: [],
    auditGate,
    counts: {
      tokens: tokens.length,
      tokensVisible: tokens.filter((t) => t.sites.visible > 0).length,
      instances: components.length,
      anchors: Object.keys(anchors).length,
      hiddenNodes: vis.hidden.size
    }
  };
}
var FILLED_TOKEN = ["codeToken", "verdict", "decision", "acknowledged", "seededFrom"];
var FILLED_COMPONENT = ["mapModule", "verdict", "decision", "matchedByName", "seededFrom"];
function merge(fresh, prev) {
  if (!prev || typeof prev !== "object") return { plan: fresh, dropped: { tokens: 0, components: 0, anchors: 0 }, swapped: [] };
  const out = Object.assign({}, prev, {
    anchorsSuggested: fresh.anchorsSuggested,
    // skeleton-owned: refreshed, like hidden[]
    schema: fresh.schema,
    screenName: prev.screenName || fresh.screenName,
    nodeId: fresh.nodeId,
    route: prev.route || fresh.route,
    file: fresh.file,
    exportedAt: fresh.exportedAt,
    hidden: fresh.hidden,
    auditGate: mergeGate(prev.auditGate, fresh.auditGate),
    counts: fresh.counts
  });
  const dropped = { tokens: 0, components: 0, anchors: 0 };
  const tk = (t) => t.key || t.figmaName || "";
  const prevTok = new Map((prev.tokens || []).map((t) => [tk(t), t]));
  out.tokens = fresh.tokens.map((t) => {
    const p = prevTok.get(tk(t)) || prevTok.get(t.figmaName);
    const row = Object.assign({}, t);
    const shown = p?.verdict === "hidden-only" && t.verdict !== "hidden-only";
    if (p) {
      for (const f of FILLED_TOKEN) if (!(shown && (f === "verdict" || f === "decision" && p[f] === HIDDEN_DECISION)) && p[f] !== void 0 && p[f] !== null && p[f] !== "") Object.assign(row, { [f]: p[f] });
    }
    return row;
  });
  dropped.tokens = [...prevTok.keys()].filter((k) => !fresh.tokens.some((t) => tk(t) === k || t.figmaName === k)).length;
  const prevComp = new Map((prev.components || []).filter((c) => !!(c && c.nodeId)).map((c) => [c.nodeId, c]));
  const keysOf = (c) => [c.key, c.setKey].filter((k) => !!k);
  const isSwap = (p, c) => {
    const was = keysOf(p), now = keysOf(c);
    return was.length > 0 && now.length > 0 && !was.some((k) => now.includes(k));
  };
  const swapped = [], oldModule = /* @__PURE__ */ new Map();
  out.components = fresh.components.map((c) => {
    const p = c.nodeId ? prevComp.get(c.nodeId) : void 0;
    const row = Object.assign({}, c);
    if (p && c.nodeId && isSwap(p, c)) {
      if (FILLED_COMPONENT.some((f) => p[f])) swapped.push(`${c.layer ?? c.name} (${c.nodeId}): ${p.name} \u2192 ${c.name}`);
      if (p.mapModule) oldModule.set(c.nodeId, p.mapModule);
      return row;
    }
    const fromMap = !!p?.codeUsage && p.mapModule === p.codeUsage.module && !p.mapModuleOwn;
    if (p?.mapModule && !fromMap && p.mapModule === c.codeUsage?.module) row.mapModuleOwn = true;
    if (p) {
      for (const f of FILLED_COMPONENT) if (!(f === "mapModule" && fromMap) && p[f] !== void 0 && p[f] !== null && p[f] !== "") Object.assign(row, { [f]: p[f] });
    }
    return row;
  });
  dropped.components = [...prevComp.keys()].filter((id) => !fresh.components.some((c) => c.nodeId === id)).length;
  const pa = prev.anchors || {};
  out.anchors = {};
  for (const [id, a] of Object.entries(fresh.anchors)) {
    const p = pa[id], gone = oldModule.get(id);
    out.anchors[id] = Object.assign({}, a, p && typeof p === "object" ? Object.fromEntries(Object.entries(p).filter(([k, v]) => !["name", "type", "parent"].includes(k) && !(k === "mapModule" && v === gone) && v !== "" && v != null)) : {});
  }
  dropped.anchors = Object.keys(pa).filter((id) => !(id in fresh.anchors)).length;
  return { plan: out, dropped, swapped };
}
function otherModuleOfEntry(rows, mapKeys) {
  return rows.flatMap((c) => {
    const now = c.codeUsage?.module, entry = [c.key, c.setKey].map((k) => k ? mapKeys.get(k)?.entry : void 0).find(Boolean);
    if (!now || !c.mapModule || c.mapModule === now || !entry) return [];
    return [entry.code.module, ...(entry.variantOverrides || []).map((o) => o.code.module)].includes(c.mapModule) ? [`${c.layer ?? c.name} (${c.nodeId ?? "no id"}): ${c.mapModule}, now ${now}`] : [];
  });
}
var isEmpty = (v) => v === void 0 || v === null || v === "";
var SEED_TOKEN = ["codeToken", "verdict", "decision"];
var SEED_COMPONENT = ["mapModule", "verdict", "decision"];
function seed(plan, from, label) {
  const n = { tokens: 0, components: 0 };
  const sameValue = (a, b) => JSON.stringify(a.value ?? null) === JSON.stringify(b.value ?? null);
  const sameToken = (a, b) => (a.key ? a.key === b.key : !b.key && !!a.figmaName && a.figmaName === b.figmaName) && sameValue(a, b);
  const answered = (r, fields) => fields.some((f) => !isEmpty(r[f]));
  for (const row of plan.tokens || []) {
    if (row.seededFrom || row.verdict === "hidden-only" || !SEED_TOKEN.some((f) => isEmpty(row[f]))) continue;
    const src = (from.tokens || []).find((t) => t.verdict !== "hidden-only" && sameToken(row, t) && answered(t, SEED_TOKEN));
    if (!src) continue;
    let took = false;
    for (const f of SEED_TOKEN) if (isEmpty(row[f]) && !isEmpty(src[f])) {
      Object.assign(row, { [f]: src[f] });
      took = true;
    }
    if (took) {
      row.seededFrom = label;
      n.tokens++;
    }
  }
  const sameComponent = (a, b) => a.setKey ? a.setKey === b.setKey : !!a.key && a.key === b.key;
  for (const row of plan.components || []) {
    if (row.seededFrom || !SEED_COMPONENT.some((f) => isEmpty(row[f]))) continue;
    const src = (from.components || []).find((c) => sameComponent(row, c) && answered(c, SEED_COMPONENT));
    if (!src) continue;
    let took = false;
    for (const f of SEED_COMPONENT) if (isEmpty(row[f]) && !isEmpty(src[f])) {
      Object.assign(row, { [f]: src[f] });
      took = true;
    }
    if (took) {
      row.seededFrom = label;
      n.components++;
    }
  }
  return n;
}
function findIndexRow(screenFile, nodeId) {
  const root = pagesRootOfScreen(screenFile);
  return root === null ? null : readExportIndex(root).rows.find((r) => r.id === nodeId) ?? null;
}
function newPlanProblem(out, nodeId, layerName) {
  if (!nodeId) return "the screen export names no node id, and a new plan is named by its node \u2014 re-pull the screen";
  const c = nodeArtefacts(process.cwd(), { planDir: path12.dirname(out) }).claim("plan", nodeId, { layerName, target: out });
  if (c.ok) return null;
  return c.reason === "held" ? `${c.why}: pass --out ${c.holders[0] ?? ""} to merge into it` : c.why;
}
var cannotRead = (what, file, error) => {
  console.error(`plan-skeleton: cannot read ${what} ${file}: ${error}`);
  return 1;
};
var MAX_USAGE_WARNINGS = 20;
function main(argv) {
  const OPTIONS = { out: { type: "string" }, map: { type: "string" }, "code-map": { type: "string" }, route: { type: "string" }, "seed-from": { type: "string", multiple: true }, help: { type: "boolean", short: "h" } };
  const { values: flags, positionals } = cliParse("plan-skeleton", argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: true }));
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  const { out, map: mapFlag, route } = flags;
  const codeMapFlag = flags["code-map"];
  const seedFiles = flags["seed-from"] || [];
  const [screenFile, varsFile, dsDir] = positionals;
  if (positionals.length !== 3 || screenFile === void 0 || varsFile === void 0 || dsDir === void 0 || [out, mapFlag, codeMapFlag, route, ...seedFiles].some((v) => v === "")) {
    console.error(USAGE);
    return 2;
  }
  const screen = readJson(screenFile, isScreenDoc);
  if (!("doc" in screen)) return cannotRead("the screen JSON", screenFile, screen.error);
  const olderExport = olderThanIndexed(screenFile);
  if (olderExport) console.error(`plan-skeleton: warn  ${olderExport}`);
  const varsRead = readJson(varsFile, isTokensDoc);
  if (!("doc" in varsRead) && !varsRead.missing) return cannotRead("the screen's variables", varsFile, varsRead.error);
  if (!("doc" in varsRead)) {
    const sibling = screenSiblingFile(screenFile, "vars");
    if (path12.resolve(sibling) !== path12.resolve(varsFile) && fs13.existsSync(sibling)) return cannotRead("the screen's variables", varsFile, `does not exist \u2014 did you mean ${sibling}?`);
    const dir = path12.dirname(path12.resolve(varsFile));
    if (!fs13.existsSync(dir)) return cannotRead("the screen's variables", varsFile, `does not exist, nor does its directory ${dir} \u2014 check the path`);
  }
  const doc = screen.doc, vars = "doc" in varsRead ? varsRead.doc : null;
  if (!vars) console.error(`plan-skeleton: no screen variables file at ${varsFile} \u2014 treated as none: a bound token takes the design system's variable of its name (keyless, with a note), else its value is null; re-pull the screen to get its .vars.json`);
  const hasDs = dsDir && fs13.existsSync(dsDir) && fs13.statSync(dsDir).isDirectory();
  if (!hasDs) console.error(`plan-skeleton: no design-system directory at ${dsDir} \u2014 token values come from ${vars ? "the screen's own .vars.json" : "nowhere (no .vars.json either: bound tokens' values are null)"}, and no catalog match was attempted (components[].catalog is null)`);
  const optional = (file, guard) => {
    if (!hasDs) return { doc: null };
    const r = readJson(file, guard);
    return "doc" in r ? r : r.missing ? { doc: null } : { error: r.error };
  };
  const dsFiles = designSystemFiles(dsDir);
  const dsRead = optional(dsFiles.tokens, isTokensDoc), catRead = optional(dsFiles.components, isComponentsCatalog), libRead = optional(dsFiles.componentsLibrary, isComponentsCatalog);
  if ("error" in dsRead) return cannotRead("the design system's tokens", dsFiles.tokens, dsRead.error);
  if ("error" in catRead) return cannotRead("the component catalog", dsFiles.components, catRead.error);
  if ("error" in libRead) return cannotRead("the library component catalog", dsFiles.componentsLibrary, libRead.error);
  const mapAt = findMapFile(process.cwd());
  const mapFile = mapFlag || (mapAt.missing ? void 0 : mapAt.rel);
  let mapKeys = /* @__PURE__ */ new Map();
  if (mapFile) {
    const m = readJson(mapFile, isCodeConnectMap);
    if (!("doc" in m)) return cannotRead("the component map", mapFile, m.error);
    mapKeys = mapKeysOf(m.doc);
  }
  const codeMapFile = codeMapFlag ?? (fs13.existsSync(CODE_MAP_FILE) ? CODE_MAP_FILE : void 0);
  let joins = null;
  if (codeMapFile) {
    const m = readJson(codeMapFile, anyJson);
    if (!("doc" in m)) return cannotRead("the code map", codeMapFile, m.error);
    const map = m.doc;
    if (!isCodeMap(map)) return cannotRead("the code map", codeMapFile, codeMapProblem(map) ?? "is not a code map");
    const files = [];
    for (const f of map.tokenFiles || []) {
      try {
        files.push({ rel: f, text: fs13.readFileSync(path12.resolve(f), "utf8") });
      } catch (e) {
        return cannotRead(`the code map's token file (${codeMapFile} tokenFiles)`, f, errMsg(e));
      }
    }
    const code = codeTokensOf(files);
    for (const w of code.warnings.slice(0, MAX_USAGE_WARNINGS)) console.error(`plan-skeleton: warn  [code-map] ${w}`);
    joins = { map, codeTokens: code.tokens };
  }
  const seeds = [];
  for (const f of seedFiles) {
    const r = readJson(f, anyJson);
    const parsed = "doc" in r ? parsePlan(r.doc) : null;
    if (!parsed || "error" in parsed) return cannotRead("the --seed-from plan", f, !("doc" in r) ? r.error : parsed && "error" in parsed ? parsed.error : "is not a plan");
    seeds.push({ file: f, plan: parsed.plan });
  }
  const seedAll = (plan) => seeds.map((sd) => {
    const n = seed(plan, sd.plan, path12.basename(sd.file));
    return `plan-skeleton: seeded ${n.tokens} token row(s), ${n.components} component row(s) from ${sd.file}` + (n.tokens || n.components ? " \u2014 review them (seededFrom)" : "");
  });
  const exp = screenExportOf(doc), root = screenRoots(doc)[0];
  const nodeId = exp?.nodeId || root?.id;
  const indexRow = findIndexRow(screenFile, nodeId);
  const fresh = skeleton({ doc, vars, ds: dsRead.doc, catalog: catRead.doc, library: libRead.doc, mapKeys, screenFile, cwd: process.cwd(), ...ifDefined("route", route), indexRow, joins });
  const c = fresh.counts;
  const lost = unreadableIn(screenRoots(doc)), lostLayers = lost.layers.filter((l) => !l.hidden), lostProps = lost.props.filter((p) => !p.hidden);
  if (lostLayers.length) console.error(`plan-skeleton: warn  the export is PARTIAL: Figma could not read ${lostLayers.length} layer(s) (${namedLayers(lostLayers)}) \u2014 their tokens and components are not in this plan; fix them in Figma and pull again`);
  if (lostProps.length) console.error(`plan-skeleton: warn  ${lostProps.length} instance(s) have no readable props (${namedLayers(lostProps)}) \u2014 their rows are marked propsUnreadable and have no codeUsage`);
  if (out && !fs13.existsSync(out)) {
    const why = newPlanProblem(out, nodeId, indexRow?.name ?? exp?.screen ?? root?.name ?? "");
    if (why) {
      console.error(`plan-skeleton: ${why} \u2014 nothing written`);
      return 2;
    }
  }
  if (!out) {
    for (const l of seedAll(fresh)) console.error(l);
    process.stdout.write(JSON.stringify(fresh, null, 2) + "\n");
  } else {
    const prevRead = readJson(out, anyJson);
    const parsed = "doc" in prevRead ? parsePlan(prevRead.doc) : null;
    const why = !("doc" in prevRead) ? prevRead.missing ? null : prevRead.error : parsed && "error" in parsed ? parsed.error : null;
    if (why) {
      console.error(`plan-skeleton: ${out} exists but ${why} \u2014 refusing to overwrite it`);
      return 1;
    }
    let done = { prev: null, dropped: { tokens: 0, components: 0, anchors: 0 }, swapped: [], other: [], seeded: [] };
    try {
      const changed = updatePlan(out, (raw) => {
        const prev2 = raw === null ? null : parsePlanText(raw, out);
        const { plan, dropped: dropped2, swapped: swapped2 } = merge(structuredClone(fresh), prev2);
        done = { prev: prev2, dropped: dropped2, swapped: swapped2, other: otherModuleOfEntry(plan.components || [], mapKeys), seeded: seedAll(plan) };
        return plan;
      });
      if (!changed) {
        const now = /* @__PURE__ */ new Date();
        fs13.utimesSync(out, now, now);
      }
    } catch (e) {
      console.error(`plan-skeleton: ${out}: ${errMsg(e)} \u2014 not written`);
      return 1;
    }
    for (const l of done.seeded) console.error(l);
    const { prev, dropped, swapped, other } = done;
    const some = (l) => l.slice(0, MAX_USAGE_WARNINGS).join("; ") + (l.length > MAX_USAGE_WARNINGS ? `; +${l.length - MAX_USAGE_WARNINGS} more` : "");
    if (swapped.length) console.error(`plan-skeleton: ${swapped.length} instance(s) show another component now, so what was filled in for the old one was dropped \u2014 decide them again: ${some(swapped)}`);
    if (other.length) console.error(`plan-skeleton: warn  ${other.length} row(s) hold a mapModule the component map gives for other properties of that component \u2014 unless you chose it, empty it and re-run: ${some(other)}`);
    console.error(`plan-skeleton: ${prev ? "merged into" : "wrote"} ${out}` + (prev ? ` (kept every filled field; dropped ${dropped.tokens} token row(s), ${dropped.components} component row(s), ${dropped.anchors} anchor(s) no longer in the export)` : ""));
  }
  console.error(`plan-skeleton: ${c.tokens} bound token(s) (${c.tokensVisible} on visible nodes), ${c.instances} visible instance(s), ${c.anchors} visible node anchor slot(s), ${c.hiddenNodes} hidden node(s) excluded, ${fresh.anchorsSuggested.length} suggested anchor root(s) (anchorsSuggested)`);
  const translated = fresh.components.filter((row) => row.codeUsage).length;
  const usageWarnings = [...new Set(fresh.components.flatMap((row) => (row.codeUsageWarnings || []).map((w) => `[${w.code}] ${w.message}`)))];
  const icons = fresh.components.filter((row) => row.codeUsage?.via === "icon-map").length;
  if (fresh.components.some((row) => row.codeUsage !== void 0)) console.error(`plan-skeleton: ${translated} instance(s) translated through the component map${icons ? ` or the code map's icons (${icons})` : ""} (codeUsage), ${usageWarnings.length} distinct warning(s)`);
  for (const w of usageWarnings.slice(0, MAX_USAGE_WARNINGS)) console.error(`plan-skeleton: warn  ${w}`);
  if (usageWarnings.length > MAX_USAGE_WARNINGS) console.error(`plan-skeleton: warn  \u2026 and ${usageWarnings.length - MAX_USAGE_WARNINGS} more (components[].codeUsageWarnings)`);
  if (joins) {
    const rows = fresh.tokens.filter((t) => t.codeJoin !== void 0);
    const by = (b) => rows.filter((t) => t.codeJoin?.by === b).length;
    const joinWarnings = [...new Set(rows.flatMap((t) => (t.codeJoinWarnings || []).map((w) => `[${w.code}] ${w.message}`)))];
    console.error(`plan-skeleton: ${rows.length - rows.filter((t) => t.codeJoin === null).length} of ${rows.length} visible token row(s) joined to the project's code (codeJoin: ${by("token-map")} by the code map's tokens, ${by("value")} by value, ${by("tailwind-scale")} by Tailwind scale), ${joinWarnings.length} left raw with a warning \u2014 a join is a lead for codeToken, not an answer`);
    for (const w of joinWarnings.slice(0, MAX_USAGE_WARNINGS)) console.error(`plan-skeleton: warn  ${w}`);
    if (joinWarnings.length > MAX_USAGE_WARNINGS) console.error(`plan-skeleton: warn  \u2026 and ${joinWarnings.length - MAX_USAGE_WARNINGS} more (tokens[].codeJoinWarnings)`);
  }
  return 0;
}
if (import.meta.main) runCli(main, { name: "plan-skeleton" });
export {
  USAGE,
  bindingsOf,
  buildComponents,
  buildTokens,
  main,
  mapKeysOf,
  merge,
  seed,
  skeleton
};

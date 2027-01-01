// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/verify-probe.ts
import fs15 from "node:fs";
import os4 from "node:os";
import path17 from "node:path";

// bridge/src/hash.ts
import crypto from "node:crypto";
var sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

// design-to-code/verify-probe.ts
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { parseArgs as parseArgs2 } from "node:util";
import { setTimeout as sleep8 } from "node:timers/promises";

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
var comp = (x, pct2) => x === void 0 || x === "none" ? 0 : x.endsWith("%") ? Number(x.slice(0, -1)) / 100 * pct2 : Number(x);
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
function fadedColor(css, opacity) {
  const c = opacity === void 0 || opacity >= 1 ? null : parseCssColor(css);
  return c && opacity !== void 0 ? formatHex({ ...c, a: c.a * opacity }) : css;
}

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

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
  const NUMBER2 = /^\d+(?:\.\d+)?$/;
  if (NUMBER2.test(s)) return Number(s);
  const upright = s.replace(/\b(?:italic|oblique)\b/gi, "").trim();
  if (NUMBER2.test(upright) && Number(upright) >= 100 && Number(upright) <= 1e3) return Number(upright);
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
var scaleText = (n) => `${Math.round(n * 1e4) / 1e4}x`;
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
var wrappersOf = (e) => (Array.isArray(e.wrappers) ? e.wrappers : []).filter((w) => isJsonObject(w) && typeof w.nodeId === "string" && Array.isArray(w.ancestorIds));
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
var pctText = (n) => n > 0 && n < 0.05 ? "<0.1" : (Math.round(n * 10) / 10).toFixed(1);
function emulationOf(flags, recorded = {}) {
  const dark = flags["color-scheme"] === void 0 ? recorded.colorScheme === "dark" : flags["color-scheme"] === "dark";
  const mobile = flags.mobile ? true : flags["no-mobile"] ? false : recorded.mobile === true;
  return { ...dark ? { colorScheme: "dark" } : {}, ...mobile ? { mobile: true } : {} };
}
var schemeProblem = (v) => v === void 0 || v === "light" || v === "dark" ? null : `--color-scheme must be light or dark, got '${v}'`;
var sameEmulation = (a, b) => a?.colorScheme === b?.colorScheme && a?.mobile === b?.mobile;
var isEmulated = (e) => !sameEmulation(e, {});
var emulationText = (e) => [...e?.colorScheme === "dark" ? ["dark mode"] : [], ...e?.mobile ? ["touch"] : []].join(", ") || "light mode, mouse";

// design-to-code/probe-fonts.ts
async function renderedFamilies(context, page, paths) {
  const out = /* @__PURE__ */ new Map();
  const alike = await askingAlike(page, paths);
  for (const [p, fonts] of await platformFonts(context, page, paths.filter((q) => !alike.has(q)))) {
    const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
    if (best && best.familyName) out.set(p, { family: best.familyName, face: best.postScriptName, ...best.isCustomFont ? { custom: true } : {} });
  }
  for (const [p, d] of await ownFamilies(context, page, new Map([...alike].flatMap(([q, own]) => own.length ? [[q, { paths: own, words: true }]] : [])))) out.set(p, d);
  return out;
}
async function askingAlike(page, paths) {
  if (!paths.length) return /* @__PURE__ */ new Map();
  const read2 = `(paths) => paths.map((p) => {
    let e = null;
    try { e = document.querySelector(p); } catch (err) { return null; }
    if (!e) return null;
    const family = getComputedStyle(e).fontFamily, own = [], known = new Map();
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let other = false, read = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.nodeValue || "").trim()) continue;
      if (++read > 4000) return null;
      const d = n.parentElement;
      if (!d) continue;
      let same = known.get(d);
      if (same === undefined) {
        same = d === e || getComputedStyle(d).fontFamily === family;
        known.set(d, same);
        if (same && own.length < 8) {
          const steps = [];
          for (let x = d; x !== e; x = x.parentElement) steps.unshift(CSS.escape(x.localName) + ":nth-child(" + (Array.prototype.indexOf.call(x.parentElement.children, x) + 1) + ")");
          own.push([p, ...steps].join(" > "));
        }
      }
      if (!same) other = true;
      if (other && own.length >= 8) break;
    }
    return other ? own : null;
  })`;
  const got = await page.evaluate(`(${read2})(${JSON.stringify(paths)})`).catch(() => null);
  const out = /* @__PURE__ */ new Map();
  if (Array.isArray(got)) paths.forEach((p, i) => {
    const own = got[i];
    if (Array.isArray(own)) out.set(p, own.filter((q) => typeof q === "string"));
  });
  return out;
}
var GENERIC_PICKS = { courier: { generic: "monospace", family: "Courier New" } };
var namedIn = (stack) => stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "").trim().toLowerCase()).filter((f) => f !== "");
function genericPick(drawn, stack, own = /* @__PURE__ */ new Set()) {
  const key = drawn && !drawn.custom ? drawn.family.trim().toLowerCase() : "", pick = Object.hasOwn(GENERIC_PICKS, key) ? GENERIC_PICKS[key] : void 0;
  if (!drawn || !pick) return null;
  const names = namedIn(stack);
  if (names.includes(key) || names.some((n) => own.has(n))) return { named: drawn.family, like: pick.family };
  return names.includes(pick.generic) ? { standIn: pick.family, drawn: drawn.family } : null;
}
async function ownFaces(page) {
  const families = await page.evaluate("Array.from(document.fonts).filter((f) => f.status === 'loaded').map((f) => String(f.family))").catch(() => []);
  return new Set(Array.isArray(families) ? families.flatMap((f) => typeof f === "string" ? namedIn(f) : []) : []);
}
var standInOf = (family) => {
  const key = family.trim().toLowerCase();
  return Object.hasOwn(GENERIC_PICKS, key) ? GENERIC_PICKS[key]?.family ?? null : null;
};
var standInWeight = (weight) => weight >= 600 ? 700 : 400;
function faceStyle(face) {
  const i = face.lastIndexOf("-");
  const tail = (i < 0 ? "" : face.slice(i + 1)).replace(/(MT|PS)$/, "").toLowerCase();
  const italic = /italic|oblique/.test(tail);
  const w = tail.replace(/italic|oblique/g, "");
  const table = [
    [/^(thin|hairline)$/, 100],
    [/^(extra|ultra)light$/, 200],
    [/^light$/, 300],
    [/^(regular|roman|book|normal|)$/, 400],
    [/^medium$/, 500],
    [/^(semi|demi)bold$/, 600],
    [/^bold$/, 700],
    [/^(extra|ultra)bold$/, 800],
    [/^(black|heavy)$/, 900]
  ];
  const hit = i < 0 ? void 0 : table.find(([re]) => re.test(w));
  return { weight: hit ? hit[1] : null, italic };
}
var drawnWeight = (face, asked) => face !== null && face >= Math.round(asked / 100) * 100 ? face : asked;
async function ownFamilies(context, page, groups) {
  const out = /* @__PURE__ */ new Map();
  if (!groups.size) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const { root } = await s.send("DOM.getDocument", { depth: 0 });
    const textsOf = async (p) => {
      const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: p });
      if (!nodeId) return [];
      const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
      const texts = (node.children ?? []).filter((n) => n.nodeType === 3 && n.nodeValue.trim() !== "").slice(0, 8);
      if (!texts.length) return [];
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: texts.map((n) => n.backendNodeId) });
      return nodeIds.map((id, i) => ({ nodeId: id, text: texts[i]?.nodeValue ?? "" }));
    };
    const markerOf = async (p) => {
      const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: p });
      if (!nodeId) return [];
      const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
      const marker = (node.pseudoElements ?? []).find((n) => n.pseudoType === "marker");
      if (!marker) return [];
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [marker.backendNodeId] });
      return nodeIds.map((id) => ({ nodeId: id, text: "" }));
    };
    const known = /* @__PURE__ */ new Map();
    await Promise.all([...groups].map(async ([key, { paths, words, marker }]) => {
      const all = (await Promise.all([...new Set(paths)].map(async (p) => {
        if (marker) return await markerOf(p).catch(() => []);
        const had = known.get(p) ?? textsOf(p).catch(() => []);
        known.set(p, had);
        return await had;
      }))).flat(), worded = words ? all.filter((t) => /[\p{L}\p{N}]/u.test(t.text)) : [];
      const texts = (worded.length ? worded : all).slice(0, 12);
      const by = /* @__PURE__ */ new Map();
      for (const fonts of await Promise.all(texts.map(async ({ nodeId }) => await s.send("CSS.getPlatformFontsForNode", { nodeId }).then((r) => r.fonts, () => [])))) for (const f of fonts) {
        const had = by.get(f.postScriptName);
        if (had) had.glyphs += f.glyphCount;
        else by.set(f.postScriptName, { family: f.familyName, face: f.postScriptName, glyphs: f.glyphCount, ...f.isCustomFont ? { custom: true } : {} });
      }
      const faces = [...by.values()].filter((f) => f.family).sort((a, b) => b.glyphs - a.glyphs);
      const best = words ? faces.find((f) => !/emoji/i.test(f.family)) : faces[0];
      if (best) out.set(key, { family: best.family, face: best.face, ...best.custom ? { custom: true } : {} });
    }));
  } finally {
    await s.detach().catch(() => void 0);
  }
  return out;
}
async function markerFamilies(context, page, items) {
  return await ownFamilies(context, page, new Map([...new Set(items)].map((p) => [p, { paths: [p], words: false, marker: true }])));
}
async function platformFonts(context, page, paths, within) {
  const out = /* @__PURE__ */ new Map();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const doc = await s.send("DOM.getDocument", { depth: 0 });
    let from = doc.root.nodeId;
    if (within !== void 0) {
      const host = await s.send("DOM.querySelector", { nodeId: from, selector: within });
      const root = host.nodeId ? (await s.send("DOM.describeNode", { nodeId: host.nodeId, depth: 1 })).node.shadowRoots?.[0] : void 0;
      if (!root) return out;
      from = (await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [root.backendNodeId] })).nodeIds[0] ?? 0;
    }
    for (const p of paths) {
      try {
        const q = await s.send("DOM.querySelector", { nodeId: from, selector: p });
        if (!q.nodeId) continue;
        const f = await s.send("CSS.getPlatformFontsForNode", { nodeId: q.nodeId });
        out.set(p, f.fonts);
      } catch {
      }
    }
  } finally {
    await s.detach().catch(() => void 0);
  }
  return out;
}
async function ownFonts(context, page, paths) {
  const out = /* @__PURE__ */ new Map();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const { root } = await s.send("DOM.getDocument", { depth: 0 });
    await Promise.all([...new Set(paths)].map(async (p) => {
      try {
        const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: p });
        if (!nodeId) return;
        const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
        const texts = (node.children ?? []).filter((n) => n.nodeType === 3 && n.nodeValue.trim() !== "").slice(0, 24);
        if (!texts.length) return;
        const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: texts.map((n) => n.backendNodeId) });
        const by = /* @__PURE__ */ new Map();
        for (const fonts of await Promise.all(nodeIds.map(async (id) => (await s.send("CSS.getPlatformFontsForNode", { nodeId: id })).fonts))) for (const f of fonts) {
          const had = by.get(f.postScriptName);
          if (had) had.glyphCount += f.glyphCount;
          else by.set(f.postScriptName, { familyName: f.familyName, postScriptName: f.postScriptName, isCustomFont: f.isCustomFont, glyphCount: f.glyphCount });
        }
        if (by.size) out.set(p, [...by.values()]);
      } catch {
      }
    }));
  } finally {
    await s.detach().catch(() => void 0);
  }
  return out;
}
var plain = (f) => f.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
var STAND_INS = {
  arial: ["liberationsans", "arimo", "helvetica"],
  helvetica: ["liberationsans", "arimo", "arial", "nimbussans", "texgyreheros"],
  timesnewroman: ["liberationserif", "tinos", "times"],
  times: ["liberationserif", "tinos", "timesnewroman", "nimbusroman"],
  couriernew: ["liberationmono", "cousine", "courier"]
};
var SYSTEM_CUTS = { sfpro: ["sfns"], sfprotext: ["sfns", "sfpro"], sfprodisplay: ["sfns", "sfpro"], sfmono: ["sfnsmono"], sfprorounded: ["sfnsrounded"] };
var FACE_WORDS = /^(variable|vf)?(thin|hairline|(extra|ultra|semi|demi)?light|regular|roman|book|normal|medium|demi|(semi|demi|extra|ultra)?bold|(extra|ultra)?black|heavy|w\d)?(italic|oblique)?$/;
var sameFont = (a, b) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short !== "" && long.startsWith(short) && FACE_WORDS.test(long.slice(short.length));
};
var GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont)$/;
var covers = (f, cp) => !f.unicodeRange || f.unicodeRange.split(",").some((r) => {
  const m = /^\s*u\+([0-9a-f?]+)(?:-([0-9a-f]+))?\s*$/i.exec(r), from = m?.[1];
  return from !== void 0 && cp >= parseInt(from.replace(/\?/g, "0"), 16) && cp <= parseInt(m?.[2] ?? from.replace(/\?/g, "f"), 16);
});
function facesOfStyle(faces, style) {
  const slanted = (s) => /^(italic|oblique)/.test(s ?? ""), own = faces.filter((f) => slanted(f.style) === slanted(style));
  return own.length ? own : faces;
}
function facesOfWeight(faces, weight) {
  if (weight === null) return faces;
  const range = (f) => {
    const [a = 400, b = a] = (f.weight ?? "400").split(/\s+/).map((v) => v === "normal" ? 400 : v === "bold" ? 700 : Number(v));
    return [Math.min(a, b), Math.max(a, b)];
  };
  const rank = (f) => {
    const [lo, hi] = range(f);
    if (weight >= lo && weight <= hi) return 0;
    if (lo > weight) return weight >= 400 && weight <= 500 && lo <= 500 ? lo - weight : (weight > 500 ? 0 : 2e3) + lo - weight;
    return (weight > 500 ? 2e3 : 1e3) + weight - hi;
  };
  const best = Math.min(...faces.map(rank));
  return faces.filter((f) => rank(f) === best);
}
function signFonts(family, drawn, text) {
  const fonts = drawn.filter((d) => d.familyName), want = plain(family), signs = Array.from(new Intl.Segmenter().segment(text), (s) => s.segment).filter((s) => !/[\p{L}\p{N}\s\x21-\x7e]/u.test(s)).length;
  const own = fonts.find((d) => plain(d.familyName) === want) ?? fonts.find((d) => d.isCustomFont) ?? [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
  const others = fonts.filter((d) => d.familyName !== own?.familyName), drawnBy = others.reduce((s, d) => s + d.glyphCount, 0);
  return drawnBy <= signs ? [...new Set(others.map((d) => d.familyName))] : [];
}
var besideSystemCut = (family, drawn) => {
  const cuts = SYSTEM_CUTS[plain(family)] ?? [], fonts = drawn.filter((d) => d.familyName);
  return fonts.some((d) => cuts.includes(plain(d.familyName))) && fonts.some((d) => !cuts.includes(plain(d.familyName)));
};
function glyphsOfOthers(text) {
  let n = 0;
  for (const { segment: s } of new Intl.Segmenter().segment(text)) if (!/^(?:[\t\n\f\r ]+|[\x21-\x7e])$/.test(s)) n += /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(s) ? 1 : Array.from(s).length * (/[\p{L}\p{M}]/u.test(s) ? 2 : 1);
  return n;
}
function emojiInPieces(text, drawn) {
  let whole = 0, pieces = 0;
  for (const { segment: s } of new Intl.Segmenter().segment(text)) if (/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(s)) {
    whole++;
    pieces += Array.from(s.replace(/[\u200d\ufe0e\ufe0f]/g, "")).length;
  }
  return Math.min(Math.max(0, drawn - whole), pieces - whole);
}
function fontNotDrawn(family, faces, drawn, text, weight = null, style = "normal", whole = false) {
  const fonts = [...drawn].filter((d) => d.familyName).sort((a, b) => b.glyphCount - a.glyphCount);
  const want = plain(family), css = normFamily(family) ?? "";
  if (!fonts.length || GENERIC.test(css)) return null;
  const named = (d) => {
    const got = plain(d.familyName);
    return sameFont(got, want) || (STAND_INS[want] ?? []).includes(got);
  };
  const others = fonts.filter((d) => !named(d));
  if (!others.length) return null;
  const chars = [...new Set(text)].filter((c) => c.trim() !== "").map((c) => c.codePointAt(0) ?? 0);
  const own = facesOfWeight(facesOfStyle(faces.filter((f) => normFamily(f.family) === css), style), weight);
  const has = (status, cp) => own.some((f) => f.status === status && covers(f, cp));
  const by = [...new Set(others.map((d) => d.familyName))].join(", ");
  if (chars.some((c) => has("error", c) && !has("loaded", c))) return { family: by, why: "failed" };
  if (others.length < fonts.length) return null;
  const cut2 = (d) => (SYSTEM_CUTS[want] ?? []).includes(plain(d.familyName));
  const beside = others.filter((d) => !cut2(d)), glyphs = (of) => of.reduce((s, d) => s + d.glyphCount, 0);
  const system = others.some(cut2) && (whole || !beside.some((d) => d.isCustomFont) && glyphs(beside) - emojiInPieces(text, glyphs(beside.filter((d) => /\bemoji\b/i.test(d.familyName)))) <= glyphsOfOthers(text));
  const missing = { family: by, why: "missing", ...system ? { fine: "system" } : {} };
  if (fonts.some((d) => d.isCustomFont)) return own.length ? null : missing;
  if (chars.some((c) => has("error", c))) return { family: by, why: "failed" };
  if (chars.some((c) => has("loading", c))) return { family: by, why: "loading" };
  return own.length ? null : missing;
}
var onMachine = (drawn, text) => /[A-Za-z0-9]/.test(text) ? null : { ...drawn, fine: "signs" };

// bridge/src/json-util.ts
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

// design-to-code/probe-signs.ts
var REACH = [[/^\p{Emoji_Presentation}|\ufe0f/u, [0.6, 1.4]], [/^\p{Extended_Pictographic}/u, [0.4, 1.4]], [/^\p{S}/u, [0.4, 1.2]]];
var reachOf = (sign) => REACH.find(([re]) => re.test(sign))?.[1] ?? [0.1, 1];
function setTexts(items) {
  try {
    const dt = window.__dt, host = document.createElement("dt-set"), root = host.attachShadow({ mode: "closed" });
    const put = (e, style) => {
      for (const [k2, v] of Object.entries(style)) e.style.setProperty(k2, v, "important");
      return e;
    };
    put(host, { all: "initial", display: "flex", position: "absolute", top: "0", left: "0", visibility: "hidden" });
    const all = put(document.createElement("div"), { all: "initial", display: "block", visibility: "hidden" }), first = (stack) => /^\s*("[^"]*"|'[^']*'|[^,]*)/.exec(stack)?.[1]?.replace(/["']/g, "").trim().toLowerCase() ?? "";
    let nth = 0;
    const made = items.map((item) => {
      const el = dt.find(item.path);
      if (!el) return null;
      const by = [];
      const walk = (e) => {
        let i = 0;
        for (const n of Array.from(e.childNodes)) {
          if (n.nodeType === 3) for (const ch of (n.nodeValue || "").replace(/\s+/g, "")) by.push({ ch: ch.toLowerCase(), e });
          const c = n.nodeType === 1 ? e.children[i++] : void 0;
          if (c && !/^(script|style|template|noscript|svg)$/i.test(c.tagName) && getComputedStyle(c).getPropertyValue("display").trim() !== "none") walk(c);
        }
      };
      walk(el);
      const bare = (t) => t.replace(/\s+/g, "").toLowerCase();
      if (!by.length || by.map((b) => b.ch).join("") !== bare(item.parts.map((p) => p.text).join(""))) return null;
      const box = put(document.createElement("div"), { all: "initial", display: "block", "white-space": "pre-wrap", "line-height": "3", width: item.room === void 0 ? "max-content" : `${item.room}px` });
      all.append(box);
      const signs = [], signOf = /* @__PURE__ */ new Map(), spacingOf2 = /* @__PURE__ */ new Map(), known = /* @__PURE__ */ new Map();
      const pieces = [];
      const newLine = () => {
        pieces.push([]);
      };
      newLine();
      let at = 0;
      for (const p of item.parts) for (const [i, line] of p.text.split("\n").entries()) {
        if (i) newLine();
        let last = null;
        for (const { segment: g } of new Intl.Segmenter().segment(line)) {
          const e = by[Math.min(at, by.length - 1)]?.e ?? el, sign = !/[\p{L}\p{N}\s\x21-\x7e]/u.test(g);
          at += Array.from(g.replace(/\s+/g, "")).length;
          if (last && !sign && (last.of === e || !g.trim())) {
            last.text += g;
            last.e.textContent = last.text;
            continue;
          }
          const s = getComputedStyle(e), get = (key2) => s.getPropertyValue(key2).trim(), stack = get("font-family"), own = p.family ?? item.family;
          const family = first(stack) === first(own) ? stack : `${p.family === void 0 ? own : JSON.stringify(p.family)}, ${stack}`, weight = String(p.weight ?? get("font-weight"));
          const span = put(document.createElement("span"), {
            all: "initial",
            "white-space": "inherit",
            "line-height": "inherit",
            "font-family": family,
            "font-size": `${p.size}px`,
            "font-weight": weight,
            "letter-spacing": `${p.spacing}px`,
            "text-transform": item.case ?? "none",
            "text-rendering": get("text-rendering") || "auto",
            "-webkit-locale": get("-webkit-locale") || "auto",
            ...item.ownFace ? { "font-style": get("font-style") } : {},
            ...item.ownFace === true ? { "font-variant": get("font-variant"), "font-feature-settings": get("font-feature-settings") } : {}
          });
          span.textContent = g;
          spacingOf2.set(span, p.spacing);
          pieces[pieces.length - 1]?.push(span);
          last = sign ? null : { e: span, of: e, text: g };
          if (!sign) continue;
          const key = JSON.stringify([g, family, weight]);
          let n = known.get(key);
          if (n === void 0) {
            known.set(key, n = nth++);
            signs.push({ nth: n, text: g });
            span.setAttribute("n", String(n));
          }
          signOf.set(span, { nth: n, size: p.size, w: 0 });
        }
      }
      for (const [i, spans] of pieces.entries()) {
        const line = put(document.createElement("div"), { all: "initial", display: "block", "white-space": "inherit", "line-height": "inherit", "text-indent": `${item.indents?.[i] ?? 0}px` });
        for (const s of spans) line.append(s);
        box.append(line);
      }
      return { pieces, signs, signOf, spacingOf: spacingOf2 };
    });
    root.append(all);
    document.documentElement.append(host);
    const k = host.currentCSSZoom || 1;
    return made.map((text) => {
      if (!text) return null;
      const { pieces, signs, signOf, spacingOf: spacingOf2 } = text;
      const rows = [], range = document.createRange();
      for (const spans of pieces) {
        let row = null;
        for (const span of spans) {
          const n = span.childNodes[0], spacing = spacingOf2.get(span) ?? 0, sign = signOf.get(span);
          if (!n) continue;
          for (const w of (n.nodeValue || "").matchAll(/\S+/g)) {
            range.setStart(n, w.index);
            range.setEnd(n, w.index + w[0].length);
            for (const q of Array.from(range.getClientRects())) {
              if (q.width <= 0) continue;
              const right = q.right / k - spacing;
              if (!row || (q.top + q.bottom) / 2 > row.bottom) rows.push(row = { l: q.left / k, r: right, bottom: q.bottom, signs: [] });
              row.l = Math.min(row.l, q.left / k);
              row.r = Math.max(row.r, right);
              row.bottom = Math.max(row.bottom, q.bottom);
              if (sign) row.signs.push({ ...sign, w: q.width / k - spacing });
            }
          }
        }
      }
      const left = Math.min(...rows.map((r) => r.l));
      return rows.length ? { rows: rows.map((r) => ({ w: r.r - left, signs: r.signs })), signs } : null;
    });
  } catch {
    return items.map(() => null);
  }
}
function unsetTexts() {
  try {
    for (const e of Array.from(document.querySelectorAll("dt-set"))) e.remove();
  } catch {
  }
}
function reachOfSigns(set, foreign, family) {
  const text = new Map(set.signs.map((s) => [s.nth, s.text])), r23 = (v) => Math.round(v * 100) / 100;
  const rows = set.rows.map((r) => {
    const signs2 = r.signs.filter((s) => foreign.has(s.nth)), by = (i) => signs2.reduce((sum, s) => sum + (i ? Math.max : Math.min)(0, reachOf(text.get(s.nth) ?? "")[i] * s.size - s.w), 0);
    return { w: r.w, from: r.w + by(0), to: r.w + by(1), signs: signs2.length };
  });
  const from = Math.max(...rows.map((r) => r.from)), signs = Math.max(...rows.filter((r) => r.to >= from).map((r) => r.signs));
  return signs > 0 ? { family, signs, as: r23(Math.max(...rows.map((r) => r.w))), from: r23(from), to: r23(Math.max(...rows.map((r) => r.to))) } : null;
}
function setItem(spec, path18, family) {
  const parts = (spec.runs ?? [{ text: spec.text ?? "" }]).map((r) => ({ text: r.text.replace(/\r\n?|[\u2028\u2029]/g, "\n"), size: r.size ?? (spec.runs ? void 0 : spec.fontSize), ...(r.weight ?? spec.fontWeight) === void 0 ? {} : { weight: r.weight ?? spec.fontWeight }, spacing: r.letterSpacing ?? spec.letterSpacing ?? 0, ...r.family === void 0 ? {} : { family: r.family } }));
  if (spec.list || !parts.every((p) => p.size !== void 0) || parts.reduce((s, p) => s + p.text.length, 0) > 5e3) return null;
  return { path: path18, parts, family, ...spec.lineRoom === void 0 ? {} : { room: spec.lineRoom }, ...spec.lineIndents ? { indents: spec.lineIndents } : {}, ...spec.textCase ? { case: { upper: "uppercase", lower: "lowercase", title: "capitalize" }[spec.textCase] } : {}, ...ifDefined("ownFace", spec.ownFace) };
}
async function signsOf(page, texts) {
  const items = texts.map((t) => setItem(t.spec, t.path, t.stack)), asked = items.filter((i) => i !== null);
  if (!asked.length) return texts.map(() => null);
  try {
    const set = await page.evaluate(setTexts, asked), all = set.flatMap((s) => s?.signs ?? []), pathOf = (nth) => `[n="${nth}"]`;
    const drawn = await platformFonts(page.context(), page, all.map((s) => pathOf(s.nth)), "dt-set:last-of-type");
    let at = 0;
    return texts.map((t, i) => {
      const read2 = items[i] ? set[at++] : null, by = (nth) => (drawn.get(pathOf(nth)) ?? []).map((d) => d.familyName);
      if (!read2) return null;
      const foreign = read2.signs.filter((s) => by(s.nth).some((f) => t.families.includes(f))).map((s) => s.nth);
      return reachOfSigns(read2, new Set(foreign), [...new Set(foreign.flatMap(by))].join(", "));
    });
  } finally {
    await page.evaluate(unsetTexts);
  }
}

// design-to-code/probe-page.ts
function collectCandidates(input) {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  const SKIP = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "META", "LINK"]);
  const norm = (s) => (s || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  const pageRect = (r) => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
  const pathOf = dt.paths();
  const all = document.body ? [document.body, ...Array.from(document.body.querySelectorAll("*"))].filter((e) => !SKIP.has(e.tagName)) : [];
  const orderOf = /* @__PURE__ */ new Map();
  all.forEach((e, i) => orderOf.set(e, i));
  const mapped = /* @__PURE__ */ new Map();
  const mappedIds = /* @__PURE__ */ new Set();
  const missingPaths = [];
  for (const t of input.pathTags || []) {
    mappedIds.add(t.nodeId);
    const e = dt.find(t.path);
    if (e && !mapped.has(e)) mapped.set(e, t.nodeId);
    else if (!e) missingPaths.push(t);
  }
  const tagOf = (e) => {
    const m = mapped.get(e);
    if (m !== void 0) return m;
    const v = e.getAttribute("data-dt-node");
    return v !== null && mappedIds.has(v) ? null : v;
  };
  const depthOf = (el) => {
    let d = 0;
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) d++;
    return el === document.body ? 0 : d + 1;
  };
  const css = (e, prop) => getComputedStyle(e).getPropertyValue(prop).trim();
  const memo = /* @__PURE__ */ new Map();
  const emptyClip = (e) => {
    const known = memo.get(e);
    if (known !== void 0) return known;
    const zero = e !== document.body && e !== document.documentElement && (e.clientWidth === 0 || e.clientHeight === 0) && /^(block|flow-root|flex|grid|list-item|table-cell|inline-(block|flex|grid))$/.test(css(e, "display")) && (e.clientWidth === 0 && css(e, "overflow-x") !== "visible" || e.clientHeight === 0 && css(e, "overflow-y") !== "visible") && !(css(e, "overflow-x") === "clip" && css(e, "overflow-y") === "clip" && parseFloat(css(e, "overflow-clip-margin").replace(/^[a-z-]+\s+/, "")) > 0);
    memo.set(e, zero);
    return zero;
  };
  const holds = (e) => ["transform", "translate", "rotate", "scale", "perspective", "filter", "backdrop-filter"].some((k) => {
    const v = css(e, k);
    return v !== "" && v !== "none";
  }) || /\b(transform|translate|rotate|scale|perspective|filter|backdrop-filter)\b/.test(css(e, "will-change")) || /\b(layout|paint|strict|content)\b/.test(css(e, "contain"));
  const inTopLayer = (e) => e.matches(":modal, :popover-open");
  const clippedAway = (el) => {
    let pos = css(el, "position");
    if (inTopLayer(el)) return false;
    for (let p = dt.parent(el); p; p = dt.parent(p)) {
      if (css(p, "display") === "contents") continue;
      const own = css(p, "position");
      if (!(pos === "fixed" && !holds(p) || pos === "absolute" && own === "static" && !holds(p))) {
        if (emptyClip(p)) return true;
        pos = own;
      }
      if (inTopLayer(p)) return false;
    }
    return false;
  };
  const faint = (el) => {
    for (let p = el; p; p = dt.parent(p)) {
      if (css(p, "display") !== "contents" && Number(css(p, "opacity")) === 0 && css(p, "opacity") !== "") return true;
      if (inTopLayer(p)) return false;
    }
    return false;
  };
  const overlays = (el) => {
    const parent = el.parentElement;
    if (!parent || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || faint(parent)) return false;
    const r = el.getBoundingClientRect();
    const meets = (e) => {
      const q2 = e.getBoundingClientRect();
      return q2.width > 0 && q2.height > 0 && q2.x < r.right && q2.right > r.x && q2.y < r.bottom && q2.bottom > r.y;
    };
    const generated = (e) => ["::before", "::after"].some((ps) => {
      const s = getComputedStyle(e, ps), v = (k) => s.getPropertyValue(k).trim();
      return !/^(none|normal)?$/.test(v("content")) && v("display") !== "none" && v("visibility") === "visible" && Number(v("opacity")) !== 0 && (!/^(["'])\s*\1$/.test(v("content")) || alphaOf2(v("background-color")) > 0 || !/^(none)?$/.test(v("background-image")) || !/^(none)?$/.test(v("box-shadow")) || ["top", "right", "bottom", "left"].some((k) => parseFloat(v(`border-${k}-width`)) > 0 && alphaOf2(v(`border-${k}-color`)) > 0));
    });
    if (generated(parent) || Array.from(parent.querySelectorAll("*")).some((e) => e !== el && dt.visible(e) && !faint(e) && (meets(e) || generated(e)))) return true;
    const q = parent.getBoundingClientRect();
    return Math.abs(q.width - r.width) <= 8 && Math.abs(q.height - r.height) <= 8 && (alphaOf2(css(parent, "background-color")) > 0 || !/^(none)?$/.test(css(parent, "background-image")) || parseFloat(css(parent, "border-top-width")) > 0 && alphaOf2(css(parent, "border-top-color")) > 0);
  };
  const drawsIn = (el) => {
    const all2 = [], add = (e) => {
      for (const k of [...Array.from(e.shadowRoot?.children ?? []), ...Array.from(e.children)]) {
        all2.push(k);
        add(k);
      }
    };
    add(el);
    const pictures = all2.filter((e) => /^(img|svg|canvas|object|video)$/i.test(e.tagName));
    return (pictures.length ? pictures : all2).some((e) => e.getClientRects().length > 0 && dt.visible(e) && !faint(e) && !clippedAway(e));
  };
  const cand = (el, withRange) => {
    const r = el.getBoundingClientRect();
    let rangeRect = null;
    const ctl = dt.controlText(el);
    if (withRange && ctl === null) {
      const range = document.createRange();
      range.selectNodeContents(el);
      rangeRect = pageRect(range.getBoundingClientRect());
    }
    const tagged2 = [];
    for (let p = el.parentElement; p; p = p.parentElement) {
      const v = tagOf(p);
      if (v !== null) tagged2.push(v);
    }
    const box = el.getClientRects().length > 0;
    const opacity0 = box && faint(el);
    return {
      path: pathOf(el),
      tag: el.tagName.toLowerCase(),
      dt: tagOf(el),
      ...mapped.has(el) ? { mapped: true } : {},
      rect: pageRect(r),
      rangeRect,
      flags: {
        box,
        visible: dt.visible(el),
        zeroSize: r.width === 0 || r.height === 0,
        inClosedDialog: el.closest("dialog:not([open])") !== null,
        inert: el.closest("[inert]") !== null,
        opacity0,
        clipped: box && clippedAway(el),
        collapsed: box && emptyClip(el),
        ...opacity0 && overlays(el) ? { overlay: true } : {},
        ...!box && css(el, "display") === "contents" && drawsIn(el) ? { contents: true } : {},
        ariaHidden: el.closest('[aria-hidden="true"]') !== null
      },
      taggedAncestors: tagged2,
      ownText: ctl === null ? norm(dt.ownText(el)) : "text" in ctl ? norm(ctl.text) : "",
      order: orderOf.get(el) ?? -1,
      depth: depthOf(el)
    };
  };
  let ctx = null;
  const alphaOf2 = (css2) => {
    const m = /^rgba?\(([^)]*)\)$/.exec(css2.trim());
    if (m) {
      const p = (m[1] || "").split(/[\s,/]+/).filter(Boolean);
      return p.length >= 4 ? Number(p[3]) : 1;
    }
    if (css2.trim() === "transparent") return 0;
    if (!ctx) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      ctx = c.getContext("2d", { willReadFrequently: true });
    }
    if (!ctx) return 1;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = css2;
    ctx.fillRect(0, 0, 1, 1);
    return (ctx.getImageData(0, 0, 1, 1).data[3] ?? 255) / 255;
  };
  const physical = Array.from(document.querySelectorAll("[data-dt-node]"));
  let tagEls = physical;
  if (input.pathTags) {
    const docOrder = /* @__PURE__ */ new Map();
    [document.documentElement, ...Array.from(document.documentElement.querySelectorAll("*"))].forEach((e, i) => docOrder.set(e, i));
    tagEls = [...physical.filter((e) => tagOf(e) !== null && !mapped.has(e)), ...mapped.keys()];
    tagEls.sort((a, b) => (docOrder.get(a) ?? -1) - (docOrder.get(b) ?? -1));
  }
  const tagged = tagEls.map((e) => cand(e, false));
  const canvasOf = () => {
    const de = document.documentElement;
    return { w: Math.max(de.getBoundingClientRect().width, de.scrollWidth, de.clientWidth), h: Math.max(de.getBoundingClientRect().height, de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight) };
  };
  const frames = {};
  for (const f of input.frames) {
    const sized = [];
    if (f.w !== null && f.h !== null && document.body) {
      let level = [document.body];
      for (let depth = 0; depth <= 8 && level.length; depth++) {
        const next = [];
        for (const el of level) {
          if (SKIP.has(el.tagName)) continue;
          const r = el.getBoundingClientRect();
          if (Math.abs(r.width - f.w) <= 2 && Math.abs(r.height - f.h) <= 2) {
            const cs = getComputedStyle(el);
            const background = cs.getPropertyValue("background-color"), backgroundImage = cs.getPropertyValue("background-image");
            sized.push({ ...cand(el, false), background, backgroundImage, paints: alphaOf2(background) > 0 || backgroundImage !== "" && backgroundImage !== "none" });
          }
          next.push(...Array.from(el.children));
        }
        level = next;
      }
    }
    frames[f.nodeId] = { sized };
  }
  const innermost = (els) => els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
  const wanted = new Set(input.texts);
  const wantedLower = /* @__PURE__ */ new Map();
  for (const t of wanted) {
    const k = t.toLowerCase();
    wantedLower.set(k, [...wantedLower.get(k) || [], t]);
  }
  const exact = /* @__PURE__ */ new Map(), caseless = /* @__PURE__ */ new Map(), ph = /* @__PURE__ */ new Map();
  const push = (m, k, e) => {
    const l = m.get(k);
    if (l) l.push(e);
    else m.set(k, [e]);
  };
  const walked = /* @__PURE__ */ new Set();
  if (wanted.size && document.body) for (const w of Array.from(document.body.querySelectorAll("br, select, textarea"))) for (let p = w.parentElement; p && !walked.has(p); p = p.parentElement) walked.add(p);
  if (wanted.size) {
    for (const el of all) {
      if (el.tagName === "OPTION" || el.tagName === "OPTGROUP") {
        const sel = el.closest("select");
        const c = sel ? dt.controlText(sel) : null;
        if (c !== null && "text" in c) continue;
      }
      const ctl = dt.controlText(el);
      const t = ctl !== null ? "text" in ctl ? norm(ctl.text) : "" : norm(walked.has(el) ? dt.shownText(el, false) : el.textContent);
      if (t) {
        if (wanted.has(t)) push(exact, t, el);
        for (const orig of wantedLower.get(t.toLowerCase()) || []) push(caseless, orig, el);
      }
      const p = el.getAttribute("placeholder");
      if (p !== null && wanted.has(norm(p))) push(ph, norm(p), el);
    }
  }
  const text = {}, placeholders = {};
  for (const t of wanted) {
    text[t] = { exact: innermost(exact.get(t) || []).map((e) => cand(e, true)), caseless: innermost(caseless.get(t) || []).map((e) => cand(e, true)) };
    placeholders[t] = (ph.get(t) || []).map((e) => cand(e, false));
  }
  const positions = {};
  const allRects = input.positions.length ? all.map((el) => pageRect(el.getBoundingClientRect())) : [];
  for (const p of input.positions) {
    const hits = all.filter((_el, i) => {
      const r = allRects[i];
      return !!r && Math.abs(r.x - p.x) <= 2 && Math.abs(r.y - p.y) <= 2 && Math.abs(r.w - p.w) <= 2 && Math.abs(r.h - p.h) <= 2;
    });
    positions[p.nodeId] = innermost(hits).map((e) => cand(e, false));
  }
  return {
    viewport: { w: innerWidth, h: innerHeight, scrollX, scrollY },
    tagged,
    frames,
    text,
    placeholders,
    positions,
    ...input.pathTags ? { pathTags: {
      found: mapped.size,
      missing: missingPaths,
      domTagged: physical.map((e) => {
        const c = { ...cand(e, false), dt: e.getAttribute("data-dt-node") };
        delete c.mapped;
        return c;
      }),
      canvas: canvasOf()
    } } : {}
  };
}
function measureElements(input) {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  const sizes = dt.sizes(), getComputedStyle2 = sizes.style;
  const px = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  const r23 = (n) => Math.round(n * 100) / 100;
  const pageRect = (r) => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
  const controlText = dt.controlText;
  const specText2 = (el) => {
    const c = controlText(el);
    if (c === null) return { text: dt.shownText(el) };
    return "text" in c ? { text: dt.asDrawn(el, c.text, getComputedStyle2(el)).replace(/\r\n?/g, "\n").replace(/[ \t\f]*\n[ \t\f]*/g, "\n").replace(/[ \t\f]+/g, " ").trim() } : c;
  };
  let ctx = null;
  const rgba = (css) => {
    const s = css.trim();
    if (!s) return null;
    if (/^rgba?\(/.test(s) || s === "transparent") return s;
    if (!ctx) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      ctx = c.getContext("2d", { willReadFrequently: true });
    }
    if (!ctx) return s;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    const [r = 0, g = 0, b = 0, a = 255] = [d[0], d[1], d[2], d[3]];
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a / 255 * 1e3) / 1e3})`;
  };
  const ownText = (el) => dt.ownText(el).trim();
  const elementsWithOwnText = (el) => {
    const out = [];
    const walk = (e) => {
      const t = e.tagName === "SELECT" || e.tagName === "TEXTAREA" ? controlText(e) : null;
      if (t !== null && "text" in t) {
        if (t.text.trim()) out.push(e);
        return;
      }
      if (ownText(e)) out.push(e);
      for (const c of Array.from(e.children)) walk(c);
    };
    walk(el);
    return out;
  };
  const textOwner = (el) => {
    const owners = elementsWithOwnText(el);
    const mixed = owners.length > 1;
    let cur = el;
    for (; ; ) {
      if (ownText(cur) || controlText(cur) !== null) return { owner: cur, mixed };
      const kids = Array.from(cur.children);
      const only = kids.length === 1 ? kids[0] : void 0;
      if (!only) break;
      cur = only;
    }
    const first = owners[0];
    return first ? { owner: first, mixed } : null;
  };
  const piecesOf = (el) => {
    const out = [];
    const walk = (e) => {
      let k = 0;
      for (const n of Array.from(e.childNodes)) {
        if (n.nodeType === 3) {
          if (n.nodeValue) out.push({ n, by: e });
          continue;
        }
        if (n.nodeType !== 1) continue;
        const c = e.children[k++];
        if (!c) continue;
        const tag = c.tagName.toLowerCase();
        if (tag === "br") {
          if (dt.visible(c) || c.getClientRects().length > 0) out.push({ n: null, by: e });
          continue;
        }
        if (/^(svg|script|style|template|noscript|title)$/.test(tag) || controlText(c) !== null) continue;
        const contents = getComputedStyle2(c).getPropertyValue("display").trim() === "contents";
        if (!contents && (c.getClientRects().length === 0 || Number(getComputedStyle2(c).getPropertyValue("opacity")) === 0)) continue;
        walk(c);
      }
    };
    walk(el);
    return out.filter((p) => p.n === null || dt.inks(p.by, getComputedStyle2(p.by)));
  };
  const wordsOf = (pieces, el) => dt.showSpaces(pieces.map((p) => p.n === null ? "\uFDD0" : dt.markSpaces(p.n.nodeValue || "", getComputedStyle2(p.by))).join(""), getComputedStyle2(el));
  const flatWords = (t) => t.replace(/\s+/g, " ").trim().toLowerCase();
  const holderOf2 = (el, words) => {
    const flat = (t) => t.replace(/\s+/g, " ").trim().toLowerCase();
    const want = flat(words), kids = Array.from(el.children);
    for (const n of controlText(el) === null ? Array.from(el.childNodes) : []) {
      const child = n.nodeType === 3 ? void 0 : kids.find((c) => c === n);
      const t = n.nodeType === 3 ? flat(n.nodeValue || "") : "";
      if (t && (t.startsWith(want) || want.startsWith(t))) return el;
      const found = child && (dt.visible(child, { opacity: true }) || getComputedStyle2(child).getPropertyValue("display").trim() === "contents") ? holderOf2(child, words) : null;
      if (found) return found;
    }
    return null;
  };
  const SHAPES2 = "path, rect, circle, ellipse, polygon, polyline, line, use, text";
  const grids = /* @__PURE__ */ new Map();
  const gridOf = (table) => {
    const show = (e) => getComputedStyle2(e).getPropertyValue("display").trim();
    const span = (e, name, most) => {
      const n = parseInt(e.getAttribute(name) ?? "", 10);
      return Number.isFinite(n) && n >= 0 ? Math.min(n, most) : 1;
    };
    const generated = (e) => ["::before", "::after"].some((p) => {
      const s = getComputedStyle2(e, p), v = (k) => s.getPropertyValue(k).trim(), c = v("content");
      return c !== "" && c !== "none" && c !== "normal" && v("display") !== "none" && !/^(absolute|fixed)$/.test(v("position"));
    });
    const parts = (e, allowed) => {
      const kids = Array.from(e.children).filter((c) => show(c) !== "none" && !/^(absolute|fixed)$/.test(getComputedStyle2(c).getPropertyValue("position").trim()));
      return generated(e) || kids.some((c) => !allowed.test(show(c))) ? null : kids;
    };
    if (!/^(inline-)?table$/.test(show(table))) return null;
    const top = parts(table, /^table-(caption|column|column-group|row|row-group|header-group|footer-group)$/);
    if (!top) return null;
    const groups = [];
    let head = false, foot = false;
    for (const g of top) {
      const d = show(g);
      if (/^table-(caption|column|column-group)$/.test(d)) continue;
      const rows = d === "table-row" ? [g] : parts(g, /^table-row$/);
      if (!rows || rows.some((r) => getComputedStyle2(r).getPropertyValue("visibility").trim() === "collapse")) return null;
      const rank = d === "table-header-group" && !head ? 0 : d === "table-footer-group" && !foot ? 2 : 1;
      if (rank === 0) head = true;
      if (rank === 2) foot = true;
      const last = groups[groups.length - 1];
      if (d === "table-row" && last && last.rank === 3) last.rows.push(g);
      else groups.push({ rank: d === "table-row" ? 3 : rank, rows });
    }
    const grid = { rows: [], trs: [], spans: /* @__PURE__ */ new Map() };
    for (const g of [...groups.filter((x) => x.rank === 0), ...groups.filter((x) => x.rank === 1 || x.rank === 3), ...groups.filter((x) => x.rank === 2)]) {
      const first = grid.rows.length, end = first + g.rows.length;
      for (let r = first; r < end; r++) grid.rows[r] = [];
      for (const [k, tr] of g.rows.entries()) {
        const row = first + k, cells = parts(tr, /^table-cell$/);
        grid.trs[row] = tr;
        if (!cells) return null;
        let col = 0;
        for (const c of cells) {
          while (grid.rows[row]?.[col]) col++;
          const cols = Math.max(1, span(c, "colspan", 1e3)), rs = span(c, "rowspan", 65534), rows = rs === 0 ? end - row : Math.min(rs, end - row);
          for (let y = row; y < row + rows; y++) for (let x = col; x < col + cols; x++) {
            const slots = grid.rows[y];
            if (!slots || slots[x]) return null;
            slots[x] = c;
          }
          grid.spans.set(c, { row, col, rows, cols });
          col += cols;
        }
      }
    }
    return grid;
  };
  const mappedIds = input.mapped ? new Map(input.mapped.flatMap((t) => {
    const e = dt.find(t.path);
    return e ? [[e, t.nodeId]] : [];
  })) : null;
  return input.items.map((item) => {
    const styles = {};
    const unmeasured = {};
    const res = { nodeId: item.nodeId, found: false, styles, unmeasured };
    const el = dt.find(item.path);
    const put = (k, v, why) => {
      if (v === null || v === void 0) {
        styles[k] = null;
        unmeasured[k] = why;
      } else styles[k] = v;
    };
    if (!el) {
      for (const k of input.keys) put(k, null, "the element was gone when measured");
      return res;
    }
    res.found = true;
    const cs = getComputedStyle2(el);
    const tag = el.tagName.toLowerCase();
    const rect = pageRect(el.getBoundingClientRect());
    const fr = input.frameRect;
    let typo = el, typoCs = cs;
    const partHolder = item.firstPart !== void 0 ? holderOf2(el, item.firstPart) : null, partCs = partHolder ? getComputedStyle2(partHolder) : null;
    let shownWords = null;
    let textBox = null, textBoxWhy = item.isPlaceholder ? "an input placeholder: its characters are not in the DOM (see placeholderText)" : "not a TEXT node";
    const partOf = (by, text) => {
      const s = getComputedStyle2(by), lines = /* @__PURE__ */ new Set();
      for (let a = by; a; a = a.parentElement) {
        const v = getComputedStyle2(a), get = (k) => v.getPropertyValue(k).trim();
        for (const l of get("text-decoration-line").split(" ")) if (l === "underline" || l === "line-through") lines.add(l);
        if (a === el || /^inline-/.test(get("display"))) break;
      }
      const high = (e) => parseFloat(getComputedStyle2(e).getPropertyValue("line-height")), line = Math.max(high(by), high(el));
      return {
        text,
        path: dt.path(by),
        letterSpacing: px(s.getPropertyValue("letter-spacing")) ?? 0,
        ...Number.isFinite(line) ? { lineHeight: r23(line) } : {},
        case: { uppercase: "upper", lowercase: "lower", capitalize: "title" }[s.getPropertyValue("text-transform").trim()] ?? "",
        color: rgba(s.getPropertyValue("color")),
        size: px(s.getPropertyValue("font-size")),
        weight: parseFloat(s.getPropertyValue("font-weight")) || 400,
        italic: /italic|oblique/.test(s.getPropertyValue("font-style")),
        decoration: ["underline", "line-through"].filter((l) => lines.has(l)).join(" "),
        family: s.getPropertyValue("font-family")
      };
    };
    if (item.element) {
      textBoxWhy = "one run of its element's text, read by the capture's walk";
      styles.parts = [partOf(el, "")];
    } else if (item.isText && !item.isPlaceholder && controlText(el) !== null) textBoxWhy = `a form control (<${tag}>) draws its value itself: no Range reaches its characters`;
    else if (item.isText && !item.isPlaceholder) {
      const own = textOwner(el);
      if (own) {
        typo = own.owner;
        const shownFirst = item.whole ? piecesOf(el).find((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "") : void 0;
        if (shownFirst) typo = shownFirst.by;
        if (item.ownStyle) typo = el;
        typoCs = getComputedStyle2(typo);
        res.textFrom = typo.tagName.toLowerCase();
        if (own.mixed) res.textFromMixed = true;
        if (controlText(typo) !== null) textBoxWhy = `its text is a form control's (<${typo.tagName.toLowerCase()}>), which draws its value itself: no Range reaches its characters`;
        const all = item.whole || item.words !== void 0 ? piecesOf(el) : [];
        const packed = (t) => input.capture || input.mapped ? flatWords(t) : t.replace(/\s+/g, "").toLowerCase();
        const whole = item.whole === true || own.mixed && item.words !== void 0 && packed(wordsOf(all, el)) === packed(item.words);
        const judged = !input.capture && !input.mapped;
        const pieces = controlText(typo) !== null ? [] : whole ? all : Array.from(typo.childNodes).flatMap((n) => n.nodeType === 3 ? [{ n, by: typo }] : judged && n.nodeType === 1 && n.tagName.toLowerCase() === "br" ? [{ n: null, by: typo }] : []);
        if (item.whole) {
          shownWords = wordsOf(all, el);
          styles.parts = all.flatMap((p) => p.n !== null && (p.n.nodeValue || "").trim() ? [partOf(p.by, p.n.nodeValue || "")] : []);
          if (!all.some((p) => p.by === el && p.n !== null && (p.n.nodeValue || "").trim())) styles.ownPart = partOf(el, "");
        }
        const exactly = (of, w) => {
          const pen = document.createElement("canvas").getContext("2d");
          if (!pen || pen.textRendering === void 0) return null;
          const wide = (t, how) => {
            pen.textRendering = how;
            return pen.measureText(t).width;
          };
          const lines = [{ drawn: 0, own: 0 }];
          for (const { n, by } of of) {
            const bs = getComputedStyle2(by), v = n?.nodeValue || "";
            if (n === null) lines.push({ drawn: 0, own: 0 });
            pen.font = bs.getPropertyValue("font") || ["font-style", "font-weight", "font-size", "font-family"].map((k) => bs.getPropertyValue(k).trim()).join(" ");
            const each = [...new Set(v.replace(/\s+/g, ""))].slice(0, 100).map((ch) => [wide(ch, "auto"), wide(ch, "geometricPrecision")]);
            const whole2 = bs.getPropertyValue("text-rendering").trim() !== "geometricPrecision" && each.some(([x, y]) => Math.abs(x - y) > 0.01) && each.every(([x, y]) => Math.abs(x - y) <= 0.01 || Math.abs(x - Math.round(x)) < 0.01);
            for (const [i, l] of (readStyle(by).kept ? v.split(/\r\n?|\n/) : [v]).entries()) {
              if (i) lines.push({ drawn: 0, own: 0 });
              const at = lines[lines.length - 1], t = l.replace(/\s+/g, " ").slice(0, 2e3);
              if (!at || !t.trim()) continue;
              for (const word of t.split(/( )/)) if (word) {
                const own3 = wide(word, "geometricPrecision");
                at.own += own3;
                at.drawn += whole2 ? wide(word, "auto") : own3;
              }
            }
          }
          const { drawn, own: own2 } = lines.reduce((x, l) => l.drawn > x.drawn ? l : x), more = drawn > 0 ? (own2 - drawn) * Math.min(1, w / drawn) : 0;
          return Math.abs(more) > 0.2 ? r23(w + more) : null;
        };
        let left = Infinity, right = -Infinity, words = "";
        let first = null, last = null;
        const lineIn = (letters, tails) => letters ? tails ? item.tailSpec ? /\S(?:[^\r\n]*[^ \r\n])?/g : /\S(?:[^\r\n]*\S)?/g : /\S[^\r\n]*/g : item.tailSpec ? /^[^\r\n]*[^ \r\n]/gm : /^[^\r\n]*\S/gm;
        const styleOf = /* @__PURE__ */ new Map();
        const readStyle = (by) => {
          const known = styleOf.get(by);
          if (known) return known;
          const bs = getComputedStyle2(by);
          const collapse = (bs.getPropertyValue("white-space-collapse").trim() || bs.getPropertyValue("white-space").trim()).split(" ")[0] || "";
          const kept = /^(preserve|break-spaces|pre|pre-wrap)$/.test(collapse);
          const letters = item.indentSpec === "ink" || item.indentSpec === void 0 && kept;
          let decorated = false;
          for (let e = by; e && !decorated; e = e.parentElement) {
            const s = getComputedStyle2(e), get = (k) => s.getPropertyValue(k).trim();
            decorated = !/^(none)?$/.test(get("text-decoration-line")) && !/^rgba\([^)]*,\s*0\)$|\/\s*0\)$/.test(get("text-decoration-color"));
            if (/^inline-/.test(get("display")) || !/^(none)?$/.test(get("float")) || /^(absolute|fixed)$/.test(get("position"))) break;
          }
          const tails = (kept || item.indentSpec === "ink") && !decorated;
          const read2 = { kept, letters, tails, decorated, lineOf: lineIn(letters, tails) };
          styleOf.set(by, read2);
          return read2;
        };
        const drawnEnds = (read2, v) => {
          const letters = read2.letters || item.indentSpec === void 0 && /(?:^|[\r\n])[ \t\f]*[^\S \t\r\n\f]/.test(v), tails = read2.tails || !read2.decorated && /[^\S \t\r\n\f][ \t\f]*(?:$|[\r\n])/.test(v);
          return letters === read2.letters && tails === read2.tails ? read2 : { ...read2, letters, tails, lineOf: lineIn(letters, tails) };
        };
        const starts = [];
        let unwrapped = !own.mixed, lineEnd = true;
        for (const n of Array.from(typo.childNodes)) {
          if (n.nodeType === 3 && (n.nodeValue || "").trim()) {
            if (!lineEnd) unwrapped = false;
            lineEnd = false;
          } else if (n.nodeType === 1) {
            if (n.tagName.toLowerCase() === "br") lineEnd = true;
            else unwrapped = false;
          }
        }
        for (const { n, by } of pieces) {
          if (n === null) continue;
          const v = n.nodeValue || "";
          if (!v.trim()) continue;
          const read2 = readStyle(by), { letters, tails, lineOf } = read2.kept || input.capture || input.mapped ? read2 : drawnEnds(read2, v);
          const indented = letters && (item.indentSpec === "ink" || /(?:^|[\r\n])[^\S\r\n]/.test(v));
          if (!indented) unwrapped = false;
          const whole2 = document.createRange();
          whole2.selectNodeContents(n);
          const rowsOf = (r) => new Set(Array.from(r.getClientRects()).filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
          const trim = judged && item.inkSpec === true && read2.kept && /\S[^\S\r\n]*[\r\n]+[^\S\r\n]*\S/.test(v) || indented || tails && (/[^\S\r\n](?:[\r\n]|$)/.test(v) || rowsOf(whole2) > v.split(/\r\n?|\n/).filter((l) => /[^\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(l)).length);
          for (const line of trim ? v.matchAll(lineOf) : [null]) {
            const range = line ? document.createRange() : whole2;
            const to = (from, end) => {
              range.setStart(n, from);
              range.setEnd(n, end);
              return range;
            };
            const rows = () => rowsOf(range);
            if (line) to(line.index, line.index + line[0].length);
            const rr = pageRect(range.getBoundingClientRect());
            if (rr.w <= 0) continue;
            let x0 = rr.x, x1 = rr.x + rr.w;
            if (line && tails && rows() > 1) {
              let l = Infinity, r = -Infinity;
              for (const word of line[0].matchAll(item.tailSpec ? /[^ ]+/g : /\S+/g)) {
                const w = pageRect(to(line.index + word.index, line.index + word.index + word[0].length).getBoundingClientRect());
                if (w.w > 0) {
                  l = Math.min(l, w.x);
                  r = Math.max(r, w.x + w.w);
                }
              }
              if (l < r) {
                x1 = r;
                if (letters) x0 = l;
              }
            }
            const said = judged && line ? line[0] : v;
            if (x0 < left) {
              left = x0;
              first = { by, text: said };
            }
            if (x1 > right) {
              right = x1;
              last = { by, text: said };
            }
            if (line && indented) {
              const rest = item.indentSpec === "ink" ? 0 : /^[^\S\r\n]*/.exec(v.slice(line.index + line[0].length))?.[0].length ?? 0;
              to(Math.max(v.lastIndexOf("\n", line.index), v.lastIndexOf("\r", line.index)) + 1, line.index + line[0].length + rest);
              if (rows() > 1) unwrapped = false;
              starts.push({ x: x0, ch: Array.from(line[0])[0] ?? "" });
            }
          }
          words += v;
        }
        let top = null;
        const heights = new Set(item.whole ? pieces.flatMap((p) => p.n !== null && (p.n.nodeValue || "").trim() ? [p.by] : []).map((e) => {
          const s = getComputedStyle2(e), get = (k) => s.getPropertyValue(k).trim();
          return [get("font-size"), Math.max(parseFloat(get("line-height")) || 0, parseFloat(cs.getPropertyValue("line-height")) || 0), e === el ? "baseline" : get("vertical-align"), e === el || get("position") === "static" ? "" : get("top") + get("bottom"), getComputedStyle2(e, "::first-letter").getPropertyValue("font-size")].join();
        }) : []);
        const lead = heights.size === 1 && (!item.whole || getComputedStyle2(el, "::first-letter").getPropertyValue("font-size") === cs.getPropertyValue("font-size")) ? pieces.find((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "") : void 0;
        if (lead?.n) {
          const range = document.createRange(), v = lead.n.nodeValue || "", at = v.search(/\S/);
          range.setStart(lead.n, at);
          range.setEnd(lead.n, at + 1);
          const r = Array.from(range.getClientRects()).find((q) => q.width > 0), high = (e) => parseFloat(getComputedStyle2(e).getPropertyValue("line-height")), line = Math.max(high(lead.by), high(el));
          if (r) top = r.top + scrollY - (Number.isFinite(line) ? (line - r.height) / 2 : 0);
        }
        let cut2 = false;
        if (item.whole && cs.getPropertyValue("text-overflow").trim().endsWith("ellipsis") && cs.getPropertyValue("overflow-x").trim() !== "visible" && el.scrollWidth > el.clientWidth && cs.getPropertyValue("direction").trim() !== "rtl") {
          const edge = rect.x + (el.clientLeft + el.clientWidth) * sizes.of(el) - (px(cs.getPropertyValue("padding-right")) ?? 0);
          if (right > edge + 1 && left < edge) {
            right = edge;
            cut2 = true;
          }
        }
        let room = 0;
        if (item.whole) {
          const inner = /* @__PURE__ */ new Set();
          for (const p of pieces) for (let e = p.by; e && e !== el; e = e.parentElement) inner.add(e);
          for (const e of inner) for (const k of ["margin-left", "border-left-width", "padding-left", "padding-right", "border-right-width", "margin-right"]) room += px(getComputedStyle2(e).getPropertyValue(k)) ?? 0;
        }
        if (Number.isFinite(left)) {
          const after = judged ? px(getComputedStyle2(last?.by ?? typo).getPropertyValue("letter-spacing")) ?? 0 : 0, exact = judged ? exactly(pieces, right - left - after) : null;
          const asked = (e) => {
            const s = getComputedStyle2(e);
            return `${s.getPropertyValue("font-family")} ${s.getPropertyValue("letter-spacing")}`;
          };
          const several2 = judged && new Set(pieces.filter((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "").map((p) => asked(p.by))).size > 1;
          const pen = item.inkSpec ? document.createElement("canvas").getContext("2d") : null;
          let ink;
          if (pen) {
            const bearings = (by, text) => {
              const bs = getComputedStyle2(by), tt = bs.getPropertyValue("text-transform").trim(), cased = (t) => tt === "uppercase" ? t.toUpperCase() : tt === "lowercase" ? t.toLowerCase() : t;
              const font = bs.getPropertyValue("font") || (input.capture || input.mapped ? "" : ["font-style", "font-weight", "font-size", "font-family"].map((k) => bs.getPropertyValue(k).trim()).join(" "));
              const inFont = (ch) => {
                pen.font = font;
                const m = pen.measureText(ch), [l = 0, r = m.width] = [m.actualBoundingBoxLeft, m.actualBoundingBoxRight];
                const large = judged && Number.isInteger(l) && Number.isInteger(r) ? font.replace(/([\d.]+)px/, (_all, px2) => `${Number(px2) * 20}px`) : font;
                if (large === font) return m;
                pen.font = large;
                const b = pen.measureText(ch), k = b.width > 0 ? m.width / b.width : 0;
                return k > 0 ? { width: m.width, actualBoundingBoxLeft: (b.actualBoundingBoxLeft ?? 0) * k, actualBoundingBoxRight: (b.actualBoundingBoxRight ?? b.width) * k } : m;
              };
              return { chars: Array.from(cased(text.trim())), start: (ch) => -(inFont(Array.from(cased(ch))[0] ?? "").actualBoundingBoxLeft ?? 0), stop: (ch) => {
                const z = inFont(ch);
                return z.width - (z.actualBoundingBoxRight ?? z.width);
              } };
            };
            const from = bearings(whole && first ? first.by : typo, whole && first ? first.text : words), to = whole && last ? bearings(last.by, last.text) : from;
            const stop = to.stop(to.chars[to.chars.length - 1] ?? "");
            const edge = starts.filter((l) => l.x - left < 0.5).map((l) => l.ch);
            const start = edge.length ? Math.min(...[...new Set(edge)].map(from.start)) : from.start(from.chars[0] ?? "");
            const spaced = judged ? after : item.whole && !cut2 ? px(getComputedStyle2(whole && last ? last.by : typo).getPropertyValue("letter-spacing")) ?? 0 : 0;
            if (Number.isFinite(start) && Number.isFinite(stop)) ink = { x: r23(left + start - fr.x), w: r23(right - left - start - stop - spaced) };
          }
          textBox = {
            x: r23(left - fr.x),
            w: r23(right - left - after),
            ...after ? { after } : {},
            ...several2 ? { several: true } : {},
            ...exact !== null ? { exact } : {},
            ...ink ? { ink } : {},
            ...unwrapped ? { unwrapped } : {},
            ...room > 0 ? { room: r23(room) } : {},
            ...top !== null ? { y: r23(top - fr.y) } : {},
            ...cut2 ? { slack: { w: 2 * (px(typoCs.getPropertyValue("font-size")) ?? 16), why: "the page cuts it off with an ellipsis: where its last letter ends is not read" } } : {}
          };
        } else if (controlText(typo) === null) textBoxWhy = "the text's own characters have no rendered box";
      } else textBoxWhy = "the element holds no text";
    }
    const sides = (prop) => ["top", "right", "bottom", "left"].map((s) => px(cs.getPropertyValue(prop(s))));
    let strokeMemo;
    const transparentColour = (c) => c === null || c === "transparent" || /^rgba\([^,]+,[^,]+,[^,]+,\s*0(?:\.0+)?%?\s*\)$/.test(c) || /\/\s*0(?:\.0+)?%?\s*\)$/.test(c);
    if (item.layersSpec) {
      const picture = (v) => v !== "" && v !== "none" && (/url\(|image\(/.test(v) || (v.match(/rgba?\([^)]*\)|color\([^)]*\)|okl\w+\([^)]*\)/g) ?? ["?"]).some((c) => c === "?" || !transparentColour(c)));
      const drawn = (e, ps) => {
        const s = getComputedStyle2(e, ps), bg = s.getPropertyValue("background-image").trim();
        return picture(bg) || !/^(transparent|rgba\([^)]*,\s*0\))?$/.test(s.getPropertyValue("background-color").trim());
      };
      const generated = (ps) => {
        const s = getComputedStyle2(el, ps), c = s.getPropertyValue("content").trim();
        return c !== "" && c !== "none" && c !== "normal" && s.getPropertyValue("display") !== "none" && drawn(el, ps);
      };
      const own = cs.getPropertyValue("background-image").trim(), box = el.getBoundingClientRect();
      styles.layersOver = picture(own) || cs.getPropertyValue("box-shadow").includes("inset") || generated("::before") || generated("::after") || Array.from(el.querySelectorAll("*")).slice(0, 500).some((c) => {
        const r = c.getBoundingClientRect();
        return r.left <= box.left + 2 && r.top <= box.top + 2 && r.right >= box.right - 2 && r.bottom >= box.bottom - 2 && dt.visible(c, { sized: true, opacity: true }) && drawn(c, null);
      });
    }
    const splitTop = (v, sep) => {
      const out = [];
      let depth = 0, cur = "";
      for (const ch of v) {
        if (ch === "(") depth++;
        else if (ch === ")") depth = Math.max(0, depth - 1);
        if (depth === 0 && sep.test(ch)) {
          if (cur.trim()) out.push(cur.trim());
          cur = "";
        } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    };
    const drawnStroke = () => {
      if (strokeMemo !== void 0) return strokeMemo;
      strokeMemo = null;
      if (sides((s) => `border-${s}-width`).some((w) => w !== 0)) return strokeMemo;
      const rings = [];
      const shadow = cs.getPropertyValue("box-shadow").trim();
      if (shadow && shadow !== "none") {
        for (const entry of splitTop(shadow, /,/)) {
          const lens = [];
          let inset = false, colour = "";
          for (const tok of splitTop(entry, /\s/)) {
            if (tok === "inset") inset = true;
            else if (/^-?(?:\d+\.?\d*|\.\d+)(?:px)?$/.test(tok)) lens.push(parseFloat(tok));
            else colour = colour ? `${colour} ${tok}` : tok;
          }
          const [x = NaN, y = NaN, blur = 0, spread = 0] = lens;
          const color = colour ? rgba(colour) : rgba(cs.getPropertyValue("color"));
          if (transparentColour(color) || blur !== 0 || lens.length < 2) continue;
          if (inset && spread === 0 && x === 0 !== (y === 0)) {
            const w = r23(Math.abs(x || y)), sides2 = [y > 0 ? w : 0, x < 0 ? w : 0, y < 0 ? w : 0, x > 0 ? w : 0];
            rings.push({ key: `${color} ${sides2.join(",")} side`, spread: w, color, inset, sides: sides2 });
            continue;
          }
          if (!(spread > 0) || x !== 0 || y !== 0) continue;
          rings.push({ key: `${color} ${spread} ${inset}`, spread: r23(spread), color, inset });
        }
      }
      const distinct = rings.filter((r, i) => rings.findIndex((o) => o.key === r.key) === i);
      const insetOnes = distinct.filter((r) => r.inset);
      const ring = distinct.length === 1 ? distinct[0] : insetOnes.length === 1 ? insetOnes[0] : void 0;
      const outline = () => {
        const os5 = cs.getPropertyValue("outline-style").trim(), ow = px(cs.getPropertyValue("outline-width")), oo = px(cs.getPropertyValue("outline-offset"));
        const oc = rgba(cs.getPropertyValue("outline-color"));
        if (!os5 || os5 === "none" || os5 === "auto" || ow === null || !(ow > 0) || oo === null || transparentColour(oc)) return null;
        if (oo === -ow) return { width: ow, color: oc, from: "outline", align: "inside" };
        if (oo === 0) return { width: ow, color: oc, from: "outline", align: "outside" };
        if (Math.abs(oo + ow / 2) < 0.01) return { width: ow, color: oc, from: "outline", align: "center" };
        return null;
      };
      const over = input.capture && (ring ? ring.sides !== void 0 : distinct.length > 1) ? outline() : null;
      if (over) return strokeMemo = over;
      if (ring) return strokeMemo = { width: ring.spread, color: ring.color, from: "box-shadow", align: ring.inset ? "inside" : "outside", ...ring.sides ? { sides: ring.sides } : {} };
      if (distinct.length > 1) return strokeMemo;
      return strokeMemo = outline();
    };
    const frameRoot = input.framePath ? dt.find(input.framePath) : null;
    const paintOf = (e) => {
      const s = getComputedStyle2(e), img = s.getPropertyValue("background-image").trim();
      return { color: rgba(s.getPropertyValue("background-color")), image: img !== "" && img !== "none" };
    };
    const painter = (e, via, depth, color) => {
      const dt2 = e.getAttribute("data-dt-node");
      return { backgroundColor: color, via, tag: e.tagName.toLowerCase(), depth, ...dt2 !== null ? { dt: dt2 } : {} };
    };
    const shownBehind = () => {
      const root = document.documentElement, body = document.body, colours = [];
      const contained = (e) => /\b(paint|layout|strict|content)\b/.test(getComputedStyle2(e).getPropertyValue("contain"));
      const alpha = (c2) => {
        const m = /^rgba\(([^)]*)\)$/.exec(c2);
        return m ? Number((m[1] || "").split(/[\s,/]+/).filter(Boolean)[3] ?? 1) : 1;
      };
      const canvasBy = !transparentColour(paintOf(root).color) || paintOf(root).image || !body || contained(root) || contained(body) ? root : body;
      let by = null, depth = 0, a = el === root ? el : dt.parent(el);
      for (; a; a = dt.parent(a)) {
        depth++;
        const e = a === root ? canvasBy : a;
        if (a === body && canvasBy === body) continue;
        const p = paintOf(e);
        if (p.image) return null;
        if (transparentColour(p.color) || p.color === null) continue;
        const r = pageRect(e.getBoundingClientRect());
        if (a !== root && !(rect.x >= r.x - 1 && rect.y >= r.y - 1 && rect.x + rect.w <= r.x + r.w + 1 && rect.y + rect.h <= r.y + r.h + 1)) return null;
        by ??= { e, depth };
        colours.push(p.color);
        if (alpha(p.color) === 1) break;
      }
      const set = getComputedStyle2(root).getPropertyValue("color-scheme").trim(), scheme = set !== "" && set !== "normal" ? set : document.querySelector("meta[name=color-scheme]")?.getAttribute("content") ?? "";
      const base = /\bdark\b/.test(scheme) && !/\blight\b/.test(scheme) ? "rgb(18, 18, 18)" : "rgb(255, 255, 255)";
      if (!by) return { backgroundColor: base, via: "ancestor", tag: "html", depth: Math.max(1, depth) };
      const lowest = colours[colours.length - 1];
      if (colours.length === 1 && lowest !== void 0 && alpha(lowest) === 1) return painter(by.e, el === root ? "child" : "ancestor", by.depth, lowest);
      const c = document.createElement("canvas"), pen = c.getContext("2d", { willReadFrequently: true });
      if (!pen) return null;
      c.width = 1;
      c.height = 1;
      for (const colour of [base, ...colours.reverse()]) {
        pen.fillStyle = colour;
        pen.fillRect(0, 0, 1, 1);
      }
      const d = pen.getImageData(0, 0, 1, 1).data;
      return painter(by.e, el === root ? "child" : "ancestor", by.depth, `rgb(${d[0] ?? 0}, ${d[1] ?? 0}, ${d[2] ?? 0})`);
    };
    const paintedBy = () => {
      const near = (a, b) => Math.abs(a - b) <= 1;
      let cur = el, depth = 0;
      for (; ; ) {
        const kids2 = Array.from(cur.children);
        const only = kids2.length === 1 ? kids2[0] : void 0;
        if (!only) break;
        const r = pageRect(only.getBoundingClientRect());
        if (!(near(r.x, rect.x) && near(r.y, rect.y) && near(r.w, rect.w) && near(r.h, rect.h))) break;
        cur = only;
        depth++;
        const p = paintOf(cur);
        if (p.image) return null;
        if (!transparentColour(p.color) && p.color !== null) return painter(cur, "child", depth, p.color);
      }
      const kids = Array.from(el.children).filter((k) => {
        const p = paintOf(k);
        return p.image || !transparentColour(p.color);
      }).map((k) => pageRect(k.getBoundingClientRect()));
      if (kids.length && rect.w > 4 && rect.h > 4) {
        const l = rect.x + 2, r = rect.x + rect.w - 2, t = rect.y + 2, b = rect.y + rect.h - 2;
        const pts = [[l, t], [r, t], [l, b], [r, b], [rect.x + rect.w / 2, rect.y + rect.h / 2]];
        if (pts.every(([x, y]) => kids.some((k) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h))) return null;
      }
      depth = 0;
      for (let a = el.parentElement; a; a = a.parentElement) {
        depth++;
        const p = paintOf(a);
        if (p.image || !transparentColour(p.color)) {
          const r = pageRect(a.getBoundingClientRect());
          const holds = rect.x >= r.x - 1 && rect.y >= r.y - 1 && rect.x + rect.w <= r.x + r.w + 1 && rect.y + rect.h <= r.y + r.h + 1;
          return !p.image && holds && p.color !== null ? painter(a, "ancestor", depth, p.color) : null;
        }
        if (a === frameRoot) break;
      }
      return null;
    };
    const putStroke = () => {
      const st = drawnStroke();
      if (st) {
        styles.strokeFrom = st.from;
        styles.strokeAlign = st.align;
      } else if (sides((s) => `border-${s}-width`).some((w) => w !== null && w > 0)) styles.strokeFrom = "border";
    };
    const fill2 = () => {
      if (!item.isPaint) return { v: null, why: "not a vector/SVG node \u2014 its colour is backgroundColor" };
      if (tag === "img" || tag === "canvas" || tag === "picture") return { v: null, why: `an <${tag}>: its paint is pixels, not a CSS property`, source: "img" };
      const shapes = [...el.matches(SHAPES2) ? [el] : [], ...Array.from(el.querySelectorAll(SHAPES2)).filter((s) => s.closest("defs, clipPath, mask, symbol, pattern, marker") === null)];
      let stroke = null;
      for (const s of shapes) {
        const scs = getComputedStyle2(s);
        const f = scs.getPropertyValue("fill").trim();
        if (f && f !== "none") {
          if (/^url\(/.test(f)) return { v: null, why: `SVG paint is a gradient/pattern (${f})`, source: "svg" };
          return { v: rgba(f), why: "", source: "svg" };
        }
        const st = scs.getPropertyValue("stroke").trim();
        if (!stroke && st && st !== "none") stroke = st;
      }
      if (stroke) return { v: null, why: `stroke-only icon (stroke ${rgba(stroke) ?? stroke})`, source: "svg" };
      const mask = (cs.getPropertyValue("mask-image") || cs.getPropertyValue("-webkit-mask-image")).trim();
      const bg = rgba(cs.getPropertyValue("background-color"));
      if (bg && bg !== "transparent" && !/,\s*0\)$/.test(bg)) return { v: bg, why: "", source: "background" };
      if (el.querySelectorAll("img, canvas").length > 0) return { v: null, why: "an <img>: its paint is pixels, not a CSS property", source: "img" };
      if (mask && mask !== "none") return { v: null, why: "a mask-drawn icon with a transparent background", source: "background" };
      return { v: null, why: shapes.length ? "no SVG shape has a fill" : "no SVG shape, no background: nothing paints this node", source: "css" };
    };
    let edgeColours = [];
    const sharedEdges = () => {
      if (tag !== "td" && tag !== "th" && tag !== "tr") return null;
      const NAMES = ["top", "right", "bottom", "left"], none = [[], [], [], []], own = cs.getPropertyValue("display").trim();
      edgeColours = [];
      const table = el.closest("table");
      if (!table || own !== (tag === "tr" ? "table-row" : "table-cell")) return none;
      const ts = getComputedStyle2(table), collapse = ts.getPropertyValue("border-collapse").trim() === "collapse";
      const known = grids.get(table), grid = known === void 0 ? gridOf(table) : known;
      grids.set(table, grid);
      const y = tag === "tr" ? grid?.trs.indexOf(el) ?? -1 : -1, w = Math.max(0, ...(grid?.rows ?? []).map((r) => r.length));
      const at = tag === "tr" ? y >= 0 ? { row: y, col: 0, rows: 1, cols: w } : void 0 : grid?.spans.get(el);
      if (!grid || !at || ts.getPropertyValue("writing-mode").trim() !== "horizontal-tb" || collapse && Array.from(table.querySelectorAll("col, colgroup")).some((c) => c.closest("table") === table && NAMES.some((n) => getComputedStyle2(c).getPropertyValue(`border-${n}-style`).trim() !== "none")))
        return collapse || tag === "tr" ? NAMES.map(() => [{ dt: null, line: null }]) : none;
      const ltr = ts.getPropertyValue("direction").trim() !== "rtl", idOf = (e) => mappedIds ? mappedIds.get(e) ?? null : e.getAttribute("data-dt-node");
      const STYLES = ["none", "inset", "groove", "outset", "ridge", "dotted", "dashed", "solid", "double"];
      const border = (e, side) => {
        const s = getComputedStyle2(e), v = (k) => s.getPropertyValue(`border-${NAMES[side] ?? ""}-${k}`).trim();
        return { style: v("style"), width: px(v("width")) ?? 0, color: rgba(v("color")), el: e };
      };
      const shown = (l) => transparentColour(l.color) ? 0 : l.width;
      const winner = (all) => all.some((l) => l.style === "hidden") ? { style: "none", width: 0, color: null, el: null } : all.reduce((a, b) => (b.width - a.width || STYLES.indexOf(b.style) - STYLES.indexOf(a.style)) > 0 ? b : a);
      const group = (r) => {
        const g = grid.trs[r]?.parentElement ?? null;
        return g === null || g === table ? null : g;
      };
      return NAMES.map((_, i) => {
        const out = [], seen = /* @__PURE__ */ new Set(), back = (i + 2) % 4, updown = i === 0 || i === 2;
        const before = i === 2 || i === (ltr ? 1 : 3), step = before ? 1 : -1;
        for (let k = 0; k < (updown ? at.cols : at.rows); k++) {
          const r = updown ? i === 0 ? at.row : at.row + at.rows - 1 : at.row + k, c = updown ? at.col + k : before ? at.col + at.cols - 1 : at.col;
          const cell = grid.rows[r]?.[c], r2nd = updown ? r + step : r, across = updown ? grid.rows[r2nd]?.[c] : grid.rows[r]?.[c + step];
          if (cell && cell === across) {
            if (tag === "tr" && !seen.has("gap")) {
              seen.add("gap");
              out.push({ dt: null, line: 0, outer: true, row: true });
            }
            continue;
          }
          const order = (mine, theirs) => before ? [mine, theirs] : [theirs, mine];
          const parts = [];
          const add = (e2, side) => {
            if (e2) parts.push({ e: e2, side });
          };
          if (updown) {
            for (const [e2, s] of order([grid.trs[r], i], [grid.trs[r2nd], back])) add(e2, s);
            if (group(r) !== group(r2nd)) for (const [e2, s] of order([group(r), i], [group(r2nd), back])) add(e2, s);
          } else if (c + step < 0 || c + step >= w) {
            add(grid.trs[r], i);
            add(group(r), i);
          }
          const cells = order(cell ? border(cell, i) : null, across ? border(across, back) : null).filter((l) => l !== null);
          const edge = updown ? r2nd < 0 || r2nd >= grid.trs.length : c + step < 0 || c + step >= w;
          let win;
          if (collapse) {
            const lines = [...cells, ...parts.map((p) => border(p.e, p.side)), ...edge ? [border(table, i)] : []];
            if (!lines.length) continue;
            win = winner(lines);
          } else {
            if (!cell) continue;
            win = border(cell, i);
          }
          const drawnByPart = win.el !== null && parts.some((p) => p.e === win.el);
          const by = [
            ...[
              ...tag === "tr" && cell ? [{ dt: idOf(cell), side: i }] : [],
              ...parts.filter((p) => p.e !== el && (idOf(p.e) !== null || p.e === win.el)).map((p) => ({ dt: idOf(p.e), side: p.side }))
            ].filter((p) => p.dt !== null || drawnByPart),
            ...collapse && edge && (idOf(table) !== null || win.el === table || border(table, i).style === "hidden") ? [{ dt: idOf(table), side: i, table: true }] : []
          ];
          if (edgeColours[i] == null && shown(win) > 0) edgeColours[i] = win.color;
          const e = { dt: collapse && across ? idOf(across) : null, line: shown(win), ...across && collapse ? {} : { outer: true }, ...by.length ? { by } : {}, ...drawnByPart || tag === "tr" ? { row: true } : {} };
          const key = JSON.stringify([e, across ? idOf(across) ?? grid.spans.get(across) : null]);
          if (!seen.has(key)) {
            seen.add(key);
            out.push(e);
          }
        }
        return tag !== "tr" && out.every((e) => e.outer && !e.by && !e.row) ? [] : out;
      });
    };
    const turned = (root) => {
      const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [0, 1, 2].reduce((s, k) => s + (a[r * 3 + k] ?? 0) * (b[k * 3 + c] ?? 0), 0)));
      const own = (s, drawn2 = false) => {
        let m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        const rot = s.getPropertyValue("rotate").trim(), ang = /(-?[\d.]+(?:e-?\d+)?)deg/.exec(rot);
        if (ang) {
          const axis = rot.replace(ang[0], "").trim(), w = Number(ang[1]) * Math.PI / 180;
          let [x = 0, y = 0, z = 1] = axis === "x" ? [1, 0, 0] : axis === "y" ? [0, 1, 0] : axis === "" || axis === "z" ? [0, 0, 1] : axis.split(/\s+/).map(Number);
          const len = Math.hypot(x, y, z) || 1, c = Math.cos(w), n = Math.sin(w), k = 1 - c;
          x /= len;
          y /= len;
          z /= len;
          m = [c + x * x * k, x * y * k - z * n, x * z * k + y * n, y * x * k + z * n, c + y * y * k, y * z * k - x * n, z * x * k - y * n, z * y * k + x * n, c + z * z * k];
        }
        const sc = s.getPropertyValue("scale").trim();
        if (sc && sc !== "none") {
          const [a = 1, b = a, c = 1] = sc.split(/\s+/).map((v) => v.endsWith("%") ? parseFloat(v) / 100 : Number(v));
          m = mul(m, [a, 0, 0, 0, b, 0, 0, 0, c]);
        }
        const tf = /^matrix(3d)?\((.*)\)$/.exec(s.getPropertyValue("transform").trim());
        if (tf && !drawn2) {
          const v = (tf[2] ?? "").split(",").map(Number), g = (n) => v[n] ?? 0;
          m = mul(m, tf[1] ? [g(0), g(4), g(8), g(1), g(5), g(9), g(2), g(6), g(10)] : [g(0), g(2), 0, g(1), g(3), 0, 0, 0, 1]);
        }
        return m;
      };
      const isTurn = ([xx = 1, xy = 0, , yx = 0, yy = 1]) => {
        const size = Math.max(Math.abs(xx), Math.abs(xy), Math.abs(yx), Math.abs(yy));
        return size > 1e-6 && (xx < -size * 1e-3 || yy < -size * 1e-3 || Math.abs(xy) > size * 1e-3 || Math.abs(yx) > size * 1e-3);
      };
      const inSvg = (p) => {
        const o = p.closest("svg, foreignObject");
        return o !== null && (o === p || o.tagName.toLowerCase() === "svg");
      };
      const drawn = (p) => p !== root && p.hasAttribute("transform") && root.contains(p);
      const degrees = ([xx = 1, xy = 0, , yx = 0, yy = 1]) => Math.round(Math.max(Math.abs(Math.atan2(yx, xx)), Math.abs(Math.atan2(-xy, yy))) * 18e4 / Math.PI) / 1e3;
      const seen = (e) => {
        let all = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        for (let p = e; p; p = dt.parent(p)) {
          const s = getComputedStyle2(p), display = s.getPropertyValue("display").trim();
          if (p !== e && (display === "inline" ? !inSvg(p) : /^(contents|table-column|table-column-group)$/.test(display))) continue;
          if (p !== e && (inSvg(p) || s.getPropertyValue("transform-style").trim() !== "preserve-3d")) all = all.map((v, i) => i > 5 ? 0 : v);
          all = mul(own(s, drawn(p)), all);
        }
        return isTurn(all) ? degrees(all) : null;
      };
      if (root.tagName.toLowerCase() !== "svg") return seen(root);
      const parts = Array.from(root.querySelectorAll(`g, a, svg, foreignObject, image, ${SHAPES2}`)).filter((p) => p.closest("defs, clipPath, mask, symbol, pattern") === null);
      if (!parts.some((p) => isTurn(own(getComputedStyle2(p), drawn(p))))) return seen(root);
      const by = parts.filter((p) => p.matches(`image, ${SHAPES2}`) && p.checkVisibility({ visibilityProperty: true, opacityProperty: true })).flatMap((p) => {
        const d = seen(p);
        return d === null ? [] : [d];
      });
      return by.length ? Math.max(...by) : null;
    };
    const assetOf = () => {
      const of = (e) => {
        const by = turned(e), t = by !== null ? { turned: true, turnedBy: by } : {};
        return e.tagName.toLowerCase() === "svg" ? { from: "svg", markup: e.outerHTML ?? "", ...t } : { from: "img", src: e.currentSrc || e.src || "", ...t };
      };
      if (tag === "img" || tag === "svg") return of(el);
      const inner = Array.from(el.querySelectorAll("img, svg")).filter((e) => !e.parentElement?.closest("svg"));
      const only = inner[0];
      if (only && inner.length === 1) return of(only);
      if (inner.length > 1) return { from: "none", why: `${inner.length} images inside this node's element \u2014 tag the one that draws it` };
      const paint = [cs.getPropertyValue("background-image"), cs.getPropertyValue("mask-image"), cs.getPropertyValue("-webkit-mask-image")].find((v) => /url\(/.test(v));
      if (paint) return { from: "css", why: "drawn by a CSS background or mask, not an <img> or inline <svg>" };
      return { from: "none", why: `no <img> or inline <svg> draws this <${tag}>` };
    };
    for (const k of input.keys) {
      switch (k) {
        case "fontFamily":
          put(k, (partCs ?? typoCs).getPropertyValue("font-family") || null, "no computed font-family");
          break;
        case "fontSize":
          put(k, px((partCs ?? typoCs).getPropertyValue("font-size")), "no computed font-size");
          break;
        // parseFloat, not parseInt: a variable font's computed weight may be fractional ("650.5", CSS Fonts 4 §2.2)
        case "fontWeight": {
          const w = parseFloat((partCs ?? typoCs).getPropertyValue("font-weight"));
          put(k, Number.isFinite(w) ? w : null, "no numeric font-weight");
          break;
        }
        case "lineHeight": {
          const own = (partCs ?? typoCs).getPropertyValue("line-height"), around = cs.getPropertyValue("line-height");
          let v = item.whole && typo !== el && own !== "normal" && around !== "normal" && parseFloat(around) > parseFloat(own) ? around : own;
          for (let e = partHolder; e && v !== "normal"; e = e === el || !/^(inline|contents)$/.test(getComputedStyle2(e).getPropertyValue("display").trim()) ? null : e.parentElement) {
            const high = getComputedStyle2(e).getPropertyValue("line-height");
            if (parseFloat(high) > parseFloat(v)) v = high;
          }
          put(k, v === "normal" ? null : px(v), "line-height: normal \u2014 its pixel value depends on the font's metrics");
          break;
        }
        case "letterSpacing": {
          const v = (partCs ?? typoCs).getPropertyValue("letter-spacing");
          put(k, v === "normal" ? 0 : px(v), "no computed letter-spacing");
          break;
        }
        case "color":
          put(k, rgba((partCs ?? typoCs).getPropertyValue("color")), "no computed color");
          break;
        case "backgroundColor": {
          const bg = rgba(cs.getPropertyValue("background-color"));
          put(k, bg, "no computed background-color");
          if (item.backgroundSpec && bg !== null && transparentColour(bg) && (input.canvas && el === document.documentElement || input.behind && item.path === input.framePath)) {
            const behind = paintOf(el).image ? null : shownBehind();
            if (behind !== null) styles.paintedBy = behind;
            else put(k, null, "it paints no colour of its own, and what the page shows there is no one colour (a gradient, a picture, or a part of it only)");
          } else if (item.backgroundSpec && bg !== null && transparentColour(bg)) {
            const pb = paintedBy();
            if (pb !== null) styles.paintedBy = pb;
          }
          break;
        }
        case "fill": {
          const f = fill2();
          if (f.source) res.fillSource = f.source;
          put(k, f.v, f.why);
          break;
        }
        case "placeholderColor":
          if (!item.isPlaceholder) put(k, null, "not an input placeholder");
          else if (tag === "input" && !/^(text|search|url|tel|email|password|number)$/.test(el.type ?? "text")) {
            styles.placeholderSource = "none";
            put(k, null, `an <input type="${el.type ?? ""}"> never shows a placeholder: the hint on screen is the browser's own text or another element's`);
          } else if (!el.hasAttribute("placeholder")) put(k, null, `the matched <${tag}> has no placeholder attribute`);
          else put(k, rgba(getComputedStyle2(el, "::placeholder").getPropertyValue("color")), "no computed ::placeholder colour");
          break;
        case "placeholderText":
          if (!item.isPlaceholder) put(k, null, "not an input placeholder");
          else put(k, el.getAttribute("placeholder"), `the matched <${tag}> has no placeholder attribute`);
          break;
        case "borderColor": {
          const ws = sides((s) => `border-${s}-width`);
          const i = ws.findIndex((w) => w !== null && w > 0);
          const st = i === -1 ? drawnStroke() : null;
          if (!st && item.sidesSpec && (tag === "tr" || i === -1) && sharedEdges() !== null) {
            const line = edgeColours.find((c, k2) => c != null && (item.sidesSpec?.[k2] ?? 0) > 0);
            if (line != null) {
              put(k, line, "");
              putStroke();
              break;
            }
          }
          put(k, st ? st.color : i === -1 ? null : rgba(cs.getPropertyValue(`border-${["top", "right", "bottom", "left"][i]}-color`)), "no border (border-width 0 on every side) and no ring (box-shadow 0 0 0 Npx) or outline at offset 0 / -width / -width/2");
          putStroke();
          break;
        }
        case "borderWidth": {
          const ws = sides((s) => `border-${s}-width`).filter((w) => w !== null);
          const st = drawnStroke();
          put(k, st ? st.width : ws.length ? Math.max(...ws) : null, "no computed border width");
          putStroke();
          break;
        }
        case "borderWidths": {
          const st = drawnStroke();
          put(k, st ? st.sides ?? [st.width, st.width, st.width, st.width] : sides((s) => `border-${s}-width`), "");
          if (item.sidesSpec) {
            const edges = sharedEdges();
            if (edges !== null) styles.sharedEdges = st ? [[], [], [], []] : edges;
          }
          putStroke();
          break;
        }
        case "display":
          put(k, cs.getPropertyValue("display").trim() || null, "no computed display");
          break;
        case "borderRadius": {
          const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c2) => {
            const v = cs.getPropertyValue(`border-${c2}-radius`).trim().split(/\s+/)[0] || "0";
            return v.endsWith("%") ? r23(parseFloat(v) / 100 * Math.min(rect.w, rect.h)) : px(v);
          });
          const [a, b, c, d] = corners;
          if (corners.some((v) => v === null)) put(k, null, "unreadable border radius");
          else put(k, a === b && a === c && a === d ? a : corners, "");
          break;
        }
        case "padding":
          put(k, sides((s) => `padding-${s}`), "");
          break;
        case "gap": {
          const display = cs.getPropertyValue("display");
          const flexish = /flex|grid/.test(display);
          if (!flexish) {
            put(k, null, `display: ${display} \u2014 gap does not apply; spacing comes from margins`);
            break;
          }
          const column = /column/.test(cs.getPropertyValue("flex-direction")) && /flex/.test(display);
          const v = cs.getPropertyValue(column ? "row-gap" : "column-gap").trim();
          put(k, v === "normal" ? 0 : v.endsWith("%") ? null : px(v), v.endsWith("%") ? `a percentage gap (${v}) \u2014 its px value depends on the container` : "unreadable gap");
          break;
        }
        case "gapVisual": {
          if (!/^(table|thead|tbody|tfoot)$/.test(tag)) {
            put(k, null, "measured only for a table (row spacing is border-spacing, not gap)");
            break;
          }
          const own = tag === "table" ? el : el.closest("table");
          const rows = Array.from(el.querySelectorAll("tr")).filter((r) => r.closest("table") === own).map((r) => r.getBoundingClientRect()).filter((r) => r.height > 0);
          const gaps = [];
          for (let i = 1; i < rows.length; i++) {
            const a = rows[i - 1], b = rows[i];
            if (a && b) gaps.push(r23(b.y - (a.y + a.height)));
          }
          const median = gaps.length ? gaps.sort((x, y) => x - y)[Math.floor(gaps.length / 2)] ?? null : null;
          put(k, median !== null && median < 0 ? null : median, median === null ? "fewer than two rendered rows" : `the rows are not stacked top to bottom (median distance ${median}px) \u2014 not a row gap`);
          break;
        }
        case "width":
        case "height":
        case "x":
        case "y": {
          if (item.sharesWith !== null) {
            put(k, null, `shares the element of data-dt-node="${item.sharesWith}"; wrap the label in a tagged <span> to measure its box`);
            break;
          }
          const de = document.documentElement, canvas = input.canvas === true && el === de;
          const w = canvas ? Math.max(rect.w, de.scrollWidth, de.clientWidth) : rect.w;
          const h = canvas ? Math.max(rect.h, de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight) : rect.h;
          put(k, r23(k === "width" ? w : k === "height" ? h : canvas ? 0 : k === "x" ? rect.x - fr.x : rect.y - fr.y), "");
          break;
        }
        case "opacity":
          put(k, px(cs.getPropertyValue("opacity")), "no computed opacity");
          break;
        case "text": {
          if (!item.isText || item.isPlaceholder) {
            put(k, null, item.isPlaceholder ? "an input placeholder: see placeholderText" : "not a TEXT node");
            break;
          }
          const st = shownWords !== null ? { text: shownWords } : specText2(el);
          put(k, "text" in st ? st.text : null, "why" in st ? st.why : "");
          break;
        }
        case "tag":
          put(k, tag, "");
          break;
        case "textBox":
          put(k, textBox, textBoxWhy);
          break;
        case "assetIdentity":
          put(k, item.assetSpec ? assetOf() : null, "not an exported asset");
          break;
        default:
          put(k, null, `verify-probe does not know how to read '${k}'`);
      }
    }
    if (item.isText && !item.isPlaceholder) {
      const tt = typoCs.getPropertyValue("text-transform").trim();
      if (tt) styles.textTransform = tt;
    }
    if (input.capture) {
      const tt = typoCs.getPropertyValue("text-transform").trim(), fs16 = typoCs.getPropertyValue("font-style").trim(), td = typoCs.getPropertyValue("text-decoration-line").trim();
      if (tt) styles.textTransform = tt;
      if (fs16) styles.fontStyle = fs16;
      if (td) styles.textDecoration = td;
    }
    return res;
  });
}
function layoutViewport() {
  return window.__dt.viewport();
}
function readFades(input) {
  const dt = window.__dt;
  dt.calm(true);
  const pathOf = dt.paths();
  const index = (list) => {
    const m = /* @__PURE__ */ new Map();
    for (const x of list) {
      const e = dt.find(x.path);
      if (e && !m.has(e)) m.set(e, x.nodeId);
    }
    return m;
  };
  const marks = index(input.marks), mapped = index(input.mapped ?? []), marked = new Set(marks.values());
  const seen = /* @__PURE__ */ new Map();
  const opacityOf = (e) => {
    const known = seen.get(e);
    if (known !== void 0) return known;
    const s = getComputedStyle(e);
    let v = s.getPropertyValue("display").trim() === "contents" ? 1 : parseFloat(s.getPropertyValue("opacity"));
    if (v < 1) for (const a of e.getAnimations?.() ?? []) {
      if (a.animationName !== void 0 || a.playState !== "running" || (a.effect?.pseudoElement ?? null) !== null) continue;
      const t = a.effect?.getComputedTiming(), kf = (a.effect?.getKeyframes() ?? []).map((k) => parseFloat(k.opacity ?? "")).filter(Number.isFinite), way = t?.direction ?? "normal";
      const back = way.endsWith("reverse") !== (way.startsWith("alternate") && Math.ceil(t?.iterations ?? 1) % 2 === 0);
      const end = Number.isFinite(Number(t?.endTime)) ? kf[back ? 0 : kf.length - 1] : Math.max(...kf);
      if (kf.length && end !== void 0) v = end;
    }
    v = Number.isFinite(v) ? Math.round(v * 1e3) / 1e3 : 1;
    seen.set(e, v);
    return v;
  };
  const top = (e) => e.matches(":modal, :popover-open");
  const holder = (el) => {
    const own = (e) => dt.ownText(e).trim() !== "";
    const owners = [el, ...Array.from(el.querySelectorAll("*"))].filter(own);
    return dt.controlText(el) === null && owners.length === 1 && owners[0] ? owners[0] : el;
  };
  return input.items.map((item) => {
    const el = dt.find(item.path);
    if (!el) return null;
    const by = [];
    const add = (e, inner = false) => {
      const o = opacityOf(e), id = mapped.get(e) ?? e.getAttribute("data-dt-node");
      if (o < 1) by.push({ path: pathOf(e), tag: e.tagName.toLowerCase(), opacity: o, ...id !== null ? { dt: id } : {}, ...inner ? { inner: true } : {} });
    };
    if (item.inner) for (let p = holder(el); p && p !== el; p = dt.parent(p)) add(p, true);
    const read2 = { tag: el.tagName.toLowerCase(), opacity: opacityOf(el) };
    if (item.sharesWith !== void 0 && marked.has(item.sharesWith)) return { ...read2, fades: { in: item.sharesWith, by, shared: true } };
    let inside = null;
    if (!top(el)) for (let p = dt.parent(el); p; p = dt.parent(p)) {
      const id = marks.get(p);
      if (id !== void 0) {
        inside = id;
        break;
      }
      add(p);
      if (top(p)) break;
    }
    return { ...read2, fades: { in: inside, by } };
  });
}
function declaredFonts(paths) {
  window.__dt.maskedText();
  const out = [];
  if (document.fonts) document.fonts.forEach((f) => {
    out.push({ family: f.family, status: f.status, unicodeRange: f.unicodeRange, weight: f.weight, style: f.style });
  });
  const pathOf = window.__dt.paths();
  return { faces: out, runs: paths.map((p) => {
    const el = window.__dt.find(p);
    return !el ? [] : [el, ...Array.from(el.querySelectorAll("*"))].flatMap((e) => {
      const c = window.__dt.controlText(e), text = c === null ? window.__dt.ownText(e) : "text" in c ? window.__dt.asDrawn(e, c.text, getComputedStyle(e)) : "", s = getComputedStyle(e);
      return text.trim() ? [{ text, family: s.getPropertyValue("font-family"), weight: s.getPropertyValue("font-weight"), style: s.getPropertyValue("font-style").trim(), path: e === el ? p : pathOf(e) }] : [];
    });
  }) };
}
function installedFonts(families) {
  try {
    const g = document.createElement("canvas").getContext("2d"), words = "Hamburgefonstiv 0123 WMil";
    if (!g) return [];
    const wide = (font) => {
      g.font = `100px ${font}`;
      return g.measureText(words).width;
    };
    return families.filter((f) => ["monospace", "serif"].some((other) => Math.abs(wide(`"${f.replace(/["\\]/g, "\\$&")}", ${other}`) - wide(other)) > 0.5));
  } catch {
    return [];
  }
}
function freeHoverPoint(arg) {
  const INTERACTIVE = "a, button, input, select, textarea, [role=button], [role=link], [role=checkbox], [tabindex]:not([tabindex='-1'])";
  const dt = window.__dt;
  const owner = dt.find(arg.owner);
  if (!owner) return null;
  const avoidEl = dt.find(arg.avoid);
  const o = owner.getBoundingClientRect();
  const a = avoidEl ? avoidEl.getBoundingClientRect() : null;
  for (const [x, y] of dt.samplePoints(o, { inset: 3, order: "corners" })) {
    if (a && a.width > 0 && a.height > 0 && x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height) continue;
    const hit = dt.hitAt(x, y);
    if (!hit || !dt.within(hit, owner) || avoidEl && dt.within(hit, avoidEl)) continue;
    let ctl = null;
    for (let p = hit; p && p !== owner; p = dt.parent(p)) if (p.matches(INTERACTIVE)) {
      ctl = p;
      break;
    }
    if (ctl) continue;
    return { x: Math.round((x - o.x - owner.clientLeft) * 100) / 100, y: Math.round((y - o.y - owner.clientTop) * 100) / 100 };
  }
  return null;
}
function rawHoverPoint(arg) {
  const dt = window.__dt;
  const el = dt.find(arg.path);
  if (!el) return null;
  const describe = (e) => dt.describe(e, ["data-dt-node", "id", "class"]);
  const { w: vw, h: vh } = dt.viewport();
  if (arg.at === null) el.scrollIntoView({ block: "center", inline: "center" });
  const given = arg.at !== null ? [[arg.at.x, arg.at.y]] : [];
  const points = arg.at !== null ? given.filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh) : dt.samplePoints(el.getBoundingClientRect(), { inset: 3, order: "centre" });
  let covered = null;
  for (const [x, y] of points) {
    const hit = dt.hitAt(x, y);
    if (hit && dt.within(hit, el)) return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, hit: describe(hit) };
    covered ??= describe(hit);
  }
  return { covered };
}
function focusablePath(path18) {
  const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";
  const dt = window.__dt;
  const el = dt.find(path18);
  const f = el ? el.closest(FOCUSABLE) : null;
  return f ? dt.path(f) : null;
}
function focusableWithin(path18) {
  const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";
  const dt = window.__dt;
  const el = dt.find(path18);
  if (!el) return null;
  const f = el.matches(FOCUSABLE) ? el : Array.from(el.querySelectorAll(FOCUSABLE)).find((c) => !c.matches(":disabled") && dt.visible(c, { sized: true }));
  return f ? dt.path(f) : null;
}
function screenTags(a) {
  const want = new Set(a.ids), known = new Set(a.known), alias = new Map(Object.entries(a.alias));
  const suffix = (id) => {
    const i = id.indexOf(";");
    return i === -1 ? null : id.slice(i + 1);
  };
  const ownBySuffix = /* @__PURE__ */ new Map(), knownSuffix = /* @__PURE__ */ new Set();
  for (const id of a.ids) {
    const s = suffix(id);
    if (s !== null && !ownBySuffix.has(s)) ownBySuffix.set(s, id);
  }
  for (const id of a.known) {
    const s = suffix(id);
    if (s !== null) knownSuffix.add(s);
  }
  const ownOf = (id) => {
    if (want.has(id)) return { id, by: "tag" };
    const viaAlias = alias.get(id);
    if (viaAlias !== void 0) return { id: viaAlias, by: "alias" };
    if (known.has(id)) return "";
    const s = suffix(id);
    if (s === null) return null;
    const viaPath = ownBySuffix.get(s);
    return viaPath !== void 0 ? { id: viaPath, by: "path" } : knownSuffix.has(s) ? "" : null;
  };
  const dt = window.__dt;
  const visible = (el) => {
    if (getComputedStyle(el).getPropertyValue("display") === "contents") {
      for (const c of Array.from(el.children)) if (visible(c)) return true;
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType !== 3) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return true;
      }
      return false;
    }
    return dt.visible(el, { sized: true });
  };
  const hits = /* @__PURE__ */ new Map(), foreign = [];
  for (const el of Array.from(document.querySelectorAll("[data-dt-node]"))) {
    const id = el.getAttribute("data-dt-node");
    if (id === null) continue;
    const mine = ownOf(id);
    if (mine === "") continue;
    if (!visible(el)) continue;
    if (mine === null) {
      foreign.push({ id, el });
      continue;
    }
    let h = hits.get(mine.id);
    if (!h) {
      h = { tag: [], alias: [], path: [] };
      hits.set(mine.id, h);
    }
    h[mine.by].push(el);
  }
  const own = /* @__PURE__ */ new Map();
  let ambiguous = 0;
  for (const [id, h] of hits) {
    const els = h.tag.length ? h.tag : h.path.length === 1 ? h.path : h.alias.length === 1 ? h.alias : null;
    if (els !== null) own.set(id, els);
    else ambiguous++;
  }
  const shown = own.size;
  for (const { id, el } of foreign) {
    const r = el.getBoundingClientRect();
    if (a.frame !== null && Math.abs(r.width - a.frame.w) <= 2 && Math.abs(r.height - a.frame.h) <= 2) return { shown, ambiguous, foreign: { id, by: "size", encloses: 0 } };
    let encloses = 0;
    for (const els of own.values()) if (els.some((o) => o !== el && el.contains(o))) encloses++;
    if (shown > 0 && encloses * 2 > shown) return { shown, ambiguous, foreign: { id, by: "encloses", encloses } };
  }
  return { shown, ambiguous, foreign: null };
}
function focusInfo(path18) {
  const el = window.__dt.find(path18);
  const focused = !!el && document.activeElement === el;
  return { focused, focusVisible: focused && !!el && el.matches(":focus-visible") };
}

// design-to-code/probe-control.ts
function normalLines(items) {
  const pen = document.createElement("canvas").getContext("2d");
  return items.map(({ path: path18, hint }) => {
    const el = window.__dt.find(path18);
    if (!el || !pen) return null;
    const cs = getComputedStyle(el, hint ? "::placeholder" : null);
    pen.font = `${cs.getPropertyValue("font-style")} ${cs.getPropertyValue("font-weight")} ${cs.getPropertyValue("font-size")} ${cs.getPropertyValue("font-family")}`;
    const m = pen.measureText("x"), high = (m.fontBoundingBoxAscent ?? NaN) + (m.fontBoundingBoxDescent ?? NaN);
    return Number.isFinite(high) && high > 0 ? high : null;
  });
}
async function nativeLabels(context, page, paths) {
  const out = /* @__PURE__ */ new Map();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await Promise.all(paths.map(async (p) => {
      try {
        const { result } = await s.send("Runtime.evaluate", { expression: `window.__dt.find(${JSON.stringify(p)})` });
        if (!result.objectId) return;
        const { node } = await s.send("DOM.describeNode", { objectId: result.objectId, depth: -1, pierce: true });
        const type = /^(submit|reset)$/i, at = (node.attributes ?? []).findIndex((a, i) => i % 2 === 0 && a === "type");
        if (node.nodeName.toUpperCase() !== "INPUT" || !type.test(node.attributes?.[at + 1] ?? "")) return;
        const tree = node.shadowRoots?.find((r) => r.shadowRootType === "user-agent");
        if (!tree) return;
        const words = (n) => n.nodeType === 3 ? n.nodeValue : (n.children ?? []).map(words).join("");
        out.set(p, words(tree));
      } catch {
      }
    }));
  } finally {
    await s.detach().catch(() => void 0);
  }
  return out;
}
async function controlWords(context, page, paths) {
  const out = /* @__PURE__ */ new Map();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  const read2 = `function (...texts) {
    const at = (r) => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
    const rects = [], shown = [];
    for (const t of texts) {
      const range = document.createRange(), v = t.nodeValue, ink = v.trim();
      range.selectNodeContents(t);
      // (the spaces around the words are in their place, not in their box)
      if (ink) { const from = v.indexOf(ink); range.setStart(t, from); range.setEnd(t, from + ink.length); }
      const own = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
      if (own.length) { shown.push(t); rects.push(...own); }
    }
    if (!shown.length) return null;
    const x = Math.min(...rects.map((r) => r.left)), y = Math.min(...rects.map((r) => r.top)), right = Math.max(...rects.map((r) => r.right)), bottom = Math.max(...rects.map((r) => r.bottom));
    const tops = [];
    for (const r of rects) if (!tops.some((t) => Math.abs(t - r.top) < Math.max(2, r.height / 2))) tops.push(r.top);
    const up = shown[0].parentElement, box = up && up.getClientRects().length ? up.getBoundingClientRect() : null;
    return { x: x + scrollX, y: y + scrollY, w: right - x, h: bottom - y, lines: tops.length, first: texts.indexOf(shown[0]), ...(box ? { inner: at(box) } : {}) };
  }`;
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    await s.send("DOM.getDocument", { depth: 0 });
    const one = async (path18) => {
      const { result } = await s.send("Runtime.evaluate", { expression: `window.__dt.find(${JSON.stringify(path18)})` });
      if (!result.objectId) return;
      const { node } = await s.send("DOM.describeNode", { objectId: result.objectId, depth: -1, pierce: true });
      const tree = node.shadowRoots?.find((r) => r.shadowRootType === "user-agent");
      if (!tree) return;
      const texts = [];
      const look = (n) => {
        for (const c of n.children ?? []) if (c.nodeType === 3) texts.push(c.backendNodeId);
        else look(c);
      };
      look(tree);
      if (!texts.length || texts.length > 2e3) return;
      const objects = await Promise.all(texts.map(async (backendNodeId) => (await s.send("DOM.resolveNode", { backendNodeId })).object.objectId));
      const got = await s.send("Runtime.callFunctionOn", { objectId: result.objectId, functionDeclaration: read2, arguments: objects.map((objectId) => ({ ...objectId ? { objectId } : {} })), returnByValue: true });
      const v = got.result.value;
      if (!v) return;
      const { first, ...words } = v;
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [texts[first] ?? 0] });
      const nodeId = nodeIds[0], fonts = nodeId ? (await s.send("CSS.getPlatformFontsForNode", { nodeId })).fonts : [];
      const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
      out.set(path18, { ...words, ...best?.familyName ? { font: { family: best.familyName, face: best.postScriptName, ...best.isCustomFont ? { custom: true } : {} } } : {} });
    };
    await Promise.all(paths.map(async (p) => {
      try {
        await one(p);
      } catch {
      }
    }));
  } finally {
    await s.detach().catch(() => void 0);
  }
  return out;
}
function hiddenValues() {
  const out = /* @__PURE__ */ new Set(), texts = /* @__PURE__ */ new Set(), whole = /* @__PURE__ */ new Map();
  for (const m of window.__dt.maskedText()) {
    texts.add(m.secret.trim().replace(/\s+/g, " "));
    for (let e = m.of; e && getComputedStyle(e).getPropertyValue("-webkit-text-security").trim() !== "none"; e = e.parentElement) whole.set(e, (whole.get(e) ?? "") + m.secret);
  }
  const row = /* @__PURE__ */ new Map();
  for (const m of window.__dt.maskedText()) {
    const up = m.of.parentElement;
    if (up) row.set(up, `${row.get(up) ?? ""} ${m.secret.trim()}`.trim());
  }
  for (const t of [...whole.values(), ...[...row.values()].flatMap((r) => [r, r.replace(/\s+/g, "")])]) if (t.length <= 500) texts.add(t.trim().replace(/\s+/g, " "));
  texts.delete("");
  const look = (root) => {
    for (const e of Array.from(root.querySelectorAll("*"))) {
      if (e.shadowRoot) look(e.shadowRoot);
      if (!/^(input|textarea)$/i.test(e.tagName)) continue;
      const cs = getComputedStyle(e);
      for (const v of [e.value ?? "", e.getAttribute("value") ?? ""]) if (v !== "" && (window.__dt.asDrawn(e, v, cs) !== v || e.type === "password")) out.add(v);
    }
  };
  look(document);
  return { values: [...out], texts: [...texts] };
}
function withoutHidden(doc, { values: fields, texts }) {
  const values = [.../* @__PURE__ */ new Set([...fields, ...texts])];
  if (!values.length) return doc;
  const inUrl = (v) => {
    try {
      return encodeURIComponent(v);
    } catch {
      return "";
    }
  };
  const HIDDEN = "\u2022\u2022\u2022", plain2 = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const formsOf = (all) => [...new Set(all.flatMap((v) => [v, v.trim(), v.replace(/["\\]/g, "\\$&"), v.replace(/[^\w\u0080-\uffff]/g, "\\$&"), v.replace(/[^\w\u0080-\uffff]/g, "\\$&").replace(/^\d/, (d) => `\\3${d} `), inUrl(v), JSON.stringify(v).slice(1, -1), v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")]))].filter((v) => v !== "").sort((a, b) => b.length - a.length), forms = formsOf(values), any = forms.map(plain2).join("|");
  const quoted = new RegExp(`(=\\s*(["']?))(?:${any})(?=\\2(?:[\\]\\s/>]|$))`, "g"), read2 = new RegExp(`(: (["']?))(?:${any})(?=\\2[ \\t]*$)`, "gm");
  const loose = forms.filter((v) => v.length > 3), said = loose.length ? new RegExp(loose.map(plain2).join("|"), "g") : null;
  const long = formsOf(texts.filter((t) => t.length > 3)), part = long.length ? new RegExp(long.map(plain2).join("|"), "g") : null;
  const short = texts.filter((t) => t.length <= 3), name = short.length ? new RegExp(`(["'])(?:${short.map(plain2).join("|")})\\1`, "g") : null;
  const masked = (s) => {
    const t = part ? s.replace(part, HIDDEN) : s;
    return name ? t.replace(name, `$1${HIDDEN}$1`) : t;
  };
  const word = short.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${short.map(plain2).join("|")})(?![\\p{L}\\p{N}])`, "gu") : null;
  const three = short.filter((t) => t.length === 3), glued = three.length ? new RegExp(`(?<!\\p{N})(?:${three.map(plain2).join("|")})(?!\\p{N})`, "gu") : null;
  const ofFields = (v, log) => log && said ? v.replace(said, HIDDEN) : v.replace(quoted, `$1${HIDDEN}`).replace(read2, `$1${HIDDEN}`);
  const text = (raw, log, shown) => {
    const v = ofFields(raw, log);
    return word && (log || shown) ? masked(log && glued ? v.replace(glued, HIDDEN) : v).replace(word, HIDDEN) : masked(v);
  };
  const clean = (v, log, shown = false) => typeof v === "string" ? text(v, log, shown) : Array.isArray(v) ? v.map((x) => clean(x, log, shown)) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, v === doc && (k === "nodes" || k === "controls") ? x : clean(x, log || k === "consoleErrors", /^(snapshot|domName)$/.test(k))])) : v;
  return clean(doc, false);
}
async function controlsOf(context, page, items) {
  const words = [...await controlWords(context, page, items.filter((i) => /(^|[\s>])(input|select|textarea|option|optgroup)(:|$)[^\s>]*$/.test(i.path)).map((i) => i.path))];
  const rows = await page.evaluate(readControls, { items, words });
  const unnamed = new Set(rows.filter((r) => r.ownLabel).map((r) => r.nodeId));
  if (!unnamed.size) return rows;
  const labels = await nativeLabels(context, page, items.filter((i) => unnamed.has(i.nodeId)).map((i) => i.path));
  return await page.evaluate(readControls, { items, words, labels: [...labels] });
}
function readControls(input) {
  const dt = window.__dt;
  dt.calm(true);
  const r23 = (n) => Math.round(n * 100) / 100;
  const pageRect = (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
  };
  const labels = new Map(input.labels ?? []), wordsAt = new Map(input.words ?? []), known = new Set(input.items.map((i) => i.path)), pathOf = dt.paths();
  const listBox = (e) => e !== null && e.tagName.toLowerCase() === "select" && (e.multiple === true || (e.size ?? 0) > 1);
  const inView = (list) => {
    const b = list.getBoundingClientRect(), top = b.top + list.clientTop, left = b.left + list.clientLeft;
    return Array.from(list.querySelectorAll("option, optgroup")).filter((o) => {
      if (!dt.visible(o, { sized: true })) return false;
      const r = o.getBoundingClientRect();
      return r.bottom > top + 0.5 && r.top < top + list.clientHeight - 0.5 && r.right > left && r.left < left + list.clientWidth;
    });
  };
  const ROOM = 24;
  return input.items.flatMap((item) => {
    const el = dt.find(item.path), tag = el ? el.tagName.toLowerCase() : "";
    const listed = !!el && (tag === "option" || tag === "optgroup") && listBox(el.closest("select"));
    if (tag === "meter" || tag === "progress") return [{ nodeId: item.nodeId, tag, shows: null, picture: true }];
    if (!el || tag !== "input" && tag !== "select" && tag !== "textarea" && !listed) return [];
    const type = tag === "input" ? (el.type || "text").toLowerCase() : "";
    const arrow = tag === "textarea" && getComputedStyle(el).getPropertyValue("resize").trim() !== "none" || tag === "select" && !el.multiple && (el.size ?? 0) <= 1 && getComputedStyle(el).getPropertyValue("appearance").trim() !== "none";
    const row = (more) => [{ nodeId: item.nodeId, tag, shows: null, ...arrow ? { arrow } : {}, ...more }];
    const button = /^(button|submit|reset)$/.test(type);
    if (tag === "input" && !button && !/^(text|search|email|url|tel|number|password)$/.test(type)) return row({ picture: true });
    const value = el.value ?? "", hint = tag === "select" || button ? "" : el.getAttribute("placeholder") ?? "";
    let shown = value, placeholder = false;
    if (listed) shown = tag === "option" ? el.label ?? el.text ?? "" : el.getAttribute("label") ?? "";
    else if (tag === "select") {
      const c = dt.controlText(el);
      if (listBox(el)) {
        const bare = inView(el).filter((o) => !known.has(pathOf(o)) && (o.label ?? o.getAttribute("label") ?? "").trim() !== "").length;
        return bare ? row({ why: `this list box shows ${bare} option(s) or group(s) that are no layer of the file: not compared` }) : row({ shows: "" });
      }
      shown = c !== null && "text" in c ? c.text : "";
    } else if (button) {
      if (type !== "button" && !el.hasAttribute("value") && value === "") {
        const label = labels.get(item.path);
        if (label === void 0) return row({ ownLabel: true, why: `an <input type="${type}"> without a value shows the browser's own label, which could not be read` });
        shown = label;
      }
    } else if (value === "") {
      shown = hint;
      placeholder = hint.trim() !== "";
    }
    const cs = getComputedStyle(el), ps = placeholder ? getComputedStyle(el, "::placeholder") : cs;
    shown = dt.asDrawn(el, shown, ps);
    const get = (k) => cs.getPropertyValue(k).trim(), px = (k) => parseFloat(get(k)) || 0;
    const opacity = parseFloat(ps.getPropertyValue("opacity"));
    const own = (k) => ps.getPropertyValue(k).trim();
    const styled = tag === "optgroup" ? { label: { color: own("color"), fontFamily: own("font-family"), fontSize: own("font-size"), fontWeight: own("font-weight"), letterSpacing: own("letter-spacing"), textTransform: own("text-transform") } } : placeholder ? { placeholder: { opacity: Number.isFinite(opacity) ? opacity : 1, fontFamily: own("font-family"), fontSize: own("font-size"), fontWeight: own("font-weight"), letterSpacing: own("letter-spacing"), textTransform: own("text-transform") } } : {};
    const text = tag === "textarea" ? shown.replace(/\r\n?/g, "\n") : button ? dt.whiteSpace(cs).spaces ? shown.replace(/\r\n?/g, "\n") : shown.replace(/\s+/g, " ").trim() : shown.replace(/[\r\n]+/g, tag === "select" || listed ? " " : "");
    const clear2 = (v) => v === "transparent" || /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(v) || /\/\s*0%?\)$/.test(v);
    if (!text.trim() || clear2(own("color")) || placeholder && (opacity === 0 || own("visibility") === "hidden")) return row({ shows: "" });
    const out = row({ shows: text, ...styled }), first = out[0];
    const face = wordsAt.get(item.path)?.font?.family;
    if (first && face) first.drawnWith = face;
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen || !first) return out;
    pen.font = `${own("font-style")} ${own("font-weight")} ${own("font-size")} ${own("font-family")}`;
    const spacing = own("letter-spacing"), words = own("word-spacing");
    pen.letterSpacing = /px$/.test(spacing) ? spacing : "0px";
    pen.wordSpacing = /px$/.test(words) ? words : "0px";
    const tt = own("text-transform");
    const cased = (t) => tt === "uppercase" ? t.toUpperCase() : tt === "lowercase" ? t.toLowerCase() : tt === "capitalize" ? t.replace(/(^|[^\p{L}\p{N}\p{M}'\u2019])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()) : t;
    for (let e = el; e; e = dt.parent(e)) {
      const st = getComputedStyle(e), m = /^matrix\(([^)]+)\)$/.exec(st.getPropertyValue("transform").trim()), n = (m?.[1] ?? "").split(",").map(Number);
      if (/^matrix3d/.test(st.getPropertyValue("transform").trim()) || !/^(none)?$/.test(st.getPropertyValue("rotate").trim()) || m && (Math.abs(n[1] ?? 0) > 1e-3 || Math.abs(n[2] ?? 0) > 1e-3 || (n[0] ?? 1) <= 0)) {
        first.boxWhy = "the control is turned, mirrored or skewed: where its words are cannot be worked out";
        return out;
      }
    }
    const box = pageRect(el), sidesW = px("border-left-width") + px("padding-left") + px("border-right-width") + px("padding-right");
    const full = px("width") + (get("box-sizing") === "border-box" ? 0 : sidesW), scale = full > 0 ? box.w / full : 1;
    const left = px("border-left-width") + px("padding-left") + (tag === "optgroup" ? 2 : 0), right = full - px("border-right-width") - px("padding-right"), room = right - left;
    const indentOf = get("text-indent"), indent = /%$/.test(indentOf) ? room * parseFloat(indentOf) / 100 : parseFloat(indentOf) || 0;
    const rtl = get("direction") === "rtl", align = get("text-align");
    const side = /center/.test(align) ? "center" : /right/.test(align) || (align === "end" ? !rtl : !/left/.test(align) && rtl) ? "right" : "left";
    const wraps = tag === "textarea" && !/^(pre|nowrap)$/.test(get("white-space")) && get("text-wrap-mode") !== "nowrap" && (el.getAttribute("wrap") ?? "").toLowerCase() !== "off";
    const tabSize = own("tab-size"), tabs = parseFloat(tabSize), stop = /px$/.test(tabSize) ? tabs : (Number.isFinite(tabs) ? tabs : 8) * pen.measureText(" ").width;
    const advance = (t, by = 0) => t.split("	").reduce((at2, part, i) => {
      const near = i === 0 || !(stop > 0) ? at2 : (Math.floor(at2 / stop) + 1) * stop;
      return (near - at2 < pen.measureText(" ").width / 2 && near > at2 ? near + stop : near) + pen.measureText(part).width;
    }, by) - by;
    const lines = text.split("\n").map((l, i) => ({ l, by: i === 0 ? indent : 0 })).filter(({ l }) => l.trim()).map(({ l, by }) => {
      const t = cased(tag === "select" || listed ? l.replace(/\s+/g, " ").trim() : l), letters = t.trim(), chars = Array.from(letters), whole = advance(t, by);
      const before = advance(t.slice(0, t.length - t.trimStart().length), by), w2 = advance(t.trimEnd(), by) - before;
      const from = whole + by > room ? rtl ? right - by - whole : left + by : side === "center" ? left + (room - whole + (rtl ? -by : by)) / 2 : side === "right" ? right - whole - (rtl ? by : 0) : left + (rtl ? 0 : by);
      const z = pen.measureText(chars[chars.length - 1] ?? ""), start = -(pen.measureText(chars[0] ?? "").actualBoundingBoxLeft ?? 0), end = z.width - (z.actualBoundingBoxRight ?? z.width);
      return { over: whole + by > room + 0.5, x: from + (rtl ? 0 : before), w: w2, start, end };
    });
    const drawn = wordsAt.get(item.path), only = lines.length === 1 ? lines[0] : void 0, exact = drawn !== void 0 && drawn.lines === 1 && only !== void 0 && !wraps && !/\n/.test(text.trim());
    const space = exact && drawn.inner ? drawn.inner.w / scale : room;
    if (exact) {
      only.x = (drawn.x - box.x) / scale;
      only.w = drawn.w / scale;
      only.over = drawn.w / scale > space + 0.5;
    }
    const at = lines.reduce((a, b) => b.x < a.x ? b : a), wide = lines.reduce((a, b) => b.w > a.w ? b : a), over = lines.some((l) => l.over);
    const size = parseFloat(ps.getPropertyValue("font-size")) || 16;
    const slack = {}, whys = [];
    if (exact) {
    } else if (tag === "select" && arrow) {
      slack.x = side === "left" && !rtl ? ROOM : room;
      whys.push("the browser keeps room of its own beside a <select>'s words");
    } else if (side !== "left" && /^(number|search)$/.test(type)) {
      slack.x = ROOM;
      whys.push(`the browser keeps room for its own button in an <input type="${type}">`);
    }
    if (!exact && tag === "select" && arrow && wide.w > room - ROOM) slack.w = ROOM;
    if (over) {
      slack.w = wraps ? room : 2 * size;
      if (!exact && (side !== "left" || rtl)) slack.x = room;
      whys.push(wraps ? "it is wrapped by the control: how wide its widest line is cannot be read" : "it is longer than the control, which cuts it off");
    }
    const plain2 = (k) => /^(normal|auto|none|100%)?$/.test(own(k));
    if (!exact && !["font-feature-settings", "font-variation-settings", "font-variant-caps", "font-variant-numeric", "font-variant-ligatures", "font-variant-alternates", "font-variant-east-asian", "font-variant-position", "font-kerning", "font-stretch"].every(plain2)) {
      slack.w = Math.max(slack.w ?? 0, 2 * size);
      if (side !== "left" || rtl) slack.x = Math.max(slack.x ?? 0, 2 * size);
      whys.push("its font settings are not in the width worked out for it");
    }
    const w = over ? Math.min(wide.w, space) : wide.w, inPage = (v) => r23(box.x + v * scale);
    first.box = {
      x: inPage(at.x),
      w: r23(w * scale),
      ink: { x: inPage(at.x + at.start), w: r23((w - wide.start - wide.end) * scale) },
      ...whys.length ? { slack: { ...slack.x !== void 0 ? { x: r23(slack.x * scale) } : {}, ...slack.w !== void 0 ? { w: r23(slack.w * scale) } : {}, why: whys.join("; ") } } : {}
    };
    return out;
  });
}

// design-to-code/probe-lines.ts
function measureTextLines(input) {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  const r23 = (n) => Math.round(n * 100) / 100;
  const css = (e, k) => getComputedStyle(e).getPropertyValue(k).trim();
  const flat = (t) => t.replace(/[\s\u200b-\u200f\u2060\ufeff\u00ad]+/g, " ").trim().toLowerCase();
  const OBJECT = "\uFFFC";
  const LONGEST = 5e4;
  const scaleOf = (el) => {
    let k = el.currentCSSZoom || 1;
    for (let e = el; e; e = dt.parent(e)) {
      if (!/^(none)?$/.test(css(e, "rotate"))) return null;
      const s = css(e, "scale");
      if (!/^(none)?$/.test(s)) {
        const [x = 1, y = x] = s.split(/\s+/).map(parseFloat);
        if (x !== y || !(x > 0)) return null;
        k *= x;
      }
      const t = css(e, "transform");
      if (/^(none)?$/.test(t)) continue;
      const m = /^matrix\(([^)]*)\)$/.exec(t), [a = 0, b = 1, c = 1, d = 0] = (m?.[1] ?? "").split(",").map(parseFloat);
      if (!m || b !== 0 || c !== 0 || a !== d || !(a > 0)) return null;
      k *= a;
    }
    return k;
  };
  const EDGE = "\uFDD4";
  const read2 = (el, own, split2 = false) => {
    const out = [];
    let blocks = false;
    const walk = (e) => {
      const s = getComputedStyle(e), { breaks, spaces } = dt.whiteSpace(s), shows2 = /^(visible)?$/.test(s.getPropertyValue("visibility").trim());
      let k = 0;
      for (const n of Array.from(e.childNodes)) {
        if (n.nodeType === 3) {
          const v = n.nodeValue || "";
          if (!shows2) continue;
          for (let i = 0; i < v.length; i++) {
            const ch = v.charAt(i);
            if (ch === "\r" || ch === "\n") {
              if (ch === "\n" && v.charAt(i - 1) === "\r") continue;
              out.push({ ch: breaks ? "\n" : "\f", n, at: i, by: e });
            } else out.push({ ch: /[ \t\f]/.test(ch) && !spaces ? "\f" : ch === "\f" ? " " : ch, n, at: i, by: e });
          }
          continue;
        }
        if (n.nodeType !== 1) continue;
        const c = e.children[k++];
        if (!c) continue;
        const tag = c.tagName.toLowerCase(), d = css(c, "display");
        if (tag === "br") {
          if (d !== "none") out.push({ ch: "\n", n: null, at: 0, by: e });
          continue;
        }
        if (d === "none" || /^(script|style|template|noscript)$/.test(tag) || !split2 && /^(absolute|fixed)$/.test(css(c, "position"))) continue;
        if (d !== "contents" && Number(css(c, "opacity")) === 0) continue;
        if (/^(svg|img|canvas|video|picture)$/.test(tag) || own) {
          if (c.getBoundingClientRect().width > 0) out.push({ ch: OBJECT, n: null, at: 0, by: e });
          continue;
        }
        if (split2 && dt.controlText(c) === null && (!/^(inline|contents)/.test(d) || !/^(none)?$/.test(css(c, "float")))) {
          out.push({ ch: EDGE, n: null, at: 0, by: c });
          walk(c);
          out.push({ ch: EDGE, n: null, at: 0, by: e });
          continue;
        }
        if (dt.controlText(c) !== null || (!/^(inline|contents)/.test(d) || !/^(none)?$/.test(css(c, "float"))) && flat(c.textContent || "")) {
          blocks = true;
          continue;
        }
        const from = out.length;
        walk(c);
        if (/^inline-/.test(d)) {
          while (out.length > from && out[out.length - 1]?.ch === "\f") out.pop();
          while (out.length > from && out[from]?.ch === "\f") out.splice(from, 1);
        }
      }
    };
    walk(el);
    return blocks ? null : out;
  };
  const collapsed = (all) => {
    const out = [];
    for (const c of all) {
      const last = out[out.length - 1];
      if (c.ch === "\n") while (out[out.length - 1]?.ch === "\f") out.pop();
      if (c.ch === "\f" && (!last || last.ch === "\n" || last.ch === "\f")) continue;
      out.push(c);
    }
    while (out[out.length - 1]?.ch === "\f") out.pop();
    if (out[out.length - 1]?.ch === "\n") out.pop();
    return out.map((c) => c.ch === "\f" ? { ...c, ch: " " } : c);
  };
  const wordsOf = (list) => list.map((c) => c.ch === OBJECT ? "" : c.ch).join("");
  const range = document.createRange();
  const boxes = (list) => {
    const out = [];
    for (let i = 0; i < list.length; ) {
      const a = list[i];
      let j = i + 1;
      while (j < list.length && list[j]?.n === a?.n && list[j]?.at === (list[j - 1]?.at ?? 0) + 1) j++;
      if (a?.n) {
        range.setStart(a.n, a.at);
        range.setEnd(a.n, a.at + (j - i));
        out.push(...Array.from(range.getClientRects()).filter((r) => r.width > 0));
      }
      i = j;
    }
    return out;
  };
  const FONT = [
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "font-stretch",
    "font-size-adjust",
    "font-kerning",
    "font-optical-sizing",
    "font-feature-settings",
    "font-variation-settings",
    "font-variant-ligatures",
    "font-variant-caps",
    "font-variant-numeric",
    "font-variant-east-asian",
    "font-variant-alternates",
    "font-variant-position",
    "text-rendering",
    "letter-spacing"
  ];
  const widths = /* @__PURE__ */ new Map();
  const fontOf = (e) => {
    const s = getComputedStyle(e);
    return FONT.map((k) => [k, s.getPropertyValue(k).trim()]).filter(([, v]) => v !== "");
  };
  const plainOf = (tag, style) => {
    const e = document.createElement(tag);
    for (const [k, v] of [["all", "initial"], ...style]) e.style.setProperty(k, v, "important");
    return e;
  };
  const HIDDEN = [["display", "block"], ["position", "absolute"], ["visibility", "hidden"], ["white-space", "pre"], ["width", "max-content"]];
  const widthIn = (e, text) => {
    if (text === "") return 0;
    const font = fontOf(e), key = JSON.stringify([text, font]), known = widths.get(key);
    if (known !== void 0) return known;
    const line = plainOf("dt-spaces", [...HIDDEN, ...font]);
    line.textContent = text;
    document.documentElement.prepend(line);
    const wide = parseFloat(getComputedStyle(line).getPropertyValue("width")) || 0;
    line.remove();
    widths.set(key, wide);
    return wide;
  };
  const spaceIn = (e) => widthIn(e, " ".repeat(50)) / 50;
  const gapTo = (el, before) => {
    const box = el.getBoundingClientRect();
    for (let e = el, up = dt.parent(e); up; e = up, up = dt.parent(e)) {
      const all = Array.from(up.children), at = all.indexOf(e), rest = before ? all.slice(0, Math.max(0, at)).reverse() : all.slice(at + 1);
      const next = rest.find((c) => {
        const r = c.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !/^(absolute|fixed)$/.test(css(c, "position")) && css(c, "visibility") === "visible";
      })?.getBoundingClientRect();
      if (next) return r23(before ? box.top - next.bottom : next.top - box.bottom);
      if (/^(absolute|fixed)$/.test(css(e, "position"))) return null;
    }
    return null;
  };
  const isLetter = (c) => c !== void 0 && c.ch !== OBJECT && !/\s/.test(c.ch);
  const cutBy = /* @__PURE__ */ new Map();
  const cutOff = (e) => {
    const known = cutBy.get(e);
    if (known !== void 0) return known;
    let cut2 = null;
    for (let x = e; x && !cut2; x = dt.parent(x)) {
      cut2 = !/^(none)?$/.test(css(x, "-webkit-line-clamp")) && x.scrollHeight > x.clientHeight ? "clamp" : !/^(clip)?$/.test(css(x, "text-overflow")) && x.scrollWidth > x.clientWidth ? "edge" : null;
      if (x === document.body) break;
    }
    cutBy.set(e, cut2);
    return cut2;
  };
  const NO_WIDTH = /[\u200b-\u200f\u2060\ufeff\u00ad]/;
  const apartOf = (chars, words) => {
    const design = [];
    let gap = "";
    for (const ch of words) {
      if (/\s/.test(ch)) gap += ch;
      else if (!NO_WIDTH.test(ch)) {
        design.push({ ch, gap });
        gap = "";
      }
    }
    const list = [];
    let have = "", nth = 0, text = "";
    for (const [i, c] of chars.entries()) {
      if (c.ch === OBJECT || /\s/.test(c.ch)) {
        have += c.ch;
        continue;
      }
      if (NO_WIDTH.test(c.ch)) continue;
      const last = list[list.length - 1];
      if (last && have === "" && last.list[last.list.length - 1]?.n === c.n) last.list.push(c);
      else list.push({ list: [c], at: i, nth, have, text: "" });
      text += c.ch;
      have = "";
      nth += /[\udc00-\udfff]/.test(c.ch) ? 0 : 1;
    }
    if (nth !== design.length || text.toLowerCase() !== design.map((d) => d.ch).join("").toLowerCase()) return [];
    const scale = list[0] ? scaleOf(list[0].list[0]?.by) : null, out = [];
    if (scale === null) return [];
    for (const w of list) w.text = w.list.map((c) => c.ch).join("");
    const drawn = /* @__PURE__ */ new Map(), boxOf = (w) => {
      const known = drawn.get(w) ?? boxes(w.list);
      drawn.set(w, known);
      return known;
    };
    const lineOf = /* @__PURE__ */ new Map();
    let line = [];
    for (const w of list) {
      if (w.have.includes("\n") || /[\n\u2028\u2029]/.test(design[w.nth]?.gap ?? "")) line = [];
      line.push(w);
      lineOf.set(w, line);
    }
    const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, level = (a, b) => {
      const x = (a.top + a.bottom) / 2, y = (b.top + b.bottom) / 2;
      return x > b.top && x < b.bottom || y > a.top && y < a.bottom;
    };
    const readsOf = /* @__PURE__ */ new Map(), reads = (words2) => {
      const known = readsOf.get(words2), all = known ? "" : words2.map((x) => x.text).join(""), read3 = known ?? { rtl: RTL.test(all), both: RTL.test(all) && Array.from(all).some((c) => !RTL.test(c) && /[\p{L}\p{N}]/u.test(c)) };
      readsOf.set(words2, read3);
      return read3;
    };
    for (const [i, w] of list.entries()) {
      const prev = list[i - 1], want = design[w.nth]?.gap ?? "", mine = lineOf.get(w) ?? [];
      if (!prev || lineOf.get(prev) !== mine || !/^[ \u00a0]*$/.test(want) || w.have.includes(OBJECT)) continue;
      const a = boxOf(prev).at(-1), b = boxOf(w)[0], A = prev.list[prev.list.length - 1]?.by, B = w.list[0]?.by;
      if (!a || !b || !A || !B || !level(a, b)) continue;
      const { rtl, both } = reads(mine);
      if (both || cutOff(B) || rtl !== (css(B, "direction") === "rtl")) continue;
      if (css(B, "text-align") === "justify") {
        const z = boxOf(mine[mine.length - 1] ?? w).at(-1);
        if (css(B, "text-align-last") === "justify" || z && !level(b, z)) continue;
      }
      const between2 = chars.slice(w.at - w.have.length, w.at), own = between2.reduce((s, c) => s + (c.n ? spacingIn(c.by) : 0), 0);
      const spaces = [A, B, ...between2.map((c) => c.by)].map(spaceIn), space = Math.min(...spaces);
      const d = (rtl ? a.left - b.right : b.left - a.right) / scale - own, least = want.length * space, most = want.length * Math.max(...spaces);
      out.push({ at: w.at, want, have: w.have, off: d < least ? d - least : d > most ? d - most : 0, space, text: `${prev.text.slice(-20)}${want}${w.text.slice(0, 20)}` });
    }
    return out;
  };
  const near = (g) => Math.abs(g.off) <= Math.max(2, g.space / 2);
  const withSpaces = (chars, words) => {
    const at = new Map(apartOf(chars, words).filter((g) => g.want !== "" && g.have === "" && near(g)).map((g) => [g.at, g.want]));
    return at.size ? chars.flatMap((c, i) => [...Array.from(at.get(i) ?? "").map((ch) => ({ ch, n: null, at: 0, by: c.by })), c]) : null;
  };
  const wordsFrom = (el, want) => {
    const all = read2(el, false);
    if (all !== null && flat(wordsOf(all)) === want) return { of: el, all };
    for (let e = el; e; e = Array.from(e.children).find((c) => flat(c.textContent || "").includes(want))) {
      const own = read2(e, true);
      if (own !== null && flat(wordsOf(own)) === want) return { of: e, all: own };
    }
    return null;
  };
  const blockLines = (el, words) => {
    if (dt.controlText(el) !== null) return null;
    const all = read2(el, false, true), bare = (t) => t.replace(/\s+/g, "");
    if (all === null || !all.some((c) => c.ch === EDGE) && bare(words) === words || bare(wordsOf(all.filter((c) => c.ch !== EDGE))) !== bare(dt.shownText(el, false))) return null;
    const parts = [[]];
    for (const c of all) {
      if (c.ch === EDGE) parts.push([]);
      else parts[parts.length - 1]?.push(c);
    }
    const worded = parts.filter((p) => p.some(isLetter)), scale = scaleOf(el);
    if (!worded.length) return null;
    const turned = (e) => scaleOf(e) !== scale || !/^(horizontal-tb)?$/.test(css(e, "writing-mode"));
    if (scale === null || turned(el) || [...new Set(worded.flat().map((c) => c.by))].some(turned)) return worded.length > 1 ? "turned" : null;
    const chars = [], cuts = /* @__PURE__ */ new Set(), rtl = css(el, "direction") === "rtl";
    const word = (p, last2) => {
      const at = last2 ? p.findLastIndex(isLetter) : p.findIndex(isLetter), step = last2 ? -1 : 1;
      let to = at;
      while (isLetter(p[to])) to += step;
      const b = boxes(last2 ? p.slice(to + 1, at + 1) : p.slice(at, to));
      return last2 ? b.at(-1) : b[0];
    };
    const mid = (r) => (r.top + r.bottom) / 2;
    const apart = (a, b) => mid(b) > a.bottom && mid(a) < b.top || mid(b) < a.top && mid(a) > b.bottom || mid(b) > mid(a) + (a.bottom - a.top) / 4 && (rtl ? b.right > a.left + 1 : b.left < a.right - 1);
    const empty = (p, beside, before) => {
      const lines = wordsOf(p.filter((c) => c.ch !== "\f")).split("\n"), r = p[0]?.by.getBoundingClientRect();
      if (lines[lines.length - 1] === "") lines.pop();
      return !r || !beside || p[0]?.by === el || !(before ? r.bottom <= mid(beside) : r.top >= mid(beside)) ? [] : lines.map(() => ({ ch: "\n", n: null, at: 0, by: el }));
    };
    const first = parts.findIndex((p) => p.some(isLetter)), last = parts.findLastIndex((p) => p.some(isLetter));
    for (const p of parts.slice(0, first)) chars.push(...empty(p, word(parts[first] ?? [], false), true));
    let prev = null, space = false;
    for (const [i, p] of parts.entries()) {
      if (i < first || i > last) continue;
      let own = collapsed(p);
      if (!own.some(isLetter)) {
        space ||= p.some((c) => c.ch !== OBJECT);
        continue;
      }
      const a = prev && word(prev, true), b = word(p, false);
      if (prev) {
        const from = own.findIndex(isLetter), kept = own.slice(0, from).findLastIndex((c) => c.ch === "\n");
        own = own.slice(kept + 1);
        const holder = p[0] && inlineOf(p[0].by, el).at(-1), under = holder && /^(block|list-item|flow-root)$/.test(css(holder, "display")) && /^(none)?$/.test(css(holder, "float")) && cutOff(holder) === "clamp";
        if (a && b && (under || apart(a, b))) {
          const end = chars.findLastIndex(isLetter), rest = chars.slice(end + 1).findIndex((c) => c.ch === "\n");
          if (rest >= 0) chars.length = end + 1 + rest;
          const cut2 = { ch: "\n", n: null, at: 0, by: el };
          cuts.add(cut2);
          chars.push(cut2);
        } else if (space || prev[prev.length - 1]?.ch === "\f" || p[0]?.ch === "\f") chars.push({ ch: " ", n: null, at: 0, by: el });
      }
      chars.push(...own);
      prev = p;
      space = false;
    }
    const ends = parts.slice(last + 1).flatMap((p) => empty(p, word(parts[last] ?? [], true), false));
    const spaced = withSpaces(chars, words);
    if (!spaced && parts.length === 1) return null;
    return spaced || cuts.size || ends.length || chars[0]?.ch === "\n" ? { chars: [...spaced ?? chars, ...ends], cuts } : null;
  };
  const blocksOf = (el) => {
    const all = read2(el, false);
    return all !== null ? [all] : [read2(el, true) ?? [], ...Array.from(el.children).flatMap((c) => dt.controlText(c) !== null || Number(css(c, "opacity")) === 0 ? [] : blocksOf(c))];
  };
  const spacingIn = (e, pseudo) => {
    const v = getComputedStyle(e, pseudo).getPropertyValue("word-spacing").trim(), n = parseFloat(v) || 0;
    return /%$/.test(v) ? n / 100 * spaceIn(e) : n;
  };
  const wordSpacingOf = (el, item) => {
    const control = dt.controlText(el);
    if (control !== null) return /\S[ \u00a0]+\S/.test(item.hint ? item.words : "text" in control ? control.text : "") ? spacingIn(el, item.hint ? "::placeholder" : void 0) : 0;
    const scale = scaleOf(el);
    if (scale === null || !/^(horizontal-tb)?$/.test(css(el, "writing-mode"))) return 0;
    const found = wordsFrom(el, flat(item.words)), by = /* @__PURE__ */ new Map();
    let most = 0;
    for (const all of found ? [found.all] : blocksOf(el)) {
      for (const c of all) if (!by.has(c.by)) by.set(c.by, spacingIn(c.by));
      if (![...by.values()].some((v) => v !== 0)) continue;
      const chars = collapsed(all);
      const word = (i, step) => {
        let j = i;
        while (isLetter(chars[j])) j += step;
        return step === 1 ? boxes(chars.slice(i, j))[0] : boxes(chars.slice(j + 1, i + 1)).at(-1);
      };
      const level = (a, b) => {
        const x = (a.top + a.bottom) / 2, y = (b.top + b.bottom) / 2;
        return x > b.top && x < b.bottom || y > a.top && y < a.bottom;
      };
      for (const [i, c] of chars.entries()) {
        const more = by.get(c.by) ?? 0;
        if (!/[ \u00a0]/.test(c.ch) || Math.abs(more) <= Math.abs(most) || !c.n) continue;
        let from = i, to = i, end = i;
        while (from >= 0 && chars[from]?.ch !== "\n" && !isLetter(chars[from])) from--;
        while (to < chars.length && chars[to]?.ch !== "\n" && !isLetter(chars[to])) to++;
        if (!isLetter(chars[from]) || !isLetter(chars[to])) continue;
        const a = word(from, -1), b = word(to, 1);
        if (!a || !b || !level(a, b)) continue;
        range.setStart(c.n, c.at);
        range.setEnd(c.n, c.at + 1);
        const extra = Array.from(range.getClientRects()).reduce((w, r) => Math.max(w, r.width), 0) / scale - spaceIn(c.by);
        if (css(c.by, "text-align") === "justify") {
          if (css(c.by, "text-align-last") === "justify") continue;
          for (let k = to; k < chars.length && chars[k]?.ch !== "\n"; k++) if (isLetter(chars[k])) end = k;
          const z = word(end, -1);
          if (z && !level(a, z)) continue;
        }
        if (Math.abs(extra - more) < Math.abs(extra)) most = more;
      }
    }
    return r23(most);
  };
  const inlineOf = (e, of) => {
    const out = [e];
    for (let x = e; x !== of && /^(inline|contents)$/.test(css(x, "display")); ) {
      const up = dt.parent(x);
      if (!up) break;
      out.push(x = up);
    }
    return out;
  };
  const naturally = (rows, of, scale) => {
    const all = plainOf("dt-rows", HIDDEN), tall = [], blocks = [], twins = [];
    const put = (block, words) => {
      const row = plainOf("dt-row", [["display", "block"], ...fontOf(block)]), parts = words.map(({ by, text }) => {
        const part = plainOf("dt-part", [...fontOf(by), ["vertical-align", by === block ? "baseline" : css(by, "vertical-align")]]);
        part.textContent = text;
        return part;
      });
      for (const p of parts.toReversed()) row.prepend(p);
      return { row, parts };
    };
    for (const r of rows) {
      const block = inlineOf(r.by, of).at(-1) ?? of, words = [];
      for (const c of r.words) {
        const last = words[words.length - 1];
        if (last?.by === c.by) last.text += c.ch;
        else if (c.by === r.by || c.by === block || parseFloat(css(c.by, "font-size")) >= parseFloat(css(r.by, "font-size")) || inlineOf(c.by, block).slice(0, -1).every((e) => css(e, "line-height") === "normal")) words.push({ by: c.by, text: c.ch });
      }
      const real = put(block, words), twin = put(block, words.map((w) => ({ by: w.by, text: "x" })));
      tall.push(real.parts);
      blocks.push(real.row);
      twins.push(twin.row);
    }
    const one = put(of, [{ by: of, text: "x" }]).row;
    for (const e of [...blocks, one, ...twins].toReversed()) all.prepend(e);
    document.documentElement.prepend(all);
    const height = (e) => e.getBoundingClientRect().height;
    const mids = tall.map((parts) => {
      let best = null;
      for (const p of parts) {
        const b = p.getBoundingClientRect();
        if (!best || b.bottom - b.top > best.bottom - best.top + 0.5) best = b;
      }
      return best ? (best.top + best.bottom) / 2 * scale : 0;
    });
    const read3 = { mids, high: height(one) * scale, grown: blocks.map((b, i) => height(b) > height(twins[i] ?? b) + 0.5) };
    all.remove();
    return read3;
  };
  const stepsOf = (lines, item, of, scale) => {
    const rows = lines.flat(), free = item.auto && rows.length > 1 ? naturally(rows, of, scale) : null, out = [];
    const isSet = (r) => inlineOf(r.by, of).some((e) => css(e, "line-height") !== "normal"), sizes = (r) => [...new Set(r.words.map((c) => c.by))].map((e) => css(e, "font-size"));
    const sizeOf = (r) => parseFloat(css(r.by, "font-size")) || 0, several2 = new Set(rows.map(sizeOf)).size > 1;
    const shown = /* @__PURE__ */ new Map(), hidden = /* @__PURE__ */ new Set();
    for (const r of rows) for (let x = r.by; x; x = dt.parent(x)) {
      const most = parseInt(css(x, "-webkit-line-clamp"), 10);
      if (!(most > 0)) continue;
      const nth = (shown.get(x) ?? 0) + 1;
      shown.set(x, nth);
      if (nth > most) hidden.add(r);
      break;
    }
    let i = 0;
    for (const [line, own] of lines.entries()) {
      const within = [];
      for (const [k, b] of own.entries()) {
        const a = rows[i - 1], at = i++;
        if (!a || hidden.has(a) || hidden.has(b)) continue;
        const step = {
          line,
          ...k ? { within: true } : {},
          step: r23(b.mid - a.mid),
          ...(/* @__PURE__ */ new Set([...sizes(a), ...sizes(b)])).size > 1 ? { mixed: true } : {},
          ...several2 ? { sizes: [sizeOf(a), sizeOf(b)], ...((struts) => struts.length ? { strut: Math.max(...struts) } : {})([a, b].flatMap((r) => {
            const block = parseFloat(css(inlineOf(r.by, of).at(-1) ?? of, "font-size"));
            return block > sizeOf(r) ? [block] : [];
          })) } : {},
          ...free ? { natural: r23((free.mids[at] ?? 0) - (free.mids[at - 1] ?? 0)), high: r23(free.high), ...isSet(a) || isSet(b) ? { set: true } : {}, ...free.grown[at] || free.grown[at - 1] ? { grown: true } : {} } : {}
        };
        (k ? within : out).push(step);
      }
      const by = (s) => s.step - (s.natural ?? 0);
      if (within.length) {
        const sorted = within.toSorted((a, b) => by(a) - by(b)), [least] = sorted, most = sorted.at(-1);
        if (least) out.push(least);
        if (most && least && by(most) > by(least)) out.push(most);
      }
    }
    return out;
  };
  const rowEndsOf = (item, drawn, scale) => {
    let full = false;
    const all = item.words.split(/[\n\u2028\u2029]/), texts = all.filter((l) => /\S/.test(l)), letters = (r) => r.words.filter((c) => !NO_WIDTH.test(c.ch));
    if (texts.length !== drawn.length) return null;
    const out = drawn.map((rows, k) => rows.map((_r, j) => {
      const l = texts[k] ?? "", tail = j === rows.length - 1 ? /\s*$/.exec(l)?.[0] ?? "" : "";
      return { lead: j ? "" : /^\s*/.exec(l)?.[0] ?? "", tail: l === all[all.length - 1] && k === texts.length - 1 ? tail.replace(/ +$/, "") : tail };
    }));
    const gaps = [], room = item.room;
    let gap = "", nth = 0;
    for (const ch of item.words) {
      if (/\s/.test(ch)) gap += ch;
      else if (!NO_WIDTH.test(ch)) {
        gaps.push(gap);
        gap = "";
      }
    }
    if (room === void 0 || gaps.length !== drawn.flat().reduce((s, r) => s + letters(r).length, 0)) return { rows: out, full };
    for (const [k, rows] of drawn.entries()) for (const [j, r] of rows.entries()) {
      const own = letters(r), from = nth, last = own.at(-1), ends = out[k]?.[j], next = out[k]?.[j + 1];
      nth += own.length;
      const after = gaps[nth] ?? "";
      if (!last || !ends) continue;
      const wide = (t) => widthIn(last.by, t.replace(/\t/g, " ")) * scale, bare = (t) => t.replace(/ +$/, ""), used = r.r - r.l + wide(ends.lead) + (j ? 0 : (item.indents?.[all.indexOf(texts[k] ?? "")] ?? 0) * scale);
      if (!next) full ||= /[^ \t]/.test(ends.tail) && used + wide(bare(ends.tail)) > room + 0.1;
      if (!next || !/[^ ]/.test(after) || /[\n\u2028\u2029]/.test(after)) continue;
      const joined = /[\u05d0-\u05f2\ufb1d-\ufb4f]/.test(last.ch) && /^[^ \u00a0\u2007\u202f]$/.test(after), several2 = gaps.slice(from + 1, nth).some((g) => g !== ""), known = !item.odd && /^\u2003+ *$/.test(after);
      const cuts = joined ? [] : [...Array.from(after.matchAll(/ +/g), (m) => m.index + m[0].length), .../[ \u00a0\u2007\u202f]$/.test(after) ? [] : [after.length]];
      const split2 = (most) => {
        const cut2 = cuts.findLast((p) => {
          const w = wide(bare(after.slice(0, p)));
          return w === 0 || used + w <= most;
        });
        return cut2 === void 0 ? null : [after.slice(cut2), bare(after.slice(0, cut2))];
      };
      const kept = ["", bare(after)], a = split2(room - 1), b = split2(room + 1);
      let or;
      if (a) {
        [next.lead, ends.tail] = a;
        if (b && b[1] !== a[1]) or = b;
      } else {
        next.lead = after;
        if (joined || several2) next.elsewhere = true;
        else next.carried = true;
        or = joined ? known ? void 0 : kept : b ?? (!known ? kept : several2 ? [after, ""] : void 0);
      }
      if (or) {
        next.or = [or[0], next.tail];
        ends.or = [ends.or?.[0] ?? ends.lead, or[1]];
      }
    }
    return { rows: out, full };
  };
  const designEnds = (item, drawn, ends, rtl, scale, of) => {
    const all = item.words.split(/[\n\u2028\u2029]/), at = all.flatMap((l, i) => /\S/.test(l) ? [i] : []), WIDE = /[\u1680\u2000-\u200a\u202f\u205f]/;
    if (!ends) return null;
    const wideIn = (e, t) => e ? widthIn(e, t.replace(/\t/g, " ")) * scale : 0, rows = drawn.flatMap((list, k) => list.map((w, j) => ({ w, j, k, ends: ends[k]?.[j] ?? { lead: "", tail: "" }, by: w.words[0]?.by, to: w.words.at(-1)?.by })));
    const lines = drawn.map((list, k) => ({ lead: ends[k]?.[0]?.lead ?? "", tail: ends[k]?.at(-1)?.tail ?? "", by: list[0]?.words[0]?.by, to: list.at(-1)?.words.at(-1)?.by }));
    const design = lines.some((l) => /[^\S \u00a0]/.test(l.lead + l.tail)) ? { design: lines.map((l) => [r23(wideIn(l.by, l.lead)), r23(wideIn(l.to, l.tail))]) } : {};
    const blank = all.flatMap((l, i) => !/\S/.test(l) && WIDE.test(l) ? [i === all.length - 1 ? l.replace(/ +$/, "") : l] : []);
    if (!blank.length && !rows.some((r) => WIDE.test(r.ends.lead + r.ends.tail + (r.ends.or?.join("") ?? "")))) return design;
    if (rows.some((r) => r.ends.or && WIDE.test(r.ends.or.join("") + r.ends.lead + r.ends.tail)) || blank.some((l) => rtl || item.room !== void 0 && wideIn(of, l) > item.room)) return { ...design, wideUnread: true };
    let left = Infinity, right = -Infinity, inkLeft = Infinity, inkRight = -Infinity;
    const place2 = (l, r, width) => item.align === "left" ? l : item.align === "right" ? -r - width : (l - r - width) / 2;
    for (const { w, j, k, ends: { lead, tail }, by, to } of rows) {
      const from = lead.search(WIDE), last = Array.from(tail).findLastIndex((c) => WIDE.test(c)), width = w.r - w.l, a = wideIn(by, lead) + (j ? 0 : (item.indents?.[at[k] ?? 0] ?? 0) * scale), b = wideIn(to, tail), x = rtl ? place2(b, a, width) : place2(a, b, width);
      const ahead = from >= 0 ? wideIn(by, lead.slice(rtl ? from + 1 : from)) : 0, after = last >= 0 ? wideIn(to, tail.slice(0, rtl ? last + 1 : last)) : 0;
      left = Math.min(left, x);
      right = Math.max(right, x + width);
      inkLeft = Math.min(inkLeft, x - (rtl ? after : ahead));
      inkRight = Math.max(inkRight, x + width + (rtl ? ahead : after));
    }
    for (const l of blank) {
      const x = place2(0, 0, wideIn(of, l));
      inkLeft = Math.min(inkLeft, x + wideIn(of, l.slice(0, l.search(WIDE))));
      inkRight = Math.max(inkRight, x + wideIn(of, l.slice(0, Array.from(l).findLastIndex((c) => WIDE.test(c)))));
    }
    return { ...design, wide: [r23(left - Math.min(left, inkLeft)), r23(Math.max(right, inkRight) - right)] };
  };
  const softOf = (drawn, ends, at, placeOf, scale) => drawn.flatMap((rows, k) => rows.flatMap((r, j) => {
    const e = ends?.[k]?.[j], first = j === 0, last = j === rows.length - 1, wide = (t, c) => c ? r23(widthIn(c.by, t) * scale) : 0;
    if (!e || first && last) return [];
    const px = ([l, t]) => [first ? 0 : wide(l, r.words[0]), last ? 0 : wide(t, r.words.at(-1))], [lead, tail] = px([e.lead, e.tail]), or = e.or && px(e.or);
    return lead || tail || or?.some((x) => x !== 0) || e.elsewhere ? [{ line: at[k] ?? 0, ...last ? { last: true } : first ? {} : { at: placeOf(r) }, lead, tail, ...or ? { or } : {}, ...e.carried ? { carried: true } : {}, ...e.elsewhere ? { elsewhere: true } : {} }] : [];
  }));
  const linesOf = (item, el, inBlocks) => {
    if (inBlocks === "turned") return { shown: "", unread: "turned", blocks: [] };
    const blocks = inBlocks && flat(wordsOf(inBlocks.chars)) === flat(item.words) ? inBlocks : null;
    if (dt.controlText(el) !== null || !/^(horizontal-tb)?$/.test(css(el, "writing-mode"))) return null;
    const found = blocks ? { of: el, all: blocks.chars } : wordsFrom(el, flat(item.words));
    if (!found) return null;
    const { of, all } = found;
    const scale = scaleOf(of);
    if (scale === null) return null;
    if (all.length > LONGEST) return { shown: "", unread: "long", ...blocks ? { blocks: [] } : {} };
    const chars = blocks ? all : collapsed(all), shown = wordsOf(chars), rtl = css(of, "direction") === "rtl";
    if (!shown.trim()) return null;
    const lines = [[]], cut2 = /* @__PURE__ */ new Set();
    for (const c of chars) {
      if (c.ch === "\n") {
        const next = [];
        lines.push(next);
        if (blocks?.cuts.has(c)) cut2.add(next);
      } else lines[lines.length - 1]?.push(c);
    }
    const between2 = [], drawn = [];
    const place2 = (w) => item.align === "left" ? w.l : item.align === "right" ? w.r : (w.l + w.r) / 2;
    const placeIn = (w) => {
      const over = Math.max(0, w.r - w.l - (item.room ?? Infinity));
      return place2(w) - (item.align === "center" ? (rtl ? -over : over) / 2 : item.align === (rtl ? "left" : "right") ? rtl ? -over : over : 0);
    };
    const texts = item.words.split(/[\n\u2028\u2029]/).filter((l) => /\S/.test(l)), glued = (k, nth) => {
      let i = 0;
      const l = texts[k] ?? "";
      for (let n = 0; i < l.length && n < nth; i++) if (/\S/.test(l[i] ?? "") && !NO_WIDTH.test(l[i] ?? "")) n++;
      return /^([^\S ]+)\s*\S/.exec(l.slice(i).replace(/^[\u200b-\u200f\u2060\ufeff\u00ad]+/, ""))?.[1] ?? "";
    };
    const nths = [];
    const first = [], lead = [], tail = [], others = [], last = [], lastWidth = [], spaces = [], tailSpaces = [], reach = [], leadAbove = [], tailBelow = [];
    const space = r23(spaceIn(of) * scale);
    let top = null, left = Infinity;
    for (const line of lines) {
      const from = line.findIndex(isLetter), to = line.findLastIndex(isLetter);
      if (from < 0) {
        first.push(null);
        lead.push(0);
        tail.push(0);
        spaces.push(space);
        tailSpaces.push(space);
        last.push(null);
        lastWidth.push(null);
        reach.push(null);
        continue;
      }
      for (const [list, c] of [[spaces, line[from]], [tailSpaces, line[to]]]) list.push(c && c.by !== of ? r23(spaceIn(c.by) * scale) : space);
      const width = (list) => boxes(list.filter((c) => c.ch !== OBJECT)).reduce((w, r) => w + r.width, 0);
      lead.push(r23(width(line.slice(0, from))));
      tail.push(r23(width(line.slice(to + 1))));
      const rows = [];
      let after = null, more = 0;
      let words = 0, over = Infinity;
      for (let i = from; i <= to; ) {
        if (!isLetter(line[i])) {
          i++;
          continue;
        }
        let j = i + 1;
        while (j <= to && isLetter(line[j])) j++;
        for (const b of boxes(line.slice(i, j))) {
          const row = rows[rows.length - 1], mid = (b.top + b.bottom) / 2, rowMid = row ? (row.top + row.bottom) / 2 : 0;
          const next = !row || mid > row.bottom && rowMid < b.top || mid > rowMid + (row.bottom - row.top) / 4 && (rtl ? b.right > row.l + 1 : b.left < row.r - 1);
          if (next && rows.length === 1) {
            after = widthIn(line[i].by, wordsOf(line.slice(line.slice(0, i).findLastIndex(isLetter) + 1, i)).replace(/\t/g, " ")) * scale + b.width;
            const run = glued(drawn.length, line.slice(0, j).filter((c) => isLetter(c) && !NO_WIDTH.test(c.ch)).length);
            more = run ? r23(widthIn(line[i].by, run.replace(/\t/g, " ")) * scale) : 0;
          }
          if (rows.length + (next ? 1 : 0) === 1) words++;
          if (top === null && (next ? !row : rows.length === 1)) {
            const high2 = Math.max(...[line[i].by, of].map((e) => parseFloat(css(e, "line-height")) * scale).filter(Number.isFinite), 0);
            over = Math.min(over, b.top - (high2 ? (high2 - (b.bottom - b.top)) / 2 : 0));
          }
          const high = b.bottom - b.top, own = line.slice(i, j), by = line[i].by;
          if (next) rows.push({ l: b.left, r: b.right, top: b.top, bottom: b.bottom, high, mid, by, words: own });
          else {
            if (high > row.high + 0.5) {
              row.high = high;
              row.mid = mid;
              row.by = by;
            }
            if (row.words[row.words.length - 1] !== own[own.length - 1]) row.words = [...row.words, ...own];
            row.l = Math.min(row.l, b.left);
            row.r = Math.max(row.r, b.right);
            row.top = Math.min(row.top, b.top);
            row.bottom = Math.max(row.bottom, b.bottom);
          }
        }
        i = j;
      }
      const [a, ...rest] = rows;
      if (a) {
        if (cut2.has(line)) between2.push(drawn.length);
        drawn.push(rows);
        nths.push(first.length);
      }
      const span = after === null ? null : r23(a ? a.r - a.l + after : 0);
      reach.push(!a ? null : more ? [r23(a.r - a.l), span, words, more] : [r23(a.r - a.l), span, words]);
      const ahead = boxes(line.slice(0, from).filter((c) => c.ch !== OBJECT)).at(-1);
      if (a && ahead && ahead.bottom <= (a.top + a.bottom) / 2 && ahead.top < a.top) leadAbove.push(first.length);
      const behind = boxes(line.slice(to + 1).filter((c) => c.ch !== OBJECT)).at(-1), lowest = rows.at(-1);
      if (lowest && behind && behind.top >= (lowest.top + lowest.bottom) / 2 && behind.bottom > lowest.bottom) tailBelow.push(first.length);
      const end = rest.pop();
      last.push(end ? place2(end) : null);
      lastWidth.push(end ? r23(end.r - end.l) : null);
      if (!a) {
        first.push(null);
        continue;
      }
      top ??= over + scrollY - input.frame.y;
      for (const w of rows) left = Math.min(left, w.l);
      first.push(place2(a));
      others.push(...rest.map(placeIn));
    }
    let block = of;
    while (block && /^(inline|contents)$/.test(css(block, "display"))) block = dt.parent(block);
    const s = block && last.some((x) => x !== null) ? getComputedStyle(block) : null, wrapIn = block && s ? r23((block.clientWidth - (parseFloat(s.getPropertyValue("padding-left")) || 0) - (parseFloat(s.getPropertyValue("padding-right")) || 0)) * scale) : null;
    const read3 = item.align !== void 0 ? rowEndsOf(item, drawn, scale) : null, rowEnds = read3?.rows ?? null, soft = softOf(drawn, rowEnds, nths, placeIn, scale), level = others.filter((x) => !soft.some((s2) => s2.at === x));
    const steps = stepsOf(drawn, item, of, scale), apart = { ...blocks ? { blocks: between2 } : {}, ...steps.length ? { steps } : {} };
    if (item.align === void 0) return blocks || steps.length ? { shown, ...apart } : null;
    const at = first.filter((x) => x !== null), ends = last.filter((x) => x !== null), least = Math.min(...at, ...others, ...ends);
    const hyphens = item.align !== "left" && ends.length > 0 && (css(of, "hyphens") === "auto" || shown.includes("\xAD")), cutLines = item.align !== "left" && drawn.some((rows) => rows.some((w) => cutOff(w.by) !== null));
    const several2 = at.length + ends.length > 1 && !hyphens && !cutLines;
    if (!several2 && !steps.length && !/^\s|\s$|\t/.test(shown) && item.words === item.words.trim()) return null;
    const indent = r23((parseFloat(css(of, "text-indent")) || 0) * scale);
    let held = null;
    if (/^\s|\s$|\n[^\S\n]|[^\S\n]\n/.test(item.words)) {
      range.selectNodeContents(of);
      const all2 = Array.from(range.getClientRects()).filter((r) => r.width > 0), l = Math.min(...all2.map((r) => r.left));
      if (all2.length) held = [r23(l + scrollX - input.frame.x), r23(Math.max(...all2.map((r) => r.right)) - l)];
    }
    const open = /^\s*\n|\n\s*$/.test(shown) || /^\s*[\n\u2028]|[\n\u2028]\s*$/.test(item.words), box = el.getBoundingClientRect(), margin = (k) => r23((parseFloat(css(el, k)) || 0) * scale);
    return {
      shown,
      space,
      ...apart,
      ...designEnds(item, drawn, rowEnds, rtl, scale, of),
      ...read3?.full ? { full: true } : {},
      ...[...spaces, ...tailSpaces].some((w) => w !== space) ? { spaces, tailSpaces } : {},
      ...new Set([...new Set(chars.map((c) => c.by))].map((e) => css(e, "font-size"))).size > 1 ? { mixed: true } : {},
      ...chars.some((c) => c.ch === OBJECT) ? { inline: true } : {},
      ...open && top !== null ? { above: { inner: r23(top + input.frame.y - scrollY - box.top), margin: margin("margin-top"), gap: gapTo(el, true) }, below: { margin: margin("margin-bottom"), gap: gapTo(el, false) } } : {},
      ...several2 ? { at: first.map((x) => x === null ? null : r23(x - least)), lead, tail, ...leadAbove.length ? { leadAbove } : {}, ...item.align !== (rtl ? "right" : "left") ? { reach } : {}, ...ends.length ? { ...wrapIn !== null ? { wrapIn } : {}, last: last.map((x) => x === null ? null : r23(x - least)), ...item.align !== (rtl ? "right" : "left") ? { lastWidth } : {}, ...indent ? { indent } : {} } : {}, ...level.length ? { wraps: r23(Math.max(...level) - least) } : {}, ...soft.length ? { soft: soft.map((s2) => s2.at === void 0 ? s2 : { ...s2, at: r23(s2.at - least) }) } : {} } : {},
      ...rtl ? { rtl: true } : {},
      ...tailBelow.length ? { tailBelow } : {},
      ...held ? { held } : {},
      ...top !== null ? { top: r23(top), x: r23(left + scrollX - input.frame.x) } : {}
    };
  };
  const unseenOf = (el, item) => {
    const bare = (t) => t.replace(/[\s\u200b-\u200f\u2060\ufeff\u00ad]+/g, "").toLowerCase(), want = bare(item.words);
    if (!want || item.hint || dt.controlText(el) !== null) return void 0;
    const clear2 = (c) => c === "transparent" || /^rgba\([^)]*,\s*0\)$|\/\s*0%?\)$/.test(c), up = (e) => e === el ? null : dt.parent(e);
    const looks = /* @__PURE__ */ new Map();
    const roomOf = (by) => {
      let l = -Infinity, t = -Infinity, r = Infinity, b = Infinity, flow = "";
      const cut2 = (x, y, x1, y1) => {
        l = Math.max(l, x);
        t = Math.max(t, y);
        r = Math.min(r, x1);
        b = Math.min(b, y1);
      };
      for (let e = by; e; e = up(e)) {
        const s = getComputedStyle(e), get = (k) => s.getPropertyValue(k).trim(), show = get("display"), pos = get("position"), q = e.getBoundingClientRect();
        if (show === "contents") continue;
        const holds = pos !== "static" || ["transform", "translate", "rotate", "scale", "perspective", "filter"].some((k) => !/^(none)?$/.test(get(k)));
        if (e === by || flow === "" || holds && (flow === "absolute" || pos === "static")) {
          const [ox, oy] = [get("overflow-x"), get("overflow-y")], past = ox === "clip" && oy === "clip" && (parseFloat(get("overflow-clip-margin").replace(/^[a-z-]+\s+/, "")) || 0) > 0;
          const cuts = (v, size) => !past && (/^(hidden|clip)$/.test(v) || v !== "visible" && size === 0);
          if (!/^inline$|^table-(row|column)/.test(show)) cut2(cuts(ox, e.clientWidth) ? q.left : -Infinity, cuts(oy, e.clientHeight) ? q.top : -Infinity, cuts(ox, e.clientWidth) ? q.right : Infinity, cuts(oy, e.clientHeight) ? q.bottom : Infinity);
          flow = /^(absolute|fixed)$/.test(pos) ? pos : "";
        }
        const px = (v, size) => v?.endsWith("%") ? parseFloat(v) / 100 * size : parseFloat(v ?? "") || 0;
        const [, shape = "", args = ""] = /^([a-z]+)\((.*)\)$/.exec(get("clip-path")) ?? [], old = /^(absolute|fixed)$/.test(pos) ? /^rect\((.*)\)$/.exec(get("clip"))?.[1]?.split(/[\s,]+/) : void 0;
        if (shape === "inset") {
          const [a = "0", c = a, d = a, f = c] = (args.split(/\s*round\s/)[0] ?? "").trim().split(/\s+/);
          cut2(q.left + px(f, q.width), q.top + px(a, q.height), q.right - px(c, q.width), q.bottom - px(d, q.height));
        } else if (/^(circle|ellipse)$/.test(shape) && /^0(px|%)?(\s|$)/.test(args)) cut2(q.left, q.top, q.left, q.top);
        else if (shape === "polygon") {
          const at = args.replace(/^(nonzero|evenodd)\s*,/, "").split(",").map((p) => p.trim().split(/\s+/)), xs = at.map((p) => q.left + px(p[0], q.width)), ys = at.map((p) => q.top + px(p[1], q.height));
          cut2(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
        }
        if (old?.length === 4) {
          const [a, c, d, f] = old;
          cut2(q.left + px(f, 0), q.top + px(a, 0), c === "auto" ? q.right : q.left + px(c, 0), d === "auto" ? q.bottom : q.top + px(d, 0));
        }
      }
      return [l, t, r, b].some(Number.isFinite) ? { l, t, r, b } : null;
    };
    const lookOf = (by) => {
      const known = looks.get(by);
      if (known) return known;
      const s = getComputedStyle(by), get = (k2) => s.getPropertyValue(k2).trim();
      let fade = 1, filled = false;
      for (let e = by; e && e !== el; e = up(e)) if (css(e, "display") !== "contents") fade *= Number(css(e, "opacity") || 1);
      if (clear2(get("-webkit-text-fill-color")) && !clear2(css(el, "color")) && /^(none)?$/.test(get("text-shadow")) && !parseFloat(get("-webkit-text-stroke-width"))) for (let e = by; e; e = dt.parent(e)) filled ||= /text/.test(css(e, "-webkit-background-clip") + css(e, "background-clip"));
      else filled = true;
      const k = /^(horizontal-tb)?$/.test(get("writing-mode")) ? scaleOf(by) : null, look = { drawn: filled && /^(visible)?$/.test(get("visibility")) && dt.visible(css(by, "display") === "contents" ? el : by) && !by.matches("details:not([open])"), fade: Math.round(fade * 1e3) / 1e3, room: item.cut ? null : roomOf(by), half: k === null ? Infinity : 0.35 * (parseFloat(get("font-size")) || 0) * k, block: inlineOf(by, el).at(-1) };
      looks.set(by, look);
      return look;
    };
    const inside = (at, half, room) => {
      let whole = 0, left = 0;
      for (const r of at) {
        const mid = (r.top + r.bottom) / 2, t = Math.max(r.top, mid - half), b = Math.min(r.bottom, mid + half);
        whole += (r.right - r.left) * (b - t);
        left += Math.max(0, Math.min(r.right, room.r) - Math.max(r.left, room.l)) * Math.max(0, Math.min(b, room.b) - Math.max(t, room.t));
      }
      return whole > 0 ? left / whole : 1;
    };
    const bitsOf = (e) => {
      const out = [];
      let k = 0;
      for (const n of Array.from(e.childNodes)) {
        const v = n.nodeType === 3 ? n.nodeValue || "" : "";
        if (n.nodeType === 1) {
          const c = e.children[k++];
          if (c && !/^(script|style|template|noscript|svg|select|textarea)$/i.test(c.tagName)) out.push(...bitsOf(c));
        }
        if (!bare(v)) continue;
        const look = lookOf(e), { room, half } = look, all2 = look.drawn && look.fade > 0;
        for (const w of all2 && room && v.length <= LONGEST ? v.matchAll(/\S+/g) : [{ 0: v, index: 0 }]) {
          if (!bare(w[0])) continue;
          range.setStart(n, w.index);
          range.setEnd(n, w.index + w[0].length);
          const at = all2 ? Array.from(range.getClientRects()).filter((r) => r.width > 0) : [];
          out.push({ text: w[0], n, by: e, at, half, why: !at.length ? "hidden" : room && inside(at, half, room) < 0.6 ? "cut" : look.fade < 1 ? "faded" : null });
        }
      }
      return out;
    };
    const seen = (b) => b.why === null || b.why === "faded", said = (list) => bare(list.map((b) => b.text).join(""));
    let bits = [];
    for (let e = el; e; e = Array.from(e.children).find((c) => bare(c.textContent || "").includes(want))) {
      bits = bitsOf(e);
      const shown = bits.filter(seen);
      if (said(shown) === want) bits = shown;
      if (said(bits) === want) break;
    }
    const shows2 = bits.filter(seen);
    const all = bits.flatMap((b) => b.at), [top] = all.toSorted((a, b) => a.top - b.top), first = bits.find((b) => top && b.at.includes(top));
    if (item.clipped && top && first) {
      const { x, y } = item.clipped, k = scaleOf(first.by) ?? 1, l = Math.min(...all.map((r3) => r3.left)), r = Math.max(...all.map((q) => q.right)), high = parseFloat(css(first.by, "line-height")) * k || top.bottom - top.top;
      const x0 = item.align === "center" ? (l + r) / 2 : item.align === "right" ? r : l, y0 = (top.top + top.bottom - high) / 2, to = (o, v, none) => v === null || v === void 0 ? none : o + v * k;
      const design = { l: to(x0, x?.[0], -Infinity), r: to(x0, x?.[1], Infinity), t: to(y0, y?.[0], -Infinity), b: to(y0, y?.[1], Infinity) };
      for (const b of bits) if (b.why === "cut") {
        const room = looks.get(b.by)?.room, want2 = inside(b.at, b.half, design);
        if (want2 < 0.6 || !room || want2 - inside(b.at, b.half, room) < 0.25) b.why = null;
      }
    }
    const alone = new Set(bits.map((b) => b.by)).size === 1;
    if (said(bits) !== want || !bits.some((b) => b.why && !(alone && looks.get(b.by)?.fade !== 1))) return void 0;
    const join = (list) => list.map((b, i) => {
      const a = list[i - 1];
      return (a && (a.n === b.n || looks.get(a.by)?.block !== looks.get(b.by)?.block) ? " " : "") + b.text;
    }).join("").replace(/\s+/g, " ").trim(), parts = [];
    for (let i = 0; i < bits.length; ) {
      const b = bits[i], fade = looks.get(b.by)?.fade;
      let j = i + 1;
      while (j < bits.length && bits[j]?.why === b.why && (b.why !== "faded" || looks.get(bits[j].by)?.fade === fade)) j++;
      if (b.why) parts.push({ text: join(bits.slice(i, j)), why: b.why, ...b.why === "faded" && fade !== void 0 ? { opacity: fade } : {} });
      i = j;
    }
    return { shows: join(shows2), parts };
  };
  let pen = null;
  const rgba = (c) => {
    if (/^rgba?\(/.test(c) || c === "transparent") return c;
    if (!pen) {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      pen = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!pen) return null;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = c;
    pen.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 255] = Array.from(pen.getImageData(0, 0, 1, 1).data);
    return `rgba(${r}, ${g}, ${b}, ${Math.round(a / 255 * 1e3) / 1e3})`;
  };
  const inkOf = (by) => {
    const get = (k) => css(by, k), set = get("-webkit-text-fill-color"), fill2 = rgba(set === "" || set === "currentcolor" ? get("color") : set);
    const alpha = fill2 === null || fill2 === "transparent" ? 0 : Number(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(fill2)?.[1] ?? 1);
    if (alpha === 1) return fill2;
    for (let e = by; e; e = dt.parent(e)) if (/text/.test(css(e, "-webkit-background-clip") + css(e, "background-clip")))
      return alpha === 0 && /^(none)?$/.test(css(e, "background-image")) ? rgba(css(e, "background-color")) : null;
    return fill2;
  };
  const styledOf = (el, chars, always) => {
    const looks = /* @__PURE__ */ new Map(), out = [], seen = /* @__PURE__ */ new Set(), style = dt.sizes().style;
    let filled = false, last;
    for (const c of chars) {
      if (!isLetter(c)) continue;
      let look = looks.get(c.by);
      if (!look) {
        const s = style(c.by), get = (k) => s.getPropertyValue(k).trim(), color = inkOf(c.by);
        filled ||= color !== rgba(get("color"));
        const lineAt = (e) => parseFloat(style(e).getPropertyValue("line-height")) || 0, own = lineAt(c.by), byFont = !Number.isFinite(parseFloat(get("line-height")));
        let fade = 1, high = own;
        for (let e = c.by; always && e && e !== el && /^(inline|contents)$/.test(css(e, "display")); ) {
          e = dt.parent(e);
          if (e) high = Math.max(high, lineAt(e));
        }
        for (let e = c.by; e && e !== el; e = dt.parent(e)) if (css(e, "display") !== "contents") fade *= Number(css(e, "opacity") || 1);
        look = {
          color,
          size: r23(parseFloat(get("font-size")) || 0),
          weight: parseFloat(get("font-weight")) || 400,
          ...fade < 1 ? { opacity: Math.round(fade * 1e3) / 1e3 } : {},
          ...always ? { family: get("font-family"), letterSpacing: r23(parseFloat(get("letter-spacing")) || 0), lineHeight: r23(high), ...!byFont && high > own ? { lineOwn: r23(own) } : {} } : {}
        };
        if (always && byFont && high < 1.6 * look.size) look.lineHeight = null;
        looks.set(c.by, look);
      }
      const part = out[out.length - 1];
      if (part && last && JSON.stringify(last) === JSON.stringify(look)) part.text += c.ch;
      else out.push({ text: c.ch, ...look });
      last = look;
      seen.add(JSON.stringify(look));
    }
    return seen.size > 1 || always || filled || out.some((p) => p.opacity !== void 0) ? out : void 0;
  };
  let ruler = null;
  const lettersOf = (e) => {
    ruler ??= document.createElement("canvas").getContext("2d");
    if (!ruler) return { middle: 0, x: 0 };
    ruler.font = css(e, "font") || ["font-style", "font-weight", "font-size", "font-family"].map((k2) => css(e, k2)).join(" ");
    const m = ruler.measureText("x"), k = dt.sizes().of(e);
    return { middle: ((m.fontBoundingBoxAscent ?? 0) - (m.fontBoundingBoxDescent ?? 0)) / 2 * k, x: (m.actualBoundingBoxAscent ?? 0) * k };
  };
  const liftsOf = (by) => {
    const { style } = dt.sizes(), out = [];
    for (let e = by; e; e = dt.parent(e)) {
      const s = style(e), get = (k) => s.getPropertyValue(k).trim(), show = get("display");
      if (show === "contents") continue;
      if (!/^(inline|ruby)/.test(show)) break;
      const align = get("vertical-align"), around = dt.parent(e), size = parseFloat((around ? style(around) : s).getPropertyValue("font-size")) || 0, by100 = parseFloat(align) / 100 * parseFloat(get("line-height"));
      const line = /^(baseline)?$/.test(align) ? 0 : align === "super" ? size / 3 + 1 : align === "sub" ? -(size / 5 + 1) : /^-?[\d.]+px$/.test(align) ? parseFloat(align) : align.endsWith("%") && Number.isFinite(by100) ? by100 : align === "middle" && show === "inline" && around ? lettersOf(around).x / 2 - lettersOf(e).middle : null;
      const [, y = "0"] = get("translate").split(/\s+/), moved = show === "inline" ? 0 : (parseFloat(y) || 0) + (parseFloat(get("transform").split(",")[5] ?? "") || 0);
      out.push({ e, line, drawn: -((get("position") === "relative" ? parseFloat(get("top")) || 0 : 0) + moved) });
    }
    return out;
  };
  const rowsOf = (el, chars) => {
    if (scaleOf(el) === null || !/^(horizontal-tb)?$/.test(css(el, "writing-mode"))) return void 0;
    const sizes = dt.sizes();
    const known = /* @__PURE__ */ new Map();
    const reachOf2 = (by) => {
      const had = known.get(by);
      if (had) return had;
      const lifts = new Map(liftsOf(by).map((l) => [l.e, l])), sum = (list) => list.reduce((n, l) => n === null || l.line === null ? null : n + l.line, 0);
      const level = () => ({ top: Infinity, bottom: -Infinity, most: [0, 0], up: 0 }), all = [...lifts.values()], outer = all.filter((l) => l.e === el || !el.contains(l.e)), out = { own: lettersOf(by).middle, levels: [], block: false, line: sum(all), drawn: all.reduce((n, l) => n + l.drawn, 0), outer: null };
      const lineOut = sum(outer);
      out.outer = lineOut === null ? null : lineOut + outer.reduce((n, l) => n + l.drawn, 0);
      let now = level();
      out.levels.push(now);
      for (let e = by; e; e = dt.parent(e)) {
        const s = sizes.style(e), get = (k) => s.getPropertyValue(k).trim(), show = get("display"), line = get("line-height"), inline = /^(inline|ruby)/.test(show);
        if (show === "contents") continue;
        const at = -lettersOf(e).middle, half = parseFloat(line) / 2, most = Number.isFinite(half) ? 0 : 0.8 * (parseFloat(get("font-size")) || 0);
        if (most) now.most = now.most[0] === 0 && now.most[1] === 0 ? [at - most, at + most] : [Math.min(now.most[0], at - most), Math.max(now.most[1], at + most)];
        else {
          now.top = Math.min(now.top, at - half);
          now.bottom = Math.max(now.bottom, at + half);
        }
        if (!inline || e === el && show !== "inline") {
          out.block = true;
          break;
        }
        if (show !== "inline" && e.getBoundingClientRect().height > (parseFloat(line) || 0) + 2) now.most = [-Infinity, Infinity];
        const up = lifts.get(e)?.line ?? null;
        if (up !== 0) {
          now.up = up;
          now = level();
          out.levels.push(now);
        }
      }
      known.set(by, out);
      return out;
    };
    const lifted = chars.some((c) => {
      const r = isLetter(c) ? reachOf2(c.by) : null;
      return r !== null && (r.levels.length > 1 || r.drawn !== 0);
    }), rows = [], raised = [];
    for (const c of chars) {
      if (lifted && /^[\udc00-\udfff]$/.test(c.ch)) {
        const half = rows[rows.length - 1]?.on.at(-1);
        if (half) half.n++;
        continue;
      }
      if (!isLetter(c) || !c.n || /^[\u200b-\u200f\u2060\ufeff\u00ad\udc00-\udfff]$/.test(c.ch)) continue;
      const [q] = boxes([c]), last = rows[rows.length - 1];
      if (!q) {
        const run = last?.on[last.on.length - 1];
        if (!run) return void 0;
        run.n++;
        continue;
      }
      const r = reachOf2(c.by), lift = r.drawn + (r.line ?? 0), t = q.top + lift, b = q.bottom + lift, mid = (t + b) / 2, low = b - t < (last ? last.b - last.t : 0);
      const same = last !== void 0 && (r.line === null || last.on.at(-1)?.r.line === null ? /[\u0590-\u08ff\ufb1d-\ufefc]/.test(c.ch) ? q.right <= last.last.left + 2 : q.left >= last.last.right - 2 : low ? mid > last.t && mid < last.b : (last.t + last.b) / 2 > t && (last.t + last.b) / 2 < b);
      const row = same ? last : { on: [], t, b, last: q };
      if (!same) rows.push(row);
      row.on.push({ c, n: 1, mid: (q.top + q.bottom) / 2, r });
      row.last = q;
      if (!low && r.line !== null) {
        row.t = t;
        row.b = b;
      }
    }
    let from = 0;
    const read3 = rows.map(({ on }) => {
      const laid = ({ mid, r }) => mid + r.own + r.drawn;
      const plain2 = on.find(({ r }) => r.levels.length === 1), told = plain2 ?? on.find(({ r }) => r.line !== null), base = told ? laid(told) + (told.r.line ?? 0) : null;
      const at = [], first = on[0];
      let top = Infinity, bottom = -Infinity, most = [0, 0], block = false, zero = null, by;
      const unknown = () => {
        most = [-Infinity, Infinity];
      };
      for (const l of on) {
        const { r, mid } = l, lifted2 = r.levels.length > 1 || r.drawn !== 0, up = base === null ? null : base - mid - r.own, line = lifted2 && up !== null ? mid + up : mid;
        zero ??= line;
        const off = r23(line - zero), run = at[at.length - 1], [own] = r.levels;
        if (run && run[1] === off && by === l.c.by) run[0] += l.n;
        else at.push([l.n, off]);
        by = l.c.by;
        block ||= r.block;
        if (lifted2 && up !== null && r.outer !== null && Math.abs(up - r.outer) > 1) {
          const last = raised[raised.length - 1], px = r23(up - r.outer), moves = r.levels.length > 1;
          if (last && last.to === from && Math.abs(last.up - px) < 0.1) {
            last.text += l.c.ch;
            last.to += l.n;
          } else raised.push({ text: l.c.ch, from, to: from + l.n, up: px, ...moves ? { line: true } : {} });
        }
        from += l.n;
        if (!own || !first || base === null) {
          unknown();
          continue;
        }
        if (r.levels.length === 1 && Math.abs(laid(l) - base) > 2) unknown();
        let y = laid(l) - zero;
        for (const [i, v] of r.levels.entries()) {
          if (y === null) {
            unknown();
            break;
          }
          top = Math.min(top, y + v.top);
          bottom = Math.max(bottom, y + v.bottom);
          if (v.most[0] || v.most[1]) most = [Math.min(most[0], y + v.most[0]), Math.max(most[1], y + v.most[1])];
          y = i + 2 === r.levels.length ? base - zero : v.up === null ? null : y + v.up;
        }
      }
      return { at, high: block && top < bottom && most[0] >= top && most[1] <= bottom ? [r23(top), r23(bottom)] : null };
    });
    const whole = raised.reduce((n, p) => n + p.to - p.from, 0) === from && raised.every((p) => Math.abs(p.up - (raised[0]?.up ?? 0)) < 0.5);
    return { rows: read3, raised: whole ? [] : raised.map(({ to: _to, ...p }) => p) };
  };
  return input.items.map((item) => {
    const el = dt.find(item.path);
    if (!el) return { lines: null };
    const inBlocks = blockLines(el, item.words), lines = linesOf(item, el, inBlocks), wordSpacing = wordSpacingOf(el, item);
    const all = dt.controlText(el) !== null || lines?.unread || inBlocks === "turned" ? null : inBlocks ? inBlocks.chars : wordsFrom(el, flat(item.words))?.all, chars = !all || all.length > LONGEST ? null : inBlocks ? all : collapsed(all);
    const gaps = !chars || !/^(horizontal-tb)?$/.test(css(el, "writing-mode")) ? [] : apartOf(chars, item.words).filter((g) => g.want.length === g.have.length && !near(g)).toSorted((a, b) => Math.abs(b.off) - Math.abs(a.off)).slice(0, 5).map((g) => ({ words: g.text, off: r23(g.off) }));
    const inAny = chars || dt.controlText(el) !== null ? null : (read2(el, false, true) ?? []).filter(isLetter).filter((c) => c.ch !== EDGE), bare = (t) => flat(t).replace(/ /g, "");
    const letters = chars ?? (inAny && inAny.length <= LONGEST && bare(wordsOf(inAny)) === bare(item.words) ? inAny : null);
    const styled = letters ? styledOf(el, letters, item.runs === true) : void 0, lifted = letters && [...new Set(letters.map((c) => c.by))].some((e) => liftsOf(e).some((l) => l.line !== 0 || l.drawn !== 0)), laid = letters && (item.heights || lifted) ? rowsOf(el, letters) : void 0, rows = item.heights ? laid?.rows : void 0, raised = laid?.raised, unseen = unseenOf(el, item);
    const text = inBlocks === null || inBlocks === "turned" || lines?.unread ? void 0 : dt.showSpaces(inBlocks.chars.map((c) => c.ch === OBJECT ? "" : c.ch === "\n" ? "\uFDD0" : c.ch === "	" ? "\uFDD2" : c.ch === " " ? "\uFDD1" : c.ch).join(""), getComputedStyle(el));
    return { lines, ...text !== void 0 ? { text } : {}, ...gaps.length ? { gaps } : {}, ...styled ? { styled } : {}, ...rows?.length ? { rows } : {}, ...raised?.length ? { raised } : {}, ...unseen ? { unseen } : {}, ...wordSpacing ? { wordSpacing } : {} };
  });
}

// design-to-code/page-runtime.ts
function installPageRuntime() {
  const parent = (n) => n.assignedSlot ?? n.parentElement ?? (n.getRootNode ? n.getRootNode()?.host ?? null : null);
  const paths = () => {
    const memo = /* @__PURE__ */ new Map();
    const childIndex = /* @__PURE__ */ new Map();
    const indexIn = (owner, list, el) => {
      let idx = childIndex.get(owner);
      if (!idx) {
        const m = /* @__PURE__ */ new Map();
        Array.from(list).forEach((c, i) => m.set(c, i + 1));
        childIndex.set(owner, m);
        idx = m;
      }
      return idx.get(el) ?? 0;
    };
    return (el) => {
      const up = [];
      let cur = el;
      let base = memo.get(cur);
      while (base === void 0) {
        const host = cur.parentElement ? null : cur.getRootNode?.()?.host ?? null;
        if (cur === document.documentElement || !cur.parentElement && !host) {
          base = "html";
          memo.set(cur, base);
          break;
        }
        up.push(cur);
        cur = cur.parentElement ?? host ?? cur;
        base = memo.get(cur);
      }
      for (let i = up.length - 1; i >= 0; i--) {
        const e = up[i];
        if (!e) break;
        const p = e.parentElement;
        const root = p ? null : e.getRootNode?.() ?? null;
        if (p) base = `${base} > ${e.tagName.toLowerCase()}:nth-child(${indexIn(p, p.children, e)})`;
        else if (root && root.children) base = `${base} ${e.tagName.toLowerCase()}:nth-child(${indexIn(root, root.children, e)})`;
        else break;
        memo.set(e, base);
      }
      return base;
    };
  };
  const find = (path18) => {
    const steps = /^html((?: > | )[^\s>]+:nth-child\(\d+\))*$/.test(path18) ? Array.from(path18.slice(4).matchAll(/( > | )([^\s>]+):nth-child\((\d+)\)/g)) : null;
    if (steps === null) {
      try {
        return document.querySelector(path18);
      } catch {
        return null;
      }
    }
    let cur = document.documentElement;
    for (const [, sep, tag, n] of steps) {
      if (!cur) return null;
      const list = sep === " > " ? cur.children : cur.shadowRoot?.children;
      const next = list ? list[Number(n) - 1] : void 0;
      cur = next && next.tagName.toLowerCase() === tag ? next : null;
    }
    return cur;
  };
  const controlText = (e) => {
    const tag = e.tagName.toLowerCase();
    if (tag === "textarea") return { text: e.value ?? "" };
    if (tag === "select") {
      if (e.multiple || (e.size ?? 0) > 1) return { why: "a list-box <select> (multiple, or size > 1) shows every option, not one string" };
      const o = e.selectedOptions?.[0];
      return { text: o ? o.label ?? o.text ?? o.textContent ?? "" : "" };
    }
    if (tag !== "input") return null;
    const type = (e.type || "text").toLowerCase();
    if (/^(text|search|email|url|tel|number)$/.test(type)) return { text: e.value ?? "" };
    if (/^(button|submit|reset)$/.test(type) && e.value) return { text: e.value };
    return { why: `an <input type="${type}"> draws its own text \u2014 its value is not the string shown` };
  };
  const DOTS = { disc: "\u2022", circle: "\u25E6", square: "\u25A0" };
  const asDrawn = (e, text, s) => {
    const how = s.getPropertyValue("-webkit-text-security").trim(), hides = how !== "" && how !== "none";
    if (!hides && !(e.tagName.toLowerCase() === "input" && (e.type || "").toLowerCase() === "password" && text === e.value)) return text;
    return Array.from(new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(text), ({ segment }) => /[\r\n]/.test(segment) ? "\n" : DOTS[how] || "\u2022").join("");
  };
  let masked = null, maskedAll = false;
  const put = (n, v) => {
    n.nodeValue = "";
    n.nodeValue = v;
  };
  const maskedText = (root = null, own = false) => {
    const top = root ?? document.documentElement, found = masked ?? [], had = new Set(found.map((m) => m.node));
    if (maskedAll || !top) return found;
    const fresh = [];
    const left = [], looks = /* @__PURE__ */ new Map();
    const open = (e) => {
      if (/^(script|style|template|noscript|input|textarea|select|option|optgroup)$/i.test(e.tagName)) return;
      const inside = [...Array.from(e.childNodes ?? []), ...e.shadowRoot ? Array.from(e.shadowRoot.childNodes) : []];
      for (let k = inside.length - 1; k >= 0; k--) {
        const n = inside[k];
        if (n && (n.nodeType === 3 || n.nodeType === 1 && !own)) left.push({ n, of: e });
      }
    };
    open(top);
    for (let at = left.pop(); at; at = left.pop()) {
      const { n, of } = at;
      if (n.nodeType === 1) {
        open(n);
        continue;
      }
      if (!n.nodeValue || had.has(n)) continue;
      let l = looks.get(of);
      if (!l) {
        const s = getComputedStyle(of);
        l = { how: s.getPropertyValue("-webkit-text-security").trim(), upper: s.getPropertyValue("text-transform").trim() === "uppercase" };
        looks.set(of, l);
      }
      if (l.how === "" || l.how === "none") continue;
      if (!n.nodeValue.trim()) {
        const r = document.createRange();
        r.selectNodeContents(n);
        if (!r.getClientRects().length) continue;
      }
      const sign = DOTS[l.how] || "\u2022", letters = l.upper ? n.nodeValue.toUpperCase() : n.nodeValue;
      const drawn = Array.from(new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(letters), () => sign).join("");
      if (drawn !== n.nodeValue) fresh.push({ node: n, of, secret: n.nodeValue, drawn });
    }
    if (!masked) {
      masked = found;
      queueMicrotask(() => {
        for (const m of found) put(m.node, m.secret);
        masked = null;
        maskedAll = false;
      });
    }
    for (const m of fresh) {
      found.push(m);
      put(m.node, m.drawn);
    }
    if (!root) maskedAll = true;
    return found;
  };
  const ownText = (el) => (maskedText(el, true), Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue || "").join(""));
  const whiteSpace = (s) => {
    const v = (s.getPropertyValue("white-space-collapse").trim() || s.getPropertyValue("white-space").trim()).split(" ")[0] || "";
    const spaces = /^(preserve|break-spaces|pre|pre-wrap)$/.test(v);
    return { breaks: spaces || /^(preserve-breaks|pre-line)$/.test(v), spaces };
  };
  const markSpaces = (v, s) => {
    if (!/\s/.test(v)) return v;
    const { breaks, spaces } = whiteSpace(s);
    const t = breaks ? v.replace(/\r\n?|\n/g, "\uFDD0") : v;
    return spaces ? t.replace(/ /g, "\uFDD1").replace(/\t/g, "\uFDD2").replace(/\u00a0/g, "\uFDD3") : t;
  };
  const showSpaces = (marked, s) => {
    let end = marked.length;
    while (end > 0 && /[\s\uFDD0-\uFDD3]/.test(marked[end - 1] || "")) end--;
    const t = marked.slice(0, end).replace(/[ \t\n\r\f]+/g, " ").replace(/ ?\uFDD0 ?/g, "\uFDD0").replace(/^[\s\uFDD0-\uFDD3]*\uFDD0/, "").trimStart();
    if (!/[\uFDD0-\uFDD3]/.test(t)) return t;
    let stop = 8;
    if (t.includes("\uFDD2")) {
      const size = s.getPropertyValue("tab-size").trim(), n = parseFloat(size);
      if (n >= 0) stop = Math.round(/[a-z]$/.test(size) ? n / (0.6 * (parseFloat(s.getPropertyValue("font-size")) || 16)) : n);
    }
    return t.split("\uFDD0").map((line) => {
      if (!line.includes("\uFDD2")) return line;
      let out = "", column = 0;
      for (const ch of line) {
        const c = ch !== "\uFDD2" ? ch : stop > 0 ? " ".repeat(stop - column % stop) : "";
        out += c;
        column += ch === "\uFDD2" ? c.length : 1;
      }
      return out;
    }).join("\n").replace(/\uFDD1/g, " ").replace(/\uFDD3/g, "\xA0");
  };
  const shownText = (root, lines = true) => {
    maskedText(root);
    let out = "";
    const walk = (e) => {
      let style = null;
      let k = 0;
      for (const n of Array.from(e.childNodes)) {
        if (n.nodeType === 3) {
          const v = n.nodeValue || "";
          out += lines && /\s/.test(v) ? markSpaces(v, style ??= getComputedStyle(e)) : v;
        } else if (n.nodeType === 1) {
          const c = e.children[k++];
          if (!c) continue;
          if (c.tagName.toLowerCase() === "br") out += lines ? "\uFDD0" : " ";
          else if (c.tagName === "SELECT" || c.tagName === "TEXTAREA") {
            const t = controlText(c);
            if (t === null || !("text" in t)) walk(c);
            else {
              const shows2 = asDrawn(c, t.text, getComputedStyle(c));
              out += ` ${lines ? shows2.replace(/\n/g, "\uFDD0") : shows2} `;
            }
          } else if (!lines && c.querySelectorAll("br, select, textarea").length === 0) out += c.textContent || "";
          else walk(c);
        }
      }
    };
    walk(root);
    return lines ? showSpaces(out, getComputedStyle(root)) : out.replace(/\s+/g, " ").trim();
  };
  const evenScale = (s) => {
    const get = (p) => s.getPropertyValue(p).trim(), scale = get("scale"), t = get("transform");
    if (!/^(none|)$/.test(get("rotate"))) return null;
    let k = 1;
    if (!/^(none|)$/.test(scale)) {
      const [x = 1, y = x] = scale.split(/\s+/).map(parseFloat);
      if (x !== y || !(x > 0)) return null;
      k = x;
    }
    if (/^(none|)$/.test(t)) return k;
    const m = /^matrix\(([^)]*)\)$/.exec(t), [a = 0, b = 0, c = 0, d = 0] = (m?.[1] ?? "").split(",").map(parseFloat);
    return m && b === 0 && c === 0 && a === d && a > 0 ? k * a : null;
  };
  const sizes = () => {
    const scales = /* @__PURE__ */ new Map();
    const scaleOf = (el) => {
      const up = [];
      let at = el, k = 1;
      for (; at; at = parent(at)) {
        const had = scales.get(at);
        if (had !== void 0) {
          k = had;
          break;
        }
        up.push(at);
      }
      for (const e of up.reverse()) {
        const s = getComputedStyle(e);
        if (!/^(inline|contents)$/.test(s.getPropertyValue("display").trim())) k *= evenScale(s) ?? 1;
        scales.set(e, k);
      }
      return k;
    };
    const of = (el, laid = false) => {
      const up = laid ? parent(el) : el;
      return (el.currentCSSZoom || 1) * (up ? scaleOf(up) : 1);
    };
    const scaled = /* @__PURE__ */ new Map();
    return {
      of,
      style: (el, pseudo, laid) => {
        const s = getComputedStyle(el, pseudo), k = of(el, laid);
        const out = k === 1 ? s : { getPropertyValue: (p) => {
          const v = s.getPropertyValue(p);
          return !v.includes("px") || /image|content|family|clip-path/.test(p) ? v : v.replace(/-?[\d.]+(?:e-?\d+)?(?=px)/g, (n) => String(Math.round(Number(n) * k * 1e3) / 1e3));
        } };
        scaled.set(out, el);
        return out;
      },
      owner: (s) => scaled.get(s) ?? null
    };
  };
  const inks = (el, s) => {
    const get = (p) => s.getPropertyValue(p).trim(), none = (c) => c === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$|\/\s*0(?:\.0+)?%?\s*\)$/.test(c);
    if (/^(hidden|collapse)$/.test(get("visibility"))) return false;
    if (!none(get("-webkit-text-fill-color") || get("color"))) return true;
    if (!/^(none|)$/.test(get("text-shadow")) || parseFloat(get("-webkit-text-stroke-width")) > 0) return true;
    for (let e = el; e; e = parent(e)) {
      const v = getComputedStyle(e);
      if (/text/.test(v.getPropertyValue("background-clip") + v.getPropertyValue("-webkit-background-clip"))) return true;
      if (!/^inline$/.test(v.getPropertyValue("display").trim())) break;
    }
    return false;
  };
  const visible = (el, o = {}) => {
    if (el.getClientRects().length === 0) return false;
    if (o.sized) {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return false;
    }
    const op = !!o.opacity;
    return el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true, opacityProperty: op, checkOpacity: op });
  };
  const viewport = () => {
    const de = document.documentElement;
    return { w: Math.min(de.clientWidth || innerWidth, innerWidth), h: Math.min(de.clientHeight || innerHeight, innerHeight) };
  };
  const clickPoint = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const { w: vw, h: vh } = viewport();
    for (const q of Array.from(el.getClientRects())) {
      const x0 = Math.min(Math.max(q.x, 0), vw), x1 = Math.min(Math.max(q.right, 0), vw);
      const y0 = Math.min(Math.max(q.y, 0), vh), y1 = Math.min(Math.max(q.bottom, 0), vh);
      if ((x1 - x0) * (y1 - y0) > 0.99) return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, onScreen: true };
    }
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, onScreen: false };
  };
  const hitAt = (x, y) => {
    let hit = document.elementFromPoint(x, y), from = hit;
    for (let i = 0; hit && hit.shadowRoot && i < 32; i++) {
      const host = hit, sr = hit.shadowRoot;
      const deeper = sr.elementFromPoint ? sr.elementFromPoint(x, y) : null;
      let under = false;
      for (let p = deeper; p; p = parent(p)) if (p === host) {
        under = true;
        break;
      }
      if (deeper && deeper !== host && under) {
        hit = deeper;
        from = deeper;
        continue;
      }
      const slotted = Array.from(host.childNodes).find((t) => {
        if (t.nodeType !== 3 || !t.assignedSlot) return false;
        const rg = document.createRange();
        rg.selectNodeContents(t);
        return Array.from(rg.getClientRects()).some((q) => x >= q.x && x <= q.right && y >= q.y && y <= q.bottom);
      });
      from = slotted && slotted.assignedSlot ? slotted.assignedSlot : host;
      break;
    }
    return from;
  };
  const within = (el, anc) => {
    for (let p = el; p; p = parent(p)) if (p === anc) return true;
    return false;
  };
  const samplePoints = (rect, o) => {
    const l = rect.x + o.inset, r = rect.x + rect.width - o.inset, t = rect.y + o.inset, b = rect.y + rect.height - o.inset;
    if (r < l || b < t) return [];
    const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
    const ring = [[l, t], [r, t], [l, b], [r, b], [cx, t], [r, cy], [cx, b], [l, cy]];
    const all = o.order === "centre" ? [[cx, cy], ...ring] : [...ring, [cx, cy]];
    const { w: vw, h: vh } = viewport();
    return all.filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh);
  };
  const active = () => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };
  const tagSel = (id) => `[data-dt-node="${id.replace(/["\\]/g, "\\$&")}"]`;
  const tagged = (id) => {
    const els = Array.from(document.querySelectorAll(tagSel(id))).filter((e) => e.closest("dialog:not([open])") === null);
    return els.length > 1 ? els.filter((e) => e.getClientRects().length > 0) : els;
  };
  const BARE = /* @__PURE__ */ new Set(["readonly", "disabled", "hidden", "open", "required"]);
  const describe = (el, keys = [], name = false) => {
    if (!el) return "nothing";
    let s = `<${el.tagName.toLowerCase()}`;
    for (const k of keys) {
      const v = el.getAttribute(k);
      if (v === null) continue;
      if (BARE.has(k)) s += ` ${k}`;
      else if (v !== "") s += ` ${k}="${v}"`;
    }
    s += ">";
    if (!name) return s;
    const label = el.getAttribute("aria-label");
    maskedText(el);
    const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30);
    return label ? `${s} "${label}"` : text ? `${s} "${text}"` : s;
  };
  const ownContent = (box, ctl) => {
    const up = parent;
    const css = (e, prop, pseudo = null) => getComputedStyle(e, pseudo).getPropertyValue(prop).trim();
    const set = (e, prop, pseudo = null) => {
      const v = css(e, prop, pseudo);
      return v !== "" && v !== "none";
    };
    const chain = (test) => {
      const memo = /* @__PURE__ */ new Map();
      return (e) => {
        const seen = [];
        let hit = false;
        for (let p = e; p && p !== box; p = up(p)) {
          const m = memo.get(p);
          if (m !== void 0) {
            hit = m;
            break;
          }
          seen.push(p);
          if (test(p)) {
            hit = true;
            break;
          }
        }
        for (const s of seen) memo.set(s, hit);
        return hit;
      };
    };
    let work = 0;
    const OWN_WORK_CAP = 2e4;
    const tick = () => ++work > OWN_WORK_CAP;
    const inCtl = chain((p) => p === ctl);
    const outOfFlow = (e, pseudo = null) => /^(absolute|fixed)$/.test(css(e, "position", pseudo));
    const faded = chain((p) => css(p, "opacity") === "0" && outOfFlow(p));
    const boxed = (e) => {
      let p = e;
      while (p && css(p, "display") === "contents") p = up(p);
      return p;
    };
    const shown = (e) => {
      const b = boxed(e);
      return !!b && b.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) && !/^(hidden|collapse)$/.test(css(e, "visibility")) && !faded(b);
    };
    const holdsFixed = (p) => ["transform", "translate", "rotate", "scale", "perspective", "filter", "backdrop-filter"].some((k) => set(p, k)) || css(p, "transform-style") === "preserve-3d" || /\b(transform|translate|rotate|scale|perspective|filter|backdrop-filter)\b/.test(css(p, "will-change")) || /\b(layout|paint|strict|content)\b/.test(css(p, "contain")) || /^(auto|hidden)$/.test(css(p, "content-visibility"));
    const de = document.documentElement;
    const horizontal = !/^(vertical|sideways)/.test(css(de, "writing-mode"));
    let sx = scrollX, sy = scrollY;
    for (let p = box; p && p !== de; p = up(p)) {
      sx += Math.abs(p.scrollLeft || 0);
      sy += Math.abs(p.scrollTop || 0);
    }
    const startX = horizontal && css(de, "direction") !== "rtl" ? -sx : -Infinity, startY = horizontal ? -sy : -Infinity;
    const clipped = (e, q) => {
      let x0 = Math.max(q.x, startX), y0 = Math.max(q.y, startY), x1 = q.right, y1 = q.bottom;
      let flow = "in";
      for (let p = e; p; p = p === box ? null : up(p)) {
        if (tick()) return null;
        if (css(p, "display") === "contents") continue;
        const pr = p.getBoundingClientRect();
        const pos = css(p, "position");
        const skip = p !== e && (flow === "fixed" ? !holdsFixed(p) : flow === "absolute" && !/^(relative|absolute|fixed|sticky)$/.test(pos) && !holdsFixed(p));
        if (!skip) {
          const ox = css(p, "overflow-x"), oy = css(p, "overflow-y");
          const cm = ox === "clip" && oy === "clip" ? parseFloat(/(-?[\d.]+)px/.exec(css(p, "overflow-clip-margin"))?.[1] ?? "0") || 0 : 0;
          if (ox !== "visible") {
            x0 = Math.max(x0, pr.x - cm);
            x1 = Math.min(x1, pr.right + cm);
          }
          if (oy !== "visible") {
            y0 = Math.max(y0, pr.y - cm);
            y1 = Math.min(y1, pr.bottom + cm);
          }
          flow = pos === "fixed" ? "fixed" : pos === "absolute" ? "absolute" : "in";
        }
        const ins = /^inset\((.*)\)$/.exec(css(p, "clip-path"));
        if (ins) {
          const [t = "0", r = t, b = t, l = r] = (ins[1] ?? "").split(/\s+round\s+/)[0]?.trim().split(/\s+/) ?? [];
          const len = (s, size) => s.endsWith("%") ? parseFloat(s) / 100 * size : parseFloat(s);
          const T = len(t, pr.height), R = len(r, pr.width), B = len(b, pr.height), L = len(l, pr.width);
          if (![T, R, B, L].some(Number.isNaN)) {
            x0 = Math.max(x0, pr.x + L);
            x1 = Math.min(x1, pr.right - R);
            y0 = Math.max(y0, pr.y + T);
            y1 = Math.min(y1, pr.bottom - B);
          }
        }
        const rc = /^rect\((.*)\)$/.exec(css(p, "clip"));
        if (rc && /^(absolute|fixed)$/.test(pos)) {
          const v = (rc[1] ?? "").split(/[\s,]+/).filter(Boolean);
          const at = (s, auto) => s === void 0 || s === "auto" ? auto : parseFloat(s);
          const T = at(v[0], 0), R = at(v[1], pr.width), B = at(v[2], pr.height), L = at(v[3], 0);
          if (v.length === 4 && ![T, R, B, L].some(Number.isNaN)) {
            x0 = Math.max(x0, pr.x + L);
            x1 = Math.min(x1, pr.x + R);
            y0 = Math.max(y0, pr.y + T);
            y1 = Math.min(y1, pr.y + B);
          }
        }
      }
      return { x0, y0, x1, y1 };
    };
    const area = (e, q) => {
      const c = clipped(e, q);
      return c ? Math.max(0, c.x1 - c.x0) * Math.max(0, c.y1 - c.y0) : Infinity;
    };
    const els = [];
    const texts = [];
    const todo = [box];
    for (let e = todo.pop(); e; e = todo.pop()) {
      if (tick()) return `more than ${OWN_WORK_CAP} boxes to check`;
      els.push(e);
      for (const t of Array.from(e.childNodes)) if (t.nodeType === 3) texts.push({ t, e });
      const sr = e.shadowRoot;
      let kids = Array.from(e.children);
      if (sr) {
        for (const t of Array.from(sr.childNodes)) if (t.nodeType === 3) texts.push({ t, e });
        kids = Array.from(sr.children).concat(kids);
      }
      for (let i = kids.length - 1; i >= 0; i--) {
        const k = kids[i];
        if (k) todo.push(k);
      }
    }
    const cr = ctl.getBoundingClientRect(), mx = cr.x + cr.width / 2, my = cr.y + cr.height / 2;
    const chrome = (e) => {
      if (e.contains(ctl)) return true;
      const r = e.getBoundingClientRect();
      return mx >= r.x && mx <= r.right && my >= r.y && my <= r.bottom;
    };
    const clear2 = (v) => v === "" || /^(transparent|rgba\(.*,\s*0\)|.*\/\s*0\))$/.test(v);
    for (const e of els) {
      if (inCtl(e) || !shown(e)) continue;
      if (/^(IMG|SVG|CANVAS|VIDEO|AUDIO|PICTURE|OBJECT|EMBED|IFRAME|INPUT|PROGRESS|METER)$/.test(e.tagName.toUpperCase()) && area(e, e.getBoundingClientRect()) > 1) return `<${e.tagName.toLowerCase()}>`;
      const host = boxed(e) ?? e;
      for (const ps of ["::before", "::after"]) {
        const c = css(e, "content", ps);
        if (!c || c === "none" || c === "normal" || css(e, "display", ps) === "none" || /^(hidden|collapse)$/.test(css(e, "visibility", ps)) || css(e, "opacity", ps) === "0" && outOfFlow(e, ps)) continue;
        const str = /^"([\s\S]*)"$/.exec(c) ?? /^'([\s\S]*)'$/.exec(c);
        const s = str ? str[1] ?? "" : null;
        const fill2 = !clear2(css(e, "background-color", ps));
        const paints2 = s === null || /\S/.test(s) || set(e, "background-image", ps) || set(e, "mask-image", ps) || fill2 && (s !== "" || !chrome(host));
        if (paints2 && area(host, host.getBoundingClientRect()) > 1) return `${ps} content`;
      }
      if (/list-item/.test(css(e, "display")) && (!/^(none)?$/.test(css(e, "list-style-type")) || set(e, "list-style-image") || !/^(normal|none)?$/.test(css(e, "content", "::marker"))) && area(e, e.getBoundingClientRect()) > 1) return "a list marker";
      if ((!/^(visible|clip)$/.test(css(e, "overflow-x")) || !/^(visible|clip)$/.test(css(e, "overflow-y"))) && !/^(none|normal)?$/.test(css(e, "content", "::scroll-button(*)")) && area(e, e.getBoundingClientRect()) > 1) return "a scroll button";
      if (!/^(none)?$/.test(css(e, "scroll-marker-group")) && area(e, e.getBoundingClientRect()) > 1) return "a scroll-marker group";
      if (e === box) {
        if (/\b(url|image|image-set|cross-fade|element|paint|[a-z-]*gradient)\(/i.test(css(e, "background-image"))) return "its own background image";
        if (set(e, "border-image-source")) return "its own border image";
        const sides = ["top", "right", "bottom", "left"].map((k) => ({ w: /^(none|hidden)$/.test(css(e, `border-${k}-style`)) ? 0 : parseFloat(css(e, `border-${k}-width`)) || 0, c: css(e, `border-${k}-color`) }));
        const painted = sides.filter((d) => d.w > 0 && !clear2(d.c));
        if (new Set(painted.map((d) => d.c)).size > 1) return "its own border in more than one colour";
        const ws = sides.map((d) => d.w > 0 && !clear2(d.c) ? d.w : 0);
        if (painted.length > 0 && Math.max(...ws) - Math.min(...ws) >= 2) return "its own border stripe";
        const layers = [];
        let depth = 0, cur = "";
        for (const ch of `${css(e, "box-shadow")},`) {
          if (ch === "(") depth++;
          else if (ch === ")") depth--;
          if (ch !== "," || depth > 0) {
            cur += ch;
            continue;
          }
          const n = Array.from(cur.matchAll(/(-?[\d.]+)px/g), (m) => parseFloat(m[1] ?? "0") || 0);
          const c = cur.replace(/-?[\d.]+px/g, "").replace(/\binset\b/, "").trim();
          if (n.length >= 2 && c !== "" && c !== "none" && !clear2(c)) layers.push({ c, n, inset: /\binset\b/.test(cur) });
          cur = "";
        }
        if (layers.some((l) => l.inset && (Math.max(Math.abs(l.n[0] ?? 0), Math.abs(l.n[1] ?? 0)) >= 2 || (l.n[2] ?? 0) > 0))) return "its own inset box-shadow (a stripe, a fill or a glow)";
        const ownBg = css(e, "background-color");
        const rings = layers.filter((l) => !((l.n[2] ?? 0) > 0) && (l.n[0] !== 0 || l.n[1] !== 0 || (l.n[3] ?? 0) !== 0) && !(l.c === ownBg && (!l.inset || /^rgb\(/.test(ownBg) && /^(border|padding)-box$/.test(css(e, "background-clip")))));
        if (new Set(rings.map((l) => l.c)).size > 1) return "its own box-shadow ring in more than one colour";
        const paints2 = !clear2(css(e, "background-color")) || painted.length > 0 || layers.length > 0;
        if (paints2 && set(e, "mask-image")) return "its own paint under a mask";
        const cp = css(e, "clip-path");
        if (paints2 && cp !== "" && cp !== "none" && !/^inset\(0(px)?( 0(px)?){0,3}( round .*)?\)$/.test(cp)) return "its own paint under a clip-path";
        continue;
      }
      if (css(e, "display") === "contents") continue;
      if (set(e, "background-image") && area(e, e.getBoundingClientRect()) > 1) return "a background image";
      if (set(e, "mask-image") && !e.contains(ctl) && area(e, e.getBoundingClientRect()) > 1) return "a mask image";
      if (!clear2(css(e, "background-color")) && !chrome(e) && area(e, e.getBoundingClientRect()) > 1) return "a filled box";
    }
    for (const { t, e } of texts) {
      const text = (t.nodeValue || "").trim();
      if (!text || inCtl(e) || !shown(e)) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      for (const q of Array.from(range.getClientRects())) if (area(e, q) > 1) return `text "${text.slice(0, 40)}"`;
    }
    const br = box.getBoundingClientRect();
    const anc = /* @__PURE__ */ new Set();
    for (let p = up(box); p; p = up(p)) anc.add(p);
    const bg = css(box, "background-color");
    let opaque = /^rgb\(/.test(bg) || /^rgba\(.*,\s*1\)$/.test(bg);
    for (let p = box; p && opaque; p = up(p)) {
      const op = css(p, "opacity"), bm = css(p, "mix-blend-mode");
      if (op !== "" && parseFloat(op) < 1 || bm !== "" && bm !== "normal") opaque = false;
    }
    const meets = (q) => q.right > br.x && q.x < br.right && q.bottom > br.y && q.y < br.bottom;
    const over = (f, c, events) => {
      if (!c) return true;
      const a = Math.max(0, c.x1 - c.x0) * Math.max(0, c.y1 - c.y0);
      const ix0 = Math.max(c.x0, br.x), iy0 = Math.max(c.y0, br.y), ix1 = Math.min(c.x1, br.right), iy1 = Math.min(c.y1, br.bottom);
      if (a <= 1 || ix1 <= ix0 || iy1 <= iy0 || (ix1 - ix0) * (iy1 - iy0) < a / 2) return false;
      if (events === "none" || !opaque) return true;
      const hits = Array.from(document.elementsFromPoint((ix0 + ix1) / 2, (iy0 + iy1) / 2));
      const iF = hits.indexOf(f), iB = hits.findIndex((h) => h === box || box.contains(h));
      return iF < 0 || iB < 0 || iF < iB;
    };
    const pinned = chain((p) => !anc.has(p) && /^(fixed|sticky)$/.test(css(p, "position")));
    const tipIds = new Set((ctl.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean));
    const tipPre = window.__dtTipPre;
    const tip = (f) => !!tipPre && !tipPre.has(f) && !anc.has(f) && ((f.getAttribute("role") ?? "").trim().split(/\s+/)[0]?.toLowerCase() === "tooltip" || tipIds.has(f.getAttribute("id") ?? ""));
    const gone2 = chain((p) => css(p, "opacity") === "0");
    const FOREIGN_CAP = 5e5;
    let walked = 0;
    const moved = (f) => {
      const s = getComputedStyle(f);
      return s.getPropertyValue("position") !== "static" || ["transform", "translate", "rotate", "scale"].some((k) => {
        const v = s.getPropertyValue(k);
        return v !== "" && v !== "none";
      });
    };
    const ftodo = [{ f: de, near: true }];
    for (let t = ftodo.pop(); t; t = ftodo.pop()) {
      if (++walked > FOREIGN_CAP) return `more than ${FOREIGN_CAP} boxes on the page to check for a label laid over it`;
      const f = t.f;
      if (f === box || tip(f)) continue;
      const isAnc = anc.has(f);
      const fr = t.near || isAnc || moved(f) ? f.getBoundingClientRect() : null;
      const near = isAnc || fr !== null && meets(fr);
      const sr = f.shadowRoot;
      for (const k of Array.from(f.children ?? [])) ftodo.push({ f: k, near });
      if (sr) for (const k of Array.from(sr.children)) ftodo.push({ f: k, near });
      if (!fr || !near || pinned(f) || !shown(f) || gone2(f)) continue;
      const events = css(f, "pointer-events");
      for (const t2 of [...Array.from(f.childNodes), ...sr ? Array.from(sr.childNodes) : []]) {
        const text = t2.nodeType === 3 ? (t2.nodeValue || "").trim() : "";
        if (!text) continue;
        const range = document.createRange();
        range.selectNodeContents(t2);
        for (const q of Array.from(range.getClientRects())) if (over(f, clipped(f, q), events)) return `text "${text.slice(0, 40)}" laid over it from outside it`;
      }
      if (!isAnc && /^(IMG|SVG|CANVAS|VIDEO|AUDIO|PICTURE|OBJECT|EMBED|IFRAME|INPUT|PROGRESS|METER)$/.test(f.tagName.toUpperCase()) && over(f, clipped(f, fr), events)) return `<${f.tagName.toLowerCase()}> laid over it from outside it`;
      if (!isAnc && set(f, "background-image") && over(f, clipped(f, fr), events)) return "a background image laid over it from outside it";
      for (const ps of ["::before", "::after"]) {
        const c = css(f, "content", ps);
        const pos = css(f, "position", ps);
        if (!c || c === "none" || c === "normal" || pos === "fixed" || css(f, "display", ps) === "none" || /^(hidden|collapse)$/.test(css(f, "visibility", ps)) || css(f, "opacity", ps) === "0") continue;
        const str = /^"([\s\S]*)"$/.exec(c) ?? /^'([\s\S]*)'$/.exec(c);
        if (!(str === null || /\S/.test(str[1] ?? "") || set(f, "background-image", ps) || set(f, "mask-image", ps))) continue;
        let q = fr;
        if (pos === "absolute") {
          let cb = f;
          while (cb && css(cb, "position") === "static" && !holdsFixed(cb)) cb = up(cb);
          const cr0 = cb ? cb.getBoundingClientRect() : null;
          const n = (k) => parseFloat(css(f, k, ps)) || 0;
          const x = (cr0 && cb ? cr0.x + (parseFloat(css(cb, "border-left-width")) || 0) : -scrollX) + n("left") + n("margin-left");
          const y = (cr0 && cb ? cr0.y + (parseFloat(css(cb, "border-top-width")) || 0) : -scrollY) + n("top") + n("margin-top");
          const extra = css(f, "box-sizing", ps) === "border-box" ? [0, 0] : [n("padding-left") + n("padding-right") + n("border-left-width") + n("border-right-width"), n("padding-top") + n("padding-bottom") + n("border-top-width") + n("border-bottom-width")];
          const w = n("width") + (extra[0] ?? 0), h = n("height") + (extra[1] ?? 0);
          q = { x, y, width: w, height: h, right: x + w, bottom: y + h };
        } else if (isAnc) continue;
        if (over(f, clipped(f, q), css(f, "pointer-events", ps))) return `a generated ${ps} label laid over it from outside it`;
      }
    }
    return null;
  };
  const LATE_MS = 2e3, SLIDE_MS = 4e3;
  const settled = /* @__PURE__ */ new WeakSet();
  const entering = /* @__PURE__ */ new WeakMap();
  let roots = [];
  const shadowRoots = (from) => Array.from(from.querySelectorAll("*")).flatMap((e) => e.shadowRoot ? [e.shadowRoot, ...shadowRoots(e.shadowRoot)] : []);
  const calm = (deep = false) => {
    if (deep && document.getAnimations) roots = shadowRoots(document);
    for (const a of [document, ...roots].flatMap((r) => r.getAnimations?.() ?? [])) {
      if (a.animationName === void 0 || settled.has(a)) continue;
      settled.add(a);
      try {
        const t = a.effect?.getComputedTiming(), target = a.effect?.target ?? null;
        if (a.timeline !== document.timeline || !t || !Number.isFinite(Number(t.endTime))) {
          a.cancel();
          continue;
        }
        if (a.playState === "paused" || Number(t.delay) > LATE_MS) {
          a.cancel();
          const s = target ? getComputedStyle(target, a.effect?.pseudoElement ?? null) : null;
          if (!s || Number(s.getPropertyValue("opacity")) !== 0 && s.getPropertyValue("visibility").trim() === "visible") continue;
        }
        const kf = [...a.effect?.getKeyframes() ?? []], op = (k) => Number(k?.opacity ?? 1);
        const way = t.direction ?? "normal", back = way.endsWith("reverse"), turns = way.startsWith("alternate") && Math.ceil(t.iterations ?? 1) % 2 === 0;
        const from = kf[back ? kf.length - 1 : 0], to = kf[back !== turns ? 0 : kf.length - 1];
        const far = (k) => Math.max(0, ...`${/translate\w*\([^)]*\)/.exec(k?.transform ?? "")?.[0].replace(/^\w+/, "") ?? ""} ${k?.translate ?? ""}`.match(/\d*\.?\d+/g)?.map(Number) ?? []);
        if (target && (op(from) < op(to) || op(from) === op(to) && far(from) > far(to) && Number(t.endTime) <= SLIDE_MS)) entering.set(target, (entering.get(target) ?? /* @__PURE__ */ new Set()).add(a.animationName));
        a.finish();
      } catch {
      }
    }
  };
  const dt = {
    calm,
    entrance: (el, name) => entering.get(el)?.has(name) === true,
    parent,
    paths,
    path: (el) => paths()(el),
    find,
    controlText,
    asDrawn,
    maskedText,
    ownText,
    whiteSpace,
    markSpaces,
    showSpaces,
    shownText,
    sizes,
    evenScale,
    inks,
    visible,
    viewport,
    clickPoint,
    hitAt,
    within,
    samplePoints,
    active,
    tagSel,
    tagged,
    describe,
    ownContent
  };
  Object.defineProperty(window, "__dt", { value: dt, configurable: true });
}
var PAGE_RUNTIME = `(${installPageRuntime.toString()})();`;
var PATH_ENGINE = "dtpath";
var PATH_ENGINE_SCRIPT = `(() => {
  const query = (root, path) => {
    const dt = window.__dt;
    let el = null;
    if (dt) el = dt.find(path);
    else { try { el = document.querySelector(path); } catch (e) { el = null; } }
    if (!el || root === document || root === document.documentElement) return el;
    for (let p = el; p; p = p.assignedSlot || p.parentElement || (p.getRootNode && p.getRootNode().host) || null) if (p === root) return el;
    return null;
  };
  return { query, queryAll: (root, path) => { const el = query(root, path); return el ? [el] : []; } };
})()`;
var pathEngine = false;
async function registerPathEngine(selectors) {
  try {
    await selectors.register(PATH_ENGINE, { content: PATH_ENGINE_SCRIPT });
    pathEngine = true;
  } catch (e) {
    if (e instanceof Error && /already registered/.test(e.message)) pathEngine = true;
  }
}
var byPath = (page, path18) => page.locator(pathEngine ? `${PATH_ENGINE}=${path18}` : path18);

// design-to-code/probe-capture.ts
function walkCapture(input) {
  const dt = window.__dt;
  const masks = dt.maskedText();
  const sizes = dt.sizes(), getComputedStyle2 = sizes.style;
  const pathOf = dt.paths();
  const r23 = (n) => Math.round(n * 100) / 100;
  const pageRect = (r) => ({ x: r23(r.x + scrollX), y: r23(r.y + scrollY), w: r23(r.width), h: r23(r.height) });
  const pxOrNull = (v) => {
    const t = v.trim();
    if (t === "normal" || t === "") return 0;
    if (!/^-?[\d.]+px$/.test(t)) return null;
    return r23(parseFloat(t));
  };
  const skipped = {};
  const skip = (why) => {
    skipped[why] = (skipped[why] || 0) + 1;
  };
  let count = 0;
  const NO_BOX = /^(script|style|template|head|meta|link|title|noscript|base)$/;
  const REPLACED = /^(img|svg|video|canvas|iframe|embed|object|input|select|textarea|button|picture|audio|math|meter|progress)$/;
  const TEXT_FIELD = /^(text|search|email|url|tel|number|password)$/;
  const assignedOf = (e) => e.tagName.toLowerCase() === "slot" && e.assignedNodes ? e.assignedNodes() : [];
  const flatElsewhere = (e) => !!e.shadowRoot || assignedOf(e).length > 0;
  const everything = (root2) => Array.from(root2.querySelectorAll("*")).flatMap((e) => e.shadowRoot ? [e, ...everything(e.shadowRoot)] : [e]);
  const boxAround = (e) => {
    let up = dt.parent(e);
    while (up && getComputedStyle2(up).getPropertyValue("display").trim() === "contents") up = dt.parent(up);
    return up;
  };
  const floats = new Set(everything(document).filter((f) => {
    const s = getComputedStyle2(f), v = s.getPropertyValue("float").trim();
    if (v === "" || v === "none" || s.getPropertyValue("display").trim() === "none") return false;
    const up = boxAround(f);
    return !up || !/(flex|grid)$/.test(getComputedStyle2(up).getPropertyValue("display").trim());
  }));
  const inner = (n) => {
    const all = Array.from(n.childNodes);
    return floats.size ? all.filter((c) => c.nodeType !== 1 || !floats.has(c)) : all;
  };
  const floatsIn = (e) => floats.size ? Array.from(e.children).flatMap((c) => floats.has(c) ? [c] : floatsIn(c)) : [];
  const inlineMemo = /* @__PURE__ */ new Map();
  const isInline = (e) => {
    const known2 = inlineMemo.get(e);
    if (known2 !== void 0) return known2;
    const tag = e.tagName.toLowerCase();
    let ok2 = tag === "br" || tag === "wbr";
    if (!ok2 && !REPLACED.test(tag) && !NO_BOX.test(tag) && !mapped(e) && !flatElsewhere(e)) {
      const d = getComputedStyle2(e).getPropertyValue("display").trim();
      ok2 = (d === "inline" || d === "contents") && Array.from(e.children).every((c) => isInline(c));
    }
    inlineMemo.set(e, ok2);
    return ok2;
  };
  const flows = (e) => {
    if (isInline(e)) return true;
    if (!floats.size || floats.has(e) || !e.children.length || REPLACED.test(e.tagName.toLowerCase()) || mapped(e) || flatElsewhere(e)) return false;
    const s = getComputedStyle2(e), d = s.getPropertyValue("display").trim();
    if (d !== "contents" && (d !== "inline" || !transparent(s.getPropertyValue("background-color").trim()) || s.getPropertyValue("background-image").trim() !== "none" || s.getPropertyValue("border-top-style").trim() !== "none" || s.getPropertyValue("position").trim() !== "static")) return false;
    return Array.from(e.children).every((c) => floats.has(c) || flows(c));
  };
  const linesOf = (rects) => {
    const tops = [];
    for (const r of Array.from(rects)) {
      if (!(r.width > 0 && r.height > 0)) continue;
      if (!tops.some((t) => Math.abs(t - r.top) < Math.max(2, r.height / 2))) tops.push(r.top);
    }
    return Math.max(1, tops.length);
  };
  const fades = (s) => s.getPropertyValue("display").trim() === "none" || parseFloat(s.getPropertyValue("opacity")) === 0;
  const startOf = (nodes, style, from, bare = false) => {
    let on = !from, start = null;
    const read2 = (n, shown, s) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "";
        let i = 0;
        if (!on) {
          if (!from || n !== from.node) return false;
          on = true;
          i = from.offset;
        }
        if (!shown) {
          if (v.slice(i).trim()) start = null;
          return false;
        }
        const { breaks, spaces } = dt.whiteSpace(s);
        for (; i < v.length; i++) {
          const c = v[i] || "", ink = c.trim() !== "";
          if (ink || spaces && !bare && SPACE2.test(c)) start = start || { node: n, offset: i };
          else if (breaks && c === "\n") start = null;
          if (ink) return true;
        }
        return false;
      }
      if (n.nodeType !== 1) return false;
      const e = n, own = getComputedStyle2(e);
      if (e.tagName.toLowerCase() === "br") {
        start = null;
        return false;
      }
      if (own.getPropertyValue("display").trim() === "none") return false;
      const shows2 = shown && !fades(own);
      return inner(e).some((c) => read2(c, shows2 && (c.nodeType !== 3 || visible(own)), own));
    };
    return nodes.some((n) => read2(n, n.nodeType !== 3 || visible(style), style)) ? start : null;
  };
  const SPACE2 = /[ \t\u00a0]/;
  const emptyLines = (nodes, style, range) => {
    let on = false, done = false, ended = false, open = 0, empty = 0, last = null;
    const ink = () => {
      empty += open;
      open = 0;
      ended = false;
    };
    const lineBreak = () => {
      if (ended) open++;
      ended = true;
    };
    const walk = (n, s) => {
      if (done) return;
      if (n.nodeType === 3) {
        const starts = n === range.startContainer, ends = n === range.endContainer, v = n.nodeValue || "";
        if (starts) on = true;
        if (on) {
          const { breaks, spaces } = dt.whiteSpace(s);
          const from = starts ? range.startOffset : 0, to = ends ? range.endOffset : v.length;
          for (let i = to - 1; i >= from; i--) if (/[^\s\p{Default_Ignorable_Code_Point}]/u.test(v[i] || "")) {
            last = { node: n, offset: i };
            break;
          }
          const text = v.slice(from, to).replace(/\p{Default_Ignorable_Code_Point}/gu, "");
          (breaks ? text.split("\n") : [text]).forEach((line, i) => {
            if (i > 0) lineBreak();
            if (spaces ? line !== "" : /[^ \t\n\r\f]/.test(line)) ink();
          });
        }
        if (ends) done = true;
        return;
      }
      if (n.nodeType !== 1) return;
      const e = n, own = getComputedStyle2(e);
      if (own.getPropertyValue("display").trim() === "none") return;
      if (e.tagName.toLowerCase() === "br") {
        if (on) lineBreak();
        return;
      }
      for (const c of inner(e)) walk(c, own);
    };
    for (const n of nodes) walk(n, style);
    return { empty, last };
  };
  const linesIn = (nodes, style, range, hyphened) => {
    const lines = linesOf(rectsOf(nodes, range, hyphened));
    if (/^(vertical|sideways)/.test(style.getPropertyValue("writing-mode").trim())) return lines;
    const { empty, last } = emptyLines(nodes, style, range);
    if (!empty || !last) return lines;
    const letter = document.createRange();
    const at = (node, offset) => {
      letter.setStart(node, offset);
      letter.setEnd(node, offset + 1);
      return letter.getClientRects()[0];
    };
    const a = at(range.startContainer, range.startOffset), z = at(last.node, last.offset);
    if (!a || !z) return lines;
    const pitch = parseFloat(style.getPropertyValue("line-height")) || z.height;
    return lines + Math.min(empty, Math.max(0, Math.round((z.top - a.top) / pitch) + 1 - lines));
  };
  const rectsOf = (nodes, range, hyphened = false) => {
    if (hyphened) {
      const letter = document.createRange();
      letter.setStart(range.startContainer, range.startOffset);
      letter.setEnd(range.startContainer, range.startOffset + 1);
      const own = Array.from(letter.getClientRects()).pop();
      return rectsOf(nodes, range).filter((r) => !own || r.bottom > (own.top + own.bottom) / 2);
    }
    const all = Array.from(range.getClientRects());
    if (!nodes.some((n, i) => n.nodeType === 1 && floatsIn(n).length > 0 || i > 0 && floats.has(n.previousSibling))) return all;
    const part = document.createRange(), out = [];
    let on = false, done = false;
    const read2 = (n) => {
      if (done) return;
      if (n.nodeType === 3) {
        const starts = n === range.startContainer, ends = n === range.endContainer;
        if (starts) on = true;
        if (on) {
          part.setStart(n, starts ? range.startOffset : 0);
          part.setEnd(n, ends ? range.endOffset : (n.nodeValue || "").length);
          out.push(...Array.from(part.getClientRects()));
        }
        if (ends) done = true;
      } else if (n.nodeType === 1) for (const c of inner(n)) read2(c);
    };
    for (const n of nodes) read2(n);
    return out.length ? out : all;
  };
  const endOf = (nodes, style, at) => {
    let end = null;
    const read2 = (n, shown) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", length2 = (at && n === at.node ? v.slice(0, at.offset) : v).trimEnd().length;
        if (shown && length2) end = { node: n, offset: length2 };
        return at !== null && n === at.node;
      }
      if (n.nodeType !== 1) return false;
      const s = getComputedStyle2(n);
      if (s.getPropertyValue("display").trim() === "none") return false;
      const own = shown && !fades(s);
      return inner(n).some((c) => read2(c, own && (c.nodeType !== 3 || visible(s))));
    };
    nodes.some((n) => read2(n, n.nodeType !== 3 || visible(style)));
    return end;
  };
  const rangeBox = (nodes, style, start, to = null, hyphened = false) => {
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (!first || !last) return null;
    const range = document.createRange();
    range.setStartBefore(first);
    range.setEndAfter(last);
    if (start) range.setStart(start.node, start.offset);
    const end = endOf(nodes, style, to) || to;
    if (end) range.setEnd(end.node, end.offset);
    let r = range.getBoundingClientRect();
    if (floats.size || hyphened) {
      const own = rectsOf(nodes, range, hyphened).filter((b) => b.width > 0 && b.height > 0), x = Math.min(...own.map((b) => b.left)), y = Math.min(...own.map((b) => b.top));
      const right = Math.max(...own.map((b) => b.right)), bottom = Math.max(...own.map((b) => b.bottom));
      if (own.length) r = { x, y, left: x, top: y, right, bottom, width: right - x, height: bottom - y };
    }
    if (!(r.width > 0 && r.height > 0)) return null;
    return { rect: pageRect(r), lines: linesIn(nodes, style, range, hyphened) };
  };
  const softWraps = (nodes, style, start) => {
    const all = nodes.map((n) => n.textContent || "").join("");
    if (all.length > 2e3) {
      const canWrap = (s) => !/^pre$|nowrap/.test(s.getPropertyValue("white-space").trim());
      const inside = nodes.flatMap((n) => n.nodeType === 1 ? [n, ...Array.from(n.querySelectorAll("*"))] : []);
      return canWrap(style) || inside.some((e) => e.tagName.toLowerCase() === "slot" || canWrap(getComputedStyle2(e)));
    }
    const bidi = style.getPropertyValue("direction").trim() === "rtl" || /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(all);
    const range = document.createRange();
    const end = endOf(nodes, style, null);
    let last = null, seen = false, inText = !start;
    const wraps = (n, s) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", { breaks, spaces } = dt.whiteSpace(s);
        for (let i = 0; i < v.length; i++) {
          if (breaks && v[i] === "\n") last = null;
          if (start && n === start.node && i >= start.offset) inText = true;
          if (end && n === end.node && i >= end.offset) inText = false;
          if (!(v[i] || "").trim() && !(inText && spaces && SPACE2.test(v[i] || ""))) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const r = range.getClientRects()[0];
          if (!r || !(r.width > 0)) continue;
          seen = true;
          const p = last;
          last = r;
          if (!p || Math.abs(r.top - p.top) <= 0.5 && Math.abs(r.bottom - p.bottom) <= 0.5) continue;
          if (bidi || r.bottom <= p.top || p.right - r.left > Math.min(r.width, p.width) / 2) return true;
        }
        return false;
      }
      if (n.nodeType !== 1) return false;
      const e = n, tag = e.tagName.toLowerCase(), own = getComputedStyle2(e);
      if (own.getPropertyValue("display").trim() === "none") return false;
      if (tag === "br") {
        last = null;
        return false;
      }
      if (tag === "slot") return true;
      return inner(e).some((c) => wraps(c, own));
    };
    return nodes.some((n) => wraps(n, style)) || !seen;
  };
  const collapse = (s) => s.replace(/\s+/g, " ");
  const visible = (s) => {
    const of = sizes.owner(s);
    return of === null || dt.inks(of, s);
  };
  const drawnText = (nodes, style, start, to, measured = false) => {
    let on = false, done = false;
    const range = measured ? document.createRange() : null;
    const tabs = (n, from, end, s) => {
      const v = (n.nodeValue || "").slice(from, end), ctx = range && v.includes("	") && dt.whiteSpace(s).spaces ? document.createElement("canvas").getContext("2d") : null;
      if (!range || !ctx) return dt.markSpaces(v, s);
      ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => s.getPropertyValue(p)).join(" ");
      const space = ctx.measureText(" ").width + px(s, "letter-spacing") + px(s, "word-spacing");
      return dt.markSpaces(v.replace(/\t/g, (_tab, at) => {
        range.setStart(n, from + at);
        range.setEnd(n, from + at + 1);
        const r = range.getClientRects()[0];
        return r && space > 0 ? " ".repeat(Math.max(1, Math.round(r.width / space))) : "	";
      }), s);
    };
    const chars = (n, shown, s) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", from = n === start.node ? start.offset : 0;
        if (n === start.node) on = true;
        const live = on && !done;
        if (to && n === to.node) done = true;
        return live && shown ? tabs(n, from, to && n === to.node ? to.offset : v.length, s) : "";
      }
      if (n.nodeType !== 1) return "";
      const el = n, own = getComputedStyle2(el);
      const shows2 = shown && !fades(own);
      if (el.tagName.toLowerCase() === "br") return shows2 && visible(own) && on && !done ? "\uFDD0" : "";
      return inner(el).map((c) => chars(c, shows2 && (c.nodeType !== 3 || visible(own)), own)).join("");
    };
    return dt.showSpaces(collapse(nodes.map((n) => chars(n, n.nodeType !== 3 || visible(style), style)).join("")), style);
  };
  const hidesSome = (e) => Array.from(e.querySelectorAll("*")).some((c) => {
    const s = getComputedStyle2(c);
    return s.getPropertyValue("display").trim() === "none" || parseFloat(s.getPropertyValue("opacity")) === 0 || !visible(s);
  });
  const transparent = (c) => c === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(c) || /\/\s*0(?:\.0+)?%?\s*\)$/.test(c);
  const drawsShadow = (v) => {
    const t = v.trim();
    if (!t || t === "none") return false;
    return listOf(t).some((p) => !/rgba\([^)]*,\s*0(?:\.0+)?\s*\)/.test(p) && !/transparent/.test(p));
  };
  const pseudoContent = (e, which) => {
    const c = getComputedStyle2(e, which).getPropertyValue("content").trim();
    return c !== "" && c !== "none" && c !== "normal";
  };
  const listOf = (v) => {
    const parts = [];
    let depth = 0, quote = "", cur = "";
    for (const ch of v) {
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "," && depth === 0 && !quote) {
        parts.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    parts.push(cur.trim());
    return parts;
  };
  const backgroundsOf2 = (image, size, repeat) => {
    const sizes2 = listOf(size), repeats = listOf(repeat);
    return listOf(image).flatMap((layer, i) => {
      const m = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)$/.exec(layer);
      const url = m ? m[1] || m[2] || m[3] || "" : "";
      return url ? [{ url, size: sizes2[i % sizes2.length] || "auto", repeat: repeats[i % repeats.length] || "repeat" }] : [];
    });
  };
  const tracks = (v) => {
    const t = v.replace(/\[[^\]]*\]/g, " ").trim();
    if (!t || t === "none") return [];
    return t.split(/\s+/).map((x) => /^-?[\d.]+px$/.test(x) ? r23(parseFloat(x)) : NaN).filter((n) => Number.isFinite(n));
  };
  const stylesOf = (owner, nodes, written, start, to, text, given = {}) => {
    const host = written.getPropertyValue("display").trim() === "contents" ? boxAround(owner) : null, style = host ? getComputedStyle2(host) : written;
    takingAll();
    const first = start ?? startOf(nodes, written, null), bare = first && startOf(nodes, written, first, true), at = (p) => p !== void 0 && bare !== null && p.offset === bare.offset;
    const headed = bare ? heads.get(bare.node) : void 0, head = at(headed?.from) ? headed : void 0;
    const ruled = bare ? firstLines.get(bare.node) : void 0, rules = at(ruled?.from) ? ruled?.rules ?? [] : [];
    const lineTo = rules.length ? secondLine(nodes, written, bare) : null;
    const words = px(written, "word-spacing"), spaced = words ? { space: { words } } : {};
    if (!host && !head && !rules.length && !(given.lead && !given.by) && !nodes.some((n) => n.nodeType === 1 && !/^w?br$/i.test(n.tagName))) return spaced;
    const get = (s, p) => s.getPropertyValue(p).trim();
    const height = (s) => pxOrNull(get(s, "line-height") === "normal" ? "" : get(s, "line-height")) || null;
    const strut = height(style), size = parseFloat(get(style, "font-size"));
    const lines = (s, around) => ["underline", "line-through"].filter((l) => around.includes(l) || get(s, "text-decoration-line").split(" ").includes(l));
    const none = lines(style, []);
    const fontOf = (s, deco, seen2 = 1) => {
      const own = height(s);
      return {
        paths: [],
        face: ["font-family", "font-weight", "font-style"].some((p) => get(s, p) !== get(style, p)),
        family: get(s, "font-family"),
        size: parseFloat(get(s, "font-size")),
        weight: parseFloat(get(s, "font-weight")),
        style: get(s, "font-style"),
        lineHeight: strut === null ? null : Math.max(strut, own || 0),
        letterSpacing: parseFloat(get(s, "letter-spacing")) || 0,
        ...px(s, "word-spacing") ? { wordSpacing: px(s, "word-spacing") } : {},
        color: get(s, "color"),
        transform: get(s, "text-transform"),
        decoration: deco.join(" "),
        ...seen2 < 1 ? { opacity: r23(seen2) } : {}
      };
    };
    const ruledFonts = /* @__PURE__ */ new Set(), shownIn = /* @__PURE__ */ new Set();
    const placeOf = (f, rule = false) => {
      const key = JSON.stringify(f), own = known2.get(key);
      if (own === -1) return own;
      const had = known2.get(rule ? "rule" + key : key);
      if (had !== void 0) return had;
      if (rule) {
        f.rule = true;
        ruledFonts.add(f);
      }
      fonts.push(f);
      known2.set(rule ? "rule" + key : key, fonts.length - 1);
      return fonts.length - 1;
    };
    const onLine = (s) => ({ getPropertyValue: (p) => rules.reduce((v, r) => {
      const own = r.own.getPropertyValue(p), line = r.line.getPropertyValue(p);
      return line !== own && s.getPropertyValue(p) === own && p !== "text-decoration-line" ? line : v;
    }, s.getPropertyValue(p)) });
    const underLine = rules.flatMap((r) => lines(r.line, []));
    const fonts = [], ownPaths = [], known2 = /* @__PURE__ */ new Map([[JSON.stringify(fontOf(style, none)), -1]]);
    let all = "", on = !start, done = false, lost = false;
    let unseen = false;
    const stretches = [];
    const offset = (s, sameSize) => {
      const v = get(s, "vertical-align"), shift = (p) => Math.abs(parseFloat(get(s, p)) || 0) > 0;
      return /^(sub|super|middle)$/.test(v) || /^(text-)?(top|bottom)$/.test(v) && !sameSize || /^-?[\d.]/.test(v) && parseFloat(v) !== 0 || get(s, "position") === "relative" && ["top", "right", "bottom", "left"].some(shift);
    };
    const read2 = (n, d, shown) => {
      if (done) return;
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", from = start && n === start.node ? start.offset : 0;
        if (start && n === start.node) on = true;
        if (!on) return;
        if (to && n === to.node) done = true;
        const end = to && n === to.node ? to.offset : v.length;
        if (lineTo && n === lineTo.node && lineTo.offset <= from) inLine = false;
        if (!shown) {
          if (lineTo && n === lineTo.node) inLine = false;
          if (v.slice(from, end).trim()) unseen = true;
          return;
        }
        const isHead = head !== void 0 && n === head.from.node, cuts = [isHead ? head.to.offset : end, inLine && lineTo && n === lineTo.node ? lineTo.offset : end, end].filter((c2) => c2 > from && c2 <= end).sort((a, b) => a - b);
        let begin = from;
        for (const c2 of new Set(cuts)) {
          const letter = isHead && begin < head.to.offset && c2 <= head.to.offset;
          if (lineTo && n === lineTo.node && begin >= lineTo.offset) inLine = false;
          const drawn2 = letter ? getComputedStyle2(head.rule, "::first-letter") : d.s, onFirst = inLine && rules.length > 0;
          const font2 = letter || onFirst ? placeOf(fontOf(onFirst ? onLine(drawn2) : drawn2, ["underline", "line-through"].filter((l) => d.deco.includes(l) || letter && lines(drawn2, []).includes(l) || onFirst && underLine.includes(l)), d.seen), true) : d.font;
          all += v.slice(begin, c2);
          stretches.push({ ...d, font: font2, end: all.length, node: n, from: begin, ...unseen ? { after: true } : {} });
          if (v.slice(begin, c2).trim()) unseen = false;
          begin = c2;
        }
        if (v.trim() && (d.moved || d.odd)) lost = true;
        return;
      }
      if (n.nodeType !== 1) return;
      const c = n, own = getComputedStyle2(c);
      if (c.tagName.toLowerCase() === "br") {
        if (on) {
          all += "\n";
          stretches.push({ ...d, end: all.length, node: null, from: 0 });
        }
        return;
      }
      const seen2 = d.seen * (parseFloat(get(own, "opacity")) || 1), under = lines(own, d.deco), f = fontOf(own, under, seen2), at2 = placeOf(f);
      const shows2 = shown && !fades(own);
      const now = {
        font: at2,
        seen: seen2,
        e: c,
        s: own,
        deco: under,
        moved: d.moved || offset(own, f.size === parseFloat(get(getComputedStyle2(d.e), "font-size")) && own.getPropertyValue("line-height") === getComputedStyle2(d.e).getPropertyValue("line-height")),
        odd: d.odd || /override/.test(get(own, "unicode-bidi")) || /overline/.test(get(own, "text-decoration-line")) || /text/.test(get(own, "background-clip") + get(own, "-webkit-background-clip"))
      };
      for (const k2 of inner(c)) read2(k2, now, shows2 && (k2.nodeType !== 3 || visible(own)));
    };
    let inLine = rules.length > 0;
    for (const n of nodes) read2(n, { font: host ? placeOf(fontOf(written, lines(written, none))) : -1, seen: 1, e: owner, s: written, deco: host ? lines(written, none) : none, moved: false, odd: false }, n.nodeType !== 3 || visible(written));
    const parts = [];
    const blank = (c) => c !== void 0 && c.trim() === "";
    let j = 0, k = 0, font = -1, seen = null;
    const spots = [];
    const next = () => {
      while ((stretches[k] || { end: Infinity }).end <= j) k++;
      const st = stretches[k], f = st && fonts[st.font], paths = f ? f.paths : ownPaths;
      if (st && st.node && st !== seen && !blank(all[j])) {
        seen = st;
        if (f) shownIn.add(f);
        if (!(f && ruledFonts.has(f)) && paths.length < 8) {
          const p = pathOf(st.e);
          if (!paths.includes(p)) paths.push(p);
        }
      }
      j++;
      return st ? st.font : -1;
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i] || "";
      spots.push(-1);
      if (!blank(c)) {
        while (blank(all[j])) j++;
        if (all[j] !== c) return { mixed: true, ...spaced };
        spots[i] = j;
        font = next();
      } else if (c === "\n") {
        let b = j;
        while (blank(all[b]) && all[b] !== "\n") b++;
        if (all[b] === "\n") {
          j = b;
          font = next();
        }
      } else if (blank(all[j])) {
        spots[i] = j;
        font = next();
      }
      const last = parts[parts.length - 1];
      if (last && last.font === font) last.text += c;
      else parts.push({ text: c, font });
    }
    if (all.slice(j).trim()) return { mixed: true, ...spaced };
    const highs = highsOf(stretches, fonts, spots, all, text, strut, size), room = gapsIn(owner, written, stretches, spots, text, given, (f) => {
      const own = fonts[f];
      return own ? { letters: own.letterSpacing, words: own.wordSpacing ?? 0, lined: own.decoration !== "" } : { letters: px(written, "letter-spacing"), words, lined: none.length > 0 };
    });
    const between2 = words || highs.length || Object.keys(room).length ? { space: { ...words ? { words } : {}, ...room, ...highs.length ? { highs } : {} } } : {};
    const drawn = (f) => {
      const own = fonts[f];
      return own !== void 0 && shownIn.has(own);
    };
    lost = lost || parts.some((p) => p.font >= 0 && !drawn(p.font) && (fonts[p.font] || { decoration: "" }).decoration !== none.join(" "));
    const used = fonts.filter((f) => shownIn.has(f));
    const mixed = lost ? { mixed: true } : {};
    if (!used.length) return { ...mixed, ...between2 };
    const out = { parts: [], fonts: used, own: ownPaths };
    for (const p of parts) {
      const f = fonts[p.font], own = f && drawn(p.font) ? { font: used.indexOf(f) } : {}, last = out.parts[out.parts.length - 1];
      if (last && last.font === own.font) last.text += p.text;
      else out.parts.push({ text: p.text, ...own });
    }
    if (highs.length || used.some((f) => f.size !== size || f.lineHeight !== strut)) {
      const range = document.createRange();
      const boxes = [];
      let begin = 0;
      for (const st of stretches) {
        const v = all.slice(begin, st.end), ink = v.trimEnd();
        begin = st.end;
        if (!st.node || !ink) continue;
        range.setStart(st.node, st.from + v.length - v.trimStart().length);
        range.setEnd(st.node, st.from + ink.length);
        const f = fonts[st.font];
        for (const r of Array.from(range.getClientRects())) if (r.width > 0 && r.height > 0) boxes.push({ r, lh: f ? f.lineHeight : strut, moved: st.moved });
      }
      const still = boxes.filter((b) => !b.moved), baseline = (r) => r.top + 0.8 * r.height;
      let top = Infinity, bottom = -Infinity;
      for (const { r, lh, moved } of boxes) {
        const on2 = moved ? still.filter((b) => b.r.top < r.bottom && b.r.bottom > r.top).sort((a, b) => Math.abs(baseline(a.r) - baseline(r)) - Math.abs(baseline(b.r) - baseline(r)))[0] : void 0;
        if (moved && !on2 && still.length) continue;
        const start2 = on2 ? baseline(on2.r) - 0.8 * r.height : r.top, more = lh === null ? 0 : (lh - r.height) / 2;
        top = Math.min(top, start2 - more);
        bottom = Math.max(bottom, start2 + r.height + more);
      }
      if (bottom > top) out.box = { y: r23(top + scrollY), h: r23(bottom - top) };
    }
    return { styles: out, ...mixed, ...between2 };
  };
  const highsOf = (stretches, fonts, spots, all, text, strut, size) => {
    if (strut === null || !fonts.some((f) => f.lineHeight !== null)) return [];
    const range = document.createRange(), lines = [], lineOf = (mid) => lines.slice(-3).reverse().find((l) => Math.abs(mid - l.mid) < strut / 2);
    let begin = 0;
    for (const st of stretches) {
      const v = all.slice(begin, st.end), ink = v.trimEnd(), f = fonts[st.font];
      begin = st.end;
      if (!st.node || !ink || st.moved) continue;
      range.setStart(st.node, st.from + v.length - v.trimStart().length);
      range.setEnd(st.node, st.from + ink.length);
      for (const r of Array.from(range.getClientRects())) {
        if (!(r.width > 0 && r.height > 0)) continue;
        const mid = (r.top + r.bottom) / 2;
        let on2 = lineOf(mid);
        if (!on2) lines.push(on2 = { mid, others: /* @__PURE__ */ new Map(), high: strut, big: false });
        on2.high = Math.max(on2.high, f?.lineHeight ?? 0);
        if (f && f.size > size) on2.big = true;
        if (!f) on2.own ??= mid;
        else if (!on2.others.has(st.font)) on2.others.set(st.font, mid);
      }
    }
    const beside = /* @__PURE__ */ new Map();
    for (const l of lines) if (l.own !== void 0) {
      for (const [f, mid] of l.others) if (!beside.has(f)) beside.set(f, l.own - mid);
    }
    let from = null, big = false, plain2 = 0, down = 0, most = 0;
    for (const l of lines) {
      const at = l.own ?? [...l.others].flatMap(([f, mid]) => {
        const by2 = beside.get(f);
        return by2 === void 0 ? [] : [mid + by2];
      })[0];
      plain2 += l.high;
      down += l.high;
      big ||= l.big;
      if (at === void 0) continue;
      if (from === null || big || Math.abs(at - from - down) > strut) {
        from = at;
        plain2 = down = 0;
        big = l.big;
        continue;
      }
      most = Math.max(most, Math.abs(at - from - plain2));
      const by = at - from - down;
      if (by >= 0.75) {
        l.needs = r23(l.high + by);
        down += by;
      }
    }
    if (most <= 1.5 || !lines.some((l) => l.needs !== void 0)) return [];
    const on = /* @__PURE__ */ new Map();
    let k = 0, line = 0;
    for (let i = 0; i < text.length; i++) {
      const j = spots[i] ?? -1;
      if (j < 0) continue;
      while ((stretches[k]?.end ?? Infinity) <= j) k++;
      const st = stretches[k], offset = st ? st.from + j - (stretches[k - 1]?.end ?? 0) : 0;
      if (!st?.node || st.moved) continue;
      range.setStart(st.node, offset);
      range.setEnd(st.node, offset + 1);
      const r = range.getClientRects()[0];
      if (!r || !(r.width > 0)) continue;
      const mid = (r.top + r.bottom) / 2;
      while (line < lines.length - 1 && Math.abs(mid - (lines[line]?.mid ?? 0)) >= strut / 2) line++;
      const l = lines[line], had = l && on.get(l);
      if (l?.needs === void 0 || had !== void 0 && !(text[had] ?? "").trim()) continue;
      on.set(l, i);
    }
    return [...on].flatMap(([l, i]) => l.needs === void 0 ? [] : [[i, l.needs]]);
  };
  const sidesOf = (s, side) => px(s, "margin-" + side) + px(s, "padding-" + side) + px(s, `border-${side}-width`);
  const gapsIn = (owner, style, stretches, spots, text, given, spacing) => {
    const gaps = /* @__PURE__ */ new Map(), joins = /* @__PURE__ */ new Map(), range = document.createRange(), indents = [];
    let lost = false, k = 0, lines, min = Infinity, max = -Infinity, wide = false, ends;
    const put = (i, by) => {
      gaps.set(i, r23((gaps.get(i) ?? 0) + by));
    };
    const join = (i, by) => {
      joins.set(i, r23((joins.get(i) ?? 0) + by));
    };
    const stretchAt = (j) => {
      while (k > 0 && (stretches[k - 1]?.end ?? 0) > j) k--;
      while ((stretches[k]?.end ?? Infinity) <= j) k++;
      return k;
    };
    const boxAt = (j, end) => {
      for (let i = j; i < end; i++) {
        const at = stretchAt(i), st = stretches[at];
        if (!st?.node) continue;
        const offset = st.from + i - (stretches[at - 1]?.end ?? 0);
        range.setStart(st.node, offset);
        range.setEnd(st.node, offset + 1);
        const r = Array.from(range.getClientRects()).filter((q) => q.width > 0).pop();
        if (r) return r;
      }
      return null;
    };
    const oneLine = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 3;
    const between2 = (e, other, side) => {
      let sum = 0;
      for (let at = e; at && at !== owner && !dt.within(other, at); at = dt.parent(at)) sum += sidesOf(getComputedStyle2(at), side);
      return r23(sum);
    };
    const { align } = sideOf(style), rtl = style.getPropertyValue("direction").trim() === "rtl", RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/, before = rtl ? "right" : "left", after = rtl ? "left" : "right";
    const cloned = (s) => /clone/.test(s.getPropertyValue("box-decoration-break") + s.getPropertyValue("-webkit-box-decoration-break"));
    const mixed = rtl || RTL.test(text) || stretches.some((q) => q.e !== owner && getComputedStyle2(q.e).getPropertyValue("direction").trim() === "rtl");
    const blank = (i) => !(text[i] ?? "").trim(), whole = !text.includes("\n");
    const inkBefore = (i) => {
      let w = i - 1;
      while (w > 0 && blank(w)) w--;
      return w;
    };
    const opens = (i, by) => {
      if (Math.abs(by) <= 0.1) return;
      if (align === (rtl ? "left" : "right")) {
        if (blank(i - 1)) put(i - 1, by);
        return;
      }
      if (rtl) {
        join(i, 0);
        put(i, by);
      } else join(i, by);
    };
    const closes = (i, by) => {
      if (Math.abs(by) <= 0.1) return;
      if (!rtl) put(i, by);
      else if (align !== "right") join(i + 1, by);
      else if (blank(i + 1)) put(i + 1, by);
    };
    if (mixed && stretches.some((q) => q.e !== owner || q.after)) {
      const row = [];
      const flush = () => {
        row.sort((a, b) => a.r.left - b.r.left || a.r.right - b.r.right);
        for (const [n, z] of row.entries()) {
          const a = row[n - 1], gap = a ? r23(z.r.left - a.r.right) : 0;
          if (!a || Math.abs(gap) <= 0.1) continue;
          if (!blank(a.i) && !blank(z.i) && Math.abs(a.i - z.i) === 1 && spacing(stretches[stretchAt(spots[a.i] ?? 0)]?.font ?? -1).lined) join(Math.max(a.i, z.i), gap);
          else put(blank(a.i) || !blank(z.i) ? a.i : z.i, gap);
        }
        row.length = 0;
      };
      if (text.length > 4e3) lost = true;
      else for (let i = 0; i < text.length; i++) {
        const j = spots[i] ?? -1, r = j < 0 ? null : boxAt(j, j + 1), last = row[row.length - 1];
        if (!r) continue;
        if (last && !oneLine(last.r, r)) flush();
        row.push({ i, r });
      }
      flush();
    }
    for (let i = 1; i < spots.length; i++) {
      const a = spots[i - 1] ?? -1, z = spots[i] ?? -1;
      if (a < 0 || z < 0 || text[i - 1] === "\n") continue;
      const one = stretchAt(a), two = stretchAt(z), from = stretches[one], on = stretches[two];
      if (!from || !on || from === on || !from.node || !on.node) continue;
      const left = boxAt(a, z), right = boxAt(z, z + 1), tail = between2(from.e, on.e, after);
      if (!right) {
        closes(inkBefore(i), tail);
        continue;
      }
      const last = left ?? (i > 1 && (spots[i - 2] ?? -1) >= 0 ? boxAt(spots[i - 2] ?? 0, z) : null);
      if (last !== null && oneLine(last, right) && (mixed || right.left > last.left)) {
        const gap = left && !mixed ? r23(right.left - left.right) : 0;
        if (Math.abs(gap) > 0.1) {
          if (!spacing(from.font).lined) put(i - 1, gap);
          else if (blank(i) && !spacing(on.font).lined) put(i, gap);
          else join(i, gap);
        }
        continue;
      }
      const around = on.after && !rtl ? blockOf(owner) : null, room = around?.known && !takingAll().some((f) => f.right > around.left && f.left < around.right && f.top < right.bottom + scrollY && f.bottom > (last ?? right).top + scrollY) ? around : null, block = align === "left" ? room : null;
      if (on.after && !block) lost = true;
      const w = inkBefore(i), full = room && last ? room.right - scrollX - last.right - 1 : 0;
      if (full > 0.5) put(w, full);
      else if (left) closes(w, tail);
      opens(i, on.e !== owner && !dt.within(from.e, on.e) ? between2(on.e, from.e, before) : block ? r23(right.left + scrollX - block.left) : 0);
    }
    const sidesAt = (at, r, start) => {
      let sum = 0;
      for (let e = stretches[at]?.e ?? null; e && e !== owner; e = dt.parent(e)) {
        const s = getComputedStyle2(e), all = Array.from(e.getClientRects()).filter((q2) => q2.width > 0), q = cloned(s) ? all.find((o) => oneLine(o, r)) : all[start ? 0 : all.length - 1];
        if (q && oneLine(q, r)) sum += sidesOf(s, start ? before : after);
      }
      return r23(sum);
    };
    const reach = (from, to, on) => {
      let left = on.left, right = on.right;
      for (let at = stretchAt(spots[from] ?? 0), end = spots[to] ?? 0; at < stretches.length && (stretches[at - 1]?.end ?? 0) <= end; at++) {
        const st = stretches[at], begin = stretches[at - 1]?.end ?? 0;
        if (!st?.node) continue;
        range.setStart(st.node, st.from + Math.max(0, (spots[from] ?? 0) - begin));
        range.setEnd(st.node, st.from + Math.min(st.end - begin, end + 1 - begin));
        for (const q of Array.from(range.getClientRects())) if (q.width > 0 && oneLine(q, on)) {
          left = Math.min(left, q.left);
          right = Math.max(right, q.right);
        }
      }
      return { left, right };
    };
    for (let begin = 0, end = 0; begin <= text.length; begin = end + 1) {
      end = text.indexOf("\n", begin);
      if (end < 0) end = text.length;
      let f = begin, l = end - 1;
      const at = (i) => (spots[i] ?? -1) >= 0 ? boxAt(spots[i] ?? 0, (spots[i] ?? 0) + 1) : null;
      while (f < end && !at(f)) f++;
      while (l > f && (blank(l) || !at(l))) l--;
      const a = f < end ? at(f) : null, z = a && at(l), on = stretchAt(spots[f] ?? 0), st = stretches[on];
      if (!a || !z || !st) continue;
      const block = st.after && begin > 0 ? blockOf(owner) : null, said = begin === 0 ? given.by ?? 0 : 0;
      const lead = begin === 0 && given.lead !== void 0 ? given.lead : block?.known && align === "left" && !rtl ? r23(a.left + scrollX - block.left) : sidesAt(on, a, true);
      const tail = sidesAt(stretchAt(spots[l] ?? 0), z, false), one = oneLine(a, z), row = one ? reach(f, l, a) : a;
      if (begin === 0) lines = r23(a.left + scrollX - (said || lead));
      if (one) {
        const l2 = row.left - (rtl ? tail : lead), r = row.right + (rtl ? lead : tail);
        min = Math.min(min, l2, r, ...rtl ? [] : [row.left]);
        max = Math.max(max, l2, r);
        if (Math.abs(lead) + Math.abs(tail) > 0.1) wide ||= min <= max;
      } else min = -Infinity;
      if (block && (align !== "left" || rtl)) lost = true;
      if (whole && one && (align !== "left" || rtl)) {
        const [left2, right2] = rtl ? [tail, lead] : [lead, tail];
        if (Math.abs(left2) + Math.abs(right2) > 0.1) ends = { l: r23(left2), r: r23(right2) };
        continue;
      }
      const [left, right] = rtl ? [tail, lead] : [lead, tail], back = RTL.test((/[A-Za-z\u00c0-\u024f\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.exec(text.slice(begin, end)) ?? (rtl ? "\u05D0" : ""))[0] ?? "");
      const first = back ? right : left, final = back ? left : right, flush = back ? "left" : "right", to = back ? "right" : "left";
      if (!said && Math.abs(first) > 0.1 && align !== flush) {
        if (first > 0) indents.push([begin, first]);
        else if (back) {
          join(f, 0);
          put(f, first);
        } else join(f, first);
      }
      if (Math.abs(final) > 0.1 && align !== to) {
        if (back) join(l + 1, final);
        else {
          put(l, final);
          join(l + 1, 0);
        }
      }
    }
    for (const e of new Set(stretches.flatMap((q) => q.e === owner ? [] : [q.e]))) {
      const s = getComputedStyle2(e), [open, close] = [sidesOf(s, before), sidesOf(s, after)];
      if (!cloned(s) || Math.abs(open) + Math.abs(close) < 0.5 || e.getClientRects().length < 2 || align === "left" && !rtl && stretches.every((q) => !q.node || dt.within(q.e, e))) continue;
      let had = null;
      for (let i = 0; i < spots.length; i++) {
        const j = spots[i] ?? -1, st = j < 0 ? void 0 : stretches[stretchAt(j)], r = st?.node && !blank(i) && dt.within(st.e, e) ? boxAt(j, j + 1) : null;
        if (!r) continue;
        if (had && !oneLine(had.r, r) && !text.slice(had.i, i).includes("\n")) {
          closes(had.i, close);
          opens(i, open);
        }
        had = { i, r };
      }
    }
    const seen = [];
    if (input.measure) {
      const box = spots.map((j, i) => i < 2e3 && j >= 0 && !blank(i) ? boxAt(j, j + 1) : null), spaced = (i) => spacing(stretches[stretchAt(spots[i] ?? 0)]?.font ?? -1);
      for (let i = 1; i < text.length; i++) {
        if (!blank(i) || blank(i - 1)) continue;
        let z = i;
        while (z < text.length && blank(z)) z++;
        if (z >= text.length) break;
        const l = box[i - 1], r = box[z], gaps2 = [];
        let sum = spaced(i - 1).letters, on = l !== null && l !== void 0 && r !== null && r !== void 0 && oneLine(l, r) && !text.slice(i, z).includes("\n"), own = i;
        for (let k2 = i; k2 < z; k2++) {
          if ((spots[k2] ?? -1) >= 0) {
            own = k2;
            const q = boxAt(spots[k2] ?? 0, (spots[k2] ?? 0) + 1);
            if (q) gaps2.push(q);
          }
          const by = spaced(own);
          sum += by.letters + (SPACE2.test(text[k2] ?? "") ? by.words : 0);
        }
        const from = Math.min(...gaps2.map((q) => q.left)), to = Math.max(...gaps2.map((q) => q.right)), mid = (from + to) / 2;
        if (!on || !gaps2.length || !l || !r) {
          seen.push(null);
          continue;
        }
        const row = mixed ? box.filter((q) => q !== null && oneLine(q, l)) : [l, r], centre = (q) => (q.left + q.right) / 2;
        const west = row.filter((q) => centre(q) < mid).sort((a, b) => centre(b) - centre(a))[0], east = row.filter((q) => centre(q) > mid).sort((a, b) => centre(a) - centre(b))[0];
        seen.push(west && east ? r23(from - west.right + east.left - to + sum) : null);
      }
    }
    return {
      ...gaps.size ? { gaps: [...gaps].filter(([, by]) => Math.abs(by) > 0.05).sort((a, b) => a[0] - b[0]) } : {},
      ...joins.size ? { joins: [...joins].sort((a, b) => a[0] - b[0]) } : {},
      ...lost ? { lost: true } : {},
      ...indents.length ? { indents } : {},
      ...(indents.length || given.by) && lines !== void 0 && align === "left" && !rtl ? { from: lines } : {},
      ...ends ? { ends } : {},
      ...input.measure ? { seen } : {},
      ...wide && !whole && min > -Infinity && align !== "left" ? { outer: { x: r23(min + scrollX), w: r23(max - min) } } : {},
      // (a line that starts before where the others do: those are where the text is)
      ...!whole && min > -Infinity && align === "left" && !rtl && lines !== void 0 && min + scrollX < lines - 0.1 ? { outer: { x: lines, w: r23(max + scrollX - lines) } } : {}
    };
  };
  const inlineBoxes = (nodes) => {
    const out = [];
    const read2 = (n, around) => {
      if (n.nodeType !== 1) return;
      const e = n, s = getComputedStyle2(e), get = (p) => s.getPropertyValue(p).trim();
      if (fades(s)) return;
      const opacity = around * (parseFloat(get("opacity")) || 1), sides2 = ["top", "right", "bottom", "left"];
      const back = get("background-color"), inWords = /text/.test(get("background-clip") + get("-webkit-background-clip")), shown = get("visibility") !== "hidden" && get("display") !== "contents";
      const widths = sides2.map((k) => /^(none|hidden|)$/.test(get(`border-${k}-style`)) || transparent(get(`border-${k}-color`)) ? 0 : px(s, `border-${k}-width`)), ruled = sides2.filter((_, i) => (widths[i] ?? 0) > 0);
      const lost = [], none = (p) => /^(none|)$/.test(get(p));
      if (!inWords && !none("background-image") || !none("box-shadow") || ruled.length && !none("border-image-source")) lost.push("inline-paint");
      if (ruled.some((k) => get(`border-${k}-style`) !== "solid")) lost.push("border-style");
      if (new Set(ruled.map((k) => get(`border-${k}-color`))).size > 1) lost.push("border-colors");
      const background = inWords || back === "" || transparent(back) ? null : back;
      if (shown && (background !== null || ruled.length || lost.length)) {
        const rects = Array.from(e.getClientRects()).filter((r) => r.width > 0 && r.height > 0), whole = /clone/.test(get("box-decoration-break") + get("-webkit-box-decoration-break")), rtl = get("direction") === "rtl";
        const corner = (k, r) => {
          const v = parseFloat(get(`border-${k}-radius`)) || 0;
          return r23(/%/.test(get(`border-${k}-radius`)) ? v / 100 * Math.min(r.width, r.height) : v);
        };
        rects.forEach((r, i) => {
          const starts = whole || i === 0, ends = whole || i === rects.length - 1, left = rtl ? ends : starts, right = rtl ? starts : ends;
          const [t = 0, w = 0, b = 0, l = 0] = widths;
          out.push({
            path: pathOf(e),
            tag: e.tagName.toLowerCase(),
            part: i,
            rect: pageRect(r),
            background,
            widths: [t, right ? w : 0, b, left ? l : 0],
            color: ruled[0] ? get(`border-${ruled[0]}-color`) : null,
            radius: [left ? corner("top-left", r) : 0, right ? corner("top-right", r) : 0, right ? corner("bottom-right", r) : 0, left ? corner("bottom-left", r) : 0],
            opacity,
            ...i === 0 && lost.length ? { lost } : {}
          });
        });
      }
      for (const c of inner(e)) read2(c, opacity);
    };
    for (const n of nodes) read2(n, 1);
    return out;
  };
  const known = new Set(input.components || []);
  const getK = (o, k) => typeof o === "object" && o !== null || typeof o === "function" ? Reflect.get(o, k) : void 0;
  const nameOf = (t, depth) => {
    if (depth > 4 || !t || typeof t !== "object" && typeof t !== "function") return null;
    const d = getK(t, "displayName");
    if (typeof d === "string" && d) return d;
    if (typeof t === "function") {
      const n = getK(t, "name");
      return typeof n === "string" && n ? n : null;
    }
    return nameOf(getK(t, "render"), depth + 1) || nameOf(getK(t, "type"), depth + 1);
  };
  const plainProps = (o) => {
    const out = [];
    if (!o || typeof o !== "object" || Array.isArray(o)) return out;
    for (const k of Object.keys(o)) {
      const v = getK(o, k);
      if (typeof v === "string" || typeof v === "number" && Number.isFinite(v) || typeof v === "boolean") out.push([k, v]);
    }
    return out;
  };
  const slotProps = (o) => {
    const out = [];
    if (!o || typeof o !== "object" || Array.isArray(o)) return out;
    for (const k of Object.keys(o)) {
      const v = getK(o, k);
      if (!v || typeof v !== "object" || Array.isArray(v) || getK(v, "$$typeof") === void 0) continue;
      const n = nameOf(getK(v, "type"), 0);
      if (n) out.push([k, n]);
    }
    return out;
  };
  const identityMemo = /* @__PURE__ */ new Map();
  const identityOf = (e) => {
    const seen = identityMemo.get(e);
    if (seen !== void 0) return seen;
    const id = readIdentity(e);
    identityMemo.set(e, id);
    return id;
  };
  const mapped = (e) => input.identity === true && identityOf(e).hit !== null;
  const readIdentity = (e) => {
    const dc = (e.getAttribute("data-component") || "").trim();
    if (dc) {
      let props = [];
      const raw = e.getAttribute("data-props");
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          props = plainProps(parsed);
        } catch {
          props = [];
        }
      }
      return known.has(dc) ? { hit: { name: dc, props, slots: props.filter((p) => typeof p[1] === "string") }, codeName: null } : { hit: null, codeName: dc };
    }
    const fk = Object.keys(e).find((k) => k.indexOf("__reactFiber$") === 0);
    if (!fk) return { hit: null, codeName: null };
    const composites = [];
    let cur = getK(e, fk);
    for (let p = getK(cur, "return"), n = 0; p && getK(p, "child") === cur && !getK(cur, "sibling") && n < 50; cur = p, p = getK(p, "return"), n++) {
      const tag = getK(p, "tag");
      if (tag === 3 || tag === 5 || tag === 6 || tag === 26 || tag === 27) break;
      if (tag === 0 || tag === 1 || tag === 11 || tag === 14 || tag === 15) composites.push(p);
    }
    let outer = null;
    for (const f of composites.reverse()) {
      const name = nameOf(getK(f, "type"), 0);
      if (!name) continue;
      if (outer === null) outer = name;
      if (known.has(name)) {
        const mp = getK(f, "memoizedProps");
        return { hit: { name, props: plainProps(mp), slots: slotProps(mp) }, codeName: null };
      }
    }
    return { hit: null, codeName: outer };
  };
  let hiddenHere = null;
  const hiddenFields = () => {
    if (hiddenHere) return hiddenHere;
    const out = [];
    const look = (root2) => {
      for (const f of Array.from(root2.querySelectorAll("*"))) {
        if (f.shadowRoot) look(f.shadowRoot);
        if (!/^(input|textarea)$/i.test(f.tagName) || !f.value) continue;
        const drawn = dt.asDrawn(f, f.value, getComputedStyle2(f));
        if (drawn !== f.value) out.push({ field: f, secret: f.value, drawn });
      }
    };
    look(document);
    const whole = /* @__PURE__ */ new Map();
    for (const m of masks) {
      out.push({ field: m.of, secret: m.secret.trim(), drawn: Array.from(m.drawn).slice(0, Array.from(m.secret.trim()).length).join("") });
      for (let e = m.of; e && !/^(none|)$/.test(getComputedStyle2(e).getPropertyValue("-webkit-text-security").trim()); e = e.parentElement) {
        const w = whole.get(e) || { field: e, secret: "", drawn: "" };
        whole.set(e, { field: e, secret: w.secret + m.secret, drawn: w.drawn + m.drawn });
      }
    }
    for (const w of whole.values()) if (w.secret.length <= 500) out.push(w);
    return hiddenHere = out.sort((x, y) => y.secret.length - x.secret.length);
  };
  const unhide = (e) => {
    const inside = (h) => dt.within(h.field, e);
    const hidden = hiddenFields().filter((h) => h.secret.length > 3 || inside(h));
    if (!hidden.length) return (v) => v;
    const own = hidden.filter(inside), types = new Set(hidden.map((h) => h.field.type || ""));
    const shows2 = own.some((h) => h.field.tagName.toLowerCase() === "textarea") ? "" : collapse(dt.shownText(e));
    return (v, name) => {
      if (name === "type" && types.has(v)) return v;
      const whole = hidden.find((h) => h.secret === v);
      if (whole) return whole.drawn;
      if (v.trim() && shows2.includes(collapse(v).trim())) return v;
      return hidden.reduce((s, h) => h.secret.length <= 3 ? s : own.includes(h) ? s.split(h.secret).join(h.drawn) : s.split(h.secret).reduce((left, right) => left + (/[\p{L}\p{N}]$/u.test(left) || /^[\p{L}\p{N}]/u.test(right) ? h.secret : h.drawn) + right), v);
    };
  };
  const shownHit = (e, hit) => {
    const clean = unhide(e);
    return {
      name: hit.name,
      props: hit.props.map(([k, v]) => {
        const s = String(v), c = typeof v === "boolean" ? s : clean(s, k);
        return [k, c === s ? v : c];
      }),
      text: clean(childrenText(e)),
      slots: hit.slots.map(([k, v]) => [k, clean(v)])
    };
  };
  const childrenText = (e) => collapse(dt.shownText(e)).trim();
  const rootEl = input.root ? document.querySelector(input.root) : document.body;
  const htmlPath = pathOf(document.documentElement);
  const bodyPath = document.body ? pathOf(document.body) : null;
  const de = document.documentElement;
  const doc = { w: r23(Math.max(de.scrollWidth, de.clientWidth)), h: r23(Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight)) };
  if (!rootEl) return { root: null, missing: input.root ? "no element matches " + input.root : "the document has no <body>", doc, elements: 0, skipped, htmlPath, bodyPath };
  if (input.root && !dt.visible(rootEl, { sized: true })) return { root: null, missing: input.root + " matches an element that is not visible (no box, display none, or visibility hidden)", doc, elements: 0, skipped, htmlPath, bodyPath };
  const rootBox = input.root ? pageRect(rootEl.getBoundingClientRect()) : { x: 0, y: 0, w: doc.w, h: doc.h };
  const listBox = (e) => e.tagName.toLowerCase() === "select" && (e.multiple === true || (e.size ?? 0) > 1);
  const listBoxOf = (e) => {
    const s = e.closest("select");
    return s && listBox(s) ? s : null;
  };
  const groupLabel = (e, cs, into) => {
    const text = dt.asDrawn(e, (e.getAttribute("label") || "").replace(/\s+/g, " ").trim(), cs);
    if (!text) return;
    const r = e.getBoundingClientRect(), first = Array.from(e.children).find((c) => c.getClientRects().length > 0);
    const side = (p) => (parseFloat(cs.getPropertyValue(`border-${p}-width`)) || 0) + (parseFloat(cs.getPropertyValue("padding-" + p)) || 0);
    const top = r.top + side("top"), left = r.left + side("left") + 2, right = r.right - side("right") - 2;
    const h = (first ? first.getBoundingClientRect().top : r.bottom - side("bottom")) - top - 1, ctx = document.createElement("canvas").getContext("2d");
    if (!(h > 1) || !ctx) return;
    ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => cs.getPropertyValue(p)).join(" ");
    const w = ctx.measureText(text).width, align = cs.getPropertyValue("text-align").trim(), rtl = cs.getPropertyValue("direction").trim() === "rtl";
    const x = w >= right - left ? rtl ? right - w : left : /center/.test(align) ? (left + right - w) / 2 : /right/.test(align) || (align === "end" ? !rtl : !/left/.test(align) && rtl) ? right - w : left;
    count++;
    if (count > input.maxElements) return;
    const shade = cs.getPropertyValue("text-shadow").trim();
    into.push({ kind: "run", text, rect: { x: r23(x + scrollX), y: r23(top + scrollY), w: r23(w), h: r23(h) }, lines: 1, unwrapped: true, .../^(none|)$/.test(shade) ? {} : { textShadow: shade } });
  };
  const gradientsOf = (e, cs) => {
    const get = (p) => cs.getPropertyValue(p).trim(), image = get("background-image"), k = sizes.of(e), sides2 = ["top", "right", "bottom", "left"];
    if (!/gradient\(/.test(image)) return void 0;
    const scaled = k === 1 ? image : listOf(image).map((l) => /^url\(/.test(l) ? l : l.replace(/-?[\d.]+(?:e-?\d+)?(?=px)/g, (n) => String(Math.round(Number(n) * k * 1e3) / 1e3))).join(", ");
    const see = sides2.some((s) => parseFloat(get(`border-${s}-width`)) > 0 && (get(`border-${s}-style`) !== "solid" || /^rgba\(|\//.test(get(`border-${s}-color`))));
    return {
      image: scaled,
      size: get("background-size"),
      repeat: get("background-repeat"),
      position: get("background-position"),
      origin: get("background-origin"),
      clip: get("background-clip") || get("-webkit-background-clip"),
      attachment: get("background-attachment"),
      blend: get("background-blend-mode"),
      border: sides2.map((s) => px(cs, `border-${s}-width`)),
      padding: sides2.map((s) => px(cs, "padding-" + s)),
      ...see ? { seeThrough: true } : {}
    };
  };
  const shadeOf2 = (e, own, nodes) => {
    const seen = /* @__PURE__ */ new Map(), get = (s) => s.getPropertyValue("text-shadow").trim() || "none";
    const add = (v, by) => {
      seen.set(v === "none" ? v : v + "|" + by, { v, by });
    };
    const read2 = (n, s, around) => {
      if (n.nodeType === 3) {
        if ((n.nodeValue || "").trim() && s.getPropertyValue("visibility").trim() !== "hidden") add(get(s), r23(around));
        return;
      }
      if (n.nodeType !== 1) return;
      const by = getComputedStyle2(n), part = by.getPropertyValue("display").trim() === "contents" ? 1 : parseFloat(by.getPropertyValue("opacity")) || 1;
      if (!fades(by)) for (const c of inner(n)) read2(c, by, around * part);
    };
    for (const n of nodes) read2(n, own, 1);
    for (const rule of ["::first-letter", "::first-line"]) {
      const v = getComputedStyle2(e, rule).getPropertyValue("text-shadow").trim();
      if (v && v !== get(own)) add(v, 1);
    }
    const [one] = seen.values();
    return seen.size > 1 ? { textShadow: null } : one && one.v !== "none" ? { textShadow: one.v, ...one.by < 1 ? { textFade: one.by } : {} } : {};
  };
  const oddPicture = (image) => listOf(image).some((l) => !/^(none|)$|^url\(|gradient\(/.test(l));
  const element = (e, cs) => {
    const tag = e.tagName.toLowerCase();
    const get = (p) => cs.getPropertyValue(p).trim();
    const alignment = (p) => get(p).replace(/\bflow-(start|end)$/, "flex-$1");
    const display = get("display");
    const ov = get("overflow-x") + " " + get("overflow-y");
    let media = null;
    if (tag === "img" || tag === "svg" || tag === "canvas" || tag === "video" || tag === "iframe") media = tag;
    else if (tag === "embed" || tag === "object") media = "iframe";
    else if (tag === "input" && !TEXT_FIELD.test((e.type || "text").toLowerCase()) && !/^(button|submit|reset)$/.test((e.type || "").toLowerCase())) media = "control";
    else if (tag === "meter" || tag === "progress") media = "control";
    let control = null, ownLabel = false, arrow = "";
    if (tag === "input" || tag === "textarea" || tag === "select") {
      const c = dt.controlText(e), type = tag === "input" ? (e.type || "text").toLowerCase() : "";
      const own = type === "password" ? e.value ?? "" : c !== null && "text" in c ? c.text : "";
      const shows2 = dt.asDrawn(e, own, cs);
      ownLabel = /^(submit|reset)$/.test(type) && !e.hasAttribute("value") && own === "";
      const lines = tag === "textarea", hint = getComputedStyle2(e, "::placeholder"), of = (p) => hint.getPropertyValue(p).trim();
      const unwrapped = lines && (/^(pre|nowrap)$/.test(get("white-space")) || get("text-wrap-mode") === "nowrap" || (e.getAttribute("wrap") ?? "").toLowerCase() === "off") ? { unwrapped: true } : {};
      if (shows2.trim()) {
        if (!transparent(get("color"))) control = { text: /^(button|submit|reset)$/.test(type) && !dt.whiteSpace(cs).spaces ? collapse(shows2) : shows2, placeholder: false, multiline: lines, ...unwrapped };
      } else if (own === "" && !ownLabel && (e.getAttribute("placeholder") || "").trim() && !transparent(of("color")) && parseFloat(of("opacity")) !== 0 && of("visibility") !== "hidden") {
        const faded = parseFloat(of("opacity")), shade = of("text-shadow");
        control = {
          text: dt.asDrawn(e, lines ? e.getAttribute("placeholder") || "" : (e.getAttribute("placeholder") || "").replace(/[\r\n]+/g, ""), hint),
          placeholder: true,
          multiline: lines,
          ...unwrapped,
          hint: { size: parseFloat(of("font-size")), letterSpacing: parseFloat(of("letter-spacing")) || 0, transform: of("text-transform"), opacity: Number.isFinite(faded) ? faded : 1, family: of("font-family"), .../^(none|)$/.test(shade) ? {} : { textShadow: shade } }
        };
      }
      if (tag === "select" && !listBox(e) && get("appearance") !== "none") {
        const r = e.getBoundingClientRect(), sides2 = ["top", "right", "bottom", "left"];
        arrow = [r23(r.width), r23(r.height), e.currentCSSZoom || 1, ...["appearance", "direction", "writing-mode", "font-size", "background-color", "background-image", "transform"].map(get), ...sides2.flatMap((s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`, `padding-${s}`].map(get))].join("|");
      }
      if (tag === "textarea" && get("resize") !== "none") {
        const r = e.getBoundingClientRect();
        arrow = ["resize", r23(r.width % 1), r23(r.height % 1), Math.min(60, Math.floor(r.width)), Math.min(60, Math.floor(r.height)), e.currentCSSZoom || 1, ...["resize", "direction", "color-scheme", "transform"].map(get), ...["top", "right", "bottom", "left"].map((s) => get(`border-${s}-width`))].join("|");
      }
    } else if (tag === "option" && listBoxOf(e)) {
      const label = dt.asDrawn(e, e.label ?? e.text ?? "", cs);
      if (label.trim()) control = { text: label, placeholder: false, multiline: false };
    }
    const dropped = [];
    if (drawsShadow(get("box-shadow"))) dropped.push("shadow");
    const bgImage = get("background-image");
    if (/gradient\(/.test(bgImage)) dropped.push("gradient");
    if (!media && (pseudoContent(e, "::before") || pseudoContent(e, "::after"))) dropped.push("pseudo-element");
    const scaled = dt.evenScale(cs);
    if (display !== "inline" && (scaled === null || scaled === 1) && ["transform", "scale", "rotate"].some((p) => !/^(none|)$/.test(get(p)))) dropped.push("transform");
    if (get("filter") !== "none" && get("filter") !== "" || get("backdrop-filter") !== "none" && get("backdrop-filter") !== "") dropped.push("filter");
    const above = e.parentElement ? getComputedStyle2(e.parentElement) : null, starts = (p) => !above || above.getPropertyValue(p).trim() !== get(p);
    if (!/^(none|)$/.test(get("text-shadow")) && starts("text-shadow")) dropped.push("text-shadow");
    if (parseFloat(get("-webkit-text-stroke-width")) > 0 && starts("-webkit-text-stroke-width")) dropped.push("text-stroke");
    if (!/^(none|)$/.test(get("clip-path")) || !/^(none|)$/.test(get("mask-image"))) dropped.push("clip-path");
    if (!/^(normal|)$/.test(get("mix-blend-mode"))) dropped.push("blend-mode");
    if (!/^(none|)$/.test(get("border-image-source"))) dropped.push("border-image");
    if (/overline/.test(get("text-decoration-line"))) dropped.push("overline");
    const edges2 = ["top", "right", "bottom", "left"].filter((s) => parseFloat(get(`border-${s}-width`)) > 0 && !/^(none|hidden)$/.test(get(`border-${s}-style`)) && !transparent(get(`border-${s}-color`)));
    const approximated = [
      .../^(input|textarea|select)$/.test(tag) && !media && /^(vertical|sideways)/.test(get("writing-mode")) ? ["writing-mode"] : [],
      ...edges2.some((s) => get(`border-${s}-style`) !== "solid") ? ["border-style"] : [],
      ...new Set(edges2.map((s) => get(`border-${s}-color`))).size > 1 ? ["border-colors"] : [],
      ...tag === "textarea" && parseFloat(get("text-indent")) !== 0 ? ["text-indent"] : [],
      ...tag === "fieldset" && edges2.length && Array.from(e.children).some((c) => c.tagName.toLowerCase() === "legend" && c.getClientRects().length > 0) ? ["fieldset-legend"] : []
    ];
    const boxShadow = get("box-shadow"), textShadow = get("text-shadow"), backgrounds = gradientsOf(e, cs);
    const z = parseInt(get("z-index"), 10);
    const lifted = parseFloat(get("opacity")) < 1 || get("isolation") === "isolate" || ["transform", "translate", "scale", "rotate", "filter", "backdrop-filter", "perspective", "clip-path", "mask-image"].some((p) => !/^(none|)$/.test(get(p))) || !/^(normal|)$/.test(get("mix-blend-mode")) || /transform|opacity|filter|perspective/.test(get("will-change")) || /paint|layout|strict|content/.test(get("contain"));
    const alt = tag === "img" ? (e.getAttribute("alt") || "").trim() : "";
    return {
      kind: "el",
      path: pathOf(e),
      tag,
      name: alt ? alt.slice(0, 60) : e.id ? tag + "#" + e.id.slice(0, 40) : tag,
      rect: pageRect(e.getBoundingClientRect()),
      display,
      position: get("position"),
      zIndex: Number.isFinite(z) ? z : 0,
      ...floats.has(e) ? { float: true } : {},
      ...lifted ? { lifted: true } : {},
      flexDirection: get("flex-direction"),
      flexWrap: get("flex-wrap"),
      justifyContent: alignment("justify-content"),
      alignItems: alignment("align-items"),
      alignSelf: alignment("align-self"),
      flexGrow: parseFloat(get("flex-grow")) || 0,
      order: parseInt(get("order"), 10) || 0,
      gridColumns: /grid/.test(display) ? tracks(get("grid-template-columns")) : [],
      gridRows: /grid/.test(display) ? tracks(get("grid-template-rows")) : [],
      gridPlaced: !/^auto( \/ auto)?$/.test(get("grid-column")) || !/^auto( \/ auto)?$/.test(get("grid-row")),
      rowGap: pxOrNull(get("row-gap")),
      columnGap: pxOrNull(get("column-gap")),
      clip: /hidden|clip|auto|scroll/.test(ov) && tag !== "html" && tag !== "body",
      objectFit: get("object-fit"),
      backgroundImages: backgroundsOf2(bgImage, get("background-size"), get("background-repeat")),
      ...drawsShadow(boxShadow) ? { boxShadow } : {},
      .../^(none|)$/.test(textShadow) ? {} : { textShadow },
      ...backgrounds ? { backgrounds } : {},
      ...listOf(boxShadow).some((v) => /\binset\b/.test(v) && drawsShadow(v)) && ["top", "right", "bottom", "left"].some((s) => parseFloat(get(`border-${s}-width`)) > 0) ? { insetBorder: ["top", "right", "bottom", "left"].map((s) => px(cs, `border-${s}-width`)) } : {},
      ...oddPicture(bgImage) ? { oddPicture: true } : {},
      fontStyle: get("font-style"),
      textAlign: get("text-align"),
      textDecoration: get("text-decoration-line"),
      direction: get("direction"),
      text: null,
      control,
      ...ownLabel ? { ownLabel: true } : {},
      ...arrow ? { arrow } : {},
      media,
      src: tag === "img" ? e.currentSrc || e.src || null : tag === "video" ? e.getAttribute("poster") : null,
      dropped,
      ...approximated.length ? { approximated } : {},
      children: []
    };
  };
  const skipsContent = (e) => {
    const s = getComputedStyle2(e);
    return s.getPropertyValue("content-visibility").trim() === "hidden" && s.getPropertyValue("display").trim() !== "inline";
  };
  const closed = (e) => e.tagName.toLowerCase() === "details" && e.open === false;
  const escaping = (box, from) => Array.from(from.children).flatMap((c) => {
    const s = getComputedStyle2(c);
    const d = s.getPropertyValue("display").trim();
    if (d === "none" || d !== "contents" && parseFloat(s.getPropertyValue("opacity")) === 0) return [];
    const pos = s.getPropertyValue("position").trim();
    let out = false;
    if (pos === "absolute") out = !!c.offsetParent && c.offsetParent !== box && !box.contains(c.offsetParent);
    else if (pos === "fixed") {
      out = true;
      for (let p = c.parentElement; p; p = p === box ? null : p.parentElement) if (getComputedStyle2(p).getPropertyValue("transform").trim() !== "none") out = false;
    }
    if (!out && skipsContent(c)) return [];
    if (!out && closed(c)) return escaping(box, { children: Array.from(c.children).filter((x) => x.tagName.toLowerCase() === "summary").slice(0, 1) });
    return out ? [c] : [...escaping(box, c), ...c.shadowRoot ? escaping(box, c.shadowRoot) : []];
  });
  const cutAfter = (e) => {
    const s = getComputedStyle2(e);
    const clamp2 = parseInt(s.getPropertyValue("-webkit-line-clamp"), 10);
    if (clamp2 > 0 && s.getPropertyValue("overflow-y").trim() !== "visible" && e.scrollHeight > e.clientHeight + 1) return clamp2;
    return s.getPropertyValue("text-overflow").trim() === "ellipsis" && s.getPropertyValue("overflow-x").trim() !== "visible" && e.scrollWidth > e.clientWidth ? 1 : null;
  };
  const px = (s, p) => parseFloat(s.getPropertyValue(p)) || 0;
  const SYMBOLS = { disc: "\u2022", circle: "\u25E6", square: "\u25AA", "disclosure-closed": "\u25B8", "disclosure-open": "\u25BE" };
  const ordinal = (e) => {
    const list = e.parentElement;
    if (!list) return 1;
    const items = Array.from(list.children).filter((c) => getComputedStyle2(c).getPropertyValue("display").trim().indexOf("list-item") >= 0);
    const whole = (v) => {
      const n2 = parseInt(v || "", 10);
      return Number.isFinite(n2) ? n2 : null;
    };
    const down = list.hasAttribute("reversed");
    let n = whole(list.getAttribute("start")) ?? (down ? items.length : 1);
    for (const it of items) {
      n = whole(it.getAttribute("value")) ?? n;
      if (it === e) return n;
      n += down ? -1 : 1;
    }
    return n;
  };
  const letters = (n) => {
    let out = "";
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + (k - 1) % 26) + out;
    return out;
  };
  const roman = (n) => {
    const table = [[1e3, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
    let out = "", k = n;
    for (const [v, r] of table) while (k >= v) {
      out += r;
      k -= v;
    }
    return out;
  };
  const markerOf = (e, cs) => {
    if (cs.getPropertyValue("display").trim().indexOf("list-item") < 0) return null;
    const content = getComputedStyle2(e, "::marker").getPropertyValue("content").trim();
    if (content === "none") return null;
    const quoted = (v) => {
      const m = /^"((?:[^"\\]|\\.)*)"$/.exec(v);
      return m ? (m[1] || "").replace(/\\(.)/g, "$1") : null;
    };
    if (content !== "" && content !== "normal") {
      const t2 = quoted(content);
      return t2 === null ? "unknown" : t2.trim() ? { text: t2, symbol: false } : null;
    }
    if (cs.getPropertyValue("list-style-image").trim() !== "none") return "unknown";
    const type = cs.getPropertyValue("list-style-type").trim();
    if (type === "none") return null;
    const own = quoted(type);
    if (own !== null) return own.trim() ? { text: own, symbol: false } : null;
    const symbol = SYMBOLS[type];
    if (symbol) return { text: symbol, symbol: true };
    const n = ordinal(e);
    const t = type === "decimal" ? String(n) : type === "decimal-leading-zero" ? (n < 0 ? "-" : "") + (Math.abs(n) < 10 ? "0" : "") + Math.abs(n) : /^(lower|upper)-(alpha|latin)$/.test(type) ? n > 0 ? letters(n) : String(n) : /^(lower|upper)-roman$/.test(type) ? n > 0 && n < 4e3 ? roman(n) : String(n) : null;
    return t === null ? "unknown" : { text: (type.indexOf("upper") === 0 ? t.toUpperCase() : t) + ". ", symbol: false };
  };
  const firstLine2 = (n) => {
    if (n.nodeType === 3) {
      if (!(n.nodeValue || "").trim()) return null;
      const range = document.createRange();
      range.selectNodeContents(n);
      return Array.from(range.getClientRects()).find((r) => r.width > 0 && r.height > 0) || null;
    }
    for (const c of Array.from(n.childNodes)) {
      const r = firstLine2(c);
      if (r) return r;
    }
    return null;
  };
  const beforeLine = (e, s, on, left, right) => {
    const { align } = sideOf(s), rtl = s.getPropertyValue("direction").trim() === "rtl", range = document.createRange();
    let l = on.left, r = on.right;
    const read2 = (n) => {
      if (n.nodeType !== 3 && n.nodeType !== 1) return;
      const own = n.nodeType === 1 ? getComputedStyle2(n) : null;
      if (own && !/^(inline|contents)$/.test(own.getPropertyValue("display").trim())) return;
      if (n.nodeType === 3) range.selectNodeContents(n);
      for (const q of Array.from(n.nodeType === 1 ? n.getClientRects() : range.getClientRects())) if (q.width > 0 && Math.min(q.bottom, on.bottom) - Math.max(q.top, on.top) > Math.min(q.height, on.height) / 2) {
        l = Math.min(l, q.left);
        r = Math.max(r, q.right);
      }
      if (own) for (const c of inner(n)) read2(c);
    };
    for (const c of inner(e)) read2(c);
    const room = align === "center" ? 2 * (rtl ? right - r : l - left) - (right - left - (r - l)) : align === (rtl ? "left" : "right") ? 0 : rtl ? right - r : l - left;
    return Math.max(0, room);
  };
  const marker = (e, cs, el, into) => {
    const m = markerOf(e, cs);
    if (m === null) return;
    const ctx = m === "unknown" ? null : document.createElement("canvas").getContext("2d");
    if (m === "unknown" || !ctx) {
      el.dropped.push("list-marker");
      return;
    }
    const ms = getComputedStyle2(e, "::marker");
    const styled = ["font-size", "font-weight", "font-style", "font-family"].some((p) => ms.getPropertyValue(p).trim() !== "" && ms.getPropertyValue(p) !== cs.getPropertyValue(p));
    if (styled) el.dropped.push("marker-style");
    const size = px(cs, "font-size");
    ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => cs.getPropertyValue(p)).join(" ");
    const w = ctx.measureText(m.text).width, glyphs = ctx.measureText(m.text.trim()).width;
    const r = e.getBoundingClientRect();
    const beside = takingAll(), cap = Array.from(caps.values()).find((c) => dt.within(c.from.node, e) && c.taking.holder === holderOf2(e)), after = document.createRange();
    let past = false;
    const lineAfter = (n) => {
      if (!cap) return null;
      if (n === cap.to.node) {
        past = true;
        after.setStart(n, cap.to.offset);
        after.setEnd(n, (n.nodeValue || "").length);
        return Array.from(after.getClientRects()).find((r3) => r3.width > 0 && r3.height > 0) ?? null;
      }
      if (n.nodeType === 3) return past ? firstLine2(n) : null;
      for (const c of inner(n)) {
        const r3 = lineAfter(c);
        if (r3) return r3;
      }
      return null;
    };
    const first = firstLine2(e), next = lineAfter(e);
    if (cap) {
      after.setStart(cap.from.node, cap.from.offset);
      after.setEnd(cap.from.node, cap.from.offset + 1);
    }
    const letter = cap ? after.getClientRects()[0] : void 0;
    const high = size * 1.15, top = r.top + px(cs, "border-top-width") + px(cs, "padding-top") + ((parseFloat(cs.getPropertyValue("line-height")) || high) - high) / 2;
    const line = first && letter && Math.abs(first.top - letter.top) < 0.5 && Math.abs(first.left - letter.left) < 0.5 ? next ?? { ...first, left: letter.left, right: letter.right, top, height: high, bottom: top + high } : first;
    let left = r.left + px(cs, "border-left-width") + px(cs, "padding-left"), right = r.right - px(cs, "border-right-width") - px(cs, "padding-right");
    if (line) for (const f of beside) {
      if (f.top >= line.bottom + scrollY || f.bottom <= line.top + scrollY || f.shape || !f.known || f.holder !== holderOf2(e) || dt.within(f.of, e)) continue;
      if (f.side === "left" && f.right - scrollX <= line.left + 1) left = Math.max(left, f.right - scrollX);
      else if (f.side === "right" && f.left - scrollX >= line.right - 1) right = Math.min(right, f.left - scrollX);
    }
    const rtl = cs.getPropertyValue("direction").trim() === "rtl";
    const inside = cs.getPropertyValue("list-style-position").trim() === "inside";
    const off = m.symbol ? size * 0.45 + 7.75 + glyphs / 2 : w;
    const { align } = sideOf(cs), flush = align === (rtl ? "left" : "right") || !/^0(px|%)?$|^$/.test(cs.getPropertyValue("text-indent").trim()), into0 = inside && line && (align === "center" || flush) ? { l: line.left, r: line.right, by: flush ? m.symbol ? size * 1.375 : w : beforeLine(e, cs, line, left, right) } : null;
    const x = into0 ? rtl ? into0.r + into0.by - glyphs : into0.l - into0.by : rtl ? inside ? right - glyphs : right + off - glyphs : inside ? left : left - off;
    const h = line ? line.height : size * 1.15;
    const y = line ? line.top : r.top + px(cs, "border-top-width") + px(cs, "padding-top");
    count++;
    if (count > input.maxElements) return;
    const shade = ms.getPropertyValue("text-shadow").trim();
    into.push({ kind: "run", text: m.text.trim(), rect: { x: r23(x + scrollX), y: r23(y + scrollY), w: r23(Math.max(1, glyphs)), h: r23(h) }, lines: 1, marker: { of: el.path, color: ms.getPropertyValue("color").trim(), ...styled ? { styled: true } : {} }, .../^(none|)$/.test(shade) ? {} : { textShadow: shade } });
  };
  const visit = (e, into) => {
    const tag = e.tagName.toLowerCase();
    if (NO_BOX.test(tag)) return;
    const cs = getComputedStyle2(e);
    const display = cs.getPropertyValue("display").trim();
    if (display === "none") {
      skip("display none");
      return;
    }
    if (display === "contents") {
      kids(e, into);
      return;
    }
    if (e.getClientRects().length === 0) {
      skip("no box");
      return;
    }
    const vis = cs.getPropertyValue("visibility").trim();
    if (vis === "hidden" || vis === "collapse") {
      skip("visibility hidden");
      return;
    }
    if (parseFloat(cs.getPropertyValue("opacity")) === 0) {
      skip("opacity 0");
      return;
    }
    const r = pageRect(e.getBoundingClientRect());
    if (r.x >= rootBox.x + rootBox.w || r.y >= rootBox.y + rootBox.h || r.x + r.w <= rootBox.x || r.y + r.h <= rootBox.y) {
      if (r.w > 0 && r.h > 0) {
        skip("outside the captured area");
        return;
      }
    }
    const list = tag === "option" || tag === "optgroup" ? listBoxOf(e) : null;
    if (list) {
      const b = pageRect(list.getBoundingClientRect()), k = sizes.of(list), top = b.y + list.clientTop * k, left = b.x + list.clientLeft * k;
      if (r.y + r.h <= top + 0.5 || r.y >= top + list.clientHeight * k - 0.5 || r.x + r.w <= left || r.x >= left + list.clientWidth * k) {
        skip("scrolled out of a list box");
        return;
      }
    }
    const cutsOff = (axis) => display !== "inline" && tag !== "body" && cs.getPropertyValue("overflow-" + axis).trim() !== "visible";
    if (e.childNodes.length > 0 && (r.h <= 0.5 && cutsOff("y") || r.w <= 0.5 && cutsOff("x"))) {
      skip("collapsed");
      for (const c of [...escaping(e, e), ...e.shadowRoot ? escaping(e, e.shadowRoot) : []]) visit(c, into);
      return;
    }
    count++;
    if (count > input.maxElements) return;
    const el = element(e, cs);
    if (input.identity) {
      const id = identityOf(e);
      if (id.hit) {
        el.component = shownHit(e, id.hit);
        takingAll();
        const letters2 = Array.from(caps.values()).flatMap((c) => c.taking.drawn && dt.within(c.taking.of, e) ? [{ of: c.taking.of, ...c.taking.drawn }] : []);
        const inside = Array.from(floats).filter((f) => f !== e && dt.within(f, e)).map((f) => {
          const q = pageRect(f.getBoundingClientRect());
          return { of: f, left: q.x, top: q.y, right: q.x + q.w, bottom: q.y + q.h };
        });
        const out = [...letters2, ...inside].map((q) => {
          let { left, top, right, bottom } = q;
          for (let b = q.of; b; b = b === e ? null : dt.parent(b)) {
            const bs = getComputedStyle2(b), cuts = (axis) => bs.getPropertyValue("overflow-" + axis).trim() !== "visible", at = b.getBoundingClientRect();
            if (cuts("x")) {
              left = Math.max(left, at.left + scrollX);
              right = Math.min(right, at.right + scrollX);
            }
            if (cuts("y")) {
              top = Math.max(top, at.top + scrollY);
              bottom = Math.min(bottom, at.bottom + scrollY);
            }
          }
          return { x: r23(left), y: r23(top), w: r23(right - left), h: r23(bottom - top) };
        }).filter((q) => q.w > 0 && q.h > 0).filter((q) => q.y + q.h > r.y + r.h + 0.5 || q.x < r.x - 0.5 || q.x + q.w > r.x + r.w + 0.5);
        if (out.length) el.sticking = out;
      } else if (id.codeName) el.codeName = id.codeName;
    }
    if (list && tag === "optgroup" && !el.component) groupLabel(e, cs, el.children);
    if (!el.media && !el.component && (flatElsewhere(e) || closed(e) || skipsContent(e))) {
      if (!el.control) kids(e, el.children);
    } else if (!el.media && !el.component) {
      const nodes = Array.from(e.childNodes);
      const inlineOnly = Array.from(e.children).every(isInline);
      const start = !el.control && inlineOnly ? startOf(nodes, cs, null) : null;
      const drawn = !el.control && inlineOnly && (!visible(cs) || hidesSome(e)) ? start ? drawnText(nodes, cs, start, null) : "" : null;
      const shown = el.control ? "" : drawn ?? dt.shownText(e);
      if (!el.control && shown && inlineOnly) {
        const box = rangeBox(nodes, cs, start), cutAt = cutAfter(e);
        const indent = start ? indentOf(e, nodes, cs, start, false) : void 0, beside = box && start && cutAt === null ? besideFloats(e, nodes, cs, start, null, false, indent) : null, only = beside && beside.parts.length === 1 ? beside.parts[0] : void 0;
        if (box && beside && (beside.parts.length > 1 || only?.letter)) {
          for (const part of beside.parts) addRun(e, cs, nodes, part, false, el.children, 0, true);
        } else if (box) {
          const said = indent && leadOf(indent);
          const tabbed = beside && start && (e.textContent || "").includes("	") ? drawnText(nodes, cs, start, null, true) : null;
          const wrapped = softWraps(nodes, cs, start), { rect, room, fit } = wrapped && box.lines > 1 && cutAt === null ? roomed(e, nodes, cs, start, null, box.rect, null, only?.room, indent?.inText ? indent.by + indent.lead : 0) : { rect: box.rect, room: box.lines === 1 && cutAt === null ? besideFloat(cs, box.rect, only?.room) : null, fit: void 0 };
          const paints2 = inlineBoxes(nodes).filter((q) => cutAt === null || q.rect.x < r.x + r.w && q.rect.y + q.rect.h / 2 < r.y + r.h).map((q) => cutAt === null ? q : { ...q, rect: { ...q.rect, w: r23(Math.min(q.rect.w, r.x + r.w - q.rect.x)) } });
          el.text = { rect, lines: box.lines, ...shadeOf2(e, cs, nodes), ...wrapped ? {} : { unwrapped: true }, ...room ? { room } : {}, ...fit ? { fit } : {}, ...paints2.length ? { paints: paints2 } : {}, ...spacedBy(stylesOf(e, nodes, cs, drawn === null ? null : start, null, tabbed ?? shown, said && { lead: said.lead, by: said.indent }), said?.indent ?? 0), ...drawn !== null || tabbed !== null && tabbed !== shown ? { drawn: tabbed ?? shown } : {}, ...cutAt !== null ? { cut: cutAt } : {}, ...beside?.unsure ? { unsure: true } : {}, ...beside?.over || only?.over ? { over: true } : {} };
        }
      } else if (!el.control) kids(e, el.children);
    }
    if (!(r.w > 0.5 && r.h > 0.5) && !el.children.length && !el.text) {
      skip("zero size");
      count--;
      return;
    }
    const over = cs.getPropertyValue("list-style-position").trim() === "inside";
    if (over) into.push(el);
    if (!el.media && !el.component) marker(e, cs, el, into);
    if (!over) into.push(el);
  };
  const wrapsUnder = (nodes, style, beside, rtl) => {
    if (!beside) return { starts: false, back: null };
    const range = document.createRange();
    let first = null, line = null, back = null, starts = false;
    const read2 = (n, s) => {
      if (n.nodeType === 1) {
        const own = getComputedStyle2(n);
        return inner(n).some((c2) => read2(c2, own));
      }
      if (n.nodeType !== 3) return false;
      range.selectNodeContents(n);
      const boxes = Array.from(range.getClientRects());
      if (!boxes.length) return false;
      const v = n.nodeValue || "", { spaces } = dt.whiteSpace(s), ink = [];
      for (let i = 0; i < v.length; i++) if ((v[i] || "").trim() || spaces && SPACE2.test(v[i] || "")) ink.push(i);
      const drawn = (k) => {
        for (let j = k; j < ink.length; j++) {
          const offset = ink[j] || 0;
          range.setStart(n, offset);
          range.setEnd(n, offset + 1);
          const r = range.getClientRects()[0];
          if (r && r.width > 0) return { k: j, offset, r };
        }
        return null;
      };
      let c = drawn(0);
      if (!c) return false;
      if (!first) {
        first = line = c.r;
        if (first.bottom <= beside.top || first.top >= beside.bottom || (rtl ? beside.left < first.right - 1 : beside.right > first.left + 1)) return true;
        starts = true;
      }
      const edge = first;
      const below = (r) => !line || r.top >= line.top + line.height / 2;
      const tall = c.r.height + 0.5;
      const level = boxes.every((r, i) => r.height <= tall && r.top >= (boxes[i - 1] || r).top);
      let start = c.k, length2 = 1;
      while (c) {
        if (below(c.r)) {
          line = c.r;
          if (rtl ? c.r.right > edge.right + 2 : c.r.left < edge.left - 2) {
            back = { node: n, offset: c.offset };
            return true;
          }
          length2 = Math.max(1, c.k - start);
          start = c.k;
        }
        if (!level) {
          c = drawn(c.k + 1);
          continue;
        }
        const isPast = (k) => {
          const d = drawn(k);
          return !d || below(d.r);
        };
        let on = c.k, past = Math.min(ink.length, Math.max(c.k + 1, start + length2));
        if (isPast(past)) for (let step = 1; past - step > on; step *= 2) {
          if (!isPast(past - step)) {
            on = past - step;
            break;
          }
          past -= step;
        }
        else {
          on = past;
          let step = 1;
          while (!isPast(on + step)) {
            on += step;
            step *= 2;
          }
          past = Math.min(ink.length, on + step);
        }
        while (past - on > 1) {
          const mid = on + past >> 1;
          if (isPast(mid)) past = mid;
          else on = mid;
        }
        c = drawn(past);
      }
      return false;
    };
    nodes.some((n) => read2(n, style));
    return { starts, back };
  };
  const MAX_WORDS = 2e4;
  const filled = (nodes, style, start, to, partly, indent = 0) => {
    const range = document.createRange(), rtl = style.getPropertyValue("direction").trim() === "rtl";
    let on = !start, words = 0, spaced = true, ended = false, less = Infinity, right = -Infinity;
    let line = null;
    let before = null, pad = 0;
    let space = (parseFloat(style.getPropertyValue("font-size")) || 16) / 3, gap = 1;
    const spread = sideOf(style).justify, dash = /\/(?![\d.,:;!?)\]}"'\u2019/\-\u0590-\u08ff]|$)|-(?![\d.,:;!?)\]}"'\u2019/\-]|$)|[\u2010\u2012-\u2014\u2026!?|}](?![.,:;!?)\]}"'\u2019/\-|]|$)|[\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]|\S(?=[\u2014\\])/;
    const partsAt = (word, i) => word.slice(i - 1).search(dash) === 0;
    let most = 0, least = Infinity, before0 = 0, sure = !/^(vertical|sideways)/.test(style.getPropertyValue("writing-mode").trim()), loose = 0, tail = 0, opens = 0, again = 0, rows = 0, front = 0, starts = 0, upTo = null;
    let blankIn = style;
    const pen = spread ? document.createElement("canvas").getContext("2d") : null;
    const plain2 = (s) => {
      if (!pen) return space;
      pen.font = [s.getPropertyValue("font-style"), s.getPropertyValue("font-weight"), s.getPropertyValue("font-size"), s.getPropertyValue("font-family")].join(" ");
      return pen.measureText(" ").width + px(s, "letter-spacing") + px(s, "word-spacing");
    };
    const { align } = sideOf(style), whole = nodes.map((n) => n.textContent || "").join("").trim();
    const widthOf = (q) => q.r - q.l - loose + (ended ? 0 : indent) + front;
    const flat = sure;
    let parts0 = 0;
    let chars = 0;
    const list = [];
    let row = null, above = null;
    const takes = (q, w, sides2 = 0) => {
      least = Math.min(least, w + sides2);
      if (q && (!q[2] || w < q[2])) {
        q[2] = w;
        if (sides2 > 0.1) q[4] = r23(sides2);
        else if (q.length > 4) q.length = 4;
      }
    };
    const begins = (at, over = 0) => {
      above = row;
      row = [at, 0, 0, over];
      list.push(row);
    };
    const ends = (w) => {
      most = Math.max(most, w);
      if (row) row[1] = Math.max(row[1], w);
    };
    const wordEnds = () => {
      if (before !== null && line) less = Math.min(less, before + line.r - line.l + pad);
      if (upTo !== null && line) takes(above, upTo + line.r - line.l + before0, tail + rows);
      before = upTo = null;
    };
    const lineEnds = () => {
      wordEnds();
      if (line) ends(widthOf(line));
      line = above = row = null;
      ended = true;
      spaced = true;
      pad = loose = tail = opens = 0;
    };
    const read2 = (n, s, shown) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", { breaks, spaces } = dt.whiteSpace(s), inked = shown && visible(s), parts = !/^pre$|nowrap/.test(s.getPropertyValue("white-space").trim());
        if (spaces) sure = false;
        const from = start && n === start.node ? start.offset : 0, end = to && n === to.node ? to.offset : v.length;
        if (start && n === start.node) on = true;
        if (!on) return false;
        for (const m of v.slice(from, end).matchAll(/[ \t\n\r\f]+|[^ \t\n\r\f]+/g)) {
          const at = from + (m.index || 0);
          if (/^[ \t\n\r\f]/.test(m[0])) {
            if (breaks && m[0].includes("\n")) lineEnds();
            else if (parts) {
              wordEnds();
              spaced = true;
              gap = spaces ? m[0].length : 1;
              blankIn = s;
            }
            continue;
          }
          if (++words > MAX_WORDS) return true;
          const first = chars;
          if (inked) chars += m[0].length;
          range.setStart(n, at);
          range.setEnd(n, at + m[0].length);
          const rects = Array.from(range.getClientRects()).filter((r3) => r3.width > 0), r = rects[0], last = rects[rects.length - 1];
          if (!r || !last) continue;
          for (const k of rects) right = Math.max(right, k.right);
          const next = line !== null && r.top >= (line.top + line.bottom) / 2 && (rtl ? r.right > line.l + 0.5 : r.left < line.r - 0.5);
          if (line && !next) {
            const between2 = r.left >= line.r ? r.left - line.r : line.l - r.right;
            if (spaced && between2 - tail - opens > 0) space = (between2 - tail - opens) / gap;
            if (spaced && spread) loose += Math.max(0, between2 - tail - opens - plain2(blankIn) * gap);
            if (spaced) pad = 0;
            line = { ...line, l: Math.min(line.l, r.left), r: Math.max(line.r, r.right) };
          } else {
            before = line && spaced && (ended || !partly) ? line.r - line.l + pad + space * gap + (ended ? 0 : indent) : null;
            if (line) {
              const wide = widthOf(line) + tail;
              ends(wide - tail);
              range.setEnd(n, at + ((m[0].codePointAt(0) ?? 0) > 65535 ? 2 : 1));
              begins(first, spaced ? wide + (spread ? plain2(blankIn) : space) * gap + (range.getClientRects()[0]?.width ?? 0) : 0);
              const cut2 = (m[0].search(dash) + 1) % m[0].length;
              upTo = spaced ? wide + (spread ? plain2(blankIn) : space) * gap : null;
              if (upTo !== null && cut2 > 0) {
                range.setEnd(n, at + cut2);
                const w = upTo + (range.getClientRects()[0]?.width ?? 0);
                takes(above, w + opens);
                upTo = null;
              }
              loose = -opens;
              before0 = opens;
              rows = again;
              front = starts;
            } else {
              if (ended) loose = -opens;
              front = starts;
              begins(first);
            }
            if (line) ended = true;
            if (spaced) pad = 0;
            line = { l: r.left, r: r.right, top: r.top, bottom: r.bottom };
          }
          if (rects.length > 1 && last.top >= (r.top + r.bottom) / 2) {
            upTo = null;
            if (!/[-\u2010-\u2014/\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef\u00ad]|\p{Extended_Pictographic}/u.test(m[0]) && style.getPropertyValue("hyphens").trim() !== "auto") parts0 = parts0 > 0 ? Math.min(parts0, rects.reduce((w, k) => w + k.width, 0)) : rects.reduce((w, k) => w + k.width, 0);
            let top = r;
            if (m[0].length > 200) {
              sure = false;
              parts0 = 0.01;
            } else for (let i = 1, wide = 0; i < m[0].length; i++) {
              range.setStart(n, at + i);
              range.setEnd(n, at + i + 1);
              const q = Array.from(range.getClientRects()).filter((k) => k.width > 0).pop();
              if (!q || q.top < (top.top + top.bottom) / 2) continue;
              const row2 = rects.filter((k) => Math.abs(k.top - top.top) < top.height / 2), had = top === r && line ? line : { l: Math.min(...row2.map((k) => k.left)), r: 0 };
              wide = Math.max(...row2.map((k) => k.right)) - Math.min(had.l, ...row2.map((k) => k.left)) - (top === r ? loose - (ended ? 0 : indent) : 0);
              ends(wide);
              begins(first + (inked ? i : 0));
              let z = i + 1;
              if (partsAt(m[0], i)) while (z < m[0].length && !partsAt(m[0], z)) z++;
              range.setStart(n, at + i);
              range.setEnd(n, at + z);
              takes(above, wide + (range.getClientRects()[0]?.width ?? 0));
              top = q;
            }
            loose = 0;
          }
          tail = opens = 0;
          if (rects.length > 1) {
            before = null;
            ended = true;
            line = { l: last.left, r: last.right, top: last.top, bottom: last.bottom };
          }
          spaced = false;
        }
        return to !== null && n === to.node;
      }
      if (n.nodeType !== 1) return false;
      const e = n, own = getComputedStyle2(e);
      if (own.getPropertyValue("display").trim() === "none") return false;
      if (e.tagName.toLowerCase() === "br") {
        if (on) lineEnds();
        return false;
      }
      const all = align === "left" && !rtl && (e.textContent || "").trim() === whole;
      const each = !all && /clone/.test(own.getPropertyValue("box-decoration-break") + own.getPropertyValue("-webkit-box-decoration-break")) ? sidesOf(own, "left") + sidesOf(own, "right") : 0;
      opens += sidesOf(own, rtl ? "right" : "left");
      again += each;
      const front0 = starts;
      if (each) starts += sidesOf(own, rtl ? "right" : "left");
      const done2 = inner(e).some((c) => read2(c, own, shown && !fades(own)));
      again -= each;
      starts = front0;
      for (const side of ["left", "right"]) pad += px(own, "padding-" + side) + px(own, "margin-" + side) + px(own, "border-" + side + "-width");
      tail += sidesOf(own, rtl ? "left" : "right");
      return done2;
    };
    const done = nodes.some((n) => read2(n, style, true));
    if (!done || words <= MAX_WORDS) lineEnds();
    return { less, right, all: words <= MAX_WORDS, ...flat && words <= MAX_WORDS && most > 0 ? { fit: { w: r23(most), ...sure && least < Infinity ? { next: r23(least) } : {}, ...parts0 > 0 && parts0 < most - 0.5 ? { parted: true } : {}, lines: list.map(([at, w, next, over, sides2]) => [at, r23(w), r23(next), r23(over), ...sides2 ? [sides2] : []]), chars } } : {} };
  };
  const roomed = (e, nodes, style, start, to, rect, before, given, indent = 0) => {
    const lines = filled(nodes, style, start, to, before !== null, indent);
    const w = r23(lines.right + scrollX - rect.x);
    const drawn = dt.whiteSpace(style).spaces && lines.all && w > 0 && w < rect.w ? { ...rect, w } : rect;
    const fit = lines.fit ? { fit: lines.fit } : {};
    if (given) return { rect: drawn, room: given, ...fit };
    const room = roomOf(e, nodes, drawn, before);
    return room && lines.less > room.w - 0.5 ? { rect: drawn, room, ...fit } : { rect, ...fit };
  };
  const sideOf = (s) => {
    const a = s.getPropertyValue("text-align").trim(), rtl = s.getPropertyValue("direction").trim() === "rtl";
    if (/center/.test(a)) return { align: "center", justify: false };
    return { align: /right/.test(a) || (a === "end" ? !rtl : !/left/.test(a) && rtl) ? "right" : "left", justify: a === "justify" };
  };
  const besideFloat = (style, rect, room) => {
    const { align } = sideOf(style);
    if (!room?.float || align === "left") return null;
    const before = rect.x - room.x, after = room.x + room.w - rect.x - rect.w;
    return Math.abs(align === "center" ? before - after : after) <= 1.5 ? room : null;
  };
  const taken = /* @__PURE__ */ new Map();
  const marginBox = (el) => {
    const seen = taken.get(el);
    if (seen !== void 0) return seen;
    const o = el.getBoundingClientRect(), m = getComputedStyle2(el), at = (p) => m.getPropertyValue(p).trim();
    const moved = ["transform", "translate", "scale", "rotate"].some((p) => !/^(none|)$/.test(at(p))) || at("position") === "relative" && ["left", "right"].some((p) => px(m, p) !== 0);
    const box = el.getClientRects().length ? {
      left: o.left + scrollX - px(m, "margin-left"),
      right: o.right + scrollX + px(m, "margin-right"),
      top: o.top + scrollY - px(m, "margin-top"),
      bottom: o.bottom + scrollY + px(m, "margin-bottom"),
      moved
    } : null;
    taken.set(el, box);
    return box;
  };
  const blockOf = (e) => {
    let b = e, s = getComputedStyle2(e);
    while (/^(inline|contents)$/.test(s.getPropertyValue("display").trim())) {
      const up = dt.parent(b);
      if (!up) return null;
      b = up;
      s = getComputedStyle2(b);
    }
    const get = (p) => s.getPropertyValue(p).trim();
    const rtl = get("direction") === "rtl", r = b.getBoundingClientRect(), bl = px(s, "border-left-width"), br = px(s, "border-right-width");
    const rest = r.width - bl - br - b.clientWidth * sizes.of(b), bar = rest > 1 ? rest : 0;
    const known2 = !/^(vertical|sideways)/.test(get("writing-mode")) && /^(auto|)$/.test(get("column-count")) && /^(auto|)$/.test(get("column-width")) && b.getClientRects().length === 1 && rest >= -1 && !(bar && !/auto|scroll/.test(get("overflow-y")));
    return { b, s, r, rtl, known: known2, left: r.left + scrollX + bl + px(s, "padding-left") + (rtl ? bar : 0), right: r.right + scrollX - br - px(s, "padding-right") - (rtl ? 0 : bar) };
  };
  const columnsOf = ({ b, s, r, rtl }) => {
    const get = (p) => s.getPropertyValue(p).trim(), edge = (side) => px(s, "padding-" + side) + px(s, `border-${side}-width`);
    if (/^(vertical|sideways)/.test(get("writing-mode")) || /(flex|grid)$|^(inline|table)/.test(get("display").replace("inline-block", ""))) return [];
    const parts = Array.from(b.getClientRects()), inside = (q) => ({ left: q.left + scrollX + edge("left"), right: q.right + scrollX - edge("right") });
    if (parts.length > 1) return parts.map(inside);
    const count2 = parseInt(get("column-count"), 10), wide = parseFloat(get("column-width"));
    if (!(count2 > 0) && !(wide > 0)) return [];
    const { left, right } = inside(r), gap = /^(normal|)$/.test(get("column-gap")) ? parseFloat(get("font-size")) || 16 : /%/.test(get("column-gap")) ? parseFloat(get("column-gap")) / 100 * (right - left) : px(s, "column-gap");
    const fit = wide > 0 ? Math.max(1, Math.floor((right - left + gap) / (wide + gap) + 1e-3)) : Infinity, n = Math.min(count2 > 0 ? count2 : Infinity, fit), w = (right - left - gap * (n - 1)) / n;
    return Array.from({ length: Math.min(200, Math.max(n, Math.ceil((b.scrollWidth * sizes.of(b) + gap) / (w + gap)))) }, (_, i) => rtl ? { left: right - i * (w + gap) - w, right: right - i * (w + gap) } : { left: left + i * (w + gap), right: left + i * (w + gap) + w });
  };
  const holders = /* @__PURE__ */ new Map();
  const holderOf2 = (e) => {
    if (!e) return null;
    const seen = holders.get(e);
    if (seen !== void 0) return seen;
    const s = getComputedStyle2(e), get = (p) => s.getPropertyValue(p).trim(), up = boxAround(e);
    const holds = floats.has(e) || /absolute|fixed/.test(get("position")) || /^(flow-root|inline-|table|flex|grid)/.test(get("display")) || e !== document.body && [get("overflow-x"), get("overflow-y")].some((o) => !/^(visible|clip|)$/.test(o)) || /paint|layout|strict|content/.test(get("contain")) || !/^(auto|)$/.test(get("column-count")) || !/^(auto|)$/.test(get("column-width")) || !/^(normal|)$/.test(get("align-content")) || /^(fieldset|button|input)$/.test(e.tagName.toLowerCase()) || up !== null && (/(flex|grid)$/.test(getComputedStyle2(up).getPropertyValue("display").trim()) || getComputedStyle2(up).getPropertyValue("writing-mode") !== s.getPropertyValue("writing-mode"));
    const out = get("display") !== "contents" && holds ? e : up ? holderOf2(up) : e;
    holders.set(e, out);
    return out;
  };
  const sideOfFloat = (v, around) => {
    const rtl = around !== null && getComputedStyle2(around).getPropertyValue("direction").trim() === "rtl";
    return v === "right" || v === (rtl ? "inline-start" : "inline-end") ? "right" : "left";
  };
  const takingOf = (f) => {
    if (!f.getClientRects().length) return null;
    const s = sizes.style(f, null, true), k = sizes.of(f, true), get = (p) => s.getPropertyValue(p).trim(), r = f.getBoundingClientRect(), up = boxAround(f);
    let x = r.left, y = r.top, w = r.width, h = r.height, known2 = /^(none|)$/.test(get("scale")) && /^(none|)$/.test(get("rotate"));
    const t = get("transform"), m = /^matrix\(([^)]*)\)$/.exec(t);
    if (m) {
      const [a = 1, b = 0, c = 0, d = 1, e = 0, g = 0] = (m[1] || "").split(",").map(parseFloat), [ox = 0, oy = 0] = get("transform-origin").split(" ").map(parseFloat);
      const more = (p) => get("box-sizing") === "border-box" ? 0 : p.reduce((n, k2) => n + px(s, "padding-" + k2) + px(s, `border-${k2}-width`), 0);
      if (a !== 1 || b !== 0 || c !== 0 || d !== 1) {
        w = px(s, "width") + more(["left", "right"]);
        h = px(s, "height") + more(["top", "bottom"]);
      }
      const dx = w / 2 - ox, dy = h / 2 - oy;
      x = r.left + r.width / 2 - ox - (a * dx + c * dy) - e * k;
      y = r.top + r.height / 2 - oy - (b * dx + d * dy) - g * k;
    } else if (t !== "none" && t !== "") known2 = false;
    const by = get("translate");
    if (!/^(none|)$/.test(by)) {
      const [dx = "0px", dy = "0px"] = by.split(" "), of = (v, size) => /%$/.test(v) ? parseFloat(v) / 100 * size : parseFloat(v) || 0;
      x -= of(dx, w);
      y -= of(dy, h);
    }
    if (get("position") === "relative") {
      const off = (a, b) => get(a) !== "auto" && get(a) !== "" ? px(s, a) : -px(s, b);
      x -= off("left", "right");
      y -= off("top", "bottom");
    }
    return {
      left: x + scrollX - px(s, "margin-left"),
      right: x + w + scrollX + px(s, "margin-right"),
      top: y + scrollY - px(s, "margin-top"),
      bottom: y + h + scrollY + px(s, "margin-bottom"),
      side: sideOfFloat(get("float"), up),
      shape: !/^(none|)$/.test(get("shape-outside")),
      known: known2,
      holder: holderOf2(up),
      of: f,
      drawn: { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY }
    };
  };
  const caps = /* @__PURE__ */ new Map();
  const heads = /* @__PURE__ */ new Map();
  const firstLines = /* @__PURE__ */ new Map();
  const LOOK = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "color", "text-transform"];
  const otherwise = (own, by) => LOOK.some((p) => by.getPropertyValue(p) !== own.getPropertyValue(p)) || !/^(none|)$/.test(by.getPropertyValue("text-decoration-line").trim());
  const FLOW = /^(block|list-item|flow-root)$/, HOLDS = /^(block|list-item|flow-root|inline-block|table-cell|table-caption)$/;
  const firstOf = (e) => {
    const firstIn = (n) => {
      if (n.nodeType === 3) {
        const at = (n.nodeValue || "").search(/\S/);
        return at < 0 ? null : { node: n, offset: at };
      }
      if (n.nodeType !== 1) return null;
      const c = n, cs = getComputedStyle2(c), assigned = assignedOf(c);
      if (c !== e && (cs.getPropertyValue("display").trim() === "none" || /absolute|fixed/.test(cs.getPropertyValue("position")))) return null;
      for (const k of c.shadowRoot ? Array.from(c.shadowRoot.childNodes) : assigned.length ? assigned : inner(c)) {
        const p = firstIn(k);
        if (p) return p;
      }
      return null;
    };
    const from = firstIn(e), around = from ? dt.parent(from.node) : null, block = around ? blockOf(around) : null;
    if (!from || !around || !block) return null;
    for (let b = block.b; b !== e; b = boxAround(b)) if (!b || !FLOW.test(getComputedStyle2(b).getPropertyValue("display").trim())) return null;
    return { from, around, block };
  };
  const capOf = (e) => {
    const s = getComputedStyle2(e, "::first-letter"), v = s.getPropertyValue("float").trim(), own = getComputedStyle2(e);
    if (!HOLDS.test(own.getPropertyValue("display").trim())) return null;
    const floating = !/^(none|)$/.test(v), [lines = NaN, sinks = lines] = s.getPropertyValue("initial-letter").trim().replace("raise", "1").split(/\s+/).map(parseFloat), initial = !floating && lines > 1;
    if (!floating && !initial && !otherwise(own, s) && !["left", "right"].some((k) => sidesOf(s, k) !== 0)) return null;
    const at = firstOf(e);
    if (!at) return null;
    const { from, around, block } = at;
    const text = from.node.nodeValue || "", range = document.createRange();
    const boxes = (a, z) => {
      range.setStart(from.node, a);
      range.setEnd(from.node, z);
      return Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0);
    };
    const [r] = boxes(from.offset, text.length);
    if (!r) return null;
    const sized = s.getPropertyValue("font-size") !== getComputedStyle2(around).getPropertyValue("font-size");
    let left = r.left, right = r.right;
    let end = from.offset;
    for (const { segment } of new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(text.slice(from.offset, from.offset + 80))) {
      const [q] = boxes(end, end + segment.length);
      if (q && (q.top !== r.top || q.height !== r.height || !sized && (q.right > r.right + 0.5 || q.left < r.left - 0.5))) break;
      if (q) {
        left = Math.min(left, q.left);
        right = Math.max(right, q.right);
      }
      end += segment.length;
    }
    const letters2 = text.slice(from.offset, end).trimEnd();
    end = from.offset + letters2.length;
    if (Array.from(new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(letters2.replace(/[\p{P}\s]/gu, ""))).length > 1) return null;
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) return null;
    const penOf = (of, size) => {
      pen.font = [of.getPropertyValue("font-style"), of.getPropertyValue("font-weight"), size, of.getPropertyValue("font-family")].join(" ");
    };
    const upper = s.getPropertyValue("text-transform").trim() === "uppercase" ? letters2.toUpperCase() : letters2;
    if (initial) {
      const capital = (of) => {
        penOf(of, "250px");
        return (pen.measureText("H").actualBoundingBoxAscent ?? 179) / 250;
      };
      const [beside] = boxes(end, text.length), lh = px(block.s, "line-height") || (beside ?? r).height, size = ((lines - 1) * lh + px(block.s, "font-size") * capital(block.s)) / capital(s);
      penOf(block.s, block.s.getPropertyValue("font-size"));
      const plain2 = pen.measureText("H"), rise = Math.round(plain2.fontBoundingBoxAscent ?? 0), high2 = rise + Math.round(plain2.fontBoundingBoxDescent ?? 0);
      const lineTop = beside ? beside.top - Math.floor((lh - high2) / 2) : block.r.top + px(block.s, "border-top-width") + px(block.s, "padding-top");
      const base = lineTop + Math.floor((lh - high2) / 2) + rise + (Math.max(1, Math.floor(sinks)) - 1) * lh;
      penOf(s, `${size}px`);
      const m2 = pen.measureText(upper), ink = { left: -(m2.actualBoundingBoxLeft ?? 0), right: m2.actualBoundingBoxRight ?? m2.width };
      if (Math.abs(ink.right - ink.left - r.width) > 2) return null;
      const drawn = { left: r.left + ink.left + scrollX, right: r.left + ink.right + scrollX, top: base - (m2.actualBoundingBoxAscent ?? size) + scrollY, bottom: base + scrollY };
      return {
        from,
        to: { node: from.node, offset: end },
        rule: e,
        size: r23(size),
        rect: { x: r23(r.left + scrollX), y: r23(base - (m2.fontBoundingBoxAscent ?? size) + scrollY), w: r23(m2.width), h: r23((m2.fontBoundingBoxAscent ?? size) + (m2.fontBoundingBoxDescent ?? 0)) },
        taking: { left: drawn.left - sidesOf(s, "left"), right: drawn.right + sidesOf(s, "right"), top: lineTop + scrollY, bottom: lineTop + Math.max(1, Math.floor(sinks)) * lh + scrollY, side: block.rtl ? "right" : "left", shape: false, known: true, holder: holderOf2(block.b), of: block.b, drawn }
      };
    }
    penOf(s, s.getPropertyValue("font-size"));
    const m = pen.measureText(text.slice(from.offset, end));
    if (Math.abs(Math.round(m.fontBoundingBoxAscent ?? 0) + Math.round(m.fontBoundingBoxDescent ?? 0) - r.height) > 2) return null;
    if (!floating) return { from, to: { node: from.node, offset: end }, rule: e };
    const edge = (side) => px(s, "padding-" + side) + px(s, `border-${side}-width`);
    const high = parseFloat(s.getPropertyValue("line-height")) || r.height, y = r.top + scrollY - Math.floor((high - r.height) / 2);
    const box = { left: left + scrollX - edge("left"), right: right + scrollX + edge("right"), top: y - edge("top"), bottom: y + high + edge("bottom") };
    return {
      from,
      to: { node: from.node, offset: end },
      rule: e,
      taking: { left: box.left - px(s, "margin-left"), right: box.right + px(s, "margin-right"), top: box.top - px(s, "margin-top"), bottom: box.bottom + px(s, "margin-bottom"), side: sideOfFloat(v, block.b), shape: false, known: true, holder: holderOf2(block.b), of: block.b, drawn: box }
    };
  };
  const secondLine = (nodes, style, start) => {
    const range = document.createRange(), rtl = style.getPropertyValue("direction").trim() === "rtl";
    let on = !start, last = null, broke = false, out = null;
    const read2 = (n, s) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", { breaks } = dt.whiteSpace(s);
        for (let i = 0; i < v.length; i++) {
          if (start && n === start.node && i >= start.offset) on = true;
          if (!on) continue;
          if (breaks && v[i] === "\n") {
            broke = true;
            continue;
          }
          if (!(v[i] || "").trim()) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const r = Array.from(range.getClientRects()).filter((q) => q.width > 0).pop();
          if (!r) continue;
          if (broke || last && (r.top + r.bottom) / 2 > last.bottom - 1 && (rtl || last.right - r.left > Math.min(r.width, last.width) / 2)) {
            out = { node: n, offset: i };
            return true;
          }
          if (!last || r.bottom >= last.bottom || r.left > last.left) last = { ...r, left: r.left, right: r.right, top: r.top, bottom: Math.max(r.bottom, last && r.left > last.left ? Math.min(last.bottom, r.bottom + 1) : r.bottom), width: r.width, height: r.height };
        }
        return false;
      }
      if (n.nodeType !== 1) return false;
      const own = getComputedStyle2(n);
      if (own.getPropertyValue("display").trim() === "none") return false;
      if (n.tagName.toLowerCase() === "br") {
        if (on) broke = true;
        return false;
      }
      return inner(n).some((c) => read2(c, own));
    };
    nodes.some((n) => read2(n, style));
    return out;
  };
  const indentOf = (e, nodes, style, start, gap) => {
    const block = blockOf(e), { align } = sideOf(style), rtl = style.getPropertyValue("direction").trim() === "rtl", none = { by: 0, lead: 0, inText: false };
    if (!block || gap) return none;
    const set = block.s.getPropertyValue("text-indent").trim(), first = /^0(px|%)?$|^$/.test(set) ? null : firstOf(block.b);
    let by = 0;
    if (first && nodes.some((n) => n === first.from.node || n.nodeType === 1 && dt.within(dt.parent(first.from.node), n)) && !leadsWithBox(block.b, first.from.node))
      for (const [, sign = "", n = "0", unit] of set.matchAll(/(- |-)?([\d.]+)(px|%)/g)) by += (sign ? -1 : 1) * (unit === "%" ? parseFloat(n) / 100 * (block.right - block.left) : parseFloat(n));
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(start.node, start.offset + 1);
    const letter = Array.from(range.getClientRects()).filter((q) => q.width > 0).pop();
    let lead = 0;
    if (letter) for (const n of nodes) {
      if (n.nodeType !== 3 && n.nodeType !== 1) continue;
      const s = n.nodeType === 1 ? getComputedStyle2(n) : null;
      if (s && /absolute|fixed/.test(s.getPropertyValue("position"))) continue;
      if (n.nodeType === 3) range.selectNodeContents(n);
      const all = Array.from(n.nodeType === 1 ? n.getClientRects() : range.getClientRects()).filter((q) => q.height > 0 && (q.width > 0 || n.nodeType === 1)), [r] = all;
      if (!r) continue;
      if (Math.min(r.bottom, letter.bottom) - Math.max(r.top, letter.top) > 1) {
        const row = (list) => list.filter((q) => q.width > 0 && Math.min(q.bottom, letter.bottom) - Math.max(q.top, letter.top) > Math.min(q.height, letter.height) / 2);
        range.setStart(start.node, start.offset);
        range.setEnd(start.node, (start.node.nodeValue || "").length);
        const words = row(Array.from(range.getClientRects())), first2 = rtl ? Math.max(letter.right, ...words.map((q) => q.right)) : Math.min(letter.left, ...words.map((q) => q.left));
        lead = rtl ? Math.max(r.right, ...row(all).map((q) => q.right)) + (s ? px(s, "margin-right") : 0) - first2 : first2 - Math.min(r.left, ...row(all).map((q) => q.left)) + (s ? px(s, "margin-left") : 0);
      }
      break;
    }
    if (letter && block.known && block.s.getPropertyValue("display").trim() === "list-item" && block.s.getPropertyValue("list-style-position").trim() === "inside" && firstOf(block.b)?.from.node === start.node && !leadsWithBox(block.b, start.node)) lead = beforeLine(block.b, block.s, letter, block.left - scrollX, block.right - scrollX) - by;
    const head = heads.get(start.node);
    if (head && head.from.offset === start.offset) lead += sidesOf(getComputedStyle2(head.rule, "::first-letter"), rtl ? "right" : "left");
    lead = Math.abs(lead) > 0.1 ? lead : 0;
    return { by, lead, inText: by + lead > 0 && align === "left" && !rtl };
  };
  const leadOf = (i) => i.inText ? { indent: r23(i.by + i.lead), lead: i.lead } : { lead: i.lead };
  const leadsWithBox = (b, first) => {
    let found = null;
    const read2 = (n) => {
      if (found !== null) return;
      if (n === first) {
        found = false;
        return;
      }
      if (n.nodeType !== 1) return;
      const c = n, s = getComputedStyle2(c), display = s.getPropertyValue("display").trim();
      if (display === "none" || /absolute|fixed/.test(s.getPropertyValue("position"))) return;
      if (REPLACED.test(c.tagName.toLowerCase()) || /^inline-/.test(display)) {
        found = true;
        return;
      }
      for (const k of inner(c)) read2(k);
    };
    for (const n of inner(b)) read2(n);
    return found === true;
  };
  let takings = null;
  const takingAll = () => {
    if (takings) return takings;
    const out = [];
    for (const e of everything(document)) {
      const t = floats.has(e) ? takingOf(e) : null;
      if (t) out.push(t);
      const cap = capOf(e);
      if (cap) {
        if ("taking" in cap) caps.set(cap.from.node, cap);
        else {
          caps.delete(cap.from.node);
          heads.set(cap.from.node, cap);
        }
      }
      const plain2 = getComputedStyle2(e), line = getComputedStyle2(e, "::first-line"), at = HOLDS.test(plain2.getPropertyValue("display").trim()) && otherwise(plain2, line) ? firstOf(e) : null;
      if (at) firstLines.set(at.from.node, { from: at.from, rules: [...firstLines.get(at.from.node)?.rules ?? [], { own: plain2, line }] });
      const p = getComputedStyle2(e, "::before"), get = (k) => p.getPropertyValue(k).trim();
      if (/^(none|)$/.test(get("float")) || /^(none|normal|)$/.test(get("content")) || get("display") === "none" || /absolute|fixed/.test(get("position")) || !e.getClientRects().length) continue;
      const s = getComputedStyle2(e);
      if (/(flex|grid)$/.test(s.getPropertyValue("display").trim())) continue;
      const all = (kind, a, z) => [a, z].reduce((n, k) => n + px(p, "margin-" + k) + (get("box-sizing") === "border-box" ? 0 : px(p, "padding-" + k) + px(p, "border-" + k + "-width")), px(p, kind));
      const w = all("width", "left", "right"), h = all("height", "top", "bottom"), side = sideOfFloat(get("float"), e), holder = holderOf2(e), r = e.getBoundingClientRect();
      if (w <= 0.5 || h <= 0.5) continue;
      const top = r.top + scrollY + px(s, "border-top-width") + px(s, "padding-top");
      let left = r.left + scrollX + px(s, "border-left-width") + px(s, "padding-left"), right = r.right + scrollX - px(s, "border-right-width") - px(s, "padding-right");
      for (const o of out) if (o.holder === holder && o.top <= top && o.bottom > top + 0.5 && o.right > left && o.left < right) {
        if (o.side === "left") left = o.right;
        else right = o.left;
      }
      out.push({ ...side === "left" ? { left, right: left + w } : { left: right - w, right }, top, bottom: top + h, side, shape: !/^(none|)$/.test(get("shape-outside")), known: true, holder, of: e, drawn: null });
    }
    for (const [n, cap] of caps) {
      heads.delete(n);
      out.push(cap.taking);
    }
    return takings = out;
  };
  const besideFloats = (e, nodes, style, start, to, gap = false, indent = { by: 0, lead: 0, inText: false }) => {
    const block = blockOf(e);
    if (!block || /(flex|grid)$|^(inline-)?table$|^table-(row|column|header|footer)/.test(block.s.getPropertyValue("display").trim())) return null;
    const all = takingAll(), cap = caps.get(start.node), letter = cap && startOf(nodes, style, start, true)?.offset === cap.from.offset ? cap : void 0;
    const even = /balance|pretty/.test(style.getPropertyValue("text-wrap-style") + " " + style.getPropertyValue("text-wrap")), aside = !indent.inText && Math.abs(indent.by) > 0.25;
    const breaks = style.getPropertyValue("hyphens").trim() === "auto" || style.getPropertyValue("hyphens").trim() !== "none" && nodes.some((n) => (n.textContent || "").includes("\xAD"));
    const unseen = nodes.some((n) => n.nodeType === 1 && [n, ...Array.from(n.querySelectorAll("*"))].some((c) => (c.textContent || "").trim() !== "" && (!visible(getComputedStyle2(c)) || fades(getComputedStyle2(c))))), alone = even || aside || breaks || unseen;
    const columns = block.known ? [] : columnsOf(block), colAt = (q) => {
      const mid = (q.left + q.right) / 2 + scrollX;
      return columns.length ? columns.findIndex((c) => mid > c.left - 1 && mid < c.right + 1) : 0;
    };
    if (!all.length && !alone && !columns.length) return null;
    const range = document.createRange(), holder = holderOf2(block.b);
    const box = rangeBox(nodes, style, start, to);
    if (!box) return null;
    const lh = Math.max(parseFloat(style.getPropertyValue("line-height")) || 0, parseFloat(block.s.getPropertyValue("line-height")) || 0);
    const near = all.filter((f) => f.holder === holder && f.right > f.left + 0.25 && f.right > block.left + 0.25 && f.left < block.right - 0.25 && f.top < box.rect.y + box.rect.h + lh && f.bottom > box.rect.y - lh);
    const laid = all.flatMap((f) => f.holder === holder && f.drawn && f.drawn.right > box.rect.x + 1 && f.drawn.left < box.rect.x + box.rect.w - 1 && f.drawn.bottom > box.rect.y + 1 && f.drawn.top < box.rect.y + box.rect.h - 1 ? [f.drawn] : []);
    if (!near.length && !laid.length && !(alone && block.known) && !columns.length) return null;
    if (columns.length && near.length) return { parts: [], unsure: true };
    if (!block.known && !columns.length || near.some((f) => !f.known)) return near.some((f) => f.top < box.rect.y + box.rect.h && f.bottom > box.rect.y) ? { parts: [], unsure: true } : { parts: [] };
    const chars = [], rects = [];
    let on = false, done = false, blank = true, ended = 0;
    const read2 = (n, s, seen) => {
      if (done) return;
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", ws = dt.whiteSpace(s), inked = seen && visible(s), from = n === start.node ? letter ? letter.to.offset : start.offset : 0, end = to && n === to.node ? to.offset : v.length;
        if (n === start.node) on = true;
        if (!on) return;
        for (let i = from; i < end; i++) {
          const c = v[i] || "";
          if (ws.breaks && c === "\n") {
            ended++;
            blank = true;
            continue;
          }
          const space = /[ \t\n\r\f]/.test(c);
          if (!space || ws.spaces) {
            chars.push({ place: { node: n, offset: i }, c, gap: blank, breaks: ended, ...inked ? {} : { shown: false } });
            ended = 0;
          }
          blank = space;
        }
        range.setStart(n, from);
        range.setEnd(n, end);
        rects.push(...Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0));
        if (to && n === to.node) done = true;
        return;
      }
      if (n.nodeType !== 1) return;
      const own = getComputedStyle2(n);
      if (own.getPropertyValue("display").trim() === "none") return;
      if (n.tagName.toLowerCase() === "br") {
        if (on) {
          ended++;
          blank = true;
        }
        return;
      }
      for (const c of inner(n)) read2(c, own, seen && !fades(own));
    };
    for (const n of nodes) read2(n, style, true);
    const known2 = /* @__PURE__ */ new Map();
    const hyphens = /* @__PURE__ */ new Set();
    const rectAt = (k) => {
      const seen = known2.get(k), at = chars[k];
      if (seen !== void 0 || !at) return seen ?? null;
      range.setStart(at.place.node, at.place.offset);
      range.setEnd(at.place.node, at.place.offset + 1);
      const own = Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0), r = own[own.length - 1] ?? null;
      if (r && own[0] && own[0].bottom <= (r.top + r.bottom) / 2) hyphens.add(k);
      known2.set(k, r);
      return r;
    };
    const parts = letter ? [{ from: start, to: letter.to, letter }] : [];
    const lines = [];
    for (const q of rects) {
      const last = lines[lines.length - 1], mid = (q.top + q.bottom) / 2, col = colAt(q);
      if (last && col === last.col && mid < last.top + last.h && mid > last.top) {
        last.l = Math.min(last.l, q.left);
        last.r = Math.max(last.r, q.right);
        if (q.height > last.h) {
          last.top = q.top;
          last.h = q.height;
          last.mid = mid;
        }
      } else lines.push({ l: q.left, r: q.right, top: q.top, h: q.height, mid, col });
    }
    const [line0] = lines;
    if (!line0 || !chars.length) return parts.length ? { parts } : null;
    if (lines.some((q) => q.col < 0)) return { parts: [], unsure: true };
    const usual = Math.min(...lines.map((q) => q.h));
    const boxOf = (q) => {
      const high = lh && q.h < usual + 1 ? lh : Math.max(lh, q.h), top = q.top + scrollY - Math.floor((high - q.h) / 2);
      return { top, bottom: top + high };
    };
    const spaces = dt.whiteSpace(style).spaces, { align, justify } = sideOf(style), LAST = lines.length - 1;
    const startAt = (i) => {
      const a = lines[i - 1], z = lines[i];
      if (!a || !z) return 0;
      const edge = (a.mid + z.mid) / 2;
      let lo = 0, hi = chars.length;
      while (lo < hi) {
        const m = lo + hi >> 1;
        let k = m, q = rectAt(k);
        while (!q && k < hi - 1) q = rectAt(++k);
        const col = q ? colAt(q) : 0;
        if (q && (a.col === z.col && col === a.col ? (q.top + q.bottom) / 2 < edge : col < z.col)) lo = k + 1;
        else hi = m;
      }
      return Math.min(lo, chars.length - 1);
    };
    let touched = false;
    const rooms = lines.map((q, i) => {
      const down = boxOf(q), l = q.l + scrollX, r = q.r + scrollX, col = columns[q.col], room = { lo: col?.left ?? block.left, hi: col?.right ?? block.right, shape: false };
      if (col) touched = true;
      for (const f of near) {
        if (f.top >= down.bottom - 0.25 || f.bottom <= down.top + 0.25) continue;
        if (f.shape) {
          room.shape = touched = true;
        } else if (f.side === "left" && f.right <= l + 1) {
          room.lo = Math.max(room.lo, f.right);
          touched = true;
        } else if (f.side === "right" && (f.left >= r - 1 || spaces && f.left > l)) {
          room.hi = Math.min(room.hi, f.left);
          touched = true;
        }
      }
      if (i === 0 && aside) {
        if (block.rtl) room.hi -= indent.by;
        else room.lo += indent.by;
        touched = true;
      }
      return room;
    });
    if (even) touched = true;
    if (block.known && !block.rtl && align === "left") for (const [i, q] of lines.entries()) {
      if (i === 0 || !chars[startAt(i)]?.gap || chars[startAt(i)]?.breaks) continue;
      let k = startAt(i);
      const mid = (p) => p !== null && (p.top + p.bottom) / 2 > q.top && (p.top + p.bottom) / 2 < q.top + q.h;
      if (chars[k]?.shown !== false) continue;
      while (k < chars.length && (chars[k]?.shown === false || !(chars[k]?.c ?? "").trim())) k++;
      const r = rectAt(k), room = rooms[i];
      if (r && mid(r) && room) {
        room.lo = r23(r.left + scrollX);
        touched = true;
      }
    }
    if (gap) for (const [i, room] of rooms.entries()) {
      const own = lines.filter((q) => q.col === lines[i]?.col);
      if (align === "right") room.hi = Math.min(room.hi, Math.max(...own.map((q) => q.r)) + scrollX);
      else room.lo = Math.max(room.lo, Math.min(...own.map((q) => q.l)) + scrollX);
    }
    const pushed = lines.map((q, i) => {
      const a = lines[i - 1];
      if (!a) return false;
      const from = boxOf(a).bottom, down = boxOf(q).top;
      if (down - from <= 1.5 || !near.some((f) => f.top < down - 0.25 && f.bottom > from + 0.25)) return false;
      return down - from - Math.max(0, (chars[startAt(i)]?.breaks ?? 0) - 1) * (lh || q.h) > 1.5;
    });
    const over = lines.map((q) => laid.some((f) => Math.min(f.right, q.r + scrollX) - Math.max(f.left, q.l + scrollX) > 1 && Math.min(f.bottom, q.top + q.h + scrollY, boxOf(q).bottom) - Math.max(f.top, q.top + scrollY, boxOf(q).top) > 1));
    const crossed = (from, end) => over.slice(from, end).includes(true) ? { over: true } : {};
    const parted = (i) => {
      const k = startAt(i);
      rectAt(k);
      return hyphens.has(k);
    };
    if (breaks && !touched) touched = lines.some((_, i) => i > 0 && parted(i));
    if (!touched && !pushed.includes(true)) return parts.length ? { parts: [...parts, { from: chars[0].place, to, ...crossed(0, lines.length) }] } : { parts: [], ...crossed(0, lines.length) };
    const reach = (i) => {
      const q = lines[i], room = rooms[i];
      return !q || !room ? 0 : align === "center" ? q.r - q.l : align === "right" ? room.hi - q.l - scrollX : q.r + scrollX - room.lo;
    };
    const less = (i) => {
      const k = startAt(i + 1), at = chars[k], q = rectAt(k);
      if (i >= LAST || !at || at.breaks) return Infinity;
      if (!q) return reach(i);
      let j = k;
      if (at.gap) while (j + 1 < chars.length && !chars[j + 1]?.gap && !chars[j + 1]?.breaks && !/[-\u2010-\u2014/\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]/.test(chars[j]?.c ?? "")) j++;
      const z = rectAt(j) ?? q, whole = Math.abs(z.top - q.top) <= q.height / 2 ? Math.max(z.right, q.right) - Math.min(z.left, q.left) : lines[i + 1] ? lines[i + 1].r - lines[i + 1].l : q.width;
      return reach(i) + whole + (at.gap ? 0.2 * (parseFloat(style.getPropertyValue("font-size")) || 16) : 0);
    };
    const groups = [];
    const wide = (g) => g.hi - g.lo;
    for (const [i, room] of rooms.entries()) {
      const g = groups[groups.length - 1];
      const same = g && !g.shape && !room.shape && !pushed[i] && Math.abs(g.lo - room.lo) < 0.5 && Math.abs(g.hi - room.hi) < 0.5;
      if (g && same) g.end = i + 1;
      else groups.push({ from: i, end: i + 1, ...room });
    }
    const joined = [];
    for (const g of groups) {
      const a = joined[joined.length - 1];
      const one = () => {
        if (!a || a.shape || g.shape || pushed[g.from]) return false;
        const big = wide(a) >= wide(g) ? a : g, small = big === a ? g : a;
        if (small.end - small.from > 60) return false;
        if (Math.abs(align === "center" ? a.lo + a.hi - g.lo - g.hi : align === "right" ? a.hi - g.hi : a.lo - g.lo) >= 0.5) return false;
        for (let i = small.from; i < small.end; i++) if (!(justify ? less(i) === Infinity : less(i) > wide(big) + 2)) return false;
        return true;
      };
      if (a && one()) {
        if (wide(g) > wide(a)) {
          a.lo = g.lo;
          a.hi = g.hi;
        }
        a.end = g.end;
      } else joined.push({ ...g });
    }
    const out = joined.flatMap((g) => {
      if (g.shape || g.end - g.from < 2 || g.end - g.from > 60) return [g];
      const need = Array.from({ length: g.end - g.from - 1 }, (_, i) => less(g.from + i)), least = Math.min(...need);
      if (least >= wide(g) - 0.5) return [g];
      const most = Math.max(...Array.from({ length: g.end - g.from }, (_, i) => reach(g.from + i)));
      if (least - most < 1.5) return Array.from({ length: g.end - g.from }, (_, i) => ({ ...g, from: g.from + i, end: g.from + i + 1 }));
      const w = (least + most) / 2, mid = (g.lo + g.hi) / 2;
      return [{ ...g, ...align === "center" ? { lo: mid - w / 2, hi: mid + w / 2 } : align === "right" ? { lo: g.hi - w } : { hi: g.lo + w } }];
    });
    if (out.length > 1 || letter || breaks) for (let k = 0; k < out.length; k++) {
      const g = out[k];
      for (let i = g.from + 1; i < g.end; i++) if (parted(i)) {
        out.splice(k, 1, { ...g, end: i }, { ...g, from: i });
        break;
      }
    }
    const places = out.map((g) => chars[startAt(g.from)].place);
    for (const [i, g] of out.entries()) {
      const room = { x: r23(g.lo), w: r23(wide(g)), ...g.lo > block.left + 0.5 || g.hi < block.right - 0.5 ? { float: true } : {} };
      parts.push({ from: places[i], to: places[i + 1] ?? to, ...g.shape ? {} : { room }, ...justify && i < out.length - 1 && less(g.end - 1) !== Infinity ? { spread: true } : {}, ...i < out.length - 1 && parted(g.end) ? { hyphen: true } : {}, ...i > 0 && parted(g.from) ? { hyphened: true } : {}, ...crossed(g.from, g.end) });
    }
    const lead = parts.find((q) => !q.letter);
    if (lead) Object.assign(lead, leadOf(indent));
    return { parts };
  };
  const roomOf = (e, text, rect, before) => {
    const block = blockOf(e);
    if (!block || !block.known) return null;
    const { b, s, rtl } = block, get = (p) => s.getPropertyValue(p).trim(), display = get("display");
    const even = /balance|pretty/.test(get("text-wrap-style") + " " + get("text-wrap"));
    if (even) return null;
    let { left, right } = block;
    const end = rect.x + rect.w;
    let known2 = true;
    const beside = (el, gap, everyLine) => {
      const o = marginBox(el);
      if (!o || !everyLine && (o.top >= rect.y + rect.h - 0.5 || o.bottom <= rect.y + 0.5)) return;
      if (o.moved) {
        known2 = false;
        return;
      }
      const from = o.left - gap, to = o.right + gap;
      if (to <= left || from >= right) return;
      if (to <= rect.x + 1) left = to;
      else if (from >= end - 1) right = from;
      else known2 = false;
    };
    if (/^(inline-)?table$|^table-(row|column|header|footer)/.test(display)) return null;
    const flex = /flex$/.test(display), grid = /grid$/.test(display), across = flex && /^row/.test(get("flex-direction"));
    if (flex && !across && get("flex-wrap") !== "nowrap") return null;
    if (across) {
      if (flatElsewhere(b) || Array.from(b.children).some((c) => c.tagName.toLowerCase() === "slot")) return null;
      const wraps = get("flex-wrap") !== "nowrap";
      const items = (p) => {
        for (const c of Array.from(p.children)) {
          const cs = getComputedStyle2(c);
          if (cs.getPropertyValue("display").trim() === "contents") items(c);
          else if (c !== e && !c.contains(e) && !/absolute|fixed/.test(cs.getPropertyValue("position"))) beside(c, px(s, "column-gap"), !wraps);
        }
      };
      items(b);
      const range = document.createRange();
      for (const n of Array.from(b.childNodes)) {
        if (n.nodeType !== 3 || !(n.nodeValue || "").trim() || text.includes(n)) continue;
        range.selectNodeContents(n);
        const o = range.getBoundingClientRect();
        if (o.width > 0 && o.right + scrollX > left + 0.5 && o.left + scrollX < right - 0.5) return null;
      }
    } else if (grid) {
      const tracks2 = get("grid-template-columns").split(/\s+/).map((t) => /^[\d.]+px$/.test(t) ? parseFloat(t) : NaN), gap = px(s, "column-gap");
      const total = tracks2.reduce((a, t) => a + t, 0) + gap * (tracks2.length - 1);
      if (!(Math.abs(total - (right - left)) <= 1 || /^(normal|start|flex-start|stretch)$/.test(get("justify-content")))) return null;
      let at = rtl ? right : left, column = null;
      for (const t of tracks2) {
        const x = rtl ? at - t : at;
        if (rect.x >= x - 1 && end <= x + t + 1) column = { x, w: t };
        at += rtl ? -t - gap : t + gap;
      }
      if (!column) return null;
      left = column.x;
      right = column.x + column.w;
    }
    for (const pseudo of ["::before", "::after"]) {
      const p = getComputedStyle2(b, pseudo), side = p.getPropertyValue("float").trim();
      if (/^(none|normal|)$/.test(p.getPropertyValue("content").trim()) || p.getPropertyValue("display").trim() === "none" || /absolute|fixed/.test(p.getPropertyValue("position"))) continue;
      if (!flex && !grid && pseudo === "::before" && /left|right|inline/.test(side)) continue;
      const first = pseudo === "::before" !== rtl !== (across && /reverse/.test(get("flex-direction")));
      if (across || grid ? first : /left|inline-start/.test(side)) left = Math.max(left, rect.x);
      else if (across || grid || side !== "none") right = Math.min(right, end);
    }
    if (before) {
      const line = before.map((o) => o.rect).filter((o) => o.y + o.h > rect.y + 1);
      if (rtl) right = Math.min(right, end + Math.max(0, right - Math.max(end, ...line.map((o) => o.x + o.w))));
      else left = Math.max(left, rect.x - Math.max(0, Math.min(rect.x, ...line.map((o) => o.x)) - left));
    }
    if (!known2 || rect.x < left - 1 || end > right + 1) return null;
    return { x: r23(left), w: r23(right - left) };
  };
  const spacedBy = (said, indent) => indent ? { ...said, space: { ...said.space, indent } } : said;
  const ownOf = (e, nodes, start, to) => {
    const own = [];
    let on = false, done = false;
    const read2 = (n, by) => {
      if (done || own.length >= 8) return;
      if (n === start.node) on = true;
      if (n.nodeType === 3) {
        if (on && (n.nodeValue || "").trim()) {
          const p = pathOf(by);
          if (!own.includes(p)) own.push(p);
        }
        if (to && n === to.node) done = true;
      } else if (n.nodeType === 1) for (const c of inner(n)) read2(c, n);
    };
    for (const n of nodes) read2(n, e);
    return own.length && !(own.length === 1 && own[0] === pathOf(e)) ? { own } : {};
  };
  const addRun = (e, own, nodes, part, gap, into, had, measured, by = {}) => {
    const { to } = part;
    let start = startOf(nodes, own, part.from);
    if (!start) return;
    let text = drawnText(nodes, own, start, to, measured);
    if (!text) return;
    let box = rangeBox(nodes, own, start, to, part.hyphened === true);
    if (gap && box && box.lines === 1 && /^\s/.test(text) && !text.includes("\n")) {
      text = text.trimStart();
      start = startOf(nodes, own, part.from, true);
      box = rangeBox(nodes, own, start, to);
    }
    if (!box || !start) return;
    if (part.letter) {
      count++;
      if (count <= input.maxElements) into.push(letterRun(e, part.letter, text, box.rect));
      return;
    }
    const line = gap ? into.slice(had).filter((o) => o.kind === "run" || !o.float) : null;
    const wrapped = softWraps(nodes, own, start), { rect, room, fit } = wrapped && box.lines > 1 ? roomed(e, nodes, own, start, to, box.rect, line, part.room, part.indent ?? 0) : { rect: box.rect, room: void 0, fit: void 0 };
    const lineTop = box.rect.y, lineEnd = lineTop + box.rect.h, paints2 = inlineBoxes(nodes).filter((q) => {
      const mid = q.rect.y + q.rect.h / 2;
      return mid >= lineTop && mid < lineEnd;
    });
    const styles = stylesOf(e, nodes, own, start, to, text, { lead: part.lead, by: part.indent }), out = {
      kind: "run",
      text,
      rect,
      lines: box.lines,
      ...shadeOf2(e, own, nodes),
      ...styles.styles ? {} : ownOf(e, nodes, start, to),
      ...wrapped ? {} : { unwrapped: true },
      ...room ? { room } : {},
      ...fit ? { fit } : {},
      ...paints2.length ? { paints: paints2 } : {},
      ...spacedBy(styles, part.indent ?? 0),
      ...part.spread ? { spread: true } : {},
      ...part.hyphen ? { hyphen: true } : {},
      ...by.unsure ? { unsure: true } : {},
      ...part.over || by.over ? { over: true } : {}
    };
    if (cutAfter(e) === 1 && box.lines === 1) {
      const r = e.getBoundingClientRect();
      const edge = r23(r.left + (e.clientLeft + e.clientWidth) * sizes.of(e) - px(own, "padding-right") + scrollX);
      if (box.rect.x + box.rect.w > edge + 1 && edge - box.rect.x > 1) {
        out.rect = { ...box.rect, w: r23(edge - box.rect.x) };
        out.cut = 1;
      }
    }
    count++;
    if (count > input.maxElements) return;
    into.push(out);
  };
  const letterRun = (e, cap, text, rect) => {
    if (cap.rect) rect = cap.rect;
    const s = getComputedStyle2(cap.rule, "::first-letter"), own = getComputedStyle2(e), get = (p) => s.getPropertyValue(p).trim();
    const high = cap.rect ? cap.rect.h : parseFloat(get("line-height")) || null, lines = get("text-decoration-line").split(" ").filter((l2) => l2 === "underline" || l2 === "line-through").join(" ");
    const face = ["font-family", "font-weight", "font-style"].some((p) => get(p) !== own.getPropertyValue(p).trim());
    const shade = get("text-shadow"), box = cap.taking.drawn ?? { left: rect.x, right: rect.x + rect.w, top: rect.y, bottom: rect.y + rect.h }, back = get("background-color");
    const [t = 0, r = 0, b = 0, l = 0] = ["top", "right", "bottom", "left"].map((k) => get(`border-${k}-style`) === "none" ? 0 : px(s, `border-${k}-width`));
    return {
      kind: "run",
      text,
      rect,
      lines: 1,
      unwrapped: true,
      .../^(none|)$/.test(shade) ? {} : { textShadow: shade },
      letter: {
        rect: { x: r23(box.left), y: r23(box.top), w: r23(box.right - box.left), h: r23(box.bottom - box.top) },
        background: transparent(back) || back === "" ? null : back,
        border: t + r + b + l > 0 ? { widths: [t, r, b, l], color: get(`border-${t ? "top" : r ? "right" : b ? "bottom" : "left"}-color`) } : null,
        radius: px(s, "border-top-left-radius")
      },
      styles: {
        parts: [{ text, font: 0 }],
        own: [],
        box: { y: r23(rect.y - (high === null ? 0 : Math.floor((high - rect.h) / 2))), h: high ?? rect.h },
        fonts: [{ paths: [], face, family: get("font-family"), size: cap.size ?? parseFloat(get("font-size")), weight: parseFloat(get("font-weight")), style: get("font-style"), lineHeight: high, letterSpacing: parseFloat(get("letter-spacing")) || 0, color: get("color"), transform: get("text-transform"), decoration: lines }]
      }
    };
  };
  const kids = (e, into) => {
    let run = [];
    const had = into.length;
    let beside = null;
    const own = getComputedStyle2(e), spaced = dt.whiteSpace(own).spaces;
    const blank = (n) => n !== void 0 && n.nodeType === 3 && !(n.nodeValue || "").trim();
    const add = (nodes, from, to, gap) => {
      const start = startOf(nodes, own, from);
      const indent = start && from === null ? indentOf(e, nodes, own, start, gap) : { by: 0, lead: 0, inText: false };
      const by = start ? besideFloats(e, nodes, own, start, to, gap, indent) : null;
      if (by && by.parts.length) for (const [i, part] of by.parts.entries()) addRun(e, own, nodes, part, gap && i === 0, into, had, by.parts.length > 1 || part.room !== void 0);
      else addRun(e, own, nodes, { from, to, ...from === null ? leadOf(indent) : {} }, gap, into, had, gap, by ?? {});
    };
    const waiting = [];
    const flush = () => {
      runs();
      for (const f of waiting.splice(0)) visit(f, into);
    };
    const runs = () => {
      const nodes = run;
      run = [];
      while (!spaced && blank(nodes[0])) nodes.shift();
      while (blank(nodes[nodes.length - 1])) nodes.pop();
      if (!nodes.length) return;
      const { starts, back } = wrapsUnder(nodes, own, beside, own.getPropertyValue("direction").trim() === "rtl");
      add(nodes, null, back, starts);
      if (back) add(nodes, back, null, false);
      beside = null;
    };
    const boxed = (c) => {
      flush();
      const size = into.length;
      visit(c, into);
      beside = into.length > size ? c.getBoundingClientRect() : null;
    };
    if (skipsContent(e)) {
      if (dt.shownText(e) || e.children.length) skip("closed or hidden content");
      return;
    }
    if (closed(e)) {
      const summary = Array.from(e.children).find((c) => c.tagName.toLowerCase() === "summary");
      if (Array.from(e.childNodes).some((n) => n !== summary && (n.nodeType === 1 || n.nodeType === 3 && (n.nodeValue || "").trim() !== ""))) skip("closed or hidden content");
      if (summary) visit(summary, into);
      return;
    }
    const assigned = assignedOf(e);
    const shown = e.shadowRoot ? e.shadowRoot.childNodes : assigned.length ? assigned : e.childNodes;
    for (const n of Array.from(shown)) {
      if (n.nodeType !== 1 && n.nodeType !== 3) continue;
      const last = run[run.length - 1];
      let next = last ? last.nextSibling : null;
      while (next && next !== n && (next.nodeType === 8 || floats.has(next))) next = next.nextSibling;
      if (last && next !== n) flush();
      if (n.nodeType === 3) {
        if (spaced || (n.nodeValue || "").trim() || run.length) run.push(n);
        continue;
      }
      const c = n;
      const out = floats.has(c) ? [c] : flows(c) ? floatsIn(c) : [];
      if (run.some((r) => (r.textContent || "").trim() !== "")) waiting.push(...out);
      else for (const f of out) visit(f, into);
      if (floats.has(c)) continue;
      if (flows(c)) {
        if (c.tagName.toLowerCase() !== "br" || run.length) run.push(c);
        continue;
      }
      boxed(c);
    }
    flush();
  };
  const rootCs = getComputedStyle2(rootEl);
  count++;
  const root = element(rootEl, rootCs);
  if (!input.root) {
    root.rect = rootBox;
    root.clip = true;
  }
  if (input.identity) {
    const id = identityOf(rootEl);
    if (id.hit) root.component = shownHit(rootEl, id.hit);
    else if (id.codeName) root.codeName = id.codeName;
  }
  if (!root.component) kids(rootEl, root.children);
  const hs = getComputedStyle2(de), page = input.root ? void 0 : gradientsOf(de, hs);
  const sides = ["top", "right", "bottom", "left"], edges = { border: sides.map((s) => px(hs, `border-${s}-width`)), padding: sides.map((s) => px(hs, "padding-" + s)) };
  const tints = [hs, ...document.body ? [getComputedStyle2(document.body)] : []].map((s) => s.getPropertyValue("background-color").trim()).filter((c) => c !== "" && !transparent(c));
  const canvas = !input.root && (page || root.backgrounds) ? {
    from: !transparent(hs.getPropertyValue("background-color").trim()) || !/^(none|)$/.test(hs.getPropertyValue("background-image").trim()) ? "html" : "body",
    html: pageRect(de.getBoundingClientRect()),
    body: pageRect(rootEl.getBoundingClientRect()),
    ...page ? { backgrounds: page } : {},
    ...edges.border.some((v) => v > 0) || edges.padding.some((v) => v > 0) ? { edges } : {},
    ...oddPicture(hs.getPropertyValue("background-image").trim()) ? { oddPicture: true } : {}
  } : void 0;
  return { root, doc, elements: count, skipped, htmlPath, bodyPath, ...canvas ? { canvas } : {}, ...page || root.backgrounds ? { ground: (page && transparent(hs.getPropertyValue("background-color").trim()) ? void 0 : tints[0]) ?? "rgb(255, 255, 255)" } : {} };
}
function eagerImages() {
  let loading = 0;
  for (const img of Array.from(document.querySelectorAll("img"))) {
    if (img.getAttribute("loading") === "lazy") img.setAttribute("loading", "eager");
    if (img.complete === false) loading++;
  }
  return loading;
}
async function scrollThrough(arg) {
  const de = document.documentElement;
  const body = document.body;
  const inBody = body !== null && de.scrollHeight <= innerHeight + 1 && body.scrollHeight > body.clientHeight + 1 && body !== document.scrollingElement && /auto|scroll|hidden/.test(getComputedStyle(body).getPropertyValue("overflow-y"));
  const box = inBody && body ? body : document.scrollingElement || de;
  const heightNow = () => inBody ? box.scrollHeight : Math.max(de.scrollHeight, body ? body.scrollHeight : 0);
  const height = heightNow(), view = Math.max(1, inBody ? box.clientHeight : innerHeight);
  if (height <= view + 1) return { height, reached: height, grew: 0 };
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("html,body{scroll-snap-type:none!important}");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const x = box.scrollLeft, y = box.scrollTop, end = Date.now() + arg.capMs;
  const frames = () => new Promise((done) => {
    setTimeout(done, 200);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setTimeout(done, 0);
      });
    });
  });
  let reached = 0;
  for (let top = 0; top < height && reached < height && Date.now() < end; top += Math.ceil(view / 2)) {
    box.scrollTo({ left: x, top, behavior: "instant" });
    await frames();
    if (box.scrollTop <= reached + 1) reached = Math.min(height, Math.max(reached, Math.ceil(box.scrollTop) + view));
  }
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
  box.scrollTo({ left: x, top: y, behavior: "instant" });
  await frames();
  return { height, reached, grew: Math.max(0, heightNow() - height) };
}

// design-to-code/content-hash.ts
import fs from "node:fs";
import path from "node:path";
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
  const listed = isUnknownArray(plan.files) ? plan.files.map(String) : [];
  const seen = new Set(listed.map((f) => path.posix.normalize(f.trim().split("\\").join("/"))));
  const extra = /* @__PURE__ */ new Set();
  for (const m of mapModules(plan)) {
    const rel = mappedModulePath(m, cwd);
    if (rel !== null && !seen.has(rel)) extra.add(rel);
  }
  return [...listed, ...[...extra].sort()];
}
var SVG_GEOMETRY = {
  path: ["d"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  polygon: ["points"],
  polyline: ["points"]
};
var attrOf = (tag, name) => new RegExp(`(?<![\\w:-])${name}\\s*=\\s*(["'])(.*?)\\1`, "s").exec(tag)?.[2] ?? null;
function svgGeometry(svg) {
  const drawn = svg.replace(/<(defs|clipPath|mask|symbol|pattern)\b[\s\S]*?<\/\1\s*>/gi, "");
  if (/<use\b/i.test(drawn)) return null;
  const tokens = [];
  for (const [tag = "", name = ""] of drawn.matchAll(/<(g|path|rect|circle|ellipse|line|polygon|polyline)\b[^>]*>/gi)) {
    const kind = name.toLowerCase();
    if (kind === "g" && attrOf(tag, "transform") === null) continue;
    tokens.push(`${kind} ${[...SVG_GEOMETRY[kind] ?? [], "stroke-width", "transform"].map((a) => (attrOf(tag, a) ?? "").replace(/\s+/g, " ").trim()).join("|")}`);
  }
  for (const [tag = ""] of svg.matchAll(/<image\b[^>]*>/gi)) tokens.push(`image ${attrOf(tag, "href") ?? attrOf(tag, "xlink:href") ?? ""}`);
  return tokens.some((t) => !t.startsWith("g ")) ? tokens.join("\n") : null;
}
var identityOfDrawing = (geometry) => geometry === null ? null : `s:${sha256Hex(geometry).slice(0, 16)}`;
var svgIdentity = (svg) => identityOfDrawing(svgGeometry(svg));
function assetGeometry(content) {
  const head = Buffer.from(content.subarray(0, 4096)).toString("utf8").trimStart();
  return head.startsWith("<") && /<svg[\s>]/i.test(head) ? svgGeometry(Buffer.from(content).toString("utf8")) : null;
}
function assetIdentity(content) {
  const head = Buffer.from(content.subarray(0, 4096)).toString("utf8").trimStart();
  if (head.startsWith("<") && /<svg[\s>]/i.test(head)) return identityOfDrawing(assetGeometry(content));
  return content.length ? `b:${sha256Hex(content).slice(0, 16)}` : null;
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

// design-to-code/probe-match.ts
var isMatch = (m) => "matchedBy" in m;
var normText = (s) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
var attrSelector = (id) => `[data-dt-node="${id.replace(/["\\]/g, "\\$&")}"]`;
var idSuffix = (id) => {
  const i = id.indexOf(";");
  return i === -1 ? null : id.slice(i + 1);
};
function specText(spec) {
  if (typeof spec.placeholderText === "string" && normText(spec.placeholderText)) return { text: normText(spec.placeholderText), placeholder: true };
  if (typeof spec.text === "string" && normText(spec.text)) return { text: normText(spec.text), placeholder: false };
  return null;
}
var PAINT_TYPES = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "POLYGON", "LINE"]);
var isPaintSpec = (spec) => spec.fill !== void 0 || PAINT_TYPES.has(spec.type);
var paints = (c) => c.paints || c.background.trim() !== "" && parseCssColor(c.background)?.a !== 0 || c.backgroundImage !== "" && c.backgroundImage !== "none";
function resolveFrame(frame, tagged, sized, viewport, allowViewport) {
  const t = tagged.find((c) => c.dt === frame.nodeId && c.flags.box && c.flags.visible && !c.flags.inClosedDialog);
  if (t) return { nodeId: frame.nodeId, selector: t.mapped ? t.path : attrSelector(frame.nodeId), via: "tag", rect: t.rect, path: t.path };
  if (frame.w !== null && frame.h !== null) {
    const fw = frame.w, fh = frame.h;
    const s = sized.filter((c) => c.flags.visible && Math.abs(c.rect.w - fw) <= 2 && Math.abs(c.rect.h - fh) <= 2 && paints(c)).sort((a, b) => a.depth - b.depth || a.order - b.order)[0];
    if (s) return { nodeId: frame.nodeId, selector: s.path, via: "size-and-fill", rect: s.rect, path: s.path };
  }
  if (!allowViewport) return null;
  return {
    nodeId: frame.nodeId,
    selector: "html",
    via: "viewport",
    rect: { x: 0, y: 0, w: viewport.w, h: viewport.h },
    path: "html",
    note: `no element is tagged data-dt-node="${frame.nodeId}" and none of the frame's size (${frame.w ?? "?"}\xD7${frame.h ?? "?"}) paints a background \u2014 positions are measured from the viewport origin; tag the frame root`
  };
}
var textKey = (t) => (t.placeholder ? "placeholder:" : "text:") + t.text;
function buildPool(collect, specs, expectedIds, frames, primaryFrameId) {
  const byTag = /* @__PURE__ */ new Map(), bySuffix = /* @__PURE__ */ new Map();
  for (const c of collect.tagged) {
    if (c.dt === null) continue;
    byTag.set(c.dt, [...byTag.get(c.dt) || [], c]);
    const sfx = idSuffix(c.dt);
    if (sfx !== null && !expectedIds.has(c.dt)) bySuffix.set(sfx, [...bySuffix.get(sfx) || [], c]);
  }
  const sameText = /* @__PURE__ */ new Map();
  for (const s of specs) {
    const t = specText(s);
    if (t) sameText.set(textKey(t), [...sameText.get(textKey(t)) || [], s]);
  }
  return { byTag, bySuffix, collect, sameText, frames, primaryFrameId, expectedIds };
}
function textUsable(c, spec) {
  const f = c.flags;
  return f.box && f.visible && !f.zeroSize && !f.inClosedDialog && !f.inert && (spec.drawnState !== void 0 || !(f.opacity0 || f.clipped || f.collapsed));
}
var tagVisible = (c) => c.flags.box && c.flags.visible && !c.flags.inClosedDialog;
var shows = (c, spec) => tagVisible(c) && (spec.drawnState !== void 0 || spec.unseen === true || spec.opacity === 0 || !fadedOrClipped(c, spec));
var fadedOrClipped = (c, spec) => c.flags.opacity0 && c.flags.overlay !== true || c.flags.clipped || spec.type === "TEXT" && c.flags.collapsed;
var notShowing = (specs, tagged) => {
  const byTag = /* @__PURE__ */ new Map();
  for (const c of tagged) if (c.dt !== null && tagVisible(c)) getOrInit(byTag, c.dt, () => []).push(c);
  const elsewhere = (s) => {
    if (!s.assetOnly) return void 0;
    const sfx = idSuffix(s.nodeId), cs = [...byTag].flatMap(([dt, c]) => s.aliases?.includes(dt) || sfx !== null && idSuffix(dt) === sfx ? c : []);
    return cs.length ? cs : void 0;
  };
  return specs.filter((s) => {
    const hits = byTag.get(s.nodeId) ?? elsewhere(s);
    return hits !== void 0 && !hits.some((c) => shows(c, s));
  }).map((s) => s.nodeId);
};
var hiddenWhy = (cs) => {
  const n = (p) => cs.filter(p).length;
  const parts = [
    [n((c) => c.flags.inClosedDialog), "in a closed <dialog>"],
    [n((c) => !c.flags.box), "not rendered (display:none)"],
    [n((c) => c.flags.box && !c.flags.visible), "visibility hidden"],
    [n((c) => c.flags.inert), "inert"],
    [n((c) => c.flags.zeroSize), "0\xD70"],
    [n((c) => c.flags.opacity0), "opacity 0"],
    [n((c) => c.flags.clipped || c.flags.collapsed), "in a collapsed box that clips it (no height or width, overflow hidden)"]
  ];
  return parts.filter(([k]) => k > 0).map(([k, w]) => `${k} ${w}`).join(", ");
};
var hiddenTag = (id, hits) => hits.some((c) => c.flags.contents && !c.flags.inClosedDialog) ? `data-dt-node="${id}" is on a display: contents element, which has no box to measure; put it on the element inside that draws the layer` : `hidden: data-dt-node="${id}" is on ${hits.length} element(s), none ${hits.some(tagVisible) ? "showing" : "rendered"} (${hiddenWhy(hits)})`;
function hiddenElsewhere(spec, aliases, pool) {
  const byAlias = aliases.flatMap((a) => pool.byTag.get(a) || []), sfx = idSuffix(spec.nodeId);
  const shared = sfx !== null && [...pool.expectedIds].filter((x) => idSuffix(x) === sfx).length === 1 ? pool.bySuffix.get(sfx) || [] : [];
  const hits = (byAlias.length ? byAlias : shared.length === 1 ? shared : []).filter(tagVisible);
  const dt = hits[0]?.dt;
  return dt == null || hits.some((c) => shows(c, spec)) ? null : hiddenTag(dt, hits.filter((c) => c.dt === dt));
}
function frameOfSpec(spec, pool) {
  const id = spec.frameId ?? pool.primaryFrameId;
  return { id, frame: id === null ? null : pool.frames.get(id) ?? null };
}
function chooseMatch(spec, pool, opts) {
  const id = spec.nodeId;
  const { id: frameId, frame } = frameOfSpec(spec, pool);
  if (frameId !== null && frame === null) return { nodeId: id, why: `frame ${frameId} not rendered (no data-dt-node="${frameId}" and no element of its size that paints)` };
  if (frame && id === frame.nodeId) {
    const hits2 = pool.byTag.get(id) || [];
    if (frame.via === "tag" && hits2.some(tagVisible) && !hits2.some((c) => shows(c, spec))) return { nodeId: id, why: hiddenTag(id, hits2) };
    return { nodeId: id, matchedBy: frame.via === "tag" ? "tag" : "frame", selector: frame.selector, ...frame.via === "tag" ? { selectorCount: hits2.length } : {}, path: frame.path, cand: hits2.find((c) => shows(c, spec)) ?? null };
  }
  const hits = pool.byTag.get(id) || [];
  if (hits.length) {
    const vis = hits.find((c) => shows(c, spec)) ?? (spec.drawnState !== void 0 ? hits.find((c) => c.flags.box && !c.flags.inClosedDialog) : void 0);
    if (vis) return { nodeId: id, matchedBy: "tag", selector: vis.mapped ? vis.path : attrSelector(id), selectorCount: hits.length, path: vis.path, cand: vis };
    const first = hits.find((c) => !c.flags.inClosedDialog);
    if (spec.drawnState === "hover" && first) {
      for (const a of spec.ancestorIds || []) {
        const anc = (pool.byTag.get(a) || []).find((c) => tagVisible(c) && !c.flags.zeroSize);
        if (anc) return { nodeId: id, matchedBy: "tag", selector: first.mapped ? first.path : attrSelector(id), selectorCount: hits.length, path: first.path, cand: first, hoverVia: anc.path };
      }
    }
    return { nodeId: id, why: hiddenTag(id, hits) };
  }
  const sfx = idSuffix(id);
  if (sfx !== null) {
    const shared = (pool.bySuffix.get(sfx) || []).filter((c) => shows(c, spec));
    const only = shared.length === 1 ? shared[0] : void 0;
    if (only && only.dt !== null) return { nodeId: id, matchedBy: "tag-shared-path", selector: attrSelector(only.dt), selectorCount: 1, path: only.path, cand: only };
  }
  const aliases = [...new Set(spec.aliases || [])].filter((a) => a !== id && !pool.expectedIds.has(a));
  if (aliases.length) {
    const hitsA = aliases.flatMap((a) => (pool.byTag.get(a) || []).filter((c) => shows(c, spec)));
    const onlyA = hitsA.length === 1 ? hitsA[0] : void 0;
    if (onlyA && onlyA.dt !== null) return { nodeId: id, matchedBy: "tag-alias", selector: attrSelector(onlyA.dt), selectorCount: 1, path: onlyA.path, cand: onlyA };
    if (hitsA.length > 1) {
      const tags = [...new Set(hitsA.map((c) => c.dt))].join(", ");
      return { nodeId: id, why: `ambiguous: ${hitsA.length} visible elements carry this node's aliases (${tags}) from other screens' exports; tag the one that is this node's with data-dt-node="${id}"` };
    }
  }
  const t = specText(spec);
  let textWhy = null;
  if (t) {
    const found = t.placeholder ? { exact: pool.collect.placeholders[t.text] || [], caseless: [] } : pool.collect.text[t.text] || { exact: [], caseless: [] };
    const nearestTagged = (spec.ancestorIds || []).find((a) => (pool.byTag.get(a) || []).some(tagVisible)) ?? null;
    const sharesAncestor = (c) => !t.placeholder && spec.type === "TEXT" && c.dt !== null && c.dt === nearestTagged && c.ownText === t.text;
    const sameNode = (dt) => (spec.aliases || []).includes(dt) || sfx !== null && idSuffix(dt) === sfx || (spec.ancestorIds || []).includes(dt);
    const otherNode = (c) => !t.placeholder && c.dt !== null && c.dt !== id && !pool.expectedIds.has(c.dt) && !sameNode(c.dt);
    const free = (c) => t.placeholder || c.dt === null || c.dt === id || sharesAncestor(c) || !pool.expectedIds.has(c.dt) && !otherNode(c);
    let all = found.exact.filter(free);
    let cands = all.filter((c) => textUsable(c, spec));
    if (!cands.length && found.caseless.length) {
      all = found.caseless.filter(free);
      cands = all.filter((c) => textUsable(c, spec));
    }
    let scope = null;
    const claimed = (cs) => cs.filter((c) => otherNode(c) && textUsable(c, spec) && (nearestTagged === null || c.taggedAncestors.includes(nearestTagged)));
    const othersWhy = () => {
      const exactOnes = claimed(found.exact), others = exactOnes.length ? exactOnes : claimed(found.caseless), [other] = others;
      return other ? `text '${t.text}' is only on ${others.length === 1 ? "an element" : `${others.length} elements`} tagged as another node (data-dt-node="${other.dt}"${others.length > 1 ? ", \u2026" : ""}, not in this expectation); if that is this node's element, tag it with data-dt-node="${id}"` : null;
    };
    for (const a of spec.ancestorIds || []) {
      if (!(pool.byTag.get(a) || []).some(tagVisible)) continue;
      if (cands.length) {
        const scoped = cands.filter((c) => c.dt === a && (t.placeholder || c.ownText === t.text) || c.taggedAncestors.includes(a));
        if (!scoped.length) return { nodeId: id, why: othersWhy() ?? `text '${t.text}' is not inside data-dt-node="${a}" (its nearest tagged ancestor); tag it with data-dt-node="${id}"` };
        cands = scoped;
        scope = a;
      }
      break;
    }
    const one = cands.length === 1 ? cands[0] : void 0;
    if (one) return { nodeId: id, matchedBy: "text", selector: one.path, selectorCount: 1, path: one.path, cand: one, ...t.placeholder ? { placeholder: true } : {}, ...sharesAncestor(one) && one.dt !== null ? { sharesWith: one.dt } : {} };
    if (cands.length > 1) {
      if (typeof spec.x === "number" && frame) {
        const sx = spec.x, sy = spec.y;
        const dist = (c) => {
          const r = c.rangeRect ?? c.rect;
          return Math.abs(r.x - frame.rect.x - sx) + (typeof sy === "number" ? Math.abs(c.rect.y - frame.rect.y - sy) : 0);
        };
        const ranked = cands.map((c) => ({ c, d: dist(c) })).sort((a, b) => a.d - b.d);
        const [best, second] = ranked;
        if (best && second && second.d - best.d >= 8) return { nodeId: id, matchedBy: "text", selector: best.c.path, selectorCount: 1, path: best.c.path, cand: best.c };
      }
      const peers = (pool.sameText.get(textKey(t)) || []).filter((s) => (scope === null || (s.ancestorIds || []).includes(scope)) && (s.nodeId === id || !(pool.byTag.get(s.nodeId) || []).some(tagVisible)));
      const k = peers.findIndex((s) => s.nodeId === id);
      if (peers.length > 1 && peers.length === cands.length && k !== -1) {
        const c = [...cands].sort((a, b) => a.order - b.order)[k];
        if (c) return { nodeId: id, matchedBy: "text-ordinal", selector: c.path, selectorCount: 1, path: c.path, cand: c };
      }
      textWhy = `text '${t.text}' matched ${cands.length} visible elements${scope ? ` inside data-dt-node="${scope}"` : ""}; tag it with data-dt-node="${id}"`;
    } else if (othersWhy() !== null) {
      textWhy = othersWhy();
    } else if (all.length) {
      textWhy = `hidden: text '${t.text}' is only in ${all.length} element(s) a person cannot see (${hiddenWhy(all)}); tag the visible one with data-dt-node="${id}"`;
    } else {
      textWhy = `no data-dt-node="${id}" and no visible element holds the text '${t.text}'; tag it`;
    }
  }
  if (opts.position) {
    const at = (pool.collect.positions[id] || []).filter((c) => c.flags.box && c.flags.visible && !c.flags.inClosedDialog);
    const only = at.length === 1 ? at[0] : void 0;
    if (only) return { nodeId: id, matchedBy: "position", selector: only.path, selectorCount: 1, path: only.path, cand: only };
    if (at.length > 1 && !textWhy) return { nodeId: id, why: `${at.length} elements sit at this node's box; tag it with data-dt-node="${id}"` };
  }
  return { nodeId: id, why: textWhy ?? (spec.assetOnly ? hiddenElsewhere(spec, aliases, pool) : null) ?? `no data-dt-node and no text; tag it with data-dt-node="${id}"` };
}
function claimOnce(results) {
  const byPath2 = /* @__PURE__ */ new Map();
  const sharers = /* @__PURE__ */ new Map();
  for (const r of results) if (isMatch(r) && r.sharesWith !== void 0 && !r.textOf) sharers.set(r.path, (sharers.get(r.path) || 0) + 1);
  const exempt = (m) => m.placeholder === true || m.textOf === true || m.sharesWith !== void 0 && sharers.get(m.path) === 1;
  for (const r of results) if (isMatch(r) && !exempt(r)) byPath2.set(r.path, [...byPath2.get(r.path) || [], r]);
  const owner = /* @__PURE__ */ new Map();
  for (const [p, ms] of byPath2) {
    if (ms.length < 2) continue;
    owner.set(p, ms.find((m) => m.matchedBy === "tag" && m.cand?.dt === m.nodeId || m.matchedBy === "frame") ?? null);
  }
  return results.map((r) => {
    if (!isMatch(r) || exempt(r) || !owner.has(r.path)) return r;
    const o = owner.get(r.path) ?? null;
    if (o === r) return r;
    const others = (byPath2.get(r.path) || []).filter((m) => m !== r).map((m) => m.nodeId);
    return { nodeId: r.nodeId, why: o ? `its element ${r.selector} is data-dt-node="${o.nodeId}"'s; tag this node's own element with data-dt-node="${r.nodeId}"` : `the same element (${r.selector}) was matched for ${others.length + 1} specs (also ${others.join(", ")}); tag it with data-dt-node="${r.nodeId}"` };
  });
}
function ownerHover(spec, m, byTag) {
  const owner = spec.drawnStateFrom;
  if (owner === void 0 || owner === spec.nodeId) return { kind: "none" };
  const visible = (id) => (byTag.get(id) || []).find((c) => tagVisible(c) && !c.flags.zeroSize);
  const anc = spec.ancestorIds || [];
  const at = anc.indexOf(owner);
  const found = [];
  for (const id of [owner, ...at === -1 ? anc : anc.slice(0, at)]) {
    const c = visible(id);
    if (!c || found.some((f) => f.path === c.path)) continue;
    if (c.path === m.path) {
      if (!found.length) return { kind: "none" };
      continue;
    }
    found.push({ id, path: c.path });
  }
  const [first, ...next] = found;
  return first ? { kind: "owner", id: first.id, path: first.path, next } : { kind: "untagged", owner };
}
function positionBoxes(specs, pool) {
  const out = [];
  for (const s of specs) {
    const f = pool.frames.get(s.frameId ?? pool.primaryFrameId ?? "");
    if (!f || typeof s.x !== "number" || typeof s.y !== "number" || typeof s.width !== "number" || typeof s.height !== "number") continue;
    out.push({ nodeId: s.nodeId, x: f.rect.x + s.x, y: f.rect.y + s.y, w: s.width, h: s.height });
  }
  return out;
}
async function identifyAssets(nodes, read2) {
  const files = /* @__PURE__ */ new Map();
  const fileOf = (src) => getOrInit(files, src, async () => {
    if (src === "") return { why: "the <img> has no source" };
    let bytes;
    try {
      const data = /^data:[^,]*?(;base64)?,(.*)$/s.exec(src);
      if (data) bytes = data[1] ? Buffer.from(data[2] ?? "", "base64") : Buffer.from(decodeURIComponent(data[2] ?? ""), "utf8");
      else if (/^https?:/i.test(src)) bytes = await read2(src);
      else return { why: `its source cannot be read back (${src.split(":")[0]}: URL)` };
    } catch (e) {
      return { why: `its source could not be read: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}` };
    }
    const id = assetIdentity(bytes);
    return id !== null ? { id } : { why: "its file holds nothing to identify" };
  });
  const NO_DRAWING = "its markup has no shape to identify (a <use> sprite, or it draws nothing)";
  const settle2 = async (styles) => {
    const raw = styles?.assetIdentity;
    if (!styles || !raw) return;
    const turned = raw.turned === true ? { turned: true, ...typeof raw.turnedBy === "number" ? { turnedBy: raw.turnedBy } : {} } : {};
    if (raw.from === "svg") {
      const id = svgIdentity(String(raw.markup ?? ""));
      styles.assetIdentity = { from: "svg", ...id !== null ? { id } : { why: NO_DRAWING }, ...turned };
      return;
    }
    if (raw.from !== "img") return;
    const src = String(raw.src ?? "");
    styles.assetIdentity = { from: "img", src: src.startsWith("data:") ? `${src.split(",")[0]},\u2026` : src, ...await fileOf(src), ...turned };
  };
  await Promise.all([...nodes].flatMap((n) => [settle2(n.styles), ...Object.values(n.states ?? {}).map((st) => {
    const bag = "styles" in st ? st.styles : st;
    return settle2(isJsonObject(bag) ? bag : void 0);
  })]));
}
function shapeNode(spec, match, raw, keys) {
  const styles = {};
  const unmeasured = {};
  for (const k of keys) {
    const v = raw.styles[k];
    if (v === void 0 || v === null) {
      styles[k] = null;
      unmeasured[k] = raw.unmeasured[k] || (raw.found ? "the page reported no value" : "the element was gone when measured");
    } else styles[k] = v;
  }
  const from = raw.styles.strokeFrom, align = raw.styles.strokeAlign;
  if (from === "border" || from === "box-shadow" || from === "outline") {
    styles.strokeFrom = from;
    if (from !== "border" && (align === "inside" || align === "outside" || align === "center")) styles.strokeAlign = align;
  }
  if (raw.styles.placeholderSource === "none") styles.placeholderSource = "none";
  const pb = raw.styles.paintedBy;
  if (isPaintedBy(pb)) styles.paintedBy = pb;
  const tt = raw.styles.textTransform;
  if (typeof tt === "string" && tt !== "") styles.textTransform = tt;
  const edges = raw.styles.sharedEdges;
  if (isSharedEdges(edges)) styles.sharedEdges = edges;
  const parts = raw.styles.parts;
  if (isTextParts(parts)) styles.parts = parts;
  const mine = [raw.styles.ownPart];
  if (isTextParts(mine) && mine[0]) styles.ownPart = mine[0];
  if (typeof raw.styles.layersOver === "boolean") styles.layersOver = raw.styles.layersOver;
  return {
    nodeId: spec.nodeId,
    matchedBy: match.matchedBy,
    selector: match.selector,
    ...match.selectorCount !== void 0 ? { selectorCount: match.selectorCount } : {},
    ...raw.textFrom !== void 0 ? { textFrom: raw.textFrom } : {},
    ...raw.textFromMixed ? { textFromMixed: true } : {},
    ...match.textOf ? { partOf: true } : {},
    ...raw.fillSource !== void 0 ? { fillSource: raw.fillSource } : {},
    styles,
    ...Object.keys(unmeasured).length ? { unmeasured } : {},
    ...match.matchedBy === "position" ? { note: "matched by position (\xB12px) \u2014 low confidence; tag it with data-dt-node" } : match.matchedBy === "tag-alias" ? { note: `matched by another screen's id for this node (${match.selector}) \u2014 tag it with data-dt-node="${spec.nodeId}" to make it certain` } : {}
  };
}
function isTextParts(x) {
  return Array.isArray(x) && x.every((p) => isJsonObject(p) && typeof p.text === "string");
}
function isPaintedBy(x) {
  return typeof x === "object" && x !== null && "backgroundColor" in x && typeof x.backgroundColor === "string" && "via" in x && (x.via === "ancestor" || x.via === "child") && "tag" in x && typeof x.tag === "string" && "depth" in x && typeof x.depth === "number" && (!("dt" in x) || typeof x.dt === "string");
}
function isSharedEdges(x) {
  return Array.isArray(x) && x.length === 4 && x.every((side) => Array.isArray(side) && side.every((n) => typeof n === "object" && n !== null && "dt" in n && (n.dt === null || typeof n.dt === "string") && "line" in n && (n.line === null || typeof n.line === "number" && n.line >= 0) && (!("outer" in n) || n.outer === true) && (!("row" in n) || n.row === true) && (!("by" in n) || Array.isArray(n.by) && n.by.every((b) => typeof b === "object" && b !== null && "dt" in b && (b.dt === null || typeof b.dt === "string") && "side" in b && (b.side === 0 || b.side === 1 || b.side === 2 || b.side === 3)))));
}
function nameEdges(styles, matches) {
  if (!styles.sharedEdges) return;
  const known = /* @__PURE__ */ new Map();
  for (const m of matches) if ((m.matchedBy === "tag-alias" || m.matchedBy === "tag-shared-path") && m.cand && m.cand.dt !== null) known.set(m.cand.dt, m.nodeId);
  const nameOf = (dt) => dt === null ? null : known.get(dt) ?? dt;
  styles.sharedEdges = styles.sharedEdges.map((side) => side.map((n) => ({ ...n, dt: nameOf(n.dt), ...n.by ? { by: n.by.map((b) => ({ ...b, dt: nameOf(b.dt) })) } : {} })));
}
function census(nodes, notMeasured) {
  const c = { tag: 0, sharedPath: 0, tagAlias: 0, text: 0, textOrdinal: 0, position: 0, frame: 0, notMeasured: notMeasured.length };
  const KEY = { tag: "tag", "tag-shared-path": "sharedPath", "tag-alias": "tagAlias", text: "text", "text-ordinal": "textOrdinal", position: "position", frame: "frame" };
  const isMatchedBy = (v) => v !== void 0 && Object.hasOwn(KEY, v);
  for (const n of nodes) if (isMatchedBy(n.matchedBy)) c[KEY[n.matchedBy]]++;
  return c;
}

// design-to-code/text-spacing.ts
var r2 = (n) => Math.round(n * 100) / 100;
var SPACE = /[ \u00a0]/;
function charsOf(text) {
  return /[^\u0000-\u02ff]/.test(text) ? Array.from(new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(text), (s) => s.segment) : text.split("");
}
var JOINER = "\u2060";
var unjoined = (text) => text.includes(JOINER) ? text.replaceAll(JOINER, "") : text;
var withHyphen = (text) => text.replace(/\u00ad?$/, "-");
function spacedParts(parts, space, own, plain2 = false, tuned) {
  const highs = new Map(space?.highs ?? []), gaps = new Map(space?.gaps ?? []), joins = new Map(space?.joins ?? []), out = [];
  let at = 0, k = 0, until = parts[0]?.text.length ?? 0, last = null;
  const add = (ch, font, more) => {
    const had = out[out.length - 1], f = font ?? own;
    if (had && last === more) had.text += ch;
    else out.push({ text: ch, ...more ? { font: { ...f, letterSpacing: f.letterSpacing === void 0 ? more : r2(f.letterSpacing + more) } } : font ? { font } : {} });
    last = more;
  };
  const joined = (by, font) => {
    if (!by) return;
    const f = font ?? own, line = f.textDecoration !== void 0 && f.textDecoration !== "";
    if (line) last = null;
    add(JOINER, line ? { ...f, textDecoration: "" } : font, r2(by - (f.letterSpacing ?? 0)));
    if (line) last = null;
  };
  for (const ch of charsOf(parts.map((p) => p.text).join(""))) {
    const by = joins.get(at), before = out[out.length - 1];
    if (by !== void 0 && ch === "\n") {
      if (by) joined(by, parts[k]?.font);
      else if (before) before.text += JOINER;
    }
    while (at >= until && k < parts.length - 1) {
      until += parts[++k]?.text.length ?? 0;
      last = null;
    }
    const font = parts[k]?.font, words = plain2 ? 0 : font ? font.wordSpacing ?? 0 : space?.words ?? own.wordSpacing ?? 0;
    if (by !== void 0 && ch !== "\n") joined(by, font);
    let gap = 0;
    for (const end2 = at + ch.length; at < end2; at++) gap += (gaps.get(at) ?? 0) + (tuned?.get(at) ?? 0);
    const high = highs.get(at - ch.length);
    if (high !== void 0) {
      const f = { ...font ?? own, lineHeight: high }, more = r2(gap + (words && SPACE.test(ch) ? words : 0));
      out.push({ text: by === 0 && ch !== "\n" ? JOINER + ch : ch, font: more ? { ...f, letterSpacing: r2((f.letterSpacing ?? 0) + more) } : f });
      last = null;
    } else add(by === 0 && ch !== "\n" ? JOINER + ch : ch, font, r2(gap + (words && SPACE.test(ch) ? words : 0)));
  }
  const end = joins.get(at), final = out[out.length - 1];
  if (end !== void 0) {
    if (end) joined(end, parts[k]?.font);
    else if (final) final.text += JOINER;
  }
  return out;
}
function spacesOf(parts) {
  const out = [];
  let sum = 0, n = 0, broken = false, any = false;
  for (const p of parts) for (const ch of unjoined(p.text).split("")) {
    if (/\s/.test(ch)) {
      sum += p.letterSpacing ?? 0;
      n++;
      broken ||= ch === "\n";
      continue;
    }
    if (any && n) out.push(broken ? null : r2(sum));
    any = true;
    sum = p.letterSpacing ?? 0;
    n = 0;
    broken = false;
  }
  return out;
}

// bridge/src/gradient-spec.ts
var GRADIENT_KINDS = ["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"];
var isNum = (v) => typeof v === "number" && Number.isFinite(v);
var isGradientKind = (v) => typeof v === "string" && GRADIENT_KINDS.indexOf(v) >= 0;
function isGradientTransform(v) {
  return Array.isArray(v) && v.length === 2 && v.every((row) => Array.isArray(row) && row.length === 3 && row.every(isNum));
}
function gradientTransformProblem(v) {
  if (!isGradientTransform(v)) return "must be two rows of three numbers, [[a, b, c], [d, e, f]] (Figma's gradient transform; [[1, 0, 0], [0, 1, 0]] runs left to right)";
  const [[a, b], [d, e]] = v;
  if (Math.abs(a * e - b * d) < 1e-9) return "has no inverse (its two rows point the same way), so it places no gradient";
  return null;
}
var anchors = (kind) => kind === "GRADIENT_LINEAR" ? [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }] : [{ x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }];
var r6 = (n) => {
  const r = Math.round(n * 1e6) / 1e6;
  return r === 0 ? 0 : r;
};
function widthHandle(kind, start, end) {
  const k = kind === "GRADIENT_LINEAR" ? 0.5 : 1;
  return { x: start.x - (end.y - start.y) * k, y: start.y + (end.x - start.x) * k };
}
function transformOf(kind, h, box) {
  if (!(box.w > 0) || !(box.h > 0)) return null;
  const w = h.width !== void 0 ? h.width : widthHandle(kind, h.start, h.end);
  const unit = (p) => ({ x: p.x / box.w, y: p.y / box.h });
  const s = unit(h.start), e = unit(h.end), q = unit(w);
  const [g0, g1, g2] = anchors(kind);
  const kx = 1 / (g1.x - g0.x), ky = 1 / (g2.y - g0.y);
  const cx = { x: (e.x - s.x) * kx, y: (e.y - s.y) * kx }, cy = { x: (q.x - s.x) * ky, y: (q.y - s.y) * ky };
  const t = { x: s.x - cx.x * g0.x - cy.x * g0.y, y: s.y - cx.y * g0.x - cy.y * g0.y };
  const det = cx.x * cy.y - cy.x * cx.y;
  if (![cx.x, cx.y, cy.x, cy.y, t.x, t.y].every(isNum) || Math.abs(det) < 1e-12) return null;
  const a = cy.y / det, b = -cy.x / det, d = -cx.y / det, e2 = cx.x / det;
  const out = [[r6(a), r6(b), r6(-(a * t.x + b * t.y))], [r6(d), r6(e2), r6(-(d * t.x + e2 * t.y))]];
  return gradientTransformProblem(out) === null ? out : null;
}
function handlesOf(kind, transform, box) {
  if (gradientTransformProblem(transform) !== null) return null;
  const [[a, b, c], [d, e, f]] = transform;
  const det = a * e - b * d;
  const at = (g) => {
    const x = g.x - c, y = g.y - f;
    return { x: (e * x - b * y) / det * box.w, y: (a * y - d * x) / det * box.h };
  };
  const [g0, g1, g2] = anchors(kind);
  return { start: at(g0), end: at(g1), width: at(g2) };
}

// design-to-code/css-paint.ts
var r22 = (n) => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};
var r4 = (n) => {
  const r = Math.round(n * 1e4) / 1e4;
  return r === 0 ? 0 : r;
};
function split(v, sep) {
  const out = [];
  let depth = 0, quote = "", cur = "";
  for (const ch of v) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && !quote && (sep === "," ? ch === "," : /\s/.test(ch))) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
var NUMBER = "-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";
var PX = new RegExp(`^${NUMBER}(?:px)?$`, "i");
var ONE = new RegExp(`^(${NUMBER})(px|%|deg|grad|rad|turn)?$`, "i");
function length(v, base) {
  const m = ONE.exec(v);
  if (m) {
    const n = Number(m[1]), unit = (m[2] ?? "").toLowerCase();
    if (!unit) return n === 0 ? 0 : null;
    return unit === "px" ? n : n / { "%": 100, deg: 360, grad: 400, rad: 2 * Math.PI, turn: 1 }[unit] * base;
  }
  const calc = /^calc\((.*)\)$/is.exec(v);
  if (!calc) return null;
  let sum = 0, sign = 1, next = true;
  for (const t of split(calc[1] ?? "", " ")) {
    if (!next) {
      if (t !== "+" && t !== "-") return null;
      sign = t === "-" ? -1 : 1;
      next = true;
      continue;
    }
    const n = length(t, base);
    if (n === null) return null;
    sum += sign * n;
    next = false;
  }
  return next ? null : sum;
}
var ringOf = (b) => b && b.from === "box-shadow" ? { widths: b.widths, color: b.color, inset: b.align === "inside" } : null;
function entriesOf(v) {
  return /^(none|)$/.test(v.trim()) ? [] : split(v, ",").map((e) => {
    const lens = [], colour = [];
    let inset = false;
    for (const t of split(e, " ")) if (t === "inset") inset = true;
    else if (PX.test(t)) lens.push(parseFloat(t));
    else colour.push(t);
    const [x = 0, y = 0, blur = 0, spread = 0] = lens;
    return { inset, color: parseCssColor(colour.join(" ")), x, y, blur, spread };
  });
}
function isRing(e, ring) {
  const c = parseCssColor(ring.color), at = (n, i) => Math.abs(n - (ring.widths[i] ?? 0)) < 0.011;
  if (!c || e.color && formatHex(c) !== formatHex(e.color) || e.blur !== 0 || e.inset !== ring.inset) return false;
  if (e.x === 0 && e.y === 0) return e.spread > 0 && [0, 1, 2, 3].every((i) => at(e.spread, i));
  return e.inset && e.spread === 0 && e.x === 0 !== (e.y === 0) && at(Math.max(0, e.y), 0) && at(Math.max(0, -e.x), 1) && at(Math.max(0, -e.y), 2) && at(Math.max(0, e.x), 3);
}
function shadowsOf(value, ring = null) {
  const effects = [];
  let unread = false, ringed = false, over = false;
  const entries = entriesOf(value ?? ""), named = ring !== null && entries.some((e) => e.color && isRing(e, ring));
  for (const e of entries) {
    if (!e.color) {
      if (!ring || named || !isRing(e, ring)) unread = true;
      continue;
    }
    if (ring && isRing(e, ring)) {
      ringed = true;
      continue;
    }
    if (e.color.a <= 0) continue;
    if (e.x === 0 && e.y === 0 && e.blur === 0 && e.spread <= 0) continue;
    if (ring && !ringed && e.inset === ring.inset) over = true;
    const spread = r22(e.spread);
    effects.unshift({ type: e.inset ? "inner_shadow" : "drop_shadow", color: formatHex(e.color), offset: { x: r22(e.x), y: r22(e.y) }, radius: r22(e.blur), ...spread ? { spread } : {} });
  }
  return { effects, lost: unread ? ["color"] : [], ...over ? { overRing: true } : {} };
}
var strokeRoom = (b, inset) => ({ inside: inset?.length ? Math.min(...inset) : 0, outside: b && b.from !== "border" && b.align !== "inside" ? Math.max(0, ...b.widths) / (b.align === "center" ? 2 : 1) : 0 });
var spreadBy = (effects, room) => effects.map(({ spread = 0, ...e }) => {
  const s = r22(spread + (e.type === "inner_shadow" ? room.inside : -room.outside));
  return { ...e, ...s ? { spread: s } : {} };
});
var textShadowsOf = (value, fade = 1) => {
  const kept = entriesOf(value ?? "").filter((e) => !e.color || e.color.a > 0);
  return { effects: kept.flatMap((e) => e.color ? [{ type: "drop_shadow", color: formatHex({ ...e.color, a: e.color.a * fade }), offset: { x: r22(e.x), y: r22(e.y) }, radius: r22(e.blur) }] : []).reverse(), lost: kept.some((e) => !e.color) ? ["color"] : [] };
};
var sameRgb = (a, b) => formatHex({ ...a, a: 1 }) === formatHex({ ...b, a: 1 });
function between(a, b, at) {
  const t = b.at > a.at ? (at - a.at) / (b.at - a.at) : 1, alpha = a.color.a * (1 - t) + b.color.a * t;
  const mix = (x, y) => alpha > 0 ? (x * a.color.a * (1 - t) + y * b.color.a * t) / alpha : x;
  return { r: mix(a.color.r, b.color.r), g: mix(a.color.g, b.color.g), b: mix(a.color.b, b.color.b), a: alpha };
}
function colourAt(stops, at) {
  const i = stops.findIndex((s) => s.at > at), a = stops[i - 1], b = stops[i];
  const edge = i === 0 ? stops[0] : stops[stops.length - 1];
  return a && b ? between(a, b, at) : edge?.color ?? { r: 0, g: 0, b: 0, a: 0 };
}
function cut(stops, from, to) {
  const inside = stops.filter((s) => s.at >= from && s.at <= to), first = stops[0], last = stops[stops.length - 1];
  return [...first && first.at < from ? [{ at: from, color: colourAt(stops, from) }] : [], ...inside, ...last && last.at > to ? [{ at: to, color: colourAt(stops, to) }] : []];
}
function stopsOf(parts, size) {
  const all = [];
  let modern = false;
  for (const p of parts) {
    const tokens = split(p, " "), places = [], colour = [];
    for (const t of tokens) {
      const at = size > 0 ? length(t, size) : null;
      if (at !== null) places.push(at / size);
      else colour.push(t);
    }
    if (!colour.length) {
      if (places.length !== 1) return "syntax";
      all.push({ at: places[0] ?? 0, color: null });
      continue;
    }
    const text = colour.join(" "), color = parseCssColor(text);
    if (!color) return /^(?!calc)[a-z-]+\(.*\)$/i.test(text) ? "color" : "syntax";
    if (/^(oklab|oklch|lab|lch|color|color-mix)\(/i.test(text)) modern = true;
    if (places.length > 2) return "syntax";
    if (places.length) for (const at of places) all.push({ at, color });
    else all.push({ at: null, color });
  }
  if (!all.some((s) => s.color)) return "syntax";
  const first = all[0], last = all[all.length - 1];
  if (first && first.at === null) first.at = 0;
  if (last && last.at === null) last.at = 1;
  let far = -Infinity;
  for (const s of all) if (s.at !== null) far = s.at = Math.max(far, s.at);
  for (let i = 0; i < all.length; i++) if (all[i]?.at === null) {
    let j = i;
    while (all[j]?.at === null) j++;
    const from = all[i - 1]?.at ?? 0, to = all[j]?.at ?? 1;
    for (let k = i; k < j; k++) {
      const s = all[k];
      if (s) s.at = from + (to - from) * (k - i + 1) / (j - i + 1);
    }
  }
  const hint = all.some((s, i) => {
    const a = all[i - 1], b = all[i + 1];
    return s.color === null && a?.color && b?.color && formatHex(a.color) !== formatHex(b.color) && Math.abs((s.at ?? 0) - ((a.at ?? 0) + (b.at ?? 0)) / 2) > 5e-4;
  });
  const stops = all.flatMap((s) => s.color ? [{ at: s.at ?? 0, color: s.color }] : []), one = stops[0];
  if (stops.length === 1 && one) stops.push({ ...one, at: Math.max(1, one.at) });
  return { stops, hint, modern };
}
function clear(stops) {
  return stops.flatMap((s, i) => {
    if (s.color.a > 0) return [s];
    const a = stops[i - 1], b = stops[i + 1], left = a && a.color.a > 0 ? a.color : null, right = b && b.color.a > 0 ? b.color : null;
    const as = (c) => ({ at: s.at, color: { ...c, a: 0 } });
    if (left && right) return sameRgb(left, right) ? [as(left)] : [as(left), as(right)];
    return [as(left ?? right ?? s.color)];
  });
}
function place(v, w, h) {
  const t = split(v, " ").map((x2) => x2.toLowerCase()), side = (s) => s !== void 0 && /^(left|right|top|bottom|center)$/.test(s);
  const of = (s, base) => s === void 0 || s === "center" ? base / 2 : s === "left" || s === "top" ? 0 : s === "right" || s === "bottom" ? base : length(s, base);
  let x = null, y = null;
  if (t.length <= 2) {
    const [a = "center", b] = t, turned = /^(top|bottom)$/.test(a) || b !== void 0 && /^(left|right)$/.test(b);
    x = of(turned ? b : a, w);
    y = of(turned ? a : b, h);
  } else {
    const seen = {};
    for (let i = 0; i < t.length; i++) {
      const s = t[i] ?? "", off = t[i + 1];
      if (!side(s)) return null;
      const axis = /^(top|bottom)$/.test(s) || s === "center" && seen.x !== void 0 ? "y" : "x", base = axis === "x" ? w : h, by = off !== void 0 && !side(off) ? length(off, base) : 0;
      if (off !== void 0 && !side(off)) i++;
      const at = of(s, base);
      seen[axis] = by === null || at === null ? null : /^(right|bottom)$/.test(s) ? at - by : at + by;
    }
    x = seen.x ?? null;
    y = seen.y ?? null;
  }
  return x === null || y === null ? null : { x, y };
}
function gradientOn(layer, w, h) {
  const m = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/is.exec(layer);
  if (!m) return "syntax";
  if (m[1]) return "repeating";
  const shape = (m[2] ?? "").toLowerCase(), parts = split(m[3] ?? "", ",");
  const head = parts[0] ?? "", said = /(^|\s)in\s+([a-z0-9-]+)(\s+(?:shorter|longer|increasing|decreasing)\s+hue)?/i.exec(head);
  const about = head.replace(said ? said[0] : /$^/, " ").trim(), headed = said !== null || (shape === "linear" ? /^to\s/i.test(head) || ONE.test(head) || /^calc\(/i.test(head) : shape === "conic" ? /^(from|at)\s/i.test(head) : /^(circle|ellipse|closest|farthest|at\s|calc\()/i.test(head) || ONE.test(split(head, " ")[0] ?? "") && split(head, " ").every((t) => length(t, 1) !== null || /^(at|left|right|top|bottom|center|circle|ellipse)$/i.test(t)));
  const colours = headed ? parts.slice(1) : parts, how = headed ? about : "";
  let kind, start, end, width, size;
  if (shape === "linear") {
    let d;
    const to = /^to\s+(.+)$/i.exec(how);
    if (to) {
      const s = (to[1] ?? "").toLowerCase(), x = /right/.test(s) ? 1 : /left/.test(s) ? -1 : 0, y = /bottom/.test(s) ? 1 : /top/.test(s) ? -1 : 0, far = Math.hypot(w, h);
      d = x && y ? { x: x * h / far, y: y * w / far } : { x, y };
    } else {
      const turn = how ? length(how, 1) : 0.5;
      if (turn === null) return "syntax";
      const a = turn * 2 * Math.PI;
      d = { x: Math.sin(a), y: -Math.cos(a) };
    }
    size = Math.abs(w * d.x) + Math.abs(h * d.y);
    kind = "GRADIENT_LINEAR";
    start = { x: w / 2 - d.x * size / 2, y: h / 2 - d.y * size / 2 };
    end = { x: w / 2 + d.x * size / 2, y: h / 2 + d.y * size / 2 };
  } else {
    const [before = "", at] = how.split(/(?:^|\s)at\s/i), c = place(at ?? "center", w, h);
    if (!c) return "syntax";
    start = c;
    if (shape === "conic") {
      const from = /^\s*from\s+(\S+)\s*$/i.exec(before), turn = from ? length(from[1] ?? "", 1) : before.trim() ? null : 0;
      if (turn === null) return "syntax";
      const a = turn * 2 * Math.PI, r = Math.min(w, h) / 2;
      kind = "GRADIENT_ANGULAR";
      end = { x: c.x + r * Math.sin(a), y: c.y - r * Math.cos(a) };
      size = 1;
    } else {
      const words = split(before.toLowerCase(), " "), sizes = words.filter((t2) => !/^(circle|ellipse|(closest|farthest)-(side|corner))$/.test(t2)), circle = words.includes("circle") || sizes.length === 1 && !words.includes("ellipse");
      const l = Math.abs(c.x), r = Math.abs(w - c.x), t = Math.abs(c.y), b = Math.abs(h - c.y), close = words.some((x) => x.startsWith("closest")), corner = !words.some((x) => x.endsWith("-side")), pick = close ? Math.min : Math.max;
      let rx, ry;
      if (sizes.length) {
        rx = length(sizes[0] ?? "", w);
        ry = sizes.length > 1 ? length(sizes[1] ?? "", h) : rx;
      } else if (circle) rx = ry = corner ? pick(...[l, r].flatMap((x) => [t, b].map((y) => Math.hypot(x, y)))) : pick(l, r, t, b);
      else {
        rx = pick(l, r);
        ry = pick(t, b);
        if (corner && ry > 0) {
          const ratio = rx / ry, [x, y] = [rx, ry];
          rx = Math.hypot(x, y * ratio);
          ry = ratio > 0 ? rx / ratio : 0;
        }
      }
      if (rx === null || ry === null) return "syntax";
      kind = "GRADIENT_RADIAL";
      size = rx;
      if (!(rx > 0) || !(ry > 0)) return "syntax";
      end = { x: c.x + rx, y: c.y };
      width = { x: c.x, y: c.y + ry };
    }
  }
  if (!(size > 0)) return null;
  const read2 = stopsOf(colours, size);
  if (typeof read2 === "string") return read2;
  if (read2.stops.every((s) => s.color.a <= 0)) return null;
  let stops = clear(read2.stops);
  const approx = [];
  const pairs = stops.slice(1).map((b, i) => [stops[i] ?? b, b]).filter(([a, b]) => b.at > a.at && !sameRgb(a.color, b.color));
  if (read2.hint) approx.push("gradient-hint");
  const hued = (s) => Math.max(s.color.r, s.color.g, s.color.b) - Math.min(s.color.r, s.color.g, s.color.b) > 1.5, polar = /^(hsl|hwb|lch|oklch)$/i.test(said?.[2] ?? "");
  const turns = polar && read2.stops.some((b, i) => {
    const a = read2.stops[i - 1];
    if (!a || b.at <= a.at || a.color.a <= 0 && b.color.a <= 0) return false;
    return /longer/i.test(said?.[3] ?? "") ? hued(a) || hued(b) : (a.color.a <= 0 || b.color.a <= 0) && hued(a) && hued(b) && !sameRgb(a.color, b.color);
  });
  if (turns || pairs.length && (said ? !/^srgb$/i.test(said[2] ?? "") : read2.modern)) approx.push("gradient-space");
  if (pairs.some(([a, b]) => Math.abs(a.color.a - b.color.a) > 2e-3)) approx.push("gradient-alpha");
  const first = stops[0]?.at ?? 0, last = stops[stops.length - 1]?.at ?? 1;
  if (kind === "GRADIENT_ANGULAR") {
    stops = cut(stops, 0, 1);
    const a = stops[0], z = stops[stops.length - 1];
    if (a && a.at > 0) stops.unshift({ ...a, at: 0 });
    if (z && z.at < 1) stops.push({ ...z, at: 1 });
  } else {
    if (kind === "GRADIENT_RADIAL" && first < 0) {
      stops = cut(stops, 0, Math.max(1, last));
      const a = stops[0];
      if (stops.length === 1 && a) stops.push({ ...a, at: 1 });
    }
    const lo = Math.min(0, stops[0]?.at ?? 0), hi = Math.max(1, last), along = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    if (lo < 0 || hi > 1) {
      stops = stops.map((s) => ({ ...s, at: (s.at - lo) / (hi - lo) }));
      if (width) width = along(start, width, hi);
      [start, end] = [along(start, end, lo), along(start, end, hi)];
    }
  }
  return { kind, start, end, ...width ? { width } : {}, stops, approx };
}
var onCanvas = (p, edges) => ({ ...p, border: edges?.border ?? [0, 0, 0, 0], padding: edges?.padding ?? [0, 0, 0, 0] });
function backgroundsOf(p, box, canvas) {
  const layers = [], lost = /* @__PURE__ */ new Set(), approx = /* @__PURE__ */ new Set();
  const lists = { size: split(p.size, ","), repeat: split(p.repeat, ","), position: split(p.position, ","), origin: split(p.origin, ","), clip: split(p.clip, ","), attachment: split(p.attachment, ","), blend: split(p.blend, ",") };
  const images = split(p.image, ",");
  const inset = (r, by) => {
    const [t = 0, rt = 0, b = 0, l = 0] = by;
    return { x: r.x + l, y: r.y + t, w: r.w - l - rt, h: r.h - t - b };
  };
  const border = canvas ?? box, inner = inset(border, p.border), content = inset(inner, p.padding);
  const areaOf = (v, other) => v === "border-box" ? border : v === "padding-box" ? inner : v === "content-box" ? content : other;
  const holds = (a, b) => a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.w >= b.x + b.w - 0.5 && a.y + a.h >= b.y + b.h - 0.5;
  images.forEach((layer, i) => {
    if (/^url\(\s*(?!""|''|\))/i.test(layer)) {
      layers.push({ url: true });
      return;
    }
    if (!/gradient\(/i.test(layer)) return;
    const of = (k) => {
      const l = lists[k];
      return l.length ? l[i % l.length] ?? "" : "";
    };
    const area = areaOf(of("origin"), inner), shown = canvas ? box : areaOf(of("clip"), border), size = of("size") || "auto", whole = /^(cover|contain|auto|auto auto)$/.test(size);
    const [sw = "auto", sh = "auto"] = split(size, " "), tw = whole || sw === "auto" ? area.w : length(sw, area.w), th = whole || sh === "auto" ? area.h : length(sh, area.h);
    if (tw === null || th === null) {
      lost.add("syntax");
      return;
    }
    if (!(tw > 0) || !(th > 0) || !(box.w > 0) || !(box.h > 0)) return;
    const drawn = gradientOn(layer, tw, th);
    if (drawn === null) return;
    if (typeof drawn === "string") {
      lost.add(drawn);
      return;
    }
    if (/text/.test(of("clip"))) {
      lost.add("letters");
      return;
    }
    if (/fixed/.test(of("attachment"))) {
      lost.add("fixed");
      return;
    }
    if (!/^(normal|)$/.test(of("blend"))) {
      lost.add("blend");
      return;
    }
    const off = place(of("position") || "0% 0%", area.w - tw, area.h - th);
    if (!off) {
      lost.add("syntax");
      return;
    }
    const tile = { x: area.x + off.x, y: area.y + off.y, w: tw, h: th }, needs = canvas ? box : inner;
    if (!holds(shown, needs) || !holds(tile, needs) || /round/.test(of("repeat")) && !holds(area, tile)) {
      lost.add("tiled");
      return;
    }
    if (!canvas && p.seeThrough && p.border.some((w) => w > 0) && !(holds(tile, box) && holds(shown, box))) approx.add("gradient-edge");
    const move = (q) => ({ x: q.x + tile.x - box.x, y: q.y + tile.y - box.y });
    const transform = transformOf(drawn.kind, { start: move(drawn.start), end: move(drawn.end), ...drawn.width ? { width: move(drawn.width) } : {} }, box);
    if (!transform) {
      lost.add("syntax");
      return;
    }
    for (const a of drawn.approx) approx.add(a);
    layers.push({ type: "gradient", kind: drawn.kind, stops: drawn.stops.map((s) => ({ pos: r4(s.at), color: formatHex(s.color) })), transform });
  });
  return { layers, lost: [...lost], approx: [...approx] };
}
var isGradientLayer = (l) => "type" in l;
function placedGradient(g, box) {
  if (!isGradientKind(g.kind) || !isGradientTransform(g.transform) || !g.stops) return null;
  const h = handlesOf(g.kind, g.transform, box);
  if (!h) return null;
  return {
    kind: g.kind,
    stops: g.stops.map((s) => ({ pos: r4(s.pos), color: s.color ?? "" })),
    at: (g.kind === "GRADIENT_LINEAR" ? [h.start, h.end] : [h.start, h.end, h.width]).map((p) => [r22(p.x), r22(p.y)]),
    box: [r22(box.w), r22(box.h)],
    ...g.opacity !== void 0 && g.opacity < 1 ? { opacity: g.opacity } : {},
    ...g.blend !== void 0 && g.blend !== "normal" ? { blend: g.blend } : {}
  };
}

// design-to-code/probe-runs.ts
function runsByPath(root) {
  const out = /* @__PURE__ */ new Map();
  const walk = (e) => {
    const runs = e.children.filter((c) => c.kind === "run");
    if (runs.length) out.set(e.path, runs);
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  if (root) walk(root);
  return out;
}
function mixedTops(root) {
  const out = /* @__PURE__ */ new Map();
  const walk = (e) => {
    if (e.text?.styles?.box) out.set(e.path, e.text.styles.box.y);
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  if (root) walk(root);
  return out;
}
function textsByPath(root) {
  const out = /* @__PURE__ */ new Map();
  const walk = (e) => {
    if (e.text) out.set(e.path, e.text);
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  if (root) walk(root);
  return out;
}
function boxesByPath(root) {
  const out = /* @__PURE__ */ new Map();
  const add = (list) => {
    for (const b of list ?? []) out.set(b.path, [...out.get(b.path) ?? [], b]);
  };
  const walk = (e) => {
    add(e.text?.paints);
    for (const c of e.children) if (c.kind === "el") walk(c);
    else add(c.paints);
  };
  if (root) walk(root);
  return out;
}
function elsByPath(root) {
  const out = /* @__PURE__ */ new Map();
  const walk = (e) => {
    out.set(e.path, e);
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  if (root) walk(root);
  return out;
}
function putShade(styles, run, e) {
  if (!run && !e?.text && !e?.control) return;
  const { value, fade } = run ?? e?.text ? shadeOf(run ?? e?.text ?? {}) : controlShade(e);
  if (value !== null) styles.shadows = textShadowsOf(value, fade).effects;
  else styles.shadowsMixed = true;
}
var shadeOf = (t) => ({ value: t.textShadow, fade: t.textFade ?? 1 });
var controlShade = (e) => {
  const hint = e?.control?.hint;
  return hint ? { value: hint.textShadow, fade: hint.opacity } : { value: e?.textShadow, fade: 1 };
};
function putPaints(node, w, path18, e, { shot, fit }) {
  const styles = node.styles;
  if (!styles) return;
  const c = w.canvas, page = path18 === w.htmlPath, body = path18 === w.bodyPath && w.root?.path === path18;
  const back = page ? c?.from === "html" ? c.backgrounds && backgroundsOf(c.backgrounds, w.root?.rect ?? c.html, c.html) : c && w.root?.backgrounds && backgroundsOf(onCanvas(w.root.backgrounds, c.edges), w.root.rect, c.html) : body && c ? c.from === "html" && e?.backgrounds ? backgroundsOf(e.backgrounds, c.body) : void 0 : e?.backgrounds && backgroundsOf(e.backgrounds, e.rect);
  if (!page && !e) return;
  const box = page ? w.root?.rect : body && c ? c.body : e?.rect, layers = (back?.layers ?? []).filter(isGradientLayer).reverse();
  if (!shot && box) styles.gradients = layers.flatMap((g) => placedGradient(g, box) ?? []);
  if (layers.length && back && !back.lost.length && back.layers.length === layers.length && w.ground !== void 0 && (page || path18 === w.root?.path) && styles.backgroundColor === null) {
    styles.backgroundColor = w.ground;
    if (node.unmeasured) {
      delete node.unmeasured.backgroundColor;
      if (!Object.keys(node.unmeasured).length) delete node.unmeasured;
    }
  }
  if (page || !e) {
    styles.shadows = [];
    return;
  }
  const widths = (styles.borderWidths ?? []).map((v) => v ?? 0), border = typeof styles.borderColor === "string" && widths.length === 4 ? { widths, color: styles.borderColor, from: styles.strokeFrom ?? "", align: styles.strokeAlign ?? "outside" } : null;
  const filled = shot || e.media !== null || layers.length > 0 || e.backgroundImages.length > 0 || (parseCssColor(styles.backgroundColor)?.a ?? 0) > 0;
  const shadows = filled ? shadowsOf(e.boxShadow, shot ? null : ringOf(border)).effects.filter((s) => s.type === "drop_shadow" || !(shot || e.media)) : [];
  styles.shadows = fit ? spreadBy(shadows, strokeRoom(border, e.insetBorder)) : shadows;
}
function walkCount(w) {
  const draws = {}, add = (k) => {
    draws[k] = (draws[k] ?? 0) + 1;
  };
  let texts = 0;
  draws["inline-box"] = 0;
  const boxes = (list) => {
    for (const b of list ?? []) {
      if (b.background !== null || b.widths.some((v) => v > 0)) add("inline-box");
      b.lost?.forEach(add);
    }
  };
  const walk = (e) => {
    e.dropped.forEach(add);
    e.approximated?.forEach(add);
    if (e.backgroundImages.length) add("background-picture");
    texts += (e.text ? 1 : 0) + e.children.filter((c) => c.kind === "run").length;
    if (e.text?.mixed) add("mixed-inline");
    boxes(e.text?.paints);
    for (const c of e.children) if (c.kind === "el") walk(c);
    else {
      if (c.mixed) add("mixed-inline");
      boxes(c.paints);
    }
  };
  if (w.root) walk(w.root);
  return { elements: w.elements, texts, draws };
}
var runOwner = (of, run) => run.marker?.of ?? of.path;
function sideBearings(letters) {
  const pen = document.createElement("canvas").getContext("2d");
  return letters.map(({ ch, font }) => {
    if (!pen) return { start: 0, end: 0 };
    pen.font = font;
    const m = pen.measureText(ch);
    return { start: -(m.actualBoundingBoxLeft ?? 0), end: m.width - (m.actualBoundingBoxRight ?? m.width) };
  });
}
var caseOf = (transform) => ({ uppercase: "upper", lowercase: "lower", capitalize: "title" })[transform] ?? "";
function spacingOf(run, own) {
  const { space, rect, text } = run, off = space?.from === void 0 || !rect || run.lines <= 1 ? 0 : Math.max(0, rect.x - space.from), left = (v) => Math.round(Math.max(0, v - off) * 100) / 100;
  const more = (space?.indents ?? []).flatMap(([at, by]) => at > 0 ? [[text.slice(0, at).split("\n").length - 1, left(by)]] : []);
  return { spaces: space?.seen ?? onLines(spacesOf(cutParts(run, own)), run), indent: { px: left(space?.indent ?? space?.indents?.find(([at]) => at === 0)?.[1] ?? 0), ...more.length ? { more } : {}, ...run.lines <= 1 ? { oneLine: true } : {} } };
}
function onLines(spaces, run) {
  const starts = new Set((run.fit?.lines ?? []).slice(1).map(([n2]) => n2));
  if (!starts.size || run.fit?.chars !== run.text.replace(/[ \t\n\r\f]+/g, "").length) return spaces;
  let n = 0;
  const words = run.text.trim().split(/\s+/);
  return spaces.map((v, i) => {
    n += words[i]?.length ?? 0;
    return starts.has(n) ? null : v;
  });
}
function lastSpacing(run, parts) {
  const last = parts[parts.length - 1]?.letterSpacing ?? 0, gap = run.space?.gaps?.find(([i]) => i === run.text.trimEnd().length - 1)?.[1] ?? 0;
  return last - gap;
}
function asDrawnText(node, text, path18, frame, mine) {
  const tb = node.styles?.textBox;
  if (tb && text.drawn !== void 0 && typeof tb.x === "number" && typeof tb.w === "number") {
    const r23 = (v) => Math.round(v * 100) / 100, by = text.rect.x - frame.x - tb.x, less = tb.w - text.rect.w;
    if (by > 0.05 || less > 0.05) {
      if (tb.ink) tb.ink = { x: r23(tb.ink.x + by), w: r23(tb.ink.w - less) };
      tb.x = r23(tb.x + by);
      tb.w = r23(text.rect.w);
    }
  }
  if (tb && text.space?.outer && typeof tb.x === "number") tb.x = Math.round((text.space.outer.x - frame.x) * 100) / 100;
  const s = node.styles, own = s?.parts?.find((p) => p.path === path18) ?? mine ?? s?.parts?.[0];
  if (!s || !own) return;
  const words = text.styles ? text.styles.parts.map((p) => p.text).join("") : text.drawn ?? (typeof s.text === "string" ? s.text : s.parts?.map((p) => p.text).join("") ?? ""), run = { ...text, text: words };
  Object.assign(s, spacingOf(run, own));
  if (!text.styles?.fonts.some((f) => f.rule || f.wordSpacing || f.opacity !== void 0) && !text.space?.gaps && !text.space?.words && !text.space?.indents && !text.space?.highs) return;
  s.parts = partsOf(run, own);
  const first = s.parts[0], um = node.unmeasured ?? {};
  if (!first) return;
  const lead = { color: first.color, fontSize: first.size, fontWeight: first.weight, fontFamily: first.family, lineHeight: first.lineHeight, letterSpacing: first.letterSpacing };
  for (const [k, v] of Object.entries(lead)) if (v !== void 0 && v !== null) {
    Object.assign(s, { [k]: v });
    delete um[k];
  }
  if (first.case !== void 0) s.textTransform = { upper: "uppercase", lower: "lowercase", title: "capitalize" }[first.case] ?? "none";
}
function partsOf(run, own) {
  if (run.marker) return [{ ...own, text: run.text, color: run.marker.color || own.color || null, decoration: "", case: "" }];
  const parts = cutParts(run, own).filter((p) => p.text.trim() !== ""), last = parts[parts.length - 1];
  return run.hyphen && last ? [...parts.slice(0, -1), { ...last, text: withHyphen(last.text) }] : parts;
}
function cutParts(run, element) {
  const mine = run.styles ? run.styles.own[0] : run.own?.[0], own = mine === void 0 ? element : { ...element, path: mine };
  const st = run.styles, ruled = st?.fonts.some((f) => f.rule) ? { ruled: true } : {};
  const all = (st?.parts ?? [{ text: run.text }]).map((p) => {
    const f = p.font === void 0 ? void 0 : st?.fonts[p.font];
    if (!f) return { ...own, ...ruled, text: p.text, wordSpacing: run.space?.words ?? 0 };
    const at = f.paths[0] ?? (f.face && !(f.rule && f.family === own.family) ? void 0 : own.path);
    return { wordSpacing: f.wordSpacing ?? 0, ...ruled, text: p.text, color: fadedColor(f.color, f.opacity), size: f.size, weight: f.weight, italic: /italic|oblique/.test(f.style), decoration: f.decoration, family: f.family, letterSpacing: f.letterSpacing, ...f.lineHeight !== null ? { lineHeight: f.lineHeight } : {}, case: caseOf(f.transform), ...at !== void 0 ? { path: at } : {} };
  });
  const { joins: _joins, ...space } = run.space ?? {};
  return spacedParts(all.map((p) => ({ text: p.text, font: p })), space, own).map(({ text, font }) => {
    const { wordSpacing: _w, ...p } = { wordSpacing: 0, ...font ?? own };
    return { ...p, text };
  });
}
function edgeLetters(run, parts) {
  const first = parts[0], last = parts[parts.length - 1];
  if (!first || !last) return null;
  const cased = (p, ch) => {
    const t = run.styles?.fonts.find((f) => f.size === p.size && fadedColor(f.color, f.opacity) === p.color)?.transform;
    return t === "uppercase" ? ch.toUpperCase() : t === "lowercase" ? ch.toLowerCase() : ch;
  };
  const fontOf = (p) => `${p.italic ? "italic " : ""}${p.weight ?? 400} ${p.size ?? 16}px ${p.family ?? "sans-serif"}`;
  const a = Array.from(first.text.trim()), z = Array.from(last.text.trim());
  return [{ ch: cased(first, a[0] ?? ""), font: fontOf(first) }, { ch: cased(last, z[z.length - 1] ?? ""), font: fontOf(last) }];
}
function asRun(node, run, parts, bearings, frame) {
  const s = node.styles;
  if (!s) return;
  const um = node.unmeasured ?? {}, first = parts[0], r23 = (v) => Math.round(v * 100) / 100;
  const set = (key, v) => {
    if (v === void 0 || v === null) return;
    Object.assign(s, { [key]: v });
    delete um[key];
  };
  const text = run.hyphen ? withHyphen(run.text) : run.text;
  set("text", /\n/.test(text) ? text : normText(text));
  const x = run.rect.x - frame.x, ink = bearings ? { x: r23(x + bearings.start), w: r23(run.rect.w - bearings.start - bearings.end - (run.cut === void 0 ? lastSpacing(run, parts) : 0)) } : void 0;
  const line = first?.lineHeight, high = line === void 0 ? 0 : (line - (run.rect.h - (run.lines - 1) * line)) / 2;
  const top = (run.styles?.box?.y ?? run.rect.y - high) - frame.y;
  set("textBox", {
    x: r23((run.space?.outer?.x ?? run.rect.x) - frame.x),
    w: r23(run.rect.w),
    ...top !== void 0 ? { y: r23(top) } : {},
    ...ink ? { ink } : {},
    ...run.unwrapped ? { unwrapped: true } : {},
    ...run.cut !== void 0 ? { slack: { w: 2 * (first?.size ?? 16), why: "the page cuts it off with an ellipsis: where its last letter ends is not read" } } : {}
  });
  if (first) {
    set("color", first.color);
    set("fontSize", first.size);
    set("fontWeight", first.weight);
    set("fontFamily", first.family);
  }
  const f = run.styles?.parts.find((p) => p.text.trim() !== "")?.font, font = f === void 0 ? void 0 : run.styles?.fonts[f];
  if (font) {
    set("lineHeight", font.lineHeight);
    set("letterSpacing", font.letterSpacing);
    if (font.transform) s.textTransform = font.transform;
  }
  if (run.marker) s.textTransform = "none";
  if (run.space && first) set("letterSpacing", first.letterSpacing);
  s.parts = parts;
  if (Object.keys(um).length) node.unmeasured = um;
  else delete node.unmeasured;
}
function asLetterBox(node, letter, frame) {
  asBox(node, { ...letter, tag: "::first-letter", opacity: 1 }, frame);
}
function asInlineBox(node, b, frame) {
  const [tl, tr, br, bl] = b.radius.map((v) => Math.min(v, Math.min(b.rect.w, b.rect.h) / 2));
  asBox(node, { rect: b.rect, background: b.background, border: b.color !== null && b.widths.some((v) => v > 0) ? { widths: b.widths, color: b.color } : null, radius: tl === tr && tl === br && tl === bl ? tl : [tl, tr, br, bl].map((v) => `${v}px`).join(" "), tag: b.tag, opacity: b.opacity }, frame);
}
function asBox(node, letter, frame) {
  const s = node.styles, r23 = (v) => Math.round(v * 100) / 100, b = letter.border;
  if (!s) return;
  const widths = b?.widths ?? [0, 0, 0, 0], one = widths.every((w) => w === widths[0]) ? widths[0] ?? 0 : null;
  const read2 = {
    width: letter.rect.w,
    height: letter.rect.h,
    x: r23(letter.rect.x - frame.x),
    y: r23(letter.rect.y - frame.y),
    backgroundColor: letter.background ?? "rgba(0, 0, 0, 0)",
    borderWidths: widths,
    borderWidth: one,
    borderColor: b?.color ?? null,
    borderRadius: letter.radius,
    tag: letter.tag,
    display: "block",
    opacity: letter.opacity
  };
  Object.assign(s, read2, { strokeFrom: "border" });
  delete s.paintedBy;
  for (const k of Object.keys(read2)) if (s[k] !== null) delete node.unmeasured?.[k];
}
function pathsFound(paths) {
  return paths.filter((p) => window.__dt.find(p) !== null);
}

// design-to-code/reveal-page.ts
import { setTimeout as sleep } from "node:timers/promises";
var QUIET_MS = 500;
var QUIET_CAP_MS = 1e4;
async function revealPage(page, o) {
  const scrolled = await o.run(page.evaluate(scrollThrough, { capMs: o.scrollMs }).catch(() => null), "scrolling through the page");
  const end = Date.now() + o.imageMs();
  const eager = async () => await o.run(page.evaluate(eagerImages), "making the page's images load");
  for (let loading = await eager(); loading > 0 && Date.now() < end; loading = await eager()) await sleep(100);
  await o.run(page.evaluate(`new Promise((done) => {
    let last = Date.now();
    const o = new MutationObserver(() => { last = Date.now(); });
    o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    const start = Date.now();
    const tick = () => { if (Date.now() - last >= ${QUIET_MS} || Date.now() - start >= ${QUIET_CAP_MS}) { o.disconnect(); done(true); } else setTimeout(tick, 50); };
    tick();
  })`).catch(() => void 0), "waiting for a quiet DOM");
  return scrolled;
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
var isNum2 = (x) => typeof x === "number" && Number.isFinite(x);
function isProbeReach(x) {
  return isJsonObject(x) && Array.isArray(x.steps) && x.steps.every(isJsonObject) && typeof x.sha256 === "string" && typeof x.source === "string" && typeof x.url === "string";
}
function isPageOverflow(x) {
  return isJsonObject(x) && isJsonObject(x.viewport) && isNum2(x.viewport.w) && isNum2(x.viewport.h) && isNum2(x.scrollWidth) && isNum2(x.clientWidth) && typeof x.overflowX === "string" && typeof x.scrollable === "boolean" && Array.isArray(x.offenders) && x.offenders.every((o) => isJsonObject(o) && typeof o.path === "string" && (o.dt === null || typeof o.dt === "string") && isNum2(o.right)) && optStr(x.compatMode);
}
var BEHAVIOUR_STATUSES = ["pass", "fail", "warn", "not-run", "unsupported"];
var isBehaviourStatus = (x) => typeof x === "string" && BEHAVIOUR_STATUSES.some((s) => s === x);
function isBehaviourCheck(x) {
  return isJsonObject(x) && typeof x.id === "string" && isBehaviourStatus(x.status) && typeof x.detail === "string";
}
function isMeasuredBehaviour(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? Array.isArray(x.checks) && x.checks.every(isBehaviourCheck) : typeof x.why === "string");
}
var isRect4 = (x) => isJsonObject(x) && isNum2(x.x) && isNum2(x.y) && isNum2(x.w) && isNum2(x.h);
function isMeasuredVisual(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? isNum2(x.differingPct) && isNum2(x.shiftTolerantPct) && Array.isArray(x.regions) : typeof x.why === "string");
}
function isVerifyReferenceImage(x) {
  if (!isJsonObject(x)) return false;
  if (x.usable === false) return (x.path === null || typeof x.path === "string") && typeof x.why === "string";
  return x.usable === true && typeof x.path === "string" && typeof x.sha256 === "string" && isJsonObject(x.png) && isNum2(x.png.w) && isNum2(x.png.h) && isNum2(x.scale) && x.scale > 0 && isJsonObject(x.offset) && isNum2(x.offset.x) && isNum2(x.offset.y) && (x.from === "index" || x.from === "export") && isRect4(x.crop) && optStr(x.colorProfile);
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
import fs2 from "node:fs";

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);
var firstLine = (e) => errMsg(e).split("\n")[0] ?? "";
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

// design-to-code/cli-args.ts
import path3 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// design-to-code/proc.ts
import { spawn, spawnSync } from "node:child_process";
import fs3 from "node:fs";
import os from "node:os";
import path2 from "node:path";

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
  const settle2 = () => {
    if (--st.n === 0) for (const r of st.idle.splice(0)) r();
  };
  s.write = (chunk2, encoding, cb) => {
    const done = typeof encoding === "function" ? encoding : cb;
    const enc = typeof encoding === "function" ? void 0 : encoding;
    if (chunk2.length === 0) return write(chunk2, enc, done);
    st.n++;
    let called = false;
    return write(chunk2, enc, (err) => {
      if (!called) {
        called = true;
        settle2();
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
    return fs3.readFileSync(f);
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
    dir = fs3.mkdtempSync(path2.join(os.tmpdir(), "dt-spawn-"));
  } catch {
  }
  if (dir === null) return piped();
  const outF = path2.join(dir, "out"), errF = path2.join(dir, "err");
  try {
    let out = null, err = null;
    try {
      out = fs3.openSync(outF, "wx+");
      err = fs3.openSync(errF, "wx+");
    } catch {
      if (out !== null) fs3.closeSync(out);
      return piped();
    }
    let s;
    try {
      s = spawnSync(cmd, args, { ...opts, stdio: [stdin, out, err] });
    } finally {
      fs3.closeSync(out);
      fs3.closeSync(err);
    }
    const bytes = readBytes(outF);
    return { ...done(s, bytes.toString("utf8"), readBytes(errF).toString("utf8")), ...o.binary ? { stdoutBytes: bytes } : {} };
  } finally {
    try {
      fs3.rmSync(dir, { recursive: true, force: true });
    } catch {
    }
  }
}
function runSync(cmd, args, o = {}) {
  const valid = (r3) => o.expect === void 0 ? true : o.expect === "stdout" ? r3.stdout.length > 0 : o.expect instanceof RegExp ? o.expect.test(r3.stdout) || o.expect.test(r3.stderr) : o.expect(r3);
  let r = syncOnce(cmd, args, o, 1);
  if (!valid(r) && r.status === 0 && !r.error) {
    if (!o.quiet) process.stderr.write(`[spawn-helper] ${path2.basename(cmd)} ${args.slice(0, 2).join(" ")}: exit 0 but its output failed the check (stdout ${r.stdout.length} B) \u2014 re-running once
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

// design-to-code/probe-steps.ts
var STEP_KINDS = ["click", "waitFor", "goto"];
var isStepKind = (k) => STEP_KINDS.includes(k);
var REFUSED = {
  fill: "a typed value may submit a form when the steps are replayed",
  type: "a typed value may submit a form when the steps are replayed",
  press: "a key press may submit a form when the steps are replayed",
  hover: "a hover is not a navigation (hover-revealed openers are revealed by the probe itself)",
  check: "a checked box is state, not navigation",
  select: "a selected option is state, not navigation"
};
function describeStep(s, i) {
  const [k, v] = Object.entries(s)[0] ?? ["?", ""];
  return `step ${i + 1} {${k}: ${JSON.stringify(v)}}`;
}
function isSameOriginPath(v) {
  return v.startsWith("/") && !v.startsWith("//") && !/[\\\s\u0000-\u001f\u007f]/.test(v);
}
function parseSteps(x) {
  if (isJsonObject(x) && x.navigate === void 0) return { steps: [], noNavigate: true };
  const list = Array.isArray(x) ? x : isJsonObject(x) ? x.navigate : void 0;
  if (!Array.isArray(list)) {
    return { error: isJsonObject(x) ? "holds a `navigate` that is not a list \u2014 pass a JSON array of steps, or a plan with navigate: [...]" : "is not a list of steps (a JSON array, or a plan with navigate: [...])" };
  }
  const steps = [];
  for (const [i, raw] of list.entries()) {
    const at = `step ${i + 1}`;
    if (!isJsonObject(raw)) return { error: `${at} is not an object like {"click": "<selector>"}` };
    const keys = Object.keys(raw);
    const k = keys[0];
    if (keys.length !== 1 || k === void 0) return { error: `${at} has ${keys.length ? `${keys.length} keys (${keys.join(", ")})` : "no key"} \u2014 exactly one of ${STEP_KINDS.join(" / ")}` };
    const v = raw[k];
    if (!isStepKind(k)) {
      const lk = k.toLowerCase();
      const why = Object.hasOwn(REFUSED, k) ? REFUSED[k] : Object.hasOwn(REFUSED, lk) ? REFUSED[lk] : void 0;
      return { error: `${at} {${k}: \u2026} is not a step \u2014 the vocabulary is ${STEP_KINDS.join(" / ")} (navigation only)${why ? `: ${why}` : ""}` };
    }
    if (typeof v !== "string" || v.trim() === "") return { error: `${at} {${k}: \u2026} needs a non-empty string` };
    if (k === "goto" && !isSameOriginPath(v)) return { error: `${at} {goto: ${JSON.stringify(v)}} must be a same-origin path starting with "/" (e.g. "/orders?tab=open") \u2014 never "//" or "/\\", and no backslash, whitespace or control character` };
    steps.push(k === "click" ? { click: v } : k === "waitFor" ? { waitFor: v } : { goto: v });
  }
  return { steps };
}
function stepsSha256(steps) {
  return sha256Hex(canonical(steps));
}

// design-to-code/probe-drive.ts
import { setTimeout as sleep2 } from "node:timers/promises";

// design-to-code/pw-errors.ts
var pwFirstLine = (e) => firstLine(e).trimEnd();
var CLOSED = /Target closed|Target page, context or browser has been closed|Browser has been closed|browser has disconnected|Target crashed|Page crashed/i;
var NAVIGATED = /Execution context was destroyed|frame was detached|Cannot find context with specified id|interrupted by another navigation/i;
var TIMED_OUT = /Timeout \d+\s*ms exceeded/i;
function pwErrorKind(e, page) {
  const name = e instanceof Error ? e.name : "";
  const m = firstLine(e);
  if (page !== void 0 && page.isClosed() || name === "TargetClosedError" || CLOSED.test(m)) return "gone";
  if (name === "TimeoutError") return "timeout";
  if (NAVIGATED.test(m)) return "navigated";
  return TIMED_OUT.test(m) ? "timeout" : "other";
}

// bridge/src/png.ts
import { crc32, deflateSync, inflateSync } from "node:zlib";
var PngError = class extends Error {
};
var SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function chunks(b) {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new PngError("not a PNG (bad signature)");
  const out = [];
  let o = 8;
  while (o + 12 <= buf.length) {
    const len = buf.readUInt32BE(o);
    if (o + 12 + len > buf.length) throw new PngError("truncated PNG chunk");
    const type = buf.toString("latin1", o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    if (crc32(buf.subarray(o + 4, o + 8 + len)) >>> 0 !== buf.readUInt32BE(o + 8 + len)) throw new PngError(`bad CRC in the ${type} chunk`);
    out.push({ type, data });
    o += 12 + len;
    if (type === "IEND") break;
  }
  if (!out.length || out[0]?.type !== "IHDR") throw new PngError("not a PNG (no IHDR)");
  return out;
}
var MAX_DECODE_SIDE = 4096;
var MAX_DECODE_PIXELS = MAX_DECODE_SIDE * MAX_DECODE_SIDE;
function decodePng(b) {
  const cs = chunks(b);
  const d = cs[0]?.data;
  if (!d || d.length < 13) throw new PngError("bad IHDR");
  const w = d.readUInt32BE(0), h = d.readUInt32BE(4), depth = d[8] ?? 0, ct = d[9] ?? 0, interlace = d[12] ?? 0;
  if (depth !== 8 || ct !== 2 && ct !== 6 || interlace !== 0) throw new PngError(`unsupported PNG (colour type ${ct} / depth ${depth}${interlace ? " / interlaced" : ""}) \u2014 only 8-bit RGB / RGBA, not interlaced`);
  if (!w || !h) throw new PngError("empty PNG");
  if (w * h > MAX_DECODE_PIXELS) throw new PngError(`the PNG is ${w}\xD7${h} px \u2014 over the ${MAX_DECODE_SIDE}\xD7${MAX_DECODE_SIDE} pixels this decoder reads`);
  const ch = ct === 6 ? 4 : 3, stride = w * ch;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(cs.filter((c) => c.type === "IDAT").map((c) => c.data)), { maxOutputLength: (stride + 1) * h });
  } catch (e) {
    throw new PngError(`bad image data (${errMsg(e)})`);
  }
  if (raw.length < (stride + 1) * h) throw new PngError("truncated image data");
  const px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] ?? 0, s = y * (stride + 1) + 1, dst = y * stride, prev = dst - stride;
    if (f > 4) throw new PngError(`bad filter type ${f} on row ${y}`);
    for (let i = 0; i < stride; i++) {
      const x = raw[s + i] ?? 0, a = i >= ch ? px[dst + i - ch] ?? 0 : 0, up = y ? px[prev + i] ?? 0 : 0, c = y && i >= ch ? px[prev + i - ch] ?? 0 : 0;
      let v;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + up;
      else if (f === 3) v = x + (a + up >> 1);
      else {
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c);
      }
      px[dst + i] = v & 255;
    }
  }
  if (ch === 4) return { w, h, data: px };
  const data = new Uint8Array(w * h * 4);
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
    data[j] = px[i] ?? 0;
    data[j + 1] = px[i + 1] ?? 0;
    data[j + 2] = px[i + 2] ?? 0;
    data[j + 3] = 255;
  }
  return { w, h, data };
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}
function encodePng(img, alpha = false) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = img.w * (alpha ? 4 : 3) + 1, raw = Buffer.alloc(stride * img.h);
  for (let y = 0; y < img.h; y++) {
    let o = y * stride + 1, i = y * img.w * 4;
    for (let x = 0; x < img.w; x++, i += 4) {
      raw[o++] = img.data[i] ?? 0;
      raw[o++] = img.data[i + 1] ?? 0;
      raw[o++] = img.data[i + 2] ?? 0;
      if (alpha) raw[o++] = img.data[i + 3] ?? 0;
    }
  }
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
}
function crop(img, r) {
  const x0 = Math.max(0, Math.min(img.w, Math.round(r.x))), y0 = Math.max(0, Math.min(img.h, Math.round(r.y)));
  const w = Math.max(0, Math.min(img.w - x0, Math.round(r.w))), h = Math.max(0, Math.min(img.h - y0, Math.round(r.h)));
  if (x0 === 0 && y0 === 0 && w === img.w && h === img.h && img.data.length === w * h * 4) return img;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4), y * w * 4);
  return { w, h, data };
}
function resampleBox(img, w, h) {
  if (w <= 0 || h <= 0) return { w: Math.max(0, w), h: Math.max(0, h), data: new Uint8Array(0) };
  if (w === img.w && h === img.h) return img.data.length === w * h * 4 ? img : { w, h, data: img.data.slice() };
  const spans = (n, m) => {
    const sc = n / m, out = [];
    for (let o = 0; o < m; o++) {
      const a = o * sc, b = (o + 1) * sc, list = [];
      for (let s = Math.floor(a); s < Math.min(n, Math.ceil(b)); s++) {
        const wgt = Math.min(b, s + 1) - Math.max(a, s);
        if (wgt > 1e-9) list.push([s, wgt]);
      }
      out.push(list);
    }
    return out;
  };
  const xs = spans(img.w, w), ys = spans(img.h, h);
  const rows = /* @__PURE__ */ new Map(), spare = [];
  const hRow = (y) => {
    const have = rows.get(y);
    if (have) return have;
    const t = spare.pop() ?? new Float64Array(w * 4);
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, bl = 0, a = 0, tw = 0;
      for (const [s, wgt] of xs[x] ?? []) {
        const i = (y * img.w + s) * 4, al = img.data[i + 3] ?? 0;
        r += (img.data[i] ?? 0) * al * wgt;
        g += (img.data[i + 1] ?? 0) * al * wgt;
        bl += (img.data[i + 2] ?? 0) * al * wgt;
        a += al * wgt;
        tw += wgt;
      }
      const o = x * 4;
      t[o] = r / tw;
      t[o + 1] = g / tw;
      t[o + 2] = bl / tw;
      t[o + 3] = a / tw;
    }
    rows.set(y, t);
    return t;
  };
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const span = ys[y] ?? [], first = span[0]?.[0];
    if (first !== void 0) {
      for (const [s, t] of rows) if (s < first) {
        rows.delete(s);
        spare.push(t);
      }
    }
    const src = span.map(([s]) => hRow(s));
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, bl = 0, a = 0, tw = 0;
      for (let j = 0; j < span.length; j++) {
        const t = src[j], wgt = span[j]?.[1] ?? 0, i = x * 4;
        r += (t?.[i] ?? 0) * wgt;
        g += (t?.[i + 1] ?? 0) * wgt;
        bl += (t?.[i + 2] ?? 0) * wgt;
        a += (t?.[i + 3] ?? 0) * wgt;
        tw += wgt;
      }
      const o = (y * w + x) * 4;
      a /= tw;
      data[o + 3] = Math.round(a);
      if (a > 0) {
        data[o] = Math.round(r / tw / a);
        data[o + 1] = Math.round(g / tw / a);
        data[o + 2] = Math.round(bl / tw / a);
      }
    }
  }
  return { w, h, data };
}

// design-to-code/probe-drive.ts
function readPageOverflow(_arg) {
  const de = document.documentElement, body = document.body;
  const hs = getComputedStyle(de);
  const hx = hs.getPropertyValue("overflow-x"), hy = hs.getPropertyValue("overflow-y");
  const overflowX = hx === "visible" && hy === "visible" && body ? getComputedStyle(body).getPropertyValue("overflow-x") : hx;
  const scrollWidth = de.scrollWidth, clientWidth = de.clientWidth;
  const scrollable = scrollWidth > clientWidth + 1 && overflowX !== "hidden" && overflowX !== "clip";
  const offenders = [];
  if (scrollWidth > clientWidth + 1 && body) {
    const pathOf = window.__dt.path;
    const createsBlock = (cs) => {
      const v = (k) => cs.getPropertyValue(k);
      if (["transform", "translate", "rotate", "scale", "perspective", "filter", "backdrop-filter"].some((k) => {
        const x = v(k);
        return x !== "" && x !== "none";
      })) return true;
      if (v("transform-style") === "preserve-3d") return true;
      return /\b(transform|translate|rotate|scale|perspective|filter|backdrop-filter)\b/.test(v("will-change"));
    };
    const containsAll = (cs) => /\b(layout|paint|strict|content)\b/.test(cs.getPropertyValue("contain")) || ["auto", "hidden"].includes(cs.getPropertyValue("content-visibility"));
    const contained = (el) => {
      const own = getComputedStyle(el).getPropertyValue("position");
      let mode = own === "fixed" ? "fixed" : own === "absolute" ? "absolute" : "flow";
      for (let p = el.parentElement; p && p !== body && p !== de; p = p.parentElement) {
        const cs = getComputedStyle(p);
        const pos = cs.getPropertyValue("position");
        const block = createsBlock(cs), all = containsAll(cs);
        if (mode === "fixed" && !block && !all) continue;
        if (mode === "absolute" && pos === "static" && !block && !all) continue;
        if (all || cs.getPropertyValue("overflow-x") !== "visible") return true;
        mode = pos === "fixed" ? "fixed" : pos === "absolute" ? "absolute" : "flow";
      }
      if (mode !== "fixed") return false;
      return ![body, de].some((x) => {
        const cs = getComputedStyle(x);
        return createsBlock(cs) || containsAll(cs);
      });
    };
    const past = [];
    for (const el of Array.from(body.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      const right = r.right + scrollX;
      if (r.width > 0 && right > clientWidth + 1 && !contained(el)) past.push({ el, right });
    }
    past.sort((a, b) => b.right - a.right);
    const chosen = [];
    for (const p of past) {
      if (chosen.length >= 5) break;
      if (chosen.some((c) => c.contains(p.el))) continue;
      chosen.push(p.el);
      const tagged = p.el.closest("[data-dt-node]");
      offenders.push({ path: pathOf(p.el), dt: tagged ? tagged.getAttribute("data-dt-node") : null, right: Math.round(p.right) });
    }
  }
  return { viewport: { w: innerWidth, h: innerHeight }, scrollWidth, clientWidth, overflowX, scrollable, offenders, compatMode: document.compatMode };
}
function openerState(arg) {
  const dt = window.__dt;
  const pathOf = dt.path;
  const sees = (el2, opacity) => dt.visible(el2, { sized: true, opacity });
  const els = dt.tagged(arg.id);
  const el = els.length === 1 ? els[0] : void 0;
  if (!el) return { count: els.length, path: null, visible: false, disabled: false, hoverPath: null, hoverDt: null };
  const visible = sees(el, true);
  const disabled = el.closest(':disabled, [disabled], [aria-disabled="true" i]') !== null;
  let hoverPath = null, hoverDt = null;
  if (!visible) {
    let plain2 = null;
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (!sees(p, false)) continue;
      const dt2 = p.getAttribute("data-dt-node");
      if (dt2 !== null) {
        hoverPath = pathOf(p);
        hoverDt = dt2;
        break;
      }
      if (!plain2) plain2 = p;
    }
    if (hoverPath === null && plain2) hoverPath = pathOf(plain2);
  }
  return { count: 1, path: pathOf(el), visible, disabled, hoverPath, hoverDt };
}
var DIALOG_CONTRACT = [":modal", "dialog[open]", "[role=dialog]", "[role=alertdialog]", '[aria-modal="true"]', ":popover-open"];
function armDetector(arg) {
  const dt = window.__dt;
  const pathOf = dt.path;
  const seen = (el) => dt.visible(el, { sized: true, opacity: true });
  const before = [];
  for (const s of arg.contract) {
    try {
      for (const el of Array.from(document.querySelectorAll(s))) if (seen(el)) before.push(el);
    } catch {
    }
  }
  const destBefore = arg.destId === null ? [] : Array.from(document.querySelectorAll(dt.tagSel(arg.destId))).filter(seen);
  const roots = Array.from(document.querySelectorAll('dialog[open], [aria-modal="true" i]')).filter((el) => el.getClientRects().length > 0);
  window.__dtDrive = { before, destBefore, destPaths: destBefore.map(pathOf), roots };
  return true;
}
function pollDetector(arg) {
  const st = window.__dtDrive;
  if (!st) return { lost: true, detectedBy: null, opened: null, dest: null };
  const dt = window.__dt;
  const pathOf = dt.path;
  const seen = (el) => dt.visible(el, { sized: true, opacity: true });
  let opened = null, detectedBy = null;
  for (const s of arg.contract) {
    let hits = [];
    try {
      hits = Array.from(document.querySelectorAll(s)).filter((el) => seen(el) && !st.before.includes(el));
    } catch {
      continue;
    }
    const first = hits[0];
    if (first) {
      opened = first;
      detectedBy = s;
      break;
    }
  }
  let dest = null;
  if (arg.destId !== null) {
    const tags = Array.from(document.querySelectorAll(dt.tagSel(arg.destId))).filter(seen);
    const fresh = tags.filter((t) => !st.destBefore.includes(t) && !st.destPaths.includes(pathOf(t)));
    const firstFresh = fresh[0];
    if (opened === null && firstFresh) opened = firstFresh;
    const o = opened;
    dest = { count: tags.length, inside: o !== null && tags.some((t) => t === o || o.contains(t) || t.contains(o) && fresh.includes(t)), newly: fresh.length > 0 };
  }
  if (!opened) return { lost: false, detectedBy: null, opened: null, dest };
  let modal = false;
  try {
    modal = opened.matches(":modal");
  } catch {
  }
  const r = opened.getBoundingClientRect();
  return {
    lost: false,
    detectedBy,
    dest,
    opened: {
      selector: pathOf(opened),
      modal,
      position: getComputedStyle(opened).getPropertyValue("position"),
      rect: { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) },
      scrollY: Math.round(scrollY)
    }
  };
}
function saveScroll(el) {
  const boxes = [];
  for (let p = el.parentElement; p; p = p.parentElement) boxes.push({ el: p, left: p.scrollLeft, top: p.scrollTop });
  window.__dtDriveScroll = { x: scrollX, y: scrollY, boxes };
}
function restoreScroll() {
  const s = window.__dtDriveScroll;
  if (!s) return;
  for (const b of s.boxes) if (b.el.scrollLeft !== b.left || b.el.scrollTop !== b.top) b.el.scrollTo({ left: b.left, top: b.top, behavior: "instant" });
  scrollTo({ left: s.x, top: s.y, behavior: "instant" });
}
function scrollHeld() {
  const s = window.__dtDriveScroll;
  if (!s) return true;
  const near = (a, b) => Math.abs(a - b) < 1;
  return near(scrollX, s.x) && near(scrollY, s.y) && s.boxes.every((b) => near(b.el.scrollLeft, b.left) && near(b.el.scrollTop, b.top));
}
function ownMark(_arg) {
  const o = window.__dtOwn;
  if (!o || !o.box.isConnected || !o.ctl.isConnected) return null;
  const { box, ctl } = o;
  if ((box.getRootNode?.()?.host ?? null) !== null) return { ctl: "its sole control", keep: 0, why: "the opener lies inside a shadow root, where its pixels cannot be compared", scrolled: false };
  const dt = window.__dt;
  const up = dt.parent;
  const active = document.activeElement;
  if (active && active !== document.body) o.focus = active;
  const { w: vw, h: vh } = dt.viewport();
  const r0 = box.getBoundingClientRect();
  if (r0.x < 0 || r0.y < 0 || r0.right > vw || r0.bottom > vh) {
    const boxes = [];
    for (let p = box.parentElement; p; p = p.parentElement) boxes.push({ el: p, left: p.scrollLeft, top: p.scrollTop });
    o.saved = { x: scrollX, y: scrollY, boxes };
    box.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }
  const css = (e, prop) => getComputedStyle(e).getPropertyValue(prop).trim();
  const px = (v) => parseFloat(v) || 0;
  const b = box.getBoundingClientRect(), c = ctl.getBoundingClientRect();
  const x0 = b.x + px(css(box, "border-left-width")), y0 = b.y + px(css(box, "border-top-width"));
  const x1 = b.right - px(css(box, "border-right-width")), y1 = b.bottom - px(css(box, "border-bottom-width"));
  const plainBox = (e) => !/^(IMG|SVG|CANVAS|VIDEO|AUDIO|PICTURE|OBJECT|EMBED|IFRAME|FRAME|FENCEDFRAME|PROGRESS|METER|INPUT|SELECT|TEXTAREA)$/.test(e.tagName.toUpperCase()) && (css(e, "clip-path") === "" || css(e, "clip-path") === "none") && css(e, "background-clip").split(",").every((v) => /^(border-box|padding-box)$/.test(v.trim())) && !/list-item/.test(css(e, "display")) && !e.shadowRoot;
  const plainFill = (e) => ["background-image", "mask-image", "box-shadow", "filter", "backdrop-filter"].every((k) => {
    const v = css(e, k);
    return v === "" || v === "none";
  }) && ["top", "right", "bottom", "left"].every((side) => px(css(e, `border-${side}-width`)) === 0 || css(e, `border-${side}-style`) === "none") && (px(css(e, "outline-width")) === 0 || css(e, "outline-style") === "none");
  box.setAttribute("data-dt-own", "");
  ctl.setAttribute("data-dt-own-ctl", "");
  for (let p = up(box); p; p = up(p)) p.setAttribute("data-dt-own-up", "");
  if (active && active !== document.body && !box.contains(active)) active.setAttribute("data-dt-own-foc", "");
  const roots = [];
  const els = [];
  const todo = [{ e: box, inCtl: false }];
  for (let t = todo.pop(); t; t = todo.pop()) {
    if (els.length >= 2e4) {
      o.roots = roots;
      return { ctl: "", keep: 0, why: "more than 20000 boxes to hide", scrolled: !!o.saved };
    }
    const inCtl = t.inCtl || t.e === ctl;
    if (t.e !== box) els.push({ e: t.e, inCtl });
    const sr = t.e.shadowRoot;
    if (sr) {
      roots.push({ root: sr, inCtl });
      for (const k of Array.from(sr.children)) todo.push({ e: k, inCtl });
    }
    for (const k of Array.from(t.e.children)) todo.push({ e: k, inCtl });
  }
  o.roots = roots;
  o.els = els;
  const all = Array.from(box.querySelectorAll("*"));
  let keep = 0;
  for (let i = 0; i < all.length && i < 2e3; i++) {
    const e = all[i];
    if (!e || e === ctl || ctl.contains(e) || css(e, "visibility") !== "visible" || !plainBox(e)) continue;
    const r = e.getBoundingClientRect();
    const hugs = e.contains(ctl) && r.x >= c.x - 8 && r.y >= c.y - 8 && r.right <= c.right + 8 && r.bottom <= c.bottom + 8;
    const covers2 = r.x <= x0 + 1 && r.y <= y0 + 1 && r.right >= x1 - 1 && r.bottom >= y1 - 1 && plainFill(e);
    if (hugs || covers2) {
      e.setAttribute("data-dt-own-keep", "");
      keep++;
    }
  }
  return { ctl: dt.describe(ctl, ["type", "role", "aria-label"]), keep, why: null, scrolled: !!o.saved };
}
function ownShot(arg) {
  const o = window.__dtOwn;
  const no = (why) => ({ clip: null, why, keep: [] });
  if (!o) return no("the probe lost the opener it compares");
  const hi = "#dt-own-0#dt-own-0#dt-own-0";
  const lift = (sel) => `:is(${sel}, ${hi})`;
  const H = "{ visibility: hidden !important; transition: none !important; }";
  const pseudos = (sel) => [sel, `${sel}::before`, `${sel}::after`].join(", ");
  const EXTRA_PSEUDOS = ["::placeholder", "::file-selector-button", "::details-content", "::scroll-button(*)", "::scroll-marker", "::scroll-marker-group"];
  const extra = (sel) => EXTRA_PSEUDOS.map((ps) => `${sel}${ps} { visibility: hidden !important; transition: none !important;${ps === "::placeholder" ? " color: transparent !important;" : ""} }`).join("\n");
  if (arg.shot !== "A" && Array.from(o.box.querySelectorAll(":not([data-dt-own-in])")).some((e) => !o.ctl.contains(e))) return no("the opener's content changed while it was compared (an element mounted in it during the screenshots)");
  for (const e of Array.from(o.box.querySelectorAll("*"))) if (!e.hasAttribute("data-dt-own-in")) e.setAttribute("data-dt-own-in", "");
  for (const e of Array.from(o.ctl.querySelectorAll("*"))) if (!e.hasAttribute("data-dt-own-cin")) e.setAttribute("data-dt-own-cin", "");
  const notOwn = lift(":not([data-dt-own], [data-dt-own-in], [data-dt-own-foc])");
  const own = lift("[data-dt-own]");
  const inner = lift("[data-dt-own-in]");
  const foc = lift("[data-dt-own-foc]");
  const SHOW = "{ visibility: visible !important; transition: none !important; }";
  const outside = [
    `${pseudos(notOwn)} ${H}`,
    `${foc} ${SHOW}`,
    `${foc}::before, ${foc}::after ${H}`,
    extra(foc),
    `${lift("[data-dt-own-up]")} { background: none !important; }`
  ].join("\n");
  const shown = `${own} ${SHOW}`;
  const content = [`${[inner, `${own}::before`, `${own}::after`, `${inner}::before`, `${inner}::after`].join(", ")} ${H}`, extra(inner), extra(own)].join("\n");
  const kept = `:is([data-dt-own-keep], ${hi}#dt-own-0) { visibility: visible !important; transition: none !important; }`;
  const flat = `${lift(":is([data-dt-own-up], [data-dt-own])")} { filter: none !important; clip-path: none !important; mask: none !important; backdrop-filter: none !important; }`;
  const ctl = lift("[data-dt-own-ctl]"), ctlIn = lift("[data-dt-own-cin]");
  const text = arg.shot === "A" ? `${outside}
${shown}
${[ctl, ctlIn].map(pseudos).join(", ")} ${H}
${extra(ctl)}
${extra(ctlIn)}` : arg.shot === "B" ? `${outside}
${shown}
${content}
${own}::marker { color: transparent !important; }
${kept}` : arg.shot === "K" ? `${outside}
${content}
${own} ${H}
${kept}
${flat}` : `${outside}
${content}
${own} ${H}
${flat}`;
  if (!o.sheet) {
    o.sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, o.sheet];
  }
  o.sheet.replaceSync(text);
  const roots = o.roots ?? [];
  if (roots.length && !o.rootSheet) {
    o.rootSheet = new CSSStyleSheet();
    o.rootSheet.replaceSync(`${pseudos(lift("*"))} ${H}`);
  }
  const rootSheet = o.rootSheet;
  for (const { root, inCtl } of roots) {
    if (!rootSheet) break;
    const rest = root.adoptedStyleSheets.filter((x) => x !== rootSheet);
    root.adoptedStyleSheets = arg.shot !== "A" || inCtl ? [...rest, rootSheet] : rest;
  }
  const vis = (e, pseudo = null) => getComputedStyle(e, pseudo).getPropertyValue("visibility");
  const name = (e) => `<${e.tagName.toLowerCase()}>`;
  const beat = "against the probe's hiding rule (an inline or cascade-layer !important)";
  if (o.ctl.isConnected && o.ctl.getClientRects().length > 0 && vis(o.ctl) !== "hidden") return no(`the page kept its control showing ${beat}`);
  if (arg.shot !== "A" && vis(o.box, "::before") !== "hidden") return no(`the page kept the opener's own ::before showing ${beat}`);
  if (arg.shot !== "A" && vis(o.box, "::after") !== "hidden") return no(`the page kept the opener's own ::after showing ${beat}`);
  if ((arg.shot === "K" || arg.shot === "N") && vis(o.box) !== "hidden") return no(`the page kept the opener showing ${beat}`);
  const st = (e, prop, pseudo = null) => getComputedStyle(e, pseudo).getPropertyValue(prop).trim();
  const generated = (e, ps) => !/^(none|normal)?$/.test(st(e, "content", ps));
  const others = (e) => ["::first-letter", ...EXTRA_PSEUDOS].filter((ps) => ps === "::first-letter" ? Array.from(e.childNodes).some((t) => t.nodeType === 3 && /\S/.test(t.nodeValue ?? "")) : ps === "::placeholder" ? /^(INPUT|TEXTAREA)$/.test(e.tagName.toUpperCase()) && e.hasAttribute("placeholder") : ps === "::file-selector-button" ? e.tagName.toUpperCase() === "INPUT" && (e.getAttribute("type") ?? "").toLowerCase() === "file" : ps === "::details-content" ? e.tagName.toUpperCase() === "DETAILS" : ps === "::scroll-marker-group" ? !/^(none)?$/.test(st(e, "scroll-marker-group")) : generated(e, ps));
  if (arg.shot !== "A") {
    for (const ps of others(o.box)) if (vis(o.box, ps) !== "hidden") return no(`the page kept the opener's own ${ps} showing ${beat}`);
  }
  for (const { e, inCtl } of o.els ?? []) {
    if (!e.isConnected || arg.shot === "A" && !inCtl || arg.shot !== "A" && arg.shot !== "N" && e.hasAttribute("data-dt-own-keep")) continue;
    if (vis(e) !== "hidden") return no(`the page kept ${name(e)} inside the opener showing ${beat}`);
    for (const ps of ["::before", "::after"]) {
      const c = getComputedStyle(e, ps).getPropertyValue("content");
      if (c !== "none" && c !== "normal" && vis(e, ps) !== "hidden") return no(`the page kept a ${ps} inside the opener showing ${beat}`);
    }
    for (const ps of others(e)) if (vis(e, ps) !== "hidden") return no(`the page kept a ${ps} inside the opener showing ${beat}`);
  }
  const de = document.documentElement;
  const vw = Math.min(de.clientWidth || innerWidth, innerWidth), vh = Math.min(de.clientHeight || innerHeight, innerHeight);
  const r = o.box.getBoundingClientRect();
  const cx0 = Math.max(0, Math.floor(r.x)), cy0 = Math.max(0, Math.floor(r.y)), cx1 = Math.min(vw, Math.ceil(r.right)), cy1 = Math.min(vh, Math.ceil(r.bottom));
  if (cx1 - cx0 < 1 || cy1 - cy0 < 1) return no("nothing of the opener is on screen to compare");
  const keep = [];
  if (arg.shot === "K") {
    const len = (t, size) => t.endsWith("%") ? (parseFloat(t) || 0) / 100 * size : parseFloat(t) || 0;
    const shape = (p, inner2) => {
      const pr = p.getBoundingClientRect();
      const w = pr.width, h = pr.height;
      const r3 = [];
      for (const k of ["top-left", "top-right", "bottom-right", "bottom-left"]) {
        const v = st(p, `border-${k}-radius`).split(/\s+/);
        r3.push(len(v[0] ?? "0", w), len(v[1] ?? v[0] ?? "0", h));
      }
      const f = Math.min(1, ...[[0, 2, w], [6, 4, w], [1, 7, h], [3, 5, h]].map(([i = 0, j = 0, side = 0]) => {
        const sum = (r3[i] ?? 0) + (r3[j] ?? 0);
        return sum > 0 ? side / sum : 1;
      }));
      const sc = r3.map((v) => v * f);
      if (!inner2) return { x: pr.x, y: pr.y, right: pr.right, bottom: pr.bottom, r: sc };
      const bt = parseFloat(st(p, "border-top-width")) || 0, brw = parseFloat(st(p, "border-right-width")) || 0, bb = parseFloat(st(p, "border-bottom-width")) || 0, bl = parseFloat(st(p, "border-left-width")) || 0;
      const cut2 = [bl, bt, brw, bt, brw, bb, bl, bb];
      return { x: pr.x + bl, y: pr.y + bt, right: pr.right - brw, bottom: pr.bottom - bb, r: sc.map((v, i) => Math.max(0, v - (cut2[i] ?? 0))) };
    };
    for (const e of Array.from(document.querySelectorAll("[data-dt-own-keep]"))) {
      const q = e.getBoundingClientRect();
      const shapes = [shape(e, false)];
      for (let p = e === o.box ? null : e.parentElement; p; p = p === o.box ? null : p.parentElement) {
        if (st(p, "overflow-x") !== "visible" || st(p, "overflow-y") !== "visible") shapes.push(shape(p, true));
      }
      const bg = st(e, "background-color");
      const filled = !(bg === "" || /^(transparent|rgba\(.*,\s*0\)|.*\/\s*0\))$/.test(bg));
      keep.push({ x: q.x, y: q.y, right: q.right, bottom: q.bottom, filled, shapes });
    }
  }
  return { clip: { x: cx0, y: cy0, width: cx1 - cx0, height: cy1 - cy0 }, why: null, keep };
}
function ownWhy(_arg) {
  return window.__dtOwnWhy ?? null;
}
function tipPreMark(_arg) {
  if (window.__dtTipPre) return false;
  const pre = /* @__PURE__ */ new WeakSet();
  const vis = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const todo = [document.documentElement];
  let n = 0;
  for (let e = todo.pop(); e; e = todo.pop()) {
    if (++n > 5e5) {
      window.__dtTipPre = null;
      return false;
    }
    for (const k of Array.from(e.children)) todo.push(k);
    const sr = e.shadowRoot;
    if (sr) for (const k of Array.from(sr.children)) todo.push(k);
    if ((e.getAttribute("role") ?? "").trim().split(/\s+/)[0]?.toLowerCase() !== "tooltip" && !e.getAttribute("id")) continue;
    if (!e.checkVisibility({ opacityProperty: true })) continue;
    if (vis(e)) {
      pre.add(e);
      continue;
    }
    const d = e.querySelectorAll("*");
    if (d.length > 2e3 || Array.from(d).some(vis)) pre.add(e);
  }
  window.__dtTipPre = pre;
  return true;
}
function ownClear(_arg) {
  const o = window.__dtOwn;
  if (o && o.sheet) {
    const sheet = o.sheet;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sheet);
  }
  if (o && o.rootSheet && o.roots) {
    const sheet = o.rootSheet;
    for (const { root } of o.roots) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== sheet);
  }
  for (const e of Array.from(document.querySelectorAll("[data-dt-own], [data-dt-own-ctl], [data-dt-own-keep], [data-dt-own-up], [data-dt-own-foc], [data-dt-own-in], [data-dt-own-cin]"))) {
    e.removeAttribute("data-dt-own-foc");
    e.removeAttribute("data-dt-own-in");
    e.removeAttribute("data-dt-own-cin");
    e.removeAttribute("data-dt-own");
    e.removeAttribute("data-dt-own-ctl");
    e.removeAttribute("data-dt-own-keep");
    e.removeAttribute("data-dt-own-up");
  }
  if (o && o.saved) {
    for (const b of o.saved.boxes) if (b.el.scrollLeft !== b.left || b.el.scrollTop !== b.top) b.el.scrollTo({ left: b.left, top: b.top, behavior: "instant" });
    scrollTo({ left: o.saved.x, top: o.saved.y, behavior: "instant" });
  }
  if (o && o.focus && o.focus.isConnected && document.activeElement !== o.focus) o.focus.focus({ preventScroll: true });
  window.__dtOwn = null;
  return true;
}
function syntheticClick(path18) {
  const el = window.__dt.find(path18);
  if (!el) return false;
  el.click();
  return true;
}
function submitGuard(el) {
  const why = (target) => {
    const ctl = target.closest("button, input") || target;
    const tag = ctl.tagName.toLowerCase();
    const type = (ctl.getAttribute("type") || "").toLowerCase();
    if (type === "submit") return `<${tag} type=submit>`;
    if (tag === "input" && type === "image") return "<input type=image>";
    if (tag === "button" && !ctl.hasAttribute("type") && ctl.form) return "a <button> without a type inside a <form> (it submits)";
    return null;
  };
  const own = why(el);
  if (own !== null) return own;
  const dt = window.__dt;
  const pt = dt.clickPoint(el);
  if (!pt) return null;
  const { onScreen, x: cx, y: cy } = pt;
  const at = [];
  const hit = onScreen ? dt.hitAt(cx, cy) : null;
  if (hit && hit !== el && dt.within(hit, el)) at.push(hit);
  else if (!hit) {
    for (const c of Array.from(el.querySelectorAll("button, input"))) {
      const b = c.getBoundingClientRect();
      if (b.width > 0 && b.height > 0 && cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height && c.checkVisibility({ visibilityProperty: true })) at.push(c);
    }
  }
  for (const t of at) {
    const w = why(t);
    if (w !== null) return `${w} at its click point`;
  }
  return null;
}
function clickPointControl(el, arg) {
  const mark = !!arg && arg.mark;
  if (mark) {
    window.__dtOwn = null;
    window.__dtOwnWhy = null;
  }
  const FOC = "a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]";
  const BTN = "button, a[href], summary, [role=button i], [role=link i], [role=menuitem i], [role=tab i]";
  const ACT = `${BTN}, [role=checkbox i], [role=switch i], [role=radio i], [role=option i], [role=menuitemcheckbox i], [role=menuitemradio i], input[type=checkbox i], input[type=radio i], input[type=submit i], input[type=button i], input[type=image i], input[type=reset i], input[type=file i]`;
  const self = el.matches(FOC);
  const dt = window.__dt;
  const pt = dt.clickPoint(el);
  if (!pt) return null;
  const { onScreen, x: cx, y: cy } = pt;
  const inner = Array.from(el.querySelectorAll(FOC));
  const up = dt.parent;
  const framed = (e) => /^(IFRAME|FRAME|OBJECT|EMBED|FENCEDFRAME)$/.test(e.tagName.toUpperCase());
  const pick = (e) => e.tagName.toUpperCase() === "LABEL" ? e.control ?? null : e.matches(FOC) || e.matches(ACT) || framed(e) ? e : null;
  const presses = (e) => !!e && (e.matches(ACT) || framed(e));
  let at = null;
  if (onScreen) {
    const from = dt.hitAt(cx, cy);
    let found = null;
    for (let p = from; p; p = up(p)) {
      if (p === el) {
        at = found;
        break;
      }
      if (presses(found)) continue;
      const k = pick(p);
      if (k && (!found || presses(k))) found = k;
    }
  } else {
    const holds = Array.from(el.querySelectorAll(`${FOC}, ${ACT}, label, frame, object, embed, fencedframe`)).filter((c) => {
      const b = c.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && cx >= b.x && cx <= b.right && cy >= b.y && cy <= b.bottom;
    });
    for (const h of holds) {
      const k = pick(h);
      if (k && (!presses(at) || presses(k))) at = k;
    }
  }
  if (!presses(at)) return null;
  if (!self && inner.length === 1 && inner[0] === at && at.matches(BTN)) {
    const own = dt.ownContent(el, at);
    if (own === null) {
      if (mark) window.__dtOwn = { box: el, ctl: at };
      return null;
    }
    if (mark) window.__dtOwnWhy = `its own content: ${own}`;
  }
  return dt.describe(at, ["type", "role", "aria-label"]);
}
var OVERLAY_ACTIONS = /* @__PURE__ */ new Set(["overlay", "swap"]);
var CLICK_TRIGGERS = /* @__PURE__ */ new Set(["on_click", "on_press"]);
function drivable(exp) {
  const hidden = new Set(exp.hidden && exp.hidden.ids || []);
  const keys = /* @__PURE__ */ new Set();
  const rows = (exp.interactions || []).filter((r) => {
    if (hidden.has(r.nodeId)) return false;
    const trigger = String(r.trigger).toLowerCase();
    const ok2 = CLICK_TRIGGERS.has(trigger) && (OVERLAY_ACTIONS.has(String(r.action).toLowerCase()) || r.source === "plan" && r.expect === "dialog");
    const key = `${r.nodeId}|${trigger}`;
    if (!ok2 || keys.has(key)) return false;
    keys.add(key);
    return true;
  });
  return [...rows.filter((r) => r.destinationExported !== false), ...rows.filter((r) => r.destinationExported === false)];
}
function classifyOutcome(action, read2) {
  const destNew = !!(read2.dest && read2.dest.newly);
  if (String(action).toLowerCase() === "swap") {
    if (destNew) return { outcome: "selector-appeared", detectedBy: read2.detectedBy ?? "destination-tag" };
    return read2.detectedBy ? { outcome: "dialog-opened", detectedBy: read2.detectedBy } : { outcome: "none" };
  }
  if (read2.detectedBy) return { outcome: "dialog-opened", detectedBy: read2.detectedBy };
  if (destNew && read2.opened) return { outcome: "selector-appeared", detectedBy: "destination-tag" };
  return { outcome: "none" };
}
var ALLOWED = { overlay: ["dialog-opened", "selector-appeared"], swap: ["state-changed", "selector-appeared"] };
function judge(action, e) {
  const missing = [];
  const allowed = ALLOWED[String(action).toLowerCase()] ?? ALLOWED.overlay ?? [];
  if (e.selectorCount !== 1) missing.push(`the opener matched ${e.selectorCount ?? 0} element(s)`);
  if (e.outcome === void 0 || !allowed.includes(e.outcome)) missing.push(e.outcome === "none" || e.outcome === void 0 ? "nothing of the dialog contract opened within 2 s" : `outcome ${e.outcome} is not one a ${action} produces`);
  if (e.navEvents !== 0) missing.push(`${e.navEvents ?? "?"} document load(s) during the interaction`);
  if (!e.destination) missing.push("no destination frame id to look for");
  else if (!e.destination.inside) missing.push(e.destination.count ? `the destination tag data-dt-node="${e.destination.nodeId}" is not inside the opened element` : `no visible element is tagged with the destination data-dt-node="${e.destination.nodeId}" \u2014 tag the dialog's root with it`);
  if (e.activation !== "mouse" && e.activation !== "tap") missing.push("synthetic click (headless) \u2014 not a user activation");
  return { ok: missing.length ? null : true, missing };
}
var raf2 = (page) => page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
var notRun = (row, detail, extra) => ({ nodeId: row.nodeId, trigger: row.trigger, ok: null, detail: `not-run: ${detail}`, ...extra });
function shapeDistance(q, px, py) {
  const hw = (q.right - q.x) / 2, hh = (q.bottom - q.y) / 2, dx = px - (q.x + hw), dy = py - (q.y + hh);
  const i = dy < 0 ? dx < 0 ? 0 : 1 : dx < 0 ? 3 : 2;
  const rx = q.r[2 * i] ?? 0, ry = q.r[2 * i + 1] ?? 0;
  const ax = Math.abs(dx), ay = Math.abs(dy), qx = ax - (hw - rx), qy = ay - (hh - ry);
  if (rx > 0 && ry > 0 && qx > 0 && qy > 0) {
    const f = (qx / rx) ** 2 + (qy / ry) ** 2 - 1, g = 2 * Math.hypot(qx / (rx * rx), qy / (ry * ry));
    return g > 0 ? f / g : -Math.min(rx, ry);
  }
  return Math.max(ax - hw, ay - hh);
}
var KEPT_EDGE_PX = 1.5;
function plainKept(k, n, clip, keep) {
  if (k.w !== n.w || k.h !== n.h) return "the two screenshots differ in size";
  const filled = keep.filter((r) => r.filled).map((r) => ({
    // pixel columns / rows, clip-relative, that can hold a part of it: [ox0, ox1) × [oy0, oy1)
    ox0: Math.floor(r.x - clip.x) - 2,
    ox1: Math.ceil(r.right - clip.x) + 2,
    oy0: Math.floor(r.y - clip.y) - 2,
    oy1: Math.ceil(r.bottom - clip.y) + 2,
    shapes: r.shapes,
    mx: Math.floor((r.x + r.right) / 2 - clip.x),
    my: Math.floor((r.y + r.bottom) / 2 - clip.y)
  }));
  const at = (img, x, y, c) => img.data[(y * k.w + x) * 4 + c] ?? 0;
  const near = (x, y, col, tol) => [0, 1, 2].every((c) => Math.abs(at(k, x, y, c) - (col[c] ?? 0)) <= tol);
  const f0 = filled[0];
  const C = f0 ? [0, 1, 2].map((c) => at(k, Math.min(k.w - 1, Math.max(0, f0.mx)), Math.min(k.h - 1, Math.max(0, f0.my)), c)) : [];
  for (let y = 0; y < k.h; y++) {
    for (let x = 0; x < k.w; x++) {
      const N = [0, 1, 2].map((c) => at(n, x, y, c));
      let zone = "out";
      for (const f of filled) {
        if (x < f.ox0 || x >= f.ox1 || y < f.oy0 || y >= f.oy1) continue;
        const px = x + 0.5 + clip.x, py = y + 0.5 + clip.y;
        let sd = -Infinity;
        for (const q of f.shapes) sd = Math.max(sd, shapeDistance(q, px, py));
        if (sd <= -KEPT_EDGE_PX) {
          zone = "core";
          break;
        }
        if (sd < KEPT_EDGE_PX) zone = "band";
      }
      if (zone === "out") {
        if (!near(x, y, N, 1)) return `a kept box paints outside itself (at ${x}, ${y} of the opener)`;
        continue;
      }
      if (zone === "core") {
        if (!near(x, y, C, 1)) return `a kept box does not paint one plain colour (at ${x}, ${y} of the opener)`;
        continue;
      }
      const d = [0, 1, 2].map((c) => (C[c] ?? 0) - (N[c] ?? 0));
      const big = [0, 1, 2].reduce((m, c) => Math.abs(d[c] ?? 0) > Math.abs(d[m] ?? 0) ? c : m, 0);
      const db = d[big] ?? 0;
      if (Math.abs(db) <= 3) {
        if (!near(x, y, N, 3)) return `a kept box's edge is not a blend of its colour (at ${x}, ${y} of the opener)`;
        continue;
      }
      const t = (at(k, x, y, big) - (N[big] ?? 0)) / db;
      if (t < -0.02 || t > 1.02 || ![0, 1, 2].every((c) => Math.abs((N[c] ?? 0) + t * (d[c] ?? 0) - at(k, x, y, c)) <= 3)) return `a kept box's edge is not a blend of its colour (at ${x}, ${y} of the opener)`;
    }
  }
  return null;
}
var OWN_SHOT_MS = 5e3;
async function ownPixels(page, o) {
  let ctl = "its sole control";
  try {
    const m = await page.evaluate(ownMark, null);
    if (m === null) return null;
    if (m.why !== null) return { ctl, why: m.why };
    ctl = m.ctl;
    if (o.park) await page.mouse.move(0, 0);
    const shot = async (s, want) => {
      const arg = { shot: s };
      const r = await page.evaluate(ownShot, arg);
      if (r.clip === null) return r.why ?? "nothing of the opener is on screen to compare";
      if (want && JSON.stringify(r.clip) !== JSON.stringify(want)) return "the opener moved between the screenshots";
      if (s === "A" && (o.park || m.scrolled)) await raf2(page);
      return { png: await page.screenshot({ clip: r.clip, animations: "disabled", caret: "hide", scale: "css", timeout: OWN_SHOT_MS }), clip: r.clip, keep: r.keep };
    };
    const a = await shot("A");
    if (typeof a === "string") return { ctl, why: a };
    const b = await shot("B", a.clip);
    if (typeof b === "string") return { ctl, why: b };
    if (!a.png.equals(b.png)) return { ctl, why: "the opener paints something of its own beside it (its screenshot with only that control hidden differs from the one with all its content hidden)" };
    if (m.keep === 0) return { ctl, why: null };
    const k = await shot("K", a.clip);
    if (typeof k === "string") return { ctl, why: k };
    const n = await shot("N", a.clip);
    if (typeof n === "string") return { ctl, why: n };
    const plain2 = plainKept(decodePng(k.png), decodePng(n.png), k.clip, k.keep);
    return { ctl, why: plain2 === null ? null : `a box kept as the opener's decoration is not a plain fill \u2014 ${plain2} (alone it must paint one uniform colour)` };
  } catch (e) {
    return { ctl, why: `its own content could not be compared by pixels (${firstLine(e)})` };
  } finally {
    await page.evaluate(ownClear, null).catch(() => void 0);
  }
}
var RESTORE_CAP_MS = 3e3;
async function restoreSettled(page) {
  const t0 = Date.now();
  let held = 0;
  while (held < 2 && Date.now() - t0 < RESTORE_CAP_MS) {
    await page.evaluate(restoreScroll);
    await raf2(page);
    held = await page.evaluate(scrollHeld) ? held + 1 : 0;
  }
}
function pointOn(path18) {
  const dt = window.__dt;
  const el = dt.find(path18);
  const pt = el ? dt.clickPoint(el) : null;
  if (!el || !pt) return null;
  return { x: pt.x, y: pt.y, onScreen: pt.onScreen, hits: pt.onScreen && dt.within(dt.hitAt(pt.x, pt.y), el) };
}
var OPEN_POLL_MS = 2e3;
var OPEN_GRACE_MS = 500;
var NO_HOVER = "a touch device has no hover to show it";
var NO_READ = { lost: false, detectedBy: null, opened: null, dest: null };
function refusalWhy(r, selector, revealedBy) {
  switch (r.kind) {
    case "count":
      return `the opener ${selector} matched ${r.count} element(s) outside a closed dialog`;
    case "disabled":
      return "the opener is disabled";
    case "submits":
      return `the opener would submit a form (${r.what})`;
    case "hidden":
      return r.touch ? `the opener is not visible, and ${NO_HOVER}` : `the opener is not visible even on hover${revealedBy !== void 0 ? ` (hovered ${revealedBy})` : " (no visible ancestor to hover)"}`;
    case "not-own":
      return `the opener's click point is another control inside it (${r.ctl}) \u2014 tag that control or the opener's own clickable element${r.why !== void 0 ? ` (${r.why})` : ""}`;
    case "off-screen":
      return "the opener's click point is off screen at this scroll, or something else is on top there";
    case "click":
      return `the real click could not land (${r.what})`;
    case "key":
      return r.what;
  }
}
var pressAt = (loc, touch) => touch ? loc.tap({ timeout: 2e3 }) : loc.click({ timeout: 2e3 });
async function detectOpen(page, destId, contract) {
  const t0 = Date.now();
  let read2 = NO_READ;
  let detectedAt = null;
  for (; ; ) {
    try {
      read2 = await page.evaluate(pollDetector, { destId, contract });
    } catch (e) {
      if (pwErrorKind(e, page) !== "navigated") throw e;
      return { lost: true, detectedBy: null, opened: null, dest: null };
    }
    if (read2.lost) return read2;
    if (read2.opened !== null && detectedAt === null) detectedAt = Date.now();
    if (read2.opened !== null && (destId === null || read2.dest !== null && read2.dest.inside)) return read2;
    if (detectedAt !== null && Date.now() - detectedAt >= OPEN_GRACE_MS) return read2;
    if (Date.now() - t0 >= OPEN_POLL_MS) return read2;
    await sleep2(100);
  }
}
async function openOverlay(page, row, o) {
  const act = o.act ?? (() => void 0);
  const destId = row.destinationId ?? null;
  const contract = [...DIALOG_CONTRACT];
  const selector = `[data-dt-node="${row.nodeId.replace(/["\\]/g, "\\$&")}"]`;
  let selectorCount = 1;
  let revealedBy;
  const refuse = (r) => ({
    opened: null,
    why: refusalWhy(r, selector, revealedBy),
    refused: r,
    activation: null,
    detectedBy: null,
    read: NO_READ,
    selectorCount,
    ...revealedBy !== void 0 ? { revealedBy } : {}
  });
  const finish = async (activation, clickWhy) => {
    const read2 = await detectOpen(page, destId, contract);
    return {
      opened: read2.lost ? null : read2.opened,
      why: null,
      refused: null,
      activation,
      detectedBy: read2.lost ? null : read2.detectedBy,
      read: read2,
      selectorCount,
      ...revealedBy !== void 0 ? { revealedBy } : {},
      ...clickWhy !== void 0 ? { clickWhy } : {}
    };
  };
  if (o.activation === "key") {
    if (o.beforeActivate) await o.beforeActivate();
    await page.evaluate(armDetector, { destId, contract });
    const blocked = o.press ? await o.press() : "no key to press";
    return blocked !== null ? refuse({ kind: "key", what: blocked }) : finish("key");
  }
  const scroll = o.scroll !== false, touch = o.touch === true;
  if (touch) {
    act();
    await page.mouse.move(0, 0);
    await page.mouse.move(-1, -1);
    await raf2(page);
  }
  let st = await page.evaluate(openerState, { id: row.nodeId });
  selectorCount = st.count;
  if (st.count !== 1 || st.path === null) return refuse({ kind: "count", count: st.count });
  if (st.disabled) return refuse({ kind: "disabled" });
  if (scroll && st.visible) {
    act();
    await byPath(page, st.path).first().scrollIntoViewIfNeeded({ timeout: 2e3 }).catch(() => void 0);
  }
  const submits = await byPath(page, st.path).first().evaluate(submitGuard);
  if (submits !== null) return refuse({ kind: "submits", what: submits });
  await page.evaluate(tipPreMark, null).catch(() => false);
  if (!st.visible && touch) return refuse({ kind: "hidden", touch: true });
  if (!st.visible) {
    if (st.hoverPath !== null) {
      revealedBy = st.hoverDt !== null ? `[data-dt-node="${st.hoverDt}"]` : st.hoverPath;
      act();
      await page.mouse.move(0, 0);
      if (scroll) await byPath(page, st.hoverPath).first().hover({ timeout: 2e3 }).catch(() => void 0);
      else {
        const hp = await page.evaluate(pointOn, st.hoverPath);
        if (hp !== null && hp.onScreen) await page.mouse.move(hp.x, hp.y);
      }
      await raf2(page);
      st = await page.evaluate(openerState, { id: row.nodeId });
    }
    if (!st.visible || st.path === null) return refuse({ kind: "hidden" });
  }
  const openerPath = st.path;
  const loc = byPath(page, openerPath).first();
  act();
  if (scroll) {
    if (!touch) await loc.hover({ timeout: 2e3, force: true }).catch(() => void 0);
  } else {
    const p = await page.evaluate(pointOn, openerPath);
    if (p === null || !p.onScreen) return refuse({ kind: "off-screen" });
    if (!touch) await page.mouse.move(p.x, p.y);
  }
  await raf2(page);
  const submitsHovered = await loc.evaluate(submitGuard);
  if (submitsHovered !== null) return refuse({ kind: "submits", what: submitsHovered });
  const inner = await loc.evaluate(clickPointControl, { mark: true });
  if (inner !== null) {
    const why = await page.evaluate(ownWhy, null).catch(() => null);
    return refuse({ kind: "not-own", ctl: inner, ...why !== null ? { why } : {} });
  }
  act();
  const px = await ownPixels(page, { park: revealedBy === void 0 && !touch });
  if (px !== null && px.why !== null) return refuse({ kind: "not-own", ctl: px.ctl, why: px.why });
  if (o.beforeActivate) await o.beforeActivate();
  await page.evaluate(armDetector, { destId, contract });
  if (!scroll) {
    let p = await page.evaluate(pointOn, openerPath);
    if (p !== null && p.onScreen && !touch) {
      act();
      await page.mouse.move(p.x, p.y);
      await raf2(page);
      p = await page.evaluate(pointOn, openerPath);
    }
    if (p === null || !p.hits) return refuse({ kind: "off-screen" });
    act();
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    return finish(touch ? "tap" : "mouse");
  }
  await loc.evaluate(saveScroll);
  act();
  try {
    await pressAt(loc, touch);
  } catch (e) {
    const kind = pwErrorKind(e, page);
    if (kind === "gone") throw e;
    if (kind !== "navigated") {
      const what = (/intercepts pointer events|not visible|not enabled|not stable|outside of the viewport/.exec(errMsg(e)) || [firstLine(e)])[0] ?? "";
      await restoreSettled(page);
      if (o.synthetic === false) return refuse({ kind: "click", what });
      await page.evaluate(syntheticClick, openerPath);
      return finish("synthetic", what);
    }
  }
  return finish(touch ? "tap" : "mouse");
}
async function driveRow({ page, loads }, row, touch, hooks) {
  const action = row.source === "plan" && row.expect === "dialog" ? "overlay" : String(row.action ?? "overlay").toLowerCase();
  const destId = row.destinationId ?? null;
  const selector = `[data-dt-node="${row.nodeId.replace(/["\\]/g, "\\$&")}"]`;
  let tokenBefore = "", loadsBefore = 0;
  const r = await openOverlay(page, row, { activation: "mouse", touch, beforeActivate: async () => {
    tokenBefore = String(await page.evaluate("window.__dtProbeDoc || ''"));
    loadsBefore = loads();
  } });
  const base = { nodeId: row.nodeId, trigger: row.trigger, selector, selectorCount: r.selectorCount };
  const revealedBy = r.revealedBy;
  const revealed = revealedBy !== void 0 ? { revealedBy } : {};
  if (r.refused !== null) {
    const f = r.refused;
    const detail = f.kind === "count" ? `the opener ${selector} matched ${f.count} element(s) outside a closed dialog \u2014 not driven` : f.kind === "disabled" ? "opener is disabled \u2014 not driven" : f.kind === "submits" ? `opener would submit a form (${f.what}) \u2014 not driven` : f.kind === "hidden" && f.touch ? `opener not visible, and ${NO_HOVER} \u2014 not driven` : f.kind === "hidden" ? `opener not visible even on hover${revealedBy !== void 0 ? ` (hovered ${revealedBy})` : " (no visible ancestor to hover)"} \u2014 not driven` : f.kind === "not-own" ? `the opener's click point is another control inside it (${f.ctl}) \u2014 tag that control or the opener's own clickable element \u2014 not driven${f.why !== void 0 ? ` (${f.why})` : ""}` : `${r.why ?? "not activated"} \u2014 not driven`;
    return { ...base, ok: null, ...f.kind === "count" || f.kind === "disabled" ? {} : revealed, detail };
  }
  const read2 = r.read;
  const activation = r.activation === "synthetic" ? "synthetic" : touch ? "tap" : "mouse";
  if (read2.lost) await page.waitForLoadState("load", { timeout: 2e3 }).catch(() => void 0);
  let tokenAfter = "";
  try {
    tokenAfter = String(await page.evaluate("window.__dtProbeDoc || ''"));
  } catch {
    tokenAfter = "";
  }
  const navEvents = Math.max(loads() - loadsBefore, tokenAfter !== tokenBefore || read2.lost ? 1 : 0);
  const { outcome, detectedBy } = read2.lost ? { outcome: "none", detectedBy: void 0 } : classifyOutcome(action, read2);
  const ev = {
    ...base,
    outcome,
    navEvents,
    activation,
    ...detectedBy !== void 0 ? { detectedBy } : {},
    ...revealed,
    ...destId !== null ? { destination: { nodeId: destId, inside: !read2.lost && !!read2.dest && read2.dest.inside, count: read2.dest ? read2.dest.count : 0 } } : {},
    ...read2.opened && !read2.lost ? { opened: read2.opened } : {}
  };
  const j = judge(action, ev);
  const how = `${activation === "mouse" ? "clicked" : activation === "tap" ? "tapped" : `synthetic click (${r.clickWhy ?? ""})`}${revealedBy !== void 0 ? ` after hovering ${revealedBy}` : ""}`;
  const saw = read2.lost ? "the page loaded a new document" : detectedBy !== void 0 ? `${detectedBy === "destination-tag" ? "the destination tag appeared" : `${detectedBy} opened`}` : "nothing opened";
  ev.ok = j.ok;
  ev.detail = j.ok ? `${how}: ${saw}, destination ${destId} inside` : `${how}: ${saw} \u2014 ${j.missing.join("; ")}`;
  if (hooks && hooks.afterOpen && read2.opened && !read2.lost) await hooks.afterOpen(page, row, read2.opened);
  return ev;
}
async function driveInteractions(session, o, hooks) {
  const out = [];
  const end = Date.now() + o.budgetMs;
  let wedged = false;
  for (const row of o.rows) {
    if (wedged) {
      out.push(notRun(row, "the browser stopped answering"));
      continue;
    }
    const left = end - Date.now();
    if (left <= 0) {
      out.push(notRun(row, "time budget", { cut: "budget" }));
      continue;
    }
    const r = await session.unit({
      ms: left,
      act: (reached) => driveRow(reached, row, session.emulate.mobile === true, hooks),
      unreached: (f) => notRun(row, f.why, f.steps !== void 0 ? { stepsFailed: f.steps } : void 0),
      failed: (e) => {
        if (pwErrorKind(e) === "gone") return notRun(row, `the page or browser closed or crashed while driving \u2014 ${pwFirstLine(e)}`);
        return { nodeId: row.nodeId, trigger: row.trigger, ok: null, detail: `driving failed: ${firstLine(e)}` };
      }
    });
    if (r.cut) {
      out.push(notRun(row, "time budget", { cut: "budget" }));
      if (!r.settled) wedged = true;
      continue;
    }
    out.push(r.value);
  }
  return { evidence: out, wedged };
}

// design-to-code/probe-behaviour.ts
import { setTimeout as sleep5 } from "node:timers/promises";

// design-to-code/probe-session.ts
import { setTimeout as sleep4 } from "node:timers/promises";

// design-to-code/kill-tree.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import fs4 from "node:fs";
import { setTimeout as sleep3 } from "node:timers/promises";
var taskkillCapped = (capMs) => (args) => spawnSync2("taskkill", args, { stdio: "ignore", windowsHide: true, timeout: capMs });
var KILL_HOST = {
  platform: process.platform,
  taskkill: taskkillCapped(1e4),
  kill: (pid, s) => {
    process.kill(pid, s);
  }
};
var killPidTree = (pid, host = KILL_HOST) => {
  if (!(pid > 1)) return false;
  if (host.platform === "win32") {
    const r = host.taskkill(["/T", "/F", "/PID", String(pid)]);
    return r.error === void 0 && r.status === 0;
  }
  try {
    host.kill(-pid, "SIGKILL");
    return true;
  } catch {
    return false;
  }
};
var PROC_HOST = {
  ...KILL_HOST,
  self: process.pid,
  readdir: (dir) => fs4.readdirSync(dir),
  readFile: (file) => fs4.readFileSync(file, "utf8"),
  // pgrep -P / ps -A, captured through a file (proc.ts runSync): exit 0 says it listed something (pgrep's "none matched" is
  // exit 1), so an exit 0 with no pid in its output (Bun #46142: a lost capture) is run once more, then reported as an
  // error — never read as "no children", which would leave the browser running
  run: (cmd, args, timeoutMs) => {
    const r = runSync(cmd, args, { timeoutMs, expect: (x) => x.status !== 0 || /\d/.test(x.stdout) });
    const error = r.error ?? (r.lost !== void 0 ? new Error(`${cmd}: ${r.lost}`) : void 0);
    return { ...error !== void 0 ? { error } : {}, status: r.status, stdout: r.stdout };
  },
  exists: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
};
var pidsIn = (text) => text.split(/\s+/).filter((w) => /^\d+$/.test(w)).map(Number);
function parentPid(pid, host = PROC_HOST) {
  let stat;
  try {
    stat = host.readFile(`/proc/${pid}/stat`);
  } catch {
    return void 0;
  }
  const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
  return Number.isInteger(ppid) && ppid >= 0 ? ppid : void 0;
}
var notFound = (e) => e !== void 0 && "code" in e && e.code === "ENOENT";
function childPids(host = PROC_HOST, capMs = 3e3) {
  if (host.platform === "win32") return null;
  if (host.platform === "linux") {
    let entries = null;
    try {
      entries = host.readdir("/proc");
    } catch {
    }
    if (entries !== null) {
      const kids2 = [];
      for (const e of entries) {
        if (!/^\d+$/.test(e)) continue;
        if (parentPid(Number(e), host) === host.self) kids2.push(Number(e));
      }
      return kids2;
    }
  }
  const pg = host.run("pgrep", ["-P", String(host.self)], capMs);
  if (pg.error === void 0 && (pg.status === 0 || pg.status === 1)) return pidsIn(pg.stdout);
  if (!notFound(pg.error)) return null;
  const ps = host.run("ps", ["-A", "-o", "pid=,ppid="], capMs);
  if (ps.error !== void 0 || ps.status !== 0) return null;
  const kids = [];
  for (const line of ps.stdout.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (m && Number(m[2]) === host.self) kids.push(Number(m[1]));
  }
  return kids;
}
var POLL_MS = 50;
async function killChildTree(pid, host = PROC_HOST, { capMs = 3e3, graceMs = 0, exited = false } = {}) {
  const known = pid !== void 0 && pid > 1 ? pid : void 0;
  if (host.platform === "win32" && (known === void 0 || exited)) return;
  const targets = known !== void 0 ? [known] : childPids(host, capMs) ?? [];
  const until = Date.now() + graceMs;
  while (targets.some((t) => host.exists(t)) && Date.now() < until) await sleep3(POLL_MS);
  if (host.platform === "win32") {
    if (known !== void 0 && host.exists(known)) killPidTree(known, host);
    return;
  }
  const end = (t) => {
    if (killPidTree(t, host) || !host.exists(t)) return;
    try {
      host.kill(t, "SIGKILL");
    } catch {
    }
  };
  if (known === void 0) {
    for (const t of targets) end(t);
    return;
  }
  if (killPidTree(known, host) || !host.exists(known)) return;
  for (const t of childPids(host, capMs) ?? []) end(t);
}

// design-to-code/probe-session.ts
var StepError = class extends Error {
};
var CUT_SETTLE_MS = 5e3;
var CLOSE_STEP_CAP_MS = 5e3;
var KILL_STEP_CAP_MS = 3e3;
var WRITE_MARGIN_MS = 2e3;
var TEARDOWN_RESERVE_MS = CUT_SETTLE_MS + 2 * CLOSE_STEP_CAP_MS + KILL_STEP_CAP_MS + WRITE_MARGIN_MS;
var PHASE_PLAN = {
  drive: { capMs: 6e4, reserveMs: 15e3 },
  visual: { capMs: 3e4, reserveMs: TEARDOWN_RESERVE_MS },
  behaviour: { capMs: 9e4, reserveMs: TEARDOWN_RESERVE_MS }
};
function phaseBudget(phase, now, deadline) {
  const { capMs, reserveMs } = PHASE_PLAN[phase];
  return Math.max(0, Math.min(capMs, deadline - now - reserveMs));
}
var UNIT_FLOOR_MS = 15e3;
function unitCap(leftMs, unitsLeft, floorMs = UNIT_FLOOR_MS) {
  return Math.max(0, Math.min(leftMs, Math.max(floorMs, leftMs / Math.max(1, unitsLeft))));
}
function contextOptions(viewport, dsf = 1, emulate = {}) {
  return {
    viewport: { width: viewport.w, height: viewport.h },
    deviceScaleFactor: dsf,
    reducedMotion: "reduce",
    ...emulate.colorScheme === "dark" ? { colorScheme: "dark" } : {},
    ...emulate.mobile ? { isMobile: true, hasTouch: true } : {}
  };
}
var CUT = /* @__PURE__ */ Symbol("cut");
var UNSETTLED = /* @__PURE__ */ Symbol("unsettled");
function holdContext(held, c) {
  held.ctx = c;
  if (held.cut) void c.close().catch(() => void 0);
}
async function raceBudget(work, ms, held, onCut) {
  let timer;
  let r;
  try {
    r = await Promise.race([work, new Promise((resolve) => {
      timer = setTimeout(() => resolve(CUT), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
  if (r !== CUT) return { cut: false, value: r };
  onCut?.();
  held.cut = true;
  const ctx = held.ctx;
  const wound = (async () => {
    if (ctx) await ctx.close().catch(() => void 0);
    await work;
  })();
  const s = await Promise.race([wound, sleep4(CUT_SETTLE_MS, UNSETTLED, { ref: false })]);
  return { cut: true, settled: s !== UNSETTLED };
}
function openSession(browser, o) {
  const now = o.now ?? Date.now;
  const open = async (spec, held) => {
    const context = await browser.newContext(contextOptions(o.viewport, spec.dsf, o.emulate));
    holdContext(held, context);
    let loads = 0;
    try {
      if (spec.prepare) await spec.prepare(context);
      const page = await context.newPage();
      page.setDefaultTimeout(o.timeout);
      await page.addInitScript({ content: o.initScript });
      page.on("load", () => {
        loads++;
      });
      if (spec.onPage) spec.onPage(page);
      await o.reach(page);
      return { context, reached: { page, loads: () => loads } };
    } catch (e) {
      await context.close().catch(() => void 0);
      throw e;
    }
  };
  return {
    browser,
    viewport: o.viewport,
    emulate: o.emulate,
    timeout: o.timeout,
    budget: (phase) => phaseBudget(phase, now(), o.deadline),
    unit: async (spec) => {
      const held = {};
      const work = (async () => {
        let opened;
        try {
          opened = await open(spec, held);
        } catch (e) {
          return spec.unreached(e instanceof StepError ? { why: `the steps failed \u2014 ${e.message}`, steps: e.message } : { why: `could not reach the screen \u2014 ${firstLine(e)}` });
        }
        try {
          return await spec.act(opened.reached);
        } finally {
          try {
            if (spec.beforeClose) await spec.beforeClose();
          } finally {
            await opened.context.close().catch(() => void 0);
          }
        }
      })().catch((e) => spec.failed(e));
      return raceBudget(work, spec.ms, held, spec.onCut);
    }
  };
}
var launchPids = /* @__PURE__ */ new WeakMap();
async function recordLaunchPid(browser) {
  const pid = await launchPid(browser);
  if (pid !== void 0) launchPids.set(browser, pid);
}
var LAUNCH_PID_CAP_MS = 2e3;
var KILL_GRACE_MS = 1e3;
var KILL_CMD_CAP_MS = KILL_STEP_CAP_MS - KILL_GRACE_MS;
var PROBE_HOST = { ...PROC_HOST, taskkill: taskkillCapped(KILL_CMD_CAP_MS) };
async function launchPid(b, capMs = LAUNCH_PID_CAP_MS, host = PROBE_HOST) {
  const ask = (async () => {
    const cdp = await b.newBrowserCDPSession();
    try {
      const id = (await cdp.send("SystemInfo.getProcessInfo")).processInfo.find((p) => p.type === "browser")?.id;
      if (id === void 0 || !Number.isInteger(id) || id <= 1) return void 0;
      return host.platform !== "linux" || parentPid(id, host) === host.self ? id : void 0;
    } finally {
      cdp.detach().catch(() => void 0);
    }
  })().catch(() => void 0);
  return Promise.race([ask, sleep4(capMs, void 0, { ref: false })]);
}
async function closeCapped(b, capMs = CLOSE_STEP_CAP_MS, pid = launchPids.get(b), host = PROBE_HOST) {
  const cap = () => sleep4(capMs, false, { ref: false });
  await Promise.race([b.newBrowserCDPSession().then((cdp) => cdp.send("Browser.close")).catch(() => void 0), cap()]);
  const closed = await Promise.race([b.close().then(() => true, () => false), cap()]);
  await killBrowser(pid, host, KILL_GRACE_MS, closed || !b.isConnected());
}
async function endBrowser(b, o) {
  if (!o.wedged) {
    await closeCapped(b);
    return;
  }
  await killBrowser(launchPids.get(b), PROBE_HOST, 0);
  await Promise.race([b.close().catch(() => void 0), sleep4(1e3, void 0, { ref: false })]);
}
async function killBrowser(pid, host = PROBE_HOST, graceMs = KILL_GRACE_MS, exited = false) {
  await killChildTree(pid, host, { capMs: KILL_CMD_CAP_MS, graceMs, exited }).catch(() => void 0);
}

// design-to-code/probe-behaviour.ts
var WRITE_BLOCK_SCOPE = "per unit, from its first key press, click, scroll, hover or resize on, no request but GET/HEAD/OPTIONS leaves the browser (the page, its frames, workers, shared workers and service workers alike), no WebSocket message leaves the page and a WebSocket the page opens then never reaches the server \u2014 a blocked write makes every check of that unit from its first action on not-run; not blocked: the page's load and --steps, a GET with a side effect, a WebSocket opened inside a worker, and the drive of the interactions (no write block there: it never clicks an opener that would submit, nor one whose click point is another activating control (also under a focusable glyph or editable label inside it), a label's control or a nested page (an iframe, object or embed) \u2014 open shadow roots included \u2014 unless it is the sole button-like control of a container showing nothing of its own (no text, image, icon, CSS mask, generated content, filled block, progress bar, meter or list marker; a label at opacity 0 in flow counts, an out-of-flow tooltip at opacity 0 does not) by its DOM nor by its pixels (the container with only that control hidden against it with all its content hidden \u2014 the content of its open shadow roots, its own marker and its other pseudo-elements (a first letter, a placeholder, a file button, a details' content, scroll buttons and markers) too \u2014 everything outside it, its ancestors included, hidden in both, the opener hovered first so a control shown on hover is at its click point \u2014 any painted difference counts, a stripe or a 1-px divider too; decoration: its own background colour, a border in one colour (a 1-px divider on one side too) and its shadow, and a fill over all of it or a wrapper within 8 px of the control only when, alone (ancestor and own filters, clip-paths and masks off), they paint one plain colour (pixel-verified against their real rounded outline, a 1.5-px anti-aliased edge allowed; a progress ring, a wrapper with its own shadow or a frame in another colour is not plain, so refused); content too: its own background image (a gradient, a url), a border in two colours or a stripe, a scroll button, and a label, image or generated label laid at least half over it from outside its element (a sibling, an ancestor's ::after) unless fixed or sticky (a toast, a banner: ignored) or proven to lie under its opaque background; an ancestor's own paint (a row's gradient behind a transparent cell) is not its own; a page rule keeping something showing against the probe's (an inline or cascade-layer !important) refuses; not seen: the inside of an iframe, a closed shadow root, foreign content inside an ancestor's shadow root, a shadow root attached after the check starts, a part of the container still outside the viewport once scrolled in, content revealed after a delay, a generated label of an element lying elsewhere; the probe's init CSS is lost when a page replaces document.adoptedStyleSheets after load under a strict style CSP; an sr-only label at right:-9999px in a right-to-left page counts, so that cell is refused; the hover runs on every opener, so a mouseenter side effect also fires on one it then refuses); the same exemption, content too \u2014 its own inset box-shadow offset 2 px or more or blurred (a stripe, a fill, a glow), sharp box-shadow ring layers in more than one colour (not its border, not a layer in its own background colour where that cannot show \u2014 an outer one, a ring-offset, or an inset one over an opaque border-box / padding-box background) and its own paint under a mask or a clip-path other than a rounded inset(0); never foreign \u2014 a tooltip revealed by the probe's hover (a [role=tooltip] element, or the control's aria-describedby target, not shown before the hover; one already on screen is its own label and refuses) and a label at effective opacity 0; under it only with no opacity below 1 or blend mode on it or above it; an element the page mounts in it during the screenshots refuses; refused by rule: a page of more than 500,000 elements, an opener whose content is re-created while it is compared (an empty spacer a framework re-creates, marks a morphdom-style patch strips, a placeholder mounted on mouseleave; it can differ between runs), an opener inside a shadow root, a role-less tooltip or other popover laid over it (with a show delay the result can differ between runs), a cell whose sole control has a tooltip pre-mounted but hidden by transform scale(0) or moved off-screen (it counts as shown before the hover), a label under an oklch() / lab() / color() background (never proven opaque); not seen (known misses, the drive can write): a sibling's relative ::before shifted over it from elsewhere, text overflowing a 0-height wrapper beside it, a display: contents [role=tooltip] or aria-describedby target laid over it, a label the page re-creates as a new element on the hover with tooltip semantics (role=tooltip, or the control's aria-describedby target), and a page that defines window.__dtTipPre itself first turns the record of what was shown before the hover off (an adversarial page); the focused element outside it stays shown in both shots; a refusal names its reason; it does not see a control in a closed shadow root or one that is only a click listener with no role (a bare svg onclick), and clicks those); not seen: a write the page defers past the unit's end (an undo window over about 1 s) \u2014 it never leaves (the unit's context is closed first), but the check that caused it is judged as if nothing was written and the scroll unit may press that key again";
var WRITE_SETTLE_MS = 500;
function taintedPhases(trace) {
  const first = trace.actions[0];
  const from = first ? first.seq : 0;
  return [...new Set(trace.phases.filter((p) => p.seq >= from).flatMap((p) => p.keys))];
}
function fingerprintDiff(measured, unit, uses = []) {
  const m = new Set(measured), u = new Set(unit);
  if (!m.size) return null;
  const missing = [...m].filter((x) => !u.has(x)), extra = [...u].filter((x) => !m.has(x));
  const seen = (/* @__PURE__ */ new Set([...m, ...u])).size;
  const list = (xs) => `${xs.slice(0, 5).join(", ")}${xs.length > 5 ? ` +${xs.length - 5} more` : ""}`;
  if (missing.length < m.size && missing.length + extra.length <= Math.max(5, 0.2 * seen)) {
    const gone2 = [...new Set(uses)].filter((x) => m.has(x) && !u.has(x));
    return gone2.length ? `${list(gone2)} \u2014 used by this check, shown on the measured page \u2014 not shown` : null;
  }
  return `${missing.length} of ${m.size} measured tag(s) not shown${missing.length ? `: ${list(missing)}` : ""}${extra.length ? `; ${extra.length} not on the measured page: ${list(extra)}` : ""}`;
}
var NAMES_COMPUTED_BY = "Playwright (Chromium) \u2014 computed, not screen-reader verified";
var LANDMARK_ROLES = /* @__PURE__ */ new Set(["banner", "main", "navigation", "complementary", "contentinfo", "region", "form", "search"]);
var unescapeQuoted = (s) => s.replace(/\\(.)/g, "$1");
function parseAriaLandmarkTree(yaml) {
  if (typeof yaml !== "string") return null;
  const lines = yaml.split("\n");
  if (!lines.some((l) => /^\s*- /.test(l))) return yaml.trim() === "" ? { landmarks: [], parent: [] } : null;
  const landmarks = [];
  const parent = [];
  const stack = [];
  for (const line of lines) {
    const item = /^(\s*)- /.exec(line);
    if (!item) continue;
    const depth = Math.floor((item[1] ?? "").length / 2);
    for (let top = stack.at(-1); top !== void 0 && (landmarks[top]?.depth ?? -1) >= depth; top = stack.at(-1)) stack.pop();
    const m = /^(\s*)- (banner|main|navigation|complementary|contentinfo|region|form|search)(?: "((?:[^"\\]|\\.)*)")?(?=$|[:\s[])/.exec(line);
    if (!m || !LANDMARK_ROLES.has(m[2] ?? "")) continue;
    const name = m[3] !== void 0 ? unescapeQuoted(m[3]) : null;
    landmarks.push({ role: m[2] ?? "", name: name === "" ? null : name, depth });
    parent.push(stack.at(-1) ?? null);
    stack.push(landmarks.length - 1);
  }
  return { landmarks, parent };
}
var lmName = (l) => `${l.role}${l.name !== null ? ` "${l.name}"` : ""}`;
function landmarkFindings(tree, unnamedRegions2 = []) {
  const id = "a11y.landmarks";
  if (tree === null) return [{ id, status: "not-run", detail: "the accessibility snapshot could not be parsed (Playwright's aria snapshot format is unversioned)" }];
  const lms = tree.landmarks;
  const rows = [];
  const mains = lms.filter((l) => l.role === "main");
  if (mains.length > 1) rows.push({ id, status: "fail", detail: `${mains.length} main landmarks \u2014 a page has one <main> (the others: section / div)`, evidence: { count: mains.length } });
  if (mains.length === 0) rows.push({ id, status: "warn", detail: "no main landmark \u2014 wrap the screen's primary content in <main>" });
  const regions = lms.filter((l) => l.role === "region");
  if (regions.length > 6) rows.push({ id, status: "warn", detail: `${regions.length} region landmarks \u2014 named <section>s become landmarks; keep the few a screen-reader user jumps to`, evidence: { count: regions.length } });
  lms.forEach((l, i) => {
    if (l.role !== "region" || l.name === null) return;
    let p = tree.parent[i] ?? null;
    while (p !== null && lms[p]?.role !== "region") p = tree.parent[p] ?? null;
    const pl = p !== null ? lms[p] : void 0;
    if (pl && pl.name !== null && l.name.toLowerCase().startsWith(pl.name.toLowerCase())) {
      rows.push({ id, status: "warn", target: lmName(l), detail: `region "${l.name}" sits inside region "${pl.name}" and repeats its name \u2014 one landmark is enough (drop the inner section's name or role)` });
    }
  });
  const seen = /* @__PURE__ */ new Map();
  for (const l of lms) {
    if (l.role === "main" || l.role === "navigation" && l.name === null) continue;
    const k = `${l.role}|${l.name ?? ""}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const [k, n] of seen) {
    if (n < 2) continue;
    const [role, name] = k.split("|");
    rows.push({ id, status: "warn", target: `${role ?? ""}${name ? ` "${name}"` : ""}`, detail: `${n} ${role ?? ""} landmarks named ${name ? `"${name}"` : "nothing"} \u2014 give each a distinct name (aria-label)`, evidence: { count: n } });
  }
  const navs = lms.filter((l) => l.role === "navigation");
  if (navs.length > 1 && navs.some((l) => l.name === null)) rows.push({ id, status: "warn", detail: `${navs.length} navigation landmarks, ${navs.filter((l) => l.name === null).length} unnamed \u2014 name each (aria-label) so they can be told apart` });
  if (unnamedRegions2.length) rows.push({ id, status: "warn", target: unnamedRegions2[0] ?? "", detail: `${unnamedRegions2.length} element(s) with role="region" and no accessible name \u2014 a region needs a name (aria-label / aria-labelledby), or drop the role`, evidence: { count: unnamedRegions2.length, paths: unnamedRegions2.slice(0, 5) } });
  if (!rows.length) rows.push({ id, status: "pass", detail: `${lms.length} landmark(s): ${lms.map(lmName).join(", ") || "none"}` });
  return rows;
}
function parseAriaName(snapshot) {
  const line = (typeof snapshot === "string" ? snapshot.split("\n")[0] : "") ?? "";
  const m = /^- (\w+)(?: "((?:[^"\\]|\\.)*)")?/.exec(line);
  if (!m || m[1] === "text") return { role: null, name: null };
  const name = m[2] !== void 0 ? unescapeQuoted(m[2]) : null;
  return { role: m[1] ?? null, name: name !== null && name.trim() !== "" ? name : null };
}
var NAME_REQUIRED = /* @__PURE__ */ new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "combobox",
  "checkbox",
  "radio",
  "switch",
  "slider",
  "spinbutton",
  "listbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "tab",
  "treeitem",
  "img",
  "dialog",
  "alertdialog",
  "iframe",
  "tree",
  "grid",
  "menu",
  "tablist",
  "radiogroup",
  "scrollbar",
  "meter",
  "progressbar"
]);
function nameStatus(snapshot, stop) {
  const n = parseAriaName(snapshot);
  if (stop.tag === "iframe" || stop.tag === "frame") return { status: stop.domName ? "pass" : "fail", role: "iframe", name: stop.domName };
  if (stop.tag === "summary" && (n.role === null || n.role === "summary")) return { status: stop.domName ? "pass" : "fail", role: "summary", name: stop.domName };
  if (n.role === null) return { status: "warn", role: null, name: null };
  if (n.name === null && NAME_REQUIRED.has(n.role)) return { status: "fail", role: n.role, name: null };
  return { status: "pass", role: n.role, name: n.name };
}
function scrimMatches(expected, actual) {
  const e = expected === null ? null : parseCssColor(expected);
  const a = actual === null ? null : parseCssColor(actual);
  const none = (c) => c === null || c.a <= 0.05;
  if (expected !== null && e === null) return false;
  if (none(e)) return none(a);
  if (none(a) || e === null || a === null) return false;
  return Math.abs(e.r - a.r) <= 8 && Math.abs(e.g - a.g) <= 8 && Math.abs(e.b - a.b) <= 8 && Math.abs(e.a - a.a) <= 0.05;
}
function centredIn(rect, vp, tol = 1) {
  const h = Math.abs(rect.x + rect.w / 2 - vp.w / 2) <= tol;
  const v = rect.h >= vp.h - 2 ? null : Math.abs(rect.y + rect.h / 2 - vp.h / 2) <= tol;
  return { h, v, centred: h && v !== false };
}
function overlayCentred(ov) {
  return !!ov && (ov.from === "default" || String(ov.position).toLowerCase() === "center");
}
function safeCloseName(name, ariaLabel) {
  if (/^(cancel|close|dismiss|no|not now|×|x|✕)$/i.test(name.trim())) return true;
  const l = (ariaLabel ?? "").trim();
  return /^(close|dismiss)$/i.test(l) || /^(close|dismiss)\b.*\b(dialog|modal|panel|popup|pop-up|window|drawer|sheet|overlay|form)$/i.test(l);
}
function axeStatus(violations) {
  if (violations.some((v) => v.impact === "critical" || v.impact === "serious")) return "fail";
  return violations.length ? "warn" : "pass";
}
function focusReturnStatus(r) {
  if (!r.connected) {
    return !r.activeIsBody && r.activeVisible ? { status: "pass", detail: `the opener left the document on close; focus went to ${r.activeDesc} (a visible element) \u2014 note: not the opener` } : { status: "fail", detail: `the opener left the document on close and focus fell to ${r.activeIsBody ? "<body>" : `${r.activeDesc} (not visible)`} \u2014 move focus to a sensible visible element` };
  }
  if (r.onOpener && r.openerVisible && !r.opacity0) return { status: "pass", detail: "focus returned to the opener" };
  if (r.onOpener && r.openerVisible) return { status: "warn", detail: "focus returned to the opener, but it is invisible (opacity 0) while focused with the pointer away \u2014 reveal it on focus too (e.g. group-focus-within:opacity-100), never only on hover" };
  if (r.onOpener) return { status: "fail", detail: "focus returned to the opener, but it is hidden (visibility/display) with the pointer away \u2014 a keyboard user sees no focus; reveal hover-only actions with opacity + :focus-within, never visibility:hidden" };
  return { status: "fail", detail: `focus went to ${r.activeIsBody ? "<body>" : r.activeDesc}, not back to the opener${r.openerVisible ? "" : " (the opener is hidden with the pointer away \u2014 hover-only visibility:hidden)"}` };
}
var STATUS_ORDER = { fail: 0, warn: 1, "not-run": 2, unsupported: 3, pass: 4 };
var PER_ELEMENT_CAP = 20;
function perElement(id, nonPass, passCount, total, what, variant) {
  const sorted = [...nonPass].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  const rows = sorted.slice(0, PER_ELEMENT_CAP);
  const rest = sorted.slice(PER_ELEMENT_CAP);
  for (const st of ["fail", "warn", "not-run", "unsupported"]) {
    const n = rest.filter((r) => r.status === st).length;
    if (n) rows.push({ id, status: st, ...variant !== void 0 ? { variant } : {}, detail: `+${n} more ${st} \u2014 the first ${PER_ELEMENT_CAP} are listed`, evidence: { count: n, more: true } });
  }
  if (passCount > 0) rows.push({ id, status: "pass", ...variant !== void 0 ? { variant } : {}, detail: `${passCount} of ${total} ${what}`, evidence: { count: passCount, of: total } });
  return rows;
}
function batteryRows(exp, driven) {
  const battery = [], skipped = [];
  for (const row of drivable(exp)) {
    const ev = (driven || []).find((e) => e.nodeId === row.nodeId && e.trigger === row.trigger);
    let why = null;
    if (!ev) why = "the overlay was not driven (no drive evidence)";
    else if (ev.cut === "budget") why = "the drive was cut by its time budget";
    else if (ev.activation === "synthetic") why = "the opener opened only on a synthetic click (headless) \u2014 never used for the battery";
    else if (!ev.opened) why = `the drive opened nothing (${(ev.detail ?? "").replace(/^not-run: /, "") || "no detail"})`;
    else if ((ev.navEvents ?? 0) !== 0) why = "the drive saw a document load";
    else if (ev.detectedBy === ":popover-open") why = `the drive opened a popover, not a modal dialog \u2014 ${NOT_MODAL}`;
    if (why === null) battery.push(row);
    else skipped.push({ row, why });
  }
  return { battery, skipped };
}
var NOT_MODAL = "the battery runs only on a modal dialog (:modal / dialog[open] / aria-modal=true)";
var DIALOG_IDS = ["dialog.focus-on-open", "dialog.focus-trap", "dialog.escape-closes", "dialog.focus-return", "dialog.nested-escape", "dialog.scroll-open", "dialog.scrim", "dialog.click-outside"];
function sentinelInsert(_arg) {
  const prev = window.__dtBeh;
  const st = prev ?? { stops: [], stopVisible: [], sentinel: null, opener: null, dialog: null, dialogModal: false, expander: null, masks: [], maskInline: [] };
  window.__dtBeh = st;
  st.stops = [];
  st.stopVisible = [];
  if (st.sentinel && st.sentinel.isConnected) st.sentinel.remove();
  const body = document.body;
  if (!body) return false;
  const s = document.createElement("div");
  s.setAttribute("tabindex", "0");
  s.setAttribute("data-dt-sentinel", "");
  s.setAttribute("style", "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;overflow:hidden;outline:none;z-index:-1");
  let host = null;
  try {
    host = document.activeElement?.closest('dialog:modal, [aria-modal="true" i]') ?? null;
    if (!host) {
      const modals = Array.from(document.querySelectorAll("dialog:modal"));
      host = modals[modals.length - 1] ?? null;
    }
  } catch {
  }
  (host ?? body).prepend(s);
  st.sentinel = s;
  s.focus({ preventScroll: true });
  const focused = document.activeElement === s;
  if (!focused) {
    s.remove();
    st.sentinel = null;
  }
  return focused;
}
function sentinelRemove(_arg) {
  const st = window.__dtBeh;
  if (st && st.sentinel) {
    st.sentinel.remove();
    st.sentinel = null;
  }
  return true;
}
function walkStep(arg) {
  const st = window.__dtBeh;
  const dt = window.__dt;
  const a = dt.active();
  if (!st) return { end: "body", opener: false, ancestor: null, inside: null, dup: false };
  if (a !== null && a === st.sentinel) return { end: "sentinel", opener: false, ancestor: null, inside: null, dup: false };
  if (a === null || a === document.body || a === document.documentElement) return st.stops.length ? { end: "body", opener: false, ancestor: null, inside: null, dup: false } : { end: null, opener: false, ancestor: null, inside: null, dup: true };
  const o = st.opener;
  const ctrl = st.control && st.control.isConnected ? st.control : null;
  const descOf = (e) => dt.describe(e, ["tabindex", "role", "aria-label"]);
  const opener = !!ctrl && a === ctrl;
  const inside = !opener && !!o && o !== a && o.contains(a) ? descOf(a) : null;
  const ancestor = !opener && !!o && a.contains(o) ? descOf(a) : null;
  if (st.stops.includes(a)) return { end: null, opener, ancestor, inside, dup: true };
  if (arg.record) {
    st.stops.push(a);
    st.stopVisible.push(dt.visible(a, { sized: true, opacity: true }));
  }
  return { end: null, opener, ancestor, inside, dup: false };
}
function keyTarget(_arg) {
  const st = window.__dtBeh;
  const o = st ? st.opener : null;
  const a = window.__dt.active();
  if (!a || a === document.body || a === document.documentElement) return { ok: false, desc: "<body>", why: "focus is on <body>" };
  const desc = window.__dt.describe(a, ["type", "readonly", "tabindex", "role"]);
  if (!o) return { ok: false, desc, why: "the opener is gone" };
  const ctrl = st && st.control && st.control.isConnected ? st.control : null;
  if (a !== ctrl) return { ok: false, desc, why: o.contains(a) ? "the opener is a container; its focusable child is not pressed" : a.contains(o) ? "an ancestor of the opener" : "not the opener" };
  const tag = a.tagName.toLowerCase();
  if (tag === "input" || tag === "select" || tag === "textarea" || a.isContentEditable === true) return { ok: false, desc, why: "a form field \u2014 Enter in it can submit its form" };
  if (!a.matches("button, a[href], summary, [role=button i], [role=link i], [role=menuitem i], [role=tab i]")) return { ok: false, desc, why: "not a button-like control" };
  return { ok: true, desc, why: "" };
}
function stopsCount(_arg) {
  const st = window.__dtBeh;
  return st ? { n: st.stops.length, visible: st.stopVisible.slice() } : { n: 0, visible: [] };
}
function stopsInfo(_arg) {
  const masks = window.__dt.maskedText();
  const st = window.__dtBeh;
  if (!st) return [];
  const pathOf = window.__dt.paths();
  const domName = (el) => {
    const label = (el.getAttribute("aria-label") || "").trim();
    if (label) return label;
    const by = (el.getAttribute("aria-labelledby") || "").trim().split(/\s+/).filter((x) => x !== "").map((x) => document.getElementById(x)).filter((x) => x !== null).map((x) => (x.textContent || "").trim()).join(" ").trim();
    if (by) return by;
    const title = (el.getAttribute("title") || "").trim();
    return title || null;
  };
  const hides = (el) => {
    const from = [el, ...(el.getAttribute("aria-labelledby") || "").split(/\s+/).flatMap((id) => {
      const x = id ? document.getElementById(id) : null;
      return x ? [x] : [];
    })];
    return masks.some((m) => from.some((x) => window.__dt.within(m.of, x)));
  };
  return st.stops.map((el) => ({
    masked: hides(el),
    path: pathOf(el),
    dt: el.getAttribute("data-dt-node"),
    tag: el.tagName.toLowerCase(),
    connected: el.isConnected,
    domName: el.tagName.toLowerCase() === "iframe" || el.tagName.toLowerCase() === "frame" ? domName(el) : el.tagName.toLowerCase() === "summary" ? (el.textContent || "").trim() || null : null
  }));
}
function subjectRead(arg) {
  const st = window.__dtBeh;
  const stops = st ? st.stops : [];
  const FOCUSABLE = "a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]";
  const id = arg.id;
  const dt = window.__dt;
  const els = dt.tagged(id);
  const el = els.length === 1 ? els[0] : void 0;
  if (!el) return { id, count: els.length, closedIn: null, hasBox: false, disabled: false, stop: -1, inside: null, visibility: "", tabindex: null, tag: "" };
  let closedIn = null;
  for (let p = el.parentElement; p && p !== document.body && closedIn === null; p = p.parentElement) {
    const desc = dt.describe(p, ["id"]);
    if (p.tagName.toLowerCase() === "details" && !p.hasAttribute("open") && el.closest("summary") === null) closedIn = `a closed <details>`;
    else if (p.hasAttribute("hidden")) closedIn = `${desc} [hidden]`;
    else if (getComputedStyle(p).getPropertyValue("display") === "none") closedIn = `${desc} (display:none)`;
    else if (p.id) {
      const ctl = Array.from(document.querySelectorAll("[aria-controls]")).find((c) => (c.getAttribute("aria-controls") || "").split(/\s+/).includes(p.id) && (c.getAttribute("aria-expanded") || "").toLowerCase() === "false");
      if (ctl) closedIn = `${desc}, which its [aria-expanded=false] control ${ctl.id ? `#${ctl.id}` : `<${ctl.tagName.toLowerCase()}>`} keeps closed`;
    }
  }
  const f = el.closest(FOCUSABLE);
  const ctrl = st && st.opener === el && st.control && st.control.isConnected ? st.control : null;
  const stop = stops.findIndex((s) => s === el || s === f || s === ctrl);
  const inner = stop < 0 ? stops.find((s) => s !== el && el.contains(s)) : void 0;
  let group;
  if (stop < 0 && st) {
    const RADIO = "input[type=radio i]", radios = el.matches(RADIO) ? [el] : Array.from(el.querySelectorAll(RADIO)), radio = radios.length === 1 ? radios[0] : void 0;
    const name = radio ? radio.getAttribute("name") ?? "" : "";
    const item = f ?? ctrl ?? el, role = (item.getAttribute("role") || "").toLowerCase();
    const box = role === "tab" ? item.closest("[role=tablist i]") : role === "radio" ? item.closest("[role=radiogroup i]") : null;
    if (radio && name !== "" && stops.some((s) => s.matches(RADIO) && s.getAttribute("name") === name && s.form === radio.form && s.getRootNode?.() === radio.getRootNode?.())) group = "native";
    else if (box && !inner) {
      const at = stops.find((s) => box.contains(s) && (s.getAttribute("role") || "").toLowerCase() === role);
      if (at) {
        group = "arrows";
        st.roving = { from: at, to: item };
      }
    }
  }
  return {
    ...group ? { group } : {},
    id,
    count: 1,
    closedIn,
    hasBox: el.getClientRects().length > 0,
    disabled: el.closest(':disabled, [disabled], [aria-disabled="true" i]') !== null,
    stop,
    inside: inner ? dt.describe(inner, ["aria-label"]) : null,
    visibility: getComputedStyle(el).getPropertyValue("visibility"),
    tabindex: el.getAttribute("tabindex"),
    tag: el.tagName.toLowerCase()
  };
}
function rovingStart(_arg) {
  const r = window.__dtBeh?.roving;
  const box = r ? r.to.closest("[role=tablist i], [role=radiogroup i]") : null;
  if (!r || !box || !r.from.isConnected || !r.to.isConnected) return null;
  r.from.focus();
  if (window.__dt.active() !== r.from) return null;
  return { presses: Math.min(30, box.querySelectorAll("[role=tab i], [role=radio i]").length), vertical: (box.getAttribute("aria-orientation") || "").toLowerCase() === "vertical" };
}
function rovingThere(_arg) {
  const r = window.__dtBeh?.roving;
  return !!r && window.__dt.active() === r.to;
}
function focusBefore(arg) {
  const st = window.__dtBeh;
  if (!st) return false;
  const prev = arg.i === 0 ? st.sentinel : st.stops[arg.i - 1];
  if (!prev || !prev.isConnected) return false;
  prev.focus({ preventScroll: false });
  return window.__dt.active() === prev;
}
function focusedStop(arg) {
  const st = window.__dtBeh;
  const el = st ? st.stops[arg.i] : void 0;
  const act = window.__dt.active();
  const ok2 = !!el && act === el;
  const prev = st ? arg.i === 0 ? st.sentinel : st.stops[arg.i - 1] : null;
  const onPrev = !!prev && act === prev;
  if (!el) return { ok: false, onPrev, visible: false, rect: { x: 0, y: 0, w: 0, h: 0 }, vw: innerWidth, vh: innerHeight, outlineStyle: "", outlineWidth: "", boxShadow: "", focusVisible: false };
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  let fv = false;
  try {
    fv = el.matches(":focus-visible");
  } catch {
  }
  return {
    ok: ok2,
    onPrev,
    visible: window.__dt.visible(el, { sized: true, opacity: true }),
    rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    vw: innerWidth,
    vh: innerHeight,
    outlineStyle: cs.getPropertyValue("outline-style"),
    outlineWidth: cs.getPropertyValue("outline-width"),
    boxShadow: cs.getPropertyValue("box-shadow"),
    focusVisible: fv
  };
}
function wrapperLooks(arg) {
  const st = window.__dtBeh, el = st ? st.stops[arg.i] : void 0;
  const out = [];
  if (!st || !el) return out;
  const FIELD = "input:not([type=checkbox i], [type=radio i], [type=button i], [type=submit i], [type=reset i]), textarea, select, [contenteditable], [role=combobox i], [role=textbox i]";
  const field2 = el.matches(FIELD);
  for (let p = window.__dt.parent(el); p && p !== document.body && p !== document.documentElement && out.length < 6; p = window.__dt.parent(p)) {
    const box = p;
    if (st.stops.some((s) => s !== el && window.__dt.within(s, box) && (!field2 || s.matches(FIELD)))) break;
    const look = [null, "::before", "::after"].map((ps) => {
      const s = getComputedStyle(box, ps);
      return ["outline-style", "outline-width", "outline-color", "outline-offset", "box-shadow", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-width", "border-bottom-width", "background-color", "background-image", "opacity", "content"].map((k) => s.getPropertyValue(k)).join("|");
    }).join("/");
    const r = box.getBoundingClientRect();
    out.push({ look, x: r.x, y: r.y, w: r.width, h: r.height });
  }
  return out;
}
function blurActive(_arg) {
  const a = document.activeElement;
  if (a && a !== document.body) a.blur();
  return true;
}
function unnamedRegions(_arg) {
  window.__dt.maskedText();
  const dt = window.__dt;
  const pathOf = dt.paths();
  const out = [];
  for (const el of Array.from(document.querySelectorAll("[role=region i]"))) {
    if (!dt.visible(el)) continue;
    const label = (el.getAttribute("aria-label") || "").trim();
    const by = (el.getAttribute("aria-labelledby") || "").trim().split(/\s+/).filter((x) => x !== "").map((x) => document.getElementById(x)).filter((x) => x !== null);
    const byText = by.map((x) => (x.textContent || "").trim()).join(" ").trim();
    const title = (el.getAttribute("title") || "").trim();
    if (!label && !byText && !title) out.push(pathOf(el));
  }
  return out;
}
function subpixelRead(_arg) {
  const dt = window.__dt;
  const pathOf = dt.paths();
  const out = [];
  const body = document.body;
  if (!body) return out;
  for (const el of Array.from(body.querySelectorAll("*"))) {
    if (el.getAttribute("data-dt-sentinel") !== null) continue;
    const tag = el.tagName.toLowerCase();
    const cell = tag === "td" || tag === "th";
    const ownText = dt.ownText(el).trim();
    if (!cell && ownText === "") continue;
    if (tag === "script" || tag === "style" || tag === "noscript" || tag === "template" || tag === "title") continue;
    if (el.closest("dialog:not([open])") !== null) continue;
    if (!dt.visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height > 0) {
      const tagged = el.closest("[data-dt-node]");
      out.push({ path: pathOf(el), dt: tagged ? tagged.getAttribute("data-dt-node") : null, tag, width: Math.round(r.width * 100) / 100, text: (ownText || (el.textContent || "").trim()).slice(0, 40) });
    }
  }
  return out.slice(0, 50);
}
function offendersAre2D(arg) {
  if (!arg.paths.length) return false;
  return arg.paths.every((p) => {
    const el = window.__dt.find(p);
    return !!el && el.closest("table, pre, figure, img, canvas, svg, video, [role=grid], [role=table]") !== null;
  });
}
function visibleTags(_arg) {
  const out = [];
  for (const el of Array.from(document.querySelectorAll("[data-dt-node]"))) {
    if (el.closest("dialog:not([open])") !== null || !window.__dt.visible(el)) continue;
    const v = el.getAttribute("data-dt-node");
    if (v !== null && !out.includes(v)) out.push(v);
  }
  return out;
}
function docSize(_arg) {
  const de = document.documentElement;
  return { sw: de.scrollWidth, sh: de.scrollHeight, scrollY, vh: innerHeight, vw: innerWidth };
}
function maskCandidates(arg) {
  const st = window.__dtBeh ?? { stops: [], stopVisible: [], sentinel: null, opener: null, dialog: null, dialogModal: false, expander: null, masks: [], maskInline: [] };
  window.__dtBeh = st;
  st.masks = [];
  st.maskInline = [];
  const body = document.body;
  if (!body) return [];
  const out = [];
  for (const el of Array.from(body.querySelectorAll("*"))) {
    if (out.length >= arg.cap) break;
    const cs = getComputedStyle(el);
    const m = cs.getPropertyValue("mask-image"), wm = cs.getPropertyValue("-webkit-mask-image");
    if ((m === "" || m === "none") && (wm === "" || wm === "none")) continue;
    if (!window.__dt.visible(el, { sized: true, opacity: true })) continue;
    st.masks.push(el);
    st.maskInline.push({ value: el.style.getPropertyValue("visibility"), priority: el.style.getPropertyPriority("visibility") });
    const tagged = el.closest("[data-dt-node]");
    out.push({ dt: tagged ? tagged.getAttribute("data-dt-node") : null, tag: el.tagName.toLowerCase() });
  }
  return out;
}
function maskShow(arg) {
  const st = window.__dtBeh;
  const el = st ? st.masks[arg.i] : void 0;
  if (!el || !el.isConnected) return null;
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight };
}
function maskHide(arg) {
  const st = window.__dtBeh;
  const el = st ? st.masks[arg.i] : void 0;
  const prev = st ? st.maskInline[arg.i] : void 0;
  if (!el || !prev) return false;
  if (arg.hide) el.style.setProperty("visibility", "hidden", "important");
  else if (prev.value) el.style.setProperty("visibility", prev.value, prev.priority);
  else el.style.removeProperty("visibility");
  return true;
}
function scrollToY(arg) {
  window.scrollTo({ top: arg.y, left: 0, behavior: "instant" });
  return scrollY;
}
function markOpener(arg) {
  const st = window.__dtBeh ?? { stops: [], stopVisible: [], sentinel: null, opener: null, dialog: null, dialogModal: false, expander: null, masks: [], maskInline: [] };
  window.__dtBeh = st;
  window.__dtOwn = null;
  const none = { found: false, visible: false, x: 0, y: 0, inViewport: false, hits: false, hover: null, sole: false, why: null };
  const dt = window.__dt;
  const els = dt.tagged(arg.id);
  const el = els.length === 1 ? els[0] : void 0;
  if (!el) {
    st.opener = null;
    st.control = null;
    return none;
  }
  st.opener = el;
  const sees = (e, opacity) => dt.visible(e, { sized: true, opacity });
  const { w: vw, h: vh } = dt.viewport();
  const visible = sees(el, true);
  const r = el.getBoundingClientRect();
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  const inViewport = x >= 0 && y >= 0 && x < vw && y < vh;
  const hit = inViewport ? document.elementFromPoint(x, y) : null;
  const FOC = "a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]";
  const BTN = "button, a[href], summary, [role=button i], [role=link i], [role=menuitem i], [role=tab i]";
  let control = null, sole = false, why = null;
  if (el.matches(FOC)) control = el;
  else {
    const anc = el.parentElement ? el.parentElement.closest(BTN) : null;
    if (anc && anc.matches(FOC) && Array.from(anc.querySelectorAll(FOC)).length === 0) control = anc;
    else {
      const inner = Array.from(el.querySelectorAll(FOC));
      const one = inner.length === 1 ? inner[0] : void 0;
      if (one && one.matches(BTN) && !one.matches("input, select, textarea, [contenteditable]")) {
        const b = one.getBoundingClientRect();
        const own = (inViewport ? !!hit && (hit === one || one.contains(hit)) : x >= b.x && x <= b.right && y >= b.y && y <= b.bottom) ? dt.ownContent(el, one) : void 0;
        if (own === null) {
          const seen = (st.ownSeen ?? []).find((p) => p.box === el && p.ctl === one);
          if (seen) {
            control = seen.own ? null : one;
            why = seen.why ?? null;
          } else {
            control = one;
            sole = true;
            window.__dtOwn = { box: el, ctl: one };
          }
        } else if (own !== void 0) why = `its own content: ${own}`;
      }
    }
  }
  st.control = control;
  let hover = null;
  if (!visible) {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (!sees(p, false)) continue;
      const pr = p.getBoundingClientRect();
      const hx = pr.x + Math.min(8, pr.width / 2), hy = pr.y + pr.height / 2;
      hover = { x: hx, y: hy, inViewport: hx >= 0 && hy >= 0 && hx < vw && hy < vh };
      break;
    }
  }
  return { found: true, visible, x, y, inViewport, hits: !!hit && (hit === el || el.contains(hit)), hover, sole, why };
}
function ownDecide(arg) {
  const st = window.__dtBeh;
  if (!st || !st.opener || !st.control) return false;
  const seen = st.ownSeen ?? [];
  seen.push({ box: st.opener, ctl: st.control, own: arg.own, why: arg.why ?? null });
  st.ownSeen = seen;
  if (arg.own) st.control = null;
  return true;
}
function focusOpener(arg) {
  const st = window.__dtBeh;
  const f = st && st.opener && st.control && st.control.isConnected ? st.control : null;
  if (!f) return false;
  f.focus({ preventScroll: arg.preventScroll });
  return window.__dt.active() === f;
}
function markDialog(arg) {
  const st = window.__dtBeh;
  const dt = window.__dt;
  const el = dt.find(arg.path);
  if (!st || !el) return { found: false, modal: false, dialogOpen: false, ariaModal: false, native: false };
  const before = window.__dtDrive ? [...window.__dtDrive.before, ...window.__dtDrive.roots ?? []] : [];
  const own = el.matches("dialog, [role=dialog i], [role=alertdialog i]");
  const anc = own ? null : el.closest('dialog[open], [aria-modal="true" i]');
  const root = anc && !before.includes(anc) ? anc : el;
  let modal = false;
  try {
    modal = root.matches(":modal");
  } catch {
  }
  const ariaModal = (root.getAttribute("aria-modal") || "").toLowerCase() === "true";
  const sized = (e) => dt.visible(e, { sized: true });
  let box = root;
  if (!sized(root)) {
    box = el !== root && sized(el) ? el : Array.from(root.querySelectorAll("[role=dialog i], [role=alertdialog i], [data-dt-node], [class*=panel i]")).find(sized) ?? null;
  }
  st.dialog = root;
  st.box = box;
  st.dialogModal = modal || ariaModal;
  return { found: true, modal, dialogOpen: root.matches("dialog[open]"), ariaModal, native: root.tagName.toLowerCase() === "dialog" };
}
function dialogOpenNow(_arg) {
  const st = window.__dtBeh;
  const root = st ? st.dialog : null;
  if (!root || !root.isConnected) return false;
  const el = st && st.box ? st.box : root;
  if (!el.isConnected || !window.__dt.visible(el, { sized: true, opacity: true })) return false;
  if (root.tagName.toLowerCase() === "dialog") {
    let modal = false;
    try {
      modal = root.matches(":modal");
    } catch {
    }
    return root.matches("dialog[open]") && (modal || !st?.dialogModal);
  }
  return true;
}
function focusVsDialog(arg) {
  window.__dt.maskedText();
  const st = window.__dtBeh;
  const d = st ? st.dialog : null;
  const a = document.activeElement;
  const dt = window.__dt;
  const desc = (el) => dt.describe(el, ["data-dt-node", "id"], true);
  const body = a === null || a === document.body || a === document.documentElement;
  let inside = !body && !!d && !!a && (d === a || d.contains(a));
  if (!inside && !body && a && arg.destId !== null) {
    const tagged = a.closest(dt.tagSel(arg.destId));
    if (tagged) inside = true;
  }
  return { inside, body, desc: desc(body ? null : a), name: a && !body ? a.getAttribute("aria-label") || (a.textContent || "").trim().slice(0, 40) : "" };
}
function dialogTabbables(_arg) {
  const st = window.__dtBeh;
  const d = st ? st.dialog : null;
  if (!d) return 0;
  const FOCUSABLE = "a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]";
  let n = 0;
  for (const el of Array.from(d.querySelectorAll(FOCUSABLE))) {
    if (n > 30) break;
    const ti = el.getAttribute("tabindex");
    if (ti !== null && Number(ti) < 0) continue;
    if (el.matches(":disabled")) continue;
    if (!window.__dt.visible(el)) continue;
    n++;
  }
  return n;
}
function tipsMark(_arg) {
  const st = window.__dtBeh;
  if (st) st.tips = Array.from(document.querySelectorAll("[role=tooltip i]")).filter((e) => window.__dt.visible(e, { sized: true, opacity: true }));
}
function tipGone(_arg) {
  return (window.__dtBeh?.tips ?? []).some((e) => !e.isConnected || !window.__dt.visible(e, { sized: true, opacity: true }));
}
function expanderPopup(_arg) {
  const st = window.__dtBeh, x = st ? st.expander : null, before = st ? st.shownBefore : void 0;
  if (!x || !before) return true;
  if (!/^(false)?$/i.test((x.getAttribute("aria-haspopup") || "").trim()) || x.matches("[role=combobox i]")) return true;
  const dt = window.__dt, isNew = (e) => !before.has(e) && dt.visible(e, { sized: true, opacity: true });
  const opened = (x.getAttribute("aria-controls") || "").split(/\s+/).map((id) => id ? document.getElementById(id) : null).find((e) => e !== null);
  if (opened && opened.matches("[role=menu i], [role=listbox i], [role=tree i], [role=grid i], [role=dialog i], [popover]")) return true;
  for (const e of Array.from(document.body?.querySelectorAll("*") ?? [])) {
    if (x.contains(e) || !isNew(e)) continue;
    let p = dt.parent(e), inNew = false;
    for (; p && p !== document.body && p !== document.documentElement && !inNew; p = dt.parent(p)) inNew = isNew(p);
    if (!inNew && /^(absolute|fixed)$/.test(getComputedStyle(e).getPropertyValue("position").trim())) return true;
  }
  return false;
}
function expanderFind(arg) {
  const st = window.__dtBeh;
  const d = st ? st.dialog : null;
  if (!st || !d) return { path: null, nativePicker: false, desc: "" };
  const dt = window.__dt;
  const ok2 = (el) => dt.visible(el, { opacity: true }) && !el.matches(":disabled");
  if (arg.first) {
    const POPUP = "[role=menu i], [role=listbox i], [role=tree i], [role=grid i], [role=dialog i], [popover]";
    const says = (e) => e.matches('[role=combobox i], [aria-haspopup]:not([aria-haspopup=false i], [aria-haspopup=""])') || (e.getAttribute("aria-controls") || "").split(/\s+/).some((id) => id !== "" && document.getElementById(id)?.matches(POPUP) === true);
    const all = Array.from(d.querySelectorAll('[aria-expanded="false" i]')).filter(ok2);
    st.expanders = [...all.filter(says), ...all.filter((e) => !says(e))];
  }
  const left = st.expanders ?? [], at = left.findIndex((e) => e.isConnected && ok2(e)), x = at < 0 ? void 0 : left[at];
  st.expanders = at < 0 ? [] : left.slice(at + 1);
  st.expander = x ?? null;
  st.shownBefore = new WeakSet(x ? Array.from(document.body?.querySelectorAll("*") ?? []).filter((e) => dt.visible(e, { sized: true, opacity: true })) : []);
  if (x) return { path: dt.path(x), nativePicker: false, desc: dt.describe(x, ["role"], true) };
  const native = Array.from(d.querySelectorAll("select, input[type=date i], input[type=time i], input[type=datetime-local i], input[type=month i], input[type=week i], input[type=color i]")).some(ok2);
  return { path: null, nativePicker: native, desc: "" };
}
function expanderState(_arg) {
  const st = window.__dtBeh;
  const x = st ? st.expander : null;
  return x && x.isConnected ? x.getAttribute("aria-expanded") : null;
}
function closeCandidates(_arg) {
  window.__dt.maskedText();
  const st = window.__dtBeh;
  const d = st ? st.dialog : null;
  if (!d) return [];
  const dt = window.__dt;
  const pathOf = dt.paths();
  const out = [];
  for (const el of Array.from(d.querySelectorAll("button, [role=button i], a[href]"))) {
    if (out.length >= 50) break;
    if (el.tagName.toLowerCase() === "a") {
      const href = (el.getAttribute("href") || "").trim();
      if (!(href === "" || href === "#" || /^javascript:/i.test(href))) continue;
    }
    if (!dt.visible(el, { opacity: true }) || el.matches(":disabled")) continue;
    const label = el.getAttribute("aria-label");
    const by = (el.getAttribute("aria-labelledby") || "").trim().split(/\s+/).filter((x) => x !== "").map((x) => document.getElementById(x)).filter((x) => x !== null).map((x) => (x.textContent || "").trim()).join(" ").trim();
    const value = el.tagName.toLowerCase() === "input" ? el.getAttribute("value") || "" : "";
    const name = label && label.trim() || by || (el.textContent || "").trim().replace(/\s+/g, " ") || value || el.getAttribute("title") || "";
    out.push({ path: pathOf(el), name, ariaLabel: label, button: el.tagName.toLowerCase() === "button" });
  }
  return out;
}
function focusReturnRead(_arg) {
  const st = window.__dtBeh;
  const o = st ? st.opener : null;
  const a = document.activeElement;
  const activeIsBody = a === null || a === document.body || a === document.documentElement;
  const dt = window.__dt;
  const desc = (el) => dt.describe(el, ["data-dt-node", "id"], true);
  const vis = (el) => dt.visible(el, { sized: true });
  let opacity0 = false;
  for (let p = o; p; p = p.parentElement) if (Number(getComputedStyle(p).getPropertyValue("opacity")) === 0) {
    opacity0 = true;
    break;
  }
  const FOCUSABLE = "a[href], area[href], button, input, select, textarea, summary, [tabindex], [contenteditable]";
  const onOpener = !!o && !!a && !activeIsBody && (a === o || o.contains(a) || a === o.closest(FOCUSABLE));
  return {
    connected: !!o && o.isConnected,
    openerVisible: !!o && o.isConnected && vis(o),
    opacity0,
    onOpener,
    activeIsBody,
    activeVisible: !!a && !activeIsBody && vis(a) && a.checkVisibility({ opacityProperty: true, checkOpacity: true }),
    activeDesc: desc(activeIsBody ? null : a)
  };
}
function dialogGeometry(arg) {
  const st = window.__dtBeh;
  const d = st ? st.dialog : null;
  let el = st && st.box ? st.box : d;
  let via = el !== d ? "the dialog's panel (its modal root has no box)" : "the opened element";
  if (d && arg.destId !== null) {
    const sel = window.__dt.tagSel(arg.destId);
    const inner = d.matches(sel) ? d : Array.from(d.querySelectorAll(sel)).find((e) => e.getClientRects().length > 0) ?? null;
    if (inner) {
      el = inner;
      via = `the destination-tagged element (data-dt-node="${arg.destId}")`;
    }
  }
  const { w: vw, h: vh } = arg.touch ? { w: innerWidth, h: innerHeight } : window.__dt.viewport();
  let eff = scrollY;
  for (const e of [document.body, document.documentElement]) {
    if (!e || getComputedStyle(e).getPropertyValue("position") !== "fixed") continue;
    const t = parseFloat(e.style.getPropertyValue("top") || getComputedStyle(e).getPropertyValue("top"));
    if (Number.isFinite(t)) {
      eff = -t;
      break;
    }
  }
  if (!el) return { rect: { x: 0, y: 0, w: 0, h: 0 }, vw, vh, position: "", scrollY: eff, via };
  const r = el.getBoundingClientRect();
  return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, vw, vh, position: getComputedStyle(st && st.box ? st.box : el).getPropertyValue("position"), scrollY: eff, via };
}
function effScroll(_arg) {
  for (const e of [document.body, document.documentElement]) {
    if (!e || getComputedStyle(e).getPropertyValue("position") !== "fixed") continue;
    const t = parseFloat(e.style.getPropertyValue("top") || getComputedStyle(e).getPropertyValue("top"));
    if (Number.isFinite(t)) return -t;
  }
  return scrollY;
}
async function settleDialog(_arg) {
  const st = window.__dtBeh;
  const root = st ? st.dialog : null;
  const box = st && st.box ? st.box : root;
  if (!root || !box) return { animations: 0, stable: false };
  const frame = () => new Promise((r) => {
    requestAnimationFrame(() => r());
  });
  const cap = (ms) => new Promise((r) => {
    setTimeout(r, ms);
  });
  const running = (root.getAnimations ? root.getAnimations({ subtree: true }) : []).filter((a) => a.playState === "running");
  if (running.length) await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => void 0))), cap(1e3)]);
  const sig = () => {
    const r = box.getBoundingClientRect();
    return `${r.x},${r.y},${r.width},${r.height}`;
  };
  const t = Date.now();
  let last = sig(), same = 0;
  while (Date.now() - t < 1e3) {
    await frame();
    const now = sig();
    same = now === last ? same + 1 : 0;
    last = now;
    if (same >= 2) return { animations: running.length, stable: true };
  }
  return { animations: running.length, stable: false };
}
function scrimRead(_arg) {
  const st = window.__dtBeh;
  const d = st ? st.dialog : null;
  const box = st && st.box ? st.box : d;
  let backdrop = null;
  const native = !!d && d.tagName.toLowerCase() === "dialog";
  if (d && native) {
    let modal = false;
    try {
      modal = d.matches(":modal");
    } catch {
    }
    if (modal) backdrop = getComputedStyle(d, "::backdrop").getPropertyValue("background-color");
  }
  const de = document.documentElement;
  const { w: vw, h: vh } = window.__dt.viewport();
  const br = box ? box.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0, right: 0, bottom: 0 };
  const dist = (x, y) => Math.hypot(Math.max(br.x - x, 0, x - br.right), Math.max(br.y - y, 0, y - br.bottom));
  const CONTROL = 'a[href], button, input, select, textarea, summary, label, [role=button i], [role=link i], [role=menuitem i], [role=option i], [role=checkbox i], [role=tab i], [onclick], [tabindex]:not([tabindex^="-"])';
  const covers2 = (e) => {
    const r = e.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, vw) - Math.max(r.x, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.y, 0)) >= 0.9 * vw * vh;
  };
  const layered = (e) => {
    const pos = getComputedStyle(e).getPropertyValue("position");
    if (pos === "fixed") return true;
    if (pos !== "absolute") return false;
    for (let p = e.parentElement; p && p !== de; p = p.parentElement) if (getComputedStyle(p).getPropertyValue("position") === "fixed") return true;
    return false;
  };
  const alpha = (c) => {
    const t = c.trim().toLowerCase();
    if (t === "transparent") return 0;
    const m = /^(rgba?|oklab|oklch|lab|lch|color)\(([^)]*)\)$/.exec(t);
    if (!m) return null;
    const body = m[2] ?? "";
    const slash2 = body.lastIndexOf("/");
    const a = slash2 >= 0 ? body.slice(slash2 + 1).trim() : m[1] === "rgba" || m[1] === "rgb" ? (body.split(",")[3] ?? "").trim() : "";
    if (a === "") return 1;
    if (a === "none") return 0;
    const n = a.endsWith("%") ? Number(a.slice(0, -1)) / 100 : Number(a);
    return Number.isFinite(n) ? n : null;
  };
  const pts = [];
  for (const x of [4, Math.round(vw / 2), vw - 5]) for (const y of [4, Math.round(vh / 2), vh - 5]) if (!(x === Math.round(vw / 2) && y === Math.round(vh / 2))) pts.push({ x, y });
  pts.sort((a, b) => dist(b.x, b.y) - dist(a.x, a.y));
  let cover = null, point = null, hitDesc = "nothing", unreadable = null;
  for (const pt of pts) {
    if (dist(pt.x, pt.y) <= 0) continue;
    const stack = document.elementsFromPoint(pt.x, pt.y);
    const top = stack[0];
    if (top && hitDesc === "nothing") hitDesc = window.__dt.describe(top, ["id"]);
    let safe2 = true, found = false;
    for (const e of stack) {
      if (native && e === d) {
        found = true;
        break;
      }
      if (box && (e === box || box.contains(e))) {
        safe2 = false;
        break;
      }
      if (e.matches(CONTROL) || e.closest(CONTROL) !== null) {
        safe2 = false;
        break;
      }
      if (!covers2(e) || !layered(e)) {
        safe2 = false;
        break;
      }
      const bg = getComputedStyle(e).getPropertyValue("background-color");
      const a = alpha(bg);
      if (a === null) {
        unreadable = unreadable ?? bg;
        safe2 = false;
        break;
      }
      if (a > 0.05) {
        found = true;
        if (cover === null) cover = bg;
        break;
      }
    }
    if (found && safe2) {
      point = pt;
      break;
    }
  }
  return { backdrop, cover, point, hitDesc, unreadable };
}
var WALK_CAP = 150;
var UnitNavigated = class extends Error {
};
var AxeTimeout = class extends Error {
};
var AXE_CAP_MS = 2e4;
var AXE_TIMED_OUT = /* @__PURE__ */ Symbol("axe timed out");
var BatteryStop = class extends Error {
};
var endsUnit = (e, page) => {
  const k = pwErrorKind(e, page);
  return k === "navigated" || k === "gone";
};
var unitEndWhy = (e) => {
  const kind = pwErrorKind(e);
  if (e instanceof UnitNavigated || kind === "navigated") return "the page loaded a new document";
  if (e instanceof BatteryStop) return e.message;
  if (kind === "gone") return `the page or browser closed or crashed \u2014 ${pwFirstLine(e)}`;
  return `the check could not run \u2014 ${firstLine(e)}`;
};
var park = async (page, touch) => {
  await page.mouse.move(0, 0);
  if (touch) await page.mouse.move(-1, -1);
  await raf2(page);
};
async function markOpenerSeen(page, id, act, o = { tips: true }) {
  if (o.tips) await page.evaluate(tipPreMark, null).catch(() => false);
  const r = await page.evaluate(markOpener, { id });
  if (!r.sole) return r;
  act();
  const px = await ownPixels(page, { park: false });
  const own = px === null || px.why !== null;
  const why = own ? px === null ? "its pixels could not be compared" : px.why : null;
  await page.evaluate(ownDecide, { own, why });
  return { ...r, why };
}
async function mouseOpenOn(page, row, act, touch) {
  const r = await openOverlay(page, row, { activation: "mouse", synthetic: false, touch, act, beforeActivate: async () => {
    await markOpenerSeen(page, row.nodeId, act, { tips: false });
  } });
  if (r.read.lost) throw new UnitNavigated("the page loaded a new document");
  return r.why !== null ? { opened: null, why: r.why } : { opened: r.opened };
}
async function safeCloseOn(page, closedAfter, act, touch) {
  const cands = await page.evaluate(closeCandidates, null);
  for (const c of cands) {
    if (!safeCloseName(c.name, c.ariaLabel)) continue;
    const loc = byPath(page, c.path).first();
    if (await loc.evaluate(submitGuard) !== null) continue;
    const before = page.url();
    act();
    await pressAt(loc, touch);
    const closed = await closedAfter();
    if (page.url() !== before) return { closed: false, name: c.name, why: `the close control "${c.name}" navigated (${before} \u2192 ${page.url()})` };
    return closed ? { closed: true, name: c.name, why: "" } : { closed: false, name: c.name, why: `the close control "${c.name}" did not close it` };
  }
  return { closed: false, name: "", why: "no visible Cancel / Close / Dismiss / No / Not now / \xD7 button in the dialog (the probe never clicks Save, Delete, a submit or a link)" };
}
async function pressOnOpener(page, key, act) {
  const k = await page.evaluate(keyTarget, null);
  if (!k.ok) return `${k.desc}: ${k.why}`;
  const submits = await page.locator(":focus").last().evaluate(submitGuard, void 0, { timeout: 2e3 }).catch(() => "the focused element could not be checked");
  if (submits !== null) return `${k.desc} would submit a form (${submits})`;
  act();
  await page.keyboard.press(key === " " ? "Space" : key);
  return null;
}
var TRIED_CAP = 20;
function logTried(log, method, url, cap = TRIED_CAP) {
  if (log.list.length < cap) {
    log.list.push({ method, url });
    return true;
  }
  log.more++;
  return false;
}
function blockedOf(log, phases) {
  return log.list.map((w, i) => ({ method: w.method, url: w.url, phases, ...i === log.list.length - 1 && log.more > 0 ? { more: log.more } : {} }));
}
var READ_METHODS = /* @__PURE__ */ new Set(["GET", "HEAD", "OPTIONS"]);
var phaseOf = (c) => `${c.id}|${c.variant ?? ""}`;
function judgeWrites(rows, blocked) {
  return rows.map((c) => {
    const hits = blocked.filter((b) => b.phases.includes(phaseOf(c)) || b.phases.includes(`${c.id}|`));
    if (!hits.length) return c;
    const first = hits[0];
    const extra = hits.length - 1 + hits.reduce((n, b) => n + (b.more ?? 0), 0);
    return {
      ...c,
      status: "not-run",
      detail: `not-run: the page tried to write (${first ? `${first.method} ${new URL(first.url).pathname}` : "?"}${extra > 0 ? ` +${extra} more` : ""}) \u2014 blocked; not judged`,
      evidence: { ...c.evidence ?? {}, blockedWrites: hits.slice(0, 5).map((b) => ({ method: b.method, url: b.url })), was: c.status }
    };
  });
}
var originPath = (url) => {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
};
async function openWriteBlock(browser) {
  const cdp = await browser.newBrowserCDPSession();
  let current = null;
  cdp.on("Fetch.requestPaused", (ev) => {
    const method = ev.request.method.toUpperCase();
    if (READ_METHODS.has(method) || current === null || !current.armed) {
      cdp.send("Fetch.continueRequest", { requestId: ev.requestId }).catch(() => void 0);
      return;
    }
    current.write(method, originPath(ev.request.url));
    cdp.send("Fetch.failRequest", { requestId: ev.requestId, errorReason: "BlockedByClient" }).catch(() => void 0);
  });
  try {
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  } catch (e) {
    await cdp.detach().catch(() => void 0);
    throw e;
  }
  return { unit: (n) => {
    current = n;
  }, close: () => {
    cdp.detach().catch(() => void 0);
  } };
}
function unitPageHooks(net, failed) {
  return {
    prepare: async (context) => {
      await context.routeWebSocket(/.*/, (ws) => {
        const url = originPath(ws.url());
        if (net.armed) {
          const kept = net.write("WebSocket", url);
          ws.onMessage(() => {
            net.write("WebSocket", url);
          });
          if (kept) ws.close().catch(() => void 0);
          return;
        }
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          if (net.armed) net.write("WebSocket", url);
          else server.send(m);
        });
        server.onMessage((m) => {
          ws.send(m);
        });
      });
    },
    onPage: (page) => {
      page.on("requestfailed", (r) => {
        if (!net.armed && failed.length < 5) failed.push(`${r.method()} ${new URL(originPath(r.url()), "http://x").pathname} (${r.failure()?.errorText ?? "failed"})`);
      });
    }
  };
}
var sameKey = (d, p) => d.id === p.id && (d.nodeId === void 0 || d.nodeId === p.nodeId) && (d.trigger === void 0 || d.trigger === p.trigger) && (d.variant === void 0 || d.variant === p.variant);
function fill(out, produced, declared, why) {
  for (const d of declared) {
    if (produced.some((p) => sameKey(d, p))) continue;
    out.push({ id: d.id, status: "not-run", ...d.nodeId !== void 0 ? { nodeId: d.nodeId } : {}, ...d.trigger !== void 0 ? { trigger: d.trigger } : {}, ...d.variant !== void 0 ? { variant: d.variant } : {}, detail: `not-run: ${why}` });
  }
}
async function runBehaviour(session, o) {
  const t0 = Date.now();
  const opening = openWriteBlock(session.browser);
  const late = /* @__PURE__ */ Symbol("no answer");
  const block = await Promise.race([opening, sleep5(Math.min(WRITE_BLOCK_SETUP_MS, o.budgetMs), late, { ref: false })]);
  if (block === late) {
    opening.then((b) => {
      b.close();
    }, () => void 0);
    throw new Error(`the write block could not be set up (the browser did not answer within ${Math.round(Math.min(WRITE_BLOCK_SETUP_MS, o.budgetMs) / 1e3)} s)`);
  }
  try {
    return await runUnits(session, o, block, t0);
  } finally {
    block.close();
  }
}
var WRITE_BLOCK_SETUP_MS = 5e3;
async function runUnits(session, o, block, t0) {
  const ctx = {
    session,
    o,
    block,
    end: t0 + o.budgetMs,
    checks: [],
    cut: false,
    landmarks: null,
    axe: "why" in o.axe ? { ran: false, why: o.axe.why } : { ran: false, why: "axe did not run (the a11y unit was not reached)" },
    widths: [],
    forced: null,
    keyOpens: /* @__PURE__ */ new Map(),
    nonModal: /* @__PURE__ */ new Set(),
    batteryLeft: 0
  };
  await runUnit(ctx, a11yUnit(ctx));
  await runUnit(ctx, renderUnit(ctx));
  await runBattery(ctx);
  return {
    behaviour: {
      version: 1,
      ran: true,
      browser: { name: o.browserName ?? "chromium", version: session.browser.version() },
      namesComputedBy: NAMES_COMPUTED_BY,
      budgetMs: o.budgetMs,
      elapsedMs: Date.now() - t0,
      cut: ctx.cut,
      checks: ctx.checks,
      landmarks: ctx.landmarks,
      axe: ctx.axe,
      widths: ctx.widths,
      artifacts: ctx.forced ? [o.forcedPng] : [],
      writeBlock: WRITE_BLOCK_SCOPE
    },
    forcedPng: ctx.forced
  };
}
async function runUnit(ctx, unit) {
  const tu = Date.now();
  try {
    await runUnitInner(ctx, unit);
  } finally {
    if (process.env.DT_BEHAVIOUR_DEBUG) console.error(`[behaviour] ${unit.name} ${Date.now() - tu}ms`);
  }
}
async function runUnitInner(ctx, unit) {
  const { session, o, block, end, checks } = ctx;
  const produced = [];
  const budgetLeft = end - Date.now();
  const left = unit.battery ? unitCap(budgetLeft, ctx.batteryLeft) : budgetLeft;
  if (unit.battery) ctx.batteryLeft--;
  if (left <= 0) {
    ctx.cut = true;
    fill(checks, [], unit.declared, "time budget");
    return;
  }
  const unitEnd = Date.now() + left;
  let closed = false;
  let loadsAt = 0;
  let loadsNow = () => 0;
  const trace = { phases: [{ seq: 0, keys: ["reach|"] }], actions: [] };
  const tried = { list: [], more: 0 };
  const net = { armed: false, write: (method, url) => {
    const kept = logTried(tried, method, url);
    if (kept && process.env.DT_BEHAVIOUR_DEBUG) console.error(`[behaviour] ${unit.name}: blocked ${method} ${url} (in ${trace.phases.at(-1)?.keys.join(" ") ?? "?"})`);
    return kept;
  } };
  const api = (page) => ({
    page,
    add: (c) => {
      if (!closed) produced.push(c);
    },
    phase: (...keys) => {
      trace.phases.push({ seq: trace.phases.length, keys: keys.map((k) => k.includes("|") ? k : `${k}|`) });
    },
    act: () => {
      net.armed = true;
      trace.actions.push({ at: Date.now(), seq: trace.phases.length - 1 });
    },
    guard: () => {
      if (loadsNow() !== loadsAt) throw new UnitNavigated("the page loaded a new document");
    }
  });
  const blocked = () => blockedOf(tried, taintedPhases(trace));
  block.unit(net);
  const loadFailures = [];
  const raced = await session.unit({
    ms: left,
    ...unitPageHooks(net, loadFailures),
    act: async ({ page, loads }) => {
      loadsAt = loads();
      loadsNow = loads;
      if (o.measuredTags && o.measuredTags.length) {
        const diff = fingerprintDiff(o.measuredTags, await page.evaluate(visibleTags, null), unit.uses);
        if (diff !== null) throw new BatteryStop(`the page reached for this check differs from the measured page (${diff}${loadFailures.length ? `; failed while loading: ${loadFailures.slice(0, 3).join(", ")}` : ""})`);
      }
      await page.evaluate(tipPreMark, null).catch(() => false);
      await unit.run(api(page));
      return null;
    },
    // a write deferred a little after the unit's last action (an undo window) is still seen and charged — bounded by
    // the unit's own time
    beforeClose: async () => {
      const last = trace.actions.at(-1);
      const wait = last ? Math.min(WRITE_SETTLE_MS - (Date.now() - last.at), unitEnd - Date.now()) : 0;
      if (wait > 0) await sleep5(wait, void 0, { ref: false });
    },
    unreached: (f) => f.why,
    failed: unitEndWhy,
    onCut: () => {
      closed = true;
      ctx.cut = true;
    }
  });
  if (raced.cut) {
    block.unit(null);
    checks.push(...judgeWrites(produced, blocked()));
    fill(checks, produced, unit.declared, left < budgetLeft ? `time budget (this unit's share: ${Math.round(left / 1e3)} s)` : "time budget");
    return;
  }
  const r = raced.value;
  block.unit(null);
  closed = true;
  checks.push(...judgeWrites(produced, blocked()));
  if (r !== null) fill(checks, produced, unit.declared, r);
  else fill(checks, produced, unit.declared, "the unit ended before this check");
}
function a11yUnit(ctx) {
  const { o, end } = ctx;
  const touch = ctx.session.emulate.mobile === true;
  const exp = o.expectation;
  const hidden = new Set(exp.hidden && exp.hidden.ids || []);
  const subjectIds = [...new Set((exp.interactions || []).filter((r) => !hidden.has(r.nodeId) && /^on_(click|press)$/i.test(String(r.trigger))).map((r) => r.nodeId))];
  return {
    name: "a11y",
    declared: [{ id: "a11y.landmarks" }, { id: "a11y.axe" }, { id: "keyboard.reachable" }, { id: "keyboard.focus-visible" }, { id: "a11y.name" }],
    run: async (u) => {
      const { page } = u;
      await park(page, touch);
      u.phase("a11y.landmarks");
      let yaml = null;
      try {
        yaml = withoutHidden({ snapshot: await page.locator("body").ariaSnapshot({ timeout: Math.min(ctx.session.timeout, 1e4) }) }, await page.evaluate(hiddenValues)).snapshot;
      } catch (e) {
        if (endsUnit(e, page)) throw e;
      }
      const tree = yaml === null ? null : parseAriaLandmarkTree(yaml);
      ctx.landmarks = tree ? tree.landmarks : null;
      for (const c of landmarkFindings(tree, tree ? await page.evaluate(unnamedRegions, null) : [])) u.add(c);
      u.guard();
      u.phase("a11y.axe");
      if ("why" in o.axe) u.add({ id: "a11y.axe", status: "not-run", detail: `not-run: ${o.axe.why}` });
      else {
        try {
          await page.evaluate(o.axe.source);
          const axeCap = Math.max(1e3, Math.min(AXE_CAP_MS, end - Date.now()));
          const res = await Promise.race([
            page.evaluate(`(async () => { const r = await axe.run(document, { resultTypes: ["violations"], iframes: false }); return { version: axe.version, violations: r.violations.map((v) => ({ id: v.id, impact: v.impact == null ? null : String(v.impact), nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 3).map((n) => Array.isArray(n.target) ? n.target.map(String).join(" ") : String(n.target)) })) }; })()`),
            sleep5(axeCap, AXE_TIMED_OUT, { ref: false })
          ]);
          if (res === AXE_TIMED_OUT) throw new AxeTimeout(`axe timed out after ${Math.round(axeCap / 1e3)} s`);
          const parsed = readAxeResult(res, o.axe.version);
          ctx.axe = parsed;
          if (parsed.ran) {
            const st = axeStatus(parsed.violations);
            const list = parsed.violations.map((v) => `${v.id} (${v.impact ?? "?"}, ${v.nodes} node${v.nodes === 1 ? "" : "s"})`).join(", ");
            u.add({ id: "a11y.axe", status: st, detail: st === "pass" ? `axe-core ${parsed.version}: no violations (main frame; iframes not scanned)` : `axe-core ${parsed.version}: ${parsed.violations.length} violation(s) \u2014 ${list} (critical/serious = fail, moderate/minor = warn; main frame; iframes not scanned)`, evidence: { version: parsed.version, violations: parsed.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes, help: v.help, targets: v.targets })) } });
          }
        } catch (e) {
          if (endsUnit(e, page)) throw e;
          ctx.axe = { ran: false, why: e instanceof AxeTimeout ? e.message : `axe-core ${o.axe.version} failed in the page: ${firstLine(e)}` };
          u.add({ id: "a11y.axe", status: "not-run", detail: `not-run: ${ctx.axe.why}` });
        }
      }
      u.guard();
      await park(page, touch);
      u.phase("keyboard.reachable", "keyboard.focus-visible", "a11y.name");
      const walkStarted = await page.evaluate(sentinelInsert, null);
      let walkEnd = walkStarted ? "cap" : "start";
      for (let i = 0; walkStarted && i < WALK_CAP; i++) {
        u.act();
        await page.keyboard.press("Tab");
        const s = await page.evaluate(walkStep, { record: true });
        if (s.end !== null) {
          walkEnd = s.end;
          break;
        }
      }
      u.guard();
      const { n: nStops, visible: stopVisible } = await page.evaluate(stopsCount, null);
      const visibleAt = (i) => stopVisible[i] === true;
      const subs = [];
      for (const id of subjectIds) {
        const mo = await markOpenerSeen(page, id, u.act);
        subs.push({ ...await page.evaluate(subjectRead, { id }), why: mo.why });
      }
      const reachRows = [];
      let reachedOk = 0, reachTotal = 0;
      const roving = [];
      for (const s of subs) {
        if (s.count !== 1) continue;
        reachTotal++;
        const ev = { visibility: s.visibility, tabindex: s.tabindex, tag: s.tag };
        if (!s.hasBox) {
          reachRows.push({ id: "keyboard.reachable", status: "not-run", nodeId: s.id, detail: "not-run: display:none at rest (no layout box) \u2014 nothing to reach", evidence: ev });
          continue;
        }
        if (s.disabled) {
          reachRows.push({ id: "keyboard.reachable", status: "not-run", nodeId: s.id, detail: "not-run: disabled", evidence: ev });
          continue;
        }
        if (s.stop < 0) {
          if (s.closedIn !== null) {
            reachRows.push({ id: "keyboard.reachable", status: "not-run", nodeId: s.id, detail: `not-run: inside a closed container (${s.closedIn}) \u2014 reachable once it is opened`, evidence: ev });
            continue;
          }
          if (walkEnd === "start") {
            reachRows.push({ id: "keyboard.reachable", status: "not-run", nodeId: s.id, detail: "not-run: the Tab walk could not establish its focus starting point", evidence: ev });
            continue;
          }
          if (walkEnd === "cap") {
            reachRows.push({ id: "keyboard.reachable", status: "not-run", nodeId: s.id, detail: `not-run: the Tab walk stopped at ${WALK_CAP} Tab presses (${nStops} stops) before reaching it`, evidence: ev });
            continue;
          }
          if (s.group === "native") {
            reachedOk++;
            continue;
          }
          if (s.inside !== null) {
            reachRows.push({ id: "keyboard.reachable", status: "not-run", nodeId: s.id, detail: `not-run: the opener is a container; Tab reaches ${s.inside} inside it, which is not the opener's own control${s.why !== null ? ` \u2014 ${s.why}` : ""} (keyboard.activation reports it)`, evidence: ev });
            continue;
          }
          if (s.group === "arrows") {
            roving.push({ s, ev });
            continue;
          }
          reachRows.push({ id: "keyboard.reachable", status: "fail", nodeId: s.id, detail: `not reached by Tab (computed visibility ${s.visibility || "?"}, tabindex ${s.tabindex ?? "none"}, <${s.tag}>) \u2014 a keyboard user cannot reach this control; hover-only actions must stay focusable (opacity + :focus-within, never visibility:hidden), and a clickable non-button needs tabindex="0" or a <button>`, evidence: ev });
          continue;
        }
        if (!visibleAt(s.stop)) {
          reachRows.push({ id: "keyboard.reachable", status: "warn", nodeId: s.id, detail: "reached by Tab but invisible while focused (opacity 0 / hidden) \u2014 reveal it on focus too (e.g. group-focus-within:opacity-100)", evidence: { ...ev, stop: s.stop } });
          continue;
        }
        reachedOk++;
      }
      const addReach = () => {
        for (const c of perElement("keyboard.reachable", reachRows, reachedOk, reachTotal, "interactive element(s) reached by Tab (or the arrow keys of their group) and visible while focused")) u.add(c);
      };
      if (!roving.length) addReach();
      if (reachTotal === 0) u.add({ id: "keyboard.reachable", status: "not-run", detail: "not-run: the expectation lists no click/press interaction tagged exactly once on the screen" });
      const fvRows = [];
      let fvOk = 0;
      const fvN = Math.min(nStops, 60);
      const shot = (clip) => page.screenshot({ clip, animations: "disabled", caret: "hide" });
      u.phase("keyboard.focus-visible");
      const fvRes = [];
      for (let i = 0; i < fvN; i++) {
        u.guard();
        if (!await page.evaluate(focusBefore, { i })) {
          fvRes.push({ i, status: "not-run", detail: "not-run: could not focus the stop before it" });
          continue;
        }
        u.act();
        await page.keyboard.press("Tab");
        await raf2(page);
        let f = await page.evaluate(focusedStop, { i });
        for (let k = 0; k < 10 && !f.ok && f.onPrev; k++) {
          u.act();
          await page.keyboard.press("Tab");
          await raf2(page);
          f = await page.evaluate(focusedStop, { i });
        }
        if (!f.ok) {
          fvRes.push({ i, status: "not-run", detail: "not-run: a Tab from the previous stop did not land on it again" });
          continue;
        }
        if (!f.visible) {
          fvRes.push({ i, status: "not-run", detail: "not-run: invisible while focused (keyboard.reachable reports it when it is an interaction)" });
          continue;
        }
        const around = (r) => {
          const M = 8, x0 = Math.max(0, Math.floor(r.x - M)), y0 = Math.max(0, Math.floor(r.y - M));
          const x1 = Math.min(f.vw, Math.ceil(r.x + r.w + M)), y1 = Math.min(f.vh, Math.ceil(r.y + r.h + M));
          return x1 - x0 < 1 || y1 - y0 < 1 ? null : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
        };
        const clip = around(f.rect);
        if (!clip) {
          fvRes.push({ i, status: "not-run", detail: "not-run: off screen while focused" });
          continue;
        }
        const focusedPng = await shot(clip);
        const looksFocused = await page.evaluate(wrapperLooks, { i });
        await page.evaluate(blurActive, null);
        await raf2(page);
        const blurredPng = await shot(clip);
        const evidence = { outlineStyle: f.outlineStyle, outlineWidth: f.outlineWidth, boxShadow: f.boxShadow, focusVisible: f.focusVisible };
        let same = focusedPng.equals(blurredPng);
        const looks = same ? await page.evaluate(wrapperLooks, { i }) : [];
        const wrap = looks.filter((w, k) => looksFocused[k] !== void 0 && looksFocused[k].look !== w.look);
        const l = Math.min(...wrap.map((w) => w.x)), t = Math.min(...wrap.map((w) => w.y));
        const wide = wrap.length ? around({ x: l, y: t, w: Math.max(...wrap.map((w) => w.x + w.w)) - l, h: Math.max(...wrap.map((w) => w.y + w.h)) - t }) : null;
        if (wide) {
          const before = await shot(wide);
          u.act();
          if (await page.evaluate(focusBefore, { i })) await page.keyboard.press("Tab");
          await raf2(page);
          if ((await page.evaluate(focusedStop, { i })).ok) same = (await shot(wide)).equals(before);
          await page.evaluate(blurActive, null);
          await raf2(page);
        }
        if (same) fvRes.push({ i, status: "fail", detail: `no visible focus indicator: focused and unfocused look identical (\xB18 px around it, and around any box that wraps it alone) \u2014 outline-style ${f.outlineStyle || "?"}, box-shadow ${f.boxShadow || "?"}; a utility that hides the outline needs a visible replacement on :focus-visible (e.g. Tailwind v4 focus-visible:outline-solid, or a ring)`, evidence });
        else {
          fvRes.push({ i, status: "pass", detail: "", evidence });
          fvOk++;
        }
      }
      await page.evaluate(sentinelRemove, null);
      const info = await page.evaluate(stopsInfo, null);
      for (const r of fvRes) {
        if (r.status === "pass") continue;
        const s = info[r.i];
        fvRows.push({ id: "keyboard.focus-visible", status: r.status, ...s && s.dt !== null ? { nodeId: s.dt } : {}, ...s ? { target: s.path } : {}, detail: r.detail, ...r.evidence ? { evidence: r.evidence } : {} });
      }
      if (nStops > 60) fvRows.push({ id: "keyboard.focus-visible", status: "not-run", detail: `not-run: ${nStops - 60} Tab stop(s) after the first 60`, evidence: { count: nStops - 60 } });
      for (const c of perElement("keyboard.focus-visible", fvRows, fvOk, fvN, "Tab stop(s) show a visible focus indicator")) u.add(c);
      if (nStops === 0) u.add({ id: "keyboard.focus-visible", status: "not-run", detail: "not-run: Tab reached no focusable element" });
      u.phase("a11y.name");
      const nameRows = [];
      let nameOk = 0, judged = 0;
      const nameWhat = `Tab stop(s) have a role and an accessible name (${NAMES_COMPUTED_BY})`;
      try {
        for (const [i, s] of info.entries()) {
          judged = i;
          u.guard();
          if (!s.connected) {
            nameRows.push({ id: "a11y.name", status: "not-run", ...s.dt !== null ? { nodeId: s.dt } : {}, target: s.path, detail: "not-run: left the document during the walk" });
            continue;
          }
          let snap = "";
          try {
            snap = await byPath(page, s.path).first().ariaSnapshot({ timeout: 2e3 });
          } catch (e) {
            if (endsUnit(e, page)) throw e;
            nameRows.push({ id: "a11y.name", status: "not-run", ...s.dt !== null ? { nodeId: s.dt } : {}, target: s.path, detail: `not-run: no accessibility snapshot (${firstLine(e)})` });
            continue;
          }
          const n = nameStatus(snap, s);
          const ev = { snapshot: s.masked ? "(it holds text the page masks: not written)" : (snap.split("\n")[0] ?? "").slice(0, 120), tag: s.tag, stop: i, ...s.domName !== null ? { domName: s.domName } : {} };
          if (n.status === "warn") nameRows.push({ id: "a11y.name", status: "warn", ...s.dt !== null ? { nodeId: s.dt } : {}, target: s.path, detail: `a focusable <${s.tag}> with no role \u2014 give it a role (or use a native control) and a name; names computed by ${NAMES_COMPUTED_BY}`, evidence: ev });
          else if (n.status === "fail") nameRows.push({ id: "a11y.name", status: "fail", ...s.dt !== null ? { nodeId: s.dt } : {}, target: s.path, detail: `${n.role} with no accessible name \u2014 an icon-only control needs aria-label (or visible text); names computed by ${NAMES_COMPUTED_BY}`, evidence: ev });
          else nameOk++;
        }
      } catch (e) {
        for (const c of perElement("a11y.name", nameRows, nameOk, judged, nameWhat)) u.add(c);
        u.add({ id: "a11y.name", status: "not-run", detail: `not-run: ${info.length - judged} of ${info.length} Tab stop(s) not checked \u2014 ${unitEndWhy(e)}`, evidence: { count: info.length - judged, of: info.length } });
        throw e;
      }
      for (const c of perElement("a11y.name", nameRows, nameOk, info.length, nameWhat)) u.add(c);
      if (info.length === 0) u.add({ id: "a11y.name", status: "not-run", detail: "not-run: Tab reached no focusable element" });
      if (!roving.length) return;
      u.phase("keyboard.reachable");
      for (const { s, ev } of roving) {
        await markOpenerSeen(page, s.id, u.act);
        await page.evaluate(subjectRead, { id: s.id });
        let there = false;
        for (const second of [false, true]) {
          const g = there ? null : await page.evaluate(rovingStart, null);
          for (let i = 0; g !== null && !there && i < g.presses; i++) {
            u.guard();
            u.act();
            await page.keyboard.press(g.vertical !== second ? "ArrowDown" : "ArrowRight");
            await raf2(page);
            there = await page.evaluate(rovingThere, null);
          }
        }
        if (there) reachedOk++;
        else reachRows.push({ id: "keyboard.reachable", status: "fail", nodeId: s.id, detail: `reached neither by Tab nor by the arrow keys (tabindex ${s.tabindex ?? "none"}, <${s.tag}>) \u2014 Tab enters its group at another control, so the arrow keys must move focus to this one`, evidence: ev });
      }
      addReach();
    }
  };
}
function renderUnit(ctx) {
  const { o, widths } = ctx;
  const designW = ctx.session.viewport.w, designH = ctx.session.viewport.h;
  const mid = designW >= 1280, narrow = designW > 320;
  return {
    name: "render",
    declared: [
      { id: "forced-colors.visible" },
      { id: "layout.subpixel", variant: "design" },
      ...mid ? [{ id: "overflow.mid" }, { id: "layout.subpixel", variant: `1024x${designH}` }] : [],
      ...narrow ? [{ id: "overflow.narrow" }, { id: "layout.subpixel", variant: `320x${designH}` }] : []
    ],
    run: async (u) => {
      const { page } = u;
      await park(page, ctx.session.emulate.mobile === true);
      u.phase("forced-colors.visible");
      if ((o.browserName ?? "chromium") !== "chromium") u.add({ id: "forced-colors.visible", status: "unsupported", detail: "forced colours are emulated in Chromium only" });
      else {
        const cands = await page.evaluate(maskCandidates, { cap: 40 });
        const pairs = [];
        const toggle = async (i) => {
          u.act();
          const r = await page.evaluate(maskShow, { i });
          if (!r) return null;
          await raf2(page);
          const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y)), x1 = Math.min(r.vw, Math.ceil(r.x + r.w)), y1 = Math.min(r.vh, Math.ceil(r.y + r.h));
          if (x1 - x0 < 1 || y1 - y0 < 1) return null;
          const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
          const a = await page.screenshot({ clip, animations: "disabled", caret: "hide" });
          await page.evaluate(maskHide, { i, hide: true });
          await raf2(page);
          const b = await page.screenshot({ clip, animations: "disabled", caret: "hide" });
          await page.evaluate(maskHide, { i, hide: false });
          return { differs: !a.equals(b), clip };
        };
        for (let i = 0; i < cands.length; i++) {
          u.guard();
          const t = await toggle(i);
          pairs.push({ normalDiffers: t ? t.differs : false, clip: t ? t.clip : null });
        }
        u.act();
        await page.emulateMedia({ forcedColors: "active" });
        await page.evaluate(scrollToY, { y: 0 });
        await raf2(page);
        ctx.forced = await page.screenshot({ animations: "disabled", caret: "hide" });
        const rows = [];
        let okN = 0, total = 0;
        for (let i = 0; i < cands.length; i++) {
          u.guard();
          const c = cands[i];
          const p = pairs[i];
          if (!c || !p) continue;
          const nodeId = c.dt !== null ? { nodeId: c.dt } : {};
          if (!p.normalDiffers) {
            rows.push({ id: "forced-colors.visible", status: "not-run", ...nodeId, detail: "not-run: hiding it changes nothing even in normal colours (covered or blank)" });
            continue;
          }
          total++;
          const t = await toggle(i);
          if (t === null) {
            rows.push({ id: "forced-colors.visible", status: "not-run", ...nodeId, detail: "not-run: not on screen under forced colours" });
            continue;
          }
          if (!t.differs) rows.push({ id: "forced-colors.visible", status: "fail", ...nodeId, detail: `a CSS-mask icon (<${c.tag}>${c.dt !== null ? ` in data-dt-node="${c.dt}"` : ""}) vanishes under forced colours: its background-color is forced to Canvas \u2014 add forced-color-adjust:none, or background-color:CanvasText inside @media (forced-colors: active) (an inline SVG with fill=currentColor needs nothing)` });
          else okN++;
        }
        await page.emulateMedia({ forcedColors: "none" });
        await raf2(page);
        for (const c of perElement("forced-colors.visible", rows, okN, total, "CSS-mask icon(s) stay visible under forced colours")) u.add(c);
        if (!cands.length) u.add({ id: "forced-colors.visible", status: "not-run", detail: "not-run: no CSS-mask icon on the screen (the only kind this check tests: SVG fill/stroke, <img> and url() backgrounds are not forced; plain background-colour boxes become Canvas by design)" });
      }
      u.phase("layout.subpixel", "overflow.mid", "overflow.narrow");
      const subRows = (variant, list) => {
        const rows = list.map((s) => ({ id: "layout.subpixel", status: "warn", variant, ...s.dt !== null ? { nodeId: s.dt } : {}, target: s.path, detail: `<${s.tag}>${s.text ? ` "${s.text}"` : ""} renders ${s.width}px wide \u2014 a collapsed ${s.tag === "td" || s.tag === "th" ? "table column" : "text box"} (a behaviour warning, not a fidelity delta)`, evidence: { width: s.width } }));
        if (rows.length) for (const c of perElement("layout.subpixel", rows, 0, 0, "", variant)) u.add(c);
        else u.add({ id: "layout.subpixel", status: "pass", variant, detail: "no table cell or text renders under 1px wide" });
      };
      const touch = ctx.session.emulate.mobile === true;
      const overflowNow = async () => {
        const { compatMode, ...rest } = await page.evaluate(readPageOverflow, null);
        return { ...rest, ...touch ? { viewport: await page.evaluate(layoutViewport) } : {}, ...compatMode !== "CSS1Compat" ? { compatMode } : {} };
      };
      u.act();
      await page.evaluate(scrollToY, { y: 0 });
      const designSub = await page.evaluate(subpixelRead, null);
      widths.push({ role: "design", overflow: await overflowNow(), subpixel: designSub });
      subRows("design", designSub);
      const settleResize = async (w) => {
        u.act();
        await page.setViewportSize({ width: w, height: designH });
        await raf2(page);
        const t = Date.now();
        let last = "", stable = 0;
        for (; ; ) {
          await sleep5(100);
          const s = await page.evaluate(docSize, null);
          const sig = `${s.sw}x${s.sh}`;
          stable = sig === last ? stable + 1 : 0;
          last = sig;
          if (stable >= 2 && Date.now() - t >= 300 || Date.now() - t >= 1500) break;
        }
      };
      const at = async (role, w) => {
        u.guard();
        await settleResize(w);
        u.guard();
        const ov = await overflowNow();
        const sub = await page.evaluate(subpixelRead, null);
        widths.push({ role, overflow: ov, subpixel: sub });
        const variant = `${w}x${designH}`;
        const id = role === "mid" ? "overflow.mid" : "overflow.narrow";
        if (touch && ov.clientWidth > w + 1) {
          const why = `not-run: at ${w} px the page is laid out ${ov.clientWidth} px wide (no viewport meta): its reflow was not tested`;
          u.add({ id, status: "not-run", variant, detail: why });
          u.add({ id: "layout.subpixel", status: "not-run", variant, detail: why });
          return;
        }
        const note = "live resize: load-time-only layouts not reproduced";
        const evidence = { viewport: variant, scrollWidth: ov.scrollWidth, clientWidth: ov.clientWidth, overflowX: ov.overflowX, offenders: ov.offenders.map((x) => ({ path: x.path, dt: x.dt, right: x.right })), note };
        if (ov.scrollable) {
          const twoD = role === "narrow" && await page.evaluate(offendersAre2D, { paths: ov.offenders.map((x) => x.path) });
          const names = ov.offenders.slice(0, 3).map((x) => x.dt !== null ? `data-dt-node="${x.dt}"` : x.path).join(", ");
          u.add({ id, status: "warn", variant, detail: `at ${w}px the page scrolls sideways (scrollWidth ${ov.scrollWidth} > ${ov.clientWidth}; widest: ${names || "?"})${role === "narrow" ? " \u2014 WCAG 1.4.10 reflow" : ""}${twoD ? "; WCAG 1.4.10 2-D content exception may apply (every offender is inside a table/pre/figure/media/grid)" : ""} (${note})`, evidence });
        } else u.add({ id, status: "pass", variant, detail: `no sideways scroll at ${w}px (${note})`, evidence });
        subRows(variant, sub);
      };
      if (mid) await at("mid", 1024);
      if (narrow) await at("narrow", 320);
      if (!mid) u.add({ id: "overflow.mid", status: "not-run", detail: `not-run: the design is ${designW}px wide (the 1024px check runs for designs \u2265 1280px)` });
      if (!narrow) u.add({ id: "overflow.narrow", status: "not-run", detail: `not-run: the design is ${designW}px wide (not wider than 320px)` });
    }
  };
}
async function runBattery(ctx) {
  const { o, checks, keyOpens } = ctx;
  const exp = o.expectation;
  const { battery, skipped } = batteryRows(exp, o.driven);
  for (const { row, why } of skipped) for (const id of DIALOG_IDS) checks.push({ id, status: "not-run", nodeId: row.nodeId, trigger: row.trigger, detail: `not-run: ${why}` });
  ctx.batteryLeft = battery.length * 2;
  for (const row of battery) {
    const key = `${row.nodeId}|${row.trigger}`;
    const base = { nodeId: row.nodeId, trigger: row.trigger };
    const destId = row.destinationId ?? null;
    const uses = destId === null ? [row.nodeId] : [row.nodeId, destId];
    const b = { row, key, base, destId, uses };
    await runUnit(ctx, keyUnit(ctx, b));
    if (keyOpens.get(key) !== null && checks.some((c) => c.id === "keyboard.activation" && c.nodeId === row.nodeId && c.trigger === row.trigger && c.status === "not-run")) keyOpens.set(key, null);
    await runUnit(ctx, scrollUnit(ctx, b));
  }
}
function keyUnit(ctx, b) {
  const { keyOpens, nonModal } = ctx;
  const touch = ctx.session.emulate.mobile === true;
  const { row, key, base, destId, uses } = b;
  return {
    name: `keyboard ${key}`,
    battery: true,
    uses,
    declared: [
      { id: "keyboard.activation", ...base },
      { id: "dialog.focus-on-open", ...base },
      { id: "dialog.focus-trap", ...base },
      { id: "dialog.escape-closes", ...base },
      { id: "dialog.focus-return", ...base, variant: "escape" },
      { id: "dialog.focus-return", ...base, variant: "close" },
      { id: "dialog.nested-escape", ...base }
    ],
    run: async (u) => {
      const { page } = u;
      const add = (c2) => u.add({ ...c2, ...base });
      await park(page, touch);
      const keyOpen = async (key2) => {
        const r = await openOverlay(page, row, { activation: "key", press: () => pressOnOpener(page, key2, u.act), act: u.act });
        if (r.read.lost) throw new UnitNavigated("the page loaded a new document");
        return r.why !== null ? { opened: null, blocked: r.why } : { opened: r.opened, blocked: null };
      };
      const mouseOpen = async () => mouseOpenOn(page, row, u.act, touch);
      u.phase("keyboard.activation");
      const marked = await markOpenerSeen(page, row.nodeId, u.act);
      const walkStarted = await page.evaluate(sentinelInsert, null);
      let reachedOpener = false;
      let ancestorStop = null, insideStop = null;
      for (let i = 0; walkStarted && i < WALK_CAP; i++) {
        u.act();
        await page.keyboard.press("Tab");
        const s = await page.evaluate(walkStep, { record: true });
        if (s.opener) {
          reachedOpener = true;
          break;
        }
        if (s.ancestor !== null && ancestorStop === null) ancestorStop = s.ancestor;
        if (s.inside !== null && insideStop === null) insideStop = s.inside;
        if (s.end !== null) break;
      }
      await page.evaluate(sentinelRemove, null);
      u.guard();
      let opened = null;
      let via = null;
      const notSelf = (what) => `not-run: the Tab stop at the opener is not the opener itself (${what}) \u2014 no key is pressed there`;
      if (!reachedOpener) add({ id: "keyboard.activation", status: "not-run", detail: insideStop !== null ? notSelf(`the opener is a container; its focusable child ${insideStop} is not pressed${marked.why !== null ? ` \u2014 ${marked.why}` : ""}`) : ancestorStop !== null ? notSelf(`${ancestorStop}, an ancestor of it`) : !walkStarted ? "not-run: the Tab walk could not establish its focus starting point" : "not-run: Tab never reaches the opener (keyboard.reachable reports it)" });
      else {
        const e1 = await keyOpen("Enter");
        if (e1.blocked !== null) add({ id: "keyboard.activation", status: "not-run", detail: notSelf(e1.blocked) });
        else {
          opened = e1.opened;
          let spaceBlocked = null;
          if (opened) via = "Enter";
          else {
            u.guard();
            const e2 = await keyOpen(" ");
            spaceBlocked = e2.blocked;
            opened = e2.opened;
            if (opened) via = " ";
          }
          add(via === "Enter" ? { id: "keyboard.activation", status: "pass", detail: "Tab reaches the opener and Enter opens the dialog" } : via === " " ? { id: "keyboard.activation", status: "warn", detail: "only Space opens it, Enter does not \u2014 a button opens on both (a <button> does this by itself)" } : { id: "keyboard.activation", status: "fail", detail: `Tab reaches the opener but ${spaceBlocked === null ? "neither Enter nor Space opens" : `Enter does not open (Space not pressed: ${spaceBlocked})`} the dialog \u2014 a div with only onclick? use <button> (or handle Enter and Space)` });
        }
      }
      keyOpens.set(key, via);
      u.guard();
      const open = async () => {
        if (via !== null) {
          await markOpenerSeen(page, row.nodeId, u.act);
          await page.evaluate(focusOpener, { preventScroll: false });
          const r = await keyOpen(via);
          if (r.blocked === null) return { opened: r.opened };
        }
        return mouseOpen();
      };
      if (!opened) {
        u.phase("dialog.focus-on-open");
        const m = await mouseOpen();
        opened = m.opened;
        if (!opened) throw new BatteryStop(`the dialog did not open in the battery's page (${m.why ?? "nothing opened within 2 s"})`);
      }
      const kind = await page.evaluate(markDialog, { path: opened.selector });
      if (!kind.found) throw new BatteryStop("the opened element could not be found again");
      if (!(kind.modal || kind.dialogOpen || kind.ariaModal)) {
        nonModal.add(key);
        throw new BatteryStop(`the opened element is not a modal dialog \u2014 ${NOT_MODAL}`);
      }
      const modal = kind.modal || kind.ariaModal;
      u.phase("dialog.focus-on-open");
      await park(page, touch);
      let f0 = await page.evaluate(focusVsDialog, { destId });
      for (const until = Date.now() + 1e3; !f0.inside && Date.now() < until; ) {
        await sleep5(50);
        f0 = await page.evaluate(focusVsDialog, { destId });
      }
      add(f0.inside ? { id: "dialog.focus-on-open", status: "pass", detail: `focus moved into the dialog (initial target ${f0.desc}; recorded, not graded)`, evidence: { initial: f0.desc } } : { id: "dialog.focus-on-open", status: "fail", detail: `focus stayed ${f0.body ? "on <body>" : `on ${f0.desc}, outside the dialog`} when it opened \u2014 move focus into the dialog (its first control or its heading)`, evidence: { active: f0.desc } });
      u.guard();
      u.phase("dialog.focus-trap");
      if (!modal) add({ id: "dialog.focus-trap", status: "not-run", detail: "not-run: a non-modal dialog[open] (show()) does not trap focus" });
      else {
        const n = await page.evaluate(dialogTabbables, null);
        if (n > 30) add({ id: "dialog.focus-trap", status: "not-run", detail: "not-run: too many tabbables to prove a trap (more than 30 in the dialog)" });
        let escaped = n > 30 ? "" : null;
        for (const k of ["Tab", "Shift+Tab"]) {
          for (let i = 0; i < n + 2 && escaped === null; i++) {
            u.act();
            await page.keyboard.press(k);
            const f = await page.evaluate(focusVsDialog, { destId });
            if (!f.inside && !f.body) escaped = `${k} \xD7${i + 1} moved focus to ${f.desc}`;
          }
        }
        if (n <= 30) add(escaped === null ? { id: "dialog.focus-trap", status: "pass", detail: `Tab and Shift+Tab \xD7${n + 2} each stay inside the dialog (${n} tabbable element(s))` } : { id: "dialog.focus-trap", status: "fail", detail: `focus left the modal dialog: ${escaped} \u2014 trap Tab inside a modal (showModal() does, a div needs a focus trap)` });
      }
      u.guard();
      u.phase("dialog.escape-closes", "dialog.focus-return|escape");
      await page.evaluate(tipsMark, null);
      u.act();
      await page.keyboard.press("Escape");
      const closedAfter = async () => {
        const t = Date.now();
        for (; ; ) {
          await raf2(page);
          if (!await page.evaluate(dialogOpenNow, null)) return true;
          if (Date.now() - t >= 1e3) return false;
          await sleep5(100);
        }
      };
      let escClosed = await closedAfter(), tipFirst = false;
      if (!escClosed && await page.evaluate(tipGone, null)) {
        tipFirst = true;
        u.act();
        await page.keyboard.press("Escape");
        escClosed = await closedAfter();
      }
      add(escClosed ? { id: "dialog.escape-closes", status: "pass", detail: tipFirst ? "Escape closes the dialog (the first one closed an open tooltip)" : "Escape closes the dialog" } : { id: "dialog.escape-closes", status: modal ? "fail" : "warn", detail: `Escape left the ${modal ? "modal " : ""}dialog open \u2014 close it on Escape (showModal() does; a div dialog needs a keydown handler)` });
      let closedBy = "";
      const focusReturn = async (variant) => {
        await park(page, touch);
        const r = await page.evaluate(focusReturnRead, null);
        const s = focusReturnStatus(r);
        add({
          id: "dialog.focus-return",
          status: s.status,
          variant,
          detail: `after ${variant === "escape" ? "Escape" : `the close control "${closedBy}"`}: ${s.detail}`,
          evidence: { active: r.activeDesc, openerVisible: r.openerVisible, opacity0: r.opacity0, connected: r.connected, ...variant === "close" ? { closedBy } : {} }
        });
      };
      const safeClose = async () => {
        const r = await safeCloseOn(page, closedAfter, u.act, touch);
        closedBy = r.name;
        return r;
      };
      let closeDone = false;
      if (escClosed) await focusReturn("escape");
      else {
        add({ id: "dialog.focus-return", status: "not-run", variant: "escape", detail: "not-run: Escape did not close the dialog" });
        u.phase("dialog.focus-return|close");
        const c2 = await safeClose();
        if (!c2.closed) {
          add({ id: "dialog.focus-return", status: "not-run", variant: "close", detail: `not-run: ${c2.why ?? "the dialog stayed open"}` });
          throw new BatteryStop(`the dialog could not be closed for a fresh open (${c2.why ?? "?"})`);
        }
        await focusReturn("close");
        closeDone = true;
      }
      u.guard();
      u.phase("dialog.nested-escape");
      const o2 = await open();
      if (!o2.opened) throw new BatteryStop(`the dialog did not open again (${o2.why ?? "nothing opened within 2 s"})`);
      await page.evaluate(markDialog, { path: o2.opened.selector });
      const first = await page.evaluate(expanderFind, { first: true });
      let stillOpen = true;
      if (first.path === null) {
        add(first.nativePicker ? { id: "dialog.nested-escape", status: "not-run", synthetic: true, detail: "not-run: native picker: synthetic (headless), not a real-browser observation \u2014 the dialog holds only a native <select>/date control, whose popup headless Chromium does not open" } : { id: "dialog.nested-escape", status: "not-run", detail: "not-run: no expandable control ([aria-expanded]) in the dialog" });
      } else {
        const CAP = 12;
        const opens = async () => {
          const t = Date.now();
          while (Date.now() - t < 1e3) {
            if (await page.evaluate(expanderState, null) === "true") return true;
            await sleep5(100);
          }
          return false;
        };
        const whyNot = [];
        let x = first, tried = 0, popup = false;
        while (!popup && x.path !== null && tried < CAP) {
          tried++;
          const loc = byPath(page, x.path).first();
          if (await loc.evaluate(submitGuard) !== null) whyNot.push("the expandable control would submit a form");
          else {
            u.guard();
            u.act();
            await pressAt(loc, touch);
            if (!await opens()) whyNot.push(`${x.desc} never reported aria-expanded="true" within 1 s of a ${touch ? "tap" : "click"}`);
            else {
              await raf2(page);
              popup = await page.evaluate(expanderPopup, null);
              if (!popup) whyNot.push(`${x.desc} opens a region inside the dialog (an accordion), not a popup over it \u2014 Escape is the dialog's there`);
            }
          }
          if (!popup) x = await page.evaluate(expanderFind, { first: false });
        }
        {
          if (!popup) add({ id: "dialog.nested-escape", status: "not-run", detail: `not-run: ${[...new Set(whyNot)].slice(0, 3).join("; ")}${x.path !== null ? ` (only the first ${CAP} controls were tried)` : ""}` });
          else {
            const escape = async () => {
              await page.evaluate(tipsMark, null);
              u.act();
              await page.keyboard.press("Escape");
              await raf2(page);
              await sleep5(150);
              await raf2(page);
              return { dlgOpen: await page.evaluate(dialogOpenNow, null), ctl: await page.evaluate(expanderState, null) };
            };
            let { dlgOpen, ctl } = await escape();
            if (dlgOpen && ctl === "true" && await page.evaluate(tipGone, null)) ({ dlgOpen, ctl } = await escape());
            stillOpen = dlgOpen;
            add(!dlgOpen ? { id: "dialog.nested-escape", status: "fail", detail: `Escape on the open ${x.desc} closed the whole dialog \u2014 the inner control must handle Escape (collapse it, preventDefault + stopPropagation) so the dialog stays open` } : ctl === "true" ? { id: "dialog.nested-escape", status: "warn", detail: `Escape left ${x.desc} expanded (the dialog stayed open) \u2014 Escape should collapse it first` } : { id: "dialog.nested-escape", status: "pass", detail: `Escape collapsed ${x.desc} and the dialog stayed open` });
          }
        }
      }
      u.guard();
      if (closeDone) return;
      u.phase("dialog.focus-return|close");
      if (!stillOpen || !await page.evaluate(dialogOpenNow, null)) {
        const o3 = await open();
        if (!o3.opened) {
          add({ id: "dialog.focus-return", status: "not-run", variant: "close", detail: `not-run: the dialog did not open again (${o3.why ?? "nothing opened"})` });
          return;
        }
        await page.evaluate(markDialog, { path: o3.opened.selector });
      }
      const c = await safeClose();
      if (!c.closed) {
        add({ id: "dialog.focus-return", status: "not-run", variant: "close", detail: `not-run: ${c.why ?? "the dialog stayed open"}` });
        return;
      }
      await focusReturn("close");
    }
  };
}
function scrollUnit(ctx, b) {
  const { keyOpens, nonModal } = ctx;
  const touch = ctx.session.emulate.mobile === true;
  const { row, key, base, destId, uses } = b;
  return {
    name: `scroll ${key}`,
    battery: true,
    uses,
    declared: [{ id: "dialog.scroll-open", ...base }, { id: "dialog.scrim", ...base }, { id: "dialog.click-outside", ...base }],
    run: async (u) => {
      if (nonModal.has(key)) throw new BatteryStop(`the opened element is not a modal dialog \u2014 ${NOT_MODAL}`);
      const { page } = u;
      const add = (c) => u.add({ ...c, ...base });
      const ov = row.overlay;
      const centre = overlayCentred(ov);
      const keyVia = keyOpens.get(key) ?? null;
      await park(page, touch);
      const openStill = async () => {
        const m = await openOverlay(page, row, { activation: "mouse", scroll: false, synthetic: false, touch, act: u.act, beforeActivate: async () => {
          await markOpenerSeen(page, row.nodeId, u.act, { tips: false });
        } });
        if (m.read.lost) throw new UnitNavigated("the page loaded a new document");
        if (m.refused === null) return { opened: m.opened, how: `${touch ? "a tap" : "a mouse click"} at its on-screen point` };
        const f = m.refused;
        if (f.kind === "count") return { why: "the opener is not on the page" };
        if (f.kind !== "hidden" && f.kind !== "off-screen") return { why: m.why ?? "the opener was not clicked" };
        if (keyVia !== null) {
          await markOpenerSeen(page, row.nodeId, u.act);
          await page.evaluate(focusOpener, { preventScroll: true });
          const k = await openOverlay(page, row, { activation: "key", press: () => pressOnOpener(page, keyVia, u.act), act: u.act });
          if (k.read.lost) throw new UnitNavigated("the page loaded a new document");
          if (k.why !== null) return { why: `the opener is off screen at this scroll and the key is not pressed there (${k.why})` };
          return { opened: k.opened, how: `focus({preventScroll}) + ${keyVia === " " ? "Space" : "Enter"}` };
        }
        return { why: `the opener is off screen at this scroll and opens only by ${touch ? "tap" : "mouse"} (keyboard.activation did not pass)` };
      };
      const closedAfter = async () => {
        const t = Date.now();
        for (; ; ) {
          await raf2(page);
          if (!await page.evaluate(dialogOpenNow, null)) return true;
          if (Date.now() - t >= 1e3) return false;
          await sleep5(100);
        }
      };
      const closeAny = async () => (await safeCloseOn(page, closedAfter, u.act, touch)).closed;
      const size = await page.evaluate(docSize, null);
      const max = Math.max(0, size.sh - size.vh);
      const ys = max > 1 ? max > 150 ? [{ y: 150, variant: "y=150" }, { y: max, variant: "y=max" }] : [{ y: max, variant: "y=max" }] : [{ y: 0, variant: "y=0" }];
      let stuck = false;
      for (const { y, variant } of ys) {
        u.phase(`dialog.scroll-open|${variant}`);
        u.guard();
        if (stuck) {
          add({ id: "dialog.scroll-open", status: "not-run", variant, detail: "not-run: the dialog did not close after the previous scroll position" });
          continue;
        }
        u.act();
        await page.evaluate(scrollToY, { y });
        await raf2(page);
        const y0 = await page.evaluate(effScroll, null);
        const op2 = await openStill();
        if ("why" in op2) {
          add({ id: "dialog.scroll-open", status: "not-run", variant, detail: `not-run: ${op2.why}` });
          continue;
        }
        if (!op2.opened) {
          add({ id: "dialog.scroll-open", status: "not-run", variant, detail: `not-run: nothing opened after ${op2.how}` });
          continue;
        }
        const k = await page.evaluate(markDialog, { path: op2.opened.selector });
        if (k.found && !(k.modal || k.dialogOpen || k.ariaModal)) throw new BatteryStop(`the opened element is not a modal dialog \u2014 ${NOT_MODAL}`);
        const settled = await page.evaluate(settleDialog, null);
        const g = await page.evaluate(dialogGeometry, { destId, touch });
        const problems = [];
        if (Math.abs(g.scrollY - y0) > 1) problems.push(`opening it scrolled the page from y=${Math.round(y0)} to y=${Math.round(g.scrollY)}`);
        const rect = { x: Math.round(g.rect.x), y: Math.round(g.rect.y), w: Math.round(g.rect.w), h: Math.round(g.rect.h) };
        if (centre) {
          const c = centredIn(g.rect, { w: g.vw, h: g.vh });
          if (!c.centred) problems.push(`it is not centred in the viewport (${g.via} at ${rect.x},${rect.y} ${rect.w}\xD7${rect.h} in ${g.vw}\xD7${g.vh}; position ${g.position || "?"}) \u2014 the design centres it (overlay ${ov?.from === "default" ? "default = center" : "position center"}); a fixed / top-layer dialog stays centred at any scroll`);
        } else if (g.rect.x < -1 || g.rect.y < -1 || g.rect.x + g.rect.w > g.vw + 1 || g.rect.y + g.rect.h > g.vh + 1) problems.push(`it leaves the viewport (${g.via} at ${rect.x},${rect.y} ${rect.w}\xD7${rect.h} in ${g.vw}\xD7${g.vh})`);
        u.act();
        await page.keyboard.press("Escape");
        const closed = await closedAfter();
        await raf2(page);
        const after = await page.evaluate(effScroll, null);
        if (closed && Math.abs(after - y0) > 1) problems.push(`closing it scrolled the page from y=${Math.round(y0)} to y=${Math.round(after)}`);
        if (!closed && !await closeAny()) stuck = true;
        const evidence = {
          y: Math.round(y0),
          afterOpen: Math.round(g.scrollY),
          afterClose: closed ? Math.round(after) : null,
          rect,
          viewport: { w: g.vw, h: g.vh },
          position: g.position,
          openedBy: op2.how,
          animations: settled.animations,
          stable: settled.stable
        };
        add(problems.length ? { id: "dialog.scroll-open", status: "fail", variant, detail: `opened at scroll y=${Math.round(y0)} by ${op2.how}: ${problems.join("; ")}`, evidence } : { id: "dialog.scroll-open", status: "pass", variant, detail: `opened at scroll y=${Math.round(y0)} by ${op2.how}: the page did not move${centre ? ", the dialog is centred" : ", the dialog is inside the viewport"}`, evidence });
      }
      u.guard();
      u.phase("dialog.scrim", "dialog.click-outside");
      if (!ov) {
        add({ id: "dialog.scrim", status: "not-run", detail: "not-run: the expectation has no overlay settings for this row (a plan row, or the destination was not exported)" });
        add({ id: "dialog.click-outside", status: "not-run", detail: "not-run: the expectation has no overlay settings for this row" });
        return;
      }
      if (stuck) {
        for (const id of ["dialog.scrim", "dialog.click-outside"]) add({ id, status: "not-run", detail: "not-run: the dialog could not be closed for a fresh open" });
        return;
      }
      u.act();
      await page.evaluate(scrollToY, { y: 0 });
      await raf2(page);
      const op = await openStill();
      if ("why" in op || !op.opened) {
        for (const id of ["dialog.scrim", "dialog.click-outside"]) add({ id, status: "not-run", detail: `not-run: ${"why" in op ? op.why : "nothing opened"}` });
        return;
      }
      const kd = await page.evaluate(markDialog, { path: op.opened.selector });
      await page.evaluate(settleDialog, null);
      const sr = await page.evaluate(scrimRead, null);
      const built = sr.backdrop ?? sr.cover;
      const want = ov.background;
      const unread = sr.backdrop === null && sr.unreadable !== null ? sr.unreadable : built !== null && parseCssColor(built) === null ? built : want !== null && parseCssColor(want) === null ? want : null;
      if (unread !== null) {
        add({ id: "dialog.scrim", status: "not-run", detail: `not-run: the scrim colour ${unread} is in a colour space the probe does not read`, evidence: { built, designed: want } });
      } else {
        const match = scrimMatches(want, built);
        add({ id: "dialog.scrim", status: match ? "pass" : "warn", detail: match ? `the scrim matches the design (${want ?? "no scrim"} vs ${built ?? "none"})` : `the scrim is ${built ?? "none"}${sr.backdrop !== null ? " (::backdrop)" : ""}, the design's overlay background is ${want ?? "none (no scrim)"}${ov.from === "default" ? " (Figma's default)" : ""}`, evidence: { built: built ?? null, designed: want, via: sr.backdrop !== null ? "::backdrop" : sr.cover !== null ? "fixed cover" : "none" } });
      }
      const pt = sr.point;
      if (pt === null) add({ id: "dialog.click-outside", status: "not-run", detail: sr.unreadable !== null ? `not-run: a layer over the page has a colour the probe does not read (${sr.unreadable}) \u2014 no point is known to be the backdrop` : `not-run: no backdrop to click \u2014 nothing covers the page outside the dialog (the furthest point hits ${sr.hitDesc}); a click there would land on the page` });
      else {
        u.phase("dialog.click-outside");
        u.act();
        if (touch) await page.touchscreen.tap(pt.x, pt.y);
        else await page.mouse.click(pt.x, pt.y);
        const closed = await closedAfter();
        const want2 = ov.closeOnClickOutside;
        const hint = closed ? "" : kd.native ? " (a native <dialog>: close it on a click whose event.target is the dialog)" : " (close it from the scrim's click)";
        add(closed === want2 ? { id: "dialog.click-outside", status: "pass", detail: `a ${touch ? "tap" : "click"} on the backdrop (${pt.x},${pt.y}) ${closed ? "closed" : "did not close"} it, as designed (closeOnClickOutside ${String(want2)})` } : { id: "dialog.click-outside", status: "warn", detail: `a ${touch ? "tap" : "click"} on the backdrop (${pt.x},${pt.y}) ${closed ? "closed" : "did not close"} it \u2014 the design says closeOnClickOutside ${String(want2)}${ov.from === "default" ? " (Figma's default)" : ""}${hint}`, evidence: { x: pt.x, y: pt.y, closed, designed: want2 } });
      }
    }
  };
}
function readAxeResult(x, fallbackVersion) {
  if (typeof x !== "object" || x === null || !("violations" in x) || !Array.isArray(x.violations)) return { ran: false, why: "axe-core returned no result" };
  const version = "version" in x && typeof x.version === "string" ? x.version : fallbackVersion;
  const violations = [];
  for (const v of x.violations) {
    if (typeof v !== "object" || v === null) continue;
    const id = "id" in v && typeof v.id === "string" ? v.id : "?";
    const impact = "impact" in v && typeof v.impact === "string" ? v.impact : null;
    const nodes = "nodes" in v && typeof v.nodes === "number" ? v.nodes : 0;
    const help = "help" in v && typeof v.help === "string" ? v.help : "";
    const targets = "targets" in v && Array.isArray(v.targets) ? v.targets.filter((t) => typeof t === "string").slice(0, 3) : [];
    violations.push({ id, impact, nodes, help, targets });
  }
  return { ran: true, package: "axe-core", version, violations };
}

// design-to-code/probe-visual.ts
import fs10 from "node:fs";
import path10 from "node:path";
import { setTimeout as sleep6 } from "node:timers/promises";

// design-to-code/visual-diff.ts
var rgb2y = (r, g, b) => r * 0.29889531 + g * 0.58662247 + b * 0.11448223;
var rgb2i = (r, g, b) => r * 0.59597799 - g * 0.2741761 - b * 0.32180189;
var rgb2q = (r, g, b) => r * 0.21147017 - g * 0.52261711 + b * 0.31114694;
var blend = (c, a) => 255 + (c - 255) * a;
function colorDelta(img1, img2, k, m, yOnly) {
  let r1 = img1[k] ?? 0, g1 = img1[k + 1] ?? 0, b1 = img1[k + 2] ?? 0, a1 = img1[k + 3] ?? 0;
  let r23 = img2[m] ?? 0, g2 = img2[m + 1] ?? 0, b2 = img2[m + 2] ?? 0, a2 = img2[m + 3] ?? 0;
  if (a1 === a2 && r1 === r23 && g1 === g2 && b1 === b2) return 0;
  if (a1 < 255) {
    a1 /= 255;
    r1 = blend(r1, a1);
    g1 = blend(g1, a1);
    b1 = blend(b1, a1);
  }
  if (a2 < 255) {
    a2 /= 255;
    r23 = blend(r23, a2);
    g2 = blend(g2, a2);
    b2 = blend(b2, a2);
  }
  const y1 = rgb2y(r1, g1, b1), y2 = rgb2y(r23, g2, b2), y = y1 - y2;
  if (yOnly) return y;
  const i = rgb2i(r1, g1, b1) - rgb2i(r23, g2, b2), q = rgb2q(r1, g1, b1) - rgb2q(r23, g2, b2);
  const delta = 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
  return y1 > y2 ? -delta : delta;
}
var maxDeltaOf = (threshold) => 35215 * threshold * threshold;
function antialiased(img, x1, y1, width, height, img2) {
  const x0 = Math.max(x1 - 1, 0), y0 = Math.max(y1 - 1, 0), x2 = Math.min(x1 + 1, width - 1), y2 = Math.min(y1 + 1, height - 1);
  const pos = (y1 * width + x1) * 4;
  let zeroes = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;
  let min = 0, max = 0, minX = 0, minY = 0, maxX = 0, maxY = 0;
  for (let x = x0; x <= x2; x++) {
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue;
      const delta = colorDelta(img, img, pos, (y * width + x) * 4, true);
      if (delta === 0) {
        zeroes++;
        if (zeroes > 2) return false;
      } else if (delta < min) {
        min = delta;
        minX = x;
        minY = y;
      } else if (delta > max) {
        max = delta;
        maxX = x;
        maxY = y;
      }
    }
  }
  if (min === 0 || max === 0) return false;
  return hasManySiblings(img, minX, minY, width, height) && hasManySiblings(img2, minX, minY, width, height) || hasManySiblings(img, maxX, maxY, width, height) && hasManySiblings(img2, maxX, maxY, width, height);
}
function hasManySiblings(img, x1, y1, width, height) {
  const x0 = Math.max(x1 - 1, 0), y0 = Math.max(y1 - 1, 0), x2 = Math.min(x1 + 1, width - 1), y2 = Math.min(y1 + 1, height - 1);
  const pos = (y1 * width + x1) * 4;
  let zeroes = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;
  for (let x = x0; x <= x2; x++) {
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue;
      const pos2 = (y * width + x) * 4;
      if (img[pos] === img[pos2] && img[pos + 1] === img[pos2 + 1] && img[pos + 2] === img[pos2 + 2] && img[pos + 3] === img[pos2 + 3]) zeroes++;
      if (zeroes > 2) return true;
    }
  }
  return false;
}
var MASK = { same: 0, diff: 1, aa: 2, absorbed: 3 };
function diffOptionsFor(k) {
  return { threshold: 0.2, shiftPx: Math.max(1, Math.round(k)), cellPx: Math.max(2, Math.round(8 * k)), hotFraction: 0.08, hotMinPx: 4, edgePx: Number.isInteger(k) ? 0 : 1, maxRegions: 10 };
}
function matchedNear(a, b, x, y, w, h, r, maxDelta) {
  const p = (y * w + x) * 4;
  const r0 = a[p] ?? 0, g0 = a[p + 1] ?? 0, b0 = a[p + 2] ?? 0, a0 = a[p + 3] ?? 0;
  let r1 = r0, g1 = g0, b1 = b0;
  if (a0 < 255) {
    const f = a0 / 255;
    r1 = blend(r1, f);
    g1 = blend(g1, f);
    b1 = blend(b1, f);
  }
  const y1 = rgb2y(r1, g1, b1), i1 = rgb2i(r1, g1, b1), q1 = rgb2q(r1, g1, b1);
  const y0 = Math.max(0, y - r), yEnd = Math.min(h - 1, y + r), x0 = Math.max(0, x - r), xEnd = Math.min(w - 1, x + r);
  for (let yy = y0; yy <= yEnd; yy++) {
    for (let xx = x0; xx <= xEnd; xx++) {
      const m = (yy * w + xx) * 4;
      let r23 = b[m] ?? 0, g2 = b[m + 1] ?? 0, b2 = b[m + 2] ?? 0;
      const a2 = b[m + 3] ?? 0;
      if (a0 === a2 && r0 === r23 && g0 === g2 && b0 === b2) return true;
      if (a2 < 255) {
        const f = a2 / 255;
        r23 = blend(r23, f);
        g2 = blend(g2, f);
        b2 = blend(b2, f);
      }
      const dy = y1 - rgb2y(r23, g2, b2), di = i1 - rgb2i(r23, g2, b2), dq = q1 - rgb2q(r23, g2, b2);
      if (0.5053 * dy * dy + 0.299 * di * di + 0.1957 * dq * dq <= maxDelta) return true;
    }
  }
  return false;
}
function diffPixels(ref, build, o) {
  if (ref.w !== build.w || ref.h !== build.h || ref.data.length !== build.data.length) throw new Error(`image sizes do not match (${ref.w}\xD7${ref.h} vs ${build.w}\xD7${build.h})`);
  const { w, h } = ref, a = ref.data, b = build.data;
  if (a.length !== w * h * 4) throw new Error("image data size does not match width/height");
  const maxDelta = maxDeltaOf(o.threshold), r = Math.max(0, Math.round(o.shiftPx));
  const mask = new Uint8Array(w * h);
  let differing = 0, aa = 0, absorbed = 0;
  const ab = Buffer.from(a.buffer, a.byteOffset, a.byteLength), bb = Buffer.from(b.buffer, b.byteOffset, b.byteLength), row = w * 4;
  for (let y = 0; y < h; y++) {
    if (ab.compare(bb, y * row, (y + 1) * row, y * row, (y + 1) * row) === 0) continue;
    for (let x = 0; x < w; x++) {
      const pos = (y * w + x) * 4;
      const delta = colorDelta(a, b, pos, pos);
      if (Math.abs(delta) <= maxDelta) continue;
      if (antialiased(a, x, y, w, h, b) || antialiased(b, x, y, w, h, a)) {
        mask[y * w + x] = MASK.aa;
        aa++;
        continue;
      }
      differing++;
      if (r > 0 && matchedNear(a, b, x, y, w, h, r, maxDelta) && matchedNear(b, a, x, y, w, h, r, maxDelta)) {
        mask[y * w + x] = MASK.absorbed;
        absorbed++;
      } else mask[y * w + x] = MASK.diff;
    }
  }
  const cell = Math.max(1, Math.round(o.cellPx)), cw = Math.ceil(w / cell), chh = Math.ceil(h / cell);
  const count = new Uint32Array(cw * chh), e = Math.max(0, Math.round(o.edgePx));
  for (let y = e; y < h - e; y++) for (let x = e; x < w - e; x++) if (mask[y * w + x] === MASK.diff) {
    const i = Math.floor(y / cell) * cw + Math.floor(x / cell);
    count[i] = (count[i] ?? 0) + 1;
  }
  const hotCell = new Uint8Array(cw * chh), hotAt = Math.max(o.hotMinPx, o.hotFraction * cell * cell);
  for (let i = 0; i < hotCell.length; i++) if ((count[i] ?? 0) >= hotAt) hotCell[i] = 1;
  const seen = new Uint8Array(cw * chh), regions = [];
  for (let i = 0; i < hotCell.length; i++) {
    if (!hotCell[i] || seen[i]) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, pixels = 0;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop() ?? 0, cx = c % cw, cy = Math.floor(c / cw);
      x0 = Math.min(x0, cx);
      y0 = Math.min(y0, cy);
      x1 = Math.max(x1, cx);
      y1 = Math.max(y1, cy);
      pixels += count[c] ?? 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= chh) continue;
        const n = ny * cw + nx;
        if (hotCell[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    const rx = x0 * cell, ry = y0 * cell;
    regions.push({ x: rx, y: ry, w: Math.min(w, (x1 + 1) * cell) - rx, h: Math.min(h, (y1 + 1) * cell) - ry, pixels });
  }
  regions.sort((p, q) => q.pixels - p.pixels || p.y - q.y || p.x - q.x);
  return { compared: w * h, differing, aa, shiftTolerant: differing - absorbed, mask, hot: regions.slice(0, Math.max(0, o.maxRegions)), hotTotal: regions.length };
}
var SHAPE_TOLERANCE = 0.01;
function referenceCrop(png, scale, offset, frame) {
  const x = Math.max(0, Math.min(png.w, Math.round(-offset.x * scale))), y = Math.max(0, Math.min(png.h, Math.round(-offset.y * scale)));
  return { x, y, w: Math.max(0, Math.min(png.w - x, Math.round(frame.w * scale))), h: Math.max(0, Math.min(png.h - y, Math.round(frame.h * scale))) };
}
function planGrid(refCrop, capture, tolPx = 2) {
  const dw = capture.w - refCrop.w, dh = capture.h - refCrop.h;
  if (Math.abs(dw) <= tolPx && Math.abs(dh) <= tolPx) {
    const w = Math.min(capture.w, refCrop.w), h = Math.min(capture.h, refCrop.h);
    return { grid: "reference", w, h, note: dw || dh ? `the capture is ${capture.w}\xD7${capture.h} device px and the reference's frame ${refCrop.w}\xD7${refCrop.h} (rounding) \u2014 compared over the common ${w}\xD7${h}` : null };
  }
  const shape = refCrop.w > 0 && refCrop.h > 0 && capture.w > 0 && capture.h > 0 ? capture.w / capture.h / (refCrop.w / refCrop.h) : 0;
  if (!(Math.abs(shape - 1) <= SHAPE_TOLERANCE)) {
    return { grid: "none", why: `the capture is ${capture.w}\xD7${capture.h} device px and the reference's frame ${refCrop.w}\xD7${refCrop.h} \u2014 different shapes (aspect ratios ${shape > 0 ? `${Math.round(Math.abs(shape - 1) * 1e3) / 10} %` : "not comparable"} apart), so resampling would stretch one of them: not compared (a stale or clipped reference \u2014 re-pull the screen, then re-run --expect)` };
  }
  return { grid: "1x", why: `the capture is ${capture.w}\xD7${capture.h} device px and the reference's frame ${refCrop.w}\xD7${refCrop.h} \u2014 resampled to 1x (resampling can hide a difference)` };
}
var overlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
function attribute(hot, k, built, designed) {
  const names = (list, r) => {
    const ids = [];
    for (const n of list.filter((n2) => n2.rect.w > 0 && n2.rect.h > 0 && overlap(n2.rect, r)).sort((p, q) => p.rect.w * p.rect.h - q.rect.w * q.rect.h)) {
      if (!ids.includes(n.id)) ids.push(n.id);
      if (ids.length >= 5) break;
    }
    return ids;
  };
  return hot.map((h) => {
    const x = Math.floor(h.x / k), y = Math.floor(h.y / k);
    const rect = { x, y, w: Math.ceil((h.x + h.w) / k) - x, h: Math.ceil((h.y + h.h) / k) - y };
    return { rect, pixels: h.pixels, pct: Math.round(h.pixels / Math.max(1, h.w * h.h) * 1e3) / 10, built: names(built, rect), designed: names(designed, rect) };
  });
}
function renderDiff(build, d) {
  const { w, h } = build, out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4, m = d.mask[i] ?? 0;
    let r, g, b;
    if (m === MASK.diff) {
      r = 255;
      g = 0;
      b = 0;
    } else if (m === MASK.aa) {
      r = 255;
      g = 255;
      b = 0;
    } else if (m === MASK.absorbed) {
      r = 255;
      g = 200;
      b = 140;
    } else {
      const v = blend(rgb2y(build.data[p] ?? 0, build.data[p + 1] ?? 0, build.data[p + 2] ?? 0), 0.1 * (build.data[p + 3] ?? 0) / 255);
      r = v;
      g = v;
      b = v;
    }
    out[p] = r;
    out[p + 1] = g;
    out[p + 2] = b;
    out[p + 3] = 255;
  }
  const put = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = (y * w + x) * 4;
    out[p] = 255;
    out[p + 1] = 0;
    out[p + 2] = 255;
    out[p + 3] = 255;
  };
  for (const r of d.hot) {
    for (let t = 0; t < 2; t++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        put(x, r.y + t);
        put(x, r.y + r.h - 1 - t);
      }
      for (let y = r.y; y < r.y + r.h; y++) {
        put(r.x + t, y);
        put(r.x + r.w - 1 - t, y);
      }
    }
  }
  return { w, h, data: out };
}

// bridge/src/export-reader.ts
import path5 from "node:path";

// bridge/src/project-layout.ts
import fs5 from "node:fs";
import path4 from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path4.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path4.join(DESIGN_DIR, "target.json");
var MAP_FILE = path4.join(DESIGN_DIR, "codeconnect.local.json");
var PLAN_DIR = path4.join(DESIGN_DIR, "plan");
var AUDIT_DIR = path4.join(DESIGN_DIR, "audit");
var VERIFY_DIR = path4.join(DESIGN_DIR, "verify");
var SNAPSHOT_DIR = path4.join(DESIGN_DIR, ".sync");
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path4.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
function listPlans(dir) {
  if (!fs5.existsSync(dir)) return [];
  return fs5.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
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
function resolveInside(base, rel, within = base) {
  const root = path5.resolve(within), file = path5.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path5.sep) ? file : null;
}

// design-to-code/verify-sets.ts
import fs9 from "node:fs";
import path9 from "node:path";

// design-to-code/verify-status.ts
import path8 from "node:path";
import fs8 from "node:fs";

// design-to-code/run-cache.ts
import fs7 from "node:fs";
import os3 from "node:os";
import path7 from "node:path";

// bridge/src/file-lock.ts
import crypto2 from "node:crypto";
import fs6 from "node:fs";
import os2 from "node:os";
import path6 from "node:path";
var STALE_MS = 3e4;
var WAIT_MS = 1e4;
var POLL_MS2 = 25;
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
    return fs6.readlinkSync("/proc/self/ns/pid");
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
var sameMachine = (h) => h.host === os2.hostname() && h.ns === PID_NS;
var thisProcess = () => ({ pid: process.pid, host: os2.hostname(), ...PID_NS ? { ns: PID_NS } : {} });
function processState(p) {
  if (!Number.isInteger(p.pid) || p.pid <= 0 || !sameMachine({ host: p.host, ns: p.ns ?? "" })) return "unknown";
  return pidAlive(p.pid) ? "alive" : "gone";
}
var read = (file) => {
  try {
    return fs6.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
var ageOf = (t) => Math.abs(Date.now() - t);
var describeHolder = (text) => {
  const h = text === null ? null : holderOf(text);
  return h ? `process ${h.pid}${h.host !== os2.hostname() ? ` on ${h.host}` : ""} since ${new Date(h.at).toISOString()}` : "another process";
};
function isStale(file, text, staleMs, liveStaleMs = LIVE_STALE_MS) {
  const h = holderOf(text);
  if (h === null) {
    try {
      return ageOf(fs6.statSync(file).mtimeMs) > Math.min(staleMs, UNWRITTEN_STALE_MS);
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
  const fd = fs6.openSync(file, "wx");
  const mine = stampOf(token);
  try {
    fs6.writeSync(fd, mine);
  } catch (e) {
    fs6.closeSync(fd);
    fs6.rmSync(file, { force: true });
    throw e;
  }
  fs6.closeSync(fd);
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
      fs6.unlinkSync(guard);
    } catch {
    }
    return false;
  }
  if (mine === null) return false;
  try {
    if (read(lockFile) !== seen || !isStale(lockFile, seen, staleMs, liveStaleMs)) return false;
    if (read(guard) !== mine) return false;
    try {
      fs6.unlinkSync(lockFile);
    } catch (e) {
      if (errCode(e) === "ENOENT") return false;
      throw e;
    }
    return true;
  } finally {
    if (read(guard) === mine) try {
      fs6.rmSync(guard, { force: true });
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
  fs6.mkdirSync(path6.dirname(path6.resolve(lockFile)), { recursive: true });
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
            fs6.rmSync(lockFile, { force: true });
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
    sleepSync(Math.min(POLL_MS2, waitMs - waited));
  }
}

// design-to-code/run-cache.ts
var CACHE_NAME = "designtwin-verify";
var RUN_CACHE_SEGMENTS = ["node_modules", ".cache", CACHE_NAME];
var shortSha = (s) => sha256Hex(s).slice(0, 16);
var isDir = (p) => {
  try {
    return fs7.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
var exists = (p) => fs7.existsSync(p);
function realpath(p) {
  if (typeof fs7.realpathSync.native === "function") {
    try {
      return fs7.realpathSync.native(p);
    } catch {
    }
  }
  return fs7.realpathSync(p);
}
function canonical2(p) {
  const abs = path7.resolve(p);
  try {
    return realpath(abs);
  } catch {
    const parent = path7.dirname(abs);
    return parent === abs ? abs : path7.join(canonical2(parent), path7.basename(abs));
  }
}
var hasPnp = (d) => exists(path7.join(d, ".pnp.cjs")) || exists(path7.join(d, ".pnp.js"));
function isWorkspaceRoot(d) {
  if (exists(path7.join(d, "pnpm-workspace.yaml"))) return true;
  const r = readJson(path7.join(d, "package.json"), anyJson);
  return "doc" in r && isJsonObject(r.doc) && r.doc.workspaces !== void 0;
}
function installRootOf(dir) {
  let P = null;
  for (let d = dir; ; d = path7.dirname(d)) {
    if (exists(path7.join(d, "package.json"))) {
      P = d;
      break;
    }
    if (exists(path7.join(d, ".git")) || path7.dirname(d) === d) return null;
  }
  if (isDir(path7.join(P, "node_modules"))) return P;
  let ws = null;
  for (let d = P; ; d = path7.dirname(d)) {
    if (isWorkspaceRoot(d)) {
      ws = d;
      break;
    }
    if (exists(path7.join(d, ".git")) || path7.dirname(d) === d) break;
  }
  if (ws !== null && isDir(path7.join(ws, "node_modules"))) return ws;
  if (hasPnp(P) || ws !== null && hasPnp(ws)) return null;
  return P;
}
function runCacheOf(verifyDir) {
  const v = canonical2(verifyDir);
  const root = installRootOf(v);
  if (root !== null) {
    const cache = path7.join(root, ...RUN_CACHE_SEGMENTS);
    const rel = path7.relative(root, v).split(path7.sep).join("/");
    return { dir: rel === VERIFY_DIR.split(path7.sep).join("/") ? cache : path7.join(cache, "dirs", shortSha(rel)), root };
  }
  return { dir: path7.join(os3.tmpdir(), CACHE_NAME, shortSha(v)), root: v };
}
function runCacheDir(verifyDir) {
  return runCacheOf(verifyDir).dir;
}
var UNWRITABLE_CODES = /* @__PURE__ */ new Set(["EACCES", "EPERM", "EROFS", "ENOENT", "ENOTDIR"]);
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
var liveStatusFile = (base) => path8.join(runCacheDir(path8.dirname(base)), setFile(path8.basename(base), "status"));
function readStatusFile(file) {
  const r = readJson(file, anyJson);
  if (!("doc" in r)) return null;
  if (isVerifyStatusV2(r.doc)) return r.doc;
  if (isJsonObject(r.doc) && (r.doc.ownRun !== void 0 || r.doc.code !== void 0 || r.doc.codeBefore !== void 0 || r.doc.probeFailures !== void 0 || r.doc.replaced !== void 0)) {
    const { ownRun, probeFailures, replaced, code, codeBefore: codeBefore2, ...rest } = r.doc;
    const kept = {
      ...rest,
      ...isOwnRunStamp(ownRun) ? { ownRun } : {},
      ...isFailureCount(probeFailures) ? { probeFailures } : {},
      ...isReplacedRun(replaced) ? { replaced } : {},
      ...isMeasuredCode(code) ? { code } : {},
      ...isCodeBefore(codeBefore2) ? { codeBefore: codeBefore2 } : {}
    };
    if (isVerifyStatusV2(kept)) return kept;
  }
  return isJsonObject(r.doc) && r.doc.schema === void 0 && typeof r.doc.phase === "string" ? "v1" : null;
}
function runCommands(base, open) {
  const vs = scriptCmd("verify-screen"), S = shellArg(path8.basename(base)), id = shellArg(open.runId), dir = shellArg(path8.resolve(path8.dirname(base)));
  return { waitIt: `${vs} --wait ${S} --run ${id} --dir ${dir}`, endIt: `${vs} --status ${S} --phase failed --run ${id} --dir ${dir}` };
}
function openRunSets(verifyDir) {
  let files;
  try {
    files = fs8.readdirSync(runCacheDir(verifyDir), { withFileTypes: true });
  } catch {
    return [];
  }
  return files.filter((e) => e.isFile() && setBaseOf(e.name, "status") !== null).map((e) => setBaseOf(e.name, "status") ?? e.name).filter((name) => {
    const st = readStatusFile(liveStatusFile(path8.join(verifyDir, name)));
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
function setNameOfFile(file) {
  const b = path9.basename(file);
  return b.endsWith(EXPECTED_SUFFIX) ? b.slice(0, -EXPECTED_SUFFIX.length) : b.endsWith(".json") ? b.slice(0, -".json".length) : b;
}
function statusBaseOf(expectedFile) {
  return path9.join(path9.dirname(expectedFile), setNameOfFile(expectedFile));
}
var TRAILING_SEP = path9.sep === "\\" ? /[\\/]+$/ : /\/+$/;
var endsInSep = (p) => TRAILING_SEP.test(p);
var trimSep = (p) => p.replace(TRAILING_SEP, "") || p;
function projectOfSet(file, fallback) {
  const dir = path9.resolve(path9.dirname(file));
  return dir.endsWith(path9.sep + VERIFY_DIR) ? path9.dirname(path9.dirname(dir)) : fallback;
}
var underRoot = (p, root) => root === void 0 || p === "" || path9.isAbsolute(p) ? p : `${root}${path9.sep}${p}`;
function outBaseOf(out, setName, defaultDir, root) {
  if (out === void 0) return { base: path9.join(defaultDir, setName), dir: defaultDir, deprecated: false };
  const why = `--out takes the verify directory; this set is ${setName}`;
  let st = null;
  try {
    st = fs9.statSync(underRoot(out, root));
  } catch {
  }
  if (st?.isDirectory()) return { base: path9.join(out, setName), dir: out, deprecated: false };
  if (st) return { error: `--out ${out} is a file \u2014 ${why}` };
  if (endsInSep(out) || path9.resolve(root ?? "", out) === path9.resolve(root ?? "", VERIFY_DIR)) return { base: path9.join(out, setName), dir: trimSep(out), deprecated: false };
  if (path9.basename(out) === setName) return { base: out, dir: path9.dirname(out), deprecated: true };
  return { error: `--out ${out} is not a directory (a new one ends in "/") \u2014 ${why}` };
}
function expectationSetProblem(expectedFile, frameNodeId, verifyDir) {
  const name = setNameOfFile(expectedFile);
  const p = parseSetName(name);
  if (p === null) return `${expectedFile} is a legacy-named verify set \u2014 run verify-screen --migrate --dir ${verifyDir}, then use ${path9.join(verifyDir, "<the new name it prints>")}${EXPECTED_SUFFIX}`;
  if (frameNodeId !== void 0 && p.nodeId !== frameNodeId) return `${expectedFile} is named for node ${p.nodeId}, its frame is ${frameNodeId} \u2014 re-run --expect for the frame (it names the set)`;
  return null;
}
function openVerifySet(expectedFile, frameNodeId, out, root) {
  const dir = path9.dirname(expectedFile);
  const problem = expectationSetProblem(expectedFile, frameNodeId, dir);
  if (problem !== null) return { error: problem };
  const name = setNameOfFile(expectedFile);
  const ob = outBaseOf(out, name, dir, root);
  if ("error" in ob) return ob;
  return { name, outBase: ob.base, statusBase: statusBaseOf(expectedFile), notes: ob.deprecated ? [`--out ${out ?? ""} names the set: pass the directory ${ob.dir}`] : [] };
}
var NAMING_KINDS = ["expected", "report", "measured"];
var namedBy = (f) => {
  for (const k of NAMING_KINDS) if (f.endsWith(SET_FILE[k])) return f.slice(0, -SET_FILE[k].length);
  return null;
};
function allSets(verifyDir) {
  let files;
  try {
    files = fs9.readdirSync(verifyDir);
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
  const exp = readJsonOrNull(setFile(path9.join(verifyDir, name), "expected"), isJsonObject);
  const rep = readJsonOrNull(setFile(path9.join(verifyDir, name), "report"), isJsonObject);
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
    const st = set !== void 0 ? readStatusFile(liveStatusFile(path9.join(verifyDir, set))) : null;
    if (set === void 0 || st === null || st === "v1") return stem;
    return `an open run ${st.runId} under ${set} (no file of it yet; end it: ${runCommands(path9.join(verifyDir, set), st).endIt})`;
  }).join(", ");
}

// design-to-code/probe-visual.ts
var FONTS_CAP_MS = 5e3;
var BUILT_CAP = 2e3;
function referenceRoot(expected, project) {
  return projectOfSet(expected, project);
}
var REFERENCE_MALFORMED = "the expectation's referenceImage is malformed \u2014 re-run --expect";
function prepareVisual(exp, root) {
  const ri = exp.referenceImage;
  if (ri === void 0) {
    return { ok: false, why: typeof exp.reference === "string" && exp.reference ? "the expectation predates the visual diff (no referenceImage) \u2014 re-run --expect" : "the export has no reference image for this screen" };
  }
  if (!isVerifyReferenceImage(ri)) return { ok: false, why: REFERENCE_MALFORMED };
  if (!ri.usable) return { ok: false, why: ri.why };
  const fw = exp.frame?.w, fh = exp.frame?.h;
  if (typeof fw !== "number" || typeof fh !== "number" || fw < 1 || fh < 1) return { ok: false, why: "the expectation states no frame size" };
  const file = resolveInside(root, ri.path, path10.join(root, EXPORT_DIR));
  if (file === null) return { ok: false, why: `the reference path ${ri.path} is outside design/export \u2014 re-run --expect` };
  let bytes;
  try {
    bytes = fs10.readFileSync(file);
  } catch {
    return { ok: false, why: `the reference PNG ${ri.path} is missing \u2014 re-pull the screen, then re-run --expect` };
  }
  if (sha256Hex(bytes) !== ri.sha256) return { ok: false, why: `the reference PNG changed since --expect (${ri.path}) \u2014 re-run --expect` };
  const notes = [];
  if (exp.frames && exp.frames.length > 1) notes.push(`the expectation has ${exp.frames.length} frames \u2014 only the first (${exp.frame?.nodeId ?? "?"}) is diffed`);
  if (ri.colorProfile !== void 0) notes.push(`the reference's colour profile is ${ri.colorProfile} \u2014 colours are compared as raw samples, without colour management (a colour difference may be the profile's)`);
  return { ok: true, ref: ri, bytes, frameSize: { w: fw, h: fh }, notes };
}
function readFrame(arg) {
  const selectAll = (sel) => {
    const byPath2 = () => {
      try {
        return window.__dt ? window.__dt.find(sel) : null;
      } catch {
        return null;
      }
    };
    if (arg.paths && !sel.startsWith("[")) {
      const el2 = byPath2();
      return el2 ? [el2] : [];
    }
    let list = [];
    try {
      list = Array.from(document.querySelectorAll(sel));
    } catch {
      list = [];
    }
    if (list.length) return list;
    const el = byPath2();
    return el ? [el] : [];
  };
  let count = 0, rect = null;
  const de = document.documentElement, b = document.body;
  if (arg.selector !== null) {
    const list = selectAll(arg.selector);
    count = list.length;
    const el = list[0];
    if (count === 1 && el && arg.canvas && el === de) {
      const r = de.getBoundingClientRect();
      rect = { x: 0, y: 0, w: Math.max(r.width, de.scrollWidth, de.clientWidth), h: Math.max(r.height, de.scrollHeight, b ? b.scrollHeight : 0, de.clientHeight) };
    } else if (count === 1 && el) {
      const r = el.getBoundingClientRect();
      rect = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
    }
  }
  return { count, rect, doc: { w: Math.max(de.scrollWidth, b ? b.scrollWidth : 0), h: Math.max(de.scrollHeight, b ? b.scrollHeight : 0) }, token: String(window.__dtProbeDoc || "") };
}
function readBuilt(arg) {
  const selectAll = (sel) => {
    const byPath2 = () => {
      try {
        return window.__dt ? window.__dt.find(sel) : null;
      } catch {
        return null;
      }
    };
    if (arg.paths && !sel.startsWith("[")) {
      const el2 = byPath2();
      return el2 ? [el2] : [];
    }
    let list = [];
    try {
      list = Array.from(document.querySelectorAll(sel));
    } catch {
      list = [];
    }
    if (list.length) return list;
    const el = byPath2();
    return el ? [el] : [];
  };
  const out = [];
  for (const n of arg.nodes) {
    try {
      const list = selectAll(n.selector), el = list[0];
      if (list.length !== 1 || !el) continue;
      const r = el.getBoundingClientRect();
      out.push({ id: n.id, rect: { x: r.left + scrollX - arg.frame.x, y: r.top + scrollY - arg.frame.y, w: r.width, h: r.height } });
    } catch {
    }
  }
  return out;
}
async function captureVisual(session, o) {
  if (o.budgetMs <= 0) return { why: "no time left within --max-time after measuring and driving" };
  const r = await session.unit({
    ms: o.budgetMs,
    dsf: o.ref.scale,
    act: async ({ page, loads }) => {
      const loads0 = loads();
      await Promise.race([page.evaluate("document.fonts.ready.then(() => true)"), sleep6(FONTS_CAP_MS, void 0, { ref: false })]);
      await raf2(page);
      const notes = [];
      const fr = o.frame;
      const sel = fr && fr.via !== "viewport" ? fr.selector : null;
      const read2 = await page.evaluate(readFrame, { selector: sel, ...o.canvas ? { canvas: true } : {}, ...o.paths ? { paths: true } : {} });
      let origin;
      if (!fr) {
        origin = { x: 0, y: 0 };
        notes.push("no frame root was measured \u2014 the capture starts at the page's origin");
      } else if (fr.via === "viewport") origin = { x: 0, y: 0 };
      else if (read2.rect !== null) origin = { x: read2.rect.x, y: read2.rect.y };
      else {
        origin = { x: fr.rect.x, y: fr.rect.y };
        notes.push(`the frame's selector matched ${read2.count} element(s) on the capture page \u2014 the measurement pass's position was used`);
      }
      const built0 = fr && fr.via !== "viewport" && read2.rect !== null ? read2.rect : fr ? fr.rect : null;
      if (built0 !== null && fr && fr.via !== "viewport" && (Math.abs(built0.h - o.frameSize.h) > 1 || Math.abs(built0.w - o.frameSize.w) > 1)) {
        notes.push(`the built frame is ${Math.round(built0.w)}\xD7${Math.round(built0.h)} CSS px and the design ${o.frameSize.w}\xD7${o.frameSize.h} \u2014 only the design-size window at the built frame's top-left is compared`);
      }
      const clip = { x: Math.round(origin.x), y: Math.round(origin.y), w: Math.floor(o.frameSize.w), h: Math.floor(o.frameSize.h) };
      const x0 = Math.max(0, clip.x), y0 = Math.max(0, clip.y);
      const shot = { x: x0, y: y0, w: Math.max(0, Math.min(clip.x + clip.w, read2.doc.w) - x0), h: Math.max(0, Math.min(clip.y + clip.h, read2.doc.h) - y0) };
      if (shot.w < 1 || shot.h < 1) return { why: `the frame's window (${clip.w}\xD7${clip.h} at ${clip.x},${clip.y}) lies outside the ${read2.doc.w}\xD7${read2.doc.h} document` };
      const nodes = [];
      for (const n of o.nodes) if (n.selectorCount === 1 && typeof n.selector === "string" && n.selector && nodes.length < BUILT_CAP) nodes.push({ id: n.nodeId, selector: n.selector });
      const built = await page.evaluate(readBuilt, { nodes, frame: origin, ...o.paths ? { paths: true } : {} });
      const png = await page.screenshot({ clip: { x: shot.x, y: shot.y, width: shot.w, height: shot.h }, fullPage: true, animations: "disabled", caret: "hide", scale: "device" });
      const after = await page.evaluate(readFrame, { selector: null });
      if (loads() !== loads0 || after.token !== read2.token) return { why: "the page loaded a new document during the visual capture" };
      return { png, dsf: o.ref.scale, clip, shot, frame: fr ? { nodeId: fr.nodeId, via: fr.via, selector: fr.selector } : { nodeId: "", via: "none", selector: null }, built, notes };
    },
    unreached: (f) => ({ why: f.why }),
    failed: (e) => {
      const kind = pwErrorKind(e);
      if (kind === "navigated") return { why: "the page loaded a new document during the visual capture" };
      if (kind === "gone") return { why: `the page or browser closed or crashed during the visual capture \u2014 ${pwFirstLine(e)}` };
      return { why: `the visual capture failed \u2014 ${firstLine(e)}` };
    }
  });
  if (!r.cut) return r.value;
  return { why: `the visual capture did not finish within its budget (${Math.round(o.budgetMs / 1e3)} s)` };
}
var pct = (n, of) => of > 0 ? Math.round(n / of * 1e4) / 100 : 0;
function designedRects(exp) {
  const first = exp.frame?.nodeId;
  const out = [];
  for (const s of exp.nodes ?? []) {
    if (first !== void 0 && s.frameId !== void 0 && s.frameId !== first) continue;
    if (s.nodeId === first) continue;
    const h = typeof s.height === "number" ? s.height : typeof s.lineHeight === "number" ? s.lineHeight : typeof s.fontSize === "number" ? s.fontSize * 1.2 : null;
    if (typeof s.x !== "number" || typeof s.y !== "number" || typeof s.width !== "number" || h === null) continue;
    out.push({ id: s.nodeId, rect: { x: s.x, y: s.y, w: s.width, h } });
  }
  return out;
}
function finishVisual(o) {
  const t0 = Date.now(), cap = o.capture;
  if ("why" in cap) return { visual: { version: 1, ran: false, why: cap.why }, diffPng: null };
  try {
    const { ref } = o.prep, s = ref.scale;
    const notes = [...o.prep.notes, ...cap.notes];
    if (ref.offset.x > 0 || ref.offset.y > 0) notes.push(`the reference's render bounds lie inside the frame box (offset ${ref.offset.x},${ref.offset.y}) \u2014 alignment unverified`);
    const refImg = decodePng(o.prep.bytes);
    const full = referenceCrop(refImg, s, ref.offset, o.prep.frameSize);
    if (full.x !== ref.crop.x || full.y !== ref.crop.y || full.w !== ref.crop.w || full.h !== ref.crop.h) notes.push(`the expectation's reference crop ${JSON.stringify(ref.crop)} differs from the one recomputed from its scale and offset ${JSON.stringify(full)} \u2014 the recomputed one is used`);
    const dx = cap.shot.x - cap.clip.x, dy = cap.shot.y - cap.clip.y;
    const sub = { x: full.x + Math.round(dx * s), y: full.y + Math.round(dy * s), w: cap.shot.w === cap.clip.w ? full.w : Math.round(cap.shot.w * s), h: cap.shot.h === cap.clip.h ? full.h : Math.round(cap.shot.h * s) };
    const notCompared = cap.shot.w * cap.shot.h < cap.clip.w * cap.clip.h ? { pct: Math.round((1 - cap.shot.w * cap.shot.h / (cap.clip.w * cap.clip.h)) * 1e3) / 10, why: `the design window ${cap.clip.w}\xD7${cap.clip.h} at ${cap.clip.x},${cap.clip.y} reaches past the built page's end (${cap.shot.w}\xD7${cap.shot.h} of it exists)` } : null;
    const refCrop = crop(refImg, sub);
    const shotImg = decodePng(cap.png);
    const plan = planGrid(refCrop, shotImg);
    if (plan.grid === "none") return { visual: { version: 1, ran: false, why: plan.why }, diffPng: null };
    let a, b, k, resampled;
    if (plan.grid === "reference") {
      a = crop(refCrop, { x: 0, y: 0, w: plan.w, h: plan.h });
      b = crop(shotImg, { x: 0, y: 0, w: plan.w, h: plan.h });
      k = s;
      resampled = "none";
      if (plan.note !== null) notes.push(plan.note);
    } else {
      a = resampleBox(refCrop, cap.shot.w, cap.shot.h);
      b = resampleBox(shotImg, cap.shot.w, cap.shot.h);
      k = 1;
      resampled = "both";
      notes.push(plan.why);
    }
    const opts = diffOptionsFor(k);
    const d = diffPixels(a, b, opts);
    const regions = attribute(d.hot, k, cap.built.filter((n) => n.id !== cap.frame.nodeId), designedRects(o.expectation));
    const diffPng = encodePng(renderDiff(b, d));
    const visual = {
      version: 1,
      ran: true,
      reference: { path: ref.path, sha256: ref.sha256, scale: s, offset: ref.offset, from: ref.from, crop: sub, ...ref.colorProfile !== void 0 ? { colorProfile: ref.colorProfile } : {} },
      capture: { dsf: cap.dsf, clip: cap.clip, frame: cap.frame, size: { w: shotImg.w, h: shotImg.h } },
      grid: plan.grid,
      resampled,
      compared: { w: a.w, h: a.h, k },
      ...notCompared !== null ? { notCompared } : {},
      threshold: opts.threshold,
      shiftPx: opts.shiftPx,
      cellPx: opts.cellPx,
      hotFraction: opts.hotFraction,
      hotMinPx: opts.hotMinPx,
      differingPct: pct(d.differing, d.compared),
      shiftTolerantPct: pct(d.shiftTolerant, d.compared),
      aaPct: pct(d.aa, d.compared),
      regions,
      regionsTotal: d.hotTotal,
      diff: o.diffPath,
      elapsedMs: o.captureMs + (Date.now() - t0),
      notes
    };
    return { visual, diffPng };
  } catch (e) {
    return { visual: { version: 1, ran: false, why: `the visual diff failed (${e instanceof PngError ? e.message : firstLine(e)})` }, diffPng: null };
  }
}
function visualLine(v) {
  if (!v.ran) return `visual not run (${v.why})`;
  return `visual (informational \u2014 never the verdict) ${pctText(v.shiftTolerantPct)}% of pixels differ (${pctText(v.differingPct)}% before ${v.shiftPx}-px shift tolerance) \xB7 ${v.regionsTotal} hot region(s) \xB7 at the reference's ${scaleText(v.reference.scale)} (${v.reference.from}) \xB7 grid ${v.grid}${v.diff !== null ? ` \xB7 ${v.diff}` : ""}`;
}

// design-to-code/measured-code.ts
import fs12 from "node:fs";
import path13 from "node:path";

// design-to-code/node-artefacts.ts
import fs11 from "node:fs";
import path11 from "node:path";
function planNode(plan, file) {
  return plan.nodeId || (file !== void 0 ? nodeIdFromStem(path11.basename(file).replace(/\.json$/i, "")) : null);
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
var slash = (p) => p.split(path11.sep).join("/");
function nodeArtefacts(root, dirs = {}) {
  const planDir = dirs.planDir ?? PLAN_DIR;
  const verifyDir = dirs.verifyDir ?? VERIFY_DIR;
  const auditDir = dirs.auditDir ?? AUDIT_DIR;
  const abs = (p) => path11.resolve(root, p);
  const spell = (dir, name) => path11.isAbsolute(dir) ? path11.join(dir, name) : slash(path11.join(dir, name));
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
      files = fs11.readdirSync(abs(auditDir)).filter((f) => f.endsWith(".json") && !f.slice(0, -5).includes(".")).sort();
    } catch {
      return [];
    }
    return files.map((f) => {
      const doc = readJsonOrNull(path11.join(abs(auditDir), f), isJsonObject);
      const ids = doc && Array.isArray(doc.nodeIds) ? doc.nodeIds.filter((x) => typeof x === "string") : [];
      return { f, stem: f.slice(0, -5), nodeIds: ids.length ? ids : null };
    });
  }
  const auditNodeIs = (r, nodeId) => r.nodeIds ? r.nodeIds.includes(nodeId) : nodeIdFromStem(r.stem) === nodeId;
  const auditNamesNode = (r) => r.nodeIds !== null || nodeIdFromStem(r.stem) !== null;
  const auditsOf = (nodeId) => auditReports().filter((r) => auditNodeIs(r, nodeId)).map((r) => spell(auditDir, r.f));
  function auditFor(nodeId, hints = {}) {
    if (!fs11.existsSync(abs(auditDir))) return null;
    if (hints.screenFile) {
      const own = path11.basename(hints.screenFile, ".json") + ".json";
      if (fs11.existsSync(path11.join(abs(auditDir), own))) return spell(auditDir, own);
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
    if (target !== void 0 && path11.basename(target) !== path11.basename(name)) return { ok: false, why: `a new plan of node ${nodeId} is named by its node: ${name}, not ${path11.basename(target)}`, holders: [], reason: "misnamed" };
    return { ok: true, name, existing: false, legacy: [] };
  }
  function claimAudit(nodeId, target) {
    const t = abs(target);
    const own = path11.basename(t, ".json");
    const held = auditsOf(nodeId).filter((f) => abs(f) !== t && !own.startsWith(path11.basename(f, ".json") + "."));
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

// design-to-code/plan-binding.ts
import path12 from "node:path";
function placeholderRows(plan) {
  return (Array.isArray(plan?.deviations) ? plan.deviations : []).filter((d) => d && d.field === "placeholder");
}
var interactionRows = (plan) => Array.isArray(plan?.interactions) ? plan.interactions : [];
var INTERACTIONS = {
  key: "planInteractions",
  rows: interactionRows,
  name: "the plan's interactions[]",
  verb: "merged",
  noun: "plan interactions",
  same: "interactions[]",
  unread: (file) => `the plan's interactions[] changed since --expect (${file}: the expectation merged none)`,
  uncheckedBlocks: false
};
var PLACEHOLDERS = {
  key: "planPlaceholders",
  rows: placeholderRows,
  name: `the plan's placeholder rows (deviations[] field "placeholder")`,
  verb: "read",
  noun: "placeholder rows",
  same: "placeholder rows",
  unread: (file, n) => `the plan declares ${n} placeholder row(s) (deviations[] field "placeholder") the expectation never read (${file})`,
  uncheckedBlocks: true
};
var SECTIONS = [INTERACTIONS, PLACEHOLDERS];
function samePlanFile(a, b) {
  return path12.resolve(a) === path12.resolve(b);
}
function recordedPlanOf(exp) {
  const named = SECTIONS.flatMap((s) => {
    const v = exp[s.key];
    return isJsonObject(v) && typeof v.plan === "string" ? [{ s, file: v.plan }] : [];
  });
  const [first, ...rest] = named;
  const clash = rest.find((r) => first && !samePlanFile(r.file, first.file));
  if (first && clash) return { error: `the expectation names two plans \u2014 interactions from ${first.file}, placeholder rows from ${clash.file} \u2014 one --expect reads one plan: re-run --expect` };
  return first ? { file: first.file, section: first.s.key } : {};
}
function recordedPlanFile(exp) {
  const r = recordedPlanOf(exp);
  return "file" in r ? r.file : void 0;
}

// design-to-code/measured-code.ts
var rootFrom = (file, root) => path13.relative(canonical2(path13.dirname(file)), canonical2(root)).split(path13.sep).join("/") || ".";
var planKey = (root, file) => path13.relative(path13.resolve(root), path13.resolve(root, file)).split(path13.sep).join("/");
function lastWrites(root, files) {
  const out = {};
  for (const f of files) try {
    out[f] = fs12.statSync(path13.join(root, f)).ctimeMs;
  } catch {
  }
  return out;
}
function flowFrames(exp) {
  const ids = [...new Set([exp.frame, ...exp.frames ?? []].flatMap((f) => typeof f?.nodeId === "string" ? [f.nodeId] : []))];
  return ids.length > 1 ? ids : [];
}
var plansOfFrames = (root, ids) => ids.flatMap((id) => plansFound(root, id).hits);
function frameCode(root, exp, named) {
  const own = [...plansFound(root, exp.frame?.nodeId).hits];
  for (const file of [recordedPlanFile(exp), named]) {
    if (file === void 0) continue;
    const p = readPlan(path13.resolve(root, file));
    if (isPlanFile(p)) own.push({ file, plan: p.plan });
  }
  const flow = flowFrames(exp).map((id) => [id, plansOfFrames(root, [id])]);
  if (!own.length && !flow.some(([, p]) => p.length)) return null;
  const plans = Object.fromEntries(own.map((p) => [planKey(root, p.file), planCodeFiles(p.plan, root)]));
  const frames = Object.fromEntries(flow.map(([id, p]) => [id, [...new Set(p.flatMap((x) => planCodeFiles(x.plan, root)))]]));
  return { plans, frames, files: fileHashes([.../* @__PURE__ */ new Set([...Object.values(plans).flat(), ...Object.values(frames).flat()])], root) };
}
function codeBefore(expFile, exp, named) {
  const cwd = process.cwd();
  for (const root of /* @__PURE__ */ new Set([cwd, projectOfSet(expFile, cwd)])) {
    const c = frameCode(root, exp, named);
    if (c) return { root, from: rootFrom(expFile, root), ...c, written: lastWrites(root, Object.keys(c.files)) };
  }
  return null;
}
function measuredCode(before) {
  const names = Object.keys(before.files), files = fileHashes(names, before.root), written = lastWrites(before.root, names);
  const changed = names.filter((f) => before.files[f] !== files[f] || before.written[f] !== written[f]);
  return { root: before.from, plans: before.plans, frames: before.frames, files, ...changed.length ? { changed } : {} };
}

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

// design-to-code/verify-run.ts
import path15 from "node:path";
import crypto4 from "node:crypto";

// bridge/src/atomic-write.ts
import crypto3 from "node:crypto";
import fs13 from "node:fs";
import path14 from "node:path";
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
  const dir = path14.dirname(path14.resolve(file));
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

// bridge/src/node-id.ts
var ID = "[A-Za-z0-9%:;_-]+";
var NODE_ID_RE = new RegExp("node-id=(" + ID + ")");

// design-to-code/verify-run.ts
var PROBE_ATTEMPTS = 2;
function probeAttemptNote(n, exit) {
  const next = n >= PROBE_ATTEMPTS ? "the probe ended the run failed" : exit === 3 ? "ask the user to make a renderer available, then re-run the probe once in this run" : "re-run the probe once in this run";
  return `failed probe attempt ${n} of ${PROBE_ATTEMPTS}: ${next}`;
}
var overdue = (o) => Date.parse(o.deadline) < Date.now();
var statusFile = (base) => setFile(base, "status");
function inRunCache(verifyDir, fn) {
  try {
    return fn();
  } catch (e) {
    const code = errCode(e);
    if (code !== void 0 && UNWRITABLE_CODES.has(code)) {
      const c = runCacheOf(verifyDir);
      throw new RunCacheUnwritable(c.dir, c.root, code);
    }
    throw e;
  }
}
var EXIT_RUN_CACHE = 6;
var lockFileOfStatus = (base) => lockFileOf(liveStatusFile(base));
var stageDirOf = (base, runId) => path15.join(runCacheDir(path15.dirname(base)), "stage", runId);
function newRunId() {
  return (/* @__PURE__ */ new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z") + "-" + crypto4.randomBytes(3).toString("hex");
}
function readStatusAt(base) {
  for (const file of [liveStatusFile(base), statusFile(base)]) {
    const status = readStatusFile(file);
    if (status !== null) return { file, status };
  }
  return null;
}
function readStatus(base) {
  const r = readStatusAt(base);
  return r ? r.status : null;
}
var RunEnded = class extends Error {
  constructor(runId, phase, detail) {
    super(`run ${runId} already ended at ${phase}${detail ? ` (${detail})` : ""} \u2014 start a new run with --new-run`);
    this.name = "RunEnded";
  }
};
function endedRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId === runId && TERMINAL_PHASES.includes(prev.phase) ? new RunEnded(prev.runId, prev.phase, prev.detail) : null;
}
var RunOpen = class extends Error {
  constructor(base, open) {
    const { waitIt, endIt } = runCommands(base, open);
    const o = open.ownRun, S = path15.basename(base);
    super(o ? `run ${open.runId} of ${S} ${ownRunOpen(open, o)} \u2014 a probe without --run starts a run of its own only when no other run of the screen is open; if no probe is running, end it: ${endIt}` : `run ${open.runId} of ${S} is open (phase ${open.phase}, rev ${open.rev}, by ${open.by}, ${open.at}) \u2014 a probe without --run starts a run of its own only when no other run of the screen is open: that run's verifier passes --run ${open.runId}; anyone else waits for it (${waitIt}) or, only if nobody is running it any more, ends it (${endIt})`);
    this.name = "RunOpen";
  }
};
function ownRunOpen(open, o, why) {
  return `is a probe's own run (no --run), started at ${o.startedAt} by pid ${o.pid} on ${o.host} and still open (phase ${open.phase})` + (why !== void 0 ? `, but the probe that started it ${why}` : "");
}
function abandonedWhy(o) {
  return processState(o) === "gone" ? "is gone" : `is past the run's deadline ${o.deadline}`;
}
var RunReplaced = class extends Error {
  constructor(runId, by) {
    super(`run ${runId} was replaced by run ${by.runId} (${by.phase}) while this probe ran \u2014 nothing more is written in it`);
    this.name = "RunReplaced";
  }
};
function replacedRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId !== runId ? new RunReplaced(runId, prev) : null;
}
function abandonedRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId !== runId && !TERMINAL_PHASES.includes(prev.phase) && prev.ownRun && (processState(prev.ownRun) === "gone" || overdue(prev.ownRun)) ? prev : null;
}
function otherOpenRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId !== runId && !TERMINAL_PHASES.includes(prev.phase) ? prev : null;
}
function openRun(base, prev, runId) {
  const open = otherOpenRun(prev, runId);
  return open && !abandonedRun(open, runId) ? new RunOpen(base, open) : null;
}
var RunNotCurrent = class extends Error {
  constructor(base, runId, open) {
    const { waitIt, endIt } = runCommands(base, open);
    const o = open.ownRun, S = path15.basename(base);
    super(o ? `run ${runId} is not the current run of ${S}: run ${open.runId} ${ownRunOpen(open, o, abandonedRun(open, runId) ? abandonedWhy(o) : void 0)} \u2014 nothing is written; if no probe is running, end it: ${endIt}` : `run ${runId} is not the current run of ${S}: run ${open.runId} is open (phase ${open.phase}, rev ${open.rev}, by ${open.by}, ${open.at}) \u2014 nothing is written; wait for it (${waitIt}) or, only if nobody is running it any more, end it (${endIt})`);
    this.name = "RunNotCurrent";
  }
};
function notCurrentRun(base, prev, runId) {
  const open = otherOpenRun(prev, runId);
  return open ? new RunNotCurrent(base, runId, open) : null;
}
function admitWrite(base, prev, runId, writer) {
  const refusal = endedRun(prev, runId) ?? (writer.run === "own" ? openRun(base, prev, runId) : null) ?? (writer.run === "named" ? notCurrentRun(base, prev, runId) : null) ?? (writer.measuring ? replacedRun(prev, runId) : null);
  if (refusal) return { refused: refusal };
  const left = writer.run === "own" ? abandonedRun(prev, runId) : null;
  return left ? { ends: left } : null;
}
var STATUS_LOCK = { waitMs: 15e3 };
function writeStatus(base, p, hooks = {}) {
  const live = liveStatusFile(base), dir = path15.dirname(base);
  const lock = inRunCache(dir, () => acquireFileLock(lockFileOfStatus(base), STATUS_LOCK));
  try {
    const prev = readStatus(base);
    const writer = hooks.writer ?? { run: "new" };
    const admission = admitWrite(base, prev, p.runId, writer);
    if (admission && "refused" in admission) throw admission.refused;
    const put = (doc2) => {
      lock.assertMine();
      inRunCache(dir, () => writeFileAtomic(live, JSON.stringify(doc2, null, 2) + "\n"));
    };
    const left = admission?.ends;
    if (left?.ownRun) {
      const o = left.ownRun;
      const endDoc = {
        ...left,
        rev: left.rev + 1,
        phase: "failed",
        at: (/* @__PURE__ */ new Date()).toISOString(),
        by: "verify-probe",
        detail: `abandoned \u2014 the probe that started it (pid ${o.pid} on ${o.host}, ${o.startedAt}) ${abandonedWhy(o)}; ended by the next probe`
      };
      put(endDoc);
      hooks.abandoned?.(endDoc);
    }
    const same = prev && prev !== "v1" && prev.runId === p.runId ? prev : null;
    lock.assertMine();
    const w = hooks.before ? { ...p, ...hooks.before() } : p;
    const pick = (k) => {
      const v = w[k] ?? (same ? same[k] : void 0);
      return v !== void 0 ? { [k]: v } : {};
    };
    const code = w.code ?? (same && (w.measuredSha256 === void 0 || w.measuredSha256 === same.measuredSha256) ? same.code : void 0);
    const cb = same?.codeBefore ?? w.codeBefore;
    const codeBefore2 = cb && w.foreignCapture !== void 0 ? { ...cb, captures: [.../* @__PURE__ */ new Set([...cb.captures ?? [], w.foreignCapture])] } : cb;
    const published = w.published !== void 0 || same && same.published ? [.../* @__PURE__ */ new Set([...same && same.published || [], ...w.published || []])].sort() : void 0;
    const failures = w.probeFailed !== void 0 ? (same?.probeFailures ?? 0) + 1 : same?.probeFailures;
    const phase = w.probeFailed !== void 0 && failures !== void 0 && failures >= PROBE_ATTEMPTS ? "failed" : w.phase;
    const detail = w.probeFailed !== void 0 && failures !== void 0 ? `${w.detail ?? ""} (${probeAttemptNote(failures, w.probeFailed)})` : w.detail ?? "";
    const ownRun = w.ownRun ?? (same && (writer.run === "own" || TERMINAL_PHASES.includes(phase)) ? same.ownRun : void 0);
    const over = writer.run === "named" && prev && prev !== "v1" && prev.runId !== p.runId ? { runId: prev.runId, phase: prev.phase, at: prev.at } : same?.replaced;
    const doc = {
      schema: STATUS_SCHEMA,
      screen: path15.basename(base),
      runId: w.runId,
      rev: same ? same.rev + 1 : 1,
      phase,
      detail,
      at: (/* @__PURE__ */ new Date()).toISOString(),
      by: w.by,
      ...pick("expectationSha256"),
      ...pick("measuredSha256"),
      ...pick("evidenceSha256"),
      ...code !== void 0 ? { code } : {},
      ...codeBefore2 !== void 0 ? { codeBefore: codeBefore2 } : {},
      ...published !== void 0 ? { published } : {},
      ...ownRun !== void 0 ? { ownRun } : {},
      ...failures !== void 0 ? { probeFailures: failures } : {},
      ...over !== void 0 ? { replaced: over } : {}
    };
    put(doc);
    hooks.after?.(doc);
    return doc;
  } finally {
    lock.release();
  }
}
function publishStatus(base, doc) {
  const { ownRun: _private, codeBefore: _local, ...durable } = doc;
  writeFileAtomic(statusFile(base), JSON.stringify(durable, null, 2) + "\n");
}
function replacedNote(doc) {
  const r = doc.replaced;
  return r && doc.rev === 1 ? `note  run ${doc.runId} replaced run ${r.runId} (ended at ${r.phase}, ${r.at}) as the screen's last run \u2014 recorded as \`replaced\` in run ${doc.runId}'s status` : null;
}
var statusRefusalOf = (e) => e instanceof LockLost ? "lost" : e instanceof LockBusy ? "busy" : "cache";
function measuredRefusedWhy(by, runId, phase = "measured") {
  if (by === "lost") return `another writer took over the status lock of run ${runId} while the probe's \`${phase}\` status write held it, so that write was not made`;
  if (by === "busy") return `another status write held the status lock of run ${runId} for the whole wait, so the probe's \`${phase}\` status write was not made`;
  return `the run cache refused the probe's \`${phase}\` status write for run ${runId}`;
}
function probeAttemptLine(doc, exit) {
  const note = probeAttemptNote(doc.probeFailures ?? 0, exit);
  return doc.phase === "failed" ? `status run ${doc.runId} failed \u2014 ${note} (a retry is a new run: --new-run)` : `status run ${doc.runId} ${doc.phase} \u2014 ${note} (--run ${doc.runId}); the next failed attempt ends it failed`;
}
function probeAttemptUncounted(o) {
  const why = o.by === "lost" ? "another writer took over the status lock while the probe held it" : o.by === "busy" ? "another status write held the status lock for the whole wait" : "the run cache refused the write";
  const rerun = `${o.exit === 3 ? "Ask the user to make a renderer available, then re-run" : "Re-run"} the probe once in this run (--run ${o.runId})`;
  const head = `status run ${o.runId} not counted \u2014 this failed attempt (exit ${o.exit}) is not in the run's status (${why}). `;
  if (o.by === "cache") {
    return head + `Until the run cache takes writes (the warning above says how), no status write of this run is recorded \u2014 a verify-screen --status write that ends it would be refused the same way. ${rerun} once it does; if that attempt fails too, end the run failed (verify-screen --status \u2026 --phase failed --run ${o.runId}) whatever its own line says`;
  }
  return head + `${rerun}; if that attempt fails too, whatever its own line says, end the run: ${scriptCmd("verify-screen")} --status ${shellArg(o.screen)} --phase failed --run ${o.runId} --detail ${shellArg(`probe exit ${o.exit} twice`)} --dir ${shellArg(o.verifyDir)}`;
}
function joinRun(base, o) {
  const log = o.log ?? ((line) => {
    console.error(line);
  });
  const probe = o.by === "verify-probe";
  const c = o.choice;
  const own = c.run === "own";
  const runId = c.run === "named" ? c.id : newRunId();
  const exp = o.expectationSha256 !== void 0 ? { expectationSha256: o.expectationSha256 } : {};
  let measuringRecorded = false, armed = false, stopped = false;
  let lastRefusal = "cache";
  const writer = () => ({ run: c.run, measuring: measuringRecorded });
  const checked = (e) => {
    log(probe ? `verify-probe: ${e.message}` : e.message);
    return { kind: "over", refusal: e, exit: 2 };
  };
  const start = admitWrite(base, o.status !== void 0 ? o.status : readStatus(base), runId, writer());
  if (start && "refused" in start) return checked(start.refused);
  const disarm = () => {
    armed = false;
    o.stops?.disarm();
  };
  const overLine = (e) => !probe ? e.message : e instanceof RunEnded ? `verify-probe: ${e.message} \u2014 it ended while this probe ran; its status is left as it is` : e instanceof RunOpen ? `verify-probe: another run opened while this probe ran; nothing is written \u2014 ${e.message}` : e instanceof RunNotCurrent ? `verify-probe: another run opened while this probe ran \u2014 ${e.message}` : `verify-probe: ${e.message}`;
  const abandoned = (d) => {
    log(`note  run ${d.runId} \u2014 ${d.detail}`);
  };
  const put = (w, hooks = {}) => {
    try {
      const doc = writeStatus(base, { ...w, runId, by: o.by }, { ...hooks, writer: writer(), ...own ? { abandoned } : {} });
      const note = replacedNote(doc);
      if (note !== null) log(note);
      return { kind: "ok", doc };
    } catch (e) {
      if (e instanceof RunEnded || e instanceof RunOpen || e instanceof RunNotCurrent || e instanceof RunReplaced) {
        log(overLine(e));
        disarm();
        return { kind: "over", refusal: e, exit: 2 };
      }
      if (!(e instanceof RunCacheUnwritable) && !(e instanceof LockBusy)) throw e;
      lastRefusal = statusRefusalOf(e);
      log(probe ? `warning  ${e.message}` : lastRefusal === "cache" ? e.message : `refused  ${e.message}`);
      return { kind: "refused", why: lastRefusal, exit: lastRefusal === "cache" ? EXIT_RUN_CACHE : 1 };
    }
  };
  const lastPhase = own ? "done" : "measured";
  const participant = {
    runId,
    own,
    get measuringRecorded() {
      return measuringRecorded;
    },
    measuring(detail) {
      const ownRun = c.run === "own" ? { ownRun: { ...thisProcess(), startedAt: (/* @__PURE__ */ new Date()).toISOString(), deadline: new Date(Date.now() + c.deadlineMs).toISOString() } } : {};
      const r = put({ phase: "measuring", detail, ...exp, ...ownRun });
      measuringRecorded = r.kind === "ok";
      if (own && measuringRecorded && o.stops) {
        armed = true;
        o.stops.arm((d) => {
          participant.stop(d);
        });
      }
      return r;
    },
    write(w, hooks) {
      return put(w, hooks);
    },
    finish(detail, files) {
      let written = false;
      const before = () => {
        const r3 = files();
        written = true;
        return r3;
      };
      const publish = (d) => {
        try {
          publishStatus(base, d);
        } catch (e) {
          log(`warning  ${statusFile(base)}: ${firstLine(e)} \u2014 the durable status is not written (the live one says done)`);
        }
      };
      const r = put({ phase: lastPhase, detail, ...exp }, { before, ...own ? { after: publish } : {} });
      disarm();
      if (r.kind !== "refused") return r;
      if (!written) {
        const now = admitWrite(base, readStatus(base), runId, writer());
        if (now && "refused" in now) return checked(now.refused);
        files();
      }
      return r;
    },
    fail(exit) {
      if (exit !== 3 && exit !== 4 || own && !measuringRecorded) return null;
      const r = put({ phase: own ? "failed" : "measuring", detail: `probe exit ${exit} \u2014 nothing written`, ...exp, ...own ? {} : { probeFailed: exit } });
      if (own) disarm();
      if (!own && r.kind === "ok" && r.doc.probeFailures !== void 0) log(probeAttemptLine(r.doc, exit));
      else if (!own && r.kind === "refused") log(probeAttemptUncounted({ runId, exit, by: r.why, screen: path15.basename(base), verifyDir: path15.resolve(path15.dirname(base)) }));
      return r;
    },
    stop(detail) {
      if (!armed || stopped) return;
      stopped = true;
      try {
        put({ phase: "failed", detail, ...exp });
      } catch (e) {
        log(`warning  run ${runId} is not ended: ${firstLine(e)}`);
      }
    },
    unrecordedWarning(outBase) {
      const outDir = path15.resolve(path15.dirname(outBase)), verifyDir = path15.resolve(path15.dirname(base));
      const findable = outDir === verifyDir || !own && outDir === path15.resolve(stageDirOf(base, runId));
      return `warning  ${outBase}.measured.json is written, but ${measuredRefusedWhy(lastRefusal, runId, lastPhase)}` + (measuringRecorded ? " \u2014 the live status still says measuring, so --compare reports the run incomplete" : " (its `measuring` write was refused too) \u2014 no live status of the run exists, so --compare will report the run as unrecorded") + `. Record it${lastRefusal === "cache" ? ", from where the run cache takes writes," : ""} with: ${scriptCmd("verify-screen")} --status ${shellArg(path15.basename(base))} --phase ${lastPhase} --run ${runId} --dir ${shellArg(verifyDir)}` + (findable ? "" : ` \u2014 after moving ${outBase}.measured.json to ${base}.measured.json (it reads the verify dir${own ? "" : " or the run's stage dir"})`);
    }
  };
  return { kind: "joined", participant };
}

// design-to-code/screen-gate.ts
import { setTimeout as sleep7 } from "node:timers/promises";
var POLL_MS3 = 100;
var SCREEN_LOOK_CAP_MS = 2e3;
var READY_NONE = "none";
function readyOf(flag, frameId, taggingOff = false) {
  if (flag === READY_NONE) return { note: "ready  none (--ready none): the page is measured once it is quiet" };
  if (flag !== void 0) return { ready: flag, note: `ready  ${flag}` };
  if (taggingOff) return { note: "note  the --steps plan opts out of tagging (tagging.off), so there is no --ready default \u2014 the page is measured once it is quiet (pass --ready <root selector>)" };
  if (frameId === void 0 || frameId === "") return { note: "note  the expectation names no frame node id, so there is no --ready default \u2014 the page is measured once it is quiet (pass --ready <selector>)" };
  const ready = attrSelector(frameId);
  return { ready, note: `ready  ${ready} (the frame's tag, the default; --ready <selector> or --ready none to change it)` };
}
function ownTagsOf(exp, frameId) {
  const hidden = new Set(exp.hidden && exp.hidden.ids || []);
  const ids = /* @__PURE__ */ new Set(), others = /* @__PURE__ */ new Set(), known = /* @__PURE__ */ new Set([frameId, ...hidden]);
  const otherRoot = (f) => f !== void 0 && f !== frameId;
  for (const s of exp.nodes || []) {
    known.add(s.nodeId);
    if (otherRoot(s.frameId)) others.add(s.nodeId);
    else if (!hidden.has(s.nodeId)) ids.add(s.nodeId);
  }
  for (const i of exp.instances || []) {
    known.add(i.nodeId);
    if (otherRoot(i.frameId)) others.add(i.nodeId);
    else if (!hidden.has(i.nodeId) && !others.has(i.nodeId)) ids.add(i.nodeId);
  }
  for (const fr of exp.frames || []) if (typeof fr.nodeId === "string") known.add(fr.nodeId);
  ids.delete(frameId);
  const alias = /* @__PURE__ */ new Map();
  const named = new Set(known);
  for (const s of exp.nodes || []) {
    for (const a of s.aliases || []) {
      known.add(a);
      if (ids.has(s.nodeId) && !named.has(a) && !alias.has(a)) alias.set(a, s.nodeId);
    }
  }
  const w = exp.frame?.w, h = exp.frame?.h;
  return ids.size ? { ids: [...ids], known: [...known], alias: Object.fromEntries(alias), frame: typeof w === "number" && typeof h === "number" ? { w, h } : null } : null;
}
var takesForScreen = (shown, total) => total > 0 && shown * 2 >= total;
var screenTagsMet = (s, total) => takesForScreen(s.shown, total) && s.foreign === null;
var refusingRoot = (s, total) => takesForScreen(s.shown, total) ? s.foreign : null;
async function screenTagsNow(page, own, capMs) {
  const look = (async () => {
    try {
      return await page.evaluate(screenTags, { ids: own.ids, known: own.known, alias: own.alias, frame: own.frame });
    } catch (e) {
      if (pwErrorKind(e, page) === "gone") throw e;
      return { shown: 0, foreign: null };
    }
  })();
  look.catch(() => void 0);
  return Promise.race([look, sleep7(Math.max(1, capMs), null, { ref: false })]);
}
var WaitTimeoutError = class extends Error {
  constructor(what, ms) {
    super(`${what}: Timeout ${ms}ms exceeded.`);
    this.name = "TimeoutError";
  }
};
async function waitForScreenTags(page, own, timeout) {
  const end = Date.now() + timeout;
  for (; ; ) {
    const look = await screenTagsNow(page, own, end - Date.now());
    if (look !== null && screenTagsMet(look, own.ids.length)) return;
    const left = end - Date.now();
    if (left <= 0) throw new WaitTimeoutError("waiting for at least half of the expectation's own tags", timeout);
    await sleep7(Math.min(POLL_MS3, left));
  }
}
function screenTagsWhy(s, total) {
  const f = refusingRoot(s, total);
  if (f !== null) {
    return ` (another screen's tagged root is on the page: a visible element tagged data-dt-node="${f.id}", an id this expectation does not name, ${f.by === "size" ? "has the frame's size (\xB12 px)" : `encloses ${f.encloses} of the ${s.shown} own tags the page shows`})`;
  }
  const amb = s.ambiguous ?? 0;
  return ` (the page shows ${s.shown} of the expectation's ${total} own tags \u2014 fewer than half${amb > 0 ? `; +${amb} carried only by ids this expectation does not name (an alias or the same component path), on several elements each, which do not count \u2014 tag them with their own ids` : ""})`;
}
function settleMiss(s) {
  if (s.readyWait && !s.navigated && s.sameDocument) return "unreachable";
  if (s.moved) return s.pastDocDeadline ? "kept" : "retry";
  if (s.navigated && !s.pastDocDeadline) return "retry";
  return "unreachable";
}
var untaggedRootFound = (via) => via === "size-and-fill" ? "its root found as the outermost element with the frame's size (\xB12 px) and a fill" : via === "viewport" ? "no element has the frame's size and a fill, so the viewport stands in for its root (positions are relative to the viewport)" : "its root not found";
function untaggedRootNote(ready, waitedMs, via) {
  if (via === "tag") return null;
  return `the screen root is not tagged: ${ready} (the default --ready) never showed within ${Math.round(waitedMs / 100) / 10}s, but the page shows at least half of the expectation's own tags and no other screen's tagged root, so it was measured as the screen, ${untaggedRootFound(via)} \u2014 tag the root ${ready.slice(1, -1)}, or pass --ready <root selector>`;
}
function defaultReadyMissed(ready, withSteps) {
  return `${ready} is the default --ready (the frame's tag), and the page shows too few of the expectation's own tags to be the screen: the page the probe reached is not the screen \u2014 a redirect (a login page, another origin) or another section (${withSteps ? "the --steps ended somewhere else: check the plan's navigate list" : "a screen that is a section of the app is reached with --steps <plan.json>"}) \u2014 or nothing on it is tagged (a tagging opt-out: pass --ready <root selector>, or --ready none to wait for nothing) \u2014 or the root is untagged and most of its tags are not visible at load: tag the root ${ready.slice(1, -1)} or pass --ready <root selector>`;
}
function foreignRootHint(ready, f, withSteps) {
  return `${ready} is the default --ready (the frame's tag), and the page shows another screen's tagged root (data-dt-node="${f.id}" ${f.by === "size" ? "has this frame's size" : "encloses most of this screen's visible tags"}): the probe reached another screen \u2014 check ${withSteps ? "the --steps plan's navigate list" : "the --url, or reach the screen with --steps <plan.json>"}; if that element is a wrapper of this screen tagged with another id, tag this screen's root ${ready.slice(1, -1)} or pass --ready <root selector>`;
}
var visibleOnly = (sel) => `${sel} >> visible=true`;
var ScreenGate = class {
  ready;
  startNote;
  #byDefault;
  #own;
  /** how long the frame's tag was waited for when the untagged root was first taken for the screen (null: never) */
  #waitedMs = null;
  constructor(o) {
    const pick = readyOf(o.flag, o.frameId, o.taggingOff ?? false);
    this.ready = pick.ready;
    this.startNote = pick.note;
    this.#byDefault = o.flag === void 0 && pick.ready !== void 0;
    this.#own = this.#byDefault && o.expectation !== null && o.frameId !== void 0 ? ownTagsOf(o.expectation, o.frameId) : null;
  }
  /** Whether an untagged root was taken for the screen (every later wait() is on the own tags). */
  get untaggedRootSeen() {
    return this.#waitedMs !== null;
  }
  /** Wait (≤ `timeoutMs`) for the page to show the screen: a visible match of `ready` (the first visible one counts), or — once an untagged root was
   *  taken for the screen — at least half of the own tags and no other screen's tagged root. Throws what the wait threw
   *  (a Playwright TimeoutError on a run out wait); a no-op without a selector. */
  async wait(page, timeoutMs) {
    if (this.ready === void 0) return;
    if (this.#own !== null && this.#waitedMs !== null) return waitForScreenTags(page, this.#own, timeoutMs);
    await page.locator(visibleOnly(this.ready)).first().waitFor({ state: "visible", timeout: timeoutMs });
  }
  /** Judge a load / fonts / wait() failure `e` on a document that stayed (settleMiss's "unreachable"); `readyWait` — it was
   *  wait() that threw, given `waitedMs`. Only a wait() that ran out (a timeout) on the default gate looks at the page
   *  (≤ SCREEN_LOOK_CAP_MS); it is the screen when the look meets the untagged-root rule. A page or browser gone during
   *  the look rethrows its error. Without a selector there is no gate to judge: the miss is the error's own line. */
  async judge(page, e, readyWait, waitedMs) {
    const own = this.#own;
    const asked = readyWait && own !== null && pwErrorKind(e) === "timeout";
    const look = asked ? await screenTagsNow(page, own, SCREEN_LOOK_CAP_MS) : null;
    if (own !== null && look !== null && screenTagsMet(look, own.ids.length)) {
      this.#waitedMs ??= waitedMs;
      return { kind: "screen" };
    }
    if (this.ready === void 0) return { kind: "miss", message: firstLine(e), miss: { byDefault: false, foreign: null, look: null } };
    const why = look === null || own === null ? asked ? ` (the page did not answer within ${SCREEN_LOOK_CAP_MS / 1e3}s when its tags were counted)` : "" : screenTagsWhy(look, own.ids.length);
    return {
      kind: "miss",
      message: `--ready '${this.ready}' never became visible${why}: ${firstLine(e)}`,
      miss: { byDefault: this.#byDefault, foreign: look !== null && own !== null ? refusingRoot(look, own.ids.length) : null, look }
    };
  }
  /** The exit-4 hint of a miss: what the page is instead, for a miss of the default (the frame's tag); "" otherwise. */
  hint(miss, withSteps) {
    if (!miss.byDefault || this.ready === void 0) return "";
    return miss.foreign !== null ? foreignRootHint(this.ready, miss.foreign, withSteps) : defaultReadyMissed(this.ready, withSteps);
  }
  /** The measured file's note once an untagged root was taken for the screen (`via` — how the measurement found the
   *  root); null when none was, or the measurement found the root by its tag after all. */
  note(via) {
    if (this.#waitedMs === null || this.ready === void 0) return null;
    return untaggedRootNote(this.ready, this.#waitedMs, via);
  }
};

// design-to-code/probe-browser.ts
import fs14 from "node:fs";
import path16 from "node:path";
import { createRequire } from "node:module";
var PLAYWRIGHT_PACKAGES = ["playwright", "@playwright/test", "playwright-core"];
function isPlaywrightModule(x) {
  if (typeof x !== "object" || x === null || !("chromium" in x)) return false;
  const c = x.chromium;
  return typeof c === "object" && c !== null && "launch" in c && typeof c.launch === "function";
}
function installHint(dir) {
  const has = (f) => fs14.existsSync(path16.join(dir, f));
  if (has("pnpm-lock.yaml")) return "pnpm add -D playwright && pnpm exec playwright install chromium";
  if (has("yarn.lock")) return "yarn add -D playwright && yarn playwright install chromium";
  if (has("bun.lock") || has("bun.lockb")) return "bun add -d playwright && bunx playwright install chromium";
  return "npm i -D playwright && npx playwright install chromium";
}
function browserHint(dir) {
  const has = (f) => fs14.existsSync(path16.join(dir, f));
  if (has("pnpm-lock.yaml")) return "pnpm exec playwright install chromium";
  if (has("yarn.lock")) return "yarn playwright install chromium";
  if (has("bun.lock") || has("bun.lockb")) return "bunx playwright install chromium";
  return "npx playwright install chromium";
}
function projectRequire(dir) {
  return createRequire(path16.join(path16.resolve(dir), "package.json"));
}
function packageDirInProject(dir, name) {
  for (let d = path16.resolve(dir); ; d = path16.dirname(d)) {
    const pkg = path16.join(d, "node_modules", ...name.split("/"));
    if (fs14.existsSync(path16.join(pkg, "package.json"))) return pkg;
    if (path16.dirname(d) === d) return null;
  }
}
function installedInProject(dir, name, file) {
  const real = (p) => {
    try {
      return fs14.realpathSync(p);
    } catch {
      return null;
    }
  };
  const target = real(file) ?? path16.resolve(file);
  for (let d = path16.resolve(dir); ; d = path16.dirname(d)) {
    const pkg = real(path16.join(d, "node_modules", ...name.split("/")));
    if (pkg !== null && (target === pkg || target.startsWith(pkg + path16.sep))) return true;
    if (path16.dirname(d) === d) return false;
  }
}
var notInProject = (name, file) => `${name}: resolved outside the project's node_modules (${file}) \u2014 not loaded`;
function resolvePlaywright(dir) {
  const abs = path16.resolve(dir);
  const req = projectRequire(abs);
  const tried = [];
  for (const name of PLAYWRIGHT_PACKAGES) {
    if (packageDirInProject(abs, name) === null) {
      tried.push(`${name}: not installed`);
      continue;
    }
    let file;
    try {
      file = req.resolve(name);
    } catch {
      tried.push(`${name}: not installed`);
      continue;
    }
    if (!installedInProject(abs, name, file)) {
      tried.push(notInProject(name, file));
      continue;
    }
    let mod;
    try {
      mod = req(name);
    } catch (e) {
      tried.push(`${name}: failed to load (${firstLine(e)})`);
      continue;
    }
    if (!isPlaywrightModule(mod)) {
      tried.push(`${name}: has no chromium launcher`);
      continue;
    }
    let version = "unknown";
    try {
      const pj = req(`${name}/package.json`);
      if (isJsonObject(pj) && typeof pj.version === "string") version = pj.version;
    } catch {
    }
    return { ok: true, pkg: name, version, mod, file };
  }
  const pnp = fs14.existsSync(path16.join(abs, ".pnp.cjs")) ? " \u2014 this project uses Yarn Plug'n'Play, which Bun cannot resolve packages through: ask the user to set `nodeLinker: node-modules` in .yarnrc.yml and run `yarn install`, then re-run the probe" : "";
  return { ok: false, reason: `no playwright package resolvable from ${path16.join(abs, "package.json")} (${tried.join("; ")})${pnp}`, hint: installHint(abs) };
}
function resolveAxe(dir) {
  if (packageDirInProject(dir, "axe-core") === null) return { ok: false, why: "axe-core not installed in the project (optional)" };
  const req = projectRequire(dir);
  let file;
  try {
    file = req.resolve("axe-core");
  } catch {
    return { ok: false, why: "axe-core not installed in the project (optional)" };
  }
  if (!installedInProject(dir, "axe-core", file)) return { ok: false, why: "axe-core not installed in the project (optional)" };
  let mod;
  try {
    mod = req("axe-core");
  } catch (e) {
    return { ok: false, why: `axe-core failed to load (${firstLine(e)})` };
  }
  if (typeof mod !== "object" || mod === null || !("source" in mod) || typeof mod.source !== "string") return { ok: false, why: "axe-core resolved, but it exports no source" };
  let version = "version" in mod && typeof mod.version === "string" ? mod.version : "unknown";
  try {
    const pj = req("axe-core/package.json");
    if (isJsonObject(pj) && typeof pj.version === "string") version = pj.version;
  } catch {
  }
  return { ok: true, source: mod.source, version, file };
}
function rendererUnavailable(reason, hint, tool = "verify-probe", nothing = "measured or written") {
  if (hint === null) {
    console.error(`${tool}: renderer unavailable \u2014 ${reason} \u2014 nothing was ${nothing}.`);
    return 3;
  }
  console.error(`${tool}: renderer unavailable \u2014 ${reason}
  nothing was ${nothing}. Ask the user to run:  ${hint}
  (${tool} never installs a package or downloads a browser itself.)`);
  return 3;
}
var LAUNCH_ARGS = ["--disable-lcd-text", "--font-render-hinting=none"];
async function launch(r, dir, executablePath) {
  if (r.mod.selectors) await registerPathEngine(r.mod.selectors);
  try {
    return { browser: await r.mod.chromium.launch({ headless: true, args: [...LAUNCH_ARGS], ...executablePath !== void 0 ? { executablePath } : {} }) };
  } catch (e) {
    const first = (errMsg(e).split("\n").find((l) => l.trim()) || "launch failed").trim();
    return {
      error: `${r.pkg} ${r.version} resolved, but chromium did not launch${executablePath !== void 0 ? ` from --browser-path ${executablePath} (only guaranteed with the bundled Chromium)` : ""}: ${first}`,
      hint: browserHint(dir)
    };
  }
}
function browserPathError(p) {
  let ok2 = false;
  try {
    ok2 = fs14.statSync(p).isFile();
    if (ok2) fs14.accessSync(p, fs14.constants.X_OK);
  } catch {
    ok2 = false;
  }
  return ok2 ? null : `--browser-path ${p} is not an executable file (on macOS pass the binary inside the .app: \u2026/Contents/MacOS/\u2026)`;
}
var INIT_SCRIPT = `try { ${PAGE_RUNTIME} } catch (e) {}
(() => {
  try { Object.defineProperty(window, "__dtProbeDoc", { value: Math.random().toString(36).slice(2), configurable: true }); } catch (e) {}
  const css = "*,*::before,*::after{transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}";
  let sheet = null;
  const adopt = () => { try { if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(css); } if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; } catch (e) {} };
  adopt();
  const add = () => { adopt(); const s = document.createElement("style"); s.setAttribute("data-dt-probe", ""); s.textContent = css; (document.head || document.documentElement).appendChild(s); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add, { once: true }); else add();
  addEventListener("load", adopt, { once: true });
  addEventListener("animationend", (e) => { if (e.elapsedTime > 2 && !(window.__dt && window.__dt.entrance(e.target, e.animationName))) e.stopImmediatePropagation(); }, true);
  let frames = 0;
  const rest = () => { try { window.__dt.calm(frames++ % 30 === 0); } catch (e) {} requestAnimationFrame(rest); };
  requestAnimationFrame(rest);
})();`;

// design-to-code/verify-probe.ts
var SELF2 = fileURLToPath2(import.meta.url);
function probeVersion() {
  for (const p of [path17.join(path17.dirname(SELF2), "..", ".claude-plugin", "plugin.json"), path17.join(path17.dirname(SELF2), "..", "claude-plugin", ".claude-plugin", "plugin.json")]) {
    const doc = readJsonOrNull(p, isJsonObject);
    if (doc && typeof doc.version === "string") return doc.version;
  }
  return null;
}
var selfSha256 = () => sha256Hex(fs15.readFileSync(SELF2));
var BUILD_TYPES = /* @__PURE__ */ new Set(["document", "script", "stylesheet"]);
function buildFrom(url, served, viteClient, unhashed = 0) {
  const lines = [...served].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([p, h]) => `${p} ${h}`);
  return { url, mode: viteClient ? "vite-dev" : served.size ? "static" : "unknown", assets: served.size, assetsSha256: sha256Hex(lines.join("\n")), ...unhashed > 0 ? { unhashed } : {} };
}
function gitState(dir, git = systemGit) {
  const head = git.head(dir);
  return head ? { gitHead: head, gitDirty: git.dirty(dir) } : { gitHead: null, gitDirty: null };
}
var QUIET_MS2 = 500;
var QUIET_CAP_MS2 = 1e4;
var POLL_MS4 = 100;
var APPEAR_MS = 2e3;
var APPEAR_POLL_MS = 250;
var SCROLL_CAP_MS = 5e3;
var REVEAL_SCROLL_MS = 1e4;
var REVEAL_IMAGE_MS = 5e3;
function errorKind(e, page) {
  const kind = pwErrorKind(e, page);
  return kind === "timeout" ? "other" : kind;
}
var NavigatedError = class extends Error {
};
var StepStateLostError = class extends NavigatedError {
};
var BrowserGoneError = class extends Error {
};
var gone = (e) => new BrowserGoneError(`the page or browser closed or crashed during measurement (${pwFirstLine(e)})`);
var KeptNavigatingError = class extends Error {
};
var UnreachableError = class extends Error {
  /** the screen gate's miss, when its --ready wait is what missed (its exit-4 hint is ScreenGate.hint) */
  miss;
  constructor(m, miss = null) {
    super(m);
    this.miss = miss;
  }
};
var docUrl = (u) => {
  const i = u.indexOf("#");
  return i < 0 ? u : u.slice(0, i);
};
function isNavigationAway(requestUrl, pageUrl) {
  return docUrl(requestUrl) !== docUrl(pageUrl);
}
async function docTokenOrNull(page) {
  try {
    const v = await page.evaluate("window.__dtProbeDoc || ''");
    return String(v);
  } catch (e) {
    if (errorKind(e, page) === "gone") throw gone(e);
    if (errorKind(e) === "navigated") return null;
    throw e;
  }
}
async function docTokenWithin(page, capMs) {
  const read2 = docTokenOrNull(page);
  read2.catch(() => void 0);
  return Promise.race([read2, sleep8(Math.max(1, capMs), void 0, { ref: false })]);
}
async function settle(page, log, gate, timeout) {
  const cap = Math.min(QUIET_CAP_MS2, timeout);
  const deadline = Date.now() + cap;
  let docDeadline = deadline;
  const started = Date.now();
  const navAtStart = log.docLoads;
  let newDocs = 0;
  let loadNote = null;
  const moved = () => log.docLoads !== navAtStart || newDocs > 0;
  const kept = () => new KeptNavigatingError(`the page kept navigating for ${Math.round((Date.now() - started) / 1e3)}s${log.navs > 0 ? " after load" : ""} (${Math.max(log.docLoads - navAtStart, newDocs)} navigation(s)) and never settled`);
  const stateLost = () => {
    if (log.lost !== null) throw new StepStateLostError(log.lost);
  };
  stateLost();
  let token = await docTokenOrNull(page);
  const newDocument = async () => {
    newDocs++;
    if (log.live !== null && !log.pendingOwned && log.lost === null) log.lost = lostState(page.url(), log.live);
    stateLost();
    if (Date.now() >= deadline && newDocs > 1) throw kept();
    docDeadline = Date.now() + cap;
    loadNote = null;
    token = await docTokenOrNull(page);
  };
  const noteNow = async (tok) => {
    if (loadNote === null) return null;
    let state = null;
    try {
      state = await page.evaluate("document.readyState");
    } catch (e) {
      if (errorKind(e, page) === "gone") throw gone(e);
      return loadNote;
    }
    if (state !== "complete") return loadNote;
    if (tok !== "") log.loadTimedOut.delete(tok);
    return null;
  };
  for (; ; ) {
    let readyWait = false;
    let readyMs = timeout;
    try {
      const known = token !== null && token !== "" ? log.loadTimedOut.get(token) : void 0;
      const state = await page.evaluate("document.readyState");
      if (state === "complete") {
        if (known !== void 0 && token !== null) log.loadTimedOut.delete(token);
      } else if (known !== void 0) loadNote = known;
      else {
        try {
          await page.waitForLoadState("load", { timeout: Math.max(1, docDeadline - Date.now()) });
        } catch (e) {
          if (errorKind(e, page) === "gone") throw gone(e);
          if (errorKind(e) === "navigated") throw e;
          loadNote = `the document had not finished loading after ${Math.round(cap / 1e3)}s (document.readyState "${String(state)}") \u2014 measured anyway`;
          const now = await docTokenOrNull(page);
          if (now !== null && now !== "" && (token === null || now === token)) {
            token = now;
            log.loadTimedOut.set(now, loadNote);
            log.requested = false;
          }
        }
        stateLost();
      }
      await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true");
      if (gate?.ready !== void 0) {
        readyWait = true;
        readyMs = moved() ? Math.max(1, docDeadline - Date.now()) : timeout;
        await gate.wait(page, readyMs);
      }
    } catch (e) {
      if (e instanceof StepStateLostError || e instanceof BrowserGoneError) throw e;
      if (errorKind(e, page) === "gone") throw gone(e);
      const now = await docTokenWithin(page, SCREEN_LOOK_CAP_MS);
      const unanswered = now === void 0;
      if (!unanswered && now !== null && token !== null && now !== token) {
        await newDocument();
        continue;
      }
      const sameDocument = token !== null && token !== "" && (unanswered || now === token);
      if (token === null && !unanswered && now !== null) token = now;
      const next = settleMiss({ readyWait, navigated: errorKind(e) === "navigated", sameDocument, moved: moved(), pastDocDeadline: Date.now() >= docDeadline });
      if (next === "retry") {
        await sleep8(POLL_MS4);
        continue;
      }
      if (next === "kept") throw kept();
      if (gate === void 0) throw new UnreachableError(firstLine(e));
      let judged;
      try {
        judged = await gate.judge(page, e, readyWait, readyMs);
      } catch (e2) {
        if (errorKind(e2, page) === "gone") throw gone(e2);
        throw e2;
      }
      if (judged.kind === "miss") throw new UnreachableError(judged.message, judged.miss);
      docDeadline = Date.now() + cap;
    }
    let mark = log.docLoads;
    let last = "", since = Date.now();
    for (; ; ) {
      await sleep8(POLL_MS4);
      let tok, sig;
      try {
        const v = await page.evaluate("[window.__dtProbeDoc || '', document.getElementsByTagName('*').length + ':' + (document.body && document.body.textContent || '').length]");
        if (!Array.isArray(v)) throw new Error("the page returned no settle signature");
        tok = String(v[0]);
        sig = String(v[1]);
      } catch (e) {
        if (errorKind(e, page) === "gone") throw gone(e);
        if (errorKind(e) !== "navigated") throw e;
        if (Date.now() >= docDeadline) throw kept();
        continue;
      }
      if (token === null) token = tok;
      if (tok !== token || log.docLoads !== mark && tok === "") {
        await newDocument();
        break;
      }
      stateLost();
      mark = log.docLoads;
      if (sig !== last) {
        last = sig;
        since = Date.now();
      }
      if (Date.now() - since >= QUIET_MS2) return { note: await noteNow(tok), token: tok };
      if (Date.now() >= docDeadline) {
        if (moved() && newDocs === 0) throw kept();
        return { note: await noteNow(tok) ?? `the DOM was still changing after ${Math.round(cap / 1e3)}s${newDocs ? " on the document a navigation loaded" : " (no navigation)"} \u2014 measured anyway`, token: tok };
      }
    }
  }
}
var STEP_WAIT_CAP_MS = 5e3;
var MAX_WALK = 5e3;
var isTextTag = (t) => isJsonObject(t) && typeof t.nodeId === "string" && typeof t.path === "string" && (t.run === void 0 || typeof t.run === "number") && (t.box === void 0 || typeof t.box === "number");
async function oneVisible(page, sel, wait, name, atLeastOne = false) {
  const deadline = Date.now() + wait;
  let last = { visible: 0, all: 0 };
  for (; ; ) {
    try {
      const loc = page.locator(sel);
      const all = await loc.count();
      const vis = [];
      for (let i = 0; i < all; i++) if (await loc.nth(i).isVisible()) vis.push(i);
      const only = vis[0];
      if (only !== void 0 && (vis.length === 1 || atLeastOne)) return only;
      last = { visible: vis.length, all };
    } catch (e) {
      const kind = errorKind(e, page);
      if (kind === "gone") throw gone(e);
      if (kind === "other") throw new StepError(`${name}: ${firstLine(e)}`);
    }
    if (Date.now() >= deadline) {
      throw new StepError(`${name} matched ${last.visible} visible element(s)${last.all !== last.visible ? ` (${last.all} in the document)` : ""} after ${Math.round(wait / 1e3)}s \u2014 ${atLeastOne ? "a waitFor needs at least one" : "a click needs exactly one"}`);
    }
    await sleep8(POLL_MS4);
  }
}
function linkHref(el) {
  const a = el.closest("a[href], area[href]");
  if (a === null || typeof a.href !== "string" || a.hasAttribute("download")) return null;
  const own = typeof a.target === "string" ? a.target : "";
  const base = el.ownerDocument.querySelector("base[target]");
  const target = (own || (base ? base.getAttribute("target") || "" : "")).toLowerCase();
  if (target !== "" && target !== "_self" && target !== "_top" && target !== "_parent") return null;
  return a.href;
}
async function ownGoto(page, log, url, timeout) {
  let committed = false;
  const onResponse = (r) => {
    try {
      const st = r.status();
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame() && (st < 300 || st >= 400)) committed = true;
    } catch {
    }
  };
  let newest = null;
  let before = false;
  const onRequest = (r) => {
    try {
      if (r.isNavigationRequest() && r.frame() === page.mainFrame() && r.redirectedFrom() === null) {
        newest = r;
        before = committed;
        committed = false;
      }
    } catch {
    }
  };
  const onFailed = (r) => {
    let root = r;
    for (let up = root.redirectedFrom(); up !== null; up = up.redirectedFrom()) root = up;
    if (root === newest && /net::ERR_ABORTED/.test(r.failure()?.errorText ?? "")) committed = before;
  };
  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onFailed);
  try {
    await page.goto(url, { waitUntil: "load", timeout });
  } catch (e) {
    if (errorKind(e, page) === "gone") throw gone(e);
    if (/interrupted by another navigation/i.test(errMsg(e))) return;
    if (!committed || pwErrorKind(e) !== "timeout") throw e;
    let state = "unknown";
    try {
      state = await page.evaluate("document.readyState");
    } catch {
    }
    const note = `the page had not finished loading when the goto gave up after ${Math.round(timeout / 1e3)}s (document.readyState "${String(state)}") \u2014 measured anyway`;
    const tok = await docTokenOrNull(page);
    if (tok !== null && tok !== "") log.loadTimedOut.set(tok, note);
    log.requested = false;
  } finally {
    page.off("response", onResponse);
    page.off("request", onRequest);
    page.off("requestfailed", onFailed);
  }
}
function loadFailureWhy(message) {
  const first = message.split("\n")[0] ?? "";
  if (/Download is starting/i.test(first)) return "the URL started a file download, not a page \u2014 point it at the page that renders the screen";
  if (/net::ERR_ABORTED/.test(first)) {
    return "the browser cancelled the navigation before any page arrived (net::ERR_ABORTED) \u2014 the URL answered with no document (e.g. 204 No Content) or the page stopped its own load; point it at the page that renders the screen";
  }
  return first;
}
async function runSteps(page, log, o) {
  const steps = o.steps || [];
  let origin = "";
  try {
    origin = new URL(o.url).origin;
  } catch {
  }
  for (const [i, s] of steps.entries()) {
    const name = describeStep(s, i);
    const wait = Math.min(o.timeout, STEP_WAIT_CAP_MS);
    if ("goto" in s) {
      let target;
      try {
        target = new URL(s.goto, o.url);
      } catch {
        throw new StepError(`${name} is not a path`);
      }
      if (target.origin !== origin) throw new StepError(`${name} leaves the origin ${origin} \u2014 a goto step is a same-origin path`);
      log.owner = { kind: "goto" };
      try {
        await ownGoto(page, log, target.href, o.timeout);
      } catch (e) {
        if (e instanceof BrowserGoneError) throw e;
        throw new StepError(`${name} could not load ${target.href}: ${loadFailureWhy(errMsg(e))}`);
      } finally {
        log.owner = null;
      }
      log.live = null;
    } else {
      const sel = "click" in s ? s.click : s.waitFor;
      const idx = await oneVisible(page, sel, wait, name, "waitFor" in s);
      if ("click" in s) {
        const loc = page.locator(sel).nth(idx);
        try {
          await loc.scrollIntoViewIfNeeded({ timeout: wait }).catch(() => void 0);
          const submits = await loc.evaluate(submitGuard, void 0, { timeout: wait });
          if (submits !== null) throw new StepError(`${name} would submit a form (${submits}) \u2014 a step must navigate, never submit`);
          const href = await loc.evaluate(linkHref, void 0, { timeout: wait });
          const refresh = href !== null && !href.includes("#") && docUrl(href) === docUrl(page.url());
          log.owner = { kind: refresh ? "reload" : "click" };
          log.live = name;
          try {
            await loc.click({ timeout: wait });
          } finally {
            log.owner = { kind: "click" };
          }
        } catch (e) {
          if (e instanceof StepError) throw e;
          const kind = errorKind(e, page);
          if (kind === "gone") throw gone(e);
          if (kind === "other") throw new StepError(`${name} could not be clicked: ${firstLine(e)}`);
        }
      }
    }
    await settle(page, log, void 0, o.timeout);
    if (log.lost !== null) throw new StepStateLostError(log.lost);
  }
}
async function reachPage(page, log, o) {
  const reached = await reachUrl(page, log, o);
  if (!o.tags) return reached;
  try {
    await revealPage(page, { scrollMs: Math.min(REVEAL_SCROLL_MS, o.timeout / 2), imageMs: () => REVEAL_IMAGE_MS, run: (step) => step });
    await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true");
  } catch (e) {
    if (errorKind(e, page) === "gone") throw gone(e);
    if (errorKind(e) === "navigated") throw new NavigatedError(firstLine(e));
    throw e;
  }
  return reached;
}
async function reachUrl(page, log, o) {
  log.owner = null;
  log.pendingOwned = false;
  log.live = null;
  log.lost = null;
  log.gotos++;
  try {
    await ownGoto(page, log, o.url, o.timeout);
  } catch (e) {
    if (e instanceof BrowserGoneError) throw e;
    throw new UnreachableError(`could not load ${o.url}: ${loadFailureWhy(errMsg(e))}`);
  }
  const steps = o.steps || [];
  if (!steps.length) return settle(page, log, o.gate, o.timeout);
  try {
    await settle(page, log, void 0, o.timeout);
    await runSteps(page, log, o);
    const last = await settle(page, log, o.gate, o.timeout);
    if (log.lost !== null) throw new StepStateLostError(log.lost);
    return { note: last.note, token: last.token };
  } finally {
    log.owner = null;
  }
}
var lostState = (url, live) => `the page reloaded (${docUrl(url)} again, not a navigation) after ${live} had changed it in place \u2014 the steps' state is gone`;
function attachNavLog(page) {
  const log = { events: [], navs: 0, gotos: 0, t0: Date.now(), owner: null, pendingOwned: false, live: null, lost: null, loadTimedOut: /* @__PURE__ */ new Map(), requested: false, docLoads: 0 };
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) log.events.push({ type: "framenavigated", url: f.url(), at: Date.now() - log.t0 });
  });
  page.on("request", (r) => {
    try {
      if (!r.isNavigationRequest() || r.frame() !== page.mainFrame() || r.redirectedFrom() !== null) return;
      const o = log.owner;
      log.requested = true;
      log.pendingOwned = o !== null && (o.kind !== "click" || isNavigationAway(r.url(), page.url()));
    } catch {
    }
  });
  page.on("load", () => {
    log.navs++;
    const url = page.url();
    const fresh = log.requested;
    log.requested = false;
    if (fresh) log.docLoads++;
    if (log.pendingOwned) log.gotos++;
    else if (fresh && log.live !== null && log.lost === null) log.lost = lostState(url, log.live);
    log.events.push({ type: "load", url, at: Date.now() - log.t0 });
    log.pendingOwned = false;
    if (fresh) log.live = null;
  });
  return log;
}
function asShown(node, c, frameX, asHint) {
  const s = node.styles, um = node.unmeasured ?? {};
  if (!s) return;
  const set = (k, v, why2) => {
    Object.assign(s, { [k]: v ?? null });
    if (v === null || v === void 0) um[k] = why2;
    else delete um[k];
  };
  node.textFrom = c.tag;
  const why = c.why ?? "the control shows no words";
  if (c.shows === null) set("text", null, why);
  else if (c.tag === "textarea") set("text", c.shows.trimEnd(), why);
  else if (c.tag === "input") set("text", c.shows.trim(), why);
  else set("text", normText(c.shows), why);
  const b = c.box, x = (v) => Math.round((v - frameX) * 100) / 100;
  set("textBox", b ? { x: x(b.x), w: b.w, ink: { x: x(b.ink.x), w: b.ink.w }, ...b.slack ? { slack: b.slack } : {} } : null, c.boxWhy ?? why);
  if (c.placeholder) {
    const p2 = c.placeholder, rgb = /^rgba?\(([^,]+),([^,]+),([^,)]+)(?:,([^)]+))?\)$/.exec(typeof s.placeholderColor === "string" ? s.placeholderColor : "");
    const faded = rgb && p2.opacity < 1 ? `rgba(${rgb[1]},${rgb[2]},${rgb[3]}, ${Math.round(Number(rgb[4] ?? 1) * p2.opacity * 1e3) / 1e3})` : s.placeholderColor;
    set("color", faded, um.placeholderColor ?? "no computed ::placeholder colour");
  } else if (c.label) set("color", c.label.color, "no computed colour");
  const p = c.placeholder ?? c.label;
  if (p) {
    set("fontFamily", p.fontFamily || null, "no computed font-family");
    set("fontSize", parseFloat(p.fontSize) || null, "no computed font size");
    set("fontWeight", parseFloat(p.fontWeight) || null, "no computed font weight");
    set("letterSpacing", parseFloat(p.letterSpacing) || 0, "");
    if (p.textTransform) s.textTransform = p.textTransform;
  }
  if (asHint) {
    set("placeholderText", s.text, why);
    set("placeholderColor", s.color, um.color ?? why);
  }
  if (Object.keys(um).length) node.unmeasured = um;
  else delete node.unmeasured;
}
function foreignTags(tagged, expectedIds, frameIds) {
  const n = /* @__PURE__ */ new Map();
  for (const c of tagged) {
    if (c.dt === null || expectedIds.has(c.dt) || frameIds.has(c.dt) || !(c.flags.box && c.flags.visible && !c.flags.inClosedDialog)) continue;
    n.set(c.dt, (n.get(c.dt) || 0) + 1);
  }
  const ids = [...n.keys()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0).slice(0, 50).map((id) => ({ id, elements: n.get(id) ?? 0 }));
  return { count: n.size, ids };
}
var docToken = async (page) => {
  const v = await page.evaluate("window.__dtProbeDoc || ''");
  return String(v);
};
var ASSET_READ_MS = 5e3;
var PAINTED_MAX = 2e3;
var paintedImages = /* @__PURE__ */ new WeakMap();
function watchImages(page) {
  const seen = /* @__PURE__ */ new Map();
  paintedImages.set(page, seen);
  page.on("response", (res) => {
    try {
      if (res.request().resourceType() !== "image") return;
      for (let r = res.request(); r; r = r.redirectedFrom()) {
        seen.delete(r.url());
        seen.set(r.url(), res);
      }
      for (const k of seen.keys()) {
        if (seen.size <= PAINTED_MAX) break;
        seen.delete(k);
      }
    } catch {
    }
  });
  return seen;
}
async function paintedBytes(page, url) {
  const res = paintedImages.get(page)?.get(url);
  if (!res) throw new Error("the browser's own response for it was not kept (served from its memory cache, or loaded before the probe watched)");
  if (!res.ok()) throw new Error(`HTTP ${res.status()}`);
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`its bytes were not read within ${ASSET_READ_MS} ms`)), ASSET_READ_MS);
  });
  try {
    return await Promise.race([res.body(), late]);
  } finally {
    clearTimeout(timer);
  }
}
async function pass(page, log, o) {
  const exp = o.expectation;
  const hiddenIds = new Set(exp.hidden && exp.hidden.ids || []);
  const specs = (exp.nodes || []).filter((s) => !hiddenIds.has(s.nodeId));
  const frameRows = (exp.frames && exp.frames.length ? exp.frames : [exp.frame || {}]).filter((f) => typeof f.nodeId === "string");
  const frameIn = frameRows.map((f) => ({ nodeId: String(f.nodeId), w: typeof f.w === "number" ? f.w : null, h: typeof f.h === "number" ? f.h : null }));
  const bare = wrappersOf(exp).filter((w) => !hiddenIds.has(w.nodeId) && w.drawnState === void 0);
  const reached = await reachPage(page, log, o);
  const settleNote = reached.note;
  try {
    const token = reached.token ?? await docToken(page);
    const navsAtReach = log.docLoads;
    const reachedUrl = page.url();
    const texts = [...new Set(specs.map(specText).filter((t) => t !== null).map((t) => t.text))];
    const collect = async () => {
      const c = await page.evaluate(collectCandidates, { frames: frameIn, texts, positions: [], ...o.tags ? { pathTags: o.tags.list } : {} });
      return o.emulate.mobile ? { ...c, viewport: { ...c.viewport, ...await page.evaluate(layoutViewport) } } : c;
    };
    let collected = await collect();
    const waited = [...specs, ...bare.map((w) => ({ nodeId: w.nodeId, type: "GROUP" }))];
    const unshown = notShowing(waited, collected.tagged).length;
    if (unshown) {
      let left = unshown;
      const appear = async () => {
        for (const until = Date.now() + APPEAR_MS; left && Date.now() < until; ) {
          await sleep8(APPEAR_POLL_MS);
          collected = await collect();
          left = notShowing(waited, collected.tagged).length;
        }
      };
      await appear();
      if (left) {
        await page.evaluate(scrollThrough, { capMs: SCROLL_CAP_MS });
        await appear();
      }
      if (left < unshown) {
        await sleep8(QUIET_MS2);
        collected = await collect();
      }
    }
    if (o.tags && collected.pathTags) o.tags.result = { found: collected.pathTags.found, missing: collected.pathTags.missing };
    const domTagged = collected.pathTags ? collected.pathTags.domTagged : collected.tagged;
    const frames = /* @__PURE__ */ new Map();
    frameIn.forEach((f, i) => {
      const tagged = collected.tagged.filter((c) => c.dt === f.nodeId);
      const fr = resolveFrame(f, tagged, (collected.frames[f.nodeId] || { sized: [] }).sized, collected.viewport, i === 0);
      const canvasRoot = o.tags && o.tags.document && collected.pathTags && fr && fr.via === "tag" && tagged.some((c) => c.mapped && c.tag === "html" && c.path === fr.path);
      frames.set(f.nodeId, canvasRoot && fr && collected.pathTags ? { ...fr, rect: { x: 0, y: 0, w: collected.pathTags.canvas.w, h: collected.pathTags.canvas.h } } : fr);
    });
    const expectedIds = /* @__PURE__ */ new Set([...specs.map((s) => s.nodeId), ...(exp.instances || []).map((i) => i.nodeId), ...hiddenIds]);
    const pool = buildPool(collected, specs, expectedIds, frames, frameIn[0]?.nodeId ?? null);
    if (o.position) {
      const boxes = positionBoxes(specs.filter((s) => !(pool.byTag.get(s.nodeId) || []).length), pool);
      if (boxes.length) {
        const more = await page.evaluate(collectCandidates, { frames: [], texts: [], positions: boxes, ...o.tags ? { pathTags: o.tags.list } : {} });
        pool.collect = { ...pool.collect, positions: more.positions };
      }
    }
    const lost = new Map((o.tags?.result?.missing ?? []).map((t) => [t.nodeId, t.path]));
    const matches = specs.map((spec) => {
      const gone2 = lost.get(spec.nodeId);
      return { spec, m: gone2 !== void 0 ? { nodeId: spec.nodeId, why: `the capture's page map pairs it with ${gone2}, which names no element on the page now \u2014 capture the page again` } : chooseMatch(spec, pool, { position: o.position }) };
    });
    const shown = new Map((o.tags ? await controlsOf(page.context(), page, o.tags.list) : []).map((c) => [c.nodeId, c]));
    const controlOf = /* @__PURE__ */ new Map(), textsIn = /* @__PURE__ */ new Map();
    if (shown.size) {
      const insideOf = (spec) => [...spec.ancestorIds ?? [], spec.frameId ?? frameIn[0]?.nodeId ?? ""].find((id) => id !== spec.nodeId && shown.has(id));
      for (const { spec } of matches) {
        const layer = spec.type === "TEXT" ? insideOf(spec) : void 0;
        if (layer !== void 0) textsIn.set(layer, [...textsIn.get(layer) ?? [], spec.nodeId]);
      }
      for (const x of matches) {
        if (x.spec.type !== "TEXT") continue;
        const own = shown.get(x.spec.nodeId), layer = insideOf(x.spec) ?? "", of = own ?? (textsIn.get(layer)?.length === 1 ? shown.get(layer) : void 0);
        if (!of) continue;
        if (!own) {
          const path18 = o.tags?.list.find((t) => t.nodeId === layer)?.path, cand = pool.byTag.get(layer)?.find((c) => c.path === path18);
          if (path18 === void 0 || !cand || !cand.flags.box || !cand.flags.visible || cand.flags.inClosedDialog) continue;
          x.m = { nodeId: x.spec.nodeId, matchedBy: "tag", selector: path18, selectorCount: 1, path: path18, cand, sharesWith: layer, textOf: true };
        }
        if (isMatch(x.m)) controlOf.set(x.spec.nodeId, of);
      }
    }
    const walked = o.tags ? await page.evaluate(walkCapture, { root: o.tags.root ?? null, maxElements: MAX_WALK, identity: !!o.tags.components, components: o.tags.components ?? [], measure: true }) : null;
    const texted = new Map((o.tags?.texts ?? []).map((t) => [t.nodeId, t])), runOf = /* @__PURE__ */ new Map(), boxOf = /* @__PURE__ */ new Map();
    if (texted.size) {
      const runs = runsByPath(walked?.root ?? null), boxes = boxesByPath(walked?.root ?? null);
      const there = new Set(await page.evaluate(pathsFound, [...new Set([...texted.values()].map((t) => t.path))]));
      for (const x of matches) {
        const t = texted.get(x.spec.nodeId);
        if (!t || controlOf.has(x.spec.nodeId)) continue;
        const run = t.run === void 0 ? void 0 : runs.get(t.path)?.[t.run];
        if (!there.has(t.path)) {
          x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with the words of ${t.path}, which names no element on the page now \u2014 capture the page again` };
          continue;
        }
        if (t.box !== void 0) {
          const b = boxes.get(t.path)?.[t.box];
          if (!b) {
            x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with the box ${t.path} draws behind its words on line ${t.box + 1} of them, and it draws none there now \u2014 capture the page again` };
            continue;
          }
          x.m = { nodeId: t.nodeId, matchedBy: "tag", selector: t.path, selectorCount: 1, path: t.path, cand: [...pool.byTag.values()].flat().find((c) => c.path === t.path) ?? null, textOf: true };
          boxOf.set(t.nodeId, b);
          continue;
        }
        if (t.run !== void 0 && !run) {
          x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with text ${t.run + 1} of ${t.path}, which has only ${runs.get(t.path)?.length ?? 0} beside its boxes now \u2014 capture the page again` };
          continue;
        }
        if (x.spec.type !== "TEXT" && x.spec.type !== "INSTANCE" && !run?.letter) {
          x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with the box of a first letter of ${t.path}, which floats in none now \u2014 capture the page again` };
          continue;
        }
        const at = run ? runOwner(t, run) : t.path, cand = [...pool.byTag.values()].flat().find((c) => c.path === at) ?? null;
        x.m = { nodeId: t.nodeId, matchedBy: "tag", selector: at, selectorCount: 1, path: at, cand, textOf: true, ...cand && cand.dt !== null && cand.dt !== t.nodeId ? { sharesWith: cand.dt } : {} };
        if (run) runOf.set(t.nodeId, run);
      }
    }
    const claimed = claimOnce(matches.map(({ m }) => m));
    matches.forEach((x, i) => {
      const c = claimed[i];
      if (c) x.m = c;
    });
    const indentOf = (spec) => {
      if (spec.type !== "TEXT" || typeof spec.text !== "string" || !/^[^\S\r\n]+\S/m.test(spec.text)) return {};
      const first = /^\s/.test(spec.text);
      if (first && spec.positionFrom === "box" || spec.width !== void 0 && !spec.widthFrom) return { indentSpec: "box" };
      return first || spec.align !== void 0 && spec.align !== "left" && spec.positionFrom === "renderBox" && spec.widthFrom === "renderBox" ? { indentSpec: "ink" } : {};
    };
    const tailOf = (spec) => spec.type === "TEXT" && typeof spec.text === "string" && spec.width !== void 0 && !spec.widthFrom && /[^\S \r\n] *$/m.test(spec.text) ? { tailSpec: "box" } : {};
    const item = (spec, m) => ({
      nodeId: spec.nodeId,
      path: m.path,
      isText: spec.type === "TEXT",
      isPaint: isPaintSpec(spec),
      isPlaceholder: controlOf.has(spec.nodeId) ? controlOf.get(spec.nodeId)?.placeholder !== void 0 : spec.placeholder === true,
      sharesWith: m.sharesWith ?? null,
      ...typeof spec.backgroundColor === "string" || spec.bare?.background ? { backgroundSpec: true } : {},
      ...ifDefined("firstPart", spec.runs?.find((r) => r.text.trim() !== "")?.text),
      ...spec.assetIdentity ? { assetSpec: true } : {},
      ...spec.borderWidths ? { sidesSpec: spec.borderWidths } : {},
      ...spec.paintUnder !== void 0 ? { layersSpec: true } : {},
      ...spec.positionFrom === "renderBox" || spec.widthFrom || typeof spec.inkWidth === "number" && !spec.inkLined ? { inkSpec: true } : {},
      ...spec.type === "TEXT" && typeof spec.text === "string" ? { words: spec.text } : {},
      ...o.tags && spec.type !== "TEXT" && spec.type !== "INSTANCE" && m.textOf ? { element: true } : {},
      ...o.tags && spec.type === "TEXT" && m.matchedBy === "tag" && !controlOf.has(spec.nodeId) && (m.textOf || m.cand?.dt === spec.nodeId) ? runOf.has(spec.nodeId) ? { element: true } : { whole: true } : {},
      ...indentOf(spec),
      ...tailOf(spec)
    });
    const frameOf = (spec) => frames.get(spec.frameId ?? frameIn[0]?.nodeId ?? "");
    const frameRectOf = (spec) => {
      const f = frameOf(spec);
      return f ? f.rect : { x: 0, y: 0, w: o.viewport.w, h: o.viewport.h };
    };
    const measureIn = (spec, items) => ({ frameRect: frameRectOf(spec), framePath: frameOf(spec)?.path ?? null, keys: STYLE_KEYS, items, ...o.tags ? o.tags.document ? { canvas: true } : { behind: true } : {}, ...o.tags ? { mapped: o.tags.list } : {} });
    const nodes = /* @__PURE__ */ new Map();
    const found = matches.flatMap(({ m }) => isMatch(m) ? [m] : []);
    const ownParts = /* @__PURE__ */ new Map();
    const runParts = [];
    const byFrame = /* @__PURE__ */ new Map();
    for (const { spec, m } of matches) if (isMatch(m)) {
      const k = spec.frameId ?? "";
      byFrame.set(k, [...byFrame.get(k) || [], { spec, m }]);
    }
    for (const group of byFrame.values()) {
      const first = group[0];
      if (!first) continue;
      const raw = await page.evaluate(measureElements, measureIn(first.spec, group.map(({ spec, m }) => item(spec, m))));
      group.forEach(({ spec, m }, i) => {
        const r = raw[i];
        if (!r) return;
        const node = shapeNode(spec, m, r, STYLE_KEYS), mine = node.styles?.ownPart;
        if (mine) {
          ownParts.set(spec.nodeId, mine);
          delete node.styles?.ownPart;
        }
        const control = controlOf.get(spec.nodeId);
        if (control) asShown(node, control, frameRectOf(spec).x, spec.placeholder === true);
        const run = runOf.get(spec.nodeId), own = node.styles?.parts?.[0];
        const box = boxOf.get(spec.nodeId);
        if (box) asInlineBox(node, box, frameRectOf(spec));
        else if (run?.letter && spec.type !== "TEXT") asLetterBox(node, run.letter, frameRectOf(spec));
        else if (run && own) {
          const parts = partsOf(run, own);
          if (node.styles && !run.marker) Object.assign(node.styles, spacingOf(run, own));
          runParts.push({ node, run, parts, frame: frameRectOf(spec) });
        }
        if (node.styles) nameEdges(node.styles, found);
        nodes.set(spec.nodeId, node);
      });
    }
    for (const { nodeId, ends } of o.tags?.list ?? []) {
      const pad = ends ? nodes.get(nodeId)?.styles?.padding : void 0;
      if (ends && Array.isArray(pad) && typeof pad[1] === "number" && typeof pad[3] === "number") {
        pad[1] = Math.round((pad[1] + ends[1]) * 100) / 100;
        pad[3] = Math.round((pad[3] + ends[0]) * 100) / 100;
      }
    }
    if (!o.tags) await readLines(page, matches.flatMap(({ spec, m }) => isMatch(m) ? [{ spec, path: m.path, styles: nodes.get(spec.nodeId)?.styles, frame: frameRectOf(spec) }] : []));
    const tops = mixedTops(walked?.root ?? null), drawnTexts = textsByPath(walked?.root ?? null);
    for (const { spec, m } of matches) {
      const tb = nodes.get(spec.nodeId)?.styles?.textBox, y = isMatch(m) && !runOf.has(spec.nodeId) ? tops.get(m.path) : void 0;
      if (tb && y !== void 0 && spec.type === "TEXT") tb.y = Math.round((y - frameRectOf(spec).y) * 100) / 100;
      const node = nodes.get(spec.nodeId), whole = node && isMatch(m) && spec.type === "TEXT" && !runOf.has(spec.nodeId) && !controlOf.has(spec.nodeId) ? drawnTexts.get(m.path) : void 0;
      if (node && whole && isMatch(m)) asDrawnText(node, whole, m.path, frameRectOf(spec), ownParts.get(spec.nodeId));
    }
    if (walked && o.tags?.paints) {
      const elements = elsByPath(walked.root), tagged = new Map((o.tags?.list ?? []).map((t) => [t.nodeId, t])), own = new Set((o.tags?.list ?? []).map((t) => t.nodeId));
      for (const { spec, m } of matches) {
        const node = nodes.get(spec.nodeId);
        if (!node?.styles || !isMatch(m)) continue;
        if (spec.type === "TEXT") putShade(node.styles, runOf.get(spec.nodeId), elements.get(m.path));
        else if (own.has(spec.nodeId) && !boxOf.has(spec.nodeId) && !runOf.has(spec.nodeId)) putPaints(node, walked, m.path, elements.get(m.path), { shot: tagged.get(spec.nodeId)?.shot === true, fit: tagged.get(spec.nodeId)?.fit === true });
      }
    }
    const edges = runParts.map((r) => edgeLetters(r.run, r.parts)), bearings = edges.length ? await page.evaluate(sideBearings, edges.flatMap((e) => e ?? [])) : [];
    let letter = 0;
    runParts.forEach((r, i) => {
      const a = edges[i] ? bearings[letter++] : void 0, z = edges[i] ? bearings[letter++] : void 0;
      asRun(r.node, r.run, r.parts, a && z ? { start: a.start, end: z.end } : void 0, r.frame);
    });
    const wrapperItems = bare.flatMap((w) => {
      const hits = collected.tagged.filter((c) => c.dt === w.nodeId && c.flags.box && c.flags.visible && !c.flags.inClosedDialog);
      const p = hits.length ? hits.length === 1 ? hits[0]?.path : void 0 : frames.get(w.nodeId)?.path;
      return p === void 0 ? [] : [{ nodeId: w.nodeId, path: p }];
    });
    const fadeItem = (spec, m) => ({ nodeId: spec.nodeId, path: m.path, ...spec.type === "TEXT" && spec.placeholder !== true && !o.tags ? { inner: true } : {}, ...m.sharesWith !== void 0 ? { sharesWith: m.sharesWith } : {} });
    const matched = matches.flatMap(({ spec, m }) => isMatch(m) ? [{ spec, m }] : []);
    const marks = [...matched.filter(({ m }) => m.sharesWith === void 0).map(({ m }) => ({ nodeId: m.nodeId, path: m.path })), ...wrapperItems];
    const paints2 = new Set(bare.filter((w) => w.paints).map((w) => w.nodeId)), stateMarks = marks.filter((x) => paints2.has(x.nodeId) || !wrapperItems.some((w) => w.nodeId === x.nodeId));
    const fadesOf = (items, around = marks) => items.length ? page.evaluate(readFades, { items, marks: around, ...o.tags ? { mapped: o.tags.list } : {} }) : Promise.resolve([]);
    const fadesRead = await fadesOf([...matched.map(({ spec, m }) => fadeItem(spec, m)), ...wrapperItems]);
    matched.forEach(({ spec }, i) => {
      const st = nodes.get(spec.nodeId)?.styles, f = fadesRead[i];
      if (st && f) st.fades = f.fades;
    });
    const wrappers = wrapperItems.flatMap((w, i) => {
      const f = fadesRead[matched.length + i];
      return f ? [{ nodeId: w.nodeId, path: w.path, ...f }] : [];
    });
    const stateNotes = /* @__PURE__ */ new Set();
    for (const { spec, m } of matches) {
      const node = nodes.get(spec.nodeId);
      const state = spec.drawnState;
      if (!node || !isMatch(m) || state !== "hover" && state !== "focus") continue;
      if (state === "hover" && o.emulate.mobile) {
        node.note = `${node.note ? `${node.note}; ` : ""}hover state not measured: a touch device has no hover`;
        continue;
      }
      const own = m.hoverVia ?? hoverTarget(m.cand, pool.byTag) ?? m.path;
      let focusPath = null;
      try {
        if (state === "hover") {
          await page.mouse.move(0, 0);
          const via = await hoverDrawnState(page, spec, m, own, pool.byTag);
          if (via.note !== null) node.note = node.note ? `${node.note}; ${via.note}` : via.note;
          if (via.hovered === null) continue;
          if (via.hovered !== m.path) node.hoverVia = via.hovered;
          if (via.rawPointer) node.hoverBy = "raw-pointer";
        } else {
          const oh = ownerHover(spec, m, pool.byTag);
          if (oh.kind === "owner") {
            for (const c of [oh, ...oh.next]) if ((focusPath = await page.evaluate(focusableWithin, c.path)) !== null) break;
          }
          if (oh.kind === "none" && spec.drawnStateFrom !== void 0 && spec.drawnStateFrom !== spec.nodeId) focusPath = await page.evaluate(focusableWithin, m.path);
          focusPath ??= await page.evaluate(focusablePath, m.path);
          if (focusPath === null) {
            node.note = "focus state not measured: the element is not focusable (nor is any ancestor)";
            continue;
          }
          await byPath(page, focusPath).first().focus({ timeout: 2e3 });
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Tab");
          let info = await page.evaluate(focusInfo, focusPath);
          node.focusVia = "keyboard";
          if (!info.focused) {
            await byPath(page, focusPath).first().focus({ timeout: 2e3 });
            info = await page.evaluate(focusInfo, focusPath);
            node.focusVia = "programmatic";
            stateNotes.add("a focus state was measured after a programmatic focus(), which Chromium may not match to :focus-visible");
          }
          if (!info.focused) {
            delete node.focusVia;
            node.note = "focus state not measured: the element would not take focus";
            continue;
          }
        }
        await raf2(page);
        const [r] = await page.evaluate(measureElements, measureIn(spec, [item(spec, m)]));
        if (r) {
          const shaped = shapeNode(spec, m, r, STYLE_KEYS);
          if (shaped.styles) nameEdges(shaped.styles, found);
          const [f] = await fadesOf([fadeItem(spec, m)], stateMarks);
          if (shaped.styles && f) shaped.styles.fades = f.fades;
          if (shaped.styles && !o.tags && spec.type === "TEXT") {
            await Promise.race([page.evaluate("document.fonts.ready.then(() => true)"), sleep8(APPEAR_MS, void 0, { ref: false })]);
            await readFontsDrawn(page, [{ spec, path: m.path, styles: shaped.styles }]);
            await readLines(page, [{ spec, path: m.path, styles: shaped.styles, frame: frameRectOf(spec) }], true);
          }
          node.states = { [state]: { styles: shaped.styles || {}, ...shaped.unmeasured ? { unmeasured: shaped.unmeasured } : {} } };
        }
      } catch (e) {
        if (errorKind(e, page) !== "other") throw e;
        node.note = `${state} state not measured: ${firstLine(e)}`;
      } finally {
        if (state === "hover") await page.mouse.move(0, 0).catch(() => void 0);
        else if (focusPath !== null) await byPath(page, focusPath).first().blur({ timeout: 2e3 }).catch(() => void 0);
      }
    }
    if (matches.some(({ spec }) => spec.drawnState === "hover")) await raf2(page);
    if (o.tags) {
      const texts2 = matches.flatMap(({ spec, m }) => {
        const node = nodes.get(spec.nodeId);
        return spec.type === "TEXT" && isMatch(m) && node && node.styles && typeof node.styles.fontFamily === "string" ? [{ node, path: m.path }] : [];
      });
      const partsOf2 = texts2.flatMap((t) => t.node.styles?.parts ?? []), own = await ownFamilies(page.context(), page, new Map(partsOf2.flatMap((p) => p.path !== void 0 ? [[p.path, { paths: [p.path], words: true }]] : [])));
      const around = await renderedFamilies(page.context(), page, [...new Set(partsOf2.flatMap((p) => p.path !== void 0 && !own.has(p.path) ? [p.path] : []))]);
      const drawn = await renderedFamilies(page.context(), page, [...new Set(texts2.filter((t) => !t.node.styles?.parts).map((t) => t.path))]);
      const markerParts = new Set(runParts.flatMap((r) => r.run.marker ? r.parts : []));
      const markers = await markerFamilies(page.context(), page, partsOf2.flatMap((p) => markerParts.has(p) && p.path !== void 0 && !own.has(p.path) && !around.has(p.path) ? [p.path] : []));
      const controls2 = [...controlOf.values()].flatMap((c) => c.drawnWith !== void 0 ? [c.drawnWith] : []);
      const faces = [...own.values(), ...around.values(), ...drawn.values(), ...markers.values()].map((d) => d.family).concat(controls2).some((f) => standInOf(f) !== null) ? await ownFaces(page) : /* @__PURE__ */ new Set();
      const pairs = /* @__PURE__ */ new Set();
      const standIn = (d, stack) => {
        const pick = genericPick(d, stack, faces);
        if (pick && "standIn" in pick) pairs.add(`${pick.standIn} for ${pick.drawn}`);
        return pick && "standIn" in pick ? pick.standIn : null;
      };
      let stoodIn = 0;
      const inStandIn = /* @__PURE__ */ new Set();
      for (const p of partsOf2) {
        const d = p.path !== void 0 ? own.get(p.path) ?? around.get(p.path) ?? (markerParts.has(p) ? markers.get(p.path) : void 0) : void 0, face = d && faceStyle(d.face);
        if (!d || !face) continue;
        const as = standIn(d, p.family ?? ""), weight = (w) => as === null ? w : standInWeight(w);
        Object.assign(p, { family: as ?? d.family, ...p.ruled ? as !== null && p.weight !== void 0 ? { weight: weight(p.weight) } : {} : { weight: weight(drawnWeight(face.weight, p.weight ?? 400)), italic: p.italic === true || face.italic } });
        if (as !== null) {
          stoodIn++;
          inStandIn.add(p);
        }
      }
      let swapped = 0;
      for (const t of texts2) {
        const first = t.node.styles?.parts?.[0];
        if (first && t.node.styles) {
          if (normFamily(first.family) !== normFamily(t.node.styles.fontFamily)) {
            t.node.styles.fontFamily = first.family ?? null;
            swapped++;
          }
          if (first.weight !== void 0) t.node.styles.fontWeight = first.weight;
          if (inStandIn.has(first)) inStandIn.add(t);
          continue;
        }
        const control = controlOf.get(t.node.nodeId), d = control?.drawnWith !== void 0 ? { family: control.drawnWith, face: "" } : drawn.get(t.path);
        if (!d || !t.node.styles) continue;
        const as = standIn(d, control?.placeholder?.fontFamily ?? control?.label?.fontFamily ?? String(t.node.styles.fontFamily ?? ""));
        if (as !== null) {
          stoodIn++;
          inStandIn.add(t);
          if (typeof t.node.styles.fontWeight === "number") t.node.styles.fontWeight = standInWeight(t.node.styles.fontWeight);
        }
        if (normFamily(as ?? d.family) !== normFamily(t.node.styles.fontFamily)) {
          t.node.styles.fontFamily = as ?? d.family;
          swapped++;
        }
      }
      const unset = texts2.filter((t) => inStandIn.has(t) && t.node.styles && t.node.styles.lineHeight === null && t.node.unmeasured?.lineHeight !== void 0);
      const highs = unset.length ? await page.evaluate(normalLines, unset.map((t) => ({ path: t.path, hint: controlOf.get(t.node.nodeId)?.placeholder !== void 0 }))).catch(() => []) : [];
      unset.forEach((t, i) => {
        const high = highs[i];
        if (typeof high !== "number" || !t.node.styles || !t.node.unmeasured) return;
        t.node.styles.lineHeight = Math.round(high * 100) / 100;
        delete t.node.unmeasured.lineHeight;
        if (!Object.keys(t.node.unmeasured).length) delete t.node.unmeasured;
      });
      if (stoodIn) stateNotes.add(`--tags: ${stoodIn} text(s) ask for a generic font family only and are drawn in a font Figma does not offer: compared as the stand-in the capture wrote them in (${[...pairs].join(", ")}: the same letter widths, lighter strokes), which the capture counts as approximated \u2014 its look is not compared`);
      if (swapped) stateNotes.add(`--tags: ${swapped} text(s) measured by the font Chromium drew them with (CSS.getPlatformFontsForNode), not the CSS family it lacks \u2014 as the capture wrote them`);
    } else await readFontsDrawn(page, matches.flatMap(({ spec, m }) => {
      const st = nodes.get(spec.nodeId)?.styles;
      return st && isMatch(m) ? [{ spec, path: m.path, styles: st }] : [];
    }));
    await identifyAssets(nodes.values(), (url) => paintedBytes(page, url));
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    const { compatMode, ...overflow } = await page.evaluate(readPageOverflow, null);
    const pageOverflow = { ...overflow, ...o.emulate.mobile ? { viewport: await page.evaluate(layoutViewport) } : {}, compatMode };
    const hidden = await page.evaluate(hiddenValues);
    const tokenNow = await docToken(page);
    if (tokenNow !== token || token === "" && log.docLoads !== navsAtReach) throw new NavigatedError("the page loaded a new document during measurement");
    if (compatMode !== "CSS1Compat") stateNotes.add(`the page renders in quirks mode (document.compatMode ${compatMode}: no <!doctype html>) \u2014 its layout and page overflow measure differently from a standards-mode build`);
    const components = [];
    for (const i of exp.instances || []) {
      if (hiddenIds.has(i.nodeId)) continue;
      const own = specs.find((s) => s.nodeId === i.nodeId);
      if ((pool.byTag.get(i.nodeId) || []).some((c) => c.flags.box && c.flags.visible && (own === void 0 || c.flags.inClosedDialog || shows(c, own)))) components.push({ nodeId: i.nodeId, ...i.setName !== void 0 ? { setName: i.setName } : {} });
    }
    const controls = [...shown.values()].map((c) => ({ nodeId: c.nodeId, tag: c.tag, shows: c.shows, ...c.why !== void 0 ? { why: c.why } : {}, ...c.picture ? { picture: true } : {}, ...c.arrow ? { arrow: true } : {}, texts: textsIn.get(c.nodeId) ?? [] }));
    const notes = [settleNote, ...[...frames.values()].map((f) => f?.note ?? null), ...stateNotes].filter((n) => typeof n === "string");
    return {
      nodes: specs.map((s) => nodes.get(s.nodeId)).filter((n) => n !== void 0),
      hidden,
      ...controls.length ? { controls } : {},
      ...walked ? { walk: walkCount(walked) } : {},
      notMeasured: matches.flatMap(({ m }) => isMatch(m) ? [] : [{ nodeId: m.nodeId, why: m.why }]),
      frames: [...frames.values()].filter((f) => f !== null),
      components,
      wrappers,
      png,
      notes,
      tagsNotInExpectation: foreignTags(domTagged, expectedIds, new Set(frameIn.map((f) => f.nodeId))),
      page: pageOverflow,
      url: reachedUrl,
      // the page's own tags: the behaviour units read the page's attributes (the page map's pairs are this pass's only)
      visibleTags: [...new Set(domTagged.flatMap((c) => c.dt !== null && c.flags.box && c.flags.visible && !c.flags.inClosedDialog ? [c.dt] : []))]
    };
  } catch (e) {
    if (e instanceof NavigatedError || e instanceof UnreachableError || e instanceof BrowserGoneError || e instanceof StepError) throw e;
    if (errorKind(e, page) === "gone") throw gone(e);
    if (errorKind(e) === "navigated") throw new NavigatedError(firstLine(e));
    throw e;
  }
}
async function readLines(page, items, state = false) {
  const frames = /* @__PURE__ */ new Map();
  for (const { spec, path: p, styles, frame } of items) {
    const words = spec.text ?? spec.placeholderText;
    if (styles && words !== void 0) frames.set(frame, [...frames.get(frame) ?? [], { item: { path: p, words, ...spec.align !== void 0 && styles.textBox ? { align: spec.align } : {}, ...spec.lineIndents ? { indents: spec.lineIndents } : {}, ...spec.placeholder === true ? { hint: true } : {}, ...spec.lineRoom !== void 0 ? { room: spec.lineRoom } : {}, ...spec.wideUnknown ? { odd: true } : {}, ...spec.truncates ? { cut: true } : {}, ...spec.runs ? { runs: true } : {}, ...spec.runs?.some((r) => r.lineHeight !== void 0) || spec.lineHeight !== void 0 && new Set(spec.runs?.map((r) => r.size)).size > 1 ? { heights: true } : {}, ...spec.clipped ? { clipped: spec.clipped } : {}, ...spec.lineHigh ? spec.lineHigh.includes(null) ? { auto: true } : {} : spec.lineHeight === void 0 ? { auto: true } : {} }, styles }]);
  }
  for (const [frame, list] of frames) {
    const read2 = await page.evaluate(measureTextLines, { items: list.map((l) => l.item), frame: { x: frame.x, y: frame.y } });
    for (const [i, l] of list.entries()) {
      const r = read2[i];
      if (r?.lines) l.styles.textLines = r.lines;
      if (r?.text !== void 0) l.styles.text = r.text;
      if (r?.wordSpacing) l.styles.wordSpacing = r.wordSpacing;
      if (r?.gaps) l.styles.wordGaps = r.gaps;
      if (r?.styled) l.styles.styledParts = r.styled;
      if (r?.rows) l.styles.styledRows = r.rows;
      if (r?.raised) l.styles.raisedParts = r.raised;
      else if (state) delete l.styles.raisedParts;
      if (r?.unseen || state) l.styles.unseen = r?.unseen ?? null;
    }
  }
}
async function readFontsDrawn(page, items) {
  const texts = items.flatMap(({ spec, path: p, styles }) => {
    if (spec.type !== "TEXT") return [];
    const main2 = spec.fontFamily !== void 0 && typeof styles.fontFamily === "string" && normFamily(styles.fontFamily) === normFamily(spec.fontFamily) ? spec.fontFamily : void 0;
    const later = [...new Map((spec.runs ?? []).flatMap((r) => r.family !== void 0 && normFamily(r.family) !== normFamily(spec.fontFamily) ? [[normFamily(r.family), r.family]] : [])).values()];
    return main2 !== void 0 || later.length ? [{ spec, main: main2, later, path: p, styles }] : [];
  });
  if (!texts.length) return;
  const drawn = await platformFonts(page.context(), page, [...new Set(texts.map((t) => t.path))]);
  const { faces, runs } = await page.evaluate(declaredFonts, texts.map((t) => t.path));
  const asked = new Set(texts.flatMap((t, i) => {
    const r = runs[i] ?? [];
    return r.length > 1 || [t.main, ...t.later].some((f) => f !== void 0 && besideSystemCut(f, drawn.get(t.path) ?? [])) ? r.map((x) => x.path) : [];
  }));
  const pieces = await ownFonts(page.context(), page, [...asked]);
  const read2 = texts.map((t, i) => (t.main === void 0 ? t.later : [t.main, ...t.later]).map((family) => {
    const own = (runs[i] ?? []).filter((r) => normFamily(r.family) === normFamily(family)), found = own.flatMap((r) => {
      const piece = pieces.get(r.path);
      return fontNotDrawn(family, faces, piece ?? drawn.get(t.path) ?? [], r.text, normWeight(r.weight), r.style, piece === void 0 && asked.has(r.path)) ?? [];
    });
    return { family, text: own.map((r) => r.text).join(" "), by: found.find((d) => d.why === "failed") ?? found.find((d) => !d.fine) ?? found[0] ?? null };
  }));
  const missing = [...new Set(read2.flat().flatMap((f) => f.by?.why === "missing" && !f.by.fine ? [f.family] : []))], here = new Set(missing.length ? await page.evaluate(installedFonts, missing) : []);
  const signed = [];
  for (const [i, t] of texts.entries()) {
    const judged = (read2[i] ?? []).map((f) => ({ want: f.family, drawn: f.by?.why === "missing" && !f.by.fine && here.has(f.family) ? onMachine(f.by, f.text) : f.by }));
    if (t.later.length) t.styles.partFonts = judged.slice(t.main === void 0 ? 0 : 1).flatMap((f) => f.drawn ? [{ want: f.want, drawn: f.drawn }] : []);
    if (t.main === void 0) continue;
    const by = judged[0]?.drawn ?? null;
    t.styles.fontDrawn = by;
    t.styles.otherFont = null;
    const families = by ? [] : signFonts(t.main, drawn.get(t.path) ?? [], (runs[i] ?? []).map((r) => r.text).join(" "));
    if (families.length && t.styles.textBox) signed.push({ spec: t.spec, path: t.path, styles: t.styles, stack: String(t.styles.fontFamily), families });
  }
  for (const [i, by] of (await signsOf(page, signed)).entries()) {
    const t = signed[i];
    if (t) t.styles.otherFont = by;
  }
}
async function hoverDrawnState(page, spec, m, own, byTag) {
  const oh = ownerHover(spec, m, byTag);
  let note = null;
  if (oh.kind === "untagged") note = `hovered the element itself: its drawn-hovered container ${oh.owner} has no visible tagged element (tag it with data-dt-node="${oh.owner}")`;
  if (oh.kind === "owner") {
    const tried = [];
    let covered = null;
    for (const c of [{ id: oh.id, path: oh.path }, ...oh.next]) {
      const loc = byPath(page, c.path).first();
      await loc.scrollIntoViewIfNeeded({ timeout: 2e3 }).catch(() => void 0);
      const position = await page.evaluate(freeHoverPoint, { owner: c.path, avoid: m.path });
      tried.push(c.id);
      if (position === null) continue;
      try {
        await loc.hover({ position, timeout: 1e3 });
        return { hovered: c.path, rawPointer: false, note: null };
      } catch (e) {
        if (errorKind(e, page) !== "other") throw e;
        covered ??= `the free point on ${c.id} was covered (${firstLine(e)})`;
        await page.mouse.move(0, 0);
      }
    }
    const on = `its drawn-hovered container ${tried[0]}${tried.length > 1 ? ` (nor on ${tried.slice(1).join(", ")})` : ""}`;
    note = covered !== null ? `hovered the element itself: no usable free point on ${on} \u2014 ${covered}` : `hovered the element itself: no free point on ${on}`;
  }
  const withNote = (n) => note !== null ? `${note}; ${n}` : n;
  let refused;
  try {
    await byPath(page, own).first().hover({ timeout: 2e3 });
    return { hovered: own, rawPointer: false, note };
  } catch (e) {
    if (errorKind(e, page) !== "other") throw e;
    refused = firstLine(e);
  }
  await page.mouse.move(0, 0);
  const at = await page.evaluate(rawHoverPoint, { path: own, at: null });
  if (at === null) throw new Error("the element is gone");
  if ("covered" in at) return { hovered: null, rawPointer: false, note: withNote(`hover state not measured: ${at.covered === null ? "no point of the element is in the viewport" : `covered by ${at.covered}`}`) };
  await page.mouse.move(at.x, at.y);
  await raf2(page);
  const still = await page.evaluate(rawHoverPoint, { path: own, at: { x: at.x, y: at.y } });
  if (still === null) throw new Error("the element is gone");
  if ("covered" in still) return { hovered: null, rawPointer: false, note: withNote(`hover state not measured: covered by ${still.covered ?? "nothing"} once hovered`) };
  return { hovered: own, rawPointer: true, note: withNote(`hovered with the raw pointer at (${at.x}, ${at.y}), where elementFromPoint is ${still.hit} (Playwright's hover: ${refused})`) };
}
function hoverTarget(c, byTag) {
  if (!c || c.flags.visible && !c.flags.zeroSize) return null;
  for (const a of c.taggedAncestors) {
    const hit = (byTag.get(a) || []).find((x) => x.flags.box && x.flags.visible && !x.flags.zeroSize);
    if (hit) return hit.path;
  }
  return null;
}
var BODY_WAIT_MS = 2e3;
var isRedirect = (status) => status >= 300 && status < 400;
async function bodiesRead(reads, served) {
  await Promise.race([Promise.allSettled(reads.map((r) => r.done)), sleep8(BODY_WAIT_MS, void 0, { ref: false })]);
  const missed = /* @__PURE__ */ new Map();
  for (const r of reads) {
    if (served.has(r.path) || r.state === "hashed" || r.state === "no body") continue;
    missed.set(r.path, r.state === "failed" ? "the request failed" : r.state === "cut short" ? "a load cut short by another navigation" : `not received within ${BODY_WAIT_MS / 1e3} s \u2014 a load cut short by another navigation`);
  }
  if (!missed.size) return null;
  const list = [...missed].slice(0, 5).map(([p, why]) => `${p} (${why})`).join(", ");
  return {
    note: `build identity: ${missed.size} same-origin response body(ies) not hashed \u2014 ${list}${missed.size > 5 ? ", \u2026" : ""}; measured.build.assetsSha256 leaves them out (build.unhashed)`,
    unhashed: missed.size
  };
}
async function runProbe(browser, o) {
  const context = await browser.newContext(contextOptions(o.viewport, 1, o.emulate));
  const page = await context.newPage();
  page.setDefaultTimeout(o.timeout);
  await page.addInitScript({ content: INIT_SCRIPT });
  let origin = "";
  try {
    origin = new URL(o.url).origin;
  } catch {
  }
  const served = /* @__PURE__ */ new Map();
  let bodies = [];
  let gen = 0, viteClient = false;
  page.on("response", (res) => {
    if (!BUILD_TYPES.has(res.request().resourceType())) return;
    let u;
    try {
      u = new URL(res.url());
    } catch {
      return;
    }
    if (u.origin !== origin) return;
    if (u.pathname === "/@vite/client") viteClient = true;
    const g = gen;
    const read2 = { path: u.pathname, state: "pending", done: Promise.resolve() };
    const body = res.body().then((b) => {
      if (g === gen) served.set(u.pathname, sha256Hex(b));
      read2.state = "hashed";
    }, () => {
      read2.state = isRedirect(res.status()) ? "no body" : "cut short";
    });
    const failed = res.finished().then((err) => {
      if (!err) return body;
      read2.state = "failed";
      return void 0;
    }, () => {
      read2.state = "failed";
    });
    read2.done = Promise.race([body, failed]);
    bodies.push(read2);
  });
  const log = attachNavLog(page);
  const painted = watchImages(page);
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && consoleErrors.length < 20) consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    if (consoleErrors.length < 20) consoleErrors.push(err.message);
  });
  const nav = (reruns2) => ({ events: log.events, afterInitialLoad: Math.max(0, log.navs - log.gotos), reruns: reruns2 });
  let reruns = 0;
  try {
    for (; ; ) {
      try {
        gen++;
        served.clear();
        painted.clear();
        viteClient = false;
        bodies = [];
        const result = await pass(page, log, o);
        const unread = await bodiesRead(bodies, served);
        if (unread !== null) result.notes.push(unread.note);
        if (reruns && o.steps && o.steps.length) result.notes.push("the re-run replayed the steps in the same browser context (session and local storage from the first pass kept)");
        return { kind: "ok", result, navigation: nav(reruns), consoleErrors, build: buildFrom(o.url, served, viteClient, unread !== null ? unread.unhashed : 0) };
      } catch (e) {
        if (e instanceof BrowserGoneError) return { kind: "browser-gone", why: e.message, navigation: nav(reruns) };
        if (e instanceof KeptNavigatingError) return { kind: "navigation", why: e.message, navigation: nav(reruns) };
        if (e instanceof StepError) return { kind: "steps", why: e.message, navigation: nav(reruns) };
        if (!(e instanceof NavigatedError)) throw e;
        if (reruns >= 1) {
          if (e instanceof StepStateLostError) return { kind: "step-state", why: e.message, navigation: nav(reruns) };
          return { kind: "navigation", why: `the page reloaded during measurement twice (${e.message})`, navigation: nav(reruns) };
        }
        reruns++;
      }
    }
  } finally {
    await context.close().catch(() => void 0);
  }
}
function driveOutcome(r) {
  if (r.wedged) return { driven: null, driveNote: "driving the interactions did not finish within its budget (the browser stopped answering) \u2014 none recorded", wedged: true };
  return { driven: r.evidence, driveNote: null, wedged: false };
}
function behaviourLine(b) {
  if (!b.ran) return `behaviour not run (${b.why})`;
  const n = (st) => b.checks.filter((c) => c.status === st).length;
  return `behaviour (not the fidelity verdict) ${n("fail")} fail \xB7 ${n("warn")} warn \xB7 ${n("pass")} pass \xB7 ${n("not-run")} not run${n("unsupported") ? ` \xB7 ${n("unsupported")} unsupported` : ""} \xB7 axe ${b.axe.ran ? `axe-core ${b.axe.version}` : `not run (${b.axe.why})`} \xB7 ${Math.round(b.elapsedMs / 1e3)}s of ${Math.round(b.budgetMs / 1e3)}s${b.cut ? " \u2014 CUT by the time budget" : ""}` + (b.artifacts.length ? ` \xB7 ${b.artifacts.join(", ")}` : "");
}
var BEHAVIOUR_OFF_ENV = "DESIGNTWIN_TEST_BEHAVIOUR_OFF";
var PLAN_AHEAD_NOTE = "test plan clock";
var USAGE = `usage:
  ${scriptCmd("verify-probe")} --expected design/verify/<Layer>__<id>.expected.json --url <url> [--out design/verify]
      [--ready <selector> | none] [--viewport WxH] [--project <dir>] [--position] [--timeout <ms>] [--run <id>] [--max-time <ms>]
      [--steps <steps.json | plan.json>] [--behaviour on|off] [--browser-path <executable>] [--tags <tags.json>]
      [--color-scheme light|dark] [--mobile]
      renders <url> in the PROJECT's Playwright (chromium), matches every expectation row (tag \u2192 shared path \u2192 alias \u2192
      text \u2192 text-ordinal \u2192 --position), and writes <out>.measured.json + <out>.png for verify-screen --compare.
      --out is the directory the files go to (default: the expectation's; a new one ends in "/"): <out> is <dir>/<the
      expectation's set name>, never another name (any other --out basename is exit 2). A legacy-named expectation, or one
      named for another node than its frame, is refused (exit 2: verify-screen --migrate / re-run --expect) before anything
      starts. --viewport defaults to the frame's w\xD7h; --project to cwd.
      Every measurement belongs to a run, and measured.runId names it. --run <id> (from verify-screen --status \u2026 --new-run):
      that run. Without --run the probe starts a run of its own (\`run <id>\` on stderr) and ends it \u2014 \`done\` with the files
      (published as <Layer>__<id>.status.json beside the expectation), \`failed\` on an exit 3/4 (a re-run is a new run); refused
      before anything starts (exit 2) while another run of the screen is open \u2014 a verifier's writes the same files: wait for
      it, or end one nobody runs any more. Every other non-zero exit, an error or SIGINT/SIGTERM/SIGHUP (exit 128+n) ends
      its own run \`failed\`. One left at measuring \u2014 a SIGKILL, or an exit whose last status write was refused \u2014 names the
      probe's pid and host and a deadline (start + --max-time + 120 s): the next probe without --run ends it \`failed\` once
      that pid is gone (same machine) or, on any host, the deadline has passed, and goes on; before the deadline it refuses
      when it cannot tell (another host, or the pid runs). A probe that finds its own run replaced by such a later one
      (it was stopped or slept past its deadline) writes nothing more (exit 2; 128+n after a stop signal, 1 after an
      error). The probe writes the run's LIVE status (the run cache,
      node_modules/.cache/designtwin-verify/<Layer>__<id>.status.json \u2014 never the project tree a dev server watches) \u2014 \`measuring\`
      before the browser starts, \`measured\` (its own run: \`done\`) + the measured file's sha256 after it is closed. With --run an
      exit 3/4 is a failed attempt the status counts (probeFailures): the first leaves the run at measuring for one re-run
      (after an exit 3, once the user has fixed the renderer), the second ends the run \`failed\` \u2014 the probe writes it (a
      \`status run <id> \u2026\` line on stderr says which; an attempt the run cache would not count says how to end the run). A --run
      is refused before anything starts when it already ended (done/failed/blocked), or while the status names ANOTHER run that
      has not ended (a newer run of the screen \u2014 a stale verifier never writes over it); over another run that has ENDED its
      first write is taken, with a \`note  run <id> replaced run <other> \u2026\` line and replaced in the status. A run that ends,
      beside which another run opens, or that another run replaces (one that started \u2014 and maybe ended \u2014 after its measuring
      write) while the page is measured gets no files and no status write (exit 2 every way).
      --max-time bounds the whole run (default 180000 ms, at most 2147483647): past it the browser is closed and nothing is written (exit 4).
      --ready: after every page load (and the steps) the probe waits for this selector to be visible before measuring \u2014
      by default the frame's tag [data-dt-node="<frame id>"] (expectation.frame.nodeId), so a page that is not the screen
      (a login redirect, another section) is an exit 4, never measured \u2014 unless it shows at least half of the expectation's own
      tags and no other screen's tagged root: then the root is untagged and the page is measured, with a note (later loads
      wait for the same); --ready none waits for nothing. With no frame
      id in the expectation, or a --steps plan with tagging.off, there is no default (a note says so). Not visible within
      --timeout \u2192 exit 4.
      --steps: a JSON list of steps (or a plan whose \`navigate\` holds them; a plan with none is no steps \u2014 a note says so)
      replayed after every page load, before --ready,
      to reach a screen that is a section of the app (not a URL): {"click": "<selector>"} | {"waitFor": "<selector>"} |
      {"goto": "/same-origin/path"}. A click's selector must match exactly one visible element (a waitFor's at least one);
      a click never submits a form. A click's navigation to another URL is the step's own, however late; a reload after a
      click changed the page in place re-runs the pass once (twice: exit 4); a click on a link to the URL the page shows is
      a refresh (its load is the step's own). A step that fails while measuring is exit 4
      (nothing written). Recorded as measured.reach.
      After measuring, the expectation's overlay interactions (on_click/on_press overlay/swap, plan expect:"dialog") are
      driven, each on a fresh page: measured.interactions (evidence; ok:true or ok:null, never false).
      Then the behaviour/accessibility checks run, each unit on a fresh page within min(90 s, what --max-time leaves less
      20 s): landmarks, axe-core (when the project has it), a Tab walk (reachable, visible focus, names), forced colours,
      1024/320 px widths, and the keyboard/scroll battery on modal overlays \u2014 measured.behaviour (+ <out>.forced-colors.png),
      never the fidelity verdict and never an exit 4. --behaviour off skips them (measured.behaviour says so) \u2014 for the
      probe's own tests only: every other run is refused (exit 2).
      Before them, when the expectation carries a usable referenceImage (--expect), the frame is captured once more at the
      reference's scale and diffed against the Figma reference after the browser closes: measured.visual + <out>.diff.png
      (informational \u2014 never the verdict, never an exit 4; not skipped by --behaviour off). Its design/export/\u2026 PNG is read
      from the project that owns the expectation (the folder above design/verify/), else from --project.
      --tags: {"tags": [{"nodeId", "path"}, \u2026], "document"?: true, "paints"?: true} \u2014 the element each page path names is matched
      as if tagged data-dt-node="<nodeId>" (nothing is set on the page; an attribute of the page naming one of those ids
      is not read), so a screen written from this page is matched by its layers' ids (capture-page --verify writes the file
      from the capture's page map). document: the capture was the whole page \u2014 a frame root on <html> is measured as the
      canvas (the document's scroll extent, at least the viewport; <body>'s background where CSS propagates it). With
      --tags, --ready defaults to none. measured.notes says how many paths named an element and which named none.
      Dark mode and touch are the expectation's (verify-screen --expect --color-scheme dark / --mobile): every page the probe
      opens has them, and measured.emulate records them. --color-scheme / --mobile here only confirm what it records; one
      that differs is refused (exit 2) before a run or a browser starts. As a touch device nothing is hovered: a layer drawn
      hovered is a gap in the report, openers are tapped, and one that shows only on hover is not driven.
      --browser-path: launch this Chromium executable instead of the one Playwright installed (a cached browser) \u2014 only
      guaranteed with the bundled Chromium; on macOS the binary inside the .app (\u2026/Contents/MacOS/\u2026). Not an executable
      file \u2192 exit 3. measured.probe.browser.executable says "custom"; the path is printed, never written to a file.
  ${scriptCmd("verify-probe")} --check [--project <dir>] [--browser-path <executable>]
      resolves the project's Playwright and launches chromium once \u2014 nothing measured, nothing written.
exit: 0 wrote \xB7 2 usage, or (--run) the run already ended / ended while the probe ran / the status names another run
      that has not ended / another run replaced it while the probe ran, or (no --run) another run of the
      screen is open, or replaced its own \u2014 also instead of a 3 or 4 \xB7 3
      renderer unavailable (ask the user to install; never installed here; with --run, re-run once in the run after they
      do) \xB7 4 the page kept navigating / reloaded twice
      during measurement / was unreachable / timed out / passed --max-time / a --steps step failed /
      the page or browser closed or crashed (re-run once; if it recurs, run --check) (nothing written; with --run the
      second failed attempt has ended the run \`failed\`).`;
var MAX_TIME_DEFAULT = 18e4;
var MAX_TIME_LIMIT = 2147483647;
var OWN_RUN_GRACE_MS = 12e4;
function planTaggingOff(doc) {
  if (!isJsonObject(doc) || !isJsonObject(doc.tagging)) return false;
  const { off, reason } = doc.tagging;
  return off === true && typeof reason === "string" && reason.trim() !== "";
}
var STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
async function main(argv, seam) {
  const armed = { end: null };
  const onSignal = (sig) => {
    const end = armed.end;
    armed.end = null;
    end?.(`probe stopped by ${sig} \u2014 nothing written`);
    process.exitCode = 128 + os4.constants.signals[sig];
    exitFlushed(process.exitCode);
  };
  const own = {
    arm: (e) => {
      armed.end = e;
      for (const s of STOP_SIGNALS) process.on(s, onSignal);
    },
    disarm: () => {
      armed.end = null;
      for (const s of STOP_SIGNALS) process.off(s, onSignal);
    }
  };
  let code = 1;
  try {
    code = await probeMain(argv, own, seam);
    return code;
  } catch (e) {
    armed.end?.(`probe error: ${firstLine(e)} \u2014 nothing written`);
    own.disarm();
    throw e;
  } finally {
    if (code !== 0) armed.end?.(`probe exit ${code} \u2014 nothing written`);
    own.disarm();
  }
}
async function probeMain(argv, own, seam) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (!argv.length) {
    console.error(USAGE);
    return 2;
  }
  const OPTIONS = {
    expected: { type: "string" },
    url: { type: "string" },
    out: { type: "string" },
    ready: { type: "string" },
    viewport: { type: "string" },
    project: { type: "string" },
    position: { type: "boolean" },
    timeout: { type: "string" },
    check: { type: "boolean" },
    help: { type: "boolean", short: "h" },
    run: { type: "string" },
    "max-time": { type: "string" },
    steps: { type: "string" },
    behaviour: { type: "string" },
    "browser-path": { type: "string" },
    tags: { type: "string" },
    "color-scheme": { type: "string" },
    mobile: { type: "boolean" }
  };
  const { values: f } = cliParse("verify-probe", argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: false }));
  const project = path17.resolve(f.project ?? ".");
  const timeout = f.timeout === void 0 ? 3e4 : Number(f.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) {
    console.error(`verify-probe: --timeout must be a positive number of milliseconds
${USAGE}`);
    return 2;
  }
  const maxTime = f["max-time"] === void 0 ? MAX_TIME_DEFAULT : Number(f["max-time"]);
  if (!Number.isFinite(maxTime) || maxTime <= 0 || maxTime > MAX_TIME_LIMIT) {
    console.error(`verify-probe: --max-time must be a positive number of milliseconds, at most ${MAX_TIME_LIMIT}
${USAGE}`);
    return 2;
  }
  if (f.behaviour !== void 0 && f.behaviour !== "on" && f.behaviour !== "off") {
    console.error(`verify-probe: --behaviour must be on or off, got '${f.behaviour}'
${USAGE}`);
    return 2;
  }
  if (f.behaviour !== void 0 && f.check) {
    console.error(`verify-probe: --behaviour does not apply to --check
${USAGE}`);
    return 2;
  }
  if (f.behaviour === "off" && process.env[BEHAVIOUR_OFF_ENV] !== "1") {
    console.error(`verify-probe: --behaviour off is for the probe's own tests only \u2014 a run without the behaviour checks is not a verification
${USAGE}`);
    return 2;
  }
  const emulationFlag = f["color-scheme"] !== void 0 ? "--color-scheme" : f.mobile !== void 0 ? "--mobile" : null;
  if (emulationFlag !== null && f.check) {
    console.error(`verify-probe: ${emulationFlag} does not apply to --check
${USAGE}`);
    return 2;
  }
  const schemeWhy = schemeProblem(f["color-scheme"]);
  if (schemeWhy !== null) {
    console.error(`verify-probe: ${schemeWhy}
${USAGE}`);
    return 2;
  }
  if (f.ready !== void 0 && f.ready.trim() === "") {
    console.error(`verify-probe: --ready must be a selector or none, got '${f.ready}'
${USAGE}`);
    return 2;
  }
  const planAhead = seam?.planAheadMs ?? 0;
  if (!Number.isFinite(planAhead) || planAhead < 0) {
    console.error(`verify-probe: the ${PLAN_AHEAD_NOTE} (for the probe's own tests only) must be a number of milliseconds, 0 or more, got '${String(planAhead)}'`);
    return 2;
  }
  const behaviourOn = f.behaviour !== "off";
  if (f.run !== void 0 && (f.check || !/^[\w.:-]+$/.test(f.run))) {
    console.error(`verify-probe: ${f.check ? "--run does not apply to --check" : `--run must be a run id (letters, digits, . : _ -), got '${f.run}'`}
${USAGE}`);
    return 2;
  }
  if (!f.check) {
    if (!f.expected || !f.url) {
      console.error(`verify-probe: --expected and --url are both required
${USAGE}`);
      return 2;
    }
  } else if (f.steps !== void 0) {
    console.error(`verify-probe: --steps does not apply to --check
${USAGE}`);
    return 2;
  }
  let steps = [];
  let stepsSource = null;
  let taggingOff = false;
  if (f.steps !== void 0) {
    const r3 = readJson(f.steps, anyJson);
    if ("error" in r3) {
      console.error(`verify-probe: --steps '${f.steps}' ${r3.error}`);
      return 2;
    }
    taggingOff = planTaggingOff(r3.doc);
    const parsed = parseSteps(r3.doc);
    if ("error" in parsed) {
      console.error(`verify-probe: --steps '${f.steps}' ${parsed.error}
${USAGE}`);
      return 2;
    }
    if (parsed.noNavigate) console.error(`note  --steps '${f.steps}' is a plan with no \`navigate\` list \u2014 no steps run: the screen is measured where --url lands`);
    else {
      steps = parsed.steps;
      stepsSource = `--steps ${(path17.relative(process.cwd(), path17.resolve(f.steps)) || f.steps).split(path17.sep).join("/")}`;
    }
  }
  let tags = null;
  if (f.tags !== void 0) {
    if (f.check) {
      console.error(`verify-probe: --tags does not apply to --check
${USAGE}`);
      return 2;
    }
    const r3 = readJson(f.tags, anyJson);
    if ("error" in r3) {
      console.error(`verify-probe: --tags '${f.tags}' ${r3.error}`);
      return 2;
    }
    const list = isJsonObject(r3.doc) && Array.isArray(r3.doc.tags) ? r3.doc.tags : null;
    const ok2 = list !== null && list.every((t) => isJsonObject(t) && typeof t.nodeId === "string" && t.nodeId !== "" && typeof t.path === "string" && t.path !== "");
    if (!ok2 || list === null) {
      console.error(`verify-probe: --tags '${f.tags}' is not {"tags": [{"nodeId", "path"}, \u2026]}
${USAGE}`);
      return 2;
    }
    tags = {
      list: list.map((t) => isJsonObject(t) ? { nodeId: String(t.nodeId), path: String(t.path), ...Array.isArray(t.ends) && typeof t.ends[0] === "number" && typeof t.ends[1] === "number" ? { ends: [t.ends[0], t.ends[1]] } : {}, ...t.shot === true ? { shot: true } : {}, ...t.fit === true ? { fit: true } : {} } : { nodeId: "", path: "" }),
      document: isJsonObject(r3.doc) && r3.doc.document === true,
      paints: isJsonObject(r3.doc) && r3.doc.paints === true,
      root: isJsonObject(r3.doc) && typeof r3.doc.root === "string" ? r3.doc.root : null,
      components: isJsonObject(r3.doc) && Array.isArray(r3.doc.components) ? r3.doc.components.filter((c2) => typeof c2 === "string") : null,
      texts: isJsonObject(r3.doc) && Array.isArray(r3.doc.texts) ? r3.doc.texts.flatMap((t) => isTextTag(t) ? [t] : []) : []
    };
  }
  let expectation = null, expBytes = null;
  let viewport = { w: 1280, h: 800 };
  let emulate = {};
  const notes = [];
  if (!f.check && f.expected) {
    const r3 = readJson(f.expected, isVerifyExpectation);
    if ("error" in r3) {
      console.error(`verify-probe: '${f.expected}' ${r3.error}`);
      return 2;
    }
    expectation = r3.doc;
    expBytes = fs15.readFileSync(f.expected);
    const recorded = expectation.emulate ?? {};
    if (!sameEmulation(emulationOf(f, recorded), recorded)) {
      const said = [...f["color-scheme"] !== void 0 ? [`--color-scheme ${f["color-scheme"]}`] : [], ...f.mobile ? ["--mobile"] : []].join(" ");
      console.error(`verify-probe: ${said}, but ${f.expected} is to be measured in ${emulationText(recorded)}. The expectation says how the page is measured, so that every run uses the same: ${scriptCmd("verify-screen")} --expect <export> ${said} (add --variant <slug> to keep both)`);
      return 2;
    }
    emulate = recorded;
    const fr = expectation.frame || {};
    if (f.viewport !== void 0) {
      const m = /^(\d+)x(\d+)$/i.exec(f.viewport.trim());
      if (!m) {
        console.error(`verify-probe: --viewport must be WxH (e.g. 1440x900), got '${f.viewport}'
${USAGE}`);
        return 2;
      }
      viewport = { w: Number(m[1]), h: Number(m[2]) };
    } else if (typeof fr.w === "number" && typeof fr.h === "number") viewport = { w: Math.round(fr.w), h: Math.round(fr.h) };
    else notes.push("the expectation states no frame size \u2014 measured at 1280x800; pass --viewport");
  }
  const frameNodeId = expectation?.frame?.nodeId;
  const gate = f.check ? null : new ScreenGate({ flag: f.ready ?? (tags !== null ? "none" : void 0), frameId: frameNodeId, expectation: expectation ?? null, taggingOff });
  let outBase = "", statusBase = "";
  if (!f.check && f.expected) {
    const set = openVerifySet(f.expected, frameNodeId, f.out);
    if ("error" in set) {
      console.error(`verify-probe: ${set.error}`);
      return 2;
    }
    for (const n of set.notes) console.error(`note  ${n}`);
    outBase = set.outBase;
    statusBase = set.statusBase;
  }
  const expSha = expBytes ? sha256Hex(expBytes) : void 0;
  const joined = f.check || !statusBase ? null : joinRun(statusBase, {
    by: "verify-probe",
    choice: f.run !== void 0 ? { run: "named", id: f.run } : { run: "own", deadlineMs: maxTime + OWN_RUN_GRACE_MS },
    ...expSha !== void 0 ? { expectationSha256: expSha } : {},
    stops: own
  });
  if (joined?.kind === "over") return joined.exit;
  const participant = joined?.participant ?? null;
  const ended = (code2) => participant?.fail(code2)?.kind === "over" ? 2 : code2;
  const browserPath = f["browser-path"];
  if (browserPath !== void 0) {
    const bad = browserPathError(browserPath);
    if (bad !== null) return ended(rendererUnavailable(bad, null));
  }
  const res = resolvePlaywright(project);
  if (!res.ok) return ended(rendererUnavailable(res.reason, res.hint));
  const measuring = participant?.measuring(`verify-probe measuring ${f.url ?? ""}`);
  if (measuring?.kind === "over") return measuring.exit;
  if (participant?.own) console.error(`run    ${participant.runId} \u2014 this probe's own (no --run): it ends it, done with the files or failed on an exit 3/4`);
  if (participant?.measuringRecorded) console.error(`status ${shellArg(liveStatusFile(statusBase))}`);
  if (gate) console.error(gate.startNote);
  if (!f.check && isEmulated(emulate)) console.error(`emulate ${emulationText(emulate)} (from the expectation)`);
  const before = expectation && f.expected ? codeBefore(f.expected, expectation, f.steps !== void 0 ? path17.resolve(f.steps) : void 0) : null;
  const held = {};
  let timer;
  const runDeadline = Date.now() + maxTime;
  const watchdog = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), maxTime);
  });
  const work = (async () => {
    const launched = await launch(res, project, browserPath);
    if ("error" in launched) return rendererUnavailable(launched.error, launched.hint);
    const browser = launched.browser;
    held.browser = browser;
    await recordLaunchPid(browser);
    const identity2 = {
      name: "verify-probe",
      version: probeVersion(),
      sha256: selfSha256(),
      playwright: { package: res.pkg, version: res.version },
      browser: { name: "chromium", version: browser.version(), ...browserPath !== void 0 ? { executable: "custom" } : {} }
    };
    const browserLine = `chromium ${identity2.browser.version}${browserPath !== void 0 ? ` (--browser-path ${browserPath})` : ""}`;
    if (f.check || !expectation || !expBytes || !f.expected || !f.url) {
      await browser.close();
      console.log(`ok  ${res.pkg} ${res.version} (from ${path17.relative(project, res.file) || res.file}) \xB7 ${browserLine} \xB7 verify-probe ${identity2.version ?? "?"} (sha ${identity2.sha256.slice(0, 12)}\u2026)`);
      return 0;
    }
    let run2;
    const probeOpts = {
      expectation,
      url: f.url,
      ...gate !== null ? { gate } : {},
      viewport,
      emulate,
      position: !!f.position,
      timeout,
      ...steps.length ? { steps } : {},
      ...tags !== null ? { tags: { ...tags } } : {}
    };
    try {
      run2 = await runProbe(browser, probeOpts);
    } catch (e) {
      await browser.close().catch(() => void 0);
      if (e instanceof UnreachableError) {
        const hint = e.miss !== null && gate !== null ? gate.hint(e.miss, steps.length > 0) : "";
        console.error(`verify-probe: ${e.message} \u2014 nothing written.` + (hint ? `
  ${hint}` : ""));
        return 4;
      }
      if (pwErrorKind(e) === "gone") {
        if (!held.timedOut) console.error(`verify-probe: the page or browser closed or crashed (${pwFirstLine(e)}) \u2014 nothing written. This is not a page reload: re-run the probe; if it recurs, run --check.`);
        return 4;
      }
      if (pwErrorKind(e) === "timeout") {
        console.error(`verify-probe: timed out \u2014 ${firstLine(e)} \u2014 nothing written.`);
        return 4;
      }
      throw e;
    }
    const gateNote = gate?.note(run2.kind === "ok" ? run2.result.frames[0]?.via : void 0) ?? null;
    if (gateNote !== null) notes.push(gateNote);
    const tagged = probeOpts.tags?.result;
    if (tags !== null && tagged) {
      notes.push(`--tags ${(path17.relative(process.cwd(), path17.resolve(f.tags ?? "")) || f.tags || "").split(path17.sep).join("/")}: ${tagged.found} of ${tags.list.length} element(s) paired by the capture's page map, not tagged by the code (nothing is set on the page)` + (tagged.missing.length ? ` \u2014 ${tagged.missing.length} path(s) name no element on the page now, those layers not measured (first: ${tagged.missing.slice(0, 3).map((t) => t.path).join(", ")})` : ""));
    }
    if (planAhead > 0) notes.push(`${PLAN_AHEAD_NOTE}: the drive, the visual capture and the behaviour checks planned their time as if ${planAhead} ms more of --max-time were spent (a switch for the probe's own tests)`);
    const session = openSession(browser, {
      viewport,
      emulate,
      timeout,
      initScript: INIT_SCRIPT,
      deadline: runDeadline,
      ...planAhead > 0 ? { now: () => Date.now() + planAhead } : {},
      reach: async (page) => {
        await reachPage(page, attachNavLog(page), probeOpts);
      }
    });
    let driven2 = null, driveNote2 = null;
    let wedged = false;
    const rows = run2.kind === "ok" && tags === null ? drivable(expectation) : [];
    if (tags !== null && run2.kind === "ok" && drivable(expectation).length) notes.push(`--tags: the designed interactions are not driven in a capture check (the drive finds openers by the page's own data-dt-node) \u2014 they read as not probed`);
    if (rows.length) {
      try {
        ({ driven: driven2, driveNote: driveNote2, wedged } = driveOutcome(await driveInteractions(session, { rows, budgetMs: session.budget("drive") })));
      } catch (e) {
        driveNote2 = `driving the interactions failed (${firstLine(e)}) \u2014 none recorded`;
      }
    }
    let prep2 = { ok: false, why: "not measured" };
    if (run2.kind === "ok") {
      try {
        prep2 = prepareVisual(expectation, referenceRoot(f.expected, project));
      } catch (e) {
        prep2 = { ok: false, why: `the reference could not be read (${firstLine(e)})` };
      }
    }
    const visualAt = Date.now();
    let visualCap2 = { why: prep2.ok ? "not captured" : prep2.why };
    if (run2.kind === "ok" && prep2.ok) {
      const fr0 = run2.result.frames[0];
      if (wedged) visualCap2 = { why: "the browser stopped answering while the interactions were driven" };
      else {
        visualCap2 = await captureVisual(session, {
          ref: prep2.ref,
          frame: fr0 ? { nodeId: fr0.nodeId, selector: fr0.selector, via: fr0.via, rect: fr0.rect } : null,
          frameSize: prep2.frameSize,
          nodes: run2.result.nodes,
          budgetMs: session.budget("visual"),
          ...tags !== null && tags.document ? { canvas: true } : {},
          ...tags !== null ? { paths: true } : {}
        });
      }
    }
    const captureMs2 = Date.now() - visualAt;
    let behaviour2 = { version: 1, ran: false, why: "--behaviour off" };
    let forcedPng2 = null;
    if (wedged && behaviourOn) behaviour2 = { version: 1, ran: false, why: "the browser stopped answering while the interactions were driven" };
    else if (run2.kind === "ok" && behaviourOn) {
      const budgetMs = session.budget("behaviour");
      if (budgetMs <= 0) behaviour2 = { version: 1, ran: false, why: "no time left within --max-time after measuring and driving" };
      else {
        try {
          const axe = resolveAxe(project);
          const r3 = await runBehaviour(session, {
            expectation,
            driven: driven2,
            budgetMs,
            measuredTags: run2.result.visibleTags,
            axe: axe.ok ? { source: axe.source, version: axe.version } : { why: axe.why },
            forcedPng: setFile(outBase, "forcedColors").split(path17.sep).join("/")
          });
          behaviour2 = r3.behaviour;
          forcedPng2 = r3.forcedPng;
        } catch (e) {
          behaviour2 = { version: 1, ran: false, why: `the behaviour checks failed (${firstLine(e)})` };
        }
      }
    }
    await endBrowser(browser, { wedged });
    if (held.timedOut) return 4;
    if (run2.kind === "browser-gone") {
      console.error(`verify-probe: ${run2.why} \u2014 nothing written. This is not a page reload: re-run the probe; if it recurs, run --check.`);
      return 4;
    }
    if (run2.kind === "navigation") {
      console.error(`verify-probe: ${run2.why} \u2014 nothing written.
  the page reloaded during measurement: move writes out of the dev-server watch tree (see verify.md), or serve a production build.
  navigation log:
` + run2.navigation.events.map((ev) => `    +${ev.at}ms ${ev.type} ${ev.url}`).join("\n"));
      return 4;
    }
    if (run2.kind === "step-state") {
      console.error(`verify-probe: ${run2.why}, on the first pass and again on the re-run (the steps replayed) \u2014 nothing written.
  a reload brings the page back without what the click built in place, so the --steps (${stepsSource ?? "?"}) cannot hold the screen: ${steps.map((s, i) => describeStep(s, i)).join(" \u2192 ")}
  if that click reloads the page itself (location.reload(), or a navigation to the URL the page is already on), it is not a
  navigation step: reach the screen by its own URL (--url, or a {"goto": "/path"} step) or by a click that navigates to
  another URL. A click whose navigation goes to another URL is the step's own, however late it starts.
  navigation log:
` + run2.navigation.events.map((ev) => `    +${ev.at}ms ${ev.type} ${ev.url}`).join("\n"));
      return 4;
    }
    if (run2.kind === "steps") {
      console.error(`verify-probe: ${run2.why} \u2014 nothing written.
  the --steps (${stepsSource ?? "?"}) did not reach the screen: ${steps.map((s, i) => describeStep(s, i)).join(" \u2192 ")}
  navigation log:
` + run2.navigation.events.map((ev) => `    +${ev.at}ms ${ev.type} ${ev.url}`).join("\n"));
      return 4;
    }
    return { run: run2, identity: identity2, driven: driven2, driveNote: driveNote2, behaviour: behaviour2, forcedPng: forcedPng2, prep: prep2, visualCap: visualCap2, captureMs: captureMs2 };
  })().catch(async (e) => {
    const b = held.browser;
    if (b && !held.timedOut) await closeCapped(b);
    throw e;
  });
  const first = await Promise.race([work, watchdog]).finally(() => clearTimeout(timer));
  if (first === "timeout") {
    held.timedOut = true;
    work.catch(() => void 0);
    const b = held.browser;
    if (b) await closeCapped(b);
    console.error(`verify-probe: timed out after ${maxTime / 1e3}s (--max-time) \u2014 the browser was closed, nothing written.
  a page that never settles (a script that does not yield, a request that never ends): re-run the probe once; if it times out again, report it \u2014
  the probe writes the run's \`failed\` status itself (with --run at the second failed attempt; its own run at once).`);
    return ended(4);
  }
  if (typeof first === "number") return ended(first);
  const { run, identity, driven, driveNote, behaviour, forcedPng, prep, visualCap, captureMs } = first;
  if (!expectation || !expBytes || !f.expected || !f.url || participant === null) return 2;
  const png = outBase + ".png";
  const r = run.result;
  const frameOut = (fr) => ({ nodeId: fr.nodeId, selector: fr.selector, via: fr.via, rect: fr.rect });
  const firstFrame = r.frames[0];
  const diffPath = setFile(outBase, "diff");
  let visual = { version: 1, ran: false, why: prep.ok ? "not captured" : prep.why };
  let diffPng = null;
  if (prep.ok) ({ visual, diffPng } = finishVisual({ expectation, prep, capture: visualCap, diffPath: diffPath.split(path17.sep).join("/"), captureMs }));
  const code = before ? measuredCode(before) : void 0;
  if (code?.changed) notes.push(`the code changed while the screen was being measured: ${code.changed.join(", ")} \u2014 the page may show either version; --compare asks for another measurement when the plan it uses lists it`);
  if (emulate.colorScheme === "dark") notes.push("measured with prefers-color-scheme: dark. A page that turns dark by a class, an attribute or a saved setting does not react to it: reach that state with --steps or the URL");
  if (emulate.mobile) {
    if (Math.abs(r.page.clientWidth - viewport.w) > 1) notes.push(`as a phone the page is laid out ${r.page.clientWidth} px wide, not ${viewport.w}: usually it has no <meta name="viewport" content="width=device-width">`);
    notes.push("measured as a touch device, but the user agent is still a desktop one: a page chosen by user agent is the desktop page");
  }
  const allNotes = [...notes, ...r.notes, ...driveNote !== null ? [driveNote] : []];
  const measuredBase = {
    measuredAt: (/* @__PURE__ */ new Date()).toISOString(),
    renderer: "playwright-chromium",
    viewport: `${viewport.w}x${viewport.h}`,
    ...isEmulated(emulate) ? { emulate } : {},
    artifacts: [png.split(path17.sep).join("/")],
    expectationSha256: sha256Hex(expBytes),
    probe: identity,
    ...firstFrame ? { frame: frameOut(firstFrame) } : {},
    ...r.frames.length > 1 ? { frames: r.frames.map(frameOut) } : {},
    navigation: run.navigation,
    matchedByCensus: { ...census(r.nodes, r.notMeasured) },
    nodes: r.nodes,
    notMeasured: r.notMeasured,
    components: r.components,
    ...r.wrappers.length ? { wrappers: r.wrappers } : {},
    ...r.controls ? { controls: r.controls } : {},
    ...r.walk ? { walk: r.walk } : {},
    tagsNotInExpectation: r.tagsNotInExpectation,
    ...run.consoleErrors.length ? { consoleErrors: run.consoleErrors } : {},
    runId: participant.runId,
    build: { ...run.build, ...gitState(project) },
    ...code ? { code } : {},
    ...stepsSource !== null ? { reach: { steps, sha256: stepsSha256(steps), source: stepsSource, url: r.url } } : {},
    page: r.page,
    ...driven ? { interactions: driven } : {},
    behaviour
  };
  const writeFiles = () => {
    try {
      if (diffPng !== null) writeFileAtomic(diffPath, diffPng);
      else if (fs15.existsSync(diffPath)) fs15.rmSync(diffPath, { force: true });
    } catch (e) {
      console.error(`warning  ${diffPath}: ${firstLine(e)} \u2014 the visual diff image is not written`);
      if (visual.ran) visual = { ...visual, diff: null, notes: [...visual.notes, `the diff image could not be written (${firstLine(e)})`] };
    }
    const measured = { ...measuredBase, visual };
    const measuredText2 = JSON.stringify(withoutHidden(allNotes.length ? { ...measured, notes: allNotes } : measured, r.hidden), null, 2) + "\n";
    writeFileAtomic(png, r.png);
    const forcedPath = setFile(outBase, "forcedColors");
    try {
      if (forcedPng !== null) writeFileAtomic(forcedPath, forcedPng);
      else if (fs15.existsSync(forcedPath)) fs15.rmSync(forcedPath, { force: true });
    } catch (e) {
      console.error(`warning  ${forcedPath}: ${firstLine(e)} \u2014 the behaviour screenshot is not written`);
    }
    writeFileAtomic(setFile(outBase, "measured"), measuredText2);
    return { measuredSha256: sha256Hex(measuredText2) };
  };
  const wrote = participant.finish(`measured ${r.nodes.length} of ${r.nodes.length + r.notMeasured.length} spec(s)`, writeFiles);
  if (wrote.kind === "over") return wrote.exit;
  const c = census(r.nodes, r.notMeasured);
  console.error(`wrote ${outBase}.measured.json and ${png}`);
  console.error(`measured ${r.nodes.length} of ${r.nodes.length + r.notMeasured.length} spec(s) \u2014 tag ${c.tag} \xB7 shared path ${c.sharedPath} \xB7 alias ${c.tagAlias} \xB7 text ${c.text} \xB7 ordinal ${c.textOrdinal} \xB7 position ${c.position} \xB7 frame ${c.frame} \xB7 not measured ${c.notMeasured} \xB7 frame root via ${firstFrame ? firstFrame.via : "none"} \xB7 navigations after load ${run.navigation.afterInitialLoad}, re-runs ${run.navigation.reruns}`);
  const tn = r.tagsNotInExpectation;
  if (tn.count) console.error(`note  ${tn.count} data-dt-node value(s) on visible elements are not in the expectation (e.g. ${tn.ids.slice(0, 5).map((x) => x.id).join(", ")}) \u2014 --compare classifies them`);
  if (stepsSource !== null) console.error(`reach ${steps.length} step(s) from ${stepsSource} (sha ${stepsSha256(steps).slice(0, 12)}\u2026) \u2192 ${r.url}`);
  const pg = r.page;
  console.error(`page  scrollWidth ${pg.scrollWidth} at clientWidth ${pg.clientWidth} (overflow-x ${pg.overflowX})${pg.scrollWidth > pg.clientWidth + 1 ? pg.scrollable ? ` \u2014 scrolls sideways (widest: ${pg.offenders.slice(0, 3).map((o) => o.dt ? `data-dt-node="${o.dt}"` : o.path).join(", ") || "?"})` : " \u2014 overflows but clipped" : ""}`);
  for (const ev of driven || []) console.error(`drive ${ev.nodeId} ${ev.trigger ?? ""} \u2192 ${ev.ok === true ? "ok" : "ok:null"} \xB7 ${ev.detail ?? ""}`);
  console.error(code ? `code  ${Object.keys(code.files).length} file(s) of the screen's plan recorded` : "code  no plan describes this frame \u2014 the measured file does not record which code it measured");
  console.error(behaviourLine(behaviour));
  console.error(visualLine(visual));
  for (const n of allNotes) console.error(`note  ${n}`);
  console.error(`probe verify-probe ${identity.version ?? "?"} (sha ${identity.sha256.slice(0, 12)}\u2026) \xB7 ${res.pkg} ${res.version} \xB7 chromium ${identity.browser.version}${browserPath !== void 0 ? ` (--browser-path ${browserPath})` : ""}`);
  if (wrote.kind === "refused") console.error(participant.unrecordedWarning(outBase));
  console.error(`next  ${scriptCmd("verify-screen")} --compare ${shellArg(f.expected)} ${shellArg(setFile(outBase, "measured"))} --out ${shellArg(path17.dirname(outBase))}`);
  return 0;
}
var EXIT_GRACE_MS = 1e3;
function exitWhenDone(code) {
  process.exitCode = code;
  setTimeout(() => exitFlushed(code), EXIT_GRACE_MS).unref();
}
function cli(seam, argv = process.argv.slice(2)) {
  runCli((args) => main(args, seam), { name: "verify-probe", errorLine: (e) => `verify-probe: ${errMsg(e)}`, done: exitWhenDone }, argv);
}
if (import.meta.main) cli();
export {
  BEHAVIOUR_OFF_ENV,
  BODY_WAIT_MS,
  INIT_SCRIPT,
  LAUNCH_ARGS,
  PLAN_AHEAD_NOTE,
  PLAYWRIGHT_PACKAGES,
  behaviourLine,
  browserPathError,
  buildFrom,
  cli,
  docTokenWithin,
  driveOutcome,
  errorKind,
  foreignTags,
  installHint,
  installedInProject,
  isNavigationAway,
  isPlaywrightModule,
  linkHref,
  loadFailureWhy,
  main,
  packageDirInProject,
  planTaggingOff,
  projectRequire,
  resolveAxe,
  resolvePlaywright,
  runProbe
};
/*! visual-diff.ts — colorDelta, antialiased and hasManySiblings are a port of pixelmatch v6.0.0 (index.js,
 * https://github.com/mapbox/pixelmatch/tree/v6.0.0), under its licence:
 *
 * ISC License
 *
 * Copyright (c) 2024, Mapbox
 *
 * Permission to use, copy, modify, and/or distribute this software for any purpose
 * with or without fee is hereby granted, provided that the above copyright notice
 * and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
 * REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
 * FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
 * INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
 * OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
 * TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
 * THIS SOFTWARE.
 *
 * The colour metric is from Y. Kotsarenko and F. Ramos, "Measuring perceived color difference using YIQ NTSC
 * transmission color space in mobile applications" (2010); the anti-aliasing detector from V. Vysniauskas,
 * "Anti-aliased Pixel and Intensity Slope Detector" (2009).
 */

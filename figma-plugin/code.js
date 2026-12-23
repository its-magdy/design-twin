// GENERATED from src/*.ts by build.ts — do not edit by hand. Run `bun run build`.
"use strict";
(() => {
  // ../bridge/src/json-util.ts
  function isRecord(x) {
    return typeof x === "object" && x !== null && !Array.isArray(x);
  }
  function isUnknownArray(x) {
    return Array.isArray(x);
  }
  function ifDefined(key, v) {
    const o = {};
    if (v !== void 0) o[key] = v;
    return o;
  }

  // ../bridge/src/hex-color.ts
  var HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  var HEX_COLOR_HINT = "a hex colour like #1A2B3C (#rgb, #rgba, #rrggbb or #rrggbbaa)";
  function parseHexColor(value) {
    if (typeof value !== "string" || !HEX_COLOR_RE.test(value)) return null;
    let h = value.slice(1);
    if (h.length <= 4) h = h.split("").map((c2) => c2 + c2).join("");
    const chan = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    const c = { r: chan(0), g: chan(2), b: chan(4) };
    if (h.length === 8) c.a = chan(6);
    return c;
  }
  function formatHex(c) {
    const to = (x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0");
    const a = Math.round(c.a * 255);
    return "#" + to(c.r) + to(c.g) + to(c.b) + (a < 255 ? to(a) : "");
  }

  // ../bridge/src/unreadable.ts
  function unreadableIn(roots) {
    const out = { layers: [], props: [] };
    const visit2 = (n, under3) => {
      if (!n || typeof n !== "object") return;
      const hidden2 = under3 || !!n.hidden;
      if (n.unreadable !== void 0) out.layers.push({ id: n.id, name: n.name, why: n.unreadable, hidden: hidden2 });
      if (n.propsUnreadable) out.props.push({ id: n.id, name: n.name, hidden: hidden2 });
      if (Array.isArray(n.tableCells)) {
        const lost = n.tableCells.reduce((all, row) => all.concat(row.map((c) => c.unreadable).filter((w) => w !== void 0)), []);
        if (lost[0] !== void 0) out.layers.push({ id: n.id, name: n.name, why: lost[0], hidden: hidden2, cells: lost.length });
      }
      if (Array.isArray(n.children)) for (const c of n.children) visit2(c, hidden2);
    };
    for (const r of roots) visit2(r, false);
    return out;
  }

  // ../bridge/src/pages-layout.ts
  function safe(id) {
    return String(id).replace(/[^a-zA-Z0-9]/g, "_");
  }
  var MAX_STEM = 180;
  var MAX_PAGE_DIR = 245;
  var MAX_ASSET_NAME = 230;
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
  var pageDirName = (page) => fitName(safe(page), MAX_PAGE_DIR);
  function screenStem(name, id) {
    return nodeStem(name || "layer", id);
  }
  var shown = (c) => !!c && typeof c === "object" && !c.hidden;
  function firstByName(node, name) {
    if (!node || typeof node !== "object") return null;
    if (node.name === name) return node;
    for (const c of node.children || []) {
      const found = shown(c) ? firstByName(c, name) : null;
      if (found) return found;
    }
    return null;
  }
  var PLACEHOLDER_TEXT = /* @__PURE__ */ new Set(["text", "label"]);
  function firstText(node) {
    if (!node || typeof node !== "object") return null;
    if (node.type === "TEXT" && typeof node.text === "string") {
      const t = node.text.trim();
      if (t && !PLACEHOLDER_TEXT.has(t.toLowerCase())) return node.text;
    }
    for (const c of node.children || []) {
      const found = shown(c) ? firstText(c) : null;
      if (found) return found;
    }
    return null;
  }
  function firstNamedText(node, name) {
    if (!node || typeof node !== "object") return null;
    if (node.type === "TEXT" && node.name === name && typeof node.text === "string" && node.text.trim()) {
      return node.text;
    }
    for (const c of node.children || []) {
      const found = shown(c) ? firstNamedText(c, name) : null;
      if (found) return found;
    }
    return null;
  }
  function deriveTitle(root) {
    const slot = firstByName(root, "Page Title");
    if (slot) {
      const named2 = firstNamedText(slot, "Title");
      if (named2) return named2;
      const anyText = firstText(slot);
      if (anyText) return anyText;
    }
    const fallback = firstText(root);
    return fallback || void 0;
  }
  function collectTexts(root, limit) {
    const n = limit || 8;
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    (function walk(node, isRoot) {
      if (!node || typeof node !== "object" || node.hidden && !isRoot || out.length >= n) return;
      if (node.type === "TEXT" && typeof node.text === "string") {
        const t = node.text.trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          out.push(t);
        }
      }
      for (const c of node.children || []) {
        if (out.length >= n) break;
        walk(c, false);
      }
    })(root, true);
    return out;
  }
  function buildPageLayout(layersDoc, sep) {
    const doc = layersDoc || {};
    const { layers, index, ...rest } = doc;
    const join = (...parts) => ["pages"].concat(parts).join(sep);
    const byPage = /* @__PURE__ */ new Map();
    const pages = [];
    const layerFiles = [];
    const usedDirs = /* @__PURE__ */ new Set();
    const uniqueDir = (name) => {
      const base2 = pageDirName(name) || "page";
      if (!usedDirs.has(base2)) {
        usedDirs.add(base2);
        return base2;
      }
      let i = 2;
      while (usedDirs.has(base2 + "_" + i)) i++;
      usedDirs.add(base2 + "_" + i);
      return base2 + "_" + i;
    };
    (layers || []).forEach((l, i) => {
      const pageName = l.page || "(no page)";
      const key = l.pageId || "name:" + pageName;
      let bucket = byPage.get(key);
      if (!bucket) {
        const dir = uniqueDir(pageName);
        bucket = { page: pageName, ...ifDefined("pageId", l.pageId), dir, index: join(dir, "index.json"), entries: [] };
        byPage.set(key, bucket);
        pages.push(bucket);
      }
      const base2 = screenStem(l.name, l.id) + ".json";
      const src = layersDoc && layersDoc.sourceFile ? { sourceFile: layersDoc.sourceFile } : {};
      const rowSrc = layersDoc && layersDoc.sourceFile && layersDoc.sourceFileKey ? { ...src, sourceFileKey: layersDoc.sourceFileKey } : src;
      layerFiles.push({
        path: join(bucket.dir, base2),
        data: { name: l.name, id: l.id, ...ifDefined("page", l.page), ...ifDefined("pageId", l.pageId), ...src, tree: l.tree, ...ifDefined("reference", l.reference), ...ifDefined("devResources", l.devResources) }
      });
      const title = l.tree ? deriveTitle(l.tree) : void 0;
      const texts = l.tree ? collectTexts(l.tree) : void 0;
      const lost = l.tree ? unreadableIn([l.tree]).layers.length : 0;
      bucket.entries.push(Object.assign({}, (index || [])[i], { title, texts, ...ifDefined("unreadable", lost || void 0), ...rowSrc, file: join(bucket.dir, base2) }));
    });
    const pageDirs = pages.map((b) => ({ page: b.page, ...ifDefined("pageId", b.pageId), dir: b.dir, index: b.index, layers: b.entries.length }));
    const meta = Object.assign(rest, { pageDirs, layers: pages.flatMap((b) => b.entries) });
    const flows = Array.isArray(rest.flows) ? rest.flows : [];
    const flowsOf = (b) => flows.filter((f) => b.pageId ? f.pageId === b.pageId : !f.pageId && f.page === b.page);
    const indexFiles = pages.map((b) => ({ path: b.index, data: { page: b.page, ...ifDefined("pageId", b.pageId), flows: flowsOf(b), layers: b.entries } }));
    return { meta, layerFiles, indexFiles, rootIndex: join("index.json") };
  }

  // ../bridge/src/errmsg.ts
  var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);

  // ../bridge/src/svg-normalize.ts
  var NUM_RE = /-?\d+\.\d+(?:[eE][+-]?\d+)?/g;
  function normalizeSvgText(svg) {
    return svg.replace(NUM_RE, (m) => {
      const n = Number(m);
      if (!Number.isFinite(n)) return m;
      const fixed = n.toFixed(1);
      return fixed === "-0.0" ? "0.0" : fixed;
    });
  }

  // src/util.ts
  function boundOpacityAgain(wanted2, now) {
    let again = false;
    const out = now.map((p, i) => {
      const w = wanted2[i];
      if (!w || w.type !== "SOLID" || p.type !== "SOLID" || !p.boundVariables || !p.boundVariables.color) return p;
      const want = w.opacity === void 0 ? 1 : w.opacity;
      const has3 = p.opacity === void 0 ? 1 : p.opacity;
      if (Math.abs(want - has3) < 1e-6) return p;
      again = true;
      return Object.assign({}, p, { opacity: want });
    });
    return again ? out : null;
  }
  function setFills(n, paints3) {
    n.fills = paints3;
    const now = n.fills;
    const again = isList(now) ? boundOpacityAgain(paints3, now) : null;
    if (again) n.fills = again;
  }
  function setStrokes(n, paints3) {
    n.strokes = paints3;
    const again = boundOpacityAgain(paints3, n.strokes);
    if (again) n.strokes = again;
  }
  var exportedAt = () => (/* @__PURE__ */ new Date()).toISOString();
  function round(n) {
    return typeof n === "number" ? Math.round(n * 100) / 100 : n;
  }
  var lower = (s) => s.toLowerCase();
  var propName = (k) => {
    const hash = k.indexOf("#");
    return hash === -1 ? k : k.slice(0, hash);
  };
  var propType = (t) => t;
  var nonEmpty = (o) => Object.keys(o).length ? o : void 0;
  function putNonEmpty(o, key, v) {
    const kept = v && nonEmpty(v);
    if (kept) o[key] = kept;
  }
  var xy = (v) => ({ x: round(v.x), y: round(v.y) });
  function putXY(o, key, v) {
    if (v && typeof v === "object") o[key] = xy(v);
  }
  function easingCurve(ez) {
    const o = {};
    if (ez.easingFunctionCubicBezier) o.cubicBezier = ez.easingFunctionCubicBezier;
    if (ez.easingFunctionSpring) o.spring = ez.easingFunctionSpring;
    return o;
  }
  function asJson(v) {
    if (v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number") return v;
    if (Array.isArray(v)) return v.map((x) => {
      const j = asJson(x);
      return j === void 0 ? null : j;
    });
    if (typeof v === "object") {
      const out = {};
      for (const [k, x] of Object.entries(v)) {
        const j = asJson(x);
        if (j !== void 0) out[k] = j;
      }
      return out;
    }
    return void 0;
  }
  function isList(v) {
    return Array.isArray(v);
  }
  function readOr(read, lost) {
    try {
      return read();
    } catch (e) {
      return lost;
    }
  }
  function numProp(node, key) {
    const v = node[key];
    return typeof v === "number" ? v : void 0;
  }
  function anyProp(node, key) {
    return node[key];
  }
  function rgbaToHex(c) {
    return formatHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: c.a == null ? 1 : c.a });
  }
  var solidHex = (p) => rgbaToHex({ r: p.color.r, g: p.color.g, b: p.color.b, ...ifDefined("a", p.opacity) });
  function solidFromFills(fills) {
    if (!fills || fills === figma.mixed || !Array.isArray(fills)) return void 0;
    const s = fills.find((f) => f.visible !== false && f.type === "SOLID");
    return s ? solidHex(s) : void 0;
  }
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_CHUNK = 16384;
  function toBase64(bytes) {
    const n = bytes.length;
    let out = "";
    let chunk = "";
    for (let i = 0; i < n; i += 3) {
      const t = (bytes[i] || 0) << 16 | (bytes[i + 1] || 0) << 8 | (bytes[i + 2] || 0);
      chunk += B64.charAt(t >> 18 & 63) + B64.charAt(t >> 12 & 63) + (i + 1 < n ? B64.charAt(t >> 6 & 63) : "=") + (i + 2 < n ? B64.charAt(t & 63) : "=");
      if (chunk.length >= B64_CHUNK) {
        out += chunk;
        chunk = "";
      }
    }
    return out + chunk;
  }

  // ../bridge/src/design-system-layout.ts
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
  function stylesOf(styles, kind) {
    const list = styles ? styles[kind] : void 0;
    return Array.isArray(list) ? list : [];
  }
  function byStyleKey(value) {
    const out = {};
    for (const row of STYLE_KINDS) out[row.key] = value(row);
    return out;
  }
  function isLibraryEntry(c) {
    return !!(c && c.remote === true);
  }
  function buildDesignSystemLayout(ds, sep) {
    const d = ds || {};
    const join = (name) => DIR + (sep || "/") + name;
    const stamp = { ...ifDefined("exportedAt", d.exportedAt), ...ifDefined("file", d.file), ...ifDefined("colorProfile", d.colorProfile) };
    const components2 = Array.isArray(d.components) ? d.components : [];
    const rawLocal = components2.filter((c) => !isLibraryEntry(c));
    const library = components2.filter(isLibraryEntry);
    const hygiene = Array.isArray(d.hygiene) ? d.hygiene : [];
    const usedNames = /* @__PURE__ */ new Set();
    const uniqueDetailName = (name, id) => {
      const base2 = nodeStem(name || "component", id);
      if (!usedNames.has(base2)) {
        usedNames.add(base2);
        return base2;
      }
      let i = 2;
      while (usedNames.has(base2 + "_" + i)) i++;
      usedNames.add(base2 + "_" + i);
      return base2 + "_" + i;
    };
    const componentFiles = [];
    const local = rawLocal.map((c) => {
      if (c.type === "COMPONENT" && c.node) {
        const { node, ...rest } = c;
        const detailName2 = uniqueDetailName(c.name, c.id);
        const detailPath2 = DIR + (sep || "/") + COMPONENTS_DIR + (sep || "/") + detailName2 + ".json";
        componentFiles.push({
          path: detailPath2,
          data: { ...stamp, ...ifDefined("id", c.id), ...ifDefined("key", c.key), name: c.name, node }
        });
        return { ...rest, nodeFile: detailPath2 };
      }
      if (c.type !== "COMPONENT_SET" || !Array.isArray(c.variants) || !c.variants.some((v) => v && v.node)) {
        return c;
      }
      const slimVariants = c.variants.map((v) => {
        const rest = Object.assign({}, v);
        delete rest.node;
        return rest;
      });
      const detailName = uniqueDetailName(c.name, c.id);
      const detailPath = DIR + (sep || "/") + COMPONENTS_DIR + (sep || "/") + detailName + ".json";
      componentFiles.push({
        path: detailPath,
        data: { ...stamp, ...ifDefined("setId", c.id), ...ifDefined("setKey", c.key), name: c.name, variants: c.variants }
      });
      return { ...c, variants: slimVariants, variantsFile: detailPath };
    });
    const files = [
      { path: join(TOKENS), data: { ...stamp, ...ifDefined("collections", d.collections), ...ifDefined("variables", d.variables) } },
      ...STYLE_KINDS.map((row) => ({ path: join(row.file), data: { ...stamp, styles: stylesOf(d.styles, row.kind) } })),
      { path: join(COMPONENTS_LOCAL), data: { ...stamp, components: local } },
      { path: join(COMPONENTS_LIBRARY), data: { ...stamp, components: library } },
      { path: join(HYGIENE), data: { ...stamp, hygiene } },
      ...componentFiles
    ];
    const counts = {
      collections: (d.collections || []).length,
      variables: (d.variables || []).length,
      ...byStyleKey((row) => stylesOf(d.styles, row.kind).length),
      components: local.length,
      libraryComponents: library.length,
      hygiene: hygiene.length
    };
    const manifest = {
      ...stamp,
      files: {
        tokens: join(TOKENS),
        ...byStyleKey((row) => join(row.file)),
        componentsLocal: join(COMPONENTS_LOCAL),
        componentsLibrary: join(COMPONENTS_LIBRARY),
        hygiene: join(HYGIENE)
      },
      counts
    };
    const detailPrefix = DIR + (sep || "/") + COMPONENTS_DIR + (sep || "/");
    if (files.some((f) => String(f.path).startsWith(detailPrefix))) {
      manifest.files.componentsDir = DIR + (sep || "/") + COMPONENTS_DIR;
    }
    files.push({ path: MANIFEST, data: manifest });
    return { files, manifest, counts, dir: DIR };
  }
  var DESIGN_SYSTEM_FILE_NAMES = [TOKENS, ...STYLE_KINDS.map((row) => row.file), COMPONENTS_LOCAL, COMPONENTS_LIBRARY, HYGIENE, MANIFEST];

  // ../bridge/src/json-size.ts
  var isRow = (v) => typeof v === "object" && v !== null;
  function spell(v, key, depth) {
    if (!isRow(v)) return JSON.stringify(v);
    if (Array.isArray(v)) {
      const items = Array.from(v, (x) => {
        const t = spell(x, null, depth + 1);
        return t === void 0 ? "null" : t;
      });
      return (depth <= 1 || key === "children") && v.some(isRow) ? "[\n" + items.join(",\n") + "\n]" : "[" + items.join(",") + "]";
    }
    const proto = Object.getPrototypeOf(v);
    const rec = v;
    if (proto !== Object.prototype && proto !== null || typeof rec["toJSON"] === "function") return JSON.stringify(v);
    const members = [];
    for (const k of Object.keys(rec)) {
      const text = spell(rec[k], k, depth + 1);
      if (text !== void 0) members.push(JSON.stringify(k) + ":" + text);
    }
    return "{" + members.join(",") + "}";
  }
  function exportJsonText(doc) {
    const text = spell(doc, null, 0);
    return text === void 0 ? "null" : text;
  }

  // ../bridge/src/read-opts.ts
  var WALK = ["node", "selection", "pages"];
  var READ_OPTS = [
    {
      name: "css",
      flag: "--css",
      describe: "Include Figma's OWN computed CSS per node (getCSSAsync) \u2014 the design-to-code oracle. One async call per node, so larger/slower; use for a screen you're implementing.",
      scopes: WALK
    },
    {
      // NOT "Dev Mode only": per developers.figma.com only addMeasurement/editMeasurement/
      // deleteMeasurement carry that restriction — PageNode.getMeasurements() has no such note. And no
      // longer "current page": collect.ts reads measurements from the page(s) actually exported.
      name: "measurements",
      flag: "--measurements",
      describe: "Include measurement redlines (spacing specs the designer placed) for the exported page(s). Reading them does not require Dev Mode.",
      scopes: WALK
    },
    {
      name: "pluginData",
      flag: "--plugin-data",
      describe: "Include own-scope plugin data (getPluginData) stamped on nodes \u2014 round-trip metadata. Usually empty unless the write plane wrote it.",
      scopes: WALK
    },
    {
      name: "motion",
      flag: "--motion",
      describe: "Include motion/animation reads (timelines, manual keyframe tracks, animations, applied animation styles). Free via the Plugin API; useful for Slides/prototype animation. Can be verbose.",
      scopes: WALK
    },
    {
      name: "sharedData",
      flag: "--shared-data",
      describe: "Include cross-plugin shared data (getSharedPluginData) \u2014 notably Tokens Studio applied tokens (the semantic token layer on files without native Figma Variables). Free; per-node.",
      scopes: WALK
    },
    {
      name: "variantVisuals",
      flag: "--variant-visuals",
      describe: "Walk each COMPONENT_SET's variant children and record their real layout/fills/radius/tokens/css \u2014 the master-component source of truth, not the component-set wrapper's own selection-chrome visuals. One node walk per variant; noticeably slower on large systems.",
      scopes: [...WALK, "designSystem", "library"]
    },
    {
      // The rule for "code cannot draw this" is bridge/src/fallback-risk.ts. Not cancelled by --no-assets: that flag
      // skips the per-node SVG/PNG pass, and a fallback is a render the caller asked for by name.
      name: "fallbacks",
      flag: "--fallbacks",
      describe: "Render each visible node whose look code cannot express (a noise/glass/texture/shader effect, a shader paint, a progressive blur, a diamond gradient, a linear-burn/dodge blend, text on a path) to a 2x PNG (covering its `renderBox` when it has one, else its `box`), pointed at by the node's `fallback` (assets/<id>_fallback.png). A container flattened into one asset (an icon frame) gets one when any visible descendant does. The node keeps its children and fields; the PNG is there to use when the effect is load-bearing. One render per such node.",
      scopes: WALK
    },
    {
      // The odd one out: the others ADD work, this one REMOVES it. Asset export is one exportAsync (a
      // real render round-trip — SVG per vector, 2x PNG per image) PER NODE, run sequentially, and
      // unlike getCSSAsync it was never gated despite being the same O(nodes) shape and far more
      // expensive. On a real design-system page it dominates the export and can outgrow the bridge's
      // frame limit. Opt-IN to skipping, so the default stays exactly as it was.
      name: "skipAssets",
      flag: "--no-assets",
      describe: "Skip the per-node SVG/PNG render pass \u2014 the dominant cost on a big file. Structure, layout and tokens are unaffected; skipped nodes stay leaves marked `assetSkipped: true`. Asset BYTES are stripped from MCP results anyway, so this is usually pure savings here.",
      scopes: WALK
    }
  ];
  function readOptDefaults() {
    const o = {};
    for (const d of READ_OPTS) o[d.name] = false;
    return o;
  }

  // src/run.ts
  function memoName(fetch, unavailable) {
    const cache = /* @__PURE__ */ new Map();
    const get = (id) => {
      let p = cache.get(id);
      if (!p) {
        try {
          p = Promise.resolve(fetch(id)).catch(() => null);
        } catch (e) {
          p = Promise.resolve(null);
        }
        if (unavailable) p = p.then((o) => {
          if (!o && typeof id === "string" && id) unavailable(id);
          return o;
        });
        cache.set(id, p);
      }
      return p;
    };
    const fn = (async (id) => {
      const o = await get(id);
      return o ? o.name : void 0;
    });
    fn.obj = get;
    fn.ids = () => Array.from(cache.keys());
    return fn;
  }
  var WARN_EXAMPLES = 10;
  var Run = class {
    constructor(info) {
      this.readOpts = readOptDefaults();
      this.readsFixed = false;
      this.delivery = { sourceBytes: true };
      this.claimed = false;
      this.stats = {
        nodes: 0,
        assetsFailed: 0,
        assetsSkipped: 0,
        assetsSkippedInvisible: 0,
        assetsGeometry: 0,
        assetsHidden: 0,
        hiddenNodes: 0,
        truncated: 0,
        unreadable: 0
      };
      /** Per-run diagnostics so the agent knows what was and wasn't captured (never silent truncation). */
      this.warnings = [];
      this.grouped = /* @__PURE__ */ new Map();
      /** The run's exported assets — { id, name, format, file, base64/text }. */
      this.assets = [];
      /** assets.ts's naming tables: content hash -> the file already written for it, and taken basename (case-folded)
       *  -> the hash that owns it. `byContent` holds the same Asset objects (base64/text payloads) as `assets`. */
      this.assetFiles = { byContent: /* @__PURE__ */ new Map(), byName: /* @__PURE__ */ new Map() };
      /** Intrinsic pixel size per image hash, resolved once per run via getImageByHash().getSizeAsync(). A design
       *  reuses the same image across many fills/nodes, so memoize to avoid O(nodes) downloads. Holds the in-flight
       *  PROMISE: paints resolve concurrently, so a value-cache let two fills sharing a hash both miss — costing a
       *  second download AND pushing the source bytes into `assets` twice. */
      this.imageSizes = /* @__PURE__ */ new Map();
      this.varName = memoName((id) => figma.variables.getVariableByIdAsync(id), (id) => this.warn("variable metadata unavailable for '" + id + "' \u2014 token names unavailable; raw alias IDs retained where supported"));
      this.styleName = memoName((id) => figma.getStyleByIdAsync(id));
      /** Prototype destinations. */
      this.nodeName = memoName((id) => figma.getNodeByIdAsync(id));
      /** Variable collections, read to turn a node's pinned variable-mode ids into human names (theming). A file has a
       *  handful reused across every node, so the whole object is cached per run (its .modes list too) — the same
       *  memo, through `.obj`. */
      this.collections = memoName((id) => figma.variables && figma.variables.getVariableCollectionByIdAsync ? figma.variables.getVariableCollectionByIdAsync(id) : Promise.resolve(null), (id) => {
        if (figma.variables && typeof figma.variables.getVariableCollectionByIdAsync === "function") {
          this.warn("collection metadata unavailable for '" + id + "' \u2014 collection/mode names unavailable; raw mode IDs retained where supported");
        }
      });
      this.collection = this.collections.obj;
      /** Every collection id this run looked up — how dumpVariables finds a library EXTENDED collection a frame pins. */
      this.collectionIds = () => this.collections.ids();
      /** Who asked this run to stop, if anyone: the designer's Cancel button, or the bridge giving up on the request
       *  (progress.ts requestAbandon). One field rather than two flags so the run fails with exactly one, truthful
       *  message. Starts null with the run, so a cancel that landed while nothing was running — or after the run it
       *  was meant for had already finished — cannot kill the next one. */
      this.cancel = null;
      /** Called once when `cancel` is set (progress.ts requestCancel / requestAbandon): how a run that is WAITING rather
       *  than walking — a write held for the designer's review (review.ts) — learns at once that it was stopped, where a
       *  walk only notices at its next safe point. */
      this.onCancel = null;
      /** The page the walk is on (progress.ts enterPage), so the ticks that are not page boundaries can say WHERE they
       *  are. */
      this.page = void 0;
      /** When this run last posted a throttled progress frame. */
      this.lastPost = 0;
      /** Bound, so it can be handed on as a warning sink (`findNodeById(id, r.warn)`). */
      this.warn = (msg) => {
        this.warnings.push(msg);
      };
      /** `kind` is the stable grouping key (a sentence with no node-specific text in it); `ref` identifies
       *  the node — pass "<name> (<id>)" so the examples are actionable. */
      this.warnKind = (kind, ref2) => {
        let g = this.grouped.get(kind);
        if (!g) {
          g = { count: 0, examples: [] };
          this.grouped.set(kind, g);
        }
        g.count++;
        if (ref2 && g.examples.length < WARN_EXAMPLES) g.examples.push(ref2);
      };
      this.info = info;
    }
    /** The opt-in reads this run makes: all off until its collector names them (useReads). */
    get reads() {
      return this.readOpts;
    }
    /** Fix this run's read options. Once per run: a read cannot change what it reads halfway through, so a walk that
     *  needs a different policy says so in its own arguments (serialize.ts AssetPolicy). */
    useReads(opts) {
      if (this.readsFixed) throw new Error("a run's read options are fixed once, by its collector");
      this.readsFixed = true;
      const r = readOptDefaults();
      for (const k of Object.keys(r)) r[k] = !!(opts && opts[k]);
      this.readOpts = r;
    }
    /** The label of an annotation category, or undefined when the file has no such id. */
    async annotationCategory(id) {
      if (!this.annotationCategories) this.annotationCategories = this.readAnnotationCategories();
      return (await this.annotationCategories).get(id);
    }
    async readAnnotationCategories() {
      if (!figma.annotations || typeof figma.annotations.getAnnotationCategoriesAsync !== "function") return /* @__PURE__ */ new Map();
      try {
        return new Map((await figma.annotations.getAnnotationCategoriesAsync()).map((c) => [c.id, c.label]));
      } catch (e) {
        this.warn("annotation categories unavailable \u2014 category labels omitted; raw categoryId retained");
        return /* @__PURE__ */ new Map();
      }
    }
    /** See Delivery.sourceBytes. */
    get sourceBytes() {
      return this.delivery.sourceBytes;
    }
    /** The run's warnings: the one-off lines, then one line per kind (warnKind). A fresh array per call. */
    warningLines() {
      const out = this.warnings.slice();
      this.grouped.forEach((g, kind) => {
        let line = kind + ": " + g.count + " node(s)";
        if (g.examples.length) {
          line += " \u2014 e.g. " + g.examples.join("; ");
          if (g.count > g.examples.length) line += " (+" + (g.count - g.examples.length) + " more)";
        }
        out.push(line);
      });
      return out;
    }
    /** @internal claimRun's bookkeeping: the first collector to claim a scheduled run sets its delivery. */
    claim(delivery) {
      if (this.claimed) return false;
      this.claimed = true;
      if (delivery && delivery.sourceBytes === false) this.delivery = { sourceBytes: false };
      return true;
    }
    /** Drop the run's asset payloads (tens of MB of base64 PNG/SVG). A collector has already returned its own
     *  assets.slice(), and a run that THREW hands them to nobody; the dedupe tables go too, since `byContent` points
     *  at the same objects. Clearing drops the references only; the returned objects are never touched. */
    release() {
      this.assets.length = 0;
      this.assetFiles.byContent.clear();
      this.assetFiles.byName.clear();
    }
  };
  var SKIP_ASSETS_NOTE = (n) => `--no-assets: ${n} node(s) that would have exported an SVG/PNG were skipped; each is marked 'assetSkipped: true' in the tree and stays a leaf, exactly as the full export serializes it (structure, layout and tokens are unaffected). The per-root reference screenshot is still captured \u2014 it is one render per exported root, not per node.`;
  function manifestOf(r) {
    const note = r.reads.skipAssets && r.stats.assetsSkipped ? SKIP_ASSETS_NOTE(r.stats.assetsSkipped) : null;
    const all = r.warningLines();
    const reads = Object.keys(r.reads).filter((k) => r.reads[k]);
    return { ...r.stats, skipped: r.stats.truncated + r.stats.unreadable, reads, warnings: note ? all.concat(note) : all };
  }
  var current = null;
  var last = null;
  function install(r) {
    if (current && current !== r) current.release();
    current = r;
    last = r;
    return r;
  }
  function openRun(info) {
    return install(new Run(info));
  }
  function closeRun(r) {
    r.release();
    if (current === r) current = null;
  }
  function activeRun() {
    return current && current.info ? current : null;
  }
  function run() {
    return current || install(new Run(null));
  }
  function claimRun(delivery) {
    if (current && current.info) {
      if (!current.claim(delivery)) throw new Error("one collector per run: '" + current.info.label + "' already has its read");
      return current;
    }
    const r = install(new Run(null));
    r.claim(delivery);
    return r;
  }
  function assetRetention() {
    return last ? { assets: last.assets.length, byContent: last.assetFiles.byContent.size, byName: last.assetFiles.byName.size } : { assets: 0, byContent: 0, byName: 0 };
  }

  // src/progress.ts
  var CANCELLED_MESSAGE = "export cancelled by the designer in Figma";
  var ABANDONED_MESSAGE = "export cancelled: the bridge request that asked for it was abandoned (its caller timed out, stalled out, or disconnected)";
  var CANCELLED = "__designTwinCancelled";
  var ABANDONED = "__designTwinAbandoned";
  function cancelledError() {
    const e = new Error(CANCELLED_MESSAGE);
    e[CANCELLED] = true;
    return e;
  }
  function abandonedError() {
    const e = new Error(ABANDONED_MESSAGE);
    e[CANCELLED] = true;
    e[ABANDONED] = true;
    return e;
  }
  function failureOf(e) {
    const m = !!e && typeof e === "object" ? e : {};
    return m[ABANDONED] === true ? "abandoned" : m[CANCELLED] === true ? "cancelled" : "failed";
  }
  var MIN_INTERVAL_MS = 250;
  function post(m) {
    try {
      if (figma && figma.ui && typeof figma.ui.postMessage === "function") figma.ui.postMessage(m);
    } catch (e) {
    }
  }
  function postRunBegin(info) {
    post({ type: "run-begin", source: info.source, label: info.label, ...ifDefined("requestId", info.requestId) });
  }
  function postRunEnd(threw) {
    post(threw === "abandoned" ? { type: "run-end", abandoned: true } : threw === "cancelled" ? { type: "run-end", cancelled: true } : threw === "failed" ? { type: "run-end", failed: true } : { type: "run-end" });
  }
  function postQueued(run2) {
    if (run2.source !== "bridge") return;
    post({ type: "progress", phase: "queued", source: "bridge", label: run2.label, ...ifDefined("requestId", run2.requestId) });
  }
  function postStarted(run2) {
    if (run2.source !== "bridge") return;
    post({ type: "progress", phase: "start", source: "bridge", label: run2.label, ...ifDefined("requestId", run2.requestId) });
  }
  function requestCancel() {
    const r = activeRun();
    if (!r || !r.info) return null;
    r.cancel = "designer";
    wake(r);
    return r.info;
  }
  function requestAbandon(matches) {
    const r = activeRun();
    if (!r || !r.info || !matches(r.info)) return null;
    if (r.cancel === null) r.cancel = "abandoned";
    wake(r);
    return r.info;
  }
  function wake(r) {
    const f = r.onCancel;
    r.onCancel = null;
    if (f) f();
  }
  function checkCancelled() {
    const r = activeRun();
    if (!r) return;
    if (r.cancel === "designer") throw cancelledError();
    if (r.cancel === "abandoned") throw abandonedError();
  }
  function progress(phase, extra, force) {
    const r = activeRun();
    if (!r || !r.info) return;
    const now = Date.now();
    if (!force && now - r.lastPost < MIN_INTERVAL_MS) return;
    r.lastPost = now;
    post({ type: "progress", phase, source: r.info.source, label: r.info.label, ...ifDefined("page", r.page), ...extra });
  }
  function enterPage(phase, index, of, name, pageId, extra) {
    const r = activeRun();
    if (!r) return;
    r.page = { index, of, name, ...ifDefined("pageId", pageId) };
    progress(phase, extra, true);
  }

  // src/state.ts
  var queuedRuns = /* @__PURE__ */ new Set();
  var runChain = Promise.resolve();
  var inChain = 0;
  function serializeRun(fn, run2) {
    return enqueue(fn, run2, true);
  }
  function scheduleRun(kind, fn, run2) {
    if (kind === "identity") return fn();
    return enqueue(fn, run2, kind === "exclusive");
  }
  function queueWork(fn) {
    return enqueue(fn, { source: "ui", label: "review" }, false);
  }
  function enqueue(fn, run2, bracketed) {
    const ticket = { run: run2, abandoned: false };
    queuedRuns.add(ticket);
    const waits = inChain > 0;
    if (waits) postQueued(run2);
    inChain++;
    const go = () => {
      queuedRuns.delete(ticket);
      if (ticket.abandoned) {
        inChain--;
        return Promise.reject(abandonedError());
      }
      if (!bracketed && waits) postStarted(run2);
      const ran = bracketed ? bracket(fn, run2) : Promise.resolve().then(fn);
      return ran.finally(() => {
        inChain--;
      });
    };
    const next = runChain.then(go, go);
    runChain = next.then(() => {
    }, () => {
    });
    return next;
  }
  function cancelBridgeRequest(id) {
    for (const t of queuedRuns) {
      if (t.run.source === "bridge" && t.run.requestId === id) {
        t.abandoned = true;
        return t.run;
      }
    }
    return requestAbandon((r) => r.source === "bridge" && r.requestId === id);
  }
  function cancelBridgeRuns() {
    let hit = 0;
    for (const t of queuedRuns) {
      if (t.run.source === "bridge" && !t.abandoned) {
        t.abandoned = true;
        hit++;
      }
    }
    if (requestAbandon((r) => r.source === "bridge")) hit++;
    return hit;
  }
  async function bracket(fn, run2) {
    const ctx = openRun(run2);
    postRunBegin(run2);
    let threw;
    try {
      return await fn();
    } catch (e) {
      threw = failureOf(e);
      throw e;
    } finally {
      closeRun(ctx);
      postRunEnd(threw);
    }
  }
  async function loadAllPages(consequence, sink) {
    if (!figma.loadAllPagesAsync) return;
    try {
      await figma.loadAllPagesAsync();
    } catch (e) {
      sink("loadAllPagesAsync failed (" + consequence + "): " + errMsg(e));
    }
  }

  // ../bridge/src/node-id.ts
  var ID = "[A-Za-z0-9%:;_-]+";
  var NODE_ID_RE = new RegExp("node-id=(" + ID + ")");
  function decode(s) {
    try {
      return decodeURIComponent(s);
    } catch (e) {
      return s;
    }
  }
  var COLON_ID_RE = /^I?\d+:\d+(?:[;:]\d+:\d+)*$/;
  function isNodeId(s) {
    return COLON_ID_RE.test(s);
  }
  function normalizeNodeId(raw) {
    if (!raw) return void 0;
    const s = decode(String(raw).trim()).replace(/-/g, ":");
    return COLON_ID_RE.test(s) || /^\d+$/.test(s) ? s : void 0;
  }
  function parseNodeId(input) {
    if (!input) return void 0;
    const s = String(input).trim();
    try {
      const nid = new URL(s).searchParams.get("node-id");
      if (nid) return normalizeNodeId(nid);
    } catch (e) {
    }
    const m = s.match(NODE_ID_RE);
    if (m) return normalizeNodeId(m[1]);
    return normalizeNodeId(s);
  }
  function toNodeId(raw) {
    return parseNodeId(raw) || (raw == null ? "" : String(raw));
  }

  // ../bridge/src/name-match.ts
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    let last3 = b.length;
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      let diag = i - 1;
      let left = i;
      for (const [k, up] of row.slice(1).entries()) {
        const cur = Math.min(up + 1, left + 1, diag + (a[i - 1] === b[k] ? 0 : 1));
        next.push(cur);
        diag = up;
        left = cur;
      }
      row = next;
      last3 = left;
    }
    return last3;
  }
  var MAX_CANDIDATES = 3;
  function nearestNames(ref2, names, max = MAX_CANDIDATES) {
    const r = ref2.toLowerCase();
    const scored = [...new Set(names)].map((n, i) => {
      const l = n.toLowerCase();
      return { n, i, contains: l.includes(r) || r.includes(l) ? 0 : 1, d: distance(r, l) };
    });
    scored.sort((a, b) => a.contains - b.contains || a.d - b.d || a.i - b.i);
    return scored.slice(0, max).map((s) => s.n);
  }
  function matchByName(ref2, items, name, exact = () => []) {
    const byId = items.filter((t) => exact(t).includes(ref2));
    if (byId.length === 1 && byId[0] !== void 0) return { kind: "one", item: byId[0] };
    const byName2 = items.filter((t) => name(t) === ref2);
    if (byName2.length === 1 && byName2[0] !== void 0) return { kind: "one", item: byName2[0] };
    if (byName2.length > 1) return { kind: "many", matches: byName2 };
    return { kind: "none", candidates: nearestNames(ref2, items.map(name)) };
  }
  function quoteList(names) {
    return names.map((n) => "'" + n + "'").join(", ");
  }

  // ../bridge/src/component-spec.ts
  var PROP_REF_TYPES = {
    characters: "TEXT",
    visible: "BOOLEAN",
    mainComponent: "INSTANCE_SWAP"
  };
  var PROP_REF_FIELDS = ["characters", "visible", "mainComponent"];
  var RESERVED_KEY_PREFIX = "dtwin/";
  var componentKey = (name) => RESERVED_KEY_PREFIX + "component:" + name;
  var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var at = (path, name) => path + "[" + JSON.stringify(name) + "]";
  function componentRootOf(spec) {
    if (!isObj(spec) || spec.type !== "COMPONENT" && spec.type !== "COMPONENT_SET") return null;
    return { type: spec.type, name: typeof spec.name === "string" ? spec.name : "" };
  }
  function propDefsOf(spec) {
    const p = spec.props;
    if (!isObj(p)) return [];
    const out = [];
    for (const k of Object.keys(p)) {
      const d = p[k];
      if (!isObj(d) || d.type !== "TEXT" && d.type !== "BOOLEAN" && d.type !== "INSTANCE_SWAP") continue;
      const def = { type: d.type, default: typeof d.default === "boolean" ? d.default : String(d.default) };
      if (Array.isArray(d.preferredValues)) def.preferredValues = d.preferredValues.filter((x) => typeof x === "string");
      out.push([k, def]);
    }
    return out;
  }
  function propDefComponents(spec) {
    const out = [];
    const add = (n) => {
      if (out.indexOf(n) < 0) out.push(n);
    };
    for (const [, d] of propDefsOf(spec)) {
      if (d.type !== "INSTANCE_SWAP") continue;
      if (typeof d.default === "string") add(d.default);
      for (const p of d.preferredValues || []) add(p);
    }
    return out;
  }
  var DEF_FIELDS = ["type", "default", "preferredValues"];
  var PROTO_NAME = "'__proto__' cannot be a property name (Figma's message passing drops that key); pick another name";
  function propDefsProblems(v, path, columns) {
    const out = [];
    if (!isObj(v)) return [path + ": on a component, `props` declares its properties \u2014 an object of property name \u2192 {type, default}"];
    for (const name of Object.keys(v)) {
      const d = v[name];
      if (d === void 0) continue;
      const p = at(path, name);
      if (!name.trim()) {
        out.push(path + ": has an empty property name");
        continue;
      }
      if (name === "__proto__") {
        out.push(p + ": " + PROTO_NAME);
        continue;
      }
      if (name.trim() !== name || !name) {
        out.push(p + ": a property's name cannot be empty or start or end with a space");
        continue;
      }
      if (name.indexOf("#") >= 0) {
        out.push(p + ": a property's name cannot hold '#' (Figma keeps it for the property's id)");
        continue;
      }
      if (columns.indexOf(name) >= 0) {
        out.push(p + ": '" + name + "' is a column of the variant table (a VARIANT property) already; give this property another name");
        continue;
      }
      if (!isObj(d)) {
        out.push(p + ": must be a definition {type, default} (TEXT, BOOLEAN or INSTANCE_SWAP)");
        continue;
      }
      for (const k of Object.keys(d)) {
        if (d[k] === void 0 || DEF_FIELDS.indexOf(k) >= 0) continue;
        const near6 = nearestNames(k, DEF_FIELDS);
        out.push(p + "." + k + ": not a field of a property definition" + (near6.length ? "; closest: " + quoteList(near6) : "") + " (it takes type, default, preferredValues)");
      }
      const t = d.type;
      if (t === "VARIANT") {
        out.push(p + ".type: a VARIANT property comes from the variant table (a COMPONENT_SET root's `columns` and `rows`), never from `props`");
        continue;
      }
      if (t === "SLOT") {
        out.push(p + ".type: a SLOT property cannot be written yet (TEXT, BOOLEAN and INSTANCE_SWAP can)");
        continue;
      }
      if (t !== "TEXT" && t !== "BOOLEAN" && t !== "INSTANCE_SWAP") {
        out.push(p + ".type: must be one of TEXT | BOOLEAN | INSTANCE_SWAP");
        continue;
      }
      const def = d.default;
      if (def === void 0) out.push(p + ": is missing default (" + (t === "TEXT" ? "the text an instance shows unless it sets its own" : t === "BOOLEAN" ? "true or false" : "the component an instance shows: its name, key or id") + ")");
      else if (t === "TEXT" && typeof def !== "string") out.push(p + ".default: a TEXT property's default is a string");
      else if (t === "BOOLEAN" && typeof def !== "boolean") out.push(p + ".default: a BOOLEAN property's default is true or false");
      else if (t === "INSTANCE_SWAP" && (typeof def !== "string" || !def.trim())) out.push(p + ".default: an INSTANCE_SWAP property's default is a component (its exact name, key or id)");
      const pv = d.preferredValues;
      if (pv !== void 0) {
        if (t !== "INSTANCE_SWAP") out.push(p + ".preferredValues: only an INSTANCE_SWAP property suggests components");
        else if (!Array.isArray(pv) || !pv.length || !pv.every((x) => typeof x === "string" && x.trim().length > 0)) out.push(p + ".preferredValues: must be a non-empty list of components (each its exact name, key or id)");
      }
    }
    return out;
  }
  function propRefsShape(v) {
    if (!isObj(v)) return "must be an object {characters?, visible?, mainComponent?} of the property each field follows";
    const fields2 = PROP_REF_FIELDS;
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (x === void 0) continue;
      if (fields2.indexOf(k) < 0) {
        const near6 = nearestNames(k, fields2);
        return "." + k + ": not a field a property drives" + (near6.length ? "; closest: " + quoteList(near6) : "") + " (characters, visible, mainComponent)";
      }
      if (typeof x !== "string" || !x.trim()) return "." + k + " must be a property's name (as the component root's `props` declares it)";
    }
    return null;
  }
  function variantColumns(name) {
    return name.split(", ").map((part) => {
      const i = part.indexOf("=");
      return i > 0 ? part.slice(0, i) : part;
    });
  }

  // ../bridge/src/tree-expand.ts
  var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  var REPEAT_FIELDS = ["use", "fragments", "rows", "columns", "variant"];
  var NOT_EDITED = ["use", "fragments", "edits", "key"];
  var VARIANT_FIXED = {
    type: "every variant is a COMPONENT",
    name: "a variant's name is its row's values",
    children: "a variant's layers come from `variant`; change one with `edits` (its layer name \u2192 fields)",
    variant: "it is the set's",
    rows: "it is the set's",
    columns: "it is the set's",
    fragments: "fragments are defined once, on the spec's root",
    use: "a variant is not a fragment",
    key: "a component's name is its key",
    props: "the set declares the properties (the root's `props`)",
    component: "a variant is not an instance"
  };
  function put(o, k, v) {
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  function copy(v) {
    if (Array.isArray(v)) return v.map(copy);
    if (!isObj2(v)) return v;
    const out = {};
    for (const k of Object.keys(v)) put(out, k, copy(v[k]));
    return out;
  }
  var MAX_EXPANDED_BYTES = 16 * 1024 * 1024;
  function jsonBytes(v) {
    try {
      return JSON.stringify(v).length;
    } catch {
      return 0;
    }
  }
  function repeats(v, depth) {
    if (depth > 200) return true;
    if (Array.isArray(v)) return v.some((x) => repeats(x, depth + 1));
    if (!isObj2(v)) return false;
    for (const k of REPEAT_FIELDS) if (v[k] !== void 0) return true;
    return Array.isArray(v.children) && v.children.some((c) => repeats(c, depth + 1));
  }
  function layersOf(n, out) {
    if (!isObj2(n)) return out;
    out.push(n);
    if (Array.isArray(n.children)) for (const c of n.children) layersOf(c, out);
    return out;
  }
  var propValue = (v) => typeof v === "string" || typeof v === "boolean";
  function expandTree(spec, maxNodes) {
    const labels = /* @__PURE__ */ new Map();
    const problems = [];
    const warnings = [];
    if (!isObj2(spec) || !repeats(spec, 0)) return { tree: spec, problems, warnings, labels };
    const say2 = (m) => {
      problems.push(m);
    };
    const fragments = {};
    const defs = spec.fragments;
    if (defs !== void 0) {
      if (!isObj2(defs)) say2("tree.fragments: must be an object of fragment name \u2192 node spec");
      else for (const name of Object.keys(defs)) {
        const f = defs[name];
        const at3 = "tree.fragments[" + JSON.stringify(name) + "]";
        if (!name.trim()) say2("tree.fragments: a fragment name must be a non-empty string");
        else if (!isObj2(f)) say2(at3 + ": must be a node spec");
        else if (f.key !== void 0) say2(at3 + ".key: a key names a whole result, so only the spec's root carries it");
        else put(fragments, name, f);
      }
    }
    const used = /* @__PURE__ */ new Set();
    let count2 = 0;
    let tooMany = false;
    let bytes = 0;
    let tooBig = false;
    const sizes = /* @__PURE__ */ new Map();
    const sizeOf2 = (v) => {
      let got = sizes.get(v);
      if (!got) {
        got = { nodes: layersOf(v, []).length, bytes: jsonBytes(v) };
        sizes.set(v, got);
      }
      return got;
    };
    const affords = (v) => {
      const z = sizeOf2(v);
      if (count2 + z.nodes > maxNodes) {
        tooMany = true;
        return false;
      }
      if (bytes + z.bytes > MAX_EXPANDED_BYTES) {
        tooBig = true;
        return false;
      }
      bytes += z.bytes;
      return true;
    };
    const applyEdits = (layers, edits, path, of, inWhat) => {
      if (!isObj2(edits)) {
        say2(path + ": must be an object of a layer name " + inWhat + " \u2192 the fields it changes");
        return;
      }
      for (const layer of Object.keys(edits)) {
        const fields2 = edits[layer];
        const at3 = path + "[" + JSON.stringify(layer) + "]";
        if (!isObj2(fields2)) {
          say2(at3 + ": must be an object of the fields to change");
          continue;
        }
        const hits = layers.filter((l) => l.name === layer);
        if (hits.length !== 1) {
          const names = layers.map((l) => l.name).filter((x) => typeof x === "string");
          say2(at3 + ": " + (hits.length ? "matches " + hits.length + " layers of " + of + "; give them different names" : "no layer of " + of + " has that name" + (nearestNames(layer, names).length ? "; closest: " + quoteList(nearestNames(layer, names)) : "")));
          continue;
        }
        const target = hits[0];
        if (!target) continue;
        for (const k of Object.keys(fields2)) {
          if (NOT_EDITED.indexOf(k) >= 0) {
            say2(at3 + "." + k + ": an edit changes a layer's fields; `" + k + "` cannot be edited");
            continue;
          }
          const v = fields2[k];
          if (v === null) delete target[k];
          else if (v !== void 0) put(target, k, copy(v));
        }
      }
    };
    const expand = (n, path, stack, isRoot) => {
      if (tooMany || tooBig) return [];
      if (!isObj2(n)) return [n];
      if (!isRoot && n.fragments !== void 0) say2(path + ".fragments: fragments are defined once, on the spec's root");
      if (isRoot && n.type === "COMPONENT_SET") return variants(n, path, stack);
      if (isRoot && n.type === "COMPONENT" && (n.variant !== void 0 || n.rows !== void 0 || n.columns !== void 0)) {
        say2(path + ': a variant table (`variant`, `columns`, `rows`) makes a COMPONENT_SET; give the root `type: "COMPONENT_SET"`, or leave the table out for one component');
        return [];
      }
      if (n.variant !== void 0) say2(path + ".variant: the base of a variant table, which only a COMPONENT_SET root has");
      if (n.use !== void 0) return place3(n, path, stack, isRoot);
      if (n.rows !== void 0) return spread(n, path);
      if (n.columns !== void 0) say2(path + ".columns: names the values of each row in `rows`, which this node does not have");
      if (++count2 > maxNodes) {
        tooMany = true;
        return [];
      }
      const out = {};
      for (const k of Object.keys(n)) if (k !== "fragments" && k !== "children") put(out, k, copy(n[k]));
      if (Array.isArray(n.children)) {
        const kids2 = [];
        n.children.forEach((c, i) => {
          for (const x of expand(c, path + ".children[" + i + "]", stack, false)) kids2.push(x);
        });
        out.children = kids2;
      } else if (n.children !== void 0) out.children = copy(n.children);
      labels.set(out, path);
      return [out];
    };
    const place3 = (n, path, stack, isRoot) => {
      const name = n.use;
      if (typeof name !== "string" || !name.trim()) {
        say2(path + ".use: must be a fragment's name");
        return [];
      }
      if (!own(fragments, name)) {
        const near6 = nearestNames(name, Object.keys(fragments));
        say2(path + ".use: no fragment '" + name + "'" + (near6.length ? "; closest: " + quoteList(near6) : "; define it under the root's `fragments`"));
        return [];
      }
      if (stack.indexOf(name) >= 0) {
        say2(path + ".use: fragment '" + name + "' uses itself (" + stack.concat(name).map((s) => "'" + s + "'").join(" \u2192 ") + ")");
        return [];
      }
      used.add(name);
      if (n.children !== void 0) say2(path + ".children: a fragment's layers come from the fragment; change one with `edits` (its layer name \u2192 fields)");
      if (n.rows !== void 0 || n.columns !== void 0) say2(path + ": `rows` is on an instance (a node with `component`), not on a fragment");
      if (!affords(fragments[name])) return [];
      const body = copy(fragments[name]);
      if (!isObj2(body)) return [];
      if (n.edits !== void 0) applyEdits(layersOf(body, []), n.edits, path + ".edits", "fragment '" + name + "'", "in the fragment");
      for (const k of Object.keys(n)) {
        if (k === "use" || k === "edits" || k === "children" || k === "fragments" && isRoot) continue;
        if (n[k] !== void 0) put(body, k, copy(n[k]));
      }
      if (isRoot && (body.type === "COMPONENT" || body.type === "COMPONENT_SET")) {
        say2(path + ": a component is written at the root itself (`type`, `name`, its fields), not placed from a fragment");
        return [];
      }
      return expand(body, path + " (fragment '" + name + "')", stack.concat(name), isRoot);
    };
    const variants = (n, path, stack) => {
      const before = problems.length;
      const base2 = n.variant;
      const cols = n.columns;
      const rows = n.rows;
      if (n.children !== void 0) say2(path + ".children: a component set's variants come from its table: `variant` (what every variant starts from), `columns` and one row of values per variant");
      if (n.use !== void 0) say2(path + ".use: a component set is not a fragment");
      if (!isObj2(base2)) say2(path + ".variant: must be the node spec every variant starts from (a component's own fields and its `children`)");
      else {
        if (base2.type !== void 0 && base2.type !== "COMPONENT") say2(path + ".variant.type: every variant is a COMPONENT, so the field is not needed");
        if (base2.name !== void 0) say2(path + ".variant.name: a variant's name is its row's values (\"Size=md, State=default\"); leave `name` out");
        if (base2.handle !== void 0) say2(path + '.variant.handle: a handle names one variant, and every variant starts from the base; give it in that row\'s object (`["md", "default", {"handle": "primary"}]`)');
        for (const k of ["key", "props", "use", "rows", "columns", "fragments", "variant", "component"]) {
          const why = VARIANT_FIXED[k];
          if (base2[k] !== void 0 && why !== void 0) say2(path + ".variant." + k + ": not on a variant \u2014 " + why);
        }
      }
      if (!Array.isArray(cols) || !cols.length || !cols.every((c) => typeof c === "string" && c.trim().length > 0)) say2(path + '.columns: must be a non-empty list of the variant properties, e.g. ["Size", "State"]');
      else {
        if (new Set(cols).size !== cols.length) say2(path + ".columns: names a property twice");
        const padded = cols.findIndex((c) => String(c).trim() !== c);
        if (padded >= 0) say2(path + ".columns[" + padded + "]: a variant property's name cannot start or end with a space");
        const proto = cols.indexOf("__proto__");
        if (proto >= 0) say2(path + ".columns[" + proto + "]: " + PROTO_NAME);
        const odd = cols.findIndex((c) => /[=,]/.test(String(c)));
        if (odd >= 0) say2(path + ".columns[" + odd + `]: a variant property's name cannot hold '=' or ',' (Figma writes a variant's name as "Size=md, State=default")`);
      }
      if (!Array.isArray(rows) || !rows.length) say2(path + ".rows: must be a non-empty list of rows, each its variant's values in column order (and, last, an optional object of the fields that variant changes)");
      if (problems.length !== before || !isObj2(base2) || !Array.isArray(cols) || !Array.isArray(rows)) return [];
      const names = cols.map(String);
      const seen = /* @__PURE__ */ new Map();
      const kids2 = [];
      const table = rows;
      table.forEach((row, i) => {
        const r = path + ".rows[" + i + "]";
        const shape = "a list of " + names.length + " value" + (names.length === 1 ? "" : "s") + ", one per column (" + quoteList(names) + "), then optionally an object of the fields this variant changes";
        if (!Array.isArray(row)) {
          say2(r + ": must be " + shape);
          return;
        }
        const cells = row;
        const last3 = cells[names.length];
        const over = cells.length === names.length + 1 && isObj2(last3) ? last3 : null;
        if (cells.length !== names.length && !over) {
          say2(r + ": must be " + shape);
          return;
        }
        const values2 = cells.slice(0, names.length);
        const bad = values2.findIndex((v2) => typeof v2 !== "string" || !v2.trim() || v2.trim() !== v2 || /[=,]/.test(v2));
        if (bad >= 0) {
          const v2 = values2[bad];
          say2(r + "[" + bad + "]: " + (typeof v2 !== "string" ? "must be a string (the variant's value of '" + String(names[bad]) + "')" : !v2.trim() ? "must be a non-empty value" : v2.trim() !== v2 ? "cannot start or end with a space (Figma trims a variant's values)" : `cannot hold '=' or ',' (Figma writes a variant's name as "Size=md, State=default")`));
          return;
        }
        const name = names.map((c, j) => c + "=" + String(values2[j])).join(", ");
        const dup = seen.get(name);
        if (dup !== void 0) {
          say2(r + ": " + name + " is rows[" + dup + "]'s combination too; each variant needs its own");
          return;
        }
        seen.set(name, i);
        if (!affords(base2)) return;
        const v = copy(base2);
        if (!isObj2(v)) return;
        put(v, "type", "COMPONENT");
        put(v, "name", name);
        if (over) {
          for (const k of Object.keys(over)) {
            const x = over[k];
            if (k === "edits" || x === void 0) continue;
            const why = own(VARIANT_FIXED, k) ? VARIANT_FIXED[k] : void 0;
            if (why !== void 0) {
              say2(r + "." + k + ": a row cannot change it \u2014 " + why);
              continue;
            }
            if (x === null) delete v[k];
            else put(v, k, copy(x));
          }
          if (over.edits !== void 0) applyEdits(layersOf(v, []).slice(1), over.edits, r + ".edits", "the base `variant`", "in the base `variant`");
        }
        for (const x of expand(v, r + " (variant '" + name + "')", stack, false)) kids2.push(x);
      });
      if (++count2 > maxNodes) {
        tooMany = true;
        return [];
      }
      const out = {};
      for (const k of Object.keys(n)) if (k !== "variant" && k !== "rows" && k !== "columns" && k !== "children" && k !== "fragments") put(out, k, copy(n[k]));
      out.children = kids2;
      labels.set(out, path);
      return [out];
    };
    const spread = (n, path) => {
      const at3 = path + ".rows";
      if (n.component === void 0 || n.type !== void 0 && n.type !== "INSTANCE") {
        say2(at3 + ": a row table is on an instance (a node with `component`); repeat other parts with a fragment (`use`)");
        return [];
      }
      if (n.handle !== void 0) say2(path + ".handle: a handle names one node, and a row table makes several; leave it out");
      if (n.children !== void 0) say2(path + ".children: an instance's layers come from its component");
      const cols = n.columns;
      if (cols !== void 0 && (!Array.isArray(cols) || !cols.length || !cols.every((c) => typeof c === "string" && c.trim().length > 0))) {
        say2(path + ".columns: must be a non-empty list of property names");
        return [];
      }
      if (Array.isArray(cols) && new Set(cols).size !== cols.length) {
        say2(path + ".columns: names a property twice");
        return [];
      }
      const rows = n.rows;
      if (!Array.isArray(rows) || !rows.length) {
        say2(at3 + ": must be a non-empty list of rows" + (Array.isArray(cols) ? " (each a list of values, one per column)" : " (each an object of property name \u2192 value)"));
        return [];
      }
      if (n.props !== void 0 && !isObj2(n.props)) {
        say2(path + ".props: must be an object of property name \u2192 value (the values every row shares)");
        return [];
      }
      const base2 = isObj2(n.props) ? n.props : {};
      const out = [];
      rows.forEach((row, i) => {
        const r = at3 + "[" + i + "]";
        let props = null;
        if (Array.isArray(cols)) {
          if (!Array.isArray(row) || row.length !== cols.length) {
            say2(r + ": must be a list of " + cols.length + " value" + (cols.length === 1 ? "" : "s") + ", one per column (" + quoteList(cols.map(String)) + ")");
            return;
          }
          const bad = row.findIndex((v) => !propValue(v));
          if (bad >= 0) {
            say2(r + "[" + bad + "]: must be a string (a variant's value, a text) or a boolean");
            return;
          }
          props = {};
          for (const [j, c] of cols.entries()) put(props, String(c), row[j]);
        } else {
          if (!isObj2(row)) {
            say2(r + ": must be an object of property name \u2192 value (or give `columns` and a list of values)");
            return;
          }
          const bad = Object.keys(row).find((k) => !propValue(row[k]) || !k.trim());
          if (bad !== void 0) {
            say2(r + (bad.trim() ? "." + bad + ": must be a string (a variant's value, a text) or a boolean" : ": has an empty property name"));
            return;
          }
          props = row;
        }
        if (++count2 > maxNodes) {
          tooMany = true;
          return;
        }
        const inst = {};
        for (const k of Object.keys(n)) if (k !== "rows" && k !== "columns" && k !== "props" && k !== "handle") put(inst, k, copy(n[k]));
        const merged = {};
        for (const src of [base2, props]) for (const k of Object.keys(src)) put(merged, k, copy(src[k]));
        inst.props = merged;
        labels.set(inst, r);
        out.push(inst);
      });
      return out;
    };
    const [root] = expand(spec, "tree", [], true);
    if (tooMany) say2("tree: more than " + maxNodes + " nodes once its fragments and rows are expanded \u2014 send a large screen as several trees");
    else if (tooBig) say2("tree: more than " + MAX_EXPANDED_BYTES + " bytes once its fragments are placed (each place copies the fragment whole) \u2014 make the repeated part smaller, or send the screen as several trees");
    for (const name of Object.keys(fragments)) if (!used.has(name)) warnings.push("tree.fragments[" + JSON.stringify(name) + "]: no node uses it, so it is not built");
    return { tree: root === void 0 ? {} : root, problems, warnings, labels };
  }

  // ../bridge/src/image-spec.ts
  var IMAGE_HASH = /^[0-9a-f]{40}$/;
  var IMAGE_ID = /^[0-9a-f]{64}$/;
  var IMAGE_BYTES_REASON = "an image is a path on disk (`file`, read by the server) or the hash of an image already in the file (`hash`); its bytes never go in a spec";
  var IMAGE_BYTES_KEYS = ["data", "bytes", "base64", "src", "url"];
  var isObj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var isInlineOrUrl = (v) => /^\s*data:/i.test(v) || /^\s*[a-z][a-z0-9+.-]*:\/\//i.test(v);
  var MAX_IMAGE_PATH = 1024;
  var isBareBase64 = (v) => {
    const s = v.trim();
    return /^(iVBORw0KGgo|\/9j\/|R0lGOD)/.test(s) || s.length >= 64 && s.indexOf(".") < 0 && /^[A-Za-z0-9+/\s]+={0,2}$/.test(s);
  };
  var isImagePaint = (v) => isObj3(v) && v.type === "image";
  var PAINT_LISTS = ["fills", "paints"];
  function imagePaintsIn(v, at3) {
    const out = [];
    const walk = (x, p) => {
      if (Array.isArray(x)) {
        for (let i = 0; i < x.length; i++) walk(x[i], p + "[" + i + "]");
        return;
      }
      if (!isObj3(x)) return;
      for (const k of Object.keys(x)) {
        const val = x[k];
        const kp = p + "." + k;
        if (PAINT_LISTS.indexOf(k) >= 0 && Array.isArray(val)) {
          for (let i = 0; i < val.length; i++) {
            const paint = val[i];
            if (isImagePaint(paint)) out.push({ paint, path: kp + "[" + i + "]" });
          }
          continue;
        }
        walk(val, kp);
      }
    };
    walk(v, at3);
    return out;
  }
  function inlineImageProblem(p) {
    for (const k of IMAGE_BYTES_KEYS) if (p[k] !== void 0) return "." + k + ": " + IMAGE_BYTES_REASON;
    for (const k of ["file", "hash"]) {
      const v = p[k];
      if (typeof v === "string" && isInlineOrUrl(v)) return "." + k + ": is " + (/^\s*data:/i.test(v) ? "a data: URI" : "a URL") + "; " + IMAGE_BYTES_REASON;
    }
    const f = p.file;
    if (typeof f === "string" && isBareBase64(f)) return ".file: is base64 text, not a path; " + IMAGE_BYTES_REASON;
    if (typeof f === "string" && f.length > MAX_IMAGE_PATH) return ".file: is " + f.length + " characters, longer than a path (" + MAX_IMAGE_PATH + "); " + IMAGE_BYTES_REASON;
    return null;
  }
  function imageTableError(v) {
    if (v === void 0) return null;
    if (!isObj3(v)) return "`images` is not an object of image id \u2192 base64 bytes";
    for (const k of Object.keys(v)) {
      if (!IMAGE_ID.test(k)) return "`images` has a key that is not an image id (the sha-256 of its bytes, 64 lowercase hex characters)";
      const b = v[k];
      if (typeof b !== "string" || !b.length || !/^[A-Za-z0-9+/]*={0,2}$/.test(b)) return "`images." + k + "` is not base64 text";
    }
    return null;
  }

  // ../bridge/src/place-spec.ts
  var MAX_NEW_PAGES = 10;
  var MAX_NEW_SECTIONS = 25;
  var SECTION_PAD = 80;
  var CREATE_TREE_ONLY = ["section", "createPage", "createSection"];
  var ID_LIKE = /^I?\d+[:-]\d+(;\d+[:-]\d+)*$/;
  function newNameError(name, what, at3) {
    if (!name.trim()) return "`" + at3 + "." + what + "`: a " + what + " to make needs a name";
    if (name !== name.trim()) return "`" + at3 + "." + what + "`: '" + name + "' has spaces at its start or end; a " + what + " is matched by its exact name, so make it without them";
    if (ID_LIKE.test(name)) return "`" + at3 + "." + what + "`: '" + name + "' looks like a node id, not a name; a " + what + " to make needs a name";
    return null;
  }
  function placeError(o, at3) {
    for (const k of CREATE_TREE_ONLY) {
      if (o[k] !== void 0 && o.op !== "createTree") return "`" + at3 + "." + k + "`: only a createTree lands in a section or makes a page or section (`section`, `createPage`, `createSection`)";
    }
    if (o.op !== "createTree") return null;
    const page = typeof o.page === "string" ? o.page : void 0;
    const section = typeof o.section === "string" ? o.section : void 0;
    if (o.createPage === true && page === void 0) return "`" + at3 + ".createPage` needs `page`: the name of the page to make (it is made when the file has no page of that name)";
    if (o.createSection === true && section === void 0) return "`" + at3 + ".createSection` needs `section`: the name of the section to make (it is made when the page has no section of that name)";
    if (section !== void 0 && !section.trim()) return "`" + at3 + ".section` must be a non-empty name or id";
    if (o.createPage === true && page !== void 0) {
      const e = newNameError(page, "page", at3);
      if (e) return e;
    }
    if (o.createSection === true && section !== void 0) {
      const e = newNameError(section, "section", at3);
      if (e) return e;
    }
    return null;
  }
  var nodeIdLike = (ref2) => /^\d+:\d+$/.test(ref2);
  var idLike = (ref2) => ID_LIKE.test(ref2);
  function describePlace(p) {
    const page = p.page !== void 0 ? "on page '" + p.page + "'" + (p.createPage === true ? " (made when the file has none)" : "") : p.section !== void 0 && nodeIdLike(p.section) ? "on the page that holds it" : "on the current page";
    return p.section !== void 0 ? "in section '" + p.section + "'" + (p.createSection === true ? " (made when the page has none)" : "") + " " + page : page;
  }

  // ../bridge/src/svg-expand.ts
  var MAX_SVG_REFERENCED = 5e4;
  var CAP = 1e9;
  var FILL = 1;
  var STROKE = 2;
  var START = 3;
  var END = 4;
  var MID = 5;
  var OTHER = 6;
  var CLIP = 7;
  var MASK = 8;
  var OWN = 9;
  var STRIDE = 10;
  var ALL_SLOTS = 1022;
  var adds = (slot) => slot === OTHER || slot === OWN;
  var HIDDEN = /* @__PURE__ */ new Set(["defs", "symbol", "clipPath", "mask", "pattern", "marker", "linearGradient", "radialGradient", "filter"]);
  var FREE = /* @__PURE__ */ new Set(["lineargradient", "radialgradient", "filter"]);
  var NOT_PAINTED = /* @__PURE__ */ new Set(["svg", "g", "defs", "symbol", "clippath", "mask", "pattern", "marker", "lineargradient", "radialgradient", "filter", "stop", "style", "title", "desc", "metadata", "a", "switch"]);
  var holder = () => ({ refs: [], pass: 0, set: 0 });
  var localOf = (name) => name.slice(name.lastIndexOf(":") + 1).toLowerCase();
  function slotOf(prop) {
    if (prop === "fill") return FILL;
    if (prop === "stroke") return STROKE;
    if (prop === "marker-start") return START;
    if (prop === "marker-end") return END;
    if (prop === "marker" || prop === "marker-mid") return MID;
    if (prop === "clip-path") return CLIP;
    if (/^(-webkit-)?mask(-image)?$/.test(prop)) return MASK;
    if (/^(filter|-webkit-clip-path|(-webkit-)?mask-.*)$/.test(prop)) return OWN;
    return OTHER;
  }
  function idsOf(ref2) {
    const id = ref2.trim();
    if (id.indexOf("%") < 0) return [id];
    try {
      return [id, decodeURIComponent(id).trim()];
    } catch {
      return [id];
    }
  }
  function urlIds(value) {
    const out = [];
    const re = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))/gi;
    let m;
    while ((m = re.exec(value)) !== null) {
      const t = (m[1] || m[2] || m[3] || "").replace(/^[\s"']+/, "").trim();
      if (t.charAt(0) === "#") out.push(...idsOf(t.slice(1)));
    }
    return out;
  }
  function vertices(prop, value) {
    const nums = (s) => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).length;
    if (prop === "points") return Math.ceil(nums(value) / 2);
    const per = { h: 1, v: 1, m: 2, l: 2, t: 2, q: 4, s: 4, c: 6, a: 5 };
    let n = 0;
    const re = /([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi;
    let m;
    while ((m = re.exec(value)) !== null) n += Math.max(1, Math.ceil(nums(m[2] || "") / (per[(m[1] || "").toLowerCase()] || 1)));
    return n;
  }
  var PASSES = /\b(?:inherit|unset|revert|revert-layer)\b|var\s*\(/i;
  var PAINT = /^(?:none|currentcolor|transparent|black|white|#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|url\(\s*(?:"#[^"]+"|'#[^']+'|#[^"'()\s]+)\s*\))$/i;
  function declare(h, prop, value, sure) {
    const slot = slotOf(prop);
    if (PASSES.test(value)) h.pass |= prop === "all" ? ALL_SLOTS : 1 << slot;
    else if (sure && (slot === FILL || slot === STROKE) && ASCII.test(value) && PAINT.test(value.replace(/!\s*important\s*$/i, "").trim())) h.set |= 1 << slot;
    if (/url/i.test(value)) for (const id of urlIds(value)) h.refs.push({ slot, id });
  }
  var CSS_SPACE = /[ \t\r\n\f]+/;
  var ASCII = /^[\x00-\x7f]*$/;
  var balanced = (s) => {
    let depth = 0;
    for (let k = 0; k < s.length; k++) {
      const c = s.charAt(k);
      if (c === "(") depth++;
      else if (c === ")") {
        if (--depth < 0) return false;
      } else if (c === "[" || c === "]") return false;
    }
    return depth === 0;
  };
  function readCss(css, inline, on) {
    let formed = true;
    let sure = true;
    let depth = 0;
    const re = /\/\*[^]*?(?:\*\/|$)|"[^"\n]*(?:["\n]|$)|'[^'\n]*(?:['\n]|$)|url\(\s*[^"')\s][^)]*\)?|[{};]/gi;
    let buf = "";
    let from = 0;
    const flush = () => {
      const colon = buf.indexOf(":");
      if (!balanced(buf)) formed = false;
      if (colon > 0) on.decl(buf.slice(0, colon).trim().toLowerCase(), buf.slice(colon + 1), sure && ASCII.test(buf));
      buf = "";
      sure = true;
    };
    let m;
    while ((m = re.exec(css)) !== null) {
      const t = m[0];
      buf += css.slice(from, m.index);
      from = m.index + t.length;
      if (t === "{") {
        if (inline || !balanced(buf)) formed = false;
        on.open(buf, sure);
        buf = "";
        sure = true;
        depth++;
      } else if (t === "}") {
        if (--depth < 0) formed = false;
        flush();
        on.close();
      } else if (t === ";") {
        if (!inline && depth <= 0 && !/^\s*@charset/i.test(buf)) formed = false;
        flush();
      } else if (t.startsWith("/*")) {
        if (sure && /^[ \t\r\n\f]*$/.test(buf)) buf = "";
        else sure = false;
      } else {
        const last3 = t.charAt(t.length - 1);
        if (/^url/i.test(t) ? last3 !== ")" : t.length < 2 || last3 !== t.charAt(0)) formed = false;
        buf += t;
      }
    }
    buf += css.slice(from);
    if (!inline && (depth !== 0 || buf.trim() !== "")) formed = false;
    flush();
    return formed;
  }
  var MAX_SELECTOR_TESTS = 2e5;
  var MAX_ANCESTOR_TESTS = 5e5;
  var EXACT = /^(?:(?:[a-z]+|[a-z]*(?:[.#]-?[A-Za-z_][\w-]*)+)[ \t\r\n\f]+)?(?:[a-z]+|[a-z]*(?:[.#]-?[A-Za-z_][\w-]*)+)$/;
  function namesIn(compound) {
    const own4 = (compound.slice(compound.lastIndexOf("|") + 1).split(":")[0] || "").replace(/^\*/, "");
    const names = own4.match(/[.#][^.#]+/g) || [];
    const tag = /^[^.#]+/.exec(own4);
    if (tag && !/^(from|to)$/i.test(tag[0])) names.push(tag[0].toLowerCase());
    return names;
  }
  function selectorsOf(prelude) {
    const out = [];
    if (/[()[\]&@%"']/.test(prelude)) return [{ names: ["*"], above: [], exact: false }];
    const list = prelude.split(",").map((s) => s.replace(/^[ \t\r\n\f]+/, "").split(CSS_SPACE).filter((p) => p !== "").join(" "));
    const exact = list.every((s) => s.length < 1e3 && EXACT.test(s));
    for (const sel of list) {
      const parts = sel.split("<!--").join(" ").split("-->").join(" ").trim().split(/([ >+~]+)/);
      const names = namesIn(parts[parts.length - 1] || "");
      const above = [];
      for (let k = 0; k + 2 < parts.length; k += 2) {
        if (/[+~]/.test(parts[k + 1] || "")) continue;
        const of = namesIn(parts[k] || "");
        if (of.length) above.push(of);
      }
      out.push({ names: names.length ? names : ["*"], above, exact });
    }
    return out;
  }
  function expansionProblem(els, sheets, maxDrawn) {
    const n = els.length;
    const locals = els.map((e) => localOf(e.name));
    const kids2 = els.map(() => []);
    const holders = els.map(holder);
    const hrefs = els.map(() => /* @__PURE__ */ new Set());
    const ids = /* @__PURE__ */ new Map();
    let marked = false;
    let sheetVertices = 0;
    const keys = /* @__PURE__ */ new Map();
    const readSheet = ({ css, plain: plain2 }) => {
      const top = holders.length;
      holders.push(holder());
      const open2 = [];
      const made2 = [[top, "*"]];
      const unsure = /* @__PURE__ */ new Set([top]);
      const formed = readCss(css, false, {
        open: (prelude, sure) => {
          if (!sure || open2.length) unsure.add(holders.length);
          if (open2.length) unsure.add(open2[open2.length - 1] || 0);
          if (/^\s*@(?!media|supports|font-face|(?:-webkit-)?keyframes)/i.test(prelude)) plain2 = false;
          open2.push(holders.length);
          made2.push([holders.length, prelude]);
          holders.push(holder());
        },
        close: () => {
          open2.pop();
        },
        decl: (prop, value, sure) => {
          const h = holders[open2.length ? open2[open2.length - 1] || 0 : top];
          if (h) declare(h, prop, value, sure);
          if (prop === "d") sheetVertices = Math.max(sheetVertices, vertices(prop, value));
        }
      });
      for (const [b, prelude] of made2) {
        const h = holders[b];
        if (!h) continue;
        const set = plain2 && formed && !unsure.has(b) ? h.set : 0;
        if (!h.refs.length && !h.pass && !set) continue;
        selectorsOf(prelude).forEach(({ names, above, exact }) => {
          const k = names.join(" ") + "|" + above.map((a) => a.join(" ")).join("|");
          const e = keys.get(k) || { names, above, blocks: [], pass: 0, set: 0 };
          if (e.blocks[e.blocks.length - 1] === b) return;
          e.blocks.push(b);
          e.pass |= h.pass;
          if (exact) e.set |= set;
          keys.set(k, e);
        });
      }
    };
    for (const css of sheets) readSheet(css);
    let odd = false;
    const shapeText = els.map(() => []);
    for (let i = 0; i < n; i++) {
      const e = els[i], h = holders[i], links = hrefs[i], shape = shapeText[i];
      if (!e || !h || !links || !shape) continue;
      const up = kids2[e.parent];
      if (up) up.push(i);
      const decl = (prop, value, sure) => {
        if (prop === "d" || prop === "points") shape.push([prop, value]);
        else declare(h, prop, value, sure);
      };
      for (const [written, value] of e.attrs) {
        const name = written.toLowerCase();
        if (name === "id" || name === "xml:id") {
          const id = value.trim();
          if (written !== "id" || id !== value) odd = true;
          const list = ids.get(id);
          if (!list) ids.set(id, [i]);
          else if (list[list.length - 1] !== i) list.push(i);
        } else if (localOf(name) === "href") {
          if (locals[i] === "a") continue;
          const target = value.trim().slice(1);
          if (locals[i] === "use" && !target.trim()) return "holds a `<" + e.name + ">` of the whole drawing (`#`), which draws itself without end (point it at the id of an element that does not hold it)";
          for (const id of idsOf(target)) links.add(id);
        } else if (name === "style") {
          const before = h.set;
          if (!readCss(value, true, { open: () => {
          }, close: () => {
          }, decl }) || written !== name) h.set = before;
        } else if (name !== "class") decl(name, value, written === name);
        else if (written !== name || !ASCII.test(value)) odd = true;
      }
    }
    for (const h of holders) if (h.refs.some((r) => r.slot === MID)) marked = true;
    let mostVertices = 1;
    const vertexCount = els.map(() => 1);
    if (marked) {
      shapeText.forEach((list, i) => {
        let v = Math.max(1, sheetVertices);
        for (const [prop, value] of list) v = Math.max(v, vertices(prop, value));
        vertexCount[i] = v + 1;
        mostVertices = Math.max(mostVertices, v + 1);
      });
    }
    const matches = els.map(() => []);
    const keyBase = holders.length * STRIDE;
    const keyBlocks = [];
    if (keys.size) {
      const rulesBy = /* @__PURE__ */ new Map();
      keys.forEach((k) => {
        const first2 = k.names[0] || "*";
        const list = rulesBy.get(first2) || [];
        list.push({ node: keyBase + keyBlocks.length * STRIDE, pass: k.pass, set: odd ? 0 : k.set, names: k.names, above: k.above });
        rulesBy.set(first2, list);
        keyBlocks.push(k.blocks);
      });
      const namesOf = els.map((e, i) => {
        const names = /* @__PURE__ */ new Set(["*", locals[i] || ""]);
        for (const [written, value] of e.attrs) {
          const name = written.toLowerCase();
          if (name === "class") for (const c of value.split(CSS_SPACE)) names.add("." + c);
          else if (name === "id" || name === "xml:id") names.add("#" + value).add("#" + value.trim());
        }
        return names;
      });
      const testsBy = /* @__PURE__ */ new Map();
      rulesBy.forEach((list, name) => {
        testsBy.set(name, list.reduce((sum, r) => sum + r.names.length, 0));
      });
      let tests = 0;
      for (const names of namesOf) names.forEach((name) => {
        tests += testsBy.get(name) || 0;
      });
      if (tests <= MAX_SELECTOR_TESTS) {
        const under3 = /* @__PURE__ */ new Map();
        let left = MAX_ANCESTOR_TESTS;
        let guessed = false;
        const hasAbove = (i, compound) => {
          const k = compound.join(" ");
          let has3 = under3.get(k);
          if (!has3) {
            left -= n * compound.length;
            if (left < 0) {
              guessed = true;
              return true;
            }
            has3 = new Uint8Array(n);
            for (let j = 1; j < n; j++) {
              const p = (els[j] || { parent: 0 }).parent;
              const names = namesOf[p];
              if (has3[p] || names && compound.every((x) => names.has(x))) has3[j] = 1;
            }
            under3.set(k, has3);
          }
          return has3[i] === 1;
        };
        namesOf.forEach((names, i) => names.forEach((name) => {
          for (const r of rulesBy.get(name) || []) if (r.names.every((x) => names.has(x)) && r.above.every((a) => hasAbove(i, a))) (matches[i] || []).push(r);
        }));
        if (guessed) for (const list of matches) for (let k = 0; k < list.length; k++) {
          const r = list[k];
          if (r) list[k] = { node: r.node, pass: r.pass, set: 0 };
        }
      } else {
        const merged = /* @__PURE__ */ new Map();
        const blocksOf = keyBlocks.splice(0);
        rulesBy.forEach((list, name) => {
          const blocks = /* @__PURE__ */ new Set();
          let pass = 0;
          for (const r of list) {
            pass |= r.pass;
            for (const b of blocksOf[(r.node - keyBase) / STRIDE] || []) blocks.add(b);
          }
          merged.set(name, { node: keyBase + keyBlocks.length * STRIDE, pass, set: 0, names: [name], above: [] });
          keyBlocks.push(Array.from(blocks));
        });
        namesOf.forEach((names, i) => names.forEach((name) => {
          const r = merged.get(name);
          if (r) (matches[i] || []).push(r);
        }));
      }
    }
    const idBase = keyBase + keyBlocks.length * STRIDE;
    const idAt = /* @__PURE__ */ new Map();
    const idNames = [];
    const idHolders = [];
    ids.forEach((list, name) => {
      idAt.set(name, idBase + idNames.length * 2);
      idNames.push(name);
      idHolders.push(list);
    });
    const total = idBase + idNames.length * 2;
    const cost = new Float64Array(total);
    const drawn = new Float64Array(total);
    const state = new Uint8Array(total);
    const painted = (i) => {
      const l = locals[i] || "";
      return !NOT_PAINTED.has(l) && l.slice(0, 2) !== "fe";
    };
    const refNodes = (h, slot) => {
      const out = /* @__PURE__ */ new Set();
      if (h) {
        for (const r of h.refs) if (r.slot === slot) {
          const at3 = idAt.get(r.id);
          if (at3 !== void 0) out.add(at3 + 1);
        }
      }
      return Array.from(out);
    };
    const linkNodes = (i) => {
      const out = [];
      (hrefs[i] || /* @__PURE__ */ new Set()).forEach((id) => {
        const at3 = idAt.get(id);
        if (at3 !== void 0) out.push(at3);
      });
      return out;
    };
    const needs = (node) => {
      if (node >= idBase) {
        const k = node - idBase;
        const list = idHolders[k >> 1] || [];
        return (k & 1 ? list.filter((i2) => !FREE.has(locals[i2] || "")) : list).map((i2) => i2 * STRIDE);
      }
      const slot = node % STRIDE;
      if (node >= keyBase) return (keyBlocks[(node - keyBase - slot) / STRIDE] || []).map((b) => b * STRIDE + slot);
      const i = (node - slot) / STRIDE;
      const h = holders[i];
      if (slot) {
        const out2 = refNodes(h, slot);
        if (i >= n || !h) return out2;
        let pass = h.pass, set = h.set;
        for (const k of matches[i] || []) {
          out2.push(k.node + slot);
          pass |= k.pass;
          set |= k.set;
        }
        const parent = (els[i] || { parent: -1 }).parent;
        const bit = 1 << slot;
        if (parent >= 0 && (pass & bit || slot <= OTHER && !(set & bit))) out2.push(parent * STRIDE + slot);
        return out2;
      }
      const out = (kids2[i] || []).map((k) => k * STRIDE).concat(linkNodes(i), node + CLIP, node + MASK, node + OWN);
      if (painted(i)) for (let s = FILL; s <= OTHER; s++) out.push(node + s);
      return out;
    };
    const finish3 = (node, deps) => {
      const at3 = (x) => cost[x] || 0;
      let c = 0, d = 0;
      if (node >= idBase) for (const x of deps) {
        c = Math.max(c, at3(x));
        d = Math.max(d, drawn[x] || 0);
      }
      else if (node >= n * STRIDE || node % STRIDE) {
        const block = node >= n * STRIDE && node < keyBase;
        const own4 = block ? deps.length : node < n * STRIDE ? refNodes(holders[(node - node % STRIDE) / STRIDE], node % STRIDE).length : 0;
        let most = 0;
        deps.forEach((x, k) => {
          if (k < own4 || adds(node % STRIDE)) c += at3(x);
          else most = Math.max(most, at3(x));
        });
        c = Math.max(c, most);
      } else {
        const i = node / STRIDE;
        let links = 0;
        for (const x of linkNodes(i)) {
          links += at3(x);
          if (locals[i] === "use") d += drawn[x] || 0;
        }
        d += 1;
        for (const k of kids2[i] || []) {
          c += at3(k * STRIDE);
          if (!HIDDEN.has((els[k] || { name: "" }).name.split(":").pop() || "")) d += drawn[k * STRIDE] || 0;
        }
        c += at3(node + CLIP) + at3(node + MASK) + at3(node + OWN);
        if (!painted(i)) c += 1 + links;
        else {
          const paint = 1 + at3(node + FILL) + at3(node + STROKE) + at3(node + OTHER);
          const ends = at3(node + START) + at3(node + END), mid = at3(node + MID);
          c += locals[i] === "use" ? (1 + links) * (paint + ends + mid * mostVertices) : (1 + links + ends + mid * (vertexCount[i] || 1)) * paint;
        }
      }
      cost[node] = Math.min(c, CAP);
      drawn[node] = Math.min(d, CAP);
      state[node] = 2;
    };
    const stack = [{ node: 0, deps: needs(0), next: 0 }];
    state[0] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (!top) break;
      const dep = top.deps[top.next++];
      if (dep === void 0) {
        finish3(top.node, top.deps);
        stack.pop();
        continue;
      }
      if (state[dep] === 2) continue;
      if (state[dep] === 1) {
        let id = "";
        for (let k = stack.length - 1; k >= 0; k--) {
          const node = (stack[k] || top).node;
          if (node >= idBase) {
            id = idNames[node - idBase >> 1] || "";
            break;
          }
          if (node === dep) break;
        }
        if (!id && dep >= idBase) id = idNames[dep - idBase >> 1] || "";
        return "holds a reference cycle: `#" + (id.length > 40 ? id.slice(0, 40) + "\u2026" : id) + "` is drawn inside itself (point the `<use>`, link or `url(#\u2026)` at an element that does not hold it" + (keys.size ? "; if only a style rule makes it look so, put its paint on the elements themselves" : "") + ")";
      }
      state[dep] = 1;
      stack.push({ node: dep, deps: needs(dep), next: 0 });
    }
    if ((drawn[0] || 0) > maxDrawn) return "draws more than " + maxDrawn + " elements once every `<use>` is expanded (use fewer copies, or split the drawing)";
    if ((cost[0] || 0) > MAX_SVG_REFERENCED) return "draws more than " + MAX_SVG_REFERENCED + " elements once every reference is followed (its copies, patterns, masks, clips and markers repeat each other: use fewer, or flatten them)";
    return null;
  }

  // ../bridge/src/svg-spec.ts
  var MAX_SVG_CHARS = 256 * 1024;
  var MAX_SVG_ELEMENTS = 5e3;
  var MAX_BATCH_SVG_CHARS = 2 * 1024 * 1024;
  var REFUSED_ELEMENTS = {
    script: "a script (a write never runs code)",
    foreignobject: "foreign content (HTML inside an SVG)",
    image: 'a picture inside the SVG (a picture is an image paint: `fills: [{type: "image", file}]`)',
    feimage: "a filter picture (it can load a file or a link)",
    iframe: "an embedded page",
    embed: "embedded content",
    object: "embedded content",
    audio: "media",
    video: "media",
    canvas: "a canvas",
    handler: "an event handler",
    listener: "an event listener",
    set: "an animation (Figma draws one still frame; an animation can also set a link)",
    animate: "an animation (Figma draws one still frame; an animation can also set a link)",
    animatemotion: "an animation (Figma draws one still frame)",
    animatetransform: "an animation (Figma draws one still frame)",
    animatecolor: "an animation (Figma draws one still frame)",
    discard: "an animation element",
    link: "a link to another file",
    meta: "a page's metadata (it can load another page)",
    base: "a base address (it moves every link)"
  };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#[0-9]+|lt|gt|amp|quot|apos);?/gi, (m, e) => {
      const k = e.toLowerCase();
      if (k === "lt") return "<";
      if (k === "gt") return ">";
      if (k === "amp") return "&";
      if (k === "quot") return '"';
      if (k === "apos") return "'";
      const code = k.charAt(1) === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return isFinite(code) && code > 0 && code <= 1114111 ? String.fromCharCode(code > 65535 ? 65533 : code) : m;
    });
  }
  function entityProblem(raw) {
    const re = /&([a-z][a-z0-9]*);/gi;
    let m;
    while ((m = re.exec(raw)) !== null) if (!/^(lt|gt|amp|quot|apos)$/i.test(m[1] || "")) return "an entity XML does not define (`" + (m[0].length > 40 ? m[0].slice(0, 40) + "\u2026" : m[0]) + "`; write the character itself)";
    return null;
  }
  function cssProblem(css) {
    if (css.indexOf("\\") >= 0) return "a CSS escape (`\\`) in a style (it can hide a link)";
    if (/@import/i.test(css)) return "a CSS `@import` (it loads another file)";
    if (/image-set\(|cross-fade\(|\b(image|src)\(\s*["']/i.test(css)) return "a CSS image function (it can load another file)";
    if (/expression\s*\(|-moz-binding|behavior\s*:/i.test(css)) return "a CSS expression or binding (code)";
    return null;
  }
  function linkProblem(text) {
    const re = /url\s*\(\s*(['"]?)\s*([^'")\s]*)/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const target = m[2] || "";
      if (/^#xpointer\(/i.test(target)) return "a `url(#xpointer\u2026)` (name the element by its id: `url(#id)`)";
      if (target.charAt(0) !== "#") return "a `url(" + (target.length > 40 ? target.slice(0, 40) + "\u2026" : target) + ")` outside the drawing (only `url(#id)` of an element in it)";
    }
    return null;
  }
  function attrProblem(name, value) {
    const colon = name.lastIndexOf(":");
    const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
    if (local.indexOf("on") === 0) return "an event handler (`" + name + "`)";
    if (local === "base" && colon >= 0) return "`" + name + "` (it moves every link of the drawing to another address; remove it)";
    if (local === "srcset") return "`" + name + "` (it loads another file)";
    if (local === "href" || local === "src") {
      const v = value.trim();
      if (/^#\s*xpointer\s*\(/i.test(v)) return "`" + name + "` by xpointer (name the element by its id: `#id`)";
      if (v.charAt(0) !== "#") return "`" + name + "` to " + (/^data:/i.test(v) ? "a data: URI" : v.length > 40 ? "'" + v.slice(0, 40) + "\u2026'" : "'" + v + "'") + ", outside the drawing (only `#id` of an element in it)";
    }
    return cssProblem(value) || linkProblem(value);
  }
  function plainSheet(e) {
    return e !== void 0 && e.name === "style" && e.attrs.every(([k, v]) => k === "xmlns" || k === "id" || k === "type" && (v === "text/css" || v === ""));
  }
  var isSpace = (c) => c === " " || c === "	" || c === "\n" || c === "\r";
  var NAME = /^[A-Za-z_][\w:.-]*/;
  function parseSvg(svg) {
    const bad = (problem) => ({ problem });
    if (typeof svg !== "string") return bad("must be SVG markup (a string starting `<svg`)");
    if (!svg.trim()) return bad("is empty");
    if (svg.length > MAX_SVG_CHARS) return bad("is " + svg.length + " characters; an SVG node takes at most " + MAX_SVG_CHARS + " (simplify the drawing, or split it)");
    const s = svg.charAt(0) === "\uFEFF" ? svg.slice(1) : svg;
    let i = 0;
    while (i < s.length && isSpace(s.charAt(i))) i++;
    if (s.startsWith("<?xml", i) && isSpace(s.charAt(i + 5))) {
      const end2 = s.indexOf("?>", i + 5);
      if (end2 < 0) return bad("has an XML declaration that is never closed");
      i = end2 + 2;
    }
    const open2 = [];
    const root = /* @__PURE__ */ Object.create(null);
    let sawRoot = false;
    const els = [];
    const parents = [];
    const sheets = [];
    let foreign = false;
    let style = null;
    let textFrom = i;
    for (; ; ) {
      const lt = s.indexOf("<", i);
      const text = s.slice(textFrom, lt < 0 ? s.length : lt);
      if (!open2.length) {
        for (let k = 0; k < text.length; k++) if (!isSpace(text.charAt(k))) return bad(sawRoot ? "holds text after the root `</svg>`" : "does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
      } else if (style !== null) {
        const p = entityProblem(text);
        if (p !== null) return bad("holds " + p + " in a `<style>`");
        style += decodeEntities(text);
      }
      if (lt < 0) break;
      if (s.startsWith("<!--", lt)) {
        const end2 = s.indexOf("-->", lt + 4);
        if (end2 < 0) return bad("has a comment that is never closed");
        if (style !== null) {
          const hidden2 = s.slice(lt + 4, end2);
          const c = cssProblem(hidden2) || linkProblem(hidden2);
          if (c !== null) return bad("holds " + c + " in a comment inside `<style>` (remove the comment)");
        }
        i = textFrom = end2 + 3;
        continue;
      }
      if (s.startsWith("<![CDATA[", lt)) {
        if (!open2.length) return bad("has a CDATA section outside the `<svg>` element");
        const end2 = s.indexOf("]]>", lt + 9);
        if (end2 < 0) return bad("has a CDATA section that is never closed");
        if (style !== null) style += s.slice(lt + 9, end2);
        i = textFrom = end2 + 3;
        continue;
      }
      if (s.startsWith("<?", lt)) return bad("holds a processing instruction (only a leading `<?xml \u2026?>` is taken)");
      if (s.startsWith("<!", lt)) return bad("holds a DOCTYPE or ENTITY declaration (refused: an entity can expand without end or name a file)");
      if (s.charAt(lt + 1) === "/") {
        const end2 = s.indexOf(">", lt + 2);
        if (end2 < 0) return bad("has a closing tag that is never closed");
        const name2 = s.slice(lt + 2, end2).trim();
        const top = open2.pop();
        parents.pop();
        if (top !== name2) return bad("has `</" + name2 + ">` where " + (top === void 0 ? "nothing is open" : "`<" + top + ">` is open") + " (it closes the wrong element)");
        if (style !== null) {
          const c = cssProblem(style) || linkProblem(style);
          if (c !== null) return bad("holds " + c);
          sheets.push({ css: style, plain: plainSheet(els[els.length - 1]) });
          style = null;
        }
        i = textFrom = end2 + 1;
        continue;
      }
      const nm = NAME.exec(s.slice(lt + 1, lt + 201));
      if (!nm) return bad("has a `<` that starts no tag (write it `&lt;`)");
      const name = nm[0];
      if (sawRoot && !open2.length) return bad("holds content after the root `</svg>`");
      if (!sawRoot && name !== "svg") return bad("does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
      if (style !== null) return bad("holds `<" + name + ">` inside a `<style>` (a style holds CSS text only: move the element out, or write a `<` of the CSS as `&lt;`)");
      const colon = name.lastIndexOf(":");
      const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
      if (els.length >= MAX_SVG_ELEMENTS) return bad("has more than " + MAX_SVG_ELEMENTS + " elements (simplify the drawing, or split it)");
      const why = Object.prototype.hasOwnProperty.call(REFUSED_ELEMENTS, local) ? REFUSED_ELEMENTS[local] : void 0;
      if (why !== void 0) return bad("holds `<" + name + ">`: " + why);
      const attrs = [];
      const parent = parents[parents.length - 1];
      els.push({ name, parent: parent === void 0 ? -1 : parent, attrs });
      const seen = /* @__PURE__ */ Object.create(null);
      let j = lt + 1 + name.length;
      let closed = false;
      let selfClosed = false;
      while (j < s.length) {
        const before = j;
        while (j < s.length && isSpace(s.charAt(j))) j++;
        const c = s.charAt(j);
        if (c === ">") {
          closed = true;
          j++;
          break;
        }
        if (c === "/" && s.charAt(j + 1) === ">") {
          closed = true;
          selfClosed = true;
          j += 2;
          break;
        }
        if (j === before) return bad("has a tag `<" + name + ">` that is not well-formed XML near character " + j + " (attributes are separated by white space)");
        const an = NAME.exec(s.slice(j, j + 201));
        if (!an) return bad("has a tag `<" + name + ">` that is not well-formed XML near character " + j);
        const attr = an[0];
        j += attr.length;
        while (j < s.length && isSpace(s.charAt(j))) j++;
        if (s.charAt(j) !== "=") return bad("has an attribute `" + attr + "` on `<" + name + ">` with no value (XML gives every attribute a quoted value)");
        j++;
        while (j < s.length && isSpace(s.charAt(j))) j++;
        const q = s.charAt(j);
        if (q !== '"' && q !== "'") return bad("has an unquoted value for `" + attr + "` on `<" + name + ">` (XML quotes every value)");
        const endQ = s.indexOf(q, j + 1);
        if (endQ < 0) return bad("has a value for `" + attr + "` that is never closed");
        const raw = s.slice(j + 1, endQ);
        if (raw.indexOf("<") >= 0) return bad("has a `<` in the value of `" + attr + "` on `<" + name + ">` (write it `&lt;`)");
        if (seen[attr]) return bad("gives `" + attr + "` twice on `<" + name + ">`");
        seen[attr] = true;
        const value = decodeEntities(raw);
        attrs.push([attr, value]);
        if (attr === "xmlns" && value !== "http://www.w3.org/2000/svg") foreign = true;
        const p = entityProblem(raw) || attrProblem(attr, value);
        if (p !== null) return bad("holds " + p + " on `<" + name + ">`");
        if (!sawRoot) Object.defineProperty(root, attr, { value, enumerable: true, writable: true, configurable: true });
        j = endQ + 1;
      }
      if (!closed) return bad("has a tag `<" + name + ">` that is never closed");
      sawRoot = true;
      if (!selfClosed) {
        open2.push(name);
        parents.push(els.length - 1);
        if (local === "style") style = "";
      }
      i = textFrom = j;
    }
    if (!sawRoot) return bad("does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
    if (open2.length) return bad("has `<" + (open2[open2.length - 1] || "svg") + ">` that is never closed (it does not end with `</svg>`)");
    const expanded = expansionProblem(els, foreign ? sheets.map(({ css }) => ({ css, plain: false })) : sheets, MAX_SVG_ELEMENTS);
    if (expanded !== null) return bad(expanded);
    return { root };
  }
  function svgProblem(svg) {
    const r = parseSvg(svg);
    return "problem" in r ? r.problem : null;
  }
  function svgDigest(svg) {
    let h1 = 3735928559, h2 = 1103547991;
    for (let i = 0; i < svg.length; i++) {
      const c = svg.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
    h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
    return svg.length + ":" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }

  // ../bridge/src/tree-spec.ts
  var NUMBER_TOKEN_FIELDS = [
    "itemSpacing",
    "counterAxisSpacing",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "topLeftRadius",
    "topRightRadius",
    "bottomRightRadius",
    "bottomLeftRadius",
    "width",
    "height",
    "minWidth",
    "maxWidth",
    "minHeight",
    "maxHeight",
    "strokeWeight",
    "strokeTopWeight",
    "strokeRightWeight",
    "strokeBottomWeight",
    "strokeLeftWeight",
    "opacity"
  ];
  var MAX_TEXT_RUNS = 500;
  var MAX_TREE_NODES = 500;
  var MAX_TREE_DEPTH = 40;
  var MAX_KEY_LENGTH = 200;
  var DEFAULT_FONT = { family: "Inter", weight: "Regular" };
  var NOT_YET = { refuse: "" };
  var refuse = (why) => ({ refuse: why });
  var isRefuse = (r) => typeof r !== "function";
  var isObj4 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var isNum = (v) => typeof v === "number" && Number.isFinite(v);
  var str = (v) => typeof v === "string" ? null : "must be a string";
  var num = (v) => isNum(v) ? null : "must be a number";
  var nonNeg = (v) => isNum(v) && v >= 0 ? null : "must be a number \u2265 0";
  var MIN_SIZE = 0.01;
  var size = (v) => isNum(v) && v >= MIN_SIZE ? null : "must be a number \u2265 " + MIN_SIZE;
  var nonEmpty2 = (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be a non-empty string";
  var count = (v) => isNum(v) && Number.isInteger(v) && v >= 1 ? null : "must be a whole number \u2265 1";
  var positive = (v) => isNum(v) && v > 0 ? null : "must be a number > 0 (leave it out for no limit)";
  var unit = (v) => isNum(v) && v >= 0 && v <= 1 ? null : "must be a number from 0 to 1";
  var trueOnly = (v) => v === true ? null : "must be true (omit it for false)";
  var oneOf = (...vals) => (v) => typeof v === "string" && vals.includes(v) ? null : "must be one of " + vals.join(" | ");
  var hex = (v) => parseHexColor(v) ? null : "is not " + HEX_COLOR_HINT;
  var fourNums = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => isNum(n) && n >= 0) ? null : "must be four numbers \u2265 0 [top, right, bottom, left]";
  var firstOr = (list) => {
    for (const e of list) if (e !== null) return e;
    return null;
  };
  var objOf = (rules) => (v) => isObj4(v) ? firstOr(objectProblems(v, rules, "")) : "must be an object";
  var LAYOUT_RULES = {
    display: (v) => v === "flex" ? null : v === "grid" ? "'grid' cannot be written yet (flex can)" : 'must be "flex"',
    mode: oneOf("absolute"),
    width: size,
    height: size,
    flexDirection: oneOf("row", "column"),
    gap: num,
    padding: fourNums,
    justifyContent: oneOf("flex-start", "center", "flex-end", "space-between", "space-evenly", "space-around"),
    alignItems: oneOf("flex-start", "center", "flex-end", "baseline"),
    flexWrap: oneOf("wrap"),
    rowGap: nonNeg,
    columnGap: nonNeg,
    alignContent: oneOf("space-between"),
    reverseZ: trueOnly,
    inferred: refuse("it says the read guessed the auto-layout; a write sets a real one"),
    columns: refuse("grid layout cannot be written yet"),
    rows: refuse("grid layout cannot be written yet"),
    columnSizes: refuse("grid layout cannot be written yet"),
    rowSizes: refuse("grid layout cannot be written yet"),
    autoFlow: refuse("grid layout cannot be written yet"),
    autoTracks: refuse("grid layout cannot be written yet")
  };
  var LENGTH = (units, value = num) => (v) => {
    if (!isObj4(v)) return "must be an object {unit, value}";
    const bad = objOf({ unit: oneOf(...units), value })(v);
    if (bad !== null) return bad;
    return v.unit === void 0 ? "is missing unit" : v.value === void 0 ? "is missing value" : null;
  };
  var FONT_RULES = {
    size: (v) => v === "mixed" ? "'mixed' cannot be written (one size per text node)" : isNum(v) && v >= 1 ? null : "must be a number \u2265 1",
    family: nonEmpty2,
    weight: nonEmpty2,
    color: hex,
    align: oneOf("left", "center", "right", "justified"),
    valign: oneOf("center", "bottom"),
    lineHeight: (v) => {
      if (!isObj4(v) || v.unit !== "auto") return LENGTH(["px", "percent"], nonNeg)(v);
      const extra = Object.keys(v).filter((k) => k !== "unit" && v[k] !== void 0);
      return extra.length ? "." + extra[0] + ': not a field of an `auto` line height (it is `{unit:"auto"}` alone)' : null;
    },
    letterSpacing: LENGTH(["px", "percent"]),
    case: oneOf("upper", "lower", "title", "small_caps", "small_caps_forced"),
    decoration: oneOf("underline", "strikethrough"),
    // The read writes it on every text; it follows the style named in `weight`, so it is accepted and sets nothing.
    // No upper bound: Figma takes a `wght` axis past 1000 (seen live: 5000) and the read then writes that weight.
    weightValue: (v) => isNum(v) && v > 0 ? null : "must be a number > 0 (it follows `weight`, and sets nothing)",
    variationSettings: (v) => {
      if (!isObj4(v)) return 'must be an object of axis tag \u2192 number, e.g. {"wght": 560}';
      for (const [k, x] of Object.entries(v)) if (!isNum(x)) return "." + k + " must be a number";
      return null;
    },
    // The read writes it on an italic text; italic is part of the style name in `weight`, so it is accepted and sets nothing.
    fontStyle: (v) => v === "italic" ? null : 'must be "italic" (it follows `weight`, which names the italic style, e.g. "Italic"; it sets nothing)',
    decorationStyle: NOT_YET,
    decorationColor: NOT_YET,
    decorationThickness: NOT_YET,
    decorationOffset: NOT_YET,
    decorationSkipInk: NOT_YET,
    openType: NOT_YET,
    openTypeOff: NOT_YET,
    paragraphSpacing: NOT_YET,
    paragraphIndent: NOT_YET,
    listSpacing: NOT_YET,
    leadingTrim: NOT_YET,
    textWrap: NOT_YET,
    hangingList: NOT_YET,
    hangingPunctuation: NOT_YET
  };
  var WHOLE_TEXT = refuse("it is the whole text's: set it on the node's `font`");
  var RUN_FONT_RULES = {
    ...FONT_RULES,
    align: WHOLE_TEXT,
    valign: WHOLE_TEXT,
    paragraphSpacing: WHOLE_TEXT,
    paragraphIndent: WHOLE_TEXT,
    listSpacing: WHOLE_TEXT,
    leadingTrim: WHOLE_TEXT,
    textWrap: WHOLE_TEXT,
    hangingList: WHOLE_TEXT,
    hangingPunctuation: WHOLE_TEXT,
    decoration: oneOf("underline", "strikethrough", "none")
  };
  var MAX_HREF = 2048;
  var href = (v) => typeof v !== "string" || !v.trim() ? "must be a non-empty URL" : /\s/.test(v) ? "must be a URL without spaces" : v.length > MAX_HREF ? "must be at most " + MAX_HREF + " characters" : null;
  var listType = oneOf("ordered", "unordered");
  var indent = (v) => isNum(v) && Number.isInteger(v) && v >= 0 ? null : "must be a whole number \u2265 0 (the paragraph's nesting level)";
  var LINK_NODE = refuse("a link to a layer cannot be written yet; give `href` (a URL)");
  var runFills = (v) => typeof v === "string" ? ref(v) : Array.isArray(v) && v.length === 1 ? ref(v[0]) : "must be a colour variable's name, key or id (one: a run has one paint)";
  var RUN_RULES = {
    text: (v) => typeof v === "string" && v.length > 0 ? null : "must be a non-empty string (the run's characters)",
    font: objOf(RUN_FONT_RULES),
    href,
    linkNode: LINK_NODE,
    list: listType,
    indent,
    textStyle: nonEmpty2,
    // a reference (`ref`, defined below)
    fillStyle: refuse("bind the run's colour to a variable instead: `tokens.fills`"),
    tokens: (v) => {
      if (!isObj4(v)) return "must be an object {fills: colour variable}";
      for (const k of Object.keys(v)) {
        if (v[k] === void 0) continue;
        if (k !== "fills") return "." + k + ": a run's " + k + " cannot be bound to a variable yet; name a text style in `textStyle` (only `fills`, the run's colour, can be bound)";
        const bad = runFills(v[k]);
        if (bad !== null) return ".fills " + bad;
      }
      return null;
    },
    textWrap: NOT_YET,
    paragraphSpacing: NOT_YET,
    paragraphIndent: NOT_YET,
    // The read writes it on a styled run: what differs from the style, which the run's own font says. Accepted, sets nothing.
    textStyleOverrides: (v) => Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the run's font, and sets nothing)"
  };
  var runsShape = (v) => {
    if (!Array.isArray(v) || !v.length) return "must be a non-empty list of runs ({text, font?, href?, list?, \u2026})";
    if (v.length > MAX_TEXT_RUNS) return "has more than " + MAX_TEXT_RUNS + " runs";
    for (const [i, r] of v.entries()) if (!isObj4(r)) return "[" + i + "] must be a run object {text, \u2026}";
    return null;
  };
  function runFieldProblems(runs, path) {
    const out = [];
    runs.forEach((r, i) => {
      if (!isObj4(r)) return;
      const at3 = path + "[" + i + "]";
      out.push(...objectProblems(r, RUN_RULES, at3));
      if (r.text === void 0) out.push(at3 + " is missing text (the run's characters)");
    });
    return out;
  }
  function textOf(s) {
    if (s.text !== void 0) return s.text;
    return s.runs ? s.runs.map((r) => r.text).join("") : "";
  }
  function runsOf(s) {
    if (s.runs) return s.runs;
    if (s.href === void 0 && s.list === void 0 && s.indent === void 0) return null;
    const text = textOf(s);
    if (!text) return null;
    const r = { text };
    if (s.href !== void 0) r.href = s.href;
    if (s.list !== void 0) r.list = s.list;
    if (s.indent !== void 0) r.indent = s.indent;
    return [r];
  }
  function placeRuns(runs) {
    let at3 = 0;
    return runs.map((run2, index) => {
      const start = at3;
      at3 += run2.text.length;
      return { run: run2, start, end: at3, index };
    });
  }
  function runParagraphs(runs) {
    const placed = placeRuns(runs);
    const text = runs.map((r) => r.text).join("");
    const out = [];
    let start = 0;
    for (; ; ) {
      const nl = text.indexOf("\n", start);
      const end2 = nl < 0 ? text.length : nl + 1;
      if (end2 > start) {
        const p = { start, end: end2, runs: placed.filter((r) => r.start < end2 && r.end > start) };
        const first2 = p.runs[0];
        if (first2 && first2.run.list !== void 0) p.list = first2.run.list;
        if (first2 && first2.run.indent !== void 0) p.indent = first2.run.indent;
        out.push(p);
      }
      if (nl < 0) break;
      start = nl + 1;
    }
    return out;
  }
  var RUN_STYLE_FONT_FIELDS = ["family", "size", "lineHeight", "letterSpacing", "case", "variationSettings"];
  var SIDES = { top: nonNeg, right: nonNeg, bottom: nonNeg, left: nonNeg };
  var STROKE_RULES = {
    colors: (v) => Array.isArray(v) && v.length > 0 ? firstOr(v.map(hex)) : "must be a non-empty list of hex colours",
    weight: nonNeg,
    weights: objOf(SIDES),
    align: oneOf("inside", "outside", "center"),
    paints: refuse("only solid stroke `colors` can be written yet"),
    // The read writes `{profile:"uniform"}` on an ordinary stroke: that default is accepted (it sets nothing); a taper is not yet.
    variableWidth: (v) => isObj4(v) && v.profile === "uniform" && Object.keys(v).every((k) => k === "profile") ? null : 'only the default {profile:"uniform"} can be written yet (a tapered or custom-width stroke cannot)',
    dash: NOT_YET,
    cap: NOT_YET,
    join: NOT_YET,
    miter: NOT_YET,
    complex: NOT_YET
  };
  var BOX_RULES = {
    w: size,
    h: size,
    // The read's page coordinates of the node's own `x`/`y` (written alongside them): accepted, and they set nothing.
    x: num,
    y: num
  };
  var RADIUS_RULES = { tl: nonNeg, tr: nonNeg, br: nonNeg, bl: nonNeg };
  var LIMIT_RULES = { minWidth: positive, maxWidth: positive, minHeight: positive, maxHeight: positive };
  var RENDER_BOX_RULES = { x: num, y: num, w: nonNeg, h: nonNeg };
  var FILL_RULES = {
    type: (v) => v === "solid" || v === "image" ? null : typeof v === "string" ? "'" + v + "' cannot be written yet (solid and image can)" : 'must be "solid" or "image"',
    color: hex,
    opacity: unit,
    tokens: (v) => {
      if (!isObj4(v)) return "must be an object {color: variable}";
      const bad = firstOr(objectProblems(v, PAINT_TOKEN_RULES, ""));
      return bad !== null ? bad : v.color === void 0 ? "is missing color (the colour variable's name, key or id)" : null;
    },
    blend: NOT_YET,
    visible: refuse("an invisible paint is never written; leave it out")
  };
  var IMAGE_FILL_RULES = {
    type: oneOf("image"),
    file: (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be the path of an image file (PNG, JPEG or GIF), relative to the directory the server was started in",
    hash: (v) => typeof v === "string" && IMAGE_HASH.test(v) ? null : "is not an image hash (40 lowercase hex characters: the `hash` an image fill has in the read)",
    // Put there by the MCP server once it has read `file` (image-file.ts): the id of the bytes it sends beside the ops.
    image: (v) => typeof v === "string" && IMAGE_ID.test(v) ? null : "is set by the server (the id of the bytes it read from `file`); leave it out",
    scaleMode: (v) => v === "crop" ? "'crop' cannot be written yet (fill, fit and tile can)" : oneOf("fill", "fit", "tile")(v),
    scale: (v) => isNum(v) && v > 0 ? null : "must be a number > 0 (the tile's scale)",
    opacity: unit,
    // The read writes it (the image's own size): accepted, and it sets nothing.
    intrinsicSize: (v) => isObj4(v) ? objOf({ w: nonNeg, h: nonNeg })(v) : "must be an object {w, h} (it sets nothing)",
    transform: refuse("an image's crop cannot be written yet"),
    rotation: NOT_YET,
    filters: NOT_YET,
    tokens: refuse("an image paint has no colour to bind to a variable"),
    color: refuse("an image paint has no colour; a solid paint has"),
    blend: NOT_YET,
    visible: refuse("an invisible paint is never written; leave it out"),
    data: refuse(IMAGE_BYTES_REASON),
    bytes: refuse(IMAGE_BYTES_REASON),
    base64: refuse(IMAGE_BYTES_REASON),
    src: refuse(IMAGE_BYTES_REASON),
    url: refuse(IMAGE_BYTES_REASON)
  };
  function imageFillProblem(p) {
    const inline = inlineImageProblem(p);
    if (inline !== null) return inline;
    const bad = objectProblems(p, IMAGE_FILL_RULES, "")[0];
    if (bad) return bad;
    if (p.file !== void 0 && p.hash !== void 0) return "gives both `file` and `hash`; an image is one of them";
    if (p.file === void 0 && p.hash === void 0) return p.image !== void 0 ? ".image: is set by the server (the id of the bytes it read from `file`); give `file`" : "is missing `file` (a path to a PNG, JPEG or GIF on disk) or `hash` (an image already in the file)";
    if (p.file !== void 0 && p.image === void 0) return ".file: an image file is read by figma_write on the MCP server, which sends its bytes with the batch; this one came without them";
    if (p.hash !== void 0 && p.image !== void 0) return ".image: is set by the server for a `file`; a `hash` paint has none";
    if (p.scale !== void 0 && p.scaleMode !== "tile") return `.scale: is the tile's scale; give scaleMode "tile" with it`;
    return null;
  }
  var fillsCheck = (v) => {
    if (!Array.isArray(v)) return 'must be a list of paints ({type:"solid", color} or {type:"image", file | hash})';
    for (const [i, p] of v.entries()) {
      if (!isObj4(p)) return "[" + i + "] must be a paint object";
      if (p.type === void 0 && (p.file !== void 0 || p.hash !== void 0)) return "[" + i + '] is missing type: "image"';
      if (p.type === "image") {
        const img = imageFillProblem(p);
        if (img !== null) return "[" + i + "]" + (img.startsWith(".") ? "" : " ") + img;
        continue;
      }
      const bad = objectProblems(p, FILL_RULES, "")[0];
      if (bad) return "[" + i + "]" + (bad.startsWith(".") ? "" : " ") + bad;
      if (p.color === void 0 && p.tokens === void 0) return "[" + i + "] is missing color (a hex colour, or a colour variable in `tokens.color`)";
    }
    return null;
  };
  var ref = nonEmpty2;
  var refs = (v) => typeof v === "string" ? ref(v) : Array.isArray(v) && v.length > 0 ? firstOr(v.map((x, i) => {
    const bad = ref(x);
    return bad === null ? null : "[" + i + "] " + bad;
  })) : "must be a variable's name, key or id, or a non-empty list of them";
  var PAINT_TOKEN_RULES = { color: ref };
  var TOKEN_RULES = {
    ...Object.fromEntries(NUMBER_TOKEN_FIELDS.map((k) => [k, ref])),
    fills: refs,
    strokes: refs,
    // An SVG node's one colour (`color`), bound: every solid paint of the drawing.
    color: ref,
    characters: refuse("a text's content cannot be bound to a variable yet; give `text`"),
    visible: refuse("visibility cannot be bound to a variable yet; give `hidden`"),
    cornerRadius: refuse("bind each corner: topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius")
  };
  var FRAME_TOKENS = [...NUMBER_TOKEN_FIELDS, "fills", "strokes"];
  var TEXT_TOKENS = ["width", "height", "opacity", "strokeWeight", "fills", "strokes"];
  var INSTANCE_TOKENS = ["width", "height", "opacity"];
  var SVG_TOKENS = ["opacity", "color"];
  var STYLE_RULES = {
    text: ref,
    fill: ref,
    stroke: ref,
    effect: ref,
    grid: refuse("layout grids cannot be written yet")
  };
  var xy2 = (v) => isObj4(v) && isNum(v.x) && isNum(v.y) && Object.keys(v).every((k) => k === "x" || k === "y") ? null : "must be {x, y}";
  var SHADOW_TOKEN_FIELDS = ["color", "radius", "spread", "offsetX", "offsetY"];
  var effectTokens = (fields2) => (v) => {
    if (!isObj4(v)) return "must be an object of field \u2192 variable (" + fields2.join(", ") + ")";
    const keys = Object.keys(v).filter((k) => v[k] !== void 0);
    if (!keys.length) return "is empty";
    for (const k of keys) {
      if (fields2.indexOf(k) < 0) {
        const near6 = nearestNames(k, fields2);
        return "." + k + ": not a field a variable binds to here" + (near6.length ? "; closest: " + quoteList(near6) : "");
      }
      if (typeof v[k] !== "string" || !String(v[k]).trim()) return "." + k + " must be a variable's name, key or id";
    }
    return null;
  };
  var SHADOW_RULES = {
    type: oneOf("drop_shadow", "inner_shadow"),
    color: hex,
    offset: xy2,
    radius: nonNeg,
    spread: num,
    behindNode: (v) => v === true ? null : "must be true (omit it for false)",
    blendMode: refuse("a shadow's blend mode cannot be written yet"),
    tokens: effectTokens(SHADOW_TOKEN_FIELDS)
  };
  var BLUR_RULES = {
    type: oneOf("layer_blur", "background_blur"),
    radius: nonNeg,
    blurType: refuse("a progressive blur cannot be written yet"),
    startOffset: refuse("a progressive blur cannot be written yet"),
    endOffset: refuse("a progressive blur cannot be written yet"),
    startRadius: refuse("a progressive blur cannot be written yet"),
    tokens: effectTokens(["radius"])
  };
  var effectsCheck = (v) => {
    if (!Array.isArray(v)) return "must be a list of effects ([] removes them)";
    for (const [i, e] of v.entries()) {
      const at3 = "[" + i + "]";
      if (!isObj4(e)) return at3 + " must be an effect object";
      const shadow = e.type === "drop_shadow" || e.type === "inner_shadow";
      const blur = e.type === "layer_blur" || e.type === "background_blur";
      if (!shadow && !blur) return at3 + ".type: " + (typeof e.type === "string" ? "'" + e.type + "' cannot be written yet (drop_shadow, inner_shadow, layer_blur and background_blur can)" : "must be drop_shadow | inner_shadow | layer_blur | background_blur");
      const bad = objectProblems(e, shadow ? SHADOW_RULES : BLUR_RULES, "")[0];
      if (bad) return at3 + (bad.startsWith(".") ? "" : " ") + bad;
      const need = shadow ? ["color", "offset", "radius"] : ["radius"];
      for (const k of need) if (e[k] === void 0) return at3 + " is missing " + k;
      if (e.behindNode !== void 0 && e.type !== "drop_shadow") return at3 + ".behindNode: only a drop_shadow shows behind its node";
    }
    return null;
  };
  var propsCheck = (v) => {
    if (!isObj4(v)) return "must be an object of property name \u2192 value";
    for (const [k, x] of Object.entries(v)) {
      if (!k.trim()) return "has an empty property name";
      if (x !== void 0 && typeof x !== "string" && typeof x !== "boolean") return "." + k + " must be a string (a variant's value, a text, a swap's component) or a boolean";
    }
    return null;
  };
  var DS_REF = "binding a text field to a variable cannot be written yet; name a text style in `styles.text`";
  var NODE_RULES = {
    type: str,
    children: (v) => Array.isArray(v) ? null : "must be a list of nodes",
    name: str,
    // "__proto__" is refused: Figma's own main-thread → UI message copy drops a key of that name (seen live), so the
    // reply could not carry it back however the plugin builds it.
    handle: (v) => typeof v !== "string" || v.length === 0 ? "must be a non-empty string" : v === "__proto__" ? "'__proto__' cannot be a handle (Figma's message passing drops that key); pick another name" : null,
    // Stored on the node as plugin data (an entry is capped at 100 kB by Figma; a key is far below it).
    key: (v) => typeof v !== "string" || !v.trim() ? "must be a non-empty string" : v.length > MAX_KEY_LENGTH ? "must be at most " + MAX_KEY_LENGTH + " characters" : v.indexOf(RESERVED_KEY_PREFIX) === 0 ? "cannot start with '" + RESERVED_KEY_PREFIX + "' (the plugin keeps it for the components it builds)" : null,
    id: refuse("a new node gets its id from Figma; give it a `handle` to get the id back"),
    hidden: trueOnly,
    x: num,
    y: num,
    box: objOf(BOX_RULES),
    layout: objOf(LAYOUT_RULES),
    absolute: trueOnly,
    grow: (v) => v === 0 || v === 1 ? null : "must be 0 or 1",
    alignSelf: oneOf("min", "center", "max", "stretch"),
    widthMode: oneOf("fill", "hug"),
    heightMode: oneOf("fill", "hug"),
    sizeLimits: objOf(LIMIT_RULES),
    clip: trueOnly,
    fills: fillsCheck,
    strokes: objOf(STROKE_RULES),
    radius: (v) => isNum(v) ? nonNeg(v) : objOf(RADIUS_RULES)(v),
    opacity: unit,
    text: str,
    font: objOf(FONT_RULES),
    autoResize: oneOf("width_and_height", "height", "truncate"),
    truncate: trueOnly,
    maxLines: count,
    component: ref,
    props: propsCheck,
    tokens: objOf(TOKEN_RULES),
    styles: objOf(STYLE_RULES),
    // Shadows and blurs, as an effect style takes them (`styles.effect` names one instead).
    effects: effectsCheck,
    // An SVG drawing (#177): its markup, checked whole (svg-spec.ts); a file the server reads into it; one colour for it.
    svg: (v) => svgProblem(v),
    svgFile: (v) => typeof v !== "string" || !v.trim() ? "must be the path of an .svg file in the project" : v.length > 1024 ? "is " + v.length + " characters, longer than a path (1024)" : /^\s*(data:|[a-z][a-z0-9+.-]*:\/\/)/i.test(v) ? "must be a path on disk, not a URL or data: URI" : /^\s*</.test(v) ? "is markup, not a path: give it as `svg`" : null,
    color: hex,
    // Read fields a write does not set (yet). Each is refused by name.
    propTokens: refuse("a property bound to a variable cannot be written yet; give its value in `props`"),
    mainComponent: refuse("name the component in `component` (its name, key or id)"),
    propRefs: propRefsShape,
    overrides: NOT_YET,
    exposedInstances: NOT_YET,
    detachedFrom: NOT_YET,
    scaleFactor: refuse("an instance's scale (Figma's scale tool) cannot be written yet; give the instance its component's size, or build the scaled values on plain nodes"),
    renderBox: objOf(RENDER_BOX_RULES),
    // it follows `box`: accepted, sets nothing
    layoutGrids: NOT_YET,
    scroll: NOT_YET,
    gridColumnSpan: NOT_YET,
    gridRowSpan: NOT_YET,
    gridColumnStart: NOT_YET,
    gridRowStart: NOT_YET,
    gridJustifySelf: NOT_YET,
    gridAlignSelf: NOT_YET,
    pin: NOT_YET,
    fixedChildren: NOT_YET,
    strokesInLayout: trueOnly,
    radiusFull: refuse("set `radius` to the size it should render at"),
    rotation: NOT_YET,
    flipped: NOT_YET,
    skew: NOT_YET,
    transformOrigin: NOT_YET,
    transform3d: NOT_YET,
    scene3d: NOT_YET,
    blendMode: NOT_YET,
    mask: NOT_YET,
    maskType: NOT_YET,
    cornerSmoothing: NOT_YET,
    aspectRatio: NOT_YET,
    arc: NOT_YET,
    shape: NOT_YET,
    booleanOp: NOT_YET,
    textPath: NOT_YET,
    modifiers: NOT_YET,
    exportSettings: NOT_YET,
    overlay: refuse("a frame's overlay settings (position, background, close on click outside) are read-only to plugins in Figma's API; set them in Figma's Prototype panel"),
    textTokens: refuse(DS_REF),
    reactions: refuse("wire a layer's prototype with a setReactions op once the tree lands (the reply's `handles` give the ids)"),
    variableModes: refuse("set a frame's mode with a setVariableMode op after the tree lands"),
    resolvedModes: refuse("it is read-only (what the frame inherits)"),
    annotations: NOT_YET,
    devStatus: NOT_YET,
    devStatusNote: NOT_YET,
    css: refuse("it is read-only"),
    pluginData: NOT_YET,
    sharedData: NOT_YET,
    motion: NOT_YET,
    asset: refuse('a vector drawing goes back as an SVG node, `{type: "SVG", svgFile: "<the asset\'s path>"}`; an image is a fill: `fills: [{type: "image", file}]` (a path on disk) or `{type: "image", hash}` (one already in the file)'),
    assetSkipped: refuse("it is read-only"),
    assetFrom: refuse("it is read-only"),
    unreadable: refuse("Figma could not read this layer, so it is a stub, not a design; fix it in Figma and read it again"),
    propsUnreadable: refuse("Figma could not read this instance's properties, so its `props` are missing; fix its component set in Figma and read it again"),
    sourceTransform: refuse("it is read-only"),
    geometry: NOT_YET,
    tableCells: NOT_YET,
    reference: str,
    // the read's path to its reference PNG: accepted, sets nothing
    fallback: str,
    // the read's path to a --fallbacks render: accepted, sets nothing (the node's own fields are what is written)
    devResources: NOT_YET,
    // Mixed-format text (#186): the read's runs, and a uniform text's link and list.
    runs: runsShape,
    href,
    list: listType,
    indent,
    linkNode: LINK_NODE,
    // The read writes it on a styled text (what differs from the style, which the node's own fields say): accepted, and it
    // sets nothing, so a text read from a file goes back as it is.
    textStyleOverrides: (v) => Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the text's fields, and sets nothing)",
    missingFont: refuse("it is read-only")
  };
  var settable = (rules, k) => {
    const r = Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : void 0;
    return r !== void 0 && !isRefuse(r);
  };
  function objectProblems(o, rules, path) {
    const out = [];
    for (const [k, v] of Object.entries(o)) {
      if (v === void 0) continue;
      const at3 = path + "." + k;
      const rule = Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : void 0;
      if (rule === void 0) {
        const near6 = nearestNames(k, Object.keys(rules).filter((r) => {
          const x = rules[r];
          return x !== void 0 && !isRefuse(x);
        }));
        out.push(at3 + ": not a field the write accepts" + (near6.length ? "; closest: " + quoteList(near6) : ""));
      } else if (isRefuse(rule)) {
        out.push(at3 + ": a read field a write cannot set yet" + (rule.refuse ? " \u2014 " + rule.refuse : ""));
      } else {
        const bad = rule(v);
        if (bad !== null) out.push(at3 + (bad.startsWith(".") || bad.startsWith("[") ? "" : " ") + bad);
      }
    }
    return out;
  }
  function nodeKind(n) {
    if (n.clone !== void 0) return n.type === void 0 ? "CLONE" : null;
    if (n.type === void 0) return n.component !== void 0 ? "INSTANCE" : n.text !== void 0 || n.runs !== void 0 ? "TEXT" : n.svg !== void 0 || n.svgFile !== void 0 ? "SVG" : "FRAME";
    if (n.type === "COMPONENT" || n.type === "COMPONENT_SET") return "FRAME";
    return n.type === "FRAME" || n.type === "TEXT" || n.type === "INSTANCE" || n.type === "SVG" ? n.type : null;
  }
  var INSTANCE_FIELDS = /* @__PURE__ */ new Set([
    "type",
    "component",
    "props",
    "name",
    "handle",
    "hidden",
    "x",
    "y",
    "box",
    "renderBox",
    "reference",
    "fallback",
    "absolute",
    "grow",
    "alignSelf",
    "widthMode",
    "heightMode",
    "opacity",
    "tokens",
    "propRefs"
  ]);
  var SVG_FIELDS = /* @__PURE__ */ new Set([
    "type",
    "svg",
    "svgFile",
    "color",
    "name",
    "handle",
    "hidden",
    "x",
    "y",
    "box",
    "renderBox",
    "reference",
    "fallback",
    "absolute",
    "grow",
    "alignSelf",
    "widthMode",
    "heightMode",
    "opacity",
    "tokens",
    "propRefs"
  ]);
  var STYLE_FONT_FIELDS = ["family", "weight", "size", "lineHeight", "letterSpacing", "case", "decoration", "variationSettings"];
  var SIDE_PAD = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
  var CORNERS = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]];
  var STROKE_SIDES = [["top", "strokeTopWeight"], ["right", "strokeRightWeight"], ["bottom", "strokeBottomWeight"], ["left", "strokeLeftWeight"]];
  var nameList = (v) => typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  function unboundOf(n, kind) {
    const t = isObj4(n.tokens) ? n.tokens : {};
    const has3 = (k) => t[k] !== void 0;
    const paintStyled = (k) => isObj4(n.styles) && n.styles[k] !== void 0;
    let c = 0;
    if (Array.isArray(n.fills) && !paintStyled("fill")) {
      for (const p of n.fills) if (isObj4(p) && p.type !== "image" && p.tokens === void 0) c++;
    }
    if (kind === "SVG") return has3("color") ? 0 : 1;
    if (kind === "TEXT") {
      const styled2 = isObj4(n.styles) && n.styles.text !== void 0;
      if (!styled2) c++;
      if (n.fills === void 0 && !has3("fills") && !paintStyled("fill") && isObj4(n.font) && n.font.color !== void 0) c++;
    }
    const st = isObj4(n.strokes) ? n.strokes : null;
    if (st) {
      if (Array.isArray(st.colors) && !has3("strokes") && !paintStyled("stroke")) c += st.colors.length;
      if (st.weight !== void 0 && !has3("strokeWeight")) c++;
      if (isObj4(st.weights)) {
        for (const [side2, field2] of STROKE_SIDES) if (st.weights[side2] !== void 0 && !has3(field2)) c++;
      }
    }
    c += rawEffects(n);
    const l = isObj4(n.layout) ? n.layout : null;
    if (l && l.display === "flex") {
      if (l.gap !== void 0 && !has3("itemSpacing")) c++;
      if (Array.isArray(l.padding)) SIDE_PAD.forEach((f) => {
        if (!has3(f)) c++;
      });
      const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
      if (l.flexWrap !== void 0 && track !== void 0 && !has3("counterAxisSpacing")) c++;
    }
    if (typeof n.radius === "number") {
      if (!CORNERS.every(([, f]) => has3(f))) c++;
    } else if (isObj4(n.radius)) {
      for (const [k, f] of CORNERS) if (n.radius[k] !== void 0 && !has3(f)) c++;
    }
    return c;
  }
  function rawEffects(n) {
    if (!Array.isArray(n.effects) || isObj4(n.styles) && n.styles.effect !== void 0) return 0;
    return n.effects.filter((e) => isObj4(e) && e.tokens === void 0).length;
  }
  function effectVariables(effects) {
    const out = [];
    if (Array.isArray(effects)) {
      for (const e of effects) if (isObj4(e) && isObj4(e.tokens)) {
        for (const v of Object.values(e.tokens)) if (typeof v === "string" && out.indexOf(v) < 0) out.push(v);
      }
    }
    return out;
  }
  function spreadWarning(n, kind) {
    if (!Array.isArray(n.effects) || kind !== "FRAME" && kind !== "TEXT") return null;
    const spreads = (e) => isObj4(e) && (isNum(e.spread) && e.spread !== 0 || isObj4(e.tokens) && e.tokens.spread !== void 0);
    const at3 = n.effects.map((e, i) => spreads(e) ? i : -1).filter((i) => i >= 0);
    if (!at3.length) return null;
    const which = at3.map((i) => "`effects[" + i + "].spread`").join(", ");
    if (kind === "TEXT") return which + " is dropped: Figma keeps a shadow's spread only on frames, components, instances and shapes, not on a text";
    const t = isObj4(n.tokens) ? n.tokens : {};
    const visible = (p) => {
      if (!isObj4(p)) return false;
      if (p.opacity === 0) return false;
      const c = typeof p.color === "string" ? parseHexColor(p.color) : null;
      return !(c && c.a === 0);
    };
    const filled = (Array.isArray(n.fills) ? n.fills.some(visible) : t.fills !== void 0) || isObj4(n.styles) && n.styles.fill !== void 0;
    if (n.clip === true && filled) return null;
    return which + " may not show: Figma draws a shadow's spread on a frame only when it clips its content (`clip: true`) and has a visible fill" + (n.clip === true ? " (it has no visible fill)" : filled ? " (it has no `clip: true`)" : " (it has neither)");
  }
  var isFlex = (n) => isObj4(n.layout) && n.layout.display === "flex";
  function fontOf(font) {
    return { family: font && font.family !== void 0 ? font.family : DEFAULT_FONT.family, weight: font && font.weight !== void 0 ? font.weight : DEFAULT_FONT.weight };
  }
  function tokenProblems(n, t, kind, flex, inFlex, say2) {
    const fits = kind === "FRAME" ? FRAME_TOKENS : kind === "TEXT" ? TEXT_TOKENS : kind === "SVG" ? SVG_TOKENS : INSTANCE_TOKENS;
    const l = isObj4(n.layout) ? n.layout : {};
    for (const k of Object.keys(t)) {
      if (t[k] === void 0 || !settable(TOKEN_RULES, k)) continue;
      const at3 = "`tokens." + k + "`";
      if (fits.indexOf(k) < 0) {
        say2(at3 + " is not on a" + (kind === "INSTANCE" || kind === "SVG" ? "n " : " ") + kind + " node" + (kind === "INSTANCE" ? " (its content comes from its component)" : kind === "SVG" ? " (its layers come from the markup: it binds `opacity`, and `color` for the drawing)" : ""));
        continue;
      }
      if ((k === "itemSpacing" || k.startsWith("padding")) && !flex) say2(at3 + ' needs auto-layout on the node (layout.display "flex")');
      if (k === "counterAxisSpacing" && (!flex || l.flexWrap === void 0)) say2(at3 + ' is the gap between wrapped tracks: it needs `layout.flexWrap: "wrap"`');
      if (k === "width" && n.widthMode !== void 0) say2(at3 + " sizes the node, which `widthMode` already does; leave one out");
      if (k === "height" && n.heightMode !== void 0) say2(at3 + " sizes the node, which `heightMode` already does; leave one out");
      if ((k === "minWidth" || k === "maxWidth" || k === "minHeight" || k === "maxHeight") && !flex && !inFlex) say2(at3 + " needs auto-layout on the node or its parent");
    }
    const fills = nameList(t.fills);
    if (t.fills !== void 0 && Array.isArray(n.fills)) {
      const onPaints = n.fills.map((p) => isObj4(p) && isObj4(p.tokens) ? p.tokens.color : void 0);
      for (const name of fills) if (onPaints.indexOf(name) < 0) say2("`tokens.fills` names '" + name + "', which no paint in `fills` is bound to; bind the paint instead: `fills[i].tokens.color`");
    }
    const strokes = nameList(t.strokes);
    const colors = isObj4(n.strokes) && Array.isArray(n.strokes.colors) ? n.strokes.colors : null;
    if (t.strokes !== void 0 && colors && colors.length !== strokes.length) say2("`tokens.strokes` names " + strokes.length + " variable" + (strokes.length === 1 ? "" : "s") + " for " + colors.length + " stroke colour" + (colors.length === 1 ? "" : "s") + "; give one per colour, in order (or leave `strokes.colors` out)");
  }
  var NODE_ID = /^[^\s:;]+:[^\s:;]+$/;
  var INSTANCE_LAYER = /^I[^\s]*;/;
  var CLONE_RULES = {
    clone: (v) => typeof v !== "string" ? 'must be the id of the node to copy (e.g. "12:34")' : INSTANCE_LAYER.test(v) ? "'" + v + "' is a layer inside an instance, which is not copied on its own; copy the instance or a frame that holds it" : NODE_ID.test(v) ? null : 'must be a node id (e.g. "12:34", as the read gives it); a copy names its source by id, never by name',
    edits: (v) => isObj4(v) ? null : "must be an object of a layer of the source (its exact name, or its id) \u2192 the fields it changes",
    handle: NODE_RULES.handle,
    key: NODE_RULES.key,
    x: num,
    y: num,
    absolute: trueOnly,
    grow: NODE_RULES.grow,
    alignSelf: NODE_RULES.alignSelf
  };
  var NOT_ON_CLONE = {
    type: "a copy's type is its source's, so the field is refused",
    children: "a copy's layers come from its source; change them with `edits` (a layer's name or id \u2192 its fields)"
  };
  function runProblems(n, runs, say2) {
    const joined2 = runs.map((r) => r.text).join("");
    if (n.text !== void 0 && n.text !== joined2) say2("`text` is not the runs joined (" + JSON.stringify(joined2.length > 60 ? joined2.slice(0, 60) + "\u2026" : joined2) + "); leave `text` out with `runs`, or make the two match");
    for (const k of ["href", "list", "indent"]) if (n[k] !== void 0) say2("`" + k + "` beside `runs`: give it on each run it is on, as the read does");
    if (isObj4(n.propRefs) && n.propRefs.characters !== void 0) say2("a text that follows a property (`propRefs.characters`) shows the property's value in one style; leave `runs` out");
    for (const p of runParagraphs(runs)) {
      const first2 = p.runs[0];
      if (!first2) continue;
      for (const r of p.runs.slice(1)) {
        for (const k of ["list", "indent"]) {
          if (r.run[k] === first2.run[k]) continue;
          say2("`runs[" + first2.index + "]` and `runs[" + r.index + "]` are in one paragraph but differ in `" + k + "` (a paragraph is in one list, at one level); give them the same, or start a new line between them");
        }
      }
    }
  }
  function runSummary(runs, nodeFont, styled2) {
    const out = { fonts: [], textStyles: [], variables: [], unbound: 0, unset: [], faded: [] };
    const partial = runs.filter((r) => r.text.length > 0).length > 1;
    const add = (list, v) => {
      if (list.indexOf(v) < 0) list.push(v);
    };
    const base2 = { family: typeof (nodeFont && nodeFont.family) === "string" ? String(nodeFont && nodeFont.family) : void 0, weight: typeof (nodeFont && nodeFont.weight) === "string" ? String(nodeFont && nodeFont.weight) : void 0 };
    runs.forEach((r, i) => {
      const f = r.font || {};
      const overStyle = styled2 || r.textStyle !== void 0;
      if (r.textStyle !== void 0) add(out.textStyles, r.textStyle);
      const fills = r.tokens && r.tokens.fills;
      const fill = typeof fills === "string" ? fills : Array.isArray(fills) ? fills[0] : void 0;
      if (fill !== void 0) add(out.variables, fill);
      else if (f.color !== void 0) out.unbound++;
      const c = fill !== void 0 && partial ? parseHexColor(f.color) : null;
      if (c && c.a !== void 0 && c.a < 1) out.faded.push("`runs[" + i + "].font.color` " + JSON.stringify(f.color) + " bound to '" + fill + "'");
      if (overStyle) {
        for (const k of RUN_STYLE_FONT_FIELDS) if (f[k] !== void 0) out.unset.push("`runs[" + i + "].font." + k + "`");
      } else if (f.family !== void 0 || f.weight !== void 0) {
        const family = f.family !== void 0 ? f.family : base2.family;
        const weight = f.weight !== void 0 ? f.weight : base2.weight;
        const font = fontOf({ ...family !== void 0 ? { family } : {}, ...weight !== void 0 ? { weight } : {} });
        if (!out.fonts.some((x) => x.family === font.family && x.weight === font.weight)) out.fonts.push(font);
      }
    });
    return out;
  }
  var FADED_RUN = (n) => " " + (n === 1 ? "lands" : "land") + " at full strength: Figma keeps no opacity of its own on a colour variable bound to part of a text (only on the whole text's); give the run a variable whose colour has that alpha, or make it one run for the whole text";
  function placeProblems(n, parentFlex, say2, warn) {
    const isRoot = parentFlex === null;
    for (const axis of ["widthMode", "heightMode"]) {
      if (n[axis] === "fill" && parentFlex !== true) say2("`" + axis + ': "fill"` needs a parent with auto-layout' + (isRoot ? " (this is the root)" : ""));
    }
    if (parentFlex !== true) {
      for (const k of ["absolute", "grow", "alignSelf"]) if (n[k] !== void 0) say2("`" + k + "` needs a parent with auto-layout");
    }
    if (n.absolute === true && parentFlex === true) {
      for (const axis of ["widthMode", "heightMode"]) if (n[axis] === "fill") say2("`" + axis + ': "fill"` is not on an `absolute` child (it is out of the auto-layout flow)');
      if (n.grow === 1) say2("`grow: 1` is not on an `absolute` child (it is out of the auto-layout flow)");
      if (n.alignSelf === "stretch") say2('`alignSelf: "stretch"` is not on an `absolute` child (it is out of the auto-layout flow)');
    }
    if (parentFlex === true && n.absolute !== true && (n.x !== void 0 || n.y !== void 0)) {
      warn("`x`/`y` have no effect inside auto-layout (add `absolute: true` to place it)");
    }
  }
  function checkTreeWith(spec, patch) {
    const problems = [];
    const summary = { frames: 0, texts: 0, instances: 0, svgs: 0, clones: 0, sources: [], refs: { components: [], variables: [], textStyles: [], paintStyles: [], effectStyles: [] }, unbound: 0, handles: [], fonts: [], warnings: [] };
    const ex = expandTree(spec, MAX_TREE_NODES);
    if (ex.problems.length) return { problems: ex.problems, summary, expanded: null, labels: ex.labels };
    summary.warnings.push(...ex.warnings);
    const tree = ex.tree;
    const root = componentRootOf(tree);
    const variantList = root && root.type === "COMPONENT_SET" && isObj4(tree) && Array.isArray(tree.children) ? tree.children : [];
    const firstVariant = variantList[0];
    const columns = isObj4(firstVariant) && typeof firstVariant.name === "string" ? variantColumns(firstVariant.name) : [];
    const declared = isObj4(tree) ? propDefsOf(tree) : [];
    const comp = root && isObj4(tree) ? { ...root, defs: new Map(declared.map(([k, d]) => [k, d.type])), defaults: new Map(declared.map(([k, d]) => [k, d.default])), used: /* @__PURE__ */ new Set() } : null;
    const seenHandles = /* @__PURE__ */ new Set();
    const seenFonts = /* @__PURE__ */ new Set();
    const addRef = (list, name) => {
      if (typeof name === "string" && list.indexOf(name) < 0) list.push(name);
    };
    let count2 = 0;
    let tooMany = false;
    const handleOf = (n, say2) => {
      if (typeof n.handle !== "string" || !n.handle) return;
      if (seenHandles.has(n.handle)) say2("handle '" + n.handle + "' is used twice; a handle names one node");
      seenHandles.add(n.handle);
    };
    const cloneNode = (n, path, parentFlex) => {
      const before = problems.length;
      const say2 = (msg) => {
        problems.push(path + ": " + msg);
      };
      const own4 = {};
      const set = {};
      for (const k of Object.keys(n)) {
        const v = n[k];
        if (v === void 0) continue;
        if (Object.prototype.hasOwnProperty.call(NOT_ON_CLONE, k)) problems.push(path + "." + k + ": not on a copy \u2014 " + NOT_ON_CLONE[k]);
        else Object.defineProperty(Object.prototype.hasOwnProperty.call(CLONE_RULES, k) ? own4 : set, k, { value: v, enumerable: true, writable: true, configurable: true });
      }
      problems.push(...objectProblems(own4, CLONE_RULES, path));
      const self = Object.keys(set).length ? patch(set, path) : null;
      if (self) problems.push(...self.problems);
      if (parentFlex !== null && n.key !== void 0) say2("`key` names a whole result, so only the root carries it");
      else if (n.key !== void 0) say2("a copy as the root cannot carry a `key` yet (a re-send would make a second copy); put the copy in a frame that carries the key");
      if (parentFlex === null && n.hidden !== void 0) say2("`hidden` on the root copy: the copy shows what its source shows; hide it with a patch once it has landed");
      placeProblems(n, parentFlex, say2, (m) => summary.warnings.push(path + ": " + m));
      const edits = [];
      if (isObj4(n.edits)) {
        const keys = Object.keys(n.edits).filter((k) => isObj4(n.edits) && n.edits[k] !== void 0);
        if (!keys.length) say2("`edits` is empty; leave it out for an exact copy");
        for (const k of keys) {
          if (!k.trim()) {
            say2("`edits` has an empty layer name");
            continue;
          }
          if (n.clone === k) {
            say2("`edits` names the source itself ('" + k + "'); change the copy with the node's own fields");
            continue;
          }
          const r = patch(n.edits[k], path + ".edits[" + JSON.stringify(k) + "]");
          problems.push(...r.problems);
          edits.push(r);
        }
      }
      handleOf(n, say2);
      if (problems.length !== before) return;
      summary.clones++;
      addRef(summary.sources, n.clone);
      if (typeof n.handle === "string" && n.handle) summary.handles.push(n.handle);
      for (const r of self ? [self, ...edits] : edits) {
        for (const v of r.summary.refs.variables) addRef(summary.refs.variables, v);
        for (const t of r.summary.refs.textStyles) addRef(summary.refs.textStyles, t);
        for (const t of r.summary.refs.paintStyles) addRef(summary.refs.paintStyles, t);
        for (const t of r.summary.refs.effectStyles) addRef(summary.refs.effectStyles, t);
        summary.unbound += r.summary.unbound;
        summary.warnings.push(...r.summary.warnings);
      }
    };
    const walk = (n, at3, depth, parentFlex) => {
      if (++count2 > MAX_TREE_NODES) {
        tooMany = true;
        return;
      }
      const label9 = isObj4(n) ? ex.labels.get(n) : void 0;
      const path = label9 !== void 0 ? label9 : at3;
      if (!isObj4(n)) {
        problems.push(path + ": must be a node object");
        return;
      }
      if (depth > MAX_TREE_DEPTH) {
        problems.push(path + ": nested deeper than " + MAX_TREE_DEPTH + " levels");
        return;
      }
      if (n.clone !== void 0) {
        cloneNode(n, path, parentFlex);
        return;
      }
      const before = problems.length;
      const isRoot = parentFlex === null;
      const compType = n.type === "COMPONENT" || n.type === "COMPONENT_SET" ? n.type : null;
      const isCompRoot = isRoot && compType !== null;
      const isVariant = depth === 1 && comp !== null && comp.type === "COMPONENT_SET";
      const fields2 = {};
      for (const k of Object.keys(n)) if (!(isCompRoot && k === "props")) Object.defineProperty(fields2, k, { value: n[k], enumerable: true, writable: true, configurable: true });
      problems.push(...objectProblems(fields2, NODE_RULES, path));
      const kind = nodeKind(n);
      if (kind === null) problems.push(path + ".type: '" + String(n.type) + "' cannot be written yet (FRAME, TEXT, INSTANCE and SVG can; COMPONENT and COMPONENT_SET on the root)");
      const flex = isFlex(n);
      const say2 = (msg) => {
        problems.push(path + ": " + msg);
      };
      if (compType !== null && !isRoot && !(isVariant && compType === "COMPONENT")) {
        say2('`type: "' + compType + "\"` is only on the spec's root: a component is made whole, by a spec of its own (put an instance of it here, by name, once it exists)");
      }
      if (isVariant && compType !== "COMPONENT") say2("a component set holds only its variants (each a COMPONENT)");
      if (isCompRoot) {
        if (typeof n.name !== "string" || !n.name.trim()) say2("a component needs a `name`: a later spec uses it by that name, and sending the same name again updates it in place");
        if (n.key !== void 0) say2("a component's name is its key: leave `key` out (the same name sent again updates it in place)");
        if (n.component !== void 0 && n.component !== n.name) say2("`component` on a component root is only the read's echo of its own `name`; leave it out");
        if (n.props !== void 0) problems.push(...propDefsProblems(n.props, path + ".props", columns));
      }
      if (isVariant && n.props !== void 0) say2("a variant's properties are the set's: declare them in the root's `props`");
      if (isVariant && n.key !== void 0) say2("a component's name is its key: leave `key` out");
      if (n.propRefs !== void 0 && isObj4(n.propRefs) && propRefsShape(n.propRefs) === null) {
        if (!comp) say2("`propRefs` wires a layer to a property of the component it is in, so it is only inside a COMPONENT or COMPONENT_SET root");
        else if (isCompRoot || isVariant) say2("`propRefs` wires a layer inside the component to one of its properties; the component itself cannot be wired");
        else {
          for (const f of PROP_REF_FIELDS) {
            const prop = n.propRefs[f];
            if (typeof prop !== "string") continue;
            const at4 = "`propRefs." + f + "`";
            const want = PROP_REF_TYPES[f];
            const has3 = comp.defs.get(prop);
            if (has3 === void 0) {
              const near6 = nearestNames(prop, [...comp.defs.keys()]);
              say2(at4 + " names '" + prop + "', which the component does not declare in its root's `props`" + (near6.length ? "; closest: " + quoteList(near6) : comp.defs.size ? "; it declares " + quoteList([...comp.defs.keys()]) : " (it declares none)"));
              continue;
            }
            comp.used.add(prop);
            if (has3 !== want) say2(at4 + " names '" + prop + "', a " + has3 + " property; `" + f + "` follows a " + want + " property");
            if (f === "characters" && kind !== "TEXT") say2(at4 + ": only a TEXT layer's text follows a property");
            const def = comp.defaults.get(prop);
            if (has3 === want && f === "characters" && n.text !== void 0 && n.text !== def) say2("`text` " + JSON.stringify(n.text) + " differs from the default of '" + prop + "' (" + JSON.stringify(def) + "), which the text follows (`propRefs.characters`); change the property's default instead");
            if (has3 === want && f === "visible" && n.hidden !== void 0 && typeof def === "boolean" && n.hidden !== !def) say2("`hidden: " + String(n.hidden) + "` differs from the default of '" + prop + "' (" + String(def) + "), which the layer's visibility follows (`propRefs.visible`); change the property's default instead");
            if (f === "mainComponent" && kind !== "INSTANCE") say2(at4 + ": only an INSTANCE swaps its component (this is a " + String(kind) + ")");
          }
        }
      }
      if (!isRoot && n.key !== void 0) say2("`key` names a whole result, so only the root carries it");
      if (kind === "TEXT") {
        if (typeof n.text !== "string" && n.runs === void 0) say2("a TEXT node needs `text` (or `runs`)");
        if (Array.isArray(n.runs) && runsShape(n.runs) === null) {
          const bad = runFieldProblems(n.runs, path + ".runs");
          problems.push(...bad);
          if (!bad.length) runProblems(n, n.runs, say2);
        }
        for (const k of ["children", "layout", "clip", "radius", "sizeLimits", "strokesInLayout"]) if (n[k] !== void 0) say2("`" + k + "` is not on a TEXT node");
        for (const k of ["svg", "svgFile", "color"]) if (n[k] !== void 0) say2("`" + k + "` is only on an SVG node");
        if (n.maxLines !== void 0 && n.truncate !== true) summary.warnings.push(path + ": `maxLines` has no effect without `truncate: true`, so it is not set");
      } else if (kind === "FRAME") {
        for (const k of ["text", "font", "runs", "href", "list", "indent", "autoResize", "truncate", "maxLines"]) if (n[k] !== void 0) say2("`" + k + "` is only on a TEXT node (give the node `text`)");
        for (const k of ["svg", "svgFile", "color"]) if (n[k] !== void 0) say2("`" + k + "` is only on an SVG node");
      } else if (kind === "SVG") {
        if (n.svg === void 0 && n.svgFile === void 0) say2("an SVG node needs `svg` (its markup) or `svgFile` (a path to an .svg file, read by the server)");
        for (const k of Object.keys(n)) if (n[k] !== void 0 && !SVG_FIELDS.has(k) && settable(NODE_RULES, k)) say2("`" + k + "` is not on an SVG node (its layers come from the markup; recolour it with `color`)");
        for (const axis of ["widthMode", "heightMode"]) if (n[axis] === "hug") say2("`" + axis + ': "hug"` is not on an SVG node (it has no auto-layout; give `box`, or `fill` in an auto-layout parent)');
        if (isObj4(n.propRefs) && (n.propRefs.characters !== void 0 || n.propRefs.mainComponent !== void 0)) say2("an SVG node follows only a boolean property (`propRefs.visible`)");
      } else if (kind === "INSTANCE") {
        if (n.component === void 0) say2("an INSTANCE node needs `component` (a component's name, key or id)");
        for (const k of Object.keys(n)) if (n[k] !== void 0 && !INSTANCE_FIELDS.has(k) && settable(NODE_RULES, k)) say2("`" + k + "` is not on an INSTANCE node (its content comes from its component; set its `props`)");
      }
      if (kind !== "INSTANCE") {
        for (const k of ["component", "props"]) if (n[k] !== void 0 && !isCompRoot && !(isVariant && k === "props")) say2("`" + k + "` is only on an INSTANCE node");
      }
      if (isObj4(n.styles) && n.styles.text !== void 0 && kind !== "TEXT") say2("`styles.text` is only on a TEXT node");
      for (const axis of ["widthMode", "heightMode"]) {
        if (n[axis] === "hug" && !flex && kind === "FRAME") say2("`" + axis + ': "hug"` needs the node itself to have auto-layout (layout.display "flex") or be TEXT');
      }
      if (isObj4(n.tokens) && kind !== null && kind !== "CLONE") tokenProblems(n, n.tokens, kind, flex, parentFlex === true, say2);
      placeProblems(n, parentFlex, say2, (m) => summary.warnings.push(path + ": " + m));
      if (n.sizeLimits !== void 0 && !flex && parentFlex !== true) say2("`sizeLimits` needs auto-layout on the node or its parent");
      if (kind === "FRAME" && n.strokesInLayout === true && !flex) summary.warnings.push(path + ": `strokesInLayout` has no effect without auto-layout on the frame, so it is not set");
      if (kind !== null) {
        const spread = spreadWarning(n, kind);
        if (spread !== null) summary.warnings.push(path + ": " + spread);
      }
      if (isObj4(n.layout) && n.layout.display === "flex") {
        const l = n.layout;
        const column = l.flexDirection === "column";
        if (l.alignItems === "baseline" && column) say2('`layout.alignItems: "baseline"` works only in a row (Figma refuses it in a column)');
        if (l.flexWrap === void 0) {
          for (const k of ["rowGap", "columnGap", "alignContent"]) if (l[k] !== void 0) say2("`layout." + k + '` needs `flexWrap: "wrap"`');
        }
        if (l.flexWrap !== void 0 && (column ? l.rowGap : l.columnGap) !== void 0) {
          say2("`layout." + (column ? "rowGap" : "columnGap") + "` is the main-axis gap in a wrapping " + (column ? "column" : "row") + "; use `gap`, and `" + (column ? "columnGap" : "rowGap") + "` between the wrapped tracks");
        }
      }
      if (kind === "TEXT" && isObj4(n.strokes) && n.strokes.weights !== void 0) say2("`strokes.weights` (per side) is not on a TEXT node; use `strokes.weight`");
      if (isObj4(n.sizeLimits)) {
        const m = n.sizeLimits;
        if (isNum(m.minWidth) && isNum(m.maxWidth) && m.minWidth > m.maxWidth) say2("`sizeLimits.minWidth` is above `maxWidth`");
        if (isNum(m.minHeight) && isNum(m.maxHeight) && m.minHeight > m.maxHeight) say2("`sizeLimits.minHeight` is above `maxHeight`");
      }
      if (isObj4(n.layout) && n.layout.mode === "absolute") {
        const l = n.layout;
        if (l.display !== void 0) say2('`layout` is either `display: "flex"` or `mode: "absolute"`, not both');
        else for (const k of Object.keys(l)) if (l[k] !== void 0 && k !== "mode" && k !== "width" && k !== "height" && settable(LAYOUT_RULES, k)) say2("`layout." + k + '` is an auto-layout field; `mode: "absolute"` has none (use `display: "flex"`)');
      }
      if (isObj4(n.layout) && n.layout.display === void 0 && n.layout.mode === void 0) say2('`layout` needs `display: "flex"` (or `mode: "absolute"` for none)');
      handleOf(n, say2);
      if (problems.length === before && kind !== null && kind !== "CLONE") {
        const styled2 = isObj4(n.styles) && typeof n.styles.text === "string";
        if (kind === "TEXT") {
          summary.texts++;
          if (styled2) {
            const set = isObj4(n.font) ? STYLE_FONT_FIELDS.filter((k) => isObj4(n.font) && n.font[k] !== void 0) : [];
            if (set.length) summary.warnings.push(path + ": " + set.map((k) => "`font." + k + "`").join(", ") + " " + (set.length === 1 ? "is" : "are") + " set by the text style, so " + (set.length === 1 ? "it is" : "they are") + " not set");
          } else {
            const f = fontOf(isObj4(n.font) ? n.font : void 0);
            const key = f.family + "|" + f.weight;
            if (!seenFonts.has(key)) {
              seenFonts.add(key);
              summary.fonts.push(f);
            }
          }
          if (Array.isArray(n.runs)) {
            const r = runSummary(n.runs, isObj4(n.font) ? n.font : void 0, styled2);
            for (const f of r.fonts) {
              const key = f.family + "|" + f.weight;
              if (!seenFonts.has(key)) {
                seenFonts.add(key);
                summary.fonts.push(f);
              }
            }
            for (const t of r.textStyles) addRef(summary.refs.textStyles, t);
            for (const v of r.variables) addRef(summary.refs.variables, v);
            summary.unbound += r.unbound;
            if (r.faded.length) summary.warnings.push(path + ": " + r.faded.join(", ") + FADED_RUN(r.faded.length));
            if (r.unset.length) summary.warnings.push(path + ": " + r.unset.join(", ") + " " + (r.unset.length === 1 ? "is" : "are") + " set by the text style, so " + (r.unset.length === 1 ? "it is" : "they are") + " not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)");
          }
        } else if (kind === "INSTANCE") summary.instances++;
        else if (kind === "SVG") summary.svgs++;
        else if (compType === null) summary.frames++;
        if (typeof n.handle === "string" && n.handle) summary.handles.push(n.handle);
        if (kind === "INSTANCE") addRef(summary.refs.components, n.component);
        if (isCompRoot) for (const c of propDefComponents(n)) addRef(summary.refs.components, c);
        if (styled2 && isObj4(n.styles)) addRef(summary.refs.textStyles, n.styles.text);
        if (isObj4(n.styles)) {
          for (const k of ["fill", "stroke"]) if (typeof n.styles[k] === "string") addRef(summary.refs.paintStyles, n.styles[k]);
        }
        if (isObj4(n.styles)) addRef(summary.refs.effectStyles, n.styles.effect);
        for (const name of effectVariables(n.effects)) addRef(summary.refs.variables, name);
        if (Array.isArray(n.fills)) {
          for (const p of n.fills) if (isObj4(p) && isObj4(p.tokens)) addRef(summary.refs.variables, p.tokens.color);
        }
        if (isObj4(n.tokens)) for (const v of Object.values(n.tokens)) for (const name of nameList(v)) addRef(summary.refs.variables, name);
        summary.unbound += unboundOf(n, kind);
      }
      if (Array.isArray(n.children)) n.children.forEach((c, i) => walk(c, path + ".children[" + i + "]", depth + 1, flex));
    };
    if (!isObj4(tree)) problems.push("tree: must be a node object (the root frame)");
    else {
      walk(tree, "tree", 0, null);
      if (comp && isObj4(tree)) {
        for (const name of comp.defs.keys()) if (!comp.used.has(name)) summary.warnings.push("tree.props[" + JSON.stringify(name) + "]: no layer uses it (wire one with `propRefs`), so an instance can set it but nothing shows it");
        summary.component = { type: comp.type, name: comp.name, variants: comp.type === "COMPONENT_SET" && Array.isArray(tree.children) ? tree.children.length : 0, props: [...comp.defs.keys()] };
      }
      const k = nodeKind(tree);
      if (k !== "FRAME" && k !== "CLONE") problems.push("tree: the root must be a FRAME (a screen)" + (k === "INSTANCE" || k === "TEXT" || k === "SVG" ? "; put the " + (k === "INSTANCE" ? "instance" : k === "SVG" ? "drawing (an icon: inside a COMPONENT root)" : "text") + " inside one" : ""));
      if (tooMany) problems.push("tree: more than " + MAX_TREE_NODES + " nodes \u2014 send a large screen as several trees");
    }
    return { problems, summary, expanded: problems.length || !isObj4(tree) ? null : tree, labels: ex.labels };
  }
  function treeRefusal(problems) {
    const first2 = problems[0];
    if (problems.length === 1 && first2 !== void 0) return first2 + ". Nothing was changed.";
    return problems.length + " problems in the tree spec \u2014 nothing was changed:\n" + problems.join("\n");
  }
  function givenSize(spec) {
    return { w: spec.box ? spec.box.w : spec.layout && spec.layout.width, h: spec.box ? spec.box.h : spec.layout && spec.layout.height };
  }
  var VARIANT_GAP = 20;
  function variantColumn(boxes, moves) {
    const at3 = [];
    let y = VARIANT_GAP;
    let width = 0;
    let height = 0;
    boxes.forEach((b, i) => {
      const to = moves(i) ? { x: VARIANT_GAP, y } : null;
      at3.push(to);
      const bx = to ? to.x : b.x, by = to ? to.y : b.y;
      y = Math.max(y, by + b.height + VARIANT_GAP);
      width = Math.max(width, bx + b.width + VARIANT_GAP);
      height = Math.max(height, by + b.height + VARIANT_GAP);
    });
    return { at: at3, width, height };
  }
  function builtSize(spec, unknown) {
    const given = givenSize(spec);
    if (given.w !== void 0 || given.h !== void 0 || spec.box !== void 0 || spec.type !== "COMPONENT_SET" || spec.layout && spec.layout.display === "flex") return given;
    const variants = spec.children || [];
    const col = variantColumn(variants.map((v) => {
      const g = givenSize(v);
      return { x: v.x !== void 0 ? v.x : 0, y: v.y !== void 0 ? v.y : 0, width: g.w !== void 0 ? g.w : unknown, height: g.h !== void 0 ? g.h : unknown };
    }), (i) => {
      const v = variants[i];
      return !v || v.x === void 0 && v.y === void 0;
    });
    return col.width > 0 && col.height > 0 ? { w: col.width, h: col.height } : given;
  }
  function sizePhrase(spec) {
    const { w, h } = givenSize(spec);
    const other = (mode, side2) => side2 + (mode === "hug" ? " hugs content" : mode === "fill" ? " fills its parent" : " left at Figma's default");
    if (typeof w === "number" && typeof h === "number") return w + "\xD7" + h;
    if (typeof w === "number") return w + " wide, " + other(spec.heightMode, "height");
    if (typeof h === "number") return h + " tall, " + other(spec.widthMode, "width");
    return "";
  }
  function describeTree(spec, place3, s) {
    const sized = sizePhrase(spec);
    const size2 = sized ? " " + sized : "";
    const al = spec.layout && spec.layout.display === "flex" ? ", " + (spec.layout.flexDirection === "column" ? "vertical" : "horizontal") + " auto-layout" : "";
    const nodes = s.frames + s.texts + s.instances + s.svgs + s.clones;
    const plural6 = (n, one) => n + " " + one + (n === 1 ? "" : "s");
    const p = place3 || {};
    const at3 = spec.x !== void 0 || spec.y !== void 0 ? " at " + (spec.x !== void 0 ? spec.x : "auto") + "," + (spec.y !== void 0 ? spec.y : "auto") : "";
    const where = describePlace(p) + (p.section !== void 0 ? (at3 ? at3 + " inside it" : ", placed beside the frames already in it") + " (the section grows if needed)" : at3 || ", placed beside the existing frames");
    const edited = (n) => {
      const e = n.edits ? Object.keys(n.edits).length : 0;
      return e ? " with " + plural6(e, "layer") + " changed" : "";
    };
    const c = s.component;
    const what = c ? c.type === "COMPONENT_SET" ? "component set '" + c.name + "' of " + plural6(c.variants, "variant") : "component '" + c.name + "'" : "frame '" + (spec.name || "Frame") + "'";
    const parts = [
      spec.clone !== void 0 ? "creates a copy of node " + spec.clone + (spec.name !== void 0 ? " named '" + spec.name + "'" : "") + edited(spec) + " " + where : "creates " + what + size2 + al + " with " + nodes + " node" + (nodes === 1 ? "" : "s") + (c ? " inside" : "") + " (" + plural6(s.frames, "frame") + ", " + plural6(s.texts, "text") + (s.instances ? ", " + plural6(s.instances, "instance") : "") + (s.svgs ? ", " + plural6(s.svgs, "SVG drawing") : "") + (s.clones ? ", " + s.clones + (s.clones === 1 ? " copy" : " copies") : "") + ") " + where
    ];
    if (s.clones > (spec.clone !== void 0 ? 1 : 0)) parts.push("copies node" + (s.sources.length === 1 ? " " : "s ") + quoteList(s.sources) + " (each copy with its layers and their values; a source stays as it is)");
    if (c && c.props.length) parts.push("properties " + quoteList(c.props));
    if (c) parts.push("a component's name is its key: when the file has a component named '" + c.name + "' that a write made, it is updated in place instead (same ids, so its instances follow) and the reply lists only what changed; one made by hand is refused");
    if (spec.key !== void 0) parts.push("key '" + spec.key + "': when the file already holds this key's earlier result, that result is updated in place instead (same ids, only the fields that differ from the spec sent last time) and the reply lists only what changed");
    if (s.handles.length) parts.push("ids come back for " + quoteList(s.handles));
    if (s.fonts.length) parts.push("fonts " + quoteList(s.fonts.map((f) => f.family + " " + f.weight)));
    const { components: components2, variables, textStyles, paintStyles, effectStyles } = s.refs;
    if (components2.length) parts.push("components " + quoteList(components2));
    if (variables.length) parts.push("variables " + quoteList(variables));
    if (textStyles.length) parts.push("text styles " + quoteList(textStyles));
    if (paintStyles.length) parts.push("paint styles " + quoteList(paintStyles));
    if (effectStyles.length) parts.push("effect styles " + quoteList(effectStyles));
    if (s.unbound) parts.push(plural6(s.unbound, "raw value") + " left unbound");
    const checked = (components2.length + variables.length + textStyles.length + paintStyles.length + effectStyles.length ? (p.section !== void 0 ? "the page, its section, fonts and names" : "the page, fonts and names") + " are checked against the file when applied (a library item is imported only then)" : (p.section !== void 0 ? "the page, its section and fonts" : "the page and fonts") + " are checked against the file when applied") + (s.clones ? "; so are the nodes copied and the layers their edits name" : "");
    return parts.join("; ") + " \u2014 " + checked + ", and nothing lands unless all of it does";
  }

  // ../bridge/src/patch-spec.ts
  var bool = (v) => typeof v === "boolean" ? null : "must be true or false";
  var PATCH_LAYOUT_RULES = {
    ...LAYOUT_RULES,
    width: refuse("set the size with `box`"),
    height: refuse("set the size with `box`"),
    flexWrap: oneOf("wrap", "nowrap"),
    alignContent: oneOf("space-between", "auto"),
    reverseZ: bool
  };
  var PATCH_STROKE_RULES = {
    colors: (v) => Array.isArray(v) ? (() => {
      for (const [i, c] of v.entries()) {
        const bad = hex(c);
        if (bad !== null) return "[" + i + "] " + bad;
      }
      return null;
    })() : "must be a list of hex colours ([] removes the strokes)",
    weight: nonNeg,
    weights: objOf(SIDES),
    align: oneOf("inside", "outside", "center"),
    paints: refuse("only solid stroke `colors` can be written yet")
  };
  var tokenValue = (v) => v === null ? null : ref(v);
  var tokenList = (v) => v === null ? null : typeof v === "string" ? ref(v) : Array.isArray(v) && v.length > 0 ? (() => {
    for (const [i, x] of v.entries()) {
      const bad = ref(x);
      if (bad !== null) return "[" + i + "] " + bad;
    }
    return null;
  })() : "must be a variable's name, key or id, a non-empty list of them, or null to unbind";
  var PATCH_TOKEN_RULES = {
    ...Object.fromEntries(NUMBER_TOKEN_FIELDS.map((k) => [k, tokenValue])),
    fills: tokenList,
    strokes: tokenList,
    characters: refuse("a text's content cannot be bound to a variable yet; give `text`"),
    visible: refuse("visibility cannot be bound to a variable yet; give `hidden`"),
    cornerRadius: refuse("bind each corner: topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius")
  };
  var BOX_RULES2 = {
    w: size,
    h: size,
    x: refuse("a patch does not move a node; `move` changes its parent"),
    y: refuse("a patch does not move a node; `move` changes its parent")
  };
  var PATCH_FIELDS = {
    props: propsCheck,
    name: str,
    hidden: bool,
    opacity: unit,
    layout: objOf(PATCH_LAYOUT_RULES),
    box: (v) => {
      if (!isObj4(v)) return "must be an object {w, h}";
      const bad = objOf(BOX_RULES2)(v);
      return bad !== null ? bad : v.w === void 0 && v.h === void 0 ? "needs `w`, `h` or both" : null;
    },
    widthMode: oneOf("fill", "hug", "fixed"),
    heightMode: oneOf("fill", "hug", "fixed"),
    radius: NODE_RULES.radius,
    fills: fillsCheck,
    strokes: (v) => {
      if (!isObj4(v)) return "must be an object";
      const bad = objOf(PATCH_STROKE_RULES)(v);
      return bad !== null ? bad : Object.keys(v).every((k) => v[k] === void 0) ? "is empty" : null;
    },
    effects: effectsCheck,
    styles: objOf(STYLE_RULES),
    text: str,
    runs: NODE_RULES.runs,
    autoResize: oneOf("width_and_height", "height", "truncate", "none"),
    tokens: objOf(PATCH_TOKEN_RULES)
  };
  var PATCH_FIELD_NAMES = Object.keys(PATCH_FIELDS);
  var NOT_PATCHED = {
    type: "a node's type cannot change",
    children: "a patch changes one node; change each child by its own id (or `move` it)",
    handle: "a handle names a node a createTree op creates",
    key: "a key names a createTree result; send its spec again to update it",
    id: "the node is named by the op's `nodeId`",
    component: "swapping an instance's component cannot be written yet; set its `props`",
    x: "a patch does not move a node; `move` changes its parent",
    y: "a patch does not move a node; `move` changes its parent",
    font: "a text's font cannot be patched yet; name a text style in `styles.text`",
    reactions: "a layer's prototype interactions are set with a setReactions op {nodeId, reactions}",
    href: "a link is set with the text: give `runs` (one run of the whole text, with its `href`, for a uniform link)",
    list: "a list is set with the text: give `runs` (each run with its `list`)",
    indent: "a list's nesting is set with the text: give `runs` (each run with its `list` and `indent`)",
    svg: "a drawing is made whole from its markup by a createTree SVG node; send its keyed spec again with the new markup (it is drawn anew), or delete it and create another",
    svgFile: "a drawing is made whole from its markup by a createTree SVG node; send its keyed spec again with the new file (it is drawn anew), or delete it and create another",
    color: "a drawing's one colour is set when it is made (a createTree SVG node's `color`); patch a vector's `fills` by its id, or send the keyed spec again"
  };
  var settableIn = (rules) => Object.keys(rules).filter((k) => {
    const r = rules[k];
    return r !== void 0 && !isRefuse(r);
  });
  function checkPatch(set, path = "set") {
    const summary = { fields: [], refs: { variables: [], textStyles: [], paintStyles: [], effectStyles: [] }, unbound: 0, warnings: [] };
    if (!isObj4(set)) return { problems: [path + ': must be an object of the fields to change, e.g. {text: "\u2026"}'], summary };
    const problems = [];
    const say2 = (m) => {
      problems.push(path + ": " + m);
    };
    for (const [k, v] of Object.entries(set)) {
      if (v === void 0) continue;
      const at3 = path + "." + k;
      if (Object.prototype.hasOwnProperty.call(PATCH_FIELDS, k)) continue;
      const why = Object.prototype.hasOwnProperty.call(NOT_PATCHED, k) ? NOT_PATCHED[k] : void 0;
      const tree = Object.prototype.hasOwnProperty.call(NODE_RULES, k) ? NODE_RULES[k] : void 0;
      if (why !== void 0) problems.push(at3 + ": a patch cannot set it \u2014 " + why);
      else if (tree !== void 0) problems.push(at3 + ": a read field a patch cannot set yet" + (isRefuse(tree) && tree.refuse ? " \u2014 " + tree.refuse : ""));
      else {
        const near6 = nearestNames(k, PATCH_FIELD_NAMES);
        problems.push(at3 + ": not a field a patch sets" + (near6.length ? "; closest: " + quoteList(near6) : ""));
      }
    }
    problems.push(...objectProblems(Object.fromEntries(Object.entries(set).filter(([k]) => Object.prototype.hasOwnProperty.call(PATCH_FIELDS, k))), PATCH_FIELDS, path));
    const fields2 = PATCH_FIELD_NAMES.filter((k) => set[k] !== void 0);
    if (!fields2.length && !problems.length) say2("sets nothing; give at least one of " + PATCH_FIELD_NAMES.join(", "));
    if (problems.length) return { problems, summary };
    const l = isObj4(set.layout) ? set.layout : null;
    if (l) {
      if (l.mode !== void 0 && l.display !== void 0) say2('`layout` is either `display: "flex"` or `mode: "absolute"`, not both');
      else if (l.mode !== void 0) {
        for (const k of Object.keys(l)) if (l[k] !== void 0 && k !== "mode" && settableIn(PATCH_LAYOUT_RULES).indexOf(k) >= 0) say2("`layout." + k + '` is an auto-layout field; `mode: "absolute"` removes auto-layout');
      }
      if (l.alignItems === "baseline" && l.flexDirection === "column") say2('`layout.alignItems: "baseline"` works only in a row (Figma refuses it in a column)');
      if (l.flexWrap === "nowrap") {
        for (const k of ["rowGap", "columnGap", "alignContent"]) if (l[k] !== void 0) say2("`layout." + k + '` needs wrapping; `flexWrap: "nowrap"` turns it off');
      }
    }
    const box = isObj4(set.box) ? set.box : null;
    if (box && box.w !== void 0 && set.widthMode !== void 0 && set.widthMode !== "fixed") say2('`box.w` gives a fixed width, which `widthMode: "' + String(set.widthMode) + '"` contradicts; leave one out');
    if (box && box.h !== void 0 && set.heightMode !== void 0 && set.heightMode !== "fixed") say2('`box.h` gives a fixed height, which `heightMode: "' + String(set.heightMode) + '"` contradicts; leave one out');
    const t = isObj4(set.tokens) ? set.tokens : {};
    if (t.width !== void 0 && t.width !== null && set.widthMode !== void 0 && set.widthMode !== "fixed") say2("`tokens.width` sizes the node, which `widthMode` already does; leave one out");
    if (t.height !== void 0 && t.height !== null && set.heightMode !== void 0 && set.heightMode !== "fixed") say2("`tokens.height` sizes the node, which `heightMode` already does; leave one out");
    if (Array.isArray(set.fills) && t.fills !== void 0) {
      const onPaints = set.fills.map((p) => isObj4(p) && isObj4(p.tokens) ? p.tokens.color : void 0);
      if (t.fills === null) say2("`tokens.fills: null` unbinds the node's paints, and `fills` replaces them; give one");
      else for (const name of typeof t.fills === "string" ? [t.fills] : Array.isArray(t.fills) ? t.fills : []) if (onPaints.indexOf(name) < 0) say2("`tokens.fills` names '" + String(name) + "', which no paint in `fills` is bound to; bind the paint instead: `fills[i].tokens.color`");
    }
    if (Array.isArray(set.runs)) {
      const bad = runFieldProblems(set.runs, path + ".runs");
      problems.push(...bad);
      if (!bad.length) runProblems(set, set.runs, say2);
    }
    const st = isObj4(set.strokes) ? set.strokes : null;
    if (st && Array.isArray(st.colors) && t.strokes !== void 0 && t.strokes !== null) {
      const n = typeof t.strokes === "string" ? 1 : Array.isArray(t.strokes) ? t.strokes.length : 0;
      if (n !== st.colors.length) say2("`tokens.strokes` names " + n + " variable" + (n === 1 ? "" : "s") + " for " + st.colors.length + " stroke colour" + (st.colors.length === 1 ? "" : "s") + "; give one per colour, in order");
    }
    if (problems.length) return { problems, summary };
    summary.fields = fields2;
    const add = (list, name) => {
      if (typeof name === "string" && list.indexOf(name) < 0) list.push(name);
    };
    if (Array.isArray(set.fills)) {
      for (const p of set.fills) if (isObj4(p) && isObj4(p.tokens)) add(summary.refs.variables, p.tokens.color);
    }
    for (const v of Object.values(t)) for (const name of typeof v === "string" ? [v] : Array.isArray(v) ? v : []) add(summary.refs.variables, name);
    if (isObj4(set.styles)) {
      add(summary.refs.textStyles, set.styles.text);
      add(summary.refs.paintStyles, set.styles.fill);
      add(summary.refs.paintStyles, set.styles.stroke);
      add(summary.refs.effectStyles, set.styles.effect);
    }
    for (const name of effectVariables(set.effects)) add(summary.refs.variables, name);
    summary.unbound = unboundOf2(set, t);
    if (Array.isArray(set.runs)) {
      const r = runSummary(set.runs, void 0, isObj4(set.styles) && set.styles.text !== void 0);
      for (const x of r.textStyles) add(summary.refs.textStyles, x);
      for (const x of r.variables) add(summary.refs.variables, x);
      summary.unbound += r.unbound;
      if (r.faded.length) summary.warnings.push(path + ": " + r.faded.join(", ") + FADED_RUN(r.faded.length));
      if (r.unset.length) summary.warnings.push(path + ": " + r.unset.join(", ") + " " + (r.unset.length === 1 ? "is" : "are") + " set by the text style, so " + (r.unset.length === 1 ? "it is" : "they are") + " not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)");
    }
    return { problems, summary };
  }
  function unboundOf2(set, t) {
    const has3 = (k) => t[k] !== void 0 && t[k] !== null;
    const paintStyled = (k) => isObj4(set.styles) && set.styles[k] !== void 0;
    let c = 0;
    if (Array.isArray(set.fills) && !paintStyled("fill")) {
      for (const p of set.fills) if (isObj4(p) && p.type !== "image" && p.tokens === void 0) c++;
    }
    const st = isObj4(set.strokes) ? set.strokes : null;
    if (st) {
      if (Array.isArray(st.colors) && !has3("strokes") && !paintStyled("stroke")) c += st.colors.length;
      if (st.weight !== void 0 && !has3("strokeWeight")) c++;
      if (isObj4(st.weights)) {
        for (const [side2, f] of [["top", "strokeTopWeight"], ["right", "strokeRightWeight"], ["bottom", "strokeBottomWeight"], ["left", "strokeLeftWeight"]]) if (st.weights[side2] !== void 0 && !has3(f)) c++;
      }
    }
    const l = isObj4(set.layout) ? set.layout : null;
    if (l) {
      if (l.gap !== void 0 && !has3("itemSpacing")) c++;
      if (Array.isArray(l.padding)) {
        for (const f of ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]) if (!has3(f)) c++;
      }
    }
    const corners = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]];
    if (typeof set.radius === "number") {
      if (!corners.every(([, f]) => has3(f))) c++;
    } else if (isObj4(set.radius)) {
      for (const [k, f] of corners) if (set.radius[k] !== void 0 && !has3(f)) c++;
    }
    return c + rawEffects(set);
  }
  function isPatchSet(v) {
    return checkPatch(v).problems.length === 0;
  }
  function patchRefusal(problems) {
    const first2 = problems[0];
    if (problems.length === 1 && first2 !== void 0) return first2 + ". Nothing was changed.";
    return problems.length + " problems in the patch \u2014 nothing was changed:\n" + problems.join("\n");
  }
  function patchRows(set, s) {
    return s.fields.map((f) => ({ field: f, to: JSON.stringify(set[f]) }));
  }
  function describePatch(nodeId, s) {
    const { variables, textStyles } = s.refs;
    const parts = ["node " + (nodeId || "?") + ": sets " + s.fields.join(", ")];
    if (variables.length) parts.push("variables " + quoteList(variables));
    if (textStyles.length) parts.push("text styles " + quoteList(textStyles));
    if (s.unbound) parts.push(s.unbound + " raw value" + (s.unbound === 1 ? "" : "s") + " left unbound");
    return parts.join("; ") + " \u2014 the node, its kind and the names are checked against the file when applied; the values it replaces are kept, and put back if a later op of the batch fails";
  }

  // ../bridge/src/rule-spec.ts
  var RULE_TOKEN_MIN = 25;
  var MAX_RULE_MATCHES = 2e3;
  var RULE_SAMPLES = 3;
  var RULE_KINDS = ["text", "fill", "variable", "instanceOf", "name"];
  var SCOPE_WORDS = ["selection", "page", "file"];
  var isObj5 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var isStr = (v) => typeof v === "string";
  var isKind = (k) => RULE_KINDS.indexOf(k) >= 0;
  function checkRule(o, at3) {
    const problems = [];
    const where = {};
    const w = o.where;
    if (!isObj5(w)) problems.push(at3 + '.where: must be an object of the rule, e.g. {text: "Sign in"} (' + RULE_KINDS.join(", ") + ")");
    else {
      let kinds = 0;
      for (const k of Object.keys(w)) {
        const v = w[k];
        if (v === void 0) continue;
        if (!isKind(k)) {
          problems.push(at3 + ".where." + k + ": not a rule kind (" + RULE_KINDS.join(", ") + ")");
          continue;
        }
        if (!isStr(v) || v === "") {
          problems.push(at3 + ".where." + k + ": must be a non-empty string");
          continue;
        }
        if (k === "fill" && !parseHexColor(v)) {
          problems.push(at3 + ".where.fill: '" + v + "' is not " + HEX_COLOR_HINT);
          continue;
        }
        where[k] = v;
        kinds++;
      }
      if (!kinds && !problems.length) problems.push(at3 + ".where: give at least one of " + RULE_KINDS.join(", "));
    }
    const s = o.scope;
    let scope;
    if (s === void 0) scope = void 0;
    else if (isStr(s) && SCOPE_WORDS.indexOf(s) >= 0) scope = s;
    else if (Array.isArray(s)) {
      if (!s.length) problems.push(at3 + '.scope: name at least one page, or use "page", "file" or "selection"');
      const pages = [];
      s.forEach((p, i) => {
        if (isStr(p) && p !== "") pages.push(p);
        else problems.push(at3 + ".scope[" + i + "]: must be a page's name or id");
      });
      scope = pages;
    } else problems.push(at3 + '.scope: must be "selection", "page" (the current page, the default), "file" (every page) or a list of page names');
    if (o.token !== void 0 && (!isStr(o.token) || o.token === "")) problems.push(at3 + ".token: must be the token string the dry run returned");
    if (o.nodeId !== void 0) problems.push(at3 + ".nodeId: a patchWhere has none \u2014 its rule picks the layers (a `patch` changes one node by id)");
    return { problems, rule: problems.length ? null : { where, scope } };
  }
  function describeWhere(w) {
    const parts = [];
    for (const k of RULE_KINDS) {
      const v = w[k];
      if (v === void 0) continue;
      if (k === "text") parts.push("text \u201C" + v + "\u201D");
      else if (k === "fill") parts.push("fill " + v.toLowerCase());
      else if (k === "variable") parts.push("variable '" + v + "'");
      else if (k === "instanceOf") parts.push("an instance of '" + v + "'");
      else parts.push("name '" + v + "'");
    }
    return parts.join(" and ");
  }
  function describeScope(s) {
    if (s === void 0 || s === "page") return "the current page";
    if (s === "selection") return "the selection";
    if (s === "file") return "every page";
    if (typeof s === "string") return "scope '" + s + "'";
    return (s.length === 1 ? "page " : "pages ") + quoteList(s);
  }
  function globMatch(pattern, name) {
    let p = 0, n = 0, star = -1, mark = 0;
    while (n < name.length) {
      if (p < pattern.length && pattern[p] !== "*" && pattern[p] === name[n]) {
        p++;
        n++;
      } else if (p < pattern.length && pattern[p] === "*") {
        star = p++;
        mark = n;
      } else if (star >= 0) {
        p = star + 1;
        n = ++mark;
      } else return false;
    }
    while (p < pattern.length && pattern[p] === "*") p++;
    return p === pattern.length;
  }
  function solidMatches(c, opacity, hex2) {
    const h = parseHexColor(hex2);
    if (!h) return false;
    const b8 = (x) => Math.round(Math.max(0, Math.min(1, x)) * 255);
    const a = opacity === void 0 ? 1 : opacity;
    return b8(c.r) === b8(h.r) && b8(c.g) === b8(h.g) && b8(c.b) === b8(h.b) && b8(a) === b8(h.a === void 0 ? 1 : h.a);
  }
  function canonical(v) {
    if (v === void 0) return "null";
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
    const o = v;
    return "{" + Object.keys(o).filter((k) => o[k] !== void 0).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
  }
  function hash16(s) {
    let a = 2166136261, b = 16777619 ^ 1540483477;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c, 16777619) ^ b >>> 13;
    }
    const hex2 = (x) => ("0000000" + (x >>> 0).toString(16)).slice(-8);
    return hex2(a) + hex2(b);
  }
  function ruleToken(o, ids, salt = "") {
    const sorted = ids.slice().sort();
    return sorted.length + "." + hash16(canonical({ where: o.where, scope: o.scope === void 0 ? "page" : o.scope, set: o.set }) + "|" + sorted.join(",") + "|" + salt);
  }
  function tokenCount(t) {
    const m = /^(\d+)\.[0-9a-f]{16}$/.exec(t);
    return m && m[1] !== void 0 ? Number(m[1]) : null;
  }

  // ../bridge/src/source-spec.ts
  var TEXT_STYLE_TOKEN_FIELDS = ["fontFamily", "fontStyle", "fontWeight", "fontSize", "lineHeight", "letterSpacing", "paragraphSpacing", "paragraphIndent"];
  var TEXT_STYLE_TOKEN_TYPES = {
    fontFamily: "STRING",
    fontStyle: "STRING",
    fontWeight: "FLOAT",
    fontSize: "FLOAT",
    lineHeight: "FLOAT",
    letterSpacing: "FLOAT",
    paragraphSpacing: "FLOAT",
    paragraphIndent: "FLOAT"
  };
  var isNum2 = (v) => typeof v === "number" && Number.isFinite(v);
  var length = (units, auto) => (v) => {
    if (!isObj4(v)) return "must be an object {unit, value}";
    if (auto && v.unit === "auto") return Object.keys(v).some((k) => k !== "unit" && v[k] !== void 0) ? '`{unit:"auto"}` takes no value' : null;
    if (typeof v.unit !== "string" || units.indexOf(v.unit) < 0) return "unit must be one of " + (auto ? [...units, "auto"] : units).join(" | ");
    const extra = Object.keys(v).filter((k) => k !== "unit" && k !== "value" && v[k] !== void 0);
    if (extra.length) return "." + extra[0] + ": not a field of a length (it is {unit, value})";
    if (!isNum2(v.value)) return "is missing value (a number)";
    return auto && v.value < 0 ? "value must be \u2265 0" : null;
  };
  var STYLE_FIELDS = {
    name: { rule: (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be a non-empty string", kind: null },
    description: { rule: str, kind: null },
    paints: { rule: fillsCheck, kind: "paint" },
    font: { rule: (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be a font family name", kind: "text" },
    weight: { rule: (v) => typeof v === "string" && v.trim().length > 0 ? null : 'must be a font style name, e.g. "Semi Bold"', kind: "text" },
    size: { rule: (v) => isNum2(v) && v >= 1 ? null : "must be a number \u2265 1", kind: "text" },
    lineHeight: { rule: length(["px", "percent"], true), kind: "text" },
    letterSpacing: { rule: length(["px", "percent"], false), kind: "text" },
    case: { rule: oneOf("original", "upper", "lower", "title", "small_caps", "small_caps_forced"), kind: "text" },
    decoration: { rule: oneOf("none", "underline", "strikethrough"), kind: "text" },
    paragraphSpacing: { rule: nonNeg, kind: "text" },
    paragraphIndent: { rule: nonNeg, kind: "text" },
    effects: { rule: effectsCheck, kind: "effect" },
    // Bound after the raw values above (setting a raw value unbinds the field).
    tokens: {
      rule: (v) => {
        if (!isObj4(v)) return "must be an object of text style field \u2192 variable (or null to unbind)";
        const keys = Object.keys(v).filter((k) => v[k] !== void 0);
        if (!keys.length) return "is empty";
        for (const k of keys) {
          if (TEXT_STYLE_TOKEN_FIELDS.indexOf(k) < 0) {
            const near6 = nearestNames(k, TEXT_STYLE_TOKEN_FIELDS);
            return "." + k + ": not a text style field a variable binds to" + (near6.length ? "; closest: " + quoteList(near6) : "");
          }
          const x = v[k];
          if (x !== null && (typeof x !== "string" || !x.trim())) return "." + k + " must be a variable's name, key or id, or null to unbind";
        }
        return null;
      },
      kind: "text"
    }
  };
  var STYLE_FIELD_NAMES = Object.keys(STYLE_FIELDS);
  var STYLE_RULE_TABLE = Object.fromEntries(STYLE_FIELD_NAMES.map((k) => [k, STYLE_FIELDS[k].rule]));
  var NOT_STYLED = {
    id: "the style is named by the op's `style`",
    key: "the style is named by the op's `style`",
    remote: "it says where the style lives; a write changes only a style of this file",
    publish: "publishing is done in Figma's library panel",
    docs: "a style's documentation links cannot be written yet",
    grids: "a grid style cannot be written yet",
    entries: "an animation style cannot be written yet",
    leadingTrim: "a text style's leading trim cannot be written yet",
    listSpacing: "a text style's list spacing cannot be written yet",
    textWrap: "a text style's text wrap cannot be written yet"
  };
  function checkStyleSet(set, path = "set") {
    const summary = { fields: [], kind: null, variables: [] };
    if (!isObj4(set)) return { problems: [path + `: must be an object of the style's fields to change, e.g. {paints: [{type: "solid", color: "#2563eb"}]}`], summary };
    const problems = [];
    for (const [k, v] of Object.entries(set)) {
      if (v === void 0 || Object.prototype.hasOwnProperty.call(STYLE_FIELDS, k)) continue;
      const at3 = path + "." + k;
      const why = Object.prototype.hasOwnProperty.call(NOT_STYLED, k) ? NOT_STYLED[k] : void 0;
      if (why !== void 0) problems.push(at3 + ": a style edit cannot set it \u2014 " + why);
      else {
        const near6 = nearestNames(k, STYLE_FIELD_NAMES);
        problems.push(at3 + ": not a field a style edit sets" + (near6.length ? "; closest: " + quoteList(near6) : ""));
      }
    }
    problems.push(...objectProblems(Object.fromEntries(Object.entries(set).filter(([k]) => Object.prototype.hasOwnProperty.call(STYLE_FIELDS, k))), STYLE_RULE_TABLE, path));
    const fields2 = STYLE_FIELD_NAMES.filter((k) => set[k] !== void 0);
    if (!fields2.length && !problems.length) problems.push(path + ": sets nothing; give at least one of " + STYLE_FIELD_NAMES.join(", "));
    if (problems.length) return { problems, summary };
    const kinds = fields2.map((f) => STYLE_FIELDS[f].kind).filter((k) => k !== null);
    const kind = kinds[0] === void 0 ? null : kinds[0];
    const other = kinds.filter((k) => k !== kind)[0];
    if (kind !== null && other !== void 0) {
      const of = (want) => fields2.filter((f) => STYLE_FIELDS[f].kind === want).map((f) => "`" + f + "`").join(", ");
      problems.push(path + ": " + of(kind) + " belong" + (of(kind).indexOf(",") < 0 ? "s" : "") + " to a " + kind + " style and " + of(other) + " to a" + (other === "effect" ? "n " : " ") + other + " style; a style is one kind");
      return { problems, summary };
    }
    summary.fields = fields2;
    summary.kind = kind;
    const add = (name) => {
      if (typeof name === "string" && summary.variables.indexOf(name) < 0) summary.variables.push(name);
    };
    if (Array.isArray(set.paints)) {
      for (const p of set.paints) if (isObj4(p) && isObj4(p.tokens)) add(p.tokens.color);
    }
    if (isObj4(set.tokens)) for (const k of Object.keys(set.tokens)) add(set.tokens[k]);
    if (Array.isArray(set.effects)) {
      for (const e of set.effects) if (isObj4(e) && isObj4(e.tokens)) for (const k of Object.keys(e.tokens)) add(e.tokens[k]);
    }
    return { problems, summary };
  }
  function isStyleSet(v) {
    return checkStyleSet(v).problems.length === 0;
  }
  var checkSourceValue = (v) => {
    if (typeof v === "string" || typeof v === "boolean" || isNum2(v)) return null;
    if (isObj4(v)) {
      if (v.composed !== void 0) return "a composed colour (a colour and a separate opacity) cannot be written yet";
      const extra = Object.keys(v).filter((k) => k !== "aliasOf" && v[k] !== void 0);
      if (extra.length) return "." + extra[0] + ": an alias is {aliasOf: <variable name, key or id>}";
      const bad = ref(v.aliasOf);
      return bad === null ? null : ".aliasOf " + bad;
    }
    return "must be a hex colour, a number, a string, true/false, or {aliasOf: <variable>}";
  };
  function checkVariableEdit(o, path = "") {
    const summary = { modes: [], aliases: [] };
    const at3 = (k) => (path ? path + "." : "") + k;
    const problems = [];
    const add = (v) => {
      if (isObj4(v) && typeof v.aliasOf === "string" && summary.aliases.indexOf(v.aliasOf) < 0) summary.aliases.push(v.aliasOf);
    };
    if (o.values !== void 0 && o.value !== void 0) return { problems: [at3("value") + ": give `values` (by mode) or `value` (a collection with one mode), not both"], summary };
    if (o.values === void 0 && o.value === void 0) return { problems: [(path || "setVariable") + ": missing values \u2014 `values: {<mode>: value}`, or `value` for a collection with one mode"], summary };
    if (o.value !== void 0) {
      const bad = checkSourceValue(o.value);
      if (bad !== null) problems.push(at3("value") + (bad.startsWith(".") ? "" : ": ") + bad);
      else add(o.value);
      return { problems, summary };
    }
    if (!isObj4(o.values) || !Object.keys(o.values).some((k) => isObj4(o.values) && o.values[k] !== void 0)) return { problems: [at3("values") + ": must be an object of mode name (or modeId) \u2192 value, with at least one mode"], summary };
    for (const [mode, v] of Object.entries(o.values)) {
      if (v === void 0) continue;
      if (!mode.trim()) {
        problems.push(at3("values") + ": a mode name must not be empty");
        continue;
      }
      const bad = checkSourceValue(v);
      if (bad !== null) {
        problems.push(at3("values") + "[" + JSON.stringify(mode) + "]" + (bad.startsWith(".") ? "" : ": ") + bad);
        continue;
      }
      summary.modes.push(mode);
      add(v);
    }
    return { problems, summary };
  }
  var shown2 = (v) => typeof v === "object" ? "alias of '" + v.aliasOf + "'" : JSON.stringify(v);
  function describeVariableEdit(variable3, o) {
    const parts = [];
    if (o.value !== void 0) parts.push("its only mode \u2192 " + shown2(o.value));
    else for (const [m, v] of Object.entries(o.values || {})) if (v !== void 0) parts.push("'" + m + "' \u2192 " + shown2(v));
    return "variable '" + (variable3 || "?") + "': " + parts.join(", ") + " \u2014 a local variable only (one from a library file is refused, naming the file); the modes and the value types are checked against the file when applied, and everything bound to it (nodes, styles, aliases) follows";
  }
  function describeStyleEdit(style, s) {
    const parts = ["style '" + (style || "?") + "'" + (s.kind ? " (a " + s.kind + " style)" : "") + ": sets " + s.fields.join(", ")];
    if (s.variables.length) parts.push("variables " + quoteList(s.variables));
    return parts.join("; ") + " \u2014 a local style only (one from a library file is refused); the kind and the names are checked against the file when applied, and every layer that uses the style follows";
  }
  function styleRows(set, s) {
    return s.fields.map((f) => ({ field: f, to: JSON.stringify(set[f]) }));
  }
  function sourceRefusal(problems) {
    const first2 = problems[0];
    if (problems.length === 1 && first2 !== void 0) return first2 + ". Nothing was changed.";
    return problems.length + " problems in the edit \u2014 nothing was changed:\n" + problems.join("\n");
  }

  // ../bridge/src/create-spec.ts
  var VARIABLE_TYPE_NAMES = ["color", "number", "string", "boolean"];
  function figmaType(t) {
    return t === "color" ? "COLOR" : t === "number" ? "FLOAT" : t === "string" ? "STRING" : "BOOLEAN";
  }
  var MAX_TABLE_ROWS = 1e3;
  var isObj6 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var nonEmpty3 = (v) => typeof v === "string" && v.trim().length > 0;
  var isNum3 = (v) => typeof v === "number" && Number.isFinite(v);
  var isTypeName = (v) => typeof v === "string" && VARIABLE_TYPE_NAMES.indexOf(v) >= 0;
  function cellProblem(v, type) {
    if (typeof v === "object") return null;
    if (type === "color") return typeof v === "string" && parseHexColor(v) ? null : "a color row takes a hex colour (#rrggbb or #rrggbbaa) or {aliasOf}";
    if (type === "number") return isNum3(v) ? null : "a number row takes a number or {aliasOf}";
    if (type === "string") return typeof v === "string" ? null : "a string row takes a string or {aliasOf}";
    return typeof v === "boolean" ? null : "a boolean row takes true, false or {aliasOf}";
  }
  function checkCreateVariables(o, path = "") {
    const at3 = (k) => (path ? path + "." : "") + k;
    const summary = { collection: typeof o.collection === "string" ? o.collection : "", modes: [], rows: [], outside: [] };
    const problems = [];
    if (!nonEmpty3(o.collection)) problems.push(at3("collection") + ": must be the collection's name (a non-empty string)");
    let width = 1;
    if (o.modes !== void 0) {
      if (!Array.isArray(o.modes) || !o.modes.length) problems.push(at3("modes") + ': must be a list of mode names, e.g. ["Light", "Dark"] (leave it out for a collection with one mode)');
      else {
        const seen = /* @__PURE__ */ new Set();
        for (const [i, m] of o.modes.entries()) {
          if (!nonEmpty3(m)) {
            problems.push(at3("modes") + "[" + i + "]: must be a mode name (a non-empty string)");
            continue;
          }
          if (seen.has(m)) {
            problems.push(at3("modes") + "[" + i + "]: '" + m + "' is listed twice");
            continue;
          }
          seen.add(m);
          summary.modes.push(m);
        }
        width = o.modes.length;
      }
    }
    if (!Array.isArray(o.variables) || !o.variables.length) {
      problems.push(at3("variables") + ': must be a list of rows [name, type, value per mode\u2026], e.g. [["color/brand", "color", "#4f46e5"]]');
      return { problems, summary };
    }
    if (o.variables.length > MAX_TABLE_ROWS) problems.push(at3("variables") + ": " + o.variables.length + " rows; one op takes at most " + MAX_TABLE_ROWS + " (send the rest in another op)");
    const names = /* @__PURE__ */ new Map();
    for (const [i, row] of o.variables.entries()) {
      const rp = at3("variables") + "[" + i + "]";
      if (!Array.isArray(row)) {
        problems.push(rp + ": must be a row [name, type, value per mode\u2026]");
        continue;
      }
      const [name, type, ...cells] = row;
      if (!nonEmpty3(name)) {
        problems.push(rp + "[0]: must be the variable's name (a non-empty string)");
        continue;
      }
      if (!isTypeName(type)) {
        const near6 = typeof type === "string" ? nearestNames(type, VARIABLE_TYPE_NAMES) : [];
        problems.push(rp + "[1]: the type of '" + name + "' must be one of " + VARIABLE_TYPE_NAMES.join(" | ") + (near6.length ? "; closest: " + quoteList(near6) : ""));
        continue;
      }
      const was = names.get(name);
      if (was !== void 0) {
        problems.push(rp + "[0]: '" + name + "' is row " + was + " too; a name is one row");
        continue;
      }
      names.set(name, i);
      if (cells.length !== width) {
        problems.push(rp + ": '" + name + "' has " + cells.length + " value" + (cells.length === 1 ? "" : "s") + ", and " + (o.modes === void 0 ? "a collection with one mode (no `modes`) takes one" : "`modes` lists " + width + " \u2014 one per mode, in that order"));
        continue;
      }
      let ok = true;
      const values2 = [];
      for (const [j, cell] of cells.entries()) {
        const cp = rp + "[" + (j + 2) + "]";
        const bad = checkSourceValue(cell);
        if (bad !== null) {
          problems.push(cp + (bad.startsWith(".") ? "" : ": ") + bad);
          ok = false;
          continue;
        }
        const value = cell;
        const wrong = cellProblem(value, type);
        if (wrong !== null) {
          problems.push(cp + ": " + wrong + " ('" + name + "' is a " + type + " row)");
          ok = false;
          continue;
        }
        values2.push(value);
      }
      if (ok) summary.rows.push({ name, type, values: values2 });
    }
    if (problems.length) return { problems, summary };
    const byName2 = /* @__PURE__ */ new Map();
    for (const r of summary.rows) byName2.set(r.name, r);
    for (const [i, r] of summary.rows.entries()) {
      for (const [j, v] of r.values.entries()) {
        if (typeof v !== "object") continue;
        const target = byName2.get(v.aliasOf);
        const cp = at3("variables") + "[" + i + "][" + (j + 2) + "].aliasOf";
        if (!target) {
          if (summary.outside.indexOf(v.aliasOf) < 0) summary.outside.push(v.aliasOf);
          continue;
        }
        if (target === r) {
          problems.push(cp + ": '" + r.name + "' cannot alias itself");
          continue;
        }
        if (target.type !== r.type) problems.push(cp + ": '" + target.name + "' is a " + target.type + " row, and '" + r.name + "' is a " + r.type + " one");
      }
    }
    const loop = tableLoop(summary.rows, byName2, summary.modes.length || 1);
    if (loop) problems.push(at3("variables") + ": " + loop);
    return { problems, summary };
  }
  function tableLoop(rows, byName2, width) {
    for (let m = 0; m < width; m++) {
      for (const start of rows) {
        const chain2 = [start];
        const seen = /* @__PURE__ */ new Set([start]);
        for (let cur = start; ; ) {
          const v = cur.values[m];
          const next = v !== void 0 && typeof v === "object" ? byName2.get(v.aliasOf) : void 0;
          if (!next || next === cur) break;
          chain2.push(next);
          if (next === start) return "the aliases " + chain2.map((r) => "'" + r.name + "'").join(" \u2192 ") + " make a loop" + (width > 1 ? " (mode " + (m + 1) + ")" : "");
          if (seen.has(next)) break;
          seen.add(next);
          cur = next;
        }
      }
    }
    return null;
  }
  function checkCreateStyles(o, path = "") {
    const at3 = (k) => (path ? path + "." : "") + k;
    const rows = [];
    const problems = [];
    if (!Array.isArray(o.styles) || !o.styles.length) {
      return { problems: [at3("styles") + ': must be a list of styles {name, kind: paint | text | effect, set}, e.g. [{name: "Brand", kind: "paint", set: {paints: [{type: "solid", tokens: {color: "color/brand"}}]}}]'], rows };
    }
    if (o.styles.length > MAX_TABLE_ROWS) problems.push(at3("styles") + ": " + o.styles.length + " styles; one op takes at most " + MAX_TABLE_ROWS);
    const seen = /* @__PURE__ */ new Map();
    for (const [i, s] of o.styles.entries()) {
      const sp = at3("styles") + "[" + i + "]";
      if (!isObj6(s)) {
        problems.push(sp + ": must be a style {name, kind, set}");
        continue;
      }
      const extra = Object.keys(s).filter((k) => k !== "name" && k !== "kind" && k !== "set" && s[k] !== void 0);
      for (const k of extra) {
        const near6 = nearestNames(k, ["name", "kind", "set"]);
        problems.push(sp + "." + k + ": not a field of a style row (it is {name, kind, set}" + (near6.length ? "; closest: " + quoteList(near6) : "") + ")");
      }
      if (!nonEmpty3(s.name)) {
        problems.push(sp + ".name: must be the style's name (a non-empty string)");
        continue;
      }
      const kind = s.kind;
      if (kind !== "paint" && kind !== "text" && kind !== "effect") {
        problems.push(sp + ".kind: must be paint | text | effect");
        continue;
      }
      if (isObj6(s.set) && s.set.name !== void 0) {
        problems.push(sp + ".set.name: a new style is named by the row's `name` (rename an existing one with setStyle)");
        continue;
      }
      const { problems: bad, summary } = checkStyleSet(s.set, sp + ".set");
      if (bad.length) {
        problems.push(...bad);
        continue;
      }
      if (summary.kind !== null && summary.kind !== kind) {
        problems.push(sp + ".set: its fields are a " + summary.kind + " style's, and the row says " + kind);
        continue;
      }
      const key = kind + "\0" + s.name;
      const was = seen.get(key);
      if (was !== void 0) {
        problems.push(sp + ".name: the " + kind + " style '" + s.name + "' is styles[" + was + "] too; a name is one row per kind");
        continue;
      }
      seen.set(key, i);
      if (extra.length) continue;
      rows.push({ name: s.name, kind, set: s.set });
    }
    return { problems, rows };
  }
  var shown3 = (v) => typeof v === "object" ? "alias of '" + v.aliasOf + "'" : JSON.stringify(v);
  function describeCreateVariables(s) {
    const types = VARIABLE_TYPE_NAMES.map((t) => [t, s.rows.filter((r) => r.type === t).length]).filter(([, n]) => n > 0).map(([t, n]) => n + " " + t);
    const first2 = s.rows[0];
    return "collection '" + s.collection + "'" + (s.modes.length ? " (modes " + quoteList(s.modes) + ")" : " (one mode)") + ": " + s.rows.length + " variable" + (s.rows.length === 1 ? "" : "s") + " (" + types.join(", ") + ")" + (first2 ? ", e.g. '" + first2.name + "' = " + first2.values.map(shown3).join(" / ") : "") + " \u2014 a local collection, mode or variable with the same name is updated in place (a library's is not matched), the rest are created; the ops after it in the batch can name them";
  }
  function describeCreateStyles(rows) {
    const kinds = ["paint", "text", "effect"].map((k) => [k, rows.filter((r) => r.kind === k).length]).filter(([, n]) => n > 0).map(([k, n]) => n + " " + k);
    return rows.length + " style" + (rows.length === 1 ? "" : "s") + " (" + kinds.join(", ") + "): " + quoteList(rows.slice(0, 3).map((r) => r.name)) + (rows.length > 3 ? " and " + (rows.length - 3) + " more" : "") + " \u2014 a local style with the same name and kind is updated in place (a library's is not matched), the rest are created; the ops after it in the batch can name them";
  }

  // ../bridge/src/tree-check.ts
  function checkTree(spec) {
    return checkTreeWith(spec, checkPatch);
  }
  var CLONE_PLACE_FIELDS = ["clone", "edits", "handle", "key", "x", "y", "absolute", "grow", "alignSelf"];
  function clonePatch(s) {
    const out = {};
    for (const [k, v] of Object.entries(s)) if (v !== void 0 && CLONE_PLACE_FIELDS.indexOf(k) < 0) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
    return Object.keys(out).length && isPatchSet(out) ? out : null;
  }
  function cloneEdits(s) {
    const out = [];
    for (const [k, v] of Object.entries(s.edits || {})) if (isPatchSet(v)) out.push([k, v]);
    return out;
  }

  // ../bridge/src/reaction-spec.ts
  var MAX_REACTIONS = 50;
  var MAX_ACTIONS = 10;
  var DEFAULT_DURATION = 0.3;
  var MAX_DURATION = 10;
  var DEFAULT_EASING = "ease_out";
  var TRIGGERS = ["on_click", "on_hover", "on_press", "after_timeout", "mouse_enter", "mouse_leave", "mouse_up", "mouse_down", "on_key_down"];
  var NAVIGATIONS = ["navigate", "swap", "overlay", "scroll_to", "change_to"];
  var SIMPLE_TRANSITIONS = ["dissolve", "smart_animate", "scroll_animate"];
  var DIRECTIONAL_TRANSITIONS = ["move_in", "move_out", "push", "slide_in", "slide_out"];
  var DIRECTIONS = ["left", "right", "top", "bottom"];
  var EASINGS = ["ease_in", "ease_out", "ease_in_and_out", "linear", "ease_in_back", "ease_out_back", "ease_in_and_out_back", "custom_cubic_bezier", "gentle", "quick", "bouncy", "slow", "custom_spring"];
  var DEVICES = ["keyboard", "xbox_one", "ps4", "switch_pro", "unknown_controller"];
  var isNum4 = (v) => typeof v === "number" && Number.isFinite(v);
  var bool2 = (v) => typeof v === "boolean" ? null : "must be true or false";
  var seconds = (v) => isNum4(v) && v >= 0 ? null : "must be a number of seconds \u2265 0 (2 is 2000 ms in Figma's Prototype panel)";
  var nonEmpty4 = (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be a non-empty string";
  var xy3 = (v) => isObj4(v) && isNum4(v.x) && isNum4(v.y) && Object.keys(v).every((k) => k === "x" || k === "y") ? null : "must be {x, y}, two numbers";
  var unitNum = (v) => isNum4(v) && v >= 0 && v <= 1 ? null : "must be a number from 0 to 1";
  var realNum = (v) => isNum4(v) ? null : "must be a number";
  var positiveNum = (v) => isNum4(v) && v > 0 ? null : "must be a number > 0";
  var fields = (rules, required) => (v) => {
    if (!isObj4(v)) return "must be an object {" + Object.keys(rules).join(", ") + "}";
    const bad = objectProblems(v, rules, "");
    if (bad.length) return bad[0] || null;
    const missing = required.filter((k) => v[k] === void 0);
    return missing.length ? "is missing " + missing.join(", ") : null;
  };
  var VARIABLE_ACTION = "a prototype action that sets a variable, a variable mode or runs a conditional cannot be written yet; back, close, url and node can";
  var MEDIA = "a media action or trigger cannot be written yet";
  var TRANSITION_RULES = {
    type: (v) => v === "instant" ? "an instant change has no transition; leave `transition` out" : oneOf(...SIMPLE_TRANSITIONS, ...DIRECTIONAL_TRANSITIONS)(v),
    direction: oneOf(...DIRECTIONS),
    matchLayers: bool2,
    duration: (v) => isNum4(v) && v >= 0 && v <= MAX_DURATION ? null : "must be a number of seconds from 0 to " + MAX_DURATION,
    easing: oneOf(...EASINGS),
    cubicBezier: fields({ x1: unitNum, y1: realNum, x2: unitNum, y2: realNum }, ["x1", "y1", "x2", "y2"]),
    spring: fields({ mass: positiveNum, stiffness: positiveNum, damping: positiveNum, initialVelocity: realNum }, ["mass", "stiffness", "damping", "initialVelocity"])
  };
  var ACTION_RULES = {
    type: (v) => v === "set_variable" || v === "set_variable_mode" || v === "conditional" ? VARIABLE_ACTION : v === "update_media_runtime" ? MEDIA : oneOf("back", "close", "url", "node")(v),
    url: nonEmpty4,
    openInNewTab: bool2,
    navigation: oneOf(...NAVIGATIONS),
    destination: nonEmpty4,
    destinationId: nonEmpty4,
    transition: (v) => isObj4(v) ? null : "must be an object {type, duration?, easing?, \u2026} (leave it out for an instant change)",
    preserveScroll: bool2,
    resetScroll: bool2,
    resetVideo: bool2,
    resetInteractive: bool2,
    overlayOffset: xy3,
    // The read form's other action fields: refused by name.
    variable: refuse(VARIABLE_ACTION),
    value: refuse(VARIABLE_ACTION),
    collection: refuse(VARIABLE_ACTION),
    mode: refuse(VARIABLE_ACTION),
    conditionalBlocks: refuse(VARIABLE_ACTION),
    mediaAction: refuse(MEDIA),
    amountToSkip: refuse(MEDIA),
    newTimestamp: refuse(MEDIA)
  };
  var REACTION_RULES = {
    trigger: (v) => v === "on_drag" ? "an on_drag trigger cannot be written yet (Figma refuses it from a plugin: seen live, with a close or a navigate action)" : v === "on_media_hit" || v === "on_media_end" ? MEDIA : v === "unknown" ? "a trigger the read could not name cannot be written; give one of " + TRIGGERS.join(" | ") : oneOf(...TRIGGERS)(v),
    timeout: seconds,
    delay: seconds,
    keyCodes: (v) => Array.isArray(v) && v.length > 0 && v.every((k) => isNum4(k) && Number.isInteger(k) && k >= 0) ? null : "must be a non-empty list of key codes (whole numbers \u2265 0)",
    device: oneOf(...DEVICES),
    actions: (v) => Array.isArray(v) ? null : "must be a list of actions",
    mediaHitTime: refuse(MEDIA)
  };
  var TRIGGER_FIELDS = {
    timeout: ["after_timeout"],
    delay: ["mouse_enter", "mouse_leave", "mouse_up", "mouse_down"],
    keyCodes: ["on_key_down"],
    device: ["on_key_down"]
  };
  var NODE_ONLY = ["navigation", "destination", "destinationId", "transition", "preserveScroll", "resetScroll", "resetVideo", "resetInteractive", "overlayOffset"];
  function checkReactions(list, path = "reactions") {
    const summary = { reactions: 0, actions: 0, destinations: [] };
    if (!Array.isArray(list)) return { problems: [path + `: must be a list of reactions in the read export's form, e.g. [{trigger: "on_click", actions: [{type: "back"}]}] ([] removes them all)`], summary };
    const problems = [];
    if (list.length > MAX_REACTIONS) problems.push(path + ": " + list.length + " reactions; a layer takes at most " + MAX_REACTIONS + " in one op");
    list.forEach((r, i) => {
      const at3 = path + "[" + i + "]";
      if (!isObj4(r)) {
        problems.push(at3 + ": must be an object {trigger?, actions}");
        return;
      }
      const own4 = objectProblems(r, REACTION_RULES, at3);
      problems.push(...own4);
      if (own4.length) return;
      const trigger = typeof r.trigger === "string" ? r.trigger : "on_click";
      for (const k of Object.keys(TRIGGER_FIELDS)) {
        const allowed2 = TRIGGER_FIELDS[k] || [];
        if (r[k] !== void 0 && allowed2.indexOf(trigger) < 0) problems.push(at3 + "." + k + ": only with trigger " + allowed2.join(" | ") + " (this one is " + trigger + ")");
      }
      if (trigger === "after_timeout" && r.timeout === void 0) problems.push(at3 + ": trigger after_timeout needs `timeout` (seconds)");
      if (trigger === "on_key_down" && r.keyCodes === void 0) problems.push(at3 + ": trigger on_key_down needs `keyCodes`");
      const acts = Array.isArray(r.actions) ? r.actions : null;
      if (!acts) {
        if (r.actions === void 0) problems.push(at3 + ": needs `actions`, a list of what the trigger does");
        return;
      }
      if (!acts.length) problems.push(at3 + ".actions: is empty; a reaction runs at least one action (to remove reactions, leave them out of the list)");
      if (acts.length > MAX_ACTIONS) problems.push(at3 + ".actions: " + acts.length + " actions; a reaction runs at most " + MAX_ACTIONS);
      acts.forEach((a, j) => checkAction(a, at3 + ".actions[" + j + "]", problems, summary));
      summary.reactions++;
    });
    if (problems.length) return { problems, summary: { reactions: 0, actions: 0, destinations: [] } };
    return { problems, summary };
  }
  function checkAction(a, at3, problems, summary) {
    if (!isObj4(a)) {
      problems.push(at3 + ": must be an object {type, \u2026}");
      return;
    }
    const own4 = objectProblems(a, ACTION_RULES, at3);
    if (a.type === void 0) own4.push(at3 + ": needs `type`: back | close | url | node");
    problems.push(...own4);
    if (own4.length) return;
    const type = String(a.type);
    if (type !== "node") {
      for (const k of NODE_ONLY) if (a[k] !== void 0) problems.push(at3 + "." + k + ": only on a `node` action (this one is " + type + ")");
    }
    if (type !== "url") {
      for (const k of ["url", "openInNewTab"]) if (a[k] !== void 0) problems.push(at3 + "." + k + ": only on a `url` action (this one is " + type + ")");
    }
    if (type === "url" && a.url === void 0) problems.push(at3 + ": a url action needs `url`");
    summary.actions++;
    if (type !== "node") return;
    const navigation = typeof a.navigation === "string" ? a.navigation : "navigate";
    const id = typeof a.destinationId === "string" ? a.destinationId : void 0;
    const dest = typeof a.destination === "string" ? a.destination : void 0;
    if (id === void 0 && dest === void 0) problems.push(at3 + ": a node action needs `destination` (a node's exact name or id) or `destinationId`");
    if (a.overlayOffset !== void 0 && navigation !== "overlay" && navigation !== "swap") problems.push(at3 + ".overlayOffset: only when the action opens an overlay (navigation overlay or swap)");
    if (isObj4(a.transition)) {
      const tp = at3 + ".transition";
      const t = a.transition;
      const bad = objectProblems(t, TRANSITION_RULES, tp);
      problems.push(...bad);
      if (!bad.length) {
        if (t.type === void 0) problems.push(tp + ": needs `type`: " + [...SIMPLE_TRANSITIONS, ...DIRECTIONAL_TRANSITIONS].join(" | "));
        const directional = DIRECTIONAL_TRANSITIONS.indexOf(t.type) >= 0;
        if (directional && t.direction === void 0) problems.push(tp + ": a " + String(t.type) + " transition needs `direction`: " + DIRECTIONS.join(" | "));
        if (!directional && t.type !== void 0) {
          for (const k of ["direction", "matchLayers"]) if (t[k] !== void 0) problems.push(tp + "." + k + ": only on a directional transition (" + DIRECTIONAL_TRANSITIONS.join(" | ") + ")");
        }
        if (t.easing === "custom_cubic_bezier" && t.cubicBezier === void 0) problems.push(tp + ": easing custom_cubic_bezier needs `cubicBezier` {x1, y1, x2, y2}");
        if (t.easing === "custom_spring" && t.spring === void 0) problems.push(tp + ": easing custom_spring needs `spring` {mass, stiffness, damping, initialVelocity}");
      }
    }
    const ref2 = { path: at3, navigation };
    if (id !== void 0) ref2.id = id;
    else if (dest !== void 0 && isNodeId(dest)) ref2.id = dest;
    if (dest !== void 0 && !(id === void 0 && isNodeId(dest))) ref2.name = dest;
    summary.destinations.push(ref2);
  }
  function isReactionList(v) {
    return checkReactions(v).problems.length === 0;
  }
  function reactionRefusal(problems) {
    const first2 = problems[0];
    if (problems.length === 1 && first2 !== void 0) return first2 + ". Nothing was changed.";
    return problems.length + " problems in the reactions \u2014 nothing was changed:\n" + problems.join("\n");
  }
  function flowNameError(name, at3) {
    if (typeof name !== "string" || !name.trim()) return "`" + at3 + ".name`: a flow starting point needs a name";
    if (name !== name.trim()) return "`" + at3 + ".name`: '" + name + "' has spaces at its start or end; a flow is named exactly";
    return null;
  }
  var words = (s) => s.replace(/_/g, " ");
  var secs = (n) => Math.round(n * 1e3) / 1e3 + " s";
  function triggerText(r) {
    const t = r.trigger || "on_click";
    if (t === "after_timeout") return "after " + secs(r.timeout || 0);
    if (t === "on_key_down") return "key " + (r.keyCodes || []).join(", ") + (r.device && r.device !== "keyboard" ? " (" + words(r.device) + ")" : "");
    if (r.delay) return words(t) + " after " + secs(r.delay);
    return words(t);
  }
  function transitionText(t) {
    if (!t) return "instant";
    const ms = Math.round((t.duration === void 0 ? DEFAULT_DURATION : t.duration) * 1e3);
    return words(t.type) + (t.direction ? " " + t.direction : "") + " " + ms + " ms";
  }
  function actionText(a, dest) {
    if (a.type === "back") return "back";
    if (a.type === "close") return "close the overlay";
    if (a.type === "url") return "open " + String(a.url) + (a.openInNewTab ? " in a new tab" : "");
    const to = "'" + (dest !== void 0 ? dest : a.destination !== void 0 ? a.destination : String(a.destinationId)) + "'";
    const nav = a.navigation || "navigate";
    const verb = nav === "navigate" ? "go to " : nav === "overlay" ? "open overlay " : nav === "swap" ? "swap overlay for " : nav === "scroll_to" ? "scroll to " : "change to ";
    return verb + to + (a.transition ? " (" + transitionText(a.transition) + ")" : "");
  }
  function reactionsText(list, dests = []) {
    if (!list.length) return "none";
    let k = 0;
    return list.map((r) => triggerText(r) + " \u2192 " + r.actions.map((a) => actionText(a, a.type === "node" ? dests[k++] : void 0)).join(", then ")).join("; ");
  }
  var plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
  function describeReactions(nodeId, list) {
    const node = "node " + (nodeId || "?");
    if (!list.length) return node + ": removes every prototype interaction \u2014 the reply counts the ones it removed; put back if a later op of the batch fails";
    return node + ": its prototype interactions become " + plural(list.length, "reaction") + " (" + reactionsText(list) + "), replacing the ones it has \u2014 the node and each destination are checked against the file when applied (navigate, swap and overlay go to a frame at the top of the node's page or in a section on it; scroll_to to a layer of the same top frame; change_to to a variant of the same set); put back if a later op of the batch fails";
  }
  function describeFlow(nodeId, name) {
    const node = "node " + (nodeId || "?");
    return name === void 0 ? node + ": stops being a flow starting point on its page \u2014 checked against the file when applied; put back if a later op of the batch fails" : node + ": becomes the starting point of flow '" + name + "' on its page (renamed when it is one already) \u2014 the node must be a frame at the top of its page or in a section, and no other flow on the page may have that name; put back if a later op of the batch fails";
  }

  // ../bridge/src/swap-spec.ts
  var SWAP_OP = "replaceWithInstance";
  var isObj7 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  function swapFieldError(o, at3) {
    if (o.op !== SWAP_OP) {
      if (o.component !== void 0 || o.props !== void 0) return "`" + at3 + "." + (o.component !== void 0 ? "component" : "props") + "`: only a replaceWithInstance op names a component to swap a layer for (an instance in a new screen is a createTree spec's `component` and `props`)";
      return null;
    }
    if (typeof o.component !== "string" || !o.component.trim()) return "`" + at3 + ".component`: the component to swap the layer for \u2014 its exact name, key or id";
    if (o.props !== void 0) {
      if (!isObj7(o.props)) return "`" + at3 + ".props` is not an object of property values (a name \u2192 a string or a boolean)";
      for (const k of Object.keys(o.props)) {
        const v = o.props[k];
        if (typeof v !== "string" && typeof v !== "boolean") return "`" + at3 + ".props." + k + "` is not a string or a boolean";
      }
    }
    for (const k of ["parentId", "index", "tree", "set", "text", "fill", "color", "name"]) {
      if (o[k] !== void 0) return "`" + at3 + "." + k + "`: replaceWithInstance takes only `nodeId`, `component` and `props` (the instance lands where the layer is)";
    }
    return null;
  }
  function swapBatchError(ops) {
    const ids = ops.map((o) => isObj7(o) ? o : {});
    const swaps = ids.filter((o) => o.op === SWAP_OP);
    if (!swaps.length) return null;
    const other = ids.findIndex((o) => o.op !== SWAP_OP);
    if (other >= 0) return "`ops[" + other + "]` (" + String(ids[other] ? ids[other].op : "?") + "): a batch with replaceWithInstance holds only replaceWithInstance ops \u2014 send the other ops in a call of their own";
    const seen = /* @__PURE__ */ new Map();
    for (let i = 0; i < ids.length; i++) {
      const o = ids[i];
      const id = o ? o.nodeId : void 0;
      if (typeof id !== "string") continue;
      const was = seen.get(id);
      if (was !== void 0) return "`ops[" + i + "].nodeId` '" + id + "' is swapped by ops[" + was + "] too; name each layer once";
      seen.set(id, i);
    }
    return null;
  }
  function describeSwap(nodeId, component, props) {
    const given = props && Object.keys(props).length ? " with " + Object.keys(props).map((k) => k + "=" + String(props[k])).join(", ") : "";
    return "replaces node " + (nodeId || "?") + " with an instance of '" + (component || "?") + "'" + given + " at its place (parent, order, x/y, fill or fixed size), carrying over the variant values its name spells and every text that differs (paired by place in the tree; a text property is set, another text overridden); the layer and what the component has no place for are removed after every instance has landed \u2014 the plugin lists what is carried and what is lost (a dry run it answers gives `swap`); one that takes a layer this plugin session did not create always waits for the designer's review, and only their Undo in Figma brings it back";
  }
  function swapPlanText(p) {
    const parts = [];
    if (p.carried.length) parts.push("keeps " + p.carried.slice(0, 4).join(", ") + (p.carried.length > 4 ? " and " + (p.carried.length - 4) + " more" : ""));
    if (p.resized) parts.push("resized to " + p.resized);
    parts.push(p.lost.length ? "loses " + p.lost.slice(0, 4).join(", ") + (p.lost.length > 4 ? " and " + (p.lost.length - 4) + " more" : "") : "loses nothing the component has no place for");
    return parts.join("; ");
  }
  function variantPairs(name) {
    const out = {};
    for (const part of name.split(",")) {
      const eq = part.indexOf("=");
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim(), v = part.slice(eq + 1).trim();
      if (k && v) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
    }
    return out;
  }

  // ../bridge/src/commands.ts
  var WRITE_OP_NAMES = ["createFrame", "createText", "setFill", "setText", "setVariableMode", "clearVariableMode", "setReactions", "setFlowStart", "clearFlowStart", "createTree", "patch", "patchWhere", "move", "delete", "setVariable", "setStyle", "createVariables", "createStyles", "replaceWithInstance"];
  var INHERITED = "inherited";
  var WRITE_OPS = {
    createFrame: { effect: "creates", required: [], shows: {}, source: "file" },
    createText: { effect: "creates", required: ["text"], shows: { newText: "text" }, source: "file" },
    setFill: { effect: "overwrites", required: ["nodeId", "color"], shows: { newFill: "color" }, source: "file" },
    setText: { effect: "overwrites", required: ["nodeId", "text"], shows: { newText: "text" }, source: "file" },
    setVariableMode: { effect: "overwrites", required: ["nodeId", "collection", "mode"], shows: { collection: "collection", newMode: "mode" }, source: "file" },
    clearVariableMode: { effect: "overwrites", required: ["nodeId", "collection"], shows: { collection: "collection", newMode: INHERITED }, source: "file" },
    // Prototype (reaction-spec.ts): a layer's interactions, replaced whole; a frame a flow starts from (`name`: the flow's).
    setReactions: { effect: "overwrites", required: ["nodeId", "reactions"], shows: {}, source: "file" },
    // A flow is an entry in its page's list, which no instance reads: never a source edit.
    setFlowStart: { effect: "overwrites", required: ["nodeId", "name"], shows: {}, source: "never" },
    clearFlowStart: { effect: "overwrites", required: ["nodeId"], shows: {}, source: "never" },
    createTree: { effect: "creates", required: ["tree"], shows: {}, source: "file" },
    patch: { effect: "overwrites", required: ["nodeId", "set"], shows: {}, source: "file" },
    // A bulk patch by rule (rule-spec.ts): the same `set` on every layer the rule matches within its scope.
    // It never matches a layer in a main component or a set (rules.ts), and always waits as a bulk change.
    patchWhere: { effect: "overwrites", required: ["where", "set"], shows: {}, source: "never" },
    move: { effect: "moves", required: ["nodeId", "parentId"], shows: {}, source: "file" },
    delete: { effect: "deletes", required: ["nodeId"], shows: {}, source: "file" },
    // Source edits (source-spec.ts): one change that every user of the variable or style follows.
    setVariable: { effect: "overwrites", required: ["variable"], shows: {}, source: "always" },
    setStyle: { effect: "overwrites", required: ["style", "set"], shows: {}, source: "always" },
    // A design system from nothing (create-spec.ts): a table of variables or styles. A name the file has is updated in
    // place, so the dry run asks the plugin which rows it would create and which it would update (writeImpact `plan`).
    createVariables: { effect: "creates", required: ["collection", "variables"], shows: {}, source: "file" },
    createStyles: { effect: "creates", required: ["styles"], shows: {}, source: "file" },
    // A candidate occurrence swapped for an instance of its component (swap-spec.ts): the instance is made where the layer
    // is, and the layer removed — counted as what cannot be put back from here, as a delete is.
    replaceWithInstance: { effect: "deletes", required: ["nodeId", "component"], shows: {}, source: "file" }
  };
  var CREATE_OPS = ["createVariables", "createStyles"];
  function missingWriteFields(op, fields2) {
    return WRITE_OPS[op].required.filter((k) => fields2[k] === void 0);
  }
  function writeOpPreview(o, index) {
    const step = opPreview(o, index);
    if (step.invalid !== void 0) return step;
    const refused = writeOpError(o, index);
    return refused === null ? step : { ...step, invalid: refused };
  }
  function opPreview(o, index) {
    const row = WRITE_OPS[o.op];
    const creates = row.effect === "creates";
    const missing = missingWriteFields(o.op, o);
    if (o.op === "createTree") return treePreview(o, index, missing);
    if (o.op === "patch") return patchPreview(o, index, missing);
    if (o.op === "patchWhere") return rulePreview(o, index, missing);
    if (o.op === "move" || o.op === "delete") return structurePreview(o, index, missing);
    if (o.op === "setReactions" || o.op === "setFlowStart" || o.op === "clearFlowStart") return prototypePreview(o, index, missing);
    if (o.op === "setVariable" || o.op === "setStyle") return sourcePreview(o, index, missing);
    if (o.op === "createVariables" || o.op === "createStyles") return createPreview(o, index, missing);
    if (o.op === "replaceWithInstance") {
      const base2 = { index, op: o.op, effect: "deletes", target: o.nodeId || null };
      return missing.length ? { ...base2, invalid: `missing ${missing.join(", ")}` } : { ...base2, change: describeSwap(o.nodeId, o.component, o.props) };
    }
    return {
      index,
      op: o.op,
      effect: row.effect,
      target: creates ? o.parentId ? `new node under ${o.parentId}` : "new node on the current page" : o.nodeId || null,
      ...row.shows.newFill ? { newFill: o[row.shows.newFill] } : {},
      ...row.shows.newText ? { newText: o[row.shows.newText] } : {},
      ...row.shows.collection ? { collection: o[row.shows.collection] } : {},
      ...row.shows.newMode ? modeChange(o, row.shows.newMode) : {},
      ...missing.length ? { invalid: `missing ${missing.join(", ")}` } : {}
    };
  }
  function treePreview(o, index, missing) {
    const comp = componentRootOf(o.tree);
    const what = comp ? comp.type === "COMPONENT_SET" ? "component set" : "component" : "frame";
    const base2 = { index, op: o.op, effect: "creates", target: `new ${what} ${describePlace(o)}` };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    const badPlace = placeError({ ...o }, `ops[${index}]`);
    if (badPlace !== null) return { ...base2, invalid: badPlace };
    const { problems, summary, expanded } = checkTree(o.tree);
    if (problems.length || !expanded) return { ...base2, invalid: problems.join("\n") };
    const bind = o.bind === true ? "; `bind`: its raw colours, spacing, radii and text fonts are bound to the file's variables and text styles where exactly one equals them (a node's colour no variable equals, to its one equal paint style; its effects, to their one equal effect style) \u2014 decided by the file when it is applied (a dry run a plugin answers counts them)" : "";
    return { ...base2, change: describeTree(expanded, o, summary) + bind, ...summary.warnings.length ? { warnings: summary.warnings } : {} };
  }
  function patchPreview(o, index, missing) {
    const base2 = { index, op: o.op, effect: "overwrites", target: o.nodeId || null };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    const { problems, summary } = checkPatch(o.set);
    if (problems.length || !isPatchSet(o.set)) return { ...base2, invalid: problems.join("\n") };
    return { ...base2, fields: patchRows(o.set, summary), change: describePatch(o.nodeId, summary), ...summary.warnings.length ? { warnings: summary.warnings } : {} };
  }
  function rulePreview(o, index, missing) {
    const base2 = { index, op: o.op, effect: "overwrites", target: describeScope(o.scope) };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    const r = checkRule({ ...o }, `ops[${index}]`);
    const { problems, summary } = checkPatch(o.set);
    if (r.problems.length || !r.rule || problems.length || !isPatchSet(o.set)) return { ...base2, invalid: [...r.problems, ...problems].join("\n") };
    const sets = "sets " + summary.fields.join(", ") + (summary.refs.variables.length ? "; variables " + summary.refs.variables.map((v) => "'" + v + "'").join(", ") : "") + (summary.refs.textStyles.length ? "; text styles " + summary.refs.textStyles.map((v) => "'" + v + "'").join(", ") : "") + (summary.refs.paintStyles.length ? "; paint styles " + summary.refs.paintStyles.map((v) => "'" + v + "'").join(", ") : "");
    return {
      ...base2,
      fields: patchRows(o.set, summary),
      change: `every layer matching ${describeWhere(r.rule.where)} on ${describeScope(r.rule.scope)}: ${sets} \u2014 the plugin counts the matches (a dry run it answers gives \`match\`: per page, samples and a \`token\`); a real run over ${RULE_TOKEN_MIN} matches must carry that token, and is refused when the matches changed since; always waits for the designer's review; one undo step, put back whole if it fails`,
      ...summary.warnings.length ? { warnings: summary.warnings } : {}
    };
  }
  function structurePreview(o, index, missing) {
    const base2 = { index, op: o.op, effect: WRITE_OPS[o.op].effect, target: o.nodeId || null };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    const rules = " \u2014 never a page, a layer inside an instance or a locked one (checked when applied)";
    const change = o.op === "delete" ? `deletes node ${o.nodeId} and everything inside it${rules}, nor a main component this plugin session did not create; deletes run after every other op of the batch has landed; one that takes a layer this plugin session did not create always waits for the designer's review, and only their Undo in Figma brings it back` : `moves node ${o.nodeId} into ${o.parentId}${o.index !== void 0 ? ` at index ${o.index}` : " as its last child"}${rules}; a variant stays in its set; put back if a later op fails`;
    return { ...base2, change };
  }
  function prototypePreview(o, index, missing) {
    const base2 = { index, op: o.op, effect: "overwrites", target: o.nodeId || null };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    if (o.op === "setReactions") {
      const { problems } = checkReactions(o.reactions);
      if (problems.length || !isReactionList(o.reactions)) return { ...base2, invalid: problems.join("\n") };
      return { ...base2, change: describeReactions(o.nodeId, o.reactions) };
    }
    return { ...base2, change: describeFlow(o.nodeId, o.op === "setFlowStart" ? o.name : void 0) };
  }
  function sourcePreview(o, index, missing) {
    const base2 = { index, op: o.op, effect: "overwrites", target: (o.op === "setVariable" ? o.variable : o.style) || null };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    if (o.op === "setVariable") {
      const { problems: problems2 } = checkVariableEdit(o);
      if (problems2.length) return { ...base2, invalid: problems2.join("\n") };
      return { ...base2, change: describeVariableEdit(o.variable, { values: isRecord(o.values) ? o.values : void 0, value: o.value }) };
    }
    const { problems, summary } = checkStyleSet(o.set);
    if (problems.length || !isStyleSet(o.set)) return { ...base2, invalid: problems.join("\n") };
    return { ...base2, fields: styleRows(o.set, summary), change: describeStyleEdit(o.style, summary) };
  }
  function createPreview(o, index, missing) {
    const base2 = { index, op: o.op, effect: "creates", target: o.op === "createVariables" ? o.collection ? `collection '${o.collection}'` : null : "local styles" };
    if (missing.length) return { ...base2, invalid: `missing ${missing.join(", ")}` };
    if (o.op === "createVariables") {
      const { problems: problems2, summary } = checkCreateVariables(o);
      return problems2.length ? { ...base2, invalid: problems2.join("\n") } : { ...base2, change: describeCreateVariables(summary) };
    }
    const { problems, rows } = checkCreateStyles(o);
    return problems.length ? { ...base2, invalid: problems.join("\n") } : { ...base2, change: describeCreateStyles(rows) };
  }
  function modeChange(o, shows) {
    const newMode = shows === INHERITED ? INHERITED : o[shows];
    const node = `node ${o.nodeId || "?"}`, coll = `'${o.collection || "?"}'`;
    const change = shows === INHERITED ? `${node}: the ${coll} variable mode goes from its current mode to inherited (whatever its parent uses)` : `${node}: the ${coll} variable mode goes from its current mode to '${newMode || "?"}'`;
    return { newMode, change: change + " \u2014 the reply names the mode it replaced; the names are checked against the file when applied" };
  }
  var EDITS_OFF_MESSAGE = "Edits are off in the Design Twin plugin \u2014 tick 'Allow edits' in the plugin window, then retry. Nothing in the file was changed.";
  var REVIEW_REASON_MAX = 500;
  function reviewReason(raw) {
    const said2 = typeof raw === "string" ? raw.trim() : "";
    if (!said2) return void 0;
    return said2.length > REVIEW_REASON_MAX ? said2.slice(0, REVIEW_REASON_MAX) + "\u2026 (cut)" : said2;
  }
  function rejectedMessage(reason) {
    return "The designer rejected this write in the Design Twin plugin window. Nothing in the file was changed. " + (reason ? 'Their reason: "' + reason + '"' : "They gave no reason.");
  }
  function unreviewedMessage(end2, waitMs) {
    const nothing = " Nothing in the file was changed.";
    if (end2 === "timed-out") {
      return "Nobody applied or rejected this write in the Design Twin plugin window within " + Math.round(waitMs / 6e4) + " min, so it was not applied." + nothing + " Ask the designer to watch the plugin window, then send it again.";
    }
    if (end2 === "expired") return "This write was withdrawn: its ticket was not asked about again within " + Math.round(waitMs / 6e4) + " min, so the card in the plugin window came down." + nothing;
    return "This write was withdrawn at the agent's request before the designer answered." + nothing;
  }
  function waitingMessage(ticket) {
    return "Another write is waiting for the designer's review in the Design Twin plugin window (ticket '" + ticket + "'). Call figma_write {ticket: '" + ticket + "'} to wait for its answer (or add cancel: true to withdraw it), then send this batch again. Nothing in the file was changed.";
  }
  function pendingNote(ticket, idleMs) {
    return "The designer has not answered yet. Call figma_write {ticket: '" + ticket + "'} again to keep waiting \u2014 do not re-send the ops \u2014 and tell the user the change waits for them in the Design Twin plugin window. If no call asks within " + Math.round(idleMs / 6e4) + " min, the card is withdrawn and nothing is applied.";
  }
  function reviewLines(ops) {
    return ops.map((o, i) => {
      const s = writeOpPreview(o, i);
      if (s.change) return s.change;
      const parts = [];
      if (s.op === "createFrame") parts.push("creates a frame" + (o.name ? " '" + o.name + "'" : "") + " \u2014 " + s.target);
      else if (s.op === "createText") parts.push("creates a text" + (s.newText !== void 0 ? ' "' + s.newText + '"' : "") + " \u2014 " + s.target);
      else if (s.op === "setFill") parts.push("node " + (s.target || "?") + ": the fill becomes " + (s.newFill || "?"));
      else if (s.op === "setText") parts.push("node " + (s.target || "?") + ': the text becomes "' + (s.newText !== void 0 ? s.newText : "") + '"');
      else parts.push(s.op + " " + (s.target || ""));
      if (s.op === "createFrame") {
        if (o.width && o.height) parts.push(o.width + "\xD7" + o.height);
        if (o.layoutMode) parts.push((o.layoutMode === "HORIZONTAL" ? "row" : "column") + " auto-layout");
        if (o.itemSpacing != null) parts.push("gap " + o.itemSpacing);
        if (o.padding) parts.push("padding " + o.padding.join(" "));
      }
      if (s.op === "createText" && o.fontSize) parts.push("size " + o.fontSize);
      if ((s.op === "createFrame" || s.op === "createText") && o.fill) parts.push("fill " + o.fill);
      return parts.join(", ");
    });
  }
  var COMMAND_TRAITS = {
    ping: { run: "identity", export: false },
    whoami: { run: "identity", export: false },
    getSelection: { run: "scene", export: false },
    // The change feed (figma-plugin/src/change-feed.ts): a copy out of the plugin's own ring, no node read — answered at
    // once, DURING an export too.
    getChanges: { run: "identity", export: false },
    listPages: { run: "scene", export: false },
    listChildren: { run: "scene", export: false },
    listLibraries: { run: "scene", export: false },
    exportFull: { run: "exclusive", export: true },
    exportDesignSystem: { run: "exclusive", export: true },
    exportLibrary: { run: "exclusive", export: true },
    exportSelection: { run: "exclusive", export: true },
    exportNode: { run: "exclusive", export: true },
    screenshot: { run: "exclusive", export: true },
    write: { run: "exclusive", export: false },
    // A write waiting for review, asked about by its ticket: answered at once from the plugin's own record of it (a
    // document change it leads to — the batch applied on approval, a preview put back — is scheduled as a run of its own).
    writeTicket: { run: "identity", export: false },
    // Reads the file to count what a source edit would carry to (figma_write's dry run); changes nothing.
    writeImpact: { run: "scene", export: false }
  };
  function isCmd(x) {
    return Object.prototype.hasOwnProperty.call(COMMAND_TRAITS, x);
  }
  var COMMANDS = Object.keys(COMMAND_TRAITS).filter(isCmd);
  function runKind(cmd) {
    return COMMAND_TRAITS[cmd].run;
  }
  var NO_NODE_ID = "No node id provided.";
  var isBool = (v) => typeof v === "boolean";
  var isStr2 = (v) => typeof v === "string";
  var isNum5 = (v) => typeof v === "number";
  function opt(a, key, ok, what, label9 = key) {
    const v = a[key];
    return v === void 0 || ok(v) ? null : `\`${label9}\` is not ${what}`;
  }
  function first(errs) {
    for (const e of errs) if (e !== null) return e;
    return null;
  }
  var READ_OPT_NAMES = READ_OPTS.map((o) => o.name);
  var readOptArgs = (a) => first(READ_OPT_NAMES.map((k) => opt(a, k, isBool, "a boolean")));
  var nodeArgs = (a) => a.nodeId === void 0 || a.nodeId === null ? NO_NODE_ID : isStr2(a.nodeId) ? null : "`nodeId` is not a string";
  var designSystemArgs = (a) => opt(a, "variantVisuals", isBool, "a boolean");
  var isPageSel = (v) => isStr2(v) || Array.isArray(v) && v.every(isStr2);
  var isWriteOpName = (v) => isStr2(v) && Object.prototype.hasOwnProperty.call(WRITE_OPS, v);
  var isPadding = (v) => Array.isArray(v) && v.length === 4 && v.every(isNum5);
  var WRITE_STR_FIELDS = ["parentId", "name", "fill", "text", "nodeId", "color", "collection", "mode", "page", "section", "variable", "style", "component"];
  var WRITE_NUM_FIELDS = ["width", "height", "itemSpacing", "fontSize"];
  var isIndex = (v) => isNum5(v) && Number.isInteger(v) && v >= 0;
  function writeOpError(o, i) {
    const at3 = `ops[${i}]`;
    if (!isRecord(o)) return `\`${at3}\` is not an object`;
    const op = o.op;
    if (!isWriteOpName(op)) return `\`${at3}.op\` is not one of ${WRITE_OP_NAMES.join(" | ")}`;
    const typeErr = first([
      ...WRITE_STR_FIELDS.map((k) => opt(o, k, isStr2, "a string", `${at3}.${k}`)),
      ...WRITE_NUM_FIELDS.map((k) => opt(o, k, isNum5, "a number", `${at3}.${k}`)),
      opt(o, "layoutMode", (v) => v === "HORIZONTAL" || v === "VERTICAL", "HORIZONTAL or VERTICAL", `${at3}.layoutMode`),
      opt(o, "padding", isPadding, "four numbers", `${at3}.padding`),
      opt(o, "index", isIndex, "a whole number \u2265 0", `${at3}.index`),
      opt(o, "bind", isBool, "a boolean", `${at3}.bind`),
      opt(o, "createPage", isBool, "a boolean", `${at3}.createPage`),
      opt(o, "createSection", isBool, "a boolean", `${at3}.createSection`)
    ]);
    if (typeErr !== null) return typeErr;
    if (o.treeFile !== void 0) return `\`${at3}.treeFile\`: a spec path is read by figma_write on the MCP server; send the spec itself as \`tree\``;
    if (o.reactions !== void 0 && op !== "setReactions") return `\`${at3}.reactions\`: only a setReactions op sets a layer's prototype interactions`;
    if (o.bind !== void 0 && op !== "createTree") return `\`${at3}.bind\`: only a createTree binds its spec's values to the file's variables and styles`;
    for (const k of ["where", "scope", "token"]) if (o[k] !== void 0 && op !== "patchWhere") return `\`${at3}.${k}\`: only patchWhere picks its layers by a rule (\`where\`, \`scope\`, \`token\`)`;
    const badPlace = placeError(o, at3);
    if (badPlace !== null) return badPlace;
    const missing = missingWriteFields(op, o);
    if (missing.length) return `\`${at3}\` (${op}): missing ${missing.join(", ")}`;
    if (op === "createTree") {
      const { problems } = checkTree(o.tree);
      if (problems.length) return treeRefusal(problems.map((p) => p.replace(/^tree/, `${at3}.tree`)));
    }
    if (op === "patch") {
      const { problems } = checkPatch(o.set, `${at3}.set`);
      if (problems.length) return patchRefusal(problems);
    }
    if (op === "patchWhere") {
      const problems = [...checkRule(o, at3).problems, ...checkPatch(o.set, `${at3}.set`).problems];
      if (problems.length) return patchRefusal(problems);
    }
    if (op === "setReactions") {
      const { problems } = checkReactions(o.reactions, `${at3}.reactions`);
      if (problems.length) return reactionRefusal(problems);
    }
    if (op === "setFlowStart") {
      const bad = flowNameError(o.name, at3);
      if (bad !== null) return bad;
    }
    const badSwap = swapFieldError(o, at3);
    if (badSwap !== null) return badSwap;
    if (op === "clearFlowStart" && o.name !== void 0) return `\`${at3}.name\`: clearFlowStart takes only the frame's \`nodeId\` (the flow it starts goes with it)`;
    if (op === "setVariable") {
      const { problems } = checkVariableEdit(o, at3);
      if (problems.length) return sourceRefusal(problems);
    }
    if (op === "setStyle") {
      const { problems } = checkStyleSet(o.set, `${at3}.set`);
      if (problems.length) return sourceRefusal(problems);
    }
    if (op === "createVariables") {
      const { problems } = checkCreateVariables(o, at3);
      if (problems.length) return sourceRefusal(problems);
    }
    if (op === "createStyles") {
      const { problems } = checkCreateStyles(o, at3);
      if (problems.length) return sourceRefusal(problems);
    }
    return null;
  }
  var writeArgs = (a) => {
    if (!Array.isArray(a.ops)) return a.ops === void 0 ? "`ops` is missing" : "`ops` is not an array";
    return first([...a.ops.map(writeOpError), swapBatchError(a.ops), imageTableError(a.images), opt(a, "holdMs", isNum5, "a number")]);
  };
  var writeTicketArgs = (a) => first([
    isStr2(a.ticket) && a.ticket ? null : a.ticket === void 0 ? "`ticket` is missing" : "`ticket` is not a non-empty string",
    opt(a, "holdMs", isNum5, "a number"),
    opt(a, "cancel", isBool, "a boolean")
  ]);
  var noArgs = () => null;
  var ARGS_CHECKS = {
    ping: noArgs,
    whoami: noArgs,
    getSelection: noArgs,
    getChanges: (a) => opt(a, "since", (v) => isNum5(v) && Number.isSafeInteger(v) && v >= 0, "a whole number \u2265 0"),
    listPages: (a) => opt(a, "depth", (v) => v === 1 || v === 2, "1 or 2"),
    listChildren: nodeArgs,
    listLibraries: noArgs,
    exportFull: (a) => first([readOptArgs(a), opt(a, "allPages", isBool, "a boolean"), opt(a, "page", isPageSel, "a string or an array of strings")]),
    exportDesignSystem: designSystemArgs,
    exportLibrary: (a) => first([designSystemArgs(a), opt(a, "asLibrary", isStr2, "a string")]),
    exportSelection: readOptArgs,
    exportNode: (a) => first([nodeArgs(a), readOptArgs(a)]),
    screenshot: (a) => first([nodeArgs(a), opt(a, "scale", isNum5, "a number")]),
    write: writeArgs,
    writeTicket: writeTicketArgs,
    writeImpact: writeArgs
  };
  function argsShapeError(cmd, args) {
    if (!isRecord(args)) return `bad ${cmd} args: not an object`;
    const e = ARGS_CHECKS[cmd](args);
    return e === null || e === NO_NODE_ID ? e : `bad ${cmd} args: ${e}`;
  }
  function hasArgs(cmd, a) {
    return ARGS_CHECKS[cmd](a) === null;
  }
  function parseCommandRequest(cmd, args) {
    if (!isCmd(cmd)) return { ok: false, error: "unknown cmd: " + cmd };
    const a = isRecord(args) ? args : {};
    const bad = () => ({ ok: false, error: argsShapeError(cmd, a) || `bad ${cmd} args` });
    switch (cmd) {
      case "ping":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "whoami":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "getSelection":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "getChanges":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "listPages":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "listChildren":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "listLibraries":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "exportFull":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "exportDesignSystem":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "exportLibrary":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "exportSelection":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "exportNode":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "screenshot":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "write":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "writeTicket":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      case "writeImpact":
        return hasArgs(cmd, a) ? { ok: true, req: { cmd, args: a } } : bad();
      default: {
        const exhaustive = cmd;
        return { ok: false, error: "unknown cmd: " + String(exhaustive) };
      }
    }
  }

  // src/variables.ts
  function isVariableAlias(v) {
    return !!v && typeof v === "object" && "type" in v && v.type === "VARIABLE_ALIAS";
  }
  async function resolveVar(alias) {
    if (!isVariableAlias(alias)) return void 0;
    return run().varName(alias.id);
  }
  async function resolveBoundMap(bound) {
    if (!bound) return void 0;
    const out = {};
    for (const key of Object.keys(bound)) {
      const val = bound[key];
      if (Array.isArray(val)) {
        const names = (await Promise.all(val.map(resolveVar))).filter((x) => !!x);
        const [first2, ...rest] = names;
        if (first2 !== void 0) out[key] = rest.length ? names : first2;
      } else {
        const n = await resolveVar(val);
        if (n) out[key] = n;
      }
    }
    return nonEmpty(out);
  }
  async function boundTokens(node) {
    return resolveBoundMap(node.boundVariables);
  }
  async function styleName(id) {
    if (!id || id === figma.mixed) return void 0;
    return run().styleName(id);
  }
  var STYLE_FIELDS2 = [
    ["fillStyleId", "fill"],
    ["strokeStyleId", "stroke"],
    ["effectStyleId", "effect"],
    ["textStyleId", "text"],
    ["gridStyleId", "grid"]
    // a frame referencing a shared layout-grid style
  ];
  async function nodeStyles(node) {
    const names = await Promise.all(
      STYLE_FIELDS2.map(([field2]) => {
        if (!(field2 in node)) return Promise.resolve(void 0);
        const id = anyProp(node, field2);
        return typeof id === "string" || id === figma.mixed ? styleName(id) : Promise.resolve(void 0);
      })
    );
    const out = {};
    STYLE_FIELDS2.forEach(([, key], i) => {
      const n = names[i];
      if (n) out[key] = n;
    });
    return nonEmpty(out);
  }
  async function resolveModeMap(raw, skipSingleMode) {
    if (!raw || !Object.keys(raw).length) return void 0;
    const out = {};
    for (const [collectionId, modeId] of Object.entries(raw)) {
      const c = await run().collection(collectionId);
      if (!c || !Array.isArray(c.modes)) {
        out[collectionId] = modeId;
        continue;
      }
      if (skipSingleMode && c.modes.length <= 1) continue;
      const m = c.modes.find((x) => x.modeId === modeId);
      out[c.name] = m ? m.name : modeId;
    }
    return nonEmpty(out);
  }
  function variableModes(node) {
    return resolveModeMap(node.explicitVariableModes, false);
  }
  function resolvedModes(node) {
    return resolveModeMap(node.resolvedVariableModes, true);
  }
  function isComposedColor(v) {
    return typeof v === "object" && "opacity" in v && "color" in v;
  }
  function isRgb(x) {
    return !!x && typeof x === "object" && "r" in x && typeof x.r === "number" && "g" in x && typeof x.g === "number" && "b" in x && typeof x.b === "number";
  }
  function composedFromExpression(v) {
    const u = v;
    if (!u || typeof u !== "object" || !("type" in u) || u.type !== "VARIABLE_EXPRESSION") return null;
    if (!("expressionFunction" in u) || u.expressionFunction !== "COMPOSE_COLOR") return null;
    if (!("expressionArguments" in u) || !isUnknownArray(u.expressionArguments) || u.expressionArguments.length !== 2) return null;
    const [c, o] = u.expressionArguments;
    if (isVariableAlias(c)) {
      if (isVariableAlias(o) || typeof o === "number") return { color: c, opacity: o };
      return null;
    }
    return isRgb(c) && isVariableAlias(o) ? { color: c, opacity: o } : null;
  }
  function toComposed(v) {
    return isComposedColor(v) ? v : composedFromExpression(v);
  }
  function colorIsAlias(v) {
    return isVariableAlias(v.color);
  }
  function aliasIds(v) {
    if (isVariableAlias(v)) return v.id ? [v.id] : [];
    const c = toComposed(v);
    if (!c) return [];
    const out = [];
    if (isVariableAlias(c.color) && c.color.id) out.push(c.color.id);
    if (isVariableAlias(c.opacity) && c.opacity.id) out.push(c.opacity.id);
    return out;
  }
  async function aliasValue(a) {
    return { aliasOf: await run().varName(a.id) || a.id };
  }
  async function composedValue(v) {
    if (colorIsAlias(v)) {
      const [color, opacity] = await Promise.all([aliasValue(v.color), isVariableAlias(v.opacity) ? aliasValue(v.opacity) : v.opacity]);
      return { composed: { color, opacity } };
    }
    return { composed: { color: rgbaToHex(v.color), opacity: await aliasValue(v.opacity) } };
  }
  async function resolveModeValue(v, resolvedType) {
    if (isVariableAlias(v)) return aliasValue(v);
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
    if (isComposedColor(v)) return composedValue(v);
    const fromExpression = composedFromExpression(v);
    if (fromExpression) return composedValue(fromExpression);
    if (resolvedType === "COLOR" && "r" in v && typeof v.r === "number") return rgbaToHex(v);
    return verbatimValue(v);
  }
  function verbatimValue(v) {
    const o = v;
    return o;
  }
  function isExtended(c) {
    return c.isExtension === true;
  }
  async function parentCollection(id) {
    return id ? run().collection(id) : null;
  }
  async function extensionLineage(e) {
    const [parent, root] = await Promise.all([parentCollection(e.parentVariableCollectionId), parentCollection(e.rootVariableCollectionId)]);
    const parentModes = {};
    for (const m of e.modes) {
      const pm = parent ? parent.modes.find((x) => x.modeId === m.parentModeId) : void 0;
      parentModes[m.name] = pm ? pm.name : m.parentModeId;
    }
    return {
      parent: parent ? parent.name : e.parentVariableCollectionId,
      ...ifDefined("parentKey", parent && parent.key || void 0),
      root: root ? root.name : e.rootVariableCollectionId,
      ...ifDefined("rootKey", root && root.key || void 0),
      parentModes
    };
  }
  async function dumpVariables(opts) {
    const asLibrary = !!(opts && opts.asLibrary);
    const pendingPublish = [];
    const publishOf2 = async (o) => {
      try {
        if (!asLibrary || !o || typeof o.getPublishStatusAsync !== "function") return void 0;
        const s = await o.getPublishStatusAsync();
        return s ? String(s).toLowerCase() : void 0;
      } catch (e) {
        return void 0;
      }
    };
    const [collections, localVars] = await Promise.all([
      figma.variables.getLocalVariableCollectionsAsync(),
      figma.variables.getLocalVariablesAsync()
    ]);
    const collById = new Map(collections.map((c) => [c.id, c]));
    const collOf = (cid) => collById.get(cid);
    const localIds = new Set(localVars.map((v) => v.id));
    const variables = [];
    const hygiene = [];
    const aliasTargets = (v) => {
      const out = [];
      for (const value of Object.values(v.valuesByMode || {})) out.push(...aliasIds(value));
      return out;
    };
    const localById = new Map(localVars.map((v) => [v.id, v]));
    for (const c of await Promise.all(run().collectionIds().map((cid) => run().collection(cid)))) {
      if (c && isExtended(c) && !collById.has(c.id)) collById.set(c.id, c);
    }
    const extended = [...collById.values()].filter(isExtended);
    const extensionsOf = /* @__PURE__ */ new Map();
    const extensionAliases = [];
    await Promise.all(extended.map(async (coll) => {
      let unreadable = 0;
      await Promise.all(coll.variableIds.map(async (id) => {
        try {
          const v = localById.get(id) || await run().varName.obj(id);
          if (!v || v.variableCollectionId === coll.id) return;
          const values2 = await v.valuesByModeForCollectionAsync(coll);
          const list = extensionsOf.get(id);
          if (list) list.push({ coll, values: values2 });
          else extensionsOf.set(id, [{ coll, values: values2 }]);
          for (const raw of Object.values(values2)) extensionAliases.push(...aliasIds(raw));
        } catch (e) {
          unreadable++;
        }
      }));
      if (unreadable) hygiene.push("extended collection '" + coll.name + "': values unreadable for " + unreadable + " variable(s) \u2014 their inherited/override values are missing");
    }));
    const remoteVars = [];
    const seen = new Set(localIds);
    let frontier = [...new Set(run().varName.ids().concat(...localVars.map(aliasTargets), [...extensionsOf.keys()], extensionAliases))].filter((id) => !seen.has(id));
    while (frontier.length) {
      for (const id of frontier) seen.add(id);
      const fetched = (await Promise.all(frontier.map((id) => run().varName.obj(id)))).filter(Boolean);
      remoteVars.push(...fetched);
      frontier = [...new Set([].concat(...fetched.map(aliasTargets)))].filter((id) => !seen.has(id));
    }
    const missingCollIds = [...new Set(remoteVars.map((v) => v.variableCollectionId).filter((cid) => cid && !collById.has(cid)))];
    for (const c of await Promise.all(missingCollIds.map((cid) => run().collection(cid)))) {
      if (c) collById.set(c.id, c);
    }
    const allCollections = [...collById.values()];
    const modeName2 = {};
    for (const c of allCollections) for (const m of c.modes) if (!(m.modeId in modeName2)) modeName2[m.modeId] = m.name;
    const resolvedIds = new Set(localIds);
    for (const v of remoteVars) resolvedIds.add(v.id);
    if (remoteVars.length) {
      hygiene.push(
        remoteVars.length + " variable(s) referenced by this file come from a published LIBRARY, not this file \u2014 included below with remote:true (getLocalVariablesAsync cannot enumerate them)"
      );
    }
    const reportBrokenAliases = (v, ids) => {
      for (const id of ids) if (!resolvedIds.has(id)) hygiene.push("broken alias in '" + v.name + "' \u2014 target " + id + " could not be resolved");
    };
    const extensionRecord = async (v, { coll, values: raws }) => {
      const e = coll;
      const nameOf2 = (modeId) => {
        const m = e.modes.find((x) => x.modeId === modeId);
        return m ? m.name : modeId;
      };
      const entries = await Promise.all(Object.entries(raws).map(async ([modeId, raw]) => ({ modeId, raw, value: await resolveModeValue(raw, v.resolvedType) })));
      const overridden = e.variableOverrides && e.variableOverrides[v.id] || {};
      const values2 = {};
      for (const { modeId, raw, value } of entries) {
        reportBrokenAliases(v, aliasIds(raw));
        values2[nameOf2(modeId)] = value;
      }
      return { collection: coll.name, ...ifDefined("collectionKey", coll.key || void 0), values: values2, overrides: Object.keys(overridden).filter((m) => m in raws).map(nameOf2) };
    };
    for (const v of localVars.concat(remoteVars)) {
      const values2 = {};
      let hasAlias = false;
      const modes = await Promise.all(Object.entries(v.valuesByMode).map(async ([modeId, raw]) => ({ modeId, raw, value: await resolveModeValue(raw, v.resolvedType) })));
      for (const { modeId, raw, value } of modes) {
        if (isVariableAlias(raw) || toComposed(raw)) hasAlias = true;
        reportBrokenAliases(v, isVariableAlias(raw) ? [raw.id] : aliasIds(raw));
        values2[modeName2[modeId] || modeId] = value;
      }
      const coll = collOf(v.variableCollectionId);
      const collKey = coll ? coll.key : void 0;
      const rec = {
        name: v.name,
        type: v.resolvedType,
        collection: (coll || {}).name,
        ...ifDefined("collectionKey", typeof collKey === "string" && collKey ? collKey : void 0),
        // tier: alias => semantic; raw+meaningfully-scoped => semantic leaf; raw+unscoped => primitive.
        // ALL_SCOPES is Figma's default catch-all (it pollutes every picker — see the hygiene flag below),
        // so it does NOT count as a meaningful scope; otherwise almost every variable would read semantic.
        tier: hasAlias ? "semantic" : v.scopes && v.scopes.some((s) => s !== "ALL_SCOPES") ? "semantic" : "primitive",
        values: values2
      };
      if (v.scopes && v.scopes.length) rec.scopes = v.scopes;
      putNonEmpty(rec, "codeSyntax", v.codeSyntax);
      if (v.description) rec.description = v.description;
      if (v.remote) rec.remote = true;
      if (v.hiddenFromPublishing) rec.hiddenFromPublishing = true;
      if (v.key) rec.key = v.key;
      const views = extensionsOf.get(v.id);
      if (views) rec.extensions = await Promise.all(views.map((x) => extensionRecord(v, x)));
      if (asLibrary) pendingPublish.push({ rec, obj: v });
      variables.push(rec);
      if (v.scopes && v.scopes.indexOf("ALL_SCOPES") !== -1) hygiene.push("ALL_SCOPES on '" + v.name + "' (pollutes every picker)");
      const modeCount = (collOf(v.variableCollectionId) || { modes: [] }).modes.length || 1;
      if (!hasAlias && v.resolvedType === "COLOR" && modeCount > 1) {
        hygiene.push("semantic color '" + v.name + "' holds a raw value in a multi-mode collection (breaks theming)");
      }
    }
    if (pendingPublish.length) {
      const st = await Promise.all(pendingPublish.map((p) => publishOf2(p.obj)));
      for (const [i, p] of pendingPublish.entries()) {
        const s = st[i];
        if (s) p.rec.publish = s;
      }
    }
    const collPublish = {};
    if (asLibrary) {
      const st = await Promise.all(allCollections.map((c) => publishOf2(c)));
      for (const [i, c] of allCollections.entries()) {
        const s = st[i];
        if (s) collPublish[c.id] = s;
      }
    }
    const lineage = new Map(await Promise.all(extended.map(async (c) => [c.id, await extensionLineage(c)])));
    return {
      // Local collections plus any LIBRARY collection a referenced remote variable belongs to — the
      // token emitters need each collection's default mode to pick the `:root` value.
      collections: allCollections.map((c) => ({
        name: c.name,
        modes: c.modes.map((m) => m.name),
        // Which mode is the base/`:root` default (vs. the override theme) — codegen otherwise guesses.
        ...ifDefined("default", modeName2[c.defaultModeId] || void 0),
        theming: c.modes.length > 1,
        // Extended collection (its modes inherit from a parent collection via parentModeId) — codegen
        // should treat it as an override layer, not a standalone theme. Its values are on each inherited
        // variable's `extensions`.
        ...ifDefined("extended", c.isExtension === true ? true : void 0),
        ...lineage.get(c.id),
        ...ifDefined("hiddenFromPublishing", c.hiddenFromPublishing === true ? true : void 0),
        ...ifDefined("key", c.key || void 0),
        // durable cross-file collection identity
        ...ifDefined("publish", collPublish[c.id] || void 0)
        // library mode only
      })),
      variables,
      hygiene
    };
  }

  // src/layout.ts
  var ALIGN = {
    MIN: "flex-start",
    CENTER: "center",
    MAX: "flex-end",
    SPACE_BETWEEN: "space-between",
    SPACE_EVENLY: "space-evenly",
    SPACE_AROUND: "space-around",
    BASELINE: "baseline",
    // AUTO is never looked up (counterAxisAlignContent skips it via the `!== "AUTO"` check below); the
    // value exists only to make this Record total over AlignKey.
    AUTO: "flex-start"
  };
  function flexIntent(src) {
    const l = { display: "flex", flexDirection: src.layoutMode === "VERTICAL" ? "column" : "row" };
    const isAutoSpacing = src.primaryAxisAlignItems === "SPACE_BETWEEN" || src.primaryAxisAlignItems === "SPACE_EVENLY" || src.primaryAxisAlignItems === "SPACE_AROUND";
    if (src.itemSpacing && !isAutoSpacing) l.gap = src.itemSpacing;
    const pad = [src.paddingTop, src.paddingRight, src.paddingBottom, src.paddingLeft];
    if (pad.some((p) => p)) l.padding = pad;
    if (src.primaryAxisAlignItems && src.primaryAxisAlignItems !== "MIN") l.justifyContent = ALIGN[src.primaryAxisAlignItems];
    if (src.counterAxisAlignItems && src.counterAxisAlignItems !== "MIN") l.alignItems = ALIGN[src.counterAxisAlignItems];
    if (src.layoutWrap === "WRAP") {
      l.flexWrap = "wrap";
      if (src.counterAxisSpacing && src.counterAxisAlignContent !== "SPACE_BETWEEN") {
        if (l.flexDirection === "column") l.columnGap = src.counterAxisSpacing;
        else l.rowGap = src.counterAxisSpacing;
      }
      if (src.counterAxisAlignContent && src.counterAxisAlignContent !== "AUTO") l.alignContent = ALIGN[src.counterAxisAlignContent];
    }
    return l;
  }
  async function simplifyGrid(g) {
    if (!g) return void 0;
    const o = { ...ifDefined("pattern", g.pattern ? lower(g.pattern) : void 0) };
    if (typeof g.sectionSize === "number") o.size = round(g.sectionSize);
    if (g.pattern !== "GRID") {
      if (typeof g.gutterSize === "number") o.gutter = round(g.gutterSize);
      if (typeof g.count === "number" && g.count !== Infinity) o.count = g.count;
      if (typeof g.offset === "number") o.offset = round(g.offset);
      if (g.alignment) o.alignment = lower(g.alignment);
    }
    if (g.visible === false) o.visible = false;
    const tokens = await resolveBoundMap(g.boundVariables);
    if (tokens) o.tokens = tokens;
    return o;
  }
  async function simplifyGrids(grids) {
    return (await Promise.all(grids.map(simplifyGrid))).filter((g) => !!g);
  }
  function simplifyTrack(t) {
    const o = { ...ifDefined("type", t.type ? lower(t.type) : void 0) };
    if (typeof t.value === "number") o.value = round(t.value);
    return o;
  }
  var GRID_SELF = { MIN: "start", CENTER: "center", MAX: "end" };
  function layout(node) {
    if (!("children" in node)) return void 0;
    const n = node;
    if (!("layoutMode" in node) || n.layoutMode === "NONE") {
      if ("inferredAutoLayout" in node && n.inferredAutoLayout) {
        const l2 = flexIntent(n.inferredAutoLayout);
        l2.inferred = true;
        return l2;
      }
      if (!("width" in node)) return void 0;
      return { mode: "absolute", width: round(n.width), height: round(n.height) };
    }
    if (n.layoutMode === "GRID") {
      const g = { display: "grid" };
      const pad = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft];
      if (pad.some((p) => p)) g.padding = pad;
      if ("gridColumnCount" in node && typeof n.gridColumnCount === "number") g.columns = n.gridColumnCount;
      if ("gridRowCount" in node && typeof n.gridRowCount === "number") g.rows = n.gridRowCount;
      if ("gridColumnGap" in node && typeof n.gridColumnGap === "number") g.columnGap = n.gridColumnGap;
      if ("gridRowGap" in node && typeof n.gridRowGap === "number") g.rowGap = n.gridRowGap;
      if ("gridColumnSizes" in node && Array.isArray(n.gridColumnSizes) && n.gridColumnSizes.length) g.columnSizes = n.gridColumnSizes.map(simplifyTrack);
      if ("gridRowSizes" in node && Array.isArray(n.gridRowSizes) && n.gridRowSizes.length) g.rowSizes = n.gridRowSizes.map(simplifyTrack);
      if ("gridItemsPositioning" in node && n.gridItemsPositioning && n.gridItemsPositioning !== "MANUAL") g.autoFlow = String(n.gridItemsPositioning).toLowerCase();
      if ("gridAutoTracks" in node && n.gridAutoTracks && n.gridAutoTracks !== "NONE") g.autoTracks = String(n.gridAutoTracks).toLowerCase();
      return g;
    }
    const l = flexIntent(n);
    if ("itemReverseZIndex" in node && n.itemReverseZIndex) l.reverseZ = true;
    return l;
  }

  // src/assets.ts
  var ASSET_DIR = "assets/";
  function contentHash(a) {
    const src = a.text != null ? normalizeSvgText(a.text) : a.base64 != null ? a.base64 : "";
    let h = 2166136261;
    for (let i = 0; i < src.length; i++) {
      h ^= src.charCodeAt(i);
      h = h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return (h >>> 0).toString(16).padStart(8, "0") + "-" + src.length.toString(36);
  }
  function assetSafe(x) {
    return String(x).replace(/[^a-zA-Z0-9-]+/g, "_").replace(/_+/g, "_");
  }
  function baseNameFor(a) {
    if (a.kind === "reference") return safe(a.id.replace(/:ref$/, "")) + "_ref";
    if (a.kind === "fallback") return safe(a.id.replace(/:fallback$/, "")) + "_fallback";
    if (a.kind === "source") return safe(a.id);
    const last3 = String(a.name || "").split("/").pop() || "";
    const cleaned = assetSafe(last3.trim()).replace(/^[-_]+|[-_]+$/g, "");
    return fitName(cleaned, MAX_ASSET_NAME) || safe(a.id);
  }
  function register(a) {
    const fmt = safe(a.format);
    const dedupable = a.kind !== "reference";
    const hash = contentHash(a);
    const r = run();
    const { byContent, byName: byName2 } = r.assetFiles;
    const contentKey = hash + "." + fmt + (a.kind === "fallback" ? ":fallback" : "");
    if (dedupable) {
      const hit = byContent.get(contentKey);
      if (hit) {
        (hit.asset.from || (hit.asset.from = [hit.asset.id])).push(a.id);
        return ASSET_DIR + hit.file;
      }
    }
    const base2 = baseNameFor(a);
    let file = base2 + "." + fmt;
    const key = file.toLowerCase();
    const taken = byName2.get(key);
    if (taken !== void 0 && taken !== hash) {
      const [head = ""] = hash.split("-");
      file = base2 + "-" + head.slice(0, 6) + "." + fmt;
    }
    byName2.set(file.toLowerCase(), hash);
    const asset = { ...a, file, hash };
    r.assets.push(asset);
    if (dedupable) byContent.set(contentKey, { file, asset });
    return ASSET_DIR + file;
  }
  function imageFormat(b) {
    if (b.length >= 8 && b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) return "png";
    if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255) return "jpg";
    if (b.length >= 12 && b[0] === 82 && b[1] === 73 && b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80) return "webp";
    if (b.length >= 6 && b[0] === 71 && b[1] === 73 && b[2] === 70) return "gif";
    return "bin";
  }
  function collectSourceImage(hash) {
    if (!hash) return Promise.resolve(void 0);
    const sizes = run().imageSizes;
    let p = sizes.get(hash);
    if (!p) {
      p = readSourceImage(hash);
      sizes.set(hash, p);
    }
    return p;
  }
  async function readSourceImage(hash) {
    let size2;
    try {
      const img = figma.getImageByHash(hash);
      if (img) {
        const s = await img.getSizeAsync();
        if (s && typeof s.width === "number") size2 = { w: s.width, h: s.height };
        if (run().sourceBytes) {
          try {
            const bytes = await img.getBytesAsync();
            if (bytes && bytes.length) register({ id: "img:" + hash, name: hash, format: imageFormat(bytes), base64: toBase64(bytes), kind: "source" });
          } catch (e) {
          }
        }
      }
    } catch (e) {
      run().warn("source image unavailable for hash " + hash + " (" + errMsg(e) + ")");
    }
    return size2;
  }
  var VECTOR_TYPES = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "POLYGON", "ELLIPSE"]);
  var ICON_CONTAINER_TYPES = /* @__PURE__ */ new Set(["FRAME", "INSTANCE", "GROUP", "COMPONENT"]);
  function paints(v) {
    return Array.isArray(v) ? v : null;
  }
  function hasVisiblePaint(node, fills) {
    if (fills && fills.some((p) => p.visible !== false)) return true;
    const s = paints("strokes" in node ? node.strokes : void 0);
    return !!s && s.some((p) => p.visible !== false);
  }
  function hasArea(node) {
    if (!("width" in node) || typeof node.width !== "number" || typeof node.height !== "number") return true;
    return node.width > 0 && node.height > 0;
  }
  function paintsNothing(node, isVector, fills) {
    return !hasArea(node) || isVector && !hasVisiblePaint(node, fills);
  }
  function geometryOf(node) {
    const ds = (g) => g ? g.map((p) => p && p.data).filter((d) => typeof d === "string" && !!d) : [];
    const fills = ds("fillGeometry" in node ? node.fillGeometry : void 0);
    const strokes = ds("strokeGeometry" in node ? node.strokeGeometry : void 0);
    if (!fills.length && !strokes.length) return void 0;
    const out = {};
    if (fills.length) out.fills = fills;
    if (strokes.length) out.strokes = strokes;
    if ("width" in node && typeof node.width === "number") {
      out.w = round(node.width);
      out.h = round(node.height);
    }
    return out;
  }
  async function collectAsset(node, hidden2, policy) {
    const r = run();
    const stats = r.stats;
    const isVector = VECTOR_TYPES.has(node.type);
    const rawFills = "fills" in node ? node.fills : void 0;
    const fills = Array.isArray(rawFills) ? rawFills : null;
    const kids2 = "children" in node && Array.isArray(node.children) ? node.children : null;
    const hasImage = !!fills && fills.some((f) => f.type === "IMAGE" && f.visible !== false) && !(kids2 && kids2.length > 0);
    let iconLike = false;
    if (ICON_CONTAINER_TYPES.has(node.type) && node.name && /icon|logo|illustration|avatar/i.test(node.name) && "width" in node && "findOne" in node && Math.max(node.width, node.height) <= 96) {
      try {
        iconLike = !node.findOne((x) => x.type === "TEXT");
      } catch (e) {
        iconLike = false;
      }
    }
    if (!iconLike && ICON_CONTAINER_TYPES.has(node.type) && node.isAsset === true && "findOne" in node) {
      try {
        iconLike = !node.findOne((x) => x.type === "TEXT");
      } catch (e) {
        iconLike = false;
      }
    }
    if ((policy === "none" || r.reads.skipAssets) && (isVector || iconLike || hasImage)) {
      if (policy !== "none") stats.assetsSkipped++;
      return { skipped: true };
    }
    if (hidden2 && (isVector || iconLike || hasImage)) {
      if ((isVector || iconLike) && paintsNothing(node, isVector, fills)) {
        stats.assetsSkippedInvisible++;
        return void 0;
      }
      stats.assetsHidden++;
      return { skipped: "hidden" };
    }
    if (isVector || iconLike || hasImage) {
      checkCancelled();
      progress("assets", { nodes: stats.nodes, assets: r.assets.length });
    }
    if (isVector || iconLike) {
      if (paintsNothing(node, isVector, fills)) {
        stats.assetsSkippedInvisible++;
        return void 0;
      }
      let svg = null;
      let reason = "empty/invalid SVG";
      try {
        if ("exportAsync" in node) svg = await node.exportAsync({ format: "SVG_STRING" });
      } catch (e) {
        reason = errMsg(e);
      }
      if (svg && svg.indexOf("<svg") !== -1) {
        return { path: register({ id: node.id, name: node.name, format: "svg", text: svg }) };
      }
      const geo = isVector ? geometryOf(node) : void 0;
      if (geo) {
        stats.assetsGeometry++;
        return { geometry: geo };
      }
      stats.assetsFailed++;
      r.warnKind("asset export failed (no geometry to fall back on)", node.name + " (" + node.id + "): " + reason);
      return void 0;
    }
    try {
      if (hasImage && "exportAsync" in node) {
        const bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: 2 }, useAbsoluteBounds: true });
        if (!bytes || !bytes.length) {
          stats.assetsFailed++;
          r.warnKind("image asset export empty", node.name + " (" + node.id + ")");
          return void 0;
        }
        return { path: register({ id: node.id, name: node.name, format: "png", base64: toBase64(bytes) }) };
      }
    } catch (e) {
      stats.assetsFailed++;
      r.warnKind("image asset export failed", node.name + " (" + node.id + "): " + errMsg(e));
    }
    return void 0;
  }
  function referenceScale(node, opts) {
    if (opts && typeof opts.scale === "number" && opts.scale > 0) return opts.scale;
    const w = "width" in node ? node.width || 0 : 0;
    const h = "height" in node ? node.height || 0 : 0;
    return Math.min(2, 2048 / (Math.max(w, h) || 1));
  }
  async function collectReference(node, opts) {
    if (!node || !("exportAsync" in node) || !("width" in node)) return void 0;
    try {
      const value = referenceScale(node, opts);
      const bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value } });
      if (!bytes || !bytes.length) {
        run().warn("reference screenshot empty: " + node.name);
        return void 0;
      }
      return register({ id: node.id + ":ref", name: node.name + " (reference)", format: "png", base64: toBase64(bytes), kind: "reference" });
    } catch (e) {
      run().warn("reference screenshot failed: " + node.name + " (" + errMsg(e) + ")");
      return void 0;
    }
  }
  async function collectFallback(node) {
    if (!("exportAsync" in node)) return void 0;
    checkCancelled();
    const r = run();
    progress("assets", { nodes: r.stats.nodes, assets: r.assets.length });
    try {
      const bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: 2 } });
      if (!bytes || !bytes.length) {
        r.warnKind("fallback render empty", node.name + " (" + node.id + ")");
        return void 0;
      }
      return register({ id: node.id + ":fallback", name: node.name, format: "png", base64: toBase64(bytes), kind: "fallback" });
    } catch (e) {
      r.warnKind("fallback render failed", node.name + " (" + node.id + "): " + errMsg(e));
      return void 0;
    }
  }
  async function devResources(node) {
    if (!node) return void 0;
    try {
      const rs = await node.getDevResourcesAsync({ includeChildren: true });
      if (!Array.isArray(rs) || !rs.length) return void 0;
      return rs.map((r) => {
        const o = { name: r.name, url: r.url };
        if (r.nodeId) o.nodeId = r.nodeId;
        if (r.inheritedNodeId) o.inheritedNodeId = r.inheritedNodeId;
        return o;
      });
    } catch (e) {
      run().warn("dev resources unavailable for '" + node.name + "' (" + errMsg(e) + ")");
      return void 0;
    }
  }

  // src/paint.ts
  var FILTER_KEYS = ["exposure", "contrast", "saturation", "temperature", "tint", "highlights", "shadows"];
  function imageFilters(f) {
    if (!f.filters || typeof f.filters !== "object") return void 0;
    const src = f.filters;
    const out = {};
    for (const k of FILTER_KEYS) {
      const v = src[k];
      if (typeof v === "number" && v) out[k] = round(v);
    }
    return nonEmpty(out);
  }
  function paintExtras(f, o) {
    if (f.blendMode && f.blendMode !== "NORMAL") o.blend = f.blendMode.toLowerCase();
    if (typeof f.opacity === "number" && f.opacity < 1) o.opacity = round(f.opacity);
    return o;
  }
  function mediaPaint(f, type, hash, transform) {
    const o = paintExtras(f, { type, ...ifDefined("scaleMode", f.scaleMode ? lower(f.scaleMode) : void 0) });
    if (hash) o.hash = hash;
    if (f.scaleMode === "TILE" && typeof f.scalingFactor === "number") o.scale = f.scalingFactor;
    if (typeof f.rotation === "number" && f.rotation) o.rotation = f.rotation;
    if (Array.isArray(transform)) o.transform = transform;
    const flt = imageFilters(f);
    if (flt) o.filters = flt;
    return o;
  }
  async function shaderColor(c, tokenKey, tokens) {
    if (isVariableAlias(c)) {
      const name = await resolveVar(c);
      if (name) tokens[tokenKey] = name;
      return void 0;
    }
    return rgbaToHex(c);
  }
  async function shaderValue(v, defId, tokens) {
    if (typeof v === "boolean" || typeof v === "string") return v;
    if (typeof v === "number") return round(v);
    if (v == null || typeof v !== "object") return void 0;
    if (isVariableAlias(v)) {
      const name = await resolveVar(v);
      if (name) tokens[defId] = name;
      return void 0;
    }
    if ("stops" in v) {
      const stops = await Promise.all(v.stops.map(async (s, i) => {
        const color = await shaderColor(s.color, `${defId}.stops.${i}.color`, tokens);
        return color === void 0 ? { pos: round(s.position) } : { pos: round(s.position), color };
      }));
      return { stops };
    }
    if ("color" in v) {
      const color = await shaderColor(v.color, `${defId}.color`, tokens);
      return color === void 0 ? xy(v) : { ...xy(v), color };
    }
    if ("radius" in v) {
      return "angle" in v ? { ...xy(v), radius: round(v.radius), angle: round(v.angle) } : { ...xy(v), radius: round(v.radius) };
    }
    if ("x2" in v) return { ...xy(v), x2: round(v.x2), y2: round(v.y2) };
    if ("x" in v) return xy(v);
    if ("r" in v && "g" in v && "b" in v) return { color: rgbaToHex(v) };
    return void 0;
  }
  async function shaderDefs(meta) {
    if (!meta || typeof meta !== "object") return void 0;
    const out = {};
    for (const [defId, d] of Object.entries(meta)) {
      if (!d || typeof d.name !== "string" || typeof d.type !== "string") continue;
      const def = { name: d.name, type: lower(d.type) };
      if (d.defaultValue != null) {
        const dt = {};
        const dv = await shaderValue(d.defaultValue, "default", dt);
        if (dv !== void 0) def.default = dv;
        putNonEmpty(def, "tokens", dt);
      }
      if (typeof d.description === "string" && d.description) def.description = d.description;
      out[defId] = def;
    }
    return out;
  }
  async function putShaderProperties(o, props, meta) {
    const out = {};
    const tokens = {};
    if (props && typeof props === "object") {
      for (const [defId, pv] of Object.entries(props)) {
        const v = await shaderValue(pv, defId, tokens);
        if (v !== void 0) out[defId] = v;
      }
    }
    putNonEmpty(o, "properties", out);
    putNonEmpty(o, "propertyDefs", await shaderDefs(meta));
    putNonEmpty(o, "tokens", tokens);
  }
  async function simplifyFills(fills) {
    if (!fills || fills === figma.mixed || !Array.isArray(fills)) return void 0;
    const vis = fills.filter((f) => f.visible !== false);
    const out = await Promise.all(
      vis.map(async (f) => {
        let o;
        if (f.type === "SOLID") {
          o = { type: "solid", color: solidHex(f) };
          if (f.blendMode && f.blendMode !== "NORMAL") o.blend = f.blendMode.toLowerCase();
        } else if (f.type.startsWith("GRADIENT")) {
          const g = f;
          const gp = paintExtras(g, { type: "gradient", kind: g.type });
          if (isList(g.gradientStops)) {
            gp.stops = await Promise.all(
              g.gradientStops.map(async (s) => {
                const stop = { pos: round(s.position), color: rgbaToHex(s.color) };
                const bv = await resolveBoundMap(s.boundVariables);
                if (bv) stop.tokens = bv;
                return stop;
              })
            );
          }
          if (Array.isArray(g.gradientTransform)) gp.transform = g.gradientTransform;
          o = gp;
        } else if (f.type === "IMAGE") {
          const mp = mediaPaint(f, "image", f.imageHash, f.imageTransform);
          const size2 = await collectSourceImage(f.imageHash);
          if (size2) mp.intrinsicSize = size2;
          o = mp;
        } else if (f.type === "VIDEO") {
          o = mediaPaint(f, "video", f.videoHash, f.videoTransform);
        } else if (f.type === "PATTERN") {
          const pp = paintExtras(f, { type: "pattern" });
          if (f.sourceNodeId) pp.sourceNodeId = f.sourceNodeId;
          if (f.tileType) pp.tileType = String(f.tileType).toLowerCase();
          if (typeof f.scalingFactor === "number") pp.scale = f.scalingFactor;
          if (f.spacing) pp.spacing = xy(f.spacing);
          if (f.horizontalAlignment) pp.align = String(f.horizontalAlignment).toLowerCase();
          o = pp;
        } else if (f.type === "SHADER") {
          const sp = paintExtras(f, { type: "shader" });
          if (f.id) sp.shaderId = f.id;
          await putShaderProperties(sp, f.properties, f.propertyMetadata);
          o = sp;
        } else {
          const future = f;
          o = paintExtras(future, { type: future.type.toLowerCase() });
        }
        const pbv = f.type === "SOLID" ? await resolveBoundMap(f.boundVariables) : void 0;
        if (pbv) o.tokens = pbv;
        return o;
      })
    );
    return out.length ? out : void 0;
  }
  var SIDE_WEIGHTS = [
    ["strokeTopWeight", "top"],
    ["strokeRightWeight", "right"],
    ["strokeBottomWeight", "bottom"],
    ["strokeLeftWeight", "left"]
  ];
  async function simplifyStrokes(node) {
    if (!("strokes" in node) || !isList(node.strokes)) return void 0;
    const vis = node.strokes.filter((s) => s.visible !== false);
    if (!vis.length) return void 0;
    const out = {};
    const solids = vis.filter((s) => s.type === "SOLID");
    if (solids.length) out.colors = solids.map(solidHex);
    if (vis.some((s) => s.type !== "SOLID")) {
      const paints3 = await simplifyFills(vis);
      if (paints3) out.paints = paints3;
    }
    const strokeNode = node;
    const strokeWeight = strokeNode.strokeWeight;
    if (strokeWeight && strokeWeight !== figma.mixed) {
      out.weight = strokeWeight;
    } else if (strokeWeight === figma.mixed) {
      const sides = {};
      SIDE_WEIGHTS.forEach(([k, s]) => {
        const v = numProp(node, k);
        if (v != null) sides[s] = v;
      });
      putNonEmpty(out, "weights", sides);
    }
    const n = strokeNode;
    if (n.strokeAlign) out.align = lower(n.strokeAlign);
    if (n.dashPattern && n.dashPattern.length) out.dash = [...n.dashPattern];
    if ("strokeCap" in node && n.strokeCap && n.strokeCap !== figma.mixed && n.strokeCap !== "NONE") out.cap = String(n.strokeCap).toLowerCase();
    if ("strokeJoin" in node && n.strokeJoin && n.strokeJoin !== figma.mixed && n.strokeJoin !== "MITER") out.join = String(n.strokeJoin).toLowerCase();
    if ("strokeMiterLimit" in node && typeof n.strokeMiterLimit === "number" && n.strokeMiterLimit !== 4) out.miter = n.strokeMiterLimit;
    const vw = n.variableWidthStrokeProperties;
    if (vw && vw.widthProfile) {
      const variableWidth = { profile: lower(vw.widthProfile) };
      if (vw.widthProfile === "CUSTOM" && isList(vw.variableWidthPoints) && vw.variableWidthPoints.length) {
        variableWidth.points = vw.variableWidthPoints.map((p) => ({ pos: round(p.position), width: round(p.width) }));
      }
      out.variableWidth = variableWidth;
    }
    if ("complexStrokeProperties" in node) {
      const complex = complexStroke(node.complexStrokeProperties);
      if (complex) out.complex = complex;
    }
    return out;
  }
  function complexStroke(c) {
    if (!c || typeof c !== "object") return void 0;
    if (c.type === "DYNAMIC") return { type: "dynamic", frequency: round(c.frequency), wiggle: round(c.wiggle), smoothen: round(c.smoothen) };
    if (c.type !== "BRUSH") return void 0;
    if (c.brushType === "STRETCH") return { type: "brush", brushType: "stretch", brushName: lower(c.brushName), direction: lower(c.direction) };
    return {
      type: "brush",
      brushType: "scatter",
      brushName: lower(c.brushName),
      gap: round(c.gap),
      wiggle: round(c.wiggle),
      sizeJitter: round(c.sizeJitter),
      angularJitter: round(c.angularJitter),
      rotation: round(c.rotation)
    };
  }

  // src/effects.ts
  var GLASS_FIELDS = ["lightIntensity", "lightAngle", "refraction", "depth", "dispersion", "radius"];
  function effectBody(e) {
    if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
      const o = { type: lower(e.type) };
      if (e.color) o.color = rgbaToHex(e.color);
      if (e.offset) o.offset = xy(e.offset);
      if (typeof e.radius === "number") o.radius = round(e.radius);
      if (typeof e.spread === "number" && e.spread) o.spread = round(e.spread);
      if (e.blendMode && e.blendMode !== "NORMAL") o.blendMode = e.blendMode.toLowerCase();
      if (e.type === "DROP_SHADOW" && e.showShadowBehindNode) o.behindNode = true;
      return o;
    }
    if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") {
      const o = { type: lower(e.type) };
      if (typeof e.radius === "number") o.radius = round(e.radius);
      if (e.blurType && e.blurType !== "NORMAL") o.blurType = lower(e.blurType);
      const be = e;
      putXY(o, "startOffset", be.startOffset);
      putXY(o, "endOffset", be.endOffset);
      if (typeof be.startRadius === "number") o.startRadius = round(be.startRadius);
      return o;
    }
    if (e.type === "NOISE") {
      const o = { type: "noise" };
      if (e.noiseType) o.noiseType = String(e.noiseType).toLowerCase();
      if (e.color) o.color = rgbaToHex(e.color);
      if (typeof e.density === "number") o.density = round(e.density);
      if (typeof e.noiseSize === "number") o.noiseSize = round(e.noiseSize);
      putXY(o, "noiseSizeVector", e.noiseSizeVector);
      if (e.noiseType === "DUOTONE" && e.secondaryColor) o.secondaryColor = rgbaToHex(e.secondaryColor);
      if (e.noiseType === "MULTITONE" && typeof e.opacity === "number") o.opacity = round(e.opacity);
      if (e.blendMode && e.blendMode !== "NORMAL") o.blendMode = e.blendMode.toLowerCase();
      return o;
    }
    if (e.type === "GLASS") {
      const o = { type: "glass" };
      for (const k of GLASS_FIELDS) {
        const v = e[k];
        if (typeof v === "number") o[k] = round(v);
      }
      return o;
    }
    if (e.type === "TEXTURE") {
      const o = { type: "texture" };
      if (typeof e.noiseSize === "number") o.noiseSize = round(e.noiseSize);
      putXY(o, "noiseSizeVector", e.noiseSizeVector);
      if (typeof e.radius === "number") o.radius = round(e.radius);
      if (typeof e.clipToShape === "boolean") o.clipToShape = e.clipToShape;
      return o;
    }
    if (e.type === "SHADER") {
      const o = { type: "shader" };
      if (e.id) o.shaderId = e.id;
      return o;
    }
    const future = e;
    return { type: future.type.toLowerCase() };
  }
  async function simplifyEffects(effects) {
    if (!isList(effects)) return void 0;
    const vis = effects.filter((e) => e.visible !== false);
    const out = await Promise.all(
      vis.map(async (e) => {
        const o = effectBody(e);
        if (e.type === "SHADER" && o.type === "shader") await putShaderProperties(o, e.properties, e.propertyMetadata);
        const bv = await resolveBoundMap("boundVariables" in e ? e.boundVariables : void 0);
        if (bv) o.tokens = o.tokens ? { ...o.tokens, ...bv } : bv;
        return o;
      })
    );
    return out.length ? out : void 0;
  }

  // src/node-visuals.ts
  async function nodePaints(node) {
    const [fills, strokes, effects] = await Promise.all([
      simplifyFills("fills" in node ? node.fills : void 0),
      simplifyStrokes(node),
      simplifyEffects("effects" in node ? node.effects : void 0)
    ]);
    const out = {};
    if (fills) out.fills = fills;
    if (strokes) out.strokes = strokes;
    if (effects) out.effects = effects;
    return out;
  }
  var CORNER_KEYS = [
    ["topLeftRadius", "tl"],
    ["topRightRadius", "tr"],
    ["bottomRightRadius", "br"],
    ["bottomLeftRadius", "bl"]
  ];
  var RADIUS_SENTINEL = 1e4;
  function radiusOut(raw, size2, flag) {
    if (raw < RADIUS_SENTINEL) return round(raw);
    flag.full = true;
    const w = size2 && typeof size2.w === "number" ? size2.w : void 0;
    const h = size2 && typeof size2.h === "number" ? size2.h : void 0;
    if (w === void 0 && h === void 0) return round(raw);
    return round(Math.min(w === void 0 ? Infinity : w, h === void 0 ? Infinity : h) / 2);
  }
  function nodeCorners(node, size2) {
    const out = {};
    if (!("cornerRadius" in node)) return out;
    const flag = {};
    let radius;
    if (node.cornerRadius !== figma.mixed && node.cornerRadius) radius = radiusOut(node.cornerRadius, size2, flag);
    else if (node.cornerRadius === figma.mixed) {
      const corners = {};
      for (const [k, s] of CORNER_KEYS) {
        const v = numProp(node, k);
        if (k in node && typeof v === "number" && v) corners[s] = radiusOut(v, size2, flag);
      }
      radius = nonEmpty(corners);
    }
    if (flag.full) out.radiusFull = true;
    if (radius !== void 0) out.radius = radius;
    return out;
  }
  function nodeOpacity(node) {
    return "opacity" in node && typeof node.opacity === "number" && node.opacity < 1 ? round(node.opacity) : void 0;
  }
  function nodeBlendMode(node) {
    return "blendMode" in node && node.blendMode && node.blendMode !== "NORMAL" && node.blendMode !== "PASS_THROUGH" ? String(node.blendMode).toLowerCase() : void 0;
  }
  async function nodeVisuals(node, size2) {
    const out = { ...await nodePaints(node), ...nodeCorners(node, size2) };
    const opacity = nodeOpacity(node);
    if (opacity !== void 0) out.opacity = opacity;
    const blendMode = nodeBlendMode(node);
    if (blendMode) out.blendMode = blendMode;
    return nonEmpty(out);
  }

  // src/text.ts
  var lenUnit = (v) => ({ value: round(v.value), unit: v.unit === "PERCENT" ? "percent" : "px" });
  function lineH(v) {
    if (!v || v === figma.mixed) return void 0;
    if (v.unit === "AUTO") return { unit: "auto" };
    return lenUnit(v);
  }
  function letterS(v) {
    if (!v || v === figma.mixed || !v.value) return void 0;
    return lenUnit(v);
  }
  function decoLen(v) {
    if (!v || v === figma.mixed || v.unit === "AUTO" || typeof v.value !== "number") return void 0;
    return lenUnit(v);
  }
  function fontObj(src) {
    const f = {};
    f.size = src.fontSize !== figma.mixed ? src.fontSize : "mixed";
    if (src.fontName && src.fontName !== figma.mixed) {
      f.family = src.fontName.family;
      f.weight = src.fontName.style;
      const vs = src.fontName.variationSettings;
      if (vs && Object.keys(vs).length) f.variationSettings = { ...vs };
    }
    if (typeof src.fontWeight === "number") f.weightValue = src.fontWeight;
    if (src.fontStyle === "ITALIC") f.fontStyle = "italic";
    const lh = lineH(src.lineHeight);
    if (lh) f.lineHeight = lh;
    const ls = letterS(src.letterSpacing);
    if (ls) f.letterSpacing = ls;
    if (src.textCase && src.textCase !== figma.mixed && src.textCase !== "ORIGINAL") f.case = lower(src.textCase);
    if (src.textDecoration && src.textDecoration !== figma.mixed && src.textDecoration !== "NONE") f.decoration = lower(src.textDecoration);
    if (f.decoration) {
      if (src.textDecorationStyle && src.textDecorationStyle !== figma.mixed && src.textDecorationStyle !== "SOLID") f.decorationStyle = String(src.textDecorationStyle).toLowerCase();
      const tdc = src.textDecorationColor && src.textDecorationColor !== figma.mixed ? src.textDecorationColor.value : void 0;
      const dc = solidFromFills(tdc && tdc !== "AUTO" ? [tdc] : void 0);
      if (dc) f.decorationColor = dc;
      const th = decoLen(src.textDecorationThickness);
      if (th) f.decorationThickness = th;
      const off = decoLen(src.textDecorationOffset);
      if (off) f.decorationOffset = off;
      if (src.textDecorationSkipInk === false) f.decorationSkipInk = false;
    }
    const feats = src.openTypeFeatures;
    if (feats && feats !== figma.mixed) {
      const tags = Object.keys(feats);
      const on = tags.filter((k) => feats[k]);
      const off = tags.filter((k) => !feats[k]);
      if (on.length) f.openType = on;
      if (off.length) f.openTypeOff = off;
    }
    const color = solidFromFills(src.fills);
    if (color) f.color = color;
    return f;
  }
  var TEXT_SEG_FIELDS = [
    "fontName",
    "fontSize",
    "fontWeight",
    "lineHeight",
    "letterSpacing",
    "textCase",
    "textDecoration",
    "textDecorationStyle",
    "textDecorationColor",
    "textDecorationThickness",
    "textDecorationOffset",
    "textDecorationSkipInk",
    "fills",
    "hyperlink",
    "listOptions",
    "indentation",
    "listSpacing",
    "openTypeFeatures",
    "textStyleId",
    "fillStyleId",
    "boundVariables",
    "textWrapStyle",
    "fontStyle",
    "paragraphIndent",
    "paragraphSpacing",
    "textStyleOverrides"
  ];
  function overrideName(o) {
    if (typeof o === "string") return o;
    if (o !== null && typeof o === "object" && "type" in o && typeof o.type === "string") return o.type;
    return void 0;
  }
  function styleOverrides(s) {
    const ov = s.textStyleOverrides;
    if (!s.textStyleId || !Array.isArray(ov) || !ov.length) return void 0;
    const names = [];
    for (const o of ov) {
      const n = overrideName(o);
      if (n !== void 0) names.push(n.toLowerCase());
    }
    return names.length ? names : void 0;
  }
  function inlineExtras(src, out) {
    const hl = src.hyperlink;
    if (hl && hl !== figma.mixed && hl.value) {
      if (hl.type === "NODE") out.linkNode = hl.value;
      else out.href = hl.value;
    }
    const lo = src.listOptions;
    if (lo && lo !== figma.mixed && lo.type && lo.type !== "NONE") out.list = lo.type.toLowerCase();
    if (typeof src.indentation === "number" && src.indentation) out.indent = src.indentation;
  }
  async function serializeText(node) {
    const out = { text: node.characters };
    let segs;
    try {
      segs = node.getStyledTextSegments(TEXT_SEG_FIELDS);
    } catch (e) {
      segs = void 0;
    }
    let font;
    const s0 = segs && segs[0];
    if (segs && segs.length > 1 && s0) {
      const wrapMixed = "textWrapStyle" in node && node.textWrapStyle === figma.mixed;
      const spacingMixed = "paragraphSpacing" in node && node.paragraphSpacing === figma.mixed;
      const indentMixed = "paragraphIndent" in node && node.paragraphIndent === figma.mixed;
      out.runs = await Promise.all(
        segs.map(async (s) => {
          const r = { text: s.characters, font: fontObj(s) };
          inlineExtras(s, r);
          const [ts, fs, bv] = await Promise.all([styleName(s.textStyleId), styleName(s.fillStyleId), resolveBoundMap(s.boundVariables)]);
          if (ts) r.textStyle = ts;
          if (fs) r.fillStyle = fs;
          if (bv) r.tokens = bv;
          if (wrapMixed && typeof s.textWrapStyle === "string" && s.textWrapStyle !== "AUTO") r.textWrap = lower(s.textWrapStyle);
          if (spacingMixed && typeof s.paragraphSpacing === "number" && s.paragraphSpacing) r.paragraphSpacing = s.paragraphSpacing;
          if (indentMixed && typeof s.paragraphIndent === "number" && s.paragraphIndent) r.paragraphIndent = s.paragraphIndent;
          const ov = styleOverrides(s);
          if (ov) r.textStyleOverrides = ov;
          return r;
        })
      );
      font = out.font = fontObj(s0);
    } else {
      font = out.font = fontObj(s0 ? s0 : node);
      const bv = await resolveBoundMap(s0 ? s0.boundVariables : void 0);
      if (bv) out.textTokens = bv;
      inlineExtras(s0 || node, out);
      const ov = s0 ? styleOverrides(s0) : void 0;
      if (ov) out.textStyleOverrides = ov;
    }
    if ("textAlignHorizontal" in node && node.textAlignHorizontal) font.align = lower(node.textAlignHorizontal);
    if ("paragraphSpacing" in node && typeof node.paragraphSpacing === "number" && node.paragraphSpacing) font.paragraphSpacing = node.paragraphSpacing;
    if ("paragraphIndent" in node && typeof node.paragraphIndent === "number" && node.paragraphIndent) font.paragraphIndent = node.paragraphIndent;
    if ("listSpacing" in node && typeof node.listSpacing === "number" && node.listSpacing) font.listSpacing = node.listSpacing;
    if ("leadingTrim" in node && node.leadingTrim && node.leadingTrim !== figma.mixed && node.leadingTrim !== "NONE") font.leadingTrim = node.leadingTrim.toLowerCase();
    if ("textAlignVertical" in node && node.textAlignVertical && node.textAlignVertical !== "TOP") font.valign = lower(node.textAlignVertical);
    if ("textWrapStyle" in node) {
      const tw = node.textWrapStyle;
      if (typeof tw === "string" && tw !== "AUTO") font.textWrap = lower(tw);
    }
    if ("hangingList" in node && node.hangingList === true) font.hangingList = true;
    if ("hangingPunctuation" in node && node.hangingPunctuation === true) font.hangingPunctuation = true;
    if ("type" in node && node.type === "TEXT") {
      if (node.textAutoResize && node.textAutoResize !== "NONE") out.autoResize = lower(node.textAutoResize);
      if (node.textTruncation === "ENDING") out.truncate = true;
      if (typeof node.maxLines === "number" && node.maxLines) out.maxLines = node.maxLines;
    }
    if (node.hasMissingFont === true) {
      out.missingFont = true;
      const name = "name" in node ? node.name : void 0;
      const id = "id" in node ? node.id : void 0;
      run().warnKind("missing font \u2014 Figma is substituting a fallback; the recorded family may differ from the render", name + " (" + id + ")");
    }
    if ("width" in node && node.width === 0) {
      const name = "name" in node ? node.name : void 0;
      const id = "id" in node ? node.id : void 0;
      run().warnKind("zero-width text node (possible collapsed thread)", name + " (" + id + ")");
    }
    return out;
  }

  // src/prototype.ts
  function simplifyTransition(tr) {
    const t = { ...ifDefined("type", tr.type ? tr.type.toLowerCase() : void 0) };
    if ("direction" in tr) {
      t.direction = tr.direction.toLowerCase();
      t.matchLayers = tr.matchLayers;
    }
    t.duration = tr.duration;
    const ez = tr.easing;
    if (ez && ez.type) {
      t.easing = ez.type.toLowerCase();
      Object.assign(t, easingCurve(ez));
    }
    return t;
  }
  async function simplifyVariableData(vd) {
    if (!vd || typeof vd !== "object") return vd;
    const v = "value" in vd ? vd.value : vd;
    if (isVariableAlias(v)) {
      return { token: await run().varName(v.id) || v.id };
    }
    return v;
  }
  var isAction = (a) => !!a;
  async function serializeAction(a) {
    if (!a) return null;
    const ao = { type: (a.type || "").toLowerCase() };
    if (a.type === "URL") {
      ao.url = a.url;
      if (a.openInNewTab === true) ao.openInNewTab = true;
    } else if (a.type === "UPDATE_MEDIA_RUNTIME") {
      if (a.destinationId) {
        ao.destinationId = a.destinationId;
        const dn = await run().nodeName(a.destinationId);
        if (dn) ao.destination = dn;
      }
      ao.mediaAction = String(a.mediaAction).toLowerCase();
      if (a.mediaAction === "SKIP_FORWARD" || a.mediaAction === "SKIP_BACKWARD") ao.amountToSkip = a.amountToSkip;
      if (a.mediaAction === "SKIP_TO") ao.newTimestamp = a.newTimestamp;
    } else if (a.type === "SET_VARIABLE") {
      if (a.variableId) ao.variable = await run().varName(a.variableId) || a.variableId;
      if (a.variableValue != null) ao.value = await simplifyVariableData(a.variableValue);
    } else if (a.type === "SET_VARIABLE_MODE") {
      if (a.variableCollectionId) {
        const c = await run().collection(a.variableCollectionId);
        ao.collection = c ? c.name : a.variableCollectionId;
        if (a.variableModeId) {
          const m = c && Array.isArray(c.modes) ? c.modes.find((x) => x.modeId === a.variableModeId) : null;
          ao.mode = m ? m.name : a.variableModeId;
        }
      }
    } else if (a.type === "CONDITIONAL") {
      ao.conditionalBlocks = await Promise.all(
        a.conditionalBlocks.map(async (blk) => {
          const b = {};
          if (blk.condition) b.condition = await simplifyVariableData(blk.condition);
          if (Array.isArray(blk.actions)) b.actions = (await Promise.all(blk.actions.map(serializeAction))).filter(isAction);
          return b;
        })
      );
    } else if (a.type === "NODE") {
      if (a.destinationId) {
        ao.destinationId = a.destinationId;
        const dn = await run().nodeName(a.destinationId);
        if (dn) ao.destination = dn;
      }
      if (a.navigation) ao.navigation = a.navigation.toLowerCase();
      if (a.preserveScrollPosition === true) ao.preserveScroll = true;
      if (a.resetScrollPosition === true) ao.resetScroll = true;
      if (a.resetVideoPosition === true) ao.resetVideo = true;
      if (a.resetInteractiveComponents === true) ao.resetInteractive = true;
      if (a.overlayRelativePosition) ao.overlayOffset = xy(a.overlayRelativePosition);
      if (a.transition) ao.transition = simplifyTransition(a.transition);
    }
    return ao;
  }
  async function simplifyReactions(node) {
    if (!("reactions" in node)) return void 0;
    const reactions = node.reactions;
    if (!isList(reactions) || !reactions.length) return void 0;
    const out = [];
    for (const r of reactions) {
      const o = {};
      if (r.trigger) {
        const tg = r.trigger;
        o.trigger = tg.type ? tg.type.toLowerCase() : "unknown";
        if (tg.type === "AFTER_TIMEOUT") o.timeout = tg.timeout;
        if (tg.type === "MOUSE_UP" || tg.type === "MOUSE_DOWN" || tg.type === "MOUSE_ENTER" || tg.type === "MOUSE_LEAVE") o.delay = tg.delay;
        if (tg.type === "ON_KEY_DOWN") {
          if (tg.keyCodes.length) o.keyCodes = [...tg.keyCodes];
          o.device = String(tg.device).toLowerCase();
        }
        if (tg.type === "ON_MEDIA_HIT") o.mediaHitTime = tg.mediaHitTime;
      }
      const actions = isList(r.actions) ? r.actions : r.action ? [r.action] : [];
      const acts = (await Promise.all(actions.map(serializeAction))).filter(isAction);
      if (acts.length) o.actions = acts;
      if (o.trigger || o.actions) out.push(o);
    }
    return out.length ? out : void 0;
  }

  // ../bridge/src/fallback-risk.ts
  var ORDER = ["noise", "glass", "texture", "shader", "progressive-blur", "diamond-gradient", "linear-burn", "linear-dodge", "text-path"];
  function blendRisk(mode, add) {
    if (mode === "linear_burn") add("linear-burn");
    else if (mode === "linear_dodge") add("linear-dodge");
  }
  function paintRisks(paints3, add) {
    if (!paints3) return;
    for (const p of paints3) {
      if (!p) continue;
      if (p.type === "shader") add("shader");
      if (p.type === "gradient" && p.kind === "GRADIENT_DIAMOND") add("diamond-gradient");
      blendRisk(p.blend, add);
    }
  }
  function effectRisks(effects, add) {
    if (!effects) return;
    for (const e of effects) {
      if (!e) continue;
      switch (e.type) {
        case "noise":
          add("noise");
          blendRisk(e.blendMode, add);
          break;
        case "glass":
          add("glass");
          break;
        case "texture":
          add("texture");
          break;
        case "shader":
          add("shader");
          break;
        case "layer_blur":
        case "background_blur":
          if (e.blurType === "progressive") add("progressive-blur");
          break;
        case "drop_shadow":
        case "inner_shadow":
          blendRisk(e.blendMode, add);
          break;
        default:
          break;
      }
    }
  }
  function fallbackRisks(node, solidStrokeBlends2) {
    const found = /* @__PURE__ */ new Set();
    const add = (r) => {
      found.add(r);
    };
    paintRisks(node.fills, add);
    if (node.strokes) paintRisks(node.strokes.paints, add);
    if (solidStrokeBlends2) for (const b of solidStrokeBlends2) blendRisk(b, add);
    effectRisks(node.effects, add);
    blendRisk(node.blendMode, add);
    if (node.type === "TEXT_PATH") add("text-path");
    return ORDER.filter((r) => found.has(r));
  }

  // src/fallback-scan.ts
  var blendOf = (m) => m && m !== "NORMAL" && m !== "PASS_THROUGH" ? m.toLowerCase() : void 0;
  function paintOf(p) {
    const blend = blendOf(p.blendMode);
    const base2 = blend ? { blend } : {};
    if (p.type === "SOLID") return { type: "solid", color: "", ...base2 };
    if (p.type === "SHADER") return { type: "shader", ...base2 };
    if (p.type === "GRADIENT_LINEAR" || p.type === "GRADIENT_RADIAL" || p.type === "GRADIENT_ANGULAR" || p.type === "GRADIENT_DIAMOND") return { type: "gradient", kind: p.type, ...base2 };
    if (p.type === "IMAGE" || p.type === "VIDEO") return { type: p.type === "IMAGE" ? "image" : "video", ...base2 };
    if (p.type === "PATTERN") return { type: "pattern", ...base2 };
    return null;
  }
  function paintsOf(v) {
    if (!isList(v)) return [];
    const out = [];
    for (const p of v) {
      if (!p || p.visible === false) continue;
      const ir = paintOf(p);
      if (ir) out.push(ir);
    }
    return out;
  }
  function effectsOf(v) {
    if (!isList(v)) return [];
    const out = [];
    for (const e of v) {
      if (!e || e.visible === false) continue;
      if (e.type === "NOISE") {
        const b = blendOf(e.blendMode);
        out.push(b ? { type: "noise", blendMode: b } : { type: "noise" });
      } else if (e.type === "GLASS") out.push({ type: "glass" });
      else if (e.type === "TEXTURE") out.push({ type: "texture" });
      else if (e.type === "SHADER") out.push({ type: "shader" });
      else if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") out.push(e.blurType === "PROGRESSIVE" ? { type: "layer_blur", blurType: "progressive" } : { type: "layer_blur" });
      else if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
        const b = blendOf(e.blendMode);
        out.push(b ? { type: "drop_shadow", blendMode: b } : { type: "drop_shadow" });
      }
    }
    return out;
  }
  function mixedTextPaints(node) {
    if (node.type !== "TEXT" && node.type !== "TEXT_PATH" || node.fills !== figma.mixed) return [];
    const out = [];
    try {
      for (const seg of node.getStyledTextSegments(["fills"])) out.push(...paintsOf(seg.fills));
    } catch (e) {
    }
    return out;
  }
  function rawRisky(node) {
    const strokes = paintsOf("strokes" in node ? node.strokes : void 0);
    const solidBlends = [];
    const paints3 = [];
    for (const s of strokes) {
      if (s.type === "solid") {
        if (s.blend) solidBlends.push(s.blend);
      } else paints3.push(s);
    }
    const blendMode = blendOf("blendMode" in node ? node.blendMode : void 0);
    return fallbackRisks({
      type: node.type,
      fills: paintsOf("fills" in node ? node.fills : void 0).concat(mixedTextPaints(node)),
      effects: effectsOf("effects" in node ? node.effects : void 0),
      ...paints3.length ? { strokes: { paints: paints3 } } : {},
      ...blendMode ? { blendMode } : {}
    }, solidBlends).length > 0;
  }
  function descendantRisky(node) {
    const kids2 = "children" in node && isList(node.children) ? node.children : [];
    for (const c of kids2) {
      if (!c || "visible" in c && c.visible === false) continue;
      if (rawRisky(c) || descendantRisky(c)) return true;
    }
    return false;
  }

  // ../bridge/src/instance-overrides.ts
  var OVERRIDE_CAP = 100;

  // src/instance-refs.ts
  async function instanceComponentRef(node) {
    if (node.type !== "INSTANCE") return void 0;
    try {
      const main = await node.getMainComponentAsync();
      if (!main) return void 0;
      const ref2 = { name: main.name };
      if (main.id) ref2.id = main.id;
      if (main.key) ref2.key = main.key;
      if (main.remote) ref2.remote = true;
      const parent = main.parent;
      if (parent && parent.type === "COMPONENT_SET") {
        ref2.setId = parent.id;
        if (parent.key) ref2.setKey = parent.key;
        ref2.setName = parent.name;
        ref2.variant = main.name;
      }
      return ref2;
    } catch (e) {
      return void 0;
    }
  }
  var PROP_REF_KEYS = ["visible", "characters", "mainComponent"];
  function componentPropRefs(node) {
    if (!("componentPropertyReferences" in node)) return void 0;
    const refs2 = node.componentPropertyReferences;
    if (!refs2) return void 0;
    const out = {};
    for (const k of PROP_REF_KEYS) {
      const ref2 = refs2[k];
      if (ref2) out[k] = propName(ref2);
    }
    return nonEmpty(out);
  }
  function instanceOverrides(node) {
    if (node.type !== "INSTANCE") return void 0;
    const overrides = node.overrides;
    if (!Array.isArray(overrides) || !overrides.length) return void 0;
    const list = overrides.filter((o) => o && Array.isArray(o.overriddenFields) && o.overriddenFields.length).map((o) => ({ id: o.id, fields: o.overriddenFields }));
    if (!list.length) return void 0;
    if (list.length > OVERRIDE_CAP) {
      run().warn("instance '" + node.name + "' has " + list.length + " overrides \u2014 truncated to " + OVERRIDE_CAP);
      return list.slice(0, OVERRIDE_CAP);
    }
    return list;
  }

  // src/motion.ts
  function keyframeValue(kv) {
    if (!kv || typeof kv !== "object") return kv;
    switch (kv.type) {
      case "FLOAT":
        return round(kv.value);
      case "COLOR":
        return kv.value ? rgbaToHex(kv.value) : void 0;
      case "VECTOR":
        return kv.value ? { ...xy(kv.value) } : void 0;
      case "CIRCLE":
        return kv.value ? { ...xy(kv.value), radius: round(kv.value.radius) } : void 0;
      case "LINE":
        return kv.value ? { ...xy(kv.value), x2: round(kv.value.x2), y2: round(kv.value.y2) } : void 0;
      case "BOOL":
      case "TEXT_DATA":
      case "CIRCLE_POINT":
        return kv.value;
      // no transformation needed
      // RGBA is an interface (no index signature), so the colour is re-spread into a plain object literal —
      // same keys, same order, same JSON.
      case "COLOR_POINT": {
        const cp = kv.value;
        return cp ? { ...cp, color: { ...cp.color } } : asJson(cp);
      }
      default: {
        const unknownMember = kv;
        return asJson(unknownMember.value);
      }
    }
  }
  async function aliasValue2(id) {
    return { aliasOf: await run().varName(id) || id };
  }
  async function motionEasing(ez) {
    if (!ez || !ez.type) return void 0;
    if (ez.type === "VARIABLE_ALIAS") return aliasValue2(ez.id);
    return { type: String(ez.type).toLowerCase(), ...easingCurve(ez) };
  }
  async function keyframes(list) {
    if (!isList(list) || !list.length) return void 0;
    return Promise.all(list.map(async (k) => {
      const o = { t: round(k.timelinePosition), ...ifDefined("value", keyframeValue(k.value)) };
      const ez = await motionEasing(k.easing);
      if (ez) o.easing = ez;
      return o;
    }));
  }
  async function manualTrack(binding) {
    if (!binding || typeof binding !== "object") return void 0;
    const o = {};
    const base2 = keyframeValue(binding.baseValue);
    if (base2 !== void 0) o.base = base2;
    const kf = await keyframes(binding.keyframes);
    if (kf) o.keyframes = kf;
    return o;
  }
  async function animationTrack(binding) {
    if (!binding || typeof binding !== "object") return void 0;
    const o = {};
    const base2 = keyframeValue(binding.baseValue);
    if (base2 !== void 0) o.base = base2;
    if (typeof binding.timelineDuration === "number") o.duration = round(binding.timelineDuration);
    if (isList(binding.tracks) && binding.tracks.length) {
      o.tracks = await Promise.all(binding.tracks.map(async (t) => {
        const to = {};
        if (t.keyframeOperation === "OFFSET" || t.keyframeOperation === "SCALE") to.op = t.keyframeOperation === "OFFSET" ? "offset" : "scale";
        const kf = await keyframes(t.keyframes);
        if (kf) to.keyframes = kf;
        return to;
      }));
    }
    return o;
  }
  async function stylePropValue(v) {
    if (v === void 0 || v === null) return void 0;
    if (typeof v === "object") return motionEasing(v);
    return v;
  }
  function isPropertyBindings(t) {
    return "properties" in t;
  }
  async function bindingMap(map, conv) {
    if (!map || typeof map !== "object") return void 0;
    const entries = Object.entries(map);
    const converted = await Promise.all(entries.map(([, binding]) => conv(binding)));
    const out = {};
    entries.forEach(([key], i) => putNonEmpty(out, key, converted[i]));
    return nonEmpty(out);
  }
  async function paintMap(map, conv) {
    if (!map || typeof map !== "object") return void 0;
    const out = {};
    for (const [index, entry] of Object.entries(map)) {
      if (!entry || typeof entry !== "object") continue;
      if (isPropertyBindings(entry)) {
        const properties = await bindingMap(entry.properties, conv);
        if (properties) out[index] = { properties };
      } else {
        putNonEmpty(out, index, await conv(entry));
      }
    }
    return nonEmpty(out);
  }
  async function effectMap(map, conv) {
    if (!map || typeof map !== "object") return void 0;
    const out = {};
    for (const [index, entry] of Object.entries(map)) {
      if (!entry || typeof entry !== "object") continue;
      const { properties, ...fields2 } = entry;
      const extra = {};
      putNonEmpty(extra, "properties", await bindingMap(properties, conv));
      putNonEmpty(out, index, Object.assign(await bindingMap(fields2, conv) || {}, extra));
    }
    return nonEmpty(out);
  }
  async function motionMap(map, conv) {
    if (!map || typeof map !== "object") return void 0;
    const { fills, strokes, effects, ...scalars } = map;
    const indexed = {};
    putNonEmpty(indexed, "fills", await paintMap(fills, conv));
    putNonEmpty(indexed, "strokes", await paintMap(strokes, conv));
    putNonEmpty(indexed, "effects", await effectMap(effects, conv));
    return nonEmpty(Object.assign(await bindingMap(scalars, conv) || {}, indexed));
  }
  async function collectMotion(node) {
    const out = {};
    if ("timelines" in node && isList(node.timelines) && node.timelines.length) {
      out.timelines = node.timelines.map((t) => ({ id: t.id, duration: round(t.duration) }));
    }
    if ("manualKeyframeTracks" in node) {
      const tracks = await motionMap(node.manualKeyframeTracks, manualTrack);
      if (tracks) out.manualTracks = tracks;
    }
    if ("animations" in node) {
      const anims = await motionMap(node.animations, animationTrack);
      if (anims) out.animations = anims;
    }
    if ("animationStyles" in node && isList(node.animationStyles) && node.animationStyles.length) {
      out.styles = await Promise.all(node.animationStyles.map(async (s) => {
        const kind = s.type;
        if (typeof kind === "string" && kind !== "" && kind !== "FIGMA" && kind !== "CUSTOM") return unknownKindStyle(s, kind);
        if (s.type === "CUSTOM") {
          const o = { id: s.id, name: s.name, styleId: s.styleId, custom: true };
          if (typeof s.timelineOffset === "number" && s.timelineOffset) o.timelineOffset = round(s.timelineOffset);
          return Object.assign(o, await customStyleDetail(s.styleId));
        }
        return animationStyleEntry(s);
      }));
    }
    return nonEmpty(out);
  }
  function unknownKindStyle(s, kind) {
    const fields2 = s;
    const o = {};
    if (typeof fields2.id === "string") o.id = fields2.id;
    if (typeof fields2.name === "string") o.name = fields2.name;
    if (typeof fields2.styleId === "string") o.styleId = fields2.styleId;
    o.kind = kind.toLowerCase();
    if (typeof fields2.timelineOffset === "number" && fields2.timelineOffset) o.timelineOffset = round(fields2.timelineOffset);
    return o;
  }
  async function animationStyleEntry(s) {
    const o = { id: s.id, name: s.name, styleId: s.styleId };
    if (typeof s.description === "string" && s.description) o.description = s.description;
    if (typeof s.duration === "number") o.duration = round(s.duration);
    if (typeof s.timelineOffset === "number" && s.timelineOffset) o.timelineOffset = round(s.timelineOffset);
    if (s.props) {
      const entries = Object.entries(s.props);
      const converted = await Promise.all(entries.map(([, v]) => stylePropValue(v)));
      const props = {};
      entries.forEach(([key], i) => {
        const c = converted[i];
        if (c !== void 0) props[key] = c;
      });
      if (Object.keys(props).length) o.props = props;
    }
    return o;
  }
  async function customAnimationEntries(style) {
    try {
      const list = style.animationEntries;
      if (!isList(list)) return void 0;
      return await Promise.all(list.map(animationStyleEntry));
    } catch (e) {
      return void 0;
    }
  }
  async function customStyleDetail(styleId) {
    const style = await run().styleName.obj(styleId);
    if (!style || style.type !== "CUSTOM_ANIMATION") return {};
    try {
      const detail = {};
      if (typeof style.description === "string" && style.description) detail.description = style.description;
      const entries = await customAnimationEntries(style);
      if (entries) detail.entries = entries;
      return detail;
    } catch (e) {
      return {};
    }
  }

  // src/transform3d.ts
  function readBeta(get) {
    try {
      return get();
    } catch (e) {
      return void 0;
    }
  }
  var isRecord2 = (v) => !!v && typeof v === "object";
  var isNum6 = (v) => typeof v === "number" && isFinite(v);
  function originAxis(v) {
    if (!isRecord2(v) || !isNum6(v.value)) return void 0;
    if (v.unit === "PERCENT") return { unit: "percent", value: round(v.value) };
    if (v.unit === "PIXELS") return { unit: "pixels", value: round(v.value) };
    return void 0;
  }
  function transformOriginOf(node) {
    const o = "transformOrigin" in node ? readBeta(() => node.transformOrigin) : void 0;
    if (!isRecord2(o)) return void 0;
    const x = originAxis(o.x), y = originAxis(o.y);
    if (!x || !y) return void 0;
    const centred = (a) => a.unit === "percent" && a.value === 50;
    return centred(x) && centred(y) ? void 0 : { x, y };
  }
  function transform3dOf(node) {
    const t = "transform3d" in node ? readBeta(() => node.transform3d) : void 0;
    if (!isRecord2(t) || typeof t.type !== "string" || !t.type || t.type === "NONE") return void 0;
    const out = { type: lower(t.type) };
    if (t.type === "FIXED_ORDER") {
      if (!isNum6(t.translateZ) || !isNum6(t.rotateX) || !isNum6(t.rotateY) || !isNum6(t.rotateZ)) return void 0;
      out.translateZ = round(t.translateZ);
      out.rotateX = round(t.rotateX);
      out.rotateY = round(t.rotateY);
      out.rotateZ = round(t.rotateZ);
    }
    if (t.backfaceVisible === false) out.backfaceVisible = false;
    if (t.visible === false) out.visible = false;
    return out;
  }
  function scene3dOf(node) {
    const s = "scene3d" in node ? readBeta(() => node.scene3d) : void 0;
    if (!isRecord2(s) || !isNum6(s.perspective) || typeof s.preserve3d !== "boolean") return void 0;
    const out = { perspective: round(s.perspective), preserve3d: s.preserve3d };
    if (s.visible === false) out.visible = false;
    return out;
  }

  // src/serialize.ts
  var MAX_DEPTH = 60;
  function readScaleFactor(node) {
    try {
      const sf = node.scaleFactor;
      if (typeof sf !== "number" || !isFinite(sf) || sf <= 0) return void 0;
      return sf !== 1 ? sf : void 0;
    } catch (e) {
      return void 0;
    }
  }
  function textRangesRisky(node) {
    const paints3 = mixedTextPaints(node);
    return paints3.length > 0 && fallbackRisks({ type: node.type, fills: paints3 }).length > 0;
  }
  function solidStrokeBlends(node) {
    if (!("strokes" in node) || !isList(node.strokes)) return [];
    const out = [];
    for (const s of node.strokes) {
      if (s && s.type === "SOLID" && s.visible !== false && s.blendMode && s.blendMode !== "NORMAL") out.push(s.blendMode.toLowerCase());
    }
    return out;
  }
  var SIZE_LIMIT_KEYS = ["minWidth", "maxWidth", "minHeight", "maxHeight"];
  function pluginData(node) {
    let keys = [];
    try {
      keys = node.getPluginDataKeys();
    } catch (e) {
      return void 0;
    }
    if (!keys || !keys.length) return void 0;
    const out = {};
    for (const k of keys) {
      try {
        const v = node.getPluginData(k);
        if (v) out[k] = v;
      } catch (e) {
      }
    }
    return nonEmpty(out);
  }
  var SHARED_NAMESPACES = ["tokens"];
  function sharedData(node) {
    const out = {};
    for (const ns of SHARED_NAMESPACES) {
      let keys = [];
      try {
        keys = node.getSharedPluginDataKeys(ns) || [];
      } catch (e) {
        continue;
      }
      const bucket = {};
      for (const k of keys) {
        try {
          const v = node.getSharedPluginData(ns, k);
          if (v) bucket[k] = v;
        } catch (e) {
        }
      }
      putNonEmpty(out, ns, bucket);
    }
    return nonEmpty(out);
  }
  async function nodeCss(node) {
    try {
      const css = await node.getCSSAsync();
      return css && Object.keys(css).length ? css : void 0;
    } catch (e) {
      return void 0;
    }
  }
  function leaf(out) {
    delete out.layout;
    return out;
  }
  function bakeTransform(out) {
    const st = {};
    if (out.rotation !== void 0) {
      st.rotation = out.rotation;
      delete out.rotation;
    }
    if (out.flipped) {
      st.flipped = true;
      delete out.flipped;
    }
    if (out.skew !== void 0) {
      st.skew = out.skew;
      delete out.skew;
    }
    if (out.transform3d) {
      st.transform3d = out.transform3d;
      delete out.transform3d;
    }
    if (out.transformOrigin) {
      st.transformOrigin = out.transformOrigin;
      delete out.transformOrigin;
    }
    putNonEmpty(out, "sourceTransform", st);
  }
  function textPathOf(node) {
    let paths = [];
    try {
      const vp = node.vectorPaths;
      if (isList(vp)) paths = vp.map((p) => p && p.data).filter((d) => typeof d === "string" && !!d);
    } catch (e) {
      return void 0;
    }
    if (!paths.length) return void 0;
    const tp = { paths };
    const s = node.textPathStartData;
    if (s && typeof s.segment === "number" && typeof s.position === "number") tp.start = { segment: s.segment, position: s.position };
    return tp;
  }
  function modifiersOf(node) {
    const raw = node.transformModifiers;
    if (!isList(raw) || !raw.length) return void 0;
    const out = [];
    for (const m of raw) {
      if (!m || m.type !== "REPEAT" || typeof m.count !== "number" || typeof m.offset !== "number") continue;
      const o = { type: "repeat", repeat: lower(m.repeatType), count: m.count, unit: lower(m.unitType), offset: m.offset };
      if (m.repeatType === "LINEAR" && m.axis) o.axis = lower(m.axis);
      out.push(o);
    }
    return out.length ? out : void 0;
  }
  function nodeRef(node) {
    return readOr(() => node.name, "(unnamed)") + " (" + readOr(() => node.id, "unknown id") + ")";
  }
  var STUB_KIND = "layers Figma could not read, so only a stub is in the tree (marked `unreadable`, without the layer's look or anything inside it)";
  var PROPS_KIND = "component properties Figma could not read, so the instance has no `props` (marked `propsUnreadable`); fix its component set in Figma and pull again";
  var CELL_KIND = "table cells Figma could not read, so only stubs are in `tableCells` (marked `unreadable`)";
  var MARKED_KINDS = [STUB_KIND, PROPS_KIND, CELL_KIND];
  function stubOf(node, e) {
    const r = run();
    const why = errMsg(e) || "unknown error";
    r.stats.unreadable++;
    r.warnKind(STUB_KIND, nodeRef(node) + ": " + why);
    const out = { type: readOr(() => node.type, "FRAME"), name: readOr(() => node.name, "(unreadable)"), id: node.id, unreadable: why };
    if (readOr(() => "visible" in node && node.visible === false, false)) out.hidden = true;
    return out;
  }
  function sideRead(node, what, read) {
    try {
      return read();
    } catch (e) {
      run().warnKind(what + " could not be read and is left out", nodeRef(node) + ": " + errMsg(e));
      return void 0;
    }
  }
  function componentPropertiesOf(node, out) {
    try {
      return node.componentProperties;
    } catch (e) {
      out.propsUnreadable = true;
      run().warnKind(PROPS_KIND, nodeRef(node) + ": " + errMsg(e));
      return null;
    }
  }
  async function serialize(node, depth, parentControlsLayout, underHidden, inGrid, assets = "run") {
    try {
      return await serializeNode(node, depth, parentControlsLayout, underHidden, inGrid, assets);
    } catch (e) {
      checkCancelled();
      return stubOf(node, e);
    }
  }
  async function serializeNode(node, depth, parentControlsLayout, underHidden, inGrid, assets) {
    checkCancelled();
    const r = run();
    const stats = r.stats;
    if (depth > MAX_DEPTH) {
      stats.truncated++;
      if (stats.truncated === 1) r.warn("depth limit " + MAX_DEPTH + " reached \u2014 deep subtrees truncated (first: " + node.name + ")");
      return null;
    }
    stats.nodes++;
    const out = { type: node.type, name: node.name, id: node.id };
    if ("visible" in node && node.visible === false) out.hidden = true;
    const hidden2 = !!out.hidden || !!underHidden;
    if (hidden2) stats.hiddenNodes++;
    const componentProperties = node.type === "INSTANCE" ? componentPropertiesOf(node, out) : null;
    if (componentProperties) {
      const props = {};
      const propTokens = {};
      const propEntries = Object.entries(componentProperties);
      const bound = await Promise.all(propEntries.map(([, cp]) => resolveBoundMap(cp.boundVariables)));
      propEntries.forEach(([k, cp], i) => {
        props[propName(k)] = cp.value;
        const bv = bound[i];
        if (bv && bv.value) propTokens[propName(k)] = bv.value;
      });
      putNonEmpty(out, "props", props);
      putNonEmpty(out, "propTokens", propTokens);
    }
    if (node.type === "COMPONENT" || node.type === "COMPONENT_SET") out.component = node.name;
    if (node.type === "INSTANCE") {
      const sf = readScaleFactor(node);
      if (sf !== void 0) out.scaleFactor = sf;
    }
    const lay = layout(node);
    if (lay) out.layout = lay;
    const absoluteInParent = "layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE";
    if (absoluteInParent) out.absolute = true;
    if ("layoutGrow" in node && node.layoutGrow) out.grow = node.layoutGrow;
    if ("layoutAlign" in node && node.layoutAlign && node.layoutAlign !== "INHERIT") out.alignSelf = lower(node.layoutAlign);
    if ("layoutSizingHorizontal" in node && node.layoutSizingHorizontal && node.layoutSizingHorizontal !== "FIXED") out.widthMode = lower(node.layoutSizingHorizontal);
    if ("layoutSizingVertical" in node && node.layoutSizingVertical && node.layoutSizingVertical !== "FIXED") out.heightMode = lower(node.layoutSizingVertical);
    if ("overflowDirection" in node && node.overflowDirection && node.overflowDirection !== "NONE") out.scroll = lower(node.overflowDirection);
    if (inGrid && !absoluteInParent) {
      if ("gridColumnSpan" in node && typeof node.gridColumnSpan === "number" && node.gridColumnSpan !== 1) out.gridColumnSpan = node.gridColumnSpan;
      if ("gridRowSpan" in node && typeof node.gridRowSpan === "number" && node.gridRowSpan !== 1) out.gridRowSpan = node.gridRowSpan;
      if ("gridColumnAnchorIndex" in node && typeof node.gridColumnAnchorIndex === "number" && node.gridColumnAnchorIndex >= 0) out.gridColumnStart = node.gridColumnAnchorIndex;
      if ("gridRowAnchorIndex" in node && typeof node.gridRowAnchorIndex === "number" && node.gridRowAnchorIndex >= 0) out.gridRowStart = node.gridRowAnchorIndex;
      if ("gridChildHorizontalAlign" in node && node.gridChildHorizontalAlign && node.gridChildHorizontalAlign !== "AUTO") out.gridJustifySelf = GRID_SELF[node.gridChildHorizontalAlign];
      if ("gridChildVerticalAlign" in node && node.gridChildVerticalAlign && node.gridChildVerticalAlign !== "AUTO") out.gridAlignSelf = GRID_SELF[node.gridChildVerticalAlign];
    }
    if ((!parentControlsLayout || absoluteInParent) && "x" in node && typeof node.x === "number") {
      out.x = round(node.x);
      out.y = round(node.y);
    }
    if ("absoluteBoundingBox" in node && node.absoluteBoundingBox) {
      const b = node.absoluteBoundingBox;
      const box = { w: round(b.width), h: round(b.height) };
      out.box = box;
      if (!parentControlsLayout || absoluteInParent) {
        box.x = round(b.x);
        box.y = round(b.y);
      }
      const rb = "absoluteRenderBounds" in node ? node.absoluteRenderBounds : null;
      if (rb && (rb.x !== b.x || rb.y !== b.y || rb.width !== b.width || rb.height !== b.height)) {
        out.renderBox = { ...xy(rb), w: round(rb.width), h: round(rb.height) };
      }
    }
    if ("layoutGrids" in node && Array.isArray(node.layoutGrids) && node.layoutGrids.length) {
      out.layoutGrids = await simplifyGrids(node.layoutGrids);
    }
    if ("annotations" in node && isList(node.annotations) && node.annotations.length) {
      out.annotations = await Promise.all(node.annotations.map(async (a) => {
        const o = {};
        if (a.label) o.label = a.label;
        if (a.labelMarkdown) o.markdown = a.labelMarkdown;
        if (a.categoryId) {
          o.categoryId = a.categoryId;
          const category = await r.annotationCategory(a.categoryId);
          if (category) o.category = category;
        }
        if (isList(a.properties) && a.properties.length) o.props = a.properties.map((p) => p.type);
        return o;
      }));
    }
    if ("devStatus" in node && node.devStatus && node.devStatus.type) {
      out.devStatus = lower(node.devStatus.type);
      if (node.devStatus.description) out.devStatusNote = node.devStatus.description;
    }
    let sizeLimits;
    for (const k of SIZE_LIMIT_KEYS) {
      const v = numProp(node, k);
      if (k in node && typeof v === "number") (sizeLimits || (sizeLimits = {}))[k] = round(v);
    }
    if (sizeLimits) out.sizeLimits = sizeLimits;
    if ("constraints" in node && node.constraints && (node.constraints.horizontal !== "MIN" || node.constraints.vertical !== "MIN")) {
      out.pin = { h: lower(node.constraints.horizontal), v: lower(node.constraints.vertical) };
    }
    if ("numberOfFixedChildren" in node && typeof node.numberOfFixedChildren === "number" && node.numberOfFixedChildren > 0) {
      out.fixedChildren = node.numberOfFixedChildren;
    }
    if ("clipsContent" in node && node.clipsContent) out.clip = true;
    const { fills, strokes, effects } = await nodePaints(node);
    if (fills) out.fills = fills;
    if (strokes) out.strokes = strokes;
    if ("strokesIncludedInLayout" in node && node.strokesIncludedInLayout) out.strokesInLayout = true;
    if (effects) out.effects = effects;
    const { radiusFull, radius } = nodeCorners(node, out.box);
    if (radiusFull) out.radiusFull = true;
    if (radius !== void 0) out.radius = radius;
    const opacity = nodeOpacity(node);
    if (opacity !== void 0) out.opacity = opacity;
    if ("rotation" in node && node.rotation) out.rotation = round(node.rotation);
    if ("relativeTransform" in node && Array.isArray(node.relativeTransform) && node.relativeTransform.length === 2) {
      const m = node.relativeTransform;
      const a = m[0][0], c = m[0][1], b = m[1][0], d = m[1][1];
      if (a * d - c * b < 0) out.flipped = true;
      const sx = Math.sqrt(a * a + b * b);
      if (sx > 1e-6) {
        const skewDeg = Math.atan2(a * c + b * d, sx * sx) * 180 / Math.PI;
        if (Math.abs(skewDeg) > 0.01) out.skew = round(skewDeg);
      }
    }
    const transformOrigin = transformOriginOf(node);
    if (transformOrigin) out.transformOrigin = transformOrigin;
    const transform3d = transform3dOf(node);
    if (transform3d) out.transform3d = transform3d;
    const scene3d = scene3dOf(node);
    if (scene3d) out.scene3d = scene3d;
    const blendMode = nodeBlendMode(node);
    if (blendMode) out.blendMode = blendMode;
    if ("isMask" in node && node.isMask) out.mask = true;
    if (out.mask && "maskType" in node && node.maskType && node.maskType !== "ALPHA") out.maskType = String(node.maskType).toLowerCase();
    if ("cornerSmoothing" in node && typeof node.cornerSmoothing === "number" && node.cornerSmoothing) out.cornerSmoothing = round(node.cornerSmoothing);
    if ("targetAspectRatio" in node && node.targetAspectRatio && node.targetAspectRatio.y) out.aspectRatio = round(node.targetAspectRatio.x / node.targetAspectRatio.y);
    if (node.type === "ELLIPSE" && node.arcData) {
      const a = node.arcData;
      const isFull = (!a.startingAngle || a.startingAngle === 0) && Math.abs((a.endingAngle || 0) - Math.PI * 2) < 1e-4 && !a.innerRadius;
      if (!isFull) {
        const arc = {};
        if (typeof a.startingAngle === "number") arc.start = round(a.startingAngle);
        if (typeof a.endingAngle === "number") arc.end = round(a.endingAngle);
        if (typeof a.innerRadius === "number" && a.innerRadius) arc.innerRadius = round(a.innerRadius);
        putNonEmpty(out, "arc", arc);
      }
    }
    if (node.type === "STAR") {
      const shape = {};
      if (typeof node.pointCount === "number") shape.points = node.pointCount;
      if (typeof node.innerRadius === "number") shape.innerRadius = round(node.innerRadius);
      putNonEmpty(out, "shape", shape);
    }
    if (node.type === "POLYGON" && typeof node.pointCount === "number") out.shape = { points: node.pointCount };
    if (node.type === "BOOLEAN_OPERATION" && node.booleanOperation) out.booleanOp = lower(node.booleanOperation);
    if (node.type === "TEXT_PATH") {
      const tp = textPathOf(node);
      if (tp) out.textPath = tp;
    }
    if (node.type === "TRANSFORM_GROUP") {
      const mods = modifiersOf(node);
      if (mods) out.modifiers = mods;
    }
    if ("exportSettings" in node && isList(node.exportSettings) && node.exportSettings.length) {
      out.exportSettings = node.exportSettings.map((es) => {
        const o = { format: String(es.format || "").toLowerCase() };
        if ("suffix" in es && es.suffix) o.suffix = es.suffix;
        const con = "constraint" in es ? es.constraint : void 0;
        if (con && typeof con.value === "number" && !(con.type === "SCALE" && con.value === 1)) {
          o.constraint = { type: String(con.type || "").toLowerCase(), value: round(con.value) };
        }
        return o;
      });
    }
    if ("detachedInfo" in node && node.detachedInfo) {
      out.detachedFrom = node.detachedInfo.type === "library" ? { key: node.detachedInfo.componentKey } : { componentId: node.detachedInfo.componentId };
    }
    if (node.type === "INSTANCE" && "exposedInstances" in node) {
      try {
        if (Array.isArray(node.exposedInstances) && node.exposedInstances.length) out.exposedInstances = node.exposedInstances.map((i) => i.id);
      } catch (e) {
      }
    }
    if ("overlayPositionType" in node) {
      const hasScrim = node.overlayBackground && node.overlayBackground.type === "SOLID_COLOR" && node.overlayBackground.color;
      const closeOutside = node.overlayBackgroundInteraction === "CLOSE_ON_CLICK_OUTSIDE";
      const posSet = node.overlayPositionType && node.overlayPositionType !== "CENTER";
      if (hasScrim || closeOutside || posSet) {
        const ov = {};
        if (node.overlayPositionType) ov.position = node.overlayPositionType.toLowerCase();
        if (closeOutside) ov.closeOnClickOutside = true;
        if (hasScrim && node.overlayBackground.type === "SOLID_COLOR") ov.background = rgbaToHex(node.overlayBackground.color);
        out.overlay = ov;
      }
    }
    if (node.type === "TEXT" || node.type === "TEXT_PATH") Object.assign(out, await serializeText(node));
    const propRefs = sideRead(node, "which component property drives the layer (`propRefs`)", () => componentPropRefs(node));
    if (propRefs) out.propRefs = propRefs;
    const overrides = sideRead(node, "the instance's overrides (`overrides`)", () => instanceOverrides(node));
    if (overrides) out.overrides = overrides;
    if (r.reads.pluginData) {
      const pd = pluginData(node);
      if (pd) out.pluginData = pd;
    }
    if (r.reads.motion) {
      const m = await collectMotion(node);
      if (m) out.motion = m;
    }
    if (r.reads.sharedData) {
      const sd = sharedData(node);
      if (sd) out.sharedData = sd;
    }
    const [mainRef, tokens, styles, asset, reactions, varModes, css] = await Promise.all([
      instanceComponentRef(node),
      boundTokens(node),
      nodeStyles(node),
      collectAsset(node, hidden2, assets),
      simplifyReactions(node),
      variableModes(node),
      r.reads.css ? nodeCss(node) : Promise.resolve(void 0)
    ]);
    if (mainRef) {
      out.component = mainRef.name;
      out.mainComponent = mainRef;
    }
    if (tokens) out.tokens = tokens;
    if (styles) out.styles = styles;
    if (reactions) out.reactions = reactions;
    if (varModes) out.variableModes = varModes;
    if (css) out.css = css;
    const flattened = !!asset && !("skipped" in asset && asset.skipped === "hidden") && "children" in node && isList(node.children) && node.children.length > 0;
    if (r.reads.fallbacks && assets === "run" && !hidden2 && (fallbackRisks(out, solidStrokeBlends(node)).length > 0 || textRangesRisky(node) || flattened && descendantRisky(node))) {
      const fb = await collectFallback(node);
      if (fb) out.fallback = fb;
    }
    if (asset && "skipped" in asset) {
      out.assetSkipped = asset.skipped;
      return leaf(out);
    }
    if (asset && "geometry" in asset) {
      out.geometry = asset.geometry;
      return leaf(out);
    }
    if (asset) {
      out.asset = asset.path;
      bakeTransform(out);
      return leaf(out);
    }
    if (node.type === "TABLE" && typeof node.numRows === "number" && typeof node.numColumns === "number") {
      const grid = await Promise.all(
        Array.from({ length: node.numRows }, (_, r2) => Promise.all(
          Array.from({ length: node.numColumns }, async (__, cc) => {
            try {
              const cell = node.cellAt(r2, cc);
              if (!cell) return void 0;
              const co = { row: r2, col: cc };
              if (cell.text) Object.assign(co, await serializeText(cell.text));
              const cfills = await simplifyFills(cell.fills);
              if (cfills) co.fills = cfills;
              return co;
            } catch (e) {
              const why = errMsg(e) || "unknown error";
              stats.unreadable++;
              run().warnKind(CELL_KIND, nodeRef(node) + " row " + r2 + ", column " + cc + ": " + why);
              return { row: r2, col: cc, unreadable: why };
            }
          })
        ))
      );
      const rows = grid.map((row) => row.filter((c) => !!c)).filter((row) => row.length);
      if (rows.length) out.tableCells = rows;
    }
    const children = "children" in node ? node.children : void 0;
    if (children && children.length) {
      const controlsChildren = "layoutMode" in node && !!node.layoutMode && node.layoutMode !== "NONE";
      const grid = "layoutMode" in node && node.layoutMode === "GRID";
      const nFixed = "numberOfFixedChildren" in node && typeof node.numberOfFixedChildren === "number" ? node.numberOfFixedChildren : 0;
      const pinnedFrom = children.length - nFixed;
      const kids2 = [];
      for (let i = 0; i < children.length; i++) {
        const c = children[i];
        if (!c) continue;
        const s = await serialize(c, depth + 1, controlsChildren && !(nFixed > 0 && i >= pinnedFrom), hidden2, grid, assets);
        if (s) kids2.push(s);
      }
      if (kids2.length) out.children = kids2;
    }
    return out;
  }

  // src/libraries.ts
  var UNKNOWN_LIBRARY = "unknown-library";
  function readRegistry(sink) {
    try {
      const root = figma.root;
      const raw = typeof root.getPluginData === "function" && root.getPluginData("libraryRegistry");
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const out = {};
      for (const k of Object.keys(parsed)) {
        const v = parsed[k];
        if (typeof v === "string" && v) out[k] = v;
      }
      return out;
    } catch (e) {
      sink("library registry (document pluginData 'libraryRegistry') is unreadable (" + errMsg(e) + ") \u2014 remote components stay unattributed");
      return {};
    }
  }
  function registeredLibrary(key) {
    const name = readRegistry(() => {
    })[key];
    return name === void 0 ? null : name;
  }
  async function allInstances(sink) {
    await loadAllPages("library component scan may be incomplete", sink);
    const out = [];
    const prevSkip = figma.skipInvisibleInstanceChildren;
    try {
      try {
        figma.skipInvisibleInstanceChildren = true;
      } catch (e) {
      }
      for (const page of figma.root.children) {
        try {
          out.push(...page.findAllWithCriteria({ types: ["INSTANCE"] }));
        } catch (e) {
          sink("library scan: page '" + page.name + "' could not be traversed (" + errMsg(e) + ") \u2014 its library components are missing");
        }
      }
    } finally {
      try {
        figma.skipInvisibleInstanceChildren = prevSkip;
      } catch (e) {
      }
    }
    return out;
  }
  async function mainOf(inst) {
    try {
      return await inst.getMainComponentAsync();
    } catch (e) {
      return null;
    }
  }
  function mainNames(main) {
    const parent = main.parent || null;
    if (parent && parent.type === "COMPONENT_SET") return { name: parent.name, variantOf: main.name };
    return { name: main.name };
  }
  function tryDefinitions(main) {
    try {
      const defs = main.componentPropertyDefinitions;
      if (!defs || !Object.keys(defs).length) return void 0;
      const props = {};
      for (const [k, d] of Object.entries(defs)) {
        const p = { key: k, type: propType(d.type) };
        if (d.type === "VARIANT" && Array.isArray(d.variantOptions)) p.options = d.variantOptions;
        if (d.defaultValue !== void 0) p.default = d.defaultValue;
        if (d.type === "INSTANCE_SWAP" && Array.isArray(d.preferredValues) && d.preferredValues.length) {
          p.preferredValues = d.preferredValues.map((v) => ({ type: v.type, key: v.key }));
        }
        if (d.description) p.description = d.description;
        props[propName(k)] = p;
      }
      return nonEmpty(props);
    } catch (e) {
      return void 0;
    }
  }
  function aggregateFromInstances(instances) {
    const props = {};
    for (const inst of instances) {
      let cp;
      try {
        cp = inst.componentProperties;
      } catch (e) {
        continue;
      }
      if (!cp) continue;
      for (const k of Object.keys(cp)) {
        const v = cp[k];
        if (!v) continue;
        const name = propName(k);
        const p = props[name] || (props[name] = { key: k, type: propType(v.type), observed: [] });
        if (v.value !== void 0 && p.observed.indexOf(v.value) === -1) p.observed.push(v.value);
      }
    }
    return nonEmpty(props);
  }
  async function collectLibraryComponents(sinkIn) {
    const sink = sinkIn || ((m) => run().warn(m));
    const registry = readRegistry(sink);
    const instances = await allInstances(sink);
    const mains = await Promise.all(instances.map((i) => mainOf(i)));
    const byKey = /* @__PURE__ */ new Map();
    let unkeyed = 0;
    for (const [i, inst] of instances.entries()) {
      const main = mains[i];
      if (!main) continue;
      if (!main.remote) continue;
      const key = main.key;
      if (!key) {
        unkeyed++;
        continue;
      }
      const bucket = byKey.get(key);
      if (bucket) bucket.instances.push(inst);
      else byKey.set(key, { main, instances: [inst] });
    }
    if (unkeyed) sink(unkeyed + " remote component instance(s) have a main component with no publish key \u2014 omitted from the library catalog");
    const out = [];
    for (const [key, bucket] of byKey) {
      const names = mainNames(bucket.main);
      const entry = {
        name: names.name,
        key,
        type: "COMPONENT",
        remote: true,
        source: registry[key] || UNKNOWN_LIBRARY,
        uses: bucket.instances.length
        // how many instances of it are in THIS file
      };
      if (names.variantOf) entry.variant = names.variantOf;
      if (bucket.main.description) entry.description = bucket.main.description;
      const defs = tryDefinitions(bucket.main);
      if (defs) {
        entry.props = defs;
        entry.derivedFrom = "definitions";
      } else {
        const observed = aggregateFromInstances(bucket.instances);
        if (observed) entry.props = observed;
        entry.derivedFrom = "instances";
      }
      out.push(entry);
    }
    return out;
  }
  async function libraryVariableCollections(sink) {
    const byLibrary = /* @__PURE__ */ new Map();
    let collections = [];
    try {
      collections = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
    } catch (e) {
      sink(
        "team-library variables unavailable (" + errMsg(e) + ') \u2014 needs manifest permissions:["teamlibrary"] and a plan with shared libraries; library COMPONENTS below are unaffected'
      );
      return byLibrary;
    }
    if (!collections || !collections.length) {
      sink(
        "no team libraries are enabled for this file, so no library VARIABLE collections are listed \u2014 any rows below come from this file itself or from components it consumes. Enable libraries in Figma (Assets > Libraries) if you expected more; an empty list here is normal, not a failure"
      );
      return byLibrary;
    }
    const counts = await Promise.all(
      collections.map(async (c) => {
        try {
          const vars = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key);
          return vars ? vars.length : 0;
        } catch (e) {
          sink("library collection '" + c.name + "': variables could not be listed (" + errMsg(e) + ") \u2014 count omitted");
          return void 0;
        }
      })
    );
    for (const [i, c] of collections.entries()) {
      const lib = c.libraryName || UNKNOWN_LIBRARY;
      const entry = { key: c.key, name: c.name };
      const count2 = counts[i];
      if (count2 !== void 0) entry.variableCount = count2;
      const list = byLibrary.get(lib);
      if (list) list.push(entry);
      else byLibrary.set(lib, [entry]);
    }
    return byLibrary;
  }
  async function listLibraries() {
    const warnings = [];
    const sink = (m) => warnings.push(m);
    const [varsByLibrary, components2] = await Promise.all([
      libraryVariableCollections(sink),
      collectLibraryComponents(sink).catch((e) => {
        sink("library component scan failed (" + errMsg(e) + ") \u2014 component counts are missing, variable collections below are unaffected");
        return [];
      })
    ]);
    const compBySource = /* @__PURE__ */ new Map();
    for (const c of components2) {
      const src = c.source || UNKNOWN_LIBRARY;
      compBySource.set(src, (compBySource.get(src) || 0) + 1);
    }
    const libraries = [];
    const localCollections = [];
    try {
      const [colls, vars] = await Promise.all([
        figma.variables.getLocalVariableCollectionsAsync(),
        figma.variables.getLocalVariablesAsync()
      ]);
      const perColl = /* @__PURE__ */ new Map();
      for (const v of vars) perColl.set(v.variableCollectionId, (perColl.get(v.variableCollectionId) || 0) + 1);
      for (const c of colls) localCollections.push({ key: c.key || c.id, name: c.name, variableCount: perColl.get(c.id) || 0 });
    } catch (e) {
      sink("local variable collections could not be listed (" + errMsg(e) + ")");
    }
    libraries.push({
      key: figma.fileKey || "local",
      name: figma.root && figma.root.name || "(this file)",
      kind: "local",
      variableCollections: localCollections,
      // no componentCount: local components are enumerated properly by the design-system catalog
      note: "this file \u2014 its local components are listed in full by the design-system export, not counted here"
    });
    const seenSources = /* @__PURE__ */ new Set();
    for (const [libName, collections] of varsByLibrary) {
      seenSources.add(libName);
      const componentCount = compBySource.get(libName);
      const firstCollection = collections[0];
      libraries.push({
        key: firstCollection ? firstCollection.key : libName,
        // libraries themselves have no key — a collection key is the closest stable handle
        name: libName,
        kind: "library",
        variableCollections: collections,
        ...ifDefined("componentCount", componentCount),
        note: componentCount === void 0 ? "variable collections are complete; component attribution is impossible via the API \u2014 any components from this library are counted under '" + UNKNOWN_LIBRARY + "'" : "componentCount counts components USED IN THIS FILE (attributed by the local registry), not everything the library offers \u2014 library components cannot be enumerated"
      });
    }
    for (const [source, count2] of compBySource) {
      if (seenSources.has(source)) continue;
      libraries.push({
        key: source,
        name: source,
        kind: "library",
        variableCollections: [],
        componentCount: count2,
        note: source === UNKNOWN_LIBRARY ? "components consumed from published libraries that the API cannot attribute to a source (only VARIABLES carry a libraryName). componentCount counts DISTINCT components USED IN THIS FILE, not what any library offers." : "componentCount counts components USED IN THIS FILE (attributed by the local registry), not everything the library offers"
      });
    }
    return { exportedAt: exportedAt(), ...ifDefined("file", figma.root && figma.root.name || void 0), libraries, warnings };
  }

  // src/components.ts
  function componentVisuals(node) {
    return nodeVisuals(node, { w: node.width, h: node.height });
  }
  function variantValues(main) {
    try {
      if (main.variantProperties && Object.keys(main.variantProperties).length) return { ...main.variantProperties };
    } catch (e) {
    }
    const name = main.name || "";
    const out = {};
    for (const part of name.split(",")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      if (k && v) out[k] = v;
    }
    return nonEmpty(out);
  }
  var VARIANT_WALK_DEPTH = 3;
  function serializeVariant(main) {
    return serialize(main, 60 - VARIANT_WALK_DEPTH, void 0, void 0, void 0, "none");
  }
  async function collectComponentCatalog(hygiene, asLibrary) {
    const variantVisuals = run().reads.variantVisuals;
    const components2 = [];
    const pendingPublish = [];
    const seenNames = /* @__PURE__ */ new Set();
    const variantsBySet = /* @__PURE__ */ new Map();
    const entriesBySetId = /* @__PURE__ */ new Map();
    const standalone = [];
    const prevSkip = figma.skipInvisibleInstanceChildren;
    try {
      try {
        figma.skipInvisibleInstanceChildren = true;
      } catch (e) {
      }
      const catalogPages = figma.root.children;
      let catalogIndex = 0;
      for (const page of catalogPages) {
        checkCancelled();
        enterPage("design-system", ++catalogIndex, catalogPages.length, page.name, page.id, { components: components2.length });
        let nodes = [];
        try {
          nodes = page.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] });
        } catch (e) {
          run().warn("component catalog: page '" + page.name + "' could not be traversed (" + errMsg(e) + ") \u2014 its components are missing");
          continue;
        }
        for (const n of nodes) {
          if (n.type === "COMPONENT" && n.parent && n.parent.type === "COMPONENT_SET") {
            if (variantVisuals) {
              const list = variantsBySet.get(n.parent.id);
              if (list) list.push(n);
              else variantsBySet.set(n.parent.id, [n]);
            }
            continue;
          }
          const entry = { name: n.name, id: n.id, type: n.type, page: page.name, pageId: page.id };
          if (n.description) entry.description = n.description;
          if (n.remote) entry.remote = true;
          if (n.key) entry.key = n.key;
          if (isList(n.documentationLinks) && n.documentationLinks.length) entry.docs = n.documentationLinks.map((d) => d.uri).filter(Boolean);
          try {
            const defs = n.componentPropertyDefinitions;
            if (defs && Object.keys(defs).length) {
              const props = {};
              entry.props = props;
              let variantCombos = 1;
              const defEntries = Object.entries(defs);
              const boundPerKey = await Promise.all(defEntries.map(([, d]) => resolveBoundMap(d.boundVariables)));
              for (const [i, [k, d]] of defEntries.entries()) {
                const p = { key: k, type: propType(d.type) };
                if (d.type === "VARIANT") {
                  if (d.variantOptions !== void 0) p.options = d.variantOptions;
                  variantCombos *= d.variantOptions ? d.variantOptions.length : 1;
                }
                if (d.defaultValue !== void 0) p.default = d.defaultValue;
                if ((d.type === "INSTANCE_SWAP" || d.type === "SLOT") && Array.isArray(d.preferredValues) && d.preferredValues.length) {
                  p.preferredValues = d.preferredValues.map((v) => ({ type: v.type, key: v.key }));
                }
                if (d.description) p.description = d.description;
                if (d.type === "SLOT" && d.slotSettings) {
                  const ss = d.slotSettings;
                  const slot = {};
                  if (typeof ss.stretchChildOnInsert === "boolean") slot.stretchChildOnInsert = ss.stretchChildOnInsert;
                  if (typeof ss.displayEmptyByDefault === "boolean") slot.displayEmptyByDefault = ss.displayEmptyByDefault;
                  if (typeof ss.minChildren === "number") slot.minChildren = ss.minChildren;
                  if (typeof ss.maxChildren === "number") slot.maxChildren = ss.maxChildren;
                  if (typeof ss.allowPreferredValuesOnly === "boolean") slot.allowPreferredValuesOnly = ss.allowPreferredValuesOnly;
                  putNonEmpty(p, "slotSettings", slot);
                }
                const dbv = boundPerKey[i];
                if (dbv) p.tokens = dbv;
                props[propName(k)] = p;
              }
              if (variantCombos > 30) hygiene.push("variant explosion: '" + n.name + "' has " + variantCombos + " combinations (>30 \u2014 consider boolean/instance-swap props)");
            }
          } catch (e) {
            run().warn("component '" + n.name + "': property definitions unreadable (" + errMsg(e) + ") \u2014 props omitted");
          }
          if (/^(Component|Frame)\s*\d+$/.test(n.name)) hygiene.push("unnamed component: '" + n.name + "'");
          if (seenNames.has(n.name)) hygiene.push("duplicate component name: '" + n.name + "'");
          seenNames.add(n.name);
          try {
            const visuals = await componentVisuals(n);
            if (visuals) entry.visuals = visuals;
          } catch (e) {
            run().warn("component '" + n.name + "': visuals unreadable (" + errMsg(e) + ") \u2014 visuals omitted");
          }
          if (asLibrary) pendingPublish.push({ entry, node: n });
          if (variantVisuals && n.type === "COMPONENT_SET") entriesBySetId.set(n.id, entry);
          if (variantVisuals && n.type === "COMPONENT") standalone.push({ entry, node: n });
          components2.push(entry);
        }
      }
    } finally {
      try {
        figma.skipInvisibleInstanceChildren = prevSkip;
      } catch (e) {
      }
    }
    for (const { entry, node: n } of standalone) {
      try {
        const node = await serializeVariant(n);
        if (node) entry.node = node;
      } catch (e) {
        checkCancelled();
        run().warn("component '" + n.name + "': visuals unreadable (" + errMsg(e) + ") \u2014 node tree omitted");
      }
    }
    if (variantVisuals && variantsBySet.size) {
      for (const [setId, variants] of variantsBySet) {
        const entry = entriesBySetId.get(setId);
        if (!entry) continue;
        const out = [];
        for (const v of variants) {
          try {
            const node = await serializeVariant(v);
            const o = { id: v.id, name: v.name };
            if (v.key) o.key = v.key;
            const values2 = variantValues(v);
            if (values2) o.values = values2;
            if (node) o.node = node;
            out.push(o);
          } catch (e) {
            checkCancelled();
            run().warn("component '" + v.name + "': variant visuals unreadable (" + errMsg(e) + ") \u2014 omitted");
          }
        }
        if (out.length) entry.variants = out;
      }
    }
    if (pendingPublish.length) {
      const statuses = await Promise.all(pendingPublish.map((p) => publishOf(p.node)));
      for (const [i, p] of pendingPublish.entries()) {
        const s = statuses[i];
        if (s) p.entry.publish = s;
      }
    }
    return components2;
  }
  async function publishOf(o) {
    try {
      if (!o || typeof o.getPublishStatusAsync !== "function") return void 0;
      const s = await o.getPublishStatusAsync();
      return s ? String(s).toLowerCase() : void 0;
    } catch (e) {
      return void 0;
    }
  }
  async function buildDesignSystem(opts) {
    const asLibrary = !!(opts && opts.asLibrary);
    const safeList = async (fn) => {
      try {
        return await fn();
      } catch (e) {
        return [];
      }
    };
    const [paint, text, effect, grid, animation] = await Promise.all([
      safeList(() => figma.getLocalPaintStylesAsync()),
      safeList(() => figma.getLocalTextStylesAsync()),
      safeList(() => figma.getLocalEffectStylesAsync()),
      safeList(() => figma.getLocalGridStylesAsync ? figma.getLocalGridStylesAsync() : Promise.resolve([])),
      safeList(() => figma.getLocalCustomAnimationStylesAsync ? figma.getLocalCustomAnimationStylesAsync() : Promise.resolve([]))
    ]);
    const hygiene = [];
    await loadAllPages("component catalog may be incomplete", (m) => run().warn(m));
    const components2 = await collectComponentCatalog(hygiene, asLibrary);
    if (asLibrary) {
      hygiene.push(
        "library mode: this catalog is the COMPLETE set of components defined in this library file. Publish status is per-object (publish: current | changed | unpublished); Figma exposes no way to list what the last PUBLISHED snapshot contained, so a component deleted here but still live in the library is not visible."
      );
    } else try {
      const seenKeys = new Set(components2.map((c) => c.key).filter(Boolean));
      const remote = await collectLibraryComponents((m) => run().warn(m));
      let added = 0;
      for (const entry of remote) {
        if (seenKeys.has(entry.key)) continue;
        seenKeys.add(entry.key);
        components2.push(entry);
        added++;
      }
      if (added) {
        hygiene.push(
          added + ' component(s) in this catalog come from a published LIBRARY, not this file \u2014 flagged remote:true. Entries with derivedFrom:"instances" have props INFERRED from the instances present here (a sample, not the complete set).'
        );
      }
    } catch (e) {
      run().warn("library component catalog failed (" + errMsg(e) + ") \u2014 components consumed from published libraries are missing from the catalog");
    }
    let colorProfile;
    try {
      if (figma.root && figma.root.documentColorProfile) colorProfile = String(figma.root.documentColorProfile).toLowerCase();
    } catch (e) {
    }
    const styleMeta = async (s) => {
      const m = {};
      if (s.key) m.key = s.key;
      if (s.id) m.id = s.id;
      if (s.remote) m.remote = true;
      if (isList(s.documentationLinks) && s.documentationLinks.length) {
        m.docs = s.documentationLinks.map((d) => d.uri).filter(Boolean);
      }
      if (asLibrary) {
        const p = await publishOf(s);
        if (p) m.publish = p;
      }
      return m;
    };
    const localStyleIds = new Set([...paint, ...text, ...effect, ...grid, ...animation].map((s) => s.id));
    const usedLibraryStyles = asLibrary ? [] : (await Promise.all(run().styleName.ids().filter((id) => !localStyleIds.has(id)).map((id) => run().styleName.obj(id)))).filter((s) => !!s && s.remote === true);
    const libraryOf = (type) => usedLibraryStyles.filter((s) => s.type === type);
    if (usedLibraryStyles.length) {
      hygiene.push(
        usedLibraryStyles.length + " style(s) used by this file come from a published LIBRARY, not this file \u2014 included with remote:true (getLocal*StylesAsync cannot enumerate them; only the styles this pull reached are here, and nothing was imported)"
      );
    }
    const catalogRows = async (list, toIr) => {
      const rows = await Promise.all(list.map(async (s) => {
        try {
          return await toIr(s);
        } catch (e) {
          if (!s.remote) throw e;
          run().warn("library style '" + s.name + "': values unreadable (" + errMsg(e) + ") \u2014 omitted from the style catalog");
          return null;
        }
      }));
      return rows.filter((r) => r !== null);
    };
    const [paintStyles, textStyles, effectStyles] = await Promise.all([
      // Paint styles carry their ACTUAL colors, not just a name.
      // `tokens` (boundVariables) was read for TEXT styles only, so a paint style bound to a color
      // variable silently lost that link — the binding is what makes it a token rather than a hex.
      catalogRows([...paint, ...libraryOf("PAINT")], async (s) => ({ name: s.name, ...ifDefined("paints", await simplifyFills(s.paints)), ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)), ...ifDefined("description", s.description || void 0), ...await styleMeta(s) })),
      catalogRows([...text, ...libraryOf("TEXT")], async (s) => ({
        name: s.name,
        size: s.fontSize,
        font: s.fontName && s.fontName.family,
        weight: s.fontName && s.fontName.style,
        ...ifDefined("lineHeight", lineH(s.lineHeight)),
        ...ifDefined("letterSpacing", letterS(s.letterSpacing)),
        ...ifDefined("case", s.textCase && s.textCase !== "ORIGINAL" ? s.textCase.toLowerCase() : void 0),
        ...ifDefined("decoration", s.textDecoration && s.textDecoration !== "NONE" ? s.textDecoration.toLowerCase() : void 0),
        ...ifDefined("paragraphSpacing", s.paragraphSpacing || void 0),
        ...ifDefined("paragraphIndent", s.paragraphIndent || void 0),
        ...ifDefined("leadingTrim", s.leadingTrim && s.leadingTrim !== "NONE" ? String(s.leadingTrim).toLowerCase() : void 0),
        ...ifDefined("listSpacing", s.listSpacing || void 0),
        // TextStyle.textWrapStyle (Plugin API 2026-08-14) — AUTO | BALANCE | PRETTY; AUTO is the
        // default and is skipped. Maps 1:1 onto CSS `text-wrap`. Same read as text.ts's per-node
        // one, minus the mixed guard: a TextStyle is uniform by definition.
        ...ifDefined("textWrap", s.textWrapStyle && s.textWrapStyle !== "AUTO" ? String(s.textWrapStyle).toLowerCase() : void 0),
        ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)),
        ...ifDefined("description", s.description || void 0),
        ...await styleMeta(s)
      })),
      catalogRows([...effect, ...libraryOf("EFFECT")], async (s) => ({ name: s.name, ...ifDefined("effects", await simplifyEffects(s.effects)), ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)), ...ifDefined("description", s.description || void 0), ...await styleMeta(s) }))
    ]);
    const styles = {
      paint: paintStyles,
      text: textStyles,
      effect: effectStyles,
      // Layout-grid styles (column/row grids) — the responsive grid tokens, fanned out like their three siblings.
      grid: await catalogRows([...grid, ...libraryOf("GRID")], async (s) => ({
        name: s.name,
        ...ifDefined("grids", Array.isArray(s.layoutGrids) ? await simplifyGrids(s.layoutGrids) : void 0),
        ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)),
        ...ifDefined("description", s.description || void 0),
        ...await styleMeta(s)
      })),
      // Custom animation styles: the Figma animations each one contains (CustomAnimationStyle.
      // animationEntries), in the same compact form a node's applied animation style takes (motion.ts).
      // Their props can bind EASING variables, so they resolve before dumpVariables too.
      animation: await catalogRows([...animation, ...libraryOf("CUSTOM_ANIMATION")], async (s) => ({
        name: s.name,
        ...ifDefined("entries", await customAnimationEntries(s)),
        ...ifDefined("description", s.description || void 0),
        ...await styleMeta(s)
      }))
    };
    const vars = await dumpVariables(opts);
    let source;
    if (asLibrary) {
      let fileKey;
      try {
        if (typeof figma.fileKey !== "undefined") fileKey = figma.fileKey || void 0;
      } catch (e) {
      }
      if (!fileKey) hygiene.push("figma.fileKey unavailable \u2014 the library output directory falls back to a name slug, so a RENAMED library will land in a new directory");
      source = {
        role: "library",
        ...ifDefined("libraryName", opts && opts.asLibrary || figma.root && figma.root.name || void 0),
        ...ifDefined("fileKey", fileKey),
        collectionKeys: vars.collections.map((c) => c.key).filter((k) => !!k)
      };
    }
    return {
      exportedAt: exportedAt(),
      ...ifDefined("file", figma.root && figma.root.name || void 0),
      ...ifDefined("source", source),
      ...ifDefined("colorProfile", colorProfile),
      // legacy | srgb | display_p3 — whether emitted colors should be sRGB or wide-gamut
      collections: vars.collections,
      variables: vars.variables,
      styles,
      components: components2,
      hygiene: vars.hygiene.concat(hygiene)
      // variable hygiene first, then component hygiene
    };
  }

  // src/collect.ts
  async function serializeWithRefs(node, underHidden) {
    const tree = await serialize(node, 0, void 0, underHidden);
    if (!tree) return { tree: null };
    const [ref2, dev, modes] = await Promise.all([
      rootRead(tree, "reference image", () => collectReference(node)),
      rootRead(tree, "dev resources", () => devResources(node)),
      tree.unreadable === void 0 ? rootRead(tree, "effective variable modes (`resolvedModes`)", () => resolvedModes(node)) : void 0
    ]);
    checkCancelled();
    if (modes) tree.resolvedModes = modes;
    return { tree, ...ifDefined("ref", ref2 || void 0), ...ifDefined("dev", dev || void 0) };
  }
  async function rootRead(tree, what, read) {
    try {
      return await read();
    } catch (e) {
      checkCancelled();
      run().warnKind(what + " unavailable", tree.name + " (" + tree.id + "): " + errMsg(e));
      return void 0;
    }
  }
  function hiddenAncestor(node) {
    for (let p = node.parent; p && p.type !== "PAGE" && p.type !== "DOCUMENT"; p = p.parent) {
      if ("visible" in p && p.visible === false) return true;
    }
    return false;
  }
  async function rootTree(r, node) {
    const self = readOr(() => "visible" in node && node.visible === false, false);
    const underHidden = readOr(() => hiddenAncestor(node), false);
    if (self || underHidden) {
      r.warn("'" + readOr(() => node.name, "(unnamed)") + "' (" + node.id + ") is hidden " + (self ? "itself" : "under a hidden ancestor") + ' \u2014 its graphics are not exported (assetSkipped:"hidden") and its reference image may be blank');
    }
    const { tree, ref: ref2, dev } = await serializeWithRefs(node, underHidden);
    if (!tree) return null;
    if (ref2) tree.reference = ref2;
    if (dev) tree.devResources = dev;
    return tree;
  }
  async function screenResult(r, title, fileBase, nodes, origin) {
    const variables = await dumpVariables();
    checkCancelled();
    const screen = { exportedAt: exportedAt(), screen: title, nodes, manifest: manifestOf(r) };
    const page = origin && origin.page;
    if (page) {
      screen.page = page.name;
      screen.pageId = page.id;
    }
    if (origin && origin.nodeId) screen.nodeId = origin.nodeId;
    const measurements = collectMeasurements(r, page ? [page] : void 0);
    if (measurements) screen.measurements = measurements;
    const out = { screenName: safe(fileBase), screen, variables, assets: r.assets.slice() };
    if (page) {
      out.page = page.name;
      out.pageId = page.id;
    }
    if (origin && origin.nodeId) out.nodeId = origin.nodeId;
    return out;
  }
  function summarize(nd) {
    const o = { name: nd.name, id: nd.id, type: nd.type };
    if ("width" in nd) {
      o.w = Math.round(nd.width);
      o.h = Math.round(nd.height);
    }
    if ("visible" in nd && nd.visible === false) o.hidden = true;
    if ("children" in nd) {
      try {
        o.childCount = nd.children.length;
      } catch (e) {
      }
    }
    return o;
  }
  function collisionGroups(rows) {
    const by = /* @__PURE__ */ new Map();
    for (const r of rows) {
      if (typeof r.w !== "number") continue;
      const k = JSON.stringify([r.name, r.w, r.h]);
      const g = by.get(k);
      if (g) g.push(r);
      else by.set(k, [r]);
    }
    return Array.from(by.values()).filter((g) => g.length > 1);
  }
  function collisionNote(g, what, tellBy) {
    const first2 = g[0];
    const name = first2 ? first2.name : "";
    const size2 = first2 ? first2.w + "\xD7" + first2.h : "";
    return g.length + " " + what + " share name '" + name + "' and size " + size2 + " \u2014 told apart by " + tellBy + "; when those match too, `dtwin screenshot <id> --scale 0.25` each (" + g.map((r) => r.id).join(", ") + ")";
  }
  var TITLE_VISIT_CAP = 5e3;
  var TitleCapReached = class extends Error {
  };
  var TitleListingSpent = class extends Error {
  };
  function spend(b, fresh) {
    if (b.listing && b.listing.spent) {
      if (!b.soft) throw new TitleListingSpent();
      return false;
    }
    if (++b.visits > b.cap) {
      if (!b.soft) throw new TitleCapReached();
      b.capped = true;
      return false;
    }
    if (fresh && b.listing && ++b.listing.reads > b.listing.cap) {
      b.listing.spent = true;
      if (!b.soft) throw new TitleListingSpent();
      return false;
    }
    return true;
  }
  function liveWalkNode(n, ref2) {
    let src;
    const kids2 = [];
    const children = {
      [Symbol.iterator]: () => {
        let i = 0;
        return {
          next: () => {
            if (!src) src = "children" in n ? n.children : [];
            const c = src[i];
            if (!c || !spend(ref2.budget, !kids2[i])) return { done: true, value: void 0 };
            const w = kids2[i] || (kids2[i] = liveWalkNode(c, ref2));
            i++;
            return { done: false, value: w };
          }
        };
      }
    };
    return {
      name: n.name,
      type: n.type,
      hidden: "visible" in n && n.visible === false,
      get text() {
        return n.type === "TEXT" ? n.characters : "";
      },
      // read only when a walker hits a TEXT
      children
    };
  }
  function rowWalk(node) {
    const ref2 = { budget: { visits: 0, cap: TITLE_VISIT_CAP } };
    return { root: liveWalkNode(node, ref2), ref: ref2 };
  }
  function titleOf(w, listing) {
    w.ref.budget = { visits: 1, cap: TITLE_VISIT_CAP, listing };
    try {
      return deriveTitle(w.root);
    } catch (e) {
      if (!(e instanceof TitleCapReached)) throw e;
    }
    w.ref.budget.visits = 1;
    return firstText(w.root) || void 0;
  }
  var DISTINCT_TEXTS = 3;
  var DISTINCT_TEXT_CHARS = 60;
  var DISTINCT_TEXT_SCAN = 200;
  var DISTINCT_TEXT_LISTING_READS = 2e4;
  var oneLine = (t) => t.replace(/\s+/g, " ").trim();
  function titlesTellApart(g) {
    const titles = g.map((r) => r.title);
    return titles.every((t) => !!t) && new Set(titles).size === g.length;
  }
  function addDistinctTexts(g, walks, listing, sink) {
    let skipped = 0;
    const textsOf3 = g.map((row) => {
      const w = walks.get(row.id);
      if (!w) return { texts: /* @__PURE__ */ new Set(), cut: false };
      if (listing.spent) {
        skipped++;
        return void 0;
      }
      const budget = { visits: 1, cap: TITLE_VISIT_CAP, soft: true, listing };
      w.ref.budget = budget;
      const texts = collectTexts(w.root, DISTINCT_TEXT_SCAN).map(oneLine).filter((t) => t && !PLACEHOLDER_TEXT.has(t.toLowerCase()));
      if (listing.spent) {
        skipped++;
        return { texts: new Set(texts), cut: true };
      }
      if (budget.capped) sink("`distinctTexts` for '" + row.name + "' (" + row.id + ") read only its first " + TITLE_VISIT_CAP + " nodes");
      return { texts: new Set(texts), cut: false };
    });
    if (skipped) return g.filter((row) => walks.has(row.id)).map((row) => row.id);
    g.forEach((row, i) => {
      const mine = textsOf3[i];
      if (!mine || mine.cut) return;
      const others = textsOf3.filter((o, j) => j !== i && !!o).map((o) => o.texts);
      const unique = [];
      const notCommon = [];
      for (const t of mine.texts) {
        if (others.every((o) => !o.has(t))) unique.push(t);
        else if (others.some((o) => !o.has(t))) notCommon.push(t);
      }
      const picked = unique.concat(notCommon).slice(0, DISTINCT_TEXTS).map((t) => Array.from(t).slice(0, DISTINCT_TEXT_CHARS).join(""));
      if (picked.length) row.distinctTexts = picked;
    });
    return [];
  }
  function newCollisionBudgets() {
    return { distinct: { reads: 0, cap: DISTINCT_TEXT_LISTING_READS }, titles: { reads: 0, cap: TITLE_LISTING_READS }, noDistinct: [], noTitle: [] };
  }
  var TITLE_LISTING_READS = 2e4;
  function tellCollisionsApart(rows, nodes, b, sink, note) {
    for (const g of collisionGroups(rows)) {
      const walks = /* @__PURE__ */ new Map();
      for (const row of g) {
        const nd = nodes.find((k) => k.id === row.id);
        if (!nd) continue;
        const w = rowWalk(nd);
        walks.set(row.id, w);
        if (b.titles.spent) {
          b.noTitle.push(row.id);
          continue;
        }
        try {
          const t = titleOf(w, b.titles);
          if (t) row.title = t;
        } catch (e) {
          if (e instanceof TitleListingSpent) {
            b.noTitle.push(row.id);
            continue;
          }
          if (!(e instanceof TitleCapReached)) throw e;
          sink("no title for '" + row.name + "' (" + row.id + "): more than " + TITLE_VISIT_CAP + " nodes to search");
        }
      }
      if (!titlesTellApart(g)) b.noDistinct.push(...addDistinctTexts(g, walks, b.distinct, sink));
      sink(note(g));
    }
  }
  var someIds = (ids) => ids.length + " row(s) (" + ids.slice(0, 6).join(", ") + (ids.length > 6 ? ", \u2026" : "") + ")";
  function skippedNotes(b, sink, untitledHint) {
    if (b.noTitle.length) sink("`title` skipped for " + someIds(b.noTitle) + ": the listing's budget of " + TITLE_LISTING_READS + " node reads for titles ran out \u2014 " + untitledHint);
    if (b.noDistinct.length) sink("`distinctTexts` skipped for " + someIds(b.noDistinct) + ": the listing's budget of " + DISTINCT_TEXT_LISTING_READS + " node reads ran out, and a group with a row not read in full gets none");
  }
  async function loadPageSafely(page, sink, what) {
    if (typeof page.loadAsync !== "function") return false;
    try {
      await page.loadAsync();
    } catch (e) {
      sink("page '" + page.name + "' failed to load" + (what ? " " + what : "") + ": " + errMsg(e));
      return false;
    }
    return true;
  }
  function pageChildren(page, sink, consequence) {
    try {
      return page.children;
    } catch (e) {
      sink("page '" + page.name + "' could not be read (not loaded) \u2014 " + consequence + ": " + errMsg(e));
      return null;
    }
  }
  async function findNodeById(nodeId, sink) {
    let node = await figma.getNodeByIdAsync(nodeId);
    if (!node) {
      for (const page of figma.root.children) {
        if (!await loadPageSafely(page, sink, "during node lookup")) continue;
        node = await figma.getNodeByIdAsync(nodeId);
        if (node) break;
      }
    }
    if (!node) throw new Error("Node " + nodeId + " is not in the open file \u2014 open the Figma file this link points to, then retry.");
    return node;
  }
  function resolvePages(wanted2, all) {
    const avail = () => all.map((p) => `${p.id} ${JSON.stringify(p.name)}`).join("\n  ");
    const pick = (sel, matches, how) => {
      if (matches.length > 1) {
        throw new Error(`page name ${JSON.stringify(sel)} is ambiguous (${matches.length} pages ${how}) \u2014 use its id. Available pages:
  ${avail()}`);
      }
      const only = matches[0];
      return only === void 0 ? null : only;
    };
    const resolveOne = (sel) => {
      const byId = all.find((p) => p.id === sel);
      if (byId) return byId;
      const exact = pick(sel, all.filter((p) => p.name === sel), "share it");
      if (exact) return exact;
      const ci = pick(sel, all.filter((p) => p.name.trim().toLowerCase() === sel.toLowerCase()), "match ignoring case");
      if (ci) return ci;
      throw new Error(`no page matches ${JSON.stringify(sel)}. Available pages:
  ${avail()}`);
    };
    const picked = [];
    for (const sel of wanted2) {
      const p = resolveOne(sel);
      if (!picked.some((x) => x.id === p.id)) picked.push(p);
    }
    return picked;
  }
  var CSS_AUTO_NODE_CAP = 60;
  function subtreeIsSmall(node) {
    return readOr(() => countsUpTo(node, CSS_AUTO_NODE_CAP), false);
  }
  function countsUpTo(node, cap) {
    let count2 = 0;
    const stack = [node];
    while (stack.length) {
      const n = stack.pop();
      if (++count2 > cap) return false;
      if (n && "children" in n && isList(n.children)) {
        for (const c of n.children) stack.push(c);
      }
    }
    return true;
  }
  function autoCss(opts, node) {
    const o = { ...opts };
    if (o.css === void 0 && subtreeIsSmall(node)) o.css = true;
    return o;
  }
  var DEFAULT_PAGE_BG = ["#ffffff", "#f5f5f5", "#e5e5e5"];
  function isDefaultBg(f) {
    if (!f) return true;
    const only = f[0];
    return f.length === 1 && only !== void 0 && only.type === "solid" && DEFAULT_PAGE_BG.indexOf(only.color) !== -1;
  }
  async function pageBackground(page) {
    const out = {};
    const bg = await simplifyFills(page.backgrounds);
    if (bg && !isDefaultBg(bg)) out.background = bg;
    const proto = await simplifyFills(page.prototypeBackgrounds);
    if (proto && !isDefaultBg(proto)) out.prototypeBackground = proto;
    return nonEmpty(out);
  }
  function countNodes(tree) {
    let n = 1;
    const kids2 = tree.children;
    if (Array.isArray(kids2)) for (const k of kids2) n += countNodes(k);
    return n;
  }
  function collectMeasurements(r, pages) {
    if (!r.reads.measurements) return void 0;
    const targets = pages && pages.length ? pages : [figma.currentPage];
    const out = [];
    for (const page of targets) {
      if (typeof page.getMeasurements !== "function") continue;
      try {
        const ms = page.getMeasurements();
        if (!Array.isArray(ms) || !ms.length) continue;
        const side2 = (e) => e ? { nodeId: e.node && e.node.id, side: e.side } : void 0;
        for (const m of ms) {
          const o = { page: page.name, pageId: page.id, ...ifDefined("start", side2(m.start)), ...ifDefined("end", side2(m.end)) };
          if (m.freeText) o.text = m.freeText;
          if (m.offset != null) o.offset = m.offset;
          out.push(o);
        }
      } catch (e) {
        r.warn("measurements unavailable for page '" + page.name + "': " + errMsg(e));
      }
    }
    return out.length ? out : void 0;
  }
  async function withAllInstanceChildren(read) {
    const previous = figma.skipInvisibleInstanceChildren;
    try {
      figma.skipInvisibleInstanceChildren = false;
      return await read();
    } finally {
      figma.skipInvisibleInstanceChildren = previous;
    }
  }
  async function collectSelection(opts) {
    return withAllInstanceChildren(() => collectSelectionTree(opts));
  }
  function unreadableRoot(nodes) {
    return new Error("Figma could not read " + nodes.map((n) => "'" + n.name + "' (" + n.id + "): " + n.unreadable).join("; ") + " \u2014 nothing was exported. Fix the layer in Figma, then pull again.");
  }
  async function collectSelectionTree(opts) {
    const r = claimRun();
    const sel = figma.currentPage.selection;
    const first2 = sel[0];
    if (!first2) throw new Error("Select at least one frame first.");
    r.useReads(sel.length === 1 ? autoCss(opts, first2) : opts);
    const nodes = [];
    for (const nd of sel) {
      const tree = await rootTree(r, nd);
      if (tree) nodes.push(tree);
    }
    if (nodes.length && nodes.every((n) => n.unreadable !== void 0)) throw unreadableRoot(nodes);
    const name = nodes[0] ? nodes[0].name : first2.name;
    return screenResult(r, sel.length === 1 ? name : "selection", name, nodes, { page: figma.currentPage, nodeId: first2.id });
  }
  function pageOf(node) {
    let n = node;
    while (n && n.type !== "PAGE") n = n.parent;
    return n && n.type === "PAGE" ? n : null;
  }
  async function collectNode(rawId, opts) {
    return withAllInstanceChildren(() => collectNodeTree(rawId, opts));
  }
  async function collectNodeTree(rawId, opts) {
    const r = claimRun();
    const nodeId = toNodeId(rawId);
    if (!nodeId) throw new Error(NO_NODE_ID);
    const node = await findNodeById(nodeId, r.warn);
    r.useReads(autoCss(opts, node));
    const page = readOr(() => pageOf(node), null);
    const tree = await rootTree(r, node);
    if (!tree) throw new Error("Node " + nodeId + " is hidden or not exportable.");
    if (tree.unreadable !== void 0) throw unreadableRoot([tree]);
    return screenResult(r, tree.name, tree.name, [tree], { page, nodeId });
  }
  async function collectScreenshot(rawId, opts) {
    return withAllInstanceChildren(() => collectScreenshotOf(rawId, opts));
  }
  async function collectScreenshotOf(rawId, opts) {
    const r = claimRun();
    const nodeId = toNodeId(rawId);
    if (!nodeId) throw new Error(NO_NODE_ID);
    const node = await findNodeById(nodeId, r.warn);
    const reference = await collectReference(node, opts);
    if (!reference) {
      throw new Error("Node " + nodeId + " could not be rendered (hidden, zero-size, or the export failed \u2014 see warnings).");
    }
    const size2 = "width" in node && "height" in node ? { w: round(node.width), h: round(node.height) } : {};
    return { id: node.id, name: node.name, type: node.type, ...size2, scale: referenceScale(node, opts), reference, manifest: manifestOf(r), assets: r.assets.slice() };
  }
  var TOP_LEVEL_TYPES = /* @__PURE__ */ new Set([
    "FRAME",
    "COMPONENT",
    "COMPONENT_SET",
    "INSTANCE",
    "GROUP",
    "SECTION",
    "TEXT",
    "RECTANGLE",
    "ELLIPSE",
    "POLYGON",
    "STAR",
    "LINE",
    "VECTOR",
    "BOOLEAN_OPERATION",
    "TABLE"
  ]);
  async function listPages(opts) {
    return withAllInstanceChildren(() => listPagesTree(opts));
  }
  async function listPagesTree(opts) {
    const depth = opts && opts.depth === 1 ? 1 : 2;
    const localWarnings = [];
    const sink = (m) => localWarnings.push(m);
    const roots = figma.root.children;
    const currentId = figma.currentPage && figma.currentPage.id;
    const pages = [];
    let frameCount = 0;
    const budgets = newCollisionBudgets();
    if (depth >= 2) {
      await Promise.all(roots.map((p) => loadPageSafely(p, sink, "\u2014 its frames may be missing")));
    }
    for (const page of roots) {
      const entry = { name: page.name, id: page.id };
      if (page.id === currentId) entry.current = true;
      if (depth >= 2) {
        const children = pageChildren(page, sink, "its frames are NOT listed");
        if (!children) {
          entry.unreadable = true;
          pages.push(entry);
          continue;
        }
        const frames = children.filter((nd) => TOP_LEVEL_TYPES.has(nd.type)).map(summarize);
        tellCollisionsApart(
          frames,
          children,
          budgets,
          sink,
          (g) => "page '" + page.name + "': " + collisionNote(g, "frames", "`title`/`childCount`/`distinctTexts`")
        );
        frameCount += frames.length;
        entry.frames = frames;
      }
      pages.push(entry);
    }
    skippedNotes(budgets, sink, "`dtwin list children <page id>` may title more (one page, its own budget); `dtwin screenshot <id> --scale 0.25` each for rows still untitled");
    return {
      exportedAt: exportedAt(),
      file: figma.root.name,
      depth,
      pages,
      manifest: { pages: pages.length, ...ifDefined("frames", depth >= 2 ? frameCount : void 0), warnings: localWarnings }
    };
  }
  async function listChildren(rawId) {
    return withAllInstanceChildren(() => listChildrenTree(rawId));
  }
  async function listChildrenTree(rawId) {
    const nodeId = toNodeId(rawId);
    if (!nodeId) throw new Error(NO_NODE_ID);
    const localWarnings = [];
    const sink = (m) => localWarnings.push(m);
    const node = await findNodeById(nodeId, sink);
    if (!("children" in node)) throw new Error("Node " + nodeId + " (" + node.type + ") is a leaf \u2014 it has no children to list.");
    if (node.type === "PAGE") await loadPageSafely(node, sink, "before listing its children");
    let kids2;
    try {
      kids2 = node.children;
    } catch (e) {
      throw new Error("Node " + nodeId + "'s children could not be read: " + errMsg(e));
    }
    const children = [];
    if (node.type === "DOCUMENT") {
      await Promise.all(kids2.map((p) => loadPageSafely(p, sink, "\u2014 hasChildren omitted")));
    }
    for (const nd of kids2) {
      const c = summarize(nd);
      if (c.childCount !== void 0) c.hasChildren = c.childCount > 0;
      children.push(c);
    }
    const budgets = newCollisionBudgets();
    tellCollisionsApart(children, kids2, budgets, sink, (g) => collisionNote(g, "children", "`title`/`childCount`/`distinctTexts`"));
    skippedNotes(budgets, sink, "`dtwin screenshot <id> --scale 0.25` each, or `dtwin list children <row id>` to look inside one with hasChildren: true");
    return {
      exportedAt: exportedAt(),
      id: node.id,
      name: node.name,
      type: node.type,
      children,
      manifest: { children: children.length, warnings: localWarnings }
    };
  }
  async function collectDesignSystemOnly(opts) {
    return withAllInstanceChildren(() => collectDesignSystemTree(opts));
  }
  function noteUnreadable(r, designSystem) {
    designSystem.hygiene.push(...r.warningLines().filter((w) => MARKED_KINDS.some((k) => w.indexOf(k) === 0)));
  }
  async function collectDesignSystemTree(opts) {
    const r = claimRun({ sourceBytes: false });
    r.useReads(opts);
    const designSystem = await buildDesignSystem();
    checkCancelled();
    noteUnreadable(r, designSystem);
    if ((designSystem.variables || []).some((v) => v && v.remote === true) || (designSystem.components || []).some((c) => c && c.remote === true) || Object.values(designSystem.styles).some((list) => list.some((s) => s.remote === true))) {
      designSystem.hygiene = [
        'design-system pull of a file that consumes libraries: library (remote) variables and styles are only the ones this pull reached \u2014 this is not the library\'s catalog; open the library file and run `dtwin pull --as-library "<name>"` for it.',
        ...Array.isArray(designSystem.hygiene) ? designSystem.hygiene : []
      ];
    }
    return { designSystem };
  }
  async function collectLibraryFile(opts) {
    return withAllInstanceChildren(() => collectLibraryTree(opts));
  }
  async function collectLibraryTree(opts) {
    const r = claimRun({ sourceBytes: false });
    r.useReads(opts);
    const asLibrary = opts && opts.asLibrary || figma.root && figma.root.name || "library";
    const designSystem = await buildDesignSystem({ asLibrary });
    checkCancelled();
    noteUnreadable(r, designSystem);
    designSystem.hygiene = [
      "library pull: this is the COMPLETE local catalog of '" + asLibrary + "' \u2014 variables, styles and components, with full per-mode values. It is a snapshot of the library file's CURRENT state, which is not necessarily what consumers see: `publish` reports each object's own status (current | changed | unpublished).",
      ...Array.isArray(designSystem.hygiene) ? designSystem.hygiene : []
    ];
    return { designSystem };
  }
  async function collectFull(opts) {
    return withAllInstanceChildren(() => collectFullTree(opts));
  }
  async function collectFullTree(opts) {
    const r = claimRun();
    r.useReads(opts);
    const allPages = !!(opts && opts.allPages);
    if (allPages) await loadAllPages("all-pages export may miss pages", r.warn);
    const rawWanted = opts && opts.page !== void 0 ? (Array.isArray(opts.page) ? opts.page : [opts.page]).map((s) => String(s).trim()) : [];
    if (rawWanted.length && rawWanted.every((s) => !s)) {
      r.warn("page selector was empty after trimming \u2014 ignored, exported " + (allPages ? "every page instead" : "the current page instead"));
    }
    const wanted2 = rawWanted.filter(Boolean);
    if (allPages && wanted2.length) {
      throw new Error("allPages and page select different scopes \u2014 pass only one (page:[ids] for a bounded pull, allPages for the whole file).");
    }
    let pages;
    if (allPages) {
      pages = figma.root.children;
    } else if (wanted2.length) {
      const picked = resolvePages(wanted2, figma.root.children);
      await Promise.all(picked.map((p) => loadPageSafely(p, r.warn, "")));
      pages = picked;
    } else {
      pages = [figma.currentPage];
    }
    const layers = [];
    const index = [];
    const flows = [];
    const pageSettings = [];
    let pageIndex = 0;
    for (const page of pages) {
      checkCancelled();
      enterPage("pages", ++pageIndex, pages.length, page.name, page.id, { nodes: r.stats.nodes, assets: r.assets.length });
      const children = pageChildren(page, r.warn, "its frames are missing from this export");
      if (!children) continue;
      const bg = await pageBackground(page);
      if (bg) pageSettings.push({ page: page.name, pageId: page.id, ...bg });
      if (isList(page.flowStartingPoints)) {
        for (const fp of page.flowStartingPoints) flows.push({ page: page.name, pageId: page.id, nodeId: fp.nodeId, name: fp.name });
      }
      const frames = [];
      for (const nd of children) {
        const type = readOr(() => nd.type, null);
        if (type === null || TOP_LEVEL_TYPES.has(type)) frames.push(nd);
        else if (readOr(() => nd.visible !== false, true)) r.warn("top-level " + type + " '" + readOr(() => nd.name, "(unnamed)") + "' on page '" + page.name + "' not exported (unhandled top-level type)");
      }
      for (const f of frames) {
        checkCancelled();
        const { tree, ref: ref2, dev } = await serializeWithRefs(f);
        if (tree) {
          layers.push({ name: tree.name, id: tree.id, page: page.name, pageId: page.id, tree, ...ifDefined("reference", ref2), ...ifDefined("devResources", dev) });
          index.push({
            name: tree.name,
            id: tree.id,
            type: tree.type,
            page: page.name,
            pageId: page.id,
            nodes: countNodes(tree),
            bytes: JSON.stringify(tree).length
          });
        }
        progress("pages", { nodes: r.stats.nodes, assets: r.assets.length });
      }
    }
    checkCancelled();
    progress("design-system", { nodes: r.stats.nodes, assets: r.assets.length }, true);
    const designSystem = await buildDesignSystem();
    checkCancelled();
    const measurements = collectMeasurements(r, pages);
    const layersDoc = {
      exportedAt: exportedAt(),
      // Three cases, not two. Folding an explicit --page into "current-page" left the consumer unable
      // to tell whether it got the page it asked for, next to a `page` field naming a page that was
      // never exported (the named page is loaded, NOT made current — so figma.currentPage is still
      // whatever the user happens to be looking at).
      scope: allPages ? "all-pages" : wanted2.length ? "page" : "current-page",
      // `pages.map(...)[0]` rather than `pages[0]?.name`: the plugin bundle is ES2019, which has no `?.`.
      ...ifDefined("page", allPages || pages.length !== 1 ? void 0 : pages.map((p) => p.name)[0]),
      ...ifDefined("pages", allPages || pages.length > 1 ? pages.map((p) => p.name) : void 0),
      ...ifDefined("flows", flows.length ? flows : void 0),
      ...ifDefined("pageSettings", pageSettings.length ? pageSettings : void 0),
      ...ifDefined("measurements", measurements || void 0),
      index,
      layers,
      manifest: manifestOf(r)
    };
    return { designSystem, layersDoc, assets: r.assets.slice() };
  }

  // ../bridge/src/review-card.ts
  function lineText(l) {
    return l.head + (l.rows.length ? ": " + l.rows.map(rowText).join(", ") : "") + (l.tail ? " \u2014 " + l.tail : "");
  }
  function rowText(r) {
    return (r.field ? r.field + " " : "") + (r.from !== void 0 ? r.from + " \u2192 " : "\u2192 ") + r.to;
  }
  var plural2 = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
  var isObj8 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var cut = (s, n = 40) => s.length > n ? s.slice(0, n - 1) + "\u2026" : s;
  function paintsText(v) {
    if (!v.length) return "none";
    const first2 = v[0];
    const one = isObj8(first2) ? typeof first2.color === "string" ? first2.color : first2.type === "image" ? "image" : isObj8(first2.tokens) && typeof first2.tokens.color === "string" ? "variable '" + first2.tokens.color + "'" : typeof first2.type === "string" ? first2.type : "paint" : "paint";
    return one + (v.length > 1 ? " +" + (v.length - 1) : "");
  }
  function valueText(field2, v) {
    if (v === void 0) return "\u2014";
    if (v === null) return "none";
    if (typeof v === "number") return field2 === "opacity" ? Math.round(v * 100) + "%" : String(Math.round(v * 100) / 100);
    if (typeof v === "boolean") return field2 === "hidden" ? v ? "hidden" : "shown" : v ? "on" : "off";
    if (typeof v === "string") return field2 === "text" || field2 === "characters" || field2 === "runs" ? "\u201C" + cut(v) + "\u201D" : cut(v);
    if (field2 === "runs" && Array.isArray(v)) return "\u201C" + cut(v.map((r) => isObj8(r) && typeof r.text === "string" ? r.text : "").join("")) + "\u201D in " + v.length + " styled run" + (v.length === 1 ? "" : "s");
    if (Array.isArray(v)) return field2 === "fills" || field2 === "strokes" || field2 === "paints" || field2 === "fill" ? paintsText(v) : cut(v.map((x) => valueText("", x)).join(", "));
    if (isObj8(v)) {
      if (typeof v.aliasOf === "string") return "alias of '" + v.aliasOf + "'";
      if (field2 === "box" && (typeof v.w === "number" || typeof v.h === "number")) return (typeof v.w === "number" ? v.w : "\u2026") + "\xD7" + (typeof v.h === "number" ? v.h : "\u2026");
      if (field2 === "strokes" && Array.isArray(v.paints)) return paintsText(v.paints) + (typeof v.weight === "number" ? ", " + v.weight + " px" : "");
      return cut(Object.keys(v).map((k) => k + " " + valueText(k, v[k])).join(", "));
    }
    return cut(String(v));
  }
  function oldText(field2, reads) {
    const seen = /* @__PURE__ */ new Set();
    for (const r of reads) {
      if (!r || !r.old || !(field2 in r.old)) return void 0;
      seen.add(valueText(field2, r.old[field2]));
    }
    if (!seen.size) return void 0;
    return seen.size === 1 ? [...seen][0] : "mixed";
  }
  function fieldRows(set, fields2, reads) {
    return fields2.map((f) => {
      const from = oldText(f, reads);
      return { field: f, to: valueText(f, set[f]), ...from !== void 0 ? { from } : {} };
    });
  }
  var named = (kind, r) => r && r.name ? kind + " '" + r.name + "'" : "A " + kind.toLowerCase();
  var followTail = (r) => r && typeof r.follows === "number" ? r.follows === 1 ? "1 layer follows" : r.follows ? r.follows + " layers follow" : "nothing uses it yet" : void 0;
  var mainHead = (r, kind = "layer") => "Main component '" + String(r.component) + "'" + (r.name && r.name !== r.component ? ", " + kind + " '" + r.name + "'" : "");
  var createdTail = (r) => (r && r.parent ? "inside '" + r.parent + "'" : "on the current page") + (r && r.component !== void 0 ? " (main component '" + r.component + "'; " + String(followTail(r)) + ")" : "");
  var createTail = (r) => r && r.updates !== void 0 ? "changes " + r.updates + " in place" + (followTail(r) ? "; " + String(followTail(r)) : "") : "new names are created, names the file has are updated";
  function cardLines(ops, reads = []) {
    const lines = [];
    const groups = /* @__PURE__ */ new Map();
    const group = (key, i, build) => {
      const g = groups.get(key);
      if (g) {
        g.ops.push(i);
        g.reads.push(reads[i]);
        return;
      }
      const fresh = { head: "", rows: [], ops: [i], reads: [reads[i]], build };
      groups.set(key, fresh);
      lines.push(fresh);
    };
    ops.forEach((o, i) => {
      const r = reads[i];
      switch (o.op) {
        case "patch": {
          if (!isPatchSet(o.set)) {
            lines.push({ head: "Layer change", rows: [], ops: [i] });
            return;
          }
          const set = { ...o.set };
          const checked = checkPatch(o.set).summary.fields;
          const fields2 = Object.keys(set).filter((k) => checked.indexOf(k) >= 0);
          if (r && r.component !== void 0) {
            const tail = followTail(r);
            lines.push({ head: mainHead(r), rows: fieldRows(set, fields2, [r]), ...tail ? { tail } : {}, ops: [i] });
            return;
          }
          group("patch " + JSON.stringify(o.set), i, (g) => {
            g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural2(g.ops.length, "layer");
            g.rows = fieldRows(set, fields2, g.reads);
          });
          return;
        }
        case "patchWhere": {
          const rule = checkRule({ ...o }, "op").rule;
          if (!rule || !isPatchSet(o.set)) {
            lines.push({ head: "Layers picked by a rule", rows: [], ops: [i] });
            return;
          }
          const set = { ...o.set };
          const checked = checkPatch(o.set).summary.fields;
          const fields2 = Object.keys(set).filter((k) => checked.indexOf(k) >= 0);
          const mixed = r && r.mixed ? r.mixed : [];
          const rows = fields2.map((f) => mixed.indexOf(f) >= 0 ? { field: f, from: "mixed", to: valueText(f, set[f]) } : fieldRows(set, [f], [r])[0] || { field: f, to: valueText(f, set[f]) });
          const count2 = r && typeof r.matched === "number" ? plural2(r.matched, "layer") : "Layers";
          const pages = r && r.pages ? r.pages : [];
          const shown4 = pages.slice(0, 3).map((p) => "'" + p.page + "' (" + p.count + ")").join(", ");
          const more = pages.length > 3 ? " and " + plural2(pages.length - 3, "more page") : "";
          lines.push({ head: count2 + " matching " + describeWhere(rule.where), rows, ...pages.length ? { tail: "on " + shown4 + more } : {}, ops: [i] });
          return;
        }
        case "setFill":
          if (r && r.component !== void 0) {
            const tail = followTail(r);
            const from = oldText("fill", [r]);
            lines.push({ head: mainHead(r), rows: [{ field: "fill", to: String(o.color), ...from !== void 0 ? { from } : {} }], ...tail ? { tail } : {}, ops: [i] });
            return;
          }
          group("fill " + String(o.color), i, (g) => {
            g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural2(g.ops.length, "layer");
            const from = oldText("fill", g.reads);
            g.rows = [{ field: "fill", to: String(o.color), ...from !== void 0 ? { from } : {} }];
          });
          return;
        case "setText":
          if (r && r.component !== void 0) {
            const tail = followTail(r);
            const from = oldText("text", [r]);
            lines.push({ head: mainHead(r, "text"), rows: [{ field: "text", to: valueText("text", o.text || ""), ...from !== void 0 ? { from } : {} }], ...tail ? { tail } : {}, ops: [i] });
            return;
          }
          group("text " + JSON.stringify(o.text), i, (g) => {
            g.head = g.ops.length === 1 ? named("Text", g.reads[0]) : plural2(g.ops.length, "text");
            const from = oldText("text", g.reads);
            g.rows = [{ field: "text", to: valueText("text", o.text || ""), ...from !== void 0 ? { from } : {} }];
          });
          return;
        case "setVariableMode":
        case "clearVariableMode": {
          const to = o.op === "clearVariableMode" ? "inherited" : "'" + String(o.mode) + "'";
          const row = { field: "'" + String(o.collection) + "' mode", to };
          if (r && r.component !== void 0) {
            const tail = followTail(r);
            lines.push({ head: mainHead(r), rows: [row], ...tail ? { tail } : {}, ops: [i] });
            return;
          }
          group("mode " + String(o.collection) + " " + to, i, (g) => {
            g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural2(g.ops.length, "layer");
            g.rows = [row];
          });
          return;
        }
        case "setReactions": {
          const list = isReactionList(o.reactions) ? o.reactions : [];
          const rowOf = (reads2) => {
            const had = /* @__PURE__ */ new Set();
            for (const x of reads2) {
              const n = x && x.old ? x.old.prototype : void 0;
              had.add(typeof n === "number" ? n ? plural2(n, "interaction") : "none" : "?");
            }
            const from = had.has("?") ? void 0 : had.size === 1 ? [...had][0] : "mixed";
            const first2 = reads2[0];
            return { field: "prototype", to: cut(reactionsText(list, first2 && first2.destinations ? first2.destinations : []), 160), ...from !== void 0 ? { from } : {} };
          };
          if (r && r.component !== void 0) {
            const tail = followTail(r);
            lines.push({ head: mainHead(r), rows: [rowOf([r])], ...tail ? { tail } : {}, ops: [i] });
            return;
          }
          group("reactions " + JSON.stringify(o.reactions), i, (g) => {
            g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural2(g.ops.length, "layer");
            g.rows = [rowOf(g.reads)];
          });
          return;
        }
        case "setFlowStart":
        case "clearFlowStart": {
          const to = o.op === "clearFlowStart" ? "none" : "'" + String(o.name) + "'";
          const was = r && r.old && "flow" in r.old ? r.old.flow : void 0;
          const from = was === void 0 ? void 0 : typeof was === "string" ? "'" + was + "'" : "none";
          lines.push({ head: named("Frame", r), rows: [{ field: "flow start", to, ...from !== void 0 ? { from } : {} }], ops: [i] });
          return;
        }
        case "setVariable": {
          const vals = o.value !== void 0 ? [["", o.value]] : isObj8(o.values) ? Object.entries(o.values) : [];
          const rows = vals.map(([mode, v]) => {
            const was = r && r.old ? mode === "" ? Object.values(r.old)[0] : r.old[mode] : void 0;
            return { field: mode, to: valueText("", v), ...was !== void 0 ? { from: valueText("", was) } : {} };
          });
          const tail = followTail(r);
          lines.push({ head: named("Variable", r), rows, ...tail ? { tail } : {}, ops: [i] });
          return;
        }
        case "setStyle": {
          const set = isStyleSet(o.set) ? { ...o.set } : {};
          const fields2 = isStyleSet(o.set) ? checkStyleSet(o.set).summary.fields : [];
          const tail = followTail(r);
          lines.push({ head: named("Style", r), rows: fieldRows(set, fields2, [r]), ...tail ? { tail } : {}, ops: [i] });
          return;
        }
        case "createTree": {
          const spec = o.tree;
          const { summary } = checkTree(o.tree);
          if (r && r.updates !== void 0) {
            const comp = componentRootOf(o.tree);
            const inMain = !comp && r.component !== void 0;
            const tail = comp || inMain ? followTail(r) : void 0;
            lines.push({ head: (comp ? "Updates component '" : inMain ? "Main component '" + String(r.component) + "': updates '" : "Updates '") + r.updates + "' in place", rows: [], ...tail ? { tail } : {}, ops: [i] });
            return;
          }
          const c = summary.component;
          const what = spec && spec.clone !== void 0 ? "New copy of a layer" + (spec.name !== void 0 ? " named '" + spec.name + "'" : "") : c ? c.type === "COMPONENT_SET" ? "New component set '" + c.name + "' (" + plural2(c.variants, "variant") + ")" : "New component '" + c.name + "'" : "New frame '" + (spec && spec.name ? spec.name : "Frame") + "'";
          const size2 = spec ? sizePhrase(spec) : "";
          const inside = summary.frames + summary.texts + summary.instances + summary.svgs + summary.clones - (c ? 0 : 1);
          const head = what + (size2 ? ", " + size2 : "") + (inside > 0 ? ", " + plural2(inside, "layer") + " inside" : "") + (summary.svgs ? " (" + plural2(summary.svgs, "SVG drawing") + ")" : "");
          const lands = r && r.lands ? "lands " + r.lands : void 0;
          lines.push({ head, rows: [], ...lands ? { tail: lands } : {}, ops: [i] });
          return;
        }
        case "createFrame": {
          const size2 = o.width && o.height ? ", " + o.width + "\xD7" + o.height : "";
          lines.push({ head: "New frame" + (o.name ? " '" + o.name + "'" : "") + size2 + (o.fill ? ", fill " + o.fill : ""), rows: [], tail: createdTail(r), ops: [i] });
          return;
        }
        case "createText":
          lines.push({ head: "New text " + valueText("text", o.text || "") + (o.fontSize ? ", size " + o.fontSize : ""), rows: [], tail: createdTail(r), ops: [i] });
          return;
        case "move": {
          const tail = r && r.component !== void 0 ? followTail(r) : void 0;
          lines.push({ head: (r && r.component !== void 0 ? "Main component '" + r.component + "': moves " : "Moves ") + (r && r.name ? "'" + r.name + "'" : "a layer") + (r && r.parent ? " into '" + r.parent + "'" : ""), rows: [], ...tail ? { tail } : {}, ops: [i] });
          return;
        }
        case "delete": {
          const inside = r && r.inside !== void 0 ? r.inside ? " and the " + plural2(r.inside, "layer") + " inside it" : "" : " and everything inside it";
          const theirs = r && r.existing ? " (" + (r.existing === 1 ? "an existing layer" : plural2(r.existing, "existing layer")) + ")" : "";
          const follows = r && r.component !== void 0 ? followTail(r) : void 0;
          lines.push({
            head: (r && r.component !== void 0 ? "Main component '" + r.component + "': deletes " : "Deletes ") + (r && r.name ? "'" + r.name + "'" : "a layer") + inside + theirs,
            rows: [],
            tail: (follows ? follows + "; " : "") + "cannot be put back from here; only Undo in Figma brings it back",
            ops: [i]
          });
          return;
        }
        case "replaceWithInstance": {
          const p = r && r.swap;
          const comp = p ? p.component + (p.variant ? " (" + p.variant + ")" : "") : String(o.component);
          const theirs = p && p.existing ? " (" + (p.existing === 1 ? "an existing layer" : plural2(p.existing, "existing layer")) + ")" : "";
          const follows = r && r.component !== void 0 ? followTail(r) : void 0;
          lines.push({
            head: (r && r.component !== void 0 ? "Main component '" + r.component + "': replaces " : "Replaces ") + (r && r.name ? "'" + r.name + "'" : "a layer") + theirs + " with an instance of '" + comp + "'",
            rows: [],
            tail: (follows ? follows + "; " : "") + (p ? swapPlanText(p) + "; " : "") + "the layer cannot be put back from here; only Undo in Figma brings it back",
            ops: [i]
          });
          return;
        }
        case "createVariables": {
          const { summary } = checkCreateVariables(o);
          lines.push({ head: "Variables in collection '" + summary.collection + "': " + plural2(summary.rows.length, "row"), rows: [], tail: createTail(r), ops: [i] });
          return;
        }
        case "createStyles": {
          const { rows } = checkCreateStyles(o);
          lines.push({ head: "Styles: " + plural2(rows.length, "row") + (rows.length ? " (" + rows.slice(0, 3).map((s) => "'" + s.name + "'").join(", ") + (rows.length > 3 ? ", \u2026" : "") + ")" : ""), rows: [], tail: createTail(r), ops: [i] });
          return;
        }
        default: {
          const never = o.op;
          lines.push({ head: String(never), rows: [], ops: [i] });
        }
      }
    });
    for (const g of groups.values()) g.build(g);
    return lines.map((l) => ({ head: l.head, rows: l.rows, ...l.tail !== void 0 ? { tail: l.tail } : {}, ops: l.ops }));
  }

  // src/text-runs.ts
  var said = [];
  function takeRunWarnings() {
    const out = said;
    said = [];
    return out;
  }
  var LINE_HEIGHT = (v) => v.unit === "auto" || v.value === void 0 ? { unit: "AUTO" } : { unit: v.unit === "px" ? "PIXELS" : "PERCENT", value: v.value };
  var LETTER_SPACING = (v) => ({ unit: v.unit === "px" ? "PIXELS" : "PERCENT", value: v.value });
  var TEXT_CASE = (v) => v === "small_caps" ? "SMALL_CAPS" : v === "small_caps_forced" ? "SMALL_CAPS_FORCED" : v === "upper" ? "UPPER" : v === "lower" ? "LOWER" : "TITLE";
  var DECORATION = (v) => v === "underline" ? "UNDERLINE" : v === "none" ? "NONE" : "STRIKETHROUGH";
  function runFontName(f, node) {
    const family = f.family !== void 0 ? f.family : node && node.family;
    const weight = f.weight !== void 0 ? f.weight : node && node.weight;
    const name = fontOf({ ...family !== void 0 ? { family } : {}, ...weight !== void 0 ? { weight } : {} });
    const vs = f.variationSettings;
    return vs && Object.keys(vs).length ? { family: name.family, style: name.weight, variationSettings: vs } : { family: name.family, style: name.weight };
  }
  function axisProblem(vs, family, at3) {
    if (!vs || !Object.keys(vs).length) return null;
    let axes;
    try {
      axes = figma.getFontFamilyVariationAxes(family);
    } catch {
      axes = null;
    }
    const unknown = Object.keys(vs).filter((k) => !axes || axes.indexOf(k) < 0);
    if (!unknown.length) return null;
    return at3 + ".font.variationSettings: " + (axes ? "'" + family + "' has no axis " + quoteList(unknown) + "; its axes are " + quoteList(axes) : "'" + family + "' is not a variable font, so it has no axes to set");
  }
  function runPaint(r, d) {
    const fills = r.tokens && r.tokens.fills;
    const ref2 = typeof fills === "string" ? fills : Array.isArray(fills) ? fills[0] : void 0;
    const color = r.font && r.font.color;
    if (ref2 === void 0 && color === void 0) return null;
    const p = d.paint(color !== void 0 ? color : "#000000");
    return ref2 === void 0 ? p : figma.variables.setBoundVariableForPaint(p, "color", d.variable(ref2));
  }
  async function applyRuns(t, runs, nodeFont, nodeStyle, d, reset = false) {
    const placed = placeRuns(runs);
    const len = t.characters.length;
    const loadedHere = /* @__PURE__ */ new Set();
    if (reset && len) {
      if (t.hyperlink !== null) t.hyperlink = null;
      t.setRangeListOptions(0, len, { type: "NONE" });
      t.setRangeIndentation(0, len, 0);
    }
    for (const { run: run2, start, end: end2 } of placed) {
      if (run2.textStyle === void 0) continue;
      const style = d.textStyle(run2.textStyle);
      if (d.leaving) d.leaving();
      await t.setRangeTextStyleIdAsync(start, end2, style.id);
      d.still();
    }
    for (const { run: run2, start, end: end2, index } of placed) {
      const f = run2.font || {};
      const style = run2.textStyle !== void 0 ? d.textStyle(run2.textStyle) : nodeStyle;
      if (style) {
        if (f.weight !== void 0 && f.weight !== style.fontName.style) {
          const font = { family: style.fontName.family, style: f.weight };
          const key = font.family + "|" + font.style;
          if (!loadedHere.has(key)) {
            if (d.leaving) d.leaving();
            const failed = await figma.loadFontAsync(font).then(() => false, () => true);
            d.still();
            if (failed) throw new Error("font '" + font.family + " " + font.style + "' (runs[" + index + "].font.weight over the text style '" + style.name + "') is not available in this file");
            loadedHere.add(key);
          }
          t.setRangeFontName(start, end2, font);
          said.push("'" + t.name + "' runs[" + index + "]: `font.weight` '" + f.weight + "' over the text style '" + style.name + "' took those characters out of the style (Figma keeps no weight override a plugin sets); to keep them in the design system, give the run a text style with that weight (`textStyle`)");
        }
        const cleared = (run2.textStyleOverrides || []).some((o) => o.toUpperCase() === "TEXT_DECORATION");
        const deco = f.decoration !== void 0 ? DECORATION(f.decoration) : !run2.font ? void 0 : cleared ? "NONE" : style.textDecoration;
        if (deco !== void 0 && t.getRangeTextDecoration(start, end2) !== deco) t.setRangeTextDecoration(start, end2, deco);
      } else {
        if (f.family !== void 0 || f.weight !== void 0 || f.variationSettings !== void 0) {
          const font = runFontName(f, nodeFont);
          const axis = axisProblem(font.variationSettings, font.family, (d.runsAt || "runs") + "[" + index + "]");
          if (axis !== null) throw new Error(axis);
          const key = font.family + "|" + font.style;
          if (!d.loaded && !loadedHere.has(key)) {
            if (d.leaving) d.leaving();
            const failed = await figma.loadFontAsync({ family: font.family, style: font.style }).then(() => false, () => true);
            d.still();
            if (failed) throw new Error("font '" + font.family + " " + font.style + "' (runs[" + index + "].font) is not available in this file");
            loadedHere.add(key);
          }
          t.setRangeFontName(start, end2, font);
        }
        if (f.size !== void 0) t.setRangeFontSize(start, end2, f.size);
        if (f.lineHeight) t.setRangeLineHeight(start, end2, LINE_HEIGHT(f.lineHeight));
        if (run2.font) {
          t.setRangeLetterSpacing(start, end2, f.letterSpacing ? LETTER_SPACING(f.letterSpacing) : { unit: "PERCENT", value: 0 });
          t.setRangeTextCase(start, end2, f.case ? TEXT_CASE(f.case) : "ORIGINAL");
          t.setRangeTextDecoration(start, end2, f.decoration ? DECORATION(f.decoration) : "NONE");
        }
      }
      const p = runPaint(run2, d);
      if (p && start === 0 && end2 === len) setFills(t, [p]);
      else if (p) t.setRangeFills(start, end2, [p]);
      if (run2.href !== void 0) {
        const link = { type: "URL", value: run2.href };
        if (start === 0 && end2 === len) t.hyperlink = link;
        else t.setRangeHyperlink(start, end2, link);
      }
    }
    for (const p of runParagraphs(runs)) {
      if (p.list !== void 0) t.setRangeListOptions(p.start, p.end, { type: p.list === "ordered" ? "ORDERED" : "UNORDERED" });
      if (p.indent !== void 0) t.setRangeIndentation(p.start, p.end, p.indent);
    }
  }

  // ../bridge/src/review-policy.ts
  var REVIEW_LAYER_LIMIT = 25;
  var plural3 = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
  function reviewDecision(f) {
    const reasons = [];
    if (f.sourceEdits) reasons.push("it changes " + (f.sourceEdits === 1 ? "a variable, style or main component" : f.sourceEdits + " variables, styles or main components") + " that other layers follow");
    if (f.bulkByRule) reasons.push("it changes layers it picks by a rule");
    if (f.existingDeletes) reasons.push("it deletes " + plural3(f.existingDeletes, "existing layer") + " (only Undo in Figma brings " + (f.existingDeletes === 1 ? "it" : "them") + " back)");
    const total = f.sinceApproval + f.layers;
    if (total > REVIEW_LAYER_LIMIT) {
      reasons.push(f.sinceApproval ? plural3(total, "existing layer") + " would have changed since your last approval (over " + REVIEW_LAYER_LIMIT + ")" : "it changes " + plural3(total, "existing layer") + " (over " + REVIEW_LAYER_LIMIT + ")");
    }
    if (f.checkbox) reasons.push("'Review each change first' is on");
    return reasons.length ? { wait: true, reason: reasons.join("; ") } : { wait: false, reason: "" };
  }
  function previewOffered(f) {
    if (f.deletes || f.keyedResend) return false;
    return f.sourceEdits > 0 || f.bulkByRule || f.layers > REVIEW_LAYER_LIMIT;
  }
  function countLayers(ids, own4) {
    const seen = /* @__PURE__ */ new Set();
    for (const id of ids) if (!own4(id)) seen.add(id);
    return seen.size;
  }

  // src/edits.ts
  var KEY = "allowEdits";
  var allowed = false;
  var loaded = (async () => {
    try {
      allowed = await figma.clientStorage.getAsync(KEY) === true;
    } catch (e) {
      console.error("[export] could not read the Allow edits setting; edits stay off:", e);
      allowed = false;
    }
  })();
  async function editsAllowed() {
    await loaded;
    return allowed;
  }
  function editsAllowedNow() {
    return allowed;
  }
  async function setEditsAllowed(on) {
    await loaded;
    allowed = on;
    try {
      await figma.clientStorage.setAsync(KEY, on);
    } catch (e) {
      console.error("[export] could not save the Allow edits setting:", e);
    }
    return allowed;
  }

  // ../bridge/src/ports.ts
  var ALLOWED_PORTS = [8787, 8788, 8789];

  // ../bridge/src/timeouts.ts
  var REVIEW_HOLD_MS = 45e3;
  var REVIEW_HOLD_MAX_MS = 5e4;
  var REVIEW_IDLE_MS = 12e4;
  var REVIEW_CARD_MAX_MS = 15 * 6e4;
  var TIMEOUTS = { command: 12e4, selection: 12e4, list: 3e5, export: 3e5, exportAll: 9e5, write: REVIEW_HOLD_MAX_MS + 7e4 };
  var PLUGIN_REDIAL_MS = 1e3;
  var SETTLE_MS = ALLOWED_PORTS.length * PLUGIN_REDIAL_MS + 500;

  // src/batch-plan.ts
  var current2 = null;
  var components = /* @__PURE__ */ new Map();
  function setBatchPlan(plan) {
    current2 = plan;
    if (plan === null) components = /* @__PURE__ */ new Map();
  }
  function setPlannedComponents(planned) {
    components = planned;
  }
  function plannedComponent(name) {
    return components.get(name);
  }
  function plannedVariables(name) {
    return current2 ? current2.variables.filter((v) => v.name === name) : [];
  }
  function plannedStyles(name, kind) {
    return current2 ? current2.styles.filter((s) => s.name === name && (kind === void 0 || s.kind === kind)) : [];
  }
  function plannedWhere(p) {
    return "ops[" + p.op + "] makes it " + p.where;
  }

  // src/images.ts
  var made = /* @__PURE__ */ new Map();
  function setBatchImages(m) {
    made = m || /* @__PURE__ */ new Map();
  }
  var SCALE = { fill: "FILL", fit: "FIT", tile: "TILE" };
  function imagePaint(f) {
    const hash = f.hash !== void 0 ? f.hash : f.image !== void 0 ? made.get(f.image) : void 0;
    if (!hash) throw new Error("the image" + (f.file !== void 0 ? " '" + f.file + "'" : "") + " was not made before the batch ran");
    const p = {
      type: "IMAGE",
      imageHash: hash,
      scaleMode: SCALE[f.scaleMode || "fill"]
    };
    if (f.scaleMode === "tile" && f.scale !== void 0) p.scalingFactor = f.scale;
    if (f.opacity !== void 0 && f.opacity < 1) p.opacity = f.opacity;
    return p;
  }
  var str2 = (v) => typeof v === "string" ? v : void 0;
  function refuser(problems) {
    return (uses, message) => {
      const seen = /* @__PURE__ */ new Set();
      for (const u of uses) {
        if (seen.has(u.index)) continue;
        seen.add(u.index);
        problems.push({ index: u.index, op: u.op, message: u.path + ": " + message });
      }
    };
  }
  async function checkImages(list, table) {
    const ids = /* @__PURE__ */ new Map();
    const hashes = /* @__PURE__ */ new Map();
    for (const [index, op] of list.entries()) {
      for (const { paint, path } of imagePaintsIn(op, "")) {
        const use = { index, op: op.op, path: path.slice(1) };
        const id = str2(paint.image), hash = str2(paint.hash);
        if (id !== void 0) {
          let e = ids.get(id);
          if (!e) {
            e = { file: str2(paint.file) || id, uses: [] };
            ids.set(id, e);
          }
          e.uses.push(use);
        } else if (hash !== void 0) {
          let e = hashes.get(hash);
          if (!e) {
            e = [];
            hashes.set(hash, e);
          }
          e.push(use);
        }
      }
    }
    const problems = [];
    const refuse2 = refuser(problems);
    const pending2 = [];
    for (const [id, e] of ids) {
      const b64 = table && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : void 0;
      if (b64 === void 0) {
        refuse2(e.uses, "the image '" + e.file + "' came without its bytes (figma_write on the MCP server reads the file and sends them with the batch)");
        continue;
      }
      pending2.push({ id, file: e.file, b64, uses: e.uses });
    }
    for (const [hash, uses] of hashes) {
      let img;
      try {
        img = figma.getImageByHash(hash);
      } catch (err) {
        refuse2(uses, "Figma could not look up the image with hash '" + hash + "' (" + errMsg(err) + ")");
        continue;
      }
      let ok = img !== null;
      if (img) {
        try {
          await img.getSizeAsync();
        } catch {
          ok = false;
        }
      }
      if (!ok) refuse2(uses, "the file has no image with hash '" + hash + "' (a `hash` names an image already in the file: the `hash` of an image fill in the read, or one a write's reply gave in `images`)");
    }
    return { problems, pending: pending2 };
  }
  async function makeImages(pending2, allowed2) {
    const problems = [];
    const refuse2 = refuser(problems);
    const out = /* @__PURE__ */ new Map();
    const images = [];
    const hashes = /* @__PURE__ */ new Set();
    const result = (revoked) => ({ problems, made: out, images, loaded: hashes.size, revoked });
    for (const e of pending2) {
      if (!allowed2()) return result(true);
      let img;
      try {
        img = figma.createImage(figma.base64Decode(e.b64));
      } catch (err) {
        refuse2(e.uses, "'" + e.file + "' is not an image Figma can open (" + errMsg(err) + ")");
        break;
      }
      hashes.add(img.hash);
      let size2;
      try {
        size2 = await img.getSizeAsync();
      } catch (err) {
        refuse2(e.uses, "'" + e.file + "' is not an image Figma can open (" + errMsg(err) + ")");
        break;
      }
      out.set(e.id, img.hash);
      images.push({ file: e.file, hash: img.hash, w: size2.width, h: size2.height });
    }
    return result(!allowed2());
  }

  // ../bridge/src/tree-match.ts
  var editedIn = (o) => o.edited === true || o.children.some(editedIn);
  var kindOf = (s) => nodeKind(s) || "FRAME";
  var MAX_WORDS = 2e3;
  function wordsOf(s, kids2) {
    const own4 = [];
    if (kindOf(s) === "TEXT") own4.push(textOf(s));
    if (s.component !== void 0) own4.push(s.component);
    for (const k of Object.keys(s.props || {})) {
      const v = s.props[k];
      if (typeof v === "string") own4.push(v);
    }
    return own4.concat(kids2).filter((x) => x !== "").join(" ").slice(0, MAX_WORDS);
  }
  function bigrams(text) {
    const t = " " + text.toLowerCase().replace(/\s+/g, " ").trim() + " ";
    const words2 = /* @__PURE__ */ new Map();
    if (t.length < 3) return { words: words2, count: 0 };
    for (let i = 0; i + 1 < t.length; i++) {
      const b = t.slice(i, i + 2);
      words2.set(b, (words2.get(b) || 0) + 1);
    }
    return { words: words2, count: t.length - 1 };
  }
  function matcher(fieldsOf, say2) {
    const side2 = (s, kids2, said2) => {
      const f = fieldsOf(s);
      const fields2 = /* @__PURE__ */ new Map();
      for (const k of Object.keys(f)) if (f[k] !== void 0) fields2.set(k, say2(f[k]));
      const text = wordsOf(s, said2);
      const whole3 = JSON.stringify([kindOf(s), [...fields2].sort((a, b) => a[0] < b[0] ? -1 : 1), say2(s.propRefs), kids2.map((k) => k.whole)]);
      return { side: { spec: s, kind: kindOf(s), fields: fields2, whole: whole3, ...bigrams(text) }, text };
    };
    const ofNew = (s) => {
      const kids2 = (s.children || []).map(ofNew);
      return side2(s, kids2.map((k) => k.side), kids2.map((k) => k.text));
    };
    const ofOld = (o) => {
      const kids2 = o.children.map(ofOld);
      return side2(o.spec, kids2.map((k) => k.side), kids2.map((k) => k.text));
    };
    return { ofNew, ofOld };
  }
  function shared(a, b) {
    if (!a.count || !b.count) return 0;
    let n = 0;
    for (const [w, k] of a.words) n += Math.min(k, b.words.get(w) || 0);
    const s = 2 * n / (a.count + b.count);
    return s < 0.35 ? 0 : s;
  }
  function alike(a, b) {
    const keys = /* @__PURE__ */ new Set([...a.fields.keys(), ...b.fields.keys()]);
    if (!keys.size) return 1;
    let n = 0;
    for (const k of keys) if (a.fields.get(k) === b.fields.get(k)) n++;
    return n / keys.size;
  }
  function score(o, n) {
    if (o.spec.name !== void 0 && n.spec.name !== void 0 && o.spec.name !== n.spec.name) return null;
    if (o.kind !== n.kind) return 0.1;
    const f = alike(o, n);
    return 1 + 4 * (o.count || n.count ? shared(o, n) : f) + 0.5 * f;
  }
  var CLOSE = 0.6;
  var MAX_CELLS = 25e4;
  function increasing(seq3) {
    const best = [], back = [];
    let end2 = -1;
    seq3.forEach((x, i) => {
      best[i] = 1;
      back[i] = -1;
      for (let j = 0; j < i; j++) if (seq3[j] < x && best[j] + 1 > best[i]) {
        best[i] = best[j] + 1;
        back[i] = j;
      }
      if (end2 < 0 || best[i] > best[end2]) end2 = i;
    });
    const out = [];
    for (let i = end2; i >= 0; i = back[i]) out.unshift(i);
    return out;
  }
  function align(rows, cols, worth, close) {
    const w = [];
    for (let i = 0; i < rows; i++) {
      const r = [];
      for (let j = 0; j < cols; j++) r.push(worth(i, j));
      w.push(r);
    }
    const grid = () => Array.from({ length: rows + 1 }, () => new Array(cols + 1).fill(0));
    const at3 = (g, i, j) => g[i][j];
    const cell = (i, j) => w[i][j];
    const head = grid(), tail = grid();
    for (let i = 1; i <= rows; i++) for (let j = 1; j <= cols; j++) {
      const c = cell(i - 1, j - 1);
      head[i][j] = Math.max(at3(head, i - 1, j), at3(head, i, j - 1), c === null ? 0 : at3(head, i - 1, j - 1) + c);
    }
    for (let i = rows - 1; i >= 0; i--) for (let j = cols - 1; j >= 0; j--) {
      const c = cell(i, j);
      tail[i][j] = Math.max(at3(tail, i + 1, j), at3(tail, i, j + 1), c === null ? 0 : at3(tail, i + 1, j + 1) + c);
    }
    const pairs = [];
    for (let i = 0, j = 0; i < rows && j < cols; ) {
      const c = cell(i, j);
      if (c !== null && Math.abs(at3(tail, i, j) - (c + at3(tail, i + 1, j + 1))) < 1e-9) {
        pairs.push([i, j]);
        i++;
        j++;
      } else if (at3(tail, i + 1, j) >= at3(tail, i, j + 1)) i++;
      else j++;
    }
    const most = at3(head, rows, cols);
    return {
      pairs,
      rivals(j) {
        const out = [];
        for (let i = 0; i < rows; i++) {
          const c = cell(i, j);
          if (c !== null && at3(head, i, j) + c + at3(tail, i + 1, j + 1) >= most - close) out.push(i);
        }
        return out;
      }
    };
  }
  function matchChildren(olds, news, fieldsOf, say2) {
    const of = news.map(() => null);
    const used = /* @__PURE__ */ new Set();
    const unsure = [];
    const byPlace = [];
    const pair = (j, i) => {
      of[j] = i;
      used.add(i);
    };
    const old = (i) => olds[i];
    const done = () => ({ pairs: of.map((i) => i === null ? null : old(i)), unsure, byPlace });
    news.forEach((n2, j) => {
      if (n2.handle === void 0) return;
      const i = olds.findIndex((o2, k) => !used.has(k) && o2.spec.handle === n2.handle);
      if (i >= 0) pair(j, i);
    });
    const counted = (names) => {
      const m2 = /* @__PURE__ */ new Map();
      for (const x of names) if (x !== void 0) m2.set(x, (m2.get(x) || 0) + 1);
      return m2;
    };
    const inNew = counted(news.map((n2) => n2.name)), inOld = counted(olds.map((o2) => o2.spec.name));
    const byName2 = /* @__PURE__ */ new Map();
    olds.forEach((o2, i) => {
      if (o2.spec.name !== void 0 && !used.has(i) && o2.spec.handle === void 0) byName2.set(o2.spec.name, i);
    });
    news.forEach((n2, j) => {
      if (of[j] !== null || n2.name === void 0 || inNew.get(n2.name) !== 1 || inOld.get(n2.name) !== 1) return;
      const i = byName2.get(n2.name);
      if (i !== void 0) pair(j, i);
    });
    const freeOld = () => olds.map((_, i) => i).filter((i) => !used.has(i) && old(i).spec.handle === void 0);
    const freeNew = () => news.map((_, j) => j).filter((j) => of[j] === null);
    if (!freeOld().length || !freeNew().length) return done();
    const m = matcher(fieldsOf, say2);
    const os = /* @__PURE__ */ new Map(), ns = /* @__PURE__ */ new Map();
    for (const i of freeOld()) os.set(i, m.ofOld(old(i)).side);
    for (const j of freeNew()) ns.set(j, m.ofNew(news[j]).side);
    const O = (i) => os.get(i), N = (j) => ns.get(j);
    const edited = /* @__PURE__ */ new Map();
    const isEdited = (i) => {
      let e = edited.get(i);
      if (e === void 0) {
        e = editedIn(old(i));
        edited.set(i, e);
      }
      return e;
    };
    const groups = /* @__PURE__ */ new Map();
    const group = (k) => {
      let g = groups.get(k);
      if (!g) {
        g = { olds: [], news: [] };
        groups.set(k, g);
      }
      return g;
    };
    for (const i of freeOld()) group(O(i).whole).olds.push(i);
    for (const j of freeNew()) group(N(j).whole).news.push(j);
    const alone = freeOld(), wanted2 = freeNew();
    const fewer = alone.length > wanted2.length;
    const doubtful = /* @__PURE__ */ new Set();
    if (alone.length * wanted2.length <= MAX_CELLS) {
      for (const [a, b] of align(alone.length, wanted2.length, (a2, b2) => {
        const i = alone[a2], j = wanted2[b2];
        return O(i).whole === N(j).whole ? (fewer ? isEdited(i) : a2 === b2) ? 1.001 : 1 : null;
      }, 0).pairs) pair(wanted2[b], alone[a]);
    }
    for (const g of groups.values()) {
      const rest = g.olds.filter((i) => !used.has(i)).sort((a, b) => Number(isEdited(b)) - Number(isEdited(a)) || a - b);
      for (const j2 of g.news) {
        if (of[j2] !== null) continue;
        const i = rest.shift();
        if (i === void 0) break;
        pair(j2, i);
      }
      const lost = rest.filter(isEdited);
      if (fewer && g.news.length && g.olds.some(isEdited)) for (const i of rest) doubtful.add(i);
      const j = g.news[0];
      if (lost.length && j !== void 0) unsure.push({ child: j, olds: g.olds.map(old) });
    }
    const kept = of.map((i, j) => [i, j]).filter((p) => p[0] !== null);
    const fixed = increasing(kept.map(([i]) => i)).map((k) => kept[k]);
    let from = [-1, -1];
    for (const to of [...fixed, [olds.length, news.length]]) {
      const a = freeOld().filter((i) => i > from[0] && i < to[0]);
      const b = freeNew().filter((j) => j > from[1] && j < to[1]);
      from = to;
      if (!a.length || !b.length) continue;
      if (a.length * b.length > MAX_CELLS) {
        if (a.some(isEdited)) {
          unsure.push({ child: b[0], olds: a.filter(isEdited).map(old) });
          continue;
        }
        a.forEach((i, k) => {
          const j = b[k];
          if (j !== void 0 && score(O(i), N(j)) !== null) pair(j, i);
        });
        continue;
      }
      const best = align(a.length, b.length, (x, y) => score(O(a[x]), N(b[y])), CLOSE);
      const got = new Map(best.pairs.map(([x, y]) => [x, y])), by = new Map(best.pairs.map(([x, y]) => [y, x]));
      const like = (x, y) => {
        const i = a[x], j = b[y];
        return O(i).kind === N(j).kind && score(O(i), N(j)) !== null ? O(i).count || N(j).count ? shared(O(i), N(j)) : alike(O(i), N(j)) : 0;
      };
      const crossed = /* @__PURE__ */ new Set();
      a.forEach((i, x) => {
        if (!isEdited(i)) return;
        const mineAt = got.get(x), mine = mineAt === void 0 ? 0 : like(x, mineAt);
        b.forEach((j, y) => {
          if (y === mineAt || crossed.has(x)) return;
          const s = like(x, y), other = by.get(y);
          if (s > mine + 0.01 && (mineAt !== void 0 || s > 0.5) && (other === void 0 || s > like(other, y) + 0.01)) {
            crossed.add(x);
            unsure.push({ child: j, olds: [old(i)].concat(other === void 0 ? [] : [old(a[other])]) });
          }
        });
      });
      for (const [x, y] of best.pairs) {
        const i = a[x], j = b[y];
        pair(j, i);
        if (crossed.has(x)) continue;
        const rivals = best.rivals(y).map((r) => a[r]);
        const words2 = O(i).count || N(j).count ? shared(O(i), N(j)) : alike(O(i), N(j));
        if (doubtful.has(i)) unsure.push({ child: j, olds: groups.get(O(i).whole).olds.map(old) });
        else if (rivals.length > 1 && rivals.some(isEdited)) unsure.push({ child: j, olds: rivals.map(old) });
        else if (words2 === 0 && isEdited(i)) {
          if (a.length === 1 && b.length === 1) byPlace.push(j);
          else unsure.push({ child: j, olds: [old(i)] });
        }
      }
    }
    const o = freeOld(), n = freeNew();
    if (o.length * n.length <= MAX_CELLS) for (const j of n) {
      const likely = o.filter((i2) => !used.has(i2) && O(i2).kind === N(j).kind && O(i2).count > 0 && score(O(i2), N(j)) !== null && shared(O(i2), N(j)) >= 0.5).sort((x, y) => shared(O(y), N(j)) - shared(O(x), N(j)) || x - y);
      const i = likely[0], next = likely[1];
      if (i === void 0) continue;
      if (next !== void 0 && 4 * (shared(O(i), N(j)) - shared(O(next), N(j))) <= CLOSE && likely.some(isEdited) || doubtful.has(i)) {
        unsure.push({ child: j, olds: likely.map(old) });
        continue;
      }
      pair(j, i);
    }
    return done();
  }

  // ../bridge/src/tree-diff.ts
  var EXTRA_FIELDS = ["x", "y", "absolute", "grow", "alignSelf", "clip", "sizeLimits", "strokesInLayout"];
  function valueProps(p) {
    const out = {};
    for (const k of Object.keys(p)) {
      const v = p[k];
      if (typeof v === "string" || typeof v === "boolean") Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  var STORED_SVG = "digest:";
  var svgSaid = (v) => typeof v === "string" && v.indexOf(STORED_SVG) !== 0 ? STORED_SVG + svgDigest(v) : v;
  function ownSpec(s) {
    const out = {};
    for (const k of Object.keys(s)) {
      const v = s[k];
      if (k !== "children" && v !== void 0) out[k] = k === "svg" ? svgSaid(v) : v;
    }
    return out;
  }
  var isObj9 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  function canonical2(v) {
    if (v === void 0) return "undefined";
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canonical2).join(",") + "]";
    const o = v;
    return "{" + Object.keys(o).filter((k) => o[k] !== void 0).sort().map((k) => JSON.stringify(k) + ":" + canonical2(o[k])).join(",") + "}";
  }
  var same = (a, b) => canonical2(a) === canonical2(b);
  function without(o, keys) {
    if (!isObj9(o)) return void 0;
    const out = {};
    for (const k of Object.keys(o)) if (keys.indexOf(k) < 0 && o[k] !== void 0) out[k] = o[k];
    return Object.keys(out).length ? out : void 0;
  }
  function compared(s, kind) {
    const out = {};
    for (const k of Object.keys(s)) {
      const v = s[k];
      if (v === void 0 || k === "children" || k === "handle" || k === "renderBox" || k === "reference" || k === "fallback" || k === "key" || k === "propRefs" || k === "textStyleOverrides") continue;
      if (k === "props" && (s.type === "COMPONENT" || s.type === "COMPONENT_SET")) continue;
      if (k === "text" && kind === "TEXT" && Array.isArray(s.runs) && s.runs.length) continue;
      if (k === "box") {
        out.box = without(v, ["x", "y"]);
        continue;
      }
      if (k === "svg") {
        out.svg = svgSaid(v);
        continue;
      }
      if (k === "svgFile") continue;
      if (k === "font") {
        out.font = without(v, ["weightValue"]);
        continue;
      }
      if (k === "layout") {
        out.layout = without(v, ["width", "height"]);
        continue;
      }
      out[k] = v;
    }
    if (kind === "FRAME") {
      const size2 = sizeOf(s);
      if (size2) out.box = size2;
    }
    return out;
  }
  function sizeOf(s) {
    if (s.box) return { w: s.box.w, h: s.box.h };
    const l = s.layout;
    if (!l || l.width === void 0 && l.height === void 0) return void 0;
    return { ...l.width !== void 0 ? { w: l.width } : {}, ...l.height !== void 0 ? { h: l.height } : {} };
  }
  function rebuildReason(kind, a, b, changed) {
    if (nodeKind(a) !== kind) return "its type changed";
    if (kind === "CLONE") return changed.length ? "the copy changed" : null;
    if (kind === "INSTANCE") {
      if (a.component !== b.component) return "its component changed";
      if (changed.indexOf("name") >= 0 && b.name === void 0) return "its name was dropped";
      if (changed.indexOf("box") >= 0 && b.box === void 0) return "its size was dropped";
      const bp = b.props;
      const gone = Object.keys(a.props || {}).filter((k) => !bp || !Object.prototype.hasOwnProperty.call(bp, k));
      if (gone.length) return "a property it set was dropped";
    }
    if (kind === "SVG") {
      for (const f of ["svg", "color", "tokens", "box", "widthMode", "heightMode"]) if (changed.indexOf(f) >= 0) return "its `" + f + "` changed";
      if (changed.indexOf("name") >= 0 && b.name === void 0) return "its name was dropped";
    }
    if (kind === "TEXT") {
      if (changed.indexOf("font") >= 0 && (Array.isArray(a.runs) || Array.isArray(b.runs))) return "the font of a text with runs changed";
      for (const f of ["runs", "href", "list", "indent", "truncate", "maxLines", "widthMode", "heightMode"]) if (changed.indexOf(f) >= 0) return "`" + f + "` changed";
      if (styleOf(a, "text") !== void 0 && styleOf(b, "text") === void 0) return "its text style was dropped";
      const paintOrTextStyles = (s) => without(s.styles, ["effect"]);
      const stylesChanged = changed.indexOf("styles") >= 0 && !same(paintOrTextStyles(a), paintOrTextStyles(b));
      if ((runsOf(a) || runsOf(b)) && (stylesChanged || ["fills", "tokens"].some((f) => changed.indexOf(f) >= 0))) return "the text style or paint of a text with runs changed";
      if (changed.indexOf("strokes") >= 0 && a.strokes && a.strokes.align !== void 0 && !(b.strokes && b.strokes.align !== void 0)) return "its stroke alignment was dropped";
    }
    return null;
  }
  var SIDES2 = ["top", "right", "bottom", "left"];
  var styleOf = (s, k) => s.styles ? s.styles[k] : void 0;
  function translate(kind, a, b, changed) {
    const set = {};
    const tokens = {};
    const extras = [];
    const fields2 = [];
    const has3 = (f) => changed.indexOf(f) >= 0;
    const touch = (f) => {
      if (fields2.indexOf(f) < 0) fields2.push(f);
    };
    const bt = b.tokens || {};
    const at3 = a.tokens || {};
    if (has3("name")) {
      set.name = b.name !== void 0 ? b.name : kind === "TEXT" ? textOf(b) : "Frame";
      touch("name");
    }
    if (has3("hidden")) {
      set.hidden = b.hidden === true;
      touch("hidden");
    }
    if (has3("opacity")) {
      set.opacity = b.opacity !== void 0 ? b.opacity : 1;
      touch("opacity");
    }
    if (has3("text") && b.text !== void 0) {
      set.text = b.text;
      touch("text");
    }
    const styles = {};
    const bText = styleOf(b, "text");
    if (bText !== void 0 && bText !== styleOf(a, "text")) styles.text = bText;
    if (has3("props") && b.props) {
      set.props = valueProps(b.props);
      touch("props");
    }
    if (has3("layout") && kind === "FRAME") {
      set.layout = layoutOf(b);
      touch("layout");
    }
    if (has3("radius")) {
      const r = b.radius;
      set.radius = r === void 0 ? 0 : typeof r === "number" ? r : { tl: r.tl || 0, tr: r.tr || 0, br: r.br || 0, bl: r.bl || 0 };
      touch("radius");
    }
    if (has3("box") || kind === "TEXT" && has3("autoResize") || kind !== "TEXT" && (has3("widthMode") || has3("heightMode"))) {
      if (kind === "TEXT") {
        if (b.box) {
          const box = {};
          if (b.widthMode === void 0) box.w = b.box.w;
          if (b.heightMode === void 0) box.h = b.box.h;
          if (box.w !== void 0 || box.h !== void 0) set.box = box;
        }
        set.autoResize = b.autoResize !== void 0 ? b.autoResize : b.box ? "none" : "width_and_height";
        if (has3("box")) touch("box");
        if (has3("autoResize")) touch("autoResize");
      } else {
        const size2 = kind === "FRAME" ? sizeOf(b) : b.box;
        const box = {};
        const w = size2 && size2.w !== void 0 ? size2.w : 100;
        const h = size2 && size2.h !== void 0 ? size2.h : 100;
        if (b.widthMode === void 0 && (has3("box") || has3("widthMode"))) box.w = w;
        if (b.heightMode === void 0 && (has3("box") || has3("heightMode"))) box.h = h;
        if (box.w !== void 0 || box.h !== void 0) {
          set.box = box;
          touch("box");
        }
      }
    }
    for (const axis of ["widthMode", "heightMode"]) {
      if (!has3(axis)) continue;
      const m = b[axis];
      set[axis] = m !== void 0 ? m : "fixed";
      touch(axis);
    }
    const bFill = styleOf(b, "fill");
    const fontColor = (s) => kind === "TEXT" && !s.fills && !(s.tokens && s.tokens.fills !== void 0) && s.font ? s.font.color : void 0;
    if (kind !== "INSTANCE" && (has3("fills") || !same(at3.fills, bt.fills) || bFill !== styleOf(a, "fill") || fontColor(a) !== fontColor(b))) {
      if (b.fills) set.fills = b.fills;
      else if (bt.fills !== void 0) tokens.fills = bt.fills;
      else set.fills = kind === "TEXT" ? [{ type: "solid", color: b.font && b.font.color !== void 0 ? b.font.color : "#000000" }] : [];
      if (bFill !== void 0) styles.fill = bFill;
      touch("fills");
    }
    const bStroke = styleOf(b, "stroke");
    if (kind !== "INSTANCE" && (has3("strokes") || !same(at3.strokes, bt.strokes) || bStroke !== styleOf(a, "stroke"))) {
      const sa = a.strokes || {};
      const sb = b.strokes || {};
      const st = {};
      if (sb.colors) st.colors = sb.colors;
      else if (bt.strokes === void 0) st.colors = [];
      if (st.colors !== void 0 && st.colors.length && bt.strokes !== void 0) tokens.strokes = bt.strokes;
      else if (st.colors === void 0) tokens.strokes = bt.strokes !== void 0 ? bt.strokes : null;
      if (sb.weight !== void 0) st.weight = sb.weight;
      else if (sa.weight !== void 0) st.weight = 1;
      if (kind === "FRAME" && (sb.weights !== void 0 || sa.weights !== void 0)) {
        const w = {};
        for (const side2 of SIDES2) {
          const v = sb.weights && sb.weights[side2];
          if (v !== void 0) w[side2] = v;
          else if (sa.weights && sa.weights[side2] !== void 0) w[side2] = sb.weight !== void 0 ? sb.weight : 1;
        }
        if (Object.keys(w).length) st.weights = w;
      }
      if (sb.align !== void 0) st.align = sb.align;
      else if (sa.align !== void 0) st.align = "inside";
      if (Object.keys(st).length) set.strokes = st;
      if (bStroke !== void 0) styles.stroke = bStroke;
      touch("strokes");
    }
    const bEffect = styleOf(b, "effect");
    if (kind !== "INSTANCE" && kind !== "SVG" && (has3("effects") || bEffect !== styleOf(a, "effect"))) {
      set.effects = b.effects ? b.effects : [];
      if (bEffect !== void 0) styles.effect = bEffect;
      touch("effects");
    }
    if (Object.keys(styles).length) set.styles = styles;
    const dropped = (k) => kind !== "INSTANCE" && styleOf(a, k) !== void 0 && styleOf(b, k) === void 0;
    if (set.styles || dropped("fill") || dropped("stroke") || dropped("effect")) touch("styles");
    const numberChanged = NUMBER_TOKEN_FIELDS.filter((k) => at3[k] !== bt[k]);
    if (numberChanged.length) touch("tokens");
    for (const k of numberChanged) tokens[k] = bt[k] !== void 0 ? bt[k] : null;
    if (Object.keys(set).length || numberChanged.length) {
      for (const k of NUMBER_TOKEN_FIELDS) if (bt[k] !== void 0) tokens[k] = bt[k];
    }
    if (Object.keys(tokens).length) set.tokens = tokens;
    for (const f of EXTRA_FIELDS) {
      if (!has3(f)) continue;
      if ((f === "x" || f === "y") && b[f] === void 0) continue;
      if ((f === "clip" || f === "sizeLimits" || f === "strokesInLayout") && kind !== "FRAME") continue;
      extras.push(f);
      touch(f);
    }
    return { set, extras, fields: fields2 };
  }
  function fontChange(a, b) {
    const own4 = (s) => without(s.font, styleOf(b, "text") !== void 0 ? ["color", "weightValue", "fontStyle", "size", "family", "weight", "lineHeight", "letterSpacing", "case", "decoration", "variationSettings"] : ["color", "weightValue", "fontStyle"]) || {};
    const from = own4(a), to = own4(b);
    return same(from, to) ? null : { from, to };
  }
  function layoutOf(b) {
    const l = b.layout;
    if (!l || l.display !== "flex") return { mode: "absolute" };
    const column = l.flexDirection === "column";
    const out = {
      display: "flex",
      flexDirection: column ? "column" : "row",
      gap: l.gap !== void 0 ? l.gap : 0,
      padding: l.padding ? l.padding : [0, 0, 0, 0],
      justifyContent: l.justifyContent !== void 0 ? l.justifyContent : "flex-start",
      alignItems: l.alignItems !== void 0 ? l.alignItems : "flex-start",
      flexWrap: l.flexWrap === "wrap" ? "wrap" : "nowrap",
      reverseZ: l.reverseZ === true
    };
    if (l.flexWrap === "wrap") {
      if (column) out.columnGap = l.columnGap !== void 0 ? l.columnGap : 0;
      else out.rowGap = l.rowGap !== void 0 ? l.rowGap : 0;
      out.alignContent = l.alignContent !== void 0 ? l.alignContent : "auto";
    }
    return out;
  }
  function matchVariants(olds, news) {
    const out = news.map(() => null);
    const used = /* @__PURE__ */ new Set();
    news.forEach((n, i) => {
      if (n.handle === void 0) return;
      const j = olds.findIndex((o, k2) => !used.has(k2) && o.spec.handle === n.handle);
      if (j >= 0) {
        out[i] = olds[j] || null;
        used.add(j);
      }
    });
    news.forEach((n, i) => {
      if (out[i] || n.name === void 0) return;
      const j = olds.findIndex((o, k2) => !used.has(k2) && o.spec.name === n.name);
      if (j >= 0) {
        out[i] = olds[j] || null;
        used.add(j);
      }
    });
    let k = 0;
    for (let i = 0; i < news.length; i++) {
      if (out[i]) continue;
      while (k < olds.length && used.has(k)) k++;
      const o = olds[k];
      if (!o) break;
      out[i] = o;
      used.add(k);
      k++;
    }
    return out;
  }
  function planUpdate(old, spec) {
    const plan = { updates: [], builds: [], removals: [], orders: [], stamps: [], handles: [], kept: [], unsure: [], byPlace: [] };
    visit(old, spec, "tree", plan, null);
    return plan;
  }
  function placedByXY(s, parent) {
    if (!parent) return true;
    const l = parent.layout;
    return !l || l.display !== "flex" || s.absolute === true;
  }
  function visit(old, spec, path, plan, parents) {
    const kind = nodeKind(spec) || "FRAME";
    plan.kept.push({ ref: old.ref, spec, old: old.spec });
    const a = compared(old.spec, kind);
    const b = compared(spec, kind);
    const changed = Object.keys(a).concat(Object.keys(b).filter((k) => !(k in a))).filter((k) => !same(a[k], b[k]));
    if (parents && !placedByXY(old.spec, parents.old) && placedByXY(spec, parents.now)) {
      for (const f of ["x", "y"]) if (spec[f] !== void 0 && changed.indexOf(f) < 0) changed.push(f);
    }
    if (changed.length) {
      const t = translate(kind, old.spec, spec, changed);
      const font = kind === "TEXT" && changed.indexOf("font") >= 0 ? fontChange(old.spec, spec) : null;
      if (font) t.fields.push("font");
      if (t.fields.length) plan.updates.push({ ref: old.ref, spec, fields: t.fields, set: Object.keys(t.set).length ? t.set : null, extras: t.extras, ...font ? { font } : {}, path });
    }
    if (!same(old.spec, ownSpec(spec))) plan.stamps.push({ ref: old.ref, spec: ownSpec(spec) });
    if (spec.handle !== void 0 && spec.handle !== old.spec.handle) plan.handles.push({ handle: spec.handle, ref: old.ref });
    if (kind !== "FRAME") return;
    const news = spec.children || [];
    const found = path === "tree" && spec.type === "COMPONENT_SET" ? null : matchChildren(old.children, news, (s) => compared(s, nodeKind(s) || "FRAME"), canonical2);
    const pairs = found ? found.pairs : matchVariants(old.children, news);
    if (found) {
      for (const u of found.unsure) plan.unsure.push({ path: path + ".children[" + u.child + "]", refs: u.olds.map((o) => o.ref) });
      for (const j of found.byPlace) {
        const o = pairs[j];
        if (o) plan.byPlace.push({ path: path + ".children[" + j + "]", ref: o.ref });
      }
    }
    const order = [];
    let built = false;
    news.forEach((n, i) => {
      const at3 = path + ".children[" + i + "]";
      const o = pairs[i];
      const why = o ? replaceReason(o, n) : null;
      if (o && why === null) {
        visit(o, n, at3, plan, { old: old.spec, now: spec });
        order.push({ ref: o.ref });
        return;
      }
      order.push({ build: plan.builds.length });
      plan.builds.push({ parent: old.ref, spec: n, replaces: o ? o.ref : null, ...o && why !== null ? { was: o.spec, why } : {}, path: at3 });
      built = true;
    });
    const kept = new Set(pairs.filter((p) => p !== null).map((p) => p.ref));
    for (const o of old.children) if (!kept.has(o.ref)) plan.removals.push(o.ref);
    const before = old.children.filter((o) => kept.has(o.ref)).map((o) => o.ref);
    const after = order.filter((e) => "ref" in e && kept.has(e.ref)).map((e) => e.ref);
    const reordered = before.some((r, i) => r !== after[i]);
    if (built || reordered) plan.orders.push({ parent: old.ref, order });
  }
  function replaceReason(o, n) {
    const kind = nodeKind(n) || "FRAME";
    const a = compared(o.spec, kind);
    const b = compared(n, kind);
    const changed = Object.keys(a).concat(Object.keys(b).filter((k) => !(k in a))).filter((k) => !same(a[k], b[k]));
    return rebuildReason(kind, o.spec, n, changed);
  }

  // src/kept.ts
  var isObj10 = (v) => typeof v === "object" && v !== null;
  var getF = (n, k) => Reflect.get(n, k);
  function canonical3(v) {
    if (v === void 0) return "undefined";
    if (typeof v === "symbol") return "mixed";
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canonical3).join(",") + "]";
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical3(getF(v, k))).join(",") + "}";
  }
  var same2 = (a, b) => a === b || canonical3(a) === canonical3(b);
  function meaning(v) {
    if (Array.isArray(v)) return v.map(meaning);
    if (!isObj10(v)) return v;
    const bound = getF(v, "boundVariables");
    const out = {};
    for (const k of Object.keys(v)) if (!isObj10(bound) || !isObj10(getF(bound, k))) out[k] = meaning(getF(v, k));
    return out;
  }
  function fontUnder(font, family, style) {
    if (!isObj10(font)) return font;
    const out = {};
    for (const k of Object.keys(font)) if (!(k === "family" && family) && !(k !== "family" && style)) out[k] = getF(font, k);
    return out;
  }
  var unsaid = (key) => "?" + key;
  function watch(on) {
    const parts = /* @__PURE__ */ new Map();
    const seen = (h, v) => canonical3(h.part.view ? h.part.view(v) : meaning(v));
    const get = (key) => {
      const h = parts.get(key);
      if (!h) throw new Error("'" + key + "' is not watched");
      return h;
    };
    const keep2 = (h, say2) => {
      if (h.kept) return;
      h.kept = true;
      h.said = say2;
    };
    return {
      on,
      add(p) {
        if (!parts.has(p.key)) parts.set(p.key, { part: p, was: p.read(), kept: false, said: false, back: false });
      },
      has: (key) => parts.has(key),
      was: (key) => get(key).was,
      settle(only) {
        for (const h of parts.values()) {
          const v = seen(h, h.part.read());
          if (!only || only.indexOf(h.part.key) >= 0) {
            if (!h.theirs) h.after = { v };
          } else if (h.after && v !== h.after.v) h.theirs = true;
        }
      },
      decide(pass, ties = []) {
        const before = pass.kept.get(on);
        const left = pass.left.get(on);
        for (const h of parts.values()) {
          const now = h.part.read();
          h.now = now;
          h.kept = false;
          h.said = false;
          h.back = false;
          if (before && before.has(h.part.key)) {
            keep2(h, before.has(unsaid(h.part.key)) && seen(h, now) !== seen(h, h.was) && h.part.label !== void 0);
            if (h.said) before.delete(unsaid(h.part.key));
            continue;
          }
          if (!h.after) continue;
          const v = seen(h, now);
          if (v !== h.after.v && !(left && left.get(h.part.key) === v)) {
            keep2(h, v !== seen(h, h.was) && h.part.label !== void 0);
            h.back = v === seen(h, h.was);
          }
        }
        for (const [a, b] of ties) {
          const x = parts.get(a), y = parts.get(b);
          if (x && y && x.kept && !x.back) keep2(y, false);
        }
        for (const h of parts.values()) {
          if (!h.kept) continue;
          let set = pass.kept.get(on);
          if (!set) {
            set = /* @__PURE__ */ new Set();
            pass.kept.set(on, set);
          }
          set.add(h.part.key);
          if (h.back) set.add(unsaid(h.part.key));
        }
      },
      to(key) {
        const h = get(key);
        return h.kept ? h.now : h.was;
      },
      kept: (key) => get(key).kept,
      finish(pass) {
        const out = [];
        const labels = /* @__PURE__ */ new Set();
        let left = pass.left.get(on);
        if (!left) {
          left = /* @__PURE__ */ new Map();
          pass.left.set(on, left);
        }
        for (const h of parts.values()) {
          const v = seen(h, h.part.read());
          left.set(h.part.key, v);
          const label9 = h.part.label;
          if (!h.said || label9 === void 0 || labels.has(label9)) continue;
          labels.add(label9);
          const value = h.part.show ? h.part.show(h.now) : "";
          out.push(label9 + (value ? " " + value : "") + (v === seen(h, h.now) ? "" : " (not quite as it was: it depended on what was put back)"));
        }
        return out;
      }
    };
  }
  var listed = (parts) => {
    const own4 = parts.map((p) => "its " + p);
    return own4.length > 1 ? own4.slice(0, -1).join(", ") + " and " + own4[own4.length - 1] : own4.join("");
  };
  var keptSentence = (who, parts) => who + " keeps " + listed(parts) + ", changed since";
  var joined = (sentences) => sentences.length ? sentences.join("; ") : void 0;
  var quoted = (s) => {
    const t = String(s);
    return "\u201C" + (t.length > 40 ? t.slice(0, 39) + "\u2026" : t) + "\u201D";
  };
  var SIZING_OF = { width: "layoutSizingHorizontal", height: "layoutSizingVertical" };
  function readAxis(n, k) {
    const sizing2 = getF(n, SIZING_OF[k]);
    const auto = n.type === "TEXT" ? n.textAutoResize : "NONE";
    const follows = sizing2 === "FILL" || sizing2 === "HUG" || auto === "WIDTH_AND_HEIGHT" || auto === "HEIGHT" && k === "height";
    return { size: n[k], sizing: sizing2, bound: boundId(n, k), follows };
  }
  var fine = (n) => Math.round(n * 1e3) / 1e3;
  var axisView = (v) => {
    const a = v;
    return a.follows ? { follows: a.sizing === "FILL" ? "FILL" : "HUG" } : a.bound !== null ? { bound: a.bound } : { size: fine(a.size) };
  };
  var axisShown = (v) => {
    const a = v;
    return a.sizing === "FILL" ? "(fill)" : String(Math.round(a.size * 100) / 100);
  };
  function addSize(w, n) {
    for (const k of ["width", "height"]) w.add({ key: k, label: k, read: () => readAxis(n, k), view: axisView, show: axisShown });
  }
  function sizeTo(w, n) {
    const of = (k) => {
      const to = w.to(k);
      const now = readAxis(n, k);
      return to.follows && now.follows && to.sizing === now.sizing ? n[k] : to.size;
    };
    return { width: of("width"), height: of("height") };
  }
  var sizingTo = (w, k) => w.to(k).sizing;
  var sizingField = (k) => SIZING_OF[k];
  function inFlow(n) {
    const p = n.parent;
    return !!p && "layoutMode" in p && p.layoutMode !== "NONE" && !("layoutPositioning" in n && n.layoutPositioning === "ABSOLUTE");
  }
  function addPlace(w, n) {
    const flows = () => inFlow(n);
    for (const k of ["x", "y"]) w.add({
      key: k,
      label: "position",
      read: () => ({ v: n[k], flows: flows() }),
      view: (v) => {
        const c = v;
        return c.flows ? "flow" : fine(c.v);
      }
    });
  }
  var coordTo = (w, k) => w.to(k).v;
  function boundId(n, k) {
    const bv = "boundVariables" in n ? getF(n, "boundVariables") : void 0;
    const a = isObj10(bv) ? getF(bv, k) : void 0;
    const id = isObj10(a) ? getF(a, "id") : void 0;
    return typeof id === "string" ? id : null;
  }
  function addField(w, n, k, label9) {
    w.add({ key: k, label: label9, read: () => ({ v: getF(n, k), bound: boundId(n, k) }), view: (v) => {
      const f = v;
      return f.bound !== null ? { bound: f.bound } : { v: meaning(f.v) };
    } });
  }
  var fieldTo = (w, k) => w.to(k).v;
  function addStyled(w, n, k, link, label9) {
    w.add({
      key: k,
      label: label9,
      read: () => ({ v: getF(n, k), style: link in n ? getF(n, link) : void 0 }),
      view: (v) => {
        const s = v;
        return typeof s.style === "string" && s.style ? { style: s.style } : { v: meaning(s.v) };
      }
    });
  }
  var styledTo = (w, k) => w.to(k);

  // src/hand-edits.ts
  var near = (a, b) => Math.abs(a - b) <= 0.6 / 255;
  function wordsEdited(n, s) {
    return !(s.propRefs && s.propRefs.characters !== void 0) && n.characters !== textOf(s);
  }
  function isSolid(p, hex2, opacity) {
    const c = parseHexColor(hex2);
    if (!p || !c || p.type !== "SOLID" || p.visible === false) return false;
    const alpha = (c.a === void 0 ? 1 : c.a) * (opacity === void 0 ? 1 : opacity);
    return near(p.color.r, c.r) && near(p.color.g, c.g) && near(p.color.b, c.b) && near(p.opacity === void 0 ? 1 : p.opacity, alpha);
  }
  function madeBy(now, style, c) {
    const p = now[0];
    if (style !== "" || now.length !== 1 || !p || p.type !== "SOLID") return false;
    const isBound = !!p.boundVariables && !!p.boundVariables.color;
    return c.token ? isBound : !isBound && isSolid(p, c.color === void 0 ? "#000000" : c.color, void 0);
  }
  function paintsEdited(now, style, s, text) {
    if (s.styles && s.styles.fill !== void 0) return style === "";
    if (style !== "") return true;
    const bound = s.tokens && s.tokens.fills;
    const names = bound === void 0 ? [] : typeof bound === "string" ? [bound] : bound;
    const want = s.fills ? s.fills : names.length ? names.map((v) => ({ type: "solid", tokens: { color: v } })) : text ? [{ type: "solid", color: s.font && s.font.color !== void 0 ? s.font.color : "#000000" }] : [];
    if (now.length !== want.length) return true;
    return want.some((f, i) => {
      const p = now[i];
      if (f.type === "image") return !p || p.type !== "IMAGE";
      const isBound = !!p && p.type === "SOLID" && !!p.boundVariables && !!p.boundVariables.color;
      if (f.tokens && f.tokens.color !== void 0) return !isBound;
      return isBound || !isSolid(p, f.color === void 0 ? "#000000" : f.color, f.opacity);
    });
  }
  function runColourEdited(n, s) {
    if (n.characters !== textOf(s) || !n.characters.length) return false;
    const now = n.getStyledTextSegments(["fills", "fillStyleId"]);
    return placeRuns(s.runs || []).some(({ run: run2, start, end: end2 }) => {
      const token = !!(run2.tokens && run2.tokens.fills !== void 0), color = run2.font && run2.font.color;
      const want = token ? { token } : color !== void 0 ? { color } : null;
      return now.some((r) => {
        const style = typeof r.fillStyleId === "string" ? r.fillStyleId : "";
        return r.start < end2 && r.end > start && (want ? !madeBy(r.fills, style, want) : paintsEdited(r.fills, style, s, true));
      });
    });
  }
  function colourEdited(n, s) {
    if (n.type === "TEXT" && Array.isArray(s.runs)) return runColourEdited(n, s);
    if (!("fills" in n) || n.type !== "TEXT" && n.type !== "FRAME" || s.svg !== void 0 || s.svgFile !== void 0 || s.clone !== void 0) return false;
    const style = "fillStyleId" in n ? n.fillStyleId : "";
    if (n.fills === figma.mixed || style === figma.mixed) return true;
    return paintsEdited(n.fills, typeof style === "string" ? style : "", s, n.type === "TEXT");
  }
  function fontEdited(n, s) {
    if (Array.isArray(s.runs) || s.styles && s.styles.text !== void 0) return false;
    const f = fontOf(s.font);
    return n.fontName === figma.mixed || n.fontSize === figma.mixed || n.fontName.family !== f.family || n.fontName.style !== f.weight || s.font !== void 0 && s.font.size !== void 0 && Math.abs(n.fontSize - s.font.size) > 1e-3;
  }
  function handEdited(n, s) {
    if (n.type === "TEXT" && wordsEdited(n, s)) return true;
    if (colourEdited(n, s) || n.type === "TEXT" && fontEdited(n, s)) return true;
    if (s.name !== void 0 && n.name !== s.name) return true;
    if (!(s.propRefs && s.propRefs.visible !== void 0) && n.visible === (s.hidden === true)) return true;
    if ("opacity" in n && boundId(n, "opacity") === null && !(s.tokens && s.tokens.opacity !== void 0) && Math.abs(n.opacity - (s.opacity !== void 0 ? s.opacity : 1)) > 1e-3) return true;
    return false;
  }
  var WORDS = "put the words it has now in the spec";
  var fillOf = (s) => JSON.stringify([Array.isArray(s.runs) ? s.runs.map((r) => [r.text, r.font && r.font.color || null, r.tokens && r.tokens.fills || null]) : null, s.fills || null, s.tokens && s.tokens.fills || null, s.styles && s.styles.fill || null, s.fills || !s.font ? null : s.font.color || null]);
  function carriedFrom(n, was, next) {
    const out = {};
    if (wordsEdited(n, was) && textOf(was) === textOf(next) && n.characters !== textOf(next)) {
      if (Array.isArray(next.runs)) return { problem: "its words were changed by hand to \u201C" + n.characters + "\u201D, and the spec's `runs` say the old ones", way: WORDS };
      if (!n.characters.length) return { problem: "its words were deleted by hand, and the spec still has them", way: "leave the text out of the spec, or give it other words" };
      out.words = n.characters;
    }
    if (fillOf(was) === fillOf(next) && colourEdited(n, was)) {
      if (n.fills === figma.mixed && (out.words !== void 0 ? out.words : textOf(next)) !== n.characters) return { problem: "part of it was coloured by hand, and the spec's new words leave that colour no place", way: "give the text `fills` (or `runs` with colours) that say what it should be" };
      out.colour = true;
    }
    if (!Array.isArray(next.runs) && JSON.stringify(was.font || null) === JSON.stringify(next.font || null) && fontEdited(n, was)) out.font = true;
    if (was.name !== void 0 && was.name === next.name && n.name !== was.name) out.name = n.name;
    return Object.keys(out).length ? out : null;
  }
  async function carryOver(from, to, c, still) {
    if (c.name !== void 0) to.name = c.name;
    if (c.words !== void 0) to.characters = c.words;
    if (!c.colour) return;
    if (from.fills !== figma.mixed) {
      setFills(to, from.fills.slice());
      const style = from.fillStyleId;
      if (typeof style === "string" && style) {
        await to.setFillStyleIdAsync(style);
        still();
      }
      return;
    }
    if (from.characters !== to.characters) return;
    for (const r of from.getStyledTextSegments(["fills", "fillStyleId"])) {
      to.setRangeFills(r.start, r.end, r.fills.slice());
      if (r.fillStyleId) {
        await to.setRangeFillStyleIdAsync(r.start, r.end, r.fillStyleId);
        still();
      }
    }
  }

  // src/keyed-store.ts
  var KEY_DATA = "dtwin.key";
  var SPEC_DATA = "dtwin.spec";
  var ID_DATA = "dtwin.id";
  var indexEntry = (key) => "dtwin.key:" + key;
  function markNode(n, key) {
    n.setPluginData(KEY_DATA, key);
    n.setPluginData(ID_DATA, key ? n.id : "");
  }
  function stampNode(n, key, spec) {
    markNode(n, key);
    n.setPluginData(SPEC_DATA, JSON.stringify(ownSpec(spec)));
  }
  function ownership(n, key) {
    if (!key || n.getPluginData(KEY_DATA) !== key) return "foreign";
    const id = n.getPluginData(ID_DATA);
    return id === n.id ? "ours" : id === "" ? "legacy" : "foreign";
  }
  var keyBuilt = (n, key) => ownership(n, key) !== "foreign";
  function readIndex(key) {
    return figma.root.getPluginData(indexEntry(key));
  }
  function writeIndex(key, id) {
    figma.root.setPluginData(indexEntry(key), id);
  }
  var isObj11 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var holds = (n) => n.type === "FRAME" || n.type === "COMPONENT" || n.type === "COMPONENT_SET";
  function readOld(n, key) {
    let spec;
    try {
      spec = JSON.parse(n.getPluginData(SPEC_DATA));
    } catch {
      return null;
    }
    if (!isObj11(spec)) return null;
    const children = [];
    if (holds(n)) {
      for (const c of n.children) {
        if (!keyBuilt(c, key)) continue;
        const o = readOld(c, key);
        if (o) children.push(o);
      }
    }
    return { ref: n, spec, children, ...handEdited(n, spec) ? { edited: true } : {} };
  }

  // src/node-lookup.ts
  async function nodeById(id) {
    const n = await figma.getNodeByIdAsync(id);
    return n && inDocument(n) ? n : null;
  }
  function inDocument(n) {
    let top = n;
    for (; ; ) {
      if (top.removed) return false;
      const p = top.parent;
      if (!p) break;
      top = p;
    }
    if (top.type === "DOCUMENT") return true;
    return (top.type === "COMPONENT" || top.type === "COMPONENT_SET") && top.remote === true;
  }
  function noNode(id, what = "node") {
    return "no " + what + " with id '" + id + "' (invalid or removed)";
  }
  function stillInDocument(n, what = "node", prefix = "") {
    if (!inDocument(n)) throw new Error(prefix + noNode(n.id, what));
  }
  function goneFrom(n, bad, what = "node", prefix = "") {
    if (inDocument(n)) return false;
    bad(prefix + noNode(n.id, what));
    return true;
  }
  function goneAmong(nodes, bad, what = "node", prefix = "") {
    for (const n of nodes) if (goneFrom(n, bad, what, prefix)) return true;
    return false;
  }
  function takeBack(nodes, ours = idsOf2(nodes)) {
    for (const n of nodes) {
      if (removedWith(n)) continue;
      const other = otherBelow(n, ours);
      if (other) throw new Error("'" + n.name + "' (" + n.id + ") now holds '" + other.name + "' (" + other.id + "), a layer the batch did not make, so it stays: taking it back would delete that layer too");
    }
    for (const n of nodes) if (!removedWith(n)) n.remove();
  }
  function idsOf2(nodes) {
    const out = /* @__PURE__ */ new Set();
    for (const n of nodes) out.add(n.id);
    return out;
  }
  function otherBelow(n, ours) {
    if (n.type === "INSTANCE" || !("children" in n)) return null;
    for (const c of n.children) {
      if (!ours.has(c.id)) return c;
      const d = otherBelow(c, ours);
      if (d) return d;
    }
    return null;
  }
  function removedWith(n) {
    for (let a = n; a; a = a.parent) if (a.removed) return true;
    return false;
  }
  function stillToRestore(n, what = "node") {
    if (removedWith(n)) throw new Error(noNode(n.id, what));
  }
  function holding(n, consent2, what = "node", prefix = "") {
    return () => {
      stillInDocument(n, what, prefix);
      consent2();
    };
  }

  // src/effect-of.ts
  function effectOf(e) {
    if (!("color" in e)) return { type: e.type === "layer_blur" ? "LAYER_BLUR" : "BACKGROUND_BLUR", blurType: "NORMAL", radius: e.radius, visible: true };
    const c = parseHexColor(e.color);
    const color = c ? { r: c.r, g: c.g, b: c.b, a: c.a === void 0 ? 1 : c.a } : { r: 0, g: 0, b: 0, a: 1 };
    const base2 = { color, offset: { x: e.offset.x, y: e.offset.y }, radius: e.radius, spread: e.spread === void 0 ? 0 : e.spread, visible: true, blendMode: "NORMAL" };
    return e.type === "drop_shadow" ? { type: "DROP_SHADOW", ...base2, showShadowBehindNode: e.behindNode === true } : { type: "INNER_SHADOW", ...base2 };
  }
  function boundEffect(e, variables) {
    let out = effectOf(e);
    const tok = e.tokens || {};
    for (const k of Object.keys(tok)) {
      const ref2 = tok[k];
      if (ref2 === void 0) continue;
      const v = variables.get(ref2);
      if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
      out = figma.variables.setBoundVariableForEffect(out, k, v);
    }
    return out;
  }
  function effectUses(index, op, at3, effects) {
    const out = [];
    (effects || []).forEach((e, i) => {
      const et = e.tokens || {};
      for (const k of Object.keys(et)) {
        const ref2 = et[k];
        if (typeof ref2 === "string") out.push({ index, op, path: at3 + ".effects[" + i + "].tokens." + k, kind: "variable", ref: ref2, type: k === "color" ? "COLOR" : "FLOAT" });
      }
    });
    return out;
  }

  // src/tree-refs.ts
  var noRefs = () => ({ instances: /* @__PURE__ */ new Map(), variables: /* @__PURE__ */ new Map(), textStyles: /* @__PURE__ */ new Map(), paintStyles: /* @__PURE__ */ new Map(), effectStyles: /* @__PURE__ */ new Map(), components: /* @__PURE__ */ new Map() });
  var isKey = (ref2) => /^[0-9a-f]{40}$/i.test(ref2);
  function usesOf(index, s, at3, out, labels) {
    const kind = nodeKind(s);
    const lab = labels.get(s);
    const path = lab !== void 0 ? lab : at3;
    if (kind === "CLONE") return out;
    const op = "createTree";
    if (kind === "INSTANCE" && s.component !== void 0) out.push({ index, op, path: path + ".component", kind: "component", ref: s.component, node: s });
    if (at3 === "tree" && componentRootOf(s)) {
      const defaults = /* @__PURE__ */ new Set();
      for (const [, d] of propDefsOf(s)) if (d.type === "INSTANCE_SWAP" && typeof d.default === "string") defaults.add(d.default);
      for (const ref2 of propDefComponents(s)) {
        const u = { index, op, path: path + ".props", kind: "component", ref: ref2 };
        if (defaults.has(ref2)) u.swapDefault = true;
        else u.suggestion = true;
        out.push(u);
      }
    }
    if (kind === "TEXT" && s.styles && s.styles.text !== void 0) out.push({ index, op, path: path + ".styles.text", kind: "textStyle", ref: s.styles.text });
    if (kind === "TEXT" && s.runs) out.push(...runUses(index, op, path, s.runs));
    out.push(...paintStyleUses(index, op, path, s.styles));
    out.push(...effectUses(index, op, path, s.effects));
    (s.fills || []).forEach((f, i) => {
      if (f.type !== "image" && f.tokens) out.push({ index, op, path: path + ".fills[" + i + "].tokens.color", kind: "variable", ref: f.tokens.color, type: "COLOR" });
    });
    const t = s.tokens || {};
    for (const k of Object.keys(t)) {
      const v = t[k];
      if (v === void 0) continue;
      const names = typeof v === "string" ? [v] : v;
      const type = k === "fills" || k === "strokes" || k === "color" ? "COLOR" : "FLOAT";
      if (k === "fills" && s.fills) continue;
      names.forEach((ref2, i) => out.push({ index, op, path: path + ".tokens." + k + (names.length > 1 ? "[" + i + "]" : ""), kind: "variable", ref: ref2, type }));
    }
    (s.children || []).forEach((c, i) => usesOf(index, c, path + ".children[" + i + "]", out, labels));
    return out;
  }
  function treeUses(specs) {
    const uses = [];
    for (const [index, { spec, labels }] of specs) usesOf(index, spec, "tree", uses, labels);
    return uses;
  }
  function paintStyleUses(index, op, path, styles) {
    const out = [];
    for (const k of ["fill", "stroke", "effect"]) {
      const ref2 = styles && styles[k];
      if (ref2 !== void 0) out.push({ index, op, path: path + ".styles." + k, kind: k === "effect" ? "effectStyle" : "paintStyle", ref: ref2 });
    }
    return out;
  }
  function runUses(index, op, path, runs) {
    const out = [];
    runs.forEach((r, i) => {
      const at3 = path + ".runs[" + i + "]";
      if (r.textStyle !== void 0) out.push({ index, op, path: at3 + ".textStyle", kind: "textStyle", ref: r.textStyle });
      const fills = r.tokens && r.tokens.fills;
      const ref2 = typeof fills === "string" ? fills : Array.isArray(fills) ? fills[0] : void 0;
      if (ref2 !== void 0) out.push({ index, op, path: at3 + ".tokens.fills", kind: "variable", ref: ref2, type: "COLOR" });
    });
    return out;
  }
  function patchUses(index, set) {
    const out = [];
    const op = "patch";
    (set.fills || []).forEach((f, i) => {
      if (f.type !== "image" && f.tokens) out.push({ index, op, path: "set.fills[" + i + "].tokens.color", kind: "variable", ref: f.tokens.color, type: "COLOR" });
    });
    const t = set.tokens || {};
    for (const k of Object.keys(t)) {
      const v = t[k];
      if (v === void 0 || v === null) continue;
      if (k === "fills" && set.fills) continue;
      const names = typeof v === "string" ? [v] : v;
      const type = k === "fills" || k === "strokes" ? "COLOR" : "FLOAT";
      names.forEach((ref2, i) => out.push({ index, op, path: "set.tokens." + k + (names.length > 1 ? "[" + i + "]" : ""), kind: "variable", ref: ref2, type }));
    }
    if (set.styles && set.styles.text !== void 0) out.push({ index, op, path: "set.styles.text", kind: "textStyle", ref: set.styles.text });
    out.push(...paintStyleUses(index, op, "set", set.styles));
    out.push(...effectUses(index, op, "set", set.effects));
    if (set.runs) out.push(...runUses(index, op, "set", set.runs));
    return out;
  }
  var WAIT = /* @__PURE__ */ Symbol("wait");
  var ImportsRevoked = class extends Error {
  };
  async function resolveRefs(uses, loadFont) {
    const refs2 = noRefs();
    const problems = [];
    if (!uses.length) return { refs: refs2, problems, imports: async () => ({ problems: [], revoked: false }), importCount: 0 };
    const file = fileLookups();
    const swapImports = /* @__PURE__ */ new Map();
    const swapsImported = /* @__PURE__ */ new Map();
    const waiting = [];
    const swapOf = async (ref2) => {
      const f = await lookup("component", ref2, () => file.component(ref2));
      if ("error" in f) return f;
      let c;
      if ("later" in f) {
        const got = swapsImported.get(ref2);
        if (!got) {
          swapImports.set(ref2, f.later);
          return { later: true };
        }
        if ("error" in got) return { error: importFailed({ index: 0, op: "createTree", path: "", kind: "component", ref: ref2 }, got.error) };
        c = got.item;
      } else c = f.ok;
      if (!inDocument(c)) return { error: noNode(c.id, "component") };
      return { ok: c.type === "COMPONENT_SET" ? c.defaultVariant : c };
    };
    const found = /* @__PURE__ */ new Map();
    const lookup = (kind, ref2, run2) => {
      const k = kind + "\0" + ref2;
      let p = found.get(k);
      if (!p) {
        p = run2();
        found.set(k, p);
      }
      return p;
    };
    const report = reporter(problems);
    const bad = report.bad;
    const imported = [];
    for (const u of uses) {
      const f = u.kind === "component" && (u.suggestion || u.swapDefault) ? await lookup(u.kind, (u.swapDefault ? "default" : "suggest") + "\0" + u.ref, () => file.swapDef(u.ref, u.swapDefault === true)) : u.kind === "component" ? await lookup(u.kind, u.ref, () => file.component(u.ref)) : u.kind === "variable" ? await lookup(u.kind, u.ref, () => file.variable(u.ref)) : await lookup(u.kind, u.ref, () => file.style(u.ref, u.kind === "paintStyle" ? "PAINT" : u.kind === "effectStyle" ? "EFFECT" : "TEXT"));
      if ("error" in f) {
        bad(u, f.error);
        continue;
      }
      if ("later" in f) {
        const typed = file.libraryType(u.ref);
        if (u.kind === "variable" && typed && u.type && typed !== u.type) {
          bad(u, typeMismatch(u, typed));
          continue;
        }
        imported.push({ use: u, get: f.later, local: f.local === true });
        continue;
      }
      const err = await accept(u, f.ok, refs2, loadFont, swapOf);
      if (err === WAIT) waiting.push({ use: u, item: f.ok });
      else if (err) bad(u, err);
    }
    report.finish();
    const importCount = (/* @__PURE__ */ new Set([...imported.map((i) => i.use.kind + "\0" + i.use.ref), ...[...swapImports.keys()].map((ref2) => "component\0" + ref2)])).size;
    return {
      refs: refs2,
      problems,
      importCount,
      async imports(allowed2) {
        const late = [];
        const lateReport = reporter(late);
        const once = /* @__PURE__ */ new Map();
        let landed = 0;
        for (const { use, get, local } of imported) {
          const k = use.kind + "\0" + use.ref;
          let got = once.get(k);
          if (!got) {
            if (!allowed2()) return { problems: [], revoked: true, imported: landed };
            try {
              got = { item: await get(allowed2) };
              if (!local) landed++;
            } catch (e) {
              if (e instanceof ImportsRevoked) return { problems: [], revoked: true, imported: landed };
              got = { error: e };
            }
            once.set(k, got);
          }
          if ("error" in got) {
            lateReport.bad(use, importFailed(use, got.error));
            continue;
          }
          const err = await accept(use, got.item, refs2, loadFont, swapOf);
          if (err === WAIT) waiting.push({ use, item: got.item });
          else if (err) lateReport.bad(use, err);
        }
        if (late.length) {
          lateReport.finish();
          return { problems: late, revoked: false, imported: landed };
        }
        for (const [ref2, get] of swapImports) {
          const k = "component\0" + ref2;
          let got = once.get(k);
          if (!got) {
            if (!allowed2()) return { problems: [], revoked: true, imported: landed };
            try {
              got = { item: await get(allowed2) };
              landed++;
            } catch (e) {
              if (e instanceof ImportsRevoked) return { problems: [], revoked: true, imported: landed };
              got = { error: e };
            }
            once.set(k, got);
          }
          swapsImported.set(ref2, got);
          if ("item" in got) refs2.components.set(ref2, got.item);
        }
        for (const { use, item } of waiting) {
          const err = await accept(use, item, refs2, loadFont, swapOf);
          if (err) lateReport.bad(use, err === WAIT ? "a component it swaps to could not be imported" : err);
        }
        lateReport.finish();
        return { problems: late, revoked: false, imported: landed };
      }
    };
  }
  function reporter(out) {
    const reported = /* @__PURE__ */ new Map();
    return {
      bad(u, message) {
        const k = u.index + "\0" + u.kind + "\0" + u.ref + "\0" + message;
        const seen = reported.get(k);
        if (seen) {
          seen.more++;
          return;
        }
        const problem = { index: u.index, op: u.op, message: u.path + ": " + message };
        reported.set(k, { problem, more: 0 });
        out.push(problem);
      },
      finish() {
        for (const { problem, more } of reported.values()) if (more) problem.message += " (and " + more + " more place" + (more === 1 ? "" : "s") + " in this spec)";
      }
    };
  }
  function importFailed(u, e) {
    const what = u.kind === "component" ? "component" : u.kind === "variable" ? "variable" : u.kind === "paintStyle" ? "paint style" : u.kind === "effectStyle" ? "effect style" : "text style";
    return "no " + what + " in this file or an enabled library has the key '" + u.ref + "'" + (e instanceof Error && e.message ? " (" + e.message + ")" : "");
  }
  var typeMismatch = (u, actual) => "variable '" + u.ref + "' holds a " + actual.toLowerCase() + ", and this field takes a " + (u.type || "").toLowerCase() + " variable";
  async function accept(u, item, refs2, loadFont, swapOf) {
    if (u.kind === "variable") {
      const v = item;
      if (u.type && v.resolvedType !== u.type) return typeMismatch(u, v.resolvedType);
      refs2.variables.set(u.ref, v);
      return null;
    }
    if (u.kind === "textStyle") {
      const st = item;
      if (st.type !== "TEXT") return "'" + u.ref + "' is a " + st.type.toLowerCase() + " style, not a text style";
      const font = st.fontName;
      const err = await loadFont(font);
      if (err) return "text style '" + st.name + "': its " + err;
      refs2.textStyles.set(u.ref, st);
      return null;
    }
    if (u.kind === "paintStyle") {
      const st = item;
      if (st.type !== "PAINT") return "'" + u.ref + "' is a " + st.type.toLowerCase() + " style, not a paint style";
      refs2.paintStyles.set(u.ref, st);
      return null;
    }
    if (u.kind === "effectStyle") {
      const st = item;
      if (st.type !== "EFFECT") return "'" + u.ref + "' is a " + st.type.toLowerCase() + " style, not an effect style";
      refs2.effectStyles.set(u.ref, st);
      return null;
    }
    const c = item;
    if (!inDocument(c)) return noNode(c.id, "component");
    const node = u.node;
    if (!node) {
      refs2.components.set(u.ref, c);
      return null;
    }
    const set = c.type === "COMPONENT_SET" ? c : c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
    let defs;
    try {
      defs = (set || c).componentPropertyDefinitions;
    } catch {
      defs = {};
    }
    const cname = (set || c).name;
    const mapped = mapProps(valueProps(node.props || {}), defs, cname, true);
    if ("errors" in mapped) return mapped.errors.join("; ");
    let wait = false;
    for (const key of Object.keys(mapped.ok)) {
      const d = Object.prototype.hasOwnProperty.call(defs, key) ? defs[key] : void 0;
      const v = mapped.ok[key];
      if (!d || d.type !== "INSTANCE_SWAP" || typeof v !== "string") continue;
      const g = await swapOf(v);
      if ("later" in g) wait = true;
      else if ("error" in g) return "property '" + key + "' of '" + cname + "' swaps to a component: " + g.error;
    }
    if (!wait) {
      const swapErr = await swapIds(mapped.ok, defs, cname, async (ref2) => {
        const g = await swapOf(ref2);
        return "later" in g ? { error: "component '" + ref2 + "' is not imported yet" } : g;
      });
      if (swapErr) return swapErr;
    }
    if (!inDocument(c)) return noNode(c.id, "component");
    const main = c.type === "COMPONENT_SET" ? c.defaultVariant : c;
    const shown4 = set ? variantFor(set, main, mapped.ok, defs) : main;
    if ("missing" in shown4) {
      const have = set ? set.children.filter((k) => k.type === "COMPONENT").map((k) => k.name) : [];
      return "component '" + (set || c).name + "' has no variant " + shown4.missing + (have.length ? "; closest: " + quoteList(nearestNames(shown4.missing, have)) : "");
    }
    if (shown4.layoutMode === "NONE") for (const axis of ["widthMode", "heightMode"]) {
      if (node[axis] === "hug") return "component '" + (set || c).name + "' has no auto-layout, so its instance cannot `" + axis + ': "hug"`';
    }
    if (wait) return WAIT;
    refs2.instances.set(node, { main, props: mapped.ok });
    return null;
  }
  function putOwn(o, k, v) {
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  function variantFor(set, start, props, defs) {
    const has3 = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const want = {};
    const from = start.variantProperties || {};
    const givenAt = (k) => {
      const g = has3(props, k) ? props[k] : void 0;
      return typeof g === "string" ? g : void 0;
    };
    for (const k of Object.keys(defs)) {
      const d = defs[k];
      if (!d || d.type !== "VARIANT") continue;
      const given2 = givenAt(k);
      const v = given2 !== void 0 ? given2 : has3(from, k) ? from[k] : void 0;
      if (typeof v === "string") putOwn(want, k, v);
    }
    const given = Object.keys(want).some((k) => givenAt(k) !== void 0);
    const matches = (c) => {
      const vp = c.variantProperties || {};
      return Object.keys(want).every((k) => has3(vp, k) && vp[k] === want[k]);
    };
    if (!given || matches(start)) return start;
    for (const c of set.children) if (c.type === "COMPONENT" && matches(c)) return c;
    return { missing: Object.keys(want).map((k) => k + "=" + want[k]).join(", ") };
  }
  async function swapIds(props, defs, component, swapOf) {
    for (const key of Object.keys(props)) {
      const d = Object.prototype.hasOwnProperty.call(defs, key) ? defs[key] : void 0;
      const v = props[key];
      if (!d || d.type !== "INSTANCE_SWAP" || typeof v !== "string") continue;
      const got = await swapOf(v);
      if ("error" in got) return "property '" + key + "' of '" + component + "' swaps to a component: " + got.error;
      putOwn(props, key, got.ok.id);
    }
    return null;
  }
  function mapProps(given, defs, component, swaps = false) {
    const keys = Object.keys(defs);
    const bare2 = (k) => {
      const i = k.lastIndexOf("#");
      return i > 0 ? k.slice(0, i) : k;
    };
    const ok = {};
    const errors = [];
    for (const name of Object.keys(given)) {
      const value = given[name];
      if (value === void 0) continue;
      const hits = keys.indexOf(name) >= 0 ? [name] : keys.filter((k) => bare2(k) === name);
      const key = hits[0];
      if (key === void 0) {
        const near6 = nearestNames(name, keys.map(bare2));
        errors.push("component '" + component + "' has no property '" + name + "'" + (near6.length ? "; closest: " + quoteList(near6) : keys.length ? "" : " (it has none)"));
        continue;
      }
      if (hits.length > 1) {
        errors.push("component '" + component + "' has " + hits.length + " properties named '" + name + "' \u2014 pass one's full key: " + quoteList(hits.slice(0, 3)));
        continue;
      }
      const def = defs[key];
      if (!def) continue;
      if (def.type === "VARIANT") {
        const options = def.variantOptions || [];
        if (typeof value !== "string" || options.indexOf(value) < 0) {
          const near6 = typeof value === "string" ? nearestNames(value, options) : options.slice(0, 3);
          errors.push("property '" + name + "' of '" + component + "' has no value " + JSON.stringify(value) + (near6.length ? "; closest: " + quoteList(near6) : ""));
          continue;
        }
      } else if (def.type === "BOOLEAN") {
        if (typeof value !== "boolean") {
          errors.push("property '" + name + "' of '" + component + "' is a boolean: give true or false");
          continue;
        }
      } else if (def.type === "TEXT") {
        if (typeof value !== "string") {
          errors.push("property '" + name + "' of '" + component + "' is a text: give a string");
          continue;
        }
      } else if (def.type === "INSTANCE_SWAP" && swaps) {
        if (typeof value !== "string" || !value.trim()) {
          errors.push("property '" + name + "' of '" + component + "' swaps the nested instance: give a component (its exact name, key or id)");
          continue;
        }
      } else {
        errors.push("property '" + name + "' of '" + component + "' swaps a nested instance, which a write cannot set yet");
        continue;
      }
      putOwn(ok, key, value);
    }
    return errors.length ? { errors } : { ok };
  }
  function fileLookups() {
    let components2 = null;
    let variables = null;
    let styles = null;
    let paints3 = null;
    let effects = null;
    let library = null;
    const libraryTypes = /* @__PURE__ */ new Map();
    const allComponents = () => {
      if (!components2) components2 = (async () => {
        const out = [];
        for (const page of figma.root.children) {
          try {
            await page.loadAsync();
            out.push(...page.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] }));
          } catch {
          }
        }
        return out;
      })();
      return components2;
    };
    const libraryVariables = () => {
      if (!library) library = (async () => {
        const out = [];
        let colls = [];
        try {
          colls = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
        } catch {
          colls = [];
        }
        for (const c of colls) {
          try {
            for (const v of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) out.push({ ...v, libraryName: c.libraryName });
          } catch {
          }
        }
        return out;
      })();
      return library;
    };
    const ambiguous = (what, ref2, items) => ({ error: what + " '" + ref2 + "' matches " + items.length + " " + what + "s \u2014 pass one's key or id: " + items.slice(0, 3).map((x) => "'" + x.name + "' (" + x.id + ")").join(", ") });
    const none = (what, ref2, candidates, where) => ({ error: what + " '" + ref2 + "' matches no " + what + " " + where + (candidates.length ? "; closest: " + quoteList(candidates) : "") });
    return {
      libraryType: (ref2) => libraryTypes.get(ref2),
      async component(ref2) {
        const f = await this.findComponent(ref2);
        if (!("ok" in f)) return f;
        const c = f.ok;
        const owner = c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : c;
        const planned = owner.remote ? void 0 : plannedComponent(owner.name);
        if (planned !== void 0) return { error: "component '" + ref2 + "' is one ops[" + planned + "] of this batch updates, and a batch resolves every name before it runs \u2014 use it in a later call" };
        return f;
      },
      // A swap property's default or suggestion naming a component the batch updates. An update keeps a set's and a
      // standalone component's node (id and key), so a suggestion (which keeps the key) may name either, and a default
      // (which keeps the id it shows) a standalone component. A variant inside a set may be dropped or renamed by the
      // update, and a set's default variant may change: those are refused like an instance's use.
      async swapDef(ref2, isDefault) {
        const f = await this.findComponent(ref2);
        if (!("ok" in f)) return f;
        const c = f.ok;
        const inSet = c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
        const owner = inSet || c;
        const planned = owner.remote ? void 0 : plannedComponent(owner.name);
        if (planned === void 0) return f;
        if (!inSet && !(isDefault && c.type === "COMPONENT_SET")) return f;
        return { error: "component '" + ref2 + "' is " + (inSet ? "a variant of '" + owner.name + "'" : "a set") + " that ops[" + planned + "] of this batch updates, and a batch resolves every name before it runs \u2014 " + (isDefault ? "default to it in a later call" : "suggest the set, or use it in a later call") };
      },
      async findComponent(ref2) {
        let byId = null;
        try {
          byId = /^[I\d][\d:;I-]*$/.test(ref2) ? await nodeById(ref2) : null;
        } catch {
          byId = null;
        }
        if (byId && (byId.type === "COMPONENT" || byId.type === "COMPONENT_SET")) return { ok: byId };
        const all = (await allComponents()).filter(inDocument);
        const exact = all.filter((c) => c.key === ref2 || c.id === ref2);
        const first2 = exact[0];
        if (first2 && exact.length === 1) return { ok: first2 };
        if (isKey(ref2)) return { later: (allowed2) => importComponent(ref2, allowed2) };
        const named2 = all.filter((c) => !(c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET"));
        const m = matchByName(ref2, named2, (c) => c.name);
        if (m.kind === "one") return { ok: m.item };
        if (m.kind === "many") return ambiguous("component", ref2, m.matches);
        const planned = plannedComponent(ref2);
        if (planned !== void 0) return { error: "component '" + ref2 + "' matches no component in this file yet: ops[" + planned + "] of this batch makes it, and a batch resolves every name before it runs \u2014 create it in an earlier call, then use it" };
        return none("component", ref2, m.candidates, "in this file (a library component is named by its key)");
      },
      async variable(ref2) {
        let byId = null;
        try {
          byId = ref2.indexOf("VariableID:") === 0 ? await figma.variables.getVariableByIdAsync(ref2) : null;
        } catch {
          byId = null;
        }
        if (byId) return { ok: byId };
        if (!variables) variables = figma.variables.getLocalVariablesAsync();
        const locals = await variables;
        const exact = locals.filter((v) => v.id === ref2 || v.key === ref2);
        const first2 = exact[0];
        if (first2 && exact.length === 1) return { ok: first2 };
        if (isKey(ref2)) {
          const inUse = await remoteVariableByKey(ref2);
          if (inUse) return { ok: inUse };
          const listed2 = (await libraryVariables()).filter((v) => v.key === ref2)[0];
          if (listed2) libraryTypes.set(ref2, listed2.resolvedType);
          return { later: () => figma.variables.importVariableByKeyAsync(ref2) };
        }
        const m = matchByName(ref2, locals, (v) => v.name);
        const planned = plannedVariables(ref2);
        if (planned.length) return later("variable", ref2, planned, m.kind === "one" ? 1 : m.kind === "many" ? m.matches.length : 0, libraryTypes);
        if (m.kind === "one") return { ok: m.item };
        if (m.kind === "many") return ambiguous("variable", ref2, m.matches);
        const lib = (await libraryVariables()).filter((v) => v.name === ref2);
        const one = lib[0];
        if (one && lib.length === 1) {
          libraryTypes.set(ref2, one.resolvedType);
          return { later: () => figma.variables.importVariableByKeyAsync(one.key) };
        }
        if (lib.length > 1) return { error: "variable '" + ref2 + "' matches " + lib.length + " library variables \u2014 pass one's key: " + lib.slice(0, 3).map((v) => "'" + v.name + "' in '" + v.libraryName + "' (" + v.key + ")").join(", ") };
        const near6 = nearestNames(ref2, [...locals.map((v) => v.name), ...(await libraryVariables()).map((v) => v.name)]);
        return none("variable", ref2, near6, "in this file or an enabled library");
      },
      async style(ref2, type) {
        const what = type === "TEXT" ? "text style" : type === "PAINT" ? "paint style" : "effect style";
        let locals;
        if (type === "TEXT") {
          if (!styles) styles = figma.getLocalTextStylesAsync();
          locals = await styles;
        } else if (type === "PAINT") {
          if (!paints3) paints3 = figma.getLocalPaintStylesAsync();
          locals = await paints3;
        } else {
          if (!effects) effects = figma.getLocalEffectStylesAsync();
          locals = await effects;
        }
        const exact = locals.filter((st) => st.id === ref2 || st.key === ref2);
        const first2 = exact[0];
        if (first2 && exact.length === 1) return { ok: first2 };
        let byId = null;
        try {
          byId = ref2.indexOf("S:") === 0 ? await figma.getStyleByIdAsync(ref2) : null;
        } catch {
          byId = null;
        }
        if (byId) return { ok: byId };
        if (isKey(ref2)) return { later: () => figma.importStyleByKeyAsync(ref2) };
        const m = matchByName(ref2, locals, (st) => st.name);
        const planned = plannedStyles(ref2, type);
        if (planned.length) return later(what, ref2, planned, m.kind === "one" ? 1 : m.kind === "many" ? m.matches.length : 0, libraryTypes);
        if (m.kind === "one") return { ok: m.item };
        if (m.kind === "many") return ambiguous(what, ref2, m.matches);
        return none(what, ref2, m.candidates, "in this file (a library style is named by its key)");
      }
    };
  }
  async function componentInFile(ref2) {
    const f = await fileLookups().component(ref2);
    if ("error" in f) return f;
    if ("later" in f) return { error: "component '" + ref2 + "' is a library's that this file does not have yet; place an instance of it first (a createTree spec naming it by key), then swap to it" };
    return { ok: f.ok };
  }
  async function swapTarget(ref2) {
    const f = await fileLookups().component(ref2);
    if ("error" in f) return f;
    if ("later" in f) return { error: "component '" + ref2 + "' is a library's that this file does not have yet; use it in an instance first (by its key), then swap to it" };
    return { ok: f.ok.type === "COMPONENT_SET" ? f.ok.defaultVariant : f.ok };
  }
  function later(what, ref2, planned, inFile, types) {
    const one = planned[0];
    if (!one || planned.length + inFile > 1) {
      return { error: what + " '" + ref2 + "' would match " + (planned.length + inFile) + " " + what + "s once this batch runs (" + planned.map(plannedWhere).join("; ") + (inFile ? "; the file has " + inFile + " already" : "") + ") \u2014 give the new one a name of its own" };
    }
    if (one.type) types.set(ref2, one.type);
    return {
      local: true,
      later: async () => {
        if (!one.made) throw new Error(what + " '" + ref2 + "' was to be made by ops[" + one.op + "], which has not run");
        return one.made;
      }
    };
  }
  async function remoteVariablesInUse() {
    const ids = /* @__PURE__ */ new Set();
    const scan = (v, depth) => {
      if (!v || typeof v !== "object" || depth > 5) return;
      if (Array.isArray(v)) {
        for (const x of v) scan(x, depth + 1);
        return;
      }
      if (Reflect.get(v, "type") === "VARIABLE_ALIAS") {
        const id = Reflect.get(v, "id");
        if (typeof id === "string") ids.add(id);
        return;
      }
      for (const k of Object.keys(v)) scan(Reflect.get(v, k), depth + 1);
    };
    for (const v of await figma.variables.getLocalVariablesAsync()) scan(v.valuesByMode, 0);
    const styles = [...await figma.getLocalPaintStylesAsync(), ...await figma.getLocalTextStylesAsync(), ...await figma.getLocalEffectStylesAsync(), ...await figma.getLocalGridStylesAsync()];
    for (const st of styles) {
      scan(Reflect.get(st, "boundVariables"), 0);
      for (const k of ["paints", "effects", "layoutGrids"]) scan(Reflect.get(st, k), 0);
    }
    const out = /* @__PURE__ */ new Map();
    const get = async (id) => {
      try {
        return await figma.variables.getVariableByIdAsync(id);
      } catch {
        return null;
      }
    };
    const collections = /* @__PURE__ */ new Set();
    for (const id of ids) {
      const v = await get(id);
      if (v && v.remote) {
        out.set(v.id, v);
        collections.add(v.variableCollectionId);
      }
    }
    for (const cid of collections) {
      let c = null;
      try {
        c = await figma.variables.getVariableCollectionByIdAsync(cid);
      } catch {
        c = null;
      }
      for (const id of c ? c.variableIds : []) if (!out.has(id)) {
        const v = await get(id);
        if (v && v.remote) out.set(v.id, v);
      }
    }
    return [...out.values()];
  }
  async function remoteVariableByKey(key) {
    for (const v of await remoteVariablesInUse()) if (v.key === key) return v;
    return null;
  }
  async function importComponent(key, allowed2) {
    try {
      return await figma.importComponentByKeyAsync(key);
    } catch (e) {
      if (!allowed2()) throw new ImportsRevoked("'Allow edits' was turned off");
      try {
        return await figma.importComponentSetByKeyAsync(key);
      } catch {
        throw e;
      }
    }
  }
  async function slotImpact(ops) {
    const out = [];
    const file = fileLookups();
    const bare2 = (k) => {
      const i = k.lastIndexOf("#");
      return i > 0 ? k.slice(0, i) : k;
    };
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createTree" || op.tree === void 0) continue;
      const { expanded: spec, labels } = checkTree(op.tree);
      if (!spec || componentRootOf(spec)) continue;
      let count2 = 0, unread = 0;
      const samples = [];
      for (const u of usesOf(index, spec, "tree", [], labels)) {
        if (u.kind !== "component" || !u.node) continue;
        const f = await file.findComponent(u.ref);
        if ("later" in f) {
          unread++;
          continue;
        }
        if (!("ok" in f) || !inDocument(f.ok)) continue;
        const c = f.ok;
        const set = c.type === "COMPONENT_SET" ? c : c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
        let defs;
        try {
          defs = (set || c).componentPropertyDefinitions;
        } catch {
          defs = {};
        }
        const given = Object.keys(valueProps(u.node.props || {}));
        for (const key of Object.keys(defs)) {
          const d = defs[key];
          if (!d || d.type !== "INSTANCE_SWAP" || given.some((g) => g === key || g === bare2(key))) continue;
          count2++;
          if (samples.length < 5) samples.push(u.path.replace(/\.component$/, "") + ": '" + (set || c).name + "'." + bare2(key));
        }
      }
      if (count2 || unread) out.push({ index, op: "createTree", slotsLeft: { count: count2, samples, ...unread ? { unread } : {} } });
    }
    return out;
  }

  // src/write-batch.ts
  function batchRefusal(problems, after = {}) {
    const line = (p) => "ops[" + p.index + "] (" + p.op + "): " + p.message;
    const first2 = problems[0];
    const landed = after.landed && hasLanded(after.landed) ? after.landed : null;
    const failed = after.failed && after.failed.length ? after.failed : null;
    if (failed) {
      const kept = " Not all of the batch could be put back: " + failed.join("; ") + "." + (landed ? " " + landedStays(landed) : "");
      if (problems.length === 1 && first2) return line(first2) + "." + kept;
      return problems.length + " problems:\n" + problems.map(line).join("\n") + "\n" + kept.slice(1);
    }
    if (problems.length === 1 && first2) return line(first2) + ". " + (landed ? landedNote(landed) : "Nothing was changed.");
    return problems.length + " problems \u2014 " + (landed ? "no layer was changed, but the batch had already " + landedText(landed) : "nothing was changed") + ":\n" + problems.map(line).join("\n");
  }
  function refusalReason(error) {
    return (error || "unknown error").replace(/\. (Nothing was changed|No layer was changed, but the batch had already [^.:\n]*|The batch had already [^.:\n]*; that stays)\.$/, "").replace(/(\d+ problems) — (nothing was changed|no layer was changed, but the batch had already [^.:\n]*):\n/, "$1: ").replace(/\n/g, "; ");
  }
  function batchMade(changes) {
    const out = /* @__PURE__ */ new Set();
    for (const c of changes) if (c.owns) for (const n of c.owns) out.add(n.id);
    return out;
  }
  var wentWithNode = (c) => !c.made && c.on !== void 0 && removedWith(c.on);
  var asBefore = (c) => c.made === true && !!c.owns && c.owns.length > 0 && c.owns.every(removedWith);
  var goneSentence = (c) => {
    const left = c.made ? leftBehind(c) : null;
    if (left) return c.what + " was deleted from the file while the batch ran, but " + left;
    return c.what + (c.made ? " was deleted from the file while the batch ran, so none of it stays" : " went with that layer: it was deleted from the file while the batch ran, so none of it stays");
  };
  var leftBehind = (c) => c.leaves ? c.leaves() : null;
  var leftSomething = (c) => c.made === true && leftBehind(c) !== null;
  function staying(changes) {
    const gone = (c) => wentWithNode(c) || asBefore(c);
    return { stays: changes.filter((c) => !gone(c)), gone: changes.filter(gone) };
  }
  function restoredRows(changes) {
    const out = [];
    const rows = /* @__PURE__ */ new Map();
    for (const c of changes) {
      if (!c.group) {
        out.push(c.applied);
        continue;
      }
      const row = rows.get(c.group);
      if (row) {
        row.matched = (row.matched || 0) + 1;
        continue;
      }
      const fresh = { matched: 1 };
      rows.set(c.group, fresh);
      out.push(fresh);
    }
    return out;
  }
  var newRestorePass = () => ({ kept: /* @__PURE__ */ new Map(), left: /* @__PURE__ */ new Map(), texts: /* @__PURE__ */ new Map() });
  var RestoreStopped = class extends Error {
  };
  async function restoreChanges(changes, allowed2) {
    const restored = [];
    const failures = [];
    let stop = null;
    const left = [...changes].reverse();
    const ours = batchMade(changes);
    const pass = newRestorePass();
    const notes = [];
    const put2 = async (c) => {
      const note = await c.restore(allowed2, ours, pass);
      restored.push(c);
      if (note) notes.push([c, note]);
    };
    const undo = (c, e) => "could not undo " + c.what + " (" + errMsg(e) + ")";
    for (const [i, c] of left.entries()) {
      if (!allowed2()) {
        stop = { rest: left.slice(i), tail: "" };
        break;
      }
      if (wentWithNode(c)) continue;
      try {
        await put2(c);
      } catch (e) {
        if (e instanceof RestoreStopped) {
          stop = { rest: left.slice(i), tail: " (in part, for " + c.what + ")" };
          break;
        }
        failures.push([c, undo(c, e)]);
      }
    }
    for (let more = !stop; more; ) {
      more = false;
      const tried = /* @__PURE__ */ new Set();
      for (const f of failures) {
        const c = f[0];
        if (!c.made || wentWithNode(c)) continue;
        if (!allowed2()) {
          stop = { rest: [], tail: "" };
          break;
        }
        try {
          await put2(c);
          failures.splice(failures.indexOf(f), 1);
          more = true;
          break;
        } catch (e) {
          if (e instanceof RestoreStopped) {
            stop = { rest: [], tail: "" };
            break;
          }
          tried.add(c);
          f[1] = undo(c, e);
        }
      }
      if (stop) {
        const untried = failures.filter(([c]) => c.made && !wentWithNode(c) && !tried.has(c));
        for (const u of untried) failures.splice(failures.indexOf(u), 1);
        stop.rest = untried.map(([c]) => c);
      }
    }
    const notBack = left.filter((c) => restored.indexOf(c) < 0 && asBefore(c));
    const own4 = (c) => restored.indexOf(c) >= 0 && c.on !== void 0 && ours.has(c.on.id);
    const gone = left.filter((c) => wentWithNode(c) && !own4(c) || notBack.indexOf(c) >= 0 && leftBehind(c) !== null);
    const back = notBack.filter((c) => gone.indexOf(c) < 0);
    restored.push(...back);
    const settled = /* @__PURE__ */ new Set([...gone, ...back]);
    const isGone = new Set(gone);
    const failed = failures.filter(([c]) => !settled.has(c)).concat(notes.filter(([c]) => !isGone.has(c))).sort((a, b) => left.indexOf(a[0]) - left.indexOf(b[0])).map(([, s]) => s);
    const kept = stop ? stop.rest.filter((c) => !settled.has(c)) : [];
    if (stop && kept.length) failed.push("'Allow edits' was turned off while the batch was being put back, so " + countChanges(kept).replace(/ earlier /g, " ") + " stay applied" + stop.tail);
    const done = /* @__PURE__ */ new Set([...restored, ...gone]);
    return { restored: restored.filter((c) => !isGone.has(c)), failed, gone, stays: changes.filter((c) => !done.has(c)), whole: !stop && !failures.some(([c]) => !settled.has(c)) };
  }
  function countChanges(changes) {
    const counts = /* @__PURE__ */ new Map();
    for (const c of changes) counts.set(c.kind, (counts.get(c.kind) || 0) + 1);
    return [...counts].map(([k, n]) => n + " earlier " + k + (n === 1 ? "" : "s")).join(" and ");
  }
  var hasLanded = (l) => l.imported > 0 || l.images > 0;
  var plural4 = (n, what) => n + " " + what + (n === 1 ? "" : "s");
  function landedText(l) {
    const parts = [];
    if (l.images) parts.push("loaded " + plural4(l.images, "image file") + " into Figma");
    if (l.imported) parts.push("imported " + plural4(l.imported, "library item"));
    return parts.join(" and ");
  }
  var landedNote = (l) => "No layer was changed, but the batch had already " + landedText(l) + ".";
  var landedStays = (l) => "The batch had already " + landedText(l) + "; that stays.";
  function mergeLanded(a, b) {
    return { images: Math.max(a.images, b.images), imported: Math.max(a.imported, b.imported) };
  }
  function landedResult(r, l) {
    if (r.ok || !hasLanded(l) || typeof r.error !== "string") return r;
    let error = r.error.replace(/Nothing (in the file )?was changed\./, landedNote(l));
    if (error === r.error && r.error.indexOf(landedText(l)) < 0) {
      const untouched = !r.applied.length && !(r.restored && r.restored.length);
      error = r.error + (/\.$/.test(r.error) ? " " : ". ") + (untouched ? landedNote(l) : landedStays(l));
    }
    return error === r.error ? r : carryKept(r, { ...r, error });
  }
  var keptLine = /* @__PURE__ */ new WeakMap();
  function carryKept(from, to) {
    const k = keptLine.get(from);
    if (k && to !== from) keptLine.set(to, k);
    return to;
  }

  // src/card-guard.ts
  var ShownChanged = class extends Error {
    constructor(message, fields2 = []) {
      super(message);
      this.fields = fields2;
    }
  };
  var UNREADABLE = "?";
  function nameOf(e, field2, now) {
    if (e.card.has(field2) || !e.ids) return e.key + "\n" + field2;
    let id = field2.replace(/^(order|props) /, "");
    for (let n = 0; n < 100 && !e.card.has(id); n++) {
      const parent = /^\["([^"]*)"/.exec(now[id] || "");
      if (!parent || parent[1] === void 0) return e.key + "\n+";
      id = parent[1];
    }
    return e.key + "\n+ " + id;
  }
  var held = null;
  var loose = /* @__PURE__ */ new Set();
  var current3 = -1;
  var near2 = null;
  var on0 = /* @__PURE__ */ new Map();
  function guardWith(entries, unchecked = /* @__PURE__ */ new Set()) {
    loose = unchecked;
    held = entries ? [...entries].map((e) => ({ ...e, card: new Set(Object.keys(e.value)) })) : null;
    current3 = -1;
    near2 = null;
    on0 = /* @__PURE__ */ new Map();
    for (const e of held || []) if (e.on) {
      const l = on0.get(idOf(e.on));
      if (l) l.push(e);
      else on0.set(idOf(e.on), [e]);
    }
  }
  var guarded = () => held !== null;
  var idOf = (o) => String(Reflect.get(o, "id"));
  function chain(o) {
    const out = [];
    let n = o;
    while (typeof n === "object" && n !== null && Reflect.get(n, "removed") !== true) {
      out.push(idOf(n));
      n = Reflect.get(n, "parent");
    }
    return out;
  }
  var isNode = (o) => "parent" in o;
  function isSource(o) {
    let n = o;
    if (!isNode(o)) return true;
    while (typeof n === "object" && n !== null && Reflect.get(n, "removed") !== true) {
      const t = Reflect.get(n, "type");
      if (t === "COMPONENT" || t === "COMPONENT_SET") return true;
      n = Reflect.get(n, "parent");
    }
    return false;
  }
  var open = (e) => e.op >= current3 || !!e.ids;
  function around(on) {
    if (!held) return [];
    return isSource(on) ? held.filter(open) : beside(on);
  }
  function beside(on) {
    if (!held) return [];
    if (!isNode(on)) return held.filter((e) => open(e) && e.on === on);
    if (!near2) {
      near2 = /* @__PURE__ */ new Map();
      const put2 = (id, e) => {
        let s = near2.get(id);
        if (!s) {
          s = /* @__PURE__ */ new Set();
          near2.set(id, s);
        }
        s.add(e);
      };
      for (const e of held) {
        if (!e.on || e.gone()) continue;
        for (const id of !isNode(e.on) ? [idOf(e.on)] : chain(e.on)) put2(id, e);
        if (e.ids) for (const id of e.ids()) put2(id, e);
      }
    }
    const out = new Set(near2.get(idOf(on)) || []);
    for (const id of chain(on).slice(1)) for (const e of on0.get(id) || []) out.add(e);
    return [...out].filter(open);
  }
  function differs(e, moved = []) {
    if (e.gone()) return [];
    const now = e.now();
    if (now[UNREADABLE] !== void 0) return e.card.has(UNREADABLE) ? [] : [UNREADABLE];
    const all = Object.keys(now).concat(Object.keys(e.value).filter((k) => now[k] === void 0));
    return all.filter((k) => now[k] !== e.value[k] && moved.indexOf(k) < 0 && !(e.value[k] === void 0 && moved.indexOf("+") >= 0) && !(loose.size && loose.has(nameOf(e, k, now))));
  }
  function checkAll(list, moved = [], near0 = /* @__PURE__ */ new Set()) {
    const may = (e) => near0.has(e) ? moved : [];
    const bad = list.filter((e) => differs(e, may(e)).length)[0];
    if (!bad) return;
    const fields2 = [];
    for (const e of (held || []).filter(open)) {
      const now = e.gone() ? {} : e.now();
      for (const k of differs(e, may(e))) fields2.push(nameOf(e, k, now));
    }
    throw new ShownChanged(bad.who + " changed while the write was being applied", fields2);
  }
  var expectNow = (e) => {
    if (e.gone()) return;
    const now = e.now();
    if (now[UNREADABLE] === void 0) e.value = now;
  };
  function startOp(op, checked = false) {
    current3 = op;
    if (!checked) checkAll((held || []).filter((e) => e.op === op && !e.ids));
  }
  function stillAsShown(on) {
    checkAll(around(on));
  }
  function asLeft(on) {
    for (const e of around(on)) expectNow(e);
  }
  function backFrom(on, moved = []) {
    const fields2 = moved.length ? moved.concat(idOf(on)) : moved;
    const all = around(on);
    checkAll(all, fields2, new Set(beside(on)));
    for (const e of all) expectNow(e);
  }
  function stillGoing(op) {
    checkAll((held || []).filter((e) => e.op === op && !!e.ids));
  }
  function layersMoved() {
    near2 = null;
  }
  function changesOf(op) {
    return (held || []).filter((e) => e.op === op && !!e.on && !e.ids).map((e) => e.on);
  }
  function flowAdded(id) {
    for (const e of held || []) {
      if (e.op <= current3 || !e.on || idOf(e.on) !== id || e.value.flow === void 0 || e.gone()) continue;
      const flow = e.now().flow;
      if (flow !== void 0) e.value = { ...e.value, flow };
    }
  }

  // src/text-merge.ts
  var FONT = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "paragraphSpacing", "paragraphIndent", "listSpacing", "textStyleId", "textStyleOverrides", "boundVariables"];
  var DECORATION2 = ["textDecoration", "textDecorationStyle", "textDecorationOffset", "textDecorationThickness", "textDecorationColor", "textDecorationSkipInk"];
  var FILL2 = { key: "fills", label: "colour", fields: ["fills", "fillStyleId"] };
  var LIST = { key: "list", label: "list settings", fields: ["listOptions", "indentation"] };
  var WRAP = { key: "wrap", label: "text wrapping", fields: ["textWrapStyle"] };
  var STYLED = [{ key: "font", label: "font", fields: [...FONT, ...DECORATION2, "hyperlink"] }, FILL2, LIST, WRAP];
  var PLAIN = [{ key: "font", label: "font", fields: FONT }, { key: "decoration", label: "decoration", fields: DECORATION2 }, { key: "link", label: "link", fields: ["hyperlink"] }, FILL2, LIST, WRAP];
  var DECIDES = { fontSize: "fontSize", letterSpacing: "letterSpacing", lineHeight: "lineHeight", paragraphSpacing: "paragraphSpacing", paragraphIndent: "paragraphIndent" };
  var isObj12 = (v) => typeof v === "object" && v !== null;
  function view(g, r) {
    const out = {};
    const styled2 = g.key === "font" && typeof r.textStyleId === "string" && r.textStyleId !== "" && !(Array.isArray(r.textStyleOverrides) && r.textStyleOverrides.length);
    const bound = (k) => isObj12(r.boundVariables) && !!r.boundVariables[k];
    const hidden2 = /* @__PURE__ */ new Set();
    if (isObj12(r.boundVariables)) for (const k of Object.keys(r.boundVariables)) {
      const f = DECIDES[k];
      if (f !== void 0 && r.boundVariables[k]) hidden2.add(f);
    }
    for (const f of g.fields) {
      const v = r[f];
      if (v === void 0 || v === null || hidden2.has(f)) continue;
      if (styled2 && f !== "textStyleId") continue;
      if (f === "fills" && typeof r.fillStyleId === "string" && r.fillStyleId !== "") continue;
      if (f === "textStyleOverrides" && Array.isArray(v) && !v.length) continue;
      if (f === "boundVariables" && isObj12(v) && !Object.keys(v).length) continue;
      if ((f === "textStyleId" || f === "fillStyleId") && v === "") continue;
      out[f] = f === "boundVariables" ? v : f === "fontName" ? fontUnder(v, bound("fontFamily"), bound("fontStyle") || bound("fontWeight")) : meaning(v);
    }
    return canonical3(out);
  }
  function runsMean(t, what) {
    const g = what === "fills" ? FILL2 : STYLED[0];
    const out = [];
    for (const r of t.runs) {
      const v = view(g, r), last3 = out[out.length - 1];
      if (last3 && last3[1] === v) last3[0] = r.end;
      else out.push([r.end, v]);
    }
    return out.length > 1 ? canonical3([t.chars, out]) : canonical3(out.map((x) => x[1]));
  }
  function carry(runs, from, to) {
    if (from === to) return runs.slice();
    if (!to.length) return [];
    if (!from.length) return whole(runs[0], to.length);
    const most = Math.min(from.length, to.length);
    let head = 0;
    while (head < most && from.charCodeAt(head) === to.charCodeAt(head)) head++;
    let tail = 0;
    while (tail < most - head && from.charCodeAt(from.length - 1 - tail) === to.charCodeAt(to.length - 1 - tail)) tail++;
    const cut2 = from.length - tail;
    const end2 = to.length - tail;
    const at3 = (b) => {
      if (b === 0) return 0;
      if (b < head || b === head && cut2 > head) return b;
      return b <= cut2 ? end2 : b + (to.length - from.length);
    };
    return runs.map((r) => ({ ...r, start: at3(r.start), end: at3(r.end) })).filter((r) => r.end > r.start);
  }
  var whole = (r, len) => r && len ? [{ ...r, start: 0, end: len }] : [];
  var uniform = (g, runs) => runs.every((r) => {
    const first2 = runs[0];
    return !!first2 && view(g, r) === view(g, first2);
  });
  var covering = (runs, i) => runs.filter((r) => r.start <= i && i < r.end)[0];
  var cuts = (lists, len) => {
    const at3 = /* @__PURE__ */ new Set([0, len]);
    for (const l of lists) for (const r of l) {
      at3.add(r.start);
      at3.add(r.end);
    }
    return [...at3].filter((x) => x >= 0 && x <= len).sort((a, b) => a - b);
  };
  function equal(g, a, b, len) {
    const at3 = cuts([a, b], len);
    return at3.every((s, i) => {
      if (i === at3.length - 1) return true;
      const x = covering(a, s), y = covering(b, s);
      return x === void 0 || y === void 0 || view(g, x) === view(g, y);
    });
  }
  function withPart(base2, from, what) {
    const g = what === "fills" ? FILL2 : STYLED[0];
    const theirs = carry(from.runs, from.chars, base2.chars);
    const at3 = cuts([base2.runs, theirs], base2.chars.length);
    if (at3.length < 2) return base2;
    const runs = [];
    for (let i = 0; i + 1 < at3.length; i++) {
      const start = at3[i], end2 = at3[i + 1];
      const r = { ...covering(base2.runs, start) || {}, start, end: end2 };
      const src = covering(theirs, start);
      if (src) {
        for (const f of g.fields) if (f in src) r[f] = src[f];
      }
      runs.push(r);
    }
    return { chars: base2.chars, runs };
  }
  function mergeText(was, after, now, silent, left) {
    const groups = [was, after, now].some((t) => t.runs.some((r) => typeof r.textStyleId === "string" && r.textStyleId !== "")) ? STYLED : PLAIN;
    const kept = /* @__PURE__ */ new Set();
    const said2 = [];
    const base2 = left && left.chars === now.chars ? left : after;
    const back = /* @__PURE__ */ new Set();
    const news = (k) => silent.has("?" + k);
    let chars = silent.has("characters") || now.chars !== base2.chars;
    if (now.chars === was.chars && !silent.has("characters")) {
      if (chars) back.add("characters");
      chars = false;
    }
    const len = now.chars.length;
    const mine = carry(base2.runs, base2.chars, now.chars);
    for (const g of groups) {
      if (silent.has(g.key)) {
        kept.add(g.key);
        if (news(g.key) && !(now.chars === was.chars && equal(g, was.runs, now.runs, len))) said2.push(g.label);
        continue;
      }
      if (equal(g, mine, now.runs, len)) continue;
      if (now.chars === was.chars && equal(g, was.runs, now.runs, len)) {
        back.add(g.key);
        continue;
      }
      kept.add(g.key);
    }
    const wrote = was.chars !== after.chars;
    if (!chars && now.chars !== was.chars) {
      for (const g of groups) if (kept.has(g.key) && !uniform(g, now.runs)) chars = true;
    }
    if (chars) {
      kept.add("characters");
      if (!silent.has("characters") || news("characters") && now.chars !== was.chars) said2.unshift("text " + quoted(now.chars));
    }
    for (const g of groups) if (kept.has(g.key) && !silent.has(g.key)) said2.push(g.label);
    if (!kept.size) return { chars: was.chars, runs: was.runs, whole: true, kept, back, said: said2 };
    const to = chars ? now.chars : was.chars;
    const from = groups.map((g) => {
      if (kept.has(g.key)) return to === now.chars ? now.runs : whole(now.runs[0], to.length);
      if (to === was.chars) return was.runs;
      if (!wrote) return carry(was.runs, was.chars, to);
      if (uniform(g, was.runs) && was.runs.length) return whole(was.runs[0], to.length);
      if (!equal(g, now.runs, whole(was.runs[0], len), len) || !uniform(g, was.runs)) said2.push(g.label + " as this write set it (the old one has no place in these words)");
      return now.runs;
    });
    const at3 = cuts(from, to.length);
    const runs = [];
    for (let i = 0; i + 1 < at3.length; i++) {
      const start = at3[i], end2 = at3[i + 1];
      const r = { start, end: end2 };
      groups.forEach((g, k) => {
        const src = covering(from[k] || [], start) || covering(now.runs, start);
        for (const f of g.fields) if (src && f in src) r[f] = src[f];
      });
      const last3 = runs[runs.length - 1];
      if (last3 && groups.every((g) => view(g, last3) === view(g, r))) last3.end = end2;
      else runs.push(r);
    }
    return { chars: to, runs, whole: false, kept, back, said: said2 };
  }

  // src/patch.ts
  var getF2 = (n, k) => Reflect.get(n, k);
  function setF(n, k, v) {
    if (!Reflect.set(n, k, v)) throw new Error("cannot set " + k);
  }
  function bindField(node, k, v) {
    node.setBoundVariable(k, v);
  }
  var has = (node, k) => k in node;
  var isFlex2 = (n) => !!n && "layoutMode" in n && n.layoutMode !== "NONE";
  var SPACING_FIELDS = ["itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "counterAxisSpacing"];
  function layoutNow(node) {
    const mode = node && "layoutMode" in node ? node.layoutMode : "NONE";
    return { dir: mode === "VERTICAL" ? "column" : mode === "HORIZONTAL" ? "row" : "none", wrap: !!node && "layoutWrap" in node && node.layoutWrap === "WRAP" };
  }
  function directionAfter(node, set) {
    const l = set.layout;
    if (l && l.mode === "absolute") return "none";
    if (l && l.flexDirection) return l.flexDirection;
    const now = layoutNow(node).dir;
    if (now !== "none") return now;
    return l && l.display === "flex" ? "row" : "none";
  }
  function unfit(node, set) {
    const kind = [];
    const state = [];
    const say2 = (list) => (field2, m) => {
      list.push("set." + field2 + ": " + m);
    };
    const fixed = say2(kind), now = say2(state);
    const what = "'" + node.name + "' is a " + node.type;
    for (const f of ["text", "runs", "autoResize"]) if (set[f] !== void 0 && node.type !== "TEXT") fixed(f, "only on a TEXT node; " + what);
    const styles = set.styles;
    if (styles && styles.text !== void 0 && node.type !== "TEXT") fixed("styles.text", "only on a TEXT node; " + what);
    if (styles && styles.fill !== void 0 && !has(node, "setFillStyleIdAsync")) fixed("styles.fill", what + ", which has no fills");
    if (styles && styles.stroke !== void 0 && !has(node, "setStrokeStyleIdAsync")) fixed("styles.stroke", what + ", which has no strokes");
    if (styles && styles.effect !== void 0 && !has(node, "setEffectStyleIdAsync")) fixed("styles.effect", what + ", which has no effects");
    if (set.effects !== void 0 && !has(node, "effects")) fixed("effects", what + ", which has no effects");
    if (set.props !== void 0 && node.type !== "INSTANCE") fixed("props", "only on an INSTANCE node; " + what);
    if (set.fills !== void 0 && !has(node, "fills")) fixed("fills", what + ", which has no fills");
    if (set.strokes !== void 0) {
      if (!has(node, "strokes")) fixed("strokes", what + ", which has no strokes");
      else if (set.strokes.weights !== void 0 && !has(node, "strokeTopWeight")) fixed("strokes.weights", "per-side weights are not on a " + node.type + "; use `strokes.weight`");
    }
    if (set.radius !== void 0 && !has(node, "cornerRadius")) fixed("radius", what + ", which has no corner radius");
    else if (set.radius !== void 0 && node.type === "VECTOR") fixed("radius", "a vector's corner radius is set per vertex, which a patch cannot put back yet");
    else if (typeof set.radius === "object" && !has(node, "topLeftRadius")) fixed("radius", what + ", which has no per-corner radius; give one number");
    if (set.opacity !== void 0 && !has(node, "opacity")) fixed("opacity", what + ", which has no opacity");
    if (set.box !== void 0 && !has(node, "resize")) fixed("box", what + ", which cannot be resized");
    const flexAfter = directionAfter(node, set) !== "none";
    const l = set.layout;
    if (l) {
      if (!has(node, "layoutMode")) fixed("layout", what + ", which cannot have auto-layout (a frame, component or instance can)");
      else if (l.mode === void 0 && l.display === void 0 && !flexAfter) {
        const fields2 = Object.keys(l).filter((k) => l[k] !== void 0);
        now("layout", "'" + node.name + "' has no auto-layout, so " + fields2.map((k) => "`layout." + k + "`").join(", ") + ' would do nothing; add `display: "flex"`');
      } else if (flexAfter) {
        const wraps = l.flexWrap === "wrap" || l.flexWrap === void 0 && layoutNow(node).wrap;
        for (const k of ["rowGap", "columnGap", "alignContent"]) if (l[k] !== void 0 && !wraps) now("layout." + k, 'needs wrapping: give `flexWrap: "wrap"` (the node does not wrap)');
        const dir = directionAfter(node, set);
        if (wraps && (dir === "column" ? l.rowGap : l.columnGap) !== void 0) now("layout." + (dir === "column" ? "rowGap" : "columnGap"), "is the main-axis gap in a wrapping " + dir + "; use `gap`");
        if (l.alignItems === "baseline" && dir === "column") now("layout.alignItems", '"baseline" works only in a row; the node is a column');
      }
    }
    for (const axis of ["widthMode", "heightMode"]) {
      const m = set[axis];
      if (m === void 0) continue;
      if (!has(node, "layoutSizingHorizontal")) {
        fixed(axis, what + ", which has no sizing mode");
        continue;
      }
      if (m === "fill") {
        if (layoutNow(node.parent).dir === "none") now(axis, `"fill" needs a parent with auto-layout; '` + node.name + "''s parent has none");
        else if ("layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE") now(axis, '"fill" is not on an absolutely positioned child (it is out of the auto-layout flow)');
      }
      if (m === "hug" && node.type !== "TEXT" && !flexAfter) now(axis, `"hug" needs auto-layout on the node (or a TEXT); '` + node.name + '\' has none \u2014 add `layout: {display: "flex"}`');
    }
    const t = set.tokens || {};
    for (const k of Object.keys(t)) {
      if (t[k] === void 0) continue;
      if (k === "fills" || k === "strokes") {
        if (!has(node, k)) fixed("tokens." + k, what + ", which has no " + k);
        continue;
      }
      if (!has(node, k)) {
        fixed("tokens." + k, what + ", which has no `" + k + "` to bind");
        continue;
      }
      if (t[k] !== null && SPACING_FIELDS.indexOf(k) >= 0 && !flexAfter) now("tokens." + k, "needs auto-layout on the node; '" + node.name + "' has none");
    }
    if (t.fills === null && set.fills === void 0 && node.type === "TEXT" && node.fills === figma.mixed) now("tokens.fills", "the text's paints differ from run to run; give `fills` to replace them instead");
    return { kind, state };
  }
  async function variantProblem(node, props) {
    const main = await node.getMainComponentAsync();
    const owner = main && main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
    if (!main || !owner) return null;
    let defs;
    try {
      defs = owner.componentPropertyDefinitions;
    } catch {
      defs = {};
    }
    const shown4 = variantFor(owner, main, props, defs);
    return "missing" in shown4 ? "set.props: component '" + owner.name + "' has no variant " + shown4.missing : null;
  }
  async function checkBeforeApply(t) {
    const problems = unfit(t.node, t.set).state;
    if (t.props && t.node.type === "INSTANCE") {
      const v = await variantProblem(t.node, t.props);
      if (v) problems.push(v);
    }
    if (problems.length) throw new Error(problems.join("; ") + " (checked right before this op ran, after the earlier ops of the batch)");
  }
  function changesBefore(ops, index) {
    return ops.slice(0, index).some((o) => !leavesLayout(o));
  }
  function leavesLayout(o) {
    return o.op === "setVariableMode" || o.op === "clearVariableMode" || o.op === "setReactions" || o.op === "setFlowStart" || o.op === "clearFlowStart" || o.op === "delete";
  }
  async function textStyleNow(t) {
    const id = t.textStyleId;
    if (typeof id !== "string" || !id) return null;
    let st = null;
    try {
      st = await figma.getStyleByIdAsync(id);
    } catch {
      st = null;
    }
    return st && st.type === "TEXT" ? st : null;
  }
  function fontsOf(t) {
    const len = t.characters.length;
    if (len > 0) return t.getRangeAllFontNames(0, len);
    return t.fontName !== figma.mixed ? [t.fontName] : [];
  }
  async function resolvePatchOps(ops) {
    const targets = /* @__PURE__ */ new Map();
    const problems = [];
    const uses = [];
    const loaded3 = /* @__PURE__ */ new Map();
    const loadFont = (f) => {
      const key = f.family + "|" + f.style;
      let p = loaded3.get(key);
      if (!p) {
        p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
        loaded3.set(key, p);
      }
      return p;
    };
    for (const [index, op] of ops.entries()) {
      if (op.op !== "patch") continue;
      const later2 = changesBefore(ops, index);
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const set = op.set;
      if (!isPatchSet(set)) {
        bad("the patch did not pass its check");
        continue;
      }
      uses.push(...patchUses(index, set));
      const nd = op.nodeId ? await nodeById(op.nodeId) : null;
      if (!nd) {
        bad("no node with id '" + String(op.nodeId) + "' (invalid or removed)");
        continue;
      }
      const fontsLater = ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables");
      const target = await resolvePatchNode(nd, set, later2, loadFont, bad, fontsLater);
      if (target) targets.set(index, target);
    }
    const r = await resolveRefs(uses, loadFont);
    problems.push(...r.problems);
    for (const t of targets.values()) t.refs = r.refs;
    return { targets, problems, imports: r.imports, importCount: r.importCount };
  }
  async function resolvePatchNode(nd, set, later2, loadFont, bad, fontsLater = false, librarySwaps = false) {
    const gone = () => goneFrom(nd, bad);
    if (gone()) return null;
    if (nd.type === "DOCUMENT" || nd.type === "PAGE") {
      bad("'" + nd.name + "' is a " + nd.type + "; a patch changes a layer on a page");
      return null;
    }
    const node = nd;
    const name = node.name;
    const fit = unfit(node, set);
    const misfits = later2 ? fit.kind : [...fit.kind, ...fit.state];
    for (const m of misfits) bad(m);
    if (node.type === "TEXT" && !fontsLater) {
      const fonts = await fontsToKeep(node);
      if (gone()) return null;
      for (const f of fonts) {
        const err = await loadFont(f);
        if (err) bad("'" + name + "' uses the " + err + ", so it cannot be changed");
      }
      if (gone()) return null;
    }
    if (node.type === "TEXT" && set.runs && !(set.styles && set.styles.text !== void 0) && !fontsLater) {
      const len = node.characters.length;
      const sid = len ? node.getRangeTextStyleId(0, 1) : node.textStyleId;
      const f0 = len ? node.getRangeFontName(0, 1) : node.fontName;
      if (!(typeof sid === "string" && sid) && f0 !== figma.mixed) {
        const base2 = { family: f0.family, weight: f0.style };
        for (const f of runSummary(set.runs, base2, false).fonts) {
          const err = await loadFont({ family: f.family, style: f.weight });
          if (err) bad("set.runs: the " + err);
        }
        set.runs.forEach((r, i) => {
          if (r.textStyle !== void 0 || !r.font) return;
          const axis = axisProblem(r.font.variationSettings, runFontName(r.font, base2).family, "set.runs[" + i + "]");
          if (axis !== null) bad(axis);
        });
        if (gone()) return null;
      }
    }
    let props = null;
    let swapsLater;
    if (set.props && node.type === "INSTANCE") {
      const main = await node.getMainComponentAsync();
      if (gone()) return null;
      if (!main) {
        bad("set.props: the instance '" + name + "' has no main component to read its properties from");
        return null;
      }
      if (removedWith(main)) {
        bad("set.props: " + noNode(main.id, "component"));
        return null;
      }
      const owner = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
      if (owner && removedWith(owner)) {
        bad("set.props: " + noNode(owner.id, "component"));
        return null;
      }
      let defs;
      try {
        defs = (owner || main).componentPropertyDefinitions;
      } catch {
        defs = {};
      }
      const mname = (owner || main).name;
      const mapped = mapProps(set.props, defs, mname, true);
      if ("errors" in mapped) {
        for (const e of mapped.errors) bad("set.props: " + e);
        return null;
      }
      const held2 = [];
      if (librarySwaps) for (const k of Object.keys(mapped.ok)) {
        const d = Object.prototype.hasOwnProperty.call(defs, k) ? defs[k] : void 0;
        const v = mapped.ok[k];
        if (!d || d.type !== "INSTANCE_SWAP" || typeof v !== "string" || !isKey(v) || "ok" in await swapTarget(v)) continue;
        held2.push([k, v]);
        delete mapped.ok[k];
      }
      const swapErr = await swapIds(mapped.ok, defs, mname, swapTarget);
      if (swapErr) {
        bad("set.props: " + swapErr);
        return null;
      }
      for (const [k, v] of held2) mapped.ok[k] = v;
      if (held2.length) swapsLater = held2.map(([k]) => k);
      if (gone()) return null;
      if (!later2) {
        const v = await variantProblem(node, mapped.ok);
        if (v) {
          bad(v);
          return null;
        }
      }
      if (gone()) return null;
      props = mapped.ok;
    }
    const bound = /* @__PURE__ */ new Map();
    const boundIds2 = NUMBER_TOKEN_FIELDS.map((k) => boundId(node, k));
    for (const id of boundIds2) {
      if (!id || bound.has(id)) continue;
      let v = null;
      try {
        v = await figma.variables.getVariableByIdAsync(id);
      } catch {
        v = null;
      }
      if (v) bound.set(id, v);
    }
    if (gone()) return null;
    if (misfits.length) return null;
    return { node, name, set, unbound: checkPatch(set).summary.unbound, props, refs: { instances: /* @__PURE__ */ new Map(), variables: /* @__PURE__ */ new Map(), textStyles: /* @__PURE__ */ new Map(), paintStyles: /* @__PURE__ */ new Map(), effectStyles: /* @__PURE__ */ new Map(), components: /* @__PURE__ */ new Map() }, bound, ...swapsLater ? { swapsLater } : {}, ...fontsLater && node.type === "TEXT" ? { fontsLater: true } : {} };
  }
  function putBack(n, k, v) {
    if (!same2(getF2(n, k), v)) setF(n, k, v);
  }
  var LAYOUT_PROPS = [
    "layoutMode",
    "layoutWrap",
    "itemSpacing",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "primaryAxisAlignItems",
    "counterAxisAlignItems",
    "counterAxisSpacing",
    "counterAxisAlignContent",
    "itemReverseZIndex"
  ];
  var STROKE_PROPS = ["strokes", "strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "strokeAlign"];
  var CORNER_PROPS = ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"];
  var RANGE_PROPS = [
    ["fontName", "FontName"],
    ["fontSize", "FontSize"],
    ["lineHeight", "LineHeight"],
    ["letterSpacing", "LetterSpacing"],
    ["textCase", "TextCase"],
    ["textDecoration", "TextDecoration"],
    ["textDecorationStyle", "TextDecorationStyle"],
    ["textDecorationOffset", "TextDecorationOffset"],
    ["textDecorationThickness", "TextDecorationThickness"],
    ["textDecorationColor", "TextDecorationColor"],
    ["textDecorationSkipInk", "TextDecorationSkipInk"],
    ["paragraphSpacing", "ParagraphSpacing"],
    ["paragraphIndent", "ParagraphIndent"],
    ["listOptions", "ListOptions"],
    ["listSpacing", "ListSpacing"],
    ["indentation", "Indentation"],
    ["hyperlink", "Hyperlink"],
    ["textWrapStyle", "TextWrapStyle"],
    ["fills", "Fills"]
  ];
  var NODE_TEXT_PROPS = ["leadingTrim", "hangingPunctuation", "hangingList"];
  var NULLABLE_ONLY_READ = ["textDecorationStyle", "textDecorationOffset", "textDecorationThickness", "textDecorationColor", "textDecorationSkipInk"];
  var SEGMENT_FIELDS = [...RANGE_PROPS.map(([f]) => f), "textStyleId", "fillStyleId", "boundVariables", "textStyleOverrides"];
  var STYLE_OWNED = {
    fontName: "SEMANTIC_WEIGHT|SEMANTIC_ITALIC",
    fontSize: null,
    lineHeight: null,
    letterSpacing: null,
    textCase: null,
    textDecoration: "TEXT_DECORATION",
    textDecorationStyle: "TEXT_DECORATION",
    textDecorationOffset: "TEXT_DECORATION",
    textDecorationThickness: "TEXT_DECORATION",
    textDecorationColor: "TEXT_DECORATION",
    textDecorationSkipInk: "TEXT_DECORATION",
    paragraphSpacing: null,
    paragraphIndent: null,
    listSpacing: null,
    hyperlink: "HYPERLINK"
  };
  var overrideNames = (r) => (r.textStyleOverrides || []).map((o) => typeof o === "string" ? o : o && typeof o === "object" ? String(getF2(o, "type")) : "").filter((x) => x !== "");
  var TEXT_BINDABLE = ["fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight", "paragraphSpacing", "paragraphIndent"];
  var call = (t, name, args) => {
    const fn = getF2(t, name);
    if (typeof fn !== "function") throw new Error("this Figma version has no TextNode." + name);
    return Reflect.apply(fn, t, args);
  };
  async function fontsToKeep(t) {
    const out = fontsOf(t).slice();
    const ids = /* @__PURE__ */ new Set();
    if (t.characters.length) {
      for (const r of t.getStyledTextSegments(["textStyleId"])) if (r.textStyleId) ids.add(r.textStyleId);
    } else if (typeof t.textStyleId === "string" && t.textStyleId) ids.add(t.textStyleId);
    for (const id of ids) {
      let st = null;
      try {
        st = await figma.getStyleByIdAsync(id);
      } catch {
        st = null;
      }
      if (st && st.type === "TEXT") out.push(st.fontName);
    }
    return out;
  }
  var restoring = (n, kept) => async (allowed2, _ours, pass) => {
    const parts = await kept.restore(allowed2, pass);
    return parts.length ? keptSentence("'" + n.name + "' (" + n.id + ")", parts) : void 0;
  };
  var checker = (allowed2) => () => {
    if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
  };
  function keep(n, keys) {
    return keys.filter((k) => k in n).map((k) => [k, getF2(n, k)]);
  }
  async function variablesById(ids) {
    const out = /* @__PURE__ */ new Map();
    for (const id of ids) {
      if (out.has(id)) continue;
      let v = null;
      try {
        v = await figma.variables.getVariableByIdAsync(id);
      } catch {
        v = null;
      }
      if (v) out.set(id, v);
    }
    return out;
  }
  var fontId = (f) => f.family + "|" + f.style;
  var TEXT_KEYS = ["characters", "font", "decoration", "link", "fills", "list", "wrap"];
  var groupKey = (f) => f === "fills" || f === "fillStyleId" ? "fills" : f === "listOptions" || f === "indentation" ? "list" : f === "textWrapStyle" ? "wrap" : f === "hyperlink" ? "link" : f.indexOf("textDecoration") === 0 ? "decoration" : "font";
  function readText(t) {
    const chars = t.characters;
    if (chars.length) return { chars, runs: t.getStyledTextSegments([...SEGMENT_FIELDS]).map((r) => ({ ...r })) };
    const own4 = {};
    for (const [k, v] of keep(t, [...RANGE_PROPS.map(([f]) => f), "textStyleId", "fillStyleId"])) if (v !== figma.mixed) own4[k] = v;
    const bound = {};
    for (const f of TEXT_BINDABLE) {
      const id = boundId(t, f);
      if (id !== null) bound[f] = { id };
    }
    return { chars, runs: [{ ...own4, boundVariables: bound, start: 0, end: 0 }] };
  }
  var asSegment = (r) => r;
  async function keepText(t, still = () => {
  }) {
    const fonts = await fontsToKeep(t);
    still();
    for (const f of fonts) {
      const failed = await figma.loadFontAsync(f).then(() => false, () => true);
      still();
      if (failed) throw new Error("'" + t.name + "' uses the font '" + f.family + " " + f.style + "', which is not available, so a change to it could not be put back");
    }
    const loaded3 = new Set(fonts.map(fontId));
    const read = () => readText(t);
    const was = read();
    const nodeParts = watch(t);
    for (const k of NODE_TEXT_PROPS) if (k in t && getF2(t, k) !== figma.mixed) addField(nodeParts, t, k, "font");
    const whole3 = was.chars.length ? null : {
      props: keep(t, RANGE_PROPS.map(([f]) => f)).filter(([, v]) => v !== figma.mixed && v !== null),
      textStyleId: t.textStyleId,
      fillStyleId: t.fillStyleId,
      bound: TEXT_BINDABLE.map((f) => [f, boundId(t, f)])
    };
    const boundIds2 = (x) => {
      const ids2 = [];
      for (const r of x.runs) for (const f of TEXT_BINDABLE) {
        const a = asSegment(r).boundVariables;
        const v = a && a[f];
        if (v) ids2.push(v.id);
      }
      return ids2;
    };
    const ids = boundIds2(was);
    if (whole3) {
      for (const [, id] of whole3.bound) if (id) ids.push(id);
    }
    const vars = await variablesById(ids);
    let after = null;
    const theirs = /* @__PURE__ */ new Set();
    const settle = (moved) => {
      const now = read();
      nodeParts.settle(moved && moved.indexOf("font") < 0 ? [] : void 0);
      if (!after) {
        after = now;
        return;
      }
      if (moved) {
        for (const k of ["font", "fills"]) if (moved.indexOf(k) >= 0) after = withPart(after, now, k);
        for (const k of mergeText(after, after, now, /* @__PURE__ */ new Set()).kept) theirs.add(k);
        return;
      }
      if (!theirs.size) {
        after = now;
        return;
      }
      if (!theirs.has("characters")) after = { chars: now.chars, runs: withPart(now, after, theirs.has("fills") ? "fills" : "font").runs };
      else for (const k of ["font", "fills"]) if (!theirs.has(k)) after = withPart(after, now, k);
    };
    const restore = async (allowed2, pass = newRestorePass()) => {
      const stop = checker(allowed2);
      const check = () => {
        stop();
        stillToRestore(t);
      };
      let now = read();
      if (after && !same2(now, after)) {
        for (const f of await fontsToKeep(t)) {
          if (loaded3.has(fontId(f))) continue;
          const failed = await figma.loadFontAsync(f).then(() => false, () => true);
          check();
          if (failed) throw new Error("it was changed since, and uses the font '" + f.family + " " + f.style + "', which is not available");
          loaded3.add(fontId(f));
        }
        for (const [id, v] of await variablesById(boundIds2(now).filter((x) => !vars.has(x)))) vars.set(id, v);
        check();
        now = read();
      }
      const silent = pass.kept.get(t) || /* @__PURE__ */ new Set();
      pass.kept.set(t, silent);
      const mine = /* @__PURE__ */ new Set();
      for (const k of TEXT_KEYS) for (const key of [k, unsaid(k)]) if (silent.has("text:" + key)) mine.add(key);
      const m = mergeText(was, after || now, now, mine, pass.texts.get(t));
      nodeParts.decide(pass);
      for (const k of m.kept) {
        silent.add("text:" + k);
        silent.delete("text:" + unsaid(k));
      }
      for (const k of m.back) if (!m.kept.has(k)) {
        silent.add("text:" + k);
        silent.add("text:" + unsaid(k));
      }
      await putBackText(m, allowed2, check);
      pass.texts.set(t, read());
      return m.said.concat(nodeParts.finish(pass).filter((x) => m.said.indexOf(x) < 0));
    };
    const putBackText = async (m, _allowed, check) => {
      const chars = m.chars;
      const runs = m.runs.map(asSegment);
      const nodeProps = NODE_TEXT_PROPS.filter((k) => nodeParts.has(k) && !m.kept.has("font")).map((k) => [k, fieldTo(nodeParts, k)]);
      if (t.characters !== chars) t.characters = chars;
      if (whole3 && !chars.length) {
        const theirs2 = (f) => m.kept.has(groupKey(f));
        const style = typeof whole3.textStyleId === "string" && !theirs2("textStyleId") ? whole3.textStyleId : null;
        if (style !== null && t.textStyleId !== style) {
          await t.setTextStyleIdAsync(style);
          check();
        }
        for (const [k, v] of whole3.props) if (!theirs2(k)) putBack(t, k, v);
        if (typeof whole3.fillStyleId === "string" && !theirs2("fillStyleId") && t.fillStyleId !== whole3.fillStyleId) {
          await t.setFillStyleIdAsync(whole3.fillStyleId);
          check();
        }
        for (const [f, id] of whole3.bound) {
          if (boundId(t, f) === id || theirs2("boundVariables")) continue;
          const v = id ? vars.get(id) : null;
          if (v !== void 0) t.setBoundVariable(f, v);
        }
        for (const [k, v] of nodeProps) putBack(t, k, v);
        return;
      }
      if (m.whole && same2(readText(t).runs, m.runs)) {
        for (const [k, v] of nodeProps) putBack(t, k, v);
        return;
      }
      const first2 = runs[0];
      const fills0 = first2 ? getF2(first2, "fills") : void 0;
      if (isList(fills0) && runs.every((r) => same2(getF2(r, "fills"), fills0))) {
        const now = t.fills;
        if (!same2(now, fills0)) setFills(t, fills0.slice());
      }
      for (const r of runs) {
        const s = r.start, e = r.end;
        const all = s === 0 && e === t.characters.length;
        if (t.getRangeTextStyleId(s, e) !== r.textStyleId) {
          if (all) await t.setTextStyleIdAsync(r.textStyleId);
          else await t.setRangeTextStyleIdAsync(s, e, r.textStyleId);
          check();
        }
        const had = r.textStyleId ? overrideNames(r) : null;
        for (const [f, suffix] of RANGE_PROPS) {
          if (had && Object.prototype.hasOwnProperty.call(STYLE_OWNED, f)) {
            const kind = STYLE_OWNED[f];
            const keepsStyle = kind === "TEXT_DECORATION" || kind === "HYPERLINK";
            if (!keepsStyle && (kind === null || kind === void 0 || !kind.split("|").some((k) => had.indexOf(k) >= 0))) continue;
          }
          const want = getF2(r, f);
          if (want === void 0 || want === null && NULLABLE_ONLY_READ.indexOf(f) >= 0) continue;
          const got = call(t, "getRange" + suffix, [s, e]);
          if ((got === null || got === void 0) && (want === null || want === void 0)) continue;
          if (!same2(got, want)) call(t, "setRange" + suffix, [s, e, want]);
        }
        if (typeof r.fillStyleId === "string" && t.getRangeFillStyleId(s, e) !== r.fillStyleId) {
          if (all) await t.setFillStyleIdAsync(r.fillStyleId);
          else await t.setRangeFillStyleIdAsync(s, e, r.fillStyleId);
          check();
        }
      }
      for (const r of runs) for (const f of TEXT_BINDABLE) {
        const want = r.boundVariables && r.boundVariables[f];
        const have = t.getRangeBoundVariable(r.start, r.end, f);
        const haveId = have && have !== figma.mixed ? have.id : null;
        if (want) {
          const v = vars.get(want.id);
          if (v && haveId !== want.id) t.setRangeBoundVariable(r.start, r.end, f, v);
        } else if (have !== null) t.setRangeBoundVariable(r.start, r.end, f, null);
      }
      for (const [k, v] of nodeProps) putBack(t, k, v);
    };
    return { settle, restore };
  }
  async function putStyleLink(n, field2, want, check) {
    if (typeof want !== "string" || getF2(n, field2) === want) return;
    if (field2 === "fillStyleId" && "setFillStyleIdAsync" in n) await n.setFillStyleIdAsync(want);
    else if (field2 === "strokeStyleId" && "setStrokeStyleIdAsync" in n) await n.setStrokeStyleIdAsync(want);
    else if (field2 === "effectStyleId" && "setEffectStyleIdAsync" in n) await n.setEffectStyleIdAsync(want);
    check();
  }
  var LABELS = {
    itemSpacing: "gap",
    counterAxisSpacing: "gap",
    paddingTop: "padding",
    paddingRight: "padding",
    paddingBottom: "padding",
    paddingLeft: "padding",
    strokeWeight: "stroke weight",
    strokeTopWeight: "stroke weight",
    strokeRightWeight: "stroke weight",
    strokeBottomWeight: "stroke weight",
    strokeLeftWeight: "stroke weight",
    strokeAlign: "stroke alignment",
    cornerRadius: "corner radius",
    topLeftRadius: "corner radius",
    topRightRadius: "corner radius",
    bottomRightRadius: "corner radius",
    bottomLeftRadius: "corner radius",
    opacity: "opacity",
    visible: "visibility",
    name: "name",
    clipsContent: "clipping",
    minWidth: "size limits",
    maxWidth: "size limits",
    minHeight: "size limits",
    maxHeight: "size limits",
    textAutoResize: "resizing"
  };
  var labelOf = (k) => LABELS[k] || "auto-layout";
  function putField(w, n, k) {
    const v = fieldTo(w, k);
    if (v === figma.mixed) return;
    if (!w.kept(k)) {
      putBack(n, k, v);
      return;
    }
    try {
      putBack(n, k, v);
    } catch {
    }
  }
  function putSizing(w, n, fits) {
    for (const k of ["width", "height"]) {
      const v = sizingTo(w, k);
      if (typeof v !== "string" || !fits(v)) continue;
      if (!w.kept(k)) {
        putBack(n, sizingField(k), v);
        continue;
      }
      try {
        putBack(n, sizingField(k), v);
      } catch {
      }
    }
  }
  async function snapshot(t, still) {
    const n = t.node;
    const set = t.set;
    const tok = set.tokens || {};
    const w = watch(n);
    const steps2 = [];
    const ties = [];
    const bindable = NUMBER_TOKEN_FIELDS.filter((k) => k in n);
    for (const k of bindable) {
      w.add({ key: "bind:" + k, read: () => boundId(n, k) });
      ties.push([k, "bind:" + k]);
    }
    steps2.push(() => {
      for (const k of bindable) if (w.to("bind:" + k) === null && boundId(n, k) !== null) bindField(n, k, null);
    });
    if (t.props && n.type === "INSTANCE") {
      const shown4 = (k) => {
        const p = n.componentProperties[k];
        return p ? { value: p.value, alias: p.boundVariables && p.boundVariables.value ? p.boundVariables.value : null } : null;
      };
      const view2 = (v) => {
        const x = v;
        return x && [x.alias ? null : x.value, x.alias ? x.alias.id : null];
      };
      const keys = Object.keys(t.props).filter((k) => shown4(k) !== null);
      for (const k of keys) w.add({ key: "prop:" + k, label: "property '" + k.replace(/#[^#]*$/, "") + "'", read: () => shown4(k), view: view2 });
      steps2.push(() => {
        const old = {};
        let differs2 = false;
        for (const k of keys) {
          const to = w.to("prop:" + k);
          if (!to || w.kept("prop:" + k)) continue;
          if (!same2(view2(shown4(k)), view2(to))) differs2 = true;
          Object.defineProperty(old, k, { value: to.alias || to.value, enumerable: true, writable: true, configurable: true });
        }
        if (differs2) n.setProperties(old);
      });
    }
    const LIMITS3 = ["minWidth", "maxWidth", "minHeight", "maxHeight"];
    const limitsTouched = LIMITS3.some((k) => tok[k] !== void 0);
    const sizeTouched = set.box !== void 0 || set.widthMode !== void 0 || set.heightMode !== void 0 || set.layout !== void 0 || set.props !== void 0 || set.autoResize !== void 0 || set.text !== void 0 || set.runs !== void 0 || set.styles !== void 0 || tok.width !== void 0 || tok.height !== void 0 || limitsTouched;
    const kids2 = [];
    if (set.layout) {
      const props = LAYOUT_PROPS.filter((k) => k in n);
      for (const k of props) addField(w, n, k, labelOf(k));
      if (props.length && fieldTo(w, "layoutMode") === "NONE") for (const k of props) ties.push(["layoutMode", k]);
      steps2.push(() => {
        for (const k of props) putField(w, n, k);
      });
      if ("children" in n) {
        const FLOW = ["layoutPositioning", "layoutGrow", "layoutAlign"];
        const all = n.children.map((k) => {
          const kid = watch(k);
          for (const f of FLOW) if (f in k) addField(kid, k, f, "place in the auto-layout");
          addSize(kid, k);
          addPlace(kid, k);
          kids2.push(kid);
          return { k, kid };
        });
        steps2.push(() => {
          const flex = isFlex2(t.node);
          for (const { k, kid } of all) {
            if (k.removed || k.parent !== t.node) continue;
            if (flex) {
              for (const f of FLOW) if (kid.has(f)) putField(kid, k, f);
            }
            const to = sizeTo(kid, k);
            if ((k.width !== to.width || k.height !== to.height) && "resize" in k) k.resize(to.width, to.height);
            if (flex) putSizing(kid, k, () => true);
            putBack(k, "x", coordTo(kid, "x"));
            putBack(k, "y", coordTo(kid, "y"));
          }
        });
      }
    }
    if (sizeTouched && "resize" in n) {
      addSize(w, n);
      const auto = "textAutoResize" in n;
      if (auto) {
        addField(w, n, "textAutoResize", labelOf("textAutoResize"));
        ties.push(["width", "textAutoResize"], ["height", "textAutoResize"]);
      }
      const limits = limitsTouched ? LIMITS3.filter((k) => k in n) : [];
      for (const k of limits) addField(w, n, k, labelOf(k));
      steps2.push(() => {
        for (const k of limits) putField(w, n, k);
        const to = sizeTo(w, n);
        if ((n.width !== to.width || n.height !== to.height) && "resize" in n) n.resize(to.width, to.height);
        const inFlex = isFlex2(t.node.parent);
        putSizing(w, n, (v) => {
          if (v === "FILL" && !inFlex) return false;
          if (v === "HUG" && t.node.type !== "TEXT" && !isFlex2(t.node)) return false;
          return !(v === "FIXED" && !inFlex && !isFlex2(t.node));
        });
        if (auto) putField(w, n, "textAutoResize");
      });
    }
    const plain2 = [];
    const add = (keys) => {
      for (const k of keys) if (k in n && plain2.indexOf(k) < 0) {
        addField(w, n, k, labelOf(k));
        plain2.push(k);
      }
    };
    const textStyles = set.styles !== void 0 && (set.styles.text !== void 0 || set.styles.fill !== void 0 || set.styles.stroke !== void 0);
    const textRuns = n.type === "TEXT" && (set.text !== void 0 || set.runs !== void 0 || textStyles || set.fills !== void 0 || tok.fills !== void 0);
    const paintStyle = (k) => set.styles !== void 0 && set.styles[k] !== void 0;
    const styled2 = [];
    const putStyled = (k) => {
      const v = styledTo(w, k).v;
      if (v !== figma.mixed) putBack(n, k, v);
    };
    if ((set.fills !== void 0 || tok.fills !== void 0 || paintStyle("fill")) && !textRuns && "fills" in n) {
      addStyled(w, n, "fills", "fillStyleId", "fill");
      styled2.push(["fills", "fillStyleId"]);
    }
    if (set.strokes !== void 0 || tok.strokes !== void 0 || paintStyle("stroke") || tok.strokeWeight !== void 0 || tok.strokeTopWeight !== void 0 || tok.strokeRightWeight !== void 0 || tok.strokeBottomWeight !== void 0 || tok.strokeLeftWeight !== void 0) {
      if ("strokes" in n) {
        addStyled(w, n, "strokes", "strokeStyleId", "stroke");
        styled2.push(["strokes", "strokeStyleId"]);
      }
      add(STROKE_PROPS);
    }
    const effects = (set.effects !== void 0 || set.styles !== void 0 && set.styles.effect !== void 0) && "effects" in n;
    if (effects) addStyled(w, n, "effects", "effectStyleId", "effects");
    if (set.radius !== void 0 || CORNER_PROPS.some((k) => tok[k] !== void 0)) add(["cornerRadius", ...CORNER_PROPS]);
    if (set.opacity !== void 0 || tok.opacity !== void 0) add(["opacity"]);
    if (set.hidden !== void 0) add(["visible"]);
    if (set.name !== void 0) add(["name"]);
    const geometry = ["width", "height", ...LIMITS3];
    for (const k of Object.keys(tok)) if (geometry.indexOf(k) < 0 && NUMBER_TOKEN_FIELDS.indexOf(k) >= 0) add([k]);
    const clipWas = t.clipWas;
    if (clipWas !== void 0 && "clipsContent" in n) {
      const set0 = n.clipsContent;
      steps2.push(() => {
        if (n.clipsContent === set0) putBack(n, "clipsContent", clipWas);
      });
    }
    steps2.push(() => {
      for (const [k] of styled2) putStyled(k);
      for (const k of plain2) putField(w, n, k);
    });
    for (const [k, link] of styled2) steps2.push((check) => putStyleLink(n, link, styledTo(w, k).style, check));
    const text = textRuns && n.type === "TEXT" ? await keepText(n, still) : null;
    const said2 = [];
    if (text) steps2.push(async (check, pass) => {
      said2.push(...await text.restore(() => {
        check();
        return true;
      }, pass));
    });
    else if (n.type === "TEXT") w.add({ key: "words", label: "text", read: () => n.characters, show: quoted });
    if (effects) {
      steps2.push(() => putStyled("effects"));
      steps2.push((check) => putStyleLink(n, "effectStyleId", styledTo(w, "effects").style, check));
    }
    steps2.push(async (check) => {
      for (const k of bindable) {
        const id = w.to("bind:" + k);
        if (typeof id !== "string" || boundId(n, k) === id) continue;
        let v = t.bound.get(id) || null;
        if (!v) {
          v = await figma.variables.getVariableByIdAsync(id);
          check();
        }
        if (v) bindField(n, k, v);
      }
    });
    return {
      settle(moved) {
        w.settle(moved && moved.concat(moved.indexOf("font") >= 0 ? ["width", "height"] : []));
        if (!moved) {
          for (const k of kids2) if (inDocument(k.on)) k.settle();
        }
        if (text) text.settle(moved);
      },
      async restore(allowed2, pass = newRestorePass()) {
        const stop = checker(allowed2);
        const check = () => {
          stop();
          stillToRestore(n);
        };
        const failed = [];
        check();
        w.decide(pass, ties);
        const here = kids2.filter((k) => {
          const c = k.on;
          return !c.removed && c.parent === n;
        });
        for (const k of here) k.decide(pass);
        for (const step of steps2) {
          check();
          try {
            await step(check, pass);
          } catch (e) {
            if (e instanceof RestoreStopped) throw e;
            failed.push(errMsg(e));
          }
        }
        check();
        const own4 = said2.splice(0);
        const parts = own4.concat(w.finish(pass).filter((x) => own4.indexOf(x) < 0));
        for (const k of here) {
          const c = k.on;
          if (c.removed) continue;
          const kept = k.finish(pass);
          if (kept.length) parts.push("child '" + c.name + "' (" + c.id + ") with its " + kept.join(" and "));
        }
        if (failed.length) throw new Error(failed.concat(parts.length ? ["kept, changed since: " + parts.join(", ")] : []).join("; "));
        return parts;
      }
    };
  }
  var ALIGN_MAIN = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY", "space-around": "SPACE_AROUND" };
  var ALIGN_CROSS = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", baseline: "BASELINE" };
  var SIZING = { fill: "FILL", hug: "HUG", fixed: "FIXED" };
  var AUTO_RESIZE = { width_and_height: "WIDTH_AND_HEIGHT", height: "HEIGHT", truncate: "TRUNCATE", none: "NONE" };
  var nameList2 = (v) => v === void 0 || v === null ? [] : typeof v === "string" ? [v] : v;
  function variable(t, ref2) {
    const v = t.refs.variables.get(ref2);
    if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
    return v;
  }
  var bindPaint = (t, p, ref2) => ref2 === void 0 ? p : figma.variables.setBoundVariableForPaint(p, "color", variable(t, ref2));
  var unbindPaints = (paints3) => paints3.map((p) => p.type === "SOLID" && p.boundVariables && p.boundVariables.color ? figma.variables.setBoundVariableForPaint(p, "color", null) : p);
  var fillPaints = (t, fills) => fills.map((f) => f.type === "image" ? imagePaint(f) : bindPaint(t, solid(f.color === void 0 ? "#000000" : f.color, f.opacity), f.tokens && f.tokens.color));
  async function setFields(t, consent2, kept) {
    const n = t.node;
    const leave = () => {
      asLeft(n);
      if (kept) kept.settle();
    };
    const back = (moved = []) => {
      consent2();
      if (kept) kept.settle(moved);
      backFrom(n, moved.indexOf("font") >= 0 ? moved.concat("size") : moved);
    };
    const { set } = t;
    const tok = set.tokens || {};
    if (t.props && n.type === "INSTANCE") {
      for (const k of t.swapsLater || []) {
        const ref2 = String(t.props[k]);
        const c = t.refs.components.get(ref2);
        if (!c || !inDocument(c)) throw new Error("property '" + k + "' swaps to the library component '" + ref2 + "', which was not imported");
        t.props[k] = c.type === "COMPONENT_SET" ? c.defaultVariant.id : c.id;
      }
      n.setProperties(t.props);
    }
    if (set.name !== void 0) n.name = set.name;
    if (set.hidden !== void 0) n.visible = !set.hidden;
    if (set.opacity !== void 0) setF(n, "opacity", set.opacity);
    const l = set.layout;
    if (l && "layoutMode" in n) {
      if (l.mode === "absolute") n.layoutMode = "NONE";
      else {
        const dir = directionAfter(n, set);
        const mode = dir === "column" ? "VERTICAL" : "HORIZONTAL";
        if (n.layoutMode !== mode) n.layoutMode = mode;
        if (l.flexWrap !== void 0) setF(n, "layoutWrap", l.flexWrap === "wrap" ? "WRAP" : "NO_WRAP");
        if (l.gap !== void 0) setF(n, "itemSpacing", l.gap);
        if (l.padding) {
          setF(n, "paddingTop", l.padding[0] || 0);
          setF(n, "paddingRight", l.padding[1] || 0);
          setF(n, "paddingBottom", l.padding[2] || 0);
          setF(n, "paddingLeft", l.padding[3] || 0);
        }
        if (l.justifyContent) setF(n, "primaryAxisAlignItems", ALIGN_MAIN[l.justifyContent]);
        if (l.alignItems) setF(n, "counterAxisAlignItems", ALIGN_CROSS[l.alignItems]);
        const track = dir === "column" ? l.columnGap : l.rowGap;
        if (track !== void 0) setF(n, "counterAxisSpacing", track);
        if (l.alignContent) setF(n, "counterAxisAlignContent", l.alignContent === "space-between" ? "SPACE_BETWEEN" : "AUTO");
        if (l.reverseZ !== void 0) setF(n, "itemReverseZIndex", l.reverseZ);
      }
    }
    const box = set.box;
    if (box && "resize" in n) {
      const fixable = isFlex2(n.parent) || isFlex2(n);
      if (n.type === "TEXT" && set.autoResize === void 0) n.textAutoResize = box.h !== void 0 ? "NONE" : "HEIGHT";
      if (fixable && box.w !== void 0) setF(n, "layoutSizingHorizontal", "FIXED");
      if (fixable && box.h !== void 0) setF(n, "layoutSizingVertical", "FIXED");
      n.resize(box.w !== void 0 ? box.w : n.width, box.h !== void 0 ? box.h : n.height);
    }
    for (const [axis, field2] of [["widthMode", "layoutSizingHorizontal"], ["heightMode", "layoutSizingVertical"]]) {
      const m = set[axis];
      if (m === void 0) continue;
      if (m === "fixed" && !isFlex2(n.parent) && !isFlex2(n)) continue;
      setF(n, field2, SIZING[m]);
    }
    if (typeof set.radius === "number") setF(n, "cornerRadius", set.radius);
    else if (set.radius) {
      const r = set.radius;
      if (r.tl !== void 0) setF(n, "topLeftRadius", r.tl);
      if (r.tr !== void 0) setF(n, "topRightRadius", r.tr);
      if (r.br !== void 0) setF(n, "bottomRightRadius", r.br);
      if (r.bl !== void 0) setF(n, "bottomLeftRadius", r.bl);
    }
    if ("fills" in n) {
      if (set.fills) setFills(n, fillPaints(t, set.fills));
      else if (tok.fills === null && n.fills !== figma.mixed) n.fills = unbindPaints(n.fills);
      else if (tok.fills !== void 0 && tok.fills !== null) setFills(n, nameList2(tok.fills).map((ref2) => bindPaint(t, solid("#000000"), ref2)));
    }
    const st = set.strokes;
    if ("strokes" in n) {
      const strokeNames = nameList2(tok.strokes);
      if (st && st.colors) setStrokes(n, st.colors.map((c, i) => bindPaint(t, solid(c), strokeNames[i])));
      else if (tok.strokes === null) n.strokes = unbindPaints(n.strokes);
      else if (strokeNames.length) setStrokes(n, strokeNames.map((ref2) => bindPaint(t, solid("#000000"), ref2)));
      if (st) {
        if (st.weight !== void 0) setF(n, "strokeWeight", st.weight);
        const w = st.weights;
        if (w) {
          if (w.top !== void 0) setF(n, "strokeTopWeight", w.top);
          if (w.right !== void 0) setF(n, "strokeRightWeight", w.right);
          if (w.bottom !== void 0) setF(n, "strokeBottomWeight", w.bottom);
          if (w.left !== void 0) setF(n, "strokeLeftWeight", w.left);
        }
        if (st.align) n.strokeAlign = st.align === "inside" ? "INSIDE" : st.align === "outside" ? "OUTSIDE" : "CENTER";
      }
    }
    for (const k of ["fill", "stroke"]) {
      const ref2 = set.styles && set.styles[k];
      if (ref2 === void 0) continue;
      const style = t.refs.paintStyles.get(ref2);
      if (!style) throw new Error("paint style '" + ref2 + "' was not resolved before the batch ran");
      leave();
      if (k === "fill" && "setFillStyleIdAsync" in n) await n.setFillStyleIdAsync(style.id);
      else if (k === "stroke" && "setStrokeStyleIdAsync" in n) await n.setStrokeStyleIdAsync(style.id);
      back([k === "fill" ? "fills" : "strokes"]);
    }
    if (set.effects && "effects" in n) n.effects = set.effects.map((e) => boundEffect(e, t.refs.variables));
    const effectRef = set.styles && set.styles.effect;
    if (effectRef !== void 0 && "setEffectStyleIdAsync" in n) {
      const style = t.refs.effectStyles.get(effectRef);
      if (!style) throw new Error("effect style '" + effectRef + "' was not resolved before the batch ran");
      leave();
      await n.setEffectStyleIdAsync(style.id);
      back(["effects"]);
    }
    if (n.type === "TEXT") {
      const styleRef = set.styles && set.styles.text;
      if (styleRef !== void 0) {
        const style = t.refs.textStyles.get(styleRef);
        if (!style) throw new Error("text style '" + styleRef + "' was not resolved before the batch ran");
        leave();
        await n.setTextStyleIdAsync(style.id);
        back(["font"]);
      }
      if (set.text !== void 0 || set.runs) n.characters = textOf(set);
      if (set.runs) {
        leave();
        const style = styleRef !== void 0 ? t.refs.textStyles.get(styleRef) || null : await textStyleNow(n);
        back();
        const f = n.fontName;
        await applyRuns(n, set.runs, f !== figma.mixed ? { family: f.family, weight: f.style } : void 0, style, { ...runDeps(t.refs, () => back(["font", "fills"]), !t.fontsLater), leaving: leave, runsAt: "set.runs" }, true);
      }
      if (set.autoResize !== void 0) n.textAutoResize = AUTO_RESIZE[set.autoResize];
    }
    for (const k of NUMBER_TOKEN_FIELDS) {
      const ref2 = tok[k];
      if (ref2 === void 0) continue;
      bindField(n, k, ref2 === null ? null : variable(t, ref2));
    }
  }
  async function patchCopy(t, node, consent2) {
    stillInDocument(node);
    const name = node.name;
    const on = { ...t, node };
    const fit = unfit(node, t.set);
    const problems = fit.kind.concat(fit.state);
    if (on.props && node.type === "INSTANCE") {
      const v = await variantProblem(node, on.props);
      if (v) problems.push(v);
    }
    if (problems.length) throw new Error("'" + name + "' (" + node.id + ", a layer of a copy): " + problems.join("; "));
    if (on.fontsLater && node.type === "TEXT") {
      for (const f of await fontsToKeep(node)) {
        try {
          await figma.loadFontAsync(f);
        } catch {
          throw new Error("'" + name + "' uses the font '" + f.family + " " + f.style + "', which is not available in this file, so it cannot be changed");
        }
      }
    }
    const held2 = holding(node, consent2);
    held2();
    await setFields(on, held2);
  }
  async function applyPatch(t, consent2, allowed2, changes) {
    const still = () => stillInDocument(t.node);
    still();
    await checkBeforeApply(t);
    still();
    if (t.fontsLater && t.node.type === "TEXT") {
      const fonts = await fontsToKeep(t.node);
      still();
      for (const f of fonts) {
        const failed = await figma.loadFontAsync(f).then(() => false, () => true);
        still();
        if (failed) throw new Error("'" + t.node.name + "' uses the font '" + f.family + " " + f.style + "', which is not available in this file, so it cannot be changed");
      }
    }
    const kept = await snapshot(t, still);
    still();
    consent2();
    const back = restoring(t.node, kept);
    const restore = async (ok, ours, pass) => {
      stillToRestore(t.node);
      return back(ok, ours, pass);
    };
    const applied = { id: t.node.id };
    if (t.unbound) applied.unbound = t.unbound;
    const change = { applied, kind: "patched node", what: "the changes to '" + t.node.name + "' (" + t.node.id + ")", on: t.node, restore };
    changes.push(change);
    try {
      stillAsShown(t.node);
      await setFields(t, holding(t.node, consent2), kept);
      asLeft(t.node);
      kept.settle();
    } catch (e) {
      if (allowed2()) {
        try {
          await restore(allowed2, null);
          changes.splice(changes.indexOf(change), 1);
        } catch {
        }
      }
      throw e;
    }
    return change;
  }

  // src/clones.ts
  var label = (n) => "'" + n.name + "' (" + n.id + ")";
  var NODE_ID2 = /^I?[^\s:]+:[^\s]+$/;
  function layersBelow(n, out) {
    if (!("children" in n)) return out;
    for (const c of n.children) {
      out.push(c);
      layersBelow(c, out);
    }
    return out;
  }
  function findLayer(source, ref2) {
    const all = layersBelow(source, []);
    const byId = all.find((n) => n.id === ref2);
    if (byId) return { ok: byId };
    const hits = all.filter((n) => n.name === ref2);
    if (!hits.length && NODE_ID2.test(ref2)) return { error: "'" + ref2 + "' is not the id or the name of a layer of " + label(source) };
    const first2 = hits[0];
    if (hits.length === 1 && first2) return { ok: first2 };
    if (hits.length > 1) return { error: "matches " + hits.length + " layers of " + label(source) + "; name one by its id: " + hits.slice(0, 3).map(label).join(", ") };
    const near6 = nearestNames(ref2, all.map((n) => n.name));
    return { error: "no layer of " + label(source) + " is named '" + ref2 + "'" + (near6.length ? "; closest: " + quoteList(near6) : "") };
  }
  function pageOf2(n) {
    let p = n.parent;
    while (p && p.type !== "PAGE") p = p.parent;
    return p && p.type === "PAGE" ? p : null;
  }
  var under = (at3, m) => m.indexOf("set.") === 0 ? at3 + m.slice(3) : at3 + ": " + m;
  function copiesOf(s, path, labels, out, root = true) {
    const lab = labels.get(s);
    const at3 = lab !== void 0 ? lab : path;
    if (nodeKind(s) === "CLONE") out.push({ s, path: at3, root });
    (s.children || []).forEach((c, i) => copiesOf(c, at3 + ".children[" + i + "]", labels, out, false));
    return out;
  }
  function cloneUses(index, s, path) {
    const out = [];
    const add = (set, at3) => {
      for (const u of patchUses(index, set)) out.push({ ...u, op: "createTree", path: at3 + u.path.slice(3) });
    };
    const self = clonePatch(s);
    if (self) add(self, path);
    for (const [k, set] of cloneEdits(s)) add(set, path + ".edits[" + JSON.stringify(k) + "]");
    return out;
  }
  async function resolveClones(copies, loadFont, bad, fontsLater) {
    const out = /* @__PURE__ */ new Map();
    for (const { s, path, root } of copies) {
      const id = s.clone;
      if (id === void 0) continue;
      const at3 = path + ".clone";
      const nd = await nodeById(id);
      if (!nd) {
        bad(at3 + ": no node with id '" + id + "' (invalid or removed)");
        continue;
      }
      if (nd.type === "DOCUMENT" || nd.type === "PAGE") {
        bad(at3 + ": " + label(nd) + " is a " + nd.type + "; a copy is of a layer on a page");
        continue;
      }
      if (nd.type === "COMPONENT" || nd.type === "COMPONENT_SET") {
        bad(at3 + ": " + label(nd) + " is a main component; place an instance of it (`component`) instead of a copy of it");
        continue;
      }
      if (root && nd.type !== "FRAME") {
        bad(at3 + ": the root copy is a screen, so its source must be a FRAME; " + label(nd) + " is a " + nd.type + " \u2014 put the copy in a frame");
        continue;
      }
      const page = pageOf2(nd);
      if (page) await page.loadAsync();
      const before = { n: 0 };
      const say2 = (m) => {
        before.n++;
        bad(m);
      };
      const gone = () => goneFrom(nd, say2, "node", at3 + ": ");
      if (gone()) continue;
      const self = clonePatch(s);
      const selfTarget = self ? await resolvePatchNode(nd, self, true, loadFont, (m) => say2(under(path, m)), fontsLater) : null;
      const edits = [];
      const named2 = /* @__PURE__ */ new Map();
      for (const [ref2, set] of cloneEdits(s)) {
        if (gone()) break;
        const where = path + ".edits[" + JSON.stringify(ref2) + "]";
        const layer = findLayer(nd, ref2);
        if ("error" in layer) {
          say2(where + ": " + layer.error);
          continue;
        }
        let inMain = layer.ok;
        while (inMain && inMain !== nd && inMain.type !== "COMPONENT" && inMain.type !== "COMPONENT_SET") inMain = inMain.parent;
        if (inMain && inMain !== nd) {
          say2(where + ": " + label(layer.ok) + (inMain === layer.ok ? " is" : " is inside") + " a main component of the source, which the copy holds as an instance; patch that instance once the copy has landed");
          continue;
        }
        const twice = named2.get(layer.ok.id);
        if (twice !== void 0) {
          say2(where + ": names " + label(layer.ok) + ", which the edit '" + twice + "' names too; give its fields in one edit");
          continue;
        }
        named2.set(layer.ok.id, ref2);
        const t = await resolvePatchNode(layer.ok, set, true, loadFont, (m) => say2(under(where, m)), fontsLater);
        if (t) edits.push(t);
      }
      if (before.n) continue;
      out.set(s, { source: nd, self: selfTarget, edits });
    }
    return out;
  }
  function placeIn(root, layer) {
    const path = [];
    let n = layer;
    while (n !== root) {
      const p = n.parent;
      if (!p || !("children" in p)) return null;
      const child = n;
      path.unshift(p.children.findIndex((c) => c === child));
      n = p;
    }
    return path;
  }
  function at2(root, path) {
    let n = root;
    for (const i of path) {
      if (!("children" in n)) return null;
      const c = n.children[i];
      if (!c) return null;
      n = c;
    }
    return n;
  }
  function restamp(n, key, self, ours) {
    if (!self) {
      markNode(n, key === null ? "" : key);
      n.setPluginData(SPEC_DATA, "");
    }
    if (n.type === "INSTANCE" || !("children" in n)) return;
    for (const c of n.children) if (!ours || ours.has(c.id)) restamp(c, key, false, ours);
  }
  function copiedLayers(n, out) {
    if (n.type === "INSTANCE" || !("children" in n)) return;
    for (const c of n.children) {
      out.push(c);
      copiedLayers(c, out);
    }
  }
  function makeCopy(r, patches, strays) {
    const places = [];
    for (const e of r.edits) {
      const p = placeIn(r.source, e.node);
      if (!p) throw new Error(label(e.node) + " is no longer inside " + label(r.source) + ", so its edit cannot be made on the copy");
      places.push({ target: e, path: p });
    }
    const copy2 = r.source.clone();
    const from = patches.length;
    try {
      markNode(copy2, "");
      copy2.setPluginData(SPEC_DATA, "");
      restamp(copy2, null, true);
      if (r.self) patches.push({ target: r.self, node: copy2 });
      for (const { target, path } of places) {
        const n = at2(copy2, path);
        if (!n) throw new Error("the copy of " + label(r.source) + " has no layer where " + label(target.node) + " is");
        patches.push({ target, node: n });
      }
    } catch (e) {
      patches.length = from;
      try {
        copy2.remove();
      } catch {
      }
      if (!copy2.removed) strays.push(copy2);
      throw e;
    }
    return copy2;
  }

  // src/component-build.ts
  var label2 = (n) => "'" + n.name + "' (" + n.id + ")";
  var kindWord = (t) => t === "COMPONENT_SET" ? "a component set (variants)" : "a single component";
  async function localComponentsNamed(name) {
    const out = [];
    for (const page of figma.root.children) {
      try {
        await page.loadAsync();
        for (const c of page.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] })) {
          if (c.name !== name || c.remote) continue;
          if (c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET") continue;
          out.push(c);
        }
      } catch {
      }
    }
    return out.filter(inDocument);
  }
  async function existingComponent(type, name) {
    const found = await localComponentsNamed(name);
    const one = found[0];
    if (!one) return { none: true };
    if (found.length > 1) return { problem: "component '" + name + "' matches " + found.length + " components in this file (" + found.slice(0, 3).map(label2).join(", ") + "); a spec names its component by name \u2014 rename all but one, or give this one another name" };
    if (!keyBuilt(one, componentKey(name))) return { problem: "a component named '" + name + "' exists " + label2(one) + " that a write did not make; patch it (a source edit: `patch` with its id) or choose another name" };
    if (one.type !== type) return { problem: "component '" + name + "' " + label2(one) + " is " + kindWord(one.type) + ", and this spec makes " + kindWord(type) + "; a re-send cannot turn one into the other \u2014 give the new one another name" };
    return { ours: one };
  }
  function fileDefs(spec, refs2) {
    return propDefsOf(spec).map(([name, d]) => {
      if (d.type !== "INSTANCE_SWAP") return { name, type: d.type, defaultValue: d.default };
      const main = refs2.components.get(String(d.default));
      if (!main) throw new Error("component '" + String(d.default) + "' was not resolved before the batch ran");
      if (!inDocument(main)) throw new Error(noNode(main.id, "component"));
      const out = { name, type: d.type, defaultValue: main.type === "COMPONENT_SET" ? main.defaultVariant.id : main.id };
      if (d.preferredValues) {
        out.preferredValues = d.preferredValues.map((ref2) => {
          const c = refs2.components.get(ref2);
          if (!c) throw new Error("component '" + ref2 + "' was not resolved before the batch ran");
          if (!inDocument(c)) throw new Error(noNode(c.id, "component"));
          return { type: c.type, key: c.key };
        });
      }
      return out;
    });
  }
  function addDefs(owner, defs) {
    const keys = /* @__PURE__ */ new Map();
    for (const d of defs) {
      keys.set(d.name, owner.addComponentProperty(d.name, d.type, d.defaultValue, d.preferredValues ? { preferredValues: d.preferredValues } : void 0));
      propertyCalled();
    }
    return keys;
  }
  var steps = { calls: 0, mark: 0, after: false, changes: null };
  function countPropertySteps(changes) {
    steps.calls = 0;
    steps.mark = 0;
    steps.after = false;
    steps.changes = changes;
  }
  function propertyCalled() {
    steps.calls++;
    steps.after = false;
    steps.mark = steps.changes ? steps.changes.length : 0;
  }
  function fileChanged() {
    if (steps.calls) steps.after = true;
  }
  var propertyCalls = () => steps.calls;
  function propertyUndoSteps() {
    if (!steps.calls) return 1;
    const later2 = steps.after || steps.changes !== null && steps.changes.length > steps.mark;
    return steps.calls + (later2 ? 1 : 0);
  }
  function refsFor(s, keys) {
    const r = s.propRefs;
    if (!r) return null;
    const out = {};
    for (const f of PROP_REF_FIELDS) {
      const name = r[f];
      if (name === void 0) continue;
      const key = keys.get(name);
      if (key === void 0) throw new Error("property '" + name + "' was not declared on the component");
      out[f] = key;
    }
    return out;
  }
  function wireAll(pairs, keys) {
    for (const [n, s] of pairs) {
      const r = refsFor(s, keys);
      if (r && "componentPropertyReferences" in n) n.componentPropertyReferences = r;
    }
  }
  function propRecord(keys) {
    const out = {};
    for (const [k, v] of keys) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
    return out;
  }
  var bareName = (key) => {
    const i = key.lastIndexOf("#");
    return i > 0 ? key.slice(0, i) : key;
  };
  var sameJson = (a, b) => JSON.stringify(a === void 0 ? null : a) === JSON.stringify(b === void 0 ? null : b);
  function planDefs(owner, spec, refs2, bad) {
    let defs;
    try {
      defs = fileDefs(spec, refs2);
    } catch {
      return null;
    }
    let current5;
    try {
      current5 = owner.componentPropertyDefinitions;
    } catch {
      current5 = {};
    }
    const have = /* @__PURE__ */ new Map();
    for (const key of Object.keys(current5)) {
      const d = current5[key];
      if (!d || d.type === "VARIANT") continue;
      const name = bareName(key);
      if (!have.has(name)) have.set(name, { key, type: d.type, defaultValue: d.defaultValue, ...d.preferredValues ? { preferredValues: d.preferredValues } : {} });
    }
    const plan = { owner, defs, keys: /* @__PURE__ */ new Map(), add: [], edit: [], remove: [], wiring: [] };
    const wanted2 = /* @__PURE__ */ new Set();
    let ok = true;
    for (const d of defs) {
      wanted2.add(d.name);
      const h = have.get(d.name);
      if (!h) {
        plan.add.push(d);
        continue;
      }
      if (h.type !== d.type) {
        bad("tree.props[" + JSON.stringify(d.name) + "]: '" + d.name + "' is a " + h.type + " property on " + label2(owner) + "; its type cannot change in place \u2014 give it a new name (or drop it in one call and declare it again in the next)");
        ok = false;
        continue;
      }
      plan.keys.set(d.name, h.key);
      const prefs = d.type === "INSTANCE_SWAP" ? d.preferredValues || [] : void 0;
      const hadPrefs = d.type === "INSTANCE_SWAP" ? h.preferredValues || [] : void 0;
      if (h.defaultValue !== d.defaultValue || !sameJson(prefs, hadPrefs)) plan.edit.push({ key: h.key, def: d, was: { defaultValue: h.defaultValue, ...h.preferredValues ? { preferredValues: h.preferredValues } : {} } });
    }
    for (const [name, h] of have) if (!wanted2.has(name)) plan.remove.push({ key: h.key, name });
    return ok ? plan : null;
  }
  var own2 = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function refsNow(n) {
    let r;
    try {
      r = "componentPropertyReferences" in n ? n.componentPropertyReferences : null;
    } catch {
      r = null;
    }
    const out = {};
    if (typeof r !== "object" || r === null) return out;
    for (const f of PROP_REF_FIELDS) {
      const v = own2(r, f) ? Reflect.get(r, f) : void 0;
      if (typeof v === "string") out[f] = v;
    }
    return out;
  }
  function liveRefs(owner, refs2) {
    let defs;
    try {
      defs = owner.componentPropertyDefinitions;
    } catch {
      return refs2;
    }
    const out = {};
    for (const f of PROP_REF_FIELDS) {
      const k = refs2[f];
      if (k !== void 0 && own2(defs, k)) out[f] = k;
    }
    return out;
  }
  var sameRefs = (a, b) => PROP_REF_FIELDS.every((f) => a[f] === b[f]);
  function planWiring(p, kept) {
    const dropped = new Set(p.remove.map((r) => r.key));
    const out = [];
    for (const k of kept) {
      if (!("componentPropertyReferences" in k.ref)) continue;
      const cur = refsNow(k.ref);
      const step = { ref: k.ref, spec: k.spec, unwire: [], wire: [], stays: [] };
      for (const f of PROP_REF_FIELDS) {
        const was = k.old.propRefs ? k.old.propRefs[f] : void 0;
        const now = k.spec.propRefs ? k.spec.propRefs[f] : void 0;
        const changed = was !== now || now !== void 0 && !p.keys.has(now);
        const has3 = cur[f];
        if (has3 !== void 0 && (changed || dropped.has(has3))) step.unwire.push(f);
        else if (has3 !== void 0) step.stays.push(f);
        if (now !== void 0 && changed) step.wire.push(f);
      }
      if (step.unwire.length || step.wire.length || step.stays.length) out.push(step);
    }
    return out;
  }
  function textsFollowing(p) {
    const edited = new Set(p.edit.filter((e) => e.def.type === "TEXT").map((e) => e.key));
    const out = [];
    for (const w of p.wiring) {
      const k = refsNow(w.ref).characters;
      if (w.ref.type === "TEXT" && w.stays.indexOf("characters") >= 0 && k !== void 0 && edited.has(k)) out.push(w.ref);
    }
    return out;
  }
  function unwireGoing(p, consent2, changes) {
    const out = [];
    for (const w of p.wiring) {
      if (!w.unwire.length) continue;
      const n = w.ref;
      const was = refsNow(n);
      const next = {};
      for (const f of PROP_REF_FIELDS) {
        const v = was[f];
        if (v !== void 0 && w.unwire.indexOf(f) < 0) next[f] = v;
      }
      if (sameRefs(was, next)) continue;
      consent2();
      changes.push({ applied: { id: n.id }, kind: "unwired layer", what: "the property wiring of " + label2(n), on: n, restore() {
        if ("componentPropertyReferences" in n) n.componentPropertyReferences = liveRefs(p.owner, was);
      } });
      if ("componentPropertyReferences" in n) n.componentPropertyReferences = next;
      out.push(n);
    }
    return out;
  }
  function syncComponent(p, unwired, built, consent2, changes) {
    const owner = p.owner;
    const changed = /* @__PURE__ */ new Map();
    const keys = new Map(p.keys);
    for (const d of p.add) {
      consent2();
      const key = owner.addComponentProperty(d.name, d.type, d.defaultValue, d.preferredValues ? { preferredValues: d.preferredValues } : void 0);
      changes.push({ applied: { id: owner.id }, kind: "added property", what: "the property '" + d.name + "' of " + label2(owner), on: owner, restore() {
        owner.deleteComponentProperty(key);
      } });
      propertyCalled();
      keys.set(d.name, key);
      changed.set(d.name, key);
    }
    for (const e of p.edit) {
      consent2();
      const next = { defaultValue: e.def.defaultValue };
      if (e.def.type === "INSTANCE_SWAP") next.preferredValues = e.def.preferredValues || [];
      const key = owner.editComponentProperty(e.key, next);
      const back = { defaultValue: e.was.defaultValue };
      if (e.def.type === "INSTANCE_SWAP") back.preferredValues = e.was.preferredValues || [];
      changes.push({ applied: { id: owner.id }, kind: "edited property", what: "the property '" + e.def.name + "' of " + label2(owner), on: owner, restore() {
        owner.editComponentProperty(key, back);
      } });
      propertyCalled();
      keys.set(e.def.name, key);
      changed.set(e.def.name, key);
    }
    const touched = new Set(unwired);
    const wire = (n, r) => {
      if (!("componentPropertyReferences" in n)) return;
      const was = refsNow(n);
      if (sameRefs(was, r)) return;
      consent2();
      changes.push({ applied: { id: n.id }, kind: "wired layer", what: "the property wiring of " + label2(n), on: n, restore() {
        n.componentPropertyReferences = liveRefs(owner, was);
      } });
      n.componentPropertyReferences = r;
      touched.add(n);
    };
    for (const w of p.wiring) {
      if (!w.wire.length) continue;
      const r = refsNow(w.ref);
      const all = refsFor(w.spec, keys) || {};
      for (const f of w.wire) {
        const k = all[f];
        if (k !== void 0) r[f] = k;
      }
      wire(w.ref, r);
    }
    for (const [n, s] of built) if (s.propRefs) wire(n, refsFor(s, keys) || {});
    return { props: changed, rewired: touched.size };
  }
  function removeDefs(p, consent2, gone) {
    const out = [];
    let current5;
    try {
      current5 = p.owner.componentPropertyDefinitions;
    } catch {
      current5 = {};
    }
    for (const r of p.remove) {
      if (!own2(current5, r.key)) continue;
      consent2();
      p.owner.deleteComponentProperty(r.key);
      propertyCalled();
      out.push(r.name);
      gone(r.name);
    }
    return out;
  }
  async function orphanWarnings(removed) {
    const out = [];
    for (const n of removed) {
      if (n.removed || n.type !== "COMPONENT" || !n.parent || n.parent.type !== "COMPONENT_SET") continue;
      let count2 = 0;
      try {
        count2 = (await n.getInstancesAsync()).length;
      } catch {
        continue;
      }
      if (!inDocument(n)) continue;
      if (count2) out.push("removing variant '" + n.name + "' of '" + n.parent.name + "' leaves " + count2 + " instance" + (count2 === 1 ? "" : "s") + " without a main component");
    }
    return out;
  }
  function arrangeVariants(set, spec, only) {
    const sized = spec.box !== void 0 || spec.layout !== void 0 && (spec.layout.width !== void 0 || spec.layout.height !== void 0);
    if (set.layoutMode !== "NONE") {
      if (!sized && spec.widthMode === void 0) set.layoutSizingHorizontal = "HUG";
      if (!sized && spec.heightMode === void 0) set.layoutSizingVertical = "HUG";
      return;
    }
    const byNode = /* @__PURE__ */ new Map();
    (spec.children || []).forEach((c) => {
      const n = set.children.filter((k) => k.name === c.name)[0];
      if (n) byNode.set(n, c);
    });
    const kids2 = set.children.slice();
    const col = variantColumn(kids2.map((c) => ({ x: c.x, y: c.y, width: c.width, height: c.height })), (i) => {
      const c = kids2[i];
      if (!c) return false;
      const s = byNode.get(c);
      const placed = s !== void 0 && (s.x !== void 0 || s.y !== void 0);
      return (only === null || only.indexOf(c) >= 0) && !placed;
    });
    kids2.forEach((c, i) => {
      const to = col.at[i];
      if (to) {
        c.x = to.x;
        c.y = to.y;
      }
    });
    if (sized) return;
    if (col.width > 0 && col.height > 0) set.resize(col.width, col.height);
  }
  function componentReply(applied, name, props, rewired) {
    delete applied.key;
    applied.component = name;
    if (props.size) applied.props = propRecord(props);
    if (rewired) applied.rewired = rewired;
  }
  async function componentImpact(ops) {
    const steps2 = [];
    const planned = /* @__PURE__ */ new Map();
    const specs = /* @__PURE__ */ new Map();
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createTree") continue;
      const c = componentRootOf(op.tree);
      if (c && !planned.has(c.name)) planned.set(c.name, index);
      const checked = checkTree(op.tree);
      if (!checked.problems.length && checked.expanded) specs.set(index, { spec: checked.expanded, labels: checked.labels });
    }
    if (planned.size) {
      setPlannedComponents(planned);
      try {
        const uses = treeUses(specs).filter((u) => u.kind === "component");
        const r = await resolveRefs(uses, async () => null);
        for (const p of r.problems) steps2.push({ index: p.index, op: "createTree", problem: p.message });
      } finally {
        setPlannedComponents(/* @__PURE__ */ new Map());
      }
    }
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createTree") continue;
      const c = componentRootOf(op.tree);
      const checked = c ? checkTree(op.tree) : null;
      if (!c || !checked || checked.problems.length || !checked.expanded) continue;
      const found = await existingComponent(c.type, c.name);
      const what = (c.type === "COMPONENT_SET" ? "component set '" : "component '") + c.name + "'";
      if ("problem" in found) {
        steps2.push({ index, op: op.op, problem: found.problem });
        continue;
      }
      if ("none" in found) {
        steps2.push({ index, op: op.op, plan: { create: [what], update: [] }, change: "would create " + what });
        continue;
      }
      let instances = 0;
      const mains = found.ours.type === "COMPONENT_SET" ? found.ours.children.filter((k) => k.type === "COMPONENT") : [found.ours];
      for (const m of mains) {
        try {
          instances += (await m.getInstancesAsync()).length;
        } catch {
        }
      }
      if (goneFrom(found.ours, (m) => {
        steps2.push({ index, op: op.op, problem: m });
      }, "component")) continue;
      const old = readOld(found.ours, componentKey(c.name));
      const orphans = old ? await orphanWarnings(planUpdate(old, checked.expanded).removals) : [];
      if (goneFrom(found.ours, (m) => {
        steps2.push({ index, op: op.op, problem: m });
      }, "component")) continue;
      steps2.push({ index, op: op.op, plan: { create: [], update: [what] }, affects: { instances }, change: "would update " + what + " in place (" + instances + " instance" + (instances === 1 ? "" : "s") + " follow)" + orphans.map((w) => "; " + w).join("") });
    }
    return steps2;
  }

  // src/session.ts
  var created = /* @__PURE__ */ new Set();
  function markCreated(node) {
    created.add(node.id);
    if (node.type === "INSTANCE" || !("children" in node)) return;
    for (const c of node.children) markCreated(c);
  }
  function createdThisSession(id) {
    return created.has(id);
  }
  function layersTaken(node, out = []) {
    out.push(node);
    if (node.type === "INSTANCE" || !("children" in node)) return out;
    for (const c of node.children) layersTaken(c, out);
    return out;
  }

  // ../bridge/src/bind-values.ts
  var AMBIGUOUS_SAMPLES = 5;
  var SCOPES = {
    fill: ["ALL_SCOPES", "ALL_FILLS", "FRAME_FILL"],
    text: ["ALL_SCOPES", "ALL_FILLS", "TEXT_FILL"],
    stroke: ["ALL_SCOPES", "STROKE_COLOR"],
    spacing: ["ALL_SCOPES", "GAP"],
    radius: ["ALL_SCOPES", "CORNER_RADIUS"]
  };
  var WORDS2 = {
    fill: ["bg", "background", "surface", "fill"],
    text: ["text", "fg", "foreground", "content"],
    stroke: ["border", "stroke", "outline", "divider"],
    spacing: ["space", "spacing", "gap", "padding", "inset", "gutter"],
    radius: ["radius", "radii", "round", "corner"]
  };
  function wordsOf2(name) {
    return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== "");
  }
  var hasWordFor = (name, kind) => wordsOf2(name).some((w) => WORDS2[kind].some((k) => w.indexOf(k) === 0));
  var allows = (v, kind) => v.scopes.some((s) => SCOPES[kind].indexOf(s) >= 0);
  function canonicalHex(hex2) {
    const c = parseHexColor(hex2);
    if (!c) return null;
    return formatHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: c.a === void 0 ? 1 : c.a });
  }
  var isObj13 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var NUMBER_TOLERANCE = 0.01;
  function resolveAll(list) {
    const byRef = /* @__PURE__ */ new Map();
    for (const v of list) if (!byRef.has(v.ref)) byRef.set(v.ref, v);
    const out = /* @__PURE__ */ new Map();
    for (const v of list) {
      const chain2 = [];
      let at3 = v;
      let value = null;
      const seen = /* @__PURE__ */ new Set();
      while (at3) {
        if (seen.has(at3.ref)) {
          value = null;
          break;
        }
        seen.add(at3.ref);
        if (at3.aliasOf === void 0) {
          value = at3.value === void 0 ? null : at3.value;
          break;
        }
        chain2.push(at3.aliasOf);
        at3 = byRef.get(at3.aliasOf);
        if (!at3) value = null;
      }
      out.set(v.ref, { value, chain: chain2 });
    }
    return out;
  }
  function chooser(list, eq) {
    const resolved = resolveAll(list);
    const usable = list.filter((v) => v.candidate !== false);
    return (value, kind) => {
      let cands = usable.filter((v) => {
        const r = resolved.get(v.ref);
        return r !== void 0 && r.value !== null && eq(r.value, value);
      });
      cands = cands.filter((v) => allows(v, kind));
      if (cands.length > 1) {
        const named2 = cands.filter((v) => hasWordFor(v.name, kind));
        if (named2.length) cands = named2;
      }
      if (cands.length > 1) {
        const reached = /* @__PURE__ */ new Set();
        for (const v of cands) {
          const r = resolved.get(v.ref);
          if (r) for (const x of r.chain) reached.add(x);
        }
        const top = cands.filter((v) => !reached.has(v.ref));
        if (top.length) cands = top;
      }
      const first2 = cands[0];
      if (cands.length === 1 && first2) return { one: first2 };
      return cands.length ? { many: cands } : { none: true };
    };
  }
  function textFont(font) {
    if (isObj13(font.variationSettings) && Object.keys(font.variationSettings).length) return null;
    const size2 = typeof font.size === "number" ? font.size : 12;
    const lh = isObj13(font.lineHeight) ? font.lineHeight : null;
    const lineHeight = !lh || lh.unit === "auto" ? null : typeof lh.value !== "number" ? null : lh.unit === "percent" ? lh.value * size2 / 100 : lh.value;
    const ls = isObj13(font.letterSpacing) ? font.letterSpacing : null;
    const letterSpacing = !ls || typeof ls.value !== "number" ? 0 : ls.unit === "percent" ? ls.value * size2 / 100 : ls.value;
    return {
      family: typeof font.family === "string" ? font.family : DEFAULT_FONT.family,
      style: typeof font.weight === "string" ? font.weight : DEFAULT_FONT.weight,
      size: size2,
      lineHeight,
      letterSpacing,
      textCase: typeof font.case === "string" ? font.case : "original",
      decoration: typeof font.decoration === "string" ? font.decoration : "none"
    };
  }
  var near3 = (a, b) => Math.abs(a - b) < NUMBER_TOLERANCE;
  var sameFont = (a, b) => a.family === b.family && a.style === b.style && near3(a.size, b.size) && (a.lineHeight === null ? b.lineHeight === null : b.lineHeight !== null && near3(a.lineHeight, b.lineHeight)) && near3(a.letterSpacing, b.letterSpacing) && a.textCase === b.textCase && a.decoration === b.decoration;
  function textStyleEntry(ref2, name, s) {
    const lineHeight = s.lineHeight.unit === "AUTO" || typeof s.lineHeight.value !== "number" ? null : s.lineHeight.unit === "PERCENT" ? s.lineHeight.value * s.size / 100 : s.lineHeight.value;
    const letterSpacing = s.letterSpacing.unit === "PERCENT" ? s.letterSpacing.value * s.size / 100 : s.letterSpacing.value;
    return { ref: ref2, name, family: s.family, style: s.style, size: s.size, lineHeight, letterSpacing, textCase: s.textCase.toLowerCase(), decoration: s.textDecoration.toLowerCase() };
  }
  function sameEffect(a, b) {
    if (a.type !== b.type || !near3(a.radius, b.radius)) return false;
    if (!("color" in a) || !("color" in b)) return !("color" in a) && !("color" in b);
    const hex2 = canonicalHex(a.color);
    return hex2 !== null && hex2 === canonicalHex(b.color) && near3(a.offset.x, b.offset.x) && near3(a.offset.y, b.offset.y) && near3(a.spread === void 0 ? 0 : a.spread, b.spread === void 0 ? 0 : b.spread) && a.behindNode === true === (b.behindNode === true);
  }
  var sameEffects = (a, b) => a.length === b.length && a.every((e, i) => {
    const f = b[i];
    return f !== void 0 && sameEffect(e, f);
  });
  var effectWords = (fx) => fx.map((e) => "color" in e ? e.type + " " + String(canonicalHex(e.color)) + " " + e.offset.x + "," + e.offset.y + " " + e.radius + (e.spread ? " " + e.spread : "") : e.type + " " + e.radius).join(", ");
  var STYLE_SET_FIELDS = ["family", "weight", "weightValue", "size", "lineHeight", "letterSpacing", "case", "decoration", "variationSettings"];
  var SIDES3 = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
  var CORNERS2 = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]];
  function bindSpec(spec, table) {
    const copy2 = JSON.parse(JSON.stringify(spec));
    const outcome = { bound: 0, ambiguous: { count: 0, samples: [] }, styles: { count: 0, samples: [] } };
    const color = chooser(table.colors, (a, b) => a === b);
    const number = chooser(table.numbers, (a, b) => typeof a === "number" && typeof b === "number" && near3(a, b));
    const unsure = (path, field2, value, many) => {
      outcome.ambiguous.count++;
      if (outcome.ambiguous.samples.length < AMBIGUOUS_SAMPLES) outcome.ambiguous.samples.push({ path, field: field2, value, candidates: many.slice(0, 3).map((v) => v.name) });
    };
    const choose = (pick, value, kind, path, field2) => {
      const p = pick(value, kind);
      if ("one" in p) return p.one.ref;
      if ("many" in p) {
        unsure(path, field2, value, p.many);
        return null;
      }
      return false;
    };
    const bindOne = (pick, value, kind, path, field2) => {
      const r = choose(pick, value, kind, path, field2);
      return r === false ? null : r;
    };
    const paintStyles = table.paintStyles || [];
    const paintStyle = (hex2, path, k) => {
      const hits = paintStyles.filter((s) => s.color === hex2);
      const one = hits[0];
      if (hits.length === 1 && one) return one.ref;
      if (hits.length > 1) unsure(path, "styles." + k, hex2, hits);
      return null;
    };
    const styleNode = (n, k, ref2, path, name, covers = 1) => {
      if (!n.styles) n.styles = {};
      n.styles[k] = ref2;
      outcome.bound += covers;
      outcome.styles.count++;
      if (outcome.styles.samples.length < AMBIGUOUS_SAMPLES) outcome.styles.samples.push({ path, field: k === "fill" ? "styles.fill" : k === "stroke" ? "styles.stroke" : "styles.effect", style: name });
    };
    const paintStyleNode = (n, hex2, path, k) => {
      const ref2 = paintStyle(hex2, path, k);
      const st = ref2 === null ? void 0 : paintStyles.find((x) => x.ref === ref2);
      if (ref2 !== null && st) styleNode(n, k, ref2, path, st.name);
    };
    const effectStyles = table.effectStyles || [];
    const paintStyled = (n, k) => !!n.styles && n.styles[k] !== void 0;
    const tokensOf = (n) => {
      if (!n.tokens) n.tokens = {};
      return n.tokens;
    };
    const walk = (n, path) => {
      const kind = nodeKind(n);
      if (kind === "CLONE" || kind === "INSTANCE" || kind === "SVG" || kind === null) return;
      const t = n.tokens ? n.tokens : {};
      const fills = n.fills || [];
      if (!paintStyled(n, "fill")) fills.forEach((p, i) => {
        if (p.type !== "solid" || p.tokens !== void 0 || p.opacity !== void 0 && p.opacity !== 1) return;
        const hex2 = canonicalHex(p.color);
        if (hex2 === null) return;
        const ref2 = choose(color, hex2, kind === "TEXT" ? "text" : "fill", path, "fills[" + i + "]");
        if (ref2 === false && fills.length === 1) paintStyleNode(n, hex2, path, "fill");
        if (typeof ref2 !== "string") return;
        p.tokens = { color: ref2 };
        outcome.bound++;
      });
      if (kind === "TEXT") {
        const font = n.font;
        if (n.fills === void 0 && t.fills === void 0 && !paintStyled(n, "fill") && font && font.color !== void 0) {
          const hex2 = canonicalHex(font.color);
          const ref2 = hex2 === null ? null : choose(color, hex2, "text", path, "font.color");
          if (typeof ref2 === "string") {
            tokensOf(n).fills = ref2;
            outcome.bound++;
          } else if (ref2 === false && hex2 !== null) paintStyleNode(n, hex2, path, "fill");
        }
        if (!(n.styles && n.styles.text !== void 0)) {
          const want = textFont(isObj13(font) ? font : {});
          if (want) {
            const hits = table.textStyles.filter((s) => sameFont(s, want));
            const one = hits[0];
            if (hits.length === 1 && one) {
              n.styles = { text: one.ref };
              if (font) {
                for (const k of STYLE_SET_FIELDS) delete font[k];
                if (!Object.keys(font).length) delete n.font;
              }
              outcome.bound++;
            } else if (hits.length > 1) unsure(path, "styles.text", want.family + " " + want.style + " " + want.size, hits);
          }
        }
      }
      const st = n.strokes;
      if (st && st.colors && st.colors.length && t.strokes === void 0 && !paintStyled(n, "stroke")) {
        const refs2 = [];
        for (const [i, c] of st.colors.entries()) {
          const hex2 = canonicalHex(c);
          const ref2 = hex2 === null ? null : choose(color, hex2, "stroke", path, "strokes.colors[" + i + "]");
          if (ref2 === false && hex2 !== null && st.colors.length === 1) paintStyleNode(n, hex2, path, "stroke");
          if (typeof ref2 !== "string") break;
          refs2.push(ref2);
        }
        if (refs2.length === st.colors.length) {
          const only = refs2[0];
          tokensOf(n).strokes = refs2.length === 1 && only !== void 0 ? only : refs2;
          outcome.bound += refs2.length;
        }
      }
      const fx = n.effects;
      if (fx && fx.length && !(n.styles && n.styles.effect !== void 0) && fx.every((e) => e.tokens === void 0)) {
        const hits = effectStyles.filter((s) => sameEffects(s.effects, fx));
        const one = hits[0];
        if (hits.length === 1 && one) styleNode(n, "effect", one.ref, path, one.name, fx.length);
        else if (hits.length > 1) unsure(path, "styles.effect", effectWords(fx), hits);
      }
      if (kind === "FRAME") {
        const l = n.layout;
        if (l && l.display === "flex") {
          if (l.gap !== void 0 && t.itemSpacing === void 0) {
            const ref2 = bindOne(number, l.gap, "spacing", path, "itemSpacing");
            if (ref2 !== null) {
              tokensOf(n).itemSpacing = ref2;
              outcome.bound++;
            }
          }
          const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
          if (l.flexWrap !== void 0 && track !== void 0 && t.counterAxisSpacing === void 0) {
            const ref2 = bindOne(number, track, "spacing", path, "counterAxisSpacing");
            if (ref2 !== null) {
              tokensOf(n).counterAxisSpacing = ref2;
              outcome.bound++;
            }
          }
          const pad = l.padding;
          if (pad) SIDES3.forEach((side2, i) => {
            const v = pad[i];
            if (v === void 0 || t[side2] !== void 0) return;
            const ref2 = bindOne(number, v, "spacing", path, side2);
            if (ref2 !== null) {
              tokensOf(n)[side2] = ref2;
              outcome.bound++;
            }
          });
        }
        const r = n.radius;
        if (typeof r === "number" && CORNERS2.every(([, f]) => t[f] === void 0)) {
          const ref2 = bindOne(number, r, "radius", path, "radius");
          if (ref2 !== null) {
            const tk = tokensOf(n);
            for (const [, f] of CORNERS2) tk[f] = ref2;
            outcome.bound++;
          }
        } else if (isObj13(r)) {
          for (const [k, f] of CORNERS2) {
            const v = r[k];
            if (typeof v !== "number" || t[f] !== void 0) continue;
            const ref2 = bindOne(number, v, "radius", path, f);
            if (ref2 !== null) {
              tokensOf(n)[f] = ref2;
              outcome.bound++;
            }
          }
        }
      }
      (n.children || []).forEach((c, i) => walk(c, path + ".children[" + i + "]"));
    };
    walk(copy2, "tree");
    return { spec: copy2, outcome };
  }
  function bindCounts(outcome, instanced, unbound) {
    const out = { bound: outcome.bound, instanced, unbound };
    if (outcome.ambiguous.count) out.ambiguous = { count: outcome.ambiguous.count, samples: outcome.ambiguous.samples };
    if (outcome.styles.count) out.styles = { count: outcome.styles.count, samples: outcome.styles.samples };
    return out;
  }

  // src/places.ts
  var PLACE_GAP = 100;
  var label3 = (n) => "'" + n.name + "' (" + n.id + ")";
  var pageWords = (p) => p.current ? "the current page '" + p.name + "'" : "page '" + p.name + "'";
  function destGone(dest) {
    const p = dest.page.node, s = dest.section ? dest.section.node : null;
    if (p && !inDocument(p)) return noNode(p.id, "page");
    if (s && !inDocument(s)) return noNode(s.id, "section");
    return null;
  }
  function holdingDest(dest, consent2) {
    return () => {
      const gone = destGone(dest);
      if (gone !== null) throw new Error(gone);
      consent2();
    };
  }
  async function resolveDests(ops) {
    const problems = [];
    const dests = /* @__PURE__ */ new Map();
    const pages = /* @__PURE__ */ new Map();
    const newPages = /* @__PURE__ */ new Map();
    const pageOf4 = (p) => {
      let d = pages.get(p);
      if (!d) {
        d = { name: p.name, node: p, make: false, current: p === figma.currentPage };
        pages.set(p, d);
      }
      return d;
    };
    const trees = [...ops.entries()].filter(([, op]) => op.op === "createTree");
    const overPages = /* @__PURE__ */ new Map();
    for (const [index, op] of trees) {
      if (op.createPage !== true || op.page === void 0 || newPages.has(op.page) || overPages.has(op.page)) continue;
      if (matchByName(op.page, figma.root.children, (p) => p.name, (p) => [p.id]).kind !== "none") continue;
      if (newPages.size >= MAX_NEW_PAGES) {
        overPages.set(op.page, index);
        problems.push({ index, op: op.op, message: "the batch makes " + (newPages.size + overPages.size) + " pages; one batch makes at most " + MAX_NEW_PAGES + " (send the rest in another)" });
        continue;
      }
      newPages.set(op.page, { name: op.page, node: null, make: true, current: false });
    }
    const pageFor = /* @__PURE__ */ new Map();
    for (const [index, op] of trees) {
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      if (op.page === void 0) {
        const s = op.section !== void 0 ? await sectionById(op.section) : null;
        const on = s ? pageHolding(s) : null;
        pageFor.set(index, pageOf4(on || figma.currentPage));
        continue;
      }
      const m = matchByName(op.page, figma.root.children, (p) => p.name, (p) => [p.id]);
      if (m.kind === "one") {
        pageFor.set(index, pageOf4(m.item));
        continue;
      }
      if (m.kind === "many") {
        bad("page '" + op.page + "' matches " + m.matches.length + " pages \u2014 pass one's id: " + m.matches.slice(0, 3).map(label3).join(", "));
        continue;
      }
      const planned = newPages.get(op.page);
      if (planned) {
        pageFor.set(index, planned);
        continue;
      }
      const over = overPages.get(op.page);
      if (over !== void 0) {
        if (over !== index) bad("page '" + op.page + "' matches no page in this file, and the batch already makes the most pages one batch may (" + MAX_NEW_PAGES + "); send the ops for it in another batch");
        continue;
      }
      if (idLike(op.page)) {
        bad("page '" + op.page + "' matches no page in this file; " + await pageIdIs(op.page));
        continue;
      }
      const make = newPages.size >= MAX_NEW_PAGES ? "; the batch already makes the most pages one batch may (" + MAX_NEW_PAGES + "): to make it, send it with `createPage: true` in another batch" : "; to make it, add `createPage: true`";
      bad("page '" + op.page + "' matches no page in this file" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "") + make);
    }
    for (const d of pages.values()) {
      if (!d.node || !inDocument(d.node)) continue;
      try {
        await d.node.loadAsync();
      } catch (e) {
        if (inDocument(d.node)) throw e;
      }
    }
    for (const [index, page] of pageFor) {
      if (!page.node || inDocument(page.node)) continue;
      problems.push({ index, op: "createTree", message: noNode(page.node.id, "page") });
      pageFor.delete(index);
    }
    const sectionsOn = /* @__PURE__ */ new Map();
    const sectionsOf = (p) => {
      let list = sectionsOn.get(p);
      if (!list) {
        list = p.node ? p.node.findAllWithCriteria({ types: ["SECTION"] }) : [];
        sectionsOn.set(p, list);
      }
      return list;
    };
    const existing = /* @__PURE__ */ new Map();
    const sectionOf = (s, page) => {
      let d = existing.get(s);
      if (!d) {
        d = { name: s.name, node: s, make: false, page };
        existing.set(s, d);
      }
      return d;
    };
    const newSections = /* @__PURE__ */ new Map();
    const overSections = /* @__PURE__ */ new Map();
    let madeSections = 0, overCount = 0;
    for (const [index, op] of trees) {
      const page = pageFor.get(index);
      if (!page || op.createSection !== true || op.section === void 0) continue;
      const planned = newSections.get(page) || /* @__PURE__ */ new Map();
      const over = overSections.get(page) || /* @__PURE__ */ new Map();
      if (planned.has(op.section) || over.has(op.section)) continue;
      if (matchByName(op.section, sectionsOf(page), (s) => s.name, (s) => [s.id]).kind !== "none") continue;
      if (madeSections >= MAX_NEW_SECTIONS) {
        over.set(op.section, index);
        overSections.set(page, over);
        overCount++;
        problems.push({ index, op: op.op, message: "the batch makes " + (madeSections + overCount) + " sections; one batch makes at most " + MAX_NEW_SECTIONS + " (send the rest in another)" });
        continue;
      }
      planned.set(op.section, { name: op.section, node: null, make: true, page });
      newSections.set(page, planned);
      madeSections++;
    }
    for (const [index, op] of trees) {
      const page = pageFor.get(index);
      if (!page) continue;
      if (op.section === void 0) {
        dests.set(index, { page, section: null });
        continue;
      }
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const m = matchByName(op.section, sectionsOf(page), (s) => s.name, (s) => [s.id]);
      if (m.kind === "one") {
        dests.set(index, { page, section: sectionOf(m.item, page) });
        continue;
      }
      if (m.kind === "many") {
        bad("section '" + op.section + "' matches " + m.matches.length + " sections on " + pageWords(page) + " \u2014 pass one's id: " + m.matches.slice(0, 3).map(label3).join(", "));
        continue;
      }
      const planned = newSections.get(page);
      const made2 = planned ? planned.get(op.section) : void 0;
      if (made2) {
        dests.set(index, { page, section: made2 });
        continue;
      }
      const miss = "section '" + op.section + "' matches no section on " + pageWords(page);
      const pastLimit = overSections.get(page);
      const over = pastLimit ? pastLimit.get(op.section) : void 0;
      if (over !== void 0) {
        if (over !== index) bad(miss + ", and the batch already makes the most sections one batch may (" + MAX_NEW_SECTIONS + "); send the ops for it in another batch");
        continue;
      }
      if (nodeIdLike(op.section)) {
        bad(miss + "; " + await idIs(op.section));
        continue;
      }
      if (idLike(op.section)) {
        bad(miss + "; " + await linkIdIs(op.section, page, op.page !== void 0));
        continue;
      }
      const make = madeSections >= MAX_NEW_SECTIONS ? "; the batch already makes the most sections one batch may (" + MAX_NEW_SECTIONS + "): to make it, send it with `createSection: true` in another batch" : "; to make it, add `createSection: true`";
      bad(miss + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "") + make);
    }
    return { dests, problems };
  }
  async function pageIdIs(ref2) {
    const colon = ref2.replace(/-/g, ":");
    const looks = colon === ref2 ? "it looks like a node id" : "it looks like a node id as a link writes it";
    let n = null;
    try {
      n = await nodeById(colon);
    } catch {
      n = null;
    }
    if (!n) return looks + ", and no layer of this file has " + (colon === ref2 ? "it" : "the id '" + colon + "'");
    if (n.type === "PAGE") return looks + ": page '" + n.name + "' is '" + colon + "' \u2014 send `page: '" + colon + "'`";
    return looks + ": '" + colon + "' is the id of '" + n.name + "' (" + n.type + "), not of a page";
  }
  async function idIs(ref2) {
    let n = null;
    try {
      n = await nodeById(ref2);
    } catch {
      n = null;
    }
    if (!n) return "it looks like a node id, and no layer of this file has it";
    if (n.type !== "SECTION") return "it is the id of '" + n.name + "' (" + n.type + "), not of a section";
    const on = pageHolding(n);
    return "it is the id of section '" + n.name + "'" + (on ? " on page '" + on.name + "'" : "") + " \u2014 leave `page` out, or name that page";
  }
  async function linkIdIs(ref2, page, pageNamed) {
    const colon = ref2.replace(/-/g, ":");
    if (colon === ref2) return idIs(ref2);
    const looks = "it looks like a node id as a link writes it";
    let n = null;
    try {
      n = await nodeById(colon);
    } catch {
      n = null;
    }
    if (!n) return looks + ", and no layer of this file has the id '" + colon + "'";
    if (n.type !== "SECTION") return looks + ": '" + colon + "' is the id of '" + n.name + "' (" + n.type + "), not of a section";
    const on = pageHolding(n);
    const away = pageNamed && on && on !== page.node ? on : null;
    return looks + ": section '" + n.name + "' is '" + colon + "' \u2014 send `section: '" + colon + "'`" + (away ? " and leave `page` out, or name page '" + away.name + "'" : "");
  }
  async function sectionById(ref2) {
    if (!nodeIdLike(ref2)) return null;
    let n = null;
    try {
      n = await nodeById(ref2);
    } catch {
      n = null;
    }
    return n && n.type === "SECTION" ? n : null;
  }
  function occupied(c) {
    const b = "absoluteBoundingBox" in c ? c.absoluteBoundingBox : null;
    const p = c.parent;
    const origin = !p ? null : p.type === "PAGE" ? { x: 0, y: 0 } : "absoluteBoundingBox" in p ? p.absoluteBoundingBox : null;
    return b && origin ? { x: b.x - origin.x, y: b.y - origin.y, width: b.width, height: b.height } : { x: c.x, y: c.y, width: c.width, height: c.height };
  }
  var overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  function footprint(w, h, turned) {
    const t = turned && "relativeTransform" in turned ? turned.relativeTransform : null;
    if (!Array.isArray(t)) return { dx: 0, dy: 0, width: w, height: h };
    const [[a, c], [b, d]] = t;
    const xs = [0, a * w, c * h, a * w + c * h];
    const ys = [0, b * w, d * h, b * w + d * h];
    const hundredth = (v) => Math.round(v * 100) / 100;
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    return { dx: hundredth(x0), dy: hundredth(y0), width: hundredth(Math.max(...xs) - x0), height: hundredth(Math.max(...ys) - y0) };
  }
  var wanted = (spec, fp) => ({ x: spec.x !== void 0 ? spec.x + fp.dx : void 0, y: spec.y !== void 0 ? spec.y + fp.dy : void 0 });
  function wholePixels(v) {
    const near6 = Math.round(v);
    return near6 === v ? [v] : [near6, near6 > v ? Math.floor(v) : Math.ceil(v), v];
  }
  function anchored(spec, box, fp, held2, floor = -Infinity) {
    const clear = (vs, d, at3) => vs.filter((v) => v + d >= Math.min(floor, at3) - 1e-6);
    const xs = spec.x !== void 0 ? [spec.x] : clear(wholePixels(box.x - fp.dx), fp.dx, box.x);
    const ys = spec.y !== void 0 ? [spec.y] : clear(wholePixels(box.y - fp.dy), fp.dy, box.y);
    for (const x of xs) {
      for (const y of ys) {
        const covers = { x: x + fp.dx, y: y + fp.dy, width: fp.width, height: fp.height };
        if (!held2.some((b) => overlaps(covers, b))) return { x, y };
      }
    }
    const first2 = (vs, none) => vs.length && vs[0] !== void 0 ? vs[0] : none;
    return { x: first2(xs, Math.round(box.x - fp.dx)), y: first2(ys, Math.round(box.y - fp.dy)) };
  }
  function besideHeld(held2, at3, w, h, pad, floor = -Infinity) {
    if (!held2.length) return { x: at3.x !== void 0 ? at3.x : pad, y: at3.y !== void 0 ? at3.y : pad };
    const top = Math.max(floor, Math.min(...held2.map((b) => b.y)));
    if (at3.x === void 0) return { x: Math.max(floor, Math.max(...held2.map((b) => b.x + b.width)) + PLACE_GAP), y: at3.y !== void 0 ? at3.y : top };
    const x = at3.x;
    if (at3.y !== void 0) return { x, y: at3.y };
    if (!held2.some((b) => overlaps({ x, y: top, width: w, height: h }, b))) return { x, y: top };
    const column = held2.filter((b) => b.x < x + w && x < b.x + b.width);
    return { x, y: Math.max(floor, Math.max(...column.map((b) => b.y + b.height)) + PLACE_GAP) };
  }
  function grownBox(box, needW, needH) {
    const w = Math.max(box.width, Math.ceil(needW));
    const h = Math.max(box.height, Math.ceil(needH));
    return w === box.width && h === box.height ? null : { x: box.x, y: box.y, width: w, height: h };
  }
  function stickingOut(name, section, start) {
    const left = start.x < 0, top = start.y < 0;
    if (!left && !top) return null;
    const edges = left && top ? "left and top edges" : left ? "left edge" : "top edge";
    return "'" + name + "' sticks out past the " + edges + " of section '" + section + "': what it covers starts at " + start.x + ", " + start.y + " in it, and a section grows only right and down to hold its frames";
  }
  var Canvas = class {
    constructor(skip = "") {
      this.holders = /* @__PURE__ */ new Map();
      // What the other ops of a batch change on the canvas, so the review plans a later op beside it (the write reads the
      // file each time, as the ops before it left it). A node's x/y are its parent's own: Figma keeps them when it moves.
      /** Where layer `n` is on this canvas: the holder a plan moved it to (null: into neither a page nor a section), else
       *  its parent's in the file (null when that is neither). */
      this.moved = /* @__PURE__ */ new Map();
      /** Each layer's x/y and size as the plan last set them (reshape), by id. */
      this.shaped = /* @__PURE__ */ new Map();
      this.skip = skip;
    }
    /** The holder of a page or section of the file. */
    of(n) {
      let h = this.holders.get(n);
      if (h) return h;
      h = { node: n, section: n.type === "SECTION", name: n.name, box: n.type === "SECTION" ? occupied(n) : { x: 0, y: 0, width: 0, height: 0 }, parent: null, items: null };
      this.holders.set(n, h);
      const p = n.type === "SECTION" ? n.parent : null;
      if (p && (p.type === "PAGE" || p.type === "SECTION")) h.parent = this.of(p);
      return h;
    }
    /** What `h` holds: its node's children but `skip`, read once (a section by its holder's box, so its growth shows). */
    itemsOf(h) {
      if (h.items) return h.items;
      const items = [];
      if (h.node) {
        for (const c of h.node.children) if (c.id !== this.skip) items.push({ id: c.id, name: c.name, box: c.type === "SECTION" ? this.of(c).box : occupied(c) });
      }
      h.items = items;
      return items;
    }
    /** Where `dest` lands: its section, else its page; a section still to make is put where makeDest will make it, and
     *  holds nothing. Null on a page still to make. */
    holderFor(dest) {
      const page = dest.page.node;
      if (!page) return null;
      const s = dest.section;
      if (!s) return this.of(page);
      if (s.node) return this.of(s.node);
      const planned = this.holders.get(s);
      if (planned) return planned;
      const on = this.of(page);
      const at3 = this.sectionAt(page);
      const h = { node: null, section: true, name: s.name, box: { x: at3.x, y: at3.y, width: NEW_SECTION, height: NEW_SECTION }, parent: on, items: [] };
      this.holders.set(s, h);
      this.itemsOf(on).push({ id: "", name: s.name, box: h.box });
      return h;
    }
    /** Where a section the batch makes goes on `page`: beside what the page holds, as a new frame does (it is made
     *  NEW_SECTION a side and grows to hold the frames placed in it). */
    sectionAt(page) {
      return this.onPage(this.of(page), {}, footprint(NEW_SECTION, NEW_SECTION));
    }
    /** Where a top-level node covering `fp` lands on a page (its x/y): the spec's own x/y, the rest so what it covers is
     *  beside what is on the page (besideHeld). */
    onPage(h, spec, fp) {
      if (spec.x !== void 0 && spec.y !== void 0) return { x: spec.x, y: spec.y };
      const held2 = this.itemsOf(h).map((i) => i.box);
      return anchored(spec, besideHeld(held2, wanted(spec, fp), fp.width, fp.height, 0), fp, held2);
    }
    /** Where a node covering `fp` lands in a section (its x/y, in the section's coordinates), by the spec's x/y and what
     *  the section holds: with neither, beside what it holds, or on a new row below when that would run the section into
     *  a neighbour; with one, as besideHeld says. What it covers starts at the section's margin at least, on each side the
     *  spec does not give (a row starts at the leftmost layer's edge, or at the margin when that is further left). */
    inSection(h, spec, fp) {
      if (spec.x !== void 0 && spec.y !== void 0) return { x: spec.x, y: spec.y };
      const held2 = this.itemsOf(h).map((i) => i.box);
      const w = fp.width, ht = fp.height;
      if (!held2.length || spec.x !== void 0 || spec.y !== void 0) return anchored(spec, besideHeld(held2, wanted(spec, fp), w, ht, SECTION_PAD, SECTION_PAD), fp, held2, SECTION_PAD);
      const beside2 = besideHeld(held2, {}, w, ht, SECTION_PAD, SECTION_PAD);
      if (!this.runsInto(h, beside2, w, ht)) return anchored(spec, beside2, fp, held2, SECTION_PAD);
      const below2 = { x: Math.max(SECTION_PAD, Math.min(...held2.map((b) => b.x))), y: Math.max(SECTION_PAD, Math.max(...held2.map((b) => b.y + b.height)) + PLACE_GAP) };
      return anchored(spec, this.runsInto(h, below2, w, ht) ? beside2 : below2, fp, held2, SECTION_PAD);
    }
    /** Whether section `h`, grown to hold a box of `w`×`ht` at `at`, would run into one of its neighbours. */
    runsInto(h, at3, w, ht) {
      const grown = grownBox(h.box, at3.x + w + SECTION_PAD, at3.y + ht + SECTION_PAD);
      return !!grown && this.neighbourHit(h, grown) !== null;
    }
    /** The first of section `h`'s neighbours (what its holder holds besides it) that `box` runs into and its own box did
     *  not. */
    neighbourHit(h, box) {
      if (!h.parent) return null;
      for (const c of this.itemsOf(h.parent)) if (c.box !== h.box && overlaps(box, c.box) && !overlaps(h.box, c.box)) return c;
      return null;
    }
    /** Where a node named `name`, covering `fp`, lands by `spec`'s x/y in what `dest` names (null on a page still to
     *  make), and what that does: in a section, the section and each one around it grow to hold it with their margin
     *  (innermost first); one that then runs into a neighbour, and what it covers starting past the section's left or top
     *  edge, are warnings. Nothing changes (but a section still to make, put on the canvas where makeDest will make it). */
    place(dest, spec, fp, name) {
      const h = this.holderFor(dest);
      if (!h) return null;
      const at3 = h.section ? this.inSection(h, spec, fp) : this.onPage(h, spec, fp);
      const placed = { holder: h, x: at3.x, y: at3.y, fp, name, grows: [], warnings: [] };
      if (!h.section) return placed;
      const out = stickingOut(name, h.name, { x: at3.x + fp.dx, y: at3.y + fp.dy });
      if (out) placed.warnings.push(out);
      let right = at3.x + fp.dx + fp.width;
      let bottom = at3.y + fp.dy + fp.height;
      for (let s = h; s && s.section; s = s.parent) {
        const box = grownBox(s.box, right + SECTION_PAD, bottom + SECTION_PAD);
        if (box) {
          const hit = this.neighbourHit(s, box);
          placed.grows.push({ holder: s, width: box.width, height: box.height });
          if (hit) placed.warnings.push("section '" + s.name + "' grew to " + box.width + "\xD7" + box.height + " to hold '" + name + "' and now overlaps '" + hit.name + "'");
        }
        const b = box || s.box;
        right = b.x + b.width;
        bottom = b.y + b.height;
      }
      return placed;
    }
    /** Put a placed node on the canvas, and grow the sections it grows: what the next op is placed beside. */
    commit(p) {
      this.itemsOf(p.holder).push({ id: "", name: p.name, box: { x: p.x + p.fp.dx, y: p.y + p.fp.dy, width: p.fp.width, height: p.fp.height } });
      for (const g of p.grows) {
        g.holder.box.width = g.width;
        g.holder.box.height = g.height;
      }
    }
    holderOfNode(n) {
      if (this.moved.has(n.id)) return this.moved.get(n.id) || null;
      const p = n.parent;
      return p && (p.type === "PAGE" || p.type === "SECTION") ? this.of(p) : null;
    }
    /** What `n` covers at `x`, `y` in its holder, `w`×`h` turned as it is (a section: its holder's box, at x/y). */
    itemFor(n, x, y, w, h) {
      if (n.type === "SECTION") {
        const b = this.of(n).box;
        b.x = x;
        b.y = y;
        b.width = w;
        b.height = h;
        return { id: n.id, name: n.name, box: b };
      }
      const fp = footprint(w, h, n);
      return { id: n.id, name: n.name, box: { x: x + fp.dx, y: y + fp.dy, width: fp.width, height: fp.height } };
    }
    /** Layer `n`'s x/y and size on this canvas: as an earlier op of the plan set them (reshape), else the file's — so a
     *  later op that sets only one side (a patch's `box: {h}`) keeps the other as the earlier op left it. */
    geometry(n) {
      return this.shaped.get(n.id) || { x: n.x, y: n.y, w: n.width, h: n.height };
    }
    /** Layer `n` of the file (a keyed re-send's root, a patched layer) now at `x`, `y` in its holder and `w`×`h`; nothing
     *  more when it is in neither a page nor a section (what it is in keeps its box). */
    reshape(n, x, y, w, h) {
      this.shaped.set(n.id, { x, y, w, h });
      const holder2 = this.holderOfNode(n);
      if (!holder2) return;
      const items = this.itemsOf(holder2);
      const i = items.findIndex((it) => it.id === n.id);
      if (i >= 0) items[i] = this.itemFor(n, x, y, w, h);
    }
    /** Layer `n` of the file moved into `to` (at its own x/y and size, which a move keeps): off the page or section it was
     *  in, onto `to` when that is a page or section. */
    move(n, to) {
      const from = this.holderOfNode(n);
      let item = null;
      if (from) {
        const items = this.itemsOf(from);
        const i = items.findIndex((it) => it.id === n.id);
        if (i >= 0) item = items.splice(i, 1)[0] || null;
      }
      const into = to.type === "PAGE" || to.type === "SECTION" ? this.of(to) : null;
      this.moved.set(n.id, into);
      if (n.type === "SECTION") this.of(n).parent = into;
      if (!into) return;
      const g = this.geometry(n);
      this.itemsOf(into).push(item ? { id: n.id, name: n.name, box: item.box } : this.itemFor(n, g.x, g.y, g.w, g.h));
    }
    /** A layer the batch makes in `parent` (a legacy createFrame), covering `box` there; nothing unless `parent` is a page
     *  or a section. */
    add(parent, name, box) {
      if (parent.type === "PAGE" || parent.type === "SECTION") this.itemsOf(this.of(parent)).push({ id: "", name, box });
    }
    /** Where the origin of `h` (a page or section) is on its page. */
    originOf(h) {
      let x = 0, y = 0;
      for (let s = h; s && s.section; s = s.parent) {
        x += s.box.x;
        y += s.box.y;
      }
      return { x, y };
    }
  };
  function land(root, dest, spec) {
    const page = dest.page.node;
    if (!page) throw new Error("the page '" + dest.page.name + "' was not made before the batch built on it");
    const section = dest.section ? dest.section.node : null;
    if (dest.section && !section) throw new Error("the section '" + dest.section.name + "' was not made before the batch built in it");
    const placed = new Canvas(root.id).place(dest, spec, footprint(root.width, root.height, root), root.name);
    if (!placed) throw new Error("the page '" + dest.page.name + "' was not made before the batch built on it");
    (section || page).appendChild(root);
    root.x = placed.x;
    root.y = placed.y;
    const grown = [];
    const undo = (pass = newRestorePass()) => {
      const kept = [];
      for (const g of grown.slice().reverse()) {
        if (g.s.removed) continue;
        const held2 = pass.kept.get(g.s) || /* @__PURE__ */ new Set();
        const heldW = held2.has("width"), heldH = held2.has("height");
        const keepW = g.toW !== g.w && !heldW && !near4(g.s.width, g.toW), keepH = g.toH !== g.h && !heldH && !near4(g.s.height, g.toH);
        const w = keepW || heldW || g.toW === g.w ? g.s.width : g.w, h = keepH || heldH || g.toH === g.h ? g.s.height : g.h;
        if (!near4(w, g.s.width) || !near4(h, g.s.height)) g.s.resizeWithoutConstraints(w, h);
        if (keepW) held2.add("width");
        if (keepH) held2.add("height");
        if (held2.size) pass.kept.set(g.s, held2);
        if (keepW || keepH) {
          kept.push("the section " + label3(g.s) + " was resized after this batch grew it to " + g.toW + "\xD7" + g.toH + ", so it keeps its " + (keepW && keepH ? "size, " + g.s.width + "\xD7" + g.s.height : keepW ? "width, " + g.s.width : "height, " + g.s.height));
        }
      }
      return kept;
    };
    try {
      for (const g of placed.grows) {
        const s = g.holder.node;
        if (!s || s.type !== "SECTION") continue;
        grown.push({ s, w: s.width, h: s.height, toW: g.width, toH: g.height });
        s.resizeWithoutConstraints(g.width, g.height);
      }
    } catch (e) {
      try {
        undo();
      } catch {
      }
      throw e;
    }
    const left = () => {
      const out = [];
      for (const g of grown) {
        if (g.s.removed) continue;
        const grewW = g.toW !== g.w, grewH = g.toH !== g.h;
        const sameW = grewW && near4(g.s.width, g.toW), sameH = grewH && near4(g.s.height, g.toH);
        if (!sameW && !sameH) continue;
        const whole3 = (sameW || !grewW) && (sameH || !grewH);
        out.push("the section " + label3(g.s) + " it grew to " + g.toW + "\xD7" + g.toH + " keeps " + (whole3 ? "that size" : sameW ? "the width it grew to, " + g.toW : "the height it grew to, " + g.toH));
      }
      return out;
    };
    return { undo, left, warnings: placed.warnings };
  }
  var near4 = (a, b) => Math.abs(a - b) < 5e-3;
  var NEW_SECTION = SECTION_PAD * 2;
  var NEW_FRAME = 100;
  function leftIn(n, ours) {
    for (const c of n.children) {
      if (c.removed) continue;
      if (!ours.has(c.id)) return c;
      const below2 = c.type !== "INSTANCE" && "children" in c ? leftIn(c, ours) : null;
      if (below2) return below2;
    }
    return null;
  }
  async function makeDest(dest, consent2, changes) {
    const out = {};
    const p = dest.page;
    if (!p.node) {
      consent2();
      const page = figma.createPage();
      p.node = page;
      const made2 = {
        applied: { pageCreated: page.id },
        kind: "created page",
        what: "the new page " + label3(page),
        on: page,
        made: true,
        async restore(allowed2, ours) {
          if (page.removed) return;
          const check = () => {
            if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
            const left = leftIn(page, ours);
            if (left) throw new Error("the page " + label3(page) + " holds " + label3(left) + ", which this batch did not make; it stays");
          };
          check();
          if (figma.currentPage === page) {
            const other = figma.root.children.filter((x) => x !== page)[0];
            if (other) await figma.setCurrentPageAsync(other);
            if (page.removed) return;
            check();
            if (figma.currentPage === page) throw new Error("the page " + label3(page) + " is open again in Figma; it stays");
          }
          page.remove();
        }
      };
      changes.push(made2);
      page.name = p.name;
      made2.what = "the new page " + label3(page);
      await page.loadAsync();
      consent2();
      out.page = page.id;
    }
    const s = dest.section;
    if (s && !s.node) {
      const page = p.node;
      consent2();
      const section = figma.createSection();
      s.node = section;
      const made2 = {
        applied: { sectionCreated: section.id },
        kind: "created section",
        what: "the new section " + label3(section),
        on: section,
        made: true,
        owns: [section],
        restore(_allowed, ours) {
          if (section.removed) return;
          const left = leftIn(section, ours);
          if (left) throw new Error("the section " + label3(section) + " holds " + label3(left) + ", which this batch did not make; it stays");
          section.remove();
        }
      };
      changes.push(made2);
      section.name = s.name;
      made2.what = "the new section " + label3(section);
      const at3 = new Canvas(section.id).sectionAt(page);
      page.appendChild(section);
      section.x = at3.x;
      section.y = at3.y;
      section.resizeWithoutConstraints(NEW_SECTION, NEW_SECTION);
      out.section = section.id;
    }
    return out;
  }
  function landing(canvas, dest, spec, source) {
    const p = dest.page;
    const pageText = p.make ? " on a new page '" + p.name + "'" : p.current ? "" : " on page '" + p.name + "'";
    const page = p.node;
    const s = dest.section;
    const size2 = builtSize(spec, NEW_FRAME);
    const fp = footprint(size2.w !== void 0 ? size2.w : source ? source.width : NEW_FRAME, size2.h !== void 0 ? size2.h : source ? source.height : NEW_FRAME, source);
    const placed = canvas.place(dest, spec, fp, spec.name || "");
    if (!page || !placed) return { lands: s ? "in a new section '" + s.name + "'" + pageText : pageText.slice(1), spot: null };
    canvas.commit(placed);
    const origin = canvas.originOf(placed.holder);
    const spot = { pageId: page.id, x: origin.x + placed.x, y: origin.y + placed.y };
    if (s) return { lands: "in " + (s.node ? "" : "a new ") + "section '" + s.name + "'" + pageText, spot };
    const beside2 = spec.x === void 0 && spec.y === void 0 && page.children.length > 0;
    return { lands: (beside2 ? "right of the existing frames" : "at " + placed.x + ", " + placed.y) + pageText, spot };
  }
  function pageHolding(n) {
    let p = n.parent;
    while (p && p.type !== "PAGE") p = p.parent;
    return p && p.type === "PAGE" ? p : null;
  }

  // src/tree.ts
  async function resolveTreeOps(ops, bound = /* @__PURE__ */ new Map()) {
    const targets = /* @__PURE__ */ new Map();
    const specs = /* @__PURE__ */ new Map();
    const cloneRefs = [];
    const cloneTargets = [];
    const problems = [];
    const loaded3 = /* @__PURE__ */ new Map();
    let available = null;
    const availableNames = () => {
      if (!available) available = figma.listAvailableFontsAsync().then((fs) => fs.map((f) => f.fontName.family + " " + f.fontName.style), () => []);
      return available;
    };
    const load = (family, weight) => {
      const key = family + "|" + weight;
      let p = loaded3.get(key);
      if (!p) {
        p = figma.loadFontAsync({ family, style: weight }).then(() => null, async () => {
          const near6 = nearestNames(family + " " + weight, await availableNames());
          return "font '" + family + " " + weight + "' is not available in this file" + (near6.length ? "; closest: " + quoteList(near6) : "");
        });
        loaded3.set(key, p);
      }
      return p;
    };
    const planned = /* @__PURE__ */ new Map();
    for (const [index, op] of ops.entries()) {
      const c = op.op === "createTree" ? componentRootOf(op.tree) : null;
      if (c && !planned.has(c.name)) planned.set(c.name, index);
    }
    setPlannedComponents(planned);
    const places = await resolveDests(ops);
    problems.push(...places.problems);
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createTree") continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const b = bound.get(index);
      const { problems: invalid, summary, expanded: spec, labels } = checkTree(b ? b.spec : op.tree);
      if (invalid.length || !spec) {
        bad("the tree spec did not pass its check");
        continue;
      }
      const dest = places.dests.get(index);
      const fontErrors = (await Promise.all(summary.fonts.map((f) => load(f.family, f.weight)))).filter((e) => e !== null);
      for (const e of fontErrors) bad(e);
      const axisErrors = fontErrors.length ? [] : variationProblems(spec, labels);
      for (const e of axisErrors) bad(e);
      specs.set(index, { spec, labels });
      const copies = copiesOf(spec, "tree", labels, []);
      const fontsLater = ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables");
      const clones = copies.length ? await resolveClones(copies, (f) => load(f.family, f.style), bad, fontsLater) : /* @__PURE__ */ new Map();
      for (const c of copies) cloneRefs.push(...cloneUses(index, c.s, c.path));
      for (const c of clones.values()) cloneTargets.push(c);
      if (!dest || fontErrors.length || axisErrors.length || clones.size !== copies.length) continue;
      const gone = destGone(dest);
      if (gone !== null) {
        bad(gone);
        continue;
      }
      targets.set(index, { spec, labels, clones, dest, summary, refs: noRefs(), landed: [], ...b ? { bind: bindCounts(b.outcome, summary.instances, summary.unbound) } : {} });
    }
    const r = await resolveRefs(treeUses(specs).concat(cloneRefs), (f) => load(f.family, f.style));
    problems.push(...r.problems);
    for (const t of targets.values()) t.refs = r.refs;
    for (const c of cloneTargets) {
      if (c.self) c.self.refs = r.refs;
      for (const e of c.edits) e.refs = r.refs;
    }
    return { targets, problems, imports: r.imports, importCount: r.importCount };
  }
  function textsOf(s, at3, labels, out) {
    const lab = labels.get(s);
    const path = lab !== void 0 ? lab : at3;
    if (nodeKind(s) === "TEXT") out.push({ s, path });
    (s.children || []).forEach((c, i) => textsOf(c, path + ".children[" + i + "]", labels, out));
    return out;
  }
  function variationProblems(spec, labels) {
    const out = [];
    const check = (vs, family, at3) => {
      const bad = axisProblem(vs, family, at3);
      if (bad !== null) out.push(bad);
    };
    for (const { s, path } of textsOf(spec, "tree", labels, [])) {
      const styled2 = s.styles && s.styles.text !== void 0;
      if (!styled2) check(s.font && s.font.variationSettings, fontOf(s.font).family, path);
      if (!styled2) (s.runs || []).forEach((r, i) => {
        if (r.textStyle === void 0 && r.font) check(r.font.variationSettings, runFontName(r.font, s.font).family, path + ".runs[" + i + "]");
      });
    }
    return out;
  }
  async function buildTree(t, consent2, changes) {
    const comp = componentRootOf(t.spec);
    if (comp) return buildComponent(t, comp.type, comp.name, consent2, changes);
    const made2 = newMade(t.refs, t.clones);
    const rootCopy = nodeKind(t.spec) === "CLONE" ? t.clones.get(t.spec) : void 0;
    let root;
    try {
      root = rootCopy ? copyOf(rootCopy, t.spec, made2) : figma.createFrame();
    } catch (e) {
      discard([], made2, START2, "created tree", changes);
      throw e;
    }
    const key = t.spec.key;
    const indexWas = key !== void 0 ? readIndex(key) : "";
    let shown4 = true;
    let landed = null;
    try {
      shown4 = rootCopy ? root.visible : t.spec.hidden !== true;
      root.visible = false;
      if (!rootCopy && root.type === "FRAME") applyFrame(root, t.spec, null, made2);
      await finish(made2, START2, holdingDest(t.dest, consent2));
      landed = land(root, t.dest, t.spec);
      t.landed.push(...landed.warnings);
      root.visible = shown4;
      if (key !== void 0) {
        stampAll(made2, key);
        writeIndex(key, root.id);
      }
      markCreated(root);
    } catch (e) {
      discard([[root, "the unfinished tree"]], made2, START2, "created tree", changes);
      if (landed) {
        try {
          landed.undo();
        } catch {
        }
      }
      throw e;
    }
    const grew = landed;
    const applied = { id: root.id, created: createdCount(made2) };
    if (key !== void 0) applied.key = key;
    if (made2.handles.size) applied.handles = handleRecord(made2.handles);
    if (t.summary.unbound) applied.unbound = t.summary.unbound;
    const owns = [root, ...madeNodes(made2)];
    return {
      applied,
      kind: "created tree",
      what: "the tree '" + root.name + "' (" + root.id + ")",
      on: root,
      made: true,
      owns,
      // Deleted with no put-back run for it ("Allow edits" off): the sections it grew may still be the size it gave them.
      leaves: () => leftOf(grew),
      // Every node the build made, not only the root: a layer the designer moved out of the tree since is the batch's too.
      // Run even when the root is gone (write-batch.ts restoreChanges): the key's earlier result goes back in the index.
      // One of them holding a layer the batch did not make (the designer's, moved into it): all of it stays (node-lookup.ts
      // takeBack throws first). One another op of the batch made is the batch's: it goes with it (`ours`).
      restore(_allowed, ours, pass) {
        takeBack(owns, ours);
        if (key !== void 0 && readIndex(key) === root.id) writeIndex(key, indexWas);
        const kept = grew ? grew.undo(pass) : [];
        return kept.length ? kept.join("; ") : void 0;
      }
    };
  }
  function leftOf(grew) {
    const left = grew ? grew.left() : [];
    return left.length ? left.join("; ") : null;
  }
  async function buildComponent(t, type, name, consent2, changes) {
    const made2 = newMade(t.refs, t.clones);
    const key = componentKey(name);
    const parts = [];
    let root = null;
    let landed = null;
    try {
      if (type === "COMPONENT") {
        const c = figma.createComponent();
        parts.push(c);
        root = c;
        c.visible = false;
        applyFrame(c, t.spec, null, made2);
      } else {
        const variants = [];
        for (const v of t.spec.children || []) {
          const c = figma.createComponent();
          parts.push(c);
          c.visible = false;
          applyFrame(c, v, null, made2);
          variants.push([c, v]);
        }
        const set = figma.combineAsVariants(variants.map(([c]) => c), figma.currentPage);
        parts.push(set);
        root = set;
        set.visible = false;
        applyFrame(set, t.spec, null, made2, false);
        for (const [c, v] of variants) {
          c.visible = v.hidden !== true;
          place(c, v, set);
          sizing(c, v);
        }
        arrangeVariants(set, t.spec, null);
      }
      await finish(made2, START2, holdingDest(t.dest, consent2));
      const keys = addDefs(root, fileDefs(t.spec, t.refs));
      wireAll(made2.pairs, keys);
      landed = land(root, t.dest, t.spec);
      t.landed.push(...landed.warnings);
      root.visible = t.spec.hidden !== true;
      stampAll(made2, key);
      markCreated(root);
      const applied = { id: root.id, component: name, created: createdCount(made2) };
      if (type === "COMPONENT_SET" && applied.created) applied.created.variants = (t.spec.children || []).length;
      if (keys.size) applied.props = propRecord(keys);
      if (made2.handles.size) applied.handles = handleRecord(made2.handles);
      if (t.summary.unbound) applied.unbound = t.summary.unbound;
      const owns = [root, ...madeNodes(made2)];
      const grew = landed;
      return {
        applied,
        kind: "created component",
        what: "the component '" + name + "' (" + root.id + ")",
        on: root,
        made: true,
        owns,
        leaves: () => leftOf(grew),
        restore(_allowed, ours, pass) {
          takeBack(owns, ours);
          const kept = grew.undo(pass);
          return kept.length ? kept.join("; ") : void 0;
        }
      };
    } catch (e) {
      discard(parts.slice().reverse().map((p) => [p, p === root ? "the unfinished component" : "the unfinished variant"]), made2, START2, "created component", changes);
      if (landed) {
        try {
          landed.undo();
        } catch {
        }
      }
      throw e;
    }
  }
  function discard(nodes, made2, from, kind, changes) {
    const stayed = [];
    const rest = made2.strays.slice(from.strays).map((c) => [c, "the unfinished copy"]).concat(madeNodes(made2, from).map((c) => [c, "the unfinished layer"]));
    const all = nodes.concat(rest);
    const everyNode = all.map(([n]) => n);
    for (const c of made2.strays.slice(from.strays)) if (!removedWith(c)) copiedLayers(c, everyNode);
    const own4 = editsAllowedNow() ? batchMade(changes) : /* @__PURE__ */ new Set();
    for (const n of everyNode) own4.add(n.id);
    for (const [n, what] of all) {
      if (inDocument(n) && stayed.some((s) => below(n, s))) continue;
      try {
        takeBack([n], own4);
      } catch {
      }
      if (!inDocument(n)) continue;
      stayed.push(n);
      const owns = everyNode.filter((m) => !removedWith(m) && below(m, n));
      changes.push({ applied: { id: n.id }, kind, what: what + " '" + n.name + "' (" + n.id + ")", on: n, made: true, owns, restore(_allowed, ours) {
        takeBack([n], ours);
      } });
    }
  }
  function madeNodes(made2, from = START2) {
    return made2.pairs.slice(from.pairs).map(([n]) => n).concat(made2.layers.slice(from.layers));
  }
  function below(n, of) {
    for (let p = n; p; p = p.parent) if (p === of) return true;
    return false;
  }
  function createdCount(made2) {
    const out = { frames: made2.frames, texts: made2.texts };
    if (made2.instances) out.instances = made2.instances;
    if (made2.svgs) out.svgs = made2.svgs;
    if (made2.clones) out.clones = made2.clones;
    return out;
  }
  function newMade(refs2, clones) {
    return { frames: 0, texts: 0, instances: 0, svgs: 0, clones: 0, handles: /* @__PURE__ */ new Map(), refs: refs2, copies: clones, styled: [], painted: [], effected: [], rich: [], patches: [], pairs: [], layers: [], strays: [] };
  }
  var START2 = { styled: 0, painted: 0, effected: 0, rich: 0, patches: 0, pairs: 0, layers: 0, strays: 0 };
  var madeFrom = (made2) => ({ styled: made2.styled.length, painted: made2.painted.length, effected: made2.effected.length, rich: made2.rich.length, patches: made2.patches.length, pairs: made2.pairs.length, layers: made2.layers.length, strays: made2.strays.length });
  function checkMade(made2, from = START2) {
    for (const [n] of made2.pairs.slice(from.pairs)) stillInDocument(n);
    for (const p of made2.patches.slice(from.patches)) stillInDocument(p.node);
  }
  async function finish(made2, from, consent2) {
    for (const [text, style] of made2.styled.slice(from.styled)) {
      stillInDocument(text);
      await text.setTextStyleIdAsync(style.id);
      consent2();
    }
    for (const [n, k, style] of made2.painted.slice(from.painted)) {
      stillInDocument(n);
      if (k === "fill") await n.setFillStyleIdAsync(style.id);
      else await n.setStrokeStyleIdAsync(style.id);
      consent2();
    }
    for (const [n, effects, style] of made2.effected.slice(from.effected)) {
      stillInDocument(n);
      if (effects) n.effects = effects.map((e) => boundEffect(e, made2.refs.variables));
      if (style) {
        await n.setEffectStyleIdAsync(style.id);
        consent2();
      }
    }
    for (const [text, spec, style] of made2.rich.slice(from.rich)) {
      const runs = runsOf(spec);
      if (!runs) continue;
      const held2 = holding(text, consent2);
      held2();
      await applyRuns(text, runs, spec.font, style, runDeps(made2.refs, held2));
    }
    for (const p of made2.patches.slice(from.patches)) {
      await patchCopy(p.target, p.node, consent2);
      consent2();
    }
    checkMade(made2, from);
  }
  function stampAll(made2, key, from = 0) {
    const ours = idsOf2(madeNodes(made2));
    for (const [n, s] of made2.pairs.slice(from)) {
      stampNode(n, key, s);
      if (nodeKind(s) === "CLONE" || nodeKind(s) === "SVG") restamp(n, key, true, ours);
    }
  }
  function copyOf(r, s, made2) {
    const copy2 = makeCopy(r, made2.patches, made2.strays);
    made2.clones++;
    made2.pairs.push([copy2, s]);
    copiedLayers(copy2, made2.layers);
    if (s.handle) made2.handles.set(s.handle, copy2.id);
    return copy2;
  }
  function applyClone(s, parent, made2) {
    const r = made2.copies.get(s);
    if (!r) throw new Error("the copy of '" + String(s.clone) + "' was not resolved before the batch ran");
    const copy2 = copyOf(r, s, made2);
    try {
      parent.appendChild(copy2);
      place(copy2, s, parent);
    } catch (e) {
      try {
        copy2.remove();
      } catch {
      }
      if (copy2.parent !== parent && !copy2.removed) made2.strays.push(copy2);
      throw e;
    }
    return copy2;
  }
  async function buildSubtree(spec, parent, made2, consent2, changes) {
    stillInDocument(parent);
    const kind = nodeKind(spec);
    const from = madeFrom(made2);
    let node = null;
    try {
      if (kind === "TEXT") {
        const t = figma.createText();
        node = t;
        applyText(t, spec, parent, made2);
      } else if (kind === "INSTANCE") node = applyInstance(spec, parent, made2);
      else if (kind === "CLONE") node = applyClone(spec, parent, made2);
      else if (kind === "SVG") node = applySvg(spec, parent, made2);
      else if (spec.type === "COMPONENT") {
        const c = figma.createComponent();
        node = c;
        applyFrame(c, spec, parent, made2);
      } else {
        const f = figma.createFrame();
        node = f;
        applyFrame(f, spec, parent, made2);
      }
      await finish(made2, from, holding(parent, consent2));
    } catch (e) {
      const made0 = made2.pairs[from.pairs];
      const n = node || (made0 ? made0[0] : null);
      discard(n ? [[n, "the unfinished node"]] : [], made2, from, "created node", changes);
      throw e;
    }
    if (!node) throw new Error("the subtree '" + String(spec.name) + "' was not built");
    markCreated(node);
    return node;
  }
  function handleRecord(m) {
    const out = {};
    for (const [k, v] of m) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
    return out;
  }
  function treeGone(t) {
    const dest = destGone(t.dest);
    if (dest !== null) return dest;
    if (t.update && !inDocument(t.update.root)) return noNode(t.update.root.id);
    for (const c of t.clones.values()) {
      if (!inDocument(c.source)) return noNode(c.source.id);
      for (const e of c.edits) if (!inDocument(e.node)) return noNode(e.node.id);
    }
    return null;
  }
  var ALIGN_MAIN2 = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY", "space-around": "SPACE_AROUND" };
  var ALIGN_CROSS2 = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", baseline: "BASELINE" };
  var SIZING2 = { fill: "FILL", hug: "HUG" };
  function paints2(fills, names, made2) {
    if (fills) return fills.map((f) => f.type === "image" ? imagePaint(f) : bindPaint2(solid(f.color === void 0 ? "#000000" : f.color, f.opacity), f.tokens && f.tokens.color, made2));
    return nameList3(names).map((n) => bindPaint2(solid("#000000"), n, made2));
  }
  var nameList3 = (v) => v === void 0 ? [] : typeof v === "string" ? [v] : v;
  function bindPaint2(p, ref2, made2) {
    if (ref2 === void 0) return p;
    return figma.variables.setBoundVariableForPaint(p, "color", variable2(ref2, made2));
  }
  function variable2(ref2, made2) {
    const v = made2.refs.variables.get(ref2);
    if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
    return v;
  }
  function runDeps(refs2, still, loaded3 = true) {
    return {
      loaded: loaded3,
      textStyle: (ref2) => {
        const st = refs2.textStyles.get(ref2);
        if (!st) throw new Error("text style '" + ref2 + "' was not resolved before the batch ran");
        return st;
      },
      variable: (ref2) => {
        const v = refs2.variables.get(ref2);
        if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
        return v;
      },
      paint: (c) => solid(c),
      still
    };
  }
  function bindNumbers(n, s, made2) {
    const t = s.tokens;
    if (!t) return;
    for (const k of NUMBER_TOKEN_FIELDS) {
      const ref2 = t[k];
      if (ref2 !== void 0) n.setBoundVariable(k, variable2(ref2, made2));
    }
  }
  function solid(color, opacity) {
    const c = parseHexColor(color);
    if (!c) throw new Error("'" + color + "' is not a hex colour");
    const alpha = (c.a === void 0 ? 1 : c.a) * (opacity === void 0 ? 1 : opacity);
    return alpha < 1 ? { type: "SOLID", color: { r: c.r, g: c.g, b: c.b }, opacity: alpha } : { type: "SOLID", color: { r: c.r, g: c.g, b: c.b } };
  }
  function common(n, s, parent, made2) {
    if (s.name !== void 0) n.name = s.name;
    if (s.hidden && parent) n.visible = false;
    if (s.opacity !== void 0) n.opacity = s.opacity;
    const strokeNames = nameList3(s.tokens && s.tokens.strokes);
    if (s.strokes || strokeNames.length) {
      if (s.strokes && s.strokes.colors) setStrokes(n, s.strokes.colors.map((c, i) => bindPaint2(solid(c), strokeNames[i], made2)));
      else if (strokeNames.length) setStrokes(n, paints2(void 0, strokeNames, made2));
    }
    if (s.strokes) {
      if (s.strokes.weight !== void 0) n.strokeWeight = s.strokes.weight;
      const w = s.strokes.weights;
      if (w && (n.type === "FRAME" || n.type === "COMPONENT" || n.type === "COMPONENT_SET")) {
        if (w.top !== void 0) n.strokeTopWeight = w.top;
        if (w.right !== void 0) n.strokeRightWeight = w.right;
        if (w.bottom !== void 0) n.strokeBottomWeight = w.bottom;
        if (w.left !== void 0) n.strokeLeftWeight = w.left;
      }
      if (s.strokes.align) n.strokeAlign = s.strokes.align === "inside" ? "INSIDE" : s.strokes.align === "outside" ? "OUTSIDE" : "CENTER";
    }
    if (n.type !== "INSTANCE") for (const k of ["fill", "stroke"]) {
      const ref2 = s.styles && s.styles[k];
      if (ref2 === void 0) continue;
      const style = made2.refs.paintStyles.get(ref2);
      if (!style) throw new Error("paint style '" + ref2 + "' was not resolved before the batch ran");
      made2.painted.push([n, k, style]);
    }
    if (n.type !== "INSTANCE") {
      const ref2 = s.styles && s.styles.effect;
      const style = ref2 === void 0 ? null : made2.refs.effectStyles.get(ref2);
      if (ref2 !== void 0 && !style) throw new Error("effect style '" + ref2 + "' was not resolved before the batch ran");
      if (s.effects || style) made2.effected.push([n, s.effects || null, style || null]);
    }
    if (s.handle) made2.handles.set(s.handle, n.id);
    if (parent) place(n, s, parent);
  }
  function place(n, s, parent) {
    const inFlex = parent.layoutMode !== "NONE";
    if (inFlex && (s.absolute || s.grow !== void 0 || s.alignSelf)) {
      if (!("layoutPositioning" in n)) throw new Error("'" + n.name + "' (a " + n.type + ") cannot be placed in an auto-layout flow");
      if (s.absolute) n.layoutPositioning = "ABSOLUTE";
      if (s.grow !== void 0) n.layoutGrow = s.grow;
      if (s.alignSelf) n.layoutAlign = s.alignSelf === "min" ? "MIN" : s.alignSelf === "center" ? "CENTER" : s.alignSelf === "max" ? "MAX" : "STRETCH";
    }
    if (!inFlex || s.absolute) {
      if (s.x !== void 0) n.x = s.x;
      if (s.y !== void 0) n.y = s.y;
    }
  }
  function sizing(n, s) {
    const p = n.parent;
    const inFlex = !!p && "layoutMode" in p && p.layoutMode !== "NONE";
    if (s.widthMode && (s.widthMode !== "fill" || inFlex)) n.layoutSizingHorizontal = SIZING2[s.widthMode];
    if (s.heightMode && (s.heightMode !== "fill" || inFlex)) n.layoutSizingVertical = SIZING2[s.heightMode];
  }
  function applyFrame(f, s, parent, made2, withChildren = true) {
    if (f.type === "FRAME") made2.frames++;
    made2.pairs.push([f, s]);
    if (parent) parent.appendChild(f);
    setFills(f, paints2(s.fills, s.tokens && s.tokens.fills, made2));
    f.clipsContent = s.clip === true;
    if (typeof s.radius === "number") f.cornerRadius = s.radius;
    else if (s.radius) {
      if (s.radius.tl !== void 0) f.topLeftRadius = s.radius.tl;
      if (s.radius.tr !== void 0) f.topRightRadius = s.radius.tr;
      if (s.radius.br !== void 0) f.bottomRightRadius = s.radius.br;
      if (s.radius.bl !== void 0) f.bottomLeftRadius = s.radius.bl;
    }
    const l = s.layout;
    if (l && l.display === "flex") {
      f.layoutMode = l.flexDirection === "column" ? "VERTICAL" : "HORIZONTAL";
      if (l.gap !== void 0) f.itemSpacing = l.gap;
      const p = l.padding;
      if (p) {
        f.paddingTop = p[0] || 0;
        f.paddingRight = p[1] || 0;
        f.paddingBottom = p[2] || 0;
        f.paddingLeft = p[3] || 0;
      }
      if (l.justifyContent) f.primaryAxisAlignItems = ALIGN_MAIN2[l.justifyContent];
      if (l.alignItems) f.counterAxisAlignItems = ALIGN_CROSS2[l.alignItems];
      if (l.flexWrap) f.layoutWrap = "WRAP";
      const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
      if (l.flexWrap && track !== void 0) f.counterAxisSpacing = track;
      if (l.alignContent) f.counterAxisAlignContent = "SPACE_BETWEEN";
      if (l.reverseZ) f.itemReverseZIndex = true;
      if (s.strokesInLayout) f.strokesIncludedInLayout = true;
    }
    const { w, h } = givenSize(s);
    if (w !== void 0 && h !== void 0) f.resize(w, h);
    else if (w !== void 0 || h !== void 0) f.resize(w !== void 0 ? w : f.width, h !== void 0 ? h : f.height);
    if (l && l.display === "flex" || parent && parent.layoutMode !== "NONE") {
      f.layoutSizingHorizontal = "FIXED";
      f.layoutSizingVertical = "FIXED";
    }
    common(f, s, parent, made2);
    if (s.sizeLimits) {
      const m = s.sizeLimits;
      if (m.minWidth !== void 0) f.minWidth = m.minWidth;
      if (m.maxWidth !== void 0) f.maxWidth = m.maxWidth;
      if (m.minHeight !== void 0) f.minHeight = m.minHeight;
      if (m.maxHeight !== void 0) f.maxHeight = m.maxHeight;
    }
    for (const c of withChildren ? s.children || [] : []) {
      const kind = nodeKind(c);
      if (kind === "TEXT") applyText(figma.createText(), c, f, made2);
      else if (kind === "INSTANCE") applyInstance(c, f, made2);
      else if (kind === "CLONE") applyClone(c, f, made2);
      else if (kind === "SVG") applySvg(c, f, made2);
      else applyFrame(figma.createFrame(), c, f, made2);
    }
    sizing(f, s);
    bindNumbers(f, s, made2);
  }
  function applySvg(s, parent, made2) {
    if (typeof s.svg !== "string") throw new Error("the SVG of '" + String(s.svgFile !== void 0 ? s.svgFile : s.name) + "' was not read before the batch ran (an `svgFile` is read by the MCP server)");
    let f;
    try {
      f = figma.createNodeFromSvg(s.svg);
    } catch (e) {
      throw new Error("Figma could not draw the SVG" + (s.name !== void 0 ? " '" + s.name + "'" : "") + ": " + (e instanceof Error ? e.message : String(e)));
    }
    made2.svgs++;
    made2.pairs.push([f, s]);
    copiedLayers(f, made2.layers);
    parent.appendChild(f);
    const ref2 = s.tokens && s.tokens.color;
    if (s.color !== void 0 || ref2 !== void 0) recolour(f, s.color, ref2, made2);
    if (s.box || s.widthMode || s.heightMode) {
      for (const n of f.findAll(() => true)) if ("constraints" in n) n.constraints = { horizontal: "SCALE", vertical: "SCALE" };
      if (s.box) f.resize(s.box.w, s.box.h);
    }
    common(f, s, parent, made2);
    sizing(f, s);
    bindNumbers(f, s, made2);
    return f;
  }
  function recolour(f, color, ref2, made2) {
    const raw = solid(color === void 0 ? "#000000" : color);
    const alpha = raw.opacity === void 0 ? 1 : raw.opacity;
    const swap = (list) => list.map((p) => {
      if (p.type !== "SOLID") return p;
      const own4 = p.opacity === void 0 ? 1 : p.opacity;
      const next = { type: "SOLID", color: raw.color, opacity: own4 * alpha, visible: p.visible !== false, blendMode: p.blendMode === void 0 ? "NORMAL" : p.blendMode };
      return bindPaint2(next, ref2, made2);
    });
    for (const n of f.findAll(() => true)) {
      if (n.type === "TEXT") continue;
      if ("fills" in n && isList(n.fills) && n.fills.length) setFills(n, swap(n.fills));
      if ("strokes" in n && n.strokes.length) setStrokes(n, swap(n.strokes));
    }
  }
  function applyInstance(s, parent, made2) {
    const r = made2.refs.instances.get(s);
    if (!r) throw new Error("component '" + String(s.component) + "' was not resolved before the batch ran");
    if (!inDocument(r.main)) throw new Error(noNode(r.main.id, "component"));
    made2.instances++;
    const inst = r.main.createInstance();
    made2.pairs.push([inst, s]);
    parent.appendChild(inst);
    if (Object.keys(r.props).length) inst.setProperties(r.props);
    if (s.box) inst.resize(s.box.w, s.box.h);
    common(inst, s, parent, made2);
    sizing(inst, s);
    bindNumbers(inst, s, made2);
    return inst;
  }
  function applyText(t, s, parent, made2) {
    made2.texts++;
    made2.pairs.push([t, s]);
    parent.appendChild(t);
    const font = s.font || {};
    const styleRef = s.styles && s.styles.text;
    const style = styleRef !== void 0 ? made2.refs.textStyles.get(styleRef) : void 0;
    if (styleRef !== void 0 && !style) throw new Error("text style '" + styleRef + "' was not resolved before the batch ran");
    if (style) {
      t.fontName = style.fontName;
      made2.styled.push([t, style]);
    } else {
      const { family, weight } = fontOf(font);
      const vs = font.variationSettings;
      t.fontName = vs && Object.keys(vs).length ? { family, style: weight, variationSettings: vs } : { family, style: weight };
      if (font.size !== void 0) t.fontSize = font.size;
    }
    t.characters = textOf(s);
    const fillNames = s.tokens && s.tokens.fills;
    if (s.fills || fillNames !== void 0) setFills(t, paints2(s.fills, fillNames, made2));
    else if (font.color) t.fills = [solid(font.color)];
    if (font.align) t.textAlignHorizontal = font.align === "justified" ? "JUSTIFIED" : font.align === "center" ? "CENTER" : font.align === "right" ? "RIGHT" : "LEFT";
    if (font.valign) t.textAlignVertical = font.valign === "center" ? "CENTER" : "BOTTOM";
    if (!style) {
      if (font.lineHeight) t.lineHeight = LINE_HEIGHT(font.lineHeight);
      if (font.letterSpacing) t.letterSpacing = LETTER_SPACING(font.letterSpacing);
      if (font.case) t.textCase = TEXT_CASE(font.case);
      if (font.decoration) t.textDecoration = DECORATION(font.decoration);
    }
    if (s.box) t.resize(s.box.w, s.box.h);
    if (s.autoResize) t.textAutoResize = s.autoResize === "height" ? "HEIGHT" : s.autoResize === "truncate" ? "TRUNCATE" : "WIDTH_AND_HEIGHT";
    else if (s.box) t.textAutoResize = "NONE";
    if (s.truncate) t.textTruncation = "ENDING";
    if (s.maxLines !== void 0 && s.truncate) t.maxLines = s.maxLines;
    if (runsOf(s)) made2.rich.push([t, s, style || null]);
    common(t, s, parent, made2);
    sizing(t, s);
    bindNumbers(t, s, made2);
  }

  // src/structure.ts
  var DELETE_LAYER_LIMIT = 500;
  var label4 = (n) => "'" + n.name + "' (" + n.id + ")";
  var plural5 = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
  function instanceAround(n) {
    for (let p = n; p; p = p.parent) if (p.type === "INSTANCE") return p;
    return null;
  }
  function lockedAround(n) {
    for (let p = n; p && p.type !== "PAGE" && p.type !== "DOCUMENT"; p = p.parent) if ("locked" in p && p.locked) return p;
    return null;
  }
  function within(n, of) {
    for (let p = n; p; p = p.parent) if (p.id === of.id) return true;
    return false;
  }
  function nodeProblem(node, verb) {
    const inst = node.parent ? instanceAround(node.parent) : null;
    if (inst) return "node " + label4(node) + " is inside the instance " + label4(inst) + ": an instance's layers are its main component's and cannot be " + verb + " on their own (hide it with a patch `hidden: true`, or change the main component)";
    const lock = lockedAround(node);
    if (lock) return "node " + label4(node) + (lock === node ? " is locked" : " is inside the locked layer " + label4(lock)) + ": the designer locked it, so a write leaves it alone (unlock it in Figma first)";
    return null;
  }
  function deleteProblem(node) {
    return deleteProblemOver(node, layersTaken(node));
  }
  function deleteProblemOver(node, layers) {
    for (const n of layers) {
      if (n !== node && "locked" in n && n.locked) return "node " + label4(node) + " holds the locked layer " + label4(n) + "; a delete takes everything below a node, and a write leaves a locked layer alone (unlock it in Figma first)";
      if ((n.type === "COMPONENT" || n.type === "COMPONENT_SET") && !createdThisSession(n.id)) {
        const what = n.type === "COMPONENT_SET" ? "component set " : n.parent && n.parent.type === "COMPONENT_SET" ? "variant " : "main component ";
        return "node " + label4(node) + (n === node ? " is a " + what.trim() : " holds the " + what + label4(n)) + " this plugin session did not create; its instances would be left pointing at a deleted component, so a write does not delete one (delete it in Figma, where its instances show)";
      }
    }
    return null;
  }
  function removalProblem(node) {
    return nodeProblem(node, "deleted") || deleteProblem(node);
  }
  function placeProblem(node, parent, index) {
    const kind = moveProblem(node, parent);
    if (kind) return kind;
    if (within(parent, node)) return "parent " + label4(parent) + " is " + (parent.id === node.id ? "the node itself" : "inside the node") + "; a node cannot move into itself";
    const same3 = !!node.parent && node.parent.id === parent.id;
    const room = parent.children.length - (same3 ? 1 : 0);
    if (index !== void 0 && index > room) return "index " + index + " is past the end: " + label4(parent) + " would have " + room + " other child" + (room === 1 ? "" : "ren") + " (0 is first; leave `index` out for last)";
    return null;
  }
  function moveProblem(node, parent) {
    const own4 = nodeProblem(node, "moved");
    if (own4) return own4;
    const inst = instanceAround(parent);
    if (inst) return "parent " + label4(parent) + " is " + (inst === parent ? "an instance" : "inside the instance " + label4(inst)) + ", which cannot take new children";
    const lock = lockedAround(parent);
    if (lock) return "parent " + label4(parent) + (lock === parent ? " is locked" : " is inside the locked layer " + label4(lock)) + ": the designer locked it, so a write puts nothing into it (unlock it in Figma first)";
    const from = node.parent;
    const same3 = !!from && from.id === parent.id;
    if (from && from.type === "COMPONENT_SET" && !same3) return "node " + label4(node) + " is a variant of the set " + label4(from) + "; a variant moves only within its set (a set's variants come from its variant table: re-send the set's spec without it)";
    if (parent.type === "COMPONENT_SET" && !same3) return "parent " + label4(parent) + " is a component set; a set takes no layer from outside it (its variants come from its variant table)";
    if (node.type === "SECTION" && parent.type !== "PAGE" && parent.type !== "SECTION") return "node " + label4(node) + " is a section, which goes only onto a page or into another section; parent " + label4(parent) + " is a " + parent.type;
    return null;
  }
  var NO_MOVES = /* @__PURE__ */ new Map();
  function existingOfDeletes(deletes, moves = NO_MOVES) {
    const ids = /* @__PURE__ */ new Set();
    for (const t of deletes) for (const id of layersDeletedWith(t.node, moves)) if (!createdThisSession(id)) ids.add(id);
    return ids;
  }
  function componentHolding(n) {
    for (let p = n; p; p = p.parent) {
      if (p.type === "COMPONENT_SET") return null;
      if (p.type === "COMPONENT") return p;
      if (p.type === "PAGE" || p.type === "DOCUMENT") return null;
    }
    return null;
  }
  function mainsAmong(layers) {
    const all = layers.filter((n) => n.type === "COMPONENT" || n.type === "COMPONENT_SET");
    return all.filter((n) => !n.parent || n.parent.type !== "COMPONENT_SET" || all.indexOf(n.parent) < 0);
  }
  function mainRemovedWith(node) {
    return componentHolding(node.parent) || mainsAmong(layersTaken(node))[0] || null;
  }
  function movedComponents(t) {
    const out = [];
    for (const c of [componentHolding(t.node.parent), componentHolding(t.parent)]) if (c && out.indexOf(c) < 0) out.push(c);
    return out;
  }
  function nestedDeletes(list, deletes, moves) {
    const out = [];
    const sets = [...deletes].map(([i, t]) => [i, idsDeletedWith(t.node, moves)]);
    for (const [i, t] of deletes) {
      for (const [j, ids] of sets) {
        if (j <= i || !ids.has(t.node.id)) continue;
        out.push({ index: i, op: String(list[i] ? list[i].op : "delete"), message: "`nodeId` '" + t.node.id + "' is deleted with " + label4(t.node.parent || t.node) + " by ops[" + j + "] of this batch too; drop one of the two" });
        break;
      }
    }
    return out;
  }
  function existingDeleteCount(deletes, moves = NO_MOVES) {
    return existingOfDeletes(deletes, moves).size;
  }
  function overLimit(deletes, moves = NO_MOVES) {
    const n = existingOfDeletes(deletes, moves).size;
    return n > DELETE_LAYER_LIMIT ? "the batch's deletes take " + plural5(n, "layer") + " this plugin session did not create, over the " + DELETE_LAYER_LIMIT + " one batch may delete; delete fewer at a time, or in Figma" : null;
  }
  async function resolveStructureOps(ops, changesBefore2) {
    const moves = /* @__PURE__ */ new Map();
    const deletes = /* @__PURE__ */ new Map();
    const problems = [];
    const others = ops.some((o) => !leavesLayout(o));
    for (const [index, op] of ops.entries()) {
      if (op.op !== "move" && op.op !== "delete") continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const nd = op.nodeId ? await nodeById(op.nodeId) : null;
      if (!nd) {
        bad("no node with id '" + String(op.nodeId) + "' (invalid or removed)");
        continue;
      }
      if (nd.type === "DOCUMENT" || nd.type === "PAGE") {
        bad(label4(nd) + " is a " + nd.type + "; a write moves or deletes layers, never a page or the document");
        continue;
      }
      const node = nd;
      const pg = pageHolding(node);
      if (pg) await pg.loadAsync();
      if (goneFrom(node, bad)) continue;
      if (op.op === "delete") {
        const own5 = nodeProblem(node, "deleted");
        if (own5) {
          bad(own5);
          continue;
        }
        const self = node.type === "COMPONENT" || node.type === "COMPONENT_SET" ? deleteProblem(node) : null;
        if (self) {
          bad(self);
          continue;
        }
        const below2 = others ? null : deleteProblem(node);
        if (below2) {
          bad(below2);
          continue;
        }
        deletes.set(index, { node });
        continue;
      }
      const pd = op.parentId ? await nodeById(op.parentId) : null;
      if (!pd) {
        bad("no parent with id '" + String(op.parentId) + "' (invalid or removed)");
        continue;
      }
      if (pd.type === "DOCUMENT" || !("insertChild" in pd)) {
        bad("parent " + label4(pd) + " is a " + pd.type + ", which cannot have children");
        continue;
      }
      const into = pd.type === "PAGE" ? pd : pageHolding(pd);
      if (into) await into.loadAsync();
      if (goneFrom(node, bad) || goneFrom(pd, bad, "parent")) continue;
      const own4 = moveProblem(node, pd);
      if (own4) {
        bad(own4);
        continue;
      }
      if (!changesBefore2(index)) {
        const wrong = placeProblem(node, pd, op.index);
        if (wrong) {
          bad(wrong);
          continue;
        }
      }
      moves.set(index, { node, parent: pd, index: op.index });
    }
    if (others) {
      for (const [index, t] of deletes) {
        const wrong = deleteProblemOver(t.node, layerNodesDeletedWith(t.node, moves));
        if (wrong) {
          problems.push({ index, op: "delete", message: wrong });
          deletes.delete(index);
        }
      }
    }
    const first2 = [...deletes.keys()][0];
    const over = overLimit(deletes.values(), moves);
    if (over && first2 !== void 0) problems.push({ index: first2, op: "delete", message: over });
    return { moves, deletes, problems };
  }
  function checkDelete(t) {
    stillInDocument(t.node);
    const wrong = nodeProblem(t.node, "deleted") || deleteProblem(t.node);
    if (wrong) throw new Error(wrong);
  }
  function checkDeleteLimit(deletes) {
    const over = overLimit(deletes);
    if (over) throw new Error(over);
  }
  async function structureImpact(ops) {
    const out = [];
    const r = await resolveStructureOps(ops, (i) => changesBefore(ops, i));
    const problems = /* @__PURE__ */ new Map();
    const add = (p) => {
      const was = problems.get(p.index);
      problems.set(p.index, was !== void 0 ? was + "; " + p.message : p.message);
    };
    for (const p of r.problems) add(p);
    for (const p of nestedDeletes(ops, r.deletes, r.moves)) add(p);
    const gone = /* @__PURE__ */ new Map();
    for (const [i, t] of r.deletes) for (const id of idsDeletedWith(t.node, r.moves)) if (!gone.has(id)) gone.set(id, i);
    for (const [index, op] of ops.entries()) {
      if (problems.has(index)) continue;
      for (const k of ["nodeId", "parentId"]) {
        const id = op[k];
        const by = id === void 0 ? void 0 : gone.get(id);
        if (by === void 0 || by === index) continue;
        add({ index, op: op.op, message: "`" + k + "` '" + String(id) + "' is deleted by ops[" + by + "] of this batch (deletes run after every other op); drop one of the two" });
        break;
      }
    }
    for (const [index, op] of ops.entries()) {
      const p = problems.get(index);
      if (p !== void 0) {
        out.push({ index, op: op.op, problem: p });
        continue;
      }
      const d = r.deletes.get(index);
      if (!d) continue;
      const taken = layersDeletedWith(d.node, r.moves);
      let existing = 0;
      taken.forEach((id) => {
        if (!createdThisSession(id)) existing++;
      });
      out.push({ index, op: op.op, deletes: { layers: taken.size, existing } });
    }
    return out;
  }
  function applyMove(t) {
    const { node, parent } = t;
    stillInDocument(node);
    stillInDocument(parent, "parent");
    const wrong = placeProblem(node, parent, t.index);
    if (wrong) throw new Error(wrong);
    const from = node.parent;
    if (!from || !("insertChild" in from)) throw new Error("node " + label4(node) + " has no parent to move it from");
    const at3 = from.children.indexOf(node);
    const w = watch(node);
    let left = null;
    let made2 = /* @__PURE__ */ new Set();
    const inMade = () => {
      for (let p = node.parent; p; p = p.parent) if (made2.has(p.id)) return true;
      return false;
    };
    w.add({ key: "place", label: "place", read: () => {
      if (left && inMade()) return "as moved";
      if (!left || node.parent !== parent) return node.parent ? node.parent.id : null;
      const l = left, at4 = parent.children.indexOf(node);
      return parent.children.every((c, i) => c === node || !l.beside.has(c) || l.before.has(c) === i < at4) ? "as moved" : "reordered";
    } });
    addSize(w, node);
    addPlace(w, node);
    if (t.index === void 0) parent.appendChild(node);
    else parent.insertChild(t.index, node);
    const put2 = parent.children.indexOf(node);
    left = { beside: new Set(parent.children), before: new Set(parent.children.slice(0, put2)) };
    w.settle();
    const applied = { id: node.id, parentId: parent.id };
    return {
      applied,
      kind: "moved node",
      what: "the move of " + label4(node),
      on: node,
      restore(_allowed, ours, pass = newRestorePass()) {
        made2 = ours;
        w.decide(pass, [["place", "width"], ["place", "height"], ["place", "x"], ["place", "y"]]);
        if (!w.kept("place")) {
          from.insertChild(Math.min(at3, from.children.length - (node.parent && node.parent.id === from.id ? 1 : 0)), node);
          const to = sizeTo(w, node);
          if ((node.width !== to.width || node.height !== to.height) && "resize" in node) node.resize(to.width, to.height);
          const inFlex = !!node.parent && "layoutMode" in node.parent && node.parent.layoutMode !== "NONE";
          const ownFlex = "layoutMode" in node && node.layoutMode !== "NONE";
          const fits = (m) => m === "FILL" ? inFlex : m === "HUG" ? ownFlex || node.type === "TEXT" : inFlex || ownFlex;
          for (const k of ["width", "height"]) {
            const mode = sizingTo(w, k), f = sizingField(k);
            if (typeof mode === "string" && Reflect.get(node, f) !== mode && fits(mode)) Reflect.set(node, f, mode);
          }
          const x = coordTo(w, "x"), y = coordTo(w, "y");
          if (node.x !== x) node.x = x;
          if (node.y !== y) node.y = y;
        }
        const parts = w.finish(pass);
        return parts.length ? keptSentence(label4(node), parts) : void 0;
      }
    };
  }
  function applyDelete(t) {
    checkDelete(t);
    const id = t.node.id;
    t.node.remove();
    return { id, deleted: true };
  }
  function nodesBelow(n, out = []) {
    out.push(n);
    if ("children" in n) for (const c of n.children) nodesBelow(c, out);
    return out;
  }
  function idsDeletedWith(n, moves) {
    return takenWith(n, moves, nodesBelow);
  }
  function layersDeletedWith(n, moves) {
    return idsOfNodes(layerNodesDeletedWith(n, moves));
  }
  function layerNodesDeletedWith(n, moves) {
    return takenNodes(n, moves, (x) => layersTaken(x));
  }
  function idsOfNodes(nodes) {
    const out = /* @__PURE__ */ new Set();
    for (const x of nodes) out.add(x.id);
    return out;
  }
  function takenWith(n, moves, walk) {
    return idsOfNodes(takenNodes(n, moves, walk));
  }
  function takenNodes(n, moves, walk) {
    const movedTo = /* @__PURE__ */ new Map();
    for (const [, m] of [...moves].sort((a, b) => a[0] - b[0])) movedTo.set(m.node.id, m.parent);
    const up = (x) => {
      const m = movedTo.get(x.id);
      return m !== void 0 ? m : x.parent;
    };
    const under3 = (x) => {
      const seen2 = /* @__PURE__ */ new Set();
      for (let p = x; p && !seen2.has(p.id); p = up(p)) {
        if (p.id === n.id) return true;
        seen2.add(p.id);
      }
      return false;
    };
    const candidates = [...walk(n), ...[...moves.values()].flatMap((m) => walk(m.node))];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const c of candidates) if (!seen.has(c.id) && under3(c)) {
      seen.add(c.id);
      out.push(c);
    }
    return out;
  }

  // src/sources.ts
  var isKey2 = (ref2) => /^[0-9a-f]{40}$/i.test(ref2);
  var getF3 = (o, k) => Reflect.get(o, k);
  function libraryOwned(what, library) {
    return what + " lives in " + (library ? "the library '" + library + "'" : "another library file (Figma does not tell plugins which)") + ", not in this file \u2014 change it in that library and publish it; this file then takes the update";
  }
  function sourceLookups() {
    let locals = null;
    let libColls = null;
    let libVars = null;
    let styles = null;
    const localVariables = () => {
      if (!locals) locals = figma.variables.getLocalVariablesAsync();
      return locals;
    };
    const libraryCollections = () => {
      if (!libColls) libColls = figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync().then((c) => c, () => []);
      return libColls;
    };
    const libraryVariables = () => {
      if (!libVars) libVars = (async () => {
        const out = [];
        for (const c of await libraryCollections()) {
          try {
            for (const v of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) out.push({ ...v, libraryName: c.libraryName });
          } catch {
          }
        }
        return out;
      })();
      return libVars;
    };
    const localStyles = () => {
      if (!styles) styles = (async () => {
        const out = [];
        out.push(...await figma.getLocalPaintStylesAsync(), ...await figma.getLocalTextStylesAsync(), ...await figma.getLocalEffectStylesAsync());
        return out;
      })();
      return styles;
    };
    const libraryOfVariable = async (v) => {
      let coll = null;
      try {
        coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
      } catch {
        coll = null;
      }
      const colls = await libraryCollections();
      for (const c of colls) if (coll && c.key === coll.key) return c.libraryName;
      for (const lv of await libraryVariables()) if (lv.key === v.key) return lv.libraryName;
      return null;
    };
    return {
      localVariables,
      async variable(ref2) {
        if (ref2.indexOf("VariableID:") === 0) {
          let byId = null;
          try {
            byId = await figma.variables.getVariableByIdAsync(ref2);
          } catch {
            byId = null;
          }
          if (byId && byId.remote) return { error: libraryOwned("variable '" + byId.name + "'", await libraryOfVariable(byId)) };
          if (byId) return { ok: byId };
        }
        const all = await localVariables();
        const exact = all.filter((v) => v.id === ref2 || v.key === ref2);
        const first2 = exact[0];
        if (first2 && exact.length === 1) return { ok: first2 };
        if (isKey2(ref2)) {
          const inUse = await remoteVariableByKey(ref2);
          if (inUse) return { error: libraryOwned("variable '" + inUse.name + "'", await libraryOfVariable(inUse)) };
          const lib2 = (await libraryVariables()).filter((v) => v.key === ref2)[0];
          if (lib2) return { error: libraryOwned("variable '" + lib2.name + "'", lib2.libraryName) };
          return { error: "no local variable has the key '" + ref2 + "'; if it is a library's variable (the read marks those `remote`), it is changed in that library \u2014 this file's enabled libraries do not list it, so its library cannot be named" };
        }
        const m = matchByName(ref2, all, (v) => v.name);
        const planned = plannedVariables(ref2)[0];
        if (planned && m.kind === "none") return { error: "variable '" + ref2 + "' is new in this batch (" + plannedWhere(planned) + "): give its values in that row" };
        if (m.kind === "one") return { ok: m.item };
        if (m.kind === "many") return { error: "variable '" + ref2 + "' matches " + m.matches.length + " variables \u2014 pass one's key or id: " + m.matches.slice(0, 3).map((v) => "'" + v.name + "' (" + v.id + ")").join(", ") };
        const lib = (await libraryVariables()).filter((v) => v.name === ref2);
        if (lib.length) {
          const names = lib.map((v) => v.libraryName).filter((n, i, a) => a.indexOf(n) === i);
          return { error: names.length === 1 ? libraryOwned("variable '" + ref2 + "'", names[0] === void 0 ? null : names[0]) : "variable '" + ref2 + "' is not in this file; libraries " + quoteList(names) + " have one by that name \u2014 a library's variable is changed in that library" };
        }
        return { error: "variable '" + ref2 + "' matches no local variable of this file (a library's variable is changed in that library)" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "") };
      },
      async style(ref2, kind) {
        const all = await localStyles();
        const exact = all.filter((st) => st.id === ref2 || st.key === ref2);
        const first2 = exact[0];
        if (first2 && exact.length === 1) return { ok: first2 };
        if (ref2.indexOf("S:") === 0) {
          let byId = null;
          try {
            byId = await figma.getStyleByIdAsync(ref2);
          } catch {
            byId = null;
          }
          if (byId && byId.remote) return { error: libraryOwned(byId.type.toLowerCase() + " style '" + byId.name + "'", registeredLibrary(byId.key)) };
          if (byId) return { error: "'" + byId.name + "' is a " + byId.type.toLowerCase() + " style, which a style edit cannot change yet (paint, text and effect styles can)" };
        }
        if (isKey2(ref2)) return { error: libraryOwned("the style with the key '" + ref2 + "' (it is not a style of this file)", registeredLibrary(ref2)) };
        const pool = kind ? all.filter((st) => st.type === kind.toUpperCase()) : all;
        const m = matchByName(ref2, pool, (st) => st.name);
        const planned = plannedStyles(ref2, kind ? kind.toUpperCase() : void 0)[0];
        if (planned && m.kind === "none") return { error: "style '" + ref2 + "' is new in this batch (" + plannedWhere(planned) + "): give its fields in that row" };
        if (m.kind === "one") return { ok: m.item };
        if (m.kind === "many") return { error: "style '" + ref2 + "' matches " + m.matches.length + " styles \u2014 pass one's key or id: " + m.matches.slice(0, 3).map((st) => "'" + st.name + "' (" + st.type.toLowerCase() + ", " + st.id + ")").join(", ") };
        const near6 = nearestNames(ref2, pool.map((st) => st.name));
        const elsewhere = kind ? all.filter((st) => st.name === ref2)[0] : void 0;
        if (elsewhere) return { error: "'" + ref2 + "' is a " + elsewhere.type.toLowerCase() + " style, and these fields are a " + kind + " style's" };
        return { error: (kind ? kind + " " : "") + "style '" + ref2 + "' matches no style of this file (a library style is changed in its library)" + (near6.length ? "; closest: " + quoteList(near6) : "") };
      }
    };
  }
  function componentOf(node) {
    for (let n = node; n; n = n.parent) {
      if (n.type === "COMPONENT" || n.type === "COMPONENT_SET") return n;
      if (n.type === "PAGE" || n.type === "DOCUMENT") return null;
    }
    return null;
  }
  function layerChanged(op) {
    if (op.op === "createFrame" || op.op === "createText") return op.parentId || void 0;
    return LAYER_OPS.indexOf(op.op) >= 0 ? op.nodeId || void 0 : void 0;
  }
  var LAYER_OPS = ["patch", "setVariableMode", "clearVariableMode", "setReactions", "setFill", "setText"];
  function libraryComponentProblem(node) {
    const c = componentOf(node);
    if (!c || !c.remote) return null;
    return libraryOwned("the component '" + c.name + "'" + (c === node ? "" : " that '" + node.name + "' sits in"), registeredLibrary(c.key));
  }
  var MODE_LIMIT = 3;
  function modesOf(op, coll, v) {
    const errors = [];
    const modes = [];
    if (op.value !== void 0) {
      const only = coll.modes[0];
      if (coll.modes.length !== 1 || !only) return { errors: ["`value` sets the only mode, and '" + coll.name + "' has " + coll.modes.length + " (" + quoteList(coll.modes.slice(0, MODE_LIMIT).map((m) => m.name)) + "); give `values` by mode"] };
      modes.push({ modeId: only.modeId, name: only.name, value: op.value });
      return { modes };
    }
    const values2 = op.values || {};
    for (const name of Object.keys(values2)) {
      const value = values2[name];
      if (value === void 0) continue;
      const m = matchByName(name, coll.modes, (x) => x.name, (x) => [x.modeId]);
      if (m.kind === "one") {
        modes.push({ modeId: m.item.modeId, name: m.item.name, value });
        continue;
      }
      if (m.kind === "many") {
        errors.push("values[" + JSON.stringify(name) + "]: '" + coll.name + "' has " + m.matches.length + " modes named '" + name + "' \u2014 pass its modeId: " + m.matches.slice(0, MODE_LIMIT).map((x) => x.modeId).join(", "));
        continue;
      }
      errors.push("values[" + JSON.stringify(name) + "]: '" + coll.name + "' (the collection of '" + v.name + "') has no mode '" + name + "'" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "; it has " + quoteList(coll.modes.map((x) => x.name))));
    }
    const ids = modes.map((m) => m.modeId);
    for (const [i, id] of ids.entries()) if (ids.indexOf(id) !== i) errors.push("values: two entries name the mode '" + (modes[i] ? modes[i].name : id) + "'");
    return errors.length ? { errors } : { modes };
  }
  function valueProblem(value, type) {
    if (typeof value === "object") return null;
    if (type === "COLOR") return typeof value === "string" && parseHexColor(value) ? null : "a colour variable takes a hex colour (#rrggbb or #rrggbbaa) or {aliasOf}";
    if (type === "FLOAT") return typeof value === "number" ? null : "a number variable takes a number or {aliasOf}";
    if (type === "STRING") return typeof value === "string" ? null : "a string variable takes a string or {aliasOf}";
    if (type === "BOOLEAN") return typeof value === "boolean" ? null : "a boolean variable takes true, false or {aliasOf}";
    return "a " + String(type).toLowerCase() + " variable cannot be written yet";
  }
  function aliasOf(x) {
    if (!x || typeof x !== "object" || getF3(x, "type") !== "VARIABLE_ALIAS") return null;
    const id = getF3(x, "id");
    return typeof id === "string" ? id : null;
  }
  function aliasesIn(graph, v) {
    let modes = graph.get(v.id);
    if (!modes) {
      modes = {};
      for (const k of Object.keys(v.valuesByMode)) modes[k] = aliasOf(v.valuesByMode[k]);
      graph.set(v.id, modes);
    }
    return modes;
  }
  async function reaches(graph, from, to) {
    const seen = /* @__PURE__ */ new Set();
    const queue = [from];
    while (queue.length) {
      const v = queue.shift();
      if (!v || seen.has(v.id)) continue;
      seen.add(v.id);
      if (v.id === to) return true;
      const modes = aliasesIn(graph, v);
      for (const k of Object.keys(modes)) {
        const id = modes[k];
        if (!id) continue;
        let next = null;
        try {
          next = await figma.variables.getVariableByIdAsync(id);
        } catch {
          next = null;
        }
        if (next) queue.push(next);
      }
    }
    return false;
  }
  async function stringValues(v, depth = 0) {
    const out = [];
    for (const k of Object.keys(v.valuesByMode)) {
      const x = v.valuesByMode[k];
      if (typeof x === "string") {
        if (out.indexOf(x) < 0) out.push(x);
        continue;
      }
      const id = aliasOf(x);
      if (!id || depth > 4) continue;
      let next = null;
      try {
        next = await figma.variables.getVariableByIdAsync(id);
      } catch {
        next = null;
      }
      if (next) {
        for (const y of await stringValues(next, depth + 1)) if (out.indexOf(y) < 0) out.push(y);
      }
    }
    return out;
  }
  function styleUses(index, op, set, at3) {
    const out = [];
    (set.paints || []).forEach((p, i) => {
      if (p.type !== "image" && p.tokens) out.push({ index, op, path: at3 + ".paints[" + i + "].tokens.color", kind: "variable", ref: p.tokens.color, type: "COLOR" });
    });
    const tok = set.tokens || {};
    for (const k of Object.keys(tok)) {
      const ref2 = tok[k];
      if (typeof ref2 === "string") out.push({ index, op, path: at3 + ".tokens." + k, kind: "variable", ref: ref2, type: TEXT_STYLE_TOKEN_TYPES[k] });
    }
    out.push(...effectUses(index, op, at3, set.effects));
    return out;
  }
  function fontAfter(now, set) {
    return { family: set.font !== void 0 ? set.font : now.family, style: set.weight !== void 0 ? set.weight : now.style };
  }
  async function resolveSourceOps(ops, lookups = sourceLookups()) {
    const variables = /* @__PURE__ */ new Map();
    const styles = /* @__PURE__ */ new Map();
    const problems = [];
    const uses = [];
    const empty = () => ({ instances: /* @__PURE__ */ new Map(), variables: /* @__PURE__ */ new Map(), textStyles: /* @__PURE__ */ new Map(), paintStyles: /* @__PURE__ */ new Map(), effectStyles: /* @__PURE__ */ new Map(), components: /* @__PURE__ */ new Map() });
    const loaded3 = /* @__PURE__ */ new Map();
    const loadFont = (f) => {
      const key = f.family + "|" + f.style;
      let p = loaded3.get(key);
      if (!p) {
        p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
        loaded3.set(key, p);
      }
      return p;
    };
    const aliases = [];
    const fontNow = /* @__PURE__ */ new Map();
    const fontUnknown = /* @__PURE__ */ new Set();
    for (const [index, op] of ops.entries()) {
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      if ((op.op === "patch" || op.op === "setVariableMode" || op.op === "clearVariableMode" || op.op === "setReactions") && op.nodeId) {
        let nd = null;
        try {
          nd = await nodeById(op.nodeId);
        } catch {
          nd = null;
        }
        const lib = nd ? libraryComponentProblem(nd) : null;
        if (lib) bad(lib);
        continue;
      }
      if (op.op === "setVariable") {
        if (checkVariableEdit(op).problems.length || !op.variable) {
          bad("the edit did not pass its check");
          continue;
        }
        const found = await lookups.variable(op.variable);
        if ("error" in found) {
          bad(found.error);
          continue;
        }
        const v = found.ok;
        let coll = null;
        try {
          coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
        } catch {
          coll = null;
        }
        if (!coll) {
          bad("variable '" + v.name + "': its collection cannot be read");
          continue;
        }
        const m = modesOf(op, coll, v);
        if ("errors" in m) {
          for (const e of m.errors) bad(e);
          continue;
        }
        let ok = true;
        for (const mode of m.modes) {
          const path = op.value !== void 0 ? "value" : "values[" + JSON.stringify(mode.name) + "]";
          const err = valueProblem(mode.value, v.resolvedType);
          if (err) {
            bad(path + ": " + err + " ('" + v.name + "' is a " + v.resolvedType.toLowerCase() + " variable)");
            ok = false;
            continue;
          }
          if (typeof mode.value === "object") {
            uses.push({ index, op: op.op, path: path + ".aliasOf", kind: "variable", ref: mode.value.aliasOf, type: v.resolvedType });
            aliases.push({ index, variable: v, ref: mode.value.aliasOf, path: path + ".aliasOf" });
          }
        }
        if (ok) variables.set(index, { variable: v, modes: m.modes, refs: empty() });
        continue;
      }
      if (op.op === "setStyle") {
        const set = op.set;
        if (!isStyleSet(set) || !op.style) {
          bad("the edit did not pass its check");
          continue;
        }
        const { kind } = checkStyleSet(set).summary;
        const found = await lookups.style(op.style, kind);
        if ("error" in found) {
          bad(found.error);
          continue;
        }
        const st = found.ok;
        if (kind && st.type !== kind.toUpperCase()) {
          bad("'" + st.name + "' is a " + st.type.toLowerCase() + " style, and these fields are a " + kind + " style's");
          continue;
        }
        uses.push(...styleUses(index, op.op, set, "set"));
        const tok = set.tokens || {};
        let font = null;
        const bound = [];
        if (st.type === "TEXT") {
          const bv = st.boundVariables || {};
          const fontBound = !!(bv.fontFamily || bv.fontStyle || bv.fontWeight);
          if (fontUnknown.has(st.id) || fontBound && ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables")) fontUnknown.add(st.id);
          else {
            let fontOk = true;
            const projected = fontNow.get(st.id);
            const now = projected ? projected : st.fontName;
            const after = fontAfter(now, set);
            for (const f of [st.fontName, now, after]) {
              const err = await loadFont(f);
              if (err) {
                bad("text style '" + st.name + "': its " + err + (f === after ? " (check `font` and `weight`)" : ""));
                fontOk = false;
                break;
              }
            }
            if (!fontOk) continue;
            font = after;
            fontNow.set(st.id, after);
          }
          if (tok.fontFamily !== void 0 || tok.fontStyle !== void 0 || tok.fontWeight !== void 0) fontUnknown.add(st.id);
          for (const field2 of Object.keys(bv)) {
            const a = bv[field2];
            if (!a) continue;
            let v = null;
            try {
              v = await figma.variables.getVariableByIdAsync(a.id);
            } catch {
              v = null;
            }
            if (v) bound.push({ field: field2, variable: v });
          }
        }
        styles.set(index, { style: st, set, refs: empty(), font, bound });
      }
    }
    const r = await resolveRefs(uses, loadFont);
    problems.push(...r.problems);
    const graph = /* @__PURE__ */ new Map();
    for (const [index, t] of variables) {
      const modes = aliasesIn(graph, t.variable);
      for (const m of t.modes) {
        const target = typeof m.value === "object" ? r.refs.variables.get(m.value.aliasOf) : void 0;
        modes[m.modeId] = target ? target.id : null;
      }
      for (const a of aliases) {
        if (a.index !== index) continue;
        const target = r.refs.variables.get(a.ref);
        if (!target) continue;
        if (target.id === a.variable.id || await reaches(graph, target, a.variable.id)) problems.push({ index: a.index, op: "setVariable", message: a.path + ": '" + target.name + "' " + (target.id === a.variable.id ? "is '" + a.variable.name + "' itself" : "aliases '" + a.variable.name + "'") + ", so the alias would make a loop" });
      }
    }
    for (const t of variables.values()) t.refs = r.refs;
    for (const t of styles.values()) t.refs = r.refs;
    return { variables, styles, problems, imports: r.imports, importCount: r.importCount };
  }
  function figmaValue(value, refs2) {
    if (typeof value === "object") {
      const target = refs2.variables.get(value.aliasOf);
      if (!target) throw new Error("variable '" + value.aliasOf + "' was not resolved before the batch ran");
      return figma.variables.createVariableAlias(target);
    }
    const c = typeof value === "string" ? parseHexColor(value) : null;
    if (!c) throw new Error("'" + String(value) + "' is not a hex colour");
    return { r: c.r, g: c.g, b: c.b, a: c.a === void 0 ? 1 : c.a };
  }
  function applyVariable(t, consent2) {
    const v = t.variable;
    const kept = [];
    const w = watch(v);
    const several = t.modes.length > 1;
    for (const m of t.modes) w.add({ key: "mode:" + m.modeId, label: several ? "value in mode '" + m.name + "'" : "value", read: () => v.valuesByMode[m.modeId] });
    const restore = (allowed2, _ours, pass = newRestorePass()) => {
      w.decide(pass);
      for (const k of kept.slice().reverse()) {
        if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
        if (k.value !== void 0 && !w.kept("mode:" + k.modeId)) v.setValueForMode(k.modeId, k.value);
      }
      const parts = w.finish(pass);
      return parts.length ? keptSentence("the variable '" + v.name + "'", parts) : void 0;
    };
    try {
      for (const m of t.modes) {
        consent2();
        const old = v.valuesByMode[m.modeId];
        const keptValue = old && typeof old === "object" ? JSON.parse(JSON.stringify(old)) : old;
        try {
          v.setValueForMode(m.modeId, t.variable.resolvedType === "COLOR" || typeof m.value === "object" ? figmaValue(m.value, t.refs) : m.value);
        } catch (e) {
          const msg = errMsg(e);
          throw new Error("Figma refused the value of '" + v.name + "' for mode '" + m.name + "': " + msg + (/limit/i.test(msg) ? " (this file's Figma plan lets a plugin change only a collection's first mode(s); change that mode by hand, or move the file to a plan with more modes)" : ""));
        }
        kept.push({ modeId: m.modeId, value: keptValue });
      }
    } catch (e) {
      try {
        restore(() => true);
      } catch {
      }
      throw e;
    }
    w.settle();
    const applied = { id: v.id, modes: t.modes.map((m) => m.name) };
    return { applied, kind: "variable change", what: "the values of the variable '" + v.name + "'", restore };
  }
  var LINE_UNIT = { px: "PIXELS", percent: "PERCENT" };
  var CASES = { original: "ORIGINAL", upper: "UPPER", lower: "LOWER", title: "TITLE", small_caps: "SMALL_CAPS", small_caps_forced: "SMALL_CAPS_FORCED" };
  var DECORATIONS = { none: "NONE", underline: "UNDERLINE", strikethrough: "STRIKETHROUGH" };
  function styleSnapshot(st) {
    return JSON.stringify([keepStyle(st), st.type === "TEXT" ? st.boundVariables || {} : null]);
  }
  function keepStyle(st) {
    const out = { name: st.name, description: st.description };
    const copy2 = (v) => v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v;
    if (st.type === "PAINT") out.paints = st.paints.slice();
    if (st.type === "EFFECT") out.effects = st.effects.slice();
    if (st.type === "TEXT") for (const k of ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "paragraphSpacing", "paragraphIndent"]) out[k] = copy2(getF3(st, k));
    return out;
  }
  function putBack2(o, k, v) {
    if (JSON.stringify(getF3(o, k)) === JSON.stringify(v)) return;
    if (!Reflect.set(o, k, v)) throw new Error("cannot set " + k);
  }
  var STYLE_LABELS = { fontName: "font", fontSize: "font size", lineHeight: "line height", letterSpacing: "letter spacing", textCase: "case", textDecoration: "decoration", paragraphSpacing: "paragraph spacing", paragraphIndent: "paragraph indent" };
  async function applyStyle(t, consent2) {
    const st = t.style;
    const set = t.set;
    if (st.type === "TEXT") {
      for (const f of [st.fontName, fontAfter(st.fontName, set)]) {
        try {
          await figma.loadFontAsync(f);
        } catch {
          throw new Error("text style '" + st.name + "': font '" + f.family + " " + f.style + "' is not available in this file (an earlier op of the batch changed its font)");
        }
      }
    }
    const w = watch(st);
    const old = keepStyle(st);
    const fields2 = Object.keys(old);
    const boundTo = (k) => {
      const b = st.type === "TEXT" ? (st.boundVariables || {})[k] : void 0;
      return b ? b.id : null;
    };
    for (const k of fields2) {
      const by = k === "fontName" ? ["fontFamily", "fontStyle", "fontWeight"] : [k];
      w.add({ key: k, label: STYLE_LABELS[k] || k, read: () => ({ v: keepStyle(st)[k], bound: by.map(boundTo) }), view: (x) => {
        const f = x;
        return { bound: f.bound, v: k === "fontName" ? fontUnder(f.v, !!f.bound[0], !!(f.bound[1] || f.bound[2])) : f.bound[0] ? null : meaning(f.v) };
      } });
    }
    const holder2 = (k) => k === "fontFamily" || k === "fontStyle" || k === "fontWeight" ? "fontName" : k;
    const mine = (k) => !w.has(holder2(k)) || !w.kept(holder2(k));
    const restore = (allowed2, _ours, pass = newRestorePass()) => {
      const check = () => {
        if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
      };
      check();
      w.decide(pass);
      if (st.type === "PAINT" && mine("paints")) putBack2(st, "paints", old.paints);
      if (st.type === "EFFECT" && mine("effects")) putBack2(st, "effects", old.effects);
      if (st.type === "TEXT") {
        const was = new Set(t.bound.map((b) => b.field));
        const nowBound = st.boundVariables || {};
        for (const k of Object.keys(nowBound)) if (nowBound[k] && !was.has(k) && mine(k)) {
          check();
          st.setBoundVariable(k, null);
        }
        for (const k of ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "paragraphSpacing", "paragraphIndent"]) if (mine(k)) putBack2(st, k, old[k]);
        const now = st.boundVariables || {};
        for (const b of t.bound) {
          check();
          const a = now[b.field];
          if (mine(b.field) && (!a || a.id !== b.variable.id)) st.setBoundVariable(b.field, b.variable);
        }
      }
      if (mine("description")) putBack2(st, "description", old.description);
      if (mine("name")) putBack2(st, "name", old.name);
      const parts = w.finish(pass);
      return parts.length ? keptSentence("the style '" + st.name + "'", parts) : void 0;
    };
    try {
      consent2();
      stillAsShown(st);
      if (set.name !== void 0) st.name = set.name;
      if (set.description !== void 0) st.description = set.description;
      if (st.type === "PAINT" && set.paints) {
        const wanted2 = set.paints.map((p) => {
          if (p.type === "image") return imagePaint(p);
          const paint = solid(p.color === void 0 ? "#000000" : p.color, p.opacity);
          const ref2 = p.tokens && p.tokens.color;
          if (ref2 === void 0) return paint;
          const v = t.refs.variables.get(ref2);
          if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
          return figma.variables.setBoundVariableForPaint(paint, "color", v);
        });
        st.paints = wanted2;
        const again = boundOpacityAgain(wanted2, st.paints);
        if (again) st.paints = again;
      }
      if (st.type === "EFFECT" && set.effects) st.effects = set.effects.map((e) => boundEffect(e, t.refs.variables));
      if (st.type === "TEXT") {
        if (set.font !== void 0 || set.weight !== void 0) st.fontName = fontAfter(st.fontName, set);
        if (set.size !== void 0) st.fontSize = set.size;
        const lh = set.lineHeight;
        if (lh) st.lineHeight = lh.unit === "auto" ? { unit: "AUTO" } : { unit: LINE_UNIT[lh.unit], value: lh.value === void 0 ? 0 : lh.value };
        const ls = set.letterSpacing;
        if (ls) st.letterSpacing = { unit: LINE_UNIT[ls.unit], value: ls.value };
        if (set.case !== void 0) st.textCase = CASES[set.case];
        if (set.decoration !== void 0) st.textDecoration = DECORATIONS[set.decoration];
        if (set.paragraphSpacing !== void 0) st.paragraphSpacing = set.paragraphSpacing;
        if (set.paragraphIndent !== void 0) st.paragraphIndent = set.paragraphIndent;
        const tok = set.tokens || {};
        const fam = tok.fontFamily ? t.refs.variables.get(tok.fontFamily) : void 0;
        const sty = tok.fontStyle ? t.refs.variables.get(tok.fontStyle) : void 0;
        const weight = tok.fontWeight !== void 0 && tok.fontWeight !== null;
        asLeft(st);
        if (fam || sty || weight) {
          const families = [st.fontName.family];
          const styles = [st.fontName.style];
          for (const x of fam ? await stringValues(fam) : []) if (families.indexOf(x) < 0) families.push(x);
          for (const x of sty ? await stringValues(sty) : []) if (styles.indexOf(x) < 0) styles.push(x);
          if (weight) {
            let available = [];
            try {
              available = await figma.listAvailableFontsAsync();
            } catch {
              available = [];
            }
            for (const f of available) if (families.indexOf(f.fontName.family) >= 0 && styles.indexOf(f.fontName.style) < 0) styles.push(f.fontName.style);
          }
          for (const family of families) for (const style of styles) {
            if (family === st.fontName.family && style === st.fontName.style) continue;
            try {
              await figma.loadFontAsync({ family, style });
            } catch {
            }
          }
        }
        backFrom(st);
        for (const k of Object.keys(tok)) {
          const ref2 = tok[k];
          if (ref2 === void 0) continue;
          consent2();
          if (ref2 === null) {
            st.setBoundVariable(k, null);
            continue;
          }
          const v = t.refs.variables.get(ref2);
          if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
          st.setBoundVariable(k, v);
        }
      }
    } catch (e) {
      try {
        restore(() => true);
      } catch {
      }
      throw e;
    }
    w.settle();
    asLeft(st);
    return { applied: { id: st.id }, kind: "style change", what: "the " + st.type.toLowerCase() + " style '" + st.name + "'", restore };
  }
  function boundIds(node, out) {
    const walk = (v, depth) => {
      if (!v || typeof v !== "object" || depth > 4) return;
      if (Array.isArray(v)) {
        for (const x of v) walk(x, depth + 1);
        return;
      }
      if (getF3(v, "type") === "VARIABLE_ALIAS") {
        const id = getF3(v, "id");
        if (typeof id === "string") out.add(id);
        return;
      }
      for (const k of Object.keys(v)) walk(getF3(v, k), depth + 1);
    };
    try {
      walk(getF3(node, "boundVariables"), 0);
    } catch {
    }
    for (const k of ["fills", "strokes", "effects"]) {
      let list = null;
      try {
        list = getF3(node, k);
      } catch {
        list = null;
      }
      if (Array.isArray(list)) {
        for (const p of list) if (p && typeof p === "object") walk(getF3(p, "boundVariables"), 0);
      }
    }
  }
  function boundVariableIds(node) {
    const out = /* @__PURE__ */ new Set();
    boundIds(node, out);
    return out;
  }
  function styleBoundIds(st) {
    const out = /* @__PURE__ */ new Set();
    const scan = (v) => {
      if (!v || typeof v !== "object") return;
      if (Array.isArray(v)) {
        for (const x of v) scan(x);
        return;
      }
      if (getF3(v, "type") === "VARIABLE_ALIAS") {
        const id = getF3(v, "id");
        if (typeof id === "string") out.add(id);
        return;
      }
      for (const k of Object.keys(v)) scan(getF3(v, k));
    };
    scan(getF3(st, "boundVariables"));
    for (const k of ["paints", "effects", "layoutGrids"]) {
      const list = getF3(st, k);
      if (Array.isArray(list)) {
        for (const p of list) if (p && typeof p === "object") scan(getF3(p, "boundVariables"));
      }
    }
    return out;
  }
  async function consumersOf(style, nodes, warn) {
    try {
      for (const c of await style.getStyleConsumersAsync()) nodes.add(c.node.id);
    } catch (e) {
      warn("the layers using the style '" + style.name + "' could not be read (" + errMsg(e) + "), so they are not counted");
    }
  }
  async function variablesImpact(vars, lookups, graph, warn, keeps) {
    if (!vars.length) return [];
    const locals = await lookups.localVariables();
    const aliasesNow = (x) => {
      const modes = aliasesIn(graph, x);
      return Object.keys(modes).map((k) => modes[k]).filter((id) => !!id);
    };
    const follows = vars.map((v, k) => {
      const ids = /* @__PURE__ */ new Set([v.id]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const x of locals) if (!ids.has(x.id) && aliasesNow(x).some((id) => ids.has(id))) {
          ids.add(x.id);
          grew = true;
        }
      }
      return { ids, styles: [], nodes: keeps && keeps[k] || /* @__PURE__ */ new Set() };
    });
    const carriers = /* @__PURE__ */ new Map();
    for (const f of follows) for (const id of f.ids) {
      const at3 = carriers.get(id);
      if (at3) at3.push(f);
      else carriers.set(id, [f]);
    }
    const local = [...await figma.getLocalPaintStylesAsync(), ...await figma.getLocalTextStylesAsync(), ...await figma.getLocalEffectStylesAsync(), ...await figma.getLocalGridStylesAsync()];
    for (const st of local) {
      const hit = /* @__PURE__ */ new Set();
      for (const id of styleBoundIds(st)) for (const f of carriers.get(id) || []) hit.add(f);
      for (const f of hit) f.styles.push(st);
    }
    for (const page of figma.root.children) {
      try {
        await page.loadAsync();
        page.findAll((n) => {
          const b = /* @__PURE__ */ new Set();
          boundIds(n, b);
          for (const id of b) for (const f of carriers.get(id) || []) f.nodes.add(n.id);
          return false;
        });
      } catch (e) {
        warn("page '" + page.name + "' could not be read (" + errMsg(e) + "), so its layers are not counted");
      }
    }
    const users = /* @__PURE__ */ new Map();
    for (const f of follows) for (const st of f.styles) {
      let u = users.get(st);
      if (!u) {
        u = /* @__PURE__ */ new Set();
        await consumersOf(st, u, warn);
        users.set(st, u);
      }
      for (const id of u) f.nodes.add(id);
    }
    return follows.map((f) => ({ nodes: f.nodes.size, styles: f.styles.length, variables: f.ids.size - 1 }));
  }
  async function variableImpact(v, lookups, graph, warn) {
    const [counts] = await variablesImpact([v], lookups, graph, warn);
    return counts || { nodes: 0, styles: 0, variables: 0 };
  }
  async function projectAliases(op, v, lookups, graph) {
    let coll = null;
    try {
      coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
    } catch {
      coll = null;
    }
    if (!coll) return;
    const m = modesOf(op, coll, v);
    if ("errors" in m) return;
    const modes = aliasesIn(graph, v);
    for (const x of m.modes) {
      if (typeof x.value !== "object") {
        modes[x.modeId] = null;
        continue;
      }
      const target = await lookups.variable(x.value.aliasOf);
      modes[x.modeId] = "ok" in target ? target.ok.id : null;
    }
  }
  async function instancesOf(c, warn, keep2) {
    const mains = c.type === "COMPONENT_SET" ? c.children.filter((k) => k.type === "COMPONENT") : [c];
    let n = 0;
    for (const m of mains) {
      try {
        const found = await m.getInstancesAsync();
        n += found.length;
        if (keep2) for (const x of found) keep2.add(x.id);
      } catch (e) {
        warn("the instances of '" + m.name + "' could not be read (" + errMsg(e) + "), so they are not counted");
      }
    }
    return n;
  }
  async function followersOf(source, warn) {
    const [f] = await followersOfMany([source], warn);
    return f || /* @__PURE__ */ new Set();
  }
  async function followersOfMany(sources, warn) {
    const out = [];
    const vars = [];
    const keeps = [];
    for (const source of sources) {
      const keep2 = /* @__PURE__ */ new Set();
      out.push(keep2);
      if ("component" in source) await instancesOf(source.component, warn, keep2);
      else if ("style" in source) await consumersOf(source.style, keep2, warn);
      else {
        vars.push(source.variable);
        keeps.push(keep2);
      }
    }
    if (vars.length) await variablesImpact(vars, sourceLookups(), /* @__PURE__ */ new Map(), warn, keeps);
    return out;
  }
  async function mainsTaken(node, deletes, moves, warn) {
    const mains = mainsAmong(layerNodesDeletedWith(node, moves));
    const follows = /* @__PURE__ */ new Set();
    if (!mains.length) return { mains, follows };
    const gone = /* @__PURE__ */ new Set();
    for (const d of deletes) for (const id of layersDeletedWith(d.node, moves)) gone.add(id);
    const found = /* @__PURE__ */ new Set();
    for (const c of mains) await instancesOf(c, warn, found);
    for (const id of found) {
      const top = id.charAt(0) === "I" ? id.slice(1).split(";")[0] : id;
      if (top === void 0 || !gone.has(top)) follows.add(id);
    }
    return { mains, follows };
  }
  function mainComponentOf(node) {
    return componentOf(node);
  }
  async function writeImpact(ops) {
    const warnings = [];
    const warn = (m) => {
      if (warnings.indexOf(m) < 0) warnings.push(m);
    };
    const lookups = sourceLookups();
    const steps2 = [];
    const graph = /* @__PURE__ */ new Map();
    let removed = null;
    const removals = () => {
      if (!removed) removed = (async () => {
        const { deletes, moves } = await resolveStructureOps(ops, (i) => changesBefore(ops, i));
        for (const [i, o] of ops.entries()) {
          const n = o.op === "replaceWithInstance" && o.nodeId ? await nodeById(o.nodeId) : null;
          if (n && n.type !== "PAGE" && n.type !== "DOCUMENT") deletes.set(i, { node: n });
        }
        return { deletes, moves };
      })();
      return removed;
    };
    for (const [index, op] of ops.entries()) {
      try {
        const at3 = layerChanged(op);
        if (at3 !== void 0) {
          let nd = null;
          try {
            nd = await nodeById(at3);
          } catch (e) {
            warn("the layer ops[" + index + "] changes could not be read (" + errMsg(e) + "), so what follows it is not counted");
            steps2.push({ index, op: op.op, affects: { instances: 0 } });
            continue;
          }
          const c = nd ? componentOf(nd) : null;
          if (!nd || !c) continue;
          const lib = libraryComponentProblem(nd);
          steps2.push(lib ? { index, op: op.op, problem: lib } : { index, op: op.op, affects: { instances: await instancesOf(c, warn) } });
          continue;
        }
        if (op.op === "move" || op.op === "delete" || op.op === "replaceWithInstance") {
          let nd = null, pd = null;
          try {
            nd = op.nodeId ? await nodeById(op.nodeId) : null;
            pd = op.op === "move" && op.parentId ? await nodeById(op.parentId) : null;
          } catch {
            nd = null;
          }
          if (!nd || nd.type === "PAGE" || nd.type === "DOCUMENT") continue;
          if (op.op === "replaceWithInstance" && nd.type !== "FRAME" && nd.type !== "GROUP") continue;
          const mains = op.op === "move" ? pd ? movedComponents({ node: nd, parent: pd }) : [] : [componentHolding(nd.parent)].filter((c) => c !== null);
          const keep2 = /* @__PURE__ */ new Set();
          for (const c of mains) await instancesOf(c, warn, keep2);
          let taken = 0;
          if (op.op !== "move") {
            const { deletes, moves } = await removals();
            const target = deletes.get(index);
            if (target) {
              const o = await mainsTaken(target.node, deletes.values(), moves, warn);
              taken = o.mains.length;
              for (const id of o.follows) keep2.add(id);
            }
          }
          if (!mains.length && !taken) continue;
          steps2.push({ index, op: op.op, affects: { instances: keep2.size } });
          continue;
        }
        if (op.op === "setVariable" && op.variable) {
          const found = await lookups.variable(op.variable);
          if ("error" in found) {
            steps2.push({ index, op: op.op, problem: found.error });
            continue;
          }
          steps2.push({ index, op: op.op, affects: await variableImpact(found.ok, lookups, graph, warn) });
          await projectAliases(op, found.ok, lookups, graph);
          continue;
        }
        if (op.op === "setStyle" && op.style) {
          const kind = isStyleSet(op.set) ? checkStyleSet(op.set).summary.kind : null;
          const found = await lookups.style(op.style, kind);
          if ("error" in found) {
            steps2.push({ index, op: op.op, problem: found.error });
            continue;
          }
          const nodes = /* @__PURE__ */ new Set();
          await consumersOf(found.ok, nodes, warn);
          steps2.push({ index, op: op.op, affects: { nodes: nodes.size } });
        }
      } catch (e) {
        steps2.push({ index, op: op.op, problem: "could not be counted: " + errMsg(e) });
      }
    }
    return warnings.length ? { steps: steps2, warnings } : { steps: steps2 };
  }

  // src/keyed.ts
  var isObj14 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var label5 = (n) => "'" + n.name + "' (" + n.id + ")";
  async function findResult(key) {
    const id = readIndex(key);
    if (!id) return null;
    const n = await nodeById(id);
    if (!n || n.type !== "FRAME" || n.removed || !keyBuilt(n, key)) return null;
    return await loadPageOf(n) && inDocument(n) ? n : null;
  }
  async function loadPageOf(n) {
    let p = n.parent;
    while (p && p.type !== "PAGE") p = p.parent;
    if (!p || p.type !== "PAGE") return false;
    await p.loadAsync();
    return true;
  }
  var MAX_STAMP_BYTES = 99e3;
  function utf8Bytes(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 128) n += 1;
      else if (c < 2048) n += 2;
      else if (c >= 55296 && c <= 56319) {
        n += 4;
        i++;
      } else n += 3;
    }
    return n;
  }
  function oversized(s, path, out) {
    const bytes = utf8Bytes(JSON.stringify(ownSpec(s)));
    if (bytes > MAX_STAMP_BYTES) out.push(path + ": its own fields are " + bytes + " bytes, more than a keyed spec can store on a node (" + MAX_STAMP_BYTES + "); shorten its text, or leave out the key");
    (s.children || []).forEach((c, i) => oversized(c, path + ".children[" + i + "]", out));
    return out;
  }
  function foreignIn(n, key) {
    if (!keyBuilt(n, key)) return n;
    if (n.type === "INSTANCE" || !("children" in n)) return null;
    for (const c of n.children) {
      const f = foreignIn(c, key);
      if (f) return f;
    }
    return null;
  }
  function legacyIn(n, key) {
    const own4 = ownership(n, key);
    if (own4 === "legacy") return n;
    if (own4 === "foreign" || n.type === "INSTANCE" || !("children" in n)) return null;
    for (const c of n.children) {
      const l = legacyIn(c, key);
      if (l) return l;
    }
    return null;
  }
  function upgradeStamps(plan, key, changes) {
    const todo = [];
    const walk = (n, top) => {
      const own4 = ownership(n, key);
      if (own4 === "foreign") return;
      if (!top && n.getPluginData(SPEC_DATA) !== "") return;
      if (own4 === "legacy") todo.push(n);
      if (n.type !== "INSTANCE" && "children" in n) for (const c of n.children) walk(c, false);
    };
    for (const k of plan.kept) walk(k.ref, true);
    if (!todo.length) return;
    changes.push({ applied: {}, kind: "stored spec", what: "the node ids stamped on an earlier result", restore() {
      for (const n of todo) if (!n.removed) n.setPluginData(ID_DATA, "");
    } });
    for (const n of todo) n.setPluginData(ID_DATA, n.id);
  }
  function leaveOut(op, fields2) {
    const has3 = fields2.filter((f) => op[f] !== void 0).map((f) => "`" + f + "`");
    return "leave " + (has3.length > 1 ? has3.slice(0, -1).join(", ") + " and " + has3[has3.length - 1] : has3.join("")) + " out";
  }
  function onlyOne(ref2, items, item) {
    const m = matchByName(ref2, items, (n) => n.name, (n) => [n.id]);
    return m.kind === "one" && m.item === item;
  }
  async function resolveKeyed(ops, targets) {
    const problems = [];
    const seen = /* @__PURE__ */ new Map();
    const loaded3 = /* @__PURE__ */ new Map();
    const loadFont = (f) => {
      const k = f.family + "|" + f.style;
      let p = loaded3.get(k);
      if (!p) {
        p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
        loaded3.set(k, p);
      }
      return p;
    };
    for (const [index, op] of ops.entries()) {
      const comp = op.op === "createTree" ? componentRootOf(op.tree) : null;
      if (op.op !== "createTree" || !isObj14(op.tree) || typeof op.tree.key !== "string" && !comp) continue;
      const key = comp ? componentKey(comp.name) : String(op.tree.key);
      const what = comp ? "component '" + comp.name + "'" : "tree.key '" + key + "'";
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const first2 = seen.get(key);
      if (first2 !== void 0) {
        bad(comp ? "component '" + comp.name + "' is also made by ops[" + first2 + "]; one batch makes or updates a component once" : "tree.key '" + key + "' is also the key of ops[" + first2 + "]; one batch updates a result once");
        continue;
      }
      seen.set(key, index);
      const t = targets.get(index);
      if (!t) continue;
      const big = oversized(t.spec, "tree", []);
      if (big.length) {
        for (const m of big) bad(m);
        continue;
      }
      let root = null;
      if (comp) {
        const found = await existingComponent(comp.type, comp.name);
        if ("problem" in found) {
          bad(found.problem);
          continue;
        }
        if ("ours" in found && await loadPageOf(found.ours) && inDocument(found.ours)) root = found.ours;
      } else root = await findResult(key);
      if (!root) continue;
      const namedPage = op.page !== void 0 ? t.dest.page.node : null;
      if (namedPage && goneFrom(namedPage, bad, "page")) continue;
      const namedSection = op.section !== void 0 && t.dest.section ? t.dest.section.node : null;
      if (namedSection && goneFrom(namedSection, bad, "section")) continue;
      const on = pageHolding(root);
      if (op.page !== void 0 && on && on !== t.dest.page.node) {
        bad(what + ": its result " + label5(root) + " is on page '" + on.name + "', not '" + t.dest.page.name + "'; an update stays where the result is \u2014 " + leaveOut(op, ["page", "createPage", "section", "createSection"]));
        continue;
      }
      const inSection = root.parent && root.parent.type === "SECTION" ? root.parent : null;
      const s = t.dest.section;
      if (op.section !== void 0 && s && (!s.node || inSection !== s.node)) {
        const away = on && on !== t.dest.page.node ? on : null;
        const where = inSection ? " is in section '" + inSection.name + "'" + (away ? " on page '" + away.name + "'" : "") : " is not in a section";
        const named2 = s.node ? ", not '" + s.name + "'" : ", but `section` '" + s.name + "' would be a new section on " + (t.dest.page.current ? "the current page '" : "page '") + t.dest.page.name + "'";
        const same3 = !!inSection && s.name === inSection.name;
        const page = !s.node && inSection ? idLike(inSection.name) || !(on && onlyOne(inSection.name, on.findAllWithCriteria({ types: ["SECTION"] }), inSection) && (!away || onlyOne(away.name, figma.root.children, away))) ? ", or name its section by its id: `section: '" + inSection.id + "'`" + (op.createSection === true ? " with no `createSection`" : "") : away ? same3 ? ", or name its page: `page: '" + away.name + "'`" : ", or name its section and its page: `section: '" + inSection.name + "', page: '" + away.name + "'`" : same3 ? "" : ", or name its section: `section: '" + inSection.name + "'`" : "";
        bad(what + ": its result " + label5(root) + where + named2 + "; an update stays where the result is \u2014 " + leaveOut(op, ["section", "createSection"]) + page);
        continue;
      }
      const old = readOld(root, key);
      if (!old) {
        bad(what + ": the spec stored on its result " + label5(root) + " cannot be read; " + (comp ? "give the component another name to build it again" : "give the spec another key to build it again"));
        continue;
      }
      const plan = planUpdate(old, t.spec);
      const before = problems.length;
      for (const u of plan.unsure) {
        bad(u.path + (u.refs.length > 1 ? " could be any of " + u.refs.slice(0, 3).map(label5).join(", ") + (u.refs.length > 3 ? " and " + (u.refs.length - 3) + " more" : "") : " shares only its place with " + u.refs.map(label5).join("")) + ", and the designer changed " + (u.refs.length > 1 ? "one of them" : "it") + " by hand, so the update could put their edit on the wrong layer; send the spec sent last time again with a `handle` on each of these layers (it changes nothing), then send this one with the same handles");
      }
      const carried = /* @__PURE__ */ new Map();
      for (const [i, b] of plan.builds.entries()) {
        const from = b.replaces;
        if (!from || from.type !== "TEXT" || nodeKind(b.spec) !== "TEXT" || !b.was) continue;
        const c = carriedFrom(from, b.was, b.spec);
        if (c && "problem" in c) bad(b.path + ": " + label5(from) + " has to be built anew (" + (b.why || "it changed") + "), but " + c.problem + "; " + c.way + ", then send it again");
        else if (c) carried.set(i, c);
      }
      const legacy = [];
      for (const b of plan.builds) {
        const l = b.replaces ? legacyIn(b.replaces, key) : null;
        if (b.replaces && l) bad(b.path + ": " + label5(b.replaces) + " is built anew (its type, component, font or a dropped property changed), but " + label5(l) + " was stamped by an earlier version of the plugin that did not record node ids, so it cannot be told from a copy the designer made of it; delete it in Figma, then send the spec again");
      }
      plan.removals = plan.removals.filter((r) => {
        if (!legacyIn(r, key)) return true;
        legacy.push(r);
        return false;
      });
      for (const b of plan.builds) {
        if (!b.replaces) continue;
        const f = foreignIn(b.replaces, key);
        if (f) bad(b.path + ": " + label5(b.replaces) + " is built anew (its type, component, font or a dropped property changed), but it holds " + label5(f) + ", which this key did not build; move that layer out first");
      }
      for (const r of plan.removals) {
        const f = foreignIn(r, key);
        if (f) bad(what + ": " + label5(r) + " is no longer in the spec, but it holds " + label5(f) + ", which this " + (comp ? "component's spec" : "key") + " did not build; move that layer out, or keep the node in the spec");
      }
      const owner = root;
      const defs = comp && owner.type !== "FRAME" ? planDefs(owner, t.spec, t.refs, bad) : null;
      if (defs) {
        defs.wiring = planWiring(defs, plan.kept);
        const bound = new Map(defs.wiring.map((w) => [w.ref, w.stays]));
        for (const u of plan.updates) {
          const stays = bound.get(u.ref);
          if (!u.set || !stays) continue;
          if (stays.indexOf("characters") >= 0) delete u.set.text;
          if (stays.indexOf("visible") >= 0) delete u.set.hidden;
          if (!Object.keys(u.set).length) u.set = null;
        }
        for (const n of textsFollowing(defs)) {
          if (goneFrom(n, bad, "node", what + ": ")) continue;
          const fonts = n.fontName === figma.mixed ? n.getRangeAllFontNames(0, n.characters.length) : [n.fontName];
          for (const f of fonts) {
            const m = await loadFont(f);
            if (goneFrom(n, bad, "node", what + ": ")) break;
            if (m) bad(what + ": " + label5(n) + " follows a property whose default changes, and its " + m);
          }
        }
      }
      for (const u of plan.updates) {
        if (!u.font || u.ref.type !== "TEXT" || goneFrom(u.ref, bad, "node", u.path + ": ")) continue;
        const fonts = await fontsToKeep(u.ref);
        for (const f of fonts) {
          const m = await loadFont(f);
          if (goneFrom(u.ref, bad, "node", u.path + ": ")) break;
          if (m) bad(u.path + " (" + label5(u.ref) + "): it uses the " + m + ", so it cannot be changed");
        }
      }
      const patches = /* @__PURE__ */ new Map();
      for (const [i, u] of plan.updates.entries()) {
        if (!u.set) continue;
        if (goneFrom(u.ref, bad, "node", u.path + ": ")) continue;
        const say2 = (m) => bad(u.path + " (" + label5(u.ref) + "): " + m);
        const checked = checkPatch(u.set);
        if (checked.problems.length) {
          for (const m of checked.problems) say2(m);
          continue;
        }
        const p = await resolvePatchNode(u.ref, u.set, true, loadFont, say2, false, true);
        if (!p) continue;
        p.refs = t.refs;
        patches.set(i, p);
      }
      if (problems.length === before) t.update = { key, root, plan, patches, carried, ...comp && defs ? { component: { name: comp.name, defs } } : {}, ...legacy.length ? { notRemoved: legacy } : {} };
    }
    return { problems };
  }
  function checkRemoval(u, n) {
    if (!inDocument(n)) return;
    const f = foreignIn(n, u.key);
    if (f) throw new Error(label5(n) + " is to be removed (the spec with key '" + u.key + "' no longer has it), but it now holds " + label5(f) + ", which that key did not build; nothing was removed");
  }
  function touchedBy(u) {
    const out = /* @__PURE__ */ new Set([u.root.id]);
    for (const x of u.plan.updates) out.add(x.ref.id);
    for (const b of u.plan.builds) out.add(b.parent.id);
    for (const o of u.plan.orders) out.add(o.parent.id);
    for (const st of u.plan.stamps) out.add(st.ref.id);
    for (const h of u.plan.handles) out.add(h.ref.id);
    return out;
  }
  function changedBy(plan, key) {
    const out = [];
    for (const u of plan.updates) out.push(u.ref.id);
    for (const o of plan.orders) {
      const kept = [];
      for (const e of o.order) if ("ref" in e) kept.push(e.ref);
      const now = o.parent.children.filter((c) => kept.indexOf(c) >= 0);
      kept.forEach((n, i) => {
        if (now[i] !== n) out.push(n.id);
      });
    }
    const gone = (x) => {
      if (x.removed) return;
      if (keyBuilt(x, key)) out.push(x.id);
      if (x.type !== "INSTANCE" && "children" in x) for (const c of x.children) gone(c);
    };
    for (const r of plan.removals) gone(r);
    for (const b of plan.builds) if (b.replaces) gone(b.replaces);
    return out;
  }
  function mainsChangedBy(plan) {
    const at3 = [
      ...plan.updates.map((u) => u.ref),
      ...plan.builds.map((b) => b.parent),
      ...plan.orders.map((o) => o.parent),
      ...plan.removals.map((r) => r.removed ? null : r.parent)
    ];
    const out = [];
    for (const n of at3) {
      const c = n ? mainComponentOf(n) : null;
      if (c && out.indexOf(c) < 0) out.push(c);
    }
    return out;
  }
  async function keyedImpact(ops, own4, warn) {
    const steps2 = [];
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createTree" || !isObj14(op.tree)) continue;
      const comp = componentRootOf(op.tree);
      if (typeof op.tree.key !== "string" && !comp) continue;
      try {
        const checked = checkTree(op.tree);
        if (checked.problems.length || !checked.expanded) continue;
        const key = comp ? componentKey(comp.name) : String(op.tree.key);
        let root = null;
        if (comp) {
          const found = await existingComponent(comp.type, comp.name);
          if ("ours" in found && await loadPageOf(found.ours)) root = found.ours;
        } else root = await findResult(key);
        if (!root) continue;
        const old = readOld(root, key);
        if (!old) continue;
        const ids = /* @__PURE__ */ new Set();
        const plan = planUpdate(old, checked.expanded);
        for (const id of changedBy(plan, key)) if (!own4(id)) ids.add(id);
        const mains = comp ? [] : mainsChangedBy(plan);
        const follows = /* @__PURE__ */ new Set();
        for (const c of mains) for (const id of await followersOf({ component: c }, warn)) follows.add(id);
        steps2.push({ index, op: op.op, changedLayers: ids.size, ...mains.length ? { affects: { instances: follows.size } } : {} });
      } catch {
      }
    }
    return steps2;
  }
  function removalCount(u) {
    let n = 0;
    const count2 = (x) => {
      if (x.removed) return;
      if (keyBuilt(x, u.key)) n++;
      if (x.type !== "INSTANCE" && "children" in x) for (const c of x.children) count2(c);
    };
    for (const x of removalsOf(u)) if (inDocument(x)) count2(x);
    return n;
  }
  function removalsOf(u) {
    const out = u.plan.removals.slice();
    for (const b of u.plan.builds) if (b.replaces) out.push(b.replaces);
    return out;
  }
  var ALIGN_SELF = { min: "MIN", center: "CENTER", max: "MAX", stretch: "STRETCH" };
  var LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"];
  var PLACE_FIELDS = ["absolute", "grow", "alignSelf"];
  var BEFORE_FIELDS = [...PLACE_FIELDS, "clip"];
  var AFTER_FIELDS = ["sizeLimits", "strokesInLayout", "x", "y"];
  var EXTRA_LABELS = { clipsContent: "clipping", minWidth: "size limits", maxWidth: "size limits", minHeight: "size limits", maxHeight: "size limits", strokesIncludedInLayout: "strokes in the layout", x: "position", y: "position" };
  function applyExtras(n, s, fields2, only, variables, changes) {
    const todo = only.filter((f) => fields2.indexOf(f) >= 0);
    if (!todo.length) return;
    const w = watch(n);
    const kept = [];
    const limits = todo.indexOf("sizeLimits") >= 0;
    if (limits) {
      for (const k of LIMITS) if (k in n) addField(w, n, k, "size limits");
      addSize(w, n);
    }
    changes.push({
      applied: { id: n.id },
      kind: "updated node",
      what: "the place, clipping or size limits of " + label5(n),
      on: n,
      async restore(allowed2, _ours, pass = newRestorePass()) {
        w.decide(pass);
        for (const k of kept.slice().reverse()) if (!w.kept(k) && (k !== "clipsContent" || Reflect.get(n, k) !== fieldTo(w, k))) Reflect.set(n, k, fieldTo(w, k));
        if (limits) {
          const to = sizeTo(w, n);
          if ((n.width !== to.width || n.height !== to.height) && "resize" in n) n.resize(to.width, to.height);
          for (const k of ["width", "height"]) {
            const v = sizingTo(w, k);
            if (v !== void 0 && Reflect.get(n, sizingField(k)) !== v) Reflect.set(n, sizingField(k), v);
          }
        }
        for (const k of limits ? LIMITS : []) {
          if (!w.has(k) || w.kept(k)) continue;
          const id = w.to(k).bound;
          if (boundId(n, k) === id) continue;
          const v = id ? await figma.variables.getVariableByIdAsync(id) : null;
          stillToRestore(n);
          if (id && !allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
          n.setBoundVariable(k, v);
        }
        const parts = w.finish(pass);
        return parts.length ? keptSentence(label5(n), parts) : void 0;
      }
    });
    const put2 = (k, v) => {
      if (!(k in n)) return;
      if (Reflect.get(n, k) === v) return;
      addField(w, n, k, EXTRA_LABELS[k] || "place in the auto-layout");
      if (!Reflect.set(n, k, v)) throw new Error("cannot set " + k);
      kept.push(k);
    };
    const parent = n.parent;
    const onPage = !parent || parent.type === "PAGE";
    const inFlex = !!parent && "layoutMode" in parent && parent.layoutMode !== "NONE";
    for (const f of todo) {
      if (f === "absolute" && inFlex) put2("layoutPositioning", s.absolute === true ? "ABSOLUTE" : "AUTO");
      else if (f === "grow" && inFlex) put2("layoutGrow", s.grow !== void 0 ? s.grow : 0);
      else if (f === "alignSelf" && inFlex) put2("layoutAlign", s.alignSelf !== void 0 ? ALIGN_SELF[s.alignSelf] : "INHERIT");
      else if (f === "clip") put2("clipsContent", s.clip === true);
      else if (f === "sizeLimits") {
        for (const k of LIMITS) put2(k, s.sizeLimits && s.sizeLimits[k] !== void 0 ? s.sizeLimits[k] : null);
        for (const k of LIMITS) {
          const ref2 = s.tokens && s.tokens[k];
          const v = ref2 !== void 0 ? variables.get(ref2) : void 0;
          if (v && boundId(n, k) !== v.id) n.setBoundVariable(k, v);
        }
      } else if (f === "strokesInLayout") put2("strokesIncludedInLayout", s.strokesInLayout === true);
      else if ((f === "x" || f === "y") && s[f] !== void 0 && (onPage || !inFlex || s.absolute === true)) put2(f, s[f]);
    }
    w.settle();
  }
  var ALIGN_H = { left: "LEFT", center: "CENTER", right: "RIGHT", justified: "JUSTIFIED" };
  async function applyFont(n, from, to, consent2, changes) {
    const still = () => stillInDocument(n);
    const kept = await keepText(n, still);
    still();
    consent2();
    stillAsShown(n);
    const w = watch(n);
    for (const k of ["textAlignHorizontal", "textAlignVertical"]) if (k in n) addField(w, n, k, "alignment");
    addSize(w, n);
    const back = restoring(n, kept);
    changes.push({
      applied: { id: n.id },
      kind: "updated node",
      what: "the font of " + label5(n),
      on: n,
      async restore(allowed2, ours, pass = newRestorePass()) {
        w.decide(pass);
        const text = await back(allowed2, ours, pass);
        stillToRestore(n);
        for (const k of ["textAlignHorizontal", "textAlignVertical"]) if (w.has(k) && !w.kept(k) && n[k] !== fieldTo(w, k)) Reflect.set(n, k, fieldTo(w, k));
        const size2 = sizeTo(w, n);
        if (n.width !== size2.width || n.height !== size2.height) {
          const auto = n.textAutoResize;
          n.resize(size2.width, size2.height);
          if (n.textAutoResize !== auto) n.textAutoResize = auto;
        }
        const parts = w.finish(pass);
        return joined([...text ? [text] : [], ...parts.length ? [keptSentence(label5(n), parts)] : []]);
      }
    });
    const differs2 = (k) => JSON.stringify(from[k]) !== JSON.stringify(to[k]);
    if (differs2("family") || differs2("weight") || differs2("variationSettings")) {
      const { family, weight } = fontOf(to);
      const vs = to.variationSettings;
      n.fontName = vs && Object.keys(vs).length ? { family, style: weight, variationSettings: vs } : { family, style: weight };
    }
    if (differs2("size")) n.fontSize = to.size !== void 0 ? to.size : 12;
    if (differs2("lineHeight")) n.lineHeight = to.lineHeight ? LINE_HEIGHT(to.lineHeight) : { unit: "AUTO" };
    if (differs2("letterSpacing")) n.letterSpacing = to.letterSpacing ? LETTER_SPACING(to.letterSpacing) : { unit: "PERCENT", value: 0 };
    if (differs2("case")) n.textCase = to.case ? TEXT_CASE(to.case) : "ORIGINAL";
    if (differs2("decoration")) n.textDecoration = to.decoration ? DECORATION(to.decoration) : "NONE";
    if (differs2("align")) n.textAlignHorizontal = ALIGN_H[to.align || "left"];
    if (differs2("valign")) n.textAlignVertical = to.valign === "center" ? "CENTER" : to.valign === "bottom" ? "BOTTOM" : "TOP";
    kept.settle();
    w.settle();
    asLeft(n);
  }
  var childOf = (n, parent) => !n.removed && n.parent === parent;
  function arrange(parent, want) {
    for (const [i, n] of want.entries()) {
      if (!childOf(n, parent)) continue;
      if (parent.children[i] !== n) parent.insertChild(i, n);
    }
  }
  function applyOrder(o, built, replaced, allowed2, changes) {
    const parent = o.parent;
    const was = parent.children.slice();
    const nodes = [];
    const olds = [];
    for (const e of o.order) {
      const n = "ref" in e ? e.ref : built[e.build];
      if (n && childOf(n, parent)) nodes.push(n);
      const r = "build" in e ? replaced[e.build] : null;
      if (r && childOf(r, parent)) olds.push(r);
    }
    const seq3 = nodes.concat(olds);
    const slots = was.map((c, i) => seq3.indexOf(c) >= 0 ? i : -1).filter((i) => i >= 0);
    const want = was.slice();
    slots.forEach((slot, k) => {
      const n = seq3[k];
      if (n) want[slot] = n;
    });
    const putBack4 = () => {
      arrange(parent, was.filter((c) => childOf(c, parent)));
    };
    let left = null;
    const reordered = () => {
      if (!left) return false;
      const now = parent.children.filter((c) => (left || []).indexOf(c) >= 0);
      const then = left.filter((c) => now.indexOf(c) >= 0);
      return now.some((c, i) => c !== then[i]);
    };
    const change = {
      applied: { id: parent.id },
      kind: "reordered frame",
      what: "the order of the layers in " + label5(parent),
      on: parent,
      restore() {
        if (reordered()) return keptSentence(label5(parent), ["layer order"]);
        putBack4();
        return void 0;
      }
    };
    changes.push(change);
    try {
      arrange(parent, want);
      left = parent.children.slice();
    } catch (e) {
      if (allowed2()) {
        try {
          putBack4();
          changes.splice(changes.indexOf(change), 1);
        } catch {
        }
      }
      throw e;
    }
  }
  function restamp2(stamps, key, changes) {
    const was = stamps.map((s) => [s.ref, s.ref.getPluginData(SPEC_DATA), s.ref.getPluginData(ID_DATA)]);
    changes.push({
      applied: {},
      kind: "stored spec",
      what: "the spec stored on " + stamps.length + " node(s)",
      // A node deleted since took its stored spec with it: nothing to put back on it (its fields throw when read).
      restore() {
        for (const [n, v, id] of was) if (!n.removed) {
          n.setPluginData(SPEC_DATA, v);
          n.setPluginData(ID_DATA, id);
        }
      }
    });
    for (const s of stamps) stampNode(s.ref, key, s.spec);
  }
  async function applyUpdate(t, u, consent2, allowed2, changes) {
    const { plan, key } = u;
    const changed = [];
    if (u.component) stillAsShown(u.root);
    const unwired = u.component ? unwireGoing(u.component.defs, consent2, changes) : [];
    if (u.component) asLeft(u.root);
    for (const [i, up] of plan.updates.entries()) {
      const p = u.patches.get(i);
      stillInDocument(up.ref);
      if (p && up.extras.indexOf("clip") >= 0 && "clipsContent" in up.ref) p.clipWas = up.ref.clipsContent;
      stillAsShown(up.ref);
      if (up.extras.length) {
        consent2();
        applyExtras(up.ref, up.spec, up.extras, BEFORE_FIELDS, t.refs.variables, changes);
        asLeft(up.ref);
      }
      if (up.font && up.ref.type === "TEXT") {
        consent2();
        await applyFont(up.ref, up.font.from, up.font.to, consent2, changes);
        stillInDocument(up.ref);
      }
      if (p) {
        consent2();
        await applyPatch(p, consent2, allowed2, changes);
      }
      if (up.extras.length) {
        stillInDocument(up.ref);
        consent2();
        applyExtras(up.ref, up.spec, up.extras, AFTER_FIELDS, t.refs.variables, changes);
        asLeft(up.ref);
      }
      changed.push({ id: up.ref.id, ...up.spec.handle !== void 0 ? { handle: up.spec.handle } : {}, fields: up.fields });
    }
    const made2 = newMade(t.refs, t.clones);
    const built = [];
    for (const w of plan.byPlace) if (inDocument(w.ref)) t.landed.push(w.path + ": " + label5(w.ref) + " was taken for this child by its place alone (they share no words), and keeps what the designer changed on it by hand that the spec does not set; if it is another layer, give it a `handle`");
    for (const [i, b] of plan.builds.entries()) {
      consent2();
      const from = madeFrom(made2);
      stillAsShown(b.parent);
      const beside2 = inDocument(b.parent) ? b.parent.children.slice() : [];
      const n = await buildSubtree(b.spec, b.parent, made2, consent2, changes);
      const mine = madeNodes(made2, from);
      const owns = [n, ...mine];
      changes.push({ applied: { id: n.id }, kind: "created node", what: "the new node " + label5(n), on: n, made: true, owns, restore(_allowed, ours) {
        takeBack(owns, ours);
      } });
      stampAll(made2, key, from.pairs);
      if (guarded() && inDocument(b.parent)) {
        const now = b.parent.children.filter((c2) => beside2.indexOf(c2) >= 0);
        if (beside2.filter((c2) => now.indexOf(c2) >= 0).some((c2, k) => c2 !== now[k])) throw new ShownChanged(label5(b.parent) + " changed while the write was being applied");
        backFrom(b.parent, ["order", "order " + b.parent.id, "+"]);
      }
      const c = u.carried.get(i);
      const old = b.replaces;
      if (c && old && old.type === "TEXT" && n.type === "TEXT") {
        const still = () => {
          stillInDocument(old);
          stillInDocument(n);
          consent2();
          if (inDocument(b.parent)) backFrom(b.parent, [n.id]);
        };
        still();
        await carryOver(old, n, c, still);
        still();
        const kept2 = [...c.words !== void 0 ? ["the words " + quoted(c.words)] : [], ...c.colour ? ["the colour"] : [], ...c.name !== void 0 ? ["the name"] : []];
        t.landed.push(b.path + ": " + label5(n) + " was built anew (" + (b.why || "it changed") + ")" + (kept2.length ? " with " + (kept2.length > 1 ? kept2.slice(0, -1).join(", ") + " and " + kept2[kept2.length - 1] : kept2.join("")) + " the designer had given it by hand" : "") + (c.font ? (kept2.length ? "; " : ", and ") + "a font they had set by hand is not on it" : ""));
      }
      built.push(n);
    }
    for (const k of plan.kept) stillInDocument(k.ref);
    checkMade(made2);
    const replaced = plan.builds.map((b) => b.replaces);
    for (const o of plan.orders) {
      consent2();
      stillAsShown(o.parent);
      applyOrder(o, built, replaced, allowed2, changes);
      asLeft(o.parent);
    }
    if (plan.stamps.length) {
      consent2();
      restamp2(plan.stamps, key, changes);
    }
    consent2();
    upgradeStamps(plan, key, changes);
    let props = /* @__PURE__ */ new Map();
    let rewired = 0;
    if (u.component) {
      const root = u.root;
      if (root.type === "COMPONENT_SET" && built.length) {
        consent2();
        const size2 = { w: root.width, h: root.height };
        const at3 = root.children.map((c) => [c, c.x, c.y]);
        const sizing2 = root.layoutMode !== "NONE" ? { h: root.layoutSizingHorizontal, v: root.layoutSizingVertical } : null;
        changes.push({ applied: { id: root.id }, kind: "arranged set", what: "the variants' places in " + label5(root), on: root, restore() {
          for (const [c, x, y] of at3) if (!c.removed) {
            c.x = x;
            c.y = y;
          }
          if (root.width !== size2.w || root.height !== size2.h) root.resize(size2.w, size2.h);
          if (sizing2) {
            root.layoutSizingHorizontal = sizing2.h;
            root.layoutSizingVertical = sizing2.v;
          }
        } });
        arrangeVariants(root, t.spec, built.filter((n) => n.type === "COMPONENT" && n.parent === root));
      }
      stillAsShown(root);
      const synced = syncComponent(u.component.defs, unwired, made2.pairs, consent2, changes);
      asLeft(root);
      props = synced.props;
      rewired = synced.rewired;
    }
    const applied = { id: u.root.id, key };
    if (changed.length) applied.changed = changed;
    if (plan.builds.length) applied.created = createdCount(made2);
    const removed = removalCount(u);
    if (removed) applied.removed = removed;
    const kept = (u.notRemoved || []).filter((n) => inDocument(n));
    if (kept.length) applied.notRemoved = kept.map((n) => n.id);
    const reordered = plan.orders.filter((o) => o.order.every((e) => "ref" in e)).length;
    if (reordered) applied.reordered = reordered;
    const handles = {};
    for (const h of plan.handles) Object.defineProperty(handles, h.handle, { value: h.ref.id, enumerable: true, writable: true, configurable: true });
    for (const [h, id] of made2.handles) Object.defineProperty(handles, h, { value: id, enumerable: true, writable: true, configurable: true });
    if (Object.keys(handles).length) applied.handles = handles;
    const dropped = u.component ? u.component.defs.remove.length : 0;
    if (u.component) componentReply(applied, u.component.name, props, rewired);
    if (dropped && u.component) applied.propsRemoved = u.component.defs.remove.map((r) => r.name);
    if (!changed.length && !plan.builds.length && !removed && !plan.orders.length && !applied.handles && !props.size && !rewired && !dropped && !kept.length) applied.unchanged = true;
    return applied;
  }

  // src/rules.ts
  var SESSION_SALT = Math.random().toString(36).slice(2) + Date.now().toString(36);
  function inSource(n) {
    for (let a = n; a && a.type !== "PAGE" && a.type !== "DOCUMENT"; a = a.parent) {
      if (a.type === "COMPONENT" || a.type === "COMPONENT_SET") return true;
      if (a !== n && a.type === "INSTANCE") return true;
    }
    return false;
  }
  var pageOf3 = (n) => {
    let p = n.parent;
    while (p && p.type !== "PAGE") p = p.parent;
    return p && p.type === "PAGE" ? p : null;
  };
  async function loadPage(p) {
    if (typeof p.loadAsync === "function") await p.loadAsync();
  }
  async function layersIn(rule, bad, selected) {
    const scoped = await scopeLayers(rule, bad, selected);
    return goneAmong(scoped.hits.map((h) => h.node), bad, "layer") ? { hits: [] } : scoped;
  }
  async function scopeLayers(rule, bad, selected) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const walk = (n, page) => {
      if (n.type === "COMPONENT" || n.type === "COMPONENT_SET" || seen.has(n.id)) return;
      seen.add(n.id);
      out.push({ node: n, page });
      if (n.type === "INSTANCE") return;
      if ("children" in n) for (const k of n.children) walk(k, page);
    };
    const s = rule.scope;
    if (s === "selection") {
      let sel = figma.currentPage.selection.slice();
      if (selected) {
        sel = [];
        for (const id of selected) {
          let n = null;
          try {
            n = await nodeById(id);
          } catch {
            n = null;
          }
          if (n && n.type !== "PAGE" && n.type !== "DOCUMENT") sel.push(n);
        }
      }
      if (!sel.length) {
        bad('scope "selection": ' + (selected ? "the selected layers it looked in are gone" : 'nothing is selected in Figma \u2014 select the layers to look in, or use "page" or "file"'));
        return { hits: out };
      }
      if (goneAmong(sel, bad, "layer")) return { hits: out };
      for (const n of sel) if (!inSource(n)) walk(n, pageOf3(n) || figma.currentPage);
      return { hits: out, selection: sel.map((n) => n.id) };
    }
    let pages;
    if (s === void 0 || s === "page") pages = [figma.currentPage];
    else if (s === "file") pages = figma.root.children.slice();
    else {
      pages = [];
      const all = figma.root.children.slice();
      for (const ref2 of s) {
        const m = matchByName(ref2, all, (p) => p.name, (p) => [p.id]);
        if (m.kind === "one") {
          if (pages.indexOf(m.item) < 0) pages.push(m.item);
        } else if (m.kind === "many") bad("scope: page '" + ref2 + "' matches " + m.matches.length + " pages \u2014 name one by id: " + m.matches.slice(0, 3).map((p) => "'" + p.name + "' (" + p.id + ")").join(", "));
        else bad("scope: no page is named '" + ref2 + "'" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : ""));
      }
    }
    for (const p of pages) {
      if (goneFrom(p, bad, "page")) continue;
      try {
        await loadPage(p);
      } catch (e) {
        if (!goneFrom(p, bad, "page")) bad("page '" + p.name + "' could not be read (" + errMsg(e) + ")");
        continue;
      }
      if (goneFrom(p, bad, "page")) continue;
      for (const k of p.children) walk(k, p);
    }
    return { hits: out };
  }
  async function mainOf2(n) {
    try {
      return await n.getMainComponentAsync();
    } catch {
      return null;
    }
  }
  function ownersNow(main) {
    if (!main || removedWith(main)) return { live: [], retained: null };
    if (!inDocument(main)) return { live: [], retained: main };
    const set = main.parent;
    return { live: set && set.type === "COMPONENT_SET" ? [main, set] : [main], retained: null };
  }
  async function matchesOf(rule, layers, bad) {
    const w = rule.where;
    let variableId = null;
    if (w.variable !== void 0) {
      const pool = /* @__PURE__ */ new Map();
      for (const v of await figma.variables.getLocalVariablesAsync()) pool.set(v.id, v);
      const ids = /* @__PURE__ */ new Set();
      for (const h of layers) for (const id of boundVariableIds(h.node)) ids.add(id);
      for (const id of ids) {
        if (pool.has(id)) continue;
        let v = null;
        try {
          v = await figma.variables.getVariableByIdAsync(id);
        } catch {
          v = null;
        }
        if (v) pool.set(id, v);
      }
      if (goneAmong(layers.map((h) => h.node), bad, "layer")) return [];
      const m = matchByName(w.variable, [...pool.values()], (v) => v.name, (v) => [v.id, v.key]);
      if (m.kind === "one") variableId = m.item.id;
      else if (m.kind === "many") {
        bad("where.variable: '" + w.variable + "' matches " + m.matches.length + " variables \u2014 pass one's id or key: " + m.matches.slice(0, 3).map((v) => "'" + v.name + "' (" + v.id + ")").join(", "));
        return [];
      } else {
        bad("where.variable: no variable of this file, nor any a layer in " + describeScope(rule.scope) + " uses, is named '" + w.variable + "'" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : ""));
        return [];
      }
    }
    const owners = /* @__PURE__ */ new Map();
    let ownerId = null;
    if (w.instanceOf !== void 0) {
      const mains = /* @__PURE__ */ new Map();
      for (const h of layers) {
        if (h.node.type !== "INSTANCE") continue;
        mains.set(h.node.id, await mainOf2(h.node));
      }
      if (goneAmong(layers.map((h) => h.node), bad, "layer")) return [];
      const pool = /* @__PURE__ */ new Map();
      const retained = /* @__PURE__ */ new Map();
      for (const [id, main] of mains) {
        const now = ownersNow(main);
        owners.set(id, now.retained ? [now.retained] : now.live);
        for (const o of now.live) pool.set(o.id, o);
        if (now.retained) retained.set(now.retained.id, now.retained);
      }
      const ref2 = w.instanceOf;
      const byExact = (c) => c.id === ref2 || c.key === ref2;
      const kept = [...retained.values()].filter(byExact);
      const keptOne = kept.length === 1 && ![...pool.values()].some(byExact) ? kept[0] : void 0;
      const m = keptOne ? { kind: "one", item: keptOne } : matchByName(ref2, [...pool.values()], (c) => c.name, (c) => [c.id, c.key]);
      if (m.kind === "one") ownerId = m.item.id;
      else if (m.kind === "many") {
        bad("where.instanceOf: '" + w.instanceOf + "' matches " + m.matches.length + " components the instances in scope are of \u2014 pass one's id or key: " + m.matches.slice(0, 3).map((c) => "'" + c.name + "' (" + c.id + (c.remote ? ", a library's" : "") + ")").join(", "));
        return [];
      } else {
        bad("where.instanceOf: no instance in " + describeScope(rule.scope) + " is of a component named '" + w.instanceOf + "'" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : ""));
        return [];
      }
    }
    const out = [];
    for (const h of layers) {
      const n = h.node;
      if (w.name !== void 0 && !globMatch(w.name, n.name)) continue;
      if (w.text !== void 0 && (n.type !== "TEXT" || n.characters !== w.text)) continue;
      if (w.fill !== void 0) {
        const fills = "fills" in n ? n.fills : null;
        const hex2 = w.fill;
        if (!Array.isArray(fills) || !fills.some((p) => p.type === "SOLID" && p.visible !== false && solidMatches(p.color, p.opacity, hex2))) continue;
      }
      if (variableId !== null && !boundVariableIds(n).has(variableId)) continue;
      if (ownerId !== null) {
        const os = owners.get(n.id);
        if (!os || !os.some((o) => o.id === ownerId)) continue;
      }
      out.push(h);
    }
    return out;
  }
  function matchOf(op, hits) {
    const pages = [];
    const byPage = /* @__PURE__ */ new Map();
    for (const h of hits) {
      let row = byPage.get(h.page);
      if (!row) {
        row = { page: h.page.name, count: 0 };
        byPage.set(h.page, row);
        pages.push(row);
      }
      row.count++;
    }
    return {
      total: hits.length,
      pages,
      samples: hits.slice(0, RULE_SAMPLES).map((h) => ({ id: h.node.id, name: h.node.name, page: h.page.name })),
      token: ruleToken(op, hits.map((h) => h.node.id + "@" + h.page.id), SESSION_SALT),
      needsToken: hits.length > RULE_TOKEN_MIN
    };
  }
  async function resolveRuleOps(ops, mode = { kind: "submit" }) {
    const targets = /* @__PURE__ */ new Map();
    const matches = /* @__PURE__ */ new Map();
    const problems = [];
    const uses = [];
    const loaded3 = /* @__PURE__ */ new Map();
    const loadFont = (f) => {
      const key = f.family + "|" + f.style;
      let p = loaded3.get(key);
      if (!p) {
        p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
        loaded3.set(key, p);
      }
      return p;
    };
    for (const [index, op] of ops.entries()) {
      if (op.op !== "patchWhere") continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const rule = checkRule({ ...op }, "ops[" + index + "]").rule;
      const set = op.set;
      if (!rule || !isPatchSet(set)) {
        bad("the op did not pass its check");
        continue;
      }
      const before = problems.length;
      const shown4 = mode.kind === "approved" ? mode.expect.get(index) : void 0;
      const scoped = await layersIn(rule, bad, shown4 ? shown4.selection : void 0);
      const hits = await matchesOf(rule, scoped.hits, bad);
      if (problems.length > before) continue;
      const match = matchOf(op, hits);
      matches.set(index, match);
      const what = "its rule (" + describeWhere(rule.where) + ") matches ";
      if (hits.length > MAX_RULE_MATCHES) {
        bad(what + hits.length + " layers on " + describeScope(rule.scope) + ", over " + MAX_RULE_MATCHES + ": narrow it (another kind, a name) or its scope (pages, the selection)");
        continue;
      }
      if (mode.kind === "approved") {
        if (shown4 !== void 0 && shown4.token !== match.token) {
          bad("the layers its rule matches are not the ones the card showed (" + String(tokenCount(shown4.token)) + " then, " + hits.length + " now, or on other pages): send it again");
          continue;
        }
      } else if (mode.kind === "submit") {
        if (!hits.length) {
          bad(what + "no layer on " + describeScope(rule.scope) + ": nothing to change (a dry run shows what it matches)");
          continue;
        }
        if (op.token === void 0 && match.needsToken) {
          bad(what + hits.length + " layers (over " + RULE_TOKEN_MIN + "): dry-run the batch first (dryRun: true) and send this op again with the `token` its `match` gives");
          continue;
        }
        if (op.token !== void 0 && op.token !== match.token) {
          const was = tokenCount(op.token);
          const why = was === null ? "a token it did not give" : was === hits.length ? was + " then and now: other layers, or a token from before the plugin was reloaded or from another file" : was + " then, " + hits.length + " now";
          bad("the layers its rule matches changed since the dry run that gave its token (" + why + "): dry-run it again and send the new `token`");
          continue;
        }
      }
      const later2 = changesBefore(ops, index);
      const fontsLater = ops.slice(0, index).some((o) => o.op === "setVariable" || o.op === "createVariables");
      const resolved = [];
      const named2 = [];
      let misfits = 0;
      for (const h of hits) {
        const said2 = [];
        const t = await resolvePatchNode(h.node, set, later2, loadFont, (m) => {
          said2.push(m);
        }, fontsLater);
        if (t && !said2.length) {
          resolved.push(t);
          continue;
        }
        misfits++;
        if (named2.length < RULE_SAMPLES) named2.push((inDocument(h.node) ? "'" + h.node.name + "' " : "") + "(" + h.node.id + (h.page !== figma.currentPage && inDocument(h.page) ? ", page '" + h.page.name + "'" : "") + "): " + (said2.length ? said2.join("; ") : "cannot take this patch"));
      }
      if (misfits) {
        bad(misfits + " of the " + hits.length + " layers its rule matches cannot take this patch \u2014 narrow the rule (another kind, a name) or the scope: " + named2.join(" | ") + (misfits > named2.length ? " | \u2026" : ""));
        continue;
      }
      uses.push(...patchUses(index, set).map((u) => ({ ...u, op: op.op })));
      targets.set(index, { matches: resolved, match, ids: hits.map((h) => h.node.id), ...scoped.selection ? { selection: scoped.selection } : {} });
    }
    const r = uses.length ? await resolveRefs(uses, loadFont) : null;
    if (r) {
      problems.push(...r.problems);
      for (const t of targets.values()) for (const p of t.matches) p.refs = r.refs;
    }
    return { targets, problems, imports: r ? r.imports : async () => ({ problems: [], revoked: false }), importCount: r ? r.importCount : 0, matches };
  }
  async function ruleImpact(ops) {
    if (!ops.some((o) => o.op === "patchWhere")) return [];
    const { problems, matches } = await resolveRuleOps(ops, { kind: "dryRun" });
    const out = [];
    for (const [index, op] of ops.entries()) {
      if (op.op !== "patchWhere") continue;
      const said2 = problems.filter((p) => p.index === index).map((p) => p.message);
      const match = matches.get(index);
      out.push({ index, op: op.op, ...match ? { match } : {}, ...said2.length ? { problem: said2.join("; ") } : {} });
    }
    return out;
  }

  // src/bind.ts
  var bindsOf = (ops) => {
    const out = [];
    ops.forEach((op, i) => {
      if (op.op !== "createTree" || op.bind !== true) return;
      const c = checkTree(op.tree);
      if (!c.problems.length && c.expanded) out.push([i, c.expanded]);
    });
    return out;
  };
  async function bindTreeOps(ops, creates) {
    const out = /* @__PURE__ */ new Map();
    const todo = bindsOf(ops);
    if (!todo.length) return out;
    const table = await bindTable(creates, ops);
    for (const [i, spec] of todo) out.set(i, bindSpec(spec, table));
    return out;
  }
  async function bindImpact(ops, creates) {
    const steps2 = [];
    for (const [index, b] of await bindTreeOps(ops, creates)) {
      const { summary } = checkTree(b.spec);
      steps2.push({ index, op: "createTree", bind: bindCounts(b.outcome, summary.instances, summary.unbound) });
    }
    return steps2;
  }
  var getF4 = (o, k) => Reflect.get(o, k);
  function aliasId(x) {
    if (!x || typeof x !== "object" || getF4(x, "type") !== "VARIABLE_ALIAS") return null;
    const id = getF4(x, "id");
    return typeof id === "string" ? id : null;
  }
  function hexOfRgba(x) {
    if (!x || typeof x !== "object") return null;
    const r = getF4(x, "r"), g = getF4(x, "g"), b = getF4(x, "b"), a = getF4(x, "a");
    if (typeof r !== "number" || typeof g !== "number" || typeof b !== "number") return null;
    return formatHex({ r: r * 255, g: g * 255, b: b * 255, a: typeof a === "number" ? a : 1 });
  }
  function entryOf(ref2, name, type, x, scopes, candidate) {
    const base2 = candidate ? { ref: ref2, name, scopes } : { ref: ref2, name, scopes, candidate: false };
    const to = aliasId(x);
    if (to !== null) return { ...base2, aliasOf: to };
    if (type === "COLOR") {
      const hex2 = hexOfRgba(x);
      return hex2 === null ? null : { ...base2, value: hex2 };
    }
    return typeof x === "number" ? { ...base2, value: x } : null;
  }
  async function bindTable(creates, ops) {
    const colors = /* @__PURE__ */ new Map();
    const numbers = /* @__PURE__ */ new Map();
    const listFor = (t) => t === "COLOR" ? colors : t === "FLOAT" ? numbers : null;
    const defaults = /* @__PURE__ */ new Map();
    const defaultModeOf = async (collectionId) => {
      const known = defaults.get(collectionId);
      if (known !== void 0) return known;
      let c = null;
      try {
        c = await figma.variables.getVariableCollectionByIdAsync(collectionId);
      } catch {
        c = null;
      }
      if (!c) return null;
      defaults.set(collectionId, c.defaultModeId);
      return c.defaultModeId;
    };
    for (const c of await figma.variables.getLocalVariableCollectionsAsync()) defaults.set(c.id, c.defaultModeId);
    const locals = await figma.variables.getLocalVariablesAsync();
    const pending2 = [];
    const add = async (v, candidate) => {
      const list = listFor(v.resolvedType);
      if (!list || list.has(v.id)) return;
      const mode = await defaultModeOf(v.variableCollectionId);
      if (mode === null) return;
      const e = entryOf(v.id, v.name, v.resolvedType, v.valuesByMode[mode], v.scopes, candidate);
      if (!e) return;
      list.set(v.id, e);
      if (e.aliasOf !== void 0) pending2.push(e.aliasOf);
    };
    for (const v of locals) await add(v, !v.remote && !readsAsRef(v.name, "VariableID:"));
    const localNames = /* @__PURE__ */ new Map();
    for (const v of locals) localNames.set(v.name, (localNames.get(v.name) || 0) + 1);
    const targets = creates ? [...creates.targets.values()] : [];
    const plannedNames = /* @__PURE__ */ new Map();
    for (const t of targets) if (t.kind === "variables") {
      for (const r of t.rows) if (!r.existing) plannedNames.set(r.name, (plannedNames.get(r.name) || 0) + 1);
    }
    for (const t of targets) {
      if (t.kind !== "variables") continue;
      const coll = t.collection;
      const j = coll ? t.modes.findIndex((m) => m.modeId === coll.defaultModeId) : 0;
      for (const r of t.rows) {
        const list = listFor(r.type);
        if (!list) continue;
        const cell = j >= 0 ? r.values[j] : r.existing ? void 0 : r.values[0];
        const at3 = j >= 0 ? j : 0;
        if (cell === void 0) continue;
        if (!r.existing && readsAsRef(r.name, "VariableID:")) continue;
        const ref2 = r.existing ? r.existing.id : r.name;
        const unique = (r.existing !== null || !localNames.get(r.name) && plannedNames.get(r.name) === 1) && !readsAsRef(r.name, "VariableID:");
        const scopes = r.existing ? r.existing.scopes : ["ALL_SCOPES"];
        const base2 = unique ? { ref: ref2, name: r.name, scopes } : { ref: ref2, name: r.name, scopes, candidate: false };
        let e = null;
        if (typeof cell === "object") {
          const target = r.targets[at3];
          if (target && "row" in target) e = target.row.existing ? { ...base2, aliasOf: target.row.existing.id } : readsAsRef(target.row.name, "VariableID:") ? null : { ...base2, aliasOf: target.row.name };
          else if (target && creates) {
            const v = creates.refs.variables.get(target.ref);
            if (v) {
              e = { ...base2, aliasOf: v.id };
              pending2.push(v.id);
            }
          }
        } else if (r.type === "COLOR") {
          const hex2 = canonicalHex(cell);
          if (hex2 !== null) e = { ...base2, value: hex2 };
        } else if (typeof cell === "number") e = { ...base2, value: cell };
        if (e) list.set(ref2, e);
        else list.delete(ref2);
      }
    }
    const named2 = /* @__PURE__ */ new Map();
    for (const v of locals) if (!v.remote && byName(v.name, "VariableID:", localNames.get(v.name), plannedNames.get(v.name))) named2.set(v.id, v.name);
    for (let hops = 0; pending2.length && hops < 200; hops++) {
      const id = pending2.shift();
      if (id === void 0 || colors.has(id) || numbers.has(id)) continue;
      let v = null;
      try {
        v = await figma.variables.getVariableByIdAsync(id);
      } catch {
        v = null;
      }
      if (v) await add(v, false);
    }
    const styles = /* @__PURE__ */ new Map();
    const hasAxes = (st) => {
      const vs = getF4(st.fontName, "variationSettings");
      return !!vs && typeof vs === "object" && Object.keys(vs).length > 0;
    };
    const changesVariables = ops.some((o) => o.op === "setVariable") || targets.some((t) => t.kind === "variables" && t.rows.some((r) => r.existing !== null));
    const boundFields = (st) => {
      const bv = getF4(st, "boundVariables");
      return !!bv && typeof bv === "object" && Object.keys(bv).some((k) => getF4(bv, k) !== void 0 && getF4(bv, k) !== null);
    };
    const steady = (st) => !changesVariables || !boundFields(st);
    const plainParagraph = (st) => !hasAxes(st) && !st.paragraphIndent && !st.paragraphSpacing && !st.listSpacing && (st.leadingTrim === void 0 || st.leadingTrim === "NONE");
    const fileStyles = await figma.getLocalTextStylesAsync();
    const styleNames = /* @__PURE__ */ new Map();
    for (const st of fileStyles) {
      styleNames.set(st.name, (styleNames.get(st.name) || 0) + 1);
      if (!st.fontName || typeof st.fontSize !== "number" || !st.lineHeight || !st.letterSpacing || typeof st.textCase !== "string" || typeof st.textDecoration !== "string") continue;
      if (readsAsRef(st.name, "S:") || !plainParagraph(st) || !steady(st)) continue;
      styles.set(st.id, textStyleEntry(st.id, st.name, {
        family: st.fontName.family,
        style: st.fontName.style,
        size: st.fontSize,
        lineHeight: st.lineHeight,
        letterSpacing: st.letterSpacing,
        textCase: st.textCase,
        textDecoration: st.textDecoration
      }));
    }
    const plannedStyles2 = /* @__PURE__ */ new Map();
    for (const t of targets) if (t.kind === "styles") {
      for (const s of t.rows) if (s.row.kind === "text" && !s.existing) plannedStyles2.set(s.row.name, (plannedStyles2.get(s.row.name) || 0) + 1);
    }
    for (const t of targets) {
      if (t.kind !== "styles") continue;
      for (const s of t.rows) {
        if (s.row.kind !== "text") continue;
        const set = s.row.set;
        if (readsAsRef(s.row.name, "S:")) {
          if (s.existing) styles.delete(s.existing.id);
          continue;
        }
        const ref2 = s.existing ? s.existing.id : s.row.name;
        const tokens = set.tokens || {};
        const boundAny = Object.keys(tokens).some((k) => Reflect.get(tokens, k) !== void 0 && Reflect.get(tokens, k) !== null);
        const unique = s.existing !== null || !styleNames.get(s.row.name) && plannedStyles2.get(s.row.name) === 1;
        if (boundAny || !unique) {
          styles.delete(ref2);
          continue;
        }
        const was = s.existing && s.existing.type === "TEXT" ? s.existing : null;
        const paraSpacing = set.paragraphSpacing !== void 0 ? set.paragraphSpacing : was ? was.paragraphSpacing : 0;
        const paraIndent = set.paragraphIndent !== void 0 ? set.paragraphIndent : was ? was.paragraphIndent : 0;
        const restPlain = !was || steady(was) && !hasAxes(was) && !was.listSpacing && (was.leadingTrim === void 0 || was.leadingTrim === "NONE");
        if (paraSpacing || paraIndent || !restPlain) {
          styles.delete(ref2);
          continue;
        }
        const lh = set.lineHeight;
        const ls = set.letterSpacing;
        styles.set(ref2, textStyleEntry(ref2, s.row.name, {
          family: set.font !== void 0 ? set.font : was ? was.fontName.family : "Inter",
          style: set.weight !== void 0 ? set.weight : was ? was.fontName.style : "Regular",
          size: set.size !== void 0 ? set.size : was ? was.fontSize : 12,
          lineHeight: lh ? lh.unit === "auto" || lh.value === void 0 ? { unit: "AUTO" } : { unit: lh.unit === "px" ? "PIXELS" : "PERCENT", value: lh.value } : was ? was.lineHeight : { unit: "AUTO" },
          letterSpacing: ls ? { unit: ls.unit === "px" ? "PIXELS" : "PERCENT", value: ls.value } : was ? was.letterSpacing : { unit: "PERCENT", value: 0 },
          textCase: set.case !== void 0 ? set.case : was ? was.textCase : "ORIGINAL",
          textDecoration: set.decoration !== void 0 ? set.decoration : was ? was.textDecoration : "NONE"
        }));
      }
    }
    for (const st of fileStyles) if (byName(st.name, "S:", styleNames.get(st.name), plannedStyles2.get(st.name))) named2.set(st.id, st.name);
    const editedVars = /* @__PURE__ */ new Set(), editedStyles = /* @__PURE__ */ new Set();
    for (const o of ops) {
      if (o.op === "setVariable" && typeof o.variable === "string") editedVars.add(o.variable);
      if (o.op === "setStyle" && typeof o.style === "string") editedStyles.add(o.style);
    }
    if (editedVars.size) {
      const drop = (ref2) => {
        colors.delete(ref2);
        numbers.delete(ref2);
      };
      for (const v of locals) if (editedVars.has(v.id) || editedVars.has(v.name) || editedVars.has(v.key)) drop(v.id);
      editedVars.forEach(drop);
    }
    if (editedStyles.size) {
      for (const st of fileStyles) if (editedStyles.has(st.id) || editedStyles.has(st.name) || editedStyles.has(st.key)) styles.delete(st.id);
      editedStyles.forEach((ref2) => {
        styles.delete(ref2);
      });
    }
    const out = (ref2) => {
      const n = named2.get(ref2);
      return n === void 0 ? ref2 : n;
    };
    const paintStyles = await paintStyleTable(targets, editedStyles);
    const effectStyles = await effectStyleTable(targets, editedStyles);
    const renamed = (e) => e.aliasOf === void 0 ? { ...e, ref: out(e.ref) } : { ...e, ref: out(e.ref), aliasOf: out(e.aliasOf) };
    return {
      colors: [...colors.values()].map(renamed),
      numbers: [...numbers.values()].map(renamed),
      textStyles: [...styles.values()].map((s) => ({ ...s, ref: out(s.ref) })),
      paintStyles,
      effectStyles
    };
  }
  function styleCandidates(file, kind, targets, edited, entry) {
    const inFile = /* @__PURE__ */ new Map();
    for (const st of file) inFile.set(st.name, (inFile.get(st.name) || 0) + 1);
    const planned = /* @__PURE__ */ new Map();
    const changed = /* @__PURE__ */ new Set();
    for (const t of targets) {
      if (t.kind !== "styles") continue;
      for (const s of t.rows) {
        if (s.row.kind !== kind) continue;
        if (s.existing) changed.add(s.existing.id);
        else planned.set(s.row.name, (planned.get(s.row.name) || 0) + 1);
      }
    }
    const out = [];
    for (const st of file) {
      if (readsAsRef(st.name, "S:") || changed.has(st.id) || edited.has(st.id) || edited.has(st.name) || edited.has(st.key)) continue;
      const value = entry(st);
      if (value === null) continue;
      out.push({ ref: byName(st.name, "S:", inFile.get(st.name), planned.get(st.name)) ? st.name : st.id, name: st.name, value });
    }
    return out;
  }
  function plainColor(c) {
    const src = getF4(c, "sourceColor");
    if (src === void 0 || src === null) return true;
    if (typeof src !== "object" || getF4(src, "space") !== "SRGB") return false;
    const byte = (v) => typeof v === "number" ? Math.round(v * 255) : null;
    return byte(getF4(src, "r")) === byte(c.r) && byte(getF4(src, "g")) === byte(c.g) && byte(getF4(src, "b")) === byte(c.b);
  }
  async function paintStyleTable(targets, edited) {
    return styleCandidates(await figma.getLocalPaintStylesAsync(), "paint", targets, edited, (st) => {
      const paints3 = st.paints;
      const p = paints3.length === 1 ? paints3[0] : void 0;
      if (!p || p.type !== "SOLID" || p.visible === false || p.blendMode !== void 0 && p.blendMode !== "NORMAL") return null;
      if (p.boundVariables && p.boundVariables.color) return null;
      return hexOfRgba({ r: p.color.r, g: p.color.g, b: p.color.b, a: p.opacity === void 0 ? 1 : p.opacity });
    }).map((c) => ({ ref: c.ref, name: c.name, color: c.value }));
  }
  async function effectStyleTable(targets, edited) {
    return styleCandidates(await figma.getLocalEffectStylesAsync(), "effect", targets, edited, (st) => specEffects(st.effects)).map((c) => ({ ref: c.ref, name: c.name, effects: c.value }));
  }
  function specEffects(list) {
    if (!list.length) return null;
    const out = [];
    for (const e of list) {
      if (e.visible === false) return null;
      const bv = getF4(e, "boundVariables");
      if (bv && typeof bv === "object" && Object.keys(bv).some((k) => getF4(bv, k))) return null;
      if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
        if (e.blendMode !== void 0 && e.blendMode !== "NORMAL") return null;
        if (!plainColor(e.color)) return null;
        const color = hexOfRgba(e.color);
        if (color === null) return null;
        const base2 = { color, offset: { x: e.offset.x, y: e.offset.y }, radius: e.radius, spread: e.spread === void 0 ? 0 : e.spread };
        out.push(e.type === "DROP_SHADOW" ? { type: "drop_shadow", ...base2, ...e.showShadowBehindNode === true ? { behindNode: true } : {} } : { type: "inner_shadow", ...base2 });
      } else if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") {
        const kind = getF4(e, "blurType");
        if (kind !== void 0 && kind !== "NORMAL") return null;
        out.push({ type: e.type === "LAYER_BLUR" ? "layer_blur" : "background_blur", radius: e.radius });
      } else return null;
    }
    return out;
  }
  function byName(name, idPrefix, inFile, planned) {
    return inFile === 1 && !planned && !readsAsRef(name, idPrefix);
  }
  function readsAsRef(name, idPrefix) {
    return name.indexOf(idPrefix) === 0 || /^[0-9a-f]{40}$/i.test(name);
  }

  // src/swaps.ts
  var label6 = (n) => "'" + n.name + "' (" + n.id + ")";
  var quote = (s) => "'" + (s.length > 40 ? s.slice(0, 39) + "\u2026" : s) + "'";
  var kids = (n) => "children" in n && n.type !== "DOCUMENT" ? n.children : [];
  var has2 = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function putOwn2(o, k, v) {
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  function textsOf2(n, out = []) {
    if (n.type === "TEXT") out.push(n);
    for (const c of kids(n)) textsOf2(c, out);
    return out;
  }
  function within2(n, of) {
    for (let p = n; p; p = p.parent) if (p.id === of.id) return true;
    return false;
  }
  var wiredTo = (n, field2) => {
    const refs2 = "componentPropertyReferences" in n ? n.componentPropertyReferences : null;
    const k = refs2 ? refs2[field2] : void 0;
    return typeof k === "string" ? k : void 0;
  };
  function pairLayers(frame, comp, path, defs, p) {
    const fk = kids(frame), ck = kids(comp);
    for (let i = 0; i < fk.length; i++) {
      const f = fk[i], c = ck[i];
      if (!f) continue;
      const at3 = path.concat([i]);
      if (!c || c.type !== f.type && !(isBox(f) && isBox(c))) {
        lose(f, p);
        continue;
      }
      pairVisible(f, c, at3, defs, p);
      if (f.type === "TEXT" && c.type === "TEXT") {
        pairText(f, c, at3, defs, p);
        continue;
      }
      if (f.type === "INSTANCE" || c.type === "INSTANCE" || !("children" in f) || !("children" in c)) {
        const a = textsOf2(f).map((t) => t.characters), b = textsOf2(c).map((t) => t.characters);
        if (a.length !== b.length || a.some((x, j) => x !== b[j])) lose(f, p);
        else if (f.type === "INSTANCE" && c.type === "INSTANCE") p.nested.push([f, c]);
        continue;
      }
      pairLayers(f, c, at3, defs, p);
    }
  }
  var isBox = (n) => n.type === "FRAME" || n.type === "GROUP" || n.type === "COMPONENT" || n.type === "INSTANCE";
  function lose(f, p) {
    const t = textsOf2(f).map((x) => quote(x.characters)).filter((x) => x !== "''");
    p.lost.push(f.type === "TEXT" ? "text " + (t[0] || "''") : "layer '" + f.name + "' (" + f.type + ")" + (t.length ? " with text " + t.slice(0, 3).join(", ") + (t.length > 3 ? " and " + (t.length - 3) + " more" : "") : ""));
  }
  function pairVisible(f, c, at3, defs, p) {
    if (f.visible === c.visible) return;
    const key = wiredTo(c, "visible");
    const d = key !== void 0 && has2(defs, key) ? defs[key] : void 0;
    if (key !== void 0 && d && d.type === "BOOLEAN") {
      putOwn2(p.props, key, f.visible);
      p.carried.push(bare(key) + "=" + String(f.visible));
      return;
    }
    p.overrides.push({ path: at3, visible: f.visible });
    p.carried.push("'" + c.name + "' " + (f.visible ? "shown" : "hidden"));
  }
  function pairText(f, c, at3, defs, p) {
    if (f.characters === c.characters) return;
    const key = wiredTo(c, "characters");
    const d = key !== void 0 && has2(defs, key) ? defs[key] : void 0;
    p.carried.push("text '" + c.name + "': " + quote(f.characters));
    if (key !== void 0 && d && d.type === "TEXT") {
      putOwn2(p.props, key, f.characters);
      return;
    }
    p.overrides.push({ path: at3, characters: f.characters });
    const len = c.characters.length;
    const fonts = len > 0 ? c.getRangeAllFontNames(0, len) : c.fontName !== figma.mixed ? [c.fontName] : [];
    for (const fn of fonts) p.fonts.push(fn);
  }
  var bare = (k) => {
    const i = k.lastIndexOf("#");
    return i > 0 ? k.slice(0, i) : k;
  };
  function variantOf(node, comp, given) {
    const set = comp.type === "COMPONENT_SET" ? comp : comp.parent && comp.parent.type === "COMPONENT_SET" ? comp.parent : null;
    const owner = set ? set.name : comp.name;
    const defs = set ? set.componentPropertyDefinitions : comp.componentPropertyDefinitions;
    const props = {};
    const named2 = [];
    const pairs = variantPairs(node.name);
    for (const k of Object.keys(pairs)) {
      const d = has2(defs, k) ? defs[k] : void 0;
      const v2 = pairs[k];
      if (!d || d.type !== "VARIANT" || v2 === void 0 || (d.variantOptions || []).indexOf(v2) < 0) continue;
      putOwn2(props, k, v2);
      named2.push(k + "=" + v2);
    }
    const mapped = mapProps(given, defs, owner);
    if ("errors" in mapped) return { error: mapped.errors.join("; ") };
    for (const k of Object.keys(mapped.ok)) putOwn2(props, k, mapped.ok[k]);
    if (!set) return { main: comp, defs, props, owner, named: named2 };
    const start = comp.type === "COMPONENT" ? comp : set.defaultVariant;
    const v = variantFor(set, start, props, defs);
    if ("missing" in v) return { error: "component set '" + set.name + "' has no variant " + v.missing };
    return { main: v, defs, props, owner, named: named2 };
  }
  async function resolveSwapOps(ops) {
    const targets = /* @__PURE__ */ new Map();
    const problems = [];
    for (const [index, op] of ops.entries()) {
      if (op.op !== SWAP_OP) continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const nd = op.nodeId ? await nodeById(op.nodeId) : null;
      if (!nd) {
        bad("no node with id '" + String(op.nodeId) + "' (invalid or removed)");
        continue;
      }
      if (nd.type === "DOCUMENT" || nd.type === "PAGE") {
        bad(label6(nd) + " is a " + nd.type + "; a swap replaces a layer");
        continue;
      }
      const node = nd;
      const pg = pageHolding(node);
      if (pg) await pg.loadAsync();
      if (goneFrom(node, bad)) continue;
      if (node.type !== "FRAME" && node.type !== "GROUP") {
        bad(label6(node) + " is a " + node.type + "; a swap replaces a frame or a group built as a copy of the component" + (node.type === "INSTANCE" ? " (an instance already is one: swap its component in Figma)" : ""));
        continue;
      }
      const parent = node.parent;
      if (!parent || !("insertChild" in parent)) {
        bad(label6(node) + " has no parent to put the instance in");
        continue;
      }
      const own4 = removalProblem(node);
      if (own4) {
        bad(own4);
        continue;
      }
      const found = await componentInFile(String(op.component));
      if ("error" in found) {
        bad(found.error);
        continue;
      }
      if (goneFrom(node, bad)) continue;
      const comp = found.ok;
      if (within2(comp, node)) {
        bad("component " + label6(comp) + " is inside " + label6(node) + ", which the swap removes");
        continue;
      }
      if (within2(node, comp)) {
        bad(label6(node) + " is inside component " + label6(comp) + "; a component cannot hold an instance of itself");
        continue;
      }
      const v = variantOf(node, comp, op.props || {});
      if ("error" in v) {
        bad(v.error);
        continue;
      }
      const p = { props: {}, overrides: [], carried: v.named.slice(), lost: [], fonts: [], nested: [] };
      pairLayers(node, v.main, [], v.defs, p);
      for (const [f, c] of p.nested) {
        const a = await f.getMainComponentAsync(), b = await c.getMainComponentAsync();
        if (!a || !b || a.id !== b.id) lose(f, p);
      }
      for (const k of Object.keys(v.props)) putOwn2(p.props, k, v.props[k]);
      let fontProblem = null;
      for (const f of p.fonts) {
        try {
          await figma.loadFontAsync(f);
        } catch (e) {
          fontProblem = "font '" + f.family + " " + f.style + "' of the component's texts does not load: " + errMsg(e);
          break;
        }
      }
      if (fontProblem) {
        bad(fontProblem);
        continue;
      }
      if (goneFrom(node, bad) || goneFrom(v.main, bad, "component")) continue;
      const flex = "layoutMode" in parent && parent.layoutMode !== "NONE";
      const sizingH = "layoutSizingHorizontal" in node ? node.layoutSizingHorizontal : "FIXED";
      const sizingV = "layoutSizingVertical" in node ? node.layoutSizingVertical : "FIXED";
      const absolute = "layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE";
      const fill = { h: flex && !absolute && sizingH === "FILL", v: flex && !absolute && sizingV === "FILL" };
      const width = sizingH === "FIXED" && Math.abs(node.width - v.main.width) > 0.01 ? node.width : void 0;
      const height = sizingV === "FIXED" && Math.abs(node.height - v.main.height) > 0.01 ? node.height : void 0;
      const variant = v.main.parent && v.main.parent.type === "COMPONENT_SET" ? v.main.name : void 0;
      const existing = layersTaken(node).filter((n) => !createdThisSession(n.id)).length;
      const plan = {
        component: v.owner,
        ...variant ? { variant } : {},
        carried: p.carried,
        lost: p.lost,
        existing,
        ...width !== void 0 || height !== void 0 ? { resized: Math.round(width !== void 0 ? width : v.main.width) + "\xD7" + Math.round(height !== void 0 ? height : v.main.height) + ", the component is " + Math.round(v.main.width) + "\xD7" + Math.round(v.main.height) } : {}
      };
      targets.set(index, { node, main: v.main, props: p.props, overrides: p.overrides, ...width !== void 0 ? { width } : {}, ...height !== void 0 ? { height } : {}, fill, plan });
    }
    const list = [...targets];
    for (const [i, t] of list) {
      const outer = list.filter(([j, u]) => j !== i && within2(t.node, u.node))[0];
      if (outer) {
        problems.push({ index: i, op: SWAP_OP, message: label6(t.node) + " is inside " + label6(outer[1].node) + ", which ops[" + outer[0] + "] swaps; swap one of the two" });
        targets.delete(i);
      }
    }
    return { targets, problems };
  }
  function swapRemovals(targets) {
    const out = /* @__PURE__ */ new Map();
    for (const [i, t] of targets) out.set(i, { node: t.node });
    return out;
  }
  function layerAt(inst, path) {
    let n = inst;
    for (const i of path) {
      const k = kids(n)[i];
      if (!k) return null;
      n = k;
    }
    return n === inst ? null : n;
  }
  function applySwap(t, consent2, changes) {
    stillInDocument(t.node);
    stillInDocument(t.main, "component");
    const parent = t.node.parent;
    if (!parent || !("insertChild" in parent)) throw new Error(label6(t.node) + " has no parent to put the instance in");
    const own4 = removalProblem(t.node);
    if (own4) throw new Error(own4);
    consent2();
    const inst = t.main.createInstance();
    const keep2 = { h: inst.layoutSizingHorizontal, v: inst.layoutSizingVertical };
    markCreated(inst);
    const applied = { id: inst.id, swapped: t.node.id, carried: t.plan.carried.length, lost: t.plan.lost.length };
    changes.push({ applied, kind: "created node", what: "the instance '" + inst.name + "' (" + inst.id + ") made for " + label6(t.node), on: inst, made: true, owns: [inst], restore(_allowed, ours) {
      takeBack([inst], ours);
    } });
    parent.insertChild(parent.children.indexOf(t.node), inst);
    if (Object.keys(t.props).length) inst.setProperties(t.props);
    for (const o of t.overrides) {
      const n = layerAt(inst, o.path);
      if (!n) throw new Error("the instance of '" + t.main.name + "' has no layer at " + o.path.join("/") + " to carry over to");
      if (o.visible !== void 0) n.visible = o.visible;
      if (o.characters !== void 0) {
        if (n.type !== "TEXT") throw new Error("the instance's layer '" + n.name + "' is a " + n.type + ", not the text to carry over to");
        n.characters = o.characters;
      }
    }
    const flex = "layoutMode" in parent && parent.layoutMode !== "NONE";
    const absolute = "layoutPositioning" in t.node && t.node.layoutPositioning === "ABSOLUTE";
    if (absolute) inst.layoutPositioning = "ABSOLUTE";
    if (t.width !== void 0 || t.height !== void 0) {
      inst.resize(t.width !== void 0 ? t.width : inst.width, t.height !== void 0 ? t.height : inst.height);
      if (t.width === void 0 && inst.layoutSizingHorizontal !== keep2.h) inst.layoutSizingHorizontal = keep2.h;
      if (t.height === void 0 && inst.layoutSizingVertical !== keep2.v) inst.layoutSizingVertical = keep2.v;
    }
    if (t.fill.h) inst.layoutSizingHorizontal = "FILL";
    if (t.fill.v) inst.layoutSizingVertical = "FILL";
    if (!flex || absolute) {
      inst.x = t.node.x;
      inst.y = t.node.y;
    }
    if (!flex && "constraints" in t.node) inst.constraints = t.node.constraints;
    return applied;
  }
  async function swapImpact(ops) {
    const r = await resolveSwapOps(ops);
    const out = [];
    const problems = /* @__PURE__ */ new Map();
    for (const p of r.problems) {
      const was = problems.get(p.index);
      problems.set(p.index, was !== void 0 ? was + "; " + p.message : p.message);
    }
    for (const [index, op] of ops.entries()) {
      if (op.op !== SWAP_OP) continue;
      const p = problems.get(index);
      const t = r.targets.get(index);
      if (p !== void 0) out.push({ index, op: op.op, problem: p });
      else if (t) out.push({ index, op: op.op, swap: t.plan });
    }
    return out;
  }

  // src/creates.ts
  var isCreateOp = (op) => CREATE_OPS.indexOf(op.op) >= 0;
  var CreateFailed = class extends Error {
    constructor(index, reason) {
      super(errMsg(reason));
      this.index = index;
      this.reason = reason;
    }
  };
  var getF5 = (o, k) => Reflect.get(o, k);
  function aliasId2(x) {
    if (!x || typeof x !== "object" || getF5(x, "type") !== "VARIABLE_ALIAS") return null;
    const id = getF5(x, "id");
    return typeof id === "string" ? id : null;
  }
  var STYLE_TYPE = { paint: "PAINT", text: "TEXT", effect: "EFFECT" };
  var NEW_TEXT_FONT = { family: "Inter", style: "Regular" };
  async function resolveCreateOps(ops) {
    const targets = /* @__PURE__ */ new Map();
    const problems = [];
    const plan = { variables: [], styles: [] };
    const empty = { instances: /* @__PURE__ */ new Map(), variables: /* @__PURE__ */ new Map(), textStyles: /* @__PURE__ */ new Map(), paintStyles: /* @__PURE__ */ new Map(), effectStyles: /* @__PURE__ */ new Map(), components: /* @__PURE__ */ new Map() };
    const none = { targets, problems, plan, imports: async () => ({ problems: [], revoked: false }), importCount: 0, refs: empty };
    if (!ops.some(isCreateOp)) return none;
    const firstOther = ops.findIndex((o) => !isCreateOp(o));
    for (const [index, op] of ops.entries()) {
      if (firstOther >= 0 && index > firstOther && isCreateOp(op)) {
        problems.push({ index, op: op.op, message: op.op + " goes before every other op of a batch (it comes after ops[" + firstOther + "], a " + String(ops[firstOther] ? ops[firstOther].op : "") + "): move it first, so the ops after it can name what it makes" });
      }
    }
    let collections = [];
    let locals = [];
    if (ops.some((o) => o.op === "createVariables")) {
      collections = await figma.variables.getLocalVariableCollectionsAsync();
      locals = await figma.variables.getLocalVariablesAsync();
    }
    const allRows = [];
    const collectionOps = /* @__PURE__ */ new Map();
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createVariables") continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const { problems: shape, summary } = checkCreateVariables(op);
      if (shape.length) {
        bad("the table did not pass its check");
        continue;
      }
      const name = summary.collection;
      const named2 = collections.filter((c) => c.id === name || c.name === name);
      if (named2.length > 1) {
        bad("collection '" + name + "' matches " + named2.length + " local collections \u2014 pass one's id: " + named2.slice(0, 3).map((c) => "'" + c.name + "' (" + c.id + ")").join(", "));
        continue;
      }
      const coll = named2[0] || null;
      if (coll && coll.isExtension) {
        bad("collection '" + coll.name + "' extends another collection, whose modes and variables it takes: create them in that one");
        continue;
      }
      const key = coll ? coll.id : "\0" + name;
      const twice = collectionOps.get(key);
      if (twice !== void 0) {
        bad("ops[" + twice + "] writes the collection '" + name + "' too; send one table per collection in a batch");
        continue;
      }
      collectionOps.set(key, index);
      let ok = true;
      const modes = [];
      const unlisted = [];
      if (coll) {
        if (!summary.modes.length) {
          const only = coll.modes[0];
          if (coll.modes.length !== 1 || !only) {
            bad("'" + coll.name + "' has " + coll.modes.length + " modes (" + quoteList(coll.modes.slice(0, 3).map((m) => m.name)) + "): list them in `modes`, one value per mode in each row");
            continue;
          }
          modes.push({ name: only.name, modeId: only.modeId });
        } else {
          for (const m of summary.modes) {
            const hit = matchByName(m, coll.modes, (x) => x.name, (x) => [x.modeId]);
            if (hit.kind === "many") {
              bad("modes: '" + coll.name + "' has " + hit.matches.length + " modes named '" + m + "' \u2014 pass its modeId: " + hit.matches.slice(0, 3).map((x) => x.modeId).join(", "));
              ok = false;
              continue;
            }
            modes.push({ name: hit.kind === "one" ? hit.item.name : m, modeId: hit.kind === "one" ? hit.item.modeId : null });
          }
          const ids = modes.map((m) => m.modeId);
          for (const [i, id] of ids.entries()) if (id !== null && ids.indexOf(id) !== i) {
            bad("modes: two entries name the mode '" + String(modes[i] ? modes[i].name : id) + "'");
            ok = false;
          }
          for (const m of coll.modes) if (ids.indexOf(m.modeId) < 0) unlisted.push(m.modeId);
        }
      } else if (summary.modes.length) {
        for (const m of summary.modes) modes.push({ name: m, modeId: null });
      } else {
        modes.push({ name: "", modeId: null });
      }
      if (!ok) continue;
      const where = coll ? "in the collection '" + coll.name + "'" : "in the new collection '" + name + "'";
      const rows = [];
      for (const [i, row] of summary.rows.entries()) {
        const type = figmaType(row.type);
        const existing = coll ? locals.filter((v) => v.variableCollectionId === coll.id && v.name === row.name)[0] || null : null;
        if (existing && existing.resolvedType !== type) {
          bad("variables[" + i + "]: '" + row.name + "' is a " + existing.resolvedType.toLowerCase() + " variable in '" + (coll ? coll.name : name) + "', and a variable's type cannot change \u2014 give the " + row.type + " one another name");
          ok = false;
          continue;
        }
        const planned = existing ? null : { name: row.name, op: index, where, type, made: null };
        if (planned) plan.variables.push(planned);
        rows.push({ op: index, index: i, name: row.name, type, values: row.values, existing, targets: [], planned, variable: existing });
      }
      if (!ok) continue;
      allRows.push(...rows);
      targets.set(index, { kind: "variables", name, collection: coll, modes, unlisted, rows });
    }
    let localStyles = null;
    const styleOps = /* @__PURE__ */ new Map();
    for (const [index, op] of ops.entries()) {
      if (op.op !== "createStyles") continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const { problems: shape, rows } = checkCreateStyles(op);
      if (shape.length) {
        bad("the table did not pass its check");
        continue;
      }
      if (!localStyles) localStyles = [...await figma.getLocalPaintStylesAsync(), ...await figma.getLocalTextStylesAsync(), ...await figma.getLocalEffectStylesAsync()];
      const all = localStyles;
      const out = [];
      let ok = true;
      for (const [i, row] of rows.entries()) {
        const type = STYLE_TYPE[row.kind];
        const same3 = all.filter((st) => st.type === type && st.name === row.name);
        if (same3.length > 1) {
          bad("styles[" + i + "]: " + same3.length + " local " + row.kind + " styles are named '" + row.name + "' (" + same3.slice(0, 3).map((st) => st.id).join(", ") + "); rename all but one in Figma, or change one by id with setStyle");
          ok = false;
          continue;
        }
        const key = type + "\0" + row.name;
        const twice = styleOps.get(key);
        if (twice !== void 0 && twice !== index) {
          bad("styles[" + i + "]: ops[" + twice + "] writes the " + row.kind + " style '" + row.name + "' too");
          ok = false;
          continue;
        }
        styleOps.set(key, index);
        const existing = same3[0] || null;
        const planned = existing ? null : { name: row.name, op: index, where: "as a " + row.kind + " style", kind: type, made: null };
        if (planned) plan.styles.push(planned);
        out.push({ index: i, row, existing, refs: /* @__PURE__ */ new Map(), bound: [], planned });
      }
      if (ok) targets.set(index, { kind: "styles", rows: out });
    }
    const uses = [];
    const existingRows = /* @__PURE__ */ new Set();
    for (const r2 of allRows) if (r2.existing) existingRows.add(r2.existing.id);
    const lookup = (ref2, own4, use, bad) => {
      const mine = own4 === null ? void 0 : allRows.filter((r2) => r2.op === own4 && r2.name === ref2)[0];
      if (mine) return { row: mine };
      const rows = allRows.filter((r2) => r2.name === ref2 && r2.op !== own4);
      const inFile = locals.filter((v) => v.name === ref2 && !existingRows.has(v.id)).length;
      if (rows.length + inFile > 1) {
        bad(use.path + ": variable '" + ref2 + "' matches " + (rows.length + inFile) + " variables (" + rows.map((r2) => "a row of ops[" + r2.op + "]").concat(inFile ? [inFile + " in the file"] : []).join(", ") + ") \u2014 pass the one meant by key or id, or rename one");
        return null;
      }
      const row = rows[0];
      if (row) {
        if (row.op > use.index) {
          bad(use.path + ": '" + ref2 + "' is a row of ops[" + row.op + "], which runs after this op: put that table first");
          return null;
        }
        return { row };
      }
      uses.push(use);
      return { ref: ref2 };
    };
    const typeName = (t) => t === "FLOAT" ? "number" : t.toLowerCase();
    for (const [index, t] of targets) {
      const bad = (message) => {
        problems.push({ index, op: t.kind === "variables" ? "createVariables" : "createStyles", message });
      };
      if (t.kind === "variables") {
        for (const r2 of t.rows) {
          r2.targets = r2.values.map((v, j) => {
            if (typeof v !== "object") return void 0;
            const path = "variables[" + r2.index + "][" + (j + 2) + "].aliasOf";
            const found = lookup(v.aliasOf, index, { index, op: "createVariables", path, kind: "variable", ref: v.aliasOf, type: r2.type }, bad);
            if (found && "row" in found && found.row.type !== r2.type) {
              bad(path + ": '" + found.row.name + "' is a " + typeName(found.row.type) + " row, and '" + r2.name + "' a " + typeName(r2.type) + " one");
              return void 0;
            }
            return found || void 0;
          });
        }
        continue;
      }
      for (const s of t.rows) {
        for (const u of styleUses(index, "createStyles", s.row.set, "styles[" + s.index + "].set")) {
          const found = lookup(u.ref, null, u, bad);
          if (found && "row" in found && u.type && found.row.type !== u.type) {
            bad(u.path + ": '" + found.row.name + "' is a " + typeName(found.row.type) + " row, and this field takes a " + typeName(u.type) + " variable");
            continue;
          }
          if (found) s.refs.set(u.ref, found);
        }
      }
    }
    const loaded3 = /* @__PURE__ */ new Map();
    const loadFont = (f) => {
      const k = f.family + "|" + f.style;
      let p = loaded3.get(k);
      if (!p) {
        p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
        loaded3.set(k, p);
      }
      return p;
    };
    for (const [index, t] of targets) {
      if (t.kind !== "styles") continue;
      for (const s of t.rows) {
        if (s.row.kind !== "text") continue;
        const st = s.existing && s.existing.type === "TEXT" ? s.existing : null;
        const bv = st ? st.boundVariables || {} : {};
        if (st) {
          for (const field2 of Object.keys(bv)) {
            const a = bv[field2];
            if (!a) continue;
            let v = null;
            try {
              v = await figma.variables.getVariableByIdAsync(a.id);
            } catch {
              v = null;
            }
            if (v) s.bound.push({ field: field2, variable: v });
          }
        }
        const tok = s.row.set.tokens || {};
        if (bv.fontFamily || bv.fontStyle || bv.fontWeight || tok.fontFamily !== void 0 || tok.fontStyle !== void 0 || tok.fontWeight !== void 0) continue;
        const now = st ? st.fontName : NEW_TEXT_FONT;
        for (const f of [now, fontAfter(now, s.row.set)]) {
          const err = await loadFont(f);
          if (err) {
            problems.push({ index, op: "createStyles", message: "styles[" + s.index + "]: text style '" + s.row.name + "': its " + err + " (check `font` and `weight`)" });
            break;
          }
        }
      }
    }
    const r = await resolveRefs(uses, loadFont);
    problems.push(...r.problems);
    if (!problems.length) problems.push(...await loops(targets, allRows, r.refs));
    problems.sort((a, b) => a.index - b.index);
    return { targets, problems, plan, imports: r.imports, importCount: r.importCount, refs: r.refs };
  }
  async function loops(targets, rows, refs2) {
    const keyOf = (r) => r.existing ? "id:" + r.existing.id : "row:" + r.op + ":" + r.index;
    const byKey = /* @__PURE__ */ new Map();
    for (const r of rows) byKey.set(keyOf(r), r);
    const listedModes = /* @__PURE__ */ new Map();
    for (const [i, t] of targets) if (t.kind === "variables") listedModes.set(i, new Set(t.modes.map((m) => m.modeId).filter((m) => m !== null)));
    const fileEdges = async (id, skip) => {
      let v = null;
      try {
        v = await figma.variables.getVariableByIdAsync(id);
      } catch {
        v = null;
      }
      if (!v) return [];
      const out2 = [];
      for (const m of Object.keys(v.valuesByMode)) {
        if (skip.has(m)) continue;
        const a = aliasId2(v.valuesByMode[m]);
        if (a) out2.push("id:" + a);
      }
      return out2;
    };
    const edges = async (key) => {
      const r = byKey.get(key);
      if (!r) return key.indexOf("id:") === 0 ? fileEdges(key.slice(3), /* @__PURE__ */ new Set()) : [];
      const out2 = [];
      for (const t of r.targets) {
        if (!t) continue;
        if ("row" in t) out2.push(keyOf(t.row));
        else {
          const v = refs2.variables.get(t.ref);
          if (v) out2.push("id:" + v.id);
        }
      }
      if (r.existing) out2.push(...await fileEdges(r.existing.id, listedModes.get(r.op) || /* @__PURE__ */ new Set()));
      return out2;
    };
    const out = [];
    for (const start of rows) {
      if (!start.targets.some((t) => t !== void 0)) continue;
      const from = keyOf(start);
      const back = /* @__PURE__ */ new Map();
      const queue = [from];
      let found = null;
      while (queue.length && found === null) {
        const k = queue.shift();
        if (k === void 0) break;
        for (const n of await edges(k)) {
          if (n === from) {
            found = k;
            break;
          }
          if (back.has(n)) continue;
          back.set(n, k);
          queue.push(n);
        }
      }
      if (found === null) continue;
      const chain2 = [from];
      for (let k = found; k !== void 0 && k !== from; k = back.get(k)) chain2.splice(1, 0, k);
      const label9 = async (k) => {
        const r = byKey.get(k);
        if (r) return "'" + r.name + "'";
        let v = null;
        try {
          v = await figma.variables.getVariableByIdAsync(k.slice(3));
        } catch {
          v = null;
        }
        return v ? "'" + v.name + "'" : k.slice(3);
      };
      const names = [];
      for (const k of chain2.concat([from])) names.push(await label9(k));
      out.push({ index: start.op, op: "createVariables", message: "variables[" + start.index + "]: the aliases " + names.join(" \u2192 ") + " make a loop" });
      break;
    }
    return out;
  }
  function cellValue(v, target, refs2, type) {
    if (typeof v === "object") {
      const to = target === void 0 ? void 0 : "row" in target ? target.row.variable : refs2.variables.get(target.ref);
      if (!to) throw new Error("variable '" + v.aliasOf + "' was not resolved before the batch ran");
      return figma.variables.createVariableAlias(to);
    }
    if (type !== "COLOR") return v;
    const c = typeof v === "string" ? parseHexColor(v) : null;
    if (!c) throw new Error("'" + String(v) + "' is not a hex colour");
    return { r: c.r, g: c.g, b: c.b, a: c.a === void 0 ? 1 : c.a };
  }
  var copyValue = (x) => x && typeof x === "object" ? JSON.parse(JSON.stringify(x)) : x;
  var isAliasValue = (x) => typeof x === "object" && x !== null && "type" in x && x.type === "VARIABLE_ALIAS";
  var placeholder = (type) => type === "COLOR" ? { r: 0, g: 0, b: 0, a: 1 } : type === "FLOAT" ? 0 : type === "BOOLEAN" ? false : "";
  function modeRefused(what, e) {
    const msg = errMsg(e);
    return new Error("Figma refused " + what + ": " + msg + (/limit/i.test(msg) ? " (this file's Figma plan limits how many modes a collection has; send fewer modes, or move the file to a plan with more)" : ""));
  }
  function applyVariables(t, refs2, consent2, changes, clear, start) {
    let coll = t.collection;
    let made2 = false;
    const added = [];
    const createdVars = [];
    const kept = [];
    const cleared = [];
    const cells0 = /* @__PURE__ */ new Map();
    const applied = {};
    const change = {
      applied,
      kind: "created variable table",
      what: "the variables of the collection '" + t.name + "'",
      // A value the designer changed since stays, and is said (kept.ts); so does a collection this made that they have put
      // a variable of their own in, or changed a mode the table added to.
      async restore(allowed2, _ours, pass = newRestorePass()) {
        const check = () => {
          if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
        };
        const said2 = [];
        for (const w of cells0.values()) w.decide(pass);
        const mine = (v, modeId) => {
          const w = cells0.get(v);
          return !w || !w.has("mode:" + modeId) || !w.kept("mode:" + modeId);
        };
        const taken = createdVars.filter((v) => {
          const w = cells0.get(v);
          return !!w && Object.keys(v.valuesByMode).some((m) => w.has("mode:" + m) && w.kept("mode:" + m));
        });
        const own4 = new Set(createdVars.filter((v) => taken.indexOf(v) < 0).map((v) => v.id));
        const theirs = coll && made2 ? coll.variableIds.filter((id) => !own4.has(id)) : [];
        if (made2 && coll && !theirs.length) {
          check();
          coll.remove();
        } else {
          if (theirs.length) said2.push("the collection '" + t.name + "' stays: " + theirs.length + (theirs.length === 1 ? " variable" : " variables") + " in it " + (theirs.length === 1 ? "was" : "were") + " added or changed since");
          for (const k of kept.slice().reverse()) {
            check();
            if (k.value !== void 0 && taken.indexOf(k.v) < 0 && mine(k.v, k.modeId)) k.v.setValueForMode(k.modeId, k.value);
          }
          for (const v of createdVars.slice().reverse()) {
            if (taken.indexOf(v) >= 0) continue;
            check();
            v.remove();
          }
          for (const m of added.slice().reverse()) {
            check();
            if (!coll) continue;
            const now = coll.modes.filter((x) => x.modeId === m.id)[0];
            if (!now) continue;
            let used = now.name !== m.name;
            for (const [v, w] of cells0) if (w.has("mode:" + m.id) && w.kept("mode:" + m.id) && !own4.has(v.id)) used = true;
            for (const id of used ? [] : coll.variableIds) {
              const v = await figma.variables.getVariableByIdAsync(id);
              check();
              if (v && !own4.has(id) && !(cells0.get(v) && cells0.get(v).has("mode:" + m.id)) && !same2(v.valuesByMode[m.id], v.valuesByMode[coll.defaultModeId])) {
                used = true;
                break;
              }
            }
            if (used) said2.push("the mode '" + now.name + "' this batch added to '" + t.name + "' stays: it was changed since");
            else coll.removeMode(m.id);
          }
        }
        for (const k of cleared.slice().reverse()) {
          check();
          if (mine(k.v, k.modeId)) k.v.setValueForMode(k.modeId, k.value);
        }
        for (const [v, w] of cells0) {
          if (own4.has(v.id)) continue;
          const parts = w.finish(pass);
          if (parts.length) said2.push(keptSentence("the variable '" + v.name + "'", parts));
        }
        return joined(said2);
      }
    };
    changes.push(change);
    consent2();
    for (const other of clear) {
      for (const r of other.rows) {
        const v = r.existing;
        if (!v) continue;
        other.modes.forEach((m, j) => {
          if (m.modeId === null || r.values[j] === void 0) return;
          const old = copyValue(v.valuesByMode[m.modeId]);
          if (!isAliasValue(old) || old === void 0) return;
          consent2();
          try {
            v.setValueForMode(m.modeId, placeholder(r.type));
          } catch (e) {
            throw modeRefused("the value of '" + r.name + "' for mode '" + m.name + "'", e);
          }
          cleared.push({ v, modeId: m.modeId, value: old });
        });
      }
    }
    if (!coll) {
      coll = figma.variables.createVariableCollection(t.name);
      made2 = true;
    }
    const c = coll;
    applied.id = c.id;
    const ids = [];
    for (const [i, m] of t.modes.entries()) {
      if (m.modeId !== null) {
        ids.push(m.modeId);
        continue;
      }
      consent2();
      if (made2 && i === 0) {
        if (m.name && c.modes[0] && c.modes[0].name !== m.name) c.renameMode(c.defaultModeId, m.name);
        ids.push(c.defaultModeId);
        continue;
      }
      let id;
      try {
        id = c.addMode(m.name);
      } catch (e) {
        throw modeRefused("the mode '" + m.name + "' of '" + t.name + "'", e);
      }
      added.push({ id, name: m.name });
      ids.push(id);
    }
    for (const r of t.rows) {
      if (r.existing) continue;
      consent2();
      const v = figma.variables.createVariable(r.name, c, r.type);
      createdVars.push(v);
      r.variable = v;
      if (r.planned) r.planned.made = v;
    }
    const cells = [];
    const before = /* @__PURE__ */ new Map();
    for (const r of t.rows) {
      const v = r.variable;
      if (!v) throw new Error("variable '" + r.name + "' was not made");
      const was = r.existing ? start.get(r.existing) : void 0;
      before.set(r, r.existing ? was !== void 0 ? was : JSON.stringify(v.valuesByMode) : "");
      t.modes.forEach((m, j) => {
        const id = ids[j];
        if (id !== void 0 && r.values[j] !== void 0) cells.push({ r, v, modeId: id, mode: m.name, cell: j });
      });
      if (!r.existing && r.values[0] !== void 0) for (const id of t.unlisted) cells.push({ r, v, modeId: id, mode: "", cell: 0 });
    }
    const write = (c2, value) => {
      consent2();
      const old = copyValue(c2.v.valuesByMode[c2.modeId]);
      try {
        c2.v.setValueForMode(c2.modeId, value);
      } catch (e) {
        throw modeRefused("the value of '" + c2.r.name + "' for mode '" + (c2.mode || "the default") + "'", e);
      }
      kept.push({ v: c2.v, modeId: c2.modeId, value: old });
    };
    const aliasCells = [];
    for (const c2 of cells) {
      const value = c2.r.values[c2.cell];
      if (value === void 0) continue;
      if (typeof value === "object") {
        aliasCells.push(c2);
        if (isAliasValue(c2.v.valuesByMode[c2.modeId])) write(c2, placeholder(c2.r.type));
        continue;
      }
      write(c2, cellValue(value, c2.r.targets[c2.cell], refs2, c2.r.type));
    }
    for (const c2 of aliasCells) {
      const value = c2.r.values[c2.cell];
      if (value !== void 0) write(c2, cellValue(value, c2.r.targets[c2.cell], refs2, c2.r.type));
    }
    const outcome = [];
    for (const r of t.rows) {
      const v = r.variable;
      if (!v) throw new Error("variable '" + r.name + "' was not made");
      outcome.push([v.id, !r.existing ? "created" : JSON.stringify(v.valuesByMode) === before.get(r) ? "unchanged" : "updated"]);
    }
    for (const k of [...kept, ...cleared]) {
      let w = cells0.get(k.v);
      if (!w) {
        w = watch(k.v);
        cells0.set(k.v, w);
      }
      const mode = c.modes.filter((m) => m.modeId === k.modeId)[0];
      w.add({ key: "mode:" + k.modeId, label: "value" + (mode && c.modes.length > 1 ? " in mode '" + mode.name + "'" : ""), read: () => k.v.valuesByMode[k.modeId] });
    }
    for (const w of cells0.values()) w.settle();
    applied.result = made2 ? "created" : added.length ? "updated" : "unchanged";
    if (added.length && !made2) applied.modesAdded = added.map((m) => m.name);
    applied.rows = outcome;
    return applied;
  }
  async function applyStyles(t, refs2, consent2, changes) {
    const made2 = [];
    const edits = [];
    const applied = {};
    const change = {
      applied,
      kind: "created style table",
      what: "the styles of a createStyles table",
      async restore(allowed2, ours, pass) {
        const said2 = [];
        for (const e of edits.slice().reverse()) {
          const kept = await e.restore(allowed2, ours, pass);
          if (kept) said2.push(kept);
        }
        for (const st of made2.slice().reverse()) {
          if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
          st.remove();
        }
        return joined(said2);
      }
    };
    changes.push(change);
    const outcome = [];
    for (const s of t.rows) {
      consent2();
      let st = s.existing;
      if (!st) {
        st = s.row.kind === "paint" ? figma.createPaintStyle() : s.row.kind === "text" ? figma.createTextStyle() : figma.createEffectStyle();
        made2.push(st);
        st.name = s.row.name;
        if (s.planned) s.planned.made = st;
      }
      const variables = /* @__PURE__ */ new Map();
      for (const [ref2, target2] of s.refs) {
        const v = "row" in target2 ? target2.row.variable : refs2.variables.get(target2.ref);
        if (!v) throw new Error("variable '" + ref2 + "' was not resolved before the batch ran");
        variables.set(ref2, v);
      }
      const before = s.existing ? comparableStyle(st) : "";
      const target = { style: st, set: s.row.set, refs: { instances: /* @__PURE__ */ new Map(), variables, textStyles: /* @__PURE__ */ new Map(), paintStyles: /* @__PURE__ */ new Map(), effectStyles: /* @__PURE__ */ new Map(), components: /* @__PURE__ */ new Map() }, font: null, bound: s.bound };
      edits.push(await applyStyle(target, consent2));
      outcome.push([st.id, !s.existing ? "created" : comparableStyle(st) === before ? "unchanged" : "updated"]);
    }
    applied.rows = outcome;
    return applied;
  }
  var isRecord3 = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
  var own3 = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function comparableStyle(st) {
    const parsed = JSON.parse(styleSnapshot(st));
    if (!Array.isArray(parsed)) return JSON.stringify(parsed);
    const kept = parsed[0];
    const textBound = parsed[1];
    const drop = (o, bound) => {
      if (!isRecord3(bound)) return;
      for (const k of Object.keys(bound)) {
        if (k === "offsetX" || k === "offsetY") {
          const off = o.offset;
          if (isRecord3(off)) delete off[k === "offsetX" ? "x" : "y"];
          continue;
        }
        if (k === "fontFamily" || k === "fontStyle" || k === "fontWeight") {
          const f = o.fontName;
          if (isRecord3(f)) delete f[k === "fontFamily" ? "family" : "style"];
          continue;
        }
        if (own3(o, k)) delete o[k];
      }
    };
    if (isRecord3(kept)) {
      for (const list of [kept.paints, kept.effects]) {
        if (!Array.isArray(list)) continue;
        for (const item of list) if (isRecord3(item)) drop(item, item.boundVariables);
      }
      drop(kept, textBound);
    }
    return JSON.stringify(parsed);
  }
  var near5 = (a, b) => typeof a === "number" && Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(b));
  var nearChannel = (a, b) => typeof a === "number" && Math.abs(a - b) <= 0.5 / 255;
  function knownTarget(target, refs2) {
    if (!target) return null;
    if ("row" in target) return target.row.existing;
    return refs2.variables.get(target.ref) || null;
  }
  function variableRowChanges(t, r, refs2) {
    const v = r.existing;
    if (!v) return false;
    for (const [j, m] of t.modes.entries()) {
      const want = r.values[j];
      if (want === void 0 || m.modeId === null) continue;
      const now = v.valuesByMode[m.modeId];
      if (typeof want === "object") {
        const to = knownTarget(r.targets[j], refs2);
        if (!to || aliasId2(now) !== to.id) return true;
        continue;
      }
      if (aliasId2(now) !== null) return true;
      if (r.type === "COLOR") {
        const c = typeof want === "string" ? parseHexColor(want) : null;
        if (!c || typeof now !== "object" || now === null) return true;
        const a = c.a === void 0 ? 1 : c.a;
        if (!nearChannel(getF5(now, "r"), c.r) || !nearChannel(getF5(now, "g"), c.g) || !nearChannel(getF5(now, "b"), c.b) || !nearChannel(getF5(now, "a") === void 0 ? 1 : getF5(now, "a"), a)) return true;
        continue;
      }
      if (typeof want === "number" ? !near5(now, want) : now !== want) return true;
    }
    return false;
  }
  var boundId2 = (o, field2) => {
    const b = o && typeof o === "object" ? getF5(o, "boundVariables") : void 0;
    return b && typeof b === "object" ? aliasId2(getF5(b, field2)) : null;
  };
  function styleRowChanges(s, refs2) {
    const st = s.existing;
    if (!st) return false;
    const set = s.row.set;
    const varOf = (ref2) => knownTarget(s.refs.get(ref2), refs2);
    if (set.name !== void 0 && set.name !== st.name) return true;
    if (set.description !== void 0 && set.description !== st.description) return true;
    if (set.paints !== void 0) {
      if (st.type !== "PAINT") return true;
      const now = st.paints.filter((p) => p.visible !== false);
      if (now.length !== set.paints.length || now.length !== st.paints.length) return true;
      for (const [i, p] of set.paints.entries()) {
        const was = now[i];
        if (!was || was.type !== "SOLID" || p.type !== "solid" || was.blendMode !== void 0 && was.blendMode !== "NORMAL") return true;
        const ref2 = p.tokens && p.tokens.color;
        const want = solid(p.color === void 0 ? "#000000" : p.color, p.opacity);
        if (ref2 !== void 0) {
          const v = varOf(ref2);
          if (!v || boundId2(was, "color") !== v.id) return true;
        } else {
          if (boundId2(was, "color") !== null) return true;
          if (!nearChannel(was.color.r, want.color.r) || !nearChannel(was.color.g, want.color.g) || !nearChannel(was.color.b, want.color.b)) return true;
        }
        if (!nearChannel(was.opacity === void 0 ? 1 : was.opacity, want.opacity === void 0 ? 1 : want.opacity)) return true;
      }
    }
    if (set.effects !== void 0) {
      if (st.type !== "EFFECT") return true;
      if (st.effects.length !== set.effects.length) return true;
      for (const [i, e] of set.effects.entries()) {
        const was = st.effects[i];
        if (!was || was.visible === false || e.tokens && Object.keys(e.tokens).length || getF5(was, "boundVariables") && Object.keys(getF5(was, "boundVariables")).length) return true;
        const want = effectOf(e);
        if (was.type !== want.type || !near5(getF5(was, "radius"), getF5(want, "radius"))) return true;
        if (want.type === "DROP_SHADOW" || want.type === "INNER_SHADOW") {
          const w = was;
          if (!nearChannel(w.color.r, want.color.r) || !nearChannel(w.color.g, want.color.g) || !nearChannel(w.color.b, want.color.b) || !nearChannel(w.color.a, want.color.a) || !near5(w.offset.x, want.offset.x) || !near5(w.offset.y, want.offset.y) || !near5(w.spread === void 0 ? 0 : w.spread, want.spread === void 0 ? 0 : want.spread) || w.blendMode !== void 0 && w.blendMode !== "NORMAL") return true;
          if (want.type === "DROP_SHADOW" && getF5(w, "showShadowBehindNode") === true !== want.showShadowBehindNode) return true;
        }
      }
    }
    const text = set.font !== void 0 || set.weight !== void 0 || set.size !== void 0 || set.lineHeight !== void 0 || set.letterSpacing !== void 0 || set.case !== void 0 || set.decoration !== void 0 || set.paragraphSpacing !== void 0 || set.paragraphIndent !== void 0 || set.tokens !== void 0;
    if (text) {
      if (st.type !== "TEXT") return true;
      const bound = st.boundVariables || {};
      const isBound = (f) => !!bound[f];
      if (set.font !== void 0 || set.weight !== void 0) {
        if (isBound("fontFamily") || isBound("fontStyle") || isBound("fontWeight")) return true;
        const f = fontAfter(st.fontName, set);
        if (f.family !== st.fontName.family || f.style !== st.fontName.style) return true;
      }
      if (set.size !== void 0 && (isBound("fontSize") || !near5(st.fontSize, set.size))) return true;
      const lh = set.lineHeight;
      if (lh) {
        if (isBound("lineHeight")) return true;
        const now = st.lineHeight;
        if (lh.unit === "auto" ? now.unit !== "AUTO" : now.unit !== LINE_UNIT[lh.unit] || !near5(now.value, lh.value === void 0 ? 0 : lh.value)) return true;
      }
      const ls = set.letterSpacing;
      if (ls && (isBound("letterSpacing") || st.letterSpacing.unit !== LINE_UNIT[ls.unit] || !near5(st.letterSpacing.value, ls.value))) return true;
      if (set.case !== void 0 && st.textCase !== CASES[set.case]) return true;
      if (set.decoration !== void 0 && st.textDecoration !== DECORATIONS[set.decoration]) return true;
      if (set.paragraphSpacing !== void 0 && (isBound("paragraphSpacing") || !near5(st.paragraphSpacing, set.paragraphSpacing))) return true;
      if (set.paragraphIndent !== void 0 && (isBound("paragraphIndent") || !near5(st.paragraphIndent, set.paragraphIndent))) return true;
      const tok = set.tokens || {};
      for (const k of Object.keys(tok)) {
        const ref2 = tok[k];
        if (ref2 === void 0) continue;
        const a = bound[k];
        if (ref2 === null) {
          if (a) return true;
          continue;
        }
        const v = varOf(ref2);
        if (!v || !a || a.id !== v.id) return true;
      }
    }
    return false;
  }
  function updatedSources(t, refs2) {
    const out = [];
    if (t.kind === "variables") {
      for (const r of t.rows) if (r.existing && variableRowChanges(t, r, refs2)) out.push({ variable: r.existing });
    } else {
      for (const s of t.rows) if (s.existing && styleRowChanges(s, refs2)) out.push({ style: s.existing });
    }
    return out;
  }
  async function applyCreates(res, consent2, changes) {
    const rows = /* @__PURE__ */ new Map();
    const ordered = [...res.targets].sort((a, b) => a[0] - b[0]);
    const tables = ordered.map(([, t]) => t).filter((t) => t.kind === "variables");
    const start = /* @__PURE__ */ new Map();
    for (const t of tables) for (const r of t.rows) if (r.existing) start.set(r.existing, JSON.stringify(r.existing.valuesByMode));
    let first2 = true;
    for (const [index] of ordered) startOp(index);
    for (const [index, t] of ordered) {
      try {
        startOp(index, true);
        const clear = t.kind === "variables" && first2 ? tables : [];
        if (t.kind === "variables") first2 = false;
        rows.set(index, t.kind === "variables" ? applyVariables(t, res.refs, consent2, changes, clear, start) : await applyStyles(t, res.refs, consent2, changes));
        if (t.kind === "variables") for (const v of changesOf(index)) asLeft(v);
      } catch (e) {
        throw new CreateFailed(index, e);
      }
    }
    return rows;
  }
  async function createImpact(ops) {
    const res = await resolveCreateOps(ops);
    const steps2 = [];
    const warnings = [];
    const warn = (m) => {
      if (warnings.indexOf(m) < 0) warnings.push(m);
    };
    for (const [index, op] of ops.entries()) {
      if (!isCreateOp(op)) continue;
      const mine = res.problems.filter((p) => p.index === index);
      if (mine.length) {
        steps2.push({ index, op: op.op, problem: mine.map((p) => p.message).join("; ") });
        continue;
      }
      const t = res.targets.get(index);
      if (!t) continue;
      const plan = { create: [], update: [] };
      if (t.kind === "variables") {
        if (!t.collection) plan.create.push("collection '" + t.name + "'");
        t.modes.forEach((m, i) => {
          if (m.modeId === null && !(i === 0 && !t.collection)) plan.create.push("mode '" + m.name + "'");
        });
        for (const r of t.rows) (r.existing ? plan.update : plan.create).push(r.name);
      } else {
        for (const s of t.rows) (s.existing ? plan.update : plan.create).push(s.row.name);
      }
      const changed = updatedSources(t, res.refs);
      if (changed.length) {
        const nodes = /* @__PURE__ */ new Set();
        for (const f of await followersOfMany(changed, warn)) for (const id of f) nodes.add(id);
        steps2.push({ index, op: op.op, plan, affects: { nodes: nodes.size } });
        continue;
      }
      steps2.push({ index, op: op.op, plan });
    }
    return warnings.length ? { steps: steps2, warnings } : { steps: steps2 };
  }
  async function designImpact(ops) {
    const sources = await writeImpact(ops);
    const creates = await createImpact(ops);
    const components2 = await componentImpact(ops);
    const binds = ops.some((o) => o.op === "createTree" && o.bind === true) ? await bindImpact(ops, await resolveCreateOps(ops)) : [];
    let rules = [];
    if (ops.some((o) => o.op === "patchWhere")) {
      setBatchPlan((await resolveCreateOps(ops)).plan);
      try {
        rules = await ruleImpact(ops);
      } finally {
        setBatchPlan(null);
      }
    }
    const structure = [];
    if (ops.some((o) => o.op === "move" || o.op === "delete")) {
      for (const st of await structureImpact(ops)) structure.push(st.problem !== void 0 ? { index: st.index, op: st.op, problem: st.problem } : st.deletes ? { index: st.index, op: st.op, deletes: st.deletes } : { index: st.index, op: st.op });
    }
    const swaps = ops.some((o) => o.op === "replaceWithInstance") ? await swapImpact(ops) : [];
    const steps2 = [...sources.steps, ...creates.steps, ...components2, ...binds, ...rules, ...structure, ...swaps].sort((a, b) => a.index - b.index);
    const unread = [];
    for (const k of await keyedImpact(ops, createdThisSession, (m) => {
      unread.push(m);
    })) {
      const at3 = steps2.filter((x) => x.index === k.index)[0];
      if (at3) {
        if (k.changedLayers !== void 0) at3.changedLayers = k.changedLayers;
        if (k.affects) at3.affects = k.affects;
      } else steps2.push(k);
    }
    for (const s of await slotImpact(ops)) {
      const at3 = steps2.filter((x) => x.index === s.index)[0];
      if (at3 && s.slotsLeft) at3.slotsLeft = s.slotsLeft;
      else if (!at3) steps2.push(s);
    }
    steps2.sort((a, b) => a.index - b.index);
    const warnings = [...sources.warnings || [], ...creates.warnings || [], ...unread].filter((m, i, all) => all.indexOf(m) === i);
    return warnings.length ? { steps: steps2, warnings } : { steps: steps2 };
  }

  // src/review-reads.ts
  var SHOW_CAP = 200;
  function hexOf(c, opacity) {
    const h = (v) => {
      const s = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16);
      return s.length === 1 ? "0" + s : s;
    };
    const a = "a" in c ? c.a * (opacity === void 0 ? 1 : opacity) : opacity;
    return "#" + h(c.r) + h(c.g) + h(c.b) + (a !== void 0 && a < 1 ? h(a) : "");
  }
  function paintsOf2(p) {
    if (!Array.isArray(p)) return "mixed";
    return p.filter((x) => x.visible !== false).map((x) => x.type === "SOLID" ? { type: "solid", color: hexOf(x.color, x.opacity) } : { type: x.type === "IMAGE" ? "image" : x.type.toLowerCase() });
  }
  var isNum7 = (v) => typeof v === "number";
  function oldOf(node, field2, to) {
    const r = node;
    switch (field2) {
      case "name":
        return node.name;
      case "hidden":
        return !node.visible;
      case "opacity":
        return isNum7(r.opacity) ? r.opacity : void 0;
      case "text":
      case "runs":
        return node.type === "TEXT" ? node.characters : void 0;
      case "fills":
        return "fills" in node ? paintsOf2(r.fills) : void 0;
      case "strokes":
        return "strokes" in node ? paintsOf2(r.strokes) : void 0;
      case "radius":
        return isNum7(r.cornerRadius) ? r.cornerRadius : r.cornerRadius === figma.mixed ? "mixed" : void 0;
      case "box":
        return { w: Math.round(node.width), h: Math.round(node.height) };
      case "widthMode":
        return typeof r.layoutSizingHorizontal === "string" ? r.layoutSizingHorizontal.toLowerCase() : void 0;
      case "heightMode":
        return typeof r.layoutSizingVertical === "string" ? r.layoutSizingVertical.toLowerCase() : void 0;
      case "autoResize":
        return node.type === "TEXT" ? node.textAutoResize.toLowerCase() : void 0;
      case "layout": {
        if (typeof to !== "object" || to === null || !("layoutMode" in node)) return void 0;
        const f = node;
        const out = {};
        for (const k of Object.keys(to)) {
          if (k === "gap") out.gap = f.itemSpacing;
          else if (k === "padding") out.padding = [f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft];
          else return void 0;
        }
        return out;
      }
      default:
        return void 0;
    }
  }
  async function variableValue(v) {
    if (v === void 0) return void 0;
    if (typeof v === "object" && "type" in v && v.type === "VARIABLE_ALIAS") {
      let to = null;
      try {
        to = await figma.variables.getVariableByIdAsync(v.id);
      } catch {
        to = null;
      }
      return { aliasOf: to ? to.name : v.id };
    }
    if (typeof v === "object" && "r" in v) return hexOf(v);
    return v;
  }
  async function readBatch(list, t) {
    const warnings = [];
    const warn = (m) => {
      if (warnings.indexOf(m) < 0) warnings.push(m);
    };
    const ops = [];
    const canvas = new Canvas();
    const treeAfter = (i) => list.slice(i + 1).some((o) => o.op === "createTree");
    const loaded3 = async (n) => {
      const pg = n.type === "PAGE" ? n : pageHolding(n);
      if (pg) await pg.loadAsync();
    };
    const patched = async (i, n, set) => {
      const b = set.box;
      if (!b || typeof b !== "object" || !treeAfter(i)) return;
      await loaded3(n);
      const g = canvas.geometry(n);
      canvas.reshape(n, g.x, g.y, typeof b.w === "number" ? b.w : g.w, typeof b.h === "number" ? b.h : g.h);
    };
    for (const [i, op] of list.entries()) {
      const read = {};
      const ids = [];
      let source = false;
      let spot;
      let counted;
      const followed = /* @__PURE__ */ new Set();
      const add = (f) => {
        source = true;
        for (const id of f) {
          if (followed.has(id)) continue;
          followed.add(id);
          ids.push(id);
          if (counted) counted.push(id);
        }
        read.follows = followed.size;
      };
      const follow = async (from) => {
        source = true;
        add(await followersOf(from, warn));
      };
      let answered = WRITE_OPS[op.op].source === "never";
      const followMains = async (mains) => {
        answered = true;
        if (!mains.length) return;
        source = true;
        read.component = mains.map((c) => c.name).join("' and '");
        for (const c of mains) await follow({ component: c });
      };
      const followMainOf = async (n) => {
        const c = mainComponentOf(n);
        await followMains(c ? [c] : []);
      };
      const followRemoved = async (node) => {
        const holding2 = componentHolding(node.parent);
        await followMains(holding2 ? [holding2] : []);
        answered = false;
        const o = await mainsTaken(node, t.deletes.values(), t.moves, warn);
        answered = true;
        if (o.mains.length) add(o.follows);
        if (o.mains.length) read.component = [...holding2 ? [holding2] : [], ...o.mains].map((c) => c.name).join("' and '");
      };
      try {
        switch (op.op) {
          case "patch": {
            const p = t.patches.get(i);
            if (!p) break;
            read.name = p.node.name;
            ids.push(p.node.id);
            await followMainOf(p.node);
            const set = p.set;
            const old = {};
            for (const k of Object.keys(set)) {
              const v = oldOf(p.node, k, set[k]);
              if (v !== void 0) old[k] = v;
            }
            read.old = old;
            await patched(i, p.node, set);
            break;
          }
          // Every layer the rule matches (Show me selects them, up to SHOW_CAP); the old value of each field, shared by all
          // of them or "mixed".
          case "patchWhere": {
            const r = t.rules.get(i);
            if (!r) break;
            read.matched = r.match.total;
            read.pages = r.match.pages;
            for (const id of r.ids) ids.push(id);
            const set = r.matches[0] ? r.matches[0].set : {};
            const old = {};
            const mixed = [];
            for (const k of Object.keys(set)) {
              let shared2;
              let seen = "";
              let ok = true;
              for (const p of r.matches) {
                const v = oldOf(p.node, k, set[k]);
                if (v === void 0) {
                  ok = false;
                  break;
                }
                const key = JSON.stringify(v);
                if (seen === "") {
                  seen = key;
                  shared2 = v;
                } else if (key !== seen) {
                  mixed.push(k);
                  ok = false;
                  break;
                }
              }
              if (ok && seen !== "") old[k] = shared2;
            }
            read.old = old;
            if (mixed.length) read.mixed = mixed;
            for (const p of r.matches) await patched(i, p.node, p.set);
            break;
          }
          case "setFill":
          case "setText": {
            const n = op.nodeId ? await nodeById(op.nodeId) : null;
            if (!n || n.type === "PAGE" || n.type === "DOCUMENT") break;
            read.name = n.name;
            ids.push(n.id);
            await followMainOf(n);
            if (op.op === "setText" && n.type === "TEXT") read.old = { text: n.characters };
            if (op.op === "setFill" && "fills" in n) {
              const paints3 = paintsOf2(n.fills);
              const first2 = Array.isArray(paints3) ? paints3[0] : void 0;
              read.old = { fill: first2 && first2.color ? first2.color : Array.isArray(paints3) && !paints3.length ? "none" : "mixed" };
            }
            break;
          }
          case "setVariableMode":
          case "clearVariableMode": {
            const m = t.modes.get(i);
            if (m) {
              read.name = m.node.name;
              ids.push(m.node.id);
              await followMainOf(m.node);
            }
            break;
          }
          // The layer (or frame) it changes, what it has now, and the destinations by the names the file has.
          case "setReactions":
          case "setFlowStart":
          case "clearFlowStart": {
            const p = t.protos.get(i);
            if (!p) break;
            read.name = p.node.name;
            ids.push(p.node.id);
            if (p.kind === "reactions") {
              await followMainOf(p.node);
              read.old = { prototype: p.node.reactions.length };
              read.destinations = p.destNames.slice();
            } else read.old = { flow: p.was };
            break;
          }
          case "setVariable": {
            const v = t.variables.get(i);
            if (!v) break;
            read.name = v.variable.name;
            const old = {};
            for (const m of v.modes) old[m.name] = await variableValue(v.variable.valuesByMode[m.modeId]);
            read.old = old;
            await follow({ variable: v.variable });
            break;
          }
          case "setStyle": {
            const st = t.styles.get(i);
            if (!st) break;
            read.name = st.style.name;
            const old = {};
            for (const k of Object.keys(st.set)) {
              if (k === "paints" && st.style.type === "PAINT") old.paints = paintsOf2(st.style.paints);
              else {
                const v = Reflect.get(st.style, k);
                if (typeof v === "string" || typeof v === "number") old[k] = v;
              }
            }
            read.old = old;
            await follow({ style: st.style });
            break;
          }
          case "createTree": {
            const tt = t.trees.get(i);
            if (!tt) break;
            if (tt.update) {
              read.updates = tt.update.root.name;
              const root = tt.update.root;
              const changed2 = changedBy(tt.update.plan, tt.update.key);
              ids.push(root.id);
              for (const id of changed2) if (id !== root.id) ids.push(id);
              counted = changed2;
              answered = true;
              if (tt.update.component && (root.type === "COMPONENT" || root.type === "COMPONENT_SET")) await follow({ component: root });
              else await followMains(mainsChangedBy(tt.update.plan));
              const u = tt.update.plan.updates.filter((x) => x.ref === root)[0];
              if (u && treeAfter(i)) {
                const box = u.set && u.set.box;
                const moved = (f) => u.extras.indexOf(f) >= 0;
                const sx = tt.spec.x, sy = tt.spec.y;
                const g = canvas.geometry(root);
                canvas.reshape(
                  root,
                  moved("x") && sx !== void 0 ? sx : g.x,
                  moved("y") && sy !== void 0 ? sy : g.y,
                  box && box.w !== void 0 ? box.w : g.w,
                  box && box.h !== void 0 ? box.h : g.h
                );
              }
              break;
            }
            answered = true;
            const copied = tt.clones.get(tt.spec);
            const l = landing(canvas, tt.dest, tt.spec, copied ? copied.source : null);
            read.lands = l.lands;
            if (l.spot) spot = l.spot;
            break;
          }
          case "createFrame":
          case "createText": {
            const p = op.parentId ? await nodeById(op.parentId) : null;
            if (p && p.type !== "PAGE" && p.type !== "DOCUMENT") {
              read.parent = p.name;
              ids.push(p.id);
              if (mainComponentOf(p)) counted = [];
              await followMainOf(p);
            }
            answered = true;
            const into = op.parentId ? p : figma.currentPage;
            if (op.op === "createFrame" && into && treeAfter(i)) {
              await loaded3(into);
              const w = op.width, h = op.height;
              canvas.add(into, op.name || "Frame", w && h ? { x: 0, y: 0, width: w, height: h } : { x: 0, y: 0, width: 100, height: 100 });
            }
            break;
          }
          case "move": {
            const m = t.moves.get(i);
            if (m) {
              read.name = m.node.name;
              read.parent = m.parent.name;
              ids.push(m.node.id);
              await followMains(movedComponents(m));
              if (treeAfter(i)) {
                await loaded3(m.node);
                await loaded3(m.parent);
                canvas.move(m.node, m.parent);
              }
            }
            break;
          }
          // Every layer it takes (an instance as one): each counts toward the layer limit; the card says how many this
          // plugin session did not create (whether the batch waits for those is writes.ts's, from the resolved deletes).
          case "delete": {
            const d = t.deletes.get(i);
            if (d) {
              read.name = d.node.name;
              const taken = [...layersDeletedWith(d.node, t.moves)];
              for (const id of taken) ids.push(id);
              read.inside = taken.length - 1;
              const theirs = taken.filter((id) => !createdThisSession(id)).length;
              if (theirs) read.existing = theirs;
              await followRemoved(d.node);
            }
            break;
          }
          // The layer the swap removes, and every layer in it: each counts, as a delete's do; the plan says what is carried
          // over and what is lost (swaps.ts).
          case "replaceWithInstance": {
            const sw = t.swaps ? t.swaps.get(i) : void 0;
            if (sw) {
              read.name = sw.node.name;
              read.swap = sw.plan;
              for (const n of layersTaken(sw.node)) ids.push(n.id);
              await followRemoved(sw.node);
            }
            break;
          }
          // A create table makes new names and updates the ones the file has. An existing variable or style it gives
          // another value is a source edit, as setVariable and setStyle are: its followers are counted, and the batch waits.
          // A row that only matches what the file has changes nothing and follows nothing.
          case "createVariables":
          case "createStyles": {
            const ct = t.creates ? t.creates.targets.get(i) : void 0;
            if (!ct || !t.creates) break;
            const changed2 = updatedSources(ct, t.creates.refs);
            if (!changed2.length) break;
            read.updates = changed2.slice(0, 3).map((c) => "'" + ("variable" in c ? c.variable.name : c.style.name) + "'").join(", ") + (changed2.length > 3 ? " and " + (changed2.length - 3) + " more" : "");
            for (const f of await followersOfMany(changed2, warn)) add(f);
            break;
          }
          default: {
            const never = op.op;
            void never;
          }
        }
      } catch (e) {
        warn("what op " + i + " changes could not all be read (" + errMsg(e) + ")");
        if (!answered) source = true;
      }
      ops.push({ read, ids, source, ...spot ? { spot } : {}, ...counted ? { counted } : {} });
    }
    const changed = [];
    ops.forEach((o, i) => {
      const op = list[i];
      if (!op) return;
      if ((op.op === "createFrame" || op.op === "createText") && !o.counted) return;
      for (const id of o.counted || o.ids) changed.push(id);
    });
    return { ops, layers: countLayers(changed, createdThisSession), sourceEdits: ops.filter((o) => o.source).length, warnings };
  }
  async function selectAndZoom(ids) {
    const byPage = /* @__PURE__ */ new Map();
    for (const id of ids.slice(0, SHOW_CAP)) {
      let n = null;
      try {
        n = await nodeById(id);
      } catch {
        n = null;
      }
      if (!n || n.type === "PAGE" || n.type === "DOCUMENT" || !("visible" in n)) continue;
      let p = n.parent;
      while (p && p.type !== "PAGE") p = p.parent;
      if (!p || p.type !== "PAGE") continue;
      const list = byPage.get(p) || [];
      list.push(n);
      byPage.set(p, list);
    }
    const here = byPage.get(figma.currentPage);
    const first2 = here ? figma.currentPage : [...byPage.keys()][0];
    if (!first2) return 0;
    const nodes = byPage.get(first2) || [];
    if (first2 !== figma.currentPage) await figma.setCurrentPageAsync(first2);
    figma.currentPage.selection = nodes;
    figma.viewport.scrollAndZoomIntoView(nodes);
    return nodes.length;
  }
  async function panTo(spot) {
    const page = await nodeById(spot.pageId);
    if (page && page.type === "PAGE" && page !== figma.currentPage) await figma.setCurrentPageAsync(page);
    figma.viewport.center = { x: spot.x + 200, y: spot.y + 200 };
  }

  // ../bridge/src/review-picture.ts
  var PICTURE_MAX = 4;
  var PICTURE_W = 560;
  var PICTURE_H = 800;
  var PICTURE_UPSCALE = 2;
  var TALL_RATIO = 3;
  var PICTURE_BUDGET_MS = 8e3;
  var PICTURE_BYTES_MAX = 8 * 1024 * 1024;
  var PICTURE_SCAN_MS = 4e3;
  var PICTURE_EXPORT_MS = 4e3;
  var PICTURE_POLL_MS = 50;
  function pictureScale(w, h) {
    if (!(w >= 1) || !(h >= 1)) return 0;
    return Math.min(PICTURE_W / w, PICTURE_H / h, PICTURE_UPSCALE);
  }
  var tooTall = (w, h) => w > 0 && h > TALL_RATIO * w;
  function rankScreens(hits) {
    const count2 = /* @__PURE__ */ new Map();
    for (const id of hits) count2.set(id, (count2.get(id) || 0) + 1);
    const order = [...count2.keys()];
    const ranked = order.slice().sort((a, b) => (count2.get(b) || 0) - (count2.get(a) || 0) || order.indexOf(a) - order.indexOf(b));
    return { ids: ranked.slice(0, PICTURE_MAX), more: Math.max(0, ranked.length - PICTURE_MAX) };
  }
  var NO_PICTURE = {
    new: "New \u2014 not in the file before",
    unplanned: "Not drawn before the preview",
    deleted: "Deleted \u2014 only Undo in Figma brings it back",
    removed: "Removed by the re-send",
    gone: "Not in the file any more",
    hidden: "Hidden \u2014 nothing to draw",
    empty: "Too small to draw",
    failed: "Figma could not draw it",
    "over-budget": "Not drawn: over the picture's time or size limit",
    stopped: "Not drawn: the card moved on"
  };

  // src/review-picture.ts
  var isScene = (n) => !!n && n.type !== "PAGE" && n.type !== "DOCUMENT";
  function screenOf(n) {
    const chain2 = [n];
    let p = n.parent;
    while (isScene(p) && p.type !== "SECTION") {
      chain2.push(p);
      p = p.parent;
    }
    for (let i = chain2.length - 1; i >= 0; i--) {
      const c = chain2[i];
      if (c && !tooTall(c.width, c.height)) return c;
    }
    return n;
  }
  async function lookUp(id, stop, ms = PICTURE_EXPORT_MS) {
    if (stop() || ms <= 0) return null;
    let n = null;
    try {
      const got = await within3(nodeById(id).then((x) => ({ x })), stop, ms);
      if (!got) return null;
      n = got.x;
    } catch {
      n = null;
    }
    return { node: isScene(n) ? n : null };
  }
  async function screensOf(ids, stop, own4 = []) {
    const hits = [];
    const mine = new Set(own4);
    const looked = /* @__PURE__ */ new Set();
    const end2 = Date.now() + PICTURE_SCAN_MS;
    const over = () => stop() || Date.now() >= end2;
    for (const id of [...own4, ...ids]) {
      if (looked.has(id)) continue;
      if (over()) break;
      looked.add(id);
      const got = await lookUp(id, over, end2 - Date.now());
      const n = got ? got.node : null;
      if (n) hits.push(mine.has(id) ? id : screenOf(n).id);
    }
    const all = [];
    const seen = /* @__PURE__ */ new Set();
    for (const h of hits) if (!seen.has(h)) {
      seen.add(h);
      all.push(h);
    }
    return { ...rankScreens(hits), all };
  }
  async function layersOf2(ids, stop, start = Date.now()) {
    const out = [];
    const names = /* @__PURE__ */ new Map();
    let more = 0;
    for (const id of ids) {
      if (out.indexOf(id) >= 0) continue;
      if (out.length >= PICTURE_MAX) {
        more++;
        continue;
      }
      if (stop()) break;
      const got = await lookUp(id, stop, Math.min(PICTURE_EXPORT_MS, PICTURE_BUDGET_MS - (Date.now() - start)));
      if (!got) {
        if (stop()) break;
        out.push(id);
        continue;
      }
      if (got.node) {
        out.push(id);
        names.set(id, got.node.name);
      }
    }
    return { ids: out, names, more };
  }
  function hidden(n) {
    let x = n;
    while (isScene(x)) {
      if (x.visible === false) return true;
      x = x.parent;
    }
    return false;
  }
  function within3(p, stop, ms) {
    return new Promise((resolve, reject) => {
      let over = false;
      let timer;
      const started = Date.now();
      const late = () => stop() || Date.now() - started >= ms;
      const settle = () => {
        over = true;
        if (timer !== void 0) clearTimeout(timer);
      };
      const look = () => {
        timer = void 0;
        if (over) return;
        if (late()) {
          settle();
          resolve(null);
          return;
        }
        timer = setTimeout(look, PICTURE_POLL_MS);
      };
      p.then((v) => {
        if (over) return;
        settle();
        resolve(late() ? null : v);
      }, (e) => {
        if (over) return;
        settle();
        if (late()) resolve(null);
        else reject(e);
      });
      timer = setTimeout(look, PICTURE_POLL_MS);
    });
  }
  function drawnSize(n) {
    const b = "absoluteRenderBounds" in n ? n.absoluteRenderBounds : null;
    return b ? { w: b.width, h: b.height } : { w: n.width, h: n.height };
  }
  async function drawLayers(ids, stop, names = /* @__PURE__ */ new Map(), start = Date.now()) {
    const out = [];
    let bytes = 0;
    for (const id of ids) {
      if (stop()) {
        out.push({ id, name: names.get(id) || "", note: "stopped" });
        continue;
      }
      const left = () => Math.min(PICTURE_EXPORT_MS, PICTURE_BUDGET_MS - (Date.now() - start));
      const first2 = await lookUp(id, stop, left());
      if (!first2) {
        out.push({ id, name: names.get(id) || "", note: stop() ? "stopped" : "over-budget" });
        continue;
      }
      let n = first2.node;
      const name = n ? n.name : names.get(id) || "";
      const no = (note) => {
        out.push({ id, name, note });
      };
      const why = () => stop() ? "stopped" : Date.now() - start > PICTURE_BUDGET_MS || bytes >= PICTURE_BYTES_MAX ? "over-budget" : null;
      let w = why();
      if (w) {
        no(w);
        continue;
      }
      try {
        const page = n ? pageHolding(n) : null;
        if (page && await within3(page.loadAsync().then(() => true), stop, left()) === null) {
          no(stop() ? "stopped" : "over-budget");
          continue;
        }
        const again = await lookUp(id, stop, left());
        if (!again) {
          no(stop() ? "stopped" : "over-budget");
          continue;
        }
        n = again.node;
        w = why();
        if (w) {
          no(w);
          continue;
        }
        if (!n || !("exportAsync" in n)) {
          no("gone");
          continue;
        }
        if (hidden(n)) {
          no("hidden");
          continue;
        }
        const size2 = drawnSize(n);
        const scale = pictureScale(size2.w, size2.h);
        if (!scale) {
          no("empty");
          continue;
        }
        const png = await within3(n.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } }), stop, left());
        if (png === null) {
          no(stop() ? "stopped" : "over-budget");
          continue;
        }
        if (n.removed) {
          no("gone");
          continue;
        }
        if (bytes + png.byteLength > PICTURE_BYTES_MAX) {
          no("over-budget");
          continue;
        }
        bytes += png.byteLength;
        out.push({ id, name, png });
      } catch (e) {
        console.error("[export] could not draw '" + name + "' for the review picture:", e);
        no(n && n.removed ? "gone" : "failed");
      }
    }
    return out;
  }

  // src/toast.ts
  var lastError = null;
  function toast(text, error) {
    try {
      const h = figma.notify(text, error ? { error: true } : void 0);
      if (error) lastError = h && typeof h.cancel === "function" ? h : null;
    } catch (e) {
      console.error("[export] figma.notify failed:", e);
    }
  }
  function clearErrorToast() {
    const h = lastError;
    lastError = null;
    if (!h) return;
    try {
      h.cancel();
    } catch (e) {
      console.error("[export] could not take the toast down:", e);
    }
  }

  // src/review.ts
  var KEY2 = "reviewWrites";
  var saved = null;
  var loaded2 = (async () => {
    try {
      const v = await figma.clientStorage.getAsync(KEY2);
      saved = typeof v === "boolean" ? v : null;
    } catch (e) {
      console.error("[export] could not read the 'Review each change first' setting; it reads as on:", e);
      saved = null;
    }
  })();
  async function reviewWrites() {
    await loaded2;
    return saved !== false;
  }
  async function setReviewWrites(value) {
    await loaded2;
    saved = value;
    try {
      await figma.clientStorage.setAsync(KEY2, value);
    } catch (e) {
      console.error("[export] could not save the 'Review each change first' setting:", e);
    }
    return value;
  }
  var sinceApproval = 0;
  function layersSinceApproval() {
    return sinceApproval;
  }
  function countUnreviewed(n) {
    sinceApproval += n;
  }
  var BACK = { failed: null, gone: [], restored: 0 };
  function backNote(back) {
    if (!back.gone.length) return "it was put back";
    return (back.restored ? "it was put back, but " : "nothing of it was put back: ") + back.gone.join("; ");
  }
  function backState(back) {
    const n = back.gone.length;
    if (!n) return "Put back.";
    if (!back.restored) return "Nothing was put back: the layers it changed were deleted.";
    return "Put back, but " + n + (n === 1 ? " change went with a deleted layer." : " changes went with deleted layers.");
  }
  var bothBack = (a, b) => ({ failed: b.failed, gone: [...a.gone, ...b.gone], restored: b.restored });
  function failedAfter(failed, earlier) {
    if (!earlier || !earlier.gone.length) return failed;
    return carryKept(failed, { ...failed, error: (failed.error || "") + " (When a preview of it was put back earlier, " + earlier.gone.join("; ") + ".)" });
  }
  function backFailed(failed, card) {
    return landedResult(failedAfter(failed, card.back), card.landed);
  }
  var current4 = null;
  var seq = 0;
  var FINISHED_KEEP = 20;
  var FINISHED_MS = 30 * 6e4;
  var finished = /* @__PURE__ */ new Map();
  var last2 = null;
  function lastWrite() {
    return last2;
  }
  function waitingTicket() {
    return current4 ? current4.ticket : null;
  }
  function remember(ticket, r, unseen) {
    const outcome = r.refused ? r.refused : r.ok ? "applied" : "failed";
    const text = r.ok ? r.applied.length + " op(s) applied" : r.error || "not applied";
    last2 = { ...ticket ? { ticket } : {}, at: (/* @__PURE__ */ new Date()).toISOString(), outcome, text, ...unseen ? { unseen: true } : {} };
    if (!ticket) return;
    finished.set(ticket, { result: r, at: Date.now() });
    while (finished.size > FINISHED_KEEP) {
      const k = finished.keys().next().value;
      if (k === void 0) break;
      finished.delete(k);
    }
  }
  function rememberWrite(r) {
    remember(void 0, r, false);
  }
  var post2 = (m) => {
    try {
      figma.ui.postMessage(m);
    } catch (e) {
      console.error("[export] could not post to the window:", e);
    }
  };
  function openCard(input) {
    const ticket = "rv-" + ++seq + "-" + Math.random().toString(36).slice(2, 7);
    let settle = () => {
    };
    const outcome = new Promise((res) => {
      settle = res;
    });
    const card = { ticket, shown: ticket, showing: 1, input, state: "waiting", previewed: null, landed: { imported: 0, images: 0 }, back: null, chain: Promise.resolve(), queued: 0, picture: null, ending: false, closed: false, outcome, settle, done: false, waiters: [], idle: void 0, cap: void 0, opened: Date.now() };
    current4 = card;
    card.cap = setTimeout(() => endLater(card, { end: "timed-out" }), REVIEW_CARD_MAX_MS);
    postCard(card);
    clearErrorToast();
    toast("Design Twin: Claude Code wants to change this file \u2014 review it in the plugin window.");
    return card;
  }
  function postCard(card) {
    const input = card.input;
    const up = Date.now() - card.opened;
    const lines = input.lines.map((l, i) => {
      const s = input.shows[i];
      return { head: l.head, rows: l.rows, ...l.tail !== void 0 ? { tail: l.tail } : {}, ...s && s.ids.length ? { show: { n: s.ids.length, total: s.total } } : s && s.spot ? { show: { n: 0, total: 0, spot: true } } : {} };
    });
    post2({ type: "review", id: card.shown, lines, details: input.details, why: input.why, previewable: input.previewable, waitMs: up < 1e3 ? REVIEW_CARD_MAX_MS : Math.max(0, REVIEW_CARD_MAX_MS - up) });
    last2 = { ticket: card.ticket, at: (/* @__PURE__ */ new Date()).toISOString(), outcome: "waiting", text: input.lines.map(lineText).join("; ") };
    if (input.goes && (input.goes.deleted.length || input.goes.removed.length)) void drawGoes(card, input.goes);
  }
  function refresh(card, s) {
    card.input = { ...card.input, ...s.stale, why: s.stale.why || card.input.why };
    card.landed = mergeLanded(card.landed, s.landed);
    card.closed = false;
    card.shown = card.ticket + "/" + ++card.showing;
    card.picture = null;
    card.ending = card.queued > 0;
    postCard(card);
    const names = s.changed.slice(0, 3).join(", ") + (s.changed.length > 3 ? " and " + (s.changed.length - 3) + " more" : "");
    setState(card, "waiting", "Not applied: " + names + " changed while this card was up. It shows what the file has now \u2014 check it, then answer again." + (s.notes.length ? " What had started was taken back: " + s.notes.join("; ") + "." : ""));
  }
  function act(card, step) {
    card.queued++;
    card.chain = card.chain.then(async () => {
      card.queued--;
      if (card.done) return;
      try {
        await step();
      } catch (e) {
        console.error("[export] a review step failed:", e);
      }
    });
    return card.chain;
  }
  function endLater(card, e) {
    card.ending = true;
    return act(card, () => end(card, e));
  }
  function postEnd(card, e) {
    card.closed = true;
    post2({ type: "review-end", id: card.shown, end: e });
  }
  function setState(card, state, note) {
    card.state = state;
    post2({ type: "review-state", id: card.shown, state, ...note ? { note } : {} });
  }
  function finish2(card, r) {
    if (card.done) return;
    card.done = true;
    if (card.idle !== void 0) clearTimeout(card.idle);
    if (card.cap !== void 0) clearTimeout(card.cap);
    if (current4 === card) current4 = null;
    const seen = card.waiters.length > 0;
    remember(card.ticket, r, !seen);
    for (const w of card.waiters.splice(0)) w(r);
    card.settle(r);
  }
  async function end(card, e) {
    if (card.done) return;
    const msg = () => postEnd(card, e.end);
    if (e.end === "approved" || e.end === "kept") {
      let told = false;
      const approved = () => {
        if (told) return;
        told = true;
        msg();
      };
      let r2;
      if (e.end === "kept" && card.previewed) {
        approved();
        r2 = card.previewed.result;
        card.input.announce(r2);
      } else {
        setState(card, "busy", "Applying\u2026");
        try {
          r2 = await card.input.apply(card.landed, approved);
        } catch (e2) {
          r2 = landedResult({ ok: false, applied: [], error: "the approved write could not run: " + errMsg(e2) }, card.landed);
        }
        if ("stale" in r2) {
          refresh(card, r2);
          return;
        }
        approved();
      }
      sinceApproval = 0;
      finish2(card, r2);
      return;
    }
    const refusal = refusalFor(e);
    const p = card.previewed;
    if (p) {
      if (e.end === "edits-off" || !editsAllowedNow()) {
        msg();
        const r3 = landedResult({ ok: false, applied: p.result.applied, refused: "edits-off", error: "'Allow edits' was turned off while a preview of this write was on the canvas, so the preview stays applied (listed in `applied`); nothing was put back." }, card.landed);
        card.input.announce(r3, card.landed);
        finish2(card, r3);
        return;
      }
      setState(card, "busy", "Putting the preview back\u2026");
      const back = await p.putBack();
      card.previewed = null;
      msg();
      if (back.failed) {
        const f = backFailed(back.failed, card);
        card.input.announce(f, card.landed);
        finish2(card, f);
        return;
      }
      const r2 = landedResult({ ...refusal, error: (refusal.error || "") + " (A preview of it was on the canvas; " + backNote(card.back ? bothBack(card.back, back) : back) + ".)" }, card.landed);
      card.input.announce(r2, card.landed);
      finish2(card, r2);
      return;
    }
    msg();
    const earlier = card.back && card.back.gone.length ? { ...refusal, error: (refusal.error || "") + " (A preview of it was on the canvas; " + backNote(card.back) + ".)" } : refusal;
    const r = landedResult(earlier, card.landed);
    card.input.announce(r, card.landed);
    finish2(card, r);
  }
  function refusalFor(e) {
    if (e.end === "rejected") return { ok: false, applied: [], refused: "rejected", error: rejectedMessage(e.reason), ...e.reason !== void 0 ? { reason: e.reason } : {} };
    if (e.end === "edits-off" || e.end === "approved" || e.end === "kept") return { ok: false, applied: [], refused: "edits-off", error: EDITS_OFF_MESSAGE };
    return { ok: false, applied: [], refused: "unreviewed", unreviewed: e.end, error: unreviewedMessage(e.end, e.end === "expired" ? REVIEW_IDLE_MS : REVIEW_CARD_MAX_MS) };
  }
  function answerReview(id, action, reason) {
    const card = current4;
    if (!card || card.shown !== id) return;
    if (action === "apply" || action === "keep" || action === "reject") card.ending = true;
    void act(card, async () => {
      if (card.shown !== id) {
        if (!card.queued) card.ending = false;
        return;
      }
      if (action === "apply" || action === "keep") {
        await end(card, card.previewed ? { end: "kept" } : { end: "approved" });
        return;
      }
      if (action === "reject") {
        const said2 = reviewReason(reason);
        await end(card, { end: "rejected", ...said2 !== void 0 ? { reason: said2 } : {} });
        return;
      }
      if (action === "preview") {
        if (card.previewed || !card.input.previewable) {
          setState(card, card.state);
          return;
        }
        if (!editsAllowedNow()) {
          await end(card, { end: "edits-off" });
          return;
        }
        setState(card, "busy", "Drawing the before picture\u2026");
        const first2 = async () => {
          if (card.ending || card.done) return false;
          try {
            await beforePicture(card);
          } catch (e) {
            console.error("[export] could not draw the before picture:", e);
          }
          if (card.ending || card.done) return false;
          setState(card, "busy", "Putting it on the canvas\u2026");
          return true;
        };
        let p;
        try {
          p = await card.input.preview(card.landed, { first: first2, go: () => !card.ending && !card.done });
        } catch (e2) {
          p = { result: landedResult({ ok: false, applied: [], error: "the preview could not run: " + errMsg(e2) }, card.landed), putBack: async () => BACK, landed: card.landed };
        }
        if (p !== null && "stale" in p) {
          refresh(card, p);
          return;
        }
        if (p === null || p.skipped) {
          if (p && p.landed) card.landed = mergeLanded(card.landed, p.landed);
          card.picture = null;
          setState(card, "waiting");
          return;
        }
        if (!p.result.ok) {
          postEnd(card, "failed");
          const r = carryKept(p.result, { ...p.result, error: "The designer asked to preview this write on the canvas, and it failed: " + (p.result.error || "unknown error") });
          card.input.announce(r, p.landed);
          finish2(card, r);
          return;
        }
        card.previewed = p;
        if (p.landed) card.landed = mergeLanded(card.landed, p.landed);
        const ids = [];
        for (const s of card.input.shows) for (const x of s.ids) if (ids.length < SHOW_CAP) ids.push(x);
        for (const a of p.result.applied) if (a.id && ids.length < SHOW_CAP) ids.push(a.id);
        try {
          await selectAndZoom(ids);
        } catch (e) {
          console.error("[export] could not select the preview:", e);
        }
        setState(card, "previewing", "On the canvas now \u2014 everyone in this file can see it. Keep it, or put it back.");
        const preview = p;
        const pic = card.picture;
        void act(card, () => afterPicture(card, preview.made || [], preview, pic));
        return;
      }
      if (!card.previewed) {
        setState(card, card.state);
        return;
      }
      setState(card, "busy", "Putting it back\u2026");
      const back = await card.previewed.putBack();
      card.previewed = null;
      if (back.failed) {
        postEnd(card, "failed");
        const f = backFailed(back.failed, card);
        card.input.announce(f, card.landed);
        finish2(card, f);
        return;
      }
      card.back = card.back ? bothBack(card.back, back) : back;
      if (card.picture) {
        card.picture.putBack = true;
        postPicture(card);
      }
      setState(card, "waiting", backState(back) + " It still waits for your answer.");
    });
  }
  async function showLines(id, index) {
    const card = current4;
    if (!card || card.shown !== id) return "That review has ended.";
    const pick = index < 0 ? card.input.shows : card.input.shows.slice(index, index + 1);
    const ids = [];
    let total = 0;
    for (const s of pick) {
      for (const x of s.ids) if (ids.length < SHOW_CAP && ids.indexOf(x) < 0) ids.push(x);
      total += s.total;
    }
    if (!ids.length) {
      const spot = pick.map((s) => s.spot).find((s) => !!s);
      if (!spot) return "Nothing to show: it changes no layer that exists yet.";
      await panTo(spot);
      return "Not built yet \u2014 this is where it will land.";
    }
    const n = await selectAndZoom(ids);
    return n ? "Showing " + n + (total > n ? " of " + total : "") + " layer" + (n === 1 ? "" : "s") + "." : "Those layers are not in the file any more.";
  }
  function endReviews(e) {
    const card = current4;
    if (card) void endLater(card, { end: e });
  }
  function holdOf(holdMs) {
    return typeof holdMs === "number" && Number.isFinite(holdMs) ? Math.max(0, Math.min(REVIEW_HOLD_MAX_MS, holdMs)) : REVIEW_HOLD_MS;
  }
  function waited(card) {
    const s = Math.round((Date.now() - card.opened) / 1e3);
    return s >= 60 ? Math.round(s / 60) + " min" : s + " s";
  }
  function pending(card) {
    return { pending: true, ticket: card.ticket, why: card.input.why, waited: waited(card), note: pendingNote(card.ticket, REVIEW_IDLE_MS) };
  }
  function hold(card, holdMs) {
    if (card.idle !== void 0) {
      clearTimeout(card.idle);
      card.idle = void 0;
    }
    return new Promise((resolve) => {
      let timer;
      const got = (r) => {
        if (timer !== void 0) clearTimeout(timer);
        resolve(r);
      };
      card.waiters.push(got);
      timer = setTimeout(() => {
        const i = card.waiters.indexOf(got);
        if (i >= 0) card.waiters.splice(i, 1);
        if (!card.done && !card.waiters.length) card.idle = setTimeout(() => endLater(card, { end: "expired" }), REVIEW_IDLE_MS);
        resolve(pending(card));
      }, holdMs);
    });
  }
  function holdNew(card, holdMs) {
    return hold(card, holdMs);
  }
  function outcomeOf(card) {
    return card.outcome;
  }
  async function answerTicket(ticket, holdMs, cancel) {
    const card = current4 && current4.ticket === ticket ? current4 : null;
    if (card && !card.done) {
      if (cancel) void endLater(card, { end: "withdrawn" });
      return hold(card, holdMs);
    }
    const f = finished.get(ticket);
    if (f && Date.now() - f.at <= FINISHED_MS) {
      if (last2 && last2.ticket === ticket && last2.unseen) {
        const seen = { ...last2 };
        delete seen.unseen;
        last2 = seen;
      }
      return f.result;
    }
    throw new Error("No write is waiting under ticket '" + ticket + "' in this file: it ended more than " + Math.round(FINISHED_MS / 6e4) + " min ago, or the plugin window was closed or reloaded since (that drops a waiting card and applies nothing \u2014 a preview that was on the canvas stays). Read the file before sending the ops again.");
  }
  var side = (d) => d.png ? { png: d.png } : { note: NO_PICTURE[d.note || "failed"] };
  function postPicture(card, pic = card.picture) {
    if (!pic || pic !== card.picture || card.done || card.closed || current4 !== card) return;
    const rows = pic.ids.map((id) => ({ name: pic.names.get(id) || "", before: pic.before.get(id) || {}, after: pic.after.get(id) || {} }));
    const m = { type: "review-picture", id: card.shown, kind: pic.kind, rows, more: pic.more, drawing: pic.drawing, putBack: pic.putBack };
    post2(m);
  }
  async function beforePicture(card) {
    const start = Date.now();
    const ids = card.input.pictureIds ? card.input.pictureIds.slice() : [];
    if (!card.input.pictureIds) for (const s of card.input.shows) for (const x of s.ids) ids.push(x);
    const screens = await screensOf(ids, () => card.done || card.ending, card.input.pictureOwn || []);
    const pic = { kind: "preview", ids: screens.ids, names: /* @__PURE__ */ new Map(), before: /* @__PURE__ */ new Map(), after: /* @__PURE__ */ new Map(), more: screens.more, seen: screens.all, drawing: true, putBack: false };
    card.picture = pic;
    const drawn = await drawLayers(screens.ids, () => card.done || card.ending, /* @__PURE__ */ new Map(), start);
    for (const d of drawn) {
      pic.names.set(d.id, d.name);
      pic.before.set(d.id, side(d));
    }
    postPicture(card, pic);
  }
  async function afterPicture(card, made2, preview, pic) {
    if (!pic || pic.kind !== "preview" || card.picture !== pic) return;
    const moved = () => card.done || card.queued > 0 || card.previewed !== preview || card.picture !== pic;
    const own4 = new Set(made2);
    const candidates = [...made2, ...card.input.moved || []];
    const start = Date.now();
    const until = start + PICTURE_EXPORT_MS;
    for (let i = 0; i < candidates.length; i++) {
      const id = candidates[i];
      if (id === void 0 || moved()) break;
      if (pic.seen.indexOf(id) >= 0) continue;
      const got = await lookUp(id, moved, until - Date.now());
      if (!got) break;
      const n = got.node;
      if (!n) continue;
      const screen = screenOf(n).id;
      if (pic.seen.indexOf(screen) >= 0) continue;
      pic.seen.push(screen);
      if (pic.ids.length >= PICTURE_MAX) {
        pic.more++;
        continue;
      }
      pic.ids.push(screen);
      pic.before.set(screen, { note: NO_PICTURE[own4.has(screen) ? "new" : "unplanned"] });
    }
    const drawn = await drawLayers(pic.ids, moved, pic.names, start);
    if (card.picture !== pic) return;
    for (const d of drawn) {
      if (d.name) pic.names.set(d.id, d.name);
      pic.after.set(d.id, side(d));
    }
    pic.drawing = false;
    postPicture(card, pic);
  }
  async function drawGoes(card, goes) {
    try {
      const all = [...goes.deleted, ...goes.removed];
      const stop = () => card.done || card.closed || card.ending || current4 !== card;
      const start = Date.now();
      const picked = await layersOf2(all, stop, start);
      const pic = { kind: "goes", ids: picked.ids, names: picked.names, before: /* @__PURE__ */ new Map(), after: /* @__PURE__ */ new Map(), more: picked.more, seen: picked.ids, drawing: true, putBack: false };
      for (const id of picked.ids) pic.after.set(id, { note: goes.deleted.indexOf(id) >= 0 ? NO_PICTURE.deleted : NO_PICTURE.removed });
      card.picture = pic;
      postPicture(card, pic);
      const drawn = await drawLayers(picked.ids, stop, /* @__PURE__ */ new Map(), start);
      for (const d of drawn) {
        pic.names.set(d.id, d.name);
        pic.before.set(d.id, side(d));
      }
      pic.drawing = false;
      postPicture(card, pic);
    } catch (e) {
      console.error("[export] could not draw what the write deletes:", e);
    }
  }

  // src/review-compare.ts
  var getF6 = (n, k) => k in n ? Reflect.get(n, k) : void 0;
  var isObj15 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var label7 = (n) => "'" + n.name + "'";
  var LAYOUT = ["layoutMode", "layoutWrap", "itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "primaryAxisAlignItems", "counterAxisAlignItems", "counterAxisAlignContent", "itemReverseZIndex"];
  var STROKES = ["strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "strokeAlign"];
  var CORNERS3 = ["cornerRadius", "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"];
  var LIMITS2 = ["minWidth", "maxWidth", "minHeight", "maxHeight"];
  var FIELDS = {
    name: ["name"],
    hidden: ["visible"],
    opacity: ["opacity"],
    layout: LAYOUT,
    radius: CORNERS3,
    autoResize: ["textAutoResize"],
    absolute: ["layoutPositioning"],
    grow: ["layoutGrow"],
    alignSelf: ["layoutAlign"],
    clip: ["clipsContent"],
    sizeLimits: LIMITS2,
    strokesInLayout: ["strokesIncludedInLayout"],
    x: ["x"],
    y: ["y"]
  };
  function field(n, k) {
    const bound = boundId(n, k);
    return bound !== null ? { bound } : meaning(getF6(n, k));
  }
  function styled(n, k, link) {
    const style = getF6(n, link);
    return typeof style === "string" && style ? { style } : { v: meaning(getF6(n, k)) };
  }
  function under2(n, set) {
    const out = {};
    const add = (keys) => {
      for (const k of keys) if (k in n) out[k] = field(n, k);
    };
    const fills = () => {
      if (n.type === "TEXT") out.fills = runsMean(readText(n), "fills");
      else if ("fills" in n) out.fills = styled(n, "fills", "fillStyleId");
    };
    const strokes = () => {
      if ("strokes" in n) out.strokes = styled(n, "strokes", "strokeStyleId");
      add(STROKES);
    };
    const effects = () => {
      if ("effects" in n) out.effects = styled(n, "effects", "effectStyleId");
    };
    const font = () => {
      if (n.type === "TEXT") out.font = runsMean(readText(n), "font");
    };
    for (const k of Object.keys(set)) {
      if (set[k] === void 0) continue;
      const known = FIELDS[k];
      if (known) add(known);
      else if (k === "text" || k === "runs") {
        if (n.type !== "TEXT") continue;
        out.characters = n.characters;
        if (k === "runs" || readText(n).runs.length > 1) {
          font();
          fills();
        }
      } else if (k === "font") {
        font();
        if (n.type === "TEXT") add(["textAlignHorizontal", "textAlignVertical"]);
      } else if (k === "fills") fills();
      else if (k === "strokes") strokes();
      else if (k === "effects") effects();
      else if (k === "box" || k === "widthMode" || k === "heightMode") {
        const w = watch(n);
        addSize(w, n);
        out.size = ["width", "height"].map((a) => {
          const x = w.was(a);
          return x.follows ? [x.sizing] : [x.sizing, x.bound !== null ? x.bound : Math.round(x.size * 1e3) / 1e3];
        });
      } else if (k === "props" && n.type === "INSTANCE" && isObj15(set.props)) {
        let now;
        try {
          now = n.componentProperties;
        } catch {
          out.props = "unreadable";
          continue;
        }
        out.props = Object.keys(set.props).map((p) => {
          const key = Object.keys(now).filter((x) => x === p || x.replace(/#[^#]*$/, "") === p)[0];
          const v = key === void 0 ? void 0 : now[key];
          return v ? [p, v.value, v.boundVariables && v.boundVariables.value ? v.boundVariables.value.id : null] : [p];
        });
      } else if (k === "styles" && isObj15(set.styles)) {
        const s = set.styles;
        if (s.text !== void 0) font();
        if (s.fill !== void 0) fills();
        if (s.stroke !== void 0) strokes();
        if (s.effect !== void 0) effects();
      } else if (k === "tokens" && isObj15(set.tokens)) {
        for (const f of Object.keys(set.tokens)) if (f === "fills") fills();
        else if (f === "strokes") strokes();
        else add([f]);
      }
    }
    return out;
  }
  var ALL = { name: 1, hidden: 1, opacity: 1, layout: 1, strokes: 1, radius: 1, effects: 1, autoResize: 1, absolute: 1, grow: 1, alignSelf: 1, clip: 1, sizeLimits: 1, strokesInLayout: 1, fills: 1, runs: 1, font: 1 };
  var REST = ["rotation", "blendMode", "isMask", "maskType", "locked", "constraints", "targetAspectRatio", "reactions", "arcData", "pointCount", "innerRadius", "booleanOperation", "cornerSmoothing", "strokeCap", "strokeJoin", "strokeMiterLimit", "dashPattern", "textTruncation", "maxLines", "leadingTrim", "hangingPunctuation", "hangingList", "autoRename", "gridStyleId", "layoutGrids", "guides", "gridRowCount", "gridColumnCount", "gridRowGap", "gridColumnGap", "gridRowSizes", "gridColumnSizes", "gridRowAnchorIndex", "gridColumnAnchorIndex", "gridRowSpan", "gridColumnSpan", "gridChildHorizontalAlign", "gridChildVerticalAlign", "overflowDirection", "numberOfFixedChildren", "sectionContentsHidden", "devStatus", "isExposedInstance", "exportSettings", "explicitVariableModes", "componentPropertyReferences", "annotations", "description", "documentationLinks"];
  var grouped = (n) => n.type === "GROUP" || n.type === "BOOLEAN_OPERATION" || n.type === "TRANSFORM_GROUP";
  function place2(x, root, sized = true) {
    if (grouped(x)) return "group";
    const top = x === root;
    const out = [];
    let group = null;
    let frame = x.parent;
    while (frame && grouped(frame) && !(group && group === root)) {
      group = frame;
      frame = frame.parent;
    }
    const from = group && (group === root || inFlow(group)) ? group : null;
    const flows = inFlow(x);
    const held2 = getF6(x, "constraints");
    const near6 = (v) => Math.round(v * 10) / 10;
    let resized = false;
    for (const [at3, size2, side2, sizing2] of [["x", "width", "horizontal", "layoutSizingHorizontal"], ["y", "height", "vertical", "layoutSizingVertical"]]) {
      const by = !flows && !from && isObj15(held2) && frame && size2 in frame ? held2[side2] : "MIN";
      const all = Number(frame ? getF6(frame, size2) : 0), v = x[at3] - (from ? from[at3] : 0), own4 = x[size2];
      const follows = by === "STRETCH" || by === "SCALE";
      if (follows || getF6(x, sizing2) === "FILL" || getF6(x, sizing2) === "HUG") resized = true;
      if (!top && !flows) out.push(by === "MAX" ? ["end", near6(all - v)] : by === "CENTER" ? ["mid", near6(v - all / 2)] : by === "STRETCH" ? [near6(v), near6(all - v - own4)] : by === "SCALE" && all ? [Math.round(v / all * 1e4), Math.round(own4 / all * 1e4)] : near6(v));
      if (!follows && sized) {
        const w = watch(x);
        addSize(w, x);
        const a = w.was(size2);
        out.push(a.follows ? "follows" : a.bound !== null ? a.bound : near6(a.size));
      }
    }
    const paths = getF6(x, "vectorPaths");
    if (paths !== void 0) {
      const drawn = canonical3(meaning(paths));
      out.push(resized ? drawn.replace(/-?[0-9.]+(e-?[0-9]+)?/g, "#") : drawn);
    }
    return out;
  }
  function ownLayers(n, out = [], within4 = false) {
    const slot = n.type === "SLOT";
    if (!within4 || slot) out.push(n);
    if ("children" in n) for (const c of n.children) ownLayers(c, out, within4 && !slot || n.type === "INSTANCE");
    return out;
  }
  function instance(x, root) {
    let changed = [];
    try {
      changed = x.overrides || [];
    } catch {
    }
    const below2 = /* @__PURE__ */ new Map();
    if (changed.length) for (const c of nodesBelow(x)) below2.set(c.id, c);
    const said2 = [];
    let sized = false;
    for (const o of changed) {
      const at3 = below2.get(o.id);
      if (o.id === x.id && o.overriddenFields.some((f) => f === "width" || f === "height")) sized = true;
      said2.push([o.id, o.overriddenFields.slice().sort().map((f) => {
        if (!at3) return [f];
        if (f === "styledTextSegments" || f === "text" || f === "characters") return [f, at3.type === "TEXT" ? [at3.characters, runsMean(readText(at3), "font"), runsMean(readText(at3), "fills")] : null];
        let v;
        try {
          v = getF6(at3, f);
        } catch {
          v = null;
        }
        return [f, f === "componentProperties" ? values(v) : f === "x" || f === "y" || f === "width" || f === "height" || f === "relativeTransform" ? null : meaning(v)];
      })]);
    }
    return [place2(x, root, sized), said2.sort((a, b) => canonical3(a) < canonical3(b) ? -1 : 1), ["name", "visible", "opacity", "blendMode", "rotation", "locked", "constraints", "layoutPositioning", "layoutGrow", "layoutAlign", "layoutSizingHorizontal", "layoutSizingVertical"].map((k) => meaning(getF6(x, k)))];
  }
  var values = (p) => isObj15(p) ? Object.keys(p).map((k) => {
    const v = p[k];
    return [k, isObj15(v) ? v.value : null];
  }) : null;
  function whole2(n) {
    const all = {};
    for (const x of ownLayers(n)) {
      const out = [x.parent && x !== n ? x.parent.id : null];
      all[x.id] = out;
      if (x.type === "PAGE" || x.type === "DOCUMENT") continue;
      if (x.type === "INSTANCE") {
        out.push(instance(x, n));
        let p;
        try {
          p = x.componentProperties;
        } catch {
          p = null;
        }
        all["props " + x.id] = values(p);
        continue;
      }
      if ("children" in x) all["order " + x.id] = x.children.map((c) => c.id);
      out.push(under2(x, ALL), place2(x, n), getF6(x, "layoutSizingHorizontal"), getF6(x, "layoutSizingVertical"));
      for (const k of REST) {
        let v;
        try {
          v = getF6(x, k);
        } catch {
          v = null;
        }
        if (v !== void 0) out.push(k, meaning(v));
      }
    }
    return all;
  }
  var layerGone = (on) => on !== null && "parent" in on && !inDocument(on);
  async function fileValues(list, t) {
    const out = /* @__PURE__ */ new Map();
    const put2 = (op, id, who, value, on = null, ids) => {
      const now = () => {
        let v;
        try {
          v = value();
        } catch {
          v = { [UNREADABLE]: true };
        }
        const r = {};
        for (const k of Object.keys(v)) r[k] = canonical3(v[k]);
        return r;
      };
      out.set(op + ":" + id, { key: op + ":" + id, op, who, on, value: now(), now, gone: () => layerGone(on), ...ids ? { ids } : {} });
    };
    const main = (n) => {
      const c = mainComponentOf(n);
      return c ? c.id : null;
    };
    const layer = (op, n, value, key = n.id, ids) => {
      if (inDocument(n)) put2(op, key, label7(n), value, n, ids);
      else out.set(op + ":" + key, { key: op + ":" + key, op, who: "", on: null, value: {}, now: () => ({}), gone: () => true });
    };
    const going = (op, n, key = n.id) => layer(op, n, () => whole2(n), key, () => new Set(nodesBelow(n).map((x) => x.id)));
    const read = async (i, op) => {
      const p = t.patches.get(i);
      if (p) layer(i, p.node, () => ({ main: main(p.node), ...under2(p.node, { ...p.set }) }));
      const r = t.rules.get(i);
      if (r) for (const m of r.matches) layer(i, m.node, () => ({ main: main(m.node), ...under2(m.node, { ...m.set }) }));
      if ((op.op === "setFill" || op.op === "setText") && op.nodeId) {
        const n = await nodeById(op.nodeId);
        if (n && n.type !== "PAGE" && n.type !== "DOCUMENT") layer(i, n, () => ({ main: main(n), ...under2(n, op.op === "setFill" ? { fills: true } : { text: true }) }));
      }
      const mode = t.modes.get(i);
      if (mode) layer(i, mode.node, () => ({ main: main(mode.node), mode: (mode.node.explicitVariableModes || {})[mode.collection.id] }));
      const proto = t.protos.get(i);
      if (proto) layer(i, proto.node, () => proto.kind === "reactions" ? { main: main(proto.node), reactions: proto.node.reactions } : { flow: proto.page.flowStartingPoints.filter((f) => f.nodeId === proto.node.id).map((f) => f.name) });
      const move = t.moves.get(i);
      if (move) layer(i, move.node, () => ({ parent: move.node.parent ? move.node.parent.id : null, main: main(move.node), into: inDocument(move.parent) ? main(move.parent) : null }));
      const v = t.variables.get(i);
      if (v) put2(i, v.variable.id, "'" + v.variable.name + "'", () => ({ values: v.modes.map((m) => v.variable.valuesByMode[m.modeId]) }), v.variable);
      const st = t.styles.get(i);
      if (st) put2(i, st.style.id, "'" + st.style.name + "'", () => ({ style: comparableStyle(st.style) }), st.style);
      const made2 = t.creates ? t.creates.targets.get(i) : void 0;
      if (made2 && made2.kind === "variables") for (const row of made2.rows) {
        const x = row.existing;
        if (x) put2(i, x.id, "'" + row.name + "'", () => ({ values: x.valuesByMode }), x);
      }
      if (made2 && made2.kind === "styles") for (const row of made2.rows) {
        const x = row.existing;
        if (x) put2(i, x.id, "'" + x.name + "'", () => ({ style: comparableStyle(x) }), x);
      }
      const gone = t.deletes.get(i) || (t.swaps ? t.swaps.get(i) : void 0);
      if (gone) going(i, gone.node);
      const tree = t.trees.get(i);
      const u = tree ? tree.update : void 0;
      if (u) {
        layer(i, u.root, () => ({ root: u.root.id, main: main(u.root) }), "result");
        for (const x of u.plan.updates) {
          const direct = {};
          for (const e of x.extras) direct[e] = true;
          layer(i, x.ref, () => under2(x.ref, { ...x.set || {}, ...direct, ...x.font ? { font: true } : {} }));
        }
        for (const n of removalsOf(u)) going(i, n, "gone " + n.id);
        for (const o of u.plan.orders) layer(i, o.parent, () => ({ order: "children" in o.parent ? o.parent.children.map((c) => c.id) : [] }), "order " + o.parent.id);
      }
      if ((op.op === "createFrame" || op.op === "createText") && op.parentId) {
        const n = await nodeById(op.parentId);
        if (n) layer(i, n, () => ({ main: main(n) }));
      }
    };
    for (const [i, op] of list.entries()) {
      try {
        await read(i, op);
      } catch {
        put2(i, "unread", "", () => ({}));
      }
    }
    return out;
  }
  function changedSince(then, now, skip = () => false) {
    const out = [];
    const add = (e) => {
      if (!skip(e.op) && out.indexOf(e.who) < 0) out.push(e.who);
    };
    for (const [k, e] of now) {
      const was = then.get(k);
      if (!e.gone() && (!was || canonical3(was.value) !== canonical3(e.value))) add(e);
    }
    for (const [k, e] of then) if (!now.has(k)) add(e);
    return out.length ? out : null;
  }

  // src/variable-modes.ts
  var isModeOp = (op) => op.op === "setVariableMode" || op.op === "clearVariableMode";
  async function resolveModeOps(ops) {
    const targets = /* @__PURE__ */ new Map();
    const problems = [];
    let locals = null;
    let library = null;
    const localCollections = async () => {
      if (!locals) locals = await figma.variables.getLocalVariableCollectionsAsync();
      return locals;
    };
    const libraryCollections = async () => {
      if (library) return library;
      try {
        library = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
      } catch {
        library = [];
      }
      return library;
    };
    for (const [index, op] of ops.entries()) {
      if (!isModeOp(op)) continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const nodeId = op.nodeId || "";
      const ref2 = op.collection || "";
      const nd = await nodeById(nodeId);
      let node = null;
      if (!nd) bad("no node with id '" + nodeId + "' (invalid or removed)");
      else if (!("setExplicitVariableModeForCollection" in nd)) bad("node '" + nd.name + "' is a " + nd.type + ", which cannot carry a variable mode");
      else node = nd;
      const coll = await resolveCollection(ref2, localCollections, libraryCollections);
      if ("error" in coll) {
        bad(coll.error);
        continue;
      }
      const collection = coll.ok;
      let modeId = null;
      if (op.op === "setVariableMode") {
        const mode = resolveMode(op.mode || "", collection);
        if ("error" in mode) {
          bad(mode.error);
          continue;
        }
        modeId = mode.ok;
      }
      if (node) targets.set(index, { node, collection, modeId });
    }
    return { targets, problems };
  }
  async function resolveCollection(ref2, localCollections, libraryCollections) {
    let byId = null;
    try {
      byId = ref2 ? await figma.variables.getVariableCollectionByIdAsync(ref2) : null;
    } catch {
      byId = null;
    }
    if (byId) return { ok: byId };
    const locals = await localCollections();
    const m = matchByName(ref2, locals, (c) => c.name, (c) => [c.id, c.key]);
    if (m.kind === "one") return { ok: m.item };
    if (m.kind === "many") {
      return { error: "collection '" + ref2 + "' matches " + m.matches.length + " local collections \u2014 pass one's id: " + m.matches.slice(0, 3).map((c) => "'" + c.name + "' (" + c.id + ")").join(", ") };
    }
    const lib = (await libraryCollections()).filter((c) => c.name === ref2 || c.key === ref2);
    if (lib.length) {
      const from = [...new Set(lib.map((c) => c.libraryName))];
      return { error: "collection '" + ref2 + "' is in the library " + quoteList(from) + ", and a library collection's mode can be set only once this file uses one of its variables (a write cannot import one yet) \u2014 use a local collection, or bind one of its variables in this file first" };
    }
    return { error: "collection '" + ref2 + "' matches no local variable collection" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "; this file has none") };
  }
  function resolveMode(ref2, collection) {
    const m = matchByName(ref2, collection.modes, (md) => md.name, (md) => [md.modeId]);
    if (m.kind === "one") return { ok: m.item.modeId };
    if (m.kind === "many") {
      return { error: "mode '" + ref2 + "' appears " + m.matches.length + " times in collection '" + collection.name + "' \u2014 pass its modeId: " + m.matches.slice(0, 3).map((md) => "'" + md.name + "' (" + md.modeId + ")").join(", ") };
    }
    return { error: "mode '" + ref2 + "' is not in collection '" + collection.name + "'" + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "") };
  }
  function modeName(collection, modeId) {
    if (modeId === void 0 || modeId === null) return INHERITED;
    const m = collection.modes.find((md) => md.modeId === modeId);
    return m ? m.name : modeId;
  }
  function applyMode(t) {
    const { node, collection, modeId } = t;
    stillInDocument(node);
    const prev = (node.explicitVariableModes || {})[collection.id];
    const key = "mode:" + collection.id;
    const w = watch(node);
    w.add({ key, label: "'" + collection.name + "' mode", read: () => (node.explicitVariableModes || {})[collection.id], show: (v) => modeName(collection, typeof v === "string" ? v : null) });
    if (modeId === null) node.clearExplicitVariableModeForCollection(collection);
    else node.setExplicitVariableModeForCollection(collection, modeId);
    w.settle();
    return {
      applied: { id: node.id, collection: collection.name, from: modeName(collection, prev), to: modeName(collection, modeId) },
      kind: "variable mode change",
      what: "the '" + collection.name + "' mode on node " + node.id,
      on: node,
      // Only while it is still the mode this set: one the designer picked since stays, and is said.
      restore(_allowed, _ours, pass = newRestorePass()) {
        w.decide(pass);
        const to = w.to(key);
        if (!w.kept(key)) {
          if (to === void 0) node.clearExplicitVariableModeForCollection(collection);
          else node.setExplicitVariableModeForCollection(collection, String(to));
        }
        const parts = w.finish(pass);
        return parts.length ? keptSentence("node " + node.id, parts) : void 0;
      }
    };
  }

  // src/reactions.ts
  var isProtoOp = (op) => op.op === "setReactions" || op.op === "setFlowStart" || op.op === "clearFlowStart";
  var TOP_TYPES = ["FRAME", "COMPONENT", "INSTANCE"];
  var label8 = (n) => "'" + n.name + "' (" + n.id + ")";
  function atTop(n) {
    const p = n.parent;
    return !!p && (p.type === "PAGE" || p.type === "SECTION");
  }
  function topOf(n) {
    for (let a = n; a && a.type !== "PAGE"; a = a.parent) if (a.type !== "SECTION" && atTop(a)) return a;
    return null;
  }
  function topFrames(page) {
    const out = [];
    const walk = (parent) => {
      for (const c of parent.children) {
        if (c.type === "SECTION") walk(c);
        else if (TOP_TYPES.indexOf(c.type) >= 0) out.push(c);
      }
    };
    walk(page);
    return out;
  }
  function layersIn2(top) {
    const out = [];
    const walk = (n) => {
      if (!("children" in n) || n.type === "INSTANCE") return;
      for (const c of n.children) {
        out.push(c);
        walk(c);
      }
    };
    walk(top);
    return out;
  }
  function variantOf2(n) {
    for (let a = n; a && a.type !== "PAGE"; a = a.parent) if (a.type === "COMPONENT" && a.parent && a.parent.type === "COMPONENT_SET") return a;
    return null;
  }
  function placesFor(node, page, nav) {
    if (nav === "scroll_to") {
      const top = variantOf2(node) || topOf(node);
      if (!top) return { error: "scroll_to scrolls within the frame the layer is in, and " + label8(node) + " is in none" };
      return { list: layersIn2(top).filter((c) => c.id !== node.id), what: "layer inside '" + top.name + "' (scroll_to stays in the layer's own frame)" };
    }
    if (nav === "change_to") {
      const v = variantOf2(node);
      if (!v || !v.parent || v.parent.type !== "COMPONENT_SET") return { error: "change_to switches an interactive component to another variant, and " + label8(node) + " is not a variant of a component set or inside one" };
      const set = v.parent;
      return { list: set.children.filter((c) => c.type === "COMPONENT"), what: "variant of '" + set.name + "' (change_to goes to a variant of the same set)" };
    }
    return { list: topFrames(page), what: "frame at the top of page '" + page.name + "' (a prototype goes to a frame on the layer's own page, or in a section on it)" };
  }
  function notAmong(n, node, page, nav, what) {
    const pg = n.type === "PAGE" ? null : pageHolding(n);
    if (nav !== "change_to" && pg && pg.id !== page.id) return label8(n) + " is on page '" + pg.name + "'; a prototype connection stays on its own page ('" + page.name + "')";
    if (n.id === node.id && nav === "scroll_to") return label8(n) + " is the layer itself; scroll_to goes to another layer of its frame";
    return label8(n) + " is a " + n.type + (nav === "scroll_to" || nav === "change_to" ? "" : n.parent ? " inside '" + n.parent.name + "'" : "") + ", not a " + what;
  }
  async function resolveDestination(ref2, node, page) {
    const at3 = ref2.path + ": ";
    const places = placesFor(node, page, ref2.navigation);
    if ("error" in places) return { error: at3 + places.error };
    if (ref2.id !== void 0) {
      const n = await nodeById(ref2.id);
      if (!n) return { error: at3 + "destination: " + noNode(ref2.id) };
      const hit = places.list.filter((c) => c.id === n.id)[0];
      if (!hit) return { error: at3 + "destination " + notAmong(n, node, page, ref2.navigation, places.what) };
      if (ref2.name !== void 0 && ref2.name !== hit.name) return { error: at3 + "`destinationId` '" + ref2.id + "' is '" + hit.name + "', but `destination` says '" + ref2.name + "'; give one, or both naming the same node" };
      return { node: hit };
    }
    const name = ref2.name || "";
    const m = matchByName(name, places.list, (c) => c.name);
    if (m.kind === "one") return { node: m.item };
    if (m.kind === "many") return { error: at3 + "destination '" + name + "' names " + m.matches.length + " of them (each a " + places.what + ") \u2014 pass one's id: " + m.matches.slice(0, 3).map(label8).join(", ") };
    return { error: at3 + "destination '" + name + "' matches no " + places.what + (m.candidates.length ? "; closest: " + quoteList(m.candidates) : "") };
  }
  var TRIGGER_TYPES = {
    on_click: "ON_CLICK",
    on_hover: "ON_HOVER",
    on_press: "ON_PRESS",
    after_timeout: "AFTER_TIMEOUT",
    mouse_enter: "MOUSE_ENTER",
    mouse_leave: "MOUSE_LEAVE",
    mouse_up: "MOUSE_UP",
    mouse_down: "MOUSE_DOWN",
    on_key_down: "ON_KEY_DOWN"
  };
  var DEVICE_TYPES = { keyboard: "KEYBOARD", xbox_one: "XBOX_ONE", ps4: "PS4", switch_pro: "SWITCH_PRO", unknown_controller: "UNKNOWN_CONTROLLER" };
  var NAV_TYPES = { navigate: "NAVIGATE", swap: "SWAP", overlay: "OVERLAY", scroll_to: "SCROLL_TO", change_to: "CHANGE_TO" };
  var EASING_TYPES = {
    ease_in: "EASE_IN",
    ease_out: "EASE_OUT",
    ease_in_and_out: "EASE_IN_AND_OUT",
    linear: "LINEAR",
    ease_in_back: "EASE_IN_BACK",
    ease_out_back: "EASE_OUT_BACK",
    ease_in_and_out_back: "EASE_IN_AND_OUT_BACK",
    custom_cubic_bezier: "CUSTOM_CUBIC_BEZIER",
    gentle: "GENTLE",
    quick: "QUICK",
    bouncy: "BOUNCY",
    slow: "SLOW",
    custom_spring: "CUSTOM_SPRING"
  };
  var SIMPLE_TYPES = { dissolve: "DISSOLVE", smart_animate: "SMART_ANIMATE", scroll_animate: "SCROLL_ANIMATE" };
  var DIRECTIONAL_TYPES = { move_in: "MOVE_IN", move_out: "MOVE_OUT", push: "PUSH", slide_in: "SLIDE_IN", slide_out: "SLIDE_OUT" };
  var DIRECTION_TYPES = { left: "LEFT", right: "RIGHT", top: "TOP", bottom: "BOTTOM" };
  function figmaTrigger(r) {
    const t = r.trigger || "on_click";
    switch (t) {
      // Seconds, as Figma's plugin API takes them and the read export writes them.
      case "after_timeout":
        return { type: "AFTER_TIMEOUT", timeout: r.timeout || 0 };
      // No `deprecatedVersion`: the typings declare it, Figma's setReactionsAsync refuses it (seen live).
      case "mouse_enter":
      case "mouse_leave":
        return { type: TRIGGER_TYPES[t], delay: r.delay || 0 };
      case "mouse_up":
      case "mouse_down":
        return { type: TRIGGER_TYPES[t], delay: r.delay || 0 };
      case "on_key_down":
        return { type: "ON_KEY_DOWN", device: DEVICE_TYPES[r.device || "keyboard"], keyCodes: (r.keyCodes || []).slice() };
      case "on_click":
      case "on_hover":
      case "on_press":
      default:
        return { type: TRIGGER_TYPES[t] };
    }
  }
  function figmaEasing(t) {
    const e = { type: EASING_TYPES[t.easing || DEFAULT_EASING] };
    if (t.cubicBezier && e.type === "CUSTOM_CUBIC_BEZIER") e.easingFunctionCubicBezier = { x1: t.cubicBezier.x1, y1: t.cubicBezier.y1, x2: t.cubicBezier.x2, y2: t.cubicBezier.y2 };
    if (t.spring && e.type === "CUSTOM_SPRING") e.easingFunctionSpring = { mass: t.spring.mass, stiffness: t.spring.stiffness, damping: t.spring.damping, initialVelocity: t.spring.initialVelocity };
    return e;
  }
  function figmaTransition(t) {
    if (!t) return null;
    const duration = t.duration === void 0 ? DEFAULT_DURATION : t.duration;
    const easing = figmaEasing(t);
    switch (t.type) {
      case "move_in":
      case "move_out":
      case "push":
      case "slide_in":
      case "slide_out":
        return { type: DIRECTIONAL_TYPES[t.type], direction: DIRECTION_TYPES[t.direction || "left"], matchLayers: t.matchLayers === true, easing, duration };
      case "dissolve":
      case "smart_animate":
      case "scroll_animate":
      default:
        return { type: SIMPLE_TYPES[t.type], easing, duration };
    }
  }
  function figmaAction(a, destId) {
    switch (a.type) {
      case "back":
        return { type: "BACK" };
      case "close":
        return { type: "CLOSE" };
      case "url":
        return a.openInNewTab === void 0 ? { type: "URL", url: a.url || "" } : { type: "URL", url: a.url || "", openInNewTab: a.openInNewTab };
      case "node":
      default: {
        const o = {
          type: "NODE",
          destinationId: destId || null,
          navigation: NAV_TYPES[a.navigation || "navigate"],
          transition: figmaTransition(a.transition)
        };
        if (a.preserveScroll !== void 0) o.preserveScrollPosition = a.preserveScroll;
        if (a.resetScroll !== void 0) o.resetScrollPosition = a.resetScroll;
        if (a.resetVideo !== void 0) o.resetVideoPosition = a.resetVideo;
        if (a.resetInteractive !== void 0) o.resetInteractiveComponents = a.resetInteractive;
        if (a.overlayOffset) o.overlayRelativePosition = { x: a.overlayOffset.x, y: a.overlayOffset.y };
        return o;
      }
    }
  }
  async function resolvePrototypeOps(ops) {
    const targets = /* @__PURE__ */ new Map();
    const problems = [];
    const flows = /* @__PURE__ */ new Map();
    for (const [index, op] of ops.entries()) {
      if (!isProtoOp(op)) continue;
      const bad = (message) => {
        problems.push({ index, op: op.op, message });
      };
      const nodeId = op.nodeId || "";
      const nd = await nodeById(nodeId);
      if (!nd) {
        bad(noNode(nodeId));
        continue;
      }
      if (nd.type === "DOCUMENT" || nd.type === "PAGE") {
        bad(label8(nd) + " is a " + nd.type + "; " + (op.op === "setReactions" ? "prototype interactions are on a layer" : "a flow starts from a frame"));
        continue;
      }
      const node = nd;
      const page = pageHolding(node);
      if (!page) {
        bad(noNode(nodeId));
        continue;
      }
      await page.loadAsync();
      if (goneFrom(node, bad) || goneFrom(page, bad, "page")) continue;
      const name = node.name;
      if (op.op === "setReactions") {
        if (!("setReactionsAsync" in node)) {
          bad(label8(node) + " is a " + node.type + ", which has no prototype interactions");
          continue;
        }
        const list = isReactionList(op.reactions) ? op.reactions : null;
        if (!list) {
          bad("the reactions are not valid (checked before the batch): " + checkReactions(op.reactions).problems.join("; "));
          continue;
        }
        const refs2 = checkReactions(list).summary.destinations;
        const dests = [];
        let failed = false;
        for (const ref2 of refs2) {
          const d = await resolveDestination(ref2, node, page);
          if ("error" in d) {
            bad(d.error);
            failed = true;
            continue;
          }
          dests.push(d.node);
        }
        if (goneFrom(node, bad)) continue;
        for (const d of dests) if (goneFrom(d, bad, "destination")) failed = true;
        if (failed) continue;
        let k = 0;
        for (const [ri, r] of list.entries()) for (const [ai, a] of r.actions.entries()) {
          if (a.type !== "node") continue;
          const d = dests[k++];
          if (!a.overlayOffset || !d) continue;
          const pos = "overlayPositionType" in d ? d.overlayPositionType : void 0;
          if (pos !== "MANUAL") bad("reactions[" + ri + "].actions[" + ai + "].overlayOffset: the overlay '" + d.name + "' is positioned " + (pos ? pos.toLowerCase().replace(/_/g, " ") : "in the centre (the default)") + ", and an offset applies only to one set to Manual (a frame's overlay position is set in Figma's Prototype panel; plugins cannot)");
        }
        k = 0;
        const reactions = list.map((r) => ({ trigger: figmaTrigger(r), actions: r.actions.map((a) => {
          if (a.type !== "node") return figmaAction(a, void 0);
          const d = dests[k++];
          return figmaAction(a, d ? d.id : void 0);
        }) }));
        targets.set(index, { kind: "reactions", node, name, reactions, dests, destNames: dests.map((d) => d.name) });
        continue;
      }
      if (!atTop(node) || TOP_TYPES.indexOf(node.type) < 0) {
        bad(label8(node) + " is a " + node.type + (node.parent && !atTop(node) ? " inside '" + node.parent.name + "'" : "") + "; a flow starts from a frame at the top of its page, or in a section on it");
        continue;
      }
      let points = flows.get(page.id);
      if (!points) {
        points = (page.flowStartingPoints || []).map((p) => ({ nodeId: p.nodeId, name: p.name }));
        flows.set(page.id, points);
      }
      const mine = points.filter((p) => p.nodeId === node.id)[0];
      const was = mine ? mine.name : null;
      if (op.op === "clearFlowStart") {
        if (!mine) {
          bad(label8(node) + " starts no flow on page '" + page.name + "'" + (points.length ? " (its flows: " + quoteList(points.map((p) => p.name)) + ")" : ""));
          continue;
        }
        targets.set(index, { kind: "flow", node, name, page, flow: null, was });
        flows.set(page.id, points.filter((p) => p.nodeId !== node.id));
        continue;
      }
      const flow = op.name || "";
      const clash = points.filter((p) => p.name === flow && p.nodeId !== node.id)[0];
      if (clash) {
        bad("page '" + page.name + "' already has a flow '" + flow + "' (it starts at " + clash.nodeId + "); flows are told apart by name \u2014 pick another");
        continue;
      }
      targets.set(index, { kind: "flow", node, name, page, flow, was });
      flows.set(page.id, mine ? points.map((p) => p.nodeId === node.id ? { nodeId: p.nodeId, name: flow } : p) : points.concat([{ nodeId: node.id, name: flow }]));
    }
    return { targets, problems };
  }
  function destinationIds(t) {
    return t.kind === "reactions" ? t.dests.map((d) => d.id) : [];
  }
  function plain(v) {
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === "object") {
      const o = {};
      for (const k of Object.keys(v)) o[k] = plain(Reflect.get(v, k));
      return o;
    }
    return v;
  }
  async function applyReactions(t, consent2, changes) {
    const { node } = t;
    stillInDocument(node);
    for (const d of t.dests) stillInDocument(d, "destination");
    const prev = plain(node.reactions);
    const page = pageHolding(node);
    const flowKey = (p) => p.nodeId + "\0" + p.name;
    const flowsBefore = page ? page.flowStartingPoints.map(flowKey) : [];
    consent2();
    const w = watch(node);
    w.add({ key: "reactions", label: "prototype interactions", read: () => plain(node.reactions) });
    stillAsShown(node);
    try {
      await node.setReactionsAsync(plain(t.reactions));
    } catch (e) {
      if (!inDocument(node)) throw new Error(noNode(node.id));
      throw new Error("Figma refused the reactions for '" + t.name + "': " + errMsg(e));
    }
    const holders = /* @__PURE__ */ new Set();
    for (let n = node; n && n.type !== "PAGE" && n.type !== "DOCUMENT"; n = n.parent) holders.add(n.id);
    const added = page && inDocument(page) && flowsBefore.length === 0 ? page.flowStartingPoints.filter((p) => flowsBefore.indexOf(flowKey(p)) < 0 && holders.has(p.nodeId)).slice(0, 1).map((p) => ({ nodeId: p.nodeId, name: p.name })) : [];
    const applied = { id: node.id, reactions: t.reactions.length, replaced: prev.length };
    const firstAdded = added[0];
    if (firstAdded) applied.flowAdded = firstAdded.name;
    if (!removedWith(node)) {
      backFrom(node, ["reactions", "flow"]);
      if (firstAdded) flowAdded(firstAdded.nodeId);
      w.settle();
    }
    const change = {
      applied,
      kind: "prototype change",
      what: "the prototype interactions of '" + t.name + "' (" + node.id + ")",
      on: node,
      async restore(allowed2, _ours, pass = newRestorePass()) {
        w.decide(pass);
        if (w.kept("reactions")) {
          const parts = w.finish(pass);
          return parts.length ? keptSentence("'" + t.name + "' (" + node.id + ")", parts) : void 0;
        }
        await node.setReactionsAsync(prev);
        if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
        if (page && firstAdded && inDocument(page)) {
          const gone = flowKey(firstAdded);
          const now = page.flowStartingPoints;
          if (now.some((p) => flowKey(p) === gone)) page.flowStartingPoints = now.filter((p) => flowKey(p) !== gone).map((p) => ({ nodeId: p.nodeId, name: p.name }));
        }
        w.finish(pass);
        return void 0;
      }
    };
    changes.push(change);
    stillInDocument(node);
    for (const d of t.dests) stillInDocument(d, "destination");
    return change.applied;
  }
  function applyFlow(t) {
    const { node, page } = t;
    stillInDocument(node);
    stillInDocument(page, "page");
    const prev = page.flowStartingPoints.map((p) => ({ nodeId: p.nodeId, name: p.name }));
    const mine = prev.filter((p) => p.nodeId === node.id)[0];
    let next;
    if (t.flow === null) {
      if (!mine) throw new Error("'" + t.name + "' starts no flow on page '" + page.name + "' any more (an earlier op of the batch changed its flows)");
      next = prev.filter((p) => p.nodeId !== node.id);
    } else {
      const flow = t.flow;
      const clash = prev.filter((p) => p.name === flow && p.nodeId !== node.id)[0];
      if (clash) throw new Error("page '" + page.name + "' has a flow '" + flow + "' already (it starts at " + clash.nodeId + "; an earlier op of the batch made it)");
      next = mine ? prev.map((p) => p.nodeId === node.id ? { nodeId: p.nodeId, name: flow } : p) : prev.concat([{ nodeId: node.id, name: flow }]);
    }
    page.flowStartingPoints = next;
    const applied = { id: node.id };
    if (t.flow !== null) applied.flow = t.flow;
    if (mine) applied.from = mine.name;
    const wrote = t.flow;
    const at3 = mine ? prev.indexOf(mine) : -1;
    return {
      applied,
      kind: "flow change",
      what: "the flow starting points of page '" + page.name + "'",
      on: node,
      // Only this frame's entry goes back, and only while it is what the op left: the page's other flows (another
      // editor's, added or changed since) stay as they are now. A flow of this frame's changed since stays too, and is said.
      restore() {
        if (page.removed) return void 0;
        const now = page.flowStartingPoints.map((p) => ({ nodeId: p.nodeId, name: p.name }));
        const entry = now.filter((p) => p.nodeId === node.id)[0];
        if (wrote === null) {
          if (!mine || entry && entry.name === mine.name) return void 0;
          if (entry) return keptSentence("'" + t.name + "' (" + node.id + ")", ["flow '" + entry.name + "'"]);
          if (now.some((p) => p.name === mine.name)) return "the flow '" + mine.name + "' of '" + t.name + "' (" + node.id + ") was not started again: another flow took that name since";
          now.splice(Math.min(at3, now.length), 0, { nodeId: mine.nodeId, name: mine.name });
        } else {
          if (!entry && !mine) return void 0;
          if (!entry) return "'" + t.name + "' (" + node.id + ") starts no flow, changed since";
          if (mine && entry.name === mine.name) return void 0;
          if (entry.name !== wrote) return keptSentence("'" + t.name + "' (" + node.id + ")", ["flow '" + entry.name + "'"]);
          if (mine) {
            if (now.some((p) => p.name === mine.name && p.nodeId !== node.id)) return "'" + t.name + "' (" + node.id + ") keeps its flow '" + wrote + "': another flow took the name '" + mine.name + "' since";
            entry.name = mine.name;
          } else now.splice(now.indexOf(entry), 1);
        }
        page.flowStartingPoints = now;
        return void 0;
      }
    };
  }

  // src/writes.ts
  function solidPaint(hex2, what) {
    const c = parseHexColor(hex2);
    if (!c) throw new Error(what + ": '" + String(hex2) + "' is not a valid colour \u2014 expected " + HEX_COLOR_HINT);
    const p = { type: "SOLID", color: { r: c.r, g: c.g, b: c.b } };
    if (c.a !== void 0) p.opacity = c.a;
    return p;
  }
  async function loadNodeFonts(node) {
    const len = node.characters.length;
    const fonts = len > 0 ? node.getRangeAllFontNames(0, len) : node.fontName !== figma.mixed ? [node.fontName] : [];
    await Promise.all(fonts.map((f) => figma.loadFontAsync(f)));
  }
  var parentGone = (parentId) => "parent '" + parentId + "' not found (invalid or removed id)";
  async function resolveParent(parentId) {
    if (!parentId) return figma.currentPage;
    const p = await nodeById(parentId);
    if (!p) throw new Error(parentGone(parentId));
    if (!("appendChild" in p)) throw new Error("parent '" + p.name + "' (" + p.type + ") cannot have children");
    for (let a = p; a; a = a.parent) {
      if (a.type === "INSTANCE") throw new Error("parent '" + p.name + "' is " + (a === p ? "an instance" : "inside the instance '" + a.name + "'") + ", which cannot take new children");
    }
    if (p.type === "PAGE") {
      await p.loadAsync();
      if (!inDocument(p)) throw new Error(parentGone(parentId));
    }
    return p;
  }
  var EditsRevoked = class extends Error {
  };
  var previewWanted = null;
  var cardStopped = () => !!previewWanted && !previewWanted();
  var notWhole = /* @__PURE__ */ new WeakSet();
  var previewAllowed = () => !cardStopped() && editsAllowedNow();
  function consent() {
    if (cardStopped()) throw new Error("the review ended before this preview landed");
    if (!editsAllowedNow()) throw new EditsRevoked("'Allow edits' was turned off in the Design Twin plugin partway through this batch \u2014 the ops before this one were applied. Tick 'Allow edits' in the plugin window, then retry the rest.");
  }
  function createdNode(n) {
    markCreated(n);
    return { applied: { id: n.id }, kind: "created node", what: "the new node '" + n.name + "' (" + n.id + ")", on: n, made: true, owns: [n], restore(_allowed, ours) {
      takeBack([n], ours);
    } };
  }
  async function applyWrite(op, { mode, proto, tree, patch, move, variable: variable3, style, rule, swap }, changes) {
    switch (op.op) {
      case "createFrame": {
        const parent = await resolveParent(op.parentId);
        const fill = op.fill ? solidPaint(op.fill, "createFrame fill") : null;
        consent();
        const f = figma.createFrame();
        const change = createdNode(f);
        changes.push(change);
        if (op.name) f.name = op.name;
        if (op.width && op.height) f.resize(op.width, op.height);
        if (op.layoutMode) f.layoutMode = op.layoutMode;
        if (op.itemSpacing != null) f.itemSpacing = op.itemSpacing;
        if (op.padding) {
          f.paddingTop = op.padding[0];
          f.paddingRight = op.padding[1];
          f.paddingBottom = op.padding[2];
          f.paddingLeft = op.padding[3];
        }
        if (fill) f.fills = [fill];
        stillAsShown(parent);
        parent.appendChild(f);
        asLeft(parent);
        return change.applied;
      }
      case "createText": {
        const parent = await resolveParent(op.parentId);
        const fill = op.fill ? solidPaint(op.fill, "createText fill") : null;
        consent();
        const t = figma.createText();
        const change = createdNode(t);
        changes.push(change);
        try {
          await figma.loadFontAsync(t.fontName);
        } catch (e) {
          if (editsAllowedNow()) {
            takeBack([t]);
            changes.pop();
          }
          throw e;
        }
        if (!editsAllowedNow()) {
          takeBack([t]);
          changes.pop();
          consent();
        }
        if (previewWanted) consent();
        if (!inDocument(parent)) {
          takeBack([t]);
          changes.pop();
          throw new Error(op.parentId ? parentGone(op.parentId) : noNode(parent.id, "page"));
        }
        if (!inDocument(t)) {
          changes.pop();
          throw new Error(noNode(t.id));
        }
        t.characters = op.text || "";
        if (op.fontSize) t.fontSize = op.fontSize;
        if (fill) t.fills = [fill];
        stillAsShown(parent);
        parent.appendChild(t);
        asLeft(parent);
        return change.applied;
      }
      // setFill/setText THROW rather than no-op. nodeById resolves to null for an invalid or
      // removed id (and for invisible instance children when skipInvisibleInstanceChildren is on), and
      // not every node type carries fills/characters. Returning {id} in those cases reported a write
      // that never happened — over MCP the agent reads that as success and builds on a false premise.
      case "setFill": {
        const nd = op.nodeId ? await nodeById(op.nodeId) : null;
        if (!nd) throw new Error("setFill: no node with id '" + op.nodeId + "' (invalid or removed)");
        if (!("fills" in nd)) throw new Error("setFill: node '" + nd.name + "' (" + nd.type + ") has no fills");
        const paint = solidPaint(op.color, "setFill color");
        consent();
        if (nd.type === "TEXT") {
          const kept = await keepText(nd, () => stillInDocument(nd, "node", "setFill: "));
          stillInDocument(nd, "node", "setFill: ");
          consent();
          stillAsShown(nd);
          nd.fills = [paint];
          asLeft(nd);
          kept.settle();
          const change2 = { applied: ifDefined("id", op.nodeId), kind: "fill change", what: "the fill of '" + nd.name + "' (" + nd.id + ")", on: nd, restore: restoring(nd, kept) };
          changes.push(change2);
          return change2.applied;
        }
        const target = nd;
        const w = watch(target);
        addStyled(w, target, "fills", "fillStyleId", "fill");
        stillAsShown(target);
        target.fills = [paint];
        asLeft(target);
        w.settle();
        const change = {
          applied: ifDefined("id", op.nodeId),
          kind: "fill change",
          what: "the fill of '" + nd.name + "' (" + nd.id + ")",
          on: nd,
          // The paints, then the paint style they came from (setting paints detaches it) — unless the designer has given it
          // another fill since: that one stays, and is said.
          async restore(allowed2, _ours, pass = newRestorePass()) {
            w.decide(pass);
            if (!w.kept("fills")) {
              const old = styledTo(w, "fills");
              target.fills = old.v;
              if (typeof old.style === "string" && old.style && target.fillStyleId !== old.style) {
                await target.setFillStyleIdAsync(old.style);
                if (!allowed2()) throw new RestoreStopped("'Allow edits' was turned off");
              }
            }
            const parts = w.finish(pass);
            return parts.length ? keptSentence("'" + nd.name + "' (" + nd.id + ")", parts) : void 0;
          }
        };
        changes.push(change);
        return change.applied;
      }
      case "setText": {
        const nd = op.nodeId ? await nodeById(op.nodeId) : null;
        if (!nd) throw new Error("setText: no node with id '" + op.nodeId + "' (invalid or removed)");
        if (nd.type !== "TEXT") throw new Error("setText: node '" + nd.name + "' is a " + nd.type + ", not TEXT");
        await loadNodeFonts(nd);
        const still = () => stillInDocument(nd, "node", "setText: ");
        still();
        consent();
        const kept = await keepText(nd, still);
        still();
        consent();
        stillAsShown(nd);
        nd.characters = op.text || "";
        asLeft(nd);
        kept.settle();
        const change = { applied: ifDefined("id", op.nodeId), kind: "text change", what: "the text of '" + nd.name + "' (" + nd.id + ")", on: nd, restore: restoring(nd, kept) };
        changes.push(change);
        return change.applied;
      }
      // Resolved up front with the rest of the batch: here the target is known to exist and the names to match.
      case "setVariableMode":
      case "clearVariableMode": {
        if (!mode) throw new Error(op.op + ": the op was not resolved before the batch ran");
        consent();
        stillAsShown(mode.node);
        const change = applyMode(mode);
        asLeft(mode.node);
        changes.push(change);
        return change.applied;
      }
      // Resolved up front: the node and every destination exist and are of the kind their navigation goes to (reactions.ts).
      // Each keeps what it replaces.
      case "setReactions": {
        if (!proto || proto.kind !== "reactions") throw new Error("setReactions: the op was not resolved before the batch ran");
        consent();
        return applyReactions(proto, consent, changes);
      }
      case "setFlowStart":
      case "clearFlowStart": {
        if (!proto || proto.kind !== "flow") throw new Error(op.op + ": the op was not resolved before the batch ran");
        consent();
        stillAsShown(proto.node);
        const change = applyFlow(proto);
        asLeft(proto.node);
        changes.push(change);
        return change.applied;
      }
      // Resolved up front: its page exists, its fonts are loaded and its names resolved, so the build makes every node
      // without an await; only setting text styles awaits, and consent is checked after each (tree.ts buildTree). The
      // tree lands whole or not at all.
      case "createTree": {
        if (!tree) throw new Error("createTree: the op was not resolved before the batch ran");
        const gone = treeGone(tree);
        if (gone !== null) throw new Error(gone);
        consent();
        if (tree.update) return applyUpdate(tree, tree.update, consent, editsAllowedNow, changes);
        const made2 = await makeDest(tree.dest, consent, changes);
        const lost = destGone(tree.dest);
        if (lost !== null) throw new Error(lost);
        consent();
        const change = await buildTree(tree, consent, changes);
        changes.push(change);
        return made2.page || made2.section ? { ...change.applied, ...made2.page ? { pageCreated: made2.page } : {}, ...made2.section ? { sectionCreated: made2.section } : {} } : change.applied;
      }
      // Resolved up front: the node exists and has every field, the names resolved and the fonts loaded. The values it
      // replaces are kept; it puts itself back if it throws partway (patch.ts).
      case "patch": {
        if (!patch) throw new Error("patch: the op was not resolved before the batch ran");
        consent();
        return (await applyPatch(patch, consent, editsAllowedNow, changes)).applied;
      }
      // Resolved up front (rules.ts): every layer the rule matches, each a patch whose node, fields, fonts and names
      // resolved. Each keeps what it replaces, so a failure on any of them puts back all of them with the rest of the batch.
      case "patchWhere": {
        if (!rule) throw new Error("patchWhere: the op was not resolved before the batch ran");
        const group = {};
        const named2 = (t, e) => new Error("'" + t.name + "' (" + t.node.id + "), one of the " + rule.matches.length + " layers its rule matches: " + errMsg(e));
        for (const t of rule.matches) {
          consent();
          try {
            (await applyPatch(t, consent, editsAllowedNow, changes)).group = group;
          } catch (e) {
            if (e instanceof EditsRevoked || e instanceof ShownChanged) throw e;
            throw named2(t, e);
          }
        }
        for (const t of rule.matches) {
          try {
            stillInDocument(t.node);
          } catch (e) {
            throw named2(t, e);
          }
        }
        const first2 = rule.matches[0];
        return { matched: rule.matches.length, pages: rule.match.pages.length, ...first2 && first2.unbound ? { unbound: first2.unbound } : {} };
      }
      case "move": {
        if (!move) throw new Error("move: the op was not resolved before the batch ran");
        consent();
        const moved = (inDocument(move.node) ? [move.node, move.node.parent, move.parent] : []).filter((n) => n !== null && inDocument(n));
        for (const n of moved) stillAsShown(n);
        const change = applyMove(move);
        layersMoved();
        for (const n of moved) asLeft(n);
        changes.push(change);
        return change.applied;
      }
      // Source edits (sources.ts), resolved up front: a local variable or style, its modes, values, fonts and names. Each
      // keeps what it replaces and puts itself back if it throws partway.
      case "setVariable": {
        if (!variable3) throw new Error("setVariable: the op was not resolved before the batch ran");
        consent();
        stillAsShown(variable3.variable);
        const change = applyVariable(variable3, consent);
        asLeft(variable3.variable);
        changes.push(change);
        return change.applied;
      }
      case "setStyle": {
        if (!style) throw new Error("setStyle: the op was not resolved before the batch ran");
        consent();
        const change = await applyStyle(style, consent);
        changes.push(change);
        return change.applied;
      }
      // Resolved up front (swaps.ts): the instance lands where the layer is, carrying over what matches; the layer itself is
      // removed with the deletes, after every other op.
      case "replaceWithInstance": {
        if (!swap) throw new Error("replaceWithInstance: the op was not resolved before the batch ran");
        return applySwap(swap, consent, changes);
      }
      // Deletes are not run here: gatedWrites runs them after every other op (a deleted node cannot be brought back).
      case "delete":
        throw new Error("delete: deletes run after the rest of the batch");
      // Nor are the create tables: gatedWrites runs them before every other op (creates.ts applyCreates).
      case "createVariables":
      case "createStyles":
        throw new Error(op.op + ": the create tables run before the rest of the batch");
      default:
        throw new Error("unknown write op: " + op.op);
    }
  }
  async function applyWrites(ops, images) {
    const s = await submitWrites(ops, images);
    return "done" in s ? s.done : outcomeOf(s.card);
  }
  async function submitWrites(ops, images) {
    const list = Array.isArray(ops) ? ops : [];
    const r = await runBatch(list, images, "submit", NO_EXPECT);
    if ("skipped" in r || "stale" in r) return { done: notApplied() };
    return "card" in r ? r : { done: r.result };
  }
  var landedOf = (out) => out.prior ? mergeLanded(out.prior, out.landed) : out.landed;
  var NO_EXPECT = { rules: /* @__PURE__ */ new Map(), values: null };
  async function runBatch(list, images, mode, expect, prior, go, approved) {
    const out = { changes: [], layers: 0, landed: { imported: 0, images: 0 }, prior };
    const landed = () => landedOf(out);
    if (list.length) commitUndo();
    let r;
    previewWanted = mode === "preview" && go ? go : null;
    try {
      r = await gatedWrites(list, images, mode, out, expect, approved);
    } catch (e) {
      if (approved) approved();
      if (mode !== "preview" && list.length) announceThrown(e, out.changes.length > 0 || hasLanded(landed()));
      throw e;
    } finally {
      previewWanted = null;
    }
    if (list.length) commitUndo();
    if ("card" in r) return r;
    if ("stale" in r) return { stale: r.stale, landed: landed() };
    if (approved) approved();
    if (go && !go() && !r.ok && !r.applied.length && !keptLine.has(r) && !notWhole.has(r)) return { skipped: landed() };
    const all = landed();
    r = landedResult(r, all);
    if (mode !== "preview" && list.length) announce(r, all);
    if (mode === "submit" && list.length && r.refused !== "waiting") {
      rememberWrite(r);
      if (r.applied.length) countUnreviewed(out.layers);
    }
    return { result: r, changes: out.changes, landed: all };
  }
  function commitUndo() {
    try {
      figma.commitUndo();
    } catch (e) {
      console.error("[export] figma.commitUndo failed:", e);
    }
  }
  function announce(r, landed) {
    const n = r.applied.length;
    const edits = n + " edit" + (n === 1 ? "" : "s");
    const some = landed && hasLanded(landed) ? landed : null;
    let text = null;
    if (r.refused === "waiting") {
      say(WAITING, 0, false, false);
      return;
    }
    const kept = r.ok ? void 0 : keptLine.get(r);
    if (kept) text = kept.text + (some ? " " + kept.lead + " had already " + landedText(some) + "; that stays." : "");
    else if (r.refused === "edits-off") text = n ? "Design Twin applied " + edits + ", then stopped \u2014 'Allow edits' was turned off." + (some ? " It had already " + landedText(some) + "." : "") : "Design Twin refused an edit request \u2014 'Allow edits' is off." + (some ? " No layer changed, but it had already " + landedText(some) + "." : "");
    else if (r.refused === "rejected") text = some ? "Design Twin did not apply the edit request \u2014 it was rejected. No layer changed, but its preview had already " + landedText(some) + "." : "Design Twin did not apply the edit request \u2014 it was rejected. Nothing changed.";
    else if (r.refused === "unreviewed") text = "Design Twin did not apply an edit request: " + (r.error || "nobody reviewed it.");
    else if (r.ok && n) text = "Design Twin applied " + edits + " to this file.";
    else if (!r.ok && n) text = "Design Twin applied " + edits + " that could not be put back after one failed: " + (r.error || "unknown error");
    else if (!r.ok && r.restored && r.restored.length) text = "Design Twin undid " + r.restored.length + " earlier change" + (r.restored.length === 1 ? "" : "s") + " after an edit failed" + (some ? ", but it had already " + landedText(some) + ": " + refusalReason(r.error) : ": " + (r.error || "unknown error"));
    else if (!r.ok) text = some ? "Design Twin refused an edit request \u2014 no layer changed, but it had already " + landedText(some) + ": " + refusalReason(r.error) : REFUSED + refusalReason(r.error);
    if (text === null) return;
    say(text, n, r.ok);
  }
  var REFUSED = "Design Twin refused an edit request \u2014 nothing changed: ";
  var WAITING = "Design Twin refused another edit request while one waits for your review \u2014 nothing changed.";
  function announceRefused(error) {
    say(REFUSED + refusalReason(error), 0, false);
  }
  function announceWaiting() {
    toast(WAITING, true);
  }
  function say(text, applied, ok, toasts = true) {
    if (toasts) toast(text, !ok);
    const m = { type: "writes", applied, ok, text };
    figma.ui.postMessage(m);
  }
  function announceThrown(e, landed) {
    say(landed ? "Design Twin could not finish an edit request: " + errMsg(e) + " \u2014 some of it may be in the file." : "Design Twin could not run an edit request \u2014 nothing changed: " + errMsg(e), 0, false);
  }
  async function gatedWrites(list, images, mode, out, expect, approved) {
    const loose2 = /* @__PURE__ */ new Set();
    for (let round2 = 0; ; round2++) {
      let r;
      try {
        r = await batchWrites(list, images, mode, out, round2 ? { ...expect, loose: loose2, last: round2 >= MAX_ROUNDS } : expect, approved);
      } finally {
        setBatchPlan(null);
        setBatchImages(null);
        guardWith(null);
      }
      if (!("own" in r)) return r;
      const known = loose2.size;
      for (const f of r.own) loose2.add(f);
      if (loose2.size === known) round2 = MAX_ROUNDS;
      out.undoBefore = (out.undoBefore || 0) + r.steps;
      out.prior = landedOf(out);
      out.landed = { imported: 0, images: 0 };
      out.changes = [];
    }
  }
  var MAX_ROUNDS = 50;
  async function batchWrites(list, images, mode, out, expect, approved) {
    const applied = [];
    const waiting = mode === "submit" && list.length ? waitingTicket() : null;
    if (waiting !== null) return { ok: false, applied, refused: "waiting", error: waitingMessage(waiting) };
    if (list.length && !await editsAllowed()) {
      return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
    }
    if (list.length && figma.editorType === "dev") {
      const first2 = list[0];
      return {
        ok: false,
        applied,
        failedAt: 0,
        ...ifDefined("failedOp", first2 && first2.op),
        error: "the file is open in Dev Mode, which is read-only for plugins \u2014 switch to Design mode (Shift+D) and re-run the plugin to write. Reads and exports work in Dev Mode."
      };
    }
    for (const [i, op] of list.entries()) {
      const bad = writeOpError(op, i);
      if (bad !== null) return { ok: false, applied, failedAt: i, ...ifDefined("failedOp", op && op.op), error: bad };
    }
    const badSwaps = swapBatchError(list);
    if (badSwaps !== null) return { ok: false, applied, error: badSwaps };
    const badTable = imageTableError(images);
    if (badTable !== null) return { ok: false, applied, error: badTable + ". Nothing was changed." };
    const imgs = await checkImages(list, images);
    const resolveBatch = async () => {
      setBatchPlan(null);
      const creates2 = await resolveCreateOps(list);
      setBatchPlan(creates2.plan);
      const modes2 = await resolveModeOps(list);
      const protos2 = await resolvePrototypeOps(list);
      const trees2 = await resolveTreeOps(list, await bindTreeOps(list, creates2));
      const keyed = await resolveKeyed(list, trees2.targets);
      const patches2 = await resolvePatchOps(list);
      const rules2 = await resolveRuleOps(list, mode === "submit" ? { kind: "submit" } : { kind: "approved", expect: expect.rules });
      const structure2 = await resolveStructureOps(list, (i) => changesBefore(list, i));
      const sources2 = await resolveSourceOps(list);
      const swaps2 = await resolveSwapOps(list);
      const problems2 = [
        ...swaps2.problems,
        ...imgs.problems,
        ...creates2.problems,
        ...modes2.problems,
        ...protos2.problems,
        ...trees2.problems,
        ...keyed.problems,
        ...patches2.problems,
        ...rules2.problems,
        ...structure2.problems,
        ...sources2.problems,
        ...deleteConflicts(list, structure2.deletes, structure2.moves, protos2.targets),
        ...nestedDeletes(list, structure2.deletes, structure2.moves),
        ...removalConflicts(list, trees2.targets, structure2.moves, protos2.targets),
        ...moveConflicts(list, protos2.targets, structure2.moves),
        ...keyedDeleteConflicts(trees2.targets, structure2.deletes, structure2.moves),
        ...sectionDeleteConflicts(trees2.targets, structure2.deletes, structure2.moves),
        ...ruleConflicts(rules2.targets, trees2.targets, structure2.deletes, structure2.moves)
      ].sort((a, b) => a.index - b.index);
      return { creates: creates2, modes: modes2, protos: protos2, trees: trees2, patches: patches2, rules: rules2, structure: structure2, sources: sources2, swaps: swaps2, problems: problems2 };
    };
    const { creates, modes, protos, trees, patches, rules, structure, sources, swaps, problems } = await resolveBatch();
    const firstProblem = problems[0];
    if (firstProblem) {
      const changedNote = mode === "submit" ? "" : "the file changed while the write waited for review: ";
      return { ok: false, applied, failedAt: firstProblem.index, failedOp: firstProblem.op, error: changedNote + batchRefusal(problems, { landed: landedOf(out) }) };
    }
    for (const [i, d] of swapRemovals(swaps.targets)) structure.deletes.set(i, d);
    const firstSwap = [...swaps.targets.keys()][0];
    if (firstSwap !== void 0) {
      try {
        checkDeleteLimit(structure.deletes.values());
      } catch (e) {
        return { ok: false, applied, failedAt: firstSwap, failedOp: "replaceWithInstance", error: batchRefusal([{ index: firstSwap, op: "replaceWithInstance", message: errMsg(e) }], { landed: landedOf(out) }) };
      }
    }
    const targets = { trees: trees.targets, patches: patches.targets, rules: rules.targets, modes: modes.targets, protos: protos.targets, moves: structure.moves, deletes: structure.deletes, variables: sources.variables, styles: sources.styles, creates, swaps: swaps.targets };
    const bulkByRule = rules.targets.size > 0;
    const readCard = async () => {
      const reads = await readBatch(list, targets);
      out.layers = reads.layers;
      const decision = reviewDecision({ checkbox: await reviewWrites(), sourceEdits: reads.sourceEdits, bulkByRule, existingDeletes: existingDeleteCount(structure.deletes.values(), structure.moves), layers: reads.layers, sinceApproval: layersSinceApproval() });
      const lines = cardLines(list, reads.ops.map((o) => o.read));
      const shows = lines.map((l) => {
        const ids = [];
        let total = 0;
        let spot;
        for (const i of l.ops) {
          const o = reads.ops[i];
          if (!o) continue;
          total += o.ids.length;
          for (const id of o.ids) if (ids.length < SHOW_CAP && ids.indexOf(id) < 0) ids.push(id);
          if (!spot && o.spot) spot = o.spot;
        }
        return { ids, total: Math.max(total, ids.length), ...spot ? { spot } : {} };
      });
      const keyedResend = [...trees.targets.values()].some((t) => !!t.update);
      return {
        wait: decision.wait,
        view: {
          lines,
          shows,
          details: reviewLines(list),
          why: decision.wait ? decision.reason : "",
          previewable: previewOffered({ sourceEdits: reads.sourceEdits, bulkByRule, layers: reads.layers, deletes: structure.deletes.size > 0, keyedResend }),
          // What cannot be previewed is pictured as what goes (decision 26): each delete's layer, a keyed re-send's removals.
          // Every existing layer the batch changes, and where its moves land (the before picture's screens, uncapped).
          pictureIds: [...reads.ops.flatMap((o) => o.ids), ...[...structure.moves.values()].map((m) => m.parent.id)],
          moved: [...structure.moves.values()].map((m) => m.node.id),
          pictureOwn: [...structure.moves.values()].filter((m) => m.parent.type === "PAGE" || m.parent.type === "SECTION").map((m) => m.node.id),
          goes: { deleted: [...structure.deletes.values()].map((d) => d.node.id), removed: [...trees.targets.values()].flatMap((t) => t.update ? removalsOf(t.update).map((n) => n.id) : []) }
        }
      };
    };
    const staleCard = async (skip) => {
      if (!expect.values) return null;
      const values2 = await fileValues(list, targets);
      const changed = changedSince(expect.values, values2, skip);
      if (!changed && !skip) guardWith(values2.values(), expect.loose);
      return changed ? { changed, values: values2, view: (await readCard()).view } : null;
    };
    if (mode === "submit" && list.length) {
      const [values2, { view: view2, wait }] = await Promise.all([fileValues(list, targets), readCard()]);
      if (wait) {
        if (!editsAllowedNow()) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
        const shown4 = /* @__PURE__ */ new Map();
        for (const [i, t] of rules.targets) shown4.set(i, { token: t.match.token, ...t.selection ? { selection: t.selection } : {} });
        let from = { rules: shown4, values: values2 };
        const anew = (r) => {
          from = { rules: shown4, values: r.stale.values };
          return { stale: r.stale.view, changed: r.stale.changed, notes: r.stale.notes || [], landed: r.landed };
        };
        const card = openCard({
          ops: list,
          ...view2,
          // Each a run of its own on the plugin's run chain, after whatever runs now: the batch is resolved again then.
          apply: (prior, approved2) => queueWork(async () => {
            const r = await runBatch(list, images, "approved", from, prior, void 0, approved2);
            return "stale" in r ? anew(r) : "card" in r || "skipped" in r ? notApplied() : r.result;
          }),
          preview: (prior, hooks) => queueWork(async () => {
            if (hooks && !await hooks.first()) return null;
            const r = await runBatch(list, images, "preview", from, prior, hooks ? hooks.go : void 0);
            if ("stale" in r) return anew(r);
            if ("skipped" in r) return { result: notApplied(), putBack: async () => ({ failed: null, gone: [], restored: 0 }), landed: r.skipped, skipped: true };
            if ("card" in r) return { result: notApplied(), putBack: async () => ({ failed: null, gone: [], restored: 0 }) };
            const changes2 = r.changes;
            const made2 = [];
            for (const c of changes2) if (c.owns) for (const n of c.owns) made2.push(n.id);
            return { result: r.result, putBack: () => queueWork(() => putBack3(changes2)), landed: r.landed, made: made2 };
          }),
          announce
        });
        return { card };
      }
    }
    const stale = await staleCard();
    if (stale) return { stale };
    if (cardStopped()) return { ok: false, applied, error: "not previewed: the review ended first" };
    if (approved) approved();
    let madeImages = [];
    if (imgs.pending.length) {
      const m = await makeImages(imgs.pending, previewAllowed);
      out.landed.images += m.loaded;
      if (m.revoked) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
      setBatchImages(m.made);
      madeImages = m.images;
      const firstBad = m.problems[0];
      if (firstBad) return { ok: false, applied, failedAt: firstBad.index, failedOp: firstBad.op, error: batchRefusal(m.problems, { landed: landedOf(out) }) };
    }
    const changes = out.changes;
    countPropertySteps(changes);
    const rows = list.map(() => void 0);
    const swapped = /* @__PURE__ */ new Set();
    const fail = async (i, op, e) => {
      guardWith(null);
      const revoked = e instanceof EditsRevoked;
      const off = revoked || !editsAllowedNow();
      const { restored, failed, gone: gone2, stays, whole: whole3 } = off ? { restored: [], failed: [], whole: false, ...staying(changes) } : await restoreChanges(changes, editsAllowedNow);
      if (e instanceof ShownChanged && whole3 && !stays.length) {
        const again = await staleCard();
        guardWith(null);
        if (again) return { stale: { ...again, notes: failed } };
        if (!failed.length && !gone2.length && e.fields.length && !e.fields.some((f) => f.endsWith("\n" + UNREADABLE)) && !expect.last) return { own: e.fields, steps: propertyCalls() + changes.filter((c) => c.kind === "added property" || c.kind === "edited property").length };
      }
      const kept = !revoked && off && stays.length ? "; 'Allow edits' was turned off before the batch could put back its " + countChanges(stays) + ", so they stay applied" : "";
      const r = {
        ok: false,
        // What stays: every change not put back (a patch stopped partway included), and the deletes already run.
        applied: [...stays.map((c) => c.applied), ...rows.filter((a, j) => a !== void 0 && (a.deleted === true || swapped.has(j)))],
        failedAt: i,
        failedOp: op && op.op,
        error: errMsg(e) + [...failed, ...gone2.map(goneSentence)].map((s) => "; " + s).join("") + kept,
        ...revoked ? { refused: "edits-off" } : {},
        ...restored.length ? { restored: restoredRows(restored.slice().reverse()) } : {}
      };
      const left = gone2.filter(leftSomething).map(goneSentence);
      if (failed.length || stays.length || left.length || kept) notWhole.add(r);
      if (left.length && !r.applied.length && !restored.length) {
        keptLine.set(r, {
          text: (revoked ? "Design Twin stopped \u2014 'Allow edits' was turned off" : "Design Twin could not apply an edit request (" + errMsg(e) + ")") + ", and not all of it could be put back: " + left.join("; ") + ".",
          lead: "It"
        });
      }
      return r;
    };
    const refuseLate = async (late) => {
      const firstLate = late[0];
      const { restored, failed, stays } = await restoreChanges(changes, editsAllowedNow);
      const r = {
        ok: false,
        applied: stays.map((c) => c.applied),
        ...firstLate ? { failedAt: firstLate.index, failedOp: firstLate.op } : {},
        error: batchRefusal(late, { landed: landedOf(out), failed }),
        ...restored.length ? { restored: restored.map((c) => c.applied).reverse() } : {}
      };
      if (failed.length || stays.length) notWhole.add(r);
      return r;
    };
    const stoppedByCard = async () => {
      const { restored, failed, stays } = await restoreChanges(changes, editsAllowedNow);
      const r = {
        ok: false,
        applied: stays.map((c) => c.applied),
        error: "the review ended before this preview landed" + failed.map((f) => "; " + f).join(""),
        ...restored.length ? { restored: restored.map((c) => c.applied).reverse() } : {}
      };
      if (failed.length || stays.length) notWhole.add(r);
      return r;
    };
    const revokedAfterCreates = () => ({
      ok: false,
      applied: changes.map((c) => c.applied),
      refused: "edits-off",
      error: "'Allow edits' was turned off in the Design Twin plugin once this batch's create tables had run: they stay applied (listed in `applied`), and nothing else ran. Tick 'Allow edits' in the plugin window, then retry the rest."
    });
    if (creates.targets.size) {
      if (!editsAllowedNow()) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
      if (creates.importCount) {
        const { problems: late, revoked, imported } = await creates.imports(previewAllowed);
        out.landed.imported += imported || 0;
        if (revoked) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
        const firstLate = late[0];
        if (firstLate) return { ok: false, applied, failedAt: firstLate.index, failedOp: firstLate.op, error: batchRefusal(late, { landed: landedOf(out) }) };
      }
      try {
        for (const [i, row] of await applyCreates(creates, consent, changes)) rows[i] = row;
      } catch (e) {
        const at3 = e instanceof CreateFailed ? e.index : list.findIndex(isCreateOp);
        const op = list[at3];
        if (op) return fail(at3, op, e instanceof CreateFailed ? e.reason : e);
        throw e;
      }
    }
    for (const step of [trees, patches, rules, sources]) {
      if (!step.importCount) continue;
      if (cardStopped()) return stoppedByCard();
      if (!editsAllowedNow()) return changes.length ? revokedAfterCreates() : { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
      const { problems: late, revoked, imported } = await step.imports(previewAllowed);
      out.landed.imported += imported || 0;
      if (revoked && cardStopped() && editsAllowedNow()) return stoppedByCard();
      if (revoked) return changes.length ? revokedAfterCreates() : { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
      if (late.length) return refuseLate(late);
    }
    if (imgs.pending.length || creates.importCount || [trees, patches, rules, sources].some((x) => x.importCount > 0)) {
      const late = await staleCard((i) => creates.targets.has(i));
      if (late) {
        const { restored, failed, stays, whole: whole3 } = await restoreChanges(changes, editsAllowedNow);
        if (whole3 && !stays.length) return { stale: { ...late, notes: failed } };
        const r = { ok: false, applied: stays.map((c) => c.applied), error: "the file changed while the write was starting (" + late.changed.join(", ") + "), so it did not run" + failed.map((f) => "; " + f).join(""), ...restored.length ? { restored: restored.map((c) => c.applied).reverse() } : {} };
        notWhole.add(r);
        return r;
      }
    }
    const warnings = [...trees.targets].reduce((all, [i, t]) => all.concat(t.summary.warnings.map((w) => "ops[" + i + "]." + w)), []);
    for (const [i, op] of list.entries()) if ((op.op === "patch" || op.op === "patchWhere") && isPatchSet(op.set)) for (const w of checkPatch(op.set).summary.warnings) warnings.push("ops[" + i + "]." + w);
    takeRunWarnings();
    for (const [i, op] of list.entries()) {
      if (op.op === "delete" || isCreateOp(op)) continue;
      try {
        startOp(i);
        rows[i] = await applyWrite(op, {
          mode: modes.targets.get(i),
          proto: protos.targets.get(i),
          tree: trees.targets.get(i),
          patch: patches.targets.get(i),
          move: structure.moves.get(i),
          variable: sources.variables.get(i),
          style: sources.styles.get(i),
          rule: rules.targets.get(i),
          swap: swaps.targets.get(i)
        }, changes);
      } catch (e) {
        return fail(i, op, e);
      }
      const bound = trees.targets.get(i);
      const row = rows[i];
      if (bound && bound.bind && row) {
        row.bind = bound.bind;
        delete row.unbound;
      }
      if (bound) for (const m of bound.landed) warnings.push("ops[" + i + "]: " + m);
      for (const m of takeRunWarnings()) warnings.push("ops[" + i + "]: " + m);
    }
    const orphans = /* @__PURE__ */ new Map();
    for (const [i, t] of trees.targets) {
      const op = list[i];
      if (!op || !t.update) continue;
      try {
        orphans.set(i, await orphanWarnings(removalsOf(t.update)));
      } catch (e) {
        return fail(i, op, e);
      }
    }
    for (const [i, t] of structure.deletes) {
      const op = list[i];
      if (!op) continue;
      try {
        checkDelete(t);
        stillGoing(i);
      } catch (e) {
        return fail(i, op, e);
      }
    }
    if (mode === "submit" && firstDeleteIndex(structure.deletes) !== void 0 && existingDeleteCount(structure.deletes.values()) > 0) {
      const at3 = firstDeleteIndex(structure.deletes);
      const op = at3 === void 0 ? void 0 : list[at3];
      if (at3 !== void 0 && op) return fail(at3, op, new Error("a layer this plugin session did not create was put inside a node the batch deletes while it ran, so the delete would need the designer's review; no delete ran \u2014 send the batch again (it will wait for their review)"));
    }
    if (mode === "submit") for (const [i, t] of structure.deletes) {
      const op = list[i];
      const main = mainRemovedWith(t.node);
      if (op && main) return fail(i, op, new Error("the delete would now change the main component '" + main.name + "' (a layer was moved while the batch ran), so it needs the designer's review; no delete ran \u2014 send the batch again (it will wait for their review)"));
    }
    const firstDelete = [...structure.deletes.keys()][0];
    const firstDeleteOp = firstDelete === void 0 ? void 0 : list[firstDelete];
    if (firstDelete !== void 0 && firstDeleteOp) {
      try {
        checkDeleteLimit(structure.deletes.values());
      } catch (e) {
        return fail(firstDelete, firstDeleteOp, e);
      }
    }
    for (const [i, t] of trees.targets) {
      const op = list[i];
      if (!op || !t.update) continue;
      try {
        stillInDocument(t.update.root);
        for (const n of removalsOf(t.update)) checkRemoval(t.update, n);
        stillGoing(i);
      } catch (e) {
        return fail(i, op, e);
      }
    }
    for (const [i, t] of structure.deletes) {
      const op = list[i];
      if (!op) continue;
      try {
        consent();
        const removed = applyDelete(t);
        fileChanged();
        const made2 = op.op === "replaceWithInstance" ? rows[i] : void 0;
        if (made2) {
          swapped.add(i);
          const at3 = changes.findIndex((c) => c.applied === made2);
          if (at3 >= 0) changes.splice(at3, 1);
        } else rows[i] = removed;
      } catch (e) {
        const r = await fail(i, op, e);
        if ("stale" in r || "own" in r) return r;
        const gone2 = rows.filter((a, j) => a !== void 0 && (a.deleted === true || swapped.has(j))).length;
        return gone2 ? { ...r, error: r.error + "; " + gone2 + " node(s) deleted before it cannot be brought back by the plugin (the designer's Cmd-Z in Figma takes back the whole batch, the deletes included)" } : r;
      }
    }
    const gone = [];
    const goneRows = [];
    const lostWith = async (i, op, e) => {
      const r = await fail(i, op, e);
      if ("stale" in r || "own" in r) return r;
      const deleted = rows.filter((a) => a !== void 0 && a.deleted === true).length;
      const lost = (deleted ? [deleted + " node(s) deleted"] : []).concat(gone);
      return lost.length ? { ...r, applied: r.applied.concat(goneRows), error: r.error + "; already gone before it, which cannot be brought back: " + lost.join(", ") } : r;
    };
    for (const [i, t] of trees.targets) {
      const op = list[i];
      if (!op || !t.update) continue;
      const row = rows[i];
      if (row) {
        const n = removalCount(t.update);
        if (n) row.removed = n;
        else delete row.removed;
      }
      for (const m of orphans.get(i) || []) warnings.push("ops[" + i + "]: " + m);
      try {
        for (const n of removalsOf(t.update)) {
          if (!inDocument(n)) continue;
          consent();
          const what = (n.type === "COMPONENT" && n.parent && n.parent.type === "COMPONENT_SET" ? "variant '" : "'") + n.name + "' (" + n.id + ")";
          const id = n.id;
          n.remove();
          fileChanged();
          gone.push(what);
          goneRows.push({ id, deleted: true });
        }
      } catch (e) {
        return lostWith(i, op, e);
      }
    }
    for (const [i, t] of trees.targets) {
      const op = list[i];
      const comp = t.update ? t.update.component : void 0;
      if (!op || !comp || !comp.defs.remove.length) continue;
      const row = rows[i];
      const owner = comp.defs.owner;
      try {
        const names = removeDefs(comp.defs, consent, (name) => {
          gone.push("the property '" + name + "' of '" + owner.name + "'");
          goneRows.push({ id: owner.id, propsRemoved: [name] });
        });
        if (row) {
          if (names.length) row.propsRemoved = names;
          else delete row.propsRemoved;
        }
      } catch (e) {
        return lostWith(i, op, e);
      }
    }
    const done = rows.filter((a) => a !== void 0);
    const undo = propertyUndoSteps() + (out.undoBefore || 0);
    return { ok: true, applied: done, ...warnings.length ? { warnings } : {}, ...undo > 1 ? { undoSteps: undo, undoNote: undoNote(undo) } : {}, ...madeImages.length ? { images: madeImages } : {} };
  }
  function notApplied() {
    return { ok: false, applied: [], error: "the write could not run. Nothing was changed." };
  }
  async function putBack3(changes) {
    commitUndo();
    const { restored, failed, stays, gone } = await restoreChanges(changes, editsAllowedNow);
    commitUndo();
    const went = gone.map(goneSentence);
    const left = gone.filter(leftSomething).map(goneSentence);
    if (!failed.length && !left.length) return { failed: null, gone: went, restored: restored.length };
    const r = { ok: false, applied: stays.map((c) => c.applied), error: "The preview of this write could not all be put back: " + [...failed, ...went].join("; ") + (stays.length ? " \u2014 what stays is listed in `applied`." : ".") };
    if (!stays.length) keptLine.set(r, { text: left.length ? "Design Twin could not put all of the preview back: " + [...left, ...failed].join("; ") + "." : "Design Twin put the preview back, but kept what you changed since: " + failed.join("; ") + ".", lead: "Its preview" });
    return { failed: r, gone: went, restored: restored.length };
  }
  function undoNote(steps2) {
    return "Figma records each component property a write declares, edits or deletes as its own undo step, so this write takes " + steps2 + " Undos (Cmd-Z) to take back fully; each Undo takes back the part of the write after the previous property call (a new component still being built when a step ended is left hidden).";
  }
  function keyedDeleteConflicts(targets, deletes, moves) {
    const out = [];
    for (const [i, t] of targets) {
      if (!t.update) continue;
      const touched = touchedBy(t.update);
      for (const [d, del] of deletes) {
        for (const id of idsDeletedWith(del.node, moves)) {
          if (!touched.has(id)) continue;
          out.push({ index: d, op: "delete", message: "it deletes '" + id + "', part of the result the keyed re-send in ops[" + i + "] updates (deletes run after every other op); drop one of the two" });
          break;
        }
      }
    }
    return out;
  }
  function firstDeleteIndex(deletes) {
    return [...deletes.keys()].sort((a, b) => a - b)[0];
  }
  function sectionDeleteConflicts(targets, deletes, moves) {
    const out = [];
    if (!deletes.size) return out;
    const gone = /* @__PURE__ */ new Map();
    for (const [i, t] of deletes) for (const id of idsDeletedWith(t.node, moves)) if (!gone.has(id)) gone.set(id, i);
    for (const [i, t] of targets) {
      const sec = t.dest.section ? t.dest.section.node : null;
      const by = sec ? gone.get(sec.id) : void 0;
      if (sec && by !== void 0) out.push({ index: i, op: "createTree", message: "it lands in section '" + sec.name + "' (" + sec.id + "), which ops[" + by + "] of this batch deletes (deletes run after every other op); drop one of the two" });
    }
    return out;
  }
  function removalConflicts(list, targets, moves, protos) {
    const gone = /* @__PURE__ */ new Map();
    for (const [i, t] of targets) {
      if (!t.update) continue;
      for (const n of removalsOf(t.update)) for (const id of idsDeletedWith(n, moves)) if (!gone.has(id)) gone.set(id, i);
    }
    const out = [];
    if (!gone.size) return out;
    for (const [index, op] of list.entries()) {
      for (const k of ["nodeId", "parentId"]) {
        const id = op[k];
        const by = id === void 0 ? void 0 : gone.get(id);
        if (by === void 0 || by === index) continue;
        out.push({ index, op: op.op, message: "`" + k + "` '" + String(id) + "' is removed by the keyed re-send in ops[" + by + "] (its spec no longer has it; removals run after every other op); drop one of the two" });
        break;
      }
      const t = protos.get(index);
      const lost = t ? destinationIds(t).filter((id) => gone.has(id))[0] : void 0;
      if (lost !== void 0) out.push({ index, op: op.op, message: "destination '" + lost + "' is removed by the keyed re-send in ops[" + String(gone.get(lost)) + "] (its spec no longer has it; removals run after every other op); drop one of the two" });
    }
    return out;
  }
  function moveConflicts(list, protos, moves) {
    const out = [];
    if (!moves.size || !protos.size) return out;
    const moved = /* @__PURE__ */ new Map();
    for (const [i, m] of moves) for (const n of [m.node, ...nodesBelow(m.node)]) if (!moved.has(n.id)) moved.set(n.id, i);
    for (const [index, t] of protos) {
      const op = list[index] ? String(list[index].op) : "setReactions";
      const own4 = moved.get(t.node.id);
      if (own4 !== void 0) {
        out.push({ index, op, message: "'" + t.name + "' (" + t.node.id + ") is moved by ops[" + own4 + "] of this batch (it, or a layer above it), so what it may link to or start is not known until it lands; do it in a later batch" });
        continue;
      }
      const hit = destinationIds(t).filter((id) => moved.has(id))[0];
      if (hit !== void 0) out.push({ index, op, message: "destination '" + hit + "' is moved by ops[" + String(moved.get(hit)) + "] of this batch (it, or a layer above it), so where it may be linked from is not known until it lands; wire it in a later batch" });
    }
    return out;
  }
  function ruleConflicts(rules, trees, deletes, moves) {
    if (!rules.size) return [];
    const gone = /* @__PURE__ */ new Map();
    for (const [i, t] of deletes) for (const id of idsDeletedWith(t.node, moves)) if (!gone.has(id)) gone.set(id, i);
    for (const [i, t] of trees) {
      if (!t.update) continue;
      for (const n of removalsOf(t.update)) for (const id of idsDeletedWith(n, moves)) if (!gone.has(id)) gone.set(id, i);
    }
    const out = [];
    if (!gone.size) return out;
    for (const [index, r] of rules) {
      for (const id of r.ids) {
        const by = gone.get(id);
        if (by === void 0) continue;
        out.push({ index, op: "patchWhere", message: "its rule matches '" + id + "', which ops[" + by + "] of this batch removes (removals run after every other op); narrow the rule or drop one of the two" });
        break;
      }
    }
    return out;
  }
  function deleteConflicts(list, deletes, moves, protos) {
    const gone = /* @__PURE__ */ new Map();
    for (const [i, t] of deletes) for (const id of idsDeletedWith(t.node, moves)) if (!gone.has(id)) gone.set(id, i);
    const out = [];
    for (const [index, op] of list.entries()) {
      for (const k of ["nodeId", "parentId"]) {
        const id = op[k];
        const by = id === void 0 ? void 0 : gone.get(id);
        if (by === void 0 || by === index) continue;
        out.push({ index, op: op.op, message: "`" + k + "` '" + String(id) + "' is deleted by ops[" + by + "] of this batch (deletes run after every other op); drop one of the two" });
        break;
      }
      const t = protos.get(index);
      const lost = t ? destinationIds(t).filter((id) => gone.has(id))[0] : void 0;
      if (lost !== void 0) out.push({ index, op: op.op, message: "destination '" + lost + "' is deleted by ops[" + String(gone.get(lost)) + "] of this batch (deletes run after every other op); drop one of the two" });
    }
    return out;
  }

  // ../bridge/src/change-feed.ts
  var CHANGE_FEED_CAP = 1e3;
  function stableStyleId(eventId) {
    const at3 = eventId.indexOf(",");
    return at3 < 0 ? eventId : eventId.slice(0, at3 + 1);
  }

  // src/change-feed.ts
  var ring = [];
  var base = 0;
  var seq2 = 0;
  function nextSeq() {
    return ++seq2;
  }
  var evictedThrough = 0;
  var startedAt = "";
  var watched = [];
  function str3(read) {
    try {
      const v = read();
      return typeof v === "string" ? v : void 0;
    } catch (e) {
      return void 0;
    }
  }
  function listOf(v) {
    const out = [];
    if (Array.isArray(v)) for (let i = 0; i < v.length; i++) out.push(v[i]);
    return out;
  }
  function strings(v) {
    const out = [];
    for (const x of listOf(v)) if (typeof x === "string" && out.indexOf(x) < 0) out.push(x);
    return out;
  }
  function originOf(v) {
    return v === "LOCAL" ? "local" : v === "REMOTE" ? "remote" : void 0;
  }
  var NODE_TYPES = { CREATE: "create", DELETE: "delete", PROPERTY_CHANGE: "change" };
  var STYLE_TYPES = { STYLE_CREATE: "create", STYLE_DELETE: "delete", STYLE_PROPERTY_CHANGE: "change" };
  function typeOf(table, v) {
    return typeof v === "string" && Object.prototype.hasOwnProperty.call(table, v) ? table[v] : void 0;
  }
  function ancestorIds(node) {
    const out = [];
    try {
      let p = node.parent;
      while (isRecord(p)) {
        const cur = p;
        const t = str3(() => cur.type);
        if (t === "PAGE" || t === "DOCUMENT") break;
        const id = str3(() => cur.id);
        if (id === void 0) break;
        out.push(id);
        p = cur.parent;
      }
    } catch (e) {
    }
    return out;
  }
  function push(r) {
    ring.push(r);
    while (ring.length > CHANGE_FEED_CAP) {
      const out = ring.shift();
      if (out) evictedThrough = out.seq;
    }
  }
  function record(r) {
    const last3 = ring[ring.length - 1];
    if (r.type === "change" && last3 && last3.type === "change" && last3.kind === r.kind && last3.id === r.id && last3.origin === r.origin) {
      ring.pop();
      const props = (last3.properties || []).slice();
      for (const p of r.properties || []) if (props.indexOf(p) < 0) props.push(p);
      const merged = { ...last3, ...r, properties: props };
      if (r.name === void 0 && last3.name !== void 0) merged.name = last3.name;
      if (r.parentId === void 0 && last3.parentId !== void 0) merged.parentId = last3.parentId;
      if (r.ancestors === void 0 && last3.ancestors !== void 0) merged.ancestors = last3.ancestors;
      push(merged);
      return;
    }
    push(r);
  }
  function onNodeChanges(event, w) {
    try {
      if (!isRecord(event) || !Array.isArray(event.nodeChanges)) return;
      const list = listOf(event.nodeChanges);
      const at3 = (/* @__PURE__ */ new Date()).toISOString();
      const page = str3(() => w.page.name);
      if (page !== void 0) w.name = page;
      const createdNow = /* @__PURE__ */ new Map();
      for (const c of list) {
        if (!isRecord(c)) continue;
        const type = typeOf(NODE_TYPES, c.type);
        const node = isRecord(c.node) ? c.node : {};
        const id = typeof c.id === "string" ? c.id : str3(() => node.id);
        if (type === void 0 || id === void 0 || id === "__proto__") continue;
        const rec = { seq: 0, at: at3, kind: "node", type, id, page: w.name, pageId: w.pageId };
        const name = type === "delete" ? void 0 : str3(() => node.name);
        if (name !== void 0) rec.name = name;
        const nodeType = str3(() => node.type);
        if (nodeType !== void 0) rec.nodeType = nodeType;
        const props = type === "change" ? strings(c.properties) : [];
        if (type === "change") rec.properties = props;
        if (type === "create" || props.indexOf("parent") >= 0) {
          const parentId = str3(() => {
            const p = node.parent;
            return isRecord(p) ? p.id : void 0;
          });
          if (parentId !== void 0) rec.parentId = parentId;
          if (parentId !== void 0) rec.ancestors = ancestorIds(node);
        }
        const origin = originOf(c.origin);
        if (origin) rec.origin = origin;
        const made2 = createdNow.get(id);
        if (type === "change" && made2) {
          if (name !== void 0) made2.name = name;
          if (rec.parentId !== void 0) made2.parentId = rec.parentId;
          if (rec.ancestors !== void 0) made2.ancestors = rec.ancestors;
          continue;
        }
        rec.seq = nextSeq();
        record(rec);
        if (type === "create") {
          const kept = ring[ring.length - 1];
          if (kept) createdNow.set(id, kept);
        }
      }
    } catch (e) {
    }
  }
  function onStyleChanges(event) {
    try {
      if (!isRecord(event) || !Array.isArray(event.styleChanges)) return;
      const list = listOf(event.styleChanges);
      const at3 = (/* @__PURE__ */ new Date()).toISOString();
      for (const c of list) {
        if (!isRecord(c)) continue;
        const type = typeOf(STYLE_TYPES, c.type);
        if (type === void 0 || typeof c.id !== "string") continue;
        const rec = { seq: 0, at: at3, kind: "style", type, id: stableStyleId(c.id) };
        const style = c.style;
        if (isRecord(style) && type !== "delete") {
          const name = str3(() => style.name);
          if (name !== void 0) rec.name = name;
          const styleType = str3(() => style.type);
          if (styleType !== void 0) rec.styleType = styleType;
          const key = str3(() => style.key);
          if (key !== void 0) rec.styleKey = key;
        }
        if (type === "change") rec.properties = strings(c.properties);
        const origin = originOf(c.origin);
        if (origin) rec.origin = origin;
        rec.seq = nextSeq();
        record(rec);
      }
    } catch (e) {
    }
  }
  function watchPage(page, atStart) {
    const pageId = str3(() => page.id);
    if (pageId === void 0) return;
    for (const w2 of watched) if (w2.pageId === pageId) return;
    const name = str3(() => page.name);
    const w = { page, pageId, name: name === void 0 ? "" : name, from: atStart ? seq2 : nextSeq() };
    page.on("nodechange", (e) => onNodeChanges(e, w));
    watched.push(w);
  }
  function startChangeFeed() {
    startedAt = (/* @__PURE__ */ new Date()).toISOString();
    base = 1 + Math.floor(Math.random() * 2 ** 52);
    seq2 = base;
    evictedThrough = base;
    try {
      watchPage(figma.currentPage, true);
    } catch (e) {
      console.error("[export] change feed: could not watch the current page:", e);
    }
    try {
      figma.on("currentpagechange", () => {
        try {
          watchPage(figma.currentPage, false);
        } catch (e) {
          console.error("[export] change feed: could not watch the new page:", e);
        }
      });
    } catch (e) {
      console.error("[export] change feed: no currentpagechange:", e);
    }
    try {
      figma.on("stylechange", onStyleChanges);
    } catch (e) {
      console.error("[export] change feed: no stylechange:", e);
    }
  }
  function getChanges(since) {
    const from = since === void 0 || since === 0 ? base : since;
    const first2 = ring[0];
    const pages = [];
    for (const w of watched) {
      const name = str3(() => w.page.name);
      if (name !== void 0) w.name = name;
      pages.push({ page: w.name, pageId: w.pageId, ...w.from > from ? { partial: true } : {} });
    }
    const changes = [];
    for (const r of ring) if (r.seq > from) changes.push({ ...r, ...r.properties ? { properties: r.properties.slice() } : {}, ...r.ancestors ? { ancestors: r.ancestors.slice() } : {} });
    const dropped = from < base || from < evictedThrough || from > seq2;
    return { cursor: seq2, oldest: first2 ? first2.seq : seq2 + 1, dropped, watching: { startedAt, pages }, changes };
  }

  // src/bridge.ts
  var bridgeRun = (cmd, id) => ({ source: "bridge", label: cmd, ...ifDefined("requestId", id) });
  var INSTANCE_ID = "fig-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  var INSTANCE_STARTED_AT = Date.now();
  function readFileKey() {
    try {
      return typeof figma.fileKey === "string" ? figma.fileKey : void 0;
    } catch {
      return void 0;
    }
  }
  async function handleBridge(cmd, args, id) {
    const parsed = parseCommandRequest(cmd, args);
    if (!parsed.ok) {
      if (cmd === "write" && !isEmptyBatch(args)) announceRefused(parsed.error);
      throw new Error(parsed.error);
    }
    const req = parsed.req;
    if (req.cmd === "write") return bridgeWrite(req.args, id);
    if (req.cmd === "writeTicket") return answerTicket(req.args.ticket, holdOf(req.args.holdMs), req.args.cancel === true);
    return scheduleRun(runKind(req.cmd), work(req), bridgeRun(req.cmd, id));
  }
  var isEmptyBatch = (args) => {
    const ops = typeof args === "object" && args !== null ? args.ops : void 0;
    return Array.isArray(ops) && ops.length === 0;
  };
  async function bridgeWrite(args, id) {
    const arrived = Date.now();
    const waiting = waitingTicket();
    if (waiting !== null) {
      if (args.ops.length) announceWaiting();
      return { ok: false, applied: [], refused: "waiting", error: waitingMessage(waiting) };
    }
    const s = await scheduleRun(runKind("write"), () => submitWrites(args.ops, args.images), bridgeRun("write", id));
    return "done" in s ? s.done : holdNew(s.card, Math.max(0, holdOf(args.holdMs) - (Date.now() - arrived)));
  }
  function work(req) {
    switch (req.cmd) {
      // The probe for the multi-file question: run it in two files at once and compare `instanceId`.
      // An identity read — it must stay answerable DURING a long export, since "is the other file's
      // connection still alive while this one works?" is half of what it exists to measure.
      //
      // It answers four things in one call:
      //   instanceId / startedAt / uptimeMs — two distinct ids => two instances really do coexist; a
      //     CHANGED id on a later call => Figma tore the plugin runtime down and re-ran it (the
      //     southleft/figma-console-mcp#67 failure), which a reconnect alone would not reveal.
      //   fileKey                          — undefined => `enablePrivatePluginApi` is not in effect for
      //     a locally-imported plugin, so routing must fall back to a server-minted connection id.
      //   file / page                      — human labels for a connection listing, never routing keys.
      case "whoami":
        return async () => {
          const fileKey = readFileKey();
          const r = {
            instanceId: INSTANCE_ID,
            startedAt: INSTANCE_STARTED_AT,
            uptimeMs: Date.now() - INSTANCE_STARTED_AT,
            file: figma.root.name,
            page: figma.currentPage.name,
            pageId: figma.currentPage.id,
            editorType: figma.editorType,
            // Baked in at build time (build.ts's esbuild `define`) from
            // figma-plugin/package.json — the one way to tell a stale plugin in Figma apart from a
            // freshly reloaded one, since neither startedAt nor code.js's mtime can. Reused verbatim by
            // the `hello` announcement below (main.ts's get-identity -> ui.html -> bridge), so `whoami`,
            // `dtwin list clients` and `dtwin doctor` can never disagree about which build is running.
            pluginVersion: "0.3.1",
            fileKey: fileKey === void 0 ? null : fileKey,
            fileKeyAvailable: typeof fileKey === "string" && fileKey.length > 0,
            // So figma_write's dry run can say a real write would be refused before anyone sends one.
            editsAllowed: await editsAllowed(),
            // …and whether it would wait for the designer's review in the plugin window (review-policy.ts reads these).
            reviewWrites: await reviewWrites(),
            reviewLayers: layersSinceApproval()
          };
          const waiting = waitingTicket();
          if (waiting !== null) r.reviewWaiting = waiting;
          return r;
        };
      case "ping":
        return async () => {
          const r = { pong: true, page: figma.currentPage.name, file: figma.root.name };
          const fileKey = readFileKey();
          if (fileKey !== void 0) r.fileKey = fileKey;
          const w = lastWrite();
          if (w) r.lastFigmaWrite = w;
          return r;
        };
      // The extraction/write commands mutate shared per-run state (and the document): exclusive runs, on the
      // same chain the UI's manual runs use, so a bridge pull and a manual export can never overlap.
      case "exportFull": {
        const a = req.args;
        return () => collectFull(a);
      }
      // The tokens/styles/components-only pull — no page/frame walk, no assets. See collect.ts's
      // collectDesignSystemOnly for the one tradeoff (library-variable completeness).
      case "exportDesignSystem": {
        const a = req.args;
        return () => collectDesignSystemOnly(a);
      }
      // The library-file pull: exclusive like its export siblings (listLibraries is only a scene read). It
      // runs the full catalog build and mutates the same per-run state they do.
      case "exportLibrary": {
        const a = req.args;
        return () => collectLibraryFile(a);
      }
      case "exportSelection": {
        const a = req.args;
        return () => collectSelection(a);
      }
      case "exportNode": {
        const a = req.args;
        return () => collectNode(a.nodeId, a);
      }
      // The on-demand single-node screenshot — deliberately its own op rather than a mode of exportNode:
      // it skips serialize() and the recursive asset walk entirely (see collectScreenshot's comment), so
      // routing it through exportNode's shape would mislead a caller into thinking it got a tree back.
      case "screenshot": {
        const a = req.args;
        return () => collectScreenshot(a.nodeId, ifDefined("scale", a.scale));
      }
      case "getSelection":
        return async () => figma.currentPage.selection.map((n) => ({ id: n.id, name: n.name, type: n.type }));
      // The change feed's records after `since` (change-feed.ts): a copy out of the plugin's own ring, no node read.
      case "getChanges": {
        const since = req.args.since;
        return async () => getChanges(since);
      }
      // Scene reads, these three and getSelection: the cheap maps you consult to decide WHICH deep pull to run.
      // They mutate none of the per-run state an exclusive run owns, but they wait for the run ahead of them (it
      // may hold skipInvisibleInstanceChildren on — commands.ts RunKind), unbracketed: a listing behind a long
      // export waits for it, and a listing in an idle file answers at once.
      case "listPages": {
        const a = req.args;
        return () => listPages(a);
      }
      case "listChildren": {
        const nodeId = req.args.nodeId;
        return () => listChildren(nodeId);
      }
      // Its document walk is one findAllWithCriteria per page with skipInvisibleInstanceChildren on — the same
      // cost class as listPages depth 2, not that of an export.
      case "listLibraries":
        return () => listLibraries();
      // handleBridge runs these two itself (bridgeWrite, answerTicket): a write's hold comes after its run.
      case "write":
      case "writeTicket":
        return async () => {
          throw new Error(req.cmd + " is answered by handleBridge");
        };
      // figma_write's dry run, the half only the file can answer: how much a source edit carries to (sources.ts), and what
      // a create table would make or update (creates.ts). Reads only, so it needs no "Allow edits"; a scene run, so it
      // waits for a write ahead of it.
      case "writeImpact": {
        const ops = req.args.ops;
        return () => designImpact(ops);
      }
      default: {
        const exhaustive = req;
        throw new Error("unknown cmd: " + String(exhaustive));
      }
    }
  }

  // src/messages.ts
  var UI_TO_MAIN_TYPES = /* @__PURE__ */ new Set([
    "get-token",
    "set-token",
    "get-identity",
    "run-selection",
    "run-full",
    "get-allow-edits",
    "set-allow-edits",
    "get-review-writes",
    "set-review-writes",
    "review-answer",
    "review-show",
    "cancel",
    "bridge"
  ]);
  function isUIToMain(x) {
    if (!x || typeof x !== "object") return false;
    const t = x.type;
    return typeof t === "string" && UI_TO_MAIN_TYPES.has(t);
  }

  // src/main.ts
  globalThis.__designExport = { serialize, collectSelection, collectNode, collectScreenshot, collectFull, collectDesignSystemOnly, collectLibraryFile, listPages, listChildren, buildDesignSystem, applyWrites, listLibraries, collectLibraryComponents, serializeRun, requestCancel, assetRetention };
  figma.showUI(__html__, { width: 360, height: 380, themeColors: true });
  console.log("[export] main.ts loaded (main thread)");
  var post3 = (m) => figma.ui.postMessage(m);
  async function runExport(label9, collect, toFiles) {
    let r;
    try {
      r = await serializeRun(collect, { source: "ui", label: label9 });
    } catch (e) {
      post3({ type: "error", message: errMsg(e) });
      return;
    }
    const { files, layerFiles, summary, warnings } = toFiles(r);
    post3({ type: "files", files, ...ifDefined("layerFiles", layerFiles), assets: r.assets, summary, warnings: warnings ? warnings.length : 0 });
  }
  var runSelection = () => runExport("current selection", () => collectSelection(), (r) => ({
    files: [
      { name: `${r.screenName}.json`, content: exportJsonText(r.screen), copyable: true },
      { name: "variables.json", content: exportJsonText(r.variables) }
    ],
    summary: `${r.screenName} \u2014 ${r.assets.length} asset(s)`,
    warnings: r.screen.manifest && r.screen.manifest.warnings
  }));
  var SEP = "__";
  var runFull = () => runExport("design system + page frames", () => collectFull(), (r) => {
    const { meta, layerFiles, indexFiles, rootIndex } = buildPageLayout(r.layersDoc, SEP);
    const ds = buildDesignSystemLayout(r.designSystem, SEP);
    const dsParts = ds.files.filter((f) => f.path !== "design-system.json");
    const batch = [...layerFiles, ...indexFiles, ...dsParts].map((f) => ({ name: f.path, content: exportJsonText(f.data) }));
    return {
      files: [
        { name: "design-system.json", content: exportJsonText(ds.manifest) },
        { name: rootIndex, content: exportJsonText(meta) }
      ],
      layerFiles: batch,
      summary: `${layerFiles.length} layer(s) across ${meta.pageDirs.length} page(s), ${(r.designSystem.variables || []).length} vars, ${(r.designSystem.components || []).length} components, ${r.assets.length} asset(s)`,
      ...ifDefined("warnings", r.layersDoc.manifest && r.layersDoc.manifest.warnings)
    };
  });
  function notifySelection() {
    const sel = figma.currentPage.selection;
    const first2 = sel[0];
    post3({ type: "selection", count: sel.length, name: first2 ? first2.name : null });
  }
  figma.ui.onmessage = async (raw) => {
    if (!isUIToMain(raw)) return;
    switch (raw.type) {
      case "get-token": {
        const token = await figma.clientStorage.getAsync("bridgeToken");
        post3({ type: "token", token: typeof token === "string" ? token : "" });
        break;
      }
      case "set-token": {
        await figma.clientStorage.setAsync("bridgeToken", raw.token || "");
        break;
      }
      case "get-identity": {
        let identity = {};
        try {
          identity = await handleBridge("whoami", {});
        } catch (e) {
          identity = { error: errMsg(e) };
        }
        post3({ type: "identity", identity });
        break;
      }
      case "get-allow-edits": {
        post3({ type: "allow-edits", allowed: await editsAllowed() });
        break;
      }
      case "set-allow-edits": {
        const allowed2 = await setEditsAllowed(raw.allowed === true);
        if (!allowed2) endReviews("edits-off");
        post3({ type: "allow-edits", allowed: allowed2 });
        break;
      }
      case "get-review-writes": {
        post3({ type: "review-writes", on: await reviewWrites() });
        break;
      }
      case "set-review-writes": {
        post3({ type: "review-writes", on: await setReviewWrites(raw.on !== false) });
        break;
      }
      case "review-answer": {
        const a = raw.action;
        if (typeof raw.id === "string" && (a === "apply" || a === "reject" || a === "preview" || a === "keep" || a === "put-back")) answerReview(raw.id, a, raw.reason);
        break;
      }
      // A card's Show me / Show all: select and zoom (no undo step); the window says what it did.
      case "review-show": {
        if (typeof raw.id !== "string") break;
        let text;
        try {
          text = await showLines(raw.id, typeof raw.index === "number" ? raw.index : -1);
        } catch (e) {
          text = "Could not show it: " + errMsg(e);
        }
        post3({ type: "review-shown", text });
        break;
      }
      case "run-selection": {
        await runSelection();
        break;
      }
      case "run-full": {
        await runFull();
        break;
      }
      case "cancel": {
        if (raw.id !== void 0) {
          cancelBridgeRequest(raw.id);
          break;
        }
        if (raw.scope === "bridge") {
          cancelBridgeRuns();
          break;
        }
        const hit = requestCancel();
        post3({ type: "cancel-ack", accepted: !!hit, label: hit ? hit.label : null });
        break;
      }
      case "bridge": {
        let result;
        let error;
        try {
          result = await handleBridge(raw.cmd, raw.args, raw.id);
        } catch (e) {
          error = errMsg(e);
        }
        post3({ type: "bridge-result", ...ifDefined("id", raw.id), ok: !error, result, ...ifDefined("error", error) });
        break;
      }
      default: {
        const _exhaustive = raw;
        void _exhaustive;
      }
    }
  };
  figma.on("selectionchange", notifySelection);
  startChangeFeed();
  try {
    notifySelection();
  } catch (e) {
    console.error("[export] notifySelection failed:", e);
  }
  console.log("[export] main thread ready \u2014 onmessage registered");
})();

// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/capture-page.ts
import fs9 from "node:fs";
import path7 from "node:path";
import { parseArgs as parseArgs2 } from "node:util";

// design-to-code/probe-browser.ts
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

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
  const find = (path8) => {
    const steps = /^html((?: > | )[^\s>]+:nth-child\(\d+\))*$/.test(path8) ? Array.from(path8.slice(4).matchAll(/( > | )([^\s>]+):nth-child\((\d+)\)/g)) : null;
    if (steps === null) {
      try {
        return document.querySelector(path8);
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
  const controlText2 = (e) => {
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
  const put2 = (n, v) => {
    n.nodeValue = "";
    n.nodeValue = v;
  };
  const maskedText = (root = null, own2 = false) => {
    const top = root ?? document.documentElement, found = masked ?? [], had = new Set(found.map((m) => m.node));
    if (maskedAll || !top) return found;
    const fresh = [];
    const left = [], looks = /* @__PURE__ */ new Map();
    const open = (e) => {
      if (/^(script|style|template|noscript|input|textarea|select|option|optgroup)$/i.test(e.tagName)) return;
      const inside = [...Array.from(e.childNodes ?? []), ...e.shadowRoot ? Array.from(e.shadowRoot.childNodes) : []];
      for (let k = inside.length - 1; k >= 0; k--) {
        const n = inside[k];
        if (n && (n.nodeType === 3 || n.nodeType === 1 && !own2)) left.push({ n, of: e });
      }
    };
    open(top);
    for (let at2 = left.pop(); at2; at2 = left.pop()) {
      const { n, of } = at2;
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
        for (const m of found) put2(m.node, m.secret);
        masked = null;
        maskedAll = false;
      });
    }
    for (const m of fresh) {
      found.push(m);
      put2(m.node, m.drawn);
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
      const size2 = s.getPropertyValue("tab-size").trim(), n = parseFloat(size2);
      if (n >= 0) stop = Math.round(/[a-z]$/.test(size2) ? n / (0.6 * (parseFloat(s.getPropertyValue("font-size")) || 16)) : n);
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
            const t = controlText2(c);
            if (t === null || !("text" in t)) walk(c);
            else {
              const shows = asDrawn(c, t.text, getComputedStyle(c));
              out += ` ${lines ? shows.replace(/\n/g, "\uFDD0") : shows} `;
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
      let at2 = el, k = 1;
      for (; at2; at2 = parent(at2)) {
        const had = scales.get(at2);
        if (had !== void 0) {
          k = had;
          break;
        }
        up.push(at2);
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
  const within2 = (el, anc) => {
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
    const outOfFlow2 = (e, pseudo = null) => /^(absolute|fixed)$/.test(css(e, "position", pseudo));
    const faded = chain((p) => css(p, "opacity") === "0" && outOfFlow2(p));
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
          const len = (s, size2) => s.endsWith("%") ? parseFloat(s) / 100 * size2 : parseFloat(s);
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
          const at2 = (s, auto) => s === void 0 || s === "auto" ? auto : parseFloat(s);
          const T = at2(v[0], 0), R = at2(v[1], pr.width), B = at2(v[2], pr.height), L = at2(v[3], 0);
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
        if (!c || c === "none" || c === "normal" || css(e, "display", ps) === "none" || /^(hidden|collapse)$/.test(css(e, "visibility", ps)) || css(e, "opacity", ps) === "0" && outOfFlow2(e, ps)) continue;
        const str3 = /^"([\s\S]*)"$/.exec(c) ?? /^'([\s\S]*)'$/.exec(c);
        const s = str3 ? str3[1] ?? "" : null;
        const fill = !clear2(css(e, "background-color", ps));
        const paints = s === null || /\S/.test(s) || set(e, "background-image", ps) || set(e, "mask-image", ps) || fill && (s !== "" || !chrome(host));
        if (paints && area(host, host.getBoundingClientRect()) > 1) return `${ps} content`;
      }
      if (/list-item/.test(css(e, "display")) && (!/^(none)?$/.test(css(e, "list-style-type")) || set(e, "list-style-image") || !/^(normal|none)?$/.test(css(e, "content", "::marker"))) && area(e, e.getBoundingClientRect()) > 1) return "a list marker";
      if ((!/^(visible|clip)$/.test(css(e, "overflow-x")) || !/^(visible|clip)$/.test(css(e, "overflow-y"))) && !/^(none|normal)?$/.test(css(e, "content", "::scroll-button(*)")) && area(e, e.getBoundingClientRect()) > 1) return "a scroll button";
      if (!/^(none)?$/.test(css(e, "scroll-marker-group")) && area(e, e.getBoundingClientRect()) > 1) return "a scroll-marker group";
      if (e === box) {
        if (/\b(url|image|image-set|cross-fade|element|paint|[a-z-]*gradient)\(/i.test(css(e, "background-image"))) return "its own background image";
        if (set(e, "border-image-source")) return "its own border image";
        const sides2 = ["top", "right", "bottom", "left"].map((k) => ({ w: /^(none|hidden)$/.test(css(e, `border-${k}-style`)) ? 0 : parseFloat(css(e, `border-${k}-width`)) || 0, c: css(e, `border-${k}-color`) }));
        const painted = sides2.filter((d) => d.w > 0 && !clear2(d.c));
        if (new Set(painted.map((d) => d.c)).size > 1) return "its own border in more than one colour";
        const ws = sides2.map((d) => d.w > 0 && !clear2(d.c) ? d.w : 0);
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
        const paints = !clear2(css(e, "background-color")) || painted.length > 0 || layers.length > 0;
        if (paints && set(e, "mask-image")) return "its own paint under a mask";
        const cp = css(e, "clip-path");
        if (paints && cp !== "" && cp !== "none" && !/^inset\(0(px)?( 0(px)?){0,3}( round .*)?\)$/.test(cp)) return "its own paint under a clip-path";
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
    const gone = chain((p) => css(p, "opacity") === "0");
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
      const near2 = isAnc || fr !== null && meets(fr);
      const sr = f.shadowRoot;
      for (const k of Array.from(f.children ?? [])) ftodo.push({ f: k, near: near2 });
      if (sr) for (const k of Array.from(sr.children)) ftodo.push({ f: k, near: near2 });
      if (!fr || !near2 || pinned(f) || !shown(f) || gone(f)) continue;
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
        const str3 = /^"([\s\S]*)"$/.exec(c) ?? /^'([\s\S]*)'$/.exec(c);
        if (!(str3 === null || /\S/.test(str3[1] ?? "") || set(f, "background-image", ps) || set(f, "mask-image", ps))) continue;
        let q = fr;
        if (pos === "absolute") {
          let cb = f;
          while (cb && css(cb, "position") === "static" && !holdsFixed(cb)) cb = up(cb);
          const cr0 = cb ? cb.getBoundingClientRect() : null;
          const n = (k) => parseFloat(css(f, k, ps)) || 0;
          const x = (cr0 && cb ? cr0.x + (parseFloat(css(cb, "border-left-width")) || 0) : -scrollX) + n("left") + n("margin-left");
          const y = (cr0 && cb ? cr0.y + (parseFloat(css(cb, "border-top-width")) || 0) : -scrollY) + n("top") + n("margin-top");
          const extra2 = css(f, "box-sizing", ps) === "border-box" ? [0, 0] : [n("padding-left") + n("padding-right") + n("border-left-width") + n("border-right-width"), n("padding-top") + n("padding-bottom") + n("border-top-width") + n("border-bottom-width")];
          const w = n("width") + (extra2[0] ?? 0), h = n("height") + (extra2[1] ?? 0);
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
    controlText: controlText2,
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
    within: within2,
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
var byPath = (page, path8) => page.locator(pathEngine ? `${PATH_ENGINE}=${path8}` : path8);

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);
var firstLine = (e) => errMsg(e).split("\n")[0] ?? "";
var errCode = (e) => e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : void 0;

// design-to-code/types.ts
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// design-to-code/probe-browser.ts
var PLAYWRIGHT_PACKAGES = ["playwright", "@playwright/test", "playwright-core"];
function isPlaywrightModule(x) {
  if (typeof x !== "object" || x === null || !("chromium" in x)) return false;
  const c = x.chromium;
  return typeof c === "object" && c !== null && "launch" in c && typeof c.launch === "function";
}
function installHint(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  if (has("pnpm-lock.yaml")) return "pnpm add -D playwright && pnpm exec playwright install chromium";
  if (has("yarn.lock")) return "yarn add -D playwright && yarn playwright install chromium";
  if (has("bun.lock") || has("bun.lockb")) return "bun add -d playwright && bunx playwright install chromium";
  return "npm i -D playwright && npx playwright install chromium";
}
function browserHint(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  if (has("pnpm-lock.yaml")) return "pnpm exec playwright install chromium";
  if (has("yarn.lock")) return "yarn playwright install chromium";
  if (has("bun.lock") || has("bun.lockb")) return "bunx playwright install chromium";
  return "npx playwright install chromium";
}
function projectRequire(dir) {
  return createRequire(path.join(path.resolve(dir), "package.json"));
}
function packageDirInProject(dir, name) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const pkg = path.join(d, "node_modules", ...name.split("/"));
    if (fs.existsSync(path.join(pkg, "package.json"))) return pkg;
    if (path.dirname(d) === d) return null;
  }
}
function installedInProject(dir, name, file) {
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  const target = real(file) ?? path.resolve(file);
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const pkg = real(path.join(d, "node_modules", ...name.split("/")));
    if (pkg !== null && (target === pkg || target.startsWith(pkg + path.sep))) return true;
    if (path.dirname(d) === d) return false;
  }
}
var notInProject = (name, file) => `${name}: resolved outside the project's node_modules (${file}) \u2014 not loaded`;
function resolvePlaywright(dir) {
  const abs = path.resolve(dir);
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
  const pnp = fs.existsSync(path.join(abs, ".pnp.cjs")) ? " \u2014 this project uses Yarn Plug'n'Play, which Bun cannot resolve packages through: ask the user to set `nodeLinker: node-modules` in .yarnrc.yml and run `yarn install`, then re-run the probe" : "";
  return { ok: false, reason: `no playwright package resolvable from ${path.join(abs, "package.json")} (${tried.join("; ")})${pnp}`, hint: installHint(abs) };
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
    ok2 = fs.statSync(p).isFile();
    if (ok2) fs.accessSync(p, fs.constants.X_OK);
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

// design-to-code/reveal-page.ts
import { setTimeout as sleep } from "node:timers/promises";

// design-to-code/probe-capture.ts
function walkCapture(input) {
  const dt = window.__dt;
  const masks = dt.maskedText();
  const sizes = dt.sizes(), getComputedStyle2 = sizes.style;
  const pathOf = dt.paths();
  const r24 = (n) => Math.round(n * 100) / 100;
  const pageRect = (r) => ({ x: r24(r.x + scrollX), y: r24(r.y + scrollY), w: r24(r.width), h: r24(r.height) });
  const pxOrNull = (v) => {
    const t = v.trim();
    if (t === "normal" || t === "") return 0;
    if (!/^-?[\d.]+px$/.test(t)) return null;
    return r24(parseFloat(t));
  };
  const skipped = {};
  const skip = (why) => {
    skipped[why] = (skipped[why] || 0) + 1;
  };
  let count2 = 0;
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
    const read = (n, shown, s) => {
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
      const e = n, own2 = getComputedStyle2(e);
      if (e.tagName.toLowerCase() === "br") {
        start = null;
        return false;
      }
      if (own2.getPropertyValue("display").trim() === "none") return false;
      const shows = shown && !fades(own2);
      return inner(e).some((c) => read(c, shows && (c.nodeType !== 3 || visible(own2)), own2));
    };
    return nodes.some((n) => read(n, n.nodeType !== 3 || visible(style), style)) ? start : null;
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
      const e = n, own2 = getComputedStyle2(e);
      if (own2.getPropertyValue("display").trim() === "none") return;
      if (e.tagName.toLowerCase() === "br") {
        if (on) lineBreak();
        return;
      }
      for (const c of inner(e)) walk(c, own2);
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
    const at2 = (node, offset) => {
      letter.setStart(node, offset);
      letter.setEnd(node, offset + 1);
      return letter.getClientRects()[0];
    };
    const a = at2(range.startContainer, range.startOffset), z = at2(last.node, last.offset);
    if (!a || !z) return lines;
    const pitch = parseFloat(style.getPropertyValue("line-height")) || z.height;
    return lines + Math.min(empty, Math.max(0, Math.round((z.top - a.top) / pitch) + 1 - lines));
  };
  const rectsOf = (nodes, range, hyphened = false) => {
    if (hyphened) {
      const letter = document.createRange();
      letter.setStart(range.startContainer, range.startOffset);
      letter.setEnd(range.startContainer, range.startOffset + 1);
      const own2 = Array.from(letter.getClientRects()).pop();
      return rectsOf(nodes, range).filter((r) => !own2 || r.bottom > (own2.top + own2.bottom) / 2);
    }
    const all = Array.from(range.getClientRects());
    if (!nodes.some((n, i) => n.nodeType === 1 && floatsIn(n).length > 0 || i > 0 && floats.has(n.previousSibling))) return all;
    const part = document.createRange(), out = [];
    let on = false, done = false;
    const read = (n) => {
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
      } else if (n.nodeType === 1) for (const c of inner(n)) read(c);
    };
    for (const n of nodes) read(n);
    return out.length ? out : all;
  };
  const endOf = (nodes, style, at2) => {
    let end = null;
    const read = (n, shown) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", length2 = (at2 && n === at2.node ? v.slice(0, at2.offset) : v).trimEnd().length;
        if (shown && length2) end = { node: n, offset: length2 };
        return at2 !== null && n === at2.node;
      }
      if (n.nodeType !== 1) return false;
      const s = getComputedStyle2(n);
      if (s.getPropertyValue("display").trim() === "none") return false;
      const own2 = shown && !fades(s);
      return inner(n).some((c) => read(c, own2 && (c.nodeType !== 3 || visible(s))));
    };
    nodes.some((n) => read(n, n.nodeType !== 3 || visible(style)));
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
      const own2 = rectsOf(nodes, range, hyphened).filter((b) => b.width > 0 && b.height > 0), x = Math.min(...own2.map((b) => b.left)), y = Math.min(...own2.map((b) => b.top));
      const right = Math.max(...own2.map((b) => b.right)), bottom = Math.max(...own2.map((b) => b.bottom));
      if (own2.length) r = { x, y, left: x, top: y, right, bottom, width: right - x, height: bottom - y };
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
      const e = n, tag = e.tagName.toLowerCase(), own2 = getComputedStyle2(e);
      if (own2.getPropertyValue("display").trim() === "none") return false;
      if (tag === "br") {
        last = null;
        return false;
      }
      if (tag === "slot") return true;
      return inner(e).some((c) => wraps(c, own2));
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
      return dt.markSpaces(v.replace(/\t/g, (_tab, at2) => {
        range.setStart(n, from + at2);
        range.setEnd(n, from + at2 + 1);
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
      const el = n, own2 = getComputedStyle2(el);
      const shows = shown && !fades(own2);
      if (el.tagName.toLowerCase() === "br") return shows && visible(own2) && on && !done ? "\uFDD0" : "";
      return inner(el).map((c) => chars(c, shows && (c.nodeType !== 3 || visible(own2)), own2)).join("");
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
  const backgroundsOf2 = (image, size2, repeat) => {
    const sizes2 = listOf(size2), repeats2 = listOf(repeat);
    return listOf(image).flatMap((layer, i) => {
      const m = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)$/.exec(layer);
      const url = m ? m[1] || m[2] || m[3] || "" : "";
      return url ? [{ url, size: sizes2[i % sizes2.length] || "auto", repeat: repeats2[i % repeats2.length] || "repeat" }] : [];
    });
  };
  const tracks = (v) => {
    const t = v.replace(/\[[^\]]*\]/g, " ").trim();
    if (!t || t === "none") return [];
    return t.split(/\s+/).map((x) => /^-?[\d.]+px$/.test(x) ? r24(parseFloat(x)) : NaN).filter((n) => Number.isFinite(n));
  };
  const stylesOf = (owner, nodes, written, start, to, text, given = {}) => {
    const host = written.getPropertyValue("display").trim() === "contents" ? boxAround(owner) : null, style = host ? getComputedStyle2(host) : written;
    takingAll();
    const first = start ?? startOf(nodes, written, null), bare = first && startOf(nodes, written, first, true), at2 = (p) => p !== void 0 && bare !== null && p.offset === bare.offset;
    const headed = bare ? heads.get(bare.node) : void 0, head = at2(headed?.from) ? headed : void 0;
    const ruled = bare ? firstLines.get(bare.node) : void 0, rules = at2(ruled?.from) ? ruled?.rules ?? [] : [];
    const lineTo = rules.length ? secondLine(nodes, written, bare) : null;
    const words = px(written, "word-spacing"), spaced = words ? { space: { words } } : {};
    if (!host && !head && !rules.length && !(given.lead && !given.by) && !nodes.some((n) => n.nodeType === 1 && !/^w?br$/i.test(n.tagName))) return spaced;
    const get = (s, p) => s.getPropertyValue(p).trim();
    const height = (s) => pxOrNull(get(s, "line-height") === "normal" ? "" : get(s, "line-height")) || null;
    const strut = height(style), size2 = parseFloat(get(style, "font-size"));
    const lines = (s, around) => ["underline", "line-through"].filter((l) => around.includes(l) || get(s, "text-decoration-line").split(" ").includes(l));
    const none = lines(style, []);
    const fontOf2 = (s, deco, seen2 = 1) => {
      const own2 = height(s);
      return {
        paths: [],
        face: ["font-family", "font-weight", "font-style"].some((p) => get(s, p) !== get(style, p)),
        family: get(s, "font-family"),
        size: parseFloat(get(s, "font-size")),
        weight: parseFloat(get(s, "font-weight")),
        style: get(s, "font-style"),
        lineHeight: strut === null ? null : Math.max(strut, own2 || 0),
        letterSpacing: parseFloat(get(s, "letter-spacing")) || 0,
        ...px(s, "word-spacing") ? { wordSpacing: px(s, "word-spacing") } : {},
        color: get(s, "color"),
        transform: get(s, "text-transform"),
        decoration: deco.join(" "),
        ...seen2 < 1 ? { opacity: r24(seen2) } : {}
      };
    };
    const ruledFonts = /* @__PURE__ */ new Set(), shownIn2 = /* @__PURE__ */ new Set();
    const placeOf = (f, rule = false) => {
      const key = JSON.stringify(f), own2 = known2.get(key);
      if (own2 === -1) return own2;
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
      const own2 = r.own.getPropertyValue(p), line = r.line.getPropertyValue(p);
      return line !== own2 && s.getPropertyValue(p) === own2 && p !== "text-decoration-line" ? line : v;
    }, s.getPropertyValue(p)) });
    const underLine = rules.flatMap((r) => lines(r.line, []));
    const fonts = [], ownPaths = [], known2 = /* @__PURE__ */ new Map([[JSON.stringify(fontOf2(style, none)), -1]]);
    let all = "", on = !start, done = false, lost = false;
    let unseen = false;
    const stretches = [];
    const offset = (s, sameSize) => {
      const v = get(s, "vertical-align"), shift = (p) => Math.abs(parseFloat(get(s, p)) || 0) > 0;
      return /^(sub|super|middle)$/.test(v) || /^(text-)?(top|bottom)$/.test(v) && !sameSize || /^-?[\d.]/.test(v) && parseFloat(v) !== 0 || get(s, "position") === "relative" && ["top", "right", "bottom", "left"].some(shift);
    };
    const read = (n, d, shown) => {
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
          const font2 = letter || onFirst ? placeOf(fontOf2(onFirst ? onLine(drawn2) : drawn2, ["underline", "line-through"].filter((l) => d.deco.includes(l) || letter && lines(drawn2, []).includes(l) || onFirst && underLine.includes(l)), d.seen), true) : d.font;
          all += v.slice(begin, c2);
          stretches.push({ ...d, font: font2, end: all.length, node: n, from: begin, ...unseen ? { after: true } : {} });
          if (v.slice(begin, c2).trim()) unseen = false;
          begin = c2;
        }
        if (v.trim() && (d.moved || d.odd)) lost = true;
        return;
      }
      if (n.nodeType !== 1) return;
      const c = n, own2 = getComputedStyle2(c);
      if (c.tagName.toLowerCase() === "br") {
        if (on) {
          all += "\n";
          stretches.push({ ...d, end: all.length, node: null, from: 0 });
        }
        return;
      }
      const seen2 = d.seen * (parseFloat(get(own2, "opacity")) || 1), under = lines(own2, d.deco), f = fontOf2(own2, under, seen2), at3 = placeOf(f);
      const shows = shown && !fades(own2);
      const now = {
        font: at3,
        seen: seen2,
        e: c,
        s: own2,
        deco: under,
        moved: d.moved || offset(own2, f.size === parseFloat(get(getComputedStyle2(d.e), "font-size")) && own2.getPropertyValue("line-height") === getComputedStyle2(d.e).getPropertyValue("line-height")),
        odd: d.odd || /override/.test(get(own2, "unicode-bidi")) || /overline/.test(get(own2, "text-decoration-line")) || /text/.test(get(own2, "background-clip") + get(own2, "-webkit-background-clip"))
      };
      for (const k2 of inner(c)) read(k2, now, shows && (k2.nodeType !== 3 || visible(own2)));
    };
    let inLine = rules.length > 0;
    for (const n of nodes) read(n, { font: host ? placeOf(fontOf2(written, lines(written, none))) : -1, seen: 1, e: owner, s: written, deco: host ? lines(written, none) : none, moved: false, odd: false }, n.nodeType !== 3 || visible(written));
    const parts = [];
    const blank = (c) => c !== void 0 && c.trim() === "";
    let j = 0, k = 0, font = -1, seen = null;
    const spots = [];
    const next = () => {
      while ((stretches[k] || { end: Infinity }).end <= j) k++;
      const st = stretches[k], f = st && fonts[st.font], paths = f ? f.paths : ownPaths;
      if (st && st.node && st !== seen && !blank(all[j])) {
        seen = st;
        if (f) shownIn2.add(f);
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
    const highs = highsOf(stretches, fonts, spots, all, text, strut, size2), room = gapsIn(owner, written, stretches, spots, text, given, (f) => {
      const own2 = fonts[f];
      return own2 ? { letters: own2.letterSpacing, words: own2.wordSpacing ?? 0, lined: own2.decoration !== "" } : { letters: px(written, "letter-spacing"), words, lined: none.length > 0 };
    });
    const between2 = words || highs.length || Object.keys(room).length ? { space: { ...words ? { words } : {}, ...room, ...highs.length ? { highs } : {} } } : {};
    const drawn = (f) => {
      const own2 = fonts[f];
      return own2 !== void 0 && shownIn2.has(own2);
    };
    lost = lost || parts.some((p) => p.font >= 0 && !drawn(p.font) && (fonts[p.font] || { decoration: "" }).decoration !== none.join(" "));
    const used = fonts.filter((f) => shownIn2.has(f));
    const mixed = lost ? { mixed: true } : {};
    if (!used.length) return { ...mixed, ...between2 };
    const out = { parts: [], fonts: used, own: ownPaths };
    for (const p of parts) {
      const f = fonts[p.font], own2 = f && drawn(p.font) ? { font: used.indexOf(f) } : {}, last = out.parts[out.parts.length - 1];
      if (last && last.font === own2.font) last.text += p.text;
      else out.parts.push({ text: p.text, ...own2 });
    }
    if (highs.length || used.some((f) => f.size !== size2 || f.lineHeight !== strut)) {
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
      if (bottom > top) out.box = { y: r24(top + scrollY), h: r24(bottom - top) };
    }
    return { styles: out, ...mixed, ...between2 };
  };
  const highsOf = (stretches, fonts, spots, all, text, strut, size2) => {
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
        if (f && f.size > size2) on2.big = true;
        if (!f) on2.own ??= mid;
        else if (!on2.others.has(st.font)) on2.others.set(st.font, mid);
      }
    }
    const beside = /* @__PURE__ */ new Map();
    for (const l of lines) if (l.own !== void 0) {
      for (const [f, mid] of l.others) if (!beside.has(f)) beside.set(f, l.own - mid);
    }
    let from = null, big = false, plain = 0, down = 0, most = 0;
    for (const l of lines) {
      const at2 = l.own ?? [...l.others].flatMap(([f, mid]) => {
        const by2 = beside.get(f);
        return by2 === void 0 ? [] : [mid + by2];
      })[0];
      plain += l.high;
      down += l.high;
      big ||= l.big;
      if (at2 === void 0) continue;
      if (from === null || big || Math.abs(at2 - from - down) > strut) {
        from = at2;
        plain = down = 0;
        big = l.big;
        continue;
      }
      most = Math.max(most, Math.abs(at2 - from - plain));
      const by = at2 - from - down;
      if (by >= 0.75) {
        l.needs = r24(l.high + by);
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
    const put2 = (i, by) => {
      gaps.set(i, r24((gaps.get(i) ?? 0) + by));
    };
    const join = (i, by) => {
      joins.set(i, r24((joins.get(i) ?? 0) + by));
    };
    const stretchAt = (j) => {
      while (k > 0 && (stretches[k - 1]?.end ?? 0) > j) k--;
      while ((stretches[k]?.end ?? Infinity) <= j) k++;
      return k;
    };
    const boxAt = (j, end) => {
      for (let i = j; i < end; i++) {
        const at2 = stretchAt(i), st = stretches[at2];
        if (!st?.node) continue;
        const offset = st.from + i - (stretches[at2 - 1]?.end ?? 0);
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
      for (let at2 = e; at2 && at2 !== owner && !dt.within(other, at2); at2 = dt.parent(at2)) sum += sidesOf(getComputedStyle2(at2), side);
      return r24(sum);
    };
    const { align } = sideOf(style), rtl = style.getPropertyValue("direction").trim() === "rtl", RTL2 = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/, before = rtl ? "right" : "left", after = rtl ? "left" : "right";
    const cloned = (s) => /clone/.test(s.getPropertyValue("box-decoration-break") + s.getPropertyValue("-webkit-box-decoration-break"));
    const mixed = rtl || RTL2.test(text) || stretches.some((q) => q.e !== owner && getComputedStyle2(q.e).getPropertyValue("direction").trim() === "rtl");
    const blank = (i) => !(text[i] ?? "").trim(), whole = !text.includes("\n");
    const inkBefore = (i) => {
      let w = i - 1;
      while (w > 0 && blank(w)) w--;
      return w;
    };
    const opens = (i, by) => {
      if (Math.abs(by) <= 0.1) return;
      if (align === (rtl ? "left" : "right")) {
        if (blank(i - 1)) put2(i - 1, by);
        return;
      }
      if (rtl) {
        join(i, 0);
        put2(i, by);
      } else join(i, by);
    };
    const closes = (i, by) => {
      if (Math.abs(by) <= 0.1) return;
      if (!rtl) put2(i, by);
      else if (align !== "right") join(i + 1, by);
      else if (blank(i + 1)) put2(i + 1, by);
    };
    if (mixed && stretches.some((q) => q.e !== owner || q.after)) {
      const row = [];
      const flush = () => {
        row.sort((a, b) => a.r.left - b.r.left || a.r.right - b.r.right);
        for (const [n, z] of row.entries()) {
          const a = row[n - 1], gap = a ? r24(z.r.left - a.r.right) : 0;
          if (!a || Math.abs(gap) <= 0.1) continue;
          if (!blank(a.i) && !blank(z.i) && Math.abs(a.i - z.i) === 1 && spacing(stretches[stretchAt(spots[a.i] ?? 0)]?.font ?? -1).lined) join(Math.max(a.i, z.i), gap);
          else put2(blank(a.i) || !blank(z.i) ? a.i : z.i, gap);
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
        const gap = left && !mixed ? r24(right.left - left.right) : 0;
        if (Math.abs(gap) > 0.1) {
          if (!spacing(from.font).lined) put2(i - 1, gap);
          else if (blank(i) && !spacing(on.font).lined) put2(i, gap);
          else join(i, gap);
        }
        continue;
      }
      const around = on.after && !rtl ? blockOf(owner) : null, room = around?.known && !takingAll().some((f) => f.right > around.left && f.left < around.right && f.top < right.bottom + scrollY && f.bottom > (last ?? right).top + scrollY) ? around : null, block = align === "left" ? room : null;
      if (on.after && !block) lost = true;
      const w = inkBefore(i), full = room && last ? room.right - scrollX - last.right - 1 : 0;
      if (full > 0.5) put2(w, full);
      else if (left) closes(w, tail);
      opens(i, on.e !== owner && !dt.within(from.e, on.e) ? between2(on.e, from.e, before) : block ? r24(right.left + scrollX - block.left) : 0);
    }
    const sidesAt = (at2, r, start) => {
      let sum = 0;
      for (let e = stretches[at2]?.e ?? null; e && e !== owner; e = dt.parent(e)) {
        const s = getComputedStyle2(e), all = Array.from(e.getClientRects()).filter((q2) => q2.width > 0), q = cloned(s) ? all.find((o) => oneLine(o, r)) : all[start ? 0 : all.length - 1];
        if (q && oneLine(q, r)) sum += sidesOf(s, start ? before : after);
      }
      return r24(sum);
    };
    const reach = (from, to, on) => {
      let left = on.left, right = on.right;
      for (let at2 = stretchAt(spots[from] ?? 0), end = spots[to] ?? 0; at2 < stretches.length && (stretches[at2 - 1]?.end ?? 0) <= end; at2++) {
        const st = stretches[at2], begin = stretches[at2 - 1]?.end ?? 0;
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
      const at2 = (i) => (spots[i] ?? -1) >= 0 ? boxAt(spots[i] ?? 0, (spots[i] ?? 0) + 1) : null;
      while (f < end && !at2(f)) f++;
      while (l > f && (blank(l) || !at2(l))) l--;
      const a = f < end ? at2(f) : null, z = a && at2(l), on = stretchAt(spots[f] ?? 0), st = stretches[on];
      if (!a || !z || !st) continue;
      const block = st.after && begin > 0 ? blockOf(owner) : null, said = begin === 0 ? given.by ?? 0 : 0;
      const lead = begin === 0 && given.lead !== void 0 ? given.lead : block?.known && align === "left" && !rtl ? r24(a.left + scrollX - block.left) : sidesAt(on, a, true);
      const tail = sidesAt(stretchAt(spots[l] ?? 0), z, false), one = oneLine(a, z), row = one ? reach(f, l, a) : a;
      if (begin === 0) lines = r24(a.left + scrollX - (said || lead));
      if (one) {
        const l2 = row.left - (rtl ? tail : lead), r = row.right + (rtl ? lead : tail);
        min = Math.min(min, l2, r, ...rtl ? [] : [row.left]);
        max = Math.max(max, l2, r);
        if (Math.abs(lead) + Math.abs(tail) > 0.1) wide ||= min <= max;
      } else min = -Infinity;
      if (block && (align !== "left" || rtl)) lost = true;
      if (whole && one && (align !== "left" || rtl)) {
        const [left2, right2] = rtl ? [tail, lead] : [lead, tail];
        if (Math.abs(left2) + Math.abs(right2) > 0.1) ends = { l: r24(left2), r: r24(right2) };
        continue;
      }
      const [left, right] = rtl ? [tail, lead] : [lead, tail], back = RTL2.test((/[A-Za-z\u00c0-\u024f\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.exec(text.slice(begin, end)) ?? (rtl ? "\u05D0" : ""))[0] ?? "");
      const first = back ? right : left, final = back ? left : right, flush = back ? "left" : "right", to = back ? "right" : "left";
      if (!said && Math.abs(first) > 0.1 && align !== flush) {
        if (first > 0) indents.push([begin, first]);
        else if (back) {
          join(f, 0);
          put2(f, first);
        } else join(f, first);
      }
      if (Math.abs(final) > 0.1 && align !== to) {
        if (back) join(l + 1, final);
        else {
          put2(l, final);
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
        let sum = spaced(i - 1).letters, on = l !== null && l !== void 0 && r !== null && r !== void 0 && oneLine(l, r) && !text.slice(i, z).includes("\n"), own2 = i;
        for (let k2 = i; k2 < z; k2++) {
          if ((spots[k2] ?? -1) >= 0) {
            own2 = k2;
            const q = boxAt(spots[k2] ?? 0, (spots[k2] ?? 0) + 1);
            if (q) gaps2.push(q);
          }
          const by = spaced(own2);
          sum += by.letters + (SPACE2.test(text[k2] ?? "") ? by.words : 0);
        }
        const from = Math.min(...gaps2.map((q) => q.left)), to = Math.max(...gaps2.map((q) => q.right)), mid = (from + to) / 2;
        if (!on || !gaps2.length || !l || !r) {
          seen.push(null);
          continue;
        }
        const row = mixed ? box.filter((q) => q !== null && oneLine(q, l)) : [l, r], centre = (q) => (q.left + q.right) / 2;
        const west = row.filter((q) => centre(q) < mid).sort((a, b) => centre(b) - centre(a))[0], east = row.filter((q) => centre(q) > mid).sort((a, b) => centre(a) - centre(b))[0];
        seen.push(west && east ? r24(from - west.right + east.left - to + sum) : null);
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
      ...wide && !whole && min > -Infinity && align !== "left" ? { outer: { x: r24(min + scrollX), w: r24(max - min) } } : {},
      // (a line that starts before where the others do: those are where the text is)
      ...!whole && min > -Infinity && align === "left" && !rtl && lines !== void 0 && min + scrollX < lines - 0.1 ? { outer: { x: lines, w: r24(max + scrollX - lines) } } : {}
    };
  };
  const inlineBoxes = (nodes) => {
    const out = [];
    const read = (n, around) => {
      if (n.nodeType !== 1) return;
      const e = n, s = getComputedStyle2(e), get = (p) => s.getPropertyValue(p).trim();
      if (fades(s)) return;
      const opacity = around * (parseFloat(get("opacity")) || 1), sides3 = ["top", "right", "bottom", "left"];
      const back = get("background-color"), inWords = /text/.test(get("background-clip") + get("-webkit-background-clip")), shown = get("visibility") !== "hidden" && get("display") !== "contents";
      const widths = sides3.map((k) => /^(none|hidden|)$/.test(get(`border-${k}-style`)) || transparent(get(`border-${k}-color`)) ? 0 : px(s, `border-${k}-width`)), ruled = sides3.filter((_, i) => (widths[i] ?? 0) > 0);
      const lost = [], none = (p) => /^(none|)$/.test(get(p));
      if (!inWords && !none("background-image") || !none("box-shadow") || ruled.length && !none("border-image-source")) lost.push("inline-paint");
      if (ruled.some((k) => get(`border-${k}-style`) !== "solid")) lost.push("border-style");
      if (new Set(ruled.map((k) => get(`border-${k}-color`))).size > 1) lost.push("border-colors");
      const background = inWords || back === "" || transparent(back) ? null : back;
      if (shown && (background !== null || ruled.length || lost.length)) {
        const rects = Array.from(e.getClientRects()).filter((r) => r.width > 0 && r.height > 0), whole = /clone/.test(get("box-decoration-break") + get("-webkit-box-decoration-break")), rtl = get("direction") === "rtl";
        const corner = (k, r) => {
          const v = parseFloat(get(`border-${k}-radius`)) || 0;
          return r24(/%/.test(get(`border-${k}-radius`)) ? v / 100 * Math.min(r.width, r.height) : v);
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
      for (const c of inner(e)) read(c, opacity);
    };
    for (const n of nodes) read(n, 1);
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
    const own2 = hidden.filter(inside), types = new Set(hidden.map((h) => h.field.type || ""));
    const shows = own2.some((h) => h.field.tagName.toLowerCase() === "textarea") ? "" : collapse(dt.shownText(e));
    return (v, name) => {
      if (name === "type" && types.has(v)) return v;
      const whole = hidden.find((h) => h.secret === v);
      if (whole) return whole.drawn;
      if (v.trim() && shows.includes(collapse(v).trim())) return v;
      return hidden.reduce((s, h) => h.secret.length <= 3 ? s : own2.includes(h) ? s.split(h.secret).join(h.drawn) : s.split(h.secret).reduce((left, right) => left + (/[\p{L}\p{N}]$/u.test(left) || /^[\p{L}\p{N}]/u.test(right) ? h.secret : h.drawn) + right), v);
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
  const doc = { w: r24(Math.max(de.scrollWidth, de.clientWidth)), h: r24(Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight)) };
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
    count2++;
    if (count2 > input.maxElements) return;
    const shade = cs.getPropertyValue("text-shadow").trim();
    into.push({ kind: "run", text, rect: { x: r24(x + scrollX), y: r24(top + scrollY), w: r24(w), h: r24(h) }, lines: 1, unwrapped: true, .../^(none|)$/.test(shade) ? {} : { textShadow: shade } });
  };
  const gradientsOf = (e, cs) => {
    const get = (p) => cs.getPropertyValue(p).trim(), image = get("background-image"), k = sizes.of(e), sides3 = ["top", "right", "bottom", "left"];
    if (!/gradient\(/.test(image)) return void 0;
    const scaled = k === 1 ? image : listOf(image).map((l) => /^url\(/.test(l) ? l : l.replace(/-?[\d.]+(?:e-?\d+)?(?=px)/g, (n) => String(Math.round(Number(n) * k * 1e3) / 1e3))).join(", ");
    const see = sides3.some((s) => parseFloat(get(`border-${s}-width`)) > 0 && (get(`border-${s}-style`) !== "solid" || /^rgba\(|\//.test(get(`border-${s}-color`))));
    return {
      image: scaled,
      size: get("background-size"),
      repeat: get("background-repeat"),
      position: get("background-position"),
      origin: get("background-origin"),
      clip: get("background-clip") || get("-webkit-background-clip"),
      attachment: get("background-attachment"),
      blend: get("background-blend-mode"),
      border: sides3.map((s) => px(cs, `border-${s}-width`)),
      padding: sides3.map((s) => px(cs, "padding-" + s)),
      ...see ? { seeThrough: true } : {}
    };
  };
  const shadeOf3 = (e, own2, nodes) => {
    const seen = /* @__PURE__ */ new Map(), get = (s) => s.getPropertyValue("text-shadow").trim() || "none";
    const add = (v, by) => {
      seen.set(v === "none" ? v : v + "|" + by, { v, by });
    };
    const read = (n, s, around) => {
      if (n.nodeType === 3) {
        if ((n.nodeValue || "").trim() && s.getPropertyValue("visibility").trim() !== "hidden") add(get(s), r24(around));
        return;
      }
      if (n.nodeType !== 1) return;
      const by = getComputedStyle2(n), part = by.getPropertyValue("display").trim() === "contents" ? 1 : parseFloat(by.getPropertyValue("opacity")) || 1;
      if (!fades(by)) for (const c of inner(n)) read(c, by, around * part);
    };
    for (const n of nodes) read(n, own2, 1);
    for (const rule of ["::first-letter", "::first-line"]) {
      const v = getComputedStyle2(e, rule).getPropertyValue("text-shadow").trim();
      if (v && v !== get(own2)) add(v, 1);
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
      const own2 = type === "password" ? e.value ?? "" : c !== null && "text" in c ? c.text : "";
      const shows = dt.asDrawn(e, own2, cs);
      ownLabel = /^(submit|reset)$/.test(type) && !e.hasAttribute("value") && own2 === "";
      const lines = tag === "textarea", hint = getComputedStyle2(e, "::placeholder"), of = (p) => hint.getPropertyValue(p).trim();
      const unwrapped = lines && (/^(pre|nowrap)$/.test(get("white-space")) || get("text-wrap-mode") === "nowrap" || (e.getAttribute("wrap") ?? "").toLowerCase() === "off") ? { unwrapped: true } : {};
      if (shows.trim()) {
        if (!transparent(get("color"))) control = { text: /^(button|submit|reset)$/.test(type) && !dt.whiteSpace(cs).spaces ? collapse(shows) : shows, placeholder: false, multiline: lines, ...unwrapped };
      } else if (own2 === "" && !ownLabel && (e.getAttribute("placeholder") || "").trim() && !transparent(of("color")) && parseFloat(of("opacity")) !== 0 && of("visibility") !== "hidden") {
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
        const r = e.getBoundingClientRect(), sides3 = ["top", "right", "bottom", "left"];
        arrow = [r24(r.width), r24(r.height), e.currentCSSZoom || 1, ...["appearance", "direction", "writing-mode", "font-size", "background-color", "background-image", "transform"].map(get), ...sides3.flatMap((s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`, `padding-${s}`].map(get))].join("|");
      }
      if (tag === "textarea" && get("resize") !== "none") {
        const r = e.getBoundingClientRect();
        arrow = ["resize", r24(r.width % 1), r24(r.height % 1), Math.min(60, Math.floor(r.width)), Math.min(60, Math.floor(r.height)), e.currentCSSZoom || 1, ...["resize", "direction", "color-scheme", "transform"].map(get), ...["top", "right", "bottom", "left"].map((s) => get(`border-${s}-width`))].join("|");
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
    const own2 = quoted(type);
    if (own2 !== null) return own2.trim() ? { text: own2, symbol: false } : null;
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
    const read = (n) => {
      if (n.nodeType !== 3 && n.nodeType !== 1) return;
      const own2 = n.nodeType === 1 ? getComputedStyle2(n) : null;
      if (own2 && !/^(inline|contents)$/.test(own2.getPropertyValue("display").trim())) return;
      if (n.nodeType === 3) range.selectNodeContents(n);
      for (const q of Array.from(n.nodeType === 1 ? n.getClientRects() : range.getClientRects())) if (q.width > 0 && Math.min(q.bottom, on.bottom) - Math.max(q.top, on.top) > Math.min(q.height, on.height) / 2) {
        l = Math.min(l, q.left);
        r = Math.max(r, q.right);
      }
      if (own2) for (const c of inner(n)) read(c);
    };
    for (const c of inner(e)) read(c);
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
    const size2 = px(cs, "font-size");
    ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => cs.getPropertyValue(p)).join(" ");
    const w = ctx.measureText(m.text).width, glyphs = ctx.measureText(m.text.trim()).width;
    const r = e.getBoundingClientRect();
    const beside = takingAll(), cap = Array.from(caps.values()).find((c) => dt.within(c.from.node, e) && c.taking.holder === holderOf(e)), after = document.createRange();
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
    const high = size2 * 1.15, top = r.top + px(cs, "border-top-width") + px(cs, "padding-top") + ((parseFloat(cs.getPropertyValue("line-height")) || high) - high) / 2;
    const line = first && letter && Math.abs(first.top - letter.top) < 0.5 && Math.abs(first.left - letter.left) < 0.5 ? next ?? { ...first, left: letter.left, right: letter.right, top, height: high, bottom: top + high } : first;
    let left = r.left + px(cs, "border-left-width") + px(cs, "padding-left"), right = r.right - px(cs, "border-right-width") - px(cs, "padding-right");
    if (line) for (const f of beside) {
      if (f.top >= line.bottom + scrollY || f.bottom <= line.top + scrollY || f.shape || !f.known || f.holder !== holderOf(e) || dt.within(f.of, e)) continue;
      if (f.side === "left" && f.right - scrollX <= line.left + 1) left = Math.max(left, f.right - scrollX);
      else if (f.side === "right" && f.left - scrollX >= line.right - 1) right = Math.min(right, f.left - scrollX);
    }
    const rtl = cs.getPropertyValue("direction").trim() === "rtl";
    const inside = cs.getPropertyValue("list-style-position").trim() === "inside";
    const off = m.symbol ? size2 * 0.45 + 7.75 + glyphs / 2 : w;
    const { align } = sideOf(cs), flush = align === (rtl ? "left" : "right") || !/^0(px|%)?$|^$/.test(cs.getPropertyValue("text-indent").trim()), into0 = inside && line && (align === "center" || flush) ? { l: line.left, r: line.right, by: flush ? m.symbol ? size2 * 1.375 : w : beforeLine(e, cs, line, left, right) } : null;
    const x = into0 ? rtl ? into0.r + into0.by - glyphs : into0.l - into0.by : rtl ? inside ? right - glyphs : right + off - glyphs : inside ? left : left - off;
    const h = line ? line.height : size2 * 1.15;
    const y = line ? line.top : r.top + px(cs, "border-top-width") + px(cs, "padding-top");
    count2++;
    if (count2 > input.maxElements) return;
    const shade = ms.getPropertyValue("text-shadow").trim();
    into.push({ kind: "run", text: m.text.trim(), rect: { x: r24(x + scrollX), y: r24(y + scrollY), w: r24(Math.max(1, glyphs)), h: r24(h) }, lines: 1, marker: { of: el.path, color: ms.getPropertyValue("color").trim(), ...styled ? { styled: true } : {} }, .../^(none|)$/.test(shade) ? {} : { textShadow: shade } });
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
    count2++;
    if (count2 > input.maxElements) return;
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
            const bs = getComputedStyle2(b), cuts = (axis) => bs.getPropertyValue("overflow-" + axis).trim() !== "visible", at2 = b.getBoundingClientRect();
            if (cuts("x")) {
              left = Math.max(left, at2.left + scrollX);
              right = Math.min(right, at2.right + scrollX);
            }
            if (cuts("y")) {
              top = Math.max(top, at2.top + scrollY);
              bottom = Math.min(bottom, at2.bottom + scrollY);
            }
          }
          return { x: r24(left), y: r24(top), w: r24(right - left), h: r24(bottom - top) };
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
        const indent2 = start ? indentOf(e, nodes, cs, start, false) : void 0, beside = box && start && cutAt === null ? besideFloats(e, nodes, cs, start, null, false, indent2) : null, only = beside && beside.parts.length === 1 ? beside.parts[0] : void 0;
        if (box && beside && (beside.parts.length > 1 || only?.letter)) {
          for (const part of beside.parts) addRun(e, cs, nodes, part, false, el.children, 0, true);
        } else if (box) {
          const said = indent2 && leadOf(indent2);
          const tabbed = beside && start && (e.textContent || "").includes("	") ? drawnText(nodes, cs, start, null, true) : null;
          const wrapped = softWraps(nodes, cs, start), { rect, room, fit } = wrapped && box.lines > 1 && cutAt === null ? roomed(e, nodes, cs, start, null, box.rect, null, only?.room, indent2?.inText ? indent2.by + indent2.lead : 0) : { rect: box.rect, room: box.lines === 1 && cutAt === null ? besideFloat(cs, box.rect, only?.room) : null, fit: void 0 };
          const paints = inlineBoxes(nodes).filter((q) => cutAt === null || q.rect.x < r.x + r.w && q.rect.y + q.rect.h / 2 < r.y + r.h).map((q) => cutAt === null ? q : { ...q, rect: { ...q.rect, w: r24(Math.min(q.rect.w, r.x + r.w - q.rect.x)) } });
          el.text = { rect, lines: box.lines, ...shadeOf3(e, cs, nodes), ...wrapped ? {} : { unwrapped: true }, ...room ? { room } : {}, ...fit ? { fit } : {}, ...paints.length ? { paints } : {}, ...spacedBy(stylesOf(e, nodes, cs, drawn === null ? null : start, null, tabbed ?? shown, said && { lead: said.lead, by: said.indent }), said?.indent ?? 0), ...drawn !== null || tabbed !== null && tabbed !== shown ? { drawn: tabbed ?? shown } : {}, ...cutAt !== null ? { cut: cutAt } : {}, ...beside?.unsure ? { unsure: true } : {}, ...beside?.over || only?.over ? { over: true } : {} };
        }
      } else if (!el.control) kids(e, el.children);
    }
    if (!(r.w > 0.5 && r.h > 0.5) && !el.children.length && !el.text) {
      skip("zero size");
      count2--;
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
    const read = (n, s) => {
      if (n.nodeType === 1) {
        const own2 = getComputedStyle2(n);
        return inner(n).some((c2) => read(c2, own2));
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
    nodes.some((n) => read(n, style));
    return { starts, back };
  };
  const MAX_WORDS = 2e4;
  const filled = (nodes, style, start, to, partly, indent2 = 0) => {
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
    const plain = (s) => {
      if (!pen) return space;
      pen.font = [s.getPropertyValue("font-style"), s.getPropertyValue("font-weight"), s.getPropertyValue("font-size"), s.getPropertyValue("font-family")].join(" ");
      return pen.measureText(" ").width + px(s, "letter-spacing") + px(s, "word-spacing");
    };
    const { align } = sideOf(style), whole = nodes.map((n) => n.textContent || "").join("").trim();
    const widthOf = (q) => q.r - q.l - loose + (ended ? 0 : indent2) + front;
    const flat = sure;
    let parts0 = 0;
    let chars = 0;
    const list = [];
    let row = null, above = null;
    const takes = (q, w, sides3 = 0) => {
      least = Math.min(least, w + sides3);
      if (q && (!q[2] || w < q[2])) {
        q[2] = w;
        if (sides3 > 0.1) q[4] = r24(sides3);
        else if (q.length > 4) q.length = 4;
      }
    };
    const begins = (at2, over = 0) => {
      above = row;
      row = [at2, 0, 0, over];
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
    const read = (n, s, shown) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", { breaks, spaces } = dt.whiteSpace(s), inked = shown && visible(s), parts = !/^pre$|nowrap/.test(s.getPropertyValue("white-space").trim());
        if (spaces) sure = false;
        const from = start && n === start.node ? start.offset : 0, end = to && n === to.node ? to.offset : v.length;
        if (start && n === start.node) on = true;
        if (!on) return false;
        for (const m of v.slice(from, end).matchAll(/[ \t\n\r\f]+|[^ \t\n\r\f]+/g)) {
          const at2 = from + (m.index || 0);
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
          range.setStart(n, at2);
          range.setEnd(n, at2 + m[0].length);
          const rects = Array.from(range.getClientRects()).filter((r3) => r3.width > 0), r = rects[0], last = rects[rects.length - 1];
          if (!r || !last) continue;
          for (const k of rects) right = Math.max(right, k.right);
          const next = line !== null && r.top >= (line.top + line.bottom) / 2 && (rtl ? r.right > line.l + 0.5 : r.left < line.r - 0.5);
          if (line && !next) {
            const between2 = r.left >= line.r ? r.left - line.r : line.l - r.right;
            if (spaced && between2 - tail - opens > 0) space = (between2 - tail - opens) / gap;
            if (spaced && spread) loose += Math.max(0, between2 - tail - opens - plain(blankIn) * gap);
            if (spaced) pad = 0;
            line = { ...line, l: Math.min(line.l, r.left), r: Math.max(line.r, r.right) };
          } else {
            before = line && spaced && (ended || !partly) ? line.r - line.l + pad + space * gap + (ended ? 0 : indent2) : null;
            if (line) {
              const wide = widthOf(line) + tail;
              ends(wide - tail);
              range.setEnd(n, at2 + ((m[0].codePointAt(0) ?? 0) > 65535 ? 2 : 1));
              begins(first, spaced ? wide + (spread ? plain(blankIn) : space) * gap + (range.getClientRects()[0]?.width ?? 0) : 0);
              const cut2 = (m[0].search(dash) + 1) % m[0].length;
              upTo = spaced ? wide + (spread ? plain(blankIn) : space) * gap : null;
              if (upTo !== null && cut2 > 0) {
                range.setEnd(n, at2 + cut2);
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
              range.setStart(n, at2 + i);
              range.setEnd(n, at2 + i + 1);
              const q = Array.from(range.getClientRects()).filter((k) => k.width > 0).pop();
              if (!q || q.top < (top.top + top.bottom) / 2) continue;
              const row2 = rects.filter((k) => Math.abs(k.top - top.top) < top.height / 2), had = top === r && line ? line : { l: Math.min(...row2.map((k) => k.left)), r: 0 };
              wide = Math.max(...row2.map((k) => k.right)) - Math.min(had.l, ...row2.map((k) => k.left)) - (top === r ? loose - (ended ? 0 : indent2) : 0);
              ends(wide);
              begins(first + (inked ? i : 0));
              let z = i + 1;
              if (partsAt(m[0], i)) while (z < m[0].length && !partsAt(m[0], z)) z++;
              range.setStart(n, at2 + i);
              range.setEnd(n, at2 + z);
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
      const e = n, own2 = getComputedStyle2(e);
      if (own2.getPropertyValue("display").trim() === "none") return false;
      if (e.tagName.toLowerCase() === "br") {
        if (on) lineEnds();
        return false;
      }
      const all = align === "left" && !rtl && (e.textContent || "").trim() === whole;
      const each = !all && /clone/.test(own2.getPropertyValue("box-decoration-break") + own2.getPropertyValue("-webkit-box-decoration-break")) ? sidesOf(own2, "left") + sidesOf(own2, "right") : 0;
      opens += sidesOf(own2, rtl ? "right" : "left");
      again += each;
      const front0 = starts;
      if (each) starts += sidesOf(own2, rtl ? "right" : "left");
      const done2 = inner(e).some((c) => read(c, own2, shown && !fades(own2)));
      again -= each;
      starts = front0;
      for (const side of ["left", "right"]) pad += px(own2, "padding-" + side) + px(own2, "margin-" + side) + px(own2, "border-" + side + "-width");
      tail += sidesOf(own2, rtl ? "left" : "right");
      return done2;
    };
    const done = nodes.some((n) => read(n, style, true));
    if (!done || words <= MAX_WORDS) lineEnds();
    return { less, right, all: words <= MAX_WORDS, ...flat && words <= MAX_WORDS && most > 0 ? { fit: { w: r24(most), ...sure && least < Infinity ? { next: r24(least) } : {}, ...parts0 > 0 && parts0 < most - 0.5 ? { parted: true } : {}, lines: list.map(([at2, w, next, over, sides3]) => [at2, r24(w), r24(next), r24(over), ...sides3 ? [sides3] : []]), chars } } : {} };
  };
  const roomed = (e, nodes, style, start, to, rect, before, given, indent2 = 0) => {
    const lines = filled(nodes, style, start, to, before !== null, indent2);
    const w = r24(lines.right + scrollX - rect.x);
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
    const o = el.getBoundingClientRect(), m = getComputedStyle2(el), at2 = (p) => m.getPropertyValue(p).trim();
    const moved = ["transform", "translate", "scale", "rotate"].some((p) => !/^(none|)$/.test(at2(p))) || at2("position") === "relative" && ["left", "right"].some((p) => px(m, p) !== 0);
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
    const count3 = parseInt(get("column-count"), 10), wide = parseFloat(get("column-width"));
    if (!(count3 > 0) && !(wide > 0)) return [];
    const { left, right } = inside(r), gap = /^(normal|)$/.test(get("column-gap")) ? parseFloat(get("font-size")) || 16 : /%/.test(get("column-gap")) ? parseFloat(get("column-gap")) / 100 * (right - left) : px(s, "column-gap");
    const fit = wide > 0 ? Math.max(1, Math.floor((right - left + gap) / (wide + gap) + 1e-3)) : Infinity, n = Math.min(count3 > 0 ? count3 : Infinity, fit), w = (right - left - gap * (n - 1)) / n;
    return Array.from({ length: Math.min(200, Math.max(n, Math.ceil((b.scrollWidth * sizes.of(b) + gap) / (w + gap)))) }, (_, i) => rtl ? { left: right - i * (w + gap) - w, right: right - i * (w + gap) } : { left: left + i * (w + gap), right: left + i * (w + gap) + w });
  };
  const holders = /* @__PURE__ */ new Map();
  const holderOf = (e) => {
    if (!e) return null;
    const seen = holders.get(e);
    if (seen !== void 0) return seen;
    const s = getComputedStyle2(e), get = (p) => s.getPropertyValue(p).trim(), up = boxAround(e);
    const holds = floats.has(e) || /absolute|fixed/.test(get("position")) || /^(flow-root|inline-|table|flex|grid)/.test(get("display")) || e !== document.body && [get("overflow-x"), get("overflow-y")].some((o) => !/^(visible|clip|)$/.test(o)) || /paint|layout|strict|content/.test(get("contain")) || !/^(auto|)$/.test(get("column-count")) || !/^(auto|)$/.test(get("column-width")) || !/^(normal|)$/.test(get("align-content")) || /^(fieldset|button|input)$/.test(e.tagName.toLowerCase()) || up !== null && (/(flex|grid)$/.test(getComputedStyle2(up).getPropertyValue("display").trim()) || getComputedStyle2(up).getPropertyValue("writing-mode") !== s.getPropertyValue("writing-mode"));
    const out = get("display") !== "contents" && holds ? e : up ? holderOf(up) : e;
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
      const [dx = "0px", dy = "0px"] = by.split(" "), of = (v, size2) => /%$/.test(v) ? parseFloat(v) / 100 * size2 : parseFloat(v) || 0;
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
      holder: holderOf(up),
      of: f,
      drawn: { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY }
    };
  };
  const caps = /* @__PURE__ */ new Map();
  const heads = /* @__PURE__ */ new Map();
  const firstLines = /* @__PURE__ */ new Map();
  const LOOK = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "color", "text-transform"];
  const otherwise = (own2, by) => LOOK.some((p) => by.getPropertyValue(p) !== own2.getPropertyValue(p)) || !/^(none|)$/.test(by.getPropertyValue("text-decoration-line").trim());
  const FLOW = /^(block|list-item|flow-root)$/, HOLDS = /^(block|list-item|flow-root|inline-block|table-cell|table-caption)$/;
  const firstOf = (e) => {
    const firstIn = (n) => {
      if (n.nodeType === 3) {
        const at2 = (n.nodeValue || "").search(/\S/);
        return at2 < 0 ? null : { node: n, offset: at2 };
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
    const s = getComputedStyle2(e, "::first-letter"), v = s.getPropertyValue("float").trim(), own2 = getComputedStyle2(e);
    if (!HOLDS.test(own2.getPropertyValue("display").trim())) return null;
    const floating = !/^(none|)$/.test(v), [lines = NaN, sinks = lines] = s.getPropertyValue("initial-letter").trim().replace("raise", "1").split(/\s+/).map(parseFloat), initial = !floating && lines > 1;
    if (!floating && !initial && !otherwise(own2, s) && !["left", "right"].some((k) => sidesOf(s, k) !== 0)) return null;
    const at2 = firstOf(e);
    if (!at2) return null;
    const { from, around, block } = at2;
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
    const penOf = (of, size2) => {
      pen.font = [of.getPropertyValue("font-style"), of.getPropertyValue("font-weight"), size2, of.getPropertyValue("font-family")].join(" ");
    };
    const upper = s.getPropertyValue("text-transform").trim() === "uppercase" ? letters2.toUpperCase() : letters2;
    if (initial) {
      const capital = (of) => {
        penOf(of, "250px");
        return (pen.measureText("H").actualBoundingBoxAscent ?? 179) / 250;
      };
      const [beside] = boxes(end, text.length), lh = px(block.s, "line-height") || (beside ?? r).height, size2 = ((lines - 1) * lh + px(block.s, "font-size") * capital(block.s)) / capital(s);
      penOf(block.s, block.s.getPropertyValue("font-size"));
      const plain = pen.measureText("H"), rise = Math.round(plain.fontBoundingBoxAscent ?? 0), high2 = rise + Math.round(plain.fontBoundingBoxDescent ?? 0);
      const lineTop = beside ? beside.top - Math.floor((lh - high2) / 2) : block.r.top + px(block.s, "border-top-width") + px(block.s, "padding-top");
      const base = lineTop + Math.floor((lh - high2) / 2) + rise + (Math.max(1, Math.floor(sinks)) - 1) * lh;
      penOf(s, `${size2}px`);
      const m2 = pen.measureText(upper), ink = { left: -(m2.actualBoundingBoxLeft ?? 0), right: m2.actualBoundingBoxRight ?? m2.width };
      if (Math.abs(ink.right - ink.left - r.width) > 2) return null;
      const drawn = { left: r.left + ink.left + scrollX, right: r.left + ink.right + scrollX, top: base - (m2.actualBoundingBoxAscent ?? size2) + scrollY, bottom: base + scrollY };
      return {
        from,
        to: { node: from.node, offset: end },
        rule: e,
        size: r24(size2),
        rect: { x: r24(r.left + scrollX), y: r24(base - (m2.fontBoundingBoxAscent ?? size2) + scrollY), w: r24(m2.width), h: r24((m2.fontBoundingBoxAscent ?? size2) + (m2.fontBoundingBoxDescent ?? 0)) },
        taking: { left: drawn.left - sidesOf(s, "left"), right: drawn.right + sidesOf(s, "right"), top: lineTop + scrollY, bottom: lineTop + Math.max(1, Math.floor(sinks)) * lh + scrollY, side: block.rtl ? "right" : "left", shape: false, known: true, holder: holderOf(block.b), of: block.b, drawn }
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
      taking: { left: box.left - px(s, "margin-left"), right: box.right + px(s, "margin-right"), top: box.top - px(s, "margin-top"), bottom: box.bottom + px(s, "margin-bottom"), side: sideOfFloat(v, block.b), shape: false, known: true, holder: holderOf(block.b), of: block.b, drawn: box }
    };
  };
  const secondLine = (nodes, style, start) => {
    const range = document.createRange(), rtl = style.getPropertyValue("direction").trim() === "rtl";
    let on = !start, last = null, broke = false, out = null;
    const read = (n, s) => {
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
      const own2 = getComputedStyle2(n);
      if (own2.getPropertyValue("display").trim() === "none") return false;
      if (n.tagName.toLowerCase() === "br") {
        if (on) broke = true;
        return false;
      }
      return inner(n).some((c) => read(c, own2));
    };
    nodes.some((n) => read(n, style));
    return out;
  };
  const indentOf = (e, nodes, style, start, gap) => {
    const block = blockOf(e), { align } = sideOf(style), rtl = style.getPropertyValue("direction").trim() === "rtl", none = { by: 0, lead: 0, inText: false };
    if (!block || gap) return none;
    const set = block.s.getPropertyValue("text-indent").trim(), first = /^0(px|%)?$|^$/.test(set) ? null : firstOf(block.b);
    let by = 0;
    if (first && nodes.some((n) => n === first.from.node || n.nodeType === 1 && dt.within(dt.parent(first.from.node), n)) && !leadsWithBox(block.b, first.from.node))
      for (const [, sign = "", n = "0", unit2] of set.matchAll(/(- |-)?([\d.]+)(px|%)/g)) by += (sign ? -1 : 1) * (unit2 === "%" ? parseFloat(n) / 100 * (block.right - block.left) : parseFloat(n));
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
  const leadOf = (i) => i.inText ? { indent: r24(i.by + i.lead), lead: i.lead } : { lead: i.lead };
  const leadsWithBox = (b, first) => {
    let found = null;
    const read = (n) => {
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
      for (const k of inner(c)) read(k);
    };
    for (const n of inner(b)) read(n);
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
      const plain = getComputedStyle2(e), line = getComputedStyle2(e, "::first-line"), at2 = HOLDS.test(plain.getPropertyValue("display").trim()) && otherwise(plain, line) ? firstOf(e) : null;
      if (at2) firstLines.set(at2.from.node, { from: at2.from, rules: [...firstLines.get(at2.from.node)?.rules ?? [], { own: plain, line }] });
      const p = getComputedStyle2(e, "::before"), get = (k) => p.getPropertyValue(k).trim();
      if (/^(none|)$/.test(get("float")) || /^(none|normal|)$/.test(get("content")) || get("display") === "none" || /absolute|fixed/.test(get("position")) || !e.getClientRects().length) continue;
      const s = getComputedStyle2(e);
      if (/(flex|grid)$/.test(s.getPropertyValue("display").trim())) continue;
      const all = (kind, a, z) => [a, z].reduce((n, k) => n + px(p, "margin-" + k) + (get("box-sizing") === "border-box" ? 0 : px(p, "padding-" + k) + px(p, "border-" + k + "-width")), px(p, kind));
      const w = all("width", "left", "right"), h = all("height", "top", "bottom"), side = sideOfFloat(get("float"), e), holder2 = holderOf(e), r = e.getBoundingClientRect();
      if (w <= 0.5 || h <= 0.5) continue;
      const top = r.top + scrollY + px(s, "border-top-width") + px(s, "padding-top");
      let left = r.left + scrollX + px(s, "border-left-width") + px(s, "padding-left"), right = r.right + scrollX - px(s, "border-right-width") - px(s, "padding-right");
      for (const o of out) if (o.holder === holder2 && o.top <= top && o.bottom > top + 0.5 && o.right > left && o.left < right) {
        if (o.side === "left") left = o.right;
        else right = o.left;
      }
      out.push({ ...side === "left" ? { left, right: left + w } : { left: right - w, right }, top, bottom: top + h, side, shape: !/^(none|)$/.test(get("shape-outside")), known: true, holder: holder2, of: e, drawn: null });
    }
    for (const [n, cap] of caps) {
      heads.delete(n);
      out.push(cap.taking);
    }
    return takings = out;
  };
  const besideFloats = (e, nodes, style, start, to, gap = false, indent2 = { by: 0, lead: 0, inText: false }) => {
    const block = blockOf(e);
    if (!block || /(flex|grid)$|^(inline-)?table$|^table-(row|column|header|footer)/.test(block.s.getPropertyValue("display").trim())) return null;
    const all = takingAll(), cap = caps.get(start.node), letter = cap && startOf(nodes, style, start, true)?.offset === cap.from.offset ? cap : void 0;
    const even = /balance|pretty/.test(style.getPropertyValue("text-wrap-style") + " " + style.getPropertyValue("text-wrap")), aside = !indent2.inText && Math.abs(indent2.by) > 0.25;
    const breaks = style.getPropertyValue("hyphens").trim() === "auto" || style.getPropertyValue("hyphens").trim() !== "none" && nodes.some((n) => (n.textContent || "").includes("\xAD"));
    const unseen = nodes.some((n) => n.nodeType === 1 && [n, ...Array.from(n.querySelectorAll("*"))].some((c) => (c.textContent || "").trim() !== "" && (!visible(getComputedStyle2(c)) || fades(getComputedStyle2(c))))), alone = even || aside || breaks || unseen;
    const columns = block.known ? [] : columnsOf(block), colAt = (q) => {
      const mid = (q.left + q.right) / 2 + scrollX;
      return columns.length ? columns.findIndex((c) => mid > c.left - 1 && mid < c.right + 1) : 0;
    };
    if (!all.length && !alone && !columns.length) return null;
    const range = document.createRange(), holder2 = holderOf(block.b);
    const box = rangeBox(nodes, style, start, to);
    if (!box) return null;
    const lh = Math.max(parseFloat(style.getPropertyValue("line-height")) || 0, parseFloat(block.s.getPropertyValue("line-height")) || 0);
    const near2 = all.filter((f) => f.holder === holder2 && f.right > f.left + 0.25 && f.right > block.left + 0.25 && f.left < block.right - 0.25 && f.top < box.rect.y + box.rect.h + lh && f.bottom > box.rect.y - lh);
    const laid = all.flatMap((f) => f.holder === holder2 && f.drawn && f.drawn.right > box.rect.x + 1 && f.drawn.left < box.rect.x + box.rect.w - 1 && f.drawn.bottom > box.rect.y + 1 && f.drawn.top < box.rect.y + box.rect.h - 1 ? [f.drawn] : []);
    if (!near2.length && !laid.length && !(alone && block.known) && !columns.length) return null;
    if (columns.length && near2.length) return { parts: [], unsure: true };
    if (!block.known && !columns.length || near2.some((f) => !f.known)) return near2.some((f) => f.top < box.rect.y + box.rect.h && f.bottom > box.rect.y) ? { parts: [], unsure: true } : { parts: [] };
    const chars = [], rects = [];
    let on = false, done = false, blank = true, ended = 0;
    const read = (n, s, seen) => {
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
      const own2 = getComputedStyle2(n);
      if (own2.getPropertyValue("display").trim() === "none") return;
      if (n.tagName.toLowerCase() === "br") {
        if (on) {
          ended++;
          blank = true;
        }
        return;
      }
      for (const c of inner(n)) read(c, own2, seen && !fades(own2));
    };
    for (const n of nodes) read(n, style, true);
    const known2 = /* @__PURE__ */ new Map();
    const hyphens = /* @__PURE__ */ new Set();
    const rectAt = (k) => {
      const seen = known2.get(k), at2 = chars[k];
      if (seen !== void 0 || !at2) return seen ?? null;
      range.setStart(at2.place.node, at2.place.offset);
      range.setEnd(at2.place.node, at2.place.offset + 1);
      const own2 = Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0), r = own2[own2.length - 1] ?? null;
      if (r && own2[0] && own2[0].bottom <= (r.top + r.bottom) / 2) hyphens.add(k);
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
      for (const f of near2) {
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
        if (block.rtl) room.hi -= indent2.by;
        else room.lo += indent2.by;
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
        room.lo = r24(r.left + scrollX);
        touched = true;
      }
    }
    if (gap) for (const [i, room] of rooms.entries()) {
      const own2 = lines.filter((q) => q.col === lines[i]?.col);
      if (align === "right") room.hi = Math.min(room.hi, Math.max(...own2.map((q) => q.r)) + scrollX);
      else room.lo = Math.max(room.lo, Math.min(...own2.map((q) => q.l)) + scrollX);
    }
    const pushed = lines.map((q, i) => {
      const a = lines[i - 1];
      if (!a) return false;
      const from = boxOf(a).bottom, down = boxOf(q).top;
      if (down - from <= 1.5 || !near2.some((f) => f.top < down - 0.25 && f.bottom > from + 0.25)) return false;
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
      const k = startAt(i + 1), at2 = chars[k], q = rectAt(k);
      if (i >= LAST || !at2 || at2.breaks) return Infinity;
      if (!q) return reach(i);
      let j = k;
      if (at2.gap) while (j + 1 < chars.length && !chars[j + 1]?.gap && !chars[j + 1]?.breaks && !/[-\u2010-\u2014/\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]/.test(chars[j]?.c ?? "")) j++;
      const z = rectAt(j) ?? q, whole = Math.abs(z.top - q.top) <= q.height / 2 ? Math.max(z.right, q.right) - Math.min(z.left, q.left) : lines[i + 1] ? lines[i + 1].r - lines[i + 1].l : q.width;
      return reach(i) + whole + (at2.gap ? 0.2 * (parseFloat(style.getPropertyValue("font-size")) || 16) : 0);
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
      const room = { x: r24(g.lo), w: r24(wide(g)), ...g.lo > block.left + 0.5 || g.hi < block.right - 0.5 ? { float: true } : {} };
      parts.push({ from: places[i], to: places[i + 1] ?? to, ...g.shape ? {} : { room }, ...justify && i < out.length - 1 && less(g.end - 1) !== Infinity ? { spread: true } : {}, ...i < out.length - 1 && parted(g.end) ? { hyphen: true } : {}, ...i > 0 && parted(g.from) ? { hyphened: true } : {}, ...crossed(g.from, g.end) });
    }
    const lead = parts.find((q) => !q.letter);
    if (lead) Object.assign(lead, leadOf(indent2));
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
      let at2 = rtl ? right : left, column = null;
      for (const t of tracks2) {
        const x = rtl ? at2 - t : at2;
        if (rect.x >= x - 1 && end <= x + t + 1) column = { x, w: t };
        at2 += rtl ? -t - gap : t + gap;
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
    return { x: r24(left), w: r24(right - left) };
  };
  const spacedBy = (said, indent2) => indent2 ? { ...said, space: { ...said.space, indent: indent2 } } : said;
  const ownOf = (e, nodes, start, to) => {
    const own2 = [];
    let on = false, done = false;
    const read = (n, by) => {
      if (done || own2.length >= 8) return;
      if (n === start.node) on = true;
      if (n.nodeType === 3) {
        if (on && (n.nodeValue || "").trim()) {
          const p = pathOf(by);
          if (!own2.includes(p)) own2.push(p);
        }
        if (to && n === to.node) done = true;
      } else if (n.nodeType === 1) for (const c of inner(n)) read(c, n);
    };
    for (const n of nodes) read(n, e);
    return own2.length && !(own2.length === 1 && own2[0] === pathOf(e)) ? { own: own2 } : {};
  };
  const addRun = (e, own2, nodes, part, gap, into, had, measured, by = {}) => {
    const { to } = part;
    let start = startOf(nodes, own2, part.from);
    if (!start) return;
    let text = drawnText(nodes, own2, start, to, measured);
    if (!text) return;
    let box = rangeBox(nodes, own2, start, to, part.hyphened === true);
    if (gap && box && box.lines === 1 && /^\s/.test(text) && !text.includes("\n")) {
      text = text.trimStart();
      start = startOf(nodes, own2, part.from, true);
      box = rangeBox(nodes, own2, start, to);
    }
    if (!box || !start) return;
    if (part.letter) {
      count2++;
      if (count2 <= input.maxElements) into.push(letterRun(e, part.letter, text, box.rect));
      return;
    }
    const line = gap ? into.slice(had).filter((o) => o.kind === "run" || !o.float) : null;
    const wrapped = softWraps(nodes, own2, start), { rect, room, fit } = wrapped && box.lines > 1 ? roomed(e, nodes, own2, start, to, box.rect, line, part.room, part.indent ?? 0) : { rect: box.rect, room: void 0, fit: void 0 };
    const lineTop = box.rect.y, lineEnd = lineTop + box.rect.h, paints = inlineBoxes(nodes).filter((q) => {
      const mid = q.rect.y + q.rect.h / 2;
      return mid >= lineTop && mid < lineEnd;
    });
    const styles = stylesOf(e, nodes, own2, start, to, text, { lead: part.lead, by: part.indent }), out = {
      kind: "run",
      text,
      rect,
      lines: box.lines,
      ...shadeOf3(e, own2, nodes),
      ...styles.styles ? {} : ownOf(e, nodes, start, to),
      ...wrapped ? {} : { unwrapped: true },
      ...room ? { room } : {},
      ...fit ? { fit } : {},
      ...paints.length ? { paints } : {},
      ...spacedBy(styles, part.indent ?? 0),
      ...part.spread ? { spread: true } : {},
      ...part.hyphen ? { hyphen: true } : {},
      ...by.unsure ? { unsure: true } : {},
      ...part.over || by.over ? { over: true } : {}
    };
    if (cutAfter(e) === 1 && box.lines === 1) {
      const r = e.getBoundingClientRect();
      const edge = r24(r.left + (e.clientLeft + e.clientWidth) * sizes.of(e) - px(own2, "padding-right") + scrollX);
      if (box.rect.x + box.rect.w > edge + 1 && edge - box.rect.x > 1) {
        out.rect = { ...box.rect, w: r24(edge - box.rect.x) };
        out.cut = 1;
      }
    }
    count2++;
    if (count2 > input.maxElements) return;
    into.push(out);
  };
  const letterRun = (e, cap, text, rect) => {
    if (cap.rect) rect = cap.rect;
    const s = getComputedStyle2(cap.rule, "::first-letter"), own2 = getComputedStyle2(e), get = (p) => s.getPropertyValue(p).trim();
    const high = cap.rect ? cap.rect.h : parseFloat(get("line-height")) || null, lines = get("text-decoration-line").split(" ").filter((l2) => l2 === "underline" || l2 === "line-through").join(" ");
    const face = ["font-family", "font-weight", "font-style"].some((p) => get(p) !== own2.getPropertyValue(p).trim());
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
        rect: { x: r24(box.left), y: r24(box.top), w: r24(box.right - box.left), h: r24(box.bottom - box.top) },
        background: transparent(back) || back === "" ? null : back,
        border: t + r + b + l > 0 ? { widths: [t, r, b, l], color: get(`border-${t ? "top" : r ? "right" : b ? "bottom" : "left"}-color`) } : null,
        radius: px(s, "border-top-left-radius")
      },
      styles: {
        parts: [{ text, font: 0 }],
        own: [],
        box: { y: r24(rect.y - (high === null ? 0 : Math.floor((high - rect.h) / 2))), h: high ?? rect.h },
        fonts: [{ paths: [], face, family: get("font-family"), size: cap.size ?? parseFloat(get("font-size")), weight: parseFloat(get("font-weight")), style: get("font-style"), lineHeight: high, letterSpacing: parseFloat(get("letter-spacing")) || 0, color: get("color"), transform: get("text-transform"), decoration: lines }]
      }
    };
  };
  const kids = (e, into) => {
    let run = [];
    const had = into.length;
    let beside = null;
    const own2 = getComputedStyle2(e), spaced = dt.whiteSpace(own2).spaces;
    const blank = (n) => n !== void 0 && n.nodeType === 3 && !(n.nodeValue || "").trim();
    const add = (nodes, from, to, gap) => {
      const start = startOf(nodes, own2, from);
      const indent2 = start && from === null ? indentOf(e, nodes, own2, start, gap) : { by: 0, lead: 0, inText: false };
      const by = start ? besideFloats(e, nodes, own2, start, to, gap, indent2) : null;
      if (by && by.parts.length) for (const [i, part] of by.parts.entries()) addRun(e, own2, nodes, part, gap && i === 0, into, had, by.parts.length > 1 || part.room !== void 0);
      else addRun(e, own2, nodes, { from, to, ...from === null ? leadOf(indent2) : {} }, gap, into, had, gap, by ?? {});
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
      const { starts, back } = wrapsUnder(nodes, own2, beside, own2.getPropertyValue("direction").trim() === "rtl");
      add(nodes, null, back, starts);
      if (back) add(nodes, back, null, false);
      beside = null;
    };
    const boxed = (c) => {
      flush();
      const size2 = into.length;
      visit(c, into);
      beside = into.length > size2 ? c.getBoundingClientRect() : null;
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
  count2++;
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
  const sides2 = ["top", "right", "bottom", "left"], edges = { border: sides2.map((s) => px(hs, `border-${s}-width`)), padding: sides2.map((s) => px(hs, "padding-" + s)) };
  const tints = [hs, ...document.body ? [getComputedStyle2(document.body)] : []].map((s) => s.getPropertyValue("background-color").trim()).filter((c) => c !== "" && !transparent(c));
  const canvas = !input.root && (page || root.backgrounds) ? {
    from: !transparent(hs.getPropertyValue("background-color").trim()) || !/^(none|)$/.test(hs.getPropertyValue("background-image").trim()) ? "html" : "body",
    html: pageRect(de.getBoundingClientRect()),
    body: pageRect(rootEl.getBoundingClientRect()),
    ...page ? { backgrounds: page } : {},
    ...edges.border.some((v) => v > 0) || edges.padding.some((v) => v > 0) ? { edges } : {},
    ...oddPicture(hs.getPropertyValue("background-image").trim()) ? { oddPicture: true } : {}
  } : void 0;
  return { root, doc, elements: count2, skipped, htmlPath, bodyPath, ...canvas ? { canvas } : {}, ...page || root.backgrounds ? { ground: (page && transparent(hs.getPropertyValue("background-color").trim()) ? void 0 : tints[0]) ?? "rgb(255, 255, 255)" } : {} };
}
function eagerImages() {
  let loading = 0;
  for (const img of Array.from(document.querySelectorAll("img"))) {
    if (img.getAttribute("loading") === "lazy") img.setAttribute("loading", "eager");
    if (img.complete === false) loading++;
  }
  return loading;
}
function hideChildren(arg) {
  const el = window.__dt.find(arg.path);
  if (!el) return false;
  const kept = window.__dtHidden || (window.__dtHidden = /* @__PURE__ */ new WeakMap());
  if (!arg.hide) {
    for (const [e, style] of kept.get(el) || []) {
      e.setAttribute("style", style === null ? "" : style);
      if (style === null) e.removeAttribute("style");
    }
    kept.delete(el);
    return true;
  }
  if (kept.has(el)) return true;
  const saved = [];
  kept.set(el, saved);
  const set = (e, prop, value) => {
    if (!saved.some(([s]) => s === e)) saved.push([e, e.getAttribute("style")]);
    e.style.setProperty(prop, value, "important");
  };
  const cs = getComputedStyle(el);
  for (const prop of ["border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "outline-color", "background-color", "box-shadow"]) set(el, prop, cs.getPropertyValue(prop));
  const image = cs.getPropertyValue("background-image");
  if (/gradient\(/.test(image)) set(el, "background-image", image);
  for (const prop of ["color", "-webkit-text-fill-color", "-webkit-text-stroke-color", "text-decoration-color", "text-emphasis-color"]) set(el, prop, "transparent");
  set(el, "text-shadow", "none");
  const hideAll = (p) => {
    for (const c of Array.from(p.children)) {
      set(c, "visibility", "hidden");
      hideAll(c);
      if (c.shadowRoot) hideAll(c.shadowRoot);
    }
  };
  hideAll(el);
  if (el.shadowRoot) hideAll(el.shadowRoot);
  return true;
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
function showAlone(arg) {
  const el = window.__dt.find(arg.path);
  if (!el) return false;
  const was = window.__dtAlone;
  if (was) {
    for (const r of was.roots) r.adoptedStyleSheets = r.adoptedStyleSheets.filter((s) => s !== was.sheet);
    was.el.removeAttribute(was.mark);
    for (const [e, style] of was.styles) {
      e.setAttribute("style", style === null ? "" : style);
      if (style === null) e.removeAttribute("style");
    }
    delete window.__dtAlone;
  }
  if (!arg.alone) return true;
  const mark = "data-dt-alone-" + Math.random().toString(36).slice(2);
  const sheet = new CSSStyleSheet();
  const other = `:not([${mark}]):not([${mark}] *)`;
  sheet.replaceSync(`@namespace h "http://www.w3.org/1999/xhtml";h|*${other}:not(svg *){visibility:hidden!important;opacity:1!important}svg${other}:not(svg *){visibility:visible!important;opacity:0!important}html:not([${mark}]),body:not([${mark}]){background:none!important}`);
  const roots = [document];
  const all = [];
  const inside = (r) => {
    for (const e of Array.from(r.querySelectorAll("*"))) {
      all.push(e);
      if (e.shadowRoot) {
        roots.push(e.shadowRoot);
        inside(e.shadowRoot);
      }
    }
  };
  inside(document);
  const styles = [[el, el.getAttribute("style")]];
  window.__dtAlone = { el, mark, styles, sheet, roots };
  for (const r of roots) r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet];
  el.setAttribute(mark, "");
  el.style.setProperty("visibility", "visible", "important");
  el.style.setProperty("opacity", "1", "important");
  const still = all.filter((e) => {
    if (el.contains(e)) return false;
    const svg = e.closest("svg");
    if (svg && svg !== e) return false;
    const s = getComputedStyle(e);
    return svg ? parseFloat(s.getPropertyValue("opacity")) !== 0 : s.getPropertyValue("visibility").trim() === "visible";
  });
  for (const e of still) {
    styles.push([e, e.getAttribute("style")]);
    if (e.tagName.toLowerCase() === "svg") e.style.setProperty("opacity", "0", "important");
    else e.style.setProperty("visibility", "hidden", "important");
  }
  return true;
}
function lookKey(tag) {
  const b = document.querySelector(tag);
  if (!b) return null;
  const s = getComputedStyle(b);
  return s.getPropertyValue("background-color") + "|" + s.getPropertyValue("border-top-color");
}
function paintArrow(arg) {
  const el = window.__dt.find(arg.path);
  if (!el) return null;
  const kept = window.__dtArrow || (window.__dtArrow = /* @__PURE__ */ new WeakMap());
  const was = kept.get(el);
  if (arg.color === null) {
    if (was) {
      el.setAttribute("style", was.style === null ? "" : was.style);
      if (was.style === null) el.removeAttribute("style");
      kept.delete(el);
    }
    return null;
  }
  if (!was) kept.set(el, { style: el.getAttribute("style") });
  const set = { transition: "none", animation: "none", filter: "none", opacity: "1", "text-shadow": "none", "-webkit-text-fill-color": "transparent", "-webkit-text-stroke-color": "transparent", "text-decoration-color": "transparent", color: arg.color };
  for (const [k, v] of Object.entries(set)) el.style.setProperty(k, v, "important");
  if (arg.handle) for (const [k, v] of [["background", arg.color], ["border-color", arg.color], ["box-shadow", "none"], ["border-radius", "0"]]) el.style.setProperty(k, v, "important");
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  const r = el.getBoundingClientRect(), s = getComputedStyle(el), zoom = el.currentCSSZoom || 1;
  let cut2 = s.getPropertyValue("clip-path").trim() !== "none";
  for (let p = window.__dt.parent(el); p && !cut2 && p !== document.documentElement && p !== document.body; p = window.__dt.parent(p)) {
    const ps = getComputedStyle(p), b = p.getBoundingClientRect(), clips = (axis) => ps.getPropertyValue("overflow-" + axis).trim() !== "visible";
    cut2 = ps.getPropertyValue("clip-path").trim() !== "none" || clips("x") && (b.left > r.left + 0.5 || b.right < r.right - 0.5) || clips("y") && (b.top > r.top + 0.5 || b.bottom < r.bottom - 0.5);
  }
  return { cut: cut2, rtl: s.getPropertyValue("direction").trim() === "rtl", x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height, borders: ["top", "right", "bottom", "left"].map((p) => (parseFloat(s.getPropertyValue(`border-${p}-width`)) || 0) * zoom), zoom };
}
function drawnControls(paths) {
  const kindOf = (e) => {
    const tag = e.tagName.toLowerCase(), type = (e.type || "text").toLowerCase();
    if (tag === "button" || tag === "textarea") return tag;
    if (tag === "select") return e.multiple === true || (e.size ?? 0) > 1 ? "list" : "select";
    if (tag !== "input") return null;
    return /^(button|submit|reset)$/.test(type) ? "button" : type === "search" ? "search" : /^(text|email|url|tel|number|password)$/.test(type) ? "field" : null;
  };
  const shaded = [];
  const edges = ["top", "right", "bottom", "left"].flatMap((s) => ["color", "style", "width"].map((p) => `border-${s}-${p}`));
  const props = [
    ...edges,
    ...["source", "slice", "width", "outset", "repeat"].map((p) => "border-image-" + p),
    ...["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `border-${c}-radius`),
    ...["color", "image", "position-x", "position-y", "size", "attachment", "origin", "clip"].map((p) => "background-" + p)
  ];
  const read = (e) => {
    const s = getComputedStyle(e);
    return props.map((p) => s.getPropertyValue(p));
  };
  const scopeOf = (e) => {
    let last = e;
    for (let s = e.assignedSlot; s; s = s.assignedSlot) last = s;
    const root = last.getRootNode?.();
    return root && root.host && root.host.shadowRoot ? root.host.shadowRoot : null;
  };
  const asked = [];
  for (const path8 of paths) {
    const e = window.__dt.find(path8);
    const kind = e ? kindOf(e) : null;
    if (!e || !kind) continue;
    const s = getComputedStyle(e), side = ["top", "right", "bottom", "left"].map((d) => ["style", "color", "width"].map((p) => s.getPropertyValue(`border-${d}-${p}`).trim()));
    const lined = side.filter((v) => parseFloat(v[2] ?? "") > 0), [style = "", color = ""] = lined[0] ?? [];
    if (/^(inset|outset|groove|ridge)$/.test(style) && lined.every((v) => v[0] === style && v[1] === color)) shaded.push({ path: path8, key: `shade|${style}|${color}|${side.map((v) => lined.includes(v) ? 1 : 0).join("")}`, zoom: e.currentCSSZoom || 1 });
    if (s.getPropertyValue("appearance").trim() === "none") continue;
    asked.push({ path: path8, e, key: kind + "|" + s.getPropertyValue("background-color") + "|" + s.getPropertyValue("border-top-color"), was: read(e) });
  }
  if (!asked.length) return shaded;
  const mark = "data-dt-button-" + Math.random().toString(36).slice(2);
  const at2 = `[${mark}],::slotted([${mark}])`;
  const layer = mark.slice(5);
  const still = `@layer ${layer}{${at2}{transition:none!important}}`;
  const other = `@layer ${layer}{${at2}{border:7px dotted rgb(1,2,3);border-image:linear-gradient(red,red) 7/7px/7px round;border-radius:7px;background:linear-gradient(red,red) 7px 7px/7px 7px round fixed content-box content-box rgb(1,2,3)}}`;
  const undo = [], calm = [];
  try {
    for (const a of asked) a.e.setAttribute(mark, "");
    for (const root of new Set(asked.map((a) => scopeOf(a.e)))) {
      if (root) {
        for (const s of Array.from(root.styleSheets)) {
          try {
            s.insertRule(`@layer ${layer};`, 0);
            undo.push(() => s.deleteRule(0));
          } catch {
          }
        }
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(still + other);
        root.adoptedStyleSheets = [sheet, ...root.adoptedStyleSheets];
        calm.push(() => sheet.replaceSync(still));
        undo.push(() => {
          root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
        });
        continue;
      }
      const style = document.createElement("style");
      undo.push(() => style.remove());
      (document.querySelector("head") || document.documentElement).prepend(style);
      const rules = style.sheet;
      if (!rules) continue;
      rules.insertRule(other, 0);
      rules.insertRule(still, 0);
      calm.push(() => rules.deleteRule(1));
    }
    const untouched = asked.filter((a) => {
      const now = read(a.e);
      return now.every((v, i) => v !== a.was[i]);
    });
    for (const f of calm) f();
    for (const a of asked) read(a.e);
    const own2 = new Set(untouched.map((a) => a.path));
    return [...untouched.map(({ path: path8, e, key }) => ({ path: path8, key, zoom: e.currentCSSZoom || 1 })), ...shaded.filter((v) => !own2.has(v.path))];
  } finally {
    for (const f of undo) f();
    for (const a of asked) a.e.removeAttribute(mark);
  }
}

// design-to-code/reveal-page.ts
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

// bridge/src/hex-color.ts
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
  const unit2 = DEGREES.find(([u]) => x?.endsWith(u));
  return x !== void 0 && unit2 ? Number(x.slice(0, -unit2[0].length)) * unit2[1] : comp(x, 1);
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

// bridge/src/hash.ts
import crypto from "node:crypto";
var sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

// bridge/src/json-util.ts
function nullProto() {
  return /* @__PURE__ */ Object.create(null);
}
function isRecord(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// design-to-code/text-spacing.ts
var r2 = (n) => Math.round(n * 100) / 100;
var SPACE = /[ \u00a0]/;
function charsOf(text) {
  return /[^\u0000-\u02ff]/.test(text) ? Array.from(new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(text), (s) => s.segment) : text.split("");
}
var JOINER = "\u2060";
var FIGMA_PARTS = /\/(?![\d.,:;!?)\]}"'\u2019/\-\u0590-\u08ff]|$)|-(?![\d.,:;!?)\]}"'\u2019/\-]|$)|[\u2010\u2012-\u2014\u2026!?|}](?![.,:;!?)\]}"'\u2019/\-|]|$)|[\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]|\S(?=[\u2014\\])/;
var unjoined = (text) => text.includes(JOINER) ? text.replaceAll(JOINER, "") : text;
var withHyphen = (text) => text.replace(/\u00ad?$/, "-");
function spacedParts(parts, space, own2, plain = false, tuned) {
  const highs = new Map(space?.highs ?? []), gaps = new Map(space?.gaps ?? []), joins = new Map(space?.joins ?? []), out = [];
  let at2 = 0, k = 0, until = parts[0]?.text.length ?? 0, last = null;
  const add = (ch, font, more) => {
    const had = out[out.length - 1], f = font ?? own2;
    if (had && last === more) had.text += ch;
    else out.push({ text: ch, ...more ? { font: { ...f, letterSpacing: f.letterSpacing === void 0 ? more : r2(f.letterSpacing + more) } } : font ? { font } : {} });
    last = more;
  };
  const joined = (by, font) => {
    if (!by) return;
    const f = font ?? own2, line = f.textDecoration !== void 0 && f.textDecoration !== "";
    if (line) last = null;
    add(JOINER, line ? { ...f, textDecoration: "" } : font, r2(by - (f.letterSpacing ?? 0)));
    if (line) last = null;
  };
  for (const ch of charsOf(parts.map((p) => p.text).join(""))) {
    const by = joins.get(at2), before = out[out.length - 1];
    if (by !== void 0 && ch === "\n") {
      if (by) joined(by, parts[k]?.font);
      else if (before) before.text += JOINER;
    }
    while (at2 >= until && k < parts.length - 1) {
      until += parts[++k]?.text.length ?? 0;
      last = null;
    }
    const font = parts[k]?.font, words = plain ? 0 : font ? font.wordSpacing ?? 0 : space?.words ?? own2.wordSpacing ?? 0;
    if (by !== void 0 && ch !== "\n") joined(by, font);
    let gap = 0;
    for (const end2 = at2 + ch.length; at2 < end2; at2++) gap += (gaps.get(at2) ?? 0) + (tuned?.get(at2) ?? 0);
    const high = highs.get(at2 - ch.length);
    if (high !== void 0) {
      const f = { ...font ?? own2, lineHeight: high }, more = r2(gap + (words && SPACE.test(ch) ? words : 0));
      out.push({ text: by === 0 && ch !== "\n" ? JOINER + ch : ch, font: more ? { ...f, letterSpacing: r2((f.letterSpacing ?? 0) + more) } : f });
      last = null;
    } else add(by === 0 && ch !== "\n" ? JOINER + ch : ch, font, r2(gap + (words && SPACE.test(ch) ? words : 0)));
  }
  const end = joins.get(at2), final = out[out.length - 1];
  if (end !== void 0) {
    if (end) joined(end, parts[k]?.font);
    else if (final) final.text += JOINER;
  }
  return out;
}

// bridge/src/gradient-spec.ts
var GRADIENT_KINDS = ["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"];
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isNum = (v) => typeof v === "number" && Number.isFinite(v);
var isGradientKind = (v) => typeof v === "string" && GRADIENT_KINDS.indexOf(v) >= 0;
function gradientStopsProblem(v) {
  if (!Array.isArray(v)) return "must be a list of stops ({pos, color}), at least 2";
  if (v.length < 2) return "has " + v.length + " stop" + (v.length === 1 ? "" : "s") + "; a gradient needs at least 2 (for one colour, write a solid paint)";
  let before = -Infinity;
  for (let i = 0; i < v.length; i++) {
    const s = v[i];
    const at2 = "[" + i + "]";
    if (!isObj(s)) return at2 + " must be a stop object {pos, color}";
    for (const k of Object.keys(s)) {
      if (s[k] === void 0 || k === "pos" || k === "color") continue;
      if (k === "tokens") return at2 + ".tokens: a gradient stop cannot be bound to a variable yet; give its `color`";
      return at2 + "." + k + ": not a field of a gradient stop (`pos` and `color` are)";
    }
    if (s.pos === void 0) return at2 + " is missing pos (where the stop is, from 0 to 1)";
    if (s.color === void 0) return at2 + " is missing color (a hex colour)";
    if (!isNum(s.pos) || s.pos < 0 || s.pos > 1) return at2 + ".pos must be a number from 0 to 1";
    if (s.pos < before) return at2 + ".pos (" + s.pos + ") is before the stop ahead of it (" + before + "); stops go in order";
    if (!parseHexColor(s.color)) return at2 + ".color is not " + HEX_COLOR_HINT;
    before = s.pos;
  }
  return null;
}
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
  const unit2 = (p) => ({ x: p.x / box.w, y: p.y / box.h });
  const s = unit2(h.start), e = unit2(h.end), q = unit2(w);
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

// design-to-code/css-paint.ts
var UNWRITTEN_WORDS = {
  color: "in a colour space this does not read",
  repeating: "a repeating gradient",
  tiled: "one that is tiled, or does not fill its box once (background-size, -position, -repeat)",
  fixed: "one that stays with the window (background-attachment: fixed)",
  letters: "one in the letters of a text (background-clip: text)",
  blend: "one that is blended with what is under it (background-blend-mode)",
  syntax: "one written in a way this does not read",
  "no-fill": "on a box that paints nothing itself, whose contents Figma would shadow",
  "under-picture": "an inset one, which the page paints under a picture and Figma over it",
  instance: "on a component's instance, whose look is the component's"
};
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
    const n = Number(m[1]), unit2 = (m[2] ?? "").toLowerCase();
    if (!unit2) return n === 0 ? 0 : null;
    return unit2 === "px" ? n : n / { "%": 100, deg: 360, grad: 400, rad: 2 * Math.PI, turn: 1 }[unit2] * base;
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
  const c = parseCssColor(ring.color), at2 = (n, i) => Math.abs(n - (ring.widths[i] ?? 0)) < 0.011;
  if (!c || e.color && formatHex(c) !== formatHex(e.color) || e.blur !== 0 || e.inset !== ring.inset) return false;
  if (e.x === 0 && e.y === 0) return e.spread > 0 && [0, 1, 2, 3].every((i) => at2(e.spread, i));
  return e.inset && e.spread === 0 && e.x === 0 !== (e.y === 0) && at2(Math.max(0, e.y), 0) && at2(Math.max(0, -e.x), 1) && at2(Math.max(0, -e.y), 2) && at2(Math.max(0, e.x), 3);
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
function between(a, b, at2) {
  const t = b.at > a.at ? (at2 - a.at) / (b.at - a.at) : 1, alpha = a.color.a * (1 - t) + b.color.a * t;
  const mix = (x, y) => alpha > 0 ? (x * a.color.a * (1 - t) + y * b.color.a * t) / alpha : x;
  return { r: mix(a.color.r, b.color.r), g: mix(a.color.g, b.color.g), b: mix(a.color.b, b.color.b), a: alpha };
}
function colourAt(stops, at2) {
  const i = stops.findIndex((s) => s.at > at2), a = stops[i - 1], b = stops[i];
  const edge = i === 0 ? stops[0] : stops[stops.length - 1];
  return a && b ? between(a, b, at2) : edge?.color ?? { r: 0, g: 0, b: 0, a: 0 };
}
function cut(stops, from, to) {
  const inside = stops.filter((s) => s.at >= from && s.at <= to), first = stops[0], last = stops[stops.length - 1];
  return [...first && first.at < from ? [{ at: from, color: colourAt(stops, from) }] : [], ...inside, ...last && last.at > to ? [{ at: to, color: colourAt(stops, to) }] : []];
}
function stopsOf(parts, size2) {
  const all = [];
  let modern = false;
  for (const p of parts) {
    const tokens = split(p, " "), places = [], colour = [];
    for (const t of tokens) {
      const at2 = size2 > 0 ? length(t, size2) : null;
      if (at2 !== null) places.push(at2 / size2);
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
    if (places.length) for (const at2 of places) all.push({ at: at2, color });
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
      const at2 = of(s, base);
      seen[axis] = by === null || at2 === null ? null : /^(right|bottom)$/.test(s) ? at2 - by : at2 + by;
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
  let kind, start, end, width, size2;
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
    size2 = Math.abs(w * d.x) + Math.abs(h * d.y);
    kind = "GRADIENT_LINEAR";
    start = { x: w / 2 - d.x * size2 / 2, y: h / 2 - d.y * size2 / 2 };
    end = { x: w / 2 + d.x * size2 / 2, y: h / 2 + d.y * size2 / 2 };
  } else {
    const [before = "", at2] = how.split(/(?:^|\s)at\s/i), c = place(at2 ?? "center", w, h);
    if (!c) return "syntax";
    start = c;
    if (shape === "conic") {
      const from = /^\s*from\s+(\S+)\s*$/i.exec(before), turn = from ? length(from[1] ?? "", 1) : before.trim() ? null : 0;
      if (turn === null) return "syntax";
      const a = turn * 2 * Math.PI, r = Math.min(w, h) / 2;
      kind = "GRADIENT_ANGULAR";
      end = { x: c.x + r * Math.sin(a), y: c.y - r * Math.cos(a) };
      size2 = 1;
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
      size2 = rx;
      if (!(rx > 0) || !(ry > 0)) return "syntax";
      end = { x: c.x + rx, y: c.y };
      width = { x: c.x, y: c.y + ry };
    }
  }
  if (!(size2 > 0)) return null;
  const read = stopsOf(colours, size2);
  if (typeof read === "string") return read;
  if (read.stops.every((s) => s.color.a <= 0)) return null;
  let stops = clear(read.stops);
  const approx = [];
  const pairs = stops.slice(1).map((b, i) => [stops[i] ?? b, b]).filter(([a, b]) => b.at > a.at && !sameRgb(a.color, b.color));
  if (read.hint) approx.push("gradient-hint");
  const hued = (s) => Math.max(s.color.r, s.color.g, s.color.b) - Math.min(s.color.r, s.color.g, s.color.b) > 1.5, polar = /^(hsl|hwb|lch|oklch)$/i.test(said?.[2] ?? "");
  const turns = polar && read.stops.some((b, i) => {
    const a = read.stops[i - 1];
    if (!a || b.at <= a.at || a.color.a <= 0 && b.color.a <= 0) return false;
    return /longer/i.test(said?.[3] ?? "") ? hued(a) || hued(b) : (a.color.a <= 0 || b.color.a <= 0) && hued(a) && hued(b) && !sameRgb(a.color, b.color);
  });
  if (turns || pairs.length && (said ? !/^srgb$/i.test(said[2] ?? "") : read.modern)) approx.push("gradient-space");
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
    const area = areaOf(of("origin"), inner), shown = canvas ? box : areaOf(of("clip"), border), size2 = of("size") || "auto", whole = /^(cover|contain|auto|auto auto)$/.test(size2);
    const [sw = "auto", sh = "auto"] = split(size2, " "), tw = whole || sw === "auto" ? area.w : length(sw, area.w), th = whole || sh === "auto" ? area.h : length(sh, area.h);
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

// design-to-code/probe-runs.ts
var shadeOf = (t) => ({ value: t.textShadow, fade: t.textFade ?? 1 });
var controlShade = (e) => {
  const hint = e?.control?.hint;
  return hint ? { value: hint.textShadow, fade: hint.opacity } : { value: e?.textShadow, fade: 1 };
};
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

// design-to-code/probe-page.ts
function measureElements(input) {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  const sizes = dt.sizes(), getComputedStyle2 = sizes.style;
  const px = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  const r24 = (n) => Math.round(n * 100) / 100;
  const pageRect = (r) => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
  const controlText2 = dt.controlText;
  const specText = (el) => {
    const c = controlText2(el);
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
      const t = e.tagName === "SELECT" || e.tagName === "TEXTAREA" ? controlText2(e) : null;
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
      if (ownText(cur) || controlText2(cur) !== null) return { owner: cur, mixed };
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
        if (/^(svg|script|style|template|noscript|title)$/.test(tag) || controlText2(c) !== null) continue;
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
  const holderOf = (el, words) => {
    const flat = (t) => t.replace(/\s+/g, " ").trim().toLowerCase();
    const want = flat(words), kids = Array.from(el.children);
    for (const n of controlText2(el) === null ? Array.from(el.childNodes) : []) {
      const child = n.nodeType === 3 ? void 0 : kids.find((c) => c === n);
      const t = n.nodeType === 3 ? flat(n.nodeValue || "") : "";
      if (t && (t.startsWith(want) || want.startsWith(t))) return el;
      const found = child && (dt.visible(child, { opacity: true }) || getComputedStyle2(child).getPropertyValue("display").trim() === "contents") ? holderOf(child, words) : null;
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
    const put2 = (k, v, why) => {
      if (v === null || v === void 0) {
        styles[k] = null;
        unmeasured[k] = why;
      } else styles[k] = v;
    };
    if (!el) {
      for (const k of input.keys) put2(k, null, "the element was gone when measured");
      return res;
    }
    res.found = true;
    const cs = getComputedStyle2(el);
    const tag = el.tagName.toLowerCase();
    const rect = pageRect(el.getBoundingClientRect());
    const fr = input.frameRect;
    let typo = el, typoCs = cs;
    const partHolder = item.firstPart !== void 0 ? holderOf(el, item.firstPart) : null, partCs = partHolder ? getComputedStyle2(partHolder) : null;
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
        ...Number.isFinite(line) ? { lineHeight: r24(line) } : {},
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
    } else if (item.isText && !item.isPlaceholder && controlText2(el) !== null) textBoxWhy = `a form control (<${tag}>) draws its value itself: no Range reaches its characters`;
    else if (item.isText && !item.isPlaceholder) {
      const own2 = textOwner(el);
      if (own2) {
        typo = own2.owner;
        const shownFirst = item.whole ? piecesOf(el).find((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "") : void 0;
        if (shownFirst) typo = shownFirst.by;
        if (item.ownStyle) typo = el;
        typoCs = getComputedStyle2(typo);
        res.textFrom = typo.tagName.toLowerCase();
        if (own2.mixed) res.textFromMixed = true;
        if (controlText2(typo) !== null) textBoxWhy = `its text is a form control's (<${typo.tagName.toLowerCase()}>), which draws its value itself: no Range reaches its characters`;
        const all = item.whole || item.words !== void 0 ? piecesOf(el) : [];
        const packed = (t) => input.capture || input.mapped ? flatWords(t) : t.replace(/\s+/g, "").toLowerCase();
        const whole = item.whole === true || own2.mixed && item.words !== void 0 && packed(wordsOf(all, el)) === packed(item.words);
        const judged = !input.capture && !input.mapped;
        const pieces = controlText2(typo) !== null ? [] : whole ? all : Array.from(typo.childNodes).flatMap((n) => n.nodeType === 3 ? [{ n, by: typo }] : judged && n.nodeType === 1 && n.tagName.toLowerCase() === "br" ? [{ n: null, by: typo }] : []);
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
              const at2 = lines[lines.length - 1], t = l.replace(/\s+/g, " ").slice(0, 2e3);
              if (!at2 || !t.trim()) continue;
              for (const word of t.split(/( )/)) if (word) {
                const own4 = wide(word, "geometricPrecision");
                at2.own += own4;
                at2.drawn += whole2 ? wide(word, "auto") : own4;
              }
            }
          }
          const { drawn, own: own3 } = lines.reduce((x, l) => l.drawn > x.drawn ? l : x), more = drawn > 0 ? (own3 - drawn) * Math.min(1, w / drawn) : 0;
          return Math.abs(more) > 0.2 ? r24(w + more) : null;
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
          const read = { kept, letters, tails, decorated, lineOf: lineIn(letters, tails) };
          styleOf.set(by, read);
          return read;
        };
        const drawnEnds = (read, v) => {
          const letters = read.letters || item.indentSpec === void 0 && /(?:^|[\r\n])[ \t\f]*[^\S \t\r\n\f]/.test(v), tails = read.tails || !read.decorated && /[^\S \t\r\n\f][ \t\f]*(?:$|[\r\n])/.test(v);
          return letters === read.letters && tails === read.tails ? read : { ...read, letters, tails, lineOf: lineIn(letters, tails) };
        };
        const starts = [];
        let unwrapped = !own2.mixed, lineEnd = true;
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
          const read = readStyle(by), { letters, tails, lineOf } = read.kept || input.capture || input.mapped ? read : drawnEnds(read, v);
          const indented = letters && (item.indentSpec === "ink" || /(?:^|[\r\n])[^\S\r\n]/.test(v));
          if (!indented) unwrapped = false;
          const whole2 = document.createRange();
          whole2.selectNodeContents(n);
          const rowsOf = (r) => new Set(Array.from(r.getClientRects()).filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
          const trim = judged && item.inkSpec === true && read.kept && /\S[^\S\r\n]*[\r\n]+[^\S\r\n]*\S/.test(v) || indented || tails && (/[^\S\r\n](?:[\r\n]|$)/.test(v) || rowsOf(whole2) > v.split(/\r\n?|\n/).filter((l) => /[^\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(l)).length);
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
          const range = document.createRange(), v = lead.n.nodeValue || "", at2 = v.search(/\S/);
          range.setStart(lead.n, at2);
          range.setEnd(lead.n, at2 + 1);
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
          const several = judged && new Set(pieces.filter((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "").map((p) => asked(p.by))).size > 1;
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
            if (Number.isFinite(start) && Number.isFinite(stop)) ink = { x: r24(left + start - fr.x), w: r24(right - left - start - stop - spaced) };
          }
          textBox = {
            x: r24(left - fr.x),
            w: r24(right - left - after),
            ...after ? { after } : {},
            ...several ? { several: true } : {},
            ...exact !== null ? { exact } : {},
            ...ink ? { ink } : {},
            ...unwrapped ? { unwrapped } : {},
            ...room > 0 ? { room: r24(room) } : {},
            ...top !== null ? { y: r24(top - fr.y) } : {},
            ...cut2 ? { slack: { w: 2 * (px(typoCs.getPropertyValue("font-size")) ?? 16), why: "the page cuts it off with an ellipsis: where its last letter ends is not read" } } : {}
          };
        } else if (controlText2(typo) === null) textBoxWhy = "the text's own characters have no rendered box";
      } else textBoxWhy = "the element holds no text";
    }
    const sides2 = (prop) => ["top", "right", "bottom", "left"].map((s) => px(cs.getPropertyValue(prop(s))));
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
      const own2 = cs.getPropertyValue("background-image").trim(), box = el.getBoundingClientRect();
      styles.layersOver = picture(own2) || cs.getPropertyValue("box-shadow").includes("inset") || generated("::before") || generated("::after") || Array.from(el.querySelectorAll("*")).slice(0, 500).some((c) => {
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
      if (sides2((s) => `border-${s}-width`).some((w) => w !== 0)) return strokeMemo;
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
            const w = r24(Math.abs(x || y)), sides3 = [y > 0 ? w : 0, x < 0 ? w : 0, y < 0 ? w : 0, x > 0 ? w : 0];
            rings.push({ key: `${color} ${sides3.join(",")} side`, spread: w, color, inset, sides: sides3 });
            continue;
          }
          if (!(spread > 0) || x !== 0 || y !== 0) continue;
          rings.push({ key: `${color} ${spread} ${inset}`, spread: r24(spread), color, inset });
        }
      }
      const distinct = rings.filter((r, i) => rings.findIndex((o) => o.key === r.key) === i);
      const insetOnes = distinct.filter((r) => r.inset);
      const ring = distinct.length === 1 ? distinct[0] : insetOnes.length === 1 ? insetOnes[0] : void 0;
      const outline = () => {
        const os2 = cs.getPropertyValue("outline-style").trim(), ow = px(cs.getPropertyValue("outline-width")), oo = px(cs.getPropertyValue("outline-offset"));
        const oc = rgba(cs.getPropertyValue("outline-color"));
        if (!os2 || os2 === "none" || os2 === "auto" || ow === null || !(ow > 0) || oo === null || transparentColour(oc)) return null;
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
      const near2 = (a, b) => Math.abs(a - b) <= 1;
      let cur = el, depth = 0;
      for (; ; ) {
        const kids2 = Array.from(cur.children);
        const only = kids2.length === 1 ? kids2[0] : void 0;
        if (!only) break;
        const r = pageRect(only.getBoundingClientRect());
        if (!(near2(r.x, rect.x) && near2(r.y, rect.y) && near2(r.w, rect.w) && near2(r.h, rect.h))) break;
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
      } else if (sides2((s) => `border-${s}-width`).some((w) => w !== null && w > 0)) styles.strokeFrom = "border";
    };
    const fill = () => {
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
      const NAMES = ["top", "right", "bottom", "left"], none = [[], [], [], []], own2 = cs.getPropertyValue("display").trim();
      edgeColours = [];
      const table = el.closest("table");
      if (!table || own2 !== (tag === "tr" ? "table-row" : "table-cell")) return none;
      const ts = getComputedStyle2(table), collapse = ts.getPropertyValue("border-collapse").trim() === "collapse";
      const known = grids.get(table), grid = known === void 0 ? gridOf(table) : known;
      grids.set(table, grid);
      const y = tag === "tr" ? grid?.trs.indexOf(el) ?? -1 : -1, w = Math.max(0, ...(grid?.rows ?? []).map((r) => r.length));
      const at2 = tag === "tr" ? y >= 0 ? { row: y, col: 0, rows: 1, cols: w } : void 0 : grid?.spans.get(el);
      if (!grid || !at2 || ts.getPropertyValue("writing-mode").trim() !== "horizontal-tb" || collapse && Array.from(table.querySelectorAll("col, colgroup")).some((c) => c.closest("table") === table && NAMES.some((n) => getComputedStyle2(c).getPropertyValue(`border-${n}-style`).trim() !== "none")))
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
        for (let k = 0; k < (updown ? at2.cols : at2.rows); k++) {
          const r = updown ? i === 0 ? at2.row : at2.row + at2.rows - 1 : at2.row + k, c = updown ? at2.col + k : before ? at2.col + at2.cols - 1 : at2.col;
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
      const own2 = (s, drawn2 = false) => {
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
      const isTurn = ([xx = 1, xy2 = 0, , yx = 0, yy = 1]) => {
        const size2 = Math.max(Math.abs(xx), Math.abs(xy2), Math.abs(yx), Math.abs(yy));
        return size2 > 1e-6 && (xx < -size2 * 1e-3 || yy < -size2 * 1e-3 || Math.abs(xy2) > size2 * 1e-3 || Math.abs(yx) > size2 * 1e-3);
      };
      const inSvg = (p) => {
        const o = p.closest("svg, foreignObject");
        return o !== null && (o === p || o.tagName.toLowerCase() === "svg");
      };
      const drawn = (p) => p !== root && p.hasAttribute("transform") && root.contains(p);
      const degrees = ([xx = 1, xy2 = 0, , yx = 0, yy = 1]) => Math.round(Math.max(Math.abs(Math.atan2(yx, xx)), Math.abs(Math.atan2(-xy2, yy))) * 18e4 / Math.PI) / 1e3;
      const seen = (e) => {
        let all = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        for (let p = e; p; p = dt.parent(p)) {
          const s = getComputedStyle2(p), display = s.getPropertyValue("display").trim();
          if (p !== e && (display === "inline" ? !inSvg(p) : /^(contents|table-column|table-column-group)$/.test(display))) continue;
          if (p !== e && (inSvg(p) || s.getPropertyValue("transform-style").trim() !== "preserve-3d")) all = all.map((v, i) => i > 5 ? 0 : v);
          all = mul(own2(s, drawn(p)), all);
        }
        return isTurn(all) ? degrees(all) : null;
      };
      if (root.tagName.toLowerCase() !== "svg") return seen(root);
      const parts = Array.from(root.querySelectorAll(`g, a, svg, foreignObject, image, ${SHAPES2}`)).filter((p) => p.closest("defs, clipPath, mask, symbol, pattern") === null);
      if (!parts.some((p) => isTurn(own2(getComputedStyle2(p), drawn(p))))) return seen(root);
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
      const paint2 = [cs.getPropertyValue("background-image"), cs.getPropertyValue("mask-image"), cs.getPropertyValue("-webkit-mask-image")].find((v) => /url\(/.test(v));
      if (paint2) return { from: "css", why: "drawn by a CSS background or mask, not an <img> or inline <svg>" };
      return { from: "none", why: `no <img> or inline <svg> draws this <${tag}>` };
    };
    for (const k of input.keys) {
      switch (k) {
        case "fontFamily":
          put2(k, (partCs ?? typoCs).getPropertyValue("font-family") || null, "no computed font-family");
          break;
        case "fontSize":
          put2(k, px((partCs ?? typoCs).getPropertyValue("font-size")), "no computed font-size");
          break;
        // parseFloat, not parseInt: a variable font's computed weight may be fractional ("650.5", CSS Fonts 4 §2.2)
        case "fontWeight": {
          const w = parseFloat((partCs ?? typoCs).getPropertyValue("font-weight"));
          put2(k, Number.isFinite(w) ? w : null, "no numeric font-weight");
          break;
        }
        case "lineHeight": {
          const own2 = (partCs ?? typoCs).getPropertyValue("line-height"), around = cs.getPropertyValue("line-height");
          let v = item.whole && typo !== el && own2 !== "normal" && around !== "normal" && parseFloat(around) > parseFloat(own2) ? around : own2;
          for (let e = partHolder; e && v !== "normal"; e = e === el || !/^(inline|contents)$/.test(getComputedStyle2(e).getPropertyValue("display").trim()) ? null : e.parentElement) {
            const high = getComputedStyle2(e).getPropertyValue("line-height");
            if (parseFloat(high) > parseFloat(v)) v = high;
          }
          put2(k, v === "normal" ? null : px(v), "line-height: normal \u2014 its pixel value depends on the font's metrics");
          break;
        }
        case "letterSpacing": {
          const v = (partCs ?? typoCs).getPropertyValue("letter-spacing");
          put2(k, v === "normal" ? 0 : px(v), "no computed letter-spacing");
          break;
        }
        case "color":
          put2(k, rgba((partCs ?? typoCs).getPropertyValue("color")), "no computed color");
          break;
        case "backgroundColor": {
          const bg = rgba(cs.getPropertyValue("background-color"));
          put2(k, bg, "no computed background-color");
          if (item.backgroundSpec && bg !== null && transparentColour(bg) && (input.canvas && el === document.documentElement || input.behind && item.path === input.framePath)) {
            const behind = paintOf(el).image ? null : shownBehind();
            if (behind !== null) styles.paintedBy = behind;
            else put2(k, null, "it paints no colour of its own, and what the page shows there is no one colour (a gradient, a picture, or a part of it only)");
          } else if (item.backgroundSpec && bg !== null && transparentColour(bg)) {
            const pb = paintedBy();
            if (pb !== null) styles.paintedBy = pb;
          }
          break;
        }
        case "fill": {
          const f = fill();
          if (f.source) res.fillSource = f.source;
          put2(k, f.v, f.why);
          break;
        }
        case "placeholderColor":
          if (!item.isPlaceholder) put2(k, null, "not an input placeholder");
          else if (tag === "input" && !/^(text|search|url|tel|email|password|number)$/.test(el.type ?? "text")) {
            styles.placeholderSource = "none";
            put2(k, null, `an <input type="${el.type ?? ""}"> never shows a placeholder: the hint on screen is the browser's own text or another element's`);
          } else if (!el.hasAttribute("placeholder")) put2(k, null, `the matched <${tag}> has no placeholder attribute`);
          else put2(k, rgba(getComputedStyle2(el, "::placeholder").getPropertyValue("color")), "no computed ::placeholder colour");
          break;
        case "placeholderText":
          if (!item.isPlaceholder) put2(k, null, "not an input placeholder");
          else put2(k, el.getAttribute("placeholder"), `the matched <${tag}> has no placeholder attribute`);
          break;
        case "borderColor": {
          const ws = sides2((s) => `border-${s}-width`);
          const i = ws.findIndex((w) => w !== null && w > 0);
          const st = i === -1 ? drawnStroke() : null;
          if (!st && item.sidesSpec && (tag === "tr" || i === -1) && sharedEdges() !== null) {
            const line = edgeColours.find((c, k2) => c != null && (item.sidesSpec?.[k2] ?? 0) > 0);
            if (line != null) {
              put2(k, line, "");
              putStroke();
              break;
            }
          }
          put2(k, st ? st.color : i === -1 ? null : rgba(cs.getPropertyValue(`border-${["top", "right", "bottom", "left"][i]}-color`)), "no border (border-width 0 on every side) and no ring (box-shadow 0 0 0 Npx) or outline at offset 0 / -width / -width/2");
          putStroke();
          break;
        }
        case "borderWidth": {
          const ws = sides2((s) => `border-${s}-width`).filter((w) => w !== null);
          const st = drawnStroke();
          put2(k, st ? st.width : ws.length ? Math.max(...ws) : null, "no computed border width");
          putStroke();
          break;
        }
        case "borderWidths": {
          const st = drawnStroke();
          put2(k, st ? st.sides ?? [st.width, st.width, st.width, st.width] : sides2((s) => `border-${s}-width`), "");
          if (item.sidesSpec) {
            const edges = sharedEdges();
            if (edges !== null) styles.sharedEdges = st ? [[], [], [], []] : edges;
          }
          putStroke();
          break;
        }
        case "display":
          put2(k, cs.getPropertyValue("display").trim() || null, "no computed display");
          break;
        case "borderRadius": {
          const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c2) => {
            const v = cs.getPropertyValue(`border-${c2}-radius`).trim().split(/\s+/)[0] || "0";
            return v.endsWith("%") ? r24(parseFloat(v) / 100 * Math.min(rect.w, rect.h)) : px(v);
          });
          const [a, b, c, d] = corners;
          if (corners.some((v) => v === null)) put2(k, null, "unreadable border radius");
          else put2(k, a === b && a === c && a === d ? a : corners, "");
          break;
        }
        case "padding":
          put2(k, sides2((s) => `padding-${s}`), "");
          break;
        case "gap": {
          const display = cs.getPropertyValue("display");
          const flexish = /flex|grid/.test(display);
          if (!flexish) {
            put2(k, null, `display: ${display} \u2014 gap does not apply; spacing comes from margins`);
            break;
          }
          const column = /column/.test(cs.getPropertyValue("flex-direction")) && /flex/.test(display);
          const v = cs.getPropertyValue(column ? "row-gap" : "column-gap").trim();
          put2(k, v === "normal" ? 0 : v.endsWith("%") ? null : px(v), v.endsWith("%") ? `a percentage gap (${v}) \u2014 its px value depends on the container` : "unreadable gap");
          break;
        }
        case "gapVisual": {
          if (!/^(table|thead|tbody|tfoot)$/.test(tag)) {
            put2(k, null, "measured only for a table (row spacing is border-spacing, not gap)");
            break;
          }
          const own2 = tag === "table" ? el : el.closest("table");
          const rows = Array.from(el.querySelectorAll("tr")).filter((r) => r.closest("table") === own2).map((r) => r.getBoundingClientRect()).filter((r) => r.height > 0);
          const gaps = [];
          for (let i = 1; i < rows.length; i++) {
            const a = rows[i - 1], b = rows[i];
            if (a && b) gaps.push(r24(b.y - (a.y + a.height)));
          }
          const median = gaps.length ? gaps.sort((x, y) => x - y)[Math.floor(gaps.length / 2)] ?? null : null;
          put2(k, median !== null && median < 0 ? null : median, median === null ? "fewer than two rendered rows" : `the rows are not stacked top to bottom (median distance ${median}px) \u2014 not a row gap`);
          break;
        }
        case "width":
        case "height":
        case "x":
        case "y": {
          if (item.sharesWith !== null) {
            put2(k, null, `shares the element of data-dt-node="${item.sharesWith}"; wrap the label in a tagged <span> to measure its box`);
            break;
          }
          const de = document.documentElement, canvas = input.canvas === true && el === de;
          const w = canvas ? Math.max(rect.w, de.scrollWidth, de.clientWidth) : rect.w;
          const h = canvas ? Math.max(rect.h, de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight) : rect.h;
          put2(k, r24(k === "width" ? w : k === "height" ? h : canvas ? 0 : k === "x" ? rect.x - fr.x : rect.y - fr.y), "");
          break;
        }
        case "opacity":
          put2(k, px(cs.getPropertyValue("opacity")), "no computed opacity");
          break;
        case "text": {
          if (!item.isText || item.isPlaceholder) {
            put2(k, null, item.isPlaceholder ? "an input placeholder: see placeholderText" : "not a TEXT node");
            break;
          }
          const st = shownWords !== null ? { text: shownWords } : specText(el);
          put2(k, "text" in st ? st.text : null, "why" in st ? st.why : "");
          break;
        }
        case "tag":
          put2(k, tag, "");
          break;
        case "textBox":
          put2(k, textBox, textBoxWhy);
          break;
        case "assetIdentity":
          put2(k, item.assetSpec ? assetOf() : null, "not an exported asset");
          break;
        default:
          put2(k, null, `verify-probe does not know how to read '${k}'`);
      }
    }
    if (item.isText && !item.isPlaceholder) {
      const tt = typoCs.getPropertyValue("text-transform").trim();
      if (tt) styles.textTransform = tt;
    }
    if (input.capture) {
      const tt = typoCs.getPropertyValue("text-transform").trim(), fs10 = typoCs.getPropertyValue("font-style").trim(), td = typoCs.getPropertyValue("text-decoration-line").trim();
      if (tt) styles.textTransform = tt;
      if (fs10) styles.fontStyle = fs10;
      if (td) styles.textDecoration = td;
    }
    return res;
  });
}

// design-to-code/kill-tree.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import fs3 from "node:fs";

// design-to-code/proc.ts
import { spawn, spawnSync } from "node:child_process";
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";

// bridge/src/stdio.ts
import { format, inspect } from "node:util";
function installQueuedConsole(o = {}) {
  trackWrites(process.stdout);
  trackWrites(process.stderr);
  const out = o.logTo === "stderr" ? process.stderr : process.stdout;
  const err = process.stderr;
  let indent2 = "";
  const write = (s, text) => {
    s.write((indent2 ? text.replace(/^/gm, indent2) : text) + "\n");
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
    indent2 += "  ";
  };
  console.groupEnd = () => {
    indent2 = indent2.slice(0, -2);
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
    return fs2.readFileSync(f);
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
    dir = fs2.mkdtempSync(path2.join(os.tmpdir(), "dt-spawn-"));
  } catch {
  }
  if (dir === null) return piped();
  const outF = path2.join(dir, "out"), errF = path2.join(dir, "err");
  try {
    let out = null, err = null;
    try {
      out = fs2.openSync(outF, "wx+");
      err = fs2.openSync(errF, "wx+");
    } catch {
      if (out !== null) fs2.closeSync(out);
      return piped();
    }
    let s;
    try {
      s = spawnSync(cmd, args, { ...opts, stdio: [stdin, out, err] });
    } finally {
      fs2.closeSync(out);
      fs2.closeSync(err);
    }
    const bytes = readBytes(outF);
    return { ...done(s, bytes.toString("utf8"), readBytes(errF).toString("utf8")), ...o.binary ? { stdoutBytes: bytes } : {} };
  } finally {
    try {
      fs2.rmSync(dir, { recursive: true, force: true });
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

// design-to-code/kill-tree.ts
var taskkillCapped = (capMs) => (args) => spawnSync2("taskkill", args, { stdio: "ignore", windowsHide: true, timeout: capMs });
var KILL_HOST = {
  platform: process.platform,
  taskkill: taskkillCapped(1e4),
  kill: (pid, s) => {
    process.kill(pid, s);
  }
};
var PROC_HOST = {
  ...KILL_HOST,
  self: process.pid,
  readdir: (dir) => fs3.readdirSync(dir),
  readFile: (file) => fs3.readFileSync(file, "utf8"),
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

// design-to-code/probe-session.ts
var CUT_SETTLE_MS = 5e3;
var CLOSE_STEP_CAP_MS = 5e3;
var KILL_STEP_CAP_MS = 3e3;
var WRITE_MARGIN_MS = 2e3;
var TEARDOWN_RESERVE_MS = CUT_SETTLE_MS + 2 * CLOSE_STEP_CAP_MS + KILL_STEP_CAP_MS + WRITE_MARGIN_MS;
function contextOptions(viewport, dsf = 1, emulate = {}) {
  return {
    viewport: { width: viewport.w, height: viewport.h },
    deviceScaleFactor: dsf,
    reducedMotion: "reduce",
    ...emulate.colorScheme === "dark" ? { colorScheme: "dark" } : {},
    ...emulate.mobile ? { isMobile: true, hasTouch: true } : {}
  };
}
var KILL_GRACE_MS = 1e3;
var KILL_CMD_CAP_MS = KILL_STEP_CAP_MS - KILL_GRACE_MS;
var PROBE_HOST = { ...PROC_HOST, taskkill: taskkillCapped(KILL_CMD_CAP_MS) };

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
var BOX_RULES = ["leaf", "inline"];
var ASSET_IDENTITY = "asset identity";
var CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
var field = (key, label, tol, extra2 = {}) => ({ spec: key, label, measured: key, census: key, parse: tol !== null && !extra2.parse ? "px" : "norm", compare: "field", tol, ...extra2 });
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
var ARROW = "arrow";
var HANDLE = "resize handle";
var WORDS = "words";
var ALIGNED = "aligned";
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
function pngSize(b) {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(SIGNATURE) || buf.readUInt32BE(8) < 13 || buf.toString("latin1", 12, 16) !== "IHDR") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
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

// design-to-code/picture-alpha.ts
var OPAQUE = 250;
function pngAlpha(b) {
  if (b.length < 26 || b[25] === 4 || b[25] === 6) return true;
  for (let o = 8; o + 12 <= b.length; o += 12 + b.readUInt32BE(o)) {
    const type = b.toString("latin1", o + 4, o + 8);
    if (type === "tRNS") return true;
    if (type === "IDAT") return false;
  }
  return true;
}
function gifAlpha(b) {
  if (b.length < 13) return true;
  const table = (flags) => flags & 128 ? 3 * 2 ** ((flags & 7) + 1) : 0;
  let o = 13 + table(b[10] ?? 0);
  while (o + 9 < b.length) {
    if (b[o] === 44) return b.readUInt16LE(o + 1) !== 0 || b.readUInt16LE(o + 3) !== 0 || b.readUInt16LE(o + 5) < b.readUInt16LE(6) || b.readUInt16LE(o + 7) < b.readUInt16LE(8);
    if (b[o] !== 33) return true;
    if (b[o + 1] === 249 && ((b[o + 3] ?? 0) & 1) === 1) return true;
    for (o += 2; (b[o] ?? 0) > 0; o += (b[o] ?? 0) + 1) ;
    o++;
  }
  return true;
}
function seeThrough(k, mode, box, corners) {
  const sx = box.w / k.w, sy = box.h / k.h, scale = mode === "fill" ? Math.max(sx, sy) : Math.min(sx, sy);
  if (mode === "fit" && (box.w - k.w * scale > 1 || box.h - k.h * scale > 1)) return "yes";
  if (k.ext === "jpg" || !(k.ext === "png" ? pngAlpha(k.bytes) : gifAlpha(k.bytes))) return null;
  if (k.ext === "gif") return "unread";
  let img;
  try {
    img = decodePng(k.bytes);
  } catch {
    return "unread";
  }
  if (k.bytes[25] !== 6) return "unread";
  const [left, top] = [(box.w - k.w * scale) / 2, (box.h - k.h * scale) / 2], most = Math.min(box.w, box.h) / 2;
  const shows = (x, y) => {
    if (x < 1 || y < 1 || x > box.w - 1 || y > box.h - 1) return false;
    const r = Math.min(most, corners[y < box.h / 2 ? x < box.w / 2 ? 0 : 1 : x < box.w / 2 ? 3 : 2] ?? 0), cx = Math.min(x, box.w - x), cy = Math.min(y, box.h - y);
    return !(cx < r && cy < r && Math.hypot(r - cx, r - cy) > r - 1);
  };
  for (let i = 0; i < k.w * k.h; i++) {
    if ((img.data[i * 4 + 3] ?? 255) >= OPAQUE) continue;
    if (mode === "tile" || shows(left + (i % k.w + 0.5) * scale, top + (Math.floor(i / k.w) + 0.5) * scale)) return "yes";
  }
  return null;
}

// design-to-code/capture-button.ts
var W = 40;
var H = 24;
var SCALE = 8;
var half = (px) => Math.round(px / SCALE * 2) / 2;
function lookOf(img, twin = img) {
  const at2 = (x, y) => [...img.data.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
  const same = (a2, b2) => a2.every((v, i) => Math.abs(v - (b2[i] ?? 0)) <= 2);
  const midX = Math.floor(img.w / 2), midY = Math.floor(img.h / 2), fill = at2(midX, midY), edge = at2(0, midY);
  const runs = [
    { n: midY, px: (i) => at2(midX, i) },
    { n: midX, px: (i) => at2(img.w - 1 - i, midY) },
    { n: midY, px: (i) => at2(midX, img.h - 1 - i) },
    { n: midX, px: (i) => at2(i, midY) }
  ].map(({ n, px }) => {
    let i = 0;
    while (i < n && !same(px(i), fill)) i++;
    return i < n && same(px(0), edge) ? i : null;
  });
  const [run] = runs;
  if (run === void 0 || run === null || edge[3] === 0 || runs.some((r3) => r3 === null || Math.abs(r3 - run) > 1)) return null;
  const side = Math.min(Math.floor(twin.w / 2), Math.floor(twin.h / 2));
  let out = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) out += 1 - (twin.data[(y * twin.w + x) * 4 + 3] ?? 0) / 255;
  const [r = 0, g = 0, b = 0, a = 0] = edge;
  return { width: half(run), color: `rgba(${r}, ${g}, ${b}, ${Math.round(a / 255 * 1e3) / 1e3})`, radius: half(Math.sqrt(out / (1 - Math.PI / 4))) };
}
var CONTROLS = {
  button: { tag: "button", open: "<button", close: "</button>" },
  field: { tag: "input", open: "<input", close: "" },
  search: { tag: "input", open: '<input type="search"', close: "" },
  textarea: { tag: "textarea", open: "<textarea", close: "</textarea>" },
  select: { tag: "select", open: "<select", close: "</select>" },
  list: { tag: "select", open: '<select size="2"', close: "</select>" }
};
async function drawnLooks(browser, keys, timeout) {
  const context = await browser.newContext(contextOptions({ w: 200, h: 100 }, SCALE));
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    const looks = /* @__PURE__ */ new Map();
    const shoot = async () => decodePng(await page.screenshot({ clip: { x: 8, y: 8, width: W, height: H }, omitBackground: true, animations: "disabled" }));
    const place2 = `position:absolute;left:8px;top:8px;box-sizing:border-box;margin:0;width:${W}px;height:${H}px`;
    for (const [kind, c] of Object.entries(CONTROLS)) {
      if (!keys.some((k) => k.startsWith(kind + "|"))) continue;
      for (const scheme of ["light", "dark"]) {
        let twin;
        for (const state of ["", "disabled"]) {
          await page.setContent(`<!doctype html>${c.open} ${state} style="color-scheme:${scheme};resize:none;${place2}">${c.close}`);
          const colors = await page.evaluate(lookKey, c.tag), key = `${kind}|${colors}`;
          const img = await shoot();
          twin ??= img;
          const look = lookOf(img, twin);
          if (look && colors !== null && !looks.has(key)) looks.set(key, look);
        }
      }
    }
    for (const key of [...new Set(keys)].filter((k) => k.startsWith("shade|")).slice(0, 40)) {
      const [, style = "", color = "", on = "1111"] = key.split("|");
      if (!/^[a-z]+$/.test(style) || !/^[a-z0-9(),.%/ -]+$/i.test(color)) continue;
      await page.setContent(`<!doctype html><div style="${place2};border:8px ${style} ${color}"></div>`);
      const mean = shadeOf2(await shoot(), on);
      if (mean) looks.set(key, { color: mean });
    }
    return looks;
  } finally {
    await context.close();
  }
}
function shadeOf2(img, on = "1111") {
  const midX = Math.floor(img.w / 2), midY = Math.floor(img.h / 2), sum = [0, 0, 0, 0];
  for (const d of [2 * SCALE, 6 * SCALE]) for (const [x, y] of [[midX, d], [img.w - 1 - d, midY], [midX, img.h - 1 - d], [d, midY]].filter((_, i) => on[i] === "1")) for (let c = 0; c < 4; c++) sum[c] = (sum[c] ?? 0) + (img.data[(y * img.w + x) * 4 + c] ?? 0) / (2 * on.replace(/0/g, "").length);
  const [r = 0, g = 0, b = 0, a = 0] = sum;
  return a < 1 ? null : `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round(a / 255 * 1e3) / 1e3})`;
}

// design-to-code/capture-control.ts
var SCALE2 = 4;
var MAX_ARROW = 24;
function arrowIn(black, white, inner, max) {
  if (black.w !== white.w || black.h !== white.h) return null;
  const at2 = (x, y) => {
    const i = (y * black.w + x) * 4;
    return Math.max(0, (white.data[i] ?? 0) - (black.data[i] ?? 0));
  };
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = Math.max(0, inner.y0); y < Math.min(black.h, inner.y1); y++) for (let x = Math.max(0, inner.x0); x < Math.min(black.w, inner.x1); x++) {
    if (at2(x, y) <= 4) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (x1 < 0 || w > max || h > max) return null;
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[y * w + x] = at2(x0 + x, y0 + y);
  return { alpha, x: x0, y: y0, w, h };
}
function handleIn(black, white, inner, max) {
  if (black.w !== white.w || black.h !== white.h) return null;
  const none = { w: black.w, h: black.h, data: new Uint8Array(black.data.length) }, over = { ...none, data: new Uint8Array(black.data.length) };
  for (let i = 0; i < black.data.length; i += 4) over.data[i] = 255 - Math.max(0, (white.data[i] ?? 0) - (black.data[i] ?? 0));
  const a = arrowIn(none, over, inner, max);
  if (!a) return null;
  const rgba = new Uint8Array(a.w * a.h * 4);
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const from = ((a.y + y) * black.w + a.x + x) * 4, to = (y * a.w + x) * 4, alpha = a.alpha[y * a.w + x] ?? 0;
    for (let c = 0; c < 3; c++) rgba[to + c] = alpha ? Math.min(255, Math.round((black.data[from + c] ?? 0) * 255 / alpha)) : 0;
    rgba[to + 3] = alpha;
  }
  return { ...a, rgba };
}
function arrowPng(a, color) {
  if (a.rgba) return encodePng({ w: a.w, h: a.h, data: a.rgba }, true);
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
  if (!m) return null;
  const rgb = [m[1], m[2], m[3]].map((v) => Math.round(Number(v))), opacity = m[4] === void 0 ? 1 : Number(m[4]);
  const data = new Uint8Array(a.w * a.h * 4);
  a.alpha.forEach((v, i) => data.set([...rgb, Math.round(v * opacity)], i * 4));
  return encodePng({ w: a.w, h: a.h, data }, true);
}
async function readArrow(context, page, { path: path8, handle }, bounded) {
  const cdp = await bounded(context.newCDPSession(page));
  try {
    await bounded(page.evaluate(showAlone, { path: path8, alone: true }));
    const shots = [];
    let box = null, clip = { x: 0, y: 0, width: 0, height: 0 };
    for (const color of ["rgb(0, 0, 0)", "rgb(255, 255, 255)"]) {
      box = await bounded(page.evaluate(paintArrow, { path: path8, color, handle }));
      if (!box || box.w < 1 || box.h < 1) return null;
      clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.x + box.w) - Math.floor(box.x), height: Math.ceil(box.y + box.h) - Math.floor(box.y) };
      if (handle) {
        const most = Math.ceil(MAX_ARROW * box.zoom) + 8, right = clip.x + clip.width, low = clip.y + clip.height, w = Math.min(clip.width, most), h = Math.min(clip.height, most);
        clip = { x: box.rtl ? clip.x : right - w, y: low - h, width: w, height: h };
      }
      if (clip.width * SCALE2 > 4096 || clip.height * SCALE2 > 4096) return null;
      const { data } = await bounded(cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clip, scale: SCALE2 } }));
      shots.push(decodePng(Buffer.from(data, "base64")));
    }
    const [black, white] = shots;
    if (!box || !black || !white) return null;
    const [t = 0, r = 0, b = 0, l = 0] = box.borders, dx = box.x - clip.x, dy = box.y - clip.y;
    const inner = { x0: Math.ceil((dx + l) * SCALE2), y0: Math.ceil((dy + t) * SCALE2), x1: Math.floor((dx + box.w - r) * SCALE2), y1: Math.floor((dy + box.h - b) * SCALE2) };
    const a = (handle ? handleIn : arrowIn)(black, white, inner, MAX_ARROW * SCALE2 * box.zoom);
    return a && { of: { w: box.w, h: box.h }, ...box.cut ? { cut: true } : {}, alpha: a.alpha, ..."rgba" in a ? { rgba: a.rgba } : {}, w: a.w, h: a.h, x: a.x / SCALE2 - dx, y: a.y / SCALE2 - dy };
  } finally {
    await bounded(page.evaluate(paintArrow, { path: path8, color: null })).catch(() => void 0);
    await bounded(page.evaluate(showAlone, { path: path8, alone: false })).catch(() => void 0);
    await cdp.detach().catch(() => void 0);
  }
}
var arrowSize = (a) => ({ w: a.w / SCALE2, h: a.h / SCALE2 });

// bridge/src/name-match.ts
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  let last = b.length;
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
    last = left;
  }
  return last;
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
function quoteList(names) {
  return names.map((n) => "'" + n + "'").join(", ");
}

// bridge/src/component-spec.ts
var PROP_REF_TYPES = {
  characters: "TEXT",
  visible: "BOOLEAN",
  mainComponent: "INSTANCE_SWAP"
};
var PROP_REF_FIELDS = ["characters", "visible", "mainComponent"];
var RESERVED_KEY_PREFIX = "dtwin/";
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var at = (path8, name) => path8 + "[" + JSON.stringify(name) + "]";
function componentRootOf(spec) {
  if (!isObj2(spec) || spec.type !== "COMPONENT" && spec.type !== "COMPONENT_SET") return null;
  return { type: spec.type, name: typeof spec.name === "string" ? spec.name : "" };
}
function propDefsOf(spec) {
  const p = spec.props;
  if (!isObj2(p)) return [];
  const out = [];
  for (const k of Object.keys(p)) {
    const d = p[k];
    if (!isObj2(d) || d.type !== "TEXT" && d.type !== "BOOLEAN" && d.type !== "INSTANCE_SWAP") continue;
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
function propDefsProblems(v, path8, columns) {
  const out = [];
  if (!isObj2(v)) return [path8 + ": on a component, `props` declares its properties \u2014 an object of property name \u2192 {type, default}"];
  for (const name of Object.keys(v)) {
    const d = v[name];
    if (d === void 0) continue;
    const p = at(path8, name);
    if (!name.trim()) {
      out.push(path8 + ": has an empty property name");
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
    if (!isObj2(d)) {
      out.push(p + ": must be a definition {type, default} (TEXT, BOOLEAN or INSTANCE_SWAP)");
      continue;
    }
    for (const k of Object.keys(d)) {
      if (d[k] === void 0 || DEF_FIELDS.indexOf(k) >= 0) continue;
      const near2 = nearestNames(k, DEF_FIELDS);
      out.push(p + "." + k + ": not a field of a property definition" + (near2.length ? "; closest: " + quoteList(near2) : "") + " (it takes type, default, preferredValues)");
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
  if (!isObj2(v)) return "must be an object {characters?, visible?, mainComponent?} of the property each field follows";
  const fields = PROP_REF_FIELDS;
  for (const k of Object.keys(v)) {
    const x = v[k];
    if (x === void 0) continue;
    if (fields.indexOf(k) < 0) {
      const near2 = nearestNames(k, fields);
      return "." + k + ": not a field a property drives" + (near2.length ? "; closest: " + quoteList(near2) : "") + " (characters, visible, mainComponent)";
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

// bridge/src/tree-expand.ts
var isObj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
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
  if (!isObj3(v)) return v;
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
  if (!isObj3(v)) return false;
  for (const k of REPEAT_FIELDS) if (v[k] !== void 0) return true;
  return Array.isArray(v.children) && v.children.some((c) => repeats(c, depth + 1));
}
function layersOf(n, out) {
  if (!isObj3(n)) return out;
  out.push(n);
  if (Array.isArray(n.children)) for (const c of n.children) layersOf(c, out);
  return out;
}
var propValue = (v) => typeof v === "string" || typeof v === "boolean";
function expandTree(spec, maxNodes) {
  const labels = /* @__PURE__ */ new Map();
  const problems = [];
  const warnings = [];
  if (!isObj3(spec) || !repeats(spec, 0)) return { tree: spec, problems, warnings, labels };
  const say = (m) => {
    problems.push(m);
  };
  const fragments = {};
  const defs = spec.fragments;
  if (defs !== void 0) {
    if (!isObj3(defs)) say("tree.fragments: must be an object of fragment name \u2192 node spec");
    else for (const name of Object.keys(defs)) {
      const f = defs[name];
      const at2 = "tree.fragments[" + JSON.stringify(name) + "]";
      if (!name.trim()) say("tree.fragments: a fragment name must be a non-empty string");
      else if (!isObj3(f)) say(at2 + ": must be a node spec");
      else if (f.key !== void 0) say(at2 + ".key: a key names a whole result, so only the spec's root carries it");
      else put(fragments, name, f);
    }
  }
  const used = /* @__PURE__ */ new Set();
  let count2 = 0;
  let tooMany = false;
  let bytes = 0;
  let tooBig = false;
  const sizes = /* @__PURE__ */ new Map();
  const sizeOf = (v) => {
    let got = sizes.get(v);
    if (!got) {
      got = { nodes: layersOf(v, []).length, bytes: jsonBytes(v) };
      sizes.set(v, got);
    }
    return got;
  };
  const affords = (v) => {
    const z = sizeOf(v);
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
  const applyEdits = (layers, edits, path8, of, inWhat) => {
    if (!isObj3(edits)) {
      say(path8 + ": must be an object of a layer name " + inWhat + " \u2192 the fields it changes");
      return;
    }
    for (const layer of Object.keys(edits)) {
      const fields = edits[layer];
      const at2 = path8 + "[" + JSON.stringify(layer) + "]";
      if (!isObj3(fields)) {
        say(at2 + ": must be an object of the fields to change");
        continue;
      }
      const hits = layers.filter((l) => l.name === layer);
      if (hits.length !== 1) {
        const names = layers.map((l) => l.name).filter((x) => typeof x === "string");
        say(at2 + ": " + (hits.length ? "matches " + hits.length + " layers of " + of + "; give them different names" : "no layer of " + of + " has that name" + (nearestNames(layer, names).length ? "; closest: " + quoteList(nearestNames(layer, names)) : "")));
        continue;
      }
      const target = hits[0];
      if (!target) continue;
      for (const k of Object.keys(fields)) {
        if (NOT_EDITED.indexOf(k) >= 0) {
          say(at2 + "." + k + ": an edit changes a layer's fields; `" + k + "` cannot be edited");
          continue;
        }
        const v = fields[k];
        if (v === null) delete target[k];
        else if (v !== void 0) put(target, k, copy(v));
      }
    }
  };
  const expand = (n, path8, stack, isRoot) => {
    if (tooMany || tooBig) return [];
    if (!isObj3(n)) return [n];
    if (!isRoot && n.fragments !== void 0) say(path8 + ".fragments: fragments are defined once, on the spec's root");
    if (isRoot && n.type === "COMPONENT_SET") return variants(n, path8, stack);
    if (isRoot && n.type === "COMPONENT" && (n.variant !== void 0 || n.rows !== void 0 || n.columns !== void 0)) {
      say(path8 + ': a variant table (`variant`, `columns`, `rows`) makes a COMPONENT_SET; give the root `type: "COMPONENT_SET"`, or leave the table out for one component');
      return [];
    }
    if (n.variant !== void 0) say(path8 + ".variant: the base of a variant table, which only a COMPONENT_SET root has");
    if (n.use !== void 0) return place2(n, path8, stack, isRoot);
    if (n.rows !== void 0) return spread(n, path8);
    if (n.columns !== void 0) say(path8 + ".columns: names the values of each row in `rows`, which this node does not have");
    if (++count2 > maxNodes) {
      tooMany = true;
      return [];
    }
    const out = {};
    for (const k of Object.keys(n)) if (k !== "fragments" && k !== "children") put(out, k, copy(n[k]));
    if (Array.isArray(n.children)) {
      const kids = [];
      n.children.forEach((c, i) => {
        for (const x of expand(c, path8 + ".children[" + i + "]", stack, false)) kids.push(x);
      });
      out.children = kids;
    } else if (n.children !== void 0) out.children = copy(n.children);
    labels.set(out, path8);
    return [out];
  };
  const place2 = (n, path8, stack, isRoot) => {
    const name = n.use;
    if (typeof name !== "string" || !name.trim()) {
      say(path8 + ".use: must be a fragment's name");
      return [];
    }
    if (!own(fragments, name)) {
      const near2 = nearestNames(name, Object.keys(fragments));
      say(path8 + ".use: no fragment '" + name + "'" + (near2.length ? "; closest: " + quoteList(near2) : "; define it under the root's `fragments`"));
      return [];
    }
    if (stack.indexOf(name) >= 0) {
      say(path8 + ".use: fragment '" + name + "' uses itself (" + stack.concat(name).map((s) => "'" + s + "'").join(" \u2192 ") + ")");
      return [];
    }
    used.add(name);
    if (n.children !== void 0) say(path8 + ".children: a fragment's layers come from the fragment; change one with `edits` (its layer name \u2192 fields)");
    if (n.rows !== void 0 || n.columns !== void 0) say(path8 + ": `rows` is on an instance (a node with `component`), not on a fragment");
    if (!affords(fragments[name])) return [];
    const body = copy(fragments[name]);
    if (!isObj3(body)) return [];
    if (n.edits !== void 0) applyEdits(layersOf(body, []), n.edits, path8 + ".edits", "fragment '" + name + "'", "in the fragment");
    for (const k of Object.keys(n)) {
      if (k === "use" || k === "edits" || k === "children" || k === "fragments" && isRoot) continue;
      if (n[k] !== void 0) put(body, k, copy(n[k]));
    }
    if (isRoot && (body.type === "COMPONENT" || body.type === "COMPONENT_SET")) {
      say(path8 + ": a component is written at the root itself (`type`, `name`, its fields), not placed from a fragment");
      return [];
    }
    return expand(body, path8 + " (fragment '" + name + "')", stack.concat(name), isRoot);
  };
  const variants = (n, path8, stack) => {
    const before = problems.length;
    const base = n.variant;
    const cols = n.columns;
    const rows = n.rows;
    if (n.children !== void 0) say(path8 + ".children: a component set's variants come from its table: `variant` (what every variant starts from), `columns` and one row of values per variant");
    if (n.use !== void 0) say(path8 + ".use: a component set is not a fragment");
    if (!isObj3(base)) say(path8 + ".variant: must be the node spec every variant starts from (a component's own fields and its `children`)");
    else {
      if (base.type !== void 0 && base.type !== "COMPONENT") say(path8 + ".variant.type: every variant is a COMPONENT, so the field is not needed");
      if (base.name !== void 0) say(path8 + ".variant.name: a variant's name is its row's values (\"Size=md, State=default\"); leave `name` out");
      if (base.handle !== void 0) say(path8 + '.variant.handle: a handle names one variant, and every variant starts from the base; give it in that row\'s object (`["md", "default", {"handle": "primary"}]`)');
      for (const k of ["key", "props", "use", "rows", "columns", "fragments", "variant", "component"]) {
        const why = VARIANT_FIXED[k];
        if (base[k] !== void 0 && why !== void 0) say(path8 + ".variant." + k + ": not on a variant \u2014 " + why);
      }
    }
    if (!Array.isArray(cols) || !cols.length || !cols.every((c) => typeof c === "string" && c.trim().length > 0)) say(path8 + '.columns: must be a non-empty list of the variant properties, e.g. ["Size", "State"]');
    else {
      if (new Set(cols).size !== cols.length) say(path8 + ".columns: names a property twice");
      const padded = cols.findIndex((c) => String(c).trim() !== c);
      if (padded >= 0) say(path8 + ".columns[" + padded + "]: a variant property's name cannot start or end with a space");
      const proto = cols.indexOf("__proto__");
      if (proto >= 0) say(path8 + ".columns[" + proto + "]: " + PROTO_NAME);
      const odd = cols.findIndex((c) => /[=,]/.test(String(c)));
      if (odd >= 0) say(path8 + ".columns[" + odd + `]: a variant property's name cannot hold '=' or ',' (Figma writes a variant's name as "Size=md, State=default")`);
    }
    if (!Array.isArray(rows) || !rows.length) say(path8 + ".rows: must be a non-empty list of rows, each its variant's values in column order (and, last, an optional object of the fields that variant changes)");
    if (problems.length !== before || !isObj3(base) || !Array.isArray(cols) || !Array.isArray(rows)) return [];
    const names = cols.map(String);
    const seen = /* @__PURE__ */ new Map();
    const kids = [];
    const table = rows;
    table.forEach((row, i) => {
      const r = path8 + ".rows[" + i + "]";
      const shape = "a list of " + names.length + " value" + (names.length === 1 ? "" : "s") + ", one per column (" + quoteList(names) + "), then optionally an object of the fields this variant changes";
      if (!Array.isArray(row)) {
        say(r + ": must be " + shape);
        return;
      }
      const cells = row;
      const last = cells[names.length];
      const over = cells.length === names.length + 1 && isObj3(last) ? last : null;
      if (cells.length !== names.length && !over) {
        say(r + ": must be " + shape);
        return;
      }
      const values = cells.slice(0, names.length);
      const bad = values.findIndex((v2) => typeof v2 !== "string" || !v2.trim() || v2.trim() !== v2 || /[=,]/.test(v2));
      if (bad >= 0) {
        const v2 = values[bad];
        say(r + "[" + bad + "]: " + (typeof v2 !== "string" ? "must be a string (the variant's value of '" + String(names[bad]) + "')" : !v2.trim() ? "must be a non-empty value" : v2.trim() !== v2 ? "cannot start or end with a space (Figma trims a variant's values)" : `cannot hold '=' or ',' (Figma writes a variant's name as "Size=md, State=default")`));
        return;
      }
      const name = names.map((c, j) => c + "=" + String(values[j])).join(", ");
      const dup = seen.get(name);
      if (dup !== void 0) {
        say(r + ": " + name + " is rows[" + dup + "]'s combination too; each variant needs its own");
        return;
      }
      seen.set(name, i);
      if (!affords(base)) return;
      const v = copy(base);
      if (!isObj3(v)) return;
      put(v, "type", "COMPONENT");
      put(v, "name", name);
      if (over) {
        for (const k of Object.keys(over)) {
          const x = over[k];
          if (k === "edits" || x === void 0) continue;
          const why = own(VARIANT_FIXED, k) ? VARIANT_FIXED[k] : void 0;
          if (why !== void 0) {
            say(r + "." + k + ": a row cannot change it \u2014 " + why);
            continue;
          }
          if (x === null) delete v[k];
          else put(v, k, copy(x));
        }
        if (over.edits !== void 0) applyEdits(layersOf(v, []).slice(1), over.edits, r + ".edits", "the base `variant`", "in the base `variant`");
      }
      for (const x of expand(v, r + " (variant '" + name + "')", stack, false)) kids.push(x);
    });
    if (++count2 > maxNodes) {
      tooMany = true;
      return [];
    }
    const out = {};
    for (const k of Object.keys(n)) if (k !== "variant" && k !== "rows" && k !== "columns" && k !== "children" && k !== "fragments") put(out, k, copy(n[k]));
    out.children = kids;
    labels.set(out, path8);
    return [out];
  };
  const spread = (n, path8) => {
    const at2 = path8 + ".rows";
    if (n.component === void 0 || n.type !== void 0 && n.type !== "INSTANCE") {
      say(at2 + ": a row table is on an instance (a node with `component`); repeat other parts with a fragment (`use`)");
      return [];
    }
    if (n.handle !== void 0) say(path8 + ".handle: a handle names one node, and a row table makes several; leave it out");
    if (n.children !== void 0) say(path8 + ".children: an instance's layers come from its component");
    const cols = n.columns;
    if (cols !== void 0 && (!Array.isArray(cols) || !cols.length || !cols.every((c) => typeof c === "string" && c.trim().length > 0))) {
      say(path8 + ".columns: must be a non-empty list of property names");
      return [];
    }
    if (Array.isArray(cols) && new Set(cols).size !== cols.length) {
      say(path8 + ".columns: names a property twice");
      return [];
    }
    const rows = n.rows;
    if (!Array.isArray(rows) || !rows.length) {
      say(at2 + ": must be a non-empty list of rows" + (Array.isArray(cols) ? " (each a list of values, one per column)" : " (each an object of property name \u2192 value)"));
      return [];
    }
    if (n.props !== void 0 && !isObj3(n.props)) {
      say(path8 + ".props: must be an object of property name \u2192 value (the values every row shares)");
      return [];
    }
    const base = isObj3(n.props) ? n.props : {};
    const out = [];
    rows.forEach((row, i) => {
      const r = at2 + "[" + i + "]";
      let props = null;
      if (Array.isArray(cols)) {
        if (!Array.isArray(row) || row.length !== cols.length) {
          say(r + ": must be a list of " + cols.length + " value" + (cols.length === 1 ? "" : "s") + ", one per column (" + quoteList(cols.map(String)) + ")");
          return;
        }
        const bad = row.findIndex((v) => !propValue(v));
        if (bad >= 0) {
          say(r + "[" + bad + "]: must be a string (a variant's value, a text) or a boolean");
          return;
        }
        props = {};
        for (const [j, c] of cols.entries()) put(props, String(c), row[j]);
      } else {
        if (!isObj3(row)) {
          say(r + ": must be an object of property name \u2192 value (or give `columns` and a list of values)");
          return;
        }
        const bad = Object.keys(row).find((k) => !propValue(row[k]) || !k.trim());
        if (bad !== void 0) {
          say(r + (bad.trim() ? "." + bad + ": must be a string (a variant's value, a text) or a boolean" : ": has an empty property name"));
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
      for (const src of [base, props]) for (const k of Object.keys(src)) put(merged, k, copy(src[k]));
      inst.props = merged;
      labels.set(inst, r);
      out.push(inst);
    });
    return out;
  };
  const [root] = expand(spec, "tree", [], true);
  if (tooMany) say("tree: more than " + maxNodes + " nodes once its fragments and rows are expanded \u2014 send a large screen as several trees");
  else if (tooBig) say("tree: more than " + MAX_EXPANDED_BYTES + " bytes once its fragments are placed (each place copies the fragment whole) \u2014 make the repeated part smaller, or send the screen as several trees");
  for (const name of Object.keys(fragments)) if (!used.has(name)) warnings.push("tree.fragments[" + JSON.stringify(name) + "]: no node uses it, so it is not built");
  return { tree: root === void 0 ? {} : root, problems, warnings, labels };
}

// bridge/src/image-spec.ts
var IMAGE_HASH = /^[0-9a-f]{40}$/;
var IMAGE_ID = /^[0-9a-f]{64}$/;
var IMAGE_BYTES_REASON = "an image is a path on disk (`file`, read by the server) or the hash of an image already in the file (`hash`); its bytes never go in a spec";
var IMAGE_BYTES_KEYS = ["data", "bytes", "base64", "src", "url"];
var isObj4 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isInlineOrUrl = (v) => /^\s*data:/i.test(v) || /^\s*[a-z][a-z0-9+.-]*:\/\//i.test(v);
var MAX_IMAGE_PATH = 1024;
var isBareBase64 = (v) => {
  const s = v.trim();
  return /^(iVBORw0KGgo|\/9j\/|R0lGOD)/.test(s) || s.length >= 64 && s.indexOf(".") < 0 && /^[A-Za-z0-9+/\s]+={0,2}$/.test(s);
};
var isImagePaint = (v) => isObj4(v) && v.type === "image";
var PAINT_LISTS = ["fills", "paints"];
function mapImagePaints(v, at2, fn) {
  const map = (x, p) => {
    if (Array.isArray(x)) {
      let copy3 = null;
      for (let i = 0; i < x.length; i++) {
        const y = map(x[i], p + "[" + i + "]");
        if (y !== x[i]) {
          if (!copy3) copy3 = x.slice();
          copy3[i] = y;
        }
      }
      return copy3 || x;
    }
    if (!isObj4(x)) return x;
    let copy2 = null;
    for (const k of Object.keys(x)) {
      const val = x[k];
      const kp = p + "." + k;
      let next = val;
      if (PAINT_LISTS.indexOf(k) >= 0 && Array.isArray(val)) {
        let list = null;
        for (let i = 0; i < val.length; i++) {
          const paint2 = val[i];
          const r = isImagePaint(paint2) ? fn(paint2, kp + "[" + i + "]") : null;
          if (r !== null) {
            if (!list) list = val.slice();
            list[i] = r;
          }
        }
        next = list || val;
      } else next = map(val, kp);
      if (next !== val) {
        if (!copy2) copy2 = { ...x };
        copy2[k] = next;
      }
    }
    return copy2 || x;
  };
  return map(v, at2);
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

// bridge/src/svg-expand.ts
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
      const last = t.charAt(t.length - 1);
      if (/^url/i.test(t) ? last !== ")" : t.length < 2 || last !== t.charAt(0)) formed = false;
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
  const own2 = (compound.slice(compound.lastIndexOf("|") + 1).split(":")[0] || "").replace(/^\*/, "");
  const names = own2.match(/[.#][^.#]+/g) || [];
  const tag = /^[^.#]+/.exec(own2);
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
  const kids = els.map(() => []);
  const holders = els.map(holder);
  const hrefs = els.map(() => /* @__PURE__ */ new Set());
  const ids = /* @__PURE__ */ new Map();
  let marked = false;
  let sheetVertices = 0;
  const keys = /* @__PURE__ */ new Map();
  const readSheet = ({ css, plain }) => {
    const top = holders.length;
    holders.push(holder());
    const open = [];
    const made = [[top, "*"]];
    const unsure = /* @__PURE__ */ new Set([top]);
    const formed = readCss(css, false, {
      open: (prelude, sure) => {
        if (!sure || open.length) unsure.add(holders.length);
        if (open.length) unsure.add(open[open.length - 1] || 0);
        if (/^\s*@(?!media|supports|font-face|(?:-webkit-)?keyframes)/i.test(prelude)) plain = false;
        open.push(holders.length);
        made.push([holders.length, prelude]);
        holders.push(holder());
      },
      close: () => {
        open.pop();
      },
      decl: (prop, value, sure) => {
        const h = holders[open.length ? open[open.length - 1] || 0 : top];
        if (h) declare(h, prop, value, sure);
        if (prop === "d") sheetVertices = Math.max(sheetVertices, vertices(prop, value));
      }
    });
    for (const [b, prelude] of made) {
      const h = holders[b];
      if (!h) continue;
      const set = plain && formed && !unsure.has(b) ? h.set : 0;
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
    const up = kids[e.parent];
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
      const first = k.names[0] || "*";
      const list = rulesBy.get(first) || [];
      list.push({ node: keyBase + keyBlocks.length * STRIDE, pass: k.pass, set: odd ? 0 : k.set, names: k.names, above: k.above });
      rulesBy.set(first, list);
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
      const under = /* @__PURE__ */ new Map();
      let left = MAX_ANCESTOR_TESTS;
      let guessed = false;
      const hasAbove = (i, compound) => {
        const k = compound.join(" ");
        let has = under.get(k);
        if (!has) {
          left -= n * compound.length;
          if (left < 0) {
            guessed = true;
            return true;
          }
          has = new Uint8Array(n);
          for (let j = 1; j < n; j++) {
            const p = (els[j] || { parent: 0 }).parent;
            const names = namesOf[p];
            if (has[p] || names && compound.every((x) => names.has(x))) has[j] = 1;
          }
          under.set(k, has);
        }
        return has[i] === 1;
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
        const at2 = idAt.get(r.id);
        if (at2 !== void 0) out.add(at2 + 1);
      }
    }
    return Array.from(out);
  };
  const linkNodes = (i) => {
    const out = [];
    (hrefs[i] || /* @__PURE__ */ new Set()).forEach((id) => {
      const at2 = idAt.get(id);
      if (at2 !== void 0) out.push(at2);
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
    const out = (kids[i] || []).map((k) => k * STRIDE).concat(linkNodes(i), node + CLIP, node + MASK, node + OWN);
    if (painted(i)) for (let s = FILL; s <= OTHER; s++) out.push(node + s);
    return out;
  };
  const finish = (node, deps) => {
    const at2 = (x) => cost[x] || 0;
    let c = 0, d = 0;
    if (node >= idBase) for (const x of deps) {
      c = Math.max(c, at2(x));
      d = Math.max(d, drawn[x] || 0);
    }
    else if (node >= n * STRIDE || node % STRIDE) {
      const block = node >= n * STRIDE && node < keyBase;
      const own2 = block ? deps.length : node < n * STRIDE ? refNodes(holders[(node - node % STRIDE) / STRIDE], node % STRIDE).length : 0;
      let most = 0;
      deps.forEach((x, k) => {
        if (k < own2 || adds(node % STRIDE)) c += at2(x);
        else most = Math.max(most, at2(x));
      });
      c = Math.max(c, most);
    } else {
      const i = node / STRIDE;
      let links = 0;
      for (const x of linkNodes(i)) {
        links += at2(x);
        if (locals[i] === "use") d += drawn[x] || 0;
      }
      d += 1;
      for (const k of kids[i] || []) {
        c += at2(k * STRIDE);
        if (!HIDDEN.has((els[k] || { name: "" }).name.split(":").pop() || "")) d += drawn[k * STRIDE] || 0;
      }
      c += at2(node + CLIP) + at2(node + MASK) + at2(node + OWN);
      if (!painted(i)) c += 1 + links;
      else {
        const paint2 = 1 + at2(node + FILL) + at2(node + STROKE) + at2(node + OTHER);
        const ends = at2(node + START) + at2(node + END), mid = at2(node + MID);
        c += locals[i] === "use" ? (1 + links) * (paint2 + ends + mid * mostVertices) : (1 + links + ends + mid * (vertexCount[i] || 1)) * paint2;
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
      finish(top.node, top.deps);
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

// bridge/src/svg-spec.ts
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
    const end = s.indexOf("?>", i + 5);
    if (end < 0) return bad("has an XML declaration that is never closed");
    i = end + 2;
  }
  const open = [];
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
    if (!open.length) {
      for (let k = 0; k < text.length; k++) if (!isSpace(text.charAt(k))) return bad(sawRoot ? "holds text after the root `</svg>`" : "does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
    } else if (style !== null) {
      const p = entityProblem(text);
      if (p !== null) return bad("holds " + p + " in a `<style>`");
      style += decodeEntities(text);
    }
    if (lt < 0) break;
    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      if (end < 0) return bad("has a comment that is never closed");
      if (style !== null) {
        const hidden = s.slice(lt + 4, end);
        const c = cssProblem(hidden) || linkProblem(hidden);
        if (c !== null) return bad("holds " + c + " in a comment inside `<style>` (remove the comment)");
      }
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", lt)) {
      if (!open.length) return bad("has a CDATA section outside the `<svg>` element");
      const end = s.indexOf("]]>", lt + 9);
      if (end < 0) return bad("has a CDATA section that is never closed");
      if (style !== null) style += s.slice(lt + 9, end);
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<?", lt)) return bad("holds a processing instruction (only a leading `<?xml \u2026?>` is taken)");
    if (s.startsWith("<!", lt)) return bad("holds a DOCTYPE or ENTITY declaration (refused: an entity can expand without end or name a file)");
    if (s.charAt(lt + 1) === "/") {
      const end = s.indexOf(">", lt + 2);
      if (end < 0) return bad("has a closing tag that is never closed");
      const name2 = s.slice(lt + 2, end).trim();
      const top = open.pop();
      parents.pop();
      if (top !== name2) return bad("has `</" + name2 + ">` where " + (top === void 0 ? "nothing is open" : "`<" + top + ">` is open") + " (it closes the wrong element)");
      if (style !== null) {
        const c = cssProblem(style) || linkProblem(style);
        if (c !== null) return bad("holds " + c);
        sheets.push({ css: style, plain: plainSheet(els[els.length - 1]) });
        style = null;
      }
      i = textFrom = end + 1;
      continue;
    }
    const nm = NAME.exec(s.slice(lt + 1, lt + 201));
    if (!nm) return bad("has a `<` that starts no tag (write it `&lt;`)");
    const name = nm[0];
    if (sawRoot && !open.length) return bad("holds content after the root `</svg>`");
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
      open.push(name);
      parents.push(els.length - 1);
      if (local === "style") style = "";
    }
    i = textFrom = j;
  }
  if (!sawRoot) return bad("does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
  if (open.length) return bad("has `<" + (open[open.length - 1] || "svg") + ">` that is never closed (it does not end with `</svg>`)");
  const expanded = expansionProblem(els, foreign ? sheets.map(({ css }) => ({ css, plain: false })) : sheets, MAX_SVG_ELEMENTS);
  if (expanded !== null) return bad(expanded);
  return { root };
}
function svgProblem(svg) {
  const r = parseSvg(svg);
  return "problem" in r ? r.problem : null;
}

// bridge/src/tree-spec.ts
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
var isObj5 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isNum2 = (v) => typeof v === "number" && Number.isFinite(v);
var str = (v) => typeof v === "string" ? null : "must be a string";
var num = (v) => isNum2(v) ? null : "must be a number";
var nonNeg = (v) => isNum2(v) && v >= 0 ? null : "must be a number \u2265 0";
var MIN_SIZE = 0.01;
var size = (v) => isNum2(v) && v >= MIN_SIZE ? null : "must be a number \u2265 " + MIN_SIZE;
var nonEmpty = (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be a non-empty string";
var count = (v) => isNum2(v) && Number.isInteger(v) && v >= 1 ? null : "must be a whole number \u2265 1";
var positive = (v) => isNum2(v) && v > 0 ? null : "must be a number > 0 (leave it out for no limit)";
var unit = (v) => isNum2(v) && v >= 0 && v <= 1 ? null : "must be a number from 0 to 1";
var trueOnly = (v) => v === true ? null : "must be true (omit it for false)";
var oneOf = (...vals) => (v) => typeof v === "string" && vals.includes(v) ? null : "must be one of " + vals.join(" | ");
var hex = (v) => parseHexColor(v) ? null : "is not " + HEX_COLOR_HINT;
var fourNums = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => isNum2(n) && n >= 0) ? null : "must be four numbers \u2265 0 [top, right, bottom, left]";
var firstOr = (list) => {
  for (const e of list) if (e !== null) return e;
  return null;
};
var objOf = (rules) => (v) => isObj5(v) ? firstOr(objectProblems(v, rules, "")) : "must be an object";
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
  if (!isObj5(v)) return "must be an object {unit, value}";
  const bad = objOf({ unit: oneOf(...units), value })(v);
  if (bad !== null) return bad;
  return v.unit === void 0 ? "is missing unit" : v.value === void 0 ? "is missing value" : null;
};
var FONT_RULES = {
  size: (v) => v === "mixed" ? "'mixed' cannot be written (one size per text node)" : isNum2(v) && v >= 1 ? null : "must be a number \u2265 1",
  family: nonEmpty,
  weight: nonEmpty,
  color: hex,
  align: oneOf("left", "center", "right", "justified"),
  valign: oneOf("center", "bottom"),
  lineHeight: (v) => {
    if (!isObj5(v) || v.unit !== "auto") return LENGTH(["px", "percent"], nonNeg)(v);
    const extra2 = Object.keys(v).filter((k) => k !== "unit" && v[k] !== void 0);
    return extra2.length ? "." + extra2[0] + ': not a field of an `auto` line height (it is `{unit:"auto"}` alone)' : null;
  },
  letterSpacing: LENGTH(["px", "percent"]),
  case: oneOf("upper", "lower", "title", "small_caps", "small_caps_forced"),
  decoration: oneOf("underline", "strikethrough"),
  // The read writes it on every text; it follows the style named in `weight`, so it is accepted and sets nothing.
  // No upper bound: Figma takes a `wght` axis past 1000 (seen live: 5000) and the read then writes that weight.
  weightValue: (v) => isNum2(v) && v > 0 ? null : "must be a number > 0 (it follows `weight`, and sets nothing)",
  variationSettings: (v) => {
    if (!isObj5(v)) return 'must be an object of axis tag \u2192 number, e.g. {"wght": 560}';
    for (const [k, x] of Object.entries(v)) if (!isNum2(x)) return "." + k + " must be a number";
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
  paragraphIndent: refuse("give it on the paragraph's runs (`runs[].paragraphIndent`)"),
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
var indent = (v) => isNum2(v) && Number.isInteger(v) && v >= 0 ? null : "must be a whole number \u2265 0 (the paragraph's nesting level)";
var LINK_NODE = refuse("a link to a layer cannot be written yet; give `href` (a URL)");
var runFills = (v) => typeof v === "string" ? ref(v) : Array.isArray(v) && v.length === 1 ? ref(v[0]) : "must be a colour variable's name, key or id (one: a run has one paint)";
var RUN_RULES = {
  text: (v) => typeof v === "string" && v.length > 0 ? null : "must be a non-empty string (the run's characters)",
  font: objOf(RUN_FONT_RULES),
  href,
  linkNode: LINK_NODE,
  list: listType,
  indent,
  textStyle: nonEmpty,
  // a reference (`ref`, defined below)
  fills: refuse("a run is painted with one solid here: give `font.color`, or bind `tokens.fills`; a gradient or image goes on the whole text's `fills`"),
  fillStyle: refuse("bind the run's colour to a variable instead: `tokens.fills`"),
  tokens: (v) => {
    if (!isObj5(v)) return "must be an object {fills: colour variable}";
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
  paragraphIndent: nonNeg,
  // The read writes it on a styled run: what differs from the style, which the run's own font says. Accepted, sets nothing.
  textStyleOverrides: (v) => Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the run's font, and sets nothing)"
};
var runsShape = (v) => {
  if (!Array.isArray(v) || !v.length) return "must be a non-empty list of runs ({text, font?, href?, list?, \u2026})";
  if (v.length > MAX_TEXT_RUNS) return "has more than " + MAX_TEXT_RUNS + " runs";
  for (const [i, r] of v.entries()) if (!isObj5(r)) return "[" + i + "] must be a run object {text, \u2026}";
  return null;
};
function runFieldProblems(runs, path8) {
  const out = [];
  runs.forEach((r, i) => {
    if (!isObj5(r)) return;
    const at2 = path8 + "[" + i + "]";
    out.push(...objectProblems(r, RUN_RULES, at2));
    if (r.text === void 0) out.push(at2 + " is missing text (the run's characters)");
  });
  return out;
}
function placeRuns(runs) {
  let at2 = 0;
  return runs.map((run, index) => {
    const start = at2;
    at2 += run.text.length;
    return { run, start, end: at2, index };
  });
}
function runParagraphs(runs) {
  const placed = placeRuns(runs);
  const text = runs.map((r) => r.text).join("");
  const out = [];
  let start = 0;
  for (; ; ) {
    const nl = text.indexOf("\n", start);
    const end = nl < 0 ? text.length : nl + 1;
    if (end > start) {
      const p = { start, end, runs: placed.filter((r) => r.start < end && r.end > start) };
      const first = p.runs[0];
      if (first && first.run.list !== void 0) p.list = first.run.list;
      if (first && first.run.indent !== void 0) p.indent = first.run.indent;
      if (first && first.run.paragraphIndent !== void 0) p.paragraphIndent = first.run.paragraphIndent;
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
  order: refuse("it is read-only (how a mixed stroke stacks)"),
  variableWidth: (v) => isObj5(v) && v.profile === "uniform" && Object.keys(v).every((k) => k === "profile") ? null : 'only the default {profile:"uniform"} can be written yet (a tapered or custom-width stroke cannot)',
  dash: NOT_YET,
  cap: NOT_YET,
  join: NOT_YET,
  miter: NOT_YET,
  complex: NOT_YET
};
var BOX_RULES2 = {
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
  type: (v) => v === "solid" || v === "image" || v === "gradient" ? null : typeof v === "string" ? "'" + v + "' cannot be written yet (solid, image and gradient can)" : 'must be "solid", "image" or "gradient"',
  color: hex,
  opacity: unit,
  tokens: (v) => {
    if (!isObj5(v)) return "must be an object {color: variable}";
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
  scale: (v) => isNum2(v) && v > 0 ? null : "must be a number > 0 (the tile's scale)",
  opacity: unit,
  // The read writes it (the image's own size): accepted, and it sets nothing.
  intrinsicSize: (v) => isObj5(v) ? objOf({ w: nonNeg, h: nonNeg })(v) : "must be an object {w, h} (it sets nothing)",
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
var NOT_A_GRADIENTS = "it is an image paint's; a gradient paint has `kind`, `stops`, `transform` and `opacity`";
var GRADIENT_FILL_RULES = {
  type: oneOf("gradient"),
  kind: (v) => isGradientKind(v) ? null : "must be one of " + GRADIENT_KINDS.join(" | "),
  stops: gradientStopsProblem,
  transform: gradientTransformProblem,
  opacity: unit,
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out"),
  color: refuse("a gradient's colours are its `stops`; a solid paint has `color`"),
  tokens: refuse("a gradient cannot be bound to a variable yet; a solid paint's colour can"),
  file: refuse(NOT_A_GRADIENTS),
  hash: refuse(NOT_A_GRADIENTS),
  image: refuse(NOT_A_GRADIENTS),
  scaleMode: refuse(NOT_A_GRADIENTS),
  scale: refuse(NOT_A_GRADIENTS)
};
var GRADIENT_NEEDS = [
  ["kind", GRADIENT_KINDS.join(" | ")],
  ["stops", "its colours in order: [{pos, color}, \u2026]"],
  ["transform", "Figma's gradient transform: [[1, 0, 0], [0, 1, 0]] runs left to right"]
];
function gradientFillProblem(p) {
  const bad = objectProblems(p, GRADIENT_FILL_RULES, "")[0];
  if (bad) return bad;
  for (const [k, what] of GRADIENT_NEEDS) if (p[k] === void 0) return "is missing `" + k + "` (" + what + ")";
  return null;
}
var fillsCheck = (v) => {
  if (!Array.isArray(v)) return 'must be a list of paints ({type:"solid", color}, {type:"image", file | hash} or {type:"gradient", kind, stops, transform})';
  for (const [i, p] of v.entries()) {
    if (!isObj5(p)) return "[" + i + "] must be a paint object";
    if (p.type === void 0 && (p.file !== void 0 || p.hash !== void 0)) return "[" + i + '] is missing type: "image"';
    if (p.type === void 0 && (p.stops !== void 0 || p.kind !== void 0)) return "[" + i + '] is missing type: "gradient"';
    if (p.type === "image") {
      const img = imageFillProblem(p);
      if (img !== null) return "[" + i + "]" + (img.startsWith(".") ? "" : " ") + img;
      continue;
    }
    if (p.type === "gradient") {
      const g = gradientFillProblem(p);
      if (g !== null) return "[" + i + "]" + (g.startsWith(".") ? "" : " ") + g;
      continue;
    }
    const bad = objectProblems(p, FILL_RULES, "")[0];
    if (bad) return "[" + i + "]" + (bad.startsWith(".") ? "" : " ") + bad;
    if (p.color === void 0 && p.tokens === void 0) return "[" + i + "] is missing color (a hex colour, or a colour variable in `tokens.color`)";
  }
  return null;
};
var ref = nonEmpty;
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
var xy = (v) => isObj5(v) && isNum2(v.x) && isNum2(v.y) && Object.keys(v).every((k) => k === "x" || k === "y") ? null : "must be {x, y}";
var SHADOW_TOKEN_FIELDS = ["color", "radius", "spread", "offsetX", "offsetY"];
var effectTokens = (fields) => (v) => {
  if (!isObj5(v)) return "must be an object of field \u2192 variable (" + fields.join(", ") + ")";
  const keys = Object.keys(v).filter((k) => v[k] !== void 0);
  if (!keys.length) return "is empty";
  for (const k of keys) {
    if (fields.indexOf(k) < 0) {
      const near2 = nearestNames(k, fields);
      return "." + k + ": not a field a variable binds to here" + (near2.length ? "; closest: " + quoteList(near2) : "");
    }
    if (typeof v[k] !== "string" || !String(v[k]).trim()) return "." + k + " must be a variable's name, key or id";
  }
  return null;
};
var SHADOW_RULES = {
  type: oneOf("drop_shadow", "inner_shadow"),
  color: hex,
  offset: xy,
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
    const at2 = "[" + i + "]";
    if (!isObj5(e)) return at2 + " must be an effect object";
    const shadow = e.type === "drop_shadow" || e.type === "inner_shadow";
    const blur = e.type === "layer_blur" || e.type === "background_blur";
    if (!shadow && !blur) return at2 + ".type: " + (typeof e.type === "string" ? "'" + e.type + "' cannot be written yet (drop_shadow, inner_shadow, layer_blur and background_blur can)" : "must be drop_shadow | inner_shadow | layer_blur | background_blur");
    const bad = objectProblems(e, shadow ? SHADOW_RULES : BLUR_RULES, "")[0];
    if (bad) return at2 + (bad.startsWith(".") ? "" : " ") + bad;
    const need = shadow ? ["color", "offset", "radius"] : ["radius"];
    for (const k of need) if (e[k] === void 0) return at2 + " is missing " + k;
    if (e.behindNode !== void 0 && e.type !== "drop_shadow") return at2 + ".behindNode: only a drop_shadow shows behind its node";
  }
  return null;
};
var propsCheck = (v) => {
  if (!isObj5(v)) return "must be an object of property name \u2192 value";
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
  box: objOf(BOX_RULES2),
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
  radius: (v) => isNum2(v) ? nonNeg(v) : objOf(RADIUS_RULES)(v),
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
  ownSize: refuse("it is a turned layer's own size, and `rotation` cannot be written yet; give `box` for an upright one"),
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
  annotations: refuse("add one to the layer with an `annotate` op"),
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
  // The read's record of what holds a pulled layer: accepted, sets nothing (where a tree lands is the op's `parent`).
  parent: (v) => v !== null && typeof v === "object" && !Array.isArray(v) ? null : "must be an object (a read's record of what holds the layer; it sets nothing)",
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
function objectProblems(o, rules, path8) {
  const out = [];
  for (const [k, v] of Object.entries(o)) {
    if (v === void 0) continue;
    const at2 = path8 + "." + k;
    const rule = Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : void 0;
    if (rule === void 0) {
      const near2 = nearestNames(k, Object.keys(rules).filter((r) => {
        const x = rules[r];
        return x !== void 0 && !isRefuse(x);
      }));
      out.push(at2 + ": not a field the write accepts" + (near2.length ? "; closest: " + quoteList(near2) : ""));
    } else if (isRefuse(rule)) {
      out.push(at2 + ": a read field a write cannot set yet" + (rule.refuse ? " \u2014 " + rule.refuse : ""));
    } else {
      const bad = rule(v);
      if (bad !== null) out.push(at2 + (bad.startsWith(".") || bad.startsWith("[") ? "" : " ") + bad);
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
var CORNERS2 = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]];
var STROKE_SIDES = [["top", "strokeTopWeight"], ["right", "strokeRightWeight"], ["bottom", "strokeBottomWeight"], ["left", "strokeLeftWeight"]];
var nameList = (v) => typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
var rawPaint = (p) => p.type !== "image" && p.type !== "gradient" && p.tokens === void 0;
function unboundOf(n, kind) {
  const t = isObj5(n.tokens) ? n.tokens : {};
  const has = (k) => t[k] !== void 0;
  const paintStyled = (k) => isObj5(n.styles) && n.styles[k] !== void 0;
  let c = 0;
  if (Array.isArray(n.fills) && !paintStyled("fill")) {
    for (const p of n.fills) if (isObj5(p) && rawPaint(p)) c++;
  }
  if (kind === "SVG") return has("color") ? 0 : 1;
  if (kind === "TEXT") {
    const styled = isObj5(n.styles) && n.styles.text !== void 0;
    if (!styled) c++;
    if (n.fills === void 0 && !has("fills") && !paintStyled("fill") && isObj5(n.font) && n.font.color !== void 0) c++;
  }
  const st = isObj5(n.strokes) ? n.strokes : null;
  if (st) {
    if (Array.isArray(st.colors) && !has("strokes") && !paintStyled("stroke")) c += st.colors.length;
    if (st.weight !== void 0 && !has("strokeWeight")) c++;
    if (isObj5(st.weights)) {
      for (const [side, field2] of STROKE_SIDES) if (st.weights[side] !== void 0 && !has(field2)) c++;
    }
  }
  c += rawEffects(n);
  const l = isObj5(n.layout) ? n.layout : null;
  if (l && l.display === "flex") {
    if (l.gap !== void 0 && !has("itemSpacing")) c++;
    if (Array.isArray(l.padding)) SIDE_PAD.forEach((f) => {
      if (!has(f)) c++;
    });
    const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
    if (l.flexWrap !== void 0 && track !== void 0 && !has("counterAxisSpacing")) c++;
  }
  if (typeof n.radius === "number") {
    if (!CORNERS2.every(([, f]) => has(f))) c++;
  } else if (isObj5(n.radius)) {
    for (const [k, f] of CORNERS2) if (n.radius[k] !== void 0 && !has(f)) c++;
  }
  return c;
}
function rawEffects(n) {
  if (!Array.isArray(n.effects) || isObj5(n.styles) && n.styles.effect !== void 0) return 0;
  return n.effects.filter((e) => isObj5(e) && e.tokens === void 0).length;
}
function effectVariables(effects) {
  const out = [];
  if (Array.isArray(effects)) {
    for (const e of effects) if (isObj5(e) && isObj5(e.tokens)) {
      for (const v of Object.values(e.tokens)) if (typeof v === "string" && out.indexOf(v) < 0) out.push(v);
    }
  }
  return out;
}
function spreadWarning(n, kind) {
  if (!Array.isArray(n.effects) || kind !== "FRAME" && kind !== "TEXT") return null;
  const spreads = (e) => isObj5(e) && (isNum2(e.spread) && e.spread !== 0 || isObj5(e.tokens) && e.tokens.spread !== void 0);
  const at2 = n.effects.map((e, i) => spreads(e) ? i : -1).filter((i) => i >= 0);
  if (!at2.length) return null;
  const which = at2.map((i) => "`effects[" + i + "].spread`").join(", ");
  if (kind === "TEXT") return which + " is dropped: Figma keeps a shadow's spread only on frames, components, instances and shapes, not on a text";
  const t = isObj5(n.tokens) ? n.tokens : {};
  const visible = (p) => {
    if (!isObj5(p)) return false;
    if (p.opacity === 0) return false;
    if (p.type === "gradient") return !(Array.isArray(p.stops) && p.stops.every((s) => {
      const sc = isObj5(s) ? parseHexColor(s.color) : null;
      return !!sc && sc.a === 0;
    }));
    const c = typeof p.color === "string" ? parseHexColor(p.color) : null;
    return !(c && c.a === 0);
  };
  const filled = (Array.isArray(n.fills) ? n.fills.some(visible) : t.fills !== void 0) || isObj5(n.styles) && n.styles.fill !== void 0;
  if (n.clip === true && filled) return null;
  return which + " may not show: Figma draws a shadow's spread on a frame only when it clips its content (`clip: true`) and has a visible fill" + (n.clip === true ? " (it has no visible fill)" : filled ? " (it has no `clip: true`)" : " (it has neither)");
}
var isFlex = (n) => isObj5(n.layout) && n.layout.display === "flex";
function fontOf(font) {
  return { family: font && font.family !== void 0 ? font.family : DEFAULT_FONT.family, weight: font && font.weight !== void 0 ? font.weight : DEFAULT_FONT.weight };
}
function tokenProblems(n, t, kind, flex, inFlex, say) {
  const fits = kind === "FRAME" ? FRAME_TOKENS : kind === "TEXT" ? TEXT_TOKENS : kind === "SVG" ? SVG_TOKENS : INSTANCE_TOKENS;
  const l = isObj5(n.layout) ? n.layout : {};
  for (const k of Object.keys(t)) {
    if (t[k] === void 0 || !settable(TOKEN_RULES, k)) continue;
    const at2 = "`tokens." + k + "`";
    if (fits.indexOf(k) < 0) {
      say(at2 + " is not on a" + (kind === "INSTANCE" || kind === "SVG" ? "n " : " ") + kind + " node" + (kind === "INSTANCE" ? " (its content comes from its component)" : kind === "SVG" ? " (its layers come from the markup: it binds `opacity`, and `color` for the drawing)" : ""));
      continue;
    }
    if ((k === "itemSpacing" || k.startsWith("padding")) && !flex) say(at2 + ' needs auto-layout on the node (layout.display "flex")');
    if (k === "counterAxisSpacing" && (!flex || l.flexWrap === void 0)) say(at2 + ' is the gap between wrapped tracks: it needs `layout.flexWrap: "wrap"`');
    if (k === "width" && n.widthMode !== void 0) say(at2 + " sizes the node, which `widthMode` already does; leave one out");
    if (k === "height" && n.heightMode !== void 0) say(at2 + " sizes the node, which `heightMode` already does; leave one out");
    if ((k === "minWidth" || k === "maxWidth" || k === "minHeight" || k === "maxHeight") && !flex && !inFlex) say(at2 + " needs auto-layout on the node or its parent");
  }
  const fills = nameList(t.fills);
  if (t.fills !== void 0 && Array.isArray(n.fills)) {
    const onPaints = n.fills.map((p) => isObj5(p) && isObj5(p.tokens) ? p.tokens.color : void 0);
    for (const name of fills) if (onPaints.indexOf(name) < 0) say("`tokens.fills` names '" + name + "', which no paint in `fills` is bound to; bind the paint instead: `fills[i].tokens.color`");
  }
  const strokes = nameList(t.strokes);
  const colors = isObj5(n.strokes) && Array.isArray(n.strokes.colors) ? n.strokes.colors : null;
  if (t.strokes !== void 0 && colors && colors.length !== strokes.length) say("`tokens.strokes` names " + strokes.length + " variable" + (strokes.length === 1 ? "" : "s") + " for " + colors.length + " stroke colour" + (colors.length === 1 ? "" : "s") + "; give one per colour, in order (or leave `strokes.colors` out)");
}
var NODE_ID = /^[^\s:;]+:[^\s:;]+$/;
var INSTANCE_LAYER = /^I[^\s]*;/;
var CLONE_RULES = {
  clone: (v) => typeof v !== "string" ? 'must be the id of the node to copy (e.g. "12:34")' : INSTANCE_LAYER.test(v) ? "'" + v + "' is a layer inside an instance, which is not copied on its own; copy the instance or a frame that holds it" : NODE_ID.test(v) ? null : 'must be a node id (e.g. "12:34", as the read gives it); a copy names its source by id, never by name',
  edits: (v) => isObj5(v) ? null : "must be an object of a layer of the source (its exact name, or its id) \u2192 the fields it changes",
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
function runProblems(n, runs, say) {
  const joined = runs.map((r) => r.text).join("");
  if (n.text !== void 0 && n.text !== joined) say("`text` is not the runs joined (" + JSON.stringify(joined.length > 60 ? joined.slice(0, 60) + "\u2026" : joined) + "); leave `text` out with `runs`, or make the two match");
  for (const k of ["href", "list", "indent"]) if (n[k] !== void 0) say("`" + k + "` beside `runs`: give it on each run it is on, as the read does");
  if (isObj5(n.propRefs) && n.propRefs.characters !== void 0) say("a text that follows a property (`propRefs.characters`) shows the property's value in one style; leave `runs` out");
  for (const p of runParagraphs(runs)) {
    const first = p.runs[0];
    if (!first) continue;
    for (const r of p.runs.slice(1)) {
      for (const k of ["list", "indent", "paragraphIndent"]) {
        if (r.run[k] === first.run[k]) continue;
        say("`runs[" + first.index + "]` and `runs[" + r.index + "]` are in one paragraph but differ in `" + k + "` (a paragraph is in one list, at one level, with one indent); give them the same, or start a new line between them");
      }
    }
  }
}
function runSummary(runs, nodeFont, styled) {
  const out = { fonts: [], textStyles: [], variables: [], unbound: 0, unset: [], faded: [] };
  const partial = runs.filter((r) => r.text.length > 0).length > 1;
  const add = (list, v) => {
    if (list.indexOf(v) < 0) list.push(v);
  };
  const base = { family: typeof (nodeFont && nodeFont.family) === "string" ? String(nodeFont && nodeFont.family) : void 0, weight: typeof (nodeFont && nodeFont.weight) === "string" ? String(nodeFont && nodeFont.weight) : void 0 };
  runs.forEach((r, i) => {
    const f = r.font || {};
    const overStyle = styled || r.textStyle !== void 0;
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
      const family = f.family !== void 0 ? f.family : base.family;
      const weight = f.weight !== void 0 ? f.weight : base.weight;
      const font = fontOf({ ...family !== void 0 ? { family } : {}, ...weight !== void 0 ? { weight } : {} });
      if (!out.fonts.some((x) => x.family === font.family && x.weight === font.weight)) out.fonts.push(font);
    }
  });
  return out;
}
var FADED_RUN = (n) => " " + (n === 1 ? "lands" : "land") + " at full strength: Figma keeps no opacity of its own on a colour variable bound to part of a text (only on the whole text's); give the run a variable whose colour has that alpha, or make it one run for the whole text";
function placeProblems(n, parentFlex, say, warn) {
  const isRoot = parentFlex === null;
  for (const axis of ["widthMode", "heightMode"]) {
    if (n[axis] === "fill" && parentFlex !== true) say("`" + axis + ': "fill"` needs a parent with auto-layout' + (isRoot ? " (this is the root)" : ""));
  }
  if (parentFlex !== true) {
    for (const k of ["absolute", "grow", "alignSelf"]) if (n[k] !== void 0) say("`" + k + "` needs a parent with auto-layout");
  }
  if (n.absolute === true && parentFlex === true) {
    for (const axis of ["widthMode", "heightMode"]) if (n[axis] === "fill") say("`" + axis + ': "fill"` is not on an `absolute` child (it is out of the auto-layout flow)');
    if (n.grow === 1) say("`grow: 1` is not on an `absolute` child (it is out of the auto-layout flow)");
    if (n.alignSelf === "stretch") say('`alignSelf: "stretch"` is not on an `absolute` child (it is out of the auto-layout flow)');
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
  const variantList = root && root.type === "COMPONENT_SET" && isObj5(tree) && Array.isArray(tree.children) ? tree.children : [];
  const firstVariant = variantList[0];
  const columns = isObj5(firstVariant) && typeof firstVariant.name === "string" ? variantColumns(firstVariant.name) : [];
  const declared = isObj5(tree) ? propDefsOf(tree) : [];
  const comp2 = root && isObj5(tree) ? { ...root, defs: new Map(declared.map(([k, d]) => [k, d.type])), defaults: new Map(declared.map(([k, d]) => [k, d.default])), used: /* @__PURE__ */ new Set() } : null;
  const seenHandles = /* @__PURE__ */ new Set();
  const seenFonts = /* @__PURE__ */ new Set();
  const addRef = (list, name) => {
    if (typeof name === "string" && list.indexOf(name) < 0) list.push(name);
  };
  let count2 = 0;
  let tooMany = false;
  const handleOf = (n, say) => {
    if (typeof n.handle !== "string" || !n.handle) return;
    if (seenHandles.has(n.handle)) say("handle '" + n.handle + "' is used twice; a handle names one node");
    seenHandles.add(n.handle);
  };
  const cloneNode = (n, path8, parentFlex) => {
    const before = problems.length;
    const say = (msg) => {
      problems.push(path8 + ": " + msg);
    };
    const own2 = {};
    const set = {};
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (v === void 0) continue;
      if (Object.prototype.hasOwnProperty.call(NOT_ON_CLONE, k)) problems.push(path8 + "." + k + ": not on a copy \u2014 " + NOT_ON_CLONE[k]);
      else Object.defineProperty(Object.prototype.hasOwnProperty.call(CLONE_RULES, k) ? own2 : set, k, { value: v, enumerable: true, writable: true, configurable: true });
    }
    problems.push(...objectProblems(own2, CLONE_RULES, path8));
    const self = Object.keys(set).length ? patch(set, path8) : null;
    if (self) problems.push(...self.problems);
    if (parentFlex !== null && n.key !== void 0) say("`key` names a whole result, so only the root carries it");
    else if (n.key !== void 0) say("a copy as the root cannot carry a `key` yet (a re-send would make a second copy); put the copy in a frame that carries the key");
    if (parentFlex === null && n.hidden !== void 0) say("`hidden` on the root copy: the copy shows what its source shows; hide it with a patch once it has landed");
    placeProblems(n, parentFlex, say, (m) => summary.warnings.push(path8 + ": " + m));
    const edits = [];
    if (isObj5(n.edits)) {
      const keys = Object.keys(n.edits).filter((k) => isObj5(n.edits) && n.edits[k] !== void 0);
      if (!keys.length) say("`edits` is empty; leave it out for an exact copy");
      for (const k of keys) {
        if (!k.trim()) {
          say("`edits` has an empty layer name");
          continue;
        }
        if (n.clone === k) {
          say("`edits` names the source itself ('" + k + "'); change the copy with the node's own fields");
          continue;
        }
        const r = patch(n.edits[k], path8 + ".edits[" + JSON.stringify(k) + "]");
        problems.push(...r.problems);
        edits.push(r);
      }
    }
    handleOf(n, say);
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
  const walk = (n, at2, depth, parentFlex) => {
    if (++count2 > MAX_TREE_NODES) {
      tooMany = true;
      return;
    }
    const label = isObj5(n) ? ex.labels.get(n) : void 0;
    const path8 = label !== void 0 ? label : at2;
    if (!isObj5(n)) {
      problems.push(path8 + ": must be a node object");
      return;
    }
    if (depth > MAX_TREE_DEPTH) {
      problems.push(path8 + ": nested deeper than " + MAX_TREE_DEPTH + " levels");
      return;
    }
    if (n.clone !== void 0) {
      cloneNode(n, path8, parentFlex);
      return;
    }
    const before = problems.length;
    const isRoot = parentFlex === null;
    const compType = n.type === "COMPONENT" || n.type === "COMPONENT_SET" ? n.type : null;
    const isCompRoot = isRoot && compType !== null;
    const isVariant = depth === 1 && comp2 !== null && comp2.type === "COMPONENT_SET";
    const fields = {};
    for (const k of Object.keys(n)) if (!(isCompRoot && k === "props")) Object.defineProperty(fields, k, { value: n[k], enumerable: true, writable: true, configurable: true });
    problems.push(...objectProblems(fields, NODE_RULES, path8));
    const kind = nodeKind(n);
    if (kind === null) problems.push(path8 + ".type: '" + String(n.type) + "' cannot be written yet (FRAME, TEXT, INSTANCE and SVG can; COMPONENT and COMPONENT_SET on the root)");
    const flex = isFlex(n);
    const say = (msg) => {
      problems.push(path8 + ": " + msg);
    };
    if (compType !== null && !isRoot && !(isVariant && compType === "COMPONENT")) {
      say('`type: "' + compType + "\"` is only on the spec's root: a component is made whole, by a spec of its own (put an instance of it here, by name, once it exists)");
    }
    if (isVariant && compType !== "COMPONENT") say("a component set holds only its variants (each a COMPONENT)");
    if (isCompRoot) {
      if (typeof n.name !== "string" || !n.name.trim()) say("a component needs a `name`: a later spec uses it by that name, and sending the same name again updates it in place");
      if (n.key !== void 0) say("a component's name is its key: leave `key` out (the same name sent again updates it in place)");
      if (n.component !== void 0 && n.component !== n.name) say("`component` on a component root is only the read's echo of its own `name`; leave it out");
      if (n.props !== void 0) problems.push(...propDefsProblems(n.props, path8 + ".props", columns));
    }
    if (isVariant && n.props !== void 0) say("a variant's properties are the set's: declare them in the root's `props`");
    if (isVariant && n.key !== void 0) say("a component's name is its key: leave `key` out");
    if (n.propRefs !== void 0 && isObj5(n.propRefs) && propRefsShape(n.propRefs) === null) {
      if (!comp2) say("`propRefs` wires a layer to a property of the component it is in, so it is only inside a COMPONENT or COMPONENT_SET root");
      else if (isCompRoot || isVariant) say("`propRefs` wires a layer inside the component to one of its properties; the component itself cannot be wired");
      else {
        for (const f of PROP_REF_FIELDS) {
          const prop = n.propRefs[f];
          if (typeof prop !== "string") continue;
          const at3 = "`propRefs." + f + "`";
          const want = PROP_REF_TYPES[f];
          const has = comp2.defs.get(prop);
          if (has === void 0) {
            const near2 = nearestNames(prop, [...comp2.defs.keys()]);
            say(at3 + " names '" + prop + "', which the component does not declare in its root's `props`" + (near2.length ? "; closest: " + quoteList(near2) : comp2.defs.size ? "; it declares " + quoteList([...comp2.defs.keys()]) : " (it declares none)"));
            continue;
          }
          comp2.used.add(prop);
          if (has !== want) say(at3 + " names '" + prop + "', a " + has + " property; `" + f + "` follows a " + want + " property");
          if (f === "characters" && kind !== "TEXT") say(at3 + ": only a TEXT layer's text follows a property");
          const def = comp2.defaults.get(prop);
          if (has === want && f === "characters" && n.text !== void 0 && n.text !== def) say("`text` " + JSON.stringify(n.text) + " differs from the default of '" + prop + "' (" + JSON.stringify(def) + "), which the text follows (`propRefs.characters`); change the property's default instead");
          if (has === want && f === "visible" && n.hidden !== void 0 && typeof def === "boolean" && n.hidden !== !def) say("`hidden: " + String(n.hidden) + "` differs from the default of '" + prop + "' (" + String(def) + "), which the layer's visibility follows (`propRefs.visible`); change the property's default instead");
          if (f === "mainComponent" && kind !== "INSTANCE") say(at3 + ": only an INSTANCE swaps its component (this is a " + String(kind) + ")");
        }
      }
    }
    if (!isRoot && n.key !== void 0) say("`key` names a whole result, so only the root carries it");
    if (kind === "TEXT") {
      if (typeof n.text !== "string" && n.runs === void 0) say("a TEXT node needs `text` (or `runs`)");
      if (Array.isArray(n.runs) && runsShape(n.runs) === null) {
        const bad = runFieldProblems(n.runs, path8 + ".runs");
        problems.push(...bad);
        if (!bad.length) runProblems(n, n.runs, say);
      }
      for (const k of ["children", "layout", "clip", "radius", "sizeLimits", "strokesInLayout"]) if (n[k] !== void 0) say("`" + k + "` is not on a TEXT node");
      for (const k of ["svg", "svgFile", "color"]) if (n[k] !== void 0) say("`" + k + "` is only on an SVG node");
      if (n.maxLines !== void 0 && n.truncate !== true) summary.warnings.push(path8 + ": `maxLines` has no effect without `truncate: true`, so it is not set");
    } else if (kind === "FRAME") {
      for (const k of ["text", "font", "runs", "href", "list", "indent", "autoResize", "truncate", "maxLines"]) if (n[k] !== void 0) say("`" + k + "` is only on a TEXT node (give the node `text`)");
      for (const k of ["svg", "svgFile", "color"]) if (n[k] !== void 0) say("`" + k + "` is only on an SVG node");
    } else if (kind === "SVG") {
      if (n.svg === void 0 && n.svgFile === void 0) say("an SVG node needs `svg` (its markup) or `svgFile` (a path to an .svg file, read by the server)");
      for (const k of Object.keys(n)) if (n[k] !== void 0 && !SVG_FIELDS.has(k) && settable(NODE_RULES, k)) say("`" + k + "` is not on an SVG node (its layers come from the markup; recolour it with `color`)");
      for (const axis of ["widthMode", "heightMode"]) if (n[axis] === "hug") say("`" + axis + ': "hug"` is not on an SVG node (it has no auto-layout; give `box`, or `fill` in an auto-layout parent)');
      if (isObj5(n.propRefs) && (n.propRefs.characters !== void 0 || n.propRefs.mainComponent !== void 0)) say("an SVG node follows only a boolean property (`propRefs.visible`)");
    } else if (kind === "INSTANCE") {
      if (n.component === void 0) say("an INSTANCE node needs `component` (a component's name, key or id)");
      for (const k of Object.keys(n)) if (n[k] !== void 0 && !INSTANCE_FIELDS.has(k) && settable(NODE_RULES, k)) say("`" + k + "` is not on an INSTANCE node (its content comes from its component; set its `props`)");
    }
    if (kind !== "INSTANCE") {
      for (const k of ["component", "props"]) if (n[k] !== void 0 && !isCompRoot && !(isVariant && k === "props")) say("`" + k + "` is only on an INSTANCE node");
    }
    if (isObj5(n.styles) && n.styles.text !== void 0 && kind !== "TEXT") say("`styles.text` is only on a TEXT node");
    for (const axis of ["widthMode", "heightMode"]) {
      if (n[axis] === "hug" && !flex && kind === "FRAME") say("`" + axis + ': "hug"` needs the node itself to have auto-layout (layout.display "flex") or be TEXT');
    }
    if (isObj5(n.tokens) && kind !== null && kind !== "CLONE") tokenProblems(n, n.tokens, kind, flex, parentFlex === true, say);
    placeProblems(n, parentFlex, say, (m) => summary.warnings.push(path8 + ": " + m));
    if (n.sizeLimits !== void 0 && !flex && parentFlex !== true) say("`sizeLimits` needs auto-layout on the node or its parent");
    if (kind === "FRAME" && n.strokesInLayout === true && !flex) summary.warnings.push(path8 + ": `strokesInLayout` has no effect without auto-layout on the frame, so it is not set");
    if (kind !== null) {
      const spread = spreadWarning(n, kind);
      if (spread !== null) summary.warnings.push(path8 + ": " + spread);
    }
    if (isObj5(n.layout) && n.layout.display === "flex") {
      const l = n.layout;
      const column = l.flexDirection === "column";
      if (l.alignItems === "baseline" && column) say('`layout.alignItems: "baseline"` works only in a row (Figma refuses it in a column)');
      if (l.flexWrap === void 0) {
        for (const k of ["rowGap", "columnGap", "alignContent"]) if (l[k] !== void 0) say("`layout." + k + '` needs `flexWrap: "wrap"`');
      }
      if (l.flexWrap !== void 0 && (column ? l.rowGap : l.columnGap) !== void 0) {
        say("`layout." + (column ? "rowGap" : "columnGap") + "` is the main-axis gap in a wrapping " + (column ? "column" : "row") + "; use `gap`, and `" + (column ? "columnGap" : "rowGap") + "` between the wrapped tracks");
      }
    }
    if (kind === "TEXT" && isObj5(n.strokes) && n.strokes.weights !== void 0) say("`strokes.weights` (per side) is not on a TEXT node; use `strokes.weight`");
    if (isObj5(n.sizeLimits)) {
      const m = n.sizeLimits;
      if (isNum2(m.minWidth) && isNum2(m.maxWidth) && m.minWidth > m.maxWidth) say("`sizeLimits.minWidth` is above `maxWidth`");
      if (isNum2(m.minHeight) && isNum2(m.maxHeight) && m.minHeight > m.maxHeight) say("`sizeLimits.minHeight` is above `maxHeight`");
    }
    if (isObj5(n.layout) && n.layout.mode === "absolute") {
      const l = n.layout;
      if (l.display !== void 0) say('`layout` is either `display: "flex"` or `mode: "absolute"`, not both');
      else for (const k of Object.keys(l)) if (l[k] !== void 0 && k !== "mode" && k !== "width" && k !== "height" && settable(LAYOUT_RULES, k)) say("`layout." + k + '` is an auto-layout field; `mode: "absolute"` has none (use `display: "flex"`)');
    }
    if (isObj5(n.layout) && n.layout.display === void 0 && n.layout.mode === void 0) say('`layout` needs `display: "flex"` (or `mode: "absolute"` for none)');
    handleOf(n, say);
    if (problems.length === before && kind !== null && kind !== "CLONE") {
      const styled = isObj5(n.styles) && typeof n.styles.text === "string";
      if (kind === "TEXT") {
        summary.texts++;
        if (styled) {
          const set = isObj5(n.font) ? STYLE_FONT_FIELDS.filter((k) => isObj5(n.font) && n.font[k] !== void 0) : [];
          if (set.length) summary.warnings.push(path8 + ": " + set.map((k) => "`font." + k + "`").join(", ") + " " + (set.length === 1 ? "is" : "are") + " set by the text style, so " + (set.length === 1 ? "it is" : "they are") + " not set");
        } else {
          const f = fontOf(isObj5(n.font) ? n.font : void 0);
          const key = f.family + "|" + f.weight;
          if (!seenFonts.has(key)) {
            seenFonts.add(key);
            summary.fonts.push(f);
          }
        }
        if (Array.isArray(n.runs)) {
          const r = runSummary(n.runs, isObj5(n.font) ? n.font : void 0, styled);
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
          if (r.faded.length) summary.warnings.push(path8 + ": " + r.faded.join(", ") + FADED_RUN(r.faded.length));
          if (r.unset.length) summary.warnings.push(path8 + ": " + r.unset.join(", ") + " " + (r.unset.length === 1 ? "is" : "are") + " set by the text style, so " + (r.unset.length === 1 ? "it is" : "they are") + " not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)");
        }
      } else if (kind === "INSTANCE") summary.instances++;
      else if (kind === "SVG") summary.svgs++;
      else if (compType === null) summary.frames++;
      if (typeof n.handle === "string" && n.handle) summary.handles.push(n.handle);
      if (kind === "INSTANCE") addRef(summary.refs.components, n.component);
      if (isCompRoot) for (const c of propDefComponents(n)) addRef(summary.refs.components, c);
      if (styled && isObj5(n.styles)) addRef(summary.refs.textStyles, n.styles.text);
      if (isObj5(n.styles)) {
        for (const k of ["fill", "stroke"]) if (typeof n.styles[k] === "string") addRef(summary.refs.paintStyles, n.styles[k]);
      }
      if (isObj5(n.styles)) addRef(summary.refs.effectStyles, n.styles.effect);
      for (const name of effectVariables(n.effects)) addRef(summary.refs.variables, name);
      if (Array.isArray(n.fills)) {
        for (const p of n.fills) if (isObj5(p) && isObj5(p.tokens)) addRef(summary.refs.variables, p.tokens.color);
      }
      if (isObj5(n.tokens)) for (const v of Object.values(n.tokens)) for (const name of nameList(v)) addRef(summary.refs.variables, name);
      summary.unbound += unboundOf(n, kind);
    }
    if (Array.isArray(n.children)) n.children.forEach((c, i) => walk(c, path8 + ".children[" + i + "]", depth + 1, flex));
  };
  if (!isObj5(tree)) problems.push("tree: must be a node object (the root frame)");
  else {
    walk(tree, "tree", 0, null);
    if (comp2 && isObj5(tree)) {
      for (const name of comp2.defs.keys()) if (!comp2.used.has(name)) summary.warnings.push("tree.props[" + JSON.stringify(name) + "]: no layer uses it (wire one with `propRefs`), so an instance can set it but nothing shows it");
      summary.component = { type: comp2.type, name: comp2.name, variants: comp2.type === "COMPONENT_SET" && Array.isArray(tree.children) ? tree.children.length : 0, props: [...comp2.defs.keys()] };
    }
    const k = nodeKind(tree);
    if (k !== "FRAME" && k !== "CLONE") problems.push("tree: the root must be a FRAME (a screen)" + (k === "INSTANCE" || k === "TEXT" || k === "SVG" ? "; put the " + (k === "INSTANCE" ? "instance" : k === "SVG" ? "drawing (an icon: inside a COMPONENT root)" : "text") + " inside one" : ""));
    if (tooMany) problems.push("tree: more than " + MAX_TREE_NODES + " nodes \u2014 send a large screen as several trees");
  }
  return { problems, summary, expanded: problems.length || !isObj5(tree) ? null : tree, labels: ex.labels };
}

// bridge/src/patch-spec.ts
var styledFontFields = (font) => isObj5(font) ? STYLE_FONT_FIELDS.filter((k) => font[k] !== void 0) : [];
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
var PATCH_FONT_RULES = {
  ...FONT_RULES,
  color: refuse("set a text's colour with `fills`"),
  valign: oneOf("top", "center", "bottom"),
  case: oneOf("original", "upper", "lower", "title", "small_caps", "small_caps_forced"),
  decoration: oneOf("none", "underline", "strikethrough")
};
var fontCheck = (v) => {
  const bad = objOf(PATCH_FONT_RULES)(v);
  if (bad !== null || !isObj5(v)) return bad;
  return Object.keys(v).every((k) => v[k] === void 0 || k === "weightValue" || k === "fontStyle") ? "sets nothing; give `family`, `weight`, `size` or another field of a tree spec's `font`" : null;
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
var BOX_RULES3 = {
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
    if (!isObj5(v)) return "must be an object {w, h}";
    const bad = objOf(BOX_RULES3)(v);
    return bad !== null ? bad : v.w === void 0 && v.h === void 0 ? "needs `w`, `h` or both" : null;
  },
  widthMode: oneOf("fill", "hug", "fixed"),
  heightMode: oneOf("fill", "hug", "fixed"),
  radius: NODE_RULES.radius,
  fills: fillsCheck,
  strokes: (v) => {
    if (!isObj5(v)) return "must be an object";
    const bad = objOf(PATCH_STROKE_RULES)(v);
    return bad !== null ? bad : Object.keys(v).every((k) => v[k] === void 0) ? "is empty" : null;
  },
  effects: effectsCheck,
  styles: objOf(STYLE_RULES),
  text: str,
  font: fontCheck,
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
function checkPatch(set, path8 = "set") {
  const summary = { fields: [], refs: { variables: [], textStyles: [], paintStyles: [], effectStyles: [] }, unbound: 0, warnings: [] };
  if (!isObj5(set)) return { problems: [path8 + ': must be an object of the fields to change, e.g. {text: "\u2026"}'], summary };
  const problems = [];
  const say = (m) => {
    problems.push(path8 + ": " + m);
  };
  for (const [k, v] of Object.entries(set)) {
    if (v === void 0) continue;
    const at2 = path8 + "." + k;
    if (Object.prototype.hasOwnProperty.call(PATCH_FIELDS, k)) continue;
    const why = Object.prototype.hasOwnProperty.call(NOT_PATCHED, k) ? NOT_PATCHED[k] : void 0;
    const tree = Object.prototype.hasOwnProperty.call(NODE_RULES, k) ? NODE_RULES[k] : void 0;
    if (why !== void 0) problems.push(at2 + ": a patch cannot set it \u2014 " + why);
    else if (tree !== void 0) problems.push(at2 + ": a read field a patch cannot set yet" + (isRefuse(tree) && tree.refuse ? " \u2014 " + tree.refuse : ""));
    else {
      const near2 = nearestNames(k, PATCH_FIELD_NAMES);
      problems.push(at2 + ": not a field a patch sets" + (near2.length ? "; closest: " + quoteList(near2) : ""));
    }
  }
  problems.push(...objectProblems(Object.fromEntries(Object.entries(set).filter(([k]) => Object.prototype.hasOwnProperty.call(PATCH_FIELDS, k))), PATCH_FIELDS, path8));
  const fields = PATCH_FIELD_NAMES.filter((k) => set[k] !== void 0);
  if (!fields.length && !problems.length) say("sets nothing; give at least one of " + PATCH_FIELD_NAMES.join(", "));
  if (problems.length) return { problems, summary };
  const l = isObj5(set.layout) ? set.layout : null;
  if (l) {
    if (l.mode !== void 0 && l.display !== void 0) say('`layout` is either `display: "flex"` or `mode: "absolute"`, not both');
    else if (l.mode !== void 0) {
      for (const k of Object.keys(l)) if (l[k] !== void 0 && k !== "mode" && settableIn(PATCH_LAYOUT_RULES).indexOf(k) >= 0) say("`layout." + k + '` is an auto-layout field; `mode: "absolute"` removes auto-layout');
    }
    if (l.alignItems === "baseline" && l.flexDirection === "column") say('`layout.alignItems: "baseline"` works only in a row (Figma refuses it in a column)');
    if (l.flexWrap === "nowrap") {
      for (const k of ["rowGap", "columnGap", "alignContent"]) if (l[k] !== void 0) say("`layout." + k + '` needs wrapping; `flexWrap: "nowrap"` turns it off');
    }
  }
  const box = isObj5(set.box) ? set.box : null;
  if (box && box.w !== void 0 && set.widthMode !== void 0 && set.widthMode !== "fixed") say('`box.w` gives a fixed width, which `widthMode: "' + String(set.widthMode) + '"` contradicts; leave one out');
  if (box && box.h !== void 0 && set.heightMode !== void 0 && set.heightMode !== "fixed") say('`box.h` gives a fixed height, which `heightMode: "' + String(set.heightMode) + '"` contradicts; leave one out');
  const t = isObj5(set.tokens) ? set.tokens : {};
  if (t.width !== void 0 && t.width !== null && set.widthMode !== void 0 && set.widthMode !== "fixed") say("`tokens.width` sizes the node, which `widthMode` already does; leave one out");
  if (t.height !== void 0 && t.height !== null && set.heightMode !== void 0 && set.heightMode !== "fixed") say("`tokens.height` sizes the node, which `heightMode` already does; leave one out");
  if (Array.isArray(set.fills) && t.fills !== void 0) {
    const onPaints = set.fills.map((p) => isObj5(p) && isObj5(p.tokens) ? p.tokens.color : void 0);
    if (t.fills === null) say("`tokens.fills: null` unbinds the node's paints, and `fills` replaces them; give one");
    else for (const name of typeof t.fills === "string" ? [t.fills] : Array.isArray(t.fills) ? t.fills : []) if (onPaints.indexOf(name) < 0) say("`tokens.fills` names '" + String(name) + "', which no paint in `fills` is bound to; bind the paint instead: `fills[i].tokens.color`");
  }
  if (Array.isArray(set.runs)) {
    const bad = runFieldProblems(set.runs, path8 + ".runs");
    problems.push(...bad);
    if (!bad.length) runProblems(set, set.runs, say);
  }
  const own2 = styledFontFields(set.font);
  if (own2.length && isObj5(set.styles) && set.styles.text !== void 0) say("`styles.text` sets " + own2.map((k) => "`font." + k + "`").join(", ") + " too; give one of the two");
  if (own2.length && set.runs !== void 0) say("`runs` says the font of each run; give it there (`runs[].font`), not in `font`");
  const st = isObj5(set.strokes) ? set.strokes : null;
  if (st && Array.isArray(st.colors) && t.strokes !== void 0 && t.strokes !== null) {
    const n = typeof t.strokes === "string" ? 1 : Array.isArray(t.strokes) ? t.strokes.length : 0;
    if (n !== st.colors.length) say("`tokens.strokes` names " + n + " variable" + (n === 1 ? "" : "s") + " for " + st.colors.length + " stroke colour" + (st.colors.length === 1 ? "" : "s") + "; give one per colour, in order");
  }
  if (problems.length) return { problems, summary };
  summary.fields = fields;
  const add = (list, name) => {
    if (typeof name === "string" && list.indexOf(name) < 0) list.push(name);
  };
  if (Array.isArray(set.fills)) {
    for (const p of set.fills) if (isObj5(p) && isObj5(p.tokens)) add(summary.refs.variables, p.tokens.color);
  }
  for (const v of Object.values(t)) for (const name of typeof v === "string" ? [v] : Array.isArray(v) ? v : []) add(summary.refs.variables, name);
  if (isObj5(set.styles)) {
    add(summary.refs.textStyles, set.styles.text);
    add(summary.refs.paintStyles, set.styles.fill);
    add(summary.refs.paintStyles, set.styles.stroke);
    add(summary.refs.effectStyles, set.styles.effect);
  }
  for (const name of effectVariables(set.effects)) add(summary.refs.variables, name);
  summary.unbound = unboundOf2(set, t);
  if (Array.isArray(set.runs)) {
    const r = runSummary(set.runs, void 0, isObj5(set.styles) && set.styles.text !== void 0);
    for (const x of r.textStyles) add(summary.refs.textStyles, x);
    for (const x of r.variables) add(summary.refs.variables, x);
    summary.unbound += r.unbound;
    if (r.faded.length) summary.warnings.push(path8 + ": " + r.faded.join(", ") + FADED_RUN(r.faded.length));
    if (r.unset.length) summary.warnings.push(path8 + ": " + r.unset.join(", ") + " " + (r.unset.length === 1 ? "is" : "are") + " set by the text style, so " + (r.unset.length === 1 ? "it is" : "they are") + " not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)");
  }
  return { problems, summary };
}
function unboundOf2(set, t) {
  const has = (k) => t[k] !== void 0 && t[k] !== null;
  const paintStyled = (k) => isObj5(set.styles) && set.styles[k] !== void 0;
  let c = 0;
  if (Array.isArray(set.fills) && !paintStyled("fill")) {
    for (const p of set.fills) if (isObj5(p) && rawPaint(p)) c++;
  }
  const st = isObj5(set.strokes) ? set.strokes : null;
  if (st) {
    if (Array.isArray(st.colors) && !has("strokes") && !paintStyled("stroke")) c += st.colors.length;
    if (st.weight !== void 0 && !has("strokeWeight")) c++;
    if (isObj5(st.weights)) {
      for (const [side, f] of [["top", "strokeTopWeight"], ["right", "strokeRightWeight"], ["bottom", "strokeBottomWeight"], ["left", "strokeLeftWeight"]]) if (st.weights[side] !== void 0 && !has(f)) c++;
    }
  }
  const l = isObj5(set.layout) ? set.layout : null;
  if (l) {
    if (l.gap !== void 0 && !has("itemSpacing")) c++;
    if (Array.isArray(l.padding)) {
      for (const f of ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]) if (!has(f)) c++;
    }
  }
  const corners = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]];
  if (typeof set.radius === "number") {
    if (!corners.every(([, f]) => has(f))) c++;
  } else if (isObj5(set.radius)) {
    for (const [k, f] of corners) if (set.radius[k] !== void 0 && !has(f)) c++;
  }
  if (styledFontFields(set.font).length) c++;
  return c + rawEffects(set);
}

// bridge/src/tree-check.ts
function checkTree(spec) {
  return checkTreeWith(spec, checkPatch);
}

// design-to-code/capture-spec.ts
var SAMPLES = 3;
var r23 = (n) => Math.round(n * 100) / 100;
var extra = (w) => 0.4 + 15e-4 * w;
var SHORT = 0.3;
var LEEWAY = (w) => 1 + extra(w);
var SPARE = 0.25;
var SPARE_TIGHT = 0.5;
var RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
var CARRIES = /[ \u00a0\-\u2010\u2012-\u2014\u2026/?!|}]/;
var PARTS = /^[\s\u00ad\u200b]|[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u2e80-\uffef]|\p{Extended_Pictographic}/u;
var LEAST = 0.01;
var near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
var sameBox = (a, b) => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h);
var isEl = (n) => n.kind === "el";
var outOfFlow = (n) => isEl(n) ? /absolute|fixed/.test(n.position) : n.marker === true;
var CONTROL_SPARE = 2;
function hexOf(css) {
  if (css === null) return null;
  const c = parseCssColor(css);
  if (!c || c.a <= 0) return null;
  return formatHex(c);
}
var WEIGHT_NAMES = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };
function fontStyleName(weight, italic) {
  const w = Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
  const name = WEIGHT_NAMES[w] || "Regular";
  if (!italic) return name;
  return w === 400 ? "Italic" : name + " Italic";
}
var GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|emoji|math|fangsong|-apple-system|blinkmacsystemfont)$/i;
function firstFamily(stack) {
  const fams = stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "")).filter((f) => f !== "");
  return fams.find((f) => !GENERIC.test(f)) || fams[0] || "";
}
function captureSpec(doc) {
  const all = { allowed: null, asked: /* @__PURE__ */ new Map() }, r = specOf(doc, all);
  if (r.ok) return r;
  const bare = specOf(doc, { allowed: /* @__PURE__ */ new Set(), asked: /* @__PURE__ */ new Map() });
  if (!bare.ok) return r;
  let left = MAX_TREE_NODES - bare.stats.nodes;
  const allowed = /* @__PURE__ */ new Set();
  for (const tight of [true, false]) for (const [key, a] of all.asked) if (a.tight === tight && a.layers <= left) {
    allowed.add(key);
    left -= a.layers;
  }
  const some = specOf(doc, { allowed, asked: /* @__PURE__ */ new Map() });
  return some.ok ? some : bare;
}
function specOf(doc, extras) {
  const stats = { nodes: 0, frames: 0, texts: 0, instances: 0, images: 0, depth: 0, fonts: [], dropped: /* @__PURE__ */ Object.create(null), approximated: /* @__PURE__ */ Object.create(null) };
  const tally = (into, kind, at2) => {
    const t = into[kind] || (into[kind] = { count: 0, samples: [] });
    t.count++;
    if (t.samples.length < SAMPLES && t.samples.indexOf(at2) < 0) t.samples.push(at2);
  };
  const drop = (kind, at2) => tally(stats.dropped, kind, at2);
  const approx = (kind, at2) => tally(stats.approximated, kind, at2);
  const why = {}, shots = [], fits = [];
  const unwritten = (list, at2) => {
    for (const kind of new Set(list.map((u) => u.kind))) {
      drop(kind, at2);
      const by = why[kind] ??= {};
      for (const w of new Set(list.flatMap((u) => u.kind === kind ? [UNWRITTEN_WORDS[u.why]] : []))) by[w] = (by[w] ?? 0) + 1;
    }
  };
  const fontSeen = /* @__PURE__ */ new Set();
  const pagePaths = /* @__PURE__ */ new Map();
  const texts = /* @__PURE__ */ new Map();
  const contentBox = (el) => {
    const [pt, pr, pb, pl] = el.padding;
    const b = el.border && el.border.from === "border" ? el.border.widths : [0, 0, 0, 0];
    const bt = b[0] || 0, br = b[1] || 0, bb = b[2] || 0, bl = b[3] || 0;
    return { x: el.rect.x + bl + pl, y: el.rect.y + bt + pt, w: Math.max(0, el.rect.w - bl - br - pl - pr), h: Math.max(0, el.rect.h - bt - bb - pt - pb) };
  };
  const besideArrow = (el, b) => {
    const a = el.arrow?.rect;
    const at2 = a ? (a.x + a.w / 2 - el.rect.x) / el.rect.w : 0.5;
    if (!a || at2 > 0.25 && at2 < 0.75) return b;
    if (at2 > 0.5) return a.x > b.x + 1 ? { ...b, w: Math.min(b.w, a.x - b.x) } : b;
    const x = Math.max(b.x, a.x + a.w);
    return b.x + b.w > x + 1 ? { ...b, x, w: b.x + b.w - x } : b;
  };
  const spareOf = (t, box) => {
    const free = t.words === void 0 || t.control === "lines" ? Infinity : box.w - t.words.w;
    return free > -0.5 && free < CONTROL_SPARE ? CONTROL_SPARE : 0;
  };
  const wordsBox = (el, t) => {
    const cb = contentBox(el), w = t.words;
    if (!w) return { box: besideArrow(el, cb), over: false };
    const close = (a, b) => Math.abs(a - b) <= 0.05, inner = w.inner ?? cb;
    const box = close(inner.x, cb.x) && close(inner.w, cb.w) ? { ...cb } : { ...cb, x: inner.x, w: inner.w };
    if (t.control === "lines") {
      if (!close(inner.y, cb.y)) {
        box.y = inner.y;
        box.h = Math.max(1, cb.y + cb.h - inner.y);
      }
      if (t.unwrapped && w.w > box.w - CONTROL_SPARE) {
        const wide2 = w.w + CONTROL_SPARE, rtl = t.font.direction === "rtl", over2 = w.w > box.w + 0.5, moved = over2 && alignOf(t.font) !== (rtl ? "right" : "left");
        if (rtl) box.x += box.w - wide2;
        else if (over2) box.x = w.x;
        box.w = wide2;
        return { box, ...moved ? { align: rtl ? "right" : "left" } : {}, over: moved && w.lines > 1 };
      }
      return { box, over: false };
    }
    const right = box.x + box.w, end = w.x + w.w, over = w.w > box.w + 0.5, side = alignOf(t.font);
    const drop2 = w.y + w.h / 2 - (cb.y + cb.h / 2);
    if (Math.abs(drop2) > 0.25) box.y += drop2;
    if (over && w.x > box.x + 0.5 && w.x < right) {
      box.x = w.x;
      box.w = right - w.x;
    }
    if (over) return { box, align: Math.abs(w.x - box.x) <= Math.abs(end - right) ? "left" : "right", over };
    if (side === "right") {
      if (Math.abs(end - right) > 0.5) box.w = end - box.x;
    } else if (side === "center") {
      const off = (w.x + end) / 2 - (box.x + right) / 2;
      if (Math.abs(off) > 0.5) box.x += off;
    } else if (Math.abs(w.x - box.x) > 0.5) {
      box.x = w.x;
      box.w = right - w.x;
    }
    return { box, over };
  };
  const hasLook = (el) => el.background !== null || el.border !== null || el.image !== null || el.backgroundImage !== null || el.layers !== void 0 || el.clip || el.opacity < 1;
  const padded = (el) => el.padding.some((p) => p > 0);
  const alignOf = (f) => {
    const rtl = f.direction === "rtl", a = f.textAlign;
    return a === "center" || a === "-webkit-center" ? "center" : a === "right" || a === "-webkit-right" || a === "end" && !rtl || a === "start" && rtl ? "right" : a === "justify" ? "justified" : "left";
  };
  const fontOf2 = (f, at2) => {
    const style = fontStyleName(f.weight, f.italic);
    if (Math.round(f.weight) % 100 !== 0) approx("font-weight", at2);
    const key = f.family + "|" + style;
    if (!fontSeen.has(key)) {
      fontSeen.add(key);
      stats.fonts.push({ family: f.family, style });
    }
    const out = { family: f.family, weight: style, size: r23(Math.max(1, f.size)) };
    const color = hexOf(f.color);
    if (color) out.color = color;
    if (f.lineHeight !== null && f.lineHeight > 0) out.lineHeight = { unit: "px", value: r23(f.lineHeight) };
    if (f.letterSpacing) out.letterSpacing = { unit: "px", value: r23(f.letterSpacing) };
    const align = alignOf(f);
    if (align && align !== "left") out.align = align;
    if (f.textTransform === "uppercase") out.case = "upper";
    else if (f.textTransform === "lowercase") out.case = "lower";
    else if (f.textTransform === "capitalize") out.case = "title";
    if (/underline/.test(f.textDecoration)) out.decoration = "underline";
    else if (/line-through/.test(f.textDecoration)) out.decoration = "strikethrough";
    return out;
  };
  const overFont = (base, f) => {
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const { family, weight, size: size2, color, lineHeight, letterSpacing, case: textCase, decoration } = f;
    const out = {
      ...family !== void 0 && family !== base.family ? { family } : {},
      ...weight !== void 0 && weight !== base.weight ? { weight } : {},
      ...size2 !== void 0 && size2 !== base.size ? { size: size2 } : {},
      ...color !== void 0 && color !== base.color ? { color } : {},
      ...lineHeight !== void 0 && !eq(lineHeight, base.lineHeight) ? { lineHeight } : {}
    };
    if (!Object.keys(out).length && eq(letterSpacing, base.letterSpacing) && textCase === base.case && decoration === base.decoration) return null;
    if (letterSpacing) out.letterSpacing = letterSpacing;
    if (textCase) out.case = textCase;
    if (decoration || base.decoration || !Object.keys(out).length) out.decoration = decoration || "none";
    return out;
  };
  const fontsOf = (t, at2, indents = [], tuned) => {
    const styled = t.runs && t.runs.length <= MAX_TEXT_RUNS ? t.runs : [{ text: t.text }];
    let parts = spacedParts(styled, t.space, t.font, false, tuned);
    if (tuned?.size && parts.length + 2 * indents.length > MAX_TEXT_RUNS) {
      const bare = spacedParts(styled, t.space, t.font).length + 2 * indents.length, some = new Map([...tuned].sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, Math.floor((MAX_TEXT_RUNS - bare) / 2))));
      approx("tight-text", at2);
      parts = spacedParts(styled, t.space, t.font, false, some);
    }
    if (parts.length + 2 * indents.length > MAX_TEXT_RUNS) {
      approx("word-spacing", at2);
      parts = spacedParts(styled, t.space?.gaps && styled.length + 2 * (t.space.gaps.length + indents.length) < MAX_TEXT_RUNS ? { gaps: t.space.gaps } : void 0, { ...t.font, wordSpacing: 0 }, true);
    }
    const text = parts.map((p) => p.text).join(""), out = { ...runsOver(parts, t, at2), text };
    if (!indents.length) return out;
    const by = new Map(indents);
    let here = 0, indent2 = by.get(0) ?? 0;
    const runs = (out.runs ?? [{ text }]).flatMap((r) => {
      const cut2 = [];
      let text2 = "";
      const close = () => {
        if (text2) cut2.push({ ...r, text: text2, ...indent2 > 0 ? { paragraphIndent: r23(indent2) } : {} });
        text2 = "";
      };
      for (const line of r.text.split(/(?<=\n)/)) {
        text2 += line;
        here += unjoined(line).length;
        if (!line.endsWith("\n")) continue;
        const next = by.get(here) ?? 0;
        if (next !== indent2) {
          close();
          indent2 = next;
        }
      }
      close();
      return cut2;
    });
    return { font: out.font, runs, text };
  };
  const runsOver = (parts, t, at2) => {
    const inked = parts.filter((r) => r.text.trim() !== "");
    const base = inked.every((r) => r.font) ? inked[0]?.font ?? t.font : t.font;
    if ((parts.length < 2 && !parts.some((r) => r.font) ? [t.font] : [base, ...inked.map((r) => r.font ?? t.font)]).some((f) => f.standsFor !== void 0)) approx("generic-font", at2);
    if (parts.length < 2 && !parts.some((r) => r.font)) return { font: fontOf2(t.font, at2) };
    const own2 = base === t.font ? t.font : { ...t.font, family: base.family, weight: base.weight, italic: base.italic };
    const font = fontOf2(base, at2);
    const runs = [];
    let before = "";
    for (const r of parts) {
      const over = overFont(font, fontOf2(r.font ?? own2, at2)), key = JSON.stringify(over), last = runs[runs.length - 1];
      if (last && key === before) last.text += r.text;
      else runs.push({ text: r.text, ...over ? { font: over } : {} });
      before = key;
    }
    return runs.some((r) => r.font) ? { font, runs } : { font };
  };
  const aligned = (f) => {
    const a = f.textAlign;
    return a === "center" || a === "-webkit-center" || a === "right" || a === "end" || a === "justify" || a === "start" && f.direction === "rtl";
  };
  const spareIn = (t, w) => {
    if (t.lines < 2 || t.unwrapped || t.cut !== void 0 || t.control) return 0;
    const most = (t.fit && alignOf(t.font) === "justified" ? t.fit.w : Math.max(t.fit?.w ?? 0, t.rect.w)) + Math.max(0, -t.font.letterSpacing), next = t.fit?.next;
    if (next !== void 0) return next <= most || w > next + 0.5 ? 0 : Math.max(0, Math.min(most + extra(most), (most + next) / 2) - w);
    return spareFor(t, w);
  };
  const spareFor = (t, w) => t.lines > 1 && !t.unwrapped && near(w, t.rect.w) ? Math.max(0, t.rect.w - w) + (w - t.rect.w > 0.02 ? SPARE : SPARE_TIGHT) : 0;
  const fitted = (t, w, indents, off) => {
    const tuned = /* @__PURE__ */ new Map(), ends = [], ink = [];
    if (t.cut !== void 0 || t.control || t.unwrapped && t.lines > 1) return { tuned };
    for (let i = 0; i < t.text.length; i++) if (!/[ \t\n\r\f]/.test(t.text[i] ?? "")) ink.push(i);
    const known = t.lines > 1 ? t.fit?.lines : [[0, t.rect.w + (indents[0]?.[0] === 0 ? indents[0][1] : 0), 0, 0]];
    if (!known || t.lines > 1 && t.fit?.chars !== ink.length) return { tuned, ...spareIn(t, w) > 0 ? { said: true } : {} };
    let at2 = 0, said = false;
    const own2 = (t.runs ?? [{ text: t.text, font: void 0 }]).map((r) => ({ end: at2 += r.text.length, font: r.font })), gaps = new Map(t.space?.gaps ?? []), joins = new Map(t.space?.joins ?? []);
    const letters = (i) => (own2.find((o) => o.end > i)?.font ?? t.font).letterSpacing;
    const after = (i) => {
      const f = own2.find((o) => o.end > i)?.font;
      return letters(i) + (gaps.get(i) ?? 0) + (/[ \u00a0]/.test(t.text[i] ?? "") ? (f ? f.wordSpacing : t.space?.words ?? t.font.wordSpacing) ?? 0 : 0);
    };
    const lead = t.lines > 1 && !t.space?.indent ? t.space?.indents?.find(([i]) => i === 0)?.[1] ?? 0 : 0;
    let low = -Infinity;
    let held = 0;
    known.forEach(([n, wide0, takes0, over, sides2 = 0], k) => {
      if (said) return;
      const wide2 = wide0 + (k ? 0 : lead), takes = takes0 && takes0 + (k ? 0 : lead);
      const begin = ink[n], z = known[k + 1], last = ink[(z ? z[0] : ink.length) - 1];
      if (begin === void 0 || last === void 0) return;
      const beside2 = t.text.slice(Math.max(0, begin - 1), begin + 1);
      if (begin > 0 && !PARTS.test(beside2) && beside2.search(FIGMA_PARTS) !== 0) {
        const start = t.text.slice(0, begin).search(/[^\s\u00ad\u200b]*$/), first2 = known.find(([i]) => ink[i] === start);
        if (/^[-?]/.test(beside2) || FIGMA_PARTS.test(t.text.slice(start, begin + 1)) || first2 && first2[3] > 0 && first2[3] - off <= w) said = true;
      }
      const need = wide2 - off - letters(last), next = takes ? takes - off - letters(last) : 0, before = begin > 0 ? t.text[begin - 1] ?? "" : "";
      if (need > w + 1) {
        said = true;
        return;
      }
      const twice = held;
      held = 0;
      const more = next > need ? Math.min(extra(need), (next - need) / 2) : extra(need);
      const join = joins.get(begin) ?? 0, room = CARRIES.test(before) && over > 0 ? w - (over - off) - join : null, had = tuned.get(begin - 1) ?? 0;
      const tried = (by) => {
        const counted = room === null ? 0 : by <= room ? after(begin - 1) + by - letters(begin) : -join, count2 = counted - twice;
        return { much: need + count2 + more - w, less: next > need ? w + SHORT - next - count2 : 0 };
      };
      const floor = low, leaves = (by, inner = 0) => {
        low = next > need ? tried(by).less + inner : -Infinity;
      };
      leaves(had);
      const right = (by) => {
        const q = tried(by);
        return q.much <= 0.01 && q.less <= 0.01;
      };
      if (right(had) && (room === null || had > room + 0.3 || had < room - extra(need))) return;
      if (room !== null) {
        const zero = tried(Math.min(had, room)), most = Math.min(had, room) - Math.max(0, zero.much), least = Math.min(had, room) + Math.max(0, zero.less), by = zero.less > 0.01 ? least : most;
        for (const one of [r23(Math.min(by, room - extra(need))), r23(room + 0.3)]) if (right(one) && one >= floor - 0.01 && one >= -LEEWAY(need) - Math.max(0, after(begin - 1) - letters(begin)) && one <= LEEWAY(need)) {
          if (Math.abs(one) > 0.01) tuned.set(begin - 1, one);
          leaves(one);
          return;
        }
      }
      const { much, less } = tried(had);
      if (less > 0.01) {
        const after0 = z ? (ink[z[0]] ?? 0) - 1 : -1, word = /^[^ \t\n\r\f]+/.exec(t.text.slice(after0 + 1))?.[0] ?? "", end = after0 + word.length;
        const counts = z && sides2 > 0.1 && !FIGMA_PARTS.test(word) ? sides2 : 0, rest = less - counts;
        low -= counts;
        held = counts;
        if (counts && !gaps.has(end)) tuned.set(end, r23(counts));
        if (counts && !joins.has(end + 1)) ends.push(end + 1);
        if (rest <= 0.01) {
        } else if (rest <= LEEWAY(need) && after0 > last && CARRIES.test(t.text[after0] ?? "")) tuned.set(after0, r23(rest));
        else said = true;
      }
      if (much <= 0.01) return;
      const chars = charsOf(t.text.slice(begin, last + 1)), space = t.text.slice(begin, last).search(/[ \u00a0]/);
      low += much;
      if (much > LEEWAY(need)) said = true;
      else if (space >= 0 && much <= 1) tuned.set(begin + space, r23(-much));
      else if (chars.length > 1) {
        const each = -Math.ceil(much / (chars.length - 1) * 100) / 100;
        let i = begin;
        for (const ch of chars.slice(0, -1)) {
          tuned.set(i, each);
          i += ch.length;
        }
      } else said = true;
    });
    return { tuned, ...said ? { said } : {}, ...ends.length ? { ends } : {} };
  };
  const fills = (t, w) => spareIn(t, w) > 0;
  const lastSpacing = (t, always = false) => {
    const align = always ? "right" : alignOf(t.font), by = (t.runs?.[t.runs.length - 1]?.font ?? t.font).letterSpacing;
    return t.font.direction !== "rtl" && (align === "center" ? Math.abs(by) / 2 : align === "right" ? Math.abs(by) : 0) > 0.75 ? by : 0;
  };
  const ended = (t) => {
    if (t.lines <= 1 || t.cut !== void 0 || t.control || !lastSpacing(t)) return t;
    const joins = new Map(t.space?.joins ?? []);
    for (let i = t.text.indexOf("\n"); ; i = t.text.indexOf("\n", i + 1)) {
      const at2 = i < 0 ? t.text.length : i;
      if (!joins.has(at2) && at2 > 0 && t.text[at2 - 1] !== "\n") joins.set(at2, 0);
      if (i < 0) break;
    }
    return { ...t, space: { ...t.space, joins: [...joins] } };
  };
  const endsOf = (t, hug, row = false) => {
    const one = t.lines <= 1 && !t.text.includes("\n") && t.cut === void 0 && !t.control, align = alignOf(t.font), last = one ? hug ? row ? lastSpacing(t, true) : 0 : lastSpacing(t) : 0;
    const e = !one || !t.space?.ends && !last ? void 0 : { l: t.space?.ends?.l ?? 0, r: (t.space?.ends?.r ?? 0) + last };
    const [l, r] = !e ? [0, 0] : hug ? [e.l, e.r] : align === "center" ? [e.l - e.r, e.r - e.l] : align === "left" ? [e.l, 0] : [0, e.r];
    return [r23(Math.max(0, l)), r23(Math.max(0, r))];
  };
  const aside = (list) => {
    for (const n of list) n.absolute = true;
    return list;
  };
  const framed = (t, name, size2, ends, behind) => {
    const hug = t.autoResize === "width_and_height", { x, y, ...text } = t, [l, r] = ends;
    if (!hug) {
      text.grow = 1;
      if (text.box) text.box = { ...text.box, w: r23(Math.max(1, size2.w - l - r)) };
    }
    stats.frames++;
    const out = {
      name,
      ...x !== void 0 ? { x } : {},
      ...y !== void 0 ? { y } : {},
      box: { w: r23(size2.w), h: r23(size2.h) },
      layout: { display: "flex", flexDirection: "row", ...l || r ? { padding: [0, r, 0, l] } : {} },
      ...hug ? { widthMode: "hug" } : {},
      heightMode: "hug",
      children: [...aside(behind), text]
    };
    if (l || r) ENDS.set(out, ends);
    return out;
  };
  const heldIn = (t0, name, item, x, y, behind) => {
    stats.frames++;
    const by = t0.text?.includes("\n") === false && t0.autoResize === "width_and_height" ? t0.runs?.[0]?.paragraphIndent ?? 0 : 0, runs = by ? t0.runs?.map(({ paragraphIndent: _by, ...r }) => r) : t0.runs, { runs: _runs, ...rest } = t0;
    const t = by ? { ...rest, ...runs && (runs.length > 1 || runs[0]?.font) ? { runs } : {}, ...t0.box ? { box: { ...t0.box, w: r23(Math.max(1, t0.box.w - by)) } } : {} } : t0;
    return { name, box: { w: r23(Math.max(1, item.w)), h: r23(Math.max(1, item.h, y + (t.box?.h ?? 0))) }, children: [...behind, { ...t, x: r23(x), y: r23(y) }] };
  };
  const given = (tight, key, layers) => {
    extras.asked.set(key, { tight, layers });
    return extras.allowed === null || extras.allowed.has(key);
  };
  const keyOf = (t, at2) => `${at2} ${t.rect.x} ${t.rect.y}`;
  const endsGiven = (t, hug, row, at2) => {
    const e = endsOf(t, hug, row);
    if (e[0] + e[1] < 0.5) return [0, 0];
    if (given(true, "ends " + keyOf(t, at2), 1)) return e;
    approx("inline-gap", at2);
    return [0, 0];
  };
  const behindOf = (t, origin, at2) => {
    const drawn = (t.paints ?? []).filter((p) => hexOf(p.background) !== null || p.widths.some((v) => v > 0) && hexOf(p.color) !== null).length;
    return behindIn(t, origin, at2, drawn > 0 && given(false, "boxes " + keyOf(t, at2), drawn + 1));
  };
  const behindIn = (t, origin, at2, written) => (t.paints ?? []).flatMap((p) => {
    for (const k of p.lost ?? []) if (k === "inline-paint") drop(k, at2);
    else approx(k, at2);
    const fill = hexOf(p.background), line = p.widths.some((v) => v > 0) ? hexOf(p.color) : null;
    if (!fill && !line) return [];
    if (!written) {
      drop("inline-box", at2);
      return [];
    }
    const [top, right, bottom, left] = p.widths, even = p.widths.every((v) => v === top), most = Math.min(p.rect.w, p.rect.h) / 2, [tl, tr, br, bl] = p.radius.map((v) => r23(Math.min(v, most)));
    const n = {
      name: p.tag,
      box: { w: r23(Math.max(LEAST, p.rect.w)), h: r23(Math.max(LEAST, p.rect.h)) },
      x: r23(p.rect.x - origin.x),
      y: r23(p.rect.y - origin.y),
      ...fill ? { fills: [{ type: "solid", color: fill }] } : {},
      ...line ? { strokes: { colors: [line], align: "inside", ...even ? { weight: r23(top) } : { weights: { top: r23(top), right: r23(right), bottom: r23(bottom), left: r23(left) } } } } : {},
      ...tl + tr + br + bl > 0 ? { radius: tl === tr && tl === br && tl === bl ? tl : { tl, tr, br, bl } } : {},
      ...p.opacity < 1 ? { opacity: r23(p.opacity) } : {}
    };
    stats.frames++;
    BEHIND.add(n);
    texts.set(n, { path: p.path, box: p.part });
    return [n];
  });
  const wide = /* @__PURE__ */ new WeakSet();
  const hyphened = (t) => {
    if (!t.hyphen) return t;
    const last = t.runs?.[t.runs.length - 1];
    return { ...t, text: withHyphen(t.text), ...t.runs && last ? { runs: [...t.runs.slice(0, -1), { ...last, text: withHyphen(last.text) }] } : {} };
  };
  const textNode = (as, box, origin, inFlex, fill, at2, own2 = false) => {
    const t = ended(hyphened(as.space?.outer ? { ...as, rect: { ...as.rect, ...as.space.outer } } : as));
    stats.texts++;
    if (t.mixed || t.runs && (t.runs.length > MAX_TEXT_RUNS || t.runs.some((r) => r.font && r.font.color !== t.font.color && r.text.trim() !== "" && hexOf(r.font.color) === null)) || t.shade === "mixed") approx("mixed-inline", at2);
    if (t.shade === "color") unwritten([{ kind: "text-shadow", why: "color" }], at2);
    const highest = Math.max(t.font.lineHeight ?? 0, ...(t.runs ?? []).map((r) => r.font?.lineHeight ?? 0));
    if (t.box && t.box.h > 1.3 * highest && (t.runs ?? []).some((r) => r.font && r.font.size > t.font.size)) approx("mixed-size-lines", at2);
    if (t.spread) approx("justified-line", at2);
    if (t.unsure) approx("float-text", at2);
    if (t.hyphen) approx("hyphen", at2);
    if (t.space?.lost) approx("inline-gap", at2);
    if (!t.control && t.text.split("\n").some((q) => {
      const first3 = /\p{L}/u.exec(q)?.[0];
      return first3 !== void 0 && RTL.test(first3) !== (t.font.direction === "rtl") && RTL.test(q) && /[A-Za-z\u00c0-\u024f\u0370-\u052f]/.test(q);
    })) approx("text-direction", at2);
    const single = t.lines <= 1 && t.text.indexOf("\n") < 0, side = alignOf(t.font);
    const tight = t.unwrapped === true && near(box.w, t.rect.w, Math.max(1, extra(t.rect.w)));
    const [before, after] = single ? endsOf(t, false) : [0, 0];
    const placed = !inFlex && single && !fill && (/^\s/.test(t.text) || before + after > 0.1);
    const word = inFlex && fill && single && !/[\s\u00ad\u200b\-\u2010-\u2014/\u2e80-\uffef]/.test(t.text) && box.w <= t.rect.w + extra(t.rect.w) && box.w >= t.rect.w - 1;
    const free = t.cut === void 0 && !t.control, hug = free && (tight || word || single && !fill && (own2 || placed || !aligned(t.font) || box.w <= t.rect.w + Math.max(1, extra(t.rect.w))));
    const x0 = hug && !inFlex ? t.rect.x : box.x, from = t.space?.from ?? (hug && !inFlex && single ? t.rect.x - (t.space?.indent ?? 0) : x0), rtl = t.font.direction === "rtl", off = side === "center" || rtl ? 0 : x0 - from;
    const indents = t.control ? [] : [...t.space?.indent ? [[0, t.space.indent]] : [], ...t.space?.indents ?? []].flatMap(([i, by]) => by - off > 0.1 ? [[i, by - off]] : []);
    const over = (inFlex || side === "left") && !hug && free && (single || !t.unwrapped) && Math.max(t.fit?.w ?? 0, t.lines > 1 ? 0 : t.rect.w) > box.w + 1;
    const as0 = hug ? t.rect.w + (side === "left" && indents.length ? Math.max(0, t.rect.x - x0) : 0) : over ? Math.max(t.fit?.w ?? 0, t.rect.w) + extra(t.rect.w) : box.w + (inFlex ? 0 : spareIn(t, box.w));
    const fitIn = (w2) => hug || !free ? {} : fitted(t, w2 - (inFlex ? before + after : 0), indents, side === "left" && !rtl && t.lines > 1 ? Math.max(0, off) : 0);
    const first2 = fitIn(as0), w = first2.said ? box.w + (inFlex ? 0 : spareFor(t, box.w)) : as0, fit = first2.said && w !== as0 ? { ...fitIn(w), said: true } : first2;
    const spare = inFlex || hug ? 0 : w - box.w, long = over && !fit.said;
    if (fit.said || long && !single && side !== "left" || free && t.fit?.parted) approx("tight-text", at2);
    const from0 = off > 0 && side === "left" && !rtl ? t.space?.joins?.flatMap(([i, by]) => by - off > 0.1 ? [[i, by - off]] : []) : void 0;
    const joins = fit.ends ? [...from0 ?? t.space?.joins ?? [], ...fit.ends.map((i) => [i, 0])] : from0;
    const { text, ...styled } = fontsOf(joins ? { ...t, space: { ...t.space, joins } } : t, at2, indents, fit.tuned), n = { text, ...styled, ...t.effects?.length ? { effects: t.effects } : {} };
    if (long) wide.add(n);
    if (t.control) {
      n.box = { w: r23(Math.max(1, box.w)), h: r23(Math.max(1, box.h)) };
      if (t.control !== "lines") {
        n.font = { ...n.font, valign: "center" };
        if ((t.words?.lines ?? 1) <= 1) n.truncate = true;
      }
      if (t.control !== "lines" && t.words && t.words.lines <= 1 && t.words.w > box.w + 0.5) {
        n.maxLines = 1;
        n.autoResize = "height";
        n.box.h = r23(t.words.h);
        if (origin) {
          n.x = r23(box.x - origin.x);
          n.y = r23(t.words.y - origin.y);
        }
        return n;
      }
      const room = spareOf(t, box), side2 = alignOf(t.font);
      if (room) n.box.w = r23(box.w + room);
      if (origin) {
        n.x = r23(box.x - (side2 === "right" ? room : side2 === "center" ? room / 2 : 0) - origin.x);
        n.y = r23(box.y - origin.y);
      }
      return n;
    }
    if (t.cut !== void 0) {
      const line = t.font.lineHeight !== null && t.font.lineHeight > 0 ? t.font.lineHeight : t.rect.h / Math.max(1, t.lines);
      n.box = { w: r23(Math.max(1, box.w)), h: r23(Math.max(1, line * t.cut)) };
      n.truncate = true;
      n.maxLines = t.cut;
      n.autoResize = "height";
      if (!inFlex && origin) {
        n.x = r23(box.x - origin.x);
        n.y = r23(box.y - origin.y);
      }
      return n;
    }
    n.box = { w: r23(Math.max(1, w)), h: r23(Math.max(1, single ? Math.max(box.h, t.rect.h) : box.h)) };
    n.autoResize = hug ? "width_and_height" : "height";
    if (!inFlex && origin) {
      n.x = r23((hug ? t.rect.x : box.x - (side === "right" ? spare : side === "center" ? spare / 2 : 0)) - origin.x);
      n.y = r23(box.y - origin.y);
    }
    return n;
  };
  const imagePaint = (img, at2) => {
    stats.images++;
    if (img.note) approx("image-fit", at2);
    const p = { type: "image", file: img.file, scaleMode: img.scaleMode };
    if (img.scaleMode === "tile" && img.scale !== void 0 && img.scale > 0) p.scale = r23(img.scale);
    return p;
  };
  const cornersOf = (r) => Array.isArray(r) ? r : [r ?? 0, r ?? 0, r ?? 0, r ?? 0];
  const beyond = (box, corners, r, own2) => {
    const most = Math.max(0, Math.min(box.w, box.h) / 2), [l, t, rt, b] = [r.x - box.x, r.y - box.y, box.x + box.w - r.x - r.w, box.y + box.h - r.y - r.h];
    const off = (x, y, c) => x < -0.5 || y < -0.5 || x < c && y < c && Math.hypot(c - x, c - y) > c + 0.5;
    return [[l, t], [rt, t], [rt, b], [l, b]].some(([x, y], i) => {
      const c = Math.min(own2[i] ?? 0, Math.min(r.w, r.h) / 2);
      return [0, 15, 30, 45, 60, 75, 90].some((d) => {
        const a = d * Math.PI / 180;
        return off(x + c * (1 - Math.cos(a)), y + c * (1 - Math.sin(a)), Math.min(corners[i] ?? 0, most));
      });
    });
  };
  const cutTo = (p, by) => {
    const x = Math.max(p.rect.x, by.rect.x), y = Math.max(p.rect.y, by.rect.y), rect = { x, y, w: Math.min(p.rect.x + p.rect.w, by.rect.x + by.rect.w) - x, h: Math.min(p.rect.y + p.rect.h, by.rect.y + by.rect.h) - y };
    if (!(rect.w > 0) || !(rect.h > 0)) return null;
    const ends = (r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]], [was, now, box] = [ends(p.rect), ends(rect), ends(by.rect)];
    const corner = (i) => {
      const [a = 0, b = 0] = now[i] ?? [], [c = 0, d = 0] = was[i] ?? [], [e = 0, f = 0] = box[i] ?? [], round = by.corners[i] ?? 0;
      return Math.max(a === c && b === d ? p.corners[i] ?? 0 : 0, Math.abs(a - e) < round && Math.abs(b - f) < round ? round : 0);
    };
    return { rect, corners: [corner(0), corner(1), corner(2), corner(3)] };
  };
  const partsIn = (el) => {
    const shaded = (rect, corners, effects) => [{ rect, corners }, ...(effects ?? []).flatMap((e) => {
      const by = e.radius + (e.spread ?? 0), grown = (c) => Math.max(0, c + by);
      return e.type === "drop_shadow" ? [{ rect: { x: rect.x + e.offset.x - by, y: rect.y + e.offset.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by }, corners: [grown(corners[0]), grown(corners[1]), grown(corners[2]), grown(corners[3])] }] : [];
    })];
    const text = (t) => [...shaded(t.space?.outer ? { ...t.rect, ...t.space.outer } : t.rect, [0, 0, 0, 0], t.effects), ...(t.paints ?? []).map((p) => ({ rect: p.rect, corners: cornersOf(p.radius) })), ...t.letter ? [{ rect: t.letter.rect, corners: cornersOf(t.letter.radius) }] : []];
    const said = (c) => {
      const t = c.text;
      if (!t) return [];
      if (!t.control && t.cut === void 0) return text(t);
      return text(t.control ? { ...t, rect: t.words ? { x: t.words.x, y: t.words.y, w: t.words.w, h: t.words.h } : contentBox(c) } : t).flatMap((p) => cutTo(p, { rect: c.rect, corners: [0, 0, 0, 0] }) ?? []);
    };
    const inside = (c) => {
      const own2 = cornersOf(c.drawn?.radius ?? c.radius), ring = c.border ? strokeRoom(c.border, void 0).outside : 0, out = [], round = (v) => v ? v + ring : 0;
      const painted = c.background !== null || c.border !== null || c.image !== null || c.backgroundImage !== null || c.layers !== void 0 || c.media !== null || c.instance !== void 0;
      if (painted) out.push(...shaded({ x: c.rect.x - ring, y: c.rect.y - ring, w: c.rect.w + 2 * ring, h: c.rect.h + 2 * ring }, [round(own2[0]), round(own2[1]), round(own2[2]), round(own2[3])], c.effects));
      if (c.instance) return [...out, ...(c.sticking ?? []).map((rect) => ({ rect, corners: [0, 0, 0, 0] }))];
      if (!c.clip) return [...out, ...partsIn(c)];
      return painted ? out : partsIn(c).flatMap((p) => cutTo(p, { rect: c.rect, corners: own2 }) ?? []);
    };
    return [...said(el), ...el.arrow ? [{ rect: el.arrow.rect, corners: cornersOf(null) }] : [], ...el.children.flatMap((k) => isEl(k) ? inside(k) : text(k))];
  };
  const reaches = (parts, el, edge = []) => {
    const [t = 0, r = 0, b = 0, l = 0] = edge, own2 = cornersOf(el.drawn?.radius ?? el.radius), in_ = (i, p, q) => Math.max(0, (own2[i] ?? 0) - Math.min(p, q));
    const box = { x: el.rect.x + l, y: el.rect.y + t, w: el.rect.w - l - r, h: el.rect.h - t - b }, corners = [in_(0, t, l), in_(1, t, r), in_(2, b, r), in_(3, b, l)];
    return parts.some((p) => beyond(box, corners, p.rect, p.corners));
  };
  const covers = (e, el, clips, parts) => {
    const by = (clips ? e.spread ?? 0 : 0) + e.radius, box = el.rect, own2 = cornersOf(el.drawn?.radius ?? el.radius), in_ = (i) => Math.max(0, (own2[i] ?? 0) - by);
    const free = { x: box.x + by + e.offset.x, y: box.y + by + e.offset.y, w: box.w - 2 * by, h: box.h - 2 * by };
    return parts.some((p) => {
      const q = cutTo(p, { rect: box, corners: own2 });
      return q !== null && q.rect.w > 0.5 && q.rect.h > 0.5 && beyond(free, [in_(0), in_(1), in_(2), in_(3)], q.rect, q.corners);
    });
  };
  const shadow = (n, el, at2, drawn, top) => {
    const inner = drawn.some((e) => e.type === "inner_shadow"), outer = drawn.some((e) => e.type === "drop_shadow"), spread = drawn.some((e) => e.spread), b = n.strokes ? el.border : null;
    const solid = b !== null && parseCssColor(b.color)?.a === 1, edge = inner ? el.insetBorder : void 0, room = strokeRoom(b, edge);
    const hides = edge !== void 0 && b?.from === "border" && solid && !el.drawn && !el.approximated?.includes("border-colors") && b.widths.every((w, i) => near(w, edge[i] ?? 0, 0.02));
    const line = inner && b !== null && b.from !== "border" && b.align === "inside", ring = outer && room.outside > 0;
    const astride = inner && b !== null && b.from !== "border" && b.align === "center";
    if (!hides) room.inside = 0;
    if (!ring) room.outside = 0;
    const parts = partsIn(el), sticking = reaches(parts, el), held = el.clip || top;
    const wants = spread || hides || ring || line && !el.overRing, clips = held || wants && !reaches(parts, el, b?.align === "outside" || b?.align === "center" ? [] : b?.widths);
    n.effects = clips ? spreadBy(drawn, room) : drawn;
    if (wants && clips && !held) {
      n.clip = true;
      SPREAD_CLIP.add(n);
    }
    if (clips && room.inside + room.outside > 0) fits.push(at2);
    if (spread && !clips) approx("shadow-spread", at2);
    if (edge ? !(hides && clips && edge.every((w) => near(w, edge[0] ?? 0, 0.02))) : astride || line && clips === (el.overRing === true)) approx("shadow-inset", at2);
    if (ring && !(clips && solid && !el.overRing)) approx("shadow-ring", at2);
    if (outer && !clips && sticking) approx("shadow-children", at2);
    if (outer && el.seeThrough) approx(el.seeThrough === "yes" ? "shadow-picture" : "shadow-picture-unread", at2);
    if (n.effects.some((e) => e.type === "inner_shadow" && covers(e, el, clips, parts))) approx("shadow-over", at2);
  };
  const look = (n, el, at2, top) => {
    const shot = el.image && el.image.from === "screenshot" || el.backgroundImage && el.backgroundImage.from === "screenshot";
    const under2 = el.moreBackgroundImages || [];
    const fills2 = [];
    const bg = hexOf(el.background);
    if (bg && !shot) fills2.push({ type: "solid", color: bg });
    if (el.layers) for (const b of [...el.layers].reverse()) fills2.push("type" in b ? b : imagePaint(b, at2));
    else {
      for (const b of [...under2].reverse()) fills2.push(imagePaint(b, at2));
      if (el.backgroundImage) fills2.push(imagePaint(el.backgroundImage, at2));
    }
    if (el.image) fills2.push(imagePaint(el.image, at2));
    if (fills2.length) n.fills = fills2;
    if (el.border && !shot) {
      const w = el.drawn?.width;
      const [t, r, b, l] = w === void 0 ? el.border.widths : [w, w, w, w];
      const color = hexOf(el.drawn ? el.drawn.color : el.border.color);
      if (color && (t > 0 || r > 0 || b > 0 || l > 0)) {
        const s = { colors: [color], align: el.border.from === "border" ? "inside" : el.border.align };
        if (t === r && t === b && t === l) s.weight = r23(t);
        else s.weights = { top: r23(t), right: r23(r), bottom: r23(b), left: r23(l) };
        n.strokes = s;
      }
    }
    const rad = el.drawn?.radius ?? el.radius;
    if (typeof rad === "number" && rad > 0) n.radius = r23(Math.min(rad, el.rect.w / 2, el.rect.h / 2));
    else if (Array.isArray(rad) && rad.some((v) => v > 0)) {
      const cap = (v) => r23(Math.min(v, el.rect.w / 2, el.rect.h / 2));
      n.radius = { tl: cap(rad[0]), tr: cap(rad[1]), br: cap(rad[2]), bl: cap(rad[3]) };
    }
    if (el.opacity < 1) n.opacity = r23(Math.max(0, el.opacity));
    if (el.clip) n.clip = true;
    const lost = [...el.unwritten ?? []];
    if (el.pictured) shots.push(at2);
    if (el.effects?.length) {
      const drawn = el.effects.filter((e) => e.type === "drop_shadow" || !(shot || el.media));
      if (drawn.length < el.effects.length && !shot) lost.push({ kind: "shadow", why: "under-picture" });
      if (drawn.length && (!fills2.length || top === "document")) lost.push({ kind: "shadow", why: "no-fill" });
      else if (drawn.length) {
        shadow(n, el, at2, drawn, top !== null);
      }
    }
    unwritten(lost, at2);
    for (const d of el.dropped) drop(d, at2);
    for (const a of el.approximated ?? []) if (!shot || !/^border-/.test(a)) approx(a, at2);
  };
  const layoutOf = (el, at2, notes) => {
    const flex = /^(inline-)?flex$/.test(el.display);
    const grid = /^(inline-)?grid$/.test(el.display);
    const pad = el.padding.some((p) => p > 0) ? el.padding.map(r23) : null;
    const gapOf = (v) => v === null ? 0 : v;
    if (flex) {
      const column = /column/.test(el.flexDirection);
      const reverse = /reverse/.test(el.flexDirection);
      const l = { display: "flex", flexDirection: column ? "column" : "row" };
      const main2 = gapOf(column ? el.rowGap : el.columnGap);
      if (main2 > 0) l.gap = r23(main2);
      if (el.flexWrap === "wrap" || el.flexWrap === "wrap-reverse") {
        l.flexWrap = "wrap";
        if (el.flexWrap === "wrap-reverse") notes.push(["wrap-reverse", at2]);
        const cross = gapOf(column ? el.columnGap : el.rowGap);
        if (cross > 0) {
          if (column) l.columnGap = r23(cross);
          else l.rowGap = r23(cross);
        }
      }
      if (pad) l.padding = pad;
      const j = el.justifyContent.replace(/^(un)?safe\s+/, "");
      const startish = j === "normal" || j === "flex-start" || j === "stretch" || j === "start" || j === "left";
      const endish = j === "flex-end" || j === "end" || j === "right";
      if (j === "center") l.justifyContent = "center";
      else if (j === "space-between" || j === "space-around" || j === "space-evenly") l.justifyContent = j;
      else if (reverse && (j === "normal" || j === "flex-start" || j === "stretch")) l.justifyContent = "flex-end";
      else if (endish && !(reverse && j === "flex-end")) l.justifyContent = "flex-end";
      else if (!startish && !endish) notes.push(["justify-content", at2]);
      const ai = el.alignItems.replace(/^(un)?safe\s+/, "");
      if (ai === "center") l.alignItems = "center";
      else if (ai === "flex-end" || ai === "end" || ai === "self-end") l.alignItems = "flex-end";
      else if (/baseline/.test(ai)) {
        if (column) notes.push(["baseline", at2]);
        else l.alignItems = "baseline";
      }
      return { layout: l, dir: column ? "column" : "row", reverse, grid: false };
    }
    if (grid) {
      const cols = el.gridColumns.length, rows = el.gridRows.length;
      const kids = el.children.filter((c) => !outOfFlow(c));
      const box = contentBox(el);
      const colGap = gapOf(el.columnGap), rowGap = gapOf(el.rowGap);
      const regular = cols >= 1 && kids.every((c, i) => {
        if (isEl(c) && c.gridPlaced) return false;
        const col = i % cols;
        const left = box.x + el.gridColumns.slice(0, col).reduce((a, b) => a + b, 0) + col * colGap;
        const track = el.gridColumns[col] || 0;
        return near(c.rect.x, left, 2) && near(c.rect.w, track, 2);
      }) && el.gridColumns.reduce((a, b) => a + b, 0) + (cols - 1) * colGap <= box.w + 0.5;
      if (!regular || cols < 1) {
        approx("grid", at2);
        return { layout: null, dir: null, reverse: false, grid: true };
      }
      if (cols === 1) {
        const l2 = { display: "flex", flexDirection: "column" };
        if (rowGap > 0) l2.gap = r23(rowGap);
        if (pad) l2.padding = pad;
        return { layout: l2, dir: "column", reverse: false, grid: true };
      }
      const l = { display: "flex", flexDirection: "row" };
      if (colGap > 0) l.gap = r23(colGap);
      if (rows > 1 || kids.length > cols) {
        l.flexWrap = "wrap";
        if (rowGap > 0) l.rowGap = r23(rowGap);
      }
      if (pad) l.padding = pad;
      return { layout: l, dir: "row", reverse: false, grid: true };
    }
    return { layout: null, dir: null, reverse: false, grid: false };
  };
  const overlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
  const overFloats = (c) => c.lifted === true || /absolute|fixed|relative|sticky/.test(c.position) || /^inline/.test(c.display);
  const floatRects = /* @__PURE__ */ new Map();
  const floatsOf = (c) => {
    if (!isEl(c)) return c.letter ? [c.letter.rect] : [];
    let rects = floatRects.get(c);
    if (!rects) floatRects.set(c, rects = floatsIn(c));
    return rects;
  };
  const floatsIn = (c) => {
    if (c.float) return [c.rect];
    if (c.instance) return c.sticking ?? [];
    const inside = c.children.flatMap(floatsOf);
    return c.clip ? inside.filter((r) => overlap(r, c.rect)).map((r) => {
      const x = Math.max(r.x, c.rect.x), y = Math.max(r.y, c.rect.y);
      return { x, y, w: Math.min(r.x + r.w, c.rect.x + c.rect.w) - x, h: Math.min(r.y + r.h, c.rect.y + c.rect.h) - y };
    }) : inside;
  };
  const under = (c, r) => isEl(c) && !c.float && !overFloats(c) && (overlap(c.rect, r) && (c.background !== null || c.border !== null || c.image !== null || c.backgroundImage !== null || c.layers !== void 0 || c.media !== null || c.instance !== void 0) || c.children.some((k) => under(k, r)));
  const raised = /* @__PURE__ */ new Set();
  const overTexts = (c) => {
    if (!isEl(c)) return c.over ? [c] : [];
    if (c.float) return [];
    return [...c.text?.over ? [c.text] : [], ...c.children.flatMap((k) => !isEl(k) && k.marker ? [k] : overTexts(k))];
  };
  const floatsOver = (list, at2) => {
    const holding = list.map(floatsOf), left = list.map((_, i) => i), out = [];
    if (!holding.some((r) => r.length)) return list;
    const drawnOver = (c, r) => {
      const t = isEl(c) ? c.text : c;
      return t !== null && t.over === true && overlap(t.rect, r) && !under(c, r);
    };
    const before = (a, b) => {
      const A = list[a], B = list[b], rects = holding[b] ?? [];
      if (!A || !B || a === b) return false;
      if ((holding[a] ?? []).some((r) => drawnOver(B, r))) return true;
      if (rects.some((r) => drawnOver(A, r))) return false;
      return rects.some((r) => under(A, r) || a < b && (holding[a] ?? []).some((q) => overlap(q, r)));
    };
    while (left.length) {
      const free = left.findIndex((b) => !left.some((a) => before(a, b)));
      if (free < 0) approx("float-order", at2);
      out.push(...left.splice(Math.max(0, free), 1));
    }
    for (const [k, i] of out.entries()) {
      const c = list[i];
      if (c && isEl(c) && !c.float && out.slice(0, k).some((o) => {
        const d = list[o];
        return o > i && d && isEl(d) && !d.float && under(c, d.rect);
      })) approx("float-order", c.path);
    }
    const last = [];
    for (const [k, i] of out.entries()) {
      const rects = holding[i] ?? [];
      if (rects.length) for (const o of out.slice(0, k)) {
        const c = list[o];
        if (c) {
          for (const t of overTexts(c)) if (rects.some((r) => overlap(t.rect, r))) {
            if (t.marker) {
              if (!raised.has(t)) {
                raised.add(t);
                last.push(t);
              }
            } else approx("float-order", isEl(c) ? c.path : at2);
          }
        }
      }
    }
    return [...out.flatMap((i) => list[i] ?? []), ...last];
  };
  const childList = (el, flex, reverse, at2, notes) => {
    const flat = [];
    const add = (c, p) => {
      if (isEl(c) && !(c.rect.w > 0.5 && c.rect.h > 0.5) && !c.text) {
        if (c.children.length) {
          if (flex) notes.push(["zero-size-wrapper", p]);
          for (const k of c.children) add(k, p);
        }
        return;
      }
      flat.push(c);
    };
    for (const c of el.children) if (isEl(c) || !raised.has(c)) add(c, isEl(c) ? c.path : at2);
    const floated = !flex && !/(flex|grid)$/.test(el.display) && flat.some((c) => isEl(c) && c.float === true || floatsOf(c).length > 0);
    const positioned = (c) => floated && isEl(c) && c.lifted === true || (flex ? outOfFlow(c) : isEl(c) && /absolute|fixed|relative|sticky/.test(c.position));
    const flow = flat.filter((c) => !positioned(c)).map((c, i) => ({ c, i }));
    if (flex) flow.sort((a, b) => (isEl(a.c) ? a.c.order : 0) - (isEl(b.c) ? b.c.order : 0) || a.i - b.i);
    const ordered = flow.map((x) => x.c), inFlow = floated ? floatsOver(ordered, at2) : ordered;
    if (reverse) inFlow.reverse();
    const out = flat.filter(positioned).map((c, i) => ({ c, i }));
    out.sort((a, b) => (isEl(a.c) ? a.c.zIndex : 0) - (isEl(b.c) ? b.c.zIndex : 0) || a.i - b.i);
    return [...inFlow, ...out.map((x) => x.c)];
  };
  const selfAlign = (src, flex, cb, isText) => {
    const row = flex.dir === "row";
    const self = src.alignSelf === "auto" || src.alignSelf === "normal" || src.alignSelf === "" ? flex.align : src.alignSelf;
    const map = (a) => a === "center" ? "center" : /end$/.test(a) ? "max" : a === "stretch" || a === "normal" ? "stretch" : "min";
    const want = map(self), base = map(flex.align);
    if (want === "stretch") {
      const full = row ? near(src.rect.h, cb.h) : near(src.rect.w, cb.w);
      return full && !(isText && row) ? "stretch" : base === "min" || base === "stretch" ? void 0 : "min";
    }
    return want !== base && !(base === "stretch" && want === "min") ? want : void 0;
  };
  const across = /* @__PURE__ */ new Map();
  const place2 = (n, src, parent, isText) => {
    const abs = outOfFlow(src);
    if (!parent.flex || abs) {
      if (parent.flex && abs) n.absolute = true;
      if (n.x === void 0) n.x = r23(src.rect.x - parent.el.rect.x);
      if (n.y === void 0) n.y = r23(src.rect.y - parent.el.rect.y);
      return n;
    }
    delete n.x;
    delete n.y;
    if (!isEl(src)) return n;
    const hugs = isText && (n.autoResize === "width_and_height" || n.widthMode === "hug" || wide.has(n));
    if (src.flexGrow > 0 && parent.flex.grow && !(hugs && parent.flex.dir === "row")) n.grow = 1;
    const a = selfAlign(src, parent.flex, contentBox(parent.el), isText);
    if (a === "stretch" && !hugs) n.alignSelf = a;
    if (!a || a === "stretch") return n;
    if (!given(true, "align " + src.path, 1)) {
      approx("align-self", src.path);
      return n;
    }
    const row = parent.flex.dir === "row", line = across.get(src) ?? (row ? { at: src.rect.y, size: src.rect.h } : { at: src.rect.x, size: src.rect.w }), box = n.box ?? { w: src.rect.w, h: src.rect.h };
    stats.frames++;
    const out = {
      name: ALIGNED,
      box: row ? { w: box.w, h: r23(Math.max(LEAST, line.size)) } : { w: r23(Math.max(LEAST, line.size)), h: box.h },
      layout: { display: "flex", flexDirection: parent.flex.dir, ...a === "min" ? {} : { alignItems: a === "center" ? "center" : "flex-end" } },
      ...n.grow ? { grow: 1 } : row ? { widthMode: "hug" } : { heightMode: "hug" },
      alignSelf: "stretch",
      children: [n]
    };
    ALIGNED_AT.set(out, row ? { y: r23(line.at - parent.el.rect.y) } : { x: r23(line.at - parent.el.rect.x) });
    return out;
  };
  const collapsed = (outer) => {
    let el = outer;
    for (; ; ) {
      const only = el.children.length === 1 ? el.children[0] : void 0;
      if (!only || !isEl(only) || hasLook(el) || padded(el) || el.text || el.media || !sameBox(only.rect, el.rect) || el.dropped.length || el.unwritten?.length || el.effects?.length) return el;
      el = only;
    }
  };
  const lineBox = (c) => {
    if (c.space?.outer) return lineBox({ ...c, rect: { ...c.rect, ...c.space.outer }, space: {} });
    if (c.box) return { x: c.rect.x, y: c.box.y, w: c.rect.w, h: c.box.h };
    const lh = c.font.lineHeight;
    const lines = Math.max(1, c.lines);
    return lh !== null && lh > 0 ? { x: c.rect.x, y: c.rect.y - (lh * lines - c.rect.h) / 2, w: c.rect.w, h: lh * lines } : c.rect;
  };
  const endRoom = (t) => t.lines > 1 && t.space?.outer === void 0 ? Math.max(0, t.space?.indent ?? 0, ...[t.space?.gaps, t.space?.joins, t.space?.indents].flatMap((l) => (l ?? []).map(([, by]) => by))) : 0;
  const roomy = (t, r) => {
    if (!t.room || t.cut !== void 0 || !t.room.float && (t.lines < 2 || t.unwrapped)) return r;
    const left = Math.max(0, r.x - t.room.x), right = Math.max(0, t.room.x + t.room.w - r.x - r.w), align = alignOf(t.font);
    if (align !== "left" && Math.abs(align === "center" ? left - right : right) <= endRoom(t) + 0.5) return { ...r, x: t.room.x, w: t.room.w };
    if (align === "center") {
      const side = Math.min(left, right);
      return { ...r, x: r.x - side, w: r.w + 2 * side };
    }
    return align === "right" ? { ...r, x: r.x - left, w: r.w + left } : { ...r, w: r.w + right };
  };
  const runBox = (c) => roomy(c, lineBox(c));
  const linesBox = (t, box) => {
    const lines = t.mixed && !t.box && t.font.lineHeight !== null && t.rect.h > t.font.lineHeight * Math.max(1, t.lines) ? t.rect : lineBox(t);
    const down = Math.abs(box.h - lines.h) > 1.5 && Math.abs(lines.y - box.y) > 1.5;
    const align = t.lines > 1 && t.cut === void 0 ? alignOf(t.font) : null;
    const off = align === null ? 0 : align === "center" ? lines.x + lines.w / 2 - box.x - box.w / 2 : align === "right" ? lines.x + lines.w - box.x - box.w : lines.x - box.x;
    const floated = t.room?.float !== void 0 && t.cut === void 0 && (t.room.x > box.x + 0.5 || t.room.x + t.room.w < box.x + box.w - 0.5);
    const across2 = floated || Math.abs(off) > 1.5 + (align === "left" ? 0 : endRoom(t)) && lines.w < box.w - 1.5;
    if (!down && !across2) return box;
    const wide2 = across2 ? roomy(t, lines) : box;
    return { x: wide2.x, y: down ? lines.y : box.y, w: across2 ? Math.max(Math.ceil(lines.w), wide2.w) : box.w, h: down ? lines.h : box.h };
  };
  const textBox = (el, inFlex) => {
    if (el.text === null || hasLook(el) || padded(el) || el.media || el.arrow) return null;
    const lines = linesBox(el.text, el.rect);
    return lines === el.rect || !inFlex && el.text.room?.float && lines.y === el.rect.y && lines.h === el.rect.h ? lines : el.display === "inline" ? el.rect : null;
  };
  const asText = (el) => textBox(el, true) !== null;
  const innerOf = (el, l, strokesIn) => {
    const [pt = 0, pr = 0, pb = 0, pl = 0] = l.padding || [];
    const b = strokesIn && el.border ? el.border.widths : [0, 0, 0, 0];
    const bt = b[0] || 0, br = b[1] || 0, bb = b[2] || 0, bl = b[3] || 0;
    return { x: el.rect.x + bl + pl, y: el.rect.y + bt + pt, w: el.rect.w - bl - br - pl - pr, h: el.rect.h - bt - bb - pt - pb };
  };
  const growFits = (el, l, flow, row, strokesIn) => {
    const growers = flow.filter((c) => isEl(c) && c.flexGrow > 0);
    if (!growers.length) return true;
    if (l.flexWrap === "wrap") return false;
    const size2 = (c) => {
      const r = isEl(c) ? c.rect : runBox(c);
      return row ? r.w : r.h;
    };
    const inner = innerOf(el, l, strokesIn);
    const used = flow.reduce((a, c) => a + size2(c), 0) + (l.gap || 0) * (flow.length - 1);
    const sizes = growers.map(size2);
    return near(used, row ? inner.w : inner.h) && Math.max(...sizes) - Math.min(...sizes) <= 1;
  };
  const reproduces = (el, l, flow, flex, strokesIn) => {
    const row = flex.dir === "row";
    const inner = innerOf(el, l, strokesIn);
    const cb = contentBox(el);
    const layoutAlign = l.alignItems === "center" ? "center" : l.alignItems === "flex-end" ? "max" : l.alignItems === "baseline" ? "baseline" : "min";
    const items = flow.map((c) => {
      const rect = isEl(c) ? c.rect : runBox(c);
      const align = isEl(c) ? selfAlign(c, flex, cb, asText(collapsed(c))) ?? layoutAlign : layoutAlign;
      return { main: row ? rect.x : rect.y, size: row ? rect.w : rect.h, cross: row ? rect.y : rect.x, csize: row ? rect.h : rect.w, align, el: isEl(c) ? c : null };
    });
    const start = row ? inner.x : inner.y, avail = row ? inner.w : inner.h;
    const cStart = row ? inner.y : inner.x, cAvail = row ? inner.h : inner.w;
    const gap = l.gap || 0, crossGap = (row ? l.rowGap : l.columnGap) || 0;
    const wrap = l.flexWrap === "wrap";
    const lines = [];
    let cursor = 0;
    for (const it of items) {
      const line = lines[lines.length - 1];
      if (!line || wrap && cursor + gap + it.size > avail + 0.5) {
        lines.push([it]);
        cursor = it.size;
      } else {
        line.push(it);
        cursor += gap + it.size;
      }
    }
    let lineStart = cStart;
    for (const line of lines) {
      const n = line.length, sum = line.reduce((a, it) => a + it.size, 0);
      const free = avail - sum - gap * (n - 1);
      const j = l.justifyContent;
      let at2 = start, step = gap;
      if (j === "flex-end") at2 += free;
      else if (j === "center") at2 += free / 2;
      else if (j === "space-between") step = n > 1 ? (avail - sum) / (n - 1) : 0;
      else if (j === "space-around") {
        step = (avail - sum) / n;
        at2 += step / 2;
      } else if (j === "space-evenly") {
        step = (avail - sum) / (n + 1);
        at2 += step;
      }
      const lineSize = wrap ? Math.max(...line.map((it) => it.csize)) : cAvail;
      for (const it of line) {
        if (!near(it.main, at2)) return false;
        at2 += it.size + step;
        const want = it.align === "center" ? lineStart + (lineSize - it.csize) / 2 : it.align === "max" ? lineStart + lineSize - it.csize : lineStart;
        if (!near(it.cross, want)) return false;
        if (it.el) across.set(it.el, { at: lineStart, size: lineSize });
      }
      lineStart += lineSize + crossGap;
    }
    return true;
  };
  const manyLines = (flow, row) => {
    const rs = flow.map((c) => isEl(c) ? c.rect : runBox(c));
    if (rs.length < 2) return false;
    const starts = rs.map((r) => row ? r.y : r.x), ends = rs.map((r) => row ? r.y + r.h : r.x + r.w);
    return Math.max(...starts) >= Math.min(...ends) - 0.5;
  };
  const beside = (t) => {
    const [l, r] = endsOf(t, true);
    return l + r + (t.lines <= 1 && alignOf(t.font) === "left" ? t.space?.indent ?? 0 : 0);
  };
  const crowded = (el, l, flow, grid, grows) => {
    if (flow.length < 2) return false;
    if (grid) return true;
    if (l.flexWrap === "wrap") {
      const avail = contentBox(el).w, gap = l.gap ?? 0;
      let used = 0, texts2 = 0, n = 0, more = 0;
      for (const c of flow) {
        const w = isEl(c) ? c.rect.w : runBox(c).w;
        if (n && used + gap + w > avail + 0.5) used = texts2 = n = more = 0;
        used += (n++ ? gap : 0) + w;
        const own2 = isEl(c) ? asText(collapsed(c)) ? collapsed(c).text : null : c;
        if (own2 && w <= own2.rect.w + beside(own2) + 1) {
          texts2++;
          more += Math.max(1, extra(w));
        }
        if (n > 1 && texts2 && used + more > avail) return true;
      }
      return false;
    }
    const less = flow.reduce((a, c) => {
      const own2 = isEl(c) ? c.flexGrow > 0 ? null : asText(collapsed(c)) ? collapsed(c).text : null : c, w = own2 ? own2.rect.w + beside(own2) : 0;
      return own2 && (isEl(c) ? c.rect.w : w) <= w + 1 ? a + Math.ceil(w + extra(w)) - w : a;
    }, 0);
    const full = (c) => !c.instance && (c.text !== null && fills(c.text, linesBox(c.text, contentBox(c)).w - less) || c.children.some((k) => isEl(k) ? full(k) : fills(k, runBox(k).w - less)));
    return grows && flow.some((c) => isEl(c) && c.flexGrow > 0 && full(c));
  };
  const fitRow = (n, kids) => {
    const l = n.layout, k = n.strokesInLayout ? n.strokes : void 0, [, pr = 0, , pl = 0] = l?.padding ?? [];
    if (l?.flexWrap !== "wrap" || !n.box) return;
    const cents = (v) => Math.round(v * 100), side = k?.weight ?? 0, room = cents(n.box.w) - cents(pr) - cents(pl) - cents(k?.weights?.right ?? side) - cents(k?.weights?.left ?? side), gap = cents(l.gap ?? 0);
    let line = [], used = 0;
    const close = () => {
      const over = used - room + (line.some((i) => i.w % 100 !== 0) ? 1 : 0), widest = line.filter((i) => i.k.autoResize !== "width_and_height" && i.k.widthMode === void 0).sort((a, b) => Number(b.w % 100 !== 0) - Number(a.w % 100 !== 0) || b.w - a.w)[0];
      if (over > 0 && over <= 1.5 * line.length + 4 && line.length > 1 && widest?.k.box) widest.k.box = { ...widest.k.box, w: (widest.w - over) / 100 };
      line = [];
      used = 0;
    };
    for (const c of kids) {
      if (c.absolute || !c.box) continue;
      const w = cents(c.box.w);
      if (line.length && used + gap + w > room + 50) close();
      used += (line.length ? gap : 0) + w;
      line.push({ w, k: c });
    }
    close();
  };
  const nodeOf = (outer, parent) => {
    const el = parent ? collapsed(outer) : outer;
    const at2 = el.path;
    const pf = parent ? parent.flex : null;
    const inFlex = pf !== null && !/absolute|fixed/.test(outer.position);
    const grows = inFlex && pf !== null && outer.flexGrow > 0 && pf.grow === true && pf.dir === "row";
    const stretched = inFlex && parent !== null && pf !== null && pf.dir === "column" && near(outer.rect.w, contentBox(parent.el).w) && (outer.alignSelf === "stretch" || (outer.alignSelf === "auto" || outer.alignSelf === "normal") && (pf.align === "normal" || pf.align === "stretch"));
    if (el.instance) {
      stats.instances++;
      const n2 = { component: el.instance.component, name: el.instance.name, box: { w: r23(Math.max(0.01, el.rect.w)), h: r23(Math.max(0.01, el.rect.h)) } };
      if (Object.keys(el.instance.props).length) n2.props = { ...el.instance.props };
      if (el.opacity < 1) n2.opacity = r23(Math.max(0, el.opacity));
      unwritten(el.unwritten ?? [], at2);
      pagePaths.set(n2, at2);
      if (parent) return place2(n2, outer, parent, false);
      texts.set(n2, { path: at2 });
      n2.x = 0;
      n2.y = 0;
      stats.frames++;
      return { name: el.name, box: { w: r23(Math.max(0.01, el.rect.w)), h: r23(Math.max(0.01, el.rect.h)) }, children: [n2] };
    }
    const alone = parent ? textBox(el, inFlex) : null;
    if (parent && alone && el.text) {
      const wider = inFlex && el.rect.w > el.text.rect.w + beside(el.text) + 1;
      const t = textNode(el.text, alone, inFlex ? null : parent.el.rect, inFlex, grows || stretched || wider, at2);
      const held = inFlex && pf?.held === true && t.autoResize === "width_and_height", ends = inFlex && !held ? endsGiven(el.text, t.autoResize === "width_and_height", pf?.dir === "row", at2) : [0, 0];
      const from = { x: parent.el.rect.x + (t.x ?? 0), y: parent.el.rect.y + (t.y ?? 0) }, full = inFlex || t.autoResize !== "width_and_height" && near(t.box?.w ?? 0, el.rect.w, extra(el.rect.w) + 0.1);
      const behind = behindOf(el.text, inFlex || !full ? el.rect : from, at2);
      const n2 = held || pf?.dir === "row" && wide.has(t) ? heldIn(t, el.name, el.rect, held ? el.text.rect.x - el.rect.x : 0, 0, behind) : !(ends[0] + ends[1]) && !behind.length ? t : full ? framed(t, el.name, inFlex ? el.rect : { w: t.box?.w ?? el.rect.w, h: el.rect.h }, ends, behind) : heldIn(t, el.name, el.rect, from.x - el.rect.x, from.y - el.rect.y, behind);
      if (n2 !== t && el.text.of) texts.set((n2.children ?? []).find((c) => c.text !== void 0) ?? n2, el.text.of);
      pagePaths.set(n2, at2);
      if (el.opacity < 1) n2.opacity = r23(el.opacity);
      unwritten([...el.unwritten ?? [], ...el.effects?.length ? [{ kind: "shadow", why: "no-fill" }] : []], at2);
      for (const d of el.dropped) drop(d, at2);
      const lh = Math.max(el.text.font.lineHeight ?? 0, ...(el.text.runs ?? []).map((q) => q.font?.lineHeight ?? 0)), tall = n2.heightMode === "hug" && el.rect.h > (lh > 0 ? lh * Math.max(1, el.text.lines) : lineBox(el.text).h) + 1;
      if (tall) delete n2.heightMode;
      return place2(n2, outer, parent, !held && !(tall && n2.widthMode === void 0));
    }
    const n = { name: el.name, box: { w: r23(Math.max(0.01, el.rect.w)), h: r23(Math.max(0.01, el.rect.h)) } };
    stats.frames++;
    pagePaths.set(n, at2);
    look(n, el, at2, parent ? null : doc.document ? "document" : "element");
    if (el.media && !el.image) drop("image", at2);
    const none = { layout: null, dir: null, reverse: false, grid: false };
    const notes = [];
    const cb0 = contentBox(el), at0 = el.text?.control ? wordsBox(el, el.text) : null;
    const words = at0 && el.text ? { box: at0.box, t: at0.align ? { ...el.text, font: { ...el.text.font, textAlign: at0.align } } : el.text } : null;
    if (at0?.over) approx("control-overflow", at2);
    let lay = el.media || !parent && doc.document || words && (spareOf(words.t, words.box) > 0 || !(near(words.box.x, cb0.x, 0.05) && near(words.box.y, cb0.y, 0.05) && near(words.box.w, cb0.w, 0.05))) ? none : layoutOf(el, at2, notes);
    const strokesIn = lay.layout !== null && el.border !== null && el.border.from === "border" && el.border.widths.some((w) => w > 0) && !(el.image && el.image.from === "screenshot" || el.backgroundImage && el.backgroundImage.from === "screenshot");
    let self = { el, flex: lay.dir ? { dir: lay.dir, align: lay.grid ? "flex-start" : el.alignItems.replace(/^(un)?safe\s+/, ""), wrap: lay.layout?.flexWrap === "wrap" } : null };
    let list = el.text || el.media ? [] : childList(el, self.flex !== null, lay.reverse, at2, notes);
    if (lay.layout && self.flex && !el.text && !el.media) {
      const flow = list.filter((c) => !outOfFlow(c));
      const flex = self.flex, own2 = flow.map((c) => isEl(c) ? selfAlign(c, flex, contentBox(el), asText(collapsed(c))) : void 0), one = own2[0];
      if (one !== void 0 && one !== "stretch" && own2.every((a) => a === one)) {
        delete lay.layout.alignItems;
        if (one !== "min") lay.layout.alignItems = one === "center" ? "center" : "flex-end";
        self.flex = { ...flex, align: one === "min" ? "flex-start" : one === "center" ? "center" : "flex-end" };
      }
      const why2 = lay.reverse && lay.layout.flexWrap === "wrap" && manyLines(flow, self.flex.dir === "row") ? "reverse-wrap" : !reproduces(el, lay.layout, flow, self.flex, strokesIn) ? lay.grid ? "grid" : "flex" : null;
      if (why2) {
        approx(why2, at2);
        lay = none;
        self = { el, flex: null };
        notes.length = 0;
        list = childList(el, false, false, at2, notes);
      } else if (self.flex) {
        self.flex.grow = growFits(el, lay.layout, flow, self.flex.dir === "row", strokesIn);
        if (!self.flex.grow) approx("flex-grow", at2);
        if (self.flex.dir === "row" && crowded(el, lay.layout, flow, lay.grid, self.flex.grow)) {
          self.flex.held = given(true, "row " + at2, flow.filter((c) => !isEl(c) || asText(collapsed(c))).length);
          if (!self.flex.held) approx("tight-text", at2);
        }
      }
    }
    const row = lay.dir === "row" && !lay.grid;
    if (el.text && lay.layout && self.flex && !el.text.control) {
      const cb = contentBox(el), lb = linesBox(el.text, cb);
      const wide2 = el.text.lines > 1 || el.text.cut !== void 0 || !row && aligned(el.text.font);
      const item = { ...el.text, rect: { x: wide2 ? lb.x : el.text.rect.x, y: lb.y, w: wide2 ? lb.w : el.text.rect.w, h: Math.min(lb.h, runBox(el.text).h) }, font: { ...el.text.font, lineHeight: null } };
      if (!reproduces(el, lay.layout, [item], self.flex, strokesIn)) {
        approx(lay.grid ? "grid" : "flex", at2);
        lay = none;
        self = { el, flex: null };
        notes.length = 0;
      }
    }
    for (const [kind, p] of notes) approx(kind, p);
    if (lay.layout) {
      n.layout = lay.layout;
      if (strokesIn && el.drawn?.width !== void 0 && el.border) {
        const p = lay.layout.padding || [], w = el.drawn.width;
        const [t, r, b, l] = el.border.widths;
        const rest = (i, side) => r23(Math.max(0, (p[i] || 0) + side - w));
        n.layout = { ...lay.layout, padding: [rest(0, t), rest(1, r), rest(2, b), rest(3, l)] };
        if (w > 0) n.strokesInLayout = true;
      } else if (strokesIn) n.strokesInLayout = true;
    }
    const kids = [];
    if (el.text) {
      const cb = contentBox(el);
      const t = textNode(words ? words.t : el.text, words ? words.box : linesBox(el.text, cb), self.flex ? null : el.rect, self.flex !== null, false, at2, row);
      const ends = self.flex ? endsGiven(el.text, t.autoResize === "width_and_height", false, at2) : [0, 0], behind = behindOf(el.text, el.rect, at2), room = ends[0] + ends[1] ? framed(t, WORDS, linesBox(el.text, cb), ends, []) : t;
      if (el.text.of) texts.set((room.children ?? []).find((c) => c.text !== void 0) ?? room, el.text.of);
      kids.push(...self.flex ? aside(behind) : behind, room);
    } else if (!el.media) {
      for (const c of list) {
        if (isEl(c)) {
          const k = nodeOf(c, self);
          if (k) kids.push(k);
        } else {
          const box = runBox(c), on = c.letter && (c.letter.background !== null || c.letter.border !== null) ? c.letter : null;
          const t = { ...c, rect: lineBox(c) }, k = textNode(t, box, on ? on.rect : self.flex ? null : el.rect, self.flex !== null && !on, false, at2);
          if (c.of) texts.set(k, c.of);
          if (on) {
            const fill = hexOf(on.background), line = hexOf(on.border?.color ?? null), [top, right, bottom, left] = on.border?.widths ?? [0, 0, 0, 0];
            stats.frames++;
            const boxed = {
              name: "first-letter",
              box: { w: r23(on.rect.w), h: r23(on.rect.h) },
              x: r23(on.rect.x - el.rect.x),
              y: r23(on.rect.y - el.rect.y),
              ...fill ? { fills: [{ type: "solid", color: fill }] } : {},
              ...line ? { strokes: { colors: [line], align: "inside", weights: { top: r23(top), right: r23(right), bottom: r23(bottom), left: r23(left) } } } : {},
              ...on.radius > 0 ? { radius: r23(Math.min(on.radius, on.rect.w / 2, on.rect.h / 2)) } : {},
              children: [k]
            };
            if (c.of) texts.set(boxed, c.of);
            kids.push(boxed);
            continue;
          }
          const inFlow = self.flex !== null && !c.marker, held = inFlow && self.flex?.held === true && k.autoResize === "width_and_height", ends = inFlow && !held ? endsGiven(t, k.autoResize === "width_and_height", self.flex?.dir === "row", at2) : [0, 0], behind = behindOf(c, el.rect, at2);
          const item = held ? heldIn(k, WORDS, box, t.rect.x - box.x, 0, []) : ends[0] + ends[1] ? framed(k, WORDS, box, ends, []) : k;
          if (item !== k && c.of) {
            texts.delete(k);
            texts.set((item.children ?? []).find((x) => x.text !== void 0) ?? item, c.of);
          }
          place2(item, { ...c, rect: box }, self, true);
          kids.push(...self.flex ? aside(behind) : behind, item);
        }
      }
      if (lay.dir === "row") fitRow(n, kids);
    }
    if (el.arrow) {
      const { rect, image } = el.arrow;
      stats.frames++;
      kids.push({ name: el.tag === "textarea" ? HANDLE : ARROW, box: { w: r23(rect.w), h: r23(rect.h) }, x: r23(rect.x - el.rect.x), y: r23(rect.y - el.rect.y), ...self.flex ? { absolute: true } : {}, fills: [imagePaint(image, at2)] });
    }
    if (kids.length) n.children = kids;
    if (parent && !kids.length && !n.fills && !n.strokes && !inFlex) {
      stats.frames--;
      return null;
    }
    return parent ? place2(n, outer, parent, false) : n;
  };
  const root = nodeOf(doc.root, null) || { box: { w: 1, h: 1 } };
  root.name = doc.name + " @" + doc.width;
  root.key = "capture:" + doc.name + "@" + doc.width;
  root.box = { w: r23(Math.max(1, doc.root.rect.w)), h: r23(Math.max(1, doc.root.rect.h)) };
  const first = root.fills && root.fills[0];
  if (!first || first.type !== "solid") root.fills = [{ type: "solid", color: hexOf(doc.background) || "#ffffff" }, ...root.fills || []];
  root.clip = true;
  stats.depth = depthOf(root);
  stats.nodes = countNodes(root);
  if (stats.nodes > MAX_TREE_NODES) return { ok: false, error: `the capture at ${doc.width} px is ${stats.nodes} nodes, more than the ${MAX_TREE_NODES} one spec may hold`, stats };
  if (stats.depth > MAX_TREE_DEPTH) return { ok: false, error: `the capture at ${doc.width} px nests ${stats.depth} levels deep, more than the ${MAX_TREE_DEPTH} one spec may`, stats };
  const paths = [], textOf = [];
  const seen = /* @__PURE__ */ new Set();
  const pre = (n, p) => {
    paths.push(p !== void 0 && !seen.has(p) ? p : null);
    textOf.push(texts.get(n) ?? null);
    if (p !== void 0) seen.add(p);
    for (const c of n.children || []) pre(c, pagePaths.get(c));
  };
  pre(root, doc.root.path);
  return { ok: true, spec: root, stats, candidates: candidatesOf(root, doc.name, (n) => pagePaths.get(n)), paths, textOf, why, shots, fits };
}
var MAX_CANDIDATES2 = 20;
var ENDS = /* @__PURE__ */ new WeakMap();
var SPREAD_CLIP = /* @__PURE__ */ new WeakSet();
var ALIGNED_AT = /* @__PURE__ */ new WeakMap();
var alignedAt = (n) => ALIGNED_AT.get(n);
var endsWritten = (n) => ENDS.get(n);
var BEHIND = /* @__PURE__ */ new WeakSet();
var shownIn = (n) => (n.children || []).filter((c) => !BEHIND.has(c));
function signatureOf(n, memo) {
  const known = memo.get(n);
  if (known !== void 0) return known;
  let sig;
  if (n.component !== void 0) sig = "I(" + n.component + ")";
  else if (n.text !== void 0) {
    const f = n.font || {};
    sig = "T(" + [f.family || "", f.weight || "", f.size !== void 0 ? String(f.size) : ""].join("|") + ")";
  } else {
    const l = n.layout;
    const lay = l && l.display === "flex" ? (l.flexDirection === "column" ? "col" : "row") + (l.flexWrap ? "+wrap" : "") : "none";
    const paints = (n.fills || []).map((p) => p.type).join(",");
    const look = [lay, paints, n.strokes ? "s" : "", n.radius !== void 0 ? "r" : "", n.clip && !SPREAD_CLIP.has(n) ? "c" : "", n.effects ? "e" : ""].join(";");
    sig = "F(" + look + ")[" + shownIn(n).map((c) => signatureOf(c, memo)).join(",") + "]";
  }
  memo.set(n, sig);
  return sig;
}
function candidatesOf(root, page, pathOf) {
  const memo = /* @__PURE__ */ new Map();
  const parentOf = /* @__PURE__ */ new Map();
  const order = [];
  const bySig = /* @__PURE__ */ new Map();
  const visit = (n) => {
    order.push(n);
    for (const c of n.children || []) {
      parentOf.set(c, n);
      visit(c);
    }
  };
  visit(root);
  for (const n of order) {
    if (n === root || n.component !== void 0 || n.text !== void 0 || !(n.children || []).length) continue;
    const sig = signatureOf(n, memo);
    const list = bySig.get(sig) || [];
    list.push(n);
    bySig.set(sig, list);
  }
  const repeated = [...bySig.values()].filter((l) => l.length >= 2).map((l) => ({ occ: l, nodes: countNodes(l[0] || {}) })).filter((c) => c.nodes >= 2);
  repeated.sort((a, b) => b.nodes - a.nodes || order.indexOf(a.occ[0] || {}) - order.indexOf(b.occ[0] || {}));
  const kept = [];
  const inside = (n, of) => {
    for (let p = parentOf.get(n); p; p = parentOf.get(p)) if (of.has(p)) return true;
    return false;
  };
  for (const c of repeated) {
    const bigger = new Set(kept.flatMap((k) => k.occ));
    if (c.occ.every((n) => inside(n, bigger))) continue;
    kept.push(c);
  }
  kept.sort((a, b) => b.nodes * b.occ.length - a.nodes * a.occ.length || order.indexOf(a.occ[0] || {}) - order.indexOf(b.occ[0] || {}));
  return kept.slice(0, MAX_CANDIDATES2).map((c, i) => {
    const first = c.occ[0] || {};
    const label = (first.name || "frame").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "frame";
    const name = page + " " + (first.name || "frame") + " " + (i + 1);
    const paths = c.occ.map(pathOf).filter((p) => p !== void 0).slice(0, SAMPLES);
    return { name, slug: i + 1 + "-" + label, count: c.occ.length, nodes: c.nodes, paths, spec: componentSpecOf(c.occ, name) };
  });
}
function componentSpecOf(occ, name) {
  const first = occ[0] || {};
  const spec = JSON.parse(JSON.stringify(first));
  for (const k of ["x", "y", "absolute", "grow", "alignSelf", "key", "handle"]) delete spec[k];
  if (spec.widthMode === "fill") delete spec.widthMode;
  if (spec.heightMode === "fill") delete spec.heightMode;
  spec.type = "COMPONENT";
  spec.name = name;
  const props = {};
  let n = 0;
  const walk = (copy2, all) => {
    if (copy2.text !== void 0) {
      if (all.some((o) => o.text !== copy2.text)) {
        const prop = "Text " + ++n;
        props[prop] = { type: "TEXT", default: copy2.text };
        copy2.name = prop;
        copy2.propRefs = { characters: prop };
        delete copy2.runs;
      }
      return;
    }
    const own2 = all[0]?.children || [], kids = (copy2.children || []).filter((_, i) => {
      const o = own2[i];
      return !o || !BEHIND.has(o);
    });
    kids.forEach((c, i) => walk(c, all.map((o) => shownIn(o)[i] || {})));
    if (kids.some((c) => c.propRefs?.characters !== void 0)) copy2.children = kids;
  };
  walk(spec, occ);
  if (n) spec.props = props;
  return spec;
}
function depthOf(n) {
  return (n.children || []).reduce((d, c) => Math.max(d, 1 + depthOf(c)), 0);
}
function countNodes(n) {
  return 1 + (n.children || []).reduce((s, c) => s + countNodes(c), 0);
}
function checkCaptured(spec, idOf) {
  const filled = mapImagePaints(spec, "tree", (p) => {
    const id = typeof p.file === "string" ? idOf(p.file) : null;
    return id ? { ...p, image: id } : null;
  });
  return checkTree(filled).problems;
}

// design-to-code/map-props.ts
var propBase = (k) => String(k).split("#")[0] ?? "";
var keysOfBase = (raw, base) => Object.keys(raw || {}).filter((k) => propBase(k) === base).sort();
var isWholeKey = (k) => /#\d+:\d+$/.test(k);

// design-to-code/code-usage.ts
var isPlaceholderModule = (module) => !module || /^TODO/.test(module);
var KEY_40_HEX = /^[0-9a-f]{40}$/i;
function componentRef(entry) {
  const f = entry.figma;
  if (f.key && KEY_40_HEX.test(f.key)) return f.key;
  return f.id || f.name;
}
function writeName(entry, key) {
  const isAxis = (k) => entry.props?.[k]?.kind === "enum";
  if (isWholeKey(key) && !isAxis(key)) return key;
  const base = propBase(key), others = keysOfBase(entry.props, base).filter((k) => k !== key);
  if (!others.length) return base;
  return key === base && isAxis(key) && others.every((k) => isWholeKey(k) && !isAxis(k)) ? base : null;
}
function figmaUsageOf(entry, codeProps, text, codeName, slots) {
  const warnings = [];
  const warn = (w) => {
    warnings.push(w);
  };
  const name = entry.figma.name;
  const props = nullProto();
  const rows = [];
  const untold = /* @__PURE__ */ new Map();
  for (const [key, p] of Object.entries(entry.props || {})) {
    const as = writeName(entry, key);
    if (as !== null) rows.push({ base: as, p });
    else untold.set(propBase(key), [...untold.get(propBase(key)) ?? [], key]);
  }
  for (const [base, keys] of untold) {
    const all = keysOfBase(entry.props, base), quoted = (l) => l.map((k) => `'${k}'`).join(", ");
    warn({ code: "ambiguous-prop", prop: base, message: `'${name}' has ${all.length === 2 ? "two" : all.length} props with base name '${base}' (${quoted(all)}): ${keys.length === all.length ? "" : `${quoted(keys)} `}not written` });
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(codeProps, k);
  const fromCode = /* @__PURE__ */ new Set();
  for (const { base, p } of rows) {
    if (p.kind === "instance") {
      const prop = p.codeProp ?? p.slot;
      if (!slots) {
        warn({ code: "slot-not-written", prop: base, message: `'${name}'.${base} is an instance prop (a slot): what fills it is not read here, so it is left as it is` });
        continue;
      }
      if (prop === void 0) {
        warn({ code: "no-slot-name", prop: base, message: `'${name}'.${base} is an instance prop with neither slot nor codeProp: left as it is` });
        continue;
      }
      const code = Object.prototype.hasOwnProperty.call(slots.given, prop) ? slots.given[prop] : void 0;
      if (code === void 0 || code === "") {
        warn({ code: "slot-not-written", prop: base, message: `'${name}'.${base}: the code puts no component in ${prop}: left as it is (the component's default shows)` });
        continue;
      }
      const hit = slots.index.get(code);
      if (hit && "entry" in hit) {
        props[base] = componentRef(hit.entry);
        continue;
      }
      warn({ code: "slot-not-written", prop: base, message: hit ? `'${name}'.${base}: ${code} in ${prop} is the code target of ${hit.ambiguous.length} map entries (${hit.ambiguous.slice(0, 3).map((x) => x.figma.name).join(", ")}): left as it is` : `'${name}'.${base}: ${code} in ${prop} is a code component the map does not name: left as it is (map it to its Figma component)` });
      continue;
    }
    const given = has(p.codeProp) ? codeProps[p.codeProp] : void 0;
    if (p.kind === "enum") {
      const table = p.values || {};
      const options = Object.keys(table);
      if (given === void 0) {
        const silent = options.filter((o) => table[o] === null || p.omitDefault === true && p.default !== void 0 && String(p.default) === o);
        const one = silent[0];
        if (silent.length === 1 && one !== void 0) props[base] = one;
        else if (silent.length > 1) warn({ code: "ambiguous-variant-value", prop: base, message: `'${name}'.${base}: no code prop ${p.codeProp} is what ${silent.length} options stand for (${silent.slice(0, 3).join(", ")}): not written, the component's default shows` });
        continue;
      }
      const hits = options.filter((o) => table[o] === given);
      if (hits.length === 1 && hits[0] !== void 0) {
        props[base] = hits[0];
        fromCode.add(base);
        continue;
      }
      if (hits.length > 1) {
        warn({ code: "ambiguous-variant-value", prop: base, message: `'${name}'.${base}: the code value ${JSON.stringify(given)} is what ${hits.length} options map to (${hits.slice(0, 3).join(", ")}): not written, the component's default shows` });
        continue;
      }
      warn({ code: "unmapped-variant-value", prop: base, message: `'${name}'.${base}: the code value ${JSON.stringify(given)} is in none of the map's values: not written, the component's default shows` });
      continue;
    }
    if (p.kind === "boolean") {
      if (given === void 0) {
        if (p.omitDefault === true && p.default !== void 0) props[base] = p.default;
        continue;
      }
      if (typeof given !== "boolean") {
        warn({ code: "prop-value-mismatch", prop: base, message: `'${name}'.${base} is mapped as a boolean but the code's ${p.codeProp} is ${JSON.stringify(given)}: not written` });
        continue;
      }
      props[base] = given;
      fromCode.add(base);
      continue;
    }
    if (given === void 0) {
      if (p.codeProp === "children" && text !== void 0 && text !== "") props[base] = text;
      continue;
    }
    if (typeof given === "boolean") {
      warn({ code: "prop-value-mismatch", prop: base, message: `'${name}'.${base} is mapped as a string but the code's ${p.codeProp} is ${JSON.stringify(given)}: not written` });
      continue;
    }
    props[base] = String(given);
    fromCode.add(base);
  }
  if (codeName !== void 0) {
    const bare = codeName.indexOf("#") >= 0 ? codeName.slice(codeName.lastIndexOf("#") + 1) : codeName;
    const mod = codeName.indexOf("#") >= 0 ? codeName.slice(0, codeName.lastIndexOf("#")) : null;
    const names = (c) => c.export === bare && (mod === null || c.module === mod);
    const hits = (entry.variantOverrides || []).filter((o) => names(o.code));
    const first = hits[0];
    if (hits.length > 1) warn({ code: "ambiguous-variant-override", message: `${hits.length} variantOverrides of '${name}' name the code target ${codeName}: their variant values are not written` });
    else if (first && !names(entry.code)) {
      for (const [key, want] of Object.entries(first.when)) {
        const mapped = entry.props !== void 0 && Object.hasOwn(entry.props, key);
        const k = mapped ? writeName(entry, key) : isWholeKey(key) ? key : propBase(key);
        if (k === null) continue;
        const alone = !mapped && !fromCode.has(k) && keysOfBase(first.when, propBase(key)).length === 1;
        const said = (alone ? [...fromCode].find((x) => propBase(x) === propBase(key)) : void 0) ?? k;
        const had = Object.prototype.hasOwnProperty.call(props, said) ? props[said] : void 0;
        if (fromCode.has(said) && had !== void 0 && String(had) !== want) {
          warn({ code: "conflicting-code-prop", prop: k, message: `'${name}'.${k}: the element's code props say '${String(had)}', the variantOverride for ${codeName} says '${want}': the code props' value is written` });
          continue;
        }
        if (said === k) props[k] = want;
      }
    }
  }
  return { component: componentRef(entry), props, warnings };
}
function mapEntriesByCode(map) {
  const by = /* @__PURE__ */ new Map();
  const put2 = (k, e) => {
    const list = by.get(k) ?? [];
    if (list.indexOf(e) < 0) list.push(e);
    by.set(k, list);
  };
  for (const e of Object.values(map.components || {})) {
    if (e.status === "deprecated") continue;
    for (const t of [e.code, ...(e.variantOverrides || []).map((o) => o.code)]) {
      if (isPlaceholderModule(t.module) || !t.export) continue;
      put2(t.export, e);
      put2(`${t.module}#${t.export}`, e);
    }
  }
  return {
    get(name) {
      const list = by.get(name);
      const one = list && list.length === 1 ? list[0] : void 0;
      if (one) return { entry: one };
      return list && list.length > 1 ? { ambiguous: list } : null;
    },
    names: [...by].filter(([, l]) => l.length === 1).map(([k]) => k).sort()
  };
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
var noExtra = (obj, allowed, at2, err) => {
  if (!Array.isArray(allowed)) return;
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(`${at2}.${k}`, "unknown property (additionalProperties:false)");
};
var optStrings = (obj, keys, at2, err) => {
  for (const k of keys) if (obj[k] !== void 0 && !isStr(obj[k])) err(`${at2}.${k}`, "must be a string");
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
    const at2 = `components.${key}`;
    if (!isRecord(e)) {
      err(at2, "entry must be an object");
      continue;
    }
    noExtra(e, KEYS.entry, at2, err);
    if (!isRecord(e.figma)) err(`${at2}.figma`, "required object");
    else {
      noExtra(e.figma, KEYS.figma, `${at2}.figma`, err);
      if (!isStr(e.figma.name)) err(`${at2}.figma.name`, "required string");
      optStrings(e.figma, ["key", "id"], `${at2}.figma`, err);
      if (e.figma.unstable !== void 0 && !isBool(e.figma.unstable)) err(`${at2}.figma.unstable`, "must be a boolean");
    }
    if (!isRecord(e.code)) err(`${at2}.code`, "required object");
    else {
      noExtra(e.code, KEYS.code, `${at2}.code`, err);
      if (!isStr(e.code.module)) err(`${at2}.code.module`, "required string");
      if (!isStr(e.code.export)) err(`${at2}.code.export`, "required string");
      if (e.code.targets !== void 0) {
        if (!isRecord(e.code.targets)) err(`${at2}.code.targets`, "must be an object");
        else for (const t of Object.keys(e.code.targets)) {
          const tv = e.code.targets[t], ta = `${at2}.code.targets.${t}`;
          if (!isRecord(tv)) err(ta, "must be an object");
          else {
            noExtra(tv, KEYS.target, ta, err);
            optStrings(tv, ["module", "export"], ta, err);
          }
        }
      }
    }
    if (e.status !== void 0 && (!isStr(e.status) || !STATUSES.includes(e.status))) err(`${at2}.status`, `must be one of ${STATUSES.join("|")}`);
    optStrings(e, ["note"], at2, err);
    if (e.props !== void 0) {
      if (!isRecord(e.props)) err(`${at2}.props`, "must be an object");
      else for (const pn of Object.keys(e.props)) validateProp(e.props[pn], `${at2}.props.${pn}`, err);
    }
    if (e.variantOverrides !== void 0) {
      if (!Array.isArray(e.variantOverrides)) err(`${at2}.variantOverrides`, "must be an array");
      else e.variantOverrides.forEach((vo, i) => {
        const va = `${at2}.variantOverrides[${i}]`;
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
      if (!isRecord(e.childrenByLayer)) err(`${at2}.childrenByLayer`, "must be an object");
      else {
        noExtra(e.childrenByLayer, KEYS.children, `${at2}.childrenByLayer`, err);
        optStrings(e.childrenByLayer, ["layerNamePattern", "slot"], `${at2}.childrenByLayer`, err);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
function validateProp(p, at2, err) {
  if (!isRecord(p)) {
    err(at2, "prop must be an object");
    return;
  }
  const allowed = typeof p.kind === "string" ? KEYS.prop[p.kind] : void 0;
  if (!Array.isArray(allowed)) {
    err(`${at2}.kind`, `must be one of ${PROP_KINDS.join("|")}`);
    return;
  }
  noExtra(p, allowed, at2, err);
  if (p.kind !== "instance" && !isStr(p.codeProp)) err(`${at2}.codeProp`, "required string");
  if (p.kind === "instance" && p.codeProp !== void 0 && !isStr(p.codeProp)) err(`${at2}.codeProp`, "must be a string");
  if (p.kind === "instance" && p.slot !== void 0 && !isStr(p.slot)) err(`${at2}.slot`, "must be a string");
  if (p.kind === "enum") {
    if (p.values !== void 0 && !isRecord(p.values)) err(`${at2}.values`, "must be an object (VARIANT option -> code value)");
    else if (isRecord(p.values)) for (const k of Object.keys(p.values)) {
      const t = typeof p.values[k];
      if (p.values[k] !== null && !["string", "number", "boolean"].includes(t)) err(`${at2}.values.${k}`, "value must be string|number|boolean|null");
    }
    if (p.default !== void 0 && !["string", "number", "boolean"].includes(typeof p.default)) err(`${at2}.default`, "must be string|number|boolean");
  }
  if (p.kind === "boolean" && p.default !== void 0 && !isBool(p.default)) err(`${at2}.default`, "must be a boolean");
  if ((p.kind === "enum" || p.kind === "boolean") && p.omitDefault !== void 0 && !isBool(p.omitDefault)) err(`${at2}.omitDefault`, "must be a boolean");
}
function isCodeConnectMap(x) {
  return validateMap(x).ok;
}
isCodeConnectMap.expected = "a valid component map (the map-validate script lists what is wrong with it)";

// bridge/src/read-json.ts
import fs4 from "node:fs";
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
    buf = fs4.readFileSync(file);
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

// bridge/src/project-layout.ts
import fs5 from "node:fs";
import path3 from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path3.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path3.join(DESIGN_DIR, "target.json");
var MAP_FILE = path3.join(DESIGN_DIR, "codeconnect.local.json");
var LEGACY_MAP_FILE = "codeconnect.local.json";
var PLAN_DIR = path3.join(DESIGN_DIR, "plan");
var AUDIT_DIR = path3.join(DESIGN_DIR, "audit");
var VERIFY_DIR = path3.join(DESIGN_DIR, "verify");
var SNAPSHOT_DIR = path3.join(DESIGN_DIR, ".sync");
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path3.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
function findMapFile(cwd) {
  const modern = path3.join(cwd, MAP_FILE);
  if (fs5.existsSync(modern)) return { file: modern, rel: MAP_FILE, legacy: false };
  const legacy2 = path3.join(cwd, LEGACY_MAP_FILE);
  if (fs5.existsSync(legacy2)) return { file: legacy2, rel: LEGACY_MAP_FILE, legacy: true };
  return { file: modern, rel: MAP_FILE, legacy: false, missing: true };
}

// bridge/src/project-file.ts
import fs6 from "node:fs";
var OPEN_FLAGS = fs6.constants.O_RDONLY | (fs6.constants.O_NOFOLLOW ?? 0) | (fs6.constants.O_NONBLOCK ?? 0);

// bridge/src/image-file.ts
var MiB = 1024 * 1024;
var MAX_IMAGE_BYTES = 8 * MiB;
var MAX_BATCH_IMAGE_BYTES = 32 * MiB;
var MAX_IMAGE_SIDE = 4096;
var TAKES = "Figma takes PNG, JPEG or GIF";
function sniffImage(b) {
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, Math.min(to, b.length)));
  if (b.length >= 8 && b[0] === 137 && ascii(1, 4) === "PNG") {
    const s = pngSize(b);
    return s ? { format: "PNG", ...s } : { error: "is a damaged PNG (no IHDR header)" };
  }
  if (b.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) {
    if (b.length < 10) return { error: "is a damaged GIF (its header is cut short)" };
    return { format: "GIF", w: (b[6] ?? 0) | (b[7] ?? 0) << 8, h: (b[8] ?? 0) | (b[9] ?? 0) << 8 };
  }
  if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255) {
    const s = jpegSize(b);
    return s ? { format: "JPEG", ...s } : { error: "is a damaged JPEG (no frame header before the image data)" };
  }
  const kind = otherKind(b);
  return { error: (kind ? "is " + kind : "is not an image Figma can take") + "; " + TAKES };
}
function jpegSize(b) {
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 255) return null;
    const m = b[i + 1] ?? 0;
    if (m === 255) {
      i++;
      continue;
    }
    if (m === 216 || m === 1 || m >= 208 && m <= 215) {
      i += 2;
      continue;
    }
    if (m === 217 || m === 218) return null;
    const len = (b[i + 2] ?? 0) << 8 | (b[i + 3] ?? 0);
    if (m >= 192 && m <= 207 && m !== 196 && m !== 200 && m !== 204) {
      if (i + 8 >= b.length) return null;
      return { w: (b[i + 7] ?? 0) << 8 | (b[i + 8] ?? 0), h: (b[i + 5] ?? 0) << 8 | (b[i + 6] ?? 0) };
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}
function otherKind(b) {
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, Math.min(to, b.length)));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "a WebP image";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    return brand === "avif" || brand === "avis" ? "an AVIF image" : /^(heic|heix|hevc|mif1|msf1)$/.test(brand) ? "a HEIC image" : "an MP4/QuickTime-family file";
  }
  if (ascii(0, 2) === "BM") return "a BMP image";
  if (ascii(0, 4) === "II*\0" || ascii(0, 4) === "MM\0*") return "a TIFF image";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "an ICO icon";
  if (ascii(0, 5) === "%PDF-") return "a PDF";
  const head = ascii(0, 1024).replace(/^﻿/, "").replace(/^ï»¿/, "").trimStart();
  if (looksLikeSvg(head)) return "an SVG (vector) file (an icon is a component instance; a picture is a PNG, JPEG or GIF)";
  return null;
}
function looksLikeSvg(head) {
  let s = head;
  const past = (end, from) => {
    const at2 = s.indexOf(end, from);
    if (at2 < 0) return false;
    s = s.slice(at2 + end.length).trimStart();
    return true;
  };
  if (s.slice(0, 5).toLowerCase() === "<?xml" && !past(">", 5)) return false;
  while (s.startsWith("<!--")) if (!past("-->", 4)) return false;
  if (s.slice(0, 13).toLowerCase() === "<!doctype svg" && !past(">", 13)) return false;
  return /^<svg[\s>]/i.test(s);
}

// bridge/src/atomic-write.ts
import crypto2 from "node:crypto";
import fs7 from "node:fs";
import path4 from "node:path";
var tmpSuffix = () => `.tmp-${process.pid}-${crypto2.randomBytes(4).toString("hex")}`;
var RENAME_RETRY_MS = 2e3;
var RENAME_TRANSIENT = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var sleeper = new Int32Array(new SharedArrayBuffer(4));
function renameOver(from, to) {
  const t0 = Date.now();
  for (let delay = 5; ; delay = Math.min(delay * 2, 100)) {
    try {
      fs7.renameSync(from, to);
      return;
    } catch (e) {
      const code = errCode(e);
      if (process.platform !== "win32" || code === void 0 || !RENAME_TRANSIENT.has(code) || Date.now() - t0 >= RENAME_RETRY_MS) throw e;
      let dir = false;
      try {
        dir = fs7.statSync(to).isDirectory();
      } catch {
      }
      if (dir) throw e;
      Atomics.wait(sleeper, 0, 0, delay);
    }
  }
}
function writeFileAtomic(file, data, opts = {}) {
  const dir = path4.dirname(path4.resolve(file));
  fs7.mkdirSync(dir, { recursive: true });
  const tmp = file + tmpSuffix();
  try {
    fs7.writeFileSync(tmp, data, { flag: "wx", ...opts.mode === void 0 ? {} : { mode: opts.mode } });
    if (opts.mode !== void 0) fs7.chmodSync(tmp, opts.mode);
    renameOver(tmp, file);
  } catch (e) {
    try {
      fs7.rmSync(tmp, { force: true });
    } catch {
    }
    throw e;
  }
}

// design-to-code/pw-errors.ts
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

// design-to-code/cli-args.ts
import path5 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var siblingScript = (name) => path5.join(path5.dirname(SELF), name + path5.extname(SELF));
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

// design-to-code/probe-control.ts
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
        const type = /^(submit|reset)$/i, at2 = (node.attributes ?? []).findIndex((a, i) => i % 2 === 0 && a === "type");
        if (node.nodeName.toUpperCase() !== "INPUT" || !type.test(node.attributes?.[at2 + 1] ?? "")) return;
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
  const read = `function (...texts) {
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
    const one = async (path8) => {
      const { result } = await s.send("Runtime.evaluate", { expression: `window.__dt.find(${JSON.stringify(path8)})` });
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
      const got = await s.send("Runtime.callFunctionOn", { objectId: result.objectId, functionDeclaration: read, arguments: objects.map((objectId) => ({ ...objectId ? { objectId } : {} })), returnByValue: true });
      const v = got.result.value;
      if (!v) return;
      const { first, ...words } = v;
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [texts[first] ?? 0] });
      const nodeId = nodeIds[0], fonts = nodeId ? (await s.send("CSS.getPlatformFontsForNode", { nodeId })).fonts : [];
      const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
      out.set(path8, { ...words, ...best?.familyName ? { font: { family: best.familyName, face: best.postScriptName, ...best.isCustomFont ? { custom: true } : {} } } : {} });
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

// design-to-code/probe-fonts.ts
async function renderedFamilies(context, page, paths) {
  const out = /* @__PURE__ */ new Map();
  const alike = await askingAlike(page, paths);
  for (const [p, fonts] of await platformFonts(context, page, paths.filter((q) => !alike.has(q)))) {
    const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
    if (best && best.familyName) out.set(p, { family: best.familyName, face: best.postScriptName, ...best.isCustomFont ? { custom: true } : {} });
  }
  for (const [p, d] of await ownFamilies(context, page, new Map([...alike].flatMap(([q, own2]) => own2.length ? [[q, { paths: own2, words: true }]] : [])))) out.set(p, d);
  return out;
}
async function askingAlike(page, paths) {
  if (!paths.length) return /* @__PURE__ */ new Map();
  const read = `(paths) => paths.map((p) => {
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
  const got = await page.evaluate(`(${read})(${JSON.stringify(paths)})`).catch(() => null);
  const out = /* @__PURE__ */ new Map();
  if (Array.isArray(got)) paths.forEach((p, i) => {
    const own2 = got[i];
    if (Array.isArray(own2)) out.set(p, own2.filter((q) => typeof q === "string"));
  });
  return out;
}
var GENERIC_PICKS = { courier: { generic: "monospace", family: "Courier New" } };
var namedIn = (stack) => stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "").trim().toLowerCase()).filter((f) => f !== "");
function genericPick(drawn, stack, own2 = /* @__PURE__ */ new Set()) {
  const key = drawn && !drawn.custom ? drawn.family.trim().toLowerCase() : "", pick = Object.hasOwn(GENERIC_PICKS, key) ? GENERIC_PICKS[key] : void 0;
  if (!drawn || !pick) return null;
  const names = namedIn(stack);
  if (names.includes(key) || names.some((n) => own2.has(n))) return { named: drawn.family, like: pick.family };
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
async function platformFonts(context, page, paths, within2) {
  const out = /* @__PURE__ */ new Map();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const doc = await s.send("DOM.getDocument", { depth: 0 });
    let from = doc.root.nodeId;
    if (within2 !== void 0) {
      const host = await s.send("DOM.querySelector", { nodeId: from, selector: within2 });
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

// design-to-code/capture-verify.ts
var PAGE_MAP_SCHEMA = "designtwin.capture-page-map@1";
function drawnSince(then, now) {
  if (!then || !now) return [];
  const more = Object.entries(now.draws).flatMap(([k, n]) => k === "inline-box" && then.draws[k] === void 0 ? [] : n > (then.draws[k] ?? 0) ? [`${LOST_WORDS[k] ?? k} \xD7${n - (then.draws[k] ?? 0)}`] : []);
  const words = (now.texts ?? 0) - (then.texts ?? now.texts ?? 0);
  return [...now.elements > then.elements ? [`${now.elements - then.elements} element(s)`] : [], ...words > 0 ? [`${words} text(s)`] : [], ...more];
}
var isWalkCount = (v) => isJsonObject(v) && typeof v.elements === "number" && isJsonObject(v.draws) && Object.values(v.draws).every((n) => typeof n === "number");
var lostOf = (s) => ({ ...s.dropped, ...Object.fromEntries(Object.entries(s.approximated).filter(([k]) => KEPT_APPROX.has(k))) });
var KEPT_APPROX = /* @__PURE__ */ new Set(["image-fit", "mixed-inline", "justified-line", "border-style", "border-colors", "fieldset-legend", "text-indent", "writing-mode", "control-overflow", "inline-gap", "word-spacing", "tight-text", "text-direction", "align-self", "generic-font", "shadow-spread", "shadow-inset", "shadow-over", "shadow-ring", "shadow-children", "shadow-picture", "shadow-picture-unread", "gradient-hint", "gradient-space", "gradient-alpha", "gradient-edge"]);
var LOST_WORDS = {
  shadow: "shadow",
  gradient: "gradient",
  "pseudo-element": "::before/::after content",
  transform: "transform (turned, moved or scaled by CSS)",
  filter: "filter",
  "list-marker": "list marker",
  "text-shadow": "text shadow",
  "clip-path": "clip path or mask",
  "blend-mode": "blend mode",
  "text-stroke": "text outline",
  "border-image": "border image",
  overline: "overline",
  "background-picture": "background picture",
  "inline-paint": "gradient, picture or shadow behind words inside a text",
  "button-label": "button label",
  "select-arrow": "select arrow",
  image: "picture",
  "marker-style": "list marker's own font",
  "justified-line": "line spread to both edges",
  "image-fit": "picture's fit in its box",
  "mixed-inline": "style of words inside a text",
  "resize-handle": "text area's resize handle",
  "border-style": "border's style (dashed, dotted, double or shaded)",
  "border-colors": "border sides in several colours",
  "fieldset-legend": "gap in a fieldset's border for its legend",
  "inline-box": "box behind words inside a text",
  "tight-text": "room for text that just fills its box or row",
  "text-direction": "reading direction of a text whose first word runs the other way",
  "align-self": "place of an item aligned otherwise than those beside it",
  "text-indent": "first line's indent",
  "writing-mode": "vertical writing",
  "inline-gap": "room beside words that do not show",
  "word-spacing": "word spacing of a text with too many words",
  "control-overflow": "where a field cuts off its long words",
  "shadow-spread": "shadow's spread on a layer that something sticks out of, or lies over the border of (Figma draws it only on one that clips)",
  "shadow-inset": "place of an inset shadow beside a border or ring (the page starts it inside the border, Figma at the layer's edge)",
  "shadow-over": "inset shadow over what is in its box (the page draws it under that, Figma over it)",
  "shadow-ring": "shadow beside a ring (Figma shadows the ring too)",
  "shadow-children": "shadow of a box that something sticks out of (Figma shadows that too)",
  "shadow-picture": "shadow of a picture or gradient with see-through parts (the page shadows its box, Figma what shows of it)",
  "shadow-picture-unread": "shadow of a picture that may have see-through parts, which could not be read (the page shadows its box, Figma what shows of it)",
  "gradient-hint": "gradient's midpoint",
  "gradient-space": "gradient's colour space",
  "gradient-alpha": "gradient between see-through colours",
  "gradient-edge": "gradient under a see-through border",
  "generic-font": "look of a generic font family's text (written in a stand-in for the font the browser drew, which Figma does not offer)"
};
function notCompared(lost, rows) {
  const seen = /* @__PURE__ */ new Map();
  for (const r of rows) if (/by eye/.test(r.why ?? "")) seen.set(r.field, (seen.get(r.field) ?? /* @__PURE__ */ new Set()).add(r.nodeId));
  return [...Object.entries(lost ?? {}).map(([k, t]) => `${LOST_WORDS[k] ?? k} \xD7${t.count} (on the page, not in the capture)`), ...[...seen].map(([field2, ids]) => `${field2} \xD7${ids.size}`)];
}
function pageMapTree(spec, paths, drawn, textOf, shots = [], fits = []) {
  let i = 0;
  const shot = new Set(shots), fit = new Set(fits);
  const node = (n) => {
    const k = nodeKind(n);
    const out = { kind: k === "TEXT" ? "text" : k === "INSTANCE" ? "instance" : "frame", path: paths[i] ?? null };
    const of = textOf?.[i] ?? null;
    i++;
    if (of && out.path === null) out.text = of;
    if (n.name !== void 0) out.name = n.name;
    const look = out.path !== null && out.kind === "frame" ? drawn?.get(out.path) : void 0;
    if (look) out.drawn = look;
    const ends = out.path !== null ? endsWritten(n) : void 0;
    if (ends) out.ends = ends;
    const aligns = alignedAt(n);
    if (aligns) out.aligns = aligns;
    if (out.path !== null && out.kind === "frame" && shot.has(out.path)) out.shot = true;
    if (out.path !== null && out.kind === "frame" && fit.has(out.path)) out.fit = true;
    if (n.children && n.children.length) out.children = n.children.map(node);
    return out;
  };
  return node(spec);
}
function drawnButtons(root) {
  const out = /* @__PURE__ */ new Map();
  const walk = (e) => {
    if (e.drawn && e.border) out.set(e.path, { ...e.drawn, computed: { widths: e.border.widths, color: e.border.color } });
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  walk(root);
  return out;
}
function drawnRows(tags, tree) {
  const byPath2 = /* @__PURE__ */ new Map();
  const walk = (n) => {
    if (n.drawn && n.path !== null) byPath2.set(n.path, n.drawn);
    for (const c of n.children || []) walk(c);
  };
  walk(tree);
  return tags.flatMap((t) => {
    const d = byPath2.get(t.path);
    return d ? [{ nodeId: t.nodeId, ...d }] : [];
  });
}
function captureOfRoot(name) {
  const m = /^([a-z0-9][a-z0-9._-]{0,79}) @(\d{3,4})$/i.exec(name);
  return m && m[1] !== void 0 ? { name: m[1], width: Number(m[2]) } : null;
}
var KIND_TYPES = { frame: ["FRAME"], text: ["TEXT"], instance: ["INSTANCE"] };
var countIr = (n) => 1 + (n.children || []).reduce((s, c) => s + countIr(c), 0);
var countMap = (n) => 1 + (n.children || []).reduce((s, c) => s + countMap(c), 0);
function roundedRows(root) {
  const out = [], flow = (n) => (n.children ?? []).filter((c) => !c.hidden && !c.absolute);
  const across = (n) => n.layout?.flexDirection !== "column", fixed = (n) => n.layout?.display !== "flex" || n.layout.flexWrap === "wrap" || n.layout.inferred === true;
  const wider = (n) => {
    if (n.type === "TEXT") return n.autoResize === "width_and_height" && n.box && n.id ? [{ nodeId: n.id, w: n.box.w, part: 1 }] : [];
    if (n.widthMode !== "hug" || fixed(n)) return [];
    const kids = flow(n);
    return across(n) ? kids.flatMap(wider) : kids.reduce((w, c) => w[0] && (w[0].box?.w ?? 0) >= (c.box?.w ?? 0) ? w : [c], []).flatMap(wider);
  };
  const times = (by, part) => part ? by.map((b) => ({ ...b, part: b.part * part })) : [];
  const walk = (n, by) => {
    if (n.type === "TEXT" && n.id && by.length) out.push({ nodeId: n.id, by });
    const kids = flow(n), l = n.layout, each = kids.map(wider), all = each.flat(), grow = kids.filter((c) => c.widthMode === "fill").length;
    for (const c of n.children ?? []) {
      const i = kids.indexOf(c);
      if (i < 0 || fixed(n)) {
        walk(c, by);
        continue;
      }
      const at2 = (v) => v === "center" ? 0.5 : v === "flex-end" ? 1 : 0;
      if (!across(n)) {
        walk(c, [...by, ...times(each[i] ?? [], -at2(l?.alignItems))]);
        continue;
      }
      const back = n.widthMode === "hug" ? 0 : grow ? kids.slice(0, i).filter((k) => k.widthMode === "fill").length / grow : l?.justifyContent === "space-between" ? i / Math.max(1, kids.length - 1) : at2(l?.justifyContent);
      walk(c, [...by, ...each.slice(0, i).flat(), ...times(all, -back)]);
    }
  };
  walk(root, []);
  return out;
}
function tagsFor(root, tree) {
  const out = { tags: [], placed: [], rounded: roundedRows(root), texts: [], tagged: 0, noElement: 0, unmapped: 0, missing: 0, partings: [] };
  const part = (at2, why) => {
    if (out.partings.length < 10) out.partings.push(`${at2}: ${why}`);
  };
  const seen = /* @__PURE__ */ new Set();
  const walk = (e, s, at2, isRoot) => {
    const away = (why) => {
      out.unmapped += countIr(e);
      out.missing += countMap(s);
      part(at2, why);
    };
    if (e.hidden) return away("it is hidden in the file");
    const turned = e.sourceTransform;
    if (turned && (turned.rotation || turned.flipped || turned.skew || turned.transform3d)) return away("it is turned, flipped or skewed in the file");
    if (!KIND_TYPES[s.kind].includes(e.type)) return away(`the spec has a ${s.kind} here, the file a ${e.type}`);
    if (!isRoot && s.kind !== "text" && s.name !== void 0 && e.name !== s.name) return away(`the spec's '${s.name}' is '${e.name}' in the file`);
    if (s.path !== null && typeof e.id === "string" && !seen.has(s.path)) {
      seen.add(s.path);
      out.tags.push({ nodeId: e.id, path: s.path, ...s.ends ? { ends: s.ends } : {}, ...s.shot ? { shot: true } : {}, ...s.fit ? { fit: true } : {} });
      out.tagged++;
    } else if (s.text && typeof e.id === "string") out.texts.push({ nodeId: e.id, ...s.text });
    else if (s.kind !== "frame" || s.name !== ARROW && s.name !== HANDLE && s.name !== WORDS && s.name !== ALIGNED) out.noElement++;
    if (s.kind === "instance") return;
    const ek = e.children || [], sk = s.children || [];
    if (ek.length !== sk.length) {
      out.unmapped += ek.reduce((n, c) => n + countIr(c), 0);
      out.missing += sk.reduce((n, c) => n + countMap(c), 0);
      part(at2, `the spec has ${sk.length} layer${sk.length === 1 ? "" : "s"} inside, the file ${ek.length}`);
      return;
    }
    for (const [i, c] of ek.entries()) {
      const [item] = c.children ?? [], at3 = sk[i]?.aligns, on = at3?.y !== void 0 ? "y" : "x", side = on === "y" ? "h" : "w", room = c.box?.[side], has = item?.box?.[side], align = c.layout?.alignItems;
      if (at3?.[on] !== void 0 && item?.id && e.id && typeof room === "number" && typeof has === "number") out.placed.push({ nodeId: item.id, of: e.id, [on]: Math.round((at3[on] + (align === "center" ? (room - has) / 2 : align === "flex-end" ? room - has : 0)) * 100) / 100 });
    }
    ek.forEach((c, i) => {
      const sc = sk[i];
      if (sc) walk(c, sc, at2 + "/" + (c.name || c.type), false);
    });
  };
  walk(root, tree, root.name || root.type, true);
  return out;
}
function isPageMap(v) {
  if (!isJsonObject(v) || v.schema !== PAGE_MAP_SCHEMA) return false;
  const vp = v.viewport;
  return typeof v.name === "string" && typeof v.width === "number" && typeof v.spec === "string" && typeof v.url === "string" && (v.root === null || typeof v.root === "string") && (v.ready === null || typeof v.ready === "string") && (v.walk === void 0 || isWalkCount(v.walk) && isJsonObject(v.walk) && (v.walk.components === null || Array.isArray(v.walk.components))) && (v.paints === void 0 || v.paints === true) && (v.lost === void 0 || isJsonObject(v.lost) && Object.values(v.lost).every((t) => isJsonObject(t) && typeof t.count === "number" && Array.isArray(t.samples))) && isJsonObject(vp) && typeof vp.w === "number" && typeof vp.h === "number" && isPageMapNode(v.tree);
}
function isPageMapNode(v) {
  if (!isJsonObject(v) || v.kind !== "frame" && v.kind !== "text" && v.kind !== "instance") return false;
  if (v.path !== null && typeof v.path !== "string") return false;
  if (v.name !== void 0 && typeof v.name !== "string") return false;
  if (v.drawn !== void 0 && !isDrawnButton(v.drawn)) return false;
  if (v.ends !== void 0 && !(Array.isArray(v.ends) && v.ends.length === 2 && v.ends.every((n) => typeof n === "number"))) return false;
  if (v.aligns !== void 0 && !(isJsonObject(v.aligns) && Object.values(v.aligns).every((n) => typeof n === "number"))) return false;
  if (v.shot !== void 0 && v.shot !== true || v.fit !== void 0 && v.fit !== true) return false;
  if (v.text !== void 0 && !(isJsonObject(v.text) && typeof v.text.path === "string" && (v.text.run === void 0 || typeof v.text.run === "number") && (v.text.box === void 0 || typeof v.text.box === "number"))) return false;
  return v.children === void 0 || Array.isArray(v.children) && v.children.every(isPageMapNode);
}
function isDrawnButton(v) {
  return isJsonObject(v) && (v.width === void 0 || typeof v.width === "number") && typeof v.color === "string" && (v.radius === void 0 || typeof v.radius === "number") && (v.key === void 0 || typeof v.key === "string") && isJsonObject(v.computed) && typeof v.computed.color === "string" && Array.isArray(v.computed.widths) && v.computed.widths.length === 4 && v.computed.widths.every((w) => typeof w === "number");
}

// design-to-code/capture-verify-run.ts
import fs8 from "node:fs";
import path6 from "node:path";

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

// design-to-code/export-shape.ts
function screenRoots(doc) {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}

// design-to-code/capture-verify-run.ts
var BEHAVIOUR_OFF_ENV = "DESIGNTWIN_TEST_BEHAVIOUR_OFF";
var PROBE_MS = 3e5;
var SCRIPT_MS = 12e4;
async function verifyCapture(o) {
  const fail = (msg) => {
    console.error(`${o.tool}: ${msg}`);
    return 2;
  };
  const real = (p) => {
    try {
      return fs8.realpathSync(p);
    } catch {
      return p;
    }
  };
  const exportAbs = real(path6.resolve(o.exportFile));
  const exportRel = path6.relative(real(o.project), exportAbs).split(path6.sep).join("/");
  if (exportRel.startsWith("..") || path6.isAbsolute(exportRel)) return fail(`--verify ${o.exportFile} is not inside --project (${o.project}): read the screen with writeToDisk into the project's design/export`);
  const r = readJson(exportAbs, anyJson);
  if ("error" in r) return fail(`--verify ${o.exportFile}: ${r.error}`);
  const roots = screenRoots(r.doc);
  const root = roots[0];
  if (roots.length !== 1 || !root) return fail(`--verify ${o.exportFile} holds ${roots.length} screens: read the one written root (figma_export_url {url: "<root id>", writeToDisk: true})`);
  const named = captureOfRoot(root.name);
  const width = o.width ?? (named ? named.width : root.box ? Math.round(root.box.w) : NaN);
  const name = o.name ?? (named ? named.name : null);
  if (name === null || !Number.isFinite(width)) return fail(`the screen '${root.name}' is not named as a capture names it ('<name> @<width>'): pass --name <the capture's name> (and --width <the width it was captured at>)`);
  const mapRel = `${o.outRel}/${name}@${width}.paths.json`;
  const mapAbs = path6.join(o.project, ...mapRel.split("/"));
  const tagsRel = `${o.outRel}/${name}@${width}.verify-tags.json`;
  const tagsAbs = path6.join(o.project, ...tagsRel.split("/"));
  const verifyRel = `${o.outRel}/verify/`;
  const verifyAbs = path6.join(o.project, ...o.outRel.split("/"), "verify");
  const escaped = o.escapes([mapAbs, tagsAbs], [verifyAbs]);
  if (escaped !== null) return fail(`the capture's files must stay inside --project on disk: ${escaped} \u2014 nothing checked`);
  if (!fs8.existsSync(mapAbs)) return fail(`no page map ${mapRel}: capture the page again (a capture writes one per width; --name and --width name a renamed one), then write and read it back`);
  const m = readJson(mapAbs, isPageMap);
  if (!("doc" in m)) return fail(`cannot read the page map ${mapRel}: ${m.error}`);
  const map = m.doc;
  const tagging = tagsFor(root, map.tree);
  const url = o.url ?? map.url;
  const pathOf = new Map(tagging.tags.map((t) => [t.nodeId, t.path]));
  const captured = drawnRows(tagging.tags, map.tree);
  const now = captured.length ? await o.stillDrawn({ url, map }, captured.map((r3) => pathOf.get(r3.nodeId) ?? "")) : null;
  const drawn = captured.filter((r3) => {
    const key = now?.get(pathOf.get(r3.nodeId) ?? "");
    return key !== void 0 && (r3.key === void 0 || r3.key === key);
  });
  if (captured.length && !now) console.error(`note  could not read which controls the browser draws itself: ${captured.length} compared with their computed border`);
  writeFileAtomic(tagsAbs, JSON.stringify({ screen: root.id, document: map.root === null, root: map.root, ...map.paints ? { paints: true } : {}, tags: tagging.tags, texts: tagging.texts, ...map.walk?.components ? { components: map.walk.components } : {}, ...drawn.length ? { drawn } : {}, ...tagging.placed.length ? { placed: tagging.placed } : {}, ...tagging.rounded.length ? { rounded: tagging.rounded } : {} }, null, 1) + "\n");
  const bun = (script, args, timeoutMs) => runSync(process.execPath, ["--no-install", "--no-env-file", siblingScript(script), ...args], { cwd: o.project, timeoutMs });
  const stopped = (step, p) => {
    const out = (p.stdout + (p.stderr ? (p.stdout ? "\n" : "") + p.stderr : "")).trim();
    console.error(`${o.tool}: ${step} stopped (exit ${p.status ?? (p.timedOut ? "timeout" : "none")})${out ? `:
${out}` : ""}`);
    return p.status !== null && p.status !== 0 ? p.status : 1;
  };
  const expect = bun("verify-screen", ["--expect", exportRel, "--capture", "--out", verifyRel], SCRIPT_MS);
  const expected = /^(?:wrote |note {2})(.+?\.expected\.json)(?:$| is byte-identical|: only exportedAt changed)/m.exec(expect.stderr + "\n" + expect.stdout)?.[1];
  if (expect.status !== 0 || expected === void 0) return stopped("verify-screen --expect", expect);
  const probe = bun("verify-probe", [
    "--expected",
    expected,
    "--url",
    url,
    "--viewport",
    `${map.viewport.w}x${map.viewport.h}`,
    "--ready",
    map.ready ?? "none",
    "--tags",
    tagsRel,
    "--project",
    o.project,
    "--timeout",
    String(o.timeout),
    ...o.browserPath !== void 0 ? ["--browser-path", o.browserPath] : [],
    // (tests only, as for the probe itself: the behaviour checks are most of a run's time)
    ...process.env[BEHAVIOUR_OFF_ENV] === "1" ? ["--behaviour", "off"] : []
  ], PROBE_MS);
  if (probe.status !== 0) return stopped("verify-probe", probe);
  const measuredLine = /^measured \d+ of \d+ spec.*$/m.exec(probe.stderr + "\n" + probe.stdout)?.[0];
  const measured = expected.replace(/\.expected\.json$/, ".measured.json");
  const compare = bun("verify-screen", ["--compare", expected, measured, ...drawn.length || tagging.placed.length || tagging.rounded.length ? ["--drawn", tagsRel] : []], SCRIPT_MS);
  if (compare.status !== 0 && compare.status !== 1) return stopped("verify-screen --compare", compare);
  const mDoc = readJson(path6.join(o.project, ...measured.split("/")), anyJson);
  const mNotes = "doc" in mDoc && isJsonObject(mDoc.doc) && Array.isArray(mDoc.doc.notes) ? mDoc.doc.notes.filter((n) => typeof n === "string") : [];
  const lostN = Number(/— (\d+) path\(s\) name no element on the page now/.exec(mNotes.join("\n"))?.[1] ?? 0);
  const reportRel = expected.replace(/\.expected\.json$/, ".report.json");
  const rDoc = readJson(path6.join(o.project, ...reportRel.split("/")), anyJson);
  const compareVerdict = "doc" in rDoc && isJsonObject(rDoc.doc) && typeof rDoc.doc.verdict === "string" ? rDoc.doc.verdict : null;
  const parted = tagging.partings.length > 0;
  const walk = "doc" in mDoc && isJsonObject(mDoc.doc) ? mDoc.doc.walk : void 0, since = drawnSince(map.walk, isWalkCount(walk) ? walk : void 0);
  const passes = compare.status === 0 && !parted && lostN === 0 && since.length === 0;
  const verdict = parted ? "fail (the file and the capture part)" : lostN || since.length ? "fail (the page changed since the capture)" : compare.status === 0 ? "pass" : "fail";
  const rowsOf = (key) => {
    const rows = "doc" in rDoc && isJsonObject(rDoc.doc) ? rDoc.doc[key] : void 0;
    return (Array.isArray(rows) ? rows : []).flatMap((r3) => isJsonObject(r3) && typeof r3.nodeId === "string" && typeof r3.field === "string" ? [{ nodeId: r3.nodeId, field: r3.field, ...typeof r3.why === "string" ? { why: r3.why } : {} }] : []);
  };
  const unchecked = notCompared(map.lost, [...rowsOf("notComparable"), ...rowsOf("unverifiable")]);
  const verdictRel = `${o.outRel}/${name}@${width}.verify.json`;
  writeFileAtomic(path6.join(o.project, ...verdictRel.split("/")), JSON.stringify({
    screen: root.id,
    url,
    verdict,
    compare: { verdict: compareVerdict, report: reportRel },
    paired: tagging.tagged - lostN,
    elementGone: lostN,
    textsOfElements: tagging.texts.length,
    noElement: tagging.noElement,
    notPaired: { file: tagging.unmapped, capture: tagging.missing, partings: tagging.partings },
    ...since.length ? { drawnSince: since } : {},
    ...unchecked.length ? { notCompared: unchecked } : {}
  }, null, 1) + "\n");
  console.log(`${passes ? "PASS" : "NOT A PASS"} \u2014 '${root.name}' (${root.id}) against ${url}: ${tagging.tagged - lostN} layer(s) paired with their element by the capture's page map, ${tagging.texts.length} text(s) with the part of an element's words they are` + (tagging.noElement ? `, ${tagging.noElement} with neither (matched by the probe's text rule)` : "") + (lostN ? `; ${lostN} layer(s) whose element the page no longer has where it was captured (not measured \u2014 capture again)` : "") + (since.length ? `; the page draws what it did not at the capture: ${since.join(", ")} (no layer of the file is compared with it \u2014 capture again)` : "") + (parted ? `; not paired: ${tagging.unmapped} layer(s) of the file, ${tagging.missing} of the capture (they part at ${tagging.partings.join("; ")}) \u2014 compare those by hand, or capture and write again` : "") + ` \xB7 ${verdictRel}`);
  if (unchecked.length) console.log(`NOT COMPARED \u2014 look at these by eye: ${unchecked.join("; ")}`);
  if (measuredLine) console.log(measuredLine);
  for (const line of (compare.stderr + "\n" + compare.stdout).split("\n")) if (line.trim() !== "" && !line.startsWith("note ")) console.log(/^(PASS|FAIL|INCOMPLETE)\b/.test(line) ? "compare: " + line : line);
  return passes ? 0 : 1;
}

// design-to-code/capture-page.ts
var TOOL = "capture-page";
var USAGE = `usage:
  ${scriptCmd(TOOL)} --url <url> [--width 1280[,390,\u2026]] [--height 800] [--root <css selector>] [--name <slug>]
      [--out design/capture] [--project <dir>] [--ready <selector> | none] [--timeout <ms>] [--browser-path <executable>]
      [--map <codeconnect.local.json>] [--no-instances] [--no-bind]
      opens <url> (local or remote) in the PROJECT's Playwright (chromium) at each --width (px; default 1280) with a
      --height px viewport (default 800), waits for its load, its fonts, --ready (a selector that must be visible; default
      none), scrolls through it once (content shown on scroll), waits for a quiet DOM, and captures the whole document's height \u2014 or only the --root element's box. It writes, under
      --out (default design/capture, inside --project, the directory the MCP server is started in; default cwd):
        <name>@<width>.json   a tree spec per width, for figma_write {op:"createTree", treeFile:"\u2026"}
        images/<sha256>.<ext> every image the spec paints (PNG, JPEG or GIF as the page loaded it; anything else as a PNG
                              screenshot of that element)
        <name>.capture.json   the report: per width the node count, frames / texts / instances / images, every font
                              (family + style) the spec uses, what was dropped or approximated (counts and sample paths),
                              the instances by component (and what their props could not say), the code components the
                              map does not name, the candidate components, and the ops
        <name>@<width>.paths.json   the page map: the element each node of the spec was made from (for --verify)
        <name>@<width>.candidates/<n>-<tag>.tree.json   a COMPONENT spec per part repeated with no component (a card, a
                              row), a TEXT property per text that differs; making it does not replace the occurrences
                              (swap each for an instance with figma_write {op:"replaceWithInstance"}, or map the new
                              component to its code, then capture again)
      and prints one summary line (with how much was skipped, dropped and approximated), then the figma_write ops as JSON (several widths: one batch, all or nothing).
      --name: the files' slug (letters, digits, . _ -; default from the URL's path, else its host). The root of each spec
      is the frame '<name> @<width>' keyed capture:<name>@<width>, so sending it again updates that frame in place.
      Flex and grid become auto-layout, text real text in the font Chromium drew it with (a font the Figma file lacks is
      refused when the spec lands, never swapped; but text in the generic monospace family alone, which a Mac draws in a
      Courier that Figma does not offer, is written in Courier New and counted as approximated). An element the component map names (its data-component, "Export" or
      "module#Export" with its props in data-props JSON, else a React dev build's component) lands as an instance of the
      Figma component, its props read back through the map (a slot: the component the map names for the code component
      in it; one left empty keeps its default, warned). --map: the map (default design/codeconnect.local.json, then
      ./codeconnect.local.json; none: no instances); --no-instances reads none. The ops carry bind:true, so the file's
      variables and text styles that equal a raw value are bound when the spec lands; --no-bind leaves it off.
      Shadows (box-shadow, text-shadow) become effects, gradients that fill their box once gradient paints. Not captured, and
      counted as dropped: a gradient that repeats, is tiled or is in the letters of a text, the shadow of a box that paints
      nothing, pseudo-element content, transforms and filters (the report's notes say which and why).
      A capture over ${MAX_TREE_NODES} nodes is refused (exit 5): capture part of the page with --root <selector>.
      --browser-path: launch this Chromium executable instead of the one Playwright installed (a cached browser).
  ${scriptCmd(TOOL)} --verify <the written screen's export.json> [--name <slug> [--width <px>]] [--url <url>] [--out design/capture]
      [--project <dir>] [--timeout <ms>] [--browser-path <executable>]
      verify after write: checks a captured screen, written to Figma and read back to disk (figma_export_url {url: "<root
      id>", writeToDisk: true}), against the page it was captured from, with the verify step's own scripts: verify-screen
      --expect on the export, verify-probe on the page (each layer matched by its element: the capture's page map,
      <name>@<width>.paths.json, which every capture writes beside its spec), verify-screen --compare. It prints how the
      layers were paired (its verdict, also in <name>@<width>.verify.json) and the compare's headline; the verify set
      (the compare's report <Layer>__<id>.report.json, + .md) is under <out>/verify/, never design/verify: the report
      covers the paired layers only, so it is not a screen's verify evidence.
      The capture is found by the root's name ('<name> @<width>'; --name and --width when it was renamed); --url when the
      page has moved since. Layers the designer has added, removed, retyped or renamed since are not paired, and said so:
      then it is no pass. Nothing is set on the page. Exit: 0 it passes, 1 it does not (the compare's verdict, or the
      shapes part), 2 usage or no page map, or the exit of the step that stopped it (3 renderer, 4 page).
  ${scriptCmd(TOOL)} --check [--project <dir>] [--browser-path <executable>]
      resolves the project's Playwright and launches chromium once \u2014 nothing captured, nothing written.
exit: 0 wrote \xB7 2 usage \xB7 3 renderer unavailable (ask the user to install; never installed here) \xB7 4 the page could
      not be loaded or captured (unreachable, timed out, --ready or --root not found, the browser closed) \xB7 5 the capture
      is too large (over ${MAX_TREE_NODES} nodes or the nesting limit, or more than 32 MB of images over all widths: they are one
      batch) \u2014 nothing written. --timeout (default 30000) bounds the page's load, fonts, --ready, images and quiet DOM together,
      then reading what it rendered (its elements, fonts drawn and image bytes) together.`;
var MAX_WALK = 5e3;
var SCROLL_CAP_MS = 1e4;
var IMAGE_WAIT_MS = 5e3;
var CLOSE_MS = 5e3;
var CANDIDATES_NOTE = 'a candidate is a part repeated with no component: send its specFile as figma_write {op:"createTree", treeFile} to make it a component. That does not replace its occurrences in the screen: swap each for an instance with figma_write {op:"replaceWithInstance", nodeId, component} (its paths say which frames they are; dry run first), or map the new component to its code component (design/codeconnect.local.json), then capture again';
var CaptureError = class extends Error {
  exit;
  constructor(message, exit) {
    super(message);
    this.exit = exit;
  }
};
async function within(p, deadline, what) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new CaptureError(`${what} did not finish within --timeout`, 4)), Math.max(0, deadline - Date.now()));
  });
  p.catch(() => void 0);
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
}
var ImageBudget = class {
  seen = /* @__PURE__ */ new Map();
  total = 0;
  max;
  constructor(max = MAX_BATCH_IMAGE_BYTES) {
    this.max = max;
  }
  /** Counts the image in; the refusal's reason when it would take the batch past the cap (it is then not counted). */
  add(sha, size2) {
    if (this.seen.has(sha)) return null;
    if (this.total + size2 > this.max) return `the images of the capture are more than ${this.max / (1024 * 1024)} MB together (every width is one figma_write batch): capture fewer widths, or part of the page with --root <selector>`;
    this.seen.set(sha, size2);
    this.total += size2;
    return null;
  }
};
function pastDeadline(deadline, what) {
  return Date.now() >= deadline ? new CaptureError(`${what} did not finish within --timeout`, 4) : null;
}
async function keptShot(take, keep, deadline = Infinity) {
  let b;
  try {
    b = await take();
  } catch (e) {
    if (e instanceof CaptureError) throw e;
    const late = pastDeadline(deadline, "taking an element's screenshot");
    if (late) throw late;
    return null;
  }
  return keep(b);
}
function outputEscape(project, dirs, files) {
  const real = fs9.realpathSync(project);
  const inside = (p) => {
    const r = path7.relative(real, p);
    return r === "" || !r.startsWith("..") && !path7.isAbsolute(r);
  };
  const lexists = (p) => {
    try {
      fs9.lstatSync(p);
      return true;
    } catch {
      return false;
    }
  };
  for (const d of dirs) {
    let at2 = path7.resolve(d);
    while (!lexists(at2) && path7.dirname(at2) !== at2) at2 = path7.dirname(at2);
    let r;
    try {
      r = fs9.realpathSync(at2);
    } catch {
      return `${at2} is a link that leads nowhere`;
    }
    if (!inside(r)) return `${at2} leads out of --project (${project}) to ${r}`;
    if (lexists(d) && !fs9.statSync(d).isDirectory()) return `${d} is not a directory`;
  }
  for (const f of files) {
    let st = null;
    try {
      st = fs9.lstatSync(f);
    } catch {
      st = null;
    }
    if (st && st.isSymbolicLink()) return `${f} is a symbolic link (never written through)`;
    if (st && !st.isFile()) return `${f} is not a file`;
  }
  return null;
}
function nameFromUrl(url) {
  let u = null;
  try {
    u = new URL(url);
  } catch {
    u = null;
  }
  const clean = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const noExt = (s) => s.replace(/\.[a-z0-9]+$/i, "");
  if (!u) return clean(noExt(url)).slice(0, 60) || "page";
  const segs = u.pathname.split("/").filter((s) => s !== "" && !/^index\.html?$/i.test(s)).map((s) => clean(noExt(s))).filter((s) => s !== "");
  const host = clean(u.hostname.replace(/^www\./, ""));
  return (segs.length ? segs.join("-") : host || "page").slice(0, 60) || "page";
}
async function settle(page, url, ready, timeout) {
  const notes = [];
  const deadline = Date.now() + timeout;
  const left = () => Math.max(1, deadline - Date.now());
  const fonts = async () => await within(page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true").catch(() => void 0), deadline, `the page's fonts (document.fonts.ready, ${timeout} ms)`);
  try {
    await page.goto(url, { waitUntil: "load", timeout: left() });
  } catch (e) {
    const kind = pwErrorKind(e, page);
    throw new CaptureError(kind === "timeout" ? `${url} did not finish loading within ${timeout} ms` : `${url} could not be loaded (${firstLine(e)})`, 4);
  }
  await fonts();
  if (ready !== null) {
    try {
      await page.locator(ready).first().waitFor({ state: "visible", timeout: left() });
    } catch (e) {
      throw new CaptureError(`--ready ${ready} was not visible within ${timeout} ms (${firstLine(e)})`, 4);
    }
  }
  const capMs = Math.min(SCROLL_CAP_MS, left() / 2);
  const s = await revealPage(page, { scrollMs: capMs, imageMs: () => Math.min(IMAGE_WAIT_MS, left() / 2), run: (step, what) => within(step, deadline, `${what} (${timeout} ms)`) });
  if (s && s.reached < s.height) notes.push(`the page is ${s.height} px high and could only be scrolled through to ${s.reached} px (at most ${Math.round(capMs / 1e3)} s): content it only shows when scrolled to may be missing below that (a longer --timeout, or --root on a part)`);
  if (s && s.grew > 1) notes.push(`the page grew by ${Math.round(s.grew)} px when it was scrolled: content it only shows when scrolled to may be missing from what was added`);
  await fonts();
  return notes;
}
var num2 = (v, d = 0) => typeof v === "number" && Number.isFinite(v) ? v : d;
var str2 = (v) => typeof v === "string" ? v : "";
var sides = (v) => {
  const a = Array.isArray(v) ? v : [];
  return [num2(a[0]), num2(a[1]), num2(a[2]), num2(a[3])];
};
var TRANSPARENT = /^(transparent|rgba\([^)]*,\s*0(?:\.0+)?\s*\))$/;
var paint = (v) => {
  const c = str2(v).trim();
  return c && !TRANSPARENT.test(c) ? c : null;
};
var EXT = { PNG: "png", JPEG: "jpg", GIF: "gif" };
function dataUrlBytes(u) {
  const m = /^data:([^,]*),(.*)$/s.exec(u);
  if (!m) return null;
  const meta = m[1] || "", body = m[2] || "";
  try {
    return /;base64$/i.test(meta) ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body), "utf8");
  } catch {
    return null;
  }
}
var Images = class {
  kept = /* @__PURE__ */ new Map();
  page;
  loaded;
  outRel;
  timeout;
  budget;
  /** epoch ms: every wait while the images are collected (a body that never ends, a page stuck in a script) stops here */
  deadline;
  constructor(page, loaded, outRel, timeout, budget, deadline) {
    this.page = page;
    this.loaded = loaded;
    this.outRel = outRel;
    this.timeout = timeout;
    this.budget = budget;
    this.deadline = deadline;
  }
  /** What is left of the deadline, for Playwright's own timeouts (never 0: to Playwright that is none). */
  left() {
    return Math.max(1, this.deadline - Date.now());
  }
  /** Bytes Figma takes, kept; null when they are not (a format it does not take, too big, too many pixels). */
  keep(b) {
    if (b.length > MAX_IMAGE_BYTES) return null;
    const s = sniffImage(b);
    if ("error" in s || s.w < 1 || s.h < 1 || s.w > MAX_IMAGE_SIDE || s.h > MAX_IMAGE_SIDE) return null;
    const sha = sha256Hex(b);
    const had = this.kept.get(sha);
    if (had) return had;
    const over = this.budget.add(sha, b.length);
    if (over !== null) throw new CaptureError(over, 5);
    const k = { bytes: b, ext: EXT[s.format], sha, w: s.w, h: s.h };
    this.kept.set(sha, k);
    return k;
  }
  fileOf(k) {
    return this.outRel + "/images/" + k.sha + "." + k.ext;
  }
  /** A PNG made here (a select's arrow), kept. */
  made(b) {
    return this.keep(b);
  }
  /** The image at `url` as the page loaded it, when Figma takes it. */
  async source(url) {
    if (!url) return null;
    let b = null;
    if (/^data:/i.test(url)) b = dataUrlBytes(url);
    else if (/^https?:/i.test(url)) {
      b = await within(this.loaded.get(url) ?? Promise.resolve(null), this.deadline, `reading the image ${url.slice(0, 120)}`);
      if (!b) {
        try {
          const r = await this.page.request.get(url, { timeout: this.left() });
          b = r.ok() ? await r.body() : null;
        } catch {
          const late = pastDeadline(this.deadline, `reading the image ${url.slice(0, 120)}`);
          if (late) throw late;
          b = null;
        }
      }
    }
    return b ? this.keep(b) : null;
  }
  /** A PNG of the element alone — nothing over it or behind it, transparent where it draws nothing; its children hidden too
   *  when `hide` — or null when it cannot be taken or is too big. */
  async screenshot(p, hide) {
    try {
      return await keptShot(async () => {
        if (hide) await within(this.page.evaluate(hideChildren, { path: p, hide: true }), this.deadline, "hiding an element's content for its screenshot");
        await within(this.page.evaluate(showAlone, { path: p, alone: true }), this.deadline, "hiding what is around an element for its screenshot");
        return await byPath(this.page, p).screenshot({ timeout: Math.min(this.timeout, this.left()), animations: "disabled", scale: "css", omitBackground: true });
      }, (b) => this.keep(b), this.deadline);
    } finally {
      const back = async (undo) => {
        await within(undo, this.deadline, "restoring an element after its screenshot").catch((e) => {
          if (e instanceof CaptureError) throw e;
          const late = pastDeadline(this.deadline, "restoring an element after its screenshot");
          if (late) throw late;
        });
      };
      await back(this.page.evaluate(showAlone, { path: p, alone: false }));
      if (hide) await back(this.page.evaluate(hideChildren, { path: p, hide: false }));
    }
  }
};
function fitOf(fit, img, box) {
  if (fit === "cover") return { scaleMode: "fill" };
  if (fit === "contain") return { scaleMode: "fit" };
  if (fit === "none" || fit === "scale-down") return { scaleMode: "fit", note: `object-fit ${fit} \u2192 fit` };
  const same = box.w > 0 && box.h > 0 && Math.abs(img.w / img.h - box.w / box.h) < 0.01 * (img.w / img.h);
  return same ? { scaleMode: "fill" } : { scaleMode: "fill", note: "a stretched image (object-fit fill) \u2192 fill (cropped)" };
}
function bgFitOf(size2, repeat, img, box) {
  const s = size2.trim() || "auto";
  const r = repeat.trim() || "repeat";
  if (s === "cover") return { scaleMode: "fill" };
  if (s === "contain") return { scaleMode: "fit" };
  if (!/no-repeat/.test(r) && (s === "auto" || s === "auto auto")) return { scaleMode: "tile", scale: 1 };
  const exact = Math.abs(img.w - box.w) < 1 && Math.abs(img.h - box.h) < 1;
  return exact ? { scaleMode: "fill" } : { scaleMode: "fill", note: `background-size ${s} / ${r} \u2192 fill` };
}
var MAX_INSTANCE_WARNINGS = 10;
function controlText(c, tag, words) {
  const text = c.text.replace(/\r\n?/g, "\n");
  if (c.multiline) return text;
  return tag === "input" ? (words && words.lines > 1 ? text : text.replace(/\n/g, " ")).trim() : text.replace(/\s+/g, " ").trim();
}
function fadedBy(color, opacity) {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
  return m && opacity < 1 ? `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${Math.round(Number(m[4] ?? 1) * opacity * 1e3) / 1e3})` : color;
}
async function captureWidth(browser, width, o) {
  const context = await browser.newContext(contextOptions({ w: width, h: o.height }));
  try {
    await context.addInitScript({ content: INIT_SCRIPT });
    const page = await context.newPage();
    page.setDefaultTimeout(o.timeout);
    const loaded = /* @__PURE__ */ new Map();
    page.on("response", (r3) => {
      if (r3.request().resourceType() === "image" && r3.ok()) loaded.set(r3.url(), r3.body().catch(() => null));
    });
    const notes = await settle(page, o.url, o.ready, o.timeout);
    const deadline = Date.now() + o.timeout;
    const walked = await within(page.evaluate(walkCapture, { root: o.root, maxElements: MAX_WALK, identity: o.map !== null, components: o.map ? o.map.names : [] }), deadline, `reading the page's elements (${o.timeout} ms)`);
    if (!walked.root) throw new CaptureError(walked.missing ?? "nothing to capture", 4);
    if (walked.elements > MAX_WALK) throw new CaptureError(`the page at ${width} px shows more than ${MAX_WALK} elements (${walked.elements}); one spec holds ${MAX_TREE_NODES} nodes \u2014 capture part of it with --root <selector>`, 5);
    const walk = { ...walkCount(walked), components: o.map ? o.map.names : null };
    const els = [];
    const collect = (e) => {
      els.push(e);
      for (const c of e.children) if (c.kind === "el") collect(c);
    };
    collect(walked.root);
    const unnamed = els.filter((e) => e.ownLabel && !e.component);
    if (unnamed.length) {
      const labels = await within(nativeLabels(context, page, unnamed.map((e) => e.path)), deadline, `reading the browser's own button labels (${o.timeout} ms)`);
      for (const e of unnamed) {
        const text = labels.get(e.path);
        if (text === void 0) e.dropped.push("button-label");
        else if (text.trim()) e.control = { text, placeholder: false, multiline: false };
      }
    }
    const items = els.map((e, i) => ({ nodeId: e.path, path: e.path, isText: e.text !== null, isPaint: false, isPlaceholder: e.control !== null && e.control.placeholder, sharesWith: null, assetSpec: e.media === "img", ...i === 0 ? { backgroundSpec: true } : {}, ...e.text?.styles ? { ownStyle: true } : {} }));
    for (const p of [walked.htmlPath, walked.bodyPath]) if (p) items.push({ nodeId: "page:" + p, path: p, isText: false, isPaint: false, isPlaceholder: false, sharesWith: null, ...p === walked.htmlPath ? { backgroundSpec: true } : {} });
    const rootRect = walked.root.rect;
    const measured = await within(page.evaluate(measureElements, { frameRect: rootRect, framePath: walked.root.path, keys: STYLE_KEYS, items, capture: true, ...o.root === null ? { canvas: true } : { behind: true } }), deadline, `measuring the page's elements (${o.timeout} ms)`);
    const byPathM = new Map(measured.map((m) => [m.nodeId, m]));
    const gone = measured.filter((m) => !m.found).length;
    if (gone) notes.push(`${gone} element(s) were gone by the time they were measured (the page changed while it was read)`);
    const textPaths = /* @__PURE__ */ new Set();
    for (const e of els) {
      if (e.text || e.control || e.children.some((c) => c.kind === "run" && !c.marker)) textPaths.add(e.path);
      for (const c of e.children) if (c.kind === "run" && c.marker) textPaths.add(c.marker.of);
    }
    const reading = `reading the fonts the page drew (${o.timeout} ms)`;
    const groups = /* @__PURE__ */ new Map();
    for (const e of els) {
      const styles = [e.text, ...e.children].flatMap((t) => t && "styles" in t && t.styles ? [t.styles] : []);
      const beside = e.children.flatMap((c) => c.kind === "run" && !c.marker && !c.letter ? [c.own ?? []] : []);
      if (styles.length || beside.length) groups.set(e.path, { paths: [e.path, ...styles.flatMap((s) => s.own), ...beside.flat()], words: true });
      for (const f of styles.flatMap((s) => s.fonts)) if (f.face) groups.set(f, { paths: f.paths, words: false });
    }
    const ownDrawn = await within(ownFamilies(context, page, groups), deadline, reading);
    const families = await within(renderedFamilies(context, page, [...textPaths].filter((p) => !ownDrawn.has(p))), deadline, reading);
    const markers = await within(markerFamilies(context, page, els.flatMap((e) => e.children.flatMap((c) => c.kind === "run" && c.marker && !ownDrawn.has(c.marker.of) && !families.has(c.marker.of) ? [c.marker.of] : []))), deadline, reading);
    const worded = els.filter((e) => e.control && !e.component).map((e) => e.path);
    const wordsOf = worded.length ? await within(controlWords(context, page, worded), deadline, `reading where the words of the page's controls are (${o.timeout} ms)`) : /* @__PURE__ */ new Map();
    const controls = els.filter((e) => /^(button|input|textarea|select)$/.test(e.tag) && !e.media).map((e) => e.path);
    const drawn = /* @__PURE__ */ new Map();
    if (controls.length) {
      const own3 = await within(page.evaluate(drawnControls, controls), deadline, `reading which controls the browser draws itself (${o.timeout} ms)`);
      const looks = own3.length ? await within(drawnLooks(browser, own3.map((u) => u.key), o.timeout).catch(() => null), deadline, `reading how the browser draws a control (${o.timeout} ms)`) : null;
      let unread = 0;
      const thick = (w, zoom) => zoom === 1 || w === 0 ? w : Math.max(1, Math.floor(w * zoom));
      for (const { path: path8, key, zoom } of own3) {
        const look = looks?.get(key);
        if (look) drawn.set(path8, { key, color: look.color, ...look.width !== void 0 ? { width: thick(look.width, zoom) } : {}, ...look.radius !== void 0 ? { radius: look.radius * zoom } : {} });
        else unread++;
      }
      if (unread) notes.push(`${unread} control(s) the browser draws itself in a way this could not read: written with their computed border, which is not what shows`);
    }
    const images = new Images(page, loaded, o.outRel, o.timeout, o.budget, deadline);
    const styleOf = (e) => byPathM.get(e.path)?.styles ?? {};
    const pageFaces = [...ownDrawn.values(), ...families.values(), ...markers.values(), ...[...wordsOf.values()].flatMap((w) => w.font ? [w.font] : [])].some((d) => standInOf(d.family) !== null) ? await within(ownFaces(page), deadline, reading) : /* @__PURE__ */ new Set();
    const passedOver = /* @__PURE__ */ new Set();
    const familyOf = (drawn2, stack) => {
      const pick = genericPick(drawn2, stack, pageFaces), first = firstFamily(stack);
      if (pick && "standIn" in pick && first !== "" && !/^(ui-)?monospace$/i.test(first)) passedOver.add(first);
      return pick && "standIn" in pick ? { family: pick.standIn, standsFor: pick.drawn } : { family: drawn2.family };
    };
    const inFace = (font, face) => {
      if (face.family === void 0) return { ...font, ...face };
      const { standsFor: _was, ...rest } = font;
      return { ...rest, ...face };
    };
    const faceOf = (drawn2, stack, asked, slanted) => {
      const face = drawn2 ? faceStyle(drawn2.face) : { weight: null, italic: false };
      const family = drawn2 ? familyOf(drawn2, stack) : { family: firstFamily(stack) }, weight = drawnWeight(face.weight, asked);
      return {
        ...family,
        // (a stand-in has a regular and a bold face only)
        weight: family.standsFor !== void 0 ? standInWeight(weight) : weight,
        italic: face.italic || slanted
      };
    };
    const fontOf2 = (e, placeholder = false, marker = false) => {
      const s = styleOf(e), hint = placeholder ? e.control?.hint : void 0;
      return {
        // (a placeholder's words ask for the ::placeholder's own family)
        ...faceOf(wordsOf.get(e.path)?.font ?? ownDrawn.get(e.path) ?? families.get(e.path) ?? (marker ? markers.get(e.path) : void 0), (hint?.family ?? "") || str2(s.fontFamily), num2(s.fontWeight, 400), /italic|oblique/.test(str2(s.fontStyle) || e.fontStyle)),
        size: num2(s.fontSize, 16),
        lineHeight: typeof s.lineHeight === "number" ? s.lineHeight : null,
        letterSpacing: num2(s.letterSpacing),
        color: (placeholder ? str2(s.placeholderColor) : "") || str2(s.color) || "rgb(0, 0, 0)",
        textAlign: e.textAlign,
        direction: e.direction,
        textTransform: str2(s.textTransform),
        textDecoration: str2(s.textDecoration) || e.textDecoration,
        ...hint ? { size: hint.size || num2(s.fontSize, 16), letterSpacing: hint.letterSpacing, textTransform: hint.transform, color: fadedBy(str2(s.placeholderColor) || str2(s.color) || "rgb(0, 0, 0)", hint.opacity) } : {}
      };
    };
    const styled = (t, e, text) => {
      const st = t.styles, space = t.space && !(st && st.parts.map((p) => p.text).join("") !== text) ? { space: t.space } : {};
      if (st && st.parts.map((p) => p.text).join("") !== text) return { mixed: true };
      if (!st) return { ...t.mixed ? { mixed: true } : {}, ...space };
      const own3 = fontOf2(e), stack = str2(styleOf(e).fontFamily);
      const asked = (w) => own3.standsFor !== void 0 ? standInWeight(w) : w;
      if (st.fonts.some((f) => f.rule)) Object.assign(own3, { weight: asked(num2(styleOf(e).fontWeight, 400)), italic: /italic|oblique/.test(e.fontStyle) });
      const worded2 = (i) => st.parts.some((p) => p.font === i && /[\p{L}\p{N}]/u.test(p.text));
      if (!worded2(void 0)) {
        const words = st.fonts.find((f, i) => f.face && !f.rule && f.family === stack && worded2(i)), drawn2 = words && ownDrawn.get(words);
        Object.assign(own3, { weight: asked(num2(styleOf(e).fontWeight, 400)), italic: /italic|oblique/.test(e.fontStyle) });
        if (drawn2 && words) {
          const as = familyOf(drawn2, words.family);
          delete own3.standsFor;
          Object.assign(own3, as, as.standsFor !== void 0 ? { weight: standInWeight(own3.weight) } : {});
        }
      }
      let flat = false;
      const signs = (f, i) => {
        const drawn2 = ownDrawn.get(f), face = drawn2 && faceStyle(drawn2.face), slanted = /italic|oblique/.test(f.style);
        if (!drawn2 || !face || f.family !== stack || worded2(i) || familyOf(drawn2, f.family).family === own3.family) return false;
        if ((face.weight ?? 0) >= Math.min(f.weight, 700) && (face.italic || !slanted)) return false;
        if (!/emoji/i.test(drawn2.family)) flat = true;
        return true;
      };
      const fonts = st.fonts.map((f, i) => ({
        ...inFace(own3, f.rule && f.face && f.family === stack ? { weight: own3.standsFor !== void 0 ? standInWeight(f.weight) : f.weight, italic: /italic|oblique/.test(f.style) } : f.face && !signs(f, i) ? faceOf(ownDrawn.get(f), f.family, f.weight, /italic|oblique/.test(f.style)) : {}),
        size: f.size,
        lineHeight: f.lineHeight,
        letterSpacing: f.letterSpacing,
        wordSpacing: f.wordSpacing ?? 0,
        color: fadedColor(f.color, f.opacity),
        textTransform: f.transform,
        textDecoration: f.decoration
      }));
      const runs = st.parts.map((p) => {
        const font = p.font === void 0 ? void 0 : fonts[p.font];
        return { text: p.text, ...font ? { font } : {} };
      });
      return { font: own3, runs, ...space, ...st.box ? { box: st.box } : {}, ...t.mixed || flat ? { mixed: true } : {} };
    };
    const arrows = /* @__PURE__ */ new Map(), missed = /* @__PURE__ */ new Map();
    const arrowsEnd = Date.now() + Math.max(0, deadline - Date.now()) / 2;
    let unreadArrows = 0;
    const arrowOf = async (e, color) => {
      const kind = e.arrow ?? "";
      let shape = arrows.get(kind);
      if (!shape && Date.now() >= arrowsEnd) unreadArrows++;
      else if (!shape && (missed.get(kind) ?? 0) < 3) {
        const read = await readArrow(context, page, { path: e.path, handle: e.tag === "textarea" }, async (p) => await within(p, deadline, `reading the arrow of a <select> (${o.timeout} ms)`)).catch((err) => {
          if (err instanceof CaptureError) throw err;
          return null;
        });
        if (read) {
          if (!read.cut) arrows.set(kind, read);
          shape = read;
        } else missed.set(kind, (missed.get(kind) ?? 0) + 1);
      }
      const png = shape && arrowPng(shape, color), k = png && images.made(png);
      if (!shape || !k) return null;
      const size2 = arrowSize(shape), corner = e.tag === "textarea" ? shape.of : void 0;
      return { image: { file: images.fileOf(k), sha256: k.sha, w: k.w, h: k.h, from: "source", scaleMode: "fill" }, rect: { x: e.rect.x + shape.x + (corner && e.direction !== "rtl" ? e.rect.w - corner.w : 0), y: e.rect.y + shape.y + (corner ? e.rect.h - corner.h : 0), ...size2 } };
    };
    const borderOf = (s) => {
      const from = str2(s.strokeFrom);
      const widths = sides(s.borderWidths);
      const color = paint(s.borderColor);
      if (!color || !widths.some((w) => w > 0) || from !== "border" && from !== "box-shadow" && from !== "outline") return null;
      const align = str2(s.strokeAlign);
      return { widths, color, from, align: align === "outside" || align === "center" ? align : "inside" };
    };
    const namedPicks = /* @__PURE__ */ new Map();
    const stoodIn = /* @__PURE__ */ new Map();
    const handed = (t) => {
      const inked = (t.runs ?? []).filter((r3) => r3.text.trim() !== ""), fonts = inked.length ? [...new Set(inked.map((r3) => r3.font ?? t.font))] : [t.font];
      for (const family of new Set(fonts.filter((f) => f.standsFor === void 0).map((f) => f.family))) {
        const like = standInOf(family), had = namedPicks.get(family);
        if (like === null) continue;
        if (had) had.count++;
        else namedPicks.set(family, { like, count: 1 });
      }
      for (const [was, as] of new Map(fonts.flatMap((f) => f.standsFor !== void 0 ? [[f.standsFor, f.family]] : []))) {
        const had = stoodIn.get(was);
        if (had) had.count++;
        else stoodIn.set(was, { as, count: 1 });
      }
      const line = t.control ? t.words && t.words.lines > 0 ? t.words.h / t.words.lines : 0 : t.rect.h / Math.max(1, t.lines);
      const drawn2 = (f) => f.standsFor !== void 0 && f.lineHeight === null && line > 0 ? { ...f, lineHeight: line } : f;
      if (drawn2(t.font) === t.font && !(t.runs ?? []).some((r3) => r3.font && drawn2(r3.font) !== r3.font)) return t;
      return { ...t, font: drawn2(t.font), ...t.runs ? { runs: t.runs.map((r3) => r3.font ? { ...r3, font: drawn2(r3.font) } : r3) } : {} };
    };
    const shaded = ({ value, fade }) => {
      if (value === null) return { shade: "mixed" };
      const { effects, lost } = textShadowsOf(value, fade);
      return { ...effects.length ? { effects } : {}, ...lost.length ? { shade: "color" } : {} };
    };
    const runText = (r3, parent) => {
      const t = { kind: "text", text: r3.text, rect: r3.rect, lines: r3.lines, ...r3.unwrapped ? { unwrapped: true } : {}, ...r3.room ? { room: r3.room } : {}, ...r3.fit ? { fit: r3.fit } : {}, ...r3.paints ? { paints: r3.paints } : {}, font: fontOf2(parent), ...styled(r3, parent, r3.text), ...r3.spread ? { spread: true } : {}, ...r3.unsure ? { unsure: true } : {}, ...r3.over ? { over: true } : {}, ...r3.hyphen ? { hyphen: true } : {}, ...r3.letter ? { letter: r3.letter } : {}, ...r3.cut !== void 0 ? { cut: r3.cut } : {}, ...shaded(shadeOf(r3)) };
      const m = r3.marker;
      const item = m ? parent.children.find((c) => c.kind === "el" && c.path === m.of) : void 0;
      if (!m || !item) return handed(t);
      return handed({ ...t, marker: true, font: { ...fontOf2(item, false, true), color: m.color || str2(styleOf(item).color) || t.font.color, textAlign: "start", textTransform: "none", textDecoration: "none" } });
    };
    const instances = { count: 0, byComponent: nullProto(), warnings: [], moreWarnings: 0 };
    const namedUnmapped = nullProto();
    const noteInstance = (msg) => {
      if (instances.warnings.length < MAX_INSTANCE_WARNINGS) instances.warnings.push(msg);
      else instances.moreWarnings++;
    };
    const holesOf = (el) => {
      if (el.background !== null && el.image?.from !== "screenshot" && el.backgroundImage?.from !== "screenshot") return null;
      const layers2 = [...el.image ? [el.image] : [], ...el.layers ?? [...el.backgroundImage ? [el.backgroundImage] : [], ...el.moreBackgroundImages ?? []]];
      const said = layers2.map((l) => {
        if ("type" in l) return l.stops.some((s) => /^#[0-9a-f]{6}00$/i.test(s.color)) ? "yes" : null;
        const k = images.kept.get(l.sha256), r3 = el.radius;
        return k ? seeThrough(k, l.scaleMode, el.rect, Array.isArray(r3) ? r3 : [r3 ?? 0, r3 ?? 0, r3 ?? 0, r3 ?? 0]) : "unread";
      });
      return said.includes(null) || !said.length ? null : said.includes("yes") ? "yes" : "unread";
    };
    const convert = async (e, isRoot) => {
      const s = styleOf(e);
      const radius = s.borderRadius;
      const border = borderOf(s);
      const look = border ? drawn.get(e.path) : void 0;
      const dropped = e.dropped.filter((d) => d !== "shadow" && d !== "gradient" && d !== "text-shadow");
      const approximated = (e.approximated ?? []).filter((a) => /^border-/.test(a) ? border !== null && border.from === "border" && look?.width === void 0 : a !== "fieldset-legend" || border !== null);
      const el = {
        kind: "el",
        path: e.path,
        tag: e.tag,
        name: e.name,
        rect: e.rect,
        display: e.display,
        position: e.position,
        zIndex: e.zIndex,
        ...e.float ? { float: true } : {},
        ...e.lifted ? { lifted: true } : {},
        ...e.sticking ? { sticking: e.sticking } : {},
        flexDirection: e.flexDirection,
        flexWrap: e.flexWrap,
        justifyContent: e.justifyContent,
        alignItems: e.alignItems,
        alignSelf: e.alignSelf,
        flexGrow: e.flexGrow,
        order: e.order,
        gridColumns: e.gridColumns,
        gridRows: e.gridRows,
        gridPlaced: e.gridPlaced,
        rowGap: e.rowGap,
        columnGap: e.columnGap,
        padding: sides(s.padding),
        background: isRoot && o.root === null ? null : paint(s.backgroundColor),
        border,
        ...look ? { drawn: look } : {},
        radius: typeof radius === "number" ? radius > 0 ? radius : null : Array.isArray(radius) ? sides(radius) : null,
        opacity: num2(s.opacity, 1),
        clip: e.clip,
        media: e.media,
        image: null,
        backgroundImage: null,
        text: null,
        dropped,
        ...approximated.length ? { approximated } : {},
        children: []
      };
      if (e.component && o.map) {
        const hit = o.map.get(e.component.name);
        if (hit && "entry" in hit) {
          const codeProps = nullProto();
          for (const [k, v] of e.component.props) Object.defineProperty(codeProps, k, { value: v, enumerable: true, writable: true, configurable: true });
          const given = nullProto();
          for (const [k, v] of e.component.slots ?? []) Object.defineProperty(given, k, { value: v, enumerable: true, writable: true, configurable: true });
          const u = figmaUsageOf(hit.entry, codeProps, e.component.text, e.component.name, { given, index: o.map });
          el.instance = { component: u.component, props: u.props, name: hit.entry.figma.name };
          const has = (s2) => s2.effects.length + s2.lost.length > 0;
          const of = [...has(shadowsOf(e.boxShadow, ringOf(border))) ? ["shadow"] : [], ...e.dropped.includes("gradient") ? ["gradient"] : [], ...e.component.text.trim() && has(textShadowsOf(e.textShadow)) ? ["text-shadow"] : []];
          if (of.length) el.unwritten = of.map((kind) => ({ kind, why: "instance" }));
          instances.count++;
          instances.byComponent[hit.entry.figma.name] = (instances.byComponent[hit.entry.figma.name] ?? 0) + 1;
          for (const w of u.warnings) noteInstance(`${e.path}: ${w.message}`);
          return el;
        }
      }
      if (e.codeName !== void 0 && o.map) {
        const hit = o.map.get(e.codeName);
        if (hit && "ambiguous" in hit) noteInstance(`${e.path}: ${e.codeName} is the code target of ${hit.ambiguous.length} map entries (${hit.ambiguous.slice(0, 3).map((x) => x.figma.name).join(", ")}): captured as plain layers, not an instance; give each its own export in the map`);
        else namedUnmapped[e.codeName] = (namedUnmapped[e.codeName] ?? 0) + 1;
      }
      if (e.text) {
        const text = e.text.drawn ?? str2(s.text);
        el.text = { kind: "text", text, rect: e.text.rect, lines: e.text.lines, ...e.text.unwrapped ? { unwrapped: true } : {}, ...e.text.room ? { room: e.text.room } : {}, ...e.text.fit ? { fit: e.text.fit } : {}, ...e.text.paints ? { paints: e.text.paints } : {}, font: fontOf2(e), ...styled(e.text, e, text), ...e.text.unsure ? { unsure: true } : {}, ...e.text.over ? { over: true } : {}, ...e.text.cut !== void 0 ? { cut: e.text.cut } : {}, ...shaded(shadeOf(e.text)), of: { path: e.path } };
        el.text = el.text.text ? handed(el.text) : null;
      }
      const words = wordsOf.get(e.path);
      if (e.control && e.control.text) el.text = handed({ kind: "text", text: controlText(e.control, e.tag, words), rect: e.rect, lines: 1, font: fontOf2(e, e.control.placeholder), control: e.control.multiline ? "lines" : true, ...e.control.unwrapped ? { unwrapped: true } : {}, ...words ? { words } : {}, ...shaded(controlShade(e)) });
      if (e.arrow !== void 0) {
        const arrow = await arrowOf(e, str2(s.color));
        if (arrow) el.arrow = arrow;
        else el.dropped.push(e.tag === "textarea" ? "resize-handle" : "select-arrow");
      }
      if (e.media) {
        let k = null, from = "source";
        if (e.media === "img") {
          const a = s.assetIdentity;
          const src = a && typeof a === "object" && !Array.isArray(a) && typeof a.src === "string" ? a.src : e.src ?? "";
          k = await images.source(src);
        }
        if (!k) {
          k = await images.screenshot(e.path, false);
          from = "screenshot";
        }
        if (k) el.image = { file: images.fileOf(k), sha256: k.sha, w: k.w, h: k.h, from, ...from === "source" ? fitOf(e.objectFit, k, e.rect) : { scaleMode: "fill" } };
      }
      const page2 = isRoot ? walked.canvas : void 0;
      const back = e.backgrounds && (page2 ? page2.from === "html" ? backgroundsOf(e.backgrounds, page2.body) : backgroundsOf(onCanvas(e.backgrounds, page2.edges), e.rect, page2.html) : backgroundsOf(e.backgrounds, e.rect));
      const shot = el.image?.from === "screenshot";
      if (back && !shot) el.unwritten = back.lost.map((why) => ({ kind: "gradient", why }));
      if (e.backgroundImages.length && !e.media) {
        const layers2 = [];
        for (const b of e.backgroundImages) {
          const k = await images.source(b.url);
          if (!k) break;
          layers2.push({ file: images.fileOf(k), sha256: k.sha, w: k.w, h: k.h, from: "source", ...bgFitOf(b.size, b.repeat, k, e.rect) });
        }
        const [top, ...under] = layers2;
        if (top && layers2.length === e.backgroundImages.length) {
          el.backgroundImage = top;
          if (under.length) el.moreBackgroundImages = under;
        } else {
          const shot2 = await images.screenshot(e.path, e.children.length > 0 || e.text !== null);
          if (shot2) {
            el.backgroundImage = { file: images.fileOf(shot2), sha256: shot2.sha, w: shot2.w, h: shot2.h, from: "screenshot", scaleMode: "fill" };
            delete el.unwritten;
          } else el.dropped.push("image");
        }
      }
      if (back && !shot && el.backgroundImage?.from !== "screenshot" && back.layers.some(isGradientLayer)) {
        const pictures = [...el.backgroundImage ? [el.backgroundImage] : [], ...el.moreBackgroundImages ?? []];
        el.layers = back.layers.flatMap((l) => {
          const p = isGradientLayer(l) ? l : pictures.shift();
          return p ? [p] : [];
        });
        el.layers.push(...pictures);
        if (back.approx.length) el.approximated = [...el.approximated ?? [], ...back.approx];
      }
      if ((shot || el.backgroundImage?.from === "screenshot") && (e.backgrounds || e.boxShadow !== void 0)) el.pictured = true;
      if (e.boxShadow !== void 0) {
        const { effects, lost, overRing } = shadowsOf(e.boxShadow, el.image?.from === "screenshot" || el.backgroundImage?.from === "screenshot" ? null : ringOf(border));
        if (effects.length) el.effects = effects;
        if (overRing) el.overRing = true;
        if (e.insetBorder) el.insetBorder = e.insetBorder;
        const holes = effects.some((s2) => s2.type === "drop_shadow") ? holesOf(el) : null;
        if (holes) el.seeThrough = holes;
        if (lost.length) el.unwritten = [...el.unwritten ?? [], ...lost.map((why) => ({ kind: "shadow", why }))];
      }
      if (e.oddPicture && !e.media && el.backgroundImage?.from !== "screenshot" && !el.dropped.includes("image")) el.dropped.push("image");
      if (!el.unwritten?.length) delete el.unwritten;
      let run = 0;
      for (const c of e.children) el.children.push(c.kind === "el" ? await convert(c, false) : { ...runText(c, e), of: { path: e.path, run: run++ } });
      return el;
    };
    const root = await convert(walked.root, true);
    for (const [was, { as, count: count2 }] of stoodIn) notes.push(`${count2} text(s) ask for a generic font family only and are drawn in ${was}, which Figma does not offer: written in ${as} (the same letter widths, so the lines break as on the page; its strokes are lighter) and counted as approximated (generic-font)${passedOver.size ? `; the browser has none of ${[...passedOver].slice(0, 5).map((f) => `"${f}"`).join(", ")}, named before the generic family` : ""}. A file without ${as} refuses the write: ${as} is the font to enable then, not ${was}`);
    for (const [family, { like, count: count2 }] of namedPicks) notes.push(`${count2} text(s) are in ${family}, a font the page names itself: written in ${family}, never in another. Figma does not offer ${family} where the browser has it (on a Mac), so figma_write refuses this screen unless the file has that font, and there is none to install \u2014 name a font Figma has in the page's CSS (${like} has the same letter widths) or the generic family alone, then capture again`);
    if (unreadArrows) notes.push(`${unreadArrows} arrow(s) of a <select> or resize handle(s) of a <textarea> were not read, to keep within --timeout: counted as dropped (a longer --timeout reads them)`);
    const late = pastDeadline(deadline, `reading the page at ${width} px (${o.timeout} ms)`);
    if (late) throw late;
    const htmlBg = paint(byPathM.get("page:" + walked.htmlPath)?.styles.backgroundColor);
    const bodyBg = walked.bodyPath ? paint(byPathM.get("page:" + walked.bodyPath)?.styles.backgroundColor) : null;
    const behind = byPathM.get(o.root === null ? "page:" + walked.htmlPath : walked.root.path)?.styles.paintedBy;
    const shownBg = behind !== null && typeof behind === "object" && !Array.isArray(behind) ? paint(behind.backgroundColor) : null;
    const box = byPathM.get("page:" + (walked.bodyPath ?? ""))?.styles, at2 = box ? { x: num2(box.x) + rootRect.x, y: num2(box.y) + rootRect.y, w: num2(box.width), h: num2(box.height) } : null;
    const canvas = walked.canvas, ownHtml = canvas?.from === "html", htmlBack = canvas?.backgrounds && backgroundsOf(canvas.backgrounds, root.rect, canvas.html);
    const onPage = { ...htmlBack?.layers.some(isGradientLayer) ? { layers: htmlBack.layers.filter(isGradientLayer) } : {}, ...htmlBack?.lost.length ? { unwritten: htmlBack.lost.map((why) => ({ kind: "gradient", why })) } : {} };
    const { layers, unwritten: _unwritten, effects: _effects, ...bare } = root, { layers: _layers, ...own2 } = root, bodyPaints = ownHtml && (bodyBg !== null || layers !== void 0 || root.backgroundImage !== null);
    const htmlDropped = htmlBack && (canvas?.oddPicture || htmlBack.layers.some((l) => !isGradientLayer(l))) ? ["image"] : [], htmlApprox = htmlBack?.approx.length ? { approximated: htmlBack.approx } : {};
    const onHtml = o.root === null && (htmlBg !== null && bodyBg !== null && htmlBg !== bodyBg || root.border !== null || bodyPaints) && at2 && at2.w > 0 && at2.h > 0 && !root.instance ? {
      ...bare,
      path: walked.htmlPath,
      tag: "html",
      name: "html",
      display: "block",
      padding: [0, 0, 0, 0],
      background: null,
      border: null,
      radius: null,
      opacity: 1,
      image: null,
      backgroundImage: null,
      text: null,
      dropped: htmlDropped,
      ...canvas ? ownHtml ? { ...onPage, ...htmlApprox } : layers ? { layers } : {} : {},
      children: [{ ...canvas && !ownHtml && layers ? { ...own2, backgroundImage: null, moreBackgroundImages: [] } : root, rect: at2, background: bodyBg, clip: false }]
    } : null;
    if (!onHtml && ownHtml) Object.assign(root, onPage, htmlApprox, { dropped: [...root.dropped, ...htmlDropped] });
    const doc = { name: o.name, width, url: o.url, document: o.root === null, background: ownHtml ? htmlBg : shownBg ?? htmlBg ?? bodyBg, root: onHtml ?? root };
    const r = captureSpec(doc);
    if (!r.ok) throw new CaptureError(`${r.error} \u2014 capture part of the page with --root <selector> (a section, the main column)`, 5);
    for (const [kind, by] of Object.entries(r.why)) {
      const n = r.stats.dropped[kind]?.count ?? 0;
      notes.push(`${kind.replace("-", " ")} not written on ${n} element(s): ${Object.entries(by).map(([w, c]) => `${w} (${c})`).join("; ")}`);
    }
    if (r.fits.length) notes.push(`${r.fits.length} layer(s) have a shadow beside a border or ring written with another spread than the page's CSS, so that Figma draws the page's: such a shadow no longer has the numbers of an effect style of the file made from that CSS, so figma_write binds it to none and counts it under unbound`);
    const ids = new Map([...images.kept.values()].map((k) => [images.fileOf(k), k.sha]));
    const problems = checkCaptured(r.spec, (f) => ids.get(f) ?? null);
    if (problems.length) throw new Error(`the spec for ${width} px fails the tree spec's own check \u2014 a bug in the capture, nothing written:
${problems.slice(0, 10).join("\n")}`);
    for (const c of r.candidates) {
      const bad = checkCaptured(c.spec, (f) => ids.get(f) ?? null);
      if (bad.length) throw new Error(`the candidate component ${c.name} for ${width} px fails the tree spec's own check \u2014 a bug in the capture, nothing written:
${bad.slice(0, 10).join("\n")}`);
    }
    const paths = o.root === null ? [walked.htmlPath, ...r.paths.slice(1)] : r.paths;
    return { doc, spec: r.spec, paths, textOf: r.textOf, shots: r.shots, fits: r.fits, walk, stats: r.stats, images: [...images.kept.values()], skipped: walked.skipped, notes, outRel: o.outRel, instances, namedUnmapped, candidates: r.candidates };
  } finally {
    await within(context.close(), Date.now() + CLOSE_MS, "closing the page").catch(() => void 0);
  }
}
async function stillDrawn(o, at2, paths) {
  const res = resolvePlaywright(o.project);
  if (!res.ok) return null;
  const launched = await launch(res, o.project, o.browserPath);
  if ("error" in launched) return null;
  try {
    const context = await launched.browser.newContext(contextOptions(at2.map.viewport));
    await context.addInitScript({ content: INIT_SCRIPT });
    const page = await context.newPage();
    page.setDefaultTimeout(o.timeout);
    await settle(page, at2.url, at2.map.ready, o.timeout);
    const found = await within(page.evaluate(drawnControls, paths), Date.now() + o.timeout, "reading which controls the browser draws itself");
    return new Map(found.map((u) => [u.path, u.key]));
  } catch {
    return null;
  } finally {
    await within(launched.browser.close(), Date.now() + CLOSE_MS, "closing the browser").catch(() => void 0);
  }
}
function summaryLine(name, results, fonts, reportRel) {
  const sum = (o) => Object.values(o).reduce((a, n) => a + n, 0);
  const total = (o) => Object.values(o).reduce((a, t) => a + t.count, 0);
  const per = results.map((r) => `${r.doc.width}: ${r.stats.nodes} nodes (${r.stats.frames} frames, ${r.stats.texts} texts, ${r.stats.instances} instances, ${r.stats.images} images, ${r.candidates.length} candidate components; ${sum(r.skipped)} skipped, ${total(r.stats.dropped)} dropped, ${total(r.stats.approximated)} approximated)`).join(" \xB7 ");
  return `${TOOL}: ${name} \u2014 ${per}; ${fonts} font${fonts === 1 ? "" : "s"} \u2192 ${reportRel}`;
}
async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (!argv.length) {
    console.error(USAGE);
    return 2;
  }
  const OPTIONS = {
    url: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    root: { type: "string" },
    name: { type: "string" },
    out: { type: "string" },
    project: { type: "string" },
    ready: { type: "string" },
    timeout: { type: "string" },
    "browser-path": { type: "string" },
    map: { type: "string" },
    "no-instances": { type: "boolean" },
    "no-bind": { type: "boolean" },
    check: { type: "boolean" },
    verify: { type: "string" },
    help: { type: "boolean", short: "h" }
  };
  const { values: f } = cliParse(TOOL, argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: false }));
  const usage = (msg) => {
    console.error(`${TOOL}: ${msg}
${USAGE}`);
    return 2;
  };
  const project = path7.resolve(f.project ?? ".");
  if (!fs9.existsSync(project) || !fs9.statSync(project).isDirectory()) return usage(`--project ${project} is not a directory`);
  const timeout = f.timeout === void 0 ? 3e4 : Number(f.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) return usage("--timeout must be a positive number of milliseconds");
  if (f.check) {
    for (const k of ["url", "width", "height", "root", "name", "out", "ready", "map", "no-instances", "no-bind", "verify"]) if (f[k] !== void 0) return usage(`--${k} does not apply to --check`);
  } else if (f.verify !== void 0) {
    for (const k of ["height", "root", "ready", "map", "no-instances", "no-bind"]) if (f[k] !== void 0) return usage(`--${k} does not apply to --verify (the capture's page map says how the page was opened)`);
    const vWidth = f.width === void 0 ? void 0 : Number(f.width);
    if (vWidth !== void 0 && !(f.width !== void 0 && /^\d+$/.test(f.width) && vWidth >= 100 && vWidth <= 4096)) return usage(`--width with --verify is the one width the screen was captured at (100 to 4096 px), got '${f.width ?? ""}'`);
    if (f.verify.trim() === "") return usage("--verify must name the written screen's export");
    if (f.name !== void 0 && !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(f.name)) return usage(`--name must be letters, digits, . _ - (at most 80, starting with a letter or digit), got '${f.name}'`);
    const vOut = path7.resolve(project, f.out ?? path7.join("design", "capture"));
    const vOutRel = path7.relative(project, vOut).split(path7.sep).join("/");
    if (vOutRel === "" || vOutRel.startsWith("..") || path7.isAbsolute(vOutRel)) return usage(`--out must be a directory inside --project (${project})`);
    return await verifyCapture({
      project,
      stillDrawn: (at2, paths) => stillDrawn({ project, browserPath: f["browser-path"], timeout }, at2, paths),
      exportFile: f.verify,
      outRel: vOutRel,
      name: f.name,
      width: vWidth,
      url: f.url,
      timeout,
      browserPath: f["browser-path"],
      tool: TOOL,
      escapes: (files, dirs) => outputEscape(project, [vOut, ...dirs ?? []], files)
    });
  } else if (!f.url) return usage("--url is required");
  const widths = (f.width ?? "1280").split(",").map((w) => w.trim());
  if (!widths.every((w) => /^\d+$/.test(w) && Number(w) >= 100 && Number(w) <= 4096)) return usage(`--width must be one width or a comma list, each a whole number of px from 100 to 4096 (got '${f.width ?? ""}')`);
  const widthList = [...new Set(widths.map(Number))];
  const height = f.height === void 0 ? 800 : Number(f.height);
  if (!Number.isInteger(height) || height < 100 || height > 4096) return usage("--height must be a whole number of px from 100 to 4096");
  if (f.ready !== void 0 && f.ready.trim() === "") return usage("--ready must be a selector or none");
  if (f.root !== void 0 && f.root.trim() === "") return usage("--root must be a CSS selector");
  const name = f.name ?? nameFromUrl(f.url ?? "");
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(name)) return usage(`--name must be letters, digits, . _ - (at most 80, starting with a letter or digit), got '${name}'`);
  const outAbs = path7.resolve(project, f.out ?? path7.join("design", "capture"));
  const outRel = path7.relative(project, outAbs).split(path7.sep).join("/");
  if (outRel === "" || outRel.startsWith("..") || path7.isAbsolute(outRel)) return usage(`--out must be a directory inside --project (${project}), where the MCP server reads it from`);
  const fileOf = (rel) => path7.join(project, ...rel.split("/"));
  const specRel = (w) => `${outRel}/${name}@${w}.json`;
  const pageMapRel = (w) => `${outRel}/${name}@${w}.paths.json`;
  const reportRel = `${outRel}/${name}.capture.json`;
  const outDirs = [outAbs, path7.join(outAbs, "images")];
  const escaped = f.check ? null : outputEscape(project, outDirs, [...widthList.flatMap((w) => [fileOf(specRel(w)), fileOf(pageMapRel(w))]), fileOf(reportRel)]);
  if (escaped !== null) return usage(`--out must stay inside --project on disk: ${escaped} \u2014 nothing written`);
  let url = f.url ?? "";
  if (!f.check && !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    const file = path7.resolve(url);
    if (!fs9.existsSync(file)) return usage(`--url ${url} is not a URL, and no file is there`);
    url = "file://" + file.split(path7.sep).join("/").replace(/^([A-Za-z]):/, "/$1:");
  }
  if (f.map !== void 0 && f["no-instances"]) return usage("--map and --no-instances: give one (--no-instances reads no component)");
  let map = null;
  let mapRel = null;
  if (!f.check && !f["no-instances"]) {
    const found = findMapFile(project);
    const file = f.map !== void 0 ? path7.resolve(project, f.map) : found.missing ? null : found.file;
    if (file !== null) {
      if (!fs9.existsSync(file)) return usage(`--map ${f.map ?? file} is not a file`);
      const m = readJson(file, isCodeConnectMap);
      if (!("doc" in m)) return usage(`cannot read the component map ${file}: ${m.error}`);
      map = mapEntriesByCode(m.doc);
      mapRel = path7.relative(project, file).split(path7.sep).join("/");
    }
  }
  const browserPath = f["browser-path"];
  if (browserPath !== void 0) {
    const bad = browserPathError(browserPath);
    if (bad !== null) return rendererUnavailable(bad, null, TOOL, "captured or written");
  }
  const res = resolvePlaywright(project);
  if (!res.ok) return rendererUnavailable(res.reason, res.hint, TOOL, "captured or written");
  const launched = await launch(res, project, browserPath);
  if ("error" in launched) return rendererUnavailable(launched.error, launched.hint, TOOL, "captured or written");
  const browser = launched.browser;
  const results = [];
  const budget = new ImageBudget();
  try {
    if (f.check) {
      console.log(`ok  ${res.pkg} ${res.version} (from ${path7.relative(project, res.file) || res.file}) \xB7 chromium ${browser.version()}${browserPath !== void 0 ? ` (--browser-path ${browserPath})` : ""} \u2014 ready to capture`);
      return 0;
    }
    const ready = f.ready === void 0 || f.ready === "none" ? null : f.ready;
    for (const w of widthList) results.push(await captureWidth(browser, w, { url, name, root: f.root ?? null, height, ready, timeout, outRel, budget, map }));
  } catch (e) {
    if (e instanceof CaptureError) {
      console.error(`${TOOL}: ${e.message} \u2014 nothing written.`);
      return e.exit;
    }
    if (pwErrorKind(e) === "gone") {
      console.error(`${TOOL}: the page or browser closed or crashed (${firstLine(e)}) \u2014 nothing written. Run again; if it recurs, run --check.`);
      return 4;
    }
    if (pwErrorKind(e) === "timeout") {
      console.error(`${TOOL}: timed out \u2014 ${firstLine(e)} \u2014 nothing written.`);
      return 4;
    }
    throw e;
  } finally {
    await within(browser.close(), Date.now() + CLOSE_MS, "closing the browser").catch(() => void 0);
  }
  const images = /* @__PURE__ */ new Map();
  for (const r of results) for (const k of r.images) images.set(r.outRel + "/images/" + k.sha + "." + k.ext, k);
  const ops = results.map((r) => ({ op: "createTree", treeFile: specRel(r.doc.width), ...f["no-bind"] ? {} : { bind: true } }));
  const candidateRel = (w, c) => `${outRel}/${name}@${w}.candidates/${c.slug}.tree.json`;
  const candidateDirs = results.map((r) => path7.join(outAbs, `${name}@${r.doc.width}.candidates`));
  const candidateFiles = results.flatMap((r) => r.candidates.map((c) => candidateRel(r.doc.width, c)));
  const late = outputEscape(project, [...outDirs, ...candidateDirs], [...[...images.keys(), ...ops.map((o) => o.treeFile), ...results.map((r) => pageMapRel(r.doc.width)), ...candidateFiles, reportRel].map(fileOf)]);
  if (late !== null) return usage(`--out must stay inside --project on disk: ${late} \u2014 nothing written`);
  fs9.mkdirSync(path7.join(outAbs, "images"), { recursive: true });
  for (const [rel, k] of images) if (!fs9.existsSync(fileOf(rel))) writeFileAtomic(fileOf(rel), k.bytes);
  const imageFiles = new Set(images.keys());
  results.forEach((r, i) => writeFileAtomic(fileOf(ops[i]?.treeFile ?? ""), JSON.stringify(r.spec, null, 1) + "\n"));
  const readySel = f.ready === void 0 || f.ready === "none" ? null : f.ready;
  results.forEach((r, i) => {
    const pm = {
      schema: PAGE_MAP_SCHEMA,
      name,
      width: r.doc.width,
      spec: ops[i]?.treeFile ?? "",
      url,
      root: f.root ?? null,
      ready: readySel,
      viewport: { w: r.doc.width, h: height },
      paints: true,
      ...Object.keys(lostOf(r.stats)).length ? { lost: lostOf(r.stats) } : {},
      walk: r.walk,
      tree: pageMapTree(r.spec, r.paths, drawnButtons(r.doc.root), r.textOf, r.shots, r.fits)
    };
    writeFileAtomic(fileOf(pageMapRel(r.doc.width)), JSON.stringify(pm) + "\n");
  });
  results.forEach((r, i) => {
    const dirAbs = candidateDirs[i] ?? "";
    for (const old of fs9.existsSync(dirAbs) ? fs9.readdirSync(dirAbs) : []) if (old.endsWith(".tree.json")) fs9.rmSync(path7.join(dirAbs, old), { force: true });
    if (!r.candidates.length) return;
    fs9.mkdirSync(dirAbs, { recursive: true });
    for (const c of r.candidates) writeFileAtomic(fileOf(candidateRel(r.doc.width, c)), JSON.stringify(c.spec, null, 1) + "\n");
  });
  const fonts = [];
  for (const r of results) for (const ft of r.stats.fonts) if (!fonts.some((x) => x.family === ft.family && x.style === ft.style)) fonts.push(ft);
  const report = {
    url: f.url,
    name,
    fonts,
    fontsNote: "every family and style the specs use; a font the Figma file lacks is refused when the spec lands (with the closest names it has), never swapped" + (results.some((r) => r.stats.approximated["generic-font"]) ? " \u2014 but for text that asks for a generic CSS family only (monospace) and that the browser draws in a font Figma does not offer (Courier, on a Mac): it is written in the font of the same letter widths that Figma has (Courier New) and counted under approximated as generic-font; a font the page names itself is never written as another" : ""),
    map: mapRel,
    widths: results.map((r, i) => ({
      width: r.doc.width,
      height: r.doc.root.rect.h,
      spec: ops[i]?.treeFile,
      pageMap: pageMapRel(r.doc.width),
      nodes: r.stats.nodes,
      frames: r.stats.frames,
      texts: r.stats.texts,
      images: r.stats.images,
      depth: r.stats.depth,
      fonts: r.stats.fonts,
      dropped: r.stats.dropped,
      approximated: r.stats.approximated,
      skipped: r.skipped,
      notes: r.notes,
      instances: { count: r.instances.count, byComponent: r.instances.byComponent, warnings: r.instances.warnings, ...r.instances.moreWarnings ? { moreWarnings: r.instances.moreWarnings } : {} },
      namedUnmapped: r.namedUnmapped,
      candidates: r.candidates.map((c) => ({ name: c.name, count: c.count, nodes: c.nodes, paths: c.paths, specFile: candidateRel(r.doc.width, c) }))
    })),
    candidatesNote: CANDIDATES_NOTE,
    images: [...imageFiles],
    notWritten: "a gradient that Figma cannot draw (one that repeats, is tiled, stays with the window or is in the letters of a text) and the shadow of a box that paints nothing (each width's notes say how many of which), pseudo-element content (::before/::after), transforms and filters, and a button label, a select's arrow or a textarea's resize handle that could not be read: not captured",
    ops
  };
  writeFileAtomic(fileOf(reportRel), JSON.stringify(report, null, 2) + "\n");
  console.log(summaryLine(name, results, fonts.length, reportRel));
  console.log(JSON.stringify({ ops }));
  return 0;
}
if (import.meta.main) runCli(main, { name: TOOL, errorLine: (e) => `${TOOL}: ${errMsg(e)}` });
export {
  CANDIDATES_NOTE,
  CaptureError,
  ImageBudget,
  USAGE,
  captureWidth,
  keptShot,
  main,
  nameFromUrl,
  outputEscape,
  pastDeadline,
  summaryLine,
  within
};

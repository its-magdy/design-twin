// probe-control.ts — a capture check only (verify-probe --tags; capture-verify.ts): what the form controls a captured
// screen was made from show on the page.
//
// In a capture an <input>, <select> or <textarea> is the element its frame was made from, and its value (or its
// placeholder) is the TEXT inside that frame. A control draws those words itself: no text node holds them and no Range
// reaches them. So they are read here: the string shown, where its line starts and how wide it is, set with a canvas in the
// control's own font. What cannot be read exactly (the room a native <select> keeps before its words, where a <textarea>
// wraps) comes with how far off it can be (`slack`): the compare says "not checked" within it, and a difference beyond it.
// What a control draws that a capture cannot write (a password's dots, a list box's options) is named, never passed over.
import type { PageDocument, PageElement, PageStyle, PageWindow } from "./page-dom.ts";
import type { Rect } from "./probe-page.ts";

declare const document: PageDocument;
declare const window: PageWindow;
declare const scrollX: number;
declare const scrollY: number;
declare function getComputedStyle(el: PageElement, pseudo?: string | null): PageStyle;

/** A line of text as a TEXT node's styles.textBox holds it, in page coordinates. */
export interface ControlBox { x: number; w: number; ink: { x: number; w: number }; slack?: { x?: number; w?: number; why: string } }
/** One control, as the page shows it now. */
export interface ControlRead {
  nodeId: string;
  tag: string;
  /** the string it shows ("" when none); null: it draws something that is no string (`why`, or `picture`) */
  shows: string | null;
  /** the string is its placeholder, drawn in the ::placeholder's own style */
  placeholder?: { opacity: number; fontFamily: string; fontSize: string; fontWeight: string; letterSpacing: string; textTransform: string };
  /** why what it draws is not a string that can be read */
  why?: string;
  /** a check box, a slider, a date field…: the capture writes what it draws as a picture */
  picture?: true;
  /** a <select> the browser draws an arrow on, which the capture does not write */
  arrow?: true;
  box?: ControlBox;
  /** why there is no `box` though it shows words */
  boxWhy?: string;
}

/** In the page: what each item's element shows, when it is a form control (any other element, or one that is gone, has no
 *  row). SELF-CONTAINED but for window.__dt (page-runtime.ts). */
export function readControls(input: { items: Array<{ nodeId: string; path: string }> }): ControlRead[] {
  const dt = window.__dt;
  dt.calm(true);
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const pageRect = (e: PageElement): Rect => { const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; };
  const ROOM = 24; // the most a native control keeps free beside its words (a select's inset and arrow, a spin button, a clear button)
  return input.items.flatMap((item): ControlRead[] => {
    const el = dt.find(item.path), tag = el ? el.tagName.toLowerCase() : "";
    if (!el || (tag !== "input" && tag !== "select" && tag !== "textarea")) return [];
    const type = tag === "input" ? (el.type || "text").toLowerCase() : "";
    const arrow = tag === "select" && !el.multiple && (el.size ?? 0) <= 1 && getComputedStyle(el).getPropertyValue("appearance").trim() !== "none";
    const row = (more: Partial<ControlRead>): ControlRead[] => [{ nodeId: item.nodeId, tag, shows: null, ...(arrow ? { arrow } : {}), ...more }];
    const button = /^(button|submit|reset)$/.test(type);
    if (tag === "input" && !button && !/^(text|search|email|url|tel|number|password)$/.test(type)) return row({ picture: true });
    const value = el.value ?? "", hint = tag === "select" || button ? "" : el.getAttribute("placeholder") ?? "";
    let shown = value, placeholder = false;
    if (tag === "select") {
      const c = dt.controlText(el);
      if (c !== null && "why" in c) return el.children.length ? row({ why: `${c.why}: the capture writes none of them` }) : row({ shows: "" });
      shown = c !== null ? c.text : "";
    } else if (button) {
      // (without a value a submit or reset button shows the browser's own word for it)
      if (type !== "button" && !el.hasAttribute("value") && value === "") return row({ why: `an <input type="${type}"> without a value shows the browser's own label: the capture does not write it` });
    } else if (value !== "" && !/^(none)?$/.test(getComputedStyle(el).getPropertyValue("-webkit-text-security").trim())) {
      return row({ why: `${type === "password" ? "a password field" : `this <${tag}>`} draws a dot for each character: the capture does not write them` });
    } else if (type === "password" && value !== "") return row({ why: "a password field draws a dot for each character: the capture does not write them" });
    else if (value === "") { shown = hint; placeholder = hint.trim() !== ""; }
    const cs = getComputedStyle(el), ps = placeholder ? getComputedStyle(el, "::placeholder") : cs;
    const get = (k: string): string => cs.getPropertyValue(k).trim(), px = (k: string): number => parseFloat(get(k)) || 0;
    const opacity = parseFloat(ps.getPropertyValue("opacity"));
    const own = (k: string): string => ps.getPropertyValue(k).trim();
    const styled = placeholder ? { placeholder: { opacity: Number.isFinite(opacity) ? opacity : 1, fontFamily: own("font-family"), fontSize: own("font-size"), fontWeight: own("font-weight"), letterSpacing: own("letter-spacing"), textTransform: own("text-transform") } } : {};
    const text = tag === "textarea" ? shown.replace(/\r\n?/g, "\n") : shown.replace(/[\r\n]+/g, tag === "select" ? " " : "");
    if (!text.trim()) return row({ shows: "" });
    const out = row({ shows: text, ...styled }), first = out[0];
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen || !first) return out;
    // (from its longhands: the `font` shorthand is empty when a feature it cannot say is set)
    pen.font = `${own("font-style")} ${own("font-weight")} ${own("font-size")} ${own("font-family")}`;
    const spacing = own("letter-spacing"), words = own("word-spacing");
    pen.letterSpacing = /px$/.test(spacing) ? spacing : "0px";
    pen.wordSpacing = /px$/.test(words) ? words : "0px";
    const tt = own("text-transform");
    const cased = (t: string): string => (tt === "uppercase" ? t.toUpperCase() : tt === "lowercase" ? t.toLowerCase() : tt === "capitalize" ? t.replace(/(^|[^\p{L}\p{N}\p{M}'\u2019])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()) : t);
    // a turned or skewed control has no upright line to compare
    for (let e: PageElement | null = el; e; e = dt.parent(e)) {
      const st = getComputedStyle(e), m = /^matrix\(([^)]+)\)$/.exec(st.getPropertyValue("transform").trim()), n = (m?.[1] ?? "").split(",").map(Number);
      if (/^matrix3d/.test(st.getPropertyValue("transform").trim()) || !/^(none)?$/.test(st.getPropertyValue("rotate").trim()) || (m && (Math.abs(n[1] ?? 0) > 0.001 || Math.abs(n[2] ?? 0) > 0.001 || (n[0] ?? 1) <= 0))) {
        first.boxWhy = "the control is turned, mirrored or skewed: where its words are cannot be worked out";
        return out;
      }
    }
    // px of its own per px of the page: a scale or a zoom, on it or around it, enlarges its words too
    const box = pageRect(el), sidesW = px("border-left-width") + px("padding-left") + px("border-right-width") + px("padding-right");
    const full = px("width") + (get("box-sizing") === "border-box" ? 0 : sidesW), scale = full > 0 ? box.w / full : 1;
    const left = px("border-left-width") + px("padding-left"), right = full - px("border-right-width") - px("padding-right"), room = right - left;
    const indentOf = get("text-indent"), indent = /%$/.test(indentOf) ? (room * parseFloat(indentOf)) / 100 : parseFloat(indentOf) || 0;
    const rtl = get("direction") === "rtl", align = get("text-align");
    const side = /center/.test(align) ? "center" : /right/.test(align) || (align === "end" ? !rtl : !/left/.test(align) && rtl) ? "right" : "left";
    const wraps = tag === "textarea" && !/^(pre|nowrap)$/.test(get("white-space")) && get("text-wrap-mode") !== "nowrap" && (el.getAttribute("wrap") ?? "").toLowerCase() !== "off";
    // how far the pen gets over a string that starts `by` px in: a tab goes on to the next tab stop (the one after, when it is nearer than half a space: as Chromium does)
    const tabSize = own("tab-size"), tabs = parseFloat(tabSize), stop = /px$/.test(tabSize) ? tabs : (Number.isFinite(tabs) ? tabs : 8) * pen.measureText(" ").width;
    const advance = (t: string, by = 0): number => t.split("\t").reduce((at, part, i) => {
      const near = i === 0 || !(stop > 0) ? at : (Math.floor(at / stop) + 1) * stop;
      return (near - at < pen.measureText(" ").width / 2 && near > at ? near + stop : near) + pen.measureText(part).width;
    }, by) - by;
    // each line from its first letter to its last, as the design's ink runs; the spaces before it move it
    const lines = text.split("\n").map((l, i) => ({ l, by: i === 0 ? indent : 0 })).filter(({ l }) => l.trim()).map(({ l, by }) => {
      const t = cased(tag === "select" ? l.replace(/\s+/g, " ").trim() : l), letters = t.trim(), chars = Array.from(letters), whole = advance(t, by);
      const before = advance(t.slice(0, t.length - t.trimStart().length), by), w = advance(t.trimEnd(), by) - before;
      const from = whole + by > room ? (rtl ? right - by - whole : left + by) : side === "center" ? left + (room - whole + (rtl ? -by : by)) / 2 : side === "right" ? right - whole - (rtl ? by : 0) : left + (rtl ? 0 : by);
      const z = pen.measureText(chars[chars.length - 1] ?? ""), start = -(pen.measureText(chars[0] ?? "").actualBoundingBoxLeft ?? 0), end = z.width - (z.actualBoundingBoxRight ?? z.width);
      return { over: whole + by > room + 0.5, x: from + (rtl ? 0 : before), w, start, end };
    });
    const at = lines.reduce((a, b) => (b.x < a.x ? b : a)), wide = lines.reduce((a, b) => (b.w > a.w ? b : a)), over = lines.some((l) => l.over);
    const size = parseFloat(ps.getPropertyValue("font-size")) || 16;
    const slack: { x?: number; w?: number } = {}, whys: string[] = [];
    // (`appearance: none` leaves a select's words at its content box)
    if (arrow) { slack.x = side === "left" && !rtl ? ROOM : room; whys.push("the browser keeps room of its own beside a <select>'s words"); }
    else if (side !== "left" && /^(number|search)$/.test(type)) { slack.x = ROOM; whys.push(`the browser keeps room for its own button in an <input type="${type}">`); }
    // (how much of a select's words shows beside its arrow is not known to the pixel)
    if (arrow && wide.w > room - ROOM) slack.w = ROOM;
    if (over) {
      slack.w = wraps ? room : 2 * size;
      if (side !== "left" || rtl) slack.x = room;
      whys.push(wraps ? "it is wrapped by the control: how wide its widest line is cannot be read" : "it is longer than the control, which cuts it off");
    }
    const plain = (k: string): boolean => /^(normal|auto|none|100%)?$/.test(own(k));
    if (!["font-feature-settings", "font-variation-settings", "font-variant-caps", "font-variant-numeric", "font-variant-ligatures", "font-variant-alternates", "font-variant-east-asian", "font-variant-position", "font-kerning", "font-stretch"].every(plain)) {
      slack.w = Math.max(slack.w ?? 0, 2 * size);
      if (side !== "left" || rtl) slack.x = Math.max(slack.x ?? 0, 2 * size);
      whys.push("its font settings are not in the width worked out for it");
    }
    const w = over ? Math.min(wide.w, room) : wide.w, inPage = (v: number): number => r2(box.x + v * scale);
    first.box = { x: inPage(at.x), w: r2(w * scale), ink: { x: inPage(at.x + at.start), w: r2((w - wide.start - wide.end) * scale) },
      ...(whys.length ? { slack: { ...(slack.x !== undefined ? { x: r2(slack.x * scale) } : {}), ...(slack.w !== undefined ? { w: r2(slack.w * scale) } : {}), why: whys.join("; ") } } : {}) };
    return out;
  });
}

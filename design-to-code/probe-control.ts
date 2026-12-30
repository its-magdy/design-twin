// probe-control.ts — a capture check only (verify-probe --tags; capture-verify.ts): what the form controls a captured
// screen was made from show on the page.
//
// In a capture an <input>, <select> or <textarea> is the element its frame was made from, and its value (or its
// placeholder) is the TEXT inside that frame. A control draws those words itself: no text node holds them and no Range
// reaches them. So they are read here: the string shown, where its line starts and how wide it is, set with a canvas in the
// control's own font. What cannot be read exactly (the room a native <select> keeps before its words, where a <textarea>
// wraps) comes with how far off it can be (`slack`): the compare says "not checked" within it, and a difference beyond it.
// A value the control hides is read as the dots it draws; the options of a list box, and their groups' labels, are read as
// controls of their own. What a control draws that is no layer of the capture is named, never passed over.
import type { BrowserContext, Page } from "playwright";
import type { PageDocument, PageElement, PageStyle, PageWindow } from "./page-dom.ts";
import type { Rect } from "./probe-page.ts";

declare const document: PageDocument;
declare const window: PageWindow;
declare const scrollX: number;
declare const scrollY: number;
declare function getComputedStyle(el: PageElement, pseudo?: string | null): PageStyle;

/** A line of text as a TEXT node's styles.textBox holds it, in page coordinates. */
export interface ControlBox { x: number; w: number; ink: { x: number; w: number }; slack?: { x?: number; w?: number; why: string } }
/** How high the font of each of these elements makes a line where the page leaves that to it (`line-height: normal`), px, null
 *  where it cannot be told. `hint`: of the element's ::placeholder. What a stand-in's text is written with (capture-page.ts),
 *  and what the check of the written screen compares that with. Nothing of the page is changed for it. SELF-CONTAINED (page). */
export function normalLines(items: ReadonlyArray<{ path: string; hint: boolean }>): Array<number | null> {
  const pen = document.createElement("canvas").getContext("2d");
  return items.map(({ path, hint }) => {
    const el = window.__dt.find(path);
    if (!el || !pen) return null;
    const cs = getComputedStyle(el, hint ? "::placeholder" : null);
    pen.font = `${cs.getPropertyValue("font-style")} ${cs.getPropertyValue("font-weight")} ${cs.getPropertyValue("font-size")} ${cs.getPropertyValue("font-family")}`;
    const m = pen.measureText("x"), high = (m.fontBoundingBoxAscent ?? NaN) + (m.fontBoundingBoxDescent ?? NaN);
    return Number.isFinite(high) && high > 0 ? high : null;
  });
}
/** One control, as the page shows it now. */
export interface ControlRead {
  nodeId: string;
  tag: string;
  /** the string it shows ("" when none); null: it draws something that is no string (`why`, or `picture`) */
  shows: string | null;
  /** the string is its placeholder, drawn in the ::placeholder's own style */
  placeholder?: { opacity: number; fontFamily: string; fontSize: string; fontWeight: string; letterSpacing: string; textTransform: string };
  /** an <optgroup>'s label is drawn in the group's own font, which its options' text is not */
  label?: { color: string; fontFamily: string; fontSize: string; fontWeight: string; letterSpacing: string; textTransform: string };
  /** why what it draws is not a string that can be read */
  why?: string;
  /** a check box, a slider, a date field…: the capture writes what it draws as a picture */
  picture?: true;
  /** a <select> the browser draws an arrow on, a <textarea> with a handle to resize it (in the capture a picture, or counted
   *  as dropped) */
  arrow?: true;
  /** a submit or reset button without a value: the browser's own words are on it */
  ownLabel?: true;
  box?: ControlBox;
  /** the family the browser draws its words with (controlWords), which can be another than its style names */
  drawnWith?: string;
  /** why there is no `box` though it shows words */
  boxWhy?: string;
}

/** The words the browser itself puts on a submit or reset button without a value, by path; one that cannot be read is left
 *  out. No script of the page sees them: they are in the browser's own shadow tree, which CDP shows. */
export async function nativeLabels(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await Promise.all(paths.map(async (p) => {
      try {
        const { result } = await s.send("Runtime.evaluate", { expression: `window.__dt.find(${JSON.stringify(p)})` });
        if (!result.objectId) return;
        const { node } = await s.send("DOM.describeNode", { objectId: result.objectId, depth: -1, pierce: true });
        // (never a field's: its value is in that tree as typed)
        const type = /^(submit|reset)$/i, at = (node.attributes ?? []).findIndex((a, i) => i % 2 === 0 && a === "type");
        if (node.nodeName.toUpperCase() !== "INPUT" || !type.test(node.attributes?.[at + 1] ?? "")) return;
        const tree = node.shadowRoots?.find((r) => r.shadowRootType === "user-agent");
        if (!tree) return;
        const words = (n: { nodeType: number; nodeValue: string; children?: Array<typeof tree> }): string => (n.nodeType === 3 ? n.nodeValue : (n.children ?? []).map(words).join(""));
        out.set(p, words(tree));
      } catch { /* gone, or a context without the runtime: not read */ }
    }));
  } finally {
    await s.detach().catch(() => undefined);
  }
  return out;
}

/** Where the browser draws a control's words, page coordinates: `x`, `y`, `w`, `h` hold them all, `lines` how many lines they
 *  are. `inner`: the box in the browser's own tree they are laid out in (absent: they lie in the control's own content box,
 *  as on a button). `font`: the face they are drawn with. Their characters are not in it. */
export interface ControlWords { x: number; y: number; w: number; h: number; lines: number; inner?: Rect; font?: { family: string; face: string; custom?: true } }
/** Where the words of these controls are, by path. The page's scripts cannot reach them: a control keeps its words, and room of
 *  its own beside them (a select's inset, a number field's buttons), in the browser's own shadow tree, which CDP shows. One
 *  that shows no words, or cannot be read, is left out. */
export async function controlWords(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, ControlWords>> {
  const out = new Map<string, ControlWords>();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  // SELF-CONTAINED; `this`: the control, `texts`: its text nodes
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
    const one = async (path: string): Promise<void> => {
      const { result } = await s.send("Runtime.evaluate", { expression: `window.__dt.find(${JSON.stringify(path)})` });
      if (!result.objectId) return;
      const { node } = await s.send("DOM.describeNode", { objectId: result.objectId, depth: -1, pierce: true });
      const tree = node.shadowRoots?.find((r) => r.shadowRootType === "user-agent");
      if (!tree) return;
      const texts: number[] = [];
      const look = (n: typeof tree): void => { for (const c of n.children ?? []) if (c.nodeType === 3) texts.push(c.backendNodeId); else look(c); };
      look(tree);
      // (a <textarea> has a text for each line: the first ones say its font, all of them its box)
      if (!texts.length || texts.length > 2000) return;
      const objects = await Promise.all(texts.map(async (backendNodeId) => (await s.send("DOM.resolveNode", { backendNodeId })).object.objectId));
      const got = await s.send("Runtime.callFunctionOn", { objectId: result.objectId, functionDeclaration: read, arguments: objects.map((objectId) => ({ ...(objectId ? { objectId } : {}) })), returnByValue: true });
      const v = got.result.value as (ControlWords & { first: number }) | null | undefined;
      if (!v) return;
      const { first, ...words } = v;
      // (its own text node: an element's fonts are not told of what is in the browser's tree below it)
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [texts[first] ?? 0] });
      const nodeId = nodeIds[0], fonts = nodeId ? (await s.send("CSS.getPlatformFontsForNode", { nodeId })).fonts : [];
      const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
      out.set(path, { ...words, ...(best?.familyName ? { font: { family: best.familyName, face: best.postScriptName, ...(best.isCustomFont ? { custom: true as const } : {}) } } : {}) });
    };
    await Promise.all(paths.map(async (p) => { try { await one(p); } catch { /* gone, or a context without the runtime: not read */ } }));
  } finally {
    await s.detach().catch(() => undefined);
  }
  return out;
}

/** What a page hides: its fields' values (`values`), and other text CSS masks (`texts`). */
export interface Hidden { values: string[]; texts: string[] }
/** In the page: the values its fields hide (a password's, one -webkit-text-security draws as dots) and the texts CSS masks
 *  outside them, open shadow roots included. For withoutHidden alone: never written. SELF-CONTAINED but for window.__dt. */
export function hiddenValues(): Hidden {
  const out = new Set<string>(), texts = new Set<string>(), whole = new Map<PageElement, string>();
  for (const m of window.__dt.maskedText()) {
    texts.add(m.secret.trim().replace(/\s+/g, " "));
    // (one text in several styles is read as one)
    for (let e: PageElement | null = m.of; e && getComputedStyle(e).getPropertyValue("-webkit-text-security").trim() !== "none"; e = e.parentElement) whole.set(e, (whole.get(e) ?? "") + m.secret);
  }
  // (a code with a sign in an element of its own each: read as one too)
  const row = new Map<PageElement, string>();
  for (const m of window.__dt.maskedText()) { const up = m.of.parentElement; if (up) row.set(up, `${row.get(up) ?? ""} ${m.secret.trim()}`.trim()); }
  // (its signs with and without a space between: a snapshot parts those that are boxes)
  for (const t of [...whole.values(), ...[...row.values()].flatMap((r) => [r, r.replace(/\s+/g, "")])]) if (t.length <= 500) texts.add(t.trim().replace(/\s+/g, " "));
  texts.delete("");
  const look = (root: { querySelectorAll(selector: string): ArrayLike<PageElement> }): void => {
    for (const e of Array.from(root.querySelectorAll("*"))) {
      if (e.shadowRoot) look(e.shadowRoot);
      if (!/^(input|textarea)$/i.test(e.tagName)) continue;
      const cs = getComputedStyle(e);
      // (its value attribute too: a selector names an element by that one)
      for (const v of [e.value ?? "", e.getAttribute("value") ?? ""]) if (v !== "" && (window.__dt.asDrawn(e, v, cs) !== v || e.type === "password")) out.add(v);
    }
  };
  look(document);
  return { values: [...out], texts: [...texts] };
}
/** What the probe is about to write, without the values its page's fields hide: a behaviour check names an element by its
 *  attributes (`input[value="…"]`), and an accessibility snapshot reads a field's value out. Only where a value stands as one
 *  (a password can be a word any selector or note has); in a console message, anywhere. The layers' own values (`nodes`,
 *  `controls`) are what the page shows, compared as they are: a hidden one is dots there already. A masked text of more than 3
 *  characters goes wherever it is: it can be part of a name or a sentence. */
export function withoutHidden<T>(doc: T, { values: fields, texts }: Hidden): T {
  const values = [...new Set([...fields, ...texts])];
  if (!values.length) return doc;
  // (half of an emoji on its own has no URL form)
  const inUrl = (v: string): string => { try { return encodeURIComponent(v); } catch { return ""; } };
  const HIDDEN = "\u2022\u2022\u2022", plain = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // as written, and as a CSS string, an HTML attribute or a quoted YAML or JSON string escapes it; the longest first
  const formsOf = (all: readonly string[]): string[] => [...new Set(all.flatMap((v) => [v, v.trim(), v.replace(/["\\]/g, "\\$&"), v.replace(/[^\w\u0080-\uffff]/g, "\\$&"), v.replace(/[^\w\u0080-\uffff]/g, "\\$&").replace(/^\d/, (d) => `\\3${d} `), inUrl(v), JSON.stringify(v).slice(1, -1), v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")]))]
    .filter((v) => v !== "").sort((a, b) => b.length - a.length), forms = formsOf(values), any = forms.map(plain).join("|");
  const quoted = new RegExp(`(=\\s*(["']?))(?:${any})(?=\\2(?:[\\]\\s/>]|$))`, "g"), read = new RegExp(`(: (["']?))(?:${any})(?=\\2[ \\t]*$)`, "gm");
  const loose = forms.filter((v) => v.length > 3), said = loose.length ? new RegExp(loose.map(plain).join("|"), "g") : null;
  const long = formsOf(texts.filter((t) => t.length > 3)), part = long.length ? new RegExp(long.map(plain).join("|"), "g") : null;
  // (a short one, a security code, where it stands in quotes: an accessible name)
  const short = texts.filter((t) => t.length <= 3), name = short.length ? new RegExp(`(["'])(?:${short.map(plain).join("|")})\\1`, "g") : null;
  const masked = (s: string): string => { const t = part ? s.replace(part, HIDDEN) : s; return name ? t.replace(name, `$1${HIDDEN}$1`) : t; };
  // …and as a word of its own in what is a page's text: a message, a name, a snapshot
  const word = short.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${short.map(plain).join("|")})(?![\\p{L}\\p{N}])`, "gu") : null;
  // (in a message a code can stand against a letter)
  const three = short.filter((t) => t.length === 3), glued = three.length ? new RegExp(`(?<!\\p{N})(?:${three.map(plain).join("|")})(?!\\p{N})`, "gu") : null;
  // (the fields' values first, whole: a masked text can be part of one)
  const ofFields = (v: string, log: boolean): string => (log && said ? v.replace(said, HIDDEN) : v.replace(quoted, `$1${HIDDEN}`).replace(read, `$1${HIDDEN}`));
  const text = (raw: string, log: boolean, shown: boolean): string => {
    const v = ofFields(raw, log);
    return word && (log || shown) ? masked(log && glued ? v.replace(glued, HIDDEN) : v).replace(word, HIDDEN) : masked(v);
  };
  const clean = (v: unknown, log: boolean, shown = false): unknown =>
    typeof v === "string" ? text(v, log, shown)
      : Array.isArray(v) ? v.map((x) => clean(x, log, shown))
        : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, v === doc && (k === "nodes" || k === "controls") ? x : clean(x, log || k === "consoleErrors", /^(snapshot|domName)$/.test(k))])) : v;
  return clean(doc, false) as T;
}

/** What each item's element shows (readControls), the browser's own labels among it. */
export async function controlsOf(context: BrowserContext, page: Page, items: Array<{ nodeId: string; path: string }>): Promise<ControlRead[]> {
  const words = [...await controlWords(context, page, items.filter((i) => /(^|[\s>])(input|select|textarea|option|optgroup)(:|$)[^\s>]*$/.test(i.path)).map((i) => i.path))];
  const rows = await page.evaluate(readControls, { items, words });
  const unnamed = new Set(rows.filter((r) => r.ownLabel).map((r) => r.nodeId));
  if (!unnamed.size) return rows;
  const labels = await nativeLabels(context, page, items.filter((i) => unnamed.has(i.nodeId)).map((i) => i.path));
  return await page.evaluate(readControls, { items, words, labels: [...labels] });
}

/** In the page: what each item's element shows, when it is a form control (any other element, or one that is gone, has no
 *  row). SELF-CONTAINED but for window.__dt (page-runtime.ts). */
export function readControls(input: { items: Array<{ nodeId: string; path: string }>; words?: Array<[string, ControlWords]>; labels?: Array<[string, string]> }): ControlRead[] {
  const dt = window.__dt;
  dt.calm(true);
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const pageRect = (e: PageElement): Rect => { const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; };
  const labels = new Map(input.labels ?? []), wordsAt = new Map(input.words ?? []), known = new Set(input.items.map((i) => i.path)), pathOf = dt.paths();
  const listBox = (e: PageElement | null): boolean => e !== null && e.tagName.toLowerCase() === "select" && (e.multiple === true || (e.size ?? 0) > 1);
  // what a list box shows of its options now: the ones it is scrolled past do not show (as the capture's walker has it)
  const inView = (list: PageElement): PageElement[] => {
    const b = list.getBoundingClientRect(), top = b.top + list.clientTop, left = b.left + list.clientLeft;
    return Array.from(list.querySelectorAll("option, optgroup")).filter((o) => {
      if (!dt.visible(o, { sized: true })) return false;
      const r = o.getBoundingClientRect();
      return r.bottom > top + 0.5 && r.top < top + list.clientHeight - 0.5 && r.right > left && r.left < left + list.clientWidth;
    });
  };
  const ROOM = 24; // the most a native control keeps free beside its words (a select's inset and arrow, a spin button, a clear button)
  return input.items.flatMap((item): ControlRead[] => {
    const el = dt.find(item.path), tag = el ? el.tagName.toLowerCase() : "";
    const listed = !!el && (tag === "option" || tag === "optgroup") && listBox(el.closest("select"));
    if (tag === "meter" || tag === "progress") return [{ nodeId: item.nodeId, tag, shows: null, picture: true }];
    if (!el || (tag !== "input" && tag !== "select" && tag !== "textarea" && !listed)) return [];
    const type = tag === "input" ? (el.type || "text").toLowerCase() : "";
    const arrow = (tag === "textarea" && getComputedStyle(el).getPropertyValue("resize").trim() !== "none") || tag === "select" && !el.multiple && (el.size ?? 0) <= 1 && getComputedStyle(el).getPropertyValue("appearance").trim() !== "none";
    const row = (more: Partial<ControlRead>): ControlRead[] => [{ nodeId: item.nodeId, tag, shows: null, ...(arrow ? { arrow } : {}), ...more }];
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
      // (without a value a submit or reset button shows the browser's own word for it)
      if (type !== "button" && !el.hasAttribute("value") && value === "") {
        const label = labels.get(item.path);
        if (label === undefined) return row({ ownLabel: true, why: `an <input type="${type}"> without a value shows the browser's own label, which could not be read` });
        shown = label;
      }
    } else if (value === "") { shown = hint; placeholder = hint.trim() !== ""; }
    const cs = getComputedStyle(el), ps = placeholder ? getComputedStyle(el, "::placeholder") : cs;
    // (dots for what it hides: never the characters themselves)
    shown = dt.asDrawn(el, shown, ps);
    const get = (k: string): string => cs.getPropertyValue(k).trim(), px = (k: string): number => parseFloat(get(k)) || 0;
    const opacity = parseFloat(ps.getPropertyValue("opacity"));
    const own = (k: string): string => ps.getPropertyValue(k).trim();
    const styled = tag === "optgroup" ? { label: { color: own("color"), fontFamily: own("font-family"), fontSize: own("font-size"), fontWeight: own("font-weight"), letterSpacing: own("letter-spacing"), textTransform: own("text-transform") } } : placeholder ? { placeholder: { opacity: Number.isFinite(opacity) ? opacity : 1, fontFamily: own("font-family"), fontSize: own("font-size"), fontWeight: own("font-weight"), letterSpacing: own("letter-spacing"), textTransform: own("text-transform") } } : {};
    const text = tag === "textarea" ? shown.replace(/\r\n?/g, "\n") : button ? (dt.whiteSpace(cs).spaces ? shown.replace(/\r\n?/g, "\n") : shown.replace(/\s+/g, " ").trim()) : shown.replace(/[\r\n]+/g, tag === "select" || listed ? " " : "");
    // (words drawn in nothing, a floating label's hidden hint, are not shown)
    const clear = (v: string): boolean => v === "transparent" || /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(v) || /\/\s*0%?\)$/.test(v);
    if (!text.trim() || clear(own("color")) || (placeholder && (opacity === 0 || own("visibility") === "hidden"))) return row({ shows: "" });
    const out = row({ shows: text, ...styled }), first = out[0];
    const face = wordsAt.get(item.path)?.font?.family;
    if (first && face) first.drawnWith = face;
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
    // (a group's label is 2 px in, in the browser's own tree)
    const left = px("border-left-width") + px("padding-left") + (tag === "optgroup" ? 2 : 0), right = full - px("border-right-width") - px("padding-right"), room = right - left;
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
      const t = cased(tag === "select" || listed ? l.replace(/\s+/g, " ").trim() : l), letters = t.trim(), chars = Array.from(letters), whole = advance(t, by);
      const before = advance(t.slice(0, t.length - t.trimStart().length), by), w = advance(t.trimEnd(), by) - before;
      const from = whole + by > room ? (rtl ? right - by - whole : left + by) : side === "center" ? left + (room - whole + (rtl ? -by : by)) / 2 : side === "right" ? right - whole - (rtl ? by : 0) : left + (rtl ? 0 : by);
      const z = pen.measureText(chars[chars.length - 1] ?? ""), start = -(pen.measureText(chars[0] ?? "").actualBoundingBoxLeft ?? 0), end = z.width - (z.actualBoundingBoxRight ?? z.width);
      return { over: whole + by > room + 0.5, x: from + (rtl ? 0 : before), w, start, end };
    });
    // one line: where it is, and how wide, is read off the browser's own box for it (controlWords), its room there too
    const drawn = wordsAt.get(item.path), only = lines.length === 1 ? lines[0] : undefined, exact = drawn !== undefined && drawn.lines === 1 && only !== undefined && !wraps && !/\n/.test(text.trim());
    const space = exact && drawn.inner ? drawn.inner.w / scale : room;
    if (exact) {
      only.x = (drawn.x - box.x) / scale;
      only.w = drawn.w / scale;
      only.over = drawn.w / scale > space + 0.5;
    }
    const at = lines.reduce((a, b) => (b.x < a.x ? b : a)), wide = lines.reduce((a, b) => (b.w > a.w ? b : a)), over = lines.some((l) => l.over);
    const size = parseFloat(ps.getPropertyValue("font-size")) || 16;
    const slack: { x?: number; w?: number } = {}, whys: string[] = [];
    // (`appearance: none` leaves a select's words at its content box)
    if (exact) { /* nothing about its place is guessed */ }
    else if (tag === "select" && arrow) { slack.x = side === "left" && !rtl ? ROOM : room; whys.push("the browser keeps room of its own beside a <select>'s words"); }
    else if (side !== "left" && /^(number|search)$/.test(type)) { slack.x = ROOM; whys.push(`the browser keeps room for its own button in an <input type="${type}">`); }
    // (how much of a select's words shows beside its arrow is not known to the pixel)
    if (!exact && tag === "select" && arrow && wide.w > room - ROOM) slack.w = ROOM;
    if (over) {
      slack.w = wraps ? room : 2 * size;
      if (!exact && (side !== "left" || rtl)) slack.x = room;
      whys.push(wraps ? "it is wrapped by the control: how wide its widest line is cannot be read" : "it is longer than the control, which cuts it off");
    }
    const plain = (k: string): boolean => /^(normal|auto|none|100%)?$/.test(own(k));
    if (!exact && !["font-feature-settings", "font-variation-settings", "font-variant-caps", "font-variant-numeric", "font-variant-ligatures", "font-variant-alternates", "font-variant-east-asian", "font-variant-position", "font-kerning", "font-stretch"].every(plain)) {
      slack.w = Math.max(slack.w ?? 0, 2 * size);
      if (side !== "left" || rtl) slack.x = Math.max(slack.x ?? 0, 2 * size);
      whys.push("its font settings are not in the width worked out for it");
    }
    const w = over ? Math.min(wide.w, space) : wide.w, inPage = (v: number): number => r2(box.x + v * scale);
    first.box = { x: inPage(at.x), w: r2(w * scale), ink: { x: inPage(at.x + at.start), w: r2((w - wide.start - wide.end) * scale) },
      ...(whys.length ? { slack: { ...(slack.x !== undefined ? { x: r2(slack.x * scale) } : {}), ...(slack.w !== undefined ? { w: r2(slack.w * scale) } : {}), why: whys.join("; ") } } : {}) };
    return out;
  });
}

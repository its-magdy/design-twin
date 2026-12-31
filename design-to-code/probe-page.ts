// probe-page.ts — the two functions verify-probe.ts hands to Playwright's page.evaluate(fn, arg).
//
// page.evaluate serialises a function with Function.prototype.toString() and runs the TEXT in the page, so
// each function here must be SELF-CONTAINED: no reference to anything outside its own body (no module
// constant, no imported helper, no other function in this file) but the page's globals and the probe's page runtime,
// window.__dt (page-runtime.ts: element paths, a control's shown text, shown text, visibility — installed in every probe
// document by the init script) — every other helper is nested inside it, and its argument and return value are plain JSON. A
// stray outer reference is a ReferenceError in the page, not a type error here, which is why
// test/verify-probe-e2e.test.ts runs the BUILT bundle in a real browser. (esbuild does not hoist or rename a function's
// nested locals without minification; the e2e run is the check that it still does not.)
//
// The DOM is typed by page-dom.ts (types only, imported with `import type`), not lib:dom: the test/design-to-code
// tsconfig has no DOM lib (the rest of this layer runs in Node, where `document` does not exist), and
// these declarations are erased, so nothing here reaches the bundle but the two functions.
//
// Division of labour: these functions only LOOK (element paths, rects, visibility flags, computed styles).
// Every decision — which element is a spec's, which frame root wins, what a null means — is in
// probe-match.ts, which is pure and unit-tested without a browser.

import type { Fader, Fades } from "./types.ts";
import type { PageCanvasContext, PageDocument, PageElement, PageNode, PageRange, PageRect, PageStyle, PageWindow } from "./page-dom.ts";

// ---------------------------------------------------------------- the page, as far as these functions use it (page-dom.ts)
declare const document: PageDocument;
declare const window: PageWindow;
declare const scrollX: number;
declare const scrollY: number;
declare const innerWidth: number;
declare const innerHeight: number;
declare function getComputedStyle(el: PageElement, pseudo?: string | null): PageStyle;

// ---------------------------------------------------------------- the data both sides agree on
/** Page coordinates (viewport rect + scroll), so a frame-relative value does not depend on the scroll. */
export interface Rect { x: number; y: number; w: number; h: number }
/** Why an element might not be the one a person sees (probe-match.ts decides what each one rules out). */
export interface ElemFlags {
  /** it has at least one layout box (not display:none / display:contents) */
  box: boolean;
  /** Element.checkVisibility({visibilityProperty, checkVisibilityCSS}) */
  visible: boolean;
  zeroSize: boolean;
  /** inside a <dialog> that is not open */
  inClosedDialog: boolean;
  /** inside an [inert] subtree */
  inert: boolean;
  /** it or an ancestor has opacity 0 */
  opacity0: boolean;
  /** it is display: contents (no box of its own) and something in it shows */
  contents?: true;
  /** an ancestor that clips has no size, so nothing of this element shows (a collapsed `height: 0; overflow: hidden` box) */
  clipped: boolean;
  /** it is such a box itself: its text does not show (its own border still may) */
  collapsed: boolean;
  /** a form control at opacity 0 over a drawn one (the native <input> of a custom checkbox): it is there and it works */
  overlay?: true;
  /** inside [aria-hidden="true"] — recorded, never a reason to reject (decorative ≠ invisible) */
  ariaHidden: boolean;
}
/** One element the page offered: its path (window.__dt.path — unique in this document), where it is, and whether it shows. */
export interface Candidate {
  path: string;
  tag: string;
  /** its own data-dt-node, if any — or the id the capture's page map pairs it with (verify-probe --tags: `mapped`) */
  dt: string | null;
  /** `dt` comes from the page map, not from an attribute of the page */
  mapped?: true;
  rect: Rect;
  /** a Range over its contents (the text's ink box, for a text candidate) */
  rangeRect: Rect | null;
  flags: ElemFlags;
  /** data-dt-node values of its ancestors, nearest first */
  taggedAncestors: string[];
  /** its OWN direct text nodes, normalised (not its descendants') */
  ownText: string;
  /** document order (pre-order index over body's descendants) */
  order: number;
  /** nesting depth below <body> */
  depth: number;
}
/** A frame-root candidate found by size: an element within ±2px of the frame's w×h, with its paint. */
export interface SizedCandidate extends Candidate { background: string; backgroundImage: string; paints: boolean }
export interface CollectInput {
  frames: Array<{ nodeId: string; w: number | null; h: number | null }>;
  /** normalised texts to find (a spec's text or placeholder text) */
  texts: string[];
  /** --position: boxes in PAGE coordinates to find elements at (±2px) */
  positions: Array<{ nodeId: string; x: number; y: number; w: number; h: number }>;
  /** --tags: the element each path names carries that id for this pass, as if tagged — nothing is set on the page (its
   *  CSS and scripts never see it); an attribute of the page naming one of these ids is not read */
  pathTags?: Array<{ nodeId: string; path: string }>;
}
export interface CollectOutput {
  viewport: { w: number; h: number; scrollX: number; scrollY: number };
  /** every element carrying data-dt-node, in document order */
  tagged: Candidate[];
  /** per frame id: the elements tagged with it, and the size-matched candidates (outermost first) */
  frames: Record<string, { sized: SizedCandidate[] }>;
  /** per text: the innermost elements whose normalised textContent equals it — exact, then case-insensitive */
  text: Record<string, { exact: Candidate[]; caseless: Candidate[] }>;
  /** per text: form controls whose placeholder attribute equals it */
  placeholders: Record<string, Candidate[]>;
  /** per --position node id: the innermost elements at that box */
  positions: Record<string, Candidate[]>;
  /** --tags: how many paths named an element, the pairs whose path names none now, the page's own tagged elements (its
   *  attributes, as the behaviour units read them) and the canvas (the document's scroll extent, at least the viewport) */
  pathTags?: { found: number; missing: Array<{ nodeId: string; path: string }>; domTagged: Candidate[]; canvas: { w: number; h: number } };
}

/**
 * In the page: every tagged element, frame-root candidates, text owners and (opt-in) position hits.
 * SELF-CONTAINED — see the file header.
 */
export function collectCandidates(input: CollectInput): CollectOutput {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "META", "LINK"]);
  const norm = (s: string | null): string => (s || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  const pageRect = (r: PageRect): Rect => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
  // each path kept for the rest of this call (many candidates share their ancestors' steps)
  const pathOf = dt.paths();
  const all: PageElement[] = document.body ? [document.body, ...Array.from(document.body.querySelectorAll("*"))].filter((e) => !SKIP.has(e.tagName)) : [];
  const orderOf = new Map<PageElement, number>();
  all.forEach((e, i) => orderOf.set(e, i));
  // --tags: the page map's pairs, by element; an attribute naming a mapped id is the page's own leftover, never read
  const mapped = new Map<PageElement, string>();
  const mappedIds = new Set<string>();
  const missingPaths: Array<{ nodeId: string; path: string }> = [];
  for (const t of input.pathTags || []) {
    mappedIds.add(t.nodeId);
    const e = dt.find(t.path);
    if (e && !mapped.has(e)) mapped.set(e, t.nodeId); else if (!e) missingPaths.push(t);
  }
  const tagOf = (e: PageElement): string | null => {
    const m = mapped.get(e);
    if (m !== undefined) return m;
    const v = e.getAttribute("data-dt-node");
    return v !== null && mappedIds.has(v) ? null : v;
  };
  const depthOf = (el: PageElement): number => { let d = 0; for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) d++; return el === document.body ? 0 : d + 1; };
  // Does a box clip everything in it away: overflow that is not visible on an axis where its padding box has no size? <html>
  // and <body> give their overflow to the viewport; an inline box or a table row does not clip.
  const css = (e: PageElement, prop: string): string => getComputedStyle(e).getPropertyValue(prop).trim();
  const memo = new Map<PageElement, boolean>();
  const emptyClip = (e: PageElement): boolean => {
    const known = memo.get(e);
    if (known !== undefined) return known;
    const zero = e !== document.body && e !== document.documentElement && (e.clientWidth === 0 || e.clientHeight === 0)
      && /^(block|flow-root|flex|grid|list-item|table-cell|inline-(block|flex|grid))$/.test(css(e, "display"))
      && ((e.clientWidth === 0 && css(e, "overflow-x") !== "visible") || (e.clientHeight === 0 && css(e, "overflow-y") !== "visible"))
      // (overflow-clip-margin paints past the box, with `clip` on both axes only)
      && !(css(e, "overflow-x") === "clip" && css(e, "overflow-y") === "clip" && parseFloat(css(e, "overflow-clip-margin").replace(/^[a-z-]+\s+/, "")) > 0);
    memo.set(e, zero);
    return zero;
  };
  // a containing block for fixed (and absolute) descendants (CSS Transforms, Filter Effects, Containment)
  const holds = (e: PageElement): boolean => ["transform", "translate", "rotate", "scale", "perspective", "filter", "backdrop-filter"].some((k) => { const v = css(e, k); return v !== "" && v !== "none"; })
    || /\b(transform|translate|rotate|scale|perspective|filter|backdrop-filter)\b/.test(css(e, "will-change")) || /\b(layout|paint|strict|content)\b/.test(css(e, "contain"));
  const inTopLayer = (e: PageElement): boolean => e.matches(":modal, :popover-open");
  // up the flat tree along the containing blocks: an absolute or fixed element escapes the boxes that do not hold it, and one
  // in the top layer (a modal dialog, an open popover) escapes them all
  const clippedAway = (el: PageElement): boolean => {
    let pos = css(el, "position");
    if (inTopLayer(el)) return false;
    for (let p = dt.parent(el); p; p = dt.parent(p)) {
      if (css(p, "display") === "contents") continue;
      const own = css(p, "position");
      if (!((pos === "fixed" && !holds(p)) || (pos === "absolute" && own === "static" && !holds(p)))) {
        if (emptyClip(p)) return true;
        pos = own;
      }
      if (inTopLayer(p)) return false;
    }
    return false;
  };
  // opacity 0 on it or above it — up to the top layer, which is painted outside every box it sits in
  const faint = (el: PageElement): boolean => {
    for (let p: PageElement | null = el; p; p = dt.parent(p)) {
      if (css(p, "display") !== "contents" && Number(css(p, "opacity")) === 0 && css(p, "opacity") !== "") return true;
      if (inTopLayer(p)) return false;
    }
    return false;
  };
  // is a form control at opacity 0 laid over what is drawn for it: a visible element beside it that its box meets, a
  // generated box (label::after) on its parent or beside it, or its parent's own border or background, about its size
  const overlays = (el: PageElement): boolean => {
    const parent = el.parentElement;
    if (!parent || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || faint(parent)) return false;
    const r = el.getBoundingClientRect();
    const meets = (e: PageElement): boolean => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0 && q.x < r.right && q.right > r.x && q.y < r.bottom && q.bottom > r.y; };
    const generated = (e: PageElement): boolean => ["::before", "::after"].some((ps) => {
      const s = getComputedStyle(e, ps), v = (k: string): string => s.getPropertyValue(k).trim();
      return !/^(none|normal)?$/.test(v("content")) && v("display") !== "none" && v("visibility") === "visible" && Number(v("opacity")) !== 0
        // it draws something: characters or an image, a background, a border, a shadow
        && (!/^(["'])\s*\1$/.test(v("content")) || alphaOf(v("background-color")) > 0 || !/^(none)?$/.test(v("background-image")) || !/^(none)?$/.test(v("box-shadow"))
          || ["top", "right", "bottom", "left"].some((k) => parseFloat(v(`border-${k}-width`)) > 0 && alphaOf(v(`border-${k}-color`)) > 0));
    });
    if (generated(parent) || Array.from(parent.querySelectorAll("*")).some((e) => e !== el && dt.visible(e) && !faint(e) && (meets(e) || generated(e)))) return true;
    const q = parent.getBoundingClientRect();
    return Math.abs(q.width - r.width) <= 8 && Math.abs(q.height - r.height) <= 8
      && (alphaOf(css(parent, "background-color")) > 0 || !/^(none)?$/.test(css(parent, "background-image")) || (parseFloat(css(parent, "border-top-width")) > 0 && alphaOf(css(parent, "border-top-color")) > 0));
  };
  // does something in this box-less element show: its picture when it holds one, else anything (open shadow roots too)
  const drawsIn = (el: PageElement): boolean => {
    const all: PageElement[] = [], add = (e: PageElement): void => { for (const k of [...Array.from(e.shadowRoot?.children ?? []), ...Array.from(e.children)]) { all.push(k); add(k); } };
    add(el);
    const pictures = all.filter((e) => /^(img|svg|canvas|object|video)$/i.test(e.tagName));
    return (pictures.length ? pictures : all).some((e) => e.getClientRects().length > 0 && dt.visible(e) && !faint(e) && !clippedAway(e));
  };
  const cand = (el: PageElement, withRange: boolean): Candidate => {
    const r = el.getBoundingClientRect();
    let rangeRect: Rect | null = null;
    const ctl = dt.controlText(el);
    // (a control draws its value itself: no Range reaches those characters)
    if (withRange && ctl === null) { const range = document.createRange(); range.selectNodeContents(el); rangeRect = pageRect(range.getBoundingClientRect()); }
    const tagged: string[] = [];
    for (let p = el.parentElement; p; p = p.parentElement) { const v = tagOf(p); if (v !== null) tagged.push(v); }
    const box = el.getClientRects().length > 0;
    const opacity0 = box && faint(el);
    return {
      path: pathOf(el),
      tag: el.tagName.toLowerCase(),
      dt: tagOf(el),
      ...(mapped.has(el) ? { mapped: true as const } : {}),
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
        ...(opacity0 && overlays(el) ? { overlay: true as const } : {}),
        ...(!box && css(el, "display") === "contents" && drawsIn(el) ? { contents: true as const } : {}),
        ariaHidden: el.closest('[aria-hidden="true"]') !== null,
      },
      taggedAncestors: tagged,
      ownText: ctl === null ? norm(dt.ownText(el)) : "text" in ctl ? norm(ctl.text) : "",
      order: orderOf.get(el) ?? -1,
      depth: depthOf(el),
    };
  };
  // "Paints": a background colour with alpha > 0, or a background image. The colour is drawn on a 1×1
  // canvas and read back, so any syntax the browser computes (rgb(), color(srgb …), oklch(…)) is judged alike.
  let ctx: PageCanvasContext | null = null;
  const alphaOf = (css: string): number => {
    const m = /^rgba?\(([^)]*)\)$/.exec(css.trim());
    if (m) { const p = (m[1] || "").split(/[\s,/]+/).filter(Boolean); return p.length >= 4 ? Number(p[3]) : 1; }
    if (css.trim() === "transparent") return 0;
    if (!ctx) { const c = document.createElement("canvas"); c.width = 1; c.height = 1; ctx = c.getContext("2d", { willReadFrequently: true }); }
    if (!ctx) return 1;
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1);
    return (ctx.getImageData(0, 0, 1, 1).data[3] ?? 255) / 255;
  };

  const physical = Array.from(document.querySelectorAll("[data-dt-node]"));
  let tagEls = physical;
  if (input.pathTags) {
    // the page map's pairs among the page's own tags, in document order (<html> and <head> included)
    const docOrder = new Map<PageElement, number>();
    [document.documentElement, ...Array.from(document.documentElement.querySelectorAll("*"))].forEach((e, i) => docOrder.set(e, i));
    tagEls = [...physical.filter((e) => tagOf(e) !== null && !mapped.has(e)), ...mapped.keys()];
    tagEls.sort((a, b) => (docOrder.get(a) ?? -1) - (docOrder.get(b) ?? -1));
  }
  const tagged = tagEls.map((e) => cand(e, false));
  const canvasOf = (): { w: number; h: number } => {
    const de = document.documentElement;
    return { w: Math.max(de.getBoundingClientRect().width, de.scrollWidth, de.clientWidth), h: Math.max(de.getBoundingClientRect().height, de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight) };
  };

  const frames: CollectOutput["frames"] = {};
  for (const f of input.frames) {
    const sized: SizedCandidate[] = [];
    if (f.w !== null && f.h !== null && document.body) {
      // breadth-first from <body>, depth ≤ 8, so the OUTERMOST matching element comes first
      let level: PageElement[] = [document.body];
      for (let depth = 0; depth <= 8 && level.length; depth++) {
        const next: PageElement[] = [];
        for (const el of level) {
          if (SKIP.has(el.tagName)) continue;
          const r = el.getBoundingClientRect();
          if (Math.abs(r.width - f.w) <= 2 && Math.abs(r.height - f.h) <= 2) {
            const cs = getComputedStyle(el);
            const background = cs.getPropertyValue("background-color"), backgroundImage = cs.getPropertyValue("background-image");
            sized.push({ ...cand(el, false), background, backgroundImage, paints: alphaOf(background) > 0 || (backgroundImage !== "" && backgroundImage !== "none") });
          }
          next.push(...Array.from(el.children));
        }
        level = next;
      }
    }
    frames[f.nodeId] = { sized };
  }

  // Text owners: elements whose normalised textContent equals the text, keeping the INNERMOST (an element
  // that contains another hit is its wrapper, not its owner).
  const innermost = (els: PageElement[]): PageElement[] => els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
  const wanted = new Set(input.texts);
  const wantedLower = new Map<string, string[]>();
  for (const t of wanted) { const k = t.toLowerCase(); wantedLower.set(k, [...(wantedLower.get(k) || []), t]); }
  const exact = new Map<string, PageElement[]>(), caseless = new Map<string, PageElement[]>(), ph = new Map<string, PageElement[]>();
  const push = (m: Map<string, PageElement[]>, k: string, e: PageElement): void => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };
  // A <br> is a line break, which textContent drops ("Line one<br>Line two" reads "Line oneLine two"), and a <select> or
  // <textarea> shows its selected option or value, never its children (every option; the default text, stale once typed
  // in): an element holding one reads its text as the page shows it (dt.shownText, each break a space); any other element
  // by its textContent.
  const walked = new Set<PageElement>();
  if (wanted.size && document.body) for (const w of Array.from(document.body.querySelectorAll("br, select, textarea"))) for (let p = w.parentElement; p && !walked.has(p); p = p.parentElement) walked.add(p);
  if (wanted.size) {
    for (const el of all) {
      // a collapsed <select> shows its selected option's text ITSELF: its <option>s are no owners of it (innermost would
      // otherwise drop the visible <select> for an option with no box of its own)
      if (el.tagName === "OPTION" || el.tagName === "OPTGROUP") { const sel = el.closest("select"); const c = sel ? dt.controlText(sel) : null; if (c !== null && "text" in c) continue; }
      const ctl = dt.controlText(el);
      const t = ctl !== null ? ("text" in ctl ? norm(ctl.text) : "") : norm(walked.has(el) ? dt.shownText(el, false) : el.textContent);
      if (t) {
        if (wanted.has(t)) push(exact, t, el);
        for (const orig of wantedLower.get(t.toLowerCase()) || []) push(caseless, orig, el);
      }
      const p = el.getAttribute("placeholder");
      if (p !== null && wanted.has(norm(p))) push(ph, norm(p), el);
    }
  }
  const text: CollectOutput["text"] = {}, placeholders: CollectOutput["placeholders"] = {};
  for (const t of wanted) {
    text[t] = { exact: innermost(exact.get(t) || []).map((e) => cand(e, true)), caseless: innermost(caseless.get(t) || []).map((e) => cand(e, true)) };
    placeholders[t] = (ph.get(t) || []).map((e) => cand(e, false));
  }

  // Each element's rect is read once for all positions: reading it per position costs P × E layout reads (~1 s at 300
  // positions × 3,000 elements). Nothing between the reads changes layout, so the hits — in document order — are the same.
  const positions: CollectOutput["positions"] = {};
  const allRects = input.positions.length ? all.map((el) => pageRect(el.getBoundingClientRect())) : [];
  for (const p of input.positions) {
    const hits = all.filter((_el, i) => {
      const r = allRects[i];
      return !!r && Math.abs(r.x - p.x) <= 2 && Math.abs(r.y - p.y) <= 2 && Math.abs(r.w - p.w) <= 2 && Math.abs(r.h - p.h) <= 2;
    });
    positions[p.nodeId] = innermost(hits).map((e) => cand(e, false));
  }

  return { viewport: { w: innerWidth, h: innerHeight, scrollX, scrollY }, tagged, frames, text, placeholders, positions,
    ...(input.pathTags ? { pathTags: { found: mapped.size, missing: missingPaths,
      domTagged: physical.map((e) => { const c: Candidate = { ...cand(e, false), dt: e.getAttribute("data-dt-node") }; delete c.mapped; return c; }),
      canvas: canvasOf() } } : {}) };
}

// ---------------------------------------------------------------- measuring
export interface MeasureItem {
  nodeId: string; path: string; isText: boolean; isPaint: boolean; isPlaceholder: boolean;
  /** a TEXT spec read on its tagged ancestor's element (`<button data-dt-node=X>label</button>`): that id — the box is X's, not the text's */
  sharesWith: string | null;
  /** the spec states a backgroundColor — a transparent element then says who paints it (styles.paintedBy) */
  backgroundSpec?: boolean;
  /** the spec is an exported asset: report what draws it (styles.assetIdentity) */
  assetSpec?: boolean;
  /** the spec states its border side by side: a collapsed table's cell then says who shares each edge (styles.sharedEdges) */
  sidesSpec?: number[];
  /** the design stacks solid fills on it: does the build lay anything over its background (styles.layersOver)? */
  layersSpec?: boolean;
  /** the design has the text in several styles and the spec's is its first part's, these words: its typography is read where they are */
  firstPart?: string;
  /** the spec's x or width is the design's ink: the text's own ink is measured too (textBox.ink) */
  inkSpec?: boolean;
  /** a line of the design's text starts with white space: "ink", its x and width are its letters' (no white space at either
   *  end of a line); "box", they are its text box's, that white space included */
  indentSpec?: "ink" | "box";
  /** a line of the design's text ends with a no-break space or a tab and its width is its text box's: Figma's box has those in
   *  it (it leaves plain spaces out) */
  tailSpec?: "box";
  /** the design's words: when they are all the element shows, its inline children's words are the text's too (`49 <span>per
   *  month</span>`), else only its own (a button's badge is another layer's) */
  words?: string;
  /** a capture check: the element is what this text was captured from, whatever it says now — all its words that show are its */
  whole?: true;
  /** the capture: a text whose parts are styled by the walk has its element's own style, not its first part's */
  ownStyle?: true;
  /** a capture check: the text is one run of the element's (probe-runs.ts reads its words): only the element's own style is
   *  read, as the one part of styles.parts */
  element?: true;
}
export interface MeasureInput {
  /** the frame root's rect, PAGE coordinates — x/y/textBox are reported relative to it */
  frameRect: Rect;
  /** the frame root's element path — the highest ancestor paintedBy looks at (absent: up to <html>) */
  framePath?: string | null;
  /** every key each node's styles must carry (verify-shared.ts STYLE_KEYS) */
  keys: readonly string[];
  items: MeasureItem[];
  /** the page capture (capture-page.ts) asks for the text style bits a Figma text needs beyond its font: optional keys
   *  `fontStyle`, `textDecoration`, `textTransform` on every item, read on the text's owner (never set by verify) */
  capture?: boolean;
  /** verify after write (verify-probe --tags): a frame root that is <html> is the canvas — the document's scroll extent,
   *  at least the viewport, as capture-page sizes a whole-page capture — painted by <body>'s background when it
   *  propagates there (CSS backgrounds, "the canvas background") */
  canvas?: boolean;
  /** verify-probe --tags: the elements the layers were made from, for what one of them shares with another (a table's lines) */
  mapped?: Array<{ nodeId: string; path: string }>;
  /** the frame root is an element of the page (a capture's --root, and its check): one that paints nothing is written with what
   *  the page shows behind it, so that is its background (`canvas` too: the document on the browser's own white) */
  behind?: boolean;
}
export type PValue = string | number | boolean | null | PValue[] | { [k: string]: PValue };
export interface MeasureResult {
  nodeId: string;
  /** false when the path no longer resolves (the page changed under the probe) */
  found: boolean;
  styles: Record<string, PValue>;
  /** why a key is null */
  unmeasured: Record<string, string>;
  textFrom?: string;
  textFromMixed?: boolean;
  fillSource?: "svg" | "background" | "img" | "css";
}

/**
 * In the page: computed values for every requested key on each item's element (null + a reason when a
 * value cannot be read). SELF-CONTAINED — see the file header.
 */
export function measureElements(input: MeasureInput): MeasureResult[] {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  // (a style's lengths as they are drawn: under CSS zoom or a scale the computed ones are smaller than the boxes)
  const sizes = dt.sizes(), getComputedStyle = sizes.style;
  const px = (v: string): number | null => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const pageRect = (r: PageRect): Rect => ({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
  const controlText = dt.controlText;
  // a TEXT spec's `text`: a control's value (a <textarea> keeps its line breaks), else the element's shown text with the
  // line breaks the page shows (dt.shownText)
  const specText = (el: PageElement): { text: string } | { why: string } => {
    const c = controlText(el);
    if (c === null) return { text: dt.shownText(el) };
    // (dots for a value it hides by CSS: its characters are never written)
    return "text" in c ? { text: dt.asDrawn(el, c.text, getComputedStyle(el)).replace(/\r\n?/g, "\n").replace(/[ \t\f]*\n[ \t\f]*/g, "\n").replace(/[ \t\f]+/g, " ").trim() } : c;
  };
  // Colours as rgba(): the browser may compute oklch()/color(srgb …) (Tailwind v4), which the compare's
  // colour normaliser does not read — so anything that is not already rgb()/rgba() is painted on a 1×1
  // canvas and read back as sRGB bytes.
  let ctx: PageCanvasContext | null = null;
  const rgba = (css: string): string | null => {
    const s = css.trim();
    if (!s) return null;
    if (/^rgba?\(/.test(s) || s === "transparent") return s;
    if (!ctx) { const c = document.createElement("canvas"); c.width = 1; c.height = 1; ctx = c.getContext("2d", { willReadFrequently: true }); }
    if (!ctx) return s;
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    const [r = 0, g = 0, b = 0, a = 255] = [d[0], d[1], d[2], d[3]];
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
  };
  const ownText = (el: PageElement): string => dt.ownText(el).trim();
  const elementsWithOwnText = (el: PageElement): PageElement[] => {
    const out: PageElement[] = [];
    // (a <select> / <textarea> that shows one string owns it itself: its children are no text of the page's)
    const walk = (e: PageElement): void => {
      const t = e.tagName === "SELECT" || e.tagName === "TEXTAREA" ? controlText(e) : null;
      if (t !== null && "text" in t) { if (t.text.trim()) out.push(e); return; }
      if (ownText(e)) out.push(e);
      for (const c of Array.from(e.children)) walk(c);
    };
    walk(el);
    return out;
  };
  // The element that owns a TEXT spec's characters: descend single-child chains from the matched
  // element to the first one whose OWN text nodes hold text; when the text is split over several elements,
  // the first run's owner (textFromMixed).
  const textOwner = (el: PageElement): { owner: PageElement; mixed: boolean } | null => {
    const owners = elementsWithOwnText(el);
    const mixed = owners.length > 1;
    let cur = el;
    for (;;) {
      if (ownText(cur) || controlText(cur) !== null) return { owner: cur, mixed };
      const kids = Array.from(cur.children);
      const only = kids.length === 1 ? kids[0] : undefined;
      if (!only) break;
      cur = only;
    }
    const first = owners[0];
    return first ? { owner: first, mixed } : null;
  };
  /** The text nodes that show in `el`, in order, its inline children's too, each with the element it is styled by; `null`, a
   *  line break (<br>). A control's words are its own drawing: none here. */
  interface Piece { n: PageNode | null; by: PageElement }
  const piecesOf = (el: PageElement): Piece[] => {
    const out: Piece[] = [];
    const walk = (e: PageElement): void => {
      let k = 0; // e.children lists the element nodes of e.childNodes, in the same order
      for (const n of Array.from(e.childNodes)) {
        if (n.nodeType === 3) { if (n.nodeValue) out.push({ n, by: e }); continue; }
        if (n.nodeType !== 1) continue;
        const c = e.children[k++];
        if (!c) continue;
        const tag = c.tagName.toLowerCase();
        if (tag === "br") { if (dt.visible(c) || c.getClientRects().length > 0) out.push({ n: null, by: e }); continue; }
        if (/^(svg|script|style|template|noscript|title)$/.test(tag) || controlText(c) !== null) continue;
        const contents = getComputedStyle(c).getPropertyValue("display").trim() === "contents";
        // (visibility: hidden can be lifted further in: each text's own element says whether it shows)
        if (!contents && (c.getClientRects().length === 0 || Number(getComputedStyle(c).getPropertyValue("opacity")) === 0)) continue;
        walk(c);
      }
    };
    walk(el);
    return out.filter((p) => p.n === null || dt.inks(p.by, getComputedStyle(p.by)));
  };
  /** what those say, as the page shows it (dt.shownText, without what does not show) */
  const wordsOf = (pieces: readonly Piece[], el: PageElement): string =>
    dt.showSpaces(pieces.map((p) => (p.n === null ? "\uFDD0" : dt.markSpaces(p.n.nodeValue || "", getComputedStyle(p.by)))).join(""), getComputedStyle(el));
  const flatWords = (t: string): string => t.replace(/\s+/g, " ").trim().toLowerCase();
  /** the shown element whose own text starts with `words` (or is their start), the first in document order; null = none does */
  const holderOf = (el: PageElement, words: string): PageElement | null => {
    const flat = (t: string): string => t.replace(/\s+/g, " ").trim().toLowerCase();
    const want = flat(words), kids = Array.from(el.children);
    for (const n of controlText(el) === null ? Array.from(el.childNodes) : []) {
      const child = n.nodeType === 3 ? undefined : kids.find((c) => (c as PageNode) === n);
      const t = n.nodeType === 3 ? flat(n.nodeValue || "") : "";
      if (t && (t.startsWith(want) || want.startsWith(t))) return el;
      const found = child && (dt.visible(child, { opacity: true }) || getComputedStyle(child).getPropertyValue("display").trim() === "contents") ? holderOf(child, words) : null;
      if (found) return found;
    }
    return null;
  };
  const SHAPES = "path, rect, circle, ellipse, polygon, polyline, line, use, text";
  // a table's cells by row and column (spans filled in), in the order the rows are drawn: a header group first, a footer
  // last. null: not a plain table — a changed display (CSS then wraps the parts in tables of its own), generated content
  // among the rows, a collapsed row, cells that overlap — so who borders whom is not worked out.
  interface Grid { rows: Array<Array<PageElement | undefined>>; trs: PageElement[]; spans: Map<PageElement, { row: number; col: number; rows: number; cols: number }> }
  const grids = new Map<PageElement, Grid | null>();
  const gridOf = (table: PageElement): Grid | null => {
    const show = (e: PageElement): string => getComputedStyle(e).getPropertyValue("display").trim();
    const span = (e: PageElement, name: string, most: number): number => { const n = parseInt(e.getAttribute(name) ?? "", 10); return Number.isFinite(n) && n >= 0 ? Math.min(n, most) : 1; };
    // (one not shown, or out of the flow — a hover marker — is no part of the table)
    const generated = (e: PageElement): boolean => ["::before", "::after"].some((p) => {
      const s = getComputedStyle(e, p), v = (k: string): string => s.getPropertyValue(k).trim(), c = v("content");
      return c !== "" && c !== "none" && c !== "normal" && v("display") !== "none" && !/^(absolute|fixed)$/.test(v("position"));
    });
    /** the children in the table's flow (a caption hidden for sighted users is positioned out of it), or null when one of
     *  them is not a part a table has there */
    const parts = (e: PageElement, allowed: RegExp): PageElement[] | null => {
      const kids = Array.from(e.children).filter((c) => show(c) !== "none" && !/^(absolute|fixed)$/.test(getComputedStyle(c).getPropertyValue("position").trim()));
      return generated(e) || kids.some((c) => !allowed.test(show(c))) ? null : kids;
    };
    if (!/^(inline-)?table$/.test(show(table))) return null;
    const top = parts(table, /^table-(caption|column|column-group|row|row-group|header-group|footer-group)$/);
    if (!top) return null;
    const groups: Array<{ rank: number; rows: PageElement[] }> = [];
    let head = false, foot = false;
    for (const g of top) {
      const d = show(g);
      if (/^table-(caption|column|column-group)$/.test(d)) continue;
      const rows = d === "table-row" ? [g] : parts(g, /^table-row$/);
      if (!rows || rows.some((r) => getComputedStyle(r).getPropertyValue("visibility").trim() === "collapse")) return null;
      // only the first header group and the first footer group are moved (CSS 2.2 §17.2)
      const rank = d === "table-header-group" && !head ? 0 : d === "table-footer-group" && !foot ? 2 : 1;
      if (rank === 0) head = true;
      if (rank === 2) foot = true;
      // rows straight in the table are one group (a rowspan runs across them)
      const last = groups[groups.length - 1];
      if (d === "table-row" && last && last.rank === 3) last.rows.push(g);
      else groups.push({ rank: d === "table-row" ? 3 : rank, rows });
    }
    const grid: Grid = { rows: [], trs: [], spans: new Map() };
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
          const cols = Math.max(1, span(c, "colspan", 1000)), rs = span(c, "rowspan", 65534), rows = rs === 0 ? end - row : Math.min(rs, end - row);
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

  const mappedIds = input.mapped ? new Map(input.mapped.flatMap((t) => { const e = dt.find(t.path); return e ? [[e, t.nodeId] as const] : []; })) : null;
  return input.items.map((item): MeasureResult => {
    const styles: Record<string, PValue> = {};
    const unmeasured: Record<string, string> = {};
    const res: MeasureResult = { nodeId: item.nodeId, found: false, styles, unmeasured };
    const el = dt.find(item.path);
    const put = (k: string, v: PValue | undefined, why: string): void => { if (v === null || v === undefined) { styles[k] = null; unmeasured[k] = why; } else styles[k] = v; };
    if (!el) { for (const k of input.keys) put(k, null, "the element was gone when measured"); return res; }
    res.found = true;
    const cs = getComputedStyle(el);
    const tag = el.tagName.toLowerCase();
    const rect = pageRect(el.getBoundingClientRect());
    const fr = input.frameRect;

    let typo = el, typoCs = cs;
    // (`<p><b>Total</b> due</p>`: the <p> owns text of its own, but the first part is the <b>'s. The `typo` below says which words are the text's)
    const partHolder = item.firstPart !== undefined ? holderOf(el, item.firstPart) : null, partCs = partHolder ? getComputedStyle(partHolder) : null;
    /** what a captured text's element shows now, without what of it does not show */
    let shownWords: string | null = null;
    let textBox: PValue = null, textBoxWhy = item.isPlaceholder ? "an input placeholder: its characters are not in the DOM (see placeholderText)" : "not a TEXT node";
    /** some of a captured text's characters, in the style of the element they are written in */
    const partOf = (by: PageElement, text: string): Record<string, PValue> => {
      const s = getComputedStyle(by), lines = new Set<string>();
      // a line goes on through the content of its element, not into a box of its own; the capture writes these two
      for (let a: PageElement | null = by; a; a = a.parentElement) {
        const v = getComputedStyle(a), get = (k: string): string => v.getPropertyValue(k).trim();
        for (const l of get("text-decoration-line").split(" ")) if (l === "underline" || l === "line-through") lines.add(l);
        if (a === el || /^inline-/.test(get("display"))) break;
      }
      const high = (e: PageElement): number => parseFloat(getComputedStyle(e).getPropertyValue("line-height")), line = Math.max(high(by), high(el));
      return { text, path: dt.path(by), letterSpacing: px(s.getPropertyValue("letter-spacing")) ?? 0, ...(Number.isFinite(line) ? { lineHeight: r2(line) } : {}),
        case: ({ uppercase: "upper", lowercase: "lower", capitalize: "title" } as Record<string, string>)[s.getPropertyValue("text-transform").trim()] ?? "", color: rgba(s.getPropertyValue("color")), size: px(s.getPropertyValue("font-size")), weight: parseFloat(s.getPropertyValue("font-weight")) || 400,
        italic: /italic|oblique/.test(s.getPropertyValue("font-style")), decoration: ["underline", "line-through"].filter((l) => lines.has(l)).join(" "), family: s.getPropertyValue("font-family") };
    };
    // a form control draws its value itself (no Range reaches it), in its own font — never a child <option>'s
    if (item.element) { textBoxWhy = "one run of its element's text, read by the capture's walk"; styles.parts = [partOf(el, "")]; }
    else if (item.isText && !item.isPlaceholder && controlText(el) !== null) textBoxWhy = `a form control (<${tag}>) draws its value itself: no Range reaches its characters`;
    else if (item.isText && !item.isPlaceholder) {
      const own = textOwner(el);
      if (own) {
        typo = own.owner;
        // (a captured text's font is its first characters', as Figma gives a text in several)
        const shownFirst = item.whole ? piecesOf(el).find((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "") : undefined;
        if (shownFirst) typo = shownFirst.by;
        if (item.ownStyle) typo = el;
        typoCs = getComputedStyle(typo);
        res.textFrom = typo.tagName.toLowerCase();
        if (own.mixed) res.textFromMixed = true;
        if (controlText(typo) !== null) textBoxWhy = `its text is a form control's (<${typo.tagName.toLowerCase()}>), which draws its value itself: no Range reaches its characters`;
        // The text's own words only — a Range over the whole element spans its icon children too (<button><svg/>Filter</button>
        // read 50.9 wide for a 28.9 label): the owner's text nodes, and its inline children's when they are part of this text.
        const all = item.whole || item.words !== undefined ? piecesOf(el) : [];
        // (words in blocks of their own have no white space between them; which lines they are on is probe-lines.ts's to read)
        const packed = (t: string): string => (input.capture || input.mapped ? flatWords(t) : t.replace(/\s+/g, "").toLowerCase());
        const whole = item.whole === true || (own.mixed && item.words !== undefined && packed(wordsOf(all, el)) === packed(item.words));
        /** not the capture nor its check, which read a text as they always did */
        const judged = !input.capture && !input.mapped;
        const pieces: Piece[] = controlText(typo) !== null ? [] : whole ? all : Array.from(typo.childNodes).flatMap((n): Piece[] => (n.nodeType === 3 ? [{ n, by: typo }] : judged && n.nodeType === 1 && (n as PageElement).tagName.toLowerCase() === "br" ? [{ n: null, by: typo }] : []));
        if (item.whole) {
          shownWords = wordsOf(all, el);
          styles.parts = all.flatMap((p) => (p.n !== null && (p.n.nodeValue || "").trim() ? [partOf(p.by, p.n.nodeValue || "")] : []));
          if (!all.some((p) => p.by === el && p.n !== null && (p.n.nodeValue || "").trim())) styles.ownPart = partOf(el, "");
        }
        /** How wide `w` px of these pieces would be with their letters' own widths; null when they have them. A machine's font hinting can have the
         *  browser draw each letter whole pixels wide, but where `text-rendering` asks for precision. A canvas tells: there the letters that by themselves
         *  are not at their own width are whole pixels wide. (Only so: a canvas does not kern across a space and the page does, on every machine.) */
        const exactly = (of: readonly Piece[], w: number): number | null => {
          const pen = document.createElement("canvas").getContext("2d");
          if (!pen || pen.textRendering === undefined) return null;
          const wide = (t: string, how: string): number => { pen.textRendering = how; return pen.measureText(t).width; };
          // (of a text on several lines, the widest one's; of one the page wraps, its share)
          const lines = [{ drawn: 0, own: 0 }];
          for (const { n, by } of of) {
            const bs = getComputedStyle(by), v = n?.nodeValue || "";
            if (n === null) lines.push({ drawn: 0, own: 0 });
            pen.font = bs.getPropertyValue("font") || ["font-style", "font-weight", "font-size", "font-family"].map((k) => bs.getPropertyValue(k).trim()).join(" ");
            const each = [...new Set(v.replace(/\s+/g, ""))].slice(0, 100).map((ch) => [wide(ch, "auto"), wide(ch, "geometricPrecision")] as const);
            const whole = bs.getPropertyValue("text-rendering").trim() !== "geometricPrecision" && each.some(([x, y]) => Math.abs(x - y) > 0.01) && each.every(([x, y]) => Math.abs(x - y) <= 0.01 || Math.abs(x - Math.round(x)) < 0.01);
            for (const [i, l] of (readStyle(by).kept ? v.split(/\r\n?|\n/) : [v]).entries()) {
              if (i) lines.push({ drawn: 0, own: 0 });
              const at = lines[lines.length - 1], t = l.replace(/\s+/g, " ").slice(0, 2000);
              if (!at || !t.trim()) continue;
              for (const word of t.split(/( )/)) if (word) { const own = wide(word, "geometricPrecision"); at.own += own; at.drawn += whole ? wide(word, "auto") : own; }
            }
          }
          const { drawn, own } = lines.reduce((x, l) => (l.drawn > x.drawn ? l : x)), more = drawn > 0 ? (own - drawn) * Math.min(1, w / drawn) : 0;
          return Math.abs(more) > 0.2 ? r2(w + more) : null;
        };
        let left = Infinity, right = -Infinity, words = "";
        /** the pieces the text's left and right edges are in: whose font its side bearings are read in */
        let first: { by: PageElement; text: string } | null = null, last: { by: PageElement; text: string } | null = null;
        interface PieceStyle { kept: boolean; letters: boolean; tails: boolean; decorated: boolean; lineOf: RegExp }
        const lineIn = (letters: boolean, tails: boolean): RegExp => (letters ? (tails ? (item.tailSpec ? /\S(?:[^\r\n]*[^ \r\n])?/g : /\S(?:[^\r\n]*\S)?/g) : /\S[^\r\n]*/g) : item.tailSpec ? /^[^\r\n]*[^ \r\n]/gm : /^[^\r\n]*\S/gm);
        const styleOf = new Map<PageElement, PieceStyle>();
        const readStyle = (by: PageElement): PieceStyle => {
          const known = styleOf.get(by);
          if (known) return known;
          const bs = getComputedStyle(by);
          // The white space a line starts with is drawn in preformatted text, and is no part of its letters: a Range from the
          // first letter of each line leaves it out, as the design's ink does. White space that collapses is measured as it is.
          const collapse = (bs.getPropertyValue("white-space-collapse").trim() || bs.getPropertyValue("white-space").trim()).split(" ")[0] || "";
          const kept = /^(preserve|break-spaces|pre|pre-wrap)$/.test(collapse);
          const letters = item.indentSpec === "ink" || (item.indentSpec === undefined && kept);
          // So is the white space a line ends with, also where the page wraps it (it hangs there): the letters end before it, and
          // so do Figma's ink and its hugging text box. Kept where the page shows it, under a text decoration (Figma draws none
          // there; one goes on through the content of its element, not into a box of its own). For tailSpec only plain spaces go.
          let decorated = false;
          for (let e: PageElement | null = by; e && !decorated; e = e.parentElement) {
            const s = getComputedStyle(e), get = (k: string): string => s.getPropertyValue(k).trim();
            decorated = !/^(none)?$/.test(get("text-decoration-line")) && !/^rgba\([^)]*,\s*0\)$|\/\s*0\)$/.test(get("text-decoration-color"));
            if (/^inline-/.test(get("display")) || !/^(none)?$/.test(get("float")) || /^(absolute|fixed)$/.test(get("position"))) break;
          }
          const tails = (kept || item.indentSpec === "ink") && !decorated;
          const read = { kept, letters, tails, decorated, lineOf: lineIn(letters, tails) };
          styleOf.set(by, read);
          return read;
        };
        // Where white space collapses, a no-break or another wide space at an end does not: that is no part of the letters either. (Not in the capture and its check.)
        const drawnEnds = (read: PieceStyle, v: string): PieceStyle => {
          const letters = read.letters || (item.indentSpec === undefined && /(?:^|[\r\n])[ \t\f]*[^\S \t\r\n\f]/.test(v)), tails = read.tails || (!read.decorated && /[^\S \t\r\n\f][ \t\f]*(?:$|[\r\n])/.test(v));
          return letters === read.letters && tails === read.tails ? read : { ...read, letters, tails, lineOf: lineIn(letters, tails) };
        };
        /** where each line measured from its first letter starts, and that letter */
        const starts: Array<{ x: number; ch: string }> = [];
        // Each line measured from its first letter is drawn on one line, with the spaces before it: the page wraps none (what
        // wraps goes on at the edge, so `left` would not be where the line's letters start). Said only of text a <br> alone
        // divides: a line that goes on in another text node or element is not looked at whole.
        let unwrapped = !own.mixed, lineEnd = true;
        for (const n of Array.from(typo.childNodes)) {
          if (n.nodeType === 3 && (n.nodeValue || "").trim()) { if (!lineEnd) unwrapped = false; lineEnd = false; }
          else if (n.nodeType === 1) { if ((n as PageElement).tagName.toLowerCase() === "br") lineEnd = true; else unwrapped = false; }
        }
        for (const { n, by } of pieces) {
          if (n === null) continue;
          const v = n.nodeValue || "";
          if (!v.trim()) continue;
          const read = readStyle(by), { letters, tails, lineOf } = read.kept || input.capture || input.mapped ? read : drawnEnds(read, v);
          const indented = letters && (item.indentSpec === "ink" || /(?:^|[\r\n])[^\S\r\n]/.test(v));
          if (!indented) unwrapped = false;
          const whole = document.createRange();
          whole.selectNodeContents(n);
          const rowsOf = (r: PageRange): number => new Set(Array.from(r.getClientRects()).filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
          // (no white space at a line's end and no line wrapped: the node's one Range is its letters', however many lines it has; a
          // line of characters without a width is none)
          // (…and one by one also where the ink is asked for: the letter each ends with is the widest one's)
          const trim = (judged && item.inkSpec === true && read.kept && /\S[^\S\r\n]*[\r\n]+[^\S\r\n]*\S/.test(v)) || indented || (tails && (/[^\S\r\n](?:[\r\n]|$)/.test(v) || rowsOf(whole) > v.split(/\r\n?|\n/).filter((l) => /[^\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(l)).length));
          for (const line of trim ? v.matchAll(lineOf) : [null]) {
            const range = line ? document.createRange() : whole;
            const to = (from: number, end: number): PageRange => { range.setStart(n, from); range.setEnd(n, end); return range; };
            const rows = (): number => rowsOf(range);
            if (line) to(line.index, line.index + line[0].length);
            const rr = pageRect(range.getBoundingClientRect());
            if (rr.w <= 0) continue;
            let x0 = rr.x, x1 = rr.x + rr.w;
            if (line && tails && rows() > 1) {
              // a line the page wraps: word by word, as the white space it wraps at is in the line's own Range
              let l = Infinity, r = -Infinity;
              for (const word of line[0].matchAll(item.tailSpec ? /[^ ]+/g : /\S+/g)) {
                const w = pageRect(to(line.index + word.index, line.index + word.index + word[0].length).getBoundingClientRect());
                if (w.w > 0) { l = Math.min(l, w.x); r = Math.max(r, w.x + w.w); }
              }
              if (l < r) { x1 = r; if (letters) x0 = l; }
            }
            const said = judged && line ? line[0] : v;
            if (x0 < left) { left = x0; first = { by, text: said }; }
            if (x1 > right) { right = x1; last = { by, text: said }; }
            if (line && indented) {
              // (with the white space before it, and after it but for the ink of an indented design)
              const rest = item.indentSpec === "ink" ? 0 : (/^[^\S\r\n]*/.exec(v.slice(line.index + line[0].length))?.[0].length ?? 0);
              to(Math.max(v.lastIndexOf("\n", line.index), v.lastIndexOf("\r", line.index)) + 1, line.index + line[0].length + rest);
              if (rows() > 1) unwrapped = false;
              starts.push({ x: x0, ch: Array.from(line[0])[0] ?? "" });
            }
          }
          words += v;
        }
        // where the first line's box starts: its characters' own height is centred in it
        let top: number | null = null;
        // (known so only when every word is as high, in whichever font, and on the same line: verify-probe takes the others' from the capture's walk)
        const heights = new Set(item.whole ? pieces.flatMap((p) => (p.n !== null && (p.n.nodeValue || "").trim() ? [p.by] : [])).map((e) => { const s = getComputedStyle(e), get = (k: string): string => s.getPropertyValue(k).trim(); return [get("font-size"), Math.max(parseFloat(get("line-height")) || 0, parseFloat(cs.getPropertyValue("line-height")) || 0), e === el ? "baseline" : get("vertical-align"), e === el || get("position") === "static" ? "" : get("top") + get("bottom"), getComputedStyle(e, "::first-letter").getPropertyValue("font-size")].join(); }) : []);
        const lead = heights.size === 1 && (!item.whole || getComputedStyle(el, "::first-letter").getPropertyValue("font-size") === cs.getPropertyValue("font-size")) ? pieces.find((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "") : undefined;
        if (lead?.n) {
          const range = document.createRange(), v = lead.n.nodeValue || "", at = v.search(/\S/);
          range.setStart(lead.n, at); range.setEnd(lead.n, at + 1);
          const r = Array.from(range.getClientRects()).find((q) => q.width > 0), high = (e: PageElement): number => parseFloat(getComputedStyle(e).getPropertyValue("line-height")), line = Math.max(high(lead.by), high(el));
          if (r) top = r.top + scrollY - (Number.isFinite(line) ? (line - r.height) / 2 : 0);
        }
        // cut off by the element's own ellipsis: what shows ends where its content box does, or up to a letter before
        let cut = false;
        if (item.whole && cs.getPropertyValue("text-overflow").trim().endsWith("ellipsis") && cs.getPropertyValue("overflow-x").trim() !== "visible" && el.scrollWidth > el.clientWidth && cs.getPropertyValue("direction").trim() !== "rtl") {
          const edge = rect.x + (el.clientLeft + el.clientWidth) * sizes.of(el) - (px(cs.getPropertyValue("padding-right")) ?? 0);
          if (right > edge + 1 && left < edge) { right = edge; cut = true; }
        }
        // room the inline elements in the text take beside their words: a text in Figma has none
        let room = 0;
        if (item.whole) {
          const inner = new Set<PageElement>();
          for (const p of pieces) for (let e: PageElement | null = p.by; e && e !== el; e = e.parentElement) inner.add(e);
          for (const e of inner) for (const k of ["margin-left", "border-left-width", "padding-left", "padding-right", "border-right-width", "margin-right"]) room += px(getComputedStyle(e).getPropertyValue(k)) ?? 0;
        }
        if (Number.isFinite(left)) {
          // A browser puts the letter spacing after the last letter of a line too; Figma's box and ink end without it.
          const after = judged ? px(getComputedStyle(last?.by ?? typo).getPropertyValue("letter-spacing")) ?? 0 : 0, exact = judged ? exactly(pieces, right - left - after) : null;
          // (letters in another family or with another letter spacing than the first ones: what makes the text as wide as it is, is not one font)
          const asked = (e: PageElement): string => { const s = getComputedStyle(e); return `${s.getPropertyValue("font-family")} ${s.getPropertyValue("letter-spacing")}`; };
          const several = judged && new Set(pieces.filter((p) => p.n !== null && (p.n.nodeValue || "").trim() !== "").map((p) => asked(p.by))).size > 1;
          // where the ink starts and ends: the first and the last character's side bearings, in the font the text is drawn in
          // (of a text in several styles: the letters at its two edges, each in its own)
          const pen = item.inkSpec ? document.createElement("canvas").getContext("2d") : null;
          let ink: { x: number; w: number } | undefined;
          if (pen) {
            const bearings = (by: PageElement, text: string): { chars: string[]; start: (ch: string) => number; stop: (ch: string) => number } => {
              const bs = getComputedStyle(by), tt = bs.getPropertyValue("text-transform").trim(), cased = (t: string): string => (tt === "uppercase" ? t.toUpperCase() : tt === "lowercase" ? t.toLowerCase() : t);
              // (the one value is empty with tabular figures, a font feature or no kerning. The capture and its check read it as before)
              const font = bs.getPropertyValue("font") || (input.capture || input.mapped ? "" : ["font-style", "font-weight", "font-size", "font-family"].map((k) => bs.getPropertyValue(k).trim()).join(" "));
              const inFont = (ch: string): ReturnType<PageCanvasContext["measureText"]> => {
                pen.font = font;
                const m = pen.measureText(ch), [l = 0, r = m.width] = [m.actualBoundingBoxLeft, m.actualBoundingBoxRight];
                // (Linux gives the ink in whole pixels, rounded outwards: read it from letters twenty times as large)
                const large = judged && Number.isInteger(l) && Number.isInteger(r) ? font.replace(/([\d.]+)px/, (_all, px: string) => `${Number(px) * 20}px`) : font;
                if (large === font) return m;
                pen.font = large;
                const b = pen.measureText(ch), k = b.width > 0 ? m.width / b.width : 0;
                return k > 0 ? { width: m.width, actualBoundingBoxLeft: (b.actualBoundingBoxLeft ?? 0) * k, actualBoundingBoxRight: (b.actualBoundingBoxRight ?? b.width) * k } : m;
              };
              return { chars: Array.from(cased(text.trim())), start: (ch) => -(inFont(Array.from(cased(ch))[0] ?? "").actualBoundingBoxLeft ?? 0), stop: (ch) => { const z = inFont(ch); return z.width - (z.actualBoundingBoxRight ?? z.width); } };
            };
            const from = bearings(whole && first ? first.by : typo, whole && first ? first.text : words), to = whole && last ? bearings(last.by, last.text) : from;
            const stop = to.stop(to.chars[to.chars.length - 1] ?? "");
            // (lines measured from their first letter: the leftmost one's letter, which need not be the text's first)
            const edge = starts.filter((l) => l.x - left < 0.5).map((l) => l.ch);
            const start = edge.length ? Math.min(...[...new Set(edge)].map(from.start)) : from.start(from.chars[0] ?? "");
            // (the spacing after the last letter is in its box, and is no ink)
            const spaced = judged ? after : item.whole && !cut ? px(getComputedStyle(whole && last ? last.by : typo).getPropertyValue("letter-spacing")) ?? 0 : 0;
            if (Number.isFinite(start) && Number.isFinite(stop)) ink = { x: r2(left + start - fr.x), w: r2(right - left - start - stop - spaced) };
          }
          textBox = { x: r2(left - fr.x), w: r2(right - left - after), ...(after ? { after } : {}), ...(several ? { several: true as const } : {}), ...(exact !== null ? { exact } : {}), ...(ink ? { ink } : {}), ...(unwrapped ? { unwrapped } : {}), ...(room > 0 ? { room: r2(room) } : {}), ...(top !== null ? { y: r2(top - fr.y) } : {}),
            ...(cut ? { slack: { w: 2 * (px(typoCs.getPropertyValue("font-size")) ?? 16), why: "the page cuts it off with an ellipsis: where its last letter ends is not read" } } : {}) };
        }
        else if (controlText(typo) === null) textBoxWhy = "the text's own characters have no rendered box";
      } else textBoxWhy = "the element holds no text";
    }

    const sides = (prop: (side: string) => string): Array<number | null> => ["top", "right", "bottom", "left"].map((s) => px(cs.getPropertyValue(prop(s))));
    // a stroke drawn without a border — a ring (`box-shadow: 0 0 0 Npx <colour>`, Tailwind ring / inset-ring)
    // or an outline at offset 0 / -width / -width/2 — read only when every border side is 0. Parsed by CONTENT, never by
    // position: Tailwind v4 always computes FIVE comma-separated shadows, the unused ones "rgba(0, 0, 0, 0) 0px 0px
    // 0px 0px", and the ring may be any of them; Chromium writes the colour first and `inset` last. A shadow with a
    // transparent colour or spread 0 is padding; a ring is offset 0, blur 0, spread > 0 (the spread is not snapped
    // like a border width). Several distinct rings: the inset one when exactly one is inset, else none is read.
    // An outline with style auto (the UA focus ring) is no designed stroke; one at -width/2 is a centre stroke; any other offset is not read.
    // sides: [t,r,b,l] when a ring draws one side only (an inset `0 -1px 0` bottom rule); absent = all four
    type Stroke = { width: number; color: string | null; from: "box-shadow" | "outline"; align: "inside" | "outside" | "center"; sides?: number[] };
    let strokeMemo: Stroke | null | undefined;
    // alpha 0: rgba()'s FOURTH component, or a slash alpha — never a 0 blue channel (rgb(255, 0, 0) is opaque red)
    const transparentColour = (c: string | null): boolean => c === null || c === "transparent" || /^rgba\([^,]+,[^,]+,[^,]+,\s*0(?:\.0+)?%?\s*\)$/.test(c) || /\/\s*0(?:\.0+)?%?\s*\)$/.test(c);
    if (item.layersSpec) {
      // (a gradient whose every colour is fully transparent draws nothing)
      const picture = (v: string): boolean => v !== "" && v !== "none" && (/url\(|image\(/.test(v) || (v.match(/rgba?\([^)]*\)|color\([^)]*\)|okl\w+\([^)]*\)/g) ?? ["?"]).some((c) => c === "?" || !transparentColour(c)));
      const drawn = (e: PageElement, ps: string | null): boolean => { const s = getComputedStyle(e, ps), bg = s.getPropertyValue("background-image").trim(); return picture(bg) || !/^(transparent|rgba\([^)]*,\s*0\))?$/.test(s.getPropertyValue("background-color").trim()); };
      const generated = (ps: string): boolean => { const s = getComputedStyle(el, ps), c = s.getPropertyValue("content").trim(); return c !== "" && c !== "none" && c !== "normal" && s.getPropertyValue("display") !== "none" && drawn(el, ps); };
      const own = cs.getPropertyValue("background-image").trim(), box = el.getBoundingClientRect();
      styles.layersOver = picture(own) || cs.getPropertyValue("box-shadow").includes("inset") || generated("::before") || generated("::after")
        || Array.from(el.querySelectorAll("*")).slice(0, 500).some((c) => { const r = c.getBoundingClientRect(); return r.left <= box.left + 2 && r.top <= box.top + 2 && r.right >= box.right - 2 && r.bottom >= box.bottom - 2 && dt.visible(c, { sized: true, opacity: true }) && drawn(c, null); });
    }
    const splitTop = (v: string, sep: RegExp): string[] => {
      const out: string[] = [];
      let depth = 0, cur = "";
      for (const ch of v) {
        if (ch === "(") depth++;
        else if (ch === ")") depth = Math.max(0, depth - 1);
        if (depth === 0 && sep.test(ch)) { if (cur.trim()) out.push(cur.trim()); cur = ""; } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    };
    const drawnStroke = (): Stroke | null => {
      if (strokeMemo !== undefined) return strokeMemo;
      strokeMemo = null;
      if (sides((s) => `border-${s}-width`).some((w) => w !== 0)) return strokeMemo;
      const rings: Array<{ key: string; spread: number; color: string | null; inset: boolean; sides?: number[] }> = [];
      const shadow = cs.getPropertyValue("box-shadow").trim();
      if (shadow && shadow !== "none") {
        for (const entry of splitTop(shadow, /,/)) {
          const lens: number[] = [];
          let inset = false, colour = "";
          for (const tok of splitTop(entry, /\s/)) {
            if (tok === "inset") inset = true;
            else if (/^-?(?:\d+\.?\d*|\.\d+)(?:px)?$/.test(tok)) lens.push(parseFloat(tok));
            else colour = colour ? `${colour} ${tok}` : tok;
          }
          const [x = NaN, y = NaN, blur = 0, spread = 0] = lens;
          const color = colour ? rgba(colour) : rgba(cs.getPropertyValue("color"));
          if (transparentColour(color) || blur !== 0 || lens.length < 2) continue;
          // one side drawn inside the box: inset, no blur or spread, exactly one offset (y<0 bottom, y>0 top, x<0 right, x>0 left)
          if (inset && spread === 0 && (x === 0) !== (y === 0)) {
            const w = r2(Math.abs(x || y)), sides = [y > 0 ? w : 0, x < 0 ? w : 0, y < 0 ? w : 0, x > 0 ? w : 0];
            rings.push({ key: `${color} ${sides.join(",")} side`, spread: w, color, inset, sides });
            continue;
          }
          if (!(spread > 0) || x !== 0 || y !== 0) continue;
          rings.push({ key: `${color} ${spread} ${inset}`, spread: r2(spread), color, inset });
        }
      }
      const distinct = rings.filter((r, i) => rings.findIndex((o) => o.key === r.key) === i);
      const insetOnes = distinct.filter((r) => r.inset);
      const ring = distinct.length === 1 ? distinct[0] : insetOnes.length === 1 ? insetOnes[0] : undefined;
      const outline = (): Stroke | null => {
        const os = cs.getPropertyValue("outline-style").trim(), ow = px(cs.getPropertyValue("outline-width")), oo = px(cs.getPropertyValue("outline-offset"));
        const oc = rgba(cs.getPropertyValue("outline-color"));
        if (!os || os === "none" || os === "auto" || ow === null || !(ow > 0) || oo === null || transparentColour(oc)) return null;
        if (oo === -ow) return { width: ow, color: oc, from: "outline", align: "inside" };
        if (oo === 0) return { width: ow, color: oc, from: "outline", align: "outside" };
        // a CENTRE stroke (Figma's default for a frame) drawn without taking layout space: offset −width/2 straddles the edge
        if (Math.abs(oo + ow / 2) < 0.01) return { width: ow, color: oc, from: "outline", align: "center" };
        return null;
      };
      // (a capture writes the shadows that are no stroke as shadows: there the outline, which the page paints over them, is the
      // stroke where the other would be a line along one side, or where several rings leave none)
      const over = input.capture && (ring ? ring.sides !== undefined : distinct.length > 1) ? outline() : null;
      if (over) return (strokeMemo = over);
      if (ring) return (strokeMemo = { width: ring.spread, color: ring.color, from: "box-shadow", align: ring.inset ? "inside" : "outside", ...(ring.sides ? { sides: ring.sides } : {}) });
      if (distinct.length > 1) return strokeMemo;
      return (strokeMemo = outline());
    };
    // who paints an element whose own background-color is transparent — a transparent <html>: <body>, whose background
    // CSS draws over the whole canvas; else a <td> under a `tr:hover`
    // row, a wrapper whose only child carries the fill. First a chain of only-children with the element's box (±1px): the
    // first that paints lies ON TOP of the element (an ancestor's paint would be hidden under it); else the nearest ancestor
    // that paints, up to and including the frame root, when its border box holds the element's (±1px). A background-image
    // (a gradient, a picture) on the way, or a painting ancestor that does not hold the element, ends the search with no
    // answer: its colour is not one value. When the element's own children paint all of it (its 4 corners, inset 2px,
    // and its centre each lie on a painting child — a transparent row whose cells carry the hover), no ancestor's colour
    // shows on it: no answer either. Ancestor opacity/filter, ::before painters and a sibling/overlay painting over the
    // element are not looked at (known misses: an overlay may make it pass — LIMITS).
    const frameRoot = input.framePath ? dt.find(input.framePath) : null;
    const paintOf = (e: PageElement): { color: string | null; image: boolean } => {
      const s = getComputedStyle(e), img = s.getPropertyValue("background-image").trim();
      return { color: rgba(s.getPropertyValue("background-color")), image: img !== "" && img !== "none" };
    };
    const painter = (e: PageElement, via: "ancestor" | "child", depth: number, color: string): PValue => {
      const dt = e.getAttribute("data-dt-node");
      return { backgroundColor: color, via, tag: e.tagName.toLowerCase(), depth, ...(dt !== null ? { dt } : {}) };
    };
    /** What the page shows behind an element that paints nothing: its ancestors' colours as they lie on each other, down to
     *  the canvas (<html>'s background, else <body>'s, which CSS then draws over the whole of it, whatever <body>'s own box
     *  is — unless either contains its paint or layout) and the browser's own colour under that. null: no one colour (a
     *  picture or a gradient is among them, or an ancestor paints only a part of it). */
    const shownBehind = (): PValue | null => {
      const root = document.documentElement, body = document.body, colours: string[] = [];
      const contained = (e: PageElement): boolean => /\b(paint|layout|strict|content)\b/.test(getComputedStyle(e).getPropertyValue("contain"));
      const alpha = (c: string): number => { const m = /^rgba\(([^)]*)\)$/.exec(c); return m ? Number((m[1] || "").split(/[\s,/]+/).filter(Boolean)[3] ?? 1) : 1; };
      const canvasBy = !transparentColour(paintOf(root).color) || paintOf(root).image || !body || contained(root) || contained(body) ? root : body;
      let by: { e: PageElement; depth: number } | null = null, depth = 0, a: PageElement | null = el === root ? el : dt.parent(el);
      for (; a; a = dt.parent(a)) {
        depth++;
        // (<body>'s background is the canvas': it is not painted on its own box too)
        const e: PageElement = a === root ? canvasBy : a;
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
      // (what the browser paints under a page with no background: dark for a page that says it is)
      const set = getComputedStyle(root).getPropertyValue("color-scheme").trim(), scheme = set !== "" && set !== "normal" ? set : document.querySelector("meta[name=color-scheme]")?.getAttribute("content") ?? "";
      const base = /\bdark\b/.test(scheme) && !/\blight\b/.test(scheme) ? "rgb(18, 18, 18)" : "rgb(255, 255, 255)";
      if (!by) return { backgroundColor: base, via: "ancestor", tag: "html", depth: Math.max(1, depth) };
      const lowest = colours[colours.length - 1];
      if (colours.length === 1 && lowest !== undefined && alpha(lowest) === 1) return painter(by.e, el === root ? "child" : "ancestor", by.depth, lowest);
      const c = document.createElement("canvas"), pen = c.getContext("2d", { willReadFrequently: true });
      if (!pen) return null;
      c.width = 1; c.height = 1;
      for (const colour of [base, ...colours.reverse()]) { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); }
      const d = pen.getImageData(0, 0, 1, 1).data;
      return painter(by.e, el === root ? "child" : "ancestor", by.depth, `rgb(${d[0] ?? 0}, ${d[1] ?? 0}, ${d[2] ?? 0})`);
    };
    const paintedBy = (): PValue | null => {
      const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1;
      let cur = el, depth = 0;
      for (;;) {
        const kids = Array.from(cur.children);
        const only = kids.length === 1 ? kids[0] : undefined;
        if (!only) break;
        const r = pageRect(only.getBoundingClientRect());
        if (!(near(r.x, rect.x) && near(r.y, rect.y) && near(r.w, rect.w) && near(r.h, rect.h))) break;
        cur = only; depth++;
        const p = paintOf(cur);
        if (p.image) return null;
        if (!transparentColour(p.color) && p.color !== null) return painter(cur, "child", depth, p.color);
      }
      const kids = Array.from(el.children).filter((k) => { const p = paintOf(k); return p.image || !transparentColour(p.color); }).map((k) => pageRect(k.getBoundingClientRect()));
      if (kids.length && rect.w > 4 && rect.h > 4) {
        const l = rect.x + 2, r = rect.x + rect.w - 2, t = rect.y + 2, b = rect.y + rect.h - 2;
        const pts: Array<[number, number]> = [[l, t], [r, t], [l, b], [r, b], [rect.x + rect.w / 2, rect.y + rect.h / 2]];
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
    const putStroke = (): void => {
      const st = drawnStroke();
      if (st) { styles.strokeFrom = st.from; styles.strokeAlign = st.align; }
      else if (sides((s) => `border-${s}-width`).some((w) => w !== null && w > 0)) styles.strokeFrom = "border";
    };
    const fill = (): { v: string | null; why: string; source?: MeasureResult["fillSource"] } => {
      if (!item.isPaint) return { v: null, why: "not a vector/SVG node — its colour is backgroundColor" };
      if (tag === "img" || tag === "canvas" || tag === "picture") return { v: null, why: `an <${tag}>: its paint is pixels, not a CSS property`, source: "img" };
      // (the shapes of a mask, clip path, pattern, marker or symbol are not the drawing's own paint)
      const shapes = [...(el.matches(SHAPES) ? [el] : []), ...Array.from(el.querySelectorAll(SHAPES)).filter((s) => s.closest("defs, clipPath, mask, symbol, pattern, marker") === null)];
      let stroke: string | null = null;
      for (const s of shapes) {
        const scs = getComputedStyle(s);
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
      // a wrapper around an <img>/<canvas> (no <svg>, no painted background of its own): the paint is the image's
      if (el.querySelectorAll("img, canvas").length > 0) return { v: null, why: "an <img>: its paint is pixels, not a CSS property", source: "img" };
      if (mask && mask !== "none") return { v: null, why: "a mask-drawn icon with a transparent background", source: "background" };
      return { v: null, why: shapes.length ? "no SVG shape has a fill" : "no SVG shape, no background: nothing paints this node", source: "css" };
    };

    // A table's lines. border-collapse: collapse draws ONE line on an edge, whoever states it: the two cells there, their
    // rows, their row groups. Separate borders: a row or a group draws none at all, whatever its computed border-width says.
    // Per side [top, right, bottom, left] of a cell or a row: who is across it, the line drawn there, and the rows and groups
    // (for a row, its cells) whose design may state that same line. By the table's grid (rows, spans, direction), never by
    // boxes: a transform moves a cell's box, not its sides. `line` null: not worked out.
    type Party = { dt: string | null; side: number; table?: true };
    type Edge = { dt: string | null; line: number | null; outer?: true; by?: Party[]; row?: true };
    type Line = { style: string; width: number; color: string | null; el: PageElement | null };
    let edgeColours: Array<string | null> = []; // the colour of the first line drawn on each side
    const sharedEdges = (): Edge[][] | null => {
      if (tag !== "td" && tag !== "th" && tag !== "tr") return null;
      const NAMES = ["top", "right", "bottom", "left"], none: Edge[][] = [[], [], [], []], own = cs.getPropertyValue("display").trim();
      edgeColours = [];
      const table = el.closest("table");
      if (!table || own !== (tag === "tr" ? "table-row" : "table-cell")) return none;
      const ts = getComputedStyle(table), collapse = ts.getPropertyValue("border-collapse").trim() === "collapse";
      const known = grids.get(table), grid = known === undefined ? gridOf(table) : known;
      grids.set(table, grid);
      const y = tag === "tr" ? grid?.trs.indexOf(el) ?? -1 : -1, w = Math.max(0, ...(grid?.rows ?? []).map((r) => r.length));
      const at = tag === "tr" ? (y >= 0 ? { row: y, col: 0, rows: 1, cols: w } : undefined) : grid?.spans.get(el);
      // (a vertical table's rows run sideways: which side faces whom is not worked out either; nor is a column's own border)
      if (!grid || !at || ts.getPropertyValue("writing-mode").trim() !== "horizontal-tb"
        || (collapse && Array.from(table.querySelectorAll("col, colgroup")).some((c) => c.closest("table") === table && NAMES.some((n) => getComputedStyle(c).getPropertyValue(`border-${n}-style`).trim() !== "none"))))
        return collapse || tag === "tr" ? NAMES.map((): Edge[] => [{ dt: null, line: null }]) : none;
      const ltr = ts.getPropertyValue("direction").trim() !== "rtl", idOf = (e: PageElement): string | null => (mappedIds ? mappedIds.get(e) ?? null : e.getAttribute("data-dt-node"));
      const STYLES = ["none", "inset", "groove", "outset", "ridge", "dotted", "dashed", "solid", "double"];
      const border = (e: PageElement, side: number): Line => {
        const s = getComputedStyle(e), v = (k: string): string => s.getPropertyValue(`border-${NAMES[side] ?? ""}-${k}`).trim();
        return { style: v("style"), width: px(v("width")) ?? 0, color: rgba(v("color")), el: e };
      };
      const shown = (l: Line): number => (transparentColour(l.color) ? 0 : l.width);
      /** the line on screen: `hidden` removes it, else the wider wins, then the stronger style, then the first of the list —
       *  cells before rows before groups before the table, and of two alike the one above or before (CSS 2.2 §17.6.2.1); a
       *  transparent winner shows nothing */
      const winner = (all: Line[]): Line => (all.some((l) => l.style === "hidden") ? { style: "none", width: 0, color: null, el: null }
        : all.reduce((a, b) => ((b.width - a.width || STYLES.indexOf(b.style) - STYLES.indexOf(a.style)) > 0 ? b : a)));
      const group = (r: number): PageElement | null => { const g = grid.trs[r]?.parentElement ?? null; return g === null || g === table ? null : g; };
      return NAMES.map((_, i): Edge[] => {
        const out: Edge[] = [], seen = new Set<string>(), back = (i + 2) % 4, updown = i === 0 || i === 2;
        // `before`: this element is above or before the line, so its own border is asked first
        const before = i === 2 || i === (ltr ? 1 : 3), step = before ? 1 : -1;
        for (let k = 0; k < (updown ? at.cols : at.rows); k++) {
          const r = updown ? (i === 0 ? at.row : at.row + at.rows - 1) : at.row + k, c = updown ? at.col + k : before ? at.col + at.cols - 1 : at.col;
          const cell = grid.rows[r]?.[c], r2nd = updown ? r + step : r, across = updown ? grid.rows[r2nd]?.[c] : grid.rows[r]?.[c + step];
          if (cell && cell === across) { // a cell that spans the edge: no line there, a gap in a row's
            if (tag === "tr" && !seen.has("gap")) { seen.add("gap"); out.push({ dt: null, line: 0, outer: true, row: true }); }
            continue;
          }
          const order = <T>(mine: T, theirs: T): T[] => (before ? [mine, theirs] : [theirs, mine]);
          // the rows and groups with a border on this very edge
          const parts: Array<{ e: PageElement; side: number }> = [];
          const add = (e: PageElement | null | undefined, side: number): void => { if (e) parts.push({ e, side }); };
          if (updown) {
            for (const [e, s] of order<[PageElement | undefined, number]>([grid.trs[r], i], [grid.trs[r2nd], back])) add(e, s);
            if (group(r) !== group(r2nd)) for (const [e, s] of order<[PageElement | null, number]>([group(r), i], [group(r2nd), back])) add(e, s);
          } else if (c + step < 0 || c + step >= w) { add(grid.trs[r], i); add(group(r), i); }
          const cells = order(cell ? border(cell, i) : null, across ? border(across, back) : null).filter((l): l is Line => l !== null);
          const edge = updown ? r2nd < 0 || r2nd >= grid.trs.length : c + step < 0 || c + step >= w;
          let win: Line;
          if (collapse) {
            const lines = [...cells, ...parts.map((p) => border(p.e, p.side)), ...(edge ? [border(table, i)] : [])];
            if (!lines.length) continue;
            win = winner(lines);
          } else {
            if (!cell) continue;
            win = border(cell, i);
          }
          const drawnByPart = win.el !== null && parts.some((p) => p.e === win.el);
          const by: Party[] = [...[...(tag === "tr" && cell ? [{ dt: idOf(cell), side: i }] : []),
            ...parts.filter((p) => p.e !== el && (idOf(p.e) !== null || p.e === win.el)).map((p) => ({ dt: idOf(p.e), side: p.side }))].filter((p) => p.dt !== null || drawnByPart),
            ...(collapse && edge && (idOf(table) !== null || win.el === table || border(table, i).style === "hidden") ? [{ dt: idOf(table), side: i, table: true as const }] : [])];
          if (edgeColours[i] == null && shown(win) > 0) edgeColours[i] = win.color;
          const e: Edge = { dt: collapse && across ? idOf(across) : null, line: shown(win), ...(across && collapse ? {} : { outer: true as const }), ...(by.length ? { by } : {}), ...(drawnByPart || tag === "tr" ? { row: true as const } : {}) };
          const key = JSON.stringify([e, across ? idOf(across) ?? grid.spans.get(across) : null]);
          if (!seen.has(key)) { seen.add(key); out.push(e); }
        }
        // nobody else has a say on this side: the cell's own width decides
        return tag !== "tr" && out.every((e) => e.outer && !e.by && !e.row) ? [] : out;
      });
    };
    // Is the picture on screen turned or mirrored? Every `rotate`, `scale` and `transform` from the element up the flat tree,
    // multiplied, seen from the front: two half turns are upright again, a flip in depth (`scale: 1 1 -1`) changes nothing.
    // Boxes CSS does not transform (a plain inline element, `display: contents`, a table column) are passed over. An inline
    // <svg> can also be turned from inside, by CSS on a <g> or a shape; a `transform` ATTRIBUTE there is part of the drawing
    // (its identity holds it), not a turn.
    // How far, in degrees — the larger of what the picture's x and its y axis turn by, so a flip is 180; null when upright.
    const turned = (root: PageElement): number | null => {
      type M3 = number[]; // 3×3, row by row
      const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [0, 1, 2].reduce((s, k) => s + (a[r * 3 + k] ?? 0) * (b[k * 3 + c] ?? 0), 0)));
      const own = (s: PageStyle, drawn = false): M3 => {
        let m: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        const rot = s.getPropertyValue("rotate").trim(), ang = /(-?[\d.]+(?:e-?\d+)?)deg/.exec(rot);
        if (ang) {
          const axis = rot.replace(ang[0], "").trim(), w = Number(ang[1]) * Math.PI / 180;
          let [x = 0, y = 0, z = 1] = axis === "x" ? [1, 0, 0] : axis === "y" ? [0, 1, 0] : axis === "" || axis === "z" ? [0, 0, 1] : axis.split(/\s+/).map(Number);
          const len = Math.hypot(x, y, z) || 1, c = Math.cos(w), n = Math.sin(w), k = 1 - c;
          x /= len; y /= len; z /= len;
          m = [c + x * x * k, x * y * k - z * n, x * z * k + y * n, y * x * k + z * n, c + y * y * k, y * z * k - x * n, z * x * k - y * n, z * y * k + x * n, c + z * z * k];
        }
        const sc = s.getPropertyValue("scale").trim();
        if (sc && sc !== "none") { const [a = 1, b = a, c = 1] = sc.split(/\s+/).map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : Number(v))); m = mul(m, [a, 0, 0, 0, b, 0, 0, 0, c]); }
        const tf = /^matrix(3d)?\((.*)\)$/.exec(s.getPropertyValue("transform").trim());
        if (tf && !drawn) {
          const v = (tf[2] ?? "").split(",").map(Number), g = (n: number): number => v[n] ?? 0;
          m = mul(m, tf[1] ? [g(0), g(4), g(8), g(1), g(5), g(9), g(2), g(6), g(10)] : [g(0), g(2), 0, g(1), g(3), 0, 0, 0, 1]);
        }
        return m;
      };
      const isTurn = ([xx = 1, xy = 0, , yx = 0, yy = 1]: M3): boolean => {
        const size = Math.max(Math.abs(xx), Math.abs(xy), Math.abs(yx), Math.abs(yy));
        return size > 0.000001 && (xx < -size * 0.001 || yy < -size * 0.001 || Math.abs(xy) > size * 0.001 || Math.abs(yx) > size * 0.001);
      };
      /** in SVG, not HTML (inside a <foreignObject>): transformed although its display is `inline` */
      const inSvg = (p: PageElement): boolean => { const o = p.closest("svg, foreignObject"); return o !== null && (o === p || o.tagName.toLowerCase() === "svg"); };
      const drawn = (p: PageElement): boolean => p !== root && p.hasAttribute("transform") && root.contains(p);
      const degrees = ([xx = 1, xy = 0, , yx = 0, yy = 1]: M3): number => Math.round(Math.max(Math.abs(Math.atan2(yx, xx)), Math.abs(Math.atan2(-xy, yy))) * 180000 / Math.PI) / 1000;
      const seen = (e: PageElement): number | null => {
        let all: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        for (let p: PageElement | null = e; p; p = dt.parent(p)) {
          const s = getComputedStyle(p), display = s.getPropertyValue("display").trim();
          // (the element itself is an <img> or <svg>: replaced, so transformed even when inline)
          if (p !== e && (display === "inline" ? !inSvg(p) : /^(contents|table-column|table-column-group)$/.test(display))) continue;
          // what is inside is flattened into this element's plane, unless it keeps depth (transform-style: preserve-3d — never in SVG)
          if (p !== e && (inSvg(p) || s.getPropertyValue("transform-style").trim() !== "preserve-3d")) all = all.map((v, i) => (i > 5 ? 0 : v));
          all = mul(own(s, drawn(p)), all);
        }
        return isTurn(all) ? degrees(all) : null;
      };
      if (root.tagName.toLowerCase() !== "svg") return seen(root);
      const parts = Array.from(root.querySelectorAll(`g, a, svg, foreignObject, image, ${SHAPES}`)).filter((p) => p.closest("defs, clipPath, mask, symbol, pattern") === null);
      if (!parts.some((p) => isTurn(own(getComputedStyle(p), drawn(p))))) return seen(root);
      const by = parts.filter((p) => p.matches(`image, ${SHAPES}`) && p.checkVisibility({ visibilityProperty: true, opacityProperty: true })).flatMap((p) => { const d = seen(p); return d === null ? [] : [d]; });
      return by.length ? Math.max(...by) : null;
    };
    // what draws an exported asset's node: the raw source, which the probe turns into an identity outside the page
    const assetOf = (): PValue => {
      const of = (e: PageElement): PValue => {
        const by = turned(e), t = by !== null ? { turned: true, turnedBy: by } : {};
        return e.tagName.toLowerCase() === "svg" ? { from: "svg", markup: e.outerHTML ?? "", ...t } : { from: "img", src: e.currentSrc || e.src || "", ...t };
      };
      if (tag === "img" || tag === "svg") return of(el);
      const inner = Array.from(el.querySelectorAll("img, svg")).filter((e) => !e.parentElement?.closest("svg"));
      const only = inner[0];
      if (only && inner.length === 1) return of(only);
      if (inner.length > 1) return { from: "none", why: `${inner.length} images inside this node's element — tag the one that draws it` };
      const paint = [cs.getPropertyValue("background-image"), cs.getPropertyValue("mask-image"), cs.getPropertyValue("-webkit-mask-image")].find((v) => /url\(/.test(v));
      if (paint) return { from: "css", why: "drawn by a CSS background or mask, not an <img> or inline <svg>" };
      return { from: "none", why: `no <img> or inline <svg> draws this <${tag}>` };
    };

    for (const k of input.keys) {
      switch (k) {
        case "fontFamily": put(k, (partCs ?? typoCs).getPropertyValue("font-family") || null, "no computed font-family"); break;
        case "fontSize": put(k, px((partCs ?? typoCs).getPropertyValue("font-size")), "no computed font-size"); break;
        // parseFloat, not parseInt: a variable font's computed weight may be fractional ("650.5", CSS Fonts 4 §2.2)
        case "fontWeight": { const w = parseFloat((partCs ?? typoCs).getPropertyValue("font-weight")); put(k, Number.isFinite(w) ? w : null, "no numeric font-weight"); break; }
        case "lineHeight": {
          const own = (partCs ?? typoCs).getPropertyValue("line-height"), around = cs.getPropertyValue("line-height");
          // (a line is as high as its highest part: the element's own height is the least of it)
          let v = item.whole && typo !== el && own !== "normal" && around !== "normal" && parseFloat(around) > parseFloat(own) ? around : own;
          // (…that of the block the words are in, and of what is between: probe-lines.ts styledOf reads each part's so)
          for (let e = partHolder; e && v !== "normal"; e = e === el || !/^(inline|contents)$/.test(getComputedStyle(e).getPropertyValue("display").trim()) ? null : e.parentElement) {
            const high = getComputedStyle(e).getPropertyValue("line-height");
            if (parseFloat(high) > parseFloat(v)) v = high;
          }
          put(k, v === "normal" ? null : px(v), "line-height: normal — its pixel value depends on the font's metrics"); break; }
        case "letterSpacing": { const v = (partCs ?? typoCs).getPropertyValue("letter-spacing"); put(k, v === "normal" ? 0 : px(v), "no computed letter-spacing"); break; }
        case "color": put(k, rgba((partCs ?? typoCs).getPropertyValue("color")), "no computed color"); break;
        case "backgroundColor": {
          const bg = rgba(cs.getPropertyValue("background-color"));
          put(k, bg, "no computed background-color");
          if (item.backgroundSpec && bg !== null && transparentColour(bg) && ((input.canvas && el === document.documentElement) || (input.behind && item.path === input.framePath))) {
            const behind = paintOf(el).image ? null : shownBehind();
            if (behind !== null) styles.paintedBy = behind;
            else put(k, null, "it paints no colour of its own, and what the page shows there is no one colour (a gradient, a picture, or a part of it only)");
          } else if (item.backgroundSpec && bg !== null && transparentColour(bg)) { const pb = paintedBy(); if (pb !== null) styles.paintedBy = pb; }
          break;
        }
        case "fill": { const f = fill(); if (f.source) res.fillSource = f.source; put(k, f.v, f.why); break; }
        case "placeholderColor":
          if (!item.isPlaceholder) put(k, null, "not an input placeholder");
          // (these inputs have no ::placeholder: its computed colour is the input's own, the colour of a filled-in value)
          else if (tag === "input" && !/^(text|search|url|tel|email|password|number)$/.test(el.type ?? "text")) {
            styles.placeholderSource = "none";
            put(k, null, `an <input type="${el.type ?? ""}"> never shows a placeholder: the hint on screen is the browser's own text or another element's`);
          } else if (!el.hasAttribute("placeholder")) put(k, null, `the matched <${tag}> has no placeholder attribute`);
          else put(k, rgba(getComputedStyle(el, "::placeholder").getPropertyValue("color")), "no computed ::placeholder colour");
          break;
        case "placeholderText":
          if (!item.isPlaceholder) put(k, null, "not an input placeholder");
          else put(k, el.getAttribute("placeholder"), `the matched <${tag}> has no placeholder attribute`);
          break;
        case "borderColor": {
          const ws = sides((s) => `border-${s}-width`);
          const i = ws.findIndex((w) => w !== null && w > 0);
          const st = i === -1 ? drawnStroke() : null;
          // a table's line drawn by another part of it (a cell's by its row, a row's by its cells): that line's colour
          if (!st && item.sidesSpec && (tag === "tr" || i === -1) && sharedEdges() !== null) {
            const line = edgeColours.find((c, k) => c != null && (item.sidesSpec?.[k] ?? 0) > 0);
            if (line != null) { put(k, line, ""); putStroke(); break; }
          }
          put(k, st ? st.color : i === -1 ? null : rgba(cs.getPropertyValue(`border-${["top", "right", "bottom", "left"][i]}-color`)), "no border (border-width 0 on every side) and no ring (box-shadow 0 0 0 Npx) or outline at offset 0 / -width / -width/2");
          putStroke();
          break;
        }
        case "borderWidth": {
          const ws = sides((s) => `border-${s}-width`).filter((w): w is number => w !== null);
          const st = drawnStroke();
          put(k, st ? st.width : ws.length ? Math.max(...ws) : null, "no computed border width");
          putStroke();
          break;
        }
        case "borderWidths": {
          const st = drawnStroke();
          put(k, st ? (st.sides ?? [st.width, st.width, st.width, st.width]) : sides((s) => `border-${s}-width`), "");
          // (always there on a cell, empty when nothing is shared: a hover state's own answer must replace the resting one)
          if (item.sidesSpec) { const edges = sharedEdges(); if (edges !== null) styles.sharedEdges = st ? [[], [], [], []] : edges; }
          putStroke();
          break;
        }
        case "display": put(k, cs.getPropertyValue("display").trim() || null, "no computed display"); break;
        case "borderRadius": {
          const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => {
            const v = cs.getPropertyValue(`border-${c}-radius`).trim().split(/\s+/)[0] || "0";
            return v.endsWith("%") ? r2((parseFloat(v) / 100) * Math.min(rect.w, rect.h)) : px(v);
          });
          const [a, b, c, d] = corners;
          if (corners.some((v) => v === null)) put(k, null, "unreadable border radius");
          else put(k, a === b && a === c && a === d ? a : corners, "");
          break;
        }
        case "padding": put(k, sides((s) => `padding-${s}`), ""); break;
        case "gap": {
          const display = cs.getPropertyValue("display");
          const flexish = /flex|grid/.test(display);
          if (!flexish) { put(k, null, `display: ${display} — gap does not apply; spacing comes from margins`); break; }
          const column = /column/.test(cs.getPropertyValue("flex-direction")) && /flex/.test(display);
          const v = cs.getPropertyValue(column ? "row-gap" : "column-gap").trim();
          // `normal` computes to 0 in flex and grid; a percentage gap stays a percentage in the computed style
          put(k, v === "normal" ? 0 : v.endsWith("%") ? null : px(v), v.endsWith("%") ? `a percentage gap (${v}) — its px value depends on the container` : "unreadable gap");
          break;
        }
        case "gapVisual": {
          if (!/^(table|thead|tbody|tfoot)$/.test(tag)) { put(k, null, "measured only for a table (row spacing is border-spacing, not gap)"); break; }
          // this table's own rows — a nested table's rows sit inside one of them and read as negative distances
          const own = tag === "table" ? el : el.closest("table");
          const rows = Array.from(el.querySelectorAll("tr")).filter((r) => r.closest("table") === own).map((r) => r.getBoundingClientRect()).filter((r) => r.height > 0);
          const gaps: number[] = [];
          for (let i = 1; i < rows.length; i++) { const a = rows[i - 1], b = rows[i]; if (a && b) gaps.push(r2(b.y - (a.y + a.height))); }
          const median = gaps.length ? (gaps.sort((x, y) => x - y)[Math.floor(gaps.length / 2)] ?? null) : null;
          // A negative distance is rows that are not stacked top to bottom (a nested table, rows side by side) —
          // a measuring artefact, not a gap.
          put(k, median !== null && median < 0 ? null : median, median === null ? "fewer than two rendered rows" : `the rows are not stacked top to bottom (median distance ${median}px) — not a row gap`);
          break;
        }
        case "width": case "height": case "x": case "y": {
          if (item.sharesWith !== null) { put(k, null, `shares the element of data-dt-node="${item.sharesWith}"; wrap the label in a tagged <span> to measure its box`); break; }
          // verify after write: <html> is the canvas — the document's scroll extent, at least the viewport, the size a
          // whole-page capture gives its root (probe-capture.ts) — however short the page
          const de = document.documentElement, canvas = input.canvas === true && el === de;
          const w = canvas ? Math.max(rect.w, de.scrollWidth, de.clientWidth) : rect.w;
          const h = canvas ? Math.max(rect.h, de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight) : rect.h;
          // (the canvas starts at the document's origin, whatever margin <html> has)
          put(k, r2(k === "width" ? w : k === "height" ? h : canvas ? 0 : k === "x" ? rect.x - fr.x : rect.y - fr.y), "");
          break;
        }
        case "opacity": put(k, px(cs.getPropertyValue("opacity")), "no computed opacity"); break;
        case "text": {
          if (!item.isText || item.isPlaceholder) { put(k, null, item.isPlaceholder ? "an input placeholder: see placeholderText" : "not a TEXT node"); break; }
          const st = shownWords !== null ? { text: shownWords } : specText(el);
          put(k, "text" in st ? st.text : null, "why" in st ? st.why : "");
          break;
        }
        case "tag": put(k, tag, ""); break;
        case "textBox": put(k, textBox, textBoxWhy); break;
        case "assetIdentity": put(k, item.assetSpec ? assetOf() : null, "not an exported asset"); break;
        default: put(k, null, `verify-probe does not know how to read '${k}'`);
      }
    }
    // the computed text-transform of the text's owner (inherited) — the rendered string is `text` under it.
    // Optional (not a STYLE_KEY): absent when unreadable, never a null to explain.
    if (item.isText && !item.isPlaceholder) { const tt = typoCs.getPropertyValue("text-transform").trim(); if (tt) styles.textTransform = tt; }
    if (input.capture) {
      const tt = typoCs.getPropertyValue("text-transform").trim(), fs = typoCs.getPropertyValue("font-style").trim(), td = typoCs.getPropertyValue("text-decoration-line").trim();
      if (tt) styles.textTransform = tt;
      if (fs) styles.fontStyle = fs;
      if (td) styles.textDecoration = td;
    }
    return res;
  });
}

// ---------------------------------------------------------------- what fades a layer
/** One measured element. `inner`: it is a text's, so what lies between it and its characters counts too. `sharesWith`: the
 *  layer whose element a text is written straight into. */
export interface FadeItem { nodeId: string; path: string; inner?: true; sharesWith?: string }
export interface FadesRead { tag: string; opacity: number; fades: Fades }
/** In the page: the layout viewport (window.__dt.viewport). On a touch device innerWidth is what the zoomed-out page shows: it
 *  grows with content wider than the screen, so it cannot say how wide the page was laid out. SELF-CONTAINED. */
export function layoutViewport(): { w: number; h: number } { return window.__dt.viewport(); }

/** In the page: how see-through each of `items` is, and every see-through element around it up to the nearest element of
 *  `marks` (the measured layers), in the flat tree; what the top layer paints (a modal dialog, an open popover) is faded by
 *  nothing around it, and `display: contents` fades nothing. null: the element is gone. SELF-CONTAINED — see the file header. */
export function readFades(input: { items: FadeItem[]; marks: Array<{ nodeId: string; path: string }>; mapped?: Array<{ nodeId: string; path: string }> }): Array<FadesRead | null> {
  const dt = window.__dt;
  dt.calm(true);
  const pathOf = dt.paths();
  const index = (list: Array<{ nodeId: string; path: string }>): Map<PageElement, string> => {
    const m = new Map<PageElement, string>();
    for (const x of list) { const e = dt.find(x.path); if (e && !m.has(e)) m.set(e, x.nodeId); }
    return m;
  };
  const marks = index(input.marks), mapped = index(input.mapped ?? []), marked = new Set(marks.values());
  const seen = new Map<PageElement, number>();
  const opacityOf = (e: PageElement): number => {
    const known = seen.get(e);
    if (known !== undefined) return known;
    const s = getComputedStyle(e);
    let v = s.getPropertyValue("display").trim() === "contents" ? 1 : parseFloat(s.getPropertyValue("opacity"));
    // on its way (a transition, element.animate): where it ends. CSS animations are at rest already (dt.calm)
    if (v < 1) for (const a of e.getAnimations?.() ?? []) {
      if (a.animationName !== undefined || a.playState !== "running" || (a.effect?.pseudoElement ?? null) !== null) continue;
      const t = a.effect?.getComputedTiming(), kf = (a.effect?.getKeyframes() ?? []).map((k) => parseFloat(k.opacity ?? "")).filter(Number.isFinite), way = t?.direction ?? "normal";
      const back = way.endsWith("reverse") !== (way.startsWith("alternate") && Math.ceil(t?.iterations ?? 1) % 2 === 0);
      // (one that never ends — a pulse — is as opaque as it gets: another moment would be chance)
      const end = Number.isFinite(Number(t?.endTime)) ? kf[back ? 0 : kf.length - 1] : Math.max(...kf);
      if (kf.length && end !== undefined) v = end;
    }
    v = Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 1;
    seen.set(e, v);
    return v;
  };
  const top = (e: PageElement): boolean => e.matches(":modal, :popover-open");
  // the one element that holds all the characters (a text split over several has no single one)
  const holder = (el: PageElement): PageElement => {
    const own = (e: PageElement): boolean => dt.ownText(e).trim() !== "";
    const owners = [el, ...Array.from(el.querySelectorAll("*"))].filter(own);
    return dt.controlText(el) === null && owners.length === 1 && owners[0] ? owners[0] : el;
  };
  return input.items.map((item) => {
    const el = dt.find(item.path);
    if (!el) return null;
    const by: Fader[] = [];
    const add = (e: PageElement, inner = false): void => {
      const o = opacityOf(e), id = mapped.get(e) ?? e.getAttribute("data-dt-node");
      if (o < 1) by.push({ path: pathOf(e), tag: e.tagName.toLowerCase(), opacity: o, ...(id !== null ? { dt: id } : {}), ...(inner ? { inner: true as const } : {}) });
    };
    if (item.inner) for (let p: PageElement | null = holder(el); p && p !== el; p = dt.parent(p)) add(p, true);
    const read = { tag: el.tagName.toLowerCase(), opacity: opacityOf(el) };
    if (item.sharesWith !== undefined && marked.has(item.sharesWith)) return { ...read, fades: { in: item.sharesWith, by, shared: true as const } };
    let inside: string | null = null;
    if (!top(el)) for (let p = dt.parent(el); p; p = dt.parent(p)) {
      const id = marks.get(p);
      if (id !== undefined) { inside = id; break; }
      add(p);
      if (top(p)) break;
    }
    return { ...read, fades: { in: inside, by } };
  });
}

// ---------------------------------------------------------------- the page's web fonts
/** characters of one element and the font its CSS asks for them */
export interface TextPiece { text: string; family: string; weight: string; style: string; /** its element */ path: string }
/** In the page: every @font-face it declares (what it is for, whether its file loaded), and the text at each path piece by piece: the
 *  characters each element there holds itself, with the font it asks for them. SELF-CONTAINED. */
export function declaredFonts(paths: string[]): { faces: Array<{ family: string; status: string; unicodeRange: string; weight: string; style: string }>; runs: TextPiece[][] } {
  window.__dt.maskedText();
  const out: Array<{ family: string; status: string; unicodeRange: string; weight: string; style: string }> = [];
  if (document.fonts) document.fonts.forEach((f) => { out.push({ family: f.family, status: f.status, unicodeRange: f.unicodeRange, weight: f.weight, style: f.style }); });
  const pathOf = window.__dt.paths();
  return { faces: out, runs: paths.map((p) => {
    const el = window.__dt.find(p);
    return !el ? [] : [el, ...Array.from(el.querySelectorAll("*"))].flatMap((e) => {
      const c = window.__dt.controlText(e), text = c === null ? window.__dt.ownText(e) : "text" in c ? window.__dt.asDrawn(e, c.text, getComputedStyle(e)) : "", s = getComputedStyle(e);
      return text.trim() ? [{ text, family: s.getPropertyValue("font-family"), weight: s.getPropertyValue("font-weight"), style: s.getPropertyValue("font-style").trim(), path: e === el ? p : pathOf(e) }] : [];
    });
  }) };
}

/** In the page: which of these families the machine has: letters set with one are not as wide as those of each font it falls back to. (None where
 *  a script of the page has replaced what this takes.) SELF-CONTAINED. */
export function installedFonts(families: string[]): string[] {
  try {
    const g = document.createElement("canvas").getContext("2d"), words = "Hamburgefonstiv 0123 WMil";
    if (!g) return [];
    const wide = (font: string): number => { g.font = `100px ${font}`; return g.measureText(words).width; };
    return families.filter((f) => ["monospace", "serif"].some((other) => Math.abs(wide(`"${f.replace(/["\\]/g, "\\$&")}", ${other}`) - wide(other)) > 0.5));
  } catch { return []; }
}

// ---------------------------------------------------------------- owner hover
/** Where to hover the owner of a drawn state (`owner`, e.g. the row) so that IT is hovered and the measured element
 *  (`avoid`, a control inside it) is not: the first of the owner's 4 corners (inset 3px), 4 edge midpoints (inset 3px),
 *  centre (window.__dt.samplePoints) that lies outside the measured element's box, where what the mouse presses
 *  (window.__dt.hitAt, through open shadow roots) is the owner or inside it in the flat tree, and that is not over an
 *  interactive descendant (a control with its own :hover — a web component's shadow <button> too). Relative to the owner's
 *  PADDING box (Playwright's `position`); viewport points only (call it after scrolling the owner into view). SELF-CONTAINED. */
export function freeHoverPoint(arg: { owner: string; avoid: string }): { x: number; y: number } | null {
  // tabindex="-1" is not a control — ARIA-grid cells carry it (roving focus); hovering one is a free point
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
    if (!hit || !dt.within(hit, owner) || (avoidEl && dt.within(hit, avoidEl))) continue;
    // the nearest interactive element on the way up the flat tree to the owner (closest() stops at a shadow root)
    let ctl: PageElement | null = null;
    for (let p: PageElement | null = hit; p && p !== owner; p = dt.parent(p)) if (p.matches(INTERACTIVE)) { ctl = p; break; }
    if (ctl) continue;
    return { x: Math.round((x - o.x - owner.clientLeft) * 100) / 100, y: Math.round((y - o.y - owner.clientTop) * 100) / 100 };
  }
  return null;
}

/** Where the raw pointer (page.mouse: no actionability wait) can hover the element at `path` when Playwright's hover
 *  gave up (an overlay over its centre): it is scrolled to the middle of the viewport, then the first of its centre, 4
 *  corners and 4 edge midpoints (inset 3px; window.__dt.samplePoints) in the viewport where what the mouse presses
 *  (window.__dt.hitAt, through open shadow roots) is the element or inside it in the flat tree (viewport coordinates, with
 *  that element). With `at`, that point only (the check after the move). Else `covered`:
 *  what is on top at its first point in the viewport (null: no point in it). SELF-CONTAINED. */
export function rawHoverPoint(arg: { path: string; at: { x: number; y: number } | null }): { x: number; y: number; hit: string } | { covered: string | null } | null {
  const dt = window.__dt;
  const el = dt.find(arg.path);
  if (!el) return null;
  const describe = (e: PageElement | null): string => dt.describe(e, ["data-dt-node", "id", "class"]);
  const { w: vw, h: vh } = dt.viewport();
  if (arg.at === null) el.scrollIntoView({ block: "center", inline: "center" });
  const given: Array<[number, number]> = arg.at !== null ? [[arg.at.x, arg.at.y]] : [];
  const points = arg.at !== null ? given.filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh) : dt.samplePoints(el.getBoundingClientRect(), { inset: 3, order: "centre" });
  let covered: string | null = null;
  for (const [x, y] of points) {
    // what the mouse presses there, through open shadow roots (an element inside a web component is not covered by its host)
    const hit = dt.hitAt(x, y);
    if (hit && dt.within(hit, el)) return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, hit: describe(hit) };
    covered ??= describe(hit);
  }
  return { covered };
}

// ---------------------------------------------------------------- focus
/** Where focus can land for the element at `path`: itself or its closest focusable ancestor (path), or null.
 *  SELF-CONTAINED — see the file header. */
export function focusablePath(path: string): string | null {
  const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";
  const dt = window.__dt;
  const el = dt.find(path);
  const f = el ? el.closest(FOCUSABLE) : null;
  return f ? dt.path(f) : null;
}
/** Where focus can land INSIDE the owner of a drawn focus state at `path` (`:focus-within` — a label beside the
 *  field's <input>): the owner itself when focusable, else its first enabled, rendered focusable descendant (path), or
 *  null. SELF-CONTAINED. */
export function focusableWithin(path: string): string | null {
  const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";
  const dt = window.__dt;
  const el = dt.find(path);
  if (!el) return null;
  const f = el.matches(FOCUSABLE) ? el : Array.from(el.querySelectorAll(FOCUSABLE)).find((c) => !c.matches(":disabled") && dt.visible(c, { sized: true }));
  return f ? dt.path(f) : null;
}
/** What screenTags reads: `ids` — the expectation's own node ids (its first root's, the frame's own excepted); `known` —
 *  every id the expectation names (any root, hidden ones, the frames, every spec's aliases); `alias` — an own node's
 *  alias (its id in a sibling screen's export) → that own id; `frame` — the frame's size, when it states one. */
export interface ScreenTagsInput { ids: string[]; known: string[]; alias: Record<string, string>; frame: { w: number; h: number } | null }
/** A visible element tagged with an id the expectation does not name that looks like another screen's root: it has the
 *  frame's size (±2 px), or it encloses most of the visible own tags (`encloses` of them). */
export interface ForeignRoot { id: string; by: "size" | "encloses"; encloses: number }
/** `shown`: the own nodes the page shows; `ambiguous`: the ones not shown whose alias or component path is on several
 *  visible elements each (absent: none counted). */
export interface ScreenTags { shown: number; ambiguous?: number; foreign: ForeignRoot | null }
/** How far a page whose frame tag is missing looks like the screen: how many of `ids` tag at least one visible element,
 *  and another screen's tagged root on it, if any (ForeignRoot). An own node shows by its own tag, or as the
 *  measurement matches a shared shell kept from another screen: by a tag that is one of its aliases (tag-alias), or
 *  an id with the same component path — the part after the first `;` (tag-shared-path), each only when exactly one
 *  visible element carries it (several are ambiguous, never measured); a tag with a known id's
 *  component path is known too. Visible as Playwright reads it: a display:contents element by its children (a visible
 *  child element or a text node with a box), any other one by checkVisibility(), visibility "visible" and a box with a
 *  size. SELF-CONTAINED. */
export function screenTags(a: ScreenTagsInput): ScreenTags {
  const want = new Set(a.ids), known = new Set(a.known), alias = new Map(Object.entries(a.alias));
  const suffix = (id: string): string | null => { const i = id.indexOf(";"); return i === -1 ? null : id.slice(i + 1); };
  const ownBySuffix = new Map<string, string>(), knownSuffix = new Set<string>();
  for (const id of a.ids) { const s = suffix(id); if (s !== null && !ownBySuffix.has(s)) ownBySuffix.set(s, id); }
  for (const id of a.known) { const s = suffix(id); if (s !== null) knownSuffix.add(s); }
  /** the own node a tag shows and how (its own id, an alias, the same component path), "" for another known node's, else null */
  const ownOf = (id: string): { id: string; by: "tag" | "alias" | "path" } | "" | null => {
    if (want.has(id)) return { id, by: "tag" };
    const viaAlias = alias.get(id);
    if (viaAlias !== undefined) return { id: viaAlias, by: "alias" };
    if (known.has(id)) return "";
    const s = suffix(id);
    if (s === null) return null;
    const viaPath = ownBySuffix.get(s);
    return viaPath !== undefined ? { id: viaPath, by: "path" } : knownSuffix.has(s) ? "" : null;
  };
  const dt = window.__dt;
  // (checkVisibility with visibilityProperty is Playwright's checkVisibility() and computed visibility "visible")
  const visible = (el: PageElement): boolean => {
    if (getComputedStyle(el).getPropertyValue("display") === "contents") {
      for (const c of Array.from(el.children)) if (visible(c)) return true;
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType !== 3) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return true;
      }
      return false;
    }
    return dt.visible(el, { sized: true });
  };
  /** an own node's visible elements, by how their tags show it */
  const hits = new Map<string, { tag: PageElement[]; alias: PageElement[]; path: PageElement[] }>(), foreign: Array<{ id: string; el: PageElement }> = [];
  for (const el of Array.from(document.querySelectorAll("[data-dt-node]"))) {
    const id = el.getAttribute("data-dt-node");
    if (id === null) continue;
    const mine = ownOf(id);
    if (mine === "") continue;
    if (!visible(el)) continue;
    if (mine === null) { foreign.push({ id, el }); continue; }
    let h = hits.get(mine.id);
    if (!h) { h = { tag: [], alias: [], path: [] }; hits.set(mine.id, h); }
    h[mine.by].push(el);
  }
  // As the measurement matches: an own tag on any visible element shows the node; an alias or a component path only on
  // exactly one visible element (several are ambiguous, and the measurement does not measure the node). Where this count
  // and the matcher (probe-match.ts chooseMatch) still differ, the count is the lenient one: an own tag only on hidden
  // elements is "hidden" to the matcher, while here an alias or path copy can still show the node; the matcher's path
  // bucket holds every tag the expectation does not name, here a tag that is an alias is counted as the alias only; and a
  // component path or alias shared by several own nodes shows only the first of them here.
  const own = new Map<string, PageElement[]>();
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
/** Whether the element at `path` has focus, and whether it matches :focus-visible. SELF-CONTAINED. */
export function focusInfo(path: string): { focused: boolean; focusVisible: boolean } {
  const el = window.__dt.find(path);
  const focused = !!el && document.activeElement === el;
  return { focused, focusVisible: focused && !!el && el.matches(":focus-visible") };
}

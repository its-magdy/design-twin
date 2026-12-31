// probe-capture.ts — the page side of the page capture (capture-page.ts): which elements a rendered page shows, as a
// tree, with the few facts the probe's own reader (probe-page.ts measureElements) does not read — layout (display, flex,
// grid tracks, gaps), position, clipping, the media an element draws itself, background images, the text style bits a
// Figma text needs beyond its font, and what a capture cannot write (shadows, gradients, pseudo-element content,
// transforms, filters). Every visual value (fonts, colours, borders and rings, radius, padding, box, opacity, text) is
// measureElements', run on the paths this walker returns.
//
// page.evaluate serialises a function with Function.prototype.toString() and runs the TEXT in the page, so walkCapture is
// SELF-CONTAINED (see probe-page.ts's header): nothing outside its own body but the page's globals and the probe's page
// runtime, window.__dt (page-runtime.ts, installed by the init script). The DOM is typed by page-dom.ts (types only).
// test/capture-page.test.ts runs it in a real chromium against a fixture page.

import type { PaintStrings } from "./css-paint.ts";
import type { PageDocument, PageElement, PageNode, PageRange, PageRect, PageShadowRoot, PageSheet, PageStyle, PageWindow } from "./page-dom.ts";

declare const document: PageDocument;
declare const window: PageWindow;
declare const scrollX: number;
declare const scrollY: number;
declare const innerHeight: number;
declare const CSSStyleSheet: new () => PageSheet;
declare function requestAnimationFrame(f: () => void): number;
declare function setTimeout(f: () => void, ms: number): number;
declare function getComputedStyle(el: PageElement, pseudo?: string | null): PageStyle;

/** Page coordinates (viewport rect + scroll). */
export interface WalkRect { x: number; y: number; w: number; h: number }
/** The space across that lines of text have, page coordinates. `float`: a float beside them takes part of their block's. */
export interface LineRoom { x: number; w: number; float?: true }
/** What an inline element styled otherwise than its text's own element draws its characters with (computed values). */
export interface WalkFont {
  /** the elements whose own characters it draws (the first few) */
  paths: string[];
  /** another font than the element's own: its family, weight or slant differs */
  face: boolean;
  family: string;
  size: number;
  weight: number;
  style: string;
  /** px, the element's own at least (a line is as high as its highest part); null: the element's is `normal` */
  lineHeight: number | null;
  letterSpacing: number;
  /** px more after each space (absent: none) */
  wordSpacing?: number;
  color: string;
  transform: string;
  /** a first letter's or a first line's (::first-letter, ::first-line): a rule's, no element's */
  rule?: true;
  /** how much of its colour shows, 0 to 1, by the opacity of the inline elements around it (absent: all) */
  opacity?: number;
  /** the lines drawn on it: its own and those of the inline elements around it, which do not inherit */
  decoration: string;
}
/** A text in more than one style: its characters in order, `font` an index into `fonts` (absent: the element's own font;
 *  `own`: the first few elements whose characters that draws). `box`: where its lines start and how high they are, when a part's size makes a line higher than the element's own. */
export interface WalkStyles { parts: Array<{ text: string; font?: number }>; fonts: WalkFont[]; own: string[]; box?: { y: number; h: number } }
/** The room in a text that is no character's: what a text in Figma has as spacing after a letter, or as its first line's indent. */
export interface WalkSpace {
  /** [the character it follows, px]: the padding, margin and border of the inline elements in the text, and the words in it
   *  that do not show */
  gaps?: Array<[number, number]>;
  /** px its first line starts in from where its lines do (text-indent, and what an inline element has before its first letter) */
  indent?: number;
  /** …and other paragraphs' (what an inline element has before the first letter after a line break): [where each starts, px] */
  indents?: Array<[number, number]>;
  /** where the lines start that those are measured from, page coordinates */
  from?: number;
  /** [the character it is before, px]: a character that does not show (U+2060) is needed there, with that much room at its right: no other
   *  stands before the first letter of a line the page wraps, or after the last of a paragraph */
  joins?: Array<[number, number]>;
  /** px beside the one line of a text that is centred or not at the left, at each end: an inline element's sides there */
  ends?: { l: number; r: number };
  /** [character, line height px]: one on each line the page has further below the last one than any of its characters is high: a word of another font hangs lower */
  highs?: Array<[number, number]>;
  /** from where to where its lines reach with the room at their ends, page coordinates, when that is more than their letters do: each of them is centred, or ends at the edge, with it */
  outer?: { x: number; w: number };
  /** how much more than its white space is between each word and the next on its line, px, measured between the boxes on the page and not read
   *  from any style's sides (null: they are on two lines) */
  seen?: Array<number | null>;
  /** some of it is where the page's line cannot be told from here (beside words that do not show) */
  lost?: true;
  /** px more after each space of the element's own font (word-spacing) */
  words?: number;
}
/** Between which widths a box breaks a wrapped text's lines as the page does: its widest line's (as wide as a text in Figma counts it: without the
 *  end sides after its last word), and the one at which a line takes the first word (or part of one) of the next (absent: not known). */
export interface LineFit { w: number; next?: number;
  /** its lines: [which of the text's characters that are no white space it starts with, its width, the width at which it takes the next one's first
   *  word (0: never, or not known), without the end sides after that: Figma counts none after a line's last letter; how wide the line before it
   *  would be with its first letter on it (0: it starts a paragraph, or a part of a word); those end sides, when there are any] */
  lines?: Array<[number, number, number, number, number?]>;
  /** how many such characters there are */
  chars?: number;
  /** the page parts a word that would fit on a line of its own (word-break): Figma parts no such word */
  parted?: true }
/** What an inline element of a text draws behind its words on one line: its background, border and corners there. */
export interface InlineBox {
  /** the element, its tag, and which of its boxes (one a line) */
  path: string;
  tag: string;
  part: number;
  rect: WalkRect;
  background: string | null;
  /** [top, right, bottom, left], px: the sides it has on this line */
  widths: [number, number, number, number];
  color: string | null;
  /** [top left, top right, bottom right, bottom left], px */
  radius: [number, number, number, number];
  opacity: number;
  /** of what it draws, on its first line: something no fill or border says (a gradient, a picture, a shadow); a border written otherwise */
  lost?: Array<"inline-paint" | "border-style" | "border-colors">;
}
/** A run of text beside an element's box children (an anonymous box's text): its shown text, its Range box, its lines. */
export interface WalkRun {
  kind: "run"; text: string; rect: WalkRect; lines: number;
  /** every line of it ends at a line break of its own: the page wrapped none (absent: it did, or it is not known) */
  unwrapped?: true;
  /** where across the page its lines could run, when the page wrapped them (absent: not known) */
  room?: LineRoom;
  fit?: LineFit;
  /** what its inline elements draw behind its words, those below first */
  paints?: InlineBox[];
  /** the parent cuts it off with an ellipsis: how many lines show (its rect is the part of the line that does) */
  cut?: number;
  /** its characters by style, when an inline element in it is styled otherwise */
  styles?: WalkStyles;
  /** an inline element in it is styled in a way `styles` does not say */
  mixed?: true;
  space?: WalkSpace;
  /** the first few elements whose own characters it holds, when they are all in the element's font */
  own?: string[];
  /** the page spreads its last line's words to both edges: its text goes on below, in another run */
  spread?: true;
  /** a float beside it takes room the walk could not work out */
  unsure?: true;
  /** the page draws it over a float (one with a negative margin, say) */
  over?: true;
  /** the page draws a hyphen where it ends, inside a word: its text goes on below, in another run */
  hyphen?: true;
  /** a first letter that floats (::first-letter), and what it is drawn on: its box and colours, when it has them */
  letter?: { rect: WalkRect; background: string | null; border: { widths: [number, number, number, number]; color: string } | null; radius: number };
  /** a list item's marker, drawn in the item's font (`of`: the item's path) and this colour; placed out of the flow.
   *  `styled`: the page gives the marker a font of its own, which is not kept (dropped: marker-style) — but where none of
   *  the item's words are in the item's font, the marker is written in the family and face it is drawn in */
  marker?: { of: string; color: string; styled?: true };
  /** its characters' computed text-shadow, when they have one (null: not all of them the same) */
  textShadow?: string | null;
  /** …and how much of them shows, 0 to 1, by the opacity of the inline elements around them (absent: all) */
  textFade?: number;
}
/** One url() layer of background-image, with its own size and repeat. */
export interface WalkBackground { url: string; size: string; repeat: string }
/** What an element draws itself rather than through its children: a picture, an inline SVG, a canvas, a video, a
 *  frame, or a form control that paints its own state (a checkbox, a slider). */
export type WalkMedia = "img" | "svg" | "canvas" | "video" | "iframe" | "control";
export interface WalkEl {
  kind: "el";
  path: string;
  tag: string;
  /** a generic layer name: the tag, its id, or an image's alt text */
  name: string;
  rect: WalkRect;
  display: string;
  position: string;
  zIndex: number;
  /** a float: the page paints it over the backgrounds and borders of the blocks around it, those that follow it too */
  float?: true;
  /** in the flow, but painted over it as a positioned element is (it is faded, transformed, filtered, …) */
  lifted?: true;
  flexDirection: string;
  flexWrap: string;
  /** the alignments as computed, `flow-start` / `flow-end` written `flex-start` / `flex-end` */
  justifyContent: string;
  alignItems: string;
  alignSelf: string;
  flexGrow: number;
  order: number;
  /** the resolved grid tracks, px (empty unless display grid) */
  gridColumns: number[];
  gridRows: number[];
  /** an item placed by grid-column / grid-row (a span or a line), which a wrapping row cannot show */
  gridPlaced: boolean;
  /** px; null when not a length (a percentage) */
  rowGap: number | null;
  columnGap: number | null;
  /** overflow hidden / clip / auto / scroll on either axis */
  clip: boolean;
  objectFit: string;
  /** the url() layers of background-image, in order (the first is on top) */
  backgroundImages: WalkBackground[];
  /** the computed box-shadow and text-shadow (inherited), when it has one, and its backgrounds when a gradient is among them:
   *  css-paint.ts reads them */
  boxShadow?: string;
  textShadow?: string;
  backgrounds?: PaintStrings;
  /** a shadow of it is an inset one, and it has a border (one that does not show too), inside of which the page starts that shadow: its
   *  widths, [top, right, bottom, left] */
  insetBorder?: number[];
  /** a layer of background-image is neither a url() nor a gradient (image-set(), cross-fade()): not read */
  oddPicture?: true;
  fontStyle: string;
  textAlign: string;
  textDecoration: string;
  direction: string;
  /** an element whose content is text and inline elements only: its text's Range box and lines; `styles`,
   *  `mixed`: as a run's. `drawn`:
   *  its characters when part of its content is not drawn (an inline child at visibility hidden, opacity 0 or display
   *  none) — the measured `text` (the verify runtime's shownText) counts that content; absent, the measured text is it. `cut`: it is cut off with an ellipsis (text-overflow, line-clamp),
   *  after this many lines. `unwrapped`, `room`, `fit`, `paints`, `unsure`, `over`: as a run's. A text that a float beside only some of its lines divides
   *  is not here: it is the element's children, a run for each width */
  text: { rect: WalkRect; lines: number; unwrapped?: true; room?: LineRoom; fit?: LineFit; paints?: InlineBox[]; styles?: WalkStyles; mixed?: true; space?: WalkSpace; own?: string[]; drawn?: string; cut?: number; unsure?: true; over?: true; textShadow?: string | null; textFade?: number } | null;
  /** a text field, a textarea, a select or an option of a list box: the string it shows (its value, its label, or its
   *  placeholder; dots for one it hides); `multiline`: a textarea, whose line breaks and spaces show
   *  (`unwrapped`: it wraps none); `hint`: what the ::placeholder's own style says */
  control: { text: string; placeholder: boolean; multiline: boolean; unwrapped?: true; hint?: { size: number; letterSpacing: number; transform: string; opacity: number; family?: string; textShadow?: string } } | null;
  /** a submit or reset button without a value: its words are the browser's own, which the page cannot read (probe-control.ts
   *  nativeLabels) */
  ownLabel?: true;
  /** a <select> the browser draws an arrow on, a <textarea> with a resize handle: what its shape and place depend on, one string (capture-control.ts) */
  arrow?: string;
  media: WalkMedia | null;
  /** an image's source (currentSrc), a video's poster */
  src: string | null;
  /** what the capture cannot write on this element (a shadow, a gradient, ::before/::after content, a transform, a filter,
   *  a list marker that is a picture or a counter style unknown here) */
  dropped: string[];
  /** what is written otherwise than it is drawn: a border of another style than solid (`border-style`), sides in several colours
   *  (`border-colors`), a <fieldset> whose border makes room for its <legend> (`fieldset-legend`), a <textarea> whose first line is indented (`text-indent`) */
  approximated?: string[];
  /** the code component this element renders, when the component map names it (WalkInput.components): its name as it
   *  matched ("Export" or "module#Export"), its props as rendered (strings, numbers, booleans; a string `children`), and
   *  its rendered text. Nothing inside it is walked: it lands as an instance. The props are [name, value] pairs: an
   *  object would lose a prop named `__proto__` on its way out of the page. */
  component?: { name: string; props: Array<[string, string | number | boolean]>; text: string; slots: Array<[string, string]> };
  /** the code component the element renders when the map names none of its candidates (the outermost one) */
  codeName?: string;
  /** a component's: where the floats inside it are that stick out of its box */
  sticking?: WalkRect[];
  children: Array<WalkEl | WalkRun>;
}
export interface WalkInput {
  /** a CSS selector for the part to capture; null for the whole document */
  root: string | null;
  /** the most elements walked; past it the walk stops and says how many it saw */
  maxElements: number;
  /** read each element's code component (its `data-component`, else a React dev build's fibers); absent: not read */
  identity?: boolean;
  /** the code components the component map names ("Export", "module#Export"): an element that renders one is not walked */
  components?: string[];
  /** measure the room between the words of texts with inline elements where it is on the page too (WalkSpace.seen): a check */
  measure?: true;
}
export interface WalkOutput {
  root: WalkEl | null;
  /** why there is no root (the selector matched nothing visible) */
  missing?: string;
  /** the document's scroll size */
  doc: { w: number; h: number };
  /** the elements walked (beyond maxElements they are counted, not kept) */
  elements: number;
  /** counts of what was left out, and why */
  skipped: Record<string, number>;
  /** the paths of <html> and <body> (their backgrounds paint the page) */
  htmlPath: string;
  bodyPath: string | null;
  /** the whole document's, when <html> or <body> has a gradient: where the two are, <html>'s backgrounds when a gradient is
   *  among them, and which of the two paints the page (CSS hands <body>'s backgrounds to it when <html> has none) */
  canvas?: { from: "html" | "body"; html: WalkRect; body: WalkRect; backgrounds?: PaintStrings;
    /** <html>'s border and padding, when it has some; it has a background picture that is not read (WalkEl.oddPicture) */
    edges?: { border: number[]; padding: number[] }; oddPicture?: true };
  /** the colour the capture has under a gradient of its root: the page's own (<html>'s, else <body>'s), white when it has none */
  ground?: string;
}

/** In the page: the visible element tree under the root. SELF-CONTAINED — see the file header. */
export function walkCapture(input: WalkInput): WalkOutput {
  const dt = window.__dt;
  // (what CSS masks is read as the dots it shows: its own characters reach nothing here)
  const masks = dt.maskedText();
  // (a style's lengths as they are drawn: under CSS zoom or a scale the computed ones are smaller than the boxes)
  const sizes = dt.sizes(), getComputedStyle = sizes.style;
  const pathOf = dt.paths();
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const pageRect = (r: PageRect): WalkRect => ({ x: r2(r.x + scrollX), y: r2(r.y + scrollY), w: r2(r.width), h: r2(r.height) });
  const pxOrNull = (v: string): number | null => {
    const t = v.trim();
    if (t === "normal" || t === "") return 0;
    if (!/^-?[\d.]+px$/.test(t)) return null;
    return r2(parseFloat(t));
  };
  const skipped: Record<string, number> = {};
  const skip = (why: string): void => { skipped[why] = (skipped[why] || 0) + 1; };
  let count = 0;
  const NO_BOX = /^(script|style|template|head|meta|link|title|noscript|base)$/;
  const REPLACED = /^(img|svg|video|canvas|iframe|embed|object|input|select|textarea|button|picture|audio|math|meter|progress)$/;
  const TEXT_FIELD = /^(text|search|email|url|tel|number|password)$/;

  // an element that flows as text: display inline, not replaced, and only inline content below it
  // an element whose shown content is not its child nodes: a host of an open shadow root, a <slot> something is assigned to
  const assignedOf = (e: PageElement): PageNode[] => (e.tagName.toLowerCase() === "slot" && e.assignedNodes ? e.assignedNodes() : []);
  const flatElsewhere = (e: PageElement): boolean => !!e.shadowRoot || assignedOf(e).length > 0;
  // every element of the page, in its open shadow roots too
  const everything = (root: { querySelectorAll(selector: string): ArrayLike<PageElement> }): PageElement[] =>
    Array.from(root.querySelectorAll("*")).flatMap((e) => (e.shadowRoot ? [e, ...everything(e.shadowRoot)] : [e]));
  /** The element whose box holds `e`'s (display: contents has none). */
  const boxAround = (e: PageElement): PageElement | null => {
    let up = dt.parent(e);
    while (up && getComputedStyle(up).getPropertyValue("display").trim() === "contents") up = dt.parent(up);
    return up;
  };
  /** The page's floats (an item of a flex or grid box is none, whatever its style says). They are out of the flow: the words
   *  around one go on past it. */
  const floats = new Set<PageElement>(everything(document).filter((f) => {
    const s = getComputedStyle(f), v = s.getPropertyValue("float").trim();
    if (v === "" || v === "none" || s.getPropertyValue("display").trim() === "none") return false;
    const up = boxAround(f);
    return !up || !/(flex|grid)$/.test(getComputedStyle(up).getPropertyValue("display").trim());
  }));
  /** An element's child nodes in the flow: all but its floats. */
  const inner = (n: PageNode): PageNode[] => {
    const all = Array.from(n.childNodes);
    return floats.size ? all.filter((c) => c.nodeType !== 1 || !floats.has(c as PageElement)) : all;
  };
  /** The floats inside an inline element. */
  const floatsIn = (e: PageElement): PageElement[] => (floats.size ? Array.from(e.children).flatMap((c) => (floats.has(c) ? [c] : floatsIn(c))) : []);
  const inlineMemo = new Map<PageElement, boolean>();
  const isInline = (e: PageElement): boolean => {
    const known = inlineMemo.get(e);
    if (known !== undefined) return known;
    const tag = e.tagName.toLowerCase();
    let ok = tag === "br" || tag === "wbr";
    // an element the map names is never folded into a text (nor is one holding it): it is visited, and lands as an instance
    if (!ok && !REPLACED.test(tag) && !NO_BOX.test(tag) && !mapped(e) && !flatElsewhere(e)) {
      const d = getComputedStyle(e).getPropertyValue("display").trim();
      ok = (d === "inline" || d === "contents") && Array.from(e.children).every((c) => isInline(c));
    }
    inlineMemo.set(e, ok);
    return ok;
  };
  /** …or it would be, were it not for a float inside it (a linked picture): its words are in the text around it. */
  const flows = (e: PageElement): boolean => {
    if (isInline(e)) return true;
    if (!floats.size || floats.has(e) || !e.children.length || REPLACED.test(e.tagName.toLowerCase()) || mapped(e) || flatElsewhere(e)) return false;
    const s = getComputedStyle(e), d = s.getPropertyValue("display").trim();
    if (d !== "contents" && (d !== "inline" || !transparent(s.getPropertyValue("background-color").trim()) || s.getPropertyValue("background-image").trim() !== "none" || s.getPropertyValue("border-top-style").trim() !== "none" || s.getPropertyValue("position").trim() !== "static")) return false;
    return Array.from(e.children).every((c) => floats.has(c) || flows(c));
  };
  const linesOf = (rects: ArrayLike<PageRect>): number => {
    const tops: number[] = [];
    for (const r of Array.from(rects)) {
      if (!(r.width > 0 && r.height > 0)) continue;
      if (!tops.some((t) => Math.abs(t - r.top) < Math.max(2, r.height / 2))) tops.push(r.top);
    }
    return Math.max(1, tops.length);
  };
  /** a place in the text: before the character at `offset` of a text node */
  type Place = { node: PageNode; offset: number };
  const fades = (s: PageStyle): boolean => s.getPropertyValue("display").trim() === "none" || parseFloat(s.getPropertyValue("opacity")) === 0;
  // Where the text of `nodes` (from `from` on) starts: at its first drawn character, or at the spaces that show before it on
  // its line (not with `bare`). Its characters and its box both start there. null: it draws none.
  const startOf = (nodes: readonly PageNode[], style: PageStyle, from: Place | null, bare = false): Place | null => {
    let on = !from, start: Place | null = null;
    // true: the first character is found
    const read = (n: PageNode, shown: boolean, s: PageStyle): boolean => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "";
        let i = 0;
        if (!on) {
          if (!from || n !== from.node) return false;
          on = true;
          i = from.offset;
        }
        if (!shown) { if (v.slice(i).trim()) start = null; return false; }
        const { breaks, spaces } = dt.whiteSpace(s);
        for (; i < v.length; i++) {
          const c = v[i] || "", ink = c.trim() !== "";
          if (ink || (spaces && !bare && SPACE.test(c))) start = start || { node: n, offset: i };
          else if (breaks && c === "\n") start = null;
          if (ink) return true;
        }
        return false;
      }
      if (n.nodeType !== 1) return false;
      const e = n as PageElement, own = getComputedStyle(e);
      if (e.tagName.toLowerCase() === "br") { start = null; return false; }
      if (own.getPropertyValue("display").trim() === "none") return false;
      const shows = shown && !fades(own);
      return inner(e).some((c) => read(c, shows && (c.nodeType !== 3 || visible(own)), own));
    };
    return nodes.some((n) => read(n, n.nodeType !== 3 || visible(style), style)) ? start : null;
  };
  // a space or tab the page draws where white space is kept
  const SPACE = /[ \t\u00a0]/;
  // The empty lines between the drawn characters of a range that starts and ends in the text of `nodes`: a line break (a
  // <br>, a newline that shows) right after another. A line of spaces that show (a no-break space, a space in preformatted
  // text) is not empty, one of zero-width characters is. `last`: the place of the last letter.
  const emptyLines = (nodes: readonly PageNode[], style: PageStyle, range: PageRange): { empty: number; last: { node: PageNode; offset: number } | null } => {
    // `ended`: the last thing read was a line break; `open`: empty lines since the last character
    let on = false, done = false, ended = false, open = 0, empty = 0, last: { node: PageNode; offset: number } | null = null;
    const ink = (): void => { empty += open; open = 0; ended = false; };
    const lineBreak = (): void => { if (ended) open++; ended = true; };
    const walk = (n: PageNode, s: PageStyle): void => {
      if (done) return;
      if (n.nodeType === 3) {
        const starts = n === range.startContainer, ends = n === range.endContainer, v = n.nodeValue || "";
        if (starts) on = true;
        if (on) {
          const { breaks, spaces } = dt.whiteSpace(s);
          const from = starts ? range.startOffset : 0, to = ends ? range.endOffset : v.length;
          for (let i = to - 1; i >= from; i--) if (/[^\s\p{Default_Ignorable_Code_Point}]/u.test(v[i] || "")) { last = { node: n, offset: i }; break; }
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
      const e = n as PageElement, own = getComputedStyle(e);
      if (own.getPropertyValue("display").trim() === "none") return;
      if (e.tagName.toLowerCase() === "br") { if (on) lineBreak(); return; }
      for (const c of inner(e)) walk(c, own);
    };
    for (const n of nodes) walk(n, style);
    return { empty, last };
  };
  // The lines of a range over the text of `nodes`. An empty line has no width, so linesOf does not see it: it is added, but
  // only while the lines still fit between the first letter's line and the last one's. linesOf can have counted it already
  // (an icon font's ::before or a line-clamp's ellipsis on it), be one too many (smaller text or a padded element in a line),
  // or count lines side by side in columns once. Vertical text has its lines side by side too: its count stays linesOf's.
  const linesIn = (nodes: readonly PageNode[], style: PageStyle, range: PageRange, hyphened: boolean): number => {
    const lines = linesOf(rectsOf(nodes, range, hyphened));
    if (/^(vertical|sideways)/.test(style.getPropertyValue("writing-mode").trim())) return lines;
    const { empty, last } = emptyLines(nodes, style, range);
    if (!empty || !last) return lines;
    const letter = document.createRange();
    const at = (node: PageNode, offset: number): PageRect | undefined => {
      letter.setStart(node, offset);
      letter.setEnd(node, offset + 1);
      return letter.getClientRects()[0];
    };
    const a = at(range.startContainer, range.startOffset), z = at(last.node, last.offset);
    if (!a || !z) return lines;
    const pitch = parseFloat(style.getPropertyValue("line-height")) || z.height;
    return lines + Math.min(empty, Math.max(0, Math.round((z.top - a.top) / pitch) + 1 - lines));
  };
  // The boxes of a range over the text of `nodes`: without those of a float in between, which is not in the text.
  // `hyphened`: it starts after a hyphen the page put in, which has a box in it too, on the line above: not that one either.
  const rectsOf = (nodes: readonly PageNode[], range: PageRange, hyphened = false): PageRect[] => {
    if (hyphened) {
      const letter = document.createRange();
      letter.setStart(range.startContainer, range.startOffset);
      letter.setEnd(range.startContainer, range.startOffset + 1);
      const own = Array.from(letter.getClientRects()).pop();
      return rectsOf(nodes, range).filter((r) => !own || r.bottom > (own.top + own.bottom) / 2);
    }
    const all = Array.from(range.getClientRects());
    if (!nodes.some((n, i) => (n.nodeType === 1 && floatsIn(n as PageElement).length > 0) || (i > 0 && floats.has(n.previousSibling as PageElement)))) return all;
    const part = document.createRange(), out: PageRect[] = [];
    let on = false, done = false;
    const read = (n: PageNode): void => {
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
  // the place after the last character drawn in `nodes`, before `at` when given (null: none is)
  const endOf = (nodes: readonly PageNode[], style: PageStyle, at: Place | null): Place | null => {
    let end: Place | null = null;
    // true: `at` is reached
    const read = (n: PageNode, shown: boolean): boolean => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", length = (at && n === at.node ? v.slice(0, at.offset) : v).trimEnd().length;
        if (shown && length) end = { node: n, offset: length };
        return at !== null && n === at.node;
      }
      if (n.nodeType !== 1) return false;
      const s = getComputedStyle(n as PageElement);
      if (s.getPropertyValue("display").trim() === "none") return false;
      const own = shown && !fades(s);
      return inner(n).some((c) => read(c, own && (c.nodeType !== 3 || visible(s))));
    };
    nodes.some((n) => read(n, n.nodeType !== 3 || visible(style)));
    return end;
  };
  // A Range over the text of `nodes` (siblings, `style` their parent's) from `start` (startOf) to its last character before
  // `to`: its box and its lines, the empty ones between them too. The white space after that character is not in it: a line
  // break and the spaces that start the next line have a box at that line's start.
  const rangeBox = (nodes: readonly PageNode[], style: PageStyle, start: Place | null, to: Place | null = null, hyphened = false): { rect: WalkRect; lines: number } | null => {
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
  // Whether the page wrapped a line of `nodes` itself. Between two line breaks (a <br>, a newline that shows) a text only
  // moves on: a character on another height that starts back over the one before it, or wholly above it (the next column),
  // begins a line the page made. A space that shows is a character too (a word can wrap right after its line's indentation),
  // but only from `start` to the last letter: those outside are not in the text. Read from the characters, not from a line
  // count: a bigger inline font or a tight line height makes that one or two off. Right-to-left text moves both ways: there any other height begins one. What it does not read
  // (a slot, a text too long to read character by character) counts as wrapped, but for a long text the page never wraps
  // (white-space pre, nowrap, all through it): that is said without reading it.
  const softWraps = (nodes: readonly PageNode[], style: PageStyle, start: Place | null): boolean => {
    const all = nodes.map((n) => n.textContent || "").join("");
    if (all.length > 2000) {
      const canWrap = (s: PageStyle): boolean => !/^pre$|nowrap/.test(s.getPropertyValue("white-space").trim());
      const inside = nodes.flatMap((n) => (n.nodeType === 1 ? [n as PageElement, ...Array.from((n as PageElement).querySelectorAll("*"))] : []));
      return canWrap(style) || inside.some((e) => e.tagName.toLowerCase() === "slot" || canWrap(getComputedStyle(e)));
    }
    const bidi = style.getPropertyValue("direction").trim() === "rtl" || /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(all);
    const range = document.createRange();
    const end = endOf(nodes, style, null);
    let last: PageRect | null = null, seen = false, inText = !start;
    const wraps = (n: PageNode, s: PageStyle): boolean => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", { breaks, spaces } = dt.whiteSpace(s);
        for (let i = 0; i < v.length; i++) {
          if (breaks && v[i] === "\n") last = null;
          if (start && n === start.node && i >= start.offset) inText = true;
          if (end && n === end.node && i >= end.offset) inText = false;
          if (!(v[i] || "").trim() && !(inText && spaces && SPACE.test(v[i] || ""))) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const r: PageRect | undefined = range.getClientRects()[0];
          if (!r || !(r.width > 0)) continue;
          seen = true;
          const p = last;
          last = r;
          if (!p || (Math.abs(r.top - p.top) <= 0.5 && Math.abs(r.bottom - p.bottom) <= 0.5)) continue;
          if (bidi || r.bottom <= p.top || p.right - r.left > Math.min(r.width, p.width) / 2) return true;
        }
        return false;
      }
      if (n.nodeType !== 1) return false;
      const e = n as PageElement, tag = e.tagName.toLowerCase(), own = getComputedStyle(e);
      if (own.getPropertyValue("display").trim() === "none") return false;
      if (tag === "br") { last = null; return false; }
      if (tag === "slot") return true;
      return inner(e).some((c) => wraps(c, own));
    };
    return nodes.some((n) => wraps(n, style)) || !seen;
  };
  const collapse = (s: string): string => s.replace(/\s+/g, " ");
  /** its own characters show: not hidden, nor in a see-through colour */
  const visible = (s: PageStyle): boolean => { const of = sizes.owner(s); return of === null || dt.inks(of, s); };
  // Text as the page DRAWS it, from `start` up to `to`: no space is added at an inline element's edges
  // (<span>$</span><span>100</span> reads "$100"); an inline element at display none or opacity 0 draws nothing inside it;
  // visibility hidden hides its own characters, but a descendant that says visibility: visible shows (`shown`: nothing
  // around the node hides it). A <br>, and a newline that breaks the line, is "\n"; the spaces of preformatted text
  // stay, the others collapse (the runtime's markSpaces and showSpaces).
  // `measured`: a tab is as many spaces as fit in it on the page. Its stops are counted from the edge of the block, which is not
  // where the text starts beside an icon or a float.
  const drawnText = (nodes: readonly PageNode[], style: PageStyle, start: Place, to: Place | null, measured = false): string => {
    let on = false, done = false;
    const range = measured ? document.createRange() : null;
    const tabs = (n: PageNode, from: number, end: number, s: PageStyle): string => {
      const v = (n.nodeValue || "").slice(from, end), ctx = range && v.includes("\t") && dt.whiteSpace(s).spaces ? document.createElement("canvas").getContext("2d") : null;
      if (!range || !ctx) return dt.markSpaces(v, s);
      ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => s.getPropertyValue(p)).join(" ");
      const space = ctx.measureText(" ").width + px(s, "letter-spacing") + px(s, "word-spacing");
      return dt.markSpaces(v.replace(/\t/g, (_tab, at: number) => {
        range.setStart(n, from + at);
        range.setEnd(n, from + at + 1);
        const r = range.getClientRects()[0];
        return r && space > 0 ? " ".repeat(Math.max(1, Math.round(r.width / space))) : "\t";
      }), s);
    };
    const chars = (n: PageNode, shown: boolean, s: PageStyle): string => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", from = n === start.node ? start.offset : 0;
        if (n === start.node) on = true;
        const live = on && !done;
        if (to && n === to.node) done = true;
        return live && shown ? tabs(n, from, to && n === to.node ? to.offset : v.length, s) : "";
      }
      if (n.nodeType !== 1) return "";
      const el = n as PageElement, own = getComputedStyle(el);
      const shows = shown && !fades(own);
      if (el.tagName.toLowerCase() === "br") return shows && visible(own) && on && !done ? "\uFDD0" : "";
      return inner(el).map((c) => chars(c, shows && (c.nodeType !== 3 || visible(own)), own)).join("");
    };
    return dt.showSpaces(collapse(nodes.map((n) => chars(n, n.nodeType !== 3 || visible(style), style)).join("")), style);
  };
  // whether an element's inline content holds something it does not draw (then its text is drawnText, not shownText)
  const hidesSome = (e: PageElement): boolean => Array.from(e.querySelectorAll("*")).some((c) => {
    const s = getComputedStyle(c);
    return s.getPropertyValue("display").trim() === "none" || parseFloat(s.getPropertyValue("opacity")) === 0 || !visible(s);
  });
  const transparent = (c: string): boolean => c === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(c) || /\/\s*0(?:\.0+)?%?\s*\)$/.test(c);
  // a box-shadow that draws something: an entry whose colour is not transparent (Tailwind computes unused ones as
  // `rgba(0, 0, 0, 0) 0px 0px 0px 0px`); whether it is a ring the measurement says (strokeFrom "box-shadow")
  const drawsShadow = (v: string): boolean => {
    const t = v.trim();
    if (!t || t === "none") return false;
    return listOf(t).some((p) => !/rgba\([^)]*,\s*0(?:\.0+)?\s*\)/.test(p) && !/transparent/.test(p));
  };
  const pseudoContent = (e: PageElement, which: string): boolean => {
    const c = getComputedStyle(e, which).getPropertyValue("content").trim();
    return c !== "" && c !== "none" && c !== "normal";
  };
  // the entries of a comma list, a comma inside brackets or quotes (a data: URL, a gradient) not splitting it
  const listOf = (v: string): string[] => {
    const parts: string[] = [];
    let depth = 0, quote = "", cur = "";
    for (const ch of v) {
      if (quote) { if (ch === quote) quote = ""; } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "," && depth === 0 && !quote) { parts.push(cur.trim()); cur = ""; } else cur += ch;
    }
    parts.push(cur.trim());
    return parts;
  };
  // each url() layer with the size and repeat of its own place in the list (a shorter list repeats), gradients counted
  const backgroundsOf = (image: string, size: string, repeat: string): WalkBackground[] => {
    const sizes = listOf(size), repeats = listOf(repeat);
    return listOf(image).flatMap((layer, i) => {
      const m = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)$/.exec(layer);
      const url = m ? m[1] || m[2] || m[3] || "" : "";
      return url ? [{ url, size: sizes[i % sizes.length] || "auto", repeat: repeats[i % repeats.length] || "repeat" }] : [];
    });
  };
  const tracks = (v: string): number[] => {
    const t = v.replace(/\[[^\]]*\]/g, " ").trim();
    if (!t || t === "none") return [];
    return t.split(/\s+/).map((x) => (/^-?[\d.]+px$/.test(x) ? r2(parseFloat(x)) : NaN)).filter((n) => Number.isFinite(n));
  };
  // The characters of `text` (what drawnText or shownText made of `nodes`, `style` their parent's, from `start` up to `to`)
  // (`owner`) by the style they are drawn in, or {} when all are in the parent's. The text is only divided, never changed: its
  // characters are found again in the text nodes in order, the white space between them (which can be collapsed, or a tab's
  // several spaces) from the first of the page's. `mixed`: something of a style is not in `styles` — a text moved off its
  // line's baseline or place, a line over it, a gradient in its letters, a line under blanks alone, or (no `styles` then)
  // characters that are not found.
  // `space`: the room between two characters that is neither's (WalkSpace). A first letter and a first line are drawn as their
  // rules say (::first-letter, ::first-line): fonts of their own. An element without a box (display: contents) is drawn in the
  // one around it, whose text this is then: its style is one of the parts.
  const stylesOf = (owner: PageElement, nodes: readonly PageNode[], written: PageStyle, start: Place | null, to: Place | null, text: string, given: Lead = {}): { styles?: WalkStyles; mixed?: true; space?: WalkSpace } => {
    const host = written.getPropertyValue("display").trim() === "contents" ? boxAround(owner) : null, style = host ? getComputedStyle(host) : written;
    takingAll();
    const first = start ?? startOf(nodes, written, null), bare = first && startOf(nodes, written, first, true), at = (p: Place | undefined): boolean => p !== undefined && bare !== null && p.offset === bare.offset;
    const headed = bare ? heads.get(bare.node) : undefined, head = at(headed?.from) ? headed : undefined;
    const ruled = bare ? firstLines.get(bare.node) : undefined, rules = at(ruled?.from) ? ruled?.rules ?? [] : [];
    const lineTo = rules.length ? secondLine(nodes, written, bare) : null;
    const words = px(written, "word-spacing"), spaced = words ? { space: { words } } : {};
    if (!host && !head && !rules.length && !(given.lead && !given.by) && !nodes.some((n) => n.nodeType === 1 && !/^w?br$/i.test((n as PageElement).tagName))) return spaced;
    const get = (s: PageStyle, p: string): string => s.getPropertyValue(p).trim();
    const height = (s: PageStyle): number | null => pxOrNull(get(s, "line-height") === "normal" ? "" : get(s, "line-height")) || null;
    const strut = height(style), size = parseFloat(get(style, "font-size"));
    const lines = (s: PageStyle, around: string[]): string[] => ["underline", "line-through"].filter((l) => around.includes(l) || get(s, "text-decoration-line").split(" ").includes(l));
    const none = lines(style, []);
    const fontOf = (s: PageStyle, deco: string[], seen = 1): WalkFont => {
      const own = height(s);
      return {
        paths: [], face: ["font-family", "font-weight", "font-style"].some((p) => get(s, p) !== get(style, p)),
        family: get(s, "font-family"), size: parseFloat(get(s, "font-size")), weight: parseFloat(get(s, "font-weight")), style: get(s, "font-style"),
        lineHeight: strut === null ? null : Math.max(strut, own || 0), letterSpacing: parseFloat(get(s, "letter-spacing")) || 0,
        ...(px(s, "word-spacing") ? { wordSpacing: px(s, "word-spacing") } : {}), color: get(s, "color"), transform: get(s, "text-transform"), decoration: deco.join(" "), ...(seen < 1 ? { opacity: r2(seen) } : {}),
      };
    };
    /** the fonts the page draws a letter in by a rule */
    const ruledFonts = new Set<WalkFont>(), shownIn = new Set<WalkFont>();
    /** the place of a font among `fonts` (-1: the text's own) */
    const placeOf = (f: WalkFont, rule = false): number => {
      const key = JSON.stringify(f), own = known.get(key);
      if (own === -1) return own;
      const had = known.get(rule ? "rule" + key : key);
      if (had !== undefined) return had;
      if (rule) { f.rule = true; ruledFonts.add(f); }
      fonts.push(f);
      known.set(rule ? "rule" + key : key, fonts.length - 1);
      return fonts.length - 1;
    };
    /** a style as the first line draws it: what the ::first-line rules around it change, where it has that from them */
    const onLine = (s: PageStyle): PageStyle => ({ getPropertyValue: (p) => rules.reduce((v, r) => { const own = r.own.getPropertyValue(p), line = r.line.getPropertyValue(p); return line !== own && s.getPropertyValue(p) === own && p !== "text-decoration-line" ? line : v; }, s.getPropertyValue(p)) });
    const underLine = rules.flatMap((r) => lines(r.line, []));
    const fonts: WalkFont[] = [], ownPaths: string[] = [], known = new Map<string, number>([[JSON.stringify(fontOf(style, none)), -1]]);
    // the page's characters, and which text node, element and font each stretch of them is of
    let all = "", on = !start, done = false, lost = false;
    // `moved`: off the line's baseline or its place; `odd`: drawn in a way no font says
    interface Drawn { font: number; seen: number; e: PageElement; s: PageStyle; deco: string[]; moved: boolean; odd: boolean; after?: boolean }
    /** words that do not show were read since the last that do */
    let unseen = false;
    const stretches: Array<Drawn & { end: number; node: PageNode | null; from: number }> = [];
    const offset = (s: PageStyle, sameSize: boolean): boolean => {
      const v = get(s, "vertical-align"), shift = (p: string): boolean => Math.abs(parseFloat(get(s, p)) || 0) > 0;
      return /^(sub|super|middle)$/.test(v) || (/^(text-)?(top|bottom)$/.test(v) && !sameSize) || (/^-?[\d.]/.test(v) && parseFloat(v) !== 0) ||
        (get(s, "position") === "relative" && ["top", "right", "bottom", "left"].some(shift));
    };
    const read = (n: PageNode, d: Drawn, shown: boolean): void => {
      if (done) return;
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", from = start && n === start.node ? start.offset : 0;
        if (start && n === start.node) on = true;
        if (!on) return;
        if (to && n === to.node) done = true;
        const end = to && n === to.node ? to.offset : v.length;
        if (lineTo && n === lineTo.node && lineTo.offset <= from) inLine = false;
        if (!shown) { if (lineTo && n === lineTo.node) inLine = false; if (v.slice(from, end).trim()) unseen = true; return; }
        // (cut where the first letter and the first line end)
        const isHead = head !== undefined && n === head.from.node, cuts = [isHead ? head.to.offset : end, inLine && lineTo && n === lineTo.node ? lineTo.offset : end, end].filter((c) => c > from && c <= end).sort((a, b) => a - b);
        let begin = from;
        for (const c of new Set(cuts)) {
          const letter = isHead && begin < head.to.offset && c <= head.to.offset;
          if (lineTo && n === lineTo.node && begin >= lineTo.offset) inLine = false;
          const drawn = letter ? getComputedStyle(head.rule, "::first-letter") : d.s, onFirst = inLine && rules.length > 0;
          const font = letter || onFirst ? placeOf(fontOf(onFirst ? onLine(drawn) : drawn, ["underline", "line-through"].filter((l) => d.deco.includes(l) || (letter && lines(drawn, []).includes(l)) || (onFirst && underLine.includes(l))), d.seen), true) : d.font;
          all += v.slice(begin, c);
          stretches.push({ ...d, font, end: all.length, node: n, from: begin, ...(unseen ? { after: true } : {}) });
          if (v.slice(begin, c).trim()) unseen = false;
          begin = c;
        }
        if (v.trim() && (d.moved || d.odd)) lost = true;
        return;
      }
      if (n.nodeType !== 1) return;
      const c = n as PageElement, own = getComputedStyle(c);
      if (c.tagName.toLowerCase() === "br") {
        if (on) { all += "\n"; stretches.push({ ...d, end: all.length, node: null, from: 0 }); }
        return;
      }
      const seen = d.seen * (parseFloat(get(own, "opacity")) || 1), under = lines(own, d.deco), f = fontOf(own, under, seen), at = placeOf(f);
      const shows = shown && !fades(own);
      const now: Drawn = {
        font: at, seen, e: c, s: own, deco: under, moved: d.moved || offset(own, f.size === parseFloat(get(getComputedStyle(d.e), "font-size")) && own.getPropertyValue("line-height") === getComputedStyle(d.e).getPropertyValue("line-height")),
        odd: d.odd || /override/.test(get(own, "unicode-bidi")) || /overline/.test(get(own, "text-decoration-line")) || /text/.test(get(own, "background-clip") + get(own, "-webkit-background-clip")),
      };
      for (const k of inner(c)) read(k, now, shows && (k.nodeType !== 3 || visible(own)));
    };
    let inLine = rules.length > 0;
    for (const n of nodes) read(n, { font: host ? placeOf(fontOf(written, lines(written, none))) : -1, seen: 1, e: owner, s: written, deco: host ? lines(written, none) : none, moved: false, odd: false }, n.nodeType !== 3 || visible(written));

    const parts: Array<{ text: string; font: number }> = [];
    const blank = (c: string | undefined): boolean => c !== undefined && c.trim() === "";
    let j = 0, k = 0, font = -1, seen: (typeof stretches)[number] | null = null;
    // which of the page's characters each of the text's is (-1: none, a space put in)
    const spots: number[] = [];
    // the font of the page's next character
    const next = (): number => {
      while ((stretches[k] || { end: Infinity }).end <= j) k++;
      const st = stretches[k], f = st && fonts[st.font], paths = f ? f.paths : ownPaths;
      if (st && st.node && st !== seen && !blank(all[j])) {
        seen = st;
        if (f) shownIn.add(f);
        if (!(f && ruledFonts.has(f)) && paths.length < 8) { const p = pathOf(st.e); if (!paths.includes(p)) paths.push(p); }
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
        if (all[b] === "\n") { j = b; font = next(); }
      } else if (blank(all[j])) { spots[i] = j; font = next(); }
      const last = parts[parts.length - 1];
      if (last && last.font === font) last.text += c; else parts.push({ text: c, font });
    }
    if (all.slice(j).trim()) return { mixed: true, ...spaced };

    const highs = highsOf(stretches, fonts, spots, all, text, strut, size), room = gapsIn(owner, written, stretches, spots, text, given, (f) => { const own = fonts[f]; return own ? { letters: own.letterSpacing, words: own.wordSpacing ?? 0, lined: own.decoration !== "" } : { letters: px(written, "letter-spacing"), words, lined: none.length > 0 }; });
    const between = words || highs.length || Object.keys(room).length ? { space: { ...(words ? { words } : {}), ...room, ...(highs.length ? { highs } : {}) } } : {};
    // a font that draws only white space is the element's own: nothing of it shows but a line under it
    const drawn = (f: number): boolean => { const own = fonts[f]; return own !== undefined && shownIn.has(own); };
    lost = lost || parts.some((p) => p.font >= 0 && !drawn(p.font) && (fonts[p.font] || { decoration: "" }).decoration !== none.join(" "));
    const used = fonts.filter((f) => shownIn.has(f));
    const mixed = lost ? { mixed: true as const } : {};
    if (!used.length) return { ...mixed, ...between };
    const out: WalkStyles = { parts: [], fonts: used, own: ownPaths };
    for (const p of parts) {
      const f = fonts[p.font], own = f && drawn(p.font) ? { font: used.indexOf(f) } : {}, last = out.parts[out.parts.length - 1];
      if (last && last.font === own.font) last.text += p.text; else out.parts.push({ text: p.text, ...own });
    }
    // (words in another font of the same size can make lines higher too)
    if (highs.length || used.some((f) => f.size !== size || f.lineHeight !== strut)) {
      // Figma sets every part on its line's baseline, each as high as its line height, its characters in the middle: the
      // lines' box holds them all. A part moved off its line counts where it would stand on it (a font's baseline is about
      // four fifths down its characters' box).
      const range = document.createRange();
      const boxes: Array<{ r: PageRect; lh: number | null; moved: boolean }> = [];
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
      const still = boxes.filter((b) => !b.moved), baseline = (r: PageRect): number => r.top + 0.8 * r.height;
      let top = Infinity, bottom = -Infinity;
      for (const { r, lh, moved } of boxes) {
        // its line: the nearest one it reaches into (a big word's box can reach into the line above too)
        const on = moved ? still.filter((b) => b.r.top < r.bottom && b.r.bottom > r.top).sort((a, b) => Math.abs(baseline(a.r) - baseline(r)) - Math.abs(baseline(b.r) - baseline(r)))[0] : undefined;
        if (moved && !on && still.length) continue;
        const start = on ? baseline(on.r) - 0.8 * r.height : r.top, more = lh === null ? 0 : (lh - r.height) / 2;
        top = Math.min(top, start - more);
        bottom = Math.max(bottom, start + r.height + more);
      }
      if (bottom > top) out.box = { y: r2(top + scrollY), h: r2(bottom - top) };
    }
    return { styles: out, ...mixed, ...between };
  };
  /** WalkSpace.highs. The page adds up what is over and under each line's words, whose middles are not at one height when their fonts are not one; Figma puts each
   *  line's words as far below the last one's as the highest line height on it says (measured live). So what follows, and the boxes behind the words, would be ever
   *  further off: a space of such a line (or a letter, where it has none) gets the page's height, and no other word moves. Only in a text with a line more
   *  than a px and a half off without. (What a bigger letter needs is the page's own height in Figma too.) */
  const highsOf = (stretches: ReadonlyArray<{ end: number; node: PageNode | null; from: number; font: number; moved: boolean }>, fonts: readonly WalkFont[], spots: ReadonlyArray<number>, all: string, text: string, strut: number | null, size: number): Array<[number, number]> => {
    if (strut === null || !fonts.some((f) => f.lineHeight !== null)) return [];
    /** `own`: the middle of the text's own letters on it; `others`: of each other font's */
    interface Line { mid: number; own?: number; others: Map<number, number>; high: number; big: boolean; needs?: number }
    const range = document.createRange(), lines: Line[] = [], lineOf = (mid: number): Line | undefined => lines.slice(-3).reverse().find((l) => Math.abs(mid - l.mid) < strut / 2);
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
        let on = lineOf(mid);
        if (!on) lines.push(on = { mid, others: new Map(), high: strut, big: false });
        on.high = Math.max(on.high, f?.lineHeight ?? 0);
        if (f && f.size > size) on.big = true;
        if (!f) on.own ??= mid; else if (!on.others.has(st.font)) on.others.set(st.font, mid);
      }
    }
    // (a line of other fonts only is where the text's own letters would stand, as on a line with both)
    const beside = new Map<number, number>();
    for (const l of lines) if (l.own !== undefined) for (const [f, mid] of l.others) if (!beside.has(f)) beside.set(f, l.own - mid);
    let from: number | null = null, big = false, plain = 0, down = 0, most = 0;
    for (const l of lines) {
      const at = l.own ?? [...l.others].flatMap(([f, mid]) => { const by = beside.get(f); return by === undefined ? [] : [mid + by]; })[0];
      plain += l.high;
      down += l.high;
      big ||= l.big;
      if (at === undefined) continue;
      // (nor a line that turns up elsewhere, in the next column)
      if (from === null || big || Math.abs(at - from - down) > strut) { from = at; plain = down = 0; big = l.big; continue; }
      most = Math.max(most, Math.abs(at - from - plain));
      const by = at - from - down;
      if (by >= 0.75) { l.needs = r2(l.high + by); down += by; }
    }
    if (most <= 1.5 || !lines.some((l) => l.needs !== undefined)) return [];
    // which character of each stands for it: a space between two words, else the last letter
    const on = new Map<Line, number>();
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
      if (l?.needs === undefined || (had !== undefined && !(text[had] ?? "").trim())) continue;
      on.set(l, i);
    }
    return [...on].flatMap(([l, i]): Array<[number, number]> => (l.needs === undefined ? [] : [[i, l.needs]]));
  };
  /** How wide the sides of an inline element are, on one side of its words. */
  const sidesOf = (s: PageStyle, side: "left" | "right"): number => px(s, "margin-" + side) + px(s, "padding-" + side) + px(s, `border-${side}-width`);
  /** What is known of where a text's first line starts: `lead` px of its own before its first letter (indentOf), `by` of them and its
   *  text-indent said as its first paragraph's indent; absent: read here. */
  interface Lead { lead?: number | undefined; by?: number | undefined }
  /** The room between two characters of a text that is neither's: what the page has there and a text in Figma has not. Read
   *  where the element, or its first letter, changes. Figma draws the spacing of a character at its right, whichever way it is
   *  read, and none after a paragraph's last. So what is before the first letter of a line the page wraps, or after the last of a
   *  paragraph where that moves the line, needs a character that does not show (`joins`); what is before a paragraph's first
   *  letter is its indent (`indents`, `from`: where lines start at the left). A text of one line stands where the page has it (`ends`). */
  const gapsIn = (owner: PageElement, style: PageStyle, stretches: ReadonlyArray<{ end: number; node: PageNode | null; from: number; e: PageElement; font: number; after?: boolean }>, spots: ReadonlyArray<number>, text: string, given: Lead, spacing: (font: number) => { letters: number; words: number; lined: boolean }): Omit<WalkSpace, "words" | "indent"> => {
    const gaps = new Map<number, number>(), joins = new Map<number, number>(), range = document.createRange(), indents: Array<[number, number]> = [];
    let lost = false, k = 0, lines: number | undefined, min = Infinity, max = -Infinity, wide = false, ends: WalkSpace["ends"];
    const put = (i: number, by: number): void => { gaps.set(i, r2((gaps.get(i) ?? 0) + by)); };
    const join = (i: number, by: number): void => { joins.set(i, r2((joins.get(i) ?? 0) + by)); };
    const stretchAt = (j: number): number => { while (k > 0 && (stretches[k - 1]?.end ?? 0) > j) k--; while ((stretches[k]?.end ?? Infinity) <= j) k++; return k; };
    /** the box of the page's character `j`, or of the first after it, before `end`, that has one (white space collapses) */
    const boxAt = (j: number, end: number): PageRect | null => {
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
    const oneLine = (a: PageRect, b: PageRect): boolean => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 3;
    /** the sides of the inline elements `e` is in, up to one that `other` is in too */
    const between = (e: PageElement, other: PageElement, side: "left" | "right"): number => {
      let sum = 0;
      for (let at: PageElement | null = e; at && at !== owner && !dt.within(other, at); at = dt.parent(at)) sum += sidesOf(getComputedStyle(at), side);
      return r2(sum);
    };
    const { align } = sideOf(style), rtl = style.getPropertyValue("direction").trim() === "rtl", RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/, before = rtl ? "right" : "left", after = rtl ? "left" : "right";
    const cloned = (s: PageStyle): boolean => /clone/.test(s.getPropertyValue("box-decoration-break") + s.getPropertyValue("-webkit-box-decoration-break"));
    // words of both directions: the letter before another in the text need not stand beside it
    const mixed = rtl || RTL.test(text) || stretches.some((q) => q.e !== owner && getComputedStyle(q.e).getPropertyValue("direction").trim() === "rtl");
    const blank = (i: number): boolean => !(text[i] ?? "").trim(), whole = !text.includes("\n");
    /** the last character before `i` that is no white space */
    const inkBefore = (i: number): number => { let w = i - 1; while (w > 0 && blank(w)) w--; return w; };
    /** `by` px before the character `i`, which starts a line the page wraps: where lines start there the letters are after it, elsewhere it only keeps
     *  the word off the line above, as the space before it does with it */
    const opens = (i: number, by: number): void => {
      if (Math.abs(by) <= 0.1) return;
      if (align === (rtl ? "left" : "right")) { if (blank(i - 1)) put(i - 1, by); return; }
      if (rtl) { join(i, 0); put(i, by); } else join(i, by);
    };
    /** …and after the character `i`, which ends one. (Its spacing stands at its right: a word read from the right needs a character after it.) */
    const closes = (i: number, by: number): void => {
      if (Math.abs(by) <= 0.1) return;
      if (!rtl) put(i, by); else if (align !== "right") join(i + 1, by); else if (blank(i + 1)) put(i + 1, by);
    };
    if (mixed && stretches.some((q) => q.e !== owner || q.after)) {
      // what stands beside what on each line, from the letters' boxes
      const row: Array<{ i: number; r: PageRect }> = [];
      const flush = (): void => {
        row.sort((a, b) => a.r.left - b.r.left || a.r.right - b.r.right);
        for (const [n, z] of row.entries()) {
          const a = row[n - 1], gap = a ? r2(z.r.left - a.r.right) : 0;
          // (at a space, whichever side of it: that is not seen)
          if (!a || Math.abs(gap) <= 0.1) continue;
          // (nor is it under a line that is under the letters: as below)
          if (!blank(a.i) && !blank(z.i) && Math.abs(a.i - z.i) === 1 && spacing(stretches[stretchAt(spots[a.i] ?? 0)]?.font ?? -1).lined) join(Math.max(a.i, z.i), gap);
          else put(blank(a.i) || !blank(z.i) ? a.i : z.i, gap);
        }
        row.length = 0;
      };
      if (text.length > 4000) lost = true; else for (let i = 0; i < text.length; i++) {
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
      // (a space at the end of a line the page wraps has no box: then its last letter's says where the line is)
      const left = boxAt(a, z), right = boxAt(z, z + 1), tail = between(from.e, on.e, after);
      // (the end of an element at a line's end: no letter after it shows it, but it is part of the line that text-align places)
      if (!right) { closes(inkBefore(i), tail); continue; }
      const last = left ?? (i > 1 && (spots[i - 2] ?? -1) >= 0 ? boxAt(spots[i - 2] ?? 0, z) : null);
      if (last !== null && oneLine(last, right) && (mixed || right.left > last.left)) {
        const gap = left && !mixed ? r2(right.left - left.right) : 0;
        // (a line under the letters goes on under their spacing, and not under the room beside them: that is a space's then, or a character's that does not show)
        if (Math.abs(gap) > 0.1) { if (!spacing(from.font).lined) put(i - 1, gap); else if (blank(i) && !spacing(on.font).lined) put(i, gap); else join(i, gap); }
        continue;
      }
      // the line starts with it: no character stands before it
      const around = on.after && !rtl ? blockOf(owner) : null, room = around?.known && !takingAll().some((f) => f.right > around.left && f.left < around.right && f.top < right.bottom + scrollY && f.bottom > (last ?? right).top + scrollY) ? around : null, block = align === "left" ? room : null;
      if (on.after && !block) lost = true;
      const w = inkBefore(i), full = room && last ? room.right - scrollX - last.right - 1 : 0;
      // (words that do not show took up the end of the line before: the next one that does had no room there)
      if (full > 0.5) put(w, full); else if (left) closes(w, tail);
      opens(i, on.e !== owner && !dt.within(from.e, on.e) ? between(on.e, from.e, before) : block ? r2(right.left + scrollX - block.left) : 0);
    }
    /** The sides of the inline elements that start before the letter `r` of stretch `at` on its line, or end after it. */
    const sidesAt = (at: number, r: PageRect, start: boolean): number => {
      let sum = 0;
      for (let e: PageElement | null = stretches[at]?.e ?? null; e && e !== owner; e = dt.parent(e)) {
        const s = getComputedStyle(e), all = Array.from(e.getClientRects()).filter((q) => q.width > 0), q = cloned(s) ? all.find((o) => oneLine(o, r)) : all[start ? 0 : all.length - 1];
        if (q && oneLine(q, r)) sum += sidesOf(s, start ? before : after);
      }
      return r2(sum);
    };
    /** from where to where the characters `from` to `to` are drawn on the line of `on` */
    const reach = (from: number, to: number, on: PageRect): { left: number; right: number } => {
      let left = on.left, right = on.right;
      for (let at = stretchAt(spots[from] ?? 0), end = spots[to] ?? 0; at < stretches.length && (stretches[at - 1]?.end ?? 0) <= end; at++) {
        const st = stretches[at], begin = stretches[at - 1]?.end ?? 0;
        if (!st?.node) continue;
        range.setStart(st.node, st.from + Math.max(0, (spots[from] ?? 0) - begin));
        range.setEnd(st.node, st.from + Math.min(st.end - begin, end + 1 - begin));
        for (const q of Array.from(range.getClientRects())) if (q.width > 0 && oneLine(q, on)) { left = Math.min(left, q.left); right = Math.max(right, q.right); }
      }
      return { left, right };
    };
    // the paragraphs: what is before the first letter of each, and after its last
    for (let begin = 0, end = 0; begin <= text.length; begin = end + 1) {
      end = text.indexOf("\n", begin);
      if (end < 0) end = text.length;
      let f = begin, l = end - 1;
      const at = (i: number): PageRect | null => ((spots[i] ?? -1) >= 0 ? boxAt(spots[i] ?? 0, (spots[i] ?? 0) + 1) : null);
      while (f < end && !at(f)) f++;
      while (l > f && (blank(l) || !at(l))) l--;
      const a = f < end ? at(f) : null, z = a && at(l), on = stretchAt(spots[f] ?? 0), st = stretches[on];
      if (!a || !z || !st) continue;
      const block = st.after && begin > 0 ? blockOf(owner) : null, said = begin === 0 ? given.by ?? 0 : 0;
      const lead = begin === 0 && given.lead !== undefined ? given.lead : block?.known && align === "left" && !rtl ? r2(a.left + scrollX - block.left) : sidesAt(on, a, true);
      const tail = sidesAt(stretchAt(spots[l] ?? 0), z, false), one = oneLine(a, z), row = one ? reach(f, l, a) : a;
      if (begin === 0) lines = r2(a.left + scrollX - (said || lead));
      if (one) { const l = row.left - (rtl ? tail : lead), r = row.right + (rtl ? lead : tail); min = Math.min(min, l, r, ...(rtl ? [] : [row.left])); max = Math.max(max, l, r); if (Math.abs(lead) + Math.abs(tail) > 0.1) wide ||= min <= max; } else min = -Infinity;
      if (block && (align !== "left" || rtl)) lost = true;
      if (whole && one && (align !== "left" || rtl)) {
        const [left, right] = rtl ? [tail, lead] : [lead, tail];
        if (Math.abs(left) + Math.abs(right) > 0.1) ends = { l: r2(left), r: r2(right) };
        continue;
      }
      // (Figma reads a paragraph the way its first letters run, whatever the page says: its indent is at that side)
      const [left, right] = rtl ? [tail, lead] : [lead, tail], back = RTL.test((/[A-Za-z\u00c0-\u024f\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.exec(text.slice(begin, end)) ?? (rtl ? "\u05d0" : ""))[0] ?? "");
      const first = back ? right : left, final = back ? left : right, flush = back ? "left" : "right", to = back ? "right" : "left";
      // (the lines that are not placed from an end have none of the room there to show)
      if (!said && Math.abs(first) > 0.1 && align !== flush) { if (first > 0) indents.push([begin, first]); else if (back) { join(f, 0); put(f, first); } else join(f, first); }
      if (Math.abs(final) > 0.1 && align !== to) { if (back) join(l + 1, final); else { put(l, final); join(l + 1, 0); } }
    }
    // sides an element has again on each of its lines, in the middle of a text (around all of it, they are its box's: `from`)
    for (const e of new Set(stretches.flatMap((q) => (q.e === owner ? [] : [q.e])))) {
      const s = getComputedStyle(e), [open, close] = [sidesOf(s, before), sidesOf(s, after)];
      if (!cloned(s) || Math.abs(open) + Math.abs(close) < 0.5 || e.getClientRects().length < 2 || (align === "left" && !rtl && stretches.every((q) => !q.node || dt.within(q.e, e)))) continue;
      let had: { i: number; r: PageRect } | null = null;
      for (let i = 0; i < spots.length; i++) {
        const j = spots[i] ?? -1, st = j < 0 ? undefined : stretches[stretchAt(j)], r = st?.node && !blank(i) && dt.within(st.e, e) ? boxAt(j, j + 1) : null;
        if (!r) continue;
        if (had && !oneLine(had.r, r) && !text.slice(had.i, i).includes("\n")) { closes(had.i, close); opens(i, open); }
        had = { i, r };
      }
    }
    const seen: Array<number | null> = [];
    if (input.measure) {
      const box = spots.map((j, i) => (i < 2000 && j >= 0 && !blank(i) ? boxAt(j, j + 1) : null)), spaced = (i: number): { letters: number; words: number; lined: boolean } => spacing(stretches[stretchAt(spots[i] ?? 0)]?.font ?? -1);
      for (let i = 1; i < text.length; i++) {
        if (!blank(i) || blank(i - 1)) continue;
        let z = i;
        while (z < text.length && blank(z)) z++;
        if (z >= text.length) break;
        const l = box[i - 1], r = box[z], gaps: PageRect[] = [];
        let sum = spaced(i - 1).letters, on = l !== null && l !== undefined && r !== null && r !== undefined && oneLine(l, r) && !text.slice(i, z).includes("\n"), own = i;
        for (let k = i; k < z; k++) {
          // (several spaces for one tab)
          if ((spots[k] ?? -1) >= 0) { own = k; const q = boxAt(spots[k] ?? 0, (spots[k] ?? 0) + 1); if (q) gaps.push(q); }
          const by = spaced(own);
          sum += by.letters + (SPACE.test(text[k] ?? "") ? by.words : 0);
        }
        const from = Math.min(...gaps.map((q) => q.left)), to = Math.max(...gaps.map((q) => q.right)), mid = (from + to) / 2;
        if (!on || !gaps.length || !l || !r) { seen.push(null); continue; }
        // what stands beside the white space, whichever way each word runs
        const row = mixed ? box.filter((q): q is PageRect => q !== null && oneLine(q, l)) : [l, r], centre = (q: PageRect): number => (q.left + q.right) / 2;
        const west = row.filter((q) => centre(q) < mid).sort((a, b) => centre(b) - centre(a))[0], east = row.filter((q) => centre(q) > mid).sort((a, b) => centre(a) - centre(b))[0];
        seen.push(west && east ? r2(from - west.right + east.left - to + sum) : null);
      }
    }
    return {
      ...(gaps.size ? { gaps: [...gaps].filter(([, by]) => Math.abs(by) > 0.05).sort((a, b) => a[0] - b[0]) } : {}), ...(joins.size ? { joins: [...joins].sort((a, b) => a[0] - b[0]) } : {}),
      ...(lost ? { lost: true as const } : {}), ...(indents.length ? { indents } : {}), ...((indents.length || given.by) && lines !== undefined && align === "left" && !rtl ? { from: lines } : {}), ...(ends ? { ends } : {}), ...(input.measure ? { seen } : {}),
      ...(wide && !whole && min > -Infinity && align !== "left" ? { outer: { x: r2(min + scrollX), w: r2(max - min) } } : {}),
      // (a line that starts before where the others do: those are where the text is)
      ...(!whole && min > -Infinity && align === "left" && !rtl && lines !== undefined && min + scrollX < lines - 0.1 ? { outer: { x: lines, w: r2(max + scrollX - lines) } } : {}),
    };
  };
  /** What the inline elements among `nodes` draw behind their words: a box for each line they are on, the outer ones first. An
   *  element that goes on on the next line has its start side on the first and its end side on the last, as the page cuts it. */
  const inlineBoxes = (nodes: readonly PageNode[]): InlineBox[] => {
    const out: InlineBox[] = [];
    const read = (n: PageNode, around: number): void => {
      if (n.nodeType !== 1) return;
      const e = n as PageElement, s = getComputedStyle(e), get = (p: string): string => s.getPropertyValue(p).trim();
      if (fades(s)) return;
      const opacity = around * (parseFloat(get("opacity")) || 1), sides = ["top", "right", "bottom", "left"];
      const back = get("background-color"), inWords = /text/.test(get("background-clip") + get("-webkit-background-clip")), shown = get("visibility") !== "hidden" && get("display") !== "contents";
      const widths = sides.map((k) => (/^(none|hidden|)$/.test(get(`border-${k}-style`)) || transparent(get(`border-${k}-color`)) ? 0 : px(s, `border-${k}-width`))), ruled = sides.filter((_, i) => (widths[i] ?? 0) > 0);
      const lost: NonNullable<InlineBox["lost"]> = [], none = (p: string): boolean => /^(none|)$/.test(get(p));
      if (!inWords && !none("background-image") || !none("box-shadow") || (ruled.length && !none("border-image-source"))) lost.push("inline-paint");
      if (ruled.some((k) => get(`border-${k}-style`) !== "solid")) lost.push("border-style");
      if (new Set(ruled.map((k) => get(`border-${k}-color`))).size > 1) lost.push("border-colors");
      const background = inWords || back === "" || transparent(back) ? null : back;
      if (shown && (background !== null || ruled.length || lost.length)) {
        const rects = Array.from(e.getClientRects()).filter((r) => r.width > 0 && r.height > 0), whole = /clone/.test(get("box-decoration-break") + get("-webkit-box-decoration-break")), rtl = get("direction") === "rtl";
        const corner = (k: string, r: PageRect): number => { const v = parseFloat(get(`border-${k}-radius`)) || 0; return r2(/%/.test(get(`border-${k}-radius`)) ? (v / 100) * Math.min(r.width, r.height) : v); };
        rects.forEach((r, i) => {
          const starts = whole || i === 0, ends = whole || i === rects.length - 1, left = rtl ? ends : starts, right = rtl ? starts : ends;
          const [t = 0, w = 0, b = 0, l = 0] = widths;
          out.push({ path: pathOf(e), tag: e.tagName.toLowerCase(), part: i, rect: pageRect(r), background, widths: [t, right ? w : 0, b, left ? l : 0], color: ruled[0] ? get(`border-${ruled[0]}-color`) : null,
            radius: [left ? corner("top-left", r) : 0, right ? corner("top-right", r) : 0, right ? corner("bottom-right", r) : 0, left ? corner("bottom-left", r) : 0], opacity, ...(i === 0 && lost.length ? { lost } : {}) });
        });
      }
      for (const c of inner(e)) read(c, opacity);
    };
    for (const n of nodes) read(n, 1);
    return out;
  };

  // An element's code component (WalkEl.component): `data-component` ("Export" or "module#Export") with `data-props` (a
  // JSON object), else a React dev build's fibers — the composite components (function, class, forwardRef, memo) whose
  // first host node is this element, outermost first; the first the map names wins, else the outermost is `codeName`.
  const known = new Set(input.components || []);
  const getK = (o: unknown, k: string): unknown => ((typeof o === "object" && o !== null) || typeof o === "function" ? Reflect.get(o, k) : undefined);
  const nameOf = (t: unknown, depth: number): string | null => {
    if (depth > 4 || !t || (typeof t !== "object" && typeof t !== "function")) return null;
    const d = getK(t, "displayName");
    if (typeof d === "string" && d) return d;
    if (typeof t === "function") { const n = getK(t, "name"); return typeof n === "string" && n ? n : null; }
    return nameOf(getK(t, "render"), depth + 1) || nameOf(getK(t, "type"), depth + 1);
  };
  // the string, number and boolean entries (a `children` that is a string included; elements, functions, objects not)
  // (own keys only, as [name, value] pairs: `__proto__` or `constructor` is a prop like any other)
  type Props = Array<[string, string | number | boolean]>;
  const plainProps = (o: unknown): Props => {
    const out: Props = [];
    if (!o || typeof o !== "object" || Array.isArray(o)) return out;
    for (const k of Object.keys(o)) {
      const v = getK(o, k);
      if (typeof v === "string" || (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean") out.push([k, v]);
    }
    return out;
  };
  // the entries whose value is one component element (a slot: `icon={<IconStar />}`), as [name, its component's name];
  // a host element (`<svg>`), a list or a fragment names no component and is left out
  type Slots = Array<[string, string]>;
  const slotProps = (o: unknown): Slots => {
    const out: Slots = [];
    if (!o || typeof o !== "object" || Array.isArray(o)) return out;
    for (const k of Object.keys(o)) {
      const v = getK(o, k);
      if (!v || typeof v !== "object" || Array.isArray(v) || getK(v, "$$typeof") === undefined) continue;
      const n = nameOf(getK(v, "type"), 0);
      if (n) out.push([k, n]);
    }
    return out;
  };
  type Identity = { hit: { name: string; props: Props; slots: Slots } | null; codeName: string | null };
  const identityMemo = new Map<PageElement, Identity>();
  const identityOf = (e: PageElement): Identity => {
    const seen = identityMemo.get(e);
    if (seen !== undefined) return seen;
    const id = readIdentity(e);
    identityMemo.set(e, id);
    return id;
  };
  /** The element renders a code component the map names (identity read only when asked). */
  const mapped = (e: PageElement): boolean => input.identity === true && identityOf(e).hit !== null;
  const readIdentity = (e: PageElement): Identity => {
    const dc = (e.getAttribute("data-component") || "").trim();
    if (dc) {
      let props: Props = [];
      const raw = e.getAttribute("data-props");
      if (raw) { try { const parsed: unknown = JSON.parse(raw); props = plainProps(parsed); } catch { props = []; } }
      // data-props names a slot's component by a string (it cannot hold an element): each string prop may name one
      return known.has(dc) ? { hit: { name: dc, props, slots: props.filter((p): p is [string, string] => typeof p[1] === "string") }, codeName: null } : { hit: null, codeName: dc };
    }
    const fk = Object.keys(e).find((k) => k.indexOf("__reactFiber$") === 0);
    if (!fk) return { hit: null, codeName: null };
    const composites: unknown[] = [];
    let cur: unknown = getK(e, fk);
    // up from the element's own fiber while each step is its parent's only child: host component, root, text, singleton
    // end it. A step with a sibling ends it too: a component above it renders several roots (a fragment), so this element
    // is only part of it and is never taken for the whole.
    for (let p = getK(cur, "return"), n = 0; p && getK(p, "child") === cur && !getK(cur, "sibling") && n < 50; cur = p, p = getK(p, "return"), n++) {
      const tag = getK(p, "tag");
      if (tag === 3 || tag === 5 || tag === 6 || tag === 26 || tag === 27) break;
      if (tag === 0 || tag === 1 || tag === 11 || tag === 14 || tag === 15) composites.push(p);
    }
    let outer: string | null = null;
    for (const f of composites.reverse()) {
      const name = nameOf(getK(f, "type"), 0);
      if (!name) continue;
      if (outer === null) outer = name;
      if (known.has(name)) { const mp = getK(f, "memoizedProps"); return { hit: { name, props: plainProps(mp), slots: slotProps(mp) }, codeName: null }; }
    }
    return { hit: null, codeName: outer };
  };
  /** The values the page's fields hide (a password's) and the texts CSS masks, each with the dots drawn for it, the longest
   *  first: one can be part of another. Read once: nothing changes while the page is walked. */
  type Hidden = Array<{ field: PageElement; secret: string; drawn: string }>;
  let hiddenHere: Hidden | null = null;
  const hiddenFields = (): Hidden => {
    if (hiddenHere) return hiddenHere;
    const out: Hidden = [];
    const look = (root: { querySelectorAll(selector: string): ArrayLike<PageElement> }): void => {
      for (const f of Array.from(root.querySelectorAll("*"))) {
        if (f.shadowRoot) look(f.shadowRoot);
        if (!/^(input|textarea)$/i.test(f.tagName) || !f.value) continue;
        const drawn = dt.asDrawn(f, f.value, getComputedStyle(f));
        if (drawn !== f.value) out.push({ field: f, secret: f.value, drawn });
      }
    };
    look(document);
    // (a masked text in several elements is one string in the code)
    const whole = new Map<PageElement, Hidden[number]>();
    for (const m of masks) {
      out.push({ field: m.of, secret: m.secret.trim(), drawn: Array.from(m.drawn).slice(0, Array.from(m.secret.trim()).length).join("") });
      for (let e: PageElement | null = m.of; e && !/^(none|)$/.test(getComputedStyle(e).getPropertyValue("-webkit-text-security").trim()); e = e.parentElement) {
        const w = whole.get(e) || { field: e, secret: "", drawn: "" };
        whole.set(e, { field: e, secret: w.secret + m.secret, drawn: w.drawn + m.drawn });
      }
    }
    for (const w of whole.values()) if (w.secret.length <= 500) out.push(w);
    return (hiddenHere = out.sort((x, y) => y.secret.length - x.secret.length));
  };
  /** Takes what the page's fields hide out of a component's props: such a value may be passed as one, also to a component
   *  beside the field (a strength meter). */
  const unhide = (e: PageElement): ((v: string, name?: string) => string) => {
    const inside = (h: Hidden[number]): boolean => dt.within(h.field, e);
    // (of a field elsewhere only one long enough to be told from any other value: a PIN's digit is in many a `size={2}`)
    const hidden = hiddenFields().filter((h) => h.secret.length > 3 || inside(h));
    if (!hidden.length) return (v) => v;
    const own = hidden.filter(inside), types = new Set(hidden.map((h) => h.field.type || ""));
    // what the component shows as text is no secret (a button "Show password", whatever the password is)
    const shows = own.some((h) => h.field.tagName.toLowerCase() === "textarea") ? "" : collapse(dt.shownText(e));
    return (v, name) => {
      // (a prop called `type` says what the field is, whatever is typed in it)
      if (name === "type" && types.has(v)) return v;
      const whole = hidden.find((h) => h.secret === v);
      if (whole) return whole.drawn;
      if (v.trim() && shows.includes(collapse(v).trim())) return v;
      // inside a longer string too, unless it is so short that any text can have it; of a field elsewhere, as a word of its own
      return hidden.reduce((s, h) => (h.secret.length <= 3 ? s : own.includes(h) ? s.split(h.secret).join(h.drawn)
        : s.split(h.secret).reduce((left, right) => left + (/[\p{L}\p{N}]$/u.test(left) || /^[\p{L}\p{N}]/u.test(right) ? h.secret : h.drawn) + right)), v);
    };
  };
  /** A component's match as the capture may keep it. */
  const shownHit = (e: PageElement, hit: NonNullable<Identity["hit"]>): NonNullable<WalkEl["component"]> => {
    const clean = unhide(e);
    return { name: hit.name, props: hit.props.map(([k, v]): Props[number] => { const s = String(v), c = typeof v === "boolean" ? s : clean(s, k); return [k, c === s ? v : c]; }),
      text: clean(childrenText(e)), slots: hit.slots.map(([k, v]): Slots[number] => [k, clean(v)]) };
  };
  // the element's rendered text, for a `children` string prop the code did not pass as a string
  const childrenText = (e: PageElement): string => collapse(dt.shownText(e)).trim();

  const rootEl = input.root ? document.querySelector(input.root) : document.body;
  const htmlPath = pathOf(document.documentElement);
  const bodyPath = document.body ? pathOf(document.body) : null;
  const de = document.documentElement;
  const doc = { w: r2(Math.max(de.scrollWidth, de.clientWidth)), h: r2(Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight)) };
  if (!rootEl) return { root: null, missing: input.root ? "no element matches " + input.root : "the document has no <body>", doc, elements: 0, skipped, htmlPath, bodyPath };
  if (input.root && !dt.visible(rootEl, { sized: true })) return { root: null, missing: input.root + " matches an element that is not visible (no box, display none, or visibility hidden)", doc, elements: 0, skipped, htmlPath, bodyPath };
  const rootBox: WalkRect = input.root ? pageRect(rootEl.getBoundingClientRect()) : { x: 0, y: 0, w: doc.w, h: doc.h };

  // ---- list boxes: a <select> that shows its options itself. Each has a box; its words are in the browser's own tree
  const listBox = (e: PageElement): boolean => e.tagName.toLowerCase() === "select" && (e.multiple === true || (e.size ?? 0) > 1);
  /** The list box an <option> or <optgroup> is shown in, or null. */
  const listBoxOf = (e: PageElement): PageElement | null => { const s = e.closest("select"); return s && listBox(s) ? s : null; };
  /** An <optgroup>'s label, drawn above its options in the group's font (2 px in from its content box, as Chromium's own
   *  sheet has it), where its text-align puts it. */
  const groupLabel = (e: PageElement, cs: PageStyle, into: Array<WalkEl | WalkRun>): void => {
    const text = dt.asDrawn(e, (e.getAttribute("label") || "").replace(/\s+/g, " ").trim(), cs);
    if (!text) return;
    const r = e.getBoundingClientRect(), first = Array.from(e.children).find((c) => c.getClientRects().length > 0);
    const side = (p: string): number => (parseFloat(cs.getPropertyValue(`border-${p}-width`)) || 0) + (parseFloat(cs.getPropertyValue("padding-" + p)) || 0);
    const top = r.top + side("top"), left = r.left + side("left") + 2, right = r.right - side("right") - 2;
    const h = (first ? first.getBoundingClientRect().top : r.bottom - side("bottom")) - top - 1, ctx = document.createElement("canvas").getContext("2d");
    if (!(h > 1) || !ctx) return;
    ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => cs.getPropertyValue(p)).join(" ");
    const w = ctx.measureText(text).width, align = cs.getPropertyValue("text-align").trim(), rtl = cs.getPropertyValue("direction").trim() === "rtl";
    const x = w >= right - left ? (rtl ? right - w : left) : /center/.test(align) ? (left + right - w) / 2 : /right/.test(align) || (align === "end" ? !rtl : !/left/.test(align) && rtl) ? right - w : left;
    count++;
    if (count > input.maxElements) return;
    const shade = cs.getPropertyValue("text-shadow").trim();
    into.push({ kind: "run", text, rect: { x: r2(x + scrollX), y: r2(top + scrollY), w: r2(w), h: r2(h) }, lines: 1, unwrapped: true, ...(/^(none|)$/.test(shade) ? {} : { textShadow: shade }) });
  };

  /** An element's backgrounds when a gradient is among them, as computed; a gradient's px as they are drawn (sizes). */
  const gradientsOf = (e: PageElement, cs: PageStyle): PaintStrings | undefined => {
    const get = (p: string): string => cs.getPropertyValue(p).trim(), image = get("background-image"), k = sizes.of(e), sides = ["top", "right", "bottom", "left"];
    if (!/gradient\(/.test(image)) return undefined;
    const scaled = k === 1 ? image : listOf(image).map((l) => (/^url\(/.test(l) ? l : l.replace(/-?[\d.]+(?:e-?\d+)?(?=px)/g, (n) => String(Math.round(Number(n) * k * 1000) / 1000)))).join(", ");
    const see = sides.some((s) => parseFloat(get(`border-${s}-width`)) > 0 && (get(`border-${s}-style`) !== "solid" || /^rgba\(|\//.test(get(`border-${s}-color`))));
    return {
      image: scaled, size: get("background-size"), repeat: get("background-repeat"), position: get("background-position"), origin: get("background-origin"), clip: get("background-clip") || get("-webkit-background-clip"),
      attachment: get("background-attachment"), blend: get("background-blend-mode"), border: sides.map((s) => px(cs, `border-${s}-width`)), padding: sides.map((s) => px(cs, "padding-" + s)), ...(see ? { seeThrough: true as const } : {}),
    };
  };
  /** The text-shadow of the characters in `nodes` that show, words of `e` (`own` its style), and how much an opacity among them leaves of it. */
  const shadeOf = (e: PageElement, own: PageStyle, nodes: readonly PageNode[]): { textShadow?: string | null; textFade?: number } => {
    const seen = new Map<string, { v: string; by: number }>(), get = (s: PageStyle): string => s.getPropertyValue("text-shadow").trim() || "none";
    const add = (v: string, by: number): void => { seen.set(v === "none" ? v : v + "|" + by, { v, by }); };
    const read = (n: PageNode, s: PageStyle, around: number): void => {
      if (n.nodeType === 3) { if ((n.nodeValue || "").trim() && s.getPropertyValue("visibility").trim() !== "hidden") add(get(s), r2(around)); return; }
      if (n.nodeType !== 1) return;
      const by = getComputedStyle(n as PageElement), part = by.getPropertyValue("display").trim() === "contents" ? 1 : parseFloat(by.getPropertyValue("opacity")) || 1;
      if (!fades(by)) for (const c of inner(n)) read(c, by, around * part);
    };
    for (const n of nodes) read(n, own, 1);
    for (const rule of ["::first-letter", "::first-line"]) { const v = getComputedStyle(e, rule).getPropertyValue("text-shadow").trim(); if (v && v !== get(own)) add(v, 1); }
    const [one] = seen.values();
    return seen.size > 1 ? { textShadow: null } : one && one.v !== "none" ? { textShadow: one.v, ...(one.by < 1 ? { textFade: one.by } : {}) } : {};
  };
  /** A layer of a background-image that is neither a url() nor a gradient. */
  const oddPicture = (image: string): boolean => listOf(image).some((l) => !/^(none|)$|^url\(|gradient\(/.test(l));
  const element = (e: PageElement, cs: PageStyle): WalkEl => {
    const tag = e.tagName.toLowerCase();
    const get = (p: string): string => cs.getPropertyValue(p).trim();
    // Chromium 159 computes flex-start / flex-end as flow-start / flow-end: the same alignment, read by its older name
    const alignment = (p: string): string => get(p).replace(/\bflow-(start|end)$/, "flex-$1");
    const display = get("display");
    const ov = get("overflow-x") + " " + get("overflow-y");
    let media: WalkMedia | null = null;
    if (tag === "img" || tag === "svg" || tag === "canvas" || tag === "video" || tag === "iframe") media = tag;
    else if (tag === "embed" || tag === "object") media = "iframe";
    else if (tag === "input" && !TEXT_FIELD.test((e.type || "text").toLowerCase()) && !/^(button|submit|reset)$/.test((e.type || "").toLowerCase())) media = "control";
    else if (tag === "meter" || tag === "progress") media = "control"; // (a bar the browser draws: what is inside is for one that cannot)
    let control: WalkEl["control"] = null, ownLabel = false, arrow = "";
    if (tag === "input" || tag === "textarea" || tag === "select") {
      const c = dt.controlText(e), type = tag === "input" ? (e.type || "text").toLowerCase() : "";
      const own = type === "password" ? e.value ?? "" : c !== null && "text" in c ? c.text : "";
      const shows = dt.asDrawn(e, own, cs);
      ownLabel = /^(submit|reset)$/.test(type) && !e.hasAttribute("value") && own === "";
      const lines = tag === "textarea", hint = getComputedStyle(e, "::placeholder"), of = (p: string): string => hint.getPropertyValue(p).trim();
      const unwrapped = lines && (/^(pre|nowrap)$/.test(get("white-space")) || get("text-wrap-mode") === "nowrap" || (e.getAttribute("wrap") ?? "").toLowerCase() === "off") ? { unwrapped: true as const } : {};
      // (words drawn in nothing, a floating label's hidden hint, do not show)
      if (shows.trim()) { if (!transparent(get("color"))) control = { text: /^(button|submit|reset)$/.test(type) && !dt.whiteSpace(cs).spaces ? collapse(shows) : shows, placeholder: false, multiline: lines, ...unwrapped }; }
      else if (own === "" && !ownLabel && (e.getAttribute("placeholder") || "").trim() && !transparent(of("color")) && parseFloat(of("opacity")) !== 0 && of("visibility") !== "hidden") {
        const faded = parseFloat(of("opacity")), shade = of("text-shadow");
        control = { text: dt.asDrawn(e, lines ? e.getAttribute("placeholder") || "" : (e.getAttribute("placeholder") || "").replace(/[\r\n]+/g, ""), hint), placeholder: true, multiline: lines, ...unwrapped,
          hint: { size: parseFloat(of("font-size")), letterSpacing: parseFloat(of("letter-spacing")) || 0, transform: of("text-transform"), opacity: Number.isFinite(faded) ? faded : 1, family: of("font-family"), ...(/^(none|)$/.test(shade) ? {} : { textShadow: shade }) } };
      }
      if (tag === "select" && !listBox(e) && get("appearance") !== "none") {
        const r = e.getBoundingClientRect(), sides = ["top", "right", "bottom", "left"];
        arrow = [r2(r.width), r2(r.height), e.currentCSSZoom || 1, ...["appearance", "direction", "writing-mode", "font-size", "background-color", "background-image", "transform"].map(get), ...sides.flatMap((s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`, `padding-${s}`].map(get))].join("|");
      }
      if (tag === "textarea" && get("resize") !== "none") {
        // (it is in the box's corner, whatever the size of a box that has room for it)
        const r = e.getBoundingClientRect();
        arrow = ["resize", r2(r.width % 1), r2(r.height % 1), Math.min(60, Math.floor(r.width)), Math.min(60, Math.floor(r.height)), e.currentCSSZoom || 1, ...["resize", "direction", "color-scheme", "transform"].map(get), ...["top", "right", "bottom", "left"].map((s) => get(`border-${s}-width`))].join("|");
      }
    } else if (tag === "option" && listBoxOf(e)) {
      const label = dt.asDrawn(e, e.label ?? e.text ?? "", cs);
      if (label.trim()) control = { text: label, placeholder: false, multiline: false };
    }
    const dropped: string[] = [];
    if (drawsShadow(get("box-shadow"))) dropped.push("shadow");
    const bgImage = get("background-image");
    if (/gradient\(/.test(bgImage)) dropped.push("gradient");
    if (!media && (pseudoContent(e, "::before") || pseudoContent(e, "::after"))) dropped.push("pseudo-element");
    // (an even scale enlarges all that is in the box: sizes)
    const scaled = dt.evenScale(cs);
    if (display !== "inline" && (scaled === null || scaled === 1) && ["transform", "scale", "rotate"].some((p) => !/^(none|)$/.test(get(p)))) dropped.push("transform");
    if ((get("filter") !== "none" && get("filter") !== "") || (get("backdrop-filter") !== "none" && get("backdrop-filter") !== "")) dropped.push("filter");
    // (these two are inherited: said where they start)
    const above = e.parentElement ? getComputedStyle(e.parentElement) : null, starts = (p: string): boolean => !above || above.getPropertyValue(p).trim() !== get(p);
    if (!/^(none|)$/.test(get("text-shadow")) && starts("text-shadow")) dropped.push("text-shadow");
    if (parseFloat(get("-webkit-text-stroke-width")) > 0 && starts("-webkit-text-stroke-width")) dropped.push("text-stroke");
    if (!/^(none|)$/.test(get("clip-path")) || !/^(none|)$/.test(get("mask-image"))) dropped.push("clip-path");
    if (!/^(normal|)$/.test(get("mix-blend-mode"))) dropped.push("blend-mode");
    if (!/^(none|)$/.test(get("border-image-source"))) dropped.push("border-image");
    if (/overline/.test(get("text-decoration-line"))) dropped.push("overline");
    const edges = ["top", "right", "bottom", "left"].filter((s) => parseFloat(get(`border-${s}-width`)) > 0 && !/^(none|hidden)$/.test(get(`border-${s}-style`)) && !transparent(get(`border-${s}-color`)));
    const approximated = [
      ...(/^(input|textarea|select)$/.test(tag) && !media && /^(vertical|sideways)/.test(get("writing-mode")) ? ["writing-mode"] : []),
      ...(edges.some((s) => get(`border-${s}-style`) !== "solid") ? ["border-style"] : []), ...(new Set(edges.map((s) => get(`border-${s}-color`))).size > 1 ? ["border-colors"] : []),
      ...(tag === "textarea" && parseFloat(get("text-indent")) !== 0 ? ["text-indent"] : []),
      ...(tag === "fieldset" && edges.length && Array.from(e.children).some((c) => c.tagName.toLowerCase() === "legend" && c.getClientRects().length > 0) ? ["fieldset-legend"] : []),
    ];
    const boxShadow = get("box-shadow"), textShadow = get("text-shadow"), backgrounds = gradientsOf(e, cs);
    const z = parseInt(get("z-index"), 10);
    const lifted = parseFloat(get("opacity")) < 1 || get("isolation") === "isolate" || ["transform", "translate", "scale", "rotate", "filter", "backdrop-filter", "perspective", "clip-path", "mask-image"].some((p) => !/^(none|)$/.test(get(p))) ||
      !/^(normal|)$/.test(get("mix-blend-mode")) || /transform|opacity|filter|perspective/.test(get("will-change")) || /paint|layout|strict|content/.test(get("contain"));
    const alt = tag === "img" ? (e.getAttribute("alt") || "").trim() : "";
    return {
      kind: "el", path: pathOf(e), tag,
      name: alt ? alt.slice(0, 60) : e.id ? tag + "#" + e.id.slice(0, 40) : tag,
      rect: pageRect(e.getBoundingClientRect()),
      display, position: get("position"), zIndex: Number.isFinite(z) ? z : 0, ...(floats.has(e) ? { float: true as const } : {}), ...(lifted ? { lifted: true as const } : {}),
      flexDirection: get("flex-direction"), flexWrap: get("flex-wrap"), justifyContent: alignment("justify-content"), alignItems: alignment("align-items"),
      alignSelf: alignment("align-self"), flexGrow: parseFloat(get("flex-grow")) || 0, order: parseInt(get("order"), 10) || 0,
      gridColumns: /grid/.test(display) ? tracks(get("grid-template-columns")) : [],
      gridRows: /grid/.test(display) ? tracks(get("grid-template-rows")) : [],
      gridPlaced: !/^auto( \/ auto)?$/.test(get("grid-column")) || !/^auto( \/ auto)?$/.test(get("grid-row")),
      rowGap: pxOrNull(get("row-gap")), columnGap: pxOrNull(get("column-gap")),
      clip: /hidden|clip|auto|scroll/.test(ov) && tag !== "html" && tag !== "body",
      objectFit: get("object-fit"), backgroundImages: backgroundsOf(bgImage, get("background-size"), get("background-repeat")),
      ...(drawsShadow(boxShadow) ? { boxShadow } : {}), ...(/^(none|)$/.test(textShadow) ? {} : { textShadow }), ...(backgrounds ? { backgrounds } : {}),
      ...(listOf(boxShadow).some((v) => /\binset\b/.test(v) && drawsShadow(v)) && ["top", "right", "bottom", "left"].some((s) => parseFloat(get(`border-${s}-width`)) > 0) ? { insetBorder: ["top", "right", "bottom", "left"].map((s) => px(cs, `border-${s}-width`)) } : {}), ...(oddPicture(bgImage) ? { oddPicture: true as const } : {}),
      fontStyle: get("font-style"), textAlign: get("text-align"), textDecoration: get("text-decoration-line"), direction: get("direction"),
      text: null, control, ...(ownLabel ? { ownLabel: true as const } : {}), ...(arrow ? { arrow } : {}), media,
      src: tag === "img" ? (e.currentSrc || e.src || null) : tag === "video" ? e.getAttribute("poster") : null,
      dropped, ...(approximated.length ? { approximated } : {}), children: [],
    };
  };

  // ---- content that is there but does not show
  /** Its content is skipped whole: content-visibility: hidden (what `hidden="until-found"` computes to). */
  const skipsContent = (e: PageElement): boolean => {
    const s = getComputedStyle(e);
    return s.getPropertyValue("content-visibility").trim() === "hidden" && s.getPropertyValue("display").trim() !== "inline";
  };
  /** A closed <details> shows its first <summary> only. */
  const closed = (e: PageElement): boolean => e.tagName.toLowerCase() === "details" && e.open === false;
  /** The descendants of a clipping box its clip does not reach: placed by something outside it (an absolute element whose
   *  offsetParent is further out, a fixed one no transform in between holds). */
  const escaping = (box: PageElement, from: { children: ArrayLike<PageElement> }): PageElement[] => Array.from(from.children).flatMap((c) => {
    const s = getComputedStyle(c);
    // nothing shows inside these, wherever it is placed (visit would stop here too)
    // (display: contents has no box for an opacity to fade)
    const d = s.getPropertyValue("display").trim();
    if (d === "none" || (d !== "contents" && parseFloat(s.getPropertyValue("opacity")) === 0)) return [];
    const pos = s.getPropertyValue("position").trim();
    let out = false;
    if (pos === "absolute") out = !!c.offsetParent && c.offsetParent !== box && !box.contains(c.offsetParent);
    else if (pos === "fixed") {
      out = true;
      for (let p: PageElement | null = c.parentElement; p; p = p === box ? null : p.parentElement) if (getComputedStyle(p).getPropertyValue("transform").trim() !== "none") out = false;
    }
    if (!out && skipsContent(c)) return [];
    if (!out && closed(c)) return escaping(box, { children: Array.from(c.children).filter((x) => x.tagName.toLowerCase() === "summary").slice(0, 1) });
    return out ? [c] : [...escaping(box, c), ...(c.shadowRoot ? escaping(box, c.shadowRoot) : [])];
  });

  // ---- text cut off with an ellipsis
  /** How many lines of the element's own text show before an ellipsis cuts it off, or null when none does. */
  const cutAfter = (e: PageElement): number | null => {
    const s = getComputedStyle(e);
    const clamp = parseInt(s.getPropertyValue("-webkit-line-clamp"), 10);
    if (clamp > 0 && s.getPropertyValue("overflow-y").trim() !== "visible" && e.scrollHeight > e.clientHeight + 1) return clamp;
    return s.getPropertyValue("text-overflow").trim() === "ellipsis" && s.getPropertyValue("overflow-x").trim() !== "visible" && e.scrollWidth > e.clientWidth ? 1 : null;
  };

  // ---- list markers
  const px = (s: PageStyle, p: string): number => parseFloat(s.getPropertyValue(p)) || 0;
  const SYMBOLS: Record<string, string> = { disc: "\u2022", circle: "\u25e6", square: "\u25aa", "disclosure-closed": "\u25b8", "disclosure-open": "\u25be" };
  /** The number of a list item, as HTML counts: the list's start (or its length, reversed), each `value` from there on. */
  const ordinal = (e: PageElement): number => {
    const list = e.parentElement;
    if (!list) return 1;
    const items = Array.from(list.children).filter((c) => getComputedStyle(c).getPropertyValue("display").trim().indexOf("list-item") >= 0);
    const whole = (v: string | null): number | null => { const n = parseInt(v || "", 10); return Number.isFinite(n) ? n : null; };
    const down = list.hasAttribute("reversed");
    let n = whole(list.getAttribute("start")) ?? (down ? items.length : 1);
    for (const it of items) {
      n = whole(it.getAttribute("value")) ?? n;
      if (it === e) return n;
      n += down ? -1 : 1;
    }
    return n;
  };
  const letters = (n: number): string => { let out = ""; for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out; return out; };
  const roman = (n: number): string => {
    const table: Array<[number, string]> = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
    let out = "", k = n;
    for (const [v, r] of table) while (k >= v) { out += r; k -= v; }
    return out;
  };
  /** What a list item's marker shows: its characters (`symbol`: a bullet), null for none, "unknown" when it cannot be said. */
  const markerOf = (e: PageElement, cs: PageStyle): { text: string; symbol: boolean } | null | "unknown" => {
    if (cs.getPropertyValue("display").trim().indexOf("list-item") < 0) return null;
    const content = getComputedStyle(e, "::marker").getPropertyValue("content").trim();
    if (content === "none") return null;
    const quoted = (v: string): string | null => { const m = /^"((?:[^"\\]|\\.)*)"$/.exec(v); return m ? (m[1] || "").replace(/\\(.)/g, "$1") : null; };
    if (content !== "" && content !== "normal") { const t = quoted(content); return t === null ? "unknown" : t.trim() ? { text: t, symbol: false } : null; }
    if (cs.getPropertyValue("list-style-image").trim() !== "none") return "unknown";
    const type = cs.getPropertyValue("list-style-type").trim();
    if (type === "none") return null;
    const own = quoted(type);
    if (own !== null) return own.trim() ? { text: own, symbol: false } : null;
    const symbol = SYMBOLS[type];
    if (symbol) return { text: symbol, symbol: true };
    const n = ordinal(e);
    const t = type === "decimal" ? String(n) : type === "decimal-leading-zero" ? (n < 0 ? "-" : "") + (Math.abs(n) < 10 ? "0" : "") + Math.abs(n)
      : /^(lower|upper)-(alpha|latin)$/.test(type) ? (n > 0 ? letters(n) : String(n)) : /^(lower|upper)-roman$/.test(type) ? (n > 0 && n < 4000 ? roman(n) : String(n)) : null;
    return t === null ? "unknown" : { text: (type.indexOf("upper") === 0 ? t.toUpperCase() : t) + ". ", symbol: false };
  };
  /** The first line of text below `n`, as Chromium draws it (viewport), or null. */
  const firstLine = (n: PageNode): PageRect | null => {
    if (n.nodeType === 3) {
      if (!(n.nodeValue || "").trim()) return null;
      const range = document.createRange();
      range.selectNodeContents(n);
      return Array.from(range.getClientRects()).find((r) => r.width > 0 && r.height > 0) || null;
    }
    for (const c of Array.from(n.childNodes)) { const r = firstLine(c); if (r) return r; }
    return null;
  };
  /** What an item with its marker inside has before the first line of its text (`on`: a letter of it), `left` and `right` the edges of
   *  its content: what is left of the line there, or, when the line is centred, more than on the other side. */
  const beforeLine = (e: PageElement, s: PageStyle, on: PageRect, left: number, right: number): number => {
    const { align } = sideOf(s), rtl = s.getPropertyValue("direction").trim() === "rtl", range = document.createRange();
    let l = on.left, r = on.right;
    const read = (n: PageNode): void => {
      if (n.nodeType !== 3 && n.nodeType !== 1) return;
      const own = n.nodeType === 1 ? getComputedStyle(n as PageElement) : null;
      if (own && !/^(inline|contents)$/.test(own.getPropertyValue("display").trim())) return;
      if (n.nodeType === 3) range.selectNodeContents(n);
      for (const q of Array.from(n.nodeType === 1 ? (n as PageElement).getClientRects() : range.getClientRects())) if (q.width > 0 && Math.min(q.bottom, on.bottom) - Math.max(q.top, on.top) > Math.min(q.height, on.height) / 2) { l = Math.min(l, q.left); r = Math.max(r, q.right); }
      if (own) for (const c of inner(n)) read(c);
    };
    for (const c of inner(e)) read(c);
    const room = align === "center" ? 2 * (rtl ? right - r : l - left) - (right - left - (r - l)) : align === (rtl ? "left" : "right") ? 0 : rtl ? right - r : l - left;
    return Math.max(0, room);
  };
  /** A list item's marker as a text beside its first line. The page has no box for it: where Chromium draws it is worked out —
   *  outside, before the item's content (a bullet by the font's ascent, a number by its width); inside, at its start. */
  const marker = (e: PageElement, cs: PageStyle, el: WalkEl, into: Array<WalkEl | WalkRun>): void => {
    const m = markerOf(e, cs);
    if (m === null) return;
    const ctx = m === "unknown" ? null : document.createElement("canvas").getContext("2d");
    if (m === "unknown" || !ctx) { el.dropped.push("list-marker"); return; }
    const ms = getComputedStyle(e, "::marker");
    // (it is written in its item's font)
    const styled = ["font-size", "font-weight", "font-style", "font-family"].some((p) => ms.getPropertyValue(p).trim() !== "" && ms.getPropertyValue(p) !== cs.getPropertyValue(p));
    if (styled) el.dropped.push("marker-style");
    const size = px(cs, "font-size");
    ctx.font = ["font-style", "font-weight", "font-size", "font-family"].map((p) => cs.getPropertyValue(p)).join(" ");
    const w = ctx.measureText(m.text).width, glyphs = ctx.measureText(m.text.trim()).width;
    const r = e.getBoundingClientRect();
    // (its first line is the one beside a drop cap, not the letter)
    const beside = takingAll(), cap = Array.from(caps.values()).find((c) => dt.within(c.from.node as PageElement, e) && c.taking.holder === holderOf(e)), after = document.createRange();
    // the first line of what comes after the letter, in its text node or a later one
    let past = false;
    const lineAfter = (n: PageNode): PageRect | null => {
      if (!cap) return null;
      if (n === cap.to.node) {
        past = true;
        after.setStart(n, cap.to.offset);
        after.setEnd(n, (n.nodeValue || "").length);
        return Array.from(after.getClientRects()).find((r) => r.width > 0 && r.height > 0) ?? null;
      }
      if (n.nodeType === 3) return past ? firstLine(n) : null;
      for (const c of inner(n)) { const r = lineAfter(c); if (r) return r; }
      return null;
    };
    const first = firstLine(e), next = lineAfter(e);
    if (cap) { after.setStart(cap.from.node, cap.from.offset); after.setEnd(cap.from.node, cap.from.offset + 1); }
    const letter = cap ? after.getClientRects()[0] : undefined;
    // (an item that is the letter alone: the line it would have)
    const high = size * 1.15, top = r.top + px(cs, "border-top-width") + px(cs, "padding-top") + ((parseFloat(cs.getPropertyValue("line-height")) || high) - high) / 2;
    const line = first && letter && Math.abs(first.top - letter.top) < 0.5 && Math.abs(first.left - letter.left) < 0.5 ? next ?? { ...first, left: letter.left, right: letter.right, top, height: high, bottom: top + high } : first;
    let left = r.left + px(cs, "border-left-width") + px(cs, "padding-left"), right = r.right - px(cs, "border-right-width") - px(cs, "padding-right");
    // beside a float the marker goes with its line's start, but for one in the item itself: that comes after the marker
    if (line) for (const f of beside) {
      if (f.top >= line.bottom + scrollY || f.bottom <= line.top + scrollY || f.shape || !f.known || f.holder !== holderOf(e) || dt.within(f.of, e)) continue;
      if (f.side === "left" && f.right - scrollX <= line.left + 1) left = Math.max(left, f.right - scrollX);
      else if (f.side === "right" && f.left - scrollX >= line.right - 1) right = Math.min(right, f.left - scrollX);
    }
    const rtl = cs.getPropertyValue("direction").trim() === "rtl";
    const inside = cs.getPropertyValue("list-style-position").trim() === "inside";
    // Chromium's outside bullet: its middle about half the ascent and 8 px from the content
    const off = m.symbol ? size * 0.45 + 7.75 + glyphs / 2 : w;
    // (inside, it is at the start of its line, wherever text-align and text-indent put that; at the end of its line's side only its own width says where)
    const { align } = sideOf(cs), flush = align === (rtl ? "left" : "right") || !/^0(px|%)?$|^$/.test(cs.getPropertyValue("text-indent").trim()), into0 = inside && line && (align === "center" || flush) ? { l: line.left, r: line.right, by: flush ? (m.symbol ? size * 1.375 : w) : beforeLine(e, cs, line, left, right) } : null;
    const x = into0 ? (rtl ? into0.r + into0.by - glyphs : into0.l - into0.by) : rtl ? (inside ? right - glyphs : right + off - glyphs) : inside ? left : left - off;
    const h = line ? line.height : size * 1.15;
    const y = line ? line.top : r.top + px(cs, "border-top-width") + px(cs, "padding-top");
    count++;
    if (count > input.maxElements) return;
    const shade = ms.getPropertyValue("text-shadow").trim();
    into.push({ kind: "run", text: m.text.trim(), rect: { x: r2(x + scrollX), y: r2(y + scrollY), w: r2(Math.max(1, glyphs)), h: r2(h) }, lines: 1, marker: { of: el.path, color: ms.getPropertyValue("color").trim(), ...(styled ? { styled: true as const } : {}) }, ...(/^(none|)$/.test(shade) ? {} : { textShadow: shade }) });
  };

  /** The element (or, for display: contents and a zero-size box, its children) as nodes of its parent. */
  const visit = (e: PageElement, into: Array<WalkEl | WalkRun>): void => {
    const tag = e.tagName.toLowerCase();
    if (NO_BOX.test(tag)) return;
    const cs = getComputedStyle(e);
    const display = cs.getPropertyValue("display").trim();
    if (display === "none") { skip("display none"); return; }
    if (display === "contents") { kids(e, into); return; }
    if (e.getClientRects().length === 0) { skip("no box"); return; }
    const vis = cs.getPropertyValue("visibility").trim();
    if (vis === "hidden" || vis === "collapse") { skip("visibility hidden"); return; }
    if (parseFloat(cs.getPropertyValue("opacity")) === 0) { skip("opacity 0"); return; }
    const r = pageRect(e.getBoundingClientRect());
    if (r.x >= rootBox.x + rootBox.w || r.y >= rootBox.y + rootBox.h || r.x + r.w <= rootBox.x || r.y + r.h <= rootBox.y) {
      // a zero-size box can still hold children that show (absolutely placed); anything else this far out does not show
      if (r.w > 0 && r.h > 0) { skip("outside the captured area"); return; }
    }
    // an option a list box is scrolled past does not show, and there can be hundreds: only what shows of the list is taken
    const list = tag === "option" || tag === "optgroup" ? listBoxOf(e) : null;
    if (list) {
      const b = pageRect(list.getBoundingClientRect()), k = sizes.of(list), top = b.y + list.clientTop * k, left = b.x + list.clientLeft * k;
      if (r.y + r.h <= top + 0.5 || r.y >= top + list.clientHeight * k - 0.5 || r.x + r.w <= left || r.x >= left + list.clientWidth * k) { skip("scrolled out of a list box"); return; }
    }
    // a box collapsed to nothing that clips (height: 0; overflow: hidden): none of its content shows but what it does not clip
    const cutsOff = (axis: string): boolean => display !== "inline" && tag !== "body" && cs.getPropertyValue("overflow-" + axis).trim() !== "visible";
    if (e.childNodes.length > 0 && ((r.h <= 0.5 && cutsOff("y")) || (r.w <= 0.5 && cutsOff("x")))) {
      skip("collapsed");
      for (const c of [...escaping(e, e), ...(e.shadowRoot ? escaping(e, e.shadowRoot) : [])]) visit(c, into);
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
        const letters = Array.from(caps.values()).flatMap((c) => (c.taking.drawn && dt.within(c.taking.of, e) ? [{ of: c.taking.of, ...c.taking.drawn }] : []));
        const inside = Array.from(floats).filter((f) => f !== e && dt.within(f, e)).map((f) => { const q = pageRect(f.getBoundingClientRect()); return { of: f, left: q.x, top: q.y, right: q.x + q.w, bottom: q.y + q.h }; });
        // (what a box on the way cuts off does not show)
        const out = [...letters, ...inside].map((q): WalkRect => {
          let { left, top, right, bottom } = q;
          for (let b: PageElement | null = q.of; b; b = b === e ? null : dt.parent(b)) {
            const bs = getComputedStyle(b), cuts = (axis: string): boolean => bs.getPropertyValue("overflow-" + axis).trim() !== "visible", at = b.getBoundingClientRect();
            if (cuts("x")) { left = Math.max(left, at.left + scrollX); right = Math.min(right, at.right + scrollX); }
            if (cuts("y")) { top = Math.max(top, at.top + scrollY); bottom = Math.min(bottom, at.bottom + scrollY); }
          }
          return { x: r2(left), y: r2(top), w: r2(right - left), h: r2(bottom - top) };
        }).filter((q) => q.w > 0 && q.h > 0).filter((q) => q.y + q.h > r.y + r.h + 0.5 || q.x < r.x - 0.5 || q.x + q.w > r.x + r.w + 0.5);
        if (out.length) el.sticking = out;
      }
      else if (id.codeName) el.codeName = id.codeName;
    }
    if (list && tag === "optgroup" && !el.component) groupLabel(e, cs, el.children);
    if (!el.media && !el.component && (flatElsewhere(e) || closed(e) || skipsContent(e))) {
      if (!el.control) kids(e, el.children);
    } else if (!el.media && !el.component) {
      // inline-only content with text: the element is a text
      const nodes = Array.from(e.childNodes);
      const inlineOnly = Array.from(e.children).every(isInline);
      const start = !el.control && inlineOnly ? startOf(nodes, cs, null) : null;
      const drawn = !el.control && inlineOnly && (!visible(cs) || hidesSome(e)) ? (start ? drawnText(nodes, cs, start, null) : "") : null;
      const shown = el.control ? "" : drawn ?? dt.shownText(e);
      if (!el.control && shown && inlineOnly) {
        const box = rangeBox(nodes, cs, start), cutAt = cutAfter(e);
        // a float beside some of its lines only: a text for each width they have
        const indent = start ? indentOf(e, nodes, cs, start, false) : undefined, beside = box && start && cutAt === null ? besideFloats(e, nodes, cs, start, null, false, indent) : null, only = beside && beside.parts.length === 1 ? beside.parts[0] : undefined;
        if (box && beside && (beside.parts.length > 1 || only?.letter)) {
          for (const part of beside.parts) addRun(e, cs, nodes, part, false, el.children, 0, true);
        } else if (box) {
          const said = indent && leadOf(indent);
          const tabbed = beside && start && (e.textContent || "").includes("\t") ? drawnText(nodes, cs, start, null, true) : null;
          const wrapped = softWraps(nodes, cs, start), { rect, room, fit } = wrapped && box.lines > 1 && cutAt === null ? roomed(e, nodes, cs, start, null, box.rect, null, only?.room, indent?.inText ? indent.by + indent.lead : 0)
            : { rect: box.rect, room: box.lines === 1 && cutAt === null ? besideFloat(cs, box.rect, only?.room) : null, fit: undefined };
          // (what an ellipsis cuts off is not drawn)
          const paints = inlineBoxes(nodes).filter((q) => cutAt === null || (q.rect.x < r.x + r.w && q.rect.y + q.rect.h / 2 < r.y + r.h)).map((q) => (cutAt === null ? q : { ...q, rect: { ...q.rect, w: r2(Math.min(q.rect.w, r.x + r.w - q.rect.x)) } }));
          el.text = { rect, lines: box.lines, ...shadeOf(e, cs, nodes), ...(wrapped ? {} : { unwrapped: true as const }), ...(room ? { room } : {}), ...(fit ? { fit } : {}), ...(paints.length ? { paints } : {}), ...spacedBy(stylesOf(e, nodes, cs, drawn === null ? null : start, null, tabbed ?? shown, said && { lead: said.lead, by: said.indent }), said?.indent ?? 0), ...(drawn !== null || (tabbed !== null && tabbed !== shown) ? { drawn: tabbed ?? shown } : {}), ...(cutAt !== null ? { cut: cutAt } : {}), ...(beside?.unsure ? { unsure: true as const } : {}), ...(beside?.over || only?.over ? { over: true as const } : {}) };
        }
      } else if (!el.control) kids(e, el.children);
    }
    if (!(r.w > 0.5 && r.h > 0.5) && !el.children.length && !el.text) { skip("zero size"); count--; return; }
    // (inside, it is over what its item paints)
    const over = cs.getPropertyValue("list-style-position").trim() === "inside";
    if (over) into.push(el);
    if (!el.media && !el.component) marker(e, cs, el, into);
    if (!over) into.push(el);
  };
  /** Whether a run starts beside a box on its line (an inline icon: `beside`, viewport), and where it comes back to the line's
   *  edge below it: the place in its text a line starts at (its spaces that show included, as in a text's box), or null when
   *  none does (one box holds it then). Each character read costs a layout query, slower the longer the text: only the first
   *  is read unless the run starts beside the box, then the first of each line, up to the one that comes back. */
  const wrapsUnder = (nodes: readonly PageNode[], style: PageStyle, beside: PageRect | null, rtl: boolean): { starts: boolean; back: Place | null } => {
    if (!beside) return { starts: false, back: null };
    const range = document.createRange();
    let first: PageRect | null = null, line: PageRect | null = null, back: Place | null = null, starts = false;
    // true: nothing further to read
    const read = (n: PageNode, s: PageStyle): boolean => {
      if (n.nodeType === 1) { const own = getComputedStyle(n as PageElement); return inner(n).some((c) => read(c, own)); }
      if (n.nodeType !== 3) return false;
      range.selectNodeContents(n);
      const boxes = Array.from(range.getClientRects());
      if (!boxes.length) return false;
      const v = n.nodeValue || "", { spaces } = dt.whiteSpace(s), ink: number[] = [];
      for (let i = 0; i < v.length; i++) if ((v[i] || "").trim() || (spaces && SPACE.test(v[i] || ""))) ink.push(i);
      // the first character drawn from ink[k] on
      const drawn = (k: number): { k: number; offset: number; r: PageRect } | null => {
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
      const below = (r: PageRect): boolean => !line || r.top >= line.top + line.height / 2;
      // Lines can be searched for only when each is lower than the one before and level: not in a second column, nor in
      // vertical or turned text (a line's box is taller than its characters there). Those are read character by character.
      const tall = c.r.height + 0.5;
      const level = boxes.every((r, i) => r.height <= tall && r.top >= (boxes[i - 1] || r).top);
      let start = c.k, length = 1;
      while (c) {
        if (below(c.r)) {
          line = c.r;
          if (rtl ? c.r.right > edge.right + 2 : c.r.left < edge.left - 2) { back = { node: n, offset: c.offset }; return true; }
          length = Math.max(1, c.k - start);
          start = c.k;
        }
        if (!level) { c = drawn(c.k + 1); continue; }
        // the next line's first character: between `on` (still on this line) and `past`, tried first where a line as long
        // as the last one ends, then ever further from there
        const isPast = (k: number): boolean => { const d = drawn(k); return !d || below(d.r); };
        let on: number = c.k, past = Math.min(ink.length, Math.max(c.k + 1, start + length));
        if (isPast(past)) for (let step = 1; past - step > on; step *= 2) { if (!isPast(past - step)) { on = past - step; break; } past -= step; }
        else {
          on = past;
          let step = 1;
          while (!isPast(on + step)) { on += step; step *= 2; }
          past = Math.min(ink.length, on + step);
        }
        while (past - on > 1) { const mid = (on + past) >> 1; if (isPast(mid)) past = mid; else on = mid; }
        c = drawn(past);
      }
      return false;
    };
    nodes.some((n) => read(n, style));
    return { starts, back };
  };
  /** How the page filled the lines of `nodes` (from `start`, before `to`). `less`: each line was too narrow for this much, the
   *  words on it and the one the next line begins with; were the lines wider, that word would be on the one before. `right`:
   *  where the last letter to the right ends (viewport): a space that hangs past the edge is not counted. Its first MAX_WORDS words
   *  are read, a layout query or two each (`all`: there are no more). `partly`: something else is on the first line. A line that ends
   *  at a break of its own, or inside a word, says nothing. `fit`: LineFit, for the lines' own widths (justified ones as wide as their
   *  words need); undefined when they are not all read. */
  /** …of one text (a hundred thousand of them take half a second in all). A longer one gets no room line by line, which is said. */
  const MAX_WORDS = 20000;
  const filled = (nodes: readonly PageNode[], style: PageStyle, start: Place | null, to: Place | null, partly: boolean, indent = 0): { less: number; right: number; all: boolean; fit?: LineFit } => {
    const range = document.createRange(), rtl = style.getPropertyValue("direction").trim() === "rtl";
    let on = !start, words = 0, spaced = true, ended = false, less = Infinity, right = -Infinity;
    let line: { l: number; r: number; top: number; bottom: number } | null = null;
    // the line before this one, while this one's first word is read: words that cannot be parted are one, with the padding
    // of the inline elements in it (`pad`)
    let before: number | null = null, pad = 0;
    // one space's width, and how many there are before the next word
    let space = (parseFloat(style.getPropertyValue("font-size")) || 16) / 3, gap = 1;
    // the widest line and the least width at which one takes more (LineFit). `loose`: what justifying put between this line's words;
    // `tail`: the end sides of the inline elements that closed after its last word, `opens`: the start sides of those that opened since; `again`: the sides an element around it has on every line (`rows`: when this one started; `starts`, `front`: those before its words); `upTo`: as `before`, for these
    const spread = sideOf(style).justify, dash = /\/(?![\d.,:;!?)\]}"'\u2019/\-\u0590-\u08ff]|$)|-(?![\d.,:;!?)\]}"'\u2019/\-]|$)|[\u2010\u2012-\u2014\u2026!?|}](?![.,:;!?)\]}"'\u2019/\-|]|$)|[\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]|\S(?=[\u2014\\])/;
    /** whether Figma can part `word` before its `i`th character (text-spacing.ts FIGMA_PARTS) */
    const partsAt = (word: string, i: number): boolean => word.slice(i - 1).search(dash) === 0;
    let most = 0, least = Infinity, before0 = 0, sure = !/^(vertical|sideways)/.test(style.getPropertyValue("writing-mode").trim()), loose = 0, tail = 0, opens = 0, again = 0, rows = 0, front = 0, starts = 0, upTo: number | null = null;
    /** what the last white space is in: a word beside it can be in another font */
    let blankIn = style;
    const pen = spread ? document.createElement("canvas").getContext("2d") : null;
    const plain = (s: PageStyle): number => {
      if (!pen) return space;
      pen.font = [s.getPropertyValue("font-style"), s.getPropertyValue("font-weight"), s.getPropertyValue("font-size"), s.getPropertyValue("font-family")].join(" ");
      return pen.measureText(" ").width + px(s, "letter-spacing") + px(s, "word-spacing");
    };
    const { align } = sideOf(style), whole = nodes.map((n) => n.textContent || "").join("").trim();
    const widthOf = (q: { l: number; r: number }): number => q.r - q.l - loose + (ended ? 0 : indent) + front;
    const flat = sure;
    // the narrowest word the page parts, though it need not
    let parts0 = 0;
    // the characters read that show, and the lines they are in; `above`: the one before this
    let chars = 0;
    type Row = [number, number, number, number, number?];
    const list: Row[] = [];
    let row: Row | null = null, above: Row | null = null;
    const takes = (q: Row | null, w: number, sides = 0): void => { least = Math.min(least, w + sides); if (q && (!q[2] || w < q[2])) { q[2] = w; if (sides > 0.1) q[4] = r2(sides); else if (q.length > 4) q.length = 4; } };
    const begins = (at: number, over = 0): void => { above = row; row = [at, 0, 0, over]; list.push(row); };
    const ends = (w: number): void => { most = Math.max(most, w); if (row) row[1] = Math.max(row[1], w); };
    const wordEnds = (): void => {
      if (before !== null && line) less = Math.min(less, before + line.r - line.l + pad);
      if (upTo !== null && line) takes(above, upTo + line.r - line.l + before0, tail + rows);
      before = upTo = null;
    };
    const lineEnds = (): void => { wordEnds(); if (line) ends(widthOf(line)); line = above = row = null; ended = true; spaced = true; pad = loose = tail = opens = 0; };
    // true: nothing further to read
    const read = (n: PageNode, s: PageStyle, shown: boolean): boolean => {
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
            else if (parts) { wordEnds(); spaced = true; gap = spaces ? m[0].length : 1; blankIn = s; }
            continue;
          }
          if (++words > MAX_WORDS) return true;
          const first = chars;
          if (inked) chars += m[0].length;
          range.setStart(n, at);
          range.setEnd(n, at + m[0].length);
          const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0), r = rects[0], last = rects[rects.length - 1];
          if (!r || !last) continue;
          for (const k of rects) right = Math.max(right, k.right);
          // lower, and back over the line: a subscript is only lower
          const next: boolean = line !== null && r.top >= (line.top + line.bottom) / 2 && (rtl ? r.right > line.l + 0.5 : r.left < line.r - 0.5);
          if (line && !next) {
            const between = r.left >= line.r ? r.left - line.r : line.l - r.right;
            // (less the sides of the inline elements between them)
            if (spaced && between - tail - opens > 0) space = (between - tail - opens) / gap;
            if (spaced && spread) loose += Math.max(0, between - tail - opens - plain(blankIn) * gap);
            if (spaced) pad = 0;
            line = { ...line, l: Math.min(line.l, r.left), r: Math.max(line.r, r.right) };
          } else {
            before = line && spaced && (ended || !partly) ? line.r - line.l + pad + space * gap + (ended ? 0 : indent) : null;
            if (line) {
              const wide = widthOf(line) + tail;
              ends(wide - tail);
              // (its first letter, after the line before and the space there)
              range.setEnd(n, at + ((m[0].codePointAt(0) ?? 0) > 0xffff ? 2 : 1));
              begins(first, spaced ? wide + (spread ? plain(blankIn) : space) * gap + (range.getClientRects()[0]?.width ?? 0) : 0);
              // (a word that can be parted: its first part could come up alone)
              const cut = (m[0].search(dash) + 1) % m[0].length;
              upTo = spaced ? wide + (spread ? plain(blankIn) : space) * gap : null;
              if (upTo !== null && cut > 0) { range.setEnd(n, at + cut); const w = upTo + (range.getClientRects()[0]?.width ?? 0); takes(above, w + opens); upTo = null; }
              // (the start sides of what starts the line are part of it)
              loose = -opens;
              before0 = opens;
              rows = again;
              front = starts;
            } else { if (ended) loose = -opens; front = starts; begins(first); }
            if (line) ended = true;
            if (spaced) pad = 0;
            line = { l: r.left, r: r.right, top: r.top, bottom: r.bottom };
          }
          if (rects.length > 1 && last.top >= (r.top + r.bottom) / 2) {
            // the page parts the word itself: what is after the break, up to where it can be parted again, stays below
            upTo = null;
            if (!/[-\u2010-\u2014/\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef\u00ad]|\p{Extended_Pictographic}/u.test(m[0]) && style.getPropertyValue("hyphens").trim() !== "auto") parts0 = parts0 > 0 ? Math.min(parts0, rects.reduce((w, k) => w + k.width, 0)) : rects.reduce((w, k) => w + k.width, 0);
            let top = r;
            // (one this long is not read letter by letter, and counted as parted)
            if (m[0].length > 200) { sure = false; parts0 = 0.01; } else for (let i = 1, wide = 0; i < m[0].length; i++) {
              range.setStart(n, at + i);
              range.setEnd(n, at + i + 1);
              const q = Array.from(range.getClientRects()).filter((k) => k.width > 0).pop();
              if (!q || q.top < (top.top + top.bottom) / 2) continue;
              const row = rects.filter((k) => Math.abs(k.top - top.top) < top.height / 2), had = top === r && line ? line : { l: Math.min(...row.map((k) => k.left)), r: 0 };
              wide = Math.max(...row.map((k) => k.right)) - Math.min(had.l, ...row.map((k) => k.left)) - (top === r ? loose - (ended ? 0 : indent) : 0);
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
          if (rects.length > 1) { before = null; ended = true; line = { l: last.left, r: last.right, top: last.top, bottom: last.bottom }; }
          spaced = false;
        }
        return to !== null && n === to.node;
      }
      if (n.nodeType !== 1) return false;
      const e = n as PageElement, own = getComputedStyle(e);
      if (own.getPropertyValue("display").trim() === "none") return false;
      if (e.tagName.toLowerCase() === "br") { if (on) lineEnds(); return false; }
      const all = align === "left" && !rtl && (e.textContent || "").trim() === whole;
      // (around all of a text at the left they are its box's)
      const each = !all && /clone/.test(own.getPropertyValue("box-decoration-break") + own.getPropertyValue("-webkit-box-decoration-break")) ? sidesOf(own, "left") + sidesOf(own, "right") : 0;
      opens += sidesOf(own, rtl ? "right" : "left");
      again += each;
      const front0 = starts;
      if (each) starts += sidesOf(own, rtl ? "right" : "left");
      const done = inner(e).some((c) => read(c, own, shown && !fades(own)));
      again -= each;
      starts = front0;
      for (const side of ["left", "right"]) pad += px(own, "padding-" + side) + px(own, "margin-" + side) + px(own, "border-" + side + "-width");
      tail += sidesOf(own, rtl ? "left" : "right");
      return done;
    };
    const done = nodes.some((n) => read(n, style, true));
    if (!done || words <= MAX_WORDS) lineEnds();
    return { less, right, all: words <= MAX_WORDS, ...(flat && words <= MAX_WORDS && most > 0 ? { fit: { w: r2(most), ...(sure && least < Infinity ? { next: r2(least) } : {}), ...(parts0 > 0 && parts0 < most - 0.5 ? { parted: true as const } : {}), lines: list.map(([at, w, next, over, sides]): Row => [at, r2(w), r2(next), r2(over), ...(sides ? [sides] : [])] as Row), chars } } : {}) };
  };
  /** A wrapped text's box and its room, when it is known and the page filled its lines to it (else its box as it is). `given`:
   *  the room it has beside a float (besideFloats). */
  const roomed = (e: PageElement, nodes: readonly PageNode[], style: PageStyle, start: Place | null, to: Place | null, rect: WalkRect, before: ReadonlyArray<{ rect: WalkRect }> | null, given?: LineRoom, indent = 0): { rect: WalkRect; room?: LineRoom; fit?: LineFit } => {
    const lines = filled(nodes, style, start, to, before !== null, indent);
    // spaces that are kept hang past the edge at a line's end: they are not what the lines need
    const w = r2(lines.right + scrollX - rect.x);
    const drawn = dt.whiteSpace(style).spaces && lines.all && w > 0 && w < rect.w ? { ...rect, w } : rect;
    const fit = lines.fit ? { fit: lines.fit } : {};
    if (given) return { rect: drawn, room: given, ...fit };
    const room = roomOf(e, nodes, drawn, before);
    return room && lines.less > room.w - 0.5 ? { rect: drawn, room, ...fit } : { rect, ...fit };
  };
  /** Where text-align puts a text's lines, the writing direction read into start and end; `justify` starts at that side. */
  const sideOf = (s: PageStyle): { align: "left" | "center" | "right"; justify: boolean } => {
    const a = s.getPropertyValue("text-align").trim(), rtl = s.getPropertyValue("direction").trim() === "rtl";
    if (/center/.test(a)) return { align: "center", justify: false };
    return { align: /right/.test(a) || (a === "end" ? !rtl : !/left/.test(a) && rtl) ? "right" : "left", justify: a === "justify" };
  };
  /** The room of an element's one line beside a float, when text-align places it there: not where it does in the element's box. */
  const besideFloat = (style: PageStyle, rect: WalkRect, room: LineRoom | undefined): LineRoom | null => {
    const { align } = sideOf(style);
    if (!room?.float || align === "left") return null;
    // a float it does not stand beside (under a text laid over it) does not move it
    const before = rect.x - room.x, after = room.x + room.w - rect.x - rect.w;
    return Math.abs(align === "center" ? before - after : after) <= 1.5 ? room : null;
  };
  /** An element's margin box, page coordinates; `moved`: it is drawn elsewhere than where it takes its room. null: none. */
  interface Taken { left: number; right: number; top: number; bottom: number; moved: boolean }
  const taken = new Map<PageElement, Taken | null>();
  const marginBox = (el: PageElement): Taken | null => {
    const seen = taken.get(el);
    if (seen !== undefined) return seen;
    const o = el.getBoundingClientRect(), m = getComputedStyle(el), at = (p: string): string => m.getPropertyValue(p).trim();
    const moved = ["transform", "translate", "scale", "rotate"].some((p) => !/^(none|)$/.test(at(p))) || (at("position") === "relative" && ["left", "right"].some((p) => px(m, p) !== 0));
    const box = el.getClientRects().length ? {
      left: o.left + scrollX - px(m, "margin-left"), right: o.right + scrollX + px(m, "margin-right"),
      top: o.top + scrollY - px(m, "margin-top"), bottom: o.bottom + scrollY + px(m, "margin-bottom"), moved,
    } : null;
    taken.set(el, box);
    return box;
  };
  /** The block the lines of a text of `e` are in, and its content box across (page coordinates); null: not known, or not one
   *  box (columns, vertical text, a table's own text, one drawn at another size than it is laid out). */
  interface Block { b: PageElement; s: PageStyle; r: PageRect; rtl: boolean; left: number; right: number; known: boolean }
  const blockOf = (e: PageElement): Block | null => {
    let b = e, s = getComputedStyle(e);
    while (/^(inline|contents)$/.test(s.getPropertyValue("display").trim())) {
      const up = dt.parent(b);
      if (!up) return null;
      b = up;
      s = getComputedStyle(b);
    }
    const get = (p: string): string => s.getPropertyValue(p).trim();
    const rtl = get("direction") === "rtl", r = b.getBoundingClientRect(), bl = px(s, "border-left-width"), br = px(s, "border-right-width");
    // what is left is a scroll bar's, or the box is drawn at another size than it is laid out
    const rest = r.width - bl - br - b.clientWidth * sizes.of(b), bar = rest > 1 ? rest : 0;
    const known = !/^(vertical|sideways)/.test(get("writing-mode")) && /^(auto|)$/.test(get("column-count")) && /^(auto|)$/.test(get("column-width")) && b.getClientRects().length === 1 &&
      rest >= -1 && !(bar && !/auto|scroll/.test(get("overflow-y")));
    return { b, s, r, rtl, known, left: r.left + scrollX + bl + px(s, "padding-left") + (rtl ? bar : 0), right: r.right + scrollX - br - px(s, "padding-right") - (rtl ? 0 : bar) };
  };
  /** The content boxes across of the columns the lines of a block are in, page coordinates, in their order: its own, or the parts
   *  of it that columns around it make. []: its lines are not in several. */
  const columnsOf = ({ b, s, r, rtl }: Block): Array<{ left: number; right: number }> => {
    const get = (p: string): string => s.getPropertyValue(p).trim(), edge = (side: string): number => px(s, "padding-" + side) + px(s, `border-${side}-width`);
    if (/^(vertical|sideways)/.test(get("writing-mode")) || /(flex|grid)$|^(inline|table)/.test(get("display").replace("inline-block", ""))) return [];
    const parts = Array.from(b.getClientRects()), inside = (q: PageRect): { left: number; right: number } => ({ left: q.left + scrollX + edge("left"), right: q.right + scrollX - edge("right") });
    if (parts.length > 1) return parts.map(inside);
    const count = parseInt(get("column-count"), 10), wide = parseFloat(get("column-width"));
    if (!(count > 0) && !(wide > 0)) return [];
    const { left, right } = inside(r), gap = /^(normal|)$/.test(get("column-gap")) ? parseFloat(get("font-size")) || 16 : /%/.test(get("column-gap")) ? parseFloat(get("column-gap")) / 100 * (right - left) : px(s, "column-gap");
    const fit = wide > 0 ? Math.max(1, Math.floor((right - left + gap) / (wide + gap) + 0.001)) : Infinity, n = Math.min(count > 0 ? count : Infinity, fit), w = (right - left - gap * (n - 1)) / n;
    // (more than those, past the edge, where the block's height leaves no other room)
    return Array.from({ length: Math.min(200, Math.max(n, Math.ceil((b.scrollWidth * sizes.of(b) + gap) / (w + gap)))) }, (_, i) => (rtl ? { left: right - i * (w + gap) - w, right: right - i * (w + gap) } : { left: left + i * (w + gap), right: left + i * (w + gap) + w }));
  };
  // ---- text beside floats
  /** The box whose floats the lines in `e` run beside: a float's room ends at the box that holds it (a clipped one, a cell, an
   *  item of a flex or grid box, a float), and lines in such a box do not run beside a float out of it. */
  const holders = new Map<PageElement, PageElement | null>();
  const holderOf = (e: PageElement | null): PageElement | null => {
    if (!e) return null;
    const seen = holders.get(e);
    if (seen !== undefined) return seen;
    const s = getComputedStyle(e), get = (p: string): string => s.getPropertyValue(p).trim(), up = boxAround(e);
    const holds = floats.has(e) || /absolute|fixed/.test(get("position")) || /^(flow-root|inline-|table|flex|grid)/.test(get("display")) ||
      (e !== document.body && [get("overflow-x"), get("overflow-y")].some((o) => !/^(visible|clip|)$/.test(o))) || /paint|layout|strict|content/.test(get("contain")) ||
      !/^(auto|)$/.test(get("column-count")) || !/^(auto|)$/.test(get("column-width")) || !/^(normal|)$/.test(get("align-content")) || /^(fieldset|button|input)$/.test(e.tagName.toLowerCase()) ||
      (up !== null && (/(flex|grid)$/.test(getComputedStyle(up).getPropertyValue("display").trim()) || getComputedStyle(up).getPropertyValue("writing-mode") !== s.getPropertyValue("writing-mode")));
    const out = get("display") !== "contents" && holds ? e : up ? holderOf(up) : e;
    holders.set(e, out);
    return out;
  };
  /** The room a float takes: its margin box where it is laid out, not where a transform or an offset draws it. `shape`: lines
   *  follow a shape in it. `known` false: that box could not be worked out. `of`: the float, or the element whose
   *  ::before or first letter it is. `drawn`: where it is drawn (null: nothing is). */
  interface Taking { left: number; right: number; top: number; bottom: number; side: "left" | "right"; shape: boolean; known: boolean; holder: PageElement | null; of: PageElement; drawn: { left: number; right: number; top: number; bottom: number } | null }
  const sideOfFloat = (v: string, around: PageElement | null): "left" | "right" => {
    const rtl = around !== null && getComputedStyle(around).getPropertyValue("direction").trim() === "rtl";
    return v === "right" || v === (rtl ? "inline-start" : "inline-end") ? "right" : "left";
  };
  const takingOf = (f: PageElement): Taking | null => {
    if (!f.getClientRects().length) return null;
    const s = sizes.style(f, null, true), k = sizes.of(f, true), get = (p: string): string => s.getPropertyValue(p).trim(), r = f.getBoundingClientRect(), up = boxAround(f);
    let x = r.left, y = r.top, w = r.width, h = r.height, known = /^(none|)$/.test(get("scale")) && /^(none|)$/.test(get("rotate"));
    const t = get("transform"), m = /^matrix\(([^)]*)\)$/.exec(t);
    if (m) {
      // the middle of the drawn box is that of the laid out one, moved: from it, the size and the origin, the laid out corner
      const [a = 1, b = 0, c = 0, d = 1, e = 0, g = 0] = (m[1] || "").split(",").map(parseFloat), [ox = 0, oy = 0] = get("transform-origin").split(" ").map(parseFloat);
      const more = (p: string[]): number => (get("box-sizing") === "border-box" ? 0 : p.reduce((n, k) => n + px(s, "padding-" + k) + px(s, `border-${k}-width`), 0));
      if (a !== 1 || b !== 0 || c !== 0 || d !== 1) { w = px(s, "width") + more(["left", "right"]); h = px(s, "height") + more(["top", "bottom"]); }
      const dx = w / 2 - ox, dy = h / 2 - oy;
      x = r.left + r.width / 2 - ox - (a * dx + c * dy) - e * k;
      y = r.top + r.height / 2 - oy - (b * dx + d * dy) - g * k;
    } else if (t !== "none" && t !== "") known = false;
    const by = get("translate");
    if (!/^(none|)$/.test(by)) {
      const [dx = "0px", dy = "0px"] = by.split(" "), of = (v: string, size: number): number => (/%$/.test(v) ? parseFloat(v) / 100 * size : parseFloat(v) || 0);
      x -= of(dx, w);
      y -= of(dy, h);
    }
    if (get("position") === "relative") {
      const off = (a: string, b: string): number => (get(a) !== "auto" && get(a) !== "" ? px(s, a) : -px(s, b));
      x -= off("left", "right");
      y -= off("top", "bottom");
    }
    return {
      left: x + scrollX - px(s, "margin-left"), right: x + w + scrollX + px(s, "margin-right"), top: y + scrollY - px(s, "margin-top"), bottom: y + h + scrollY + px(s, "margin-bottom"),
      side: sideOfFloat(get("float"), up), shape: !/^(none|)$/.test(get("shape-outside")), known, holder: holderOf(up), of: f,
      drawn: { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY },
    };
  };
  /** A first letter that floats by the ::first-letter rule of `rule`, itself or a block it is the first line of: its characters
   *  (with the signs beside it), its room, and its own box. One the page enlarges over several lines (initial-letter) stands
   *  like one that floats; `size`, `rect`: how it is drawn then, which its style does not say. */
  interface Cap { from: Place; to: Place; rule: PageElement; taking: Taking; size?: number; rect?: WalkRect }
  const caps = new Map<PageNode, Cap>();
  /** A first letter in the line, in a style of its own. */
  interface Head { from: Place; to: Place; rule: PageElement }
  const heads = new Map<PageNode, Head>();
  /** What the ::first-line rules change in the line that starts there, the outermost first: a style without and with the rule. */
  const firstLines = new Map<PageNode, { from: Place; rules: Array<{ own: PageStyle; line: PageStyle }> }>();
  const LOOK = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "color", "text-transform"];
  /** A pseudo-element of the element's own words is drawn otherwise than they are. */
  const otherwise = (own: PageStyle, by: PageStyle): boolean => LOOK.some((p) => by.getPropertyValue(p) !== own.getPropertyValue(p)) || !/^(none|)$/.test(by.getPropertyValue("text-decoration-line").trim());
  const FLOW = /^(block|list-item|flow-root)$/, HOLDS = /^(block|list-item|flow-root|inline-block|table-cell|table-caption)$/;
  /** The first character in the flow of `e`, and the block its line is in; null: it is not in the first line of `e`. */
  const firstOf = (e: PageElement): { from: Place; around: PageElement; block: Block } | null => {
    const firstIn = (n: PageNode): Place | null => {
      if (n.nodeType === 3) { const at = (n.nodeValue || "").search(/\S/); return at < 0 ? null : { node: n, offset: at }; }
      if (n.nodeType !== 1) return null;
      const c = n as PageElement, cs = getComputedStyle(c), assigned = assignedOf(c);
      if (c !== e && (cs.getPropertyValue("display").trim() === "none" || /absolute|fixed/.test(cs.getPropertyValue("position")))) return null;
      for (const k of c.shadowRoot ? Array.from(c.shadowRoot.childNodes) : assigned.length ? assigned : inner(c)) { const p = firstIn(k); if (p) return p; }
      return null;
    };
    const from = firstIn(e), around = from ? dt.parent(from.node as PageElement) : null, block = around ? blockOf(around) : null;
    if (!from || !around || !block) return null;
    for (let b: PageElement | null = block.b; b !== e; b = boxAround(b)) if (!b || !FLOW.test(getComputedStyle(b).getPropertyValue("display").trim())) return null;
    return { from, around, block };
  };
  const capOf = (e: PageElement): Cap | Head | null => {
    const s = getComputedStyle(e, "::first-letter"), v = s.getPropertyValue("float").trim(), own = getComputedStyle(e);
    if (!HOLDS.test(own.getPropertyValue("display").trim())) return null;
    const floating = !/^(none|)$/.test(v), [lines = NaN, sinks = lines] = s.getPropertyValue("initial-letter").trim().replace("raise", "1").split(/\s+/).map(parseFloat), initial = !floating && lines > 1;
    if (!floating && !initial && !otherwise(own, s) && !["left", "right"].some((k) => sidesOf(s, k as "left") !== 0)) return null;
    const at = firstOf(e);
    if (!at) return null;
    const { from, around, block } = at;
    // Chromium draws the letter, with the signs beside it, as a box of its own; without one the first box is the line
    const text = from.node.nodeValue || "", range = document.createRange();
    const boxes = (a: number, z: number): PageRect[] => { range.setStart(from.node, a); range.setEnd(from.node, z); return Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0); };
    const [r] = boxes(from.offset, text.length);
    if (!r) return null;
    // (two boxes where signs run the other way, in right-to-left text: then it is what is as high)
    const sized = s.getPropertyValue("font-size") !== getComputedStyle(around).getPropertyValue("font-size");
    let left = r.left, right = r.right;
    let end = from.offset;
    for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text.slice(from.offset, from.offset + 80))) {
      const [q] = boxes(end, end + segment.length);
      if (q && (q.top !== r.top || q.height !== r.height || (!sized && (q.right > r.right + 0.5 || q.left < r.left - 0.5)))) break;
      if (q) { left = Math.min(left, q.left); right = Math.max(right, q.right); }
      end += segment.length;
    }
    const letters = text.slice(from.offset, end).trimEnd();
    end = from.offset + letters.length;
    if (Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(letters.replace(/[\p{P}\s]/gu, ""))).length > 1) return null;
    // the rule draws no letter where something else is first on the line (an icon, a rule, an empty block), or an inner rule
    // undoes it: the letter is not as high as the rule's font then
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) return null;
    const penOf = (of: PageStyle, size: string): void => { pen.font = [of.getPropertyValue("font-style"), of.getPropertyValue("font-weight"), size, of.getPropertyValue("font-family")].join(" "); };
    const upper = s.getPropertyValue("text-transform").trim() === "uppercase" ? letters.toUpperCase() : letters;
    if (initial) {
      // its capitals reach from the first of its lines to the baseline of the last; its ink starts at the edge
      // (measured under 256 px: over it Chromium on Linux says a letter's bounds in 64ths of its size)
      const capital = (of: PageStyle): number => { penOf(of, "250px"); return (pen.measureText("H").actualBoundingBoxAscent ?? 179) / 250; };
      const [beside] = boxes(end, text.length), lh = px(block.s, "line-height") || (beside ?? r).height, size = ((lines - 1) * lh + px(block.s, "font-size") * capital(block.s)) / capital(s);
      penOf(block.s, block.s.getPropertyValue("font-size"));
      const plain = pen.measureText("H"), rise = Math.round(plain.fontBoundingBoxAscent ?? 0), high = rise + Math.round(plain.fontBoundingBoxDescent ?? 0);
      const lineTop = beside ? beside.top - Math.floor((lh - high) / 2) : block.r.top + px(block.s, "border-top-width") + px(block.s, "padding-top");
      const base = lineTop + Math.floor((lh - high) / 2) + rise + (Math.max(1, Math.floor(sinks)) - 1) * lh;
      penOf(s, `${size}px`);
      const m = pen.measureText(upper), ink = { left: -(m.actualBoundingBoxLeft ?? 0), right: m.actualBoundingBoxRight ?? m.width };
      if (Math.abs(ink.right - ink.left - r.width) > 2) return null;
      const drawn = { left: r.left + ink.left + scrollX, right: r.left + ink.right + scrollX, top: base - (m.actualBoundingBoxAscent ?? size) + scrollY, bottom: base + scrollY };
      return {
        from, to: { node: from.node, offset: end }, rule: e, size: r2(size), rect: { x: r2(r.left + scrollX), y: r2(base - (m.fontBoundingBoxAscent ?? size) + scrollY), w: r2(m.width), h: r2((m.fontBoundingBoxAscent ?? size) + (m.fontBoundingBoxDescent ?? 0)) },
        taking: { left: drawn.left - sidesOf(s, "left"), right: drawn.right + sidesOf(s, "right"), top: lineTop + scrollY, bottom: lineTop + Math.max(1, Math.floor(sinks)) * lh + scrollY, side: block.rtl ? "right" : "left", shape: false, known: true, holder: holderOf(block.b), of: block.b, drawn },
      };
    }
    penOf(s, s.getPropertyValue("font-size"));
    const m = pen.measureText(text.slice(from.offset, end));
    if (Math.abs(Math.round(m.fontBoundingBoxAscent ?? 0) + Math.round(m.fontBoundingBoxDescent ?? 0) - r.height) > 2) return null;
    if (!floating) return { from, to: { node: from.node, offset: end }, rule: e };
    const edge = (side: string): number => px(s, "padding-" + side) + px(s, `border-${side}-width`);
    const high = parseFloat(s.getPropertyValue("line-height")) || r.height, y = r.top + scrollY - Math.floor((high - r.height) / 2);
    const box = { left: left + scrollX - edge("left"), right: right + scrollX + edge("right"), top: y - edge("top"), bottom: y + high + edge("bottom") };
    return {
      from, to: { node: from.node, offset: end }, rule: e,
      taking: { left: box.left - px(s, "margin-left"), right: box.right + px(s, "margin-right"), top: box.top - px(s, "margin-top"), bottom: box.bottom + px(s, "margin-bottom"), side: sideOfFloat(v, block.b), shape: false, known: true, holder: holderOf(block.b), of: block.b, drawn: box },
    };
  };
  /** Where the second line of a text starts: the first character lower than the line that starts at `start`, and back over it. */
  const secondLine = (nodes: readonly PageNode[], style: PageStyle, start: Place | null): Place | null => {
    const range = document.createRange(), rtl = style.getPropertyValue("direction").trim() === "rtl";
    let on = !start, last: PageRect | null = null, broke = false, out: Place | null = null;
    const read = (n: PageNode, s: PageStyle): boolean => {
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", { breaks } = dt.whiteSpace(s);
        for (let i = 0; i < v.length; i++) {
          if (start && n === start.node && i >= start.offset) on = true;
          if (!on) continue;
          if (breaks && v[i] === "\n") { broke = true; continue; }
          if (!(v[i] || "").trim()) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const r = Array.from(range.getClientRects()).filter((q) => q.width > 0).pop();
          if (!r) continue;
          if (broke || (last && (r.top + r.bottom) / 2 > last.bottom - 1 && (rtl || last.right - r.left > Math.min(r.width, last.width) / 2))) { out = { node: n, offset: i }; return true; }
          if (!last || r.bottom >= last.bottom || r.left > last.left) last = { ...r, left: r.left, right: r.right, top: r.top, bottom: Math.max(r.bottom, last && r.left > last.left ? Math.min(last.bottom, r.bottom + 1) : r.bottom), width: r.width, height: r.height };
        }
        return false;
      }
      if (n.nodeType !== 1) return false;
      const own = getComputedStyle(n as PageElement);
      if (own.getPropertyValue("display").trim() === "none") return false;
      if ((n as PageElement).tagName.toLowerCase() === "br") { if (on) broke = true; return false; }
      return inner(n).some((c) => read(c, own));
    };
    nodes.some((n) => read(n, style));
    return out;
  };
  /** The first line's indent of a text of `e` that starts at `start`. `by`: text-indent's, px, when it is in its block's first
   *  line; `lead`: what is before its first letter there (the padding of an inline element, a word that does not show).
   *  `inText`: a text in Figma can have it (an indent of its paragraph, to the right of where its lines start); otherwise the
   *  first line is a text of its own. */
  interface Indent { by: number; lead: number; inText: boolean }
  const indentOf = (e: PageElement, nodes: readonly PageNode[], style: PageStyle, start: Place, gap: boolean): Indent => {
    const block = blockOf(e), { align } = sideOf(style), rtl = style.getPropertyValue("direction").trim() === "rtl", none = { by: 0, lead: 0, inText: false };
    if (!block || gap) return none;
    const set = block.s.getPropertyValue("text-indent").trim(), first = /^0(px|%)?$|^$/.test(set) ? null : firstOf(block.b);
    let by = 0;
    // (only the first line of the block has it, not one after a block or an icon in it)
    if (first && nodes.some((n) => n === first.from.node || (n.nodeType === 1 && dt.within(dt.parent(first.from.node as PageElement), n as PageElement))) && !leadsWithBox(block.b, first.from.node))
      for (const [, sign = "", n = "0", unit] of set.matchAll(/(- |-)?([\d.]+)(px|%)/g)) by += (sign ? -1 : 1) * (unit === "%" ? parseFloat(n) / 100 * (block.right - block.left) : parseFloat(n));
    // where its first letter is, from where the line starts
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(start.node, start.offset + 1);
    const letter = Array.from(range.getClientRects()).filter((q) => q.width > 0).pop();
    let lead = 0;
    if (letter) for (const n of nodes) {
      if (n.nodeType !== 3 && n.nodeType !== 1) continue;
      const s = n.nodeType === 1 ? getComputedStyle(n as PageElement) : null;
      if (s && /absolute|fixed/.test(s.getPropertyValue("position"))) continue;
      if (n.nodeType === 3) range.selectNodeContents(n);
      const all = Array.from(n.nodeType === 1 ? (n as PageElement).getClientRects() : range.getClientRects()).filter((q) => q.height > 0 && (q.width > 0 || n.nodeType === 1)), [r] = all;
      if (!r) continue;
      if (Math.min(r.bottom, letter.bottom) - Math.max(r.top, letter.top) > 1) {
        // (words of both directions: neither the first letter nor the first box is where the line starts, the outermost is)
        const row = (list: PageRect[]): PageRect[] => list.filter((q) => q.width > 0 && Math.min(q.bottom, letter.bottom) - Math.max(q.top, letter.top) > Math.min(q.height, letter.height) / 2);
        range.setStart(start.node, start.offset);
        range.setEnd(start.node, (start.node.nodeValue || "").length);
        const words = row(Array.from(range.getClientRects())), first = rtl ? Math.max(letter.right, ...words.map((q) => q.right)) : Math.min(letter.left, ...words.map((q) => q.left));
        lead = rtl ? Math.max(r.right, ...row(all).map((q) => q.right)) + (s ? px(s, "margin-right") : 0) - first : first - Math.min(r.left, ...row(all).map((q) => q.left)) + (s ? px(s, "margin-left") : 0);
      }
      break;
    }
    // (a list's bullet or number inside the item is before it too)
    if (letter && block.known && block.s.getPropertyValue("display").trim() === "list-item" && block.s.getPropertyValue("list-style-position").trim() === "inside" && firstOf(block.b)?.from.node === start.node && !leadsWithBox(block.b, start.node)) lead = beforeLine(block.b, block.s, letter, block.left - scrollX, block.right - scrollX) - by;
    const head = heads.get(start.node);
    if (head && head.from.offset === start.offset) lead += sidesOf(getComputedStyle(head.rule, "::first-letter"), rtl ? "right" : "left");
    lead = Math.abs(lead) > 0.1 ? lead : 0;
    return { by, lead, inText: by + lead > 0 && align === "left" && !rtl };
  };
  /** …as a part of it says it. */
  const leadOf = (i: Indent): Pick<Part, "indent" | "lead"> => (i.inText ? { indent: r2(i.by + i.lead), lead: i.lead } : { lead: i.lead });
  /** Something without letters stands before the first of them in a block (a picture, an icon, an empty box). */
  const leadsWithBox = (b: PageElement, first: PageNode): boolean => {
    let found: boolean | null = null;
    const read = (n: PageNode): void => {
      if (found !== null) return;
      if (n === first) { found = false; return; }
      if (n.nodeType !== 1) return;
      const c = n as PageElement, s = getComputedStyle(c), display = s.getPropertyValue("display").trim();
      if (display === "none" || /absolute|fixed/.test(s.getPropertyValue("position"))) return;
      if (REPLACED.test(c.tagName.toLowerCase()) || /^inline-/.test(display)) { found = true; return; }
      for (const k of inner(c)) read(k);
    };
    for (const n of inner(b)) read(n);
    return found === true;
  };
  /** The room every float of the page takes, read once, when a text first asks. A ::before that floats has its size in its style,
   *  and stands at the start of its element's content, beside the floats already there. */
  let takings: Taking[] | null = null;
  const takingAll = (): Taking[] => {
    if (takings) return takings;
    const out: Taking[] = [];
    for (const e of everything(document)) {
      const t = floats.has(e) ? takingOf(e) : null;
      if (t) out.push(t);
      // (a rule on an inner block wins over one on a block around it)
      const cap = capOf(e);
      if (cap) { if ("taking" in cap) caps.set(cap.from.node, cap); else { caps.delete(cap.from.node); heads.set(cap.from.node, cap); } }
      const plain = getComputedStyle(e), line = getComputedStyle(e, "::first-line"), at = HOLDS.test(plain.getPropertyValue("display").trim()) && otherwise(plain, line) ? firstOf(e) : null;
      if (at) firstLines.set(at.from.node, { from: at.from, rules: [...(firstLines.get(at.from.node)?.rules ?? []), { own: plain, line }] });
      const p = getComputedStyle(e, "::before"), get = (k: string): string => p.getPropertyValue(k).trim();
      if (/^(none|)$/.test(get("float")) || /^(none|normal|)$/.test(get("content")) || get("display") === "none" || /absolute|fixed/.test(get("position")) || !e.getClientRects().length) continue;
      const s = getComputedStyle(e);
      if (/(flex|grid)$/.test(s.getPropertyValue("display").trim())) continue;
      const all = (kind: "width" | "height", a: string, z: string): number => [a, z].reduce((n, k) => n + px(p, "margin-" + k) + (get("box-sizing") === "border-box" ? 0 : px(p, "padding-" + k) + px(p, "border-" + k + "-width")), px(p, kind));
      const w = all("width", "left", "right"), h = all("height", "top", "bottom"), side = sideOfFloat(get("float"), e), holder = holderOf(e), r = e.getBoundingClientRect();
      if (w <= 0.5 || h <= 0.5) continue;
      const top = r.top + scrollY + px(s, "border-top-width") + px(s, "padding-top");
      let left = r.left + scrollX + px(s, "border-left-width") + px(s, "padding-left"), right = r.right + scrollX - px(s, "border-right-width") - px(s, "padding-right");
      for (const o of out) if (o.holder === holder && o.top <= top && o.bottom > top + 0.5 && o.right > left && o.left < right) { if (o.side === "left") left = o.right; else right = o.left; }
      out.push({ ...(side === "left" ? { left, right: left + w } : { left: right - w, right }), top, bottom: top + h, side, shape: !/^(none|)$/.test(get("shape-outside")), known: true, holder, of: e, drawn: null });
    }
    for (const [n, cap] of caps) { heads.delete(n); out.push(cap.taking); }
    return (takings = out);
  };
  /** A part of a text: from one place to another, the room its lines have. `spread`: a justified line ends it that is not the
   *  text's last. `hyphen`, `hyphened`: a hyphen the page puts in is drawn at its end, or before its start. `letter`: it is the text's first letter, a float by its ::first-letter style. */
  interface Part { from: Place; to: Place | null; room?: LineRoom; indent?: number; lead?: number; spread?: true; letter?: Cap; over?: true; hyphen?: true; hyphened?: true }
  /** The text of `nodes` (`e`'s, `style` its style) from `start` up to `to`, divided where floats beside its lines leave them
   *  another width: a Figma text has one. So does an `indent` its paragraph cannot have, and lines the page did not fill (balanced
   *  ones) or ends with a hyphen it puts in: a width that breaks them alike, or a text for each. Lines stay together while one box breaks them as the page does. null: no float is
   *  beside it. `unsure`: one is, and what room it takes is not known. `over`: the page draws it over one. `gap`: it starts beside a box on its line. */
  const besideFloats = (e: PageElement, nodes: readonly PageNode[], style: PageStyle, start: Place, to: Place | null, gap = false, indent: Indent = { by: 0, lead: 0, inText: false }): { parts: Part[]; unsure?: true; over?: true } | null => {
    const block = blockOf(e);
    if (!block || /(flex|grid)$|^(inline-)?table$|^table-(row|column|header|footer)/.test(block.s.getPropertyValue("display").trim())) return null;
    const all = takingAll(), cap = caps.get(start.node), letter = cap && startOf(nodes, style, start, true)?.offset === cap.from.offset ? cap : undefined;
    const even = /balance|pretty/.test(style.getPropertyValue("text-wrap-style") + " " + style.getPropertyValue("text-wrap")), aside = !indent.inText && Math.abs(indent.by) > 0.25;
    const breaks = style.getPropertyValue("hyphens").trim() === "auto" || (style.getPropertyValue("hyphens").trim() !== "none" && nodes.some((n) => (n.textContent || "").includes("\u00ad")));
    const unseen = nodes.some((n) => n.nodeType === 1 && [n as PageElement, ...Array.from((n as PageElement).querySelectorAll("*"))].some((c) => (c.textContent || "").trim() !== "" && (!visible(getComputedStyle(c)) || fades(getComputedStyle(c))))), alone = even || aside || breaks || unseen;
    // (lines in several columns have a width and a place in each)
    const columns = block.known ? [] : columnsOf(block), colAt = (q: PageRect): number => { const mid = (q.left + q.right) / 2 + scrollX; return columns.length ? columns.findIndex((c) => mid > c.left - 1 && mid < c.right + 1) : 0; };
    if (!all.length && !alone && !columns.length) return null;
    const range = document.createRange(), holder = holderOf(block.b);
    const box = rangeBox(nodes, style, start, to);
    if (!box) return null;
    const lh = Math.max(parseFloat(style.getPropertyValue("line-height")) || 0, parseFloat(block.s.getPropertyValue("line-height")) || 0);
    const near = all.filter((f) => f.holder === holder && f.right > f.left + 0.25 && f.right > block.left + 0.25 && f.left < block.right - 0.25 && f.top < box.rect.y + box.rect.h + lh && f.bottom > box.rect.y - lh);
    // …and those it may be drawn over
    const laid = all.flatMap((f) => (f.holder === holder && f.drawn && f.drawn.right > box.rect.x + 1 && f.drawn.left < box.rect.x + box.rect.w - 1 && f.drawn.bottom > box.rect.y + 1 && f.drawn.top < box.rect.y + box.rect.h - 1 ? [f.drawn] : []));
    if (!near.length && !laid.length && !(alone && block.known) && !columns.length) return null;
    if (columns.length && near.length) return { parts: [], unsure: true };
    if ((!block.known && !columns.length) || near.some((f) => !f.known)) return near.some((f) => f.top < box.rect.y + box.rect.h && f.bottom > box.rect.y) ? { parts: [], unsure: true } : { parts: [] };

    // its characters in order (white space that does not show: only that there is some, and the line breaks in it), and their boxes
    interface Char { place: Place; c: string; gap: boolean; breaks: number;
      /** (absent: it does) */
      shown?: false }
    const chars: Char[] = [], rects: PageRect[] = [];
    let on = false, done = false, blank = true, ended = 0;
    const read = (n: PageNode, s: PageStyle, seen: boolean): void => {
      if (done) return;
      if (n.nodeType === 3) {
        const v = n.nodeValue || "", ws = dt.whiteSpace(s), inked = seen && visible(s), from = n === start.node ? (letter ? letter.to.offset : start.offset) : 0, end = to && n === to.node ? to.offset : v.length;
        if (n === start.node) on = true;
        if (!on) return;
        for (let i = from; i < end; i++) {
          const c = v[i] || "";
          if (ws.breaks && c === "\n") { ended++; blank = true; continue; }
          const space = /[ \t\n\r\f]/.test(c);
          if (!space || ws.spaces) { chars.push({ place: { node: n, offset: i }, c, gap: blank, breaks: ended, ...(inked ? {} : { shown: false as const }) }); ended = 0; }
          blank = space;
        }
        range.setStart(n, from);
        range.setEnd(n, end);
        rects.push(...Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0));
        if (to && n === to.node) done = true;
        return;
      }
      if (n.nodeType !== 1) return;
      const own = getComputedStyle(n as PageElement);
      if (own.getPropertyValue("display").trim() === "none") return;
      if ((n as PageElement).tagName.toLowerCase() === "br") { if (on) { ended++; blank = true; } return; }
      for (const c of inner(n)) read(c, own, seen && !fades(own));
    };
    for (const n of nodes) read(n, style, true);
    const known = new Map<number, PageRect | null>();
    // (the first letter after a hyphen the page puts in has the hyphen's box too, on the line above: its own is the last)
    const hyphens = new Set<number>();
    const rectAt = (k: number): PageRect | null => {
      const seen = known.get(k), at = chars[k];
      if (seen !== undefined || !at) return seen ?? null;
      range.setStart(at.place.node, at.place.offset);
      range.setEnd(at.place.node, at.place.offset + 1);
      const own = Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0), r = own[own.length - 1] ?? null;
      if (r && own[0] && own[0].bottom <= (r.top + r.bottom) / 2) hyphens.add(k);
      known.set(k, r);
      return r;
    };
    const parts: Part[] = letter ? [{ from: start, to: letter.to, letter }] : [];
    // the lines: where each starts and ends, its box down the page
    interface Line { l: number; r: number; top: number; h: number; mid: number; col: number }
    const lines: Line[] = [];
    for (const q of rects) {
      const last = lines[lines.length - 1], mid = (q.top + q.bottom) / 2, col = colAt(q);
      if (last && col === last.col && mid < last.top + last.h && mid > last.top) {
        last.l = Math.min(last.l, q.left);
        last.r = Math.max(last.r, q.right);
        if (q.height > last.h) { last.top = q.top; last.h = q.height; last.mid = mid; }
      } else lines.push({ l: q.left, r: q.right, top: q.top, h: q.height, mid, col });
    }
    const [line0] = lines;
    if (!line0 || !chars.length) return parts.length ? { parts } : null;
    if (lines.some((q) => q.col < 0)) return { parts: [], unsure: true };
    // (a line higher than the others has bigger words in it: that is its box then)
    const usual = Math.min(...lines.map((q) => q.h));
    const boxOf = (q: Line): { top: number; bottom: number } => {
      const high = lh && q.h < usual + 1 ? lh : Math.max(lh, q.h), top = q.top + scrollY - Math.floor((high - q.h) / 2);
      return { top, bottom: top + high };
    };
    const spaces = dt.whiteSpace(style).spaces, { align, justify } = sideOf(style), LAST = lines.length - 1;
    /** the first character of a line: the first whose middle is nearer to it than to the one before */
    const startAt = (i: number): number => {
      const a = lines[i - 1], z = lines[i];
      if (!a || !z) return 0;
      const edge = (a.mid + z.mid) / 2;
      let lo = 0, hi = chars.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        let k = m, q = rectAt(k);
        while (!q && k < hi - 1) q = rectAt(++k);
        const col = q ? colAt(q) : 0;
        if (q && (a.col === z.col && col === a.col ? (q.top + q.bottom) / 2 < edge : col < z.col)) lo = k + 1; else hi = m;
      }
      return Math.min(lo, chars.length - 1);
    };
    // the room of each line; null: it follows a shape, each line its own
    interface Room { lo: number; hi: number; shape: boolean }
    let touched = false;
    const rooms = lines.map((q, i): Room => {
      const down = boxOf(q), l = q.l + scrollX, r = q.r + scrollX, col = columns[q.col], room: Room = { lo: col?.left ?? block.left, hi: col?.right ?? block.right, shape: false };
      if (col) touched = true;
      for (const f of near) {
        if (f.top >= down.bottom - 0.25 || f.bottom <= down.top + 0.25) continue;
        // (one the line runs over is not in its way: a text laid over it)
        if (f.shape) { room.shape = touched = true; }
        else if (f.side === "left" && f.right <= l + 1) { room.lo = Math.max(room.lo, f.right); touched = true; }
        else if (f.side === "right" && (f.left >= r - 1 || (spaces && f.left > l))) { room.hi = Math.min(room.hi, f.left); touched = true; }
      }
      if (i === 0 && aside) { if (block.rtl) room.hi -= indent.by; else room.lo += indent.by; touched = true; }
      return room;
    });
    if (even) touched = true;
    // words that do not show take the start of a line: no text in Figma starts one as far in and still breaks where the page does
    if (block.known && !block.rtl && align === "left") for (const [i, q] of lines.entries()) {
      if (i === 0 || !chars[startAt(i)]?.gap || chars[startAt(i)]?.breaks) continue;
      let k = startAt(i);
      const mid = (p: PageRect | null): boolean => p !== null && (p.top + p.bottom) / 2 > q.top && (p.top + p.bottom) / 2 < q.top + q.h;
      if (chars[k]?.shown !== false) continue;
      while (k < chars.length && (chars[k]?.shown === false || !(chars[k]?.c ?? "").trim())) k++;
      const r = rectAt(k), room = rooms[i];
      if (r && mid(r) && room) { room.lo = r2(r.left + scrollX); touched = true; }
    }
    // beside an icon that is as high as they are, the lines start after it
    if (gap) for (const [i, room] of rooms.entries()) { const own = lines.filter((q) => q.col === lines[i]?.col); if (align === "right") room.hi = Math.min(room.hi, Math.max(...own.map((q) => q.r)) + scrollX); else room.lo = Math.max(room.lo, Math.min(...own.map((q) => q.l)) + scrollX); }
    // a line pushed down below a float (a wide word, a clear), with nothing beside the space over it
    const pushed = lines.map((q, i) => {
      const a = lines[i - 1];
      if (!a) return false;
      const from = boxOf(a).bottom, down = boxOf(q).top;
      if (down - from <= 1.5 || !near.some((f) => f.top < down - 0.25 && f.bottom > from + 0.25)) return false;
      return down - from - Math.max(0, (chars[startAt(i)]?.breaks ?? 0) - 1) * (lh || q.h) > 1.5;
    });
    const over = lines.map((q) => laid.some((f) => Math.min(f.right, q.r + scrollX) - Math.max(f.left, q.l + scrollX) > 1 && Math.min(f.bottom, q.top + q.h + scrollY, boxOf(q).bottom) - Math.max(f.top, q.top + scrollY, boxOf(q).top) > 1));
    const crossed = (from: number, end: number): { over?: true } => (over.slice(from, end).includes(true) ? { over: true } : {});
    /** A hyphen the page put in ends the line before this one. */
    const parted = (i: number): boolean => { const k = startAt(i); rectAt(k); return hyphens.has(k); };
    if (breaks && !touched) touched = lines.some((_, i) => i > 0 && parted(i));
    if (!touched && !pushed.includes(true)) return parts.length ? { parts: [...parts, { from: (chars[0] as Char).place, to, ...crossed(0, lines.length) }] } : { parts: [], ...crossed(0, lines.length) };

    /** How wide a line is from where its lines start (centred: by itself). */
    const reach = (i: number): number => {
      const q = lines[i], room = rooms[i];
      return !q || !room ? 0 : align === "center" ? q.r - q.l : align === "right" ? room.hi - q.l - scrollX : q.r + scrollX - room.lo;
    };
    /** The line is too narrow for this much: what is on it and the first of the next one. A line that ends at a break has no such limit. */
    const less = (i: number): number => {
      const k = startAt(i + 1), at = chars[k], q = rectAt(k);
      if (i >= LAST || !at || at.breaks) return Infinity;
      if (!q) return reach(i);
      let j = k;
      if (at.gap) while (j + 1 < chars.length && !chars[j + 1]?.gap && !chars[j + 1]?.breaks && !/[-\u2010-\u2014/\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]/.test(chars[j]?.c ?? "")) j++;
      const z = rectAt(j) ?? q, whole = Math.abs(z.top - q.top) <= q.height / 2 ? Math.max(z.right, q.right) - Math.min(z.left, q.left) : lines[i + 1] ? (lines[i + 1] as Line).r - (lines[i + 1] as Line).l : q.width;
      return reach(i) + whole + (at.gap ? 0.2 * (parseFloat(style.getPropertyValue("font-size")) || 16) : 0);
    };
    interface Group { from: number; end: number; lo: number; hi: number; shape: boolean }
    const groups: Group[] = [];
    const wide = (g: { lo: number; hi: number }): number => g.hi - g.lo;
    for (const [i, room] of rooms.entries()) {
      const g = groups[groups.length - 1];
      const same = g && !g.shape && !room.shape && !pushed[i] && Math.abs(g.lo - room.lo) < 0.5 && Math.abs(g.hi - room.hi) < 0.5;
      if (g && same) g.end = i + 1; else groups.push({ from: i, end: i + 1, ...room });
    }
    // two widths one box can have: the wider one, where the narrower lines would take no word more in it, and start where they do
    const joined: Group[] = [];
    for (const g of groups) {
      const a = joined[joined.length - 1];
      const one = (): boolean => {
        if (!a || a.shape || g.shape || pushed[g.from]) return false;
        const big = wide(a) >= wide(g) ? a : g, small = big === a ? g : a;
        if (small.end - small.from > 60) return false;
        if (Math.abs(align === "center" ? a.lo + a.hi - g.lo - g.hi : align === "right" ? a.hi - g.hi : a.lo - g.lo) >= 0.5) return false;
        for (let i = small.from; i < small.end; i++) if (!(justify ? less(i) === Infinity : less(i) > wide(big) + 2)) return false;
        return true;
      };
      if (a && one()) { if (wide(g) > wide(a)) { a.lo = g.lo; a.hi = g.hi; } a.end = g.end; } else joined.push({ ...g });
    }
    // lines the page did not fill (balanced ones): a width that breaks them alike, or each by itself
    const out = joined.flatMap((g): Group[] => {
      if (g.shape || g.end - g.from < 2 || g.end - g.from > 60) return [g];
      const need = Array.from({ length: g.end - g.from - 1 }, (_, i) => less(g.from + i)), least = Math.min(...need);
      if (least >= wide(g) - 0.5) return [g];
      const most = Math.max(...Array.from({ length: g.end - g.from }, (_, i) => reach(g.from + i)));
      if (least - most < 1.5) return Array.from({ length: g.end - g.from }, (_, i) => ({ ...g, from: g.from + i, end: g.from + i + 1 }));
      const w = (least + most) / 2, mid = (g.lo + g.hi) / 2;
      return [{ ...g, ...(align === "center" ? { lo: mid - w / 2, hi: mid + w / 2 } : align === "right" ? { lo: g.hi - w } : { hi: g.lo + w }) }];
    });
    // a word the page parts with a hyphen: Figma puts none in, and would keep the word whole on one line, one line more than the
    // part has room for. Its line ends a text
    if (out.length > 1 || letter || breaks) for (let k = 0; k < out.length; k++) {
      const g = out[k] as Group;
      for (let i = g.from + 1; i < g.end; i++) if (parted(i)) { out.splice(k, 1, { ...g, end: i }, { ...g, from: i }); break; }
    }
    const places = out.map((g) => (chars[startAt(g.from)] as Char).place);
    for (const [i, g] of out.entries()) {
      const room: LineRoom = { x: r2(g.lo), w: r2(wide(g)), ...(g.lo > block.left + 0.5 || g.hi < block.right - 0.5 ? { float: true as const } : {}) };
      parts.push({ from: places[i] as Place, to: places[i + 1] ?? to, ...(g.shape ? {} : { room }), ...(justify && i < out.length - 1 && less(g.end - 1) !== Infinity ? { spread: true as const } : {}), ...(i < out.length - 1 && parted(g.end) ? { hyphen: true as const } : {}), ...(i > 0 && parted(g.from) ? { hyphened: true as const } : {}), ...crossed(g.from, g.end) });
    }
    // the first line's own indent goes with it (a first letter that floats has none)
    const lead = parts.find((q) => !q.letter);
    if (lead) Object.assign(lead, leadOf(indent));
    return { parts };
  };
  /** The space the lines of a text of `e` have across (`rect`: the text's box, page coordinates), no float beside it: the content
   *  box of the block it is in, and in a flex row or a grid its own item's part. A text's own box is only as wide as its widest
   *  line. `before`: what lies before it on its first line, when it starts beside a box there; that takes its part of the line.
   *  null where the room is not known, or the page does not fill its lines (columns, balanced or vertical text, a transform).
   *  `text`: the text's own nodes. */
  const roomOf = (e: PageElement, text: readonly PageNode[], rect: WalkRect, before: ReadonlyArray<{ rect: WalkRect }> | null): LineRoom | null => {
    const block = blockOf(e);
    if (!block || !block.known) return null;
    const { b, s, rtl } = block, get = (p: string): string => s.getPropertyValue(p).trim(), display = get("display");
    const even = /balance|pretty/.test(get("text-wrap-style") + " " + get("text-wrap"));
    if (even) return null;
    let { left, right } = block;
    const end = rect.x + rect.w;
    let known = true;
    // something beside the lines: the room ends there. Beside only some of them, or in their way: not one room
    const beside = (el: PageElement, gap: number, everyLine: boolean): void => {
      const o = marginBox(el);
      if (!o || (!everyLine && (o.top >= rect.y + rect.h - 0.5 || o.bottom <= rect.y + 0.5))) return;
      if (o.moved) { known = false; return; }
      const from = o.left - gap, to = o.right + gap;
      if (to <= left || from >= right) return;
      if (to <= rect.x + 1) left = to;
      else if (from >= end - 1) right = from;
      else known = false;
    };
    // a table's own text is in a cell of its own, which is no element
    if (/^(inline-)?table$|^table-(row|column|header|footer)/.test(display)) return null;
    const flex = /flex$/.test(display), grid = /grid$/.test(display), across = flex && /^row/.test(get("flex-direction"));
    if (flex && !across && get("flex-wrap") !== "nowrap") return null;
    if (across) {
      // what a slot or a shadow root shows is not among its children
      if (flatElsewhere(b) || Array.from(b.children).some((c) => c.tagName.toLowerCase() === "slot")) return null;
      const wraps = get("flex-wrap") !== "nowrap";
      const items = (p: PageElement): void => {
        for (const c of Array.from(p.children)) {
          const cs = getComputedStyle(c);
          if (cs.getPropertyValue("display").trim() === "contents") items(c);
          else if (c !== e && !c.contains(e) && !/absolute|fixed/.test(cs.getPropertyValue("position"))) beside(c, px(s, "column-gap"), !wraps);
        }
      };
      items(b);
      // another text of the row, no element between the two: where its item ends is not known
      const range = document.createRange();
      for (const n of Array.from(b.childNodes)) {
        if (n.nodeType !== 3 || !(n.nodeValue || "").trim() || text.includes(n)) continue;
        range.selectNodeContents(n);
        const o = range.getBoundingClientRect();
        if (o.width > 0 && o.right + scrollX > left + 0.5 && o.left + scrollX < right - 0.5) return null;
      }
    } else if (grid) {
      // the column it is in
      const tracks = get("grid-template-columns").split(/\s+/).map((t) => (/^[\d.]+px$/.test(t) ? parseFloat(t) : NaN)), gap = px(s, "column-gap");
      const total = tracks.reduce((a, t) => a + t, 0) + gap * (tracks.length - 1);
      if (!(Math.abs(total - (right - left)) <= 1 || /^(normal|start|flex-start|stretch)$/.test(get("justify-content")))) return null;
      let at = rtl ? right : left, column: LineRoom | null = null;
      for (const t of tracks) {
        const x = rtl ? at - t : at;
        if (rect.x >= x - 1 && end <= x + t + 1) column = { x, w: t };
        at += rtl ? -t - gap : t + gap;
      }
      if (!column) return null;
      left = column.x;
      right = column.x + column.w;
    }
    // a pseudo-element cannot be measured: on its side the room ends at the text
    for (const pseudo of ["::before", "::after"]) {
      const p = getComputedStyle(b, pseudo), side = p.getPropertyValue("float").trim();
      if (/^(none|normal|)$/.test(p.getPropertyValue("content").trim()) || p.getPropertyValue("display").trim() === "none" || /absolute|fixed/.test(p.getPropertyValue("position"))) continue;
      // (one that floats before the text is besideFloats')
      if (!flex && !grid && pseudo === "::before" && /left|right|inline/.test(side)) continue;
      const first = (pseudo === "::before") !== rtl !== (across && /reverse/.test(get("flex-direction")));
      if (across || grid ? first : /left|inline-start/.test(side)) left = Math.max(left, rect.x);
      else if (across || grid || side !== "none") right = Math.min(right, end);
    }
    if (before) {
      const line = before.map((o) => o.rect).filter((o) => o.y + o.h > rect.y + 1);
      if (rtl) right = Math.min(right, end + Math.max(0, right - Math.max(end, ...line.map((o) => o.x + o.w))));
      else left = Math.max(left, rect.x - Math.max(0, Math.min(rect.x, ...line.map((o) => o.x)) - left));
    }
    if (!known || rect.x < left - 1 || end > right + 1) return null;
    return { x: r2(left), w: r2(right - left) };
  };
  /** What stylesOf says of a text, with its first line's indent. */
  const spacedBy = <T extends { space?: WalkSpace }>(said: T, indent: number): T & { space?: WalkSpace } => (indent ? { ...said, space: { ...said.space, indent } } : said);
  /** The first few elements whose own characters a run holds: its font is read from those, not from the blocks beside it. */
  const ownOf = (e: PageElement, nodes: readonly PageNode[], start: Place, to: Place | null): { own?: string[] } => {
    const own: string[] = [];
    let on = false, done = false;
    const read = (n: PageNode, by: PageElement): void => {
      if (done || own.length >= 8) return;
      if (n === start.node) on = true;
      if (n.nodeType === 3) { if (on && (n.nodeValue || "").trim()) { const p = pathOf(by); if (!own.includes(p)) own.push(p); } if (to && n === to.node) done = true; }
      else if (n.nodeType === 1) for (const c of inner(n)) read(c, n as PageElement);
    };
    for (const n of nodes) read(n, e);
    return own.length && !(own.length === 1 && own[0] === pathOf(e)) ? { own } : {};
  };
  /** One text of `e` (`own` its style) into `into`: the characters of `nodes` that `part` says. `gap`: it starts beside a box on
   *  its line, which `into` holds from `had` on. `measured`: its tabs are read from the page. */
  const addRun = (e: PageElement, own: PageStyle, nodes: readonly PageNode[], part: Omit<Part, "from"> & { from: Place | null }, gap: boolean, into: Array<WalkEl | WalkRun>, had: number, measured: boolean, by: { unsure?: true; over?: true } = {}): void => {
    const { to } = part;
    let start = startOf(nodes, own, part.from);
    if (!start) return;
    let text = drawnText(nodes, own, start, to, measured);
    if (!text) return;
    let box = rangeBox(nodes, own, start, to, part.hyphened === true);
    // the spaces between a box and the one line beside it are the gap between the two, not the text's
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
    const wrapped = softWraps(nodes, own, start), { rect, room, fit } = wrapped && box.lines > 1 ? roomed(e, nodes, own, start, to, box.rect, line, part.room, part.indent ?? 0) : { rect: box.rect, room: undefined, fit: undefined };
    // (a text of the same nodes above or below it has its own lines' boxes)
    const lineTop = box.rect.y, lineEnd = lineTop + box.rect.h, paints = inlineBoxes(nodes).filter((q) => { const mid = q.rect.y + q.rect.h / 2; return mid >= lineTop && mid < lineEnd; });
    const styles = stylesOf(e, nodes, own, start, to, text, { lead: part.lead, by: part.indent }), out: WalkRun = {
      kind: "run", text, rect, lines: box.lines, ...shadeOf(e, own, nodes), ...(styles.styles ? {} : ownOf(e, nodes, start, to)), ...(wrapped ? {} : { unwrapped: true as const }), ...(room ? { room } : {}), ...(fit ? { fit } : {}), ...(paints.length ? { paints } : {}), ...spacedBy(styles, part.indent ?? 0),
      ...(part.spread ? { spread: true as const } : {}), ...(part.hyphen ? { hyphen: true as const } : {}), ...(by.unsure ? { unsure: true as const } : {}), ...(part.over || by.over ? { over: true as const } : {}),
    };
    // cut off by its parent's ellipsis: the part of the line that shows
    if (cutAfter(e) === 1 && box.lines === 1) {
      const r = e.getBoundingClientRect();
      const edge = r2(r.left + (e.clientLeft + e.clientWidth) * sizes.of(e) - px(own, "padding-right") + scrollX);
      if (box.rect.x + box.rect.w > edge + 1 && edge - box.rect.x > 1) { out.rect = { ...box.rect, w: r2(edge - box.rect.x) }; out.cut = 1; }
    }
    count++;
    if (count > input.maxElements) return;
    into.push(out);
  };
  /** A first letter that floats (a drop cap by ::first-letter), in the style that rule gives it. */
  const letterRun = (e: PageElement, cap: Cap, text: string, rect: WalkRect): WalkRun => {
    if (cap.rect) rect = cap.rect;
    const s = getComputedStyle(cap.rule, "::first-letter"), own = getComputedStyle(e), get = (p: string): string => s.getPropertyValue(p).trim();
    const high = cap.rect ? cap.rect.h : parseFloat(get("line-height")) || null, lines = get("text-decoration-line").split(" ").filter((l) => l === "underline" || l === "line-through").join(" ");
    const face = ["font-family", "font-weight", "font-style"].some((p) => get(p) !== own.getPropertyValue(p).trim());
    const shade = get("text-shadow"), box = cap.taking.drawn ?? { left: rect.x, right: rect.x + rect.w, top: rect.y, bottom: rect.y + rect.h }, back = get("background-color");
    const [t = 0, r = 0, b = 0, l = 0] = ["top", "right", "bottom", "left"].map((k) => (get(`border-${k}-style`) === "none" ? 0 : px(s, `border-${k}-width`)));
    return {
      kind: "run", text, rect, lines: 1, unwrapped: true, ...(/^(none|)$/.test(shade) ? {} : { textShadow: shade }),
      letter: {
        rect: { x: r2(box.left), y: r2(box.top), w: r2(box.right - box.left), h: r2(box.bottom - box.top) }, background: transparent(back) || back === "" ? null : back,
        border: t + r + b + l > 0 ? { widths: [t, r, b, l], color: get(`border-${t ? "top" : r ? "right" : b ? "bottom" : "left"}-color`) } : null, radius: px(s, "border-top-left-radius"),
      },
      styles: {
        parts: [{ text, font: 0 }], own: [], box: { y: r2(rect.y - (high === null ? 0 : Math.floor((high - rect.h) / 2))), h: high ?? rect.h },
        fonts: [{ paths: [], face, family: get("font-family"), size: cap.size ?? parseFloat(get("font-size")), weight: parseFloat(get("font-weight")), style: get("font-style"), lineHeight: high, letterSpacing: parseFloat(get("letter-spacing")) || 0, color: get("color"), transform: get("text-transform"), decoration: lines }],
      },
    };
  };
  /** An element's children: element boxes, and each run of text and inline elements between them as one text. */
  const kids = (e: PageElement, into: Array<WalkEl | WalkRun>): void => {
    let run: PageNode[] = [];
    // what was captured before its own children
    const had = into.length;
    // the element box the run follows, when it was captured
    let beside: PageRect | null = null;
    // its spaces show: those before the first inline element are that text's indentation
    const own = getComputedStyle(e), spaced = dt.whiteSpace(own).spaces;
    const blank = (n: PageNode | undefined): boolean => n !== undefined && n.nodeType === 3 && !(n.nodeValue || "").trim();
    /** A text from `from` up to `to`, one for each width the floats beside it leave its lines. `gap`: it starts beside a box on its line. */
    const add = (nodes: readonly PageNode[], from: Place | null, to: Place | null, gap: boolean): void => {
      const start = startOf(nodes, own, from);
      const indent = start && from === null ? indentOf(e, nodes, own, start, gap) : { by: 0, lead: 0, inText: false };
      const by = start ? besideFloats(e, nodes, own, start, to, gap, indent) : null;
      if (by && by.parts.length) for (const [i, part] of by.parts.entries()) addRun(e, own, nodes, part, gap && i === 0, into, had, by.parts.length > 1 || part.room !== undefined);
      else addRun(e, own, nodes, { from, to, ...(from === null ? leadOf(indent) : {}) }, gap, into, had, gap, by ?? {});
    };
    // floats the run's words go on past: they come after it
    const waiting: PageElement[] = [];
    const flush = (): void => {
      runs();
      for (const f of waiting.splice(0)) visit(f, into);
    };
    const runs = (): void => {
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
    const boxed = (c: PageElement): void => {
      flush();
      const size = into.length;
      visit(c, into);
      beside = into.length > size ? c.getBoundingClientRect() : null;
    };
    if (skipsContent(e)) { if (dt.shownText(e) || e.children.length) skip("closed or hidden content"); return; }
    if (closed(e)) {
      const summary = Array.from(e.children).find((c) => c.tagName.toLowerCase() === "summary");
      if (Array.from(e.childNodes).some((n) => n !== summary && (n.nodeType === 1 || (n.nodeType === 3 && (n.nodeValue || "").trim() !== "")))) skip("closed or hidden content");
      if (summary) visit(summary, into);
      return;
    }
    // what shows inside it: an open shadow root's nodes in place of the host's own, what is assigned to a <slot> in place
    // of its fallback — text nodes as well as elements
    const assigned = assignedOf(e);
    const shown: ArrayLike<PageNode> = e.shadowRoot ? e.shadowRoot.childNodes : assigned.length ? assigned : e.childNodes;
    for (const n of Array.from(shown)) {
      if (n.nodeType !== 1 && n.nodeType !== 3) continue;
      // slotted nodes need not adjoin: another slot's element may lie between two of them
      const last = run[run.length - 1];
      let next = last ? last.nextSibling : null;
      while (next && next !== n && (next.nodeType === 8 || floats.has(next as PageElement))) next = next.nextSibling;
      if (last && next !== n) flush();
      if (n.nodeType === 3) { if (spaced || (n.nodeValue || "").trim() || run.length) run.push(n); continue; }
      const c = n as PageElement;
      // out of the flow: a float, and those inside an inline element. Before the run's first word they come before it
      const out = floats.has(c) ? [c] : flows(c) ? floatsIn(c) : [];
      if (run.some((r) => (r.textContent || "").trim() !== "")) waiting.push(...out); else for (const f of out) visit(f, into);
      if (floats.has(c)) continue;
      if (flows(c)) { if (c.tagName.toLowerCase() !== "br" || run.length) run.push(c); continue; }
      boxed(c);
    }
    flush();
  };

  const rootCs = getComputedStyle(rootEl);
  count++;
  const root = element(rootEl, rootCs);
  if (!input.root) { root.rect = rootBox; root.clip = true; }
  // the root's code component too (a --root on a component the map names: nothing inside it is walked)
  if (input.identity) {
    const id = identityOf(rootEl);
    if (id.hit) root.component = shownHit(rootEl, id.hit);
    else if (id.codeName) root.codeName = id.codeName;
  }
  if (!root.component) kids(rootEl, root.children);
  const hs = getComputedStyle(de), page = input.root ? undefined : gradientsOf(de, hs);
  const sides = ["top", "right", "bottom", "left"], edges = { border: sides.map((s) => px(hs, `border-${s}-width`)), padding: sides.map((s) => px(hs, "padding-" + s)) };
  const tints = [hs, ...(document.body ? [getComputedStyle(document.body)] : [])].map((s) => s.getPropertyValue("background-color").trim()).filter((c) => c !== "" && !transparent(c));
  const canvas = !input.root && (page || root.backgrounds) ? { from: !transparent(hs.getPropertyValue("background-color").trim()) || !/^(none|)$/.test(hs.getPropertyValue("background-image").trim()) ? "html" as const : "body" as const,
    html: pageRect(de.getBoundingClientRect()), body: pageRect(rootEl.getBoundingClientRect()), ...(page ? { backgrounds: page } : {}), ...(edges.border.some((v) => v > 0) || edges.padding.some((v) => v > 0) ? { edges } : {}), ...(oddPicture(hs.getPropertyValue("background-image").trim()) ? { oddPicture: true as const } : {}) } : undefined;
  return { root, doc, elements: count, skipped, htmlPath, bodyPath, ...(canvas ? { canvas } : {}), ...(page || root.backgrounds ? { ground: (page && transparent(hs.getPropertyValue("background-color").trim()) ? undefined : tints[0]) ?? "rgb(255, 255, 255)" } : {}) };
}

/** In the page: make every lazy image load now (the capture takes the whole height, not the first screen), and say how
 *  many images are still loading. SELF-CONTAINED. */
export function eagerImages(): number {
  let loading = 0;
  for (const img of Array.from(document.querySelectorAll("img"))) {
    if (img.getAttribute("loading") === "lazy") img.setAttribute("loading", "eager");
    if (img.complete === false) loading++;
  }
  return loading;
}

/** In the page: for a screenshot of an element's own paint, hide (true) its descendants and its own text, or put back
 *  (false) the style attribute of every element it changed, exactly as it was (none: removed again). The text goes by
 *  its glyphs' paint (color, fill, stroke, decoration, shadow transparent), with the colours that follow currentColor
 *  (borders, outline, background, box-shadow) pinned first to what they computed, so the element's own paint is the
 *  same picture without its text. SELF-CONTAINED. */
export function hideChildren(arg: { path: string; hide: boolean }): boolean {
  const el = window.__dt.find(arg.path);
  if (!el) return false;
  const kept = window.__dtHidden || (window.__dtHidden = new WeakMap());
  if (!arg.hide) {
    for (const [e, style] of kept.get(el) || []) {
      // set first, then removed: Chromium writes a changed inline style back to the attribute lazily, so a bare remove
      // after el.style changes comes back as style=""
      e.setAttribute("style", style === null ? "" : style);
      if (style === null) e.removeAttribute("style");
    }
    kept.delete(el);
    return true;
  }
  if (kept.has(el)) return true;
  const saved: Array<[PageElement, string | null]> = [];
  // registered before anything changes: a throw part way still leaves an undo list for what was set
  kept.set(el, saved);
  const set = (e: PageElement, prop: string, value: string): void => {
    if (!saved.some(([s]) => s === e)) saved.push([e, e.getAttribute("style")]);
    e.style.setProperty(prop, value, "important");
  };
  const cs = getComputedStyle(el);
  for (const prop of ["border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "outline-color", "background-color", "box-shadow"]) set(el, prop, cs.getPropertyValue(prop));
  const image = cs.getPropertyValue("background-image");
  // computed, a gradient's currentColor is its colour already; set as computed, it no longer follows the text's
  if (/gradient\(/.test(image)) set(el, "background-image", image);
  for (const prop of ["color", "-webkit-text-fill-color", "-webkit-text-stroke-color", "text-decoration-color", "text-emphasis-color"]) set(el, prop, "transparent");
  set(el, "text-shadow", "none");
  // every descendant, not only the children: one that says visibility: visible itself would show through a hidden parent;
  // and inside every open shadow root on the way (querySelectorAll stops at one), whose elements the walk captures too
  const hideAll = (p: { children: ArrayLike<PageElement> }): void => {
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

/** In the page: scroll through the document once, half a viewport at a time, so what a page reveals or mounts when it comes
 *  into view (an IntersectionObserver, a scroll listener) is there to be read; then back to where it was. The height it
 *  had at the start is walked: a feed that adds to its end as it is reached is not chased. `capMs` bounds it. Says how far
 *  it got and how much the page grew. SELF-CONTAINED. */
export async function scrollThrough(arg: { capMs: number }): Promise<{ height: number; reached: number; grew: number }> {
  const de = document.documentElement;
  const body = document.body;
  // a page whose <body> is the scroller, not the document: its own height is what shows at a time
  const inBody = body !== null && de.scrollHeight <= innerHeight + 1 && body.scrollHeight > body.clientHeight + 1 && body !== document.scrollingElement
    && /auto|scroll|hidden/.test(getComputedStyle(body).getPropertyValue("overflow-y"));
  const box = inBody && body ? body : document.scrollingElement || de;
  const heightNow = (): number => (inBody ? box.scrollHeight : Math.max(de.scrollHeight, body ? body.scrollHeight : 0));
  const height = heightNow(), view = Math.max(1, inBody ? box.clientHeight : innerHeight);
  if (height <= view + 1) return { height, reached: height, grew: 0 };
  // no snapping meanwhile: it would jump over what lies between two snap points
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("html,body{scroll-snap-type:none!important}");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const x = box.scrollLeft, y = box.scrollTop, end = Date.now() + arg.capMs;
  // two frames: the observers run in the first, what they changed is laid out in the second (a stalled frame is not waited for)
  const frames = (): Promise<void> => new Promise((done) => { setTimeout(done, 200); requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(done, 0); }); }); });
  let reached = 0;
  for (let top = 0; top < height && reached < height && Date.now() < end; top += Math.ceil(view / 2)) {
    box.scrollTo({ left: x, top, behavior: "instant" });
    await frames();
    // where it really is: a page that moves the scroll itself may have jumped past a part, or not moved
    if (box.scrollTop <= reached + 1) reached = Math.min(height, Math.max(reached, Math.ceil(box.scrollTop) + view));
  }
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
  box.scrollTo({ left: x, top: y, behavior: "instant" });
  await frames();
  return { height, reached, grew: Math.max(0, heightNow() - height) };
}

/** In the page: for a screenshot of one element alone, hide everything else (true), or put it back (false). A screenshot
 *  takes what is painted in the element's box: a text over a picture, or the page behind an icon, would be in it and be
 *  captured a second time. Every other element is hidden by one constructed sheet, adopted by the document and each open
 *  shadow root; an <svg> by its opacity, since a symbol, mask or clip path it defines draws nothing where it is used once
 *  it inherits visibility: hidden. Opacity on the way down, and the element's own, is the layer's: not in the picture too.
 *  SELF-CONTAINED. */
export function showAlone(arg: { path: string; alone: boolean }): boolean {
  const el = window.__dt.find(arg.path);
  if (!el) return false;
  const was = window.__dtAlone;
  if (was) {
    for (const r of was.roots) r.adoptedStyleSheets = r.adoptedStyleSheets.filter((s) => s !== was.sheet);
    was.el.removeAttribute(was.mark);
    for (const [e, style] of was.styles) {
      // set first, then removed: see hideChildren
      e.setAttribute("style", style === null ? "" : style);
      if (style === null) e.removeAttribute("style");
    }
    delete window.__dtAlone;
  }
  if (!arg.alone) return true;
  // an attribute no page has
  const mark = "data-dt-alone-" + Math.random().toString(36).slice(2);
  const sheet = new CSSStyleSheet();
  const other = `:not([${mark}]):not([${mark}] *)`;
  // h|*: HTML only. What a <use> draws is matched as if it stood outside any <svg>, so `:not(svg *)` would not spare it
  sheet.replaceSync(`@namespace h "http://www.w3.org/1999/xhtml";h|*${other}:not(svg *){visibility:hidden!important;opacity:1!important}` +
    `svg${other}:not(svg *){visibility:visible!important;opacity:0!important}` +
    `html:not([${mark}]),body:not([${mark}]){background:none!important}`);
  const roots: Array<{ adoptedStyleSheets: PageSheet[] }> = [document];
  const all: PageElement[] = [];
  const inside = (r: { querySelectorAll(s: string): ArrayLike<PageElement> }): void => {
    for (const e of Array.from(r.querySelectorAll("*"))) { all.push(e); if (e.shadowRoot) { roots.push(e.shadowRoot); inside(e.shadowRoot); } }
  };
  inside(document);
  // registered before anything changes: a throw part way is still undone
  const styles: Array<[PageElement, string | null]> = [[el, el.getAttribute("style")]];
  window.__dtAlone = { el, mark, styles, sheet, roots };
  for (const r of roots) r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet];
  el.setAttribute(mark, "");
  el.style.setProperty("visibility", "visible", "important");
  el.style.setProperty("opacity", "1", "important");
  // what a sheet cannot override (an inline !important, one in a cascade layer): read first, then set on the element itself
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

/** In the page: the computed colours that tell a default control's looks apart (enabled, disabled, light, dark) — of the
 *  page's first element of this tag. SELF-CONTAINED. */
export function lookKey(tag: string): string | null {
  const b = document.querySelector(tag);
  if (!b) return null;
  const s = getComputedStyle(b);
  return s.getPropertyValue("background-color") + "|" + s.getPropertyValue("border-top-color");
}

/** In the page: paint a <select>'s own words in nothing and its arrow in `color` (null: put its style back), for the two
 *  pictures its arrow is read from (capture-control.ts); of a <textarea> (`handle`) all that lies under its handle. Its box on the page and the zoom it is drawn at; null when it is
 *  gone. SELF-CONTAINED. */
export function paintArrow(arg: { path: string; color: string | null; handle?: boolean }): { x: number; y: number; w: number; h: number; borders: number[]; zoom: number; cut: boolean; rtl: boolean } | null {
  const el = window.__dt.find(arg.path);
  if (!el) return null;
  const kept = window.__dtArrow || (window.__dtArrow = new WeakMap());
  const was = kept.get(el);
  if (arg.color === null) {
    // set first, then removed: see hideChildren
    if (was) { el.setAttribute("style", was.style === null ? "" : was.style); if (was.style === null) el.removeAttribute("style"); kept.delete(el); }
    return null;
  }
  if (!was) kept.set(el, { style: el.getAttribute("style") });
  const set: Record<string, string> = { transition: "none", animation: "none", filter: "none", opacity: "1", "text-shadow": "none", "-webkit-text-fill-color": "transparent", "-webkit-text-stroke-color": "transparent", "text-decoration-color": "transparent", color: arg.color };
  for (const [k, v] of Object.entries(set)) el.style.setProperty(k, v, "important");
  if (arg.handle) for (const [k, v] of [["background", arg.color], ["border-color", arg.color], ["box-shadow", "none"], ["border-radius", "0"]] as const) el.style.setProperty(k, v, "important");
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  const r = el.getBoundingClientRect(), s = getComputedStyle(el), zoom = el.currentCSSZoom || 1;
  // something around it can cut its arrow off
  let cut = s.getPropertyValue("clip-path").trim() !== "none";
  for (let p = window.__dt.parent(el); p && !cut && p !== document.documentElement && p !== document.body; p = window.__dt.parent(p)) {
    const ps = getComputedStyle(p), b = p.getBoundingClientRect(), clips = (axis: string): boolean => ps.getPropertyValue("overflow-" + axis).trim() !== "visible";
    cut = ps.getPropertyValue("clip-path").trim() !== "none" || (clips("x") && (b.left > r.left + 0.5 || b.right < r.right - 0.5)) || (clips("y") && (b.top > r.top + 0.5 || b.bottom < r.bottom - 0.5));
  }
  return { cut, rtl: s.getPropertyValue("direction").trim() === "rtl", x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height, borders: ["top", "right", "bottom", "left"].map((p) => (parseFloat(s.getPropertyValue(`border-${p}-width`)) || 0) * zoom), zoom };
}

/** In the page: which of these elements are controls whose border the browser draws as their computed style does not say, each
 *  with what the drawing depends on (`key`). One it draws itself — `appearance` on, and no border, background or corner
 *  radius from the page: what it is (capture-button.ts CONTROLS) and its colours as lookKey gives them. Any other with a
 *  border of a shaded style, in one colour (what a button or a field whose page sets only a background keeps): "shade", the style and
 *  the colour. Chromium drops its own drawing as soon as
 *  the page sets any one of those, even to the value the button had, which the computed style does not show. So a rule
 *  that sets them all to something else goes in where every rule of the page wins over it, the first cascade layer: what
 *  then stays as it was, the page set. The rule is gone again before this returns. SELF-CONTAINED. */
export function drawnControls(paths: string[]): Array<{ path: string; key: string; zoom: number }> {
  const kindOf = (e: PageElement): string | null => {
    const tag = e.tagName.toLowerCase(), type = (e.type || "text").toLowerCase();
    if (tag === "button" || tag === "textarea") return tag;
    if (tag === "select") return e.multiple === true || (e.size ?? 0) > 1 ? "list" : "select";
    if (tag !== "input") return null;
    return /^(button|submit|reset)$/.test(type) ? "button" : type === "search" ? "search" : /^(text|email|url|tel|number|password)$/.test(type) ? "field" : null;
  };
  const shaded: Array<{ path: string; key: string; zoom: number }> = [];
  const edges = ["top", "right", "bottom", "left"].flatMap((s) => ["color", "style", "width"].map((p) => `border-${s}-${p}`));
  const props = [...edges, ...["source", "slice", "width", "outset", "repeat"].map((p) => "border-image-" + p),
    ...["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `border-${c}-radius`),
    ...["color", "image", "position-x", "position-y", "size", "attachment", "origin", "clip"].map((p) => "background-" + p)];
  // (background-repeat alone leaves the browser's drawing on)
  const read = (e: PageElement): string[] => { const s = getComputedStyle(e); return props.map((p) => s.getPropertyValue(p)); };
  // where the page's weakest rules for an element are: the shadow root of the last slot it is shown in, else its own root
  const scopeOf = (e: PageElement): PageShadowRoot | null => {
    let last: PageElement = e;
    for (let s = e.assignedSlot; s; s = s.assignedSlot) last = s;
    const root = last.getRootNode?.();
    return root && root.host && root.host.shadowRoot ? root.host.shadowRoot : null;
  };
  const asked: Array<{ path: string; e: PageElement; key: string; was: string[] }> = [];
  for (const path of paths) {
    const e = window.__dt.find(path);
    const kind = e ? kindOf(e) : null;
    if (!e || !kind) continue;
    const s = getComputedStyle(e), side = ["top", "right", "bottom", "left"].map((d) => ["style", "color", "width"].map((p) => s.getPropertyValue(`border-${d}-${p}`).trim()));
    // (one side alone, a line under a field, is drawn in that side's own shade)
    const lined = side.filter((v) => parseFloat(v[2] ?? "") > 0), [style = "", color = ""] = lined[0] ?? [];
    if (/^(inset|outset|groove|ridge)$/.test(style) && lined.every((v) => v[0] === style && v[1] === color)) shaded.push({ path, key: `shade|${style}|${color}|${side.map((v) => (lined.includes(v) ? 1 : 0)).join("")}`, zoom: e.currentCSSZoom || 1 });
    if (s.getPropertyValue("appearance").trim() === "none") continue;
    asked.push({ path, e, key: kind + "|" + s.getPropertyValue("background-color") + "|" + s.getPropertyValue("border-top-color"), was: read(e) });
  }
  if (!asked.length) return shaded;
  // an attribute no page has
  const mark = "data-dt-button-" + Math.random().toString(36).slice(2);
  const at = `[${mark}],::slotted([${mark}])`;
  const layer = mark.slice(5);
  // still: a page's own transition would keep the old values for a moment, and run again when the rule goes
  const still = `@layer ${layer}{${at}{transition:none!important}}`;
  const other = `@layer ${layer}{${at}{border:7px dotted rgb(1,2,3);border-image:linear-gradient(red,red) 7/7px/7px round;border-radius:7px;` +
    "background:linear-gradient(red,red) 7px 7px/7px 7px round fixed content-box content-box rgb(1,2,3)}}";
  const undo: Array<() => void> = [], calm: Array<() => void> = [];
  try {
    for (const a of asked) a.e.setAttribute(mark, "");
    for (const root of new Set(asked.map((a) => scopeOf(a.e)))) {
      if (root) {
        // no element goes into a shadow root: its `:first-child` rules would match another one. The layer is named at the
        // top of each of its sheets, so that it is the first; its rules are in a sheet of their own
        for (const s of Array.from(root.styleSheets)) {
          try { s.insertRule(`@layer ${layer};`, 0); undo.push(() => s.deleteRule(0)); } catch { /* a sheet of another origin takes no rule */ }
        }
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(still + other);
        root.adoptedStyleSheets = [sheet, ...root.adoptedStyleSheets];
        calm.push(() => sheet.replaceSync(still));
        undo.push(() => { root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet); });
        continue;
      }
      const style = document.createElement("style");
      undo.push(() => style.remove());
      (document.querySelector("head") || document.documentElement).prepend(style);
      // by CSSOM: a page's CSP can block a <style>'s text
      const rules = style.sheet;
      if (!rules) continue;
      rules.insertRule(other, 0);
      rules.insertRule(still, 0);
      calm.push(() => rules.deleteRule(1));
    }
    const untouched = asked.filter((a) => { const now = read(a.e); return now.every((v, i) => v !== a.was[i]); });
    for (const f of calm) f();
    for (const a of asked) read(a.e);
    const own = new Set(untouched.map((a) => a.path));
    return [...untouched.map(({ path, e, key }) => ({ path, key, zoom: e.currentCSSZoom || 1 })), ...shaded.filter((v) => !own.has(v.path))];
  } finally {
    for (const f of undo) f();
    for (const a of asked) a.e.removeAttribute(mark);
  }
}

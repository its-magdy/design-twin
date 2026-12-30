// page-dom.ts — the page, as far as the probe's page-side functions use it: the types of the DOM that
// page-runtime.ts, probe-page.ts, probe-drive.ts, probe-behaviour.ts, probe-visual.ts and probe-capture.ts read inside page.evaluate.
//
// Types only, imported with `import type`: the design-to-code tsconfig has no DOM lib (the rest of this layer runs in Node,
// where `document` does not exist), and a page-side function is serialised with Function.prototype.toString() and run as
// TEXT in the page, so it must reference nothing outside its own body but the runtime, window.__dt. Types erase, so nothing here reaches a bundle; each
// module still declares the page globals it uses (`declare const document: PageDocument`, …) itself — a declaration is
// module-local and erased too.
//
// One set for the four modules: each member is here because one of them reads it (the union of what they use), typed as
// the browser has it.

/** a box in viewport coordinates — a DOMRect's edges, or one the probe computes itself (a generated label's box) */
export interface PageBox { x: number; y: number; width: number; height: number; right: number; bottom: number }
/** what getBoundingClientRect / getClientRects return (a DOMRect) */
export interface PageRect extends PageBox { left: number; top: number }
export interface PageStyle { getPropertyValue(prop: string): string }
/** an element's inline style (el.style) */
export interface PageInlineStyle {
  setProperty(prop: string, value: string, priority?: string): void;
  removeProperty(prop: string): string;
  getPropertyValue(prop: string): string;
  getPropertyPriority(prop: string): string;
}
/** a NodeList / HTMLCollection */
export interface PageList<T> extends ArrayLike<T> { item(i: number): T | null }
/** a node (nodeType 3 = text) */
export interface PageNode {
  nodeType: number;
  nodeValue: string | null;
  textContent: string | null;
  childNodes: ArrayLike<PageNode>;
  /** the page capture's run of text: whether two text nodes adjoin (probe-capture.ts) */
  nextSibling?: PageNode | null;
  previousSibling?: PageNode | null;
  /** the slot a slotted node is shown in (the flat tree a click's event path follows) */
  assignedSlot?: PageElement | null;
}
/** a constructed style sheet (a page's CSP style-src blocks an injected <style>, never CSSOM) */
export interface PageSheet { replaceSync(text: string): void }
/** a sheet's rules, one put in or taken out (probe-capture.ts drawnControls) */
export interface PageRules { insertRule(text: string, at: number): number; deleteRule(at: number): void }
/** an open shadow root */
export interface PageShadowRoot {
  /** its <style> and <link> sheets */
  styleSheets: ArrayLike<PageRules>;
  activeElement: PageElement | null;
  children: ArrayLike<PageElement>;
  childNodes: ArrayLike<PageNode>;
  elementFromPoint?(x: number, y: number): PageElement | null;
  querySelectorAll(selector: string): PageList<PageElement>;
  /** the probe's hiding sheet is adopted into each open shadow root inside the container */
  adoptedStyleSheets: PageSheet[];
  getAnimations?(): PageAnimation[];
}
export interface PageCheckVisibility { visibilityProperty?: boolean; checkVisibilityCSS?: boolean; opacityProperty?: boolean; checkOpacity?: boolean; contentVisibilityAuto?: boolean }
export interface PageScrollIntoView { block?: string; inline?: string; behavior?: string }
export interface PageElement extends PageNode {
  tagName: string;
  id: string;
  isConnected: boolean;
  children: ArrayLike<PageElement>;
  parentElement: PageElement | null;
  /** an input's placeholder */
  placeholder?: string;
  /** an <input>/<textarea>/<select>'s current value (HTMLInputElement.value — not its child text) */
  value?: string;
  /** an <img>'s rendered source; an element's own markup */
  currentSrc?: string;
  src?: string;
  outerHTML?: string;
  /** an <img>'s load state (HTMLImageElement.complete) */
  complete?: boolean;
  /** a <slot>'s assigned elements (HTMLSlotElement.assignedElements) */
  assignedElements?(): PageElement[];
  /** …and its assigned nodes, text included (HTMLSlotElement.assignedNodes) */
  assignedNodes?(): PageNode[];
  /** a <details>'s state (HTMLDetailsElement.open) */
  open?: boolean;
  /** the element an absolutely placed one is placed by (HTMLElement.offsetParent; null when fixed) */
  offsetParent?: PageElement | null;
  /** an <input>'s type (lower case; "text" when absent or unknown) */
  type?: string;
  /** a <select>'s multiple / size: either makes it a list box showing every option */
  multiple?: boolean;
  size?: number;
  /** a <select>'s selected <option>s */
  selectedOptions?: ArrayLike<PageElement>;
  /** an <option>'s text (HTMLOptionElement.text: its text, whitespace collapsed) */
  text?: string;
  /** an <option>'s label (HTMLOptionElement.label: its label attribute, else its text) — what a collapsed <select> shows */
  label?: string;
  /** a <label>'s control (HTMLLabelElement.control) */
  control?: PageElement | null;
  form?: unknown;
  isContentEditable?: boolean;
  /** the left / top border widths (the padding box's offset inside the border box) */
  clientLeft: number;
  clientTop: number;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  /** an ancestor's scroll moves the own-content check's start edge */
  scrollLeft: number;
  scrollTop: number;
  style: PageInlineStyle;
  shadowRoot?: PageShadowRoot | null;
  attachShadow(opts: { mode: "closed" }): { append(node: PageElement): void };
  getRootNode?(): { host?: PageElement; children?: ArrayLike<PageElement> } | null;
  getAnimations?(opts?: { subtree?: boolean }): Array<PageAnimation & { finished: Promise<unknown> }>;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getBoundingClientRect(): PageRect;
  getClientRects(): ArrayLike<PageRect>;
  closest(selector: string): PageElement | null;
  matches(selector: string): boolean;
  contains(other: PageElement): boolean;
  checkVisibility(opts?: PageCheckVisibility): boolean;
  querySelectorAll(selector: string): PageList<PageElement>;
  click(): void;
  focus(opts?: { preventScroll?: boolean }): void;
  blur(): void;
  scrollTo(opts: { left: number; top: number; behavior: "instant" }): void;
  scrollIntoView(opts?: PageScrollIntoView): void;
  prepend(node: PageElement): void;
  append(node: PageElement): void;
  remove(): void;
  /** a <style>'s sheet (probe-capture.ts drawnControls) */
  sheet?: PageRules | null;
  /** the zoom it is drawn at (Element.currentCSSZoom) */
  currentCSSZoom?: number;
}
export interface PageRange {
  selectNodeContents(node: PageNode): void;
  /** the page capture's Range over a run of sibling nodes (probe-capture.ts) */
  setStartBefore(node: PageNode): void;
  setEndAfter(node: PageNode): void;
  /** …and over part of a text node */
  setStart(node: PageNode, offset: number): void;
  setEnd(node: PageNode, offset: number): void;
  readonly startContainer: PageNode;
  readonly startOffset: number;
  readonly endContainer: PageNode;
  readonly endOffset: number;
  getBoundingClientRect(): PageRect;
  getClientRects(): ArrayLike<PageRect>;
}
export interface PageCanvasContext {
  fillStyle: string;
  /** a list marker's width (probe-capture.ts) */
  font: string;
  /** Chromium's own, in px (probe-control.ts) */
  letterSpacing?: string;
  wordSpacing?: string;
  /** Chromium's too: "geometricPrecision" measures letters at their own widths, whatever the machine's hinting makes of them */
  textRendering?: string;
  measureText(text: string): { width: number; actualBoundingBoxLeft?: number; actualBoundingBoxRight?: number; actualBoundingBoxAscent?: number; fontBoundingBoxAscent?: number; fontBoundingBoxDescent?: number };
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
}
export interface PageCanvas { width: number; height: number; getContext(kind: "2d", opts?: { willReadFrequently?: boolean }): PageCanvasContext | null }
export interface PageDocument {
  body: PageElement | null;
  documentElement: PageElement;
  activeElement: PageElement | null;
  /** what scrolls the page (probe-capture.ts scrollThrough) */
  scrollingElement?: PageElement | null;
  /** the probe's own constructed sheet */
  adoptedStyleSheets: PageSheet[];
  compatMode: string;
  fonts: { ready: Promise<unknown>; forEach(cb: (f: { family: string; status: string; unicodeRange: string; weight: string; style: string }) => void): void };
  elementFromPoint(x: number, y: number): PageElement | null;
  /** the hit stack at a point */
  elementsFromPoint(x: number, y: number): PageElement[];
  querySelector(selector: string): PageElement | null;
  querySelectorAll(selector: string): PageList<PageElement>;
  getElementById(id: string): PageElement | null;
  createElement(tag: "canvas"): PageCanvas;
  createElement(tag: string): PageElement;
  createRange(): PageRange;
  getAnimations?(): PageAnimation[];
  timeline?: object;
}

/** A text node CSS masks (-webkit-text-security): its element, its own characters, and the signs drawn for them */
export interface PageMasked { node: PageNode; of: PageElement; secret: string; drawn: string }

// ---------------------------------------------------------------- what the page-side functions keep on window between calls
/** the drive's snapshot before its click (armDetector → pollDetector) */
export interface DriveState { before: PageElement[]; destBefore: PageElement[]; destPaths: string[]; roots?: PageElement[] }
/** the scroll the drive had before its click (saveScroll / restoreScroll) */
export interface DriveScroll { x: number; y: number; boxes: Array<{ el: PageElement; left: number; top: number }> }
/** the container and the control the pixel check compares (set by clickPointControl's and markOpener's own-control path), and
 *  the scroll ownMark had before it brought the container into view */
export interface OwnPair {
  box: PageElement; ctl: PageElement; saved?: DriveScroll; focus?: PageElement; sheet?: PageSheet;
  /** the open shadow roots inside the container (inCtl: the control's own), and the sheet adopted into them */
  roots?: Array<{ root: PageShadowRoot; inCtl: boolean }>; rootSheet?: PageSheet;
  /** every element of the container's flat tree (open shadow roots included) and whether it is the control's */
  els?: Array<{ e: PageElement; inCtl: boolean }>;
}
/** What the behaviour checks keep between calls (window.__dtBeh): element references, never paths (a path shifts when
 *  the sentinel is inserted or the app re-renders). */
export interface BehState {
  /** the modal root (for "inside": focus, tabbables, controls) and the element whose box IS the dialog on screen (a
   *  Headless UI root has a 0-px box — its panel is the box) */
  box?: PageElement | null;
  stops: PageElement[];
  stopVisible: boolean[];
  sentinel: PageElement | null;
  opener: PageElement | null;
  /** the opener's own control (markOpener) — the one element a key is pressed on, focused, or counted as reaching it */
  control?: PageElement | null;
  /** the container / sole-control pairs this page's pixel check already judged (own = the container shows content of its
   *  own: the control is not the opener's) — each pair is shot once per unit page */
  ownSeen?: Array<{ box: PageElement; ctl: PageElement; own: boolean; why?: string | null }>;
  dialog: PageElement | null;
  dialogModal: boolean;
  expander: PageElement | null;
  masks: PageElement[];
  maskInline: Array<{ value: string; priority: string }>;
  /** a group's own Tab stop, and the control of the group only its arrow keys reach (subjectRead) */
  roving?: { from: PageElement; to: PageElement };
  /** the tooltips on screen before an Escape (tipsMark) */
  tips?: PageElement[];
  /** the dialog's expandable controls, in the order they are tried (expanderFind) */
  expanders?: PageElement[];
  /** everything on screen before the expander was clicked (expanderFind) */
  shownBefore?: WeakSet<PageElement>;
}
/** checkVisibility as the probe asks it (page-runtime.ts visible): `sized` — a non-zero box too; `opacity` — opacity 0 hides */
export interface PageVisibleOpts { sized?: boolean; opacity?: boolean }
/** a CSS animation as the page runtime handles it (`animationName`: only a CSSAnimation has one) */
export interface PageAnimation {
  animationName?: string; playState: string; timeline: object | null;
  effect: { target: PageElement | null; pseudoElement: string | null; getComputedTiming(): { delay?: unknown; endTime?: unknown; direction?: string; iterations?: number }; getKeyframes(): Array<{ opacity?: string; transform?: string; translate?: string }> } | null;
  cancel(): void; finish(): void;
}
/** Styles in the px of the page's rectangles (page-runtime.ts sizes) */
export interface PageSizes {
  /** what an element's own lengths are multiplied by; `laid`: without its own transform, as it takes its room */
  of(el: PageElement, laid?: boolean): number;
  /** getComputedStyle, its lengths times that */
  style(el: PageElement, pseudo?: string | null, laid?: boolean): PageStyle;
  /** the element a style `style` gave is of */
  owner(s: PageStyle): PageElement | null;
}
/** The probe's page-side runtime (page-runtime.ts), installed as window.__dt in every probe document: the one thing a
 *  page-side function may reference outside its own body. */
export interface PageRuntime {
  /** bring every CSS animation to rest: at its end, or gone when it has none. `deep` looks for open shadow roots first */
  calm(deep?: boolean): void;
  /** did the CSS animation `name` that ran on `el` bring it in (from transparent, or slid in within 4 s): an entrance, not a
   *  timer? */
  entrance(el: PageElement, name: string): boolean;
  /** an element's parent in the flat tree (its slot, its parent element, or its shadow root's host) */
  parent(n: PageElement): PageElement | null;
  /** its nth-child path from <html>, through open shadow roots */
  path(el: PageElement): string;
  /** a path function that keeps each path for the rest of one synchronous call (many elements of one page) */
  paths(): (el: PageElement) => string;
  /** the element a path names (null: gone); any other selector goes to document.querySelector */
  find(path: string): PageElement | null;
  /** a form control's shown string, why its value is not the string shown, or null for any other element */
  controlText(e: PageElement): { text: string } | { why: string } | null;
  /** the characters `e` draws for a string of its own: `text`, or a dot for each of its letters when it hides them (a
   *  password field, -webkit-text-security in the style `s` the string is drawn in). A hidden string never leaves the page */
  asDrawn(e: PageElement, text: string, s: PageStyle): string;
  /** Puts the signs the browser draws in place of every text CSS masks outside a field, below `root` (all of the page; `own`: its own text only), until
   *  the function that asks returns; and says which. Its `secret` must not leave the page */
  maskedText(root?: PageElement | null, own?: boolean): PageMasked[];
  /** its own direct text nodes, joined as written */
  ownText(el: PageElement): string;
  /** what a style shows of the white space in its text: line breaks, spaces (and tabs) */
  whiteSpace(s: PageStyle): { breaks: boolean; spaces: boolean };
  /** a text node's characters, the white space that shows marked (U+FDD0 a line break, U+FDD1 a space, U+FDD2 a tab, U+FDD3 a
   *  non-breaking space) */
  markSpaces(v: string, s: PageStyle): string;
  /** marked text as its lines show it: the marks as characters, a tab as spaces, the rest collapsed */
  showSpaces(marked: string, s: PageStyle): string;
  /** the text the page shows: `lines` keeps a shown line break as "\n", and the spaces of preformatted text; without, every
   *  run of white space is one space */
  shownText(el: PageElement, lines?: boolean): string;
  /** computed lengths as they are drawn, under CSS zoom and an even scale (kept for one synchronous call) */
  sizes(): PageSizes;
  /** how much an element's own `scale` and `transform` enlarge it evenly (1: none); null when they turn, skew or stretch it */
  evenScale(s: PageStyle): number | null;
  /** does its text draw anything: it is not hidden, nor in a see-through colour with nothing else in its letters */
  inks(el: PageElement, s: PageStyle): boolean;
  visible(el: PageElement, o?: PageVisibleOpts): boolean;
  /** the layout viewport (Playwright's click-point clip) */
  viewport(): { w: number; h: number };
  /** Playwright's click point (null: no size) */
  clickPoint(el: PageElement): { x: number; y: number; onScreen: boolean } | null;
  /** what the mouse presses at a viewport point: the deepest element there through open shadow roots (slotted text: its
   *  slot), null when nothing is there */
  hitAt(x: number, y: number): PageElement | null;
  /** is `el` `anc` or below it in the flat tree (through slots and shadow roots)? */
  within(el: PageElement | null, anc: PageElement): boolean;
  /** the 9 sample points of a rect, inset `inset` px — 4 corners, 4 edge midpoints, the centre (`order` "centre" puts the
   *  centre first) — that lie in the viewport; none when the inset rect is empty */
  samplePoints(rect: { x: number; y: number; width: number; height: number }, o: { inset: number; order: "corners" | "centre" }): Array<[number, number]>;
  /** the deep active element (through open shadow roots) */
  active(): PageElement | null;
  /** the attribute selector for a data-dt-node id */
  tagSel(id: string): string;
  /** the elements tagged with an id outside a closed <dialog> (several: those with a box) */
  tagged(id: string): PageElement[];
  /** `<tag k="v">`, then (name) its aria-label or text — "nothing" for null */
  describe(el: PageElement | null, keys?: readonly string[], name?: boolean): string;
  /** what a container shows of its own outside its sole control (null: nothing, as far as the DOM shows) */
  ownContent(box: PageElement, ctl: PageElement): string | null;
}
export interface PageWindow {
  /** the probe's page-side runtime (page-runtime.ts) */
  __dt: PageRuntime;
  __dtDrive?: DriveState;
  __dtDriveScroll?: DriveScroll;
  __dtOwn?: OwnPair | null;
  __dtOwnWhy?: string | null;
  /** tipPreMark's set (probe-drive.ts): the [role=tooltip] elements and the elements with an id already shown before the
   *  probe acted on the page */
  __dtTipPre?: WeakSet<PageElement> | null;
  __dtBeh?: BehState;
  /** the measurement pass's document token (an init script sets it per document) */
  __dtProbeDoc?: string;
  /** hideChildren's undo list (probe-capture.ts): per element hidden for a screenshot, the style attribute of every
   *  element it changed as it was (null: none) */
  /** the element a capture's screenshot is taking alone (probe-capture.ts showAlone): the attribute it is marked by,
   *  the style attribute of every element changed, and the sheet that hides the rest with the roots it was adopted into */
  __dtAlone?: { el: PageElement; mark: string; styles: Array<[PageElement, string | null]>; sheet: PageSheet; roots: Array<{ adoptedStyleSheets: PageSheet[] }> };
  /** paintArrow's: the style attribute of a <select> as it was (null: none) */
  __dtArrow?: WeakMap<PageElement, { style: string | null }>;
  __dtHidden?: WeakMap<PageElement, Array<[PageElement, string | null]>>;
  scrollTo(opts: { top: number; left: number; behavior: string }): void;
}

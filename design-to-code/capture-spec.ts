// capture-spec.ts — a captured page (what capture-page.ts read from the browser) as a tree spec (bridge/src/tree-spec.ts)
// for `figma_write {op:"createTree", treeFile}`. Pure: no browser, no file system; test/capture-page.test.ts runs it on
// hand-made captures.
//
// Raw values (the plugin binds them to the file's variables and text styles when the op says `bind`: bridge/src/bind-values.ts)
// and an element the component map names as an instance of its component (`CapEl.instance`, resolved by capture-page.ts).
// Parts repeated with no component are offered as candidate components (candidatesOf, below). The mapping:
//   - the root is a FRAME `<name> @<width>` keyed `capture:<name>@<width>` (a re-send updates it in place), the document's
//     size (or the --root element's box), filled with the page's background;
//   - flex → auto-layout (direction, gap, padding, justify, align, wrap); a *-reverse direction reverses the children
//     (on one line: a reversed flex that wraps onto several keeps its children where they are, as CSS reverses each line
//     and Figma cannot); stretch → a child's `alignSelf: "stretch"`, any other align-self that is not the layout's → a frame
//     round the child that stretches and aligns it (Figma aligns all children of an auto-layout alike); flex-grow → `grow: 1`;
//   - grid → auto-layout: one column → a column, one row → a row, several columns → a wrapping row of fixed-width cells;
//     a grid whose items span tracks, are placed by line, or do not sit in reading order keeps its children where they
//     are (no auto-layout), noted;
//   - every auto-layout is checked against the page: the children must sit where it puts them (main axis: start,
//     padding, the sizes before, gap, justify, Figma's line breaks; cross axis: alignItems / alignSelf in the line), to
//     the px. One that does not (a margin, margin: auto, a relative offset, a grid row taller than its items, …) is not
//     written: that frame keeps its children at their x/y, counted as approximated (`flex`, `grid`);
//   - block flow → a frame without auto-layout, each child at its x/y; an absolute or fixed child of an auto-layout
//     frame → `absolute: true` at its x/y;
//   - a text sits where the page draws its lines: a box taller than them that places them itself (a button, a table
//     cell, a grid with place-items) is a frame of its size, the TEXT inside at its line's place; an empty line
//     between two others counts as one of them;
//   - an element whose content is text and inline elements → one TEXT (what inline elements style otherwise as its
//     `runs`; what no run says is counted); text beside block children → a TEXT per run; single line hugs, wrapped text has a fixed width, the
//     one the page wrapped it in (not its widest line's, nor its element's where a float takes part of that), and a little more where a line fills it (in an
//     auto-layout the line gets that room from letter spacing: fitted); lines that come only from line breaks hug where they fill their box (Figma may
//     need more than the browser, and would wrap inside a word), and keep the box where it has room; a hugging text in a full
//     wrapping row or a grid is in a frame of its item's size (heldIn);
//   - what inline elements draw behind their words → a frame behind the TEXT for each line they are on (behindOf);
//   - text beside floats → a TEXT for each width they leave its lines (the walk divides it: probe-capture.ts besideFloats); what
//     holds a float comes after its siblings that paint under it, as the page paints floats over blocks (floatsOver);
//   - borders → strokes inside (per-side weights when the sides differ), a ring → the stroke the probe read; radius
//     (a button the browser draws itself: the border and corners it draws);
//     opacity; overflow hidden → clip; images → image paints by file;
//   - shadows → effects, but for the one read as a ring (its stroke); a spread is drawn by Figma only on a frame that clips, so
//     one that nothing in it sticks out of, or lies over the border of, clips its content (reaches), any other is counted (`shadow-spread`).
//     Figma starts an inset one at the frame's edge, not inside its border, and shadows a frame with its ring: the spread makes up for
//     both on a frame that clips (css-paint.ts spreadBy), else they are counted (`shadow-inset`, `shadow-ring`). Counted too, where it
//     shows: an inset one over what is in the box (`shadow-over`), an outer one that follows what sticks out of a frame that does not
//     clip (`shadow-children`) or what shows of a picture (`shadow-picture`, `shadow-picture-unread`); gradients that
//     fill their box once → gradient paints, in their place among the images (css-paint.ts makes both);
//   - an element with no paint, stroke, clip or padding and exactly one child of the same box is that child; an empty
//     unpainted leaf is left out (in an auto-layout parent it is kept: it takes space).
//   - an element the component map names → an INSTANCE (`component`, `props`, the component's name, its box and place);
//     nothing inside it is written. A --root element the map names is the instance inside the keyed root frame.
// Pseudo-element content, transforms and filters are not captured, nor the shadows and gradients Figma cannot draw (a tiled or
// repeating gradient, the shadow of a box that paints nothing, …): they are counted under `dropped`, those two with why
// (CaptureResult.why).
import type { TextOf } from "./probe-runs.ts";
import { ALIGNED, ARROW, HANDLE, WORDS } from "./verify-shared.ts";
import type { DrawnLook } from "./capture-button.ts";
import type { ControlWords } from "./probe-control.ts";
import type { TreeFill, TreeFont, TreeLayout, TreeNodeSpec, TreeRun, TreeRunFont, TreeStrokes } from "../bridge/src/tree-spec.ts";
import { MAX_TEXT_RUNS, MAX_TREE_DEPTH, MAX_TREE_NODES } from "../bridge/src/tree-spec.ts";
import { UNWRITTEN_WORDS, spreadBy, strokeRoom, type CssGradient, type CssShadow, type Unwritten } from "./css-paint.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import { mapImagePaints } from "../bridge/src/image-spec.ts";
import { formatHex } from "../bridge/src/hex-color.ts";
import { parseCssColor } from "./color.ts";
import type { InlineBox, LineFit, WalkMedia, WalkSpace } from "./probe-capture.ts";
import { FIGMA_PARTS, charsOf, spacedParts, unjoined, withHyphen } from "./text-spacing.ts";

// ---------------------------------------------------------------- what capture-page.ts hands over
/** Page coordinates, px. */
export interface CapRect { x: number; y: number; w: number; h: number }
/** A text's font as rendered: the family Chromium drew it with, the computed size, weight, style and colour. */
export interface CapFont {
  family: string;
  /** the font the browser drew, when `family` is written in its place: the platform's pick for a generic CSS family, which
   *  Figma does not offer (probe-fonts.ts genericPick). Counted as approximated (`generic-font`) */
  standsFor?: string;
  size: number;
  weight: number;
  italic: boolean;
  /** px; null for `normal` (Figma's auto) */
  lineHeight: number | null;
  letterSpacing: number;
  /** px more after each space of a run in it (a text's own: CapText.space) */
  wordSpacing?: number;
  /** a CSS colour, rgb()/rgba() */
  color: string;
  textAlign: string;
  direction: string;
  textTransform: string;
  textDecoration: string;
}
export interface CapText {
  kind: "text";
  text: string;
  /** the text's own box (a Range over it), or a control's content box */
  rect: CapRect;
  lines: number;
  /** every line of it ends at a line break of its own: the page wrapped none (absent: it did, or it is not known) */
  unwrapped?: true;
  /** where across the page its lines could run, when the page wrapped them (absent: not known). `float`: a float beside them
   *  takes part of their block's width; an element's one line has a room too, then */
  room?: { x: number; w: number; float?: true };
  /** between which widths a box breaks its lines as the page does, when the page wrapped them (absent: not known) */
  fit?: LineFit;
  /** what its inline elements draw behind its words */
  paints?: InlineBox[];
  /** the page spreads its last line's words to both edges: its text goes on below, in another TEXT */
  spread?: boolean;
  /** a float beside it takes room that could not be worked out */
  unsure?: boolean;
  /** the page draws it over a float */
  over?: boolean;
  /** the page draws a hyphen at its end, inside a word that goes on in the next TEXT */
  hyphen?: boolean;
  /** a first letter that floats: the box it is drawn on */
  letter?: { rect: CapRect; background: string | null; border: { widths: [number, number, number, number]; color: string } | null; radius: number };
  font: CapFont;
  /** its characters by font, in order, when inline children are styled otherwise (`font` absent: the text's own) */
  runs?: Array<{ text: string; font?: CapFont }>;
  /** the room in it that is no character's */
  space?: WalkSpace;
  /** where its lines start and how high they are, when a run's size makes one higher than the text's own */
  box?: { y: number; h: number };
  /** something of its inline children's styles is not in `runs` */
  mixed?: boolean;
  /** a form control's value or placeholder: drawn centred in its content box, cut off at its end; "lines" (a textarea): from
   *  the top, its line breaks kept */
  control?: boolean | "lines";
  /** a control's: where the browser draws its words, on the page (absent: not known) */
  words?: ControlWords;
  /** cut off with an ellipsis after this many lines (text-overflow, line-clamp) */
  cut?: number;
  /** a list item's marker, drawn beside the flow */
  marker?: boolean;
  /** which of the page's words it is (the page map's: probe-runs.ts) */
  of?: TextOf;
  /** its text-shadow, bottom to top */
  effects?: CssShadow[];
  /** one it has is not in `effects`: its words have several ("mixed"), or a colour of it is not read ("color") */
  shade?: "mixed" | "color";
}
/** An image saved under <out>/images: its path relative to the project, its id and size, and how it fills its node. */
export interface CapImage {
  file: string;
  sha256: string;
  w: number;
  h: number;
  /** "source": the bytes the page loaded; "screenshot": a PNG of the element (a format Figma does not take, an inline
   *  SVG, a canvas) — it shows the element's own background and border too */
  from: "source" | "screenshot";
  scaleMode: "fill" | "fit" | "tile";
  /** a tile's scale */
  scale?: number;
  /** how the CSS fit was approximated, when it was */
  note?: string;
}
export interface CapBorder {
  /** [top, right, bottom, left], px */
  widths: [number, number, number, number];
  color: string;
  from: "border" | "box-shadow" | "outline";
  align: "inside" | "outside" | "center";
}
export interface CapEl {
  kind: "el";
  path: string;
  tag: string;
  name: string;
  rect: CapRect;
  display: string;
  position: string;
  zIndex: number;
  /** a float: the page paints it over the backgrounds and borders of the blocks around it, those that follow it too */
  float?: boolean;
  /** in the flow, but painted over it as a positioned element is (it is faded, transformed, filtered, …) */
  lifted?: boolean;
  /** an instance's: where the floats inside it are that stick out of its box */
  sticking?: CapRect[];
  flexDirection: string;
  flexWrap: string;
  justifyContent: string;
  alignItems: string;
  alignSelf: string;
  flexGrow: number;
  order: number;
  gridColumns: number[];
  gridRows: number[];
  gridPlaced: boolean;
  rowGap: number | null;
  columnGap: number | null;
  /** [top, right, bottom, left], px */
  padding: [number, number, number, number];
  /** a CSS colour; null when transparent */
  background: string | null;
  border: CapBorder | null;
  /** a control the browser draws itself (capture-button.ts): the border and corners it draws, where `border` and `radius` are
   *  what the computed style says — the border the page lays its content out in. `key`: what that drawing depends on */
  drawn?: DrawnLook & { key?: string };
  radius: number | [number, number, number, number] | null;
  opacity: number;
  clip: boolean;
  media: WalkMedia | null;
  /** what the element draws itself (an <img>, or a screenshot of an <svg>, a <canvas>, …) */
  image: CapImage | null;
  /** its CSS background image (or a screenshot of the element, children hidden, when the format is not one Figma takes) */
  backgroundImage: CapImage | null;
  /** the background images under that one, top to bottom (absent: it has one, or none) */
  moreBackgroundImages?: CapImage[];
  /** its background images and the gradients Figma can draw, top to bottom, when there is a gradient (then in place of
   *  `backgroundImage` and `moreBackgroundImages`, which are the images alone) */
  layers?: Array<CapImage | CssGradient>;
  /** its shadows, bottom to top, but for the one that is its border */
  effects?: CssShadow[];
  /** the widths of the border the page starts its inset shadows inside of, when it has both (one that does not show has none in `border`) */
  insetBorder?: number[];
  /** the page paints a shadow of it over the ring that is its `border` */
  overRing?: true;
  /** one sees through the pictures and gradients that are all its layer is filled with, or it could not be read whether one does */
  seeThrough?: "yes" | "unread";
  /** a gradient or a shadow of it is in the picture made of it */
  pictured?: true;
  /** the shadows and gradients it has that are not in `effects` and `layers`, and why */
  unwritten?: Array<{ kind: "shadow" | "gradient" | "text-shadow"; why: Unwritten }>;
  /** the arrow the browser draws on a <select>, or a <textarea>'s resize handle (capture-control.ts): its picture and where it is on the page */
  arrow?: { image: CapImage; rect: CapRect };
  /** its text, when its content is text and inline elements only */
  text: CapText | null;
  /** what cannot be written on it (`pseudo-element`, `transform`, `filter`, `image`,
   *  `list-marker`, `button-label`, `select-arrow`, `resize-handle`) */
  dropped: string[];
  /** what is written otherwise than it is drawn (`border-style`, `border-colors`, `fieldset-legend`, `text-indent`, `writing-mode`) */
  approximated?: string[];
  /** the Figma component it renders as (the component map read in the write direction: code-usage.ts figmaUsageOf): an
   *  instance at its place, with these property values; its children are not captured */
  instance?: CapInstance;
  children: Array<CapEl | CapText>;
}
/** An element the component map names: the component as a tree spec names it, its property values, the layer's name. */
export interface CapInstance { component: string; props: Record<string, string | boolean>; name: string }
/** One width of a capture. */
export interface CaptureDoc {
  /** the slug the files are named by */
  name: string;
  width: number;
  url: string;
  /** the whole document (true) or the --root element */
  document: boolean;
  /** the page's background (body, else html): the root's fill when the root paints none */
  background: string | null;
  root: CapEl;
}

// ---------------------------------------------------------------- what the conversion says
export interface Tally { count: number; samples: string[] }
export interface CaptureStats {
  nodes: number;
  frames: number;
  texts: number;
  /** instances of the file's components (elements the component map names) */
  instances: number;
  images: number;
  depth: number;
  /** every font the texts use, family + Figma style, first-use order */
  fonts: Array<{ family: string; style: string }>;
  /** what could not be written, by kind */
  dropped: Record<string, Tally>;
  /** what was written as the nearest thing the tree spec has, by kind */
  approximated: Record<string, Tally>;
}
/** `paths`: for every node of `spec` in pre-order (the root first, then each child's subtree in order), the page path of the
 *  element it was made from (the root's: the captured element), null for a text that is no element of its own (a run of
 *  text beside other children, a painted element's text inside its frame) — what verify after write pairs the written layers with. */
export type CaptureResult = { ok: true; spec: TreeNodeSpec; stats: CaptureStats; candidates: Candidate[]; paths: Array<string | null>;
  /** the reasons (UNWRITTEN_WORDS) of what `stats.dropped` counts as a shadow or a gradient, each with how many elements it is on */
  why: Record<string, Record<string, number>>;
  /** the elements whose picture has a gradient or shadow of theirs in it */
  shots: string[];
  /** …and those whose shadows' spread makes up for their border or ring */
  fits: string[];
  /** …and for a TEXT that is part of what an element says, which part (as `paths`, one for every node) */
  textOf: Array<TextOf | null> } | { ok: false; error: string; stats: CaptureStats };

/** How many sample paths a tally keeps. */
const SAMPLES = 3;
const r2 = (n: number): number => Math.round(n * 100) / 100;
/** How much more than the browser Figma can need for a line `w` wide, px: the one allowance every text that just fills its box, its row or its
 *  column gets. (Measured live on 1100 widths, 11 to 64 px in six fonts: never more than 0.25 px and a thousandth of the line, never less than the browser.) */
const extra = (w: number): number => 0.4 + 0.0015 * w;
/** …and how far a line that took the next one's first word would be over its box, at least, px. */
const SHORT = 0.3;
/** The most a space, or a line's letters all together, get narrower or wider than on the page for that, px: what a full line needs, and what no one sees once the text
 *  wraps elsewhere. A line that would need more is one Figma parts where the browser does not (after the / of a path, say). */
const LEEWAY = (w: number): number => 1 + extra(w);
/** …where the width at which a line would take the next word is not known: Figma measures a line a little wider or narrower than
 *  the browser, so with none a full line is broken too early, with more another takes the next word. Measured live on 20 long
 *  texts (5 fonts, 4 widths): 5 broke elsewhere with none, 1 with this, 3 with 0.5. */
const SPARE = 0.25;
/** …and when the box is exactly its widest line, so that the page's own room is not known: that line must fit at least. */
const SPARE_TIGHT = 0.5;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** What a line can end with whose spacing Figma counts with the next line's width. */
const CARRIES = /[ \u00a0\-\u2010\u2012-\u2014\u2026/?!|}]/;
/** Where a line can end in all writings, or in one whose words have no spaces between them. */
const PARTS = /^[\s\u00ad\u200b]|[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u2e80-\uffef]|\p{Extended_Pictographic}/u;
/** The smallest side a layer can have, px. */
const LEAST = 0.01;
const near = (a: number, b: number, tol = 1): boolean => Math.abs(a - b) <= tol;
const sameBox = (a: CapRect, b: CapRect): boolean => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h);
const isEl = (n: CapEl | CapText): n is CapEl => n.kind === "el";
/** Out of its parent's flow: an absolute or fixed element, a list marker. */
const outOfFlow = (n: CapEl | CapText): boolean => (isEl(n) ? /absolute|fixed/.test(n.position) : n.marker === true);

/** What the words of a control get over their own width when they just fill their box, px. */
const CONTROL_SPARE = 2;
/** A CSS colour as a hex the tree spec takes (#rrggbb, #rrggbbaa); null when it is transparent or unreadable. */
export function hexOf(css: string | null): string | null {
  if (css === null) return null;
  const c = parseCssColor(css);
  if (!c || c.a <= 0) return null;
  return formatHex(c);
}

/** Figma's style names by weight (decided: the common naming; a file whose font names a style otherwise refuses it, with the
 *  closest names, and nothing is swapped). */
const WEIGHT_NAMES: Readonly<Record<number, string>> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };
/** A CSS weight and style as a Figma font style: the weight's name, "Italic" after it (400 italic is "Italic"). */
export function fontStyleName(weight: number, italic: boolean): string {
  const w = Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
  const name = WEIGHT_NAMES[w] || "Regular";
  if (!italic) return name;
  return w === 400 ? "Italic" : name + " Italic";
}
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|emoji|math|fangsong|-apple-system|blinkmacsystemfont)$/i;
/** The first family of a CSS font-family list that is not a generic one (unquoted), else the first. */
export function firstFamily(stack: string): string {
  const fams = stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "")).filter((f) => f !== "");
  return fams.find((f) => !GENERIC.test(f)) || fams[0] || "";
}

/** The layers a text gets that the page has no element for: the room for lines that fill their box (`tight`: a text's, or all of a full
 *  row's), and the boxes behind its words (`behind`). A page too big for all of them gets as many as fit. */
interface Extras {
  /** which are written (null: all) */
  allowed: ReadonlySet<string> | null;
  /** those asked for, in the page's order, and how many layers each takes at most */
  asked: Map<string, { tight: boolean; layers: number }>;
}
/** The spec of one width of a capture, and what it holds. Refused (ok false) past MAX_TREE_NODES or MAX_TREE_DEPTH. A page that is
 *  only past them with the layers its texts get goes without some: the lines that fill their box come first, then the boxes behind
 *  words, each in the page's order, and what is left out is said. */
export function captureSpec(doc: CaptureDoc): CaptureResult {
  const all: Extras = { allowed: null, asked: new Map() }, r = specOf(doc, all);
  if (r.ok) return r;
  const bare = specOf(doc, { allowed: new Set(), asked: new Map() });
  if (!bare.ok) return r;
  let left = MAX_TREE_NODES - bare.stats.nodes;
  const allowed = new Set<string>();
  for (const tight of [true, false]) for (const [key, a] of all.asked) if (a.tight === tight && a.layers <= left) { allowed.add(key); left -= a.layers; }
  const some = specOf(doc, { allowed, asked: new Map() });
  // (too deep with them: none)
  return some.ok ? some : bare;
}
function specOf(doc: CaptureDoc, extras: Extras): CaptureResult {
  const stats: CaptureStats = { nodes: 0, frames: 0, texts: 0, instances: 0, images: 0, depth: 0, fonts: [], dropped: Object.create(null) as Record<string, Tally>, approximated: Object.create(null) as Record<string, Tally> };
  const tally = (into: Record<string, Tally>, kind: string, at: string): void => {
    const t = into[kind] || (into[kind] = { count: 0, samples: [] });
    t.count++;
    if (t.samples.length < SAMPLES && t.samples.indexOf(at) < 0) t.samples.push(at);
  };
  const drop = (kind: string, at: string): void => tally(stats.dropped, kind, at);
  const approx = (kind: string, at: string): void => tally(stats.approximated, kind, at);
  const why: Record<string, Record<string, number>> = {}, shots: string[] = [], fits: string[] = [];
  /** A shadow or gradient of an element that is not written: counted once for each kind, with every reason. */
  const unwritten = (list: NonNullable<CapEl["unwritten"]>, at: string): void => {
    for (const kind of new Set(list.map((u) => u.kind))) {
      drop(kind, at);
      const by = (why[kind] ??= {});
      for (const w of new Set(list.flatMap((u) => (u.kind === kind ? [UNWRITTEN_WORDS[u.why]] : [])))) by[w] = (by[w] ?? 0) + 1;
    }
  };
  const fontSeen = new Set<string>();
  /** the page path of the element each frame and instance of the spec was made from (a candidate's sample paths) */
  const pagePaths = new Map<TreeNodeSpec, string>();
  /** the texts that are part of what an element says, no element of their own */
  const texts = new Map<TreeNodeSpec, TextOf>();

  /** The parent a node is placed in: its element, and the auto-layout it got (null: none). */
  interface Parent { el: CapEl; flex: { dir: "row" | "column"; align: string; wrap: boolean; grow?: boolean;
    /** a text in it that hugs would, a little wider than on the page, move what is beside it to another line or column, or break its lines */
    held?: boolean } | null }
  /** A note made while a frame's layout is decided: tallied only when that layout is the one written. */
  type Note = [kind: string, at: string];

  const contentBox = (el: CapEl): CapRect => {
    const [pt, pr, pb, pl] = el.padding;
    const b = el.border && el.border.from === "border" ? el.border.widths : [0, 0, 0, 0];
    const bt = b[0] || 0, br = b[1] || 0, bb = b[2] || 0, bl = b[3] || 0;
    return { x: el.rect.x + bl + pl, y: el.rect.y + bt + pt, w: Math.max(0, el.rect.w - bl - br - pl - pr), h: Math.max(0, el.rect.h - bt - bb - pt - pb) };
  };
  /** The part of a select's content box its arrow leaves: its words are cut off there. */
  const besideArrow = (el: CapEl, b: CapRect): CapRect => {
    const a = el.arrow?.rect;
    // (at the bottom of a vertical or turned one, it is beside no words)
    const at = a ? (a.x + a.w / 2 - el.rect.x) / el.rect.w : 0.5;
    if (!a || (at > 0.25 && at < 0.75)) return b;
    if (at > 0.5) return a.x > b.x + 1 ? { ...b, w: Math.min(b.w, a.x - b.x) } : b;
    const x = Math.max(b.x, a.x + a.w);
    return b.x + b.w > x + 1 ? { ...b, x, w: b.x + b.w - x } : b;
  };
  /** What a control's words get over their box when they just fill it (textNode), px. */
  const spareOf = (t: CapText, box: CapRect): number => {
    const free = t.words === undefined || t.control === "lines" ? Infinity : box.w - t.words.w;
    return free > -0.5 && free < CONTROL_SPARE ? CONTROL_SPARE : 0;
  };
  /** The box a control's words are written in, and how they are aligned there: the one the browser lays them out in (the room it
   *  keeps beside them is not in it), moved to where it draws them (a text-indent, a line a list box sets higher). Words longer
   *  than it start at its edge, whatever text-align says. */
  const wordsBox = (el: CapEl, t: CapText): { box: CapRect; align?: "left" | "right"; over: boolean } => {
    const cb = contentBox(el), w = t.words;
    if (!w) return { box: besideArrow(el, cb), over: false };
    const close = (a: number, b: number): boolean => Math.abs(a - b) <= 0.05, inner = w.inner ?? cb;
    const box = close(inner.x, cb.x) && close(inner.w, cb.w) ? { ...cb } : { ...cb, x: inner.x, w: inner.w };
    if (t.control === "lines") {
      // (scrolled, its first lines are above it: its frame cuts them off)
      if (!close(inner.y, cb.y)) { box.y = inner.y; box.h = Math.max(1, cb.y + cb.h - inner.y); }
      // lines it does not wrap run on past it: its frame cuts them off, where a narrower box would wrap them
      // (the longest starts at the edge, whatever text-align says; shorter ones beside it cannot be aligned to the field as well)
      if (t.unwrapped && w.w > box.w - CONTROL_SPARE) {
        const wide = w.w + CONTROL_SPARE, rtl = t.font.direction === "rtl", over = w.w > box.w + 0.5, moved = over && alignOf(t.font) !== (rtl ? "right" : "left");
        if (rtl) box.x += box.w - wide; else if (over) box.x = w.x;
        box.w = wide;
        return { box, ...(moved ? { align: rtl ? "right" as const : "left" as const } : {}), over: moved && w.lines > 1 };
      }
      return { box, over: false };
    }
    const right = box.x + box.w, end = w.x + w.w, over = w.w > box.w + 0.5, side = alignOf(t.font);
    const drop = w.y + w.h / 2 - (cb.y + cb.h / 2);
    if (Math.abs(drop) > 0.25) box.y += drop;
    if (over && w.x > box.x + 0.5 && w.x < right) { box.x = w.x; box.w = right - w.x; }
    if (over) return { box, align: Math.abs(w.x - box.x) <= Math.abs(end - right) ? "left" : "right", over };
    if (side === "right") { if (Math.abs(end - right) > 0.5) box.w = end - box.x; }
    else if (side === "center") { const off = (w.x + end) / 2 - (box.x + right) / 2; if (Math.abs(off) > 0.5) box.x += off; }
    else if (Math.abs(w.x - box.x) > 0.5) { box.x = w.x; box.w = right - w.x; }
    return { box, over };
  };
  /** It paints, strokes, clips or fills: a frame it must stay. */
  const hasLook = (el: CapEl): boolean => el.background !== null || el.border !== null || el.image !== null || el.backgroundImage !== null || el.layers !== undefined || el.clip || el.opacity < 1;
  const padded = (el: CapEl): boolean => el.padding.some((p) => p > 0);

  /** Where text-align puts a line, the writing direction read into start and end. */
  const alignOf = (f: CapFont): "left" | "center" | "right" | "justified" => {
    const rtl = f.direction === "rtl", a = f.textAlign;
    return a === "center" || a === "-webkit-center" ? "center" : a === "right" || a === "-webkit-right" || (a === "end" && !rtl) || (a === "start" && rtl) ? "right" : a === "justify" ? "justified" : "left";
  };
  const fontOf = (f: CapFont, at: string): TreeFont => {
    const style = fontStyleName(f.weight, f.italic);
    if (Math.round(f.weight) % 100 !== 0) approx("font-weight", at);
    const key = f.family + "|" + style;
    if (!fontSeen.has(key)) { fontSeen.add(key); stats.fonts.push({ family: f.family, style }); }
    const out: TreeFont = { family: f.family, weight: style, size: r2(Math.max(1, f.size)) };
    const color = hexOf(f.color);
    if (color) out.color = color;
    if (f.lineHeight !== null && f.lineHeight > 0) out.lineHeight = { unit: "px", value: r2(f.lineHeight) };
    if (f.letterSpacing) out.letterSpacing = { unit: "px", value: r2(f.letterSpacing) };
    const align = alignOf(f);
    if (align && align !== "left") out.align = align;
    if (f.textTransform === "uppercase") out.case = "upper";
    else if (f.textTransform === "lowercase") out.case = "lower";
    else if (f.textTransform === "capitalize") out.case = "title";
    if (/underline/.test(f.textDecoration)) out.decoration = "underline";
    else if (/line-through/.test(f.textDecoration)) out.decoration = "strikethrough";
    return out;
  };
  /** What `f` has that differs from `base` (a run's font over its node's), null when nothing does. A run's font says its
   *  spacing, case and decoration whole: one it leaves out is the default. */
  const overFont = (base: TreeFont, f: TreeFont): TreeRunFont | null => {
    const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
    const { family, weight, size, color, lineHeight, letterSpacing, case: textCase, decoration } = f;
    const out: TreeRunFont = {
      ...(family !== undefined && family !== base.family ? { family } : {}), ...(weight !== undefined && weight !== base.weight ? { weight } : {}),
      ...(size !== undefined && size !== base.size ? { size } : {}), ...(color !== undefined && color !== base.color ? { color } : {}),
      ...(lineHeight !== undefined && !eq(lineHeight, base.lineHeight) ? { lineHeight } : {}),
    };
    if (!Object.keys(out).length && eq(letterSpacing, base.letterSpacing) && textCase === base.case && decoration === base.decoration) return null;
    if (letterSpacing) out.letterSpacing = letterSpacing;
    if (textCase) out.case = textCase;
    if (decoration || base.decoration || !Object.keys(out).length) out.decoration = decoration || "none";
    return out;
  };
  /** A text's font and, when its characters are in several, its runs over it. The font is the text's own, or the first run's
   *  when the text's own draws no character: a font nothing shows must not be one the file needs. */
  /** (`indents`: [where a paragraph starts, how far its first line starts in]) */
  /** (`tuned`: what fitted gives) */
  const fontsOf = (t: CapText, at: string, indents: ReadonlyArray<[number, number]> = [], tuned?: ReadonlyMap<number, number>): { font: TreeFont; runs?: TreeRun[]; text: string } => {
    const styled = t.runs && t.runs.length <= MAX_TEXT_RUNS ? t.runs : [{ text: t.text }];
    // (what stands between two characters is spacing after the first; a text with too many words for that keeps its styles)
    let parts = spacedParts(styled, t.space, t.font, false, tuned);
    if (tuned?.size && parts.length + 2 * indents.length > MAX_TEXT_RUNS) {
      // (too many full lines for the runs a text may have: the first ones get their room)
      const bare = spacedParts(styled, t.space, t.font).length + 2 * indents.length, some = new Map([...tuned].sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, Math.floor((MAX_TEXT_RUNS - bare) / 2))));
      approx("tight-text", at);
      parts = spacedParts(styled, t.space, t.font, false, some);
    }
    if (parts.length + 2 * indents.length > MAX_TEXT_RUNS) { approx("word-spacing", at); parts = spacedParts(styled, t.space?.gaps && styled.length + 2 * (t.space.gaps.length + indents.length) < MAX_TEXT_RUNS ? { gaps: t.space.gaps } : undefined, { ...t.font, wordSpacing: 0 }, true); }
    const text = parts.map((p) => p.text).join(""), out = { ...runsOver(parts, t, at), text };
    if (!indents.length) return out;
    // each paragraph's, up to its line break
    const by = new Map(indents);
    let here = 0, indent = by.get(0) ?? 0;
    const runs = (out.runs ?? [{ text }]).flatMap((r): TreeRun[] => {
      const cut: TreeRun[] = [];
      let text = "";
      const close = (): void => { if (text) cut.push({ ...r, text, ...(indent > 0 ? { paragraphIndent: r2(indent) } : {}) }); text = ""; };
      for (const line of r.text.split(/(?<=\n)/)) {
        text += line;
        here += unjoined(line).length;
        if (!line.endsWith("\n")) continue;
        const next = by.get(here) ?? 0;
        if (next !== indent) { close(); indent = next; }
      }
      close();
      return cut;
    });
    return { font: out.font, runs, text };
  };
  const runsOver = (parts: NonNullable<CapText["runs"]>, t: CapText, at: string): { font: TreeFont; runs?: TreeRun[] } => {
    const inked = parts.filter((r) => r.text.trim() !== "");
    const base = inked.every((r) => r.font) ? inked[0]?.font ?? t.font : t.font;
    // characters in a font written in the place of the one the browser drew (the platform's pick for a generic family): once a text
    if ((parts.length < 2 && !parts.some((r) => r.font) ? [t.font] : [base, ...inked.map((r) => r.font ?? t.font)]).some((f) => f.standsFor !== undefined)) approx("generic-font", at);
    if (parts.length < 2 && !parts.some((r) => r.font)) return { font: fontOf(t.font, at) };
    // white space in the text's own font: that font's look, in the face of the one that is used
    const own = base === t.font ? t.font : { ...t.font, family: base.family, weight: base.weight, italic: base.italic };
    const font = fontOf(base, at);
    const runs: TreeRun[] = [];
    let before = "";
    for (const r of parts) {
      const over = overFont(font, fontOf(r.font ?? own, at)), key = JSON.stringify(over), last = runs[runs.length - 1];
      if (last && key === before) last.text += r.text; else runs.push({ text: r.text, ...(over ? { font: over } : {}) });
      before = key;
    }
    return runs.some((r) => r.font) ? { font, runs } : { font };
  };
  const aligned = (f: CapFont): boolean => {
    const a = f.textAlign;
    return a === "center" || a === "-webkit-center" || a === "right" || a === "end" || a === "justify" || (a === "start" && f.direction === "rtl");
  };

  /** What a box `w` wide needs more for the lines the page wrapped in it to break alike in Figma, px: room for the widest and what
   *  Figma can need more for it, but no more than halfway to where a line would take the next one's first word. */
  const spareIn = (t: CapText, w: number): number => {
    if (t.lines < 2 || t.unwrapped || t.cut !== undefined || t.control) return 0;
    // (justified lines are as wide as the box, whatever their words need)
    const most = (t.fit && alignOf(t.font) === "justified" ? t.fit.w : Math.max(t.fit?.w ?? 0, t.rect.w)) + Math.max(0, -t.font.letterSpacing), next = t.fit?.next;
    // (a box wider than that is not what the page wrapped it in)
    if (next !== undefined) return next <= most || w > next + 0.5 ? 0 : Math.max(0, Math.min(most + extra(most), (most + next) / 2) - w);
    return spareFor(t, w);
  };
  /** …where nothing is known of its lines but the widest one's box. */
  const spareFor = (t: CapText, w: number): number => (t.lines > 1 && !t.unwrapped && near(w, t.rect.w) ? Math.max(0, t.rect.w - w) + (w - t.rect.w > 0.02 ? SPARE : SPARE_TIGHT) : 0);
  /** The lines of `t` a box `w` wide breaks as the page does, by the letter spacing of a character here and there: [which, px more]. A box
   *  that follows its frame's width can be no wider than it, so a line that fills it gets its room from the space before it: Figma counts the spacing
   *  of the space it wraps at with the line after it, and draws none of it, as long as that line's first letter would still fit on the one before
   *  (measured live; the room before the letter, a joiner's spacing, the same). Else, and in the first line of a paragraph, it comes from a space of
   *  the line's own, or its letters: that is what Figma draws it wider by.
   *  `off`: how far in the box starts from where the lines are measured from. `said`: its lines are not known, or one is not held by LEEWAY: then it and
   *  those after it, which start elsewhere, are as they are without this. */
  interface Fitted { tuned?: Map<number, number>; said?: true;
    /** the characters that need one that does not show before them */
    ends?: number[] }
  const fitted = (t: CapText, w: number, indents: ReadonlyArray<[number, number]>, off: number): Fitted => {
    const tuned = new Map<number, number>(), ends: number[] = [], ink: number[] = [];
    if (t.cut !== undefined || t.control || t.unwrapped && t.lines > 1) return { tuned };
    for (let i = 0; i < t.text.length; i++) if (!/[ \t\n\r\f]/.test(t.text[i] ?? "")) ink.push(i);
    const known: NonNullable<LineFit["lines"]> | undefined = t.lines > 1 ? t.fit?.lines : [[0, t.rect.w + (indents[0]?.[0] === 0 ? indents[0][1] : 0), 0, 0]];
    if (!known || (t.lines > 1 && t.fit?.chars !== ink.length)) return { tuned, ...(spareIn(t, w) > 0 ? { said: true as const } : {}) };
    let at = 0, said = false;
    const own = (t.runs ?? [{ text: t.text, font: undefined }]).map((r) => ({ end: (at += r.text.length), font: r.font })), gaps = new Map(t.space?.gaps ?? []), joins = new Map(t.space?.joins ?? []);
    const letters = (i: number): number => (own.find((o) => o.end > i)?.font ?? t.font).letterSpacing;
    // what the page has after a character: its own spacing, a gap, word spacing
    const after = (i: number): number => { const f = own.find((o) => o.end > i)?.font; return letters(i) + (gaps.get(i) ?? 0) + (/[ \u00a0]/.test(t.text[i] ?? "") ? (f ? f.wordSpacing : t.space?.words ?? t.font.wordSpacing) ?? 0 : 0); };
    // (what an inline element has before the first letter of a text that is centred, or read from the right, is no part of its first line there)
    const lead = t.lines > 1 && !t.space?.indent ? t.space?.indents?.find(([i]) => i === 0)?.[1] ?? 0 : 0;
    /** the least the space before a line may have over the page's, or its first word comes up */
    let low = -Infinity;
    /** what the first word of a line has after it that kept it off the one before: Figma does not count it again (measured live) */
    let held = 0;
    known.forEach(([n, wide0, takes0, over, sides = 0], k) => {
      if (said) return;
      const wide = wide0 + (k ? 0 : lead), takes = takes0 && takes0 + (k ? 0 : lead);
      const begin = ink[n], z = known[k + 1], last = ink[(z ? z[0] : ink.length) - 1];
      if (begin === undefined || last === undefined) return;
      // a word the page parts where Figma does not: too long for a line of its own, Figma starts it on the line before, and has places of its own to part one
      const beside = t.text.slice(Math.max(0, begin - 1), begin + 1);
      if (begin > 0 && !PARTS.test(beside) && beside.search(FIGMA_PARTS) !== 0) {
        const start = t.text.slice(0, begin).search(/[^\s\u00ad\u200b]*$/), first = known.find(([i]) => ink[i] === start);
        if (/^[-?]/.test(beside) || FIGMA_PARTS.test(t.text.slice(start, begin + 1)) || (first && first[3] > 0 && first[3] - off <= w)) said = true;
      }
      // (the spacing after a line's last letter is part of it on the page, and not in Figma)
      const need = wide - off - letters(last), next = takes ? takes - off - letters(last) : 0, before = begin > 0 ? t.text[begin - 1] ?? "" : "";
      if (need > w + 1) { said = true; return; }
      const twice = held;
      held = 0;
      const more = next > need ? Math.min(extra(need), (next - need) / 2) : extra(need);
      /** the lines by `by` px more on the space before: whether that is counted, and what is wrong then: how much too wide it is, how much more would keep the next word off */
      const join = joins.get(begin) ?? 0, room = CARRIES.test(before) && over > 0 ? w - (over - off) - join : null, had = tuned.get(begin - 1) ?? 0;
      const tried = (by: number): { much: number; less: number } => {
        const counted = room === null ? 0 : by <= room ? after(begin - 1) + by - letters(begin) : -join, count = counted - twice;
        return { much: need + count + more - w, less: next > need ? w + SHORT - next - count : 0 };
      };
      const floor = low, leaves = (by: number, inner = 0): void => { low = next > need ? tried(by).less + inner : -Infinity; };
      leaves(had);
      const right = (by: number): boolean => { const q = tried(by); return q.much <= 0.01 && q.less <= 0.01; };
      if (right(had) && (room === null || had > room + 0.3 || had < room - extra(need))) return;
      if (room !== null) {
        const zero = tried(Math.min(had, room)), most = Math.min(had, room) - Math.max(0, zero.much), least = Math.min(had, room) + Math.max(0, zero.less), by = zero.less > 0.01 ? least : most;
        // (nor may it let its line's first word up; a space much narrower or wider than the page's would be seen, once the text wraps otherwise)
        for (const one of [r2(Math.min(by, room - extra(need))), r2(room + 0.3)]) if (right(one) && one >= floor - 0.01 && one >= -LEEWAY(need) - Math.max(0, after(begin - 1) - letters(begin)) && one <= LEEWAY(need)) { if (Math.abs(one) > 0.01) tuned.set(begin - 1, one); leaves(one); return; }
      }
      const { much, less } = tried(had);
      if (less > 0.01) {
        // (the space the next word would come up after)
        const after0 = z ? (ink[z[0]] ?? 0) - 1 : -1, word = /^[^ \t\n\r\f]+/.exec(t.text.slice(after0 + 1))?.[0] ?? "", end = after0 + word.length;
        // (what an inline element has after that word keeps it off the line on the page: Figma counts that before a character that does not show)
        const counts = z && sides > 0.1 && !FIGMA_PARTS.test(word) ? sides : 0, rest = less - counts;
        low -= counts;
        held = counts;
        if (counts && !gaps.has(end)) tuned.set(end, r2(counts));
        if (counts && !joins.has(end + 1)) ends.push(end + 1);
        if (rest <= 0.01) { /* held by that */ } else if (rest <= LEEWAY(need) && after0 > last && CARRIES.test(t.text[after0] ?? "")) tuned.set(after0, r2(rest)); else said = true;
      }
      if (much <= 0.01) return;
      const chars = charsOf(t.text.slice(begin, last + 1)), space = t.text.slice(begin, last).search(/[ \u00a0]/);
      low += much;
      if (much > LEEWAY(need)) said = true;
      else if (space >= 0 && much <= 1) tuned.set(begin + space, r2(-much));
      else if (chars.length > 1) { const each = -Math.ceil((much / (chars.length - 1)) * 100) / 100; let i = begin; for (const ch of chars.slice(0, -1)) { tuned.set(i, each); i += ch.length; } }
      else said = true;
    });
    return { tuned, ...(said ? { said } : {}), ...(ends.length ? { ends } : {}) };
  };
  /** Whether a line of `t` fills a box `w` wide. */
  const fills = (t: CapText, w: number): boolean => spareIn(t, w) > 0;
  /** The letter spacing after a text's last letter, where that moves its line: the page centres it, or sets it at the right, with that, and Figma
   *  without (measured live). Less than what can be seen is none. */
  const lastSpacing = (t: CapText, always = false): number => {
    const align = always ? "right" : alignOf(t.font), by = (t.runs?.[t.runs.length - 1]?.font ?? t.font).letterSpacing;
    return t.font.direction !== "rtl" && (align === "center" ? Math.abs(by) / 2 : align === "right" ? Math.abs(by) : 0) > 0.75 ? by : 0;
  };
  /** …of a text of several lines: a character that does not show after the last of them. */
  const ended = (t: CapText): CapText => {
    if (t.lines <= 1 || t.cut !== undefined || t.control || !lastSpacing(t)) return t;
    const joins = new Map(t.space?.joins ?? []);
    for (let i = t.text.indexOf("\n"); ; i = t.text.indexOf("\n", i + 1)) { const at = i < 0 ? t.text.length : i; if (!joins.has(at) && at > 0 && t.text[at - 1] !== "\n") joins.set(at, 0); if (i < 0) break; }
    return { ...t, space: { ...t.space, joins: [...joins] } };
  };
  /** What the one line of a text in an auto-layout has beside its letters at each end, as its frame's padding ([left, right], px): all of it where the text
   *  hugs (in a `row` the spacing after its last letter too, which moves what is after it), else what moves it from where text-align puts it. */
  const endsOf = (t: CapText, hug: boolean, row = false): [number, number] => {
    const one = t.lines <= 1 && !t.text.includes("\n") && t.cut === undefined && !t.control, align = alignOf(t.font), last = one ? (hug ? (row ? lastSpacing(t, true) : 0) : lastSpacing(t)) : 0;
    const e = !one || (!t.space?.ends && !last) ? undefined : { l: t.space?.ends?.l ?? 0, r: (t.space?.ends?.r ?? 0) + last };
    const [l, r] = !e ? [0, 0] : hug ? [e.l, e.r] : align === "center" ? [e.l - e.r, e.r - e.l] : align === "left" ? [e.l, 0] : [0, e.r];
    return [r2(Math.max(0, l)), r2(Math.max(0, r))];
  };
  /** …out of the flow of an auto-layout. (The same nodes: what they are of is kept by node.) */
  const aside = (list: TreeNodeSpec[]): TreeNodeSpec[] => { for (const n of list) n.absolute = true; return list; };
  /** The TEXT `t` in a frame of its item's place and size, for the room beside its one line (`ends`: endsOf) or the boxes drawn behind its words
   *  (`behind`, in the frame's coordinates). The text fills the frame, and follows its width as the frame its height. One that hugs is hugged. */
  const framed = (t: TreeNodeSpec, name: string, size: { w: number; h: number }, ends: [number, number], behind: TreeNodeSpec[]): TreeNodeSpec => {
    const hug = t.autoResize === "width_and_height", { x, y, ...text } = t, [l, r] = ends;
    if (!hug) { text.grow = 1; if (text.box) text.box = { ...text.box, w: r2(Math.max(1, size.w - l - r)) }; }
    stats.frames++;
    const out: TreeNodeSpec = {
      name, ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}), box: { w: r2(size.w), h: r2(size.h) }, layout: { display: "flex", flexDirection: "row", ...(l || r ? { padding: [0, r, 0, l] } : {}) },
      ...(hug ? { widthMode: "hug" as const } : {}), heightMode: "hug", children: [...aside(behind), text],
    };
    if (l || r) ENDS.set(out, ends);
    return out;
  };
  /** The TEXT `t` in a frame of the size of its element or item (`item`, on the page), at `x`, `y` in it: a little wider than on the page,
   *  it moves nothing beside the frame. */
  const heldIn = (t0: TreeNodeSpec, name: string, item: CapRect, x: number, y: number, behind: TreeNodeSpec[]): TreeNodeSpec => {
    stats.frames++;
    // (one line stands where its letters do: its place says its indent)
    const by = t0.text?.includes("\n") === false && t0.autoResize === "width_and_height" ? t0.runs?.[0]?.paragraphIndent ?? 0 : 0, runs = by ? t0.runs?.map(({ paragraphIndent: _by, ...r }) => r) : t0.runs, { runs: _runs, ...rest } = t0;
    const t: TreeNodeSpec = by ? { ...rest, ...(runs && (runs.length > 1 || runs[0]?.font) ? { runs } : {}), ...(t0.box ? { box: { ...t0.box, w: r2(Math.max(1, t0.box.w - by)) } } : {}) } : t0;
    return { name, box: { w: r2(Math.max(1, item.w)), h: r2(Math.max(1, item.h, y + (t.box?.h ?? 0))) }, children: [...behind, { ...t, x: r2(x), y: r2(y) }] };
  };
  /** Whether `layers` more for the text or row `key` are written (Extras). */
  const given = (tight: boolean, key: string, layers: number): boolean => { extras.asked.set(key, { tight, layers }); return extras.allowed === null || extras.allowed.has(key); };
  const keyOf = (t: CapText, at: string): string => `${at} ${t.rect.x} ${t.rect.y}`;
  /** endsOf, when its frame is written; said when it is not. */
  const endsGiven = (t: CapText, hug: boolean, row: boolean, at: string): [number, number] => {
    const e = endsOf(t, hug, row);
    if (e[0] + e[1] < 0.5) return [0, 0];
    if (given(true, "ends " + keyOf(t, at), 1)) return e;
    approx("inline-gap", at);
    return [0, 0];
  };
  /** What the inline elements of `t` draw behind its words, a frame each, placed from `origin`. */
  const behindOf = (t: CapText, origin: { x: number; y: number }, at: string): TreeNodeSpec[] => {
    const drawn = (t.paints ?? []).filter((p) => hexOf(p.background) !== null || (p.widths.some((v) => v > 0) && hexOf(p.color) !== null)).length;
    // (and a frame to hold them)
    return behindIn(t, origin, at, drawn > 0 && given(false, "boxes " + keyOf(t, at), drawn + 1));
  };
  const behindIn = (t: CapText, origin: { x: number; y: number }, at: string, written: boolean): TreeNodeSpec[] => (t.paints ?? []).flatMap((p): TreeNodeSpec[] => {
    for (const k of p.lost ?? []) if (k === "inline-paint") drop(k, at); else approx(k, at);
    const fill = hexOf(p.background), line = p.widths.some((v) => v > 0) ? hexOf(p.color) : null;
    if (!fill && !line) return [];
    if (!written) { drop("inline-box", at); return []; }
    const [top, right, bottom, left] = p.widths, even = p.widths.every((v) => v === top), most = Math.min(p.rect.w, p.rect.h) / 2, [tl, tr, br, bl] = p.radius.map((v) => r2(Math.min(v, most))) as [number, number, number, number];
    const n: TreeNodeSpec = {
      name: p.tag, box: { w: r2(Math.max(LEAST, p.rect.w)), h: r2(Math.max(LEAST, p.rect.h)) }, x: r2(p.rect.x - origin.x), y: r2(p.rect.y - origin.y), ...(fill ? { fills: [{ type: "solid" as const, color: fill }] } : {}),
      ...(line ? { strokes: { colors: [line], align: "inside" as const, ...(even ? { weight: r2(top) } : { weights: { top: r2(top), right: r2(right), bottom: r2(bottom), left: r2(left) } }) } } : {}),
      ...(tl + tr + br + bl > 0 ? { radius: tl === tr && tl === br && tl === bl ? tl : { tl, tr, br, bl } } : {}), ...(p.opacity < 1 ? { opacity: r2(p.opacity) } : {}),
    };
    stats.frames++;
    BEHIND.add(n);
    texts.set(n, { path: p.path, box: p.part });
    return [n];
  });

  /** The texts wider than their item in an auto-layout: they keep that width there. */
  const wide = new WeakSet<TreeNodeSpec>();
  /** `t` with the hyphen the page draws where it ends inside a word, which no character of the page is: it is a text of one line then. */
  const hyphened = (t: CapText): CapText => {
    if (!t.hyphen) return t;
    const last = t.runs?.[t.runs.length - 1];
    return { ...t, text: withHyphen(t.text), ...(t.runs && last ? { runs: [...t.runs.slice(0, -1), { ...last, text: withHyphen(last.text) }] } : {}) };
  };

  /**
   * A TEXT node for `t`. `box` is the box it fills (the element it replaces, or its frame's content box); `inFlex`: it is
   * an auto-layout child (no x/y); `fill`: its width follows the parent (stretched or grown), so it wraps there; `own`: it
   * is an item of a flex row by itself, as wide as its text, which text-align does not move.
   */
  const textNode = (as: CapText, box: CapRect, origin: CapRect | null, inFlex: boolean, fill: boolean, at: string, own = false): TreeNodeSpec => {
    const t = ended(hyphened(as.space?.outer ? { ...as, rect: { ...as.rect, ...as.space.outer } } : as));
    stats.texts++;
    // (a colour the spec cannot say, or none, leaves the word in the text's own)
    if (t.mixed || (t.runs && (t.runs.length > MAX_TEXT_RUNS || t.runs.some((r) => r.font && r.font.color !== t.font.color && r.text.trim() !== "" && hexOf(r.font.color) === null))) || t.shade === "mixed") approx("mixed-inline", at);
    if (t.shade === "color") unwritten([{ kind: "text-shadow", why: "color" }], at);
    // Figma sets each line's baseline one line height below the last one's; the page adds up what is under one line and over
    // the next (seen live, #441): with a bigger word in one of several lines, some lie a few px off
    const highest = Math.max(t.font.lineHeight ?? 0, ...(t.runs ?? []).map((r) => r.font?.lineHeight ?? 0));
    if (t.box && t.box.h > 1.3 * highest && (t.runs ?? []).some((r) => r.font && r.font.size > t.font.size)) approx("mixed-size-lines", at);
    // Figma spreads no line that ends a text; what room its lines have is a guess where a float's is not known
    if (t.spread) approx("justified-line", at);
    if (t.unsure) approx("float-text", at);
    if (t.hyphen) approx("hyphen", at);
    if (t.space?.lost) approx("inline-gap", at);
    // Figma reads a paragraph the way its first letters run
    if (!t.control && t.text.split("\n").some((q) => { const first = /\p{L}/u.exec(q)?.[0]; return first !== undefined && RTL.test(first) !== (t.font.direction === "rtl") && RTL.test(q) && /[A-Za-z\u00c0-\u024f\u0370-\u052f]/.test(q); })) approx("text-direction", at);
    const single = t.lines <= 1 && t.text.indexOf("\n") < 0, side = alignOf(t.font);
    // in a box with no room to spare, lines the page did not wrap must not wrap in Figma either (a text wider than its box
    // overflows it: hugging would move what is aligned to the box, or beside it)
    const tight = t.unwrapped === true && near(box.w, t.rect.w, Math.max(1, extra(t.rect.w)));
    // one line with spaces before it (preformatted), or with more room (an inline element's padding) before its first letter than after its last, is
    // not where text-align puts what is left of it: the page's place is (in an auto-layout its frame's padding says it: endsOf)
    const [before, after] = single ? endsOf(t, false) : [0, 0];
    const placed = !inFlex && single && !fill && (/^\s/.test(t.text) || before + after > 0.1);
    // (a word that just fills an item, which nothing can wrap, is as wide as it is)
    const word = inFlex && fill && single && !/[\s\u00ad\u200b\-\u2010-\u2014/\u2e80-\uffef]/.test(t.text) && box.w <= t.rect.w + extra(t.rect.w) && box.w >= t.rect.w - 1;
    const free = t.cut === undefined && !t.control, hug = free && (tight || word || (single && !fill && (own || placed || !aligned(t.font) || box.w <= t.rect.w + Math.max(1, extra(t.rect.w)))));
    // a text that hugs stands where its first letters are, any other where its lines start: its indents are what is left from there. (Centred, or read from
    // the right, they are all of it)
    const x0 = hug && !inFlex ? t.rect.x : box.x, from = t.space?.from ?? (hug && !inFlex && single ? t.rect.x - (t.space?.indent ?? 0) : x0), rtl = t.font.direction === "rtl", off = side === "center" || rtl ? 0 : x0 - from;
    const indents = t.control ? [] : [...(t.space?.indent ? [[0, t.space.indent] as [number, number]] : []), ...(t.space?.indents ?? [])].flatMap(([i, by]): Array<[number, number]> => (by - off > 0.1 ? [[i, by - off]] : []));
    // lines the page wrapped, the longest one filling the box: the box gets a little more. The lines stay where text-align puts
    // them: the box grows on the side they leave open, on both when they are centred. In a flow the box keeps its width (fitted
    // gives the lines their room there), but for a word longer than it, which goes over its edge
    const over = (inFlex || side === "left") && !hug && free && (single || !t.unwrapped) && Math.max(t.fit?.w ?? 0, t.lines > 1 ? 0 : t.rect.w) > box.w + 1;
    const as0 = hug ? t.rect.w + (side === "left" && indents.length ? Math.max(0, t.rect.x - x0) : 0) : over ? Math.max(t.fit?.w ?? 0, t.rect.w) + extra(t.rect.w) : box.w + (inFlex ? 0 : spareIn(t, box.w));
    const fitIn = (w: number): Fitted => (hug || !free ? {} : fitted(t, w - (inFlex ? before + after : 0), indents, side === "left" && !rtl && t.lines > 1 ? Math.max(0, off) : 0));
    // (a text with a line that is not held is as wide as its box, or the little more that needs nothing of its lines)
    const first = fitIn(as0), w = first.said ? box.w + (inFlex ? 0 : spareFor(t, box.w)) : as0, fit = first.said && w !== as0 ? { ...fitIn(w), said: true as const } : first;
    const spare = inFlex || hug ? 0 : w - box.w, long = over && !fit.said;
    // (lines beside a word longer than their box are not aligned to that box any more; nor is a word the page parts anywhere)
    if (fit.said || (long && !single && side !== "left") || (free && t.fit?.parted)) approx("tight-text", at);
    // (what a line has at its start is measured from there too)
    const from0 = off > 0 && side === "left" && !rtl ? t.space?.joins?.flatMap(([i, by]): Array<[number, number]> => (by - off > 0.1 ? [[i, by - off]] : [])) : undefined;
    const joins = fit.ends ? [...(from0 ?? t.space?.joins ?? []), ...fit.ends.map((i): [number, number] => [i, 0])] : from0;
    const { text, ...styled } = fontsOf(joins ? { ...t, space: { ...t.space, joins } } : t, at, indents, fit.tuned), n: TreeNodeSpec = { text, ...styled, ...(t.effects?.length ? { effects: t.effects } : {}) };
    if (long) wide.add(n);
    if (t.control) {
      // a control's string: its content box, centred, cut off at the end
      n.box = { w: r2(Math.max(1, box.w)), h: r2(Math.max(1, box.h)) };
      // a textarea's lines run from its top, cut off by its frame
      // (a button's words can be on several lines)
      if (t.control !== "lines") { n.font = { ...n.font, valign: "center" }; if ((t.words?.lines ?? 1) <= 1) n.truncate = true; }
      if (t.control !== "lines" && t.words && t.words.lines <= 1 && t.words.w > box.w + 0.5) {
        // longer than its field: a fixed box would wrap it (seen live), one as high as its line ends it with Figma's ellipsis
        n.maxLines = 1;
        n.autoResize = "height";
        n.box.h = r2(t.words.h);
        if (origin) { n.x = r2(box.x - origin.x); n.y = r2(t.words.y - origin.y); }
        return n;
      }
      // words that just fill their box (a button as wide as its label): Figma can need up to a px more for them and would wrap
      // the last letters away (seen live: "Sub" for "Submit"). The room goes to the side text-align leaves open, on both when centred
      const room = spareOf(t, box), side = alignOf(t.font);
      if (room) n.box.w = r2(box.w + room);
      if (origin) { n.x = r2(box.x - (side === "right" ? room : side === "center" ? room / 2 : 0) - origin.x); n.y = r2(box.y - origin.y); }
      return n;
    }
    if (t.cut !== undefined) {
      // what shows of it: its box's width, that many lines, the ellipsis Figma's own
      const line = t.font.lineHeight !== null && t.font.lineHeight > 0 ? t.font.lineHeight : t.rect.h / Math.max(1, t.lines);
      n.box = { w: r2(Math.max(1, box.w)), h: r2(Math.max(1, line * t.cut)) };
      n.truncate = true;
      n.maxLines = t.cut;
      // Figma keeps no maxLines on a fixed box, and then wraps the text into it without an ellipsis (seen live)
      n.autoResize = "height";
      if (!inFlex && origin) { n.x = r2(box.x - origin.x); n.y = r2(box.y - origin.y); }
      return n;
    }
    n.box = { w: r2(Math.max(1, w)), h: r2(Math.max(1, single ? Math.max(box.h, t.rect.h) : box.h)) };
    n.autoResize = hug ? "width_and_height" : "height";
    if (!inFlex && origin) {
      n.x = r2((hug ? t.rect.x : box.x - (side === "right" ? spare : side === "center" ? spare / 2 : 0)) - origin.x);
      n.y = r2(box.y - origin.y);
    }
    return n;
  };

  const imagePaint = (img: CapImage, at: string): TreeFill => {
    stats.images++;
    if (img.note) approx("image-fit", at);
    const p: TreeFill = { type: "image", file: img.file, scaleMode: img.scaleMode };
    if (img.scaleMode === "tile" && img.scale !== undefined && img.scale > 0) p.scale = r2(img.scale);
    return p;
  };
  type Corners = [number, number, number, number];
  const cornersOf = (r: CapEl["radius"]): Corners => (Array.isArray(r) ? r : [r ?? 0, r ?? 0, r ?? 0, r ?? 0]);
  /** Whether `r`, with these corners of its own, is not all in `box`, by more than half a px: over a side of it, or over a round corner. */
  const beyond = (box: CapRect, corners: Corners, r: CapRect, own: Corners): boolean => {
    const most = Math.max(0, Math.min(box.w, box.h) / 2), [l, t, rt, b] = [r.x - box.x, r.y - box.y, box.x + box.w - r.x - r.w, box.y + box.h - r.y - r.h];
    /** a point (from a corner of the box, into it) that is not in the box */
    const off = (x: number, y: number, c: number): boolean => x < -0.5 || y < -0.5 || (x < c && y < c && Math.hypot(c - x, c - y) > c + 0.5);
    return ([[l, t], [rt, t], [rt, b], [l, b]] as const).some(([x, y], i) => {
      const c = Math.min(own[i] ?? 0, Math.min(r.w, r.h) / 2);
      // (along the arc of its own corner)
      return [0, 15, 30, 45, 60, 75, 90].some((d) => { const a = (d * Math.PI) / 180; return off(x + c * (1 - Math.cos(a)), y + c * (1 - Math.sin(a)), Math.min(corners[i] ?? 0, most)); });
    });
  };
  /** A box something is painted on, and its corners. */
  interface Part { rect: CapRect; corners: Corners }
  /** What of a part shows in a box that cuts it off (null: nothing). */
  const cutTo = (p: Part, by: Part): Part | null => {
    const x = Math.max(p.rect.x, by.rect.x), y = Math.max(p.rect.y, by.rect.y), rect = { x, y, w: Math.min(p.rect.x + p.rect.w, by.rect.x + by.rect.w) - x, h: Math.min(p.rect.y + p.rect.h, by.rect.y + by.rect.h) - y };
    if (!(rect.w > 0) || !(rect.h > 0)) return null;
    const ends = (r: CapRect): Array<[number, number]> => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]], [was, now, box] = [ends(p.rect), ends(rect), ends(by.rect)];
    // (each corner: its own where it is not cut off, and the box's where it is in that)
    const corner = (i: number): number => {
      const [a = 0, b = 0] = now[i] ?? [], [c = 0, d = 0] = was[i] ?? [], [e = 0, f = 0] = box[i] ?? [], round = by.corners[i] ?? 0;
      return Math.max(a === c && b === d ? p.corners[i] ?? 0 : 0, Math.abs(a - e) < round && Math.abs(b - f) < round ? round : 0);
    };
    return { rect, corners: [corner(0), corner(1), corner(2), corner(3)] };
  };
  /** Everything painted in `el`, but for its own look. */
  const partsIn = (el: CapEl): Part[] => {
    const shaded = (rect: CapRect, corners: Corners, effects: readonly CssShadow[] | undefined): Part[] => [{ rect, corners }, ...(effects ?? []).flatMap((e): Part[] => {
      const by = e.radius + (e.spread ?? 0), grown = (c: number): number => Math.max(0, c + by);
      return e.type === "drop_shadow" ? [{ rect: { x: rect.x + e.offset.x - by, y: rect.y + e.offset.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by }, corners: [grown(corners[0]), grown(corners[1]), grown(corners[2]), grown(corners[3])] }] : [];
    })];
    const text = (t: CapText): Part[] => [...shaded(t.space?.outer ? { ...t.rect, ...t.space.outer } : t.rect, [0, 0, 0, 0], t.effects), ...(t.paints ?? []).map((p): Part => ({ rect: p.rect, corners: cornersOf(p.radius) })), ...(t.letter ? [{ rect: t.letter.rect, corners: cornersOf(t.letter.radius) }] : [])];
    /** (a field's words, and those an ellipsis ends, are cut off by their element) */
    const said = (c: CapEl): Part[] => {
      const t = c.text;
      if (!t) return [];
      if (!t.control && t.cut === undefined) return text(t);
      return text(t.control ? { ...t, rect: t.words ? { x: t.words.x, y: t.words.y, w: t.words.w, h: t.words.h } : contentBox(c) } : t).flatMap((p) => cutTo(p, { rect: c.rect, corners: [0, 0, 0, 0] }) ?? []);
    };
    const inside = (c: CapEl): Part[] => {
      const own = cornersOf(c.drawn?.radius ?? c.radius), ring = c.border ? strokeRoom(c.border, undefined).outside : 0, out: Part[] = [], round = (v: number): number => (v ? v + ring : 0);
      const painted = c.background !== null || c.border !== null || c.image !== null || c.backgroundImage !== null || c.layers !== undefined || c.media !== null || c.instance !== undefined;
      if (painted) out.push(...shaded({ x: c.rect.x - ring, y: c.rect.y - ring, w: c.rect.w + 2 * ring, h: c.rect.h + 2 * ring }, [round(own[0]), round(own[1]), round(own[2]), round(own[3])], c.effects));
      if (c.instance) return [...out, ...(c.sticking ?? []).map((rect): Part => ({ rect, corners: [0, 0, 0, 0] }))];
      // (what one that clips holds is on its own paint, when it has some)
      if (!c.clip) return [...out, ...partsIn(c)];
      return painted ? out : partsIn(c).flatMap((p) => cutTo(p, { rect: c.rect, corners: own }) ?? []);
    };
    return [...said(el), ...(el.arrow ? [{ rect: el.arrow.rect, corners: cornersOf(null) }] : []), ...el.children.flatMap((k) => (isEl(k) ? inside(k) : text(k)))];
  };
  /** Whether some of `parts` is painted outside the box of `el`, or over its round corners: a frame that clips would cut it off. `edge`: or
   *  over the stroke inside it that is this wide ([top, right, bottom, left]), which a frame that clips draws over what is in it. */
  const reaches = (parts: readonly Part[], el: CapEl, edge: readonly number[] = []): boolean => {
    const [t = 0, r = 0, b = 0, l = 0] = edge, own = cornersOf(el.drawn?.radius ?? el.radius), in_ = (i: number, p: number, q: number): number => Math.max(0, (own[i] ?? 0) - Math.min(p, q));
    const box = { x: el.rect.x + l, y: el.rect.y + t, w: el.rect.w - l - r, h: el.rect.h - t - b }, corners: Corners = [in_(0, t, l), in_(1, t, r), in_(2, b, r), in_(3, b, l)];
    return parts.some((p) => beyond(box, corners, p.rect, p.corners));
  };
  /** Whether Figma paints the inner shadow `e`, as it is written on `el` (its spread drawn only when that clips), over some of `parts`. */
  const covers = (e: CssShadow, el: CapEl, clips: boolean, parts: readonly Part[]): boolean => {
    // (what is left free of it: it ends its blur in from where it starts)
    const by = (clips ? e.spread ?? 0 : 0) + e.radius, box = el.rect, own = cornersOf(el.drawn?.radius ?? el.radius), in_ = (i: number): number => Math.max(0, (own[i] ?? 0) - by);
    const free = { x: box.x + by + e.offset.x, y: box.y + by + e.offset.y, w: box.w - 2 * by, h: box.h - 2 * by };
    return parts.some((p) => { const q = cutTo(p, { rect: box, corners: own }); return q !== null && q.rect.w > 0.5 && q.rect.h > 0.5 && beyond(free, [in_(0), in_(1), in_(2), in_(3)], q.rect, q.corners); });
  };
  /** The shadows `drawn` of a filled frame: written so that Figma draws the page's where it can, and what it still draws otherwise. */
  const shadow = (n: TreeNodeSpec, el: CapEl, at: string, drawn: CssShadow[], top: boolean): void => {
    const inner = drawn.some((e) => e.type === "inner_shadow"), outer = drawn.some((e) => e.type === "drop_shadow"), spread = drawn.some((e) => e.spread), b = n.strokes ? el.border : null;
    const solid = b !== null && parseCssColor(b.color)?.a === 1, edge = inner ? el.insetBorder : undefined, room = strokeRoom(b, edge);
    // a border hides the part of an inset shadow that is under it, when it is written as it is, all round
    const hides = edge !== undefined && b?.from === "border" && solid && !el.drawn && !el.approximated?.includes("border-colors") && b.widths.every((w, i) => near(w, edge[i] ?? 0, 0.02));
    // (a stroke inside the frame that is no border: the page has it over its inset shadows or under them, Figma over them when the frame clips)
    const line = inner && b !== null && b.from !== "border" && b.align === "inside", ring = outer && room.outside > 0;
    // (one centred on the edge, an outline drawn half inside: which of the two Figma has on top there is not measured, so it is said)
    const astride = inner && b !== null && b.from !== "border" && b.align === "center";
    if (!hides) room.inside = 0;
    if (!ring) room.outside = 0;
    const parts = partsIn(el), sticking = reaches(parts, el), held = el.clip || top;
    const wants = spread || hides || ring || (line && !el.overRing), clips = held || (wants && !reaches(parts, el, b?.align === "outside" || b?.align === "center" ? [] : b?.widths));
    n.effects = clips ? spreadBy(drawn, room) : drawn;
    if (wants && clips && !held) { n.clip = true; SPREAD_CLIP.add(n); }
    if (clips && room.inside + room.outside > 0) fits.push(at);
    if (spread && !clips) approx("shadow-spread", at);
    if (edge ? !(hides && clips && edge.every((w) => near(w, edge[0] ?? 0, 0.02))) : astride || (line && clips === (el.overRing === true))) approx("shadow-inset", at);
    if (ring && !(clips && solid && !el.overRing)) approx("shadow-ring", at);
    if (outer && !clips && sticking) approx("shadow-children", at);
    if (outer && el.seeThrough) approx(el.seeThrough === "yes" ? "shadow-picture" : "shadow-picture-unread", at);
    if (n.effects.some((e) => e.type === "inner_shadow" && covers(e, el, clips, parts))) approx("shadow-over", at);
  };
  /** The frame's own look: fills (its colour, then its images and gradients on top), strokes, radius, opacity, clip, effects.
   *  `top`: it is the root, which clips; of the whole document, where the page's box is not the element's. */
  const look = (n: TreeNodeSpec, el: CapEl, at: string, top: "document" | "element" | null): void => {
    const shot = (el.image && el.image.from === "screenshot") || (el.backgroundImage && el.backgroundImage.from === "screenshot");
    const under = el.moreBackgroundImages || [];
    const fills: TreeFill[] = [];
    const bg = hexOf(el.background);
    // a screenshot shows the element's own background and border: they are in the picture
    if (bg && !shot) fills.push({ type: "solid", color: bg });
    if (el.layers) for (const b of [...el.layers].reverse()) fills.push("type" in b ? b : imagePaint(b, at));
    else {
      for (const b of [...under].reverse()) fills.push(imagePaint(b, at));
      if (el.backgroundImage) fills.push(imagePaint(el.backgroundImage, at));
    }
    if (el.image) fills.push(imagePaint(el.image, at));
    if (fills.length) n.fills = fills;
    if (el.border && !shot) {
      const w = el.drawn?.width;
      const [t, r, b, l] = w === undefined ? el.border.widths : [w, w, w, w];
      const color = hexOf(el.drawn ? el.drawn.color : el.border.color);
      if (color && (t > 0 || r > 0 || b > 0 || l > 0)) {
        const s: TreeStrokes = { colors: [color], align: el.border.from === "border" ? "inside" : el.border.align };
        if (t === r && t === b && t === l) s.weight = r2(t);
        else s.weights = { top: r2(t), right: r2(r), bottom: r2(b), left: r2(l) };
        n.strokes = s;
      }
    }
    const rad = el.drawn?.radius ?? el.radius;
    if (typeof rad === "number" && rad > 0) n.radius = r2(Math.min(rad, el.rect.w / 2, el.rect.h / 2));
    else if (Array.isArray(rad) && rad.some((v) => v > 0)) {
      const cap = (v: number): number => r2(Math.min(v, el.rect.w / 2, el.rect.h / 2));
      n.radius = { tl: cap(rad[0]), tr: cap(rad[1]), br: cap(rad[2]), bl: cap(rad[3]) };
    }
    if (el.opacity < 1) n.opacity = r2(Math.max(0, el.opacity));
    if (el.clip) n.clip = true;
    const lost = [...(el.unwritten ?? [])];
    if (el.pictured) shots.push(at);
    if (el.effects?.length) {
      // (an inset shadow is in the picture of its element; under one the page loaded it does not show, where Figma draws it over it)
      const drawn = el.effects.filter((e) => e.type === "drop_shadow" || !(shot || el.media));
      if (drawn.length < el.effects.length && !shot) lost.push({ kind: "shadow", why: "under-picture" });
      if (drawn.length && (!fills.length || top === "document")) lost.push({ kind: "shadow", why: "no-fill" });
      else if (drawn.length) {
        shadow(n, el, at, drawn, top !== null);
      }
    }
    unwritten(lost, at);
    for (const d of el.dropped) drop(d, at);
    // (a picture of the element has its border as it is)
    for (const a of el.approximated ?? []) if (!shot || !/^border-/.test(a)) approx(a, at);
  };

  /** The auto-layout an element gets (null: none), its children in the order Figma lays them out, and any note. */
  const layoutOf = (el: CapEl, at: string, notes: Note[]): { layout: TreeLayout | null; dir: "row" | "column" | null; reverse: boolean; grid: boolean } => {
    const flex = /^(inline-)?flex$/.test(el.display);
    const grid = /^(inline-)?grid$/.test(el.display);
    const pad = el.padding.some((p) => p > 0) ? el.padding.map(r2) : null;
    const gapOf = (v: number | null): number => (v === null ? 0 : v);
    if (flex) {
      const column = /column/.test(el.flexDirection);
      const reverse = /reverse/.test(el.flexDirection);
      const l: TreeLayout = { display: "flex", flexDirection: column ? "column" : "row" };
      const main = gapOf(column ? el.rowGap : el.columnGap);
      if (main > 0) l.gap = r2(main);
      if (el.flexWrap === "wrap" || el.flexWrap === "wrap-reverse") {
        l.flexWrap = "wrap";
        if (el.flexWrap === "wrap-reverse") notes.push(["wrap-reverse", at]);
        const cross = gapOf(column ? el.columnGap : el.rowGap);
        if (cross > 0) { if (column) l.columnGap = r2(cross); else l.rowGap = r2(cross); }
      }
      if (pad) l.padding = pad;
      const j = el.justifyContent.replace(/^(un)?safe\s+/, "");
      const startish = j === "normal" || j === "flex-start" || j === "stretch" || j === "start" || j === "left";
      const endish = j === "flex-end" || j === "end" || j === "right";
      // a reversed flex packs flex-start at the far end; start/end follow the writing direction, not the flex one
      if (j === "center") l.justifyContent = "center";
      else if (j === "space-between" || j === "space-around" || j === "space-evenly") l.justifyContent = j;
      else if (reverse && (j === "normal" || j === "flex-start" || j === "stretch")) l.justifyContent = "flex-end";
      else if (endish && !(reverse && j === "flex-end")) l.justifyContent = "flex-end";
      else if (!startish && !endish) notes.push(["justify-content", at]);
      const ai = el.alignItems.replace(/^(un)?safe\s+/, "");
      if (ai === "center") l.alignItems = "center";
      else if (ai === "flex-end" || ai === "end" || ai === "self-end") l.alignItems = "flex-end";
      else if (/baseline/.test(ai)) { if (column) notes.push(["baseline", at]); else l.alignItems = "baseline"; }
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
        approx("grid", at);
        return { layout: null, dir: null, reverse: false, grid: true };
      }
      if (cols === 1) {
        const l: TreeLayout = { display: "flex", flexDirection: "column" };
        if (rowGap > 0) l.gap = r2(rowGap);
        if (pad) l.padding = pad;
        return { layout: l, dir: "column", reverse: false, grid: true };
      }
      const l: TreeLayout = { display: "flex", flexDirection: "row" };
      if (colGap > 0) l.gap = r2(colGap);
      if (rows > 1 || kids.length > cols) {
        l.flexWrap = "wrap";
        if (rowGap > 0) l.rowGap = r2(rowGap);
      }
      if (pad) l.padding = pad;
      return { layout: l, dir: "row", reverse: false, grid: true };
    }
    return { layout: null, dir: null, reverse: false, grid: false };
  };

  const overlap = (a: CapRect, b: CapRect): boolean => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
  /** The page paints it over the floats around it, whatever it is in: a positioned, faded or transformed element, an inline box. */
  const overFloats = (c: CapEl): boolean => c.lifted === true || /absolute|fixed|relative|sticky/.test(c.position) || /^inline/.test(c.display);
  /** The floats of `c`, itself or inside it, that show over the blocks after it too: where they are. */
  const floatRects = new Map<CapEl, CapRect[]>();
  const floatsOf = (c: CapEl | CapText): CapRect[] => {
    if (!isEl(c)) return c.letter ? [c.letter.rect] : [];
    let rects = floatRects.get(c);
    if (!rects) floatRects.set(c, rects = floatsIn(c));
    return rects;
  };
  const floatsIn = (c: CapEl): CapRect[] => {
    if (c.float) return [c.rect];
    if (c.instance) return c.sticking ?? [];
    const inside = c.children.flatMap(floatsOf);
    return c.clip ? inside.filter((r) => overlap(r, c.rect)).map((r) => { const x = Math.max(r.x, c.rect.x), y = Math.max(r.y, c.rect.y); return { x, y, w: Math.min(r.x + r.w, c.rect.x + c.rect.w) - x, h: Math.min(r.y + r.h, c.rect.y + c.rect.h) - y }; }) : inside;
  };
  /** `c`, or a block in it, paints something at `r` that a float there covers. */
  const under = (c: CapEl | CapText, r: CapRect): boolean => isEl(c) && !c.float && !overFloats(c) &&
    ((overlap(c.rect, r) && (c.background !== null || c.border !== null || c.image !== null || c.backgroundImage !== null || c.layers !== undefined || c.media !== null || c.instance !== undefined)) || c.children.some((k) => under(k, r)));
  /** List markers written over a float, out of their items. */
  const raised = new Set<CapText>();
  /** The texts in `c` the page draws over a float, and its list markers, which can be. */
  const overTexts = (c: CapEl | CapText): CapText[] => {
    if (!isEl(c)) return c.over ? [c] : [];
    if (c.float) return [];
    return [...(c.text?.over ? [c.text] : []), ...c.children.flatMap((k) => (!isEl(k) && k.marker ? [k] : overTexts(k)))];
  };
  /** `list` as Figma must paint it, in the order of the layers: the page paints a float over the backgrounds and borders of all
   *  the blocks around it, so what holds one follows every sibling that paints under it, and the rest keep their order. */
  const floatsOver = (list: Array<CapEl | CapText>, at: string): Array<CapEl | CapText> => {
    const holding = list.map(floatsOf), left = list.map((_, i) => i), out: number[] = [];
    if (!holding.some((r) => r.length)) return list;
    /** a text the page draws over the float at `r`, by itself or as an unpainted element: the float comes before it */
    const drawnOver = (c: CapEl | CapText, r: CapRect): boolean => { const t = isEl(c) ? c.text : c; return t !== null && t.over === true && overlap(t.rect, r) && !under(c, r); };
    /** `a` is painted before `b` */
    const before = (a: number, b: number): boolean => {
      const A = list[a], B = list[b], rects = holding[b] ?? [];
      if (!A || !B || a === b) return false;
      if ((holding[a] ?? []).some((r) => drawnOver(B, r))) return true;
      if (rects.some((r) => drawnOver(A, r))) return false;
      return rects.some((r) => under(A, r) || (a < b && (holding[a] ?? []).some((q) => overlap(q, r))));
    };
    while (left.length) {
      // (two that each hold a float over the other: Figma has no such order)
      const free = left.findIndex((b) => !left.some((a) => before(a, b)));
      if (free < 0) approx("float-order", at);
      out.push(...left.splice(Math.max(0, free), 1));
    }
    // what a block paints itself goes with its float, over the siblings it now follows
    for (const [k, i] of out.entries()) {
      const c = list[i];
      if (c && isEl(c) && !c.float && out.slice(0, k).some((o) => { const d = list[o]; return o > i && d && isEl(d) && !d.float && under(c, d.rect); })) approx("float-order", c.path);
    }
    // text the page draws over a float that now covers it: a list marker leaves its item for the place over the float, any other
    // stays in its paragraph, which cannot be both under and over the float
    const last: CapText[] = [];
    for (const [k, i] of out.entries()) {
      const rects = holding[i] ?? [];
      if (rects.length) for (const o of out.slice(0, k)) {
        const c = list[o];
        if (c) for (const t of overTexts(c)) if (rects.some((r) => overlap(t.rect, r))) { if (t.marker) { if (!raised.has(t)) { raised.add(t); last.push(t); } } else approx("float-order", isEl(c) ? c.path : at); }
      }
    }
    return [...out.flatMap((i) => list[i] ?? []), ...last];
  };

  /** The children as they are placed: a zero-size wrapper's own children in its place, the flow first (in flex order,
   *  reversed for a reversed flex), then the positioned ones by z-index. */
  const childList = (el: CapEl, flex: boolean, reverse: boolean, at: string, notes: Note[]): Array<CapEl | CapText> => {
    const flat: Array<CapEl | CapText> = [];
    const add = (c: CapEl | CapText, p: string): void => {
      if (isEl(c) && !(c.rect.w > 0.5 && c.rect.h > 0.5) && !c.text) {
        if (c.children.length) { if (flex) notes.push(["zero-size-wrapper", p]); for (const k of c.children) add(k, p); }
        return;
      }
      flat.push(c);
    };
    for (const c of el.children) if (isEl(c) || !raised.has(c)) add(c, isEl(c) ? c.path : at);
    // where a float is in the way, a faded or transformed element counts as the page paints it: over the flow
    const floated = !flex && !/(flex|grid)$/.test(el.display) && flat.some((c) => (isEl(c) && c.float === true) || floatsOf(c).length > 0);
    const positioned = (c: CapEl | CapText): boolean => (floated && isEl(c) && c.lifted === true) || (flex ? outOfFlow(c) : isEl(c) && /absolute|fixed|relative|sticky/.test(c.position));
    const flow = flat.filter((c) => !positioned(c)).map((c, i) => ({ c, i }));
    if (flex) flow.sort((a, b) => ((isEl(a.c) ? a.c.order : 0) - (isEl(b.c) ? b.c.order : 0)) || a.i - b.i);
    const ordered = flow.map((x) => x.c), inFlow = floated ? floatsOver(ordered, at) : ordered;
    if (reverse) inFlow.reverse();
    const out = flat.filter(positioned).map((c, i) => ({ c, i }));
    out.sort((a, b) => ((isEl(a.c) ? a.c.zIndex : 0) - (isEl(b.c) ? b.c.zIndex : 0)) || a.i - b.i);
    return [...inFlow, ...out.map((x) => x.c)];
  };

  type Align = "min" | "center" | "max" | "stretch";
  /** The alignSelf an auto-layout child of `parent` gets (undefined: the layout's alignItems). Shared by place() and the
   *  position check, so the check judges what is written. */
  const selfAlign = (src: CapEl, flex: NonNullable<Parent["flex"]>, cb: CapRect, isText: boolean): Align | undefined => {
    const row = flex.dir === "row";
    const self = src.alignSelf === "auto" || src.alignSelf === "normal" || src.alignSelf === "" ? flex.align : src.alignSelf;
    const map = (a: string): Align => (a === "center" ? "center" : /end$/.test(a) ? "max" : a === "stretch" || a === "normal" ? "stretch" : "min");
    const want = map(self), base = map(flex.align);
    if (want === "stretch") {
      const full = row ? near(src.rect.h, cb.h) : near(src.rect.w, cb.w);
      // a text stretched across a row only grows taller: its box already says how tall it is (one that is not full starts where the line does, too)
      return full && !(isText && row) ? "stretch" : base === "min" || base === "stretch" ? undefined : "min";
    }
    return want !== base && !(base === "stretch" && want === "min") ? want : undefined;
  };
  /** Where the lines (one, but for a wrapping layout) of an auto-layout that is written run across, by the element in them: from where, how far. */
  const across = new Map<CapEl, { at: number; size: number }>();
  /** Where a node sits in its parent: x/y (no auto-layout, or absolute), or its grow and cross-axis alignment. Gives what is written there: the node,
   *  or the frame round it that aligns it: Figma has one alignment for all children of an auto-layout, and ignores `alignSelf` but for "stretch" (measured
   *  live, on texts and frames), so that frame stretches across, holds nothing else, and the node in it keeps its size, or its share of the room. */
  const place = (n: TreeNodeSpec, src: CapEl | CapText, parent: Parent, isText: boolean): TreeNodeSpec => {
    const abs = outOfFlow(src);
    if (!parent.flex || abs) {
      if (parent.flex && abs) n.absolute = true;
      if (n.x === undefined) n.x = r2(src.rect.x - parent.el.rect.x);
      if (n.y === undefined) n.y = r2(src.rect.y - parent.el.rect.y);
      return n;
    }
    delete n.x; delete n.y;
    if (!isEl(src)) return n;
    // a hugging text that grew or stretched across would be given the parent's width again, and wrap in it
    const hugs = isText && (n.autoResize === "width_and_height" || n.widthMode === "hug" || wide.has(n));
    if (src.flexGrow > 0 && parent.flex.grow && !(hugs && parent.flex.dir === "row")) n.grow = 1;
    const a = selfAlign(src, parent.flex, contentBox(parent.el), isText);
    if (a === "stretch" && !hugs) n.alignSelf = a;
    if (!a || a === "stretch") return n;
    if (!given(true, "align " + src.path, 1)) { approx("align-self", src.path); return n; }
    const row = parent.flex.dir === "row", line = across.get(src) ?? (row ? { at: src.rect.y, size: src.rect.h } : { at: src.rect.x, size: src.rect.w }), box = n.box ?? { w: src.rect.w, h: src.rect.h };
    stats.frames++;
    const out: TreeNodeSpec = {
      name: ALIGNED, box: row ? { w: box.w, h: r2(Math.max(LEAST, line.size)) } : { w: r2(Math.max(LEAST, line.size)), h: box.h },
      layout: { display: "flex", flexDirection: parent.flex.dir, ...(a === "min" ? {} : { alignItems: a === "center" ? "center" as const : "flex-end" as const }) },
      ...(n.grow ? { grow: 1 as const } : row ? { widthMode: "hug" as const } : { heightMode: "hug" as const }), alignSelf: "stretch", children: [n],
    };
    ALIGNED_AT.set(out, row ? { y: r2(line.at - parent.el.rect.y) } : { x: r2(line.at - parent.el.rect.x) });
    return out;
  };
  /** The element a wrapper that only holds one child of its own box stands for (nodeOf writes that child in its place). */
  const collapsed = (outer: CapEl): CapEl => {
    let el = outer;
    for (;;) {
      const only = el.children.length === 1 ? el.children[0] : undefined;
      if (!only || !isEl(only) || hasLook(el) || padded(el) || el.text || el.media || !sameBox(only.rect, el.rect) || el.dropped.length || el.unwritten?.length || el.effects?.length) return el;
      el = only;
    }
  };
  /** A run's Range box is its glyphs; a Figma text's box is its line boxes, the glyphs centred in each line. */
  const lineBox = (c: CapText): CapRect => {
    if (c.space?.outer) return lineBox({ ...c, rect: { ...c.rect, ...c.space.outer }, space: {} });
    if (c.box) return { x: c.rect.x, y: c.box.y, w: c.rect.w, h: c.box.h };
    const lh = c.font.lineHeight;
    const lines = Math.max(1, c.lines);
    return lh !== null && lh > 0 ? { x: c.rect.x, y: c.rect.y - (lh * lines - c.rect.h) / 2, w: c.rect.w, h: lh * lines } : c.rect;
  };
  /** The most an inline element has at an end of the text's lines, px (it can be there): how far their letters can stand off where text-align puts them. */
  const endRoom = (t: CapText): number => (t.lines > 1 && t.space?.outer === undefined ? Math.max(0, t.space?.indent ?? 0, ...[t.space?.gaps, t.space?.joins, t.space?.indents].flatMap((l) => (l ?? []).map(([, by]) => by))) : 0);
  /** `r`, the box of a text the page wrapped, as wide as the page let its lines run: a box as wide as its widest line has no
   *  room to spare, and Figma, which can need a fraction more, breaks other lines. Every line stays where it is: the box grows
   *  on the side text-align leaves open, centred lines on both sides by the same. */
  const roomy = (t: CapText, r: CapRect): CapRect => {
    if (!t.room || t.cut !== undefined || (!t.room.float && (t.lines < 2 || t.unwrapped))) return r;
    const left = Math.max(0, r.x - t.room.x), right = Math.max(0, t.room.x + t.room.w - r.x - r.w), align = alignOf(t.font);
    // (the room at a line's ends is not in its letters' box)
    if (align !== "left" && Math.abs(align === "center" ? left - right : right) <= endRoom(t) + 0.5) return { ...r, x: t.room.x, w: t.room.w };
    if (align === "center") { const side = Math.min(left, right); return { ...r, x: r.x - side, w: r.w + 2 * side }; }
    return align === "right" ? { ...r, x: r.x - left, w: r.w + left } : { ...r, w: r.w + right };
  };
  /** A run's box: its lines', as wide as they could run. */
  const runBox = (c: CapText): CapRect => roomy(c, lineBox(c));
  /** The box of an element's own text: `box` (its element's, or its frame's content box), or the text's lines within it when
   *  the box is taller (or shorter) than they are and the page did not draw them from its top — a button and a table cell
   *  centre them, a grid places them. Several lines that do not start (or centre, or end) where text-align puts them in the
   *  box are an item placed in it, as wide as they are, or could be. Beside a float they have the width it leaves them: the
   *  element's box runs on under the float. */
  const linesBox = (t: CapText, box: CapRect): CapRect => {
    // a bigger inline child makes the text's box taller than its lines: that box is the lines then
    const lines = t.mixed && !t.box && t.font.lineHeight !== null && t.rect.h > t.font.lineHeight * Math.max(1, t.lines) ? t.rect : lineBox(t);
    const down = Math.abs(box.h - lines.h) > 1.5 && Math.abs(lines.y - box.y) > 1.5;
    const align = t.lines > 1 && t.cut === undefined ? alignOf(t.font) : null;
    const off = align === null ? 0 : align === "center" ? lines.x + lines.w / 2 - box.x - box.w / 2 : align === "right" ? lines.x + lines.w - box.x - box.w : lines.x - box.x;
    const floated = t.room?.float !== undefined && t.cut === undefined && (t.room.x > box.x + 0.5 || t.room.x + t.room.w < box.x + box.w - 0.5);
    const across = floated || (Math.abs(off) > 1.5 + (align === "left" ? 0 : endRoom(t)) && lines.w < box.w - 1.5);
    if (!down && !across) return box;
    const wide = across ? roomy(t, lines) : box;
    return { x: wide.x, y: down ? lines.y : box.y, w: across ? Math.max(Math.ceil(lines.w), wide.w) : box.w, h: down ? lines.h : box.h };
  };
  /** The box of an element that is written as a TEXT, not a frame: it shows its text only, from its own top (beside a float, in
   *  the width that leaves it; not in an auto-layout, where a TEXT has no place of its own). null: it is a frame. */
  const textBox = (el: CapEl, inFlex: boolean): CapRect | null => {
    if (el.text === null || hasLook(el) || padded(el) || el.media || el.arrow) return null;
    const lines = linesBox(el.text, el.rect);
    return lines === el.rect || (!inFlex && el.text.room?.float && lines.y === el.rect.y && lines.h === el.rect.h) ? lines : el.display === "inline" ? el.rect : null;
  };
  /** …of an auto-layout's child. */
  const asText = (el: CapEl): boolean => textBox(el, true) !== null;

  /** The box an auto-layout lays its children in: inside its padding, and its border when `strokesIn`. */
  const innerOf = (el: CapEl, l: TreeLayout, strokesIn: boolean): CapRect => {
    const [pt = 0, pr = 0, pb = 0, pl = 0] = l.padding || [];
    const b = strokesIn && el.border ? el.border.widths : [0, 0, 0, 0];
    const bt = b[0] || 0, br = b[1] || 0, bb = b[2] || 0, bl = b[3] || 0;
    return { x: el.rect.x + bl + pl, y: el.rect.y + bt + pt, w: el.rect.w - bl - br - pl - pr, h: el.rect.h - bt - bb - pt - pb };
  };
  /**
   * Whether `grow: 1` on the growing children reproduces their measured sizes. Figma splits the free space equally
   * between every filling child; CSS by flex-grow and flex-basis. So: one line, the free space used up, and every
   * grower the same size (or one grower). Else (`flex: 1` beside `flex: 2`, a wrapped line) they keep their measured
   * sizes, fixed.
   */
  const growFits = (el: CapEl, l: TreeLayout, flow: Array<CapEl | CapText>, row: boolean, strokesIn: boolean): boolean => {
    const growers = flow.filter((c): c is CapEl => isEl(c) && c.flexGrow > 0);
    if (!growers.length) return true;
    if (l.flexWrap === "wrap") return false;
    const size = (c: CapEl | CapText): number => { const r = isEl(c) ? c.rect : runBox(c); return row ? r.w : r.h; };
    const inner = innerOf(el, l, strokesIn);
    const used = flow.reduce((a, c) => a + size(c), 0) + (l.gap || 0) * (flow.length - 1);
    const sizes = growers.map(size);
    return near(used, row ? inner.w : inner.h) && Math.max(...sizes) - Math.min(...sizes) <= 1;
  };

  /**
   * Whether auto-layout `l` on `el` puts its flow children (`flow`, in Figma's order) where the page has them, to the px:
   * along the main axis from the inner start (padding, the border when `strokesIn`) by the sizes before, the gap and
   * justify, each wrapped line broken where Figma breaks it; across, by the child's alignment within its line (the
   * frame's inner size, or a wrapped line's tallest child, lines stacked by the cross gap). Checking positions rather
   * than reading margins catches every cause: a margin, margin: auto, a relative offset, an order, a taller grid track.
   */
  const reproduces = (el: CapEl, l: TreeLayout, flow: Array<CapEl | CapText>, flex: NonNullable<Parent["flex"]>, strokesIn: boolean): boolean => {
    const row = flex.dir === "row";
    const inner = innerOf(el, l, strokesIn);
    const cb = contentBox(el);
    const layoutAlign: Align | "baseline" = l.alignItems === "center" ? "center" : l.alignItems === "flex-end" ? "max" : l.alignItems === "baseline" ? "baseline" : "min";
    const items = flow.map((c) => {
      const rect = isEl(c) ? c.rect : runBox(c);
      const align = isEl(c) ? selfAlign(c, flex, cb, asText(collapsed(c))) ?? layoutAlign : layoutAlign;
      return { main: row ? rect.x : rect.y, size: row ? rect.w : rect.h, cross: row ? rect.y : rect.x, csize: row ? rect.h : rect.w, align, el: isEl(c) ? c : null };
    });
    const start = row ? inner.x : inner.y, avail = row ? inner.w : inner.h;
    const cStart = row ? inner.y : inner.x, cAvail = row ? inner.h : inner.w;
    const gap = l.gap || 0, crossGap = (row ? l.rowGap : l.columnGap) || 0;
    const wrap = l.flexWrap === "wrap";
    // Figma's lines: a child that does not fit after the ones before (with the gap) starts the next
    const lines: Array<typeof items> = [];
    let cursor = 0;
    for (const it of items) {
      const line = lines[lines.length - 1];
      if (!line || (wrap && cursor + gap + it.size > avail + 0.5)) { lines.push([it]); cursor = it.size; } else { line.push(it); cursor += gap + it.size; }
    }
    let lineStart = cStart;
    for (const line of lines) {
      const n = line.length, sum = line.reduce((a, it) => a + it.size, 0);
      const free = avail - sum - gap * (n - 1);
      const j = l.justifyContent;
      // space-* spread the free space with no gap of their own, as Figma does (a CSS gap with them differs: not reproduced)
      let at = start, step = gap;
      if (j === "flex-end") at += free;
      else if (j === "center") at += free / 2;
      else if (j === "space-between") step = n > 1 ? (avail - sum) / (n - 1) : 0;
      else if (j === "space-around") { step = (avail - sum) / n; at += step / 2; }
      else if (j === "space-evenly") { step = (avail - sum) / (n + 1); at += step; }
      const lineSize = wrap ? Math.max(...line.map((it) => it.csize)) : cAvail;
      for (const it of line) {
        if (!near(it.main, at)) return false;
        at += it.size + step;
        // baseline: only where it is the line's start too (a margin above an item would pass unseen otherwise)
        const want = it.align === "center" ? lineStart + (lineSize - it.csize) / 2 : it.align === "max" ? lineStart + lineSize - it.csize : lineStart;
        if (!near(it.cross, want)) return false;
        if (it.el) across.set(it.el, { at: lineStart, size: lineSize });
      }
      lineStart += lineSize + crossGap;
    }
    return true;
  };
  /** More than one line: some child starts across from where another ends. */
  const manyLines = (flow: Array<CapEl | CapText>, row: boolean): boolean => {
    const rs = flow.map((c) => (isEl(c) ? c.rect : runBox(c)));
    if (rs.length < 2) return false;
    const starts = rs.map((r) => (row ? r.y : r.x)), ends = rs.map((r) => (row ? r.y + r.h : r.x + r.w));
    return Math.max(...starts) >= Math.min(...ends) - 0.5;
  };

  /** What a text of one line has beside its letters, px. */
  const beside = (t: CapText): number => { const [l, r] = endsOf(t, true); return l + r + (t.lines <= 1 && alignOf(t.font) === "left" ? t.space?.indent ?? 0 : 0); };
  /** Whether a text in the row `flow` that is a little wider in Figma moves something: a line of a wrapping row it fills, a grid's
   *  columns, or lines that fill an item that grows (which gets that much less). */
  const crowded = (el: CapEl, l: TreeLayout, flow: Array<CapEl | CapText>, grid: boolean, grows: boolean): boolean => {
    if (flow.length < 2) return false;
    if (grid) return true;
    if (l.flexWrap === "wrap") {
      const avail = contentBox(el).w, gap = l.gap ?? 0;
      let used = 0, texts = 0, n = 0, more = 0;
      for (const c of flow) {
        const w = isEl(c) ? c.rect.w : runBox(c).w;
        if (n && used + gap + w > avail + 0.5) used = texts = n = more = 0;
        used += (n++ ? gap : 0) + w;
        const own = isEl(c) ? (asText(collapsed(c)) ? collapsed(c).text : null) : c;
        // (a text that hugs is a whole number of px wide in Figma, rounded up)
        if (own && w <= own.rect.w + beside(own) + 1) { texts++; more += Math.max(1, extra(w)); }
        if (n > 1 && texts && used + more > avail) return true;
      }
      return false;
    }
    // (the items that grow share what is left: less, as each text that hugs beside them is a whole number of px wide)
    const less = flow.reduce((a, c) => { const own = isEl(c) ? (c.flexGrow > 0 ? null : asText(collapsed(c)) ? collapsed(c).text : null) : c, w = own ? own.rect.w + beside(own) : 0; return own && (isEl(c) ? c.rect.w : w) <= w + 1 ? a + Math.ceil(w + extra(w)) - w : a; }, 0);
    const full = (c: CapEl): boolean => !c.instance && ((c.text !== null && fills(c.text, linesBox(c.text, contentBox(c)).w - less)) || c.children.some((k) => (isEl(k) ? full(k) : fills(k, runBox(k).w - less))));
    return grows && flow.some((c) => isEl(c) && c.flexGrow > 0 && full(c));
  };

  /** The items of the wrapping row `n` made no wider, with its gaps, than the room written for them: each width is rounded to 0.01 px by itself, and a full line that is
   *  that much too wide sends its last item to the next. (0.01 px is left over where they are not whole: Figma adds them up in fewer digits.) */
  const fitRow = (n: TreeNodeSpec, kids: TreeNodeSpec[]): void => {
    const l = n.layout, k = n.strokesInLayout ? n.strokes : undefined, [, pr = 0, , pl = 0] = l?.padding ?? [];
    if (l?.flexWrap !== "wrap" || !n.box) return;
    const cents = (v: number): number => Math.round(v * 100), side = k?.weight ?? 0, room = cents(n.box.w) - cents(pr) - cents(pl) - cents(k?.weights?.right ?? side) - cents(k?.weights?.left ?? side), gap = cents(l.gap ?? 0);
    let line: Array<{ w: number; k: TreeNodeSpec }> = [], used = 0;
    const close = (): void => {
      const over = used - room + (line.some((i) => i.w % 100 !== 0) ? 1 : 0), widest = line.filter((i) => i.k.autoResize !== "width_and_height" && i.k.widthMode === undefined).sort((a, b) => Number(b.w % 100 !== 0) - Number(a.w % 100 !== 0) || b.w - a.w)[0];
      // (more than its widths' rounding is no rounding: the page has it so)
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

  /** The node for `outer` in `parent` (null: nothing to show); the root (`parent` null) is always a frame, in no flow. */
  const nodeOf = (outer: CapEl, parent: Parent | null): TreeNodeSpec | null => {
    // a wrapper that only holds one child of its own box is that child
    const el = parent ? collapsed(outer) : outer;
    const at = el.path;
    const pf = parent ? parent.flex : null;
    const inFlex = pf !== null && !/absolute|fixed/.test(outer.position);
    const grows = inFlex && pf !== null && outer.flexGrow > 0 && pf.grow === true && pf.dir === "row";
    const stretched = inFlex && parent !== null && pf !== null && pf.dir === "column" && near(outer.rect.w, contentBox(parent.el).w) && (outer.alignSelf === "stretch" || ((outer.alignSelf === "auto" || outer.alignSelf === "normal") && (pf.align === "normal" || pf.align === "stretch")));
    // an element the component map names: an instance of the file's component, at the element's place and size
    if (el.instance) {
      stats.instances++;
      const n: TreeNodeSpec = { component: el.instance.component, name: el.instance.name, box: { w: r2(Math.max(0.01, el.rect.w)), h: r2(Math.max(0.01, el.rect.h)) } };
      if (Object.keys(el.instance.props).length) n.props = { ...el.instance.props };
      if (el.opacity < 1) n.opacity = r2(Math.max(0, el.opacity));
      unwritten(el.unwritten ?? [], at);
      pagePaths.set(n, at);
      if (parent) return place(n, outer, parent, false);
      // the --root element is one: the keyed screen frame (named and filled below) holds its instance, at its corner
      texts.set(n, { path: at });
      n.x = 0;
      n.y = 0;
      stats.frames++;
      return { name: el.name, box: { w: r2(Math.max(0.01, el.rect.w)), h: r2(Math.max(0.01, el.rect.h)) }, children: [n] };
    }
    // text only, and nothing a frame must keep: the element is its TEXT
    const alone = parent ? textBox(el, inFlex) : null;
    if (parent && alone && el.text) {
      // a flex item wider than its text keeps its width: the flow after it depends on it
      const wider = inFlex && el.rect.w > el.text.rect.w + beside(el.text) + 1;
      const t = textNode(el.text, alone, inFlex ? null : parent.el.rect, inFlex, grows || stretched || wider, at);
      const held = inFlex && pf?.held === true && t.autoResize === "width_and_height", ends: [number, number] = inFlex && !held ? endsGiven(el.text, t.autoResize === "width_and_height", pf?.dir === "row", at) : [0, 0];
      // (out of a flow, words with a box behind them are in their element's frame, as painted ones are)
      const from = { x: parent.el.rect.x + (t.x ?? 0), y: parent.el.rect.y + (t.y ?? 0) }, full = inFlex || (t.autoResize !== "width_and_height" && near(t.box?.w ?? 0, el.rect.w, extra(el.rect.w) + 0.1));
      const behind = behindOf(el.text, inFlex || !full ? el.rect : from, at);
      const n = held || (pf?.dir === "row" && wide.has(t)) ? heldIn(t, el.name, el.rect, held ? el.text.rect.x - el.rect.x : 0, 0, behind) : !(ends[0] + ends[1]) && !behind.length ? t
        : full ? framed(t, el.name, inFlex ? el.rect : { w: t.box?.w ?? el.rect.w, h: el.rect.h }, ends, behind) : heldIn(t, el.name, el.rect, from.x - el.rect.x, from.y - el.rect.y, behind);
      if (n !== t && el.text.of) texts.set((n.children ?? []).find((c) => c.text !== undefined) ?? n, el.text.of);
      pagePaths.set(n, at);
      if (el.opacity < 1) n.opacity = r2(el.opacity);
      unwritten([...(el.unwritten ?? []), ...(el.effects?.length ? [{ kind: "shadow" as const, why: "no-fill" as const }] : [])], at);
      for (const d of el.dropped) drop(d, at);
      // (an item higher than its words, stretched beside a higher one say, keeps the height the page gives it)
      const lh = Math.max(el.text.font.lineHeight ?? 0, ...(el.text.runs ?? []).map((q) => q.font?.lineHeight ?? 0)), tall = n.heightMode === "hug" && el.rect.h > (lh > 0 ? lh * Math.max(1, el.text.lines) : lineBox(el.text).h) + 1;
      if (tall) delete n.heightMode;
      return place(n, outer, parent, !held && !(tall && n.widthMode === undefined));
    }
    const n: TreeNodeSpec = { name: el.name, box: { w: r2(Math.max(0.01, el.rect.w)), h: r2(Math.max(0.01, el.rect.h)) } };
    stats.frames++;
    pagePaths.set(n, at);
    look(n, el, at, parent ? null : doc.document ? "document" : "element");
    if (el.media && !el.image) drop("image", at);
    // (a control's words with more room than its content box are placed by hand: an auto-layout would start them at its padding)
    // the whole document is placed as it lies (its <body>'s own layout is not the page's box)
    const none: ReturnType<typeof layoutOf> = { layout: null, dir: null, reverse: false, grid: false };
    const notes: Note[] = [];
    const cb0 = contentBox(el), at0 = el.text?.control ? wordsBox(el, el.text) : null;
    const words = at0 && el.text ? { box: at0.box, t: at0.align ? { ...el.text, font: { ...el.text.font, textAlign: at0.align } } : el.text } : null;
    if (at0?.over) approx("control-overflow", at);
    let lay: ReturnType<typeof layoutOf> = el.media || (!parent && doc.document) || (words && (spareOf(words.t, words.box) > 0 || !(near(words.box.x, cb0.x, 0.05) && near(words.box.y, cb0.y, 0.05) && near(words.box.w, cb0.w, 0.05)))) ? none : layoutOf(el, at, notes);
    const strokesIn = lay.layout !== null && el.border !== null && el.border.from === "border" && el.border.widths.some((w) => w > 0) && !((el.image && el.image.from === "screenshot") || (el.backgroundImage && el.backgroundImage.from === "screenshot"));
    let self: Parent = { el, flex: lay.dir ? { dir: lay.dir, align: lay.grid ? "flex-start" : el.alignItems.replace(/^(un)?safe\s+/, ""), wrap: lay.layout?.flexWrap === "wrap" } : null };
    let list = el.text || el.media ? [] : childList(el, self.flex !== null, lay.reverse, at, notes);
    if (lay.layout && self.flex && !el.text && !el.media) {
      // the auto-layout is written only when it puts the children where the page has them; else they keep their x/y
      const flow = list.filter((c) => !outOfFlow(c));
      // (children that all align themselves alike: that is the layout's)
      const flex = self.flex, own = flow.map((c) => (isEl(c) ? selfAlign(c, flex, contentBox(el), asText(collapsed(c))) : undefined)), one = own[0];
      if (one !== undefined && one !== "stretch" && own.every((a) => a === one)) {
        delete lay.layout.alignItems;
        if (one !== "min") lay.layout.alignItems = one === "center" ? "center" : "flex-end";
        self.flex = { ...flex, align: one === "min" ? "flex-start" : one === "center" ? "center" : "flex-end" };
      }
      const why = lay.reverse && lay.layout.flexWrap === "wrap" && manyLines(flow, self.flex.dir === "row") ? "reverse-wrap"
        : !reproduces(el, lay.layout, flow, self.flex, strokesIn) ? (lay.grid ? "grid" : "flex") : null;
      if (why) {
        approx(why, at);
        lay = none;
        self = { el, flex: null };
        notes.length = 0;
        list = childList(el, false, false, at, notes);
      } else if (self.flex) {
        // kept: grow only where Figma's equal split gives the page's sizes
        self.flex.grow = growFits(el, lay.layout, flow, self.flex.dir === "row", strokesIn);
        if (!self.flex.grow) approx("flex-grow", at);
        if (self.flex.dir === "row" && crowded(el, lay.layout, flow, lay.grid, self.flex.grow)) {
          self.flex.held = given(true, "row " + at, flow.filter((c) => !isEl(c) || asText(collapsed(c))).length);
          if (!self.flex.held) approx("tight-text", at);
        }
      }
    }
    // a text by itself in an auto-layout: the same check, on the one item its lines are
    const row = lay.dir === "row" && !lay.grid;
    if (el.text && lay.layout && self.flex && !el.text.control) {
      const cb = contentBox(el), lb = linesBox(el.text, cb);
      const wide = el.text.lines > 1 || el.text.cut !== undefined || (!row && aligned(el.text.font));
      const item: CapText = { ...el.text, rect: { x: wide ? lb.x : el.text.rect.x, y: lb.y, w: wide ? lb.w : el.text.rect.w, h: Math.min(lb.h, runBox(el.text).h) }, font: { ...el.text.font, lineHeight: null } };
      if (!reproduces(el, lay.layout, [item], self.flex, strokesIn)) {
        approx(lay.grid ? "grid" : "flex", at);
        lay = none;
        self = { el, flex: null };
        notes.length = 0;
      }
    }
    for (const [kind, p] of notes) approx(kind, p);
    if (lay.layout) {
      n.layout = lay.layout;
      if (strokesIn && el.drawn?.width !== undefined && el.border) {
        // drawn thinner than it is laid out: the padding takes up the rest, so its content stays where the page has it
        const p = lay.layout.padding || [], w = el.drawn.width;
        const [t, r, b, l] = el.border.widths;
        const rest = (i: number, side: number): number => r2(Math.max(0, (p[i] || 0) + side - w));
        n.layout = { ...lay.layout, padding: [rest(0, t), rest(1, r), rest(2, b), rest(3, l)] };
        if (w > 0) n.strokesInLayout = true;
      } else if (strokesIn) n.strokesInLayout = true;
    }
    const kids: TreeNodeSpec[] = [];
    if (el.text) {
      // a painted or padded text: its frame, the TEXT inside its content box
      const cb = contentBox(el);
      const t = textNode(words ? words.t : el.text, words ? words.box : linesBox(el.text, cb), self.flex ? null : el.rect, self.flex !== null, false, at, row);
      const ends: [number, number] = self.flex ? endsGiven(el.text, t.autoResize === "width_and_height", false, at) : [0, 0], behind = behindOf(el.text, el.rect, at), room = ends[0] + ends[1] ? framed(t, WORDS, linesBox(el.text, cb), ends, []) : t;
      if (el.text.of) texts.set((room.children ?? []).find((c) => c.text !== undefined) ?? room, el.text.of);
      kids.push(...(self.flex ? aside(behind) : behind), room);
    } else if (!el.media) {
      for (const c of list) {
        if (isEl(c)) {
          const k = nodeOf(c, self);
          if (k) kids.push(k);
        } else {
          const box = runBox(c), on = c.letter && (c.letter.background !== null || c.letter.border !== null) ? c.letter : null;
          const t = { ...c, rect: lineBox(c) }, k = textNode(t, box, on ? on.rect : self.flex ? null : el.rect, self.flex !== null && !on, false, at);
          if (c.of) texts.set(k, c.of);
          if (on) {
            // the letter's own background and border: a frame around it
            const fill = hexOf(on.background), line = hexOf(on.border?.color ?? null), [top, right, bottom, left] = on.border?.widths ?? [0, 0, 0, 0];
            stats.frames++;
            const boxed: TreeNodeSpec = {
              name: "first-letter", box: { w: r2(on.rect.w), h: r2(on.rect.h) }, x: r2(on.rect.x - el.rect.x), y: r2(on.rect.y - el.rect.y), ...(fill ? { fills: [{ type: "solid" as const, color: fill }] } : {}),
              ...(line ? { strokes: { colors: [line], align: "inside" as const, weights: { top: r2(top), right: r2(right), bottom: r2(bottom), left: r2(left) } } } : {}), ...(on.radius > 0 ? { radius: r2(Math.min(on.radius, on.rect.w / 2, on.rect.h / 2)) } : {}), children: [k],
            };
            if (c.of) texts.set(boxed, c.of);
            kids.push(boxed);
            continue;
          }
          const inFlow = self.flex !== null && !c.marker, held = inFlow && self.flex?.held === true && k.autoResize === "width_and_height", ends: [number, number] = inFlow && !held ? endsGiven(t, k.autoResize === "width_and_height", self.flex?.dir === "row", at) : [0, 0], behind = behindOf(c, el.rect, at);
          const item = held ? heldIn(k, WORDS, box, t.rect.x - box.x, 0, []) : ends[0] + ends[1] ? framed(k, WORDS, box, ends, []) : k;
          if (item !== k && c.of) { texts.delete(k); texts.set((item.children ?? []).find((x) => x.text !== undefined) ?? item, c.of); }
          place(item, { ...c, rect: box }, self, true);
          kids.push(...(self.flex ? aside(behind) : behind), item);
        }
      }
      if (lay.dir === "row") fitRow(n, kids);
    }
    if (el.arrow) {
      const { rect, image } = el.arrow;
      stats.frames++;
      kids.push({ name: el.tag === "textarea" ? HANDLE : ARROW, box: { w: r2(rect.w), h: r2(rect.h) }, x: r2(rect.x - el.rect.x), y: r2(rect.y - el.rect.y), ...(self.flex ? { absolute: true as const } : {}), fills: [imagePaint(image, at)] });
    }
    if (kids.length) n.children = kids;
    // an empty, unpainted leaf shows nothing; in an auto-layout parent it still takes its space
    if (parent && !kids.length && !n.fills && !n.strokes && !inFlex) { stats.frames--; return null; }
    return parent ? place(n, outer, parent, false) : n;
  };

  const root = nodeOf(doc.root, null) || { box: { w: 1, h: 1 } };
  root.name = doc.name + " @" + doc.width;
  root.key = "capture:" + doc.name + "@" + doc.width;
  root.box = { w: r2(Math.max(1, doc.root.rect.w)), h: r2(Math.max(1, doc.root.rect.h)) };
  // the page's background under the root when the root paints none of its own
  const first = root.fills && root.fills[0];
  if (!first || first.type !== "solid") root.fills = [{ type: "solid", color: hexOf(doc.background) || "#ffffff" }, ...(root.fills || [])];
  root.clip = true;
  stats.depth = depthOf(root);
  stats.nodes = countNodes(root);
  if (stats.nodes > MAX_TREE_NODES) return { ok: false, error: `the capture at ${doc.width} px is ${stats.nodes} nodes, more than the ${MAX_TREE_NODES} one spec may hold`, stats };
  if (stats.depth > MAX_TREE_DEPTH) return { ok: false, error: `the capture at ${doc.width} px nests ${stats.depth} levels deep, more than the ${MAX_TREE_DEPTH} one spec may`, stats };
  // one element, one node: the root's instance (the --root element is one) is the root's element too, so the root keeps it
  const paths: Array<string | null> = [], textOf: Array<TextOf | null> = [];
  const seen = new Set<string>();
  const pre = (n: TreeNodeSpec, p: string | undefined): void => {
    paths.push(p !== undefined && !seen.has(p) ? p : null);
    textOf.push(texts.get(n) ?? null);
    if (p !== undefined) seen.add(p);
    for (const c of n.children || []) pre(c, pagePaths.get(c));
  };
  pre(root, doc.root.path);
  return { ok: true, spec: root, stats, candidates: candidatesOf(root, doc.name, (n) => pagePaths.get(n)), paths, textOf, why, shots, fits };
}

// ---------------------------------------------------------------- candidate components
// A part of the page repeated with no component to stand for it (a card, a list row): each is a candidate component. A
// subtree's structure is its signature — the kind of each node, a frame's auto-layout (direction, wrap), which paints,
// strokes, radius and clipping it has (not their values), a text's font (family, style, size: its role), an instance's
// component, and its children's signatures in order; text content, image hashes, sizes and places are not in it. A
// signature of two or more nodes found twice or more, outside any instance, is a candidate, unless every occurrence lies
// inside occurrences of a bigger candidate (only the largest repeated part is offered).

/** A candidate component: how often it repeats, its size, where (up to SAMPLES page paths), and a component spec made from
 *  its first occurrence — a COMPONENT root with a TEXT property for each text that differs between the occurrences. */
export interface Candidate {
  name: string;
  /** the file name of its spec (letters, digits, -) */
  slug: string;
  count: number;
  nodes: number;
  paths: string[];
  spec: TreeNodeSpec;
}
/** The most candidates a capture offers. */
export const MAX_CANDIDATES = 20;

/** The frames that hold the room beside a text's one line as their padding, which their element has not itself: [left, right], px. */
const ENDS = new WeakMap<TreeNodeSpec, [number, number]>();
/** the frames that clip only for their shadow's spread to show */
const SPREAD_CLIP = new WeakSet<TreeNodeSpec>();
/** The frames that only align what is in them: where across they start in the element they are in, px. */
const ALIGNED_AT = new WeakMap<TreeNodeSpec, { x?: number; y?: number }>();
export const alignedAt = (n: TreeNodeSpec): { x?: number; y?: number } | undefined => ALIGNED_AT.get(n);
export const endsWritten = (n: TreeNodeSpec): [number, number] | undefined => ENDS.get(n);
/** The boxes drawn behind words: they go with a text's words, and are no part of a structure. */
const BEHIND = new WeakSet<TreeNodeSpec>();
const shownIn = (n: TreeNodeSpec): TreeNodeSpec[] => (n.children || []).filter((c) => !BEHIND.has(c));

function signatureOf(n: TreeNodeSpec, memo: Map<TreeNodeSpec, string>): string {
  const known = memo.get(n);
  if (known !== undefined) return known;
  let sig: string;
  if (n.component !== undefined) sig = "I(" + n.component + ")";
  else if (n.text !== undefined) {
    const f = n.font || {};
    sig = "T(" + [f.family || "", f.weight || "", f.size !== undefined ? String(f.size) : ""].join("|") + ")";
  } else {
    const l = n.layout;
    const lay = l && l.display === "flex" ? (l.flexDirection === "column" ? "col" : "row") + (l.flexWrap ? "+wrap" : "") : "none";
    const paints = (n.fills || []).map((p) => p.type).join(",");
    const look = [lay, paints, n.strokes ? "s" : "", n.radius !== undefined ? "r" : "", n.clip && !SPREAD_CLIP.has(n) ? "c" : "", n.effects ? "e" : ""].join(";");
    sig = "F(" + look + ")[" + shownIn(n).map((c) => signatureOf(c, memo)).join(",") + "]";
  }
  memo.set(n, sig);
  return sig;
}

/** The candidate components of a captured spec (its root excluded), in a fixed order: most nodes covered first. */
export function candidatesOf(root: TreeNodeSpec, page: string, pathOf: (n: TreeNodeSpec) => string | undefined): Candidate[] {
  const memo = new Map<TreeNodeSpec, string>();
  const parentOf = new Map<TreeNodeSpec, TreeNodeSpec>();
  const order: TreeNodeSpec[] = [];
  const bySig = new Map<string, TreeNodeSpec[]>();
  const visit = (n: TreeNodeSpec): void => {
    order.push(n);
    for (const c of n.children || []) { parentOf.set(c, n); visit(c); }
  };
  visit(root);
  for (const n of order) {
    if (n === root || n.component !== undefined || n.text !== undefined || !(n.children || []).length) continue;
    const sig = signatureOf(n, memo);
    const list = bySig.get(sig) || [];
    list.push(n);
    bySig.set(sig, list);
  }
  const repeated = [...bySig.values()].filter((l) => l.length >= 2).map((l) => ({ occ: l, nodes: countNodes(l[0] || {}) })).filter((c) => c.nodes >= 2);
  // the biggest first (then the first on the page), so a smaller one inside them is seen to be inside
  repeated.sort((a, b) => b.nodes - a.nodes || order.indexOf(a.occ[0] || {}) - order.indexOf(b.occ[0] || {}));
  const kept: typeof repeated = [];
  const inside = (n: TreeNodeSpec, of: ReadonlySet<TreeNodeSpec>): boolean => { for (let p = parentOf.get(n); p; p = parentOf.get(p)) if (of.has(p)) return true; return false; };
  for (const c of repeated) {
    const bigger = new Set<TreeNodeSpec>(kept.flatMap((k) => k.occ));
    if (c.occ.every((n) => inside(n, bigger))) continue;
    kept.push(c);
  }
  kept.sort((a, b) => b.nodes * b.occ.length - a.nodes * a.occ.length || order.indexOf(a.occ[0] || {}) - order.indexOf(b.occ[0] || {}));
  return kept.slice(0, MAX_CANDIDATES).map((c, i) => {
    const first = c.occ[0] || {};
    const label = (first.name || "frame").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "frame";
    const name = page + " " + (first.name || "frame") + " " + (i + 1);
    const paths = c.occ.map(pathOf).filter((p): p is string => p !== undefined).slice(0, SAMPLES);
    return { name, slug: (i + 1) + "-" + label, count: c.occ.length, nodes: c.nodes, paths, spec: componentSpecOf(c.occ, name) };
  });
}

/** A COMPONENT spec from the first of `occ` (structurally the same subtrees): out of any flow (no place fields), and a
 *  TEXT property for each text whose content differs between them (its default the first's; the layer wired to it). */
function componentSpecOf(occ: readonly TreeNodeSpec[], name: string): TreeNodeSpec {
  const first = occ[0] || {};
  const spec = JSON.parse(JSON.stringify(first)) as TreeNodeSpec;
  for (const k of ["x", "y", "absolute", "grow", "alignSelf", "key", "handle"] as const) delete spec[k];
  if (spec.widthMode === "fill") delete spec.widthMode;
  if (spec.heightMode === "fill") delete spec.heightMode;
  spec.type = "COMPONENT";
  spec.name = name;
  const props: Record<string, { type: "TEXT"; default: string }> = {};
  let n = 0;
  // the same place in every occurrence: each is the same shape (one signature)
  const walk = (copy: TreeNodeSpec, all: readonly TreeNodeSpec[]): void => {
    if (copy.text !== undefined) {
      if (all.some((o) => o.text !== copy.text)) {
        const prop = "Text " + ++n;
        props[prop] = { type: "TEXT", default: copy.text };
        copy.name = prop;
        copy.propRefs = { characters: prop };
        // a text that shows a property's value is in one style (Figma has no other)
        delete copy.runs;
      }
      return;
    }
    const own = all[0]?.children || [], kids = (copy.children || []).filter((_, i) => { const o = own[i]; return !o || !BEHIND.has(o); });
    kids.forEach((c, i) => walk(c, all.map((o) => shownIn(o)[i] || {})));
    // (…and the boxes behind its words are where the first one's words were)
    if (kids.some((c) => c.propRefs?.characters !== undefined)) copy.children = kids;
  };
  walk(spec, occ);
  if (n) spec.props = props;
  return spec;
}

/** How deep a spec nests below its root. */
export function depthOf(n: TreeNodeSpec): number {
  return (n.children || []).reduce((d, c) => Math.max(d, 1 + depthOf(c)), 0);
}
/** The nodes of a spec, its root included. */
export function countNodes(n: TreeNodeSpec): number {
  return 1 + (n.children || []).reduce((s, c) => s + countNodes(c), 0);
}

/** The tree spec's own check of a captured spec (bridge/src/tree-check.ts), its image paints given the id their file has
 *  (`image`, what the MCP server sets once it has read the file): every problem, empty when it is valid. A problem is a
 *  bug in the conversion, never the page's. */
export function checkCaptured(spec: TreeNodeSpec, idOf: (file: string) => string | null): string[] {
  const filled = mapImagePaints(spec, "tree", (p) => {
    const id = typeof p.file === "string" ? idOf(p.file) : null;
    return id ? { ...p, image: id } : null;
  });
  return checkTree(filled).problems;
}

// verify-compare.ts — verify-screen --compare: compare() diffs a probe's measurements against the expectation, field by
// field with an explicit tolerance per field, grades the designed interactions on their evidence, applies the plan's
// waivers/descopes/anchors, and computes the verdict and the report (schema @2) — never asserted, always computed. Also
// the report's informational blocks copied from the measured file (visual diff, behaviour/a11y). No browser and no
// file writes; the CLI (reading the inputs, writing the report) is verify-screen.ts.
import { formatHex, parseHex } from "./color.ts";
import fs from "node:fs";
import { sha256Hex } from "../bridge/src/hash.ts";
import {
  isBuildIdentity, isMeasuredBehaviour, isMeasuredVisual, isVisualRegion, isPageOverflow, isProbeIdentity, isProbeReach,
} from "./doc-guards.ts";
import { descopeRound, waiverRound } from "./owner-decisions.ts";
import { planAtCompare } from "./plan-binding.ts";
import type { PlanBinding, PlanResolution } from "./plan-binding.ts";
import { stepsSha256 } from "./probe-steps.ts";
import { MEASURED_PHASES, TERMINAL_PHASES } from "./verify-run.ts";
import type { VerifyStatusV2 } from "./verify-run.ts";
import { shellArg } from "./cli-args.ts";
import { bindMeasured, codeChanged, codeText, measuredText, stampEvidence } from "./report-freshness.ts";
import type { CodeReason, MeasuredReason } from "./report-freshness.ts";
import { isJsonObject } from "./types.ts";
import { bareLines, boxHolds, dropNoWidth, fitBlocks, judgeLines, leadOf, lettersOf, noWidthIn, sharedPlace, splitEnds, stepsOff, tailOf } from "./text-lines.ts";
import type { LinesJudged } from "./text-lines.ts";
import { CANONICAL_MATCHED_BY, idSuffix, isSharedEdges, normText } from "./probe-match.ts";
import type { MatchedBy } from "./probe-match.ts";
import type {
  SharedParty, ArtifactCheck, BehaviourCheck, BehaviourStatus, BuildIdentity, ProbeIdentity, BehaviourSummary, CodeInputs, DeltaSeverity, InteractionEvidence, JsonValue, MeasuredComponent,
  MeasuredNode, MeasuredStyles, InferredRow, PageOverflowCoverage, PaintedBy, ProbeFrame, ReportBehaviour,
  ReportVisual, VerifyDelta, VerifyCoverageV2, VerifyInteraction, VerifyInteractionResult, VerifyMeasured, VerifyAgainst, VerifyReport, VerifyReportV2,
  VerifyRootFrame, VerifySpec, VerifyVerdict,
  Fader, Fades, FontDrawn, MeasuredControl, MeasuredWrapper, OtherFont, RaisedPart, StyledRow, TextLook, TextPart, VerifyWrapper } from "./types.ts";
import { gradientsDiffer, gradientsText, shadowsDiffer, shadowsText } from "./css-paint.ts";
import { ifDefined } from "../bridge/src/json-util.ts";
import { unjoined } from "./text-spacing.ts";
import { getOrInit } from "./map-util.ts";
import {
  ASSET_IDENTITY, CHECK_ORDER, EXPECTATION_SCHEMA, PAD_SIDES, PROPERTIES, REPORT_SCHEMA, RULES, STYLE_KEYS, TEXT_BOX_HEIGHT, TOLERANCE, cssPx, fourSides, normColor, normFamily, num, oneStepColour, pctText, r2, wrappersOf, emulationText, isEmulated, sameEmulation
} from "./verify-shared.ts";
import type { CompareKind, Expectation, Property, PropertyShape, Rule } from "./verify-shared.ts";

// ---------------------------------------------------------------- the comparison
//
// The CANONICAL measured keys. A probe that names a field differently is never silently skipped:
// a key a property reads that is present in zero measurements is printed in the headline, and keys this
// file does not read are listed (a probe that wrote `radius` where the comparer reads
// `borderRadius` would leave a whole category of values passed untested).
// Two sets: a measured node's OWN keys (beside `styles`) and the keys INSIDE `styles` — a `styles.states`
// block is a misplaced key (unknown, with a hint), never read; the flat form (no `styles`) carries both on the node.
const KNOWN_NODE_KEYS = new Set([
  "nodeId", "styles", "states", "matchedBy", "partOf", "note", "notes", "selector", "selectorCount", "unmeasured", "textFrom", "textFromMixed", "fillSource",
]);
const KNOWN_STYLE_KEYS = new Set([
  // every key a probe is told to send (verify-shared.ts STYLE_KEYS), and the optional ones it may add:
  ...STYLE_KEYS, "transform", "rotate", "visible",
  // where the probe read borderWidth/borderColor (a real border, or a ring drawn by box-shadow/outline)
  "strokeFrom", "strokeAlign",
  // a TEXT's computed text-transform; who paints a transparent element (optional keys)
  "textTransform", "paintedBy",
  // the control never shows a ::placeholder (an optional key)
  "placeholderSource",
  // who shares each edge of a collapsed table's cell (an optional key)
  "sharedEdges", "layersOver",
  // what fades it from around (an optional key)
  "fades",
  // the family a text is drawn with when it is not the one its stack names first (an optional key)
  "fontDrawn", "partFonts",
  // …and the one its signs are drawn with, which its own does not hold (an optional key)
  "otherFont",
  // a captured text's characters by style (an optional key)
  "parts",
  // where a text's lines start, and the white space at its ends (an optional key)
  "textLines",
  // the CSS word-spacing between its words (an optional key)
  "wordSpacing",
  // the gaps between them that something else makes, the parts of it in another style, and those nobody can see (optional keys)
  "wordGaps", "styledParts", "styledRows", "raisedParts", "unseen",
  // free text, never read for a judgement — tolerated on either level
  "note", "notes",
]);
const KNOWN_MEASURED_KEYS = new Set([...KNOWN_NODE_KEYS, ...KNOWN_STYLE_KEYS]);
// Suggestions only — the key is NEVER silently accepted (design note: a wrong key must be loud).
const KEY_HINTS: Record<string, string> = { radius: "borderRadius", borderTopLeftRadius: "borderRadius", background: "backgroundColor", bg: "backgroundColor", w: "width", h: "height", svgFill: "fill",
  placeholder: "placeholderText", rowGap: "gapVisual", columnGap: "gap",
  // a node-level key written INSIDE styles is not read there (a styles.fillSource "img" would not exempt the fill)
  ...Object.fromEntries([...KNOWN_NODE_KEYS].filter((k) => k !== "nodeId" && k !== "styles" && k !== "note" && k !== "notes").map((k) => [k, `nodes[].${k} (beside styles, not inside)`])) };

// Which variable a delta is about, chosen by the field (not `Object.values(spec.tokens)[0]`, which
// would make a background delta read `token: "Space 4"`).
const TOKEN_KEYS: Record<string, string[]> = {
  color: ["fills", "color"], backgroundColor: ["fills"], fill: ["fills"], placeholderColor: ["fills"],
  borderColor: ["strokes"], borderWidth: ["strokeWeight", "strokeTopWeight"],
  fontSize: ["fontSize"], fontWeight: ["fontWeight"], fontFamily: ["fontFamily"], lineHeight: ["lineHeight"], letterSpacing: ["letterSpacing"],
  gap: ["itemSpacing", "gap"], width: ["width", "minWidth"], height: ["height", "minHeight"], opacity: ["opacity"],
  padding: ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"],
  "radius.tl": ["topLeftRadius"], "radius.tr": ["topRightRadius"], "radius.br": ["bottomRightRadius"], "radius.bl": ["bottomLeftRadius"],
  borderRadius: ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius", "cornerRadius"],
};
export function tokenFor(spec: VerifySpec | null | undefined, key: string): string | undefined {
  const t = spec && spec.tokens;
  if (!t) return undefined;
  const names = [...new Set((TOKEN_KEYS[key] || []).map((k) => t[k]).filter((v): v is string => typeof v === "string"))];
  return names.length ? names.join(" / ") : undefined;
}

/** A mismatch: the (normalised) expected and actual values, and the numeric distance when there is one. */
interface Bad { want: JsonValue; got: JsonValue; delta: number | null }

function compareField(p: Property, s: PropertyShape, want: JsonValue | undefined, got: JsonValue | undefined): Bad | null {
  const nw = p.norm ? p.norm(want) : want;
  const ng = p.norm ? p.norm(got) : got;
  // One side cannot be known after normalising (an unknown weight name, `line-height: normal`) — not a
  // mismatch. A RAW null from the probe never gets here: the admissibility pass lists it under fieldsNotMeasured first.
  if (nw == null || ng == null) return null;
  if (s.tol == null) return nw === ng ? null : { want: nw, got: ng, delta: null };
  const a = Number(nw), b = Number(ng);
  if (Number.isNaN(a) || Number.isNaN(b)) return nw === ng ? null : { want: nw, got: ng, delta: null };
  const delta = Math.abs(a - b);
  return delta <= s.tol ? null : { want: a, got: b, delta: Number(delta.toFixed(3)) };
}

function comparePadding(want: unknown, got: readonly number[], skip?: readonly string[]): Bad | null {
  // (compare() hands over four px numbers — a null or unreadable side is listed as not measured first)
  if (!Array.isArray(want)) return null;
  const w: number[] = want.map(Number);
  if (w.some(Number.isNaN)) return null;
  // a side the design cannot show (expectation paddingSkip) is not compared
  const worst = Math.max(0, ...w.map((v, i) => (skip && skip.includes(PAD_SIDES[i] ?? "") ? 0 : Math.abs(v - (got[i] ?? 0)))));
  return worst <= TOLERANCE.padding ? null : { want: w, got: [...got], delta: Number(worst.toFixed(3)) };
}

// A measured radius as four corners [tl,tr,br,bl]: a number, a list of numbers or px strings
// (["8px","8px","8px","8px"] — each item is parsed, not passed through Number()), or a CSS shorthand
// string. A percentage or an elliptical "8px / 4px" is not a px radius here (the shipped probe resolves %).
export function radiusCorners(v: unknown): [number, number, number, number] | null {
  return v == null ? null : fourSides(v);
}
// CSS clamps a radius at half the shorter side, and so does Figma: `radius: 500` on a 36px box and
// `rounded-full` (33554400px) are both a circle. Compare the radius each side can ACTUALLY
// draw, not the number either side stored: the design's on the design's box, the build's on the box measured (else the design's).
const clampRadius = (r: number, w: unknown, h: unknown): number => (num(w) && num(h) && w > 0 && h > 0 ? Math.min(r, Math.min(w, h) / 2) : r);
const designRadius = (spec: VerifySpec, r: number): number => clampRadius(r, spec.width, spec.height);
const builtRadius = (spec: VerifySpec, got: MeasuredStyles, r: number): number => clampRadius(r, num(got.width) ? got.width : spec.width, num(got.height) ? got.height : spec.height);

const TABLE_TAGS = new Set(["table", "thead", "tbody", "tfoot", "tr"]);
// a table row or row group draws no border-radius (CSS Backgrounds 3: radius applies to table and
// table-cell boxes only) — getComputedStyle still returns the specified value, so neither direction is evidence.
const ROW_TAGS = new Set(["tr", "thead", "tbody", "tfoot"]);
const ROW_RADIUS_WHY = "a table row/row-group does not draw border-radius — report the corner cells' radii under this id, or tag the cells";
// a FRAME/INSTANCE id on an inline element: its box is the union of its text's line boxes, not a frame's
const inlineWhy = (tag: string): string => `the id sits on an inline <${tag || "element"}>, whose box is its text's — tag the element that owns the box`;
// Chromium FLOORS a computed border width to whole px, with a 1px minimum for any non-zero
// width (0.5 → 1, 1.5 → 1, 2.7 → 2, at DPR 1/2/3). A design's stroke is compared as the border CSS can draw. A ring
// (box-shadow spread, outline) is not snapped — it is compared with the raw design width.
const cssBorderWidth = (d: number): number => (d <= 0 ? 0 : d < 1 ? 1 : Math.floor(d));
/** a stroke the probe read off a ring (box-shadow spread, outline) rather than a border */
const isRing = (got: MeasuredStyles): boolean => got.strokeFrom === "box-shadow" || got.strokeFrom === "outline";
/** the width a design stroke is compared at — a border's as CSS draws it, a ring's raw — and the note when the two differ */
function drawnStroke(want: number, ring: boolean): { want: number; note?: string } {
  const w = ring ? want : cssBorderWidth(want);
  return w === want ? { want } : { want: w, note: `the design's ${want}px stroke draws as a ${w}px CSS border (computed border widths are whole px, at least 1)` };
}
const ONE_STEP_NOTE = "at most 1 step out of 255 apart in each channel — too small to see (rounding, or a typed-in value beside the design's token): check the build uses the design's own colour or token";
// (the skills match this wording)
const STROKE_LAYOUT_NOTE = "stroke drawn without layout space — the design's stroke takes layout space (strokesInLayout); use a real border with box-sizing: border-box, not a box-shadow ring";
// the probe's paintedBy block (a hand-written probe's free-form value is ignored)
const isPaintedBy = (x: unknown): x is PaintedBy => isJsonObject(x) && typeof x.backgroundColor === "string" && (x.via === "ancestor" || x.via === "child")
  && typeof x.tag === "string" && typeof x.depth === "number" && (x.dt === undefined || typeof x.dt === "string");
// ---- text as it RENDERS. Figma keeps the typed string and applies font.case when drawing; CSS keeps the DOM
// string and applies text-transform when drawing (textContent never carries it).
/** Figma's TextCase on a stored string. TITLE = "the first character of each word is upper case and all other characters
 *  are in lower case" (Plugin API, TextCase) — words split on white space. */
function applyFigmaCase(t: string, c: VerifySpec["textCase"]): string {
  if (c === "upper") return t.toUpperCase();
  if (c === "lower") return t.toLowerCase();
  if (c === "title") return t.toLowerCase().replace(/(^|\s)(\S)/gu, (_m, sp: string, ch: string) => sp + ch.toUpperCase());
  return t;
}
/** CSS text-transform on a DOM string, or null for a value this does not model (full-width, math-auto…). `capitalize`
 *  upper-cases the first letter or digit of each word (a hyphen starts a word, an apostrophe does not, leading
 *  punctuation is skipped) and KEEPS the rest (MDN: "hello wORLD-foo it's 3d" → "Hello WORLD-Foo It's 3d"). */
function applyCssTransform(t: string, tt: string): string | null {
  const v = tt.trim().toLowerCase();
  if (v === "none") return t;
  if (v === "uppercase") return t.toUpperCase();
  if (v === "lowercase") return t.toLowerCase();
  if (v === "capitalize") return t.replace(/(^|[\s\-\u2010-\u2015])([^\p{L}\p{N}\s\-]*)([\p{L}\p{N}])/gu, (_m, b: string, punct: string, ch: string) => b + punct + ch.toUpperCase());
  return null;
}
/** A copy string as the text and placeholder compares read it: a non-breaking space (Figma's auto-substitution) is the
 *  same copy as a plain space, and the ends are trimmed, those of its lines too (spaces before a line break cannot be seen).
 *  Interior whitespace runs are kept as they are. */
const nbspTrim = (t: string): string => t.replace(/\u00a0/g, " ").replace(/(?<![ \t])[ \t]+(?=\n)/g, "").trim();
/** The copy as a block of lines, wherever it starts: nbspTrim's, but the spaces and tabs that every line starts with go from
 *  every line, not from the first alone. What a line is indented by beyond the others stays. */
const unindent = (t: string): string => {
  const lines = t.replace(/\u00a0/g, " ").split("\n").map((l) => l.replace(/(?<![ \t])[ \t]+$/, ""));
  // the same characters: a tab is not one space
  let shared: string | null = null;
  for (const l of lines) {
    if (!l) continue;
    const own = l.slice(0, l.search(/[^ \t]/));
    if (shared === null) shared = own;
    while (!own.startsWith(shared)) shared = shared.slice(0, -1);
  }
  const cut = shared?.length ?? 0;
  return lines.map((l) => l.slice(cut)).join("\n").replace(/^\n+|\n+$/g, "");
};
/** Does the x row tell where the letters of this text's lines start, so that an indentation they all share is judged there?
 *  Only of a design that holds the letters alone (one with an indentation may wrap a line itself, or have the spaces in the box
 *  its x is of), with an x on both sides, and when the probe says that the page wraps no line (what wraps goes on at the edge). */
const xSeesIndent = ({ spec, tb }: NodeCtx): boolean =>
  spec.x !== undefined && num(tb?.x) && tb?.unwrapped === true && !/^\s/.test(String(spec.text));
/** HTML's collapsible whitespace — spaces, tabs and segment breaks (MDN white-space; a form feed is ASCII whitespace
 *  too). The set the built-in probe collapses (probe-page.ts), and the one a whitespace-only copy difference is judged
 *  by. Every other space character (U+3000, U+2009, …) is kept as written and renders its own width. */
const HTML_WS = /[ \t\n\r\f]+/g;
/** nbspTrim, then every run of whitespace — a non-breaking space in it too — one space: copy read as the same except
 *  for the width of a gap that holds a non-breaking space (gapWidthWhy names that difference). */
const looseCollapse = (t: string): string => nbspTrim(t).replace(HTML_WS, " ");
/** The copy as the DOM spaces it: the ends trimmed, each run of HTML-collapsible whitespace one space, and every non-breaking
 *  space kept as a space of its own — HTML never collapses U+00A0, so a run of them keeps its width on whichever side holds
 *  it (a lone one still reads as a plain space, as nbspTrim has it). */
const strictCollapse = (t: string): string => t.trim().replace(HTML_WS, " ").replace(/\u00a0/g, " ");
/** strictCollapse, then each space character HTML keeps (U+3000, U+2009, …) read as one ordinary space, so only the kind of
 *  space differs between two copies it makes equal. U+FEFF is left alone: it has no width, so "log\ufeffin" renders
 *  "login" and is not "log in" in another kind of space. */
const spaceNorm = (t: string): string => strictCollapse(t).replace(/[^\S\ufeff]/g, " ");
/** A designed copy's spaces by their rendered width: Figma never collapses a space, so each space or non-breaking space in
 *  a gap is one space wide. */
const designRender = (t: string): string => t.trim().replace(/[ \u00a0]+/g, (r) => " ".repeat(r.length));
/** A built copy's spaces by their rendered width: HTML collapses each run of plain spaces to one and never a non-breaking
 *  space, so a gap is one space wide per non-breaking space plus one per run of plain spaces between them. */
const buildRender = (t: string): string => t.trim().replace(/[ \u00a0]+/g, (r) => " ".repeat(r.split("\u00a0").filter(Boolean).length + (r.match(/\u00a0/g) || []).length));
/** How the build's gaps compare to the design's in rendered width (designRender against buildRender), for copy with a
 *  non-breaking space whose words are the same and whose only whitespace is spaces and non-breaking spaces; null for
 *  any other difference. "wider" if any build gap is wider than the design's. */
function gapCmp(want: string, have: string): "same" | "narrower" | "wider" | null {
  if (/[\t\n\r\f]/.test(want + have)) return null;
  const dw = designRender(want), bw = buildRender(have);
  const wt = dw.split(/ +/), bt = bw.split(/ +/);
  if (wt.length !== bt.length || wt.some((x, i) => x !== bt[i])) return null;
  const dg = dw.match(/ +/g) || [], bg = bw.match(/ +/g) || [];
  let wider = false, narrower = false;
  dg.forEach((g, i) => { const b = bg[i]?.length ?? 0; if (b > g.length) wider = true; else if (b < g.length) narrower = true; });
  return wider ? "wider" : narrower ? "narrower" : "same";
}
/** Figma stores a Shift+Enter soft line break as U+2028 (a paragraph separator as U+2029); in the design it is a line
 *  break, so the copy compares read it as \n (HTML itself does not break at either character). */
const designBreaks = (t: string): string => t.replace(/[\u2028\u2029]/g, "\n");
/** The space characters JS's \s knows that HTML does not collapse (NBSP aside: nbspTrim reads it as a space; U+FEFF is no
 *  space). A design's U+2028/U+2029 are line breaks (designBreaks); a build's stay a space character of their own. */
const OTHER_SPACES: Record<string, string> = {
  "\u000b": "line tabulation", "\u1680": "ogham space mark", "\u2000": "en quad", "\u2001": "em quad", "\u2002": "en space", "\u2003": "em space",
  "\u2004": "three-per-em space", "\u2005": "four-per-em space", "\u2006": "six-per-em space", "\u2007": "figure space", "\u2008": "punctuation space",
  "\u2009": "thin space", "\u200a": "hair space", "\u2028": "line separator", "\u2029": "paragraph separator", "\u202f": "narrow no-break space",
  "\u205f": "medium mathematical space", "\u3000": "ideographic space",
};
const spaceName = (ch: string): string => `\\u${(ch.codePointAt(0) ?? 0).toString(16).padStart(4, "0")} (${OTHER_SPACES[ch] ?? "space"})`;
/** For copy that is the same once each space character HTML keeps is read as one space (spaceNorm) but not once only
 *  HTML's runs are: the space characters HTML keeps that one side has and the other does not, named as escapes (the row would read as two identical strings). */
function spaceKindWhy(want: string, have: string): string {
  const kinds = (t: string): Set<string> => new Set([...t].filter((ch) => OTHER_SPACES[ch] !== undefined));
  const w = kinds(want), h = kinds(have);
  const list = (s: Set<string>, other: Set<string>): string => [...s].filter((ch) => !other.has(ch)).map(spaceName).join(", ");
  const wOnly = list(w, h), hOnly = list(h, w);
  const where = wOnly || hOnly ? `the design has ${wOnly || "ordinary spaces"} where the build has ${hOnly || "ordinary spaces"}` : "the two use the same space characters in different places";
  return `differs only in the kind of space: ${where} — HTML collapses only spaces, tabs and line breaks; any other space character is kept as written and renders its own width (U+3000 a full-width gap, U+200A a ` +
    `hair-thin one), so check which one the design means`;
}
const breaksIn = (t: string): number => (t.match(/\r\n|[\n\r]/g) || []).length;
// Spaces beside a line break do not count (HTML drops them wherever it keeps the break, and collapses both otherwise).
// A tab or form feed is counted apart from the plain spaces: one tab is not any number of spaces.
function gapsIn(t: string): { spaces: number; tabs: number } {
  const u = t.replace(/[ \t\f]*(\r\n|[\n\r])[ \t\f]*/g, "$1");
  return { spaces: (u.match(/ /g) || []).length, tabs: (u.match(/[\t\f]/g) || []).length };
}
/** The advice for copy that differs only in HTML-collapsible whitespace (want/have as the copy compare reads them), by
 *  which side has more of it: line breaks first, then tabs, then spaces. CSS white-space (MDN): a newline is kept by pre,
 *  pre-wrap, pre-line and break-spaces (normal renders it as a space); a run of spaces and tabs is kept by pre, pre-wrap
 *  and break-spaces (normal and pre-line collapse it to one space). */
function whitespaceWhy(want: string, have: string): string {
  const wb = breaksIn(want), hb = breaksIn(have);
  const n = (k: number): string => `${k || "no"} line break${k === 1 ? "" : "s"}`;
  if (wb > hb) return `the design has ${n(wb)} here and the build ${n(hb)} — HTML renders a newline as a space unless white-space is pre, pre-wrap, pre-line or break-spaces (or a <br> breaks the line); check the ` +
    `lines break where the design's do`;
  if (hb > wb) return `the build has ${n(hb)} here and the design ${n(wb)} — a <br>, or a newline kept by white-space pre, pre-wrap, pre-line or break-spaces; check the design means the line to break there`;
  const w = gapsIn(want), h = gapsIn(have);
  const tabs = (k: number): string => `${k || "no"} tab${k === 1 ? "" : "s"}`;
  if (w.tabs > h.tabs) return `the design has ${tabs(w.tabs)} here and the build ${tabs(h.tabs)} — HTML collapses a tab like a space (a run of spaces and tabs becomes one space) unless white-space is pre, pre-wrap ` +
    `or break-spaces, which keep it at its tab stop; use a space, or keep the gap one of those ways if it is meant to show`;
  if (h.tabs > w.tabs) return `the build has ${tabs(h.tabs)} here and the design ${tabs(w.tabs)} — HTML collapses a tab like a space unless white-space is pre, pre-wrap or break-spaces, which keep it at its tab ` +
    `stop, so it reads as designed unless one of those is set`;
  if (w.spaces > h.spaces) return "the design has repeated spaces where the build has fewer — HTML collapses a run of spaces and tabs to one space unless white-space is pre, pre-wrap or break-spaces, or the extra " +
    "ones are &nbsp; (the built-in probe reports the spaces the page shows). Keep the gap one of those ways if it is meant to show; otherwise it is a stray space in the design";
  if (h.spaces > w.spaces) return "the build's text has a run of spaces where the design has fewer — it shows only if white-space is pre, pre-wrap or break-spaces (the built-in probe reports the spaces the page shows); HTML collapses it " +
    "to one space otherwise, and it reads as designed";
  return "it sits beside a line break or in another order — it renders the same once HTML collapses it, unless white-space is pre, pre-wrap or break-spaces";
}
/** For copy that is the same except for the width of a gap that holds a non-breaking space and renders wider in the build:
 *  HTML collapses ordinary spaces and tabs to one but never a U+00A0. The first gap that differs, by rendered width. */
function gapWidthWhy(want: string, have: string): string {
  const gaps = (t: string, render: (t: string) => string): number[] => (render(t).match(/ +/g) || []).map((g) => g.length);
  const wg = gaps(want, designRender), hg = gaps(have, buildRender);
  const k = wg.findIndex((len, i) => len !== hg[i]);
  const wide = (len: number | undefined): string => `${len ?? 0} space${len === 1 ? "" : "s"} wide`;
  return `differs only in the width of a gap: the design's is ${wide(wg[k])} and the build's ${wide(hg[k])} — HTML collapses ordinary spaces and tabs to one space but keeps every non-breaking space (&nbsp;, ` +
    `U+00A0), so the two render at different widths; make the gaps match`;
}
/** The two strings a TEXT compare judges — ONE rule for the copy compare and the width gate, so they agree.
 *  want = the design as rendered (stored text + textCase); have = the build as rendered (its text + textTransform). A
 *  build whose transform is unknown (a hand-written probe reports none) passes with EITHER the stored or the rendered
 *  design string — it may have typed either one. `norm` is the caller's own normalisation. */
function renderedText(stored: string, textCase: VerifySpec["textCase"], built: string, transform: unknown, norm: (t: string) => string): { want: string; have: string; same: boolean; transform: string | null } {
  // (a character that does not show and takes no room, on the page: the design's are left out already)
  built = unjoined(built);
  const designed = applyFigmaCase(stored, textCase);
  const tt = typeof transform === "string" ? transform : null;
  const shown = tt !== null ? applyCssTransform(built, tt) : null;
  if (shown !== null) return { want: designed, have: shown, same: norm(designed) === norm(shown), transform: tt };
  const want = norm(built) === norm(stored) ? stored : designed;
  return { want, have: built, same: norm(want) === norm(built), transform: null };
}
// A TEXT node's id on an element that is NOT the text's own box (a <th> with padding, a <button>,
// a <label>) — its width/height/x describe the container, not the text (a real pull showed `height 24 → 56`
// on a header that is typographically exact).
const CONTAINER_TAGS = new Set(["th", "td", "tr", "button", "label", "li", "a", "section", "article", "header", "footer", "nav", "table", "input"]);
// The mirror image: a FRAME/INSTANCE id spread (by a `...rest` prop) onto a LEAF element
// inside the one that implements it — an <input> inside the <label> that draws the field. The leaf's
// box, fill, border and padding are not the container's, so they are not graded as such.
const LEAF_TAGS = new Set(["input", "textarea", "select", "img", "svg", "path", "video", "canvas"]);
const CONTAINER_TYPES = new Set<string>(["FRAME", "INSTANCE", "COMPONENT", "GROUP", "SECTION"]);
// Elements whose paint is pixels: an <img src="icon.svg"> is an isolated image document, so no computed
// style on it carries the SVG's fill — `fill` on the <img> is the inherited default, black. Such a spec's
// fill is unverifiable by this method, never a mismatch and never "not measured".
const PIXEL_TAGS = new Set(["img", "picture", "canvas", "object", "embed"]);
const isContainer = (got: MeasuredStyles): boolean => !!((got.tag && CONTAINER_TAGS.has(String(got.tag).toLowerCase())) || (Array.isArray(got.padding) && got.padding.some((v) => (cssPx(v) ?? 0) > 0)));

/** Glyphs a build adds beside a label as an icon — arrows, carets, shapes, dingbats, emoji, an icon font's private-use
 *  characters — and no part of its words. A sign that changes what the words say ("%", "°", "€", ":", "*") is not one. */
const ICON_GLYPH = /[\p{Co}\u2190-\u21ff\u2300-\u23ff\u2500-\u2775\u2794-\u27bf\u27f0-\u297f\u2b00-\u2bff\u22ee\u22ef\u203a\u2039\u00bb\u00ab\ufe0e\ufe0f\u200d\u{1f000}-\u{1faff}\s]/gu;
/** Is `extra`, what the build shows after the designed words, only icon glyphs? A "+" or "×" is one after a word (an add or
 *  a close button), never after a number or a single letter ("25+", "A+"). */
const isIconText = (words: string, extra: string): boolean => {
  const rest = extra.replace(ICON_GLYPH, "");
  return rest === "" || (/^[+\u00d7]$/.test(rest) && /\p{L}{2}$/u.test(words.trimEnd()));
};
/** A wrong file turned by less than this many degrees is still the wrong picture (a slip, not an arrow turned to point
 *  another way). */
const SMALL_TURN = 5;

const LIMITS = [
  "::before/::after content and any other pseudo-element are invisible to a computed-style probe; the export cannot say which layers a build draws that way, " +
    "so they are compared only if the probe reports them under the node's id.",
  "::placeholder colour is compared only when the probe reports placeholderColor (getComputedStyle(el,'::placeholder') or the stylesheet rule); otherwise it is listed under `unverifiable`, never passed.",
  "A <table> with border-spacing (border-collapse: separate) also puts that spacing between its edge and the outer rows — above the first and below the last (CSS 2.1 §17.6.1): a container-height delta of twice the " +
    "spacing is the table model, not a layout bug.",
  "A rotation applied with the CSS `rotate` property reads `transform: none` (Tailwind v4 `rotate-180`) — read `rotate` too before calling a rotation missing.",
  "An icon drawn by an <img> (or <canvas>, <object>) has no readable fill: the SVG inside is a separate document, so its fill is listed under `unverifiable` — compare the asset file instead.",
  "Asset identity is by content: a rendered file that matches the node's exported asset is verified and one that matches ANOTHER exported asset is a delta. Anything else is listed under `unverifiable`, never passed and never failed: " +
    "a re-encoded image, a rewritten (optimised) SVG, a <use> sprite, a CSS background and a native build cannot be matched, and an exported file (the right one too) turned by a CSS rotation or flip must be looked at (a wrong one turned by less than 5° is still a delta). An SVG's colour is not part of its identity.",
  "Numbers are read as px: a number or a px string (\"20px\"). A percentage, another unit or a keyword (other than letter-spacing: normal = 0) is listed as not measured; " +
    "so is a value CSS cannot produce (a negative gap, padding or size).",
  "Positions are compared only where the export states one (absolute layers, render/ink boxes); auto-layout children are placed by their parent, whose position is compared.",
  "A TEXT node's height is not compared (neither a Range nor its element gives the line box Figma's text box has), and the width of text the design truncates is not either (a Range spans the unclipped string). A " +
    "fixed- or fill-width text is compared at its ink width within 3px — an empirical bound (field runs: −0.6…+2.4px); heavy italics or overhanging glyphs may exceed it. An x or width the export gives as ink is right anywhere between the build's text box and its own ink (textBox.ink), so a large title's side bearing is no delta. " +
    "A text that hugs its words is compared with its box within 1px, or with the ink where the box is a pixel wider than the words need. Its width, and the x of a centred or right-aligned one, is listed under unverifiable where it is drawn with another font than the CSS names first and other letters alone can make the difference (not where it wraps in a box that is not as wide as the design's, has other line breaks, a letter or word spacing of its own, or its middle or right end is elsewhere), and where only the whole-pixel letters of a machine's font hinting make the difference.",
  "Where each line of a text starts is compared when the probe reports textLines (the built-in one does, for a text on several lines). It does not for a form control or a placeholder, a list with items of several kinds or levels, a centred or right-aligned one, or one with a paragraph indent (its lines and the room between them are), a text with hanging punctuation, a text turned, skewed or " +
    "written vertically, one in blocks beside words that are not the design's, a centred or right-aligned one the browser hyphenates, or one of more than 50,000 characters (listed under unverifiable): look at those by eye. Its place is worked out from its spaces by what Figma does with them, measured with Latin and Hebrew text in Arial. " +
    "Listed under unverifiable where only that decides: how wide Figma draws an em space or another wide space in another font, and any but an em space, a thin space and U+3000; spaces at the ends of Arabic lines; no-break or wide spaces with no room, or just enough, where a row wraps or a line ends (a run of em spaces with none after one word is known); a line with no room for all the plain spaces before its line break; and a tab the build draws wider or narrower than a space. The report does not say when a line wraps after another word than in the design. The exceptions: spaces the line starts with leave its first row other room, or push its words to the next row, or the build wraps at a wide space where Figma does not. A text in blocks of its own (<p>, <div>, list items) is read as the lines they are drawn on; it is listed under unverifiable when it is turned, written vertically or longer than that. A word-spacing on the page is a low row, except on turned or vertical text, and where no gap between two words shows it.",
  "How far each line and row of a text is below the one before it is compared with the design's line height, empty lines and paragraph or list spacing, within 2px, or 4px where the letters of the two are of several sizes. Not compared: a text that is turned, skewed or written vertically (also one without blocks), " +
    "a form control's, the lines a line clamp leaves out, and how high the first line is. A line height of its own on part of a text that is one row moves no other line, and gets no row. Where the design leaves the line height to the font and the page sets one, it is listed under unverifiable unless the design's box tells how high a line is.",
  "Words of a text that something inside its element cuts off, hides or makes transparent have a high text row, and words it fades an opacity row. Not seen: words that a box around the text's element cuts off, that something lies over, or that a clip-path of another shape than a rectangle cuts; " +
    "words cut off in a text the design cuts off itself (an ellipsis, a number of lines), or that a layer around it that clips its content cuts off in the design too; and words less than about half cut off.",
  "Of the parts of a text, only a colour, a size or a weight that the design gives all of it is compared: not another family, slant, letter spacing, case or underline on one part. A text the design itself has in several styles is compared part by part (also its family, line height and letter spacing), each at its own letters, when the probe reports styledParts (the built-in one does); else in its first part's, and the others are listed under unverifiable. " +
    "A gap between two words that something else than white space makes is compared with the design's spaces, within half a space or 2px: not on a line that is read in both directions, a line stretched to its box, a text cut off with an ellipsis, a turned one, a form control's, or across an icon.",
  "A transparent element's background is compared through the element that paints it (paintedBy): its only same-box child, else its nearest painting ancestor that holds it. A sibling or an absolutely positioned " +
    "overlay painting over it is not seen — when the ancestor's colour is the designed one the node may PASS although the overlay shows another; a transparent element whose own children paint all of it gets no " +
    "painter (compared as transparent).",
  "Border widths are compared as CSS draws them: Chromium floors a computed border width to whole px, at least 1 (a 1.5px stroke is a 1px border). A ring (box-shadow spread, " +
    "outline) is compared with the design's own width.",
  "Severity follows the match: a node matched by position or a non-canonical rule is at most low, by text-ordinal or another screen's id (tag-alias) at most medium; a matched element far from the design's size gets " +
    "one 'match (size)' row and its other deltas are capped at low (cappedFrom keeps the original, cappedBy says which cap). An open capped delta blocks a plain pass (verdict incomplete, never fail on its own); a " +
    "waiver on 'match (size)' lifts only the size cap — a match-confidence cap stays.",
];

/** compare()'s options — the evidence the CLI ties the report to. `components` = the --interactions file's
 *  components[] (the agent's present:false claims), merged with measured.json's. `against` = the previous
 *  round's report (the one about to be overwritten, or --against), for a coverage comparison only. */
export interface CompareOptions {
  interactions?: InteractionEvidence[] | null; components?: MeasuredComponent[] | null; expectationSha256?: string; measuredSha256?: string;
  artifactCheck?: ArtifactCheck[] | null;
  /** the code that was measured (report-freshness.ts stamp), and why it is not the code on disk now — integrity reasons */
  code?: CodeInputs; codeReasons?: CodeReason[];
  against?: { file: string; report: VerifyReport } | null;
  /** what readableMeasured() dropped from the measured file (malformed optional extras) — reported, never judged */
  inputNotes?: string[] | null;
  /** readableMeasured() dropped a malformed measured.behaviour — report.behaviour says so (not "no block") */
  behaviourMalformed?: boolean;
  /** readableMeasured() dropped a malformed measured.visual — report.visual says so (not "no block") */
  visualMalformed?: boolean;
  /** where measured.visual.diff is now (the CLI resolves it beside the measured file when the recorded path is gone) */
  visualDiff?: { path: string; exists: boolean } | null;
  /** the set's run status (the CLI reads its one status base, beside the expectation) — an unfinished run, or one naming
   *  another measured file, makes the verdict incomplete. A v1 (hand-written) status is never trusted, never judged. null = looked
   *  for and none found: a measured file naming its runId is then unrecorded; undefined = not looked for. `screen` = the
   *  set's name the CLI keyed the status by (basename of its base) — the name the advice's --status commands use: a
   *  migrated set's status still says its old name in `status.screen` */
  status?: { file: string; status: VerifyStatusV2 | "v1"; screen?: string } | null;
  /** the plan for this frame as --compare uses it (plan-binding.ts resolvePlan; absent = none): its waivers[] (a matching
   *  delta is accepted, still listed), descopes[] (a matching interaction leaves the graded set), anchors{} (`foldedInto`
   *  takes a layout-only wrapper out of the denominator) and navigate[] (against measured.reach); the sections that bound
   *  the expectation checked against its record (planAtCompare) — a drifted one makes the run incomplete */
  plan?: PlanResolution | null;
  /** the --interactions evidence file's `inferred` value, unchecked — compare keeps the well-formed
   *  {nodeId?, state, built, why?} rows (listed under Inferred, not designed) and notes the rest */
  inferred?: unknown;
}

// ---- the previous round's deltas against this round's, keyed nodeId + field. A delta that is gone only
// because its node or value was not measured this round is LOST COVERAGE, not a fix. "Not measured" means the
// node is unmeasured or its measured node lacks the value (absent / null) — a value that was measured but the compare
// now declines (impossible, an <img> fill, a method gap) is nowUnverifiable; and when the measured file is the very
// same file as last round's, no difference is the build's — every one is `reclassified`, none fixed/new/lost.
const fieldBase = (f: string): string => f.replace(/\s*\(.*\)$/, "");
// the wording of the verdict reasons that say the run itself is unverified (runIntegrity). The reasons are
// recorded as report.integrity; --accept reads that field, never this wording.
// (the measured file's own binding — expectation, run, recorded file — is report-freshness.ts bindMeasured, worded there)
const INTEGRITY_PHRASES = {
  unfinished: "— the verifier had not finished",
  unrecorded: "no status of that run records it",
} as const;
interface CoverageNow {
  notMeasured: Array<{ nodeId: string }>; fieldsNotMeasured: Array<{ nodeId: string; field: string; why: string }>; unverifiable: Array<{ nodeId: string; field: string; why: string }>;
  specIds: Set<string>; absent: Set<string>; sameMeasured: boolean;
  /** a previous finding about what fades a layer from around, or about a layer without a row, that nothing was read of this round */
  fadesUnread?: (d: VerifyDelta) => boolean;
  /** nodes whose `placement` (derived from the box) could not be judged this round — absent = an input
   *  (x/y/width/height) was not reported or null (lost coverage), else one was reported but is not a number */
  placementGaps?: Map<string, { absent: boolean; why: string }>;
  /** the design values the expectation excludes by method (expectation.notComparable) — a previous
   *  delta on one of them is now unverifiable, not fixed (a TEXT box width, padding a fixed box cannot show) */
  notComparable?: Array<{ nodeId: string; field: string; why: string }>;
  /** coverage.pageOverflow this round — a previous overflowX delta with the page not judged now is lost coverage */
  pageOverflow?: string;
}
// Is a previous delta's value now excluded by method (expectation.notComparable)? Padding is per side:
// a `padding (left/right)` exclusion covers a previous padding delta only when every side that differed
// is now skipped — a delta on the other axis is still the build's (fixed or open). Other fields: same base field.
function excludedNow(d: VerifyDelta, nc: ReadonlyArray<{ nodeId: string; field: string; why: string }>): { why: string } | undefined {
  const rows = nc.filter((g) => g.nodeId === d.nodeId && fieldBase(g.field) === fieldBase(d.field));
  if (!rows.length) return undefined;
  if (d.field !== "padding") return rows[0];
  const skipped = new Set(rows.flatMap((g) => (/^padding \((.*)\)$/.exec(g.field)?.[1] ?? "").split("/")));
  const e = Array.isArray(d.expected) ? d.expected : [], a = Array.isArray(d.actual) ? d.actual : [];
  const differs = PAD_SIDES.filter((_, i) => { const x = e[i], y = a[i]; return typeof x === "number" && typeof y === "number" && Math.abs(x - y) > TOLERANCE.padding; });
  return differs.length && differs.every((sd) => skipped.has(sd)) ? rows[0] : undefined;
}
function deltaChanges(prev: VerifyDelta[], cur: VerifyDelta[], now: CoverageNow): NonNullable<VerifyAgainst["deltas"]> {
  const keyOf = (d: { nodeId?: unknown; field?: unknown }): string | null => (typeof d.nodeId === "string" && typeof d.field === "string" ? `${d.nodeId}\u0000${d.field}` : null);
  const curByKey = new Map<string, VerifyDelta>();
  for (const d of cur) { const k = keyOf(d); if (k !== null && !curByKey.has(k)) curByKey.set(k, d); }
  const prevByKey = new Map<string, VerifyDelta>();
  for (const d of prev) { const k = isJsonObject(d) ? keyOf(d) : null; if (k !== null && !prevByKey.has(k)) prevByKey.set(k, d); }
  const out: NonNullable<VerifyAgainst["deltas"]> = { fixed: 0, new: 0, unchanged: 0, lostCoverage: [] };
  const was = (d: VerifyDelta): JsonValue => (d.actual === undefined ? null : d.actual);
  if (now.sameMeasured) {
    const reclassified: NonNullable<NonNullable<VerifyAgainst["deltas"]>["reclassified"]> = [];
    for (const [k, d] of curByKey) if (!prevByKey.has(k)) reclassified.push({ nodeId: d.nodeId, field: d.field, change: "new", was: null });
    for (const [k, d] of prevByKey) {
      if (curByKey.has(k)) out.unchanged++;
      else if (now.specIds.has(d.nodeId) || d.field === "overflowX") reclassified.push({ nodeId: d.nodeId, field: d.field, change: "gone", was: was(d) });
    }
    return { ...out, sameMeasured: true, reclassified };
  }
  for (const k of curByKey.keys()) if (!prevByKey.has(k)) out.new++;
  const unmeasuredNodes = new Set(now.notMeasured.map((n) => n.nodeId));
  const nowUnverifiable: NonNullable<NonNullable<VerifyAgainst["deltas"]>["nowUnverifiable"]> = [];
  const sameField = (g: { nodeId: string; field: string }, d: VerifyDelta): boolean => g.nodeId === d.nodeId && (g.field === d.field || fieldBase(g.field) === fieldBase(d.field));
  for (const [k, d] of prevByKey) {
    if (curByKey.has(k)) { out.unchanged++; continue; }
    // the page's overflow is no spec — gone because the page was not judged at the design width is not a fix
    if (d.field === "overflowX") {
      const po = now.pageOverflow;
      if (po === undefined || po === "not measured" || po === "not at design width")
        out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: po === "not at design width" ? "the page was not measured at the design width this round"
          : "page overflow was not measured this round" });
      else if (po === "designed to scroll") nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: "the frame is designed to scroll sideways now" });
      // the content is still wider than the page — the page now hides it (overflow-x hidden/clip); not a fix
      else if (po === "clipped") nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d),
        why: "the page is still wider than the design width but clips it now (overflow-x hidden/clip) — clipped, not fixed" });
      else out.fixed++;
      continue;
    }
    if (!now.specIds.has(d.nodeId)) continue; // the spec left the expectation: neither fixed nor lost
    if (unmeasuredNodes.has(d.nodeId)) { out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: "the node was not measured this round" }); continue; }
    if (now.fadesUnread?.(d)) { out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: "how see-through it is was not read this round (is its data-dt-node still there?)" }); continue; }
    // (a layer drawn hovered, now measured as a touch device: one gap stands for all its values)
    const gapRow = now.fieldsNotMeasured.find((g) => sameField(g, d) || (g.nodeId === d.nodeId && g.field === HOVER_STATE));
    const absent = gapRow ? now.absent.has(`${gapRow.nodeId}\u0000${gapRow.field}`) : now.absent.has(k)
      || [...now.absent].some((a) => a.startsWith(`${d.nodeId}\u0000`) && fieldBase(a.slice(d.nodeId.length + 1)) === fieldBase(d.field));
    if (absent) { out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: `not measured this round: ${gapRow ? gapRow.why : "the probe did not report this property"}` }); continue; }
    // placement is derived from the box — gone because an input is missing is not a fix
    const derived = d.field === "placement" ? now.placementGaps?.get(d.nodeId) : undefined;
    if (derived && derived.absent) { out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: `not measured this round: ${derived.why}` }); continue; }
    if (derived) { nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: derived.why }); continue; }
    const method = gapRow ?? now.unverifiable.find((g) => sameField(g, d)) ?? excludedNow(d, now.notComparable || []);
    if (method) { nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: method.why }); continue; }
    out.fixed++;
  }
  return nowUnverifiable.length ? { ...out, nowUnverifiable } : out;
}

// what makes a spec more than a layout wrapper — it paints or carries copy, so it is built, never folded.
// (the properties that paint — the copy first — verify-shared.ts PROPERTIES)
const PAINT_SHAPES = PROPERTIES.flatMap((p) => p.shapes.filter((s) => s.paints));
const PAINT_KEYS: ReadonlyArray<keyof VerifySpec> = ["decorated", ...PAINT_SHAPES.filter((s) => s.parse === "string").map((s) => s.spec),
  ...PAINT_SHAPES.filter((s) => s.parse !== "string").map((s) => s.spec)];
const paintOf = (s: VerifySpec): string[] => PAINT_KEYS.filter((k) => s[k] !== undefined);

// How the probe found each measured spec (coverage.matchedBy). The shipped probe writes the first six
// values; a hand-written probe wrote free text ("data-dt-node" is its spelling of a tag match), which is
// counted as `other`, and a node that does not say is `unstated`. `sharedComponentPath` is compare's own
// fallback (a measurement found under another screen's instance path).
const MATCH_BUCKET: Record<string, string> = {
  tag: "tag", "data-dt-node": "tag", id: "tag", "tag-shared-path": "tagSharedPath", "tag-alias": "tagAlias", text: "text", "text-ordinal": "textOrdinal", position: "position", frame: "frame",
};
export const MATCH_BUCKETS = ["tag", "tagSharedPath", "tagAlias", "text", "textOrdinal", "position", "frame", "sharedComponentPath", "other", "unstated"] as const;
export const MATCH_LABEL: Record<string, string> = {
  tag: "tag", tagSharedPath: "shared path", tagAlias: "alias", text: "text", textOrdinal: "ordinal", position: "position", frame: "frame",
  sharedComponentPath: "shared component path", other: "other", unstated: "unstated",
};
// the canonical matchedBy vocabulary (the shipped probe's, probe-match.ts) and the cap each gets.
// A hand-written probe's synonyms for a tag match ("data-dt-node", "id") read as "tag".
const CANONICAL_MATCH = new Set<string>(CANONICAL_MATCHED_BY);
const MATCH_SYNONYM: Record<string, string> = { "data-dt-node": "tag", id: "tag" };
const NO_CAP = new Set<string>(["tag", "tag-shared-path", "text", "frame"] satisfies MatchedBy[]);
const MEDIUM_CAP = new Set<string>(["text-ordinal", "tag-alias"] satisfies MatchedBy[]);

const SEVERITY_RANK: Record<DeltaSeverity, number> = { high: 0, medium: 1, low: 2 };
const NEVER_MEASURED_HEADLINE_MIN = 2;

// Every top-level key of a measured file. Typed against VerifyMeasured, so a key added to the type
// must be added here; any other key is listed in report.probe.unknownTopLevelKeys, never silently read.
const MEASURED_TOP_KEYS = {
  measuredAt: true, renderer: true, viewport: true, theme: true, artifacts: true, expectationSha256: true, mode: true, reason: true,
  nodes: true, components: true, interactions: true, consoleErrors: true, notMeasured: true, componentsMissing: true, probe: true,
  frame: true, frames: true, navigation: true, matchedByCensus: true, notes: true, runId: true, build: true, code: true,
  tagsNotInExpectation: true, reach: true, page: true, behaviour: true, visual: true, wrappers: true, controls: true, walk: true, emulate: true,
} as const satisfies Record<keyof VerifyMeasured, true>;
// (a hand-written probe's top-level `navEvents` object is its page-wide navigation log — the canonical key is
// `navigation`; the per-interaction count lives on each interactions[] row, never up here)
// top-level keys read untyped (not in VerifyMeasured) — the verifier's own `inferred[]` rows
const MEASURED_UNTYPED_TOP_KEYS = new Set(["inferred"]);
const TOP_KEY_HINTS: Record<string, string> = { notFound: "notMeasured", notFoundInDom: "notMeasured", notMeasuredByProbe: "notMeasured", missing: "notMeasured", measurements: "nodes", elements: "nodes",
  navEvents: "navigation" };

// ---- what counts as evidence that an interaction worked. `ok:true` is a claim; a pass needs the one
// element driven (selectorCount === 1), an outcome that is what the designed action does, and no document loaded
// during the interaction (navEvents: a reload or a cross-document navigation — a dev-server reload can read as "the
// dialog opened") — except where loading another document IS the action (navigate / back / url with url-changed).
// An in-page URL change (pushState, a hash) loads no document: navEvents 0, and `url-changed` passes for any action
// that allows it. Anything short of that is not-probed with the missing piece named, never fail: the control may work.
export const INTERACTION_OUTCOMES = ["url-changed", "dialog-opened", "selector-appeared", "state-changed", "none"] as const;
type Outcome = (typeof INTERACTION_OUTCOMES)[number];
const ANY_BUT_NONE: readonly Outcome[] = INTERACTION_OUTCOMES.filter((o) => o !== "none");
export const OUTCOMES_FOR_ACTION: Readonly<Record<"navigate" | "overlay" | "change_to" | "swap" | "other", readonly Outcome[]>> = {
  navigate: ["url-changed", "selector-appeared"],
  overlay: ["dialog-opened", "selector-appeared"],
  change_to: ["state-changed", "selector-appeared"],
  swap: ["state-changed", "selector-appeared"],
  other: ANY_BUT_NONE,
};
// Actions whose effect IS a URL change: a document loaded during them (a full navigation) is the outcome, not a
// reload. (`back` and `url` change the URL by definition too, like navigate — without them a multi-page back
// link could never pass.) An overlay opened as a route or a tab kept in the query string records what APPEARED
// (dialog-opened / selector-appeared / state-changed), which its action allows — not url-changed.
const URL_ACTIONS = new Set(["navigate", "back", "url"]);
const isOutcome = (x: unknown): x is Outcome => typeof x === "string" && INTERACTION_OUTCOMES.some((o) => o === x);
function outcomesFor(action: string | undefined): readonly Outcome[] {
  return action === "navigate" || action === "overlay" || action === "change_to" || action === "swap" ? OUTCOMES_FOR_ACTION[action] : OUTCOMES_FOR_ACTION.other;
}
/** What an ok:true row lacks to count as a pass, in words — empty when it passes. */
function evidenceGaps(hit: InteractionEvidence, action: string | undefined): string[] {
  const gaps: string[] = [];
  const count = Number(hit.selectorCount);
  if (!hit.selector) gaps.push("no selector named");
  else if (!(count >= 1)) gaps.push(`selector '${hit.selector}' matched ${Number.isFinite(count) ? count : "an unreported number of"} element(s)`);
  else if (count !== 1) gaps.push(`selector '${hit.selector}' matched ${count} elements — which one was driven? (needs exactly 1)`);
  const allowed = outcomesFor(action);
  if (hit.outcome === undefined) gaps.push("no outcome recorded (url-changed | dialog-opened | selector-appeared | state-changed | none)");
  else if (!isOutcome(hit.outcome)) gaps.push(`outcome '${String(hit.outcome)}' is not one of ${INTERACTION_OUTCOMES.join(" | ")}`);
  else if (!allowed.includes(hit.outcome)) gaps.push(`outcome '${hit.outcome}' is not what ${action ? `${/^[aeiou]/.test(action) ? "an" : "a"} ${action}` : "this action"} does (${allowed.join(" or ")})`);
  const nav = hit.navEvents;
  if (nav === undefined) gaps.push("no navEvents recorded (documents loaded during the interaction: a reload or a full navigation)");
  else if (typeof nav !== "number" || !Number.isInteger(nav) || nav < 0) gaps.push(`navEvents ${JSON.stringify(nav)} is not a count`);
  else if (nav > 0 && !(action !== undefined && URL_ACTIONS.has(action) && hit.outcome === "url-changed"))
    gaps.push(`${nav} document(s) loaded during the interaction (a reload or a full navigation) — a reload is not an ` +
      `outcome${hit.outcome === "url-changed" ? `; only a navigate, back or url action may load a document` : ""}`);
  return gaps;
}

/** compare()'s measurement index: each measured node by id (the first wins), what its keys say about the probe, and the
 *  probe's own reason for a spec it could not match. */
interface MeasuredIndex {
  byId: Map<string, MeasuredNode>; duplicateNodeIds: number; unknownKeys: Map<string, number>; keysSeen: Set<string>; expectedIds: Set<string>;
  viaSharedPath: (id: string) => string | null; probeWhy: Map<string, string>;
}
/** compare()'s state: the inputs, the measurement index, and what the spec walk collects. The walk's counters are the
 *  only fields written after compareCtx() (`cx.fieldsChecked++`); every collection is filled in place. inputNotes
 *  starts as a copy of the caller's notes, reopened and unused start empty; the passes after the walk add to them. */
interface CompareCtx extends MeasuredIndex {
  /** the texts an expectation of an older version cannot judge (outdated), and those it says have several sizes or weights */
  outdated: Set<string>; oldParts: Set<string>;
  expectation: Expectation; measured: VerifyMeasured; opts: CompareOptions; hiddenSet: Set<string>; legacy: boolean; specs: VerifySpec[];
  specById: ReadonlyMap<string, VerifySpec>; frameOf: (spec: VerifySpec) => Partial<VerifyRootFrame>;
  deltas: VerifyDelta[]; notMeasured: VerifyReportV2["notMeasured"]; fieldsNotMeasured: VerifyReportV2["fieldsNotMeasured"];
  unverifiable: VerifyReportV2["unverifiable"]; census: Map<string, { expected: number; present: number }>; tally: (key: string, present: boolean) => void;
  fieldsChecked: number; assetsVerified: number; assetsWrong: number; assetsUnplaced: number; nodesMeasured: number; nodesMatchedByComponentPath: number; fieldsReportedNull: number;
  matchedByCensus: Record<string, number>; typographyOn: Map<string, string>; matchKind: Map<string, string>; matchCapOf: Map<string, DeltaSeverity>;
  absentGaps: Set<string>; placementGaps: Map<string, { absent: boolean; why: string }>; undrawnStates: Array<{ spec: VerifySpec; state: string }>;
  /** texts whose first CSS family is not the one drawn, by family (fontAsDrawn) */
  fontsNotDrawn: Map<string, { spec: VerifySpec; label: string; want: JsonValue; drawn: Set<string>; why: "loading" | "missing"; fine?: "signs" | "system"; more: number }>;
  paintedVia: Array<{ nodeId: string; how: string }>; lineBoxWhyOf: Map<string, string>;
  gap: (spec: Pick<VerifySpec, "nodeId" | "name">, field: string, why: string, absent?: boolean) => number;
  push: (spec: Pick<VerifySpec, "nodeId" | "name" | "path">, field: string, severity: DeltaSeverity, bad: Bad, extra?: Partial<VerifyDelta>) => number;
  plan: PlanBinding; folded: VerifyReportV2["folded"]; probeFrames: ProbeFrame[]; multiFrame: boolean; frameMeasured: (id: string) => boolean;
  /** the design's own opacity of every layer, and the faded surroundings the walk read (fadesAround) */
  designOpacity: ReadonlyMap<string, number>; faded: Surroundings[];
  /** the page's layers without a row that paint nothing, by id, and the ones a measured layer is in (seenThrough) */
  bareWrappers: ReadonlyMap<string, MeasuredWrapper>; holding: Set<string>;
  /** a capture check: the form controls layers were made from, by layer */
  controls: ReadonlyMap<string, MeasuredControl>;
  /** expectation.wrappers by id, and every layer whose surroundings were read this round */
  wrappers: ReadonlyMap<string, VerifyWrapper>; fadeRead: Set<string>;
  builtTexts: Map<string, string[]>; inputNotes: string[]; reopened: VerifyReportV2["waivers"]["reopened"]; unused: VerifyReportV2["waivers"]["unused"];
}
/** One measured spec as the checks read it: the measurement and how it was found, the styles compared (a drawn state's
 *  over the resting ones), the probe's reasons for its nulls, and what the element is (text, a container, a table, a leaf,
 *  inline). `firstDelta` = where this node's deltas start in cx.deltas (the caps). */
interface NodeCtx {
  /** `wideInk`: the design's ink can hold its wide spaces, and it is not known how wide they are in it */
  spec: VerifySpec; wideInk: boolean; looks: Looks | null; m: MeasuredNode; matchedBy: string | null; rawMatch: string; base: MeasuredStyles; got: MeasuredStyles; measuredIn: string;
  state: VerifySpec["drawnState"]; st: NonNullable<MeasuredNode["states"]>[string] | undefined; um: Record<string, string>;
  /** a null value listed as not measured, with the probe's reason under the first of `keys` that has one */
  gapNull: (field: string, keys: readonly string[], fallback?: string) => void; zeroAtRest: boolean; stateWhy: string; isText: boolean; container: boolean;
  tb: NonNullable<MeasuredStyles["textBox"]> | null; tagLc: string; table: boolean | MeasuredStyles["tag"]; onLeaf: boolean; assetLeaf: boolean; leafWhy: string;
  rowTag: boolean; inline: boolean; textDiffers: boolean; firstDelta: number;
}
/** an instance set of the expectation and the evidence the probe gave for it */
interface InstanceSet { setName: string; setKey?: string; nodeIds: string[]; instances: number }
/** What compare()'s passes after the spec walk hand each other — each pass takes the ones it reads (Pick) and returns
 *  the ones it computes. */
interface Graded {
  pageNotes: string[];
  rootF: Partial<VerifyRootFrame>;
  pageOverflow: PageOverflowCoverage;
  measuredIdsNotInExpectation: string[];
  foreignTags: NonNullable<VerifyReportV2["probe"]>["foreignTags"];
  fieldsNeverMeasured: VerifyCoverageV2["fieldsNeverMeasured"];
  comps: MeasuredComponent[];
  bySet: Map<string, InstanceSet>;
  untaggedInstanceSets: VerifyReportV2["untaggedInstanceSets"];
  setsViaSharedPath: number;
  sharedShell: VerifyCoverageV2["sharedShell"];
  untaggedInstanceSetsInShell: VerifyReportV2["untaggedInstanceSets"];
  untaggedOnScreen: VerifyReportV2["untaggedInstanceSets"];
  componentsAbsent: VerifyReportV2["componentsAbsent"];
  st: VerifyStatusV2 | null;
  integrity: string[];
  measuredRun: string | undefined;
  measuredRows: InteractionEvidence[];
  allEvidence: InteractionEvidence[];
  probeBound: boolean;
  probeRows: Map<string, InteractionEvidence>;
  exercised: Map<string, InteractionEvidence>;
  interactionEvidenceOnHidden: number;
  expectedKeys: Set<string>;
  exportSha: string | undefined;
  interactions: VerifyInteractionResult[];
  interactionsFailed: VerifyInteractionResult[];
  interactionsNotProbed: VerifyInteractionResult[];
  interactionsPassed: VerifyInteractionResult[];
  interactionsUndesigned: VerifyInteractionResult[];
  interactionsDescoped: VerifyInteractionResult[];
  unexpectedInteractionEvidence: number;
  unmatchedInteractionEvidence: Array<{ nodeId: string; trigger: string; hint?: string }>;
  inferred: InferredRow[];
  inferredHead: number;
  inferredUndesigned: number;
  applied: number;
  open: VerifyDelta[];
  high: number;
  medium: number;
  accepted: number;
  highCauses: number;
  reachInput: NonNullable<VerifyReportV2["inputs"]>["reach"];
  probeIdentity: ProbeIdentity | undefined;
  buildNow: BuildIdentity | undefined;
  inputs: NonNullable<VerifyReportV2["inputs"]>;
  staticOnly: boolean;
  artifactCheck: ArtifactCheck[] | null;
  noRender: boolean;
  nodesExpected: number;
  reasons: string[];
  lowConfidence: number;
  verdict: VerifyVerdict;
  coverage: VerifyCoverageV2;
  against: VerifyAgainst | undefined;
  headline: string;
  visual: ReportVisual;
}

/**
 * compare(expectation, measured, opts?) -> report.
 * opts: { interactions: [...] extra interaction evidence (the --interactions file),
 *         expectationSha256, measuredSha256, artifactCheck: [{path, exists, image}] }
 */
export function compare(expectation: Expectation, measured: VerifyMeasured | null | undefined, opts?: CompareOptions | null): VerifyReportV2 {
  const cx = compareCtx(expectation, measured || {}, opts || {});
  for (const spec of cx.specs) compareSpec(cx, spec);
  controlRows(cx);
  fontsNotDrawnRows(cx);
  fadedRows(cx);
  hoveredWrappers(cx);
  const { pageNotes, rootF, pageOverflow } = pageOverflowOf(cx);
  typographyNotes(cx);
  const { measuredIdsNotInExpectation } = idsNotInExpectation(cx);
  const { foreignTags } = foreignTagsOf(cx, { measuredIdsNotInExpectation });
  const { fieldsNeverMeasured } = fieldsNeverMeasuredOf(cx);
  const { comps, bySet, untaggedInstanceSets, setsViaSharedPath } = componentEvidence(cx);
  const { sharedShell, untaggedInstanceSetsInShell, untaggedOnScreen } = sharedShellOf(cx, { untaggedInstanceSets });
  const { componentsAbsent } = componentsAbsentOf({ comps, bySet });
  const { st, integrity, measuredRun } = runIntegrity(cx);
  const {
    measuredRows, allEvidence, probeBound, probeRows, exercised, interactionEvidenceOnHidden, expectedKeys,
  } = interactionEvidence(cx, { st, integrity, measuredRun });
  const {
    exportSha, interactions, interactionsFailed, interactionsNotProbed, interactionsPassed, interactionsUndesigned, interactionsDescoped,
  } = gradeInteractions(cx, { pageNotes, measuredRows, probeBound, probeRows, exercised });
  const { unexpectedInteractionEvidence, unmatchedInteractionEvidence } = unmatchedEvidence(cx, { allEvidence, expectedKeys });
  const { inferred, inferredHead, inferredUndesigned } = inferredRows(cx, { interactions });
  paintedByNote(cx);
  const { applied } = applyWaivers(cx, { componentsAbsent, exportSha, interactionsFailed });
  liftSizeCaps(cx);
  groupDeltas(cx);
  const { open, high, medium, accepted, highCauses } = openCounts(cx);
  cx.inputNotes.push(...cx.plan.notes);
  const { reachInput } = reachInputOf(cx);
  const { probeIdentity, buildNow, inputs, staticOnly, artifactCheck, noRender } = evidenceInputs(cx, { st, measuredRun, reachInput });
  const { nodesExpected, reasons, lowConfidence, verdict } = verdictOf(cx, {
    fieldsNeverMeasured, componentsAbsent, integrity, interactionsFailed, interactionsNotProbed, interactionsDescoped, open, high, medium,
    accepted, staticOnly, noRender,
  });
  const { coverage } = coverageOf(cx, {
    pageOverflow, fieldsNeverMeasured, bySet, untaggedInstanceSets, setsViaSharedPath, sharedShell, probeBound, interactions, interactionsFailed,
    interactionsNotProbed, interactionsPassed, interactionsUndesigned, interactionsDescoped, accepted, nodesExpected,
  });
  const { against } = againstOf(cx, { pageOverflow, probeIdentity, buildNow, nodesExpected });
  const { headline } = headlineOf(cx, {
    foreignTags, fieldsNeverMeasured, bySet, sharedShell, interactions, interactionsFailed, interactionsNotProbed, interactionsPassed,
    interactionsUndesigned, interactionsDescoped, unmatchedInteractionEvidence, inferredHead, inferredUndesigned, high, medium, accepted,
    highCauses, nodesExpected, lowConfidence, verdict, coverage, against,
  });
  const { visual } = visualOf(cx, { rootF });
  return reportOf(cx, {
    measuredIdsNotInExpectation, foreignTags, untaggedInstanceSetsInShell, untaggedOnScreen, componentsAbsent, integrity,
    interactionEvidenceOnHidden, interactions, interactionsFailed, interactionsNotProbed, interactionsUndesigned, interactionsDescoped,
    unexpectedInteractionEvidence, unmatchedInteractionEvidence, inferred, applied, open, high, medium, accepted, highCauses, inputs, staticOnly,
    artifactCheck, reasons, lowConfidence, verdict, coverage, against, headline, visual,
  });
}

/** the measurement index: duplicates are counted, unknown keys listed, and another screen's id for a shared component's node is found */
function indexMeasurements(expectation: Expectation, measured: VerifyMeasured, hiddenSet: Set<string>, specs: VerifySpec[]): MeasuredIndex {
  // ---- index the measurements (first one wins; duplicates are counted, not silently merged)
  const byId = new Map<string, MeasuredNode>();
  let duplicateNodeIds = 0;
  const unknownKeys = new Map<string, number>();
  const keysSeen = new Set<string>(); // every styles key any measured node carries
  for (const m of measured.nodes || []) {
    if (!m || m.nodeId == null) continue;
    const id = String(m.nodeId);
    if (byId.has(id)) { duplicateNodeIds++; continue; }
    byId.set(id, m);
    const s = m.styles || m;
    // inside `styles` only style keys are known (a `styles.states` is misplaced — listed, never read)
    const known = m.styles ? KNOWN_STYLE_KEYS : KNOWN_MEASURED_KEYS;
    for (const k of Object.keys(s)) { keysSeen.add(k); if (!known.has(k)) unknownKeys.set(k, (unknownKeys.get(k) || 0) + 1); }
  }
  // A shared implementation (one AppShell rendered on two routes) carries the node ids of the frame it
  // was built from: `I10970:111588;1910:23337` on another screen is `I10970:109860;1910:23337` here — the
  // same component-internal node under a different outer instance. Match on
  // that internal path when it is unambiguous, and say so.
  const expectedIds = new Set([...specs.map((s) => String(s.nodeId)), ...(expectation.instances || []).map((i) => String(i.nodeId))]);
  const suffix = (id: string): string | null => { const i = id.indexOf(";"); return i === -1 ? null : id.slice(i + 1); };
  const foreignBySuffix = new Map<string, string[]>();
  for (const id of byId.keys()) {
    if (expectedIds.has(id) || hiddenSet.has(id)) continue;
    const sfx = suffix(id);
    if (sfx) foreignBySuffix.set(sfx, (foreignBySuffix.get(sfx) || []).concat(id));
  }
  const viaSharedPath = (id: string): string | null => { const sfx = suffix(String(id)); const c = sfx && foreignBySuffix.get(sfx); const only = c && c.length === 1 ? c[0] : undefined; return only ?? null; };
  // The probe's own reason for a spec it could not match (measured.notMeasured[]: {nodeId, why} from the
  // shipped probe; a hand-written probe wrote {nodeId, reason} or a bare id).
  const probeWhy = new Map<string, string>();
  for (const e of Array.isArray(measured.notMeasured) ? measured.notMeasured : []) {
    const row: unknown = e;
    if (!isJsonObject(row) || typeof row.nodeId !== "string") continue;
    const w = typeof row.why === "string" ? row.why : typeof row.reason === "string" ? row.reason : undefined;
    if (w && !probeWhy.has(row.nodeId)) probeWhy.set(row.nodeId, w);
  }
  return { byId, duplicateNodeIds, unknownKeys, keysSeen, expectedIds, viaSharedPath, probeWhy };
}
/** compare()'s inputs, the measurement index and the empty collections the spec walk and the passes fill */
function compareCtx(expectation: Expectation, measured: VerifyMeasured, opts: CompareOptions): CompareCtx {
  const hiddenSet = new Set(((expectation.hidden && expectation.hidden.ids) || []).map(String));
  const legacy = expectation.schema !== EXPECTATION_SCHEMA;
  const specs = (expectation.nodes || []).filter((s) => !hiddenSet.has(String(s.nodeId)));
  const frameOf = (spec: VerifySpec): Partial<VerifyRootFrame> => (spec.frameId && (expectation.frames || []).find((f) => f.nodeId === spec.frameId)) || expectation.frame || {};
  const { byId, duplicateNodeIds, unknownKeys, keysSeen, expectedIds, viaSharedPath, probeWhy } = indexMeasurements(expectation, measured, hiddenSet, specs);

  const deltas: VerifyDelta[] = [];
  const notMeasured: VerifyReportV2["notMeasured"] = []; // node specs with NO measurement at all — one row per node, never per field
  const fieldsNotMeasured: VerifyReportV2["fieldsNotMeasured"] = []; // a measured node missing a field the spec states
  const unverifiable: VerifyReportV2["unverifiable"] = []; // values the method cannot read unless the probe goes out of its way
  const census = new Map<string, { expected: number; present: number }>(); // field -> { expected, present } over MEASURED nodes
  const tally = (key: string, present: boolean): void => { const c = census.get(key) || { expected: 0, present: 0 }; c.expected++; if (present) c.present++; census.set(key, c); };
  let fieldsChecked = 0, nodesMeasured = 0, nodesMatchedByComponentPath = 0, fieldsReportedNull = 0;
  const matchedByCensus: Record<string, number> = Object.fromEntries(MATCH_BUCKETS.map((b) => [b, 0]));
  const typographyOn = new Map<string, string>(); // TEXT spec id -> the container tag its typography was read from
  const matchKind = new Map<string, string>(); // measured spec id -> how it was found (through another screen's id?)
  const matchCapOf = new Map<string, DeltaSeverity>(); // a node's match-confidence cap (a size waiver keeps it)
  // the gaps where the measured node lacks the value (the key absent, or null) — the only kind that can LOSE a
  // previous delta; every other gap is the compare declining a value it has (a method gap, not lost coverage)
  const absentGaps = new Set<string>();
  const placementGaps = new Map<string, { absent: boolean; why: string }>(); // placement's inputs, per node
  // states measured on a node whose design draws none — never compared, listed under Inferred
  const undrawnStates: Array<{ spec: VerifySpec; state: string }> = [];
  // backgrounds compared through the element that paints them (paintedBy) — one input note
  const paintedVia: Array<{ nodeId: string; how: string }> = [];
  // nodes whose line box is taller than their fixed text box (the expectation's notComparable rows)
  const lineBoxWhyOf = new Map((expectation.notComparable || []).filter((g) => g.field === TEXT_BOX_HEIGHT).map((g) => [g.nodeId, g.why]));
  const gap = (spec: Pick<VerifySpec, "nodeId" | "name">, field: string, why: string, absent = false): number => {
    if (absent) absentGaps.add(`${spec.nodeId}\u0000${field}`);
    return fieldsNotMeasured.push({ nodeId: spec.nodeId, name: spec.name, field, why });
  };
  const push = (spec: Pick<VerifySpec, "nodeId" | "name" | "path">, field: string, severity: DeltaSeverity, bad: Bad, extra?: Partial<VerifyDelta>): number => deltas.push(Object.assign({
    severity, nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), field,
    expected: bad.want, actual: bad.got, delta: bad.delta,
  }, extra));

  // the plan's binding (its rows, and whether the ones the expectation read still hold); its anchors fold a layout-only
  // wrapper into a measured ancestor
  const plan = planAtCompare(expectation, opts.plan);
  const folded: VerifyReportV2["folded"] = [];
  const probeFrames: ProbeFrame[] = [...(Array.isArray(measured.frames) ? measured.frames : []), ...(measured.frame ? [measured.frame] : [])];
  const multiFrame = (expectation.frames || []).length > 1;
  const frameMeasured = (id: string): boolean => probeFrames.some((f) => f.nodeId === id);
  // the BUILD's texts per repeated-text group — varied texts are real data, one text for all is a copy bug
  const builtTexts = new Map<string, string[]>();
  for (const s of specs) {
    if (!s.repeatedTextGroup) continue;
    const mm = byId.get(String(s.nodeId));
    const t = mm ? (mm.styles || mm).text : undefined;
    if (typeof t === "string") getOrInit(builtTexts, s.repeatedTextGroup, () => []).push(nbspTrim(t));
  }
  // filled by the passes after the walk: the report's input notes (the caller's first), the waivers/descopes reopened or unused
  const inputNotes = [...(Array.isArray(opts.inputNotes) ? opts.inputNotes : [])];
  const reopened: VerifyReportV2["waivers"]["reopened"] = [];
  const unused: VerifyReportV2["waivers"]["unused"] = [];
  return {
    outdated: new Set(), oldParts: new Set((expectation.notComparable ?? []).filter((g) => /^(font sizes|font-weight|run colours)$/.test(g.field) && /^mixed text/.test(g.why)).map((g) => g.nodeId)),
    expectation, measured, opts, hiddenSet, legacy, specs, specById: new Map(specs.map((s) => [String(s.nodeId), s])), frameOf, byId, duplicateNodeIds, unknownKeys, keysSeen, expectedIds, viaSharedPath, probeWhy, deltas, notMeasured, fieldsNotMeasured, unverifiable, census,
      tally, fieldsChecked, assetsVerified: 0, assetsWrong: 0, assetsUnplaced: 0, nodesMeasured, nodesMatchedByComponentPath, fieldsReportedNull, matchedByCensus, typographyOn, matchKind, matchCapOf, absentGaps, placementGaps, undrawnStates, fontsNotDrawn: new Map(), paintedVia, lineBoxWhyOf, gap,
      push, designOpacity: designOpacities(expectation), faded: [], bareWrappers: bareWrappers(expectation, measured), controls: measuredControls(measured), holding: new Set(), wrappers: new Map(wrappersOf(expectation).map((w) => [w.nodeId, w])), fadeRead: new Set(), plan, folded, probeFrames, multiFrame, frameMeasured, builtTexts, inputNotes, reopened, unused,
  };
}

/** The screens of a flow nothing was measured of: neither the frame itself nor a layer of its own. One with no checkable
 *  layer has no spec to be missing, so it is asked for here. (An element another screen's shell shares is no proof of it.) */
function unmeasuredFrames({ expectation, specs, byId, multiFrame, frameMeasured }: CompareCtx): string[] {
  if (!multiFrame) return [];
  const first = expectation.frame?.nodeId;
  return (expectation.frames || []).flatMap(({ nodeId: id, name }) => (typeof id !== "string" || frameMeasured(id) || byId.has(id)
    || specs.some((s) => (s.frameId ?? first) === id && byId.has(String(s.nodeId))) ? [] : [name ? `${name} (${id})` : id]));
}
// ---------------------------------------------------------------- a touch device
/** the field of the one gap a layer drawn hovered has when the page is measured as a touch device */
const HOVER_STATE = "hover state";
const NOT_ON_TOUCH = "a touch device has no hover: not checked. Check it in a set without --mobile (--variant <slug>)";
const HOVER_TRIGGERS = new Set(["on_hover", "mouse_enter", "mouse_leave"]);
/** an interaction row whose own words say how it was pressed (`how`): "taken with a mouse", "reached by a hover (on …)" */
const NOT_BY_MOUSE = (how: string): string => `the evidence was ${how}, and a touch device has neither a mouse nor a hover: not checked. Tap it (Playwright's tap()), where it shows without a hover`;
/** Nothing of a layer drawn hovered is compared on a touch device: at rest its values are not the ones drawn, and one that is the
 *  same at rest would pass a state no one looked at. Each such layer is a gap, by name. */
const undrawnOnTouch = (cx: CompareCtx, l: Pick<VerifySpec, "drawnState">): boolean => cx.expectation.emulate?.mobile === true && l.drawnState === "hover";
const hoverGap = (cx: CompareCtx, l: Pick<VerifySpec, "nodeId" | "name" | "drawnStateWhy">): void => {
  cx.gap(l, HOVER_STATE, `the designer drew this layer hovered${l.drawnStateWhy ? ` (${l.drawnStateWhy})` : ""}, and ${NOT_ON_TOUCH}`, true);
};
/** …the layers without a row too: nothing else would name them */
function hoveredWrappers(cx: CompareCtx): void {
  for (const w of cx.wrappers.values()) if (undrawnOnTouch(cx, w) && !cx.hiddenSet.has(w.nodeId)) hoverGap(cx, w);
}
/** One spec against its measurement: matched (or folded / not measured), then every check, then the caps. */
function compareSpec(cx: CompareCtx, spec: VerifySpec): void {
  const listed = cx.notMeasured.length;
  const hit = matchSpec(cx, spec);
  if (!hit) {
    // (folded, or an exported asset no element carries: neither is a reason by itself)
    if (undrawnOnTouch(cx, spec) && cx.notMeasured.length === listed) hoverGap(cx, spec);
    return;
  }
  const n = readNode(cx, spec, hit.m, hit.matchedBy);
  if (!n) return;
  checkProperties(cx, n);
  if (n.looks) compareLooks(cx, n, n.looks);
  compareRaised(cx, n);
  partFonts(cx, n);
  comparePaintless(cx, n);
  compareTop(cx, n);
  comparePaints(cx, n);
  checkPlacement(cx, n);
  const { own, sizeRow } = checkMatchSize(cx, n);
  capSeverity(cx, n, own, sizeRow);
}
/** the measurement for a spec — by id, else through a shared component's internal path; none → folded into a measured
 *  ancestor (a plan anchor, checked) or not measured (null) */
function matchSpec(cx: CompareCtx, spec: VerifySpec): { m: MeasuredNode; matchedBy: string | null } | null {
  const { frameOf, byId, viaSharedPath, probeWhy, notMeasured, plan: { anchors }, folded, frameMeasured } = cx;
  // the export holds only a stub of this layer: an element carrying its id measures nothing the design states
  if (spec.unreadable !== undefined) {
    notMeasured.push({ nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), why: `Figma could not read this layer (${spec.unreadable}), so what it should look like is unknown — fix it in Figma, pull again and re-run --expect` });
    return null;
  }
  let m = byId.get(String(spec.nodeId));
  let matchedBy: string | null = m ? m.matchedBy || "id" : null;
  if (!m) {
    const alt = viaSharedPath(spec.nodeId);
    if (alt) { m = byId.get(alt); matchedBy = `shared-component-path (${alt})`; cx.nodesMatchedByComponentPath++; }
  }
  if (!m) {
    let why = probeWhy.get(String(spec.nodeId)) ?? "no measurement for this node id";
    // An image layer whose tagged element is there but hidden is not on screen: not measured, like every other layer (and no
    // wrapper to fold). Not one the design does not show either, or one that may show only in its hover/focus state.
    // (An expectation without `wrappers` is an older one: it does not say which layers the design does not show.)
    if (spec.assetOnly && cx.expectation.wrappers !== undefined && why.startsWith("hidden:") && !spec.unseen && spec.drawnState === undefined) {
      notMeasured.push({ nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), why });
      return null;
    }
    const anchor = anchors[spec.nodeId];
    const into = anchor && typeof anchor.foldedInto === "string" && anchor.foldedInto.trim() ? anchor.foldedInto.trim() : null;
    const paint = paintOf(spec);
    const frameId = frameOf(spec).nodeId;
    if (into) {
      // Folding is a CLAIM, checked: only a wrapper with nothing to paint, folded into its own measured ancestor.
      const refuse = paint.length ? `it states ${paint.join("/")} — a node that paints or carries copy is built, never folded`
        : !((spec.ancestorIds || []).includes(into) || into === frameId) ? `${into} is not an ancestor of this node in the export`
        : !(byId.has(into) || viaSharedPath(into) || frameMeasured(into)) ? `${into} was not measured, so nothing stands in for this node`
        : null;
      if (!refuse) {
        folded.push({ nodeId: spec.nodeId, name: spec.name, into, why: `plan anchor foldedInto ${into}: a layout-only wrapper the build merged into that measured ancestor` });
        return null;
      }
      why += ` — plan anchor foldedInto ${into} refused: ${refuse}`;
    } else if (!paint.length) {
      const parent = (spec.ancestorIds || [])[0] ?? frameId;
      why += ` — foldable (no paint — anchor it foldedInto its parent${parent ? ` ${parent}` : ""} if the build merged it there)`;
    }
    if (spec.assetOnly) {
      cx.assetsUnplaced++;
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: ASSET_IDENTITY, expected: spec.assetIdentity?.files[0] ?? null, why: `${why} — no element carries this exported asset's id, so which file draws it is unknown` });
      return null;
    }
    notMeasured.push({ nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), why });
    return null;
  }
  return { m, matchedBy };
}
/** the node's NodeCtx — or null for a node drawn in a state that renders 0×0 at rest (absent by design, listed), or drawn hovered
 *  on a touch device (a gap) */
function readNode(cx: CompareCtx, spec: VerifySpec, m: MeasuredNode, matchedBy: string | null): NodeCtx | null {
  const { deltas, tally, matchedByCensus, typographyOn, matchKind, placementGaps, undrawnStates, gap } = cx;
  cx.nodesMeasured++;
  const rawMatch = typeof m.matchedBy === "string" ? m.matchedBy : "";
  matchKind.set(String(spec.nodeId), matchedBy && matchedBy.startsWith("shared-component-path") ? "shared-component-path" : rawMatch);
  const bucket = matchedBy && matchedBy.startsWith("shared-component-path") ? "sharedComponentPath" : rawMatch === "" ? "unstated" : MATCH_BUCKET[rawMatch] ?? "other";
  matchedByCensus[bucket] = (matchedByCensus[bucket] ?? 0) + 1;
  // a null is the probe saying "I could not read this" — listed as not measured with its reason
  // (the shipped probe's unmeasured[key]), never compared, never counted as checked.
  const base: MeasuredStyles = m.styles || m;
  if (undrawnOnTouch(cx, spec)) {
    hoverGap(cx, spec);
    if (spec.assetIdentity) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: ASSET_IDENTITY, expected: spec.assetIdentity.files[0] ?? null, why: NOT_ON_TOUCH });
    // (a layer without a row around it may be waiting for the hover: not judged at rest either)
    if (isFades(base.fades)) seenThrough(cx, base.fades);
    return null;
  }
  let got: MeasuredStyles = base, measuredIn = "rest";
  const state = spec.drawnState;
  if (!state && m.states && isJsonObject(m.states)) for (const s of Object.keys(m.states)) undrawnStates.push({ spec, state: s });
  const st = state && m.states && m.states[state];
  // A null in the state's styles OVERRIDES the resting value (Object.assign copies it): the hovered value
  // could not be read, and the resting one is not a stand-in for it.
  if (st) { got = Object.assign({}, base, st.styles || st); measuredIn = state; }
  // The state row's own reasons (states.<s>.unmeasured) win over the node's for a value measured in that state.
  const stUm: unknown = st ? st.unmeasured : undefined;
  const um: Record<string, string> = { ...(isJsonObject(m.unmeasured) ? m.unmeasured : {}),
    ...(isJsonObject(stUm) ? Object.fromEntries(Object.entries(stUm).filter((e): e is [string, string] => typeof e[1] === "string")) : {}) };
  const nullWhy = (keys: readonly string[], fallback: string): string => { for (const k of keys) { const w = um[k]; if (typeof w === "string" && w) return w; } return fallback; };
  const gapNull = (field: string, keys: readonly string[], fallback = "reported null"): void => { cx.fieldsReportedNull++; gap(spec, field, nullWhy(keys, fallback), true); };
  const zeroAtRest = num(base.width) && num(base.height) && base.width === 0 && base.height === 0;
  const stateWhy = state ? `the designer drew this ${spec.drawnStateOwn ? "layer" : "layer's container"} in its ${state} state (${spec.drawnStateWhy}) — measure it ${state === "hover" ? "hovered" : state} and ` +
    `report the values under states.${state}` : "";

  // Hover-only content measured at rest is absent by design, not missing (e.g. the
  // edit button that exists only on the hovered row, "36 → 0").
  if (state && measuredIn === "rest" && zeroAtRest) {
    for (const { s, want } of statedShapes(spec, spec.type === "TEXT")) {
      tally(s.census, false);
      if (s.spec === "assetIdentity") cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `renders 0×0 at rest: ${stateWhy}` });
      else gap(spec, s.label, `renders 0×0 at rest: ${stateWhy}`);
    }
    placementGaps.set(String(spec.nodeId), { absent: false, why: `renders 0×0 at rest: ${stateWhy}` });
    return null;
  }
  const isText = spec.type === "TEXT";
  const container = isText && isContainer(got);
  const tb = got.textBox && typeof got.textBox === "object" ? got.textBox : null;
  const tagLc = typeof got.tag === "string" ? got.tag.toLowerCase() : "";
  if (isText && tagLc && (CONTAINER_TAGS.has(tagLc) || tagLc === "div") && m.textFrom === undefined) typographyOn.set(String(spec.nodeId), tagLc);
  const table = got.tag && TABLE_TAGS.has(String(got.tag).toLowerCase());
  // (in a capture check the control is the element the frame was made from: its box, paint and border are the frame's)
  // (as is a picture, and an inline element with a box of its own: the frame has the very box the page gives it)
  const captured = cx.expectation.capture === true && rawMatch === "tag";
  const onLeaf = !!(CONTAINER_TYPES.has(spec.type) && got.tag && LEAF_TAGS.has(String(got.tag).toLowerCase())) && !captured && !cx.controls.has(String(spec.nodeId));
  // an exported asset built as the <img>/<svg> it was exported to: that leaf IS the node (its box is measured)
  const assetLeaf = onLeaf && spec.asset === true && (tagLc === "img" || tagLc === "svg");
  const leafWhy = assetLeaf ? `this ${spec.type} is an exported asset built as an <${String(got.tag).toLowerCase()}>: only its box is measured — the rest is drawn inside the asset file`
    : onLeaf ? `this ${spec.type}'s id sits on a leaf <${String(got.tag).toLowerCase()}> inside the element that implements it (a ...rest spread?) — tag and measure the container` : "";
  const rowTag = ROW_TAGS.has(tagLc);
  const inline = CONTAINER_TYPES.has(spec.type) && typeof got.display === "string" && got.display.trim() === "inline" && !captured;
  // copy that differs renders a different width (and a centred/right-aligned start) — judge the copy first
  // (the RENDERED strings — the same rule as the copy compare below)
  const textDiffers = isText && spec.text !== undefined && typeof got.text === "string" && !renderedText(spec.text, spec.textCase, got.text, got.textTransform, cx.expectation.capture === true ? normText : (t) => normText(dropNoWidth(t))).same;
  const firstDelta = deltas.length; // this node's deltas: deltas.slice(firstDelta) (the caps below)
  // (a design's ink that holds the wide spaces of its lines: where its letters are)
  const letters = isText && cx.expectation.capture !== true && spec.text !== undefined ? lettersOf(spec, designBreaks(String(spec.text)), isTextLines(got.textLines) ? got.textLines : undefined, tb) : spec, wideInk = letters === "unread";
  return { spec: letters === "unread" ? spec : letters, wideInk, looks: isText ? readLooks(cx, spec, got, state !== undefined && measuredIn === "rest") : null, m, matchedBy, rawMatch, base, got, measuredIn, state, st, um, gapNull, zeroAtRest, stateWhy, isText, container, tb, tagLc, table, onLeaf, assetLeaf, leafWhy, rowTag, inline, textDiffers, firstDelta };
}
// ---------------------------------------------------------------- the properties (verify-shared.ts PROPERTIES)
//
// Every property of a measured node, in CHECK_ORDER. Each stated shape is read (readShape), counted, judged against the
// element rules it is subject to (RULE), passed through ONE admissibility pass (admit — not reported, null, unreadable,
// impossible, each worded once below), then compared by its kind (COMPARE).

/** each spec value's shapes, in table order (a variant before the shape it replaces) */
const SHAPES_OF = new Map<string, Array<{ p: Property; s: PropertyShape }>>();
for (const p of PROPERTIES) for (const s of p.shapes) getOrInit(SHAPES_OF, s.spec, () => []).push({ p, s });
/** the admissibility pass's words */
const ABSENT = "the probe did not report this property";
const NEGATIVE = "CSS cannot make it negative";
const unreadable = (shown: string, as: string): string => `could not read '${shown}' as ${as}`;
const impossible = (shown: string, noun: string, range = NEGATIVE): string => `${shown} is impossible for ${noun} (${range})`;
/** a value no element can have, listed as not measured (with the likely cause for a one-value length) */
const artefact = (claim: string, hint = ""): string => `${claim} — a measuring artefact${hint}; not compared`;
const ACROSS = " (children not laid out in one line, or rows read across columns?)";
/** a measured value as a gap row quotes it: a string as written, anything else as JSON */
const quoted = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));
// the element rules' words
const TR_PADDING_WHY = "a table row's padding lives on its cells — report the first/last cell's padding under this id";
const TEXT_DIFFERS_WHY = "the text differs from the design's, so its width (and a centred or right-aligned start) does too — compared once the copy matches";
const TEXT_BOX_WHY = "report textBox {x,w} — a Range over the text's characters; a TEXT's x/width are never read off its element's box";
/** a TEXT node's id on an element whose box is not the text's (a padded element, a <td>, a <button>) */
const onContainer = (got: MeasuredStyles): string => `this TEXT node's id sits on a <${got.tag || "container"}>${Array.isArray(got.padding) && got.padding.some((v) => (cssPx(v) ?? 0) > 0) ? " with padding" : ""}, ` +
  "whose box is not the text's";

/** The shapes a spec states, in CHECK_ORDER: each spec value once — a variant (a TEXT's ink width) instead of the shape after it. */
function statedShapes(spec: VerifySpec, isText: boolean): Array<{ p: Property; s: PropertyShape; want: JsonValue }> {
  const out: Array<{ p: Property; s: PropertyShape; want: JsonValue }> = [];
  for (const key of CHECK_ORDER) {
    const want = spec[key];
    if (want === undefined) continue;
    const hit = SHAPES_OF.get(key)?.find(({ s }) => !(s.when === "textInk" && !(isText && spec.widthFrom === "renderBox")));
    if (hit) out.push({ ...hit, want });
  }
  return out;
}
/** A shape's measured value, where it was read and the keys whose `unmeasured` reasons explain a null. */
interface Read { val: JsonValue | undefined; present: boolean; nullKeys: string[] }
function readShape(n: NodeCtx, s: PropertyShape): Read {
  const { got, isText, tb } = n;
  const own: JsonValue | undefined = got[s.measured];
  // a TEXT's x/width come ONLY from textBox (a Range over its characters) — never its element's box,
  // which a flex-1 <span> or a padded cell stretches past the words
  if (s.read === "textBox" && isText) {
    const val = tb ? (s.spec === "x" ? tb.x : tb.w) : got.textBox === null ? null : undefined;
    return { val, present: val !== undefined, nullKeys: ["textBox", s.measured] };
  }
  // gapVisual wins when it holds a value; the shipped probe sends every key, so a null gapVisual (not a
  // table) must not hide a measured gap.
  if (s.read === "gapVisual" && got.gapVisual !== undefined && (got.gapVisual !== null || own == null)) return { val: got.gapVisual, present: true, nullKeys: ["gapVisual", "gap"] };
  return { val: own, present: own !== undefined, nullKeys: [s.measured] };
}
/** one stated shape, where it is read: the comparer's inputs */
interface At { cx: CompareCtx; n: NodeCtx; p: Property; s: PropertyShape; r: Read }
const gapped = ({ cx, n, s }: At, why: string, absent = false): true => { cx.gap(n.spec, s.label, why, absent); return true; };
/** The element rules: true when the shape is not this element's to show (listed as not measured — or, a TEXT's Range
 *  height, skipped). */
const RULE: Readonly<Record<Rule, (a: At) => boolean>> = {
  // (opacity too — hover-revealed content reads 0 at rest; any layer inside a drawn state, not only the owner)
  drawnState: (a) => !!a.n.state && a.n.measuredIn === "rest" && !!a.n.spec.drawnStateOwn && gapped(a, a.n.stateWhy),
  revealed: (a) => !!a.n.state && a.n.measuredIn === "rest" && gapped(a, a.n.stateWhy),
  tableRow: (a) => a.n.tagLc === "tr" && gapped(a, TR_PADDING_WHY),
  leaf: (a) => a.n.onLeaf && !(a.n.assetLeaf && a.p.box) && gapped(a, a.n.leafWhy),
  inline: (a) => a.n.inline && !(a.n.assetLeaf && a.p.box) && gapped(a, inlineWhy(a.n.tagLc)),
  rowTag: (a) => a.n.rowTag && gapped(a, ROW_RADIUS_WHY),
  textDiffers: (a) => a.n.isText && a.s.read === "textBox" && a.n.textDiffers && gapped(a, TEXT_DIFFERS_WHY),
  textBoxAbsent: (a) => a.n.isText && a.s.read === "textBox" && a.r.val === undefined && gapped(a, TEXT_BOX_WHY, true),
  textOnContainer: (a) => {
    const { n, s } = a;
    if (!(n.isText && n.container && !n.tb && s.read !== "textBox")) return false;
    if (n.got.textBox === null && s.spec !== "height") { n.gapNull(s.label, ["textBox"]); return true; }
    return gapped(a, `${onContainer(n.got)} — report textBox (a Range over the text) instead`);
  },
  boxOnContainer: (a) => a.n.container && gapped(a, `${onContainer(a.n.got)} — tag the text's own element to have its fixed box width compared`),
  textHeight: (a) => a.n.isText && !!a.n.tb && a.s.spec === "height", // a Range's height is the font's content area, not the line box
  tableGap: (a) => {
    const { n, s } = a;
    if (!(n.table && n.got.gapVisual == null)) return false;
    if (n.got.gapVisual === null) { n.gapNull(s.label, ["gapVisual"]); return true; }
    return gapped(a, `the element is a <${n.got.tag}>, which spaces rows with border-spacing, not gap — report gapVisual (the distance between consecutive rows)`);
  },
};
/** The value admitted for comparison: as read (a normalised or string value), a px number, or four corners/sides. */
interface Admitted { v: JsonValue; four: [number, number, number, number] | null }
/** The admissibility pass, the same for every shape: the value not reported, null, unreadable as its shape, or one CSS
 *  cannot produce is listed as not measured (with that reason) — never compared. */
function admit(a: At, want: JsonValue): Admitted | null {
  const { cx, n, p, s, r } = a;
  const { spec, got } = n;
  const val = r.val;
  if (val === undefined) {
    if (p.optional) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: s.absentWhy ?? ABSENT });
    else if (s.absent === "unlisted") cx.absentGaps.add(`${spec.nodeId}\u0000${s.label}`);
    else gapped(a, s.absentWhy ?? ABSENT, true);
    return null;
  }
  // a null is the probe saying "I could not read this" — listed as not measured with its reason, never compared
  if (val === null || (s.parse !== "string" && Array.isArray(val) && val.includes(null))) { n.gapNull(s.label, r.nullKeys, s.nullWhy); return null; }
  if (s.parse === "corners" || s.parse === "sides") {
    const four = s.parse === "corners" ? radiusCorners(val) : fourSides(val);
    if (!four) { gapped(a, unreadable(JSON.stringify(val), s.as ?? s.label)); return null; }
    if (four.some((v) => v < 0)) { gapped(a, artefact(impossible(JSON.stringify(val), s.noun ?? s.label))); return null; }
    return { v: val, four };
  }
  // A measured value the normaliser cannot read (fontWeight "bolder", an object) is not measured — never
  // "cannot be known, so no mismatch" (that allowance is for the spec side only).
  if (s.parse === "norm" && p.norm && (p.norm(val) == null || (typeof val !== "string" && typeof val !== "number"))) { gapped(a, unreadable(quoted(val), s.label)); return null; }
  if (s.parse !== "px") return { v: val, four: null };
  // A length reads a number or a px string — the delta then carries the number, so the report never prints "28pxpx".
  // `letter-spacing: normal` is 0, and `gap: normal` is 0 in flex and grid (the only layouts it applies to; without
  // `display` it is unknown); any other keyword, unit or shape is not a px value and is listed as not measured.
  const flexOrGrid = typeof got.display === "string" && /(^|-)(flex|grid)$/.test(got.display.trim());
  const x = val === "normal" && (s.spec === "letterSpacing" || (s.spec === "gap" && flexOrGrid)) ? 0 : cssPx(val);
  if (x === null) {
    const kw = val !== "normal" ? "" : s.spec === "gap" ? " (0 in flex/grid, not applicable in block layout — report display, or a number)" : " (its px value depends on the font's metrics)";
    gapped(a, unreadable(quoted(val), `a px number${kw}`));
    return null;
  }
  const box = Math.max(cssPx(got.width) ?? 0, cssPx(got.height) ?? 0);
  const visual = s.spec === "gap" && r.nullKeys[0] === "gapVisual";
  // (a negative design gap — overlapping avatars — may render as a negative distance; a computed CSS gap
  // is a real value, so only a rendered distance, gapVisual, is bounded by the element's box)
  const why = s.nonNegative && x < 0 && !(s.spec === "gap" && num(want) && want < 0) ? impossible(String(r2(x)), s.label)
    : s.spec === "opacity" && x > 1 ? impossible(String(r2(x)), "opacity", "0 to 1")
    : visual && box > 0 && x > box ? `${r2(x)}px is larger than the element measured (${r2(box)}px)`
    : null;
  if (!why) return { v: x, four: null };
  // a rendered distance (gapVisual) that is an artefact does not hide a readable computed gap
  const cssGap = visual && !n.table ? cssPx(got.gap) : null;
  if (cssGap !== null && cssGap >= 0) return { v: cssGap, four: null };
  gapped(a, artefact(why, ACROSS));
  return null;
}
/** every stated property of a measured node: counted, its element rules, admitted, compared */
function checkProperties(cx: CompareCtx, n: NodeCtx): void {
  const evenedOut = fadesAround(cx, n);
  for (const { p, s, want } of statedShapes(n.spec, n.isText)) {
    // Elements whose paint is pixels (an <img src="icon.svg">): the SVG's fill is unverifiable by this method, never not measured.
    if (p.pixels && (PIXEL_TAGS.has(n.tagLc) || n.m.fillSource === "img")) {
      cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: s.label, expected: want,
        why: `drawn by an <${PIXEL_TAGS.has(n.tagLc) ? n.tagLc : "img"}>: its paint is pixels, not a CSS property — the SVG's own fill cannot be read from the element's computed style` });
      continue;
    }
    // A control that never shows a ::placeholder (an <input type="date">): the colour of the hint on screen is not readable here.
    // (its null, in the state measured: a date input that turns into a text one on focus shows a placeholder there)
    if (p.key === "placeholderColor" && n.got.placeholderSource === "none" && n.got.placeholderColor === null) {
      cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: s.label, expected: want,
        why: `${n.um.placeholderColor ?? "this control never shows a placeholder"} — check the hint's colour by eye` });
      continue;
    }
    // (its parts are not in an expectation of an older version: the verdict's reason)
    if (cx.outdated.has(n.spec.nodeId) && (p.typography || s.spec === "color" || s.spec === "opacity")) {
      cx.tally(s.census, n.got[s.measured] !== undefined);
      cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: s.label, expected: want, why: "the expectation was written by an older version, which has only the first part of a text in several styles \u2014 run verify-screen --expect again" });
      continue;
    }
    if (s.spec === "lineHeight" && n.looks?.letters[0] && num(n.looks.letters[0].have.lineHeight) && linesWrong(n, n.looks).get(n.looks.letters[0]) !== null) { cx.tally(s.census, n.got[s.measured] !== undefined); cx.fieldsChecked++; continue; }
    // (a text judged letter by letter: compareLooks)
    if (n.looks && (s.spec === "color" || s.spec === "fontSize" || s.spec === "fontWeight")) { cx.tally(s.census, n.got[s.measured] !== undefined); continue; }
    const a: At = { cx, n, p, s, r: readShape(n, s) };
    cx.tally(s.census, a.r.present);
    if (RULES.some((rule) => p.applies.includes(rule) && RULE[rule](a))) continue;
    const v = admit(a, want);
    if (v && s.spec === "opacity" && (evenedOut || (n.looks !== null && n.looks.kind !== "own"))) { cx.fieldsChecked++; continue; }
    if (v) COMPARE[s.compare](a, want, v);
  }
  // A layer that paints nothing itself states no opacity (the export leaves out 1): built see-through, it fades all it holds.
  // (Not a native control: one at opacity 0 lies over the control drawn for it.)
  const seen = n.spec.opacity === undefined && n.spec.unseen !== true && !n.isText && !/^(input|select|textarea)$/.test(n.tagLc) && !(n.state && n.measuredIn === "rest") ? cssPx(n.got.opacity) : null;
  // (an exported file may hold the layer's own opacity already: then 1 is right too)
  const full = n.spec.assetOpacity ?? 1;
  if (seen !== null && seen >= 0 && 1 - seen > TOLERANCE.opacity && Math.abs(full - seen) > TOLERANCE.opacity && !evenedOut) {
    cx.fieldsChecked++;
    cx.push(n.spec, "opacity", "medium", { want: full, got: seen, delta: Number(Math.abs(full - seen).toFixed(3)) }, { note: full === 1 ? "the design draws this layer fully opaque; everything in it is faded" : "the design fades this layer to another opacity", ...matchedByOf(n) });
  }
}

// ---------------------------------------------------------------- see-through surroundings
//
// A layer is as faded as everything around it. Between a measured layer and the nearest measured layer it sits in (judged on
// its own row) the page may have see-through elements the design has no layer for, or a layer without a row
// (expectation.wrappers); the design may have faded layers the page has no element for. The two products are compared, and one
// see-through element is one finding however many layers it fades.

/** a layer's surroundings on both sides: `by` the page's see-through elements, `ids` the design's faded layers, `chain` all of the design's */
interface Surroundings { of: Pick<VerifySpec, "nodeId" | "name" | "path">; by: Around[]; ids: string[]; chain: string[] }
/** `holds`: the outermost layer without a row that is in it, around the one measured */
type Around = Fader & { holds?: string;
  /** no element of its own: the measured layer it sits in on the page, which the design does not have around it */
  astray?: string };
const near = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCE.opacity;
const pageFade = (by: readonly Fader[]): number => by.reduce((p, f) => p * f.opacity, 1);
const designFade = (cx: CompareCtx, ids: readonly string[]): number => ids.reduce((p, id) => p * (cx.designOpacity.get(id) ?? 1), 1);
/** probe-page's Fades, as the measured file holds it */
const isFades = (x: unknown): x is Fades => isJsonObject(x) && (x.in === null || typeof x.in === "string") && Array.isArray(x.by)
  && x.by.every((f: unknown) => isJsonObject(f) && typeof f.path === "string" && typeof f.tag === "string" && num(f.opacity) && f.opacity >= 0 && f.opacity <= 1);
function designOpacities(e: Expectation): Map<string, number> {
  return new Map([...(e.nodes || []).map((s) => [s.nodeId, s.opacity ?? s.assetOpacity ?? 1] as const), ...wrappersOf(e).map((w) => [w.nodeId, num(w.opacity) ? w.opacity : 1] as const)]);
}
/** the measured layers without a row that paint nothing: only what they hold shows how see-through they are */
function bareWrappers(e: Expectation, measured: VerifyMeasured): Map<string, MeasuredWrapper> {
  const paints = new Map(wrappersOf(e).map((w) => [w.nodeId, w.paints === true]));
  return new Map((Array.isArray(measured.wrappers) ? measured.wrappers : []).filter((m) => m && paints.get(m.nodeId) === false && num(m.opacity) && isFades(m.fades)).map((m) => [m.nodeId, m]));
}
const isControl = (x: unknown): x is MeasuredControl => isJsonObject(x) && typeof x.nodeId === "string" && typeof x.tag === "string" && (x.shows === null || typeof x.shows === "string") && Array.isArray(x.texts);
/** the form controls of a capture check (verify-probe --tags), by the layer each was made into */
const measuredControls = (measured: VerifyMeasured): Map<string, MeasuredControl> =>
  new Map((Array.isArray(measured.controls) ? measured.controls : []).filter(isControl).map((x) => [x.nodeId, x]));
/** A layer's surroundings past every such layer around it, up to one that is judged by itself: its opacity may as well be on a
 *  wrapper around it or on each layer in it. A text written into its element has that element's opacity as its own. */
function seenThrough(cx: CompareCtx, fades: Fades, looks: Looks | null = null): Omit<Fades, "by"> & { by: Around[] } {
  // (what fades a text inside its element is its letters' to say, where those are judged one by one)
  let { in: inside, shared } = fades, by: Around[] = looks ? fades.by.filter((f) => !f.inner) : fades.by;
  const passed = new Set<string>(); // (a hand-written file may name them in a ring)
  for (;;) {
    const w = inside === null || passed.has(inside) ? undefined : cx.bareWrappers.get(inside);
    if (!w) break;
    passed.add(w.nodeId);
    cx.holding.add(w.nodeId);
    by = [...by, ...(shared || w.opacity >= 1 ? [] : [{ path: w.path, tag: w.tag, opacity: w.opacity, dt: w.nodeId }]), ...w.fades.by.map((f) => ({ ...f, holds: w.nodeId }))];
    inside = w.fades.in; shared = undefined;
  }
  return { in: inside, by: [...by], ...ifDefined("shared", shared) };
}
/** the layers of the design around one, nearest first, its frame last */
function designChain(cx: CompareCtx, l: Pick<VerifySpec, "nodeId" | "ancestorIds" | "frameId">): string[] {
  const root = l.frameId ?? cx.expectation.frame?.nodeId;
  return [...(l.ancestorIds ?? []), ...(root !== undefined && root !== l.nodeId ? [root] : [])];
}
/** the layers judged by themselves around one that sits in the measured layer `inside`: that one, and what is around it */
function judgedAround(cx: CompareCtx, inside: string | null): string[] {
  const holder = inside === null ? undefined : cx.specById.get(inside) ?? cx.wrappers.get(inside);
  return holder ? [holder.nodeId, ...designChain(cx, holder)] : [];
}
const fadedIds = (cx: CompareCtx, ids: string[], judged: readonly string[]): string[] => ids.filter((id) => !judged.includes(id) && (cx.designOpacity.get(id) ?? 1) !== 1);
/** Is a measured layer as faded as designed — by itself, or with the elements around it — in `state` (at rest, when it was read
 *  at rest only)? One that was not measured counts as designed. */
function asDrawn(cx: CompareCtx, id: string, state: string): boolean {
  const m = cx.byId.get(id), l = cx.specById.get(id), want = cx.designOpacity.get(id) ?? 1;
  if (!m || !l) return true;
  const st: MeasuredStyles = (state === "rest" ? undefined : m.states?.[state]) ?? m, s = isJsonObject(st.styles) ? st.styles : st, at = cssPx(s.opacity);
  if (at === null || near(at, want)) return at !== null;
  if (!isFades(s.fades)) return false;
  const { in: inside, by } = seenThrough(cx, s.fades);
  return near(at * pageFade(by), want * designFade(cx, fadedIds(cx, designChain(cx, l), judgedAround(cx, inside))));
}
/** Notes a layer's surroundings, the page's against the design's. True: they fade it otherwise than designed, and its own opacity
 *  makes up for it (the design's group is at 50%, the build faded what is in it) — as faded as designed, so neither is a finding. */
function surroundings(cx: CompareCtx, l: VerifySpec | VerifyWrapper, read: Fades, own: { want: number; got: number } | null, state = "rest", looks: Looks | null = null): boolean {
  const { in: inside, by } = seenThrough(cx, read, looks), chain = designChain(cx, l);
  for (const id of [l.nodeId, ...chain]) cx.fadeRead.add(id);
  // what the measured layer it sits in is, or sits in, itself is judged there
  const judged = judgedAround(cx, inside), ids = fadedIds(cx, chain, judged);
  // …but the design may not have it in there: then what fades that one fades this one too, undesigned. (Only where it is as faded
  // as designed: otherwise that is a finding of its own.)
  for (const id of judged.filter((x) => !chain.includes(x) && x !== l.nodeId)) {
    const opacity = cx.designOpacity.get(id) ?? 1;
    if (opacity < 1 && asDrawn(cx, id, state)) by.push({ path: `layer ${id}`, tag: "", opacity, astray: id });
  }
  const want = designFade(cx, ids), got = pageFade(by);
  if (!near(want, got) && own && near(want * own.want, got * own.got)) return true;
  if (ids.length || by.length) cx.faded.push({ of: l, by, ids, chain });
  return false;
}
/** a measured layer's surroundings; true when its own opacity is not to be compared (surroundings, or a text that is written into another
 *  layer's element, which is judged for both) */
function fadesAround(cx: CompareCtx, n: NodeCtx): boolean {
  const { spec, got } = n;
  if (cx.expectation.wrappers === undefined || spec.unseen || cx.outdated.has(spec.nodeId)) return false;
  // (a layer without a row around one drawn in a state is judged with it, in that state: at rest it may be waiting for the hover)
  if (n.state && isFades(n.base.fades)) seenThrough(cx, n.base.fades);
  if (!isFades(got.fades) || (n.state && n.measuredIn === "rest")) return false;
  const control = /^(input|select|textarea)$/.test(n.tagLc), at = cssPx(got.opacity), want = spec.opacity ?? spec.assetOpacity ?? 1;
  if (got.fades.shared && !cx.bareWrappers.has(got.fades.in ?? "")) {
    surroundings(cx, spec, got.fades, null, n.measuredIn, n.looks);
    return want === 1 && !(control && cx.specById.get(got.fades.in ?? "")?.opacity === undefined);
  }
  // (a text's colour can be as see-through as what is around it is not: they are judged together)
  const evened = surroundings(cx, spec, got.fades, at === null || at < 0 || (control && spec.opacity === undefined) ? null : n.looks?.even ?? { want, got: at }, n.measuredIn, n.looks);
  if (evened && n.looks?.even) n.looks.kind = "right";
  return evened;
}
/** The findings: the layers without a row that are see-through themselves, then what fades the measured layers from around. */
function fadedRows(cx: CompareCtx): void {
  const { wrappers } = cx;
  const finding = (of: Surroundings["of"], field: string, want: number, got: number, note: string): void => {
    cx.fieldsChecked++;
    const r3 = (v: number): number => Number(v.toFixed(3));
    cx.push(of, field, "medium", { want: r3(want), got: r3(got), delta: r3(Math.abs(want - got)) }, { note });
  };
  // (the inner ones first: they mark the ones they are in as judged through them)
  for (const m of Array.isArray(cx.measured.wrappers) ? [...cx.measured.wrappers].reverse() : []) {
    const w = m && wrappers.get(m.nodeId);
    // (what it holds was measured: judged there)
    if (!w || cx.hiddenSet.has(m.nodeId) || cx.holding.has(m.nodeId) || !num(m.opacity) || !isFades(m.fades)) continue;
    const want = w.opacity ?? 1, own = /^(input|select|textarea)$/.test(m.tag) ? null : { want, got: m.opacity };
    if (surroundings(cx, w, m.fades, own) || !own) continue;
    cx.fadeRead.add(w.nodeId);
    if (near(want, m.opacity)) cx.fieldsChecked++;
    else finding(w, "opacity", want, m.opacity, want === 1 ? "the design draws this layer fully opaque; everything in it is faded" : "it fades everything in it");
  }
  // What is right on both sides is settled; then the fewest surroundings first: what is settled or reported there is taken out of
  // the ones further in.
  const told = { by: new Set<string>(), ids: new Set<string>() }, asDesigned = (s: Surroundings): boolean => near(designFade(cx, s.ids), pageFade(s.by));
  // A design layer found with its own element is judged against that one first, once, and leaves both sides.
  const designed = (f: Around): number => cx.designOpacity.get(f.dt ?? "") ?? 1;
  const faded = cx.faded.map((s): Surroundings => {
    const all = s.by.filter((f) => f.dt !== undefined && s.ids.includes(f.dt)), own = asDesigned(s) ? all.filter((f) => near(f.opacity, designed(f))) : all;
    for (const f of own) if (!near(f.opacity, designed(f)) && !told.by.has(f.path)) {
      told.by.add(f.path);
      finding(wrappers.get(f.dt ?? "") ?? s.of, "opacity", designed(f), f.opacity, `what is in this layer is not as see-through as designed — on the page <${f.tag}> (${f.path})`);
    }
    return own.length ? { ...s, by: s.by.filter((f) => !own.includes(f)), ids: s.ids.filter((id) => !own.some((f) => f.dt === id)) } : s;
  });
  const right = faded.filter(asDesigned);
  for (const s of faded.filter((x) => !asDesigned(x)).sort((a, b) => a.by.length + a.ids.length - b.by.length - b.ids.length)) {
    let { by, ids } = s;
    for (const r of right) if (r.by.every((f) => by.some((x) => x.path === f.path)) && r.ids.every((id) => ids.includes(id))) {
      by = by.filter((f) => !r.by.some((x) => x.path === f.path)); ids = ids.filter((id) => !r.ids.includes(id));
    }
    by = by.filter((f) => !told.by.has(f.path)); ids = ids.filter((id) => !told.ids.has(id));
    const want = designFade(cx, ids), got = pageFade(by);
    if (near(want, got)) { if (by.length || ids.length) right.push({ ...s, by, ids }); continue; }
    for (const f of by) told.by.add(f.path);
    for (const id of ids) told.ids.add(id);
    // named by the design's layer without a row, when there is one; else by the first layer it fades
    // (one the design does not have around it is not to blame: the layer in it is)
    const around = (id: string | undefined): VerifyWrapper | undefined => (id !== undefined && s.chain.includes(id) ? wrappers.get(id) : undefined);
    const layer = [...by.map((f) => f.dt), ...ids].map(around).find((w) => w !== undefined);
    const of = layer ?? around(by[0]?.holds) ?? s.of;
    const inIt = faded.filter((o) => o !== s && !asDesigned(o) && (by.length ? o.by.some((f) => by.some((x) => x.path === f.path)) : o.ids.some((id) => ids.includes(id)))).length;
    const more = inIt ? ` (and ${inIt} more)` : "", nameOf = (id: string): string => `${(cx.specById.get(id) ?? wrappers.get(id))?.name ?? id} (${id})`;
    const page = by.map((f) => f.astray !== undefined ? `it sits in ${nameOf(f.astray)} at opacity ${f.opacity}, which the design does not have around it` : `<${f.tag}> at opacity ${f.opacity} (${f.path})`).join(", ");
    const design = ids.map((id) => `${nameOf(id)} at ${cx.designOpacity.get(id) ?? 1}`).join(", ");
    finding(of, layer ? "opacity" : "opacity (inherited)", want, got,
      `${layer ? `what is in this layer is not as see-through as designed: '${s.of.name}'${more}` : `not this layer's own opacity: it${more} is faded by what is around it`} — on the page ${page || "nothing around it is see-through"}; in the design ${design || "nothing is"}`);
  }
}

/** how much two inks of the same letters in the same font can differ, px */
const INK_SAME = 0.5;
/** a finding's matchedBy, when the node was not found by its own id */
const matchedByOf = (n: NodeCtx): Partial<VerifyDelta> => ifDefined("matchedBy", n.matchedBy !== "id" ? n.matchedBy || undefined : undefined);
/**
 * A cell's side in a `border-collapse: collapse` table (styles.sharedEdges): the edge is ONE line, whichever of the two cells,
 * their rows or their row groups the design gave the stroke to. So the line on screen is judged against the widest of those
 * designed strokes, across every cell on that edge. A row's side in any table is judged the same way: its cells draw it. null: nobody shares the edge — the cell's own width decides. "ok": as designed, or the cell across
 * reports the difference on its own side. "unknown": the edge could not be worked out, or it shows a line this cell does not
 * state beside a cell that is no node of the design. Else the difference.
 */
function sharedLine(cx: CompareCtx, n: NodeCtx, i: number, want: number, have: number, tol: number): "ok" | "unknown" | { want: number; got: number } | null {
  const across = isSharedEdges(n.got.sharedEdges) ? n.got.sharedEdges[i] ?? [] : [];
  if (!across.length) return null;
  const ownRight = Math.abs(drawnStroke(want, false).want - have) <= tol;
  const stylesOf = (other: VerifySpec | undefined): MeasuredStyles | undefined => { const m = other ? cx.byId.get(String(other.nodeId)) : undefined; return m ? m.styles || m : undefined; };
  // does the cell across judge this very line itself? Side by side, on a border of its own, both seen at rest
  const reports = (other: VerifySpec | undefined): boolean => {
    const s = other?.borderWidths && other.drawnState === undefined && n.measuredIn === "rest" ? stylesOf(other) : undefined;
    return !!s && !isRing(s) && Array.isArray(s.borderWidths) && isSharedEdges(s.sharedEdges);
  };
  let unknown = false;
  /** the stroke a row, a group or (for a row) a cell on this same edge is designed with. An untagged one is taken for the
   *  nearest layer around the cell on its side of the edge. */
  const partOf = (p: SharedParty, other: VerifySpec | undefined, line: number): number => {
    // an untagged table's border may be any wrapper's in the design
    if (p.table && p.dt === null) return (n.spec.ancestorIds ?? []).map((id) => cx.specById.get(id)).map((s) => s?.borderWidths?.[p.side] ?? s?.borderWidth ?? 0).find((w) => w > 0 && Math.abs(drawnStroke(w, false).want - line) <= tol) ?? 0;
    const near = p.dt ?? (p.side === i ? n.spec : other)?.ancestorIds?.[0];
    const s = near === undefined ? undefined : cx.specById.get(near);
    return isRing(stylesOf(s) ?? {}) ? 0 : s?.borderWidths?.[p.side] ?? s?.borderWidth ?? 0;
  };
  for (const { dt, line, outer, by, row } of across) {
    if (line === null) { unknown = true; continue; }
    const other = dt === null ? undefined : cx.specById.get(dt);
    // (a cell across that draws its stroke as a ring draws it inside its own box, and is judged there: not on this line)
    const theirs = isRing(stylesOf(other) ?? {}) ? 0 : other?.borderWidths?.[(i + 2) % 4] ?? other?.borderWidth ?? 0;
    const designed = drawnStroke(Math.max(want, theirs, ...(by ?? []).map((p) => partOf(p, other, line))), false).want;
    if (Math.abs(designed - line) <= tol) continue;
    // an untagged table's own border, no layer of the design that this cell can answer for
    if (want === 0 && (by ?? []).some((p) => p.table && p.dt === null)) { unknown = true; continue; }
    // the missing line is another part's (its row's, or a row's cell's), which reports it itself
    if (ownRight && line < designed && Math.max(want, theirs) < designed && (by ?? []).some((p) => p.dt !== null && partOf(p, other, line) > Math.max(want, theirs) && (p.table ? cx.byId.has(p.dt) : reports(cx.specById.get(p.dt))))) continue;
    // this cell's own border is right and still shows (the cell across did not remove it): the difference is the other's
    if (!row && ownRight && line >= have && reports(other)) continue;
    // drawn from across the edge by something that is no node of the design
    if (!other && !outer && want === 0 && (!row || (by ?? []).every((p) => p.side !== i || p.dt !== null))) { unknown = true; continue; }
    return { want: designed, got: line };
  }
  return unknown ? "unknown" : "ok";
}
/** A captured row's line, where a cell that spans two rows covers a part of it: right when it is drawn as designed elsewhere
 *  along the row. */
const spannedLine = (cx: CompareCtx, n: NodeCtx, i: number, want: number, tol: number): boolean =>
  cx.expectation.capture === true && n.tagLc === "tr" && isSharedEdges(n.got.sharedEdges) && (n.got.sharedEdges[i] ?? []).some((e) => e.line !== null && Math.abs(e.line - want) <= tol) && (n.got.sharedEdges[i] ?? []).some((e) => e.line === 0);
/** The stack names the design's family first: is the text drawn with it? A web font that did not load is a delta (every
 *  visitor sees the fallback); one the page does not declare and this machine lacks may be a system font of another
 *  platform, so it is unverifiable — one row per family, however many texts use it — and the verdict is no pass (verdictOf): nothing that depends on
 *  the letters could be compared. */
function fontAsDrawn(cx: CompareCtx, n: NodeCtx, s: PropertyShape, want: JsonValue): void {
  if (notDrawn(cx, n, s.label, s.label, want, n.got.fontDrawn)) cx.fieldsChecked--; // the stack is right; what is drawn is not known to be
}
/** …and are its later parts that the design has in another family drawn with that? */
function partFonts(cx: CompareCtx, n: NodeCtx): void {
  const parts: unknown = n.got.partFonts;
  if (cx.expectation.capture === true || !Array.isArray(parts)) return;
  for (const p of parts) if (isJsonObject(p) && typeof p.want === "string") {
    const text = n.spec.runs?.find((r) => normFamily(r.family) === normFamily(p.want))?.text.trim().slice(0, 40) ?? "";
    notDrawn(cx, n, "font-family", `font-family of '${text}'`, p.want, p.drawn);
  }
}
/** a row, or (true) listed as not drawn with it (`label`) */
function notDrawn(cx: CompareCtx, n: NodeCtx, label: string, field: string, want: JsonValue, fd: unknown): boolean {
  if (!isJsonObject(fd) || typeof fd.family !== "string") return false;
  if (fd.why === "failed") {
    cx.push(n.spec, field, "medium", { want, got: fd.family, delta: null }, { note: "the CSS names the designed font first, but its @font-face file did not load, so the text is drawn with another", ...matchedByOf(n) });
    return false;
  }
  if (fd.why !== "loading" && fd.why !== "missing") return false;
  const fine: FontDrawn["fine"] = fd.fine === "signs" || fd.fine === "system" ? fd.fine : undefined, key = `${normFamily(want)}\u0000${fine ?? fd.why}`, row = cx.fontsNotDrawn.get(key), drawn = fd.family.split(", ");
  if (row) { row.more++; for (const f of drawn) row.drawn.add(f); }
  else cx.fontsNotDrawn.set(key, { spec: n.spec, label, want, drawn: new Set(drawn), why: fd.why, ...ifDefined("fine", fine), more: 0 });
  return true;
}
/** Can the letters of another font than the design's make this difference in a text's width, or (`across`: how much of the room beside it is on its left)
 *  in where it starts? They can be wider or narrower, and wrap where the design's do not. They do not move a centred text's middle or a
 *  right-aligned one's end, do not make the box they wrap in narrower or wider, and neither join lines nor part words. */
function fontMakes(n: NodeCtx, across: number | null, want: number, have: number, signs = false): boolean {
  const { spec, got, tb } = n, lines = isTextLines(got.textLines) ? got.textLines : undefined;
  if (across !== null) {
    const inked = spec.positionFrom === "renderBox", wide = inked ? spec.widthFrom === "renderBox" ? spec.width : spec.inkWidth : spec.widthFrom ? undefined : spec.width;
    const at = inked && tb?.ink ? tb.ink : { x: have, w: tb?.w };
    // The design's middle or end: its letters', and that of the box they are set in, which an effect or a stroke around them does not move
    const ends = [...(num(wide) ? [{ x: want + wide * across, by: at }] : []), ...(num(spec.lineRoom) && num(spec.lineRoomX) ? [{ x: spec.lineRoomX + spec.lineRoom * across, by: { x: have, w: tb?.w } }] : [])];
    // (the room beside the outermost letters is each font's own: about a twentieth of their size)
    const near = (signs ? TOLERANCE.position / 2 : TOLERANCE.position) + (inked ? 0.05 * (spec.fontSize ?? 16) : 0), after = [0, num(tb?.after) ? tb.after * across : 0];
    return ends.some(({ x, by }) => {
      if (num(by.w)) { const off = by.x + by.w * across - x; return after.some((more) => Math.abs(off + more) <= near); }
      // (a hand-written measurement without a width: letters that start there would be so wide, and less than the box has room for)
      const w = (x - by.x) / across;
      return w > 0 && !(num(wide) && (w > 3 * wide || wide > 3 * w)) && !(num(spec.lineRoom) && w > spec.lineRoom - near);
    });
  }
  if ((isWordGaps(got.wordGaps) && got.wordGaps.length) || (got.wordSpacing !== undefined && cssPx(got.wordSpacing) !== 0)) return false;
  // (a letter spacing the design does not state is 0; a text in one style has no letters in another family)
  const spaced = (n.looks?.letters ?? []).filter((l) => l.have.letterSpacing !== undefined).map((l) => [l.want.letterSpacing ?? spec.letterSpacing ?? 0, l.have.letterSpacing ?? 0] as const), own = cssPx(got.letterSpacing);
  if ((spaced.length ? spaced : [[spec.letterSpacing ?? 0, own ?? 0] as const]).some(([a, b]) => Math.abs(a - b) > TOLERANCE.letterSpacing) || (!spec.runs && tb?.several && !signs)) return false;
  const breaks = (t: string): number => t.trim().split("\n").length;
  if (typeof got.text === "string" && breaks(got.text) !== breaks(designBreaks(String(spec.text)))) return false;
  const room = spec.lineRoom ?? (spec.widthFrom ? undefined : spec.width), wraps = lines?.last?.some((x) => x !== null) === true;
  if (num(room) && wraps && num(lines?.wrapIn) && lines.wrapIn < room - TOLERANCE.textInk) return false;
  if (num(room) && spec.lineRoom !== undefined && (wraps || spec.linesWrap) && have > room + TOLERANCE.textInk) return false;
  // (no font's letters are three times as wide as another's)
  return have <= 3 * want && want <= 3 * have;
}
/** …and the signs in it that its font does not hold (a star, an arrow), which are drawn with another in both? Only where the page's text is as wide as the
 *  design's is on this page with those signs: what else makes it wider or narrower (a margin, an icon, a spacing, a size) is a difference. */
function signsMake(n: NodeCtx, across: number | null, want: number, have: number, tol: number): boolean {
  const by = n.got.otherFont, w = n.tb?.w;
  if (!isOtherFont(by) || !num(w) || Math.abs(w - by.as) > SIGNS_SAME) return false;
  // (how wide the design's is, by where it starts)
  const wide = across === null ? want : by.as + (have - want) / across, off = tol / (across ?? 1);
  return wide >= by.from - off && wide <= by.to + off && fontMakes(n, across, want, have, true);
}
/** px a text can be off the width it is measured to have as designed: the browser's own rounding of its pieces, and of the export's letter spacing */
const SIGNS_SAME = 0.5;
const isOtherFont = (x: unknown): x is OtherFont => isJsonObject(x) && typeof x.family === "string" && [x.signs, x.as, x.from, x.to].every(num);
/** the fonts not drawn (fontAsDrawn), one unverifiable row per family */
function fontsNotDrawnRows(cx: CompareCtx): void {
  for (const f of cx.fontsNotDrawn.values()) cx.unverifiable.push({ nodeId: f.spec.nodeId, name: f.spec.name, field: f.label, expected: f.want,
    why: `the CSS names it first, but this text${f.more ? ` and ${f.more} more` : ""} ${f.more ? "are" : "is"} drawn with ${[...f.drawn].join(", ")}: ${f.why === "loading" ? "the web font was still loading when measured — measure again"
      : f.fine === "signs" ? "the machine that measured has that font, which does not hold these characters or goes by another name there — compare them by eye"
      : f.fine === "system" ? "the system's own cut of that font, which can be another version of it"
      : "the page declares no @font-face for it (did its font stylesheet load?) and the machine that measured has no such font — load the font, or check on one that has it"}` });
}
/** The comparers, one per kind: each counts what it checks and pushes its deltas. */
const COMPARE: Readonly<Record<CompareKind, (a: At, want: JsonValue, v: Admitted) => void>> = {
  /** one value against one (the stroke and radius as CSS draws them, a background through its painter) */
  field: ({ cx, n, p, s }, want0, { v, four }) => {
    const { spec, got, base, st, measuredIn } = n;
    cx.fieldsChecked++;
    let want: JsonValue = want0, have: JsonValue = v;
    let strokeNote: string | undefined;
    if (s.spec === "borderWidth" && typeof want0 === "number") {
      const ring = isRing(got);
      ({ want, note: strokeNote } = drawnStroke(want0, ring));
      // a ring drawn on the other side of the box than the design's stroke: noted, never a delta of its own
      if (ring && got.strokeAlign && spec.strokeAlign && spec.strokeAlign !== "center" && got.strokeAlign !== spec.strokeAlign)
        strokeNote = `read from a ${got.strokeFrom} ring ${got.strokeAlign === "center" ? "centred on the edge of" : got.strokeAlign} the box; the design's stroke is ${spec.strokeAlign}`;
    }
    if (s.spec === "borderRadius" && four) {
      // (a borderRadius spec is a number — expectNode writes it from the node's radius)
      if (typeof want === "number") want = designRadius(spec, want);
      const target = Number(want);
      // the four corners must all match a uniform design radius
      have = four.map((r) => builtRadius(spec, got, r)).reduce((acc, r) => (Math.abs(r - target) > Math.abs(acc - target) ? r : acc), builtRadius(spec, got, four[0]));
    }
    // a transparent element whose background another element paints (a hovered <tr> behind its
    // <td>, a same-box child) — the painted colour is the one the user sees. Only the probe's paintedBy says so; read
    // from the same pass as the background (a state's own, never the resting one).
    let paintNote: string | undefined;
    if (s.spec === "backgroundColor" && normColor(have) === "transparent" && normColor(want) !== "transparent") {
      const stBag: unknown = st ? st.styles || st : undefined;
      const pb: unknown = isJsonObject(stBag) && stBag.backgroundColor !== undefined ? stBag.paintedBy : base.paintedBy;
      if (isPaintedBy(pb)) {
        have = pb.backgroundColor;
        paintNote = pb.via === "child" ? `background painted by its same-box child <${pb.tag}> — the element itself is transparent`
          : `background painted by its <${pb.tag}>${pb.depth > 1 ? ` (${pb.depth} levels up)` : ""} — the element itself is transparent`;
        cx.paintedVia.push({ nodeId: spec.nodeId, how: `${pb.via === "child" ? "child" : "ancestor"} <${pb.tag}>` });
      }
    }
    let bad = compareField(p, s, want, have);
    // several fills built as layers: the lowest is this element's own (the ones on it are listed to check by eye) — not when
    // the probe saw nothing laid over it
    if (bad && (s.spec === "backgroundColor" || s.spec === "fill") && spec.paintUnder !== undefined && normColor(have) === normColor(spec.paintUnder) && got.layersOver !== false) bad = null;
    // a design value read off the glyphs' ink, measured from the text's start: right anywhere between the build's start and its ink
    const ink = n.isText ? n.tb?.ink : undefined, axisInk = s.spec === "x" && spec.positionFrom === "renderBox" ? ink?.x : s.spec === "width" && spec.widthFrom === "renderBox" ? ink?.w : undefined;
    if (bad && num(axisInk) && num(want) && num(have) && want >= Math.min(have, axisInk) - (s.tol ?? 0) && want <= Math.max(have, axisInk) + (s.tol ?? 0)) bad = null;
    // A box that hugs its words is whole pixels wide, now and then one more than they need: its letters are right where their ink is as wide. (Checked
    // on real exports: the ink of the same letters in the same font is the same in both to within 0.3px.)
    const inkRight = (shift: number): boolean => s.spec === "width" && n.isText && num(spec.inkWidth) && num(have) && (spec.inkLined === true || num(ink?.w)) && Math.abs(spec.inkWidth - (spec.inkLined === true ? have : ink?.w ?? 0) - shift) <= INK_SAME;
    if (bad && inkRight(0)) bad = null;
    // A browser centres a line, or sets it at the right, with the letter spacing after its last letter, and Figma without: the same letters stand so much further left
    const across = s.spec === "width" ? 1 : spec.align === "center" ? 0.5 : spec.align === "right" ? 1 : 0, spaced = s.spec === "x" && num(n.tb?.after) ? n.tb.after * across : 0;
    if (bad && spaced && cx.expectation.capture !== true && num(want) && num(have) && want >= Math.min(have, num(axisInk) ? axisInk : have) + spaced - (s.tol ?? 0) && want <= Math.max(have, num(axisInk) ? axisInk : have) + spaced + (s.tol ?? 0)) bad = null;
    // its box holds the spaces at the ends of its lines, which the page may make another way
    if (bad && n.isText && s.read === "textBox" && (s.spec === "x" || s.spec === "width") && isTextLines(got.textLines) && boxHolds(spec, designBreaks(String(spec.text)), fitBlocks(designBreaks(String(spec.text)), got.textLines, "").lines, { x: got.x, w: got.width, letters: n.tb?.w }, TOLERANCE.position, s.spec)) bad = null;
    // Widths the page's own font does not make: what is not known to be a difference is said so, and no more than that
    if (bad && n.isText && s.read === "textBox" && cx.expectation.capture !== true && num(want) && num(have)) {
      const fd: unknown = got.fontDrawn, more = num(n.tb?.exact) && num(n.tb.w) ? n.tb.exact - n.tb.w : 0;
      const byOwn = have + (s.spec === "width" ? more : -more * across), inkBy = num(axisInk) ? axisInk + byOwn - have : byOwn;
      const why = across && isJsonObject(fd) && (fd.why === "missing" || fd.why === "loading") && fontMakes(n, s.spec === "x" ? across : null, want, have) ? `the text is drawn with ${String(fd.family)}, as ${fd.why === "loading" ? "the web font was still loading when measured" : fd.fine === "signs" ? "the font the CSS names does not hold these characters, or goes by another name there" : fd.fine === "system" ? "the system's own cut of the font the CSS names" : "the machine that measured has not the font the CSS names"}`
        : across && isOtherFont(got.otherFont) && signsMake(n, s.spec === "x" ? across : null, want, have, s.tol ?? 0) ? `the text's font does not hold ${got.otherFont.signs === 1 ? "a sign" : "signs"} in it, drawn with ${got.otherFont.family} here and with a font of its own machine in Figma, which can be as much wider or narrower (the rest of the text is as wide as designed)`
        : across && more !== 0 && ((want >= Math.min(byOwn, inkBy) - (s.tol ?? 0) && want <= Math.max(byOwn, inkBy) + (s.tol ?? 0)) || inkRight(more)) ? `this browser draws the letters whole pixels wide (the machine's font hinting), and with their own widths it would be about ${r2(byOwn)}px`
        // (no more than the pixel that Figma's box can have too many)
        : s.spec === "width" && spec.inkWidth !== undefined && (spec.inkWidth === null || !(spec.inkLined === true || num(ink?.w))) && want - have > 0 && want - have <= 2 * TOLERANCE.size ? `the design's box hugs the words in whole pixels and can be one wider than they need, and ${spec.inkWidth === null ? "the export does not say how wide their ink is" : "the page's ink was not measured"}`
        : undefined;
      if (why !== undefined) {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${r2(have)}px: ${why} \u2014 check it by eye` });
        cx.fieldsChecked--;
        return;
      }
    }
    // The box of a hugging text with a line of only white space, which can be the widest, and an ink that holds wide spaces nobody knows the width
    // of, say how wide its letters are at most, and where (letters outside it are wrong whatever is in it)
    if (bad && (spec.blankLine || n.wideInk) && n.isText && num(have) && num(want) && (s.spec === "width" ? have < want : s.spec === "x" && have > want && !(num(n.tb?.w) && num(spec.width) && have + n.tb.w > want + spec.width + (s.tol ?? 0)) && (spec.align !== "left" || !/(^|\n)\S/.test(String(spec.text))))) {
      const ink = (s.spec === "x" ? spec.positionFrom : spec.widthFrom) === "renderBox";
      if (ink ? n.wideInk : spec.blankLine) {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${String(have)}px: ${ink ? "the design's ink can hold wide spaces beside its letters, and how wide those are in it is not known" : "the design has a line of only spaces, and the export gives the width of its box with that line, not of its letters"} \u2014 check it by eye` });
        cx.fieldsChecked--;
        return;
      }
    }
    // a list's box and ink hold its markers, which are no part of the page's text: its element's box is as wide, or nobody can say
    if (bad && spec.list && n.isText && s.read === "textBox" && (s.spec === "x" || s.spec === "width") && num(want)) {
      const ink = s.spec === "x" ? spec.positionFrom === "renderBox" : spec.widthFrom === "renderBox", box = s.spec === "x" ? got.x : got.width;
      if (ink) {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${String(have)}px from its letters: the design's is of the list with its markers, which the probe does not measure \u2014 check it by eye` });
        cx.fieldsChecked--;
        return;
      }
      if (num(box) && Math.abs(box - want) <= (s.tol ?? 0)) bad = null;
    }
    // a form control's own words, whose place or width is known only so closely: never checked within that (also when
    // the two agree: the capture took the same place for them), a difference beyond it
    const loose = n.isText && s.read === "textBox" ? n.tb?.slack : undefined, by = s.spec === "x" ? loose?.x : loose?.w;
    if (loose && num(by) && num(want) && num(have) && Math.abs(want - have) <= by + (s.tol ?? 0)) {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `${loose.why} (worked out as about ${r2(have)}px, up to ${r2(by)}px off) \u2014 check it by eye` });
      cx.fieldsChecked--;
      return;
    }
    // an emoji or a sign is drawn with whichever font has it, and Figma's is not the browser's: another width for each
    const signs = bad && n.isText && s.read === "textBox" && cx.expectation.capture === true ? (String(spec.text ?? "").match(/\p{Extended_Pictographic}|\p{So}|\p{Sm}/gu) ?? []).length : 0;
    if (signs && num(want) && num(have) && Math.abs(want - have) <= signs * 0.7 * (spec.fontSize ?? 16) + (s.tol ?? 0)) {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${r2(have)}px: the ${signs} sign(s) in it are drawn with another font in Figma than in the browser \u2014 check it by eye` });
      cx.fieldsChecked--;
      return;
    }
    if (!bad) { if (s.spec === "fontFamily") fontAsDrawn(cx, n, s, want); return; }
    const axis = s.spec === "width" ? "w" : s.spec === "height" ? "h" : null;
    // a hug box whose design stroke takes layout space, built with a ring (no layout space): short by the stroke on both sides
    let layoutNote: string | undefined;
    if (axis && spec.strokesInLayout && spec.sizing?.[axis] === "hug" && isRing(got) && typeof bad.want === "number" && typeof bad.got === "number") {
      const [t = 0, r = 0, b = 0, l = 0] = spec.borderWidths ?? [];
      const strokes = spec.borderWidths ? (axis === "w" ? l + r : t + b) : 2 * (spec.borderWidth ?? 0);
      const short = bad.want - bad.got;
      if (strokes > 0 && short > 0 && Math.abs(short - strokes) <= TOLERANCE.textInk) layoutNote = STROKE_LAYOUT_NOTE;
    }
    // a size whose design content overflows its fixed, unclipped box: still a delta (either size may be the intent), named
    const over = axis ? spec.nominalOverflow?.[axis] : undefined;
    const overNote = over ? `the design's content overflows its fixed box; ${s.spec}:${over.nominal} with visible overflow reproduces it (the design shows ${over.content}px)` : undefined;
    const inside = s.spec === "width" && n.isText ? n.tb?.room : undefined, roomNote = num(inside) ? `the page gives words inside this text ${inside}px of padding, border or margin of their own, which a text in Figma has only as spacing of the letters beside them` : undefined;
    const oneStep = p.colour === true && oneStepColour(bad.want, bad.got);
    cx.push(spec, s.label, oneStep ? "low" : p.high ? "high" : "medium", bad, {
      ...ifDefined("unit", p.unit), ...ifDefined("token", tokenFor(spec, s.spec)), ...(measuredIn !== "rest" ? { measuredIn } : {}), ...matchedByOf(n),
      ...(s.spec === "borderRadius" && spec.borderRadius !== want ? { note: `design radius ${spec.borderRadius} on a ${spec.width}×${spec.height} box draws ${String(want)}` } : {}),
      ...(over ? { cause: "nominal-overflow" as const } : {}),
      ...ifDefined("note", [oneStep ? ONE_STEP_NOTE : undefined, strokeNote, paintNote, layoutNote, s.spec === "lineHeight" ? cx.lineBoxWhyOf.get(spec.nodeId) : undefined, overNote, roomNote].filter((x): x is string => x !== undefined).join("; ") || undefined),
    });
  },
  /** a fixed-width TEXT's box in a parent that hugs its width (spec.boxWidth): the box sizes the parent, so the width of the
   *  text's own element is compared — never a container's (a padded element, a <td>, a <button>), whose box is not the text's */
  textBox: (a, want, { v }) => {
    const { cx, n, s } = a;
    cx.fieldsChecked++;
    const have = Number(v), d = Math.abs(have - Number(want));
    if (d > (s.tol ?? 0)) cx.push(n.spec, s.label, "medium", { want, got: have, delta: Number(d.toFixed(3)) }, { unit: "px", ...matchedByOf(n) });
  },
  /** a per-corner radius (unequal corners), corner by corner — as each corner can draw */
  corners: ({ cx, n, s }, _want, { four }) => {
    const { spec, got } = n;
    const rc = spec.radiusCorners;
    if (!rc || !four) return;
    (["tl", "tr", "br", "bl"] as const).forEach((k, i) => {
      cx.fieldsChecked++;
      const want = designRadius(spec, rc[k]), have = builtRadius(spec, got, four[i] ?? 0);
      const d = Math.abs(want - have);
      if (d > (s.tol ?? 0)) cx.push(spec, `${s.label} (${s.parts?.[i] ?? k})`, "medium", { want, got: have, delta: Number(d.toFixed(3)) }, { unit: "px", ...ifDefined("token", tokenFor(spec, "radius." + k)) });
    });
  },
  /** per-side border widths (a divider with only a bottom stroke), side by side — as CSS draws them */
  sides: ({ cx, n, s }, _want, { four }) => {
    const { spec, got } = n;
    const ws = spec.borderWidths;
    if (!ws || !four) return;
    const ring = isRing(got);
    PAD_SIDES.forEach((side, i) => {
      cx.fieldsChecked++;
      const { want, note } = drawnStroke(ws[i] ?? 0, ring), h = four[i] ?? 0;
      const d = Math.abs(want - h);
      const shared = ring ? null : sharedLine(cx, n, i, ws[i] ?? 0, h, s.tol ?? 0);
      if (shared === "ok" || (shared !== null && spannedLine(cx, n, i, want, s.tol ?? 0)) || (shared === null && d <= (s.tol ?? 0))) return;
      if (shared === "unknown") {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: `${s.label} (${side})`, expected: want,
          why: "a collapsed table draws one line between this cell and its neighbour, and whose it is cannot be told (the neighbour is no node of this design, the table is not a plain one, or a column has a border): check it by eye" });
        return;
      }
      if (shared) {
        const off = Number(Math.abs(shared.want - shared.got).toFixed(3));
        cx.push(spec, `${s.label} (${side})`, "medium", { want: shared.want, got: shared.got, delta: off }, { unit: "px", note: n.tagLc === "tr" ? "the line the table shows on this edge of the row (a row's own border is drawn only in a collapsed table)" : "the one line a collapsed table shows on this edge of the cell" });
        return;
      }
      cx.push(spec, `${s.label} (${side})`, "medium", { want, got: h, delta: Number(d.toFixed(3)) }, { unit: "px", ...(note ? { note } : {}) });
    });
  },
  /** padding, side by side (a side the design cannot show is skipped) */
  padding: ({ cx, n }, _want, { four }) => {
    const { spec, got } = n;
    if (!four) return;
    cx.fieldsChecked++;
    const bad = comparePadding(spec.padding, four, spec.paddingSkip);
    const allZero = four.every((v) => v === 0);
    const skipNote = spec.paddingSkip && spec.paddingSkip.length ? `${spec.paddingSkip.join("/")} not compared (the design cannot show that padding — see notComparable)` : undefined;
    const zeroNote = allZero && !got.tag ? "measured 0 on every side — if this id sits on a <tr> or a wrapper, the padding lives on its cells/child: report `tag` and measure the element that carries it" : undefined;
    const padNote = [zeroNote, skipNote].filter((x): x is string => !!x).join("; ");
    if (bad) cx.push(spec, "padding", "medium", bad, { unit: "px", ...ifDefined("token", tokenFor(spec, "padding")), ...(padNote ? { note: padNote } : {}) });
  },
  /** an input placeholder's text */
  placeholder: ({ cx, n }, want, { v }) => {
    cx.fieldsChecked++;
    compareWordSpacing(cx, n);
    // (a cased placeholder may be built with either the stored or the rendered string — its transform is not read)
    if (!renderedText(String(want), n.spec.textCase, String(v), undefined, nbspTrim).same) cx.push(n.spec, "placeholder text", "high", { want, got: v, delta: null });
  },
  /** the copy, as rendered (text case / text-transform), and a non-breaking space in it */
  copy: ({ cx, n }) => compareCopy(cx, n),
  /** which exported file the node draws, by content: only evidence of ANOTHER exported file is a delta */
  asset: ({ cx, n, s }, want, { v }) => {
    const { spec } = n;
    if (!spec.assetIdentity) return;
    const { files, ids } = spec.assetIdentity;
    const got = isJsonObject(v) ? v : {};
    const unverified = (why: string): void => { cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why }); };
    if (n.state && n.measuredIn === "rest") { unverified(n.stateWhy); return; }
    const src = typeof got.src === "string" ? ` (${got.src})` : "";
    if (typeof got.id !== "string") { unverified(typeof got.why === "string" ? `${got.why}${src}` : "the measured value names no identity"); return; }
    const other = cx.expectation.assetIds?.[got.id];
    const right = ids.includes(got.id);
    if (!right && other === undefined) { unverified(`the rendered content${src} matches no exported file — re-encoded, optimised or from elsewhere: check it by eye`); return; }
    // Turned by CSS, the content cannot tell what the picture looks like. The right file: the export already holds the
    // node's own rotation or flip (serialize.ts bakeTransform), so another turn draws an up arrow pointing down — unless
    // the drawing is symmetric, or it is an image fill's source file, which holds none. Another file: a down arrow turned
    // half way round IS the up arrow — but one turned by a degree or two is not, unless the designer tilted the layer.
    const slight = !right && num(got.turnedBy) && got.turnedBy < SMALL_TURN && spec.assetIdentity.turned !== true;
    if (got.turned === true && !slight) {
      unverified(right ? `draws the right file${src}, but a CSS rotation or flip turns it, so it may not look as designed: check it by eye against the design`
        : `draws ${other}${src} with a CSS rotation or flip, which can make it the same picture: check it by eye`);
      return;
    }
    cx.fieldsChecked++;
    if (right || other === undefined) { cx.assetsVerified++; return; }
    cx.assetsWrong++;
    cx.push(spec, s.label, "high", { want: files[0] ?? null, got: other, delta: null }, { ...(src || slight ? { note: [src && `rendered from${src}`, slight && `turned ${String(got.turnedBy)}° by CSS, too little to make it the designed picture`].filter(Boolean).join("; ") } : {}), ...matchedByOf(n) });
  },
};
/** The strings the copy compare reads, and what else the ends of a text and of its lines say (text-lines.ts). `want` and `have`: the
 *  two texts, without the white space at the ends of their lines when where the letters are says what it does; `shown`: the
 *  page's with its tabs. `rows`: the differences in that white space, for a text whose words are the same (`told`: it has a row
 *  for its white space already). */
interface TextEnds { want: string; have: string; shown?: string; shownAll?: string; rows: (told: boolean) => void }
function textEnds(cx: CompareCtx, n: NodeCtx, designText: string): TextEnds {
  const { spec, got, tb } = n, fitted = isTextLines(got.textLines) ? fitBlocks(designText, got.textLines, String(got.text)) : null, lines = fitted?.lines, have = fitted?.text ?? String(got.text);
  if (cx.expectation.capture !== true && lines?.unread) return { want: designText, have, rows: () => { cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line starts", expected: null, why: "the text is longer than the probe reads line by line \u2014 check by eye the spaces and empty lines at its ends, and where each line starts" }); } };
  // (a hand-written probe reports none; a state's text is not the one these are of)
  if (cx.expectation.capture === true || !lines || n.base.text !== got.text || normText(lines.shown) !== normText(have)) return { want: designText, have, rows: () => undefined };
  const D = splitEnds(designText), P = splitEnds(lines.shown), tol = TOLERANCE.position, ink = num(tb?.ink?.x) && num(tb?.x) ? tb.ink.x - tb.x : 0;
  const one = !D.body.includes("\n") && lines.at === undefined, judged: LinesJudged | null = one ? { kind: "same" } : judgeLines(spec, D, lines, tol);
  const starts = lines.wraps !== undefined || lines.last !== undefined || judged?.kind === "off" || (judged?.kind === "unknown" && judged.moot) ? true : sharedPlace(spec, D.body, lines, ink, tol);
  // where every line is off alike, the x row says so: it is of the letters
  const xTells = starts === true || (num(tb?.x) && num(lines.x) && spec.x !== undefined && Math.abs(tb.x - lines.x) <= tol && !/^\s/.test(D.body));
  let said = false; // (before the return: its rows read it)
  if (judged === null || (!one && !xTells)) return { want: designText, have, shownAll: lines.shown, rows: (told) => { if (judged !== null && !told) endRows(); } };
  const page = splitEnds(have).body;
  function spaceRow(note: string): void { if (!said) cx.push(spec, "text", "low", { want: designText, got: lines === undefined ? null : got.textLines?.shown ?? null, delta: null }, { note: `differs only in whitespace: ${note}` }); said = true; }
  function endRows(): boolean {
    const n1 = (k: number): string => `${k || "no"} empty line${k === 1 ? "" : "s"}`, out: string[] = [];
    const near = (x: number | undefined, y: number | undefined, tolerance: number = tol): boolean => num(x) && num(y) && Math.abs(x - y) <= tolerance;
    // (a margin makes up for an empty line only by what it is more than the design's own gap)
    const { above, below } = got.textLines ?? {}, over = above ? above.inner + (num(spec.gapAbove) && num(above.gap) ? above.gap - spec.gapAbove : above.margin) : undefined;
    // (beside words of another size its first row can be a little higher than those say)
    const loose = got.textLines?.mixed ? 2 * tol : tol, height = num(got.height) ? got.height : undefined;
    const inPlace = near(spec.firstLineTop, got.textLines?.top, loose) || (above !== undefined && (near(spec.firstLineIn, above.inner, loose) || near(spec.firstLineIn, over, loose)));
    const byEye = (which: string): void => { cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "text (empty lines)", expected: null, why: `the design ${which} with empty lines the build has not, and the export does not say how high they are \u2014 check by eye that the build leaves as much room` }); };
    if (D.before !== P.before && !inPlace) {
      if (D.before > P.before && spec.firstLineIn === undefined && num(over) && over > tol) byEye("starts");
      else out.push(`the design starts with ${n1(D.before)} and the build with ${n1(P.before)}, so its words are higher or lower unless a padding or margin makes up for it`);
    }
    if (D.after !== P.after && spec.linesHeight === null) {
      if (spec.firstLineIn !== undefined && D.before === P.before && !inPlace) out.push(`the design ends with ${n1(D.after)} and the build with ${n1(P.after)}, which raise the words of a box of this height`);
    } else if (D.after !== P.after) {
      const under = below === undefined ? 0 : num(spec.gapBelow) && num(below.gap) ? below.gap - spec.gapBelow : below.margin, on = D.before !== P.before && above !== undefined && num(over) ? over - above.inner : 0;
      if (height === undefined || ![0, under].some((x) => [0, on].some((y) => near(spec.linesHeight ?? undefined, height + x + y, TOLERANCE.size)))) out.push(`the design ends with ${n1(D.after)} and the build with ${n1(P.after)} (a browser draws none for the last line break), so its box is higher or lower unless a padding or margin makes up for it`);
    }
    if (out.length) spaceRow(out.join("; "));
    return out.length > 0;
  }
  return { want: bareLines(D.body), have: bareLines(page), shown: bareLines(P.body), shownAll: lines.shown, rows: (told) => {
    said = told;
    if (one && !xTells && starts === false && !cx.deltas.slice(n.firstDelta).some((d) => /^(x|width)\b/.test(d.field))) { spaceRow("the build starts this text with other white space than the design, and its letters are not where the design has them"); return; }
    if (one && starts === null) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "x (first letter)", expected: null, why: "the design and the build start this text with other white space, and the export does not say where its letters start \u2014 check it by eye" });
    if (judged.kind === "same" && judged.breaks) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line breaks", expected: null, why: "a row of a line that wraps starts with other spaces in the design than in the build; they do not move it, but it may wrap at other words \u2014 check by eye where it does" });
    if (lines.full && judged.kind === "same") cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line breaks", expected: null, why: "a line of the design ends with no-break or wide spaces it has no room for, and where Figma wraps it then was not measured \u2014 check by eye where it does" });
    if (one && lines.tailBelow?.length) { spaceRow("the spaces the build ends this text with go to a row of their own, so its box is higher"); return; }
    if (one || judged.kind === "same") { cx.fieldsChecked++; endRows(); return; }
    if (judged.kind === "unknown") { cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line starts", expected: null, why: `${judged.why} \u2014 check by eye where each line starts` }); endRows(); return; }
    cx.fieldsChecked++;
    if (judged.kind === "breaks") { spaceRow(judged.wide ? "the page wraps a line at a wide space where Figma does not: it keeps such a space with the word before it when both do not fit in the row, or when there is only one after a Hebrew letter, and wraps at another word" : "a line starts with other spaces in the design than in the build, which leave another room in its first row, so it wraps at other words"); return; }
    if (judged.kind === "below") { spaceRow("the spaces the build ends a line with go to a row of their own (white-space: break-spaces), which Figma draws none for, so what follows is lower"); return; }
    if (judged.kind === "above") { spaceRow("the spaces the build starts a line with leave no room for its first word, which goes to the next row"); return; }
    // the white space, when that which moves lines so aligned differs; else the style that moves them
    // (plain spaces at the end of the whole text move nothing in the design)
    const plain = (x: string): string => x.replace(/\u00a0/g, " "), leads = (t: string): string => (spec.align === "right" && !lines.rtl ? "" : plain(t.split("\n").map(leadOf).join("\n"))), tails = (t: string): string => (spec.align === "left" && !lines.rtl ? "" : plain(t.split("\n").map(tailOf).join("\n")));
    const ahead = leads(D.body) !== leads(P.body), behind = ![D.body, ...(D.after ? [] : [D.body.replace(/ +$/, "")])].some((t) => tails(t) === tails(P.body));
    if (ahead || behind) { spaceRow(`its lines ${judged.want.length ? `start ${judged.got.join(", ")}px in on the page, and ${judged.want.join(", ")}px in the design` : "are indented in the design and not on the page"} (spaces a line ${ahead && behind ? "starts or ends" : ahead ? "starts" : "ends"} with show only if white-space is pre, pre-wrap or break-spaces, or they are &nbsp;)`); return; }
    const delta = Math.max(...judged.want.map((w, i) => Math.abs(w - (judged.got[i] ?? 0))));
    cx.push(spec, "line starts", "medium", { want: judged.want, got: judged.got, delta: r2(delta) }, { unit: "px", ...matchedByOf(n),
      note: `${lines.soft?.some((s) => s.carried) ? "em spaces with no room at the end of a row start the next row in Figma, all of them, and a browser leaves them out; or else, " : ""}${!D.after && spec.align !== "left" && / $/.test(P.body) ? "the spaces the page keeps at the end of the text move its last line, which Figma's do not (leave them out); or else, " : ""}${lines.inline ? "an icon or another element inside the text takes room in its line, which moves the words of a centred or right-aligned one; or else, " : ""}${spec.align === "left" ? "where each line starts" : spec.align === "right" ? "where each line ends" : "the middle of each line"}, from the least of them: a text-indent, a padding or margin of some of its words, or another text-align moves lines of this text that the design has ${spec.align === "left" ? "at its left edge" : spec.align === "right" ? "at its right edge" : "centred"}` });
    endRows();
  } };
}
/** the probe's textLines block (a hand-written one's free-form value is ignored) */
const isTextLines = (x: unknown): x is NonNullable<MeasuredStyles["textLines"]> => isJsonObject(x) && typeof x.shown === "string"
  && (x.at === undefined || (Array.isArray(x.at) && x.at.every((v) => v === null || typeof v === "number"))) && (x.last === undefined || (Array.isArray(x.last) && x.last.every((v) => v === null || num(v)))) && [x.lead, x.tail, x.spaces, x.tailSpaces, x.wide].every((l) => l === undefined || (Array.isArray(l) && l.every(num)))
  && (x.wide === undefined || (Array.isArray(x.wide) && x.wide.length === 2)) && (x.design === undefined || (Array.isArray(x.design) && x.design.every((d) => Array.isArray(d) && d.every(num)))) && (x.lastWidth === undefined || (Array.isArray(x.lastWidth) && x.lastWidth.every((v) => v === null || num(v))))
  && (x.blocks === undefined || (Array.isArray(x.blocks) && x.blocks.every(num))) && (x.steps === undefined || (Array.isArray(x.steps) && x.steps.every((b) => isJsonObject(b) && num(b.line) && num(b.step) && [b.natural, b.high].every((v) => v === undefined || num(v)))));
/** How far down each of the text's lines is from the one before: by its line height, empty lines and paragraph spacing. True: it has a row. */
function compareSteps(cx: CompareCtx, n: NodeCtx, designText: string): boolean {
  const lines = n.got.textLines;
  if (cx.expectation.capture === true || !isTextLines(lines) || !lines.steps?.length || normText(lines.shown) !== normText(String(n.got.text))) return false;
  const { off, unknown } = stepsOff(n.spec, designText, lines, n.got.lineHeight == null ? null : cssPx(n.got.lineHeight), TOLERANCE.position);
  const nth = (o: { line: number; within?: true }): string => (o.within ? `rows of line ${o.line + 1}` : `lines ${o.line} and ${o.line + 1}`);
  const byEye = (field: string, which: typeof unknown, why: string): void => { if (which.length) cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field, expected: null, why: `${why} between ${[...new Set(which.map(nth))].slice(0, 5).join(", ")}${which.length > 5 ? " and more" : ""} \u2014 check that by eye` }); };
  cx.fieldsChecked++;
  byEye("text (room between lines)", unknown.filter((u) => u.why === "spacing"), "one of two lines is a list item and the other is not, and the list spacing is not the paragraph spacing: the export does not say which Figma draws");
  byEye("text (line height)", unknown.filter((u) => u.why === "height"), "the design leaves the height of a line to the font, the page sets another, and the export does not say how far apart Figma draws the lines");
  if (!off.length) return false;
  cx.push(n.spec, "text", "low", { want: designText, got: lines.shown, delta: null }, { note: `the words are the same, but a line is higher or lower than in the design (by a line height of its own, an empty line, a margin, the paragraph spacing, a word raised or lowered${lines.inline ? ", an icon in it" : ""}): from middle to middle, ${off.slice(0, 5).map((o) => `${nth(o)} are ${o.got}px apart on the page and ${o.want}px in the design`).join("; ")}${off.length > 5 ? `; and ${off.length - 5} more` : ""} (lines counted without the empty ones)` });
  return true;
}
const isWordGaps = (x: unknown): x is NonNullable<MeasuredStyles["wordGaps"]> => Array.isArray(x) && x.every((g) => isJsonObject(g) && typeof g.words === "string" && num(g.off));
const isStyledParts = (x: unknown): x is NonNullable<MeasuredStyles["styledParts"]> => Array.isArray(x) && x.every((p) => isJsonObject(p) && typeof p.text === "string" && (p.color === null || typeof p.color === "string") && num(p.size) && num(p.weight) && [p.opacity, p.letterSpacing, p.lineOwn, p.lineHeight ?? undefined].every((v) => v === undefined || num(v)) && (p.family === undefined || typeof p.family === "string"));
/** Words that a padding, a margin or a `gap` keeps apart: the width tells it of the widest line only */
function compareWordGaps(cx: CompareCtx, n: NodeCtx): boolean {
  const gaps = n.got.wordGaps;
  if (cx.expectation.capture === true || !isWordGaps(gaps) || !gaps.length) return false;
  cx.push(n.spec, "text", "low", { want: String(n.spec.text), got: String(n.got.text), delta: null }, { note: `the words are the same, with another gap between some of them (a padding, a margin, a flex gap): ${gaps.map((g) => `'${g.words}' is ${Math.abs(g.off)}px ${g.off > 0 ? "further apart" : "closer"} than the design's spaces`).join("; ")}` });
  return true;
}
/** The parts of a text the page draws in another colour, size or weight than the one the design gives all of it. A design with several of
 *  these is listed as not compared (verify-expect.ts), and the element's own have rows of their own. */
function compareStyled(cx: CompareCtx, n: NodeCtx): void {
  const { spec, got } = n, parts = got.styledParts;
  if (n.looks || cx.expectation.capture === true || cx.outdated.has(n.spec.nodeId) || !isStyledParts(parts)) return;
  const found = new Map<string, Differs>(), own = normColor(got.color), size = cssPx(got.fontSize), weight = Number(got.fontWeight);
  const row = (field: string, p: { text: string }, severity: DeltaSeverity, want: JsonValue, have: JsonValue): void => {
    const key = `${field} ${String(have)}`, known = found.get(key);
    if (known) known.parts++; else found.set(key, { field, text: p.text, severity, want, have, parts: 1 });
  };
  cx.fieldsChecked++;
  const styled: string[] = [];
  for (const p of parts) {
    const colour = normColor(p.color), signs = !/[\p{L}\p{N}]/u.test(p.text);
    // (an emoji has its own colours, and a sign is drawn with whichever font has it; an emoji in text style is listed: a browser draws that one as a sign)
    if (typeof spec.color === "string" && !spec.runs && colour !== null && colour !== spec.color && colour !== own && !(colour === "transparent" && got.unseen)) { if (!colourless(p.text)) row("color", p, oneStepColour(spec.color, colour) ? "low" : "high", spec.color, colour); else if (TEXT_STYLE.test(p.text)) styled.push(p.text); }
    if (spec.fontSize !== undefined && !spec.sizes && Math.abs(p.size - spec.fontSize) > TOLERANCE.fontSize && !(num(size) && Math.abs(p.size - size) <= TOLERANCE.fontSize)) row("font-size", p, "medium", spec.fontSize, p.size);
    if (num(spec.fontWeight) && !signs && p.weight !== spec.fontWeight && p.weight !== weight) row("font-weight", p, "medium", spec.fontWeight, p.weight);
  }
  textStyleSigns(cx, n, styled);
  partRows(cx, n, [...found.values()], (field) => `the design has one ${field} for all of this text`);
}
/** a difference that parts of a text have: `text`, the first of its `parts` */
interface Differs { field: string; text: string; severity: DeltaSeverity; want: JsonValue; have: JsonValue; parts: number; /** from the text's first letter on: the row is the text's own */ first?: true; /** …what it says, if not what all of its field do */ note?: string }
/** A row for each, the gravest first. Of more than 5 of one field, the last row is for all that are left, so that none of them goes unsaid. */
function partRows(cx: CompareCtx, n: NodeCtx, found: readonly Differs[], why: (field: string) => string): void {
  const rank = { high: 0, medium: 1, low: 2 };
  for (const [field, list] of Map.groupBy(found, (d) => d.field)) {
    const all = list.toSorted((a, b) => rank[a.severity] - rank[b.severity]), shown = all.length > 5 ? all.slice(0, 4) : all, rest = all.slice(shown.length), [next] = rest;
    for (const d of shown) cx.push(n.spec, d.first ? field : `${field} of '${d.text.slice(0, 40)}'`, d.severity, { want: d.want, got: d.have, delta: null }, { ...matchedByOf(n), note: `${d.note ?? why(field)}${d.parts > 1 ? `; ${d.parts - 1} more part(s) of it are drawn so` : ""}` });
    if (next) cx.push(n.spec, `${field} of ${rest.reduce((s, d) => s + d.parts, 0)} more parts`, next.severity, { want: next.want, got: `${rest.slice(0, 5).map((d) => String(d.have)).join(", ")}${rest.length > 5 ? ` and ${rest.length - 5} more` : ""}`, delta: null }, { ...matchedByOf(n), note: `${why(field)}; from '${next.text.slice(0, 40)}' on, parts of it are drawn in ${rest.length} more` });
  }
}
const isUnseen = (x: unknown): x is NonNullable<MeasuredStyles["unseen"]> => isJsonObject(x) && typeof x.shows === "string" && Array.isArray(x.parts) && x.parts.every((p) => isJsonObject(p) && typeof p.text === "string" && (p.why === "cut" || p.why === "hidden" || (p.why === "faded" && num(p.opacity))));
/** how many letters a text has, as the probe counts them: no white space, nothing without a width */
const lettersIn = (t: string): string => Array.from(t.replace(/[\s\u200b-\u200f\u2060\ufeff\u00ad]+/g, "").toLowerCase()).join("");
/** Some letters of a text, in one style in the design and in one on the page. `o`: how see-through they are but for their colour, by the text's own
 *  opacity and (on the page) by what is between them and its element. */
interface Letters { text: string; from: number; part: number; want: TextLook & { o: number }; have: { size: number; weight: number; color: string | null; o: number; family?: string; lineHeight?: number | null; lineOwn?: number; letterSpacing?: number; /** nobody can see them, which has a row */ hidden?: true } }
/** A text judged letter by letter: the design has it in several styles, or something of it is see-through, by its colour or by an opacity, which
 *  look the same. `kind`: "right", each letter is as see-through as designed, whatever makes it so; "own", it would be, but for the
 *  opacity of the text's element; "parts", some are not. `even`: all are off by the same, which what is around them may make up for. */
interface Looks { letters: Letters[]; /** the text has letters or digits, not signs alone */ worded: boolean; kind: "right" | "own" | "parts"; even?: { want: number; got: number };
  /** whose line height is not right (linesWrong) */ linesWrong?: ReadonlyMap<Letters, LineOff | null> }
const alphaOf = (c: string | null | undefined): number => (c === "transparent" ? 0 : parseHex(c ?? null)?.a ?? 1);
const sameHue = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7);
/** An emoji, as far as its characters say: one that is drawn so by itself (a bolt, a flag, a party popper), with either selector after it or none, and a
 *  sign with the emoji selector that another is joined to (by U+200D, which the letters of a part of the text are without: so, one that another follows
 *  at once). Figma draws the first in their own colours whatever the design's font, and as strong whatever the alpha of the paint (measured in Figma 2026-12,
 *  in two fonts). NOT a keycap, with the emoji selector or without: Figma draws its digit or `#` as plain text in the paint's colour, as faint as its
 *  alpha. And not a sign that is an emoji only where a font has no glyph for it (FONT_SIGN). */
const EMOJI = String.raw`\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f(?=\u200d|\p{Extended_Pictographic})`;
/** only emoji, which have colours of their own (a star or a heart that is a plain sign has the text's): with what joins them, and the tags of a flag of a region */
const ONLY_EMOJI = new RegExp(String.raw`(${EMOJI}|\u200d\p{Extended_Pictographic}|[\p{Emoji_Modifier}\p{M}\u200d\u{e0020}-\u{e007f}\s])+`, "gu"), AN_EMOJI = new RegExp(EMOJI, "u"), EACH_EMOJI = new RegExp(String.raw`(${EMOJI})(\u200d\p{Extended_Pictographic})*`, "gu");
const colourless = (t: string): boolean => t.replace(ONLY_EMOJI, "") === "";
/** A sign that is an emoji by itself (U+26A1), with the text-style selector U+FE0E after it: Figma draws it as an emoji all the same, in its own colours and as
 *  strong whatever the alpha of its paint (measured), so it is judged as one. A browser may draw it as a sign in the text's colour, which is said. */
const TEXT_STYLE = /\p{Emoji_Presentation}\ufe0e/u;
/** …listed to look at: once for a text */
function textStyleSigns(cx: CompareCtx, n: NodeCtx, texts: readonly string[]): void {
  const [first] = texts;
  if (first === undefined || cx.unverifiable.some((u) => u.nodeId === n.spec.nodeId && u.field === "color (text-style sign)")) return;
  cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "color (text-style sign)", expected: n.spec.color ?? null, why: `${texts.slice(0, 3).map((t) => `'${t.slice(0, 40)}'`).join(", ")}${texts.length > 3 ? ` and ${texts.length - 3} more` : ""} ${texts.length > 1 ? "have" : "has"} a sign that is an emoji by itself, with the text-style selector (U+FE0E) after it. Figma draws it as an emoji all the same, in its own colours and as strong whatever the alpha of its colour, and it is judged so: by how faint it is, not by its colour. A browser may draw it as a plain sign in the text's colour \u2014 check by eye that the page draws the emoji (without the selector a browser does)` });
}
/** A sign that is an emoji only with the emoji selector or where no other font has it: a heart, a tick, a play sign, with either selector or none (not a
 *  digit, `#` or `*`, the plain text of a keycap). Figma draws it from the DESIGN'S FONT where that has the glyph, in the paint's colour and as faint as its alpha,
 *  and else as an emoji, which the paint's alpha does not fade: a heart is the one in one font and the other in another, whatever the selector (measured in
 *  Figma 2026-12). The export names the text's font and never the one that drew a glyph, so which it is cannot be known. The set is every character
 *  with an emoji form that is not an emoji by itself (204: hearts, ticks, play signs, card suits, arrows such as U+2194 to U+2199, U+203C, U+2139, the small
 *  squares U+25AA and U+25AB), of which a heart, a tick and a play sign were measured. NOT the three of them that are in the Windows-1252 set, which every
 *  Latin text font is made to hold: a copyright, a registered and a trade mark sign (U+00A9, U+00AE, U+2122) are drawn by the design's font, so they are
 *  letters here, with either selector too. */
const FONT_SIGN = String.raw`(?![0-9#*\u00a9\u00ae\u2122]|\p{Emoji_Presentation})\p{Emoji}`, A_FONT_SIGN = new RegExp(FONT_SIGN, "u"), ONLY_FONT_SIGNS = new RegExp(String.raw`(${FONT_SIGN}|[\p{M}\s])+`, "gu");
/** such a sign in a see-through paint, where the two drawings differ (not one that is a piece of an emoji) */
const signInAlpha = (l: Letters): boolean => typeof l.want.color === "string" && !near(alphaOf(l.want.color), 1) && A_FONT_SIGN.test(l.text.replace(EACH_EMOJI, ""));
/** …in letters of its own, with no letter or other sign among them: right as faint as its paint, and right not faded by that at all. (Among letters it is
 *  judged as they are: one colour of the page draws both.) Its hue, an alpha that is neither, and every opacity are compared as a letter's. */
const eitherWay = (l: Letters): boolean => signInAlpha(l) && l.text.replace(ONLY_FONT_SIGNS, "") === "";
const EITHER_WAY = "Figma draws this sign from the design's font where the font has it, as faint as the alpha of its colour, and else as an emoji, which that alpha does not fade: it is right as faint as either, and here it is as faint as neither";
/** …listed to look at: once for a text */
function fontSigns(cx: CompareCtx, n: NodeCtx, found: readonly Letters[]): void {
  const [first] = found;
  if (first === undefined) return;
  const alone = found.some(eitherWay), among = found.some((l) => !eitherWay(l));
  cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "opacity (sign or emoji)", expected: first.want.color ?? null, why: `${found.slice(0, 3).map((l) => `'${l.text.slice(0, 40)}'`).join(", ")}${found.length > 3 ? ` and ${found.length - 3} more` : ""} ${found.length > 1 ? "have" : "has"} a sign in a see-through colour that Figma draws from the design's font if the font has it, as faint as the alpha of that colour, and else as an emoji, which that alpha does not fade (only an opacity does). The export does not say which font drew it${alone ? " \u2014 by itself the sign is right on the page as faint as its colour and also not faded by it; its hue, any other alpha and every opacity are compared" : ""}${among ? " \u2014 in one part with letters it is judged as they are, by the colour the design gives them" : ""}; check by eye that it is as faint as in Figma` });
}
/** The letters whose colour can be compared: an emoji has its own, a hidden letter has a row for that, and some parts have no one colour */
const coloured = (l: Letters): boolean => typeof l.want.color === "string" && l.have.color !== null && !l.have.hidden && !colourless(l.text);
/** As faint as designed: by the same colour and opacity, or by both together where they are divided another way. A sign that Figma may draw as an emoji
 *  (eitherWay) is so too where nothing but an opacity of the design fades it. */
const asFaint = (l: Letters, wantO: number, haveO: number): boolean => {
  const a = alphaOf(l.want.color), b = alphaOf(l.have.color);
  if (eitherWay(l) && near(wantO, b * haveO)) return true;
  return near(wantO, haveO) ? l.want.color === l.have.color : near(a * wantO, b * haveO);
};
/** …and so of any letters: of what has no one colour only the opacity tells */
const asSeen = (l: Letters, wantO: number, haveO: number): boolean => { const t = seenAs(l); return coloured(l) ? asFaint(l, wantO, haveO) : near(t.want * wantO, t.have * haveO); };
/** how see-through some letters are by their colour. Figma draws an emoji as strong whatever the alpha of its paint, and only a layer's opacity fades it
 *  (measured in Figma 2026-12); a browser fades it by the alpha of its colour too */
const seenAs = (l: Letters): { want: number; have: number } => (typeof l.want.color === "string" && l.have.color !== null ? { want: colourless(l.text) ? 1 : alphaOf(l.want.color), have: alphaOf(l.have.color) } : { want: 1, have: 1 });
/** an emoji among other letters */
const holdsEmoji = (t: string): boolean => AN_EMOJI.test(t) && !colourless(t);
/** a colour the design has, on letters the page fills with a gradient or an image: a row of its own */
const unlike = (l: Letters): boolean => typeof l.want.color === "string" && l.have.color === null;
function readLooks(cx: CompareCtx, spec: VerifySpec, got: MeasuredStyles, atRest: boolean): Looks | null {
  if (cx.expectation.capture === true || atRest || outdated(cx, spec, got) || typeof spec.text !== "string" || spec.unseen) return null;
  // (a text of one style the probe found in one too: its element's)
  const read = got.styledParts, own = cssPx(got.opacity) ?? 1, size = cssPx(got.fontSize), weight = Number(got.fontWeight), colour = normColor(got.color);
  const all = isStyledParts(read) ? read.map((p) => ({ ...p, color: normColor(p.color) })) : !spec.runs && size !== null && Number.isFinite(weight) && colour !== null ? [{ text: spec.text, color: colour, size, weight, opacity: undefined }] : null;
  if (!all) return null;
  const parts: TextLook[] = spec.runs ?? [{ text: spec.text, ...ifDefined("size", spec.fontSize), ...ifDefined("weight", spec.fontWeight), ...ifDefined("color", spec.color) }];
  // Where nothing is see-through a text of one style is judged by its element, and by what stands out in it.
  if (!spec.runs && alphaOf(spec.color) === 1 && (spec.opacity ?? 1) === 1 && all.every((p) => alphaOf(p.color) === 1 && (p.color !== null || spec.color === undefined)) && (!isStyledParts(read) || read.some((p) => normColor(p.color) === colour))) return null;
  const want = parts.map((p) => lettersIn(p.text)), have = all.map((p) => lettersIn(p.text));
  if (want.join("") !== have.join("") || want.join("") === "") return null;
  // (a text written straight into another layer's element: that one's opacity is judged there)
  const wantO = spec.opacity ?? 1, haveO = isFades(got.fades) && got.fades.shared ? 1 : own, letters: Letters[] = [];
  const told = isUnseen(got.unseen) && got.unseen.parts.some((p) => p.why === "hidden");
  for (let at = 0, i = 0, j = 0, a = 0, b = 0; i < want.length && j < have.length;) {
    const w = want[i] ?? "", h = have[j] ?? "", n = Math.min(w.length - a, h.length - b), p = parts[i], q = all[j];
    if (n > 0 && p && q) letters.push({ text: n === w.length ? p.text.trim().replace(/\s+/g, " ") : w.slice(a, a + n), from: at, part: i, want: { ...p, o: wantO }, have: { ...q, o: haveO * (q.opacity ?? 1), ...(told && q.color === "transparent" ? { hidden: true as const } : {}) } });
    at += n; a += n; b += n;
    if (a >= w.length) { i++; a = 0; }
    if (b >= h.length) { j++; b = 0; }
  }
  // (every letter that can be seen tells how faint it is, also one without a colour to compare)
  const judged = letters.filter((l) => !l.have.hidden && !unlike(l)), hues = judged.every((l) => !coloured(l) || sameHue(l.want.color ?? "", l.have.color ?? "")), first = judged[0], worded = /[\p{L}\p{N}]/u.test(want.join(""));
  if (!first) return { letters, worded, kind: "own" };
  if (hues && judged.every((l) => asSeen(l, l.want.o, l.have.o))) return { letters, worded, kind: "right" };
  if (hues && haveO > 0 && judged.every((l) => asSeen(l, 1, l.have.o / haveO))) return { letters, worded, kind: "own", even: { want: wantO, got: haveO } };
  const total = (l: Letters): { want: number; got: number } => ({ want: seenAs(l).want * l.want.o, got: seenAs(l).have * l.have.o }), of = total(first);
  const even = hues && of.got > 0 && judged.every((l) => { const t = total(l); return near(t.want * of.got, t.got * of.want); }) ? of : undefined;
  return { letters, worded, kind: "parts", ...ifDefined("even", even) };
}
/** the colour of some letters as faint as they look: with what makes them so beside the colour itself */
const lookOf = (color: string, o: number): string => { const c = parseHex(color); return c && !near(o, 1) ? normColor(formatHex({ ...c, a: c.a * o })) ?? color : color; };
/** The differences of a text judged letter by letter: the size, the weight and the colour of each part of the design, at that part's letters. */
function compareLooks(cx: CompareCtx, n: NodeCtx, looks: Looks): void {
  const found = new Map<string, Differs>(), rank = { high: 0, medium: 1, low: 2 };
  const row = (field: string, l: Letters, severity: DeltaSeverity, want: JsonValue, have: JsonValue, note?: string): void => {
    const key = `${field} ${l.part} ${String(have)}`, known = found.get(key);
    // (the text's first letters are what its element's own row would be about)
    if (known) { known.parts++; if (rank[severity] < rank[known.severity]) known.severity = severity; } else found.set(key, { field, text: l.text, severity, want, have, parts: 1, ...(l.from === 0 ? { first: true as const } : {}), ...ifDefined("note", note) });
  };
  const top = (l: Letters): DeltaSeverity => (l.from === 0 ? "high" : "medium"), bySize = !n.spec.sizes || !!n.spec.runs;
  cx.fieldsChecked++;
  const shown = looks.letters.filter((l) => !l.have.hidden && !unlike(l));
  if (looks.kind === "parts" && looks.even && shown.some((l) => !near(l.want.o, l.have.o))) {
    const [l] = shown, { want, got } = looks.even;
    if (l) row("opacity", { ...l, from: 0 }, "medium", r2(want), r2(got));
  }
  const evenly = found.size > 0, laid = (key: "family" | "lineHeight" | "letterSpacing", l: Letters): TextLook[typeof key] => ((n.spec.runs ?? []).some((r) => r[key] !== undefined) ? l.want[key] : { family: n.spec.fontFamily, lineHeight: n.spec.lineHeight, letterSpacing: n.spec.letterSpacing }[key]), [head] = looks.letters;
  /** the rest of the typography, where these letters differ otherwise than the first do, which have the element's own row (checkProperties) */
  const later = (field: string, l: Letters, want: JsonValue | undefined, have: JsonValue | undefined, want0: JsonValue | undefined, have0: JsonValue | undefined): void => {
    if (want !== undefined && have !== undefined && have !== null && l !== head && !(want === want0 && have === have0)) row(field, l, "medium", want, have);
  };
  const lines = linesWrong(n, looks);
  let unread = false;
  for (const l of looks.letters) {
    const { want, have } = l, signs = !/[\p{L}\p{N}]/u.test(l.text) && looks.worded, family = laid("family", l), spacing = laid("letterSpacing", l);
    if (typeof have.family === "string" && !/^[^\p{L}\p{N}]*$/u.test(l.text) && family !== undefined && normFamily(family) !== normFamily(have.family)) later("font-family", l, normFamily(family), normFamily(have.family), normFamily(head ? laid("family", head) : null), normFamily(head?.have.family));
    const line = lines.get(l);
    if (line) row("line-height", l, "medium", line.want, line.have, line.note);
    else if (l !== head && have.lineHeight === null && head?.have.lineHeight !== null && !unread && lines.has(l)) { unread = true; cx.gap(n.spec, "line-height", `line-height: normal on '${l.text.slice(0, 40)}' \u2014 its pixel value depends on the font's metrics`); }
    else if (lines.has(l)) later("line-height", l, laid("lineHeight", l), have.lineHeight, ...(head && lines.has(head) ? [laid("lineHeight", head), head.have.lineHeight] as const : [undefined, undefined] as const));
    if (num(spacing) && num(have.letterSpacing) && Math.abs(spacing - have.letterSpacing) > TOLERANCE.letterSpacing) later("letter-spacing", l, spacing, have.letterSpacing, head && laid("letterSpacing", head), head?.have.letterSpacing);
    if (bySize && num(want.size) && Math.abs(want.size - have.size) > TOLERANCE.fontSize) row("font-size", l, top(l), want.size, have.size);
    if (num(want.weight) && !signs && want.weight !== have.weight) row("font-weight", l, top(l), want.weight, have.weight);
    if (typeof want.color === "string" && have.color === null) { row("color", l, "high", lookOf(want.color, want.o), "a gradient or an image"); continue; }
    if (have.hidden) continue;
    if (!coloured(l) || typeof want.color !== "string" || have.color === null) {
      if (looks.kind === "parts" && !evenly && !asSeen(l, want.o, have.o)) { const t = seenAs(l); row("opacity", l, "medium", r2(t.want * want.o), r2(t.have * have.o), colourless(l.text) && alphaOf(want.color) !== 1 ? "Figma draws an emoji as strong whatever the alpha of its colour in the export, and a browser fades it by that: on the page, give it a colour without alpha (only an opacity of a layer fades it in Figma)" : undefined); }
      continue;
    }
    if (!sameHue(want.color, have.color)) { const w = lookOf(want.color, want.o), h = lookOf(have.color, have.o); row("color", l, oneStepColour(w, h) ? "low" : "high", w, h); }
    else if (looks.kind === "parts" && !evenly && !asFaint(l, want.o, have.o)) {
      const note = eitherWay(l) ? EITHER_WAY : undefined;
      if (near(want.o, have.o)) row("color", l, oneStepColour(want.color, have.color) ? "low" : "high", want.color, have.color, note);
      else row("opacity", l, "medium", r2(alphaOf(want.color) * want.o), r2(alphaOf(have.color) * have.o), note);
    }
  }
  // (an emoji in one part with letters, which are as faint as designed: Figma fades those by their colour and not the emoji)
  const strong = looks.letters.filter((l) => !l.have.hidden && coloured(l) && holdsEmoji(l.text) && asSeen(l, l.want.o, l.have.o) && !near(l.want.o, seenAs(l).have * l.have.o));
  textStyleSigns(cx, n, looks.letters.filter((l) => !l.have.hidden && TEXT_STYLE.test(l.text)).map((l) => l.text));
  fontSigns(cx, n, shown.filter(signInAlpha));
  if (strong.length) cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "opacity (emoji)", expected: r2(strong[0]?.want.o ?? 1), why: `the emoji in ${strong.slice(0, 3).map((l) => `'${l.text.slice(0, 40)}'`).join(", ")}${strong.length > 3 ? ` and ${strong.length - 3} more` : ""} is as see-through on the page as the letters beside it, and Figma does not fade an emoji by the alpha of its colour \u2014 check by eye how faint it is (an element of its own, with a colour without alpha, draws it as Figma does)` });
  partRows(cx, n, [...found.values()], (field) => (field === "opacity" ? "how see-through these letters look, by their colour and by the opacity on them, on the text and in it" : n.spec.runs ? `the design's own ${field} of this part` : `the design has one ${field} for all of this text`));
}
/** A row of the page: its letters, how far down their middle is, and from where to where its line is: drawn, and with the design's own line heights */
interface DrawnRow { on: Array<{ l: Letters; mid: number; /** by a vertical-align, which can make the line higher */ raised?: number }>; /** null: its own height, or a part's in the design, is not known */ line: DrawnLine | null }
/** `least`: how high it can be too, as Figma draws it: where all parts of the text have one line height, a browser makes the line of letters of several sizes higher than that */
interface DrawnLine { want: readonly [number, number]; high: readonly [number, number]; least?: number }
/** the line height the design has for a part: its own, or the text's where it says one for all */
const highIn = (n: NodeCtx, l: Letters): number | undefined => (severalHigh(n) ? l.want.lineHeight : n.spec.lineHeight);
const severalHigh = (n: NodeCtx): boolean => (n.spec.runs ?? []).some((r) => r.lineHeight !== undefined);
/** null: not known */
function drawnRows(n: NodeCtx, looks: Looks): DrawnRow[] | null {
  const rows = n.got.styledRows, raised = isRaisedParts(n.got.raisedParts) ? n.got.raisedParts.filter((p) => p.line) : [], ends: Array<{ l: Letters; end: number }> = looks.letters.map((l) => ({ l, end: l.from + lettersIn(l.text).length }));
  if (!isStyledRows(rows) || rows.reduce((s, r) => s + r.at.reduce((k, [m]) => k + m, 0), 0) !== ends.reduce((s, x) => s + x.end - x.l.from, 0)) return null;
  let at = 0;
  return rows.map((r) => {
    const on: DrawnRow["on"] = [];
    for (const [m, mid] of r.at) { for (const { l, end } of ends) if (l.from < at + m && end > at) on.push({ l, mid, ...ifDefined("raised", raised.find((p) => p.from < Math.min(at + m, end) && p.from + lettersIn(p.text).length > Math.max(at, l.from))?.up) }); at += m; }
    const reach = on.flatMap(({ l, mid }) => { const high = highIn(n, l); return num(high) ? [{ mid, half: high / 2 }] : []; });
    return { on, line: r.high && reach.length === on.length ? { high: r.high, want: [Math.min(...reach.map((x) => x.mid - x.half)), Math.max(...reach.map((x) => x.mid + x.half))], ...(severalHigh(n) ? {} : ifDefined("least", n.spec.lineHeight)) } : null };
  });
}
/** Is it a raised or lowered part whose line nobody knows the height of (compareRaised says so)? Its line height alone does not tell that. */
const lineUnknown = (l: Letters, rows: readonly DrawnRow[] | null): boolean => rows?.some(({ on, line }) => !line && on.some((x) => x.l === l && x.raised !== undefined)) ?? false;
/** Is a row as high as designed, and the letters as far down in it? `up`, `down`: px its line can start and end elsewhere */
const rowRight = ({ high, want, least }: DrawnLine, up: number, down: number): boolean => {
  const top = want[0] - high[0], bottom = high[1] - want[1], whole = TOLERANCE.lineHeight;
  return top <= up && bottom <= down && top + bottom <= whole && ((top >= -up && bottom >= -down && top + bottom >= -whole) || (least !== undefined && high[1] - high[0] >= least - whole));
};
/** px that a line height makes a row reach further than designed, above it and below */
const reachOver = (high: number, mid: number, [top, bottom]: DrawnLine["want"]): number => Math.max(0, top - mid + high / 2) + Math.max(0, mid + high / 2 - bottom);
/** Are all rows with these letters drawn as if each part had the design's own line height, or is what is off the other letters' doing? null: not known */
function rowsRight(l: Letters, half: number, rows: readonly DrawnRow[]): boolean | null {
  let unknown = false;
  const whole = TOLERANCE.lineHeight, { lineHeight: high } = l.have;
  for (const { on, line } of rows) {
    const mine = on.filter((x) => x.l === l).map((x) => x.mid);
    if (!mine.length) continue;
    if (!line) { unknown = true; continue; }
    // (a line height is half above its letters' middle and half below: one that is off by more than its tolerance moves the edge of the row
    // that it sets by more than half of that)
    const up = mine.some((mid) => mid - half <= line.want[0]) ? whole / 2 : whole, down = mine.some((mid) => mid + half >= line.want[1]) ? whole / 2 : whole;
    // (a row that only its other letters make too high is no difference of these)
    if (!rowRight(line, up, down) && !(num(high) && high > 2 * half && Math.max(...mine.map((mid) => reachOver(high, mid, line.want))) <= Math.min(up, down))) return false;
  }
  return unknown ? null : true;
}
/** what a part's line-height row says that is there for the line it is on */
interface LineOff { want: number; have: number; note: string }
/** The parts of a text that have a line-height row: those whose own is not right (lineRight; null), and for each line that is drawn otherwise than designed
 *  and has none of these on it, the part that does the most of it. Each part alone can be off by less than counts, or be excused by the higher ones
 *  beside it, and what is around them can make the line higher (then the row is about the line's own height). */
function linesWrong(n: NodeCtx, looks: Looks): ReadonlyMap<Letters, LineOff | null> {
  if (looks.linesWrong) return looks.linesWrong;
  const rows = drawnRows(n, looks), whole = TOLERANCE.lineHeight;
  const wrong = new Map<Letters, LineOff | null>(looks.letters.filter((l) => !lineRight(n, l, looks, rows) && !lineUnknown(l, rows)).map((l) => [l, null]));
  for (const { on, line } of rows ?? []) {
    const [first] = on;
    if (!line || !first || rowRight(line, whole, whole) || on.some(({ l }) => wrong.has(l))) continue;
    const { high, want } = line, by = on.flatMap(({ l, mid }) => {
      const a = highIn(n, l), b = l.have.lineHeight;
      return num(a) && num(b) && Math.abs(a - b) > whole ? [{ l, want: a, have: b, by: b > a ? reachOver(b, mid, want) : reachOver(a, mid, high) }] : [];
    });
    // (nothing but how far up or down the page has some of them makes it so)
    const up = by.length ? undefined : on.find((x) => x.raised !== undefined);
    if (up?.raised !== undefined) {
      wrong.set(up.l, { want: r2(want[1] - want[0]), have: r2(high[1] - high[0]), note: `the line with these words is ${r2(high[1] - high[0])}px high on the page and ${r2(want[1] - want[0])}px in the design: its vertical-align has '${up.l.text.slice(0, 40)}' ${Math.abs(up.raised)}px ${up.raised > 0 ? "higher" : "lower"} than the words beside it, and its line height goes along (line-height: 0 on it keeps the line as it is)` });
      continue;
    }
    // (letters of another size than designed, which has its row, move what is around them in the line)
    if (!by.length && on.some(({ l }) => num(l.want.size) && Math.abs(l.want.size - l.have.size) > TOLERANCE.fontSize)) continue;
    const most = by.reduce((a, x) => (a.by >= x.by ? a : x), by[0] ?? { l: first.l, want: r2(want[1] - want[0]), have: r2(high[1] - high[0]), by: 0 }), lower = r2(want[0] - high[0]);
    wrong.set(most.l, { want: most.want, have: most.have, note: `the line with these words is ${r2(high[1] - high[0])}px high on the page and ${r2(want[1] - want[0])}px in the design${lower ? `, and they are ${Math.abs(lower)}px ${lower > 0 ? "further down" : "higher up"} in it` : ""}: the line heights of all its parts, and that of the element around them, make it so together` });
  }
  return (looks.linesWrong = wrong);
}
const isRaisedParts = (x: unknown): x is RaisedPart[] => Array.isArray(x) && x.every((p) => isJsonObject(p) && typeof p.text === "string" && num(p.from) && num(p.up));
/** Letters the page draws higher or lower than the words beside them: the design has them all on one baseline, or raises them with a font feature
 *  (then the page is to). No other value says how far. */
function compareRaised(cx: CompareCtx, n: NodeCtx): void {
  const { spec, got } = n, parts = got.raisedParts;
  if (cx.expectation.capture === true || cx.outdated.has(spec.nodeId) || !isRaisedParts(parts) || (spec.sizes && !spec.runs)) return;
  const found = parts.filter((p) => !n.looks?.letters.some((l) => spec.runs && l.want.size === undefined && l.from < p.from + lettersIn(p.text).length && l.from + lettersIn(l.text).length > p.from));
  const unknown = n.looks && drawnRows(n, n.looks)?.some(({ on, line }) => !line && on.some((x) => x.raised !== undefined));
  if (found.length) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "raised or lowered letters", expected: 0, why: `the page draws ${found.slice(0, 5).map((p) => `'${p.text.slice(0, 40)}' ${Math.abs(p.up)}px ${p.up > 0 ? "higher" : "lower"}`).join(", ")}${found.length > 5 ? ` and ${found.length - 5} more` : ""} than the baseline of its text (a vertical-align, a position or a translate), and the design's text has one baseline \u2014 check by eye how high these letters are${unknown ? ", and whether their line is as high as designed, which was not measured (line-height: normal, or a box of its own)" : ""}` });
}
const isStyledRows = (x: unknown): x is StyledRow[] => Array.isArray(x) && x.every((r) => isJsonObject(r) && Array.isArray(r.at) && r.at.every((a) => Array.isArray(a) && a.length === 2 && a.every(num)) && (r.high === null || (Array.isArray(r.high) && r.high.length === 2 && r.high.every(num))));
/** Are these letters' lines as high as designed? Beside higher letters a line is as high as those, which are judged for it, where the page wraps none
 *  of its lines. So is a part with a lower line height in the design, where every row it is on is as high as the design's
 *  parts make it, or where it has that line height on the page too. A line that is drawn otherwise all the same has its row by linesWrong. */
function lineRight(n: NodeCtx, l: Letters, looks: Looks, rows: readonly DrawnRow[] | null): boolean {
  const several = severalHigh(n), want = highIn(n, l), { lineOwn } = l.have, high = l.have.lineHeight === null ? 0 : l.have.lineHeight, same = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCE.lineHeight;
  if (!num(want) || !num(high) || same(want, high)) return true;
  if (rows && rowsRight(l, want / 2, rows)) return true;
  const lines = isTextLines(n.got.textLines) ? n.got.textLines : undefined, end = (x: Letters): number => x.from + lettersIn(x.text).length;
  if (high < want && !lines?.last?.some((x) => x !== null)) {
    let at = 0;
    const on = designBreaks(String(n.spec.text)).split("\n").map((t) => ({ a: at, z: (at += lettersIn(t).length) })).filter((r) => r.a < end(l) && r.z > l.from);
    if (on.every((r) => looks.letters.some((o) => o.from < r.z && end(o) > r.a && num(o.have.lineHeight) && o.have.lineHeight > high + TOLERANCE.lineHeight))) return true;
  }
  return several && num(lineOwn) && same(want, lineOwn) && looks.letters.some((o) => num(o.want.lineHeight) && same(o.want.lineHeight, high));
}
/** An expectation of before `runs` has only the first part of a text in several styles, and does not say that it has more: such a text is not judged
 *  by it (the verdict says to write it again). */
function outdated(cx: CompareCtx, spec: VerifySpec, got: MeasuredStyles): boolean {
  if (cx.expectation.textRuns === true || cx.expectation.capture === true || spec.type !== "TEXT" || spec.runs) return false;
  const old = "colorOf" in spec || cx.oldParts.has(spec.nodeId) || (isStyledParts(got.styledParts) && got.styledParts.length > 1);
  if (old) cx.outdated.add(spec.nodeId);
  return old;
}
/** the parts of a design's text in several styles that nobody could lay on the page's letters */
function looksUnread(cx: CompareCtx, n: NodeCtx): void {
  const runs = n.spec.runs?.filter((r) => r.text.trim() !== "") ?? [];
  const byEye = (field: string, key: "size" | "weight" | "color" | "family" | "lineHeight" | "letterSpacing"): void => {
    if (["family", "lineHeight", "letterSpacing"].includes(key) && runs.every((r) => r[key] === undefined)) return;
    const all = [...new Set(runs.map((r) => r[key] ?? null))];
    if (all.length > 1) cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field, expected: all, why: `the design has this text in several parts (${all.map(String).join(" / ")}), and the probe did not read the style of each of the page's letters${key === "weight" ? "" : " \u2014 only the first part's is compared"}: check them by eye` });
  };
  byEye("font sizes", "size"); byEye("font weights", "weight"); byEye("text colours", "color"); byEye("font families", "family"); byEye("line heights", "lineHeight"); byEye("letter spacings", "letterSpacing");
}
/** The words of a text that nobody can see on the page, or only faintly, though they are in it. */
function compareUnseen(cx: CompareCtx, n: NodeCtx): void {
  const { spec, got } = n, unseen = got.unseen;
  // (what shows only in the state the design draws is hidden at rest)
  if (cx.expectation.capture === true || !isUnseen(unseen) || (n.state && n.measuredIn === "rest")) return;
  const quote = (list: ReadonlyArray<{ text: string }>): string => `${list.slice(0, 3).map((p) => `'${p.text.slice(0, 40)}${p.text.length > 40 ? "\u2026" : ""}'`).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;
  const cut = unseen.parts.filter((p) => p.why === "cut"), hidden = unseen.parts.filter((p) => p.why === "hidden"), faded = unseen.parts.filter((p) => p.why === "faded");
  if (cut.length || hidden.length) cx.push(spec, "text", "high", { want: String(spec.text), got: unseen.shows, delta: null }, { ...matchedByOf(n), note: `the words are in the page, but part of them cannot be seen: ${[
    cut.length ? `${quote(cut)} is cut off (a height, a width or a clip-path with overflow hidden, or a visually hidden class)` : "", hidden.length ? `${quote(hidden)} is not drawn (visibility, opacity 0, display none, a transparent colour or no size)` : ""].filter(Boolean).join("; ")}` });
  const want = spec.opacity ?? 1, own = cssPx(got.opacity) ?? 1, found = new Map<number, Differs>();
  // (letters judged one by one are as faint as compareLooks says)
  for (const p of n.looks || cx.outdated.has(spec.nodeId) ? [] : faded) {
    const have = r2(own * (p.opacity ?? 1)), known = found.get(have);
    if (Math.abs(have - want) <= TOLERANCE.opacity) continue;
    if (known) known.parts++; else found.set(have, { field: "opacity", text: p.text, severity: "medium", want, have, parts: 1 });
  }
  // (a design with a colour for each part can have it as see-through as that)
  if (found.size && spec.runs) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "opacity (parts)", expected: want, why: `the page fades ${quote(faded)}, and the design has several colours in this text, of which only the first part's is compared \u2014 check by eye that the parts are as faint as designed` });
  else partRows(cx, n, [...found.values()], () => "something inside this text fades this part of it, and the design has one opacity for all of it");
}
/** Figma has no word spacing, so any is a difference; a line that is not the widest does not show it in the width. */
function compareWordSpacing(cx: CompareCtx, n: NodeCtx): void {
  const { got } = n;
  const apart = cx.expectation.capture === true || got.wordSpacing === undefined ? null : cssPx(got.wordSpacing);
  if (apart !== null && Math.abs(apart) > TOLERANCE.letterSpacing) cx.push(n.spec, "word-spacing", "low", { want: 0, got: apart, delta: apart }, { unit: "px", ...matchedByOf(n), note: "the page's CSS word-spacing changes the gaps between the words; Figma has no such setting, so the design's are plain spaces" });
}
/** the copy compare: the RENDERED strings, their whitespace, case and space kinds, and a non-breaking space in the design's */
function compareCopy(cx: CompareCtx, n: NodeCtx): void {
  const { deltas, push, builtTexts } = cx;
  const { spec, got } = n;
  compareWordSpacing(cx, n);
  if (got.text === undefined || got.text === null) return; // (the admissibility pass listed it)
  cx.fieldsChecked++;
  // compare the RENDERED strings — the stored string with the design's text case against the build's
  // string with its computed text-transform (renderedText). Without a reported transform either design form passes.
  // A soft line break the design stores as U+2028 is a line break (designBreaks).
  const designText = designBreaks(String(spec.text)), unread = cx.expectation.capture !== true && isTextLines(got.textLines) && got.textLines.blocks ? got.textLines.unread : undefined;
  // (the text of blocks that were not read has no break between them)
  if (unread && renderedText(designText, spec.textCase, String(got.text), got.textTransform, (t) => t.replace(/\s+/g, "")).same) {
    cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "text (line breaks)", expected: designText, why: `the words are the design's, in blocks of their own, and the probe does not read which are on one line ${unread === "long" ? "in a text this long" : "in a text that is turned, skewed or written vertically"} \u2014 check its line breaks and empty lines by eye` });
    compareUnseen(cx, n);
    return;
  }
  const ends = textEnds(cx, n, designText);
  const judge = (built: string): ReturnType<typeof renderedText> => renderedText(ends.want, spec.textCase, built, got.textTransform, nbspTrim);
  // (a tab the page shows is a tab in what it shows, spaces in its text: a design's may be either)
  const asShown = ends.shown === undefined ? null : judge(ends.shown), rt = asShown?.same ? asShown : judge(ends.have);
  const w = nbspTrim(rt.want);
  const g = nbspTrim(rt.have);
  // the stored strings behind the rendered ones, named when a case or a transform changed either side
  const caseShown = spec.textCase !== undefined || (rt.transform !== null && rt.transform.trim().toLowerCase() !== "none");
  const renderNote = !caseShown ? undefined
    : `the design renders '${w}' (stored '${designText.trim()}'${spec.textCase ? `, text case ${spec.textCase}` : ""}); the build renders '${g}' (text ` +
      `'${String(got.text).trim()}'${rt.transform !== null ? `, text-transform ${rt.transform}` : ", text-transform not reported"})`;
  // Whitespace. With each run of HTML-collapsible whitespace read as one space (strictCollapse) the same: a difference
  // in those runs alone, not a copy change — HTML collapses them unless white-space keeps them, and the built-in probe
  // reports only the ones the page shows. The same once each space character HTML keeps is one space
  // (spaceNorm): they differ in that kind of space (U+3000, U+2009, …).
  // A non-breaking space on either side is judged by rendered width (gapCmp): the design's gaps are as wide as their
  // spaces (Figma never collapses one), the build's collapse each run of plain spaces to one and keep every non-breaking
  // space. The same width is the same copy; a narrower build gap is the whitespace case below (low); a wider one a real change.
  const gc = (/\u00a0/.test(rt.want) || /\u00a0/.test(rt.have)) && rt.want !== rt.have ? gapCmp(rt.want, rt.have) : null;
  // Lines the page indents by the same amount are the same copy further in, when the design holds the letters only (#469) and
  // the x row judges where they start.
  const same = gc !== null ? gc === "same" : rt.same || xSeesIndent(n) && renderedText(ends.want, spec.textCase, ends.have, got.textTransform, unindent).same;
  const wsR = same ? null : renderedText(ends.want, spec.textCase, ends.have, got.textTransform, strictCollapse);
  const wsOnly = gc !== null ? gc === "narrower" : wsR !== null && wsR.same;
  const spaceKind = gc === null && !same && !wsOnly && renderedText(ends.want, spec.textCase, ends.have, got.textTransform, spaceNorm).same;
  // (a character without a width cannot be seen, and is no other copy)
  const noWidth = !same && noWidthIn(ends.want + "\n" + ends.have) !== "" && cx.expectation.capture !== true && renderedText(ends.want, spec.textCase, ends.have, got.textTransform, (t) => nbspTrim(dropNoWidth(t))).same;
  if (!same) {
    // case, judged with whitespace runs collapsed — a case change and a double space together are both named
    const caseOnly = !wsOnly && !spaceKind && strictCollapse(rt.want).toLowerCase() === strictCollapse(rt.have).toLowerCase();
    const caseWs = caseOnly && w.toLowerCase() !== g.toLowerCase();
    // the same once a non-breaking space collapses like any space (looseCollapse), so the difference is the width of a
    // gap holding a non-breaking space, which HTML does not collapse — a real change, never low
    const nbspGap = gc === "wider" || (!wsOnly && !spaceKind && !caseOnly && looseCollapse(rt.want).toLowerCase() === looseCollapse(rt.have).toLowerCase());
    // "Name▲": the designed string plus icon glyphs (a sort caret, an icon font) — the copy is intact; name the
    // extra glyphs rather than calling it a copy bug. "25%" for "25" is another value: a copy change.
    const extraGlyphs = !wsOnly && !spaceKind && !caseOnly && !nbspGap && g.startsWith(w) && isIconText(w, g.slice(w.length));
    // the design repeats this string in >=3 sibling rows (placeholder copy). Low ONLY when the build's
    // texts in those rows differ from each other (real data); one wrong string in every row stays high.
    const rowTexts = spec.repeatedText && spec.repeatedTextGroup ? builtTexts.get(spec.repeatedTextGroup) : undefined;
    // Real data = at least three different built values, and the designed string in at most half the rows
    // (a realistic placeholder — "Active" — may well be one of the real values). A typo among correct rows
    // ({View×3, Veiw}: 2 values; {View×3, Veiw, Vew}: View is the majority) or one wrong label everywhere plus
    // a typo stays high. Trade-off: two-state data ({Active, Inactive}) stays high — too close to a copy bug.
    const distinct = rowTexts ? new Set(rowTexts).size : 0;
    const asDesigned = rowTexts ? rowTexts.filter((t) => t === w).length : 0;
    const realData = !wsOnly && !spaceKind && !caseOnly && !nbspGap && !extraGlyphs && !!rowTexts && distinct >= 3 && asDesigned * 2 <= rowTexts.length;
    const caseHead = caseWs ? "differs only in case and whitespace" : "differs only in case";
    const why = noWidth ? `differs only in characters without a width (${[noWidthIn(rt.want), noWidthIn(rt.have)].map((x, i) => `${i ? "the build" : "the design"} has ${x || "none"}`).join(", ")}), which cannot be seen; they only say where a line may break or how it is read`
      : wsR !== null && wsOnly ? `differs only in whitespace: ${gc !== null ? whitespaceWhy(designRender(rt.want), buildRender(rt.have)) : whitespaceWhy(nbspTrim(wsR.want), nbspTrim(wsR.have))}`
      : spaceKind ? spaceKindWhy(w, g)
      : nbspGap ? gapWidthWhy(rt.want, rt.have)
      : caseOnly ? `${caseShown ? `${caseHead}, as rendered` : `${caseHead} — check for a text-transform, which Figma applies at render time while storing the original`}` +
        `${caseWs ? ` — the whitespace: ${whitespaceWhy(w, g)}` : ""}`
      : extraGlyphs ? `the designed text is intact, followed by '${g.slice(w.length).trim()}' (an icon or caret inside the same element?)`
      : realData ? `repeated placeholder copy: the design shows '${w}' in every sibling row; the build shows ${distinct} different values across them (real data?) — check the copy is the data the design means`
      : undefined;
    const note = [why, renderNote].filter((x): x is string => x !== undefined).join(" — ");
    // (a captured text is the page's own: another case, or more after it, is a change)
    const small = wsOnly || spaceKind || noWidth || (cx.expectation.capture !== true && (caseOnly || extraGlyphs || realData));
    push(spec, "text", small ? "low" : "high",
      { want: spec.textCase ? rt.want : designText, got: caseShown && rt.transform !== null ? rt.have : got.text, delta: null }, {
      ...(note ? { note } : {}),
    });
  }
  if (same || wsOnly || spaceKind || noWidth) { const line = same && compareSteps(cx, n, designText), apart = same && compareWordGaps(cx, n); ends.rows(!same || line || apart); }
  if (same || wsOnly || spaceKind || noWidth) { compareStyled(cx, n); compareUnseen(cx, n); }
  if (cx.expectation.capture !== true && spec.runs && !n.looks) looksUnread(cx, n);
  if (spec.parts) compareParts(cx, n, spec.parts, same);
  // (a captured text has the page's own non-breaking spaces)
  // The same characters are no difference (#517); its `text` has none at its ends, what the page shows does.
  const built = ends.shownAll ?? String(got.text), spaced = (t: string): string => t.replace(/[ \t\r\n\f]+/g, " ").replace(/^ | $/g, "").toLowerCase();
  if (!(spec.parts && same) && /\u00a0/.test(String(spec.text)) && !(cx.expectation.capture !== true && spaced(designText) === spaced(built))) {
    // Show the escape, not the character. Printed raw, this row reads as two identical strings
    // flagged as a mismatch — the whole point is that the difference is INVISIBLE.
    const show = (t: unknown): string => String(t).replace(/\u00a0/g, "\\u00a0");
    // Low either way — the design's NBSP may be there to stop a line break. The advice depends on what the build did.
    const builtNbsp = /\u00a0/.test(built), atEnd = same && !/\S\u00a0+\S/.test(designText);
    deltas.push({
      severity: "low", nodeId: spec.nodeId, name: spec.name, field: "text (invisible character)",
      expected: show(spec.text), actual: show(built),
      note: builtNbsp
        ? "the designed string contains a non-breaking space (U+00A0) — a Figma auto-substitution. The build has one too, but not in the same places; decide deliberately which words it is to keep on one line."
        : atEnd ? "the designed string starts or ends with a non-breaking space (U+00A0), which the build does not have there; it holds no words together, so leaving it out is fine where the letters are in their place."
        : "the designed string contains a non-breaking space (U+00A0) — a Figma auto-substitution; the build uses an ordinary space there, " +
          "which is fine unless the non-breaking space was meant to keep the words on one line.",
    });
  }
}
/** What the page paints where a captured layer paints nothing: a fill, a border, rounded corners or a picture the file lost, or
 *  the page was given since. */
function comparePaintless(cx: CompareCtx, n: NodeCtx): void {
  const { spec, got } = n, bare = spec.bare;
  if (!bare || cx.expectation.capture !== true || n.rawMatch !== "tag" || (n.isText && n.m.partOf === true)) return;
  const root = spec.nodeId === cx.frameOf(spec).nodeId, seen = normColor(root && isPaintedBy(got.paintedBy) ? got.paintedBy.backgroundColor : got.backgroundColor);
  const add = (field: string, severity: DeltaSeverity, have: JsonValue, note: string): number => cx.push(spec, field, severity, { want: null, got: have, delta: null }, { note, ...matchedByOf(n) });
  cx.fieldsChecked++;
  if (bare.picture && (PICTURE_TAGS.has(n.tagLc) || cx.controls.get(spec.nodeId)?.picture)) return void add("picture", "high", `<${n.tagLc}>`, "the page shows a picture here, the layer has none");
  if (bare.background && seen !== null && seen !== "transparent") add("background", "high", seen, "the page paints this, the layer has no fill");
  const widths = Array.isArray(got.borderWidths) ? got.borderWidths.map((w) => cssPx(w) ?? 0) : [cssPx(got.borderWidth) ?? 0], line = Math.max(...widths);
  if (bare.border && line > TOLERANCE.stroke && normColor(got.borderColor) !== null && normColor(got.borderColor) !== "transparent") {
    // (a picture made of the element has its border in it)
    if (!bare.picture && !n.isText) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "border", expected: null, why: "the page draws a border here and the layer has none, but its picture may show it \u2014 check it by eye" });
    else add("border-width", "medium", line, "the page draws a border, the layer has none");
  }
  const round = Math.max(...(Array.isArray(got.borderRadius) ? got.borderRadius : [got.borderRadius]).map((r) => cssPx(r) ?? 0));
  if (bare.radius && round > TOLERANCE.radius) add("border-radius", "medium", round, "the page rounds these corners, the layer does not");
}
/** A captured layer's shadows and gradients against what its element would be captured with now. */
function comparePaints(cx: CompareCtx, n: NodeCtx): void {
  const { spec, got } = n;
  if (cx.expectation.capture !== true) return;
  // (one the page map pairs with no element, found by its words or place: which element's they are is not known)
  const paired = n.rawMatch === "tag";
  const one = <T>(field: "shadow" | "gradient", want: T[] | undefined, have: T[] | undefined, differ: (a: T[], b: T[]) => string | null, text: (l: T[]) => string): void => {
    if (!Array.isArray(want)) return;
    if (!paired || !Array.isArray(have)) {
      // (words with several now, one of them given since maybe: the capture writes none for those)
      if (want.length || (paired && field === "shadow" && got.shadowsMixed)) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field, expected: text(want), why: `the page's ${field}s here are none this can hold the layer's to (words with several, a picture of the element, a layer with no element of its own, or a page map from before they were captured) \u2014 check it by eye` });
      return;
    }
    cx.fieldsChecked++;
    const why = differ(want, have);
    if (why !== null) cx.push(spec, field, "medium", { want: text(want), got: text(have), delta: null }, { note: why, ...matchedByOf(n) });
  };
  one("shadow", spec.shadows, got.shadows, shadowsDiffer, shadowsText);
  one("gradient", spec.gradients, got.gradients, gradientsDiffer, gradientsText);
}
/** Where a captured text's first line starts: its layer's box, placed in its frame, against the line on the page. (Seen live on 172 texts:
 *  at most 1 px apart.) */
function compareTop(cx: CompareCtx, n: NodeCtx): void {
  const want = n.spec.textTop, have = n.tb?.y;
  if (!num(want) || n.rawMatch !== "tag" || !n.tb || n.tb.slack) return;
  if (!num(have)) {
    cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "y (frame-relative)", expected: want, why: `${n.m.partOf && n.m.textFrom && /^(input|textarea|select)$/.test(n.m.textFrom) ? `a <${n.m.textFrom}> draws its words itself` : "its words are not all as high, or not on one line"}: where its first line starts is not read \u2014 check it by eye` });
    return;
  }
  cx.fieldsChecked++;
  const off = Math.abs(want - have);
  if (off > TOLERANCE.position) cx.push(n.spec, "y (frame-relative)", "medium", { want, got: have, delta: r2(off) }, { unit: "px", ...matchedByOf(n) });
}
/** the elements the capture writes as a picture */
const PICTURE_TAGS = new Set(["img", "svg", "canvas", "video", "iframe", "meter", "progress"]);
/** A captured text's characters, each in the style the page draws it in: one difference per part of the design and field. The
 *  two sides are laid on each other letter by letter, white space and case left out (compareCopy's). */
function compareParts(cx: CompareCtx, n: NodeCtx, want: readonly TextPart[], sameWords: boolean): void {
  const { spec, got } = n, have = got.parts;
  const notSeen = (why: string): void => { if (want.length > 1 || want.some((p) => p.italic || p.decoration)) cx.gap(spec, "text styles", why); };
  if (!Array.isArray(have)) return notSeen("the styles of this text's parts were not read on the page \u2014 check them by eye");
  const letters = (parts: readonly TextPart[]): Array<{ ch: string; i: number }> => parts.flatMap((p, i) => Array.from(unjoined(p.text).replace(/\s+/g, "").toLowerCase()).map((ch) => ({ ch, i })));
  const a = letters(want), b = letters(have);
  if (a.length !== b.length || a.some((x, i) => x.ch !== b[i]?.ch)) {
    if (sameWords) notSeen("this text's words could not be laid on the page's, so the styles of its parts are not compared \u2014 check them by eye");
    return; // (other words: that is the difference)
  }
  // (the last letter of a line on the page: Figma draws no room after it, and the capture may keep the word off the line above with it.
  // The page's spaces are measured in the first 2000 characters only)
  const ends = new Set<number>(), words = unjoined(String(spec.text ?? "")).trim().split(/\s+/);
  let upTo = 0;
  words.forEach((word, i) => { upTo += Array.from(word.toLowerCase()).length; if (i === words.length - 1 || (got.spaces?.length === words.length - 1 && got.spaces[i] === null && upTo + i < 2000)) ends.add(upTo - 1); });
  const told = new Set<string>();
  a.forEach((x, k) => {
    const w = want[x.i], h = have[b[k]?.i ?? -1];
    if (!w || !h || told.has(`${x.i}>${b[k]?.i}`)) return;
    told.add(`${x.i}>${b[k]?.i}`);
    // (a sign or an emoji is drawn with whichever font has it: its family, weight and slant are not the text's)
    const signs = !/[\p{L}\p{N}]/u.test(w.text) || !/[\p{L}\p{N}]/u.test(h.text), named = want.length > 1 ? w : have.length > 1 ? h : null, of = named ? ` of '${named.text.trim().replace(/\s+/g, " ").slice(0, 40)}'` : "";
    const one = (field: string, wanted: JsonValue | undefined, seen: JsonValue | undefined, ok: boolean, severity: DeltaSeverity, delta: number | null = null): void => {
      if (wanted === undefined || told.has(`${x.i} ${field}`)) return;
      cx.fieldsChecked++;
      if (ok) return;
      told.add(`${x.i} ${field}`);
      cx.push(spec, field + of, severity, { want: wanted, got: seen ?? null, delta }, matchedByOf(n));
    };
    // (the font and colour of the characters both sides start with are the node's own rows)
    const first = x.i === 0 && b[k]?.i === 0, colour = normColor(h.color);
    // (a design that states no colour paints no letters; null: more than one colour, listed to check by eye)
    if (w.color === undefined && colour !== null && colour !== "transparent") one("color", null, colour, false, "high");
    if (first) {
      // (0 and "as the font has it" are left out of an export, so the node's own rows do not ask)
      if (spec.letterSpacing === undefined) one("letter-spacing", 0, h.letterSpacing ?? 0, Math.abs(h.letterSpacing ?? 0) <= TOLERANCE.letterSpacing, "medium");
      if (spec.textCase === undefined) one("text case", "", h.case ?? "", (h.case ?? "") === "", "medium");
    }
    if (w.lineHeight === undefined && h.lineHeight !== undefined && !told.has("line-height unstated")) {
      told.add("line-height unstated");
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line-height", expected: null, why: `the page's is ${h.lineHeight}px, the file leaves it to the font \u2014 check it by eye` });
    }
    if (!first) {
      if (typeof w.color === "string") one("color", w.color, colour, w.color === colour, oneStepColour(w.color, colour) ? "low" : "high");
      if (w.size !== undefined) one("font-size", w.size, h.size, Math.abs(w.size - (h.size ?? 0)) <= TOLERANCE.fontSize, "medium");
    }
    if (!signs && (!first || want.length > 1)) one("font-weight", w.weight, h.weight, w.weight === h.weight, "medium");
    if (!first) {
      // (a line that fills its box is up to a pixel narrower at the - or / before it)
      const spacing = (w.letterSpacing ?? 0) - (h.letterSpacing ?? 0);
      one("letter-spacing", w.letterSpacing ?? 0, h.letterSpacing ?? 0, Math.abs(spacing) <= TOLERANCE.letterSpacing || (spacing > 0 && ends.has(k) && a[k + 1]?.i !== x.i) || (/^[-\u2010\u2013/]$/.test(w.text) && spacing < 0 && spacing >= -1.05), "medium");
      if (h.lineHeight !== undefined) one("line-height", w.lineHeight, h.lineHeight, Math.abs((w.lineHeight ?? 0) - h.lineHeight) <= TOLERANCE.lineHeight, "medium");
      one("text case", w.case ?? "", h.case ?? "", (w.case ?? "") === (h.case ?? ""), "medium");
    }
    if (!signs && !first) one("font-family", w.family, h.family, normFamily(w.family) === normFamily(h.family), "medium");
    if (!signs) one("italic", w.italic === true, h.italic === true, (w.italic === true) === (h.italic === true), "medium");
    one("text decoration", w.decoration ?? "", h.decoration ?? "", (w.decoration ?? "") === (h.decoration ?? ""), "medium");
  });
  compareSpaces(cx, n);
}
/** The room between a captured text's words, and where its first line starts: word spacing, and what the page has beside a word
 *  (padding, a word that does not show), are letter spacing in the file, an indent its paragraph's. */
function compareSpaces(cx: CompareCtx, n: NodeCtx): void {
  const { spec, got } = n, want = spec.spaces, have = got.spaces, words = String(spec.text ?? "").trim().split(/\s+/);
  if (want && Array.isArray(have) && want.length === have.length) {
    let told = 0;
    // (a line that fills its box is up to a pixel narrower in the file, at one space, so that it fits: one for each line break at most)
    let fitted = String(spec.text ?? "").split("\n").length;
    want.forEach((w, i) => {
      const h = have[i];
      if (w === null || !num(h)) return;
      cx.fieldsChecked++;
      const off = Math.abs(w - h);
      if (off > SPACE_TOLERANCE && w < h && off <= 1.05 && fitted-- > 0) return;
      if (off > SPACE_TOLERANCE && told++ < 3) cx.push(spec, `space after '${(words[i] ?? "").slice(-40)}'`, "medium", { want: w, got: h, delta: r2(off) }, { unit: "px", note: "px more than the font's own space, as measured between the words", ...matchedByOf(n) });
    });
  }
  const indent = got.indent, by = spec.indent ?? 0;
  const theirs = new Map(spec.indents ?? []), ours = new Map(indent?.more ?? []);
  for (const line of indent ? [...new Set([...theirs.keys(), ...ours.keys()])].sort((a, b) => a - b).slice(0, 3) : []) {
    const w = theirs.get(line) ?? 0, h = ours.get(line) ?? 0;
    cx.fieldsChecked++;
    if (Math.abs(w - h) > TOLERANCE.position) cx.push(spec, `indent after line break ${line}`, "medium", { want: w, got: h, delta: r2(Math.abs(w - h)) }, { unit: "px", ...matchedByOf(n) });
  }
  // (one line alone stands where its first letter is: its x says it)
  if (!indent || (indent.oneLine && by === 0)) return;
  cx.fieldsChecked++;
  if (Math.abs(by - indent.px) > TOLERANCE.position) cx.push(spec, "first line's indent", "medium", { want: by, got: indent.px, delta: r2(Math.abs(by - indent.px)) }, { unit: "px", ...matchedByOf(n) });
}
/** px a captured space may differ: both sides are rounded to a hundredth, and Figma keeps them so. */
const SPACE_TOLERANCE = 0.3;
/** the measured viewport's size: the page block's, else measured.viewport "WxH"; null when neither says */
function viewportOf(measured: VerifyMeasured): { w: number; h: number } | null {
  const ok = (w: unknown, h: unknown): { w: number; h: number } | null => (num(w) && num(h) && w > 0 && h > 0 ? { w, h } : null);
  const page: unknown = measured.page;
  if (isPageOverflow(page)) { const v = ok(page.viewport.w, page.viewport.h); if (v) return v; }
  const vp: unknown = measured.viewport;
  if (typeof vp === "string") { const m = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/.exec(vp.trim()); return m ? ok(Number(m[1]), Number(m[2])) : null; }
  return isJsonObject(vp) ? ok(vp.w ?? vp.width, vp.h ?? vp.height) : null;
}
/** placement: a node designed inside the frame that renders outside it */
function checkPlacement(cx: CompareCtx, n: NodeCtx): void {
  const { frameOf, deltas, placementGaps, probeFrames, multiFrame, measured } = cx;
  const { spec, got, zeroAtRest } = n;
  // ---- placement: a designed-inside-the-frame node that renders outside it
  const fr = frameOf(spec);
  // (the frame root's own box IS the frame: a root larger than its design is its width/height delta, never "outside itself")
  if (fr.nodeId !== undefined && spec.nodeId === fr.nodeId) return;
  const bx = got;
  if (num(fr.w) && num(fr.h)) {
    const BOX_KEYS = ["x", "y", "width", "height"] as const;
    const missing = BOX_KEYS.filter((k) => bx[k] === undefined || bx[k] === null);
    const unread = BOX_KEYS.filter((k) => bx[k] !== undefined && bx[k] !== null && !num(bx[k]));
    if (missing.length) placementGaps.set(String(spec.nodeId), { absent: true, why: `the probe did not report ${missing.join("/")} (placement is derived from the box)` });
    else if (unread.length) placementGaps.set(String(spec.nodeId), { absent: false, why: `could not read ${unread.join("/")} as px numbers (placement is derived from the box)` });
  }
  if (num(fr.w) && num(fr.h) && (num(bx.x) || num(bx.y))) {
    const w = num(bx.width) ? bx.width : 0, h = num(bx.height) ? bx.height : 0;
    const tol = TOLERANCE.position;
    // Unstated auto-layout positions are not proof of containment: a stated child size can itself
    // make containment impossible (an intentionally overflowing centered popover body, for example).
    const fitsDesign = (!num(spec.width) || spec.width <= fr.w + 2 * tol) && (!num(spec.height) || spec.height <= fr.h + 2 * tol);
    const inDesign = fitsDesign && (!num(spec.x) || (spec.x >= -tol && spec.x + (spec.width || 0) <= fr.w + tol)) && (!num(spec.y) || (spec.y >= -tol && spec.y + (spec.height || 0) <= fr.h + tol));
    const out: string[] = [];
    const over: number[] = []; // px past each edge — the delta's number, so a waiver's tolerance applies
    let bottomOnly = true;
    if (num(bx.y) && bx.y + h > fr.h + tol) { out.push(`bottom edge at y=${r2(bx.y + h)} in a ${fr.h}-high frame`); over.push(bx.y + h - fr.h); }
    if (num(bx.y) && bx.y < -tol) { out.push(`top edge at y=${r2(bx.y)}`); over.push(-bx.y); bottomOnly = false; }
    if (num(bx.x) && bx.x + w > fr.w + tol) { out.push(`right edge at x=${r2(bx.x + w)} in a ${fr.w}-wide frame`); over.push(bx.x + w - fr.w); bottomOnly = false; }
    if (num(bx.x) && bx.x < -tol) { out.push(`left edge at x=${r2(bx.x)}`); over.push(-bx.x); bottomOnly = false; }
    if (inDesign && out.length && !(zeroAtRest)) {
      // "below the fold" — a page that is simply longer than the design's frame scrolls to this node.
      // Medium (still blocks a pass) only when ALL hold: the bottom edge is the only one crossed; the probe
      // took the viewport as the frame, or the rendered frame is taller than the design's (the page grew);
      // the node is not absolute/fixed (those do not scroll into view); one frame (not a multi-frame/overlay
      // expectation). Anything else stays high. Trade-off: a real bug that pushes a CTA below the fold also
      // reads medium — it still blocks the pass, it just does not shout.
      const pf = probeFrames.find((f) => f.nodeId === fr.nodeId) ?? (!multiFrame && probeFrames.length === 1 ? probeFrames[0] : undefined);
      const pageGrew = !!pf && (pf.via === "viewport" || (isJsonObject(pf.rect) && num(pf.rect.h) && pf.rect.h > fr.h + tol));
      const belowFoldRule = bottomOnly && pageGrew && !spec.absolute && !spec.fixed && !multiFrame;
      // past the DESIGNED frame but inside the frame as rendered (a dialog 4px wider than designed, this node at its edge):
      // the frame grew — its own width/height delta says so — and this node is not past the frame's edge. Medium (still
      // blocks a pass), never "cannot be seen" (whether an inner ancestor clips it is not judged here).
      // (an element's box only — a frame taken as the viewport is the page, which the below-the-fold rule above judges)
      // And only on screen: the node's page box inside the measured viewport (a grown dialog pushed past the window's edge
      // stays high); no viewport known → no downgrade.
      const rr = pf && pf.via !== "viewport" && isJsonObject(pf.rect) && num(pf.rect.w) && num(pf.rect.h) && num(pf.rect.x) && num(pf.rect.y)
        ? { x: pf.rect.x, y: pf.rect.y, w: pf.rect.w, h: pf.rect.h } : null;
      const vp = viewportOf(measured);
      const inRendered = rr !== null && vp !== null && (rr.w > fr.w + tol || rr.h > fr.h + tol)
        && num(bx.x) && bx.x >= -tol && bx.x + w <= rr.w + tol && rr.x + bx.x >= -tol && rr.x + bx.x + w <= vp.w + tol
        && num(bx.y) && bx.y >= -tol && bx.y + h <= rr.h + tol && rr.y + bx.y >= -tol && rr.y + bx.y + h <= vp.h + tol;
      // (on screen inside the grown frame wins over "below the fold": a node a person sees is not reached by scrolling)
      const belowFold = belowFoldRule && !inRendered;
      deltas.push({ severity: belowFold || inRendered ? "medium" : "high", nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), field: "placement", expected: "inside the frame", actual: out.join(", "),
        delta: r2(Math.max(...over)), // px past the frame (no `unit`: `actual` is prose, printed as-is)
        note: belowFold ? "below the fold: the page renders taller than the design's frame and this node sits past its bottom edge — reachable by scrolling; " +
          "accept it (verify-screen --accept) if the longer page is intended"
          : inRendered && rr ? `outside the designed ${fr.w}×${fr.h} frame but inside the frame as rendered (${r2(rr.w)}×${r2(rr.h)}): the frame itself renders larger (its width/height delta) — ` +
            "this node is within the rendered frame and the viewport, not past either edge; fix the frame's size and this goes with it"
          : "the design places this node inside the frame; the build renders it outside, where the user cannot see it without scrolling" });
    }
  }
}
/** is this the element the design means? a `match (size)` row when its box is far from the design's */
function checkMatchSize(cx: CompareCtx, n: NodeCtx): { own: VerifyDelta[]; sizeRow: VerifyDelta | undefined } {
  const { frameOf, deltas } = cx;
  const { spec, matchedBy, got, isText, onLeaf, inline, firstDelta } = n;
  // ---- is this the element the design means? A matched box far from the design's size (>=2x or
  // <=1/2 on an axis AND >=8px off) is one medium `match (size)` row, and every other delta of the node is capped
  // at low (they describe some other element). A hug axis (or a frame root's height — the page scrolls) that only
  // GREW counts only when the other axis is off too: more content legitimately grows it.
  const own = deltas.slice(firstDelta);
  let sizeRow: VerifyDelta | undefined;
  if (!isText && !onLeaf && !inline) {
    const ew = num(spec.width) ? spec.width : null, eh = num(spec.height) ? spec.height : null;
    const mw = cssPx(got.width), mh = cssPx(got.height);
    const off = (e: number | null, m: number | null): boolean => e !== null && m !== null && Math.abs(m - e) >= 8 && (Math.min(e, m) <= 0 || Math.max(m / e, e / m) >= 2);
    const frameRoot = spec.nodeId === frameOf(spec).nodeId;
    const growOnlyW = spec.sizing?.w === "hug" && ew !== null && mw !== null && mw > ew;
    const growOnlyH = (spec.sizing?.h === "hug" || frameRoot) && eh !== null && mh !== null && mh > eh;
    const rawW = off(ew, mw), rawH = off(eh, mh);
    if ((rawW && (!growOnlyW || rawH)) || (rawH && (!growOnlyH || rawW))) {
      const dist = Math.max(ew !== null && mw !== null ? Math.abs(mw - ew) : 0, eh !== null && mh !== null ? Math.abs(mh - eh) : 0);
      sizeRow = { severity: "medium", nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), field: "match (size)", expected: [ew, eh], actual: [mw, mh], delta: r2(dist), unit: "px",
        ...ifDefined("matchedBy", matchedBy !== "id" ? matchedBy || undefined : undefined),
        note: "the matched element is far from the design's size — likely the wrong element (a wrapper, a page root, a neighbour); this node's other deltas are capped at low. Tag the element the design means, or " +
          "accept the match (verify-screen --accept --field \"match (size)\")" };
      deltas.push(sizeRow);
    }
  }
  return { own, sizeRow };
}
/** The form controls a captured screen's layers were made from: what one shows that its layer has no text for, and what it
 *  draws that no text can say. */
function controlRows(cx: CompareCtx): void {
  const arrows = Array.isArray(cx.expectation.arrows) ? cx.expectation.arrows : [], drawn = new Set(arrows.map((a) => a.in));
  for (const a of arrows) {
    const c = cx.controls.get(a.in), of = { nodeId: a.nodeId, name: a.name, path: a.path };
    if (!c) { cx.gap(of, "arrow", "the control it is on was not found on the page"); continue; }
    if (c.arrow) continue;
    cx.fieldsChecked++;
    cx.push(of, "arrow", "high", { want: c.tag === "textarea" ? "a resize handle" : "an arrow", got: null, delta: null }, { note: `the <${c.tag}> on the page draws none` });
  }
  for (const c of cx.controls.values()) {
    const spec = cx.specById.get(c.nodeId), layer = spec ?? cx.wrappers.get(c.nodeId);
    const of = { nodeId: c.nodeId, name: layer?.name ?? c.tag, ...ifDefined("path", layer?.path) };
    if (c.arrow) cx.unverifiable.push({ nodeId: of.nodeId, name: of.name, field: "arrow", expected: null, why: `the ${c.tag === "textarea" ? "resize handle" : "arrow"} the browser draws on this <${c.tag}> ${drawn.has(c.nodeId) ? "is a picture in the capture: not compared" : "has no layer"} \u2014 check it by eye` });
    if (spec?.type === "TEXT") continue; // (the control is that text: compared as one)
    if (typeof c.why === "string") cx.gap(of, "text", c.why);
    else if (c.picture && spec?.assetIdentity) continue; // (listed as that asset)
    else if (c.picture) cx.unverifiable.push({ nodeId: of.nodeId, name: of.name, field: "picture", expected: null, why: `what this <${c.tag}> draws itself is a picture in the capture: its box is compared, the picture is not \u2014 check it by eye` });
    else if (typeof c.shows === "string") {
      if (c.texts.length) continue; // (compared as those layers are)
      cx.fieldsChecked++;
      if (normText(c.shows)) cx.push(of, "text", "high", { want: null, got: c.shows, delta: null }, { note: `the <${c.tag}> shows these words, its layer has no text` });
    }
  }
}
/** the node's deltas capped by how the element was found (and by a `match (size)` row) */
function capSeverity(cx: CompareCtx, n: NodeCtx, own: VerifyDelta[], sizeRow: VerifyDelta | undefined): void {
  const { matchCapOf } = cx;
  const { spec, rawMatch } = n;
  // ---- severity is capped by how the element was found. tag / tag-shared-path / text / frame / a
  // shared component path / unstated: no cap; text-ordinal and tag-alias: at most medium; position and any matchedBy
  // outside the canonical vocabulary (a hand-written "position-partial-size", "structural"): at most low.
  const canon = MATCH_SYNONYM[rawMatch] ?? rawMatch;
  const cap: DeltaSeverity | null = rawMatch === "" || NO_CAP.has(canon) ? null : MEDIUM_CAP.has(canon) ? "medium" : "low";
  if (cap) matchCapOf.set(String(spec.nodeId), cap);
  for (const d of [...own, ...(sizeRow ? [sizeRow] : [])]) {
    let sev = d.severity;
    const why: string[] = [];
    const by: NonNullable<VerifyDelta["cappedBy"]> = [];
    if (sizeRow && d !== sizeRow && SEVERITY_RANK[sev] < SEVERITY_RANK.low) { sev = "low"; by.push("size"); why.push("capped at low: the matched element's size is far from the design's (see match (size))"); }
    // (recorded whenever the match cap is below the ORIGINAL severity — it still binds if the size cap is lifted)
    if (cap && SEVERITY_RANK[d.severity] < SEVERITY_RANK[cap]) by.push("match");
    if (cap && SEVERITY_RANK[sev] < SEVERITY_RANK[cap]) { sev = cap;
      why.push(`capped at ${cap}: matched by ${rawMatch}${canon === rawMatch && !CANONICAL_MATCH.has(canon) ? " (not a canonical matchedBy)" : ""}, not by its data-dt-node tag — ` +
      `the element measured may not be the one the design means`); }
    if (sev !== d.severity) { d.cappedFrom = d.severity; d.cappedBy = by; d.severity = sev; d.note = d.note ? `${d.note}; ${why.join("; ")}` : why.join("; "); }
  }
}

/** the page's sideways overflow at the design width (a delta on the frame root) and its notes */
function pageOverflowOf(cx: CompareCtx): Pick<Graded, "pageNotes" | "rootF" | "pageOverflow"> {
  const { expectation, measured, deltas } = cx;
  // ---- the page scrolls sideways at the design width — a HIGH, waivable fidelity delta on the frame root (field
  // overflowX), read only from the probe's measurement pass (measured.page). Not judged when the page was not measured,
  // measured at another width, or the frame is designed to scroll sideways; an overflow the root clips (overflow-x
  // hidden/clip) cannot be scrolled to — a note, not a delta. No match cap: no element was matched.
  const pageRaw: unknown = measured.page;
  const page = isPageOverflow(pageRaw) ? pageRaw : undefined;
  const pageNotes: string[] = [];
  if (pageRaw !== undefined && !page) pageNotes.push("measured.page is not a page overflow block; ignored (page overflow: not measured)");
  const rootF = expectation.frame || {};
  let pageOverflow: PageOverflowCoverage = "not measured";
  if (page) {
    const over = page.scrollWidth - page.clientWidth;
    if (!num(rootF.w) || Math.abs(page.viewport.w - rootF.w) > 1) {
      pageOverflow = "not at design width";
      pageNotes.push(`page overflow was measured at a ${page.viewport.w}px viewport${num(rootF.w) ? `, the design is ${rootF.w}px wide` : " and the expectation states no frame width"} — ` +
        `not judged (measure at the design width)`);
    } else if (rootF.scroll === "horizontal" || rootF.scroll === "both") pageOverflow = "designed to scroll";
    else if (over <= 1) pageOverflow = "ok";
    else if (!page.scrollable) {
      pageOverflow = "clipped";
      pageNotes.push(`the page is ${page.scrollWidth}px wide in a ${page.clientWidth}px viewport but its root clips it (overflow-x: ${page.overflowX}) — content past the right edge cannot be scrolled to`);
    } else {
      pageOverflow = "overflows";
      const widest = page.offenders.slice(0, 3).map((o) => `${o.dt ? `\`${o.dt}\` ` : ""}${o.path} → ${r2(o.right)}px`).join(", ");
      if (typeof rootF.nodeId === "string") {
        deltas.push({ severity: "high", nodeId: rootF.nodeId, ...ifDefined("name", rootF.name), field: "overflowX", expected: page.clientWidth, actual: page.scrollWidth, delta: r2(over), unit: "px",
          note: `the page scrolls sideways at the design width${widest ? ` (widest: ${widest})` : ""} — accept it (verify-screen --accept --node ${rootF.nodeId} --field overflowX) only if intended` });
      }
    }
    // once — the shipped probe already notes quirks mode in measured.notes; compare adds its own only when it did not
    const probeNotedQuirks = Array.isArray(measured.notes) && measured.notes.some((n) => typeof n === "string" && n.includes("quirks mode"));
    if (page.compatMode && page.compatMode !== "CSS1Compat" && !probeNotedQuirks) pageNotes.push(`the page renders in quirks mode (document.compatMode ${page.compatMode}) — its overflow is measured off <body>`);
  }
  return { pageNotes, rootF, pageOverflow };
}
/** a note on each typography delta read off a container rather than the text run */
function typographyNotes(cx: CompareCtx): void {
  const { deltas, typographyOn } = cx;
  // ---- notes that change how far a delta can be trusted (the match caps above change severity)
  const addNote = (d: VerifyDelta, note: string): void => { d.note = d.note ? `${d.note}; ${note}` : note; };
  // (a TEXT spec's typography read off a container without the probe naming the text run is the container's font, not the
  // text's — a 500-weight <button> around a 400-weight <span>)
  const typoLabels = new Set(PROPERTIES.filter((p) => p.typography).flatMap((p) => p.shapes.map((s) => s.label)));
  for (const d of deltas) {
    const tag = typographyOn.get(String(d.nodeId));
    if (tag && typoLabels.has(d.field)) addNote(d, `typography read from a <${tag}>, not the text run — if the text sits in a child element, measure that element (the shipped probe does, and says textFrom)`);
  }
}
/** measured ids the expectation does not know */
function idsNotInExpectation(cx: CompareCtx): Pick<Graded, "measuredIdsNotInExpectation"> {
  const { expectation, hiddenSet, byId, expectedIds, viaSharedPath } = cx;
  // ---- measured ids the expectation does not know (the "134 measured vs 63 matched" case): a probe that
  // measured the wrong screen, a stale expectation, or ids on layers the export does not list.
  const knownIds = new Set([...expectedIds, ...hiddenSet, ...[expectation.frame, ...(expectation.frames || [])].map((f) => f && f.nodeId).filter((id): id is string => typeof id === "string")]);
  for (const id of expectedIds) { const alt = viaSharedPath(id); if (alt) knownIds.add(alt); }
  const measuredIdsNotInExpectation = [...byId.keys()].filter((id) => !knownIds.has(id));
  return { measuredIdsNotInExpectation };
}
/** tags/ids on the page that name no node of this expectation, classified (informational) */
function foreignTagsOf(cx: CompareCtx, g: Pick<Graded, "measuredIdsNotInExpectation">): Pick<Graded, "foreignTags"> {
  const { measured, specs, expectedIds } = cx;
  const { measuredIdsNotInExpectation } = g;
  // ---- tags on the page that name no node of this expectation (the shipped probe's tagsNotInExpectation) and
  // a hand-written probe's measured ids outside it, classified: prefixDrift — the `;` suffix of an expected id under
  // another instance prefix (a stale id table, another pull's ids); alias — another screen's id for one of these
  // nodes; unknown — neither. Informational: the verdict never reads it.
  const tniRaw: unknown = measured.tagsNotInExpectation;
  const tni = isJsonObject(tniRaw) && typeof tniRaw.count === "number" && Array.isArray(tniRaw.ids)
    ? { count: tniRaw.count, ids: tniRaw.ids.filter(isJsonObject).map((r) => r.id).filter((x): x is string => typeof x === "string") } : null;
  const foreignListed = [...new Set([...(tni ? tni.ids : []), ...measuredIdsNotInExpectation])];
  const foreignTotal = (tni ? Math.max(tni.count, tni.ids.length) : 0) + measuredIdsNotInExpectation.filter((id) => !(tni && tni.ids.includes(id))).length;
  const expectedSuffixes = new Set([...expectedIds].map(idSuffix).filter((x): x is string => x !== null));
  const aliasIds = new Set(specs.flatMap((sp) => sp.aliases || []));
  const foreignClass = (id: string): "prefixDrift" | "alias" | "unknown" => { const sf = idSuffix(id); return sf !== null && expectedSuffixes.has(sf) ? "prefixDrift" : aliasIds.has(id) ? "alias" : "unknown"; };
  const prefixDrift = foreignListed.filter((id) => foreignClass(id) === "prefixDrift").length;
  const aliasTags = foreignListed.filter((id) => foreignClass(id) === "alias").length;
  // (ids past the probe's list of 50 are not classified — they count as unknown)
  const foreignTags = foreignTotal > 0 ? { total: foreignTotal, prefixDrift, alias: aliasTags, unknown: foreignTotal - prefixDrift - aliasTags,
    sample: [...foreignListed.filter((id) => foreignClass(id) === "unknown"), ...foreignListed.filter((id) => foreignClass(id) !== "unknown")].slice(0, 5) } : undefined;
  return { foreignTags };
}
/** measured keys the probe never reported under the canonical key */
function fieldsNeverMeasuredOf(cx: CompareCtx): Pick<Graded, "fieldsNeverMeasured"> {
  const { unknownKeys, census } = cx;
  // ---- measured keys a stated property reads that the probe never reported under the canonical key
  const fieldsNeverMeasured: VerifyCoverageV2["fieldsNeverMeasured"] = [];
  for (const [key, c] of census) {
    if (PROPERTIES.some((p) => p.optional && p.shapes.some((s) => s.census === key))) continue; // listed under `unverifiable` instead
    if (c.expected > 0 && c.present === 0) {
      const hinted = [...unknownKeys.keys()].filter((k) => KEY_HINTS[k] === key);
      fieldsNeverMeasured.push({ field: key, expectedOn: c.expected, measuredOn: 0, ...(hinted.length ? { probeSent: hinted } : {}) });
    }
  }
  return { fieldsNeverMeasured };
}
/** component evidence — the instance sets the probe could point at (not presence) */
function componentEvidence(cx: CompareCtx): Pick<Graded, "comps" | "bySet" | "untaggedInstanceSets" | "setsViaSharedPath"> {
  const { expectation, measured, opts, hiddenSet, byId, viaSharedPath } = cx;
  // ---- component evidence. NOT presence: this is how many instance sets the probe could point at
  // (a data-dt-node id, a reported setName, or a shared-component path). A correct build that tags
  // nothing scores 0 here and a build that tags everything scores 100% without a pixel checked,
  // so it never fails a screen on its own; only an explicit `present: false` does.
  const comps: MeasuredComponent[] = [...(Array.isArray(measured.components) ? measured.components : []), ...(Array.isArray(opts.components) ? opts.components : [])];
  const reported = comps.filter((c) => c && c.present !== false);
  const namesSeen = new Set(reported.map((c) => String(c.setName || c.name || c)));
  const idsSeen = new Set([...reported.map((c) => c.nodeId).filter(Boolean).map(String), ...byId.keys()]);
  const bySet = new Map<string, { setName: string; setKey?: string; nodeIds: string[]; instances: number }>();
  for (const i of expectation.instances || []) {
    if (hiddenSet.has(String(i.nodeId))) continue;
    const k = i.setName || i.name;
    const e = getOrInit(bySet, k, () => ({ setName: k, ...ifDefined("setKey", i.setKey), nodeIds: [], instances: 0 }));
    e.instances++;
    e.nodeIds.push(i.nodeId);
  }
  const untaggedInstanceSets: VerifyReportV2["untaggedInstanceSets"] = [];
  let setsViaSharedPath = 0;
  for (const [k, v] of bySet) {
    if (namesSeen.has(k) || v.nodeIds.some((id) => idsSeen.has(String(id)))) continue;
    if (v.nodeIds.some((id) => viaSharedPath(id))) { setsViaSharedPath++; continue; }
    untaggedInstanceSets.push(v);
  }
  return { comps, bySet, untaggedInstanceSets, setsViaSharedPath };
}
/** the shared shell, counted apart (informational), and the untagged sets inside it */
function sharedShellOf(
  cx: CompareCtx,
  g: Pick<Graded, "untaggedInstanceSets">,
): Pick<Graded, "sharedShell" | "untaggedInstanceSetsInShell" | "untaggedOnScreen"> {
  const { expectation, hiddenSet, specs, matchKind, plan: { anchors }, folded } = cx;
  const { untaggedInstanceSets } = g;
  // ---- the shared shell, counted apart (informational — never the verdict). An OUTERMOST instance
  // (an `I<instance>;…` id names its outermost instance; a plain id is one when it is an instance) is a shared shell
  // when any node under it was matched through ANOTHER screen's id (tag-shared-path, tag-alias, compare's shared
  // component path), or the plan marks it (anchors[<instance id>].shared: true).
  const visibleInstances = (expectation.instances || []).filter((i) => !hiddenSet.has(String(i.nodeId)));
  const instanceById = new Map(visibleInstances.map((i) => [String(i.nodeId), i]));
  const outermostOf = (id: string): string | null => {
    const outer = id.startsWith("I") && id.includes(";") ? id.slice(1, id.indexOf(";")) : id;
    return instanceById.has(outer) ? outer : null;
  };
  const foldedIds = new Set(folded.map((f) => f.nodeId));
  const shellGroups = new Map<string, { expected: number; measured: number; viaOther: boolean }>();
  for (const sp of specs) {
    const id = String(sp.nodeId);
    const outer = outermostOf(id);
    if (!outer || foldedIds.has(id)) continue;
    const g = getOrInit(shellGroups, outer, () => ({ expected: 0, measured: 0, viaOther: false }));
    g.expected++;
    const how = matchKind.get(id);
    if (how !== undefined) g.measured++;
    if (how === "tag-shared-path" || how === "tag-alias" || how === "shared-component-path") g.viaOther = true;
  }
  const shellIds = new Set([...shellGroups].filter(([id, g]) => g.viaOther || (anchors[id] && anchors[id].shared === true)).map(([id]) => id));
  const sharedShell: VerifyCoverageV2["sharedShell"] = shellIds.size ? (() => {
    const rows = [...shellIds].map((id) => { const i = instanceById.get(id); const g = shellGroups.get(id);
      return { nodeId: id, name: i ? i.name : id, ...ifDefined("setName", i && i.setName), expected: g ? g.expected : 0, measured: g ? g.measured : 0 }; });
    return { instances: rows, expected: rows.reduce((a, r) => a + r.expected, 0), measured: rows.reduce((a, r) => a + r.measured, 0) };
  })() : undefined;
  // an untagged instance set that lives only inside the shared shell is not this screen's work — listed apart
  const untaggedInstanceSetsInShell = untaggedInstanceSets.filter((v) => shellIds.size > 0 && v.nodeIds.every((id) => { const o = outermostOf(String(id)); return o !== null && shellIds.has(o); }));
  const untaggedOnScreen = untaggedInstanceSets.filter((v) => !untaggedInstanceSetsInShell.includes(v));
  return { sharedShell, untaggedInstanceSetsInShell, untaggedOnScreen };
}
/** the component sets the probe reported absent (present: false) */
function componentsAbsentOf(g: Pick<Graded, "comps" | "bySet">): Pick<Graded, "componentsAbsent"> {
  const { comps, bySet } = g;
  const componentsAbsent: VerifyReportV2["componentsAbsent"] = [];
  for (const c of comps.filter((c) => c && c.present === false)) {
    const set = [...bySet.values()].find((v) => v.setName === (c.setName || c.name) || (c.nodeId !== undefined && v.nodeIds.includes(c.nodeId)));
    if (set) componentsAbsent.push({ setName: set.setName, nodeIds: set.nodeIds, ...ifDefined("detail", c.detail || c.note) });
  }
  return { componentsAbsent };
}
/** the run's integrity (another or no expectation, other code, an unfinished run, another measured file) — ranked first in the verdict */
function runIntegrity(cx: CompareCtx): Pick<Graded, "st" | "integrity" | "measuredRun"> {
  const { measured, opts } = cx;
  const st = opts.status && opts.status.status !== "v1" ? opts.status.status : null;
  // the measured file bound to the expectation on disk and to the run beside it (report-freshness.ts)
  const bound = bindMeasured({ expectationSha256: opts.expectationSha256, measured, measuredSha256: opts.measuredSha256, run: st });
  const has = (k: MeasuredReason["kind"]): MeasuredReason | undefined => bound.find((r) => r.kind === k);
  const integrity: string[] = [];
  // the run's integrity, ranked FIRST. When any of these holds, the numbers below belong to an unverified
  // run (another expectation, no expectation, an unfinished run, another measured file) — so the verdict is
  // `incomplete` even with high mismatches: a `fail` would grade numbers nothing ties to this design and run.
  // The report is still written (the coverage-baseline chain stays intact).
  const otherExp = has("other-expectation"), noExp = has("no-expectation");
  let otherMeasured: MeasuredReason | undefined;
  if (otherExp) integrity.push(`${measuredText(otherExp)} — re-measure`);
  if (noExp) integrity.push(`${measuredText(noExp)} — nothing ties these numbers to this design; re-measure with the shipped probe`);
  // measured in another scheme, or with another kind of pointer, than the design is to be checked in (a file that states neither
  // is light with a mouse: how every probe before measured)
  if (measured.mode !== "static-only" && !sameEmulation(cx.expectation.emulate, measured.emulate))
    integrity.push(`the page was measured in ${emulationText(measured.emulate)}, but the expectation asks for ${emulationText(cx.expectation.emulate)}: re-measure`);
  // the code on disk is not (or cannot be shown to be) the code these numbers were read from
  for (const r of opts.codeReasons ?? []) integrity.push(codeText(r));
  // a measured file that names its run, beside no status of that run (none found, a v1 file, another run's) —
  // nothing recorded it as that run's (the probe's status write was refused, or another run has started since).
  // Only when compare looked for one (opts.status null or set; undefined = an in-process caller that passed none).
  const measuredRun = typeof measured.runId === "string" && measured.runId ? measured.runId : undefined;
  // the set the advice's --status commands name: the one the CLI keyed the status by (never the status's own `screen`)
  const screen = opts.status?.screen;
  const S = screen !== undefined ? shellArg(screen) : "<Layer>__<id>";
  if (measuredRun !== undefined && opts.status !== undefined && (st === null || has("other-run"))) {
    integrity.push(`the measured file was taken in run ${measuredRun}, but ` +
      `${st ? `${opts.status ? opts.status.file : "the status"} is run ${st.runId}` : opts.status && opts.status.status === "v1" ? `${opts.status.file} is an older hand-written status` : "no status file was found"} ` +
      `— ${INTEGRITY_PHRASES.unrecorded}; ` +
      // a run still open is the current one (never record this file over it). Beside an ended run, measure again: a
      // record of this run replaces that run in the status, and nothing here tells whether this run itself ended (a
      // later probe that took it over ended it) — a record would revive it, and over a `failed` / `blocked` it would
      // hide that outcome too
      `${!st ? `record it with --status ${S} --phase measured --run ${measuredRun}, or re-measure`
        : st.phase === "done" ? "measure again"
        : TERMINAL_PHASES.includes(st.phase) ? `measure again (a record of run ${measuredRun} now would hide run ${st.runId}'s ${st.phase} outcome)`
        : `run ${st.runId} is the current run — re-measure in it (never record run ${measuredRun} over it)`}`);
  } else if (st) {
    // the measured file's own run — or, for one that names no run (written by hand on a native stack, which
    // --status … --phase measured records by its sha), the run whose status is beside it: unfinished, recording
    // another measured file, or (a file naming no run) recording none. Membership is the run id and the recorded sha,
    // never a timestamp.
    const stFile = opts.status ? opts.status.file : "status.json";
    // the next step for a hand-written file beside an ended run: record it in a run of its own
    const record = measuredRun === undefined && TERMINAL_PHASES.includes(st.phase)
      ? ` — a measured file that names no run is tied to a run by recording it: --status ${S} --phase starting --new-run, then --status ${S} --phase measured --run <id>` : "";
    if (!MEASURED_PHASES.includes(st.phase)) integrity.push(`${stFile} (run ${st.runId}, rev ${st.rev}) is at phase ${st.phase} ${INTEGRITY_PHRASES.unfinished}${st.detail ? ` (${st.detail})` : ""}`);
    else if ((otherMeasured = has("other-measured")) !== undefined)
      integrity.push(`${measuredText(otherMeasured, stFile)} — measured again outside run ${st.runId}?${record}`);
    else if (measuredRun === undefined && !st.measuredSha256)
      integrity.push(`${stFile} (run ${st.runId}, phase ${st.phase}) records no measured file, and this one names no run — nothing ties it to that run${record}`);
  }
  return { st, integrity, measuredRun };
}
/** the interaction evidence by provenance — the run-bound probe's rows, the agent's rows */
function interactionEvidence(
  cx: CompareCtx,
  g: Pick<Graded, "st" | "integrity" | "measuredRun">,
): Pick<Graded,
  "measuredRows" | "allEvidence" | "probeBound" | "probeRows" | "exercised" | "interactionEvidenceOnHidden" | "expectedKeys"
> {
  const { expectation, measured, opts, hiddenSet } = cx;
  const { st, integrity, measuredRun } = g;
  // ---- interactions: the export says what each control does; did it? Three states, not two:
  // pass (driven, with the selector that was driven), fail (driven, did not work), not-probed
  // (nobody drove it — which is neither, so it is never filed as a "not measured" detail under result "fail").
  const measuredRows: InteractionEvidence[] = Array.isArray(measured.interactions) ? measured.interactions : [];
  const allEvidence: InteractionEvidence[] = [...measuredRows, ...(Array.isArray(opts.interactions) ? opts.interactions : [])];
  // evidence precedence by PROVENANCE, never by a self-declared field. The measured file's rows are the shipped
  // probe's own (authoritative) only when the file is bound to a finished run: the shipped probe's identity, a runId,
  // the run's status naming that run AND this measured file's sha (verify-run's `done`), and no integrity failure.
  // Otherwise every row is agent evidence (later wins: measured rows, then --interactions).
  const probeBound = isProbeIdentity(measured.probe) && measuredRun !== undefined && st !== null && st.runId === measuredRun
    && !!st.measuredSha256 && st.measuredSha256 === opts.measuredSha256 && integrity.length === 0;
  const fromMeasured = new Set(measuredRows);
  const probeRows = new Map<string, InteractionEvidence>(); // P: the run-bound probe's rows (a budget-cut row is no evidence)
  const exercised = new Map<string, InteractionEvidence>(); // A: the agent's rows (and a measured file's that is not run-bound)
  let interactionEvidenceOnHidden = 0;
  const expectedKeys = new Set((expectation.interactions || []).map((i) => String(i.nodeId) + "|" + i.trigger));
  for (const r of allEvidence) {
    if (!r || r.nodeId == null) continue;
    if (hiddenSet.has(String(r.nodeId))) { interactionEvidenceOnHidden++; continue; }
    const key = String(r.nodeId) + "|" + String(r.trigger || "on_click").toLowerCase();
    if (probeBound && fromMeasured.has(r)) { if (r.cut !== "budget") probeRows.set(key, r); continue; }
    exercised.set(key, r); // later evidence wins
  }
  return { measuredRows, allEvidence, probeBound, probeRows, exercised, interactionEvidenceOnHidden, expectedKeys };
}
/** each designed interaction graded on its evidence (pass / fail / not-probed / undesigned / descoped) */
function gradeInteractions(
  cx: CompareCtx,
  g: Pick<Graded, "pageNotes" | "measuredRows" | "probeBound" | "probeRows" | "exercised">,
): Pick<Graded,
  "exportSha" | "interactions" | "interactionsFailed" | "interactionsNotProbed" | "interactionsPassed" | "interactionsUndesigned" |
  "interactionsDescoped"
> {
  const { expectation, measured, plan, hiddenSet, inputNotes, reopened, unused } = cx;
  const { pageNotes, measuredRows, probeBound, probeRows, exercised } = g;
  // the export this round grades against — a descope or a waiver accepted on another one is reopened
  const exportSha = expectation.exportContentSha256;
  // expectation.tolerance carries textInk — one without it was written by an older
  // verify-screen (TEXT box widths, no paddingSkip/aliases)
  inputNotes.push(...pageNotes);
  if (expectation.tolerance && isJsonObject(expectation.tolerance) && expectation.tolerance.textInk === undefined)
    inputNotes.push("expectation written by an older verify-screen (TEXT box widths, no aliases) — re-run --expect");
  // the owner's descopes — bound to the export like a waiver; a re-export reopens them (owner-decisions.ts)
  const designed = (expectation.interactions || []).filter((i) => !hiddenSet.has(String(i.nodeId)));
  const scopes = descopeRound(plan.descopes, designed, exportSha);
  inputNotes.push(...scopes.notes);
  reopened.push(...scopes.reopened);
  if (!probeBound && isProbeIdentity(measured.probe) && measuredRows.length)
    inputNotes.push("the measured file's interaction rows are not run-bound (no finished run's status names this measured file) — graded as agent evidence");
  const interactions = designed.map((i): VerifyInteractionResult => {
    const key = String(i.nodeId) + "|" + i.trigger;
    const p = probeRows.get(key), a = exercised.get(key);
    // ok:true passes only with the evidence (one element, an outcome the action produces, no reload)
    const gapsOf = (h: InteractionEvidence | undefined): string[] | null => (h && h.ok === true && h.result !== "not-probed" ? evidenceGaps(h, i.action) : null);
    // a probe pass of an overlay/swap also needs the destination frame's tag inside the element that opened
    const act = String(i.action).toLowerCase();
    const needsInside = !!i.destinationId && (act === "overlay" || act === "swap");
    const pGaps = gapsOf(p);
    const pInside = !needsInside || (!!p && !!p.destination && p.destination.inside === true && p.destination.nodeId === i.destinationId);
    const pPass = pGaps !== null && pGaps.length === 0 && pInside;
    // (1) a run-bound probe pass wins; (2)/(3) a probe pass without the tag inside, a miss, a not-run or a fail never
    // overrides an agent row — the agent's is graded; no agent row → the probe's, as it is
    const hit = p && pPass ? p : a ?? p;
    const fromProbe = !!hit && hit === p;
    const insideMiss = fromProbe && pGaps !== null && pGaps.length === 0 && !pInside;
    const gaps = fromProbe ? (insideMiss ? [] : pGaps) : gapsOf(hit);
    const worked = fromProbe ? pPass : gaps !== null && gaps.length === 0;
    const overridden = fromProbe && pPass && a && !(a.ok === true && (gapsOf(a) ?? []).length === 0)
      ? `agent row ok: ${a.ok === undefined ? "(none)" : String(a.ok)}${a.detail ? ` — ${a.detail}` : ""}` : undefined;
    if (overridden) inputNotes.push(`${i.nodeId} (${i.trigger}): the run-bound probe's pass overrides the agent's row (${overridden})`);
    const row: VerifyInteraction = { nodeId: i.nodeId, name: i.name, trigger: i.trigger, ...ifDefined("action", i.action), ...ifDefined("destinationId", i.destinationId),
      ...(i.destinationExported === false ? { destinationExported: false } : {}),
      ...(i.source === "plan" ? { source: "plan" as const, ...ifDefined("expect", i.expect) } : {}) };
    const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
    const said = hit ? { ...ifDefined("outcome", typeof hit.outcome === "string" ? hit.outcome : undefined), ...ifDefined("navEvents", typeof hit.navEvents === "number" ? hit.navEvents : undefined),
      ...(probeBound ? { evidenceFrom: fromProbe ? "probe" as const : "agent" as const } : {}),
      ...ifDefined("activation", str(hit.activation)), ...ifDefined("detectedBy", str(hit.detectedBy)), ...ifDefined("revealedBy", str(hit.revealedBy)), ...ifDefined("overridden", overridden) } : {};
    // whose words a detail quotes — the run-bound probe's, else agent evidence (a measured file's rows that are not run-bound too)
    const saidBy = fromProbe ? "probe said" : "agent evidence said";
    // removed from the graded set before grading; evidence that it works anyway is noted, never graded.
    const noHover = expectation.emulate?.mobile === true && HOVER_TRIGGERS.has(String(i.trigger).toLowerCase());
    // …nor a mouse: a row that SAYS it was taken with one, or that a hover showed its opener, is no evidence of a tap
    // (a row that says nothing of how it was pressed is graded as it is: a click cannot be told from a tap then)
    const byMouse = expectation.emulate?.mobile === true && !noHover && hit?.ok === true && hit.result !== "not-probed"
      ? [...(String(hit.activation).toLowerCase() === "mouse" ? ["taken with a mouse"] : []), ...(str(hit.revealedBy) !== undefined ? [`reached by a hover (on ${hit.revealedBy})`] : [])].join(" and ") : "";
    const scoped = scopes.descopeOf(i);
    if (scoped) return Object.assign(row, { result: "descoped" as const, detail: `descoped by ${scoped.decidedBy} (${scoped.decidedAt}): ${scoped.reason}`,
      ...(worked && !noHover && !byMouse ? { note: "descoped but works — the probe drove it successfully; drop the descope?" } : {}) });
    // its destination was never exported — nothing designed to arrive at. A probe showing it working still passes.
    if (i.destinationExported === false && (!worked || noHover || byMouse)) return Object.assign(row,
      { result: "undesigned" as const, detail: `destination ${i.destinationId} is not in this Figma file's export — nothing designed to check it against${hit && hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}` });
    // (whatever the evidence says: it was taken with a mouse)
    if (noHover) return Object.assign(row, { result: "not-probed" as const, detail: `${NOT_ON_TOUCH}${hit && hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}` });
    if (hit && byMouse) return Object.assign(row, { result: "not-probed" as const, detail: `${NOT_BY_MOUSE(byMouse)}${hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}`, ...ifDefined("selector", hit.selector), ...said });
    if (!hit) return Object.assign(row, { result: "not-probed" as const, detail: "no probe result for this node and trigger" });
    const count = Number(hit.selectorCount);
    if (hit.result === "not-probed" || hit.ok === null || hit.ok === undefined) return Object.assign(row, { result: "not-probed" as const, ...ifDefined("detail", hit.detail), ...(probeBound ? said : {}) });
    if (hit.ok === false) return Object.assign(row, { result: "fail" as const, ...ifDefined("detail", hit.detail), ...ifDefined("selector", hit.selector), ...said });
    if (insideMiss) {
      return Object.assign(row, { result: "not-probed" as const,
        detail: `probe pass without the destination tag inside the opened element — tag the root of what opens with ` +
        `data-dt-node="${i.destinationId}"${p && p.destination ? ` (the probe found ${p.destination.count} element(s) tagged ${p.destination.nodeId}, none inside it)` : ""}` +
        `${hit.detail ? `; probe said: ${hit.detail}` : ""}`, ...ifDefined("selector", hit.selector), ...said });
    }
    // ok:true is a claim; the evidence is the selector that was driven and proof it matched something.
    // An agent can credit hidden popup rows with hovers on unrelated controls.
    // The outcome and the navigation count too — a reload can read as "the dialog opened".
    if (!worked || !hit.selector) {
      return Object.assign(row, { result: "not-probed" as const, detail: `reported ok without evidence — ${(gaps || []).join("; ")}${hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}`,
        ...ifDefined("selector", hit.selector), ...said });
    }
    return Object.assign(row, { result: "pass" as const, ...ifDefined("detail", hit.detail), selector: hit.selector, selectorCount: count, ...said });
  });
  const interactionsFailed = interactions.filter((i) => i.result === "fail");
  const interactionsNotProbed = interactions.filter((i) => i.result === "not-probed");
  const interactionsPassed = interactions.filter((i) => i.result === "pass");
  const interactionsUndesigned = interactions.filter((i) => i.result === "undesigned");
  const interactionsDescoped = interactions.filter((i) => i.result === "descoped");
  unused.push(...scopes.unused);
  return { exportSha, interactions, interactionsFailed, interactionsNotProbed, interactionsPassed, interactionsUndesigned, interactionsDescoped };
}
/** evidence for no designed interaction, each with a hint when a designed one is near */
function unmatchedEvidence(
  cx: CompareCtx,
  g: Pick<Graded, "allEvidence" | "expectedKeys">,
): Pick<Graded, "unexpectedInteractionEvidence" | "unmatchedInteractionEvidence"> {
  const { expectation, hiddenSet, specs } = cx;
  const { allEvidence, expectedKeys } = g;
  const unexpectedRows = allEvidence.filter((r) => r && r.nodeId != null && !hiddenSet.has(String(r.nodeId)) && !expectedKeys.has(String(r.nodeId) + "|" + String(r.trigger || "on_click").toLowerCase()));
  const unexpectedInteractionEvidence = unexpectedRows.length;
  // name each unmatched result (once per nodeId + trigger) and, when a designed interaction is near, say which —
  // the evidence was probably meant for it (a trigger written `on_click(name link)`, an ancestor's id).
  const designed = (expectation.interactions || []).filter((i) => !hiddenSet.has(String(i.nodeId)));
  const specAnc = new Map(specs.map((sp) => [String(sp.nodeId), sp.ancestorIds || []]));
  const unmatchedInteractionEvidence: Array<{ nodeId: string; trigger: string; hint?: string }> = [];
  const unmatchedSeen = new Set<string>();
  for (const r of unexpectedRows) {
    const nodeId = String(r.nodeId), trigger = String(r.trigger || "on_click");
    const key = nodeId + "|" + trigger.toLowerCase();
    if (unmatchedSeen.has(key)) continue;
    unmatchedSeen.add(key);
    const bare = trigger.toLowerCase().replace(/\s*[(:[].*$/, "").trim();
    const sameNode = designed.filter((i) => String(i.nodeId) === nodeId);
    const exact = sameNode.find((i) => i.trigger === bare);
    const kin = designed.find((i) => i.trigger === bare && (specAnc.get(String(i.nodeId)) || []).includes(nodeId))
      ?? designed.find((i) => i.trigger === bare && (specAnc.get(nodeId) || []).includes(String(i.nodeId)));
    const hint = exact ? `use the expectation's trigger \`${exact.trigger}\` verbatim (not \`${trigger}\`)`
      : sameNode.length ? `this node's designed trigger is ${sameNode.map((i) => `\`${i.trigger}\``).join(" / ")}, not \`${trigger}\``
      : kin ? (`${(specAnc.get(String(kin.nodeId)) || []).includes(nodeId) ? "an ancestor" : "a descendant"} of the designed \`${kin.nodeId}\` ` +
        `${kin.name || ""} (${kin.trigger}) — report the result under the designed node's id`).replace("  (", " (")
      : undefined;
    unmatchedInteractionEvidence.push({ nodeId, trigger, ...ifDefined("hint", hint) });
  }
  return { unexpectedInteractionEvidence, unmatchedInteractionEvidence };
}
/** "Inferred, not designed" — what the build does that the design never drew (never a verdict reason) */
function inferredRows(cx: CompareCtx, g: Pick<Graded, "interactions">): Pick<Graded, "inferred" | "inferredHead" | "inferredUndesigned"> {
  const { measured, opts, specs, undrawnStates, inputNotes } = cx;
  const { interactions } = g;
  // ---- "Inferred, not designed" — what the build does that the design never drew: an interaction only the
  // plan declares, a destination never exported (what opens is the build's reading), a state measured on a node whose
  // design draws none, and the verifier's own rows (measured.inferred[] / the evidence file's inferred[]). Judged
  // against best practice and the design's intent, never "matched" — listed and counted, NEVER a verdict reason.
  const inferred: InferredRow[] = [];
  // the headline counts each thing once — an interaction already counted "undesigned" is not counted again, and
  // one interaction with two rows (plan-declared AND an unexported destination) counts once
  let inferredHead = 0, inferredUndesigned = 0;
  for (const i of interactions) {
    if (i.source === "plan" || i.destinationExported === false) { if (i.result === "undesigned") inferredUndesigned++; else inferredHead++; }
    if (i.source === "plan") inferred.push({ kind: "plan-interaction", nodeId: i.nodeId, ...ifDefined("name", i.name), trigger: i.trigger, built: i.result,
      why: `declared by the plan (expect ${i.expect ?? "?"}) — the export carries no prototype link for it; graded as an interaction, but what it does was never drawn` });
    if (i.destinationExported === false) inferred.push({ kind: "undesigned-interaction", nodeId: i.nodeId, ...ifDefined("name", i.name), trigger: i.trigger, built: i.result,
      why: `its destination ${i.destinationId ?? "?"} was never exported — what it opens is the build's own reading of the design` });
  }
  const undrawnBy = new Map<string, number>();
  for (const u of undrawnStates) {
    undrawnBy.set(u.state, (undrawnBy.get(u.state) ?? 0) + 1);
    inferredHead++;
    inferred.push({ kind: "undrawn-state", nodeId: u.spec.nodeId, ...ifDefined("name", u.spec.name), state: u.state,
      why: `measured in its ${u.state} state, but the design draws no ${u.state} state for this node — the build's ${u.state} look is its own (not compared)` });
  }
  for (const [st0, n] of undrawnBy) inputNotes.push(`states.${st0} measured on ${n} node(s) whose design draws no ${st0} state — not compared (listed under Inferred, not designed)`);
  const specName = new Map(specs.map((sp) => [String(sp.nodeId), sp.name]));
  const unknownIds = new Set<string>();
  const agentRows = (raw: unknown, from: string): void => {
    if (raw === undefined) return;
    if (!Array.isArray(raw)) { inputNotes.push(`${from} inferred is not a list of {nodeId?, state, built, why?}; ignored`); return; }
    raw.forEach((r: unknown, k) => {
      const bad = (): void => { inputNotes.push(`${from} inferred[${k}] is not {nodeId?, state, built, why?} (state and built: non-empty strings); ignored`); };
      if (!isJsonObject(r)) return bad();
      const { nodeId, state: rs, built, why } = r;
      if (typeof rs !== "string" || !rs.trim() || typeof built !== "string" || !built.trim() || (nodeId !== undefined && typeof nodeId !== "string") || (why !== undefined && typeof why !== "string")) return bad();
      if (nodeId !== undefined && !specName.has(nodeId)) unknownIds.add(nodeId);
      inferredHead++;
      inferred.push({ kind: "agent", ...ifDefined("nodeId", nodeId), ...ifDefined("name", nodeId !== undefined ? specName.get(nodeId) : undefined), state: rs.trim(), built: built.trim(),
        why: why !== undefined && why.trim() ? why.trim() : "reported by the verifier: built, but the design draws no such state" });
    });
  };
  agentRows("inferred" in measured ? measured.inferred : undefined, "measured.json");
  agentRows(opts.inferred, "the --interactions evidence file's");
  if (unknownIds.size) inputNotes.push(`inferred[] row(s) name ${unknownIds.size} node id(s) not in this expectation: ${[...unknownIds].slice(0, 5).join(", ")}${unknownIds.size > 5 ? ", …" : ""} — listed as ` +
    `written (another screen's id, or a typo?)`);
  return { inferred, inferredHead, inferredUndesigned };
}
/** one input note for the backgrounds compared through the element that paints them */
function paintedByNote(cx: CompareCtx): void {
  const { paintedVia, inputNotes } = cx;
  // backgrounds compared through the element that paints them
  if (paintedVia.length) inputNotes.push(`background compared through the element that paints it on ${paintedVia.length} node(s) whose own background is transparent (paintedBy): ` +
    `${paintedVia.slice(0, 5).map((p) => `${p.nodeId} by its ${p.how}`).join(", ")}${paintedVia.length > 5 ? `, …and ${paintedVia.length - 5} more` : ""}`);
}
/** the plan's waivers — each accepts one delta while its design and values hold, else is reopened or unused (owner-decisions.ts) */
function applyWaivers(cx: CompareCtx, g: Pick<Graded, "componentsAbsent" | "exportSha" | "interactionsFailed">): Pick<Graded, "applied"> {
  const { plan, specs, deltas, notMeasured, fieldsNotMeasured, inputNotes, reopened, unused } = cx;
  const { componentsAbsent, exportSha, interactionsFailed } = g;
  const inkWidthNodes = new Set(specs.filter((sp) => sp.widthFrom === "renderBox").map((sp) => sp.nodeId));
  const r = waiverRound(plan.waivers, { deltas, exportSha, gaps: { notMeasured, fieldsNotMeasured, interactionsFailed, componentsAbsent }, inkWidthNodes });
  inputNotes.push(...r.notes);
  reopened.push(...r.reopened);
  unused.push(...r.unused);
  return { applied: r.applied };
}
/** an accepted `match (size)` row lifts the size cap on its node's other deltas (a match cap stays) */
function liftSizeCaps(cx: CompareCtx): void {
  const { deltas, matchCapOf } = cx;
  // ---- the owner accepted a `match (size)` row — the element IS the node, so the SIZE cap on its other
  // deltas is lifted (a real high then fails). A match-confidence cap stays: how the element was found is unchanged.
  for (const sz of deltas.filter((d) => d.field === "match (size)" && d.accepted)) {
    const mcap = matchCapOf.get(String(sz.nodeId));
    for (const d of deltas) {
      if (d === sz || d.nodeId !== sz.nodeId || !d.cappedFrom || !(d.cappedBy || []).includes("size")) continue;
      const orig = d.cappedFrom;
      const sev: DeltaSeverity = mcap && SEVERITY_RANK[orig] < SEVERITY_RANK[mcap] ? mcap : orig;
      d.severity = sev;
      if (sev === orig) { delete d.cappedFrom; delete d.cappedBy; } else d.cappedBy = ["match"];
      d.note = `${d.note ? `${d.note}; ` : ""}size cap lifted: the owner accepted this element (waiver on match (size))${sev !== orig ? ` — still capped at ${sev} by how it was matched` : ""}`;
    }
  }
}
/** presentational groups — one cause, many rows (counts and verdict stay per delta) */
function groupDeltas(cx: CompareCtx): void {
  const { specs, deltas } = cx;
  // ---- presentational groups — one cause, many rows. Counts and verdict stay per delta.
  // (a) a placement delta inside another node with a placement delta belongs to the OUTERMOST such ancestor's
  //     group (a footer pushed down carries its children with it);
  // (b) the same field with the same expected and actual on >=2 nodes is one group (one wrong token/class).
  // Trade-off: an independent defect inside a group's root is only visible in the member list.
  const specOf = new Map(specs.map((sp) => [String(sp.nodeId), sp]));
  const placed = new Map<string, VerifyDelta>();
  for (const d of deltas) if (d.field === "placement") placed.set(String(d.nodeId), d);
  for (const d of placed.values()) {
    const anc = (specOf.get(String(d.nodeId))?.ancestorIds || []).filter((a) => placed.has(a));
    const root = anc[anc.length - 1];
    if (root) { d.group = `placement:${root}`; const r = placed.get(root); if (r) r.group = `placement:${root}`; }
  }
  const sameKey = new Map<string, VerifyDelta[]>();
  for (const d of deltas) if (!d.group) getOrInit(sameKey, JSON.stringify([d.field, d.expected, d.actual]), () => []).push(d);
  for (const [k, list] of sameKey) {
    if (list.length < 2) continue;
    const gid = `same:${sha256Hex(k).slice(0, 8)}`;
    for (const d of list) d.group = gid;
  }
}
/** the open deltas and their counts (accepted ones leave them) */
function openCounts(cx: CompareCtx): Pick<Graded, "open" | "high" | "medium" | "accepted" | "highCauses"> {
  const { deltas } = cx;
  const open = deltas.filter((d) => !d.accepted);
  const high = open.filter((d) => d.severity === "high").length;
  const medium = open.filter((d) => d.severity === "medium").length;
  const accepted = deltas.length - open.length;
  const openHigh = open.filter((d) => d.severity === "high");
  const highCauses = new Set(openHigh.map((d, i) => d.group ?? `#${i}`)).size;
  return { open, high, medium, accepted, highCauses };
}
/** the steps the probe replayed to reach the screen, against the plan's navigate[] (never the verdict) */
function reachInputOf(cx: CompareCtx): Pick<Graded, "reachInput"> {
  const { measured, inputNotes, plan } = cx;
  // the steps the probe replayed to reach the screen, against the plan's navigate[] — informational, never the verdict
  const reachRaw: unknown = measured.reach;
  const reach = isProbeReach(reachRaw) ? reachRaw : undefined;
  if (reachRaw !== undefined && !reach && !inputNotes.some((n) => n.startsWith("measured.reach "))) inputNotes.push("measured.reach is not the probe's steps block; ignored");
  let reachInput: NonNullable<VerifyReportV2["inputs"]>["reach"];
  if (reach) {
    const nav = plan.navigate && plan.navigate.parsed;
    const planSha = nav && "steps" in nav ? stepsSha256(nav.steps) : null;
    const matchesPlan = nav === null ? null : planSha !== null && planSha === reach.sha256;
    reachInput = { sha256: reach.sha256, steps: reach.steps.length, source: reach.source, matchesPlan };
    if (matchesPlan === false) inputNotes.push(nav && "error" in nav ? `the plan's navigate ${nav.error} — the probe's steps (sha ${reach.sha256.slice(0, 12)}…) were not checked against it`
      : `the probe's steps (sha ${reach.sha256.slice(0, 12)}…, ${reach.source}) are not the plan's navigate (sha ${(planSha ?? "").slice(0, 12)}…) — measured another way than the plan says`);
  } else if (reachRaw === undefined && plan.file !== null && plan.navigate?.declared) {
    // the plan says how to reach the screen, the probe was never told — it measured the landing page
    inputNotes.push(`the plan declares navigate steps but the probe ran without --steps (${plan.file}) — it measured whatever the URL shows first; re-run the probe with --steps ${plan.file}`);
  }
  return { reachInput };
}
/** what the evidence is tied to (report.inputs) and whether anything rendered */
function evidenceInputs(
  cx: CompareCtx,
  g: Pick<Graded, "st" | "measuredRun" | "reachInput">,
): Pick<Graded, "probeIdentity" | "buildNow" | "inputs" | "staticOnly" | "artifactCheck" | "noRender"> {
  const { expectation, measured, opts, inputNotes, plan } = cx;
  const { st, measuredRun, reachInput } = g;
  // ---- what the evidence is tied to
  // (an in-process caller can hand over any object: a probe that is not an identity reads as unknown, with a note)
  const probeRaw: unknown = measured.probe;
  const probeIdentity = isProbeIdentity(probeRaw) ? probeRaw : undefined;
  const buildRaw: unknown = measured.build;
  const buildNow = isBuildIdentity(buildRaw) ? buildRaw : undefined;
  if (buildRaw !== undefined && !buildNow && !inputNotes.some((n) => n.startsWith("measured.build "))) inputNotes.push("measured.build is not a build identity; ignored (build: unknown)");
  if (opts.status && opts.status.status === "v1") inputNotes.push(`${opts.status.file} is an older hand-written status (no run id, no shas) — not checked; write it with verify-screen --status`);
  // the run the measured file names, else the run whose status beside it records this very file (its sha) — never a
  // run the file is not part of
  const runId = measuredRun ?? (st && st.measuredSha256 !== undefined && st.measuredSha256 === opts.measuredSha256 ? st.runId : undefined);
  if (probeRaw !== undefined && !probeIdentity && !inputNotes.some((n) => n.startsWith("measured.probe "))) inputNotes.push("measured.probe is not the shipped probe's identity; ignored (probe: unknown)");
  const inputs: VerifyReportV2["inputs"] = {
    expectationSchema: expectation.schema || "(none)",
    // what this report was computed against (report-freshness.ts: stampEvidence here; the code and waivers its `stamp`
    // gave the CLI) — what verify-build's freshness judge reads back
    ...stampEvidence({ expectation, expectationSha256: opts.expectationSha256, measuredSha256: opts.measuredSha256, measured }),
    ...ifDefined("code", opts.code || undefined),
    // Which probe produced these numbers: a hand-written probe is "unknown", and its numbers are not
    // comparable round to round — a changed probe changes what "measured" means.
    probe: probeIdentity ?? "unknown",
    ...ifDefined("waivers", plan.waiversInput),
    // the build the probe was served — "unknown" when it records none (a hand-written probe, an older one)
    build: buildNow ?? "unknown",
    ...ifDefined("runId", runId),
    ...(isEmulated(measured.emulate) ? { emulate: measured.emulate } : {}),
    ...ifDefined("reach", reachInput),
  };
  const staticOnly = measured.mode === "static-only";
  const artifactCheck = Array.isArray(opts.artifactCheck) ? opts.artifactCheck : null;
  const noRender = !!artifactCheck && !artifactCheck.some((a) => a.exists && a.image);
  return { probeIdentity, buildNow, inputs, staticOnly, artifactCheck, noRender };
}
/** the verdict, computed from the open items — integrity first */
function verdictOf(
  cx: CompareCtx,
  g: Pick<Graded,
    "fieldsNeverMeasured" | "componentsAbsent" | "integrity" | "interactionsFailed" | "interactionsNotProbed" | "interactionsDescoped" | "open" |
    "high" | "medium" | "accepted" | "staticOnly" | "noRender"
  >,
): Pick<Graded, "nodesExpected" | "reasons" | "lowConfidence" | "verdict"> {
  const { expectation, measured, legacy, specs, notMeasured, fieldsNotMeasured, fieldsReportedNull, folded, plan } = cx;
  const {
    fieldsNeverMeasured, componentsAbsent, integrity, interactionsFailed, interactionsNotProbed, interactionsDescoped, open, high, medium,
    accepted, staticOnly, noRender,
  } = g;
  // The verdict is COMPUTED. Coverage first — how much was looked at decides what the rest is worth.
  // (a spec a plan anchor folded into a measured ancestor is out of the denominator)
  const nodesExpected = specs.length - folded.length - cx.assetsUnplaced;
  const reasons: string[] = [];
  // the run's integrity (computed above, before the interactions — probe rows bind to it), ranked FIRST.
  reasons.push(...integrity);
  const integrityFailed = integrity.length > 0;
  // a capped delta keeps its lower severity, but the match behind it is not trusted — any open one
  // blocks a plain pass (and a pass-with-deviations): incomplete, never fail on its own
  const lowConfidence = open.filter((d) => d.cappedFrom !== undefined).length;
  if (lowConfidence) reasons.push(`${lowConfidence} delta(s) on low-confidence matches — tag these elements`);
  // a section of the plan that bound the expectation drifted since --expect (plan-binding.ts)
  reasons.push(...plan.reasons);
  if (legacy) reasons.push(`the expectation is ${expectation.schema || "unversioned"}, which predates hidden-layer filtering — regenerate it with --expect before trusting any number here`);
  if (cx.outdated.size) reasons.push(`${cx.outdated.size} text(s) in several styles were not judged: the expectation was written by an older version, which has only the first part's style \u2014 run verify-screen --expect again`);
  if (expectation.capture !== true) for (const f of cx.fontsNotDrawn.values()) if (!f.fine) reasons.push(`${f.more + 1} text(s) are not drawn with the design's font ${String(f.want)} but with ${[...f.drawn].join(", ")}: ${f.why === "loading" ? "the web font was still loading \u2014 measure again"
    : "the page declares no @font-face for it and the machine that measured has no such font \u2014 load it on the page, or measure on a machine that has it"}`);
  if (staticOnly) reasons.push(`not rendered — the probe reported static-only${measured.reason ? ` (${measured.reason})` : ""}`);
  if (noRender) reasons.push("no screenshot of this render exists on disk — nothing ties these numbers to a picture (write design/verify/<Layer>__<id>.png and list it in artifacts)");
  for (const f of fieldsNeverMeasured) reasons.push(`field '${f.field}' was present on 0 of the ${f.expectedOn} measured node(s) whose spec states ` +
    `it${f.probeSent ? ` (the probe sent '${f.probeSent.join("', '")}' — the canonical key is '${f.field}')` : ""}`);
  if (notMeasured.length) reasons.push(`${notMeasured.length} of ${nodesExpected} node spec(s) were never measured`);
  const bare = unmeasuredFrames(cx);
  if (bare.length && !staticOnly) reasons.push(`${bare.length} of the flow's ${(expectation.frames || []).length} screens were never measured: ${bare.join(", ")} — render each one and tag its root with its data-dt-node`);
  if (high) reasons.push(`${high} high-severity value mismatch(es)`);
  if (medium) reasons.push(`${medium} medium-severity value mismatch(es)`);
  if (componentsAbsent.length) reasons.push(`${componentsAbsent.length} component set(s) reported ABSENT from the build by the probe`);
  if (interactionsFailed.length) reasons.push(`${interactionsFailed.length} designed interaction(s) failed`);
  if (interactionsNotProbed.length) reasons.push(`${interactionsNotProbed.length} designed interaction(s) were not probed`);
  const hovered = fieldsNotMeasured.filter((f) => f.field === HOVER_STATE).length, fieldGapsOther = fieldsNotMeasured.length - hovered;
  if (hovered) reasons.push(`${hovered} layer(s) drawn hovered were not checked: a touch device has no hover`);
  if (fieldGapsOther) reasons.push(`${fieldGapsOther} value(s) on measured nodes were not reported by the probe${fieldsReportedNull ? ` (${fieldsReportedNull} reported null — the probe could not read them)` : ""}`);

  // Reasons come from OPEN items only. Nothing open, but something accepted or descoped → pass-with-deviations.
  const verdict: VerifyVerdict = reasons.length === 0 ? (accepted || interactionsDescoped.length ? "pass-with-deviations" : "pass")
    : integrityFailed ? "incomplete" : high || componentsAbsent.length || interactionsFailed.length ? "fail" : "incomplete";
  return { nodesExpected, reasons, lowConfidence, verdict };
}
/** report.coverage */
/** how the screen's exported assets fared, when any was checked */
function assetCoverage(cx: CompareCtx): Pick<VerifyCoverageV2, "assetIdentity"> | Record<string, never> {
  const unverified = cx.unverifiable.filter((u) => u.field === ASSET_IDENTITY).length;
  return cx.assetsVerified + cx.assetsWrong + unverified ? { assetIdentity: { verified: cx.assetsVerified, wrong: cx.assetsWrong, unverified } } : {};
}
function coverageOf(
  cx: CompareCtx,
  g: Pick<Graded,
    "pageOverflow" | "fieldsNeverMeasured" | "bySet" | "untaggedInstanceSets" | "setsViaSharedPath" | "sharedShell" | "probeBound" |
    "interactions" | "interactionsFailed" | "interactionsNotProbed" | "interactionsPassed" | "interactionsUndesigned" | "interactionsDescoped" |
    "accepted" | "nodesExpected"
  >,
): Pick<Graded, "coverage"> {
  const { expectation, notMeasured, fieldsNotMeasured, unverifiable, fieldsChecked, nodesMeasured, nodesMatchedByComponentPath, matchedByCensus, folded } = cx;
  const {
    pageOverflow, fieldsNeverMeasured, bySet, untaggedInstanceSets, setsViaSharedPath, sharedShell, probeBound, interactions, interactionsFailed,
    interactionsNotProbed, interactionsPassed, interactionsUndesigned, interactionsDescoped, accepted, nodesExpected,
  } = g;
  const coverage: VerifyCoverageV2 = {
    nodesExpected,
    nodesMeasured,
    nodesNotMeasured: notMeasured.length,
    nodesMatchedByComponentPath,
    fieldsChecked,
    fieldsNotMeasured: fieldsNotMeasured.length,
    fieldsNeverMeasured,
    valuesNotComparable: (expectation.notComparable || []).length,
    valuesUnverifiable: unverifiable.length,
    ...assetCoverage(cx),
    ...ifDefined("hiddenLayersSkipped", (expectation.counts && expectation.counts.hidden) || undefined),
    instanceSets: bySet.size,
    instanceSetsWithEvidence: bySet.size - untaggedInstanceSets.length,
    instanceSetsViaSharedPath: setsViaSharedPath,
    interactionsExpected: interactions.length,
    interactionsPassed: interactionsPassed.length,
    interactionsFailed: interactionsFailed.length,
    interactionsNotProbed: interactionsNotProbed.length,
    interactionsUndesigned: interactionsUndesigned.length,
    interactionsDescoped: interactionsDescoped.length,
    deltasAccepted: accepted,
    nodesFolded: folded.length,
    matchedBy: matchedByCensus,
    ...ifDefined("sharedShell", sharedShell),
    ...(probeBound ? { interactionsByProbe: interactions.filter((i) => i.evidenceFrom === "probe").length } : {}),
    pageOverflow,
  };
  return { coverage };
}
/** coverage against the previous round (never the verdict) */
function againstOf(cx: CompareCtx, g: Pick<Graded, "pageOverflow" | "probeIdentity" | "buildNow" | "nodesExpected">): Pick<Graded, "against"> {
  const { expectation, opts, specs, deltas, notMeasured, fieldsNotMeasured, unverifiable, nodesMeasured, absentGaps, placementGaps } = cx;
  const { pageOverflow, probeIdentity, buildNow, nodesExpected } = g;
  // ---- coverage against the previous round. Printed, recorded, and NEVER part of the verdict — a
  // round that measures 42 nodes where the last measured 185 is still judged on its own numbers, but it
  // cannot read as progress.
  let against: VerifyAgainst | undefined;
  if (opts.against) {
    const prev = opts.against.report;
    const pb: unknown = prev.inputs ? prev.inputs.build : undefined;
    const prevBuild = isBuildIdentity(pb) ? pb : null;
    const pc = prev.coverage;
    const shaOf = (p: unknown): string | null => (isJsonObject(p) && typeof p.sha256 === "string" ? p.sha256 : null);
    const prevSha = shaOf(prev.inputs && prev.inputs.probe), curSha = probeIdentity ? probeIdentity.sha256 : null;
    const prevExp = prev.inputs && typeof prev.inputs.expectationSha256 === "string" ? prev.inputs.expectationSha256 : null;
    against = {
      report: opts.against.file,
      nodesMeasured: { before: pc && num(pc.nodesMeasured) ? pc.nodesMeasured : null, after: nodesMeasured },
      nodesExpected: { before: pc && num(pc.nodesExpected) ? pc.nodesExpected : null, after: nodesExpected },
      probeChanged: prevSha === null && curSha === null ? null : prevSha !== curSha,
      expectationChanged: prevExp && opts.expectationSha256 ? prevExp !== opts.expectationSha256 : null,
      ...(Array.isArray(prev.deltas) ? { deltas: deltaChanges(prev.deltas, deltas,
        { notMeasured, fieldsNotMeasured, unverifiable, notComparable: expectation.notComparable || [], specIds: new Set([...specs, ...cx.wrappers.values()].map((sp) => String(sp.nodeId))), fadesUnread: (d) => (d.field === "opacity (inherited)" || cx.wrappers.has(d.nodeId)) && !cx.fadeRead.has(d.nodeId), absent: absentGaps, placementGaps, pageOverflow,
        sameMeasured: !!(opts.measuredSha256 && prev.inputs && prev.inputs.measuredSha256 === opts.measuredSha256) }) } : {}),
      // unknown when either side's hash is partial (bodies left out) — never "the same build" on a partial hash
      sameBuild: prevBuild && buildNow && !prevBuild.unhashed && !buildNow.unhashed ? prevBuild.assetsSha256 === buildNow.assetsSha256 : null,
    };
  }
  return { against };
}
/** the fidelity headline */
function headlineOf(
  cx: CompareCtx,
  g: Pick<Graded,
    "foreignTags" | "fieldsNeverMeasured" | "bySet" | "sharedShell" | "interactions" | "interactionsFailed" | "interactionsNotProbed" |
    "interactionsPassed" | "interactionsUndesigned" | "interactionsDescoped" | "unmatchedInteractionEvidence" | "inferredHead" |
    "inferredUndesigned" | "high" | "medium" | "accepted" | "highCauses" | "nodesExpected" | "lowConfidence" | "verdict" | "coverage" |
    "against"
  >,
): Pick<Graded, "headline"> {
  const { opts, keysSeen, unverifiable, fieldsChecked, nodesMeasured, folded, reopened } = cx;
  const {
    foreignTags, fieldsNeverMeasured, bySet, sharedShell, interactions, interactionsFailed, interactionsNotProbed, interactionsPassed,
    interactionsUndesigned, interactionsDescoped, unmatchedInteractionEvidence, inferredHead, inferredUndesigned, high, medium, accepted,
    highCauses, nodesExpected, lowConfidence, verdict, coverage, against,
  } = g;
  // the same build served although the code changed → the preview/dist was not rebuilt (never the verdict)
  const prevCode = opts.against && opts.against.report.inputs ? opts.against.report.inputs.code : undefined;
  // (report-freshness.ts codeChanged: only the files BOTH reports hashed; none in common → the git commits)
  const sameBuildServed = !!(against && against.sameBuild === true && codeChanged(prevCode, opts.code));
  const lost = against && against.deltas ? against.deltas.lostCoverage.length : 0;
  const unmatchedCount = unmatchedInteractionEvidence.length;
  const fell = against && against.nodesMeasured.before !== null && against.nodesMeasured.after < against.nodesMeasured.before;
  const mark = verdict.toUpperCase();
  // The headline's NEVER MEASURED slot is for a key the probe got wrong everywhere. One node
  // that states a field says nothing about the probe — its gap is already listed under that node (a real pull read
  // "'y' present in 0 of 74 measurements" off the frame root's one y).
  // A key no measured node carries at all is systemic too, however few specs state it (e.g. `fill`).
  const systemic = fieldsNeverMeasured.filter((f) => f.expectedOn >= NEVER_MEASURED_HEADLINE_MIN || f.probeSent || !keysSeen.has(f.field));
  const headline =
    `${mark} — ` +
    (systemic.length ? `NEVER MEASURED: ${systemic.map((f) => `'${f.field}' present on 0 of ${f.expectedOn} nodes that state it${f.probeSent ? ` (probe sent '${f.probeSent.join("', '")}')` : ""}`).join("; ")} · `
      : "") +
    `nodes measured ${nodesMeasured}/${nodesExpected}${folded.length ? ` (${folded.length} folded)` : ""}${sharedShell ? ` (shared shell ${sharedShell.measured}/${sharedShell.expected})` : ""} · ${fieldsChecked} ` +
      `values compared · ${high} high${highCauses < high ? ` (${highCauses} cause${highCauses === 1 ? "" : "s"})` : ""}, ${medium} medium` +
    (lowConfidence ? ` (+${lowConfidence} capped on low-confidence matches)` : "") +
    (accepted ? ` · ${accepted} accepted` : "") + (reopened.length ? ` · ${reopened.length} waiver(s) REOPENED` : "") + " · " +
    // (not a verdict reason, like ::placeholder colour — but never silent: an <img> icon's fill is not a pass)
    (unverifiable.length ? `${unverifiable.length} value(s) unverifiable by method · ` : "") +
    `interactions ${interactionsPassed.length} pass, ${interactionsFailed.length} fail, ${interactionsNotProbed.length} not-probed` +
    (interactionsUndesigned.length ? `, ${interactionsUndesigned.length} undesigned` : "") + (interactionsDescoped.length ? `, ${interactionsDescoped.length} descoped` : "") + ` of ${interactions.length} · ` +
    `data-dt-node/component evidence ${coverage.instanceSetsWithEvidence}/${bySet.size} instance sets (tag coverage, not presence)` +
    (against && fell ? ` · COVERAGE FELL ${against.nodesMeasured.before}→${against.nodesMeasured.after} vs ${against.report}` : "") +
    (against && against.probeChanged === true ? " · probe changed" : "") +
    // unmatched probe results — informational, never the verdict
    (unmatchedCount ? ` · ${unmatchedCount} probe result(s) matched no designed interaction` : "") +
    (inferredHead ? ` · ${inferredHead} inferred (not designed${inferredUndesigned ? `; the ${inferredUndesigned} undesigned interaction(s) are counted above` : ""})` : "") +
    (lost ? ` · LOST COVERAGE on ${lost} earlier delta(s)` : "") +
    (foreignTags ? ` · ${foreignTags.total} foreign tag(s) (${foreignTags.prefixDrift} prefix drift, ${foreignTags.alias} alias, ${foreignTags.unknown} unknown)` : "") +
    (sameBuildServed && against ? ` · SAME BUILD SERVED as ${against.report} although the code changed (stale preview/dist?)` : "") +
    // (light with a mouse is not said: it is what every other report is)
    (isEmulated(cx.measured.emulate) ? ` · ${emulationText(cx.measured.emulate)}` : "");
  return { headline };
}
/** report.visual, with the plan's "reference" deviations marked illustrative */
function visualOf(cx: CompareCtx, g: Pick<Graded, "rootF">): Pick<Graded, "visual"> {
  const { measured, opts, inputNotes, plan } = cx;
  const { rootF } = g;
  // ---- the plan's deviations with field "reference" — the reference PNG is illustrative for those nodes
  // (the designer drew a stand-in there). Shown on the VISUAL line and in the input notes; it never waives or changes a
  // delta (only an owner's waiver does).
  const visual = visualReport(measured.visual, opts.visualMalformed === true, { diff: opts.visualDiff ?? null, against: opts.against ?? null, noProbe: !isProbeIdentity(measured.probe) });
  const illustrative: NonNullable<ReportVisual["illustrative"]> = [];
  for (const { nodeIds, reason } of plan.reference)
    for (const id of nodeIds.length ? nodeIds : typeof rootF.nodeId === "string" ? [rootF.nodeId] : []) illustrative.push({ nodeId: id, reason });
  if (illustrative.length && plan.file !== null) {
    visual.illustrative = illustrative;
    visual.headline += ` (the plan marks the reference illustrative for ${illustrative.length} node(s))`;
    inputNotes.push(`${plan.file} marks the reference PNG illustrative (deviations field "reference") for ${illustrative.map((r) => r.nodeId).join(", ")} — ` +
      `the visual diff there shows a stand-in; no delta is waived or changed`);
  }
  return { visual };
}
/** the report */
function reportOf(
  cx: CompareCtx,
  g: Pick<Graded,
    "measuredIdsNotInExpectation" | "foreignTags" | "untaggedInstanceSetsInShell" | "untaggedOnScreen" | "componentsAbsent" | "integrity" |
    "interactionEvidenceOnHidden" | "interactions" | "interactionsFailed" | "interactionsNotProbed" | "interactionsUndesigned" |
    "interactionsDescoped" | "unexpectedInteractionEvidence" | "unmatchedInteractionEvidence" | "inferred" | "applied" | "open" | "high" |
    "medium" | "accepted" | "highCauses" | "inputs" | "staticOnly" | "artifactCheck" | "reasons" | "lowConfidence" | "verdict" | "coverage" |
    "against" | "headline" | "visual"
  >,
): VerifyReportV2 {
  const {
    expectation, measured, opts, hiddenSet, byId, duplicateNodeIds, unknownKeys, deltas, notMeasured, fieldsNotMeasured, unverifiable, folded,
    inputNotes, reopened, unused,
  } = cx;
  const {
    measuredIdsNotInExpectation, foreignTags, untaggedInstanceSetsInShell, untaggedOnScreen, componentsAbsent, integrity,
    interactionEvidenceOnHidden, interactions, interactionsFailed, interactionsNotProbed, interactionsUndesigned, interactionsDescoped,
    unexpectedInteractionEvidence, unmatchedInteractionEvidence, inferred, applied, open, high, medium, accepted, highCauses, inputs, staticOnly,
    artifactCheck, reasons, lowConfidence, verdict, coverage, against, headline, visual,
  } = g;
  return {
    schema: REPORT_SCHEMA,
    ...ifDefined("screen", expectation.screen),
    ...ifDefined("exportedAt", expectation.exportedAt),
    measuredAt: measured.measuredAt || new Date().toISOString(),
    renderer: measured.renderer || "unknown",
    ...ifDefined("viewport", measured.viewport),
    artifacts: artifactCheck || (Array.isArray(measured.artifacts) ? measured.artifacts : []),
    // --record-plan records a static-only run as static-only, with its why
    ...(staticOnly ? { mode: "static-only" as const, ...ifDefined("reason", measured.reason || undefined) } : {}),
    inputs,
    verdict,
    headline,
    // copied and counted, read by nothing above
    behaviour: behaviourReport(measured.behaviour, opts.behaviourMalformed === true),
    // copied, read by nothing above
    visual,
    why: reasons,
    integrity,
    coverage,
    summary: { high, medium, low: open.filter((d) => d.severity === "low").length, componentsAbsent: componentsAbsent.length, interactionsFailed: interactionsFailed.length,
      interactionsNotProbed: interactionsNotProbed.length,
      accepted, descoped: interactionsDescoped.length, undesigned: interactionsUndesigned.length, inferred: inferred.length, highCauses, lowConfidence },
    deltas: deltas.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]),
    componentsAbsent,
    untaggedInstanceSets: untaggedOnScreen,
    ...(untaggedInstanceSetsInShell.length ? { untaggedInstanceSetsInShell } : {}),
    interactions,
    ...(inferred.length ? { inferred } : {}),
    notMeasured,
    fieldsNotMeasured,
    unverifiable,
    notComparable: expectation.notComparable || [],
    waivers: { applied, reopened, unused },
    folded,
    probe: {
      unknownKeys: [...unknownKeys].map(([key, count]) => ({ key, count, ...ifDefined("canonical", KEY_HINTS[key]) })),
      unknownTopLevelKeys: Object.keys(measured).filter((k) => !Object.hasOwn(MEASURED_TOP_KEYS, k) && !MEASURED_UNTYPED_TOP_KEYS.has(k)).map((key) => ({ key, ...ifDefined("canonical", TOP_KEY_HINTS[key]) })),
      duplicateNodeIds,
      interactionEvidenceOnHiddenLayers: interactionEvidenceOnHidden,
      interactionEvidenceNotInExpectation: unexpectedInteractionEvidence,
      ...(unmatchedInteractionEvidence.length ? { unmatchedInteractionEvidence } : {}),
      measuredIdsOnHiddenLayers: [...byId.keys()].filter((id) => hiddenSet.has(id)).length,
      measuredIdsNotInExpectation: measuredIdsNotInExpectation.length,
      measuredIdsNotInExpectationSample: measuredIdsNotInExpectation.slice(0, 5),
      ...ifDefined("foreignTags", foreignTags),
      ...(inputNotes.length ? { inputNotes } : {}),
    },
    ...ifDefined("against", against),
    limits: LIMITS,
  };
}

// ---------------------------------------------------------------- visual diff (never the verdict)
// compare() copies measured.visual into report.visual; nothing else in compare reads it, so the verdict, why[],
// integrity, summary, coverage, deltas and the fidelity headline are the same with or without it.
export const VISUAL_NO_BLOCK = "the measured file carries no visual diff (hand-written, or a probe that predates the visual diff)";
/** a measured file with no probe block (hand-written, a non-web stack) — the visual diff is a web-probe step */
export const VISUAL_NOT_APPLICABLE = "not applicable (no web probe)";
export const VISUAL_MALFORMED = "the measured file's visual block is malformed — ignored (see the input notes)";
const VISUAL_PREFIX = "VISUAL (informational — never the verdict) — ";
/** The third headline: `VISUAL (informational — never the verdict) — 0.9% of pixels differ (2.4% before 1-px shift
 *  tolerance) · 4 hot regions · at the reference's 1.4222x (index) · design/verify/S.diff.png`, or `… — not run (<why>)`. */
export function visualHeadline(r: Omit<ReportVisual, "headline">, shiftPx?: number, notComparedPct?: number): string {
  if (!r.ran) return r.why === VISUAL_NOT_APPLICABLE ? VISUAL_PREFIX + VISUAL_NOT_APPLICABLE : `${VISUAL_PREFIX}not run (${r.why || "no reason recorded"})`;
  const n = r.regionsTotal ?? r.regions.length;
  const parts = [`${pctText(r.shiftTolerantPct ?? 0)}% of pixels differ (${pctText(r.differingPct ?? 0)}% before ${shiftPx ?? 1}-px shift tolerance)`,
    `${n} hot region${n === 1 ? "" : "s"}`];
  const at = r.reference ? ` (${r.reference.from})` : "";
  parts.push(r.grid === "1x" ? `resampled to 1x (reference ${r.scale ?? "?"}x${at}) — resampling can hide a difference` : `at the reference's ${r.scale ?? "?"}x${at}`);
  if (notComparedPct) parts.push(`${pctText(notComparedPct)}% of the design window not compared`);
  if (r.reference && r.reference.colorProfile) parts.push(`${r.reference.colorProfile}: colours not colour-managed`);
  if (r.diff) parts.push(r.diff.exists ? r.diff.path : `${r.diff.path} (missing)`);
  return VISUAL_PREFIX + parts.join(" · ");
}
/** report.visual from measured.visual (absent → ran:false with why; malformed → ran:false, ignored). The block's fields
 *  are read one by one (the guard is lenient). `diff` = where the diff PNG is now (the CLI resolves it beside the measured
 *  file); absent = the recorded path, checked as-is. `against` = the previous round's report. */
export function visualReport(v: unknown, malformed = false, o?: { diff?: { path: string; exists: boolean } | null; against?: { file: string; report: VerifyReport } | null; noProbe?: boolean }): ReportVisual {
  const none = (why: string): ReportVisual => {
    const r = { ran: false, why, regions: [], notes: [] };
    return { ...r, headline: visualHeadline(r) };
  };
  if (v === undefined) return none(malformed ? VISUAL_MALFORMED : o && o.noProbe ? VISUAL_NOT_APPLICABLE : VISUAL_NO_BLOCK);
  if (!isMeasuredVisual(v)) return none(VISUAL_MALFORMED);
  if (!v.ran) return none(v.why);
  const notes: string[] = [];
  const raw: unknown[] = v.regions;
  const regions = raw.filter(isVisualRegion);
  if (regions.length < raw.length) notes.push(`${raw.length - regions.length} malformed region row(s) left out`);
  const rt: unknown = v.regionsTotal, ref: unknown = v.reference, grid: unknown = v.grid, cap: unknown = v.capture, nc: unknown = v.notCompared, sp: unknown = v.shiftPx, dp: unknown = v.diff;
  const from: "index" | "export" | null = isJsonObject(ref) ? ref.from === "index" ? "index" : ref.from === "export" ? "export" : null : null;
  const reference: ReportVisual["reference"] = isJsonObject(ref) && typeof ref.path === "string" && from
    ? { path: ref.path, from, ...ifDefined("colorProfile", typeof ref.colorProfile === "string" ? ref.colorProfile : undefined), ...ifDefined("sha256", typeof ref.sha256 === "string" ? ref.sha256 : undefined) }
    : undefined;
  const refScale = isJsonObject(ref) && num(ref.scale) ? ref.scale : undefined;
  const scale = refScale ?? (isJsonObject(cap) && num(cap.dsf) ? cap.dsf : undefined);
  const g: "reference" | "1x" | undefined = grid === "reference" ? "reference" : grid === "1x" ? "1x" : undefined;
  const notCompared = isJsonObject(nc) && num(nc.pct) ? { pct: nc.pct, why: typeof nc.why === "string" ? nc.why : "" } : undefined;
  if (notCompared && notCompared.pct > 0) notes.push(`${pctText(notCompared.pct)}% of the design window not compared${notCompared.why ? ` (${notCompared.why})` : ""}`);
  const own: unknown[] = Array.isArray(v.notes) ? v.notes : [];
  notes.unshift(...own.filter((n): n is string => typeof n === "string"));
  const diff = typeof dp === "string" && dp ? o && o.diff ? o.diff : { path: dp, exists: fs.existsSync(dp) } : undefined;
  // the previous round's percentage, only when it diffed the same reference on the same grid
  let against: ReportVisual["against"];
  const pv: unknown = o && o.against ? o.against.report.visual : undefined;
  if (o && o.against && isJsonObject(pv) && pv.ran === true && num(pv.shiftTolerantPct) && pv.grid === g && reference && reference.sha256
    && isJsonObject(pv.reference) && pv.reference.sha256 === reference.sha256) against = { report: o.against.file, before: pv.shiftTolerantPct, after: v.shiftTolerantPct };
  const r: Omit<ReportVisual, "headline"> = {
    ran: true, differingPct: v.differingPct, shiftTolerantPct: v.shiftTolerantPct, ...ifDefined("grid", g), ...ifDefined("scale", scale), ...ifDefined("reference", reference),
    regions, regionsTotal: num(rt) ? rt : regions.length, ...ifDefined("diff", diff), notes, ...ifDefined("against", against),
  };
  return { ...r, headline: visualHeadline(r, num(sp) ? sp : undefined, notCompared ? notCompared.pct : undefined) };
}

// ---------------------------------------------------------------- behaviour / a11y (never the verdict)
// compare() copies measured.behaviour into report.behaviour and counts it; nothing else in compare reads it, so the
// verdict, why[], integrity, summary, coverage, deltas and the fidelity headline are the same with or without it.
const BEHAVIOUR_ORDER: Record<BehaviourStatus, number> = { fail: 0, warn: 1, "not-run": 2, unsupported: 3, pass: 4 };
export const BEHAVIOUR_NO_BLOCK = "the measured file carries no behaviour checks (hand-written, or a probe that predates the behaviour checks)";
export const BEHAVIOUR_MALFORMED = "the measured file's behaviour block is malformed — ignored (see the input notes)";
/** how accessible names were obtained — never a screen reader. */
export const NAMES_LABEL = "names computed by Playwright (Chromium), not screen-reader verified";
const BEHAVIOUR_PREFIX = "BEHAVIOUR/A11Y (not the fidelity verdict) — ";
/** A "+N more" row (the elements past the per-element cap): the probe marks it evidence.more === true, and evidence.count
 *  says how many elements it stands for. Never keyed on the row's wording. */
function moreCount(c: BehaviourCheck): number | null {
  const ev = c.evidence;
  const n = ev ? ev.count : undefined;
  if (!ev || c.status === "pass" || typeof n !== "number" || !Number.isInteger(n) || n <= 0) return null;
  if (ev.more === true) return n;
  // FALLBACK (measured files written before evidence.more — an older probe only): its exact "+N more" detail, with N
  // equal to evidence.count. Remove once those files are gone.
  return ev.more === undefined && c.detail.startsWith(`+${n} more `) ? n : null;
}
/** Results per status: a row counts once — an aggregate "k of n" pass row too — except a "+N more" row, which counts the
 *  N elements it stands for (so summary.fail is what plan.verification.a11y.violations copies). */
export function behaviourSummary(checks: readonly BehaviourCheck[]): BehaviourSummary {
  const s: BehaviourSummary = { pass: 0, fail: 0, warn: 0, notRun: 0, unsupported: 0 };
  for (const c of checks) {
    const n = moreCount(c) ?? 1;
    if (c.status === "not-run") s.notRun += n;
    else s[c.status] += n;
  }
  return s;
}
/** The second headline: `BEHAVIOUR/A11Y (not the fidelity verdict) — 2 fail · 1 warn · 9 pass · 3 not run · axe-core 4.13.0 · names computed …`,
 *  or `… — not run (<why>)`. */
export function behaviourHeadline(summary: BehaviourSummary, o: { ran: boolean; why?: string | undefined; axe?: ReportBehaviour["axe"] | undefined; cut?: boolean | undefined }): string {
  if (!o.ran) return `${BEHAVIOUR_PREFIX}not run (${o.why || "no reason recorded"})`;
  const parts = [`${summary.fail} fail`, `${summary.warn} warn`, `${summary.pass} pass`, `${summary.notRun} not run`];
  if (summary.unsupported) parts.push(`${summary.unsupported} unsupported`);
  if (o.cut) parts.push("cut by the time budget");
  if (o.axe) parts.push("version" in o.axe ? `axe-core ${o.axe.version}` : "axe-core not run");
  parts.push(NAMES_LABEL);
  return BEHAVIOUR_PREFIX + parts.join(" · ");
}
/** report.behaviour from measured.behaviour (absent → ran:false with why; malformed → ran:false, ignored). Checks sorted
 *  fail > warn > not-run > unsupported > pass, the probe's order kept within a status. */
export function behaviourReport(b: unknown, malformed = false): ReportBehaviour {
  const none = (why: string): ReportBehaviour => {
    const summary = behaviourSummary([]);
    return { ran: false, why, summary, headline: behaviourHeadline(summary, { ran: false, why }), checks: [] };
  };
  // readableMeasured dropped a block that was there (malformed) — not the same as a probe that wrote none
  if (b === undefined) return none(malformed ? BEHAVIOUR_MALFORMED : BEHAVIOUR_NO_BLOCK);
  if (!isMeasuredBehaviour(b)) return none(BEHAVIOUR_MALFORMED);
  if (!b.ran) return none(b.why);
  const checks = b.checks.map((c, i) => ({ c, i })).sort((x, y) => BEHAVIOUR_ORDER[x.c.status] - BEHAVIOUR_ORDER[y.c.status] || x.i - y.i).map((x) => x.c);
  const summary = behaviourSummary(checks);
  // the block's other fields are read one by one: the guard is lenient (an older/newer probe still reports its rows)
  const ax: unknown = b.axe;
  const axe: ReportBehaviour["axe"] | undefined = !isJsonObject(ax) ? undefined
    : ax.ran === true && typeof ax.version === "string" ? { version: ax.version }
    : ax.ran === false ? { notRun: typeof ax.why === "string" ? ax.why : "no reason recorded" } : undefined;
  const artifacts: unknown = b.artifacts;
  const arts = Array.isArray(artifacts) ? artifacts.filter((a): a is string => typeof a === "string") : [];
  const names: unknown = b.namesComputedBy;
  const cut: unknown = b.cut;
  const block: unknown = b.writeBlock;
  return {
    ran: true, summary, headline: behaviourHeadline(summary, { ran: true, axe, cut: cut === true }),
    ...ifDefined("namesComputedBy", typeof names === "string" ? names : undefined), ...ifDefined("axe", axe),
    checks, ...(arts.length ? { artifacts: arts } : {}), ...ifDefined("writeBlock", typeof block === "string" ? block : undefined),
  };
}

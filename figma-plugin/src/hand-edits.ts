// What the designer changed by hand on a layer a keyed spec built (#285): its words, its colour and a few plain fields,
// read against the spec it was built from. A re-send asks it for two things: whether pairing a layer with the wrong child
// would move someone's edit (tree-match.ts), and what a text that has to be built anew must carry over (keyed.ts). What is
// not carried is lost with the old layer, and said on the review card and in the reply (#320, lostBy): for that a text's
// type is read part by part (typeEdits), against what a build of the spec gives each of its characters.
//
// Only what can be told is told: a field the spec leaves to a variable or a style reads as edited once it is no longer
// bound (or styled) at all; bound to another one, it is not looked up.
import type { HandEdit } from "../../bridge/src/tree-diff.ts";
import { fontOf, placeRuns, runsOf, textOf, type TreeFill, type TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import { boundId } from "./kept";
import { leftoverPaint } from "./text-paint";
import { DECORATION, LETTER_SPACING, LINE_HEIGHT, runFontName, TEXT_CASE } from "./text-runs";
import { setFills } from "./util";

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.6 / 255;

/** A text's words are other than the spec's (never for one a component property decides). */
export function wordsEdited(n: TextNode, s: TreeNodeSpec): boolean {
  return !(s.propRefs && s.propRefs.characters !== undefined) && n.characters !== textOf(s);
}

/** Whether `p` is the solid paint `hex` (at `opacity`) made. */
function isSolid(p: Paint | undefined, hex: string, opacity: number | undefined): boolean {
  const c = parseHexColor(hex);
  if (!p || !c || p.type !== "SOLID" || p.visible === false) return false;
  const alpha = (c.a === undefined ? 1 : c.a) * (opacity === undefined ? 1 : opacity);
  return near(p.color.r, c.r) && near(p.color.g, c.g) && near(p.color.b, c.b) && near(p.opacity === undefined ? 1 : p.opacity, alpha);
}

/** Whether paints `now` (from the style `style`) are what a colour said as `c` makes: bound for a variable, else its hex. */
function madeBy(now: ReadonlyArray<Paint>, style: string, c: { color?: string; token?: boolean }): boolean {
  const p = now[0];
  if (style !== "" || now.length !== 1 || !p || p.type !== "SOLID") return false;
  const isBound = !!p.boundVariables && !!p.boundVariables.color;
  return c.token ? isBound : !isBound && isSolid(p, c.color === undefined ? "#000000" : c.color, undefined);
}
/** Whether paints `now` (from the paint style `style`) are other than the spec's node-wide ones. */
function paintsEdited(now: ReadonlyArray<Paint>, style: string, s: TreeNodeSpec, text: boolean): boolean {
  if (s.styles && s.styles.fill !== undefined) return style === "";
  if (style !== "") return true;
  const bound = s.tokens && s.tokens.fills;
  const names = bound === undefined ? [] : typeof bound === "string" ? [bound] : bound;
  const want: TreeFill[] = s.fills ? s.fills : names.length ? names.map((v) => ({ type: "solid" as const, tokens: { color: v } })) : text ? [{ type: "solid", color: s.font && s.font.color !== undefined ? s.font.color : "#000000" }] : [];
  if (now.length !== want.length) return true;
  return want.some((f, i) => {
    const p = now[i];
    if (f.type === "image") return !p || p.type !== "IMAGE";
    const isBound = !!p && p.type === "SOLID" && !!p.boundVariables && !!p.boundVariables.color;
    if (f.tokens && f.tokens.color !== undefined) return !isBound;
    return isBound || !isSolid(p, f.color === undefined ? "#000000" : f.color, f.opacity);
  });
}
/** A text with runs: a run's colour is other than the spec's, its own or the node's under it. Only on the spec's own
 *  words: else the runs have no place. */
function runColourEdited(n: TextNode, s: TreeNodeSpec): boolean {
  if (n.characters !== textOf(s) || !n.characters.length) return false;
  const now = n.getStyledTextSegments(["fills", "fillStyleId"]);
  return placeRuns(s.runs || []).some(({ run, start, end }) => {
    const token = !!(run.tokens && run.tokens.fills !== undefined), color = run.font && run.font.color;
    const want = token ? { token } : color !== undefined ? { color } : null;
    return now.some((r) => {
      const style = typeof r.fillStyleId === "string" ? r.fillStyleId : "";
      return r.start < end && r.end > start && (want ? !madeBy(r.fills, style, want) : paintsEdited(r.fills, style, s, true));
    });
  });
}

/** The paints and paint style `n` shows. A text's own can be left over from before its parts were recoloured
 *  (text-paint.ts): its parts' then. figma.mixed on the text itself stays: its parts differ, if only in a hidden paint. */
function paintOf(n: MinimalFillsMixin & SceneNode): { fills: ReadonlyArray<Paint> | PluginAPI["mixed"]; style: string | PluginAPI["mixed"] } {
  const fills = n.fills, style = "fillStyleId" in n ? n.fillStyleId : "";
  const left = fills === figma.mixed ? null : leftoverPaint(n, { fills, styleId: style });
  return left ? { fills: left.fills, style: left.styleId } : { fills, style: typeof style === "string" || style === figma.mixed ? style : "" };
}

/** A layer's fill is other than the spec's. */
export function colourEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  if (n.type === "TEXT" && Array.isArray(s.runs)) return runColourEdited(n, s);
  if (!("fills" in n) || (n.type !== "TEXT" && n.type !== "FRAME") || s.svg !== undefined || s.svgFile !== undefined || s.clone !== undefined) return false;
  const { fills, style } = paintOf(n);
  return fills === figma.mixed || style === figma.mixed || paintsEdited(fills, style, s, n.type === "TEXT");
}

/** A plain text's font (or the font of a part of it) is other than the spec's: said when it is lost, never carried. */
function fontEdited(n: TextNode, s: TreeNodeSpec): boolean {
  if (Array.isArray(s.runs) || (s.styles && s.styles.text !== undefined)) return false;
  const f = fontOf(s.font);
  return n.fontName === figma.mixed || n.fontSize === figma.mixed || n.fontName.family !== f.family || n.fontName.style !== f.weight || (s.font !== undefined && s.font.size !== undefined && Math.abs(n.fontSize - s.font.size) > 1e-3);
}

/** What the designer changed on `n` by hand since `s` made it, as far as it can be told. */
export function handEdits(n: SceneNode, s: TreeNodeSpec): HandEdit[] {
  const out: HandEdit[] = [];
  if (n.type === "TEXT" && wordsEdited(n, s)) out.push("words");
  if (colourEdited(n, s)) out.push("colour");
  if (n.type === "TEXT" && fontEdited(n, s)) out.push("font");
  if (s.name !== undefined && n.name !== s.name) out.push("name");
  if (!(s.propRefs && s.propRefs.visible !== undefined) && n.visible === (s.hidden === true)) out.push("hidden");
  if ("opacity" in n && boundId(n, "opacity") === null && !(s.tokens && s.tokens.opacity !== undefined) && Math.abs(n.opacity - (s.opacity !== undefined ? s.opacity : 1)) > 1e-3) out.push("opacity");
  return out;
}

/** The text style a spec names, when the batch resolved it (the new spec's names; one only the old spec has is not). */
export type StyleOf = (ref: string) => TextStyle | undefined;

/** What a spec makes of the type of some of a text's characters. A part left out cannot be told (a text style the batch
 *  did not resolve), and is not compared. */
interface TypeLook {
  font?: { family: string; style: string } | undefined;
  size?: number | undefined;
  lineHeight?: LineHeight | undefined;
  letterSpacing?: LetterSpacing | undefined;
  textCase?: TextCase | undefined;
  decoration?: TextDecoration | undefined;
  /** the id of the text style the characters are in ("": in none) */
  styleId?: string | undefined;
}
type Part = keyof TypeLook;
/** What the designer calls each part, in the order they are said. */
const PARTS: ReadonlyArray<readonly [Part, string]> = [["styleId", "text style"], ["font", "font"], ["size", "font size"], ["lineHeight", "line height"], ["letterSpacing", "letter spacing"], ["textCase", "letter case"], ["decoration", "underline or strikethrough"]];
const SEGMENT_FIELDS = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "textStyleId"] as const;
const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-3;
const spaced = (a: { unit: string; value?: number }, b: { unit: string; value?: number }): boolean => {
  const av = a.value === undefined ? 0 : a.value, bv = b.value === undefined ? 0 : b.value;
  // No spacing is none in either unit; a line height that is automatic has no number.
  return a.unit === b.unit ? a.unit === "AUTO" || close(av, bv) : a.unit !== "AUTO" && b.unit !== "AUTO" && close(av, 0) && close(bv, 0);
};
function sameLook(k: Part, a: TypeLook, b: TypeLook): boolean {
  if (k === "font") return !a.font || !b.font || (a.font.family === b.font.family && a.font.style === b.font.style);
  if (k === "size") return a.size === undefined || b.size === undefined || close(a.size, b.size);
  if (k === "lineHeight") return !a.lineHeight || !b.lineHeight || spaced(a.lineHeight, b.lineHeight);
  if (k === "letterSpacing") return !a.letterSpacing || !b.letterSpacing || spaced(a.letterSpacing, b.letterSpacing);
  return a[k] === undefined || b[k] === undefined || a[k] === b[k];
}

/** What a build of `s` gives a text's characters, run by run (tree.ts applyText, text-runs.ts applyRuns), and the text
 *  as a whole. */
function typeOf(s: TreeNodeSpec, styleOf: StyleOf): { text: string; runs: Array<{ start: number; end: number; look: TypeLook }>; paragraphSpacing?: number; paragraphIndent?: number; alignH: string; alignV: string } {
  const font = s.font || {};
  const ref = s.styles && s.styles.text;
  const nodeStyle = ref !== undefined ? styleOf(ref) : undefined;
  const unknown = ref !== undefined && !nodeStyle;
  const of = (st: TextStyle): TypeLook => ({ font: { family: st.fontName.family, style: st.fontName.style }, size: st.fontSize, lineHeight: st.lineHeight, letterSpacing: st.letterSpacing, textCase: st.textCase || "ORIGINAL", decoration: st.textDecoration || "NONE", styleId: st.id });
  const name = fontOf(font);
  // A text style's own, or the node's `font` with a new text's values where it says none.
  const base: TypeLook = nodeStyle ? of(nodeStyle) : unknown ? {} : {
    font: { family: name.family, style: name.weight }, size: font.size !== undefined ? font.size : 12,
    lineHeight: font.lineHeight ? LINE_HEIGHT(font.lineHeight) : { unit: "AUTO" }, letterSpacing: font.letterSpacing ? LETTER_SPACING(font.letterSpacing) : { unit: "PERCENT", value: 0 },
    textCase: font.case ? TEXT_CASE(font.case) : "ORIGINAL", decoration: font.decoration ? DECORATION(font.decoration) : "NONE", styleId: "",
  };
  const text = textOf(s);
  const runs = runsOf(s);
  const out: Array<{ start: number; end: number; look: TypeLook }> = [];
  if (!runs) out.push({ start: 0, end: text.length, look: base });
  else for (const { run, start, end } of placeRuns(runs)) {
    const f = run.font || {};
    const own = run.textStyle !== undefined ? styleOf(run.textStyle) : nodeStyle;
    if (run.textStyle !== undefined && !own) { out.push({ start, end, look: {} }); continue; }
    if (own) {
      const look = of(own);
      // A weight of its own takes the run out of its style (text-runs.ts): whether it is in one is then not compared.
      if (f.weight !== undefined && f.weight !== own.fontName.style) { look.font = { family: own.fontName.family, style: f.weight }; delete look.styleId; }
      const cleared = (run.textStyleOverrides || []).some((o) => o.toUpperCase() === "TEXT_DECORATION");
      if (f.decoration !== undefined) look.decoration = DECORATION(f.decoration);
      else if (run.font && cleared) look.decoration = "NONE";
      out.push({ start, end, look });
      continue;
    }
    if (unknown) { out.push({ start, end, look: {} }); continue; }
    const fn = runFontName(f, font);
    out.push({ start, end, look: {
      font: { family: fn.family, style: fn.style }, size: f.size !== undefined ? f.size : base.size, lineHeight: f.lineHeight ? LINE_HEIGHT(f.lineHeight) : base.lineHeight,
      // A run with a `font` says its spacing, case and decoration whole; one without keeps the node's.
      letterSpacing: run.font ? (f.letterSpacing ? LETTER_SPACING(f.letterSpacing) : { unit: "PERCENT", value: 0 }) : base.letterSpacing,
      textCase: run.font ? (f.case ? TEXT_CASE(f.case) : "ORIGINAL") : base.textCase,
      decoration: run.font ? (f.decoration ? DECORATION(f.decoration) : "NONE") : base.decoration,
      styleId: "",
    } });
  }
  const indented = !!runs && runs.some((r) => r.paragraphIndent !== undefined);
  return {
    text, runs: out,
    ...(unknown ? {} : { paragraphSpacing: nodeStyle ? nodeStyle.paragraphSpacing : 0 }),
    ...(unknown || indented ? {} : { paragraphIndent: nodeStyle ? nodeStyle.paragraphIndent : 0 }),
    alignH: font.align === "justified" ? "JUSTIFIED" : font.align === "center" ? "CENTER" : font.align === "right" ? "RIGHT" : "LEFT",
    alignV: font.valign === "center" ? "CENTER" : font.valign === "bottom" ? "BOTTOM" : "TOP",
  };
}

/** The parts of a text's type that are other than a build of `s` gives it, on the whole text or on some of its
 *  characters, by the designer's name for each. On the spec's own words each character is held to its run; on other words
 *  (typed since) a character differs when no run of the spec looks like it. */
export function typeEdits(n: TextNode, s: TreeNodeSpec, styleOf: StyleOf): string[] {
  const want = typeOf(s, styleOf);
  const placed = n.characters === want.text;
  const differs = new Set<Part>();
  for (const seg of n.characters.length ? n.getStyledTextSegments(SEGMENT_FIELDS.slice()) : []) {
    const now: TypeLook = { font: { family: seg.fontName.family, style: seg.fontName.style }, size: seg.fontSize, lineHeight: seg.lineHeight, letterSpacing: seg.letterSpacing, textCase: seg.textCase, decoration: seg.textDecoration, styleId: seg.textStyleId };
    const runs = placed ? want.runs.filter((r) => r.start < seg.end && r.end > seg.start) : want.runs;
    for (const [k] of PARTS) {
      if (differs.has(k) || !runs.length) continue;
      if (placed ? runs.some((r) => !sameLook(k, now, r.look)) : runs.every((r) => !sameLook(k, now, r.look))) differs.add(k);
    }
  }
  // Taken out of its style by a change of its type: the change is what is said.
  if (differs.has("styleId") && differs.size > 1) differs.delete("styleId");
  const out = PARTS.filter(([k]) => differs.has(k)).map(([, word]) => word);
  if (want.paragraphSpacing !== undefined && typeof n.paragraphSpacing === "number" && !close(n.paragraphSpacing, want.paragraphSpacing)) out.push("paragraph spacing");
  if (want.paragraphIndent !== undefined && typeof n.paragraphIndent === "number" && !close(n.paragraphIndent, want.paragraphIndent)) out.push("paragraph indent");
  if ((n.textAlignHorizontal || "LEFT") !== want.alignH || (n.textAlignVertical || "TOP") !== want.alignV) out.push("alignment");
  return out;
}

/** Everything of `n` that is other than a build of `s` gives it, as far as it can be told, by the designer's name for it:
 *  handEdits, with a text's type part by part. */
export function editsSaid(n: SceneNode, s: TreeNodeSpec, styleOf: StyleOf): string[] {
  const edits = handEdits(n, s);
  const has = (e: HandEdit): boolean => edits.indexOf(e) >= 0;
  // What is said of a layer never stops the write that asks: a text Figma will not read part by part says nothing of its type.
  let type: string[] = [];
  if (n.type === "TEXT") { try { type = typeEdits(n, s, styleOf); } catch { type = []; } }
  return [...(has("words") ? ["words"] : []), ...(has("colour") ? ["colour"] : []), ...type, ...(has("name") ? ["name"] : []), ...(has("hidden") ? ["visibility"] : []), ...(has("opacity") ? ["opacity"] : [])];
}

/** What the designer changed by hand inside an instance, as Figma lists it (`overrides`), by their name for it. The
 *  values a spec's `props` set are the properties' (words, visibility, a swapped layer), so with `props` those are not
 *  counted. Null when Figma cannot say. */
export function insideEdits(n: InstanceNode, s: TreeNodeSpec): string[] | null {
  let list: InstanceNode["overrides"];
  try { list = n.overrides || []; } catch { return null; }
  const byProps = !!s.props && Object.keys(s.props).length > 0;
  const WORDS_OF: Readonly<Record<string, string>> = {
    characters: "words", styledTextSegments: "text formatting", fontName: "font", fontSize: "font size", fontWeight: "font", lineHeight: "line height", letterSpacing: "letter spacing",
    paragraphSpacing: "paragraph spacing", paragraphIndent: "paragraph indent", textCase: "letter case", textDecoration: "underline or strikethrough", textStyleId: "text style",
    textAlignHorizontal: "alignment", textAlignVertical: "alignment", fills: "colour", fillStyleId: "colour", strokes: "stroke", strokeWeight: "stroke", strokeStyleId: "stroke",
    effects: "effects", effectStyleId: "effects", opacity: "opacity", visible: "visibility", cornerRadius: "corner radius",
  };
  const PROPS = ["characters", "styledTextSegments", "visible"];
  const out: string[] = [];
  for (const o of list) {
    if (o.id === n.id) continue; // the instance's own fields are its spec's (its size, its name), read by handEdits
    for (const f of o.overriddenFields as readonly string[]) {
      const word = Object.prototype.hasOwnProperty.call(WORDS_OF, f) ? WORDS_OF[f] : undefined;
      if (word === undefined || (byProps && PROPS.indexOf(f) >= 0)) continue;
      if (out.indexOf(word) < 0) out.push(word);
    }
  }
  return out;
}

const WORDS = "put the words it has now in the spec";
/** What a text built anew takes from the one it replaces: what the designer changed by hand that the new spec does not
 *  change too. */
export interface Carried { words?: string; colour?: true; name?: string; /** not carried, but said: what they set by hand that the new text does not have, by their name for it */ lost?: string[] }

/** What a spec says of a text's colours: its runs' with the words they are on. */
const fillOf = (s: TreeNodeSpec): string => JSON.stringify([Array.isArray(s.runs) ? s.runs.map((r) => [r.text, (r.font && r.font.color) || null, (r.tokens && r.tokens.fills) || null]) : null, s.fills || null, (s.tokens && s.tokens.fills) || null, (s.styles && s.styles.fill) || null, s.fills || !s.font ? null : s.font.color || null]);
/** What `next` must carry over from `n`, built from `was` (null: nothing), or why it cannot. `lost`: every hand edit the
 *  new text will not have: the text is other than `was` made it there, and other than `next` makes it, and it is not
 *  carried. */
export function carriedFrom(n: TextNode, was: TreeNodeSpec, next: TreeNodeSpec, styleOf: StyleOf = () => undefined): Carried | { problem: string; way: string } | null {
  const out: Carried = {};
  if (wordsEdited(n, was) && textOf(was) === textOf(next) && n.characters !== textOf(next)) {
    if (Array.isArray(next.runs)) return { problem: "its words were changed by hand to “" + n.characters + "”, and the spec's `runs` say the old ones", way: WORDS };
    if (!n.characters.length) return { problem: "its words were deleted by hand, and the spec still has them", way: "leave the text out of the spec, or give it other words" };
    out.words = n.characters;
  }
  if (fillOf(was) === fillOf(next) && colourEdited(n, was)) {
    // Part of it coloured, and other words now: the colour has no place in them.
    if (paintOf(n).fills === figma.mixed && (out.words !== undefined ? out.words : textOf(next)) !== n.characters) return { problem: "part of it was coloured by hand, and the spec's new words leave that colour no place", way: "give the text `fills` (or `runs` with colours) that say what it should be" };
    out.colour = true;
  }
  if (was.name !== undefined && was.name === next.name && n.name !== was.name) out.name = n.name;
  const lost = lostBy(n, was, next, styleOf).filter((e) => !(e === "words" && out.words !== undefined) && !(e === "colour" && out.colour) && !(e === "name" && out.name !== undefined));
  if (lost.length) out.lost = lost;
  return Object.keys(out).length ? out : null;
}

/** The hand edits on `n` (built from `was`) that a layer built anew from `next` does not have: `n` is other than `was`
 *  made it there, and other than `next` makes it. One the new spec gives it too is not lost. */
export function lostBy(n: SceneNode, was: TreeNodeSpec, next: TreeNodeSpec | null, styleOf: StyleOf): string[] {
  const edits = editsSaid(n, was, styleOf);
  if (!next || !edits.length) return edits;
  // The designer's words stay on the old text: the new one is held to the spec's.
  const after = editsSaid(n, next, styleOf);
  return edits.filter((e) => after.indexOf(e) >= 0);
}

/** Give `to`, just built, what it carries over from `from`. `still` is called after each await. */
export async function carryOver(from: TextNode, to: TextNode, c: Carried, still: () => void): Promise<void> {
  if (c.name !== undefined) to.name = c.name;
  if (c.words !== undefined) to.characters = c.words; // its font is the new spec's, loaded as it was built
  if (!c.colour) return;
  const { fills, style } = paintOf(from);
  if (fills !== figma.mixed) {
    setFills(to, fills.slice()); // whole: a range setter drops a bound paint's opacity
    if (typeof style === "string") {
      if (style) { await to.setFillStyleIdAsync(style); still(); }
      return;
    }
  }
  // Coloured (or, in one look, styled) word by word: only on the same characters.
  if (from.characters !== to.characters) return;
  for (const r of from.getStyledTextSegments(["fills", "fillStyleId"])) {
    if (fills === figma.mixed) to.setRangeFills(r.start, r.end, r.fills.slice());
    if (r.fillStyleId) { await to.setRangeFillStyleIdAsync(r.start, r.end, r.fillStyleId); still(); }
  }
}

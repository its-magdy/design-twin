// What the designer changed by hand on a layer a keyed spec built (#285): its words, its colour and a few plain fields,
// read against the spec it was built from. A re-send asks it for two things: whether pairing a layer with the wrong child
// would move someone's edit (tree-match.ts), and what a text that has to be built anew must carry over (keyed.ts). What is
// not carried is lost with the old layer, and said on the review card and in the reply (#320, lostBy): for that a text's
// type is read part by part (typeEdits), against what a build of the spec gives each of its characters, and the rest of
// a layer's look (lookEdits: its stroke, effects, corners, size, auto-layout) against what a build of the spec gives it.
//
// Only what can be told is told: a field the spec leaves to a variable or a style reads as edited once it is no longer
// bound (or styled) at all; bound to another one, it is not looked up.
import type { HandEdit } from "../../bridge/src/tree-diff.ts";
import { fontOf, givenSize, nodeKind, placeRuns, runsOf, textOf, type EffectSpec, type NodeKind, type NumberTokenField, type TreeFill, type TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import { effectOf } from "./effect-of";
import { gradientIs } from "./gradient-of";
import { boundId as boundTo, canonical, isGroup, meaning } from "./kept";
import { partMeans, runsMean, type TextNow } from "./text-merge";
import { leftoverPaint } from "./text-paint";
import { DECORATION, LETTER_SPACING, LINE_HEIGHT, runFontName, TEXT_CASE } from "./text-runs";
import { propNames, setFills } from "./util";

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.6 / 255;
/** The layer editsSaid is reading, with its bindings read once: each read of a node crosses to Figma, and every number field
 *  asks for them. Only while it reads (it never awaits). */
let reading: { of: object; boundVariables: unknown } | null = null;
const boundId = (n: SceneNode, k: string): string | null => boundTo(reading && reading.of === n ? reading : n, k);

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
    if (f.type === "gradient") return !gradientIs(p, f, near);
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
/** The text styles the texts of a result are in, by id, looked up before the update is planned (keyed.ts): what a text
 *  whose stored spec names a style the batch did not resolve is held to. Null: Figma did not hand the style back. */
export type HeldStyles = ReadonlyMap<string, TextStyle | null>;
/** In no style the text is in: the id of a style its spec names and it has left (never a style's id). */
const LEFT = "\u0000left";

/** The ids of the text styles `n`'s characters are in. */
function styleIdsOn(n: TextNode): string[] {
  const out: string[] = [];
  try {
    for (const seg of n.characters.length ? n.getStyledTextSegments(["textStyleId"]) : []) if (seg.textStyleId && out.indexOf(seg.textStyleId) < 0) out.push(seg.textStyleId);
  } catch { return []; }
  return out;
}
/** The text styles to look up on `n` before its type can be told against `s`: the ones it is in, when `s` names a text
 *  style the batch did not resolve (the new spec dropped it). */
export function stylesToLookUp(n: SceneNode, s: TreeNodeSpec, styleOf: StyleOf): string[] {
  if (n.type !== "TEXT") return [];
  const refs: string[] = [];
  if (s.styles && s.styles.text !== undefined) refs.push(s.styles.text);
  for (const r of Array.isArray(s.runs) ? s.runs : []) if (r.textStyle !== undefined) refs.push(r.textStyle);
  return refs.some((r) => !styleOf(r)) ? styleIdsOn(n) : [];
}
/** `styleOf`, and for a name it does not know the style of that name `n` is in (by its name, key or id, as a spec names
 *  one): null when `n` is in none of that name (it was taken out of it, or put in another), undefined when it cannot be told. */
function styleFinder(n: TextNode, styleOf: StyleOf, held: HeldStyles | undefined): (ref: string) => TextStyle | undefined | null {
  let on: TextStyle[] | null | undefined;
  return (ref) => {
    const st = styleOf(ref);
    if (st || !held) return st;
    if (on === undefined) {
      on = [];
      for (const id of styleIdsOn(n)) {
        const h = held.get(id);
        if (!h) { on = null; break; }
        on.push(h);
      }
    }
    if (on === null) return undefined;
    for (const h of on) if (h.name === ref || h.key === ref || h.id === ref) return h;
    return null;
  };
}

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
  /** what the characters open ("": no link) */
  link?: string | undefined;
  /** the list their paragraph is in */
  list?: string | undefined;
}
type Part = keyof TypeLook;
/** What the designer calls each part, in the order they are said. */
const PARTS: ReadonlyArray<readonly [Part, string]> = [["styleId", "text style"], ["font", "font"], ["size", "font size"], ["lineHeight", "line height"], ["letterSpacing", "letter spacing"], ["textCase", "letter case"], ["decoration", "underline or strikethrough"], ["link", "link"], ["list", "list"]];
/** The parts a text style decides: one of them changed takes the characters out of their style. */
const STYLE_PARTS: readonly string[] = ["font", "font size", "line height", "letter spacing", "letter case", "underline or strikethrough"];
const SEGMENT_FIELDS = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "textStyleId", "hyperlink", "listOptions"] as const;
const linkOf = (h: HyperlinkTarget | null | undefined): string => (h ? (h.type === "URL" ? h.value : "node " + h.value) : "");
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
function typeOf(s: TreeNodeSpec, styleOf: (ref: string) => TextStyle | undefined | null): { text: string; runs: Array<{ start: number; end: number; look: TypeLook }>; paragraphSpacing?: number; paragraphIndent?: number; alignH: string; alignV: string } {
  const font = s.font || {};
  const ref = s.styles && s.styles.text;
  const nodeStyle = ref !== undefined ? styleOf(ref) : undefined;
  const unknown = ref !== undefined && !nodeStyle;
  const of = (st: TextStyle): TypeLook => ({ font: { family: st.fontName.family, style: st.fontName.style }, size: st.fontSize, lineHeight: st.lineHeight, letterSpacing: st.letterSpacing, textCase: st.textCase || "ORIGINAL", decoration: st.textDecoration || "NONE", styleId: st.id });
  const name = fontOf(font);
  // A text style's own, or the node's `font` with a new text's values where it says none.
  const base: TypeLook = nodeStyle ? of(nodeStyle) : unknown ? (nodeStyle === null ? { styleId: LEFT } : {}) : {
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
    if (run.textStyle !== undefined && !own) { out.push({ start, end, look: own === null ? { styleId: LEFT } : {} }); continue; }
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
    if (unknown) { out.push({ start, end, look: nodeStyle === null ? { styleId: LEFT } : {} }); continue; }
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
  // A link and a list are a run's own, whatever style it is in.
  const placed = runs ? placeRuns(runs) : [];
  out.forEach((o, i) => {
    const p = placed[i];
    o.look = { ...o.look, link: p && p.run.href !== undefined ? p.run.href : "", list: p && p.run.list !== undefined ? (p.run.list === "ordered" ? "ORDERED" : "UNORDERED") : "NONE" };
  });
  const indented = !!runs && runs.some((r) => r.paragraphIndent !== undefined);
  return {
    text, runs: out,
    ...(unknown ? {} : { paragraphSpacing: nodeStyle ? nodeStyle.paragraphSpacing || 0 : 0 }),
    ...(unknown || indented ? {} : { paragraphIndent: nodeStyle ? nodeStyle.paragraphIndent || 0 : 0 }),
    alignH: font.align === "justified" ? "JUSTIFIED" : font.align === "center" ? "CENTER" : font.align === "right" ? "RIGHT" : "LEFT",
    alignV: font.valign === "center" ? "CENTER" : font.valign === "bottom" ? "BOTTOM" : "TOP",
  };
}

/** The parts of a text's type that are other than a build of `s` gives it, on the whole text or on some of its
 *  characters, by the designer's name for each. On the spec's own words each character is held to its run; on other words
 *  (typed since) a character differs when no run of the spec looks like it.
 *  `held`: the styles the text is in, for a style of `s` that `styleOf` does not know (styleFinder). `first`: on its first
 *  character alone. */
export function typeEdits(n: TextNode, s: TreeNodeSpec, styleOf: StyleOf, held?: HeldStyles, first = false): string[] {
  const want = typeOf(s, styleFinder(n, styleOf, held));
  const placed = n.characters === want.text;
  const differs = new Set<Part>();
  for (const seg of n.characters.length ? n.getStyledTextSegments(SEGMENT_FIELDS.slice()).slice(0, first ? 1 : undefined) : []) {
    const now: TypeLook = { font: { family: seg.fontName.family, style: seg.fontName.style }, size: seg.fontSize, lineHeight: seg.lineHeight, letterSpacing: seg.letterSpacing, textCase: seg.textCase, decoration: seg.textDecoration, styleId: seg.textStyleId, link: linkOf(seg.hyperlink), list: seg.listOptions ? seg.listOptions.type : "NONE" };
    const runs = placed ? want.runs.filter((r) => r.start < seg.end && r.end > seg.start) : want.runs;
    for (const [k] of PARTS) {
      if (differs.has(k) || !runs.length) continue;
      if (placed ? runs.some((r) => !sameLook(k, now, r.look)) : runs.every((r) => !sameLook(k, now, r.look))) differs.add(k);
    }
  }
  const said = PARTS.filter(([k]) => differs.has(k)).map(([, word]) => word);
  // Taken out of its style by a change of its type: the change is what is said.
  const out = said.some((w) => STYLE_PARTS.indexOf(w) >= 0) ? said.filter((w) => w !== "text style") : said;
  if (want.paragraphSpacing !== undefined && typeof n.paragraphSpacing === "number" && !close(n.paragraphSpacing, want.paragraphSpacing)) out.push("paragraph spacing");
  if (want.paragraphIndent !== undefined && typeof n.paragraphIndent === "number" && !close(n.paragraphIndent, want.paragraphIndent)) out.push("paragraph indent");
  if ((n.textAlignHorizontal || "LEFT") !== want.alignH || (n.textAlignVertical || "TOP") !== want.alignV) out.push("alignment");
  return out;
}

const read = (n: object, k: string): unknown => (k in n ? Reflect.get(n, k) : undefined);
/** Whether the number field `k` of `n` is other than a build of `s` leaves it: `want` (null: none), or the variable the
 *  spec binds it to. A field the layer does not have is not compared. */
function numberEdited(n: SceneNode, s: TreeNodeSpec, k: NumberTokenField, want: number | null): boolean {
  const bound = boundId(n, k) !== null;
  if (s.tokens && s.tokens[k] !== undefined) return !bound;
  if (bound) return true;
  if (!(k in n)) return false;
  const v = read(n, k);
  if (typeof v !== "number") return want !== null;
  return want === null || Math.abs(v - want) > 0.01;
}
const names = (v: string | string[] | undefined): string[] => (v === undefined ? [] : typeof v === "string" ? [v] : v);

/** A layer's stroke is other than the spec's: its paints (or paint style), and, where one is drawn, its weight, sides,
 *  side of the edge and dashes. A new layer has none; one drawn is of weight 1 and, on a frame, inside its edge. */
function strokeEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  if (!("strokes" in n)) return false;
  const now = n.strokes;
  const style = typeof n.strokeStyleId === "string" ? n.strokeStyleId : "";
  const st = s.strokes || {};
  if (s.styles && s.styles.stroke !== undefined) { if (style === "") return true; }
  else {
    if (style !== "") return true;
    const bound = names(s.tokens && s.tokens.strokes);
    const want = st.colors ? st.colors.map((c, i) => ({ color: c, token: bound[i] !== undefined })) : bound.map(() => ({ color: "#000000", token: true }));
    if (now.length !== want.length) return true;
    if (want.some((w, i) => {
      const p = now[i];
      const isBound = !!p && p.type === "SOLID" && !!p.boundVariables && !!p.boundVariables.color;
      return w.token ? !isBound : isBound || !isSolid(p, w.color, undefined);
    })) return true;
  }
  if (!now.length) return false; // nothing is drawn: a weight or a side alone shows nothing
  const even = st.weight !== undefined ? st.weight : 1;
  const sides = st.weights;
  if (sides) {
    for (const [k, side] of [["strokeTopWeight", "top"], ["strokeRightWeight", "right"], ["strokeBottomWeight", "bottom"], ["strokeLeftWeight", "left"]] as const) {
      const v = sides[side];
      if (numberEdited(n, s, k, v !== undefined ? v : even)) return true;
    }
  } else if (read(n, "strokeWeight") === figma.mixed || numberEdited(n, s, "strokeWeight", even)) return true;
  // A text's own side of the edge is Figma's to choose (a re-send that drops `align` builds the text anew for it): held
  // to the spec's only when it says one.
  const align = read(n, "strokeAlign");
  if (typeof align === "string" && (st.align || n.type !== "TEXT") && align !== (st.align === "outside" ? "OUTSIDE" : st.align === "center" ? "CENTER" : "INSIDE")) return true;
  const dashes = read(n, "dashPattern");
  return Array.isArray(dashes) && dashes.length > 0;
}

/** Whether the effect `now` is what a build of `e` makes (effect-of.ts): each field its value, or bound where `e` binds it. */
function effectIs(now: Effect | undefined, e: EffectSpec): boolean {
  const want = effectOf(e);
  if (!now || now.type !== want.type || now.visible === false) return false;
  const tokens: Record<string, string | undefined> = e.tokens || {};
  const bound: unknown = read(now, "boundVariables");
  const value = (of: object, k: string): unknown => {
    if (k === "offsetX" || k === "offsetY") { const o = read(of, "offset"); return typeof o === "object" && o !== null ? read(o, k === "offsetX" ? "x" : "y") : undefined; }
    return read(of, k);
  };
  for (const k of ["color", "radius", "spread", "offsetX", "offsetY"]) {
    const isBound = typeof bound === "object" && bound !== null && !!read(bound, k);
    if ((tokens[k] !== undefined) !== isBound) return false;
    if (isBound) continue;
    const a = value(now, k), b = value(want, k);
    if (k === "color") {
      if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) { if (a !== b && !(a === undefined && b === undefined)) return false; continue; }
      for (const c of ["r", "g", "b", "a"]) {
        const x = read(a, c), y = read(b, c);
        if (!near(typeof x === "number" ? x : 1, typeof y === "number" ? y : 1)) return false;
      }
    } else if (Math.abs((typeof a === "number" ? a : 0) - (typeof b === "number" ? b : 0)) > 0.01) return false;
  }
  return (read(now, "showShadowBehindNode") === true) === (read(want, "showShadowBehindNode") === true);
}
/** A layer's shadows and blurs are other than the spec's (or its effect style is off). */
function effectsEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  if (!("effects" in n)) return false;
  const style = typeof n.effectStyleId === "string" ? n.effectStyleId : "";
  if (s.styles && s.styles.effect !== undefined) return style === "";
  if (style !== "") return true;
  const want = s.effects || [], now = n.effects;
  return now.length !== want.length || want.some((e, i) => !effectIs(now[i], e));
}

/** A frame's corners are other than the spec's (a new frame's are square). */
function cornersEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  const r = s.radius;
  for (const [k, c] of [["topLeftRadius", "tl"], ["topRightRadius", "tr"], ["bottomRightRadius", "br"], ["bottomLeftRadius", "bl"]] as const) {
    const v = typeof r === "number" ? r : r ? r[c] : undefined;
    if (numberEdited(n, s, k, v !== undefined ? v : 0)) return true;
  }
  return false;
}

const MAIN = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY", "space-around": "SPACE_AROUND" } as const;
const CROSS = { "flex-start": "MIN", center: "CENTER", "flex-end": "MAX", baseline: "BASELINE" } as const;
/** A frame's auto-layout is other than the spec's: on or off, its direction, gap, padding, alignment and wrapping
 *  (tree.ts applyFrame; what the spec leaves out is a new auto-layout frame's: no gap, no padding, from the start). */
function layoutEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  const mode = read(n, "layoutMode");
  if (typeof mode !== "string") return false;
  const l = s.layout;
  if (!l || l.display !== "flex") return mode !== "NONE";
  if (mode !== (l.flexDirection === "column" ? "VERTICAL" : "HORIZONTAL")) return true;
  const main = l.justifyContent ? MAIN[l.justifyContent] : "MIN";
  const is = (k: string, want: string): boolean => { const v = read(n, k); return typeof v !== "string" || v === want; };
  if (!is("primaryAxisAlignItems", main) || !is("counterAxisAlignItems", l.alignItems ? CROSS[l.alignItems] : "MIN") || !is("layoutWrap", l.flexWrap ? "WRAP" : "NO_WRAP")) return true;
  // Spread along the frame, the layers have the room that is left between them, not a gap.
  if (main === "MIN" || main === "CENTER" || main === "MAX") { if (numberEdited(n, s, "itemSpacing", l.gap !== undefined ? l.gap : 0)) return true; }
  const p = l.padding || [];
  return ([["paddingTop", 0], ["paddingRight", 1], ["paddingBottom", 2], ["paddingLeft", 3]] as const).some(([k, i]) => numberEdited(n, s, k, p[i] || 0));
}

/** A layer's size is other than the spec's, on the sides the spec fixes: a side that follows the layer's content, its
 *  parent's auto-layout or a sizing mode has no size of the spec's. `loose`: such a side counts as another size (asked of
 *  the spec a layer is built anew from: a size set by hand is not what that side will have). */
function sizeEdited(n: SceneNode, s: TreeNodeSpec, kind: NodeKind, loose: boolean): boolean {
  if (!("width" in n)) return false;
  const flows = s.grow !== undefined || s.alignSelf !== undefined;
  let w: number | undefined, h: number | undefined, fixedW = true, fixedH = true;
  if (kind === "TEXT") {
    const auto = s.autoResize !== undefined ? s.autoResize : s.box ? "none" : "width_and_height";
    fixedW = auto !== "width_and_height";
    fixedH = auto !== "width_and_height" && auto !== "height";
    w = s.box ? s.box.w : undefined;
    h = s.box ? s.box.h : undefined;
    // How its box follows its words (a sizing mode sets that too; "TRUNCATE" is a fixed box, as "NONE" is).
    const now = read(n, "textAutoResize");
    if (!flows && s.widthMode === undefined && s.heightMode === undefined && typeof now === "string" && (now === "TRUNCATE" ? "NONE" : now) !== (auto === "height" ? "HEIGHT" : auto === "width_and_height" ? "WIDTH_AND_HEIGHT" : "NONE")) return true;
  } else if (kind === "FRAME") {
    const g = givenSize(s);
    const flex = !!s.layout && s.layout.display === "flex";
    // A plain frame with no size is a new frame's (100 by 100: tree-diff.ts translate); with auto-layout, a side the
    // spec gives no size is whatever the frame was when its sizing was fixed.
    const own = n.type === "FRAME" && !flex ? 100 : undefined;
    w = g.w !== undefined ? g.w : own;
    h = g.h !== undefined ? g.h : own;
    for (const [k, m] of [["layoutSizingHorizontal", s.widthMode], ["layoutSizingVertical", s.heightMode]] as const) {
      const v = read(n, k);
      if (flows || typeof v !== "string" || m === "fill" || (m === "hug" && !flex)) continue;
      if (v !== (m === "hug" ? "HUG" : "FIXED")) return true;
    }
    const m = s.sizeLimits || {};
    for (const k of ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const) { const v = m[k]; if (numberEdited(n, s, k, v !== undefined ? v : null)) return true; }
  } else {
    w = s.box ? s.box.w : undefined;
    h = s.box ? s.box.h : undefined;
  }
  for (const [k, mode, fixed, want] of [["width", s.widthMode, fixedW, w], ["height", s.heightMode, fixedH, h]] as const) {
    if (flows || mode !== undefined || !fixed || want === undefined) { if (loose) return true; continue; }
    if (numberEdited(n, s, k, want)) return true;
  }
  return false;
}

/** What of `n`'s look, other than its paint and its type, is other than a build of `s` gives it (tree.ts), by the
 *  designer's name for each: its stroke, effects, corner radius, size, auto-layout, clipping, truncation, and what a
 *  spec cannot say and a build never sets (a turn, constraints, a blend mode). A frame's and a text's are read whole; an
 *  instance's and a drawing's look is their component's and their markup's, so only their size (where the spec gives
 *  one) and turn are; a copy's is its source's, and nothing of it is. */
export function lookEdits(n: SceneNode, s: TreeNodeSpec, loose = false): string[] {
  const kind = nodeKind(s) || "FRAME";
  const fits = kind === "TEXT" ? n.type === "TEXT" : kind === "INSTANCE" ? n.type === "INSTANCE" : kind === "FRAME" ? n.type === "FRAME" || n.type === "COMPONENT" || n.type === "COMPONENT_SET" : kind === "SVG" ? n.type === "FRAME" : false;
  if (!fits) return [];
  const out: string[] = [];
  const whole = kind === "FRAME" || kind === "TEXT";
  if (whole && strokeEdited(n, s)) out.push("stroke");
  if (whole && effectsEdited(n, s)) out.push("effects");
  if (kind === "FRAME" && cornersEdited(n, s)) out.push("corner radius");
  if (sizeEdited(n, s, kind, loose)) out.push("size");
  if (kind === "FRAME" && layoutEdited(n, s)) out.push("auto-layout");
  if (kind === "FRAME" && typeof read(n, "clipsContent") === "boolean" && read(n, "clipsContent") !== (s.clip === true)) out.push("clipping");
  if (kind === "TEXT" && !(s.autoResize === "truncate" && !s.truncate)) {
    const cut = read(n, "textTruncation");
    if (typeof cut === "string" && cut !== (s.truncate ? "ENDING" : "DISABLED")) out.push("truncation");
  }
  const turn = read(n, "rotation");
  if (typeof turn === "number" && Math.abs(turn) > 0.01) out.push("rotation");
  if (whole) {
    const c = read(n, "constraints");
    if (typeof c === "object" && c !== null && (read(c, "horizontal") !== "MIN" || read(c, "vertical") !== "MIN")) out.push("constraints");
    const blend = read(n, "blendMode");
    if (typeof blend === "string" && blend !== "PASS_THROUGH" && blend !== "NORMAL") out.push("blend mode");
  }
  return out;
}

/** Whether `n`, built from `s`, has prototype links a layer built anew in its place will not have. No spec makes them:
 *  the designer draws them, or a `setReactions` op sets them on a layer that exists, and nothing recorded says which. So
 *  they are never counted as set by hand (lookEdits): the card says they are not made again, whoever made them. A text's
 *  and a frame's only: an instance's and a drawing's may be their component's and their markup's, a copy's its source's. */
export function linksLost(n: SceneNode, s: TreeNodeSpec): boolean {
  if (s.clone !== undefined) return false;
  const kind = nodeKind(s) || "FRAME";
  const fits = kind === "TEXT" ? n.type === "TEXT" : kind === "FRAME" ? n.type === "FRAME" || n.type === "COMPONENT" || n.type === "COMPONENT_SET" : false;
  if (!fits) return false;
  try {
    const links = read(n, "reactions");
    return Array.isArray(links) && links.length > 0;
  } catch { return false; }
}

/** Whether `n`, built from `s`, has annotations a layer built anew in its place will not have: as with its links, no spec
 *  makes them, and nothing recorded says whether the designer pinned one or an `annotate` op. A copy's are its source's,
 *  and an instance's may be its main component's (`main`): the new one has those again. */
export function notesLost(n: SceneNode, s: TreeNodeSpec, main: ComponentNode | undefined): boolean {
  if (s.clone !== undefined) return false;
  try {
    const list = (x: object): string[] => { const v = read(x, "annotations"); return Array.isArray(v) ? v.map((a) => JSON.stringify(a)) : []; };
    const again = main ? list(main) : [];
    return list(n).some((a) => again.indexOf(a) < 0);
  } catch { return false; }
}

/** Everything of `n` that is other than a build of `s` gives it, as far as it can be told, by the designer's name for it:
 *  handEdits, with a text's type part by part (typeEdits) and the rest of the layer's look (lookEdits). A copy is its
 *  source as it was, so only what its own spec says of it is held to that. `edits`: handEdits' answer, when it was asked already. */
export function editsSaid(n: SceneNode, s: TreeNodeSpec, styleOf: StyleOf, held?: HeldStyles, loose = false, edits: readonly HandEdit[] = handEdits(n, s)): string[] {
  const copy = s.clone !== undefined;
  const has = (e: HandEdit): boolean => edits.indexOf(e) >= 0;
  // What is said of a layer never stops the write that asks: one Figma will not read part by part says nothing of that part.
  let type: string[] = [], look: string[] = [];
  if (n.type === "TEXT" && !copy) { try { type = typeEdits(n, s, styleOf, held); } catch { type = []; } }
  if (!copy) { try { reading = { of: n, boundVariables: "boundVariables" in n ? n.boundVariables : undefined }; look = lookEdits(n, s, loose); } catch { look = []; } finally { reading = null; } }
  return [...(has("words") && !copy ? ["words"] : []), ...(has("colour") ? ["colour"] : []), ...type, ...look, ...(has("name") ? ["name"] : []),
    ...(has("hidden") && !(copy && s.hidden === undefined) ? ["visibility"] : []), ...(has("opacity") && !(copy && s.opacity === undefined) ? ["opacity"] : [])];
}

/** What the properties of a result's instances are held to, looked up before the update is planned (keyed.ts): each one's
 *  main component, by the instance's id, and every name a spec can give the components their swap properties show, by
 *  that component's id (null: Figma did not hand it back). */
export interface HeldProps { mains: ReadonlyMap<string, ComponentNode>; swaps: ReadonlyMap<string, readonly string[] | null> }
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
/** The names a spec can give `c`: its id, key and name, and its set's when it is the set's default variant. */
export function namesOf(c: ComponentNode): string[] {
  const set = c.parent && c.parent.type === "COMPONENT_SET" ? c.parent : null;
  return [c.id, c.key, c.name, ...(set && set.defaultVariant.id === c.id ? [set.id, set.key, set.name] : [])];
}
/** The component or set whose property definitions `main`'s instances have. */
const ownerOf = (main: ComponentNode): ComponentNode | ComponentSetNode => (main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : main);
/** The value the spec's `props` give the property `key` (by its key, or its name when only one has it: tree-refs.ts mapProps);
 *  undefined when they give none, null when which one they mean cannot be told. */
function givenTo(s: TreeNodeSpec, key: string, keys: readonly string[]): string | boolean | undefined | null {
  const given: Readonly<Record<string, unknown>> = s.props || {};
  const value = (k: string): string | boolean | null => { const v = given[k]; return typeof v === "string" || typeof v === "boolean" ? v : null; };
  if (own(given, key)) return value(key);
  const bare = (k: string): string => { const i = k.lastIndexOf("#"); return i > 0 ? k.slice(0, i) : k; };
  const name = bare(key);
  if (!own(given, name) || keys.indexOf(name) >= 0) return undefined;
  return keys.filter((k) => bare(k) === name).length > 1 ? null : value(name);
}
/** What the property `key` of `n` shows while nobody sets it: its component's default, and a variant's what the component
 *  `s` names shows. Read as it is now, so a default changed since is every instance's. Undefined when it cannot be told. */
function defaultOf(n: InstanceNode, s: TreeNodeSpec, key: string, type: string, held: HeldProps): string | boolean | undefined {
  const main = held.mains.get(n.id);
  if (!main) return undefined;
  try {
    const owner = ownerOf(main), ref = s.component;
    if (type !== "VARIANT") { const d = owner.componentPropertyDefinitions; return own(d, key) ? (d[key] as ComponentPropertyDefinitions[string]).defaultValue : undefined; }
    if (owner.type !== "COMPONENT_SET" || ref === undefined) return undefined;
    const is = (c: ComponentNode | ComponentSetNode): boolean => c.id === ref || c.key === ref || c.name === ref;
    const start = is(owner) ? owner.defaultVariant : owner.children.filter((c): c is ComponentNode => c.type === "COMPONENT" && is(c))[0];
    const values = start && start.variantProperties;
    return values && own(values, key) ? values[key] : undefined;
  } catch { return undefined; } // (Figma throws on a set with errors, and on a library variant whose set it does not have)
}
/** The swap properties' components to look up on `n` before its properties can be told against `s`: those of each one that
 *  is not the very id it is held to. */
export function swapsToLookUp(n: InstanceNode, s: TreeNodeSpec, held: HeldProps): string[] {
  const out: string[] = [];
  try {
    const now = n.componentProperties, keys = Object.keys(now);
    for (const k of keys) {
      const p = now[k];
      if (!p || p.type !== "INSTANCE_SWAP" || typeof p.value !== "string") continue;
      const given = givenTo(s, k, keys), want = given === undefined ? defaultOf(n, s, k, p.type, held) : given;
      if (typeof want !== "string" || want === p.value) continue;
      out.push(p.value);
      if (given === undefined) out.push(want);
    }
  } catch { /* then none is compared */ }
  return out;
}
/** The component properties of the instance `n` whose value is other than a build of `s` gives them, as the designer calls
 *  each. `given`: only those `s` gives a value. One its component no longer has is no edit, nor one that cannot be told. */
export function propEdits(n: InstanceNode, s: TreeNodeSpec, held: HeldProps, given = false): string[] {
  // Swapped by a property of the component it is in: its own properties are then another component's.
  if (s.propRefs && s.propRefs.mainComponent !== undefined) return [];
  const out: string[] = [];
  try {
    const now = n.componentProperties, keys = Object.keys(now), names = propNames(keys);
    for (const k of keys) {
      const p = now[k];
      if (!p || (typeof p.value !== "string" && typeof p.value !== "boolean")) continue;
      const set = givenTo(s, k, keys);
      if (set === null || (given && set === undefined)) continue;
      const want = set === undefined ? defaultOf(n, s, k, p.type, held) : set;
      if (want === undefined) continue;
      // A value a write sets is never bound to a variable.
      const bound = set !== undefined && !!p.boundVariables && !!p.boundVariables.value;
      if (!bound && (p.value === want || (p.type === "INSTANCE_SWAP" && sameSwap(p.value, want, set === undefined, held)))) continue;
      out.push("property " + cut(names.get(k) || k));
    }
  } catch { return []; }
  return out;
}
/** Whether the component with the id `now` is the one `want` names (`byId`: by its id, as a default does), or that cannot be
 *  told. One that was not looked up was swapped in since. */
function sameSwap(now: string | boolean, want: string | boolean, byId: boolean, held: HeldProps): boolean {
  const names = held.swaps.get(String(now));
  if (names === undefined) return false;
  if (names === null || !byId) return names === null || names.indexOf(String(want)) >= 0;
  const other = held.swaps.get(String(want));
  return !other || other[1] === names[1]; // the same key: a library's, under two ids
}
/** A layer's or a property's name as a list or a sentence has room for it (a text nobody named has all its words for a
 *  name); `cut`: in quotes. */
export const short = (name: string): string => (name.length > 40 ? name.slice(0, 39) + "…" : name);
export const cut = (name: string): string => "'" + short(name) + "'";

/** What the designer changed by hand on an instance and inside it, as Figma lists it (`overrides`), by their name for
 *  it. Words and visibility a property decides are that property's (propEdits), never said again here; where that cannot be
 *  told they are not counted when the spec sets `props`. Of the instance itself, its look counts (a fill, a stroke, effects, corners of its own); its opacity
 *  and visibility are read against the spec (handEdits), and its size is listed whenever the spec gives one, or its
 *  content grows (lookEdits reads it where the spec fixes it). Null when Figma cannot say. */
export function insideEdits(n: InstanceNode, s: TreeNodeSpec): string[] | null {
  const all = overridden(n, s);
  return all && all.map((o) => o.word).filter((w, i, ws) => ws.indexOf(w) === i);
}
/** …each override on its own: the word for it, the layer it is on (by id) and the field. */
function overridden(n: InstanceNode, s: TreeNodeSpec): Array<{ word: string; id: string; field: string }> | null {
  let list: InstanceNode["overrides"];
  try { list = n.overrides || []; } catch { return null; }
  const byProps = !!s.props && Object.keys(s.props).length > 0;
  const WORDS_OF: Readonly<Record<string, string>> = {
    characters: "words", styledTextSegments: "text formatting", fontName: "font", fontSize: "font size", fontWeight: "font", lineHeight: "line height", letterSpacing: "letter spacing",
    paragraphSpacing: "paragraph spacing", paragraphIndent: "paragraph indent", textCase: "letter case", textDecoration: "underline or strikethrough", textStyleId: "text style",
    textAlignHorizontal: "alignment", textAlignVertical: "alignment", fills: "colour", fillStyleId: "colour", strokes: "stroke", strokeWeight: "stroke", strokeStyleId: "stroke",
    effects: "effects", effectStyleId: "effects", opacity: "opacity", visible: "visibility", cornerRadius: "corner radius",
    topLeftRadius: "corner radius", topRightRadius: "corner radius", bottomLeftRadius: "corner radius", bottomRightRadius: "corner radius", cornerSmoothing: "corner radius",
    strokeAlign: "stroke", strokeTopWeight: "stroke", strokeRightWeight: "stroke", strokeBottomWeight: "stroke", strokeLeftWeight: "stroke", dashPattern: "stroke", strokeCap: "stroke", strokeJoin: "stroke",
    blendMode: "blend mode", clipsContent: "clipping", hyperlink: "link", listSpacing: "list",
    layoutMode: "auto-layout", itemSpacing: "auto-layout", counterAxisSpacing: "auto-layout", paddingTop: "auto-layout", paddingRight: "auto-layout", paddingBottom: "auto-layout", paddingLeft: "auto-layout",
    primaryAxisAlignItems: "auto-layout", counterAxisAlignItems: "auto-layout", layoutWrap: "auto-layout",
  };
  const PROPS = ["characters", "styledTextSegments", "visible"];
  const OWN = ["opacity", "visible"];
  const out: Array<{ word: string; id: string; field: string }> = [];
  let below: Map<string, SceneNode> | null = null, keys: string[] | null = null;
  /** Whether a property of `n` decides the field `f` of its layer `id`; null when that cannot be told. */
  const byProp = (id: string, f: string): boolean | null => {
    try {
      if (!below) { below = new Map(); const all = below, add = (x: SceneNode): void => { all.set(x.id, x); if ("children" in x) x.children.forEach(add); }; n.children.forEach(add); }
      if (!keys) keys = Object.keys(n.componentProperties);
      const x = below.get(id);
      if (!x) return null;
      const refs = "componentPropertyReferences" in x ? x.componentPropertyReferences : null, key = refs && (f === "visible" ? refs.visible : refs.characters);
      return !!key && keys.indexOf(key) >= 0;
    } catch { return null; }
  };
  for (const o of list) {
    const itself = o.id === n.id;
    for (const f of o.overriddenFields as readonly string[]) {
      const word = own(WORDS_OF, f) ? WORDS_OF[f] : undefined;
      if (word === undefined || (itself && OWN.indexOf(f) >= 0)) continue;
      if (!itself && PROPS.indexOf(f) >= 0) {
        const decided = f === "styledTextSegments" ? null : byProp(o.id, f);
        if (decided === null ? byProps : decided) continue;
      }
      out.push({ word, id: o.id, field: f });
    }
  }
  return out;
}

/** The fields behind each word said of a layer, but for its type and paints (valueOf). */
const READ_BY: Readonly<Record<string, readonly string[]>> = {
  words: ["characters"], name: ["name"], visibility: ["visible"], opacity: ["opacity"], alignment: ["textAlignHorizontal", "textAlignVertical"], "paragraph spacing": ["paragraphSpacing"], "paragraph indent": ["paragraphIndent"],
  stroke: ["strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "strokeAlign", "dashPattern"], "corner radius": ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"],
  "auto-layout": ["layoutMode", "layoutWrap", "itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "primaryAxisAlignItems", "counterAxisAlignItems"],
  clipping: ["clipsContent"], truncation: ["textTruncation", "maxLines"], rotation: ["rotation"], constraints: ["constraints"], "blend mode": ["blendMode"],
};
const PAINTS_BY: Readonly<Record<string, readonly [paints: string, style: string]>> = { colour: ["fills", "fillStyleId"], stroke: ["strokes", "strokeStyleId"], effects: ["effects", "effectStyleId"] };
/** …and the part of a text's formatting (text-merge.ts). */
const TYPE_BY: Readonly<Record<string, string>> = { font: "font", "font size": "size", "line height": "line", "letter spacing": "spacing", "letter case": "case", "underline or strikethrough": "decoration", link: "link", list: "list", colour: "fills" };
/** A field as it means: by the variable that decides it, else its value. */
const fieldOf = (n: object, k: string): unknown => { const id = boundTo(n, k); return id !== null ? { bound: id } : meaning(read(n, k)); };
/** The part of a text's formatting (text-merge.ts) a field of it is, to read it run by run where the whole text reads mixed. */
const RUNS_BY: Readonly<Record<string, string>> = {
  fontName: "font", fontWeight: "font", textStyleId: "font", fontSize: "size", lineHeight: "line", letterSpacing: "spacing", textCase: "case", textDecoration: "decoration",
  paragraphSpacing: "paragraph", paragraphIndent: "indent", listSpacing: "between", hyperlink: "link", fills: "fills", fillStyleId: "fills",
};
/** One side of a layer's size: its own length (null where its words, its content or its frame's auto-layout give it one),
 *  and what its frame can change it by: `fills` it, `pulled` with it, and the frame's own length there and auto-layout. */
interface Side { own: string; fills: boolean; pulled: boolean; frame: unknown; mode: unknown }
export interface SizeNow { limits: string; auto: unknown; locked: boolean; w: Side; h: Side }
export function sizeNow(n: SceneNode): SizeNow {
  // A layer in a group is laid out, and scaled, by the frame the group is in.
  let p: BaseNode | null = n.parent;
  while (p && isGroup(p)) p = p.parent;
  const mode = p ? read(p, "layoutMode") : undefined, pins = read(n, "constraints"), auto = read(n, "textAutoResize"), frame = p;
  const free = mode === undefined || mode === "NONE" || read(n, "layoutPositioning") === "ABSOLUTE";
  const side = (k: "width" | "height", pin: string, sizing: string): Side => {
    const how = read(n, sizing), to = typeof pins === "object" && pins !== null ? read(pins, pin) : undefined;
    const v = how === "HUG" || how === "FILL" || auto === "WIDTH_AND_HEIGHT" || (auto === "HEIGHT" && k === "height") ? null : fieldOf(n, k);
    return { own: canonical(typeof v === "number" ? Math.round(v * 100) / 100 : v), fills: how === "FILL", pulled: n.parent !== frame || (free && (to === "STRETCH" || to === "SCALE")), frame: frame ? read(frame, k) : undefined, mode };
  };
  return { limits: canonical(["minWidth", "maxWidth", "minHeight", "maxHeight"].map((k) => fieldOf(n, k))), auto, locked: !!read(n, "targetAspectRatio"), w: side("width", "horizontal", "layoutSizingHorizontal"), h: side("height", "vertical", "layoutSizingVertical") };
}
/** Whether a layer's size went from `was` to `now` by more than its frame's own change did to it: each side alone, one pinned
 *  to both of the frame's sides, or scaled, with the frame's length there; one that filled it, with its auto-layout; with
 *  locked proportions, with the other side; a text's height set by its frame no longer follows its words. */
export function sizeSet(now: SizeNow, was: SizeNow): boolean {
  const moved = (a: Side, b: Side): boolean => ((a.pulled || b.pulled) && a.frame !== b.frame) || (a.fills && a.mode !== b.mode);
  const w = moved(was.w, now.w), h = moved(was.h, now.h);
  return now.limits !== was.limits || (now.auto !== was.auto && !(was.auto === "HEIGHT" && (h || now.h.fills)))
    || (now.w.own !== was.w.own && !w && !(now.locked && (h || now.h.fills))) || (now.h.own !== was.h.own && !h && !(now.locked && (w || now.w.fills)));
}
/** What `n`, built from `s`, has now behind each of `words`, what was said to be set by hand on it: to compare with a later
 *  reading, as a word already said says nothing of a second change (a size: sizeNow). One that cannot be read reads as nothing. `readText`: patch.ts's. */
export function valuesOf(n: SceneNode, s: TreeNodeSpec, words: readonly string[], readText: (t: TextNode) => TextNow): Record<string, string> {
  const out: Record<string, string> = {};
  const over = n.type === "INSTANCE" && words.length ? overridden(n, s) || [] : [], below = new Map<string, SceneNode>([[n.id, n]]);
  const add = (x: SceneNode): void => { below.set(x.id, x); if ("children" in x) x.children.forEach(add); };
  if (over.length && "children" in n) { try { n.children.forEach(add); } catch { /* then those read as nothing */ } }
  // One that reads mixed: run by run, or by the fields it is mixed from.
  const field = (x: SceneNode, k: string, w: string): unknown => {
    if (read(x, k) !== figma.mixed) return fieldOf(x, k);
    const part = own(RUNS_BY, k) ? RUNS_BY[k] : undefined;
    return x.type === "TEXT" && part !== undefined ? partMeans(readText(x), part) : (own(READ_BY, w) ? READ_BY[w] || [] : []).map((f) => fieldOf(x, f));
  };
  const inside = (id: string, k: string, w: string): unknown => {
    const x = below.get(id);
    return x ? x.type === "TEXT" && k === "styledTextSegments" ? (["font", "fills", "lists"] as const).map((f) => runsMean(readText(x), f)) : field(x, k, w) : null;
  };
  const valueOf = (w: string): unknown => {
    if (n.type === "INSTANCE" && w.indexOf("property ") === 0) {
      const now = n.componentProperties, keys = Object.keys(now), names = propNames(keys);
      return keys.filter((k) => "property " + cut(names.get(k) || k) === w).map((k) => { const p = now[k]; return p ? [k, p.boundVariables && p.boundVariables.value ? p.boundVariables.value.id : p.value] : [k]; });
    }
    const part = n.type === "TEXT" && own(TYPE_BY, w) ? TYPE_BY[w] : undefined, paints = own(PAINTS_BY, w) ? PAINTS_BY[w] : undefined, style = paints ? read(n, paints[1]) : undefined;
    return [
      n.type === "TEXT" && w === "text style" ? n.getStyledTextSegments(["textStyleId"]).map((r) => [r.start, r.end, r.textStyleId]) : null,
      n.type === "TEXT" && part !== undefined ? partMeans(readText(n), part) : paints ? (typeof style === "string" && style ? style : meaning(read(n, paints[0]))) : null,
      (own(READ_BY, w) ? READ_BY[w] || [] : []).map((k) => field(n, k, w)), over.filter((o) => o.word === w).map((o) => [o.id, o.field, inside(o.id, o.field, w)]),
    ];
  };
  for (const w of words) { try { out[w] = canonical(valueOf(w)); } catch { out[w] = ""; } }
  return out;
}
/** Each prototype link, or annotation, `n` has, to compare with a later reading. */
export function listOn(n: SceneNode, k: "reactions" | "annotations"): string[] {
  try { const v = read(n, k); return Array.isArray(v) ? v.map(canonical) : []; } catch { return []; }
}

/** The hand edits of a text's type and colour that its first character has too. New words take that one's formatting, so
 *  an edit on other words alone goes with them. */
export function firstEdits(n: TextNode, s: TreeNodeSpec, styleOf: StyleOf, held?: HeldStyles): string[] {
  try {
    const at = n.characters.length ? n.getStyledTextSegments(["fills", "fillStyleId"])[0] : undefined;
    const coloured = at ? paintsEdited(at.fills, typeof at.fillStyleId === "string" ? at.fillStyleId : "", s, true) : colourEdited(n, s);
    return [...(coloured ? ["colour"] : []), ...typeEdits(n, s, styleOf, held, true)];
  } catch { return []; }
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
export function carriedFrom(n: TextNode, was: TreeNodeSpec, next: TreeNodeSpec, styleOf: StyleOf = () => undefined, held?: HeldStyles): Carried | { problem: string; way: string } | null {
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
  const lost = lostBy(n, was, next, styleOf, held).filter((e) => !(e === "words" && out.words !== undefined) && !(e === "colour" && out.colour) && !(e === "name" && out.name !== undefined));
  if (lost.length) out.lost = lost;
  return Object.keys(out).length ? out : null;
}

/** The hand edits on `n` (built from `was`) that a layer built anew from `next` does not have: `n` is other than `was`
 *  made it there, and other than `next` makes it. One the new spec gives it too is not lost. `held`: the text styles `n`
 *  is in, for one `was` names and the batch did not resolve. */
export function lostBy(n: SceneNode, was: TreeNodeSpec, next: TreeNodeSpec | null, styleOf: StyleOf, held?: HeldStyles): string[] {
  const edits = editsSaid(n, was, styleOf, held);
  if (!next || !edits.length) return edits;
  // The designer's words stay on the old text: the new one is held to the spec's.
  const after = editsSaid(n, next, styleOf, undefined, true);
  // Out of its style, the text is whatever was made of it since: lost when the new one's type is anything else.
  return edits.filter((e) => after.indexOf(e) >= 0 || (e === "text style" && after.some((a) => STYLE_PARTS.indexOf(a) >= 0)));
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

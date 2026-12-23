// What the designer changed by hand on a layer a keyed spec built (#285): its words, its colour and a few plain fields,
// read against the spec it was built from. A re-send asks it for two things: whether pairing a layer with the wrong child
// would move someone's edit (tree-match.ts), and what a text that has to be built anew must carry over (keyed.ts).
//
// Only what can be told is told: a field the spec leaves to a variable or a style reads as edited once it is no longer
// bound (or styled) at all; bound to another one, it is not looked up.
import { textOf, type TreeFill, type TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import { boundId } from "./kept";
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

/** A layer's fill is other than the spec's. A text with runs has its colours in them: not told. */
export function colourEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  if (!("fills" in n) || (n.type !== "TEXT" && n.type !== "FRAME") || Array.isArray(s.runs) || s.svg !== undefined || s.svgFile !== undefined || s.clone !== undefined) return false;
  const style = "fillStyleId" in n ? n.fillStyleId : "";
  if (s.styles && s.styles.fill !== undefined) return style === "" || style === figma.mixed;
  if (n.fills === figma.mixed || (typeof style === "string" && style !== "") || style === figma.mixed) return true;
  const now = n.fills;
  const bound = s.tokens && s.tokens.fills;
  const names = bound === undefined ? [] : typeof bound === "string" ? [bound] : bound;
  const want: TreeFill[] = s.fills ? s.fills : names.length ? names.map((v) => ({ type: "solid" as const, tokens: { color: v } })) : n.type === "TEXT" ? [{ type: "solid", color: s.font && s.font.color !== undefined ? s.font.color : "#000000" }] : [];
  if (now.length !== want.length) return true;
  return want.some((f, i) => {
    const p = now[i];
    if (f.type === "image") return !p || p.type !== "IMAGE";
    const isBound = !!p && p.type === "SOLID" && !!p.boundVariables && !!p.boundVariables.color;
    if (f.tokens && f.tokens.color !== undefined) return !isBound;
    return isBound || !isSolid(p, f.color === undefined ? "#000000" : f.color, f.opacity);
  });
}

/** The designer changed `n` by hand since `s` made it, as far as it can be told. */
export function handEdited(n: SceneNode, s: TreeNodeSpec): boolean {
  if (n.type === "TEXT" && wordsEdited(n, s)) return true;
  if (colourEdited(n, s)) return true;
  if (s.name !== undefined && n.name !== s.name) return true;
  if (!(s.propRefs && s.propRefs.visible !== undefined) && n.visible === (s.hidden === true)) return true;
  if ("opacity" in n && boundId(n, "opacity") === null && !(s.tokens && s.tokens.opacity !== undefined) && Math.abs(n.opacity - (s.opacity !== undefined ? s.opacity : 1)) > 1e-3) return true;
  return false;
}

/** What a text built anew takes from the one it replaces: what the designer changed by hand that the new spec does not
 *  change too. */
export interface Carried { words?: string; colour?: true; name?: string }

const fillOf = (s: TreeNodeSpec): string => JSON.stringify([s.fills || null, (s.tokens && s.tokens.fills) || null, (s.styles && s.styles.fill) || null, s.fills || !s.font ? null : s.font.color || null]);
/** What `next` must carry over from `n`, built from `was` (null: nothing), or why it cannot. */
export function carriedFrom(n: TextNode, was: TreeNodeSpec, next: TreeNodeSpec): Carried | { problem: string } | null {
  const out: Carried = {};
  if (wordsEdited(n, was) && textOf(was) === textOf(next) && n.characters !== textOf(next)) {
    if (Array.isArray(next.runs)) return { problem: "its words were changed by hand to “" + n.characters + "”, and the spec's `runs` say the old ones" };
    if (!n.characters.length) return { problem: "its words were deleted by hand, and the spec still has them" };
    out.words = n.characters;
  }
  if (!Array.isArray(was.runs) && !Array.isArray(next.runs) && colourEdited(n, was) && fillOf(was) === fillOf(next)) out.colour = true;
  if (was.name !== undefined && was.name === next.name && n.name !== was.name) out.name = n.name;
  return Object.keys(out).length ? out : null;
}

/** Give `to`, just built, what it carries over from `from`. `still` is called after each await. */
export async function carryOver(from: TextNode, to: TextNode, c: Carried, still: () => void): Promise<void> {
  if (c.name !== undefined) to.name = c.name;
  if (c.words !== undefined) to.characters = c.words; // its font is the new spec's, loaded as it was built
  if (!c.colour) return;
  if (from.fills !== figma.mixed) {
    setFills(to, (from.fills).slice());
    const style = from.fillStyleId;
    if (typeof style === "string" && style) { await to.setFillStyleIdAsync(style); still(); }
    return;
  }
  // Coloured word by word: only on the same characters.
  if (from.characters !== to.characters) return;
  for (const r of from.getStyledTextSegments(["fills", "fillStyleId"])) {
    to.setRangeFills(r.start, r.end, r.fills.slice());
    if (r.fillStyleId) { await to.setRangeFillStyleIdAsync(r.start, r.end, r.fillStyleId); still(); }
  }
}

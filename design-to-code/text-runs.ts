// The parts of a mixed-format text (`runs[]`), read one way by the audit, cross-check and verify. On such a text the
// node's own `font` is its FIRST run's (figma-plugin/src/text.ts), so its colour says nothing about the rest.
import { compositeOver, formatHex, parseHex } from "./color.ts";
import type { Rgba } from "./color.ts";
import { ifDefined } from "../bridge/src/json-util.ts";
import type { FontSpec, IrNode, Paint, TextRun, TokenMap } from "./types.ts";

/** One part of a text that shows: its words, its font, and how it is painted. */
export interface DrawnRun {
  text: string;
  font: FontSpec;
  /** the solids that show, bottom first: one, except when all of a stack are see-through; empty when the export states none */
  solids: Rgba[];
  /** a gradient, an image or a blended colour shows: no one colour can be worked out */
  byEye: boolean;
  /** the variable of the one solid that shows; null on any other paint */
  token: string | null;
  /** what tells one run's paint from another's, as it shows; "" when the export states none */
  key: string;
}

const BLANK = /^[\s\u200b-\u200d\u2060\ufeff]*$/;
/** the one variable a binding names */
const oneName = (t: TokenMap[string] | undefined): string | null => { const n = Array.isArray(t) && t.length === 1 ? t[0] : t; return typeof n === "string" && n ? n : null; };

function paintOf(r: TextRun, font: FontSpec): Pick<DrawnRun, "solids" | "byEye" | "token"> {
  let solids: Rgba[] = [], byEye = false, token: string | null = null;
  // `fills` is there only when the run is more than one solid; an export from before it has the colour alone
  const stack = Array.isArray(r.fills) && r.fills.length > 0;
  const paints: Paint[] = stack ? r.fills ?? [] : font.color ? [{ type: "solid", color: font.color }] : [];
  for (const p of paints) {
    if (!p || p.visible === false || p.opacity === 0) continue;
    if (p.type !== "solid") { byEye = true; continue; }
    const c = parseHex(p.color);
    if (!c || c.a <= 0) continue;
    const under = solids[0];
    if (p.blend) byEye = true;
    else if (c.a >= 1) { solids = [c]; byEye = false; token = stack ? oneName(p.tokens?.color) : oneName(r.tokens?.fills); } // nothing beneath shows
    else if (solids.length === 1 && under && under.a >= 1) { solids = [compositeOver(c, under)]; token = null; } // one colour, on any background
    else { token = solids.length ? null : stack ? oneName(p.tokens?.color) : oneName(r.tokens?.fills); solids.push(c); }
  }
  return { solids, byEye, token: byEye ? null : token };
}

/** The runs of a mixed text that show (not only spaces, not fully transparent), or [] on a text in one format. */
export function drawnRuns(n: IrNode): DrawnRun[] {
  const out: DrawnRun[] = [];
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    if (!r || typeof r.text !== "string" || BLANK.test(r.text)) continue;
    const font = r.font || {};
    const paint = paintOf(r, font);
    if (!paint.byEye && !paint.solids.length && font.color) continue; // transparent
    out.push({ text: r.text, font, ...paint, key: paint.byEye ? JSON.stringify(r.fills) : paint.solids.map(formatHex).join() });
  }
  return out;
}

/** Whether a paint, as the export states it, leaves nothing to see. */
export const isClear = (p: Paint): boolean => !p || p.visible === false || p.opacity === 0 ||
  (p.type === "solid" ? parseHex(p.color)?.a === 0 : p.type === "gradient" && Array.isArray(p.stops) && p.stops.length > 0 && p.stops.every((s) => parseHex(s?.color)?.a === 0));

/** Why no part of a text shows, whatever its layers' opacity: "blank" (only spaces, or no words), "clear" (the rest is fully
 *  transparent). null when a part shows, or when the export does not say. */
export function unseenText(n: IrNode): "blank" | "clear" | null {
  const layer = Array.isArray(n.fills) ? n.fills : [];
  const runs: Array<Partial<TextRun>> = Array.isArray(n.runs) && n.runs.length ? n.runs : [{ ...ifDefined("text", n.text), ...ifDefined("font", n.font) }];
  const worded = runs.filter((r) => typeof r?.text !== "string" || !BLANK.test(r.text));
  const clear = (r: Partial<TextRun>): boolean => {
    const color = r?.font?.color;
    // Paints on the layer only are the text's when its colour is one of theirs, else they are left over (as in the audit).
    const solids = layer.filter((p) => p?.type === "solid");
    const stack = Array.isArray(r?.fills) && r.fills.length ? r.fills : (solids.length ? solids.some((p) => p.color === color) : color === undefined) ? layer : [];
    return stack.length ? stack.every(isClear) : parseHex(color)?.a === 0;
  };
  return !worded.length ? "blank" : worded.every(clear) ? "clear" : null;
}

/** The runs of a text painted in several ways; null when what shows is all painted alike (judge it as one text). A part whose
 *  paint the export does not state is no second colour, unless it comes first: the node's font then states none either. */
export function colouredRuns(n: IrNode): DrawnRun[] | null {
  const runs = drawnRuns(n);
  const paints = new Set(runs.map((r) => r.key));
  if (runs[0]?.key !== "") paints.delete("");
  return paints.size > 1 ? runs : null;
}

/** The stated colour of a text's first words: its first run that shows, else its own font's (spaces before them have one too). */
export function firstColour(n: IrNode): string | undefined {
  const first = drawnRuns(n)[0];
  return (first ? first.font : n.font)?.color;
}

// The parts of a mixed-format text (`runs[]`), read one way by the audit, cross-check and verify. On such a text the
// node's own `font` is its FIRST run's (figma-plugin/src/text.ts), so its colour says nothing about the rest.
import { formatHex, parseHex } from "./color.ts";
import type { Rgba } from "./color.ts";
import type { FontSpec, IrNode, Paint, TokenMap } from "./types.ts";

/** One part of a text that shows: its words, its font, and how it is painted. */
export interface DrawnRun {
  text: string;
  font: FontSpec;
  tokens: TokenMap;
  /** the solids that show, bottom first (one, except on a stack); empty when the export states none */
  solids: Rgba[];
  /** a gradient, an image or a blended colour shows: no one colour can be worked out */
  byEye: boolean;
  /** what tells one run's paint from another's, as it shows (a paint hidden under a solid is no difference) */
  key: string;
}

const BLANK = /^[\s\u200b-\u200d\u2060\ufeff]*$/;

function paintOf(font: FontSpec, fills: Paint[] | undefined): { solids: Rgba[]; byEye: boolean } {
  let solids: Rgba[] = [], byEye = false;
  // `fills` is there only when the run is more than one solid; an export from before it has the colour alone
  const paints: Paint[] = Array.isArray(fills) && fills.length ? fills : font.color ? [{ type: "solid", color: font.color }] : [];
  for (const p of paints) {
    if (!p || p.visible === false || p.opacity === 0) continue;
    if (p.type !== "solid") { byEye = true; continue; }
    const c = parseHex(p.color);
    if (!c || c.a <= 0) continue;
    if (p.blend) byEye = true;
    else if (c.a >= 1) { solids = [c]; byEye = false; } // nothing beneath shows
    else solids.push(c);
  }
  return { solids, byEye };
}

/** The runs of a mixed text that show (not only spaces, not fully transparent), or [] on a text in one format. */
export function drawnRuns(n: IrNode): DrawnRun[] {
  const out: DrawnRun[] = [];
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    if (!r || typeof r.text !== "string" || BLANK.test(r.text)) continue;
    const font = r.font || {};
    const paint = paintOf(font, r.fills);
    if (!paint.byEye && !paint.solids.length && font.color) continue; // transparent
    out.push({ text: r.text, font, tokens: r.tokens || {}, ...paint, key: paint.byEye ? JSON.stringify(r.fills) : paint.solids.map(formatHex).join() });
  }
  return out;
}

/** The runs of a text painted in several ways; null when what shows is all painted alike (judge it as one text). */
export function colouredRuns(n: IrNode): DrawnRun[] | null {
  const runs = drawnRuns(n);
  return new Set(runs.map((r) => r.key)).size > 1 ? runs : null;
}

/** The stated colour of a text's first words: its first run that shows, else its own font's (spaces before them have one too). */
export function firstColour(n: IrNode): string | undefined {
  const first = drawnRuns(n)[0];
  return (first ? first.font : n.font)?.color;
}

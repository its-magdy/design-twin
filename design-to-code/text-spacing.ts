// text-spacing.ts — the room in a text that is no character's (word-spacing, the padding, margin and border of an inline element, a
// word that does not show) as a text in Figma can have it: letter spacing of the character before it. One rule for the
// capture, which writes it (capture-spec.ts), and for its check, which compares it (probe-runs.ts, verify-expect.ts).
// Pure.
import type { WalkSpace } from "./probe-capture.ts";

interface Spaced { letterSpacing?: number; wordSpacing?: number }
const r2 = (n: number): number => Math.round(n * 100) / 100;
/** A space CSS word-spacing widens. */
const SPACE = /[ \u00a0]/;

/** `parts` (a text's characters in order, `font` absent: `own`) cut so that each character's letter spacing is all the room after
 *  it: its font's, more after a space (`space.words` in the text's own font), and the text's gaps. `plain`: no word spacing. */
export function spacedParts<F extends Spaced>(parts: ReadonlyArray<{ text: string; font?: F }>, space: WalkSpace | undefined, own: F, plain = false): Array<{ text: string; font?: F }> {
  const gaps = new Map(space?.gaps ?? []), out: Array<{ text: string; font?: F }> = [];
  let at = 0;
  for (const p of parts) {
    const words = plain ? 0 : p.font ? p.font.wordSpacing ?? 0 : space?.words ?? own.wordSpacing ?? 0;
    let last: number | null = null;
    for (const ch of p.text.split("")) {
      const more = r2((gaps.get(at++) ?? 0) + (words && SPACE.test(ch) ? words : 0)), had = out[out.length - 1];
      if (had && last === more) had.text += ch;
      else out.push({ text: ch, ...(more ? { font: { ...(p.font ?? own), letterSpacing: (p.font ?? own).letterSpacing === undefined ? more : r2((p.font ?? own).letterSpacing as number + more) } } : p.font ? { font: p.font } : {}) });
      last = more;
    }
  }
  return out;
}

/** The room after the last letter before each stretch of white space that no line break is in, px a space: its characters' letter
 *  spacing, on average. In order; null for a stretch with a line break. */
export function spacesOf(parts: ReadonlyArray<{ text: string; letterSpacing?: number }>): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0, n = 0, broken = false, any = false;
  for (const p of parts) for (const ch of p.text.split("")) {
    if (/\s/.test(ch)) { sum += p.letterSpacing ?? 0; n++; broken ||= ch === "\n"; continue; }
    if (any && n) out.push(broken ? null : r2(sum / n));
    any = true;
    sum = n = 0;
    broken = false;
  }
  return out;
}

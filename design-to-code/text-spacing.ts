// text-spacing.ts — the room in a text that is no character's (word-spacing, the padding, margin and border of an inline element, a
// word that does not show) as a text in Figma can have it: letter spacing of the character before it. One rule for the
// capture, which writes it (capture-spec.ts), and for its check, which compares it (probe-runs.ts, verify-expect.ts).
// Pure.
import type { WalkSpace } from "./probe-capture.ts";

interface Spaced { letterSpacing?: number; wordSpacing?: number }
const r2 = (n: number): number => Math.round(n * 100) / 100;
/** A space CSS word-spacing widens. */
const SPACE = /[ \u00a0]/;

/** The characters of `text` as they are drawn: a letter with its marks, an emoji of several parts, is one. */
export function charsOf(text: string): string[] {
  // (nothing before U+0300 joins another, but for a line break of two)
  return /[^\u0000-\u02ff]/.test(text) ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment) : text.split("");
}

/** `parts` (a text's characters in order, `font` absent: `own`) cut so that each character's letter spacing is all the room after
 *  it: its font's, more after a space (`space.words` in the text's own font), and the text's gaps. `plain`: no word spacing. */
export function spacedParts<F extends Spaced>(parts: ReadonlyArray<{ text: string; font?: F }>, space: WalkSpace | undefined, own: F, plain = false): Array<{ text: string; font?: F }> {
  const gaps = new Map(space?.gaps ?? []), out: Array<{ text: string; font?: F }> = [];
  let at = 0, k = 0, until = parts[0]?.text.length ?? 0, last: number | null = null;
  // (a character in two styles is drawn in the first)
  for (const ch of charsOf(parts.map((p) => p.text).join(""))) {
    while (at >= until && k < parts.length - 1) { until += parts[++k]?.text.length ?? 0; last = null; }
    const font = parts[k]?.font, words = plain ? 0 : font ? font.wordSpacing ?? 0 : space?.words ?? own.wordSpacing ?? 0;
    let gap = 0;
    for (const end = at + ch.length; at < end; at++) gap += gaps.get(at) ?? 0;
    const more = r2(gap + (words && SPACE.test(ch) ? words : 0)), had = out[out.length - 1], f = font ?? own;
    if (had && last === more) had.text += ch;
    else out.push({ text: ch, ...(more ? { font: { ...f, letterSpacing: f.letterSpacing === undefined ? more : r2(f.letterSpacing + more) } } : font ? { font } : {}) });
    last = more;
  }
  return out;
}

/** How much more than its white space there is between a word and the next, px: the letter spacing of its last letter and of the
 *  white space after it. In order; null for a stretch with a line break in it. */
export function spacesOf(parts: ReadonlyArray<{ text: string; letterSpacing?: number }>): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0, n = 0, broken = false, any = false;
  for (const p of parts) for (const ch of p.text.split("")) {
    if (/\s/.test(ch)) { sum += p.letterSpacing ?? 0; n++; broken ||= ch === "\n"; continue; }
    if (any && n) out.push(broken ? null : r2(sum));
    any = true;
    sum = p.letterSpacing ?? 0;
    n = 0;
    broken = false;
  }
  return out;
}

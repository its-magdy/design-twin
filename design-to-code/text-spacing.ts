// text-spacing.ts — the room in a text that is no character's (word-spacing, the padding, margin and border of an inline element, a
// word that does not show) as a text in Figma can have it: letter spacing of the character before it. One rule for the
// capture, which writes it (capture-spec.ts), and for its check, which compares it (probe-runs.ts, verify-expect.ts).
// Pure.
import type { WalkSpace } from "./probe-capture.ts";

interface Spaced { letterSpacing?: number; lineHeight?: number | null; wordSpacing?: number; textDecoration?: string }
const r2 = (n: number): number => Math.round(n * 100) / 100;
/** A space CSS word-spacing widens. */
const SPACE = /[ \u00a0]/;

/** The characters of `text` as they are drawn: a letter with its marks, an emoji of several parts, is one. */
export function charsOf(text: string): string[] {
  // (nothing before U+0300 joins another, but for a line break of two)
  return /[^\u0000-\u02ff]/.test(text) ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment) : text.split("");
}

/** A character that does not show, takes no room and lets no line break beside it (WORD JOINER). Figma gives no room before a line's
 *  first letter nor after a paragraph's last: this one's spacing, or the letter's before it, is that room (WalkSpace.joins). */
export const JOINER = "\u2060";
/** Where Figma can part a word, after the character it finds (measured live): after a / or - but before a digit, a point or a bracket that closes, after a dash,
 *  ? ! | } or \u2026, before a \\. A browser parts none after a / . (The walk, which runs in the page, has its own: probe-capture.ts filled.) */
export const FIGMA_PARTS = /\/(?![\d.,:;!?)\]}"'\u2019/\-\u0590-\u08ff]|$)|-(?![\d.,:;!?)\]}"'\u2019/\-]|$)|[\u2010\u2012-\u2014\u2026!?|}](?![.,:;!?)\]}"'\u2019/\-|]|$)|[\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]|\S(?=[\u2014\\])/;
/** `text` without them. */
export const unjoined = (text: string): string => (text.includes(JOINER) ? text.replaceAll(JOINER, "") : text);

/** `text`, a line the page ends inside a word, with the hyphen it draws there (in place of a soft one, which Figma does not draw). */
export const withHyphen = (text: string): string => text.replace(/\u00ad?$/, "-");

/** `parts` (a text's characters in order, `font` absent: `own`) cut so that each character's letter spacing is all the room after
 *  it: its font's, more after a space (`space.words` in the text's own font), and the text's gaps; with the characters that do not
 *  show (`space.joins`), and the ones that stand for their line's height (`space.highs`). `plain`: no word spacing. `tuned`: [character, px more], for the lines that fill their box. */
export function spacedParts<F extends Spaced>(parts: ReadonlyArray<{ text: string; font?: F }>, space: WalkSpace | undefined, own: F, plain = false, tuned?: ReadonlyMap<number, number>): Array<{ text: string; font?: F }> {
  const highs = new Map(space?.highs ?? []), gaps = new Map(space?.gaps ?? []), joins = new Map(space?.joins ?? []), out: Array<{ text: string; font?: F }> = [];
  let at = 0, k = 0, until = parts[0]?.text.length ?? 0, last: number | null = null;
  const add = (ch: string, font: F | undefined, more: number): void => {
    const had = out[out.length - 1], f = font ?? own;
    if (had && last === more) had.text += ch;
    else out.push({ text: ch, ...(more ? { font: { ...f, letterSpacing: f.letterSpacing === undefined ? more : r2(f.letterSpacing + more) } } : font ? { font } : {}) });
    last = more;
  };
  // (`more` over the font's own spacing, which a character that does not show has none of)
  const joined = (by: number, font: F | undefined): void => {
    if (!by) return;
    // (nor a line under it)
    const f = font ?? own, line = f.textDecoration !== undefined && f.textDecoration !== "";
    if (line) last = null;
    add(JOINER, line ? { ...f, textDecoration: "" } : font, r2(by - (f.letterSpacing ?? 0)));
    if (line) last = null;
  };
  // (a character in two styles is drawn in the first)
  for (const ch of charsOf(parts.map((p) => p.text).join(""))) {
    const by = joins.get(at), before = out[out.length - 1];
    // (after a paragraph's last letter it is that letter's; with no room of its own, part of the run it stands in)
    if (by !== undefined && ch === "\n") { if (by) joined(by, parts[k]?.font); else if (before) before.text += JOINER; }
    while (at >= until && k < parts.length - 1) { until += parts[++k]?.text.length ?? 0; last = null; }
    const font = parts[k]?.font, words = plain ? 0 : font ? font.wordSpacing ?? 0 : space?.words ?? own.wordSpacing ?? 0;
    if (by !== undefined && ch !== "\n") joined(by, font);
    let gap = 0;
    for (const end = at + ch.length; at < end; at++) gap += (gaps.get(at) ?? 0) + (tuned?.get(at) ?? 0);
    // (the character that stands for its line's height)
    const high = highs.get(at - ch.length);
    if (high !== undefined) {
      const f = { ...(font ?? own), lineHeight: high }, more = r2(gap + (words && SPACE.test(ch) ? words : 0));
      out.push({ text: by === 0 && ch !== "\n" ? JOINER + ch : ch, font: more ? { ...f, letterSpacing: r2((f.letterSpacing ?? 0) + more) } : f });
      last = null;
    } else add(by === 0 && ch !== "\n" ? JOINER + ch : ch, font, r2(gap + (words && SPACE.test(ch) ? words : 0)));
  }
  const end = joins.get(at), final = out[out.length - 1];
  if (end !== undefined) { if (end) joined(end, parts[k]?.font); else if (final) final.text += JOINER; }
  return out;
}

/** How much more than its white space there is between a word and the next, px: the letter spacing of its last letter and of the
 *  white space after it. In order; null for a stretch with a line break in it. */
export function spacesOf(parts: ReadonlyArray<{ text: string; letterSpacing?: number }>): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0, n = 0, broken = false, any = false;
  for (const p of parts) for (const ch of unjoined(p.text).split("")) {
    if (/\s/.test(ch)) { sum += p.letterSpacing ?? 0; n++; broken ||= ch === "\n"; continue; }
    if (any && n) out.push(broken ? null : r2(sum));
    any = true;
    sum = p.letterSpacing ?? 0;
    n = 0;
    broken = false;
  }
  return out;
}

// text-lines.ts — verify-screen --compare: the white space at the ends of a text and of its lines, judged by what it does to
// the letters. Figma draws every space and empty line a text has; a page can draw the same with other characters (a padding, a
// text-indent), or not at all (HTML collapses plain spaces). So lines are compared by where they start (`textLines`, measured by
// probe-lines.ts), and characters only where no place tells. Pure.
import type { TextLines, VerifySpec } from "./types.ts";

/** What a text's lines say: `same`, every line starts where the design's does; `off`: `want` and `got`, px, in the design's own
 *  alignment from the line furthest back; `unknown`: the width of the design's spaces is not known (a tab, a wide space). */
export type LinesJudged = { kind: "same" } | { kind: "off"; want: number[]; got: number[] } | { kind: "unknown"; why: string };

const r2 = (n: number): number => Math.round(n * 100) / 100;
/** the white space a line starts with, and the one it ends with */
export const leadOf = (l: string): string => /^\s*/.exec(l)?.[0] ?? "";
export const tailOf = (l: string): string => (/\S/.test(l) ? /\s*$/.exec(l)?.[0] ?? "" : "");
const plain = (t: string): string => t.replace(/\u00a0/g, " ");

/** A text without the empty lines at its ends, and how many there were. */
export function splitEnds(t: string): { before: number; after: number; body: string } {
  const lines = t.split("\n"), first = lines.findIndex((l) => l.trim() !== ""), last = lines.findLastIndex((l) => l.trim() !== "");
  return first < 0 ? { before: 0, after: 0, body: "" } : { before: first, after: lines.length - 1 - last, body: lines.slice(first, last + 1).join("\n") };
}
/** …its lines without the white space at their ends. */
export const bareLines = (t: string): string => t.split("\n").map((l) => l.trim()).join("\n");

/** The design's `body` against the page's `shown`, line by line; null when the page's lines were not read, or are other lines. */
export function judgeLines(spec: VerifySpec, { body, before }: { body: string; before: number }, lines: TextLines, tolerance: number): LinesJudged | null {
  const page = splitEnds(lines.shown), D = body.split("\n"), H = page.body.split("\n"), at = lines.at?.slice(page.before, page.before + H.length);
  if (!at || !lines.lead || !lines.tail || D.length !== H.length || D.some((l, i) => (l.trim() === "") !== (at[i] === null || at[i] === undefined))) return null;
  const space = lines.space ?? 0, align = spec.align ?? "left";
  // px of the design's white space: as wide as the page's when that is the same, else a space for each space
  const wide = (want: string, have: string, drawn: number): number | null => (plain(want) === plain(have) ? drawn : /^ *$/.test(plain(want)) ? plain(want).length * space : null);
  const leads = D.map((l, i) => wide(leadOf(l), leadOf(H[i] ?? ""), lines.lead?.[page.before + i] ?? 0));
  // Spaces at the end of a line are not in Figma's box or ink: they move a centred or right-aligned line only where they are no
  // plain ones (`hang`), as far as known. Both readings are taken as right, so none is called wrong that may not be.
  const tails = (hang: boolean): Array<number | null> => D.map((l, i) => {
    const t = tailOf(l), kept = hang ? t.replace(/ +$/, "") : t;
    return kept === "" ? 0 : wide(kept, tailOf(H[i] ?? ""), lines.tail?.[page.before + i] ?? 0);
  });
  const text = D.map((l) => l.trim() !== ""), got = at.filter((x): x is number => typeof x === "number");
  const indent = (i: number): number => spec.lineIndents?.[i + before] ?? 0;
  const shift = (l: number, t: number): number => (align === "left" ? (lines.rtl ? t : l) : align === "right" ? -(lines.rtl ? l : t) : ((lines.rtl ? -1 : 1) * (l - t)) / 2);
  // (spaces all lines start with move them alike, however wide they are, unless one wraps: it goes on at the edge)
  const wraps = lines.wraps !== undefined, edge = wraps || spec.linesWrap === true, alike = !edge && new Set(D.filter((_l, i) => text[i]).map((l) => plain(leadOf(l)))).size === 1;
  const usesLead = align !== "right" || lines.rtl === true, usesTail = align !== "left" || lines.rtl === true;
  if (usesLead && !alike && leads.some((x, i) => text[i] && x === null)) {
    const flat = got.every((x) => Math.abs(x) <= tolerance);
    return flat && !edge ? { kind: "off", want: [], got } : { kind: "unknown", why: "its lines start with a tab or another space than the page's, whose width in Figma is not known" };
  }
  let off: LinesJudged | null = null;
  for (const hang of usesTail ? [true, false] : [true]) {
    const t = tails(hang);
    if (usesTail && t.some((x, i) => text[i] && x === null)) return { kind: "unknown", why: "its lines end with a tab or another space than the page's, whose width in Figma is not known" };
    const wants = D.flatMap((_l, i) => (text[i] ? [shift((alike ? 0 : leads[i] ?? 0) + indent(i), t[i] ?? 0)] : []));
    const base = Math.min(...wants, ...(edge ? [0] : [])), rest = wraps ? Math.abs((lines.wraps ?? 0) + base) : 0;
    if (wants.every((w, i) => Math.abs(w - base - (got[i] ?? 0)) <= tolerance) && rest <= tolerance) return { kind: "same" };
    off ??= { kind: "off", want: [...wants.map((w) => r2(w - base)), ...(wraps ? [r2(-base)] : [])], got: [...got, ...(wraps ? [lines.wraps ?? 0] : [])] };
  }
  return off;
}

/** The white space every line of `t` starts with. */
export function sharedLead(t: string): string {
  const leads = t.split("\n").filter((l) => l.trim() !== "").map((l) => plain(leadOf(l)));
  let out = leads[0] ?? "";
  for (const l of leads) while (!l.startsWith(out)) out = out.slice(0, -1);
  return out;
}
/** Is the leftmost letter where the design has it? `ink`: how much further in than its box a letter's ink is. True too when the page
 *  starts its lines with the same white space: textBox.x says the rest. null: no place in the export, or not known. */
export function sharedPlace(spec: VerifySpec, body: string, lines: TextLines, ink: number, tolerance: number): boolean | null {
  const want = sharedLead(body), have = sharedLead(splitEnds(lines.shown).body);
  if (want === have) return true;
  if (spec.x === undefined || lines.x === undefined) return null;
  if (spec.positionFrom === "renderBox") return spec.x >= lines.x - tolerance && spec.x <= lines.x + Math.max(0, ink) + tolerance;
  return (spec.align ?? "left") !== "left" || !/^ *$/.test(want) || lines.space === undefined ? null : Math.abs(spec.x + want.length * lines.space - lines.x) <= tolerance;
}

/** Characters without a width: a soft hyphen, zero-width spaces, direction marks, a word joiner; a joiner only at an end or beside white
 *  space, where it joins nothing (inside a word it can change its letters). */
const NO_WIDTH = /[\u00ad\u200b\u200e\u200f\u2060\ufeff]|(?<=^|\s)[\u200c\u200d]|[\u200c\u200d](?=\s|$)/gu;
export const dropNoWidth = (t: string): string => t.replace(NO_WIDTH, "");
export const noWidthIn = (t: string): string => [...new Set(t.match(NO_WIDTH) ?? [])].map((ch) => `\\u${(ch.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`).join(", ");

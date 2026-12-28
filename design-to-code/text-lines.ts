// text-lines.ts — verify-screen --compare: the white space at the ends of a text and of its lines, judged by what it does to
// the letters. Figma draws every space and empty line a text has; a page can draw the same with other characters (a padding, a
// text-indent), or not at all (HTML collapses plain spaces). So lines are compared by where they start (`textLines`, measured by
// probe-lines.ts), and characters only where no place tells. Pure.
import type { TextLines, VerifySpec } from "./types.ts";

/** What a text's lines say: `same`, every line starts where the design's does; `off`: `want` and `got`, px, in the design's own
 *  alignment from the line furthest back; `breaks`: it wraps at other words, as its spaces leave another room (of `same`: it may); `above`: the page's spaces before a line fill a row of their own, `below`: those after it; `unknown`: the width of the design's spaces is not known (a tab, a wide space), or (`moot`) the page is
 *  right by one way Figma may draw them and wrong by another. */
export type LinesJudged = { kind: "same"; breaks?: true } | { kind: "breaks" } | { kind: "above" } | { kind: "below" } | { kind: "off"; want: number[]; got: number[] } | { kind: "unknown"; why: string; moot?: true };

/** WHAT FIGMA DOES THAT NOBODY HAS MEASURED. `figma`: undefined, not measured: where only this decides, a text is `unverifiable`. Once it is
 *  measured, write true or false there, and it is judged so. `likely`: what is told where the page is wrong either way. */
export const UNMEASURED = {
  leadMoves: { figma: undefined, likely: true, what: "whether spaces at the start of a centred or right-aligned line take room" },
  wideAtWrap: { figma: undefined, likely: false, what: "whether no-break or wide spaces move a centred or right-aligned row that wraps after them" },
  spacesAtWrap: { figma: undefined, likely: false, what: "whether several plain spaces move a centred or right-aligned row that wraps after them" },
  beforeLastBreak: { figma: undefined, likely: true, what: "whether plain spaces before a line break at the end of the whole text move their line" },
  spacesAfterWide: { figma: undefined, likely: false, what: "whether plain spaces after a no-break or wide space at the end of the whole text move its line" },
  // (true or undefined: a narrower text than the ink is `unverifiable`)
  blankLineInk: { figma: undefined, likely: false, what: "whether the design's ink holds the wide spaces of a line of nothing else" },
} satisfies Record<string, { figma: boolean | undefined; likely: boolean; what: string }>;
export type FigmaSpaces = Record<keyof typeof UNMEASURED, { figma: boolean | undefined; likely: boolean; what: string }>;
type Drawn = Record<keyof typeof UNMEASURED, boolean>;

const num = (x: unknown): x is number => typeof x === "number";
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

const lettered = (t: string): number[] => t.split("\n").flatMap((l, i) => (l.trim() === "" ? [] : [i]));
/** The page's lines (and `text`, its words) with the design's empty lines between its blocks, where the page has room instead, whatever makes
 *  it: `stepsOff` says whether that is as high. As they are when the page has other lines than the design. */
export function fitBlocks(design: string, lines: TextLines, text: string): { lines: TextLines; text: string } {
  const want = lettered(design), cuts = new Set(lines.blocks);
  if (!cuts.size || lettered(lines.shown).length !== want.length) return { lines, text };
  const fit = (t: string): Array<number | null> => {
    const has = lettered(t);
    return t.split("\n").flatMap((_l, i) => { const k = has.indexOf(i); return [...(k > 0 && cuts.has(k) ? Array.from({ length: (want[k] ?? 0) - (want[k - 1] ?? 0) - 1 }, () => null) : []), i]; });
  };
  const order = fit(lines.shown), put = (t: string): string => { const l = t.split("\n"); return fit(t).map((i) => (i === null ? "" : l[i] ?? "")).join("\n"); };
  const move = <T>(list: T[] | undefined, none: T): T[] | undefined => list && order.map((i) => (i === null ? none : list[i] ?? none));
  const { at, lead, tail, spaces, tailSpaces, last, lastWidth, reach, leadAbove, tailBelow, soft } = lines, space = lines.space ?? 0;
  const moved = { at: move(at, null), lead: move(lead, 0), tail: move(tail, 0), spaces: move(spaces, space), tailSpaces: move(tailSpaces, space), last: move(last, null), lastWidth: move(lastWidth, null), reach: move(reach, null),
    leadAbove: leadAbove?.map((i) => order.indexOf(i)), tailBelow: tailBelow?.map((i) => order.indexOf(i)), soft: soft?.map((s) => ({ ...s, line: order.indexOf(s.line) })) };
  return { lines: { ...lines, ...Object.fromEntries(Object.entries(moved).filter(([, v]) => v !== undefined)), shown: put(lines.shown) }, text: put(text) };
}
/** a line, how far from the row before it the page has it and the design, px (a design's may be a range) */
export interface StepOff { line: number; within?: true; want: number; got: number }
/** Which of the page's lines are not as far below the one before them as the design's: by the design's own line heights, its empty lines and
 *  its paragraph or list spacing, whatever the page makes that room with. A line whose height the font says is as high as the browser draws
 *  it by itself. `unknown`: the lines whose place in the design is not known, and why: its "spacing", or the "height" of a line.
 *  `built`: the page's own line height, which has a row of its own: what follows from that alone is not told again. */
export function stepsOff(spec: VerifySpec, design: string, lines: TextLines, built: number | null, tolerance: number): { off: StepOff[]; unknown: Array<{ line: number; within?: true; why: "spacing" | "height" }> } {
  const want = lettered(design), off: StepOff[] = [], unknown: Array<{ line: number; within?: true; why: "spacing" | "height" }> = [];
  if (lettered(lines.shown).length !== want.length) return { off, unknown };
  const highOf = (i: number, size?: number, strut?: number): [number, number] | null => {
    const own = spec.lineHigh?.[i] && size !== undefined ? spec.sizeHigh?.[String(size)] : undefined;
    // (in Figma a row is as high as its letters say; on a page at least as the font of their block does)
    return own !== undefined ? [own, strut ? Math.max(own, spec.sizeHigh?.[String(strut)] ?? Math.max(...Object.values(spec.sizeHigh ?? {}))) : own] : spec.lineHigh ? spec.lineHigh[i] ?? null : spec.lineHeight === undefined ? null : [spec.lineHeight, spec.lineHeight];
  };
  for (const s of lines.steps ?? []) {
    const a = highOf(s.within ? s.line : s.line - 1, s.sizes?.[0], s.strut), b = highOf(s.line, s.sizes?.[1], s.strut), of = { line: s.line, ...(s.within ? { within: true as const } : {}) }, tol = (s.mixed ? 2 * tolerance : tolerance) + 0.01;
    const empty = s.within ? 0 : (want[s.line] ?? 0) - (want[s.line - 1] ?? 0) - 1, gap = s.within ? [0, 0] as const : spec.lineGaps ? spec.lineGaps[s.line - 1] ?? null : [0, empty] as const;
    const fits = ([lo, hi]: readonly [number, number], room: number, by = s.step): boolean => by >= lo + room - tol && by <= hi + room + tol;
    // where the page leaves the height to the font too (but for a part of the text), a browser's is right; else the design's box tells it, unless other letters are in a row
    const byFont = s.natural === undefined ? null : [s.natural, s.natural] as const, auto = !s.set || built === null ? byFont : spec.lineAuto !== undefined && !s.grown ? [Math.min(spec.lineAuto, s.natural ?? spec.lineAuto), Math.max(spec.lineAuto, s.natural ?? spec.lineAuto)] as const : null;
    const known = a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const : !a && !b ? auto : null, base = known ?? byFont;
    if (!base) { unknown.push({ ...of, why: "height" }); continue; }
    const row = spec.lineHeight ?? (s.set ? spec.lineAuto : undefined) ?? s.high ?? base[0], room = gap ? gap[0] + gap[1] * row : 0;
    if (!gap) {
      // (above where it is without any room, a line is wrong whatever the design's is)
      if (s.step < base[0] - tol && known) off.push({ ...of, want: r2(base[0]), got: s.step }); else unknown.push({ ...of, why: "spacing" });
      continue;
    }
    if (fits(base, room)) continue;
    if (!known) { unknown.push({ ...of, why: "height" }); continue; }
    const more = built !== null && spec.lineHeight !== undefined && Math.abs(built - spec.lineHeight) > tolerance && !spec.lineHigh ? built - spec.lineHeight : 0;
    if (more && (fits(base, room, s.step - more) || fits(base, room, s.step - more * (1 + empty)))) continue;
    off.push({ ...of, want: r2((s.step < base[0] + room ? base[0] : base[1]) + room), got: s.step });
  }
  return { off, unknown };
}

interface Ends { body: string; before: number; after: number }
/** The design's `body` against the page's `shown`, line by line; null when the page's lines were not read, or are other lines. Judged by every
 *  way Figma may draw what is not measured (UNMEASURED) and this text has. */
export function judgeLines(spec: VerifySpec, ends: Ends, lines: TextLines, tolerance: number, figma: FigmaSpaces = UNMEASURED): LinesJudged | null {
  const { body, after } = ends, last = body.slice(body.lastIndexOf("\n") + 1), keys = Object.keys(UNMEASURED).filter((k): k is keyof Drawn => k in UNMEASURED);
  const has: Drawn = { leadMoves: /(^|\n)[^\S\n]+\S/.test(body), wideAtWrap: lines.soft?.some((s) => s.wide > 0) === true, spacesAtWrap: lines.soft?.some((s) => s.plain > 0) === true,
    beforeLastBreak: after > 0 && / $/.test(last), spacesAfterWide: after === 0 && /[^\S ] +$/.test(last), blankLineInk: false };
  const likely = Object.fromEntries(keys.map((k) => [k, figma[k].figma ?? figma[k].likely])) as Drawn, by = (d: Drawn): LinesJudged | null => judgeAs(spec, ends, lines, tolerance, d);
  const first = by(likely), open = keys.filter((k) => has[k] && figma[k].figma === undefined);
  if (first === null || !open.length || (spec.align ?? "left") === (lines.rtl ? "right" : "left")) return first;
  let ways: Drawn[] = [likely];
  for (const k of open) ways = ways.flatMap((d) => [d, { ...d, [k]: !d[k] }]);
  const all = ways.slice(1).map(by), right = (j: LinesJudged | null): boolean => j?.kind === "same";
  if (first.kind === "unknown" || all.every((j) => right(j) === right(first))) return right(first) ? all.find((j) => j?.kind === "same" && j.breaks) ?? first : first;
  const alone = open.filter((k) => right(by({ ...likely, [k]: !likely[k] })) !== right(first));
  return { kind: "unknown", moot: true, why: `${(alone.length ? alone : open).map((k) => figma[k].what).join(", and ")}, is not known of Figma, and only that decides whether the build is right` };
}
/** …when Figma draws the white space as `drawn` says */
function judgeAs(spec: VerifySpec, { body, before, after }: Ends, lines: TextLines, tolerance: number, drawn: Drawn): LinesJudged | null {
  const page = splitEnds(lines.shown), D = body.split("\n"), H = page.body.split("\n"), at = lines.at?.slice(page.before, page.before + H.length);
  if (!at || !lines.lead || !lines.tail || D.length !== H.length || D.some((l, i) => (l.trim() === "") !== (at[i] === null || at[i] === undefined))) return null;
  const align = spec.align ?? "left";
  // px of the design's white space: a space for each plain one, in the font of the letter beside it (`worth`: how many of those
  // they are, when they are in another size); others as the page's font has them (`own`); else as wide as the page's when that is the same
  const wide = (want: string, have: string, shown: number, space: number | undefined, worth: number | null | undefined, own: number | undefined): number | null =>
    (want === "" ? 0 : space && worth !== null && /^ *$/.test(plain(want)) ? (worth ?? want.length) * space : own !== undefined && !spec.lineSpaces ? own : plain(want) === plain(have) ? shown : null);
  const nth = lettered(body), own = (i: number): [number, number] | undefined => lines.design?.[nth.indexOf(i)];
  const starts = align === (lines.rtl ? "right" : "left"), leads = D.map((l, i) => (!starts && !drawn.leadMoves ? 0 : wide(leadOf(l), leadOf(H[i] ?? ""), lines.lead?.[page.before + i] ?? 0, lines.spaces?.[page.before + i] ?? lines.space, spec.lineSpaces?.[before + i]?.[0], own(i)?.[0])));
  // Figma moves a centred or right-aligned line by the spaces it ends with. Not by plain ones at the end of the whole text: these
  // hang there (as those after any line do where it is about the room for its words: `hang`)
  const atEnd = (i: number): boolean => after === 0 && i === D.length - 1;
  const tails = (hang: boolean): Array<number | null> => D.map((l, i) => {
    const t = tailOf(l), bare = t.replace(/ +$/, ""), stays = atEnd(i) ? bare !== "" && drawn.spacesAfterWide : i < D.length - 1 || drawn.beforeLastBreak, kept = hang || !stays ? bare : t;
    const all = spec.lineSpaces?.[before + i]?.[1], space = lines.tailSpaces?.[page.before + i] ?? lines.space, wideAs = own(i)?.[1];
    return wide(kept, tailOf(H[i] ?? ""), lines.tail?.[page.before + i] ?? 0, space, all && all * (kept.length / t.length), wideAs === undefined || !space ? undefined : wideAs + (kept.length - (atEnd(i) ? bare : t).length) * space);
  });
  const text = D.map((l) => l.trim() !== ""), got = at.filter((x): x is number => typeof x === "number");
  const indent = (i: number): number => spec.lineIndents?.[i + before] ?? 0;
  const shift = (l: number, t: number): number => (align === "left" ? (lines.rtl ? t : l) : align === "right" ? -(lines.rtl ? l : t) : ((lines.rtl ? -1 : 1) * (l - t)) / 2);
  // (a first row too wide for its box starts at the box's edge, whatever its alignment)
  const placed = (w: number | null | undefined, l: number, t: number): number => {
    const room = spec.lineRoom;
    if (!num(w) || !num(room) || l + w + t <= room) return shift(l, t);
    return align === "center" ? (rtl ? -1 : 1) * (l + w / 2 - room / 2) : usesLead ? shift(l, t) : (align === "right" ? 1 : -1) * (l + w - room);
  };
  // (spaces all lines start with move them alike, however wide they are, unless one wraps, as it goes on at the edge, or they are of several sizes)
  const known = leads.filter((x, i): x is number => text[i] === true && x !== null), sized = known.length > 0 && Math.max(...known) - Math.min(...known) > 0.5;
  const last = lines.last?.slice(page.before, page.before + H.length), wraps = lines.wraps !== undefined || (last?.some((x) => x !== null) ?? false), edge = wraps || spec.linesWrap === true, alike = !edge && !sized && new Set(D.filter((_l, i) => text[i]).map((l) => plain(leadOf(l)))).size === 1;
  const rtl = lines.rtl === true, usesLead = align === "center" || (align === "left") !== rtl, usesTail = align === "center" || (align === "left") === rtl;
  if (usesLead && !alike && leads.some((x, i) => text[i] && x === null)) {
    const flat = got.every((x) => Math.abs(x) <= tolerance);
    return flat && !edge ? { kind: "off", want: [], got } : { kind: "unknown", why: "its lines start with a tab or another space than the page's, whose width in Figma is not known" };
  }
  const other = (i: number): boolean => plain(leadOf(D[i] ?? "")) !== plain(leadOf(H[i] ?? ""));
  if (lines.tailBelow?.length) return { kind: "below" };
  if (lines.leadAbove?.some((i) => other(i - page.before))) return { kind: "above" };
  // On the side a line is not aligned to, its spaces move no letter: they only leave less room before the first break. So does the
  // line of the design end its first row at the same word?
  let breaks = false;
  if (!usesLead && num(spec.lineRoom)) for (const [i] of D.entries()) {
    const at = lines.reach?.[page.before + i], lead = leads[i];
    if (!text[i] || (!other(i) && Math.abs((lines.indent ?? 0) - (lines.indent ? indent(0) : 0)) <= tolerance)) continue;
    if (!at || !num(lead)) { breaks ||= num(last?.[i]); continue; }
    // (no-break spaces after the line's last word go with it)
    const from = lead + indent(i), room = spec.lineRoom, after = tails(true)[i];
    // (one word alone goes on past the edge, or below the spaces before it)
    const full = from + at[0] + (at[1] === null ? after ?? 0 : 0);
    if ((full > room + 1 && at[2] > 1) || (at[1] !== null && from + at[1] + (after ?? 0) < room - 1)) return { kind: "breaks" };
    breaks ||= after === null || (full > room + 0.1 && (at[2] > 1 || / /.test(leadOf(D[i] ?? "")))) || (at[1] !== null && from + at[1] < room - 0.1);
  }
  // (the spaces the design has where a row of the page wraps: of a line's first row, and of one in its middle)
  const kept = (s: { wide: number; plain: number }): number => shift(0, (drawn.wideAtWrap ? s.wide : 0) + (drawn.spacesAtWrap ? s.plain : 0));
  const softs = usesTail ? lines.soft ?? [] : [], softOf = (i: number): number => { const s = softs.find((x) => x.at === undefined && x.line === page.before + i); return s ? kept(s) : 0; };
  let off: LinesJudged | null = null;
  // (where a line has no room for all the plain spaces after it, whether Figma moves it by those that fit or by none is not known)
  const t0 = tails(false), full = usesTail && num(spec.lineRoom) && D.some((l, i) => {
    const w = num(last?.[i]) ? lines.lastWidth?.[page.before + i] : lines.reach?.[page.before + i]?.[0], room = spec.lineRoom;
    return text[i] === true && !atEnd(i) && / $/.test(l) && num(w) && num(room) && (num(last?.[i]) ? 0 : (leads[i] ?? 0) + indent(i)) + w + (t0[i] ?? 0) > room;
  });
  for (const hang of full ? [false, true] : [false]) {
    const t = hang ? tails(true) : t0;
    if (usesTail && t.some((x, i) => text[i] && x === null)) return { kind: "unknown", why: "its lines end with a tab or another space than the page's, whose width in Figma is not known" };
    // (of a line that wraps, the spaces before it are in its first row, and those after it in its last)
    const wants = D.flatMap((_l, i) => (text[i] ? [placed(lines.reach?.[page.before + i]?.[0], lines.leadAbove?.includes(page.before + i) ? 0 : (alike ? 0 : leads[i] ?? 0) + indent(i), num(last?.[i]) ? 0 : t[i] ?? 0) + softOf(i)] : []));
    const ends = D.flatMap((_l, i) => (num(last?.[i]) ? [{ want: placed(lines.lastWidth?.[page.before + i], 0, t[i] ?? 0), got: last[i] }] : []));
    const middle = [...(lines.wraps === undefined ? [] : [{ want: 0, got: lines.wraps }]), ...softs.flatMap((s) => (s.at === undefined ? [] : [{ want: kept(s), got: s.at }]))];
    const rows = [...wants.map((want, i) => ({ want, got: got[i] ?? 0 })), ...ends, ...middle], base = Math.min(...rows.map((x) => x.want), ...(edge && !ends.length ? [0] : []));
    if (rows.every((x) => Math.abs(x.want - base - (x.got ?? 0)) <= tolerance)) return hang ? { kind: "unknown", why: "a line has no room for all the spaces after it, and whether Figma moves it by those that fit is not known" } : { kind: "same", ...(breaks ? { breaks: true as const } : {}) };
    off ??= { kind: "off", want: rows.map((x) => r2(x.want - base)), got: rows.map((x) => x.got ?? 0) };
  }
  // (a tab is one space wide where Figma was measured, but that is not known of every font and place)
  if (off && lines.design && D.some((l) => /\t/.test((usesLead ? leadOf(l) : "") + (usesTail ? tailOf(l) : ""))))
    return !edge && got.every((x) => Math.abs(x) <= tolerance) ? { kind: "off", want: [], got } : { kind: "unknown", why: "its lines start or end with a tab, whose width in Figma is not known" };
  return off;
}

/** a line of only white space with a wide space other than U+3000 in it */
export const WIDE_LINE = /(^|[\n\u2028\u2029])[^\S\n\u2028\u2029]*[\u1680\u2000-\u200a\u202f\u205f][^\S\n\u2028\u2029]*([\n\u2028\u2029]|$)/;
/** a wide space other than U+3000 at the end of a line */
const WIDE_END = /(^|\n)[^\S\n]*[\u1680\u2000-\u200a\u202f\u205f][^\S\n]*\S|\S[^\S\n]*[\u1680\u2000-\u200a\u202f\u205f][^\S\n]*(\n|$)/;
/** Figma's ink holds most wide spaces at the ends of a line (an em space, a thin space; not U+3000) as a point where each starts, so it can
 *  start before the first letter: `spec` with the place and the width of its letters instead, as the page's font has those spaces. That the
 *  ink holds them is told by its width: it is that of the letters, or of the letters and the spaces. "unread": the page's lines do not say. */
export function lettersOf(spec: VerifySpec, designText: string, lines: TextLines | undefined, box: { w?: unknown } | null): VerifySpec | "unread" {
  if ((spec.positionFrom !== "renderBox" && spec.widthFrom !== "renderBox") || !WIDE_END.test(designText)) return spec;
  if (!lines?.wide) return "unread";
  const [l, r] = lines.wide, w = box?.w;
  if (spec.widthFrom === "renderBox" && num(spec.width) && num(w) && Math.abs(spec.width - w - l - r) >= Math.abs(spec.width - w)) return spec;
  return { ...spec, ...(spec.positionFrom === "renderBox" && num(spec.x) ? { x: r2(spec.x + l) } : {}), ...(spec.widthFrom === "renderBox" && num(spec.width) ? { width: r2(spec.width - l - r) } : {}) };
}

/** A text compared by its box, which holds the white space at the ends of its lines: does the page hold as much, in a padding or a
 *  margin, with the letters where the spaces put them? `el`: the text's element. */
export function boxHolds(spec: VerifySpec, designText: string, lines: TextLines, el: { x: unknown; w: unknown }, tolerance: number, field: "x" | "width"): boolean {
  const D = splitEnds(designText), body = D.body.split("\n"), align = spec.align ?? "left";
  // (a left-aligned text that is read from the right has the no-break spaces after its lines at its box's left)
  if (field === "x" && spec.positionFrom === "box" && lines.rtl && align === "left" && num(spec.x) && num(lines.held?.[0]) && Math.abs(lines.held[0] - spec.x) <= tolerance && plain(tailOf(D.body)) === plain(tailOf(splitEnds(lines.shown).body)) && /[^\S \n] *(\n|$)/.test(D.body)) return lines.at === undefined || judgeLines(spec, D, lines, tolerance)?.kind === "same";
  if (spec.positionFrom !== "box" || spec.widthFrom || !num(spec.x) || !num(spec.width) || !num(lines.x) || !/(^|\n)[^\S\n]+\S|\S[^\S\n]+(\n|$)/.test(D.body)) return false;
  const { x, width } = spec, judged: LinesJudged | null = lines.at ? judgeLines(spec, D, lines, tolerance) : body.length > 1 ? null : { kind: "same" };
  if ((judged?.kind !== "same" && !(judged?.kind === "unknown" && judged.moot)) || ![lines.held ?? [], [el.x, el.w]].some(([l, w]) => num(l) && num(w) && Math.abs(l - x) <= tolerance && Math.abs(w - width) <= 1)) return false;
  // (the letters of the line furthest out start as far in as its spaces are wide)
  const { space, design } = lines, leads = body.filter((l) => l.trim() !== "").map((l) => leadOf(l));
  if ((!design && !leads.every((l) => /^ *$/.test(plain(l)))) || spec.lineSpaces || lines.spaces || !num(space)) return false;
  return align !== "left" || lines.rtl === true || Math.abs(lines.x - x - Math.min(...leads.map((l, i) => design?.[i]?.[0] ?? l.length * space))) <= tolerance;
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
  if (spec.x === undefined || lines.x === undefined || spec.list) return null; // (a list's box and ink start at its markers)
  // (without white space at its ends, a hugging box starts at the leftmost letter)
  if (spec.positionFrom === "box" && want === "" && !/^\s|[^\S \n] *$/m.test(body)) return Math.abs(spec.x - lines.x) <= tolerance;
  if (spec.positionFrom === "renderBox") return spec.x >= lines.x - tolerance && spec.x <= lines.x + Math.max(0, ink) + tolerance;
  return (spec.align ?? "left") !== "left" || !/^ *$/.test(want) || lines.space === undefined || spec.lineSpaces || lines.spaces?.some((w) => w !== lines.spaces?.[0]) ? null : Math.abs(spec.x + want.length * (lines.spaces?.[0] ?? lines.space) - lines.x) <= tolerance;
}

/** Characters without a width: a soft hyphen, zero-width spaces, direction marks, a word joiner; a joiner only at an end or beside white
 *  space, where it joins nothing (inside a word it can change its letters). */
const NO_WIDTH = /[\u00ad\u200b\u200e\u200f\u2060\ufeff]|(?<=^|\s)[\u200c\u200d]|[\u200c\u200d](?=\s|$)/gu;
export const dropNoWidth = (t: string): string => t.replace(NO_WIDTH, "");
export const noWidthIn = (t: string): string => [...new Set(t.match(NO_WIDTH) ?? [])].map((ch) => `\\u${(ch.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`).join(", ");

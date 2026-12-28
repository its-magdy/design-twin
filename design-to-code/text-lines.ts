// text-lines.ts — verify-screen --compare: the white space at the ends of a text and of its lines, judged by what it does to
// the letters. Figma draws every space and empty line a text has; a page can draw the same with other characters (a padding, a
// text-indent), or not at all (HTML collapses plain spaces). So lines are compared by where they start (`textLines`, measured by
// probe-lines.ts), and characters only where no place tells. Pure.
import type { TextLines, VerifySpec } from "./types.ts";

/** What a text's lines say: `same`, every line starts where the design's does; `off`: `want` and `got`, px, in the design's own
 *  alignment from the line furthest back; `breaks`: it wraps at other words, as its spaces leave another room (of `same`: it may); `above`: the page's spaces before a line fill a row of their own, `below`: those after it; `unknown`: the width of the design's spaces is not known (a tab), or (`moot`) the page is
 *  right by one way Figma may draw them and wrong by another; of `breaks`, `wide`: Figma does not end a row where the page does, at a wide space. */
export type LinesJudged = { kind: "same"; breaks?: true } | { kind: "breaks"; wide?: true } | { kind: "above" } | { kind: "below" } | { kind: "off"; want: number[]; got: number[] } | { kind: "unknown"; why: string; moot?: true };

/** One way Figma may draw what was not measured in it. `wide`: its wide spaces are so many times as wide as the page's font has them;
 *  `other`: a row ends the other way its `soft` spaces allow; `none`: no space at the end of a line moves it. */
interface Way { wide?: number; other?: true; none?: true }
/** a wide space: not a plain one, a no-break one or a tab */
const WIDE = /[\u1680\u2000-\u200a\u202f\u205f\u3000]/;
/** Are the wide spaces of `text` other than those measured in Figma: an em space, a thin space and U+3000 in Arial? */
export const wideUnknown = (text: string, families: ReadonlyArray<string | undefined>): boolean => WIDE.test(text) && (/[\u1680\u2000-\u2002\u2004-\u2008\u200a\u202f\u205f]/.test(text) || families.some((f) => f !== "Arial"));
const ARABIC = /[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/;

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
/** The design's `body` against the page's `shown`, line by line; null when the page's lines were not read, or are other lines. Where only
 *  something that was not measured in Figma decides, `unknown`. */
export function judgeLines(spec: VerifySpec, ends: Ends, lines: TextLines, tolerance: number): LinesJudged | null {
  const by = (way: Way): LinesJudged | null => judgeAs(spec, ends, lines, tolerance, way), first = by({}), right = first?.kind === "same";
  if (first === null || first.kind === "unknown") return first;
  // (a page without the spaces is wrong however wide Figma draws them; one that makes half to twice their room may be right)
  const doubts: Array<[boolean, Way[], string]> = [
    [spec.wideUnknown === true, right ? [{ wide: 0 }] : Array.from({ length: 31 }, (_x, i) => ({ wide: 0.5 + i / 20 })), "how wide Figma draws the wide spaces of this text, or how it breaks a line at them, was not measured (only an em space, a thin space and U+3000 in Arial were)"],
    [lines.soft?.some((s) => s.or) === true, [{ other: true }], "a row has no room, or just enough, for the no-break or wide spaces after it, and whether Figma starts the next row with them was not measured"],
    [ARABIC.test(ends.body), [{ none: true }], "whether spaces at the ends of a line move Arabic text in Figma was not measured"],
  ];
  const why = doubts.find(([has, ways]) => has && ways.some((w) => (by(w)?.kind === "same") !== right))?.[2];
  return why === undefined ? first : { kind: "unknown", moot: true, why: `${why}, and only that decides whether the build is right` };
}
function judgeAs(spec: VerifySpec, { body, before, after }: Ends, lines: TextLines, tolerance: number, way: Way): LinesJudged | null {
  const page = splitEnds(lines.shown), D = body.split("\n"), H = page.body.split("\n"), at = lines.at?.slice(page.before, page.before + H.length);
  if (!at || !lines.lead || !lines.tail || D.length !== H.length || D.some((l, i) => (l.trim() === "") !== (at[i] === null || at[i] === undefined))) return null;
  const align = spec.align ?? "left";
  // px of the design's white space: a space for each plain one, in the font of the letter beside it (`worth`: how many of those
  // they are, when they are in another size); others as the page's font has them (`own`); else as wide as the page's when that is the same
  const wide = (want: string, have: string, shown: number, space: number | undefined, worth: number | null | undefined, own: number | undefined): number | null => {
    const w = want === "" || way.none ? 0 : space && worth !== null && /^ *$/.test(plain(want)) ? (worth ?? want.length) * space : own !== undefined && !spec.lineSpaces ? own : plain(want) === plain(have) ? shown : null;
    return w !== null && spec.wideUnknown && way.wide !== undefined && WIDE.test(want) ? w * way.wide : w;
  };
  const nth = lettered(body), own = (i: number): [number, number] | undefined => lines.design?.[nth.indexOf(i)];
  const leads = D.map((l, i) => wide(leadOf(l), leadOf(H[i] ?? ""), lines.lead?.[page.before + i] ?? 0, lines.spaces?.[page.before + i] ?? lines.space, spec.lineSpaces?.[before + i]?.[0], own(i)?.[0]));
  // Figma moves a centred or right-aligned line by the spaces it ends with. Not by plain ones at the end of the whole text: these
  // hang there (as those after any line do where it is about the room for its words: `hang`)
  const atEnd = (i: number): boolean => after === 0 && i === D.length - 1;
  const tails = (hang: boolean): Array<number | null> => D.map((l, i) => {
    const t = tailOf(l), bare = t.replace(/ +$/, ""), kept = hang || atEnd(i) ? bare : t;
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
    // (nor does the next one fit without the wide spaces after it)
    if ((full > room + 1 && at[2] > 1) || (at[1] !== null && from + at[1] + (at[3] ?? 0) * (spec.wideUnknown ? way.wide ?? 1 : 1) + (after ?? 0) < room - 1)) return { kind: "breaks" };
    breaks ||= after === null || (full > room + 0.1 && (at[2] > 1 || / /.test(leadOf(D[i] ?? "")))) || (at[1] !== null && from + at[1] < room - 0.1);
  }
  // (the spaces the design has where a row of the page wraps: those that stay in it, and those the next one starts with)
  const softs = lines.soft ?? [], room = (s: { lead: number; tail: number; or?: [number, number] } | undefined): [number, number] => {
    const [l, t] = s === undefined || way.none ? [0, 0] : way.other && s.or ? s.or : [s.lead, s.tail], k = spec.wideUnknown ? way.wide ?? 1 : 1;
    return [l * k, t * k];
  };
  const softOf = (i: number, last: boolean): [number, number] => room(softs.find((x) => x.at === undefined && x.last === (last || undefined) && x.line === page.before + i));
  if (softs.some((s) => s.elsewhere && !(way.other && s.or))) return { kind: "breaks", wide: true };
  // (a row the design starts with spaces has less room: where the letters do not move, it may wrap at another word)
  if (!usesLead && num(spec.lineRoom)) for (const s of softs) { const w = s.last ? lines.lastWidth?.[s.line] : undefined; breaks ||= s.carried === true && num(w) && room(s)[0] + w > spec.lineRoom; }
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
    const wants = D.flatMap((_l, i) => (text[i] ? [placed(lines.reach?.[page.before + i]?.[0], lines.leadAbove?.includes(page.before + i) ? 0 : (alike ? 0 : leads[i] ?? 0) + indent(i), num(last?.[i]) ? softOf(i, false)[1] : t[i] ?? 0)] : []));
    const ends = D.flatMap((_l, i) => (num(last?.[i]) ? [{ want: placed(lines.lastWidth?.[page.before + i], softOf(i, true)[0], t[i] ?? 0), got: last[i] }] : []));
    const middle = [...(lines.wraps === undefined ? [] : [{ want: 0, got: lines.wraps }]), ...softs.flatMap((s) => (s.at === undefined ? [] : [{ want: shift(...room(s)), got: s.at }]))];
    const rows = [...wants.map((want, i) => ({ want, got: got[i] ?? 0 })), ...ends, ...middle], base = Math.min(...rows.map((x) => x.want), ...(edge && !ends.length ? [0] : []));
    if (rows.every((x) => Math.abs(x.want - base - (x.got ?? 0)) <= tolerance)) return hang ? { kind: "unknown", why: "a line has no room for all the spaces after it, and whether Figma moves it by those that fit is not known" } : { kind: "same", ...(breaks ? { breaks: true as const } : {}) };
    off ??= { kind: "off", want: rows.map((x) => r2(x.want - base)), got: rows.map((x) => x.got ?? 0) };
  }
  // (a tab is one space wide where Figma was measured, but that is not known of every font and place)
  if (off && lines.design && D.some((l) => /\t/.test((usesLead ? leadOf(l) : "") + (usesTail ? tailOf(l) : ""))))
    return !edge && got.every((x) => Math.abs(x) <= tolerance) ? { kind: "off", want: [], got } : { kind: "unknown", why: "its lines start or end with a tab, whose width in Figma is not known" };
  return off;
}

/** Figma's ink holds most wide spaces that no letter follows on their row, and those before its first letter (an em space, a thin space; not
 *  U+3000), as a point where each starts, so it can be wider than the letters: `spec` with their place and width instead. Of spaces that
 *  were not measured, the ink's width tells whether it does. "unread": the page's lines, or that width, do not say. */
export function lettersOf(spec: VerifySpec, designText: string, lines: TextLines | undefined, box: { w?: unknown } | null): VerifySpec | "unread" {
  if ((spec.positionFrom !== "renderBox" && spec.widthFrom !== "renderBox") || !/[\u1680\u2000-\u200a\u202f\u205f]/.test(designText)) return spec;
  if (!lines?.wide) return lines?.wideUnread || (!lines && (spec.lineRoom !== undefined || WIDE_END.test(designText))) ? "unread" : spec;
  const [l, r] = lines.wide, w = box?.w;
  if (l === 0 && r === 0) return spec;
  if (spec.wideUnknown) {
    if (spec.widthFrom !== "renderBox" || !num(spec.width) || !num(w)) return "unread";
    if (Math.abs(spec.width - w) <= 1) return spec;
    if (Math.abs(spec.width - w - l - r) > 1) return "unread";
  }
  return { ...spec, ...(spec.positionFrom === "renderBox" && num(spec.x) ? { x: r2(spec.x + l) } : {}), ...(spec.widthFrom === "renderBox" && num(spec.width) ? { width: r2(spec.width - l - r) } : {}) };
}
/** a wide space other than U+3000 at the end of a line, or in one without letters */
const WIDE_END = /(^|\n)[^\S\n]*[\u1680\u2000-\u200a\u202f\u205f]|[\u1680\u2000-\u200a\u202f\u205f][^\S\n]*(\n|$)/;

/** A text compared by its box, which holds the white space at the ends of its lines: does the page hold as much, in a padding or a
 *  margin, with the letters where the spaces put them? `el`: the text's element, and how wide its letters are. */
export function boxHolds(spec: VerifySpec, designText: string, lines: TextLines, el: { x: unknown; w: unknown; letters?: unknown }, tolerance: number, field: "x" | "width"): boolean {
  const D = splitEnds(designText), body = D.body.split("\n"), align = spec.align ?? "left";
  // (a left-aligned text that is read from the right has the no-break spaces after its lines at its box's left)
  if (field === "x" && spec.positionFrom === "box" && lines.rtl && align === "left" && num(spec.x) && num(lines.held?.[0]) && Math.abs(lines.held[0] - spec.x) <= tolerance && plain(tailOf(D.body)) === plain(tailOf(splitEnds(lines.shown).body)) && /[^\S \n] *(\n|$)/.test(D.body)) return lines.at === undefined || judgeLines(spec, D, lines, tolerance)?.kind === "same";
  if (spec.positionFrom !== "box" || spec.widthFrom || !num(spec.x) || !num(spec.width) || !num(lines.x) || !/(^|\n)[^\S\n]+\S|\S[^\S\n]+(\n|$)/.test(D.body)) return false;
  const { x, width } = spec, judged: LinesJudged | null = lines.at ? judgeLines(spec, D, lines, tolerance) : body.length > 1 ? null : { kind: "same" };
  if ((judged?.kind !== "same" && !(judged?.kind === "unknown" && judged.moot)) || ![lines.held ?? [], [el.x, el.w]].some(([l, w]) => num(l) && num(w) && Math.abs(l - x) <= tolerance && Math.abs(w - width) <= 1)) return false;
  // (the letters of the line furthest out start as far in as its spaces are wide)
  const { space, design } = lines, leads = body.filter((l) => l.trim() !== "").map((l) => leadOf(l));
  if ((!design && !leads.every((l) => /^ *$/.test(plain(l)))) || spec.lineSpaces || lines.spaces || !num(space)) return false;
  if (align !== "left" && !lines.last && !lines.wraps && !spec.lineIndents) {
    // (…and those of the widest line where the design's box has it: all lines can be off alike)
    const tail = (l: string, i: number): number => design?.[i]?.[1] ?? (i === lettered(D.body).length - 1 && !D.after ? tailOf(l).replace(/ +$/, "") : tailOf(l)).length * space, page = splitEnds(lines.shown), nth = lettered(page.body);
    const at = body.filter((l) => l.trim() !== "").map((l, i, all) => {
      const w = all.length === 1 ? el.letters : lines.reach?.[page.before + (nth[i] ?? 0)]?.[0], lead = design?.[i]?.[0] ?? leadOf(l).length * space, [a, b] = lines.rtl ? [tail(l, i), lead] : [lead, tail(l, i)];
      return num(w) ? x + (align === "right" ? width - b - w : (width + a - b - w) / 2) : null;
    });
    return !at.every(num) || Math.abs(lines.x - Math.min(...at)) <= tolerance;
  }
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

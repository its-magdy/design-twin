// A text a put-back finds changed since the write (#285, kept.ts): what it goes back to, part by part. The words, the
// font, the decoration, the link, the colour and the list settings are each the designer's (they read other than the
// write left them) or the write's own, and only the write's own go back. The three readings are of one text at three times
// — `was` before the write, `after` it, and `now` — each its characters and its runs (getStyledTextSegments; an
// empty text's own fields as one run of no length).
//
// Words the designer edited move the characters after them, so runs are carried over the edit: what is before and after
// the words they replaced keeps its formatting (`carry`), and characters they typed count with the character before them,
// as Figma formats them. When the write replaced the words and the designer edited those, the old runs have no place in
// what is there now: a formatting that was one for the whole text goes back, a mixed one stays as it is.
import { canonical, fontUnder, meaning, quoted } from "./kept";

/** One run: its place and its fields, by the names getStyledTextSegments gives them. */
export type Run = { start: number; end: number } & Record<string, unknown>;
export interface TextNow { chars: string; runs: readonly Run[] }

interface Group { key: string; label: string; fields: readonly string[] }
const FONT = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "paragraphSpacing", "paragraphIndent", "listSpacing", "textStyleId", "textStyleOverrides", "boundVariables"] as const;
const DECORATION = ["textDecoration", "textDecorationStyle", "textDecorationOffset", "textDecorationThickness", "textDecorationColor", "textDecorationSkipInk"] as const;
const FILL: Group = { key: "fills", label: "colour", fields: ["fills", "fillStyleId"] };
const LIST: Group = { key: "list", label: "list settings", fields: ["listOptions", "indentation"] };
const WRAP: Group = { key: "wrap", label: "text wrapping", fields: ["textWrapStyle"] };
/** A text's lists, nesting and wrapping, as one. */
const LISTS: Group = { key: "lists", label: "", fields: [...LIST.fields, ...WRAP.fields] };
/** A text style sets the font, the decoration and the link together, so with one they are one part. */
const STYLED: readonly Group[] = [{ key: "font", label: "font", fields: [...FONT, ...DECORATION, "hyperlink"] }, FILL, LIST, WRAP];
const PLAIN: readonly Group[] = [{ key: "font", label: "font", fields: FONT }, { key: "decoration", label: "decoration", fields: DECORATION }, { key: "link", label: "link", fields: ["hyperlink"] }, FILL, LIST, WRAP];
/** The range field a bound text variable decides (a font's family and style each have their own). */
const DECIDES: Readonly<Record<string, string>> = { fontSize: "fontSize", letterSpacing: "letterSpacing", lineHeight: "lineHeight", paragraphSpacing: "paragraphSpacing", paragraphIndent: "paragraphIndent" };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** What a run's fields of `g` mean, to compare two: a style by its id (and its overrides), a bound field by its variable. */
function view(g: Group, r: Run): string {
  const out: Record<string, unknown> = {};
  const styled = g.key === "font" && typeof r.textStyleId === "string" && r.textStyleId !== "" && !(Array.isArray(r.textStyleOverrides) && r.textStyleOverrides.length);
  const bound = (k: string): boolean => isObj(r.boundVariables) && !!r.boundVariables[k];
  const hidden = new Set<string>();
  if (isObj(r.boundVariables)) for (const k of Object.keys(r.boundVariables)) { const f = DECIDES[k]; if (f !== undefined && r.boundVariables[k]) hidden.add(f); }
  for (const f of g.fields) {
    const v = r[f];
    if (v === undefined || v === null || hidden.has(f)) continue;
    if (styled && f !== "textStyleId") continue;
    if (f === "fills" && typeof r.fillStyleId === "string" && r.fillStyleId !== "") continue;
    if (f === "textStyleOverrides" && Array.isArray(v) && !v.length) continue;
    if (f === "boundVariables" && isObj(v) && !Object.keys(v).length) continue;
    if ((f === "textStyleId" || f === "fillStyleId") && v === "") continue;
    out[f] = f === "boundVariables" ? v : f === "fontName" ? fontUnder(v, bound("fontFamily"), bound("fontStyle") || bound("fontWeight")) : meaning(v);
  }
  return canonical(out);
}

/** What a text's runs mean under its font fields or its colour, run by run, as one comparable value: with their places and
 *  words only when there are several (one run is the whole text, however long). */
export function runsMean(t: TextNow, what: "font" | "fills" | "lists"): string {
  const g = what === "fills" ? FILL : what === "lists" ? LISTS : STYLED[0] as Group;
  const out: Array<[number, string]> = [];
  for (const r of t.runs) { const v = view(g, r), last = out[out.length - 1]; if (last && last[1] === v) last[0] = r.end; else out.push([r.end, v]); }
  return out.length > 1 ? canonical([t.chars, out]) : canonical(out.map((x) => x[1]));
}

/** `runs` of the text `from`, carried over an edit to `to`. */
function carry(runs: readonly Run[], from: string, to: string): Run[] {
  if (from === to) return runs.slice();
  if (!to.length) return [];
  if (!from.length) return whole(runs[0], to.length); // an empty text's one formatting
  const most = Math.min(from.length, to.length);
  let head = 0;
  while (head < most && from.charCodeAt(head) === to.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < most - head && from.charCodeAt(from.length - 1 - tail) === to.charCodeAt(to.length - 1 - tail)) tail++;
  const cut = from.length - tail; // [head, cut) was replaced by [head, end)
  const end = to.length - tail;
  const at = (b: number): number => {
    if (b === 0) return 0;
    if (b < head || (b === head && cut > head)) return b;
    return b <= cut ? end : b + (to.length - from.length);
  };
  return runs.map((r): Run => ({ ...r, start: at(r.start), end: at(r.end) })).filter((r) => r.end > r.start);
}
const whole = (r: Run | undefined, len: number): Run[] => (r && len ? [{ ...r, start: 0, end: len }] : []);
const uniform = (g: Group, runs: readonly Run[]): boolean => runs.every((r) => { const first = runs[0]; return !!first && view(g, r) === view(g, first); });
const covering = (runs: readonly Run[], i: number): Run | undefined => runs.filter((r) => r.start <= i && i < r.end)[0];
const cuts = (lists: ReadonlyArray<readonly Run[]>, len: number): number[] => {
  const at = new Set<number>([0, len]);
  for (const l of lists) for (const r of l) { at.add(r.start); at.add(r.end); }
  return [...at].filter((x) => x >= 0 && x <= len).sort((a, b) => a - b);
};
/** Whether two run lists of one text read the same under `g`. */
function equal(g: Group, a: readonly Run[], b: readonly Run[], len: number): boolean {
  const at = cuts([a, b], len);
  return at.every((s, i) => {
    if (i === at.length - 1) return true;
    const x = covering(a, s), y = covering(b, s);
    return x === undefined || y === undefined || view(g, x) === view(g, y);
  });
}

/** `base` with the font (or the colour) `from` has: what a write left of a text, once an await of its own set that part and
 *  nothing else of it can be told from the designer's. */
export function withPart(base: TextNow, from: TextNow, what: "font" | "fills"): TextNow {
  const g = what === "fills" ? FILL : STYLED[0] as Group;
  const theirs = carry(from.runs, from.chars, base.chars);
  const at = cuts([base.runs, theirs], base.chars.length);
  if (at.length < 2) return base;
  const runs: Run[] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const start = at[i] as number, end = at[i + 1] as number;
    const r: Run = { ...(covering(base.runs, start) || {}), start, end };
    const src = covering(theirs, start);
    if (src) for (const f of g.fields) if (f in src) r[f] = src[f];
    runs.push(r);
  }
  return { chars: base.chars, runs };
}

export interface Merged {
  /** what the text goes back to; `whole`: nothing of it is the designer's, so it goes back exactly as it was */
  chars: string;
  runs: readonly Run[];
  whole: boolean;
  /** the parts kept, by key: "characters", and a group's ("font", "decoration", "link", "fills", "list", "wrap") */
  kept: ReadonlySet<string>;
  /** the parts that read what the write replaced, not what it left: the designer's too, to an older change of them */
  back: ReadonlySet<string>;
  /** the kept parts in words, the ones `silent` left out */
  said: string[];
}

/** `silent`: the parts a newer change of the same put-back kept already ("?" before one it had no need to name). `left`: the text as that change's put-back left
 *  it, when one ran (the write's own, though it may read other than `after`). */
export function mergeText(was: TextNow, after: TextNow, now: TextNow, silent: ReadonlySet<string>, left?: TextNow): Merged {
  const groups = [was, after, now].some((t) => t.runs.some((r) => typeof r.textStyleId === "string" && r.textStyleId !== "")) ? STYLED : PLAIN;
  const kept = new Set<string>();
  const said: string[] = [];
  const base = left && left.chars === now.chars ? left : after;
  const back = new Set<string>();
  // Kept by a newer change without a word, as the designer had put back what that one replaced: news here (kept.ts).
  const news = (k: string): boolean => silent.has("?" + k);
  let chars = silent.has("characters") || now.chars !== base.chars;
  if (now.chars === was.chars && !silent.has("characters")) { if (chars) back.add("characters"); chars = false; }
  const len = now.chars.length;
  // The designer's formatting: what reads other than the write left it, its runs carried over their words.
  const mine = carry(base.runs, base.chars, now.chars);
  for (const g of groups) {
    if (silent.has(g.key)) { kept.add(g.key); if (news(g.key) && !(now.chars === was.chars && equal(g, was.runs, now.runs, len))) said.push(g.label); continue; }
    if (equal(g, mine, now.runs, len)) continue;
    if (now.chars === was.chars && equal(g, was.runs, now.runs, len)) { back.add(g.key); continue; } // put back by hand already
    kept.add(g.key);
  }
  // Formatting they gave a part of the words the write put there has no place in the old words: those stay with it.
  const wrote = was.chars !== after.chars;
  if (!chars && now.chars !== was.chars) for (const g of groups) if (kept.has(g.key) && !uniform(g, now.runs)) chars = true;
  if (chars) { kept.add("characters"); if (!silent.has("characters") || (news("characters") && now.chars !== was.chars)) said.unshift("text " + quoted(now.chars)); }
  for (const g of groups) if (kept.has(g.key) && !silent.has(g.key)) said.push(g.label);
  if (!kept.size) return { chars: was.chars, runs: was.runs, whole: true, kept, back, said };
  const to = chars ? now.chars : was.chars;
  const from = groups.map((g): readonly Run[] => {
    if (kept.has(g.key)) return to === now.chars ? now.runs : whole(now.runs[0], to.length);
    if (to === was.chars) return was.runs;
    if (!wrote) return carry(was.runs, was.chars, to);
    if (uniform(g, was.runs) && was.runs.length) return whole(was.runs[0], to.length);
    // Several formattings, and the words they were on are gone twice over: the write's stays, and is said to.
    if (!equal(g, now.runs, whole(was.runs[0], len), len) || !uniform(g, was.runs)) said.push(g.label + " as this write set it (the old one has no place in these words)");
    return now.runs;
  });
  const at = cuts(from, to.length);
  const runs: Run[] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const start = at[i] as number, end = at[i + 1] as number;
    const r: Run = { start, end };
    groups.forEach((g, k) => { const src = covering(from[k] || [], start) || covering(now.runs, start); for (const f of g.fields) if (src && f in src) r[f] = src[f]; });
    const last = runs[runs.length - 1];
    if (last && groups.every((g) => view(g, last) === view(g, r))) last.end = end; else runs.push(r);
  }
  return { chars: to, runs, whole: false, kept, back, said };
}

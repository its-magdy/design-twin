// A text a put-back finds changed since the write (#285, kept.ts): what it goes back to, part by part. The words, each
// field of the font (the whole font, in a text style), the decoration, the link, the colour and the list settings are each
// the designer's (they read other than the write left them) or the write's own, and only the write's own go back. The three readings are of one text at three times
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

/** A part of a text's formatting: `keys`, by which it is kept (a part made of several has the key of each), and the run
 *  fields it is, with the bindings that decide them (`binds`; absent: every one, when `boundVariables` is a field of it). */
interface Group { keys: readonly string[]; label: string; fields: readonly string[]; binds?: readonly string[] }
/** The font of a text in no text style: each field Figma sets on its own is a part of its own. */
const FONT: readonly Group[] = [
  // (A style's id and overrides are read as none here; they go with the font, so a text put back has them.)
  { keys: ["font"], label: "font", fields: ["fontName", "textStyleId", "textStyleOverrides"], binds: ["fontFamily", "fontStyle", "fontWeight"] },
  { keys: ["size"], label: "font size", fields: ["fontSize"], binds: ["fontSize"] },
  { keys: ["line"], label: "line height", fields: ["lineHeight"], binds: ["lineHeight"] },
  { keys: ["spacing"], label: "letter spacing", fields: ["letterSpacing"], binds: ["letterSpacing"] },
  { keys: ["case"], label: "letter case", fields: ["textCase"], binds: [] },
  { keys: ["paragraph"], label: "paragraph spacing", fields: ["paragraphSpacing"], binds: ["paragraphSpacing"] },
  { keys: ["indent"], label: "paragraph indent", fields: ["paragraphIndent"], binds: ["paragraphIndent"] },
  { keys: ["between"], label: "list spacing", fields: ["listSpacing"], binds: [] },
];
const DECORATION = ["textDecoration", "textDecorationStyle", "textDecorationOffset", "textDecorationThickness", "textDecorationColor", "textDecorationSkipInk"] as const;
const FILL: Group = { keys: ["fills"], label: "colour", fields: ["fills", "fillStyleId"] };
const LIST: Group = { keys: ["list"], label: "list settings", fields: ["listOptions", "indentation"] };
const WRAP: Group = { keys: ["wrap"], label: "text wrapping", fields: ["textWrapStyle"] };
/** A text's lists, nesting and wrapping, as one. */
const LISTS: Group = { keys: ["lists"], label: "", fields: [...LIST.fields, ...WRAP.fields] };
/** A text style sets the font, the decoration and the link together, so with one they are one part. */
const STYLE: Group = { keys: FONT.flatMap((g) => g.keys), label: "font", fields: [...FONT.flatMap((g) => g.fields), "boundVariables", ...DECORATION, "hyperlink"] };
const STYLED: readonly Group[] = [STYLE, FILL, LIST, WRAP];
const PLAIN: readonly Group[] = [...FONT, { keys: ["decoration"], label: "decoration", fields: DECORATION }, { keys: ["link"], label: "link", fields: ["hyperlink"] }, FILL, LIST, WRAP];
/** Every key a part can be kept by, and the words'. */
export const TEXT_KEYS: readonly string[] = ["characters", ...PLAIN.flatMap((g) => g.keys)];
/** The parts the texts `ts` are compared and put back by, together. */
const groupsOf = (ts: readonly TextNow[]): readonly Group[] => (ts.some((t) => t.runs.some((r) => typeof r.textStyleId === "string" && r.textStyleId !== "")) ? STYLED : PLAIN);
/** Whether some key of `g` is in `keys`: a text given a style, or taken out of one, between two changes is one part in the
 *  one and several in the other, and none of it is lost for that. */
const held = (g: Group, keys: ReadonlySet<string>): boolean => g.keys.some((k) => keys.has(k));
/** Give `to` the fields of `g` that `from` has. */
function give(to: Run, from: Run, g: Group): void {
  for (const f of g.fields) if (f in from) to[f] = from[f];
  if (!g.binds || !isObj(from.boundVariables)) return;
  const bound: Record<string, unknown> = isObj(to.boundVariables) ? { ...to.boundVariables } : {};
  for (const b of g.binds) if (from.boundVariables[b]) bound[b] = from.boundVariables[b]; else delete bound[b];
  to.boundVariables = bound;
}
/** The range field a bound text variable decides (a font's family and style each have their own). */
const DECIDES: Readonly<Record<string, string>> = { fontSize: "fontSize", letterSpacing: "letterSpacing", lineHeight: "lineHeight", paragraphSpacing: "paragraphSpacing", paragraphIndent: "paragraphIndent" };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** What a run's fields of `g` mean, to compare two: a style by its id (and its overrides), a bound field by its variable. */
function view(g: Group, r: Run): string {
  const out: Record<string, unknown> = {};
  const styled = g === STYLE && typeof r.textStyleId === "string" && r.textStyleId !== "" && !(Array.isArray(r.textStyleOverrides) && r.textStyleOverrides.length);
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
  if (g.binds && isObj(r.boundVariables)) for (const b of g.binds) if (r.boundVariables[b]) out["bound " + b] = r.boundVariables[b];
  return canonical(out);
}

/** What a text's runs mean under its font fields or its colour, run by run, as one comparable value: with their places and
 *  words only when there are several (one run is the whole text, however long). */
export const runsMean = (t: TextNow, what: "font" | "fills" | "lists"): string => groupMeans(t, what === "fills" ? FILL : what === "lists" ? LISTS : STYLE);
/** The same of the one part kept by `key` (TEXT_KEYS, but the words). */
export const partMeans = (t: TextNow, key: string): string => PLAIN.filter((g) => g.keys.indexOf(key) >= 0).map((g) => groupMeans(t, g)).join();
function groupMeans(t: TextNow, g: Group): string {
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
/** Whether two run lists of one text read the same under `g` (an empty text's: its one run of no length). */
function equal(g: Group, a: readonly Run[], b: readonly Run[], len: number): boolean {
  if (!len) { const x = a[0], y = b[0]; return x === undefined || y === undefined || view(g, x) === view(g, y); }
  const at = cuts([a, b], len);
  return at.every((s, i) => {
    if (i === at.length - 1) return true;
    const x = covering(a, s), y = covering(b, s);
    return x === undefined || y === undefined || view(g, x) === view(g, y);
  });
}

/** `base` with the font (or the colour) `from` has: what a write left of a text, once an await of its own set that part and
 *  nothing else of it can be told from the designer's. */
export const withPart = (base: TextNow, from: TextNow, what: "font" | "fills"): TextNow => withGroup(base, from, what === "fills" ? FILL : STYLE);
/** What a write left, `after` what it read before its last steps, of which the parts `theirs` are the designer's: those as
 *  they were then, and the rest as `now` has them. Their words (`characters`) stay out of it too. */
export function withoutTheirs(after: TextNow, now: TextNow, theirs: ReadonlySet<string>): TextNow {
  const words = theirs.has("characters");
  let out = words ? after : now;
  for (const g of groupsOf([after, now])) if (held(g, theirs) !== words) out = withGroup(out, words ? now : after, g);
  return out;
}
function withGroup(base: TextNow, from: TextNow, g: Group): TextNow {
  if (!base.chars.length) {
    const r: Run = { ...(base.runs[0] || {}), start: 0, end: 0 }, src = from.runs[0];
    if (src) give(r, src, g);
    return { chars: "", runs: [r] };
  }
  const theirs = carry(from.runs, from.chars, base.chars);
  const at = cuts([base.runs, theirs], base.chars.length);
  if (at.length < 2) return base;
  const runs: Run[] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const start = at[i] as number, end = at[i + 1] as number;
    const r: Run = { ...(covering(base.runs, start) || {}), start, end };
    const src = covering(theirs, start);
    if (src) give(r, src, g);
    runs.push(r);
  }
  return { chars: base.chars, runs };
}

export interface Merged {
  /** what the text goes back to; `whole`: nothing of it is the designer's, so it goes back exactly as it was */
  chars: string;
  runs: readonly Run[];
  whole: boolean;
  /** the parts kept, by key (TEXT_KEYS) */
  kept: ReadonlySet<string>;
  /** whether the run field `f`, or the binding of that name, is in a kept part */
  keeps(f: string): boolean;
  /** the parts that read what the write replaced, not what it left: the designer's too, to an older change of them */
  back: ReadonlySet<string>;
  /** the kept parts in words, the ones `silent` left out */
  said: string[];
}

/** `silent`: the parts a newer change of the same put-back kept already ("?" before one it had no need to name). `left`: the text as that change's put-back left
 *  it, when one ran (the write's own, though it may read other than `after`). */
export function mergeText(was: TextNow, after: TextNow, now: TextNow, silent: ReadonlySet<string>, left?: TextNow): Merged {
  const groups = groupsOf([was, after, now]);
  const kept = new Set<string>();
  const keep = (g: Group): void => { for (const k of g.keys) kept.add(k); };
  const keeps = (f: string): boolean => groups.some((g) => held(g, kept) && (g.fields.indexOf(f) >= 0 || (g.binds ? g.binds.indexOf(f) >= 0 : g === STYLE)));
  const said: string[] = [];
  const base = left && left.chars === now.chars ? left : after;
  const back = new Set<string>();
  // Kept by a newer change without a word, as the designer had put back what that one replaced: news here (kept.ts).
  const news = (keys: readonly string[]): boolean => keys.every((k) => !silent.has(k) || silent.has("?" + k));
  let chars = silent.has("characters") || now.chars !== base.chars;
  if (now.chars === was.chars && !silent.has("characters")) { if (chars) back.add("characters"); chars = false; }
  const len = now.chars.length;
  // The designer's formatting: what reads other than the write left it, its runs carried over their words.
  const mine = carry(base.runs, base.chars, now.chars);
  for (const g of groups) {
    if (held(g, silent)) { keep(g); if (news(g.keys) && !(now.chars === was.chars && equal(g, was.runs, now.runs, len))) said.push(g.label); continue; }
    if (equal(g, mine, now.runs, len)) continue;
    if (now.chars === was.chars && equal(g, was.runs, now.runs, len)) { for (const k of g.keys) back.add(k); continue; } // put back by hand already
    keep(g);
  }
  // Formatting they gave a part of the words the write put there has no place in the old words: those stay with it.
  const wrote = was.chars !== after.chars;
  if (!chars && now.chars !== was.chars) for (const g of groups) if (held(g, kept) && !uniform(g, now.runs)) chars = true;
  if (chars) { kept.add("characters"); if (!silent.has("characters") || (news(["characters"]) && now.chars !== was.chars)) said.unshift("text " + quoted(now.chars)); }
  for (const g of groups) if (held(g, kept) && !held(g, silent)) said.push(g.label);
  if (!kept.size) return { chars: was.chars, runs: was.runs, whole: true, kept, keeps, back, said };
  const to = chars ? now.chars : was.chars;
  const from = groups.map((g): readonly Run[] => {
    if (held(g, kept)) return to === now.chars ? now.runs : whole(now.runs[0], to.length);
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
    groups.forEach((g, k) => { const src = covering(from[k] || [], start) || covering(now.runs, start); if (src) give(r, src, g); });
    const last = runs[runs.length - 1];
    if (last && groups.every((g) => view(g, last) === view(g, r))) last.end = end; else runs.push(r);
  }
  return { chars: to, runs, whole: false, kept, keeps, back, said };
}

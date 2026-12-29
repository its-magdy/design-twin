// probe-lines.ts — verify-probe: where each line of a text starts, and the white space the page shows at its ends. A TEXT's
// `text` is its words: it has no spaces and no empty lines at the ends, and a tab in it is spaces. Its textBox is the box
// of all its lines, so one line out of place inside it does not show there. measureTextLines reads both, for the texts of a
// design (never for a captured page's), into the optional styles key `textLines`; text-lines.ts judges them. And the CSS word-spacing
// that widens the gaps between its words, which a line shorter than the widest does not show in the box either (`wordSpacing`),
// the gaps that something else makes (`gaps`), the parts of it in another style (`styled`), and those nobody can see (`unseen`).
//
// measureTextLines runs in the page: SELF-CONTAINED but for window.__dt (page-runtime.ts), as probe-page.ts explains.
import type { PageCanvasContext, PageDocument, PageElement, PageNode, PageRect, PageStyle, PageWindow } from "./page-dom.ts";
import type { RaisedPart, StyledPart, StyledRow, TextAlign, TextLines, UnseenText, VerifySpec, WordGap } from "./types.ts";

declare const document: PageDocument;
declare const window: PageWindow;
declare const scrollX: number;
declare const scrollY: number;
declare function getComputedStyle(el: PageElement, pseudo?: string | null): PageStyle;

export interface LinesItem { path: string; words: string; /** absent: where its lines start is not read */ align?: TextAlign; /** the words are a field's placeholder */ hint?: true;
  /** the design leaves the height of a line of it to the font */ auto?: true;
  /** how wide the design's box is that it wraps in */
  room?: number;
  /** its wide spaces were not measured in Figma (types.ts VerifySpec.wideUnknown) */ odd?: true;
  /** the design has it in several styles: its parts are said also when the page has one style for all */ runs?: true;
  /** …with several line heights or sizes: what makes each of its rows as high as it is, is read too */ heights?: true;
  /** the design cuts it off itself, so words cut off on the page are no difference */ cut?: true;
  /** a layer around it cuts it off: those that do not show there either are none (types.ts VerifySpec.clipped) */ clipped?: NonNullable<VerifySpec["clipped"]>;
  /** px each line of `words` is indented by its paragraph's own setting */ indents?: readonly number[] }
/** `wordSpacing`, px: of the gaps between its words that show it, the largest; absent when there is none */
export interface LinesRead { lines: TextLines | null; wordSpacing?: number;
  /** a text in blocks: its words with a line break where one block is drawn below another. Also one whose words something else than
   *  white space keeps apart (a padding, a margin, a `gap`), about as far as the design's spaces: with those */
  text?: string;
  gaps?: WordGap[]; styled?: StyledPart[]; rows?: StyledRow[]; raised?: RaisedPart[]; unseen?: UnseenText }

/** In the page: each text's lines, or null when they are not read (a form control's, a turned text's, one whose words are not
 *  the design's), or have nothing to say: one line without white space at its ends, whose place textBox.x is. */
export function measureTextLines(input: { items: LinesItem[]; frame: { x: number; y: number } }): LinesRead[] {
  const dt = window.__dt;
  dt.calm(true);
  dt.maskedText();
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const css = (e: PageElement, k: string): string => getComputedStyle(e).getPropertyValue(k).trim();
  const flat = (t: string): string => t.replace(/[\s\u200b-\u200f\u2060\ufeff\u00ad]+/g, " ").trim().toLowerCase();
  /** a character as it shows, and where it is; `gone`: nothing of the page's (a line break of a <br>, a picture between words) */
  interface Shown { ch: string; n: PageNode | null; at: number; by: PageElement }
  const OBJECT = "\ufffc";
  /** the longest text that is read, in characters (verify-compare.ts LIMITS names it) */
  const LONGEST = 50000;
  /** how much the page enlarges the element evenly; null when it is turned, skewed or stretched, so that no line of it is level */
  const scaleOf = (el: PageElement): number | null => {
    let k = el.currentCSSZoom || 1;
    for (let e: PageElement | null = el; e; e = dt.parent(e)) {
      if (!/^(none)?$/.test(css(e, "rotate"))) return null;
      const s = css(e, "scale");
      if (!/^(none)?$/.test(s)) { const [x = 1, y = x] = s.split(/\s+/).map(parseFloat); if (x !== y || !(x > 0)) return null; k *= x; }
      const t = css(e, "transform");
      if (/^(none)?$/.test(t)) continue;
      const m = /^matrix\(([^)]*)\)$/.exec(t), [a = 0, b = 1, c = 1, d = 0] = (m?.[1] ?? "").split(",").map(parseFloat);
      if (!m || b !== 0 || c !== 0 || a !== d || !(a > 0)) return null;
      k *= a;
    }
    return k;
  };
  /** where a block starts and ends */
  const EDGE = "\ufdd4";
  /** what `el` shows, its inline children too, the white space that collapses not yet left out (a "\f" each); null when part of it is in
   *  a block of its own, or drawn by a form control. `own`: its own words only; `split`: those of its blocks too, each between two EDGEs */
  const read = (el: PageElement, own: boolean, split = false): Shown[] | null => {
    const out: Shown[] = [];
    let blocks = false;
    const walk = (e: PageElement): void => {
      const s = getComputedStyle(e), { breaks, spaces } = dt.whiteSpace(s), shows = /^(visible)?$/.test(s.getPropertyValue("visibility").trim());
      let k = 0; // e.children lists the element nodes of e.childNodes, in the same order
      for (const n of Array.from(e.childNodes)) {
        if (n.nodeType === 3) {
          const v = n.nodeValue || "";
          if (!shows) continue;
          for (let i = 0; i < v.length; i++) {
            const ch = v.charAt(i);
            if (ch === "\r" || ch === "\n") { if (ch === "\n" && v.charAt(i - 1) === "\r") continue; out.push({ ch: breaks ? "\n" : "\f", n, at: i, by: e }); }
            else out.push({ ch: /[ \t\f]/.test(ch) && !spaces ? "\f" : ch === "\f" ? " " : ch, n, at: i, by: e });
          }
          continue;
        }
        if (n.nodeType !== 1) continue;
        const c = e.children[k++];
        if (!c) continue;
        const tag = c.tagName.toLowerCase(), d = css(c, "display");
        if (tag === "br") { if (d !== "none") out.push({ ch: "\n", n: null, at: 0, by: e }); continue; }
        if (d === "none" || /^(script|style|template|noscript)$/.test(tag) || (!split && /^(absolute|fixed)$/.test(css(c, "position")))) continue;
        if (d !== "contents" && Number(css(c, "opacity")) === 0) continue;
        if (/^(svg|img|canvas|video|picture)$/.test(tag) || own) { if (c.getBoundingClientRect().width > 0) out.push({ ch: OBJECT, n: null, at: 0, by: e }); continue; }
        if (split && dt.controlText(c) === null && (!/^(inline|contents)/.test(d) || !/^(none)?$/.test(css(c, "float")))) { out.push({ ch: EDGE, n: null, at: 0, by: c }); walk(c); out.push({ ch: EDGE, n: null, at: 0, by: e }); continue; }
        if (dt.controlText(c) !== null || (!/^(inline|contents)/.test(d) || !/^(none)?$/.test(css(c, "float"))) && flat(c.textContent || "")) { blocks = true; continue; }
        const from = out.length;
        walk(c);
        // (an inline block is laid out by itself: no white space that collapses at its ends)
        if (/^inline-/.test(d)) { while (out.length > from && out[out.length - 1]?.ch === "\f") out.pop(); while (out.length > from && out[from]?.ch === "\f") out.splice(from, 1); }
      }
    };
    walk(el);
    return blocks ? null : out;
  };
  // White space that collapses is one space, none beside a line break or at an end.
  const collapsed = (all: Shown[]): Shown[] => {
    const out: Shown[] = [];
    for (const c of all) {
      const last = out[out.length - 1];
      if (c.ch === "\n") while (out[out.length - 1]?.ch === "\f") out.pop();
      if (c.ch === "\f" && (!last || last.ch === "\n" || last.ch === "\f")) continue;
      out.push(c);
    }
    while (out[out.length - 1]?.ch === "\f") out.pop();
    // (the browser draws no line after the last line break)
    if (out[out.length - 1]?.ch === "\n") out.pop();
    return out.map((c) => (c.ch === "\f" ? { ...c, ch: " " } : c));
  };
  const wordsOf = (list: readonly Shown[]): string => list.map((c) => (c.ch === OBJECT ? "" : c.ch)).join("");
  const range = document.createRange();
  /** the boxes of some characters in a row, those of one text node at once */
  const boxes = (list: readonly Shown[]): PageRect[] => {
    const out: PageRect[] = [];
    for (let i = 0; i < list.length; ) {
      const a = list[i];
      let j = i + 1;
      while (j < list.length && list[j]?.n === a?.n && list[j]?.at === (list[j - 1]?.at ?? 0) + 1) j++;
      if (a?.n) { range.setStart(a.n, a.at); range.setEnd(a.n, a.at + (j - i)); out.push(...Array.from(range.getClientRects()).filter((r) => r.width > 0)); }
      i = j;
    }
    return out;
  };
  // How wide a space is in the font of an element: a line of them, drawn and measured. (The one `font` value is empty with
  // tabular figures, a font feature or no kerning, so a canvas cannot be given it.)
  const FONT = ["font-family", "font-size", "font-style", "font-weight", "font-stretch", "font-size-adjust", "font-kerning", "font-optical-sizing", "font-feature-settings", "font-variation-settings", "font-variant-ligatures", "font-variant-caps",
    "font-variant-numeric", "font-variant-east-asian", "font-variant-alternates", "font-variant-position", "text-rendering", "letter-spacing"];
  const widths = new Map<string, number>();
  const fontOf = (e: PageElement): Array<readonly [string, string]> => { const s = getComputedStyle(e); return FONT.map((k) => [k, s.getPropertyValue(k).trim()] as const).filter(([, v]) => v !== ""); };
  /** an element of the probe's own, with none of the page's style */
  const plainOf = (tag: string, style: ReadonlyArray<readonly [string, string]>): PageElement => {
    const e = document.createElement(tag);
    for (const [k, v] of [["all", "initial"], ...style] as const) e.style.setProperty(k, v, "important");
    return e;
  };
  const HIDDEN = [["display", "block"], ["position", "absolute"], ["visibility", "hidden"], ["white-space", "pre"], ["width", "max-content"]] as const;
  const widthIn = (e: PageElement, text: string): number => {
    if (text === "") return 0;
    const font = fontOf(e), key = JSON.stringify([text, font]), known = widths.get(key);
    if (known !== undefined) return known;
    const line = plainOf("dt-spaces", [...HIDDEN, ...font]);
    line.textContent = text;
    document.documentElement.prepend(line);
    const wide = parseFloat(getComputedStyle(line).getPropertyValue("width")) || 0;
    line.remove();
    widths.set(key, wide);
    return wide;
  };
  const spaceIn = (e: PageElement): number => widthIn(e, " ".repeat(50)) / 50;
  /** the room from `el` to the element before (or after) it that takes part in the page's flow, its parents' too */
  const gapTo = (el: PageElement, before: boolean): number | null => {
    const box = el.getBoundingClientRect();
    for (let e: PageElement = el, up = dt.parent(e); up; e = up, up = dt.parent(e)) {
      const all = Array.from(up.children), at = all.indexOf(e), rest = before ? all.slice(0, Math.max(0, at)).reverse() : all.slice(at + 1);
      const next = rest.find((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !/^(absolute|fixed)$/.test(css(c, "position")) && css(c, "visibility") === "visible"; })?.getBoundingClientRect();
      if (next) return r2(before ? box.top - next.bottom : next.top - box.bottom);
      if (/^(absolute|fixed)$/.test(css(e, "position"))) return null;
    }
    return null;
  };

  const isLetter = (c: Shown | undefined): boolean => c !== undefined && c.ch !== OBJECT && !/\s/.test(c.ch);
  /** The box that cuts the lines of `e` off after some (a line clamp) or at its edge (an ellipsis); null: none does. What it cuts off is laid out
   *  elsewhere than it is drawn, or not drawn */
  const cutBy = new Map<PageElement, "clamp" | "edge" | null>();
  const cutOff = (e: PageElement): "clamp" | "edge" | null => {
    const known = cutBy.get(e);
    if (known !== undefined) return known;
    let cut: "clamp" | "edge" | null = null;
    for (let x: PageElement | null = e; x && !cut; x = dt.parent(x)) {
      cut = !/^(none)?$/.test(css(x, "-webkit-line-clamp")) && x.scrollHeight > x.clientHeight ? "clamp" : !/^(clip)?$/.test(css(x, "text-overflow")) && x.scrollWidth > x.clientWidth ? "edge" : null;
      if (x === document.body) break;
    }
    cutBy.set(e, cut);
    return cut;
  };
  const NO_WIDTH = /[\u200b-\u200f\u2060\ufeff\u00ad]/;
  /** Each two neighbouring words, and each two parts of one: the design's white space between them, the page's, and how much further
   *  apart they are drawn than the design's spaces are wide (0: where a space of either's font is), as px and in spaces. None when the
   *  letters are not the design's. Not told (left out): of a line that is read in both directions, of a text cut off with an ellipsis, words on two rows, an icon between them. */
  const apartOf = (chars: readonly Shown[], words: string): Array<{ at: number; want: string; have: string; off: number; space: number; text: string }> => {
    const design: Array<{ ch: string; gap: string }> = [];
    let gap = "";
    for (const ch of words) { if (/\s/.test(ch)) gap += ch; else if (!NO_WIDTH.test(ch)) { design.push({ ch, gap }); gap = ""; } }
    /** the letters of one text node in a row */
    interface Word { list: Shown[]; at: number; nth: number; have: string; text: string }
    const list: Word[] = [];
    let have = "", nth = 0, text = "";
    for (const [i, c] of chars.entries()) {
      if (c.ch === OBJECT || /\s/.test(c.ch)) { have += c.ch; continue; }
      if (NO_WIDTH.test(c.ch)) continue;
      const last = list[list.length - 1];
      if (last && have === "" && last.list[last.list.length - 1]?.n === c.n) last.list.push(c); else list.push({ list: [c], at: i, nth, have, text: "" });
      text += c.ch; have = ""; nth += /[\udc00-\udfff]/.test(c.ch) ? 0 : 1;
    }
    if (nth !== design.length || text.toLowerCase() !== design.map((d) => d.ch).join("").toLowerCase()) return [];
    const scale = list[0] ? scaleOf(list[0].list[0]?.by as PageElement) : null, out: ReturnType<typeof apartOf> = [];
    if (scale === null) return [];
    for (const w of list) w.text = w.list.map((c) => c.ch).join("");
    const drawn = new Map<Word, PageRect[]>(), boxOf = (w: Word): PageRect[] => { const known = drawn.get(w) ?? boxes(w.list); drawn.set(w, known); return known; };
    // (each line's words, for its direction and, of a stretched one, its last row)
    const lineOf = new Map<Word, Word[]>();
    let line: Word[] = [];
    for (const w of list) { if (w.have.includes("\n") || /[\n\u2028\u2029]/.test(design[w.nth]?.gap ?? "")) line = []; line.push(w); lineOf.set(w, line); }
    const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, level = (a: PageRect, b: PageRect): boolean => { const x = (a.top + a.bottom) / 2, y = (b.top + b.bottom) / 2; return (x > b.top && x < b.bottom) || (y > a.top && y < a.bottom); };
    const readsOf = new Map<Word[], { rtl: boolean; both: boolean }>(), reads = (words: Word[]): { rtl: boolean; both: boolean } => {
      const known = readsOf.get(words), all = known ? "" : words.map((x) => x.text).join(""), read = known ?? { rtl: RTL.test(all), both: RTL.test(all) && Array.from(all).some((c) => !RTL.test(c) && /[\p{L}\p{N}]/u.test(c)) };
      readsOf.set(words, read);
      return read;
    };
    for (const [i, w] of list.entries()) {
      const prev = list[i - 1], want = design[w.nth]?.gap ?? "", mine = lineOf.get(w) ?? [];
      if (!prev || lineOf.get(prev) !== mine || !/^[ \u00a0]*$/.test(want) || w.have.includes(OBJECT)) continue;
      const a = boxOf(prev).at(-1), b = boxOf(w)[0], A = prev.list[prev.list.length - 1]?.by, B = w.list[0]?.by;
      if (!a || !b || !A || !B || !level(a, b)) continue;
      const { rtl, both } = reads(mine);
      if (both || cutOff(B) || rtl !== (css(B, "direction") === "rtl")) continue;
      if (css(B, "text-align") === "justify") {
        const z = boxOf(mine[mine.length - 1] ?? w).at(-1);
        if (css(B, "text-align-last") === "justify" || (z && !level(b, z))) continue;
      }
      const between = chars.slice(w.at - w.have.length, w.at), own = between.reduce((s, c) => s + (c.n ? spacingIn(c.by) : 0), 0);
      const spaces = [A, B, ...between.map((c) => c.by)].map(spaceIn), space = Math.min(...spaces);
      const d = (rtl ? a.left - b.right : b.left - a.right) / scale - own, least = want.length * space, most = want.length * Math.max(...spaces);
      out.push({ at: w.at, want, have: w.have, off: d < least ? d - least : d > most ? d - most : 0, space, text: `${prev.text.slice(-20)}${want}${w.text.slice(0, 20)}` });
    }
    return out;
  };
  /** as far from its place as nobody sees, or a design would call the same */
  const near = (g: { off: number; space: number }): boolean => Math.abs(g.off) <= Math.max(2, g.space / 2);
  /** The characters with the design's spaces between two words that have none, where something else keeps them as far apart; null: nowhere */
  const withSpaces = (chars: readonly Shown[], words: string): Shown[] | null => {
    const at = new Map(apartOf(chars, words).filter((g) => g.want !== "" && g.have === "" && near(g)).map((g) => [g.at, g.want]));
    return at.size ? chars.flatMap((c, i) => [...Array.from(at.get(i) ?? "").map((ch): Shown => ({ ch, n: null, at: 0, by: c.by })), c]) : null;
  };
  /** the words of `el`: its inline children's too when they are the design's; else those of the first element down whose own words are */
  const wordsFrom = (el: PageElement, want: string): { of: PageElement; all: Shown[] } | null => {
    const all = read(el, false);
    if (all !== null && flat(wordsOf(all)) === want) return { of: el, all };
    for (let e: PageElement | undefined = el; e; e = Array.from(e.children).find((c) => flat(c.textContent || "").includes(want))) {
      const own = read(e, true);
      if (own !== null && flat(wordsOf(own)) === want) return { of: e, all: own };
    }
    return null;
  };
  /** A text whose words are in blocks: a block drawn below the one before it starts a line, as a <br> does; one beside it goes on in the
   *  same line. `cuts`: those line breaks. The empty blocks between two are room, those at its ends empty lines. "turned": it has blocks, on
   *  no level lines. null: no block starts a line and no space is made another way (withSpaces), or part of the text is not read (then its
   *  `text` is as it was). */
  const blockLines = (el: PageElement, words: string): { chars: Shown[]; cuts: Set<Shown> } | "turned" | null => {
    if (dt.controlText(el) !== null) return null;
    const all = read(el, false, true), bare = (t: string): string => t.replace(/\s+/g, "");
    if (all === null || (!all.some((c) => c.ch === EDGE) && bare(words) === words) || bare(wordsOf(all.filter((c) => c.ch !== EDGE))) !== bare(dt.shownText(el, false))) return null;
    const parts: Shown[][] = [[]];
    for (const c of all) { if (c.ch === EDGE) parts.push([]); else parts[parts.length - 1]?.push(c); }
    const worded = parts.filter((p) => p.some(isLetter)), scale = scaleOf(el);
    if (!worded.length) return null;
    const turned = (e: PageElement): boolean => scaleOf(e) !== scale || !/^(horizontal-tb)?$/.test(css(e, "writing-mode"));
    if (scale === null || turned(el) || [...new Set(worded.flat().map((c) => c.by))].some(turned)) return worded.length > 1 ? "turned" : null;
    const chars: Shown[] = [], cuts = new Set<Shown>(), rtl = css(el, "direction") === "rtl";
    const word = (p: readonly Shown[], last: boolean): PageRect | undefined => {
      const at = last ? p.findLastIndex(isLetter) : p.findIndex(isLetter), step = last ? -1 : 1;
      let to = at;
      while (isLetter(p[to])) to += step;
      const b = boxes(last ? p.slice(to + 1, at + 1) : p.slice(at, to));
      return last ? b.at(-1) : b[0];
    };
    const mid = (r: PageRect): number => (r.top + r.bottom) / 2;
    const apart = (a: PageRect, b: PageRect): boolean => (mid(b) > a.bottom && mid(a) < b.top) || (mid(b) < a.top && mid(a) > b.bottom)
      || (mid(b) > mid(a) + (a.bottom - a.top) / 4 && (rtl ? b.right > a.left + 1 : b.left < a.right - 1));
    /** how many empty lines a block without letters draws before (after) the words beside it */
    const empty = (p: readonly Shown[], beside: PageRect | undefined, before: boolean): Shown[] => {
      const lines = wordsOf(p.filter((c) => c.ch !== "\f")).split("\n"), r = p[0]?.by.getBoundingClientRect();
      if (lines[lines.length - 1] === "") lines.pop();
      return !r || !beside || p[0]?.by === el || !(before ? r.bottom <= mid(beside) : r.top >= mid(beside)) ? [] : lines.map(() => ({ ch: "\n", n: null, at: 0, by: el }));
    };
    const first = parts.findIndex((p) => p.some(isLetter)), last = parts.findLastIndex((p) => p.some(isLetter));
    for (const p of parts.slice(0, first)) chars.push(...empty(p, word(parts[first] ?? [], false), true));
    let prev: Shown[] | null = null, space = false;
    for (const [i, p] of parts.entries()) {
      if (i < first || i > last) continue;
      let own = collapsed(p);
      if (!own.some(isLetter)) { space ||= p.some((c) => c.ch !== OBJECT); continue; }
      const a = prev && word(prev, true), b = word(p, false);
      if (prev) {
        // (an empty line at the end of a block, or at the start of the next, is in the room between them)
        const from = own.findIndex(isLetter), kept = own.slice(0, from).findLastIndex((c) => c.ch === "\n");
        own = own.slice(kept + 1);
        // (what a line clamp leaves out is laid out over the lines before it)
        const holder = p[0] && inlineOf(p[0].by, el).at(-1), under = holder && /^(block|list-item|flow-root)$/.test(css(holder, "display")) && /^(none)?$/.test(css(holder, "float")) && cutOff(holder) === "clamp";
        if (a && b && (under || apart(a, b))) {
          const end = chars.findLastIndex(isLetter), rest = chars.slice(end + 1).findIndex((c) => c.ch === "\n");
          if (rest >= 0) chars.length = end + 1 + rest;
          const cut = { ch: "\n", n: null, at: 0, by: el };
          cuts.add(cut);
          chars.push(cut);
        } else if (space || prev[prev.length - 1]?.ch === "\f" || p[0]?.ch === "\f") chars.push({ ch: " ", n: null, at: 0, by: el });
      }
      chars.push(...own);
      prev = p;
      space = false;
    }
    const ends = parts.slice(last + 1).flatMap((p) => empty(p, word(parts[last] ?? [], true), false));
    const spaced = withSpaces(chars, words);
    if (!spaced && parts.length === 1) return null;
    return spaced || cuts.size || ends.length || chars[0]?.ch === "\n" ? { chars: [...(spaced ?? chars), ...ends], cuts } : null;
  };
  /** every run of words in `el`, those of its blocks one by one */
  const blocksOf = (el: PageElement): Shown[][] => {
    const all = read(el, false);
    return all !== null ? [all] : [read(el, true) ?? [], ...Array.from(el.children).flatMap((c) => (dt.controlText(c) !== null || Number(css(c, "opacity")) === 0 ? [] : blocksOf(c)))];
  };
  const spacingIn = (e: PageElement, pseudo?: string): number => {
    const v = getComputedStyle(e, pseudo).getPropertyValue("word-spacing").trim(), n = parseFloat(v) || 0;
    return /%$/.test(v) ? (n / 100) * spaceIn(e) : n;
  };
  // Asked of the gaps that are drawn: not of one where a row ends, nor in a row that is stretched to the width of its box, and
  // only where the space is as wide as that makes it (a browser leaves some out).
  const wordSpacingOf = (el: PageElement, item: LinesItem): number => {
    const control = dt.controlText(el);
    if (control !== null) return /\S[ \u00a0]+\S/.test(item.hint ? item.words : "text" in control ? control.text : "") ? spacingIn(el, item.hint ? "::placeholder" : undefined) : 0;
    const scale = scaleOf(el);
    if (scale === null || !/^(horizontal-tb)?$/.test(css(el, "writing-mode"))) return 0;
    const found = wordsFrom(el, flat(item.words)), by = new Map<PageElement, number>();
    let most = 0;
    for (const all of found ? [found.all] : blocksOf(el)) {
      for (const c of all) if (!by.has(c.by)) by.set(c.by, spacingIn(c.by));
      if (![...by.values()].some((v) => v !== 0)) continue;
      const chars = collapsed(all);
      /** the box of the word that ends before `i`, or that starts at it: its part nearest to `i` */
      const word = (i: number, step: 1 | -1): PageRect | undefined => {
        let j = i;
        while (isLetter(chars[j])) j += step;
        return step === 1 ? boxes(chars.slice(i, j))[0] : boxes(chars.slice(j + 1, i + 1)).at(-1);
      };
      const level = (a: PageRect, b: PageRect): boolean => { const x = (a.top + a.bottom) / 2, y = (b.top + b.bottom) / 2; return (x > b.top && x < b.bottom) || (y > a.top && y < a.bottom); };
      for (const [i, c] of chars.entries()) {
        const more = by.get(c.by) ?? 0;
        if (!/[ \u00a0]/.test(c.ch) || Math.abs(more) <= Math.abs(most) || !c.n) continue;
        let from = i, to = i, end = i;
        while (from >= 0 && chars[from]?.ch !== "\n" && !isLetter(chars[from])) from--;
        while (to < chars.length && chars[to]?.ch !== "\n" && !isLetter(chars[to])) to++;
        if (!isLetter(chars[from]) || !isLetter(chars[to])) continue;
        const a = word(from, -1), b = word(to, 1);
        if (!a || !b || !level(a, b)) continue;
        range.setStart(c.n, c.at);
        range.setEnd(c.n, c.at + 1);
        const extra = Array.from(range.getClientRects()).reduce((w, r) => Math.max(w, r.width), 0) / scale - spaceIn(c.by);
        if (css(c.by, "text-align") === "justify") {
          if (css(c.by, "text-align-last") === "justify") continue;
          for (let k = to; k < chars.length && chars[k]?.ch !== "\n"; k++) if (isLetter(chars[k])) end = k;
          const z = word(end, -1);
          if (z && !level(a, z)) continue;
        }
        if (Math.abs(extra - more) < Math.abs(extra)) most = more;
      }
    }
    return r2(most);
  };

  /** A row of a line: the box of its letters, the middle of the highest of them (not of a word that is only smaller, raised or lowered), and its words */
  interface Row { l: number; r: number; top: number; bottom: number; high: number; mid: number; by: PageElement; words: Shown[] }
  /** the elements of a line that `e` is in, itself first, its block last */
  const inlineOf = (e: PageElement, of: PageElement): PageElement[] => {
    const out = [e];
    for (let x = e; x !== of && /^(inline|contents)$/.test(css(x, "display")); ) { const up = dt.parent(x); if (!up) break; out.push(x = up); }
    return out;
  };
  /** How far apart the browser itself draws the middles of these rows with `line-height: normal` and nothing between them, whichever fonts
   *  have their letters; and one row of `of`. `grown`: a letter from another font makes the row higher */
  const naturally = (rows: readonly Row[], of: PageElement, scale: number): { mids: number[]; high: number; grown: boolean[] } => {
    const all = plainOf("dt-rows", HIDDEN), tall: PageElement[][] = [], blocks: PageElement[] = [], twins: PageElement[] = [];
    const put = (block: PageElement, words: ReadonlyArray<{ by: PageElement; text: string }>): { row: PageElement; parts: PageElement[] } => {
      const row = plainOf("dt-row", [["display", "block"], ...fontOf(block)]), parts = words.map(({ by, text }) => {
        const part = plainOf("dt-part", [...fontOf(by), ["vertical-align", by === block ? "baseline" : css(by, "vertical-align")]]);
        part.textContent = text;
        return part;
      });
      for (const p of parts.toReversed()) row.prepend(p);
      return { row, parts };
    };
    for (const r of rows) {
      const block = inlineOf(r.by, of).at(-1) ?? of, words: Array<{ by: PageElement; text: string }> = [];
      for (const c of r.words) {
        // (a smaller word with a line height of its own, as a footnote's sign has not to move the row)
        const last = words[words.length - 1];
        if (last?.by === c.by) last.text += c.ch;
        else if (c.by === r.by || c.by === block || parseFloat(css(c.by, "font-size")) >= parseFloat(css(r.by, "font-size")) || inlineOf(c.by, block).slice(0, -1).every((e) => css(e, "line-height") === "normal")) words.push({ by: c.by, text: c.ch });
      }
      const real = put(block, words), twin = put(block, words.map((w) => ({ by: w.by, text: "x" })));
      tall.push(real.parts); blocks.push(real.row); twins.push(twin.row);
    }
    const one = put(of, [{ by: of, text: "x" }]).row;
    for (const e of [...blocks, one, ...twins].toReversed()) all.prepend(e);
    document.documentElement.prepend(all);
    const height = (e: PageElement): number => e.getBoundingClientRect().height;
    const mids = tall.map((parts) => { let best: PageRect | null = null; for (const p of parts) { const b = p.getBoundingClientRect(); if (!best || b.bottom - b.top > best.bottom - best.top + 0.5) best = b; } return best ? ((best.top + best.bottom) / 2) * scale : 0; });
    const read = { mids, high: height(one) * scale, grown: blocks.map((b, i) => height(b) > height(twins[i] ?? b) + 0.5) };
    all.remove();
    return read;
  };
  /** how far each line's first row is below the last one of the line before it, and the rows of one line that wraps from each other: the
   *  least and the most (types.ts TextLines.steps) */
  const stepsOf = (lines: readonly Row[][], item: LinesItem, of: PageElement, scale: number): NonNullable<TextLines["steps"]> => {
    const rows = lines.flat(), free = item.auto && rows.length > 1 ? naturally(rows, of, scale) : null, out: NonNullable<TextLines["steps"]> = [];
    const isSet = (r: Row): boolean => inlineOf(r.by, of).some((e) => css(e, "line-height") !== "normal"), sizes = (r: Row): string[] => [...new Set(r.words.map((c) => c.by))].map((e) => css(e, "font-size"));
    const sizeOf = (r: Row): number => parseFloat(css(r.by, "font-size")) || 0, several = new Set(rows.map(sizeOf)).size > 1;
    // (the rows after the last one of a line clamp are not drawn, and are laid out over others)
    const shown = new Map<PageElement, number>(), hidden = new Set<Row>();
    for (const r of rows) for (let x: PageElement | null = r.by; x; x = dt.parent(x)) {
      const most = parseInt(css(x, "-webkit-line-clamp"), 10);
      if (!(most > 0)) continue;
      const nth = (shown.get(x) ?? 0) + 1;
      shown.set(x, nth);
      if (nth > most) hidden.add(r);
      break;
    }
    let i = 0;
    for (const [line, own] of lines.entries()) {
      const within: NonNullable<TextLines["steps"]> = [];
      for (const [k, b] of own.entries()) {
        const a = rows[i - 1], at = i++;
        if (!a || hidden.has(a) || hidden.has(b)) continue;
        const step = { line, ...(k ? { within: true as const } : {}), step: r2(b.mid - a.mid), ...(new Set([...sizes(a), ...sizes(b)]).size > 1 ? { mixed: true as const } : {}), ...(several ? { sizes: [sizeOf(a), sizeOf(b)] as [number, number], ...((struts) => (struts.length ? { strut: Math.max(...struts) } : {}))([a, b].flatMap((r) => { const block = parseFloat(css(inlineOf(r.by, of).at(-1) ?? of, "font-size")); return block > sizeOf(r) ? [block] : []; })) } : {}),
          ...(free ? { natural: r2((free.mids[at] ?? 0) - (free.mids[at - 1] ?? 0)), high: r2(free.high), ...(isSet(a) || isSet(b) ? { set: true as const } : {}), ...(free.grown[at] || free.grown[at - 1] ? { grown: true as const } : {}) } : {}) };
        (k ? within : out).push(step);
      }
      const by = (s: { step: number; natural?: number }): number => s.step - (s.natural ?? 0);
      if (within.length) { const sorted = within.toSorted((a, b) => by(a) - by(b)), [least] = sorted, most = sorted.at(-1); if (least) out.push(least); if (most && least && by(most) > by(least)) out.push(most); }
    }
    return out;
  };

  /** The design's white space at the ends of a row: what it starts with and ends with, without the plain spaces that hang there. `or`: the same
   *  when Figma does the other of two things that were not told apart in it; `carried`, `elsewhere`: types.ts TextLines.soft */
  interface RowEnds { lead: string; tail: string; or?: [lead: string, tail: string]; carried?: true; elsewhere?: true }
  /** …of each row of `drawn`, the lines with letters. Figma ends a row after plain spaces, or after wide ones when the word after them does not
   *  fit, and only as far as they fit (plain ones always do). Em spaces that do not fit after a row's one word start the next row, all of
   *  them; after several words, the last of these goes with them. After a Hebrew letter one wide space is no place to end a row. */
  const rowEndsOf = (item: LinesItem, drawn: readonly Row[][], scale: number): { rows: RowEnds[][]; full: boolean } | null => {
    let full = false;
    const all = item.words.split(/[\n\u2028\u2029]/), texts = all.filter((l) => /\S/.test(l)), letters = (r: Row): Shown[] => r.words.filter((c) => !NO_WIDTH.test(c.ch));
    if (texts.length !== drawn.length) return null;
    const out = drawn.map((rows, k) => rows.map((_r, j): RowEnds => {
      const l = texts[k] ?? "", tail = j === rows.length - 1 ? /\s*$/.exec(l)?.[0] ?? "" : "";
      return { lead: j ? "" : /^\s*/.exec(l)?.[0] ?? "", tail: l === all[all.length - 1] && k === texts.length - 1 ? tail.replace(/ +$/, "") : tail };
    }));
    const gaps: string[] = [], room = item.room;
    let gap = "", nth = 0;
    for (const ch of item.words) { if (/\s/.test(ch)) gap += ch; else if (!NO_WIDTH.test(ch)) { gaps.push(gap); gap = ""; } }
    if (room === undefined || gaps.length !== drawn.flat().reduce((s, r) => s + letters(r).length, 0)) return { rows: out, full };
    for (const [k, rows] of drawn.entries()) for (const [j, r] of rows.entries()) {
      const own = letters(r), from = nth, last = own.at(-1), ends = out[k]?.[j], next = out[k]?.[j + 1];
      nth += own.length;
      const after = gaps[nth] ?? "";
      if (!last || !ends) continue;
      // (a tab is one space wide where Figma was measured)
      const wide = (t: string): number => widthIn(last.by, t.replace(/\t/g, " ")) * scale, bare = (t: string): string => t.replace(/ +$/, ""), used = r.r - r.l + wide(ends.lead) + (j ? 0 : (item.indents?.[all.indexOf(texts[k] ?? "")] ?? 0) * scale);
      if (!next) full ||= /[^ \t]/.test(ends.tail) && used + wide(bare(ends.tail)) > room + 0.1;
      if (!next || !/[^ ]/.test(after) || /[\n\u2028\u2029]/.test(after)) continue;
      const joined = /[\u05d0-\u05f2\ufb1d-\ufb4f]/.test(last.ch) && /^[^ \u00a0\u2007\u202f]$/.test(after), several = gaps.slice(from + 1, nth).some((g) => g !== ""), known = !item.odd && /^\u2003+ *$/.test(after);
      const cuts = joined ? [] : [...Array.from(after.matchAll(/ +/g), (m) => m.index + m[0].length), ...(/[ \u00a0\u2007\u202f]$/.test(after) ? [] : [after.length])];
      const split = (most: number): [string, string] | null => { const cut = cuts.findLast((p) => { const w = wide(bare(after.slice(0, p))); return w === 0 || used + w <= most; }); return cut === undefined ? null : [after.slice(cut), bare(after.slice(0, cut))]; };
      const kept: [string, string] = ["", bare(after)], a = split(room - 1), b = split(room + 1);
      let or: [string, string] | undefined;
      if (a) { [next.lead, ends.tail] = a; if (b && b[1] !== a[1]) or = b; }
      else {
        next.lead = after;
        if (joined || several) next.elsewhere = true; else next.carried = true;
        // (that the last of several words goes with them was seen in Hebrew only)
        or = joined ? (known ? undefined : kept) : b ?? (!known ? kept : several ? [after, ""] : undefined);
      }
      if (or) { next.or = [or[0], next.tail]; ends.or = [ends.or?.[0] ?? ends.lead, or[1]]; }
    }
    return { rows: out, full };
  };
  /** The white space the design's lines start and end with, when some of it is not plain (types.ts TextLines.design), and how much further
   *  out than its letters the wide spaces among it are in the design's ink (`wide`). null: the page has other lines */
  const designEnds = (item: LinesItem, drawn: readonly Row[][], ends: readonly RowEnds[][] | null, rtl: boolean, scale: number, of: PageElement): Pick<TextLines, "design" | "wide" | "wideUnread"> | null => {
    const all = item.words.split(/[\n\u2028\u2029]/), at = all.flatMap((l, i) => (/\S/.test(l) ? [i] : [])), WIDE = /[\u1680\u2000-\u200a\u202f\u205f]/; // (not U+3000: Figma's ink has it not)
    if (!ends) return null;
    // (a tab is one space wide where Figma was measured)
    const wideIn = (e: PageElement | undefined, t: string): number => (e ? widthIn(e, t.replace(/\t/g, " ")) * scale : 0), rows = drawn.flatMap((list, k) => list.map((w, j) => ({ w, j, k, ends: ends[k]?.[j] ?? { lead: "", tail: "" }, by: w.words[0]?.by, to: w.words.at(-1)?.by })));
    const lines = drawn.map((list, k) => ({ lead: ends[k]?.[0]?.lead ?? "", tail: ends[k]?.at(-1)?.tail ?? "", by: list[0]?.words[0]?.by, to: list.at(-1)?.words.at(-1)?.by }));
    const design = lines.some((l) => /[^\S \u00a0]/.test(l.lead + l.tail)) ? { design: lines.map((l): [number, number] => [r2(wideIn(l.by, l.lead)), r2(wideIn(l.to, l.tail))]) } : {};
    const blank = all.flatMap((l, i) => (!/\S/.test(l) && WIDE.test(l) ? [i === all.length - 1 ? l.replace(/ +$/, "") : l] : []));
    if (!blank.length && !rows.some((r) => WIDE.test(r.ends.lead + r.ends.tail + (r.ends.or?.join("") ?? "")))) return design;
    // (not known: which row has them, and where a line of nothing else is that is read from the right or has no room)
    if (rows.some((r) => r.ends.or && WIDE.test(r.ends.or.join("") + r.ends.lead + r.ends.tail)) || blank.some((l) => rtl || (item.room !== undefined && wideIn(of, l) > item.room))) return { ...design, wideUnread: true };
    let left = Infinity, right = -Infinity, inkLeft = Infinity, inkRight = -Infinity;
    const place = (l: number, r: number, width: number): number => (item.align === "left" ? l : item.align === "right" ? -r - width : (l - r - width) / 2);
    for (const { w, j, k, ends: { lead, tail }, by, to } of rows) {
      const from = lead.search(WIDE), last = Array.from(tail).findLastIndex((c) => WIDE.test(c)), width = w.r - w.l, a = wideIn(by, lead) + (j ? 0 : (item.indents?.[at[k] ?? 0] ?? 0) * scale), b = wideIn(to, tail), x = rtl ? place(b, a, width) : place(a, b, width);
      // (such a space is a point there, where it starts: at its left)
      const ahead = from >= 0 ? wideIn(by, lead.slice(rtl ? from + 1 : from)) : 0, after = last >= 0 ? wideIn(to, tail.slice(0, rtl ? last + 1 : last)) : 0;
      left = Math.min(left, x); right = Math.max(right, x + width);
      inkLeft = Math.min(inkLeft, x - (rtl ? after : ahead)); inkRight = Math.max(inkRight, x + width + (rtl ? ahead : after));
    }
    for (const l of blank) {
      const x = place(0, 0, wideIn(of, l));
      inkLeft = Math.min(inkLeft, x + wideIn(of, l.slice(0, l.search(WIDE)))); inkRight = Math.max(inkRight, x + wideIn(of, l.slice(0, Array.from(l).findLastIndex((c) => WIDE.test(c)))));
    }
    return { ...design, wide: [r2(left - Math.min(left, inkLeft)), r2(Math.max(right, inkRight) - right)] };
  };
  /** The rows whose place the spaces between two of them decide (types.ts TextLines.soft). `at`: the line each of `drawn` is in the text; a row
   *  between a line's first and last has its own place */
  const softOf = (drawn: readonly Row[][], ends: readonly RowEnds[][] | null, at: readonly number[], placeOf: (r: Row) => number, scale: number): NonNullable<TextLines["soft"]> =>
    drawn.flatMap((rows, k) => rows.flatMap((r, j) => {
      const e = ends?.[k]?.[j], first = j === 0, last = j === rows.length - 1, wide = (t: string, c: Shown | undefined): number => (c ? r2(widthIn(c.by, t) * scale) : 0);
      if (!e || (first && last)) return [];
      // (those at the ends of the line itself are its `lead` and `tail`)
      const px = ([l, t]: [string, string]): [number, number] => [first ? 0 : wide(l, r.words[0]), last ? 0 : wide(t, r.words.at(-1))], [lead, tail] = px([e.lead, e.tail]), or = e.or && px(e.or);
      return lead || tail || or?.some((x) => x !== 0) || e.elsewhere ? [{ line: at[k] ?? 0, ...(last ? { last: true as const } : first ? {} : { at: placeOf(r) }), lead, tail, ...(or ? { or } : {}), ...(e.carried ? { carried: true as const } : {}), ...(e.elsewhere ? { elsewhere: true as const } : {}) }] : [];
    }));
  /** the lines of `el`; of a text whose places are not compared (`item.align` absent), only how far apart they are */
  const linesOf = (item: LinesItem, el: PageElement, inBlocks: ReturnType<typeof blockLines>): TextLines | null => {
    if (inBlocks === "turned") return { shown: "", unread: "turned", blocks: [] };
    const blocks = inBlocks && flat(wordsOf(inBlocks.chars)) === flat(item.words) ? inBlocks : null;
    if (dt.controlText(el) !== null || !/^(horizontal-tb)?$/.test(css(el, "writing-mode"))) return null;
    const found = blocks ? { of: el, all: blocks.chars } : wordsFrom(el, flat(item.words));
    if (!found) return null;
    const { of, all } = found;
    const scale = scaleOf(of);
    if (scale === null) return null;
    if (all.length > LONGEST) return { shown: "", unread: "long", ...(blocks ? { blocks: [] } : {}) };
    const chars = blocks ? all : collapsed(all), shown = wordsOf(chars), rtl = css(of, "direction") === "rtl";
    if (!shown.trim()) return null;

    // each line of the text, and the rows the page draws it in: the letters' own boxes, word by word
    const lines: Shown[][] = [[]], cut = new Set<Shown[]>();
    for (const c of chars) { if (c.ch === "\n") { const next: Shown[] = []; lines.push(next); if (blocks?.cuts.has(c)) cut.add(next); } else lines[lines.length - 1]?.push(c); }
    const between: number[] = [], drawn: Row[][] = [];
    const place = (w: Row): number => (item.align === "left" ? w.l : item.align === "right" ? w.r : (w.l + w.r) / 2);
    // (a row too wide for its box starts at the box's edge, whatever its alignment: where it would be if it did not. text-lines.ts does so for a first and a last row)
    const placeIn = (w: Row): number => { const over = Math.max(0, w.r - w.l - (item.room ?? Infinity)); return place(w) - (item.align === "center" ? (rtl ? -over : over) / 2 : item.align === (rtl ? "left" : "right") ? (rtl ? -over : over) : 0); };
    /** the design's no-break and wide spaces after the word that ends with letter `nth` of the `k`-th line with letters, when another word follows them */
    const texts = item.words.split(/[\n\u2028\u2029]/).filter((l) => /\S/.test(l)), glued = (k: number, nth: number): string => {
      let i = 0;
      const l = texts[k] ?? "";
      for (let n = 0; i < l.length && n < nth; i++) if (/\S/.test(l[i] ?? "") && !NO_WIDTH.test(l[i] ?? "")) n++;
      return /^([^\S ]+)\s*\S/.exec(l.slice(i).replace(/^[\u200b-\u200f\u2060\ufeff\u00ad]+/, ""))?.[1] ?? "";
    };
    const nths: number[] = [];
    const first: Array<number | null> = [], lead: number[] = [], tail: number[] = [], others: number[] = [], last: Array<number | null> = [], lastWidth: Array<number | null> = [], spaces: number[] = [], tailSpaces: number[] = [], reach: NonNullable<TextLines["reach"]> = [], leadAbove: number[] = [], tailBelow: number[] = [];
    const space = r2(spaceIn(of) * scale);
    let top: number | null = null, left = Infinity;
    for (const line of lines) {
      const from = line.findIndex(isLetter), to = line.findLastIndex(isLetter);
      if (from < 0) { first.push(null); lead.push(0); tail.push(0); spaces.push(space); tailSpaces.push(space); last.push(null); lastWidth.push(null); reach.push(null); continue; }
      for (const [list, c] of [[spaces, line[from]], [tailSpaces, line[to]]] as const) list.push(c && c.by !== of ? r2(spaceIn(c.by) * scale) : space);
      const width = (list: readonly Shown[]): number => boxes(list.filter((c) => c.ch !== OBJECT)).reduce((w, r) => w + r.width, 0);
      lead.push(r2(width(line.slice(0, from))));
      tail.push(r2(width(line.slice(to + 1))));
      const rows: Row[] = [];
      let after: number | null = null, more = 0; // the first word of the second row, and the spaces that go with it
      let words = 0, over = Infinity; // where the highest line box of the first row's words starts
      for (let i = from; i <= to; ) {
        if (!isLetter(line[i])) { i++; continue; }
        let j = i + 1;
        while (j <= to && isLetter(line[j])) j++;
        for (const b of boxes(line.slice(i, j))) {
          // The next row is below this one, or lower and back at the start, however close the lines are. (Not a word that is only
          // larger, raised or lowered.)
          const row = rows[rows.length - 1], mid = (b.top + b.bottom) / 2, rowMid = row ? (row.top + row.bottom) / 2 : 0;
          const next = !row || (mid > row.bottom && rowMid < b.top) || (mid > rowMid + (row.bottom - row.top) / 4 && (rtl ? b.right > row.l + 1 : b.left < row.r - 1));
          if (next && rows.length === 1) {
            after = widthIn((line[i] as Shown).by, wordsOf(line.slice(line.slice(0, i).findLastIndex(isLetter) + 1, i)).replace(/\t/g, " ")) * scale + b.width;
            const run = glued(drawn.length, line.slice(0, j).filter((c) => isLetter(c) && !NO_WIDTH.test(c.ch)).length);
            more = run ? r2(widthIn((line[i] as Shown).by, run.replace(/\t/g, " ")) * scale) : 0;
          }
          if (rows.length + (next ? 1 : 0) === 1) words++;
          if (top === null && (next ? !row : rows.length === 1)) {
            const high = Math.max(...[(line[i] as Shown).by, of].map((e) => parseFloat(css(e, "line-height")) * scale).filter(Number.isFinite), 0);
            over = Math.min(over, b.top - (high ? (high - (b.bottom - b.top)) / 2 : 0));
          }
          const high = b.bottom - b.top, own = line.slice(i, j), by = (line[i] as Shown).by;
          if (next) rows.push({ l: b.left, r: b.right, top: b.top, bottom: b.bottom, high, mid, by, words: own });
          else { if (high > row.high + 0.5) { row.high = high; row.mid = mid; row.by = by; } if (row.words[row.words.length - 1] !== own[own.length - 1]) row.words = [...row.words, ...own]; row.l = Math.min(row.l, b.left); row.r = Math.max(row.r, b.right); row.top = Math.min(row.top, b.top); row.bottom = Math.max(row.bottom, b.bottom); }
        }
        i = j;
      }
      const [a, ...rest] = rows;
      if (a) { if (cut.has(line)) between.push(drawn.length); drawn.push(rows); nths.push(first.length); }
      const span = after === null ? null : r2(a ? a.r - a.l + after : 0);
      reach.push(!a ? null : more ? [r2(a.r - a.l), span, words, more] : [r2(a.r - a.l), span, words]);
      const ahead = boxes(line.slice(0, from).filter((c) => c.ch !== OBJECT)).at(-1);
      if (a && ahead && ahead.bottom <= (a.top + a.bottom) / 2 && ahead.top < a.top) leadAbove.push(first.length);
      const behind = boxes(line.slice(to + 1).filter((c) => c.ch !== OBJECT)).at(-1), lowest = rows.at(-1);
      if (lowest && behind && behind.top >= (lowest.top + lowest.bottom) / 2 && behind.bottom > lowest.bottom) tailBelow.push(first.length);
      const end = rest.pop();
      last.push(end ? place(end) : null);
      lastWidth.push(end ? r2(end.r - end.l) : null);
      if (!a) { first.push(null); continue; }
      top ??= over + scrollY - input.frame.y;
      for (const w of rows) left = Math.min(left, w.l);
      first.push(place(a));
      others.push(...rest.map(placeIn));
    }
    // (how wide the block is that a line wraps in)
    let block: PageElement | null = of;
    while (block && /^(inline|contents)$/.test(css(block, "display"))) block = dt.parent(block);
    const s = block && last.some((x) => x !== null) ? getComputedStyle(block) : null, wrapIn = block && s ? r2((block.clientWidth - (parseFloat(s.getPropertyValue("padding-left")) || 0) - (parseFloat(s.getPropertyValue("padding-right")) || 0)) * scale) : null;
    const read = item.align !== undefined ? rowEndsOf(item, drawn, scale) : null, rowEnds = read?.rows ?? null, soft = softOf(drawn, rowEnds, nths, placeIn, scale), level = others.filter((x) => !soft.some((s) => s.at === x));
    const steps = stepsOf(drawn, item, of, scale), apart = { ...(blocks ? { blocks: between } : {}), ...(steps.length ? { steps } : {}) };
    if (item.align === undefined) return blocks || steps.length ? { shown, ...apart } : null;
    const at = first.filter((x): x is number => x !== null), ends = last.filter((x): x is number => x !== null), least = Math.min(...at, ...others, ...ends);
    // (the hyphen the browser draws where it breaks a word is no character: it moves a centred or right-aligned row by an unknown amount)
    const hyphens = item.align !== "left" && ends.length > 0 && (css(of, "hyphens") === "auto" || shown.includes("\u00ad")), cutLines = item.align !== "left" && drawn.some((rows) => rows.some((w) => cutOff(w.by) !== null));
    const several = at.length + ends.length > 1 && !hyphens && !cutLines;
    if (!several && !steps.length && !/^\s|\s$|\t/.test(shown) && item.words === item.words.trim()) return null;
    const indent = r2((parseFloat(css(of, "text-indent")) || 0) * scale);
    // (what the element holds, with the spaces and the padding of its inline elements)
    let held: [number, number] | null = null;
    if (/^\s|\s$|\n[^\S\n]|[^\S\n]\n/.test(item.words)) {
      range.selectNodeContents(of);
      const all = Array.from(range.getClientRects()).filter((r) => r.width > 0), l = Math.min(...all.map((r) => r.left));
      if (all.length) held = [r2(l + scrollX - input.frame.x), r2(Math.max(...all.map((r) => r.right)) - l)];
    }
    const open = /^\s*\n|\n\s*$/.test(shown) || /^\s*[\n\u2028]|[\n\u2028]\s*$/.test(item.words), box = el.getBoundingClientRect(), margin = (k: string): number => r2((parseFloat(css(el, k)) || 0) * scale);
    return {
      shown, space, ...apart, ...designEnds(item, drawn, rowEnds, rtl, scale, of), ...(read?.full ? { full: true as const } : {}), ...([...spaces, ...tailSpaces].some((w) => w !== space) ? { spaces, tailSpaces } : {}), ...(new Set([...new Set(chars.map((c) => c.by))].map((e) => css(e, "font-size"))).size > 1 ? { mixed: true as const } : {}), ...(chars.some((c) => c.ch === OBJECT) ? { inline: true as const } : {}),
      ...(open && top !== null ? { above: { inner: r2(top + input.frame.y - scrollY - box.top), margin: margin("margin-top"), gap: gapTo(el, true) }, below: { margin: margin("margin-bottom"), gap: gapTo(el, false) } } : {}),
      ...(several ? { at: first.map((x) => (x === null ? null : r2(x - least))), lead, tail, ...(leadAbove.length ? { leadAbove } : {}), ...(item.align !== (rtl ? "right" : "left") ? { reach } : {}), ...(ends.length ? { ...(wrapIn !== null ? { wrapIn } : {}), last: last.map((x) => (x === null ? null : r2(x - least))), ...(item.align !== (rtl ? "right" : "left") ? { lastWidth } : {}), ...(indent ? { indent } : {}) } : {}), ...(level.length ? { wraps: r2(Math.max(...level) - least) } : {}), ...(soft.length ? { soft: soft.map((s) => (s.at === undefined ? s : { ...s, at: r2(s.at - least) })) } : {}), } : {}), ...(rtl ? { rtl: true as const } : {}), ...(tailBelow.length ? { tailBelow } : {}), ...(held ? { held } : {}),
      ...(top !== null ? { top: r2(top), x: r2(left + scrollX - input.frame.x) } : {}),
    };
  };
  /** Which words of a text nobody can see, or only faintly, while its element shows: cut off, not drawn or faded by something in the
   *  element (what does so to the element itself is told of that). Nothing is, when the words that can be seen are the design's: the
   *  others are for a screen reader. Not told: what lies over it, and a clip path other than a rectangle or an empty shape. */
  const unseenOf = (el: PageElement, item: LinesItem): UnseenText | undefined => {
    const bare = (t: string): string => t.replace(/[\s\u200b-\u200f\u2060\ufeff\u00ad]+/g, "").toLowerCase(), want = bare(item.words);
    if (!want || item.hint || dt.controlText(el) !== null) return undefined;
    const clear = (c: string): boolean => c === "transparent" || /^rgba\([^)]*,\s*0\)$|\/\s*0%?\)$/.test(c), up = (e: PageElement): PageElement | null => (e === el ? null : dt.parent(e));
    interface Look { drawn: boolean; fade: number; /** what its boxes leave of it; null: no box cuts */ room: { l: number; t: number; r: number; b: number } | null; /** half the height its letters are looked for in */ half: number; block: PageElement | undefined }
    const looks = new Map<PageElement, Look>();
    const roomOf = (by: PageElement): Look["room"] => {
      let l = -Infinity, t = -Infinity, r = Infinity, b = Infinity, flow = "";
      const cut = (x: number, y: number, x1: number, y1: number): void => { l = Math.max(l, x); t = Math.max(t, y); r = Math.min(r, x1); b = Math.min(b, y1); };
      for (let e: PageElement | null = by; e; e = up(e)) {
        const s = getComputedStyle(e), get = (k: string): string => s.getPropertyValue(k).trim(), show = get("display"), pos = get("position"), q = e.getBoundingClientRect();
        if (show === "contents") continue;
        const holds = pos !== "static" || ["transform", "translate", "rotate", "scale", "perspective", "filter"].some((k) => !/^(none)?$/.test(get(k)));
        if (e === by || flow === "" || (holds && (flow === "absolute" || pos === "static"))) {
          const [ox, oy] = [get("overflow-x"), get("overflow-y")], past = ox === "clip" && oy === "clip" && (parseFloat(get("overflow-clip-margin").replace(/^[a-z-]+\s+/, "")) || 0) > 0;
          // (what can be scrolled to is not cut off)
          const cuts = (v: string, size: number): boolean => !past && (/^(hidden|clip)$/.test(v) || (v !== "visible" && size === 0));
          if (!/^inline$|^table-(row|column)/.test(show)) cut(cuts(ox, e.clientWidth) ? q.left : -Infinity, cuts(oy, e.clientHeight) ? q.top : -Infinity, cuts(ox, e.clientWidth) ? q.right : Infinity, cuts(oy, e.clientHeight) ? q.bottom : Infinity);
          flow = /^(absolute|fixed)$/.test(pos) ? pos : "";
        }
        const px = (v: string | undefined, size: number): number => (v?.endsWith("%") ? (parseFloat(v) / 100) * size : parseFloat(v ?? "") || 0);
        const [, shape = "", args = ""] = /^([a-z]+)\((.*)\)$/.exec(get("clip-path")) ?? [], old = /^(absolute|fixed)$/.test(pos) ? /^rect\((.*)\)$/.exec(get("clip"))?.[1]?.split(/[\s,]+/) : undefined;
        if (shape === "inset") { const [a = "0", c = a, d = a, f = c] = (args.split(/\s*round\s/)[0] ?? "").trim().split(/\s+/); cut(q.left + px(f, q.width), q.top + px(a, q.height), q.right - px(c, q.width), q.bottom - px(d, q.height)); }
        else if (/^(circle|ellipse)$/.test(shape) && /^0(px|%)?(\s|$)/.test(args)) cut(q.left, q.top, q.left, q.top);
        else if (shape === "polygon") { const at = args.replace(/^(nonzero|evenodd)\s*,/, "").split(",").map((p) => p.trim().split(/\s+/)), xs = at.map((p) => q.left + px(p[0], q.width)), ys = at.map((p) => q.top + px(p[1], q.height)); cut(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)); }
        if (old?.length === 4) { const [a, c, d, f] = old; cut(q.left + px(f, 0), q.top + px(a, 0), c === "auto" ? q.right : q.left + px(c, 0), d === "auto" ? q.bottom : q.top + px(d, 0)); }
      }
      return [l, t, r, b].some(Number.isFinite) ? { l, t, r, b } : null;
    };
    const lookOf = (by: PageElement): Look => {
      const known = looks.get(by);
      if (known) return known;
      const s = getComputedStyle(by), get = (k: string): string => s.getPropertyValue(k).trim();
      let fade = 1, filled = false;
      for (let e: PageElement | null = by; e && e !== el; e = up(e)) if (css(e, "display") !== "contents") fade *= Number(css(e, "opacity") || 1);
      // (letters without a colour show where a background is cut to them, or by a line or a shadow. That of the element itself is its colour's to say)
      if (clear(get("-webkit-text-fill-color")) && !clear(css(el, "color")) && /^(none)?$/.test(get("text-shadow")) && !parseFloat(get("-webkit-text-stroke-width"))) for (let e: PageElement | null = by; e; e = dt.parent(e)) filled ||= /text/.test(css(e, "-webkit-background-clip") + css(e, "background-clip")); else filled = true;
      const k = /^(horizontal-tb)?$/.test(get("writing-mode")) ? scaleOf(by) : null, look = { drawn: filled && /^(visible)?$/.test(get("visibility")) && dt.visible(css(by, "display") === "contents" ? el : by) && !by.matches("details:not([open])"), fade: Math.round(fade * 1000) / 1000, room: item.cut ? null : roomOf(by), half: k === null ? Infinity : 0.35 * (parseFloat(get("font-size")) || 0) * k, block: inlineOf(by, el).at(-1) };
      looks.set(by, look);
      return look;
    };
    interface Box4 { l: number; t: number; r: number; b: number }
    interface Bit { text: string; n: PageNode; by: PageElement; why: UnseenText["parts"][number]["why"] | null; at: PageRect[]; half: number }
    /** how much of these letters is inside `room`, 0 to 1 */
    const inside = (at: readonly PageRect[], half: number, room: Box4): number => {
      let whole = 0, left = 0;
      for (const r of at) {
        const mid = (r.top + r.bottom) / 2, t = Math.max(r.top, mid - half), b = Math.min(r.bottom, mid + half);
        whole += (r.right - r.left) * (b - t);
        left += Math.max(0, Math.min(r.right, room.r) - Math.max(r.left, room.l)) * Math.max(0, Math.min(b, room.b) - Math.max(t, room.t));
      }
      return whole > 0 ? left / whole : 1;
    };
    const bitsOf = (e: PageElement): Bit[] => {
      const out: Bit[] = [];
      let k = 0;
      for (const n of Array.from(e.childNodes)) {
        const v = n.nodeType === 3 ? n.nodeValue || "" : "";
        if (n.nodeType === 1) { const c = e.children[k++]; if (c && !/^(script|style|template|noscript|svg|select|textarea)$/i.test(c.tagName)) out.push(...bitsOf(c)); }
        if (!bare(v)) continue;
        const look = lookOf(e), { room, half } = look, all = look.drawn && look.fade > 0;
        // (one by one only where a box can cut some off)
        for (const w of all && room && v.length <= LONGEST ? v.matchAll(/\S+/g) : [{ 0: v, index: 0 }]) {
          if (!bare(w[0])) continue;
          range.setStart(n, w.index); range.setEnd(n, w.index + w[0].length);
          const at = all ? Array.from(range.getClientRects()).filter((r) => r.width > 0) : [];
          out.push({ text: w[0], n, by: e, at, half, why: !at.length ? "hidden" : room && inside(at, half, room) < 0.6 ? "cut" : look.fade < 1 ? "faded" : null });
        }
      }
      return out;
    };
    const seen = (b: Bit): boolean => b.why === null || b.why === "faded", said = (list: readonly Bit[]): string => bare(list.map((b) => b.text).join(""));
    let bits: Bit[] = [];
    for (let e: PageElement | undefined = el; e; e = Array.from(e.children).find((c) => bare(c.textContent || "").includes(want))) {
      bits = bitsOf(e);
      const shown = bits.filter(seen);
      if (said(shown) === want) bits = shown;
      if (said(bits) === want) break;
    }
    const shows = bits.filter(seen);
    // (words that a layer around the text cuts off in the design too: where they are in the page's own lines, from the first of them)
    const all = bits.flatMap((b) => b.at), [top] = all.toSorted((a, b) => a.top - b.top), first = bits.find((b) => top && b.at.includes(top));
    if (item.clipped && top && first) {
      const { x, y } = item.clipped, k = scaleOf(first.by) ?? 1, l = Math.min(...all.map((r) => r.left)), r = Math.max(...all.map((q) => q.right)), high = parseFloat(css(first.by, "line-height")) * k || top.bottom - top.top;
      const x0 = item.align === "center" ? (l + r) / 2 : item.align === "right" ? r : l, y0 = (top.top + top.bottom - high) / 2, to = (o: number, v: number | null | undefined, none: number): number => (v === null || v === undefined ? none : o + v * k);
      const design = { l: to(x0, x?.[0], -Infinity), r: to(x0, x?.[1], Infinity), t: to(y0, y?.[0], -Infinity), b: to(y0, y?.[1], Infinity) };
      // (about as much of a word as in the design is no difference)
      for (const b of bits) if (b.why === "cut") { const room = looks.get(b.by)?.room, want = inside(b.at, b.half, design); if (want < 0.6 || !room || want - inside(b.at, b.half, room) < 0.25) b.why = null; }
    }
    // (one element with all the words: what fades that is around the text)
    const alone = new Set(bits.map((b) => b.by)).size === 1;
    if (said(bits) !== want || !bits.some((b) => b.why && !(alone && looks.get(b.by)?.fade !== 1))) return undefined;
    const join = (list: readonly Bit[]): string => list.map((b, i) => { const a = list[i - 1]; return (a && (a.n === b.n || looks.get(a.by)?.block !== looks.get(b.by)?.block) ? " " : "") + b.text; }).join("").replace(/\s+/g, " ").trim(), parts: UnseenText["parts"] = [];
    for (let i = 0; i < bits.length; ) {
      const b = bits[i] as Bit, fade = looks.get(b.by)?.fade;
      let j = i + 1;
      while (j < bits.length && bits[j]?.why === b.why && (b.why !== "faded" || looks.get((bits[j] as Bit).by)?.fade === fade)) j++;
      if (b.why) parts.push({ text: join(bits.slice(i, j)), why: b.why, ...(b.why === "faded" && fade !== undefined ? { opacity: fade } : {}) });
      i = j;
    }
    return { shows: join(shows), parts };
  };
  let pen: PageCanvasContext | null = null;
  /** a colour as rgb(): one the compare does not read (color(), lab()) as a canvas paints it */
  const rgba = (c: string): string | null => {
    if (/^rgba?\(/.test(c) || c === "transparent") return c;
    if (!pen) { const canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1; pen = canvas.getContext("2d", { willReadFrequently: true }); }
    if (!pen) return null;
    pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 255] = Array.from(pen.getImageData(0, 0, 1, 1).data);
    return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
  };
  /** The colour an element's letters are drawn in; null when it is no one colour. Letters that are holes for a background show that. */
  const inkOf = (by: PageElement): string | null => {
    const get = (k: string): string => css(by, k), set = get("-webkit-text-fill-color"), fill = rgba(set === "" || set === "currentcolor" ? get("color") : set);
    const alpha = fill === null || fill === "transparent" ? 0 : Number(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(fill)?.[1] ?? 1);
    if (alpha === 1) return fill;
    for (let e: PageElement | null = by; e; e = dt.parent(e)) if (/text/.test(css(e, "-webkit-background-clip") + css(e, "background-clip")))
      return alpha === 0 && /^(none)?$/.test(css(e, "background-image")) ? rgba(css(e, "background-color")) : null;
    return fill;
  };
  /** the parts of a text drawn in other colours, sizes or weights, or faded by something between them and its element, when it has more than
   *  one of them, or the design has (`always`: then with the rest of their typography) */
  const styledOf = (el: PageElement, chars: readonly Shown[], always: boolean): StyledPart[] | undefined => {
    const looks = new Map<PageElement, Omit<StyledPart, "text">>(), out: StyledPart[] = [], seen = new Set<string>(), style = dt.sizes().style;
    let filled = false, last: Omit<StyledPart, "text"> | undefined;
    for (const c of chars) {
      if (!isLetter(c)) continue;
      let look = looks.get(c.by);
      if (!look) {
        const s = style(c.by), get = (k: string): string => s.getPropertyValue(k).trim(), color = inkOf(c.by);
        filled ||= color !== rgba(get("color"));
        // (a line is as high as the highest of what the letters are in, down from their block)
        const lineAt = (e: PageElement): number => parseFloat(style(e).getPropertyValue("line-height")) || 0, own = lineAt(c.by), byFont = !Number.isFinite(parseFloat(get("line-height")));
        let fade = 1, high = own;
        for (let e: PageElement | null = c.by; always && e && e !== el && /^(inline|contents)$/.test(css(e, "display")); ) { e = dt.parent(e); if (e) high = Math.max(high, lineAt(e)); }
        for (let e: PageElement | null = c.by; e && e !== el; e = dt.parent(e)) if (css(e, "display") !== "contents") fade *= Number(css(e, "opacity") || 1);
        look = { color, size: r2(parseFloat(get("font-size")) || 0), weight: parseFloat(get("font-weight")) || 400, ...(fade < 1 ? { opacity: Math.round(fade * 1000) / 1000 } : {}),
          ...(always ? { family: get("font-family"), letterSpacing: r2(parseFloat(get("letter-spacing")) || 0), lineHeight: r2(high), ...(!byFont && high > own ? { lineOwn: r2(own) } : {}) } : {}) };
        // (`normal` is a height of the font's: not known, unless a line around it is higher than any font's)
        if (always && byFont && high < 1.6 * look.size) look.lineHeight = null;
        looks.set(c.by, look);
      }
      const part = out[out.length - 1];
      if (part && last && JSON.stringify(last) === JSON.stringify(look)) part.text += c.ch; else out.push({ text: c.ch, ...look });
      last = look;
      seen.add(JSON.stringify(look));
    }
    return seen.size > 1 || always || filled || out.some((p) => p.opacity !== undefined) ? out : undefined;
  };
  let ruler: PageCanvasContext | null = null;
  /** px that the middle of an element's letters is above their baseline, and how high its `x` is */
  const lettersOf = (e: PageElement): { middle: number; x: number } => {
    ruler ??= document.createElement("canvas").getContext("2d");
    if (!ruler) return { middle: 0, x: 0 };
    ruler.font = css(e, "font") || ["font-style", "font-weight", "font-size", "font-family"].map((k) => css(e, k)).join(" ");
    const m = ruler.measureText("x"), k = dt.sizes().of(e);
    return { middle: (((m.fontBoundingBoxAscent ?? 0) - (m.fontBoundingBoxDescent ?? 0)) / 2) * k, x: (m.actualBoundingBoxAscent ?? 0) * k };
  };
  /** How far up each of the inline elements around some letters has them, from the letters' own on: `line`, by its vertical-align, which its line box
   *  goes along with (null: only measuring tells), and `drawn`, by a `position: relative` or a translate, which moves nothing but what is drawn */
  const liftsOf = (by: PageElement): Array<{ e: PageElement; line: number | null; drawn: number }> => {
    const { style } = dt.sizes(), out: Array<{ e: PageElement; line: number | null; drawn: number }> = [];
    for (let e: PageElement | null = by; e; e = dt.parent(e)) {
      const s = style(e), get = (k: string): string => s.getPropertyValue(k).trim(), show = get("display");
      if (show === "contents") continue;
      if (!/^(inline|ruby)/.test(show)) break;
      const align = get("vertical-align"), around = dt.parent(e), size = parseFloat((around ? style(around) : s).getPropertyValue("font-size")) || 0, by100 = (parseFloat(align) / 100) * parseFloat(get("line-height"));
      const line = /^(baseline)?$/.test(align) ? 0 : align === "super" ? size / 3 + 1 : align === "sub" ? -(size / 5 + 1) : /^-?[\d.]+px$/.test(align) ? parseFloat(align) : align.endsWith("%") && Number.isFinite(by100) ? by100
        : align === "middle" && show === "inline" && around ? lettersOf(around).x / 2 - lettersOf(e).middle : null;
      const [, y = "0"] = get("translate").split(/\s+/), moved = show === "inline" ? 0 : (parseFloat(y) || 0) + (parseFloat(get("transform").split(",")[5] ?? "") || 0);
      out.push({ e, line, drawn: -((get("position") === "relative" ? parseFloat(get("top")) || 0 : 0) + moved) });
    }
    return out;
  };
  /** The rows these letters are drawn on, and from where to where the line of each is: a line holds, around the middle of its letters, the line height of
   *  every element they are in up to their block, each at that element's own baseline. `high` null: not known (`line-height: normal`, an inline box higher
   *  than its line). Letters that are raised or lowered are taken where they would be without, where the design has them, and their line boxes where the
   *  page lays them; `raised` says which they are. */
  const rowsOf = (el: PageElement, chars: readonly Shown[]): { rows: StyledRow[]; raised: RaisedPart[] } | undefined => {
    if (scaleOf(el) === null || !/^(horizontal-tb)?$/.test(css(el, "writing-mode"))) return undefined;
    const sizes = dt.sizes();
    /** the line heights around some letters: from the baseline of each run of elements that have one baseline (`up`: how far that is above the next one's) */
    interface Level { top: number; bottom: number; /** (a height of the font's: at most so much) */ most: [number, number]; up: number | null }
    interface Reach { own: number; levels: Level[]; block: boolean; /** px up from their block's baseline: by the line, and drawn only */ line: number | null; drawn: number; /** …by what is around the text's element, or that */ outer: number | null }
    const known = new Map<PageElement, Reach>();
    const reachOf = (by: PageElement): Reach => {
      const had = known.get(by);
      if (had) return had;
      const lifts = new Map(liftsOf(by).map((l) => [l.e, l])), sum = (list: ReadonlyArray<{ line: number | null; drawn: number }>): number | null => list.reduce<number | null>((n, l) => (n === null || l.line === null ? null : n + l.line), 0);
      const level = (): Level => ({ top: Infinity, bottom: -Infinity, most: [0, 0], up: 0 }), all = [...lifts.values()], outer = all.filter((l) => l.e === el || !el.contains(l.e)), out: Reach = { own: lettersOf(by).middle, levels: [], block: false, line: sum(all), drawn: all.reduce((n, l) => n + l.drawn, 0), outer: null };
      const lineOut = sum(outer);
      out.outer = lineOut === null ? null : lineOut + outer.reduce((n, l) => n + l.drawn, 0);
      let now = level();
      out.levels.push(now);
      for (let e: PageElement | null = by; e; e = dt.parent(e)) {
        const s = sizes.style(e), get = (k: string): string => s.getPropertyValue(k).trim(), show = get("display"), line = get("line-height"), inline = /^(inline|ruby)/.test(show);
        if (show === "contents") continue;
        const at = -lettersOf(e).middle, half = parseFloat(line) / 2, most = Number.isFinite(half) ? 0 : 0.8 * (parseFloat(get("font-size")) || 0);
        if (most) now.most = now.most[0] === 0 && now.most[1] === 0 ? [at - most, at + most] : [Math.min(now.most[0], at - most), Math.max(now.most[1], at + most)];
        else { now.top = Math.min(now.top, at - half); now.bottom = Math.max(now.bottom, at + half); }
        if (!inline || (e === el && show !== "inline")) { out.block = true; break; }
        // (a padding of such a box, or a line more in it)
        if (show !== "inline" && e.getBoundingClientRect().height > (parseFloat(line) || 0) + 2) now.most = [-Infinity, Infinity];
        const up = lifts.get(e)?.line ?? null;
        if (up !== 0) { now.up = up; now = level(); out.levels.push(now); }
      }
      known.set(by, out);
      return out;
    };
    interface Letter { c: Shown; n: number; mid: number; r: Reach }
    interface Row { on: Letter[]; t: number; b: number; last: PageRect }
    const lifted = chars.some((c) => { const r = isLetter(c) ? reachOf(c.by) : null; return r !== null && (r.levels.length > 1 || r.drawn !== 0); }), rows: Row[] = [], raised: Array<RaisedPart & { to: number }> = [];
    for (const c of chars) {
      // (the other half of an emoji)
      if (lifted && /^[\udc00-\udfff]$/.test(c.ch)) { const half = rows[rows.length - 1]?.on.at(-1); if (half) half.n++; continue; }
      if (!isLetter(c) || !c.n || /^[\u200b-\u200f\u2060\ufeff\u00ad\udc00-\udfff]$/.test(c.ch)) continue;
      const [q] = boxes([c]), last = rows[rows.length - 1];
      // (half an emoji, or a letter drawn with the one before it, has no box of its own)
      if (!q) { const run = last?.on[last.on.length - 1]; if (!run) return undefined; run.n++; continue; }
      // (where it would be if nothing raised it)
      const r = reachOf(c.by), lift = r.drawn + (r.line ?? 0), t = q.top + lift, b = q.bottom + lift, mid = (t + b) / 2, low = b - t < (last ? last.b - last.t : 0);
      // (on the same row as the letter before: the middle of the lower of the two is beside the other; where nobody knows how far one of them is raised, it
      // goes on where that one ends)
      const same = last !== undefined && (r.line === null || last.on.at(-1)?.r.line === null ? (/[\u0590-\u08ff\ufb1d-\ufefc]/.test(c.ch) ? q.right <= last.last.left + 2 : q.left >= last.last.right - 2)
        : low ? mid > last.t && mid < last.b : (last.t + last.b) / 2 > t && (last.t + last.b) / 2 < b);
      const row: Row = same ? last : { on: [], t, b, last: q };
      if (!same) rows.push(row);
      row.on.push({ c, n: 1, mid: (q.top + q.bottom) / 2, r });
      row.last = q;
      if (!low && r.line !== null) { row.t = t; row.b = b; }
    }
    let from = 0;
    const read = rows.map(({ on }): StyledRow => {
      /** where the line has these letters' baseline: without what moves only what is drawn */
      const laid = ({ mid, r }: Letter): number => mid + r.own + r.drawn;
      // the baseline of the row's block: that of a letter nothing raises, else by how far the CSS says that it does
      const plain = on.find(({ r }) => r.levels.length === 1), told = plain ?? on.find(({ r }) => r.line !== null), base = told ? laid(told) + (told.r.line ?? 0) : null;
      const at: StyledRow["at"] = [], first = on[0];
      let top = Infinity, bottom = -Infinity, most: [number, number] = [0, 0], block = false, zero: number | null = null, by: PageElement | undefined;
      const unknown = (): void => { most = [-Infinity, Infinity]; };
      for (const l of on) {
        const { r, mid } = l, lifted = r.levels.length > 1 || r.drawn !== 0, up = base === null ? null : base - mid - r.own, line = lifted && up !== null ? mid + up : mid;
        zero ??= line;
        const off = r2(line - zero), run = at[at.length - 1], [own] = r.levels;
        if (run && run[1] === off && by === l.c.by) run[0] += l.n; else at.push([l.n, off]);
        by = l.c.by;
        block ||= r.block;
        if (lifted && up !== null && r.outer !== null && Math.abs(up - r.outer) > 1) {
          const last = raised[raised.length - 1], px = r2(up - r.outer), moves = r.levels.length > 1;
          if (last && last.to === from && Math.abs(last.up - px) < 0.1) { last.text += l.c.ch; last.to += l.n; } else raised.push({ text: l.c.ch, from, to: from + l.n, up: px, ...(moves ? { line: true as const } : {}) });
        }
        from += l.n;
        if (!own || !first || base === null) { unknown(); continue; }
        // (something else moves it)
        if (r.levels.length === 1 && Math.abs(laid(l) - base) > 2) unknown();
        let y: number | null = laid(l) - zero;
        for (const [i, v] of r.levels.entries()) {
          if (y === null) { unknown(); break; }
          top = Math.min(top, y + v.top); bottom = Math.max(bottom, y + v.bottom);
          if (v.most[0] || v.most[1]) most = [Math.min(most[0], y + v.most[0]), Math.max(most[1], y + v.most[1])];
          // (the last but one is on the block's own baseline)
          y = i + 2 === r.levels.length ? base - zero : v.up === null ? null : y + v.up;
        }
      }
      return { at, high: block && top < bottom && most[0] >= top && most[1] <= bottom ? [r2(top), r2(bottom)] : null };
    });
    // (a text raised as a whole is only somewhere else)
    const whole = raised.reduce((n, p) => n + p.to - p.from, 0) === from && raised.every((p) => Math.abs(p.up - (raised[0]?.up ?? 0)) < 0.5);
    return { rows: read, raised: whole ? [] : raised.map(({ to: _to, ...p }) => p) };
  };
  return input.items.map((item): LinesRead => {
    const el = dt.find(item.path);
    if (!el) return { lines: null };
    const inBlocks = blockLines(el, item.words), lines = linesOf(item, el, inBlocks), wordSpacing = wordSpacingOf(el, item);
    // the characters, when the letters are the design's and not too many
    const all = dt.controlText(el) !== null || lines?.unread || inBlocks === "turned" ? null : inBlocks ? inBlocks.chars : wordsFrom(el, flat(item.words))?.all, chars = !all || all.length > LONGEST ? null : inBlocks ? all : collapsed(all);
    const gaps = !chars || !/^(horizontal-tb)?$/.test(css(el, "writing-mode")) ? [] : apartOf(chars, item.words).filter((g) => g.want.length === g.have.length && !near(g)).toSorted((a, b) => Math.abs(b.off) - Math.abs(a.off)).slice(0, 5).map((g): WordGap => ({ words: g.text, off: r2(g.off) }));
    // (how letters look is told also where their lines are not read: words in one block of their own, turned ones)
    const inAny = chars || dt.controlText(el) !== null ? null : (read(el, false, true) ?? []).filter(isLetter).filter((c) => c.ch !== EDGE), bare = (t: string): string => flat(t).replace(/ /g, "");
    const letters = chars ?? (inAny && inAny.length <= LONGEST && bare(wordsOf(inAny)) === bare(item.words) ? inAny : null);
    const styled = letters ? styledOf(el, letters, item.runs === true) : undefined, lifted = letters && [...new Set(letters.map((c) => c.by))].some((e) => liftsOf(e).some((l) => l.line !== 0 || l.drawn !== 0)), laid = letters && (item.heights || lifted) ? rowsOf(el, letters) : undefined, rows = item.heights ? laid?.rows : undefined, raised = laid?.raised, unseen = unseenOf(el, item);
    // (marked as dt.shownText marks it)
    const text = inBlocks === null || inBlocks === "turned" || lines?.unread ? undefined : dt.showSpaces(inBlocks.chars.map((c) => (c.ch === OBJECT ? "" : c.ch === "\n" ? "\uFDD0" : c.ch === "\t" ? "\uFDD2" : c.ch === " " ? "\uFDD1" : c.ch)).join(""), getComputedStyle(el));
    return { lines, ...(text !== undefined ? { text } : {}), ...(gaps.length ? { gaps } : {}), ...(styled ? { styled } : {}), ...(rows?.length ? { rows } : {}), ...(raised?.length ? { raised } : {}), ...(unseen ? { unseen } : {}), ...(wordSpacing ? { wordSpacing } : {}) };
  });
}

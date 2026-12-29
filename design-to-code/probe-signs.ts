// probe-signs.ts — verify-probe: how wide a text with signs its font does not hold (a star, an arrow, an emoji) is when only those are drawn
// otherwise than in the design. Which font draws such a sign is up to the machine, and Figma's is not the browser's; everything else in the
// text is the page's own doing. So the design's text is set once more, hidden, in the design's sizes, weights and letter spacing with the page's
// fonts, and measured: a page that is as wide (`as`) differs from the design in those signs at most, and by no more than another font can
// draw them wider or narrower (`from`, `to`). verify-compare.ts signsMake judges by it.
import type { Page } from "playwright";
import type { PageDocument, PageElement, PageNode, PageStyle, PageWindow } from "./page-dom.ts";
import { platformFonts } from "./probe-fonts.ts";
import type { OtherFont, VerifySpec } from "./types.ts";
import { ifDefined } from "../bridge/src/json-util.ts";

declare const document: PageDocument;
declare const window: PageWindow;
declare function getComputedStyle(el: PageElement): PageStyle;

/** How wide a font draws a sign, in shares of its size. Read from the 400-odd font files of macOS and from Noto, DejaVu and the like on Linux, without the few beyond that are
 *  display and mathematical fonts, which no machine falls back to: symbols .4 (a narrow arrow) to 1.2, an emoji .6 (the ones a monospaced font has) to
 *  1.25, and up to 1.4 for Windows, which was not read. Some symbols are an emoji in another font. A dash, a dot or a quote is .1 to 1. */
const REACH: ReadonlyArray<readonly [RegExp, readonly [number, number]]> = [[/^\p{Emoji_Presentation}|\ufe0f/u, [0.6, 1.4]], [/^\p{Extended_Pictographic}/u, [0.4, 1.4]], [/^\p{S}/u, [0.4, 1.2]]];
const reachOf = (sign: string): readonly [number, number] => REACH.find(([re]) => re.test(sign))?.[1] ?? [0.1, 1];

export interface SetItem { path: string; /** the text's lines, each in its parts */ parts: Array<{ text: string; size: number; weight?: number; spacing: number; family?: string }>;
  /** the first family of the page's stack, where a part has none of its own */ family: string; room?: number; indents?: readonly number[]; case?: string;
  /** the design has slanted letters ("slant") or font features (true, with the slant): the page's are taken as they are */ ownFace?: true | "slant" }
/** a sign: which of the ones to look up it is drawn as, its size, and how wide it is */
interface SetSign { nth: number; size: number; w: number }
export interface SetText { rows: Array<{ w: number; signs: SetSign[] }>; /** each sign to look up */ signs: Array<{ nth: number; text: string }> }

/** In the page: each text set as the design has it, in an element of the probe's own that nobody sees and that stays (unsetTexts takes it away). The page's
 *  CSS does not reach what is in it (a shadow root), its web fonts do. null: not measured, as the page's letters are not the design's, or its scripts have
 *  replaced something this needs. SELF-CONTAINED but for window.__dt. */
export function setTexts(items: SetItem[]): Array<SetText | null> {
  try {
    const dt = window.__dt, host = document.createElement("dt-set"), root = host.attachShadow({ mode: "closed" });
    const put = (e: PageElement, style: Readonly<Record<string, string>>): PageElement => { for (const [k, v] of Object.entries(style)) e.style.setProperty(k, v, "important"); return e; };
    // (a page's `*::first-letter` is for the first letters of any block, also of those in it: this is none)
    put(host, { all: "initial", display: "flex", position: "absolute", top: "0", left: "0", visibility: "hidden" });
    const all = put(document.createElement("div"), { all: "initial", display: "block", visibility: "hidden" }), first = (stack: string): string => /^\s*("[^"]*"|'[^']*'|[^,]*)/.exec(stack)?.[1]?.replace(/["']/g, "").trim().toLowerCase() ?? "";
    let nth = 0;
    // (all are made first, and then laid out at once)
    const made = items.map((item): { pieces: PageElement[][]; signs: SetText["signs"]; signOf: Map<PageElement, SetSign>; spacingOf: Map<PageElement, number> } | null => {
      const el = dt.find(item.path);
      if (!el) return null;
      // the element each of the page's letters is in
      const by: Array<{ ch: string; e: PageElement }> = [];
      const walk = (e: PageElement): void => {
        let i = 0;
        for (const n of Array.from(e.childNodes)) {
          if (n.nodeType === 3) for (const ch of (n.nodeValue || "").replace(/\s+/g, "")) by.push({ ch: ch.toLowerCase(), e });
          const c = n.nodeType === 1 ? e.children[i++] : undefined;
          if (c && !/^(script|style|template|noscript|svg)$/i.test(c.tagName) && getComputedStyle(c).getPropertyValue("display").trim() !== "none") walk(c);
        }
      };
      walk(el);
      const bare = (t: string): string => t.replace(/\s+/g, "").toLowerCase();
      if (!by.length || by.map((b) => b.ch).join("") !== bare(item.parts.map((p) => p.text).join(""))) return null;
      const box = put(document.createElement("div"), { all: "initial", display: "block", "white-space": "pre-wrap", "line-height": "3", width: item.room === undefined ? "max-content" : `${item.room}px` });
      all.append(box);
      const signs: SetText["signs"] = [], signOf = new Map<PageElement, SetSign>(), spacingOf = new Map<PageElement, number>(), known = new Map<string, number>();
      const pieces: PageElement[][] = [];
      const newLine = (): void => { pieces.push([]); };
      newLine();
      let at = 0;
      for (const p of item.parts) for (const [i, line] of p.text.split("\n").entries()) {
        if (i) newLine();
        let last: { e: PageElement; of: PageElement; text: string } | null = null;
        for (const { segment: g } of new Intl.Segmenter().segment(line)) {
          const e = by[Math.min(at, by.length - 1)]?.e ?? el, sign = !/[\p{L}\p{N}\s\x21-\x7e]/u.test(g);
          at += Array.from(g.replace(/\s+/g, "")).length;
          if (last && !sign && (last.of === e || !g.trim())) { last.text += g; last.e.textContent = last.text; continue; }
          const s = getComputedStyle(e), get = (key: string): string => s.getPropertyValue(key).trim(), stack = get("font-family"), own = p.family ?? item.family;
          const family = first(stack) === first(own) ? stack : `${p.family === undefined ? own : JSON.stringify(p.family)}, ${stack}`, weight = String(p.weight ?? get("font-weight"));
          const span = put(document.createElement("span"), { all: "initial", "white-space": "inherit", "line-height": "inherit", "font-family": family, "font-size": `${p.size}px`, "font-weight": weight, "letter-spacing": `${p.spacing}px`, "text-transform": item.case ?? "none", "text-rendering": get("text-rendering") || "auto", "-webkit-locale": get("-webkit-locale") || "auto",
            ...(item.ownFace ? { "font-style": get("font-style") } : {}), ...(item.ownFace === true ? { "font-variant": get("font-variant"), "font-feature-settings": get("font-feature-settings") } : {}) });
          span.textContent = g;
          spacingOf.set(span, p.spacing);
          pieces[pieces.length - 1]?.push(span);
          last = sign ? null : { e: span, of: e, text: g };
          if (!sign) continue;
          const key = JSON.stringify([g, family, weight]);
          let n = known.get(key);
          if (n === undefined) { known.set(key, n = nth++); signs.push({ nth: n, text: g }); span.setAttribute("n", String(n)); }
          signOf.set(span, { nth: n, size: p.size, w: 0 });
        }
      }
      for (const [i, spans] of pieces.entries()) {
        const line = put(document.createElement("div"), { all: "initial", display: "block", "white-space": "inherit", "line-height": "inherit", "text-indent": `${item.indents?.[i] ?? 0}px` });
        for (const s of spans) line.append(s);
        box.append(line);
      }
      return { pieces, signs, signOf, spacingOf };
    });
    root.append(all);
    // (at the end: a path to an element counts those before it)
    document.documentElement.append(host);
    const k = host.currentCSSZoom || 1;
    return made.map((text): SetText | null => {
      if (!text) return null;
      const { pieces, signs, signOf, spacingOf } = text;
      interface Row { l: number; r: number; bottom: number; signs: SetSign[] }
      const rows: Row[] = [], range = document.createRange();
      for (const spans of pieces) {
        let row: Row | null = null;
        for (const span of spans) {
          const n: PageNode | undefined = span.childNodes[0], spacing = spacingOf.get(span) ?? 0, sign = signOf.get(span);
          if (!n) continue;
          for (const w of (n.nodeValue || "").matchAll(/\S+/g)) {
            range.setStart(n, w.index); range.setEnd(n, w.index + w[0].length);
            for (const q of Array.from(range.getClientRects())) {
              if (q.width <= 0) continue;
              const right = q.right / k - spacing;
              if (!row || (q.top + q.bottom) / 2 > row.bottom) rows.push(row = { l: q.left / k, r: right, bottom: q.bottom, signs: [] });
              row.l = Math.min(row.l, q.left / k); row.r = Math.max(row.r, right); row.bottom = Math.max(row.bottom, q.bottom);
              if (sign) row.signs.push({ ...sign, w: q.width / k - spacing });
            }
          }
        }
      }
      // (an indented line starts further in than the others: its room is part of how wide they are together)
      const left = Math.min(...rows.map((r) => r.l));
      return rows.length ? { rows: rows.map((r) => ({ w: r.r - left, signs: r.signs })), signs } : null;
    });
  } catch { return items.map(() => null); }
}
/** In the page: takes what setTexts left away. SELF-CONTAINED. */
export function unsetTexts(): void { try { for (const e of Array.from(document.querySelectorAll("dt-set"))) e.remove(); } catch { /* the page has replaced one of these: what is left is unseen, and moves nothing */ } }

/** What the signs that another font (`family`) draws, the `foreign` ones, can make of a text set as designed; null: none of them is on a line that can set its width */
export function reachOfSigns(set: SetText, foreign: ReadonlySet<number>, family: string): OtherFont | null {
  const text = new Map(set.signs.map((s) => [s.nth, s.text])), r2 = (v: number): number => Math.round(v * 100) / 100;
  const rows = set.rows.map((r) => {
    const signs = r.signs.filter((s) => foreign.has(s.nth)), by = (i: 0 | 1): number => signs.reduce((sum, s) => sum + (i ? Math.max : Math.min)(0, reachOf(text.get(s.nth) ?? "")[i] * s.size - s.w), 0);
    return { w: r.w, from: r.w + by(0), to: r.w + by(1), signs: signs.length };
  });
  // (the design's widest line can be another than the page's)
  const from = Math.max(...rows.map((r) => r.from)), signs = Math.max(...rows.filter((r) => r.to >= from).map((r) => r.signs));
  return signs > 0 ? { family, signs, as: r2(Math.max(...rows.map((r) => r.w))), from: r2(from), to: r2(Math.max(...rows.map((r) => r.to))) } : null;
}

/** A text's letters as the design has them, for setTexts; null: the design does not say how large they are, or a list's markers are among them */
function setItem(spec: VerifySpec, path: string, family: string): SetItem | null {
  const parts = (spec.runs ?? [{ text: spec.text ?? "" }]).map((r) => ({ text: r.text.replace(/\r\n?|[\u2028\u2029]/g, "\n"), size: r.size ?? (spec.runs ? undefined : spec.fontSize), ...((r.weight ?? spec.fontWeight) === undefined ? {} : { weight: r.weight ?? spec.fontWeight }), spacing: r.letterSpacing ?? spec.letterSpacing ?? 0, ...(r.family === undefined ? {} : { family: r.family }) }));
  if (spec.list || !parts.every((p): p is typeof p & { size: number } => p.size !== undefined) || parts.reduce((s, p) => s + p.text.length, 0) > 5000) return null;
  return { path, parts, family, ...(spec.lineRoom === undefined ? {} : { room: spec.lineRoom }), ...(spec.lineIndents ? { indents: spec.lineIndents } : {}), ...(spec.textCase ? { case: { upper: "uppercase", lower: "lowercase", title: "capitalize" }[spec.textCase] } : {}), ...ifDefined("ownFace", spec.ownFace) };
}
/** For each text, some of whose signs `families` draw and its own font does not: what those can make of its width. null: nothing that is known */
export async function signsOf(page: Page, texts: ReadonlyArray<{ spec: VerifySpec; path: string; stack: string; families: readonly string[] }>): Promise<Array<OtherFont | null>> {
  const items = texts.map((t) => setItem(t.spec, t.path, t.stack)), asked = items.filter((i) => i !== null);
  if (!asked.length) return texts.map(() => null);
  try {
    const set = await page.evaluate(setTexts, asked), all = set.flatMap((s) => s?.signs ?? []), pathOf = (nth: number): string => `[n="${nth}"]`;
    const drawn = await platformFonts(page.context(), page, all.map((s) => pathOf(s.nth)), "dt-set:last-of-type");
    let at = 0;
    return texts.map((t, i) => {
      const read = items[i] ? set[at++] : null, by = (nth: number): string[] => (drawn.get(pathOf(nth)) ?? []).map((d) => d.familyName);
      if (!read) return null;
      const foreign = read.signs.filter((s) => by(s.nth).some((f) => t.families.includes(f))).map((s) => s.nth);
      return reachOfSigns(read, new Set(foreign), [...new Set(foreign.flatMap(by))].join(", "));
    });
  } finally {
    await page.evaluate(unsetTexts);
  }
}

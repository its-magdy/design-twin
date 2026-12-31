// probe-runs.ts — a capture check only (verify-probe --tags; capture-verify.ts): the texts of a captured screen that are no
// element of their own on the page.
//
// Text beside a block, an icon or a float is drawn by the element around it, which the capture writes as a frame with a TEXT
// for each run of it (a float beside only some of its lines divides it further; a list item's marker, a letter that floats
// are runs too). The page map names such a TEXT by its element and which of that element's runs it is, and the walk that
// found the runs for the capture (probe-capture.ts walkCapture) finds them again here: the characters, the box of their
// Range and the style of each part, as the page draws them now. Never looked for by their words.
import { fadedColor, parseCssColor } from "./color.ts";
import { normText } from "./probe-match.ts";
import { spacedParts, spacesOf, withHyphen } from "./text-spacing.ts";
import { backgroundsOf, isGradientLayer, onCanvas, placedGradient, ringOf, shadowsOf, spreadBy, strokeRoom, textShadowsOf } from "./css-paint.ts";
import type { InlineBox, WalkEl, WalkOutput, WalkRun } from "./probe-capture.ts";
import type { PageDocument, PageWindow } from "./page-dom.ts";
import type { MeasuredNode, TextPart, WalkCount } from "./types.ts";

declare const document: PageDocument;
declare const window: PageWindow;

/** A TEXT that is part of what an element says: its `run`-th run of text, or (absent) all of it, in a frame that is the
 *  element's too. */
export interface TextOf { path: string; run?: number;
  /** no text but a box behind words: which of the boxes (one a line) this inline element draws */
  box?: number }
/** …of one layer of the written screen. */
export interface TextTag extends TextOf { nodeId: string }

/** The runs of text the capture's walk found, by their element's path, in order. */
export function runsByPath(root: WalkEl | null): Map<string, WalkRun[]> {
  const out = new Map<string, WalkRun[]>();
  const walk = (e: WalkEl): void => {
    const runs = e.children.filter((c): c is WalkRun => c.kind === "run");
    if (runs.length) out.set(e.path, runs);
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  if (root) walk(root);
  return out;
}

/** Where the first line of each element that is one text starts, page coordinates, when its words are not all as high (the walk
 *  works that out for the capture). */
export function mixedTops(root: WalkEl | null): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (e: WalkEl): void => { if (e.text?.styles?.box) out.set(e.path, e.text.styles.box.y); for (const c of e.children) if (c.kind === "el") walk(c); };
  if (root) walk(root);
  return out;
}
/** The texts of the walk that are an element's whole, by its path. */
export function textsByPath(root: WalkEl | null): Map<string, NonNullable<WalkEl["text"]>> {
  const out = new Map<string, NonNullable<WalkEl["text"]>>();
  const walk = (e: WalkEl): void => { if (e.text) out.set(e.path, e.text); for (const c of e.children) if (c.kind === "el") walk(c); };
  if (root) walk(root);
  return out;
}
/** What the page draws behind words inside its texts, by the inline element that draws it, a box for each of its lines. */
export function boxesByPath(root: WalkEl | null): Map<string, InlineBox[]> {
  const out = new Map<string, InlineBox[]>();
  const add = (list: InlineBox[] | undefined): void => { for (const b of list ?? []) out.set(b.path, [...(out.get(b.path) ?? []), b]); };
  const walk = (e: WalkEl): void => { add(e.text?.paints); for (const c of e.children) if (c.kind === "el") walk(c); else add(c.paints); };
  if (root) walk(root);
  return out;
}
/** The elements of the walk, by path. */
export function elsByPath(root: WalkEl | null): Map<string, WalkEl> {
  const out = new Map<string, WalkEl>();
  const walk = (e: WalkEl): void => { out.set(e.path, e); for (const c of e.children) if (c.kind === "el") walk(c); };
  if (root) walk(root);
  return out;
}
type Styles = NonNullable<MeasuredNode["styles"]>;
/** A text's own shadows, as the capture writes them: of the run it is, else of the element (`e`) that is it. Its words have
 *  several: none are said, as none are written. */
export function putShade(styles: Styles, run: WalkRun | undefined, e: WalkEl | undefined): void {
  if (!run && !e?.text && !e?.control) return;
  const { value, fade } = run ?? e?.text ? shadeOf(run ?? e?.text ?? {}) : controlShade(e);
  if (value !== null) styles.shadows = textShadowsOf(value, fade).effects; else styles.shadowsMixed = true;
}
/** The text-shadow of a text of the walk (null: its words have several), and how much of it an opacity on its words leaves. */
export const shadeOf = (t: { textShadow?: string | null; textFade?: number }): { value: string | null | undefined; fade: number } => ({ value: t.textShadow, fade: t.textFade ?? 1 });
/** …of the words a control shows: its placeholder's are that rule's. */
export const controlShade = (e: WalkEl | undefined): { value: string | null | undefined; fade: number } => { const hint = e?.control?.hint; return hint ? { value: hint.textShadow, fade: hint.opacity } : { value: e?.textShadow, fade: 1 }; };
/** The shadows and gradients of the element at `path` (`e`), as the capture writes them on its layer (capture-page.ts convert,
 *  capture-spec.ts look). `shot`: its layer is a picture of it, which has its gradients and inset shadows in it. `fit`: its shadows
 *  were written with their spread fitted to its border or ring (css-paint.ts spreadBy). */
export function putPaints(node: MeasuredNode, w: WalkOutput, path: string, e: WalkEl | undefined, { shot, fit }: { shot: boolean; fit: boolean }): void {
  const styles = node.styles;
  if (!styles) return;
  const c = w.canvas, page = path === w.htmlPath, body = path === w.bodyPath && w.root?.path === path;
  const back = page ? (c?.from === "html" ? c.backgrounds && backgroundsOf(c.backgrounds, w.root?.rect ?? c.html, c.html) : c && w.root?.backgrounds && backgroundsOf(onCanvas(w.root.backgrounds, c.edges), w.root.rect, c.html))
    : body && c ? (c.from === "html" && e?.backgrounds ? backgroundsOf(e.backgrounds, c.body) : undefined) : e?.backgrounds && backgroundsOf(e.backgrounds, e.rect);
  if (!page && !e) return;
  const box = page ? w.root?.rect : body && c ? c.body : e?.rect, layers = (back?.layers ?? []).filter(isGradientLayer).reverse();
  if (!shot && box) styles.gradients = layers.flatMap((g) => placedGradient(g, box) ?? []);
  // (the page's colour under its own gradient, or under that of the --root element, is the capture's: no one colour shows there)
  if (layers.length && back && !back.lost.length && back.layers.length === layers.length && w.ground !== undefined && (page || path === w.root?.path) && styles.backgroundColor === null) {
    styles.backgroundColor = w.ground;
    if (node.unmeasured) { delete node.unmeasured.backgroundColor; if (!Object.keys(node.unmeasured).length) delete node.unmeasured; }
  }
  if (page || !e) { styles.shadows = []; return; }
  const widths = (styles.borderWidths ?? []).map((v) => v ?? 0), border = typeof styles.borderColor === "string" && widths.length === 4 ? { widths, color: styles.borderColor, from: styles.strokeFrom ?? "", align: styles.strokeAlign ?? "outside" } : null;
  // (the shadow of a box that paints nothing is not written)
  const filled = shot || e.media !== null || layers.length > 0 || e.backgroundImages.length > 0 || (parseCssColor(styles.backgroundColor)?.a ?? 0) > 0;
  const shadows = filled ? shadowsOf(e.boxShadow, shot ? null : ringOf(border)).effects.filter((s) => s.type === "drop_shadow" || !(shot || e.media)) : [];
  styles.shadows = fit ? spreadBy(shadows, strokeRoom(border, e.insetBorder)) : shadows;
}
/** What a walk counted (the capture's page map keeps it, and its check counts again). */
export function walkCount(w: WalkOutput): WalkCount {
  const draws: Record<string, number> = {}, add = (k: string): void => { draws[k] = (draws[k] ?? 0) + 1; };
  let texts = 0;
  // (0 too: a map without it is from before they were counted)
  draws["inline-box"] = 0;
  const boxes = (list: InlineBox[] | undefined): void => { for (const b of list ?? []) { if (b.background !== null || b.widths.some((v) => v > 0)) add("inline-box"); b.lost?.forEach(add); } };
  const walk = (e: WalkEl): void => {
    e.dropped.forEach(add);
    e.approximated?.forEach(add);
    if (e.backgroundImages.length) add("background-picture");
    texts += (e.text ? 1 : 0) + e.children.filter((c) => c.kind === "run").length;
    if (e.text?.mixed) add("mixed-inline");
    boxes(e.text?.paints);
    for (const c of e.children) if (c.kind === "el") walk(c); else { if (c.mixed) add("mixed-inline"); boxes(c.paints); }
  };
  if (w.root) walk(w.root);
  return { elements: w.elements, texts, draws };
}

/** Whose style a run's characters have when no inline element of it says otherwise: a marker's is its item's. */
export const runOwner = (of: TextOf, run: WalkRun): string => run.marker?.of ?? of.path;

/** A letter and the font it is drawn in (the CSS `font` shorthand). */
export interface EdgeLetter { ch: string; font: string }
/** In the page: how far into its advance each letter's ink starts, and how far before its end it stops. SELF-CONTAINED. */
export function sideBearings(letters: EdgeLetter[]): Array<{ start: number; end: number }> {
  const pen = document.createElement("canvas").getContext("2d");
  return letters.map(({ ch, font }) => {
    if (!pen) return { start: 0, end: 0 };
    pen.font = font;
    const m = pen.measureText(ch);
    return { start: -(m.actualBoundingBoxLeft ?? 0), end: m.width - (m.actualBoundingBoxRight ?? m.width) };
  });
}

/** A text-transform as Figma's text case. */
export const caseOf = (transform: string): string => ({ uppercase: "upper", lowercase: "lower", capitalize: "title" })[transform] ?? "";

type Part = TextPart & { path?: string };
/** What of a text partsOf reads. */
type Styled = Pick<WalkRun, "text" | "lines"> & Partial<Pick<WalkRun, "styles" | "space" | "marker" | "own" | "rect" | "hyphen" | "fit">>;
/** The room between a text's words, as measured between them where it can be (WalkSpace.seen), and how far its paragraphs start in, from where its
 *  box does. */
export function spacingOf(run: Styled, own: Part): Pick<NonNullable<MeasuredNode["styles"]>, "spaces" | "indent"> {
  const { space, rect, text } = run, off = space?.from === undefined || !rect || run.lines <= 1 ? 0 : Math.max(0, rect.x - space.from), left = (v: number): number => Math.round(Math.max(0, v - off) * 100) / 100;
  const more = (space?.indents ?? []).flatMap(([at, by]): Array<[number, number]> => (at > 0 ? [[text.slice(0, at).split("\n").length - 1, left(by)]] : []));
  return { spaces: space?.seen ?? onLines(spacesOf(cutParts(run, own)), run), indent: { px: left(space?.indent ?? space?.indents?.find(([at]) => at === 0)?.[1] ?? 0), ...(more.length ? { more } : {}), ...(run.lines <= 1 ? { oneLine: true as const } : {}) } };
}
/** …null where the page wraps: what stands there is no room between two words. */
function onLines(spaces: Array<number | null>, run: Styled): Array<number | null> {
  const starts = new Set((run.fit?.lines ?? []).slice(1).map(([n]) => n));
  if (!starts.size || run.fit?.chars !== run.text.replace(/[ \t\n\r\f]+/g, "").length) return spaces;
  let n = 0;
  const words = run.text.trim().split(/\s+/);
  return spaces.map((v, i) => { n += words[i]?.length ?? 0; return starts.has(n) ? null : v; });
}
/** The spacing after the last letter of a text, which its box on the page has, and its ink has not. */
function lastSpacing(run: Styled, parts: readonly Part[]): number {
  const last = parts[parts.length - 1]?.letterSpacing ?? 0, gap = run.space?.gaps?.find(([i]) => i === run.text.trimEnd().length - 1)?.[1] ?? 0;
  return last - gap;
}
/** A row measured on an element that is one text, where the page draws some of it in a way its own elements do not say: a first
 *  letter or line by a rule, room between its words. The walk's parts are what the capture wrote. `mine`: the element's own style, when all
 *  its words are in inline elements (what stands in it unstyled, a word in one of its own look, is not in the first one's). */
export function asDrawnText(node: MeasuredNode, text: NonNullable<WalkEl["text"]>, path: string, frame: { x: number; y: number }, mine?: Part): void {
  const tb = node.styles?.textBox;
  if (tb && text.drawn !== undefined && typeof tb.x === "number" && typeof tb.w === "number") {
    // (words that do not show stood before or after these: the white space beside them is not theirs)
    const r2 = (v: number): number => Math.round(v * 100) / 100, by = text.rect.x - frame.x - tb.x, less = tb.w - text.rect.w;
    if (by > 0.05 || less > 0.05) { if (tb.ink) tb.ink = { x: r2(tb.ink.x + by), w: r2(tb.ink.w - less) }; tb.x = r2(tb.x + by); tb.w = r2(text.rect.w); }
  }
  // (a line that starts before the others: the layer is where those are)
  if (tb && text.space?.outer && typeof tb.x === "number") tb.x = Math.round((text.space.outer.x - frame.x) * 100) / 100;
  const s = node.styles, own = s?.parts?.find((p) => p.path === path) ?? mine ?? s?.parts?.[0];
  if (!s || !own) return;
  const words = text.styles ? text.styles.parts.map((p) => p.text).join("") : text.drawn ?? (typeof s.text === "string" ? s.text : s.parts?.map((p) => p.text).join("") ?? ""), run: Styled = { ...text, text: words };
  Object.assign(s, spacingOf(run, own));
  if (!text.styles?.fonts.some((f) => f.rule || f.wordSpacing || f.opacity !== undefined) && !text.space?.gaps && !text.space?.words && !text.space?.indents && !text.space?.highs) return;
  s.parts = partsOf(run, own);
  const first = s.parts[0], um = node.unmeasured ?? {};
  if (!first) return;
  const lead = { color: first.color, fontSize: first.size, fontWeight: first.weight, fontFamily: first.family, lineHeight: first.lineHeight, letterSpacing: first.letterSpacing };
  for (const [k, v] of Object.entries(lead)) if (v !== undefined && v !== null) { Object.assign(s, { [k]: v }); delete um[k]; }
  if (first.case !== undefined) s.textTransform = ({ upper: "uppercase", lower: "lowercase", title: "capitalize" } as Record<string, string>)[first.case] ?? "none";
}

/** A run's characters by style. `own`: the style of the element it is a run of (its row's one part, measured with
 *  MeasureItem.element). */
export function partsOf(run: Styled, own: Part): Part[] {
  if (run.marker) return [{ ...own, text: run.text, color: run.marker.color || own.color || null, decoration: "", case: "" }];
  const parts = cutParts(run, own).filter((p) => p.text.trim() !== ""), last = parts[parts.length - 1];
  return run.hyphen && last ? [...parts.slice(0, -1), { ...last, text: withHyphen(last.text) }] : parts;
}
/** …its white space too, each with the room after it as letter spacing, as the capture writes it. */
function cutParts(run: Styled, element: Part): Part[] {
  // (its font is asked of the element whose own characters these are: a block beside them has the text's element for its own)
  const mine = run.styles ? run.styles.own[0] : run.own?.[0], own: Part = mine === undefined ? element : { ...element, path: mine };
  const st = run.styles, ruled = st?.fonts.some((f) => f.rule) ? { ruled: true as const } : {};
  const all = (st?.parts ?? [{ text: run.text }]).map((p: { text: string; font?: number }): Part & { wordSpacing?: number } => {
    const f = p.font === undefined ? undefined : st?.fonts[p.font];
    if (!f) return { ...own, ...ruled, text: p.text, wordSpacing: run.space?.words ?? 0 };
    // (a floating first letter is styled by a rule, no element: `paths` is empty. In its element's font it is drawn as that is;
    // in one of its own, by the font it asks for, as the capture writes it)
    const at = f.paths[0] ?? (f.face && !(f.rule && f.family === own.family) ? undefined : own.path);
    return { wordSpacing: f.wordSpacing ?? 0, ...ruled, text: p.text, color: fadedColor(f.color, f.opacity), size: f.size, weight: f.weight, italic: /italic|oblique/.test(f.style), decoration: f.decoration, family: f.family, letterSpacing: f.letterSpacing, ...(f.lineHeight !== null ? { lineHeight: f.lineHeight } : {}), case: caseOf(f.transform), ...(at !== undefined ? { path: at } : {}) };
  });
  // (without the characters that do not show: they are the capture's)
  const { joins: _joins, ...space } = run.space ?? {};
  return spacedParts(all.map((p) => ({ text: p.text, font: p })), space, own).map(({ text, font }) => { const { wordSpacing: _w, ...p } = { wordSpacing: 0, ...(font ?? own) }; return { ...p, text }; });
}

/** The letters a run's box starts and ends with, each in the font it is drawn in. */
export function edgeLetters(run: WalkRun, parts: readonly TextPart[]): [EdgeLetter, EdgeLetter] | null {
  const first = parts[0], last = parts[parts.length - 1];
  if (!first || !last) return null;
  const cased = (p: TextPart, ch: string): string => { const t = run.styles?.fonts.find((f) => f.size === p.size && fadedColor(f.color, f.opacity) === p.color)?.transform; return t === "uppercase" ? ch.toUpperCase() : t === "lowercase" ? ch.toLowerCase() : ch; };
  const fontOf = (p: TextPart): string => `${p.italic ? "italic " : ""}${p.weight ?? 400} ${p.size ?? 16}px ${p.family ?? "sans-serif"}`;
  const a = Array.from(first.text.trim()), z = Array.from(last.text.trim());
  return [{ ch: cased(first, a[0] ?? ""), font: fontOf(first) }, { ch: cased(last, z[z.length - 1] ?? ""), font: fontOf(last) }];
}

/** A row measured on the element around a run (MeasureItem.element), as that run: its words, their box and its parts' style. */
export function asRun(node: MeasuredNode, run: WalkRun, parts: Array<TextPart & { path?: string }>, bearings: { start: number; end: number } | undefined, frame: { x: number; y: number }): void {
  const s = node.styles;
  if (!s) return;
  const um = node.unmeasured ?? {}, first = parts[0], r2 = (v: number): number => Math.round(v * 100) / 100;
  const set = (key: "text" | "textBox" | "color" | "fontSize" | "fontWeight" | "fontFamily" | "lineHeight" | "letterSpacing", v: string | number | object | null | undefined): void => {
    if (v === undefined || v === null) return;
    Object.assign(s, { [key]: v });
    delete um[key];
  };
  const text = run.hyphen ? withHyphen(run.text) : run.text;
  set("text", /\n/.test(text) ? text : normText(text));
  // (cut off by an ellipsis: the box of what shows, which the design's own box is)
  const x = run.rect.x - frame.x, ink = bearings ? { x: r2(x + bearings.start), w: r2(run.rect.w - bearings.start - bearings.end - (run.cut === undefined ? lastSpacing(run, parts) : 0)) } : undefined;
  // (its first line's box: the characters' own height is centred in it)
  const line = first?.lineHeight, high = line === undefined ? 0 : (line - (run.rect.h - (run.lines - 1) * line)) / 2;
  const top = (run.styles?.box?.y ?? run.rect.y - high) - frame.y;
  set("textBox", { x: r2((run.space?.outer?.x ?? run.rect.x) - frame.x), w: r2(run.rect.w), ...(top !== undefined ? { y: r2(top) } : {}), ...(ink ? { ink } : {}), ...(run.unwrapped ? { unwrapped: true } : {}),
    ...(run.cut !== undefined ? { slack: { w: 2 * (first?.size ?? 16), why: "the page cuts it off with an ellipsis: where its last letter ends is not read" } } : {}) });
  if (first) { set("color", first.color); set("fontSize", first.size); set("fontWeight", first.weight); set("fontFamily", first.family); }
  const f = run.styles?.parts.find((p) => p.text.trim() !== "")?.font, font = f === undefined ? undefined : run.styles?.fonts[f];
  if (font) { set("lineHeight", font.lineHeight); set("letterSpacing", font.letterSpacing); if (font.transform) s.textTransform = font.transform; }
  if (run.marker) s.textTransform = "none";
  // (with the room after them, as the capture writes it)
  if (run.space && first) set("letterSpacing", first.letterSpacing);
  s.parts = parts;
  if (Object.keys(um).length) node.unmeasured = um;
  else delete node.unmeasured;
}

/** A row measured on the element a floating first letter is of, as the box that letter is drawn on (its rule's background,
 *  border and corners). */
export function asLetterBox(node: MeasuredNode, letter: NonNullable<WalkRun["letter"]>, frame: { x: number; y: number }): void {
  asBox(node, { ...letter, tag: "::first-letter", opacity: 1 }, frame);
}
/** …on an inline element, as the box it draws behind its words on one of their lines. */
export function asInlineBox(node: MeasuredNode, b: InlineBox, frame: { x: number; y: number }): void {
  const [tl, tr, br, bl] = b.radius.map((v) => Math.min(v, Math.min(b.rect.w, b.rect.h) / 2)) as [number, number, number, number];
  asBox(node, { rect: b.rect, background: b.background, border: b.color !== null && b.widths.some((v) => v > 0) ? { widths: b.widths, color: b.color } : null, radius: tl === tr && tl === br && tl === bl ? tl : [tl, tr, br, bl].map((v) => `${v}px`).join(" "), tag: b.tag, opacity: b.opacity }, frame);
}
function asBox(node: MeasuredNode, letter: Omit<NonNullable<WalkRun["letter"]>, "radius"> & { radius: number | string; tag: string; opacity: number }, frame: { x: number; y: number }): void {
  const s = node.styles, r2 = (v: number): number => Math.round(v * 100) / 100, b = letter.border;
  if (!s) return;
  const widths = b?.widths ?? [0, 0, 0, 0], one = widths.every((w) => w === widths[0]) ? widths[0] ?? 0 : null;
  const read = { width: letter.rect.w, height: letter.rect.h, x: r2(letter.rect.x - frame.x), y: r2(letter.rect.y - frame.y), backgroundColor: letter.background ?? "rgba(0, 0, 0, 0)",
    borderWidths: widths, borderWidth: one, borderColor: b?.color ?? null, borderRadius: letter.radius, tag: letter.tag, display: "block", opacity: letter.opacity };
  Object.assign(s, read, { strokeFrom: "border" });
  delete s.paintedBy;
  for (const k of Object.keys(read)) if (s[k] !== null) delete node.unmeasured?.[k];
}

/** In the page: which of these paths name an element now. SELF-CONTAINED but for window.__dt. */
export function pathsFound(paths: string[]): string[] {
  return paths.filter((p) => window.__dt.find(p) !== null);
}

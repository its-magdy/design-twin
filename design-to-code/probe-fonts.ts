// probe-fonts.ts — the family Chromium actually drew a text with, read over CDP (CSS.getPlatformFontsForNode): what a
// page capture writes into its spec (capture-page.ts), and what a capture check measures a text by (verify-probe --tags),
// so a page whose CSS family is missing from the browser (Arial drawn as Liberation Sans on Linux) is read as it draws.
import type { BrowserContext, Page } from "playwright";
import type { FontDrawn } from "./types.ts";
import { normFamily } from "./verify-shared.ts";

/** The face Chromium drew a text with: its family, and its PostScript name (which names its style). `custom`: it is one of
 *  the page's own (an @font-face), not the platform's. */
export interface Rendered { family: string; face: string; custom?: true }

/** The family Chromium drew each element's text with (the face with the most glyphs), by path; an element CDP cannot
 *  find (inside a shadow root) is left out — its caller keeps the computed stack's first family.
 *  The element's own text, that is: Chromium counts every glyph under an element, so where words under it ask for another
 *  font family (code in a paragraph, in a list item) the face with the most glyphs can be theirs, which the element's own
 *  family never drew. Such an element is read by the characters that ask for its family only (askingAlike), and is left
 *  out when there are none. */
export async function renderedFamilies(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, Rendered>> {
  const out = new Map<string, Rendered>();
  const alike = await askingAlike(page, paths);
  for (const [p, fonts] of await platformFonts(context, page, paths.filter((q) => !alike.has(q)))) {
    const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
    if (best && best.familyName) out.set(p, { family: best.familyName, face: best.postScriptName, ...(best.isCustomFont ? { custom: true as const } : {}) });
  }
  for (const [p, d] of await ownFamilies(context, page, new Map([...alike].flatMap(([q, own]) => (own.length ? [[q, { paths: own, words: true }] as const] : []))))) out.set(p, d);
  return out;
}
/** Of these elements, those under which some text asks for another font-family than the element's own: each with the elements
 *  (itself, and the first few under it) whose own text asks for its family. The others — all of one family, not found, or too
 *  large to say — are not in it. Open trees only: what is in a shadow root is not looked at. */
export async function askingAlike(page: Page, paths: readonly string[]): Promise<Map<string, string[]>> {
  if (!paths.length) return new Map();
  // SELF-CONTAINED: runs in the page
  const read = `(paths) => paths.map((p) => {
    let e = null;
    try { e = document.querySelector(p); } catch (err) { return null; }
    if (!e) return null;
    const family = getComputedStyle(e).fontFamily, own = [], known = new Map();
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let other = false, read = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.nodeValue || "").trim()) continue;
      if (++read > 4000) return null;
      const d = n.parentElement;
      if (!d) continue;
      let same = known.get(d);
      if (same === undefined) {
        same = d === e || getComputedStyle(d).fontFamily === family;
        known.set(d, same);
        if (same && own.length < 8) {
          const steps = [];
          for (let x = d; x !== e; x = x.parentElement) steps.unshift(CSS.escape(x.localName) + ":nth-child(" + (Array.prototype.indexOf.call(x.parentElement.children, x) + 1) + ")");
          own.push([p, ...steps].join(" > "));
        }
      }
      if (!same) other = true;
      if (other && own.length >= 8) break;
    }
    return other ? own : null;
  })`;
  const got: unknown = await page.evaluate(`(${read})(${JSON.stringify(paths)})`).catch(() => null);
  const out = new Map<string, string[]>();
  if (Array.isArray(got)) paths.forEach((p, i) => { const own: unknown = got[i]; if (Array.isArray(own)) out.set(p, own.filter((q): q is string => typeof q === "string")); });
  return out;
}

/** The font a platform draws a CSS generic family with that Figma does not offer, and the one written in its place. One
 *  pair, not a font map: Chromium on a Mac draws `monospace` with Courier, which is installed there but which Figma does not
 *  list, so a write that asks for it is refused whole and there is nothing to install (#543). Courier New has the same
 *  advance width (0.6 em), so every line breaks where it did; its strokes are lighter. */
const GENERIC_PICKS: Readonly<Record<string, { generic: string; family: string }>> = { courier: { generic: "monospace", family: "Courier New" } };
/** the families a CSS font-family list names: unquoted, in lower case */
const namedIn = (stack: string): string[] => stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "").trim().toLowerCase()).filter((f) => f !== "");
/** What a text drawn with `drawn`, whose CSS asks for `stack`, has to do with such a font. `standIn`: the family it is
 *  written in, when the page asked only for the generic family and named no such font itself (a font the page names first
 *  and the browser lacks falls through to the generic one too); `named`: the page names that font itself, so it is written
 *  as it is — a font a page names is never swapped. null: another font, or one of the page's own (@font-face).
 *  `own`: the families of the page's @font-face rules that loaded (ownFaces): one of them named before the generic family
 *  can be that very font under another name (`src: local(…)`, which Chromium reports as the platform's), so it counts as named. */
export function genericPick(drawn: Rendered | undefined, stack: string, own: ReadonlySet<string> = new Set()): { standIn: string; drawn: string } | { named: string; like: string } | null {
  const key = drawn && !drawn.custom ? drawn.family.trim().toLowerCase() : "", pick = Object.hasOwn(GENERIC_PICKS, key) ? GENERIC_PICKS[key] : undefined;
  if (!drawn || !pick) return null;
  const names = namedIn(stack);
  if (names.includes(key) || names.some((n) => own.has(n))) return { named: drawn.family, like: pick.family };
  return names.includes(pick.generic) ? { standIn: pick.family, drawn: drawn.family } : null;
}
/** The families of the page's own fonts that loaded (its @font-face rules: document.fonts), as genericPick reads them. */
export async function ownFaces(page: Page): Promise<Set<string>> {
  const families = await page.evaluate("Array.from(document.fonts).filter((f) => f.status === 'loaded').map((f) => String(f.family))").catch(() => []);
  return new Set(Array.isArray(families) ? families.flatMap((f) => (typeof f === "string" ? namedIn(f) : [])) : []);
}
/** The font written in the place of `family` where the page asks for the generic family only, null when it is no such font. */
export const standInOf = (family: string): string | null => { const key = family.trim().toLowerCase(); return Object.hasOwn(GENERIC_PICKS, key) ? GENERIC_PICKS[key]?.family ?? null : null; };
/** The weight a stand-in is written in: Courier New has a regular and a bold face, and the browser draws 600 and more with
 *  the bold one, anything less with the regular. */
export const standInWeight = (weight: number): number => (weight >= 600 ? 700 : 400);

/** The weight and italic a face's PostScript name says (`Arial-BoldMT`, `Inter-SemiBoldItalic`), or null when it names
 *  none it knows. */
export function faceStyle(face: string): { weight: number | null; italic: boolean } {
  const i = face.lastIndexOf("-");
  const tail = (i < 0 ? "" : face.slice(i + 1)).replace(/(MT|PS)$/, "").toLowerCase();
  const italic = /italic|oblique/.test(tail);
  const w = tail.replace(/italic|oblique/g, "");
  const table: Array<[RegExp, number]> = [[/^(thin|hairline)$/, 100], [/^(extra|ultra)light$/, 200], [/^light$/, 300], [/^(regular|roman|book|normal|)$/, 400],
    [/^medium$/, 500], [/^(semi|demi)bold$/, 600], [/^bold$/, 700], [/^(extra|ultra)bold$/, 800], [/^(black|heavy)$/, 900]];
  const hit = i < 0 ? undefined : table.find(([re]) => re.test(w));
  return { weight: hit ? hit[1] : null, italic };
}
/** The weight a text asking for `asked` is drawn in: its face's when that is at least as bold (a heavier face is what shows; a
 *  lighter one is a variable font's default instance, or a bold the browser made up). */
export const drawnWeight = (face: number | null, asked: number): number => (face !== null && face >= Math.round(asked / 100) * 100 ? face : asked);

/** Characters read to say the font of: `paths`, the elements whose own text they are; `words`: its text nodes with a
 *  letter or a digit say it, the others only when there are none, and an emoji's font never does. `marker`: not their text
 *  but the list marker the browser draws for each (its ::marker), which is no text node of the page. */
export interface FontGroup { paths: readonly string[]; words: boolean; marker?: true }
/** The family Chromium drew the characters of a group of elements with (the face with the most glyphs), by group: their own
 *  text only, not their children's, read from the first few text nodes of each. A group none is read for (no such text, an
 *  element inside a shadow root) is left out. The calls are sent together, not one after another: a page can need thousands.
 *  (Never the whole document in one reply: Chromium cannot send one nested some 150 levels deep.) */
export async function ownFamilies<K>(context: BrowserContext, page: Page, groups: ReadonlyMap<K, FontGroup>): Promise<Map<K, Rendered>> {
  const out = new Map<K, Rendered>();
  if (!groups.size) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const { root } = await s.send("DOM.getDocument", { depth: 0 });
    const textsOf = async (p: string): Promise<Array<{ nodeId: number; text: string }>> => {
      const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: p });
      if (!nodeId) return [];
      const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
      const texts = (node.children ?? []).filter((n) => n.nodeType === 3 && n.nodeValue.trim() !== "").slice(0, 8);
      if (!texts.length) return [];
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: texts.map((n) => n.backendNodeId) });
      return nodeIds.map((id, i) => ({ nodeId: id, text: texts[i]?.nodeValue ?? "" }));
    };
    const markerOf = async (p: string): Promise<Array<{ nodeId: number; text: string }>> => {
      const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: p });
      if (!nodeId) return [];
      const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
      const marker = (node.pseudoElements ?? []).find((n) => n.pseudoType === "marker");
      if (!marker) return [];
      const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [marker.backendNodeId] });
      return nodeIds.map((id) => ({ nodeId: id, text: "" }));
    };
    const known = new Map<string, ReturnType<typeof textsOf>>();
    await Promise.all([...groups].map(async ([key, { paths, words, marker }]) => {
      const all = (await Promise.all([...new Set(paths)].map(async (p) => {
        if (marker) return await markerOf(p).catch(() => []);
        // not a CSS selector CDP resolves (a shadow root path), or gone: the computed stack is used
        const had = known.get(p) ?? textsOf(p).catch(() => []);
        known.set(p, had);
        return await had;
      }))).flat(), worded = words ? all.filter((t) => /[\p{L}\p{N}]/u.test(t.text)) : [];
      const texts = (worded.length ? worded : all).slice(0, 12);
      const by = new Map<string, Rendered & { glyphs: number }>();
      for (const fonts of await Promise.all(texts.map(async ({ nodeId }) => await s.send("CSS.getPlatformFontsForNode", { nodeId }).then((r) => r.fonts, () => [])))) for (const f of fonts) {
        const had = by.get(f.postScriptName);
        if (had) had.glyphs += f.glyphCount; else by.set(f.postScriptName, { family: f.familyName, face: f.postScriptName, glyphs: f.glyphCount, ...(f.isCustomFont ? { custom: true as const } : {}) });
      }
      const faces = [...by.values()].filter((f) => f.family).sort((a, b) => b.glyphs - a.glyphs);
      const best = words ? faces.find((f) => !/emoji/i.test(f.family)) : faces[0];
      if (best) out.set(key, { family: best.family, face: best.face, ...(best.custom ? { custom: true as const } : {}) });
    }));
  } finally {
    await s.detach().catch(() => undefined);
  }
  return out;
}

/** The font Chromium drew each of these list items' markers with, read off the marker itself (its ::marker), by item. For
 *  the items no reading of their words has a font for (ownFamilies, renderedFamilies): an item none of whose words ask for
 *  its own family (all of it code, or a block in another font) has drawn that family in its marker alone, and a marker the
 *  page gives a font of its own is drawn in that one. The one reading of it: a capture writes the marker by it, and the
 *  check of a capture (verify-probe --tags) measures the marker by it, so what one wrote the other finds. An item without a
 *  marker, or one CDP cannot find, is left out. */
export async function markerFamilies(context: BrowserContext, page: Page, items: Iterable<string>): Promise<Map<string, Rendered>> {
  return await ownFamilies(context, page, new Map([...new Set(items)].map((p) => [p, { paths: [p], words: false, marker: true as const }])));
}

/** One font Chromium drew an element's text with (CDP CSS.PlatformFontUsage); `isCustomFont`: from an @font-face. */
export interface PlatformFont { familyName: string; postScriptName: string; isCustomFont: boolean; glyphCount: number }
/** every font each element's text is drawn with, by path (an element CDP cannot find is left out). `within`: the paths are those in this element's shadow root */
export async function platformFonts(context: BrowserContext, page: Page, paths: readonly string[], within?: string): Promise<Map<string, PlatformFont[]>> {
  const out = new Map<string, PlatformFont[]>();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const doc = await s.send("DOM.getDocument", { depth: 0 });
    let from = doc.root.nodeId;
    if (within !== undefined) {
      const host = await s.send("DOM.querySelector", { nodeId: from, selector: within });
      const root = host.nodeId ? (await s.send("DOM.describeNode", { nodeId: host.nodeId, depth: 1 })).node.shadowRoots?.[0] : undefined;
      if (!root) return out;
      from = (await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [root.backendNodeId] })).nodeIds[0] ?? 0;
    }
    for (const p of paths) {
      try {
        const q = await s.send("DOM.querySelector", { nodeId: from, selector: p });
        if (!q.nodeId) continue;
        const f = await s.send("CSS.getPlatformFontsForNode", { nodeId: q.nodeId });
        out.set(p, f.fonts);
      } catch { /* not a CSS selector CDP resolves (a shadow root path): the computed stack is used */ }
    }
  } finally {
    await s.detach().catch(() => undefined);
  }
  return out;
}

/** Every font each element's OWN text is drawn with (its text nodes', not its children's), by path: what one piece of a text in several is
 *  drawn with, where the element's fonts are those of all its pieces together. One with no text node of its own (a field), or that CDP cannot
 *  find, is left out. */
export async function ownFonts(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, PlatformFont[]>> {
  const out = new Map<string, PlatformFont[]>();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const { root } = await s.send("DOM.getDocument", { depth: 0 });
    await Promise.all([...new Set(paths)].map(async (p) => {
      try {
        const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: p });
        if (!nodeId) return;
        const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
        const texts = (node.children ?? []).filter((n) => n.nodeType === 3 && n.nodeValue.trim() !== "").slice(0, 24);
        if (!texts.length) return;
        const { nodeIds } = await s.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: texts.map((n) => n.backendNodeId) });
        const by = new Map<string, PlatformFont>();
        for (const fonts of await Promise.all(nodeIds.map(async (id) => (await s.send("CSS.getPlatformFontsForNode", { nodeId: id })).fonts))) for (const f of fonts) {
          const had = by.get(f.postScriptName);
          if (had) had.glyphCount += f.glyphCount; else by.set(f.postScriptName, { familyName: f.familyName, postScriptName: f.postScriptName, isCustomFont: f.isCustomFont, glyphCount: f.glyphCount });
        }
        if (by.size) out.set(p, [...by.values()]);
      } catch { /* not a CSS selector CDP resolves (a shadow root path), or a node that is gone: the element's fonts are used */ }
    }));
  } finally {
    await s.detach().catch(() => undefined);
  }
  return out;
}

/** A family name as two sources may spell it: no case, spaces or punctuation. */
const plain = (f: string): string => f.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** The fonts Linux and Chromium draw a missing core family with, metric for metric: the design's font as far as a page can tell. */
const STAND_INS: Readonly<Record<string, readonly string[]>> = {
  arial: ["liberationsans", "arimo", "helvetica"], helvetica: ["liberationsans", "arimo", "arial", "nimbussans", "texgyreheros"],
  timesnewroman: ["liberationserif", "tinos", "times"], times: ["liberationserif", "tinos", "timesnewroman", "nimbusroman"], couriernew: ["liberationmono", "cousine", "courier"],
};
/** What Chromium calls a system font on its own machine, which the design has under the name it is installed by: the same font, but maybe another version.
 *  (SF Pro, as installed since 2022, is one family that holds the Text and the Display cut.) */
const SYSTEM_CUTS: Readonly<Record<string, readonly string[]>> = { sfpro: ["sfns"], sfprotext: ["sfns", "sfpro"], sfprodisplay: ["sfns", "sfpro"], sfmono: ["sfnsmono"], sfprorounded: ["sfnsrounded"] };
/** What one name of a font may have more than another name of it: a weight and a slant (a CSS family that names one face, `Kelp Medium` or `Kelp W6`, is drawn with
 *  the family `Kelp`: so macOS reports it), or that it is the variable one. Never a cut (Mono, Condensed, Rounded, Display, Neue): that is another font, with other letters,
 *  and a text that wraps in a box of its own shows it by nothing else. */
const FACE_WORDS = /^(variable|vf)?(thin|hairline|(extra|ultra|semi|demi)?light|regular|roman|book|normal|medium|demi|(semi|demi|extra|ultra)?bold|(extra|ultra)?black|heavy|w\d)?(italic|oblique)?$/;
/** two names (plain) of one font */
const sameFont = (a: string, b: string): boolean => { const [short, long] = a.length <= b.length ? [a, b] : [b, a]; return short !== "" && long.startsWith(short) && FACE_WORDS.test(long.slice(short.length)); };
/** CSS's own family names: the platform picks the font, so whichever it draws is right. */
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont)$/;
/** One @font-face of the page (FontFace): its family, the characters it is for, and whether its file loaded. */
export interface DeclaredFace { family: string; status: string; unicodeRange?: string; weight?: string; style?: string }
/** is a character in a face's unicode-range ("U+0-FF, U+131, U+4??"; absent: every character) */
const covers = (f: DeclaredFace, cp: number): boolean => !f.unicodeRange || f.unicodeRange.split(",").some((r) => {
  const m = /^\s*u\+([0-9a-f?]+)(?:-([0-9a-f]+))?\s*$/i.exec(r), from = m?.[1];
  return from !== undefined && cp >= parseInt(from.replace(/\?/g, "0"), 16) && cp <= parseInt(m?.[2] ?? from.replace(/\?/g, "f"), 16);
});
/** The faces CSS picks for a slant, before the weight: a slanted face for a slanted text, an upright one for an upright, the others when it has none */
function facesOfStyle(faces: readonly DeclaredFace[], style: string): readonly DeclaredFace[] {
  const slanted = (s: string | undefined): boolean => /^(italic|oblique)/.test(s ?? ""), own = faces.filter((f) => slanted(f.style) === slanted(style));
  return own.length ? own : faces;
}
/** The faces CSS picks for a weight (CSS Fonts 4 §5.2: a face whose range holds it, else the nearest — for 400–500 up to 500
 *  first, then lighter, then bolder; lighter first below 400, bolder first above 500). A failed face is still the one picked. */
function facesOfWeight(faces: readonly DeclaredFace[], weight: number | null): readonly DeclaredFace[] {
  if (weight === null) return faces;
  const range = (f: DeclaredFace): [number, number] => { const [a = 400, b = a] = (f.weight ?? "400").split(/\s+/).map((v) => (v === "normal" ? 400 : v === "bold" ? 700 : Number(v))); return [Math.min(a, b), Math.max(a, b)]; };
  // how far down the order a face is: 0 when its range holds the weight
  const rank = (f: DeclaredFace): number => {
    const [lo, hi] = range(f);
    if (weight >= lo && weight <= hi) return 0;
    if (lo > weight) return weight >= 400 && weight <= 500 && lo <= 500 ? lo - weight : (weight > 500 ? 0 : 2000) + lo - weight;
    return (weight > 500 ? 2000 : 1000) + weight - hi;
  };
  const best = Math.min(...faces.map(rank));
  return faces.filter((f) => rank(f) === best);
}
/** The other fonts that draw signs of a text (no letters or digits), as its own does not hold them; empty: there are none, or letters are drawn so too.
 *  (Which signs, and what that makes of its width: probe-signs.ts) */
export function signFonts(family: string, drawn: readonly PlatformFont[], text: string): string[] {
  const fonts = drawn.filter((d) => d.familyName), want = plain(family), signs = Array.from(new Intl.Segmenter().segment(text), (s) => s.segment).filter((s) => !/[\p{L}\p{N}\s\x21-\x7e]/u.test(s)).length;
  const own = fonts.find((d) => plain(d.familyName) === want) ?? fonts.find((d) => d.isCustomFont) ?? [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
  const others = fonts.filter((d) => d.familyName !== own?.familyName), drawnBy = others.reduce((s, d) => s + d.glyphCount, 0);
  return drawnBy <= signs ? [...new Set(others.map((d) => d.familyName))] : [];
}
/** Does the system's own cut of a family draw some of an element beside another font? Then which of them drew the text's own characters has to be read
 *  (ownFonts): the element's fonts are also those of its `::before` and its list marker. */
export const besideSystemCut = (family: string, drawn: readonly PlatformFont[]): boolean => {
  const cuts = SYSTEM_CUTS[plain(family)] ?? [], fonts = drawn.filter((d) => d.familyName);
  return fonts.some((d) => cuts.includes(plain(d.familyName))) && fonts.some((d) => !cuts.includes(plain(d.familyName)));
};
/** How many glyphs of a text another font than the one for its letters can draw: none of a plain ASCII character, which every font for text holds, and none
 *  of an ASCII space, which the text's own font draws; one of an emoji, a flag or a keycap, and of any other sign or space (the ideographic one is drawn with
 *  a font for its script); two for each letter or mark that is not ASCII (another script, whose letters can take a glyph more than they are: Arabic, measured
 *  in Chromium 160). */
function glyphsOfOthers(text: string): number {
  let n = 0;
  for (const { segment: s } of new Intl.Segmenter().segment(text)) if (!/^(?:[\t\n\f\r ]+|[\x21-\x7e])$/.test(s)) n += /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(s) ? 1 : Array.from(s).length * (/[\p{L}\p{M}]/u.test(s) ? 2 : 1);
  return n;
}
/** How many of the glyphs an emoji font of the machine drew are pieces of emoji it has no one glyph for (two emoji joined by U+200D that no font joins, a
 *  flag of a region it lacks, a sequence newer than it): such an emoji counts as the one glyph it would be. No more than its emoji have characters that
 *  draw something (a joiner and a selector draw nothing), and only what the emoji font itself drew: a font for letters gets nothing from it. */
function emojiInPieces(text: string, drawn: number): number {
  let whole = 0, pieces = 0;
  for (const { segment: s } of new Intl.Segmenter().segment(text)) if (/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(s)) { whole++; pieces += Array.from(s.replace(/[\u200d\ufe0e\ufe0f]/g, "")).length; }
  return Math.min(Math.max(0, drawn - whole), pieces - whole);
}
/** Is a text whose CSS names `family` first drawn with another font, and why? null: it is drawn with it, or nothing says it is
 *  not — a face that loaded, or was never asked for, but holds none of these characters (an arrow, another script) is no
 *  fault of the page. `faces`: the page's @font-face rules (document.fonts). A web font's own name in the file need not be the
 *  CSS one, so only its being a web font counts. `weight`, `style`: the text's computed font-weight and font-style. `whole`: the fonts of the
 *  text's own characters could not be read, and `drawn` is all of its element's, with those of the other pieces of a text in several. */
export function fontNotDrawn(family: string, faces: readonly DeclaredFace[], drawn: readonly PlatformFont[], text: string, weight: number | null = null, style = "normal", whole = false): FontDrawn | null {
  const fonts = [...drawn].filter((d) => d.familyName).sort((a, b) => b.glyphCount - a.glyphCount);
  const want = plain(family), css = normFamily(family) ?? "";
  if (!fonts.length || GENERIC.test(css)) return null;
  const named = (d: PlatformFont): boolean => { const got = plain(d.familyName); return sameFont(got, want) || (STAND_INS[want] ?? []).includes(got); };
  const others = fonts.filter((d) => !named(d));
  if (!others.length) return null;
  const chars = [...new Set(text)].filter((c) => c.trim() !== "").map((c) => c.codePointAt(0) ?? 0);
  const own = facesOfWeight(facesOfStyle(faces.filter((f) => normFamily(f.family) === css), style), weight);
  const has = (status: string, cp: number): boolean => own.some((f) => f.status === status && covers(f, cp));
  const by = [...new Set(others.map((d) => d.familyName))].join(", ");
  // characters only a face that did not load is for: they are drawn with something else, whatever draws the rest
  if (chars.some((c) => has("error", c) && !has("loaded", c))) return { family: by, why: "failed" };
  if (others.length < fonts.length) return null;
  // The system's own cut of it, where that draws the text: a font of the machine beside it draws no more than the characters a font may lack (an arrow, an emoji,
  // another script). A serif that draws the letters, with one arrow from the system's cut, is not it. Nor is the cut beside a web font of the page that draws
  // some of these characters: which of the two drew the letters is not known (five stars from the cut, and the digits after them from the web font).
  // (`whole`: nobody can say which font drew which piece.)
  const cut = (d: PlatformFont): boolean => (SYSTEM_CUTS[want] ?? []).includes(plain(d.familyName));
  // (An emoji the machine's emoji font draws in pieces is one glyph of these, as where it draws it whole.)
  const beside = others.filter((d) => !cut(d)), glyphs = (of: readonly PlatformFont[]): number => of.reduce((s, d) => s + d.glyphCount, 0);
  const system = others.some(cut) && (whole || (!beside.some((d) => d.isCustomFont) && glyphs(beside) - emojiInPieces(text, glyphs(beside.filter((d) => /\bemoji\b/i.test(d.familyName)))) <= glyphsOfOthers(text)));
  const missing: FontDrawn = { family: by, why: "missing", ...(system ? { fine: "system" as const } : {}) };
  if (fonts.some((d) => d.isCustomFont)) return own.length ? null : missing;
  // no web font drew any of it: the face of this weight or style failed although another loaded
  if (chars.some((c) => has("error", c))) return { family: by, why: "failed" };
  if (chars.some((c) => has("loading", c))) return { family: by, why: "loading" };
  return own.length ? null : missing;
}
/** …and when the machine has that font after all? Any font for text holds these letters, so they are drawn with it, under another name of it (its own in
 *  another language, or that of a font just as wide which the system has for it): null. A text without them can be of characters it does not hold. */
export const onMachine = (drawn: FontDrawn, text: string): FontDrawn | null => (/[A-Za-z0-9]/.test(text) ? null : { ...drawn, fine: "signs" });

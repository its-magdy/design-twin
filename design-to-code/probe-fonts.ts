// probe-fonts.ts — the family Chromium actually drew a text with, read over CDP (CSS.getPlatformFontsForNode): what a
// page capture writes into its spec (capture-page.ts), and what a capture check measures a text by (verify-probe --tags),
// so a page whose CSS family is missing from the browser (Arial drawn as Liberation Sans on Linux) is read as it draws.
import type { BrowserContext, Page } from "playwright";
import type { FontDrawn } from "./types.ts";
import { normFamily } from "./verify-shared.ts";

/** The face Chromium drew a text with: its family, and its PostScript name (which names its style). */
export interface Rendered { family: string; face: string }

/** The family Chromium drew each element's text with (the face with the most glyphs), by path; an element CDP cannot
 *  find (inside a shadow root) is left out — its caller keeps the computed stack's first family. */
export async function renderedFamilies(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, Rendered>> {
  const out = new Map<string, Rendered>();
  for (const [p, fonts] of await platformFonts(context, page, paths)) {
    const best = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
    if (best && best.familyName) out.set(p, { family: best.familyName, face: best.postScriptName });
  }
  return out;
}

/** One font Chromium drew an element's text with (CDP CSS.PlatformFontUsage); `isCustomFont`: from an @font-face. */
export interface PlatformFont { familyName: string; postScriptName: string; isCustomFont: boolean; glyphCount: number }
/** every font each element's text is drawn with, by path (an element CDP cannot find is left out) */
export async function platformFonts(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, PlatformFont[]>> {
  const out = new Map<string, PlatformFont[]>();
  if (!paths.length) return out;
  const s = await context.newCDPSession(page);
  try {
    await s.send("DOM.enable");
    await s.send("CSS.enable");
    const doc = await s.send("DOM.getDocument", { depth: 0 });
    for (const p of paths) {
      try {
        const q = await s.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: p });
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

/** A family name as two sources may spell it: no case, spaces or punctuation. */
const plain = (f: string): string => f.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** The fonts Linux and Chromium draw a missing core family with, metric for metric: the design's font as far as a page can tell. */
const STAND_INS: Readonly<Record<string, readonly string[]>> = {
  arial: ["liberationsans", "arimo", "helvetica"], helvetica: ["liberationsans", "arimo", "arial", "nimbussans", "texgyreheros"],
  timesnewroman: ["liberationserif", "tinos", "times"], times: ["liberationserif", "tinos", "timesnewroman", "nimbusroman"], couriernew: ["liberationmono", "cousine", "courier"],
};
/** Is a text whose CSS names `family` first drawn with another font, and why? null: it is drawn with it, or nothing says it is
 *  not — a face that loaded, or was never asked for, but holds none of these characters (an arrow, another script) is no
 *  fault of the page. `faces`: the page's @font-face rules (document.fonts). A web font's own name in the file need not be the
 *  CSS one, so only its being a web font counts. */
export function fontNotDrawn(family: string, faces: ReadonlyArray<{ family: string; status: string }>, drawn: readonly PlatformFont[]): FontDrawn | null {
  const best = [...drawn].sort((a, b) => b.glyphCount - a.glyphCount)[0];
  if (!best || !best.familyName) return null;
  const want = plain(family);
  const named = (d: PlatformFont): boolean => { const got = plain(d.familyName); return got !== "" && (got.startsWith(want) || want.startsWith(got) || (STAND_INS[want] ?? []).includes(got)); };
  if (drawn.some(named)) return null;
  const own = faces.filter((f) => normFamily(f.family) === normFamily(family)), is = (s: string): boolean => own.some((f) => f.status === s);
  // a web font drew it: this family's, unless none of its faces loaded (then a later family of the stack)
  if (drawn.some((d) => d.isCustomFont) && (own.length === 0 || is("loaded"))) return own.length === 0 ? { family: best.familyName, why: "missing" } : null;
  if (is("error")) return { family: best.familyName, why: "failed" };
  if (is("loading")) return { family: best.familyName, why: "loading" };
  return own.length ? null : { family: best.familyName, why: "missing" };
}

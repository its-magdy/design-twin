// probe-fonts.ts — the family Chromium actually drew a text with, read over CDP (CSS.getPlatformFontsForNode): what a
// page capture writes into its spec (capture-page.ts), and what a capture check measures a text by (verify-probe --tags),
// so a page whose CSS family is missing from the browser (Arial drawn as Liberation Sans on Linux) is read as it draws.
import type { BrowserContext, Page } from "playwright";

/** The face Chromium drew a text with: its family, and its PostScript name (which names its style). */
export interface Rendered { family: string; face: string }

/** The family Chromium drew each element's text with (the face with the most glyphs), by path; an element CDP cannot
 *  find (inside a shadow root) is left out — its caller keeps the computed stack's first family. */
export async function renderedFamilies(context: BrowserContext, page: Page, paths: readonly string[]): Promise<Map<string, Rendered>> {
  const out = new Map<string, Rendered>();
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
        const best = [...f.fonts].sort((a, b) => b.glyphCount - a.glyphCount)[0];
        if (best && best.familyName) out.set(p, { family: best.familyName, face: best.postScriptName });
      } catch { /* not a CSS selector CDP resolves (a shadow root path): the computed stack is used */ }
    }
  } finally {
    await s.detach().catch(() => undefined);
  }
  return out;
}

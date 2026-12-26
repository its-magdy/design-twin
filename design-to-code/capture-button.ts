// capture-button.ts — what Chromium draws for a button the page gives no border, background or corners of its own.
//
// Such a button is painted by the browser itself (`appearance: auto`): a thin border with slightly rounded corners. Its
// computed style still says what the user agent sheet does, a 2 px `outset` border and square corners, and nothing in it
// tells it from a button whose page asks for exactly that. So the capture asks two things: which buttons are untouched
// (probe-capture.ts untouchedButtons, in the page), and what one looks like — read here, off a reference button the same
// browser draws on a page of its own. No value is assumed: they are the browser's, and differ by version and system.
//
// A library: no CLI guard (claude-plugin/build-scripts.ts, the seam rule).
import type { Browser } from "playwright";
import { decodePng, type Rgba } from "../bridge/src/png.ts";
import { contextOptions } from "./probe-session.ts";
import { lookKey } from "./probe-capture.ts";

/** The border and corners a button is drawn with, px; `width` 0: no border that differs from its fill. */
export interface DrawnLook { width: number; color: string; radius: number }

/** The reference button's size (CSS px) and the scale it is drawn at. */
const W = 40, H = 24, SCALE = 8;
const half = (px: number): number => Math.round((px / SCALE) * 2) / 2;

/** The border and corners in a picture of an empty button that fills it (`twin`: an opaque one of the same shape, for the
 *  corners of a translucent one); null when it is not one even border around a plain fill. */
export function lookOf(img: Rgba, twin: Rgba = img): DrawnLook | null {
  const at = (x: number, y: number): number[] => [...img.data.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
  const same = (a: number[], b: number[]): boolean => a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= 2);
  const midX = Math.floor(img.w / 2), midY = Math.floor(img.h / 2), fill = at(midX, midY), edge = at(0, midY);
  // from each side inward, how far until the fill starts
  const runs = [
    { n: midY, px: (i: number) => at(midX, i) }, { n: midX, px: (i: number) => at(img.w - 1 - i, midY) },
    { n: midY, px: (i: number) => at(midX, img.h - 1 - i) }, { n: midX, px: (i: number) => at(i, midY) },
  ].map(({ n, px }) => {
    let i = 0;
    while (i < n && !same(px(i), fill)) i++;
    return i < n && same(px(0), edge) ? i : null;
  });
  const [run] = runs;
  if (run === undefined || run === null || edge[3] === 0 || runs.some((r) => r === null || Math.abs(r - run) > 1)) return null;
  // the part of a corner's square a round corner leaves out is (1 − π/4) r²
  const side = Math.min(Math.floor(twin.w / 2), Math.floor(twin.h / 2));
  let out = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) out += 1 - (twin.data[(y * twin.w + x) * 4 + 3] ?? 0) / 255;
  const [r = 0, g = 0, b = 0, a = 0] = edge;
  return { width: half(run), color: `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`, radius: half(Math.sqrt(out / (1 - Math.PI / 4))) };
}

/** The look of an untouched button by its computed colours (probe-capture.ts lookKey): enabled and disabled, in the light and
 *  the dark colour scheme. The first of two with the same colours is kept. */
export async function defaultLooks(browser: Browser, timeout: number): Promise<Map<string, DrawnLook>> {
  const context = await browser.newContext(contextOptions({ w: 200, h: 100 }, SCALE));
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    const looks = new Map<string, DrawnLook>();
    for (const scheme of ["light", "dark"]) {
      let twin: Rgba | undefined;
      for (const state of ["", "disabled"]) {
        await page.setContent(`<!doctype html><button ${state} style="color-scheme:${scheme};position:absolute;left:8px;top:8px;width:${W}px;height:${H}px"></button>`);
        const key = await page.evaluate(lookKey, null);
        const img = decodePng(await page.screenshot({ clip: { x: 8, y: 8, width: W, height: H }, omitBackground: true, animations: "disabled" }));
        twin ??= img;
        const look = lookOf(img, twin);
        if (look && key !== null && !looks.has(key)) looks.set(key, look);
      }
    }
    return looks;
  } finally { await context.close(); }
}

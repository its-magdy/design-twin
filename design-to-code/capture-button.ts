// capture-button.ts — what Chromium draws for a button, a text field or a list the page gives no border, background or
// corners of its own, and for one that keeps the browser's shaded border under a background of the page's.
//
// Such a control is painted by the browser itself (`appearance: auto`): a thin border with slightly rounded corners. Its
// computed style still says what the user agent sheet does, a 2 px `outset` border and square corners, and nothing in it
// tells it from one whose page asks for exactly that. So the capture asks two things: which controls are untouched
// (probe-capture.ts drawnControls, in the page), and what one looks like — read here, off a reference control the same
// browser draws on a page of its own. No value is assumed: they are the browser's, and differ by version and system.
//
// A library: no CLI guard (claude-plugin/build-scripts.ts, the seam rule).
import type { Browser } from "playwright";
import { decodePng, type Rgba } from "../bridge/src/png.ts";
import { contextOptions } from "./probe-session.ts";
import { lookKey } from "./probe-capture.ts";

/** The border and corners a control is drawn with, px; `width` 0: no border that differs from its fill. Without `width` and
 *  `radius` they are what its style says, only the colour is not (a shaded border). */
export interface DrawnLook { width?: number; color: string; radius?: number }

/** The reference button's size (CSS px) and the scale it is drawn at. */
const W = 40, H = 24, SCALE = 8;
const half = (px: number): number => Math.round((px / SCALE) * 2) / 2;

/** The border and corners in a picture of an empty button that fills it (`twin`: an opaque one of the same shape, for the
 *  corners of a translucent one); null when it is not one even border around a plain fill. */
export function lookOf(img: Rgba, twin: Rgba = img): Required<DrawnLook> | null {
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

/** What each kind of control looks like with nothing of its own (probe-capture.ts drawnControls names the kinds). */
const CONTROLS: Readonly<Record<string, { tag: string; open: string; close: string }>> = {
  button: { tag: "button", open: "<button", close: "</button>" }, field: { tag: "input", open: "<input", close: "" }, search: { tag: "input", open: '<input type="search"', close: "" },
  textarea: { tag: "textarea", open: "<textarea", close: "</textarea>" }, select: { tag: "select", open: "<select", close: "</select>" }, list: { tag: "select", open: '<select size="2"', close: "</select>" },
};
/** The look of each control the browser draws otherwise than its style says, by its key (probe-capture.ts drawnControls): one it
 *  draws itself, enabled and disabled, in the light and the dark colour scheme (the first of two with the same colours is
 *  kept); of a shaded border the mean of its shades, as one stroke has one colour. */
export async function drawnLooks(browser: Browser, keys: readonly string[], timeout: number): Promise<Map<string, DrawnLook>> {
  const context = await browser.newContext(contextOptions({ w: 200, h: 100 }, SCALE));
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    const looks = new Map<string, DrawnLook>();
    const shoot = async (): Promise<Rgba> => decodePng(await page.screenshot({ clip: { x: 8, y: 8, width: W, height: H }, omitBackground: true, animations: "disabled" }));
    const place = `position:absolute;left:8px;top:8px;box-sizing:border-box;margin:0;width:${W}px;height:${H}px`;
    for (const [kind, c] of Object.entries(CONTROLS)) {
      if (!keys.some((k) => k.startsWith(kind + "|"))) continue;
      for (const scheme of ["light", "dark"]) {
        let twin: Rgba | undefined;
        for (const state of ["", "disabled"]) {
          await page.setContent(`<!doctype html>${c.open} ${state} style="color-scheme:${scheme};resize:none;${place}">${c.close}`);
          const colors = await page.evaluate(lookKey, c.tag), key = `${kind}|${colors}`;
          const img = await shoot();
          twin ??= img;
          const look = lookOf(img, twin);
          if (look && colors !== null && !looks.has(key)) looks.set(key, look);
        }
      }
    }
    // (a page can hold many colours: what one capture asks of the browser stays bounded)
    for (const key of [...new Set(keys)].filter((k) => k.startsWith("shade|")).slice(0, 40)) {
      const [, style = "", color = "", on = "1111"] = key.split("|");
      if (!/^[a-z]+$/.test(style) || !/^[a-z0-9(),.%/ -]+$/i.test(color)) continue;
      await page.setContent(`<!doctype html><div style="${place};border:8px ${style} ${color}"></div>`);
      const mean = shadeOf(await shoot(), on);
      if (mean) looks.set(key, { color: mean });
    }
    return looks;
  } finally { await context.close(); }
}
/** The mean colour of an 8 px border's shades in the picture of a box that fills it: each side (`on`: which of top,
 *  right, bottom and left), its outer and its inner half. */
export function shadeOf(img: Rgba, on = "1111"): string | null {
  const midX = Math.floor(img.w / 2), midY = Math.floor(img.h / 2), sum = [0, 0, 0, 0];
  for (const d of [2 * SCALE, 6 * SCALE]) for (const [x, y] of [[midX, d], [img.w - 1 - d, midY], [midX, img.h - 1 - d], [d, midY]].filter((_, i) => on[i] === "1") as Array<[number, number]>) for (let c = 0; c < 4; c++) sum[c] = (sum[c] ?? 0) + (img.data[(y * img.w + x) * 4 + c] ?? 0) / (2 * on.replace(/0/g, "").length);
  const [r = 0, g = 0, b = 0, a = 0] = sum;
  return a < 1 ? null : `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round((a / 255) * 1000) / 1000})`;
}

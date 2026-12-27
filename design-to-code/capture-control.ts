// capture-control.ts — the arrow Chromium draws on a <select>, which is in no element and no style.
//
// It is painted over whatever the select's own background is, in the text's colour. So the select alone is photographed
// twice with its words hidden, once with a black arrow and once with a white one: what differs is the arrow, and by how
// much says how opaque each pixel is, whatever lies under it. That shape is cut out and painted in the select's colour.
//
// A <textarea>'s resize handle has colours of its own, so there it is what lies under it that is black, then white.
//
// A library: no CLI guard (claude-plugin/build-scripts.ts, the seam rule).
import type { BrowserContext, Page } from "playwright";
import { decodePng, encodePng, type Rgba } from "../bridge/src/png.ts";
import { paintArrow, showAlone } from "./probe-capture.ts";

/** How many px of the picture there are per px of the page: an arrow is some 10 px wide, and is drawn larger in a file. */
const SCALE = 4;
/** The largest arrow read, px at zoom 1: more than that differing is not the arrow alone. */
const MAX_ARROW = 24;

/** An arrow's shape: how opaque each pixel is (0 to 255), and where it is in the select's box, px. `cut`: something around the
 *  select may cut it off, so it is no other select's. */
export interface ArrowShape { alpha: Uint8Array; w: number; h: number; x: number; y: number; cut?: boolean;
  /** its own colours, where it has some (a resize handle's), as RGBA */
  rgba?: Uint8Array;
  /** the size of the box it was read in, px */
  of?: { w: number; h: number } }

/** The arrow in two pictures of a select, one with it black and one with it white. `inner`: the part of them inside the
 *  select's border, px of the picture; `max`: the most it may measure. Null when nothing differs, or too much. */
export function arrowIn(black: Rgba, white: Rgba, inner: { x0: number; y0: number; x1: number; y1: number }, max: number): { alpha: Uint8Array; x: number; y: number; w: number; h: number } | null {
  if (black.w !== white.w || black.h !== white.h) return null;
  const at = (x: number, y: number): number => { const i = (y * black.w + x) * 4; return Math.max(0, (white.data[i] ?? 0) - (black.data[i] ?? 0)); };
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = Math.max(0, inner.y0); y < Math.min(black.h, inner.y1); y++) for (let x = Math.max(0, inner.x0); x < Math.min(black.w, inner.x1); x++) {
    if (at(x, y) <= 4) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (x1 < 0 || w > max || h > max) return null;
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[y * w + x] = at(x0 + x, y0 + y);
  return { alpha, x: x0, y: y0, w, h };
}

/** A resize handle in two pictures of a <textarea>, one all black under it and one all white; else as arrowIn. */
export function handleIn(black: Rgba, white: Rgba, inner: { x0: number; y0: number; x1: number; y1: number }, max: number): ReturnType<typeof arrowIn> & { rgba: Uint8Array } | null {
  if (black.w !== white.w || black.h !== white.h) return null;
  // what differs less than black from white is covered: a picture of that, against nothing, is an arrow's
  const none: Rgba = { w: black.w, h: black.h, data: new Uint8Array(black.data.length) }, over: Rgba = { ...none, data: new Uint8Array(black.data.length) };
  for (let i = 0; i < black.data.length; i += 4) over.data[i] = 255 - Math.max(0, (white.data[i] ?? 0) - (black.data[i] ?? 0));
  const a = arrowIn(none, over, inner, max);
  if (!a) return null;
  const rgba = new Uint8Array(a.w * a.h * 4);
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const from = ((a.y + y) * black.w + a.x + x) * 4, to = (y * a.w + x) * 4, alpha = a.alpha[y * a.w + x] ?? 0;
    for (let c = 0; c < 3; c++) rgba[to + c] = alpha ? Math.min(255, Math.round(((black.data[from + c] ?? 0) * 255) / alpha)) : 0;
    rgba[to + 3] = alpha;
  }
  return { ...a, rgba };
}

/** An arrow's shape painted in a CSS colour, as a PNG; null when the colour is not an rgb() one. */
export function arrowPng(a: ArrowShape, color: string): Buffer | null {
  if (a.rgba) return encodePng({ w: a.w, h: a.h, data: a.rgba }, true);
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
  if (!m) return null;
  const rgb = [m[1], m[2], m[3]].map((v) => Math.round(Number(v))), opacity = m[4] === undefined ? 1 : Number(m[4]);
  const data = new Uint8Array(a.w * a.h * 4);
  a.alpha.forEach((v, i) => data.set([...rgb, Math.round(v * opacity)], i * 4));
  return encodePng({ w: a.w, h: a.h, data }, true);
}

/** Reads one select's arrow, or one textarea's resize handle, off the page, which it leaves as it was; null when none can be read. `bounded`: a wait held to the
 *  capture's deadline. */
export async function readArrow(context: BrowserContext, page: Page, { path, handle }: { path: string; handle: boolean }, bounded: <T>(p: Promise<T>) => Promise<T>): Promise<ArrowShape | null> {
  const cdp = await bounded(context.newCDPSession(page));
  try {
    await bounded(page.evaluate(showAlone, { path, alone: true }));
    const shots: Rgba[] = [];
    let box: Awaited<ReturnType<typeof paintArrow>> = null, clip = { x: 0, y: 0, width: 0, height: 0 };
    for (const color of ["rgb(0, 0, 0)", "rgb(255, 255, 255)"]) {
      box = await bounded(page.evaluate(paintArrow, { path, color, handle }));
      if (!box || box.w < 1 || box.h < 1) return null;
      // whole px: the picture starts where the browser's own pixels do
      clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.x + box.w) - Math.floor(box.x), height: Math.ceil(box.y + box.h) - Math.floor(box.y) };
      // (a handle is in the lower corner at the end of its lines: the rest of a large text area is not read)
      if (handle) {
        const most = Math.ceil(MAX_ARROW * box.zoom) + 8, right = clip.x + clip.width, low = clip.y + clip.height, w = Math.min(clip.width, most), h = Math.min(clip.height, most);
        clip = { x: box.rtl ? clip.x : right - w, y: low - h, width: w, height: h };
      }
      // the arrow is at one end: of a wide select both ends are kept, a very high one is not read
      if (clip.width * SCALE > 4096 || clip.height * SCALE > 4096) return null;
      const { data } = await bounded(cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clip, scale: SCALE } }));
      shots.push(decodePng(Buffer.from(data, "base64")));
    }
    const [black, white] = shots;
    if (!box || !black || !white) return null;
    const [t = 0, r = 0, b = 0, l = 0] = box.borders, dx = box.x - clip.x, dy = box.y - clip.y;
    const inner = { x0: Math.ceil((dx + l) * SCALE), y0: Math.ceil((dy + t) * SCALE), x1: Math.floor((dx + box.w - r) * SCALE), y1: Math.floor((dy + box.h - b) * SCALE) };
    const a = (handle ? handleIn : arrowIn)(black, white, inner, MAX_ARROW * SCALE * box.zoom);
    return a && { of: { w: box.w, h: box.h }, ...(box.cut ? { cut: true } : {}), alpha: a.alpha, ...("rgba" in a ? { rgba: a.rgba as Uint8Array } : {}), w: a.w, h: a.h, x: a.x / SCALE - dx, y: a.y / SCALE - dy };
  } finally {
    await bounded(page.evaluate(paintArrow, { path, color: null })).catch(() => undefined);
    await bounded(page.evaluate(showAlone, { path, alone: false })).catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
}
/** The size an arrow has on the page, px. */
export const arrowSize = (a: ArrowShape): { w: number; h: number } => ({ w: a.w / SCALE, h: a.h / SCALE });

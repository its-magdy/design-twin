// picture-alpha.ts — whether one sees through a picture where a page shows it (#298): Figma shadows what shows of a picture, the
// page its whole box, so a captured picture with a shadow is the page's only when nothing of it is see-through. Read from the bytes
// that are written (PNG, JPEG, GIF), no browser: a PNG's pixels where png.ts reads it (8-bit RGBA, not interlaced: every
// screenshot, most exports); a PNG of another kind that says it can be see-through, and such a GIF, are "unread", never a guess.
import { decodePng } from "../bridge/src/png.ts";

/** "yes": some of it is see-through; "unread": it may be; null: none is. */
export type SeeThrough = "yes" | "unread" | null;
/** Less opaque than this (of 255) is see-through. */
const OPAQUE = 250;

/** Whether a PNG has an alpha channel, or colours that are see-through (tRNS, which stands before its pixels). */
function pngAlpha(b: Buffer): boolean {
  if (b.length < 26 || b[25] === 4 || b[25] === 6) return true;
  for (let o = 8; o + 12 <= b.length; o += 12 + b.readUInt32BE(o)) {
    const type = b.toString("latin1", o + 4, o + 8);
    if (type === "tRNS") return true;
    if (type === "IDAT") return false;
  }
  return true;
}
/** Whether a GIF's first picture has a see-through colour, or leaves some of the canvas free. */
function gifAlpha(b: Buffer): boolean {
  if (b.length < 13) return true;
  const table = (flags: number): number => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let o = 13 + table(b[10] ?? 0);
  while (o + 9 < b.length) {
    if (b[o] === 0x2c) return b.readUInt16LE(o + 1) !== 0 || b.readUInt16LE(o + 3) !== 0 || b.readUInt16LE(o + 5) < b.readUInt16LE(6) || b.readUInt16LE(o + 7) < b.readUInt16LE(8);
    if (b[o] !== 0x21) return true;
    if (b[o + 1] === 0xf9 && ((b[o + 3] ?? 0) & 1) === 1) return true;
    for (o += 2; (b[o] ?? 0) > 0; o += (b[o] ?? 0) + 1);
    o++;
  }
  return true;
}
/** Whether one sees through a picture on a box of `box` px with these round corners, `mode` how it fills it. What is cut off at the box's
 *  edge and corners does not count, nor the px along them, which is mixed with what is behind. */
export function seeThrough(k: { bytes: Buffer; ext: "png" | "jpg" | "gif"; w: number; h: number }, mode: "fill" | "fit" | "tile", box: { w: number; h: number }, corners: readonly number[]): SeeThrough {
  const sx = box.w / k.w, sy = box.h / k.h, scale = mode === "fill" ? Math.max(sx, sy) : Math.min(sx, sy);
  // (one that is fitted in leaves the rest of its box free)
  if (mode === "fit" && (box.w - k.w * scale > 1 || box.h - k.h * scale > 1)) return "yes";
  if (k.ext === "jpg" || !(k.ext === "png" ? pngAlpha(k.bytes) : gifAlpha(k.bytes))) return null;
  if (k.ext === "gif") return "unread";
  let img: ReturnType<typeof decodePng>;
  try { img = decodePng(k.bytes); } catch { return "unread"; }
  // (an alpha channel it does not give out: a grey one, a see-through colour)
  if (k.bytes[25] !== 6) return "unread";
  const [left, top] = [(box.w - k.w * scale) / 2, (box.h - k.h * scale) / 2], most = Math.min(box.w, box.h) / 2;
  const shows = (x: number, y: number): boolean => {
    if (x < 1 || y < 1 || x > box.w - 1 || y > box.h - 1) return false;
    const r = Math.min(most, corners[y < box.h / 2 ? (x < box.w / 2 ? 0 : 1) : x < box.w / 2 ? 3 : 2] ?? 0), cx = Math.min(x, box.w - x), cy = Math.min(y, box.h - y);
    return !(cx < r && cy < r && Math.hypot(r - cx, r - cy) > r - 1);
  };
  for (let i = 0; i < k.w * k.h; i++) {
    if ((img.data[i * 4 + 3] ?? 255) >= OPAQUE) continue;
    if (mode === "tile" || shows(left + ((i % k.w) + 0.5) * scale, top + (Math.floor(i / k.w) + 0.5) * scale)) return "yes";
  }
  return null;
}

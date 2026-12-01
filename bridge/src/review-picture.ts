// The review card's before/after picture (docs/write-plane-spec.md decision 26), the pure half: which screens are
// pictured, at what scale, within what limits, and the words the card shows where there is no picture. The plugin
// (figma-plugin/src/review-picture.ts) finds the screens and draws them with exportAsync; nothing here touches Figma.
//
// A picture is drawn only from the file as it is: a "before" is the file now, an "after" is the file once a preview has
// landed. So the after of a change exists only behind "Preview on canvas"; a delete (and a keyed re-send's removals),
// which a preview cannot take back, is pictured as what goes, read-only, its after "deleted". Nothing of it reaches the
// agent: it is drawn in the plugin window only.

/** The most screens a card pictures (the rest are counted: "+3 more screens"). */
export const PICTURE_MAX = 4;
/** The export box, in px: a screen is scaled to fit it (the window shows it at half that). */
export const PICTURE_W = 560;
export const PICTURE_H = 800;
/** A small layer is drawn at most this much larger than it is. */
export const PICTURE_UPSCALE = 2;
/** A screen taller than this many times its width (a scrolling page) is pictured by the largest layer within it that
 *  holds the change and is not: a 10,000 px page fitted to 800 px reads as nothing. */
export const TALL_RATIO = 3;
/** One side's drawing (every screen's before, or after) stops starting new exports after this long, or once it has this
 *  many bytes: exportAsync cannot be cancelled, so the limits are checked between exports. */
export const PICTURE_BUDGET_MS = 8000;
export const PICTURE_BYTES_MAX = 8 * 1024 * 1024;
/** The longest a preview's before looks for the screens its layers are on (each layer looked up once). */
export const PICTURE_SCAN_MS = 4000;
/** The longest the drawing waits on one export (or its page loading); a later one is dropped when it comes. */
export const PICTURE_EXPORT_MS = 4000;
/** How often a wait on an export looks whether the card moved on (a Put back clicked): it stops waiting then. */
export const PICTURE_POLL_MS = 50;

/** The scale a `w`×`h` layer is exported at to fit the box; 0 when it has no area to draw. */
export function pictureScale(w: number, h: number): number {
  if (!(w >= 1) || !(h >= 1)) return 0;
  return Math.min(PICTURE_W / w, PICTURE_H / h, PICTURE_UPSCALE);
}

/** Whether a `w`×`h` screen is too tall to picture whole (a scrolling page). */
export const tooTall = (w: number, h: number): boolean => w > 0 && h > TALL_RATIO * w;

/** The screens to picture, from `hits` (one screen id per changed layer, in the card's order; repeats count): the
 *  screens holding the most changed layers first (ties by first seen), at most PICTURE_MAX; `more` the rest. */
export function rankScreens(hits: readonly string[]): { ids: string[]; more: number } {
  const count = new Map<string, number>();
  for (const id of hits) count.set(id, (count.get(id) || 0) + 1);
  const order = [...count.keys()];
  const ranked = order.slice().sort((a, b) => (count.get(b) || 0) - (count.get(a) || 0) || order.indexOf(a) - order.indexOf(b));
  return { ids: ranked.slice(0, PICTURE_MAX), more: Math.max(0, ranked.length - PICTURE_MAX) };
}

/** Why a side of a screen has no picture, in the card's words. */
export type NoPicture = "new" | "unplanned" | "deleted" | "removed" | "gone" | "hidden" | "empty" | "failed" | "over-budget" | "stopped";
export const NO_PICTURE: Record<NoPicture, string> = {
  new: "New — not in the file before",
  unplanned: "Not drawn before the preview",
  deleted: "Deleted — only Undo in Figma brings it back",
  removed: "Removed by the re-send",
  gone: "Not in the file any more",
  hidden: "Hidden — nothing to draw",
  empty: "Too small to draw",
  failed: "Figma could not draw it",
  "over-budget": "Not drawn: over the picture's time or size limit",
  stopped: "Not drawn: the card moved on",
};

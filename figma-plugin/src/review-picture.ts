// The review card's before/after picture (docs/write-plane-spec.md decision 26): which screens a card pictures, and
// drawing them with exportAsync. Reads only: drawing a layer changes nothing in the file and adds no undo step, so a
// window closed mid-drawing leaves nothing behind. When it is drawn, and what the card does with it, is review.ts's.
import { PICTURE_BUDGET_MS, PICTURE_BYTES_MAX, PICTURE_MAX, pictureScale, rankScreens, tooTall, type NoPicture } from "../../bridge/src/review-picture.ts";
import { nodeById } from "./node-lookup";
import { pageHolding } from "./places";

/** The most layer ids looked at to find a card's screens (each line keeps at most SHOW_CAP). */
const LOOK_CAP = 400;

const isScene = (n: BaseNode | null): n is SceneNode => !!n && n.type !== "PAGE" && n.type !== "DOCUMENT";

/** The screen `n` is pictured by: the top layer holding it on its page or in its section — or, when that is a
 *  scrolling page (tooTall), the largest layer holding it that is not. `n` itself when every one is too tall. */
export function screenOf(n: SceneNode): SceneNode {
  const chain: SceneNode[] = [n];
  let p: BaseNode | null = n.parent;
  while (isScene(p) && p.type !== "SECTION") { chain.push(p); p = p.parent; }
  for (let i = chain.length - 1; i >= 0; i--) {
    const c = chain[i];
    if (c && !tooTall(c.width, c.height)) return c;
  }
  return n;
}

/** The screens holding the layers of `ids` (rankScreens: most changed first, at most PICTURE_MAX), how many more, and
 *  every one of them (`all`). */
export async function screensOf(ids: readonly string[]): Promise<{ ids: string[]; more: number; all: string[] }> {
  const hits: string[] = [];
  for (const id of ids.slice(0, LOOK_CAP)) {
    let n: BaseNode | null = null;
    try { n = await nodeById(id); } catch { n = null; }
    if (isScene(n)) hits.push(screenOf(n).id);
  }
  const all: string[] = [];
  for (const h of hits) if (all.indexOf(h) < 0) all.push(h);
  return { ...rankScreens(hits), all };
}

/** The first PICTURE_MAX of `ids` that are layers of the file, as they are (a delete's: what goes), and how many more. */
export async function layersOf(ids: readonly string[]): Promise<{ ids: string[]; names: Map<string, string>; more: number }> {
  const out: string[] = [];
  const names = new Map<string, string>();
  let more = 0;
  for (const id of ids) {
    if (out.indexOf(id) >= 0) continue;
    if (out.length >= PICTURE_MAX) { more++; continue; }
    let n: BaseNode | null = null;
    try { n = await nodeById(id); } catch { n = null; }
    if (isScene(n)) { out.push(id); names.set(id, n.name); }
  }
  return { ids: out, names, more };
}

/** One side of one screen: its picture, or why there is none. */
export interface Drawn { id: string; name: string; png?: Uint8Array; note?: NoPicture }

/** Whether `n` or a layer holding it is hidden (it would draw as nothing). */
function hidden(n: SceneNode): boolean {
  let x: BaseNode | null = n;
  while (isScene(x)) { if (x.visible === false) return true; x = x.parent; }
  return false;
}

/** Draw each of `ids` as it is now, in order. Each is looked up again right before it is drawn (the designer may have
 *  changed the file since). Stops starting new exports once `stop()` holds, after PICTURE_BUDGET_MS or past
 *  PICTURE_BYTES_MAX: the rest are said, not drawn. `names` gives a name for a layer no longer in the file. Never throws. */
export async function drawLayers(ids: readonly string[], stop: () => boolean, names: ReadonlyMap<string, string> = new Map()): Promise<Drawn[]> {
  const out: Drawn[] = [];
  const start = Date.now();
  let bytes = 0;
  for (const id of ids) {
    let n: BaseNode | null = null;
    try { n = await nodeById(id); } catch { n = null; }
    const name = isScene(n) ? n.name : names.get(id) || "";
    const no = (note: NoPicture): void => { out.push({ id, name, note }); };
    if (stop()) { no("stopped"); continue; }
    if (Date.now() - start > PICTURE_BUDGET_MS || bytes > PICTURE_BYTES_MAX) { no("over-budget"); continue; }
    if (!isScene(n) || !("exportAsync" in n)) { no("gone"); continue; }
    if (hidden(n)) { no("hidden"); continue; }
    const scale = pictureScale(n.width, n.height);
    if (!scale) { no("empty"); continue; }
    try {
      // dynamic-page: a layer on another page is drawn once its page is loaded (the current page is not switched).
      const page = pageHolding(n);
      if (page) await page.loadAsync();
      const png = await n.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
      if (n.removed) { no("gone"); continue; }
      bytes += png.byteLength;
      out.push({ id, name, png });
    } catch (e) {
      console.error("[export] could not draw '" + name + "' for the review picture:", e);
      no(n.removed ? "gone" : "failed");
    }
  }
  return out;
}

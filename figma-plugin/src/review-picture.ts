// The review card's before/after picture (docs/write-plane-spec.md decision 26): which screens a card pictures, and
// drawing them with exportAsync. Reads only: drawing a layer changes nothing in the file and adds no undo step, so a
// window closed mid-drawing leaves nothing behind. When it is drawn, and what the card does with it, is review.ts's.
import { PICTURE_BUDGET_MS, PICTURE_BYTES_MAX, PICTURE_EXPORT_MS, PICTURE_MAX, PICTURE_POLL_MS, PICTURE_SCAN_MS, pictureScale, rankScreens, tooTall, type NoPicture } from "../../bridge/src/review-picture.ts";
import { nodeById } from "./node-lookup";
import { pageHolding } from "./places";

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

/** Look a layer up, waiting at most `ms` and no longer once `stop()` holds: `{node}` (null when the file has no such
 *  layer), or null when it was not waited for. */
export async function lookUp(id: string, stop: () => boolean, ms: number = PICTURE_EXPORT_MS): Promise<{ node: SceneNode | null } | null> {
  if (stop() || ms <= 0) return null;
  let n: BaseNode | null = null;
  try {
    const got = await within(nodeById(id).then((x) => ({ x })), stop, ms);
    if (!got) return null;
    n = got.x;
  } catch { n = null; }
  return { node: isScene(n) ? n : null };
}

/** The screens holding the layers of `ids` (rankScreens: most changed first, at most PICTURE_MAX), how many more, and
 *  every one of them (`all`). Every layer is looked at, each once, until `stop()` holds or PICTURE_SCAN_MS have passed
 *  (one deadline for the whole look, a pending lookup included). `own`: layers pictured as screens of their own (one a
 *  move takes onto a page or into a section): counted once, as themselves, never by the screen they are leaving. */
export async function screensOf(ids: readonly string[], stop: () => boolean, own: readonly string[] = []): Promise<{ ids: string[]; more: number; all: string[] }> {
  const hits: string[] = [];
  const mine = new Set(own);
  const looked = new Set<string>();
  const end = Date.now() + PICTURE_SCAN_MS;
  const over = (): boolean => stop() || Date.now() >= end;
  for (const id of [...own, ...ids]) {
    if (looked.has(id)) continue;
    if (over()) break;
    looked.add(id);
    const got = await lookUp(id, over, end - Date.now());
    const n = got ? got.node : null;
    if (n) hits.push(mine.has(id) ? id : screenOf(n).id);
  }
  const all: string[] = [];
  const seen = new Set<string>();
  for (const h of hits) if (!seen.has(h)) { seen.add(h); all.push(h); }
  return { ...rankScreens(hits), all };
}

/** The first PICTURE_MAX of `ids` that are layers of the file, as they are (a delete's: what goes), and how many more.
 *  Looked up as the drawing looks (lookUp, until `stop()`), within what is left of the side's time from `start`: one
 *  not answered in time is kept, for the drawing to say. */
export async function layersOf(ids: readonly string[], stop: () => boolean, start: number = Date.now()): Promise<{ ids: string[]; names: Map<string, string>; more: number }> {
  const out: string[] = [];
  const names = new Map<string, string>();
  let more = 0;
  for (const id of ids) {
    if (out.indexOf(id) >= 0) continue;
    if (out.length >= PICTURE_MAX) { more++; continue; }
    if (stop()) break;
    const got = await lookUp(id, stop, Math.min(PICTURE_EXPORT_MS, PICTURE_BUDGET_MS - (Date.now() - start)));
    if (!got) { if (stop()) break; out.push(id); continue; }
    if (got.node) { out.push(id); names.set(id, got.node.name); }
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

/** What `p` comes to, or null once `stop()` holds or `ms` have passed (exportAsync cannot be cancelled: one still
 *  running is left to finish, and its result dropped). A rejection is thrown; a late result or rejection is null. */
function within<T>(p: Promise<T>, stop: () => boolean, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve, reject) => {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const late = (): boolean => stop() || Date.now() - started >= ms;
    const settle = (): void => { over = true; if (timer !== undefined) clearTimeout(timer); };
    const look = (): void => {
      timer = undefined;
      if (over) return;
      if (late()) { settle(); resolve(null); return; }
      timer = setTimeout(look, PICTURE_POLL_MS);
    };
    p.then((v) => { if (over) return; settle(); resolve(late() ? null : v); }, (e: unknown) => { if (over) return; settle(); if (late()) resolve(null); else reject(e); });
    timer = setTimeout(look, PICTURE_POLL_MS);
  });
}

/** The size `n` draws at: its render bounds (a line's stroke, a shadow) when Figma has them, else its box. */
function drawnSize(n: SceneNode): { w: number; h: number } {
  const b = "absoluteRenderBounds" in n ? n.absoluteRenderBounds : null;
  return b ? { w: b.width, h: b.height } : { w: n.width, h: n.height };
}

/** Draw each of `ids` as it is now, in order. Each is looked up again right before it is drawn, and again once its page
 *  is loaded (the designer may have changed the file since). Stops starting exports, and waiting on one, once `stop()`
 *  holds; stops starting them PICTURE_BUDGET_MS after `start` (when the side began: its scan or look for screens shares
 *  the time), and keeps none that would pass PICTURE_BYTES_MAX: the rest are said, not drawn. `names` gives a name for a
 *  layer no longer in the file. Never throws. */
export async function drawLayers(ids: readonly string[], stop: () => boolean, names: ReadonlyMap<string, string> = new Map(), start: number = Date.now()): Promise<Drawn[]> {
  const out: Drawn[] = [];
  let bytes = 0;
  // A lookup waits as an export does (lookUp): a Put back clicked meanwhile is not held up by it, and one not waited for
  // says so, never that the layer is gone.
  for (const id of ids) {
    if (stop()) { out.push({ id, name: names.get(id) || "", note: "stopped" }); continue; }
    // Each wait is cut to what is left of the side's time.
    const left = (): number => Math.min(PICTURE_EXPORT_MS, PICTURE_BUDGET_MS - (Date.now() - start));
    const first = await lookUp(id, stop, left());
    if (!first) { out.push({ id, name: names.get(id) || "", note: stop() ? "stopped" : "over-budget" }); continue; }
    let n = first.node;
    const name = n ? n.name : names.get(id) || "";
    const no = (note: NoPicture): void => { out.push({ id, name, note }); };
    const why = (): NoPicture | null => (stop() ? "stopped" : Date.now() - start > PICTURE_BUDGET_MS || bytes >= PICTURE_BYTES_MAX ? "over-budget" : null);
    let w = why();
    if (w) { no(w); continue; }
    try {
      // dynamic-page: a layer on another page is drawn once its page is loaded (the current page is not switched).
      const page = n ? pageHolding(n) : null;
      if (page && (await within(page.loadAsync().then(() => true), stop, left())) === null) { no(stop() ? "stopped" : "over-budget"); continue; }
      const again = await lookUp(id, stop, left());
      if (!again) { no(stop() ? "stopped" : "over-budget"); continue; }
      n = again.node;
      w = why();
      if (w) { no(w); continue; }
      if (!n || !("exportAsync" in n)) { no("gone"); continue; }
      if (hidden(n)) { no("hidden"); continue; }
      const size = drawnSize(n);
      const scale = pictureScale(size.w, size.h);
      if (!scale) { no("empty"); continue; }
      const png = await within(n.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } }), stop, left());
      if (png === null) { no(stop() ? "stopped" : "over-budget"); continue; }
      if (n.removed) { no("gone"); continue; }
      if (bytes + png.byteLength > PICTURE_BYTES_MAX) { no("over-budget"); continue; }
      bytes += png.byteLength;
      out.push({ id, name, png });
    } catch (e) {
      console.error("[export] could not draw '" + name + "' for the review picture:", e);
      no(n && n.removed ? "gone" : "failed");
    }
  }
  return out;
}

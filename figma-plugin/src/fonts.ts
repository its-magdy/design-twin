// The fonts the plugin has loaded (#433). A font stays loaded once it is, yet every figma.loadFontAsync takes about 20 ms
// in Figma, loaded already or not: asked again for each of 500 texts, that was most of the time a re-send took.
//
// Those waits did one more thing: Figma runs the rest of the plugin, and takes what the designer does, only while the
// plugin waits. So a font already loaded is still loaded again once PAUSE_MS have gone by since the last one, and the
// caller checks after it what it checks after any load: "Allow edits" turned off, or a layer changed by hand, partway
// through a long batch is seen.
// A font that is not available is still refused before a batch starts: resolving it loads each font it uses (patch.ts).
// createText alone finds out at its own op, and the batch is put back.
import { nearestNames, quoteList } from "../../bridge/src/name-match.ts";

const PAUSE_MS = 100;

const available = new WeakMap<object, Promise<string[]>>();
const loaded = new Set<string>();
let last = 0;
// Its variation axes are no part of what loads.
const keyOf = (f: FontName): string => f.family + "|" + f.style;

/** Whether the caller can go on without loadFontAgain(f): it is loaded, and a load was waited for just now. */
export function fontReady(f: FontName): boolean {
  const since = Date.now() - last;
  return loaded.has(keyOf(f)) && since >= 0 && since < PAUSE_MS;
}
/** Load `f`; throws what Figma said when it does not load. */
export async function loadFontOrThrow(f: FontName): Promise<void> {
  try { await figma.loadFontAsync(f); } catch (e) { loaded.delete(keyOf(f)); throw e; } finally { last = Date.now(); }
  loaded.add(keyOf(f));
}
/** Why `f` cannot be used, with the closest fonts the file has. They are listed once per `batch` (any object that stands for it). */
export async function fontMissing(f: FontName, batch: object): Promise<string> {
  let names = available.get(batch);
  if (!names) { names = figma.listAvailableFontsAsync().then((fs) => fs.map((x) => x.fontName.family + " " + x.fontName.style), () => []); available.set(batch, names); }
  const near = nearestNames(f.family + " " + f.style, await names);
  return "font '" + f.family + " " + f.style + "' is not available in this file" + (near.length ? "; closest: " + quoteList(near) : "");
}
/** Load `f`; false when it does not load. */
export const loadFontAgain = (f: FontName): Promise<boolean> => loadFontOrThrow(f).then(() => true, () => false);

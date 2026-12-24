// The locked layers of a write, in words (docs/write-plane-spec.md decision 27): a change of one waits for the designer and is named, a
// rule skips it. The plugin finds them (figma-plugin/src/locks.ts); the review card and figma_write's dry run say them
// with these, so the two read the same. Pure and dependency-free: the plugin bundle imports it.

/** A locked layer: locked itself, or inside a locked one (`inside`: that one's name). */
export interface LockedLayer { id: string; name: string; inside?: string }
/** The locked layers of a batch or of a rule: how many, and the first LOCKED_NAMED of them. */
export interface LockedLayers { count: number; layers: LockedLayer[] }

/** The most locked layers named; the rest are counted. */
export const LOCKED_NAMED = 5;

export const lockedLayers = (all: readonly LockedLayer[]): LockedLayers => ({ count: all.length, layers: all.slice(0, LOCKED_NAMED) });

const quoted = (s: string): string => "'" + (s.length > 40 ? s.slice(0, 39) + "…" : s) + "'";
/** "2 locked layers: 'A', 'B' (inside the locked 'Header')", with how many more there are. */
function words(l: LockedLayers): string {
  const names = l.layers.map((x) => quoted(x.name) + (x.inside !== undefined ? " (inside the locked " + quoted(x.inside) + ")" : ""));
  const more = l.count - l.layers.length;
  return l.count + " locked layer" + (l.count === 1 ? "" : "s") + (names.length ? ": " + names.join(", ") : "") + (more > 0 ? " and " + more + " more" : "");
}
/** The batch's line on the card and in the dry run: "Changes 2 locked layers: 'A', 'B'". */
export const lockedLine = (l: LockedLayers): string => "Changes " + words(l);
/** What a rule leaves alone: "skips 2 locked layers: 'A', 'B'". */
export const skippedLocked = (l: LockedLayers): string => "skips " + words(l);

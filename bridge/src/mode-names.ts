// mode-names.ts — how a ModeMap (`resolvedModes`, `variableModes`) names a collection: by its name, or, when two of the
// file's collections have one name, each by its name and key. The plugin writes it and every reader looks it up here.
// Dependency-free and ES2019-safe: the plugin inlines it.
import type { ModeMap } from "./doc-types.ts";

/** The entry of a collection whose name another one has too. */
export const sharedCollectionName = (name: string, key: string): string => name + " (" + key + ")";

/** The mode `modes` gives the collection `name` (`key`: its own key, when known), or undefined. */
export function modeFor(modes: Readonly<ModeMap> | undefined, name: string, key?: string): string | undefined {
  if (!modes) return undefined;
  const own = key === undefined ? undefined : modes[sharedCollectionName(name, key)];
  return own !== undefined ? own : modes[name];
}

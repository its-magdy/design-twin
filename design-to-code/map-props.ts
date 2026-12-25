// map-props.ts — prop names as the component map, the catalog and an instance spell them. A catalog or a map may
// carry Figma's "#id" suffix ("Label#2:0") while an export has it stripped, so props are compared by base name. Two
// distinct keys with one base name are told apart only by their whole keys, when both sides have them: else each reader
// is told and must not pick one.
import { nullProto } from "../bridge/src/json-util.ts";

const propBase = (k: string): string => String(k).split("#")[0] ?? ""; // "Size#12:3" -> "Size"; ?? "": split() always returns at least one piece

export interface BaseProp<T> { orig: string; value: T }
/** Two distinct keys that collapse to one base name; the later one holds `props[base]`. */
export interface PropCollision { base: string; first: string; second: string }
export interface PropsByBase<T> { props: Record<string, BaseProp<T>>; collisions: PropCollision[]; ambiguous: Set<string> }

// null-prototype: a prop whose base name is literally "__proto__"/"constructor" is indexed like any other.
function propsByBase<T>(raw: Record<string, T> | null | undefined): PropsByBase<T> {
  const props: Record<string, BaseProp<T>> = nullProto(), collisions: PropCollision[] = [];
  for (const [orig, value] of Object.entries(raw || {})) {
    const base = propBase(orig), prev = props[base];
    if (prev !== undefined && prev.orig !== orig) collisions.push({ base, first: prev.orig, second: orig });
    props[base] = { orig, value };
  }
  return { props, collisions, ambiguous: new Set(collisions.map((c) => c.base)) };
}

/** The keys of `raw` that share the base name `base`, sorted. */
const keysOfBase = (raw: Record<string, unknown> | null | undefined, base: string): string[] => Object.keys(raw || {}).filter((k) => propBase(k) === base).sort();

/** Two properties of one base name can be compared key by key: both sides have the very same keys of that name. */
function sameKeysOfBase(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined, base: string): boolean {
  const ka = keysOfBase(a, base), kb = keysOfBase(b, base);
  return ka.length > 1 && ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

/** A whole Figma property key, "Name#12:3" (the name may hold a "#" too). A variant axis never has the id: its key is its name. */
const isWholeKey = (k: string): boolean => /#\d+:\d+$/.test(k);

export { propBase, propsByBase, keysOfBase, sameKeysOfBase, isWholeKey };

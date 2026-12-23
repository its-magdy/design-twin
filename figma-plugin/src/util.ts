// Pure helpers shared across the extractor. No Figma API calls here.
import type { JsonObject, JsonValue, XY, CubicBezier, ComponentPropType } from "../../bridge/src/doc-types.ts";
import { ifDefined } from "../../bridge/src/json-util.ts";
import { formatHex } from "../../bridge/src/hex-color.ts";

/**
 * The paints Figma holds after `wanted` was assigned (`now`, read back), with each colour-bound SOLID paint's own
 * opacity set again — or null when nothing needs it. Figma resets a freshly bound paint's opacity to 1 when it is
 * assigned (seen live, #177: a bound fill at 40% landed solid; binding keeps the opacity, assigning drops it), and keeps
 * one set on the paint read back after binding. So a caller assigns, reads back, and assigns this again.
 */
export function boundOpacityAgain(wanted: ReadonlyArray<Paint>, now: ReadonlyArray<Paint>): Paint[] | null {
  let again = false;
  const out = now.map((p, i): Paint => {
    const w = wanted[i];
    if (!w || w.type !== "SOLID" || p.type !== "SOLID" || !p.boundVariables || !p.boundVariables.color) return p;
    const want = w.opacity === undefined ? 1 : w.opacity;
    const has = p.opacity === undefined ? 1 : p.opacity;
    if (Math.abs(want - has) < 1e-6) return p;
    again = true;
    return Object.assign({}, p, { opacity: want });
  });
  return again ? out : null;
}
/** Assign `paints` as `n`'s fills, a bound paint's own opacity kept (boundOpacityAgain). */
export function setFills(n: MinimalFillsMixin, paints: Paint[]): void {
  n.fills = paints;
  const now = n.fills;
  const again = isList(now) ? boundOpacityAgain(paints, now) : null;
  if (again) n.fills = again;
}
/** Assign `paints` as `n`'s strokes, a bound paint's own opacity kept (boundOpacityAgain). */
export function setStrokes(n: MinimalStrokesMixin, paints: Paint[]): void {
  n.strokes = paints;
  const again = boundOpacityAgain(paints, n.strokes);
  if (again) n.strokes = again;
}

// The filesystem-boundary sanitiser lives in pages-layout.ts, which names the page dirs and layer
// files this plugin's own download path writes — esbuild inlines that module into the bundle (main.ts
// already imports it), so re-export rather than keeping a byte-identical second copy that could
// desynchronise asset paths from page/layer paths.
export { fitName, MAX_ASSET_NAME, safe } from "../../bridge/src/pages-layout.ts";

// The timestamp every emitted doc carries. One place to change the format for all of them.
export const exportedAt = (): string => new Date().toISOString();

// 2dp — the single knob on emitted-number precision. A non-number (an optional read that came back
// undefined/null) passes through unchanged.
export function round(n: number): number;
export function round<T>(n: number | T): number | T;
export function round<T>(n: number | T): number | T {
  return typeof n === "number" ? Math.round(n * 100) / 100 : n;
}

// A Figma enum literal -> the lowercased token the IR emits. `toLowerCase()` is typed `string`, so this
// is the ONE place that mapping is asserted — Lowercase<T> is exactly what it computes for an ASCII enum.
export const lower = <T extends string>(s: T): Lowercase<T> => s.toLowerCase() as Lowercase<T>;

// Strip Figma's "#nnn:nn" suffix: everything before the first "#" (the whole key when there is none).
export const propName = (k: string): string => {
  const hash = k.indexOf("#");
  return hash === -1 ? k : k.slice(0, hash);
};

/** The name each component property is emitted under, by its Figma key: the display name, except that two properties of
 *  one name would overwrite each other. Then one keeps the name (the variant axis, whose key has no "#id", else the lowest
 *  key, whatever order Figma lists them in) and every other its whole key, which says both. */
export function propNames(keys: ReadonlyArray<string>): Map<string, string> {
  const owner = new Map<string, string>();
  for (const k of keys.slice().sort()) { // "Label" sorts before "Label#1:0"
    const name = propName(k);
    if (!owner.has(name)) owner.set(name, k);
  }
  return new Map(keys.map((k): [string, string] => { const name = propName(k); return [k, owner.get(name) === k ? name : k]; }));
}

// Figma's ComponentPropertyType, emitted verbatim. doc-types' ComponentPropType lists the same five
// members (SLOT included — kinds.ts maps it to "instance"); this is the one place the two unions are
// held equal, so a new Figma member fails here rather than in design-to-code.
export const propType = (t: ComponentPropertyType): ComponentPropType => t;

// Thrown value -> message string. Same reasoning as `safe` above: one definition in a dependency-free
// module (bridge/src/errmsg.ts) that esbuild inlines into this bundle, so the Node side and the plugin cannot drift.
export { errMsg } from "../../bridge/src/errmsg.ts";

// "Same SVG, modulo Figma's own export noise" — the ONE definition shared with bridge/src/write-out.ts
// (clobber-avoidance) and design-to-code/design-diff.ts (the change diff), so all three agree on what
// counts as a redraw. See bridge/src/svg-normalize.ts for why 1 decimal place, not 2.
export { normalizeSvgText } from "../../bridge/src/svg-normalize.ts";

// The extractor's compaction rule: emit nothing rather than an empty object. One place to change it.
export const nonEmpty = <T extends object>(o: T): T | undefined => (Object.keys(o).length ? o : undefined);

// The same compaction rule applied as an ASSIGNMENT rather than a return: set `key` only when the bag
// has something in it. Inlining `if (Object.keys(x).length) o.k = x` at call sites would put the rule
// in many places and let it quietly diverge from `nonEmpty`; going through here keeps it at one. Assigning
// `nonEmpty(x)` directly is NOT equivalent — that leaves an undefined-valued key on the in-memory
// object (invisible after JSON.stringify, visible to anything that walks Object.keys).
export function putNonEmpty<T, K extends keyof T>(o: T, key: K, v: (T[K] & object) | null | undefined): void {
  const kept = v && nonEmpty(v);
  if (kept) o[key] = kept;
}

// A Figma Vector -> a compact rounded pair. `round`'s precision is meant to be the single knob on
// emitted-geometry size, so every {x,y} in the output goes through here.
export const xy = (v: { x: number; y: number }): XY => ({ x: round(v.x), y: round(v.y) });

// Assign `key` = the rounded vector, but only when the source really is a Vector object. Progressive
// blur / noise offsets are Vectors in normalized object space, so a `typeof === "number"` guard drops
// them silently — this keeps that one correct guard in one place.
export function putXY<K extends string>(o: Partial<Record<K, XY>>, key: K, v: { x: number; y: number } | null | undefined): void {
  if (v && typeof v === "object") o[key] = xy(v);
}

// The exact animation-curve params on a Figma easing — cubic-bezier control points {x1,y1,x2,y2}
// and/or the spring config (its payload shape varies by surface, so pass it through verbatim).
// Shared by prototype transitions and motion keyframes so a new curve field is carried in one place.
export interface EasingCurve { cubicBezier?: CubicBezier; spring?: unknown }
export function easingCurve(ez: { easingFunctionCubicBezier?: CubicBezier; easingFunctionSpring?: unknown }): EasingCurve {
  const o: EasingCurve = {};
  if (ez.easingFunctionCubicBezier) o.cubicBezier = ez.easingFunctionCubicBezier;
  if (ez.easingFunctionSpring) o.spring = ez.easingFunctionSpring;
  return o;
}

// A value read off a union member NEWER than the pinned typings (a `default` branch typed `never`),
// carried through when it is JSON. A real structural walk, not an assertion; it mirrors what
// JSON.stringify would have written (undefined object members dropped, undefined array slots -> null).
export function asJson(v: unknown): JsonValue | undefined {
  if (v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number") return v;
  if (Array.isArray(v)) return v.map((x: unknown) => { const j = asJson(x); return j === undefined ? null : j; });
  if (typeof v === "object") {
    const out: JsonObject = {};
    for (const [k, x] of Object.entries(v)) {
      const j = asJson(x);
      if (j !== undefined) out[k] = j;
    }
    return out;
  }
  return undefined;
}

// Array.isArray's built-in guard narrows a ReadonlyArray<T> to an untyped array (its elements lose T — every
// Plugin API list is readonly); this is the same runtime check with T kept. Test doubles can hand back
// a non-array, and some reads are `T[] | figma.mixed`, hence the wide parameter.
export function isList<T>(v: ReadonlyArray<T> | PluginAPI["mixed"] | null | undefined): v is ReadonlyArray<T> {
  return Array.isArray(v);
}

// One guarded read of a node: its value, or `lost` when Figma throws. A node removed while a walk runs throws on every
// property but its id.
export function readOr<T>(read: () => T, lost: T): T {
  try { return read(); } catch (e) { return lost; }
}

// Dynamic numeric-property read over the SceneNode union (TS can't index a union by a string var).
// Localizes the one unavoidable cast so callers stay typed.
export function numProp(node: unknown, key: string): number | undefined {
  const v = (node as Record<string, unknown>)[key];
  return typeof v === "number" ? v : undefined;
}

// Truthy dynamic property read (for `key in node && node[key]` patterns).
export function anyProp(node: unknown, key: string): unknown {
  return (node as Record<string, unknown>)[key];
}

// A Plugin API colour (channels and alpha 0–1) as the export's hex: bridge/src/hex-color.ts formatHex, the
// formatter design-to-code uses too — "#rrggbb" when the alpha rounds to opaque, else "#rrggbbaa".
export function rgbaToHex(c: { r: number; g: number; b: number; a?: number }): string {
  return formatHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: c.a == null ? 1 : c.a }); // absent (or null) -> opaque; NOT `||`, an alpha of 0 is real
}

// A visible SOLID paint -> hex (folding its opacity into the alpha channel). r/g/b are listed rather than
// spread so the `a` key comes only from opacity, as when it was `a: p.opacity`.
export const solidHex = (p: { color: RGB; opacity?: number }): string => rgbaToHex({ r: p.color.r, g: p.color.g, b: p.color.b, ...ifDefined("a", p.opacity) });

// The visible SOLID paint on top -> hex (used for text run colors). Figma lists paints bottom first, so the LAST one is
// what shows; one at 0% paints nothing and counts only when there is no other.
export function solidFromFills(fills: ReadonlyArray<Paint> | PluginAPI["mixed"] | null | undefined): string | undefined {
  if (!fills || fills === figma.mixed || !Array.isArray(fills)) return undefined;
  const solids = (fills as ReadonlyArray<Paint>).filter((f): f is SolidPaint => f.visible !== false && f.type === "SOLID");
  const shown = solids.filter((f) => f.opacity !== 0);
  const s = shown[shown.length - 1] || solids[solids.length - 1];
  return s ? solidHex(s) : undefined;
}

// The plugin main thread has no btoa/Buffer, so encode bytes to base64 by hand.
// Base64 is ~1.33x the raw size; a JSON array of ints is ~3.5–4x — big win for PNGs.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
// Accumulate into a bounded chunk string rather than one array element per base64 CHARACTER: a 2 MB
// reference PNG would otherwise build a ~2.7M-element array of 1-char strings before join(), which is
// the likeliest heap/GC pressure point in the sandbox (every icon, raster and source image runs this).
const B64_CHUNK = 16384;
export function toBase64(bytes: Uint8Array): string {
  const n = bytes.length;
  let out = "";
  let chunk = "";
  for (let i = 0; i < n; i += 3) {
    // `bytes[i] || 0`: i < n, so bytes[i] is a byte and the `|| 0` only maps 0 to 0 (same value).
    const t = ((bytes[i] || 0) << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    // charAt, not B64[...]: the index is masked to 0..63 on a 64-char string, so both read the same char.
    chunk +=
      B64.charAt((t >> 18) & 63) +
      B64.charAt((t >> 12) & 63) +
      (i + 1 < n ? B64.charAt((t >> 6) & 63) : "=") +
      (i + 2 < n ? B64.charAt(t & 63) : "=");
    if (chunk.length >= B64_CHUNK) { out += chunk; chunk = ""; }
  }
  return out + chunk;
}

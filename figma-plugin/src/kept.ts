// What the designer changed since a write (#285): a put-back (a preview's Put back, a failed batch's) restores a part of a
// layer only while the file still holds what the write left there. A part that reads anything else by then was changed by
// someone else meanwhile: it is kept as they made it, and named in the sentence the put-back returns (write-batch.ts
// Change.restore). When it cannot be told, it counts as theirs.
//
// A change watches the parts it sets, and the ones Figma moves with them (a child's width under a new auto-layout), in
// three readings: `was` as it is made, `settle()` once it has set everything, and `decide()` when the put-back starts,
// before anything goes back (putting one part back can move another). `to(key)` is then what the put-back sets: the old
// value, or the designer's own for a kept part — so a part they changed is also set again if putting back another moved
// it. One put-back takes several changes back, newest first (RestorePass): a part a newer change kept is kept by the older
// ones too, said once, and what a newer change left counts as the write's own.
//
// A value is compared as what it means, not as it reads (`meaning`): a field bound to a variable by the variable alone,
// as its raw value follows the variable's.
import type { RestorePass } from "./write-batch";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const getF = (n: object, k: string): unknown => Reflect.get(n, k);

/** `v` as JSON with every object's keys sorted: two values Figma hands back with their keys in another order compare
 *  equal. */
export function canonical(v: unknown): string {
  if (v === undefined) return "undefined";
  if (typeof v === "symbol") return "mixed";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(getF(v, k))).join(",") + "}";
}
export const same = (a: unknown, b: unknown): boolean => a === b || canonical(a) === canonical(b);

/** `v` without the raw values its bindings decide: wherever an object has `boundVariables`, each bound field is left to
 *  its variable (a paint's colour, a shadow's radius). */
export function meaning(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(meaning);
  if (!isObj(v)) return v;
  const bound = getF(v, "boundVariables");
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) if (!isObj(bound) || !isObj(getF(bound, k))) out[k] = meaning(getF(v, k));
  return out;
}

/** A font without the half a variable decides: its family, or its style. */
export function fontUnder(font: unknown, family: boolean, style: boolean): unknown {
  if (!isObj(font)) return font;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(font)) if (!(k === "family" && family) && !(k !== "family" && style)) out[k] = getF(font, k);
  return out;
}

/** One part of a layer (or a variable, a style) a write watches. */
export interface Part {
  key: string;
  /** what the sentence calls it ("width", "fill"); a part with none is kept without a word */
  label?: string;
  read(): unknown;
  /** what two readings are compared by (`meaning` when absent) */
  view?(v: unknown): unknown;
  /** its value in the sentence ("240"), when a few characters can say it */
  show?(v: unknown): string;
}

export interface Watch {
  readonly on: object;
  /** Watch `p`: it is read now (what a put-back restores). */
  add(p: Part): void;
  has(key: string): boolean;
  /** the value `key` had when it was added */
  was(key: string): unknown;
  /** The write has set everything: what the parts read now is its own (`only`: just these parts, after an await that
   *  set them: whatever else reads differently by then is the designer's, and stays so). */
  settle(only?: readonly string[]): void;
  /** Which parts the designer changed since. `tie`: a kept part `[a, b]` keeps `b` with it, without a word. */
  decide(pass: RestorePass, ties?: ReadonlyArray<readonly [string, string]>): void;
  /** what the put-back leaves `key` at: its old value, or the designer's when it is kept */
  to(key: string): unknown;
  kept(key: string): boolean;
  /** Once everything went back: what was kept, in words (empty when nothing was). */
  finish(pass: RestorePass): string[];
}

/** In RestorePass.kept beside a kept part: its value was the one the change before had, so nobody has named it yet. */
export const unsaid = (key: string): string => "?" + key;

export function watch(on: object): Watch {
  interface Held { part: Part; was: unknown; after?: { v: string }; now?: unknown; kept: boolean; said: boolean; back: boolean; theirs?: boolean }
  const parts = new Map<string, Held>();
  const seen = (h: Held, v: unknown): string => canonical(h.part.view ? h.part.view(v) : meaning(v));
  const get = (key: string): Held => {
    const h = parts.get(key);
    if (!h) throw new Error("'" + key + "' is not watched");
    return h;
  };
  const keep = (h: Held, say: boolean): void => {
    if (h.kept) return;
    h.kept = true;
    h.said = say;
  };
  return {
    on,
    add(p) { if (!parts.has(p.key)) parts.set(p.key, { part: p, was: p.read(), kept: false, said: false, back: false }); },
    has: (key) => parts.has(key),
    was: (key) => get(key).was,
    settle(only) {
      for (const h of parts.values()) {
        const v = seen(h, h.part.read());
        if (!only || only.indexOf(h.part.key) >= 0) { if (!h.theirs) h.after = { v }; } else if (h.after && v !== h.after.v) h.theirs = true;
      }
    },
    decide(pass, ties = []) {
      const before = pass.kept.get(on);
      const left = pass.left.get(on);
      for (const h of parts.values()) {
        const now = h.part.read();
        h.now = now;
        h.kept = false;
        h.said = false;
        h.back = false;
        if (before && before.has(h.part.key)) {
          // A newer change found the designer had put its own old value back: theirs, and news only now that it is not
          // what this one replaced.
          keep(h, before.has(unsaid(h.part.key)) && seen(h, now) !== seen(h, h.was) && h.part.label !== undefined);
          if (h.said) before.delete(unsaid(h.part.key));
          continue;
        }
        // Never settled (a write that failed partway, put back at once): all of it is its own.
        if (!h.after) continue;
        const v = seen(h, now);
        const newer = left && left.get(h.part.key);
        if (v !== h.after.v && !(newer && newer.v === v && newer.was === h.after.v) && !(pass.ours && pass.ours(on, h.part.key))) { keep(h, v !== seen(h, h.was) && h.part.label !== undefined); h.back = v === seen(h, h.was); }
      }
      for (const [a, b] of ties) { const x = parts.get(a), y = parts.get(b); if (x && y && x.kept && !x.back) keep(y, false); }
      for (const h of parts.values()) {
        if (!h.kept) continue;
        let set = pass.kept.get(on);
        if (!set) { set = new Set<string>(); pass.kept.set(on, set); }
        set.add(h.part.key);
        if (h.back) set.add(unsaid(h.part.key));
      }
    },
    to(key) { const h = get(key); return h.kept ? h.now : h.was; },
    kept: (key) => get(key).kept,
    finish(pass) {
      const out: string[] = [];
      const labels = new Set<string>();
      let left = pass.left.get(on);
      if (!left) { left = new Map<string, { v: string; was: string }>(); pass.left.set(on, left); }
      for (const h of parts.values()) {
        const v = seen(h, h.part.read());
        left.set(h.part.key, { v, was: seen(h, h.was) });
        const label = h.part.label;
        if (!h.said || label === undefined || labels.has(label)) continue;
        labels.add(label);
        const value = h.part.show ? h.part.show(h.now) : "";
        // Theirs, but it could not stay beside what went back (a width that fills an auto-layout the write had added).
        out.push(label + (value ? " " + value : "") + (v === seen(h, h.now) ? "" : " (not quite as it was: it depended on what was put back)"));
      }
      return out;
    },
  };
}

/** "its text “Pay now” and its width 240" */
const listed = (parts: readonly string[]): string => {
  const own = parts.map((p) => "its " + p);
  return own.length > 1 ? own.slice(0, -1).join(", ") + " and " + own[own.length - 1] : own.join("");
};
/** The sentence for the parts of `who` a put-back kept: "'Title' (1:2) keeps its text “Pay now”, changed since". */
export const keptSentence = (who: string, parts: readonly string[]): string => who + " keeps " + listed(parts) + ", changed since";
/** Several sentences as the one a restore returns (nothing when there is none). */
export const joined = (sentences: readonly string[]): string | undefined => (sentences.length ? sentences.join("; ") : undefined);

/** A few characters of a text, quoted. */
export const quoted = (s: unknown): string => { const t = String(s); return "“" + (t.length > 40 ? t.slice(0, 39) + "…" : t) + "”"; };

/** A size axis as the file decides it: `size`, and the sizing mode it has. An axis that hugs its content or fills its
 *  parent has no size of its own: only its mode is anyone's change. */
export interface Axis { size: number; sizing: unknown; bound: string | null; follows: boolean }
type AxisKey = "width" | "height";
const SIZING_OF = { width: "layoutSizingHorizontal", height: "layoutSizingVertical" } as const;

function readAxis(n: SceneNode, k: AxisKey): Axis {
  const sizing = getF(n, SIZING_OF[k]);
  const auto = n.type === "TEXT" ? n.textAutoResize : "NONE";
  const follows = sizing === "FILL" || sizing === "HUG" || auto === "WIDTH_AND_HEIGHT" || (auto === "HEIGHT" && k === "height");
  return { size: n[k], sizing, bound: boundId(n, k), follows };
}
/** A length to within Figma's float noise. */
const fine = (n: number): number => Math.round(n * 1000) / 1000;
const axisView = (v: unknown): unknown => {
  const a = v as Axis;
  return a.follows ? { follows: a.sizing === "FILL" ? "FILL" : "HUG" } : a.bound !== null ? { bound: a.bound } : { size: fine(a.size) };
};
const axisShown = (v: unknown): string => { const a = v as Axis; return a.sizing === "FILL" ? "(fill)" : String(Math.round(a.size * 100) / 100); };
/** Watch `n`'s width and height, each with how it is decided. */
export function addSize(w: Watch, n: SceneNode): void {
  for (const k of ["width", "height"] as const) w.add({ key: k, label: k, read: () => readAxis(n, k), view: axisView, show: axisShown });
}
/** The size `w` puts `n` back to: an axis that follows its content or parent now, as it will again, is left to it. */
export function sizeTo(w: Watch, n: SceneNode): { width: number; height: number } {
  const of = (k: AxisKey): number => {
    const to = w.to(k) as Axis;
    const now = readAxis(n, k);
    return to.follows && now.follows && to.sizing === now.sizing ? n[k] : to.size;
  };
  return { width: of("width"), height: of("height") };
}
/** Give `n` the size `to`. A resize fixes both sides and a text's box: how a side it did not change is decided, and the
 *  text's resizing, are as they were after it. */
export function resizeTo(n: SceneNode, to: { width: number; height: number }): void {
  if ((n.width === to.width && n.height === to.height) || !("resize" in n)) return;
  const auto = n.type === "TEXT" ? n.textAutoResize : null;
  const sides = (["width", "height"] as const).filter((k) => n[k] === to[k]).map((k) => [sizingField(k), getF(n, sizingField(k))] as const);
  n.resize(to.width, to.height);
  if (n.type === "TEXT" && auto !== null && n.textAutoResize !== auto) n.textAutoResize = auto;
  for (const [k, v] of sides) if ((v === "FILL" || v === "HUG") && getF(n, k) !== v) Reflect.set(n, k, v);
}
/** The sizing mode `w` puts the axis `k` back to (undefined: the node has none). */
export const sizingTo = (w: Watch, k: AxisKey): unknown => (w.to(k) as Axis).sizing;
export const sizingField = (k: AxisKey): "layoutSizingHorizontal" | "layoutSizingVertical" => SIZING_OF[k];

/** Whether `n` is where its layers are, and as large as they are. */
export const isGroup = (n: BaseNode | null): boolean => !!n && GROUPS.indexOf(n.type) >= 0; // its type read once: a call into Figma
const GROUPS: readonly string[] = ["GROUP", "BOOLEAN_OPERATION", "TRANSFORM_GROUP"];

/** `n`'s x or y: in its parent's auto-layout flow the layout sets it, so only outside one is it anyone's change. */
interface Coord { v: number; flows: boolean }
/** Whether `n`'s place is its parent's auto-layout's to give. */
export function inFlow(n: SceneNode): boolean {
  const p = n.parent;
  return !!p && "layoutMode" in p && p.layoutMode !== "NONE" && !("layoutPositioning" in n && n.layoutPositioning === "ABSOLUTE");
}
export function addPlace(w: Watch, n: SceneNode): void {
  const flows = (): boolean => inFlow(n);
  for (const k of ["x", "y"] as const) w.add({
    key: k, label: "position", read: (): Coord => ({ v: n[k], flows: flows() }),
    view: (v) => { const c = v as Coord; return c.flows ? "flow" : fine(c.v); },
  });
}
export const coordTo = (w: Watch, k: "x" | "y"): number => (w.to(k) as Coord).v;

/** The id of the variable `n`'s field `k` is bound to, or null. */
export function boundId(n: object, k: string): string | null {
  const bv: unknown = "boundVariables" in n ? getF(n, "boundVariables") : undefined;
  const a: unknown = isObj(bv) ? getF(bv, k) : undefined;
  const id = isObj(a) ? getF(a, "id") : undefined;
  return typeof id === "string" ? id : null;
}
/** A plain field with the variable it is bound to: bound, it is its variable; else its value. */
export interface Field { v: unknown; bound: string | null }
export function addField(w: Watch, n: object, k: string, label: string): void {
  w.add({ key: k, label, read: (): Field => ({ v: getF(n, k), bound: boundId(n, k) }), view: (v) => { const f = v as Field; return f.bound !== null ? { bound: f.bound } : { v: meaning(f.v) }; } });
}
export const fieldTo = (w: Watch, k: string): unknown => (w.to(k) as Field).v;

/** Paints or effects with the style they come from: a style decides them, so it is what is compared. */
export interface Styled { v: unknown; style: unknown }
export function addStyled(w: Watch, n: object, k: "fills" | "strokes" | "effects", link: string, label: string): void {
  w.add({ key: k, label, read: (): Styled => ({ v: getF(n, k), style: link in n ? getF(n, link) : undefined }),
    view: (v) => { const s = v as Styled; return typeof s.style === "string" && s.style ? { style: s.style } : { v: meaning(s.v) }; } });
}
export const styledTo = (w: Watch, k: string): Styled => w.to(k) as Styled;

// The review card's lines (docs/write-plane-spec.md decision 18): what a write batch is about to do, in the words a
// designer reads — "30 layers: radius 6 → 20, opacity 100% → 80%", "Variable 'color/accent': #3b82f6 → #16a34a — 40
// layers follow", "New frame 'Settings card', 320 wide, height hugs content — lands right of the existing frames". No
// node ids, no rollback or check details: those stay in the dry run's sentences (commands.ts reviewLines), which the
// card keeps behind its collapsed "Details".
//
// Pure, like the dry run's preview it sits beside: the ops say what changes to what; what only the file knows — a
// layer's name and the value it holds now, how many layers follow a source edit, where a new frame lands — comes in
// as one OpRead per op, read by the plugin (figma-plugin/src/review-reads.ts) once the batch has resolved. A field the
// plugin could not read just shows its new value.
//
// Ops that set the same fields to the same values become one line ("30 layers: …"); old values that differ between
// the layers read "mixed".
import type { WriteOp } from "./commands.ts";
import { skippedLocked, type LockedLayers } from "./lock-spec.ts";
import { formatHex, parseHexColor } from "./hex-color.ts";
import { checkPatch, isPatchSet } from "./patch-spec.ts";
import { checkRule, describeWhere } from "./rule-spec.ts";
import { checkStyleSet, isStyleSet } from "./source-spec.ts";
import { checkCreateStyles, checkCreateVariables } from "./create-spec.ts";
import { checkTree } from "./tree-check.ts";
import { componentRootOf } from "./component-spec.ts";
import { sizePhrase, type TreeNodeSpec } from "./tree-spec.ts";
import { gradientKindWord } from "./gradient-spec.ts";
import { effectWord } from "./bind-values.ts";
import { isReactionList, reactionsText } from "./reaction-spec.ts";
import { swapPlanText, type SwapPlan } from "./swap-spec.ts";

/** What the file says about one op, for its line. Every field is optional: a read that failed leaves it out. */
export interface OpRead {
  /** the layer, variable or style it changes, by name */
  name?: string;
  /** the main component the op changes (it is one, or its layer is inside one, or it goes with a delete), by name */
  component?: string;
  /** the value each field it sets holds now, in the spec's own vocabulary (a colour as "#rrggbb", fills as the spec's
   *  paints with the variable each is bound to in `tokens`, an opacity as 0–1); any other value bound to a variable as
   *  {boundTo, value} (BoundValue); a setVariable's by mode name */
  old?: Record<string, unknown>;
  /** how many layers and instances follow a source edit (the ones this plugin session made included) */
  follows?: number;
  /** what follows it could not all be read: `follows` is what was found, not all there may be */
  followsUnread?: boolean;
  /** a main component: how many of those are locked (they follow it all the same) */
  followsLocked?: number;
  /** a new tree: where it lands ("right of the existing frames", "at 40, 120"), and on which page when not the current */
  lands?: string;
  /** a keyed createTree re-send or a component re-send: what it updates in place, by name; a create table: the existing
   *  variables or styles it gives another value, by name (a few, then how many more) */
  updates?: string;
  /** a keyed createTree re-send or a component re-send: how many layers it removes (an instance is one) */
  removes?: number;
  /** a keyed createTree re-send or a component re-send: each layer it builds anew whose hand edits the new one will not
   *  have (a font, a line height, a colour the designer set), a sentence each */
  loses?: string[];
  /** a component re-send: the property defaults it replaces (as the file has them now), the properties it deletes and what
   *  it keeps of the designer's changes to them, a sentence each */
  properties?: { edits: Array<{ name: string; from: string; to: string }>; deletes: string[]; keeps: string[] };
  /** move / createFrame / createText: the parent, by name */
  parent?: string;
  /** delete: how many layers go with the one named (an instance is one layer), and how many of all it takes this plugin
   *  session did not create */
  inside?: number;
  existing?: number;
  /** patchWhere: how many layers the rule matches, and how many on each page (in the file's order) */
  matched?: number;
  pages?: Array<{ page: string; count: number }>;
  /** patchWhere: the locked layers the rule fits, which it skips */
  skipped?: LockedLayers;
  /** patchWhere: the fields whose old value differs between the matches (they read "mixed"; `old` has the shared ones) */
  mixed?: string[];
  /** setReactions: each node action's destination by the name the file has, in the op's order */
  destinations?: string[];
  /** annotate: the layer has this text already, so nothing changes */
  noted?: true;
  /** replaceWithInstance: what the swap carries over and loses (the layer is `name`) */
  swap?: SwapPlan;
}

/** One value change on a line: `from` absent when the old value could not be read. */
export interface CardRow { field: string; from?: string; to: string }

/** One line of the card: `head`, then its rows ("radius 6 → 20, …"), then `tail` ("— 40 layers follow"). `ops`: the
 *  indexes of the ops it stands for. */
export interface CardLine { head: string; rows: CardRow[]; tail?: string; ops: number[] }

/** A line as one plain sentence (the window draws the same parts with colour swatches). */
export function lineText(l: CardLine): string {
  return l.head + (l.rows.length ? ": " + l.rows.map(rowText).join(", ") : "") + (l.tail ? " — " + l.tail : "");
}
export function rowText(r: CardRow): string {
  return (r.field ? r.field + " " : "") + (r.from !== undefined ? r.from + " → " : "→ ") + r.to;
}

const plural = (n: number, one: string, many: string = one + "s"): string => n + " " + (n === 1 ? one : many);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const cut = (s: string, n = 40): string => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** A value a layer holds now through a variable: the variable's name, and the value it gives. */
export interface BoundValue { boundTo: string; value: unknown }
const isBound = (v: unknown): v is BoundValue => isObj(v) && typeof v.boundTo === "string" && "value" in v;

const boundWords = (v: BoundValue, value: string): string => "variable '" + v.boundTo + "' (" + value + ")";

/** A colour and its opacity ("#3b82f6 at 50%"): a hex's fourth pair and the paint's own opacity are one number here. */
function colourText(hex: string, opacity: unknown): string {
  const c = parseHexColor(hex);
  const alpha = c && c.a !== undefined ? c.a : 1;
  // Its own alpha is in the number, so out of the hex (a short form written long).
  const solid = c && c.a !== undefined ? formatHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: 1 }) : hex;
  return solid + atOpacity(alpha * (typeof opacity === "number" ? opacity : 1));
}
const atOpacity = (a: number): string => (Math.round(a * 100) < 100 ? " at " + Math.round(a * 100) + "%" : "");

/** A number of a gradient's place, to 3 decimals: what the file gives back is a 32-bit float. */
const r3 = (v: unknown): string => (typeof v === "number" ? String(Math.round(v * 1000) / 1000 || 0) : "?");
/** A gradient paint: its kind and its stops' colours ("linear gradient #6366f1 → #ec4899"), the first and the last when
 *  there are more than three, then the paint's own opacity. `max` Infinity says every stop with its place, and the
 *  transform. */
function gradientText(p: Record<string, unknown>, max: number): string {
  const kind = gradientKindWord(p.kind);
  const stops = (Array.isArray(p.stops) ? p.stops : []).map((s: unknown): string => {
    if (!isObj(s)) return "?";
    const name = isObj(s.tokens) && typeof s.tokens.color === "string" ? s.tokens.color : undefined;
    const colour = typeof s.color === "string" ? colourText(s.color, undefined) : "?";
    return (name !== undefined ? "variable '" + name + "' (" + colour + ")" : colour) + (max === Infinity ? " (" + r3(s.pos) + ")" : "");
  });
  const shown = max === Infinity || stops.length <= 3 ? stops.join(" → ") : stops[0] + " → … → " + stops[stops.length - 1] + " (" + stops.length + " stops)";
  const opacity = typeof p.opacity === "number" && Math.round(p.opacity * 100) < 100 ? ", opacity " + Math.round(p.opacity * 100) + "%" : "";
  const place = max === Infinity && Array.isArray(p.transform) ? ", transform " + p.transform.map((row: unknown) => "[" + (Array.isArray(row) ? row.map(r3).join(", ") : "?") + "]").join(" ") : "";
  return (kind ? kind + " " : "") + "gradient" + (shown ? " " + shown : "") + opacity + place;
}
/** One paint: its colour or its variable (with the colour, when known), a gradient's kind and colours, "image", or its kind; then its opacity. `max`
 *  Infinity says which image too. */
function paintText(p: unknown, max: number): string {
  if (!isObj(p)) return "paint";
  if (p.type === "gradient") return gradientText(p, max);
  const name = isObj(p.tokens) && typeof p.tokens.color === "string" ? p.tokens.color : undefined;
  const colour = typeof p.color === "string" ? colourText(p.color, p.opacity) : undefined;
  if (name !== undefined) return "variable '" + name + "'" + (colour !== undefined ? " (" + colour + ")" : typeof p.opacity === "number" ? atOpacity(p.opacity) : "");
  if (colour !== undefined) return colour;
  const file = max === Infinity && p.type === "image" ? (typeof p.file === "string" ? " " + p.file : typeof p.hash === "string" ? " " + p.hash.slice(0, 8) : "") : "";
  return (typeof p.type === "string" ? p.type : "paint") + file + (typeof p.opacity === "number" ? atOpacity(p.opacity) : "");
}
/** A paint list in a few words: its first paint, "none" (later paints are said as "+N", or each one with `max` Infinity). */
function paintsText(v: unknown[], max: number): string {
  if (!v.length) return "none";
  if (max === Infinity) return v.map((p) => paintText(p, max)).join(" + ");
  return paintText(v[0], max) + (v.length > 1 ? " +" + (v.length - 1) : "");
}

/** One effect: effectWord, whether it shows behind its layer, and the variables its values are bound to. */
function effectText(e: unknown): string {
  const f = isObj(e) ? e : {};
  const tokens = isObj(f.tokens) ? f.tokens : {};
  const bound = Object.keys(tokens).filter((k) => tokens[k] !== undefined).map((k) => k + " from variable '" + String(tokens[k]) + "'");
  return effectWord(e, true) + (f.behindNode === true ? " behind the layer" : "") + (bound.length ? " (" + bound.join(", ") + ")" : "");
}
/** A list of effects in a few words: its first, "none" (the others as "+N", or each one with `max` Infinity). */
function effectsText(v: unknown[], max: number): string {
  if (!v.length) return "none";
  return max === Infinity ? v.map(effectText).join(" + ") : effectText(v[0]) + (v.length > 1 ? " +" + (v.length - 1) : "");
}

const TEXT_FIELDS = ["text", "characters", "runs"];
/** The characters a text field's value holds, or null when it is another kind of field or value. */
function charactersOf(field: string, v: unknown): string | null {
  if (TEXT_FIELDS.indexOf(field) < 0) return null;
  if (typeof v === "string") return v;
  return field === "runs" && Array.isArray(v) ? v.map((r) => (isObj(r) && typeof r.text === "string" ? r.text : "")).join("") : null;
}

/** A value in a few words, the way the card shows it. `field` says how to read a number (opacity as a percentage);
 *  `max` is where a long one is cut (Infinity: the whole value, what two values are compared by). */
export function valueText(field: string, v: unknown, max = 40): string {
  if (v === undefined) return "—";
  if (v === null) return "none";
  if (isBound(v)) return boundWords(v, valueText(field, v.value, max));
  if (typeof v === "number") return field === "opacity" ? Math.round(v * 100) + "%" : String(Math.round(v * 100) / 100);
  if (typeof v === "boolean") return field === "hidden" ? (v ? "hidden" : "shown") : v ? "on" : "off";
  const chars = charactersOf(field, v);
  if (chars !== null) return textWords(cut(chars, max), v);
  if (typeof v === "string") return cut(v, max);
  if (Array.isArray(v) && field === "effects") return effectsText(v, max);
  if (Array.isArray(v)) return field === "fills" || field === "strokes" || field === "paints" || field === "fill" ? paintsText(v, max) : cut(v.map((x) => valueText("", x, max)).join(", "), max);
  if (isObj(v)) {
    if (typeof v.aliasOf === "string") return "alias of '" + v.aliasOf + "'";
    if ((field === "lineHeight" || field === "letterSpacing") && typeof v.unit === "string") return v.unit === "auto" ? "auto" : String(v.value) + (v.unit === "percent" ? "%" : " px");
    if (field === "box" && !isBound(v.w) && !isBound(v.h) && (typeof v.w === "number" || typeof v.h === "number")) return (typeof v.w === "number" ? v.w : "…") + "×" + (typeof v.h === "number" ? v.h : "…");
    if (field === "strokes" && Array.isArray(v.paints)) return paintsText(v.paints, max) + (typeof v.weight === "number" ? ", " + v.weight + " px" : "");
    return cut(Object.keys(v).map((k) => k + " " + valueText(k, v[k], max)).join(", "), max);
  }
  return cut(String(v), max);
}
/** A text's characters quoted, and how many styled runs it has (each run's formatting would not fit a row). */
const textWords = (chars: string, v: unknown): string => "“" + chars + "”" + (Array.isArray(v) ? " in " + v.length + " styled run" + (v.length === 1 ? "" : "s") : "");

/** `a` and `b` cut to the part where they start to differ, a few characters before it kept ("…, until 5 May"). */
function cutAtChange(a: string, b: string): [string, string] {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let from = Math.max(0, i - 12);
  const low = a.charCodeAt(from);
  if (from && low >= 0xdc00 && low <= 0xdfff) from--; // never half of a character
  const part = (s: string): string => (from ? "…" : "") + cut(s.slice(from), from ? 39 : 40);
  return [part(a), part(b)];
}

/** An old and a new value of one field, in a few words each: the short forms, unless those read the same and the values
 *  do not. Then the part that differs is shown, so a change never reads "x → x". */
export function changeText(field: string, from: unknown, to: unknown): { from: string; to: string } {
  const short = { from: valueText(field, from), to: valueText(field, to) };
  const held = isBound(from) ? from.value : from; // a text bound to a variable: compared by its characters too
  const a = charactersOf(field, held), b = charactersOf(field, to);
  if (a !== null && b !== null) {
    if (a === b || cut(a) !== cut(b)) return short;
    const [x, y] = cutAtChange(a, b);
    return { from: isBound(from) ? boundWords(from, textWords(x, held)) : textWords(x, held), to: textWords(y, to) };
  }
  if (short.from !== short.to) return short;
  const wide = [valueText(field, from, Infinity), valueText(field, to, Infinity)] as const;
  if (wide[0] === wide[1]) return short;
  const [x, y] = cutAtChange(wide[0], wide[1]);
  return { from: x, to: y };
}

/** One field's row for a group of layers: the old value they share → the new one, or "mixed" when theirs differ. No
 *  `from` when one of them could not be read: never a wrong one. */
function fieldRow(field: string, to: unknown, reads: ReadonlyArray<OpRead | undefined>): CardRow {
  const seen = new Map<string, unknown>();
  for (const r of reads) {
    if (!r || !r.old || !(field in r.old)) return { field, to: valueText(field, to) };
    seen.set(valueText(field, r.old[field], Infinity), r.old[field]);
  }
  if (seen.size !== 1) return { field, to: valueText(field, to), ...(seen.size ? { from: "mixed" } : {}) };
  return { field, ...changeText(field, [...seen.values()][0], to) };
}
/** A setFill's row: the paints it replaces → its one colour. */
const fillRow = (color: unknown, reads: ReadonlyArray<OpRead | undefined>): CardRow => fieldRow("fill", [{ type: "solid", color: String(color) }], reads);

/** What a designer calls each field of a text's font. */
const FONT_WORDS: Readonly<Record<string, string>> = { family: "font", weight: "font weight", size: "font size", lineHeight: "line height", letterSpacing: "letter spacing", case: "letter case", decoration: "decoration", align: "alignment", valign: "vertical alignment", variationSettings: "font axes" };
/** A font's rows, one per field it sets: the old one and the new one both fit. */
function fontRows(font: Record<string, unknown>, reads: ReadonlyArray<OpRead | undefined>): CardRow[] {
  const inside = reads.map((r): OpRead | undefined => (r && r.old && isObj(r.old.font) ? { old: r.old.font } : undefined));
  return Object.keys(FONT_WORDS).filter((k) => font[k] !== undefined).map((k) => ({ ...fieldRow(k, font[k], inside), field: FONT_WORDS[k] || k }));
}
/** The rows of a set of fields: old (across the group) → new. */
function fieldRows(set: Record<string, unknown>, fields: readonly string[], reads: ReadonlyArray<OpRead | undefined>): CardRow[] {
  return fields.flatMap((f) => { const font = set[f]; return f === "font" && isObj(font) ? fontRows(font, reads) : [fieldRow(f, font, reads)]; });
}

/** "Layer 'Title'", or "A layer" when the plugin could not read its name (never its id: the card has none). */
const named = (kind: string, r: OpRead | undefined): string => (r && r.name ? kind + " '" + r.name + "'" : "A " + kind.toLowerCase());

/** A follow count in words, for a source edit's tail. What could not be read is never "nothing uses it". */
const followTail = (r: OpRead | undefined): string | undefined => {
  if (!r || (typeof r.follows !== "number" && !r.followsUnread)) return undefined;
  const locked = r.followsLocked ? (r.follows === 1 ? ", and it is locked" : ", " + r.followsLocked + " of them locked") : "";
  if (r.followsUnread) return r.follows ? "at least " + plural(r.follows, "layer follows", "layers follow") + locked + " (not all of what uses it could be read)" : "what uses it could not be read";
  return r.follows ? plural(r.follows, "layer follows", "layers follow") + locked : "nothing uses it yet";
};

/** The start of a source edit's line on a layer in a main component: "Main component 'Card', layer 'Title'". */
const mainHead = (r: OpRead, kind = "layer"): string =>
  "Main component '" + String(r.component) + "'" + (r.name && r.name !== r.component ? ", " + kind + " '" + r.name + "'" : "");

/** A createFrame / createText's tail: where it goes, and inside a main component what follows it (a source edit). */
const createdTail = (r: OpRead | undefined): string =>
  (r && r.parent ? "inside '" + r.parent + "'" : "on the current page") + (r && r.component !== undefined ? " (main component '" + r.component + "'; " + String(followTail(r)) + ")" : "");

/** A create table's tail: what it changes of what the file has (a source edit, with what follows it), or the rule. */
const createTail = (r: OpRead | undefined): string =>
  r && r.updates !== undefined ? "changes " + r.updates + " in place" + (followTail(r) ? "; " + String(followTail(r)) : "") : "new names are created, names the file has are updated";

/** The card's lines for `ops`, `reads[i]` being what the file said about op i (absent: nothing read). */
export function cardLines(ops: readonly WriteOp[], reads: ReadonlyArray<OpRead | undefined> = []): CardLine[] {
  const lines: CardLine[] = [];
  // Ops of one kind that set the same thing (a patch's `set`, a fill's colour, a text): one line, by this key.
  const groups = new Map<string, CardLine & { reads: Array<OpRead | undefined>; build: (ls: CardLine & { reads: Array<OpRead | undefined> }) => void }>();
  const group = (key: string, i: number, build: (g: CardLine & { reads: Array<OpRead | undefined> }) => void): void => {
    const g = groups.get(key);
    if (g) { g.ops.push(i); g.reads.push(reads[i]); return; }
    const fresh = { head: "", rows: [], ops: [i], reads: [reads[i]], build };
    groups.set(key, fresh);
    lines.push(fresh);
  };
  ops.forEach((o, i) => {
    const r = reads[i];
    switch (o.op) {
      case "patch": {
        if (!isPatchSet(o.set)) { lines.push({ head: "Layer change", rows: [], ops: [i] }); return; }
        const set: Record<string, unknown> = { ...o.set };
        // In the order the agent wrote them (the checked list says which count).
        const checked = checkPatch(o.set).summary.fields as string[];
        const fields = Object.keys(set).filter((k) => checked.indexOf(k) >= 0);
        // A layer inside a main component is a source edit: its own line, with what follows it.
        if (r && r.component !== undefined) {
          const tail = followTail(r);
          lines.push({ head: mainHead(r), rows: fieldRows(set, fields, [r]), ...(tail ? { tail } : {}), ops: [i] });
          return;
        }
        group("patch " + JSON.stringify(o.set), i, (g) => {
          g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural(g.ops.length, "layer");
          g.rows = fieldRows(set, fields, g.reads);
        });
        return;
      }
      case "patchWhere": {
        // Its own line, never grouped: the count, the rule, the change, and the pages it lands on.
        const rule = checkRule({ ...o }, "op").rule;
        if (!rule || !isPatchSet(o.set)) { lines.push({ head: "Layers picked by a rule", rows: [], ops: [i] }); return; }
        const set: Record<string, unknown> = { ...o.set };
        const checked = checkPatch(o.set).summary.fields as string[];
        const fields = Object.keys(set).filter((k) => checked.indexOf(k) >= 0);
        const mixed = r && r.mixed ? r.mixed : [];
        const rows = fields.flatMap((f): CardRow[] => (mixed.indexOf(f) >= 0 ? [{ field: f, from: "mixed", to: valueText(f, set[f]) }] : fieldRows(set, [f], [r])));
        const count = r && typeof r.matched === "number" ? plural(r.matched, "layer") : "Layers";
        const pages = r && r.pages ? r.pages : [];
        const shown = pages.slice(0, 3).map((p) => "'" + p.page + "' (" + p.count + ")").join(", ");
        const more = pages.length > 3 ? " and " + plural(pages.length - 3, "more page") : "";
        const tail = [...(pages.length ? ["on " + shown + more] : []), ...(r && r.skipped ? [skippedLocked(r.skipped)] : [])].join("; ");
        lines.push({ head: count + " matching " + describeWhere(rule.where), rows, ...(tail ? { tail } : {}), ops: [i] });
        return;
      }
      case "setFill":
        // A layer inside a main component: a source edit, on a line of its own with what follows it (as a patch's).
        if (r && r.component !== undefined) {
          const tail = followTail(r);
          lines.push({ head: mainHead(r), rows: [fillRow(o.color, [r])], ...(tail ? { tail } : {}), ops: [i] });
          return;
        }
        group("fill " + String(o.color), i, (g) => {
          g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural(g.ops.length, "layer");
          g.rows = [fillRow(o.color, g.reads)];
        });
        return;
      case "setText":
        if (r && r.component !== undefined) {
          const tail = followTail(r);
          lines.push({ head: mainHead(r, "text"), rows: [fieldRow("text", o.text || "", [r])], ...(tail ? { tail } : {}), ops: [i] });
          return;
        }
        group("text " + JSON.stringify(o.text), i, (g) => {
          g.head = g.ops.length === 1 ? named("Text", g.reads[0]) : plural(g.ops.length, "text");
          g.rows = [fieldRow("text", o.text || "", g.reads)];
        });
        return;
      case "setVariableMode":
      case "clearVariableMode": {
        const to = o.op === "clearVariableMode" ? "inherited" : "'" + String(o.mode) + "'";
        const row: CardRow = { field: "'" + String(o.collection) + "' mode", to };
        // In a main component: a source edit, on a line of its own with what follows it (as a patch's).
        if (r && r.component !== undefined) {
          const tail = followTail(r);
          lines.push({ head: mainHead(r), rows: [row], ...(tail ? { tail } : {}), ops: [i] });
          return;
        }
        group("mode " + String(o.collection) + " " + to, i, (g) => {
          g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural(g.ops.length, "layer");
          g.rows = [row];
        });
        return;
      }
      case "setReactions": {
        const list = isReactionList(o.reactions) ? o.reactions : [];
        const rowOf = (reads: ReadonlyArray<OpRead | undefined>): CardRow => {
          // How many it had (the plugin reads the count; the old interactions themselves are in the file to see).
          const had = new Set<string>();
          for (const x of reads) { const n = x && x.old ? x.old.prototype : undefined; had.add(typeof n === "number" ? (n ? plural(n, "interaction") : "none") : "?"); }
          const from = had.has("?") ? undefined : had.size === 1 ? [...had][0] : "mixed";
          const first = reads[0];
          return { field: "prototype", to: cut(reactionsText(list, first && first.destinations ? first.destinations : []), 160), ...(from !== undefined ? { from } : {}) };
        };
        // In a main component: a source edit, on a line of its own with what follows it (as a patch's).
        if (r && r.component !== undefined) {
          const tail = followTail(r);
          lines.push({ head: mainHead(r), rows: [rowOf([r])], ...(tail ? { tail } : {}), ops: [i] });
          return;
        }
        group("reactions " + JSON.stringify(o.reactions), i, (g) => {
          g.head = g.ops.length === 1 ? named("Layer", g.reads[0]) : plural(g.ops.length, "layer");
          g.rows = [rowOf(g.reads)];
        });
        return;
      }
      case "setFlowStart":
      case "clearFlowStart": {
        const to = o.op === "clearFlowStart" ? "none" : "'" + String(o.name) + "'";
        const was = r && r.old && "flow" in r.old ? r.old.flow : undefined;
        const from = was === undefined ? undefined : typeof was === "string" ? "'" + was + "'" : "none";
        lines.push({ head: named("Frame", r), rows: [{ field: "flow start", to, ...(from !== undefined ? { from } : {}) }], ops: [i] });
        return;
      }
      // The whole text, never cut: it is what everyone with the file will read.
      case "annotate": {
        const tail = r && r.noted ? "already there, so nothing changes" : r && r.component !== undefined ? followTail(r) : undefined;
        lines.push({ head: (r && r.component !== undefined ? mainHead(r) : named("Layer", r)) + ": " + (r && r.noted ? "annotation" : "new annotation") + " “" + String(o.text) + "”", rows: [], ...(tail ? { tail } : {}), ops: [i] });
        return;
      }
      case "setVariable": {
        const vals: Array<[string, unknown]> = o.value !== undefined ? [["", o.value]] : isObj(o.values) ? Object.entries(o.values) : [];
        const rows = vals.map(([mode, v]): CardRow => {
          const was = r && r.old ? (mode === "" ? Object.values(r.old)[0] : r.old[mode]) : undefined;
          return { field: mode, ...(was !== undefined ? changeText("", was, v) : { to: valueText("", v) }) };
        });
        const tail = followTail(r);
        // By the name the file resolved (the op may select it by id or key: those stay in Details).
        lines.push({ head: named("Variable", r), rows, ...(tail ? { tail } : {}), ops: [i] });
        return;
      }
      case "setStyle": {
        const set: Record<string, unknown> = isStyleSet(o.set) ? { ...o.set } : {};
        const fields = isStyleSet(o.set) ? (checkStyleSet(o.set).summary.fields as string[]) : [];
        const tail = followTail(r);
        lines.push({ head: named("Style", r), rows: fieldRows(set, fields, [r]), ...(tail ? { tail } : {}), ops: [i] });
        return;
      }
      case "createTree": {
        const spec = o.tree as TreeNodeSpec | undefined;
        const { summary } = checkTree(o.tree);
        if (r && r.updates !== undefined) {
          const comp = componentRootOf(o.tree);
          // An earlier result that sits in a main component now: a source edit, as a patch of it is.
          const inMain = !comp && r.component !== undefined;
          // What goes is said first: the removed layers come back only with Undo in Figma.
          const props = r.properties;
          const rows = props ? props.edits.map((e): CardRow => ({ field: "property '" + e.name + "'", from: e.from, to: e.to })) : [];
          const tail = [r.removes ? "removes " + plural(r.removes, "layer") : undefined, ...(props ? props.deletes.map((n) => "deletes the property '" + n + "'") : []), comp || inMain ? followTail(r) : undefined, ...(r.loses || []), ...(props ? props.keeps : [])].filter((t) => t !== undefined).join("; ");
          lines.push({ head: (comp ? "Updates component '" : inMain ? "Main component '" + String(r.component) + "': updates '" : "Updates '") + r.updates + "' in place", rows, ...(tail ? { tail } : {}), ops: [i] });
          return;
        }
        const c = summary.component;
        const what = spec && spec.clone !== undefined ? "New copy of a layer" + (spec.name !== undefined ? " named '" + spec.name + "'" : "")
          : c ? (c.type === "COMPONENT_SET" ? "New component set '" + c.name + "' (" + plural(c.variants, "variant") + ")" : "New component '" + c.name + "'")
          : "New frame '" + (spec && spec.name ? spec.name : "Frame") + "'";
        const size = spec ? sizePhrase(spec) : "";
        const inside = summary.frames + summary.texts + summary.instances + summary.svgs + summary.clones - (c ? 0 : 1);
        // A drawing is said as one: its markup's layers are Figma's import of it.
        const head = what + (size ? ", " + size : "") + (inside > 0 ? ", " + plural(inside, "layer") + " inside" : "") + (summary.svgs ? " (" + plural(summary.svgs, "SVG drawing") + ")" : "");
        const lands = r && r.lands ? "lands " + r.lands : undefined;
        lines.push({ head, rows: [], ...(lands ? { tail: lands } : {}), ops: [i] });
        return;
      }
      case "createFrame": {
        const size = o.width && o.height ? ", " + o.width + "×" + o.height : "";
        lines.push({ head: "New frame" + (o.name ? " '" + o.name + "'" : "") + size + (o.fill ? ", fill " + o.fill : ""), rows: [], tail: createdTail(r), ops: [i] });
        return;
      }
      case "createText":
        lines.push({ head: "New text " + valueText("text", o.text || "") + (o.fontSize ? ", size " + o.fontSize : ""), rows: [], tail: createdTail(r), ops: [i] });
        return;
      case "move": {
        // Into, out of or within a main component: a source edit, with what follows it (its instances change too).
        const tail = r && r.component !== undefined ? followTail(r) : undefined;
        lines.push({ head: (r && r.component !== undefined ? "Main component '" + r.component + "': moves " : "Moves ") + (r && r.name ? "'" + r.name + "'" : "a layer") + (r && r.parent ? " into '" + r.parent + "'" : ""), rows: [], ...(tail ? { tail } : {}), ops: [i] });
        return;
      }
      case "delete": {
        // How many layers go with it, when the plugin read them (an instance counts as one); a layer the designer made
        // (not this session's) is said to be theirs.
        const inside = r && r.inside !== undefined ? (r.inside ? " and the " + plural(r.inside, "layer") + " inside it" : "") : " and everything inside it";
        const theirs = r && r.existing ? " (" + (r.existing === 1 ? "an existing layer" : plural(r.existing, "existing layer")) + ")" : "";
        // Inside a main component: its instances change too (a source edit), said first.
        const follows = r && r.component !== undefined ? followTail(r) : undefined;
        lines.push({ head: (r && r.component !== undefined ? "Main component '" + r.component + "': deletes " : "Deletes ") + (r && r.name ? "'" + r.name + "'" : "a layer") + inside + theirs, rows: [],
          tail: (follows ? follows + "; " : "") + "cannot be put back from here; only Undo in Figma brings it back", ops: [i] });
        return;
      }
      case "replaceWithInstance": {
        const p = r && r.swap;
        const comp = p ? p.component + (p.variant ? " (" + p.variant + ")" : "") : String(o.component);
        const theirs = p && p.existing ? " (" + (p.existing === 1 ? "an existing layer" : plural(p.existing, "existing layer")) + ")" : "";
        // Inside a main component (or taking one with it): its instances change too (a source edit), said first.
        const follows = r && r.component !== undefined ? followTail(r) : undefined;
        lines.push({ head: (r && r.component !== undefined ? "Main component '" + r.component + "': replaces " : "Replaces ") + (r && r.name ? "'" + r.name + "'" : "a layer") + theirs + " with an instance of '" + comp + "'", rows: [],
          tail: (follows ? follows + "; " : "") + (p ? swapPlanText(p) + "; " : "") + "the layer cannot be put back from here; only Undo in Figma brings it back", ops: [i] });
        return;
      }
      case "createVariables": {
        const { summary } = checkCreateVariables(o);
        lines.push({ head: "Variables in collection '" + summary.collection + "': " + plural(summary.rows.length, "row"), rows: [], tail: createTail(r), ops: [i] });
        return;
      }
      case "createStyles": {
        const { rows } = checkCreateStyles(o);
        lines.push({ head: "Styles: " + plural(rows.length, "row") + (rows.length ? " (" + rows.slice(0, 3).map((s) => "'" + s.name + "'").join(", ") + (rows.length > 3 ? ", …" : "") + ")" : ""), rows: [], tail: createTail(r), ops: [i] });
        return;
      }
      default: {
        const never: never = o.op;
        lines.push({ head: String(never), rows: [], ops: [i] });
      }
    }
  });
  for (const g of groups.values()) g.build(g);
  // The grouping state is not part of a line.
  return lines.map((l) => ({ head: l.head, rows: l.rows, ...(l.tail !== undefined ? { tail: l.tail } : {}), ops: l.ops }));
}

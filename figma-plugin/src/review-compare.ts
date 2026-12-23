// What a write on a review card would overwrite, as the file has it (#285): read as the card goes up, and again when the
// designer presses Apply or Preview. Other than the card was made from, it shows them values the file no longer has, and
// going on would overwrite a change nobody has weighed: the card is made anew instead (writes.ts, review.ts) and nothing
// runs. What the card says in words is cut short and leaves out what it cannot say in few of them; this reads it whole.
//
// Read per op, one entry per layer (or variable, or style): only the fields the op sets, each as what it means (kept.ts
// `meaning`: a bound field by its variable, a hugging axis by its mode), so a change beside them asks nothing. A layer
// that goes (a delete, a swap, a re-send's removals) is read with everything below it. Reads only, and
// never throws.
import type { WriteOp } from "../../bridge/src/commands.ts";
import type { ResolvedTargets } from "./review-reads";
import { addSize, boundId, canonical, meaning, watch } from "./kept";
import { mainComponentOf, styleSnapshot } from "./sources";
import { nodesBelow } from "./structure";
import { removalsOf } from "./keyed";
import { inDocument, nodeById } from "./node-lookup";

/** One layer, variable or style a write changes, and what it holds under the fields the write sets. */
export interface Entry { op: number; who: string; value: string }
const GONE = "gone";
/** Every entry, by op and id. */
export type FileValues = ReadonlyMap<string, Entry>;

const getF = (n: object, k: string): unknown => (k in n ? Reflect.get(n, k) : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const label = (n: BaseNode): string => "'" + n.name + "'";

const LAYOUT = ["layoutMode", "layoutWrap", "itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "primaryAxisAlignItems", "counterAxisAlignItems", "counterAxisAlignContent", "itemReverseZIndex"] as const;
const STROKES = ["strokes", "strokeStyleId", "strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "strokeAlign"] as const;
const CORNERS = ["cornerRadius", "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"] as const;
const FONT = ["fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration", "textStyleId", "hyperlink", "listOptions", "indentation"] as const;
const LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;
/** The node fields each field of a spec or a patch overwrites, but for the ones `read` handles by name. */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  name: ["name"], hidden: ["visible"], opacity: ["opacity"], layout: LAYOUT, strokes: STROKES, radius: CORNERS, effects: ["effects", "effectStyleId"], autoResize: ["textAutoResize"],
  absolute: ["layoutPositioning"], grow: ["layoutGrow"], alignSelf: ["layoutAlign"], clip: ["clipsContent"], sizeLimits: LIMITS, strokesInLayout: ["strokesIncludedInLayout"], x: ["x"], y: ["y"],
};

function field(n: object, k: string): unknown {
  const bound = boundId(n, k);
  return bound !== null ? { bound } : meaning(getF(n, k));
}
/** A text's formatting under `fields`, run by run. */
function runsOf(n: TextNode, fields: ReadonlyArray<(typeof FONT)[number] | "fills" | "fillStyleId">): unknown {
  return typeof n.getStyledTextSegments === "function" && n.characters.length ? n.getStyledTextSegments([...fields]).map((r) => meaning({ ...r, characters: undefined })) : fields.map((f) => field(n, f));
}

/** What `n` holds under the fields `set` sets (a patch's `set`, or a spec's own fields). */
function under(n: SceneNode, set: Readonly<Record<string, unknown>>): unknown {
  const out: Record<string, unknown> = {};
  const add = (keys: readonly string[]): void => { for (const k of keys) if (k in n) out[k] = field(n, k); };
  const fills = (): void => { if (n.type === "TEXT") out.fills = runsOf(n, ["fills", "fillStyleId"]); else add(["fills", "fillStyleId"]); };
  for (const k of Object.keys(set)) {
    if (set[k] === undefined) continue;
    const known = FIELDS[k];
    if (known) add(known);
    else if (k === "text" || k === "runs") {
      if (n.type !== "TEXT") continue;
      out.characters = n.characters;
      // New words take the first character's formatting: a text of several formattings loses them.
      const runs = runsOf(n, [...FONT, "fills", "fillStyleId"]);
      if (k === "runs" || (Array.isArray(runs) && runs.length > 1 && n.characters.length)) out.runs = runs;
    } else if (k === "font") { if (n.type === "TEXT") { out.font = runsOf(n, FONT); add(["textAlignHorizontal", "textAlignVertical"]); } }
    else if (k === "fills") fills();
    else if (k === "box" || k === "widthMode" || k === "heightMode") {
      const w = watch(n);
      addSize(w, n);
      out.size = (["width", "height"] as const).map((a) => { const x = w.was(a) as { size: number; sizing: unknown; bound: string | null; follows: boolean }; return x.follows ? [x.sizing] : [x.sizing, x.bound !== null ? x.bound : Math.round(x.size * 1000) / 1000]; });
    } else if (k === "props" && n.type === "INSTANCE" && isObj(set.props)) {
      const now = n.componentProperties;
      out.props = Object.keys(set.props).map((p) => { const key = Object.keys(now).filter((x) => x === p || x.replace(/#[^#]*$/, "") === p)[0]; const v = key === undefined ? undefined : now[key]; return v ? [p, v.value, v.boundVariables && v.boundVariables.value ? v.boundVariables.value.id : null] : [p]; });
    } else if (k === "styles" && isObj(set.styles)) {
      const s = set.styles;
      if (s.text !== undefined && n.type === "TEXT") out.font = runsOf(n, FONT);
      if (s.fill !== undefined) fills();
      if (s.stroke !== undefined) add(STROKES);
      if (s.effect !== undefined) add(["effects", "effectStyleId"]);
    } else if (k === "tokens" && isObj(set.tokens)) {
      for (const f of Object.keys(set.tokens)) if (f === "fills") fills(); else if (f === "strokes") add(STROKES); else add([f]);
    }
  }
  return out;
}

/** A layer that goes, with everything below it: what would be lost with it. */
const whole = (n: BaseNode): unknown => nodesBelow(n).map((x) => [x.id, x.name, ...("characters" in x ? [x.characters] : []), ...["visible", "opacity", "fills", "width", "height"].map((k) => meaning(getF(x, k)))]);

/** What the file holds now under everything the batch `list` (resolved as `t`) would overwrite or remove. */
export async function fileValues(list: readonly WriteOp[], t: ResolvedTargets): Promise<FileValues> {
  const out = new Map<string, Entry>();
  const put = (op: number, id: string, who: string, value: unknown): void => { out.set(op + ":" + id, { op, who, value: canonical(value) }); };
  /** The main component a layer is in is part of what the card says: moved into one since, other layers follow it. */
  const main = (n: BaseNode): string | null => { const c = mainComponentOf(n); return c ? c.id : null; };
  /** A layer held from before that has gone since is the op's to refuse as missing, not a value that changed. */
  const layer = (op: number, n: BaseNode, value: () => unknown, key = n.id): void => { if (inDocument(n)) put(op, key, label(n), value()); else out.set(op + ":" + key, { op, who: "", value: GONE }); };
  const read = async (i: number, op: WriteOp): Promise<void> => {
    const p = t.patches.get(i);
    if (p) layer(i, p.node, () => [main(p.node), under(p.node, { ...p.set })]);
    const r = t.rules.get(i);
    if (r) for (const m of r.matches) layer(i, m.node, () => [main(m.node), under(m.node, { ...m.set })]);
    if ((op.op === "setFill" || op.op === "setText") && op.nodeId) {
      const n = await nodeById(op.nodeId);
      if (n && n.type !== "PAGE" && n.type !== "DOCUMENT") layer(i, n, () => [main(n), under(n, op.op === "setFill" ? { fills: true } : { text: true })]);
    }
    const mode = t.modes.get(i);
    if (mode) layer(i, mode.node, () => [main(mode.node), (mode.node.explicitVariableModes || {})[mode.collection.id]]);
    const proto = t.protos.get(i);
    if (proto) layer(i, proto.node, () => (proto.kind === "reactions" ? [main(proto.node), proto.node.reactions] : proto.was));
    const move = t.moves.get(i);
    if (move) layer(i, move.node, () => [move.node.parent ? move.node.parent.id : null, main(move.node), inDocument(move.parent) ? main(move.parent) : null]);
    const v = t.variables.get(i);
    if (v) put(i, v.variable.id, "'" + v.variable.name + "'", v.modes.map((m) => v.variable.valuesByMode[m.modeId]));
    const st = t.styles.get(i);
    if (st) put(i, st.style.id, "'" + st.style.name + "'", styleSnapshot(st.style));
    const made = t.creates ? t.creates.targets.get(i) : undefined;
    if (made && made.kind === "variables") for (const row of made.rows) if (row.existing) put(i, row.existing.id, "'" + row.name + "'", row.existing.valuesByMode);
    if (made && made.kind === "styles") for (const row of made.rows) if (row.existing) put(i, row.existing.id, "'" + row.existing.name + "'", styleSnapshot(row.existing));
    const gone = t.deletes.get(i) || (t.swaps ? t.swaps.get(i) : undefined);
    if (gone) layer(i, gone.node, () => whole(gone.node));
    const tree = t.trees.get(i);
    const u = tree ? tree.update : undefined;
    if (u) {
      layer(i, u.root, () => [u.root.id, main(u.root)], "result");
      for (const x of u.plan.updates) {
        const direct: Record<string, unknown> = {};
        for (const e of x.extras) direct[e] = true;
        layer(i, x.ref, () => under(x.ref, { ...(x.set || {}), ...direct, ...(x.font ? { font: true } : {}) }));
      }
      for (const n of removalsOf(u)) layer(i, n, () => whole(n), "gone " + n.id);
      for (const o of u.plan.orders) layer(i, o.parent, () => ("children" in o.parent ? o.parent.children.map((c) => c.id) : []), "order " + o.parent.id);
    }
    if ((op.op === "createFrame" || op.op === "createText") && op.parentId) { const n = await nodeById(op.parentId); if (n) layer(i, n, () => main(n)); }
  };
  for (const [i, op] of list.entries()) {
    // What cannot be read is said by the op itself (or the card waits for it, review-reads.ts): never an error here.
    try { await read(i, op); } catch { put(i, "unread", "", null); }
  }
  return out;
}

/** The names of what reads other in `now` than in `then` (each once, in op order), or null when all of it is the same.
 *  `skip`: ops left out. */
export function changedSince(then: FileValues, now: FileValues, skip: (op: number) => boolean = () => false): string[] | null {
  const out: string[] = [];
  const add = (e: Entry): void => { if (!skip(e.op) && out.indexOf(e.who) < 0) out.push(e.who); };
  for (const [k, e] of now) { const was = then.get(k); if (e.value !== GONE && (!was || was.value !== e.value)) add(e); }
  for (const [k, e] of then) if (!now.has(k)) add(e);
  return out.length ? out : null;
}

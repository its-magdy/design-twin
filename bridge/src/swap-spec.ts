// swap-spec.ts — replacing a candidate occurrence with an instance of its component (#239; docs/write-plane-spec.md
// decision 24 for what a write may remove).
//
//   {op: "replaceWithInstance", nodeId: "12:40", component: "Card"}
//   {op: "replaceWithInstance", nodeId: "12:41", component: "Button", props: {Size: "Large"}}
//
// capture-page offers a part the page repeats with no component as a candidate component; once the designer has made
// the component (and confirmed which frames are copies of it), this op swaps each copy for an instance of it. The
// instance lands where the frame was (same parent, place among its siblings, x/y, fill/fixed sizing), and takes over what
// matches: the variant values the frame's name spells ("Size=Large, State=Hover", each a value the set has), then
// `props` (by property name, as an instance spec's), and every text whose content differs from the component's — the
// frame's texts paired with the component's by their place in the tree; a text wired to a text property sets the
// property, another is overridden on the instance. What has nothing to pair with (a layer the component lacks there, a
// text where the component has none) is lost with the frame: the dry run lists it per op, from the file (figma-plugin/src/swaps.ts).
//
// The frames go last, once every instance has landed (a removed layer cannot be brought back by the plugin), so a
// failure before them puts the batch back whole (one during them leaves the frames already removed gone, their
// instances in place, and says so); the batch is one undo step. Removing a frame this plugin session did not create
// always waits for the designer's review, as a delete does. A batch of swaps holds only swaps.
//
// Pure and dependency-free: the plugin bundle imports it, so it stays ES2019 (no `??`, no `?.`).

/** The op's name (commands.ts WRITE_OP_NAMES lists it). */
export const SWAP_OP = "replaceWithInstance";

/** What the file says a swap would do (the dry run's writeImpact `swap`, the card's line). */
export interface SwapPlan {
  /** the component the instance is made from, by name (a variant: its set's) */
  component: string;
  /** a set's variant the instance shows ("Size=Large, State=Hover") */
  variant?: string;
  /** what the instance takes over from the frame, one phrase each ("text 'Title': 'Pro plan'", "Size=Large") */
  carried: string[];
  /** what goes with the frame and is not on the instance, one phrase each ("layer 'Badge' (FRAME)", "text 'New'") */
  lost: string[];
  /** the instance resized to the frame's fixed size ("320×88, the component is 300×88") */
  resized?: string;
  /** how many of the frame's layers this plugin session did not create: one or more makes the write wait for the designer */
  existing: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What is wrong with a swap op's own fields (null when nothing): `component` a non-empty name, `props` an object of
 *  strings and booleans. `at` is the op's path ("ops[0]"). */
export function swapFieldError(o: Record<string, unknown>, at: string): string | null {
  if (o.op !== SWAP_OP) {
    if (o.component !== undefined || o.props !== undefined) return "`" + at + "." + (o.component !== undefined ? "component" : "props") + "`: only a replaceWithInstance op names a component to swap a layer for (an instance in a new screen is a createTree spec's `component` and `props`)";
    return null;
  }
  if (typeof o.component !== "string" || !o.component.trim()) return "`" + at + ".component`: the component to swap the layer for — its exact name, key or id";
  if (o.props !== undefined) {
    if (!isObj(o.props)) return "`" + at + ".props` is not an object of property values (a name → a string or a boolean)";
    for (const k of Object.keys(o.props)) {
      const v = o.props[k];
      if (typeof v !== "string" && typeof v !== "boolean") return "`" + at + ".props." + k + "` is not a string or a boolean";
    }
  }
  for (const k of ["parentId", "index", "tree", "set", "text", "fill", "color", "name"]) {
    if (o[k] !== undefined) return "`" + at + "." + k + "`: replaceWithInstance takes only `nodeId`, `component` and `props` (the instance lands where the layer is)";
  }
  return null;
}

/** A batch with a swap must hold only swaps, each of a layer named once (null when it is fine): the frames are removed
 *  after every instance has landed, which no other op of the batch could be ordered against. */
export function swapBatchError(ops: readonly unknown[]): string | null {
  const ids = ops.map((o) => (isObj(o) ? o : {}));
  const swaps = ids.filter((o) => o.op === SWAP_OP);
  if (!swaps.length) return null;
  const other = ids.findIndex((o) => o.op !== SWAP_OP);
  if (other >= 0) return "`ops[" + other + "]` (" + String(ids[other] ? ids[other].op : "?") + "): a batch with replaceWithInstance holds only replaceWithInstance ops — send the other ops in a call of their own";
  const seen = new Map<string, number>();
  for (let i = 0; i < ids.length; i++) {
    const o = ids[i];
    const id = o ? o.nodeId : undefined;
    if (typeof id !== "string") continue;
    const was = seen.get(id);
    if (was !== undefined) return "`ops[" + i + "].nodeId` '" + id + "' is swapped by ops[" + was + "] too; name each layer once";
    seen.set(id, i);
  }
  return null;
}

/** The dry run's sentence for a swap op, before the file is read. */
export function describeSwap(nodeId: string | undefined, component: string | undefined, props: Record<string, unknown> | undefined): string {
  const given = props && Object.keys(props).length ? " with " + Object.keys(props).map((k) => k + "=" + String(props[k])).join(", ") : "";
  return "replaces node " + (nodeId || "?") + " with an instance of '" + (component || "?") + "'" + given +
    " at its place (parent, order, x/y, fill or fixed size), carrying over the variant values its name spells and every text that differs (paired by place in the tree; a text property is set, another text overridden); " +
    "the layer and what the component has no place for are removed after every instance has landed — the plugin lists what is carried and what is lost (a dry run it answers gives `swap`); " +
    "one that takes a layer this plugin session did not create always waits for the designer's review, and only their Undo in Figma brings it back";
}

/** A swap's plan as one line (the card's tail, a reply's note). */
export function swapPlanText(p: SwapPlan): string {
  const parts: string[] = [];
  if (p.carried.length) parts.push("keeps " + p.carried.slice(0, 4).join(", ") + (p.carried.length > 4 ? " and " + (p.carried.length - 4) + " more" : ""));
  if (p.resized) parts.push("resized to " + p.resized);
  parts.push(p.lost.length ? "loses " + p.lost.slice(0, 4).join(", ") + (p.lost.length > 4 ? " and " + (p.lost.length - 4) + " more" : "") : "loses nothing the component has no place for");
  return parts.join("; ");
}

/** Variant values a layer's name spells ("Size=Large, State=Hover" → {Size: "Large", State: "Hover"}): a detached
 *  variant keeps its variant's name. Pairs without "=" are not values. */
export function variantPairs(name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of name.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim(), v = part.slice(eq + 1).trim();
    if (k && v) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

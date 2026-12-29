// Replacing a candidate occurrence with an instance of its component (write: replaceWithInstance; bridge/src/swap-spec.ts
// says what the op is). A layer the designer built by hand as a copy of a component (capture-page's candidate
// occurrences, a detached instance) becomes an instance of it, keeping what matches:
//   - the component: a component, or a set (its variant from the layer's name — "Size=Large, State=Hover", values the set
//     has — then the op's `props`; else the given variant, or the set's default);
//   - the texts: the layer's layers are paired with the variant's by their place in the tree (child i with child i, the
//     same kind of node); a paired text whose content differs is carried over — through its text property when the
//     component wires it to one, else as an override on the instance's own layer — and so is a paired layer shown or
//     hidden unlike the component's (through its boolean property when wired). The op's `props` win over all of it;
//   - what the layer itself has: hidden, its opacity, and its prototype interactions (one Figma lets no plugin write, or
//     one that goes to a layer the batch removes, is lost, and said);
//   - its place: the same parent, the same place among its siblings, its x/y (outside auto-layout, or absolute), FILL
//     where it filled, and its fixed size where the component's differs.
// What has no counterpart — a layer where the component has none or one of another kind, a nested instance's texts that
// differ, an inner layer's own interactions, a prototype link to the layer, a flow it starts — is lost with the layer: the dry run lists it (swapImpact), the card says it.
//
// The instances are made in op order, each a change the batch can take back; the layers are removed last, with the same
// checks a delete passes (structure.ts), once every instance has landed — so a failure before them puts the batch back whole (one during them leaves the
// frames already removed gone, with their instances), and the
// designer's one Cmd-Z takes all of it back. A layer this plugin session did not create makes the batch wait for their
// review, as a delete does (writes.ts).
//
// Plugin API facts this leans on (@figma/plugin-typings): ComponentNode.createInstance; InstanceNode.setProperties takes
// a VARIANT property by its name and the others by their "name#id" key, and a variant value switches the instance to
// that variant; an instance's own layers mirror its main component's, child for child, until overridden; a text's
// componentPropertyReferences.characters (and a layer's `.visible`) names the property it is wired to; a variant's
// componentPropertyDefinitions throws (its set's are read); setting a text's characters needs its fonts loaded.
import type { AppliedWrite, WriteOp } from "../../bridge/src/commands.ts";
import { SWAP_OP, variantPairs, type SwapPlan } from "../../bridge/src/swap-spec.ts";
import { notQuite, type Change, type OpProblem } from "./write-batch";
import { componentInFile, mapProps, variantFor } from "./tree-refs";
import { removalProblem, type DeleteTarget } from "./structure";
import { createdThisSession, layersTaken, markCreated } from "./session";
import { goneFrom, nodeById, stillInDocument, takeBack } from "./node-lookup";
import { pageHolding } from "./places";
import { dropFlow, giveReactions, unwritable, writableReactions } from "./reactions";
import { errMsg } from "./util";

/** A change the instance takes over on one of its own layers, by its place below the instance (child indexes). */
interface Override { path: number[]; characters?: string; visible?: boolean }
/** A swap resolved against the file: the layer, the variant its instance is made from, what it sets, and the plan. */
export interface SwapTarget {
  node: SceneNode;
  main: ComponentNode;
  /** setProperties' values: the variant's, the texts and booleans carried over, the op's own */
  props: Record<string, string | boolean>;
  overrides: Override[];
  /** the size to give the instance on each axis where the layer's was fixed and differs (undefined: the component's) */
  width?: number;
  height?: number;
  fill: { h: boolean; v: boolean };
  /** the layer's own hidden state and opacity, where the component's differ, and its prototype interactions */
  root: { visible?: boolean; opacity?: number; reactions?: Reaction[] };
  /** the instance's id, once made, and the instance */
  made?: string;
  instance?: InstanceNode;
  plan: SwapPlan;
}

const label = (n: BaseNode): string => "'" + n.name + "' (" + n.id + ")";
const quote = (s: string): string => "'" + (s.length > 40 ? s.slice(0, 39) + "…" : s) + "'";
const kids = (n: BaseNode): readonly SceneNode[] => ("children" in n && n.type !== "DOCUMENT" ? n.children : []);
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
function putOwn<T>(o: Record<string, T>, k: string, v: T): void {
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}
/** Every text below `n` (itself included), in tree order. */
function textsOf(n: BaseNode, out: TextNode[] = []): TextNode[] {
  if (n.type === "TEXT") out.push(n);
  for (const c of kids(n)) textsOf(c, out);
  return out;
}
/** `n` is `of` or below it. */
function within(n: BaseNode, of: BaseNode): boolean {
  for (let p: BaseNode | null = n; p; p = p.parent) if (p.id === of.id) return true;
  return false;
}
const wiredTo = (n: SceneNode, field: "characters" | "visible"): string | undefined => {
  const refs = "componentPropertyReferences" in n ? n.componentPropertyReferences : null;
  const k = refs ? refs[field] : undefined;
  return typeof k === "string" ? k : undefined;
};

/** What pairing the layer with the variant found: the property values and overrides it carries over, in words too. */
interface Pairing { props: Record<string, string | boolean>; overrides: Override[]; carried: string[]; lost: string[]; fonts: FontName[]; nested: Array<[InstanceNode, InstanceNode]> }

/** Pair the layers below `frame` with the ones below `comp`, child by child (the same place, the same kind). */
function pairLayers(frame: BaseNode, comp: BaseNode, path: number[], defs: ComponentPropertyDefinitions, p: Pairing): void {
  const fk = kids(frame), ck = kids(comp);
  for (let i = 0; i < fk.length; i++) {
    const f = fk[i], c = ck[i];
    if (!f) continue;
    const at = path.concat([i]);
    if (!c || (c.type !== f.type && !(isBox(f) && isBox(c)))) { lose(f, p); continue; }
    pairVisible(f, c, at, defs, p);
    if (linksOf(f).length && !sameLinks(f, c)) p.lost.push("the prototype links of '" + f.name + "'");
    if (f.type === "TEXT" && c.type === "TEXT") { pairText(f, c, at, defs, p); continue; }
    // A nested instance (or a layer the component has as one): its texts are its own component's; they must match.
    if (f.type === "INSTANCE" || c.type === "INSTANCE" || !("children" in f) || !("children" in c)) {
      const a = textsOf(f).map((t) => t.characters), b = textsOf(c).map((t) => t.characters);
      if (a.length !== b.length || a.some((x, j) => x !== b[j])) lose(f, p);
      // Two instances: of the same component too (checked once resolved: the main component is read async).
      else if (f.type === "INSTANCE" && c.type === "INSTANCE") p.nested.push([f, c]);
      continue;
    }
    pairLayers(f, c, at, defs, p);
  }
}
/** A frame and a group hold layers alike: one paired with the other compares what they hold. */
const isBox = (n: SceneNode): boolean => n.type === "FRAME" || n.type === "GROUP" || n.type === "COMPONENT" || n.type === "INSTANCE";

/** A layer's own prototype interactions ([]: none, or a kind that has none). */
function linksOf(n: SceneNode): readonly Reaction[] {
  const own = "reactions" in n ? n.reactions : null; // one read: a page has many layers
  return own || [];
}
const sameLinks = (a: SceneNode, b: SceneNode): boolean => JSON.stringify(writableReactions(linksOf(a))) === JSON.stringify(writableReactions(linksOf(b)));
/** The ids interactions go to, the ones in a conditional's branches included. */
function goesTo(list: readonly Reaction[]): string[] {
  const out: string[] = [];
  const walk = (actions: readonly Action[]): void => {
    for (const a of actions) {
      if (a.type === "NODE" && a.destinationId) out.push(a.destinationId);
      if (a.type === "CONDITIONAL") for (const b of a.conditionalBlocks) walk(b.actions);
    }
  };
  for (const r of list) walk(r.actions || (r.action ? [r.action] : []));
  return out;
}
function belowIds(n: BaseNode, out: Set<string> = new Set<string>()): Set<string> {
  out.add(n.id);
  for (const c of kids(n)) belowIds(c, out);
  return out;
}

/** What the layer itself has that its instance must be given, and what of it cannot be: into `t.root` and `t.plan`,
 *  first in each list. Asked once every swap of the batch is known: a link to a layer another one removes cannot stay. */
function keepRoot(t: SwapTarget, gone: ReadonlySet<string>): void {
  const { node, main } = t;
  const carried: string[] = [], lost: string[] = [];
  if (node.visible !== main.visible) { t.root.visible = node.visible; carried.push(node.visible ? "shown" : "hidden"); }
  if ("opacity" in node && Math.abs(node.opacity - main.opacity) > 0.001) { t.root.opacity = node.opacity; carried.push("opacity " + Math.round(node.opacity * 100) + "%"); }
  const bound = node.boundVariables;
  if (bound && bound.visible) lost.push("the variable that shows or hides it");
  if (bound && bound.opacity) lost.push("the variable its opacity is bound to");
  const links = linksOf(node);
  if (links.length && !sameLinks(node, main)) {
    const drags = links.filter(unwritable);
    const dead = links.filter((r) => !unwritable(r) && goesTo([r]).some((id) => gone.has(id)));
    const kept = links.filter((r) => drags.indexOf(r) < 0 && dead.indexOf(r) < 0);
    if (kept.length) { t.root.reactions = writableReactions(kept); carried.push(kept.length === links.length ? "its prototype links" : kept.length + " of its " + links.length + " prototype links"); }
    if (drags.length) lost.push("its prototype link on drag (Figma lets no plugin write one)");
    if (dead.length) lost.push("its prototype link to a layer that is removed");
  }
  t.plan.carried = carried.concat(t.plan.carried);
  t.plan.lost = lost.concat(t.plan.lost);
}
/** Per page, the links from outside to the layers the swaps remove, read as they are now (the card names them; one added
 *  since is seen before the layers go, review-compare.ts). The instances the batch itself makes are left out: one can have
 *  its component's own link to such a layer. */
export function linksToSwapped(swaps: ReadonlyMap<number, SwapTarget>): Array<{ op: number; page: PageNode; who: string; ids: ReadonlySet<string>; read: () => string[] }> {
  const by = new Map<PageNode, { op: number; ids: Set<string>; names: string[]; targets: Array<{ t: SwapTarget; own: Set<string> }> }>();
  for (const [op, t] of swaps) {
    const page = pageHolding(t.node);
    if (!page) continue;
    let e = by.get(page);
    if (!e) { e = { op, ids: new Set<string>(), names: [], targets: [] }; by.set(page, e); }
    const own = belowIds(t.node);
    for (const id of own) e.ids.add(id);
    e.targets.push({ t, own });
    if (e.names.length < 3) e.names.push("'" + t.node.name + "'");
  }
  return [...by].map(([page, e]) => ({
    op: e.op, page, ids: e.ids, who: "a prototype link to " + e.names.join(" or ") + (e.targets.length > e.names.length ? " or another layer it replaces" : ""),
    read: () => {
      const ours = (id: string): boolean => e.targets.some(({ t }) => t.made !== undefined && (id === t.made || id.indexOf("I" + t.made + ";") === 0));
      // The layers that link to each replaced one, once each, as the card says them: a second link between the same two is
      // nothing new, one that goes to another replaced layer now is.
      const out: string[] = [];
      for (const l of linksOn(page)) {
        if (ours(l.from.id)) continue;
        for (const { t, own } of e.targets) if (!own.has(l.from.id) && l.to.some((id) => own.has(id))) out.push(l.from.id + " " + t.node.id);
      }
      return out.sort();
    },
  }));
}
/** The links of the layer's page that go to it, or to a layer in it, from outside, and the flow it starts: a new layer
 *  takes neither over. */
function lostLinksTo(t: SwapTarget, own: ReadonlySet<string>, links: ReadonlyArray<{ from: SceneNode; to: string[] }>): string[] {
  const out: string[] = [];
  const from: string[] = [];
  for (const l of links) if (!own.has(l.from.id) && l.to.some((id) => own.has(id)) && from.indexOf(l.from.name) < 0) from.push(l.from.name);
  if (from.length) out.push("the prototype link to it from " + from.slice(0, 3).map((n) => quote(n)).join(", ") + (from.length > 3 ? " and " + (from.length - 3) + " more" : ""));
  const page = pageHolding(t.node);
  const flow = page ? (page.flowStartingPoints || []).filter((f) => own.has(f.nodeId))[0] : undefined;
  if (flow) out.push("the flow '" + flow.name + "' it starts");
  // Seen live: Figma leaves a hidden frame's flow out of the page's list, and the flow goes with the frame all the same.
  else if (!t.node.visible && t.node.parent && (t.node.parent.type === "PAGE" || t.node.parent.type === "SECTION")) out.push("a flow it may start (Figma does not list one while the layer is hidden)");
  return out;
}
/** Every prototype link on `page`: the layer it is on, and the ids it goes to. */
function linksOn(page: PageNode): Array<{ from: SceneNode; to: string[] }> {
  const out: Array<{ from: SceneNode; to: string[] }> = [];
  const walk = (n: SceneNode): void => {
    const to = goesTo(linksOf(n));
    if (to.length) out.push({ from: n, to });
    for (const c of kids(n)) walk(c);
  };
  for (const c of page.children) walk(c);
  return out;
}

function lose(f: SceneNode, p: Pairing): void {
  const t = textsOf(f).map((x) => quote(x.characters)).filter((x) => x !== "''");
  p.lost.push(f.type === "TEXT" ? "text " + (t[0] || "''") : "layer '" + f.name + "' (" + f.type + ")" + (t.length ? " with text " + t.slice(0, 3).join(", ") + (t.length > 3 ? " and " + (t.length - 3) + " more" : "") : ""));
}
function pairVisible(f: SceneNode, c: SceneNode, at: number[], defs: ComponentPropertyDefinitions, p: Pairing): void {
  if (f.visible === c.visible) return;
  const key = wiredTo(c, "visible");
  const d = key !== undefined && has(defs, key) ? defs[key] : undefined;
  if (key !== undefined && d && d.type === "BOOLEAN") { putOwn(p.props, key, f.visible); p.carried.push(bare(key) + "=" + String(f.visible)); return; }
  p.overrides.push({ path: at, visible: f.visible });
  p.carried.push("'" + c.name + "' " + (f.visible ? "shown" : "hidden"));
}
function pairText(f: TextNode, c: TextNode, at: number[], defs: ComponentPropertyDefinitions, p: Pairing): void {
  if (f.characters === c.characters) return;
  const key = wiredTo(c, "characters");
  const d = key !== undefined && has(defs, key) ? defs[key] : undefined;
  p.carried.push("text '" + c.name + "': " + quote(f.characters));
  if (key !== undefined && d && d.type === "TEXT") { putOwn(p.props, key, f.characters); return; }
  p.overrides.push({ path: at, characters: f.characters });
  // The instance's layer has the component's fonts until overridden: those load before its text is set.
  const len = c.characters.length;
  const fonts = len > 0 ? c.getRangeAllFontNames(0, len) : c.fontName !== figma.mixed ? [c.fontName] : [];
  for (const fn of fonts) p.fonts.push(fn);
}
const bare = (k: string): string => { const i = k.lastIndexOf("#"); return i > 0 ? k.slice(0, i) : k; };

/** The variant and property values for a swap of `node` to `comp` (a component or a set) with the op's `props`: the
 *  variant values the layer's name spells, then `given`. A problem when a value or a combination does not exist. */
function variantOf(node: SceneNode, comp: ComponentNode | ComponentSetNode, given: Record<string, string | boolean>): { main: ComponentNode; defs: ComponentPropertyDefinitions; props: Record<string, string | boolean>; owner: string; named: string[] } | { error: string } {
  const set = comp.type === "COMPONENT_SET" ? comp : comp.parent && comp.parent.type === "COMPONENT_SET" ? comp.parent : null;
  const owner = set ? set.name : comp.name;
  const defs = set ? set.componentPropertyDefinitions : (comp as ComponentNode).componentPropertyDefinitions;
  const props: Record<string, string | boolean> = {};
  const named: string[] = [];
  const pairs = variantPairs(node.name);
  for (const k of Object.keys(pairs)) {
    const d = has(defs, k) ? defs[k] : undefined;
    const v = pairs[k];
    if (!d || d.type !== "VARIANT" || v === undefined || (d.variantOptions || []).indexOf(v) < 0) continue;
    putOwn(props, k, v);
    named.push(k + "=" + v);
  }
  const mapped = mapProps(given, defs, owner);
  if ("errors" in mapped) return { error: mapped.errors.join("; ") };
  for (const k of Object.keys(mapped.ok)) putOwn(props, k, mapped.ok[k] as string | boolean);
  if (!set) return { main: comp as ComponentNode, defs, props, owner, named };
  const start = comp.type === "COMPONENT" ? comp : set.defaultVariant;
  const v = variantFor(set, start, props, defs);
  if ("missing" in v) return { error: "component set '" + set.name + "' has no variant " + v.missing };
  return { main: v, defs, props, owner, named };
}

/** Resolve every swap of a batch against the file: the layer may be removed (as a delete), the component exists and is
 *  not the layer's own or inside it, and the layers are not inside each other; then what each instance carries over. */
export async function resolveSwapOps(ops: readonly WriteOp[]): Promise<{ targets: Map<number, SwapTarget>; problems: OpProblem[] }> {
  const targets = new Map<number, SwapTarget>();
  const problems: OpProblem[] = [];
  for (const [index, op] of ops.entries()) {
    if (op.op !== SWAP_OP) continue;
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    const nd = op.nodeId ? await nodeById(op.nodeId) : null;
    if (!nd) { bad("no node with id '" + String(op.nodeId) + "' (invalid or removed)"); continue; }
    if (nd.type === "DOCUMENT" || nd.type === "PAGE") { bad(label(nd) + " is a " + nd.type + "; a swap replaces a layer"); continue; }
    const node = nd;
    const pg = pageHolding(node);
    if (pg) await pg.loadAsync(); // dynamic-page: its page loaded before what is below it is read
    if (goneFrom(node, bad)) continue;
    if (node.type !== "FRAME" && node.type !== "GROUP") { bad(label(node) + " is a " + node.type + "; a swap replaces a frame or a group built as a copy of the component" + (node.type === "INSTANCE" ? " (an instance already is one: swap its component in Figma)" : "")); continue; }
    const parent = node.parent;
    if (!parent || !("insertChild" in parent)) { bad(label(node) + " has no parent to put the instance in"); continue; }
    const own = removalProblem(node);
    if (own) { bad(own); continue; }
    const found = await componentInFile(String(op.component));
    if ("error" in found) { bad(found.error); continue; }
    if (goneFrom(node, bad)) continue; // held across the component lookup's page loads
    const comp = found.ok;
    if (within(comp, node)) { bad("component " + label(comp) + " is inside " + label(node) + ", which the swap removes"); continue; }
    if (within(node, comp)) { bad(label(node) + " is inside component " + label(comp) + "; a component cannot hold an instance of itself"); continue; }
    const v = variantOf(node, comp, op.props || {});
    if ("error" in v) { bad(v.error); continue; }
    const p: Pairing = { props: {}, overrides: [], carried: v.named.slice(), lost: [], fonts: [], nested: [] };
    pairLayers(node, v.main, [], v.defs, p);
    // A nested instance of another component (another icon) is not carried over: lost with the layer.
    for (const [f, c] of p.nested) {
      const a = await f.getMainComponentAsync(), b = await c.getMainComponentAsync();
      if (!a || !b || a.id !== b.id) lose(f, p);
    }
    // The op's own values win over what is carried over.
    for (const k of Object.keys(v.props)) putOwn(p.props, k, v.props[k] as string | boolean);
    let fontProblem: string | null = null;
    for (const f of p.fonts) {
      try { await figma.loadFontAsync(f); } catch (e) { fontProblem = "font '" + f.family + " " + f.style + "' of the component's texts does not load: " + errMsg(e); break; }
    }
    if (fontProblem) { bad(fontProblem); continue; }
    if (goneFrom(node, bad) || goneFrom(v.main, bad, "component")) continue; // held across the font loads
    // Its size: FILL stays FILL in an auto-layout parent; a fixed side the component's differs from is resized to it.
    const flex = "layoutMode" in parent && parent.layoutMode !== "NONE";
    const sizingH = "layoutSizingHorizontal" in node ? node.layoutSizingHorizontal : "FIXED";
    const sizingV = "layoutSizingVertical" in node ? node.layoutSizingVertical : "FIXED";
    const absolute = "layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE";
    const fill = { h: flex && !absolute && sizingH === "FILL", v: flex && !absolute && sizingV === "FILL" };
    const width = sizingH === "FIXED" && Math.abs(node.width - v.main.width) > 0.01 ? node.width : undefined;
    const height = sizingV === "FIXED" && Math.abs(node.height - v.main.height) > 0.01 ? node.height : undefined;
    const variant = v.main.parent && v.main.parent.type === "COMPONENT_SET" ? v.main.name : undefined;
    const existing = layersTaken(node).filter((n) => !createdThisSession(n.id)).length;
    const plan: SwapPlan = {
      component: v.owner, ...(variant ? { variant } : {}), carried: p.carried, lost: p.lost, existing,
      ...(width !== undefined || height !== undefined ? { resized: Math.round(width !== undefined ? width : v.main.width) + "×" + Math.round(height !== undefined ? height : v.main.height) + ", the component is " + Math.round(v.main.width) + "×" + Math.round(v.main.height) } : {}),
    };
    targets.set(index, { node, main: v.main, props: p.props, overrides: p.overrides, ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}), fill, root: {}, plan });
  }
  // A layer inside another the batch swaps would go with it.
  const list = [...targets];
  for (const [i, t] of list) {
    const outer = list.filter(([j, u]) => j !== i && within(t.node, u.node))[0];
    if (outer) { problems.push({ index: i, op: SWAP_OP, message: label(t.node) + " is inside " + label(outer[1].node) + ", which ops[" + outer[0] + "] swaps; swap one of the two" }); targets.delete(i); }
  }
  const below = new Map<SwapTarget, Set<string>>();
  const gone = new Set<string>();
  for (const t of targets.values()) { const own = belowIds(t.node); below.set(t, own); for (const id of own) gone.add(id); }
  const pages = new Map<PageNode, ReturnType<typeof linksOn>>();
  for (const [t, own] of below) {
    keepRoot(t, gone);
    const page = pageHolding(t.node);
    if (!page) continue;
    let links = pages.get(page);
    if (!links) { links = linksOn(page); pages.set(page, links); }
    t.plan.lost.push(...lostLinksTo(t, own, links));
  }
  return { targets, problems };
}

/** The layers the swaps remove, as deletes (checked and run as a delete is, after everything else, structure.ts). */
export function swapRemovals(targets: ReadonlyMap<number, SwapTarget>): Map<number, DeleteTarget> {
  const out = new Map<number, DeleteTarget>();
  for (const [i, t] of targets) out.set(i, { node: t.node });
  return out;
}

/** The layer at `path` below the instance (child indexes), or null. */
function layerAt(inst: InstanceNode, path: readonly number[]): SceneNode | null {
  let n: SceneNode = inst;
  for (const i of path) {
    const k: SceneNode | undefined = kids(n)[i];
    if (!k) return null;
    n = k;
  }
  return n === inst ? null : n;
}

/** Make the swap's instance where its layer is (the layer itself is removed later, writes.ts), as a Change whose undo
 *  removes the instance. `consent` is asked before the file changes. */
export async function applySwap(t: SwapTarget, consent: () => void, changes: Change[]): Promise<AppliedWrite> {
  stillInDocument(t.node);
  stillInDocument(t.main, "component");
  const parent = t.node.parent;
  if (!parent || !("insertChild" in parent)) throw new Error(label(t.node) + " has no parent to put the instance in");
  const own = removalProblem(t.node);
  if (own) throw new Error(own);
  consent();
  const inst = t.main.createInstance();
  const keep = { h: inst.layoutSizingHorizontal, v: inst.layoutSizingVertical };
  markCreated(inst);
  t.made = inst.id;
  t.instance = inst;
  let flow: Awaited<ReturnType<typeof giveReactions>>;
  const applied: AppliedWrite = { id: inst.id, swapped: t.node.id, carried: t.plan.carried.length, lost: t.plan.lost.length };
  changes.push({ applied, kind: "created node", what: "the instance '" + inst.name + "' (" + inst.id + ") made for " + label(t.node), on: inst, made: true, owns: [inst], restore(_allowed, ours) {
    const page = pageHolding(inst);
    takeBack([inst], ours);
    // The instance is gone by now: a flow Figma will not let go of is said, never passed over.
    try { dropFlow(page, flow); } catch (e) { return [notQuite("the flow '" + (flow ? flow.name : "") + "' Figma started for " + label(t.node) + " could not be taken back: " + errMsg(e))]; }
    return undefined;
  } });
  parent.insertChild(parent.children.indexOf(t.node), inst);
  if (Object.keys(t.props).length) inst.setProperties(t.props);
  for (const o of t.overrides) {
    const n = layerAt(inst, o.path);
    if (!n) throw new Error("the instance of '" + t.main.name + "' has no layer at " + o.path.join("/") + " to carry over to");
    if (o.visible !== undefined) n.visible = o.visible;
    if (o.characters !== undefined) {
      if (n.type !== "TEXT") throw new Error("the instance's layer '" + n.name + "' is a " + n.type + ", not the text to carry over to");
      n.characters = o.characters;
    }
  }
  const flex = "layoutMode" in parent && parent.layoutMode !== "NONE";
  const absolute = "layoutPositioning" in t.node && t.node.layoutPositioning === "ABSOLUTE";
  if (absolute) inst.layoutPositioning = "ABSOLUTE";
  if (t.width !== undefined || t.height !== undefined) {
    inst.resize(t.width !== undefined ? t.width : inst.width, t.height !== undefined ? t.height : inst.height);
    // resize fixes both sides: a side not asked for keeps how it was sized (a hugging component still hugs there).
    if (t.width === undefined && inst.layoutSizingHorizontal !== keep.h) inst.layoutSizingHorizontal = keep.h;
    if (t.height === undefined && inst.layoutSizingVertical !== keep.v) inst.layoutSizingVertical = keep.v;
  }
  if (t.fill.h) inst.layoutSizingHorizontal = "FILL";
  if (t.fill.v) inst.layoutSizingVertical = "FILL";
  if (!flex || absolute) { inst.x = t.node.x; inst.y = t.node.y; }
  if (!flex && "constraints" in t.node) inst.constraints = t.node.constraints;
  if (t.root.opacity !== undefined) inst.opacity = t.root.opacity;
  if (t.root.visible !== undefined) inst.visible = t.root.visible;
  if (t.root.reactions) {
    try { flow = await giveReactions(inst, t.root.reactions); } catch (e) { throw new Error("Figma refused the prototype links of " + label(t.node) + " on its instance: " + errMsg(e)); }
    if (flow) applied.flowAdded = flow.name;
    // The file can change during the await: asked again, as every op does after one of its own.
    consent();
    stillInDocument(t.node);
    stillInDocument(inst, "instance");
  }
  return applied;
}

/** The dry run's file-side half for the swaps (writeImpact): each one's plan, or why the file refuses it. Reads only. */
export async function swapImpact(ops: readonly WriteOp[]): Promise<Array<{ index: number; op: WriteOp["op"]; problem?: string; swap?: SwapPlan }>> {
  const r = await resolveSwapOps(ops);
  const out: Array<{ index: number; op: WriteOp["op"]; problem?: string; swap?: SwapPlan }> = [];
  const problems = new Map<number, string>();
  for (const p of r.problems) { const was = problems.get(p.index); problems.set(p.index, was !== undefined ? was + "; " + p.message : p.message); }
  for (const [index, op] of ops.entries()) {
    if (op.op !== SWAP_OP) continue;
    const p = problems.get(index);
    const t = r.targets.get(index);
    if (p !== undefined) out.push({ index, op: op.op, problem: p });
    else if (t) out.push({ index, op: op.op, swap: t.plan });
  }
  return out;
}

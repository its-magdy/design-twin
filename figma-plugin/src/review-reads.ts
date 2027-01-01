// What the review of a write reads from the file (docs/write-plane-spec.md decision 18), once the batch has resolved:
// for the policy (bridge/src/review-policy.ts) the existing layers it changes and its source edits; for the card
// (bridge/src/review-card.ts) each op's layer names and the values they hold now; for the card's Show me the layers
// each op touches, or where a new frame will land. And the Show me itself: select and zoom. Reads only.
//
// Selecting, zooming and switching page change no document state, so Show me adds no undo step: the selection, the
// viewport and the current page are not part of Figma's undo history.
import { WRITE_OPS, type WriteOp } from "../../bridge/src/commands.ts";
import type { BoundValue, OpRead } from "../../bridge/src/review-card.ts";
import { countLayers } from "../../bridge/src/review-policy.ts";
import { followersOf, followersOfMany, mainComponentOf, mainsTaken, type FollowedSource, type StyleTarget, type VariableTarget } from "./sources";
import type { TreeTarget } from "./tree";
import { Canvas, landing, pageHolding } from "./places";
import { changedBy, lossesOf, mainsChangedBy, removalCount, updatedNodes } from "./keyed";
import { lockedAround, lockedAs } from "./locks";
import type { LockedLayer } from "../../bridge/src/lock-spec.ts";
import type { PatchTarget } from "./patch";
import type { RuleTarget } from "./rules";
import type { ModeTarget } from "./variable-modes";
import type { ProtoTarget } from "./reactions";
import { isNoted, type NoteTarget } from "./annotations";
import type { DeleteTarget, MoveTarget } from "./structure";
import { createdThisSession } from "./session";
import { componentHolding, layersDeletedWith, movedComponents } from "./structure";
import { shownFills } from "./text-paint";
import { gradientSpecOf, isGradient } from "./gradient-of";
import { errMsg } from "./util";
import { letterS, lineH } from "./text";
import { updatedSources, type CreateResolution } from "./creates";
import { defsSaid } from "./component-build";
import { nodeById } from "./node-lookup";
import type { SwapTarget } from "./swaps";
import { layersTaken } from "./session";

/** The resolved batch, as writes.ts resolveBatch has it. */
export interface ResolvedTargets {
  trees: ReadonlyMap<number, TreeTarget>;
  patches: ReadonlyMap<number, PatchTarget>;
  rules: ReadonlyMap<number, RuleTarget>;
  modes: ReadonlyMap<number, ModeTarget>;
  protos: ReadonlyMap<number, ProtoTarget>;
  notes: ReadonlyMap<number, NoteTarget>;
  moves: ReadonlyMap<number, MoveTarget>;
  deletes: ReadonlyMap<number, DeleteTarget>;
  variables: ReadonlyMap<number, VariableTarget>;
  styles: ReadonlyMap<number, StyleTarget>;
  /** the create tables (absent: the batch has none) */
  creates?: Pick<CreateResolution, "targets" | "refs">;
  /** the swaps (absent: the batch has none) */
  swaps?: ReadonlyMap<number, SwapTarget>;
}

/** The most layer ids one op keeps for Show me (the count beyond is said, not selected). */
export const SHOW_CAP = 200;

/** Where Show me pans for a frame not built yet. */
export interface Spot { pageId: string; x: number; y: number }

/** What the review knows of one op. */
export interface OpLayers {
  read: OpRead;
  /** the existing layers it changes, and those that follow it (its own and this session's included: counted later) */
  ids: string[];
  /** the ids counted, when not `ids` (a keyed re-send: Show me starts at its root, which may not change) */
  counted?: string[];
  /** a source edit: other layers follow it */
  source: boolean;
  spot?: Spot;
}

/** Everything the review reads of a batch. */
export interface BatchReads {
  ops: OpLayers[];
  /** existing layers the batch changes, each once, the ones this plugin session created left out */
  layers: number;
  sourceEdits: number;
  /** the locked layers it changes the values of, each once, in op order (this session's own too) */
  locked: LockedLayer[];
  /** pages or lookups that could not be read: a count may be low */
  warnings: string[];
}

/** A colour as the spec writes it: #rrggbb, with a fourth pair when not opaque. */
function hexOf(c: RGB | RGBA, opacity?: number): string {
  const h = (v: number): string => { const s = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16); return s.length === 1 ? "0" + s : s; };
  const a = "a" in c ? c.a * (opacity === undefined ? 1 : opacity) : opacity;
  return "#" + h(c.r) + h(c.g) + h(c.b) + (a !== undefined && a < 1 ? h(a) : "");
}
/** The names of the variables the values the card reads are bound to, each looked up once per batch. */
type VariableNames = (id: string) => Promise<string>;
function variableNames(): VariableNames {
  const names = new Map<string, Promise<string>>();
  return (id) => {
    let p = names.get(id);
    // One Figma no longer has is still a binding the write replaces: said, without its name.
    if (!p) { p = figma.variables.getVariableByIdAsync(id).then((v) => (v ? v.name : "(missing)"), () => "(missing)"); names.set(id, p); }
    return p;
  };
}
/** Paints in the spec's vocabulary: a solid as its colour and the variable it is bound to, an image by its hash, a
 *  gradient by its kind, stops and transform, any other kind by its type; each with its opacity. */
async function paintsOf(p: unknown, nameOf: VariableNames): Promise<unknown> {
  if (!Array.isArray(p)) return "mixed";
  const out: unknown[] = [];
  for (const x of p as Paint[]) {
    if (x.visible === false) continue;
    const opacity = x.opacity !== undefined && x.opacity < 1 ? { opacity: x.opacity } : {};
    if (x.type === "SOLID") {
      const bound = x.boundVariables && x.boundVariables.color;
      out.push({ type: "solid", color: hexOf(x.color), ...opacity, ...(bound ? { tokens: { color: await nameOf(bound.id) } } : {}) });
    } else if (x.type === "IMAGE") out.push({ type: "image", ...(x.imageHash ? { hash: x.imageHash } : {}), ...opacity });
    else if (isGradient(x)) {
      // A stop bound to a variable is said: the write replaces the binding with the colour.
      const stops: unknown[] = [], spec = gradientSpecOf(x);
      for (const [i, s] of spec.stops.entries()) {
        const held = x.gradientStops[i], bound = held && held.boundVariables && held.boundVariables.color;
        stops.push(bound ? { ...s, tokens: { color: await nameOf(bound.id) } } : s);
      }
      out.push({ ...spec, stops });
    }
    else out.push({ type: x.type.toLowerCase(), ...opacity });
  }
  return out;
}
/** The node fields a patch field is held in, where a variable can be bound (a `layout`, `box` or `font` key by its own name). */
const BOUND_IN: Readonly<Record<string, readonly string[]>> = {
  hidden: ["visible"], opacity: ["opacity"], text: ["characters"], runs: ["characters"],
  radius: ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"],
  size: ["fontSize"], family: ["fontFamily"], weight: ["fontStyle", "fontWeight"], lineHeight: ["lineHeight"], letterSpacing: ["letterSpacing"],
  gap: ["itemSpacing"], padding: ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"], w: ["width"], h: ["height"],
};
/** The names of the variables `node`'s `fields` are bound to now, each once. */
async function boundNames(node: SceneNode, fields: readonly string[], nameOf: VariableNames): Promise<string[]> {
  const all: unknown = node.boundVariables;
  const out: string[] = [];
  for (const f of fields) {
    const held: unknown = all && typeof all === "object" ? Reflect.get(all, f) : undefined;
    for (const a of (Array.isArray(held) ? held : [held]) as Array<VariableAlias | undefined>) {
      if (!a || typeof a.id !== "string") continue;
      const name = await nameOf(a.id);
      if (out.indexOf(name) < 0) out.push(name);
    }
  }
  return out;
}
/** `value`, with the variable it comes from when `field` is bound to one: a raw value set over it drops the binding. */
async function withBound(node: SceneNode, field: string, value: unknown, nameOf: VariableNames): Promise<unknown> {
  const fields = BOUND_IN[field];
  const names = fields && value !== undefined ? await boundNames(node, fields, nameOf) : [];
  const bound: BoundValue = { boundTo: names.join("', '"), value };
  return names.length ? bound : value;
}
const isNum = (v: unknown): v is number => typeof v === "number";

/** What `node` holds now under a patch field, in the spec's vocabulary and with the variables it is bound to; undefined
 *  when the card cannot say. `to` is what the patch sets: an old value is read for its keys only. */
async function oldOf(node: SceneNode, field: string, to: unknown, nameOf: VariableNames): Promise<unknown> {
  const r = node as SceneNode & Partial<Record<string, unknown>>;
  if (field === "fills" || field === "strokes") return field in node ? paintsOf(field === "fills" ? shownFills(node) : r[field], nameOf) : undefined;
  if (field === "effects") return effectsOf(r.effects, nameOf);
  if (field === "tokens" && typeof to === "object" && to !== null) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(to)) {
      // A paint's variable is held on the paint; the rest on the node.
      const paints = k === "fills" || k === "strokes" ? await paintsOf(k === "fills" ? shownFills(node) : r[k], nameOf) : null;
      const names = Array.isArray(paints)
        ? paints.map((p: { tokens?: { color: string } }) => (p.tokens ? p.tokens.color : "")).filter((n) => n)
        : await boundNames(node, [k], nameOf);
      out[k] = names.length > 1 ? names : names.length ? names[0] : null;
    }
    return out;
  }
  const value = rawOf(node, field, to);
  if ((field === "layout" || field === "box" || field === "font") && typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value)) out[k] = await withBound(node, k, Reflect.get(value, k), nameOf);
    return out;
  }
  return withBound(node, field, value, nameOf);
}
/** Effects in the spec's vocabulary (the ones that show): a shadow as its colour, offset, radius and spread, a plain
 *  blur as its radius, any other kind by its type, each with the variables it is bound to. Undefined when the effects
 *  cannot be read as a list. */
async function effectsOf(list: unknown, nameOf: VariableNames): Promise<unknown> {
  if (!Array.isArray(list)) return undefined;
  const out: unknown[] = [];
  for (const e of list as Effect[]) {
    if (e.visible === false) continue;
    const held: Partial<Record<string, VariableAlias>> = ("boundVariables" in e && e.boundVariables) || {};
    const names: Record<string, string> = {};
    for (const k of Object.keys(held)) { const a = held[k]; if (a) names[k] = await nameOf(a.id); }
    const tokens = Object.keys(names).length ? { tokens: names } : {};
    if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
      const behind = e.type === "DROP_SHADOW" && e.showShadowBehindNode ? { behindNode: true } : {};
      out.push({ type: e.type === "DROP_SHADOW" ? "drop_shadow" : "inner_shadow", color: hexOf(e.color), offset: { x: e.offset.x, y: e.offset.y }, radius: e.radius, ...(e.spread ? { spread: e.spread } : {}), ...behind, ...tokens });
    } else if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") out.push({ type: e.blurType === "PROGRESSIVE" ? "progressive " + e.type.toLowerCase() : e.type.toLowerCase(), radius: e.radius, ...tokens });
    else out.push({ type: String(e.type).toLowerCase() });
  }
  return out;
}
/** What `t` has now of the `font` fields `keys`, as a patch writes them ("mixed" where its parts differ). */
function fontNow(t: TextNode, keys: readonly string[]): Record<string, unknown> {
  const or = <T, R>(v: T | PluginAPI["mixed"], f: (v: T) => R): R | "mixed" => (v === figma.mixed ? "mixed" : f(v));
  const all: Record<string, unknown> = {
    family: or(t.fontName, (f) => f.family), weight: or(t.fontName, (f) => f.style), variationSettings: or(t.fontName, (f) => f.variationSettings || null), size: or(t.fontSize, (v) => v),
    lineHeight: or(t.lineHeight, lineH), letterSpacing: or(t.letterSpacing, (v) => letterS(v) || { unit: "px", value: 0 }),
    case: or(t.textCase, (v) => v.toLowerCase()), decoration: or(t.textDecoration, (v) => v.toLowerCase()),
    align: (t.textAlignHorizontal || "LEFT").toLowerCase(), valign: (t.textAlignVertical || "TOP").toLowerCase(),
  };
  const out: Record<string, unknown> = {};
  for (const k of keys) if (all[k] !== undefined) out[k] = all[k];
  return out;
}
/** The raw value `node` holds under a patch field that is no paint; undefined when the card cannot say. */
function rawOf(node: SceneNode, field: string, to: unknown): unknown {
  const r = node as SceneNode & Partial<Record<string, unknown>>;
  switch (field) {
    case "name": return node.name;
    case "hidden": return !node.visible;
    case "opacity": return isNum(r.opacity) ? r.opacity : undefined;
    case "text": case "runs": return node.type === "TEXT" ? node.characters : undefined;
    case "font": return node.type === "TEXT" && typeof to === "object" && to !== null ? fontNow(node, Object.keys(to)) : undefined;
    case "radius": return isNum(r.cornerRadius) ? r.cornerRadius : r.cornerRadius === figma.mixed ? "mixed" : undefined;
    case "box": return { w: Math.round(node.width), h: Math.round(node.height) };
    case "widthMode": return typeof r.layoutSizingHorizontal === "string" ? r.layoutSizingHorizontal.toLowerCase() : undefined;
    case "heightMode": return typeof r.layoutSizingVertical === "string" ? r.layoutSizingVertical.toLowerCase() : undefined;
    case "autoResize": return node.type === "TEXT" ? node.textAutoResize.toLowerCase() : undefined;
    case "layout": {
      // Only when every key the patch sets can be read here: a partial old value would read as a wrong one.
      if (typeof to !== "object" || to === null || !("layoutMode" in node)) return undefined;
      const f = node as FrameNode;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(to)) {
        if (k === "gap") out.gap = f.itemSpacing;
        else if (k === "padding") out.padding = [f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft];
        else return undefined;
      }
      return out;
    }
    default: return undefined;
  }
}

/** A variable's value as the spec writes it: a colour as hex, an alias as {aliasOf: name}. */
async function variableValue(v: VariableValue | undefined): Promise<unknown> {
  if (v === undefined) return undefined;
  if (typeof v === "object" && "type" in v && v.type === "VARIABLE_ALIAS") {
    let to: Variable | null = null;
    try { to = await figma.variables.getVariableByIdAsync(v.id); } catch { to = null; }
    return { aliasOf: to ? to.name : v.id };
  }
  if (typeof v === "object" && "r" in v) return hexOf(v);
  return v;
}

/** The layers that follow each of `vars`, from one walk of the file for all of them, and what of it could not be read. */
async function variableFollowers(vars: readonly Variable[]): Promise<{ sets: ReadonlyMap<Variable, Set<string>>; unread: readonly string[] }> {
  const unread: string[] = [];
  const found = await followersOfMany(vars.map((variable) => ({ variable })), (m) => { unread.push(m); });
  return { sets: new Map(vars.map((v, i) => [v, found[i] || new Set<string>()] as const)), unread };
}

/** Read everything the review needs of a resolved batch. Never throws: what cannot be read is left out, and said. */
export async function readBatch(list: readonly WriteOp[], t: ResolvedTargets): Promise<BatchReads> {
  const warnings: string[] = [];
  const warn = (m: string): void => { if (warnings.indexOf(m) < 0) warnings.push(m); };
  const ops: OpLayers[] = [];
  const nameOf = variableNames();
  const locked = new Map<string, LockedLayer>();
  /** A layer whose own values an op sets: when it is locked, the batch waits and the card names it. */
  const sets = (n: BaseNode): void => { const l = locked.has(n.id) ? null : lockedAround(n); if (l) locked.set(n.id, lockedAs(n, l)); };
  // Where each new tree lands is planned on one canvas, in batch order, so a later op lands beside the earlier ones (places.ts):
  // the trees they land, and what they move, make or resize on a page or in a section (deletes run last: not counted).
  const canvas = new Canvas();
  /** Whether a new tree comes after op `i`: only then is what op `i` changes on the canvas read (nothing is placed after it). */
  const treeAfter = (i: number): boolean => list.slice(i + 1).some((o) => o.op === "createTree");
  /** `n`'s page, loaded (dynamic-page: before the canvas reads what is on it). */
  const loaded = async (n: BaseNode): Promise<void> => { const pg = n.type === "PAGE" ? n : pageHolding(n); if (pg) await pg.loadAsync(); };
  /** A layer a patch sets `box` on, at its size then (a side the box leaves out stays as the ops before it left it). */
  const patched = async (i: number, n: SceneNode, set: Record<string, unknown>): Promise<void> => {
    const b = set.box as { w?: number; h?: number } | undefined;
    if (!b || typeof b !== "object" || !treeAfter(i)) return;
    await loaded(n);
    const g = canvas.geometry(n);
    canvas.reshape(n, g.x, g.y, typeof b.w === "number" ? b.w : g.w, typeof b.h === "number" ? b.h : g.h);
  };
  let byVariable: ReturnType<typeof variableFollowers> | null = null;
  for (const [i, op] of list.entries()) {
    const read: OpRead = {};
    const ids: string[] = [];
    let source = false;
    let spot: Spot | undefined;
    let counted: string[] | undefined;
    // Each source it follows adds its followers (a move between two main components follows both), each once.
    const followed = new Set<string>();
    const lockedFollowers = new Set<string>();
    const add = (f: Set<string>): void => {
      source = true;
      for (const id of f) { if (followed.has(id)) continue; followed.add(id); ids.push(id); if (counted) counted.push(id); }
      // Every follower, this session's own included: the line says what uses the source, as the dry run and Show me
      // do. Only the batch's layer count (`layers`, below) leaves this session's layers out.
      read.follows = followed.size;
      const locks = [...lockedFollowers].filter((id) => followed.has(id)).length;
      if (locks) read.followsLocked = locks;
    };
    // What could not be read of them is said on the op's own line: a count of what was found is not "nothing uses it yet".
    const unread = (m: string): void => { read.followsUnread = true; warn(m); };
    const follow = async (from: FollowedSource): Promise<void> => {
      source = true;
      if (!("variable" in from)) { add(await followersOf(from, unread, lockedFollowers)); return; }
      if (!byVariable) byVariable = variableFollowers([...t.variables.values()].map((x) => x.variable));
      const { sets, unread: missed } = await byVariable;
      for (const m of missed) unread(m);
      add(sets.get(from.variable) || new Set<string>());
    };
    // Whether the op's source question (WRITE_OPS `source`) was answered: a read that fails before it makes the batch wait.
    let answered = WRITE_OPS[op.op].source === "never";
    /** The main components the op changes: named on the card, their followers counted, the batch made to wait. */
    const followMains = async (mains: ReadonlyArray<ComponentNode | ComponentSetNode>): Promise<void> => {
      answered = true;
      if (!mains.length) return;
      source = true;
      read.component = mains.map((c) => c.name).join("' and '");
      for (const c of mains) await follow({ component: c });
    };
    /** `n` changes: a main component, or a layer in one (or in a set), is a source edit. Asked before the values it holds
     *  are read, so one that cannot be read never hides it. */
    const followMainOf = async (n: BaseNode): Promise<void> => { const c = mainComponentOf(n); await followMains(c ? [c] : []); };
    /** `node` goes (a delete, or the layer a swap replaces): the main component it is in, and any it takes. */
    const followRemoved = async (node: BaseNode): Promise<void> => {
      const holding = componentHolding(node.parent);
      await followMains(holding ? [holding] : []);
      answered = false; // until what it takes is read too
      const o = await mainsTaken(node, t.deletes.values(), t.moves, unread, lockedFollowers);
      answered = true;
      if (o.mains.length) add(o.follows);
      if (o.mains.length) read.component = [...(holding ? [holding] : []), ...o.mains].map((c) => c.name).join("' and '");
    };
    try {
      switch (op.op) {
        case "patch": {
          const p = t.patches.get(i);
          if (!p) break;
          sets(p.node);
          read.name = p.node.name;
          ids.push(p.node.id);
          await followMainOf(p.node);
          const set = p.set as Record<string, unknown>;
          const old: Record<string, unknown> = {};
          for (const k of Object.keys(set)) { const v = await oldOf(p.node, k, set[k], nameOf); if (v !== undefined) old[k] = v; }
          read.old = old;
          await patched(i, p.node, set);
          break;
        }
        // Every layer the rule matches (Show me selects them, up to SHOW_CAP); the old value of each field, shared by all
        // of them or "mixed".
        case "patchWhere": {
          const r = t.rules.get(i);
          if (!r) break;
          read.matched = r.match.total;
          read.pages = r.match.pages;
          if (r.match.locked) read.skipped = r.match.locked;
          for (const id of r.ids) ids.push(id);
          const set = r.matches[0] ? (r.matches[0].set as Record<string, unknown>) : {};
          const old: Record<string, unknown> = {};
          const mixed: string[] = [];
          for (const k of Object.keys(set)) {
            let shared: unknown;
            let seen = "";
            let ok = true;
            for (const p of r.matches) {
              const v = await oldOf(p.node, k, set[k], nameOf);
              if (v === undefined) { ok = false; break; }
              const key = JSON.stringify(v);
              if (seen === "") { seen = key; shared = v; } else if (key !== seen) { mixed.push(k); ok = false; break; }
            }
            if (ok && seen !== "") old[k] = shared;
          }
          read.old = old;
          if (mixed.length) read.mixed = mixed;
          for (const p of r.matches) await patched(i, p.node, p.set as Record<string, unknown>);
          break;
        }
        case "setFill":
        case "setText": {
          const n = op.nodeId ? await nodeById(op.nodeId) : null;
          if (!n || n.type === "PAGE" || n.type === "DOCUMENT") break;
          sets(n);
          read.name = n.name;
          ids.push(n.id);
          await followMainOf(n);
          if (op.op === "setText" && n.type === "TEXT") read.old = { text: await withBound(n, "text", n.characters, nameOf) };
          if (op.op === "setFill" && "fills" in n) read.old = { fill: await paintsOf(shownFills(n), nameOf) };
          break;
        }
        case "setVariableMode":
        case "clearVariableMode": {
          const m = t.modes.get(i);
          if (m) { sets(m.node); read.name = m.node.name; ids.push(m.node.id); await followMainOf(m.node); }
          break;
        }
        // The layer (or frame) it changes, what it has now, and the destinations by the names the file has.
        case "setReactions":
        case "setFlowStart":
        case "clearFlowStart": {
          const p = t.protos.get(i);
          if (!p) break;
          read.name = p.node.name;
          ids.push(p.node.id);
          // An instance has its main component's interactions; a flow is its page's, which no instance reads.
          if (p.kind === "reactions") { sets(p.node); await followMainOf(p.node); read.old = { prototype: p.node.reactions.length }; read.destinations = p.destNames.slice(); }
          else read.old = { flow: p.was };
          break;
        }
        // One it has already changes nothing: no lock, no follower.
        case "annotate": {
          const a = t.notes.get(i);
          if (!a) break;
          read.name = a.node.name;
          ids.push(a.node.id);
          if (isNoted(a.node, a.text)) { read.noted = true; counted = []; answered = true; break; }
          sets(a.node);
          await followMainOf(a.node);
          break;
        }
        case "setVariable": {
          const v = t.variables.get(i);
          if (!v) break;
          read.name = v.variable.name;
          const old: Record<string, unknown> = {};
          for (const m of v.modes) old[m.name] = await variableValue(v.variable.valuesByMode[m.modeId]);
          read.old = old;
          await follow({ variable: v.variable });
          break;
        }
        case "setStyle": {
          const st = t.styles.get(i);
          if (!st) break;
          read.name = st.style.name;
          const old: Record<string, unknown> = {};
          for (const k of Object.keys(st.set)) {
            if (k === "paints" && st.style.type === "PAINT") old.paints = await paintsOf(st.style.paints, nameOf);
            else if (k === "effects" && st.style.type === "EFFECT") old.effects = await effectsOf(st.style.effects, nameOf);
            else { const v: unknown = Reflect.get(st.style, k); if (typeof v === "string" || typeof v === "number") old[k] = v; }
          }
          read.old = old;
          await follow({ style: st.style });
          break;
        }
        case "createTree": {
          const tt = t.trees.get(i);
          if (!tt) break;
          if (tt.update) {
            for (const n of updatedNodes(tt.update.plan, tt.update.component && tt.update.component.defs)) sets(n);
            read.updates = tt.update.root.name;
            const removes = removalCount(tt.update);
            if (removes) read.removes = removes;
            // What the designer set by hand on a layer it builds anew, and the new one will not have (#320).
            const loses = lossesOf(tt.update);
            if (loses.length) read.loses = loses;
            if (tt.update.component) read.properties = defsSaid(tt.update.component.defs);
            const root = tt.update.root;
            // The existing layers the update plan changes, moves or removes (keyed.ts changedBy); Show me starts at the root.
            const changed = changedBy(tt.update.plan, tt.update.key);
            ids.push(root.id);
            for (const id of changed) if (id !== root.id) ids.push(id);
            counted = changed;
            answered = true;
            if (tt.update.component && (root.type === "COMPONENT" || root.type === "COMPONENT_SET")) await follow({ component: root });
            else await followMains(mainsChangedBy(tt.update.plan));
            // Where it is after the update, so a later op is placed beside it: the x/y and size its plan sets on the root
            // (keyed.ts sets them as planned; a set that only gains variants is counted at its size now).
            const u = tt.update.plan.updates.filter((x) => x.ref === root)[0];
            if (u && treeAfter(i)) {
              const box = u.set && u.set.box;
              const moved = (f: "x" | "y"): boolean => u.extras.indexOf(f) >= 0;
              const sx = tt.spec.x, sy = tt.spec.y;
              const g = canvas.geometry(root);
              canvas.reshape(root, moved("x") && sx !== undefined ? sx : g.x, moved("y") && sy !== undefined ? sy : g.y,
                box && box.w !== undefined ? box.w : g.w, box && box.h !== undefined ? box.h : g.h);
            }
            break;
          }
          answered = true; // a new tree lands on a page or in a section: in no main component
          // Where it lands (places.ts): a page or section still to make is said as new, and has no spot to pan to.
          // A copy as the root is measured by its source (its size and turn), as the write measures the copy.
          const copied = tt.clones.get(tt.spec);
          const l = landing(canvas, tt.dest, tt.spec, copied ? copied.source : null);
          read.lands = l.lands;
          if (l.spot) spot = l.spot;
          break;
        }
        case "createFrame":
        case "createText": {
          const p = op.parentId ? await nodeById(op.parentId) : null;
          if (p && p.type !== "PAGE" && p.type !== "DOCUMENT") {
            read.parent = p.name; ids.push(p.id);
            // Made inside a main component: a layer its instances gain too, a source edit (as a move into one is). Only
            // the followers are counted (the parent itself does not change).
            if (mainComponentOf(p)) counted = [];
            await followMainOf(p);
          }
          answered = true;
          // A frame lands at 0,0 in its parent, its size given or Figma's 100 (writes.ts). A text's size is its font's:
          // known only once built, so it is not counted.
          const into = op.parentId ? p : figma.currentPage;
          if (op.op === "createFrame" && into && treeAfter(i)) {
            await loaded(into);
            const w = op.width, h = op.height;
            canvas.add(into, op.name || "Frame", w && h ? { x: 0, y: 0, width: w, height: h } : { x: 0, y: 0, width: 100, height: 100 });
          }
          break;
        }
        case "move": {
          const m = t.moves.get(i);
          if (m) {
            read.name = m.node.name; read.parent = m.parent.name; ids.push(m.node.id);
            // A layer moved into, out of or within a main component changes its instances: a source edit (decision 24).
            await followMains(movedComponents(m));
            if (treeAfter(i)) {
              await loaded(m.node);
              await loaded(m.parent);
              canvas.move(m.node, m.parent);
            }
          }
          break;
        }
        // Every layer it takes (an instance as one): each counts toward the layer limit; the card says how many this
        // plugin session did not create (whether the batch waits for those is writes.ts's, from the resolved deletes).
        case "delete": {
          const d = t.deletes.get(i);
          if (d) {
            read.name = d.node.name;
            // As the batch's moves will leave it (deletes run last): a layer moved out first is not taken.
            const taken = [...layersDeletedWith(d.node, t.moves)];
            for (const id of taken) ids.push(id);
            read.inside = taken.length - 1;
            const theirs = taken.filter((id) => !createdThisSession(id)).length;
            if (theirs) read.existing = theirs;
            // Deleted from inside a main component, or a main component itself: a source edit, as a patch of one is.
            await followRemoved(d.node);
          }
          break;
        }
        // The layer the swap removes, and every layer in it: each counts, as a delete's do; the plan says what is carried
        // over and what is lost (swaps.ts).
        case "replaceWithInstance": {
          const sw = t.swaps ? t.swaps.get(i) : undefined;
          if (sw) {
            read.name = sw.node.name;
            read.swap = sw.plan;
            for (const n of layersTaken(sw.node)) ids.push(n.id);
            await followRemoved(sw.node);
          }
          break;
        }
        // A create table makes new names and updates the ones the file has. An existing variable or style it gives
        // another value is a source edit, as setVariable and setStyle are: its followers are counted, and the batch waits.
        // A row that only matches what the file has changes nothing and follows nothing.
        case "createVariables":
        case "createStyles": {
          const ct = t.creates ? t.creates.targets.get(i) : undefined;
          if (!ct || !t.creates) break;
          const changed = updatedSources(ct, t.creates.refs);
          if (!changed.length) break;
          read.updates = changed.slice(0, 3).map((c) => "'" + ("variable" in c ? c.variable.name : c.style.name) + "'").join(", ") + (changed.length > 3 ? " and " + (changed.length - 3) + " more" : "");
          // One walk of the file for all the changed rows, not one per row.
          for (const f of await followersOfMany(changed, unread)) add(f);
          break;
        }
        default: {
          const never: never = op.op;
          void never;
        }
      }
    } catch (e) {
      warn("what op " + i + " changes could not all be read (" + errMsg(e) + ")");
      // Whether other layers follow it is not known: it waits, never the other way round.
      if (!answered) { source = true; read.followsUnread = true; }
    }
    ops.push({ read, ids, source, ...(spot ? { spot } : {}), ...(counted ? { counted } : {}) });
  }
  // The layers counted: what each op changes, minus a create's parent and a keyed re-send's root when only what is below
  // it changes (Show me shows them; nothing on them changes).
  const changed: string[] = [];
  ops.forEach((o, i) => {
    const op = list[i];
    if (!op) return;
    if ((op.op === "createFrame" || op.op === "createText") && !o.counted) return;
    for (const id of o.counted || o.ids) changed.push(id);
  });
  return { ops, layers: countLayers(changed, createdThisSession), sourceEdits: ops.filter((o) => o.source).length, locked: [...locked.values()], warnings };
}

/** Select the nodes of `ids` that are on the first page holding one of them (the current page when it holds any),
 *  switching to it, and zoom to them. Returns how many it selected. */
export async function selectAndZoom(ids: readonly string[]): Promise<number> {
  const byPage = new Map<PageNode, SceneNode[]>();
  for (const id of ids.slice(0, SHOW_CAP)) {
    let n: BaseNode | null = null;
    try { n = await nodeById(id); } catch { n = null; }
    if (!n || n.type === "PAGE" || n.type === "DOCUMENT" || !("visible" in n)) continue;
    let p: BaseNode | null = n.parent;
    while (p && p.type !== "PAGE") p = p.parent;
    if (!p || p.type !== "PAGE") continue;
    const list = byPage.get(p) || [];
    list.push(n);
    byPage.set(p, list);
  }
  const here = byPage.get(figma.currentPage);
  const first = here ? figma.currentPage : [...byPage.keys()][0];
  if (!first) return 0;
  const nodes = byPage.get(first) || [];
  if (first !== figma.currentPage) await figma.setCurrentPageAsync(first);
  figma.currentPage.selection = nodes;
  figma.viewport.scrollAndZoomIntoView(nodes);
  return nodes.length;
}

/** Pan to where a new frame will land (on its page). */
export async function panTo(spot: Spot): Promise<void> {
  const page = await nodeById(spot.pageId);
  if (page && page.type === "PAGE" && page !== figma.currentPage) await figma.setCurrentPageAsync(page);
  figma.viewport.center = { x: spot.x + 200, y: spot.y + 200 };
}

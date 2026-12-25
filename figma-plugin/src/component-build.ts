// Components from a tree spec (writes: createTree with a COMPONENT or COMPONENT_SET root; bridge/src/component-spec.ts).
//
// A component's name is its key. Before the batch runs (keyed.ts resolveKeyed), the file's local main components and
// sets are searched for the spec's name (existingComponent):
//   * none: the spec builds a new one (tree.ts buildComponent) and stamps what it built with componentKey(name);
//   * one, stamped by a write: it is updated in place through the keyed re-send machinery (keyed.ts), so its id and its
//     variants' and layers' ids stay and every instance follows; this module makes the changes between the last spec's
//     property definitions and the new one's (planDefs → syncComponent: added, edited, and — after the batch's removals,
//     last of all — deleted), keeps what the designer changed of them by hand otherwise, and wires
//     each layer whose `propRefs` changed (planWiring: unwired before the patches, wired after them; a field that stays
//     bound is never patched, since Figma keeps it bound and it follows the property's default);
//   * one made by hand, or several: refused, nothing runs.
//
// The properties live on the component, or on the set for a set (a variant's componentPropertyDefinitions throws). A
// layer is wired with componentPropertyReferences, which takes the property's real key ("Label#12:0", what
// addComponentProperty returns), not its bare name. Every step is a Change the batch can put back.
//
// Plugin API facts this leans on (@figma/plugin-typings):
//   * addComponentProperty(name, type, defaultValue, {preferredValues}) returns the new key; an INSTANCE_SWAP default
//     is a component's id, a preferred value {type: "COMPONENT" | "COMPONENT_SET", key}.
//   * editComponentProperty(key, {defaultValue, preferredValues}) returns the key (a new one only for a new name);
//     deleteComponentProperty(key) removes it, and every reference to it.
//   * figma.combineAsVariants(components, parent) makes a COMPONENT_SET of them in `parent`; a variant's VARIANT
//     properties are read from its name ("Size=md, State=default").
import { componentKey, componentRootOf, propDefsOf, PROP_REF_FIELDS, type ComponentRootType, type PropDefType, type PropRefField } from "../../bridge/src/component-spec.ts";
import type { AppliedWrite, WriteImpactStep, WriteOp } from "../../bridge/src/commands.ts";
import { variantColumn, type TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { keyBuilt, PROPS_DATA, propId, propIdData, readOld, readPropIds } from "./keyed-store";
import { planUpdate, type Plan } from "../../bridge/src/tree-diff.ts";
import { resolveRefs, treeUses, type ResolvedRefs } from "./tree-refs";
import { setPlannedComponents } from "./batch-plan";
import type { Change } from "./write-batch";
import { goneFrom, inDocument, noNode } from "./node-lookup";
import { stillUnlocked } from "./locks";
import { quoted } from "./kept";
import { ShownChanged } from "./card-guard";
import type { VariantNames } from "./variant-names";

export type Owner = ComponentNode | ComponentSetNode;
const label = (n: BaseNode): string => "'" + n.name + "' (" + n.id + ")";
const kindWord = (t: string): string => (t === "COMPONENT_SET" ? "a component set (variants)" : "a single component");

/** Every local main component and component set named exactly `name` (a variant inside a set is not one; nor is a
 *  library's), each page loaded before it is searched. */
export async function localComponentsNamed(name: string): Promise<Owner[]> {
  const out: Owner[] = [];
  for (const page of figma.root.children) {
    try {
      await page.loadAsync(); // dynamic-page: before it is walked
      for (const c of page.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] })) {
        if (c.name !== name || c.remote) continue;
        if (c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET") continue;
        out.push(c);
      }
    } catch { /* a page that will not load holds no component a name could match */ }
  }
  // One found on a page and deleted at a later page's load is no component of the file (node-lookup.ts): never read.
  return out.filter(inDocument);
}

/** What the file has under a component spec's name: nothing (build it), the one a write made (update it), or why the
 *  spec is refused. */
export async function existingComponent(type: ComponentRootType, name: string): Promise<{ none: true } | { ours: Owner } | { problem: string }> {
  const found = await localComponentsNamed(name);
  const one = found[0];
  if (!one) return { none: true };
  if (found.length > 1) return { problem: "component '" + name + "' matches " + found.length + " components in this file (" + found.slice(0, 3).map(label).join(", ") + "); a spec names its component by name — rename all but one, or give this one another name" };
  if (!keyBuilt(one, componentKey(name))) return { problem: "a component named '" + name + "' exists " + label(one) + " that a write did not make; patch it (a source edit: `patch` with its id) or choose another name" };
  if (one.type !== type) return { problem: "component '" + name + "' " + label(one) + " is " + kindWord(one.type) + ", and this spec makes " + kindWord(type) + "; a re-send cannot turn one into the other — give the new one another name" };
  return { ours: one };
}

/** A definition as addComponentProperty takes it. */
export interface FileDef {
  name: string;
  type: PropDefType;
  defaultValue: string | boolean;
  preferredValues?: InstanceSwapPreferredValue[];
}
/** A spec's definitions with every component they name resolved (resolveRefs: `refs.components`). */
export function fileDefs(spec: TreeNodeSpec, refs: ResolvedRefs): FileDef[] {
  return propDefsOf(spec).map(([name, d]) => {
    if (d.type !== "INSTANCE_SWAP") return { name, type: d.type, defaultValue: d.default };
    const main = refs.components.get(String(d.default));
    if (!main) throw new Error("component '" + String(d.default) + "' was not resolved before the batch ran");
    if (!inDocument(main)) throw new Error(noNode(main.id, "component")); // deleted since the batch resolved
    const out: FileDef = { name, type: d.type, defaultValue: main.type === "COMPONENT_SET" ? main.defaultVariant.id : main.id };
    if (d.preferredValues) {
      out.preferredValues = d.preferredValues.map((ref) => {
        const c = refs.components.get(ref);
        if (!c) throw new Error("component '" + ref + "' was not resolved before the batch ran");
        if (!inDocument(c)) throw new Error(noNode(c.id, "component"));
        return { type: c.type, key: c.key };
      });
    }
    return out;
  });
}

/** Declare `defs` on a component (or set) the build just made: the key each got, by name. */
export function addDefs(owner: Owner, defs: readonly FileDef[]): Map<string, string> {
  const keys = new Map<string, string>();
  for (const d of defs) { keys.set(d.name, owner.addComponentProperty(d.name, d.type, d.defaultValue, d.preferredValues ? { preferredValues: d.preferredValues } : undefined)); propertyCalled(); }
  return keys;
}

/** Figma ends the open undo step at each addComponentProperty, editComponentProperty and deleteComponentProperty call,
 *  the call included (seen live), and a plugin cannot merge steps. A batch counts those calls here, in the order they
 *  run, and whether the file changed after the last of them, to say how many Undos take it back (writes.ts). */
interface PropertySteps { calls: number; mark: number; after: boolean; changes: Change[] | null }
const steps: PropertySteps = { calls: 0, mark: 0, after: false, changes: null };
/** Start counting for a batch whose changes go on `changes`. */
export function countPropertySteps(changes: Change[]): void { steps.calls = 0; steps.mark = 0; steps.after = false; steps.changes = changes; }
/** A property definition call just ran (its own Change, if one, already on the list): a step ends here. */
function propertyCalled(): void { steps.calls++; steps.after = false; steps.mark = steps.changes ? steps.changes.length : 0; }
/** The batch changed the file in a way its change list does not hold (a node removed, a delete). */
export function fileChanged(): void { if (steps.calls) steps.after = true; }
/** How many property calls the batch has made so far. */
export const propertyCalls = (): number => steps.calls;
/** How many Undos take the batch back: one per property call, and one more when the file changed after the last. */
export function propertyUndoSteps(): number {
  if (!steps.calls) return 1;
  const later = steps.after || (steps.changes !== null && steps.changes.length > steps.mark);
  return steps.calls + (later ? 1 : 0);
}

/** The references a spec node's `propRefs` make, keyed as componentPropertyReferences takes them (null: none). */
function refsFor(s: TreeNodeSpec, keys: ReadonlyMap<string, string>): { [k in PropRefField]?: string } | null {
  const r = s.propRefs;
  if (!r) return null;
  const out: { [k in PropRefField]?: string } = {};
  for (const f of PROP_REF_FIELDS) {
    const name = r[f];
    if (name === undefined) continue;
    const key = keys.get(name);
    if (key === undefined) throw new Error("property '" + name + "' was not declared on the component");
    out[f] = key;
  }
  return out;
}

/** Wire every layer a build made that names properties (`pairs`: each node with its spec). */
export function wireAll(pairs: ReadonlyArray<readonly [SceneNode, TreeNodeSpec]>, keys: ReadonlyMap<string, string>): void {
  for (const [n, s] of pairs) {
    const r = refsFor(s, keys);
    if (r && "componentPropertyReferences" in n) n.componentPropertyReferences = r;
  }
}

/** The reply's record of properties: bare name → key (own properties all: a name may be "__proto__"). */
export function propRecord(keys: ReadonlyMap<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of keys) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  return out;
}

const bareName = (key: string): string => { const i = key.lastIndexOf("#"); return i > 0 ? key.slice(0, i) : key; };
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

/** The parts of a definition a re-send sets: what the new spec changed, no more. */
interface DefParts { defaultValue?: string | boolean; preferredValues?: InstanceSwapPreferredValue[] }
/** What a re-send changes in a component's property definitions: what differs between the last spec and the new one. */
export interface DefsPlan {
  owner: Owner;
  /** the key of each definition the component keeps, by the name the spec has for it */
  keys: Map<string, string>;
  add: FileDef[];
  edit: Array<{ key: string; name: string; type: PropDefType; next: DefParts; was: DefParts; /** the layers it is made for (leaveBound) */ layers?: SceneNode[] }>;
  /** deleted last of all, once every other step of the batch has landed (its references are unwired before) */
  remove: Array<{ key: string; name: string }>;
  /** what each kept layer's wiring needs (planWiring, filled in once the plan is made) */
  wiring: WiringStep[];
  /** what the designer changed by hand on the definitions that this re-send leaves, a sentence each */
  keeps: string[];
  /** the names it has for properties the designer made and the spec took over: a spec that drops one leaves it */
  theirs: Set<string>;
  /** the layers whose text or visibility it sets through a property the designer bound them to (leaveBound) */
  sets: SceneNode[];
}

/** Whether a re-send changes the component's own definitions. */
export const defsChange = (p: DefsPlan): boolean => p.add.length > 0 || p.edit.length > 0 || p.remove.length > 0;

/** A kept layer of a re-send: its node, its new spec and the one it was last sent with. */
export type KeptLayer = { ref: SceneNode; spec: TreeNodeSpec; old: TreeNodeSpec };
interface HeldDef { key: string; name: string; type: string; defaultValue: string | boolean; preferredValues?: InstanceSwapPreferredValue[] }
const shownDefault = (v: string | boolean): string => (typeof v === "string" ? quoted(v) : String(v));

/** The property `name` of the last spec, when the designer renamed it, when no write recorded its id (keyed-store.ts
 *  PROPS_DATA): every layer the last spec wired to it that is still wired follows one property neither
 *  spec has. A guess, so nothing is deleted by it. */
function renamedDef(name: string, type: PropDefType, kept: readonly KeptLayer[], held: ReadonlyMap<string, HeldDef>, taken: (h: HeldDef) => boolean): HeldDef | null {
  let found: HeldDef | null = null;
  for (const k of kept) {
    for (const f of PROP_REF_FIELDS) {
      if (!k.old.propRefs || k.old.propRefs[f] !== name) continue;
      const key = refsNow(k.ref)[f];
      if (key === undefined) continue;
      const h = held.get(key);
      if (!h || h.type !== type || taken(h) || (found && found !== h)) return null;
      found = h;
    }
  }
  return found;
}

/** Plan the definitions of the component a re-send updates, against `last`, the root's spec as sent last time: what the
 *  new spec leaves as it was, the designer's change of it stays (docs/write-plane-spec.md decision 11). `bad` hears what
 *  cannot change in place. `refs` null (a dry run, which resolves no name): a changed swap counts as an edit, and a swap
 *  changed by hand is not said. */
export function planDefs(owner: Owner, last: TreeNodeSpec, spec: TreeNodeSpec, kept: readonly KeptLayer[], refs: ResolvedRefs | null, bad: (m: string) => void): DefsPlan | null {
  // A swap default that did not resolve throws here; resolveRefs already reported it, so the batch is refused cleanly.
  let defs: FileDef[];
  try { defs = refs ? fileDefs(spec, refs) : propDefsOf(spec).map(([name, d]) => ({ name, type: d.type, defaultValue: d.default })); } catch { return null; }
  let current: ComponentPropertyDefinitions;
  try { current = owner.componentPropertyDefinitions; } catch { current = {}; }
  const said = new Map(propDefsOf(spec)), before = new Map(propDefsOf(last));
  const held = new Map<string, HeldDef>();
  for (const key of Object.keys(current)) {
    const d = current[key];
    if (!d || d.type === "VARIANT") continue;
    held.set(key, { key, name: bareName(key), type: d.type, defaultValue: d.defaultValue, ...(d.preferredValues ? { preferredValues: d.preferredValues } : {}) });
  }
  const plan: DefsPlan = { owner, keys: new Map(), add: [], edit: [], remove: [], wiring: [], keeps: [], theirs: new Set(), sets: [] };
  const at = (name: string): string => "property '" + name + "' of " + label(owner);
  // Which definition of the file is the last spec's: the one with the id the write that made it recorded, whatever name it
  // has now. With no record of it (an earlier build's, say), the one with its name.
  const ids = readPropIds(owner) || new Map<string, { id: string; theirs: boolean }>();
  // The ones recorded for a name: no other name's, but for the designer's own whose name the spec drops.
  const spoken = new Set([...ids].filter(([name, r]) => !r.theirs || said.has(name)).map(([, r]) => r.id));
  const byName = (name: string): HeldDef | undefined => {
    const all = [...held.values()].filter((h) => h.name === name && !mine.has(h.key) && !spoken.has(propId(h.key)));
    // Two of one name: the one the layers of the last spec follow, whichever comes first.
    return all.filter((h) => wiredTo(h.key, name, kept))[0] || all[0];
  };
  const have = new Map<string, HeldDef>();
  const mine = new Set<string>(); // the keys that are the spec's, the last one's or this one's
  for (const [name, d] of before) {
    const rec = ids.get(name);
    const known = rec ? [...held.values()].filter((h) => propId(h.key) === rec.id)[0]
      : byName(name) || (said.has(name) ? renamedDef(name, d.type, kept, held, (x) => said.has(x.name) || before.has(x.name) || spoken.has(propId(x.key)) || mine.has(x.key)) || undefined : undefined);
    if (!known) continue;
    if (said.has(name)) {
      mine.add(known.key);
      have.set(name, known);
      if (rec && rec.theirs) plan.theirs.add(name);
      if (known.name !== name) plan.keeps.push(at(name) + " keeps the name '" + known.name + "' it was given in Figma");
    } else if (known.type === d.type && !(rec && rec.theirs)) { mine.add(known.key); plan.remove.push({ key: known.key, name: known.name }); }
  }
  // One the new spec names that is not the last one's: the designer's own of that name, taken over in place; or the
  // property a dropped one was renamed to.
  for (const d of defs) {
    if (have.has(d.name)) continue;
    const renamed = before.has(d.name) ? undefined : plan.remove.filter((r) => r.name === d.name)[0];
    const h = renamed ? held.get(renamed.key) : byName(d.name);
    if (!h) continue;
    if (renamed) plan.remove.splice(plan.remove.indexOf(renamed), 1);
    else plan.theirs.add(d.name);
    mine.add(h.key);
    have.set(d.name, h);
  }
  let ok = true;
  for (const d of defs) {
    const h = have.get(d.name);
    const now = said.get(d.name), was = before.get(d.name);
    if (!h) {
      plan.add.push(d);
      if (was) plan.keeps.push(at(d.name) + " had been deleted in Figma; the spec still declares it, so it is added again (leave it out of `props` to drop it)");
      continue;
    }
    if (h.type !== d.type) { bad("tree.props[" + JSON.stringify(d.name) + "]: '" + d.name + "' is a " + h.type + " property on " + label(owner) + "; its type cannot change in place — give it a new name (or drop it in one call and declare it again in the next)"); ok = false; continue; }
    plan.keys.set(d.name, h.key);
    const swap = d.type === "INSTANCE_SWAP";
    const next: DefParts = {}, back: DefParts = {};
    if (h.defaultValue !== d.defaultValue) {
      if (!was || !now || was.type !== now.type || was.default !== now.default) { next.defaultValue = d.defaultValue; back.defaultValue = h.defaultValue; }
      else if (!swap) plan.keeps.push(at(d.name) + " keeps the default " + shownDefault(h.defaultValue) + " it was given in Figma; the spec still says " + shownDefault(d.defaultValue) + ", as last time (send another default to change it)");
      else if (refs) plan.keeps.push(at(d.name) + " keeps the default component it was given in Figma; the spec still says '" + String(now.default) + "', as last time (send another default to change it)");
    }
    if (swap && !sameJson(d.preferredValues || [], h.preferredValues || [])) {
      // A swap that had no suggestions gets none back (an empty list clears the ones this edit added).
      if (!was || !now || was.type !== now.type || !sameJson(was.preferredValues || [], now.preferredValues || [])) { next.preferredValues = d.preferredValues || []; back.preferredValues = h.preferredValues || []; }
      else if (refs) plan.keeps.push(at(d.name) + " keeps the suggested components it was given in Figma");
    }
    if (Object.keys(next).length) plan.edit.push({ key: h.key, name: h.name, type: d.type, next, was: back });
  }
  for (const h of held.values()) if (!mine.has(h.key)) plan.keeps.push(at(h.name) + " was added in Figma, and stays");
  return ok ? plan : null;
}
/** Whether a layer the last spec wired to `name` follows the property `key` now. */
const wiredTo = (key: string, name: string, kept: readonly KeptLayer[]): boolean =>
  kept.some((k) => PROP_REF_FIELDS.some((f) => !!k.old.propRefs && k.old.propRefs[f] === name && refsNow(k.ref)[f] === key));

/** The layers of a component (its variants' too, not an instance's own) that follow the property `key`. */
function followersIn(n: SceneNode, key: string): SceneNode[] {
  const out: SceneNode[] = [];
  const now = refsNow(n);
  if (PROP_REF_FIELDS.some((f) => now[f] === key)) out.push(n);
  if (n.type !== "INSTANCE" && "children" in n) for (const c of n.children) out.push(...followersIn(c, key));
  return out;
}

/** Take out of `plan` the text and visibility of each layer that stays bound to a property: they follow its default. When
 *  the designer bound it (the spec has it on none), a text or visibility the new spec changes is set through that default
 *  instead, if every layer that follows it is to change alike; else it is left, said, and not stored as sent, so the same
 *  spec tries it again. */
export function leaveBound(plan: Plan<SceneNode>, defs: DefsPlan): void {
  const steps = new Map(defs.wiring.map((w) => [w.ref, w] as const));
  const ofSpec = new Set(defs.keys.values());
  const wants = new Map<string, { refs: SceneNode[]; values: Array<string | boolean> }>();
  const left = (n: SceneNode, what: string, key: string, retry: ReadonlyArray<"text" | "runs" | "hidden"> = []): void => {
    const was = plan.kept.filter((k) => k.ref === n)[0];
    for (const f of retry) {
      for (const st of plan.stamps) {
        if (st.ref !== n || !was) continue;
        const spec: TreeNodeSpec = { ...st.spec };
        if (was.old[f] === undefined) delete spec[f]; else Object.assign(spec, { [f]: was.old[f] });
        st.spec = spec;
      }
      for (const u of plan.updates) if (u.ref === n) u.fields = u.fields.filter((x) => x !== f);
    }
    defs.keeps.push("the new " + what + " of " + label(n) + " was not set: it follows the property '" + bareName(key) + "' it was bound to in Figma (change that property, or unbind the layer)");
  };
  for (const u of plan.updates) {
    const w = steps.get(u.ref);
    if (!u.set || !w) continue;
    const now = refsNow(u.ref);
    const byHand = (f: PropRefField): string | undefined => (u.spec.propRefs && u.spec.propRefs[f] !== undefined ? undefined : now[f]);
    // Wired by the spec, and bound to another property since: that binding stays, so the spec's new default does not show.
    const rebound = (f: PropRefField): string | undefined => { const p = u.spec.propRefs && u.spec.propRefs[f]; return p !== undefined && now[f] !== defs.keys.get(p) ? now[f] : undefined; };
    const want = (key: string, v: string | boolean): void => { const e = wants.get(key) || { refs: [], values: [] }; e.refs.push(u.ref); e.values.push(v); wants.set(key, e); };
    if (w.stays.indexOf("characters") >= 0) {
      const key = byHand("characters");
      if (key !== undefined) {
        if (u.set.runs !== undefined) left(u.ref, "`runs`", key, ["text", "runs"]);
        else if (u.set.text !== undefined) want(key, u.set.text);
      }
      const other = rebound("characters");
      if (other !== undefined && u.set.text !== undefined) left(u.ref, "text", other, ["text"]);
      delete u.set.text;
      delete u.set.runs;
    }
    if (w.stays.indexOf("visible") >= 0) {
      const key = byHand("visible");
      if (key !== undefined && u.set.hidden !== undefined) want(key, u.set.hidden !== true);
      const other = rebound("visible");
      if (other !== undefined && u.set.hidden !== undefined) left(u.ref, "visibility", other, ["hidden"]);
      delete u.set.hidden;
    }
    if (!Object.keys(u.set).length) u.set = null;
  }
  let current: ComponentPropertyDefinitions;
  try { current = defs.owner.componentPropertyDefinitions; } catch { current = {}; }
  // A layer built anew is wired as the spec says, no more: a binding of the designer's on the old one does not go with it.
  for (const b of plan.builds) {
    if (!b.replaces) continue;
    const now = refsNow(b.replaces);
    for (const f of PROP_REF_FIELDS) {
      const key = now[f];
      if (key === undefined || (b.was && b.was.propRefs && b.was.propRefs[f] !== undefined) || (b.spec.propRefs && b.spec.propRefs[f] !== undefined)) continue;
      defs.keeps.push(b.path + ": " + label(b.replaces) + " is built anew (" + (b.why || "it changed") + "), and the new layer no longer follows the property '" + bareName(key) + "' it was bound to in Figma");
    }
  }
  for (const [key, e] of wants) {
    const d = own(current, key) ? current[key] : undefined;
    const value = e.values[0];
    const alike = followersIn(defs.owner, key).every((n) => e.refs.indexOf(n) >= 0);
    if (d && value !== undefined && (d.type === "TEXT" || d.type === "BOOLEAN") && !ofSpec.has(key) && e.values.every((v) => v === value) && alike) {
      if (d.defaultValue === value) continue;
      defs.sets.push(...e.refs);
      defs.edit.push({ key, name: bareName(key), type: d.type, next: { defaultValue: value }, was: { defaultValue: d.defaultValue }, layers: e.refs });
    } else for (const n of e.refs) { if (typeof value === "string") left(n, "text", key, ["text"]); else left(n, "visibility", key, ["hidden"]); }
  }
  // One left with nothing to set is no update.
  plan.updates = plan.updates.filter((u) => u.fields.length > 0 || u.set !== null || u.extras.length > 0 || u.font !== undefined);
}

/** What a re-send does to the definitions the file has, for the review card and the dry run: each default it replaces
 *  (what the file has now, the new one), the properties it deletes and what it keeps of the designer's. */
export interface DefsSaid { edits: Array<{ name: string; from: string; to: string }>; deletes: string[]; keeps: string[] }
export function defsSaid(p: DefsPlan): DefsSaid {
  const edits: DefsSaid["edits"] = [];
  for (const e of p.edit) {
    const swap = e.type === "INSTANCE_SWAP";
    if (e.next.defaultValue !== undefined) edits.push({ name: e.name, from: swap ? "its component" : shownDefault(e.was.defaultValue as string | boolean), to: swap ? "another component" : shownDefault(e.next.defaultValue) });
    else edits.push({ name: e.name, from: "its suggested components", to: "other ones" });
  }
  return { edits, deletes: p.remove.map((r) => r.name), keeps: p.keeps.slice() };
}

type Refs = { [k in PropRefField]?: string };
/** A kept layer's wiring on a re-send: the fields unwired before the patches run (their property changes or goes), the
 *  ones wired after them (a property it names anew), and the ones that stay bound to the same property (a patch never
 *  writes their field: Figma keeps it bound, and it follows the property's default). */
export interface WiringStep { ref: SceneNode; spec: TreeNodeSpec; unwire: PropRefField[]; wire: PropRefField[]; stays: PropRefField[] }

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
/** A layer's references as the file has them now ({} when none, or unreadable). */
function refsNow(n: SceneNode): Refs {
  let r: unknown;
  try { r = "componentPropertyReferences" in n ? n.componentPropertyReferences : null; } catch { r = null; }
  const out: Refs = {};
  if (typeof r !== "object" || r === null) return out;
  for (const f of PROP_REF_FIELDS) { const v: unknown = own(r, f) ? Reflect.get(r, f) : undefined; if (typeof v === "string") out[f] = v; }
  return out;
}
/** `refs` without the ones whose property `owner` no longer has: a restore never points a layer at a deleted key. */
function liveRefs(owner: Owner, refs: Refs): Refs {
  let defs: ComponentPropertyDefinitions;
  try { defs = owner.componentPropertyDefinitions; } catch { return refs; }
  const out: Refs = {};
  for (const f of PROP_REF_FIELDS) { const k = refs[f]; if (k !== undefined && own(defs, k)) out[f] = k; }
  return out;
}
const sameRefs = (a: Refs, b: Refs): boolean => PROP_REF_FIELDS.every((f) => a[f] === b[f]);

/** Plan the wiring of every layer a re-send keeps. Only a field whose `propRefs` changed since the last send (or whose
 *  property this send drops or declares anew) is touched: wiring the designer changed by hand otherwise stays. */
export function planWiring(p: DefsPlan, kept: readonly KeptLayer[]): WiringStep[] {
  const dropped = new Set(p.remove.map((r) => r.key));
  const out: WiringStep[] = [];
  for (const k of kept) {
    if (!("componentPropertyReferences" in k.ref)) continue;
    const cur = refsNow(k.ref);
    const step: WiringStep = { ref: k.ref, spec: k.spec, unwire: [], wire: [], stays: [] };
    for (const f of PROP_REF_FIELDS) {
      const was = k.old.propRefs ? k.old.propRefs[f] : undefined;
      const now = k.spec.propRefs ? k.spec.propRefs[f] : undefined;
      const has = cur[f];
      // One the designer deleted is wired again where nothing took its place.
      const changed = was !== now || (now !== undefined && !p.keys.has(now) && has === undefined);
      if (has !== undefined && (changed || dropped.has(has))) step.unwire.push(f);
      else if (has !== undefined) step.stays.push(f);
      if (now !== undefined && changed) step.wire.push(f);
    }
    if (step.unwire.length || step.wire.length || step.stays.length) out.push(step);
  }
  return out;
}

/** The kept texts still bound to a TEXT property whose default this re-send edits: Figma rewrites their characters, so
 *  their fonts are loaded before the batch runs. */
export function textsFollowing(p: DefsPlan): TextNode[] {
  const edited = new Set(p.edit.filter((e) => e.type === "TEXT").map((e) => e.key));
  const out: TextNode[] = [];
  for (const w of p.wiring) {
    const k = refsNow(w.ref).characters;
    if (w.ref.type === "TEXT" && w.stays.indexOf("characters") >= 0 && k !== undefined && edited.has(k)) out.push(w.ref);
  }
  return out;
}

/** Before a re-send's patches: unwire every field whose property changes or goes (so a patch can write it, and a
 *  deleted property leaves no reference a restore could bring back). Each layer is a Change. Returns the layers. */
export function unwireGoing(p: DefsPlan, consent: () => void, changes: Change[]): SceneNode[] {
  const out: SceneNode[] = [];
  for (const w of p.wiring) {
    if (!w.unwire.length) continue;
    const n = w.ref;
    const was = refsNow(n);
    const next: Refs = {};
    for (const f of PROP_REF_FIELDS) { const v = was[f]; if (v !== undefined && w.unwire.indexOf(f) < 0) next[f] = v; }
    if (sameRefs(was, next)) continue;
    consent();
    stillUnlocked(n);
    changes.push({ applied: { id: n.id }, kind: "unwired layer", what: "the property wiring of " + label(n), on: n, restore() { if ("componentPropertyReferences" in n) n.componentPropertyReferences = liveRefs(p.owner, was); } });
    if ("componentPropertyReferences" in n) n.componentPropertyReferences = next;
    out.push(n);
  }
  return out;
}

/** A re-send's component work, once its nodes are updated and built: the definitions added and edited (a field still
 *  bound to an edited property follows its new default), then the wiring each kept layer gains and every layer the
 *  re-send built wired. `unwired` are the layers unwireGoing changed. Each step is on `changes` as it lands. Returns
 *  what it changed, for the reply. */
export function syncComponent(p: DefsPlan, unwired: readonly SceneNode[], built: ReadonlyArray<readonly [SceneNode, TreeNodeSpec]>,
  consent: () => void, changes: Change[]): { props: Map<string, string>; rewired: number } {
  const owner = p.owner;
  const changed = new Map<string, string>();
  const keys = new Map(p.keys);
  // Which property is the spec's, for the next send (planDefs): the ones it has, before the first property call.
  const recordIds = (of: ReadonlyMap<string, string>): void => {
    const ids = propIdData(of, p.theirs), had = owner.getPluginData(PROPS_DATA);
    if (ids === had) return;
    consent();
    changes.push({ applied: {}, kind: "stored spec", what: "the property ids stored on " + label(owner), restore() { if (!owner.removed) owner.setPluginData(PROPS_DATA, had); } });
    owner.setPluginData(PROPS_DATA, ids);
  };
  recordIds(p.keys);
  if (p.add.length || p.edit.length) stillUnlocked(owner);
  for (const d of p.add) {
    consent();
    const key = owner.addComponentProperty(d.name, d.type, d.defaultValue, d.preferredValues ? { preferredValues: d.preferredValues } : undefined);
    changes.push({ applied: { id: owner.id }, kind: "added property", what: "the property '" + d.name + "' of " + label(owner), on: owner, restore() { owner.deleteComponentProperty(key); } });
    propertyCalled();
    keys.set(d.name, key);
    changed.set(d.name, key);
  }
  for (const e of p.edit) {
    consent();
    // Set for these layers alone: one bound to it since the batch was planned would change with them.
    for (const n of e.layers ? followersIn(owner, e.key) : []) {
      if ((e.layers || []).indexOf(n) < 0) throw new ShownChanged(label(n) + " was bound to the property '" + e.name + "' while the write was being applied");
      stillUnlocked(n);
    }
    const key = owner.editComponentProperty(e.key, e.next);
    changes.push({ applied: { id: owner.id }, kind: "edited property", what: "the property '" + e.name + "' of " + label(owner), on: owner, restore() { owner.editComponentProperty(key, e.was); } });
    propertyCalled();
    for (const [name, k] of p.keys) if (k === e.key) keys.set(name, key);
    changed.set(e.name, key);
  }
  const touched = new Set<SceneNode>(unwired);
  // (What the re-send just built is its own: a copy of a locked layer is locked too.)
  const fresh = built.map(([n]) => n);
  const wire = (n: SceneNode, r: Refs): void => {
    if (!("componentPropertyReferences" in n)) return;
    const was = refsNow(n);
    if (sameRefs(was, r)) return;
    consent();
    if (fresh.indexOf(n) < 0) stillUnlocked(n);
    changes.push({ applied: { id: n.id }, kind: "wired layer", what: "the property wiring of " + label(n), on: n, restore() { n.componentPropertyReferences = liveRefs(owner, was); } });
    n.componentPropertyReferences = r;
    touched.add(n);
  };
  for (const w of p.wiring) {
    if (!w.wire.length) continue;
    const r = refsNow(w.ref);
    const all = refsFor(w.spec, keys) || {};
    for (const f of w.wire) { const k = all[f]; if (k !== undefined) r[f] = k; }
    wire(w.ref, r);
  }
  for (const [n, s] of built) if (s.propRefs) wire(n, refsFor(s, keys) || {});
  // The new ones too, unless a property call was the batch's last change: the record alone would cost the designer one
  // more Undo. It is made at the next send then (planDefs finds the property by its name until it is).
  if (!p.add.length || propertyUndoSteps() > steps.calls) recordIds(keys);
  return { props: changed, rewired: touched.size };
}

/** Delete the definitions a re-send dropped: the very last step of the batch, once every node it removes is gone (a
 *  deleted property cannot be brought back). `gone` hears each as it is deleted. Returns their names. */
export function removeDefs(p: DefsPlan, consent: () => void, gone: (name: string) => void): string[] {
  const out: string[] = [];
  let current: ComponentPropertyDefinitions;
  try { current = p.owner.componentPropertyDefinitions; } catch { current = {}; }
  for (const r of p.remove) {
    if (!own(current, r.key)) continue;
    consent();
    p.owner.deleteComponentProperty(r.key);
    propertyCalled();
    out.push(r.name);
    gone(r.name);
  }
  return out;
}

/** The variants among `removed` (a set's COMPONENT children) whose instances lose their main component, each as a
 *  warning: "removing variant 'Size=sm' leaves 3 instances without a main component". */
export async function orphanWarnings(removed: readonly SceneNode[], names?: VariantNames): Promise<string[]> {
  const out: string[] = [];
  for (const n of removed) {
    if (n.removed || n.type !== "COMPONENT" || !n.parent || n.parent.type !== "COMPONENT_SET") continue;
    let count = 0;
    try { count = (await n.getInstancesAsync()).length; } catch { continue; }
    // Deleted meanwhile (node-lookup.ts): it leaves no instances behind that this write removes, and its name throws.
    if (!inDocument(n)) continue;
    if (count) out.push("removing variant '" + ((names && names.standIns.get(n)) || n.name) + "' of '" + n.parent.name + "' leaves " + count + " instance" + (count === 1 ? "" : "s") + " without a main component");
  }
  return out;
}

/** Lay out the variants of a set without auto-layout that the spec gives no place (`only`: just these, below the
 *  others) in one column (variantColumn, which the review's landing measures a new set by too), and size the set to hold
 *  them all when the spec gives it no size; a set with auto-layout hugs them unless the spec sizes it. */
export function arrangeVariants(set: ComponentSetNode, spec: TreeNodeSpec, only: readonly ComponentNode[] | null): void {
  const sized = spec.box !== undefined || (spec.layout !== undefined && (spec.layout.width !== undefined || spec.layout.height !== undefined));
  if (set.layoutMode !== "NONE") {
    if (!sized && spec.widthMode === undefined) set.layoutSizingHorizontal = "HUG";
    if (!sized && spec.heightMode === undefined) set.layoutSizingVertical = "HUG";
    return;
  }
  const byNode = new Map<SceneNode, TreeNodeSpec>();
  (spec.children || []).forEach((c) => { const n = set.children.filter((k) => k.name === c.name)[0]; if (n) byNode.set(n, c); });
  const kids = set.children.slice();
  const col = variantColumn(kids.map((c) => ({ x: c.x, y: c.y, width: c.width, height: c.height })), (i) => {
    const c = kids[i];
    if (!c) return false;
    const s = byNode.get(c);
    const placed = s !== undefined && (s.x !== undefined || s.y !== undefined);
    return (only === null || only.indexOf(c as ComponentNode) >= 0) && !placed;
  });
  kids.forEach((c, i) => { const to = col.at[i]; if (to) { c.x = to.x; c.y = to.y; } });
  if (sized) return;
  if (col.width > 0 && col.height > 0) set.resize(col.width, col.height);
}

/** The reply of a re-send's component work, merged into the keyed update's reply. */
export function componentReply(applied: AppliedWrite, name: string, props: ReadonlyMap<string, string>, rewired: number): void {
  delete applied.key;
  applied.component = name;
  if (props.size) applied.props = propRecord(props);
  if (rewired) applied.rewired = rewired;
}

/** The dry run's file-side half for the component specs of a batch: whether each would be made or updated in place (and
 *  how many instances follow), or why the file refuses it. */
export async function componentImpact(ops: readonly WriteOp[]): Promise<WriteImpactStep[]> {
  const steps: WriteImpactStep[] = [];
  // A batch that makes or updates a component: the component names its specs use are resolved as the write would
  // resolve them, so a name the same batch makes or updates is refused here too (a copy's and a patch's swap values
  // are not: they need their nodes resolved).
  const planned = new Map<string, number>();
  const specs = new Map<number, { spec: TreeNodeSpec; labels: ReadonlyMap<object, string> }>();
  for (const [index, op] of ops.entries()) {
    if (op.op !== "createTree") continue;
    const c = componentRootOf(op.tree);
    if (c && !planned.has(c.name)) planned.set(c.name, index);
    const checked = checkTree(op.tree);
    if (!checked.problems.length && checked.expanded) specs.set(index, { spec: checked.expanded, labels: checked.labels });
  }
  let refs: ResolvedRefs | null = null;
  if (planned.size) {
    setPlannedComponents(planned);
    try {
      const uses = treeUses(specs).filter((u) => u.kind === "component");
      const r = await resolveRefs(uses, async () => null);
      refs = r.refs;
      for (const p of r.problems) steps.push({ index: p.index, op: "createTree", problem: p.message });
    } finally {
      setPlannedComponents(new Map());
    }
  }
  for (const [index, op] of ops.entries()) {
    if (op.op !== "createTree") continue;
    const c = componentRootOf(op.tree);
    const checked = c ? checkTree(op.tree) : null;
    if (!c || !checked || checked.problems.length || !checked.expanded) continue;
    const found = await existingComponent(c.type, c.name);
    const what = (c.type === "COMPONENT_SET" ? "component set '" : "component '") + c.name + "'";
    if ("problem" in found) { steps.push({ index, op: op.op, problem: found.problem }); continue; }
    if ("none" in found) { steps.push({ index, op: op.op, plan: { create: [what], update: [] }, change: "would create " + what }); continue; }
    let instances = 0;
    const mains = found.ours.type === "COMPONENT_SET" ? found.ours.children.filter((k): k is ComponentNode => k.type === "COMPONENT") : [found.ours];
    for (const m of mains) { try { instances += (await m.getInstancesAsync()).length; } catch { /* not counted */ } }
    // Found before those awaits: deleted or detached at one of them (node-lookup.ts), it is missing, and never read.
    if (goneFrom(found.ours, (m) => { steps.push({ index, op: op.op, problem: m }); }, "component")) continue;
    // The variants the new table no longer has (its rows dropped), and the instances each leaves without a main.
    const old = readOld(found.ours, componentKey(c.name));
    const plan = old ? planUpdate(old, checked.expanded) : null;
    const orphans = plan ? await orphanWarnings(plan.removals) : [];
    // Those awaits too (a dropped variant's instances counted): gone at one, it is missing, never "would update".
    if (goneFrom(found.ours, (m) => { steps.push({ index, op: op.op, problem: m }); }, "component")) continue;
    // (One whose library components are only imported by the write has no ids to compare yet.)
    const defs = old && plan ? planDefs(found.ours, old.spec, checked.expanded, plan.kept, refs, () => {}) || planDefs(found.ours, old.spec, checked.expanded, plan.kept, null, () => {}) : null;
    if (defs && plan) { defs.wiring = planWiring(defs, plan.kept); leaveBound(plan, defs); }
    const said = defs ? defsSaid(defs) : { edits: [], deletes: [], keeps: [] };
    const props = [...said.edits.map((e) => "property '" + e.name + "': " + e.from + " → " + e.to), ...said.deletes.map((n) => "deletes the property '" + n + "'"), ...said.keeps];
    steps.push({ index, op: op.op, plan: { create: [], update: [what] }, affects: { instances }, change: "would update " + what + " in place (" + instances + " instance" + (instances === 1 ? "" : "s") + " follow)" + [...orphans, ...props].map((w) => "; " + w).join("") });
  }
  return steps;
}
